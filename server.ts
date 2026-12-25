import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import dns from 'node:dns';
import net from 'node:net';
import 'dotenv/config';
import { fileURLToPath } from 'node:url';
import { buildFullApiManifest } from './src/utils/apiManifest.ts';
import { infinityFree } from './server/infinityFree.ts';
import {
  changeClaimedAdminPassword,
  claimFirstRunAdminPassword,
  getAdminAuthStatus,
  hydrateAdminHashFromCloud,
  loginAdminWithPassword,
  revokeAdminToken,
  verifyAdminToken,
} from './server/adminAuth.ts';

type MediaCategory = 'audio' | 'video' | 'image' | 'document';

interface SongRecord {
  id: string;
  title: string;
  originalName: string;
  filename: string;
  size: number;
  mimeType: string;
  mediaType?: MediaCategory;
  uploadedAt: string;
  source?: 'upload' | 'url';
  sourceUrl?: string;
  favorite?: boolean;
  duration?: number;
  notes?: string;
  order?: number;
}

interface AiMemoryRecord {
  key: string;
  value: string;
  tags: string[];
  updatedAt: string;
}

interface MatchCandidate {
  song: SongRecord;
  score: number;
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT =
  process.env.NODE_ENV === 'production'
    ? Number(process.env.PORT) || 3000
    : Number(process.env.DEV_PORT) || 3000;
const UPLOADS_DIR = path.resolve(__dirname, 'uploads');
const SONGS_DB_PATH = path.resolve(__dirname, 'songs.json');
const AI_MEMORY_DB_PATH = path.resolve(__dirname, 'ai-memory.json');
const API_KEY_DB_PATH = path.resolve(__dirname, 'api-key.json');
const DIST_DIR = path.resolve(__dirname, 'dist');
const MAX_FILE_SIZE_BYTES = 250 * 1024 * 1024; // 250 MB per file
const MAX_FILES_PER_UPLOAD = 20;
const API_KEY_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const API_KEY_LENGTH = 16;

const AUDIO_EXTENSIONS = new Set(['.mp3', '.wav', '.m4a', '.aac', '.ogg', '.flac']);
const VIDEO_EXTENSIONS = new Set(['.mp4', '.webm', '.mov', '.mkv', '.m4v', '.avi']);
const IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp', '.avif']);
const DOCUMENT_EXTENSIONS = new Set([
  '.pdf',
  '.txt',
  '.md',
  '.json',
  '.csv',
  '.xml',
  '.zip',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
  '.ppt',
  '.pptx',
]);
const ALLOWED_EXTENSIONS = new Set([
  ...AUDIO_EXTENSIONS,
  ...VIDEO_EXTENSIONS,
  ...IMAGE_EXTENSIONS,
  ...DOCUMENT_EXTENSIONS,
]);
const INLINE_SAFE_EXTENSIONS = new Set([
  ...AUDIO_EXTENSIONS,
  ...VIDEO_EXTENSIONS,
  ...IMAGE_EXTENSIONS,
  '.pdf',
]);

const MIME_BY_EXT: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.ogg': 'audio/ogg',
  '.flac': 'audio/flac',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.mkv': 'video/x-matroska',
  '.m4v': 'video/mp4',
  '.avi': 'video/x-msvideo',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
  '.avif': 'image/avif',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.zip': 'application/zip',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.ppt': 'application/vnd.ms-powerpoint',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};

const ALLOWED_MIMES = new Set([
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/x-wav',
  'audio/wave',
  'audio/mp4',
  'audio/x-m4a',
  'audio/m4a',
  'audio/aac',
  'audio/x-aac',
  'audio/ogg',
  'audio/flac',
  'audio/x-flac',
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'video/x-matroska',
  'video/mkv',
  'video/x-m4v',
  'video/x-msvideo',
  'video/avi',
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
  'image/bmp',
  'image/avif',
  'application/pdf',
  'text/plain',
  'text/markdown',
  'application/json',
  'text/csv',
  'application/xml',
  'text/xml',
  'application/zip',
  'application/x-zip-compressed',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/octet-stream',
  'binary/octet-stream',
]);

function inferMediaType(filename: string, mimeType?: string): MediaCategory {
  const ext = path.extname(filename).toLowerCase();
  if (VIDEO_EXTENSIONS.has(ext)) return 'video';
  if (IMAGE_EXTENSIONS.has(ext)) return 'image';
  if (DOCUMENT_EXTENSIONS.has(ext)) return 'document';
  if (AUDIO_EXTENSIONS.has(ext)) return 'audio';
  const mime = (mimeType || '').toLowerCase();
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('image/')) return 'image';
  if (mime === 'application/pdf' || mime.startsWith('text/') || mime.startsWith('application/vnd.')) {
    return 'document';
  }
  return 'audio';
}

function ensureStorageReady(): void {
  if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  }
  if (!fs.existsSync(SONGS_DB_PATH)) {
    fs.writeFileSync(SONGS_DB_PATH, '[]\n', 'utf8');
  }
  if (!fs.existsSync(AI_MEMORY_DB_PATH)) {
    fs.writeFileSync(AI_MEMORY_DB_PATH, '[]\n', 'utf8');
  }
}

ensureStorageReady();

function generateApiKey16(): string {
  let out = '';
  for (let i = 0; i < API_KEY_LENGTH; i++) {
    out += API_KEY_ALPHABET[crypto.randomInt(0, API_KEY_ALPHABET.length)];
  }
  return out;
}

function writeApiKeyAtomic(key: string): void {
  const tempPath = `${API_KEY_DB_PATH}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  fs.writeFileSync(
    tempPath,
    `${JSON.stringify({ key, updatedAt: new Date().toISOString() }, null, 2)}\n`,
    'utf8'
  );
  fs.renameSync(tempPath, API_KEY_DB_PATH);
}

function getEsp32ApiKeyInfo(): { apiKey: string; source: 'env' | 'generated' } {
  const envKey = (process.env.ESP32_API_KEY || '').trim();
  if (envKey.length > 0) {
    return { apiKey: envKey, source: 'env' };
  }
  try {
    if (fs.existsSync(API_KEY_DB_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(API_KEY_DB_PATH, 'utf8')) as { key?: unknown };
      if (typeof parsed.key === 'string' && parsed.key.trim().length > 0) {
        return { apiKey: parsed.key.trim(), source: 'generated' };
      }
    }
  } catch {
    // Regenerate below if unreadable
  }
  const fresh = generateApiKey16();
  writeApiKeyAtomic(fresh);
  return { apiKey: fresh, source: 'generated' };
}

// Ensure a 16-char alphanumeric ESP32 API key exists immediately at startup
getEsp32ApiKeyInfo();

function extractRequestApiKey(req: Request): string {
  const headerKey = req.get('x-api-key');
  if (headerKey && headerKey.trim()) return headerKey.trim();

  const authHeader = req.get('authorization');
  if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }

  if (typeof req.query.key === 'string' && req.query.key.trim()) {
    return req.query.key.trim();
  }
  return '';
}

function verifyApiKeyConstantTime(provided: string, expected: string): boolean {
  if (!provided || !expected) return false;
  const providedDigest = crypto.createHash('sha256').update(provided, 'utf8').digest();
  const expectedDigest = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(providedDigest, expectedDigest);
}

function requireEsp32ApiKey(req: Request, res: Response, next: NextFunction): void {
  const provided = extractRequestApiKey(req);
  const { apiKey } = getEsp32ApiKeyInfo();
  if (!provided || !verifyApiKeyConstantTime(provided, apiKey)) {
    res.status(401).json({
      ok: false,
      error: 'رمز API غير صحيح أو مفقود. أرسله عبر X-API-Key أو المعامل ?key=',
    });
    return;
  }
  next();
}

let dbWriteChain: Promise<void> = Promise.resolve();

function readSongs(): SongRecord[] {
  try {
    ensureStorageReady();
    const raw = fs.readFileSync(SONGS_DB_PATH, 'utf8');
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is SongRecord =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as SongRecord).id === 'string' &&
        typeof (item as SongRecord).title === 'string' &&
        typeof (item as SongRecord).filename === 'string'
    );
  } catch {
    return [];
  }
}

function mutateSongsAtomic<T>(
  mutator: (songs: SongRecord[]) => { next?: SongRecord[]; result: T }
): Promise<T> {
  let outcome!: T;
  const op = dbWriteChain.then(async () => {
    ensureStorageReady();
    const current = readSongs();
    const { next, result } = mutator(current);
    outcome = result;
    if (next !== undefined) {
      const tempPath = `${SONGS_DB_PATH}.${crypto.randomBytes(6).toString('hex')}.tmp`;
      await fs.promises.writeFile(tempPath, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
      await fs.promises.rename(tempPath, SONGS_DB_PATH);
    }
    return outcome;
  });
  dbWriteChain = op.then(
    () => undefined,
    () => undefined
  );
  return op;
}

let aiMemoryWriteChain: Promise<void> = Promise.resolve();

function readAiMemory(): AiMemoryRecord[] {
  try {
    ensureStorageReady();
    const raw = fs.readFileSync(AI_MEMORY_DB_PATH, 'utf8');
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is AiMemoryRecord =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as AiMemoryRecord).key === 'string' &&
        typeof (item as AiMemoryRecord).value === 'string'
    );
  } catch {
    return [];
  }
}

function mutateAiMemoryAtomic<T>(
  mutator: (entries: AiMemoryRecord[]) => { next?: AiMemoryRecord[]; result: T }
): Promise<T> {
  let outcome!: T;
  const op = aiMemoryWriteChain.then(async () => {
    ensureStorageReady();
    const current = readAiMemory();
    const { next, result } = mutator(current);
    outcome = result;
    if (next !== undefined) {
      const tempPath = `${AI_MEMORY_DB_PATH}.${crypto.randomBytes(6).toString('hex')}.tmp`;
      await fs.promises.writeFile(tempPath, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
      await fs.promises.rename(tempPath, AI_MEMORY_DB_PATH);
    }
    return outcome;
  });
  aiMemoryWriteChain = op.then(
    () => undefined,
    () => undefined
  );
  return op;
}

function decodeOriginalFilename(rawName: string): string {
  // Handle Multer's latin1 decoding of UTF-8 multipart filenames
  try {
    const hasHighBytes = /[\u0080-\u00ff]/.test(rawName);
    const hasArabicAlready = /[\u0600-\u06FF]/.test(rawName);
    if (hasHighBytes && !hasArabicAlready) {
      const converted = Buffer.from(rawName, 'latin1').toString('utf8');
      if (!converted.includes('\uFFFD')) {
        return converted;
      }
    }
  } catch {
    // Keep original fallback
  }
  return rawName;
}

function extractCleanTitle(filename: string): string {
  const withoutExt = filename.replace(/\.[^/.]+$/, '');
  const cleaned = withoutExt
    .replace(/\[[^\]]*\]|\([^)]*\)/g, ' ')
    .replace(/[_.\-+~|]+/g, ' ')
    .replace(/\b(official|audio|video|lyrics|hq|hd|320kbps|128kbps|mp3|full|remix|version)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || withoutExt.trim() || 'مقطع صوتي';
}

function sanitizeTitleInput(raw: string): string {
  return raw.replace(/[\u0000-\u001F\u007F]/g, '').replace(/\s+/g, ' ').trim().slice(0, 140);
}

function getSafeUploadPath(filename: string): string | null {
  if (!filename || filename.includes('/') || filename.includes('\\') || filename.includes('\0')) {
    return null;
  }
  const base = path.basename(filename);
  if (!base || base !== filename || base.startsWith('.')) {
    return null;
  }
  const ext = path.extname(base).toLowerCase();
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    return null;
  }
  const resolved = path.resolve(UPLOADS_DIR, base);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep)) {
    return null;
  }
  return resolved;
}

function getBaseUrl(req: Request): string {
  const forwardedHost = req.get('x-forwarded-host');
  const host = (forwardedHost ? forwardedHost.split(',')[0].trim() : req.get('host')) || `localhost:${PORT}`;
  const forwardedProto = req.get('x-forwarded-proto');
  const protoCandidate = forwardedProto ? forwardedProto.split(',')[0].trim().toLowerCase() : req.protocol;
  const hostLooksHttps = host.toLowerCase().endsWith('.run.app');
  const safeProto = protoCandidate === 'https' || hostLooksHttps ? 'https' : 'http';
  return `${safeProto}://${host}`;
}

