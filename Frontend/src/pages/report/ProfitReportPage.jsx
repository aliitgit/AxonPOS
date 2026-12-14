import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  TrendingUp,
  Search,
  Calendar,
  Printer,
  RotateCcw,
  Loader2,
  AlertCircle,
  Banknote,
  Wallet,
  Receipt,
  Percent,
  RefreshCw,
  FileSearch,
  ArrowUpRight,
  ArrowDownRight,
  X,
} from 'lucide-react';
import { apiRequest } from '../../api/client';
import ThemedPage from '../constants/ThemedPage';
import DatePicker, { registerLocale } from 'react-datepicker';
import 'react-datepicker/dist/react-datepicker.css';
import ar from 'date-fns/locale/ar';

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
  return num.toLocaleString('en-US', { maximumFractionDigits: 2 });
};

const formatPct = (val) => {
  const num = Number(val);
  if (!Number.isFinite(num)) return '0%';
  return `${num.toFixed(1)}%`;
};

const DATE_PRESETS = [
  { id: 'today', label: 'اليوم' },
  { id: 'yesterday', label: 'أمس' },
  { id: 'last_7_days', label: 'آخر 7 أيام' },
  { id: 'this_month', label: 'هذا الشهر' },
  { id: 'last_month', label: 'الشهر الماضي' },
  { id: 'this_year', label: 'هذه السنة' },
  { id: 'custom', label: 'فترة مخصصة' },
];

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
      return {
        from: toIsoDate(new Date(y, m - 1, 1)),
        to: toIsoDate(new Date(y, m, 0)),
      };
    case 'this_year':
      return {
        from: toIsoDate(new Date(y, 0, 1)),
        to: toIsoDate(new Date(y, m, d)),
      };
    case 'this_month':
    default:
      return {
        from: toIsoDate(new Date(y, m, 1)),
        to: toIsoDate(new Date(y, m, d)),
      };
  }
};

