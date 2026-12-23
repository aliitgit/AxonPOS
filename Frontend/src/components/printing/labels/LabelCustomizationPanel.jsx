import React, { useState } from 'react';
import { ArrowUp, ArrowDown, RefreshCw, SlidersHorizontal } from 'lucide-react';

const titles = {
  name: 'اسم المادة',
  price: 'سعر البيع',
  unit: 'التعبئة',
  barcode: 'الباركود',
  digits: 'رقم الباركود',
  code: 'كود المادة',
  store: 'اسم المتجر',
  logo: 'الشعار',
  custom: 'عبارة مخصصة',
};
const sizes = ['30×20', '40×25', '40×30', '50×25', '50×30', '50×40', '60×40', '70×50', '100×50'];
const presets = [
  ['الاسم والسعر والباركود', 'name', 'price', 'barcode', 'digits'],
  ['السعر والباركود', 'price', 'barcode', 'digits'],
  ['الاسم والسعر', 'name', 'price'],
  ['الاسم فقط', 'name'],
  ['السعر فقط', 'price'],
  ['الباركود فقط', 'barcode'],
  ['عبارة فقط', 'custom'],
];
export const button =
  'inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-page-border bg-page-panel px-2.5 py-2 text-xs font-bold text-page-text hover:bg-page-hover disabled:opacity-45';
export const input =
  'block h-9 w-full min-w-0 rounded-lg border border-page-border bg-page-panel px-2 text-sm text-page-text focus:border-page-accent focus:outline-none focus:ring-1 focus:ring-page-accent';
