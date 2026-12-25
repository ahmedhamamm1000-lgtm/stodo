export type RepeatMode = 'off' | 'all' | 'one';

export type MediaType = 'audio' | 'video' | 'image' | 'document';

export type WorkspaceTab = 'overview' | 'library' | 'import' | 'upload' | 'esp32' | 'storage' | 'ai-code';

export interface SongFull {
  id: string;
  title: string;
  originalName: string;
  url: string;
  size: number;
  mimeType: string;
  mediaType?: MediaType;
  uploadedAt: string;
  source?: 'upload' | 'url';
  sourceUrl?: string;
  favorite?: boolean;
  duration?: number;
  notes?: string;
  order?: number;
}

export interface AiMemoryEntry {
  key: string;
  value: string;
  tags?: string[];
  updatedAt: string;
}

export interface SearchTestResult {
  found: boolean;
  id?: string;
  title?: string;
  url?: string;
  score?: number;
  normalizedQuery?: string;
  mediaType?: MediaType;
}

export interface NetworkInfo {
  baseUrl: string;
  localIps: string[];
  port: number;
}

export interface PendingUploadItem {
  localId: string;
  file: File;
  title: string;
}

export interface CloudStats {
  storage: {
    provider: string;
    configured: boolean;
    filesCount: number;
    totalBytes: number;
  };
  database: {
    provider: string;
    connected: boolean;
    songsCount: number;
    memoryCount: number;
  };
  checkedAt: string;
}