function buildAudioUrl(req: Request, filename: string): string {
  return `${getBaseUrl(req)}/uploads/${encodeURIComponent(filename)}`;
}

function serializeSongFull(req: Request, song: SongRecord) {
  const mediaType = song.mediaType || inferMediaType(song.filename, song.mimeType);
  return {
    id: song.id,
    title: song.title,
    originalName: song.originalName,
    url: buildAudioUrl(req, song.filename),
    size: song.size,
    mimeType: song.mimeType,
    mediaType,
    uploadedAt: song.uploadedAt,
    source: song.source ?? 'upload',
    sourceUrl: song.sourceUrl,
    favorite: Boolean(song.favorite),
    duration: typeof song.duration === 'number' && Number.isFinite(song.duration) ? song.duration : undefined,
    notes: typeof song.notes === 'string' && song.notes.trim() ? song.notes.trim() : undefined,
    order: typeof song.order === 'number' && Number.isFinite(song.order) ? song.order : undefined,
  };
}

function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split('.').map((p) => Number.parseInt(p, 10));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 192 && b === 0) return true; // TEST-NET-1 / IETF protocol
  if (a === 198 && (b === 18 || b === 19)) return true; // Benchmarking
  if (a >= 224) return true; // Multicast & reserved
  return false;
}

function isPrivateOrReservedIp(ip: string): boolean {
  const normalized = ip.trim().toLowerCase();
  const kind = net.isIP(normalized);
  if (kind === 4) return isPrivateOrReservedIpv4(normalized);
  if (kind === 6) {
    if (normalized === '::' || normalized === '::1') return true;
    // IPv4-mapped IPv6 addresses like ::ffff:127.0.0.1
    if (normalized.startsWith('::ffff:')) {
      const mapped = normalized.slice(7);
      if (net.isIP(mapped) === 4) return isPrivateOrReservedIpv4(mapped);
    }
    // Unique local (fc00::/7) and link-local (fe80::/10) and multicast (ff00::/8)
    if (/^(fc|fd|fe8|fe9|fea|feb|ff)/.test(normalized)) return true;
    return false;
  }
  return true;
}

function isBlockedHostname(hostname: string): boolean {
  const lower = hostname.trim().toLowerCase().replace(/\.$/, '');
  if (!lower) return true;
  if (
    lower === 'localhost' ||
    lower.endsWith('.localhost') ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal') ||
    lower === 'metadata.google.internal' ||
    lower === 'metadata'
  ) {
    return true;
  }
  return false;
}

function normalizeDirectDownloadUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase();
    if (host === 'dropbox.com' || host === 'www.dropbox.com') {
      if (parsed.searchParams.get('dl') === '0') {
        parsed.searchParams.set('dl', '1');
        return parsed.toString();
      }
      if (!parsed.searchParams.has('dl') && !parsed.searchParams.has('raw')) {
        parsed.searchParams.set('dl', '1');
        return parsed.toString();
      }
    }
    return rawUrl;
  } catch {
    return rawUrl;
  }
}

async function assertPublicHttpUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('الرابط غير صالح. يرجى إدخال رابط يبدأ بـ http:// أو https://');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('يُسمح فقط بروابط http و https');
  }
  if (parsed.username || parsed.password) {
    throw new Error('الروابط التي تحتوي على بيانات تسجيل دخول غير مسموح بها');
  }

  const host = parsed.hostname.replace(/^\[|\]$/g, '');
  if (isBlockedHostname(host)) {
    throw new Error('لا يُسمح بالتحميل من عناوين محلية أو داخلية');
  }

  if (net.isIP(host) !== 0) {
    if (isPrivateOrReservedIp(host)) {
      throw new Error('لا يُسمح بالتحميل من عناوين شبكة خاصة أو داخلية');
    }
    return parsed;
  }

  let resolvedAddresses: dns.LookupAddress[];
  try {
    resolvedAddresses = await dns.promises.lookup(host, { all: true, verbatim: true });
  } catch {
    throw new Error('تعذر الوصول إلى النطاق المطلوب. تأكد من صحة الرابط والاتصال بالإنترنت');
  }

  if (!resolvedAddresses || resolvedAddresses.length === 0) {
    throw new Error('تعذر تحليل عنوان النطاق');
  }

  for (const addr of resolvedAddresses) {
    if (isPrivateOrReservedIp(addr.address)) {
      throw new Error('لا يُسمح بالتحميل من عناوين شبكة خاصة أو داخلية');
    }
  }

  return parsed;
}

function parseFilenameFromContentDisposition(headerValue: string | null): string | null {
  if (!headerValue) return null;
  const starMatch = /filename\*\s*=\s*UTF-8''([^;]+)/i.exec(headerValue);
  if (starMatch?.[1]) {
    try {
      return decodeURIComponent(starMatch[1].trim().replace(/^["']|["']$/g, ''));
    } catch {
      // fallback below
    }
  }
  const plainMatch = /filename\s*=\s*"?([^";]+)"?/i.exec(headerValue);
  if (plainMatch?.[1]) {
    return plainMatch[1].trim();
  }
  return null;
}

function detectMediaExtFromMagicBytes(
  buf: Buffer,
  contentType: string,
  candidateName: string
): string | null {
  if (buf.length < 4) return null;
  const ct = contentType.split(';')[0].trim().toLowerCase();
  const urlExt = path.extname(candidateName).toLowerCase();

  // ID3 tag (MP3)
  if (buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33) return '.mp3';
  // MPEG ADTS/MP3 frame sync
  if (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0) {
    const layerBits = (buf[1] >> 1) & 0x03;
    if (layerBits === 0x00) return '.aac';
    return '.mp3';
  }
  // RIFF containers: WAV or AVI
  if (buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF') {
    const formType = buf.subarray(8, 12).toString('ascii');
    if (formType === 'WAVE') return '.wav';
    if (formType === 'AVI ') return '.avi';
  }
  // EBML containers: WebM / MKV
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) {
    if (ct === 'video/x-matroska' || ct === 'video/mkv' || urlExt === '.mkv') return '.mkv';
    return '.webm';
  }
  // OGG
  if (buf.subarray(0, 4).toString('ascii') === 'OggS') return '.ogg';
  // FLAC
  if (buf.subarray(0, 4).toString('ascii') === 'fLaC') return '.flac';
  // ISO BMFF containers (MP4 / M4A / M4V / MOV / AVIF)
  if (buf.length >= 12 && buf.subarray(4, 8).toString('ascii') === 'ftyp') {
    const brand = buf.subarray(8, 12).toString('ascii');
    if (brand === 'avif' || brand === 'avis' || urlExt === '.avif') return '.avif';
    if (brand === 'M4A ' || brand === 'M4B ' || brand === 'M4P ') return '.m4a';
    if (brand === 'qt  ' || urlExt === '.mov' || ct === 'video/quicktime') return '.mov';
    if (ct.startsWith('audio/') || urlExt === '.m4a') return '.m4a';
    if (urlExt === '.m4v') return '.m4v';
    return '.mp4';
  }
  // Images
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return '.jpg';
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return '.png';
  }
  if (buf.subarray(0, 4).toString('ascii') === 'GIF8') return '.gif';
  if (buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') {
    return '.webp';
  }
  if (buf[0] === 0x42 && buf[1] === 0x4d) return '.bmp';
  // PDF & ZIP/Office OpenXML
  if (buf.subarray(0, 4).toString('ascii') === '%PDF') return '.pdf';
  if (buf[0] === 0x50 && buf[1] === 0x4b && (buf[2] === 0x03 || buf[2] === 0x05)) {
    if (DOCUMENT_EXTENSIONS.has(urlExt)) return urlExt;
    return '.zip';
  }
  return null;
}

function resolveExtFromMimeOrUrl(contentType: string, candidateName: string): string | null {
  const ct = contentType.split(';')[0].trim().toLowerCase();
  const ext = path.extname(candidateName).toLowerCase();
  if (ct === 'audio/mpeg' || ct === 'audio/mp3') return '.mp3';
  if (ct === 'audio/wav' || ct === 'audio/x-wav' || ct === 'audio/wave') return '.wav';
  if (ct === 'audio/mp4' || ct === 'audio/x-m4a' || ct === 'audio/m4a') return '.m4a';
  if (ct === 'audio/aac' || ct === 'audio/x-aac') return '.aac';
  if (ct === 'audio/ogg' || ct === 'application/ogg') return '.ogg';
  if (ct === 'audio/flac' || ct === 'audio/x-flac') return '.flac';
  if (ct === 'video/mp4' || ct === 'video/x-m4v') return ext === '.m4v' ? '.m4v' : '.mp4';
  if (ct === 'video/webm') return '.webm';
  if (ct === 'video/quicktime') return '.mov';
  if (ct === 'video/x-matroska' || ct === 'video/mkv') return '.mkv';
  if (ct === 'video/x-msvideo' || ct === 'video/avi') return '.avi';
  if (ct === 'image/jpeg') return ext === '.jpeg' ? '.jpeg' : '.jpg';
  if (ct === 'image/png') return '.png';
  if (ct === 'image/gif') return '.gif';
  if (ct === 'image/webp') return '.webp';
  if (ct === 'image/bmp') return '.bmp';
  if (ct === 'image/avif') return '.avif';
  if (ct === 'application/pdf') return '.pdf';
  if (ct === 'application/json') return '.json';
  if (ct === 'text/csv') return '.csv';
  if (ct === 'text/markdown') return '.md';
  if (ct === 'text/plain') return ext === '.md' || ext === '.csv' || ext === '.json' ? ext : '.txt';
  if (ct === 'application/zip' || ct === 'application/x-zip-compressed') return '.zip';
  if (ALLOWED_EXTENSIONS.has(ext)) return ext;
  return null;
}

function buildSafeDownloadDisposition(displayTitle: string, ext: string): string {
  const cleaned = displayTitle.replace(/[\r\n"\\/]/g, '').trim() || 'media';
  const withExt = cleaned.toLowerCase().endsWith(ext) ? cleaned : `${cleaned}${ext}`;
  const encoded = encodeURIComponent(withExt).replace(/'/g, '%27');
  return `attachment; filename="media${ext}"; filename*=UTF-8''${encoded}`;
}

function getLocalIpv4Addresses(): string[] {
  const nets = os.networkInterfaces();
  const addresses: string[] = [];
  for (const name of Object.keys(nets)) {
    const entries = nets[name];
    if (!entries) continue;
    for (const entry of entries) {
      if (
        entry.family === 'IPv4' &&
        !entry.internal &&
        !entry.address.startsWith('169.254.')
      ) {
        addresses.push(entry.address);
      }
    }
  }
  return Array.from(new Set(addresses));
}

function normalizeForSearch(input: string): string {
  return input
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '') // Strip Arabic diacritics & tatweel
    .replace(/[أإآٱ]/g, 'ا') // Unify alef forms
    .replace(/ة/g, 'ه') // Taa marbuta -> Haa
    .replace(/ى/g, 'ي') // Alef maqsura -> Yaa
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ') // Strip punctuation/symbols
    .replace(/\s+/g, ' ')
    .trim();
}

function stripArabicDefiniteArticle(word: string): string {
  if (word.length > 4 && word.startsWith('ال')) {
    return word.slice(2);
  }
  return word;
}

function levenshteinDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  let prev = new Array<number>(n + 1);
  let curr = new Array<number>(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;

  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= n; j++) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  return prev[n];
}

function stringSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const maxLen = Math.max(a.length, b.length);
  const dist = levenshteinDistance(a, b);
  return Math.max(0, 1 - dist / maxLen);
}

