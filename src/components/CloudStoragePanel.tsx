import {
  CheckCircle2,
  Cloud,
  Database,
  HardDrive,
  Loader2,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import type { CloudStats } from '../types';
import { formatBytes } from '../utils/audio';

interface CloudStoragePanelProps {
  localSongsCount: number;
  stats: CloudStats | null;
  loading: boolean;
  onRefresh: () => Promise<void> | void;
}

export function CloudStoragePanel({
  localSongsCount,
  stats,
  loading,
  onRefresh,
}: CloudStoragePanelProps) {
  const databaseConnected = stats?.database.connected ?? false;
  const storageConfigured = stats?.storage.configured ?? false;
  const filesCount = stats?.storage.filesCount ?? null;
  const totalBytes = stats?.storage.totalBytes ?? null;
  const memoryCount = stats?.database.memoryCount ?? null;

  return (
    <div className="space-y-5">
      <section className="rounded-xl border border-[#1E2633] bg-[#10151E] p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#14B8A6]/15 text-[#2DD4BF]">
              <Cloud className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-[#F8FAFC] sm:text-lg">
                التخزين السحابي الدائم — Neon + Vercel Blob
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-[#94A3B8]">
                قاعدة البيانات والملفات كلها على استضافة Vercel السحابية الدائمة، ولا شيء يُحفظ على
                قرص الخادم المؤقت.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void onRefresh()}
            disabled={loading}
            className="inline-flex min-h-[38px] shrink-0 cursor-pointer items-center justify-center gap-2 rounded-lg border border-[#273244] bg-[#0A0E14] px-3.5 text-xs font-medium text-[#E2E8F0] transition-colors hover:border-[#2DD4BF]/60 hover:text-[#2DD4BF] disabled:opacity-60"
          >
            {loading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>فحص الاتصال</span>
          </button>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-lg border border-[#1E2633] bg-[#0A0E14] p-3.5">
            <div className="flex items-center gap-1.5 text-[11px] text-[#94A3B8]">
              <Database className="h-3.5 w-3.5" aria-hidden="true" />
              <span>قاعدة البيانات (Neon Postgres)</span>
            </div>
            <div className="mt-1.5 flex items-center gap-2 text-sm font-semibold text-[#F1F5F9]">
              {databaseConnected ? (
                <CheckCircle2 className="h-4 w-4 text-[#2DD4BF]" aria-hidden="true" />
              ) : (
                <XCircle className="h-4 w-4 text-rose-400" aria-hidden="true" />
              )}
              <span>{databaseConnected ? 'متصلة وجاهزة' : stats ? 'غير متصلة' : 'بانتظار الفحص'}</span>
            </div>
          </div>

          <div className="rounded-lg border border-[#1E2633] bg-[#0A0E14] p-3.5">
            <div className="flex items-center gap-1.5 text-[11px] text-[#94A3B8]">
              <Cloud className="h-3.5 w-3.5" aria-hidden="true" />
              <span>تخزين الملفات (Vercel Blob)</span>
            </div>
            <div className="mt-1.5 flex items-center gap-2 text-sm font-semibold text-[#F1F5F9]">
              {storageConfigured ? (
                <CheckCircle2 className="h-4 w-4 text-[#2DD4BF]" aria-hidden="true" />
              ) : (
                <XCircle className="h-4 w-4 text-rose-400" aria-hidden="true" />
              )}
              <span>{storageConfigured ? 'متاح ودائم' : stats ? 'غير مهيأ' : 'بانتظار الفحص'}</span>
            </div>
          </div>

          <div className="rounded-lg border border-[#1E2633] bg-[#0A0E14] p-3.5">
            <div className="text-[11px] text-[#94A3B8]">آخر فحص</div>
            <div className="mt-1.5 text-sm font-semibold text-[#F1F5F9]">
              {stats ? new Date(stats.checkedAt).toLocaleTimeString('ar-EG') : '—'}
            </div>
          </div>
        </div>
      </section>

      <section className="space-y-4 rounded-xl border border-[#1E2633] bg-[#10151E] p-5 sm:p-6">
        <div className="flex items-center gap-2 text-sm font-semibold text-[#F8FAFC]">
          <HardDrive className="h-4 w-4 text-[#2DD4BF]" aria-hidden="true" />
          <span>محتويات المكتبة المحفوظة سحابياً</span>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
          <div className="rounded-lg border border-[#1E2633] bg-[#0A0E14] p-3.5">
            <div className="text-[11px] text-[#94A3B8]">ملفات الوسائط في السحابة</div>
            <div className="mt-1 text-xl font-bold text-[#2DD4BF]">{filesCount === null ? '—' : filesCount}</div>
          </div>
          <div className="rounded-lg border border-[#1E2633] bg-[#0A0E14] p-3.5">
            <div className="text-[11px] text-[#94A3B8]">الحجم الإجمالي المحفوظ</div>
            <div className="mt-1 text-xl font-bold text-[#F8FAFC]">
              {totalBytes === null ? '—' : formatBytes(totalBytes)}
            </div>
          </div>
          <div className="rounded-lg border border-[#1E2633] bg-[#0A0E14] p-3.5">
            <div className="text-[11px] text-[#94A3B8]">سجلات الوسائط في قاعدة البيانات</div>
            <div className="mt-1 text-xl font-bold text-[#F8FAFC]">{localSongsCount}</div>
          </div>
          <div className="rounded-lg border border-[#1E2633] bg-[#0A0E14] p-3.5">
            <div className="text-[11px] text-[#94A3B8]">عناصر ذاكرة الذكاء</div>
            <div className="mt-1 text-xl font-bold text-[#E2E8F0]">{memoryCount === null ? '—' : memoryCount}</div>
          </div>
        </div>
      </section>

      <div className="flex items-start gap-2.5 rounded-lg border border-[#1E2633] bg-[#0A0E14] p-4 text-xs leading-relaxed text-[#94A3B8]">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#2DD4BF]" aria-hidden="true" />
        <p>
          تُحفظ الملفات الصوتية والفيديو والصور والمستندات في{' '}
          <strong className="text-[#E2E8F0]">Vercel Blob</strong>، وتُحفظ سجلات المكتبة (العناوين،
          الروابط، المفضلة، الملاحظات، الترتيب) وذاكرة الذكاء الاصطناعي ومفتاح ESP32 في{' '}
          <strong className="text-[#E2E8F0]">قاعدة بيانات Neon Postgres</strong>. تبقى البيانات
          متاحة لجميع الزوار وجميع أجهزة ESP32 باستمرار دون الحاجة لأي تسجيل دخول، ولا تُفقد عند
          إعادة تشغيل الخادم أو النشر.
        </p>
      </div>
    </div>
  );
}
