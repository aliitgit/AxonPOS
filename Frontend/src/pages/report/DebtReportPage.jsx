import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Wallet,
  Search,
  Calendar,
  Printer,
  RotateCcw,
  Loader2,
  AlertCircle,
  Banknote,
  CheckCircle2,
  Clock,
  UserCheck,
  Users,
  RefreshCw,
  FileSearch,
  ChevronLeft,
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
  return num.toLocaleString('en-US', { maximumFractionDigits: 2 });
};

const formatPct = (val) => {
  const num = Number(val);
  if (!Number.isFinite(num)) return '0%';
  return `${num.toFixed(1)}%`;
};

const DATE_PRESETS = [
  { id: 'all_time', label: 'الرصيد التراكمي الكامل' },
  { id: 'today', label: 'اليوم' },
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

export default function DebtsReportPage() {
  const now = new Date();
  const [datePreset, setDatePreset] = useState('all_time');
  const [fromDate, setFromDate] = useState(toIsoDate(new Date(now.getFullYear(), now.getMonth(), 1)));
  const [toDate, setToDate] = useState(toIsoDate(now));

  const [customers, setCustomers] = useState([]);
  const [users, setUsers] = useState([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState('all');
  const [selectedUserId, setSelectedUserId] = useState('all');
  const [statusFilter, setStatusFilter] = useState('debtors'); // 'debtors' | 'overdue' | 'settled' | 'all'
  const [minDebt, setMinDebt] = useState('');
  const [searchQuery, setSearchQuery] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [items, setItems] = useState([]);
  const [summary, setSummary] = useState({
    customers_count: 0,
    debtors_count: 0,
    total_orders: 0,
    total_received: 0,
    total_debt: 0,
    collection_pct: 0,
  });

  const [ledgerLoading, setLedgerLoading] = useState(false);
  const [ledgerEntries, setLedgerEntries] = useState([]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await apiRequest('/api/reports/debts?mode=filters', { method: 'GET' });
        if (!active) return;
        if (Array.isArray(res?.customers)) setCustomers(res.customers);
        if (Array.isArray(res?.users)) setUsers(res.users);
      } catch {
        // تجاهل بهدوء في حال تعذر جلب القوائم
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const handlePresetChange = (presetId) => {
    setDatePreset(presetId);
    if (presetId !== 'all_time' && presetId !== 'custom') {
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
      if (datePreset === 'all_time') {
        params.set('all_time', '1');
      } else {
        if (fromDate) params.set('from', fromDate);
        if (toDate) params.set('to', toDate);
      }
      if (selectedCustomerId && selectedCustomerId !== 'all') {
        params.set('customer_id', String(selectedCustomerId));
      }
      if (selectedUserId && selectedUserId !== 'all') {
        params.set('user_id', String(selectedUserId));
      }
      if (statusFilter) {
        params.set('status', statusFilter);
      }
      if (minDebt && Number(minDebt) > 0) {
        params.set('min_debt', String(minDebt));
      }

      const res = await apiRequest(`/api/reports/debts?${params.toString()}`, {
        method: 'GET',
      });
      setItems(Array.isArray(res?.items) ? res.items : []);
      if (res?.summary) {
        setSummary({
          customers_count: Number(res.summary.customers_count || 0),
          debtors_count: Number(res.summary.debtors_count || 0),
          total_orders: Number(res.summary.total_orders || 0),
          total_received: Number(res.summary.total_received || 0),
          total_debt: Number(res.summary.total_debt || 0),
          collection_pct: Number(res.summary.collection_pct || 0),
        });
      }
    } catch (err) {
      setError(err?.message || 'تعذر جلب كشف المديونية.');
    } finally {
      setLoading(false);
    }
  }, [datePreset, fromDate, toDate, selectedCustomerId, selectedUserId, statusFilter, minDebt]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  useEffect(() => {
    if (!selectedCustomerId || selectedCustomerId === 'all') {
      setLedgerEntries([]);
      return;
    }
    let active = true;
    (async () => {
      setLedgerLoading(true);
      try {
        const params = new URLSearchParams();
        params.set('mode', 'customer_ledger');
        params.set('customer_id', String(selectedCustomerId));
        if (datePreset === 'all_time') {
          params.set('all_time', '1');
        } else {
          if (fromDate) params.set('from', fromDate);
          if (toDate) params.set('to', toDate);
        }
        if (selectedUserId && selectedUserId !== 'all') {
          params.set('user_id', String(selectedUserId));
        }

        const res = await apiRequest(`/api/reports/debts?${params.toString()}`, {
          method: 'GET',
        });
        if (active) {
          setLedgerEntries(Array.isArray(res?.ledger) ? res.ledger : []);
        }
      } catch {
        if (active) setLedgerEntries([]);
      } finally {
        if (active) setLedgerLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [selectedCustomerId, datePreset, fromDate, toDate, selectedUserId]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (row) =>
        String(row.customer_name || '').toLowerCase().includes(q) ||
        String(row.phone || '').toLowerCase().includes(q) ||
        String(row.status_label || '').toLowerCase().includes(q)
    );
  }, [items, searchQuery]);

  const focusedCustomer = useMemo(() => {
    if (!selectedCustomerId || selectedCustomerId === 'all') return null;
    return items.find((c) => String(c.customer_id) === String(selectedCustomerId)) || null;
  }, [items, selectedCustomerId]);

  const resetAllFilters = () => {
    const d = new Date();
    setDatePreset('all_time');
    setFromDate(toIsoDate(new Date(d.getFullYear(), d.getMonth(), 1)));
    setToDate(toIsoDate(d));
    setSelectedCustomerId('all');
    setSelectedUserId('all');
    setStatusFilter('debtors');
    setMinDebt('');
    setSearchQuery('');
  };

  return (
    <ThemedPage className="themed-report px-3 py-4 sm:px-5 sm:py-5 lg:px-7 lg:py-6">
      <div className="mx-auto w-full max-w-[1600px] space-y-5">
        {/* Page heading */}
        <header className="flex flex-col gap-4 rounded-[22px] border border-page-border/80 bg-page-panel px-4 py-4 shadow-[0_5px_22px_-18px_rgba(15,23,42,0.24)] sm:flex-row sm:items-center sm:justify-between sm:px-6 sm:py-5 print:shadow-none">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-page-info-soft text-page-info ring-1 ring-inset ring-page-info/25">
              <Wallet className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-lg font-black tracking-tight text-page-text sm:text-xl">كشف المديونية والذمم</h1>
                <span className="rounded-full bg-page-subtle px-2.5 py-1 text-page-caption font-bold text-page-muted">
                  التقارير المالية
                </span>
              </div>
              <p className="mt-1 text-xs leading-5 text-page-muted sm:text-[length:calc(var(--app-font-size)*13/14)]">
                متابعة الزبائن المدينين، إجمالي الطلبات، سندات القبض المستلمة، وتفصيل حساب كل زبون على حدة
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:justify-end">
            <div className="inline-flex h-10 items-center gap-2 rounded-xl bg-page-subtle px-3 text-page-label font-semibold text-page-muted ring-1 ring-inset ring-page-border/80">
              <Calendar className="h-3.5 w-3.5 text-page-info" />
              <span>النطاق</span>
              <bdi className="tabular-nums font-bold text-page-secondary">
                {datePreset === 'all_time' ? 'تراكمي كامل' : `${fromDate || '—'} — ${toDate || '—'}`}
              </bdi>
            </div>

            {selectedCustomerId !== 'all' && (
              <button
                type="button"
                onClick={() => setSelectedCustomerId('all')}
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-page-accent/40 bg-page-accent-soft px-3.5 text-xs font-extrabold text-page-accent-text transition hover:bg-page-accent/20 cursor-pointer print:hidden"
              >
                <Users className="h-4 w-4" />
                عرض كل الزبائن
              </button>
            )}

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
          <div className="relative overflow-hidden rounded-[20px] border border-page-info/40 bg-page-info-soft p-5 shadow-[0_5px_22px_-18px_rgba(15,23,42,0.2)] sm:col-span-2 xl:col-span-2">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-extrabold text-page-info">صافي المديونية المستحقة لنا</p>
                <p className="mt-1 text-page-label text-page-muted">المتبقي بذمة الزبائن المحددين</p>
              </div>
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-page-panel/85 text-page-info">
                <Wallet className="h-[18px] w-[18px]" />
              </span>
            </div>
            <div className="mt-4 flex flex-wrap items-end justify-between gap-2">
              <p className="tabular-nums text-[length:calc(var(--app-font-size)*27/14)] font-black leading-none tracking-tight text-page-info sm:text-[length:calc(var(--app-font-size)*31/14)]">
                {formatMoney(summary.total_debt)} <span className="text-xs font-extrabold">د.ع</span>
              </p>
              <span className="rounded-full bg-page-panel/85 px-2.5 py-1 text-page-caption font-extrabold text-page-info">
                ذمم نشطة
              </span>
            </div>
            <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-page-border pt-3">
              <span className="inline-flex items-center gap-1.5 text-page-label font-bold text-page-secondary">
                <Users className="h-3.5 w-3.5 text-page-info" />
                زبائن مدينون <b className="tabular-nums text-page-text">{summary.debtors_count}</b>
              </span>
              <span className="inline-flex items-center gap-1.5 text-page-label font-bold text-page-secondary">
                <CheckCircle2 className="h-3.5 w-3.5 text-page-accent-text" />
                إجمالي الزبائن في الكشف <b className="tabular-nums text-page-text">{summary.customers_count}</b>
              </span>
            </div>
          </div>

          <div className="rounded-[20px] border border-page-border/80 bg-page-panel p-4 shadow-[0_5px_22px_-18px_rgba(15,23,42,0.2)]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-page-muted">الطلب الكلي</span>
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-page-subtle text-page-secondary">
                <Banknote className="h-4 w-4" />
              </span>
            </div>
            <p className="mt-4 tabular-nums text-[length:calc(var(--app-font-size)*22/14)] font-black tracking-tight text-page-text">
              {formatMoney(summary.total_orders)}
            </p>
            <p className="mt-2 text-page-label text-page-muted">مجموع فواتير الزبائن</p>
          </div>

          <div className="rounded-[20px] border border-page-border/80 bg-page-panel p-4 shadow-[0_5px_22px_-18px_rgba(15,23,42,0.2)]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-page-muted">مجموع المستلم</span>
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-page-accent-soft text-page-accent-text">
                <CheckCircle2 className="h-4 w-4" />
              </span>
            </div>
            <p className="mt-4 tabular-nums text-[length:calc(var(--app-font-size)*22/14)] font-black tracking-tight text-page-accent-text">
              {formatMoney(summary.total_received)}
            </p>
            <p className="mt-2 text-page-label text-page-muted">سندات القبض المقبوضة</p>
          </div>

          <div className="rounded-[20px] border border-page-border/80 bg-page-panel p-4 shadow-[0_5px_22px_-18px_rgba(15,23,42,0.2)]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-page-muted">نسبة السداد</span>
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-page-warning-soft text-page-warning">
                <Clock className="h-4 w-4" />
              </span>
            </div>
            <p className="mt-4 tabular-nums text-[length:calc(var(--app-font-size)*22/14)] font-black tracking-tight text-page-text">
              {formatPct(summary.collection_pct)}
            </p>
            <p className="mt-2 text-page-label text-page-muted">نسبة المستلم للطلبات</p>
          </div>
        </section>

        {/* Filters */}
        <section className="rounded-[20px] border border-page-border/80 bg-page-panel p-4 shadow-[0_5px_22px_-18px_rgba(15,23,42,0.2)] sm:p-5 print:hidden">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <h2 className="text-sm font-black text-page-text">تحديد فترة الكشف والفلاتر</h2>
              <p className="mt-1 text-page-label text-page-muted">
                اختر النطاق الزمني، وحدد زبوناً معيناً أو حالة الدين أو الحد الأدنى
              </p>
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
            {datePreset !== 'all_time' && (
              <>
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
              </>
            )}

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

            <div className="xl:col-span-2">
              <label className="mb-1.5 block text-page-label font-extrabold text-page-secondary">حالة المديونية</label>
              <select
                dir="rtl"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="h-11 w-full rounded-xl border border-page-border bg-page-subtle px-3 text-xs font-bold text-page-text outline-none transition hover:border-page-muted/60 focus:border-page-accent focus:bg-page-panel focus:ring-4 focus:ring-page-accent-soft cursor-pointer"
              >
                <option value="debtors">المدينون فقط</option>
                <option value="overdue">متأخر (+30 يوم)</option>
                <option value="settled">مسدد بالكامل</option>
                <option value="all">الكل</option>
              </select>
            </div>

            <div className={datePreset !== 'all_time' ? 'sm:col-span-2 xl:col-span-2' : 'xl:col-span-2'}>
              <label className="mb-1.5 block text-page-label font-extrabold text-page-secondary">حد أدنى للدين</label>
              <input
                type="number"
                min="0"
                step="1000"
                value={minDebt}
                onChange={(e) => setMinDebt(e.target.value)}
                placeholder="مثال: 50000"
                className="h-11 w-full rounded-xl border border-page-border bg-page-subtle px-3 tabular-nums text-xs font-bold text-page-text outline-none transition placeholder:font-normal placeholder:text-page-muted hover:border-page-muted/60 focus:border-page-accent focus:bg-page-panel focus:ring-4 focus:ring-page-accent-soft"
              />
            </div>

            <div className={datePreset !== 'all_time' ? 'sm:col-span-2 xl:col-span-8' : 'sm:col-span-2 xl:col-span-8'}>
              <label className="mb-1.5 block text-page-label font-extrabold text-page-secondary">البحث السريع</label>
              <div className="relative">
                <Search className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-page-muted" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="اسم الزبون أو رقم الهاتف..."
                  className="h-11 w-full rounded-xl border border-page-border bg-page-subtle pr-10 pl-9 text-xs font-semibold text-page-text outline-none transition placeholder:font-medium placeholder:text-page-muted hover:border-page-muted/60 focus:border-page-accent focus:bg-page-panel focus:ring-4 focus:ring-page-accent-soft"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    title="مسح البحث"
                    className="absolute left-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-page-muted transition hover:bg-page-hover hover:text-page-secondary cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div className="flex items-end gap-2 sm:col-span-2 xl:col-span-4">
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
                onClick={resetAllFilters}
                title="إعادة تعيين الفلاتر"
                aria-label="إعادة تعيين الفلاتر"
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-page-border bg-page-panel text-page-muted transition hover:border-page-muted/60 hover:bg-page-hover hover:text-page-text cursor-pointer"
              >
                <RotateCcw className="h-4 w-4" />
              </button>
            </div>
          </div>
        </section>

        {/* Customers debts table */}
        <section className="overflow-hidden rounded-[20px] border border-page-border/80 bg-page-panel shadow-[0_5px_22px_-18px_rgba(15,23,42,0.2)] print:shadow-none">
          <div className="flex flex-col gap-2 border-b border-page-border px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
            <div className="flex min-w-0 items-center gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-page-subtle text-page-secondary">
                <Users className="h-4 w-4" />
              </span>
              <div>
                <h2 className="text-sm font-black text-page-text">تفصيل مديونية الزبائن</h2>
                <p className="mt-0.5 text-page-label text-page-muted">
                  اضغط على أي زبون لتحديد حسابه وعرض فواتيره وسندات القبض الخاصة به
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 self-start sm:self-auto">
              <span className="rounded-lg bg-page-subtle px-2.5 py-1.5 text-page-label font-bold text-page-secondary">
                المعروض <b className="tabular-nums text-page-text">{filteredItems.length}</b> من{' '}
                <b className="tabular-nums text-page-text">{items.length}</b>
              </span>
            </div>
          </div>

          {loading ? (
            <div className="flex min-h-64 flex-col items-center justify-center gap-3 p-6 text-center" aria-live="polite">
              <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-page-accent-soft text-page-accent-text">
                <Loader2 className="h-5 w-5 animate-spin" />
              </span>
              <div>
                <p className="text-sm font-extrabold text-page-secondary">جارٍ إعداد كشف المديونية</p>
                <p className="mt-1 text-xs text-page-muted">يتم احتساب الطلبات وسندات القبض والأرصدة</p>
              </div>
            </div>
          ) : error ? (
            <div className="flex min-h-64 flex-col items-center justify-center gap-3 p-6 text-center">
              <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-page-danger-soft text-page-danger">
                <AlertCircle className="h-5 w-5" />
              </span>
              <div>
                <p className="text-sm font-extrabold text-page-text">تعذر تحميل التقرير</p>
                <p className="mt-1 text-xs text-page-danger">{error}</p>
              </div>
              <button
                type="button"
                onClick={loadReport}
                className="inline-flex h-9 items-center gap-2 rounded-lg border border-page-border px-3 text-xs font-bold text-page-secondary transition hover:bg-page-hover cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" /> إعادة المحاولة
              </button>
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="flex min-h-64 flex-col items-center justify-center gap-3 p-6 text-center">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-page-subtle text-page-muted">
                <FileSearch className="h-5 w-5" />
              </span>
              <div>
                <p className="text-sm font-extrabold text-page-secondary">
                  {items.length === 0 ? 'لا توجد ديون مطابقة لهذه الفلاتر' : 'لم يتم العثور على نتائج مطابقة'}
                </p>
                <p className="mt-1 text-xs text-page-muted">
                  {items.length === 0 ? 'جرّب تغيير حالة المديونية أو النطاق الزمني.' : 'غيّر كلمات البحث أو امسح البحث.'}
                </p>
              </div>
              {items.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="text-xs font-extrabold text-page-accent-text hover:text-page-accent-text cursor-pointer"
                >
                  مسح البحث
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[980px] border-collapse text-right text-xs">
                  <thead>
                    <tr className="border-b border-page-border bg-page-subtle text-page-label text-page-muted">
                      <th className="px-4 py-3.5 font-extrabold">الزبون</th>
                      <th className="px-4 py-3.5 font-extrabold">الهاتف</th>
                      <th className="px-4 py-3.5 text-center font-extrabold">الفواتير / السندات</th>
                      <th className="px-4 py-3.5 text-left font-extrabold">الطلب الكلي</th>
                      <th className="px-4 py-3.5 text-left font-extrabold">مجموع المستلم</th>
                      <th className="px-4 py-3.5 text-left font-extrabold">المديونية المتبقية</th>
                      <th className="px-4 py-3.5 text-center font-extrabold">نسبة السداد</th>
                      <th className="px-4 py-3.5 font-extrabold">آخر فاتورة</th>
                      <th className="px-4 py-3.5 text-center font-extrabold">الحالة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-page-border">
                    {filteredItems.map((row) => {
                      const isSelected = String(row.customer_id) === String(selectedCustomerId);
                      const hasDebt = Number(row.total_debt || 0) > 0.01;
                      const isOverdue = hasDebt && row.days_since_last_activity != null && row.days_since_last_activity >= 30;

                      return (
                        <tr
                          key={row.customer_id}
                          onClick={() =>
                            setSelectedCustomerId(isSelected ? 'all' : String(row.customer_id))
                          }
                          className={`transition-colors cursor-pointer ${
                            isSelected ? 'bg-page-accent-soft hover:bg-page-accent/20' : 'hover:bg-page-hover/80'
                          }`}
                        >
                          <td className="px-4 py-3.5 font-extrabold text-page-text">
                            <div className="flex items-center gap-2">
                              <span>{row.customer_name}</span>
                              {isSelected && (
                                <span className="rounded bg-page-accent px-1.5 py-0.5 text-page-caption font-bold text-page-on-accent">
                                  محدد
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3.5 tabular-nums text-page-label text-page-muted">
                            {row.phone || '—'}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3.5 text-center tabular-nums font-bold text-page-secondary">
                            <span>{row.invoices_count}</span>
                            <span className="mx-1 text-page-muted">/</span>
                            <span className="text-page-accent-text">{row.vouchers_count}</span>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3.5 text-left tabular-nums font-bold text-page-text">
                            {formatMoney(row.total_orders)}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3.5 text-left tabular-nums font-bold text-page-accent-text">
                            {formatMoney(row.total_received)}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3.5 text-left">
                            <span
                              className={`inline-flex rounded-lg px-2.5 py-1.5 tabular-nums font-black ${
                                hasDebt ? 'bg-page-info-soft text-page-info' : 'bg-page-subtle text-page-muted'
                              }`}
                            >
                              {formatMoney(row.total_debt)}
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3.5 text-center">
                            <span className="inline-flex min-w-[58px] justify-center rounded-full bg-page-subtle px-2.5 py-1 tabular-nums font-bold text-page-secondary">
                              {formatPct(row.collection_pct)}
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3.5 tabular-nums text-page-label text-page-muted">
                            {row.last_invoice_date || '—'}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3.5 text-center">
                            <span
                              className={`inline-flex rounded-full px-2.5 py-1 text-page-caption font-extrabold ${
                                isOverdue
                                  ? 'bg-page-danger-soft text-page-danger'
                                  : hasDebt
                                    ? 'bg-page-warning-soft text-page-warning'
                                    : 'bg-page-accent-soft text-page-accent-text'
                              }`}
                            >
                              {row.status_label}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="border-t border-page-border bg-page-subtle font-extrabold text-page-text">
                      <td colSpan={3} className="px-4 py-4 text-xs">
                        إجمالي الكل <span className="mr-1 tabular-nums text-page-muted">({summary.debtors_count} مدين من {summary.customers_count})</span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-4 text-left tabular-nums">
                        {formatMoney(summary.total_orders)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-4 text-left tabular-nums text-page-accent-text">
                        {formatMoney(summary.total_received)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-4 text-left tabular-nums font-black text-page-info">
                        {formatMoney(summary.total_debt)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-4 text-center tabular-nums">
                        {formatPct(summary.collection_pct)}
                      </td>
                      <td colSpan={2} className="px-4 py-4 text-left text-page-label text-page-muted">
                        بالدينار العراقي (د.ع)
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
              <div className="flex flex-col gap-1 border-t border-page-border px-4 py-3 text-page-caption text-page-muted sm:flex-row sm:items-center sm:justify-between sm:px-5">
                <span>الأرقام بالدينار العراقي (د.ع)</span>
                <span>الإجماليات في الأسفل تعكس الفلاتر المحددة حالياً</span>
              </div>
            </>
          )}
        </section>

        {/* Focused customer ledger */}
        {selectedCustomerId !== 'all' && (
          <section className="overflow-hidden rounded-[20px] border border-page-info/40 bg-page-panel shadow-[0_5px_22px_-18px_rgba(15,23,42,0.2)]">
            <div className="flex flex-col gap-3 border-b border-page-info/25 bg-page-info-soft/40 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-page-accent text-page-on-accent">
                  <UserCheck className="h-5 w-5" />
                </span>
                <div>
                  <h3 className="text-sm font-black text-page-text">
                    تفصيل حساب الزبون: {focusedCustomer?.customer_name || 'زبون محدد'}
                  </h3>
                  <p className="mt-0.5 text-page-label text-page-muted">
                    الطلب الكلي: <b className="tabular-nums text-page-text">{formatMoney(focusedCustomer?.total_orders)}</b> | المستلم:{' '}
                    <b className="tabular-nums text-page-accent-text">{formatMoney(focusedCustomer?.total_received)}</b> | المتبقي:{' '}
                    <b className="tabular-nums text-page-info">{formatMoney(focusedCustomer?.total_debt)}</b>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedCustomerId('all')}
                className="inline-flex h-9 items-center gap-1 self-start rounded-xl border border-page-border bg-page-panel px-3 text-xs font-bold text-page-secondary hover:bg-page-hover sm:self-auto cursor-pointer print:hidden"
              >
                <ChevronLeft className="h-4 w-4" />
                إغلاق التفصيل
              </button>
            </div>

            {ledgerLoading ? (
              <div className="flex min-h-40 items-center justify-center gap-2 p-6 text-xs font-bold text-page-secondary">
                <Loader2 className="h-4 w-4 animate-spin text-page-info" />
                جارٍ تحميل فواتير وسندات قبض الزبون...
              </div>
            ) : ledgerEntries.length === 0 ? (
              <div className="p-6 text-center text-xs font-bold text-page-muted">
                لا توجد فواتير أو سندات قبض مسجلة لهذا الزبون ضمن الفلاتر الحالية.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[820px] border-collapse text-right text-xs">
                  <thead>
                    <tr className="border-b border-page-border bg-page-subtle text-page-label text-page-muted">
                      <th className="px-4 py-3 font-extrabold">المرجع (فاتورة / سند قبض)</th>
                      <th className="px-4 py-3 font-extrabold">التاريخ</th>
                      <th className="px-4 py-3 font-extrabold">المستخدم</th>
                      <th className="px-4 py-3 text-left font-extrabold">قيمة الطلب</th>
                      <th className="px-4 py-3 text-left font-extrabold">المستلم</th>
                      <th className="px-4 py-3 text-left font-extrabold">المتبقي</th>
                      <th className="px-4 py-3 font-extrabold">ملاحظات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-page-border">
                    {ledgerEntries.map((entry, idx) => {
                      const isReceipt = entry.entry_type === 'receipt';
                      return (
                        <tr key={`${entry.reference_no}-${idx}`} className="hover:bg-page-hover/70">
                          <td className="whitespace-nowrap px-4 py-3 tabular-nums font-extrabold text-page-text">
                            <span
                              className={`inline-flex rounded-md px-2 py-1 text-page-label font-extrabold ${
                                isReceipt ? 'bg-page-accent-soft text-page-accent-text' : 'bg-page-subtle text-page-text'
                              }`}
                            >
                              {entry.reference_no}
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 tabular-nums text-page-label text-page-muted">
                            {entry.entry_date}
                          </td>
                          <td className="px-4 py-3 font-bold text-page-secondary">{entry.user_name}</td>
                          <td className="whitespace-nowrap px-4 py-3 text-left tabular-nums font-bold text-page-text">
                            {isReceipt ? '—' : formatMoney(entry.amount)}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-left tabular-nums font-bold text-page-accent-text">
                            {formatMoney(entry.paid_amount)}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-left tabular-nums font-black text-page-info">
                            {formatMoney(entry.balance)}
                          </td>
                          <td className="px-4 py-3 text-page-muted">{entry.notes || '—'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}
      </div>
    </ThemedPage>
  );
}