function scoreSongMatch(rawQuery: string, title: string, originalName: string): number {
  const query = normalizeForSearch(rawQuery);
  if (!query) return 0;

  const titleNorm = normalizeForSearch(title);
  const originalNorm = normalizeForSearch(originalName.replace(/\.[^/.]+$/, ''));

  const scoreAgainst = (target: string): number => {
    if (!target) return 0;
    if (target === query) return 1.0;
    if (target.startsWith(query)) return 0.94;
    if (target.includes(query)) {
      const ratio = query.length / target.length;
      return Math.min(0.92, 0.78 + ratio * 0.14);
    }
    if (query.includes(target) && target.length >= 3) {
      return 0.76;
    }

    const qTokens = query.split(' ').filter(Boolean);
    const tTokens = target.split(' ').filter(Boolean);
    if (qTokens.length === 0 || tTokens.length === 0) return 0;

    let tokenScoreSum = 0;
    for (const qt of qTokens) {
      const qStem = stripArabicDefiniteArticle(qt);
      let bestForToken = 0;
      for (const tt of tTokens) {
        const tStem = stripArabicDefiniteArticle(tt);
        if (qt === tt || qStem === tStem) {
          bestForToken = 1;
          break;
        }
        if (tt.includes(qStem) || qStem.includes(tStem)) {
          if (Math.min(qStem.length, tStem.length) >= 2) {
            bestForToken = Math.max(bestForToken, 0.85);
            continue;
          }
        }
        const sim = Math.max(stringSimilarity(qt, tt), stringSimilarity(qStem, tStem));
        if (sim > bestForToken) {
          bestForToken = sim;
        }
      }
      tokenScoreSum += bestForToken;
    }

    const tokenCoverage = tokenScoreSum / qTokens.length;
    const fullSim = stringSimilarity(query, target);

    // Sliding window similarity for multi-word titles when voice input matches a phrase
    let windowBest = 0;
    if (tTokens.length > qTokens.length) {
      const wLen = qTokens.length;
      for (let i = 0; i <= tTokens.length - wLen; i++) {
        const slice = tTokens.slice(i, i + wLen).join(' ');
        const sim = stringSimilarity(query, slice);
        if (sim > windowBest) windowBest = sim;
      }
    }

    const combined = Math.max(fullSim, windowBest, tokenCoverage * 0.92);
    return Number(combined.toFixed(4));
  };

  // Prioritize the clean phonetic title heavily over the raw filename
  const titleScore = scoreAgainst(titleNorm);
  const origScore = scoreAgainst(originalNorm) * 0.88;
  return Math.max(titleScore, origScore);
}

// Configure Multer disk storage with safe random filenames
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    ensureStorageReady();
    cb(null, UPLOADS_DIR);
  },
  filename: (_req, file, cb) => {
    const decoded = decodeOriginalFilename(file.originalname);
    const ext = path.extname(decoded).toLowerCase();
    const safeExt = ALLOWED_EXTENSIONS.has(ext) ? ext : '.mp3';
    cb(null, `${crypto.randomUUID()}${safeExt}`);
  },
});

const upload = multer({
  storage,
  limits: {
    fileSize: MAX_FILE_SIZE_BYTES,
    files: MAX_FILES_PER_UPLOAD,
  },
  fileFilter: (_req, file, cb) => {
    const decoded = decodeOriginalFilename(file.originalname);
    const ext = path.extname(decoded).toLowerCase();
    const extOk = ALLOWED_EXTENSIONS.has(ext);
    const mime = (file.mimetype || '').toLowerCase();
    const mimeOk =
      !mime ||
      ALLOWED_MIMES.has(mime) ||
      mime.startsWith('audio/') ||
      mime.startsWith('video/') ||
      mime.startsWith('image/') ||
      mime.startsWith('text/') ||
      mime.startsWith('application/');
    if (extOk && mimeOk) {
      cb(null, true);
    } else {
      cb(
        new Error(
          'صيغة الملف غير مدعومة. الصيغ المدعومة تشمل الصوتيات والفيديوهات والصور وملفات PDF و المستندات.'
        )
      );
    }
  },
});

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

