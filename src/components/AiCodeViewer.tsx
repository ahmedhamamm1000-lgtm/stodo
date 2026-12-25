import { useCallback, useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import {
  ArrowRight,
  Brain,
  Check,
  Code2,
  Copy,
  Download,
  FileJson,
  FileText,
  Image as ImageIcon,
  KeyRound,
  Loader2,
  Play,
  Plus,
  Share2,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { AiMemoryEntry, MediaType } from '../types';
import { copyToClipboard, formatBytes } from '../utils/audio';
import { UnifiedJsonCard } from './UnifiedJsonCard';

interface SharedPlaylistItem {
  id: string;
  title: string;
  type: MediaType;
  mimeType?: string;
  size?: number;
  url: string;
  downloadUrl?: string;
}

interface SharedPlaylistResponse {
  ok: boolean;
  count: number;
  songs: SharedPlaylistItem[];
  error?: string;
}

interface AiCodeViewerProps {
  baseUrl: string;
  initialCode?: string;
  standalone?: boolean;
  onExitStandalone?: () => void;
  onPlayById: (id: string, url: string, title: string, mediaType: MediaType) => void;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

type FilterType = 'all' | 'audio' | 'video' | 'image' | 'document';

export function AiCodeViewer({
  baseUrl,
  initialCode = '',
  standalone = false,
  onExitStandalone,
  onPlayById,
  onNotify,
}: AiCodeViewerProps) {
  const [codeInput, setCodeInput] = useState(initialCode);
  const [activeCode, setActiveCode] = useState(initialCode);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<SharedPlaylistItem[] | null>(null);
  const [memoryItems, setMemoryItems] = useState<AiMemoryEntry[]>([]);
  const [filterType, setFilterType] = useState<FilterType>('all');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [previewImage, setPreviewImage] = useState<SharedPlaylistItem | null>(null);

  // Add AI Memory form
  const [memKey, setMemKey] = useState('');
  const [memValue, setMemValue] = useState('');
  const [memSaving, setMemSaving] = useState(false);

  const normalizedBase = baseUrl.replace(/\/+$/, '');

  const fetchByCode = useCallback(async (rawCode: string) => {
    const trimmed = rawCode.trim();
    if (!trimmed) {
      setError('يرجى إدخال الرمز المكون من 16 حرفاً ورقماً لعرض المخزن والذاكرة');
      setItems(null);
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const [filesRes, memRes] = await Promise.all([
        fetch(`/api/esp32/songs?key=${encodeURIComponent(trimmed)}`),
        fetch(`/api/ai/memory?key=${encodeURIComponent(trimmed)}`),
      ]);
      const body = (await filesRes.json().catch(() => ({}))) as Partial<SharedPlaylistResponse>;
      if (!filesRes.ok || !body.ok || !Array.isArray(body.songs)) {
        throw new Error(
          filesRes.status === 401
            ? 'الرمز غير صحيح أو انتهت صلاحيته. تأكد من إدخال الرمز الصحيح المكون من 16 حرفاً ورقماً.'
            : body.error || 'تعذر جلب الملفات بهذا الرمز'
        );
      }

      setActiveCode(trimmed);
      setItems(body.songs);

      if (memRes.ok) {
        const memBody = (await memRes.json().catch(() => ({}))) as { memory?: AiMemoryEntry[] };
        setMemoryItems(Array.isArray(memBody.memory) ? memBody.memory : []);
      }
    } catch (err) {
      setItems(null);
      setMemoryItems([]);
      setError(err instanceof Error ? err.message : 'تعذر التحقق من الرمز');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (initialCode.trim()) {
      setCodeInput(initialCode.trim());
      void fetchByCode(initialCode.trim());
    }
  }, [initialCode, fetchByCode]);

  const handleLoadCurrentServerKey = async () => {
    try {
      const res = await fetch('/api/esp32/key');
      const data = (await res.json().catch(() => ({}))) as { apiKey?: string };
      if (!res.ok || !data.apiKey) throw new Error('failed');
      setCodeInput(data.apiKey);
      await fetchByCode(data.apiKey);
    } catch {
      onNotify('تعذر قراءة الرمز الحالي من الموقع', 'error');
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void fetchByCode(codeInput);
  };

  const handleAddMemory = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeCode || !memKey.trim() || !memValue.trim()) return;
    setMemSaving(true);
    try {
      const res = await fetch('/api/ai/memory', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-API-Key': activeCode,
        },
        body: JSON.stringify({ key: memKey.trim(), value: memValue.trim() }),
      });
      const body = (await res.json().catch(() => ({}))) as { entry?: AiMemoryEntry; error?: string };
      if (!res.ok || !body.entry) {
        throw new Error(body.error || 'تعذر حفظ الملاحظة في الذاكرة');
      }
      setMemoryItems((prev) => [body.entry!, ...prev.filter((m) => m.key !== body.entry!.key)]);
      setMemKey('');
      setMemValue('');
      onNotify('تم حفظ السجل في ذاكرة الذكاء الاصطناعي');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر حفظ الذاكرة', 'error');
    } finally {
      setMemSaving(false);
    }
  };

  const handleDeleteMemory = async (key: string) => {
    if (!activeCode) return;
    try {
      const res = await fetch(`/api/ai/memory/${encodeURIComponent(key)}`, {
        method: 'DELETE',
        headers: { 'X-API-Key': activeCode },
      });
      if (!res.ok) throw new Error('failed');
      setMemoryItems((prev) => prev.filter((m) => m.key !== key));
      onNotify('تم حذف السجل من الذاكرة');
    } catch {
      onNotify('تعذر حذف السجل', 'error');
    }
  };

  const handleDeleteFile = async (id: string) => {
    if (!activeCode) return;
    try {
      const res = await fetch(`/api/ai/files/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { 'X-API-Key': activeCode },
      });
      if (!res.ok) throw new Error('failed');
      setItems((prev) => (prev ? prev.filter((item) => item.id !== id) : prev));
      onNotify('تم حذف الملف من المخزن');
    } catch {
      onNotify('تعذر حذف الملف', 'error');
    }
  };

  const filteredItems = useMemo(() => {
    if (!items) return [];
    if (filterType === 'all') return items;
    return items.filter((item) => item.type === filterType);
  }, [items, filterType]);

  const counts = useMemo(() => {
    const list = items ?? [];
    let audio = 0;
    let video = 0;
    let image = 0;
    let document = 0;
    for (const item of list) {
      if (item.type === 'video') video += 1;
      else if (item.type === 'image') image += 1;
      else if (item.type === 'document') document += 1;
      else audio += 1;
    }
    return { total: list.length, audio, video, image, document };
  }, [items]);

  const handleCopy = async (key: string, text: string, label: string) => {
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopiedKey(key);
      onNotify(`تم نسخ ${label}`);
      window.setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 1800);
    } else {
      onNotify('تعذر النسخ إلى الحافظة', 'error');
    }
  };

  const typeLabel = (t: MediaType) => {
    if (t === 'video') return 'فيديو';
    if (t === 'image') return 'صورة';
    if (t === 'document') return 'ملف';
    return 'صوت';
  };

  const shareablePageUrl = activeCode
    ? `${normalizedBase}/?code=${encodeURIComponent(activeCode)}`
    : '';

  const aiApiSnippet = activeCode
    ? `# 1. رفع أي ملف (صوت، فيديو، صورة، PDF، مستند)
curl -X POST "${normalizedBase}/api/ai/upload" \\
  -H "X-API-Key: ${activeCode}" \\
  -F "file=@./myfile.png" \\
  -F "title=اسم الملف"

# 2. حفظ ملف من رابط خارجي مباشرة في المخزن
curl -X POST "${normalizedBase}/api/ai/import-url" \\
  -H "X-API-Key: ${activeCode}" \\
  -H "Content-Type: application/json" \\
  -d '{"url":"https://example.com/photo.jpg","title":"صورة"}'

# 3. عرض جميع الملفات (يمكن التصفية بـ ?type=audio|video|image|document)
curl "${normalizedBase}/api/ai/files?key=${activeCode}"

# 4. حفظ سجل في ذاكرة الذكاء الاصطناعي
curl -X POST "${normalizedBase}/api/ai/memory" \\
  -H "X-API-Key: ${activeCode}" \\
  -H "Content-Type: application/json" \\
  -d '{"key":"user_note","value":"معلومة مهمة للرجوع إليها"}'

# 5. قراءة ذاكرة الذكاء الاصطناعي
curl "${normalizedBase}/api/ai/memory?key=${activeCode}"`
    : '';

  const aiPromptText = activeCode
    ? `يمكنك استخدام المنصة كمخزن ملفات وذاكرة كاملة لك عبر رمز الوصول (${activeCode}):
- رفع ملفات/صور/فيديوهات: POST ${normalizedBase}/api/ai/upload (Header: X-API-Key: ${activeCode}, field: file أو files)
- استيراد من رابط مباشر: POST ${normalizedBase}/api/ai/import-url (JSON: { url, title })
- عرض كل الملفات والوسائط: GET ${normalizedBase}/api/ai/files?key=${activeCode}
- حذف ملف: DELETE ${normalizedBase}/api/ai/files/:id (Header: X-API-Key: ${activeCode})
- حفظ في الذاكرة: POST ${normalizedBase}/api/ai/memory (JSON: { key, value, tags? })
- قراءة الذاكرة: GET ${normalizedBase}/api/ai/memory?key=${activeCode}`
    : '';

  const fullTextList = filteredItems
    .map((item, idx) => `${idx + 1}. ${item.title} (${typeLabel(item.type)}) — ${item.url}`)
    .join('\n');

  const fullJsonText = JSON.stringify(
    {
      ok: true,
      count: filteredItems.length,
      files: filteredItems,
    },
    null,
    2
  );

  return (
    <div className="space-y-6">
      <section
        aria-labelledby="ai-viewer-heading"
        className="rounded-xl border border-[#1E2633] bg-[#10151E]"
      >
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#1E2633] px-5 py-4 sm:px-6">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#14B8A6]/15 text-[#2DD4BF]">
              <Sparkles className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h1 id="ai-viewer-heading" className="text-base font-semibold text-[#F1F5F9]">
                مخزن وذاكرة الذكاء الاصطناعي عبر رمز الـ 16 حرفاً
              </h1>
              <p className="mt-1 text-sm text-[#94A3B8]">
                أدخل الرمز لعرض كل الملفات والصوتيات والفيديوهات والصور وذاكرة الذكاء الاصطناعي مع روابط الرفع والاستلام المباشر.
              </p>
            </div>
          </div>

          {standalone && onExitStandalone ? (
            <button
              type="button"
              onClick={onExitStandalone}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-[#273244] bg-[#0A0E14] px-4 text-xs font-medium text-[#E2E8F0] transition-colors hover:border-[#2DD4BF]/60 hover:text-[#2DD4BF] whitespace-nowrap cursor-pointer"
            >
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
              <span>العودة للوحة التحكم</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleLoadCurrentServerKey()}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-[#273244] bg-[#0A0E14] px-4 text-xs font-medium text-[#E2E8F0] transition-colors hover:border-[#2DD4BF]/60 hover:text-[#2DD4BF] whitespace-nowrap cursor-pointer"
            >
              <KeyRound className="h-3.5 w-3.5 text-[#2DD4BF]" aria-hidden="true" />
              <span>استخدام رمز الموقع الحالي</span>
            </button>
          )}
        </div>

        <div className="space-y-4 p-5 sm:p-6">
          <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-3 sm:flex-row">
            <div className="relative flex-1">
              <KeyRound
                className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]"
                aria-hidden="true"
              />
              <label htmlFor="ai-code-input" className="sr-only">
                الرمز المكون من 16 حرف ورقم
              </label>
              <input
                id="ai-code-input"
                type="text"
                dir="ltr"
                maxLength={64}
                autoComplete="off"
                value={codeInput}
                onChange={(e) => {
                  setCodeInput(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="أدخل رمز الـ 16 حرف ورقم..."
                className="min-h-[46px] w-full rounded-lg border border-[#273244] bg-[#0A0E14] pr-10 pl-4 text-left font-mono text-base tracking-[0.12em] text-[#2DD4BF] placeholder:font-sans placeholder:tracking-normal placeholder:text-sm placeholder:text-[#64748B] transition-colors focus:border-[#2DD4BF]"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-lg bg-[#2DD4BF] px-6 text-sm font-semibold text-[#042F2E] transition-colors hover:bg-[#5EEAD4] disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>جارٍ جلب المخزن...</span>
                </>
              ) : (
                <span>عرض المخزن والذاكرة</span>
              )}
            </button>
          </form>

          {error && (
            <div
              role="alert"
              className="rounded-lg border border-[#7F1D1D] bg-[#2C0B0E]/60 px-4 py-3 text-xs leading-relaxed text-[#FECACA]"
            >
              {error}
            </div>
          )}

          {activeCode && items !== null && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#1E2633] bg-[#0A0E14] px-4 py-3 text-xs">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[#94A3B8]">
                <span>رابط صفحة المخزن:</span>
                <code dir="ltr" className="font-mono text-[#E2E8F0] select-all">
                  {shareablePageUrl}
                </code>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleCopy('share-url', shareablePageUrl, 'رابط الصفحة')}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-[#273244] px-3 text-xs font-medium text-[#E2E8F0] hover:border-[#2DD4BF]/60 hover:text-[#2DD4BF] whitespace-nowrap cursor-pointer"
                >
                  {copiedKey === 'share-url' ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-[#2DD4BF]" aria-hidden="true" />
                      <span className="text-[#2DD4BF]">تم النسخ</span>
                    </>
                  ) : (
                    <>
                      <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>نسخ الرابط</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopy('ai-prompt', aiPromptText, 'تعليمات الذكاء الاصطناعي')}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md bg-[#14B8A6]/15 px-3 text-xs font-medium text-[#2DD4BF] hover:bg-[#14B8A6]/25 whitespace-nowrap cursor-pointer"
                >
                  {copiedKey === 'ai-prompt' ? (
                    <>
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>تم نسخ التعليمات</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>نسخ تعليمات الربط للذكاء الاصطناعي</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          )}
        </div>
      </section>

      {items !== null && (
        <>
          <UnifiedJsonCard
            baseUrl={normalizedBase}
            apiKey={activeCode}
            defaultExpanded={false}
            compact
            onNotify={onNotify}
          />

          <section
            aria-labelledby="ai-list-heading"
            className="rounded-xl border border-[#1E2633] bg-[#10151E]"
          >
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#1E2633] px-5 py-4 sm:px-6">
              <div>
                <h2 id="ai-list-heading" className="text-base font-semibold text-[#F1F5F9]">
                  الملفات والوسائط المخزّنة
                </h2>
                <p className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-[#94A3B8] tabular-nums">
                  <span>الكل: {counts.total}</span>
                  <span aria-hidden="true">·</span>
                  <span>صوت: {counts.audio}</span>
                  <span aria-hidden="true">·</span>
                  <span>فيديو: {counts.video}</span>
                  <span aria-hidden="true">·</span>
                  <span>صور: {counts.image}</span>
                  <span aria-hidden="true">·</span>
                  <span>ملفات: {counts.document}</span>
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="flex flex-wrap items-center rounded-lg border border-[#273244] bg-[#0A0E14] p-0.5 text-xs">
                  {(
                    [
                      { id: 'all', label: 'الكل' },
                      { id: 'audio', label: 'صوتيات' },
                      { id: 'video', label: 'فيديوهات' },
                      { id: 'image', label: 'صور' },
                      { id: 'document', label: 'ملفات' },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setFilterType(tab.id)}
                      className={`min-h-[32px] rounded-md px-2.5 font-medium transition-colors whitespace-nowrap cursor-pointer ${
                        filterType === tab.id
                          ? 'bg-[#14B8A6]/20 text-[#2DD4BF]'
                          : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                {filteredItems.length > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={() => void handleCopy('copy-text', fullTextList, 'القائمة كنص')}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#273244] bg-[#0A0E14] px-3 text-xs font-medium text-[#E2E8F0] hover:border-[#2DD4BF]/60 hover:text-[#2DD4BF] whitespace-nowrap cursor-pointer"
                    >
                      <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{copiedKey === 'copy-text' ? 'تم النسخ' : 'نص'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCopy('copy-json', fullJsonText, 'القائمة بصيغة JSON')}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#273244] bg-[#0A0E14] px-3 text-xs font-medium text-[#E2E8F0] hover:border-[#2DD4BF]/60 hover:text-[#2DD4BF] whitespace-nowrap cursor-pointer"
                    >
                      <FileJson className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{copiedKey === 'copy-json' ? 'تم النسخ' : 'JSON'}</span>
                    </button>
                  </>
                )}
              </div>
            </div>

            {filteredItems.length === 0 ? (
              <div className="px-6 py-12 text-center text-sm text-[#94A3B8]">
                لا توجد ملفات في هذا القسم حالياً. يمكنك الرفع من الموقع أو مباشرة عبر نقطة /api/ai/upload.
              </div>
            ) : (
              <ul className="divide-y divide-[#1E2633]">
                {filteredItems.map((item, idx) => (
                  <li
                    key={item.id}
                    className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6"
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      {item.type === 'image' && (
                        <button
                          type="button"
                          onClick={() => setPreviewImage(item)}
                          className="h-11 w-11 shrink-0 overflow-hidden rounded-lg border border-[#273244] bg-[#0A0E14] cursor-pointer"
                          aria-label={`معاينة صورة ${item.title}`}
                        >
                          <img
                            src={item.url}
                            alt={item.title}
                            className="h-full w-full object-cover"
                            loading="lazy"
                          />
                        </button>
                      )}
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="font-mono text-xs text-[#64748B] tabular-nums">
                            {idx + 1}.
                          </span>
                          <span className="truncate text-sm font-semibold text-[#F1F5F9]">
                            {item.title}
                          </span>
                          <span aria-hidden="true" className="text-[#475569]">
                            ·
                          </span>
                          <span className="text-xs text-[#94A3B8]">{typeLabel(item.type)}</span>
                          {typeof item.size === 'number' && item.size > 0 && (
                            <>
                              <span aria-hidden="true" className="text-[#475569]">
                                ·
                              </span>
                              <span className="text-xs text-[#94A3B8] tabular-nums">
                                {formatBytes(item.size)}
                              </span>
                            </>
                          )}
                        </div>
                        <div
                          dir="ltr"
                          className="overflow-x-auto text-left font-mono text-xs text-[#94A3B8] select-all"
                        >
                          {item.url}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {(item.type === 'audio' || item.type === 'video') && (
                        <button
                          type="button"
                          onClick={() => onPlayById(item.id, item.url, item.title, item.type)}
                          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#14B8A6]/15 px-3 text-xs font-medium text-[#2DD4BF] hover:bg-[#14B8A6]/25 whitespace-nowrap cursor-pointer"
                        >
                          <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                          <span>تشغيل</span>
                        </button>
                      )}
                      {item.type === 'image' && (
                        <button
                          type="button"
                          onClick={() => setPreviewImage(item)}
                          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#14B8A6]/15 px-3 text-xs font-medium text-[#2DD4BF] hover:bg-[#14B8A6]/25 whitespace-nowrap cursor-pointer"
                        >
                          <ImageIcon className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>عرض</span>
                        </button>
                      )}
                      <a
                        href={item.downloadUrl || `${item.url}?download=1`}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#273244] px-3 text-xs font-medium text-[#E2E8F0] hover:border-[#2DD4BF]/60 hover:text-[#2DD4BF] whitespace-nowrap"
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>تحميل</span>
                      </a>
                      <button
                        type="button"
                        onClick={() => void handleCopy(`url-${item.id}`, item.url, `رابط "${item.title}"`)}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#273244] px-3 text-xs font-medium text-[#E2E8F0] hover:border-[#2DD4BF]/60 hover:text-[#2DD4BF] whitespace-nowrap cursor-pointer"
                      >
                        {copiedKey === `url-${item.id}` ? (
                          <Check className="h-3.5 w-3.5 text-[#2DD4BF]" aria-hidden="true" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteFile(item.id)}
                        aria-label={`حذف ${item.title}`}
                        className="inline-flex h-[36px] w-[36px] items-center justify-center rounded-lg border border-[#273244] text-[#94A3B8] hover:border-[#7F1D1D] hover:text-[#FCA5A5] cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* AI Key-Value Memory Section */}
          <section
            aria-labelledby="ai-memory-heading"
            className="rounded-xl border border-[#1E2633] bg-[#10151E]"
          >
            <div className="flex items-center gap-3 border-b border-[#1E2633] px-5 py-4 sm:px-6">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#14B8A6]/15 text-[#2DD4BF]">
                <Brain className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <h2 id="ai-memory-heading" className="text-base font-semibold text-[#F1F5F9]">
                  ذاكرة الذكاء الاصطناعي (مفاتيح ونصوص محفوظة)
                </h2>
                <p className="mt-0.5 text-xs text-[#94A3B8]">
                  مساحة لحفظ واسترجاع الملاحظات أو البيانات المنظمة للذكاء الاصطناعي عبر /api/ai/memory
                </p>
              </div>
            </div>

            <div className="space-y-4 p-5 sm:p-6">
              <form onSubmit={handleAddMemory} className="grid grid-cols-1 gap-3 md:grid-cols-12">
                <input
                  type="text"
                  value={memKey}
                  disabled={memSaving}
                  onChange={(e) => setMemKey(e.target.value)}
                  placeholder="المفتاح (مثال: last_summary)"
                  className="min-h-[42px] rounded-lg border border-[#273244] bg-[#0A0E14] px-3 text-sm text-[#F1F5F9] placeholder:text-[#64748B] focus:border-[#2DD4BF] md:col-span-4"
                />
                <input
                  type="text"
                  value={memValue}
                  disabled={memSaving}
                  onChange={(e) => setMemValue(e.target.value)}
                  placeholder="القيمة أو المعلومة التي تريد حفظها للذكاء الاصطناعي"
                  className="min-h-[42px] rounded-lg border border-[#273244] bg-[#0A0E14] px-3 text-sm text-[#F1F5F9] placeholder:text-[#64748B] focus:border-[#2DD4BF] md:col-span-6"
                />
                <button
                  type="submit"
                  disabled={memSaving || !memKey.trim() || !memValue.trim()}
                  className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg bg-[#2DD4BF] px-4 text-xs font-semibold text-[#042F2E] hover:bg-[#5EEAD4] disabled:opacity-50 whitespace-nowrap md:col-span-2 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>حفظ</span>
                </button>
              </form>

              {memoryItems.length > 0 && (
                <ul className="divide-y divide-[#1E2633] rounded-lg border border-[#1E2633] bg-[#0A0E14]">
                  {memoryItems.map((entry) => (
                    <li key={entry.key} className="flex items-start justify-between gap-3 px-4 py-3">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="font-mono text-xs font-semibold text-[#2DD4BF]" dir="ltr">
                          {entry.key}
                        </div>
                        <p className="whitespace-pre-wrap break-words text-xs leading-6 text-[#CBD5E1]">
                          {entry.value}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleDeleteMemory(entry.key)}
                        aria-label={`حذف ${entry.key}`}
                        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[#94A3B8] hover:bg-[#7F1D1D]/30 hover:text-[#FCA5A5] cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>

          {/* Ready-to-use AI API examples */}
          <section className="rounded-xl border border-[#1E2633] bg-[#10151E]">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1E2633] px-5 py-4 sm:px-6">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#F1F5F9]">
                <Code2 className="h-4 w-4 text-[#2DD4BF]" aria-hidden="true" />
                <span>أوامر API للذكاء الاصطناعي (رفع · استلام · عرض · ذاكرة)</span>
              </div>
              <button
                type="button"
                onClick={() => void handleCopy('ai-curl', aiApiSnippet, 'أوامر API')}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-[#273244] px-3 text-xs font-medium text-[#E2E8F0] hover:border-[#2DD4BF]/60 hover:text-[#2DD4BF] whitespace-nowrap cursor-pointer"
              >
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{copiedKey === 'ai-curl' ? 'تم النسخ' : 'نسخ الأوامر'}</span>
              </button>
            </div>
            <div className="p-5 sm:p-6">
              <pre
                dir="ltr"
                className="overflow-x-auto rounded-lg border border-[#1E2633] bg-[#070A0F] p-4 text-left font-mono text-xs leading-6 text-[#CBD5E1]"
              >
                <code>{aiApiSnippet}</code>
              </pre>
            </div>
          </section>
        </>
      )}

      {previewImage && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          onClick={() => setPreviewImage(null)}
        >
          <div
            className="max-h-[88vh] max-w-4xl overflow-hidden rounded-xl border border-[#2B3748] bg-[#0B0F16]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-4 border-b border-[#1E2633] px-4 py-3">
              <span className="truncate text-sm font-semibold text-[#F1F5F9]">
                {previewImage.title}
              </span>
              <button
                type="button"
                onClick={() => setPreviewImage(null)}
                className="rounded-md border border-[#273244] px-3 py-1 text-xs text-[#E2E8F0] hover:border-[#2DD4BF]/60 hover:text-[#2DD4BF] cursor-pointer"
              >
                إغلاق
              </button>
            </div>
            <img
              src={previewImage.url}
              alt={previewImage.title}
              className="block max-h-[75vh] w-auto max-w-full object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
}
