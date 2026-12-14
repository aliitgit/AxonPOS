import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Search, X, Loader2, Copy, History, Trash2, Plus } from 'lucide-react';

const PAGE_STEP = 25;
const fmt = (v) => Number(v || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });
const modes = { cash: 'نقدي', credit: 'آجل', partial: 'جزئي' };
const field =
  'h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 outline-none focus:border-teal-600';

export default function UnifiedSalesHistoryModal({
  open,
  onClose,
  loading,
  sales,
  onSelectSale,
  restoringId,
  error,
  onRetry,
  onDeleteSale,
  canRestore = true,
}) {
  const [query, setQuery] = useState('');
  const [source, setSource] = useState('all');
  const [payment, setPayment] = useState('all');
  const [date, setDate] = useState('');
  const [visibleLimit, setVisibleLimit] = useState(PAGE_STEP);

  const input = useRef(null);

  useEffect(() => {
    if (!open) return;
    setVisibleLimit(PAGE_STEP);
    input.current?.focus();
    const key = (e) => {
      if (e.key === 'Escape' && !restoringId) onClose();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [open, onClose, restoringId]);

  useEffect(() => {
    setVisibleLimit(PAGE_STEP);
  }, [query, source, payment, date]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return sales.filter(
      (s) =>
        (source === 'all' || s.sale_source === source) &&
        (payment === 'all' || s.payment_method === payment) &&
        (!date || String(s.invoice_date).slice(0, 10) === date) &&
        (!q ||
          [s.invoice_number, s.customer_name, s.customer_phone, s.customer_address].some((v) =>
            String(v ?? '')
              .toLowerCase()
              .includes(q)
          ))
    );
  }, [sales, query, source, payment, date]);

  const visibleSales = useMemo(
    () => filtered.slice(0, visibleLimit),
    [filtered, visibleLimit]
  );

  const hasMore = filtered.length > visibleLimit;

  if (!open) return null;

  return (
    <div
      dir="rtl"
      className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-950/50 p-3 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !restoringId) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-label="القوائم السابقة"
        className="flex max-h-[88dvh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
      >
        <header className="flex shrink-0 items-center justify-between border-b border-slate-200 px-4 py-3">
          <div className="flex items-center gap-2">
            <History className="h-5 w-5 text-teal-700" />
            <div>
              <h2 className="text-sm font-bold text-slate-900">القوائم السابقة</h2>
              <p className="text-[11px] text-slate-500">
                سجل موحد للكاشير وقوائم البيع · استدعاء كقائمة أو تعديل قائمة بيع
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={!!restoringId}
            aria-label="إغلاق"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 disabled:opacity-40"
          >
            <X className="h-5 w-5" />
          </button>
        </header>

        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2.5">
          <div className="relative min-w-[190px] flex-1">
            <Search className="absolute right-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              ref={input}
              className={`${field} w-full pr-9`}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="رقم القائمة، الزبون، الهاتف..."
            />
          </div>

          <div className="flex rounded-lg border border-slate-200 bg-white p-0.5">
            {[
              ['all', 'الكل'],
              ['sales_list', 'قوائم البيع'],
              ['pos', 'الكاشير'],
            ].map(([id, name]) => (
              <button
                key={id}
                type="button"
                aria-pressed={source === id}
                onClick={() => setSource(id)}
                className={`h-8 rounded-md px-2.5 text-xs font-bold ${
                  source === id ? 'bg-teal-700 text-white' : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                {name}
              </button>
            ))}
          </div>

          <select
            aria-label="طريقة الدفع"
            className={field}
            value={payment}
            onChange={(e) => setPayment(e.target.value)}
          >
            <option value="all">كل طرق الدفع</option>
            {Object.entries(modes).map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>

          <input
            type="date"
            aria-label="تاريخ القائمة"
            className={field}
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />

          {(query || date || source !== 'all' || payment !== 'all') && (
            <button
              type="button"
              className="text-xs font-bold text-teal-700"
              onClick={() => {
                setQuery('');
                setDate('');
                setSource('all');
                setPayment('all');
              }}
            >
              مسح الفلاتر
            </button>
          )}
        </div>

        <div className="min-h-[220px] flex-1 overflow-auto">
          {loading ? (
            <div className="flex h-56 items-center justify-center gap-2 text-xs text-slate-500">
              <Loader2 className="h-5 w-5 animate-spin text-teal-700" />
              جارٍ تحميل السجل...
            </div>
          ) : error ? (
            <div className="flex h-56 flex-col items-center justify-center gap-2 text-xs text-rose-700">
              {error}
              <button className={field} type="button" onClick={onRetry}>
                إعادة المحاولة
              </button>
            </div>
          ) : visibleSales.length === 0 ? (
            <div className="flex h-56 items-center justify-center text-xs text-slate-500">
              لا توجد قوائم مطابقة.
            </div>
          ) : (
            <>
              <table className="w-full min-w-[810px] border-separate border-spacing-0 text-right text-xs">
                <thead className="sticky top-0 z-10 bg-slate-100 text-[11px] text-slate-600">
                  <tr>
                    {[
                      'الرقم / التاريخ',
                      'الزبون',
                      'المصدر',
                      'الدفع',
                      'الإجمالي',
                      'المدفوع',
                      'المتبقي',
                      '',
                    ].map((v, i) => (
                      <th key={i} className="border-b border-slate-200 px-3 py-2.5">
                        {v}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {visibleSales.map((s) => (
                    <tr
                      key={s.id}
                      className="hover:bg-teal-50/50 [&>td]:border-b [&>td]:border-slate-100 [&>td]:px-3 [&>td]:py-2.5"
                    >
                      <td>
                        <div className="font-bold tabular-nums text-slate-900">
                          #{s.invoice_number}
                        </div>
                        <div className="text-[10px] text-slate-500">{s.invoice_date}</div>
                      </td>
                      <td>
                        <div className="font-semibold text-slate-800">
                          {s.customer_name || 'زبون نقدي'}
                        </div>
                        <div className="text-[10px] text-slate-500">{s.customer_phone}</div>
                      </td>
                      <td>
                        <span className="rounded-md bg-slate-100 px-1.5 py-1 text-[10px] font-bold text-slate-600">
                          {s.sale_source === 'sales_list' ? 'قائمة بيع' : 'كاشير'}
                        </span>
                      </td>
                      <td>{modes[s.payment_method] || s.payment_method}</td>
                      <td className="font-bold tabular-nums">{fmt(s.total_amount)}</td>
                      <td className="tabular-nums">{fmt(s.amount_received)}</td>
                      <td
                        className={`font-semibold tabular-nums ${
                          Number(s.outstanding_amount) > 0 ? 'text-amber-700' : 'text-slate-600'
                        }`}
                      >
                        {fmt(s.outstanding_amount)}
                      </td>
                      <td>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={!!restoringId || !canRestore}
                            onClick={() => onSelectSale(s)}
                            title={
                              s.sale_source === 'sales_list'
                                ? 'فتح القائمة في الصفحة بتفاصيلها لتعديلها أو حذفها'
                                : 'نسخ مواد فاتورة الكاشير كقائمة بيع جديدة'
                            }
                            className="flex h-8 items-center gap-1 rounded-lg border border-teal-200 bg-teal-50 px-2.5 text-xs font-bold text-teal-800 hover:bg-teal-100 disabled:opacity-50"
                          >
                            {String(restoringId) === String(s.id) ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                            {s.sale_source === 'sales_list' ? 'استدعاء / تعديل' : 'نسخ كقائمة'}
                          </button>

                          {s.sale_source === 'sales_list' && (
                            <button
                              type="button"
                              disabled={!!restoringId || !onDeleteSale}
                              onClick={() => onDeleteSale?.(s)}
                              title="حذف القائمة مع إرجاع المواد للمخزن وإسقاط الدين من حساب الزبون"
                              aria-label={`حذف القائمة ${s.invoice_number}`}
                              className="flex h-8 items-center gap-1 rounded-lg border border-rose-200 px-2 text-[11px] font-bold text-rose-600 hover:bg-rose-50 disabled:opacity-40"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              حذف
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {hasMore && (
                <div className="flex items-center justify-center gap-2 border-t border-slate-100 bg-slate-50/70 py-3">
                  <button
                    type="button"
                    disabled={!!restoringId}
                    onClick={() => setVisibleLimit((n) => n + PAGE_STEP)}
                    className="flex h-9 items-center gap-1.5 rounded-lg border border-teal-200 bg-white px-4 text-xs font-bold text-teal-800 shadow-xs hover:bg-teal-50 disabled:opacity-50"
                  >
                    <Plus className="h-4 w-4" />
                    <span>
                      عرض 25 قائمة إضافية ({Math.min(PAGE_STEP, filtered.length - visibleLimit)} متاحة)
                    </span>
                  </button>
                </div>
              )}
            </>
          )}
        </div>

        <footer className="flex shrink-0 items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-4 py-2 text-[11px] text-slate-500">
          <span>
            عرض {visibleSales.length} من {filtered.length} مطابقة (إجمالي المحمل: {sales.length})
          </span>
          {hasMore && (
            <button
              type="button"
              disabled={!!restoringId}
              onClick={() => setVisibleLimit((n) => n + PAGE_STEP)}
              className="font-bold text-teal-700 hover:underline disabled:opacity-50"
            >
              +25 قائمة أخرى
            </button>
          )}
        </footer>
      </section>
    </div>
  );
}