import { useEffect, useState } from 'react';
import { ChevronDown, Download, RefreshCw } from 'lucide-react';
import { useLicense } from '../../licensing/LicenseGate';
import { getSystemHealth } from '../../api/settings/systemSettingsApi';
import { UpdateBar } from '../../updates/UpdateProgress';
import { updateStatusText, useUpdates } from '../../updates/UpdateProvider';

const primaryButton = 'inline-flex items-center gap-2 rounded-lg bg-page-accent px-3.5 py-2 text-xs font-bold text-page-on-accent hover:bg-page-accent-hover disabled:opacity-50';
const secondaryButton = 'inline-flex items-center gap-2 rounded-lg border border-page-border px-3.5 py-2 text-xs font-bold text-page-text hover:bg-page-hover disabled:opacity-50';

function LicenseDetails() {
  const license = useLicense();
  const date = value => value ? new Date(value).toLocaleDateString('ar-IQ', {dateStyle:'long'}) : '—';
  return (
    <section className="border-t border-page-border pt-4" aria-labelledby="license-info">
      <h3 id="license-info" className="mb-3 text-sm font-extrabold text-page-text">الترخيص والتفعيل</h3>
      <dl className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
        {[
          ['حالة الترخيص', license.valid ? 'مفعّل' : 'غير مفعّل'],
          ['رقم الترخيص', license.license_id],
          ['اسم العميل', license.customer],
          ['نوع الترخيص', license.expires_at ? 'محدّد المدة' : 'دائم'],
          ['تاريخ الإصدار', date(license.issued_at)],
          ['تاريخ الانتهاء', license.expires_at ? date(license.expires_at) : 'بدون انتهاء'],
          ['مفتاح الحماية', license.key_type === 'USB' ? 'فلاشة USB' : license.key_type],
          ['اتصال USB', license.usb_connected ? 'متصل' : 'غير متصل'],
        ].map(([label, value]) => (
          <div key={label} className="min-w-0 rounded-xl border border-page-border bg-page-subtle px-3.5 py-3">
            <dt className="text-xs text-page-muted">{label}</dt>
            <dd className="mt-1 text-sm font-bold break-words text-page-text"><bdi>{value || '—'}</bdi></dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export default function VersionPanel() {
  const { state, check, install, readLog } = useUpdates();
  const [health, setHealth] = useState(null);
  const [healthRequest, setHealthRequest] = useState(0);
  const [logText, setLogText] = useState('');
  const [logLoading, setLogLoading] = useState(false);

  useEffect(() => {
    let active = true;
    getSystemHealth().then((result) => {
      if (active) setHealth(result);
    }).catch((error) => {
      if (active) setHealth(error.data ?? {});
    });
    return () => { active = false; };
  }, [healthRequest]);

  async function refreshLog() {
    setLogLoading(true);
    try {
      setLogText(await readLog() || 'لا توجد أحداث مسجّلة بعد.');
    } catch {
      setLogText('تعذّرت قراءة سجل التحديثات.');
    } finally {
      setLogLoading(false);
    }
  }

  const busy = ['checking', 'available', 'downloading', 'installing'].includes(state.status);
  const dbStatus = health === null ? 'جارٍ التحقق' : health.db ? 'متصلة' : health.db === false ? 'غير متصلة' : 'الخدمة غير متاحة';

  return (
    <section className="space-y-4 rounded-2xl border border-page-border bg-page-panel p-5 shadow-sm">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-extrabold text-page-text">حول النظام والإصدار</h2>
        <button type="button" className={secondaryButton} disabled={health === null} onClick={() => {
          setHealth(null);
          setHealthRequest((count) => count + 1);
        }}>
          <RefreshCw className="size-4" /> تحديث حالة الخدمة
        </button>
      </header>
      <dl className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
        {[
          ['إصدار التطبيق', <bdi>{state.appVersion}</bdi>],
          ['إصدار الباك إند', <bdi>{health?.backend_version || '—'}</bdi>],
          ['إصدار بنية البيانات', <bdi>{health?.schema_version || '—'}</bdi>],
          ['قاعدة البيانات', <span className={health?.db ? 'text-page-accent-text' : undefined}>{dbStatus}</span>],
        ].map(([label, value]) => (
          <div key={label} className="rounded-xl border border-page-border bg-page-subtle px-3.5 py-3">
            <dt className="text-xs text-page-muted">{label}</dt>
            <dd className="mt-1 text-sm font-bold text-page-text">{value}</dd>
          </div>
        ))}
      </dl>

      <LicenseDetails />

      <div className="space-y-3 border-t border-page-border pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div role="status">
            <p className="text-sm font-bold text-page-text">
              {updateStatusText[state.status]} {state.version && <bdi className="text-page-muted">{state.version}</bdi>}
            </p>
            {state.lastCheckedAt && (
              <p className="mt-1 text-xs text-page-muted">
                آخر فحص <time dateTime={state.lastCheckedAt}>{new Date(state.lastCheckedAt).toLocaleString('ar-IQ')}</time>
              </p>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={state.ready ? secondaryButton : primaryButton} disabled={busy || state.ready || state.status === 'unsupported'} onClick={check}>
              <RefreshCw className="size-4" /> فحص التحديث الآن
            </button>
            {state.ready && (
              <button type="button" className={primaryButton} disabled={busy} onClick={install}>
                <Download className="size-4" /> تثبيت وإعادة التشغيل
              </button>
            )}
          </div>
        </div>
        {['available', 'downloading'].includes(state.status) && (
          <div className="flex items-center gap-2">
            <UpdateBar percent={state.percent} label="تنزيل التحديث" />
            {state.percent != null && <bdi className="text-xs text-page-muted">{state.percent}%</bdi>}
          </div>
        )}
        {state.error && <p dir="ltr" className="break-words text-left text-xs text-page-danger">{state.error}</p>}
      </div>

      {state.logPath && (
        <details className="group rounded-xl border border-page-border bg-page-subtle p-3.5" onToggle={(event) => {
          if (event.currentTarget.open) void refreshLog();
        }}>
          <summary className="flex cursor-pointer list-none items-center justify-between text-sm font-bold text-page-text">
            سجل التحديثات <ChevronDown className="size-4 group-open:rotate-180" />
          </summary>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <code dir="ltr" className="select-all break-all text-xs text-page-muted">{state.logPath}</code>
            <button type="button" className={secondaryButton} disabled={logLoading} onClick={refreshLog}>
              <RefreshCw className="size-4" /> تحديث السجل
            </button>
          </div>
          <pre dir="ltr" tabIndex={0} className="mt-3 max-h-56 overflow-auto rounded-lg bg-page-panel p-3 text-left text-xs leading-relaxed text-page-secondary">
            {logLoading ? 'جارٍ قراءة السجل…' : logText}
          </pre>
        </details>
      )}
    </section>
  );
}
