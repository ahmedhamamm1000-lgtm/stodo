import fs from 'node:fs';
import path from 'node:path';
import dns from 'node:dns';
import net from 'node:net';
import mysql from 'mysql2/promise';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { Client as FtpClient } from 'basic-ftp';

export type MediaCategory = 'audio' | 'video' | 'image' | 'document';

export interface SongRecord {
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

export interface AiMemoryRecord {
  key: string;
  value: string;
  tags: string[];
  updatedAt: string;
}

export type StorageDbMode = 'bridge' | 'mysql' | 'unconfigured';
export type StorageMediaMode = 'ftp' | 'bridge' | 'local';

export interface InfinityFreeStatus {
  provider: 'infinityfree';
  configured: boolean;
  connected: boolean;
  dbMode: StorageDbMode;
  mediaMode: StorageMediaMode;
  bridgeUrlSet: boolean;
  bridgeSecretSet: boolean;
  mysqlHostSet: boolean;
  mysqlDbSet: boolean;
  mysqlUserSet: boolean;
  mysqlPasswordSet: boolean;
  ftpConfigured: boolean;
  dbHostDisplay: string | null;
  dbNameDisplay: string | null;
  lastCheckedAt: string | null;
  lastSyncAt: string | null;
  lastError: string | null;
  remoteFilesCount: number | null;
  remoteMemoryCount: number | null;
  missingEnvVars: string[];
}

export interface TestConnectionResult {
  ok: boolean;
  dbMode: StorageDbMode;
  mediaMode: StorageMediaMode;
  message: string;
  filesCount?: number;
  memoryCount?: number;
  details?: string;
}

export interface DiagnosticCheckItem {
  id: string;
  label: string;
  status: 'pass' | 'warn' | 'fail' | 'skipped';
  latencyMs?: number;
  message: string;
  details?: string;
}

export interface FullDiagnosticsResult {
  ok: boolean;
  checkedAt: string;
  dbMode: StorageDbMode;
  mediaMode: StorageMediaMode;
  checks: DiagnosticCheckItem[];
  envPresence: Record<string, boolean>;
}

export interface CloudSnapshot {
  songs: SongRecord[];
  memory: AiMemoryRecord[];
  apiKey?: string | null;
}

const SAFE_FILENAME_RE = /^[a-zA-Z0-9_-]{4,80}\.[a-zA-Z0-9]{2,5}$/;

function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split('.').map((p) => Number.parseInt(p, 10));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return true;
  const [a, b] = parts;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 192 && b === 0) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

function isPrivateOrReservedIp(ip: string): boolean {
  const normalized = ip.trim().toLowerCase();
  const kind = net.isIP(normalized);
  if (kind === 4) return isPrivateOrReservedIpv4(normalized);
  if (kind === 6) {
    if (normalized === '::' || normalized === '::1') return true;
    if (normalized.startsWith('::ffff:')) {
      const mapped = normalized.slice(7);
      if (net.isIP(mapped) === 4) return isPrivateOrReservedIpv4(mapped);
    }
    if (/^(fc|fd|fe8|fe9|fea|feb|ff)/.test(normalized)) return true;
    return false;
  }
  return true;
}

function isBlockedHostname(hostname: string): boolean {
  const lower = hostname.trim().toLowerCase().replace(/\.$/, '');
  return (
    !lower ||
    lower === 'localhost' ||
    lower.endsWith('.localhost') ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal') ||
    lower === 'metadata.google.internal' ||
    lower === 'metadata'
  );
}

async function assertSafeBridgeUrl(rawUrl: string): Promise<URL> {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('يجب أن يبدأ رابط INFINITYFREE_BRIDGE_URL بـ https:// أو http://');
  }
  if (parsed.username || parsed.password) {
    throw new Error('لا يُسمح بتضمين بيانات دخول داخل رابط INFINITYFREE_BRIDGE_URL');
  }
  const host = parsed.hostname.replace(/^\[|\]$/g, '');
  if (isBlockedHostname(host)) {
    throw new Error('عنوان INFINITYFREE_BRIDGE_URL غير مسموح (محلي أو داخلي)');
  }
  if (net.isIP(host) !== 0) {
    if (isPrivateOrReservedIp(host)) {
      throw new Error('عنوان IP الخاص بـ INFINITYFREE_BRIDGE_URL محظور');
    }
    return parsed;
  }
  const addrs = await dns.promises.lookup(host, { all: true, verbatim: true });
  for (const addr of addrs) {
    if (isPrivateOrReservedIp(addr.address)) {
      throw new Error('النطاق يشير إلى عنوان شبكة داخلية غير مسموح');
    }
  }
  return parsed;
}

function isSafeFlatFilename(filename: string): boolean {
  return SAFE_FILENAME_RE.test(filename) && path.basename(filename) === filename;
}

class InfinityFreeStorage {
  private pool: Pool | null = null;
  private poolSignature = '';
  private schemaEnsured = false;
  private connected = false;
  private lastCheckedAt: string | null = null;
  private lastSyncAt: string | null = null;
  private lastError: string | null = null;
  private remoteFilesCount: number | null = null;
  private remoteMemoryCount: number | null = null;

  private getBridgeUrl(): string {
    return (process.env.INFINITYFREE_BRIDGE_URL || '').trim();
  }

  private getBridgeSecret(): string {
    return (process.env.INFINITYFREE_BRIDGE_SECRET || '').trim();
  }

  private getMysqlConfig() {
    const host = (process.env.INFINITYFREE_DB_HOST || '').trim();
    const port = Number.parseInt((process.env.INFINITYFREE_DB_PORT || '3306').trim(), 10) || 3306;
    const database = (process.env.INFINITYFREE_DB_NAME || '').trim();
    const user = (process.env.INFINITYFREE_DB_USER || '').trim();
    const password = process.env.INFINITYFREE_DB_PASSWORD || '';
    return { host, port, database, user, password };
  }

