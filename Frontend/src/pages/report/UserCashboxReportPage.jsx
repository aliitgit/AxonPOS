import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Landmark,
  Search,
  Calendar,
  Printer,
  RotateCcw,
  Loader2,
  AlertCircle,
  AlertTriangle,
  Banknote,
  Receipt,
  FileText,
  Package,
  RefreshCw,
  FileSearch,
  X,
} from 'lucide-react';
import DatePicker, { registerLocale } from 'react-datepicker';
import 'react-datepicker/dist/react-datepicker.css';
import ar from 'date-fns/locale/ar';
import { apiRequest } from '../../api/client';
import ThemedPage from '../constants/ThemedPage';

registerLocale('ar', ar);

const parseIsoLocal = (isoStr) => {
  if (!isoStr || typeof isoStr !== 'string') return null;
  const parts = isoStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return null;
  return new Date(parts[0], parts[1] - 1, parts[2]);
};

const toIsoDate = (d) => {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const formatMoney = (val) => {
  const num = Number(val);
  if (!Number.isFinite(num)) return '0';
  return num.toLocaleString('en-US', { maximumFractionDigits: 0 });
};

const DATE_PRESETS = [
  { id: 'today', label: 'اليوم' },
  { id: 'yesterday', label: 'أمس' },
  { id: 'last_7_days', label: 'آخر 7 أيام' },
  { id: 'this_month', label: 'هذا الشهر' },
  { id: 'custom', label: 'فترة مخصصة' },
];

const getRangeByPreset = (presetId) => {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  const d = now.getDate();

  switch (presetId) {
    case 'yesterday':
      return { from: toIsoDate(new Date(y, m, d - 1)), to: toIsoDate(new Date(y, m, d - 1)) };
    case 'last_7_days':
      return { from: toIsoDate(new Date(y, m, d - 6)), to: toIsoDate(new Date(y, m, d)) };
    case 'this_month':
      return { from: toIsoDate(new Date(y, m, 1)), to: toIsoDate(new Date(y, m, d)) };
    case 'today':
    default:
      return { from: toIsoDate(new Date(y, m, d)), to: toIsoDate(new Date(y, m, d)) };
  }
};

const formatPayMethod = (method) => {
  const m = String(method || '').toLowerCase();
  if (m === 'cash' || m === 'نقد' || m === 'نقدي') return 'نقدي';
  if (m === 'card' || m === 'بطاقة') return 'بطاقة';
  if (m === 'transfer' || m === 'تحويل' || m === 'zaincash' || m === 'qi') return 'تحويل';
  if (m === 'credit' || m === 'آجل') return 'آجل';
  return method || 'نقدي';
};

export default function UserCashboxReportPage() {
  const todayIso = toIsoDate(new Date());
  const [datePreset, setDatePreset] = useState('today');
  const [fromDate, setFromDate] = useState(todayIso);
  const [toDate, setToDate] = useState(todayIso);

  const [users, setUsers] = useState([]);
  const [warehouses, setWarehouses] = useState([]);
  const [selectedUserId, setSelectedUserId] = useState('all');
  const [selectedWarehouseId, setSelectedWarehouseId] = useState('all');
  const [entryType, setEntryType] = useState('all'); // all | sales | vouchers
  const [paymentMethod, setPaymentMethod] = useState('all'); // all | cash | non_cash
  const [priceThreshold, setPriceThreshold] = useState('250');
  const [onlyAlerts, setOnlyAlerts] = useState(false);
  const [viewMode, setViewMode] = useState('general'); // general | items
  const [searchQuery, setSearchQuery] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [generalEntries, setGeneralEntries] = useState([]);
  const [itemEntries, setItemEntries] = useState([]);
  const [summary, setSummary] = useState({
    sales_count: 0,
    vouchers_count: 0,
    total_operations: 0,
    sales_total_value: 0,
    sales_discount_total: 0,
    sales_outstanding: 0,
    sales_cash_in: 0,
    vouchers_cash_in: 0,
    total_cash_in: 0,
    cash_only_total: 0,
    other_methods_in: 0,
    price_alerts_count: 0,
    sold_items_count: 0,
  });

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await apiRequest('/api/reports/cashbox?mode=filters', { method: 'GET' });
        if (!active) return;
        if (Array.isArray(res?.users)) setUsers(res.users);
        if (Array.isArray(res?.warehouses)) setWarehouses(res.warehouses);
      } catch {
        // تجاهل بهدوء
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const handlePresetChange = (presetId) => {
    setDatePreset(presetId);
    if (presetId !== 'custom') {
      const range = getRangeByPreset(presetId);
      setFromDate(range.from);
      setToDate(range.to);
    }
  };

  const loadReport = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (fromDate) params.set('from', fromDate);
      if (toDate) params.set('to', toDate);
      if (selectedUserId !== 'all') params.set('user_id', String(selectedUserId));
      if (selectedWarehouseId !== 'all') params.set('warehouse_id', String(selectedWarehouseId));
      if (entryType !== 'all') params.set('type', entryType);
      if (paymentMethod !== 'all') params.set('payment_method', paymentMethod);
      if (onlyAlerts) params.set('only_alerts', '1');
      if (priceThreshold !== '' && Number.isFinite(Number(priceThreshold)) && Number(priceThreshold) >= 0) {
        params.set('price_threshold', String(priceThreshold));
      }

      const res = await apiRequest(`/api/reports/cashbox?${params.toString()}`, { method: 'GET' });
      setGeneralEntries(Array.isArray(res?.general_entries) ? res.general_entries : []);
      setItemEntries(Array.isArray(res?.item_entries) ? res.item_entries : []);
      if (res?.summary) {
        setSummary({
          sales_count: Number(res.summary.sales_count || 0),
          vouchers_count: Number(res.summary.vouchers_count || 0),
          total_operations: Number(res.summary.total_operations || 0),
          sales_total_value: Number(res.summary.sales_total_value || 0),
          sales_discount_total: Number(res.summary.sales_discount_total || 0),
          sales_outstanding: Number(res.summary.sales_outstanding || 0),
          sales_cash_in: Number(res.summary.sales_cash_in || 0),
          vouchers_cash_in: Number(res.summary.vouchers_cash_in || 0),
          total_cash_in: Number(res.summary.total_cash_in || 0),
          cash_only_total: Number(res.summary.cash_only_total || 0),
          other_methods_in: Number(res.summary.other_methods_in || 0),
          price_alerts_count: Number(res.summary.price_alerts_count || 0),
          sold_items_count: Number(res.summary.sold_items_count || 0),
        });
      }
    } catch (err) {
      setError(err?.message || 'تعذر جلب كشف الصندوق.');
    } finally {
      setLoading(false);
    }
  }, [fromDate, toDate, selectedUserId, selectedWarehouseId, entryType, paymentMethod, onlyAlerts, priceThreshold]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  const filteredGeneral = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return generalEntries;
    return generalEntries.filter(
      (row) =>
        String(row.reference_no || '').toLowerCase().includes(q) ||
        String(row.customer_name || '').toLowerCase().includes(q) ||
        String(row.user_name || '').toLowerCase().includes(q) ||
        String(row.notes || '').toLowerCase().includes(q)
    );
  }, [generalEntries, searchQuery]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return itemEntries;
    return itemEntries.filter(
      (row) =>
        String(row.invoice_number || '').toLowerCase().includes(q) ||
        String(row.item_name || '').toLowerCase().includes(q) ||
        String(row.item_code || '').toLowerCase().includes(q) ||
        String(row.customer_name || '').toLowerCase().includes(q) ||
        String(row.user_name || '').toLowerCase().includes(q)
    );
  }, [itemEntries, searchQuery]);

  const selectedUserLabel = useMemo(() => {
    if (selectedUserId === 'all') return 'كل المستخدمين';
    return users.find((u) => String(u.id) === String(selectedUserId))?.name || 'مستخدم محدد';
  }, [selectedUserId, users]);

  const resetAllFilters = () => {
    const t = toIsoDate(new Date());
    setDatePreset('today');
    setFromDate(t);
    setToDate(t);
    setSelectedUserId('all');
    setSelectedWarehouseId('all');
    setEntryType('all');
    setPaymentMethod('all');
    setPriceThreshold('250');
    setOnlyAlerts(false);
    setSearchQuery('');
  };

  return (
    <ThemedPage className="themed-report px-3 py-4 sm:px-5 sm:py-5 lg:px-7 lg:py-6">
      <div className="mx-auto w-full max-w-[1620px] space-y-5">
        {/* رأس الصفحة */}
        <header className="flex flex-col gap-4 rounded-[22px] border border-page-border/80 bg-page-panel px-4 py-4 shadow-[0_5px_22px_-18px_rgba(15,23,42,0.24)] sm:flex-row sm:items-center sm:justify-between sm:px-6 sm:py-5 print:shadow-none">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-page-accent-soft text-page-accent-text ring-1 ring-inset ring-page-accent/25">
              <Landmark className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-lg font-black tracking-tight text-page-text sm:text-xl">كشف صندوق المستخدم</h1>
                <span className="rounded-full bg-page-accent-soft px-2.5 py-1 text-page-caption font-extrabold text-page-accent-text">
                  {selectedUserLabel}
                </span>
              </div>
              <p className="mt-1 text-xs leading-5 text-page-muted sm:text-[length:calc(var(--app-font-size)*13/14)]">
                مراجعة المبيعات والمقبوضات حسب المستخدم والفترة مع كشف عام للفواتير، كشف تفصيلي للمواد، وتنبيهات تغيّر الأسعار
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:justify-end">
            <div className="inline-flex h-10 items-center gap-2 rounded-xl bg-page-subtle px-3 text-page-label font-semibold text-page-muted ring-1 ring-inset ring-page-border/80">
              <Calendar className="h-3.5 w-3.5 text-page-accent-text" />
              <span>الفترة</span>
              <bdi className="tabular-nums font-bold text-page-secondary">
                {fromDate || '—'} — {toDate || '—'}
              </bdi>
            </div>

            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-page-border bg-page-panel px-4 text-xs font-extrabold text-page-secondary transition hover:border-page-accent hover:bg-page-accent-soft/50 hover:text-page-accent-text cursor-pointer print:hidden"
            >
              <Printer className="h-4 w-4" />
              طباعة الكشف
            </button>
          </div>
        </header>

        {/* بطاقات ملخص الصندوق والمبيعات والتنبيهات */}
        <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
          <div className="relative overflow-hidden rounded-[20px] border border-page-accent/40 bg-page-accent-soft p-5 shadow-[0_5px_22px_-18px_rgba(15,23,42,0.2)] sm:col-span-2 xl:col-span-2">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-extrabold text-page-accent-text">إجمالي المقبوضات في الصندوق</p>
                <p className="mt-1 text-page-label text-page-muted">مقبوضات الفواتير + مقبوضات سندات القبض</p>
              </div>
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-page-panel/85 text-page-accent-text">
                <Landmark className="h-[18px] w-[18px]" />
              </span>
            </div>
            <div className="mt-4 flex flex-wrap items-end justify-between gap-2">
              <p className="tabular-nums text-[length:calc(var(--app-font-size)*27/14)] font-black leading-none tracking-tight text-page-accent-text sm:text-[length:calc(var(--app-font-size)*31/14)]">
                {formatMoney(summary.total_cash_in)} <span className="text-xs font-extrabold">د.ع</span>
              </p>
              <span className="rounded-full bg-page-panel/85 px-2.5 py-1 text-page-caption font-extrabold text-page-accent-text">
                {summary.total_operations} حركة
              </span>
            </div>
            <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-page-border pt-3">
              <span className="inline-flex items-center gap-1.5 text-page-label font-bold text-page-secondary">
                <Banknote className="h-3.5 w-3.5 text-page-accent-text" />
                نقدي <b className="tabular-nums text-page-text">{formatMoney(summary.cash_only_total)}</b>
              </span>
              <span className="inline-flex items-center gap-1.5 text-page-label font-bold text-page-secondary">
                <Receipt className="h-3.5 w-3.5 text-page-info" />
                سندات قبض <b className="tabular-nums text-page-text">{formatMoney(summary.vouchers_cash_in)}</b>
              </span>
            </div>
          </div>

          <div className="rounded-[20px] border border-page-border/80 bg-page-panel p-4 shadow-[0_5px_22px_-18px_rgba(15,23,42,0.2)]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-page-muted">إجمالي المبيعات</span>
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-page-subtle text-page-secondary">
                <FileText className="h-4 w-4" />
              </span>
            </div>
            <p className="mt-4 tabular-nums text-[length:calc(var(--app-font-size)*22/14)] font-black tracking-tight text-page-text">
              {formatMoney(summary.sales_total_value)}
            </p>
            <p className="mt-2 text-page-label text-page-muted">
              <b className="tabular-nums text-page-secondary">{summary.sales_count}</b> فاتورة • مقبوضها{' '}
              <b className="tabular-nums text-page-accent-text">{formatMoney(summary.sales_cash_in)}</b>
            </p>
          </div>

          <div className="rounded-[20px] border border-page-border/80 bg-page-panel p-4 shadow-[0_5px_22px_-18px_rgba(15,23,42,0.2)]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-page-muted">المتبقي الآجل</span>
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-page-warning-soft text-page-warning">
                <AlertCircle className="h-4 w-4" />
              </span>
            </div>
            <p className="mt-4 tabular-nums text-[length:calc(var(--app-font-size)*22/14)] font-black tracking-tight text-page-warning">
              {formatMoney(summary.sales_outstanding)}
            </p>
            <p className="mt-2 text-page-label text-page-muted">
              خصومات الفواتير <b className="tabular-nums text-page-secondary">{formatMoney(summary.sales_discount_total)}</b>
            </p>
          </div>

          <div className="rounded-[20px] border border-page-border/80 bg-page-panel p-4 shadow-[0_5px_22px_-18px_rgba(15,23,42,0.2)]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-page-muted">تنبيهات تغيّر الأسعار</span>
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-page-danger-soft text-page-danger">
                <AlertTriangle className="h-4 w-4" />
              </span>
            </div>
            <p className="mt-4 tabular-nums text-[length:calc(var(--app-font-size)*22/14)] font-black tracking-tight text-page-danger">
              {summary.price_alerts_count}
            </p>
            <p className="mt-2 text-page-label text-page-muted">
              من أصل <b className="tabular-nums text-page-secondary">{summary.sold_items_count}</b> سطر مادة مباعة
            </p>
          </div>
        </section>

        {/* الفلاتر */}
        <section className="rounded-[20px] border border-page-border/80 bg-page-panel p-4 shadow-[0_5px_22px_-18px_rgba(15,23,42,0.2)] sm:p-5 print:hidden">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <h2 className="text-sm font-black text-page-text">تصفية كشف الصندوق</h2>
              <p className="mt-1 text-page-label text-page-muted">اختر المستخدم والفترة وضبط عتبة تنبيه تغيّر السعر</p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 rounded-xl bg-page-subtle p-1 ring-1 ring-inset ring-page-border/70">
              {DATE_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handlePresetChange(preset.id)}
                  className={`h-8 rounded-lg px-3 text-page-label font-bold transition cursor-pointer ${
                    datePreset === preset.id
                      ? 'bg-page-panel text-page-accent-text shadow-sm ring-1 ring-inset ring-page-border/80'
                      : 'text-page-muted hover:bg-page-panel/70 hover:text-page-text'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-3 border-t border-page-border pt-4 sm:grid-cols-2 xl:grid-cols-12">
            <div className="xl:col-span-2">
              <label className="mb-1.5 block text-page-label font-extrabold text-page-secondary">من تاريخ</label>
              <div className="relative">
                <Calendar className="pointer-events-none absolute right-3 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-page-muted" />
                <DatePicker
                  locale="ar"
                  dateFormat="yyyy-MM-dd"
                  selected={parseIsoLocal(fromDate)}
                  onChange={(date) => {
                    setDatePreset('custom');
                    setFromDate(date ? toIsoDate(date) : '');
                  }}
                  maxDate={parseIsoLocal(toDate) || undefined}
                  wrapperClassName="w-full"
                  className="h-11 w-full rounded-xl border border-page-border bg-page-subtle pr-10 pl-3 text-center tabular-nums text-xs font-bold text-page-text outline-none focus:border-page-accent focus:bg-page-panel"
                />
              </div>
            </div>

            <div className="xl:col-span-2">
              <label className="mb-1.5 block text-page-label font-extrabold text-page-secondary">إلى تاريخ</label>
              <div className="relative">
                <Calendar className="pointer-events-none absolute right-3 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-page-muted" />
                <DatePicker
                  locale="ar"
                  dateFormat="yyyy-MM-dd"
                  selected={parseIsoLocal(toDate)}
                  onChange={(date) => {
                    setDatePreset('custom');
                    setToDate(date ? toIsoDate(date) : '');
                  }}
                  minDate={parseIsoLocal(fromDate) || undefined}
                  wrapperClassName="w-full"
                  className="h-11 w-full rounded-xl border border-page-border bg-page-subtle pr-10 pl-3 text-center tabular-nums text-xs font-bold text-page-text outline-none focus:border-page-accent focus:bg-page-panel"
                />
              </div>
            </div>

            <div className="xl:col-span-2">
              <label className="mb-1.5 block text-page-label font-extrabold text-page-secondary">المستخدم</label>
              <select
                dir="rtl"
                value={selectedUserId}
                onChange={(e) => setSelectedUserId(e.target.value)}
                className="h-11 w-full rounded-xl border border-page-border bg-page-subtle px-3 text-xs font-bold text-page-text outline-none focus:border-page-accent focus:bg-page-panel cursor-pointer"
              >
                <option value="all">كل المستخدمين</option>
                {users.map((u) => (
                  <option key={u.id} value={String(u.id)}>
                    {u.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="xl:col-span-2">
              <label className="mb-1.5 block text-page-label font-extrabold text-page-secondary">نوع الحركة</label>
              <select
                dir="rtl"
                value={entryType}
                onChange={(e) => setEntryType(e.target.value)}
                className="h-11 w-full rounded-xl border border-page-border bg-page-subtle px-3 text-xs font-bold text-page-text outline-none focus:border-page-accent focus:bg-page-panel cursor-pointer"
              >
                <option value="all">الكل (مبيعات + سندات قبض)</option>
                <option value="sales">فواتير البيع فقط</option>
                <option value="vouchers">سندات القبض فقط</option>
              </select>
            </div>

            <div className="xl:col-span-2">
              <label className="mb-1.5 block text-page-label font-extrabold text-page-secondary">طريقة القبض</label>
              <select
                dir="rtl"
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
                className="h-11 w-full rounded-xl border border-page-border bg-page-subtle px-3 text-xs font-bold text-page-text outline-none focus:border-page-accent focus:bg-page-panel cursor-pointer"
              >
                <option value="all">كل الطرق</option>
                <option value="cash">نقدي فقط</option>
                <option value="non_cash">تحويل / بطاقة فقط</option>
              </select>
            </div>

            <div className="xl:col-span-2">
              <label className="mb-1.5 block text-page-label font-extrabold text-page-secondary">فرق السعر للتنبيه (د.ع)</label>
              <input
                type="number"
                min="0"
                step="50"
                value={priceThreshold}
                onChange={(e) => setPriceThreshold(e.target.value)}
                className="h-11 w-full rounded-xl border border-page-border bg-page-subtle px-3 tabular-nums text-xs font-bold text-page-text outline-none focus:border-page-accent focus:bg-page-panel"
              />
            </div>

            <div className="sm:col-span-2 xl:col-span-5">
              <label className="mb-1.5 block text-page-label font-extrabold text-page-secondary">بحث</label>
              <div className="relative">
                <Search className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-page-muted" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="رقم الفاتورة أو السند، اسم المادة، الزبون، أو المستخدم..."
                  className="h-11 w-full rounded-xl border border-page-border bg-page-subtle pr-10 pl-9 text-xs font-semibold text-page-text outline-none focus:border-page-accent focus:bg-page-panel"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute left-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-page-muted hover:bg-page-hover hover:text-page-secondary cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div className="xl:col-span-2">
              <label className="mb-1.5 block text-page-label font-extrabold text-page-secondary">المخزن</label>
              <select
                dir="rtl"
                value={selectedWarehouseId}
                onChange={(e) => setSelectedWarehouseId(e.target.value)}
                className="h-11 w-full rounded-xl border border-page-border bg-page-subtle px-3 text-xs font-bold text-page-text outline-none focus:border-page-accent focus:bg-page-panel cursor-pointer"
              >
                <option value="all">كل المخازن</option>
                {warehouses.map((w) => (
                  <option key={w.id} value={String(w.id)}>
                    {w.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-end gap-2 sm:col-span-2 xl:col-span-5">
              <button
                type="button"
                onClick={() => setOnlyAlerts((v) => !v)}
                className={`inline-flex h-11 flex-1 items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-extrabold transition cursor-pointer ${
                  onlyAlerts
                    ? 'border-page-danger/60 bg-page-danger-soft text-page-danger'
                    : 'border-page-border bg-page-panel text-page-secondary hover:bg-page-hover'
                }`}
              >
                <AlertTriangle className="h-4 w-4 text-page-danger" />
                <span>تنبيهات السعر فقط</span>
              </button>

              <button
                type="button"
                onClick={loadReport}
                disabled={loading}
                className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl bg-page-accent px-4 text-xs font-extrabold text-page-on-accent transition hover:bg-page-accent-hover disabled:opacity-55 cursor-pointer"
              >
                {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                <span>تحديث</span>
              </button>

              <button
                type="button"
                onClick={resetAllFilters}
                title="إعادة ضبط الفلاتر"
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-page-border bg-page-panel text-page-muted hover:bg-page-hover hover:text-page-text cursor-pointer"
              >
                <RotateCcw className="h-4 w-4" />
              </button>
            </div>
          </div>
        </section>

        {/* التبديل بين الكشف العام للفواتير والكشف التفصيلي للمواد */}
        <section className="overflow-hidden rounded-[20px] border border-page-border/80 bg-page-panel shadow-[0_5px_22px_-18px_rgba(15,23,42,0.2)] print:shadow-none">
          <div className="flex flex-col gap-3 border-b border-page-border px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
            <div className="inline-flex rounded-xl bg-page-subtle p-1 print:hidden">
              <button
                type="button"
                onClick={() => setViewMode('general')}
                className={`inline-flex h-9 items-center gap-2 rounded-lg px-3.5 text-xs font-extrabold transition cursor-pointer ${
                  viewMode === 'general'
                    ? 'bg-page-panel text-page-accent-text shadow-sm'
                    : 'text-page-secondary hover:text-page-text'
                }`}
              >
                <FileText className="h-3.5 w-3.5 text-page-accent-text" />
                <span>كشف عام للفواتير والقبض ({filteredGeneral.length})</span>
              </button>

              <button
                type="button"
                onClick={() => setViewMode('items')}
                className={`inline-flex h-9 items-center gap-2 rounded-lg px-3.5 text-xs font-extrabold transition cursor-pointer ${
                  viewMode === 'items'
                    ? 'bg-page-panel text-page-accent-text shadow-sm'
                    : 'text-page-secondary hover:text-page-text'
                }`}
              >
                <Package className="h-3.5 w-3.5 text-page-info" />
                <span>كشف تفصيلي لمبيعات المواد ({filteredItems.length})</span>
              </button>
            </div>

            <div className="text-page-label font-bold text-page-muted">
              عتبة تنبيه السعر: <b className="tabular-nums text-page-text">{formatMoney(priceThreshold)}</b> د.ع
            </div>
          </div>

          {loading ? (
            <div className="flex min-h-60 flex-col items-center justify-center gap-3 p-6 text-center">
              <Loader2 className="h-6 w-6 animate-spin text-page-accent-text" />
              <p className="text-xs font-extrabold text-page-secondary">جارٍ تحميل بيانات الصندوق...</p>
            </div>
          ) : error ? (
            <div className="flex min-h-60 flex-col items-center justify-center gap-3 p-6 text-center">
              <AlertCircle className="h-6 w-6 text-page-danger" />
              <p className="text-xs font-bold text-page-danger">{error}</p>
            </div>
          ) : viewMode === 'general' ? (
            filteredGeneral.length === 0 ? (
              <div className="flex min-h-60 flex-col items-center justify-center gap-3 p-6 text-center">
                <FileSearch className="h-6 w-6 text-page-muted" />
                <p className="text-sm font-extrabold text-page-secondary">لا توجد فواتير أو سندات قبض مطابقة</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[1080px] border-collapse text-right text-xs">
                  <thead>
                    <tr className="border-b border-page-border bg-page-subtle text-page-label text-page-muted">
                      <th className="px-4 py-3.5 font-extrabold">النوع</th>
                      <th className="px-4 py-3.5 font-extrabold">الرقم</th>
                      <th className="px-4 py-3.5 font-extrabold">التاريخ / الوقت</th>
                      <th className="px-4 py-3.5 font-extrabold">الزبون</th>
                      <th className="px-4 py-3.5 font-extrabold">المستخدم</th>
                      <th className="px-4 py-3.5 font-extrabold">الدفع</th>
                      <th className="px-4 py-3.5 text-left font-extrabold">إجمالي الفاتورة</th>
                      <th className="px-4 py-3.5 text-left font-extrabold">المقبوض</th>
                      <th className="px-4 py-3.5 text-left font-extrabold">المتبقي</th>
                      <th className="px-4 py-3.5 text-center font-extrabold">تنبيهات السعر</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-page-border">
                    {filteredGeneral.map((row, idx) => {
                      const isVoucher = row.entry_type === 'voucher';
                      return (
                        <tr
                          key={`${row.entry_type}-${row.reference_no}-${idx}`}
                          className={row.has_price_alert ? 'bg-page-danger-soft/35 hover:bg-page-danger-soft/60' : 'hover:bg-page-hover/80'}
                        >
                          <td className="whitespace-nowrap px-4 py-3.5">
                            <span
                              className={`inline-flex rounded-full px-2.5 py-1 text-page-caption font-extrabold ${
                                isVoucher ? 'bg-page-info-soft text-page-info' : 'bg-page-accent-soft text-page-accent-text'
                              }`}
                            >
                              {row.type_label}
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3.5 tabular-nums font-extrabold text-page-text">
                            {row.reference_no}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3.5 tabular-nums text-page-label text-page-muted">
                            {row.entry_date} <span className="text-page-muted">{row.entry_time}</span>
                          </td>
                          <td className="px-4 py-3.5 font-bold text-page-text">{row.customer_name}</td>
                          <td className="px-4 py-3.5 font-semibold text-page-secondary">{row.user_name}</td>
                          <td className="whitespace-nowrap px-4 py-3.5 text-page-label font-bold text-page-secondary">
                            {formatPayMethod(row.payment_method)}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3.5 text-left tabular-nums font-bold text-page-secondary">
                            {isVoucher ? '—' : formatMoney(row.total_amount)}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3.5 text-left">
                            <span className="inline-flex rounded-lg bg-page-accent-soft px-2.5 py-1 tabular-nums font-black text-page-accent-text">
                              {formatMoney(row.cash_in)}
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3.5 text-left tabular-nums font-bold text-page-warning">
                            {isVoucher ? '—' : formatMoney(row.remaining_debt)}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3.5 text-center">
                            {row.has_price_alert ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-page-danger-soft px-2.5 py-1 text-page-caption font-extrabold text-page-danger">
                                <AlertTriangle className="h-3 w-3" />
                                {row.price_alerts_count} تغيّر سعر
                              </span>
                            ) : (
                              <span className="text-page-label text-page-muted">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )
          ) : filteredItems.length === 0 ? (
            <div className="flex min-h-60 flex-col items-center justify-center gap-3 p-6 text-center">
              <FileSearch className="h-6 w-6 text-page-muted" />
              <p className="text-sm font-extrabold text-page-secondary">لا توجد مواد مباعة مطابقة</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1140px] border-collapse text-right text-xs">
                <thead>
                  <tr className="border-b border-page-border bg-page-subtle text-page-label text-page-muted">
                    <th className="px-4 py-3.5 font-extrabold">الفاتورة</th>
                    <th className="px-4 py-3.5 font-extrabold">المادة</th>
                    <th className="px-4 py-3.5 font-extrabold">التعبئة</th>
                    <th className="px-4 py-3.5 text-left font-extrabold">الكمية</th>
                    <th className="px-4 py-3.5 text-left font-extrabold">سعر البيع الفعلي</th>
                    <th className="px-4 py-3.5 text-left font-extrabold">السعر المعتمد</th>
                    <th className="px-4 py-3.5 text-left font-extrabold">الفرق</th>
                    <th className="px-4 py-3.5 text-left font-extrabold">الإجمالي</th>
                    <th className="px-4 py-3.5 font-extrabold">المستخدم</th>
                    <th className="px-4 py-3.5 text-center font-extrabold">تنبيه السعر</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-page-border">
                  {filteredItems.map((it, idx) => {
                    const hasAlert = it.alert_type !== 'none';
                    return (
                      <tr
                        key={`${it.sale_id}-${it.item_id}-${idx}`}
                        className={hasAlert ? 'bg-page-danger-soft/40 hover:bg-page-danger-soft/70' : 'hover:bg-page-hover/80'}
                      >
                        <td className="whitespace-nowrap px-4 py-3.5 tabular-nums font-extrabold text-page-text">
                          {it.invoice_number}
                          <div className="text-page-caption font-normal text-page-muted">{it.entry_date}</div>
                        </td>
                        <td className="px-4 py-3.5 font-extrabold text-page-text">
                          {it.item_name}
                          {it.item_code && <div className="tabular-nums text-page-caption text-page-muted">{it.item_code}</div>}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 font-bold text-page-secondary">{it.unit_name}</td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-left tabular-nums font-bold text-page-text">
                          {it.quantity}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-left tabular-nums font-black text-page-text">
                          {formatMoney(it.sold_unit_price)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-left tabular-nums font-bold text-page-secondary">
                          {formatMoney(it.approved_sell_price)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-left tabular-nums font-extrabold">
                          {Math.abs(it.price_diff) >= Number(priceThreshold || 250) ? (
                            <span className={it.price_diff < 0 ? 'text-page-danger' : 'text-page-warning'}>
                              {it.price_diff > 0 ? `+${formatMoney(it.price_diff)}` : formatMoney(it.price_diff)}
                            </span>
                          ) : (
                            <span className="text-page-muted">0</span>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-left tabular-nums font-black text-page-accent-text">
                          {formatMoney(it.line_total)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 font-semibold text-page-secondary">{it.user_name}</td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-center">
                          {hasAlert ? (
                            <span
                              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-page-caption font-extrabold ${
                                it.alert_type === 'below_cost' || it.alert_type === 'lower_price'
                                  ? 'bg-page-danger-soft text-page-danger'
                                  : 'bg-page-warning-soft text-page-warning'
                              }`}
                            >
                              <AlertTriangle className="h-3 w-3" />
                              {it.alert_message}
                            </span>
                          ) : (
                            <span className="inline-flex rounded-full bg-page-subtle px-2 py-0.5 text-page-caption font-bold text-page-muted">
                              مطابق
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </ThemedPage>
  );
}