// Enable wildcard CORS only for public/ESP32/media endpoints (never on admin-authenticated routes)
const publicCors = cors({
  origin: '*',
  methods: ['GET', 'HEAD', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: [
    'Content-Type',
    'Range',
    'Accept',
    'X-API-Key',
    'Authorization',
    'X-Upload-Id',
    'X-Chunk-Index',
  ],
  exposedHeaders: ['Content-Range', 'Accept-Ranges', 'Content-Length', 'Content-Type'],
});

app.use((req: Request, res: Response, next: NextFunction) => {
  if (
    req.path.startsWith('/api/admin') ||
    req.path.startsWith('/api/storage') ||
    req.path.startsWith('/api/infinityfree')
  ) {
    res.setHeader('Cache-Control', 'no-store');
    next();
    return;
  }
  publicCors(req, res, next);
});
app.use(express.json({ limit: '1mb' }));

// Static audio file serving with explicit HTTP Range Requests / Streaming (206 Partial Content)
// Automatically pulls missing files from InfinityFree permanent storage into local cache.
async function streamAudioFile(req: Request, res: Response): Promise<void> {
  try {
    const requested = req.params.filename;
    if (!requested) {
      res.status(404).json({ error: 'الملف غير موجود' });
      return;
    }

    let decodedName = requested;
    try {
      decodedName = decodeURIComponent(requested);
    } catch {
      res.status(400).json({ error: 'اسم ملف غير صالح' });
      return;
    }

    const filePath = getSafeUploadPath(decodedName);
    if (!filePath) {
      res.status(404).json({ error: 'الملف الصوتي غير موجود' });
      return;
    }

    if (!fs.existsSync(filePath) && infinityFree.isCloudConfigured()) {
      await infinityFree.downloadMediaFileToLocal(decodedName, filePath);
    }

    if (!fs.existsSync(filePath)) {
      res.status(404).json({ error: 'الملف الصوتي غير موجود' });
      return;
    }

    const stat = fs.statSync(filePath);
    if (!stat.isFile()) {
      res.status(404).json({ error: 'الملف الصوتي غير موجود' });
      return;
    }

  const fileSize = stat.size;
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_BY_EXT[ext] || 'audio/mpeg';
  const rangeHeader = req.headers.range;

  res.setHeader('Content-Type', contentType);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  const forceAttachment = req.query.download === '1' || !INLINE_SAFE_EXTENSIONS.has(ext);
  if (forceAttachment) {
    const matchedSong = readSongs().find((song) => song.filename === decodedName);
    res.setHeader(
      'Content-Disposition',
      buildSafeDownloadDisposition(matchedSong?.title || 'file', ext)
    );
  }

  if (rangeHeader) {
    const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
    if (!match) {
      res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
      return;
    }

    const startStr = match[1];
    const endStr = match[2];
    let start: number;
    let end: number;

    if (startStr === '' && endStr !== '') {
      const suffixLen = Number.parseInt(endStr, 10);
      if (Number.isNaN(suffixLen) || suffixLen <= 0) {
        res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
        return;
      }
      start = Math.max(0, fileSize - suffixLen);
      end = fileSize - 1;
    } else {
      start = startStr === '' ? 0 : Number.parseInt(startStr, 10);
      end = endStr === '' ? fileSize - 1 : Number.parseInt(endStr, 10);
    }

    if (
      Number.isNaN(start) ||
      Number.isNaN(end) ||
      start < 0 ||
      end < start ||
      start >= fileSize
    ) {
      res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
      return;
    }

    end = Math.min(end, fileSize - 1);
    const chunkSize = end - start + 1;

    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${fileSize}`);
    res.setHeader('Content-Length', String(chunkSize));

    if (req.method === 'HEAD') {
      res.end();
      return;
    }

    const stream = fs.createReadStream(filePath, { start, end });
    stream.on('error', () => {
      if (!res.headersSent) res.status(500).end();
    });
    stream.pipe(res);
    return;
  }

  res.status(200);
  res.setHeader('Content-Length', String(fileSize));

  if (req.method === 'HEAD') {
    res.end();
    return;
  }

    const stream = fs.createReadStream(filePath);
    stream.on('error', () => {
      if (!res.headersSent) res.status(500).end();
    });
    stream.pipe(res);
  } catch {
    if (!res.headersSent) {
      res.status(500).json({ error: 'تعذر بث الملف المطلوب' });
    }
  }
}

app.get('/uploads/:filename', (req: Request, res: Response) => {
  void streamAudioFile(req, res);
});
app.head('/uploads/:filename', (req: Request, res: Response) => {
  void streamAudioFile(req, res);
});

// REST API: ESP32 API key management (for dashboard)
app.get('/api/esp32/key', (_req: Request, res: Response) => {
  const info = getEsp32ApiKeyInfo();
  res.json({
    apiKey: info.apiKey,
    length: info.apiKey.length,
    source: info.source,
    headerName: 'X-API-Key',
  });
});

app.post('/api/esp32/key/regenerate', (_req: Request, res: Response) => {
  const current = getEsp32ApiKeyInfo();
  if (current.source === 'env') {
    res.status(409).json({
      error: 'الرمز الحالي مضبوط عبر متغير البيئة ESP32_API_KEY ولا يمكن تغييره من الواجهة.',
    });
    return;
  }
  const nextKey = generateApiKey16();
  writeApiKeyAtomic(nextKey);
  void infinityFree.saveSetting('esp32_api_key', nextKey).catch(() => {});
  res.json({
    apiKey: nextKey,
    length: nextKey.length,
    source: 'generated',
    headerName: 'X-API-Key',
  });
});

// REST API: Key-protected full files/media list for ESP32 & AI (requires 16-char alphanumeric API key)
app.get('/api/esp32/songs', requireEsp32ApiKey, (req: Request, res: Response) => {
  const validTypes = new Set(['audio', 'video', 'image', 'document']);
  const rawType = typeof req.query.type === 'string' ? req.query.type : '';
  const typeFilter = validTypes.has(rawType) ? (rawType as MediaCategory) : null;
  const allSongs = readSongs();
  const songs = typeFilter
    ? allSongs.filter((s) => (s.mediaType || inferMediaType(s.filename, s.mimeType)) === typeFilter)
    : allSongs;

  res.json({
    ok: true,
    count: songs.length,
    songs: songs.map((song) => ({
      id: song.id,
      title: song.title,
      type: song.mediaType || inferMediaType(song.filename, song.mimeType),
      mimeType: song.mimeType,
      size: song.size,
      url: buildAudioUrl(req, song.filename),
      downloadUrl: `${buildAudioUrl(req, song.filename)}?download=1`,
    })),
  });
});

// REST API: Key-protected fuzzy search for ESP32
app.get('/api/esp32/search', requireEsp32ApiKey, (req: Request, res: Response) => {
  const rawQuery = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  const typeFilter =
    req.query.type === 'audio' || req.query.type === 'video' ? req.query.type : null;

  if (!rawQuery) {
    res.json({ found: false });
    return;
  }

  const allSongs = readSongs();
  const songs = typeFilter
    ? allSongs.filter((s) => (s.mediaType || inferMediaType(s.filename, s.mimeType)) === typeFilter)
    : allSongs;

  let best: MatchCandidate | null = null;
  for (const song of songs) {
    const score = scoreSongMatch(rawQuery, song.title, song.originalName);
    if (!best || score > best.score) best = { song, score };
  }

  if (!best || best.score < 0.42) {
    res.json({ found: false });
    return;
  }

  res.json({
    found: true,
    id: best.song.id,
    title: best.song.title,
    type: best.song.mediaType || inferMediaType(best.song.filename, best.song.mimeType),
    url: buildAudioUrl(req, best.song.filename),
  });
});

// REST API: Key-protected random track for ESP32
app.get('/api/esp32/random', requireEsp32ApiKey, (req: Request, res: Response) => {
  const typeFilter =
    req.query.type === 'audio' || req.query.type === 'video' ? req.query.type : null;
  const allSongs = readSongs();
  const songs = typeFilter
    ? allSongs.filter((s) => (s.mediaType || inferMediaType(s.filename, s.mimeType)) === typeFilter)
    : allSongs;

  if (songs.length === 0) {
    res.json({ found: false });
    return;
  }
  const picked = songs[crypto.randomInt(0, songs.length)];
  res.json({
    found: true,
    id: picked.id,
    title: picked.title,
    type: picked.mediaType || inferMediaType(picked.filename, picked.mimeType),
    url: buildAudioUrl(req, picked.filename),
  });
});

// REST API: Lightweight list for ESP32 (or full details with ?full=1 for dashboard)
app.get('/api/songs', (req: Request, res: Response) => {
  const providedKey = extractRequestApiKey(req);
  if (providedKey) {
    const { apiKey } = getEsp32ApiKeyInfo();
    if (!verifyApiKeyConstantTime(providedKey, apiKey)) {
      res.status(401).json({ ok: false, error: 'رمز API غير صحيح' });
      return;
    }
  }

  const typeFilter =
    req.query.type === 'audio' || req.query.type === 'video' ? req.query.type : null;
  const allSongs = readSongs();
  const songs = typeFilter
    ? allSongs.filter((s) => (s.mediaType || inferMediaType(s.filename, s.mimeType)) === typeFilter)
    : allSongs;

  if (req.query.full === '1') {
    const detailed = songs.map((song) => serializeSongFull(req, song));
    const totalSize = detailed.reduce((sum, item) => sum + (item.size || 0), 0);
    res.json({
      songs: detailed,
      count: detailed.length,
      totalSize,
    });
    return;
  }

  // Lean JSON array specifically sized for ESP32 memory
  const leanList = songs.map((song) => ({
    id: song.id,
    title: song.title,
    url: buildAudioUrl(req, song.filename),
  }));
  res.json(leanList);
});

// REST API: Fuzzy Arabic & English search for ESP32 AI voice commands
app.get('/api/search', (req: Request, res: Response) => {
  const rawQuery = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  const includeDebug = req.query.debug === '1';
  const typeFilter =
    req.query.type === 'audio' || req.query.type === 'video' ? req.query.type : null;

  if (!rawQuery) {
    res.json({ found: false });
    return;
  }

  const allSongs = readSongs();
  const songs = typeFilter
    ? allSongs.filter((s) => (s.mediaType || inferMediaType(s.filename, s.mimeType)) === typeFilter)
    : allSongs;
  if (songs.length === 0) {
    res.json({ found: false });
    return;
  }

  let best: MatchCandidate | null = null;
  for (const song of songs) {
    const score = scoreSongMatch(rawQuery, song.title, song.originalName);
    if (!best || score > best.score) {
      best = { song, score };
    }
  }

  const MIN_MATCH_THRESHOLD = 0.42;
  if (!best || best.score < MIN_MATCH_THRESHOLD) {
    res.json(
      includeDebug
        ? {
            found: false,
            normalizedQuery: normalizeForSearch(rawQuery),
            score: best ? Number(best.score.toFixed(2)) : 0,
          }
        : { found: false }
    );
    return;
  }

  const payload: Record<string, unknown> = {
    found: true,
    id: best.song.id,
    title: best.song.title,
    url: buildAudioUrl(req, best.song.filename),
  };

  if (includeDebug) {
    payload.score = Number(best.score.toFixed(2));
    payload.normalizedQuery = normalizeForSearch(rawQuery);
    payload.mediaType = best.song.mediaType || inferMediaType(best.song.filename, best.song.mimeType);
  }

  res.json(payload);
});

// REST API: Random song endpoint for ESP32 voice command
app.get('/api/random', (req: Request, res: Response) => {
  const typeFilter =
    req.query.type === 'audio' || req.query.type === 'video' ? req.query.type : null;
  const allSongs = readSongs();
  const songs = typeFilter
    ? allSongs.filter((s) => (s.mediaType || inferMediaType(s.filename, s.mimeType)) === typeFilter)
    : allSongs;
  if (songs.length === 0) {
    res.json({ found: false });
    return;
  }
  const index = crypto.randomInt(0, songs.length);
  const picked = songs[index];
  res.json({
    found: true,
    id: picked.id,
    title: picked.title,
    url: buildAudioUrl(req, picked.filename),
  });
});

// REST API: Local network / server info for ESP32 setup hints
app.get('/api/network', (req: Request, res: Response) => {
  res.json({
    baseUrl: getBaseUrl(req),
    localIps: getLocalIpv4Addresses(),
    port: PORT,
  });
});

// REST API: Upload single or multiple audio files
app.post('/api/upload', upload.array('files', MAX_FILES_PER_UPLOAD), async (req: Request, res: Response) => {
  const files = req.files as Express.Multer.File[] | undefined;
  if (!files || files.length === 0) {
    res.status(400).json({ error: 'يرجى اختيار ملف صوتي واحد على الأقل للرفع' });
    return;
  }

  let parsedTitles: string[] = [];
  const rawTitles = req.body?.titles;
  if (typeof rawTitles === 'string') {
    try {
      const jsonParsed: unknown = JSON.parse(rawTitles);
      if (Array.isArray(jsonParsed)) {
        parsedTitles = jsonParsed.map((item) => (typeof item === 'string' ? item : ''));
      } else {
        parsedTitles = [rawTitles];
      }
    } catch {
      parsedTitles = [rawTitles];
    }
  } else if (Array.isArray(rawTitles)) {
    parsedTitles = rawTitles.map((item) => (typeof item === 'string' ? item : ''));
  }

  const nowIso = new Date().toISOString();
  const added: SongRecord[] = files.map((file, idx) => {
    const decodedName = decodeOriginalFilename(file.originalname);
    const ext = path.extname(file.filename).toLowerCase();
    const customTitle = sanitizeTitleInput(parsedTitles[idx] || '');
    const title = customTitle || extractCleanTitle(decodedName);
    const resolvedMime = MIME_BY_EXT[ext] || file.mimetype || 'audio/mpeg';
    return {
      id: crypto.randomUUID().slice(0, 8),
      title,
      originalName: decodedName,
      filename: file.filename,
      size: file.size,
      mimeType: resolvedMime,
      mediaType: inferMediaType(file.filename, resolvedMime),
      uploadedAt: nowIso,
      source: 'upload' as const,
      favorite: false,
    };
  });

  await mutateSongsAtomic((existing) => ({
    next: [...added, ...existing],
    result: undefined,
  }));

  let cloudWarning: string | undefined;
  if (infinityFree.isCloudConfigured()) {
    try {
      await Promise.all(
        added.map(async (song, idx) => {
          await infinityFree.uploadMediaFile(files[idx].path, song.filename, song.mimeType);
          await infinityFree.upsertSong(song);
        })
      );
    } catch (err) {
      cloudWarning = err instanceof Error ? err.message : 'تم الحفظ مؤقتاً وتعذرت المزامنة مع InfinityFree';
    }
  }

  res.status(201).json({
    uploaded: added.map((song) => serializeSongFull(req, song)),
    cloudSynced: infinityFree.isCloudConfigured() && !cloudWarning,
    ...(cloudWarning ? { cloudWarning } : {}),
  });
});

// ---- Chunked Upload API (bypasses proxy request body size caps like 32MB on Cloud Run) ----
const CHUNK_SIZE_BYTES = 4 * 1024 * 1024; // 4 MB per chunk
const MAX_CHUNK_BYTES = 8 * 1024 * 1024;
const CHUNK_SESSION_TTL_MS = 2 * 60 * 60 * 1000;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface ChunkUploadSession {
  uploadId: string;
  originalName: string;
  title: string;
  ext: string;
  mimeType: string;
  expectedSize: number;
  receivedBytes: number;
  receivedChunks: Set<number>;
  tempFilename: string;
  createdAtMs: number;
}

const chunkSessions = new Map<string, ChunkUploadSession>();

function getSafeTempChunkPath(uploadId: string): string | null {
  if (!UUID_REGEX.test(uploadId)) return null;
  const resolved = path.resolve(UPLOADS_DIR, `.chunk-${uploadId}.part`);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep)) return null;
  return resolved;
}

function cleanupChunkSession(uploadId: string): void {
  const session = chunkSessions.get(uploadId);
  if (!session) return;
  chunkSessions.delete(uploadId);
  const safeTemp = getSafeTempChunkPath(uploadId);
  if (safeTemp && fs.existsSync(safeTemp)) {
    try {
      fs.unlinkSync(safeTemp);
    } catch {
      // Ignore cleanup error
    }
  }
}

setInterval(() => {
  const cutoff = Date.now() - CHUNK_SESSION_TTL_MS;
  for (const [id, session] of chunkSessions.entries()) {
    if (session.createdAtMs < cutoff) {
      cleanupChunkSession(id);
    }
  }
}, 15 * 60 * 1000).unref();

app.post('/api/upload/init', (req: Request, res: Response) => {
  const rawFilename = typeof req.body?.filename === 'string' ? req.body.filename.trim() : '';
  const rawTitle = typeof req.body?.title === 'string' ? req.body.title : '';
  const rawMime = typeof req.body?.mimeType === 'string' ? req.body.mimeType.toLowerCase() : '';
  const size = Number(req.body?.size);

  if (!rawFilename) {
    res.status(400).json({ error: 'اسم الملف مطلوب لبدء الرفع' });
    return;
  }
  if (!Number.isFinite(size) || size <= 0) {
    res.status(400).json({ error: 'حجم الملف غير صالح' });
    return;
  }
  if (size > MAX_FILE_SIZE_BYTES) {
    res.status(413).json({ error: 'حجم الملف يتجاوز الحد المسموح به (250 ميجابايت للملف الواحد)' });
    return;
  }

  const decodedName = decodeOriginalFilename(rawFilename);
  const ext = path.extname(decodedName).toLowerCase();
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    res.status(400).json({
      error:
        'صيغة الملف غير مدعومة. الصيغ المدعومة: MP3, WAV, M4A, AAC, OGG, FLAC, MP4, WEBM, MOV, MKV, M4V, AVI',
    });
    return;
  }

  const uploadId = crypto.randomUUID();
  const tempFilename = `.chunk-${uploadId}.part`;
  ensureStorageReady();
  const safeTemp = getSafeTempChunkPath(uploadId);
  if (!safeTemp) {
    res.status(500).json({ error: 'تعذر تهيئة مساحة التخزين المؤقتة' });
    return;
  }

  const session: ChunkUploadSession = {
    uploadId,
    originalName: decodedName,
    title: sanitizeTitleInput(rawTitle) || extractCleanTitle(decodedName),
    ext,
    mimeType: MIME_BY_EXT[ext] || (rawMime.startsWith('video/') ? 'video/mp4' : 'audio/mpeg'),
    expectedSize: Math.floor(size),
    receivedBytes: 0,
    receivedChunks: new Set<number>(),
    tempFilename,
    createdAtMs: Date.now(),
  };

  chunkSessions.set(uploadId, session);
  res.status(201).json({
    uploadId,
    chunkSize: CHUNK_SIZE_BYTES,
  });
});

app.post(
  '/api/upload/chunk',
  express.raw({ type: 'application/octet-stream', limit: MAX_CHUNK_BYTES }),
  async (req: Request, res: Response) => {
    const uploadId = typeof req.headers['x-upload-id'] === 'string' ? req.headers['x-upload-id'].trim() : '';
    const chunkIndexRaw =
      typeof req.headers['x-chunk-index'] === 'string' ? req.headers['x-chunk-index'].trim() : '';
    const chunkIndex = Number.parseInt(chunkIndexRaw, 10);

    if (!UUID_REGEX.test(uploadId) || !Number.isInteger(chunkIndex) || chunkIndex < 0) {
      res.status(400).json({ error: 'معرّف الرفع أو رقم الجزء غير صالح' });
      return;
    }

    const session = chunkSessions.get(uploadId);
    if (!session) {
      res.status(404).json({ error: 'جلسة الرفع غير موجودة أو انتهت صلاحيتها' });
      return;
    }

    const chunkBuf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    if (chunkBuf.length === 0) {
      res.status(400).json({ error: 'بيانات الجزء المرسل فارغة' });
      return;
    }

    const offset = chunkIndex * CHUNK_SIZE_BYTES;
    if (offset + chunkBuf.length > MAX_FILE_SIZE_BYTES) {
      cleanupChunkSession(uploadId);
      res.status(413).json({ error: 'حجم الملف يتجاوز الحد المسموح به (250 ميجابايت)' });
      return;
    }

    const safeTemp = getSafeTempChunkPath(uploadId);
    if (!safeTemp) {
      cleanupChunkSession(uploadId);
      res.status(500).json({ error: 'تعذر الوصول لمسار الحفظ المؤقت' });
      return;
    }

    try {
      const flag = fs.existsSync(safeTemp) ? 'r+' : 'w+';
      const handle = await fs.promises.open(safeTemp, flag);
      try {
        await handle.write(chunkBuf, 0, chunkBuf.length, offset);
      } finally {
        await handle.close();
      }
      if (!session.receivedChunks.has(chunkIndex)) {
        session.receivedChunks.add(chunkIndex);
        session.receivedBytes += chunkBuf.length;
      }
      res.json({ ok: true, chunkIndex, receivedBytes: session.receivedBytes });
    } catch {
      res.status(500).json({ error: 'تعذر كتابة جزء من الملف على الخادم' });
    }
  }
);

app.post('/api/upload/complete', async (req: Request, res: Response) => {
  const uploadId = typeof req.body?.uploadId === 'string' ? req.body.uploadId.trim() : '';
  if (!UUID_REGEX.test(uploadId)) {
    res.status(400).json({ error: 'معرّف الرفع غير صالح' });
    return;
  }

  const session = chunkSessions.get(uploadId);
  if (!session) {
    res.status(404).json({ error: 'جلسة الرفع غير موجودة أو انتهت صلاحيتها' });
    return;
  }

  const safeTemp = getSafeTempChunkPath(uploadId);
  if (!safeTemp || !fs.existsSync(safeTemp)) {
    cleanupChunkSession(uploadId);
    res.status(400).json({ error: 'لم يتم استلام بيانات الملف بعد' });
    return;
  }

  try {
    const stat = await fs.promises.stat(safeTemp);
    if (stat.size < 16 || stat.size > MAX_FILE_SIZE_BYTES) {
      cleanupChunkSession(uploadId);
      res.status(400).json({ error: 'حجم الملف النهائي غير صالح' });
      return;
    }

    // Sniff first 64 bytes to block HTML/script masquerading as media
    const headBuf = Buffer.alloc(64);
    const fd = await fs.promises.open(safeTemp, 'r');
    try {
      await fd.read(headBuf, 0, 64, 0);
    } finally {
      await fd.close();
    }
    const headAscii = headBuf.subarray(0, 32).toString('utf8').trimStart().toLowerCase();
    if (
      headAscii.startsWith('<!doctype') ||
      headAscii.startsWith('<html') ||
      headAscii.startsWith('<script')
    ) {
      cleanupChunkSession(uploadId);
      res.status(400).json({ error: 'محتوى الملف ليس ملف صوت أو فيديو صالحاً' });
      return;
    }

    const finalFilename = `${crypto.randomUUID()}${session.ext}`;
    const finalPath = getSafeUploadPath(finalFilename);
    if (!finalPath) {
      cleanupChunkSession(uploadId);
      res.status(500).json({ error: 'تعذر حفظ الملف على الخادم' });
      return;
    }

    await fs.promises.rename(safeTemp, finalPath);
    chunkSessions.delete(uploadId);

    const record: SongRecord = {
      id: crypto.randomUUID().slice(0, 8),
      title: session.title,
      originalName: session.originalName,
      filename: finalFilename,
      size: stat.size,
      mimeType: session.mimeType,
      mediaType: inferMediaType(finalFilename, session.mimeType),
      uploadedAt: new Date().toISOString(),
      source: 'upload',
      favorite: false,
    };

    await mutateSongsAtomic((existing) => ({
      next: [record, ...existing],
      result: undefined,
    }));

    let cloudWarning: string | undefined;
    if (infinityFree.isCloudConfigured()) {
      try {
        await infinityFree.uploadMediaFile(finalPath, finalFilename, session.mimeType);
        await infinityFree.upsertSong(record);
      } catch (err) {
        cloudWarning = err instanceof Error ? err.message : 'تم الحفظ مؤقتاً وتعذرت المزامنة مع InfinityFree';
      }
    }

    res.status(201).json({
      song: serializeSongFull(req, record),
      cloudSynced: infinityFree.isCloudConfigured() && !cloudWarning,
      ...(cloudWarning ? { cloudWarning } : {}),
    });
  } catch {
    cleanupChunkSession(uploadId);
    res.status(500).json({ error: 'تعذر إكمال حفظ الملف على الخادم' });
  }
});

app.delete('/api/upload/:uploadId', (req: Request, res: Response) => {
  const uploadId = req.params.uploadId;
  if (UUID_REGEX.test(uploadId)) {
    cleanupChunkSession(uploadId);
  }
  res.json({ ok: true });
});

// REST API: Download and save an audio file from an external direct URL (with strict SSRF & validation checks)
app.post('/api/import-url', async (req: Request, res: Response) => {
  const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
  const rawTitle = typeof req.body?.title === 'string' ? req.body.title : '';

  if (!rawUrl) {
    res.status(400).json({ error: 'يرجى لصق رابط تحميل الملف الصوتي' });
    return;
  }

  let currentUrl: URL;
  try {
    currentUrl = await assertPublicHttpUrl(normalizeDirectDownloadUrl(rawUrl));
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'الرابط غير صالح' });
    return;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 90_000);
  let tempPath: string | null = null;

  try {
    let response: globalThis.Response | null = null;
    const MAX_REDIRECTS = 5;

    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      response = await fetch(currentUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'MawjatSawt-MediaFetcher/2.0 (+Streaming)',
          Accept: 'audio/*,video/*,*/*;q=0.8',
        },
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location) {
          throw new Error('أعاد الخادم البعيد تحويلاً غير مكتمل');
        }
        if (hop === MAX_REDIRECTS) {
          throw new Error('تجاوز الرابط الحد الأقصى للتحويلات التلقائية');
        }
        const nextUrl = new URL(location, currentUrl).toString();
        currentUrl = await assertPublicHttpUrl(nextUrl);
        continue;
      }
      break;
    }

    if (!response || !response.ok) {
      const code = response?.status ?? 0;
      throw new Error(
        code === 404
          ? 'الملف غير موجود في الرابط المحدد (404)'
          : code === 403
            ? 'رفض الموقع البعيد الوصول إلى الملف (403). تأكد أن الرابط مباشر ومفتوح للتحميل'
            : `تعذر تحميل الملف من الرابط (HTTP ${code})`
      );
    }

    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    if (contentType.startsWith('text/html') || contentType.startsWith('application/xhtml')) {
      throw new Error(
        'هذا الرابط يفتح صفحة ويب وليس ملف صوت أو فيديو مباشر. يرجى إدخال رابط مباشر مثل MP3 أو WAV أو MP4 أو WEBM.'
      );
    }

    const contentLengthHeader = response.headers.get('content-length');
    if (contentLengthHeader) {
      const declaredSize = Number.parseInt(contentLengthHeader, 10);
      if (!Number.isNaN(declaredSize) && declaredSize > MAX_FILE_SIZE_BYTES) {
        throw new Error('حجم الملف في الرابط يتجاوز الحد المسموح به (250 ميجابايت)');
      }
    }

    if (!response.body) {
      throw new Error('الرابط لم يُرجع أي محتوى صوتي أو مرئي');
    }

    let safePathname = currentUrl.pathname || '';
    try {
      safePathname = decodeURIComponent(safePathname);
    } catch {
      // Keep raw pathname if percent-encoding is malformed
    }
    const urlFilename = path.basename(safePathname);
    const headerFilename = parseFilenameFromContentDisposition(response.headers.get('content-disposition'));
    const candidateName = headerFilename || urlFilename || 'media.mp3';

    ensureStorageReady();
    tempPath = path.resolve(UPLOADS_DIR, `.tmp-${crypto.randomUUID()}.part`);

    const writeStream = fs.createWriteStream(tempPath);
    const reader = response.body.getReader();
    let downloadedBytes = 0;
    const sniffChunks: Buffer[] = [];
    let sniffLength = 0;

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;
        downloadedBytes += value.byteLength;
        if (downloadedBytes > MAX_FILE_SIZE_BYTES) {
          await reader.cancel();
          throw new Error('حجم الملف يتجاوز الحد المسموح به (250 ميجابايت)');
        }
        const chunkBuf = Buffer.from(value);
        if (sniffLength < 64) {
          const take = chunkBuf.subarray(0, 64 - sniffLength);
          sniffChunks.push(take);
          sniffLength += take.length;
        }
        if (!writeStream.write(chunkBuf)) {
          await new Promise<void>((resolve) => writeStream.once('drain', resolve));
        }
      }
      writeStream.end();
      await new Promise<void>((resolve, reject) => {
        writeStream.once('finish', resolve);
        writeStream.once('error', reject);
      });
    } catch (streamErr) {
      writeStream.destroy();
      throw streamErr;
    }

    if (downloadedBytes < 16) {
      throw new Error('الملف الذي تم تنزيله فارغ أو تالف');
    }

    const headerBytes = Buffer.concat(sniffChunks);
    const headAscii = headerBytes.subarray(0, 32).toString('utf8').trimStart().toLowerCase();
    if (headAscii.startsWith('<!doctype') || headAscii.startsWith('<html') || headAscii.startsWith('<script')) {
      throw new Error(
        'الرابط أرجع صفحة HTML بدلاً من ملف صوت أو فيديو. يرجى استخدام رابط تحميل مباشر.'
      );
    }

    const magicExt = detectMediaExtFromMagicBytes(headerBytes, contentType, candidateName);
    const resolvedExt = magicExt || resolveExtFromMimeOrUrl(contentType, candidateName);
    if (!resolvedExt || !ALLOWED_EXTENSIONS.has(resolvedExt)) {
      throw new Error(
        'تعذر التحقق من أن الرابط يشير إلى ملف صوتي أو فيديو مدعوم (MP3, WAV, M4A, AAC, OGG, FLAC, MP4, WEBM, MOV, MKV, M4V, AVI).'
      );
    }

    const finalFilename = `${crypto.randomUUID()}${resolvedExt}`;
    const finalPath = getSafeUploadPath(finalFilename);
    if (!finalPath) {
      throw new Error('تعذر حفظ الملف على الخادم');
    }

    await fs.promises.rename(tempPath, finalPath);
    tempPath = null;

    const cleanOriginalName = path.extname(candidateName)
      ? candidateName
      : `${candidateName}${resolvedExt}`;
    const customTitle = sanitizeTitleInput(rawTitle);
    const finalTitle = customTitle || extractCleanTitle(cleanOriginalName);
    const finalMime = MIME_BY_EXT[resolvedExt] || 'audio/mpeg';

    const record: SongRecord = {
      id: crypto.randomUUID().slice(0, 8),
      title: finalTitle,
      originalName: cleanOriginalName,
      filename: finalFilename,
      size: downloadedBytes,
      mimeType: finalMime,
      mediaType: inferMediaType(finalFilename, finalMime),
      uploadedAt: new Date().toISOString(),
      source: 'url',
      sourceUrl: currentUrl.toString(),
      favorite: false,
    };

    await mutateSongsAtomic((existing) => ({
      next: [record, ...existing],
      result: undefined,
    }));

    let cloudWarning: string | undefined;
    if (infinityFree.isCloudConfigured()) {
      try {
        await infinityFree.uploadMediaFile(finalPath, finalFilename, finalMime);
        await infinityFree.upsertSong(record);
      } catch (err) {
        cloudWarning = err instanceof Error ? err.message : 'تم الحفظ مؤقتاً وتعذرت المزامنة مع InfinityFree';
      }
    }

    res.status(201).json({
      song: serializeSongFull(req, record),
      cloudSynced: infinityFree.isCloudConfigured() && !cloudWarning,
      ...(cloudWarning ? { cloudWarning } : {}),
    });
  } catch (err) {
    if (tempPath && fs.existsSync(tempPath)) {
      try {
        await fs.promises.unlink(tempPath);
      } catch {
        // Ignore cleanup errors
      }
    }
    const isAbort = err instanceof Error && err.name === 'AbortError';
    res.status(400).json({
      error: isAbort
        ? 'انتهت مهلة تحميل الملف من الرابط. جرّب رابطاً أسرع أو أصغر حجماً'
        : err instanceof Error
          ? err.message
          : 'تعذر تحميل الملف من الرابط',
    });
  } finally {
    clearTimeout(timeout);
  }
});

// REST API: Update phonetic title, favorite status, or measured duration for a song
app.patch('/api/songs/:id', async (req: Request, res: Response) => {
  const id = req.params.id;
  const outcome = await mutateSongsAtomic<
    | { status: 404; error: string }
    | { status: 400; error: string }
    | { status: 200; song: SongRecord }
  >((songs) => {
    const idx = songs.findIndex((song) => song.id === id);
    if (idx === -1) {
      return { result: { status: 404, error: 'الأغنية غير موجودة' } };
    }

    const nextSong: SongRecord = { ...songs[idx] };
    let changed = false;

    if (typeof req.body?.title === 'string') {
      const cleanTitle = sanitizeTitleInput(req.body.title);
      if (!cleanTitle) {
        return { result: { status: 400, error: 'يرجى إدخال اسم صوتي صالح للأغنية' } };
      }
      nextSong.title = cleanTitle;
      changed = true;
    }

    if (typeof req.body?.favorite === 'boolean') {
      nextSong.favorite = req.body.favorite;
      changed = true;
    }

    if (
      typeof req.body?.duration === 'number' &&
      Number.isFinite(req.body.duration) &&
      req.body.duration > 0 &&
      req.body.duration < 86400 * 7
    ) {
      nextSong.duration = Math.round(req.body.duration);
      changed = true;
    }

    if (typeof req.body?.notes === 'string') {
      const cleanNotes = req.body.notes.trim().slice(0, 1000);
      if (cleanNotes) {
        nextSong.notes = cleanNotes;
      } else {
        delete nextSong.notes;
      }
      changed = true;
    }

    if (
      typeof req.body?.order === 'number' &&
      Number.isFinite(req.body.order) &&
      req.body.order >= 0 &&
      req.body.order < 100000
    ) {
      nextSong.order = Math.floor(req.body.order);
      changed = true;
    }

    if (!changed) {
      return { result: { status: 400, error: 'لا توجد بيانات صالحة للتحديث' } };
    }

    const updated = [...songs];
    updated[idx] = nextSong;
    return { next: updated, result: { status: 200, song: nextSong } };
  });

  if (outcome.status !== 200) {
    res.status(outcome.status).json({ error: outcome.error });
    return;
  }

  void infinityFree
    .updateSong(id, {
      title: typeof req.body?.title === 'string' ? outcome.song.title : undefined,
      favorite: typeof req.body?.favorite === 'boolean' ? outcome.song.favorite : undefined,
      duration: typeof req.body?.duration === 'number' ? outcome.song.duration : undefined,
      notes: typeof req.body?.notes === 'string' ? outcome.song.notes || '' : undefined,
      order: typeof req.body?.order === 'number' ? outcome.song.order : undefined,
    })
    .catch(() => {});

  res.json(serializeSongFull(req, outcome.song));
});

// REST API: Delete a song from songs.json and uploads/ folder
app.delete('/api/songs/:id', async (req: Request, res: Response) => {
  const id = req.params.id;
  const target = await mutateSongsAtomic<SongRecord | null>((songs) => {
    const found = songs.find((song) => song.id === id) ?? null;
    if (!found) {
      return { result: null };
    }
    return {
      next: songs.filter((song) => song.id !== id),
      result: found,
    };
  });

  if (!target) {
    res.status(404).json({ error: 'الأغنية غير موجودة' });
    return;
  }

  const safePath = getSafeUploadPath(target.filename);
  if (safePath && fs.existsSync(safePath)) {
    try {
      await fs.promises.unlink(safePath);
    } catch {
      // Ignore unlink race errors
    }
  }

  void infinityFree.deleteSong(id, target.filename).catch(() => {});

  res.json({ deleted: true, id });
});

// REST API: Persist custom order for songs & files (reflected across UI, ESP32, and AI API)
app.post('/api/songs/reorder', async (req: Request, res: Response) => {
  const rawIds = req.body?.orderedIds;
  if (!Array.isArray(rawIds) || rawIds.length === 0) {
    res.status(400).json({ error: 'يرجى تمرير مصفوفة orderedIds صالحة' });
    return;
  }

  const orderedIds = rawIds.filter((id: unknown): id is string => typeof id === 'string' && id.trim().length > 0);
  if (orderedIds.length === 0) {
    res.status(400).json({ error: 'قائمة المعرّفات فارغة' });
    return;
  }

  const updatedList = await mutateSongsAtomic<SongRecord[]>((songs) => {
    const byId = new Map(songs.map((s) => [s.id, s]));
    const next: SongRecord[] = [];
    const seen = new Set<string>();

    for (const id of orderedIds) {
      const found = byId.get(id);
      if (found && !seen.has(id)) {
        seen.add(id);
        next.push({ ...found, order: next.length });
      }
    }
    for (const s of songs) {
      if (!seen.has(s.id)) {
        next.push({ ...s, order: next.length });
      }
    }
    return { next, result: next };
  });

  void infinityFree.reorderSongs(updatedList.map((s) => s.id)).catch(() => {});

  res.json({
    ok: true,
    count: updatedList.length,
    songs: updatedList.map((s) => serializeSongFull(req, s)),
  });
});

// REST API: Bulk actions on multiple songs/files (delete, favorite, unfavorite)
app.post('/api/songs/bulk', async (req: Request, res: Response) => {
  const action = typeof req.body?.action === 'string' ? req.body.action : '';
  const rawIds = req.body?.ids;
  if (!['delete', 'favorite', 'unfavorite'].includes(action)) {
    res.status(400).json({ error: 'الإجراء المطلوب غير مدعوم' });
    return;
  }
  if (!Array.isArray(rawIds) || rawIds.length === 0) {
    res.status(400).json({ error: 'يرجى تحديد عنصر واحد على الأقل' });
    return;
  }
  const idSet = new Set(
    rawIds.filter((id: unknown): id is string => typeof id === 'string' && id.trim().length > 0)
  );
  if (idSet.size === 0) {
    res.status(400).json({ error: 'قائمة العناصر المحددة غير صالحة' });
    return;
  }

  if (action === 'delete') {
    const removedRecords = await mutateSongsAtomic<SongRecord[]>((songs) => {
      const removed = songs.filter((s) => idSet.has(s.id));
      const kept = songs.filter((s) => !idSet.has(s.id)).map((s, idx) => ({ ...s, order: idx }));
      return { next: kept, result: removed };
    });

    for (const rec of removedRecords) {
      const safePath = getSafeUploadPath(rec.filename);
      if (safePath && fs.existsSync(safePath)) {
        try {
          await fs.promises.unlink(safePath);
        } catch {
          // Ignore unlink race
        }
      }
    }

    void infinityFree
      .bulkSongs(
        'delete',
        removedRecords.map((r) => r.id),
        removedRecords.map((r) => r.filename)
      )
      .catch(() => {});

    res.json({
      ok: true,
      action: 'delete',
      affected: removedRecords.length,
      ids: removedRecords.map((r) => r.id),
    });
    return;
  }

  const favValue = action === 'favorite';
  const result = await mutateSongsAtomic<{ affected: number; ids: string[] }>((songs) => {
    const touched: string[] = [];
    const next = songs.map((s) => {
      if (idSet.has(s.id)) {
        touched.push(s.id);
        return { ...s, favorite: favValue };
      }
      return s;
    });
    return { next, result: { affected: touched.length, ids: touched } };
  });

  void infinityFree.bulkSongs(action as 'favorite' | 'unfavorite', result.ids).catch(() => {});

  res.json({ ok: true, action, affected: result.affected, ids: result.ids });
});

// =========================================================================
// AI STORAGE & MEMORY VAULT API (Protected by 16-char API key)
// Supports: audio, video, images, documents, URL import, and key-value memory
// =========================================================================

// Unified single-JSON connection config (auto-discovery for AI agents & scripts)
app.get('/api/ai/manifest', requireEsp32ApiKey, (req: Request, res: Response) => {
  const { apiKey } = getEsp32ApiKeyInfo();
  const manifest = buildFullApiManifest(getBaseUrl(req), apiKey);
  res.json(manifest);
});

app.get('/api/ai/files', requireEsp32ApiKey, (req: Request, res: Response) => {
  const validTypes = new Set(['audio', 'video', 'image', 'document']);
  const rawType = typeof req.query.type === 'string' ? req.query.type : '';
  const typeFilter = validTypes.has(rawType) ? (rawType as MediaCategory) : null;
  const rawQ = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';

  let items = readSongs();
  if (typeFilter) {
    items = items.filter((s) => (s.mediaType || inferMediaType(s.filename, s.mimeType)) === typeFilter);
  }
  if (rawQ) {
    items = items.filter(
      (s) =>
        s.title.toLowerCase().includes(rawQ) ||
        s.originalName.toLowerCase().includes(rawQ) ||
        s.id.toLowerCase().includes(rawQ)
    );
  }

  res.json({
    ok: true,
    count: items.length,
    files: items.map((s) => {
      const url = buildAudioUrl(req, s.filename);
      return {
        ...serializeSongFull(req, s),
        type: s.mediaType || inferMediaType(s.filename, s.mimeType),
        url,
        downloadUrl: `${url}?download=1`,
      };
    }),
  });
});

app.get('/api/ai/files/:id', requireEsp32ApiKey, (req: Request, res: Response) => {
  const target = readSongs().find((s) => s.id === req.params.id);
  if (!target) {
    res.status(404).json({ ok: false, error: 'الملف غير موجود' });
    return;
  }
  const url = buildAudioUrl(req, target.filename);
  res.json({
    ok: true,
    file: {
      ...serializeSongFull(req, target),
      type: target.mediaType || inferMediaType(target.filename, target.mimeType),
      url,
      downloadUrl: `${url}?download=1`,
    },
  });
});

// Upload any supported file, image, video, or audio via API key (accepts field name "file" or "files")
app.post(
  '/api/ai/upload',
  requireEsp32ApiKey,
  upload.fields([
    { name: 'file', maxCount: MAX_FILES_PER_UPLOAD },
    { name: 'files', maxCount: MAX_FILES_PER_UPLOAD },
  ]),
  async (req: Request, res: Response) => {
    const fileMap = req.files as Record<string, Express.Multer.File[]> | undefined;
    const files = [...(fileMap?.file || []), ...(fileMap?.files || [])];
    if (files.length === 0) {
      res.status(400).json({ ok: false, error: 'يرجى إرفاق ملف واحد على الأقل في الحقل file أو files' });
      return;
    }

    const singleTitle = typeof req.body?.title === 'string' ? sanitizeTitleInput(req.body.title) : '';
    let parsedTitles: string[] = [];
    if (typeof req.body?.titles === 'string') {
      try {
        const parsed: unknown = JSON.parse(req.body.titles);
        if (Array.isArray(parsed)) parsedTitles = parsed.map((t) => (typeof t === 'string' ? t : ''));
      } catch {
        parsedTitles = [req.body.titles];
      }
    }

    const nowIso = new Date().toISOString();
    const added: SongRecord[] = files.map((file, idx) => {
      const decodedName = decodeOriginalFilename(file.originalname);
      const ext = path.extname(file.filename).toLowerCase();
      const customTitle = sanitizeTitleInput(parsedTitles[idx] || '') || (files.length === 1 ? singleTitle : '');
      const title = customTitle || extractCleanTitle(decodedName);
      const resolvedMime = MIME_BY_EXT[ext] || file.mimetype || 'application/octet-stream';
      return {
        id: crypto.randomUUID().slice(0, 8),
        title,
        originalName: decodedName,
        filename: file.filename,
        size: file.size,
        mimeType: resolvedMime,
        mediaType: inferMediaType(file.filename, resolvedMime),
        uploadedAt: nowIso,
        source: 'upload' as const,
        favorite: false,
      };
    });

    await mutateSongsAtomic((existing) => ({
      next: [...added, ...existing],
      result: undefined,
    }));

    if (infinityFree.isCloudConfigured()) {
      await Promise.all(
        added.map(async (song, idx) => {
          await infinityFree.uploadMediaFile(files[idx].path, song.filename, song.mimeType).catch(() => false);
          await infinityFree.upsertSong(song).catch(() => {});
        })
      );
    }

    const serialized = added.map((s) => {
      const url = buildAudioUrl(req, s.filename);
      return {
        ...serializeSongFull(req, s),
        type: s.mediaType || inferMediaType(s.filename, s.mimeType),
        url,
        downloadUrl: `${url}?download=1`,
      };
    });

    res.status(201).json({
      ok: true,
      count: serialized.length,
      files: serialized,
    });
  }
);

app.post('/api/ai/import-url', requireEsp32ApiKey, async (req: Request, res: Response) => {
  const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
  const rawTitle = typeof req.body?.title === 'string' ? req.body.title : '';
  if (!rawUrl) {
    res.status(400).json({ ok: false, error: 'يرجى تمرير رابط تحميل مباشر في الحقل url' });
    return;
  }

  let currentUrl: URL;
  try {
    currentUrl = await assertPublicHttpUrl(normalizeDirectDownloadUrl(rawUrl));
  } catch (err) {
    res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'الرابط غير صالح' });
    return;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 90_000);
  let tempPath: string | null = null;

  try {
    let response: globalThis.Response | null = null;
    for (let hop = 0; hop <= 5; hop++) {
      response = await fetch(currentUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'MawjatSawt-AIVault/2.0',
          Accept: '*/*',
        },
      });
      if (response.status >= 300 && response.status < 400) {
        const loc = response.headers.get('location');
        if (!loc || hop === 5) throw new Error('تجاوز الرابط الحد الأقصى للتحويلات');
        currentUrl = await assertPublicHttpUrl(new URL(loc, currentUrl).toString());
        continue;
      }
      break;
    }

    if (!response || !response.ok || !response.body) {
      throw new Error(`تعذر جلب الملف من الرابط (HTTP ${response?.status ?? 0})`);
    }

    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    if (contentType.startsWith('text/html') || contentType.startsWith('application/xhtml')) {
      throw new Error('هذا الرابط يعيد صفحة HTML وليس ملفاً مباشراً');
    }

    let safePathname = currentUrl.pathname || '';
    try {
      safePathname = decodeURIComponent(safePathname);
    } catch {
      // keep raw
    }
    const candidateName =
      parseFilenameFromContentDisposition(response.headers.get('content-disposition')) ||
      path.basename(safePathname) ||
      'file';

    ensureStorageReady();
    tempPath = path.resolve(UPLOADS_DIR, `.tmp-ai-${crypto.randomUUID()}.part`);
    const ws = fs.createWriteStream(tempPath);
    const reader = response.body.getReader();
    let downloadedBytes = 0;
    const sniffChunks: Buffer[] = [];
    let sniffLength = 0;

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;
        downloadedBytes += value.byteLength;
        if (downloadedBytes > MAX_FILE_SIZE_BYTES) {
          await reader.cancel();
          throw new Error('حجم الملف يتجاوز 250 ميجابايت');
        }
        const chunk = Buffer.from(value);
        if (sniffLength < 64) {
          const take = chunk.subarray(0, 64 - sniffLength);
          sniffChunks.push(take);
          sniffLength += take.length;
        }
        if (!ws.write(chunk)) {
          await new Promise<void>((resolve) => ws.once('drain', resolve));
        }
      }
      ws.end();
      await new Promise<void>((resolve, reject) => {
        ws.once('finish', resolve);
        ws.once('error', reject);
      });
    } catch (e) {
      ws.destroy();
      throw e;
    }

    if (downloadedBytes < 1) throw new Error('الملف المحمّل فارغ');

    const headerBytes = Buffer.concat(sniffChunks);
    const magicExt = detectMediaExtFromMagicBytes(headerBytes, contentType, candidateName);
    const resolvedExt = magicExt || resolveExtFromMimeOrUrl(contentType, candidateName);
    if (!resolvedExt || !ALLOWED_EXTENSIONS.has(resolvedExt)) {
      throw new Error('نوع الملف في الرابط غير مدعوم');
    }

    const finalFilename = `${crypto.randomUUID()}${resolvedExt}`;
    const finalPath = getSafeUploadPath(finalFilename);
    if (!finalPath) throw new Error('تعذر حفظ الملف على الخادم');
    await fs.promises.rename(tempPath, finalPath);
    tempPath = null;

    const cleanOriginalName = path.extname(candidateName)
      ? candidateName
      : `${candidateName}${resolvedExt}`;
    const finalMime = MIME_BY_EXT[resolvedExt] || 'application/octet-stream';
    const record: SongRecord = {
      id: crypto.randomUUID().slice(0, 8),
      title: sanitizeTitleInput(rawTitle) || extractCleanTitle(cleanOriginalName),
      originalName: cleanOriginalName,
      filename: finalFilename,
      size: downloadedBytes,
      mimeType: finalMime,
      mediaType: inferMediaType(finalFilename, finalMime),
      uploadedAt: new Date().toISOString(),
      source: 'url',
      sourceUrl: currentUrl.toString(),
      favorite: false,
    };

    await mutateSongsAtomic((existing) => ({
      next: [record, ...existing],
      result: undefined,
    }));

    if (infinityFree.isCloudConfigured()) {
      await infinityFree.uploadMediaFile(finalPath, finalFilename, finalMime).catch(() => false);
      await infinityFree.upsertSong(record).catch(() => {});
    }

    const url = buildAudioUrl(req, record.filename);
    res.status(201).json({
      ok: true,
      file: {
        ...serializeSongFull(req, record),
        type: record.mediaType || 'document',
        url,
        downloadUrl: `${url}?download=1`,
      },
    });
  } catch (err) {
    if (tempPath && fs.existsSync(tempPath)) {
      try {
        await fs.promises.unlink(tempPath);
      } catch {
        // ignore
      }
    }
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : 'تعذر تنزيل الملف من الرابط',
    });
  } finally {
    clearTimeout(timeout);
  }
});

app.delete('/api/ai/files/:id', requireEsp32ApiKey, async (req: Request, res: Response) => {
  const id = req.params.id;
  const target = await mutateSongsAtomic<SongRecord | null>((songs) => {
    const found = songs.find((s) => s.id === id) ?? null;
    if (!found) return { result: null };
    return { next: songs.filter((s) => s.id !== id), result: found };
  });

  if (!target) {
    res.status(404).json({ ok: false, error: 'الملف غير موجود' });
    return;
  }

  const safePath = getSafeUploadPath(target.filename);
  if (safePath && fs.existsSync(safePath)) {
    try {
      await fs.promises.unlink(safePath);
    } catch {
      // ignore
    }
  }
  void infinityFree.deleteSong(id, target.filename).catch(() => {});
  res.json({ ok: true, deleted: true, id });
});

// ---- AI Key-Value Memory Endpoints ----
const MAX_MEMORY_KEY_LENGTH = 120;
const MAX_MEMORY_VALUE_LENGTH = 100_000;

app.get('/api/ai/memory', requireEsp32ApiKey, (req: Request, res: Response) => {
  const rawQ = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
  let entries = readAiMemory();
  if (rawQ) {
    entries = entries.filter(
      (e) =>
        e.key.toLowerCase().includes(rawQ) ||
        e.value.toLowerCase().includes(rawQ) ||
        (e.tags || []).some((t) => t.toLowerCase().includes(rawQ))
    );
  }
  res.json({
    ok: true,
    count: entries.length,
    memory: entries,
  });
});

app.get('/api/ai/memory/:key', requireEsp32ApiKey, (req: Request, res: Response) => {
  const key = req.params.key.trim();
  const found = readAiMemory().find((e) => e.key === key);
  if (!found) {
    res.status(404).json({ ok: false, error: 'السجل غير موجود في ذاكرة الذكاء الاصطناعي' });
    return;
  }
  res.json({ ok: true, entry: found });
});

app.post('/api/ai/memory', requireEsp32ApiKey, async (req: Request, res: Response) => {
  const key = typeof req.body?.key === 'string' ? req.body.key.trim() : '';
  const rawValue = req.body?.value;
  const value =
    typeof rawValue === 'string'
      ? rawValue
      : rawValue !== undefined && rawValue !== null
        ? JSON.stringify(rawValue)
        : '';

  if (!key || key.length > MAX_MEMORY_KEY_LENGTH) {
    res.status(400).json({ ok: false, error: 'يرجى تمرير مفتاح key صالح (حتى 120 حرفاً)' });
    return;
  }
  if (!value || value.length > MAX_MEMORY_VALUE_LENGTH) {
    res.status(400).json({ ok: false, error: 'يرجى تمرير قيمة value صالحة (حتى 100,000 حرف)' });
    return;
  }

  const tags: string[] = Array.isArray(req.body?.tags)
    ? req.body.tags
        .filter((t: unknown): t is string => typeof t === 'string' && t.trim().length > 0)
        .map((t: string) => t.trim().slice(0, 40))
        .slice(0, 12)
    : [];

  const entry: AiMemoryRecord = {
    key,
    value,
    tags,
    updatedAt: new Date().toISOString(),
  };

  await mutateAiMemoryAtomic((entries) => {
    const filtered = entries.filter((e) => e.key !== key);
    return { next: [entry, ...filtered], result: undefined };
  });

  void infinityFree.upsertMemory(entry).catch(() => {});

  res.status(201).json({ ok: true, entry });
});

app.delete('/api/ai/memory/:key', requireEsp32ApiKey, async (req: Request, res: Response) => {
  const key = req.params.key.trim();
  const removed = await mutateAiMemoryAtomic<boolean>((entries) => {
    const exists = entries.some((e) => e.key === key);
    if (!exists) return { result: false };
    return { next: entries.filter((e) => e.key !== key), result: true };
  });

  if (!removed) {
    res.status(404).json({ ok: false, error: 'السجل غير موجود في ذاكرة الذكاء الاصطناعي' });
    return;
  }
  void infinityFree.deleteMemory(key).catch(() => {});
  res.json({ ok: true, deleted: true, key });
});

// =========================================================================
// ADMIN AUTHENTICATION FOR INFINITYFREE SETTINGS PAGE (scrypt + Bearer token)
// =========================================================================
function extractAdminBearerToken(req: Request): string {
  const auth = req.get('authorization');
  if (auth && auth.toLowerCase().startsWith('bearer ')) {
    return auth.slice(7).trim();
  }
  return '';
}

function requireAdminAuth(req: Request, res: Response, next: NextFunction): void {
  const token = extractAdminBearerToken(req);
  if (!verifyAdminToken(token)) {
    res.status(401).json({
      ok: false,
      error: 'هذه الصفحة محمية. يرجى تسجيل الدخول بكلمة مرور الأدمن أولاً.',
    });
    return;
  }
  next();
}

app.get('/api/admin/status', (req: Request, res: Response) => {
  const status = getAdminAuthStatus();
  const authenticated = verifyAdminToken(extractAdminBearerToken(req));
  res.json({ ...status, authenticated });
});

app.post('/api/admin/setup', async (req: Request, res: Response) => {
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const result = claimFirstRunAdminPassword(password);
  if (!result.ok) {
    res.status(result.status).json({ ok: false, error: result.error });
    return;
  }
  void infinityFree
    .saveSetting('admin_passcode_hash', JSON.stringify(result.hashRecord))
    .catch(() => {});
  res.status(201).json({
    ok: true,
    token: result.token,
    expiresIn: result.expiresIn,
    source: 'claimed',
  });
});

app.post('/api/admin/login', (req: Request, res: Response) => {
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
  const result = loginAdminWithPassword(password, clientIp);
  if (!result.ok) {
    res.status(result.status).json({ ok: false, error: result.error });
    return;
  }
  res.json({
    ok: true,
    token: result.token,
    expiresIn: result.expiresIn,
    ...getAdminAuthStatus(),
  });
});

app.post('/api/admin/logout', (req: Request, res: Response) => {
  revokeAdminToken(extractAdminBearerToken(req));
  res.json({ ok: true });
});

app.post('/api/admin/change-password', requireAdminAuth, (req: Request, res: Response) => {
  const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
  const result = changeClaimedAdminPassword(currentPassword, newPassword);
  if (!result.ok) {
    res.status(result.status).json({ ok: false, error: result.error });
    return;
  }
  void infinityFree
    .saveSetting('admin_passcode_hash', JSON.stringify(result.hashRecord))
    .catch(() => {});
  res.json({ ok: true, message: 'تم تحديث كلمة مرور الأدمن بنجاح.' });
});

// =========================================================================
// INFINITYFREE PERMANENT CLOUD STORAGE MANAGEMENT API (Admin Protected)
// =========================================================================
const INFINITYFREE_DIR = path.resolve(__dirname, 'infinityfree');
const DOWNLOADABLE_BRIDGE_FILES: Record<string, { filename: string; contentType: string }> = {
  'api.php': { filename: 'api.php', contentType: 'text/plain; charset=utf-8' },
  'config.php.example': { filename: 'config.php.example', contentType: 'text/plain; charset=utf-8' },
  'schema.sql': { filename: 'schema.sql', contentType: 'text/plain; charset=utf-8' },
  'README-AR.md': { filename: 'README-AR.md', contentType: 'text/markdown; charset=utf-8' },
};

app.get('/api/storage/status', requireAdminAuth, (_req: Request, res: Response) => {
  const status = infinityFree.getStatus();
  const localSongs = readSongs();
  const localMemory = readAiMemory();
  res.json({
    ...status,
    localFilesCount: localSongs.length,
    localMemoryCount: localMemory.length,
    localTotalSize: localSongs.reduce((sum, s) => sum + (s.size || 0), 0),
    envPresence: {
      INFINITYFREE_BRIDGE_URL: status.bridgeUrlSet,
      INFINITYFREE_BRIDGE_SECRET: status.bridgeSecretSet,
      INFINITYFREE_DB_HOST: status.mysqlHostSet,
      INFINITYFREE_DB_PORT: Boolean(process.env.INFINITYFREE_DB_PORT),
      INFINITYFREE_DB_NAME: status.mysqlDbSet,
      INFINITYFREE_DB_USER: status.mysqlUserSet,
      INFINITYFREE_DB_PASSWORD: status.mysqlPasswordSet,
      INFINITYFREE_FTP_HOST: Boolean(process.env.INFINITYFREE_FTP_HOST),
      INFINITYFREE_FTP_USER: Boolean(process.env.INFINITYFREE_FTP_USER),
      INFINITYFREE_FTP_PASSWORD: Boolean(process.env.INFINITYFREE_FTP_PASSWORD),
      INFINITYFREE_FTP_DIR: Boolean(process.env.INFINITYFREE_FTP_DIR),
    },
  });
});

app.post('/api/storage/test', requireAdminAuth, async (_req: Request, res: Response) => {
  const result = await infinityFree.testConnection();
  res.status(result.ok ? 200 : 400).json({
    ...result,
    status: infinityFree.getStatus(),
  });
});

app.post('/api/storage/test-suite', requireAdminAuth, async (_req: Request, res: Response) => {
  const { apiKey } = getEsp32ApiKeyInfo();
  const report = await infinityFree.runFullDiagnostics(UPLOADS_DIR, Boolean(apiKey));
  const status = infinityFree.getStatus();
  const localSongs = readSongs();
  const localMemory = readAiMemory();
  res.status(200).json({
    ...report,
    status: {
      ...status,
      localFilesCount: localSongs.length,
      localMemoryCount: localMemory.length,
      localTotalSize: localSongs.reduce((sum, s) => sum + (s.size || 0), 0),
      envPresence: report.envPresence,
    },
  });
});

app.post('/api/storage/sync', requireAdminAuth, async (_req: Request, res: Response) => {
  if (infinityFree.getDbMode() === 'unconfigured') {
    res.status(400).json({
      ok: false,
      error: 'لم يتم ضبط بيانات InfinityFree بعد. أضف بيانات الجسر أو قاعدة البيانات في متغيرات البيئة (Secrets) أولاً.',
    });
    return;
  }

  try {
    const localSongs = readSongs();
    const localMemory = readAiMemory();
    const { apiKey } = getEsp32ApiKeyInfo();
    const syncOutcome = await infinityFree.syncAllLocalToCloud(
      localSongs,
      localMemory,
      UPLOADS_DIR,
      apiKey
    );

    if (syncOutcome.snapshot) {
      await mutateSongsAtomic((existing) => {
        const byId = new Map<string, SongRecord>();
        for (const s of syncOutcome.snapshot!.songs) byId.set(s.id, s);
        for (const s of existing) {
          if (!byId.has(s.id)) byId.set(s.id, s);
        }
        return { next: Array.from(byId.values()), result: undefined };
      });
      await mutateAiMemoryAtomic((existing) => {
        const byKey = new Map<string, AiMemoryRecord>();
        for (const e of syncOutcome.snapshot!.memory) byKey.set(e.key, e);
        for (const e of existing) {
          if (!byKey.has(e.key)) byKey.set(e.key, e);
        }
        return { next: Array.from(byKey.values()), result: undefined };
      });
    }

    res.json({
      ok: true,
      pushedSongs: syncOutcome.pushedSongs,
      pushedFiles: syncOutcome.pushedFiles,
      pushedMemory: syncOutcome.pushedMemory,
      totalCloudSongs: syncOutcome.snapshot?.songs.length ?? 0,
      totalCloudMemory: syncOutcome.snapshot?.memory.length ?? 0,
      status: infinityFree.getStatus(),
    });
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'تعذرت المزامنة مع InfinityFree',
      status: infinityFree.getStatus(),
    });
  }
});

app.get('/api/infinityfree/bridge/:file', requireAdminAuth, (req: Request, res: Response) => {
  const key = req.params.file;
  const spec = Object.prototype.hasOwnProperty.call(DOWNLOADABLE_BRIDGE_FILES, key)
    ? DOWNLOADABLE_BRIDGE_FILES[key]
    : null;
  if (!spec) {
    res.status(404).json({ error: 'الملف غير موجود' });
    return;
  }
  const target = path.resolve(INFINITYFREE_DIR, spec.filename);
  if (!target.startsWith(INFINITYFREE_DIR + path.sep) || !fs.existsSync(target)) {
    res.status(404).json({ error: 'الملف غير متاح حالياً' });
    return;
  }
  res.setHeader('Content-Type', spec.contentType);
  res.setHeader('Content-Disposition', `attachment; filename="${spec.filename}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.sendFile(target);
});

// Error handler for Multer & API errors
app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
  if (!err) {
    next();
    return;
  }
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      res.status(413).json({ error: 'حجم الملف يتجاوز الحد المسموح به (250 ميجابايت للملف الواحد)' });
      return;
    }
    if (err.code === 'LIMIT_FILE_COUNT') {
      res.status(400).json({ error: 'الحد الأقصى للرفع في الدفعة الواحدة هو 20 ملفاً' });
      return;
    }
    res.status(400).json({ error: 'تعذر رفع الملف، يرجى المحاولة مرة أخرى' });
    return;
  }
  if (err instanceof Error) {
    res.status(400).json({ error: err.message });
    return;
  }
  res.status(500).json({ error: 'حدث خطأ غير متوقع في الخادم' });
});

