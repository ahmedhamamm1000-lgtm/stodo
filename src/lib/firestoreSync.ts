import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import type { AiMemoryEntry, MediaType, SongFull } from '../types';

const VALID_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

function clampString(value: string, maxLen: number): string {
  return value.length > maxLen ? value.slice(0, maxLen) : value;
}

function normalizeMediaType(value: unknown): MediaType {
  if (value === 'video' || value === 'image' || value === 'document') return value;
  return 'audio';
}

function sanitizeDocId(raw: string, prefix: string): string {
  if (VALID_ID_RE.test(raw)) return raw;
  // Deterministic safe hex digest (DJB2 dual-hash) for keys with spaces/Arabic/symbols
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= code + i;
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  return `${prefix}_${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

const inFlightProfileEnsures = new Map<string, Promise<void>>();

export async function ensureUserProfileDoc(user: User): Promise<void> {
  const existingPromise = inFlightProfileEnsures.get(user.uid);
  if (existingPromise) {
    return existingPromise;
  }

  const run = (async () => {
    const path = `users/${user.uid}`;
    const ref = doc(db, 'users', user.uid);
    const displayName =
      clampString((user.displayName || user.email?.split('@')[0] || 'User').trim(), 100) || 'User';
    const photoURL = user.photoURL ? clampString(user.photoURL, 500) : undefined;

    let snap;
    try {
      snap = await getDoc(ref);
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, path);
    }

    if (!snap.exists()) {
      try {
        await setDoc(ref, {
          ownerId: user.uid,
          displayName,
          ...(photoURL ? { photoURL } : {}),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, path);
      }
      return;
    }

    const existing = snap.data() as Record<string, unknown>;
    const hasValidCreatedAt =
      typeof existing.createdAt === 'object' &&
      existing.createdAt !== null &&
      typeof (existing.createdAt as { toDate?: unknown }).toDate === 'function';
    const allowedKeys = new Set(['ownerId', 'displayName', 'photoURL', 'createdAt', 'updatedAt']);
    const hasLegacyKeys = Object.keys(existing).some((k) => !allowedKeys.has(k));
    const isLegacyShape =
      existing.ownerId !== user.uid || !hasValidCreatedAt || hasLegacyKeys;

    if (isLegacyShape) {
      try {
        await setDoc(ref, {
          ownerId: user.uid,
          displayName,
          ...(photoURL ? { photoURL } : {}),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, path);
      }
      return;
    }

    const nameChanged = existing.displayName !== displayName;
    const photoChanged = Boolean(photoURL) && existing.photoURL !== photoURL;
    if (nameChanged || photoChanged) {
      try {
        await updateDoc(ref, {
          displayName,
          ...(photoURL ? { photoURL } : {}),
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, path);
      }
    }
  })();

  inFlightProfileEnsures.set(user.uid, run);
  try {
    await run;
  } finally {
    inFlightProfileEnsures.delete(user.uid);
  }
}

export interface CloudLibrarySnapshot {
  songs: SongFull[];
  memory: AiMemoryEntry[];
  songCount: number;
  memoryCount: number;
}

export async function loadCloudLibrary(uid: string): Promise<CloudLibrarySnapshot> {
  const songsPath = `users/${uid}/songs`;
  const memoryPath = `users/${uid}/aiMemory`;
  let songs: SongFull[] = [];
  let memory: AiMemoryEntry[] = [];

  try {
    const songsQuery = query(
      collection(db, 'users', uid, 'songs'),
      where('ownerId', '==', uid),
      limit(200)
    );
    const snap = await getDocs(songsQuery);
    songs = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: String(data.id || d.id),
        title: String(data.title || ''),
        originalName: String(data.originalName || ''),
        url: String(data.url || ''),
        size: typeof data.size === 'number' ? data.size : 0,
        mimeType: String(data.mimeType || 'application/octet-stream'),
        mediaType: normalizeMediaType(data.mediaType),
        uploadedAt: String(data.uploadedAt || new Date().toISOString()),
        ...(data.source === 'upload' || data.source === 'url' ? { source: data.source } : {}),
        ...(typeof data.sourceUrl === 'string' ? { sourceUrl: data.sourceUrl } : {}),
        ...(typeof data.favorite === 'boolean' ? { favorite: data.favorite } : {}),
        ...(typeof data.duration === 'number' ? { duration: data.duration } : {}),
        ...(typeof data.notes === 'string' ? { notes: data.notes } : {}),
        ...(typeof data.order === 'number' ? { order: data.order } : {}),
      };
    });
    songs.sort((a, b) => (a.order ?? 999999) - (b.order ?? 999999));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, songsPath);
  }

  try {
    const memQuery = query(
      collection(db, 'users', uid, 'aiMemory'),
      where('ownerId', '==', uid),
      limit(200)
    );
    const snap = await getDocs(memQuery);
    memory = snap.docs.map((d) => {
      const data = d.data();
      const rawUpdated = data.updatedAt;
      const updatedIso =
        rawUpdated && typeof rawUpdated.toDate === 'function'
          ? (rawUpdated.toDate() as Date).toISOString()
          : new Date().toISOString();
      return {
        key: String(data.key || d.id),
        value: String(data.value || ''),
        tags: Array.isArray(data.tags) ? data.tags.filter((t): t is string => typeof t === 'string').slice(0, 10) : [],
        updatedAt: updatedIso,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, memoryPath);
  }

  return {
    songs,
    memory,
    songCount: songs.length,
    memoryCount: memory.length,
  };
}

function buildSongPayload(uid: string, songId: string, song: SongFull, isUpdate: boolean): Record<string, unknown> {
  const base: Record<string, unknown> = {
    id: songId,
    ownerId: uid,
    title: clampString((song.title || song.originalName || 'file').trim(), 200) || 'file',
    originalName: clampString((song.originalName || song.title || 'file').trim(), 260) || 'file',
    url: clampString((song.url || `/uploads/${songId}`).trim(), 1000),
    size: Math.max(0, Math.min(262144000, Number.isFinite(song.size) ? Math.round(song.size) : 0)),
    mimeType: clampString((song.mimeType || 'application/octet-stream').trim(), 120),
    mediaType: normalizeMediaType(song.mediaType),
    uploadedAt: clampString(song.uploadedAt || new Date().toISOString(), 64),
    updatedAt: serverTimestamp(),
  };
  if (!isUpdate) {
    base.createdAt = serverTimestamp();
  }
  if (song.source === 'upload' || song.source === 'url') {
    base.source = song.source;
  }
  if (typeof song.sourceUrl === 'string' && song.sourceUrl.trim()) {
    base.sourceUrl = clampString(song.sourceUrl.trim(), 1000);
  }
  if (typeof song.favorite === 'boolean') {
    base.favorite = song.favorite;
  }
  if (typeof song.duration === 'number' && Number.isFinite(song.duration) && song.duration >= 0) {
    base.duration = Math.min(86400, song.duration);
  }
  if (typeof song.notes === 'string' && song.notes.trim()) {
    base.notes = clampString(song.notes.trim(), 1000);
  }
  if (typeof song.order === 'number' && Number.isFinite(song.order) && song.order >= 0) {
    base.order = Math.min(1000000, Math.round(song.order));
  }
  return base;
}

export async function syncSongToFirestore(user: User, song: SongFull): Promise<void> {
  await ensureUserProfileDoc(user);
  const songId = sanitizeDocId(song.id, 'song');
  const path = `users/${user.uid}/songs/${songId}`;
  const ref = doc(db, 'users', user.uid, 'songs', songId);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, buildSongPayload(user.uid, songId, song, false));
    } else {
      const payload = buildSongPayload(user.uid, songId, song, true);
      delete payload.id;
      delete payload.ownerId;
      await updateDoc(ref, payload);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteSongFromFirestore(user: User, songIdRaw: string): Promise<void> {
  const songId = sanitizeDocId(songIdRaw, 'song');
  const path = `users/${user.uid}/songs/${songId}`;
  try {
    await deleteDoc(doc(db, 'users', user.uid, 'songs', songId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function syncMemoryToFirestore(user: User, entry: AiMemoryEntry): Promise<void> {
  await ensureUserProfileDoc(user);
  const key = clampString(entry.key.trim(), 120);
  const value = clampString(entry.value, 4000);
  if (!key || !value) return;
  const memId = sanitizeDocId(key, 'mem');
  const path = `users/${user.uid}/aiMemory/${memId}`;
  const ref = doc(db, 'users', user.uid, 'aiMemory', memId);
  const tags = Array.isArray(entry.tags)
    ? entry.tags
        .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
        .map((t) => clampString(t.trim(), 40))
        .slice(0, 10)
    : [];

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        ownerId: user.uid,
        key,
        value,
        tags,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        value,
        tags,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteMemoryFromFirestore(user: User, key: string): Promise<void> {
  const memId = sanitizeDocId(key.trim(), 'mem');
  const path = `users/${user.uid}/aiMemory/${memId}`;
  try {
    await deleteDoc(doc(db, 'users', user.uid, 'aiMemory', memId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function syncAllLocalToFirestore(
  user: User,
  songs: SongFull[],
  memoryEntries: AiMemoryEntry[]
): Promise<{ syncedSongs: number; syncedMemory: number }> {
  await ensureUserProfileDoc(user);
  const existingSnap = await loadCloudLibrary(user.uid);
  const existingSongIds = new Set(existingSnap.songs.map((s) => sanitizeDocId(s.id, 'song')));
  const existingMemIds = new Set(existingSnap.memory.map((m) => sanitizeDocId(m.key, 'mem')));

  const operations: Array<{ kind: 'set' | 'update'; path: string; ref: ReturnType<typeof doc>; data: Record<string, unknown> }> = [];

  for (const song of songs.slice(0, 200)) {
    const songId = sanitizeDocId(song.id, 'song');
    const ref = doc(db, 'users', user.uid, 'songs', songId);
    if (!existingSongIds.has(songId)) {
      operations.push({
        kind: 'set',
        path: `users/${user.uid}/songs/${songId}`,
        ref,
        data: buildSongPayload(user.uid, songId, song, false),
      });
    } else {
      const payload = buildSongPayload(user.uid, songId, song, true);
      delete payload.id;
      delete payload.ownerId;
      operations.push({
        kind: 'update',
        path: `users/${user.uid}/songs/${songId}`,
        ref,
        data: payload,
      });
    }
  }

  for (const entry of memoryEntries.slice(0, 200)) {
    const key = clampString(entry.key.trim(), 120);
    const value = clampString(entry.value, 4000);
    if (!key || !value) continue;
    const memId = sanitizeDocId(key, 'mem');
    const ref = doc(db, 'users', user.uid, 'aiMemory', memId);
    const tags = Array.isArray(entry.tags)
      ? entry.tags
          .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
          .map((t) => clampString(t.trim(), 40))
          .slice(0, 10)
      : [];
    if (!existingMemIds.has(memId)) {
      operations.push({
        kind: 'set',
        path: `users/${user.uid}/aiMemory/${memId}`,
        ref,
        data: {
          ownerId: user.uid,
          key,
          value,
          tags,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      });
    } else {
      operations.push({
        kind: 'update',
        path: `users/${user.uid}/aiMemory/${memId}`,
        ref,
        data: {
          value,
          tags,
          updatedAt: serverTimestamp(),
        },
      });
    }
  }

  // Commit in chunks safely below Firestore's 500-op batch cap
  const CHUNK_SIZE = 400;
  for (let i = 0; i < operations.length; i += CHUNK_SIZE) {
    const chunk = operations.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const op of chunk) {
      if (op.kind === 'set') {
        batch.set(op.ref, op.data);
      } else {
        batch.update(op.ref, op.data);
      }
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, chunk[0]?.path || `users/${user.uid}`);
    }
  }

  // Update workspace meta doc
  const metaRef = doc(db, 'users', user.uid, 'meta', 'workspace');
  try {
    const metaSnap = await getDoc(metaRef);
    if (!metaSnap.exists()) {
      await setDoc(metaRef, {
        ownerId: user.uid,
        songCount: songs.length,
        memoryCount: memoryEntries.length,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(metaRef, {
        songCount: songs.length,
        memoryCount: memoryEntries.length,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${user.uid}/meta/workspace`);
  }

  return {
    syncedSongs: songs.slice(0, 200).length,
    syncedMemory: memoryEntries.slice(0, 200).length,
  };
}

