import { useEffect, useState } from 'react';
import {
  ArrowLeft, CheckCircle2, CircleAlert, FileText, FolderOpen, FolderOutput, HardDrive,
  Layers, LoaderCircle, Minus, RefreshCw, Settings2, Square, Clock3, X,
} from 'lucide-react';
import { setupService } from '../../services/setupService';

const folders = [
  [Settings2, 'config', 'إعدادات الأجهزة والطابعات'],
  [FileText, 'logs', 'سجلات التشغيل والتحديثات'],
  [Layers, 'templates', 'قوالب الفواتير والملصقات والتقارير'],
  [FolderOutput, 'exports', 'ملفات PDF وExcel'],
  [Clock3, 'temp', 'ملفات مؤقتة'],
];

export function TitleBar() {
  const controls = window.axonWindow;
  return (
    <header className="flex h-16 shrink-0 items-center justify-between border-b border-white/10 px-5 md:px-10"
      style={{ WebkitAppRegion: 'drag' }}>
      <div dir="ltr" className="flex items-center gap-3 text-xl font-bold">
        <img className="size-9" src={import.meta.env.BASE_URL + 'img/AxonPOS.ico'} alt="" />
        Axon POS
      </div>
      {controls && <div className="flex" style={{ WebkitAppRegion: 'no-drag' }}>
        {[[Minus, 'تصغير', controls.minimize], [Square, 'تكبير أو استعادة', controls.toggleMaximize], [X, 'إغلاق', controls.close]]
          .map(([Icon, label, action]) => (
            <button key={label} aria-label={label} onClick={() => action()} className="rounded-lg p-3 text-slate-300 hover:bg-white/10 last:hover:bg-rose-600">
              <Icon size={17} />
            </button>
          ))}
      </div>}
    </header>
  );
}

function FolderPreview({ path }) {
  return (
    <aside className="min-w-0 rounded-3xl border border-indigo-300/15 bg-indigo-300/5 p-6 md:p-8">
      <h2 className="mb-5 flex items-center gap-3 text-lg font-bold"><HardDrive className="text-cyan-300" />مجلدات التخزين</h2>
      <div className="flex items-center gap-3 rounded-xl bg-[#0a1124] p-3 text-indigo-200">
        <FolderOpen size={20} className="shrink-0" />
        <span dir="ltr" className="truncate text-sm font-semibold" title={path}>{path || 'AxonPOS'}</span>
      </div>
      <ul className="mr-5 border-r border-indigo-300/20 pt-2">
        {folders.map(([Icon, name, description]) => (
          <li key={name} className="flex items-center gap-3 py-3 text-sm">
            <span className="w-4 border-t border-indigo-300/20" />
            <Icon size={17} className="shrink-0 text-indigo-300" />
            <span className="flex flex-1 flex-wrap justify-between gap-2">
              <b>{name}</b><span className="text-slate-300">{description}</span>
            </span>
          </li>
        ))}
      </ul>
    </aside>
  );
}

