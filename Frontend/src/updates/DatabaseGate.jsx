import { useEffect, useState } from 'react';
import { Database, CircleAlert, RefreshCw, LoaderCircle, Download, HardDrive, Server } from 'lucide-react';
import ThemedPage from '../pages/constants/ThemedPage';
import { TitleBar } from '../pages/setup/SetupPage';
import UpdateProgress from './UpdateProgress';
import { useUpdates } from './UpdateProvider';

const titles = {
  checking: 'جارٍ التحقق من توافق قاعدة البيانات',
  'waiting-for-license': 'وصّل مفتاح ترخيص USB صالحاً لبدء التحديث. سيستأنف الفحص تلقائياً.',
  'waiting-for-lock': 'جهاز آخر قد يجري التحديث. ننتظر دور هذا الجهاز.',
  'waiting-for-admin': 'بانتظار جهاز الإدارة لتحديث قاعدة البيانات. سيُعاد الفحص تلقائياً.',
  backup: 'جارٍ إنشاء نسخة احتياطية والتحقق من سلامتها',
  migrating: 'جارٍ تنفيذ الترحيلات',
  completed: 'اكتمل التحقق. جارٍ تشغيل الخدمة',
  failed: 'تعذّر إكمال بدء التشغيل',
  incompatible: 'بنية قاعدة البيانات غير متوافقة',
};
const reasons = {
  license: 'توقّف التحديث قبل بدء الخطوة التالية. وصّل مفتاح الترخيص ثم أعد المحاولة.',
  connection: 'تعذّر الاتصال بقاعدة البيانات. تحقق من تشغيل SQL Server وإعدادات الاتصال.',
  config: 'تعذّرت قراءة إعدادات الاتصال. راجع مسؤول النظام.',
  service: 'توقفت خدمة النظام. راجع سجل الخدمة ثم أعد المحاولة.',
  listen: 'منفذ الخدمة غير متاح. أغلق أي نسخة أخرى من الخدمة ثم أعد المحاولة.',
  admin: 'يلزم تشغيل التحديث من جهاز الإدارة أولاً. أعد المحاولة بعد اكتماله.',
  server: 'يتطلب التحديث قاعدة مستخدم على SQL Server 2017 أو أحدث بمستوى توافق 110 على الأقل.',
  baseline:
    'البنية الحالية تختلف عن البنية الأساسية المعتمدة. اطلب من المسؤول مراجعة سجل الخدمة قبل المتابعة.',
  newer: 'قاعدة البيانات أحدث من هذا البرنامج. ثبّت الإصدار الأحدث على هذا الجهاز.',
  history: 'بنية سجل الترحيلات غير مطابقة. راجع صلاحيات قراءة السجل وبنيته.',
  checksum: 'سجل الترحيلات لا يطابق ملفات الإصدار. اطلب من المسؤول مراجعة النسخة المثبّتة.',
  files: 'ملفات الترحيل غير صالحة. ثبّت نسخة سليمة من البرنامج.',
  permissions: 'الحساب غير مخوّل بهذه العملية. راجع صلاحيات حساب الترحيل على خادم البيانات.',
  backup:
    'تعذّر إنشاء النسخة الاحتياطية أو التحقق منها. افحص المسار والمساحة وصلاحيات الخدمة على خادم SQL Server.',
  timeout: 'انتهت مهلة انتظار جهاز آخر. أعد المحاولة بعد انتهاء التحديث.',
  lock: 'تعذّر تأمين قفل التحديث. تحقق من حالة خادم البيانات ثم أعد المحاولة.',
  cancelled: 'أُلغيت العملية. أعد المحاولة للتحقق من الحالة.',
  database: 'لم يكتمل التحقق أو الترحيل. راجع سجل الخدمة ثم أعد المحاولة.',
};
const backups = {
  none: 'غير مطلوبة حالياً',
  running: 'قيد الإنشاء والتحقق',
  verified: 'تم التحقق منها',
  failed: 'تعذّر التحقق',
};
const unavailable = { status: 'failed', code: 'service' };
const api = window.axonSchema;
export default function DatabaseGate({ children }) {
  const { state: updates, install } = useUpdates();
  const [state, setState] = useState({ status: 'checking' });
  const [opened, setOpened] = useState(false);
  const [slow, setSlow] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true,
      received = false;
    const show = (s) => {
      if (active) {
        setState(s);
        if (s.status === 'ready') setOpened(true);
      }
    };
    if (!api) {
      show(unavailable);
      return;
    }
    const unsubscribe = api.subscribe((s) => {
      received = true;
      show(s);
    });
    api
      .snapshot()
      .then((s) => {
        if (!received) show(s);
      })
      .catch(() => {
        if (!received) show(unavailable);
      });
    const timer = setTimeout(() => setSlow(true), 650);
    return () => {
      active = false;
      clearTimeout(timer);
      unsubscribe();
    };
  }, []);
  async function retry() {
    if (busy) return;
    setBusy(true);
    try {
      if (!api) {
        window.location.reload();
        return;
      }
      await api.retry();
    } catch {
      setState(unavailable);
    } finally {
      setBusy(false);
    }
  }
  const { status, done, total, current, backup, connected, code } = state;
  const ready = status === 'ready';
  const failed = status === 'failed' || status === 'incompatible';
  const detail = failed || slow || !['checking', 'completed'].includes(status);
  const Icon = failed ? CircleAlert : Database;
  return (
    <>
      {opened && (
        <div hidden={!ready} inert={!ready} className={ready ? 'contents' : ''}>
          {children(ready)}
        </div>
      )}
      {(ready || updates.status === 'installing') && <UpdateProgress />}
      {!ready && (
        <ThemedPage as="main" className="flex h-screen flex-col overflow-auto">
          <div className="bg-slate-950 text-white">
            <TitleBar />
          </div>
          {!detail ? (
            <div role="status" className="m-auto flex items-center gap-2 text-page-muted">
              <LoaderCircle className="size-5 motion-safe:animate-spin" />
              جارٍ تشغيل النظام…
            </div>
          ) : (
            <div className="m-auto w-full max-w-2xl p-4">
              <section className="rounded-2xl border border-page-border bg-page-panel p-5 shadow-sm sm:p-7">
                <header className="flex items-center gap-3">
                  <span
                    className={
                      'grid size-12 place-items-center rounded-xl ' +
                      (failed
                        ? 'bg-page-danger-soft text-page-danger'
                        : 'bg-page-accent-soft text-page-accent-text')
                    }
                  >
                    <Icon />
                  </span>
                  <div>
                    <h1 className="text-lg font-extrabold">تحديث قاعدة البيانات</h1>
                    <p className="text-xs text-page-muted">
                      <bdi>Axon POS · {state.version || updates.appVersion}</bdi>
                    </p>
                  </div>
                </header>
                <div
                  role="status"
                  aria-live="polite"
                  className="my-5 flex items-center gap-2 font-bold leading-7"
                >
                  {!failed && (
                    <LoaderCircle className="size-5 shrink-0 text-page-accent-text motion-safe:animate-spin" />
                  )}
                  {titles[status]}
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {[
                    [Server, 'الاتصال', connected ? 'متصل' : failed ? 'غير متصل' : 'جارٍ الاتصال'],
                    [HardDrive, 'النسخة الاحتياطية', backups[backup] || 'لم تبدأ'],
                  ].map(([Symbol, title, value]) => (
                    <div key={title} className="rounded-xl border border-page-border bg-page-subtle p-3">
                      <div className="mb-1 flex items-center gap-2 text-xs text-page-muted">
                        <Symbol size={16} />
                        {title}
                      </div>
                      <b className="text-sm">{value}</b>
                    </div>
                  ))}
                </div>
                {current && (
                  <div className="mt-4 flex flex-wrap justify-between gap-2 text-sm">
                    <span className="text-page-muted">الترحيل الحالي</span>
                    <bdi className="break-all font-mono">{current}</bdi>
                  </div>
                )}
                {total > 0 && (
                  <div className="mt-4">
                    <div className="mb-2 flex justify-between text-sm font-bold">
                      <span>
                        المكتمل {done} من {total}
                      </span>
                      <span>المتبقي {total - done}</span>
                    </div>
                    <progress
                      aria-label="الترحيلات المكتملة"
                      className="block h-2 w-full accent-page-accent"
                      max={total}
                      value={done}
                    />
                  </div>
                )}
                {failed ? (
                  <>
                    <p
                      role="alert"
                      className="my-4 rounded-xl bg-page-danger-soft p-3 text-sm leading-7 text-page-danger"
                    >
                      {reasons[code] || reasons.database}
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={busy || updates.status === 'installing'}
                        onClick={retry}
                        className="flex items-center gap-2 rounded-lg bg-page-accent px-4 py-2.5 text-sm font-bold text-page-on-accent hover:bg-page-accent-hover disabled:opacity-50"
                      >
                        <RefreshCw size={16} />
                        إعادة المحاولة
                      </button>
                      {updates.ready && (
                        <button
                          type="button"
                          onClick={install}
                          className="flex items-center gap-2 rounded-lg border border-page-border px-3 py-2 text-sm font-bold"
                        >
                          <Download size={16} />
                          تثبيت إصدار {updates.version}
                        </button>
                      )}
                      <span className="ms-auto text-xs text-page-muted">
                        سجل الخدمة <bdi>logs/backend.log</bdi>
                      </span>
                    </div>
                  </>
                ) : (
                  <p className="mt-4 text-xs text-page-muted">سيفتح النظام تلقائياً بعد اكتمال التحقق.</p>
                )}
              </section>
            </div>
          )}
        </ThemedPage>
      )}
    </>
  );
}
