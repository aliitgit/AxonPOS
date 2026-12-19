import React, { useState } from 'react';
import { ShoppingCart, Settings, X, Plus, HelpCircle } from 'lucide-react';
import RefreshButton from '../../constants/RefreshButton';
import ShortcutsModal from '../PosModals/ShortcutsModal';

export default function PosHeader({
  tabs,
  activeTabId,
  onSwitchTab,
  onAddTab,
  onRemoveTab,
  onOpenSettings,
  onClose
}) {
  const [shortcutsOpen, setShortcutsOpen] = useState(false);

  return (
    <header
      dir="rtl"
      className="relative z-20 flex shrink-0 flex-col gap-3
      border-b border-slate-800 bg-slate-950
      px-3 py-2 text-white shadow-xl
      sm:flex-row sm:items-center sm:justify-between sm:px-5"
    >
      {/* قوائم البيع */}
      <div
        role="tablist"
        aria-label="قوائم البيع المفتوحة"
        className="flex min-w-0 max-w-full items-center gap-2.5
        overflow-x-auto py-1 scrollbar-thin scrollbar-thumb-slate-700"
      >
        {tabs.map((tab, index) => {
          const isActive = tab.id === activeTabId;
          const isViewing = tab.mode === 'viewing';
          const isEditingSale = tab.mode === 'editingSale';
          const isSavedSaleTab = isViewing || isEditingSale;
          // ترقيم القوائم الجديدة فقط (القديمة تُعرض باسم مختلف)
          const listNo = tabs.slice(0, index + 1).filter((t) => t.mode !== 'viewing' && t.mode !== 'editingSale').length;

          const itemCount = tab.cart.reduce(
            (sum, item) => sum + (item.qty || 0),
            0
          );

          return (
            <div key={tab.id} className="group relative shrink-0">

              {/* بطاقة القائمة */}
              <button
                type="button"
                role="tab"
                aria-selected={isActive}
                aria-label={isSavedSaleTab ? `${isEditingSale ? 'تعديل' : 'عرض'} الفاتورة ${tab.source?.invoiceNumber ?? ''}` : `الانتقال إلى قائمة ${listNo}`}
                title={isSavedSaleTab ? `${isEditingSale ? 'تعديل فاتورة' : 'فاتورة محفوظة'}: ${tab.source?.invoiceNumber ?? ''}` : undefined}
                onClick={() => onSwitchTab(tab.id)}
                className={`
                  relative flex h-[70px] w-[88px]
                  flex-col items-center justify-center gap-1.5
                  overflow-hidden rounded-2xl border
                  transition-all duration-200
                  focus-visible:outline-none
                  focus-visible:ring-2 focus-visible:ring-teal-400
                  active:scale-95
                  ${
                    isSavedSaleTab
                      ? isActive
                        ? 'border-amber-300 bg-gradient-to-br from-amber-500 to-orange-600 text-white shadow-lg shadow-amber-950/50'
                        : 'border-amber-600/70 bg-amber-950/50 text-amber-200 hover:border-amber-400 hover:bg-amber-900/60'
                      : isActive
                      ? 'border-teal-400 bg-gradient-to-br from-teal-500 to-emerald-600 text-white shadow-lg shadow-teal-950/50'
                      : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-teal-500/70 hover:bg-slate-800 hover:text-white'
                  }
                `}
              >
                {/* اسم القائمة */}
                <span className="text-xs font-extrabold tracking-wide">
                  {isEditingSale ? 'تعديل فاتورة' : isViewing ? 'فاتورة قديمة' : `قائمة ${listNo}`}
                </span>

                {/* عدد المواد */}
                <span className={`
                  max-w-[76px] truncate rounded-full px-2 py-0.5 text-[9px] font-bold
                  ${
                    isActive
                      ? 'bg-white/20 text-white'
                      : 'bg-slate-800 text-slate-400'
                  }
                `}>
                  {isSavedSaleTab
                    ? `#${tab.source?.invoiceNumber ?? ''}`
                    : itemCount > 0 ? `${itemCount} قطعة` : 'فارغة'}
                </span>
              </button>

              {/* زر إغلاق القائمة */}
              {(tabs.length > 1 || isSavedSaleTab) && (
                <button
                  type="button"
                  onClick={() => onRemoveTab(tab.id)}
                  aria-label={`إغلاق القائمة ${isSavedSaleTab ? 'القديمة' : listNo}`}
                  title="إغلاق القائمة"
                  className={`
                    absolute -left-1 -top-1 z-10
                    flex h-6 w-6 items-center justify-center
                    rounded-full border border-slate-700
                    bg-slate-900 text-slate-400
                    shadow-md transition-all duration-200
                    hover:border-rose-400 hover:bg-rose-600
                    hover:text-white
                    focus-visible:outline-none
                    focus-visible:ring-2 focus-visible:ring-rose-400
                  `}
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          );
        })}

        {/* إضافة قائمة جديدة */}
        {tabs.length < 5 && (
          <button
            type="button"
            onClick={onAddTab}
            title="فتح قائمة بيع جديدة"
            aria-label="فتح قائمة بيع جديدة"
            className="
              flex h-[70px] w-[88px] shrink-0
              flex-col items-center justify-center gap-2
              rounded-2xl border border-dashed border-slate-600
              bg-slate-900/50 text-slate-400
              transition-all duration-200
              hover:border-teal-400 hover:bg-teal-500/10
              hover:text-teal-400 active:scale-95
              focus-visible:outline-none
              focus-visible:ring-2 focus-visible:ring-teal-400
            "
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-800">
              <Plus className="h-5 w-5" />
            </span>
            <span className="text-[10px] font-bold">
              قائمة جديدة
            </span>
          </button>
        )}
      </div>

      {/* أزرار التحكم */}
      <div className="
        flex shrink-0 items-center justify-start gap-2
        border-t border-slate-800 pt-2
        sm:border-t-0 sm:pt-0
      ">

        <RefreshButton />
        {/* 💡 زر المساعدة والاختصارات الجديد */}
        <button
          type="button"
          onClick={() => setShortcutsOpen(true)}
          className="
            inline-flex h-11 w-11 items-center justify-center
            rounded-xl border border-slate-700
            bg-slate-900 text-slate-300
            transition-all duration-200
            hover:border-teal-500 hover:bg-slate-800 hover:text-teal-300
            active:scale-95
          "
          title="دليل الاختصارات"
        >
          <HelpCircle className="h-5 w-5" />
        </button>

        {/* التخصيص */}
        <button
          type="button"
          onClick={onOpenSettings}
          className="
            inline-flex h-11 items-center justify-center gap-2
            rounded-xl border border-slate-700
            bg-slate-900 px-4 text-xs font-bold text-slate-200
            transition-all duration-200
            hover:border-teal-500 hover:bg-slate-800 hover:text-teal-300
            active:scale-95
          "
        >
          <Settings className="h-4 w-4" />
          <span>تخصيص</span>
        </button>

        {/* إغلاق شاشة البيع */}
        <button
          type="button"
          onClick={onClose}
          className="
            inline-flex h-11 items-center justify-center gap-2
            rounded-xl border border-rose-500/30
            bg-rose-500/10 px-4 text-xs font-bold text-rose-300
            transition-all duration-200
            hover:border-rose-500 hover:bg-rose-600 hover:text-white
            active:scale-95
          "
        >
          <span>إغلاق</span>
          <X className="h-4 w-4" />
        </button>

      </div>

      {/* مودل الاختصارات بتصميم فاتح ونظيف */}
      <ShortcutsModal isOpen={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
    </header>
  );
}