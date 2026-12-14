import React, { useEffect, useMemo, useState } from 'react';
import ThemedPage from '../constants/ThemedPage';
import { customerSelectStyles, selectTheme } from '../constants/selectTheme';
import Select from 'react-select';
import {
  FileSpreadsheet,
  Calendar,
  List,
  Layers,
  Wallet,
  RotateCcw,
  Printer,
  ChevronDown,
  ChevronUp,
  Package,
  AlertCircle,
} from 'lucide-react';
import { getCustomers } from '../../api/customers/customersapi';
import { getCustomerStatement } from '../../api/customers/customerstatement';

// بدّل هذه الدالة لربطها بـ API كشف الحساب الحقيقي عندك في الباك إند
// المتوقع إرجاعه: { accountInfo: { openedAt, openingBalance, openingBalanceNotes, updatedOpeningAt }, movements: [...] }
import DatePicker, { registerLocale } from 'react-datepicker';
import { ar } from 'date-fns/locale';
import 'react-datepicker/dist/react-datepicker.css';

registerLocale('ar', ar);

// دوال مساعدة لتحويل النص YYYY-MM-DD إلى Date والعكس حتى تبقى الفلترة متوافقة مع الباك إند
const parseISODate = (str) => {
  if (!str) return null;
  const [y, m, d] = str.split('-').map(Number);
  if (!y || !m || !d) return null;
  return new Date(y, m - 1, d);
};