async function bootstrapFromInfinityFree(): Promise<void> {
  if (infinityFree.getDbMode() === 'unconfigured') return;
  try {
    const snapshot = await infinityFree.loadAllFromCloud();
    if (!snapshot) return;
    if (snapshot.songs.length > 0) {
      await mutateSongsAtomic((existing) => {
        const byId = new Map<string, SongRecord>();
        for (const s of snapshot.songs) byId.set(s.id, s);
        for (const s of existing) {
          if (!byId.has(s.id)) byId.set(s.id, s);
        }
        return { next: Array.from(byId.values()), result: undefined };
      });
    }
    if (snapshot.memory.length > 0) {
      await mutateAiMemoryAtomic((existing) => {
        const byKey = new Map<string, AiMemoryRecord>();
        for (const e of snapshot.memory) byKey.set(e.key, e);
        for (const e of existing) {
          if (!byKey.has(e.key)) byKey.set(e.key, e);
        }
        return { next: Array.from(byKey.values()), result: undefined };
      });
    }
    if (snapshot.apiKey && !process.env.ESP32_API_KEY) {
      writeApiKeyAtomic(snapshot.apiKey);
    }
    const cloudAdminHash = await infinityFree.getSetting('admin_passcode_hash').catch(() => null);
    if (cloudAdminHash) {
      hydrateAdminHashFromCloud(cloudAdminHash);
    }
    console.log(
      `InfinityFree sync complete: ${snapshot.songs.length} files, ${snapshot.memory.length} memory entries`
    );
  } catch (err) {
    console.warn('InfinityFree initial sync skipped:', err instanceof Error ? err.message : String(err));
  }
}

async function startServer(): Promise<void> {
  if (process.env.NODE_ENV === 'production' && fs.existsSync(DIST_DIR)) {
    app.use(express.static(DIST_DIR));
    app.get('*', (req: Request, res: Response) => {
      if (req.path.startsWith('/api/') || req.path.startsWith('/uploads/')) {
        res.status(404).json({ error: 'المسار غير موجود' });
        return;
      }
      res.sendFile(path.resolve(DIST_DIR, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    const ips = getLocalIpv4Addresses();
    console.log(`Server running on http://localhost:${PORT}`);
    if (ips.length > 0) {
      console.log(`Local LAN IP for ESP32: http://${ips[0]}:${PORT}`);
    }
    void bootstrapFromInfinityFree();
  });

  server.on('error', (err) => {
    console.error('Server listen error:', err);
    process.exit(1);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
