import React, { useEffect, useRef } from 'react';
import { CopyPlus, PlusCircle, X } from 'lucide-react';

const fmt = (v) =>
  v == null || v === '' || !Number.isFinite(Number(v))
    ? '—'
    : Number(v).toLocaleString('en-US', { maximumFractionDigits: 2 });

export default function DuplicateItemModal({ prompt, onIncrement, onRepeat, onCancel }) {
  const incrementBtnRef = useRef(null);

  useEffect(() => {
    if (!prompt) return;
    const raf = requestAnimationFrame(() => incrementBtnRef.current?.focus());
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [prompt, onCancel]);

  if (!prompt) return null;

  const { item, pkg, existingCount = 1, currentQty } = prompt;
  const unitName = pkg?.unit_name || 'وحدة';

  return (
    <div
      dir="rtl"
      className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/50 p-3 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="duplicate-item-title"
        className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
      >
        <header className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-50 text-amber-700">
              <CopyPlus className="h-4 w-4" />
            </span>
            <h2 id="duplicate-item-title" className="text-sm font-bold text-slate-900">
              المادة مضافة مسبقاً في القائمة
            </h2>
          </div>
          <button
            type="button"
            aria-label="إغلاق"
            onClick={onCancel}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="space-y-3 px-4 py-3.5 text-xs">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
            <div className="font-bold text-slate-900">{item?.name}</div>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600">
              <span>
                التعبئة: <strong className="text-slate-800">{unitName}</strong>
              </span>
              <span>
                الكمية الحالية: <strong className="tabular-nums text-teal-800">{fmt(currentQty)}</strong>
              </span>
              {existingCount > 1 && (
                <span>
                  عدد الأسطر: <strong className="tabular-nums text-slate-800">{existingCount}</strong>
                </span>
              )}
            </div>
          </div>
          <p className="text-[11px] text-slate-500">
            هذه المادة بنفس التعبئة موجودة في القائمة. اختر زيادة العدد على السطر الحالي أو تكرارها كسطر جديد.
          </p>
        </div>

        <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-4 py-2.5">
          <button
            type="button"
            onClick={onCancel}
            className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 hover:bg-slate-100"
          >
            إلغاء
          </button>
          <button
            type="button"
            onClick={onRepeat}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50 px-3 text-xs font-bold text-teal-800 hover:bg-teal-100"
          >
            <CopyPlus className="h-4 w-4" />
            <span>تكرار المادة</span>
          </button>
          <button
            ref={incrementBtnRef}
            type="button"
            onClick={onIncrement}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 text-xs font-bold text-white hover:bg-teal-800"
          >
            <PlusCircle className="h-4 w-4" />
            <span>زيادة العدد (+1)</span>
          </button>
        </footer>
      </section>
    </div>
  );
}