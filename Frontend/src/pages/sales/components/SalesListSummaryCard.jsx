import React from 'react';
import { Save, Printer, FileText, Loader2, CheckCircle2 } from 'lucide-react';

const modes = [
  ['cash', 'نقدي'],
  ['credit', 'آجل'],
  ['partial', 'جزئي'],
];
const fmt = (v) => Number(v || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });
const round2 = (v) => Math.round((Number(v || 0) + Number.EPSILON) * 100) / 100;
const btn =
  'inline-flex h-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40';

export default function SalesListSummaryCard({
  totals,
  paymentMode,
  onPaymentModeChange,
  partialPaidInput,
  onPartialPaidInputChange,
  saveAction,
  saved,
  disabled,
  onSave,
  onPrint,
  hasLines,
  selectedCustomerId,
  previousDebt = 0,
  customerBalanceInfo = null,
  loadingCustomerDebt = false,
  isEditing = false,
}) {
  const saving = Boolean(saveAction);
  const paid = Number(partialPaidInput);
  const partialIssue =
    paymentMode === 'partial' && !saved && hasLines
      ? partialPaidInput === ''
        ? 'أدخل المبلغ المدفوع للدفع الجزئي.'
        : !(paid > 0)
          ? 'المبلغ المدفوع يجب أن يكون أكبر من صفر.'
          : paid >= totals.netTotal
            ? 'المدفوع يجب أن يكون أقل من الصافي، وإلا اختر "نقدي".'
            : ''
      : '';

  const hasRegisteredCustomer = Boolean(selectedCustomerId);
  // رصيد الزبون السابق بإشارته: موجب = عليه دين، سالب = له رصيد (دون أثر هذه القائمة عند تعديلها)
  const prevDebtSafe = hasRegisteredCustomer ? round2(Number(previousDebt) || 0) : 0;
  const currentRemaining = round2(Math.max(0, Number(totals.outstandingAmount) || 0));
  const totalDebtAfterList = round2(prevDebtSafe + currentRemaining);
  const balanceReady = hasRegisteredCustomer && !loadingCustomerDebt && customerBalanceInfo?.has_account &&
    String(customerBalanceInfo.customer_id) === String(selectedCustomerId) &&
    Number.isFinite(customerBalanceInfo.current_balance);
  const showCombinedDebt =
    balanceReady &&
    (paymentMode === 'credit' || paymentMode === 'partial' || prevDebtSafe !== 0);
  const noAccount =
    hasRegisteredCustomer && !loadingCustomerDebt && customerBalanceInfo?.has_account === false;

  return (
    <section className="shrink-0 rounded-xl border border-slate-200 bg-white px-3 py-2">
      <div className="flex flex-wrap items-end justify-between gap-x-3 gap-y-1.5">
        <div className="min-w-0">
          <div className="mb-1 text-[11px] font-semibold text-slate-500">طريقة الدفع</div>
          <div
            role="group"
            aria-label="طريقة الدفع"
            className="flex rounded-lg border border-slate-200 bg-slate-50 p-0.5"
          >
            {modes.map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={id === paymentMode}
                disabled={disabled}
                onClick={() => onPaymentModeChange(id)}
                className={`h-8 rounded-md px-3 text-xs font-bold ${
                  id === paymentMode
                    ? 'bg-teal-700 text-white'
                    : 'text-slate-600 hover:bg-white'
                } disabled:cursor-default`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex min-w-[100px] flex-col">
          <span className="text-[11px] text-slate-500">المدفوع · د.ع</span>
          {paymentMode === 'partial' && !saved ? (
            <input
              autoFocus
              aria-label="المبلغ المدفوع"
              type="number"
              min="0"
              step="any"
              value={partialPaidInput}
              disabled={disabled}
              onFocus={(e) => e.target.select()}
              onChange={(e) => onPartialPaidInputChange(e.target.value)}
              className="mt-1 h-9 w-28 rounded-lg border border-teal-300 bg-teal-50/40 px-2 text-left text-sm font-bold tabular-nums outline-none focus:border-teal-700"
              placeholder="0"
            />
          ) : (
            <span className="mt-1 flex h-9 items-center text-base font-bold tabular-nums text-slate-900">
              {fmt(totals.amountReceived)}
            </span>
          )}
        </div>

        <div>
          <div className="text-[11px] text-slate-500">متبقي القائمة · د.ع</div>
          <div
            className={`mt-1 flex h-9 items-center text-base font-bold tabular-nums ${
              currentRemaining > 0 ? 'text-amber-700' : 'text-slate-900'
            }`}
          >
            {fmt(currentRemaining)}
          </div>
        </div>

        {hasRegisteredCustomer && (
          <div className="border-r border-slate-200 pr-3">
            <div className="text-[11px] text-slate-500">
              {noAccount
                ? 'رصيد سابق (بدون حساب)'
                : prevDebtSafe < 0
                  ? 'رصيد للزبون (له) · د.ع'
                  : isEditing
                    ? 'دين سابق (دون هذه القائمة) · د.ع'
                    : 'دين سابق · د.ع'}
            </div>
            <div className="mt-1 flex h-9 items-center text-sm font-bold tabular-nums text-slate-700">
              {loadingCustomerDebt ? (
                <Loader2 className="h-4 w-4 animate-spin text-teal-700" />
              ) : (
                balanceReady ? fmt(Math.abs(prevDebtSafe)) : '—'
              )}
            </div>
          </div>
        )}

        {showCombinedDebt && (
          <div className="border-r border-slate-200 pr-3">
            <div className="text-[11px] font-semibold text-amber-800">
              {totalDebtAfterList < 0 ? 'رصيد الزبون (له) بعد القائمة · د.ع' : 'إجمالي الدين بعد القائمة · د.ع'}
            </div>
            <div className="mt-1 flex h-9 items-center text-base font-black tabular-nums text-amber-700">
              {fmt(Math.abs(totalDebtAfterList))}
            </div>
          </div>
        )}

        <div className="border-r border-slate-200 pr-3">
          <div className="text-[11px] text-slate-500">البنود / مجموع الكميات</div>
          <div className="mt-1 flex h-9 items-center text-sm font-bold tabular-nums text-slate-800">
            {totals.itemsCount} / {fmt(totals.totalUnits)}
          </div>
        </div>

        <div className="border-r border-slate-200 pr-3">
          <div className="text-[11px] font-semibold text-slate-500">الإجمالي الصافي</div>
          <div className="mt-1 flex h-9 items-center gap-1 text-2xl font-black tabular-nums text-teal-800">
            {fmt(totals.netTotal)} <span className="text-[11px] font-bold">د.ع</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            className={btn}
            disabled={disabled || !hasLines || saving}
            onClick={() => onPrint('full')}
            title="معاينة وطباعة القائمة الحالية دون حفظ"
          >
            <FileText className="h-4 w-4" />
            طباعة فقط
          </button>
          <button
            type="button"
            className={btn + ' border-teal-300 bg-teal-50 text-teal-800 hover:bg-teal-100'}
            disabled={disabled || !hasLines || saving}
            onClick={() => onSave(true)}
            title="حفظ القائمة أولاً ثم طباعتها"
          >
            {saveAction === 'print' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Printer className="h-4 w-4" />}
            {saveAction === 'print' ? 'جارٍ الحفظ…' : isEditing ? 'حفظ وطباعة' : 'بيع وطباعة'}
          </button>
          <button
            type="button"
            onClick={() => onSave(false)}
            disabled={disabled || !hasLines}
            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-4 text-xs font-bold text-white hover:bg-teal-800 disabled:opacity-50"
          >
            {saveAction === 'sale' ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : saved ? (
              <CheckCircle2 className="h-4 w-4" />
            ) : (
              <Save className="h-4 w-4" />
            )}
            {saved ? 'تم الحفظ' : saveAction === 'sale' ? 'جارٍ الحفظ' : isEditing ? 'حفظ التعديلات' : 'بيع فقط'}
          </button>
        </div>
      </div>

      {partialIssue && (
        <p role="alert" className="mt-1.5 text-[11px] font-semibold text-rose-700">
          {partialIssue}
        </p>
      )}
      {paymentMode !== 'cash' && !selectedCustomerId && !saved && (
        <p className="mt-1.5 text-[11px] font-semibold text-amber-700">
          الدفع بمبلغ متبقٍ يتطلب زبوناً دائمياً مسجلاً.
        </p>
      )}
    </section>
  );
}