import {BarcodeTab} from '../../items/printing/barcodeTab';
import React, { useState, useEffect } from 'react';
import { X, Trash2, Delete, Check } from 'lucide-react';

export default function NumbersModal({
  isOpen,
  onClose,
  title,
  subtitle,
  initialValue = '',
  mode = 'quantity', // 'quantity' | 'price'
  onConfirm,
}) {
  const active = React.useContext(BarcodeTab);
  const [draft, setDraft] = useState('');
  // لتفريغ الرقم القديم تلقائياً عند أول ضغطة رقم (مثل الآلة الحاسبة)
  const [isPristine, setIsPristine] = useState(true);

  useEffect(() => {
    if (isOpen) {
      setDraft(initialValue !== null && initialValue !== undefined ? String(initialValue) : '');
      setIsPristine(true);
    }
  }, [isOpen, initialValue]);

  const appendKey = (key) => {
    setDraft((prev) => {
      const base = isPristine ? '' : prev;
      setIsPristine(false);

      if (key === '.') {
        if (base.includes('.')) return base;
        return base === '' ? '0.' : `${base}.`;
      }
      if (key === '00' || key === '000') {
        if (base === '' || base === '0') return '0';
        return `${base}${key}`;
      }
      if (base === '0' && key !== '.') {
        return key;
      }
      return `${base}${key}`;
    });
  };

  const applyShortcut = (val) => {
    setIsPristine(false);
    setDraft(String(val));
  };

  const addAmountShortcut = (amount) => {
    setIsPristine(false);
    setDraft((prev) => {
      const current = Number(prev) || 0;
      return String(current + amount);
    });
  };

  const handleBackspace = () => {
    setIsPristine(false);
    setDraft((prev) => prev.slice(0, -1));
  };

  const handleClear = () => {
    setIsPristine(false);
    setDraft('');
  };

  const handleCommit = () => {
    const parsed = Number(draft);
    if (mode === 'quantity') {
      if (!Number.isFinite(parsed) || parsed <= 0) return;
      onConfirm(parsed);
    } else {
      // في حالة السعر يُسمح بالصفر (0) إذا كان مجانياً
      if (!Number.isFinite(parsed) || parsed < 0 || draft.trim() === '') return;
      onConfirm(parsed);
    }
    onClose();
  };

  // دعم الكيبورد الفيزيائي أثناء فتح المودل
  useEffect(() => {
    if (!isOpen || !active) return;

    const handleKeyDown = (e) => {
      if (e.key >= '0' && e.key <= '9') {
        e.preventDefault();
        appendKey(e.key);
      } else if (e.key === '.') {
        e.preventDefault();
        appendKey('.');
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        handleBackspace();
      } else if (e.key === 'Delete') {
        e.preventDefault();
        handleClear();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        handleCommit();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  });

  if (!isOpen) return null;

  const isPrice = mode === 'price';
  const isValid = isPrice
    ? draft.trim() !== '' && Number.isFinite(Number(draft)) && Number(draft) >= 0
    : Number.isFinite(Number(draft)) && Number(draft) > 0;

  return (
    <div
      className="fixed inset-0 z-[210] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[2px]"
      dir="rtl"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-[350px] overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl"
        onMouseDown={(e) => e.stopPropagation()}
      >
        {/* الهيدر */}
        <div className="flex items-start justify-between border-b border-slate-100 bg-slate-50 px-4 py-3.5">
          <div className="min-w-0">
            <h3 className="text-sm font-extrabold text-slate-900">
              {title || (isPrice ? 'تعديل السعر المفرد' : 'إدخال الكمية')}
            </h3>
            {subtitle && (
              <p className="mt-0.5 truncate text-xs font-bold text-slate-500">
                {subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-xl text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
            aria-label="إغلاق"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-4">
          {/* شاشة العرض */}
          <div
            className={`mb-3 rounded-2xl border px-4 py-3 text-center ${
              isPrice
                ? 'border-blue-200 bg-blue-50/70'
                : 'border-teal-200 bg-teal-50/70'
            }`}
          >
            <span
              className={`mb-1 block text-[10px] font-extrabold ${
                isPrice ? 'text-blue-700' : 'text-teal-700'
              }`}
            >
              {isPrice ? 'السعر الجديد (د.ع)' : 'الكمية المطلوبة'}
            </span>
            <div
              dir="ltr"
              className="min-h-9 break-all font-mono text-3xl font-black text-slate-900"
            >
              {draft || '0'}
            </div>
          </div>

          {/* الاختصارات السريعة حسب النوع (كمية أو سعر) */}
          {isPrice ? (
            <div className="mb-3 grid grid-cols-4 gap-1.5">
              {[250, 500, 1000, 5000].map((step) => (
                <button
                  key={step}
                  type="button"
                  onClick={() => addAmountShortcut(step)}
                  className="h-9 cursor-pointer rounded-xl border border-blue-100 bg-blue-50 text-xs font-extrabold text-blue-700 transition hover:border-blue-300 hover:bg-blue-100"
                >
                  +{step.toLocaleString('en-US')}
                </button>
              ))}
            </div>
          ) : (
            <div className="mb-3 grid grid-cols-4 gap-1.5">
              {['0.25', '0.5', '0.75', '1.5'].map((shortcut) => (
                <button
                  key={shortcut}
                  type="button"
                  onClick={() => applyShortcut(shortcut)}
                  className="h-9 cursor-pointer rounded-xl border border-teal-100 bg-teal-50 text-xs font-extrabold text-teal-700 transition hover:border-teal-300 hover:bg-teal-100"
                >
                  {shortcut}
                </button>
              ))}
            </div>
          )}

          {/* لوحة الأرقام */}
          <div dir="ltr" className="grid grid-cols-3 gap-2">
            {['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', isPrice ? '000' : '00'].map(
              (key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => appendKey(key)}
                  className="h-12 cursor-pointer rounded-xl border border-slate-200 bg-white font-mono text-lg font-extrabold text-slate-800 shadow-sm transition hover:border-teal-400 hover:bg-slate-50 active:scale-[0.97]"
                >
                  {key}
                </button>
              )
            )}
          </div>

          {/* أزرار المسح والإلغاء */}
          <div className="mt-2.5 grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={handleClear}
              className="inline-flex h-10 cursor-pointer items-center justify-center gap-1 rounded-xl border border-rose-200 bg-rose-50 text-xs font-extrabold text-rose-600 transition hover:bg-rose-100"
            >
              <Trash2 className="h-3.5 w-3.5" />
              تصفير
            </button>

            <button
              type="button"
              onClick={handleBackspace}
              className="inline-flex h-10 cursor-pointer items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-700 transition hover:bg-slate-100"
              aria-label="حذف آخر رقم"
              title="حذف آخر رقم"
            >
              <Delete className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={onClose}
              className="h-10 cursor-pointer rounded-xl border border-slate-200 bg-white text-xs font-extrabold text-slate-600 transition hover:bg-slate-50"
            >
              إلغاء
            </button>
          </div>

          {/* زر الاعتماد */}
          <button
            type="button"
            disabled={!isValid}
            onClick={handleCommit}
            className={`mt-3 inline-flex h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-xl text-sm font-extrabold text-white shadow-lg transition active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-40 ${
              isPrice
                ? 'bg-blue-600 shadow-blue-700/20 hover:bg-blue-700'
                : 'bg-teal-600 shadow-teal-700/20 hover:bg-teal-700'
            }`}
          >
            <Check className="h-4 w-4" />
            {isPrice ? 'اعتماد السعر (Enter)' : 'اعتماد الكمية (Enter)'}
          </button>
        </div>
      </div>
    </div>
  );
}