import React, { useState, useMemo, useEffect } from 'react';
import { X, Banknote, CreditCard, AlertCircle, Loader2, Check, UserCheck, ArrowLeftRight } from 'lucide-react';

export default function PaymentModal({
  submittingSale,
  setPaymentOpen,
  totalAmount,
  paymentMethod,
  setPaymentMethod,
  amountReceived,
  setAmountReceived,
  paymentError,
  completeSale,
  onConfirmConvertAndSave,
  formatMoney,
  customerName = 'زبون نقدي',
  isCashCustomer = true,
  isPermanentCustomer = false,
  previousBalance = 0,
  isEditingSale = false,
  isCustomerChangedInEdit = false,
  previousCustomerName = '',
}) {
  const [validationMessage, setValidationMessage] = useState('');
  const [pendingConvertPrompt, setPendingConvertPrompt] = useState(false);

  const netInvoice = Math.max(0, Number(totalAmount || 0));
  const prevBal = isPermanentCustomer ? Number(previousBalance || 0) : 0;
  const parsedReceived = amountReceived === '' ? NaN : Number(amountReceived);
  const safeReceived = Number.isFinite(parsedReceived) && parsedReceived >= 0 ? parsedReceived : 0;

  const invoiceRemaining = Math.max(0, netInvoice - safeReceived);
  const needsConvertPrompt = !isCashCustomer && !isPermanentCustomer && invoiceRemaining > 0.0001;

  // إذا أصبح المتبقي صفراً أو تغير الزبون إلى دائمي، نخفي مربع التأكيد تلقائياً
  useEffect(() => {
    if (!needsConvertPrompt) {
      setPendingConvertPrompt(false);
    }
  }, [needsConvertPrompt]);

  const extraPaymentTowardDebt = isPermanentCustomer ? Math.max(0, safeReceived - netInvoice) : 0;
  const cashChangeForNonPermanent = !isPermanentCustomer ? Math.max(0, safeReceived - netInvoice) : 0;
  const newCustomerBalance = isPermanentCustomer ? prevBal + netInvoice - safeReceived : 0;
  const totalDueWithPrevious = Math.max(0, prevBal + netInvoice);

  const statusBadge = useMemo(() => {
    if (!isPermanentCustomer) {
      return invoiceRemaining > 0.0001
        ? { label: 'يتطلب تحويل إلى دائمي', cls: 'bg-amber-100 text-amber-800 border-amber-300' }
        : { label: 'مدفوعة بالكامل', cls: 'bg-emerald-100 text-emerald-800 border-emerald-200' };
    }
    if (safeReceived > netInvoice + 0.0001) {
      return { label: 'دفع الفاتورة + تسديد من الرصيد', cls: 'bg-sky-100 text-sky-800 border-sky-200' };
    }
    if (invoiceRemaining > 0.0001) {
      return { label: 'دفع جزئي / آجل على الحساب', cls: 'bg-amber-100 text-amber-800 border-amber-200' };
    }
    return { label: 'مسددة بالكامل (بدون تغيير بالرصيد)', cls: 'bg-emerald-100 text-emerald-800 border-emerald-200' };
  }, [isPermanentCustomer, invoiceRemaining, safeReceived, netInvoice]);

  const handleConfirmPayment = () => {
    if (amountReceived === '' || !Number.isFinite(parsedReceived) || parsedReceived < 0) {
      setValidationMessage('يرجى إدخال مبلغ واصل صحيح غير سالب.');
      return;
    }

    if (isCashCustomer && parsedReceived < netInvoice - 0.0001) {
      setValidationMessage('الزبون النقدي لا يقبل الدفع الجزئي أو الآجل. اختر زبوناً أو استلم كامل المبلغ.');
      return;
    }

    if (needsConvertPrompt) {
      setValidationMessage('');
      setPendingConvertPrompt(true);
      return;
    }

    setValidationMessage('');
    setPendingConvertPrompt(false);
    completeSale();
  };

  const handleAcceptConvert = () => {
    setPendingConvertPrompt(false);
    if (typeof onConfirmConvertAndSave === 'function') {
      onConfirmConvertAndSave();
    } else {
      completeSale();
    }
  };

  const handleDeclineConvert = () => {
    setPendingConvertPrompt(false);
    setAmountReceived(String(netInvoice));
    setValidationMessage('تم ضبط المبلغ الواصل على كامل قيمة الفاتورة دون تحويل الزبون إلى حساب دائمي.');
  };

  return (
    <div
      className="fixed inset-0 z-[170] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
      onClick={() => !submittingSale && setPaymentOpen(false)}
    >
      <section
        className="w-full max-w-xl overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl"
        dir="rtl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between bg-slate-950 px-5 py-4 text-white">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-extrabold">{isEditingSale ? 'تسوية وتعديل الدفع' : 'تسوية الدفع والحساب'}</h2>
              <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold ${
                isCashCustomer
                  ? 'bg-slate-800 text-slate-300'
                  : isPermanentCustomer
                    ? 'bg-teal-500/20 text-teal-300 border border-teal-500/40'
                    : 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
              }`}>
                {customerName} • {isCashCustomer ? 'نقدي' : isPermanentCustomer ? 'حساب دائمي' : 'زبون عادي'}
              </span>
            </div>
            <p className="mt-1 text-[11px] text-slate-400">مراجعة الأثر المالي على دفتر الحساب وإتمام الفاتورة</p>
          </div>
          <button
            type="button"
            disabled={submittingSale}
            onClick={() => setPaymentOpen(false)}
            className="rounded-xl p-2 text-slate-300 transition hover:bg-white/10 hover:text-white disabled:opacity-40 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-4 p-5 sm:p-6">
          {isEditingSale && isCustomerChangedInEdit && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs font-bold text-amber-900">
              <ArrowLeftRight className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              <span>
                سيتم إسقاط الدين/الأثر المالي السابق عن <strong>«{previousCustomerName}»</strong> وترحيل هذه الفاتورة إلى <strong>«{customerName}»</strong>.
              </span>
            </div>
          )}

          <div className="grid grid-cols-3 gap-2.5">
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3 text-center">
              <p className="text-[11px] font-bold text-slate-500">الرصيد السابق</p>
              <p className={`mt-1 font-mono text-base font-black ${
                prevBal > 0 ? 'text-rose-700' : prevBal < 0 ? 'text-emerald-700' : 'text-slate-700'
              }`}>
                {formatMoney(prevBal)} <small className="text-[10px]">د.ع</small>
              </p>
            </div>

            <div className="rounded-2xl border border-teal-200 bg-teal-50 p-3 text-center">
              <p className="text-[11px] font-bold text-teal-700">صافي القائمة</p>
              <p className="mt-1 font-mono text-lg font-black text-teal-800">
                {formatMoney(netInvoice)} <small className="text-[10px]">د.ع</small>
              </p>
            </div>

            <div className={`rounded-2xl border p-3 text-center ${
              isPermanentCustomer
                ? newCustomerBalance > 0
                  ? 'border-rose-200 bg-rose-50'
                  : newCustomerBalance < 0
                    ? 'border-emerald-200 bg-emerald-50'
                    : 'border-slate-200 bg-slate-50'
                : 'border-blue-200 bg-blue-50'
            }`}>
              <p className="text-[11px] font-bold text-slate-600">
                {isPermanentCustomer ? 'الرصيد الجديد بعد الحفظ' : 'الباقي للزبون (المرجيع)'}
              </p>
              <p className={`mt-1 font-mono text-base font-black ${
                isPermanentCustomer
                  ? newCustomerBalance > 0
                    ? 'text-rose-700'
                    : newCustomerBalance < 0
                      ? 'text-emerald-700'
                      : 'text-slate-800'
                  : 'text-blue-700'
              }`}>
                {formatMoney(isPermanentCustomer ? newCustomerBalance : cashChangeForNonPermanent)}{' '}
                <small className="text-[10px]">د.ع</small>
              </p>
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-extrabold text-slate-700">طريقة الدفع</label>
            <div className="grid grid-cols-3 gap-2">
              {[
                { id: 'cash', label: 'نقدي', icon: Banknote },
                { id: 'network', label: 'شبكة', icon: CreditCard },
                { id: 'visa', label: 'فيزا', icon: CreditCard },
              ].map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setPaymentMethod(id)}
                  className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-extrabold transition cursor-pointer ${
                    paymentMethod === id
                      ? 'border-teal-500 bg-teal-50 text-teal-800 ring-2 ring-teal-500/10'
                      : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label className="text-xs font-extrabold text-slate-700">المبلغ الواصل الفعلي من الزبون (د.ع)</label>
              <span className={`rounded-lg border px-2 py-0.5 text-[10px] font-extrabold ${statusBadge.cls}`}>
                {statusBadge.label}
              </span>
            </div>

            <input
              type="number"
              min={0}
              step="any"
              value={amountReceived}
              onChange={(event) => {
                const val = event.target.value;
                if (val !== '' && Number(val) < 0) return;
                setAmountReceived(val);
                setValidationMessage('');
                setPendingConvertPrompt(false);
              }}
              className="h-12 w-full rounded-xl border border-slate-300 bg-white px-4 font-mono text-xl font-black text-slate-900 outline-none focus:border-teal-500 focus:ring-4 focus:ring-teal-500/10"
            />

            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  setAmountReceived(String(netInvoice));
                  setValidationMessage('');
                  setPendingConvertPrompt(false);
                }}
                className="rounded-lg border border-slate-200 bg-slate-100 px-3 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-200 cursor-pointer"
              >
                قيمة الفاتورة ({formatMoney(netInvoice)})
              </button>

              {isPermanentCustomer && prevBal > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setAmountReceived(String(totalDueWithPrevious));
                    setValidationMessage('');
                    setPendingConvertPrompt(false);
                  }}
                  className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-1.5 text-[11px] font-extrabold text-sky-800 hover:bg-sky-100 cursor-pointer"
                >
                  الفاتورة + الدين السابق ({formatMoney(totalDueWithPrevious)})
                </button>
              )}

              <button
                type="button"
                disabled={isCashCustomer}
                title={isCashCustomer ? 'غير متاح للزبون النقدي' : 'تسجيل كامل الفاتورة كآجل'}
                onClick={() => {
                  setAmountReceived('0');
                  setValidationMessage('');
                  if (!isPermanentCustomer && netInvoice > 0.0001) {
                    setPendingConvertPrompt(true);
                  }
                }}
                className="rounded-lg border border-slate-200 bg-slate-100 px-3 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-200 cursor-pointer disabled:cursor-not-allowed disabled:opacity-40"
              >
                آجل بالكامل (0)
              </button>
            </div>
          </div>

          {isPermanentCustomer ? (
            <div className="grid grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
              <div className="flex items-center justify-between border-l border-slate-200 pl-2">
                <span className="text-slate-500">المتبقي من الفاتورة:</span>
                <strong className="font-mono font-extrabold text-amber-700">{formatMoney(invoiceRemaining)} د.ع</strong>
              </div>
              <div className="flex items-center justify-between pr-1">
                <span className="text-slate-500">المسدد من الدين السابق:</span>
                <strong className="font-mono font-extrabold text-sky-700">{formatMoney(extraPaymentTowardDebt)} د.ع</strong>
              </div>
            </div>
          ) : (
            !isCashCustomer && invoiceRemaining > 0.0001 && !pendingConvertPrompt && (
              <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[11px] font-bold text-amber-800">
                <UserCheck className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                <span>
                  الزبون <strong>«{customerName}»</strong> غير دائمي حالياً. عند الضغط على «تأكيد وإتمام الفاتورة» سيظهر لك خيار تحويله إلى حساب دائمي لتسجيل المتبقي ({formatMoney(invoiceRemaining)} د.ع) كدين عليه.
                </span>
              </div>
            )
          )}

          {/* صندوق التأكيد الثابت لتحويل الزبون إلى حساب دائمي وتسجيل الدين */}
          {pendingConvertPrompt && (
            <div className="rounded-2xl border-2 border-amber-400 bg-amber-50 p-4 text-xs text-amber-950 shadow-sm">
              <div className="flex items-start gap-2.5">
                <UserCheck className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
                <div className="space-y-1">
                  <p className="font-black text-amber-900">
                    تحويل الزبون «{customerName}» إلى حساب دائمي؟
                  </p>
                  <p className="leading-5 text-amber-800">
                    يوجد مبلغ متبقٍ (آجل) قدره <strong className="font-mono">{formatMoney(invoiceRemaining)} د.ع</strong>. هل تريد تحويله إلى حساب دائمي وفتح دفتر حساب له وتسجيل الدين عليه الآن؟
                  </p>
                </div>
              </div>

              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={submittingSale}
                  onClick={handleAcceptConvert}
                  className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl bg-teal-600 px-3 text-xs font-extrabold text-white transition hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
                >
                  <Check className="h-4 w-4" />
                  نعم، حوّل إلى دائمي وسجّل الدين
                </button>
                <button
                  type="button"
                  disabled={submittingSale}
                  onClick={handleDeclineConvert}
                  className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-amber-300 bg-white px-3 text-xs font-extrabold text-amber-900 transition hover:bg-amber-100 disabled:opacity-50 cursor-pointer"
                >
                  لا، إبقاءه عادياً (دفع كامل)
                </button>
              </div>
            </div>
          )}

          {(paymentError || validationMessage) && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs font-bold leading-5 text-rose-700">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              {validationMessage || paymentError}
            </div>
          )}

          {!pendingConvertPrompt && (
            <button
              type="button"
              onClick={handleConfirmPayment}
              disabled={submittingSale}
              className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-teal-600 text-sm font-extrabold text-white shadow-lg shadow-teal-700/15 transition hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
            >
              {submittingSale ? <Loader2 className="h-5 w-5 animate-spin" /> : <Check className="h-5 w-5" />}
              {submittingSale ? 'جارٍ اعتماد العملية...' : 'تأكيد وإتمام الفاتورة'}
            </button>
          )}
        </div>
      </section>
    </div>
  );
}