import React, { useMemo, useRef } from 'react';
import { Package, Trash2, AlertTriangle, Search, Edit3, SlidersHorizontal } from 'lucide-react';
import { COLUMN_LIMITS, FONT_CLASSES, ROW_CLASSES } from './salesListSettings';

const fmt = (v) =>
  Number.isFinite(Number(v))
    ? Number(v).toLocaleString('en-US', { maximumFractionDigits: 2 })
    : '—';

const round2 = (v) => Math.round((v + Number.EPSILON) * 100) / 100;

const baseField =
  'w-full min-w-0 rounded-md border border-slate-200 bg-white px-2 font-semibold text-slate-900 outline-none transition focus:border-teal-600 focus:ring-2 focus:ring-teal-600/10 disabled:border-transparent disabled:bg-transparent disabled:opacity-100';

const HEAD =
  'group relative border-b border-slate-200 px-2 py-2.5 align-middle';

export default function SalesListItemsTable({
  lines,
  onUpdateLine,
  onRemoveLine,
  onEditItem,
  disabled,
  onFocusSearch,
  onClearDraft,
  settings,
  onColumnResize,
  onOpenSettings,
}) {
  const font = FONT_CLASSES[settings.fontSize] || FONT_CLASSES.medium;
  const row = ROW_CLASSES[settings.rowSize] || ROW_CLASSES.normal;
  const widths = settings.columnWidths;
  const resizeRef = useRef(null);

  // ترتيب الأعمدة مثل الكاشير السريع: تسلسل، كود، اسم، تعبئة، سعر، كمية، إجمالي، ملاحظات، إجراءات
  const columns = useMemo(
    () =>
      [
        ['serial', '#', true],
        ['code', 'كود المادة', settings.showCode],
        ['item', 'اسم المادة', true],
        ['packaging', 'التعبئة', true],
        ['price', 'سعر الوحدة', true],
        ['quantity', 'الكمية', true],
        ['total', 'الإجمالي', true],
        ['notes', 'الملاحظات', settings.showNotes],
        ['actions', 'الإجراءات', true],
      ].filter((c) => c[2]),
    [settings.showCode, settings.showNotes]
  );

  const totalWidth = columns.reduce((s, [k]) => s + widths[k], 0);
  const pct = (k) => `${(widths[k] / totalWidth) * 100}%`;

  const demand = useMemo(() => {
    const m = new Map();
    for (const l of lines) {
      const k = `${l.warehouse_id}-${l.item_id}`;
      m.set(
        k,
        (m.get(k) || 0) +
          Math.max(0, Number(l.quantity) || 0) * (Number(l.packaging_factor) || 1)
      );
    }
    return m;
  }, [lines]);

  // السحب نحو اليسار يوسّع العمود (واجهة RTL)، كما في الكاشير
  const startResize = (e, key) => {
    e.preventDefault();
    e.stopPropagation();
    resizeRef.current = { key, startX: e.clientX, startWidth: widths[key], total: totalWidth };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const moveResize = (e) => {
    const r = resizeRef.current;
    if (!r) return;
    const tableW = e.currentTarget.closest('table')?.clientWidth || 1;
    // تحويل بكسلات الشاشة إلى وحدات العرض النسبية
    const delta = ((r.startX - e.clientX) / tableW) * r.total;
    const [min, max] = COLUMN_LIMITS[r.key];
    onColumnResize(r.key, Math.max(min, Math.min(max, r.startWidth + delta)));
  };
  const stopResize = () => {
    resizeRef.current = null;
  };

  const handle = (key) => (
    <button
      type="button"
      tabIndex={-1}
      aria-label={`تغيير عرض عمود ${key}`}
      title="اسحب لتغيير العرض"
      onPointerDown={(e) => startResize(e, key)}
      onPointerMove={moveResize}
      onPointerUp={stopResize}
      onPointerCancel={stopResize}
      className="absolute bottom-2 left-0 top-2 z-20 w-1 cursor-col-resize touch-none rounded-full bg-teal-500 opacity-0 transition-all duration-200 hover:!w-1.5 hover:!opacity-100 focus-visible:opacity-100 group-hover:opacity-100"
    />
  );

  const cellInput = `${baseField} ${row.input} ${font.input}`;

  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-slate-200 bg-white">
      <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-3 py-2">
        <h2 className="flex items-center gap-2 text-xs font-bold text-slate-800">
          <Package className="h-4 w-4 text-teal-700" />
          <span>مواد القائمة</span>
          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-bold tabular-nums text-slate-700">
            {lines.length}
          </span>
        </h2>

        <div className="flex items-center gap-2">
          <span className="hidden text-[11px] text-slate-500 sm:inline">الأسعار بالدينار العراقي</span>
          <button
            type="button"
            onClick={onOpenSettings}
            title="تخصيص حجم الخط والأعمدة"
            className="flex h-7 items-center gap-1 rounded-md border border-slate-200 px-2 text-[11px] font-bold text-slate-700 hover:bg-slate-50"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>تخصيص</span>
          </button>
          {onClearDraft && (
            <button
              type="button"
              onClick={onClearDraft}
              disabled={disabled || !lines.length}
              className="flex h-7 items-center gap-1 rounded-md border border-rose-200 px-2 text-[11px] font-bold text-rose-700 hover:bg-rose-50 disabled:opacity-35"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>تصفير القائمة</span>
            </button>
          )}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-auto overscroll-contain">
        <table
          dir="rtl"
          style={{ width: '100%', minWidth: 760, tableLayout: 'fixed' }}
          className="border-separate border-spacing-0 text-right"
        >
          <colgroup>
            {columns.map(([k]) => (
              <col key={k} style={{ width: pct(k) }} />
            ))}
          </colgroup>

          <thead className="sticky top-0 z-10 bg-[#F1F5F9] text-[11px] font-bold text-slate-600">
            <tr>
              {columns.map(([k, title]) => (
                <th
                  key={k}
                  scope="col"
                  className={`${HEAD} ${
                    ['serial', 'quantity', 'actions'].includes(k)
                      ? 'text-center'
                      : k === 'price' || k === 'total'
                        ? 'text-left'
                        : ''
                  }`}
                >
                  {k === 'actions' ? title : <span>{title}</span>}
                  {handle(k)}
                </th>
              ))}
            </tr>
          </thead>

          <tbody>
            {lines.map((l, i) => {
              const over =
                l.stock_base_qty != null &&
                l.stock_base_qty >= 0 &&
                (demand.get(`${l.warehouse_id}-${l.item_id}`) || 0) > l.stock_base_qty;
              const priceDiff = Number(l.unit_price) !== Number(l.approved_sell_price);
              const lineTotal = round2(
                Math.max(0, Number(l.quantity) || 0) * Math.max(0, Number(l.unit_price) || 0)
              );

              return (
                <tr
                  key={l.rowKey}
                  className={`odd:bg-white even:bg-slate-50/50 hover:bg-teal-50/40 [&>td]:border-b [&>td]:border-slate-100 [&>td]:px-2 [&>td]:align-middle ${row.pad}`}
                >
                  <td className={`text-center font-mono tabular-nums text-slate-400 ${font.cell}`}>
                    {i + 1}
                  </td>

                  {settings.showCode && (
                    <td className={`${font.cell} text-slate-600`}>
                      <span dir="ltr" className="block truncate text-right font-mono" title={l.item_code || ''}>
                        {l.item_code || '—'}
                      </span>
                    </td>
                  )}

                  <td className="!px-2.5">
                    <div className={`break-words font-bold text-slate-900 ${font.name}`}>{l.item_name}</div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-slate-500">
                      {l.warehouse_name && (
                        <span className="rounded bg-teal-50 px-1.5 py-0.5 font-semibold text-teal-800">
                          {l.warehouse_name}
                        </span>
                      )}
                      {over && (
                        <span
                          title="مجموع الطلب لجميع تعبئات المادة يتجاوز الرصيد المسجل"
                          className="inline-flex items-center gap-1 font-semibold text-amber-700"
                        >
                          <AlertTriangle className="h-3 w-3" />
                          <span>يتجاوز الرصيد المسجل</span>
                        </span>
                      )}
                    </div>
                  </td>

                  <td>
                    {l.packagings?.length > 1 ? (
                      <select
                        aria-label={`تعبئة ${l.item_name}`}
                        value={l.packaging_id}
                        disabled={disabled}
                        onChange={(e) => onUpdateLine(l.rowKey, { packaging_id: Number(e.target.value) })}
                        className={cellInput}
                      >
                        {l.packagings.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.unit_name}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className={`block truncate px-2 font-semibold text-slate-700 ${font.cell}`}>
                        {l.unit_name}
                      </span>
                    )}
                  </td>

                  <td>
                    <input
                      aria-label={`سعر ${l.item_name}`}
                      type="number"
                      min="0"
                      step="any"
                      value={l.unit_price}
                      disabled={disabled}
                      onFocus={(e) => e.target.select()}
                      onChange={(e) => onUpdateLine(l.rowKey, { unit_price: e.target.value })}
                      className={`${cellInput} text-left font-bold tabular-nums`}
                    />
                    {priceDiff && (
                      <div className="mt-0.5 text-left text-[10px] tabular-nums text-slate-500">
                        معتمد: {fmt(l.approved_sell_price)}
                      </div>
                    )}
                  </td>

                  <td>
                    <input
                      aria-label={`كمية ${l.item_name}`}
                      type="number"
                      min="0.000001"
                      step="any"
                      value={l.quantity}
                      disabled={disabled}
                      onFocus={(e) => e.target.select()}
                      onChange={(e) => onUpdateLine(l.rowKey, { quantity: e.target.value })}
                      className={`${cellInput} text-center font-bold tabular-nums`}
                    />
                  </td>

                  <td className={`!px-2.5 text-left font-bold tabular-nums text-slate-900 ${font.total}`}>
                    {fmt(lineTotal)}
                  </td>

                  {settings.showNotes && (
                    <td>
                      <input
                        aria-label={`ملاحظات ${l.item_name}`}
                        type="text"
                        value={l.notes ?? ''}
                        disabled={disabled}
                        onChange={(e) => onUpdateLine(l.rowKey, { notes: e.target.value })}
                        placeholder="ملاحظة..."
                        className={`${cellInput} font-normal`}
                      />
                    </td>
                  )}

                  <td className="!px-1.5 text-center">
                    <div className="flex items-center justify-center gap-1">
                      <button
                        type="button"
                        aria-label={`تفاصيل وتعديل ${l.item_name}`}
                        title="تفاصيل وتعديل المادة"
                        disabled={disabled}
                        onClick={() => onEditItem?.(l)}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-500 hover:border-teal-200 hover:bg-teal-50 hover:text-teal-700 disabled:opacity-30"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={`حذف ${l.item_name}`}
                        disabled={disabled}
                        onClick={() => onRemoveLine(l.rowKey)}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-rose-100 bg-white text-rose-500 hover:bg-rose-50 disabled:opacity-30"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>

        {!lines.length && (
          <div className="flex min-h-[190px] flex-col items-center justify-center gap-2 px-3 text-center">
            <Package className="h-8 w-8 text-slate-300" />
            <p className="text-sm font-bold text-slate-700">ابدأ بإضافة المواد</p>
            <p className="text-xs text-slate-500">ابحث عن مادة أو استدعِ قائمة من السجل.</p>
            <button
              type="button"
              disabled={disabled}
              onClick={onFocusSearch}
              className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-bold text-teal-800 hover:bg-teal-50 disabled:opacity-50"
            >
              <Search className="h-3.5 w-3.5" />
              <span>بحث عن مادة · F2</span>
            </button>
          </div>
        )}
      </div>
    </section>
  );
}