import React, { useEffect, useRef, useState } from 'react';
import schema from '../../../../electron/printing/document.json';
import { printingService as api } from '../../../services/printingService';
import { getSystemSettings } from '../../../api/settings/systemSettingsApi';

const button =
  'rounded-lg border border-page-border bg-page-panel px-3 py-2 text-sm font-bold hover:bg-page-hover disabled:opacity-50';
const input = 'mt-1 w-full rounded-lg border border-page-border bg-page-panel px-2 py-1.5 text-page-text';
const groups = [
  ['الهيدر وبيانات القائمة', { ...schema.header, ...schema.meta }],
  ['أعمدة المواد', schema.columns],
  ['الإجماليات والتذييل', schema.summary],
];

function defaults(project, local) {
  let central = project.print_settings || {};
  if (typeof central === 'string') {
    try {
      central = JSON.parse(central) || {};
    } catch {
      central = {};
    }
  }
  const visible = Object.fromEntries(
    groups.flatMap(([, fields]) =>
      Object.keys(fields).map((k) => [k, typeof central[k] === 'boolean' ? central[k] : true]),
    ),
  );
  return {
    paper: Object.hasOwn(schema.papers, String(central.paper).toUpperCase())
      ? central.paper.toUpperCase()
      : 'A4',
    width: 210,
    height: 297,
    orientation: 'portrait',
    font: 10,
    bannerWidth: 100,
    bannerHeight: null,
    margins: { top: 10, right: 9, bottom: 10, left: 9 },
    copies: 1,
    printAfterSale: false,
    color: true,
    deviceName: '',
    ...local,
    visible: { ...visible, ...local?.visible },
  };
}
function NumberField({ label, value, onChange, min, max }) {
  return (
    <label>
      {label}
      <input
        className={input}
        type="number"
        min={min}
        max={max}
        step="any"
        value={value}
        onChange={(e) => onChange(e.target.value === '' ? '' : Number(e.target.value))}
      />
    </label>
  );
}
export default function DocumentPrintPanel({
  invoice,
  project: supplied,
  sample = false,
  picking,
  onCommit,
  isEditing,
  initialOptions,
  justSaved,
  onWorking,
  onPrinted,
  onDismiss,
}) {
  const [project, setProject] = useState(null),
    [options, setOptions] = useState(null),
    [saved, setSaved] = useState(null);
  const [printers, setPrinters] = useState([]),
    [url, setUrl] = useState(''),
    [notice, setNotice] = useState(''),
    [error, setError] = useState('');
  const [action, setAction] = useState('');
  const busy = Boolean(action);
  const [previewOptions, setPreviewOptions] = useState(null);
  const [advanced, setAdvanced] = useState(sample);
  const [failed, setFailed] = useState(false);
  const [printFailed, setPrintFailed] = useState(false);
  const attempted = useRef(false);
  const [version, setVersion] = useState(0);
  const lock = useRef(false),
    printer = useRef(null);
  useEffect(() => {
    let active = true;
    async function load() {
      setNotice('');
      try {
        const [local, res] = await Promise.all([
          api.documentSettings(),
          supplied ? null : getSystemSettings(),
        ]);
        const project = supplied || (res?.data ?? res)?.settings;
        if (!project) throw new Error('تعذر تحميل بيانات المشروع.');
        if (active) {
          const o = defaults(project, local);
          const fields = [
            'project_name',
            'phone_primary',
            'phone_secondary',
            'location_address',
            'logo_data',
            'header_image',
            'invoice_header',
            'invoice_footer',
          ];
          const identity = Object.fromEntries(fields.map((key) => [key, project[key]]));
          const current = initialOptions || o;
          setProject(identity);
          setSaved(o);
          setOptions(current);
          // Only a fresh, server-confirmed sale may start a job automatically.
          if (
            justSaved &&
            (initialOptions || o.printAfterSale === true) &&
            current.deviceName &&
            !attempted.current
          ) {
            attempted.current = true;
            await run('print', current, identity);
          }
          if (active) setPreviewOptions(current);
        }
      } catch (e) {
        if (active) setNotice(e.message);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [supplied, version]);
  async function refresh() {
    try {
      setPrinters(await api.listPrinters());
    } catch (e) {
      setNotice(e.message);
    }
  }
  useEffect(() => {
    refresh();
  }, []);
  useEffect(() => {
    let active = true,
      blob;
    setUrl('');
    setError('');
    if (!previewOptions) return;
    const timer = setTimeout(
      async () => {
        try {
          // Printer selection and copy count don't change the PDF layout.
          const bytes = await api.document('preview', {
            invoice,
            project,
            options: { ...previewOptions, copies: 1 },
          });
          if (active) {
            blob = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
            setUrl(blob);
          }
        } catch (e) {
          if (active) setError(e.message);
        }
      },
      sample ? 200 : 100,
    );
    return () => {
      active = false;
      clearTimeout(timer);
      if (blob) URL.revokeObjectURL(blob);
    };
  }, [invoice, project, previewOptions, sample]);
  function change(key, value) {
    const next = { ...options, [key]: value };
    setOptions(next);
    if (!['deviceName', 'copies', 'printAfterSale'].includes(key)) {
      setUrl('');
      setPreviewOptions(next);
    }
    setNotice('');
    setFailed(false);
    if (key === 'deviceName') setPrintFailed(false);
  }

  async function run(task, current = options, identity = project) {
    if (lock.current) return;
    if ((task === 'print' || task === 'commit') && !current.deviceName) {
      setNotice('اختر الطابعة من القائمة أولاً.');
      setFailed(true);
      printer.current?.focus();
      return;
    }
    lock.current = true;
    setAction(task);
    onWorking?.(true);
    setNotice('');
    setFailed(false);
    try {
      if (task === 'commit') {
        const result = await onCommit(current);
        if (result?.error) throw new Error(result.error);
      } else if (task === 'save') {
        await api.saveDocument(current);
        setSaved(current);
        setNotice('تم حفظ تفضيلات الطباعة على هذا الجهاز.');
      } else {
        const settings = task === 'pdf' ? { ...current, copies: 1 } : current;
        const completed = await api.document(task, { invoice, options: settings, project: identity });
        if (task === 'print') {
          if (!completed) throw new Error('لم تؤكد الطابعة استلام المهمة.');
          setPrintFailed(false);
          setNotice('أُرسلت القائمة إلى الطابعة.');
          onPrinted?.();
        } else if (completed) setNotice('تم حفظ ملف PDF.');
      }
    } catch (e) {
      if (task === 'print') setPrintFailed(true);
      setFailed(true);
      setNotice(e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
    } finally {
      lock.current = false;
      setAction('');
      onWorking?.(false);
    }
  }
  const activity = {
    commit: 'جارٍ حفظ القائمة…',
    print: 'جارٍ إرسال القائمة للطابعة…',
    pdf: 'جارٍ تصدير PDF…',
    save: 'جارٍ حفظ تفضيلات الطباعة…',
  }[action];
  const invalidCopies =
    options && (!Number.isInteger(options.copies) || options.copies < 1 || options.copies > 20);
  const blocked = !url || busy || invalidCopies;
  if (action === 'print' && !previewOptions) {
    return (
      <div role="status" className="rounded-lg bg-page-subtle p-4">
        جارٍ إرسال القائمة إلى{' '}
        {options.deviceName === '@default' ? 'طابعة Windows الافتراضية' : options.deviceName}…
      </div>
    );
  }
  if (!options)
    return (
      <div role="status">
        {notice || 'جارٍ تحميل إعدادات الطباعة…'}{' '}
        {notice && (
          <button type="button" className={button} onClick={() => setVersion((v) => v + 1)}>
            إعادة المحاولة
          </button>
        )}
      </div>
    );
  const dims = schema.papers[options.paper] || [options.width, options.height];
  return (
    <section dir="rtl" className="space-y-2 text-page-text" aria-busy={busy}>
      <div className="grid gap-3 lg:grid-cols-[minmax(255px,0.68fr)_minmax(0,1.32fr)]">
        <fieldset
          disabled={busy}
          className="max-h-[62vh] min-w-0 space-y-4 overflow-auto rounded-xl border border-page-border bg-page-panel p-3 text-sm"
        >
          <legend className="font-bold">الطابعة والورق</legend>
          {sample && (
            <label className="flex items-center gap-2 rounded-lg bg-page-subtle p-2 font-semibold">
              <input
                type="checkbox"
                checked={options.printAfterSale}
                onChange={(e) => change('printAfterSale', e.target.checked)}
              />
              طباعة مباشرة بعد حفظ «بيع وطباعة» عند اختيار طابعة
            </label>
          )}
          <label className="block">
            الطابعة{' '}
            <button type="button" className="mx-2 text-page-accent-text" onClick={refresh}>
              تحديث القائمة
            </button>
            <select
              aria-label="الطابعة"
              ref={printer}
              className={input}
              value={options.deviceName}
              onChange={(e) => change('deviceName', e.target.value)}
            >
              <option value="">بدون ربط طابعة</option>
              <option value="@default">طابعة Windows الافتراضية</option>
              {options.deviceName &&
                options.deviceName !== '@default' &&
                !printers.some((p) => p.name === options.deviceName) && (
                  <option value={options.deviceName}>{options.deviceName} — غير متاحة</option>
                )}
              {printers.map((p) => (
                <option key={p.name} value={p.name}>
                  {p.displayName}
                </option>
              ))}
            </select>
          </label>
          {!sample && !options.deviceName && (
            <p className="text-xs text-page-muted">اختر طابعة للطباعة، أو صدّر القائمة إلى PDF.</p>
          )}
          <div className="grid grid-cols-2 gap-2">
            <label>
              قياس الورق
              <select
                className={input}
                value={options.paper}
                onChange={(e) => change('paper', e.target.value)}
              >
                {[...Object.keys(schema.papers), 'Custom'].map((k) => (
                  <option key={k} value={k}>
                    {k === 'Custom' ? 'قياس مخصص' : k}
                  </option>
                ))}
              </select>
            </label>
            <label>
              الاتجاه
              <select
                className={input}
                value={options.orientation}
                onChange={(e) => change('orientation', e.target.value)}
              >
                <option value="portrait">عمودي</option>
                <option value="landscape">أفقي</option>
              </select>
            </label>
            {options.paper === 'Custom' &&
              ['width', 'height'].map((k, i) => (
                <NumberField
                  key={k}
                  label={i ? 'الارتفاع mm' : 'العرض mm'}
                  value={options[k]}
                  min={25}
                  max={1200}
                  onChange={(v) => change(k, v)}
                />
              ))}
            <NumberField
              label="عدد النسخ"
              value={options.copies}
              min={1}
              max={20}
              onChange={(v) => change('copies', v)}
            />
            <NumberField
              label="حجم الخط pt"
              value={options.font}
              min={6}
              max={24}
              onChange={(v) => change('font', v)}
            />
          </div>
          <label className="flex gap-2">
            <input
              type="checkbox"
              checked={options.color}
              onChange={(e) => change('color', e.target.checked)}
            />
            طباعة ملونة
          </label>
          {!sample && (
            <button
              type="button"
              aria-expanded={advanced}
              className={button}
              onClick={() => setAdvanced((value) => !value)}
            >
              {advanced ? 'إخفاء خيارات القالب' : 'خيارات القالب والهوامش'}
            </button>
          )}
          {advanced && (
            <>
              <fieldset className="rounded-lg border border-page-border p-3">
                <legend className="px-1 font-bold">أبعاد صورة الهيدر</legend>
                <div className="grid grid-cols-2 gap-2">
                  <NumberField
                    label="العرض من مساحة الطباعة (%)"
                    value={options.bannerWidth}
                    min={10}
                    max={100}
                    onChange={(v) => change('bannerWidth', v)}
                  />
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={options.bannerHeight == null}
                      onChange={(e) => change('bannerHeight', e.target.checked ? null : 20)}
                    />
                    ارتفاع تلقائي
                  </label>
                  {options.bannerHeight != null && (
                    <NumberField
                      label="الارتفاع (ملم)"
                      value={options.bannerHeight}
                      min={1}
                      max={
                        (options.orientation === 'landscape' ? dims[0] : dims[1]) -
                        options.margins.top -
                        options.margins.bottom
                      }
                      onChange={(v) => change('bannerHeight', v)}
                    />
                  )}
                </div>
              </fieldset>
              <details>
                <summary>الهوامش (mm)</summary>
                <div className="grid grid-cols-2 gap-2">
                  {Object.entries({ top: 'أعلى', bottom: 'أسفل', right: 'يمين', left: 'يسار' }).map(
                    ([k, label]) => (
                      <NumberField
                        key={k}
                        label={label}
                        value={options.margins[k]}
                        min={0}
                        max={100}
                        onChange={(v) => change('margins', { ...options.margins, [k]: v })}
                      />
                    ),
                  )}
                </div>
              </details>
              {groups.map(([title, fields]) => (
                <details key={title} className="border-t border-page-border pt-2">
                  <summary>{title}</summary>
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    {Object.entries(fields).map(([k, label]) => (
                      <label key={k} className="flex gap-2">
                        <input
                          type="checkbox"
                          checked={options.visible[k]}
                          onChange={(e) => change('visible', { ...options.visible, [k]: e.target.checked })}
                        />
                        {label}
                      </label>
                    ))}
                  </div>
                </details>
              ))}
            </>
          )}
        </fieldset>
        <div className="min-w-0 overflow-hidden rounded-xl border border-page-border bg-page-subtle">
          <div className="flex justify-between p-2 text-sm">
            <b>معاينة القائمة</b>
            <bdi>{(options.orientation === 'landscape' ? [...dims].reverse() : dims).join(' × ')} mm</bdi>
          </div>
          {url ? (
            <iframe
              title="معاينة صفحات الفاتورة"
              className="h-[56vh] w-full border-0"
              src={url + '#view=FitH&toolbar=1'}
            />
          ) : (
            <p role="status" className="p-6">
              {error || activity || 'جارٍ تجهيز الصفحات…'}
              {error && (
                <button type="button" className={button} onClick={() => setPreviewOptions({ ...options })}>
                  إعادة المعاينة
                </button>
              )}
            </p>
          )}
        </div>
      </div>
      <div className="sticky bottom-0 z-10 space-y-2 border-t border-page-border bg-page-background pt-2">
        {(activity || notice || invalidCopies) && (
          <div
            role={failed || invalidCopies ? 'alert' : 'status'}
            className={
              'text-sm font-semibold ' +
              (failed || invalidCopies ? 'text-page-danger' : 'text-page-accent-text')
            }
          >
            {activity || (invalidCopies ? 'عدد النسخ يجب أن يكون عدداً صحيحاً من 1 إلى 20.' : notice)}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={blocked}
            className={
              onCommit
                ? button
                : 'rounded-lg bg-page-accent px-5 py-2 text-sm font-bold text-page-on-accent disabled:opacity-50'
            }
            onClick={() => run('print')}
          >
            {sample
              ? 'طباعة نموذج'
              : onCommit
                ? 'طباعة دون حفظ'
                : printFailed
                  ? 'إعادة محاولة الطباعة'
                  : 'طباعة القائمة'}
          </button>
          {onCommit && (
            <button
              type="button"
              disabled={blocked}
              onClick={() => run('commit')}
              className="rounded-lg bg-page-accent px-4 py-2 text-sm font-bold text-page-on-accent disabled:opacity-50"
            >
              {isEditing ? 'تأكيد التعديل والطباعة' : 'تأكيد البيع والطباعة'}
            </button>
          )}
          <button type="button" disabled={!url || busy} className={button} onClick={() => run('pdf')}>
            تصدير PDF
          </button>
          {picking && (
            <button type="button" className={button} disabled={busy} onClick={picking}>
              قائمة تجهيز
            </button>
          )}
          {(sample || advanced) && (
            <>
              <button type="button" disabled={blocked} className={button} onClick={() => run('save')}>
                {sample ? 'حفظ الإعدادات' : 'حفظ تفضيلات الطباعة للجهاز'}
              </button>
              <button
                type="button"
                disabled={busy}
                className={button}
                onClick={() => {
                  setOptions(saved);
                  setPreviewOptions(saved);
                  setNotice('');
                  setFailed(false);
                }}
              >
                تراجع
              </button>
            </>
          )}
          {onDismiss && (
            <button type="button" className={button + ' ms-auto'} disabled={busy} onClick={onDismiss}>
              {justSaved ? 'متابعة دون طباعة' : 'رجوع'}
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
