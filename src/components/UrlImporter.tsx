import { useMemo, useRef, useState } from 'react';
import type { ClipboardEvent, FormEvent } from 'react';
import {
  Check,
  Copy,
  Download,
  Link2,
  ListPlus,
  Loader2,
  Play,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import type { SongFull } from '../types';
import {
  copyToClipboard,
  formatBytes,
  getFormatLabel,
  isValidHttpUrl,
  isVideoSong,
} from '../utils/audio';

interface UrlImporterProps {
  onImported: (song: SongFull) => void;
  onPlaySong: (song: SongFull) => void;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
  compact?: boolean;
}

interface UrlDraftRow {
  rowId: string;
  url: string;
  title: string;
}

type QueueStatus = 'queued' | 'downloading' | 'saved' | 'error';

interface QueueItem {
  id: string;
  url: string;
  title: string;
  status: QueueStatus;
  error?: string;
  song?: SongFull;
}

const MAX_BATCH_URLS = 15;
const CONCURRENCY_LIMIT = 2;

function createEmptyRow(): UrlDraftRow {
  return {
    rowId: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    url: '',
    title: '',
  };
}

function parseBulkText(text: string): { url: string; title: string }[] {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const parsed: { url: string; title: string }[] = [];
  for (const line of lines) {
    if (line.includes('|')) {
      const [first, ...rest] = line.split('|');
      const left = first.trim();
      const right = rest.join('|').trim();
      if (isValidHttpUrl(right)) {
        parsed.push({ title: left, url: right });
        continue;
      }
      if (isValidHttpUrl(left)) {
        parsed.push({ url: left, title: right });
        continue;
      }
    }
    parsed.push({ url: line, title: '' });
  }
  return parsed;
}

export function UrlImporter({
  onImported,
  onPlaySong,
  onNotify,
  compact = false,
}: UrlImporterProps) {
  const [rows, setRows] = useState<UrlDraftRow[]>(() => [createEmptyRow()]);
  const [compactInput, setCompactInput] = useState('');
  const [compactTitle, setCompactTitle] = useState('');
  const [showBulkPaste, setShowBulkPaste] = useState(false);
  const [bulkText, setBulkText] = useState('');
  const [queueItems, setQueueItems] = useState<QueueItem[]>([]);
  const [isRunning, setIsRunning] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const activeWorkersRef = useRef(false);

  const updateQueueItem = (id: string, patch: Partial<QueueItem>) => {
    setQueueItems((prev) => prev.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  };

  const downloadSingleItem = async (item: QueueItem) => {
    updateQueueItem(item.id, { status: 'downloading', error: undefined });
    try {
      const res = await fetch('/api/import-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: item.url.trim(),
          title: item.title.trim() || undefined,
        }),
      });

      const body = (await res.json().catch(() => ({}))) as { song?: SongFull; error?: string };
      if (!res.ok || !body.song) {
        throw new Error(body.error || 'تعذر تنزيل الملف من الرابط');
      }

      const saved = body.song;
      updateQueueItem(item.id, { status: 'saved', song: saved, error: undefined });
      onImported(saved);
      return true;
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'حدث خطأ أثناء تحميل الملف من الرابط';
      updateQueueItem(item.id, { status: 'error', error: message });
      return false;
    }
  };

  const runBatch = async (itemsToRun: QueueItem[]) => {
    if (activeWorkersRef.current || itemsToRun.length === 0) return;
    activeWorkersRef.current = true;
    setIsRunning(true);

    let nextIndex = 0;
    let savedCount = 0;
    let failedCount = 0;

    const worker = async () => {
      while (true) {
        const currentIdx = nextIndex;
        nextIndex += 1;
        if (currentIdx >= itemsToRun.length) break;
        const ok = await downloadSingleItem(itemsToRun[currentIdx]);
        if (ok) savedCount += 1;
        else failedCount += 1;
      }
    };

    const workerCount = Math.min(CONCURRENCY_LIMIT, itemsToRun.length);
    await Promise.all(Array.from({ length: workerCount }, () => worker()));

    activeWorkersRef.current = false;
    setIsRunning(false);

    if (savedCount > 0 && failedCount === 0) {
      onNotify(
        savedCount === 1
          ? 'تم تحميل وحفظ الملف بنجاح في المكتبة'
          : `تم تحميل وحفظ ${savedCount} ملفات بنجاح في المكتبة`
      );
    } else if (savedCount > 0 && failedCount > 0) {
      onNotify(
        `تم حفظ ${savedCount} ملف وتعذر تحميل ${failedCount}. يمكنك إعادة المحاولة للروابط الفاشلة`,
        'error'
      );
    } else if (failedCount > 0) {
      onNotify(
        failedCount === 1
          ? 'تعذر تحميل الملف من الرابط. راجع الرسالة أسفل القائمة'
          : `تعذر تحميل ${failedCount} روابط. راجع التفاصيل وأعد المحاولة`,
        'error'
      );
    }
  };

  const handleSubmitFull = async (e: FormEvent) => {
    e.preventDefault();
    if (isRunning) return;

    const nonEmpty = rows.filter((r) => r.url.trim().length > 0);
    if (nonEmpty.length === 0) {
      setFormError('يرجى إضافة رابط تحميل مباشر واحد على الأقل');
      return;
    }

    if (nonEmpty.length > MAX_BATCH_URLS) {
      setFormError(`الحد الأقصى للدفعة الواحدة هو ${MAX_BATCH_URLS} رابطاً`);
      return;
    }

    const invalidRow = nonEmpty.find((r) => !isValidHttpUrl(r.url.trim()));
    if (invalidRow) {
      setFormError('أحد الروابط غير صالح. يجب أن يبدأ كل رابط بـ http:// أو https://');
      return;
    }

    setFormError(null);
    const created: QueueItem[] = nonEmpty.map((r) => ({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      url: r.url.trim(),
      title: r.title.trim(),
      status: 'queued',
    }));

    setRows([createEmptyRow()]);
    setQueueItems((prev) => [...created, ...prev].slice(0, 40));
    await runBatch(created);
  };

  const handleSubmitCompact = async (e: FormEvent) => {
    e.preventDefault();
    if (isRunning) return;

    const raw = compactInput.trim();
    if (!raw) {
      setFormError('يرجى لصق رابط تحميل مباشر لملف صوتي أو فيديو');
      return;
    }

    const splitCandidates = raw
      .split(/[\r\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    if (splitCandidates.length > MAX_BATCH_URLS) {
      setFormError(`الحد الأقصى في المرة الواحدة هو ${MAX_BATCH_URLS} رابطاً`);
      return;
    }

    const entries =
      splitCandidates.length > 1
        ? parseBulkText(raw)
        : [{ url: raw, title: compactTitle.trim() }];

    const invalid = entries.find((entry) => !isValidHttpUrl(entry.url.trim()));
    if (invalid) {
      setFormError('الرابط يجب أن يبدأ بـ http:// أو https://');
      return;
    }

    setFormError(null);
    const created: QueueItem[] = entries.map((entry) => ({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      url: entry.url.trim(),
      title: entry.title.trim(),
      status: 'queued',
    }));

    setCompactInput('');
    setCompactTitle('');
    setQueueItems((prev) => [...created, ...prev].slice(0, 20));
    await runBatch(created);
  };

  const handleRowChange = (rowId: string, field: 'url' | 'title', value: string) => {
    setRows((prev) => prev.map((r) => (r.rowId === rowId ? { ...r, [field]: value } : r)));
    if (formError) setFormError(null);
  };

  const handleAddRow = () => {
    if (rows.length >= MAX_BATCH_URLS) {
      setFormError(`يمكنك إضافة حتى ${MAX_BATCH_URLS} رابطاً في الدفعة الواحدة`);
      return;
    }
    setRows((prev) => [...prev, createEmptyRow()]);
  };

  const handleRemoveRow = (rowId: string) => {
    setRows((prev) => {
      if (prev.length === 1) return [createEmptyRow()];
      return prev.filter((r) => r.rowId !== rowId);
    });
  };

  const appendParsedUrls = (entries: { url: string; title: string }[], targetRowId?: string) => {
    if (entries.length === 0) return;
    setRows((prev) => {
      const cleaned = prev.filter((r) => r.rowId !== targetRowId && r.url.trim().length > 0);
      const room = Math.max(0, MAX_BATCH_URLS - cleaned.length);
      const accepted = entries.slice(0, room).map((entry) => ({
        rowId: createEmptyRow().rowId,
        url: entry.url,
        title: entry.title,
      }));
      if (entries.length > room) {
        onNotify(`تمت إضافة أول ${room} رابطاً (الحد الأقصى ${MAX_BATCH_URLS})`, 'error');
      }
      return accepted.length > 0 || cleaned.length > 0 ? [...cleaned, ...accepted] : [createEmptyRow()];
    });
    setFormError(null);
  };

  const handleUrlPaste = (rowId: string, e: ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData?.getData('text') || '';
    if (!pasted.includes('\n') && !pasted.includes('\r')) return;
    const entries = parseBulkText(pasted).filter((entry) => entry.url.trim().length > 0);
    if (entries.length > 1) {
      e.preventDefault();
      appendParsedUrls(entries, rowId);
      onNotify(`تم تقسيم وإضافة ${Math.min(entries.length, MAX_BATCH_URLS)} رابطاً إلى القائمة`);
    }
  };

  const handlePasteRowClipboard = async (rowId: string) => {
    try {
      if (!navigator.clipboard?.readText) return;
      const text = (await navigator.clipboard.readText()).trim();
      if (!text) return;
      if (text.includes('\n') || text.includes('\r')) {
        const entries = parseBulkText(text).filter((entry) => entry.url.trim().length > 0);
        if (entries.length > 1) {
          appendParsedUrls(entries, rowId);
          onNotify(`تمت إضافة ${Math.min(entries.length, MAX_BATCH_URLS)} رابطاً من الحافظة`);
          return;
        }
      }
      handleRowChange(rowId, 'url', text);
    } catch {
      onNotify('تعذر القراءة من الحافظة، يمكنك اللصق يدوياً داخل الخانة', 'error');
    }
  };

  const handleApplyBulkText = () => {
    const entries = parseBulkText(bulkText).filter((entry) => entry.url.trim().length > 0);
    if (entries.length === 0) {
      setFormError('الصق رابطاً واحداً على الأقل في كل سطر');
      return;
    }
    appendParsedUrls(entries);
    setBulkText('');
    setShowBulkPaste(false);
    onNotify(`تمت إضافة ${Math.min(entries.length, MAX_BATCH_URLS)} رابطاً إلى نموذج التحميل`);
  };

  const handleRetryItem = async (item: QueueItem) => {
    if (isRunning) return;
    await runBatch([item]);
  };

  const handleRetryAllFailed = async () => {
    if (isRunning) return;
    const failed = queueItems.filter((item) => item.status === 'error');
    if (failed.length === 0) return;
    await runBatch(failed);
  };

  const handleClearFinished = () => {
    setQueueItems((prev) =>
      prev.filter((item) => item.status === 'queued' || item.status === 'downloading')
    );
  };

  const handleCopy = async (song: SongFull) => {
    const ok = await copyToClipboard(song.url);
    if (ok) {
      setCopiedId(song.id);
      onNotify(`تم نسخ رابط البث لـ "${song.title}"`);
      window.setTimeout(() => setCopiedId((cur) => (cur === song.id ? null : cur)), 1800);
    }
  };

  const batchStats = useMemo(() => {
    let saved = 0;
    let failed = 0;
    let active = 0;
    for (const item of queueItems) {
      if (item.status === 'saved') saved += 1;
      else if (item.status === 'error') failed += 1;
      else active += 1;
    }
    const total = queueItems.length;
    const done = saved + failed;
    const percent = total > 0 ? Math.round((done / total) * 100) : 0;
    return { total, saved, failed, active, done, percent };
  }, [queueItems]);

  const nonEmptyRowsCount = rows.filter((r) => r.url.trim().length > 0).length;

  return (
    <section
      id="import-url"
      aria-labelledby={compact ? 'quick-import-heading' : 'import-heading'}
      className="rounded-xl border border-[#1E2633] bg-[#10151E]"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#1E2633] px-5 py-4 sm:px-6">
        <div>
          <h2
            id={compact ? 'quick-import-heading' : 'import-heading'}
            className="text-base font-semibold text-[#F1F5F9]"
          >
            {compact
              ? 'تحميل وحفظ صوت أو فيديو من رابط أو أكثر'
              : 'تنزيل وحفظ عدة روابط مباشرة في نفس الوقت'}
          </h2>
          <p className="mt-1 text-sm text-[#94A3B8]">
            {compact
              ? 'الصق رابطاً مباشراً واحداً أو أكثر (كل رابط في سطر) ليتم تنزيلها وحفظها في المكتبة فوراً.'
              : 'أضف حتى 15 رابطاً مباشراً (صوت أو فيديو) ليقوم الخادم بتحميلها بالتوازي وحفظها في المكتبة تلقائياً.'}
          </p>
        </div>

        {!compact && (
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={isRunning}
              onClick={() => setShowBulkPaste((prev) => !prev)}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#273244] bg-[#0A0E14] px-3 text-xs font-medium text-[#E2E8F0] transition-colors hover:border-[#2DD4BF]/60 hover:text-[#2DD4BF] disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              <ListPlus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{showBulkPaste ? 'إخفاء اللصق الجماعي' : 'لصق عدة روابط'}</span>
            </button>
          </div>
        )}
      </div>

      <div className="space-y-4 p-5 sm:p-6">
        {compact ? (
          <form onSubmit={handleSubmitCompact} noValidate className="space-y-3">
            <div className="flex flex-col gap-3 lg:flex-row">
              <div className="relative flex-1">
                <Link2
                  className="pointer-events-none absolute right-3.5 top-3.5 h-4 w-4 text-[#64748B]"
                  aria-hidden="true"
                />
                <label htmlFor="quick-audio-url" className="sr-only">
                  رابط أو عدة روابط تحميل مباشرة
                </label>
                <textarea
                  id="quick-audio-url"
                  rows={compactInput.includes('\n') ? Math.min(4, compactInput.split('\n').length) : 1}
                  dir="ltr"
                  value={compactInput}
                  disabled={isRunning}
                  onChange={(e) => {
                    setCompactInput(e.target.value);
                    if (formError) setFormError(null);
                  }}
                  placeholder="https://example.com/song.mp3  (أو الصق عدة روابط، كل رابط في سطر)"
                  className="min-h-[44px] w-full resize-y rounded-lg border border-[#273244] bg-[#0A0E14] py-2.5 pr-10 pl-3.5 text-left font-mono text-[13px] leading-6 text-[#F1F5F9] placeholder:text-[#64748B] transition-colors focus:border-[#2DD4BF] disabled:opacity-60"
                />
              </div>

              <div className="lg:w-56">
                <label htmlFor="quick-audio-title" className="sr-only">
                  الاسم الصوتي للملف (اختياري)
                </label>
                <input
                  id="quick-audio-title"
                  type="text"
                  value={compactTitle}
                  disabled={isRunning || compactInput.includes('\n')}
                  onChange={(e) => setCompactTitle(e.target.value)}
                  placeholder="اسم مخصص (لرابط واحد)"
                  className="min-h-[44px] w-full rounded-lg border border-[#273244] bg-[#0A0E14] px-3.5 text-sm text-[#F1F5F9] placeholder:text-[#64748B] transition-colors focus:border-[#2DD4BF] disabled:opacity-60"
                />
              </div>

              <button
                type="submit"
                disabled={isRunning}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#2DD4BF] px-5 text-sm font-semibold text-[#042F2E] transition-colors hover:bg-[#5EEAD4] disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {isRunning ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    <span>جارٍ التحميل...</span>
                  </>
                ) : (
                  <>
                    <Download className="h-4 w-4" aria-hidden="true" />
                    <span>تحميل وحفظ</span>
                  </>
                )}
              </button>
            </div>
          </form>
        ) : (
          <div className="space-y-4">
            {showBulkPaste && (
              <div className="space-y-3 rounded-lg border border-[#273244] bg-[#0A0E14] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label htmlFor="bulk-urls-textarea" className="text-xs font-semibold text-[#E2E8F0]">
                    الصق رابطاً في كل سطر (أو بصيغة: الاسم | الرابط)
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowBulkPaste(false)}
                    aria-label="إغلاق اللصق الجماعي"
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[#94A3B8] hover:bg-[#1E2633] hover:text-white cursor-pointer"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
                <textarea
                  id="bulk-urls-textarea"
                  rows={5}
                  dir="ltr"
                  value={bulkText}
                  onChange={(e) => {
                    setBulkText(e.target.value);
                    if (formError) setFormError(null);
                  }}
                  placeholder={`https://example.com/track-1.mp3\nنشيد الصباح | https://example.com/track-2.mp3\nhttps://example.com/video-clip.mp4`}
                  className="w-full rounded-lg border border-[#273244] bg-[#070A0F] p-3 text-left font-mono text-xs leading-6 text-[#F1F5F9] placeholder:text-[#64748B] focus:border-[#2DD4BF]"
                />
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="text-xs text-[#64748B]">
                    يدعم الروابط المباشرة للصوتيات والفيديوهات حتى {MAX_BATCH_URLS} رابطاً في الدفعة.
                  </span>
                  <button
                    type="button"
                    onClick={handleApplyBulkText}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#2DD4BF] px-4 text-xs font-semibold text-[#042F2E] transition-colors hover:bg-[#5EEAD4] whitespace-nowrap cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>إضافة للقائمة</span>
                  </button>
                </div>
              </div>
            )}

            <form onSubmit={handleSubmitFull} noValidate className="space-y-3">
              <div className="divide-y divide-[#1E2633] rounded-lg border border-[#1E2633] bg-[#0A0E14]">
                {rows.map((row, idx) => (
                  <div
                    key={row.rowId}
                    className="grid grid-cols-1 gap-2.5 p-3 md:grid-cols-12 md:items-center"
                  >
                    <div className="relative md:col-span-7">
                      <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 font-mono text-[11px] text-[#64748B] tabular-nums">
                        {idx + 1}
                      </span>
                      <label htmlFor={`url-row-${row.rowId}`} className="sr-only">
                        الرابط رقم {idx + 1}
                      </label>
                      <input
                        id={`url-row-${row.rowId}`}
                        type="text"
                        inputMode="url"
                        autoComplete="off"
                        dir="ltr"
                        value={row.url}
                        disabled={isRunning}
                        onPaste={(e) => handleUrlPaste(row.rowId, e)}
                        onChange={(e) => handleRowChange(row.rowId, 'url', e.target.value)}
                        placeholder="https://example.com/media/track.mp3"
                        className="min-h-[42px] w-full rounded-lg border border-[#273244] bg-[#070A0F] pr-9 pl-14 text-left font-mono text-[13px] text-[#F1F5F9] placeholder:text-[#64748B] transition-colors focus:border-[#2DD4BF] disabled:opacity-60"
                      />
                      <button
                        type="button"
                        disabled={isRunning}
                        onClick={() => void handlePasteRowClipboard(row.rowId)}
                        className="absolute left-2 top-1/2 -translate-y-1/2 rounded-md border border-[#273244] bg-[#121924] px-2 py-1 text-[11px] font-medium text-[#CBD5E1] transition-colors hover:border-[#2DD4BF]/60 hover:text-[#2DD4BF] disabled:opacity-50 cursor-pointer"
                      >
                        لصق
                      </button>
                    </div>

                    <div className="flex items-center gap-2 md:col-span-5">
                      <label htmlFor={`title-row-${row.rowId}`} className="sr-only">
                        اسم مخصص للرابط رقم {idx + 1}
                      </label>
                      <input
                        id={`title-row-${row.rowId}`}
                        type="text"
                        value={row.title}
                        disabled={isRunning}
                        onChange={(e) => handleRowChange(row.rowId, 'title', e.target.value)}
                        placeholder="اسم مخصص للبحث الصوتي (اختياري)"
                        className="min-h-[42px] flex-1 rounded-lg border border-[#273244] bg-[#070A0F] px-3 text-sm text-[#F1F5F9] placeholder:text-[#64748B] transition-colors focus:border-[#2DD4BF] disabled:opacity-60"
                      />
                      {rows.length > 1 && (
                        <button
                          type="button"
                          disabled={isRunning}
                          onClick={() => handleRemoveRow(row.rowId)}
                          aria-label={`حذف الرابط رقم ${idx + 1}`}
                          className="inline-flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-lg border border-[#273244] text-[#94A3B8] transition-colors hover:border-[#7F1D1D] hover:text-[#FCA5A5] disabled:opacity-50 cursor-pointer"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <button
                  type="button"
                  disabled={isRunning || rows.length >= MAX_BATCH_URLS}
                  onClick={handleAddRow}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#273244] bg-[#0A0E14] px-4 text-xs font-medium text-[#E2E8F0] transition-colors hover:border-[#2DD4BF]/60 hover:text-[#2DD4BF] disabled:opacity-50 whitespace-nowrap cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>إضافة رابط آخر</span>
                </button>

                <button
                  type="submit"
                  disabled={isRunning}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#2DD4BF] px-6 text-sm font-semibold text-[#042F2E] transition-colors hover:bg-[#5EEAD4] disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {isRunning ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      <span>جارٍ تحميل القائمة...</span>
                    </>
                  ) : (
                    <>
                      <Download className="h-4 w-4" aria-hidden="true" />
                      <span>
                        {nonEmptyRowsCount > 1
                          ? `تحميل وحفظ ${nonEmptyRowsCount} روابط`
                          : 'تحميل وحفظ في المكتبة'}
                      </span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        )}

        {formError && (
          <div
            role="alert"
            className="rounded-lg border border-[#7F1D1D] bg-[#2C0B0E]/60 px-4 py-3 text-xs leading-relaxed text-[#FECACA]"
          >
            {formError}
          </div>
        )}

        {queueItems.length > 0 && (
          <div className="space-y-3 pt-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#CBD5E1]">
                <span className="font-semibold">حالة قائمة التحميل</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums text-[#2DD4BF]">
                  تم حفظ {batchStats.saved} من {batchStats.total}
                </span>
                {batchStats.failed > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums text-[#FCA5A5]">فشل {batchStats.failed}</span>
                  </>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {batchStats.failed > 0 && !isRunning && (
                  <button
                    type="button"
                    onClick={() => void handleRetryAllFailed()}
                    className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md border border-[#273244] px-2.5 text-xs font-medium text-[#E2E8F0] hover:border-[#2DD4BF]/60 hover:text-[#2DD4BF] whitespace-nowrap cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>إعادة المحاولة للفاشل</span>
                  </button>
                )}
                {!isRunning && (
                  <button
                    type="button"
                    onClick={handleClearFinished}
                    className="text-xs text-[#94A3B8] hover:text-[#E2E8F0] whitespace-nowrap cursor-pointer"
                  >
                    مسح السجل
                  </button>
                )}
              </div>
            </div>

            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#1E2633]">
              <div
                className="h-full rounded-full bg-[#2DD4BF] transition-[width] duration-300"
                style={{ width: `${batchStats.percent}%` }}
              />
            </div>

            <ul className="divide-y divide-[#1E2633] rounded-lg border border-[#1E2633] bg-[#0A0E14]">
              {queueItems.map((item) => (
                <li
                  key={item.id}
                  className="flex flex-col gap-2.5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="truncate text-sm font-medium text-[#F1F5F9]">
                      {item.song?.title || item.title || item.url}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#94A3B8]">
                      {item.status === 'queued' && <span>قيد الانتظار</span>}
                      {item.status === 'downloading' && (
                        <span className="inline-flex items-center gap-1.5 text-[#2DD4BF]">
                          <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                          جارٍ التحميل والحفظ...
                        </span>
                      )}
                      {item.status === 'saved' && item.song && (
                        <>
                          <span className="text-[#2DD4BF]">تم الحفظ</span>
                          <span aria-hidden="true">·</span>
                          <span>{isVideoSong(item.song) ? 'فيديو' : 'صوت'}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono text-[11px]">
                            {getFormatLabel(item.song.originalName, item.song.mimeType)}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">{formatBytes(item.song.size)}</span>
                        </>
                      )}
                      {item.status === 'error' && (
                        <span className="text-[#FCA5A5]">{item.error || 'تعذر تحميل الرابط'}</span>
                      )}
                    </div>
                    {item.status !== 'saved' && (
                      <div dir="ltr" className="truncate text-left font-mono text-[11px] text-[#64748B]">
                        {item.url}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {item.status === 'saved' && item.song && (
                      <>
                        <button
                          type="button"
                          onClick={() => onPlaySong(item.song!)}
                          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#14B8A6]/15 px-3 text-xs font-medium text-[#2DD4BF] transition-colors hover:bg-[#14B8A6]/25 whitespace-nowrap cursor-pointer"
                        >
                          <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                          <span>تشغيل</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleCopy(item.song!)}
                          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#273244] px-3 text-xs font-medium text-[#E2E8F0] transition-colors hover:border-[#2DD4BF]/60 hover:text-[#2DD4BF] whitespace-nowrap cursor-pointer"
                        >
                          {copiedId === item.song.id ? (
                            <>
                              <Check className="h-3.5 w-3.5 text-[#2DD4BF]" aria-hidden="true" />
                              <span className="text-[#2DD4BF]">تم النسخ</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>نسخ الرابط</span>
                            </>
                          )}
                        </button>
                      </>
                    )}
                    {item.status === 'error' && (
                      <button
                        type="button"
                        disabled={isRunning}
                        onClick={() => void handleRetryItem(item)}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#273244] px-3 text-xs font-medium text-[#E2E8F0] transition-colors hover:border-[#2DD4BF]/60 hover:text-[#2DD4BF] disabled:opacity-50 whitespace-nowrap cursor-pointer"
                      >
                        <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>إعادة المحاولة</span>
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}
