import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Printer, FileText, Receipt, Barcode, RotateCcw, CheckCircle2, AlertCircle, Loader2, Monitor, Clock, Save } from 'lucide-react';
import { printingService } from '../../../services/printingService';

const TABS = [
  { id: 'a4', title: 'مستندات A4', detail: 'القوائم والتقارير', icon: FileText },
  { id: 'receipt', title: 'الفواتير الحرارية', detail: '58 / 80 mm', icon: Receipt },
  { id: 'label', title: 'الليبلات والباركود', detail: 'ملصقات المواد', icon: Barcode },
];
const inputCls = 'h-10 w-full rounded-lg border border-page-border bg-page-panel px-3 text-sm text-page-text outline-none focus:border-page-accent focus:ring-2 focus:ring-page-accent-soft disabled:opacity-50';
const btn = 'inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-page-border bg-page-panel px-3 text-xs font-bold text-page-secondary hover:bg-page-hover disabled:opacity-50 disabled:cursor-not-allowed';
const primary = 'inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-page-accent px-4 text-xs font-bold text-page-on-accent hover:bg-page-accent-hover disabled:opacity-50 disabled:cursor-not-allowed';

function PaperPreview({ orientation, color, available }) {
  const host = useRef(null);
  const [width, setWidth] = useState(0);
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState('');
  const landscape = orientation === 'landscape';
  const paperWidth = (landscape ? 297 : 210) * 96 / 25.4;
  const paperHeight = (landscape ? 210 : 297) * 96 / 25.4;
  const scale = Math.min(1, width / paperWidth);
  const key = `${orientation}:${color}`;
  const ready = preview?.key === key;

  useEffect(() => {
    if (!host.current) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(host.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    let current = true;
    setError('');
    setPreview(null);
    if (available) {
      printingService.previewA4({ orientation, color }).then(html => {
        if (typeof html !== 'string') throw new Error('استجابة المعاينة غير صالحة.');
        if (current) setPreview({ key, html });
      }).catch(err => {
        if (current) setError(err.message || 'تعذر تحميل معاينة الطباعة.');
      });
    }
    return () => { current = false; };
  }, [orientation, color, available, key]);

  return <div className="rounded-xl border border-page-border bg-page-subtle p-3 sm:p-4">
    <div className="mb-3 flex items-center justify-between gap-2 text-xs text-page-muted"><span>معاينة قالب الطباعة</span><bdi>A4 · {landscape ? '297 × 210' : '210 × 297'} mm</bdi></div>
    <div ref={host} className="w-full min-w-0">
      {!available ? <p className="py-8 text-center text-xs text-page-muted">المعاينة متاحة داخل Electron.</p> : error ? <p role="alert" className="py-8 text-center text-xs text-page-danger">{error}</p> : !ready || !width ? <p role="status" className="py-8 text-center text-xs text-page-muted">جارٍ تحميل المعاينة…</p> : (
        <div className="relative mx-auto overflow-hidden bg-white shadow-sm" style={{ width: paperWidth * scale, height: paperHeight * scale }}>
          <iframe title="معاينة مستند A4" sandbox="" srcDoc={preview.html} tabIndex={-1} className="pointer-events-none absolute left-0 top-0 border-0 bg-white" style={{ width: paperWidth, height: paperHeight, transform: `scale(${scale})`, transformOrigin: 'top left' }} />
        </div>
      )}
    </div>
    <p className="mt-3 text-xs leading-relaxed text-page-muted">نفس قالب المستند المرسل للطابعة. قد تختلف الهوامش الفعلية حسب تعريف الطابعة.</p>
  </div>;
}

export default function PrintingSettings() {
  const [tab, setTab] = useState('a4');
  const [printers, setPrinters] = useState([]);
  const [deviceName, setDeviceName] = useState('');
  const [orientation, setOrientation] = useState('portrait');
  const [copies, setCopies] = useState('1');
  const [color, setColor] = useState(true);
  const [loading, setLoading] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [notice, setNotice] = useState(null);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [saved, setSaved] = useState(null);
  const [settingsStatus, setSettingsStatus] = useState('loading');
  const [settingsError, setSettingsError] = useState('');
  const [saving, setSaving] = useState(false);
  const settingsRequest = useRef(0);
  const requestId = useRef(0);
  const mounted = useRef(false);
  const available = printingService.available();
  const settingsAvailable = printingService.settingsAvailable();

  const applySettings = useCallback((a4) => {
    setDeviceName(a4?.deviceName ?? '');
    setOrientation(a4?.orientation ?? 'portrait');
    setCopies(String(a4?.copies ?? 1));
    setColor(a4?.color ?? true);
  }, []);

  const loadSettings = useCallback(async () => {
    const id = ++settingsRequest.current;
    setSettingsStatus('loading'); setSettingsError('');
    try {
      const result = await printingService.getSettings();
      if (!mounted.current || id !== settingsRequest.current) return;
      if (!result || !Object.hasOwn(result, 'a4')) throw new Error('استجابة الإعدادات غير صالحة.');
      setSaved(result.a4);
      applySettings(result.a4);
      setSettingsStatus('ready');
    } catch (err) {
      if (!mounted.current || id !== settingsRequest.current) return;
      setSettingsStatus('error');
      setSettingsError(err.message || 'تعذر قراءة إعدادات الطباعة المحلية.');
    }
  }, [applySettings]);

  const refresh = useCallback(async () => {
    const id = ++requestId.current;
    setLoading(true); setNotice(null);
    try {
      const list = await printingService.listPrinters();
      if (!mounted.current || id !== requestId.current) return;
      if (!Array.isArray(list)) throw new Error('استجابة الطابعات غير صالحة.');
      setPrinters(list); setHasLoaded(true);
    } catch (err) {
      if (!mounted.current || id !== requestId.current) return;
      setPrinters([]); setHasLoaded(false);
      setNotice({ error: true, text: err.message || 'تعذر اكتشاف الطابعات.' });
    } finally {
      if (mounted.current && id === requestId.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    if (available) refresh();
    if (settingsAvailable) loadSettings();
    else setSettingsStatus('unavailable');
    return () => { mounted.current = false; ++requestId.current; ++settingsRequest.current; };
  }, [available, refresh, settingsAvailable, loadSettings]);

  const selected = printers.find(p => p.name === deviceName);
  const validCopies = /^[1-5]$/.test(copies);
  const busy = loading || printing || saving || settingsStatus === 'loading';
  const draft = { deviceName, paperSize: 'A4', orientation, copies: Number(copies), color, silent: true };
  const dirty = settingsStatus === 'ready' && (deviceName !== (saved?.deviceName ?? '') ||
    orientation !== (saved?.orientation ?? 'portrait') || copies !== String(saved?.copies ?? 1) ||
    color !== (saved?.color ?? true));
  const canSave = settingsStatus === 'ready' && settingsAvailable && !busy && dirty && Boolean(selected) && validCopies;
  const save = async () => {
    if (!canSave) return;
    setSaving(true); setNotice(null);
    try {
      const result = await printingService.saveA4Settings(draft);
      if (!mounted.current) return;
      if (!result?.a4) throw new Error('استجابة الحفظ غير صالحة.');
      setSaved(result.a4);
      applySettings(result.a4);
      setNotice({ error: false, text: 'تم حفظ إعدادات طابعة A4 على هذا الجهاز.' });
    } catch (err) {
      if (mounted.current) setNotice({ error: true, text: err.message || 'تعذر حفظ إعدادات الطباعة.' });
    } finally { if (mounted.current) setSaving(false); }
  };
  const canPrint = available && !busy && Boolean(selected) && validCopies;
  const test = async () => {
    if (!canPrint) return;
    setPrinting(true); setNotice(null);
    try {
      const result = await printingService.testA4({ deviceName, orientation, copies: Number(copies), color, silent: true });
      if (!mounted.current) return;
      setNotice(result?.success ? { error: false, text: 'تم إرسال مهمة الطباعة. تحقق من خروج صفحة الاختبار.' } : { error: true, text: `لم تكتمل مهمة الطباعة: ${result?.failureReason || 'سبب غير معروف'}` });
    } catch (err) {
      if (mounted.current) setNotice({ error: true, text: err.message || 'تعذر إرسال مهمة الطباعة.' });
    } finally { if (mounted.current) setPrinting(false); }
  };

  return <section dir="rtl" className="min-w-0 space-y-3" onKeyDown={e => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') e.preventDefault(); }}>
    <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-page-border bg-page-panel p-4 shadow-sm">
      <div className="flex items-center gap-3"><span className="grid h-11 w-11 place-items-center rounded-xl bg-page-accent-soft text-page-accent-text"><Printer className="h-5 w-5" /></span><div><h2 className="text-base font-extrabold text-page-text">الطابعات والأجهزة</h2><p className="mt-1 flex items-center gap-1.5 text-xs text-page-muted"><Monitor className="h-3.5 w-3.5" /> إعدادات محلية لمحطة العمل الحالية</p></div></div>
      <button type="button" className={btn} disabled={!available || busy} onClick={refresh}><RotateCcw className={`h-4 w-4 ${loading?'animate-spin':''}`} /> تحديث الطابعات</button>
    </header>
    <nav aria-label="أنواع الطباعة" className="grid grid-cols-1 gap-2 rounded-2xl border border-page-border bg-page-panel p-2 sm:grid-cols-3">
      {TABS.map(({id,title,detail,icon:Icon}) => <button key={id} type="button" aria-pressed={tab===id} disabled={printing || saving} onClick={() => setTab(id)} className={`flex min-w-0 items-center gap-3 rounded-xl border px-3 py-3 text-right transition ${tab===id?'border-page-accent/30 bg-page-accent-soft text-page-accent-text':'border-transparent text-page-secondary hover:bg-page-hover'}`}><Icon className="h-5 w-5 shrink-0"/><span className="min-w-0 flex-1"><span className="block text-sm font-extrabold">{title}</span><span className="mt-0.5 block text-xs text-page-muted">{detail}</span></span>{id!=='a4' && <Clock className="h-4 w-4 shrink-0 text-page-muted"/>}</button>)}
    </nav>
    {!available && <div role="alert" className="flex items-center gap-2 rounded-xl border border-page-border bg-page-panel p-3 text-xs text-page-muted"><AlertCircle className="h-5 w-5 shrink-0 text-page-warning"/> واجهة Electron للطباعة غير متاحة. شغّل نسخة سطح المكتب بعد ربط preload و IPC.</div>}
    {available && settingsStatus === 'unavailable' && <div role="alert" className="rounded-xl border border-page-border bg-page-panel p-3 text-xs text-page-warning">واجهة حفظ الإعدادات غير متاحة. حدّث ملفات Electron وأعد تشغيل التطبيق بالكامل.</div>}
    {settingsStatus === 'error' && <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-page-border bg-page-panel p-3 text-xs text-page-danger"><span>{settingsError} — تم تعطيل الحفظ لحماية الملف الموجود.</span><button type="button" className={btn} disabled={busy} onClick={loadSettings}>إعادة تحميل الإعدادات</button></div>}
    {notice && <div role={notice.error?'alert':'status'} className={`flex items-start gap-2 rounded-xl px-3 py-3 text-sm break-words ${notice.error?'bg-page-danger-soft text-page-danger':'bg-page-success-soft text-page-success'}`}>{notice.error?<AlertCircle className="h-5 w-5 shrink-0"/>:<CheckCircle2 className="h-5 w-5 shrink-0"/>}{notice.text}</div>}
    {tab === 'a4' ? <div className="grid min-w-0 gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(0,0.8fr)]">
      <div className="space-y-3">
        <div className="space-y-4 rounded-2xl border border-page-border bg-page-panel p-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-page-border pb-3"><h3 className="text-sm font-extrabold text-page-text">اختيار طابعة A4</h3><span className="text-xs text-page-muted">{loading?'جارٍ الاكتشاف…':`${printers.length} طابعة معرّفة`}</span></div>
          <label className="block text-xs font-bold text-page-secondary">الطابعة <select className={`mt-2 ${inputCls}`} value={deviceName} onChange={e=>setDeviceName(e.target.value)} disabled={!available || busy || !printers.length}><option value="">اختر الطابعة</option>{deviceName && !selected && <option value={deviceName} disabled>{deviceName} — غير موجودة في القائمة</option>}{printers.map(p=><option key={p.name} value={p.name}>{p.displayName}{p.isDefault?' — افتراضية':''}</option>)}</select></label>
          {hasLoaded && !printers.length && <p className="text-xs text-page-muted">لم يتم العثور على طابعات. ثبّت تعريف الطابعة في Windows ثم حدّث القائمة.</p>}
          {hasLoaded && deviceName && !selected && <p role="alert" className="text-xs text-page-warning">الطابعة المختارة غير معرّفة حالياً. بقي اسمها محفوظاً في الاختيار؛ حدّث القائمة أو اختر طابعة أخرى.</p>}
          {selected && <p className="break-all rounded-lg bg-page-subtle px-3 py-2 text-xs text-page-muted" dir="ltr">{selected.name}</p>}
          <p className="text-xs text-page-muted">ظهور الطابعة يعني أنها معرّفة في النظام، وليس تأكيداً بأنها متصلة أو جاهزة.</p>
        </div>
        <fieldset disabled={busy} className="min-w-0 space-y-4 rounded-2xl border border-page-border bg-page-panel p-4 shadow-sm"><legend className="sr-only">خصائص الطباعة</legend><h3 className="border-b border-page-border pb-3 text-sm font-extrabold text-page-text">خصائص الطباعة</h3>
          <div className="grid gap-3 sm:grid-cols-2"><label className="text-xs font-bold text-page-secondary">الورق <div className="mt-2 flex h-10 items-center rounded-lg border border-page-border bg-page-subtle px-3 text-sm" dir="ltr">A4 · 210 × 297 mm</div></label><label className="text-xs font-bold text-page-secondary">عدد النسخ <input type="text" inputMode="numeric" maxLength={2} value={copies} onChange={e=>setCopies(e.target.value)} className={`mt-2 ${inputCls}`} /></label></div>
          {!validCopies && <p className="text-xs text-page-danger">عدد النسخ يجب أن يكون بين 1 و5.</p>}
          <label className="block text-xs font-bold text-page-secondary">الاتجاه <select className={`mt-2 ${inputCls}`} value={orientation} onChange={e=>setOrientation(e.target.value)}><option value="portrait">عمودي</option><option value="landscape">أفقي</option></select></label>
          <div className="grid gap-2 sm:grid-cols-2"><label className="flex items-center gap-2 rounded-lg border border-page-border p-3 text-xs text-page-text"><input type="checkbox" checked={color} onChange={e=>setColor(e.target.checked)} className="accent-page-accent"/> طباعة ملونة</label><div className="flex items-center gap-2 rounded-lg border border-page-border p-3 text-xs text-page-text"><CheckCircle2 className="h-4 w-4 shrink-0 text-page-accent-text"/> طباعة مباشرة</div></div>
          <p className="text-xs text-page-muted">تُرسل المهمة مباشرة إلى الطابعة المحددة أعلاه دون نافذة اختيار Windows.</p>
          <button type="button" disabled={!canPrint} onClick={test} className={`${primary} w-full`}>{printing?<Loader2 className="h-4 w-4 animate-spin"/>:<Printer className="h-4 w-4"/>}{printing?'جارٍ إرسال المهمة…':'طباعة صفحة اختبار A4'}</button>
        </fieldset>
        <div className="space-y-3 rounded-2xl border border-page-border bg-page-panel p-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-extrabold text-page-text">إعدادات هذا الجهاز</h3><span className={`text-xs font-bold ${dirty ? 'text-page-warning' : 'text-page-muted'}`}>{settingsStatus === 'loading' ? 'جارٍ التحميل…' : settingsStatus !== 'ready' ? 'الحفظ غير متاح' : dirty ? 'تعديلات غير محفوظة' : saved ? 'الإعدادات محفوظة' : 'لم يتم ربط طابعة بعد'}</span></div>
          <div className="grid gap-2 sm:grid-cols-2"><button type="button" className={primary} disabled={!canSave} onClick={save}>{saving ? <Loader2 className="h-4 w-4 animate-spin"/> : <Save className="h-4 w-4"/>}{saving ? 'جارٍ الحفظ…' : 'حفظ إعدادات هذا الجهاز'}</button><button type="button" className={btn} disabled={!dirty || busy} onClick={() => { applySettings(saved); setNotice(null); }}><RotateCcw className="h-4 w-4"/> تراجع عن التعديلات</button></div>
          <p className="text-xs text-page-muted">زر الحفظ هنا مستقل عن زر حفظ إعدادات النظام العامة.</p>
        </div>
      </div>
      <div className="rounded-2xl border border-page-border bg-page-panel p-4 shadow-sm"><PaperPreview orientation={orientation} color={color} available={available}/></div>
    </div> : <div className="rounded-2xl border border-page-border bg-page-panel p-6 text-center"><div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-xl bg-page-accent-soft text-page-accent-text">{tab==='receipt'?<Receipt className="h-6 w-6"/>:<Barcode className="h-6 w-6"/>}</div><h3 className="font-extrabold text-page-text">{tab==='receipt'?'إعدادات الفواتير الحرارية':'إعدادات الليبلات'}</h3><p className="mt-2 text-sm text-page-muted">هذا القسم مخصص للمرحلة التالية بعد توفير الطابعة واختبارها.</p></div>}
    <p className="text-xs text-page-muted">إعدادات A4 تُحفظ محلياً فقط عند الضغط على زر حفظ إعدادات هذا الجهاز، ولا تُرسل إلى قاعدة البيانات.</p>
  </section>;
}
