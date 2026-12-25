import { useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  FileJson,
} from 'lucide-react';
import { buildFullApiManifestJson } from '../utils/apiManifest';
import { copyToClipboard } from '../utils/audio';

interface UnifiedJsonCardProps {
  baseUrl: string;
  apiKey: string;
  defaultExpanded?: boolean;
  compact?: boolean;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

export function UnifiedJsonCard({
  baseUrl,
  apiKey,
  defaultExpanded = true,
  compact = false,
  onNotify,
}: UnifiedJsonCardProps) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const normalizedBase = baseUrl.replace(/\/+$/, '');
  const trimmedKey = apiKey.trim();

  const jsonText = useMemo(() => {
    if (!trimmedKey || !normalizedBase) return '';
    return buildFullApiManifestJson(normalizedBase, trimmedKey);
  }, [normalizedBase, trimmedKey]);

  const manifestUrl = trimmedKey
    ? `${normalizedBase}/api/ai/manifest?key=${encodeURIComponent(trimmedKey)}`
    : '';

  const handleCopy = async (id: string, value: string, label: string) => {
    if (!value) return;
    const ok = await copyToClipboard(value);
    if (ok) {
      setCopiedId(id);
      onNotify(`تم نسخ ${label}`);
      window.setTimeout(() => {
        setCopiedId((cur) => (cur === id ? null : cur));
      }, 2000);
    } else {
      onNotify('تعذر النسخ إلى الحافظة', 'error');
    }
  };

  const handleDownloadJson = () => {
    if (!jsonText) return;
    try {
      const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'mawjat-sawt-api-config.json';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      onNotify('تم تحميل ملف JSON الشامل');
    } catch {
      onNotify('تعذر تحميل ملف JSON', 'error');
    }
  };

  if (!trimmedKey) return null;

  return (
    <section
      aria-labelledby="unified-json-heading"
      className="rounded-xl border border-[#14B8A6]/35 bg-[#10151E]"
    >
      <div
        className={`flex flex-wrap items-center justify-between gap-4 px-5 py-4 sm:px-6 ${
          expanded || !compact ? 'border-b border-[#1E2633]' : ''
        }`}
      >
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#14B8A6]/15 text-[#2DD4BF]">
            <FileJson className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <h2 id="unified-json-heading" className="text-base font-semibold text-[#F1F5F9]">
              كود JSON الشامل للاتصال (كل شيء في كود واحد)
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-[#94A3B8] sm:text-sm">
              يحتوي على مفتاح الـ API وطريقة الاتصال والبحث ورفع الملفات والصور والفيديوهات والاستيراد من روابط وذاكرة الذكاء الاصطناعي بالكامل.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void handleCopy('full-json', jsonText, 'كود JSON الشامل')}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[#2DD4BF] px-4 text-xs font-semibold text-[#042F2E] transition-colors hover:bg-[#5EEAD4] whitespace-nowrap cursor-pointer"
          >
            {copiedId === 'full-json' ? (
              <>
                <Check className="h-4 w-4" aria-hidden="true" />
                <span>تم نسخ JSON الشامل</span>
              </>
            ) : (
              <>
                <Copy className="h-4 w-4" aria-hidden="true" />
                <span>نسخ كود JSON الشامل</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleDownloadJson}
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-[#273244] bg-[#0A0E14] px-3.5 text-xs font-medium text-[#E2E8F0] transition-colors hover:border-[#2DD4BF]/60 hover:text-[#2DD4BF] whitespace-nowrap cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>تحميل JSON</span>
          </button>

          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-[#273244] bg-[#0A0E14] px-3 text-xs font-medium text-[#CBD5E1] transition-colors hover:border-[#2DD4BF]/60 hover:text-[#2DD4BF] whitespace-nowrap cursor-pointer"
          >
            <span>{expanded ? 'إخفاء الكود' : 'عرض الكود'}</span>
            {expanded ? (
              <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {(!compact || expanded) && (
        <div className="space-y-3 p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#1E2633] bg-[#0A0E14] px-4 py-2.5 text-xs">
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="text-[#94A3B8]">
                رابط مباشر لجلب نفس كود JSON تلقائياً (Manifest URL):
              </div>
              <div
                dir="ltr"
                className="overflow-x-auto text-left font-mono text-[#E2E8F0] select-all"
              >
                {manifestUrl}
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleCopy('manifest-url', manifestUrl, 'رابط JSON المباشر')}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md border border-[#273244] px-3 text-xs font-medium text-[#E2E8F0] hover:border-[#2DD4BF]/60 hover:text-[#2DD4BF] whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copiedId === 'manifest-url' ? (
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
          </div>

          {expanded && (
            <pre
              dir="ltr"
              className="max-h-[420px] overflow-auto rounded-lg border border-[#1E2633] bg-[#070A0F] p-4 text-left font-mono text-[11.5px] leading-6 text-[#CBD5E1] select-all"
            >
              <code>{jsonText}</code>
            </pre>
          )}
        </div>
      )}
    </section>
  );
}
