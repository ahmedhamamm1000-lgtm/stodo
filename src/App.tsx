import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import {
  Cloud,
  Cpu,
  LayoutDashboard,
  Link2,
  ListMusic,
  Loader2,
  Maximize2,
  Minimize2,
  RefreshCw,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { AudioPlayerBar } from './components/AudioPlayerBar';
import { MusicControlDeck } from './components/MusicControlDeck';
import { SongsLibrary } from './components/SongsLibrary';
import { UrlImporter } from './components/UrlImporter';
import { UnifiedJsonCard } from './components/UnifiedJsonCard';
import { useFirebase } from './contexts/FirebaseContext';
import { isQuotaExceededError } from './lib/firebase';
import {
  isAppOwnerUser,
  loadPublicCatalog,
  syncAllToPublicCatalog,
  syncPublicSongToFirestore,
} from './lib/firestoreSync';
import type { AiMemoryEntry } from './types';

const ApiEndpointsPanel = lazy(() =>
  import('./components/ApiEndpointsPanel').then((m) => ({ default: m.ApiEndpointsPanel }))
);
const AiCodeViewer = lazy(() =>
  import('./components/AiCodeViewer').then((m) => ({ default: m.AiCodeViewer }))
);
const CloudStoragePanel = lazy(() =>
  import('./components/CloudStoragePanel').then((m) => ({ default: m.CloudStoragePanel }))
);
const UploadZone = lazy(() =>
  import('./components/UploadZone').then((m) => ({ default: m.UploadZone }))
);
const VoiceSearchTester = lazy(() =>
  import('./components/VoiceSearchTester').then((m) => ({ default: m.VoiceSearchTester }))
);
import type {
  MediaType,
  NetworkInfo,
  PendingUploadItem,
  RepeatMode,
  SongFull,
  WorkspaceTab,
} from './types';
import {
  ACCEPT_MEDIA_ATTRIBUTE,
  extractCleanTitle,
  formatBytes,
  getPlayableMediaSrc,
  isSupportedMediaFile,
  isVideoSong,
} from './utils/audio';

interface ToastState {
  message: string;
  tone: 'success' | 'error';
}

const SPEED_CYCLE = [0.75, 1, 1.25, 1.5, 2];

const NAV_ITEMS: { id: WorkspaceTab; label: string; icon: typeof LayoutDashboard }[] = [
  { id: 'overview', label: 'لوحة التحكم', icon: LayoutDashboard },
  { id: 'library', label: 'المكتبة الكاملة', icon: ListMusic },
  { id: 'import', label: 'تحميل من رابط', icon: Link2 },
  { id: 'upload', label: 'رفع ملفات', icon: Upload },
  { id: 'storage', label: 'السحابة (Firebase)', icon: Cloud },
  { id: 'esp32', label: 'ربط ESP32', icon: Cpu },
  { id: 'ai-code', label: 'عرض بالرمز', icon: Sparkles },
];

function readInitialSharedCode(): string {
  if (typeof window === 'undefined') return '';
  const params = new URLSearchParams(window.location.search);
  return (params.get('code') || '').trim();
}

export default function App() {
  const { user: firebaseUser, authReady: firebaseAuthReady, connected: firebaseConnected } = useFirebase();
  const [cloudSongsCount, setCloudSongsCount] = useState<number | null>(null);
  const [cloudMemoryCount, setCloudMemoryCount] = useState<number | null>(null);
  const [lastCloudSyncAt, setLastCloudSyncAt] = useState<string | null>(null);
  const [syncingCloud, setSyncingCloud] = useState(false);
  const [loadingCloud, setLoadingCloud] = useState(false);

  const [sharedCode, setSharedCode] = useState<string>(() => readInitialSharedCode());
  const [isStandaloneAiView, setIsStandaloneAiView] = useState<boolean>(
    () => readInitialSharedCode().length > 0
  );
  const [activeTab, setActiveTab] = useState<WorkspaceTab>(() =>
    readInitialSharedCode().length > 0 ? 'ai-code' : 'overview'
  );
  const [songs, setSongs] = useState<SongFull[]>([]);
  const [totalSize, setTotalSize] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [networkInfo, setNetworkInfo] = useState<NetworkInfo | null>(null);
  const [apiKey, setApiKey] = useState<string>('');

  // Pending upload queue managed at root so the file picker works synchronously from any tab
  const [pendingUploads, setPendingUploads] = useState<PendingUploadItem[]>([]);

  // Unified playback engine state (supports both audio & video)
  const [queue, setQueue] = useState<SongFull[]>([]);
  const [activeSong, setActiveSong] = useState<SongFull | null>(null);
  const [isVideoExpanded, setIsVideoExpanded] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(0.85);
  const [isMuted, setIsMuted] = useState(false);
  const [isShuffle, setIsShuffle] = useState(false);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>('off');
  const [playbackRate, setPlaybackRate] = useState(1);

  const [toast, setToast] = useState<ToastState | null>(null);

  const mediaRef = useRef<HTMLVideoElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const savedDurationIdsRef = useRef<Set<string>>(new Set());

  // Refs synced with latest state for stable listeners
  const queueRef = useRef<SongFull[]>([]);
  const activeSongRef = useRef<SongFull | null>(null);
  const isShuffleRef = useRef(false);
  const repeatModeRef = useRef<RepeatMode>('off');
  const songsRef = useRef<SongFull[]>([]);

  queueRef.current = queue;
  activeSongRef.current = activeSong;
  isShuffleRef.current = isShuffle;
  repeatModeRef.current = repeatMode;
  songsRef.current = songs;

  const notify = useCallback((message: string, tone: 'success' | 'error' = 'success') => {
    setToast({ message, tone });
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 3200);
  }, []);

  const fetchSongs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/songs?full=1');
      if (!res.ok) throw new Error('failed');
      const data = (await res.json()) as { songs: SongFull[]; count: number; totalSize: number };
      const list = Array.isArray(data.songs) ? data.songs : [];
      setSongs(list);
      setTotalSize(typeof data.totalSize === 'number' ? data.totalSize : 0);
      setQueue((prev) => {
        if (prev.length === 0) return list;
        const byId = new Map(list.map((s) => [s.id, s]));
        return prev
          .map((item) => byId.get(item.id))
          .filter((item): item is SongFull => Boolean(item));
      });
    } catch {
      setError('تعذر تحميل قائمة الملفات من الخادم. تأكد من تشغيل السيرفر ثم أعد المحاولة.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchSongs();
    void fetch('/api/network')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: NetworkInfo | null) => {
        if (data && typeof data.baseUrl === 'string') {
          setNetworkInfo(data);
        }
      })
      .catch(() => {
        // Optional metadata
      });
    void fetch('/api/esp32/key')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { apiKey?: string } | null) => {
        if (data && typeof data.apiKey === 'string') {
          setApiKey(data.apiKey);
        }
      })
      .catch(() => {
        // Optional metadata
      });

    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, [fetchSongs]);

  const loadCloudCounts = useCallback(async () => {
    try {
      const snap = await loadPublicCatalog();
      setCloudSongsCount(snap.songCount);
      setCloudMemoryCount(snap.memoryCount);
      if (snap.songs.length > 0) {
        setSongs((prev) => {
          const byId = new Map<string, SongFull>();
          for (const item of prev) byId.set(item.id, item);
          for (const item of snap.songs) {
            if (!byId.has(item.id)) byId.set(item.id, item);
          }
          const merged = Array.from(byId.values());
          setTotalSize(merged.reduce((acc, s) => acc + (s.size || 0), 0));
          return merged;
        });
      }
    } catch {
      // Errors are surfaced via handleFirestoreError logs when triggered interactively
    }
  }, []);

  useEffect(() => {
    if (!firebaseAuthReady) return;
    void loadCloudCounts();
  }, [firebaseAuthReady, loadCloudCounts]);

  const handleManualCloudSync = useCallback(async () => {
    if (syncingCloud) return;
    if (!firebaseUser) {
      setActiveTab('storage');
      notify('سجّل الدخول بحساب المالك لنشر المكتبة للجميع', 'error');
      return;
    }
    if (!isAppOwnerUser(firebaseUser)) {
      setActiveTab('storage');
      notify('النشر والتعديل متاح لحساب المالك فقط. يمكنك تصفح المكتبة العامة بحرية.', 'error');
      return;
    }
    setSyncingCloud(true);
    try {
      let memoryEntries: AiMemoryEntry[] = [];
      if (apiKey) {
        const memRes = await fetch('/api/ai/memory', {
          headers: { 'X-API-Key': apiKey },
        }).catch(() => null);
        if (memRes && memRes.ok) {
          const memData = (await memRes.json()) as { memory?: AiMemoryEntry[] };
          if (Array.isArray(memData.memory)) memoryEntries = memData.memory;
        }
      }
      const result = await syncAllToPublicCatalog(firebaseUser, songs, memoryEntries);
      setCloudSongsCount(result.syncedSongs);
      setCloudMemoryCount(result.syncedMemory);
      setLastCloudSyncAt(new Date().toISOString());
      notify(
        `تم نشر ${result.syncedSongs} سجل و${result.syncedMemory} عنصر ذاكرة في المكتبة العامة لجميع الزوار`
      );
    } catch (err) {
      if (isQuotaExceededError(err)) {
        notify('تم تجاوز الحصة اليومية المجانية لـ Firestore. تتجدد تلقائياً غداً.', 'error');
      } else {
        notify('تعذر نشر المكتبة على Firebase Firestore حالياً', 'error');
      }
    } finally {
      setSyncingCloud(false);
    }
  }, [syncingCloud, firebaseUser, apiKey, songs, notify]);

  const handlePullFromCloud = useCallback(async () => {
    if (loadingCloud) return;
    setLoadingCloud(true);
    try {
      const snap = await loadPublicCatalog();
      setCloudSongsCount(snap.songCount);
      setCloudMemoryCount(snap.memoryCount);
      if (snap.songs.length > 0) {
        setSongs((prev) => {
          const byId = new Map<string, SongFull>();
          for (const item of prev) byId.set(item.id, item);
          for (const item of snap.songs) {
            if (!byId.has(item.id)) byId.set(item.id, item);
          }
          const merged = Array.from(byId.values());
          setTotalSize(merged.reduce((acc, s) => acc + (s.size || 0), 0));
          return merged;
        });
      }
      if (snap.memory.length > 0 && apiKey) {
        await Promise.all(
          snap.memory.map((entry) =>
            fetch('/api/ai/memory', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'X-API-Key': apiKey,
              },
              body: JSON.stringify({
                key: entry.key,
                value: entry.value,
                tags: entry.tags || [],
              }),
            }).catch(() => null)
          )
        );
      }
      setLastCloudSyncAt(new Date().toISOString());
      notify(`تم تحديث ${snap.songCount} سجل و${snap.memoryCount} عنصر ذاكرة من المكتبة العامة`);
    } catch (err) {
      if (isQuotaExceededError(err)) {
        notify('تم تجاوز الحصة اليومية المجانية لـ Firestore. تتجدد تلقائياً غداً.', 'error');
      } else {
        notify('تعذر جلب المكتبة العامة من Firebase Firestore حالياً', 'error');
      }
    } finally {
      setLoadingCloud(false);
    }
  }, [loadingCloud, apiKey, notify]);

  // Keep <video> volume, muted, and playbackRate synced
  useEffect(() => {
    const media = mediaRef.current;
    if (!media) return;
    media.volume = volume;
    media.muted = isMuted;
    media.playbackRate = playbackRate;
  }, [volume, isMuted, playbackRate]);

  const enqueueSelectedFiles = useCallback(
    (fileList: FileList | File[]) => {
      const incoming = Array.from(fileList);
      if (incoming.length === 0) return;

      const valid: PendingUploadItem[] = [];
      let rejectedCount = 0;

      for (const file of incoming) {
        if (!isSupportedMediaFile(file)) {
          rejectedCount += 1;
          continue;
        }
        valid.push({
          localId: `${file.name}-${file.size}-${crypto.randomUUID().slice(0, 6)}`,
          file,
          title: extractCleanTitle(file.name),
        });
      }

      if (rejectedCount > 0) {
        notify(
          `تم تجاهل ${rejectedCount} ملف غير مدعوم. الصيغ المدعومة تشمل MP3, WAV, M4A, MP4, WEBM, MOV, MKV`,
          'error'
        );
      }

      if (valid.length > 0) {
        setPendingUploads((prev) => [...prev, ...valid].slice(0, 20));
        setActiveTab('upload');
      }
    },
    [notify]
  );

  const handleGlobalFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files?.length) {
      enqueueSelectedFiles(e.target.files);
      e.target.value = '';
    }
  };

  // Trigger file dialog synchronously inside the user click gesture (fixes browser popup blocks)
  const triggerUploadPicker = () => {
    setActiveTab('upload');
    fileInputRef.current?.click();
  };

  const startTrack = useCallback(
    (song: SongFull) => {
      const media = mediaRef.current;
      if (!media) return;
      const src = getPlayableMediaSrc(song);
      setActiveSong(song);
      setCurrentTime(0);
      setDuration(song.duration || 0);
      if (isVideoSong(song)) {
        setIsVideoExpanded(true);
      } else {
        setIsVideoExpanded(false);
      }
      media.src = src;
      media.playbackRate = playbackRate;
      media.volume = volume;
      media.muted = isMuted;
      media.load();
      void media.play().catch(() => {
        notify('تعذر بدء تشغيل هذا الملف. تأكد من دعم المتصفح للصيغة أو الترميز', 'error');
      });
    },
    [playbackRate, volume, isMuted, notify]
  );

  const playSong = useCallback(
    (song: SongFull) => {
      const media = mediaRef.current;
      if (!media) return;

      if (activeSongRef.current?.id === song.id) {
        if (media.paused) {
          void media.play().catch(() => {
            notify('تعذر استئناف التشغيل تلقائياً', 'error');
          });
        } else {
          media.pause();
        }
        return;
      }

      setQueue((prev) => {
        if (prev.length === 0) return songsRef.current.length ? songsRef.current : [song];
        if (prev.some((s) => s.id === song.id)) return prev;
        return [song, ...prev];
      });
      startTrack(song);
    },
    [startTrack, notify]
  );

  const pickAndPlayNext = useCallback(
    (fromEnded = false) => {
      const currentQueue = queueRef.current.length > 0 ? queueRef.current : songsRef.current;
      if (currentQueue.length === 0) return;
      const current = activeSongRef.current;
      const mode = repeatModeRef.current;

      if (fromEnded && mode === 'one' && current) {
        const media = mediaRef.current;
        if (media) {
          media.currentTime = 0;
          void media.play().catch(() => {});
        }
        return;
      }

      if (isShuffleRef.current && currentQueue.length > 1) {
        const candidates = currentQueue.filter((s) => s.id !== current?.id);
        const picked = candidates[Math.floor(Math.random() * candidates.length)];
        if (picked) startTrack(picked);
        return;
      }

      const idx = current ? currentQueue.findIndex((s) => s.id === current.id) : -1;
      if (idx >= 0 && idx < currentQueue.length - 1) {
        startTrack(currentQueue[idx + 1]);
      } else if (mode === 'all' || (!fromEnded && currentQueue.length > 0)) {
        startTrack(currentQueue[0]);
      } else {
        setIsPlaying(false);
        setCurrentTime(0);
      }
    },
    [startTrack]
  );

  const pickAndPlayPrev = useCallback(() => {
    const media = mediaRef.current;
    if (media && media.currentTime > 3) {
      media.currentTime = 0;
      setCurrentTime(0);
      return;
    }
    const currentQueue = queueRef.current.length > 0 ? queueRef.current : songsRef.current;
    if (currentQueue.length === 0) return;
    const current = activeSongRef.current;
    const idx = current ? currentQueue.findIndex((s) => s.id === current.id) : -1;
    if (idx > 0) {
      startTrack(currentQueue[idx - 1]);
    } else if (repeatModeRef.current === 'all' && currentQueue.length > 1) {
      startTrack(currentQueue[currentQueue.length - 1]);
    }
  }, [startTrack]);

  // Attach unified HTML5 media listeners once (with empty-src error guard)
  useEffect(() => {
    const media = mediaRef.current;
    if (!media) return;

    const handleTimeUpdate = () => setCurrentTime(media.currentTime || 0);
    const handleDurationChange = () => {
      const d = media.duration;
      if (!Number.isFinite(d) || d <= 0) return;
      setDuration(d);

      const current = activeSongRef.current;
      if (current && !current.duration && !savedDurationIdsRef.current.has(current.id)) {
        savedDurationIdsRef.current.add(current.id);
        const rounded = Math.round(d);
        setSongs((prev) =>
          prev.map((s) => (s.id === current.id ? { ...s, duration: rounded } : s))
        );
        setQueue((prev) =>
          prev.map((s) => (s.id === current.id ? { ...s, duration: rounded } : s))
        );
        void fetch(`/api/songs/${encodeURIComponent(current.id)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ duration: rounded }),
        }).catch(() => {
          // Optional metadata caching
        });
      }
    };
    const handlePlay = () => setIsPlaying(true);
    const handlePause = () => setIsPlaying(false);
    const handleEnded = () => pickAndPlayNext(true);
    const handleError = () => {
      // Ignore spurious error events emitted after clearing src on close/delete
      if (!media.getAttribute('src') || !activeSongRef.current) return;
      setIsPlaying(false);
      notify('تعذر تشغيل هذا الملف داخل المتصفح. جرّب تنزيله أو استخدام صيغة MP3 / MP4 مدعومة', 'error');
    };

    media.addEventListener('timeupdate', handleTimeUpdate);
    media.addEventListener('loadedmetadata', handleDurationChange);
    media.addEventListener('durationchange', handleDurationChange);
    media.addEventListener('play', handlePlay);
    media.addEventListener('pause', handlePause);
    media.addEventListener('ended', handleEnded);
    media.addEventListener('error', handleError);

    return () => {
      media.removeEventListener('timeupdate', handleTimeUpdate);
      media.removeEventListener('loadedmetadata', handleDurationChange);
      media.removeEventListener('durationchange', handleDurationChange);
      media.removeEventListener('play', handlePlay);
      media.removeEventListener('pause', handlePause);
      media.removeEventListener('ended', handleEnded);
      media.removeEventListener('error', handleError);
    };
  }, [pickAndPlayNext, notify]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsVideoExpanded(false);
        return;
      }
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return;
      }
      if (!activeSongRef.current) return;

      if (e.code === 'Space') {
        e.preventDefault();
        const media = mediaRef.current;
        if (media) {
          if (media.paused) void media.play().catch(() => {});
          else media.pause();
        }
      } else if (e.key === 'm' || e.key === 'M') {
        setIsMuted((prev) => !prev);
      } else if (e.key === 'n' || e.key === 'N') {
        pickAndPlayNext(false);
      } else if (e.key === 'p' || e.key === 'P') {
        pickAndPlayPrev();
      } else if (e.key === 'ArrowRight') {
        const media = mediaRef.current;
        if (media && Number.isFinite(media.duration)) {
          const next = Math.min(media.duration, media.currentTime + 5);
          media.currentTime = next;
          setCurrentTime(next);
        }
      } else if (e.key === 'ArrowLeft') {
        const media = mediaRef.current;
        if (media) {
          const next = Math.max(0, media.currentTime - 5);
          media.currentTime = next;
          setCurrentTime(next);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pickAndPlayNext, pickAndPlayPrev]);

  // OS MediaSession integration
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    if (!activeSong) {
      navigator.mediaSession.metadata = null;
      return;
    }
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: activeSong.title,
        artist: activeSong.source === 'url' ? 'رابط خارجي' : 'مكتبة موجة صوت',
        album: 'موجة صوت — ESP32',
      });
      navigator.mediaSession.setActionHandler('play', () => {
        void mediaRef.current?.play().catch(() => {});
      });
      navigator.mediaSession.setActionHandler('pause', () => {
        mediaRef.current?.pause();
      });
      navigator.mediaSession.setActionHandler('nexttrack', () => pickAndPlayNext(false));
      navigator.mediaSession.setActionHandler('previoustrack', () => pickAndPlayPrev());
    } catch {
      // Ignore unsupported browser implementations
    }
  }, [activeSong, pickAndPlayNext, pickAndPlayPrev]);

  const handlePlayAll = useCallback(
    (list?: SongFull[]) => {
      const target = list && list.length > 0 ? list : songs;
      if (target.length === 0) return;
      setIsShuffle(false);
      setQueue(target);
      startTrack(target[0]);
    },
    [songs, startTrack]
  );

  const handleShuffleAll = useCallback(
    (list?: SongFull[]) => {
      const target = list && list.length > 0 ? list : songs;
      if (target.length === 0) return;
      const shuffled = [...target];
      for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
      }
      setIsShuffle(true);
      setQueue(shuffled);
      startTrack(shuffled[0]);
    },
    [songs, startTrack]
  );

  const handleAddToQueue = useCallback(
    (song: SongFull) => {
      setQueue((prev) => {
        if (prev.some((s) => s.id === song.id)) {
          notify(`"${song.title}" موجود بالفعل في قائمة التشغيل`);
          return prev;
        }
        notify(`تمت إضافة "${song.title}" لقائمة التشغيل`);
        return [...prev, song];
      });
    },
    [notify]
  );

  const handleMoveQueueItem = useCallback((index: number, direction: 'up' | 'down') => {
    setQueue((prev) => {
      const targetIndex = direction === 'up' ? index - 1 : index + 1;
      if (targetIndex < 0 || targetIndex >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(targetIndex, 0, moved);
      return next;
    });
  }, []);

  const handleRemoveQueueItem = useCallback((songId: string) => {
    setQueue((prev) => prev.filter((item) => item.id !== songId));
  }, []);

  const handlePlayById = useCallback(
    (id: string, fallbackUrl?: string, fallbackTitle?: string, fallbackMediaType?: MediaType) => {
      if (fallbackMediaType === 'image' || fallbackMediaType === 'document') {
        return;
      }
      const match = songs.find((s) => s.id === id);
      if (match) {
        playSong(match);
        return;
      }
      if (fallbackUrl) {
        playSong({
          id,
          title: fallbackTitle || 'مقطع وسائط',
          originalName: '',
          url: fallbackUrl,
          size: 0,
          mimeType: fallbackMediaType === 'video' ? 'video/mp4' : 'audio/mpeg',
          mediaType: fallbackMediaType,
          uploadedAt: new Date().toISOString(),
        });
      }
    },
    [songs, playSong]
  );

  const handleSongsAdded = useCallback(
    (added: SongFull[]) => {
      setSongs((prev) => [...added, ...prev]);
      setQueue((prev) => [...added, ...prev]);
      setTotalSize((prev) => prev + added.reduce((sum, item) => sum + item.size, 0));
      if (isAppOwnerUser(firebaseUser) && firebaseUser) {
        void Promise.all(
          added.map((song) => syncPublicSongToFirestore(firebaseUser, song).catch(() => {}))
        ).then(() => {
          void loadCloudCounts();
        });
      }
    },
    [firebaseUser, loadCloudCounts]
  );

  const handleToggleFavorite = useCallback(
    async (song: SongFull) => {
      const nextFav = !song.favorite;
      const applyLocal = (val: boolean) => {
        setSongs((prev) => prev.map((s) => (s.id === song.id ? { ...s, favorite: val } : s)));
        setQueue((prev) => prev.map((s) => (s.id === song.id ? { ...s, favorite: val } : s)));
        setActiveSong((prev) => (prev && prev.id === song.id ? { ...prev, favorite: val } : prev));
      };
      applyLocal(nextFav);

      try {
        const res = await fetch(`/api/songs/${encodeURIComponent(song.id)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ favorite: nextFav }),
        });
        if (!res.ok) throw new Error('failed');
        notify(nextFav ? `أُضيف "${song.title}" إلى المفضلة` : `أُزيل "${song.title}" من المفضلة`);
      } catch {
        applyLocal(!nextFav);
        notify('تعذر حفظ حالة المفضلة', 'error');
      }
    },
    [notify]
  );

  const handleClosePlayer = useCallback(() => {
    setActiveSong(null);
    setIsVideoExpanded(false);
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    const media = mediaRef.current;
    if (media) {
      media.pause();
      media.removeAttribute('src');
      media.load();
    }
  }, []);

  const handleDelete = useCallback(
    async (id: string) => {
      try {
        const res = await fetch(`/api/songs/${encodeURIComponent(id)}`, { method: 'DELETE' });
        if (!res.ok) {
          const body = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(body.error || 'تعذر حذف الملف');
        }
        setSongs((prev) => {
          const target = prev.find((s) => s.id === id);
          if (target) setTotalSize((sz) => Math.max(0, sz - target.size));
          return prev.filter((s) => s.id !== id);
        });
        setQueue((prev) => prev.filter((s) => s.id !== id));
        if (activeSongRef.current?.id === id) {
          handleClosePlayer();
        }
        notify('تم حذف الملف من المكتبة ومن الخادم');
      } catch (err) {
        notify(err instanceof Error ? err.message : 'تعذر حذف الملف', 'error');
      }
    },
    [handleClosePlayer, notify]
  );

  const handleRename = useCallback(
    async (id: string, newTitle: string, notes?: string) => {
      try {
        const bodyPayload: { title: string; notes?: string } = { title: newTitle };
        if (typeof notes === 'string') {
          bodyPayload.notes = notes;
        }
        const res = await fetch(`/api/songs/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(bodyPayload),
        });
        if (!res.ok) {
          const body = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(body.error || 'تعذر حفظ التعديلات');
        }
        const updated = (await res.json()) as SongFull;
        setSongs((prev) => prev.map((song) => (song.id === id ? updated : song)));
        setQueue((prev) => prev.map((song) => (song.id === id ? updated : song)));
        setActiveSong((prev) => (prev && prev.id === id ? updated : prev));
        notify('تم تحديث بيانات الملف بنجاح');
      } catch (err) {
        notify(err instanceof Error ? err.message : 'تعذر حفظ التعديلات', 'error');
      }
    },
    [notify]
  );

  const handleReorder = useCallback(
    async (orderedIds: string[]) => {
      const prevSongs = songsRef.current;
      const byId = new Map(prevSongs.map((s) => [s.id, s]));
      const optimistic: SongFull[] = [];
      const seen = new Set<string>();
      for (const id of orderedIds) {
        const item = byId.get(id);
        if (item && !seen.has(id)) {
          seen.add(id);
          optimistic.push({ ...item, order: optimistic.length });
        }
      }
      for (const item of prevSongs) {
        if (!seen.has(item.id)) {
          optimistic.push({ ...item, order: optimistic.length });
        }
      }
      setSongs(optimistic);
      setQueue((prev) => {
        if (prev.length === 0) return prev;
        const qSet = new Set(prev.map((q) => q.id));
        const reorderedQ = optimistic.filter((s) => qSet.has(s.id));
        return reorderedQ.length > 0 ? reorderedQ : prev;
      });

      try {
        const res = await fetch('/api/songs/reorder', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderedIds }),
        });
        const body = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          songs?: SongFull[];
          error?: string;
        };
        if (!res.ok || !Array.isArray(body.songs)) {
          throw new Error(body.error || 'تعذر حفظ الترتيب الجديد');
        }
        setSongs(body.songs);
        notify('تم حفظ الترتيب الجديد للمكتبة وESP32');
      } catch (err) {
        setSongs(prevSongs);
        notify(err instanceof Error ? err.message : 'تعذر حفظ الترتيب الجديد', 'error');
      }
    },
    [notify]
  );

  const handleBulkAction = useCallback(
    async (action: 'delete' | 'favorite' | 'unfavorite', ids: string[]) => {
      if (ids.length === 0) return;
      try {
        const res = await fetch('/api/songs/bulk', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action, ids }),
        });
        const body = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          affected?: number;
          ids?: string[];
          error?: string;
        };
        if (!res.ok) {
          throw new Error(body.error || 'تعذر تنفيذ الإجراء الجماعي');
        }
        const idSet = new Set(body.ids || ids);

        if (action === 'delete') {
          setSongs((prev) => {
            const kept = prev.filter((s) => !idSet.has(s.id));
            setTotalSize(kept.reduce((sum, s) => sum + (s.size || 0), 0));
            return kept;
          });
          setQueue((prev) => prev.filter((s) => !idSet.has(s.id)));
          if (activeSongRef.current && idSet.has(activeSongRef.current.id)) {
            handleClosePlayer();
          }
          notify(`تم حذف ${idSet.size} عنصر من المكتبة والخادم`);
        } else {
          const favValue = action === 'favorite';
          setSongs((prev) =>
            prev.map((s) => (idSet.has(s.id) ? { ...s, favorite: favValue } : s))
          );
          setQueue((prev) =>
            prev.map((s) => (idSet.has(s.id) ? { ...s, favorite: favValue } : s))
          );
          setActiveSong((prev) =>
            prev && idSet.has(prev.id) ? { ...prev, favorite: favValue } : prev
          );
          notify(
            favValue
              ? `تمت إضافة ${idSet.size} عنصر إلى المفضلة`
              : `تمت إزالة ${idSet.size} عنصر من المفضلة`
          );
        }
      } catch (err) {
        notify(err instanceof Error ? err.message : 'تعذر تنفيذ الإجراء الجماعي', 'error');
      }
    },
    [handleClosePlayer, notify]
  );

  const handleSeek = (time: number) => {
    if (mediaRef.current && Number.isFinite(time)) {
      mediaRef.current.currentTime = time;
      setCurrentTime(time);
    }
  };

  const handleVolumeChange = (val: number) => {
    const clamped = Math.max(0, Math.min(1, val));
    setVolume(clamped);
    if (clamped > 0 && isMuted) setIsMuted(false);
  };

  const handleCycleRepeat = () => {
    setRepeatMode((prev) => (prev === 'off' ? 'all' : prev === 'all' ? 'one' : 'off'));
  };

  const handleCycleSpeed = () => {
    setPlaybackRate((prev) => {
      const idx = SPEED_CYCLE.indexOf(prev);
      return SPEED_CYCLE[(idx + 1) % SPEED_CYCLE.length];
    });
  };

  const handleRequestFullscreen = () => {
    const media = mediaRef.current;
    if (!media) return;
    try {
      if (document.fullscreenElement) {
        void document.exitFullscreen();
      } else if (media.requestFullscreen) {
        void media.requestFullscreen();
      }
    } catch {
      notify('وضع ملء الشاشة غير متاح حالياً', 'error');
    }
  };

  const stats = useMemo(() => {
    let audioCount = 0;
    let videoCount = 0;
    for (const s of songs) {
      if (isVideoSong(s)) videoCount += 1;
      else audioCount += 1;
    }
    return { total: songs.length, audioCount, videoCount };
  }, [songs]);

  const activeIsVideo = activeSong ? isVideoSong(activeSong) : false;
  const activeQueueIndex = activeSong ? queue.findIndex((s) => s.id === activeSong.id) : -1;
  const hasPrev =
    activeSong !== null &&
    (activeQueueIndex > 0 || currentTime > 3 || (repeatMode === 'all' && queue.length > 1));
  const hasNext =
    activeSong !== null &&
    queue.length > 0 &&
    (activeQueueIndex < queue.length - 1 || isShuffle || repeatMode === 'all');

  const handleExitStandaloneAiView = useCallback(() => {
    setIsStandaloneAiView(false);
    setActiveTab('overview');
    if (typeof window !== 'undefined' && window.location.search) {
      const next = new URL(window.location.href);
      next.searchParams.delete('code');
      window.history.replaceState({}, '', `${next.pathname}${next.search}${next.hash}`);
    }
  }, []);

  const handleOpenAiViewerWithCode = useCallback((code: string) => {
    setSharedCode(code);
    setIsStandaloneAiView(false);
    setActiveTab('ai-code');
  }, []);

  const baseUrl =
    networkInfo?.baseUrl || (typeof window !== 'undefined' ? window.location.origin : '');

  const showBottomBar = Boolean(activeSong) && activeTab !== 'overview';
  const viewFallback = (
    <div className="flex items-center justify-center gap-2 rounded-xl border border-[#1E2633] bg-[#10151E] py-16 text-sm text-[#94A3B8]">
      <Loader2 className="h-4 w-4 animate-spin text-[#2DD4BF]" aria-hidden="true" />
      <span>جارٍ التحميل...</span>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#080B10] text-[#E6EDF3]">
      {/* Permanently mounted hidden file input so clicking Upload works synchronously from any tab */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept={ACCEPT_MEDIA_ATTRIBUTE}
        onChange={handleGlobalFileChange}
        className="sr-only"
        aria-label="اختيار ملفات صوتية أو فيديو للرفع"
      />

      {/* Unified permanently mounted media player (hidden for audio, docked/expanded theater for video) */}
      {activeIsVideo && isVideoExpanded && (
        <div
          className="fixed inset-0 z-40 bg-black/75 backdrop-blur-sm"
          onClick={() => setIsVideoExpanded(false)}
          aria-hidden="true"
        />
      )}

      <div
        className={
          activeIsVideo
            ? isVideoExpanded
              ? 'fixed inset-x-4 top-1/2 z-50 mx-auto max-w-4xl -translate-y-1/2 overflow-hidden rounded-2xl border border-[#2B3748] bg-[#0B0F16] shadow-2xl'
              : `fixed left-4 z-40 w-[290px] overflow-hidden rounded-xl border border-[#2B3748] bg-[#0B0F16] shadow-2xl sm:w-[330px] ${
                  showBottomBar ? 'bottom-20 sm:bottom-22' : 'bottom-5'
                }`
            : 'hidden'
        }
      >
        {activeIsVideo && activeSong && (
          <div className="flex items-center justify-between gap-2 border-b border-[#1E2633] bg-[#0E131B] px-3 py-2">
            <span className="truncate text-xs font-semibold text-[#F1F5F9]">
              {activeSong.title}
            </span>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={handleRequestFullscreen}
                aria-label="ملء الشاشة"
                title="ملء الشاشة"
                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[#94A3B8] transition-colors hover:bg-[#1F2937] hover:text-[#F1F5F9] cursor-pointer"
              >
                <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => setIsVideoExpanded((prev) => !prev)}
                aria-label={isVideoExpanded ? 'تصغير الفيديو' : 'تكبير الفيديو'}
                title={isVideoExpanded ? 'تصغير للزاوية' : 'تكبير الشاشة'}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[#94A3B8] transition-colors hover:bg-[#1F2937] hover:text-[#2DD4BF] cursor-pointer"
              >
                {isVideoExpanded ? (
                  <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </button>
              <button
                type="button"
                onClick={handleClosePlayer}
                aria-label="إغلاق الفيديو"
                title="إغلاق"
                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[#94A3B8] transition-colors hover:bg-[#7F1D1D]/40 hover:text-[#FCA5A5] cursor-pointer"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}

        <video
          ref={mediaRef}
          playsInline
          controls={activeIsVideo}
          preload="metadata"
          className={
            activeIsVideo
              ? isVideoExpanded
                ? 'block max-h-[70vh] w-full bg-black object-contain'
                : 'block aspect-video w-full bg-black object-contain'
              : 'hidden'
          }
        />
      </div>

      {isStandaloneAiView ? (
        <div className="min-h-screen bg-[#080B10]">
          <header className="sticky top-0 z-30 border-b border-[#1E2633] bg-[#080B10]/90 backdrop-blur-md">
            <div className="mx-auto flex h-16 max-w-[1100px] items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
              <span className="font-display text-lg font-bold tracking-tight text-[#F8FAFC] whitespace-nowrap">
                موجة صوت
              </span>
              <button
                type="button"
                onClick={handleExitStandaloneAiView}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#273244] bg-[#0E131B] px-3.5 text-xs font-medium text-[#E2E8F0] transition-colors hover:border-[#2DD4BF]/60 hover:text-[#2DD4BF] whitespace-nowrap cursor-pointer"
              >
                فتح لوحة التحكم
              </button>
            </div>
          </header>
          <main
            className={`mx-auto w-full max-w-[1100px] px-4 pt-6 sm:px-6 lg:px-8 lg:pt-8 ${
              showBottomBar ? 'pb-28' : 'pb-14'
            }`}
          >
            <Suspense fallback={viewFallback}>
              <AiCodeViewer
                baseUrl={baseUrl}
                initialCode={sharedCode}
                standalone
                onExitStandalone={handleExitStandaloneAiView}
                onPlayById={handlePlayById}
                onNotify={notify}
              />
            </Suspense>
          </main>
        </div>
      ) : (
      <div className="flex min-h-screen">
        {/* Desktop RTL Sidebar */}
        <aside className="hidden w-60 shrink-0 flex-col border-l border-[#1E2633] bg-[#0B0F16] lg:flex">
          <div className="flex h-16 items-center border-b border-[#1E2633] px-6">
            <button
              type="button"
              onClick={() => setActiveTab('overview')}
              className="font-display text-lg font-bold tracking-tight text-[#F8FAFC] whitespace-nowrap cursor-pointer"
            >
              موجة صوت
            </button>
          </div>

          <nav aria-label="أقسام المنصة" className="flex-1 space-y-1 p-3">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`flex min-h-[42px] w-full items-center gap-3 rounded-lg px-3.5 text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    isActive
                      ? 'bg-[#14B8A6]/15 text-[#2DD4BF]'
                      : 'text-[#94A3B8] hover:bg-[#141A24] hover:text-[#F1F5F9]'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="flex-1 text-right">{item.label}</span>
                  {item.id === 'library' && (
                    <span className="font-mono text-[11px] text-[#64748B] tabular-nums">
                      {stats.total}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="space-y-3 border-t border-[#1E2633] p-4 text-xs">
            <div className="space-y-1 text-[#64748B]">
              <div className="flex items-center justify-between">
                <span>صوتيات / فيديوهات</span>
                <span className="font-mono text-[#CBD5E1] tabular-nums">
                  {stats.audioCount} / {stats.videoCount}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span>المساحة المستخدمة</span>
                <span className="font-mono text-[#CBD5E1] tabular-nums">{formatBytes(totalSize)}</span>
              </div>
            </div>

            <div className="border-t border-[#1E2633] pt-3">
              <div className="space-y-2">
                <div className="flex items-center gap-2 text-[#E2E8F0]">
                  <Cloud
                    className={`h-3.5 w-3.5 shrink-0 ${
                      firebaseConnected !== false ? 'text-[#2DD4BF]' : 'text-[#94A3B8]'
                    }`}
                    aria-hidden="true"
                  />
                  <span className="truncate font-medium">
                    {firebaseConnected === false
                      ? 'Firebase غير متصل'
                      : isAppOwnerUser(firebaseUser)
                        ? 'وضع المالك (Firebase)'
                        : 'المكتبة العامة متصلة'}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={syncingCloud || loadingCloud}
                    onClick={() =>
                      void (isAppOwnerUser(firebaseUser) ? handleManualCloudSync() : handlePullFromCloud())
                    }
                    className="inline-flex min-h-[34px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#14B8A6]/15 px-2.5 text-[11px] font-medium text-[#2DD4BF] hover:bg-[#14B8A6]/25 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                  >
                    <RefreshCw
                      className={`h-3 w-3 ${syncingCloud || loadingCloud ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    <span>
                      {syncingCloud
                        ? 'نشر...'
                        : loadingCloud
                          ? 'تحديث...'
                          : isAppOwnerUser(firebaseUser)
                            ? 'نشر للجميع'
                            : 'تحديث القائمة'}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </aside>

        {/* Main Workspace Area */}
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 border-b border-[#1E2633] bg-[#080B10]/90 backdrop-blur-md">
            <div className="mx-auto flex h-16 max-w-[1360px] items-center justify-between gap-6 px-4 sm:px-6 lg:px-8">
              <div className="flex min-w-0 items-center gap-3">
                <button
                  type="button"
                  onClick={() => setActiveTab('overview')}
                  className="font-display text-lg font-bold tracking-tight text-[#F8FAFC] whitespace-nowrap shrink-0 lg:hidden cursor-pointer"
                >
                  موجة صوت
                </button>
                <span className="hidden text-sm font-semibold text-[#F1F5F9] whitespace-nowrap lg:block">
                  {NAV_ITEMS.find((i) => i.id === activeTab)?.label}
                </span>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setActiveTab('storage')}
                  aria-label="إعدادات قاعدة بيانات Firebase"
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#273244] bg-[#0E131B] px-3 text-xs font-medium text-[#2DD4BF] transition-colors hover:border-[#2DD4BF]/60 whitespace-nowrap shrink-0 lg:hidden cursor-pointer"
                >
                  <Cloud className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">السحابة</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('import')}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#273244] bg-[#0E131B] px-3.5 text-xs font-medium text-[#E2E8F0] transition-colors hover:border-[#2DD4BF]/60 hover:text-[#2DD4BF] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">تحميل من رابط</span>
                  <span className="sm:hidden">رابط</span>
                </button>
                <button
                  type="button"
                  onClick={triggerUploadPicker}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#2DD4BF] px-3.5 text-xs font-semibold text-[#042F2E] transition-colors hover:bg-[#5EEAD4] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>رفع ملفات</span>
                </button>
              </div>
            </div>

            <nav
              aria-label="التنقل على الهاتف"
              className="flex items-center gap-1 overflow-x-auto border-t border-[#1E2633] bg-[#0B0F16] px-3 py-2 lg:hidden"
            >
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      isActive
                        ? 'bg-[#14B8A6]/18 text-[#2DD4BF]'
                        : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </header>

          <main
            className={`mx-auto w-full max-w-[1360px] flex-1 space-y-6 px-4 pt-6 sm:px-6 lg:px-8 lg:pt-8 ${
              showBottomBar ? 'pb-28' : 'pb-14'
            }`}
          >
            {activeTab === 'overview' && (
              <>
                <section
                  aria-label="ملخص المكتبة"
                  className="grid grid-cols-2 divide-x divide-x-reverse divide-[#1E2633] rounded-xl border border-[#1E2633] bg-[#10151E] md:grid-cols-4"
                >
                  <div className="px-5 py-4">
                    <div className="text-xs text-[#94A3B8]">إجمالي الملفات</div>
                    <div className="mt-1 font-mono text-2xl font-semibold text-[#F8FAFC] tabular-nums">
                      {stats.total}
                    </div>
                  </div>
                  <div className="px-5 py-4">
                    <div className="text-xs text-[#94A3B8]">صوتيات</div>
                    <div className="mt-1 font-mono text-2xl font-semibold text-[#F8FAFC] tabular-nums">
                      {stats.audioCount}
                    </div>
                  </div>
                  <div className="border-t border-[#1E2633] px-5 py-4 md:border-t-0">
                    <div className="text-xs text-[#94A3B8]">فيديوهات</div>
                    <div className="mt-1 font-mono text-2xl font-semibold text-[#F8FAFC] tabular-nums">
                      {stats.videoCount}
                    </div>
                  </div>
                  <div className="border-t border-[#1E2633] px-5 py-4 md:border-t-0">
                    <div className="text-xs text-[#94A3B8]">المساحة المستخدمة</div>
                    <div className="mt-1 font-mono text-xl font-semibold text-[#F8FAFC] tabular-nums">
                      {formatBytes(totalSize)}
                    </div>
                  </div>
                </section>

                {apiKey && (
                  <UnifiedJsonCard
                    baseUrl={baseUrl}
                    apiKey={apiKey}
                    defaultExpanded={false}
                    compact
                    onNotify={notify}
                  />
                )}

                <MusicControlDeck
                  activeSong={activeSong}
                  songs={songs}
                  queue={queue}
                  isPlaying={isPlaying}
                  currentTime={currentTime}
                  duration={duration}
                  volume={volume}
                  isMuted={isMuted}
                  isShuffle={isShuffle}
                  repeatMode={repeatMode}
                  playbackRate={playbackRate}
                  hasPrev={hasPrev}
                  hasNext={hasNext}
                  onTogglePlay={() => {
                    if (activeSong) playSong(activeSong);
                  }}
                  onSeek={handleSeek}
                  onPrev={pickAndPlayPrev}
                  onNext={() => pickAndPlayNext(false)}
                  onVolumeChange={handleVolumeChange}
                  onToggleMute={() => setIsMuted((prev) => !prev)}
                  onToggleShuffle={() => setIsShuffle((prev) => !prev)}
                  onCycleRepeat={handleCycleRepeat}
                  onPlaybackRateChange={setPlaybackRate}
                  onToggleFavorite={(song) => void handleToggleFavorite(song)}
                  onPlaySong={playSong}
                  onPlayAll={() => handlePlayAll()}
                  onShuffleAll={() => handleShuffleAll()}
                  onMoveQueueItem={handleMoveQueueItem}
                  onRemoveQueueItem={handleRemoveQueueItem}
                  onClearQueue={() => setQueue([])}
                  onExpandVideo={() => setIsVideoExpanded(true)}
                  onGoImport={() => setActiveTab('import')}
                  onGoUpload={triggerUploadPicker}
                  onNotify={notify}
                />

                <UrlImporter
                  compact
                  onImported={(song) => handleSongsAdded([song])}
                  onPlaySong={playSong}
                  onNotify={notify}
                />

                <SongsLibrary
                  songs={songs}
                  totalSize={totalSize}
                  loading={loading}
                  error={error}
                  activeSongId={activeSong?.id ?? null}
                  isPlaying={isPlaying}
                  onPlayToggle={playSong}
                  onPlayAll={handlePlayAll}
                  onShuffleAll={handleShuffleAll}
                  onToggleFavorite={(song) => void handleToggleFavorite(song)}
                  onAddToQueue={handleAddToQueue}
                  onDelete={handleDelete}
                  onRename={handleRename}
                  onReorder={handleReorder}
                  onBulkAction={handleBulkAction}
                  onTriggerUpload={triggerUploadPicker}
                  onGoImport={() => setActiveTab('import')}
                  onRetry={() => void fetchSongs()}
                  onNotify={notify}
                />
              </>
            )}

            {activeTab === 'library' && (
              <SongsLibrary
                songs={songs}
                totalSize={totalSize}
                loading={loading}
                error={error}
                activeSongId={activeSong?.id ?? null}
                isPlaying={isPlaying}
                onPlayToggle={playSong}
                onPlayAll={handlePlayAll}
                onShuffleAll={handleShuffleAll}
                onToggleFavorite={(song) => void handleToggleFavorite(song)}
                onAddToQueue={handleAddToQueue}
                onDelete={handleDelete}
                onRename={handleRename}
                onReorder={handleReorder}
                onBulkAction={handleBulkAction}
                onTriggerUpload={triggerUploadPicker}
                onGoImport={() => setActiveTab('import')}
                onRetry={() => void fetchSongs()}
                onNotify={notify}
              />
            )}

            {activeTab === 'import' && (
              <UrlImporter
                onImported={(song) => handleSongsAdded([song])}
                onPlaySong={playSong}
                onNotify={notify}
              />
            )}

            {activeTab === 'upload' && (
              <Suspense fallback={viewFallback}>
                <UploadZone
                  pending={pendingUploads}
                  onOpenPicker={() => fileInputRef.current?.click()}
                  onFilesDropped={(files) => enqueueSelectedFiles(files)}
                  onUpdateTitle={(localId, newTitle) =>
                    setPendingUploads((prev) =>
                      prev.map((item) =>
                        item.localId === localId ? { ...item, title: newTitle } : item
                      )
                    )
                  }
                  onRemoveItem={(localId) =>
                    setPendingUploads((prev) => prev.filter((item) => item.localId !== localId))
                  }
                  onClearPending={() => setPendingUploads([])}
                  onUploadComplete={handleSongsAdded}
                  onNotify={notify}
                />
              </Suspense>
            )}

            {activeTab === 'storage' && (
              <Suspense fallback={viewFallback}>
                <CloudStoragePanel
                  localSongsCount={songs.length}
                  cloudSongsCount={cloudSongsCount}
                  cloudMemoryCount={cloudMemoryCount}
                  lastSyncAt={lastCloudSyncAt}
                  syncing={syncingCloud}
                  loadingCloud={loadingCloud}
                  onSyncNow={handleManualCloudSync}
                  onPullFromCloud={handlePullFromCloud}
                  onNotify={notify}
                />
              </Suspense>
            )}

            {activeTab === 'esp32' && (
              <Suspense fallback={viewFallback}>
                <div className="space-y-6">
                  <ApiEndpointsPanel
                    baseUrl={baseUrl}
                    networkInfo={networkInfo}
                    onOpenAiViewer={handleOpenAiViewerWithCode}
                    onApiKeyChange={setApiKey}
                    onNotify={notify}
                  />
                  <VoiceSearchTester
                    onPlayById={(id, url, title, mediaType) =>
                      handlePlayById(id, url, title, mediaType)
                    }
                    onNotify={notify}
                  />
                </div>
              </Suspense>
            )}

            {activeTab === 'ai-code' && (
              <Suspense fallback={viewFallback}>
                <AiCodeViewer
                  baseUrl={baseUrl}
                  initialCode={sharedCode}
                  onPlayById={handlePlayById}
                  onNotify={notify}
                />
              </Suspense>
            )}
          </main>
        </div>
      </div>
      )}

      {showBottomBar && activeSong && (
        <AudioPlayerBar
          song={activeSong}
          isPlaying={isPlaying}
          currentTime={currentTime}
          duration={duration}
          volume={volume}
          isMuted={isMuted}
          isShuffle={isShuffle}
          repeatMode={repeatMode}
          playbackRate={playbackRate}
          hasPrev={hasPrev}
          hasNext={hasNext}
          onTogglePlay={() => playSong(activeSong)}
          onSeek={handleSeek}
          onPrev={pickAndPlayPrev}
          onNext={() => pickAndPlayNext(false)}
          onVolumeChange={handleVolumeChange}
          onToggleMute={() => setIsMuted((prev) => !prev)}
          onToggleShuffle={() => setIsShuffle((prev) => !prev)}
          onCycleRepeat={handleCycleRepeat}
          onCycleSpeed={handleCycleSpeed}
          onToggleFavorite={(song) => void handleToggleFavorite(song)}
          onExpandVideo={() => setIsVideoExpanded(true)}
          onClose={handleClosePlayer}
        />
      )}

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed right-4 z-50 max-w-sm rounded-lg border px-4 py-3 text-xs font-medium shadow-lg ${
            showBottomBar ? 'bottom-20 sm:bottom-24' : 'bottom-5'
          } ${
            toast.tone === 'error'
              ? 'border-[#991B1B] bg-[#450A0A] text-[#FECACA]'
              : 'border-[#115E59] bg-[#0B2926] text-[#99F6E4]'
          }`}
        >
          {toast.message}
        </div>
      )}
    </div>
  );
}
