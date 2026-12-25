import { useState } from 'react';
import type { FormEvent } from 'react';
import { Copy, Play, Search, Shuffle } from 'lucide-react';
import type { MediaType, SearchTestResult } from '../types';
import { copyToClipboard } from '../utils/audio';

interface VoiceSearchTesterProps {
  onPlayById: (
    id: string,
    fallbackUrl?: string,
    fallbackTitle?: string,
    fallbackMediaType?: MediaType
  ) => void;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

export function VoiceSearchTester({ onPlayById, onNotify }: VoiceSearchTesterProps) {
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [lastEndpoint, setLastEndpoint] = useState<string | null>(null);
  const [result, setResult] = useState<SearchTestResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const runSearch = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) {
      setError('اكتب اسم أغنية أو كلمة كما ينطقها المستخدم');
      return;
    }

    setLoading(true);
    setError(null);
    const endpoint = `/api/search?q=${encodeURIComponent(trimmed)}`;
    setLastEndpoint(endpoint);

    try {
      const res = await fetch(`${endpoint}&debug=1`);
      if (!res.ok) throw new Error('تعذر تنفيذ البحث');
      const data = (await res.json()) as SearchTestResult;
      setResult(data);
    } catch {
      setError('تعذر الاتصال بخدمة البحث الآن');
      setResult(null);
    } finally {
      setLoading(false);
    }
  };

  const runRandom = async () => {
    setLoading(true);
    setError(null);
    setLastEndpoint('/api/random');

    try {
      const res = await fetch('/api/random');
      if (!res.ok) throw new Error('تعذر جلب مقطع عشوائي');
      const data = (await res.json()) as SearchTestResult;
      setResult(data);
    } catch {
      setError('تعذر الاتصال بخدمة الاختيار العشوائي');
      setResult(null);
    } finally {
      setLoading(false);
    }
  };

  const espJsonPreview = result
    ? JSON.stringify(
        result.found
          ? {
              found: true,
              id: result.id,
              title: result.title,
              url: result.url,
            }
          : { found: false },
        null,
        2
      )
    : null;

  const handleCopyJson = async () => {
    if (!espJsonPreview) return;
    const ok = await copyToClipboard(espJsonPreview);
    if (ok) onNotify('تم نسخ استجابة JSON');
  };

  return (
    <section
      id="tester"
      aria-labelledby="tester-heading"
      className="rounded-xl border border-[#1F2937] bg-[#11161F]"
    >
      <div className="border-b border-[#1F2937] px-5 py-4 sm:px-6">
        <h2 id="tester-heading" className="text-base font-semibold text-[#F1F5F9]">
          محاكي البحث الصوتي للذكاء الاصطناعي
        </h2>
        <p className="mt-1 text-sm text-[#94A3B8]">
          جرّب نطق اسم أغنية مع إزالة الهمزات أو أخطاء إملائية بسيطة لترى ما تستقبله قطعة ESP32 تماماً.
        </p>
      </div>

      <div className="space-y-4 p-5 sm:p-6">
        <form onSubmit={runSearch} className="flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]"
              aria-hidden="true"
            />
            <label htmlFor="esp-voice-query" className="sr-only">
              عبارة البحث الصوتي
            </label>
            <input
              id="esp-voice-query"
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="مثال: سوره الفاتحه أو فيروز حبيتك..."
              className="min-h-[44px] w-full rounded-lg border border-[#263244] bg-[#0B0F16] pr-10 pl-4 text-sm text-[#F1F5F9] placeholder:text-[#64748B] transition-colors focus:border-[#2DD4BF]"
            />
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="submit"
              disabled={loading}
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-lg bg-[#2DD4BF] px-5 text-sm font-semibold text-[#042F2E] transition-colors hover:bg-[#5EEAD4] disabled:opacity-60 whitespace-nowrap sm:flex-none cursor-pointer"
            >
              <span>{loading ? 'جارٍ البحث...' : 'بحث ذكي'}</span>
            </button>

            <button
              type="button"
              onClick={runRandom}
              disabled={loading}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-[#263244] bg-[#0B0F16] px-4 text-sm font-medium text-[#E2E8F0] transition-colors hover:border-[#2DD4BF]/60 hover:text-[#2DD4BF] disabled:opacity-60 whitespace-nowrap cursor-pointer"
            >
              <Shuffle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>عشوائي</span>
            </button>
          </div>
        </form>

        {error && (
          <p role="alert" className="text-xs font-medium text-[#FCA5A5]">
            {error}
          </p>
        )}

        {result && espJsonPreview && (
          <div className="rounded-lg border border-[#1F2937] bg-[#0B0F16]">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1F2937] px-4 py-3">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                <span className={result.found ? 'font-semibold text-[#2DD4BF]' : 'font-semibold text-[#FCA5A5]'}>
                  {result.found ? 'تم العثور على تطابق' : 'لا يوجد تطابق'}
                </span>
                {lastEndpoint && (
                  <>
                    <span className="text-[#475569]" aria-hidden="true">
                      ·
                    </span>
                    <span dir="ltr" className="font-mono text-[#94A3B8]">
                      GET {lastEndpoint}
                    </span>
                  </>
                )}
                {typeof result.score === 'number' && result.found && (
                  <>
                    <span className="text-[#475569]" aria-hidden="true">
                      ·
                    </span>
                    <span className="text-[#94A3B8] tabular-nums">
                      نسبة التشابه {Math.round(result.score * 100)}%
                    </span>
                  </>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {result.found && result.id && (
                  <button
                    type="button"
                    onClick={() => onPlayById(result.id!, result.url, result.title, result.mediaType)}
                    className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md bg-[#14B8A6]/15 px-3 py-1 text-xs font-medium text-[#2DD4BF] transition-colors hover:bg-[#14B8A6]/25 whitespace-nowrap cursor-pointer"
                  >
                    <Play className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>تشغيل النتيجة</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleCopyJson}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md border border-[#263244] px-3 py-1 text-xs font-medium text-[#CBD5E1] transition-colors hover:border-[#2DD4BF]/60 hover:text-[#2DD4BF] whitespace-nowrap cursor-pointer"
                >
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>نسخ JSON</span>
                </button>
              </div>
            </div>

            <pre
              dir="ltr"
              className="overflow-x-auto p-4 text-left font-mono text-xs leading-6 text-[#CBD5E1]"
            >
              <code>{espJsonPreview}</code>
            </pre>
          </div>
        )}
      </div>
    </section>
  );
}
