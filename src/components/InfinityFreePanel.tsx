import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import {
  Activity,
  AlertTriangle,
  Check,
  CheckCircle2,
  Cloud,
  Copy,
  Database,
  Download,
  FileCode2,
  HardDrive,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  MinusCircle,
  RefreshCw,
  Server,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { copyToClipboard } from '../utils/audio';

export interface StorageStatusData {
  provider: 'infinityfree';
  configured: boolean;
  connected: boolean;
  dbMode: 'bridge' | 'mysql' | 'unconfigured';
  mediaMode: 'ftp' | 'bridge' | 'local';
  bridgeUrlSet: boolean;
  bridgeSecretSet: boolean;
  mysqlHostSet: boolean;
  mysqlDbSet: boolean;
  mysqlUserSet: boolean;
  mysqlPasswordSet: boolean;
  ftpConfigured: boolean;
  dbHostDisplay: string | null;
  dbNameDisplay: string | null;
  lastCheckedAt: string | null;
  lastSyncAt: string | null;
  lastError: string | null;
  remoteFilesCount: number | null;
  remoteMemoryCount: number | null;
  localFilesCount?: number;
  localMemoryCount?: number;
  localTotalSize?: number;
  missingEnvVars: string[];
  envPresence?: Record<string, boolean>;
}

interface DiagnosticCheckItem {
  id: string;
  label: string;
  status: 'pass' | 'warn' | 'fail' | 'skipped';
  latencyMs?: number;
  message: string;
  details?: string;
}

interface DiagnosticsReport {
  ok: boolean;
  checkedAt: string;
  dbMode: 'bridge' | 'mysql' | 'unconfigured';
  mediaMode: 'ftp' | 'bridge' | 'local';
  checks: DiagnosticCheckItem[];
  envPresence: Record<string, boolean>;
  status?: StorageStatusData;
}

interface AdminAuthStatus {
  configured: boolean;
  source: 'env' | 'claimed' | 'none';
  authenticated: boolean;
}

interface InfinityFreePanelProps {
  adminToken: string | null;
  onAdminTokenChange: (token: string | null) => void;
  status: StorageStatusData | null;
  syncing: boolean;
  testing: boolean;
  onTest: () => Promise<void>;
  onSync: () => Promise<void>;
  onRefreshStatus: () => Promise<void>;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

const DB_MODE_LABELS: Record<StorageStatusData['dbMode'], string> = {
  bridge: 'جسر PHP API (موصى به لـ InfinityFree المجاني)',
  mysql: 'اتصال MySQL مباشر',
  unconfigured: 'بانتظار ضبط بيانات الاتصال',
};

const MEDIA_MODE_LABELS: Record<StorageStatusData['mediaMode'], string> = {
  ftp: 'FTP دائم على InfinityFree',
  bridge: 'مجلد uploads عبر api.php على InfinityFree',
  local: 'ذاكرة مؤقتة محلية (بانتظار الربط)',
};

const BRIDGE_ENV_VARS = [
  { name: 'INFINITYFREE_BRIDGE_URL', desc: 'رابط ملف api.php بعد رفعه على htdocs' },
  { name: 'INFINITYFREE_BRIDGE_SECRET', desc: 'مفتاح سري مشترك بين الخادم وملف config.php' },
];

const MYSQL_ENV_VARS = [
  { name: 'INFINITYFREE_DB_HOST', desc: 'اسم مضيف MySQL (مثل sql202.infinityfree.com)' },
  { name: 'INFINITYFREE_DB_PORT', desc: 'منفذ MySQL (الافتراضي 3306)' },
  { name: 'INFINITYFREE_DB_NAME', desc: 'اسم قاعدة البيانات' },
  { name: 'INFINITYFREE_DB_USER', desc: 'اسم مستخدم قاعدة البيانات' },
  { name: 'INFINITYFREE_DB_PASSWORD', desc: 'كلمة مرور قاعدة البيانات' },
];

const FTP_ENV_VARS = [
  { name: 'INFINITYFREE_FTP_HOST', desc: 'مضيف FTP (مثل ftpupload.net)' },
  { name: 'INFINITYFREE_FTP_USER', desc: 'اسم مستخدم FTP' },
  { name: 'INFINITYFREE_FTP_PASSWORD', desc: 'كلمة مرور FTP' },
  { name: 'INFINITYFREE_FTP_DIR', desc: 'مجلد الحفظ (الافتراضي /htdocs/uploads)' },
];

const ENV_TEMPLATES: Record<'bridge' | 'mysql' | 'ftp', string> = {
  bridge: `INFINITYFREE_BRIDGE_URL=https://yourdomain.com/api.php\nINFINITYFREE_BRIDGE_SECRET=CHANGE_ME_STRONG_SECRET`,
  mysql: `INFINITYFREE_DB_HOST=sqlXXX.infinityfree.com\nINFINITYFREE_DB_PORT=3306\nINFINITYFREE_DB_NAME=if0_XXXXXXXX_DATA\nINFINITYFREE_DB_USER=if0_XXXXXXXX\nINFINITYFREE_DB_PASSWORD=YOUR_DATABASE_PASSWORD`,
  ftp: `INFINITYFREE_FTP_HOST=ftpupload.net\nINFINITYFREE_FTP_PORT=21\nINFINITYFREE_FTP_USER=if0_XXXXXXXX\nINFINITYFREE_FTP_PASSWORD=YOUR_FTP_PASSWORD\nINFINITYFREE_FTP_DIR=/htdocs/uploads`,
};

export function InfinityFreePanel({
  adminToken,
  onAdminTokenChange,
  status,
  syncing,
  testing,
  onTest,
  onSync,
  onRefreshStatus,
  onNotify,
}: InfinityFreePanelProps) {
  const [adminStatus, setAdminStatus] = useState<AdminAuthStatus | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [passwordInput, setPasswordInput] = useState('');
  const [confirmInput, setConfirmInput] = useState('');

  const [showChangePassword, setShowChangePassword] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [changingPassword, setChangingPassword] = useState(false);

  const [activeGuide, setActiveGuide] = useState<'bridge' | 'mysql' | 'ftp'>('bridge');
  const [runningSuite, setRunningSuite] = useState(false);
  const [suiteReport, setSuiteReport] = useState<DiagnosticsReport | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const loadAdminStatus = useCallback(async () => {
    setAuthLoading(true);
    try {
      const res = await fetch('/api/admin/status', {
        headers: adminToken ? { Authorization: `Bearer ${adminToken}` } : undefined,
      });
      if (!res.ok) throw new Error('failed');
      const data = (await res.json()) as AdminAuthStatus;
      setAdminStatus(data);
      if (adminToken && !data.authenticated) {
        onAdminTokenChange(null);
      }
    } catch {
      setAdminStatus(null);
    } finally {
      setAuthLoading(false);
    }
  }, [adminToken, onAdminTokenChange]);

  useEffect(() => {
    void loadAdminStatus();
  }, [loadAdminStatus]);

  const handleFirstRunSetup = async (e: FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    if (passwordInput.trim().length < 8) {
      setAuthError('يجب ألا تقل كلمة مرور الأدمن عن 8 خانات.');
      return;
    }
    if (passwordInput !== confirmInput) {
      setAuthError('كلمتا المرور غير متطابقتين.');
      return;
    }
    setAuthSubmitting(true);
    try {
      const res = await fetch('/api/admin/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: passwordInput }),
      });
      const data = (await res.json()) as { ok?: boolean; token?: string; error?: string };
      if (!res.ok || !data.token) {
        setAuthError(data.error || 'تعذر حفظ كلمة مرور الأدمن.');
        return;
      }
      setPasswordInput('');
      setConfirmInput('');
      onAdminTokenChange(data.token);
      setAdminStatus({ configured: true, source: 'claimed', authenticated: true });
      onNotify('تم تعيين كلمة مرور الأدمن وتفعيل الحماية بنجاح');
    } catch {
      setAuthError('تعذر الاتصال بالخادم حالياً.');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    if (!passwordInput) {
      setAuthError('يرجى إدخال كلمة مرور الأدمن.');
      return;
    }
    setAuthSubmitting(true);
    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: passwordInput }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        token?: string;
        source?: 'env' | 'claimed' | 'none';
        error?: string;
      };
      if (!res.ok || !data.token) {
        setAuthError(data.error || 'كلمة مرور الأدمن غير صحيحة.');
        return;
      }
      setPasswordInput('');
      onAdminTokenChange(data.token);
      setAdminStatus({
        configured: true,
        source: data.source || adminStatus?.source || 'claimed',
        authenticated: true,
      });
      onNotify('تم فتح صفحة إعدادات InfinityFree');
    } catch {
      setAuthError('تعذر الاتصال بالخادم حالياً.');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleLogout = async () => {
    const token = adminToken;
    onAdminTokenChange(null);
    setSuiteReport(null);
    setShowChangePassword(false);
    if (token) {
      await fetch('/api/admin/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => {});
    }
    setAdminStatus((prev) => (prev ? { ...prev, authenticated: false } : prev));
    onNotify('تم قفل صفحة InfinityFree وتسجيل الخروج');
  };

  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    if (!adminToken) return;
    if (newPassword.trim().length < 8) {
      onNotify('يجب ألا تقل كلمة المرور الجديدة عن 8 خانات', 'error');
      return;
    }
    setChangingPassword(true);
    try {
      const res = await fetch('/api/admin/change-password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = (await res.json()) as { ok?: boolean; message?: string; error?: string };
      if (!res.ok || !data.ok) {
        onNotify(data.error || 'تعذر تغيير كلمة المرور', 'error');
        return;
      }
      setCurrentPassword('');
      setNewPassword('');
      setShowChangePassword(false);
      onNotify(data.message || 'تم تغيير كلمة مرور الأدمن بنجاح');
    } catch {
      onNotify('تعذر الاتصال بالخادم لتغيير كلمة المرور', 'error');
    } finally {
      setChangingPassword(false);
    }
  };

  const handleDownloadBridgeFile = async (filename: string) => {
    if (!adminToken) return;
    try {
      const res = await fetch(`/api/infinityfree/bridge/${encodeURIComponent(filename)}`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (res.status === 401) {
        onAdminTokenChange(null);
        onNotify('انتهت جلسة الأدمن. يرجى تسجيل الدخول مجدداً', 'error');
        return;
      }
      if (!res.ok) {
        onNotify('تعذر تحميل الملف حالياً', 'error');
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      onNotify(`تم تحميل ${filename}`);
    } catch {
      onNotify('تعذر تحميل الملف حالياً', 'error');
    }
  };

  const handleRunFullSuite = async () => {
    if (runningSuite || !adminToken) return;
    setRunningSuite(true);
    try {
      const res = await fetch('/api/storage/test-suite', {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (res.status === 401) {
        onAdminTokenChange(null);
        onNotify('انتهت جلسة الأدمن. يرجى تسجيل الدخول مجدداً', 'error');
        return;
      }
      const data = (await res.json()) as DiagnosticsReport;
      setSuiteReport(data);
      await onRefreshStatus();
    } catch {
      setSuiteReport({
        ok: false,
        checkedAt: new Date().toISOString(),
        dbMode: status?.dbMode || 'unconfigured',
        mediaMode: status?.mediaMode || 'local',
        envPresence: status?.envPresence || {},
        checks: [
          {
            id: 'network',
            label: 'تشغيل الفحص الشامل',
            status: 'fail',
            message: 'تعذر التواصل مع الخادم لتنفيذ الفحص الشامل',
          },
        ],
      });
    } finally {
      setRunningSuite(false);
    }
  };

  const handleCopy = async (id: string, text: string) => {
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1800);
    }
  };

  if (authLoading && !adminToken) {
    return (
      <div className="flex items-center justify-center gap-2 rounded-xl border border-[#1E2633] bg-[#10151E] py-16 text-sm text-[#94A3B8]">
        <Loader2 className="h-4 w-4 animate-spin text-[#2DD4BF]" aria-hidden="true" />
        <span>جارٍ التحقق من حماية الصفحة...</span>
      </div>
    );
  }

  // Admin Password Gate (First-Run Setup OR Login)
  if (!adminToken) {
    const needsSetup = adminStatus && !adminStatus.configured;
    return (
      <section className="mx-auto max-w-md rounded-2xl border border-[#1E2633] bg-[#10151E] p-6 sm:p-8">
        <div className="flex flex-col items-center text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#14B8A6]/15 text-[#2DD4BF]">
            <Lock className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="mt-4 text-lg font-semibold text-[#F8FAFC]">
            {needsSetup ? 'تعيين كلمة مرور الأدمن لأول مرة' : 'صفحة محمية — دخول الأدمن'}
          </h2>
          <p className="mt-1.5 text-xs leading-relaxed text-[#94A3B8]">
            {needsSetup
              ? 'اختر كلمة مرور قوية (8 خانات على الأقل) لحماية صفحة إعدادات InfinityFree. تُحفظ مشفّرة باستخدام scrypt على الخادم، ويُغلق الإعداد تلقائياً بعد الحفظ.'
              : 'أدخل كلمة مرور الأدمن لفتح صفحة إعدادات وفحص InfinityFree.'}
          </p>
        </div>

        <form
          onSubmit={(e) => void (needsSetup ? handleFirstRunSetup(e) : handleLogin(e))}
          className="mt-6 space-y-4"
        >
          <div>
            <label htmlFor="admin-password" className="mb-1.5 block text-xs font-medium text-[#CBD5E1]">
              كلمة مرور الأدمن
            </label>
            <input
              id="admin-password"
              type="password"
              autoComplete={needsSetup ? 'new-password' : 'current-password'}
              value={passwordInput}
              onChange={(e) => setPasswordInput(e.target.value)}
              placeholder={needsSetup ? 'أدخل كلمة مرور قوية (8 خانات فأكثر)' : 'أدخل كلمة المرور'}
              className="w-full rounded-lg border border-[#273244] bg-[#0A0E14] px-3.5 py-2.5 text-sm text-[#F8FAFC] placeholder-[#475569] focus:border-[#2DD4BF] focus:outline-none"
            />
          </div>

          {needsSetup && (
            <div>
              <label htmlFor="admin-password-confirm" className="mb-1.5 block text-xs font-medium text-[#CBD5E1]">
                تأكيد كلمة مرور الأدمن
              </label>
              <input
                id="admin-password-confirm"
                type="password"
                autoComplete="new-password"
                value={confirmInput}
                onChange={(e) => setConfirmInput(e.target.value)}
                placeholder="أعد إدخال كلمة المرور"
                className="w-full rounded-lg border border-[#273244] bg-[#0A0E14] px-3.5 py-2.5 text-sm text-[#F8FAFC] placeholder-[#475569] focus:border-[#2DD4BF] focus:outline-none"
              />
            </div>
          )}

          {authError && (
            <div className="flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-200">
              <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" aria-hidden="true" />
              <span>{authError}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={authSubmitting}
            className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg bg-[#2DD4BF] px-4 text-sm font-semibold text-[#042F2E] transition-colors hover:bg-[#5EEAD4] disabled:opacity-50 cursor-pointer"
          >
            {authSubmitting ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            )}
            <span>{needsSetup ? 'حفظ كلمة المرور وفتح الصفحة' : 'فتح الصفحة'}</span>
          </button>
        </form>
      </section>
    );
  }

  const configured = Boolean(status?.configured);
  const connected = Boolean(status?.connected);

  const envRows =
    activeGuide === 'bridge' ? BRIDGE_ENV_VARS : activeGuide === 'mysql' ? MYSQL_ENV_VARS : FTP_ENV_VARS;
  const envPresence = suiteReport?.envPresence || status?.envPresence || {};

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-[#1E2633] bg-[#10151E] p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#14B8A6]/15 text-[#2DD4BF]">
              <Cloud className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-[#F8FAFC]">
                التخزين السحابي الدائم والفحص الشامل — InfinityFree
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-[#94A3B8] sm:text-sm">
                الصفحة محمية بكلمة مرور الأدمن (جلسة آمنة في الذاكرة فقط). يمكنك هنا مراقبة حالة متغيرات الاتصال وتشغيل فحص شامل لجميع طبقات InfinityFree.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={runningSuite}
              onClick={() => void handleRunFullSuite()}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#2DD4BF] px-4 text-xs font-semibold text-[#042F2E] transition-colors hover:bg-[#5EEAD4] disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              {runningSuite ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Activity className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{runningSuite ? 'جارٍ الفحص الشامل...' : 'تشغيل الفحص الشامل لكل شيء'}</span>
            </button>

            <button
              type="button"
              disabled={testing || !status}
              onClick={() => void onTest()}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#273244] bg-[#0A0E14] px-3.5 text-xs font-medium text-[#E2E8F0] transition-colors hover:border-[#2DD4BF]/60 hover:text-[#2DD4BF] disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              {testing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>اختبار سريع</span>
            </button>

            <button
              type="button"
              disabled={syncing || !configured}
              onClick={() => void onSync()}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#273244] bg-[#0A0E14] px-3.5 text-xs font-medium text-[#E2E8F0] transition-colors hover:border-[#2DD4BF]/60 hover:text-[#2DD4BF] disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>{syncing ? 'جارٍ المزامنة...' : 'مزامنة كاملة'}</span>
            </button>

            {adminStatus?.source === 'claimed' && (
              <button
                type="button"
                onClick={() => setShowChangePassword((prev) => !prev)}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#273244] bg-[#0A0E14] px-3 text-xs font-medium text-[#CBD5E1] transition-colors hover:border-[#2DD4BF]/60 hover:text-[#2DD4BF] whitespace-nowrap cursor-pointer"
              >
                <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                <span>تغيير كلمة المرور</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => void handleLogout()}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#273244] bg-[#0A0E14] px-3 text-xs font-medium text-[#FCA5A5] transition-colors hover:border-rose-500/60 hover:bg-rose-500/10 whitespace-nowrap cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>قفل الصفحة</span>
            </button>
          </div>
        </div>

        {showChangePassword && adminStatus?.source === 'claimed' && (
          <form
            onSubmit={(e) => void handleChangePassword(e)}
            className="mt-5 grid grid-cols-1 gap-3 rounded-lg border border-[#1E2633] bg-[#0A0E14] p-4 sm:grid-cols-3"
          >
            <input
              type="password"
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="كلمة المرور الحالية"
              className="rounded-lg border border-[#273244] bg-[#0E131B] px-3 py-2 text-xs text-[#F8FAFC] placeholder-[#475569] focus:border-[#2DD4BF] focus:outline-none"
            />
            <input
              type="password"
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="كلمة المرور الجديدة (8 خانات+)"
              className="rounded-lg border border-[#273244] bg-[#0E131B] px-3 py-2 text-xs text-[#F8FAFC] placeholder-[#475569] focus:border-[#2DD4BF] focus:outline-none"
            />
            <button
              type="submit"
              disabled={changingPassword}
              className="inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-lg bg-[#2DD4BF] px-4 text-xs font-semibold text-[#042F2E] hover:bg-[#5EEAD4] disabled:opacity-50 cursor-pointer"
            >
              {changingPassword && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
              <span>تحديث كلمة المرور</span>
            </button>
          </form>
        )}

        {/* Status Grid */}
        <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg border border-[#1E2633] bg-[#0A0E14] p-4">
            <div className="flex items-center justify-between text-xs text-[#94A3B8]">
              <span>حالة الربط</span>
              {connected ? (
                <CheckCircle2 className="h-4 w-4 text-[#2DD4BF]" aria-hidden="true" />
              ) : configured ? (
                <AlertTriangle className="h-4 w-4 text-amber-400" aria-hidden="true" />
              ) : (
                <XCircle className="h-4 w-4 text-[#64748B]" aria-hidden="true" />
              )}
            </div>
            <div className="mt-2 text-sm font-semibold text-[#F1F5F9]">
              {connected ? 'متصل بنجاح' : configured ? 'مضبوط — شغّل الفحص' : 'بانتظار الإعداد'}
            </div>
          </div>

          <div className="rounded-lg border border-[#1E2633] bg-[#0A0E14] p-4">
            <div className="flex items-center justify-between text-xs text-[#94A3B8]">
              <span>وضع قاعدة البيانات</span>
              <Database className="h-4 w-4 text-[#64748B]" aria-hidden="true" />
            </div>
            <div className="mt-2 text-xs font-semibold text-[#F1F5F9] leading-5">
              {status ? DB_MODE_LABELS[status.dbMode] : 'جارٍ القراءة...'}
            </div>
          </div>

          <div className="rounded-lg border border-[#1E2633] bg-[#0A0E14] p-4">
            <div className="flex items-center justify-between text-xs text-[#94A3B8]">
              <span>تخزين الملفات والوسائط</span>
              <HardDrive className="h-4 w-4 text-[#64748B]" aria-hidden="true" />
            </div>
            <div className="mt-2 text-xs font-semibold text-[#F1F5F9] leading-5">
              {status ? MEDIA_MODE_LABELS[status.mediaMode] : 'جارٍ القراءة...'}
            </div>
          </div>

          <div className="rounded-lg border border-[#1E2633] bg-[#0A0E14] p-4">
            <div className="flex items-center justify-between text-xs text-[#94A3B8]">
              <span>الملفات السحابية / المحلية</span>
              <Server className="h-4 w-4 text-[#64748B]" aria-hidden="true" />
            </div>
            <div className="mt-2 font-mono text-sm font-semibold text-[#F1F5F9] tabular-nums">
              {status?.remoteFilesCount ?? '—'} / {status?.localFilesCount ?? 0}
            </div>
          </div>
        </div>

        {/* Full Diagnostics Report */}
        {suiteReport && (
          <div className="mt-5 rounded-xl border border-[#1E2633] bg-[#0A0E14] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1E2633] pb-3">
              <div className="flex items-center gap-2">
                {suiteReport.ok ? (
                  <CheckCircle2 className="h-4 w-4 text-[#2DD4BF]" aria-hidden="true" />
                ) : (
                  <AlertTriangle className="h-4 w-4 text-amber-400" aria-hidden="true" />
                )}
                <span className="text-sm font-semibold text-[#F1F5F9]">
                  {suiteReport.ok
                    ? 'نتيجة الفحص الشامل: كل الأنظمة الأساسية جاهزة ومتصلة'
                    : 'نتيجة الفحص الشامل: توجد إعدادات أو اتصالات تحتاج مراجعة'}
                </span>
              </div>
              <span className="font-mono text-[11px] text-[#64748B]">
                {new Date(suiteReport.checkedAt).toLocaleTimeString('ar-EG')}
              </span>
            </div>

            <div className="mt-3 space-y-2.5">
              {suiteReport.checks.map((item) => {
                const icon =
                  item.status === 'pass' ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-[#2DD4BF]" aria-hidden="true" />
                  ) : item.status === 'warn' ? (
                    <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
                  ) : item.status === 'fail' ? (
                    <XCircle className="h-4 w-4 shrink-0 text-rose-400" aria-hidden="true" />
                  ) : (
                    <MinusCircle className="h-4 w-4 shrink-0 text-[#64748B]" aria-hidden="true" />
                  );

                return (
                  <div
                    key={item.id}
                    className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-[#1E2633] bg-[#0E131B] px-3.5 py-3 text-xs"
                  >
                    <div className="flex items-start gap-2.5 min-w-0 flex-1">
                      <div className="mt-0.5">{icon}</div>
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold text-[#F1F5F9]">{item.label}</div>
                        <div className="mt-0.5 text-[#CBD5E1]">{item.message}</div>
                        {item.details && (
                          <div className="mt-1 font-mono text-[11px] text-[#64748B] break-all">
                            {item.details}
                          </div>
                        )}
                      </div>
                    </div>
                    {typeof item.latencyMs === 'number' && (
                      <span className="font-mono text-[11px] text-[#94A3B8] shrink-0 tabular-nums">
                        {item.latencyMs} ms
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {!suiteReport && status?.lastError && (
          <div className="mt-4 flex items-start gap-2.5 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs leading-relaxed text-amber-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
            <div className="flex-1">
              <p className="font-semibold text-amber-300">ملاحظة الاتصال:</p>
              <p className="mt-0.5">{status.lastError}</p>
            </div>
          </div>
        )}

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#64748B]">
          <span>
            {status?.dbHostDisplay
              ? `المضيف: ${status.dbHostDisplay}${status.dbNameDisplay ? ` · القاعدة: ${status.dbNameDisplay}` : ''}`
              : 'حالة الإعداد تُقرأ من متغيرات بيئة الخادم الآمنة (Secrets).'}
          </span>
          <button
            type="button"
            onClick={() => void onRefreshStatus()}
            className="text-[#2DD4BF] hover:underline cursor-pointer"
          >
            تحديث الحالة
          </button>
        </div>
      </section>

      {/* Secrets Presence & Safe Configuration Guide */}
      <section className="rounded-xl border border-[#1E2633] bg-[#10151E] p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <KeyRound className="mt-1 h-4 w-4 shrink-0 text-[#2DD4BF]" aria-hidden="true" />
            <div>
              <h3 className="text-base font-semibold text-[#F1F5F9]">
                حالة المفاتيح ومتغيرات الاتصال (Secrets)
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-[#94A3B8]">
                لحماية كلمات المرور والمفاتيح السرية، تُضاف القيم الفعلية في لوحة{' '}
                <strong className="text-[#E2E8F0]">Secrets</strong> بإعدادات المشروع ثم يقرؤها الخادم مباشرة ويظهر هنا حالة جاهزية كل متغير فقط.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1 rounded-lg border border-[#1E2633] bg-[#0A0E14] p-1 text-xs">
            <button
              type="button"
              onClick={() => setActiveGuide('bridge')}
              className={`rounded-md px-3 py-1.5 font-medium transition-colors cursor-pointer ${
                activeGuide === 'bridge' ? 'bg-[#14B8A6]/20 text-[#2DD4BF]' : 'text-[#94A3B8] hover:text-[#F1F5F9]'
              }`}
            >
              جسر PHP
            </button>
            <button
              type="button"
              onClick={() => setActiveGuide('mysql')}
              className={`rounded-md px-3 py-1.5 font-medium transition-colors cursor-pointer ${
                activeGuide === 'mysql' ? 'bg-[#14B8A6]/20 text-[#2DD4BF]' : 'text-[#94A3B8] hover:text-[#F1F5F9]'
              }`}
            >
              MySQL مباشر
            </button>
            <button
              type="button"
              onClick={() => setActiveGuide('ftp')}
              className={`rounded-md px-3 py-1.5 font-medium transition-colors cursor-pointer ${
                activeGuide === 'ftp' ? 'bg-[#14B8A6]/20 text-[#2DD4BF]' : 'text-[#94A3B8] hover:text-[#F1F5F9]'
              }`}
            >
              FTP للملفات
            </button>
          </div>
        </div>

        <div className="mt-4 divide-y divide-[#1E2633] rounded-lg border border-[#1E2633] bg-[#0A0E14]">
          {envRows.map((item) => {
            const isSet = Boolean(envPresence[item.name]);
            return (
              <div
                key={item.name}
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs"
              >
                <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                  <code dir="ltr" className="font-mono font-medium text-[#2DD4BF]">
                    {item.name}
                  </code>
                  <button
                    type="button"
                    onClick={() => void handleCopy(`name-${item.name}`, item.name)}
                    aria-label={`نسخ اسم المتغير ${item.name}`}
                    className="inline-flex items-center gap-1 rounded border border-[#273244] px-2 py-0.5 text-[10px] text-[#CBD5E1] hover:border-[#2DD4BF]/60 hover:text-[#2DD4BF] cursor-pointer"
                  >
                    {copiedId === `name-${item.name}` ? (
                      <>
                        <Check className="h-3 w-3 text-[#2DD4BF]" aria-hidden="true" />
                        <span className="text-[#2DD4BF]">تم</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" aria-hidden="true" />
                        <span>نسخ الاسم</span>
                      </>
                    )}
                  </button>
                  <span className="text-[#94A3B8]">{item.desc}</span>
                </div>
                <span
                  className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium shrink-0 ${
                    isSet
                      ? 'bg-[#14B8A6]/15 text-[#2DD4BF]'
                      : 'bg-[#1E2633] text-[#94A3B8]'
                  }`}
                >
                  {isSet ? (
                    <>
                      <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                      <span>مضبوط</span>
                    </>
                  ) : (
                    <span>غير مضبوط</span>
                  )}
                </span>
              </div>
            );
          })}
        </div>

        <div className="mt-4 rounded-lg border border-[#14B8A6]/25 bg-[#14B8A6]/5 p-4 text-xs leading-relaxed text-[#CBD5E1]">
          <p className="font-semibold text-[#2DD4BF]">خطوات إضافة المفاتيح بسهولة (بالترتيب):</p>
          <ol className="mt-2 list-decimal space-y-1.5 pr-5">
            <li>حمّل <code className="font-mono text-[#F1F5F9]">api.php</code> و <code className="font-mono text-[#F1F5F9]">config.php.example</code> من الأسفل، ثم غيّر اسم الثاني إلى <code className="font-mono text-[#F1F5F9]">config.php</code> وضع بداخله بيانات قاعدة بيانات InfinityFree ومفتاحاً سرياً تختاره أنت.</li>
            <li>ارفع <code className="font-mono text-[#F1F5F9]">api.php</code> و <code className="font-mono text-[#F1F5F9]">config.php</code> إلى مجلد <code className="font-mono text-[#F1F5F9]">htdocs</code> على InfinityFree، واستورد <code className="font-mono text-[#F1F5F9]">schema.sql</code> في phpMyAdmin.</li>
            <li>من إعدادات المشروع افتح قسم <strong>Secrets</strong>، واضغط <strong>نسخ الاسم</strong> بجانب كل متغير بالأعلى وألصق قيمته.</li>
            <li>ارجع هنا واضغط <strong>تشغيل الفحص الشامل لكل شيء</strong> للتأكد من نجاح الاتصال والقراءة والكتابة.</li>
          </ol>
        </div>

        <div className="mt-4 rounded-lg border border-[#1E2633] bg-[#070A0F] p-3.5">
          <div className="mb-2 flex items-center justify-between gap-2 text-xs">
            <span className="font-medium text-[#CBD5E1]">قالب الأسماء الجاهز للنسخ إلى Secrets:</span>
            <button
              type="button"
              onClick={() => void handleCopy(`tpl-${activeGuide}`, ENV_TEMPLATES[activeGuide])}
              className="inline-flex items-center gap-1 rounded border border-[#273244] px-2.5 py-1 text-[11px] text-[#E2E8F0] hover:border-[#2DD4BF]/60 hover:text-[#2DD4BF] cursor-pointer"
            >
              {copiedId === `tpl-${activeGuide}` ? (
                <>
                  <Check className="h-3 w-3 text-[#2DD4BF]" aria-hidden="true" />
                  <span className="text-[#2DD4BF]">تم النسخ</span>
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" aria-hidden="true" />
                  <span>نسخ القالب</span>
                </>
              )}
            </button>
          </div>
          <pre dir="ltr" className="overflow-x-auto text-left font-mono text-[11.5px] leading-6 text-[#94A3B8] select-all">
            <code>{ENV_TEMPLATES[activeGuide]}</code>
          </pre>
        </div>
      </section>

      {/* Download Ready Bridge Files (Protected by admin Bearer token) */}
      <section className="rounded-xl border border-[#1E2633] bg-[#10151E] p-5 sm:p-6">
        <h3 className="text-base font-semibold text-[#F1F5F9]">
          ملفات التفعيل الجاهزة للاستضافة على InfinityFree
        </h3>
        <p className="mt-1 text-xs leading-relaxed text-[#94A3B8]">
          ارفع ملف <span className="font-mono text-[#E2E8F0]">api.php</span> وملف{' '}
          <span className="font-mono text-[#E2E8F0]">config.php</span> داخل مجلد{' '}
          <span className="font-mono text-[#E2E8F0]">htdocs</span> واستورد{' '}
          <span className="font-mono text-[#E2E8F0]">schema.sql</span> داخل phpMyAdmin، ثم اضغط{' '}
          <strong className="text-[#2DD4BF]">تشغيل الفحص الشامل لكل شيء</strong> بالأعلى.
        </p>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { file: 'api.php', desc: 'جسر MySQL + رفع الملفات', icon: FileCode2 },
            { file: 'config.php.example', desc: 'قالب بيانات القاعدة الآمن', icon: KeyRound },
            { file: 'schema.sql', desc: 'جداول phpMyAdmin جاهزة', icon: Database },
            { file: 'README-AR.md', desc: 'خطوات الإعداد بالعربية', icon: Cloud },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.file}
                type="button"
                onClick={() => void handleDownloadBridgeFile(item.file)}
                className="flex items-center justify-between gap-3 rounded-lg border border-[#273244] bg-[#0A0E14] p-4 text-right transition-colors hover:border-[#2DD4BF]/60 cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Icon className="h-5 w-5 shrink-0 text-[#2DD4BF]" aria-hidden="true" />
                  <div className="min-w-0">
                    <div className="font-mono text-sm font-semibold text-[#F1F5F9]">{item.file}</div>
                    <div className="text-[11px] text-[#94A3B8] truncate">{item.desc}</div>
                  </div>
                </div>
                <Download className="h-4 w-4 shrink-0 text-[#94A3B8]" aria-hidden="true" />
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