  private getFtpConfig() {
    const host = (process.env.INFINITYFREE_FTP_HOST || '').trim();
    const port = Number.parseInt((process.env.INFINITYFREE_FTP_PORT || '21').trim(), 10) || 21;
    const user = (process.env.INFINITYFREE_FTP_USER || '').trim();
    const password = process.env.INFINITYFREE_FTP_PASSWORD || '';
    const rawDir = (process.env.INFINITYFREE_FTP_DIR || '/htdocs/uploads').trim();
    const remoteDir = rawDir.startsWith('/') ? rawDir.replace(/\/+$/, '') : `/${rawDir.replace(/\/+$/, '')}`;
    return { host, port, user, password, remoteDir: remoteDir || '/htdocs/uploads' };
  }

  public getDbMode(): StorageDbMode {
    if (this.getBridgeUrl() && this.getBridgeSecret()) return 'bridge';
    const mysqlCfg = this.getMysqlConfig();
    if (mysqlCfg.host && mysqlCfg.database && mysqlCfg.user) return 'mysql';
    return 'unconfigured';
  }

  public isFtpConfigured(): boolean {
    const ftp = this.getFtpConfig();
    return Boolean(ftp.host && ftp.user && ftp.password);
  }

  public getMediaMode(): StorageMediaMode {
    if (this.isFtpConfigured()) return 'ftp';
    if (this.getDbMode() === 'bridge') return 'bridge';
    return 'local';
  }

  public isCloudConfigured(): boolean {
    return this.getDbMode() !== 'unconfigured' || this.isFtpConfigured();
  }

  public getStatus(): InfinityFreeStatus {
    const bridgeUrl = this.getBridgeUrl();
    const bridgeSecret = this.getBridgeSecret();
    const mysqlCfg = this.getMysqlConfig();
    const dbMode = this.getDbMode();
    const mediaMode = this.getMediaMode();

    const missingEnvVars: string[] = [];
    if (dbMode === 'unconfigured') {
      if (!bridgeUrl) missingEnvVars.push('INFINITYFREE_BRIDGE_URL');
      if (!bridgeSecret) missingEnvVars.push('INFINITYFREE_BRIDGE_SECRET');
    }

    let dbHostDisplay: string | null = null;
    if (dbMode === 'bridge') {
      try {
        dbHostDisplay = new URL(bridgeUrl).hostname;
      } catch {
        dbHostDisplay = null;
      }
    } else if (mysqlCfg.host) {
      dbHostDisplay = mysqlCfg.host;
    }

    return {
      provider: 'infinityfree',
      configured: dbMode !== 'unconfigured',
      connected: this.connected && dbMode !== 'unconfigured',
      dbMode,
      mediaMode,
      bridgeUrlSet: Boolean(bridgeUrl),
      bridgeSecretSet: Boolean(bridgeSecret),
      mysqlHostSet: Boolean(mysqlCfg.host),
      mysqlDbSet: Boolean(mysqlCfg.database),
      mysqlUserSet: Boolean(mysqlCfg.user),
      mysqlPasswordSet: Boolean(mysqlCfg.password),
      ftpConfigured: this.isFtpConfigured(),
      dbHostDisplay,
      dbNameDisplay: mysqlCfg.database || null,
      lastCheckedAt: this.lastCheckedAt,
      lastSyncAt: this.lastSyncAt,
      lastError: this.lastError,
      remoteFilesCount: this.remoteFilesCount,
      remoteMemoryCount: this.remoteMemoryCount,
      missingEnvVars,
    };
  }

  private getOrCreatePool(): Pool {
    const cfg = this.getMysqlConfig();
    const sig = `${cfg.host}:${cfg.port}/${cfg.database}@${cfg.user}`;
    if (this.pool && this.poolSignature === sig) {
      return this.pool;
    }
    if (this.pool) {
      void this.pool.end().catch(() => {});
    }
    this.pool = mysql.createPool({
      host: cfg.host,
      port: cfg.port,
      database: cfg.database,
      user: cfg.user,
      password: cfg.password,
      waitForConnections: true,
      connectionLimit: 5,
      connectTimeout: 10_000,
      charset: 'utf8mb4',
    });
    this.poolSignature = sig;
    this.schemaEnsured = false;
    return this.pool;
  }

