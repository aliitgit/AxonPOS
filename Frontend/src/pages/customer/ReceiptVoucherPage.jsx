import React, { useCallback, useEffect, useMemo, useState } from 'react';
import ThemedPage from '../constants/ThemedPage';
import { customerSelectStyles, selectTheme } from '../constants/selectTheme';
import Select from 'react-select';
import DatePicker, { registerLocale } from 'react-datepicker';
import { ar } from 'date-fns/locale';
import 'react-datepicker/dist/react-datepicker.css';
import {
  Receipt,
  Calendar,
  Wallet,
  Banknote,
  CreditCard,
  Printer,
  CheckCircle2,
  AlertCircle,
  RotateCcw,
  Loader2,
  History,
} from 'lucide-react';
import { getCustomers } from '../../api/customers/customersapi';
import { getCustomerBalance } from '../../api/cashersales/Customerbalanceapi';
import { createReceiptVoucher } from '../../api/customers/receiptVoucherApi';

registerLocale('ar', ar);



const formatMoney = (value) => {
  const num = Number(value);
  if (!Number.isFinite(num)) return '0';
  return num.toLocaleString('en-US', { maximumFractionDigits: 2 });
};

const getTodayISO = () => {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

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

export default function ReceiptVoucherPage({ onOpenVouchersList }) {
  const [customers, setCustomers] = useState([]);
  const [customersLoading, setCustomersLoading] = useState(true);
  const [selectedCustomerId, setSelectedCustomerId] = useState('');

  const [currentBalance, setCurrentBalance] = useState(0);
  const [loadingBalance, setLoadingBalance] = useState(false);

  const [voucherNumber, setVoucherNumber] = useState('');
  const [voucherDate, setVoucherDate] = useState(getTodayISO);
  const [paymentMethod, setPaymentMethod] = useState('cash');
  const [amount, setAmount] = useState('');
  const [notes, setNotes] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null);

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
        setCustomers(list.filter((c) => Number(c.id) !== 1));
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
  }, []);

  const fetchCustomerCurrentBalance = useCallback(async (custId) => {
    if (!custId) {
      setCurrentBalance(0);
      return;
    }
    setLoadingBalance(true);
    try {
      const res = await getCustomerBalance(custId);
      const bal = Number(res?.balance?.current_balance ?? res?.current_balance ?? 0);
      setCurrentBalance(Number.isFinite(bal) ? bal : 0);
    } catch {
      setCurrentBalance(0);
    } finally {
      setLoadingBalance(false);
    }
  }, []);

  useEffect(() => {
    fetchCustomerCurrentBalance(selectedCustomerId);
  }, [selectedCustomerId, fetchCustomerCurrentBalance]);

  const customerOptions = useMemo(
    () =>
      customers.map((c) => ({
        value: String(c.id),
        label: c.phone ? `${c.name} — ${c.phone}` : c.name || `زبون #${c.id}`,
      })),
    [customers]
  );

  const numericAmount = Math.max(0, Number(amount) || 0);
  const balanceAfterVoucher = currentBalance - numericAmount;

  const handleOpenPreviousVouchers = () => {
    if (typeof onOpenVouchersList === 'function') {
      onOpenVouchersList();
      return;
    }
    window.dispatchEvent(
      new CustomEvent('open-app-tab', {
        detail: { id: 'receipt-vouchers-list', title: 'السندات السابقة' },
      })
    );
  };

  const handleReset = () => {
    setAmount('');
    setNotes('');
    setVoucherNumber('');
    setFeedback(null);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFeedback(null);

    if (!selectedCustomerId) {
      setFeedback({ type: 'error', text: 'يرجى اختيار الزبون أولاً.' });
      return;
    }
    if (numericAmount <= 0) {
      setFeedback({ type: 'error', text: 'يرجى إدخال مبلغ قبض أكبر من صفر.' });
      return;
    }

    setSubmitting(true);
    try {
      const res = await createReceiptVoucher({
        voucher_number: voucherNumber.trim(),
        voucher_date: voucherDate,
        customer_id: Number(selectedCustomerId),
        received_amount: numericAmount,
        payment_method: paymentMethod,
        notes: notes.trim() || null,
      });

      if (res?.success === false) {
        throw new Error(res?.message || 'تعذر حفظ سند القبض.');
      }

      const savedNum = res?.voucher_number || voucherNumber || 'جديد';
      const newBal = Number(res?.remaining_balance ?? balanceAfterVoucher);

      setFeedback({
        type: 'success',
        text: `تم حفظ سند القبض رقم (${savedNum}) بمبلغ ${formatMoney(numericAmount)} د.ع — الرصيد المتبقي للزبون: ${formatMoney(newBal)} د.ع`,
      });

      setAmount('');
      setNotes('');
      setVoucherNumber('');
      await fetchCustomerCurrentBalance(selectedCustomerId);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err?.message || 'حدث خطأ أثناء حفظ سند القبض.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ThemedPage className="space-y-5 p-4 sm:p-6 lg:p-7">
      {/* رأس الصفحة */}
      <div className="relative flex flex-wrap items-center justify-between gap-4 overflow-hidden rounded-[22px] border border-page-border/80 bg-page-panel px-5 py-5 shadow-[0_8px_28px_-22px_rgba(15,23,42,0.22)] sm:px-7">
        <div className="flex items-center gap-3">
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-page-accent-soft text-page-accent-text ring-1 ring-page-accent/25">
            <Receipt className="h-5 w-5" />
          </span>
          <div>
            <h1 className="text-lg font-black tracking-tight text-page-text sm:text-xl">سند قبض</h1>
            <p className="text-[length:calc(var(--app-font-size)*13/14)] leading-6 text-page-muted">
              تسجيل دفعة أو تسديد من حساب الزبون وتحديث رصيده مباشرة
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleOpenPreviousVouchers}
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-page-accent/25 bg-page-accent-soft px-4 text-xs font-extrabold text-page-accent-text transition duration-200 hover:border-page-accent hover:bg-page-accent-soft cursor-pointer"
          >
            <History className="h-4 w-4 text-page-accent-text" />
            عرض السندات السابقة
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-page-border bg-page-panel px-4 text-xs font-bold text-page-secondary transition duration-200 hover:border-page-muted/60 hover:bg-page-hover cursor-pointer"
          >
            <Printer className="h-4 w-4 text-page-accent-text" />
            طباعة
          </button>
        </div>
      </div>

      {/* بطاقات الرصيد */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
        <div className="rounded-[20px] border border-page-border/80 bg-page-panel p-5 shadow-[0_8px_28px_-24px_rgba(15,23,42,0.25)] transition-shadow hover:shadow-[0_12px_32px_-24px_rgba(15,23,42,0.3)]">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-page-muted">المبلغ السابق (رصيد الزبون)</span>
            <Wallet className="h-4 w-4 text-page-muted" />
          </div>
          <p className="mt-2 tabular-nums text-xl font-black text-page-text">
            {loadingBalance ? '...' : formatMoney(currentBalance)}{' '}
            <span className="text-xs font-bold text-page-muted">د.ع</span>
          </p>
        </div>

        <div className="rounded-[20px] border border-page-success/25 bg-page-panel p-5 shadow-[0_8px_28px_-24px_rgba(15,23,42,0.25)] transition-shadow hover:shadow-[0_12px_32px_-24px_rgba(15,23,42,0.3)]">
          <span className="text-xs font-bold text-page-success">مبلغ القبض</span>
          <p className="mt-2 tabular-nums text-xl font-black text-page-success">
            {formatMoney(numericAmount)}{' '}
            <span className="text-xs font-bold text-page-muted">د.ع</span>
          </p>
        </div>

        <div className="rounded-[20px] border border-page-accent/25 bg-page-panel p-5 shadow-[0_8px_28px_-24px_rgba(15,23,42,0.25)] transition-shadow hover:shadow-[0_12px_32px_-24px_rgba(15,23,42,0.3)]">
          <span className="text-xs font-bold text-page-accent-text">المبلغ المتبقي بعد القبض</span>
          <p className="mt-2 tabular-nums text-xl font-black text-page-accent-text">
            {formatMoney(balanceAfterVoucher)}{' '}
            <span className="text-xs font-bold text-page-muted">د.ع</span>
          </p>
        </div>
      </div>

      {/* نموذج القبض فقط */}
      <form
        onSubmit={handleSubmit}
        className="space-y-4 rounded-[20px] border border-page-border/80 bg-page-panel p-5 shadow-[0_8px_28px_-24px_rgba(15,23,42,0.25)] transition-shadow hover:shadow-[0_12px_32px_-24px_rgba(15,23,42,0.3)] sm:p-6"
      >
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div>
            <label className="mb-1.5 block text-xs font-extrabold text-page-secondary">الزبون</label>
            <Select
              theme={selectTheme}
              styles={customerSelectStyles}
              isLoading={customersLoading}
              isRtl
              isSearchable
              isClearable
              placeholder="اختر الزبون..."
              noOptionsMessage={() => 'لا يوجد زبائن'}
              options={customerOptions}
              value={customerOptions.find((o) => o.value === String(selectedCustomerId)) || null}
              onChange={(opt) => setSelectedCustomerId(opt ? opt.value : '')}
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-extrabold text-page-secondary">
              رقم السند (تلقائي من 1 إذا تُرك فارغاً)
            </label>
            <input
              type="text"
              value={voucherNumber}
              onChange={(e) => setVoucherNumber(e.target.value)}
              placeholder="تلقائي (1, 2, 3...)"
              className="h-11 w-full rounded-xl border border-page-border bg-page-subtle px-3.5 tabular-nums text-sm font-bold text-page-text outline-none transition focus:border-page-accent focus:bg-page-panel focus:ring-4 focus:ring-page-accent-soft"
            />
          </div>

          <div>
            <label className="mb-1.5 flex items-center gap-1.5 text-xs font-extrabold text-page-secondary">
              <Calendar className="h-3.5 w-3.5 text-page-accent-text" />
              تاريخ السند
            </label>
            <DatePicker
              locale="ar"
              selected={parseISODate(voucherDate)}
              onChange={(date) => setVoucherDate(formatISODate(date) || getTodayISO())}
              dateFormat="yyyy/MM/dd"
              wrapperClassName="w-full"
              className="h-11 w-full rounded-xl border border-page-border bg-page-subtle px-3.5 text-sm font-bold text-page-text outline-none transition focus:border-page-accent focus:bg-page-panel focus:ring-4 focus:ring-page-accent-soft"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-extrabold text-page-secondary">
              مبلغ القبض (د.ع)
            </label>
            <input
              type="number"
              min="0"
              step="any"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0"
              className="h-12 w-full rounded-xl border border-page-border bg-page-subtle px-4 tabular-nums text-lg font-black text-page-text outline-none transition focus:border-page-accent focus:bg-page-panel focus:ring-4 focus:ring-page-accent-soft"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-extrabold text-page-secondary">طريقة القبض</label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setPaymentMethod('cash')}
                className={`flex h-12 items-center justify-center gap-2 rounded-xl border text-sm font-extrabold transition duration-200 cursor-pointer ${
                  paymentMethod === 'cash'
                    ? 'border-page-accent bg-page-accent-soft text-page-accent-text'
                    : 'border-page-border bg-page-panel text-page-secondary hover:bg-page-hover'
                }`}
              >
                <Banknote className="h-4 w-4" />
                نقدي
              </button>

              <button
                type="button"
                onClick={() => setPaymentMethod('network')}
                className={`flex h-12 items-center justify-center gap-2 rounded-xl border text-sm font-extrabold transition duration-200 cursor-pointer ${
                  paymentMethod === 'network'
                    ? 'border-page-accent bg-page-accent-soft text-page-accent-text'
                    : 'border-page-border bg-page-panel text-page-secondary hover:bg-page-hover'
                }`}
              >
                <CreditCard className="h-4 w-4" />
                شبكة / تحويل
              </button>
            </div>
          </div>
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-extrabold text-page-secondary">
            البيان / الملاحظات
          </label>
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="مثال: تسديد دفعة من الحساب المستحق..."
            className="h-11 w-full rounded-xl border border-page-border bg-page-subtle px-3.5 text-sm font-medium text-page-text outline-none transition focus:border-page-accent focus:bg-page-panel focus:ring-4 focus:ring-page-accent-soft"
          />
        </div>

        {feedback && (
          <div
            className={`flex items-start gap-2.5 rounded-xl border px-4 py-3.5 text-sm font-bold ${
              feedback.type === 'success'
                ? 'border-page-accent/40 bg-page-accent-soft text-page-accent-text'
                : 'border-page-danger/40 bg-page-danger-soft text-page-danger'
            }`}
          >
            {feedback.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-page-accent-text" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0 text-page-danger" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-page-border pt-4">
          <button
            type="button"
            disabled={submitting}
            onClick={handleReset}
            className="inline-flex h-11 items-center gap-2 rounded-xl border border-page-border bg-page-panel px-5 text-sm font-bold text-page-secondary transition hover:bg-page-hover disabled:opacity-40 cursor-pointer"
          >
            <RotateCcw className="h-4 w-4" />
            تفريغ الحقول
          </button>

          <button
            type="submit"
            disabled={submitting}
            className="inline-flex h-11 items-center gap-2 rounded-xl bg-page-accent px-7 text-sm font-extrabold text-page-on-accent shadow-sm transition duration-200 hover:-translate-y-0.5 hover:bg-page-accent-hover disabled:opacity-50 cursor-pointer"
          >
            {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
            {submitting ? 'جارٍ الحفظ...' : 'حفظ سند القبض'}
          </button>
        </div>
      </form>
    </ThemedPage>
  );
}
