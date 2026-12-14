import React from 'react';
import { Search, Barcode, Package, Layers3, Loader2, AlertCircle } from 'lucide-react';

export default function PosItemsSection({
  searchQuery,
  setSearchQuery,
  barcodeQuery,
  setBarcodeQuery,
  handleBarcodeInputChange,
  handleBarcodeKeyDown,
  categories,
  selectedCatID,
  setSelectedCatID,
  items,
  visibleItems,
  loading,
  loadError,
  loadPosData,
  addToCart,
  openContextMenu,
  gridColumnsClass,
  cardSizeClass,
  fontSizeClass,
  getSafeColor,
  getItemCodes,
  barcodeInputRef,
}) {
  const isItemEnabled = (item) =>
    !(item?.is_active === 0 || item?.is_active === false || String(item?.is_active) === '0');
  const isItemFavorite = (item) =>
    !(item?.is_favorite === 0 || item?.is_favorite === false || String(item?.is_favorite) === '0');

  const customizableItems = items.filter(
    (item) => isItemEnabled(item) && isItemFavorite(item)
  );

  const filteredVisibleItems = visibleItems.filter((item) => isItemEnabled(item));

  return (
    <section className="pos-panel flex min-h-0 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm h-full">
      <div className="border-b border-slate-100 p-3 sm:p-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {/* 1. حقل البحث اليدوي بالاسم */}
          <div className="relative">
            <Search className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="بحث يدوي باسم المادة..."
              className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-3 pr-10 text-xs outline-none transition placeholder:text-slate-400 focus:border-teal-500 focus:bg-white focus:ring-4 focus:ring-teal-500/10"
            />
          </div>

          {/* 2. حقل الباركود الذكي مع ربط الـ Ref واختصار F3 */}
          <div className="relative">
            <Barcode className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-teal-600" />
            <input
              ref={barcodeInputRef}
              type="text"
              value={barcodeQuery}
              onChange={handleBarcodeInputChange}
              onKeyDown={handleBarcodeKeyDown}
              placeholder="امسح الباركود (F3 للتركيز)..."
              autoFocus
              className="h-11 w-full rounded-xl border border-teal-200 bg-teal-50/30 py-2 pl-3 pr-10 text-xs font-mono font-bold text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-teal-500 focus:bg-white focus:ring-4 focus:ring-teal-500/10"
            />
          </div>
        </div>

        {/* الأقسام والتصنيفات */}
        <div className="mt-3 flex items-center gap-2 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setSelectedCatID(null)}
            className={`shrink-0 rounded-xl px-4 py-2.5 text-xs font-extrabold transition cursor-pointer ${
              selectedCatID === null
                ? 'bg-slate-900 text-white shadow-sm'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            الكل <span className="mr-1 opacity-70">({customizableItems.length})</span>
          </button>

          {categories.map((category) => {
            const count = customizableItems.filter(
              (item) => String(item.category_id ?? '') === String(category.id)
            ).length;
            if (count === 0) return null;

            const color = getSafeColor(category.color ?? category.Color);
            const isSelected = String(selectedCatID) === String(category.id);

            return (
              <button
                key={category.id}
                type="button"
                onClick={() => setSelectedCatID(category.id)}
                className="shrink-0 rounded-xl border px-4 py-2.5 text-xs font-extrabold transition cursor-pointer shadow-xs hover:opacity-90"
                style={
                  isSelected
                    ? {
                        backgroundColor: color,
                        borderColor: color,
                        color: '#ffffff',
                      }
                    : {
                        backgroundColor: `${color}35`,
                        borderColor: `${color}70`,
                        color: '#0f172a',
                      }
                }
              >
                {category.name} <span className="mr-1 opacity-80 font-bold">({count})</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* عرض المواد */}
      <div className="flex items-center justify-between gap-2 px-4 pb-2 pt-3">
        <div>
          <h2 className="text-sm font-extrabold text-slate-800">المواد المتاحة</h2>
          <p className="mt-0.5 text-[10px] text-slate-400">{filteredVisibleItems.length} مادة مطابقة</p>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-lg bg-teal-50 px-2.5 py-1.5 text-[10px] font-bold text-teal-700">
          <Package className="h-3.5 w-3.5" /> اضغط للإضافة · كلك يمين للتفاصيل
        </span>
      </div>

      <div className={`min-h-0 flex-1 overflow-y-auto px-3 pb-3 sm:px-4 ${gridColumnsClass} grid content-start gap-2.5 sm:gap-3`}>
        {loading ? (
          <div className="col-span-full flex min-h-64 flex-col items-center justify-center gap-3 rounded-2xl border border-slate-200 bg-slate-50 text-slate-500">
            <Loader2 className="h-7 w-7 animate-spin text-teal-600" />
            <p className="text-xs font-semibold">جارٍ تحميل المواد والأصناف...</p>
          </div>
        ) : loadError ? (
          <div className="col-span-full flex min-h-64 flex-col items-center justify-center gap-3 rounded-2xl border border-rose-100 bg-rose-50/50 px-5 text-center">
            <AlertCircle className="h-7 w-7 text-rose-500" />
            <p className="text-sm font-bold text-rose-700">{loadError}</p>
            <button type="button" onClick={loadPosData} className="rounded-xl bg-teal-600 px-4 py-2 text-xs font-bold text-white hover:bg-teal-700 cursor-pointer">
              إعادة المحاولة
            </button>
          </div>
        ) : filteredVisibleItems.length === 0 ? (
          <div className="col-span-full flex min-h-64 flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-slate-200 bg-slate-50 text-slate-400">
            <Package className="h-8 w-8" />
            <p className="text-sm font-bold">لا توجد مواد مطابقة</p>
            <p className="text-xs">غيّر الصنف أو كلمة البحث.</p>
          </div>
        ) : (
          filteredVisibleItems.map((item) => {
            const codes = typeof getItemCodes === 'function' ? getItemCodes(item) : [];
            const packagingCount = Array.isArray(item.packagings) ? item.packagings.length : 0;

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => addToCart(item, null, false, true)}
                onContextMenu={(event) => openContextMenu(event, item)}
                className={`group flex ${cardSizeClass} flex-col justify-between rounded-2xl border border-slate-200 bg-white text-right shadow-[0_2px_8px_rgba(15,23,42,0.03)] transition duration-150 hover:-translate-y-0.5 hover:border-teal-300 hover:bg-teal-50/40 hover:shadow-md focus:outline-none focus:ring-4 focus:ring-teal-500/10 cursor-pointer`}
              >
                <div className="flex w-full items-start justify-between gap-2">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-700 transition group-hover:bg-teal-100">
                    <Package className="h-4 w-4" />
                  </span>
                  <span
                    className="max-w-[75%] truncate rounded-lg border border-slate-100 bg-slate-50 px-2 py-1 font-mono text-[9px] font-bold text-slate-500"
                    dir="ltr"
                  >
                    {codes[0] || item.code || 'بدون كود'}
                  </span>
                </div>
                <div className="w-full">
                  <h3 className={`line-clamp-2 ${fontSizeClass} font-extrabold leading-6 text-slate-800`}>
                    {item.name || 'مادة بدون اسم'}
                  </h3>
                  <div className="mt-2 flex items-center justify-between gap-2 text-[10px] font-semibold text-slate-400">
                    <span className="inline-flex items-center gap-1">
                      <Layers3 className="h-3 w-3" />
                      {packagingCount} تعبئة
                    </span>
                    <span className="text-teal-700 opacity-0 transition group-hover:opacity-100">إضافة +</span>
                  </div>
                </div>
              </button>
            );
          })
        )}
      </div>
    </section>
  );
}