const formatISODate = (date) => {
  if (!date || !(date instanceof Date) || Number.isNaN(date.getTime())) return '';
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

// حفظ حالة الصفحة (الزبون/التاريخ/نوع العرض) حتى لا تضيع عند التنقل لصفحة أخرى والرجوع
const STATE_KEY = 'matri-account-statement-v1';
const loadSavedState = () => {
  try {
    const raw = window.sessionStorage.getItem(STATE_KEY);
    return raw ? JSON.parse(raw) || {} : {};
  } catch {
    return {};
  }
};





const formatMoney = (value) => {
  const num = Number(value);
  if (!Number.isFinite(num)) return '0';
  return num.toLocaleString('en-US', { maximumFractionDigits: 2 });
};

const getBadgeStyle = (type) => {
  switch (type) {
    case 'opening':
      return 'bg-page-subtle text-page-secondary border-page-border';
    case 'opening_adjustment':
      return 'bg-page-warning-soft text-page-warning border-page-warning/40';
    case 'invoice_cash':
      return 'bg-page-success-soft text-page-success border-page-success/40';
    case 'invoice_credit':
    case 'invoice_partial':
      return 'bg-page-sky-soft text-page-sky border-page-sky/40';
    case 'payment':
      return 'bg-page-accent-soft text-page-accent-text border-page-accent/40';
    default:
      return 'bg-page-subtle text-page-secondary border-page-border';
  }
};

export default function AccountStatementPage() {
  const [saved] = useState(loadSavedState);
  const [customers, setCustomers] = useState([]);
  const [customersLoading, setCustomersLoading] = useState(true);
  const [selectedCustomerId, setSelectedCustomerId] = useState(saved.selectedCustomerId ?? '');

  const [dateFrom, setDateFrom] = useState(saved.dateFrom ?? '');
  const [dateTo, setDateTo] = useState(saved.dateTo ?? '');
  const [viewMode, setViewMode] = useState(saved.viewMode === 'detailed' ? 'detailed' : 'general'); // 'general' (للقوائم بدون تفاصيل المواد) | 'detailed' (مع تفاصيل المواد)
  const [expandedRows, setExpandedRows] = useState({});

  const [statement, setStatement] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');



  useEffect(() => {
  const onOpeningUpdated = (e) => {
    const detail = e?.detail;
    if (!detail || String(detail.customerId) !== String(selectedCustomerId)) return;
    setOpeningAlert(
      `تم تحديث الرصيد الافتتاحي إلى ${formatMoney(detail.openingBalance)} د.ع — جارٍ تحديث الكشف...`
    );
    // أعد استدعاء getCustomerStatement لنفس الزبون هنا
  };
  window.addEventListener('customer-opening-balance-updated', onOpeningUpdated);
  return () => window.removeEventListener('customer-opening-balance-updated', onOpeningUpdated);
}, [selectedCustomerId]);






  useEffect(() => {
    try {
      window.sessionStorage.setItem(
        STATE_KEY,
        JSON.stringify({ selectedCustomerId, dateFrom, dateTo, viewMode })
      );
    } catch {
      /* التخزين غير متاح: الصفحة تعمل بدونه */
    }
  }, [selectedCustomerId, dateFrom, dateTo, viewMode]);

  useEffect(() => {
    let active = true;
    setCustomersLoading(true);
    getCustomers()
      .then((res) => {
        if (!active) return;
        const list = Array.isArray(res)
          ? res
          : Array.isArray(res?.customers)
          ? res.customers
          : Array.isArray(res?.data?.customers)
          ? res.data.customers
          : [];
        setCustomers(list);
        if (list.length > 0 && !selectedCustomerId) {
          setSelectedCustomerId(String(list[0].id ?? list[0].customer_id ?? ''));
        }
      })
      .catch((err) => {
        console.error('فشل جلب الزبائن:', err);
      })
      .finally(() => {
        if (active) setCustomersLoading(false);
      });

    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

useEffect(() => {
  if (!selectedCustomerId) {
    setStatement(null);
    return;
  }

  let active = true;
  setLoading(true);
  setError('');
  setExpandedRows({});

  getCustomerStatement(selectedCustomerId, { from: dateFrom, to: dateTo })
    .then((res) => {
      if (!active) return;
      const data = res?.data && !res?.movements ? res.data : res;
      setStatement(data);
    })
    .catch((err) => {
      console.error('فشل تحميل كشف الحساب:', err);
      if (active) setError('تعذر تحميل بيانات كشف الحساب.');
    })
    .finally(() => {
      if (active) setLoading(false);
    });

  return () => {
    active = false;
  };
}, [selectedCustomerId, dateFrom, dateTo]);

  const customerOptions = useMemo(
    () =>
      customers.map((c) => {
        const id = String(c.id ?? c.customer_id ?? '');
        const phone = c.phone ? ` — ${c.phone}` : '';
        return {
          value: id,
          label: `${c.name || 'زبون بدون اسم'}${phone}`,
        };
      }),
    [customers]
  );

  const selectedCustomer = useMemo(
    () => customers.find((c) => String(c.id ?? c.customer_id ?? '') === String(selectedCustomerId)),
    [customers, selectedCustomerId]
  );

  // حساب الرصيد التراكمي لكل حركة: المبلغ السابق + الفاتورة الحالية / الحركة = المبلغ الصافي
  const computedRows = useMemo(() => {
    const rawList = Array.isArray(statement?.movements) ? [...statement.movements] : [];

rawList.sort((a, b) => {
  const ta = Date.parse(`${a.date || ''}T${a.time || '00:00:00'}`) || 0;
  const tb = Date.parse(`${b.date || ''}T${b.time || '00:00:00'}`) || 0;
  if (ta !== tb) return ta - tb;
  return (Number(a.id) || 0) - (Number(b.id) || 0);
});

    let runningBalance = 0;
    const withBalances = rawList.map((row) => {
      const previousAmount = runningBalance;
      const currentAmount = Number(row.delta) || 0;
      const netAmount = previousAmount + currentAmount;
      runningBalance = netAmount;

      return {
        ...row,
        previousAmount,
        currentAmount,
        netAmount,
      };
    });

    return withBalances.filter((row) => {
      if (dateFrom && row.date && row.date < dateFrom) return false;
      if (dateTo && row.date && row.date > dateTo) return false;
      return true;
    });
  }, [statement, dateFrom, dateTo]);

  const summary = useMemo(() => {
    const allMovements = Array.isArray(statement?.movements) ? statement.movements : [];
    const totalBalance = allMovements.reduce((acc, m) => acc + (Number(m.delta) || 0), 0);
    const openingBalance = Number(statement?.accountInfo?.openingBalance) || 0;
    const invoicesCount = allMovements.filter((m) => String(m.type).startsWith('invoice')).length;
    const paymentsTotal = allMovements
      .filter((m) => Number(m.delta) < 0)
      .reduce((acc, m) => acc + Math.abs(Number(m.delta) || 0), 0);

    return {
      totalBalance,
      openingBalance,
      invoicesCount,
      paymentsTotal,
      openedAt: statement?.accountInfo?.openedAt || '—',
      updatedOpeningAt: statement?.accountInfo?.updatedOpeningAt || null,
    };
  }, [statement]);

  const toggleRowExpand = (id) => {
    setExpandedRows((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const resetFilters = () => {
    setDateFrom('');
    setDateTo('');
  };

  return (
    <ThemedPage className="space-y-4 p-4 sm:p-6">
      {/* العنوان والإجراءات */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-page-border bg-page-panel px-4 py-3.5 shadow-2xs sm:px-6">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-page-accent-soft text-page-accent-text">
            <FileSpreadsheet className="h-5 w-5" />
          </span>
          <div>
            <h1 className="text-base font-extrabold text-page-text sm:text-lg">كشف حساب الزبون</h1>
            <p className="text-xs text-page-muted">
              {selectedCustomer ? `الحساب: ${selectedCustomer.name}` : 'اختر زبوناً لعرض كشف الحساب'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex h-10 items-center gap-2 rounded-xl border border-page-border bg-page-panel px-4 text-xs font-bold text-page-secondary transition hover:bg-page-hover cursor-pointer"
        >
          <Printer className="h-4 w-4 text-page-accent-text" />
          طباعة الكشف
        </button>
      </div>

      {/* شريط الفلاتر: تحديد الزبون + التاريخ + نوع العرض (عام / تفصيلي) */}
      <div className="rounded-2xl border border-page-border bg-page-panel p-4 shadow-2xs sm:p-5">
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-12 lg:items-end">
          {/* تحديد الزبون */}
          <div className="lg:col-span-4">
            <label className="mb-1.5 block text-xs font-extrabold text-page-secondary">تحديد الزبون</label>
            <Select
              isLoading={customersLoading}
              isRtl
              isSearchable
              isClearable
              placeholder="ابحث واختر الزبون..."
              noOptionsMessage={() => 'لا يوجد زبائن مطابقون'}
              options={customerOptions}
              value={customerOptions.find((o) => o.value === String(selectedCustomerId)) || null}
              onChange={(opt) => setSelectedCustomerId(opt ? opt.value : '')}
              theme={selectTheme}
              styles={customerSelectStyles}
            />
          </div>

          {/* من تاريخ */}
         {/* من تاريخ */}
<div className="sm:col-span-6 lg:col-span-3">
  <label className="mb-1.5 flex items-center gap-1.5 text-xs font-extrabold text-page-secondary">
    <Calendar className="h-3.5 w-3.5 text-page-accent-text" />
    من تاريخ
  </label>
  <div className="relative" dir="rtl">
    <DatePicker
      locale="ar"
      selected={parseISODate(dateFrom)}
      onChange={(date) => setDateFrom(formatISODate(date))}
      selectsStart
      startDate={parseISODate(dateFrom)}
      endDate={parseISODate(dateTo)}
      maxDate={parseISODate(dateTo) || undefined}
      dateFormat="yyyy/MM/dd"
      placeholderText="اختر تاريخ البداية..."
      isClearable
      showMonthDropdown
      showYearDropdown
      dropdownMode="select"
      wrapperClassName="w-full"
      className="h-[42px] w-full rounded-xl border border-page-border bg-page-subtle pr-3 pl-8 text-xs font-bold text-page-text outline-none transition focus:border-page-accent focus:bg-page-panel focus:ring-3 focus:ring-page-accent-soft"
    />
  </div>
</div>

{/* إلى تاريخ */}
<div className="sm:col-span-6 lg:col-span-3">
  <label className="mb-1.5 flex items-center gap-1.5 text-xs font-extrabold text-page-secondary">
    <Calendar className="h-3.5 w-3.5 text-page-accent-text" />
    إلى تاريخ
  </label>
  <div className="relative" dir="rtl">
    <DatePicker
      locale="ar"
      selected={parseISODate(dateTo)}
      onChange={(date) => setDateTo(formatISODate(date))}
      selectsEnd
      startDate={parseISODate(dateFrom)}
      endDate={parseISODate(dateTo)}
      minDate={parseISODate(dateFrom) || undefined}
      dateFormat="yyyy/MM/dd"
      placeholderText="اختر تاريخ النهاية..."
      isClearable
      showMonthDropdown
      showYearDropdown
      dropdownMode="select"
      wrapperClassName="w-full"
      className="h-[42px] w-full rounded-xl border border-page-border bg-page-subtle pr-3 pl-8 text-xs font-bold text-page-text outline-none transition focus:border-page-accent focus:bg-page-panel focus:ring-3 focus:ring-page-accent-soft"
    />
  </div>
</div>

          {/* إعادة ضبط التاريخ */}
          <div className="lg:col-span-2">
            <button
              type="button"
              onClick={resetFilters}
              disabled={!dateFrom && !dateTo}
              className="inline-flex h-[42px] w-full items-center justify-center gap-1.5 rounded-xl border border-page-border bg-page-panel px-3 text-xs font-bold text-page-secondary transition hover:bg-page-hover disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              إعادة التاريخ
            </button>
          </div>
        </div>

        {/* التبديل بين: فلترة بشكل عام (للقوائم بدون تفاصيل المواد) وفلترة بشكل تفصيلي (مع تفاصيل المواد) */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-page-border pt-3.5">
          <div className="inline-flex rounded-xl border border-page-border bg-page-subtle p-1">
            <button
              type="button"
              onClick={() => setViewMode('general')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-extrabold transition cursor-pointer ${
                viewMode === 'general'
                  ? 'bg-page-panel text-page-text shadow-2xs'
                  : 'text-page-secondary hover:text-page-text'
              }`}
            >
              <List className="h-3.5 w-3.5 text-page-accent-text" />
              عرض عام (بدون تفاصيل المواد)
            </button>

            <button
              type="button"
              onClick={() => setViewMode('detailed')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-extrabold transition cursor-pointer ${
                viewMode === 'detailed'
                  ? 'bg-page-panel text-page-text shadow-2xs'
                  : 'text-page-secondary hover:text-page-text'
              }`}
            >
              <Layers className="h-3.5 w-3.5 text-page-info" />
              عرض تفصيلي (مع تفاصيل المواد)
            </button>
          </div>

          {statement?.accountInfo && (
            <div className="flex flex-wrap items-center gap-3 text-xs font-bold text-page-secondary">
              <span>تاريخ فتح الحساب: <strong className="tabular-nums text-page-text">{summary.openedAt}</strong></span>
              {summary.updatedOpeningAt && (
                <span>• آخر تعديل للرصيد الافتتاحي: <strong className="tabular-nums text-page-warning">{summary.updatedOpeningAt}</strong></span>
              )}
            </div>
          )}
        </div>
      </div>

      {/* بطاقات الملخص والرصيد الكلي */}
      {selectedCustomerId && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <div className="rounded-2xl border border-page-accent/40 bg-page-panel p-4 shadow-2xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-page-muted">الرصيد الكلي الحالي</span>
              <Wallet className="h-4 w-4 text-page-accent-text" />
            </div>
            <p className="mt-2 tabular-nums text-xl font-black text-page-accent-text">
              {formatMoney(summary.totalBalance)} <span className="text-xs font-bold text-page-muted">د.ع</span>
            </p>
          </div>

          <div className="rounded-2xl border border-page-border bg-page-panel p-4 shadow-2xs">
            <span className="text-xs font-bold text-page-muted">الرصيد الافتتاحي</span>
            <p className="mt-2 tabular-nums text-xl font-extrabold text-page-text">
              {formatMoney(summary.openingBalance)} <span className="text-xs font-bold text-page-muted">د.ع</span>
            </p>
          </div>

          <div className="rounded-2xl border border-page-border bg-page-panel p-4 shadow-2xs">
            <span className="text-xs font-bold text-page-muted">عدد الفواتير المسجلة</span>
            <p className="mt-2 tabular-nums text-xl font-extrabold text-page-sky">
              {summary.invoicesCount} <span className="text-xs font-bold text-page-muted">فاتورة</span>
            </p>
          </div>

          <div className="rounded-2xl border border-page-border bg-page-panel p-4 shadow-2xs">
            <span className="text-xs font-bold text-page-muted">إجمالي التسديدات / الدفعات</span>
            <p className="mt-2 tabular-nums text-xl font-extrabold text-page-success">
              {formatMoney(summary.paymentsTotal)} <span className="text-xs font-bold text-page-muted">د.ع</span>
            </p>
          </div>
        </div>
      )}

      {/* جدول كشف الحساب: المبلغ السابق + الفاتورة الحالية = المبلغ الصافي */}
      <div className="overflow-hidden rounded-2xl border border-page-border bg-page-panel shadow-2xs">
        {!selectedCustomerId ? (
          <div className="flex min-h-64 flex-col items-center justify-center p-6 text-center text-page-muted">
            <p className="text-sm font-bold text-page-secondary">اختر زبوناً من القائمة أعلاه لعرض كشف الحساب</p>
          </div>
        ) : loading ? (
          <div className="flex min-h-64 items-center justify-center p-6 text-sm font-bold text-page-muted">
            جارٍ تحميل كشف الحساب...
          </div>
        ) : error ? (
          <div className="flex min-h-64 flex-col items-center justify-center gap-2 p-6 text-page-danger">
            <AlertCircle className="h-6 w-6" />
            <p className="text-sm font-bold">{error}</p>
          </div>
        ) : computedRows.length === 0 ? (
          <div className="flex min-h-64 items-center justify-center p-6 text-sm font-bold text-page-muted">
            لا توجد حركات ضمن الفترة المحددة.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[880px] border-collapse text-right text-xs">
              <thead>
                <tr className="border-b border-page-border bg-page-subtle text-page-secondary">
                  <th className="px-3 py-3.5 font-extrabold">التاريخ والوقت</th>
                  <th className="px-3 py-3.5 font-extrabold">المرجع</th>
                  <th className="px-3 py-3.5 font-extrabold">نوع الحركة / الدفع</th>
                  <th className="px-3 py-3.5 font-extrabold">المبلغ السابق</th>
                  <th className="px-3 py-3.5 font-extrabold">الفاتورة الحالية / الحركة</th>
                  <th className="px-3 py-3.5 font-extrabold">المبلغ الصافي</th>
                  <th className="px-3 py-3.5 font-extrabold">البيان / الملاحظات</th>
                  {viewMode === 'general' && <th className="px-3 py-3.5 text-center font-extrabold">المواد</th>}
                </tr>
              </thead>

              <tbody className="divide-y divide-page-border">
                {computedRows.map((row) => {
                  const hasItems = Array.isArray(row.items) && row.items.length > 0;
                  const isExpanded = viewMode === 'detailed' || Boolean(expandedRows[row.id]);
                  const currentSign = row.currentAmount > 0 ? '+' : '';

                  return (
                    <React.Fragment key={row.id}>
                      <tr className="transition hover:bg-page-hover/80">
                        <td className="whitespace-nowrap px-3 py-3 tabular-nums text-page-secondary">
                          <div>{row.date}</div>
                          {row.time && <div className="text-page-label text-page-muted">{row.time}</div>}
                        </td>

                        <td className="whitespace-nowrap px-3 py-3 tabular-nums font-bold text-page-text">
                          {row.reference || '—'}
                        </td>

                        <td className="whitespace-nowrap px-3 py-3">
                          <span className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-page-label font-extrabold ${getBadgeStyle(row.type)}`}>
                            {row.typeLabel}
                          </span>
                          {row.paymentType && (
                            <span className="mr-1.5 text-page-label font-bold text-page-muted">({row.paymentType})</span>
                          )}
                        </td>

                        {/* المبلغ السابق */}
                        <td className="whitespace-nowrap px-3 py-3 tabular-nums font-bold text-page-secondary">
                          {formatMoney(row.previousAmount)}
                        </td>

                        {/* الفاتورة الحالية / الحركة */}
                        <td
                          className={`whitespace-nowrap px-3 py-3 tabular-nums font-extrabold ${
                            row.currentAmount > 0
                              ? 'text-page-sky'
                              : row.currentAmount < 0
                              ? 'text-page-success'
                              : 'text-page-secondary'
                          }`}
                        >
                          {currentSign}
                          {formatMoney(row.currentAmount)}
                        </td>

                        {/* المبلغ الصافي = المبلغ السابق + الفاتورة الحالية */}
                        <td className="whitespace-nowrap px-3 py-3 tabular-nums text-sm font-black text-page-accent-text">
                          {formatMoney(row.netAmount)}
                        </td>

                        <td className="max-w-xs px-3 py-3 font-medium text-page-secondary">
                          {row.notes || '—'}
                        </td>

                        {viewMode === 'general' && (
                          <td className="px-3 py-3 text-center">
                            {hasItems ? (
                              <button
                                type="button"
                                onClick={() => toggleRowExpand(row.id)}
                                className="inline-flex items-center gap-1 rounded-lg border border-page-border bg-page-panel px-2.5 py-1 text-page-label font-bold text-page-secondary hover:bg-page-hover cursor-pointer"
                              >
                                {isExpanded ? (
                                  <>
                                    إخفاء <ChevronUp className="h-3.5 w-3.5" />
                                  </>
                                ) : (
                                  <>
                                    المواد ({row.items.length}) <ChevronDown className="h-3.5 w-3.5" />
                                  </>
                                )}
                              </button>
                            ) : (
                              <span className="text-page-secondary">—</span>
                            )}
                          </td>
                        )}
                      </tr>

                      {/* تفاصيل المواد: تظهر تلقائياً في الوضع التفصيلي، أو عند توسيع السطر في الوضع العام */}
                      {hasItems && isExpanded && (
                        <tr className="bg-page-subtle/60">
                          <td colSpan={viewMode === 'general' ? 8 : 7} className="px-3 pb-4 pt-1">
                            <div className="mr-3 max-w-3xl overflow-hidden rounded-xl border border-page-border border-r-4 border-r-page-info bg-page-panel shadow-2xs">
                              <div className="flex items-center justify-between gap-2 border-b border-page-border bg-page-subtle px-3 py-2">
                                <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-page-secondary">
                                  <Package className="h-3.5 w-3.5 text-page-info" />
                                  مواد الفاتورة
                                  <span className="rounded-md bg-page-panel px-1.5 py-0.5 tabular-nums text-page-label text-page-secondary ring-1 ring-page-border">
                                    {row.reference}
                                  </span>
                                </span>
                                <span className="text-page-label font-bold text-page-muted">
                                  {row.items.length} {row.items.length === 1 ? 'مادة' : 'مواد'}
                                </span>
                              </div>

                              <table className="w-full table-fixed border-collapse text-right text-xs">
                                <colgroup>
                                  <col style={{ width: '36px' }} />
                                  <col />
                                  <col style={{ width: '90px' }} />
                                  <col style={{ width: '70px' }} />
                                  <col style={{ width: '100px' }} />
                                  <col style={{ width: '110px' }} />
                                </colgroup>
                                <thead>
                                  <tr className="border-b border-page-border text-page-label text-page-muted">
                                    <th className="px-2 py-2 text-center font-bold">#</th>
                                    <th className="px-2 py-2 font-bold">المادة</th>
                                    <th className="px-2 py-2 text-center font-bold">التعبئة</th>
                                    <th className="px-2 py-2 text-center font-bold">الكمية</th>
                                    <th className="px-2 py-2 text-center font-bold">السعر</th>
                                    <th className="px-2 py-2 text-left font-bold">الإجمالي</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-page-border">
                                  {row.items.map((item, itemIndex) => {
                                    const qty = Number(item.qty) || 0;
                                    const unitPrice = Number(item.unitPrice) || 0;
                                    const lineTotal = qty * unitPrice;
                                    return (
                                      <tr key={item.id} className="hover:bg-page-hover/70">
                                        <td className="px-2 py-2 text-center tabular-nums text-page-label text-page-muted">{itemIndex + 1}</td>
                                        <td className="px-2 py-2 font-bold leading-5 text-page-text">{item.name}</td>
                                        <td className="px-2 py-2 text-center">
                                          <span className="inline-block rounded-md bg-page-subtle px-2 py-0.5 text-page-label font-bold text-page-secondary">
                                            {item.unit || '—'}
                                          </span>
                                        </td>
                                        <td className="px-2 py-2 text-center tabular-nums font-bold text-page-secondary">{formatMoney(qty)}</td>
                                        <td className="px-2 py-2 text-center tabular-nums text-page-secondary">{formatMoney(unitPrice)}</td>
                                        <td className="px-2 py-2 text-left tabular-nums font-extrabold text-page-accent-text">{formatMoney(lineTotal)}</td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                                <tfoot>
                                  <tr className="border-t border-page-border bg-page-subtle">
                                    <td colSpan={5} className="px-2 py-2 text-page-label font-extrabold text-page-secondary">
                                      مجموع المواد
                                    </td>
                                    <td className="px-2 py-2 text-left tabular-nums text-sm font-black text-page-text">
                                      {formatMoney(row.items.reduce((sum, it) => sum + (Number(it.qty) || 0) * (Number(it.unitPrice) || 0), 0))}
                                    </td>
                                  </tr>
                                </tfoot>
                              </table>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </ThemedPage>
  );
}
