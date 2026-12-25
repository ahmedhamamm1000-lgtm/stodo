import type { MediaType, SongFull } from '../types';

export const AUDIO_EXTENSIONS = ['.mp3', '.wav', '.m4a', '.aac', '.ogg', '.flac'];
export const VIDEO_EXTENSIONS = ['.mp4', '.webm', '.mov', '.mkv', '.m4v', '.avi'];
export const IMAGE_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp', '.avif'];
export const DOCUMENT_EXTENSIONS = [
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
];
export const ALLOWED_MEDIA_EXTENSIONS = [
  ...AUDIO_EXTENSIONS,
  ...VIDEO_EXTENSIONS,
  ...IMAGE_EXTENSIONS,
  ...DOCUMENT_EXTENSIONS,
];
export const ACCEPT_MEDIA_ATTRIBUTE = [
  ...ALLOWED_MEDIA_EXTENSIONS,
  'audio/*',
  'video/*',
  'image/*',
  'application/pdf',
].join(',');

export function isSupportedMediaFile(file: File): boolean {
  const lower = file.name.toLowerCase();
  return ALLOWED_MEDIA_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

export function getMediaCategory(
  song: Pick<SongFull, 'mediaType' | 'originalName' | 'mimeType' | 'url'>
): MediaType {
  if (
    song.mediaType === 'audio' ||
    song.mediaType === 'video' ||
    song.mediaType === 'image' ||
    song.mediaType === 'document'
  ) {
    return song.mediaType;
  }
  const mime = (song.mimeType || '').toLowerCase();
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('audio/')) return 'audio';
  const candidate = (song.originalName || song.url || '').toLowerCase().split('?')[0];
  if (VIDEO_EXTENSIONS.some((ext) => candidate.endsWith(ext))) return 'video';
  if (IMAGE_EXTENSIONS.some((ext) => candidate.endsWith(ext))) return 'image';
  if (DOCUMENT_EXTENSIONS.some((ext) => candidate.endsWith(ext))) return 'document';
  return 'audio';
}

export function isVideoSong(song: Pick<SongFull, 'mediaType' | 'originalName' | 'mimeType' | 'url'>): boolean {
  return getMediaCategory(song) === 'video';
}

export function isImageSong(song: Pick<SongFull, 'mediaType' | 'originalName' | 'mimeType' | 'url'>): boolean {
  return getMediaCategory(song) === 'image';
}

export function isDocumentSong(song: Pick<SongFull, 'mediaType' | 'originalName' | 'mimeType' | 'url'>): boolean {
  return getMediaCategory(song) === 'document';
}

export function getMediaTypeFromFile(file: File): MediaType {
  const lower = file.name.toLowerCase();
  if (VIDEO_EXTENSIONS.some((ext) => lower.endsWith(ext)) || file.type.startsWith('video/')) {
    return 'video';
  }
  if (IMAGE_EXTENSIONS.some((ext) => lower.endsWith(ext)) || file.type.startsWith('image/')) {
    return 'image';
  }
  if (
    DOCUMENT_EXTENSIONS.some((ext) => lower.endsWith(ext)) ||
    file.type.startsWith('text/') ||
    file.type === 'application/pdf' ||
    file.type === 'application/json' ||
    file.type === 'application/zip'
  ) {
    return 'document';
  }
  return 'audio';
}

export function getPlayableMediaSrc(song: Pick<SongFull, 'url'>): string {
  // Always use same-origin relative /uploads/... path for in-app playback
  // to avoid HTTPS Mixed Content or reverse-proxy host mismatches
  try {
    const parsed = new URL(song.url, window.location.origin);
    if (parsed.pathname.startsWith('/uploads/')) {
      return `${parsed.pathname}${parsed.search}`;
    }
    return song.url;
  } catch {
    return song.url;
  }
}

export function getDownloadUrl(song: Pick<SongFull, 'url'>): string {
  const relative = getPlayableMediaSrc(song);
  return `${relative}${relative.includes('?') ? '&' : '?'}download=1`;
}

export function extractCleanTitle(filename: string): string {
  const withoutExt = filename.replace(/\.[^/.]+$/, '');
  const cleaned = withoutExt
    .replace(/\[[^\]]*\]|\([^)]*\)/g, ' ')
    .replace(/[_.\-+~|]+/g, ' ')
    .replace(
      /\b(official|audio|video|lyrics|hq|hd|1080p|720p|4k|320kbps|128kbps|mp3|mp4|full|remix|version)\b/gi,
      ' '
    )
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || withoutExt.trim() || 'ملف وسائط';
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 ك.ب';
  const units = ['بايت', 'ك.ب', 'م.ب', 'ج.ب'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / Math.pow(1024, i);
  const formatted = i === 0 ? value.toFixed(0) : value.toFixed(value >= 10 ? 1 : 2);
  return `${formatted} ${units[i]}`;
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const total = Math.floor(seconds);
  const hours = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hours > 0) {
    return `${String(hours)}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatUploadDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  try {
    return new Intl.DateTimeFormat('ar-EG', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

export function getFormatLabel(filename: string, mimeType: string): string {
  const cleanName = filename.split('?')[0];
  const match = /\.([^.]+)$/.exec(cleanName);
  if (match) return match[1].toUpperCase();
  const mime = mimeType.toLowerCase();
  if (mime.includes('webm')) return 'WEBM';
  if (mime.includes('quicktime')) return 'MOV';
  if (mime.includes('matroska') || mime.includes('mkv')) return 'MKV';
  if (mime.includes('msvideo') || mime.includes('avi')) return 'AVI';
  if (mime.includes('video/mp4')) return 'MP4';
  if (mime.includes('wav')) return 'WAV';
  if (mime.includes('ogg')) return 'OGG';
  if (mime.includes('mp4') || mime.includes('m4a')) return 'M4A';
  if (mime.includes('aac')) return 'AAC';
  if (mime.includes('flac')) return 'FLAC';
  if (mime.includes('jpeg') || mime.includes('jpg')) return 'JPG';
  if (mime.includes('png')) return 'PNG';
  if (mime.includes('webp')) return 'WEBP';
  if (mime.includes('gif')) return 'GIF';
  if (mime.includes('pdf')) return 'PDF';
  if (mime.includes('json')) return 'JSON';
  if (mime.includes('zip')) return 'ZIP';
  if (mime.includes('plain')) return 'TXT';
  return 'MP3';
}

export function isValidHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export async function copyToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below
    }
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}
