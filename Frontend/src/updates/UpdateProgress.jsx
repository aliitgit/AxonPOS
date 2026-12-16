import { useEffect, useRef, useState } from 'react';
import { AlertCircle, Download, RefreshCw, X } from 'lucide-react';
import { useTheme } from '../pages/constants/ThemeContext';
import { updateStatusText, useUpdates } from './UpdateProvider';

export function UpdateBar({ percent, label }) {
  return (
    <progress
      className="block h-2 w-full overflow-hidden rounded-full accent-page-accent"
      max="100"
      value={percent ?? undefined}
      aria-label={label}
    />
  );
}

function InstallingDialog({ version, theme }) {
  const dialogRef = useRef(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog
      ref={dialogRef}
      dir="rtl"
      data-theme={theme}
      aria-labelledby="installing-update-title"
      onCancel={(event) => event.preventDefault()}
      className="themed-surface fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-sm rounded-2xl border border-page-border bg-page-panel p-7 text-page-text shadow-xl backdrop:bg-slate-950/75 backdrop:backdrop-blur-sm"
    >
      <div className="mb-5 grid size-12 place-items-center rounded-xl bg-page-accent-soft text-page-accent-text">
        <RefreshCw className="size-5 motion-safe:animate-spin" aria-hidden="true" />
      </div>
      <h2 id="installing-update-title" className="text-lg font-extrabold">{updateStatusText.installing}</h2>
      <p className="mb-5 mt-2 text-sm leading-relaxed text-page-muted">
        يجري إغلاق خدمة Axon POS بأمان. سيُفتح التطبيق تلقائياً بعد تثبيت الإصدار <bdi>{version}</bdi>.
      </p>
      <UpdateBar label="تجهيز تثبيت التحديث" />
    </dialog>
  );
}

export default function UpdateProgress() {
  const { state, check, install } = useUpdates();
  const { currentThemeKey } = useTheme();
  const [dismissedNotice, setDismissedNotice] = useState(null);

  if (state.status === 'installing') {
    return <InstallingDialog theme={currentThemeKey} version={state.version} />;
  }

  const noticeType = state.installError ? 'error' : state.ready ? 'ready' : 'download';
  const notice = `${state.version}:${noticeType}`;
  if ((!state.installError && !['available', 'downloading', 'ready'].includes(state.status)) || dismissedNotice === notice) {
    return null;
  }
  const Icon = state.installError ? AlertCircle : Download;

  return (
    <aside
      dir="rtl"
      data-theme={currentThemeKey}
      aria-label="تحديث Axon POS"
      className="themed-surface fixed bottom-4 left-4 z-50 w-[min(21rem,calc(100%-2rem))] rounded-2xl border border-page-border bg-page-panel p-4 text-page-text shadow-xl"
    >
      <div className="flex items-start gap-3">
        <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-page-accent-soft text-page-accent-text">
          <Icon className="size-5" aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-extrabold" role="status">{updateStatusText[state.status]}</p>
          <p className="mt-0.5 text-xs text-page-muted">Axon POS <bdi>{state.version}</bdi></p>
        </div>
        <button type="button" className="rounded-md p-1 text-page-muted hover:bg-page-hover" aria-label="إخفاء إشعار التحديث" onClick={() => setDismissedNotice(notice)}>
          <X className="size-4" />
        </button>
      </div>
      {state.installError && <p className="mt-3 text-xs text-page-muted">يمكنك إعادة المحاولة أو مراجعة سجل التحديثات من الإعدادات.</p>}
      {state.ready || state.installError ? (
        <button type="button" onClick={state.ready ? install : check} className="mt-4 rounded-lg bg-page-accent px-4 py-2 text-xs font-bold text-page-on-accent hover:bg-page-accent-hover">
          {state.ready ? 'تثبيت وإعادة التشغيل' : 'فحص التحديث الآن'}
        </button>
      ) : (
        <div className="mt-4 flex items-center gap-2">
          <UpdateBar percent={state.percent} label="تنزيل التحديث" />
          {state.percent != null && <bdi className="text-xs tabular-nums text-page-muted">{state.percent}%</bdi>}
        </div>
      )}
    </aside>
  );
}
