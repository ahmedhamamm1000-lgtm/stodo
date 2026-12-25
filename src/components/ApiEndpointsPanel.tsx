import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Code2,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Play,
  RefreshCw,
  Share2,
  Sparkles,
} from 'lucide-react';
import type { NetworkInfo } from '../types';
import { copyToClipboard } from '../utils/audio';
import { UnifiedJsonCard } from './UnifiedJsonCard';

interface ApiEndpointsPanelProps {
  baseUrl: string;
  networkInfo: NetworkInfo | null;
  onOpenAiViewer?: (code: string) => void;
  onApiKeyChange?: (apiKey: string) => void;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

interface ApiKeyState {
  apiKey: string;
  length: number;
  source: 'env' | 'generated';
  headerName: string;
}

interface EndpointDef {
  id: string;
  method: string;
  path: string;
  description: string;
}

export function ApiEndpointsPanel({
  baseUrl,
  networkInfo,
  onOpenAiViewer,
  onApiKeyChange,
  onNotify,
}: ApiEndpointsPanelProps) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [showSnippet, setShowSnippet] = useState(true);
  const [keyInfo, setKeyInfo] = useState<ApiKeyState | null>(null);
  const [keyLoading, setKeyLoading] = useState(true);
  const [showKeyText, setShowKeyText] = useState(true);
  const [confirmRegenerate, setConfirmRegenerate] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const [testLoading, setTestLoading] = useState(false);
  const [testJson, setTestJson] = useState<string | null>(null);
  const [testError, setTestError] = useState<string | null>(null);

  const normalizedBase = baseUrl.replace(/\/+$/, '');

  const loadApiKey = useCallback(async () => {
    setKeyLoading(true);
    try {
      const res = await fetch('/api/esp32/key');
      if (!res.ok) throw new Error('failed');
      const data = (await res.json()) as ApiKeyState;
      if (typeof data.apiKey === 'string') {
        setKeyInfo(data);
        onApiKeyChange?.(data.apiKey);
      }
    } catch {
      onNotify('تعذر جلب رمز API من الخادم', 'error');
    } finally {
      setKeyLoading(false);
    }
  }, [onApiKeyChange, onNotify]);

  useEffect(() => {
    void loadApiKey();
  }, [loadApiKey]);

