import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Usb, RefreshCw, Power, LoaderCircle, ShieldAlert, Download } from 'lucide-react';
import { TitleBar } from '../pages/setup/SetupPage';
import ThemedPage from '../pages/constants/ThemedPage';
import { updateStatusText, useUpdates } from '../updates/UpdateProvider';

const initial = { valid: false, state: 'checking' };
const unavailable = { valid: false, state: 'unavailable' };
const LicenseContext = createContext(initial);
export function useLicense() {
  return useContext(LicenseContext);
}

const reasons = {
  checking: ['جارٍ التحقق من الترخيص', 'نبحث عن مفتاح Axon POS المتصل بهذا الجهاز.'],
  missing_usb: ['وصّل مفتاح الترخيص', 'أدخل فلاشة USB المرخّصة في هذا الجهاز لمتابعة العمل.'],
  missing_license: ['ملف الترخيص غير موجود', 'لم نجد ملف الترخيص على الفلاشة. وصّل مفتاح Axon POS الأصلي.'],
  invalid_signature: [
    'ملف الترخيص غير صالح',
    'تعذّر تأكيد توقيع الملف. وصّل المفتاح الأصلي أو راجع الدعم الفني.',
  ],
  hardware_mismatch: ['المفتاح لا يطابق الترخيص', 'وصّل الفلاشة التي صدر لها هذا الترخيص.'],
  expired: ['انتهت صلاحية الترخيص', 'راجع الدعم الفني لتجديد الترخيص ثم وصّل المفتاح المحدّث.'],
  verification_error: [
    'تعذّر التحقق من الترخيص',
    'تحقق من اتصال المفتاح وتاريخ الجهاز ووقته ثم أعد المحاولة.',
  ],
  outdated: [
    'خدمة النظام تحتاج إلى تحديث',
    'أغلق خدمة Axon POS القديمة وشغّل الإصدار المحدّث ثم أعد التحقق.',
  ],
  unavailable: ['تعذّر الاتصال بخدمة الترخيص', 'تأكد من تشغيل خدمة النظام المحلية. سيُعاد الاتصال تلقائياً.'],
};

function alertOnLoss() {
  try {
    const audio = new AudioContext();
    const tone = audio.createOscillator(),
      volume = audio.createGain();
    const now = audio.currentTime;
    tone.frequency.value = 660;
    tone.frequency.setValueAtTime(440, now + 0.16);
    volume.gain.value = 0.11;
    volume.gain.exponentialRampToValueAtTime(0.001, now + 0.5);
    tone.connect(volume).connect(audio.destination);
    tone.onended = () => void audio.close().catch(() => {});
    tone.start();
    tone.stop(now + 0.51);
    void audio.resume().catch(() => audio.close().catch(() => {}));
  } catch {
    /* The visual lock remains available on muted devices. */
  }
}

