import React, { useState, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { RotateCw, Sun, Moon, X, Minus, Square, LogOut, ShieldAlert, Database } from 'lucide-react';
import { useTheme } from './ThemeContext';
import { clearStoredUser, getStoredUser } from '../../api/session';
import { getSystemSettings, runBackupNow } from '../../api/settings/systemSettingsApi';

const electron = window.require ? window.require('electron') : null;
const ipcRenderer = electron ? electron.ipcRenderer : null;

function unwrap(res) {
  return res?.data && !Array.isArray(res.data) ? res.data : res;
}

function parseBackupSettings(raw) {
  if (!raw) return {};
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(raw) || {};
  } catch {
    return {};
  }
}

function hoursSince(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return Math.max(0, (Date.now() - d.getTime()) / 3600000);
}

function formatDateTime(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  try {
    return d.toLocaleString('ar-IQ', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return d.toISOString();
  }
}

function relativeAr(hours) {
  if (hours === null) return '';
  if (hours < 1) return 'منذ أقل من ساعة';
  if (hours < 24) return `منذ ${Math.floor(hours)} ساعة`;
  return `منذ ${Math.floor(hours / 24)} يوم`;
}

const EXIT_INITIAL = {
  open: false,
  backing: false,
  error: '',
  info: null, // { path, lastAt, loadFailed }
};

export default function Header() {
  const [time, setTime] = useState('');
  const [date, setDate] = useState('');
  const { theme, currentThemeKey, toggleTheme, updateAppearance } = useTheme();

  // شعار المحل واسمه (من إعدادات النظام)
  const [brand, setBrand] = useState({ logo: '', name: '' });

  // نافذة تنبيه النسخ الاحتياطي عند الإغلاق
  const [exitState, setExitState] = useState(EXIT_INITIAL);
  const [checkingExit, setCheckingExit] = useState(false);

  useEffect(() => {
    const updateClock = () => {
      const now = new Date();
      setTime(now.toLocaleTimeString('en-US', { hour12: true }));
      setDate(
        now.toLocaleDateString('ar-IQ', {
          weekday: 'long',
          year: 'numeric',
          month: 'long',
          day: 'numeric',
        })
      );
    };
    updateClock();
    const interval = setInterval(updateClock, 1000);
    return () => clearInterval(interval);
  }, []);

  // تحميل الشعار مرة واحدة + الاستماع لتحديثه من صفحة الإعدادات
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = unwrap(await getSystemSettings());
        const s = res?.settings;
        if (!cancelled && s) {
          setBrand({ logo: s.logo_data || '', name: s.project_name || '' });
          updateAppearance(s);
        }
      } catch {
        // الشعار اختياري؛ تجاهل أي خطأ
      }
    })();

    const onUpdated = (e) => {
      cancelled = true;
      const d = e?.detail || {};
      setBrand({ logo: d.logo_data || '', name: d.project_name || '' });
    };
    window.addEventListener('system-settings-updated', onUpdated);
    return () => {
      cancelled = true;
      window.removeEventListener('system-settings-updated', onUpdated);
    };
  }, [updateAppearance]);

  const handleMinimize = () => ipcRenderer?.send('window-min');
  const handleMaximize = () => ipcRenderer?.send('window-max');
  const doCloseWindow = () => ipcRenderer?.send('window-close');

  // زر X: نفحص الإعدادات أولاً، وإذا كان التنبيه مفعلاً نعرض النافذة وإلا نغلق مباشرة
  const handleClose = async () => {
    if (!ipcRenderer || checkingExit || exitState.open) return;
    setCheckingExit(true);
    try {
      const res = unwrap(await getSystemSettings());
      const s = res?.settings || {};
      const backup = parseBackupSettings(s.backup_settings);
      if (backup.remind_on_exit === false) {
        doCloseWindow();
        return;
      }
      setExitState({
        ...EXIT_INITIAL,
        open: true,
        info: { path: s.backup_path || '', lastAt: s.last_backup_at || '', loadFailed: false },
      });
    } catch {
      // تعذر قراءة الإعدادات: نعرض تنبيهاً عاماً ولا نمنع المستخدم من الإغلاق
      setExitState({ ...EXIT_INITIAL, open: true, info: { path: '', lastAt: '', loadFailed: true } });
    } finally {
      setCheckingExit(false);
    }
  };

  const cancelExit = useCallback(() => {
    setExitState((prev) => (prev.backing ? prev : EXIT_INITIAL));
  }, []);

  const backupThenClose = async () => {
    if (exitState.backing) return;
    setExitState((prev) => ({ ...prev, backing: true, error: '' }));
    try {
      const res = unwrap(await runBackupNow());
      if (res?.success === false) {
        throw new Error(res?.message || 'فشل النسخ الاحتياطي.');
      }
      doCloseWindow();
    } catch (err) {
      setExitState((prev) => ({
        ...prev,
        backing: false,
        error: err?.message || 'فشل النسخ الاحتياطي.',
      }));
    }
  };

  // Esc = إلغاء الإغلاق
  useEffect(() => {
    if (!exitState.open) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') cancelExit();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [exitState.open, cancelExit]);

  const isDark = currentThemeKey === 'dark';

  const [isRefreshing, setIsRefreshing] = useState(false);

  const handleRefreshData = () => {
    if (isRefreshing) return; // منع الضغط المتكرر أثناء الدوران
    setIsRefreshing(true);

    // الانتظار لمدة 3 ثوانٍ (3000 ملي ثانية) ثم عمل إعادة تحميل شاملة للنظام
    setTimeout(() => {
      window.location.reload();
    }, 3000);
  };

  const handleLogout = () => {
    // حذف بيانات الجلسة عبر دالة الـ session المخصصة
    clearStoredUser();

    // مسح أي قيم مخزنة احتياطياً في الـ localStorage
    localStorage.removeItem('token');
    localStorage.removeItem('userRole');

    // إعادة تحميل التطبيق ليعود تلقائياً إلى صفحة الـ Login
    window.location.reload();
  };

  const storedData = (typeof getStoredUser === 'function' ? getStoredUser() : null) || {};
  const user = storedData.user || storedData;

  const userName =
    user.full_name || user.name || user.username || localStorage.getItem('userName') || 'مستخدم النظام';
  const userRole = String(
    user.role_name || user.role || localStorage.getItem('userRole') || 'cashier'
  ).toLowerCase();

  const roleLabels = {
    admin: 'مدير النظام · صلاحية كاملة',
    manager: 'مشرف مبيعات ومخازن',
    cashier: 'كاشير · نقطة بيع',
    storekeeper: 'أمين مخزن',
  };

  const roleDisplay = roleLabels[userRole] || user.role_name || userRole;
  const greeting = new Date().getHours() < 12 ? 'صباح الخير' : 'مساء الخير';

  // معلومات نافذة الإغلاق
  const info = exitState.info;
  const lastAge = info ? hoursSince(info.lastAt) : null;
  const hasPath = Boolean(info?.path);
  const isStale = lastAge === null || lastAge > 24;

  return (
    <>
      <header
        className={`h-[65px] ${theme.bgHeader} border-b ${theme.border} text-white flex items-center justify-between px-5 select-none transition-colors duration-200 shadow-sm`}
        dir="ltr"
      >
        {/* 1. أزرار التحكم بالنافذة وأزرار الأدوات (يسار الشاشة) */}
        <div className="flex items-center gap-2.5" style={{ WebkitAppRegion: 'no-drag' }}>
          {/* أزرار النافذة الزجاجية المتناسقة مع الهيدر */}
          <div className="flex items-center gap-1 bg-white/5 border border-white/10 p-1 rounded-xl shadow-sm">
            <button
              onClick={handleClose}
              disabled={checkingExit}
              className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-300 hover:text-white hover:bg-red-500 transition-all duration-150"
              title="إغلاق"
            >
              <X className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={handleMaximize}
              className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-300 hover:text-white hover:bg-white/10 transition-all duration-150"
              title="تكبير/تصغير"
            >
              <Square className="w-3 h-3" />
            </button>
            <button
              onClick={handleMinimize}
              className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-300 hover:text-white hover:bg-white/10 transition-all duration-150"
              title="تصغير"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={handleLogout}
              className="w-7 h-7 rounded-lg flex items-center justify-center text-rose-400 hover:text-white hover:bg-rose-600 transition-all duration-150 cursor-pointer"
              title="تسجيل الخروج"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="h-5 w-[1px] bg-white/10 mx-1"></div>

          {/* زر التحديث */}
          <button
            onClick={handleRefreshData}
            disabled={isRefreshing}
            className="w-9 h-9 rounded-xl bg-white/5 border border-white/10 text-slate-300 hover:bg-white/10 hover:text-white flex items-center justify-center transition shadow-sm active:scale-95"
            title="إعادة تشغيل النظام بالكامل"
          >
            <RotateCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin text-indigo-400' : ''}`} />
          </button>

          {/* زر تبديل الثيم */}
          <button
            onClick={() => toggleTheme()}
            className="w-9 h-9 rounded-xl bg-white/5 border border-white/10 text-slate-300 hover:bg-white/10 hover:text-white flex items-center justify-center transition shadow-sm"
            title={isDark ? 'التبديل إلى الثيم الفاتح' : 'التبديل إلى الثيم الداكن'}
          >
            {isDark ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-indigo-300" />}
          </button>
        </div>

        {/* 2. الساعة والتاريخ في المنتصف (متناسقة بزجاجية ناعمة) */}
        <div className="flex flex-col items-center bg-white/5 border border-white/10 px-6 py-1.5 rounded-xl shadow-inner">
          <span className="text-sm font-bold tracking-wider font-mono text-emerald-400">{time}</span>
          <span className="text-[10px] text-slate-300 font-medium">{date}</span>
        </div>

        {/* 3. اسم المستخدم وصلاحيته + شعار المحل (يمين الشاشة) */}
        <div className="flex items-center gap-3.5" style={{ WebkitAppRegion: 'no-drag' }}>
          <div className="text-right">
            <span className="text-sm font-bold block text-white">
              {greeting}، {userName}
            </span>
            <span className="text-[10px] text-slate-300">
              {roleDisplay} <span className="text-emerald-400 font-mono">({userRole})</span>
            </span>
          </div>

          {/* {brand.logo && (
            <img
              src={brand.logo}
              alt={brand.name || 'شعار'}
              title={brand.name || ''}
              className="h-10 max-w-[120px] rounded-lg bg-white/5 border border-white/10 p-1 object-contain"
            />
          )} */}
        </div>
      </header>

      {/* نافذة تنبيه النسخ الاحتياطي قبل الإغلاق */}
      {exitState.open &&
        createPortal(
          <div
            dir="rtl"
            className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4"
            onClick={cancelExit}
          >
            <div
              role="alertdialog"
              aria-modal="true"
              aria-labelledby="exit-backup-title"
              className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 text-slate-800 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
                  <ShieldAlert className="h-6 w-6" />
                </span>
                <div>
                  <h2 id="exit-backup-title" className="text-base font-black text-slate-900">
                    قبل إغلاق النظام
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">
                    يُنصح بأخذ نسخة احتياطية من قاعدة البيانات قبل الخروج حتى لا تفقد بياناتك عند أي
                    عطل مفاجئ.
                  </p>
                </div>
              </div>

              <div className="mt-4 space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
                {info?.loadFailed ? (
                  <div className="font-bold text-amber-700">
                    تعذر قراءة إعدادات النسخ الاحتياطي من السيرفر.
                  </div>
                ) : (
                  <>
                    <div className="flex items-start justify-between gap-3">
                      <span className="shrink-0 font-bold text-slate-500">مسار الحفظ</span>
                      {hasPath ? (
                        <span className="break-all text-left font-mono text-[11px] font-bold text-slate-800" dir="ltr">
                          {info.path}
                        </span>
                      ) : (
                        <span className="font-bold text-rose-600">غير محدد (حدده من الإعدادات)</span>
                      )}
                    </div>
                    <div className="flex items-start justify-between gap-3">
                      <span className="shrink-0 font-bold text-slate-500">آخر نسخة</span>
                      {info?.lastAt ? (
                        <span className={`font-bold ${isStale ? 'text-amber-700' : 'text-emerald-700'}`}>
                          {formatDateTime(info.lastAt)} ({relativeAr(lastAge)})
                        </span>
                      ) : (
                        <span className="font-bold text-amber-700">لم تؤخذ نسخة بعد</span>
                      )}
                    </div>
                  </>
                )}
              </div>

              {exitState.error && (
                <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700">
                  {exitState.error}
                </div>
              )}

              <div className="mt-5 flex flex-col gap-2">
                <button
                  type="button"
                  disabled={exitState.backing || !hasPath}
                  onClick={backupThenClose}
                  className="flex h-11 items-center justify-center gap-2 rounded-xl bg-teal-700 text-sm font-bold text-white transition hover:bg-teal-800 disabled:opacity-50"
                >
                  <Database className="h-4 w-4" />
                  <span>
                    {exitState.backing ? 'جارٍ أخذ النسخة... لا تغلق الجهاز' : 'أخذ نسخة احتياطية ثم إغلاق'}
                  </span>
                </button>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={exitState.backing}
                    onClick={cancelExit}
                    className="h-10 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    إلغاء (البقاء في النظام)
                  </button>
                  <button
                    type="button"
                    disabled={exitState.backing}
                    onClick={doCloseWindow}
                    className="h-10 rounded-xl border border-rose-200 bg-rose-50 text-xs font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                  >
                    إغلاق بدون نسخ
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
