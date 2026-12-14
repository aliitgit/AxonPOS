import React, { useState, useRef, useEffect } from 'react';
import {
  ShoppingCart,
  UserRound,
  ChevronDown,
  Minus,
  Plus,
  Edit3,
  Trash2,
  CreditCard,
  Receipt,
  Eye,
  EyeOff,
  Save,
  X,
  Warehouse,
  UserCheck,
  CalendarDays, 
  RotateCwSquareIcon
} from 'lucide-react';

import { getStoredUser } from '../../../api/session';
import ItemDetailsModal from '../PosModals/ItemDetailsModal'; // (أو حسب مسار الملف عندك)
import NumbersModal from '../PosModals/numbersModal';
import InvoiceHistoryPanel from '../PosModals/InvoiceHistoryPanel';

// معامل التحويل المطلق (عدد القطع الصغرى) لتعبئة معيّنة داخل سطر
const getLineFactor = (line, packagingId) => {
  const snapshot = Number(line?.packagingFactor);
  if (snapshot > 0 && String(line?.packagingId) === String(packagingId)) return snapshot;

  const pkg = (Array.isArray(line.packagings) ? line.packagings : []).find(
    (p) => String(p.id ?? p.packaging_id ?? p.tier_level) === String(packagingId)
  );
  const f = Number(pkg?.factor);
  return f > 0 ? f : 1;
};

// الرصيد المتاح لهذا السطر بوحدات تعبئته، مع خصم ما تستهلكه باقي سطور نفس المادة من الرصيد الأساسي نفسه.
// (الرصيد الأساسي يأتي من الـ Backend بالقطعة الصغرى؛ والتحقق النهائي يتم في الخادم عند الحفظ)
const getAvailableStockForLine = (line, cart = []) => {
  const baseStock = line.availableStock ?? line.stock ?? line.itemStock ?? line.quantity;
  if (baseStock === null || baseStock === undefined || baseStock === '') return null;

  const numericBase = Number(baseStock);
  if (!Number.isFinite(numericBase)) return null;

  let usedByOthers = 0;
  for (const other of cart) {
    if (other.lineKey === line.lineKey || String(other.itemId) !== String(line.itemId)) continue;
    usedByOthers += Number(other.qty || 0) * getLineFactor(other, other.packagingId);
  }
  const remaining = Math.max(0, numericBase - usedByOthers);

  const factor = getLineFactor(line, line.packagingId);
  if (factor === 1) return Math.round(remaining * 100) / 100;
  return Math.floor(remaining / factor + 1e-9);
};