  private async ensureMysqlSchema(pool: Pool): Promise<void> {
    if (this.schemaEnsured) return;
    await pool.query(`
      CREATE TABLE IF NOT EXISTS \`media_files\` (
        \`id\` VARCHAR(32) NOT NULL,
        \`title\` VARCHAR(255) NOT NULL,
        \`original_name\` VARCHAR(512) NOT NULL,
        \`filename\` VARCHAR(255) NOT NULL,
        \`size\` BIGINT UNSIGNED NOT NULL DEFAULT 0,
        \`mime_type\` VARCHAR(128) NOT NULL DEFAULT 'application/octet-stream',
        \`media_type\` ENUM('audio', 'video', 'image', 'document') NOT NULL DEFAULT 'audio',
        \`uploaded_at\` VARCHAR(64) NOT NULL,
        \`source\` ENUM('upload', 'url') NOT NULL DEFAULT 'upload',
        \`source_url\` TEXT NULL,
        \`favorite\` TINYINT(1) NOT NULL DEFAULT 0,
        \`duration\` INT UNSIGNED NULL,
        \`notes\` TEXT NULL,
        \`sort_order\` INT NOT NULL DEFAULT 0,
        \`created_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        \`updated_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`uq_media_filename\` (\`filename\`),
        KEY \`idx_media_type\` (\`media_type\`),
        KEY \`idx_media_order\` (\`sort_order\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS \`ai_memory\` (
        \`mem_key\` VARCHAR(120) NOT NULL,
        \`mem_value\` LONGTEXT NOT NULL,
        \`tags_json\` TEXT NULL,
        \`updated_at\` VARCHAR(64) NOT NULL,
        PRIMARY KEY (\`mem_key\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS \`app_settings\` (
        \`setting_key\` VARCHAR(100) NOT NULL,
        \`setting_value\` TEXT NOT NULL,
        \`updated_at\` VARCHAR(64) NOT NULL,
        PRIMARY KEY (\`setting_key\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
    this.schemaEnsured = true;
  }

  private async bridgeJson<T = Record<string, unknown>>(
    action: string,
    options: { method?: 'GET' | 'POST'; body?: unknown; query?: Record<string, string> } = {}
  ): Promise<T> {
    const rawUrl = this.getBridgeUrl();
    const secret = this.getBridgeSecret();
    if (!rawUrl || !secret) {
      throw new Error('لم يتم ضبط INFINITYFREE_BRIDGE_URL و INFINITYFREE_BRIDGE_SECRET بعد');
    }
    const targetUrl = await assertSafeBridgeUrl(rawUrl);
    targetUrl.searchParams.set('action', action);
    if (options.query) {
      for (const [k, v] of Object.entries(options.query)) {
        targetUrl.searchParams.set(k, v);
      }
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30_000);
    try {
      const res = await fetch(targetUrl.toString(), {
        method: options.method || (options.body !== undefined ? 'POST' : 'GET'),
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'X-Bridge-Secret': secret,
          Accept: 'application/json',
          ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        },
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      });

      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      const text = await res.text();
      if (contentType.includes('text/html') || text.trimStart().startsWith('<html') || text.includes('aes.js')) {
        throw new Error(
          'أعاد موقع InfinityFree صفحة حماية ضد البوتات (JavaScript Challenge) بدلاً من JSON. استخدم دومين مخصص مع Cloudflare أو خطة تدعم الاتصال البرمجي المباشر.'
        );
      }
      if (res.status >= 300 && res.status < 400) {
        throw new Error('أعاد رابط الجسر api.php تحويلاً غير متوقع. استخدم الرابط النهائي المباشر مع https://');
      }

      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(text) as Record<string, unknown>;
      } catch {
        throw new Error(`استجابة غير صالحة من api.php (HTTP ${res.status})`);
      }

      if (!res.ok || parsed.ok === false) {
        const msg = typeof parsed.error === 'string' ? parsed.error : `خطأ HTTP ${res.status} من InfinityFree`;
        throw new Error(msg);
      }
      return parsed as T;
    } finally {
      clearTimeout(timer);
    }
  }

  private rowToSong(row: RowDataPacket): SongRecord {
    const rec: SongRecord = {
      id: String(row.id),
      title: String(row.title),
      originalName: String(row.original_name),
      filename: String(row.filename),
      size: Number(row.size) || 0,
      mimeType: String(row.mime_type || 'application/octet-stream'),
      mediaType: (['audio', 'video', 'image', 'document'].includes(String(row.media_type))
        ? String(row.media_type)
        : 'audio') as MediaCategory,
      uploadedAt: String(row.uploaded_at || new Date().toISOString()),
      source: row.source === 'url' ? 'url' : 'upload',
      favorite: Number(row.favorite) === 1,
      order: Number.isFinite(Number(row.sort_order)) ? Number(row.sort_order) : 0,
    };
    if (row.source_url) rec.sourceUrl = String(row.source_url);
    if (row.duration && Number(row.duration) > 0) rec.duration = Number(row.duration);
    if (row.notes) rec.notes = String(row.notes);
    return rec;
  }

  private normalizeConnectionError(err: unknown, mode: StorageDbMode): string {
    const msg = err instanceof Error ? err.message : 'تعذر الاتصال بخادم InfinityFree';
    if (mode === 'mysql' && /ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EHOSTUNREACH|Access denied/i.test(msg)) {
      if (/Access denied/i.test(msg)) {
        return 'تم رفض الدخول إلى قاعدة البيانات MySQL. تحقق من اسم المستخدم وكلمة المرور أو أن InfinityFree المجاني يمنع الاتصال الخارجي.';
      }
      return 'تعذر الوصول المباشر إلى MySQL (منفذ 3306). خطة InfinityFree المجانية تمنع الاتصال الخارجي بقاعدة البيانات — استخدم ملف api.php (Bridge API) داخل htdocs بدلاً من ذلك.';
    }
    return msg;
  }

  public async testConnection(): Promise<TestConnectionResult> {
    const dbMode = this.getDbMode();
    const mediaMode = this.getMediaMode();
    this.lastCheckedAt = new Date().toISOString();

    if (dbMode === 'unconfigured') {
      this.connected = false;
      this.lastError = 'لم يتم إدخال بيانات InfinityFree بعد في متغيرات البيئة.';
      return {
        ok: false,
        dbMode,
        mediaMode,
        message: this.lastError,
      };
    }

    try {
      if (dbMode === 'bridge') {
        const res = await this.bridgeJson<{
          ok: boolean;
          filesCount?: number;
          memoryCount?: number;
          uploadMaxFilesize?: string;
        }>('ping');
        this.connected = true;
        this.lastError = null;
        this.remoteFilesCount = typeof res.filesCount === 'number' ? res.filesCount : 0;
        this.remoteMemoryCount = typeof res.memoryCount === 'number' ? res.memoryCount : 0;
        return {
          ok: true,
          dbMode,
          mediaMode,
          filesCount: this.remoteFilesCount,
          memoryCount: this.remoteMemoryCount,
          message: 'تم الاتصال بنجاح بجسر InfinityFree وقاعدة بيانات MySQL',
          details: res.uploadMaxFilesize ? `الحد الأقصى للرفع في PHP: ${res.uploadMaxFilesize}` : undefined,
        };
      }

      const pool = this.getOrCreatePool();
      await this.ensureMysqlSchema(pool);
      const [fileRows] = await pool.query<RowDataPacket[]>('SELECT COUNT(*) AS c FROM `media_files`');
      const [memRows] = await pool.query<RowDataPacket[]>('SELECT COUNT(*) AS c FROM `ai_memory`');
      this.connected = true;
      this.lastError = null;
      this.remoteFilesCount = Number(fileRows[0]?.c ?? 0);
      this.remoteMemoryCount = Number(memRows[0]?.c ?? 0);
      return {
        ok: true,
        dbMode,
        mediaMode,
        filesCount: this.remoteFilesCount,
        memoryCount: this.remoteMemoryCount,
        message: 'تم الاتصال المباشر بنجاح بقاعدة بيانات MySQL على InfinityFree',
      };
    } catch (err) {
      const friendly = this.normalizeConnectionError(err, dbMode);
      this.connected = false;
      this.lastError = friendly;
      return {
        ok: false,
        dbMode,
        mediaMode,
        message: friendly,
      };
    }
  }

  public async loadAllFromCloud(): Promise<CloudSnapshot | null> {
    const dbMode = this.getDbMode();
    if (dbMode === 'unconfigured') return null;

    if (dbMode === 'bridge') {
      const [filesRes, memRes, keyRes] = await Promise.all([
        this.bridgeJson<{ files?: SongRecord[] }>('list_files'),
        this.bridgeJson<{ memory?: AiMemoryRecord[] }>('list_memory'),
        this.bridgeJson<{ value?: string | null }>('get_setting', {
          query: { key: 'esp32_api_key' },
        }).catch(() => ({ value: null })),
      ]);
      const songs = Array.isArray(filesRes.files) ? filesRes.files : [];
      const memory = Array.isArray(memRes.memory) ? memRes.memory : [];
      this.connected = true;
      this.lastError = null;
      this.lastCheckedAt = new Date().toISOString();
      this.remoteFilesCount = songs.length;
      this.remoteMemoryCount = memory.length;
      return { songs, memory, apiKey: keyRes.value ?? null };
    }

    const pool = this.getOrCreatePool();
    await this.ensureMysqlSchema(pool);
    const [songRows] = await pool.query<RowDataPacket[]>(
      'SELECT * FROM `media_files` ORDER BY `sort_order` ASC, `uploaded_at` DESC'
    );
    const [memRows] = await pool.query<RowDataPacket[]>(
      'SELECT `mem_key`, `mem_value`, `tags_json`, `updated_at` FROM `ai_memory` ORDER BY `updated_at` DESC'
    );
    const [keyRows] = await pool.query<RowDataPacket[]>(
      'SELECT `setting_value` FROM `app_settings` WHERE `setting_key` = ? LIMIT 1',
      ['esp32_api_key']
    );

    const songs = songRows.map((r) => this.rowToSong(r));
    const memory: AiMemoryRecord[] = memRows.map((r) => {
      let tags: string[] = [];
      if (r.tags_json) {
        try {
          const parsed: unknown = JSON.parse(String(r.tags_json));
          if (Array.isArray(parsed)) tags = parsed.map(String);
        } catch {
          tags = [];
        }
      }
      return {
        key: String(r.mem_key),
        value: String(r.mem_value),
        tags,
        updatedAt: String(r.updated_at || new Date().toISOString()),
      };
    });

    this.connected = true;
    this.lastError = null;
    this.lastCheckedAt = new Date().toISOString();
    this.remoteFilesCount = songs.length;
    this.remoteMemoryCount = memory.length;

    return {
      songs,
      memory,
      apiKey: keyRows[0]?.setting_value ? String(keyRows[0].setting_value) : null,
    };
  }

  public async upsertSong(song: SongRecord): Promise<void> {
    const dbMode = this.getDbMode();
    if (dbMode === 'unconfigured') return;

    if (dbMode === 'bridge') {
      await this.bridgeJson('upsert_file', { method: 'POST', body: song });
      this.connected = true;
      this.lastSyncAt = new Date().toISOString();
      this.lastError = null;
      return;
    }

    const pool = this.getOrCreatePool();
    await this.ensureMysqlSchema(pool);
    await pool.execute(
      `INSERT INTO \`media_files\`
        (\`id\`, \`title\`, \`original_name\`, \`filename\`, \`size\`, \`mime_type\`, \`media_type\`, \`uploaded_at\`, \`source\`, \`source_url\`, \`favorite\`, \`duration\`, \`notes\`, \`sort_order\`)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE
          \`title\` = VALUES(\`title\`),
          \`original_name\` = VALUES(\`original_name\`),
          \`size\` = VALUES(\`size\`),
          \`mime_type\` = VALUES(\`mime_type\`),
          \`media_type\` = VALUES(\`media_type\`),
          \`source\` = VALUES(\`source\`),
          \`source_url\` = VALUES(\`source_url\`),
          \`favorite\` = VALUES(\`favorite\`),
          \`duration\` = VALUES(\`duration\`),
          \`notes\` = VALUES(\`notes\`),
          \`sort_order\` = VALUES(\`sort_order\`)`,
      [
        song.id.slice(0, 32),
        song.title.slice(0, 255),
        song.originalName.slice(0, 512),
        song.filename,
        Math.max(0, Math.floor(song.size || 0)),
        song.mimeType.slice(0, 128),
        song.mediaType || 'audio',
        song.uploadedAt.slice(0, 64),
        song.source === 'url' ? 'url' : 'upload',
        song.sourceUrl || null,
        song.favorite ? 1 : 0,
        typeof song.duration === 'number' && song.duration > 0 ? Math.round(song.duration) : null,
        song.notes || null,
        typeof song.order === 'number' ? Math.floor(song.order) : 0,
      ]
    );
    this.connected = true;
    this.lastSyncAt = new Date().toISOString();
    this.lastError = null;
  }

