import React from 'react';
import { Check, AlertCircle, X } from 'lucide-react';

export default function ToastNotification({ toast, onClose }) {
  if (!toast) return null;

  const isError = toast.type === 'error';

  return (
    <div
      className={`fixed top-5 left-1/2 -translate-x-1/2 z-[200] flex max-w-[calc(100%-2.5rem)] items-center gap-3 rounded-2xl border px-5 py-3.5 text-xs font-bold shadow-2xl transition-all duration-300 animate-bounce-in ${
        isError
          ? 'border-rose-200 bg-rose-50 text-rose-700'
          : toast.type === 'info'
          ? 'border-blue-200 bg-blue-50 text-blue-700'
          : 'border-teal-200 bg-teal-50 text-teal-700'
      }`}
      dir="rtl"
    >
      {isError ? (
        <AlertCircle className="h-4 w-4 text-rose-500 shrink-0" />
      ) : (
        <Check className="h-4 w-4 text-teal-600 shrink-0" />
      )}
      <span>{toast.message}</span>
      <button
        type="button"
        onClick={onClose}
        className="mr-2 rounded p-1 opacity-60 hover:bg-black/5 hover:opacity-100 cursor-pointer"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}