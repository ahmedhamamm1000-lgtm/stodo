export type MediaCategory = 'audio' | 'video' | 'image' | 'document';

export interface SongRecord {
  id: string;
  title: string;
  originalName: string;
  filename: string;
  blobUrl?: string;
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
