import { useState } from 'react';
import {
  CheckCircle2,
  Cloud,
  CloudDownload,
  CloudUpload,
  Database,
  ExternalLink,
  Globe2,
  Loader2,
  LogIn,
  LogOut,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { useFirebase } from '../contexts/FirebaseContext';
import { getQuotaUpgradeUrl, isQuotaExceededError } from '../lib/firebase';
import { isAppOwnerUser } from '../lib/firestoreSync';

interface CloudStoragePanelProps {
  localSongsCount: number;
  cloudSongsCount: number | null;
  cloudMemoryCount: number | null;
  lastSyncAt: string | null;
  syncing: boolean;
  loadingCloud: boolean;
  onSyncNow: () => Promise<void>;
  onPullFromCloud: () => Promise<void>;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

export function CloudStoragePanel({
  localSongsCount,
  cloudSongsCount,
  cloudMemoryCount,
  lastSyncAt,
  syncing,
  loadingCloud,
  onSyncNow,
  onPullFromCloud,
  onNotify,
}: CloudStoragePanelProps) {
  const {
    user,
    authReady,
    signingIn,
    connected,
    authError,
    projectId,
    databaseId,
    signInWithGoogle,
    signOutUser,
    recheckConnection,
  } = useFirebase();
  const [checkingConn, setCheckingConn] = useState(false);
  const [quotaUrl, setQuotaUrl] = useState<string | null>(null);
  const isOwner = isAppOwnerUser(user);

  const handleSignIn = async () => {
    setQuotaUrl(null);
    try {
      await signInWithGoogle();
      onNotify('تم تسجيل الدخول بحساب Google');
    } catch (err) {
      if (isQuotaExceededError(err)) {
        setQuotaUrl(getQuotaUpgradeUrl());
        onNotify('تم تجاوز الحصة اليومية المجانية لـ Firestore. تتجدد تلقائياً غداً.', 'error');
        return;
      }
      onNotify('تعذر إتمام تسجيل الدخول بحساب Google', 'error');
    }
  };

  const handleSignOut = async () => {
    try {
      await signOutUser();
      onNotify('تم تسجيل الخروج');
    } catch {
      onNotify('تعذر تسجيل الخروج حالياً', 'error');
    }
  };

  const handleCheck = async () => {
    setCheckingConn(true);
    try {
      const ok = await recheckConnection();
      onNotify(
        ok ? 'الاتصال بقاعدة البيانات السحابية Firebase Firestore يعمل بنجاح' : 'تعذر الوصول إلى Firestore حالياً',
        ok ? 'success' : 'error'
      );
    } finally {
      setCheckingConn(false);
    }
  };

  if (!authReady) {
    return (
      <div className="flex items-center justify-center gap-2 rounded-xl border border-[#1E2633] bg-[#10151E] py-16 text-sm text-[#94A3B8]">
        <Loader2 className="h-4 w-4 animate-spin text-[#2DD4BF]" aria-hidden="true" />
        <span>جارٍ الاتصال بـ Firebase Firestore...</span>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header & Connection Card */}
      <section className="rounded-xl border border-[#1E2633] bg-[#10151E] p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#14B8A6]/15 text-[#2DD4BF]">
              <Database className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-semibold text-[#F8FAFC]">
                المكتبة السحابية المشتركة — Firebase Firestore
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-[#94A3B8]">
                مربوطة بحساب المالك وتظهر تلقائياً لجميع الزوار والمستخدمين بدون الحاجة لتسجيل الدخول، مع حماية التعديل والحذف لحساب المالك فقط.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void handleCheck()}
            disabled={checkingConn}
            className="inline-flex min-h-[38px] shrink-0 items-center justify-center gap-2 rounded-lg border border-[#273244] bg-[#0A0E14] px-3.5 text-xs font-medium text-[#E2E8F0] transition-colors hover:border-[#2DD4BF]/60 hover:text-[#2DD4BF] disabled:opacity-60 cursor-pointer"
          >
            {checkingConn ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>فحص الاتصال</span>
          </button>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-lg border border-[#1E2633] bg-[#0A0E14] p-3.5">
            <div className="text-[11px] text-[#94A3B8]">حالة الخادم السحابي</div>
            <div className="mt-1.5 flex items-center gap-2 text-sm font-semibold text-[#F1F5F9]">
              <CheckCircle2
                className={`h-4 w-4 ${connected === false ? 'text-rose-400' : 'text-[#2DD4BF]'}`}
                aria-hidden="true"
              />
              <span>{connected === false ? 'غير متصل' : 'متصل وجاهز'}</span>
            </div>
          </div>

          <div className="rounded-lg border border-[#1E2633] bg-[#0A0E14] p-3.5">
            <div className="text-[11px] text-[#94A3B8]">معرّف المشروع</div>
            <div dir="ltr" className="mt-1.5 truncate text-right font-mono text-xs text-[#E2E8F0]">
              {projectId}
            </div>
          </div>

          <div className="rounded-lg border border-[#1E2633] bg-[#0A0E14] p-3.5">
            <div className="text-[11px] text-[#94A3B8]">قاعدة Firestore</div>
            <div dir="ltr" className="mt-1.5 truncate text-right font-mono text-xs text-[#E2E8F0]">
              {databaseId}
            </div>
          </div>
        </div>
      </section>

      {/* Public Library Summary (visible to ALL visitors without sign-in) */}
      <section className="rounded-xl border border-[#1E2633] bg-[#10151E] p-5 sm:p-6 space-y-4">
        <div className="flex items-center gap-2 text-sm font-semibold text-[#F8FAFC]">
          <Globe2 className="h-4 w-4 text-[#2DD4BF]" aria-hidden="true" />
          <span>حالة المكتبة العامة لجميع الزوار (بدون تسجيل دخول)</span>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-lg border border-[#1E2633] bg-[#0A0E14] p-3.5">
            <div className="text-[11px] text-[#94A3B8]">السجلات المحلية</div>
            <div className="mt-1 text-xl font-bold text-[#F8FAFC]">{localSongsCount}</div>
          </div>
          <div className="rounded-lg border border-[#1E2633] bg-[#0A0E14] p-3.5">
            <div className="text-[11px] text-[#94A3B8]">السجلات المنشورة للجميع</div>
            <div className="mt-1 text-xl font-bold text-[#2DD4BF]">
              {cloudSongsCount === null ? '—' : cloudSongsCount}
            </div>
          </div>
          <div className="rounded-lg border border-[#1E2633] bg-[#0A0E14] p-3.5">
            <div className="text-[11px] text-[#94A3B8]">ذاكرة الذكاء المنشورة</div>
            <div className="mt-1 text-xl font-bold text-[#E2E8F0]">
              {cloudMemoryCount === null ? '—' : cloudMemoryCount}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => void onPullFromCloud()}
            disabled={loadingCloud}
            className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg border border-[#273244] bg-[#0A0E14] px-5 text-xs sm:text-sm font-medium text-[#E2E8F0] transition-colors hover:border-[#2DD4BF]/60 hover:text-[#2DD4BF] disabled:opacity-60 cursor-pointer"
          >
            {loadingCloud ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <CloudDownload className="h-4 w-4" aria-hidden="true" />
            )}
            <span>تحديث القائمة من السحابة</span>
          </button>
          {lastSyncAt && (
            <span className="text-xs text-[#94A3B8]">
              آخر تحديث: {new Date(lastSyncAt).toLocaleTimeString('ar-EG')}
            </span>
          )}
        </div>
      </section>

      {/* Owner-only Publishing Controls */}
      {!user ? (
        <section className="rounded-xl border border-[#1E2633] bg-[#10151E] p-6 sm:p-8 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[#14B8A6]/15 text-[#2DD4BF]">
            <ShieldCheck className="h-6 w-6" aria-hidden="true" />
          </div>
          <h3 className="mt-4 text-base font-semibold text-[#F8FAFC]">
            إدارة ونشر المكتبة (للمالك فقط)
          </h3>
          <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-[#94A3B8]">
            الزوار لا يحتاجون لتسجيل الدخول للاستماع وتصفح المكتبة العامة. سجّل الدخول بحساب المالك فقط لنشر أو تعديل أو مزامنة البيانات على Firebase Firestore للجميع.
          </p>
          {authError && (
            <p className="mx-auto mt-3 max-w-md rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              {authError}
            </p>
          )}
          <button
            type="button"
            onClick={() => void handleSignIn()}
            disabled={signingIn}
            className="mt-5 inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#2DD4BF] px-6 text-sm font-semibold text-[#042F2E] transition-colors hover:bg-[#5EEAD4] disabled:opacity-60 cursor-pointer"
          >
            {signingIn ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <LogIn className="h-4 w-4" aria-hidden="true" />
            )}
            <span>دخول المالك باستخدام Google</span>
          </button>
        </section>
      ) : (
        <section className="rounded-xl border border-[#1E2633] bg-[#10151E] p-5 sm:p-6 space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-[#1E2633] pb-4">
            <div className="flex items-center gap-3 min-w-0">
              {user.photoURL ? (
                <img
                  src={user.photoURL}
                  alt={user.displayName || 'حساب Google'}
                  className="h-10 w-10 rounded-full border border-[#273244] object-cover"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[#14B8A6]/15 text-sm font-semibold text-[#2DD4BF]">
                  {(user.displayName || user.email || 'U').slice(0, 1).toUpperCase()}
                </div>
              )}
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold text-[#F8FAFC]">
                  {user.displayName || 'حساب Google'}
                  {isOwner && (
                    <span className="mr-2 rounded bg-[#14B8A6]/15 px-1.5 py-0.5 text-[10px] font-medium text-[#2DD4BF]">
                      المالك
                    </span>
                  )}
                </div>
                <div dir="ltr" className="truncate text-right text-xs text-[#94A3B8]">
                  {user.email}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-[#273244] bg-[#0A0E14] px-3.5 text-xs font-medium text-[#CBD5E1] transition-colors hover:border-rose-500/50 hover:text-rose-300 cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>تسجيل الخروج</span>
            </button>
          </div>

          {isOwner ? (
            <button
              type="button"
              onClick={() => void onSyncNow()}
              disabled={syncing}
              className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg bg-[#2DD4BF] px-5 text-xs sm:text-sm font-semibold text-[#042F2E] transition-colors hover:bg-[#5EEAD4] disabled:opacity-60 cursor-pointer"
            >
              {syncing ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <CloudUpload className="h-4 w-4" aria-hidden="true" />
              )}
              <span>نشر ومزامنة المكتبة لكل المستخدمين الآن</span>
            </button>
          ) : (
            <p className="rounded-lg border border-amber-500/25 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200">
              أنت مسجّل بحساب غير حساب المالك. يمكنك تصفح المكتبة العامة بحرية، لكن النشر والتعديل مخصص لحساب المالك فقط.
            </p>
          )}

          {quotaUrl && (
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs text-amber-200">
              تم بلوغ الحصة اليومية المجانية لـ Firestore.{' '}
              <a
                href={quotaUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 underline hover:text-white"
              >
                <span>إدارة الحصة</span>
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
            </div>
          )}
        </section>
      )}

      {/* Honest Storage Explanation */}
      <div className="rounded-lg border border-[#1E2633] bg-[#0A0E14] p-4 flex items-start gap-2.5 text-xs leading-relaxed text-[#94A3B8]">
        <Cloud className="h-4 w-4 shrink-0 mt-0.5 text-[#2DD4BF]" aria-hidden="true" />
        <p>
          تُحفظ بيانات المكتبة (الأسماء، الروابط، المفضلة، الملاحظات، الترتيب) وذاكرة الذكاء الاصطناعي بشكل دائم في{' '}
          <strong className="text-[#E2E8F0]">Firebase Firestore</strong> المجاني وتُعرض لكل الزوار بدون تسجيل دخول. أما ملفات الصوت والفيديو والصور الخام الكبيرة فتبقى على خادم التطبيق لأن حد المستند في Firestore هو 1 ميجابايت، ورفعها مباشرة على <strong className="text-[#E2E8F0]">Firebase Storage</strong> يتطلب ترقية المشروع إلى باقة Blaze (فوترة).
        </p>
      </div>
    </div>
  );
}
