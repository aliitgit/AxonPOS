import React from 'react';
import { HelpCircle } from 'lucide-react';

export default function DuplicateItemModal({ modalData, onConfirm, onCancel }) {
  if (!modalData) return null;

  const { item, packaging } = modalData;

  return (
    <div
      className="fixed inset-0 z-[200] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs animate-fade-in"
      dir="rtl"
    >
      <div className="w-full max-w-sm rounded-3xl border border-teal-200 bg-white p-6 text-center shadow-2xl">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-teal-100 text-teal-700 shadow-inner">
          <HelpCircle className="h-8 w-8" />
        </div>
        <h3 className="mt-4 text-base font-extrabold text-slate-900">المادة مضافة مسبقاً</h3>
        <p className="mt-2 text-xs font-bold leading-6 text-slate-600">
          المادة <span className="text-teal-700 font-black">({item.name})</span> بتعبئة{' '}
          <span className="text-teal-700 font-black">({packaging.unit_name || 'قطعة'})</span> موجودة بالفعل في السلة. هل تريد زيادة العدد؟
        </p>

        <div className="mt-5 grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={onConfirm}
            className="flex h-11 items-center justify-center rounded-xl bg-teal-600 text-xs font-extrabold text-white shadow-lg shadow-teal-600/30 transition hover:bg-teal-700 cursor-pointer"
          >
            نعم، زيادة العدد
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="flex h-11 items-center justify-center rounded-xl border border-slate-200 bg-slate-100 text-xs font-extrabold text-slate-700 transition hover:bg-slate-200 cursor-pointer"
          >
            لا، إضافة في سطر جديد
          </button>
        </div>
      </div>
    </div>
  );
}