  const handleCopy = async (key: string, text: string, label: string) => {
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopiedKey(key);
      onNotify(`تم نسخ ${label}`);
      window.setTimeout(() => {
        setCopiedKey((current) => (current === key ? null : current));
      }, 1800);
    } else {
      onNotify('تعذر النسخ إلى الحافظة', 'error');
    }
  };

  const handleRegenerateKey = async () => {
    setRegenerating(true);
    try {
      const res = await fetch('/api/esp32/key/regenerate', { method: 'POST' });
      const data = (await res.json().catch(() => ({}))) as Partial<ApiKeyState> & { error?: string };
      if (!res.ok || typeof data.apiKey !== 'string') {
        throw new Error(data.error || 'تعذر توليد رمز جديد');
      }
      setKeyInfo({
        apiKey: data.apiKey,
        length: data.length ?? data.apiKey.length,
        source: 'generated',
        headerName: data.headerName ?? 'X-API-Key',
      });
      onApiKeyChange?.(data.apiKey);
      setConfirmRegenerate(false);
      setTestJson(null);
      setShowKeyText(true);
      onNotify('تم إنشاء رمز API جديد مكون من 16 حرف ورقم');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر توليد رمز جديد', 'error');
    } finally {
      setRegenerating(false);
    }
  };

  const handleTestKeyEndpoint = async () => {
    if (!keyInfo?.apiKey) return;
    setTestLoading(true);
    setTestError(null);
    try {
      const res = await fetch('/api/esp32/songs', {
        headers: { 'X-API-Key': keyInfo.apiKey },
      });
      const body = await res.json();
      if (!res.ok) {
        throw new Error(body?.error || 'فشل التحقق من رمز API');
      }
      setTestJson(JSON.stringify(body, null, 2));
    } catch (err) {
      setTestJson(null);
      setTestError(err instanceof Error ? err.message : 'تعذر اختبار الاتصال');
    } finally {
      setTestLoading(false);
    }
  };

  const apiKeyValue = keyInfo?.apiKey || '................';
  const maskedKey = keyInfo?.apiKey
    ? `${keyInfo.apiKey.slice(0, 4)}••••••••${keyInfo.apiKey.slice(-4)}`
    : '••••••••••••••••';

  const endpoints: EndpointDef[] = [
    {
      id: 'esp32-all',
      method: 'GET',
      path: `/api/esp32/songs?key=${apiKeyValue}`,
      description: 'قائمة الأغاني والملفات كاملةً برمز API (أضف &type=audio لجلب الصوتيات فقط لـ ESP32)',
    },
    {
      id: 'esp32-search',
      method: 'GET',
      path: `/api/esp32/search?q=اسم_الأغنية&key=${apiKeyValue}`,
      description: 'بحث ذكي للأوامر الصوتية بالعربية والإنجليزية محمي برمز API',
    },
    {
      id: 'esp32-random',
      method: 'GET',
      path: `/api/esp32/random?key=${apiKeyValue}`,
      description: 'إرجاع رابط مباشر لمقطع عشوائي محمي برمز API',
    },
    {
      id: 'songs-open',
      method: 'GET',
      path: '/api/songs',
      description: 'قائمة خفيفة بصيغة JSON (id, title, url) — تدعم ?type=audio أو ?type=video',
    },
  ];

  const arduinoSnippet = `#include <WiFi.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>

const char* WIFI_SSID = "YOUR_WIFI_NAME";
const char* WIFI_PASS = "YOUR_WIFI_PASSWORD";

const char* SERVER_URL = "${normalizedBase}/api/esp32/songs";
const char* API_KEY    = "${apiKeyValue}"; // 16 حرف ورقم

void fetchAllSongs() {
  if (WiFi.status() != WL_CONNECTED) return;

  HTTPClient http;
  http.begin(SERVER_URL);
  http.addHeader("X-API-Key", API_KEY);

  int code = http.GET();
  if (code == 200) {
    String payload = http.getString();
    // متوافق مع ArduinoJson v6 (ومع v7 استبدل السطر التالي بـ: JsonDocument doc;)
    DynamicJsonDocument doc(8192);
    DeserializationError err = deserializeJson(doc, payload);
    if (!err && doc["ok"] == true) {
      int total = doc["count"];
      Serial.printf("عدد الأغاني المتاحة: %d\\n", total);

      for (JsonObject song : doc["songs"].as<JsonArray>()) {
        const char* id    = song["id"];
        const char* title = song["title"];
        const char* type  = song["type"];
        const char* url   = song["url"];
        Serial.printf("- [%s] (%s) %s => %s\\n", id, type, title, url);
      }
    }
  } else {
    Serial.printf("HTTP Error: %d\\n", code);
  }
  http.end();
}

void setup() {
  Serial.begin(115200);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  while (WiFi.status() != WL_CONNECTED) {
    delay(300);
  }
  fetchAllSongs();
}

void loop() {}`;

  const firstLocalIp = networkInfo?.localIps?.[0];

  return (
    <div className="space-y-6">
      {/* Dedicated 16-Character API Key Card */}
      <section
        aria-labelledby="api-key-heading"
        className="rounded-xl border border-[#1E2633] bg-[#10151E]"
      >
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#1E2633] px-5 py-4 sm:px-6">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#14B8A6]/15 text-[#2DD4BF]">
              <KeyRound className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h2 id="api-key-heading" className="text-base font-semibold text-[#F1F5F9]">
                رمز API الخاص بقطعة ESP32
              </h2>
              <p className="mt-1 text-sm text-[#94A3B8]">
                رمز مكون من 16 حرفاً ورقماً يعرض القائمة الكاملة لجميع الأغاني والملفات على الموقع داخل كود الـ ESP32.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={testLoading || !keyInfo?.apiKey}
            onClick={() => void handleTestKeyEndpoint()}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#2DD4BF] px-4 text-xs font-semibold text-[#042F2E] transition-colors hover:bg-[#5EEAD4] disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
            <span>{testLoading ? 'جارٍ الاختبار...' : 'اختبار جلب القائمة'}</span>
          </button>
        </div>

        <div className="space-y-4 p-5 sm:p-6">
          <div className="flex flex-col gap-3 rounded-lg border border-[#273244] bg-[#0A0E14] p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#94A3B8]">
                <span>رمز API</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{keyInfo?.length ?? 16} حرف ورقم</span>
                {keyInfo?.source === 'env' && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>مضبوط من متغيرات البيئة</span>
                  </>
                )}
              </div>
              <div
                dir="ltr"
                className="mt-1.5 font-mono text-xl font-semibold tracking-[0.14em] text-[#2DD4BF] select-all sm:text-2xl"
              >
                {keyLoading ? 'جارٍ التحميل...' : showKeyText ? apiKeyValue : maskedKey}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setShowKeyText((prev) => !prev)}
                aria-label={showKeyText ? 'إخفاء رمز API' : 'إظهار رمز API'}
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[#273244] bg-[#10151E] text-[#CBD5E1] transition-colors hover:border-[#2DD4BF]/60 hover:text-[#2DD4BF] cursor-pointer"
              >
                {showKeyText ? (
                  <EyeOff className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Eye className="h-4 w-4" aria-hidden="true" />
                )}
              </button>

              <button
                type="button"
                disabled={!keyInfo?.apiKey}
                onClick={() => void handleCopy('apikey', apiKeyValue, 'رمز API')}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-[#273244] bg-[#10151E] px-4 text-xs font-medium text-[#E2E8F0] transition-colors hover:border-[#2DD4BF]/60 hover:text-[#2DD4BF] disabled:opacity-50 whitespace-nowrap cursor-pointer"
              >
                {copiedKey === 'apikey' ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-[#2DD4BF]" aria-hidden="true" />
                    <span className="text-[#2DD4BF]">تم النسخ</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>نسخ الرمز</span>
                  </>
                )}
              </button>

              {keyInfo?.source !== 'env' &&
                (confirmRegenerate ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={regenerating}
                      onClick={() => void handleRegenerateKey()}
                      className="inline-flex min-h-[40px] items-center rounded-lg bg-[#DC2626] px-3 text-xs font-semibold text-white transition-colors hover:bg-[#EF4444] disabled:opacity-60 whitespace-nowrap cursor-pointer"
                    >
                      {regenerating ? 'جارٍ التوليد...' : 'تأكيد التغيير'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmRegenerate(false)}
                      className="inline-flex min-h-[40px] items-center rounded-lg border border-[#273244] px-3 text-xs font-medium text-[#CBD5E1] hover:text-white whitespace-nowrap cursor-pointer"
                    >
                      إلغاء
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmRegenerate(true)}
                    className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-[#273244] bg-[#10151E] px-3.5 text-xs font-medium text-[#CBD5E1] transition-colors hover:border-[#F59E0B]/60 hover:text-[#FCD34D] whitespace-nowrap cursor-pointer"
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>توليد رمز جديد</span>
                  </button>
                ))}
            </div>
          </div>

          <p className="text-xs leading-relaxed text-[#94A3B8]">
            يمكنك تمرير الرمز في ترويسة HTTP باسم{' '}
            <code dir="ltr" className="font-mono text-[#E2E8F0]">
              X-API-Key: {showKeyText ? apiKeyValue : '****************'}
            </code>{' '}
            أو مباشرة في الرابط عبر المعامل{' '}
            <code dir="ltr" className="font-mono text-[#E2E8F0]">
              ?key={showKeyText ? apiKeyValue : '****************'}
            </code>
            .
          </p>

          {keyInfo?.apiKey && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#1E2633] bg-[#0A0E14] px-4 py-3 text-xs">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="font-medium text-[#E2E8F0]">
                  رابط صفحة الذكاء الاصطناعي لعرض القائمة كاملة بهذا الرمز
                </div>
                <div dir="ltr" className="overflow-x-auto text-left font-mono text-[#94A3B8] select-all">
                  {`${normalizedBase}/?code=${showKeyText ? apiKeyValue : '****************'}`}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    void handleCopy(
                      'ai-page-link',
                      `${normalizedBase}/?code=${apiKeyValue}`,
                      'رابط صفحة الذكاء الاصطناعي'
                    )
                  }
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-[#273244] px-3 text-xs font-medium text-[#E2E8F0] hover:border-[#2DD4BF]/60 hover:text-[#2DD4BF] whitespace-nowrap cursor-pointer"
                >
                  {copiedKey === 'ai-page-link' ? (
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
                {onOpenAiViewer && (
                  <button
                    type="button"
                    onClick={() => onOpenAiViewer(keyInfo.apiKey)}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md bg-[#14B8A6]/15 px-3 text-xs font-medium text-[#2DD4BF] hover:bg-[#14B8A6]/25 whitespace-nowrap cursor-pointer"
                  >
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>معاينة صفحة العرض</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {testError && (
            <div
              role="alert"
              className="rounded-lg border border-[#7F1D1D] bg-[#2C0B0E]/60 px-4 py-3 text-xs text-[#FECACA]"
            >
              {testError}
            </div>
          )}

          {testJson && (
            <div className="rounded-lg border border-[#1E2633] bg-[#070A0F]">
              <div className="flex items-center justify-between border-b border-[#1E2633] px-4 py-2.5 text-xs text-[#94A3B8]">
                <span className="text-[#2DD4BF] font-medium">استجابة /api/esp32/songs المباشرة</span>
                <button
                  type="button"
                  onClick={() => void handleCopy('test-json', testJson, 'نتيجة JSON')}
                  className="text-xs text-[#CBD5E1] hover:text-[#2DD4BF] cursor-pointer"
                >
                  نسخ JSON
                </button>
              </div>
              <pre
                dir="ltr"
                className="max-h-64 overflow-auto p-4 text-left font-mono text-xs leading-6 text-[#CBD5E1]"
              >
                <code>{testJson}</code>
              </pre>
            </div>
          )}
        </div>
      </section>

      {/* Single Unified JSON Connection Config Card */}
      {keyInfo?.apiKey && (
        <UnifiedJsonCard
          baseUrl={normalizedBase}
          apiKey={keyInfo.apiKey}
          defaultExpanded
          onNotify={onNotify}
        />
      )}

      {/* Endpoints & Arduino Code Panel */}
      <section
        id="endpoints"
        aria-labelledby="endpoints-heading"
        className="rounded-xl border border-[#1E2633] bg-[#10151E]"
      >
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#1E2633] px-5 py-4 sm:px-6">
          <div>
            <h2 id="endpoints-heading" className="text-base font-semibold text-[#F1F5F9]">
              روابط الربط البرمجي لقطعة ESP32
            </h2>
            <p className="mt-1 text-sm text-[#94A3B8]">
              جميع الروابط تدعم البث المتدفق عبر HTTP Range Requests للتشغيل الفوري دون تحميل الملف كاملاً.
            </p>
          </div>

          <button
            type="button"
            onClick={() => setShowSnippet((prev) => !prev)}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-[#273244] bg-[#0A0E14] px-4 py-2 text-xs font-medium text-[#E2E8F0] transition-colors hover:border-[#2DD4BF]/60 hover:text-[#2DD4BF] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Code2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>كود ESP32 لعرض كل الأغاني</span>
            {showSnippet ? (
              <ChevronUp className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            )}
          </button>
        </div>

        <div className="divide-y divide-[#1E2633]">
          {endpoints.map((ep) => {
            const fullUrl = `${normalizedBase}${ep.path}`;
            const isCopied = copiedKey === ep.id;
            return (
              <div
                key={ep.id}
                className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6"
              >
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#94A3B8]">
                    <span className="font-mono font-semibold text-[#2DD4BF]" dir="ltr">
                      {ep.method}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{ep.description}</span>
                  </div>
                  <div
                    dir="ltr"
                    className="overflow-x-auto text-left font-mono text-[13px] text-[#E6EDF3] select-all"
                  >
                    {fullUrl}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => void handleCopy(ep.id, fullUrl, `رابط ${ep.path.split('?')[0]}`)}
                  className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-lg border border-[#273244] bg-[#0A0E14] px-4 py-2 text-xs font-medium text-[#E2E8F0] transition-colors hover:border-[#2DD4BF]/60 hover:text-[#2DD4BF] whitespace-nowrap shrink-0 cursor-pointer"
                  aria-label={`نسخ رابط ${ep.path}`}
                >
                  {isCopied ? (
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
            );
          })}
        </div>

        {firstLocalIp && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#1E2633] bg-[#0C1017] px-5 py-3 text-xs text-[#94A3B8] sm:px-6">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span>عنوان الشبكة المحلية (LAN):</span>
              <span dir="ltr" className="font-mono text-[#E6EDF3] tabular-nums">
                http://{firstLocalIp}:{networkInfo.port}
              </span>
            </div>
            <button
              type="button"
              onClick={() =>
                void handleCopy('lan-ip', `http://${firstLocalIp}:${networkInfo.port}`, 'العنوان المحلي')
              }
              className="text-xs font-medium text-[#2DD4BF] transition-colors hover:text-[#5EEAD4] whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copiedKey === 'lan-ip' ? 'تم النسخ' : 'نسخ العنوان المحلي'}
            </button>
          </div>
        )}

        {showSnippet && (
          <div className="border-t border-[#1E2633] bg-[#0A0E14] px-5 py-4 sm:px-6 rounded-b-xl">
            <div className="mb-3 flex items-center justify-between gap-3">
              <span className="text-xs font-medium text-[#CBD5E1]">
                كود Arduino / ESP32 جاهز لجلب وعرض جميع الأغاني باستخدام رمز API
              </span>
              <button
                type="button"
                onClick={() => void handleCopy('snippet', arduinoSnippet, 'كود ESP32')}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-[#273244] px-3 py-1.5 text-xs font-medium text-[#E2E8F0] transition-colors hover:border-[#2DD4BF]/60 hover:text-[#2DD4BF] whitespace-nowrap shrink-0 cursor-pointer"
              >
                {copiedKey === 'snippet' ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-[#2DD4BF]" aria-hidden="true" />
                    <span className="text-[#2DD4BF]">تم النسخ</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>نسخ الكود</span>
                  </>
                )}
              </button>
            </div>
            <pre
              dir="ltr"
              className="overflow-x-auto rounded-lg border border-[#1E2633] bg-[#070A0F] p-4 text-left font-mono text-xs leading-6 text-[#CBD5E1]"
            >
              <code>{arduinoSnippet}</code>
            </pre>
          </div>
        )}
      </section>
    </div>
  );
}
