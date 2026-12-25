import './env.ts';
import { del, put } from '@vercel/blob';
import fs from 'node:fs';

const BLOB_PREFIX = 'media/';

export function isBlobStorageConfigured(): boolean {
  return Boolean((process.env.BLOB_READ_WRITE_TOKEN || '').trim());
}

export async function uploadMediaToBlob(
  tempFilePath: string,
  filename: string,
  contentType: string
): Promise<string> {
  if (!isBlobStorageConfigured()) {
    throw new Error('التخزين السحابي الدائم غير مهيأ (BLOB_READ_WRITE_TOKEN غير موجود)');
  }
  const blob = await put(`${BLOB_PREFIX}${filename}`, fs.createReadStream(tempFilePath), {
    access: 'public',
    contentType,
    addRandomSuffix: false,
    allowOverwrite: true,
  });
  return blob.url;
}

export async function deleteBlobByUrl(blobUrl?: string | null): Promise<void> {
  if (!blobUrl || !isBlobStorageConfigured()) return;
  try {
    await del(blobUrl);
  } catch {
    // Deletion is best-effort; orphaned blobs never block removing a record
  }
}
