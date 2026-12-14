import React, { useEffect } from 'react';
import { X, Eye, EyeOff } from 'lucide-react';

const choice = (active) =>
  `rounded-xl border px-3 py-2.5 text-xs font-bold transition cursor-pointer ${
    active
      ? 'border-teal-500 bg-teal-50 text-teal-800'
      : 'border-slate-200 text-slate-600 hover:bg-slate-50'
  }`;

function Toggle({ title, hint, on, onClick }) {
  return (
    <div className="flex items-center justify-between rounded-2xl border border-slate-200 bg-slate-50 p-3">
      <div>
        <p className="text-xs font-bold text-slate-800">{title}</p>
        <p className="text-[10px] text-slate-500">{hint}</p>
      </div>
      <button
        type="button"
        aria-pressed={on}
        onClick={onClick}
        className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 transition hover:border-teal-400 hover:bg-teal-50 hover:text-teal-700 cursor-pointer"
      >
        {on ? <EyeOff className="h-4 w-4 text-rose-500" /> : <Eye className="h-4 w-4 text-teal-600" />}
        <span>{on ? 'إخفاء' : 'إظهار'}</span>
      </button>
    </div>
  );
}

export default function SalesListSettingsModal({
  open,
  onClose,
  settings,
  patchSetting,
  resetColumnWidths,
  resetAll,
}) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[160] flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-sm"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <section
        dir="rtl"
        role="dialog"
        aria-modal="true"
        aria-label="تخصيص جدول قائمة البيع"
        className="w-full max-w-xl rounded-3xl border border-slate-200 bg-white p-5 shadow-2xl sm:p-6"
      >
        <div className="flex items-start justify-between border-b border-slate-100 pb-4">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900">تخصيص جدول قائمة البيع</h2>
            <p className="mt-1 text-xs text-slate-500">
              غيّر حجم الخط والصفوف والأعمدة. لتغيير عرض عمود اسحب الخط الأخضر بين العناوين.
            </p>
          </div>
          <button
            type="button"
            aria-label="إغلاق"
            onClick={onClose}
            className="rounded-xl p-2 text-slate-400 hover:bg-slate-100 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-5 space-y-5">
          <div>
            <label className="mb-2 block text-xs font-extrabold text-slate-700">حجم الخط (أسماء المواد والخلايا)</label>
            <div className="grid grid-cols-3 gap-2">
              {[['small', 'صغير'], ['medium', 'متوسط'], ['large', 'كبير']].map(([v, n]) => (
                <button key={v} type="button" onClick={() => patchSetting('fontSize', v)} className={choice(settings.fontSize === v)}>
                  {n}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="mb-2 block text-xs font-extrabold text-slate-700">ارتفاع الصفوف</label>
            <div className="grid grid-cols-3 gap-2">
              {[['compact', 'مضغوط'], ['normal', 'عادي'], ['comfortable', 'مريح']].map(([v, n]) => (
                <button key={v} type="button" onClick={() => patchSetting('rowSize', v)} className={choice(settings.rowSize === v)}>
                  {n}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="mb-2 block text-xs font-extrabold text-slate-700">إدارة الأعمدة</label>
            <div className="space-y-2">
              <Toggle
                title="عمود كود المادة"
                hint="إظهار أو إخفاء كود المادة بجانب التسلسل"
                on={settings.showCode}
                onClick={() => patchSetting('showCode', !settings.showCode)}
              />
              <Toggle
                title="عمود الملاحظات"
                hint="إظهار أو إخفاء حقل الملاحظات لكل مادة"
                on={settings.showNotes}
                onClick={() => patchSetting('showNotes', !settings.showNotes)}
              />
            </div>
          </div>
        </div>

        <div className="mt-6 flex flex-col-reverse gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:justify-between">
          <div className="flex gap-2">
            <button type="button" onClick={resetAll} className="rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer">
              استعادة الافتراضي
            </button>
            <button type="button" onClick={resetColumnWidths} className="rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer">
              إعادة عرض الأعمدة
            </button>
          </div>
          <button type="button" onClick={onClose} className="rounded-xl bg-teal-600 px-5 py-2.5 text-xs font-extrabold text-white hover:bg-teal-700 cursor-pointer">
            تم
          </button>
        </div>
      </section>
    </div>
  );
}