export default function SetupPage({ onReady }) {
  const [status, setStatus] = useState(null);
  const [path, setPath] = useState('');
  const [validation, setValidation] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('check');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    async function check() {
      setBusy('check');
      setError('');
      setValidation(null);
      setStatus(null);
      try {
        const next = await setupService.getStatus();
        if (!active) return;
        if (next.state === 'ready') return onReady();
        setStatus(next.state);
        setPath(next.path);
        if (next.reason) setError(next.reason);
        if (next.state === 'first') {
          setBusy('validate');
          const result = await setupService.validatePath(next.path);
          if (active) setValidation(result);
        }
      } catch (err) {
        if (active) setError(err.message);
      } finally {
        if (active) setBusy('');
      }
    }
    check();
    return () => { active = false; };
  }, [attempt, onReady]);

  async function browse() {
    setBusy('browse');
    try {
      const selected = await setupService.selectFolder();
      if (!selected) return;
      setError('');
      setValidation(null);
      setPath(selected);
      setBusy('validate');
      setValidation(await setupService.validatePath(selected));
    } catch (err) { setError(err.message); }
    finally { setBusy(''); }
  }

  const recovery = status === 'recovery' || status === 'corrupt';
  async function submit() {
    setBusy('save');
    setError('');
    try {
      const result = await (recovery ? setupService.recoverPath(path) : setupService.initialize(path));
      if (result.state === 'ready') onReady();
    } catch (err) { setError(err.message); }
    finally { setBusy(''); }
  }

  return (
    <main dir="rtl" className="flex h-dvh flex-col overflow-auto bg-[radial-gradient(ellipse_at_top_right,#192552,#090f20_65%)] text-white">
      <TitleBar />
      {busy === 'check' ? (
        <div role="status" className="m-auto flex gap-3 text-indigo-200"><LoaderCircle className="animate-spin" />جارٍ فحص التخزين المحلي…</div>
      ) : (
        <div className="m-auto grid w-full max-w-6xl items-center gap-8 px-6 py-8 md:px-10 lg:grid-cols-[1.1fr_1fr] lg:gap-16">
          <section className="min-w-0">
            <p className="mb-3 flex items-center gap-2 text-sm font-bold text-cyan-300"><span className="h-px w-7 bg-cyan-300" />التخزين المحلي</p>
            <h1 className="text-3xl font-extrabold md:text-4xl">{recovery ? 'استعادة مسار البيانات' : 'تهيئة النظام'}</h1>
            <p className="mt-4 mb-7 leading-7 text-slate-300">
              {status === 'corrupt' ? 'ملف التهيئة تالف. اختر مجلد بياناتك السابق. سنحفظ نسخة من الملف التالف عند تأكيد الاستعادة.'
                : recovery ? 'المسار المحفوظ غير متاح. أعد توصيل القرص ثم أعد الفحص، أو اختر مجلد البيانات في موقعه الجديد.'
                : 'اختر مجلداً محلياً لحفظ إعدادات هذا الجهاز وملفاته.'}
            </p>
            {status && <>
              <label htmlFor="dataPath" className="mb-3 block font-semibold">مسار تخزين الملفات</label>
              <div className="flex gap-3">
                <input id="dataPath" dir="ltr" value={path} readOnly title={path} placeholder="…"
                  className="min-w-0 flex-1 rounded-xl border border-slate-600 bg-slate-950/50 px-4 py-3 text-sm focus:outline-cyan-400" />
                <button disabled={!!busy} onClick={browse} className="flex items-center gap-2 rounded-xl border border-indigo-400/40 bg-indigo-400/15 px-4 font-bold text-indigo-100 hover:bg-indigo-400/25 disabled:opacity-50">
                  <FolderOpen size={18} />استعراض
                </button>
              </div>
            </>}
            <div aria-live="polite" className="my-5 min-h-12 text-sm leading-6">
              {error ? <p role="alert" className="flex gap-2 text-rose-300"><CircleAlert className="shrink-0" size={19} />{error}</p>
                : busy === 'validate' ? <p className="text-cyan-200">جارٍ التحقق من إمكانية الكتابة…</p>
                : validation && <>
                  <p className="flex items-center gap-2 text-emerald-300"><CheckCircle2 size={18} />المسار صالح للكتابة</p>
                  {validation.printers === 'existing' && <p className="text-amber-200">ستُستخدم إعدادات الطباعة الموجودة في هذا المجلد دون استبدالها.</p>}
                  {validation.printers === 'legacy' && <p className="text-slate-300">سننسخ إعدادات الطباعة السابقة ونحتفظ بالأصل.</p>}
                  {recovery && validation.printers === 'empty' && <p className="text-amber-200">لم نجد إعدادات طباعة هنا. تأكد من اختيار المجلد الصحيح.</p>}
                </>}
            </div>
            {status && <button disabled={!!busy || !validation} onClick={submit}
              className="flex w-full items-center justify-center gap-3 rounded-xl bg-indigo-600 px-5 py-4 font-bold shadow-lg shadow-indigo-950 hover:bg-indigo-500 disabled:opacity-50">
              {busy === 'save' ? <><LoaderCircle className="animate-spin" size={20} />جارٍ حفظ الإعدادات…</>
                : <>{recovery ? 'تأكيد استعادة المسار' : 'تهيئة النظام والبدء'}<ArrowLeft size={20} /></>}
            </button>}
            {(recovery || error) && <button disabled={!!busy} onClick={() => setAttempt(x => x + 1)}
              className="mt-4 flex items-center gap-2 text-sm text-cyan-200"><RefreshCw size={16} />إعادة الفحص</button>}
          </section>
          <FolderPreview path={path} />
        </div>
      )}
    </main>
  );
}