export const block = 'rounded-xl border border-page-border bg-page-panel p-3';
const grid = 'grid grid-cols-2 gap-2';
export function Field({ title, children }) {
  return (
    <label className="flex min-w-0 flex-col gap-1 text-xs font-semibold text-page-secondary">
      {title}
      {children}
    </label>
  );
}
export function Numeric({ title, value, set, min = 0, max = 100, step = 'any' }) {
  return (
    <Field title={title}>
      <input
        className={input + ' invalid:border-page-danger'}
        type="number"
        dir="ltr"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => set(e.target.value === '' ? '' : Number(e.target.value))}
      />
    </Field>
  );
}
function Select({ title, value, set, list }) {
  return (
    <Field title={title}>
      <select className={input} value={value} onChange={(e) => set(e.target.value)}>
        {list.map(([key, text]) => (
          <option key={key} value={key}>
            {text}
          </option>
        ))}
      </select>
    </Field>
  );
}
function Toggle({ title, value, set }) {
  return (
    <label className="flex cursor-pointer items-center gap-2 text-xs font-bold">
      <input
        className="size-4 accent-page-accent"
        type="checkbox"
        checked={value}
        onChange={(e) => set(e.target.checked)}
      />
      {title}
    </label>
  );
}
export default function LabelCustomizationPanel({
  options: o,
  update,
  printers,
  refresh,
  refreshing,
  storeName,
}) {
  const [expanded, setExpanded] = useState('');
  const [custom, setCustom] = useState(false);
  const size = o.width + '×' + o.height;
  const num = (key, title, min, max, step) => (
    <Numeric {...{ title, min, max, step }} value={o[key]} set={(v) => update({ [key]: v })} />
  );
  const change = (key, patch) =>
    update({ elements: o.elements.map((e) => (e.key === key ? { ...e, ...patch } : e)) });
  const move = (i, d) => {
    const elements = [...o.elements];
    elements.splice(i + d, 0, ...elements.splice(i, 1));
    update({ elements });
  };
  return (
    <>
      <div className={block + ' space-y-2'}>
        <div className="flex items-end gap-2">
          <div className="min-w-0 flex-1">
            <Select
              title="طابعة الليبلات"
              value={o.deviceName}
              set={(deviceName) => update({ deviceName })}
              list={[
                ['', 'بدون ربط طابعة'],
                ['@default', 'طابعة Windows الافتراضية'],
                ...(o.deviceName &&
                o.deviceName !== '@default' &&
                !printers.some((p) => p.name === o.deviceName)
                  ? [[o.deviceName, o.deviceName + ' (غير متاحة)']]
                  : []),
                ...printers.map((p) => [p.name, p.displayName]),
              ]}
            />
          </div>
          <button
            type="button"
            className={button + ' h-9'}
            title="تحديث الطابعات"
            onClick={refresh}
            disabled={refreshing}
          >
            <RefreshCw size={16} className={refreshing ? 'animate-spin' : ''} />
          </button>
        </div>
        <div className={grid}>
          <Select
            title="القياس بالملم"
            value={!custom && sizes.includes(size) ? size : 'custom'}
            list={[...sizes.map((v) => [v, '⁦' + v + ' mm⁩']), ['custom', 'مخصص']]}
            set={(v) => {
              setCustom(v === 'custom');
              if (v !== 'custom') {
                const [width, height] = v.split('×').map(Number);
                update({ width, height });
              }
            }}
          />
          {num('copies', 'عدد النسخ', 1, 500, 1)}
          {(custom || !sizes.includes(size)) && (
            <>
              {num('width', 'العرض (ملم)', 10, 300)}
              {num('height', 'الارتفاع (ملم)', 10, 300)}
            </>
          )}
        </div>
        <details>
          <summary className="cursor-pointer py-1 text-xs font-bold text-page-accent-text">
            الدقة والهوامش والاتجاه
          </summary>
          <div className={grid + ' mt-2'}>
            <Select
              title="الدقة (DPI)"
              value={o.dpi}
              set={(v) => update({ dpi: Number(v) })}
              list={[203, 300, 600].map((n) => [n, n])}
            />
            <Select
              title="التدوير"
              value={o.rotation}
              set={(v) => update({ rotation: Number(v) })}
              list={[0, 90, 180, 270].map((n) => [n, n + '°'])}
            />
            <Select
              title="اتجاه النص"
              value={o.direction}
              set={(direction) => update({ direction })}
              list={[
                ['rtl', 'من اليمين'],
                ['ltr', 'من اليسار'],
              ]}
            />
            {num('gap', 'التباعد (ملم)', 0, 20)}
            {num('top', 'أعلى (ملم)')}
            {num('bottom', 'أسفل (ملم)')}
            {num('right', 'يمين (ملم)')}
            {num('left', 'يسار (ملم)')}
            <div className="col-span-2">
              <Toggle title="طباعة مباشرة دون تأكيد" value={o.direct} set={(direct) => update({ direct })} />
            </div>
          </div>
        </details>
      </div>
      <div className={block}>
        <Select
          title="قالب سريع"
          value=""
          list={[['', 'اختر لتغيير العناصر الظاهرة'], ...presets.map(([title]) => [title, title])]}
          set={(v) => {
            const preset = presets.find(([title]) => title === v);
            if (preset) {
              update({ elements: o.elements.map((e) => ({ ...e, visible: preset.includes(e.key) })) });
              setExpanded(preset.includes('custom') ? 'custom' : '');
            }
          }}
        />
        <div className="mt-2 divide-y divide-page-border">
          {o.elements.map((e, i) => {
            const k = e.key,
              title = titles[k],
              isText = k !== 'barcode' && k !== 'logo';
            return (
              <div key={k}>
                <div className="flex min-h-10 items-center gap-1">
                  <div className="flex-1">
                    <Toggle
                      title={title}
                      value={e.visible}
                      set={(visible) => {
                        change(k, { visible });
                        if (visible && ['store', 'custom', 'barcode'].includes(k)) setExpanded(k);
                      }}
                    />
                  </div>
                  {[-1, 1].map((d) => {
                    const Icon = d === -1 ? ArrowUp : ArrowDown;
                    return (
                      <button
                        type="button"
                        key={d}
                        title={(d === -1 ? 'تقديم ' : 'تأخير ') + title}
                        className="rounded-md p-1.5 hover:bg-page-hover disabled:opacity-25"
                        disabled={!o.elements[i + d]}
                        onClick={() => move(i, d)}
                      >
                        <Icon size={15} />
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    title={'تخصيص ' + title}
                    aria-expanded={expanded === k}
                    onClick={() => setExpanded(expanded === k ? '' : k)}
                    className={
                      'rounded-md p-1.5 text-page-accent-text hover:bg-page-hover ' +
                      (expanded === k ? 'bg-page-accent-soft' : '')
                    }
                  >
                    <SlidersHorizontal size={16} />
                  </button>
                </div>
                {expanded === k && (
                  <div className={grid + ' mb-2 rounded-lg bg-page-subtle p-2'}>
                    {['custom', 'store'].includes(k) && (
                      <div className="col-span-2">
                        <Field title={title}>
                          <input
                            className={input}
                            value={o[k]}
                            maxLength={250}
                            placeholder={k === 'store' ? storeName : 'أدخل العبارة'}
                            onChange={(ev) => update({ [k]: ev.target.value })}
                          />
                        </Field>
                      </div>
                    )}
                    {k === 'barcode' && (
                      <>
                        <div className="col-span-2">
                          <Select
                            title="نوع الباركود"
                            value={o.format}
                            set={(format) => update({ format })}
                            list={[
                              ['auto', 'تلقائي'],
                              ['code128', 'Code 128'],
                              ['ean13', 'EAN-13'],
                              ['ean8', 'EAN-8'],
                            ]}
                          />
                        </div>
                        {num('barWidth', 'العرض (%)', 10, 100)}
                        {num('barHeight', 'الارتفاع (ملم)', 2, 200)}
                      </>
                    )}
                    {k === 'logo' && num('logoHeight', 'الارتفاع (ملم)', 2, 100)}
                    {isText && (
                      <>
                        <Numeric
                          title="الخط (pt)"
                          min={4}
                          max={80}
                          value={e.size}
                          set={(size) => change(k, { size })}
                        />
                        <Numeric
                          title="أسطر النص"
                          min={1}
                          max={6}
                          step={1}
                          value={e.lines}
                          set={(lines) => change(k, { lines })}
                        />
                      </>
                    )}
                    <Select
                      title="المحاذاة"
                      value={e.align}
                      set={(align) => change(k, { align })}
                      list={[
                        ['right', 'يمين'],
                        ['center', 'وسط'],
                        ['left', 'يسار'],
                      ]}
                    />
                    <Numeric
                      title="مسافة قبله (ملم)"
                      max={20}
                      value={e.space}
                      set={(space) => change(k, { space })}
                    />
                    {isText && <Toggle title="خط عريض" value={e.bold} set={(bold) => change(k, { bold })} />}
                    {k === 'price' && (
                      <>
                        <Toggle
                          title="رمز العملة"
                          value={o.currency}
                          set={(currency) => update({ currency })}
                        />
                        <Toggle
                          title="فواصل الآلاف"
                          value={o.grouped}
                          set={(grouped) => update({ grouped })}
                        />
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </>
  );
}