export default function ProfitReportPage() {
  const now = new Date();
  const [fromDate, setFromDate] = useState(
    toIsoDate(new Date(now.getFullYear(), now.getMonth(), 1))
  );
  const [toDate, setToDate] = useState(toIsoDate(now));
  const [customers, setCustomers] = useState([]);
  const [users, setUsers] = useState([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState('all');
  const [selectedUserId, setSelectedUserId] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [datePreset, setDatePreset] = useState('this_month');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [items, setItems] = useState([]);
  const [summary, setSummary] = useState({
    total_sales: 0,
    total_cost: 0,
    net_profit: 0,
    margin_pct: 0,
    invoices_count: 0,
    profitable_count: 0,
    loss_count: 0,
  });

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await apiRequest('/api/reports/profit?meta=filters', { method: 'GET' });
        if (!active) return;
        if (Array.isArray(res?.customers)) setCustomers(res.customers);
        if (Array.isArray(res?.users)) setUsers(res.users);
      } catch {
        // نتجاهل بهدوء في حال تعذر جلب قوائم الزبائن والمستخدمين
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
      if (selectedCustomerId && selectedCustomerId !== 'all') {
        params.set('customer_id', String(selectedCustomerId));
      }
      if (selectedUserId && selectedUserId !== 'all') {
        params.set('user_id', String(selectedUserId));
      }

      const res = await apiRequest(`/api/reports/profit?${params.toString()}`, {
        method: 'GET',
      });

      setItems(Array.isArray(res?.items) ? res.items : []);
      if (res?.summary) {
        setSummary({
          total_sales: Number(res.summary.total_sales || 0),
          total_cost: Number(res.summary.total_cost || 0),
          net_profit: Number(res.summary.net_profit || 0),
          margin_pct: Number(res.summary.margin_pct || 0),
          invoices_count: Number(res.summary.invoices_count || 0),
          profitable_count: Number(res.summary.profitable_count || 0),
          loss_count: Number(res.summary.loss_count || 0),
        });
      }
    } catch (err) {
      setError(err?.message || 'تعذر جلب كشف الأرباح.');
    } finally {
      setLoading(false);
    }
  }, [fromDate, toDate, selectedCustomerId, selectedUserId]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (row) =>
        String(row.invoice_no || '').toLowerCase().includes(q) ||
        String(row.customer_name || '').toLowerCase().includes(q) ||
        String(row.full_name || row.user_name || '').toLowerCase().includes(q) ||
        String(row.invoice_date || '').includes(q)
    );
  }, [items, searchQuery]);

  const profitIsPositive = summary.net_profit >= 0;

  return (
    <ThemedPage className="themed-report px-3 py-4 sm:px-5 sm:py-5 lg:px-7 lg:py-6">
      <div className="mx-auto w-full max-w-[1600px] space-y-5">
        {/* Page heading */}
        <header className="flex flex-col gap-4 rounded-[22px] border border-page-border/80 bg-page-panel px-4 py-4 shadow-[0_5px_22px_-18px_rgba(15,23,42,0.24)] sm:flex-row sm:items-center sm:justify-between sm:px-6 sm:py-5 print:shadow-none">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-page-accent-soft text-page-accent-text ring-1 ring-inset ring-page-accent/25">
              <TrendingUp className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-lg font-black tracking-tight text-page-text sm:text-xl">كشف الأرباح</h1>
                <span className="rounded-full bg-page-subtle px-2.5 py-1 text-page-caption font-bold text-page-muted">التقارير المالية</span>
              </div>
              <p className="mt-1 text-xs leading-5 text-page-muted sm:text-[length:calc(var(--app-font-size)*13/14)]">
                نظرة تفصيلية على المبيعات والتكلفة وصافي الربح خلال الفترة المحددة
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:justify-end">
            <div className="inline-flex h-10 items-center gap-2 rounded-xl bg-page-subtle px-3 text-page-label font-semibold text-page-muted ring-1 ring-inset ring-page-border/80">
              <Calendar className="h-3.5 w-3.5 text-page-accent-text" />
              <span>الفترة</span>
              <bdi className="tabular-nums font-bold text-page-secondary">{fromDate || '—'} — {toDate || '—'}</bdi>
            </div>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-page-border bg-page-panel px-4 text-xs font-extrabold text-page-secondary transition hover:border-page-accent hover:bg-page-accent-soft/50 hover:text-page-accent-text cursor-pointer print:hidden"
            >
              <Printer className="h-4 w-4" />
              طباعة التقرير
            </button>
          </div>
        </header>

        {/* Financial overview */}
        <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
          <div className={`relative overflow-hidden rounded-[20px] border p-5 shadow-[0_5px_22px_-18px_rgba(15,23,42,0.2)] sm:col-span-2 xl:col-span-2 ${profitIsPositive ? 'border-page-success/25 bg-page-success-soft' : 'border-page-danger/40 bg-page-danger-soft'}`}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className={`text-xs font-extrabold ${profitIsPositive ? 'text-page-success' : 'text-page-danger'}`}>صافي الربح</p>
                <p className="mt-1 text-page-label text-page-muted">النتيجة النهائية للفترة المحددة</p>
              </div>
              <span className={`flex h-9 w-9 items-center justify-center rounded-xl ${profitIsPositive ? 'bg-page-panel/80 text-page-success' : 'bg-page-panel/80 text-page-danger'}`}>
                <TrendingUp className="h-[18px] w-[18px]" />
              </span>
            </div>
            <div className="mt-4 flex flex-wrap items-end justify-between gap-2">
              <p className={`tabular-nums text-[length:calc(var(--app-font-size)*27/14)] font-black leading-none tracking-tight sm:text-[length:calc(var(--app-font-size)*31/14)] ${profitIsPositive ? 'text-page-success' : 'text-page-danger'}`}>
                {formatMoney(summary.net_profit)} <span className="text-xs font-extrabold">د.ع</span>
              </p>
              <span className={`rounded-full px-2.5 py-1 text-page-caption font-extrabold ${profitIsPositive ? 'bg-page-panel/80 text-page-success' : 'bg-page-panel/80 text-page-danger'}`}>
                {profitIsPositive ? 'نتيجة ربح' : 'نتيجة خسارة'}
              </span>
            </div>
            <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-page-border pt-3">
              <span className="inline-flex items-center gap-1.5 text-page-label font-bold text-page-secondary">
                <ArrowUpRight className="h-3.5 w-3.5 text-page-accent-text" />
                رابحة <b className="tabular-nums text-page-text">{summary.profitable_count}</b>
              </span>
              <span className="inline-flex items-center gap-1.5 text-page-label font-bold text-page-secondary">
                <ArrowDownRight className="h-3.5 w-3.5 text-page-danger" />
                خاسرة <b className="tabular-nums text-page-text">{summary.loss_count}</b>
              </span>
            </div>
          </div>

          <div className="rounded-[20px] border border-page-border/80 bg-page-panel p-4 shadow-[0_5px_22px_-18px_rgba(15,23,42,0.2)]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-page-muted">إجمالي المبيعات</span>
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-page-subtle text-page-secondary"><Banknote className="h-4 w-4" /></span>
            </div>
            <p className="mt-4 tabular-nums text-[length:calc(var(--app-font-size)*22/14)] font-black tracking-tight text-page-text">{formatMoney(summary.total_sales)}</p>
            <div className="mt-2 flex items-center justify-between gap-2 text-page-label text-page-muted">
              <span>عدد الفواتير</span>
              <b className="tabular-nums font-extrabold text-page-secondary">{summary.invoices_count}</b>
            </div>
          </div>

          <div className="rounded-[20px] border border-page-border/80 bg-page-panel p-4 shadow-[0_5px_22px_-18px_rgba(15,23,42,0.2)]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-page-muted">تكلفة البضاعة</span>
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-page-info-soft text-page-info"><Wallet className="h-4 w-4" /></span>
            </div>
            <p className="mt-4 tabular-nums text-[length:calc(var(--app-font-size)*22/14)] font-black tracking-tight text-page-text">{formatMoney(summary.total_cost)}</p>
            <p className="mt-2 text-page-label text-page-muted">بحسب كلفة التعبئة المعتمدة</p>
          </div>

          <div className="rounded-[20px] border border-page-border/80 bg-page-panel p-4 shadow-[0_5px_22px_-18px_rgba(15,23,42,0.2)]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-page-muted">هامش الربح</span>
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-page-warning-soft text-page-warning"><Percent className="h-4 w-4" /></span>
            </div>
            <p className="mt-4 tabular-nums text-[length:calc(var(--app-font-size)*22/14)] font-black tracking-tight text-page-text">{formatPct(summary.margin_pct)}</p>
            <p className="mt-2 text-page-label text-page-muted">الربح نسبةً إلى المبيعات</p>
          </div>
        </section>

        {/* Filters */}
        <section className="rounded-[20px] border border-page-border/80 bg-page-panel p-4 shadow-[0_5px_22px_-18px_rgba(15,23,42,0.2)] sm:p-5 print:hidden">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <h2 className="text-sm font-black text-page-text">تحديد فترة التقرير والفلاتر</h2>
              <p className="mt-1 text-page-label text-page-muted">اختر مدة جاهزة أو فلتر حسب الزبون أو المستخدم</p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 rounded-xl bg-page-subtle p-1 ring-1 ring-inset ring-page-border/70">
              {DATE_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handlePresetChange(preset.id)}
                  className={`h-8 rounded-lg px-3 text-page-label font-bold transition cursor-pointer ${datePreset === preset.id ? 'bg-page-panel text-page-accent-text shadow-sm ring-1 ring-inset ring-page-border/80' : 'text-page-muted hover:bg-page-panel/70 hover:text-page-text'}`}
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
                  placeholderText="اختر تاريخ البداية"
                  wrapperClassName="w-full"
                  className="h-11 w-full rounded-xl border border-page-border bg-page-subtle pr-10 pl-3 text-center tabular-nums text-xs font-bold text-page-text outline-none transition hover:border-page-muted/60 focus:border-page-accent focus:bg-page-panel focus:ring-4 focus:ring-page-accent-soft"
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
                  placeholderText="اختر تاريخ النهاية"
                  wrapperClassName="w-full"
                  className="h-11 w-full rounded-xl border border-page-border bg-page-subtle pr-10 pl-3 text-center tabular-nums text-xs font-bold text-page-text outline-none transition hover:border-page-muted/60 focus:border-page-accent focus:bg-page-panel focus:ring-4 focus:ring-page-accent-soft"
                />
              </div>
            </div>

            <div className="xl:col-span-2">
              <label className="mb-1.5 block text-page-label font-extrabold text-page-secondary">الزبون</label>
              <select
                dir="rtl"
                value={selectedCustomerId}
                onChange={(e) => setSelectedCustomerId(e.target.value)}
                className="h-11 w-full rounded-xl border border-page-border bg-page-subtle px-3 text-xs font-bold text-page-text outline-none transition hover:border-page-muted/60 focus:border-page-accent focus:bg-page-panel focus:ring-4 focus:ring-page-accent-soft cursor-pointer"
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
                className="h-11 w-full rounded-xl border border-page-border bg-page-subtle px-3 text-xs font-bold text-page-text outline-none transition hover:border-page-muted/60 focus:border-page-accent focus:bg-page-panel focus:ring-4 focus:ring-page-accent-soft cursor-pointer"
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
              <label className="mb-1.5 block text-page-label font-extrabold text-page-secondary">البحث السريع</label>
              <div className="relative">
                <Search className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-page-muted" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="فاتورة، زبون، مستخدم..."
                  className="h-11 w-full rounded-xl border border-page-border bg-page-subtle pr-10 pl-9 text-xs font-semibold text-page-text outline-none transition placeholder:font-medium placeholder:text-page-muted hover:border-page-muted/60 focus:border-page-accent focus:bg-page-panel focus:ring-4 focus:ring-page-accent-soft"
                />
                {searchQuery && (
                  <button type="button" onClick={() => setSearchQuery('')} title="مسح البحث" className="absolute left-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-page-muted transition hover:bg-page-hover hover:text-page-secondary cursor-pointer">
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div className="flex items-end gap-2 sm:col-span-2 xl:col-span-2">
              <button
                type="button"
                onClick={loadReport}
                disabled={loading}
                className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-page-accent px-3 text-xs font-extrabold text-page-on-accent transition hover:bg-page-accent-hover disabled:cursor-not-allowed disabled:opacity-55 cursor-pointer"
              >
                {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                تحديث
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
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-page-border bg-page-panel text-page-muted transition hover:border-page-muted/60 hover:bg-page-hover hover:text-page-text cursor-pointer"
              >
                <RotateCcw className="h-4 w-4" />
              </button>
            </div>
          </div>
        </section>

        {/* Invoice details */}
        <section className="overflow-hidden rounded-[20px] border border-page-border/80 bg-page-panel shadow-[0_5px_22px_-18px_rgba(15,23,42,0.2)] print:shadow-none">
          <div className="flex flex-col gap-2 border-b border-page-border px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
            <div className="flex min-w-0 items-center gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-page-subtle text-page-secondary"><Receipt className="h-4 w-4" /></span>
              <div>
                <h2 className="text-sm font-black text-page-text">تفاصيل فواتير الفترة</h2>
                <p className="mt-0.5 text-page-label text-page-muted">تفصيل المبيعات والتكلفة والربح لكل فاتورة</p>
              </div>
            </div>
            <div className="flex items-center gap-2 self-start sm:self-auto">
              <span className="rounded-lg bg-page-subtle px-2.5 py-1.5 text-page-label font-bold text-page-secondary">
                المعروض <b className="tabular-nums text-page-text">{filteredItems.length}</b> من <b className="tabular-nums text-page-text">{items.length}</b>
              </span>
            </div>
          </div>

          {loading ? (
            <div className="flex min-h-64 flex-col items-center justify-center gap-3 p-6 text-center" aria-live="polite">
              <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-page-accent-soft text-page-accent-text"><Loader2 className="h-5 w-5 animate-spin" /></span>
              <div>
                <p className="text-sm font-extrabold text-page-secondary">جارٍ إعداد كشف الأرباح</p>
                <p className="mt-1 text-xs text-page-muted">يتم تحميل بيانات الفواتير للفترة المحددة</p>
              </div>
            </div>
          ) : error ? (
            <div className="flex min-h-64 flex-col items-center justify-center gap-3 p-6 text-center">
              <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-page-danger-soft text-page-danger"><AlertCircle className="h-5 w-5" /></span>
              <div>
                <p className="text-sm font-extrabold text-page-text">تعذر تحميل التقرير</p>
                <p className="mt-1 text-xs text-page-danger">{error}</p>
              </div>
              <button type="button" onClick={loadReport} className="inline-flex h-9 items-center gap-2 rounded-lg border border-page-border px-3 text-xs font-bold text-page-secondary transition hover:bg-page-hover cursor-pointer">
                <RefreshCw className="h-3.5 w-3.5" /> إعادة المحاولة
              </button>
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="flex min-h-64 flex-col items-center justify-center gap-3 p-6 text-center">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-page-subtle text-page-muted"><FileSearch className="h-5 w-5" /></span>
              <div>
                <p className="text-sm font-extrabold text-page-secondary">{items.length === 0 ? 'لا توجد فواتير مطابقة لهذه الفلاتر' : 'لم يتم العثور على نتائج مطابقة'}</p>
                <p className="mt-1 text-xs text-page-muted">{items.length === 0 ? 'جرّب تغيير الفترة أو الزبون أو المستخدم.' : 'غيّر كلمات البحث أو امسح البحث لعرض جميع الفواتير.'}</p>
              </div>
              {items.length > 0 && (
                <button type="button" onClick={() => setSearchQuery('')} className="text-xs font-extrabold text-page-accent-text hover:text-page-accent-text cursor-pointer">مسح البحث</button>
              )}
            </div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[900px] border-collapse text-right text-xs">
                  <thead>
                    <tr className="border-b border-page-border bg-page-subtle text-page-label text-page-muted">
                      <th className="px-4 py-3.5 font-extrabold">رقم الفاتورة</th>
                      <th className="px-4 py-3.5 font-extrabold">التاريخ</th>
                      <th className="px-4 py-3.5 font-extrabold">الزبون</th>
                      <th className="px-4 py-3.5 font-extrabold">المستخدم</th>
                      <th className="px-4 py-3.5 text-left font-extrabold">إجمالي البيع</th>
                      <th className="px-4 py-3.5 text-left font-extrabold">الكلفة</th>
                      <th className="px-4 py-3.5 text-left font-extrabold">صافي الربح</th>
                      <th className="px-4 py-3.5 text-center font-extrabold">الهامش</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-page-border">
                    {filteredItems.map((row) => {
                      const rowProfit = Number(row.net_profit || 0);
                      const isRowProfit = rowProfit >= 0;
                      return (
                        <tr key={row.sale_id} className="transition-colors hover:bg-page-hover/80">
                          <td className="whitespace-nowrap px-4 py-3.5">
                            <span className="inline-flex rounded-lg bg-page-subtle px-2.5 py-1.5 tabular-nums font-extrabold text-page-text">{row.invoice_no}</span>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3.5 tabular-nums text-page-muted">{row.invoice_date}</td>
                          <td className="max-w-[210px] px-4 py-3.5 font-bold text-page-text">
                            <span className="block truncate">{row.customer_name || '—'}</span>
                          </td>
                          <td className="max-w-[180px] px-4 py-3.5 font-bold text-page-secondary">
                            <span className="inline-flex max-w-full truncate rounded-md bg-page-subtle px-2 py-1 text-page-label font-bold text-page-secondary">
                              {row.full_name || row.user_name || '—'}
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3.5 text-left tabular-nums font-bold text-page-text">{formatMoney(row.total_sales)}</td>
                          <td className="whitespace-nowrap px-4 py-3.5 text-left tabular-nums font-bold text-page-muted">{formatMoney(row.total_cost)}</td>
                          <td className="whitespace-nowrap px-4 py-3.5 text-left">
                            <span className={`inline-flex rounded-lg px-2.5 py-1.5 tabular-nums font-black ${isRowProfit ? 'bg-page-success-soft text-page-success' : 'bg-page-danger-soft text-page-danger'}`}>{formatMoney(rowProfit)}</span>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3.5 text-center">
                            <span className="inline-flex min-w-[58px] justify-center rounded-full bg-page-subtle px-2.5 py-1 tabular-nums font-bold text-page-secondary">{formatPct(row.margin_pct)}</span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="border-t border-page-border bg-page-subtle font-extrabold text-page-text">
                      <td colSpan={4} className="px-4 py-4 text-xs">
                        إجماليات الفترة والفلاتر المحددة <span className="mr-1 tabular-nums text-page-muted">({summary.invoices_count} فاتورة)</span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-4 text-left tabular-nums">{formatMoney(summary.total_sales)}</td>
                      <td className="whitespace-nowrap px-4 py-4 text-left tabular-nums text-page-secondary">{formatMoney(summary.total_cost)}</td>
                      <td className={`whitespace-nowrap px-4 py-4 text-left tabular-nums font-black ${profitIsPositive ? 'text-page-success' : 'text-page-danger'}`}>{formatMoney(summary.net_profit)}</td>
                      <td className="whitespace-nowrap px-4 py-4 text-center tabular-nums">{formatPct(summary.margin_pct)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
              <div className="flex flex-col gap-1 border-t border-page-border px-4 py-3 text-page-caption text-page-muted sm:flex-row sm:items-center sm:justify-between sm:px-5">
                <span>الأرقام بالدينار العراقي (د.ع)</span>
                <span>الإجماليات في الأسفل تعكس الفترة والزبون والمستخدم المحددين</span>
              </div>
            </>
          )}
        </section>
      </div>
    </ThemedPage>
  );
}
