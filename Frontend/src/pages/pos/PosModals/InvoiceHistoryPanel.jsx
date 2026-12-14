import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Receipt, Loader2, Pencil, X, ChevronDown, AlertTriangle, Search } from 'lucide-react';
import { getSales } from '../../../api/cashersales/salesapi';

const PAGE_SIZE = 20;

// يقرأ التاريخ والوقت من النص الخام لتجنب تغيير التوقيت المحلي للمتصفح
const formatDateTime = (createdAt, invoiceDate) => {
  const match = String(createdAt || '').match(/^(\d{4})-(\d{2})-(\d{2})[T\s](\d{2}):(\d{2})/);
  if (!match) {
    const d = String(invoiceDate || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    return { date: d ? `${d[3]}/${d[2]}/${d[1]}` : '—', time: '' };
  }
  const [, year, month, day, hourStr, minute] = match;
  let hour = parseInt(hourStr, 10);
  const ampm = hour >= 12 ? 'PM' : 'AM';
  hour = hour % 12 || 12;
  return { date: `${day}/${month}/${year}`, time: `${String(hour).padStart(2, '0')}:${minute} ${ampm}` };
};

const normalizeText = (value) =>
  String(value ?? '')
    .toLocaleLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .trim();

/**
 * لستة فواتير الكاشير القديمة (الأحدث أولاً، 20 في كل مرة).
 * onOpenSale(sale) => Promise<boolean>: يفتح الفاتورة القديمة في تبويب قابل للتعديل.
 */
export default function InvoiceHistoryPanel({ customers = [], formatMoney, openedSaleIds = [], onOpenSale, onClose }) {
  const [sales, setSales] = useState([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [selectedId, setSelectedId] = useState(null);
  const [opening, setOpening] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const customerName = useCallback((id) => {
    if (id === null || id === undefined) return 'نقدي';
    const found = customers.find((c) => String(c.id) === String(id));
    return found?.name || 'نقدي';
  }, [customers]);

  const filteredSales = useMemo(() => {
    const normalized = normalizeText(searchQuery);
    if (!normalized) return sales;

    const terms = normalized.split(/\s+/).filter(Boolean);
    return sales.filter((sale) => {
      const invoiceNo = normalizeText(sale.invoice_number);
      const customerLabel = normalizeText(customerName(sale.customer_id));

      // مطابقة مباشرة لرقم القائمة أو اسم الزبون بالكامل
      if (invoiceNo.includes(normalized) || customerLabel.includes(normalized)) {
        return true;
      }

      // بحث ذكي متعدد الكلمات: كل كلمة يجب أن تظهر في رقم الفاتورة أو اسم الزبون
      return terms.every((term) => invoiceNo.includes(term) || customerLabel.includes(term));
    });
  }, [sales, searchQuery, customerName]);

  useEffect(() => {
    if (filteredSales.length === 0) {
      setSelectedId(null);
      return;
    }
    if (!filteredSales.some((s) => s.id === selectedId)) {
      setSelectedId(filteredSales[0].id);
    }
  }, [filteredSales, selectedId]);

  const loadPage = useCallback(async (offset) => {
    const res = await getSales({ limit: PAGE_SIZE, offset });
    return { rows: Array.isArray(res?.sales) ? res.sales : [], more: !!res?.has_more };
  }, []);

  const loadFirst = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const { rows, more } = await loadPage(0);
      setSales(rows);
      setHasMore(more);
      setSelectedId(rows[0]?.id ?? null);
    } catch (err) {
      setError(err?.message || 'تعذر جلب الفواتير.');
    } finally {
      setLoading(false);
    }
  }, [loadPage]);

  useEffect(() => { loadFirst(); }, [loadFirst]);

  const handleLoadMore = async () => {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    setError('');
    try {
      const { rows, more } = await loadPage(sales.length);
      setSales((current) => {
        const known = new Set(current.map((s) => s.id));
        return [...current, ...rows.filter((s) => !known.has(s.id))];
      });
      setHasMore(more);
    } catch (err) {
      setError(err?.message || 'تعذر جلب المزيد من الفواتير.');
    } finally {
      setLoadingMore(false);
    }
  };

  const selectedSale = filteredSales.find((s) => s.id === selectedId) || null;

  const handleOpen = async (sale = selectedSale) => {
    if (!sale || opening) return;
    setOpening(true);
    try {
      await onOpenSale?.(sale);
    } finally {
      setOpening(false);
    }
  };

  const hasSearch = searchQuery.trim().length > 0;

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-amber-50/40" dir="rtl">
      <div className="flex items-center justify-between gap-2 border-b border-amber-200 bg-amber-100/70 px-4 py-2.5">
        <div className="flex items-center gap-2 text-sm font-extrabold text-amber-900">
          <Receipt className="h-4 w-4" />
          <span>سجل الفواتير القديمة</span>
        </div>
        <span className="text-[11px] font-bold text-amber-700">
          {hasSearch ? `عرض ${filteredSales.length} من ${sales.length}` : `تم تحميل ${sales.length} فاتورة`}
        </span>
      </div>

      {/* شريط البحث الذكي برقم القائمة أو اسم الزبون */}
      <div className="border-b border-amber-200/80 bg-white px-3 py-2">
        <div className="relative flex items-center">
          <Search className="pointer-events-none absolute right-3 h-4 w-4 text-amber-600" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setSearchQuery('');
              if (e.key === 'Enter' && selectedSale) {
                e.preventDefault();
                handleOpen(selectedSale);
              }
            }}
            placeholder="ابحث برقم القائمة أو اسم الزبون..."
            aria-label="بحث برقم القائمة أو اسم الزبون"
            className="h-9 w-full rounded-xl border border-amber-200 bg-amber-50/40 pr-9 pl-8 text-xs font-bold text-slate-800 outline-none transition placeholder:font-medium placeholder:text-slate-400 focus:border-amber-500 focus:bg-white focus:ring-2 focus:ring-amber-100"
          />
          {hasSearch && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              title="مسح البحث"
              aria-label="مسح البحث"
              className="absolute left-2 flex h-6 w-6 items-center justify-center rounded-lg text-slate-400 transition hover:bg-amber-100 hover:text-amber-800"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {loading ? (
          <div className="flex h-full min-h-56 flex-col items-center justify-center gap-3 text-amber-700">
            <Loader2 className="h-7 w-7 animate-spin" />
            <p className="text-xs font-semibold">جارٍ تحميل الفواتير...</p>
          </div>
        ) : error && sales.length === 0 ? (
          <div className="flex h-full min-h-56 flex-col items-center justify-center gap-3 px-5 text-center">
            <AlertTriangle className="h-7 w-7 text-rose-500" />
            <p className="text-sm font-bold text-rose-700">{error}</p>
            <button type="button" onClick={loadFirst} className="rounded-xl bg-amber-600 px-4 py-2 text-xs font-bold text-white hover:bg-amber-700">إعادة المحاولة</button>
          </div>
        ) : filteredSales.length === 0 ? (
          <div className="flex h-full min-h-56 flex-col items-center justify-center gap-2 px-4 text-center text-slate-400">
            <Receipt className="h-8 w-8" />
            <p className="text-sm font-bold">
              {hasSearch ? 'لا توجد فواتير مطابقة لبحثك' : 'لا توجد فواتير سابقة'}
            </p>
            {hasSearch && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="mt-1 rounded-xl border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-extrabold text-amber-800 transition hover:bg-amber-100"
              >
                إظهار كل الفواتير المحمّلة
              </button>
            )}
          </div>
        ) : (
          <table className="w-full table-fixed border-separate border-spacing-0 text-center text-sm">
            <colgroup>
              <col style={{ width: '40px' }} />
              <col style={{ width: '28%' }} />
              <col style={{ width: '22%' }} />
              <col style={{ width: '27%' }} />
              <col style={{ width: '23%' }} />
            </colgroup>
            <thead className="sticky top-0 z-10 bg-amber-100">
              <tr className="text-[11px] font-extrabold text-amber-900">
                <th className="border-b border-amber-200 px-2 py-2.5">ت</th>
                <th className="border-b border-amber-200 px-2 py-2.5">الزبون</th>
                <th className="border-b border-amber-200 px-2 py-2.5">رقم الفاتورة</th>
                <th className="border-b border-amber-200 px-2 py-2.5">التاريخ والوقت</th>
                <th className="border-b border-amber-200 px-2 py-2.5">الإجمالي</th>
              </tr>
            </thead>
            <tbody>
              {filteredSales.map((sale, index) => {
                const isSelected = sale.id === selectedId;
                const isOpened = openedSaleIds.includes(sale.id);
                const { date, time } = formatDateTime(sale.created_at, sale.invoice_date);
                return (
                  <tr
                    key={sale.id}
                    onClick={() => setSelectedId(sale.id)}
                    onDoubleClick={() => handleOpen(sale)}
                    className={`cursor-pointer transition-colors ${isSelected ? 'bg-amber-200/70' : 'hover:bg-amber-100/60'}`}
                  >
                    <td className="border-b border-amber-100 px-1 py-2.5 font-mono text-xs font-bold text-slate-500">{index + 1}</td>
                    <td className="border-b border-amber-100 px-2 py-2.5">
                      <span className="block truncate text-xs font-extrabold text-slate-800" title={customerName(sale.customer_id)}>{customerName(sale.customer_id)}</span>
                    </td>
                    <td className="border-b border-amber-100 px-2 py-2.5">
                      <span className="block truncate font-mono text-xs font-bold text-slate-700" dir="ltr" title={sale.invoice_number}>{sale.invoice_number}</span>
                      {isOpened && <span className="mt-0.5 inline-block rounded bg-amber-500 px-1.5 text-[9px] font-extrabold text-white">مفتوحة</span>}
                    </td>
                    <td className="border-b border-amber-100 px-2 py-2.5">
                      <span className="block font-mono text-[11px] font-bold text-slate-700" dir="ltr">{date}</span>
                      <span className="block font-mono text-[10px] text-slate-500" dir="ltr">{time}</span>
                    </td>
                    <td className="border-b border-amber-100 px-2 py-2.5 font-mono text-xs font-extrabold text-teal-700">
                      {formatMoney ? formatMoney(sale.total_amount) : sale.total_amount}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {error && sales.length > 0 && <p className="px-4 py-2 text-center text-[11px] font-bold text-rose-600">{error}</p>}
      </div>

      <div className="shrink-0 border-t border-amber-200 bg-amber-50 p-3 sm:p-4">
        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() => handleOpen()}
            disabled={!selectedSale || opening}
            className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl bg-amber-600 px-2 text-xs font-extrabold text-white shadow-md transition hover:bg-amber-700 disabled:opacity-40"
          >
            {opening ? <Loader2 className="h-4 w-4 animate-spin" /> : <Pencil className="h-4 w-4" />}
            فتح وتعديل
          </button>
          <button
            type="button"
            onClick={handleLoadMore}
            disabled={!hasMore || loadingMore || loading}
            title={hasMore ? 'جلب 20 فاتورة أقدم' : 'لا توجد فواتير أقدم'}
            className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl border border-amber-300 bg-white px-2 text-xs font-extrabold text-amber-800 transition hover:bg-amber-100 disabled:opacity-40"
          >
            {loadingMore ? <Loader2 className="h-4 w-4 animate-spin" /> : <ChevronDown className="h-4 w-4" />}
            {hasMore || loading ? 'عرض الأقدم' : 'لا يوجد أقدم'}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2 text-xs font-extrabold text-slate-600 transition hover:bg-slate-50"
          >
            <X className="h-4 w-4" />
            إغلاق اللستة
          </button>
        </div>
      </div>
    </div>
  );
}
