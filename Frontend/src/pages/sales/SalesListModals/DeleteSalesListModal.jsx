import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Loader2, Trash2, X } from 'lucide-react';

const fmt = (v) => Number(v || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });

/**
 * تأكيد حذف قائمة بيع محفوظة.
 * يوضح الأثر (إرجاع المواد للمخزن + إسقاط الدين) ويشترط كتابة رقم القائمة لمنع الحذف بالخطأ.
 */
export default function DeleteSalesListModal({ target, deleting, error, onConfirm, onCancel }) {
  const [typed, setTyped] = useState('');
  const inputRef = useRef(null);

  useEffect(() => {
    if (!target) return undefined;
    setTyped('');
    const raf = requestAnimationFrame(() => inputRef.current?.focus());
    const onKey = (e) => {
      if (e.key === 'Escape' && !deleting) onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onKey);
    };
  }, [target, deleting, onCancel]);

  if (!target) return null;

  const number = String(target.invoice_number ?? '').trim();
  const outstanding = Number(target.outstanding_amount) || 0;
  const hasDebt = target.has_customer && outstanding > 0.0001;
  const canConfirm = !deleting && typed.trim() === number;

  return (
    <div
      dir="rtl"
      className="fixed inset-0 z-[150] flex items-center justify-center bg-slate-950/55 p-3 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !deleting) onCancel();
      }}
    >
      <form
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="delete-list-title"
        onSubmit={(e) => {
          e.preventDefault();
          if (canConfirm) onConfirm();
        }}
        className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
      >
        <header className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-rose-50 text-rose-600">
              <AlertTriangle className="h-4 w-4" />
            </span>
            <h2 id="delete-list-title" className="text-sm font-bold text-slate-900">
              حذف قائمة البيع #{number}
            </h2>
          </div>
          <button
            type="button"
            aria-label="إغلاق"
            disabled={deleting}
            onClick={onCancel}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="space-y-3 px-4 py-3.5 text-xs">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-[11px] text-slate-600">
            <div className="font-bold text-slate-900">{target.customer_name || 'زبون نقدي'}</div>
            <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
              {target.invoice_date && <span>التاريخ: {String(target.invoice_date).slice(0, 10)}</span>}
              <span>
                الإجمالي: <strong className="tabular-nums">{fmt(target.total_amount)}</strong>
              </span>
              <span>
                المتبقي: <strong className="tabular-nums">{fmt(outstanding)}</strong>
              </span>
            </div>
          </div>

          <ul className="list-disc space-y-1 pr-4 text-[11px] text-slate-700">
            <li>تُعلَّم القائمة كمحذوفة ولا تظهر في السجل (الحذف ناعم ولا يمكن التراجع عنه من الواجهة).</li>
            <li>تُرجَع جميع موادها إلى المخازن التي خُصمت منها مع تسجيل حركة تسوية مخزنية.</li>
            {hasDebt ? (
              <li className="font-bold text-amber-800">
                يُسقَط من حساب الزبون الدين الناتج عن هذه القائمة ({fmt(outstanding)} د.ع) بقيد مستقل في كشف الحساب.
              </li>
            ) : (
              <li>لا يوجد دين على حساب زبون ناتج عن هذه القائمة ليُسقَط.</li>
            )}
          </ul>

          <label className="block">
            <span className="mb-1 block text-[11px] font-semibold text-slate-600">
              للتأكيد اكتب رقم القائمة <span dir="ltr" className="font-mono font-bold text-rose-700">{number}</span>
            </span>
            <input
              ref={inputRef}
              dir="ltr"
              value={typed}
              disabled={deleting}
              onChange={(e) => setTyped(e.target.value)}
              autoComplete="off"
              className="h-9 w-full rounded-lg border border-slate-200 bg-[#F8FAFC] px-2.5 text-center font-mono text-xs font-bold outline-none focus:border-rose-500 focus:ring-2 focus:ring-rose-500/10"
            />
          </label>

          {error && (
            <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] font-semibold text-rose-700">
              {error}
            </p>
          )}
        </div>

        <footer className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-4 py-2.5">
          <button
            type="button"
            disabled={deleting}
            onClick={onCancel}
            className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
          >
            إلغاء
          </button>
          <button
            type="submit"
            disabled={!canConfirm}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-rose-600 px-4 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-40"
          >
            {deleting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
            {deleting ? 'جارٍ الحذف' : 'حذف نهائي'}
          </button>
        </footer>
      </form>
    </div>
  );
}