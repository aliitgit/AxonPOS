import React from 'react';
import { X, Keyboard, Command } from 'lucide-react';

export default function ShortcutsModal({ isOpen, onClose }) {
  if (!isOpen) return null;

  // قائمة الاختصارات مهيكلة بشكل (العمود / الاختصار) يقابلها (الشرح التفصيلي)
  const shortcutsList = [
    {
      key: 'F3',
      title: 'التركيز على حقل الباركود',
      description: 'الانتقال الفوري إلى حقل قراءة الباركود والسكنر وجعله جاهزاً للمسح الفوري من أي مكان في شاشة البيع دون الحاجة للماوس.',
    },
    // يمكنك إضافة أي اختصارات مستقبلية هنا بنفس التنسيق الاحترافي
  ];

  return (
    <div className="fixed inset-0 z-[220] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs animate-fade-in" dir="rtl">
      <div className="w-full max-w-lg rounded-3xl border border-slate-200 bg-white p-6 text-slate-800 shadow-2xl">
        
        {/* رأس المودل */}
        <div className="flex items-center justify-between border-b border-slate-100 pb-4">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600 shadow-inner">
              <Keyboard className="h-5 w-5" />
            </span>
            <div>
              <h3 className="text-base font-black text-slate-900">دليل اختصارات لوحة المفاتيح</h3>
              <p className="text-xs font-semibold text-slate-500">مرجعك السريع لزيادة سرعة إتمام عمليات البيع</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* محتوى الأعمدة المتقابلة (الاختصار مقابل الشرح) */}
        <div className="my-5 space-y-3">
          <div className="grid grid-cols-12 gap-3 pb-2 border-b border-slate-100 text-[11px] font-extrabold text-slate-400 px-2">
            <div className="col-span-4">زر الاختصار</div>
            <div className="col-span-8">الوظيفة والشرح الاحترافي</div>
          </div>

          {shortcutsList.map((item, index) => (
            <div 
              key={index} 
              className="grid grid-cols-12 items-center gap-3 rounded-2xl border border-slate-100 bg-slate-50/60 p-3.5 transition hover:border-indigo-200 hover:bg-indigo-50/30"
            >
              {/* عمود الاختصار */}
              <div className="col-span-4 flex items-center gap-2">
                <span className="inline-flex items-center justify-center rounded-xl bg-indigo-600 px-3 py-1.5 font-mono text-xs font-black text-white shadow-md shadow-indigo-600/20 border border-indigo-500">
                  
                  {item.key}
                </span>
              </div>

              {/* عمود الشرح */}
              <div className="col-span-8">
                <h4 className="text-xs font-extrabold text-slate-800">{item.title}</h4>
                <p className="mt-0.5 text-[11px] font-medium leading-5 text-slate-600">{item.description}</p>
              </div>
            </div>
          ))}
        </div>

        {/* زر الإغلاق السفلي */}
        <button
          type="button"
          onClick={onClose}
          className="flex h-11 w-full items-center justify-center rounded-xl bg-indigo-600 text-xs font-extrabold text-white shadow-lg shadow-indigo-600/25 transition hover:bg-indigo-700 cursor-pointer"
        >
          حسناً، فهمت
        </button>
      </div>
    </div>
  );
}