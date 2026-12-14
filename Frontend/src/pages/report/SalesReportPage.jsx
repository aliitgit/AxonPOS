import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Search,
  Printer,
  RotateCcw,
  Loader2,
  AlertCircle,
  Package,
  AlertTriangle,
  FileSpreadsheet,
} from 'lucide-react';
import DatePicker, { registerLocale } from 'react-datepicker';
import 'react-datepicker/dist/react-datepicker.css';
import ar from 'date-fns/locale/ar';
import { apiRequest } from '../../api/client';
import ThemedPage from '../constants/ThemedPage';

registerLocale('ar', ar);

const DATE_PRESETS = [
  { id: 'today', label: 'اليوم' },
  { id: 'yesterday', label: 'أمس' },
  { id: 'last_7_days', label: 'آخر 7 أيام' },
  { id: 'this_month', label: 'هذا الشهر' },
  { id: 'last_month', label: 'الشهر الماضي' },
  { id: 'this_year', label: 'هذه السنة' },
  { id: 'custom', label: 'فترة مخصصة' },
];

const toIsoDate = (d) => {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const parseIsoLocal = (isoStr) => {
  if (!isoStr || typeof isoStr !== 'string') return null;
  const parts = isoStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return null;
  return new Date(parts[0], parts[1] - 1, parts[2]);
};

const getRangeByPreset = (presetId) => {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  const d = now.getDate();

  switch (presetId) {
    case 'today':
      return { from: toIsoDate(new Date(y, m, d)), to: toIsoDate(new Date(y, m, d)) };
    case 'yesterday': {
      const yest = new Date(y, m, d - 1);
      return { from: toIsoDate(yest), to: toIsoDate(yest) };
    }
    case 'last_7_days':
      return { from: toIsoDate(new Date(y, m, d - 6)), to: toIsoDate(new Date(y, m, d)) };
    case 'last_month':
      return { from: toIsoDate(new Date(y, m - 1, 1)), to: toIsoDate(new Date(y, m, 0)) };
    case 'this_year':
      return { from: toIsoDate(new Date(y, 0, 1)), to: toIsoDate(new Date(y, m, d)) };
    case 'this_month':
    default:
      return { from: toIsoDate(new Date(y, m, 1)), to: toIsoDate(new Date(y, m, d)) };
  }
};

const formatMoney = (val) => {
  const num = Number(val);
  if (!Number.isFinite(num)) return '0';
  return num.toLocaleString('en-US', { maximumFractionDigits: 2 });
};

const formatPaymentLabel = (method) => {
  const m = String(method || '').toLowerCase();
  if (m === 'credit' || m === 'deferred') return 'آجل';
  if (m === 'mixed') return 'مختلط';
  return 'نقدي';
};

export default function SalesReportPage() {
  const now = new Date();
  const [mode, setMode] = useState('general'); // 'general' | 'by_item' | 'stagnant'
  const [datePreset, setDatePreset] = useState('this_month');
  const [fromDate, setFromDate] = useState(toIsoDate(new Date(now.getFullYear(), now.getMonth(), 1)));
  const [toDate, setToDate] = useState(toIsoDate(now));
  const [users, setUsers] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [selectedUserId, setSelectedUserId] = useState('all');
  const [selectedCustomerId, setSelectedCustomerId] = useState('all');
  const [stagnantDays, setStagnantDays] = useState(30);
  const [searchQuery, setSearchQuery] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [items, setItems] = useState([]);
  const [summary, setSummary] = useState({});

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await apiRequest('/api/reports/sales?mode=filters', { method: 'GET' });
        if (!active) return;
        if (Array.isArray(res?.users)) setUsers(res.users);
        if (Array.isArray(res?.customers)) setCustomers(res.customers);
      } catch {
        // نتجاهل بهدوء في حال تعذر جلب قوائم الفلاتر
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
      params.set('mode', mode);
      if (mode !== 'stagnant') {
        if (fromDate) params.set('from', fromDate);
        if (toDate) params.set('to', toDate);
        if (selectedUserId && selectedUserId !== 'all') {
          params.set('user_id', String(selectedUserId));
        }
        if (selectedCustomerId && selectedCustomerId !== 'all') {
          params.set('customer_id', String(selectedCustomerId));
        }
      } else {
        params.set('days', String(stagnantDays || 30));
      }

      const res = await apiRequest(`/api/reports/sales?${params.toString()}`, {
        method: 'GET',
      });
      setItems(Array.isArray(res?.items) ? res.items : []);
      setSummary(res?.summary && typeof res.summary === 'object' ? res.summary : {});
    } catch (err) {
      setError(err?.message || 'تعذر جلب كشف المبيعات.');
    } finally {
      setLoading(false);
    }
  }, [mode, fromDate, toDate, selectedUserId, selectedCustomerId, stagnantDays]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return items;
    return items.filter((row) => {
      if (mode === 'general') {
        return (
          String(row.invoice_no || '').toLowerCase().includes(q) ||
          String(row.customer_name || '').toLowerCase().includes(q) ||
          String(row.user_name || '').toLowerCase().includes(q) ||
          String(row.invoice_date || '').includes(q)
        );
      }
      return (
        String(row.item_name || '').toLowerCase().includes(q) ||
        String(row.item_code || '').toLowerCase().includes(q)
      );
    });
  }, [items, searchQuery, mode]);

  return (
    <ThemedPage className="themed-report space-y-4 p-3.5 sm:space-y-5 sm:p-5 lg:p-6">
      {/* Page heading */}
      <section className="overflow-hidden rounded-2xl border border-page-border/80 bg-page-panel shadow-[0_3px_14px_-10px_rgba(15,23,42,0.18)] print:rounded-none print:border-0 print:shadow-none">
        <div className="flex flex-col gap-4 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-page-accent-soft text-page-accent-text">
              <BarChart3 className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <h1 className="text-lg font-black tracking-tight text-page-text">كشف المبيعات</h1>
              <p className="mt-0.5 text-xs leading-5 text-page-muted sm:text-[length:calc(var(--app-font-size)*13/14)]">
                نظرة منظمة على الفواتير وحركة المواد والمواد الراكدة
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex h-10 shrink-0 items-center justify-center gap-2 self-start rounded-xl border border-page-border bg-page-panel px-4 text-xs font-extrabold text-page-secondary transition hover:border-page-muted/60 hover:bg-page-hover sm:self-auto print:hidden"
          >
            <Printer className="h-4 w-4 text-page-muted" />
            طباعة التقرير
          </button>
        </div>

        {/* Report modes */}
        <div className="grid grid-cols-1 gap-2 border-t border-page-border bg-page-subtle/70 p-3 sm:grid-cols-3 sm:p-3.5 print:hidden">
          <button
            type="button"
            aria-pressed={mode === 'general'}
            onClick={() => setMode('general')}
            className={`group flex min-h-[62px] items-center gap-3 rounded-xl border px-3.5 py-2.5 text-right transition ${
              mode === 'general'
                ? 'border-page-accent bg-page-panel shadow-sm'
                : 'border-transparent bg-transparent hover:border-page-border hover:bg-page-panel'
            }`}
          >
            <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${mode === 'general' ? 'bg-page-accent-soft text-page-accent-text' : 'bg-page-panel text-page-muted group-hover:bg-page-hover'}`}>
              <FileSpreadsheet className="h-4 w-4" />
            </span>
            <span className="min-w-0 flex-1">
              <span className={`block text-xs font-extrabold ${mode === 'general' ? 'text-page-accent-text' : 'text-page-secondary'}`}>الكشف العام</span>
              <span className="mt-0.5 block text-page-caption font-medium text-page-muted">ملخص الفواتير والمبالغ</span>
            </span>
            {mode === 'general' && <span className="h-1.5 w-1.5 rounded-full bg-page-accent" />}
          </button>

          <button
            type="button"
            aria-pressed={mode === 'by_item'}
            onClick={() => setMode('by_item')}
            className={`group flex min-h-[62px] items-center gap-3 rounded-xl border px-3.5 py-2.5 text-right transition ${
              mode === 'by_item'
                ? 'border-page-accent bg-page-panel shadow-sm'
                : 'border-transparent bg-transparent hover:border-page-border hover:bg-page-panel'
            }`}
          >
            <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${mode === 'by_item' ? 'bg-page-accent-soft text-page-accent-text' : 'bg-page-panel text-page-muted group-hover:bg-page-hover'}`}>
              <Package className="h-4 w-4" />
            </span>
            <span className="min-w-0 flex-1">
              <span className={`block text-xs font-extrabold ${mode === 'by_item' ? 'text-page-accent-text' : 'text-page-secondary'}`}>المبيعات حسب المواد</span>
              <span className="mt-0.5 block text-page-caption font-medium text-page-muted">الكميات وقيمة بيع كل مادة</span>
            </span>
            {mode === 'by_item' && <span className="h-1.5 w-1.5 rounded-full bg-page-accent" />}
          </button>

          <button
            type="button"
            aria-pressed={mode === 'stagnant'}
            onClick={() => setMode('stagnant')}
            className={`group flex min-h-[62px] items-center gap-3 rounded-xl border px-3.5 py-2.5 text-right transition ${
              mode === 'stagnant'
                ? 'border-page-warning/40 bg-page-panel shadow-sm'
                : 'border-transparent bg-transparent hover:border-page-border hover:bg-page-panel'
            }`}
          >
            <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${mode === 'stagnant' ? 'bg-page-warning-soft text-page-warning' : 'bg-page-panel text-page-muted group-hover:bg-page-hover'}`}>
              <AlertTriangle className="h-4 w-4" />
            </span>
            <span className="min-w-0 flex-1">
              <span className={`block text-xs font-extrabold ${mode === 'stagnant' ? 'text-page-warning' : 'text-page-secondary'}`}>الركود السلعي</span>
              <span className="mt-0.5 block text-page-caption font-medium text-page-muted">المواد التي لم تتحرك بالبيع</span>
            </span>
            {mode === 'stagnant' && <span className="h-1.5 w-1.5 rounded-full bg-page-warning" />}
          </button>
        </div>
      </section>

      {/* Summary cards */}
      {mode === 'general' && (
        <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <div className="rounded-2xl border border-page-accent/25 bg-page-panel p-4 shadow-[0_3px_14px_-11px_rgba(15,23,42,0.18)]">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-bold text-page-muted">إجمالي المبيعات</p>
                <p className="mt-2 tabular-nums text-[length:calc(var(--app-font-size)*23/14)] font-black tracking-tight text-page-text">{formatMoney(summary.total_sales)} <span className="text-page-label font-bold text-page-muted">د.ع</span></p>
                <p className="mt-1 text-page-label text-page-muted">عدد الفواتير <span className="mr-1 tabular-nums font-extrabold text-page-secondary">{summary.invoices_count || 0}</span></p>
              </div>
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-page-accent-soft text-page-accent-text"><BarChart3 className="h-4 w-4" /></span>
            </div>
          </div>
          <div className="rounded-2xl border border-page-border bg-page-panel p-4 shadow-[0_3px_14px_-11px_rgba(15,23,42,0.18)]">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-bold text-page-muted">المبالغ المستلمة</p>
                <p className="mt-2 tabular-nums text-[length:calc(var(--app-font-size)*23/14)] font-black tracking-tight text-page-accent-text">{formatMoney(summary.total_received)} <span className="text-page-label font-bold text-page-muted">د.ع</span></p>
                <p className="mt-1 text-page-label text-page-muted">المبالغ المسجلة كمستلمة</p>
              </div>
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-page-accent-soft text-page-accent-text"><span className="text-sm font-black">د.ع</span></span>
            </div>
          </div>
          <div className="rounded-2xl border border-page-border bg-page-panel p-4 shadow-[0_3px_14px_-11px_rgba(15,23,42,0.18)]">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-bold text-page-muted">المتبقي / الذمم</p>
                <p className="mt-2 tabular-nums text-[length:calc(var(--app-font-size)*23/14)] font-black tracking-tight text-page-info">{formatMoney(summary.total_outstanding)} <span className="text-page-label font-bold text-page-muted">د.ع</span></p>
                <p className="mt-1 text-page-label text-page-muted">المبلغ غير المستلم</p>
              </div>
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-page-info-soft text-page-info"><FileSpreadsheet className="h-4 w-4" /></span>
            </div>
          </div>
          <div className="rounded-2xl border border-page-border bg-page-panel p-4 shadow-[0_3px_14px_-11px_rgba(15,23,42,0.18)]">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-bold text-page-muted">إجمالي الخصومات</p>
                <p className="mt-2 tabular-nums text-[length:calc(var(--app-font-size)*23/14)] font-black tracking-tight text-page-text">{formatMoney(summary.total_discount)} <span className="text-page-label font-bold text-page-muted">د.ع</span></p>
                <p className="mt-1 text-page-label text-page-muted">الخصومات المسجلة على الفواتير</p>
              </div>
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-page-subtle text-page-secondary"><RotateCcw className="h-4 w-4" /></span>
            </div>
          </div>
        </section>
      )}

      {mode === 'by_item' && (
        <section className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-2xl border border-page-border bg-page-panel p-4 shadow-[0_3px_14px_-11px_rgba(15,23,42,0.18)]">
            <p className="text-xs font-bold text-page-muted">عدد المواد المباعة</p>
            <p className="mt-2 tabular-nums text-2xl font-black text-page-text">{summary.items_count || 0}</p>
            <p className="mt-1 text-page-label text-page-muted">عدد المواد الظاهرة في التقرير</p>
          </div>
          <div className="rounded-2xl border border-page-border bg-page-panel p-4 shadow-[0_3px_14px_-11px_rgba(15,23,42,0.18)]">
            <p className="text-xs font-bold text-page-muted">إجمالي الكميات المباعة</p>
            <p className="mt-2 tabular-nums text-2xl font-black text-page-info">{formatMoney(summary.total_qty)}</p>
            <p className="mt-1 text-page-label text-page-muted">مجموع الكميات المسجلة</p>
          </div>
          <div className="rounded-2xl border border-page-accent/25 bg-page-panel p-4 shadow-[0_3px_14px_-11px_rgba(15,23,42,0.18)]">
            <p className="text-xs font-bold text-page-muted">إجمالي مبيعات المواد</p>
            <p className="mt-2 tabular-nums text-2xl font-black text-page-accent-text">{formatMoney(summary.total_sales)} <span className="text-page-label font-bold text-page-muted">د.ع</span></p>
            <p className="mt-1 text-page-label text-page-muted">قيمة بيع المواد ضمن الفترة</p>
          </div>
        </section>
      )}

      {mode === 'stagnant' && (
        <section className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="rounded-2xl border border-page-warning/40 bg-page-panel p-4 shadow-[0_3px_14px_-11px_rgba(15,23,42,0.18)]">
            <p className="text-xs font-bold text-page-warning">إجمالي المواد الراكدة</p>
            <p className="mt-2 tabular-nums text-2xl font-black text-page-warning">{summary.stagnant_count || 0}</p>
            <p className="mt-1 text-page-label text-page-muted">حسب حد الركود المحدد أدناه</p>
          </div>
          <div className="rounded-2xl border border-page-border bg-page-panel p-4 shadow-[0_3px_14px_-11px_rgba(15,23,42,0.18)]">
            <p className="text-xs font-bold text-page-muted">مواد لم تُبع مطلقاً</p>
            <p className="mt-2 tabular-nums text-2xl font-black text-page-text">{summary.never_sold_count || 0}</p>
            <p className="mt-1 text-page-label text-page-muted">مواد دون عملية بيع مسجلة</p>
          </div>
        </section>
      )}

      {/* Filters and search */}
      <section className="rounded-2xl border border-page-border/80 bg-page-panel p-4 shadow-[0_3px_14px_-11px_rgba(15,23,42,0.18)] sm:p-5 print:hidden">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-black text-page-text">تصفية التقرير</h2>
            <p className="mt-0.5 text-page-label text-page-muted">حدد نطاق التقرير أو ابحث ضمن النتائج الحالية</p>
          </div>
          <span className="rounded-lg bg-page-subtle px-2.5 py-1 text-page-caption font-bold text-page-muted">
            {mode === 'general' ? 'الفواتير' : mode === 'by_item' ? 'المواد' : 'الركود السلعي'}
          </span>
        </div>

        {mode !== 'stagnant' ? (
          <>
            <div className="mb-4 flex flex-wrap items-center gap-1.5">
              <span className="ml-1 text-page-label font-bold text-page-muted">فترة سريعة:</span>
              {DATE_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handlePresetChange(preset.id)}
                  aria-pressed={datePreset === preset.id}
                  className={`rounded-lg px-3 py-1.5 text-page-label font-bold transition ${datePreset === preset.id ? 'bg-page-accent-soft text-page-accent-text ring-1 ring-inset ring-page-accent/40' : 'bg-page-subtle text-page-secondary hover:bg-page-hover hover:text-page-text'}`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-12 xl:items-end">
              <div className="xl:col-span-2">
                <label className="mb-1.5 block text-page-label font-extrabold text-page-secondary">من تاريخ</label>
                <DatePicker
                  locale="ar"
                  dateFormat="yyyy-MM-dd"
                  selected={parseIsoLocal(fromDate)}
                  onChange={(date) => {
                    setDatePreset('custom');
                    setFromDate(date ? toIsoDate(date) : '');
                  }}
                  maxDate={parseIsoLocal(toDate) || undefined}
                  placeholderText="اختر البداية"
                  wrapperClassName="w-full"
                  className="h-10 w-full rounded-xl border border-page-border bg-page-subtle px-3 text-center tabular-nums text-xs font-bold text-page-text outline-none transition focus:border-page-accent focus:bg-page-panel focus:ring-4 focus:ring-page-accent-soft"
                />
              </div>

              <div className="xl:col-span-2">
                <label className="mb-1.5 block text-page-label font-extrabold text-page-secondary">إلى تاريخ</label>
                <DatePicker
                  locale="ar"
                  dateFormat="yyyy-MM-dd"
                  selected={parseIsoLocal(toDate)}
                  onChange={(date) => {
                    setDatePreset('custom');
                    setToDate(date ? toIsoDate(date) : '');
                  }}
                  minDate={parseIsoLocal(fromDate) || undefined}
                  placeholderText="اختر النهاية"
                  wrapperClassName="w-full"
                  className="h-10 w-full rounded-xl border border-page-border bg-page-subtle px-3 text-center tabular-nums text-xs font-bold text-page-text outline-none transition focus:border-page-accent focus:bg-page-panel focus:ring-4 focus:ring-page-accent-soft"
                />
              </div>

              <div className="xl:col-span-2">
                <label className="mb-1.5 block text-page-label font-extrabold text-page-secondary">الزبون</label>
                <select
                  dir="rtl"
                  value={selectedCustomerId}
                  onChange={(e) => setSelectedCustomerId(e.target.value)}
                  className="h-10 w-full rounded-xl border border-page-border bg-page-subtle px-3 text-xs font-bold text-page-text outline-none transition focus:border-page-accent focus:bg-page-panel focus:ring-4 focus:ring-page-accent-soft cursor-pointer"
                >
                  <option value="all">كل الزبائن</option>
                  {customers.map((c) => (
                    <option key={c.id} value={String(c.id)}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="xl:col-span-2">
                <label className="mb-1.5 block text-page-label font-extrabold text-page-secondary">المستخدم</label>
                <select
                  dir="rtl"
                  value={selectedUserId}
                  onChange={(e) => setSelectedUserId(e.target.value)}
                  className="h-10 w-full rounded-xl border border-page-border bg-page-subtle px-3 text-xs font-bold text-page-text outline-none transition focus:border-page-accent focus:bg-page-panel focus:ring-4 focus:ring-page-accent-soft cursor-pointer"
                >
                  <option value="all">كل المستخدمين</option>
                  {users.map((u) => (
                    <option key={u.id} value={String(u.id)}>
                      {u.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-2 xl:col-span-2">
                <label className="mb-1.5 block text-page-label font-extrabold text-page-secondary">بحث في النتائج</label>
                <div className="relative">
                  <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-page-muted" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={mode === 'general' ? 'فاتورة، زبون، مستخدم...' : 'اسم المادة أو رمزها...'}
                    className="h-10 w-full rounded-xl border border-page-border bg-page-subtle pr-9 pl-3 text-xs font-semibold text-page-text outline-none transition placeholder:font-medium placeholder:text-page-muted focus:border-page-accent focus:bg-page-panel focus:ring-4 focus:ring-page-accent-soft"
                  />
                </div>
              </div>

              <div className="flex gap-2 sm:col-span-2 xl:col-span-2">
                <button
                  type="button"
                  onClick={loadReport}
                  disabled={loading}
                  className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-xl bg-page-accent px-3 text-xs font-extrabold text-page-on-accent transition hover:bg-page-accent-hover disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-4 w-4" />}
                  {loading ? 'تحديث...' : 'تحديث'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const d = new Date();
                    setDatePreset('this_month');
                    setFromDate(toIsoDate(new Date(d.getFullYear(), d.getMonth(), 1)));
                    setToDate(toIsoDate(d));
                    setSelectedCustomerId('all');
                    setSelectedUserId('all');
                    setSearchQuery('');
                  }}
                  title="إعادة تعيين الفلاتر"
                  aria-label="إعادة تعيين الفلاتر"
                  className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-page-border bg-page-panel text-page-secondary transition hover:border-page-muted/60 hover:bg-page-hover"
                >
                  <RotateCcw className="h-4 w-4" />
                </button>
              </div>
            </div>
          </>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-12 xl:items-end">
            <div className="xl:col-span-4">
              <label className="mb-1.5 block text-page-label font-extrabold text-page-secondary">حد الركود</label>
              <select
                dir="rtl"
                value={stagnantDays}
                onChange={(e) => setStagnantDays(Number(e.target.value))}
                className="h-10 w-full rounded-xl border border-page-border bg-page-subtle px-3 text-xs font-bold text-page-text outline-none transition focus:border-page-accent focus:bg-page-panel focus:ring-4 focus:ring-page-accent-soft"
              >
                <option value={15}>أكثر من 15 يوماً</option>
                <option value={30}>أكثر من 30 يوماً (شهر)</option>
                <option value={60}>أكثر من 60 يوماً (شهرين)</option>
                <option value={90}>أكثر من 90 يوماً (3 أشهر)</option>
              </select>
              <p className="mt-1 text-page-caption text-page-muted">تُعرض المواد التي تجاوزت مدة عدم البيع المحددة</p>
            </div>
            <div className="sm:col-span-2 xl:col-span-5">
              <label className="mb-1.5 block text-page-label font-extrabold text-page-secondary">بحث عن مادة</label>
              <div className="relative">
                <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-page-muted" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="اسم المادة أو رمزها..."
                  className="h-10 w-full rounded-xl border border-page-border bg-page-subtle pr-9 pl-3 text-xs font-semibold text-page-text outline-none transition placeholder:font-medium placeholder:text-page-muted focus:border-page-accent focus:bg-page-panel focus:ring-4 focus:ring-page-accent-soft"
                />
              </div>
            </div>
            <div className="flex gap-2 sm:col-span-2 xl:col-span-3">
              <button
                type="button"
                onClick={loadReport}
                disabled={loading}
                className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-xl bg-page-accent px-4 text-xs font-extrabold text-page-on-accent transition hover:bg-page-accent-hover disabled:cursor-not-allowed disabled:opacity-60"
              >
                {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-4 w-4" />}
                {loading ? 'جارٍ التحديث...' : 'تحديث التقرير'}
              </button>
              <button
                type="button"
                onClick={() => {
                  const d = new Date();
                  setDatePreset('this_month');
                  setFromDate(toIsoDate(new Date(d.getFullYear(), d.getMonth(), 1)));
                  setToDate(toIsoDate(d));
                  setSelectedCustomerId('all');
                  setSelectedUserId('all');
                  setSearchQuery('');
                  setStagnantDays(30);
                }}
                title="إعادة تعيين الفلاتر"
                aria-label="إعادة تعيين الفلاتر"
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-page-border bg-page-panel text-page-secondary transition hover:border-page-muted/60 hover:bg-page-hover"
              >
                <RotateCcw className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Report results */}
      <section className="overflow-hidden rounded-2xl border border-page-border/80 bg-page-panel shadow-[0_3px_14px_-11px_rgba(15,23,42,0.18)] print:rounded-none print:border-0 print:shadow-none">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-page-border px-4 py-3.5 sm:px-5">
          <div>
            <h2 className="text-sm font-black text-page-text">
              {mode === 'general' ? 'تفاصيل الفواتير' : mode === 'by_item' ? 'تفاصيل المبيعات حسب المواد' : 'قائمة المواد الراكدة'}
            </h2>
            <p className="mt-0.5 text-page-label text-page-muted">
              {mode === 'general' ? 'عرض مبالغ الفواتير والمستخدم وطريقة الدفع والمتبقي' : mode === 'by_item' ? 'مقارنة الكميات المباعة ومتوسط الأسعار وقيمة المبيعات' : 'متابعة المواد حسب آخر حركة بيع والرصيد الحالي'}
            </p>
          </div>
          <span className="rounded-lg bg-page-subtle px-3 py-1.5 text-page-label font-bold text-page-muted">
            {filteredItems.length.toLocaleString('en-US')} نتيجة
          </span>
        </div>

        {loading ? (
          <div className="flex min-h-64 flex-col items-center justify-center gap-3 p-6 text-center">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-page-accent-soft text-page-accent-text"><Loader2 className="h-5 w-5 animate-spin" /></span>
            <div>
              <p className="text-xs font-extrabold text-page-secondary">جارٍ تحميل التقرير</p>
              <p className="mt-1 text-page-label text-page-muted">يتم تحديث البيانات حسب خيارات التقرير المحددة</p>
            </div>
          </div>
        ) : error ? (
          <div className="flex min-h-64 flex-col items-center justify-center gap-3 p-6 text-center">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-page-danger-soft text-page-danger"><AlertCircle className="h-5 w-5" /></span>
            <div>
              <p className="text-xs font-extrabold text-page-danger">تعذر تحميل التقرير</p>
              <p className="mt-1 max-w-lg text-page-label leading-5 text-page-muted">{error}</p>
            </div>
            <button type="button" onClick={loadReport} className="rounded-lg border border-page-border px-3 py-1.5 text-page-label font-bold text-page-secondary transition hover:bg-page-hover print:hidden">إعادة المحاولة</button>
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="flex min-h-64 flex-col items-center justify-center gap-2 p-6 text-center">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-page-subtle text-page-muted">
              {mode === 'stagnant' ? <AlertTriangle className="h-5 w-5" /> : <Search className="h-5 w-5" />}
            </span>
            <p className="text-xs font-extrabold text-page-secondary">لا توجد نتائج مطابقة</p>
            <p className="text-page-label text-page-muted">جرّب تغيير الفترة أو الزبون أو المستخدم أو كلمات البحث</p>
          </div>
        ) : mode === 'general' ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] border-collapse text-right text-xs">
              <thead>
                <tr className="bg-page-subtle/90 text-page-label text-page-muted">
                  <th className="px-4 py-3 font-extrabold">رقم الفاتورة</th>
                  <th className="px-4 py-3 font-extrabold">التاريخ</th>
                  <th className="px-4 py-3 font-extrabold">الزبون</th>
                  <th className="px-4 py-3 font-extrabold">المستخدم</th>
                  <th className="px-4 py-3 font-extrabold">طريقة الدفع</th>
                  <th className="px-4 py-3 text-left font-extrabold">الخصم</th>
                  <th className="px-4 py-3 text-left font-extrabold">الإجمالي</th>
                  <th className="px-4 py-3 text-left font-extrabold">المتبقي</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-page-border">
                {filteredItems.map((row) => (
                  <tr key={row.sale_id} className="transition-colors hover:bg-page-hover/80">
                    <td className="whitespace-nowrap px-4 py-3.5">
                      <span className="inline-flex rounded-md bg-page-subtle px-2 py-1 tabular-nums font-extrabold text-page-text">{row.invoice_no}</span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5 tabular-nums text-page-label text-page-muted">{row.invoice_date}</td>
                    <td className="px-4 py-3.5 font-bold text-page-text">{row.customer_name || '—'}</td>
                    <td className="px-4 py-3.5 font-bold text-page-secondary">{row.user_name || '—'}</td>
                    <td className="whitespace-nowrap px-4 py-3.5">
                      <span className={`inline-flex rounded-md px-2.5 py-1 text-page-caption font-extrabold ${String(row.payment_method || '').toLowerCase() === 'credit' || String(row.payment_method || '').toLowerCase() === 'deferred' ? 'bg-page-warning-soft text-page-warning' : String(row.payment_method || '').toLowerCase() === 'mixed' ? 'bg-page-info-soft text-page-info' : 'bg-page-accent-soft text-page-accent-text'}`}>
                        {formatPaymentLabel(row.payment_method)}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5 text-left tabular-nums text-page-secondary">{formatMoney(row.discount_total)}</td>
                    <td className="whitespace-nowrap px-4 py-3.5 text-left tabular-nums font-black text-page-text">{formatMoney(row.total_amount)}</td>
                    <td className="whitespace-nowrap px-4 py-3.5 text-left tabular-nums font-extrabold text-page-info">{formatMoney(row.outstanding_amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : mode === 'by_item' ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse text-right text-xs">
              <thead>
                <tr className="bg-page-subtle/90 text-page-label text-page-muted">
                  <th className="px-4 py-3 font-extrabold">المادة</th>
                  <th className="px-4 py-3 font-extrabold">الرمز</th>
                  <th className="px-4 py-3 text-left font-extrabold">عدد الفواتير</th>
                  <th className="px-4 py-3 text-left font-extrabold">الكمية المباعة</th>
                  <th className="px-4 py-3 text-left font-extrabold">متوسط السعر</th>
                  <th className="px-4 py-3 text-left font-extrabold">إجمالي المبيعات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-page-border">
                {filteredItems.map((row) => (
                  <tr key={row.item_id} className="transition-colors hover:bg-page-hover/80">
                    <td className="px-4 py-3.5 font-extrabold text-page-text">{row.item_name}</td>
                    <td className="whitespace-nowrap px-4 py-3.5 tabular-nums text-page-label text-page-muted">{row.item_code || '—'}</td>
                    <td className="whitespace-nowrap px-4 py-3.5 text-left tabular-nums font-bold text-page-secondary">{row.invoices_count}</td>
                    <td className="whitespace-nowrap px-4 py-3.5 text-left tabular-nums font-extrabold text-page-info">{formatMoney(row.total_qty)}</td>
                    <td className="whitespace-nowrap px-4 py-3.5 text-left tabular-nums text-page-secondary">{formatMoney(row.avg_unit_price)}</td>
                    <td className="whitespace-nowrap px-4 py-3.5 text-left tabular-nums font-black text-page-accent-text">{formatMoney(row.total_sales)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] border-collapse text-right text-xs">
              <thead>
                <tr className="bg-page-subtle/90 text-page-label text-page-muted">
                  <th className="px-4 py-3 font-extrabold">المادة</th>
                  <th className="px-4 py-3 font-extrabold">الرمز</th>
                  <th className="px-4 py-3 text-left font-extrabold">الرصيد الحالي</th>
                  <th className="px-4 py-3 font-extrabold">آخر عملية بيع</th>
                  <th className="px-4 py-3 font-extrabold">حالة الركود</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-page-border">
                {filteredItems.map((row) => (
                  <tr key={row.item_id} className="transition-colors hover:bg-page-hover/80">
                    <td className="px-4 py-3.5 font-extrabold text-page-text">{row.item_name}</td>
                    <td className="whitespace-nowrap px-4 py-3.5 tabular-nums text-page-label text-page-muted">{row.item_code || '—'}</td>
                    <td className="whitespace-nowrap px-4 py-3.5 text-left tabular-nums font-extrabold text-page-text">{formatMoney(row.stock_qty)}</td>
                    <td className="whitespace-nowrap px-4 py-3.5 tabular-nums text-page-label text-page-secondary">{row.last_sale_date || 'لم تُبع'}</td>
                    <td className="px-4 py-3.5">
                      <span className="inline-flex rounded-md bg-page-warning-soft px-2.5 py-1 text-page-caption font-extrabold text-page-warning">{row.stagnant_status}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {!loading && !error && filteredItems.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-page-border bg-page-subtle/50 px-4 py-2.5 text-page-caption font-medium text-page-muted sm:px-5">
            <span>عدد السجلات المعروضة: <strong className="tabular-nums text-page-secondary">{filteredItems.length.toLocaleString('en-US')}</strong></span>
            <span>يتم عرض النتائج المطابقة للفلاتر والبحث الحالي</span>
          </div>
        )}
      </section>
    </ThemedPage>
  );
}
