import './env.ts';
import { desc, eq, inArray, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';
import type { AiMemoryRecord, MediaCategory, SongRecord } from './models.ts';

const connectionString = (process.env.DATABASE_URL || '').trim();
if (!connectionString) {
  throw new Error('DATABASE_URL غير موجود: قاعدة بيانات Neon غير مهيأة');
}

export const pool = new Pool({ connectionString, max: 5, idleTimeoutMillis: 30_000 });
export const db = drizzle(pool, { schema });

type SongRow = typeof schema.songs.$inferSelect;
type AiMemoryRow = typeof schema.aiMemory.$inferSelect;

function toIsoString(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function toSongRecord(row: SongRow): SongRecord {
  return {
    id: row.id,
    title: row.title,
    originalName: row.originalName,
    filename: row.filename,
    blobUrl: row.blobUrl ?? undefined,
    size: row.size,
    mimeType: row.mimeType,
    mediaType: row.mediaType as MediaCategory,
    uploadedAt: toIsoString(row.uploadedAt),
    source: row.source === 'url' ? 'url' : 'upload',
    sourceUrl: row.sourceUrl ?? undefined,
    favorite: row.favorite,
    duration: row.duration ?? undefined,
    notes: row.notes ?? undefined,
    order: row.sortOrder ?? undefined,
  };
}

function toSongInsert(record: SongRecord) {
  return {
    id: record.id,
    title: record.title,
    originalName: record.originalName,
    filename: record.filename,
    blobUrl: record.blobUrl ?? null,
    size: record.size,
    mimeType: record.mimeType,
    mediaType: record.mediaType || 'audio',
    uploadedAt: new Date(record.uploadedAt),
    source: record.source || 'upload',
    sourceUrl: record.sourceUrl ?? null,
    favorite: Boolean(record.favorite),
    duration: record.duration ?? null,
    notes: record.notes ?? null,
    sortOrder: record.order ?? null,
  };
}

export async function listSongs(): Promise<SongRecord[]> {
  const rows = await db
    .select()
    .from(schema.songs)
    .orderBy(sql`${schema.songs.sortOrder} asc nulls last`, desc(schema.songs.uploadedAt));
  return rows.map(toSongRecord);
}

export async function findSongById(id: string): Promise<SongRecord | null> {
  const rows = await db.select().from(schema.songs).where(eq(schema.songs.id, id)).limit(1);
  return rows[0] ? toSongRecord(rows[0]) : null;
}

export async function findSongByFilename(filename: string): Promise<SongRecord | null> {
  const rows = await db.select().from(schema.songs).where(eq(schema.songs.filename, filename)).limit(1);
  return rows[0] ? toSongRecord(rows[0]) : null;
}

export async function insertSongs(records: SongRecord[]): Promise<void> {
  if (records.length === 0) return;
  await db.insert(schema.songs).values(records.map(toSongInsert));
}

export interface SongUpdateFields {
  title?: string;
  favorite?: boolean;
  duration?: number;
  notes?: string | null;
  order?: number;
}

export async function updateSongById(id: string, fields: SongUpdateFields): Promise<SongRecord | null> {
  const updates: Partial<typeof schema.songs.$inferInsert> = {};
  if (fields.title !== undefined) updates.title = fields.title;
  if (fields.favorite !== undefined) updates.favorite = fields.favorite;
  if (fields.duration !== undefined) updates.duration = fields.duration;
  if (fields.notes !== undefined) updates.notes = fields.notes;
  if (fields.order !== undefined) updates.sortOrder = fields.order;
  if (Object.keys(updates).length === 0) return findSongById(id);

  const rows = await db.update(schema.songs).set(updates).where(eq(schema.songs.id, id)).returning();
  return rows[0] ? toSongRecord(rows[0]) : null;
}

export async function deleteSongById(id: string): Promise<SongRecord | null> {
  const rows = await db.delete(schema.songs).where(eq(schema.songs.id, id)).returning();
  return rows[0] ? toSongRecord(rows[0]) : null;
}

export async function deleteSongsByIds(ids: string[]): Promise<SongRecord[]> {
  if (ids.length === 0) return [];
  const rows = await db.delete(schema.songs).where(inArray(schema.songs.id, ids)).returning();
  return rows.map(toSongRecord);
}

export async function setSongsFavorite(ids: string[], favorite: boolean): Promise<string[]> {
  if (ids.length === 0) return [];
  const rows = await db
    .update(schema.songs)
    .set({ favorite })
    .where(inArray(schema.songs.id, ids))
    .returning({ id: schema.songs.id });
  return rows.map((row) => row.id);
}

export async function reorderSongs(orderedIds: string[]): Promise<SongRecord[]> {
  const current = await listSongs();
  const byId = new Map(current.map((song) => [song.id, song]));
  const next: SongRecord[] = [];
  const seen = new Set<string>();

  for (const id of orderedIds) {
    const found = byId.get(id);
    if (found && !seen.has(id)) {
      seen.add(id);
      next.push({ ...found, order: next.length });
    }
  }
  for (const song of current) {
    if (!seen.has(song.id)) {
      next.push({ ...song, order: next.length });
    }
  }

  await db.transaction(async (tx) => {
    for (const song of next) {
      await tx
        .update(schema.songs)
        .set({ sortOrder: song.order ?? null })
        .where(eq(schema.songs.id, song.id));
    }
  });

  return next;
}

export async function getSongsStats(): Promise<{ count: number; totalBytes: number }> {
  const [row] = await db
    .select({
      count: sql<number>`count(*)::int`,
      totalBytes: sql<string>`coalesce(sum(${schema.songs.size}), 0)::text`,
    })
    .from(schema.songs);
  return {
    count: Number(row?.count ?? 0),
    totalBytes: Number(row?.totalBytes ?? 0),
  };
}

function toAiMemoryRecord(row: AiMemoryRow): AiMemoryRecord {
  const tags = Array.isArray(row.tags)
    ? row.tags.filter((tag): tag is string => typeof tag === 'string')
    : [];
  return {
    key: row.key,
    value: row.value,
    tags,
    updatedAt: toIsoString(row.updatedAt),
  };
}

export async function listAiMemory(): Promise<AiMemoryRecord[]> {
  const rows = await db.select().from(schema.aiMemory).orderBy(desc(schema.aiMemory.updatedAt));
  return rows.map(toAiMemoryRecord);
}

export async function findAiMemoryByKey(key: string): Promise<AiMemoryRecord | null> {
  const rows = await db.select().from(schema.aiMemory).where(eq(schema.aiMemory.key, key)).limit(1);
  return rows[0] ? toAiMemoryRecord(rows[0]) : null;
}

export async function upsertAiMemory(entry: AiMemoryRecord): Promise<void> {
  const updatedAt = new Date(entry.updatedAt);
  await db
    .insert(schema.aiMemory)
    .values({ key: entry.key, value: entry.value, tags: entry.tags, updatedAt })
    .onConflictDoUpdate({
      target: schema.aiMemory.key,
      set: { value: entry.value, tags: entry.tags, updatedAt },
    });
}

export async function deleteAiMemoryByKey(key: string): Promise<boolean> {
  const rows = await db
    .delete(schema.aiMemory)
    .where(eq(schema.aiMemory.key, key))
    .returning({ key: schema.aiMemory.key });
  return rows.length > 0;
}

export async function countAiMemory(): Promise<number> {
  const [row] = await db.select({ count: sql<number>`count(*)::int` }).from(schema.aiMemory);
  return Number(row?.count ?? 0);
}

export async function getSetting(key: string): Promise<string | null> {
  const rows = await db.select().from(schema.appSettings).where(eq(schema.appSettings.key, key)).limit(1);
  return rows[0]?.value ?? null;
}

export async function setSetting(key: string, value: string): Promise<void> {
  const updatedAt = new Date();
  await db
    .insert(schema.appSettings)
    .values({ key, value, updatedAt })
    .onConflictDoUpdate({ target: schema.appSettings.key, set: { value, updatedAt } });
}