  public async updateSong(
    id: string,
    patch: { title?: string; favorite?: boolean; duration?: number; notes?: string; order?: number }
  ): Promise<void> {
    const dbMode = this.getDbMode();
    if (dbMode === 'unconfigured') return;

    if (dbMode === 'bridge') {
      await this.bridgeJson('update_file', { method: 'POST', body: { id, ...patch } });
      this.lastSyncAt = new Date().toISOString();
      return;
    }

    const pool = this.getOrCreatePool();
    await this.ensureMysqlSchema(pool);
    const fields: string[] = [];
    const params: Array<string | number | null> = [];
    if (patch.title !== undefined) {
      fields.push('`title` = ?');
      params.push(patch.title.slice(0, 255));
    }
    if (patch.favorite !== undefined) {
      fields.push('`favorite` = ?');
      params.push(patch.favorite ? 1 : 0);
    }
    if (patch.duration !== undefined) {
      fields.push('`duration` = ?');
      params.push(Math.round(patch.duration));
    }
    if (patch.notes !== undefined) {
      fields.push('`notes` = ?');
      params.push(patch.notes || null);
    }
    if (patch.order !== undefined) {
      fields.push('`sort_order` = ?');
      params.push(Math.floor(patch.order));
    }
    if (fields.length === 0) return;
    params.push(id);
    await pool.execute(`UPDATE \`media_files\` SET ${fields.join(', ')} WHERE \`id\` = ?`, params);
    this.lastSyncAt = new Date().toISOString();
  }

