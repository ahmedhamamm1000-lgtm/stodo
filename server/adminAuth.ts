import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ADMIN_HASH_PATH = path.resolve(__dirname, '..', 'admin-auth.json');

const SESSION_SECRET =
  (process.env.ADMIN_SESSION_SECRET || '').trim() || crypto.randomBytes(32).toString('hex');
const SESSION_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_WINDOW_MS = 5 * 60 * 1000; // 5 minutes
const MIN_PASSWORD_LENGTH = 8;

interface StoredPasswordHash {
  algorithm: 'scrypt';
  salt: string;
  hash: string;
  createdAt: string;
}

interface FailedTracker {
  count: number;
  resetAtMs: number;
}

const revokedTokens = new Set<string>();
const failedByIp = new Map<string, FailedTracker>();
let cachedHash: StoredPasswordHash | null = null;
let hashLoaded = false;

function hashPasswordScrypt(password: string, existingSalt?: string): StoredPasswordHash {
  const salt = existingSalt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return {
    algorithm: 'scrypt',
    salt,
    hash: derived,
    createdAt: new Date().toISOString(),
  };
}

function verifyScryptHash(password: string, stored: StoredPasswordHash): boolean {
  if (!password || !stored.salt || !stored.hash) return false;
  try {
    const derived = crypto.scryptSync(password, stored.salt, 64);
    const expected = Buffer.from(stored.hash, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function verifyPlainConstantTime(provided: string, expected: string): boolean {
  if (!provided || !expected) return false;
  const a = crypto.createHash('sha256').update(provided, 'utf8').digest();
  const b = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(a, b);
}

function loadStoredHash(): StoredPasswordHash | null {
  if (hashLoaded) return cachedHash;
  hashLoaded = true;
  try {
    if (fs.existsSync(ADMIN_HASH_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(ADMIN_HASH_PATH, 'utf8')) as Partial<StoredPasswordHash>;
      if (
        parsed &&
        parsed.algorithm === 'scrypt' &&
        typeof parsed.salt === 'string' &&
        typeof parsed.hash === 'string'
      ) {
        cachedHash = {
          algorithm: 'scrypt',
          salt: parsed.salt,
          hash: parsed.hash,
          createdAt: typeof parsed.createdAt === 'string' ? parsed.createdAt : new Date().toISOString(),
        };
      }
    }
  } catch {
    cachedHash = null;
  }
  return cachedHash;
}

function saveStoredHashAtomic(record: StoredPasswordHash): void {
  cachedHash = record;
  hashLoaded = true;
  const tempPath = `${ADMIN_HASH_PATH}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  fs.writeFileSync(tempPath, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
  fs.renameSync(tempPath, ADMIN_HASH_PATH);
}

export function hydrateAdminHashFromCloud(rawJson: string | null | undefined): void {
  if (!rawJson) return;
  try {
    const parsed = JSON.parse(rawJson) as Partial<StoredPasswordHash>;
    if (
      parsed &&
      parsed.algorithm === 'scrypt' &&
      typeof parsed.salt === 'string' &&
      typeof parsed.hash === 'string' &&
      !loadStoredHash()
    ) {
      saveStoredHashAtomic({
        algorithm: 'scrypt',
        salt: parsed.salt,
        hash: parsed.hash,
        createdAt: typeof parsed.createdAt === 'string' ? parsed.createdAt : new Date().toISOString(),
      });
    }
  } catch {
    // Ignore malformed cloud record
  }
}

export function getAdminAuthStatus(): { configured: boolean; source: 'env' | 'claimed' | 'none' } {
  const envPass = (process.env.ADMIN_PASSCODE || '').trim();
  if (envPass.length > 0) {
    return { configured: true, source: 'env' };
  }
  if (loadStoredHash()) {
    return { configured: true, source: 'claimed' };
  }
  return { configured: false, source: 'none' };
}

function checkRateLimit(ip: string): { allowed: boolean; retryAfterSec?: number } {
  const now = Date.now();
  const entry = failedByIp.get(ip);
  if (!entry) return { allowed: true };
  if (now > entry.resetAtMs) {
    failedByIp.delete(ip);
    return { allowed: true };
  }
  if (entry.count >= MAX_FAILED_ATTEMPTS) {
    return { allowed: false, retryAfterSec: Math.ceil((entry.resetAtMs - now) / 1000) };
  }
  return { allowed: true };
}

function recordFailedAttempt(ip: string): void {
  const now = Date.now();
  const entry = failedByIp.get(ip);
  if (!entry || now > entry.resetAtMs) {
    failedByIp.set(ip, { count: 1, resetAtMs: now + LOCKOUT_WINDOW_MS });
  } else {
    entry.count += 1;
  }
}

function clearFailedAttempts(ip: string): void {
  failedByIp.delete(ip);
}

function signToken(): { token: string; expiresIn: number } {
  const payload = Buffer.from(
    JSON.stringify({
      role: 'admin',
      jti: crypto.randomUUID(),
      exp: Date.now() + SESSION_TTL_MS,
    }),
    'utf8'
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return { token: `${payload}.${sig}`, expiresIn: SESSION_TTL_MS };
}

export function verifyAdminToken(token: string | undefined | null): boolean {
  if (!token || typeof token !== 'string') return false;
  if (revokedTokens.has(token)) return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  if (!payload || !sig) return false;

  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return false;
  }

  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      role?: string;
      exp?: number;
    };
    if (decoded.role !== 'admin') return false;
    if (typeof decoded.exp !== 'number' || decoded.exp <= Date.now()) return false;
    return true;
  } catch {
    return false;
  }
}

export function revokeAdminToken(token: string | undefined | null): void {
  if (!token) return;
  revokedTokens.add(token);
  if (revokedTokens.size > 500) {
    revokedTokens.clear();
  }
}

export function claimFirstRunAdminPassword(
  password: string
): { ok: true; token: string; expiresIn: number; hashRecord: StoredPasswordHash } | { ok: false; status: number; error: string } {
  const status = getAdminAuthStatus();
  if (status.source === 'env') {
    return {
      ok: false,
      status: 409,
      error: 'كلمة مرور الأدمن مضبوطة بالفعل عبر متغير البيئة ADMIN_PASSCODE.',
    };
  }
  if (status.source === 'claimed') {
    return {
      ok: false,
      status: 409,
      error: 'تم تعيين كلمة مرور الأدمن مسبقاً. استخدم نموذج تسجيل الدخول.',
    };
  }
  const clean = (password || '').trim();
  if (clean.length < MIN_PASSWORD_LENGTH) {
    return {
      ok: false,
      status: 400,
      error: `يجب ألا تقل كلمة مرور الأدمن عن ${MIN_PASSWORD_LENGTH} خانات.`,
    };
  }
  const hashRecord = hashPasswordScrypt(clean);
  saveStoredHashAtomic(hashRecord);
  const { token, expiresIn } = signToken();
  return { ok: true, token, expiresIn, hashRecord };
}

export function loginAdminWithPassword(
  password: string,
  clientIp: string
): { ok: true; token: string; expiresIn: number } | { ok: false; status: number; error: string } {
  const rate = checkRateLimit(clientIp);
  if (!rate.allowed) {
    return {
      ok: false,
      status: 429,
      error: `تم تجاوز عدد المحاولات المسموح بها. حاول مرة أخرى بعد ${rate.retryAfterSec} ثانية.`,
    };
  }

  const status = getAdminAuthStatus();
  if (!status.configured) {
    return {
      ok: false,
      status: 409,
      error: 'لم يتم تعيين كلمة مرور الأدمن بعد. قم بتعيينها لأول مرة أولاً.',
    };
  }

  const provided = password || '';
  let valid = false;
  if (status.source === 'env') {
    const envPass = (process.env.ADMIN_PASSCODE || '').trim();
    valid = verifyPlainConstantTime(provided, envPass);
  } else {
    const stored = loadStoredHash();
    valid = stored ? verifyScryptHash(provided, stored) : false;
  }

  if (!valid) {
    recordFailedAttempt(clientIp);
    return {
      ok: false,
      status: 401,
      error: 'كلمة مرور الأدمن غير صحيحة.',
    };
  }

  clearFailedAttempts(clientIp);
  const { token, expiresIn } = signToken();
  return { ok: true, token, expiresIn };
}

export function changeClaimedAdminPassword(
  currentPassword: string,
  newPassword: string
): { ok: true; hashRecord: StoredPasswordHash } | { ok: false; status: number; error: string } {
  const status = getAdminAuthStatus();
  if (status.source === 'env') {
    return {
      ok: false,
      status: 409,
      error: 'كلمة المرور الحالية مضبوطة عبر متغير البيئة ADMIN_PASSCODE. لتغييرها عدّلها من لوحة Secrets.',
    };
  }
  const stored = loadStoredHash();
  if (!stored) {
    return { ok: false, status: 404, error: 'لا توجد كلمة مرور محفوظة بعد.' };
  }
  if (!verifyScryptHash(currentPassword || '', stored)) {
    return { ok: false, status: 401, error: 'كلمة المرور الحالية غير صحيحة.' };
  }
  const cleanNew = (newPassword || '').trim();
  if (cleanNew.length < MIN_PASSWORD_LENGTH) {
    return {
      ok: false,
      status: 400,
      error: `يجب ألا تقل كلمة المرور الجديدة عن ${MIN_PASSWORD_LENGTH} خانات.`,
    };
  }
  const hashRecord = hashPasswordScrypt(cleanNew);
  saveStoredHashAtomic(hashRecord);
  return { ok: true, hashRecord };
}