// =========================================================================
// Shared Public Catalog (read-only for all visitors; write-only for owner)
// =========================================================================
export const APP_OWNER_EMAIL = 'ahmedhamamm1002@gmail.com';

export function isAppOwnerUser(user: User | null): boolean {
  return Boolean(
    user &&
      user.emailVerified &&
      user.email &&
      user.email.toLowerCase() === APP_OWNER_EMAIL.toLowerCase()
  );
}

function buildPublicSongPayload(songId: string, song: SongFull, isUpdate: boolean): Record<string, unknown> {
  const base: Record<string, unknown> = {
    id: songId,
    visibility: 'public',
    title: clampString((song.title || song.originalName || 'file').trim(), 200) || 'file',
    originalName: clampString((song.originalName || song.title || 'file').trim(), 260) || 'file',
    url: clampString((song.url || `/uploads/${songId}`).trim(), 1000),
    size: Math.max(0, Math.min(262144000, Number.isFinite(song.size) ? Math.round(song.size) : 0)),
    mimeType: clampString((song.mimeType || 'application/octet-stream').trim(), 120),
    mediaType: normalizeMediaType(song.mediaType),
    uploadedAt: clampString(song.uploadedAt || new Date().toISOString(), 64),
    updatedAt: serverTimestamp(),
  };
  if (!isUpdate) {
    base.createdAt = serverTimestamp();
  }
  if (song.source === 'upload' || song.source === 'url') {
    base.source = song.source;
  }
  if (typeof song.sourceUrl === 'string' && song.sourceUrl.trim()) {
    base.sourceUrl = clampString(song.sourceUrl.trim(), 1000);
  }
  if (typeof song.favorite === 'boolean') {
    base.favorite = song.favorite;
  }
  if (typeof song.duration === 'number' && Number.isFinite(song.duration) && song.duration >= 0) {
    base.duration = Math.min(86400, song.duration);
  }
  if (typeof song.notes === 'string' && song.notes.trim()) {
    base.notes = clampString(song.notes.trim(), 1000);
  }
  if (typeof song.order === 'number' && Number.isFinite(song.order) && song.order >= 0) {
    base.order = Math.min(1000000, Math.round(song.order));
  }
  return base;
}