  public async deleteSong(id: string, filename?: string): Promise<void> {
    const dbMode = this.getDbMode();
    if (dbMode === 'bridge') {
      await this.bridgeJson('delete_file', { method: 'POST', body: { id, filename } });
      this.lastSyncAt = new Date().toISOString();
    } else if (dbMode === 'mysql') {
      const pool = this.getOrCreatePool();
      await this.ensureMysqlSchema(pool);
      await pool.execute('DELETE FROM `media_files` WHERE `id` = ?', [id]);
      this.lastSyncAt = new Date().toISOString();
    }
    if (filename && this.isFtpConfigured()) {
      await this.deleteMediaFileFtp(filename);
    }
  }

  public async reorderSongs(orderedIds: string[]): Promise<void> {
    const dbMode = this.getDbMode();
    if (dbMode === 'unconfigured') return;

    if (dbMode === 'bridge') {
      await this.bridgeJson('reorder_files', { method: 'POST', body: { orderedIds } });
      this.lastSyncAt = new Date().toISOString();
      return;
    }

    const pool = this.getOrCreatePool();
    await this.ensureMysqlSchema(pool);
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      for (let i = 0; i < orderedIds.length; i++) {
        await conn.execute('UPDATE `media_files` SET `sort_order` = ? WHERE `id` = ?', [i, orderedIds[i]]);
      }
      await conn.commit();
      this.lastSyncAt = new Date().toISOString();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  public async bulkSongs(action: 'delete' | 'favorite' | 'unfavorite', ids: string[], filenames: string[] = []): Promise<void> {
    if (ids.length === 0) return;
    const dbMode = this.getDbMode();
    if (dbMode === 'bridge') {
      await this.bridgeJson('bulk_files', { method: 'POST', body: { bulkAction: action, ids } });
      this.lastSyncAt = new Date().toISOString();
    } else if (dbMode === 'mysql') {
      const pool = this.getOrCreatePool();
      await this.ensureMysqlSchema(pool);
      const placeholders = ids.map(() => '?').join(',');
      if (action === 'delete') {
        await pool.execute(`DELETE FROM \`media_files\` WHERE \`id\` IN (${placeholders})`, ids);
      } else {
        const fav = action === 'favorite' ? 1 : 0;
        await pool.execute(`UPDATE \`media_files\` SET \`favorite\` = ? WHERE \`id\` IN (${placeholders})`, [fav, ...ids]);
      }
      this.lastSyncAt = new Date().toISOString();
    }
    if (action === 'delete' && this.isFtpConfigured()) {
      for (const name of filenames) {
        await this.deleteMediaFileFtp(name).catch(() => {});
      }
    }
  }

  public async upsertMemory(entry: AiMemoryRecord): Promise<void> {
    const dbMode = this.getDbMode();
    if (dbMode === 'unconfigured') return;

    if (dbMode === 'bridge') {
      await this.bridgeJson('upsert_memory', { method: 'POST', body: entry });
      this.lastSyncAt = new Date().toISOString();
      return;
    }

    const pool = this.getOrCreatePool();
    await this.ensureMysqlSchema(pool);
    await pool.execute(
      `INSERT INTO \`ai_memory\` (\`mem_key\`, \`mem_value\`, \`tags_json\`, \`updated_at\`)
       VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         \`mem_value\` = VALUES(\`mem_value\`),
         \`tags_json\` = VALUES(\`tags_json\`),
         \`updated_at\` = VALUES(\`updated_at\`)`,
      [entry.key.slice(0, 120), entry.value, JSON.stringify(entry.tags || []), entry.updatedAt.slice(0, 64)]
    );
    this.lastSyncAt = new Date().toISOString();
  }

  public async deleteMemory(key: string): Promise<void> {
    const dbMode = this.getDbMode();
    if (dbMode === 'unconfigured') return;

    if (dbMode === 'bridge') {
      await this.bridgeJson('delete_memory', { method: 'POST', body: { key } });
      this.lastSyncAt = new Date().toISOString();
      return;
    }

    const pool = this.getOrCreatePool();
    await this.ensureMysqlSchema(pool);
    await pool.execute('DELETE FROM `ai_memory` WHERE `mem_key` = ?', [key]);
    this.lastSyncAt = new Date().toISOString();
  }

  public async saveSetting(key: string, value: string): Promise<void> {
    const dbMode = this.getDbMode();
    if (dbMode === 'unconfigured') return;
    if (dbMode === 'bridge') {
      await this.bridgeJson('set_setting', { method: 'POST', body: { key, value } });
      return;
    }
    const pool = this.getOrCreatePool();
    await this.ensureMysqlSchema(pool);
    await pool.execute(
      `INSERT INTO \`app_settings\` (\`setting_key\`, \`setting_value\`, \`updated_at\`)
       VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE
         \`setting_value\` = VALUES(\`setting_value\`),
         \`updated_at\` = VALUES(\`updated_at\`)`,
      [key.slice(0, 100), value, new Date().toISOString()]
    );
  }

  public async getSetting(key: string): Promise<string | null> {
    const dbMode = this.getDbMode();
    if (dbMode === 'unconfigured') return null;
    if (dbMode === 'bridge') {
      const res = await this.bridgeJson<{ value?: string | null }>('get_setting', {
        query: { key },
      });
      return typeof res.value === 'string' ? res.value : null;
    }
    const pool = this.getOrCreatePool();
    await this.ensureMysqlSchema(pool);
    const [rows] = await pool.query<RowDataPacket[]>(
      'SELECT `setting_value` FROM `app_settings` WHERE `setting_key` = ? LIMIT 1',
      [key]
    );
    return rows[0]?.setting_value ? String(rows[0].setting_value) : null;
  }

  // ---- Media binary storage (FTP preferred if configured, else PHP Bridge) ----
  private async withFtp<T>(fn: (client: FtpClient, remoteDir: string) => Promise<T>): Promise<T> {
    const cfg = this.getFtpConfig();
    const client = new FtpClient(20_000);
    try {
      await client.access({
        host: cfg.host,
        port: cfg.port,
        user: cfg.user,
        password: cfg.password,
        secure: false,
      });
      await client.ensureDir(cfg.remoteDir);
      return await fn(client, cfg.remoteDir);
    } finally {
      client.close();
    }
  }

  public async uploadMediaFile(localPath: string, filename: string, mimeType: string): Promise<boolean> {
    if (!isSafeFlatFilename(filename) || !fs.existsSync(localPath)) return false;

    if (this.isFtpConfigured()) {
      await this.withFtp(async (client) => {
        await client.uploadFrom(localPath, filename);
      });
      this.lastSyncAt = new Date().toISOString();
      return true;
    }

    if (this.getDbMode() === 'bridge') {
      const rawUrl = this.getBridgeUrl();
      const secret = this.getBridgeSecret();
      const targetUrl = await assertSafeBridgeUrl(rawUrl);
      targetUrl.searchParams.set('action', 'upload_file');

      const buffer = await fs.promises.readFile(localPath);
      const form = new FormData();
      form.append('filename', filename);
      form.append('file', new Blob([buffer], { type: mimeType || 'application/octet-stream' }), filename);

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 90_000);
      try {
        const res = await fetch(targetUrl.toString(), {
          method: 'POST',
          redirect: 'manual',
          signal: controller.signal,
          headers: { 'X-Bridge-Secret': secret },
          body: form,
        });
        const text = await res.text();
        if (!res.ok) {
          throw new Error(`فشل رفع الملف إلى InfinityFree (HTTP ${res.status})`);
        }
        if (text.trimStart().startsWith('<html') || text.includes('aes.js')) {
          throw new Error('أعاد InfinityFree صفحة حماية بدلاً من قبول الملف');
        }
        this.lastSyncAt = new Date().toISOString();
        return true;
      } finally {
        clearTimeout(timer);
      }
    }

    return false;
  }

