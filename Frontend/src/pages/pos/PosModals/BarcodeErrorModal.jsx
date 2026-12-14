import React from 'react';
import { AlertCircle } from 'lucide-react';

export default function BarcodeErrorModal({ errorData, onClose }) {
  if (!errorData) return null;

  return (
    <div className="fixed inset-0 z-[220] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs animate-fade-in" dir="rtl">
      <div className="w-full max-w-sm rounded-3xl border border-rose-200 bg-white p-6 text-center shadow-2xl">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-100 text-rose-600 shadow-inner">
          <AlertCircle className="h-8 w-8" />
        </div>
        <h3 className="mt-4 text-base font-extrabold text-slate-900">تنبيه خطأ</h3>
        <p className="mt-2 text-xs font-bold leading-6 text-rose-600">{errorData.message}</p>
        <button
          type="button"
          onClick={onClose}
          className="mt-5 flex h-11 w-full items-center justify-center rounded-xl bg-rose-600 text-xs font-extrabold text-white shadow-lg shadow-rose-600/30 transition hover:bg-rose-700 cursor-pointer"
        >
          حسناً، فهمت
        </button>
      </div>
    </div>
  );
}