export default function PosCartSection({
  cart,
  onResetCustomer,
  customers,
  selectedCustomerId,
  setSelectedCustomerId,
  onOpenCustomerModal,
  totalQuantity,
  changePackaging,
  updateQuantity,
  updatePrice,
  updateDiscount,
  removeCartLine,
  showToast,
  subtotal,
  discountTotal,
  totalAmount,
  setPaymentOpen,
  formatMoney,
  getLineTotal,
  warehouses = [],
  selectedWarehouseId,
  setSelectedWarehouseId,
  invoiceDiscountValue,
  setInvoiceDiscountValue,
  invoiceDiscountType,
  setInvoiceDiscountType,
  columnWidths,
  setColumnWidths,
  listNumber,
  setListNumber,
  invoiceDate,
  setInvoiceDate,
  onItemUpdated,
  activeTabId,
  readOnly = false, // وضع العرض فقط
  isEditingSale = false, // فاتورة محفوظة مفتوحة للتعديل
  warehouseLocked = false,
  saleInfo = null, // بيانات الفاتورة المحفوظة
  openedSaleIds = [],
  onOpenSale,
  onCloseViewing,
  updateLineNotes,
  onDeleteSale,
  onCancelEdit,
  busy = false,
  customerBalance = null, // رصيد حساب الزبون المختار
  previousBalance = 0, // الرصيد السابق قبل هذه الفاتورة
  // داخل props في PosCartSection:
  onCompleteSaleDirect,
 isPermanentCustomer = false,
  isCashCustomer = true,
  isCustomerChangedInEdit = false,
  previousCustomerName = '',
}) {
  const currentCustomer = customers.find(
    (customer) => customer.id === selectedCustomerId
  );
  const customerDisplayName = currentCustomer
    ? currentCustomer.name
    : 'نقدي (افتراضي)';

  const rawInvoiceDiscount = Math.max(0, Number(invoiceDiscountValue) || 0);
  const combinedDiscountTotal = Number(discountTotal) || 0;
  const finalNetAmount = Number(totalAmount) || 0;

  const [historyOpen, setHistoryOpen] = useState(false);
  // عند التنقل بين التبويبات تُغلق لستة الفواتير
  useEffect(() => { setHistoryOpen(false); }, [activeTabId]);

  const [localLineNotes, setLocalLineNotes] = useState({});

  const handleUpdateLineNotes = (lineKey, value) => {
    if (typeof updateLineNotes === 'function') updateLineNotes(lineKey, value);
    else setLocalLineNotes((previous) => ({ ...previous, [lineKey]: value }));
  };

  const getLineNotes = (line) => line.notes ?? localLineNotes[line.lineKey] ?? '';
const [numberPad, setNumberPad] = useState(null);
const [isSaving, setIsSaving] = useState(false);

const openNumberPad = (line, mode) => {
  setNumberPad({
    lineKey: line.lineKey,
    itemName: line.itemName,
    mode, // 'quantity' أو 'price'
    initialValue: mode === 'price' ? (line.price ?? 0) : (line.qty ?? 1),
  });
};

  const appendQuantityKey = (key) => {
    setQuantityModal((previous) => {
      if (!previous) return previous;
      if (key === '.' && previous.value.includes('.')) return previous;
      const nextValue = key === '.' && !previous.value ? '0.' : `${previous.value}${key}`;
      return { ...previous, value: nextValue };
    });
  };

  const applyQuantityShortcut = (value) => {
    setQuantityModal((previous) =>
      previous ? { ...previous, value: String(value) } : previous
    );
  };

  const clearQuantityDraft = () => {
    setQuantityModal((previous) =>
      previous ? { ...previous, value: '' } : previous
    );
  };

  const backspaceQuantityDraft = () => {
    setQuantityModal((previous) =>
      previous ? { ...previous, value: previous.value.slice(0, -1) } : previous
    );
  };

  const commitQuantity = () => {
    if (!quantityModal) return;
    const parsedQuantity = Number(quantityModal.value);

    if (!Number.isFinite(parsedQuantity) || parsedQuantity <= 0) {
      if (typeof showToast === 'function') {
        showToast('أدخل كمية صحيحة أكبر من صفر.', 'warning');
      }
      return;
    }

    updateQuantity(quantityModal.lineKey, parsedQuantity);
    setQuantityModal(null);
  };
  const handleClearCart = async () => {
    if (!cart.length) return;

    const confirmed =
      typeof window === 'undefined' ||
      window.confirm('هل أنت متأكد من حذف جميع المواد وتصفير قائمة البيع؟');

    if (!confirmed) return;

    try {
      cart.forEach((line) => removeCartLine(line.lineKey));
      setLocalLineNotes({});
      if (typeof setInvoiceDiscountValue === 'function') setInvoiceDiscountValue('');
      if (typeof onResetCustomer === 'function') onResetCustomer();
      if (typeof showToast === 'function') {
        showToast('تم تفريغ قائمة البيع.', 'success');
      }
    } catch (error) {
      console.error('تعذر تفريغ قائمة البيع:', error);
    }
  };

const currentColumnWidths = columnWidths || {
    serial: 42,
    item: 190,
    packaging: 90,
    price: 100,
    quantity: 130,
    total: 100,
    notes: 105, // 👈 اجعلها 105 ولا تجعلها رقماً صغيراً جداً مثل 5
    actions: 95,
  };

  const columnLimits = {
    serial: [34, 100],
    item: [120, 420],
    packaging: [78, 230],
    price: [82, 230],
    quantity: [112, 220],
    total: [82, 230],
    notes: [0, 180],
    actions: [82, 160],
  };

  const resizeRef = useRef(null);
  const totalTableWidth = Object.values(currentColumnWidths).reduce(
    (total, width) => total + width,
    0
  );
  
  const showNotesColumn = (currentColumnWidths?.notes ?? 5) > 0;

  const getColumnWidth = (key) =>
    totalTableWidth > 0
      ? `${(currentColumnWidths[key] / totalTableWidth) * 100}%`
      : '0%';

  const startColumnResize = (event, key) => {
    event.preventDefault();
    event.stopPropagation();

    resizeRef.current = {
      key,
      startX: event.clientX,
      startWidth: currentColumnWidths[key],
    };

    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handleColumnResize = (event) => {
    if (!resizeRef.current || typeof setColumnWidths !== 'function') return;

    const { key, startX, startWidth } = resizeRef.current;
    const delta = startX - event.clientX;
    const [minWidth, maxWidth] = columnLimits[key];
    const rawWidth = startWidth + delta;

    const nextWidth =
      key === 'notes' && rawWidth <= 24
        ? 0
        : Math.max(minWidth, Math.min(maxWidth, rawWidth));

    setColumnWidths((previous) => ({
      ...previous,
      [key]: nextWidth,
    }));
  };

  const stopColumnResize = () => {
    resizeRef.current = null;
  };

const getTodayDate = () => {
  const today = new Date();
  const year = today.getFullYear();
  const month = String(today.getMonth() + 1).padStart(2, '0');
  const day = String(today.getDate()).padStart(2, '0');

  return `${year}-${month}-${day}`;
};



  const [editingLineItem, setEditingLineItem] = useState(null);

  const renderResizeHandle = (key) => (
    <button
      type="button"
      aria-label={`تغيير عرض العمود ${key}`}
      title="اسحب لتغيير العرض؛ صغّر الملاحظات حتى تختفي"
      onPointerDown={(event) => startColumnResize(event, key)}
      onPointerMove={handleColumnResize}
      onPointerUp={stopColumnResize}
      onPointerCancel={stopColumnResize}
      className="absolute left-0 top-2 bottom-2 z-20 w-1 cursor-col-resize touch-none rounded-full bg-teal-500 opacity-0 transition-all duration-200 group-hover:opacity-100 hover:!w-1.5 hover:!opacity-100 focus-visible:opacity-100"
    />
  );

  const [isItemDetailsOpen, setIsItemDetailsOpen] = useState(false);
const [selectedLine, setSelectedLine] = useState(null);

  const storedData = (typeof getStoredUser === 'function' ? getStoredUser() : null) || {};
  const currentUser = storedData.user || storedData;
  const cashierDisplayName =
    currentUser.full_name || currentUser.name || currentUser.username || 'كاشير النظام';

  const headerCellClass =
    'group relative border-b border-slate-200 px-2 py-4 text-center align-middle text-sm font-extrabold text-slate-700';
  const bodyCellClass =
    'border-b border-slate-100 px-2 py-3 text-center align-middle';




  return (
    <section className={`pos-panel flex h-full min-h-0 flex-col overflow-hidden rounded-2xl border bg-white shadow-sm ${readOnly ? 'border-amber-400 bg-amber-50/30 ring-2 ring-amber-300' : 'border-slate-200'}`}>
      {(readOnly || isEditingSale) && (
        <div className={`flex items-center gap-2 border-b px-4 py-2 text-xs font-extrabold ${readOnly ? 'border-amber-300 bg-amber-100 text-amber-900' : 'border-sky-200 bg-sky-50 text-sky-900'}`}>
          <span>{readOnly ? '🔒' : '✏️'}</span>
          <span>{readOnly
            ? `فاتورة مباعة رقم ${saleInfo?.invoiceNumber} — وضع العرض فقط.`
            : `تعديل الفاتورة المحفوظة رقم ${saleInfo?.invoiceNumber} — أي نقص بالكميات يرجع للمخزن عند الحفظ. للخروج بدون حفظ اضغط «إلغاء التعديل».`}</span>
        </div>
      )}
<div className="border-b border-slate-100 bg-white px-3 py-3 sm:px-4">
  <div
    dir="rtl"
    className="
      grid grid-cols-1 gap-2
      sm:grid-cols-2
      lg:grid-cols-[auto_minmax(110px,0.8fr)_minmax(130px,1fr)_minmax(130px,1fr)_minmax(135px,1fr)_minmax(135px,1fr)_40px]
      lg:items-center
    "
  >
    {/* نوع الفاتورة */}
    <div className="flex h-10 items-center">
      <span className={`inline-flex h-9 items-center gap-2 whitespace-nowrap rounded-lg px-3 text-xs font-extrabold ${readOnly ? 'bg-amber-500 text-white' : isEditingSale ? 'bg-sky-100 text-sky-800' : 'bg-slate-100 text-slate-700'}`}>
        {readOnly ? 'فاتورة قديمة' : isEditingSale ? 'تعديل فاتورة' : 'فاتورة جديدة'}
      </span>
    </div>

    {/* رقم القائمة */}
    <div className="relative">
      <input
        type="text"
        value={readOnly ? (saleInfo?.invoiceNumber ?? '') : (listNumber ?? '')}
        readOnly={readOnly}
        onChange={(e) => typeof setListNumber === 'function' && setListNumber(e.target.value)}
        placeholder="رقم القائمة"
        aria-label="رقم القائمة"
        className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-bold text-slate-700 outline-none transition placeholder:text-slate-400 hover:border-teal-500 focus:border-teal-500 focus:ring-2 focus:ring-teal-100"
      />
    </div>

    {/* تاريخ الفاتورة */}
    <div className="relative">
      <CalendarDays className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-teal-600" />
      <input
        type="date"
        value={readOnly ? (saleInfo?.invoiceDate ?? '') : (invoiceDate ?? '')}
        readOnly={readOnly}
        onChange={(e) => typeof setInvoiceDate === 'function' && setInvoiceDate(e.target.value)}
        aria-label="تاريخ الفاتورة"
        title="تاريخ الفاتورة"
        className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 pr-8 pl-2 text-xs font-bold text-slate-700 outline-none transition hover:border-teal-500 hover:bg-white focus:border-teal-500 focus:ring-2 focus:ring-teal-100"
      />
    </div>

    {/* الزبون */}
    <button
      type="button"
      onClick={readOnly ? undefined : onOpenCustomerModal}
      title={`الزبون: ${customerDisplayName}`}
      className="flex h-10 min-w-0 w-full items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-xs font-bold text-slate-700 shadow-sm transition hover:border-teal-500 hover:bg-white focus:outline-none focus:ring-2 focus:ring-teal-100"
    >
      <UserRound className="h-4 w-4 shrink-0 text-teal-600" />
      <span className="shrink-0 text-[10px] text-slate-500">الزبون:</span>
      <span className="min-w-0 flex-1 truncate text-right">{customerDisplayName}</span>
      <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
    </button>

    {/* المخزن */}
    {Array.isArray(warehouses) && warehouses.length > 0 && (
      <div className="min-w-0">
        {warehouses.length === 1 ? (
          <div
            title={warehouses[0].name}
            className="flex h-10 min-w-0 items-center gap-2 rounded-xl border border-teal-200 bg-teal-50/70 px-2.5 text-xs font-bold text-teal-800"
          >
            <Warehouse className="h-4 w-4 shrink-0 text-teal-600" />
            <span className="shrink-0 text-[10px] text-teal-600">المخزن:</span>
            <span className="truncate">{warehouses[0].name}</span>
          </div>
        ) : (
          <div className="relative">
            <Warehouse className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-teal-600" />
            <select
              value={selectedWarehouseId ?? ''}
              disabled={readOnly || warehouseLocked}
              onChange={(e) => setSelectedWarehouseId(Number(e.target.value))}
              aria-label="تحديد المخزن"
              className="h-10 w-full appearance-none cursor-pointer rounded-xl border border-slate-200 bg-slate-50 pr-8 pl-7 text-xs font-bold text-slate-700 outline-none transition hover:border-teal-500 hover:bg-white focus:border-teal-500 focus:ring-2 focus:ring-teal-100"
            >
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>{w.name}{w.is_main ? ' ★ (الرئيسي)' : ''}</option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          </div>
        )}
      </div>
    )}

    {/* الكاشير */}
    <div
      title={`الكاشير الحالي: ${cashierDisplayName}`}
      className="flex h-10 min-w-0 items-center gap-2 rounded-xl border border-slate-200 bg-indigo-50/50 px-2.5 text-xs font-bold text-slate-700"
    >
      <UserCheck className="h-4 w-4 shrink-0 text-indigo-600" />
      <span className="shrink-0 text-[10px] text-slate-500">الكاشير:</span>
      <span className="truncate">{cashierDisplayName}</span>
    </div>

    {/* سجل الفواتير */}
    <button
      type="button"
      onClick={() => setHistoryOpen((open) => !open)}
      title="سجل الفواتير القديمة"
      aria-label="سجل الفواتير القديمة"
      className={`flex h-10 w-full items-center justify-center rounded-xl border shadow-sm transition lg:w-10 ${historyOpen ? 'border-amber-500 bg-amber-500 text-white' : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-amber-500 hover:bg-amber-50 hover:text-amber-700'}`}
    >
      <Receipt className="h-4.5 w-4.5" />
    </button>
  </div>
</div>

{historyOpen ? (
        <InvoiceHistoryPanel
          customers={customers}
          formatMoney={formatMoney}
          openedSaleIds={openedSaleIds}
          onOpenSale={async (sale) => {
            const ok = typeof onOpenSale === 'function' ? await onOpenSale(sale) : false;
            if (ok !== false) setHistoryOpen(false);
            return ok;
          }}
          onClose={() => setHistoryOpen(false)}
        />
      ) : (
        <>
      <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
        {cart.length === 0 ? (
          <div className="flex h-full min-h-56 flex-col items-center justify-center px-5 text-center">
            <span className="flex h-16 w-16 items-center justify-center rounded-3xl bg-slate-100 text-slate-300">
              <ShoppingCart className="h-8 w-8" />
            </span>
            <h3 className="mt-4 text-base font-extrabold text-slate-700">السلة فارغة</h3>
            <p className="mt-1 max-w-xs text-sm leading-6 text-slate-500">
              {isEditingSale
                ? 'الفاتورة فارغة الآن. أضف مواد من القسم الأيمن، أو استخدم «حذف الفاتورة» لحذفها وإرجاع موادها للمخزن، أو «إلغاء التعديل» للخروج.'
                : 'اختر مادة من القسم الأيمن أو امسح الباركود لإضافتها إلى الفاتورة.'}
            </p>
          </div>
        ) : (
          <div className="w-full min-w-0 overflow-hidden">
            <div className="w-full min-w-0 overflow-hidden rounded-b-2xl bg-white">
              <table
                dir="rtl"
                className="w-full min-w-0 table-fixed border-separate border-spacing-0 text-center"
                style={{ width: '100%', tableLayout: 'fixed' }}
              >
                <colgroup>
                  <col style={{ width: getColumnWidth('serial') }} />
                  <col style={{ width: getColumnWidth('item') }} />
                  <col style={{ width: getColumnWidth('packaging') }} />
                  <col style={{ width: getColumnWidth('price') }} />
                  <col style={{ width: getColumnWidth('quantity') }} />
                  <col style={{ width: getColumnWidth('total') }} />
                  {showNotesColumn && (
                    <col style={{ width: getColumnWidth('notes') }} />
                  )}
                  <col style={{ width: getColumnWidth('actions') }} />
                </colgroup>

                <thead className="sticky top-0 z-10 bg-slate-50">
                  <tr>
                    <th scope="col" className={headerCellClass}>
                      <span className="flex w-full items-center justify-center">ت</span>
                      {renderResizeHandle('serial')}
                    </th>
                    <th scope="col" className={headerCellClass}>
                      <span className="flex w-full items-center justify-center">اسم المادة</span>
                      {renderResizeHandle('item')}
                    </th>
                    <th scope="col" className={headerCellClass}>
                      <span className="flex w-full items-center justify-center">التعبئة</span>
                      {renderResizeHandle('packaging')}
                    </th>
                    <th scope="col" className={headerCellClass}>
                      <span className="flex w-full items-center justify-center">السعر المفرد</span>
                      {renderResizeHandle('price')}
                    </th>
                    <th scope="col" className={headerCellClass}>
                      <span className="flex w-full items-center justify-center">الكمية</span>
                      {renderResizeHandle('quantity')}
                    </th>
                    <th scope="col" className={headerCellClass}>
                      <span className="flex w-full items-center justify-center">الإجمالي</span>
                      {renderResizeHandle('total')}
                    </th>
                    {showNotesColumn && (
                      <th scope="col" className={headerCellClass}>
                        <span className="flex w-full items-center justify-center">الملاحظات</span>
                        {renderResizeHandle('notes')}
                      </th>
                    )}
                    <th scope="col" className={headerCellClass}>
                      <span className="flex w-full items-center justify-center">الإجراءات</span>
                      {renderResizeHandle('actions')}
                    </th>
                  </tr>
                </thead>

                <tbody className="divide-y divide-slate-100 text-sm">
                  {cart.map((line, index) => {
                    // SQL Server BIT قد يصل من Go كـ boolean أو رقم أو نص حسب مسار التحويل.
                    const deletedValue = line?.is_deleted ?? line?.isDeleted ?? line?.item?.is_deleted;
                    const isDeletedItem =
                      deletedValue === true ||
                      deletedValue === 1 ||
                      (typeof deletedValue === 'string' &&
                        ['1', 'true'].includes(deletedValue.trim().toLowerCase()));

                    const availableStock = getAvailableStockForLine(line, cart);
                    const isOutOfStock =
                      !readOnly &&
                      availableStock !== null &&
                      (availableStock <= 0 || Number(line.qty) > availableStock);

                    return (
                      <tr
                        key={line.lineKey}
                        className={`align-middle transition-colors duration-150 ${
                          isDeletedItem
                            ? '[&>td]:border-rose-200 [&>td]:bg-rose-50 hover:[&>td]:bg-rose-100 text-rose-900'
                            : 'hover:bg-teal-50/40'
                        }`}
                      >
                        <td className={bodyCellClass}>
                          <span className={`mx-auto inline-flex h-8 w-8 items-center justify-center rounded-lg font-mono text-xs font-extrabold ${isDeletedItem ? 'bg-rose-200/80 text-rose-800' : 'bg-slate-100 text-slate-700'}`}>
                            {index + 1}
                          </span>
                        </td>

                        <td className={`${bodyCellClass} px-3 ${isDeletedItem ? 'bg-rose-100' : ''}`}>
                          <div className={`w-full whitespace-normal break-words text-center text-sm font-extrabold leading-6 ${isDeletedItem ? 'text-rose-900' : 'text-slate-800'}`}>
                            {line.itemName}
                          </div>
                          {isDeletedItem && (
                            <span className="mt-1 inline-block rounded-md border border-rose-300 bg-rose-100 px-2 py-0.5 text-[10px] font-extrabold text-rose-700">
                              مادة محذوفة من النظام
                            </span>
                          )}
                        </td>

                        <td className={bodyCellClass}>
                          <select
                            value={String(line.packagingId)}
                            disabled={readOnly}
                            onChange={(event) =>
                              changePackaging(line.lineKey, event.target.value)
                            }
                            className={`h-9 w-full min-w-0 cursor-pointer rounded-lg border px-2 text-center text-xs font-bold outline-none transition focus:ring-2 ${isDeletedItem ? 'border-rose-300 bg-rose-50 text-rose-800' : 'border-slate-200 bg-white text-slate-700 focus:border-teal-500'}`}
                            aria-label={`تعبئة ${line.itemName}`}
                          >
                            {line.packagings.map((pkg) => {
                              const id = pkg.id ?? pkg.packaging_id ?? pkg.tier_level;
                              return (
                                <option key={id} value={String(id)}>
                                  {pkg.unit_name || `التعبئة ${pkg.tier_level ?? ''}`}
                                </option>
                              );
                            })}
                          </select>
                        </td>

                        <td className={bodyCellClass}>
                         
  <input
    type="text"
    inputMode="none"
    readOnly
    value={formatMoney(line.price ?? 0)}
    onClick={(e) => {
      e.stopPropagation();
      if (!readOnly) openNumberPad(line, 'price');
    }}
    aria-label={`سعر ${line.itemName}`}
    title="اضغط لتعديل السعر"
    className="mx-auto block h-9 w-full min-w-[72px] max-w-[110px] cursor-pointer rounded-lg border border-slate-200 bg-slate-50 px-1.5 text-center font-mono text-sm font-bold text-slate-800 outline-none transition hover:border-blue-400 hover:bg-blue-50/40 focus:border-blue-500"
  />
</td>
                        

                        <td className={bodyCellClass}>
                          <div className="flex flex-col items-center justify-center">
                            <div className="flex items-center justify-center gap-1">
                              <button
                                type="button"
                                onClick={() =>
                                  updateQuantity(line.lineKey, Math.max(0.01, Number(line.qty) - 1))
                                }
                                disabled={readOnly}
                                className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:bg-rose-50 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-40"
                              >
                                <Minus className="h-3.5 w-3.5" />
                              </button>

                            <input
  type="text"
  inputMode="none"
  readOnly
  value={String(line.qty ?? '')}
  onClick={(e) => {
    e.stopPropagation();
    if (!readOnly) openNumberPad(line, 'quantity');
  }}
  title="اضغط لإدخال الكمية"
  className={`h-9 w-14 min-w-0 cursor-pointer rounded-lg border text-center font-mono text-sm font-bold outline-none transition focus:ring-2 ${
    isOutOfStock
      ? 'border-rose-500 bg-rose-50 text-rose-700'
      : 'border-slate-200 bg-white text-slate-800 hover:border-teal-400 focus:border-teal-500'
  }`}
/>

                              <button
                                type="button"
                                onClick={() =>
                                  updateQuantity(line.lineKey, Number(line.qty) + 1)
                                }
                                disabled={readOnly}
                                className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:bg-teal-50 hover:text-teal-700 disabled:cursor-not-allowed disabled:opacity-40"
                              >
                                <Plus className="h-3.5 w-3.5" />
                              </button>
                            </div>

                            {/* {isOutOfStock && (
                              <span className="mt-1 text-[10px] font-extrabold text-rose-600">
                                {`تنبيه: سيصبح الرصيد بالسالب (المتوفر ${formatMoney(Math.max(0, availableStock))})`}
                              </span>
                            )} */}
                          </div>
                        </td>

                        <td className={bodyCellClass}>
                          <div className="whitespace-normal break-all text-center font-mono text-sm font-extrabold text-teal-700">
                            {formatMoney(getLineTotal(line))}
                          </div>
                        </td>

{showNotesColumn && (
  <td className={bodyCellClass} style={{ width: getColumnWidth('notes') }}>
    <input
      type="text"
      value={getLineNotes(line)}
      onChange={(event) =>
        handleUpdateLineNotes(line.lineKey, event.target.value)
      }
      placeholder={readOnly ? '' : 'ملاحظة...'}
      readOnly={readOnly}
      className="mx-auto block h-9 w-24 rounded-lg border border-slate-200 bg-slate-50 px-2 text-center text-xs font-medium outline-none transition placeholder:text-slate-400 focus:border-teal-500 focus:bg-white focus:ring-2 focus:ring-teal-100"
      aria-label={`ملاحظات ${line.itemName}`}
    />
  </td>
)}

                        <td className={bodyCellClass}>
                          <div className="flex items-center justify-center gap-1">
                            <button
  type="button"
  disabled={readOnly}
onClick={() => {
  setSelectedLine(line);
  setIsItemDetailsOpen(true);
}}
  title="تفاصيل وتعديل المادة"
  aria-label={`تفاصيل ${line.itemName}`}
  className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:border-teal-200 hover:bg-teal-50 hover:text-teal-700"
>
  <Edit3 className="h-4 w-4" />
</button>

                            {!readOnly && (
                            <button
                              type="button"
                              onClick={() => removeCartLine(line.lineKey)}
                              className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-rose-100 bg-white text-rose-600 transition hover:bg-rose-50"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>


      {readOnly ? (
      <div className="shrink-0 border-t border-amber-300 bg-amber-50 p-3 sm:p-4">
        <div className="grid grid-cols-2 gap-2">
          <div className="min-w-0 rounded-xl border border-amber-200 bg-white px-2.5 py-2">
            <span className="block truncate text-[10px] font-bold text-slate-500">المجموع قبل الخصم</span>
            <strong className="mt-1 block truncate font-mono text-sm font-extrabold text-slate-800">{formatMoney(saleInfo?.subtotal ?? 0)} <small className="text-[9px]">د.ع</small></strong>
          </div>
          <div className="min-w-0 rounded-xl border border-amber-200 bg-white px-2.5 py-2">
            <span className="block truncate text-[10px] font-bold text-slate-500">الخصم</span>
            <strong className="mt-1 block truncate font-mono text-sm font-extrabold text-rose-600">{formatMoney(saleInfo?.discountTotal ?? 0)} <small className="text-[9px]">د.ع</small></strong>
          </div>
          <div className="min-w-0 rounded-xl border border-amber-300 bg-amber-100 px-2.5 py-2">
            <span className="block truncate text-[10px] font-bold text-amber-800">الصافي المباع</span>
            <strong className="mt-1 block truncate font-mono text-sm font-black text-amber-900">{formatMoney(saleInfo?.totalAmount ?? 0)} <small className="text-[9px]">د.ع</small></strong>
          </div>
          <div className="min-w-0 rounded-xl border border-amber-200 bg-white px-2.5 py-2">
            <span className="block truncate text-[10px] font-bold text-slate-500">المستلم / المتبقي</span>
            <strong className="mt-1 block truncate font-mono text-sm font-extrabold text-slate-800">{formatMoney(saleInfo?.amountReceived ?? 0)} / {formatMoney(saleInfo?.outstandingAmount ?? 0)}</strong>
          </div>
        </div>
        <button
          type="button"
          onClick={onCloseViewing}
          className="mt-2.5 inline-flex h-11 w-full items-center justify-center gap-1.5 rounded-xl border border-amber-400 bg-white text-xs font-extrabold text-amber-800 transition hover:bg-amber-100"
        >
          <X className="h-4 w-4" />
          إغلاق عرض الفاتورة والعودة للبيع
        </button>
      </div>
      ) : (
      <div className="shrink-0 border-t border-slate-200 bg-slate-50 p-3 sm:p-4">
  <div className="grid grid-cols-2 gap-2">
    <div className="min-w-0 rounded-xl border border-slate-200 bg-white px-2.5 py-2">
      <span className="block truncate text-[10px] font-bold text-slate-500">المجموع قبل الخصم</span>
      <strong className="mt-1 block truncate font-mono text-sm font-extrabold text-slate-800">
        {formatMoney(subtotal)} <small className="text-[9px]">د.ع</small>
      </strong>
    </div>

    <div className="min-w-0 rounded-xl border border-teal-200 bg-teal-50 px-2.5 py-2">
      <span className="block truncate text-[10px] font-bold text-teal-700">الصافي المطلوب</span>
      <strong className="mt-1 block truncate font-mono text-sm font-black text-teal-800">
        {formatMoney(finalNetAmount)} <small className="text-[9px]">د.ع</small>
      </strong>
    </div>
  </div>

<div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
    {/* الطلب السابق = رصيد الزبون قبل هذه الفاتورة فقط (للقراءة فقط، لا يتأثر بالسلة) */}
    <div className="flex min-w-0 items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2">
      <label htmlFor="totalOrderInput" className="shrink-0 text-xs font-extrabold text-slate-700">
        الطلب السابق:
      </label>
      <div className="flex min-w-0 items-center gap-1">
        <input
          id="totalOrderInput"
          type="text"
          readOnly
          tabIndex={-1}
          value={formatMoney(Number(previousBalance || 0))}
          className="h-9 w-24 min-w-0 cursor-default rounded-lg border border-slate-200 bg-slate-100 px-2 text-center font-mono text-xs font-black text-slate-800 outline-none"
        />
        <span className="shrink-0 rounded-lg border border-slate-200 bg-slate-100 px-2 py-2 text-[11px] font-extrabold text-slate-600">
          د.ع
        </span>
      </div>
    </div>

    {/* خصم الفاتورة */}
    <div className="flex min-w-0 items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2">
      <span className="shrink-0 text-xs font-extrabold text-slate-700">خصم الفاتورة:</span>
      <div className="flex min-w-0 items-center gap-1">
        <input
          type="number"
          min="0"
          step="any"
          max={invoiceDiscountType === 'percent' ? 100 : undefined}
          value={invoiceDiscountValue}
          onChange={(e) => setInvoiceDiscountValue(e.target.value)}
          placeholder={invoiceDiscountType === 'percent' ? '0 %' : '0'}
          className="h-9 w-20 min-w-0 rounded-lg border border-slate-200 bg-slate-50 px-2 text-center font-mono text-xs font-extrabold text-slate-800 outline-none transition focus:border-teal-500 focus:bg-white"
        />
        <div className="relative flex shrink-0 items-center">
          <select
            value={invoiceDiscountType}
            onChange={(e) => setInvoiceDiscountType(e.target.value)}
            className="h-9 cursor-pointer appearance-none rounded-lg border border-slate-200 bg-slate-100 pr-2 pl-5 text-[11px] font-extrabold text-slate-700 outline-none transition"
          >
            <option value="fixed">د.ع</option>
            <option value="percent">%</option>
          </select>
          <ChevronDown className="pointer-events-none absolute left-1 h-3.5 w-3.5 text-slate-500" />
        </div>
      </div>
    </div>
  </div>

<div className="mt-2.5 grid grid-cols-2 sm:grid-cols-3 gap-2">
    {/* زر بيع: يحفظ القائمة مباشرة بمبلغ واصل كامل بدون فتح موديل طريقة الدفع */}
    <button
      type="button"
      disabled={!cart.length || isSaving || busy}
      onClick={() => {
        if (typeof onCompleteSaleDirect === 'function') {
          onCompleteSaleDirect();
        } else if (typeof handleDirectSale === 'function') {
          handleDirectSale();
        } else if (typeof handleSaveSale === 'function') {
          handleSaveSale({ openPaymentModal: false });
        }
      }}
      className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-2 text-xs font-extrabold text-white shadow-md transition hover:bg-emerald-700 disabled:opacity-40"
    >
      <RotateCwSquareIcon className="h-4 w-4" />
      {isEditingSale ? 'حفظ التعديل' : 'بيع'}
    </button>

    {/* زر طريقة الدفع: متاح في البيع الجديد وفي التعديل لتحويل الفاتورة إلى آجل أو تعديل الدفع */}
    <button
      type="button"
      disabled={!cart.length || isSaving || busy}
      onClick={() => {
        if (typeof setPaymentOpen === 'function') setPaymentOpen(true);
      }}
      className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-2 text-xs font-extrabold text-sky-700 transition hover:bg-sky-100 disabled:opacity-40"
    >
      <CreditCard className="h-4 w-4" />
      {isEditingSale ? 'تعديل الدفع / آجل' : 'طريقة الدفع'}
    </button>

    {isEditingSale ? (
      <button
        type="button"
        disabled={busy}
        onClick={onDeleteSale}
        title="حذف الفاتورة نهائياً وإرجاع موادها للمخزن"
        className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50 px-2 text-xs font-extrabold text-rose-700 transition hover:bg-rose-100 disabled:opacity-40"
      >
        <Trash2 className="h-4 w-4" />
        حذف الفاتورة
      </button>
    ) : (
      <button
        type="button"
        disabled={!cart.length}
        onClick={handleClearCart}
        className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-white px-2 text-xs font-extrabold text-rose-600 transition hover:bg-rose-50 disabled:opacity-40"
      >
        <Trash2 className="h-4 w-4" />
        حذف الكل
      </button>
    )}
  </div>

  {isEditingSale && (
    <div className="mt-2">
      <button
        type="button"
        disabled={busy}
        onClick={onCancelEdit}
        title="الخروج من وضع التعديل بدون حفظ"
        className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-xs font-extrabold text-slate-700 transition hover:bg-slate-100 disabled:opacity-40"
      >
        <X className="h-4 w-4" />
        إلغاء التعديل والعودة بدون حفظ
      </button>
    </div>
  )}
  </div>

      )}
        </>
      )}


{/* مودل تعديل وتفاصيل المادة المنبثق */}
<ItemDetailsModal
  isOpen={isItemDetailsOpen}
  onClose={() => {
    setIsItemDetailsOpen(false);
    setSelectedLine(null);
  }}
  lineItem={selectedLine}
  onSaved={async () => {
    if (typeof onItemUpdated === 'function') await onItemUpdated();
    if (typeof showToast === 'function') showToast('تم تحديث بيانات المادة بنجاح.');
  }}
/>



<NumbersModal
  isOpen={Boolean(numberPad)}
  onClose={() => setNumberPad(null)}
  mode={numberPad?.mode || 'quantity'}
  title={numberPad?.mode === 'price' ? 'تعديل السعر المفرد' : 'إدخال الكمية'}
  subtitle={numberPad?.itemName}
  initialValue={numberPad?.initialValue}
  onConfirm={(newValue) => {
    if (!numberPad) return;
    if (numberPad.mode === 'price') {
      if (typeof updatePrice === 'function') updatePrice(numberPad.lineKey, newValue);
    } else {
      if (typeof updateQuantity === 'function') updateQuantity(numberPad.lineKey, newValue);
    }
  }}
/>
    </section>
  );
}