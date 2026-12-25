import { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  CheckSquare,
  Copy,
  Download,
  FileText,
  Film,
  GripVertical,
  Heart,
  HeartOff,
  Link2,
  ListPlus,
  Pause,
  Pencil,
  Play,
  Search,
  Shuffle,
  Square,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { SongFull } from '../types';
import {
  copyToClipboard,
  formatBytes,
  formatDuration,
  formatUploadDate,
  getDownloadUrl,
  getFormatLabel,
  getMediaCategory,
  getPlayableMediaSrc,
} from '../utils/audio';

type FilterKind = 'all' | 'audio' | 'video' | 'image' | 'document' | 'favorites' | 'url';
type SortKind = 'custom' | 'newest' | 'oldest' | 'title' | 'size';

interface SongsLibraryProps {
  songs: SongFull[];
  totalSize: number;
  loading: boolean;
  error: string | null;
  activeSongId: string | null;
  isPlaying: boolean;
  onPlayToggle: (song: SongFull) => void;
  onPlayAll: (list: SongFull[]) => void;
  onShuffleAll: (list: SongFull[]) => void;
  onToggleFavorite: (song: SongFull) => void;
  onAddToQueue: (song: SongFull) => void;
  onDelete: (id: string) => Promise<void>;
  onRename: (id: string, newTitle: string, notes?: string) => Promise<void>;
  onReorder: (orderedIds: string[]) => Promise<void>;
  onBulkAction: (action: 'delete' | 'favorite' | 'unfavorite', ids: string[]) => Promise<void>;
  onTriggerUpload: () => void;
  onGoImport: () => void;
  onRetry: () => void;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

export function SongsLibrary({
  songs,
  totalSize,
  loading,
  error,
  activeSongId,
  isPlaying,
  onPlayToggle,
  onPlayAll,
  onShuffleAll,
  onToggleFavorite,
  onAddToQueue,
  onDelete,
  onRename,
  onReorder,
  onBulkAction,
  onTriggerUpload,
  onGoImport,
  onRetry,
  onNotify,
}: SongsLibraryProps) {
  const [filterText, setFilterText] = useState('');
  const [filterKind, setFilterKind] = useState<FilterKind>('all');
  const [sortKind, setSortKind] = useState<SortKind>('custom');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [editingNotes, setEditingNotes] = useState('');
  const [savingId, setSavingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Drag & drop reorder state
  const [dragId, setDragId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const [reordering, setReordering] = useState(false);

  // Bulk selection state
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);

  const counts = useMemo(() => {
    let audio = 0;
    let video = 0;
    let image = 0;
    let document = 0;
    let favorites = 0;
    let url = 0;
    for (const s of songs) {
      const cat = getMediaCategory(s);
      if (cat === 'video') video += 1;
      else if (cat === 'image') image += 1;
      else if (cat === 'document') document += 1;
      else audio += 1;
      if (s.favorite) favorites += 1;
      if (s.source === 'url') url += 1;
    }
    return { all: songs.length, audio, video, image, document, favorites, url };
  }, [songs]);

  const filteredSongs = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    const list = songs.filter((song) => {
      const cat = getMediaCategory(song);
      if (filterKind === 'audio' && cat !== 'audio') return false;
      if (filterKind === 'video' && cat !== 'video') return false;
      if (filterKind === 'image' && cat !== 'image') return false;
      if (filterKind === 'document' && cat !== 'document') return false;
      if (filterKind === 'favorites' && !song.favorite) return false;
      if (filterKind === 'url' && song.source !== 'url') return false;
      if (!q) return true;
      return (
        song.title.toLowerCase().includes(q) ||
        song.originalName.toLowerCase().includes(q) ||
        song.id.toLowerCase().includes(q) ||
        (song.notes ? song.notes.toLowerCase().includes(q) : false)
      );
    });

    const sorted = [...list];
    if (sortKind === 'oldest') {
      sorted.sort((a, b) => a.uploadedAt.localeCompare(b.uploadedAt));
    } else if (sortKind === 'title') {
      sorted.sort((a, b) => a.title.localeCompare(b.title, 'ar'));
    } else if (sortKind === 'size') {
      sorted.sort((a, b) => b.size - a.size);
    } else if (sortKind === 'newest') {
      sorted.sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));
    }
    // 'custom' preserves exact server array order (matching songs.json, ESP32, and AI API)
    return sorted;
  }, [songs, filterText, filterKind, sortKind]);

  const activeSelectedIds = useMemo(() => {
    const existing = new Set(songs.map((s) => s.id));
    return Array.from(selectedIds).filter((id) => existing.has(id));
  }, [selectedIds, songs]);

  const allVisibleSelected =
    filteredSongs.length > 0 && filteredSongs.every((s) => selectedIds.has(s.id));

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    setConfirmBulkDelete(false);
  };

  const toggleSelectAllVisible = () => {
    if (allVisibleSelected) {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const s of filteredSongs) next.delete(s.id);
        return next;
      });
    } else {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const s of filteredSongs) next.add(s.id);
        return next;
      });
    }
    setConfirmBulkDelete(false);
  };

  const clearSelection = () => {
    setSelectedIds(new Set());
    setConfirmBulkDelete(false);
  };

  const persistVisibleOrder = async (nextVisible: SongFull[]) => {
    const visibleIds = nextVisible.map((s) => s.id);
    const visibleSet = new Set(visibleIds);
    const restIds = songs.filter((s) => !visibleSet.has(s.id)).map((s) => s.id);
    const fullOrder = [...visibleIds, ...restIds];
    setSortKind('custom');
    setReordering(true);
    try {
      await onReorder(fullOrder);
    } finally {
      setReordering(false);
    }
  };

  const handleMove = async (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= filteredSongs.length || reordering) return;
    const next = [...filteredSongs];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    await persistVisibleOrder(next);
  };

  const handleDropOnRow = async (targetId: string) => {
    if (!dragId || dragId === targetId || reordering) {
      setDragId(null);
      setDragOverId(null);
      return;
    }
    const fromIdx = filteredSongs.findIndex((s) => s.id === dragId);
    const toIdx = filteredSongs.findIndex((s) => s.id === targetId);
    setDragId(null);
    setDragOverId(null);
    if (fromIdx === -1 || toIdx === -1) return;

    const next = [...filteredSongs];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    await persistVisibleOrder(next);
  };

  const handleCopyUrl = async (song: SongFull) => {
    const ok = await copyToClipboard(song.url);
    if (ok) {
      setCopiedId(song.id);
      onNotify(`تم نسخ رابط "${song.title}"`);
      window.setTimeout(() => {
        setCopiedId((cur) => (cur === song.id ? null : cur));
      }, 1800);
    } else {
      onNotify('تعذر نسخ الرابط', 'error');
    }
  };

  const handleBulkCopyUrls = async () => {
    const selectedSet = new Set(activeSelectedIds);
    const urls = filteredSongs
      .filter((s) => selectedSet.has(s.id))
      .map((s) => s.url)
      .join('\n');
    if (!urls) return;
    const ok = await copyToClipboard(urls);
    if (ok) {
      onNotify(`تم نسخ ${activeSelectedIds.length} رابط`);
    } else {
      onNotify('تعذر نسخ الروابط', 'error');
    }
  };

  const handleBulkPlay = () => {
    const selectedSet = new Set(activeSelectedIds);
    const playable = filteredSongs.filter((s) => {
      if (!selectedSet.has(s.id)) return false;
      const cat = getMediaCategory(s);
      return cat === 'audio' || cat === 'video';
    });
    if (playable.length === 0) {
      onNotify('لا توجد ملفات صوت أو فيديو ضمن التحديد', 'error');
      return;
    }
    onPlayAll(playable);
  };

  const handleBulkQueue = () => {
    const selectedSet = new Set(activeSelectedIds);
    let added = 0;
    for (const s of filteredSongs) {
      if (!selectedSet.has(s.id)) continue;
      const cat = getMediaCategory(s);
      if (cat === 'audio' || cat === 'video') {
        onAddToQueue(s);
        added += 1;
      }
    }
    if (added === 0) {
      onNotify('لا توجد ملفات صوت أو فيديو لإضافتها لقائمة التشغيل', 'error');
    }
  };

  const runBulk = async (action: 'delete' | 'favorite' | 'unfavorite') => {
    if (activeSelectedIds.length === 0 || bulkBusy) return;
    setBulkBusy(true);
    try {
      await onBulkAction(action, activeSelectedIds);
      if (action === 'delete') {
        clearSelection();
      }
      setConfirmBulkDelete(false);
    } finally {
      setBulkBusy(false);
    }
  };

  const beginEdit = (song: SongFull) => {
    setEditingId(song.id);
    setEditingTitle(song.title);
    setEditingNotes(song.notes || '');
    setConfirmDeleteId(null);
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditingTitle('');
    setEditingNotes('');
  };

  const commitEdit = async (id: string) => {
    const trimmed = editingTitle.trim();
    if (!trimmed) {
      onNotify('يرجى إدخال اسم غير فارغ', 'error');
      return;
    }
    setSavingId(id);
    try {
      await onRename(id, trimmed, editingNotes.trim());
      setEditingId(null);
      setEditingTitle('');
      setEditingNotes('');
    } finally {
      setSavingId(null);
    }
  };

  const commitDelete = async (id: string) => {
    setDeletingId(id);
    try {
      await onDelete(id);
      setConfirmDeleteId(null);
      setSelectedIds((prev) => {
        if (!prev.has(id)) return prev;
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    } finally {
      setDeletingId(null);
    }
  };

  const filterButtons: { id: FilterKind; label: string; count: number }[] = [
    { id: 'all', label: 'الكل', count: counts.all },
    { id: 'audio', label: 'صوتيات', count: counts.audio },
    { id: 'video', label: 'فيديوهات', count: counts.video },
    { id: 'image', label: 'صور', count: counts.image },
    { id: 'document', label: 'ملفات', count: counts.document },
    { id: 'favorites', label: 'المفضلة', count: counts.favorites },
    { id: 'url', label: 'من رابط', count: counts.url },
  ];

  const canReorder = filteredSongs.length > 1 && !reordering;

  return (
    <section
      id="library"
      aria-labelledby="library-heading"
      className="rounded-xl border border-[#1E2633] bg-[#10151E]"
    >
      <div className="flex flex-col gap-4 border-b border-[#1E2633] px-5 py-4 lg:flex-row lg:items-center lg:justify-between sm:px-6">
        <div>
          <h2 id="library-heading" className="text-base font-semibold text-[#F1F5F9]">
            مكتبة الصوتيات والوسائط والملفات
          </h2>
          <p className="mt-1 text-xs text-[#94A3B8] tabular-nums">
            {counts.audio} صوت · {counts.video} فيديو · {counts.image} صورة · {counts.document} ملف · المساحة {formatBytes(totalSize)}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {filteredSongs.length > 0 && (
            <>
              <button
                type="button"
                onClick={toggleSelectAllVisible}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#273244] bg-[#0A0E14] px-3.5 text-xs font-medium text-[#E2E8F0] transition-colors hover:border-[#2DD4BF]/60 hover:text-[#2DD4BF] whitespace-nowrap cursor-pointer"
              >
                {allVisibleSelected ? (
                  <CheckSquare className="h-3.5 w-3.5 text-[#2DD4BF]" aria-hidden="true" />
                ) : (
                  <Square className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{allVisibleSelected ? 'إلغاء التحديد' : 'تحديد الكل'}</span>
              </button>
              <button
                type="button"
                onClick={() => onPlayAll(filteredSongs)}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#2DD4BF] px-4 text-xs font-semibold text-[#042F2E] transition-colors hover:bg-[#5EEAD4] whitespace-nowrap cursor-pointer"
              >
                <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                <span>تشغيل الكل</span>
              </button>
              <button
                type="button"
                onClick={() => onShuffleAll(filteredSongs)}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-[#273244] bg-[#0A0E14] px-4 text-xs font-medium text-[#E2E8F0] transition-colors hover:border-[#2DD4BF]/60 hover:text-[#2DD4BF] whitespace-nowrap cursor-pointer"
              >
                <Shuffle className="h-3.5 w-3.5" aria-hidden="true" />
                <span>عشوائي</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Bulk Control Bar (visible when 1+ items are selected) */}
      {activeSelectedIds.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#14B8A6]/30 bg-[#0B2223]/60 px-5 py-3 sm:px-6">
          <div className="text-xs font-semibold text-[#5EEAD4] tabular-nums">
            تم تحديد {activeSelectedIds.length} عنصر
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {confirmBulkDelete ? (
              <>
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => void runBulk('delete')}
                  className="inline-flex min-h-[34px] items-center rounded-md bg-[#DC2626] px-3 text-xs font-semibold text-white hover:bg-[#EF4444] disabled:opacity-60 whitespace-nowrap cursor-pointer"
                >
                  {bulkBusy ? 'جارٍ الحذف...' : `تأكيد حذف (${activeSelectedIds.length})`}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmBulkDelete(false)}
                  className="inline-flex min-h-[34px] items-center rounded-md border border-[#273244] bg-[#0A0E14] px-3 text-xs text-[#CBD5E1] hover:text-white whitespace-nowrap cursor-pointer"
                >
                  إلغاء
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={handleBulkPlay}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md bg-[#2DD4BF] px-3 text-xs font-semibold text-[#042F2E] hover:bg-[#5EEAD4] whitespace-nowrap cursor-pointer"
                >
                  <Play className="h-3 w-3 fill-current" aria-hidden="true" />
                  <span>تشغيل</span>
                </button>
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={handleBulkQueue}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md border border-[#273244] bg-[#0A0E14] px-3 text-xs font-medium text-[#E2E8F0] hover:border-[#2DD4BF]/60 hover:text-[#2DD4BF] whitespace-nowrap cursor-pointer"
                >
                  <ListPlus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>لقائمة التشغيل</span>
                </button>
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => void runBulk('favorite')}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md border border-[#273244] bg-[#0A0E14] px-3 text-xs font-medium text-[#E2E8F0] hover:border-[#FB7185]/60 hover:text-[#FB7185] whitespace-nowrap cursor-pointer"
                >
                  <Heart className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>مفضلة</span>
                </button>
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => void runBulk('unfavorite')}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md border border-[#273244] bg-[#0A0E14] px-3 text-xs font-medium text-[#E2E8F0] hover:border-[#94A3B8] whitespace-nowrap cursor-pointer"
                >
                  <HeartOff className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>إلغاء المفضلة</span>
                </button>
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => void handleBulkCopyUrls()}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md border border-[#273244] bg-[#0A0E14] px-3 text-xs font-medium text-[#E2E8F0] hover:border-[#2DD4BF]/60 hover:text-[#2DD4BF] whitespace-nowrap cursor-pointer"
                >
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>نسخ الروابط</span>
                </button>
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => setConfirmBulkDelete(true)}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md border border-[#7F1D1D] bg-[#2C0B0E]/60 px-3 text-xs font-medium text-[#FCA5A5] hover:bg-[#7F1D1D]/50 whitespace-nowrap cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>حذف المحدد</span>
                </button>
                <button
                  type="button"
                  onClick={clearSelection}
                  className="inline-flex h-[34px] w-[34px] items-center justify-center rounded-md text-[#94A3B8] hover:text-white cursor-pointer"
                  aria-label="إلغاء التحديد"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </>
            )}
          </div>
        </div>
      )}

      <div className="flex flex-col gap-3 border-b border-[#1E2633] bg-[#0C1017] px-5 py-3 lg:flex-row lg:items-center lg:justify-between sm:px-6">
        <div
          role="tablist"
          aria-label="تصفية المكتبة"
          className="flex items-center gap-1 overflow-x-auto rounded-lg bg-[#141A24] p-1"
        >
          {filterButtons.map((btn) => {
            const active = filterKind === btn.id;
            return (
              <button
                key={btn.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setFilterKind(btn.id)}
                className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-[#222C3C] text-[#F8FAFC]'
                    : 'text-[#94A3B8] hover:text-[#E2E8F0]'
                }`}
              >
                <span>{btn.label}</span>
                <span className="font-mono text-[11px] text-[#64748B] tabular-nums">
                  {btn.count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative flex-1 sm:w-64">
            <Search
              className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]"
              aria-hidden="true"
            />
            <label htmlFor="library-filter" className="sr-only">
              البحث في القائمة
            </label>
            <input
              id="library-filter"
              type="text"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder="ابحث بالاسم أو الملاحظة أو المعرّف..."
              className="min-h-[38px] w-full rounded-lg border border-[#273244] bg-[#0A0E14] pr-9 pl-3 text-xs text-[#F1F5F9] placeholder:text-[#64748B] transition-colors focus:border-[#2DD4BF]"
            />
          </div>

          <label htmlFor="library-sort" className="sr-only">
            ترتيب القائمة
          </label>
          <select
            id="library-sort"
            value={sortKind}
            onChange={(e) => setSortKind(e.target.value as SortKind)}
            className="min-h-[38px] rounded-lg border border-[#273244] bg-[#0A0E14] px-3 text-xs text-[#E2E8F0] focus:border-[#2DD4BF] cursor-pointer"
          >
            <option value="custom">الترتيب المخصص (سحب/أسهم)</option>
            <option value="newest">الأحدث إضافة</option>
            <option value="oldest">الأقدم إضافة</option>
            <option value="title">الترتيب الأبجدي</option>
            <option value="size">الأكبر حجماً</option>
          </select>
        </div>
      </div>

      {loading ? (
        <div className="divide-y divide-[#1E2633]" aria-label="جارٍ تحميل المكتبة">
          {[0, 1, 2].map((idx) => (
            <div key={idx} className="flex items-center gap-4 px-5 py-4 sm:px-6">
              <div className="h-10 w-10 animate-pulse rounded-lg bg-[#1F2937]" />
              <div className="flex-1 space-y-2">
                <div className="h-4 w-48 animate-pulse rounded bg-[#1F2937]" />
                <div className="h-3 w-32 animate-pulse rounded bg-[#1A2230]" />
              </div>
              <div className="hidden h-9 w-28 animate-pulse rounded-lg bg-[#1F2937] sm:block" />
            </div>
          ))}
        </div>
      ) : error ? (
        <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
          <p className="text-sm font-medium text-[#FCA5A5]">{error}</p>
          <button
            type="button"
            onClick={onRetry}
            className="mt-4 min-h-[40px] rounded-lg border border-[#273244] bg-[#0A0E14] px-4 py-2 text-xs font-medium text-[#E2E8F0] transition-colors hover:border-[#2DD4BF]/60 hover:text-[#2DD4BF] cursor-pointer"
          >
            إعادة المحاولة
          </button>
        </div>
      ) : songs.length === 0 ? (
        <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
          <h3 className="text-base font-semibold text-[#F1F5F9]">المكتبة فارغة حالياً</h3>
          <p className="mt-2 max-w-md text-sm text-[#94A3B8]">
            ارفع ملفات MP3 أو MP4 أو صور أو مستندات من جهازك أو حمّلها مباشرةً عبر رابط لتظهر هنا وتكون جاهزة للتحكم والبث.
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={onGoImport}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[#2DD4BF] px-5 py-2 text-sm font-semibold text-[#042F2E] transition-colors hover:bg-[#5EEAD4] cursor-pointer"
            >
              <Link2 className="h-4 w-4" aria-hidden="true" />
              <span>تحميل من رابط</span>
            </button>
            <button
              type="button"
              onClick={onTriggerUpload}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-[#273244] bg-[#0A0E14] px-5 py-2 text-sm font-medium text-[#E2E8F0] transition-colors hover:border-[#2DD4BF]/60 hover:text-[#2DD4BF] cursor-pointer"
            >
              <Upload className="h-4 w-4" aria-hidden="true" />
              <span>رفع ملفات</span>
            </button>
          </div>
        </div>
      ) : filteredSongs.length === 0 ? (
        <div className="px-6 py-12 text-center">
          <p className="text-sm text-[#94A3B8]">لا توجد نتائج مطابقة للتصفية الحالية</p>
          <button
            type="button"
            onClick={() => {
              setFilterText('');
              setFilterKind('all');
            }}
            className="mt-3 text-xs font-medium text-[#2DD4BF] hover:text-[#5EEAD4] cursor-pointer"
          >
            إعادة تعيين التصفية
          </button>
        </div>
      ) : (
        <ul className="divide-y divide-[#1E2633]">
          {filteredSongs.map((song, idx) => {
            const isCurrent = activeSongId === song.id;
            const isCurrentPlaying = isCurrent && isPlaying;
            const cat = getMediaCategory(song);
            const isVideo = cat === 'video';
            const isImage = cat === 'image';
            const isDocument = cat === 'document';
            const isEditing = editingId === song.id;
            const isConfirmingDelete = confirmDeleteId === song.id;
            const isSelected = selectedIds.has(song.id);
            const isDragTarget = dragOverId === song.id && dragId !== song.id;
            const formatLabel = getFormatLabel(song.originalName, song.mimeType);

            return (
              <li
                key={song.id}
                draggable={!isEditing && canReorder}
                onDragStart={() => setDragId(song.id)}
                onDragOver={(e) => {
                  if (!dragId || dragId === song.id) return;
                  e.preventDefault();
                  setDragOverId(song.id);
                }}
                onDragLeave={() => {
                  if (dragOverId === song.id) setDragOverId(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  void handleDropOnRow(song.id);
                }}
                onDragEnd={() => {
                  setDragId(null);
                  setDragOverId(null);
                }}
                className={`flex flex-col gap-3 px-4 py-3.5 transition-colors lg:flex-row lg:items-center lg:justify-between sm:px-6 ${
                  isDragTarget
                    ? 'border-t-2 border-t-[#2DD4BF] bg-[#14B8A6]/10'
                    : isSelected
                      ? 'bg-[#14B8A6]/[0.08]'
                      : isCurrent
                        ? 'bg-[#14B8A6]/[0.06]'
                        : 'hover:bg-[#151C28]'
                } ${dragId === song.id ? 'opacity-60' : ''}`}
              >
                <div className="flex min-w-0 flex-1 items-center gap-2.5 sm:gap-3">
                  {/* Selection Checkbox */}
                  <button
                    type="button"
                    onClick={() => toggleSelect(song.id)}
                    aria-label={isSelected ? `إلغاء تحديد ${song.title}` : `تحديد ${song.title}`}
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[#64748B] transition-colors hover:text-[#2DD4BF] cursor-pointer"
                  >
                    {isSelected ? (
                      <CheckSquare className="h-4 w-4 text-[#2DD4BF]" aria-hidden="true" />
                    ) : (
                      <Square className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>

                  {/* Drag Handle */}
                  {canReorder && (
                    <span
                      title="اسحب لإعادة الترتيب"
                      className="hidden cursor-grab text-[#475569] hover:text-[#94A3B8] active:cursor-grabbing sm:inline-flex"
                      aria-hidden="true"
                    >
                      <GripVertical className="h-4 w-4" />
                    </span>
                  )}

                  <div className="hidden w-6 shrink-0 items-center justify-center sm:flex">
                    {isCurrentPlaying ? (
                      <div className="flex h-4 items-end gap-[2px]" aria-hidden="true">
                        <span className="eq-bar w-[3px] h-full rounded-sm bg-[#2DD4BF]" style={{ animationDelay: '0s' }} />
                        <span className="eq-bar w-[3px] h-full rounded-sm bg-[#2DD4BF]" style={{ animationDelay: '0.2s' }} />
                        <span className="eq-bar w-[3px] h-full rounded-sm bg-[#2DD4BF]" style={{ animationDelay: '0.4s' }} />
                      </div>
                    ) : (
                      <span className="font-mono text-xs text-[#64748B] tabular-nums">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                    )}
                  </div>

                  {isImage ? (
                    <a
                      href={getPlayableMediaSrc(song)}
                      className="block h-10 w-10 shrink-0 overflow-hidden rounded-lg border border-[#273244] bg-[#0A0E14]"
                      aria-label={`عرض صورة ${song.title}`}
                    >
                      <img
                        src={getPlayableMediaSrc(song)}
                        alt={song.title}
                        className="h-full w-full object-cover"
                        loading="lazy"
                      />
                    </a>
                  ) : isDocument ? (
                    <a
                      href={getDownloadUrl(song)}
                      aria-label={`تحميل ملف ${song.title}`}
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#1E2633] text-[#CBD5E1] transition-colors hover:bg-[#2DD4BF] hover:text-[#042F2E]"
                    >
                      <FileText className="h-4 w-4" aria-hidden="true" />
                    </a>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onPlayToggle(song)}
                      aria-label={isCurrentPlaying ? `إيقاف ${song.title}` : `تشغيل ${song.title}`}
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                        isCurrentPlaying
                          ? 'bg-[#2DD4BF] text-[#042F2E]'
                          : isVideo
                            ? 'bg-[#0C2538] text-[#7DD3FC] hover:bg-[#38BDF8] hover:text-[#082F49]'
                            : 'bg-[#192230] text-[#E2E8F0] hover:bg-[#2DD4BF] hover:text-[#042F2E]'
                      }`}
                    >
                      {isCurrentPlaying ? (
                        <Pause className="h-4 w-4 fill-current" aria-hidden="true" />
                      ) : isVideo && !isCurrent ? (
                        <Film className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <Play className="h-4 w-4 fill-current -translate-x-[1px]" aria-hidden="true" />
                      )}
                    </button>
                  )}

                  <div className="min-w-0 flex-1">
                    {isEditing ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          void commitEdit(song.id);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') cancelEdit();
                        }}
                        className="space-y-2"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <label htmlFor={`rename-${song.id}`} className="sr-only">
                            تعديل الاسم الصوتي
                          </label>
                          <input
                            id={`rename-${song.id}`}
                            type="text"
                            value={editingTitle}
                            onChange={(e) => setEditingTitle(e.target.value)}
                            placeholder="الاسم الصوتي أو عنوان الملف..."
                            autoFocus
                            className="min-h-[38px] min-w-[180px] flex-1 rounded-md border border-[#2DD4BF] bg-[#0A0E14] px-3 text-sm text-[#F1F5F9]"
                          />
                          <button
                            type="submit"
                            disabled={savingId === song.id}
                            className="inline-flex min-h-[38px] items-center justify-center rounded-md bg-[#2DD4BF] px-3.5 text-xs font-semibold text-[#042F2E] hover:bg-[#5EEAD4] disabled:opacity-60 cursor-pointer"
                          >
                            {savingId === song.id ? 'جارٍ الحفظ...' : 'حفظ'}
                          </button>
                          <button
                            type="button"
                            onClick={cancelEdit}
                            aria-label="إلغاء التعديل"
                            className="inline-flex h-[38px] w-[38px] items-center justify-center rounded-md border border-[#273244] text-[#94A3B8] hover:text-[#F1F5F9] cursor-pointer"
                          >
                            <X className="h-4 w-4" aria-hidden="true" />
                          </button>
                        </div>
                        <input
                          type="text"
                          value={editingNotes}
                          onChange={(e) => setEditingNotes(e.target.value)}
                          placeholder="ملاحظة أو وصف اختياري للأغنية أو الملف..."
                          maxLength={1000}
                          className="min-h-[34px] w-full rounded-md border border-[#273244] bg-[#0A0E14] px-3 text-xs text-[#CBD5E1] placeholder:text-[#64748B] focus:border-[#2DD4BF]"
                        />
                      </form>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => onPlayToggle(song)}
                          className={`block max-w-full truncate text-right text-sm font-semibold transition-colors cursor-pointer ${
                            isCurrent ? 'text-[#2DD4BF]' : 'text-[#F1F5F9] hover:text-[#2DD4BF]'
                          }`}
                        >
                          {song.title}
                        </button>
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#94A3B8]">
                          <span
                            className={
                              isVideo
                                ? 'text-[#7DD3FC]'
                                : isImage
                                  ? 'text-[#FDE68A]'
                                  : isDocument
                                    ? 'text-[#CBD5E1]'
                                    : undefined
                            }
                          >
                            {isVideo ? 'فيديو' : isImage ? 'صورة' : isDocument ? 'ملف' : 'صوت'}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono text-[11px]">{formatLabel}</span>
                          {typeof song.duration === 'number' && song.duration > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums">
                                {formatDuration(song.duration)}
                              </span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">{formatBytes(song.size)}</span>
                          <span aria-hidden="true">·</span>
                          <span>{song.source === 'url' ? 'رابط خارجي' : 'رفع محلي'}</span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">{formatUploadDate(song.uploadedAt)}</span>
                        </div>
                        {song.notes && (
                          <p className="mt-1 truncate text-xs text-[#64748B]">{song.notes}</p>
                        )}
                      </>
                    )}
                  </div>
                </div>

                {!isEditing && (
                  <div className="flex flex-wrap items-center justify-end gap-1 shrink-0">
                    {isConfirmingDelete ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={deletingId === song.id}
                          onClick={() => void commitDelete(song.id)}
                          className="inline-flex min-h-[38px] items-center rounded-lg bg-[#DC2626] px-3 text-xs font-semibold text-white transition-colors hover:bg-[#EF4444] disabled:opacity-60 whitespace-nowrap cursor-pointer"
                        >
                          {deletingId === song.id ? 'جارٍ الحذف...' : 'تأكيد الحذف'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="inline-flex min-h-[38px] items-center rounded-lg border border-[#273244] px-3 text-xs font-medium text-[#CBD5E1] hover:text-white whitespace-nowrap cursor-pointer"
                        >
                          إلغاء
                        </button>
                      </div>
                    ) : (
                      <>
                        {canReorder && (
                          <div className="flex items-center">
                            <button
                              type="button"
                              disabled={idx === 0 || reordering}
                              onClick={() => void handleMove(idx, -1)}
                              aria-label={`تحريك ${song.title} لأعلى`}
                              title="تحريك لأعلى"
                              className="inline-flex h-9 w-8 items-center justify-center rounded-md text-[#64748B] transition-colors hover:bg-[#1F2937] hover:text-[#2DD4BF] disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === filteredSongs.length - 1 || reordering}
                              onClick={() => void handleMove(idx, 1)}
                              aria-label={`تحريك ${song.title} لأسفل`}
                              title="تحريك لأسفل"
                              className="inline-flex h-9 w-8 items-center justify-center rounded-md text-[#64748B] transition-colors hover:bg-[#1F2937] hover:text-[#2DD4BF] disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        )}

                        <button
                          type="button"
                          onClick={() => onToggleFavorite(song)}
                          aria-label={song.favorite ? `إزالة ${song.title} من المفضلة` : `إضافة ${song.title} إلى المفضلة`}
                          title={song.favorite ? 'إزالة من المفضلة' : 'إضافة للمفضلة'}
                          className={`inline-flex h-9 w-9 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                            song.favorite
                              ? 'text-[#FB7185] hover:bg-[#F43F5E]/15'
                              : 'text-[#94A3B8] hover:bg-[#1F2937] hover:text-[#FB7185]'
                          }`}
                        >
                          <Heart
                            className={`h-4 w-4 ${song.favorite ? 'fill-current' : ''}`}
                            aria-hidden="true"
                          />
                        </button>

                        <button
                          type="button"
                          onClick={() => onAddToQueue(song)}
                          aria-label={`إضافة ${song.title} إلى قائمة التشغيل`}
                          title="إضافة لقائمة التشغيل"
                          className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[#94A3B8] transition-colors hover:bg-[#1F2937] hover:text-[#2DD4BF] cursor-pointer"
                        >
                          <ListPlus className="h-4 w-4" aria-hidden="true" />
                        </button>

                        <a
                          href={getDownloadUrl(song)}
                          download
                          aria-label={`تحميل ${song.title}`}
                          title="تحميل الملف على جهازك"
                          className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[#94A3B8] transition-colors hover:bg-[#1F2937] hover:text-[#2DD4BF]"
                        >
                          <Download className="h-4 w-4" aria-hidden="true" />
                        </a>

                        <button
                          type="button"
                          onClick={() => void handleCopyUrl(song)}
                          aria-label={`نسخ رابط ${song.title}`}
                          title="نسخ رابط البث المباشر"
                          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#273244] bg-[#0A0E14] px-2.5 text-xs font-medium text-[#E2E8F0] transition-colors hover:border-[#2DD4BF]/60 hover:text-[#2DD4BF] whitespace-nowrap cursor-pointer"
                        >
                          {copiedId === song.id ? (
                            <>
                              <Check className="h-3.5 w-3.5 text-[#2DD4BF]" aria-hidden="true" />
                              <span className="text-[#2DD4BF]">تم النسخ</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>الرابط</span>
                            </>
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => beginEdit(song)}
                          aria-label={`تعديل وإعادة تسمية ${song.title}`}
                          title="تعديل الاسم والملاحظة"
                          className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[#94A3B8] transition-colors hover:bg-[#1F2937] hover:text-[#2DD4BF] cursor-pointer"
                        >
                          <Pencil className="h-4 w-4" aria-hidden="true" />
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setConfirmDeleteId(song.id);
                            setEditingId(null);
                          }}
                          aria-label={`حذف ${song.title}`}
                          title="حذف الملف نهائياً"
                          className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[#94A3B8] transition-colors hover:bg-[#7F1D1D]/40 hover:text-[#FCA5A5] cursor-pointer"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
