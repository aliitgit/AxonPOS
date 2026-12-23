import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Printer, Save, FileDown, RotateCcw, ArrowRight } from 'lucide-react';
import { printingService as api } from '../../../services/printingService';
import LabelCustomizationPanel, { button } from '../../../components/printing/labels/LabelCustomizationPanel';
import LabelPreview from '../../../components/printing/labels/LabelPreview';

const explain = (e) => (e.message || String(e)).replace(/^Error invoking remote method .*?: Error: /, '');
const primary =
  'inline-flex items-center justify-center gap-1.5 rounded-lg bg-page-accent px-3 py-2 text-xs font-bold text-page-on-accent hover:bg-page-accent-hover disabled:opacity-45';

export default function LabelPrintPanel({
  project,
  item,
  children,
  verify,
  onReset,
  onClose,
  notice,
  registrationError,
}) {
  const sample = !item;
  const [options, setOptions] = useState(null);
  const [printers, setPrinters] = useState([]);
  const [refreshing, setRefreshing] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [preview, setPreview] = useState(null);
  const [measured, setMeasured] = useState(null);
  const [action, setAction] = useState('');
  const [confirm, setConfirm] = useState(null);
  const [reset, setReset] = useState(0);
  const locked = useRef(false),
    serial = useRef(0);
  const job = useMemo(
    () => ({
      options,
      item,
      sample,
      project: {
        project_name: project?.project_name,
        logo_data: options?.elements.some((e) => e.key === 'logo' && e.visible) ? project?.logo_data : '',
      },
    }),
    [options, item, sample, project?.project_name, project?.logo_data],
  );

  async function refresh() {
    setRefreshing(true);
    try {
      setPrinters(await api.listPrinters());
    } catch (e) {
      setError(explain(e));
    } finally {
      setRefreshing(false);
    }
  }
  async function restore(initial = false) {
    try {
      const saved = await api.labelSettings();
      if (!sample && !item.barcode && initial)
        saved.elements = saved.elements.map((e) =>
          ['barcode', 'digits'].includes(e.key) ? { ...e, visible: false } : e,
        );
      setOptions(saved);
      onReset?.();
      setReset((n) => n + 1);
      setError('');
      setMessage('');
    } catch (e) {
      setError(explain(e));
    }
  }
  useEffect(() => {
    restore(true);
    refresh();
  }, []);
  useEffect(() => {
    if (!options) return;
    setMessage('');
    setError('');
    setConfirm(null);
    let live = true;
    const timer = setTimeout(async () => {
      try {
        const result = await api.label('preview', job);
        if (live) setPreview({ ...result, job, version: ++serial.current });
      } catch (e) {
        if (live) setPreview({ job, error: explain(e) });
      }
    }, 130);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [job]);

  const current = preview?.job === job;
  const problem = current && (preview.error || (measured?.result === preview && measured.error));
  const ready = current && preview.html && measured?.result === preview && !problem && !preview.blocked;
  const needsBarcode = options?.elements.some((e) => e.visible && ['barcode', 'digits'].includes(e.key));
  const unregistered = !sample && (!item.id || (needsBarcode && !item.registered));
  const missing =
    options &&
    !['', '@default'].includes(options.deviceName) &&
    !printers.some((p) => p.name === options.deviceName);
  const printBlocked = !ready || unregistered || !options?.deviceName || missing;
  async function run(kind) {
    if (locked.current || !ready) return;
    if (kind === 'print' && !options.direct && confirm !== job) {
      setConfirm(job);
      return;
    }
    setConfirm(null);
    locked.current = true;
    setAction(kind);
    setError('');
    setMessage('');
    try {
      if (kind === 'save') {
        await api.saveLabel(options);
        setMessage('تم حفظ القالب على هذا الجهاز.');
      } else {
        if (!sample) await verify(needsBarcode);
        const output = sample && kind === 'print' ? { ...job, options: { ...options, copies: 1 } } : job;
        if (await api.label(kind, output))
          setMessage(kind === 'pdf' ? 'تم حفظ PDF.' : 'أُرسلت المهمة إلى قائمة انتظار Windows.');
      }
    } catch (e) {
      setError(explain(e));
    } finally {
      locked.current = false;
      setAction('');
    }
  }
  if (!options)
    return (
      <div role="status">
        {error || 'جارٍ تحميل إعدادات الليبلات…'}
        {error && (
          <button type="button" className={button} onClick={() => restore()}>
            إعادة المحاولة
          </button>
        )}
      </div>
    );
  const warning =
    error ||
    registrationError ||
    (unregistered ? 'للمعاينة فقط. احفظ المادة والباركود ثم افتح الطباعة مجدداً.' : '') ||
    problem ||
    (current && preview.warning) ||
    notice;
  return (
    <div
      dir="rtl"
      data-label-editor=""
      className={'flex min-h-0 flex-col gap-2 ' + (sample ? 'h-[max(325px,calc(100dvh-302px))]' : 'flex-1')}
    >
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(275px,38%)_minmax(0,1fr)] gap-3">
        <fieldset disabled={!!action} className="min-w-0 space-y-2 overflow-y-auto pe-1">
          {children}
          <LabelCustomizationPanel
            key={reset}
            {...{ options, printers, refresh, refreshing }}
            storeName={project?.project_name}
            update={(patch) => setOptions((o) => ({ ...o, ...patch }))}
          />
        </fieldset>
        <div className="flex min-h-0 min-w-0 flex-col gap-2">
          <LabelPreview
            result={preview?.html ? preview : null}
            sample={sample}
            onMeasured={(result, error) => setMeasured({ result, error })}
          />
          <div
            role="status"
            className={
              'rounded-lg px-3 py-2 text-xs font-semibold leading-relaxed ' +
              (warning ? 'bg-page-warning-soft text-page-warning' : 'bg-page-panel text-page-secondary')
            }
          >
            {message && !error
              ? message
              : warning ||
                (!ready
                  ? 'جارٍ تحديث المعاينة…'
                  : missing
                    ? 'الطابعة غير متاحة. حدّث القائمة أو اختر طابعة أخرى.'
                    : !options.deviceName
                      ? 'يمكنك تصدير PDF أو اختيار طابعة للطباعة.'
                      : sample
                        ? 'تُطبع نسخة تجريبية واحدة.'
                        : 'التعديلات خاصة بهذا التبويب.')}
          </div>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-page-border bg-page-panel p-2">
        {sample && (
          <button type="button" className={primary} disabled={!ready || !!action} onClick={() => run('save')}>
            <Save size={16} />
            حفظ إعدادات الليبلات
          </button>
        )}
        <button
          type="button"
          className={sample ? button : primary}
          disabled={!!action || printBlocked}
          onClick={() => run('print')}
        >
          <Printer size={16} />
          {action === 'print'
            ? 'جارٍ الإرسال…'
            : confirm === job
              ? 'تأكيد الطباعة'
              : sample
                ? 'طباعة ليبل تجريبي'
                : 'طباعة الليبلات'}
        </button>
        {confirm === job && (
          <button type="button" className={button} onClick={() => setConfirm(null)}>
            إلغاء
          </button>
        )}
        <button
          type="button"
          className={button}
          disabled={!!action || !ready || unregistered}
          onClick={() => run('pdf')}
        >
          <FileDown size={16} />
          تصدير PDF
        </button>
        <span className="text-xs font-bold text-page-accent-text">العدد {options.copies}</span>
        <button type="button" className={button + ' ms-auto'} disabled={!!action} onClick={() => restore()}>
          <RotateCcw size={15} />
          {sample ? 'تراجع' : 'استعادة الإعدادات الافتراضية'}
        </button>
        {onClose && (
          <button type="button" className={button} disabled={!!action} onClick={onClose}>
            <ArrowRight size={15} />
            رجوع
          </button>
        )}
      </div>
    </div>
  );
}