function LockScreen({ status, resuming, refresh, busy, feedback }) {
  const dialog = useRef(null);
  const retry = useRef(null);
  const { state: update, check, install } = useUpdates();
  const [title, detail] = reasons[status.state] || reasons.verification_error;
  const waiting = status.state === 'checking' || busy;
  const updating = ['checking', 'available', 'downloading', 'installing'].includes(update.status);
  const Symbol = waiting
    ? LoaderCircle
    : ['missing_usb', 'missing_license'].includes(status.state)
      ? Usb
      : ShieldAlert;
  useLayoutEffect(() => {
    const el = dialog.current;
    el.showModal();
    retry.current?.focus();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      dir="rtl"
      aria-labelledby="license-title"
      onCancel={(e) => e.preventDefault()}
      className="fixed inset-0 m-0 h-screen max-h-none w-screen max-w-none overflow-auto border-0 p-0 backdrop:bg-slate-950"
    >
      <ThemedPage as="main" className="flex min-h-screen flex-col">
        <div className="bg-slate-950 text-white">
          <TitleBar />
        </div>
        <div className="m-auto w-full max-w-lg p-4">
          <section className="rounded-2xl border border-page-border bg-page-panel p-5 shadow-sm sm:p-8">
            <div className="mb-6 flex items-center gap-4">
              <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-page-accent-soft text-page-accent-text">
                <Symbol size={28} className={waiting ? 'motion-safe:animate-spin' : ''} aria-hidden="true" />
              </span>
              <div>
                <p className="mb-1 text-xs font-bold text-page-muted">
                  ترخيص <bdi>Axon POS</bdi>
                </p>
                <h1 id="license-title" role="status" className="text-xl font-extrabold">
                  {title}
                </h1>
              </div>
            </div>
            <p className="text-sm leading-7 text-page-secondary">{detail}</p>
            {resuming && (
              <p className="mt-2 text-sm leading-7 text-page-muted">
                عملك ما زال مفتوحاً. ستعود إلى نفس الشاشة بعد التحقق.
              </p>
            )}
            <div
              className="my-5 flex items-center gap-2 rounded-xl bg-page-subtle px-3 py-3 text-xs font-semibold text-page-secondary"
              role="status"
            >
              <span className="size-2 shrink-0 rounded-full bg-page-accent motion-safe:animate-pulse" />
              {busy ? 'جارٍ إعادة التحقق…' : feedback || 'الفحص التلقائي مستمر'}
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                ref={retry}
                type="button"
                disabled={busy}
                onClick={refresh}
                className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-page-accent px-4 text-sm font-bold text-page-on-accent hover:bg-page-accent-hover disabled:opacity-60"
              >
                <RefreshCw size={16} className={busy ? 'motion-safe:animate-spin' : ''} /> إعادة التحقق
              </button>
              <button
                type="button"
                onClick={() => window.axonWindow?.close()}
                className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-page-border px-4 text-sm font-bold hover:bg-page-hover"
              >
                <Power size={16} /> إغلاق البرنامج
              </button>
            </div>
            {update.status !== 'unsupported' && (
              <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-page-border pt-4 text-xs text-page-muted">
                <span role="status">
                  {update.status === 'idle' ? (
                    <bdi>Axon POS · {update.appVersion}</bdi>
                  ) : (
                    updateStatusText[update.status]
                  )}{' '}
                  {update.percent != null && updating && <bdi>{update.percent}%</bdi>}
                </span>
                <button
                  type="button"
                  disabled={updating}
                  onClick={update.ready ? install : check}
                  className="inline-flex min-h-8 items-center gap-1.5 font-bold text-page-accent-text disabled:opacity-60"
                >
                  <Download size={14} />
                  {update.ready ? 'تثبيت وإعادة التشغيل' : 'فحص التحديثات'}
                </button>
              </div>
            )}
          </section>
        </div>
      </ThemedPage>
    </dialog>
  );
}

export default function LicenseGate({ children, ready = true }) {
  const { state: update } = useUpdates();
  const [status, setStatus] = useState(initial);
  const [opened, setOpened] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const active = useRef(false);
  const lastFocus = useRef(null);
  const locked = useRef(true);
  const installing = update.status === 'installing';
  const valid = ready && status.valid;
  useLayoutEffect(() => {
    locked.current = !valid;
    if (valid && lastFocus.current?.isConnected) lastFocus.current.focus({ preventScroll: true });
  }, [valid]);
  useLayoutEffect(() => {
    const stop = (e) => {
      if (!locked.current) return;
      e.stopImmediatePropagation();
      if (
        !['Tab', 'Enter', ' ', 'ArrowDown', 'ArrowUp', 'PageUp', 'PageDown'].includes(e.key) ||
        e.ctrlKey ||
        e.metaKey
      )
        e.preventDefault();
    };
    window.addEventListener('keydown', stop, true);
    return () => window.removeEventListener('keydown', stop, true);
  }, []);
  useEffect(() => {
    if (!ready || installing) {
      active.current = false;
      setStatus(initial);
      return;
    }
    let alive = true,
      revision = 0,
      watchdog;
    const bridge = window.axonLicense;
    function receive(s) {
      if (!alive) return;
      revision++;
      clearTimeout(watchdog);
      watchdog = setTimeout(() => {
        receive(unavailable);
        void read();
      }, 4500);
      const ok = s?.valid === true && s.state === 'active';
      if (active.current && !ok) {
        lastFocus.current = document.activeElement;
        alertOnLoss();
      }
      if (ok && !active.current) setOpened(true);
      active.current = ok;
      const next = ok ? s : { valid: false, state: s?.state || 'unavailable' };
      setStatus((old) => (JSON.stringify(old) === JSON.stringify(next) ? old : next));
    }
    async function read() {
      const before = revision;
      try {
        const s = await bridge.status();
        if (before === revision) receive(s);
      } catch {
        if (before === revision) receive(unavailable);
      }
    }
    const unsubscribe = bridge?.subscribe(receive);
    const denied = () => receive(initial);
    window.addEventListener('axon:license-required', denied);
    void read();
    return () => {
      alive = false;
      clearTimeout(watchdog);
      unsubscribe?.();
      window.removeEventListener('axon:license-required', denied);
    };
  }, [ready, installing]);
  useEffect(() => {
    setFeedback('');
  }, [status.state]);
  async function refresh() {
    if (busy) return;
    setBusy(true);
    try {
      const result = await window.axonLicense.recheck();
      // Unlock only from the ordered stream, never a late response to a button press.
      setFeedback(
        result?.valid ? 'تم التحقق، جارٍ استئناف العمل…' : 'لم يتم التفعيل بعد. الفحص التلقائي مستمر.',
      );
    } catch {
      setFeedback('تعذّرت إعادة التحقق. نحاول الاتصال تلقائياً.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <LicenseContext.Provider value={status}>
      {opened && (
        <div hidden={!valid} inert={!valid} className={valid ? 'contents' : ''}>
          {children}
        </div>
      )}
      {ready && !valid && !installing && (
        <LockScreen status={status} resuming={opened} refresh={refresh} busy={busy} feedback={feedback} />
      )}
    </LicenseContext.Provider>
  );
}