  private async deleteMediaFileFtp(filename: string): Promise<void> {
    if (!isSafeFlatFilename(filename)) return;
    await this.withFtp(async (client) => {
      try {
        await client.remove(filename);
      } catch {
        // Ignore if already absent
      }
    });
  }

  public async downloadMediaFileToLocal(filename: string, destPath: string): Promise<boolean> {
    if (!isSafeFlatFilename(filename)) return false;

    const tempPath = `${destPath}.${Date.now()}.tmp`;
    try {
      if (this.isFtpConfigured()) {
        await this.withFtp(async (client) => {
          await client.downloadTo(tempPath, filename);
        });
        await fs.promises.rename(tempPath, destPath);
        return true;
      }

      if (this.getDbMode() === 'bridge') {
        const rawUrl = this.getBridgeUrl();
        const secret = this.getBridgeSecret();
        const targetUrl = await assertSafeBridgeUrl(rawUrl);
        targetUrl.searchParams.set('action', 'download_file');
        targetUrl.searchParams.set('filename', filename);

        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 90_000);
        try {
          const res = await fetch(targetUrl.toString(), {
            method: 'GET',
            redirect: 'manual',
            signal: controller.signal,
            headers: { 'X-Bridge-Secret': secret },
          });
          if (!res.ok || !res.body) return false;
          const ct = (res.headers.get('content-type') || '').toLowerCase();
          if (ct.includes('text/html') || ct.includes('application/json')) return false;

          const arrayBuf = await res.arrayBuffer();
          await fs.promises.writeFile(tempPath, Buffer.from(arrayBuf));
          await fs.promises.rename(tempPath, destPath);
          return true;
        } finally {
          clearTimeout(timer);
        }
      }
      return false;
    } catch {
      if (fs.existsSync(tempPath)) {
        await fs.promises.unlink(tempPath).catch(() => {});
      }
      return false;
    }
  }

  public async syncAllLocalToCloud(
    localSongs: SongRecord[],
    localMemory: AiMemoryRecord[],
    uploadsDir: string,
    apiKey?: string
  ): Promise<{ pushedSongs: number; pushedFiles: number; pushedMemory: number; snapshot: CloudSnapshot | null }> {
    if (this.getDbMode() === 'unconfigured') {
      throw new Error('لم يتم ضبط بيانات InfinityFree بعد في متغيرات البيئة');
    }

    let pushedSongs = 0;
    let pushedFiles = 0;
    let pushedMemory = 0;

    for (const song of localSongs) {
      await this.upsertSong(song);
      pushedSongs += 1;
      if (isSafeFlatFilename(song.filename)) {
        const localPath = path.resolve(uploadsDir, song.filename);
        if (localPath.startsWith(uploadsDir + path.sep) && fs.existsSync(localPath)) {
          const uploaded = await this.uploadMediaFile(localPath, song.filename, song.mimeType).catch(() => false);
          if (uploaded) pushedFiles += 1;
        }
      }
    }

    for (const entry of localMemory) {
      await this.upsertMemory(entry);
      pushedMemory += 1;
    }

    if (apiKey) {
      await this.saveSetting('esp32_api_key', apiKey).catch(() => {});
    }

    const snapshot = await this.loadAllFromCloud();
    this.lastSyncAt = new Date().toISOString();
    return { pushedSongs, pushedFiles, pushedMemory, snapshot };
  }

  public async runFullDiagnostics(uploadsDir: string, esp32KeyPresent: boolean): Promise<FullDiagnosticsResult> {
    const dbMode = this.getDbMode();
    const mediaMode = this.getMediaMode();
    const bridgeUrl = this.getBridgeUrl();
    const bridgeSecret = this.getBridgeSecret();
    const mysqlCfg = this.getMysqlConfig();
    const ftpCfg = this.getFtpConfig();

    const envPresence: Record<string, boolean> = {
      INFINITYFREE_BRIDGE_URL: Boolean(bridgeUrl),
      INFINITYFREE_BRIDGE_SECRET: Boolean(bridgeSecret),
      INFINITYFREE_DB_HOST: Boolean(mysqlCfg.host),
      INFINITYFREE_DB_PORT: Boolean(process.env.INFINITYFREE_DB_PORT),
      INFINITYFREE_DB_NAME: Boolean(mysqlCfg.database),
      INFINITYFREE_DB_USER: Boolean(mysqlCfg.user),
      INFINITYFREE_DB_PASSWORD: Boolean(mysqlCfg.password),
      INFINITYFREE_FTP_HOST: Boolean(ftpCfg.host),
      INFINITYFREE_FTP_USER: Boolean(ftpCfg.user),
      INFINITYFREE_FTP_PASSWORD: Boolean(ftpCfg.password),
      INFINITYFREE_FTP_DIR: Boolean(process.env.INFINITYFREE_FTP_DIR),
    };

    const checks: DiagnosticCheckItem[] = [];

    // 1. Environment variables summary
    const bridgeReady = envPresence.INFINITYFREE_BRIDGE_URL && envPresence.INFINITYFREE_BRIDGE_SECRET;
    const mysqlReady =
      envPresence.INFINITYFREE_DB_HOST &&
      envPresence.INFINITYFREE_DB_NAME &&
      envPresence.INFINITYFREE_DB_USER;
    checks.push({
      id: 'env',
      label: 'فحص متغيرات البيئة (Secrets)',
      status: bridgeReady || mysqlReady ? 'pass' : 'warn',
      message: bridgeReady
        ? 'تم العثور على إعدادات جسر PHP API المطلوبة'
        : mysqlReady
          ? 'تم العثور على إعدادات MySQL المباشر'
          : 'لم يتم ضبط بيانات InfinityFree داخل لوحة Secrets بعد',
      details: bridgeReady
        ? 'INFINITYFREE_BRIDGE_URL و INFINITYFREE_BRIDGE_SECRET مضبوطان'
        : mysqlReady
          ? `المضيف: ${mysqlCfg.host} · القاعدة: ${mysqlCfg.database}`
          : 'أضف INFINITYFREE_BRIDGE_URL و INFINITYFREE_BRIDGE_SECRET أو بيانات MySQL في لوحة Secrets',
    });

    // 2. PHP Bridge ping check
    if (bridgeReady) {
      const t0 = Date.now();
      try {
        const res = await this.bridgeJson<{
          ok: boolean;
          filesCount?: number;
          memoryCount?: number;
          uploadsWritable?: boolean;
          phpVersion?: string;
          uploadMaxFilesize?: string;
        }>('ping');
        const latencyMs = Date.now() - t0;
        this.connected = true;
        this.lastError = null;
        this.remoteFilesCount = typeof res.filesCount === 'number' ? res.filesCount : 0;
        this.remoteMemoryCount = typeof res.memoryCount === 'number' ? res.memoryCount : 0;
        checks.push({
          id: 'bridge',
          label: 'اتصال جسر PHP API (api.php)',
          status: res.uploadsWritable === false ? 'warn' : 'pass',
          latencyMs,
          message:
            res.uploadsWritable === false
              ? 'تم الاتصال بالجسر لكن مجلد uploads غير قابل للكتابة'
              : 'اتصال ناجح بجسر InfinityFree وقاعدة بيانات MySQL',
          details: [
            res.phpVersion ? `PHP ${res.phpVersion}` : null,
            res.uploadMaxFilesize ? `حد الرفع: ${res.uploadMaxFilesize}` : null,
            typeof res.filesCount === 'number' ? `الملفات: ${res.filesCount}` : null,
            typeof res.memoryCount === 'number' ? `الذاكرة: ${res.memoryCount}` : null,
          ]
            .filter(Boolean)
            .join(' · '),
        });
      } catch (err) {
        this.connected = false;
        const msg = err instanceof Error ? err.message : 'تعذر الاتصال بجسر api.php';
        this.lastError = msg;
        checks.push({
          id: 'bridge',
          label: 'اتصال جسر PHP API (api.php)',
          status: 'fail',
          latencyMs: Date.now() - t0,
          message: msg,
        });
      }
    } else {
      checks.push({
        id: 'bridge',
        label: 'اتصال جسر PHP API (api.php)',
        status: 'skipped',
        message: 'لم يتم اختبار الجسر لعدم ضبط INFINITYFREE_BRIDGE_URL و INFINITYFREE_BRIDGE_SECRET',
      });
    }

    // 3. Direct MySQL check (if host/db/user provided)
    if (mysqlReady) {
      const t0 = Date.now();
      try {
        const pool = this.getOrCreatePool();
        await this.ensureMysqlSchema(pool);
        const [rows] = await pool.query<RowDataPacket[]>('SELECT COUNT(*) AS c FROM `media_files`');
        const latencyMs = Date.now() - t0;
        checks.push({
          id: 'mysql',
          label: 'اتصال MySQL المباشر (منفذ 3306)',
          status: 'pass',
          latencyMs,
          message: 'تم الاتصال المباشر بقاعدة بيانات MySQL بنجاح',
          details: `عدد السجلات في media_files: ${Number(rows[0]?.c ?? 0)}`,
        });
      } catch (err) {
        checks.push({
          id: 'mysql',
          label: 'اتصال MySQL المباشر (منفذ 3306)',
          status: 'fail',
          latencyMs: Date.now() - t0,
          message: this.normalizeConnectionError(err, 'mysql'),
        });
      }
    } else {
      checks.push({
        id: 'mysql',
        label: 'اتصال MySQL المباشر (منفذ 3306)',
        status: 'skipped',
        message: 'اختياري للخطط المدفوعة فقط (الخطة المجانية تمنع Remote MySQL)',
      });
    }

    // 4. FTP check (if configured)
    if (this.isFtpConfigured()) {
      const t0 = Date.now();
      try {
        await this.withFtp(async (client, remoteDir) => {
          await client.list();
          return remoteDir;
        });
        checks.push({
          id: 'ftp',
          label: 'اتصال تخزين الملفات عبر FTP',
          status: 'pass',
          latencyMs: Date.now() - t0,
          message: 'تم تسجيل الدخول والوصول إلى مجلد التخزين بنجاح',
          details: `المجلد: ${ftpCfg.remoteDir}`,
        });
      } catch (err) {
        checks.push({
          id: 'ftp',
          label: 'اتصال تخزين الملفات عبر FTP',
          status: 'fail',
          latencyMs: Date.now() - t0,
          message: err instanceof Error ? err.message : 'تعذر الاتصال بخادم FTP',
        });
      }
    } else {
      checks.push({
        id: 'ftp',
        label: 'اتصال تخزين الملفات عبر FTP',
        status: 'skipped',
        message: 'اختياري — يُستخدم عند إضافة متغيرات INFINITYFREE_FTP_*',
      });
    }

    // 5. Round-trip DB write/read/delete health check
    if (dbMode !== 'unconfigured') {
      const t0 = Date.now();
      const testKey = `__health_check_${Date.now()}`;
      const testVal = `ok:${new Date().toISOString()}`;
      try {
        await this.upsertMemory({
          key: testKey,
          value: testVal,
          tags: ['health'],
          updatedAt: new Date().toISOString(),
        });
        const snap = await this.loadAllFromCloud();
        const found = snap?.memory.find((m) => m.key === testKey);
        await this.deleteMemory(testKey);
        if (found && found.value === testVal) {
          checks.push({
            id: 'roundtrip',
            label: 'اختبار الكتابة والقراءة والحذف الفعلي',
            status: 'pass',
            latencyMs: Date.now() - t0,
            message: 'تمت كتابة سجل اختباري وقراءته وحذفه من قاعدة البيانات بنجاح',
          });
        } else {
          checks.push({
            id: 'roundtrip',
            label: 'اختبار الكتابة والقراءة والحذف الفعلي',
            status: 'warn',
            latencyMs: Date.now() - t0,
            message: 'تم الاتصال لكن تعذر التحقق من قراءة السجل الاختباري',
          });
        }
      } catch (err) {
        checks.push({
          id: 'roundtrip',
          label: 'اختبار الكتابة والقراءة والحذف الفعلي',
          status: 'fail',
          latencyMs: Date.now() - t0,
          message: err instanceof Error ? err.message : 'فشل اختبار الكتابة والقراءة',
        });
      }
    } else {
      checks.push({
        id: 'roundtrip',
        label: 'اختبار الكتابة والقراءة والحذف الفعلي',
        status: 'skipped',
        message: 'يعمل تلقائياً بمجرد ربط الجسر أو MySQL',
      });
    }

    // 6. Local cache & ESP32 API readiness
    let uploadsWritable = false;
    try {
      fs.accessSync(uploadsDir, fs.constants.R_OK | fs.constants.W_OK);
      uploadsWritable = true;
    } catch {
      uploadsWritable = false;
    }
    checks.push({
      id: 'local_api',
      label: 'جاهزية التخزين المحلي ومفتاح ESP32 API',
      status: uploadsWritable && esp32KeyPresent ? 'pass' : 'warn',
      message:
        uploadsWritable && esp32KeyPresent
          ? 'مجلد التخزين المؤقت ومفتاح ESP32 API جاهزان للعمل'
          : 'تحقق من صلاحية مجلد uploads ومفتاح ESP32',
    });

    this.lastCheckedAt = new Date().toISOString();
    const hasFailure = checks.some((c) => c.status === 'fail');
    const hasActiveDbPass = checks.some((c) => (c.id === 'bridge' || c.id === 'mysql') && c.status === 'pass');

    return {
      ok: !hasFailure && (dbMode === 'unconfigured' ? false : hasActiveDbPass),
      checkedAt: this.lastCheckedAt,
      dbMode,
      mediaMode,
      checks,
      envPresence,
    };
  }
}

export const infinityFree = new InfinityFreeStorage();
