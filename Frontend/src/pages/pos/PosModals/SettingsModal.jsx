import React from 'react';
import { X, Eye, EyeOff } from 'lucide-react'; // 1. استيراد أيقونات الإظهار والإخفاء

export default function SettingsModal({
  setSettingsOpen,
  settings,
  patchSetting,
  setSettings,
  DEFAULT_SETTINGS,
  showNotesColumn,   // 2. استقبال حالة عمود الملاحظات
  setColumnWidths    // 2. استقبال دالة تعديل الأعمدة
}) {
  return (
    <div className="fixed inset-0 z-[160] flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-sm" onClick={() => setSettingsOpen(false)}>
      <section className="w-full max-w-xl rounded-3xl border border-slate-200 bg-white p-5 shadow-2xl sm:p-6" dir="rtl" onClick={(event) => event.stopPropagation()}>
        <div className="flex items-start justify-between border-b border-slate-100 pb-4">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900">تخصيص شاشة الكاشير</h2>
            <p className="mt-1 text-xs text-slate-500">غيّر توزيع الشاشة وطريقة عرض بطاقات المواد.</p>
          </div>
          <button type="button" onClick={() => setSettingsOpen(false)} className="rounded-xl p-2 text-slate-400 hover:bg-slate-100 cursor-pointer"><X className="h-5 w-5" /></button>
        </div>

        <div className="mt-5 space-y-5">
          <div>
            <label className="mb-2 block text-xs font-extrabold text-slate-700">حجم بطاقة المادة</label>
            <div className="grid grid-cols-3 gap-2">
              {[['small', 'صغير'], ['medium', 'متوسط'], ['large', 'كبير']].map(([value, label]) => (
                <button key={value} type="button" onClick={() => patchSetting('cardSize', value)} className={`rounded-xl border px-3 py-3 text-xs font-bold transition cursor-pointer ${settings.cardSize === value ? 'border-teal-500 bg-teal-50 text-teal-800' : 'border-slate-200 text-slate-600 hover:bg-slate-50'}`}>{label}</button>
              ))}
            </div>
          </div>

          <div>
            <label className="mb-2 block text-xs font-extrabold text-slate-700">حجم الخط</label>
            <div className="grid grid-cols-3 gap-2">
              {[['small', 'صغير'], ['medium', 'متوسط'], ['large', 'كبير']].map(([value, label]) => (
                <button key={value} type="button" onClick={() => patchSetting('fontSize', value)} className={`rounded-xl border px-3 py-3 text-xs font-bold transition cursor-pointer ${settings.fontSize === value ? 'border-teal-500 bg-teal-50 text-teal-800' : 'border-slate-200 text-slate-600 hover:bg-slate-50'}`}>{label}</button>
              ))}
            </div>
          </div>

          <div>
            <label className="mb-2 block text-xs font-extrabold text-slate-700">عدد أعمدة بطاقات المواد</label>
            <div className="grid grid-cols-3 gap-2">
              {[3, 4, 5].map((value) => (
                <button key={value} type="button" onClick={() => patchSetting('columns', value)} className={`rounded-xl border px-3 py-3 text-xs font-bold transition cursor-pointer ${settings.columns === value ? 'border-teal-500 bg-teal-50 text-teal-800' : 'border-slate-200 text-slate-600 hover:bg-slate-50'}`}>{value} أعمدة</button>
              ))}
            </div>
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between">
              <label className="text-xs font-extrabold text-slate-700">نسبة قسم المواد إلى السلة</label>
              <span className="font-mono text-xs font-extrabold text-teal-700">{settings.splitRatio}% / {100 - settings.splitRatio}%</span>
            </div>
            <input
              type="range"
              min="45"
              max="70"
              step="5"
              value={settings.splitRatio}
              onChange={(event) => patchSetting('splitRatio', Number(event.target.value))}
              className="w-full accent-teal-600 cursor-pointer"
            />
          </div>

          {/* 3. قسم إظهار/إخفاء عمود الملاحظات */}
          <div>
            <label className="mb-2 block text-xs font-extrabold text-slate-700">إدارة أعمدة السلة</label>
            <div className="flex items-center justify-between rounded-2xl border border-slate-200 bg-slate-50 p-3">
              <div>
                <p className="text-xs font-bold text-slate-800">عمود ملاحظات السطر</p>
                <p className="text-[10px] text-slate-500">إظهار أو إخفاء حقل الملاحظات لكل مادة في الفاتورة</p>
              </div>
              <button
                type="button"
                onClick={() =>
                  setColumnWidths((previous) => ({
                    ...previous,
                    notes: (previous?.notes ?? 105) > 0 ? 0 : 105,
                  }))
                }
                className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 shadow-2xs transition hover:border-teal-400 hover:bg-teal-50 hover:text-teal-700 cursor-pointer"
                title={showNotesColumn ? 'إخفاء عمود الملاحظات' : 'إظهار عمود الملاحظات'}
                aria-pressed={showNotesColumn}
              >
                {showNotesColumn ? (
                  <EyeOff className="h-4 w-4 text-rose-500" />
                ) : (
                  <Eye className="h-4 w-4 text-teal-600" />
                )}
                <span>{showNotesColumn ? 'إخفاء الملاحظات' : 'إظهار الملاحظات'}</span>
              </button>
            </div>
          </div>

        </div>

        <div className="mt-6 flex flex-col-reverse gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:justify-between">
          <button type="button" onClick={() => setSettings(DEFAULT_SETTINGS)} className="rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer">استعادة الافتراضي</button>
          <button type="button" onClick={() => setSettingsOpen(false)} className="rounded-xl bg-teal-600 px-5 py-2.5 text-xs font-extrabold text-white hover:bg-teal-700 cursor-pointer">حفظ الإعدادات</button>
        </div>
      </section>
    </div>
  );
}