export async function loadPublicCatalog(): Promise<CloudLibrarySnapshot> {
  const songsPath = 'publicSongs';
  const memoryPath = 'publicMemory';
  let songs: SongFull[] = [];
  let memory: AiMemoryEntry[] = [];

  try {
    const q = query(
      collection(db, songsPath),
      where('visibility', '==', 'public'),
      limit(200)
    );
    const snap = await getDocs(q);
    songs = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: String(data.id || d.id),
        title: String(data.title || ''),
        originalName: String(data.originalName || ''),
        url: String(data.url || ''),
        size: typeof data.size === 'number' ? data.size : 0,
        mimeType: String(data.mimeType || 'application/octet-stream'),
        mediaType: normalizeMediaType(data.mediaType),
        uploadedAt: String(data.uploadedAt || new Date().toISOString()),
        ...(data.source === 'upload' || data.source === 'url' ? { source: data.source } : {}),
        ...(typeof data.sourceUrl === 'string' ? { sourceUrl: data.sourceUrl } : {}),
        ...(typeof data.favorite === 'boolean' ? { favorite: data.favorite } : {}),
        ...(typeof data.duration === 'number' ? { duration: data.duration } : {}),
        ...(typeof data.notes === 'string' ? { notes: data.notes } : {}),
        ...(typeof data.order === 'number' ? { order: data.order } : {}),
      };
    });
    songs.sort((a, b) => (a.order ?? 999999) - (b.order ?? 999999));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, songsPath);
  }

  try {
    const q = query(
      collection(db, memoryPath),
      where('visibility', '==', 'public'),
      limit(200)
    );
    const snap = await getDocs(q);
    memory = snap.docs.map((d) => {
      const data = d.data();
      const rawUpdated = data.updatedAt;
      const updatedIso =
        rawUpdated && typeof rawUpdated.toDate === 'function'
          ? (rawUpdated.toDate() as Date).toISOString()
          : new Date().toISOString();
      return {
        key: String(data.key || d.id),
        value: String(data.value || ''),
        tags: Array.isArray(data.tags)
          ? data.tags.filter((t): t is string => typeof t === 'string').slice(0, 10)
          : [],
        updatedAt: updatedIso,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, memoryPath);
  }

  return {
    songs,
    memory,
    songCount: songs.length,
    memoryCount: memory.length,
  };
}

export async function syncPublicSongToFirestore(user: User, song: SongFull): Promise<void> {
  if (!isAppOwnerUser(user)) return;
  const songId = sanitizeDocId(song.id, 'song');
  const path = `publicSongs/${songId}`;
  const ref = doc(db, 'publicSongs', songId);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, buildPublicSongPayload(songId, song, false));
    } else {
      const payload = buildPublicSongPayload(songId, song, true);
      delete payload.id;
      delete payload.visibility;
      await updateDoc(ref, payload);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deletePublicSongFromFirestore(user: User, songIdRaw: string): Promise<void> {
  if (!isAppOwnerUser(user)) return;
  const songId = sanitizeDocId(songIdRaw, 'song');
  const path = `publicSongs/${songId}`;
  try {
    await deleteDoc(doc(db, 'publicSongs', songId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function syncAllToPublicCatalog(
  user: User,
  songs: SongFull[],
  memoryEntries: AiMemoryEntry[]
): Promise<{ syncedSongs: number; syncedMemory: number }> {
  if (!isAppOwnerUser(user)) {
    throw new Error('النشر للمكتبة العامة متاح لحساب المالك فقط');
  }
  const existingSnap = await loadPublicCatalog();
  const existingSongIds = new Set(existingSnap.songs.map((s) => sanitizeDocId(s.id, 'song')));
  const existingMemIds = new Set(existingSnap.memory.map((m) => sanitizeDocId(m.key, 'mem')));

  const operations: Array<{ kind: 'set' | 'update'; path: string; ref: ReturnType<typeof doc>; data: Record<string, unknown> }> = [];

  for (const song of songs.slice(0, 200)) {
    const songId = sanitizeDocId(song.id, 'song');
    const ref = doc(db, 'publicSongs', songId);
    if (!existingSongIds.has(songId)) {
      operations.push({
        kind: 'set',
        path: `publicSongs/${songId}`,
        ref,
        data: buildPublicSongPayload(songId, song, false),
      });
    } else {
      const payload = buildPublicSongPayload(songId, song, true);
      delete payload.id;
      delete payload.visibility;
      operations.push({
        kind: 'update',
        path: `publicSongs/${songId}`,
        ref,
        data: payload,
      });
    }
  }

  for (const entry of memoryEntries.slice(0, 200)) {
    const key = clampString(entry.key.trim(), 120);
    const value = clampString(entry.value, 4000);
    if (!key || !value) continue;
    const memId = sanitizeDocId(key, 'mem');
    const ref = doc(db, 'publicMemory', memId);
    const tags = Array.isArray(entry.tags)
      ? entry.tags
          .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
          .map((t) => clampString(t.trim(), 40))
          .slice(0, 10)
      : [];
    if (!existingMemIds.has(memId)) {
      operations.push({
        kind: 'set',
        path: `publicMemory/${memId}`,
        ref,
        data: {
          visibility: 'public',
          key,
          value,
          tags,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      });
    } else {
      operations.push({
        kind: 'update',
        path: `publicMemory/${memId}`,
        ref,
        data: {
          value,
          tags,
          updatedAt: serverTimestamp(),
        },
      });
    }
  }

  const CHUNK_SIZE = 400;
  for (let i = 0; i < operations.length; i += CHUNK_SIZE) {
    const chunk = operations.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const op of chunk) {
      if (op.kind === 'set') batch.set(op.ref, op.data);
      else batch.update(op.ref, op.data);
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, chunk[0]?.path || 'publicSongs');
    }
  }

  return {
    syncedSongs: songs.slice(0, 200).length,
    syncedMemory: memoryEntries.slice(0, 200).length,
  };
}
