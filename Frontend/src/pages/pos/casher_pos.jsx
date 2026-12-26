import { usePageData } from '../constants/pageRefresh';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getStoredUser } from '../../api/session';
import { getItems, getItemByBarcode } from '../../api/items/itemapi';
import { getCategories } from '../../api/categoriesapi/categoriesapi';
import { getCustomers } from '../../api/customers/customersapi';
import { getWarehouses } from '../../api/warehouses/warehousesapi';
import { getSaleById, updateSale, deleteSale } from '../../api/cashersales/salesapi';
import { getCustomerBalance } from '../../api/cashersales/Customerbalanceapi';

import PosHeader from './components/PosHeader';
import PosItemsSection from './components/PosItemsSection';
import PosCartSection from './components/PosCartSection';
import PaymentModal from './PosModals/PaymentModal';
import SettingsModal from './PosModals/SettingsModal';
import ContextMenuModal from './PosModals/ContextMenuModal';
import CustomerSelectModal from './PosModals/CustomerSelectModal';
import ToastNotification from './PosModals/ToastNotification';
import DuplicateItemModal from './PosModals/DuplicateItemModal';
import BarcodeErrorModal from './PosModals/BarcodeErrorModal';

const POS_SETTINGS_KEY = 'matri-pos-settings';
const tabsStorageKey = () => 'matri-pos-active-tabs-v1:' + getStoredUser()?.id;

const DEFAULT_SETTINGS = {
  cardSize: 'medium',
  fontSize: 'medium',
  columns: 4,
  splitRatio: 58,
};

const numberValue = (value) => {
  if (value === null || value === undefined || value === '') return 0;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

const formatMoney = (value) =>
  new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(numberValue(value));

const isEnabled = (value) =>
  value === true || value === 1 || value === '1' || value === 'true';

const isItemActive = (item) =>
  item?.is_active === undefined ? true : isEnabled(item.is_active);

// معامل التعبئة الفعلي المخزن على سطر الفاتورة، مع الرجوع لبيانات التعبئة عند السطور الجديدة.
const getLineBaseFactor = (line) => {
  const snapshot = Number(line?.packagingFactor);
  if (snapshot > 0) return snapshot;
  const packaging = (Array.isArray(line?.packagings) ? line.packagings : []).find(
    (pkg) => String(pkg.id ?? pkg.packaging_id ?? pkg.tier_level) === String(line?.packagingId)
  );
  const factor = Number(packaging?.factor);
  return factor > 0 ? factor : 1;
};

const getItemCodes = (item) => {
  const codes = Array.isArray(item?.codes)
    ? item.codes.map((entry) => entry?.code_value).filter(Boolean)
    : [];
  if (item?.code) codes.unshift(item.code);
  return [...new Set(codes)];
};

const getDefaultPackaging = (item) => {
  const packagings = Array.isArray(item?.packagings) ? item.packagings : [];
  if (!packagings.length) return null;

  return packagings.find((pkg) => isEnabled(pkg?.is_default_sale))
    || packagings.find((pkg) => Number(pkg?.tier_level) === 1)
    || packagings[0];
};

const getSafeColor = (value) =>
  typeof value === 'string' && /^#[0-9a-f]{3,8}$/i.test(value.trim())
    ? value.trim()
    : '#0d9488';

const getCurrentStock = (item) => {
  if (!item) return null;

  // 1. فحص الحقول المباشرة المحتملة للمخزون الإجمالي
  const directValue = item.quantity
    ?? item.stock_quantity
    ?? item.available_quantity
    ?? item.current_stock
    ?? item.total_stock
    ?? item.qty;

  if (directValue !== null && directValue !== undefined && directValue !== '') {
    return numberValue(directValue);
  }

  // 2. إذا كان المخزون موزعاَ داخل التعبئات (مثلاً كل تعبئة لها رصيدها الخاص)
  if (Array.isArray(item.packagings) && item.packagings.length > 0) {
    const totalPkgStock = item.packagings.reduce((sum, pkg) => {
      const pkgQty = pkg.quantity ?? pkg.stock ?? pkg.available_qty ?? 0;
      return sum + numberValue(pkgQty);
    }, 0);
    
    if (totalPkgStock > 0) return totalPkgStock;
  }

  return null; // إذا لم يوجد أي حقل مخزون معروف
};

const roundAmount = value => Math.round(value * 10000) / 10000;
const lineGross = line => roundAmount(numberValue(line.price) * numberValue(line.qty));
const getLineTotal = line => roundAmount(Math.max(0, lineGross(line) - numberValue(line.discount)));

// بصمة محتوى تبويب تعديل فاتورة؛ اختلافها عن البصمة الأصلية = توجد تعديلات غير محفوظة
const getEditSignature = (tab) => JSON.stringify([
  String(tab?.source?.invoiceNumber ?? '').trim(),
  tab?.source?.invoiceDate ?? '',
  String(tab?.source?.invoiceDiscountValue ?? ''),
  tab?.source?.paymentMethod ?? '',
  numberValue(tab?.source?.amountReceived),
  tab?.customerId ?? null,
  (tab?.cart || []).map((l) => [
    l.saleLineId || 0, l.itemId, l.packagingId,
    numberValue(l.qty), numberValue(l.price), numberValue(l.discount), l.notes || '',
  ]),
]);



const getStoredSettings = () => {
  try {
    const stored = window.localStorage.getItem(POS_SETTINGS_KEY);
    return stored ? { ...DEFAULT_SETTINGS, ...JSON.parse(stored) } : DEFAULT_SETTINGS;
  } catch {
    return DEFAULT_SETTINGS;
  }
};

const getStoredTabs = () => {
  try {
    const stored = window.localStorage.getItem(tabsStorageKey());
    if (stored) {
      const parsed = JSON.parse(stored);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    // تجاهل
  }
  return [
    { id: 1, cart: [], customerId: 1 },
    { id: 2, cart: [], customerId: 1 },
    { id: 3, cart: [], customerId: 1 },
  ];
};

export default function CasherPos({ onClose, onCompleteSale, active = true }) {
  const [categories, setCategories] = useState([]);
  const [items, setItems] = useState([]);
  const [selectedCatID, setSelectedCatID] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const barcodeInputRef = useRef(null);
  const [tabs, setTabs] = useState(getStoredTabs);
  const [activeTabId, setActiveTabId] = useState(1);

  const activeTab = useMemo(() => {
    return tabs.find(t => t.id === activeTabId) || tabs[0];
  }, [tabs, activeTabId]);

  const cart = activeTab.cart;
  const selectedCustomerId = activeTab.customerId;

  const [toast, setToast] = useState(null);
  const [barcodeError, setBarcodeError] = useState(null); // 🚨 حالة خاصة لخطأ الباركود بوسط الشاشة
  const [settings, setSettings] = useState(getStoredSettings);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [contextMenu, setContextMenu] = useState(null);
  const [customerModalOpen, setCustomerModalOpen] = useState(false);

  const [duplicateConfirmModal, setDuplicateConfirmModal] = useState(null);

  const [paymentOpen, setPaymentOpen] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState('cash');
  const [amountReceived, setAmountReceived] = useState('');
  const [paymentError, setPaymentError] = useState('');
  const [submittingSale, setSubmittingSale] = useState(false);

  const [customers, setCustomers] = useState([]);
  const [customerBalance, setCustomerBalance] = useState(null); // رصيد حساب الزبون المختار (من دفتر الحساب)
  const [balanceRefreshKey, setBalanceRefreshKey] = useState(0); // يزيد بعد كل حفظ/حذف فاتورة لإعادة الجلب
  const [warehouseMeta, setWarehouseMeta] = useState([]); // بيانات المخازن (is_main) لتحديد الافتراضي
  const [warehouseMetaReady, setWarehouseMetaReady] = useState(false); // لا نختار الافتراضي قبل وصولها
  const [barcodeQuery, setBarcodeQuery] = useState('');

  const errorAudioRef = useRef(null);
  const toastTimerRef = useRef(null);

  const [selectedWarehouseId, setSelectedWarehouseId] = useState(null);
  const isViewingTab = activeTab?.mode === 'viewing';
  const isEditingSale = activeTab?.mode === 'editingSale';
  // فاتورة قديمة محفوظة بدون مخزن (0/null) لا يجوز أن تفلتر المواد، وإلا تختفي كل المواد
  const saleWarehouseId = Number(activeTab?.source?.warehouseId) > 0 ? Number(activeTab.source.warehouseId) : null;
  const activeWarehouseId = isEditingSale ? saleWarehouseId : selectedWarehouseId;



  // جلب رصيد حساب الزبون المختار. الزبون النقدي (id=1) وغير المحدد بلا حساب.
  usePageData(async (current, background) => {
    const customerId = Number(selectedCustomerId);
    if (!customerId || customerId <= 1) {
      setCustomerBalance(null);
      return undefined;
    }
    try {
      const res = await getCustomerBalance(customerId);
      if (current()) setCustomerBalance(res?.balance ?? null);
    } catch (error) {
      if (background) throw error;
      if (current()) setCustomerBalance(null);
    }
  }, [selectedCustomerId, balanceRefreshKey]);

  const [listNumber, setListNumber] = useState('');
  const [invoiceDate, setInvoiceDate] = useState(() => {
    const today = new Date();
    const year = today.getFullYear();
    const month = String(today.getMonth() + 1).padStart(2, '0');
    const day = String(today.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  });




  const [columnWidths, setColumnWidths] = useState({
    serial: 42,
    item: 190,
    packaging: 90,
    price: 100,
    quantity: 130,
    total: 100,
    notes: 105,
    actions: 95,
  });
  // أضف هذا السطر هنا لتحديد حالة عرض الملاحظات
  const showNotesColumn = (columnWidths?.notes ?? 105) > 0;

  // المواد المفلترة حسب المخزن المختار فقط (تُستخدم لحساب أعداد الأصناف)
const warehouseItems = useMemo(() => {
    if (activeWarehouseId === null || activeWarehouseId === undefined) return items;
    return items.filter(
      (item) => String(item?.warehouse_id ?? '') === String(activeWarehouseId)
    );
  }, [items, activeWarehouseId]);

  useEffect(() => {
    errorAudioRef.current = new Audio('/sounds/error_input.mp3');
    errorAudioRef.current.load();
  }, []);

  // إشعار عادي يختفي تلقائياً بعد ثانيتين
  const showToast = useCallback((message, type = 'success') => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }

    setToast({ message, type });

    toastTimerRef.current = setTimeout(() => {
      setToast(null);
    }, 2000);
  }, []);

  // ⌨️ اختصار F3
  useEffect(() => {
    if (!active) return;
    const handleGlobalKeyDown = (event) => {
      if (event.key === 'F3') {
        event.preventDefault();
        if (barcodeInputRef.current) {
          barcodeInputRef.current.focus();
          barcodeInputRef.current.select();
        }
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => {
      window.removeEventListener('keydown', handleGlobalKeyDown);
    };
  }, [active]);

  const playAlarmSound = () => {
    try {
      if (errorAudioRef.current) {
        errorAudioRef.current.pause();
        errorAudioRef.current.currentTime = 0;
        errorAudioRef.current.play().catch((err) => console.log(err));
      }
    } catch (e) {
      console.error(e);
    }
  };

  const stopAlarmSound = () => {
    try {
      if (errorAudioRef.current) {
        errorAudioRef.current.pause();
        errorAudioRef.current.currentTime = 0;
      }
    } catch (e) {
      console.error(e);
    }
  };

  useEffect(() => {
    try {
      // قوائم العرض (الفواتير القديمة) لا تُحفظ في التخزين المحلي
      window.localStorage.setItem(tabsStorageKey(), JSON.stringify(tabs.filter((t) => t.mode !== 'viewing' && t.mode !== 'editingSale')));
    } catch {
      // تجاهل
    }
  }, [tabs]);

  const activeTabRef = useRef(null);
  activeTabRef.current = activeTab;

  // حماية: لا يُسمح بفتح الدفع على قائمة مباعة معروضة
  useEffect(() => {
    if (isViewingTab && paymentOpen) setPaymentOpen(false);
  }, [isViewingTab, paymentOpen]);

  const updateActiveCart = useCallback((updater) => {
    // حماية: القائمة المباعة المفتوحة للعرض لا يمكن تعديلها
    if (activeTabRef.current?.mode === 'viewing') {
      showToast('هذه فاتورة مباعة للعرض فقط. افتح قائمة جديدة للبيع.', 'warning');
      return;
    }
    setTabs(currentTabs => currentTabs.map(tab => {
      if (tab.id === activeTabId) {
        const newCart = typeof updater === 'function' ? updater(tab.cart) : updater;
        return { ...tab, cart: newCart };
      }
      return tab;
    }));
  }, [activeTabId, showToast]);

  const setSelectedCustomerId = useCallback((newCustId) => {
    setTabs(currentTabs => currentTabs.map(tab => {
      if (tab.id === activeTabId) {
        return { ...tab, customerId: newCustId };
      }
      return tab;
    }));
  }, [activeTabId]);

  const handleAddTab = () => {
    if (tabs.length >= 5) return;
    const newId = Date.now();
    setTabs(prev => [...prev, { id: newId, cart: [], customerId: 1 }]);
    setActiveTabId(newId);
  };


  const resetSelectedCustomer = useCallback(() => {
  setTabs((currentTabs) =>
    currentTabs.map((tab) =>
      tab.id === activeTabId ? { ...tab, customerId: 1 } : tab
    )
  );
}, [activeTabId]);

  // فتح فاتورة محفوظة في تبويب مستقل للتعديل؛ لا يستبدل سلة البيع الحالية.
  const handleOpenSoldInvoice = async (summary) => {
    const existing = tabs.find(
      (t) => (t.mode === 'viewing' || t.mode === 'editingSale')
        && String(t.source?.saleId) === String(summary.id)
    );
    if (existing) {
      if (existing.mode !== 'editingSale') {
        setTabs((prev) => prev.map((t) => t.id === existing.id ? { ...t, mode: 'editingSale' } : t));
      }
      const existingLinesDiscount = (existing.cart || []).reduce(
        (sum, line) => sum + numberValue(line.discount), 0
      );
      const existingInvoiceDiscount = existing.source?.invoiceDiscountValue
        ?? String(Math.max(0, numberValue(existing.source?.discountTotal) - existingLinesDiscount));
      setInvoiceDiscountValue(String(existingInvoiceDiscount));
      setInvoiceDiscountType(existing.source?.invoiceDiscountType || 'fixed');
      setPaymentMethod(existing.source?.paymentMethod || 'cash');
      setAmountReceived(String(existing.source?.amountReceived ?? 0));
      setActiveTabId(existing.id);
      return true;
    }

    if (tabs.length >= 5) {
      showToast('الحد الأقصى 5 قوائم مفتوحة. أغلق قائمة ثم أعد المحاولة.', 'warning');
      return false;
    }

    try {
      const res = await getSaleById(summary.id);
      const sale = res?.sale;
      if (!sale) throw new Error('تعذر جلب تفاصيل الفاتورة.');

      const saleRows = Array.isArray(sale.items) ? sale.items : [];
      const restoreByItem = {};
      saleRows.forEach((row) => {
        const factor = Number(row.factor) > 0 ? Number(row.factor) : 1;
        const key = String(row.item_id);
        restoreByItem[key] = (restoreByItem[key] || 0) + numberValue(row.quantity) * factor;
      });

      const lines = saleRows.map((row) => {
        const liveItem = items.find((it) => String(it.id) === String(row.item_id));
        const livePackagings = Array.isArray(liveItem?.packagings) && liveItem.packagings.length
          ? liveItem.packagings
          : [{
              id: row.packaging_id,
              item_id: row.item_id,
              unit_name: row.unit_name || 'وحدة',
              factor: Number(row.factor) > 0 ? Number(row.factor) : 1,
              sell_price: row.unit_price,
            }];

        const baseStock = liveItem ? getCurrentStock(liveItem) : null;
        const effectiveStock = baseStock === null
          ? null
          : baseStock + (restoreByItem[String(row.item_id)] || 0);

        return {
          lineKey: `sold-${sale.id}-${row.id}`,
          saleLineId: row.id,
          itemId: row.item_id,
          warehouseId: liveItem?.warehouse_id || (Number(sale.warehouse_id) > 0 ? sale.warehouse_id : null),
          availableStock: effectiveStock,
          is_deleted: row.is_deleted ?? row.isDeleted ?? liveItem?.is_deleted ?? liveItem?.isDeleted ?? false,
          itemName: row.item_name || liveItem?.name || 'مادة محذوفة من النظام',
          packagings: livePackagings,
          packagingId: row.packaging_id,
          packagingFactor: Number(row.factor) > 0 ? Number(row.factor) : 1,
          originalPackagingId: row.packaging_id,
          originalPackagingFactor: Number(row.factor) > 0 ? Number(row.factor) : 1,
          unitName: row.unit_name || 'وحدة',
          price: numberValue(row.unit_price),
          qty: numberValue(row.quantity),
          discount: numberValue(row.discount),
          notes: row.notes || '',
        };
      });

      const linesDiscount = lines.reduce((sum, line) => sum + numberValue(line.discount), 0);
      const invoiceOnlyDiscount = Math.max(0, numberValue(sale.discount_total) - linesDiscount);
      const newId = Date.now();

      const newTab = {
        id: newId,
        mode: 'editingSale',
        cart: lines,
        customerId: sale.customer_id ?? null,
        source: {
          saleId: sale.id,
          customerId: sale.customer_id ?? null,
          invoiceNumber: sale.invoice_number,
          invoiceDate: sale.invoice_date,
          createdAt: sale.created_at,
          warehouseId: Number(sale.warehouse_id) > 0 ? sale.warehouse_id : null,
          paymentMethod: sale.payment_method,
          subtotal: sale.subtotal,
          discountTotal: sale.discount_total,
          totalAmount: sale.total_amount,
          amountReceived: sale.amount_received,
          outstandingAmount: sale.outstanding_amount,
          restoreByItem,
          invoiceDiscountValue: String(invoiceOnlyDiscount),
          invoiceDiscountType: 'fixed',
          returnToTabId: activeTabId,
        },
      };
      newTab.source.originalSignature = getEditSignature(newTab);
      setTabs((prev) => [...prev, newTab]);

      setInvoiceDiscountValue(String(invoiceOnlyDiscount));
      setInvoiceDiscountType('fixed');
      setPaymentMethod(sale.payment_method || 'cash');
      setAmountReceived(String(sale.amount_received ?? 0));
      setActiveTabId(newId);
      return true;
    } catch (error) {
      showToast(error?.message || 'تعذر فتح الفاتورة.', 'error');
      return false;
    }
  };

  // تصفير الحقول المشتركة (الخصم/الدفع) عند مغادرة تبويب فاتورة محفوظة
  const resetSaleFields = () => {
    setInvoiceDiscountValue('');
    setInvoiceDiscountType('fixed');
    setPaymentMethod('cash');
    setAmountReceived('');
    setPaymentError('');
    setPaymentOpen(false);
  };

  // إغلاق تبويب فاتورة محفوظة (عرض/تعديل) والعودة لوضع البيع الطبيعي
  const closeSavedSaleTab = (tabId) => {
    resetSaleFields();
    const remaining = tabs.filter((t) => t.id !== tabId);
    if (remaining.length === 0) {
      setTabs([{ id: tabId, cart: [], customerId: 1 }]);
      setActiveTabId(tabId);
      return;
    }
    setTabs(remaining);
    if (activeTabId === tabId) {
      const next = remaining.find((t) => !t.mode) || remaining[0];
      handleSwitchTab(next.id);
    }
  };

  const handleRemoveTab = (idToRemove) => {
    const target = tabs.find((t) => t.id === idToRemove);
    if (target?.mode === 'viewing' || target?.mode === 'editingSale') {
      if (target.mode === 'editingSale' && getEditSignature(target) !== target.source?.originalSignature) {
        const ok = window.confirm('لديك تعديلات غير محفوظة على هذه الفاتورة. إغلاقها سيتجاهل هذه التعديلات. هل تريد المتابعة؟');
        if (!ok) return;
      }
      closeSavedSaleTab(idToRemove);
      return;
    }
    if (tabs.length <= 1) return;
    const filtered = tabs.filter(t => t.id !== idToRemove);
    setTabs(filtered);
    if (activeTabId === idToRemove) {
      setActiveTabId((filtered.find((t) => t.mode !== 'viewing' && t.mode !== 'editingSale') || filtered[0]).id);
    }
  };

  const handleSwitchTab = (tabId) => {
    const target = tabs.find((tab) => tab.id === tabId);
    if (target?.mode === 'editingSale') {
      const lineDiscounts = (target.cart || []).reduce(
        (sum, line) => sum + numberValue(line.discount), 0
      );
      const invoiceDiscount = target.source?.invoiceDiscountValue
        ?? String(Math.max(0, numberValue(target.source?.discountTotal) - lineDiscounts));
      setInvoiceDiscountValue(String(invoiceDiscount));
      setInvoiceDiscountType(target.source?.invoiceDiscountType || 'fixed');
      setPaymentMethod(target.source?.paymentMethod || 'cash');
      setAmountReceived(String(target.source?.amountReceived ?? 0));
    }
    setActiveTabId(tabId);
  };

  const clearCart = () => {
    if (isViewingTab) return;
    updateActiveCart([]);
    showToast('تمت تصفير السلة بنجاح.', 'info');
  };

  const loadPosData = usePageData(async (current, background) => {
    try {
      if (!background) setLoading(true);
      const [catRes, itemRes, custRes] = await Promise.all([
        getCategories(),
        getItems(),
        getCustomers()
      ]);
      
      if (!current()) return;
      setLoadError('');
      if (catRes && catRes.categories) {
        const validCats = catRes.categories
          .filter(c => c.is_favorite === true || c.is_favorite === 1 || c.is_favorite === 'true')
          .sort((a, b) => (b.is_favorite === true) - (a.is_favorite === true));

        setCategories(validCats);
        setSelectedCatID((id) => {
          if (!background) return validCats[0]?.id ?? null;
          return validCats.some((cat) => String(cat.id) === String(id)) ? id : null;
        });
      }
      
      if (itemRes && itemRes.items) setItems(itemRes.items);
      if (custRes && custRes.customers) setCustomers(custRes.customers);

      // بيانات المخازن لمعرفة المخزن الرئيسي؛ فشلها لا يمنع تحميل الكاشير
      try {
        const whRes = await getWarehouses();
        if (!current()) return;
        const list = Array.isArray(whRes) ? whRes : (whRes?.warehouses || whRes?.data?.warehouses || []);
        setWarehouseMeta(Array.isArray(list) ? list : []);
      } catch (whErr) {
        if (background) throw whErr;
        console.error('تعذر جلب المخازن:', whErr);
      } finally {
        if (current()) setWarehouseMetaReady(true);
      }
    } catch (err) {
      if (!current()) return;
      if (background) throw err;
      console.error(err);
      setLoadError("فشل تحميل بيانات الكاشير من الخادم.");
    } finally {
      if (current()) setLoading(false);
    }
  }, []);

  // إعادة جلب المواد فقط (الأرصدة المحسوبة من الـ Backend) دون تغيير الصنف المختار أو شاشة التحميل
  const refreshItems = useCallback(async () => {
    try {
      const res = await getItems();
      if (res && res.items) setItems(res.items);
    } catch (err) {
      console.error('تعذر تحديث الأرصدة:', err);
    }
  }, []);

  // مزامنة أرصدة السطور الموجودة في كل التبويبات مع آخر أرصدة جاءت من الـ Backend
  useEffect(() => {
    if (!items.length) return;
    const byId = new Map(items.map((it) => [String(it.id), it]));
    setTabs((currentTabs) => currentTabs.map((tab) => tab.mode === 'viewing' ? tab : ({
      ...tab,
      cart: tab.cart.map((line) => {
        const fresh = byId.get(String(line.itemId));
        if (!fresh) return line;
        const actualStock = getCurrentStock(fresh);
        const invoiceCredit = tab.mode === 'editingSale'
          ? Number(tab.source?.restoreByItem?.[String(line.itemId)] || 0)
          : 0;
        return {
          ...line,
          availableStock: actualStock === null ? null : actualStock + invoiceCredit,
          packagings: Array.isArray(fresh.packagings) && fresh.packagings.length ? fresh.packagings : line.packagings,
        };
      }),
    })));
  }, [items]);

  useEffect(() => {
    try {
      window.localStorage.setItem(POS_SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // تجاهل
    }
  }, [settings]);

const visibleItems = useMemo(() => {
    const keyword = searchQuery.trim().toLocaleLowerCase();

    return items.filter((item) => {
      // 1. فلترة المخزن
      const matchesWarehouse = activeWarehouseId === null || activeWarehouseId === undefined
        || String(item?.warehouse_id ?? '') === String(activeWarehouseId);
      if (!matchesWarehouse) return false;

      // 2. فلترة الصنف
      const matchesCategory = selectedCatID === null
        || String(item?.category_id ?? '') === String(selectedCatID);
      if (!matchesCategory) return false;

      const isActiveItem = !(item?.is_active === 0 || item?.is_active === false || String(item?.is_active) === '0');
if (!isActiveItem) return false;
      const itemName = (item?.name || '').toLocaleLowerCase();
      const codes = getItemCodes(item).map((c) => c.toLocaleLowerCase());
      const packBarcodes = Array.isArray(item?.packagings)
        ? item.packagings.map((pkg) => pkg?.barcode?.toLocaleLowerCase()).filter(Boolean)
        : [];

      // 3. فلترة البحث (إن وجدت)
      if (keyword) {
        const queryWords = keyword.split(/\s+/);
        const nameWords = itemName.split(/\s+/);

        const directMatch = itemName.includes(keyword) || codes.includes(keyword) || packBarcodes.includes(keyword);
        if (directMatch) return true;

        return queryWords.every((qWord) =>
          nameWords.some((nWord) => nWord.startsWith(qWord)) || codes.some((c) => c.includes(qWord))
        );
      }

      // 4. إخفاء المواد غير المفضلة (is_favorite === 0) في العرض الافتراضي للأقسام
      const isFavoriteItem = !(item?.is_favorite === 0 || item?.is_favorite === false || String(item?.is_favorite) === '0');
      return isFavoriteItem;
    });
  }, [items, activeWarehouseId, selectedCatID, searchQuery]);

  const subtotal = useMemo(() => cart.reduce((sum, line) => roundAmount(sum + lineGross(line)), 0), [cart]);
  // 1. تعريف حالات خصم الفاتورة
  const [invoiceDiscountValue, setInvoiceDiscountValue] = useState('');
  const [invoiceDiscountType, setInvoiceDiscountType] = useState('fixed'); // 'fixed' | 'percent'

  // 2. حساب الخصم الإضافي والصافي النهائي بعد الخصم
  const itemsTotalBeforeInvoiceDiscount = useMemo(
    () => cart.reduce((sum, line) => roundAmount(sum + getLineTotal(line)), 0),
    [cart]
  );

  const invoiceDiscountAmount = useMemo(() => {
    const raw = Math.max(0, numberValue(invoiceDiscountValue));
    if (invoiceDiscountType === 'percent') {
      return Math.min(itemsTotalBeforeInvoiceDiscount, (itemsTotalBeforeInvoiceDiscount * Math.min(raw, 100)) / 100);
    }
    return Math.min(itemsTotalBeforeInvoiceDiscount, raw);
  }, [invoiceDiscountValue, invoiceDiscountType, itemsTotalBeforeInvoiceDiscount]);

  const discountTotal = useMemo(() => {
    const linesDiscount = cart.reduce(
      (sum, line) => sum + Math.min(numberValue(line.discount), lineGross(line)),
      0
    );
    return roundAmount(linesDiscount + invoiceDiscountAmount);
  }, [cart, invoiceDiscountAmount]);

  // هذا هو الصافي النهائي الذي سيذهب لـ PaymentModal و completeSale
  const totalAmount = roundAmount(Math.max(0, subtotal - discountTotal));
  // const totalAmount = useMemo(() => cart.reduce((sum, line) => sum + getLineTotal(line), 0), [cart]);
  const totalQuantity = useMemo(() => cart.reduce((sum, line) => sum + numberValue(line.qty), 0), [cart]);

// confirmDuplicate=true فقط عند الاختيار اليدوي من قسم المواد: إن كانت المادة مضافة يظهر سؤال
  // (زيادة العدد أم سطر جديد). الباركود والإضافات البرمجية الأخرى تزيد الكمية بصمت.
  const addToCart = useCallback((item, specifiedPackaging = null, forceNewRow = false, confirmDuplicate = false) => {
    const packaging = specifiedPackaging || getDefaultPackaging(item);

    if (!packaging) {
      showToast('لا توجد تعبئات معرفة لهذه المادة.', 'error');
      playAlarmSound();
      return;
    }

    const packagingId = packaging.id ?? packaging.packaging_id ?? packaging.tier_level;
    const lineKey = `${item.id}-${packagingId}`;

    if (confirmDuplicate && !forceNewRow) {
      const existingLine = cart.find((line) => line.lineKey === lineKey);
      if (existingLine) {
        if (isViewingTab) {
          showToast('هذه فاتورة مباعة للعرض فقط. افتح قائمة جديدة للبيع.', 'warning');
          return;
        }
        setDuplicateConfirmModal({ item, packaging, lineKey, existingQty: existingLine.qty });
        return;
      }
    }

    updateActiveCart((current) => {
      const existingLineIndex = current.findIndex((line) => line.lineKey === lineKey);

      // مادة موجودة (باركود أو إضافة برمجية): زيادة الكمية بصمت
      if (existingLineIndex !== -1 && !forceNewRow) {
        return current.map((line, idx) =>
          idx === existingLineIndex
            ? { ...line, qty: numberValue(line.qty) + 1 }
            : line
        );
      }

      const finalLineKey = forceNewRow && existingLineIndex !== -1 ? `${lineKey}-${Date.now()}` : lineKey;

      return [...current, {
        lineKey: finalLineKey,
        itemId: item.id,
        warehouseId: selectedWarehouseId ?? item.warehouse_id,
        availableStock: getCurrentStock(item) === null
          ? null
          : getCurrentStock(item) + (isEditingSale ? Number(activeTab.source?.restoreByItem?.[String(item.id)] || 0) : 0),
        is_deleted: item.is_deleted,
        itemName: item.name || 'مادة بدون اسم',
        packagings: Array.isArray(item.packagings) ? item.packagings : [packaging],
        packagingId,
        packagingFactor: Number(packaging.factor) > 0 ? Number(packaging.factor) : 1,
        packaging,
        unitName: packaging.unit_name || 'قطعة',
        price: numberValue(packaging.sell_price),
        qty: 1,
        discount: 0,
      }];
    });
  }, [showToast, updateActiveCart, cart, isViewingTab, isEditingSale, activeTab, selectedWarehouseId]);

  const confirmIncreaseQuantity = () => {
    if (!duplicateConfirmModal) return;
    const { lineKey } = duplicateConfirmModal;

    updateActiveCart((current) => current.map((line) =>
      line.lineKey === lineKey ? { ...line, qty: numberValue(line.qty) + 1 } : line
    ));
    showToast('تم زيادة كمية المادة بنجاح.');
    setDuplicateConfirmModal(null);
  };

  const confirmAddNewRow = () => {
    if (!duplicateConfirmModal) return;
    const { item, packaging } = duplicateConfirmModal;
    addToCart(item, packaging, true);
    showToast('تمت إضافة المادة في سطر جديد.');
    setDuplicateConfirmModal(null);
  };

  const processBarcode = (query) => {
    if (!query) return;

    let matchedItem = null;
    let matchedPackaging = null;

    for (const item of items) {
      if (!isItemActive(item)) continue;

      if (Array.isArray(item.packagings)) {
        const foundPkg = item.packagings.find(pkg => 
          String(pkg?.barcode ?? '').trim() === query
        );
        if (foundPkg) {
          matchedItem = item;
          matchedPackaging = foundPkg;
          break;
        }
      }

      const codes = getItemCodes(item);
      if (codes.includes(query)) {
        matchedItem = item;
        matchedPackaging = getDefaultPackaging(item);
        break;
      }
    }

    if (!matchedItem) {
      getItemByBarcode(query)
        .then((response) => {
          const foundPackaging = response?.packaging
            || (Array.isArray(response?.packagings) ? response.packagings[0] : null);
          const foundItemId = foundPackaging?.item_id ?? response?.item_id;

          const foundItem = items.find((item) => String(item.id) === String(foundItemId));
          if (foundItem && isItemActive(foundItem)) {
            const pkgToUse = foundPackaging
              ? (foundItem.packagings?.find((pkg) =>
                  String(pkg.id) === String(foundPackaging.id)
                  || String(pkg?.barcode) === String(foundPackaging?.barcode)
                ) || foundPackaging)
              : getDefaultPackaging(foundItem);

            addToCart(foundItem, pkgToUse);
            setBarcodeQuery('');
          } else {
            playAlarmSound();
            setBarcodeError({ message: ' لم يتم العثور على المادة أو الباركود المدخل! ⚠️' });
            setBarcodeQuery('');
          }
        })
        .catch(() => {
          playAlarmSound();
          setBarcodeError({ message: ' لم يتم العثور على المادة أو الباركود المدخل! ⚠️' });
          setBarcodeQuery('');
        });
      return;
    }

    if (matchedItem && isItemActive(matchedItem)) {
      addToCart(matchedItem, matchedPackaging);
      setBarcodeQuery('');
    } else {
      playAlarmSound();
      setBarcodeError({ message: ' لم يتم العثور على المادة أو الباركود المدخل! ⚠️' });
      setBarcodeQuery('');
    }
  };

  const handleBarcodeInputChange = (e) => {
    const value = e.target.value;
    setBarcodeQuery(value);
    if (value.trim().length >= 8) {
      processBarcode(value.trim());
    }
  };

  const handleBarcodeKeyDown = (event) => {
    if (event.key === 'Enter') {
      const query = barcodeQuery.trim();
      if (query) {
        processBarcode(query);
      }
    }
  };

  const changePackaging = (lineKey, nextPackagingId) => {
    updateActiveCart((current) => {
      const selectedLine = current.find((line) => line.lineKey === lineKey);
      if (!selectedLine) return current;

      const nextPackaging = selectedLine.packagings.find((pkg) =>
        String(pkg.id ?? pkg.packaging_id ?? pkg.tier_level) === String(nextPackagingId)
      );
      if (!nextPackaging) return current;

      const nextId = nextPackaging.id ?? nextPackaging.packaging_id ?? nextPackaging.tier_level;
      const nextLineKey = `${selectedLine.itemId}-${nextId}`;

      return current.map((line) => line.lineKey === lineKey ? {
        ...line,
        lineKey: nextLineKey,
        packagingId: nextId,
        packagingFactor: selectedLine.saleLineId
          && String(nextId) === String(selectedLine.originalPackagingId)
          ? Number(selectedLine.originalPackagingFactor) || 1
          : (Number(nextPackaging.factor) > 0 ? Number(nextPackaging.factor) : 1),
        packaging: nextPackaging,
        unitName: nextPackaging.unit_name || 'قطعة',
        price: numberValue(nextPackaging.sell_price),
      } : line);
    });
  };

  const updateQuantity = (lineKey, value) => {
    const nextQty = numberValue(value);
    if (!Number.isFinite(nextQty) || nextQty <= 0) return;

    updateActiveCart((current) =>
      current.map((line) => {
        if (line.lineKey !== lineKey) return line;
        const maxDiscount = numberValue(line.price) * nextQty;
        return {
          ...line,
          qty: nextQty,
          discount: Math.min(numberValue(line.discount), maxDiscount),
        };
      })
    );
  };

  const updatePrice = (lineKey, value) => {
    // السماح بمسح الحقل مؤقتاً أثناء الكتابة دون كسر السطر
    if (value === '') {
      updateActiveCart((current) =>
        current.map((line) =>
          line.lineKey === lineKey ? { ...line, price: '' } : line
        )
      );
      return;
    }

    const nextPrice = Math.max(0, numberValue(value));
    updateActiveCart((current) =>
      current.map((line) => {
        if (line.lineKey !== lineKey) return line;
        const maxDiscount = nextPrice * numberValue(line.qty);
        return {
          ...line,
          price: nextPrice,
          discount: Math.min(numberValue(line.discount), maxDiscount),
        };
      })
    );
  };

  const updateDiscount = (lineKey, value) => {
    const nextDiscount = Math.max(0, numberValue(value));
    updateActiveCart((current) => current.map((line) => {
      if (line.lineKey !== lineKey) return line;
      const maxDiscount = numberValue(line.price) * numberValue(line.qty);
      return { ...line, discount: Math.min(nextDiscount, maxDiscount) };
    }));
  };

  const removeCartLine = (lineKey) => {
    updateActiveCart((current) => current.filter((line) => line.lineKey !== lineKey));
  };

 const updateLineNotes = (lineKey, value) => {
    updateActiveCart((current) => current.map((line) =>
      line.lineKey === lineKey ? { ...line, notes: value } : line
    ));
  };

  const openContextMenu = (event, item) => {
    event.preventDefault();
    const menuWidth = 310;
    const menuHeight = 300;
    setContextMenu({
      item,
      x: Math.max(12, Math.min(event.clientX, window.innerWidth - menuWidth - 12)),
      y: Math.max(12, Math.min(event.clientY, window.innerHeight - menuHeight - 12)),
    });
  };

  const patchSetting = (key, value) => {
    setSettings((current) => ({ ...current, [key]: value }));
  };

  const receivedAmount = Math.max(0, numberValue(amountReceived));
  const remainingAmount = Math.max(0, totalAmount - receivedAmount);
  const changeAmount = Math.max(0, receivedAmount - totalAmount);

  const selectedCustomer = useMemo(
    () => customers.find((c) => Number(c.id) === Number(selectedCustomerId)) || null,
    [customers, selectedCustomerId]
  );

  const isCashCustomer = !selectedCustomerId || Number(selectedCustomerId) === 1;

  const isPermanentCustomer = useMemo(
    () => Boolean(selectedCustomer && Number(selectedCustomer.id) !== 1 && isEnabled(selectedCustomer.is_permanent)),
    [selectedCustomer]
  );

  // رصيد الزبون الفعلي من دفتر الحسابات
  const accountBalance = customerBalance?.has_account ? numberValue(customerBalance.current_balance) : 0;

  // هل تم تغيير الزبون في فاتورة قيد التعديل؟
  const isCustomerChangedInEdit = Boolean(
    isEditingSale && String(activeTab.source?.customerId ?? '') !== String(selectedCustomerId ?? '')
  );

  const previousCustomerName = useMemo(() => {
    if (!isEditingSale || !activeTab.source?.customerId) return '';
    const oldCust = customers.find((c) => Number(c.id) === Number(activeTab.source.customerId));
    return oldCust?.name || `زبون #${activeTab.source.customerId}`;
  }, [isEditingSale, activeTab.source?.customerId, customers]);

  // الرصيد السابق قبل هذه الفاتورة:
  // إذا كان نفس الزبون في فاتورة قيد التعديل، نستبعد الأثر الصافي القديم للفاتورة (total - received) من رصيده الحالي
  const previousBalance = useMemo(() => {
    if (!isPermanentCustomer) return 0;
    if (isEditingSale && !isCustomerChangedInEdit) {
      const oldNetEffect = numberValue(activeTab.source?.totalAmount) - numberValue(activeTab.source?.amountReceived);
      return accountBalance - oldNetEffect;
    }
    return accountBalance;
  }, [isPermanentCustomer, isEditingSale, isCustomerChangedInEdit, accountBalance, activeTab.source]);

  // ضبط المبلغ المستلم الافتراضي عند فتح نافذة الدفع لزبون غير دائمي إذا كان أقل من الفاتورة


  // الدالة الموحدة لحفظ الفاتورة (جديدة / تعديل / بيع مباشر / دفع من الموديل)
  const executeSaveSale = async (overrideOptions = {}) => {
    if (!cart.length || isViewingTab || submittingSale) return;

    if (cart.some((line) => numberValue(line.qty) <= 0)) {
      setPaymentError('كمية إحدى المواد غير صحيحة.');
      return;
    }

    if (isEditingSale) {
      const number = String(activeTab.source?.invoiceNumber ?? '').trim();
      if (!number) {
        setPaymentError('رقم الفاتورة مطلوب.');
        return;
      }
      if (number.length > 50) {
        setPaymentError('رقم الفاتورة يجب ألا يتجاوز 50 حرفاً.');
        return;
      }
      if (!activeTab.source?.invoiceDate) {
        setPaymentError('تاريخ الفاتورة مطلوب.');
        return;
      }
    }

    const effectiveMethod = overrideOptions.paymentMethod ?? paymentMethod;
    const rawInput = overrideOptions.amountReceived !== undefined ? overrideOptions.amountReceived : amountReceived;
    const numericReceived = Number(rawInput);

    if (String(rawInput).trim() === '' || !Number.isFinite(numericReceived) || numericReceived < 0) {
      setPaymentError('يرجى إدخال مبلغ صحيح غير سالب.');
      return;
    }

const effectiveReceived = Math.max(0, numericReceived);
    const effectiveRemaining = Math.max(0, totalAmount - effectiveReceived);
    const convertCustomer = Boolean(overrideOptions.convertToPermanent);

    // إذا كان هناك متبقي على زبون غير دائم ولم يُؤكَّد التحويل بعد، نطلب التأكيد داخل الموديل
    if (effectiveRemaining > 0.0001 && !isPermanentCustomer) {
      if (isCashCustomer) {
        setPaymentError('لا يمكن تسجيل مبلغ متبقٍ (آجل) للزبون النقدي. اختر زبوناً أو استلم كامل المبلغ.');
        return;
      }
      if (!convertCustomer) {
        return;
      }
    
    }

    if (!isEditingSale && typeof onCompleteSale !== 'function') {
      setPaymentError('لم يتم ربط واجهة الدفع بعد بمسار حفظ الفواتير.');
      return;
    }

    const invoicePayload = {
      invoice_number: isEditingSale
        ? (activeTab.source?.invoiceNumber ?? '')
        : String(listNumber ?? '').trim(),
      invoice_date: isEditingSale ? activeTab.source?.invoiceDate : invoiceDate,
      warehouse_id: isEditingSale
        ? (saleWarehouseId ?? cart[0]?.warehouseId ?? null)
        : (selectedWarehouseId ?? cart[0]?.warehouseId ?? null),
      customer_id: selectedCustomerId,
      convert_to_permanent: convertCustomer,
      payment_method: effectiveMethod,
      total_amount: totalAmount,
      subtotal,
      discount_total: discountTotal,
      amount_received: effectiveReceived,
      outstanding_amount: effectiveRemaining,
      notes: null,
      items: cart.map((line) => ({
        sale_item_id: line.saleLineId || 0,
        item_id: line.itemId,
        warehouse_id: line.warehouseId ?? selectedWarehouseId ?? null,
        packaging_id: line.packagingId,
        quantity: numberValue(line.qty),
        unit_price: numberValue(line.price),
        discount: numberValue(line.discount),
        line_total: getLineTotal(line),
        notes: line.notes || null,
      })),
    };

    try {
      setSubmittingSale(true);
      setPaymentError('');

      const response = isEditingSale
        ? await updateSale(activeTab.source.saleId, invoicePayload)
        : await onCompleteSale(invoicePayload);

      if (response?.success === false) {
        throw new Error(response?.message || 'رفض الخادم حفظ الفاتورة.');
      }

      if (convertCustomer && selectedCustomerId) {
        setCustomers((prev) =>
          prev.map((c) => (Number(c.id) === Number(selectedCustomerId) ? { ...c, is_permanent: 1 } : c))
        );
      }

      setPaymentOpen(false);
      setBalanceRefreshKey((k) => k + 1);
      updateActiveCart([]);
      resetSelectedCustomer();
      setListNumber('');
      setAmountReceived('');
      setPaymentError('');

      if (isEditingSale) {
        setTabs((currentTabs) => currentTabs.map((tab) =>
          tab.id === activeTabId ? { id: tab.id, cart: [], customerId: 1 } : tab
        ));
        setInvoiceDiscountValue('');
        setInvoiceDiscountType('fixed');
        const today = new Date();
        setInvoiceDate(`${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`);
        setPaymentMethod('cash');
        showToast('تم حفظ تعديلات الفاتورة وتسوية المخزون وحساب الزبون بنجاح.');
        await refreshItems();
      } else {
        const savedNo = response?.invoice_no ? ` رقم (${response.invoice_no})` : '';
        showToast(`تم حفظ الفاتورة${savedNo} بنجاح.`);
        await refreshItems();
      }
    } catch (error) {
      const msg = error?.message || 'تعذر حفظ الفاتورة.';
      setPaymentError(msg);
      if (!paymentOpen) showToast(msg, 'error');
    } finally {
      setSubmittingSale(false);
    }
  };

  // حفظ مباشر بدون فتح موديل الدفع (مدفوعة بالكامل نقداً)
  const handleCompleteSaleDirect = async () => {
    if (!cart.length || isViewingTab || submittingSale) return;
    setPaymentMethod('cash');
    setAmountReceived(String(totalAmount));
    await executeSaveSale({
      paymentMethod: 'cash',
      amountReceived: totalAmount,
      convertToPermanent: false,
    });
  };

  // حذف الفاتورة مع توضيح الأثر المخزني والمحاسبي
  const handleDeleteSale = async () => {
    if (!isEditingSale || submittingSale) return;
    const info = activeTab.source;
    const hasCustomerEffect = info?.customerId && Number(info.customerId) > 1;
    const ok = window.confirm(
      `سيتم حذف الفاتورة رقم ${info?.invoiceNumber} نهائياً وإرجاع كل موادها إلى المخزن` +
      (hasCustomerEffect ? `، وإسقاط أثرها المالي (الدين/الدفعة) من دفتر حساب الزبون.` : `.`) +
      `\n\nهل أنت متأكد من المتابعة؟`
    );
    if (!ok) return;
    try {
      setSubmittingSale(true);
      const res = await deleteSale(info.saleId);
      if (res?.success === false) throw new Error(res?.message || 'رفض الخادم حذف الفاتورة.');
      closeSavedSaleTab(activeTab.id);
      setBalanceRefreshKey((k) => k + 1);
      showToast('تم حذف الفاتورة وإرجاع موادها وإلغاء أثرها المالي من حساب الزبون.');
      await refreshItems();
    } catch (error) {
      showToast(error?.message || 'تعذر حذف الفاتورة.', 'error');
    } finally {
      setSubmittingSale(false);
    }
  };































const completeSale = async () => {
    if (!cart.length || isViewingTab) return;
    if (submittingSale) return;

    if (cart.some((line) => numberValue(line.qty) <= 0)) {
      setPaymentError('كمية إحدى المواد غير صحيحة.');
      return;
    }
    if (isEditingSale) {
      const number = String(activeTab.source?.invoiceNumber ?? '').trim();
      if (!number) {
        setPaymentError('رقم الفاتورة مطلوب.');
        return;
      }
      if (number.length > 50) {
        setPaymentError('رقم الفاتورة يجب ألا يتجاوز 50 حرفاً.');
        return;
      }
      if (!activeTab.source?.invoiceDate) {
        setPaymentError('تاريخ الفاتورة مطلوب.');
        return;
      }
    }

    if (amountReceived.trim() === '' || !Number.isFinite(Number(amountReceived)) || Number(amountReceived) < 0) {
      setPaymentError('يرجى إدخال مبلغ صحيح غير سالب.');
      return;
    }

    if (!isEditingSale && typeof onCompleteSale !== 'function') {
      setPaymentError('لم يتم ربط واجهة الدفع بعد بمسار حفظ الفواتير.');
      return;
    }

    const invoicePayload = {
     invoice_number: isEditingSale
        ? (activeTab.source?.invoiceNumber ?? '')
        : String(listNumber ?? '').trim(),
      invoice_date: isEditingSale ? activeTab.source?.invoiceDate : invoiceDate,
      // عند "كل المخازن" لا نحفظ 0: نأخذ مخزن أول مادة حتى تظهر الفاتورة لمستخدمي هذا المخزن
      warehouse_id: isEditingSale
        ? (saleWarehouseId ?? cart[0]?.warehouseId ?? null)
        : (selectedWarehouseId ?? cart[0]?.warehouseId ?? null),
      customer_id: selectedCustomerId,
      payment_method: paymentMethod,
      total_amount: totalAmount,
      subtotal,
      discount_total: discountTotal,
      amount_received: receivedAmount,
      outstanding_amount: remainingAmount,
      notes: null,
      items: cart.map((line) => ({
        sale_item_id: line.saleLineId || 0,
        item_id: line.itemId,
        warehouse_id: line.warehouseId ?? selectedWarehouseId ?? null,
        packaging_id: line.packagingId,
        quantity: numberValue(line.qty),
        unit_price: numberValue(line.price),
        discount: numberValue(line.discount),
        line_total: getLineTotal(line),
        notes: line.notes || null,
      })),
    };

    try {
      setSubmittingSale(true);
      setPaymentError('');

      const response = isEditingSale
        ? await updateSale(activeTab.source.saleId, invoicePayload)
        : await onCompleteSale(invoicePayload);

      if (response?.success === false) {
        throw new Error(response?.message || 'رفض الخادم حفظ الفاتورة.');
      }

      setPaymentOpen(false);
      setBalanceRefreshKey((k) => k + 1);
      updateActiveCart([]);
resetSelectedCustomer();
setListNumber('');
setAmountReceived('');
      setPaymentError('');

      if (isEditingSale) {
        // بعد نجاح تعديل الفاتورة، حوّل تبويب التعديل نفسه إلى قائمة بيع جديدة وفارغة.
        // هذا يمنع بقاء بيانات الفاتورة القديمة أو استمرار التبويب بوضع editingSale.
        setTabs((currentTabs) => currentTabs.map((tab) => {
          if (tab.id !== activeTabId) return tab;
          return {
            id: tab.id,
            cart: [],
            customerId: 1,
          };
        }));

        // إعادة الحقول العامة إلى حالة قائمة جديدة.
        setInvoiceDiscountValue('');
        setInvoiceDiscountType('fixed');
        setListNumber('');
        setInvoiceDate(() => {
          const today = new Date();
          const year = today.getFullYear();
          const month = String(today.getMonth() + 1).padStart(2, '0');
          const day = String(today.getDate()).padStart(2, '0');
          return `${year}-${month}-${day}`;
        });
        setPaymentMethod('cash');
        setAmountReceived('');

        showToast('تم حفظ تعديلات الفاتورة وتسوية فرق المخزون بنجاح. أصبحت القائمة جاهزة لبيع جديد.');
        await refreshItems();
     } else {
        updateActiveCart([]);
        setListNumber('');
        setAmountReceived('');
        const savedNo = response?.invoice_no ? ` رقم (${response.invoice_no})` : '';
        showToast(`تم حفظ الفاتورة${savedNo} وإرسالها إلى الخادم بنجاح.`);
        await refreshItems();
      }
    } catch (error) {
      setPaymentError(error?.message || 'تعذر حفظ الفاتورة.');
    } finally {
      setSubmittingSale(false);
    }
  };

  const gridColumnsClass = {
    3: 'grid-cols-2 sm:grid-cols-3',
    4: 'grid-cols-2 sm:grid-cols-3 xl:grid-cols-4',
    5: 'grid-cols-2 sm:grid-cols-3 xl:grid-cols-5',
  }[settings.columns] || 'grid-cols-2 sm:grid-cols-3 xl:grid-cols-4';

  const cardSizeClass = {
    small: 'min-h-[104px] p-3',
    medium: 'min-h-[132px] p-4',
    large: 'min-h-[158px] p-5',
  }[settings.cardSize] || 'min-h-[132px] p-4';

  const fontSizeClass = {
    small: 'text-[11px]',
    medium: 'text-sm',
    large: 'text-base',
  }[settings.fontSize] || 'text-sm';








// استخلاص المخازن الفريدة المتاحة للمستخدم
const userWarehouses = useMemo(() => {
  const map = new Map();
  items.forEach((item) => {
    if (item?.warehouse_id && item?.warehouse_name) {
      const meta = warehouseMeta.find((w) => Number(w.id) === Number(item.warehouse_id));
      map.set(Number(item.warehouse_id), {
        id: Number(item.warehouse_id),
        name: item.warehouse_name,
        is_main: isEnabled(meta?.is_main),
      });
    }
  });
  // المخزن الرئيسي أولاً
  return Array.from(map.values()).sort((a, b) => Number(b.is_main) - Number(a.is_main));
}, [items, warehouseMeta]);

// إذا كان لدى المستخدم مخزن واحد فقط، يتم تحديده تلقائياً
// لا يوجد خيار "كل المخازن": يُحدد دائماً مخزن واحد، والافتراضي هو المخزن الرئيسي (is_main) وإلا أول مخزن
useEffect(() => {
  if (!userWarehouses.length || !warehouseMetaReady) return;
  const stillValid = selectedWarehouseId !== null
    && userWarehouses.some((w) => w.id === Number(selectedWarehouseId));
  if (!stillValid) {
    setSelectedWarehouseId((userWarehouses.find((w) => w.is_main) || userWarehouses[0]).id);
  }
}, [userWarehouses, selectedWarehouseId, warehouseMetaReady]);

  return (
    <div className="pos-root fixed inset-0 z-[100] flex h-[100dvh] flex-col overflow-hidden bg-slate-100 text-slate-800" dir="rtl">
      <style>{`
        .pos-layout { display: grid; min-height: 0; flex: 1; gap: 12px; padding: 12px; }
        @media (max-width: 1023px) {
          .pos-layout { grid-template-columns: minmax(0, 1fr) !important; grid-template-rows: minmax(280px, 1.1fr) minmax(320px, 1fr); overflow-y: auto; }
          .pos-panel { min-height: 280px; }
        }
      `}</style>

      <PosHeader 
        tabs={tabs}
        activeTabId={activeTabId}
        onSwitchTab={handleSwitchTab}
        onAddTab={handleAddTab}
        onRemoveTab={handleRemoveTab}
        onOpenSettings={() => setSettingsOpen(true)} 
        onClose={onClose} 
      />

      <main
        className="pos-layout"
        style={{ gridTemplateColumns: `${settings.splitRatio}fr ${100 - settings.splitRatio}fr` }}
      >
        <PosItemsSection
          searchQuery={searchQuery}
          setSearchQuery={setSearchQuery}
          barcodeQuery={barcodeQuery}
          setBarcodeQuery={setBarcodeQuery}
          handleBarcodeInputChange={handleBarcodeInputChange}
          handleBarcodeKeyDown={handleBarcodeKeyDown}
          categories={categories}
          selectedCatID={selectedCatID}
          setSelectedCatID={setSelectedCatID}
          items={warehouseItems}
          visibleItems={visibleItems}
          loading={loading}
          loadError={loadError}
          loadPosData={loadPosData}
          addToCart={addToCart}
          openContextMenu={openContextMenu}
          gridColumnsClass={gridColumnsClass}
          cardSizeClass={cardSizeClass}
          fontSizeClass={fontSizeClass}
          getSafeColor={getSafeColor}
          getItemCodes={getItemCodes}
          barcodeInputRef={barcodeInputRef}


        />

       












<PosCartSection
          isPermanentCustomer={isPermanentCustomer}
          isCashCustomer={isCashCustomer}
          isCustomerChangedInEdit={isCustomerChangedInEdit}
          previousCustomerName={previousCustomerName}
          onResetCustomer={resetSelectedCustomer}
          cart={cart}
          customers={customers}
          selectedCustomerId={selectedCustomerId}
          setSelectedCustomerId={setSelectedCustomerId}
          totalQuantity={totalQuantity}
          changePackaging={changePackaging}
          updateQuantity={updateQuantity}
          updatePrice={updatePrice}
          updateDiscount={updateDiscount}
          removeCartLine={removeCartLine}
          clearCart={clearCart}
          showToast={showToast}
          subtotal={subtotal}
          discountTotal={discountTotal}
          totalAmount={totalAmount}
          setPaymentOpen={(isOpen) => {
            if (isOpen) {
              setPaymentError('');
              if (!isEditingSale) setAmountReceived(String(totalAmount)); // في فاتورة التعديل نحافظ على المبلغ المستلم المسجل
            }
            setPaymentOpen(isOpen);
          }}
          onCompleteSaleDirect={handleCompleteSaleDirect}
          formatMoney={formatMoney}
          getLineTotal={getLineTotal}
          onOpenCustomerModal={() => setCustomerModalOpen(true)}
          warehouses={userWarehouses}
          selectedWarehouseId={activeWarehouseId}
          setSelectedWarehouseId={setSelectedWarehouseId}
          warehouseLocked={isEditingSale}
          invoiceDiscountValue={isEditingSale ? (activeTab.source?.invoiceDiscountValue ?? '') : invoiceDiscountValue}
          setInvoiceDiscountValue={isEditingSale
            ? (value) => {
                setInvoiceDiscountValue(value);
                setTabs((prev) => prev.map((tab) => (tab.id === activeTabId
                  ? { ...tab, source: { ...tab.source, invoiceDiscountValue: value } }
                  : tab)));
              }
            : setInvoiceDiscountValue}
          invoiceDiscountType={isEditingSale ? (activeTab.source?.invoiceDiscountType || 'fixed') : invoiceDiscountType}
          setInvoiceDiscountType={isEditingSale
            ? (value) => {
                setInvoiceDiscountType(value);
                setTabs((prev) => prev.map((tab) => (tab.id === activeTabId
                  ? { ...tab, source: { ...tab.source, invoiceDiscountType: value } }
                  : tab)));
              }
            : setInvoiceDiscountType}
          columnWidths={columnWidths}
          setColumnWidths={setColumnWidths}
          onItemUpdated={refreshItems}
          activeTabId={activeTabId}
          readOnly={isViewingTab}
          isEditingSale={isEditingSale}
          saleInfo={isViewingTab || isEditingSale ? activeTab.source : null}
          openedSaleIds={tabs
            .filter((t) => t.mode === 'viewing' || t.mode === 'editingSale')
            .map((t) => t.source?.saleId)}
          onOpenSale={handleOpenSoldInvoice}
          onCloseViewing={() => handleRemoveTab(activeTabId)}
          updateLineNotes={updateLineNotes}
          onDeleteSale={handleDeleteSale}
          onCancelEdit={() => handleRemoveTab(activeTabId)}
          busy={submittingSale}
          customerBalance={customerBalance}
          previousBalance={previousBalance}
          listNumber={isEditingSale ? (activeTab.source?.invoiceNumber ?? '') : listNumber}
          setListNumber={isEditingSale
            ? (value) => setTabs((prev) => prev.map((tab) => (tab.id === activeTabId
                ? { ...tab, source: { ...tab.source, invoiceNumber: value } }
                : tab)))
            : setListNumber}
          invoiceDate={isEditingSale ? (activeTab.source?.invoiceDate ?? '') : invoiceDate}
          setInvoiceDate={isEditingSale
            ? (value) => setTabs((prev) => prev.map((tab) => (tab.id === activeTabId
                ? { ...tab, source: { ...tab.source, invoiceDate: value } }
                : tab)))
            : setInvoiceDate}
        />
























      </main>

      {/* 🚨 مودل خطأ الباركود (منفصل في ملف مستقل، في وسط الشاشة، ولا يتزحزح إلا بضغط موافق) */}
      <BarcodeErrorModal
        errorData={barcodeError}
        onClose={() => {
          stopAlarmSound();
          setBarcodeError(null);
        }}
      />

      {/* 🔔 نافذة التأكيد الذكية (مفصولة في ملف مستقل) */}
      <DuplicateItemModal
        modalData={duplicateConfirmModal}
        onConfirm={confirmIncreaseQuantity}
        onCancel={confirmAddNewRow}
      />

      {/* 📢 إشعارات النظام الاعتيادية (في أعلى الشاشة وتختفي تلقائياً) */}
      <ToastNotification
        toast={toast}
        onClose={() => {
          if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
          setToast(null);
        }}
      />

      {contextMenu && (
        <ContextMenuModal
          contextMenu={contextMenu}
          setContextMenu={setContextMenu}
          getCurrentStock={getCurrentStock}
          formatMoney={formatMoney}
        />
      )}

{settingsOpen && (
        <SettingsModal
          setSettingsOpen={setSettingsOpen}
          settings={settings}
          patchSetting={patchSetting}
          setSettings={setSettings}
          DEFAULT_SETTINGS={DEFAULT_SETTINGS}
          showNotesColumn={showNotesColumn}
          setColumnWidths={setColumnWidths}
        />
      )}
{paymentOpen && (
        <PaymentModal

        completeSale={() => executeSaveSale({ convertToPermanent: false })}
          onConfirmConvertAndSave={() => executeSaveSale({ convertToPermanent: true })}
          submittingSale={submittingSale}
          setPaymentOpen={setPaymentOpen}
          totalAmount={totalAmount}
          paymentMethod={paymentMethod}
          setPaymentMethod={(value) => {
            setPaymentMethod(value);
            if (isEditingSale) {
              setTabs((prev) => prev.map((tab) => tab.id === activeTabId
                ? { ...tab, source: { ...tab.source, paymentMethod: value } }
                : tab));
            }
          }}
          amountReceived={amountReceived}
          setAmountReceived={(value) => {
            setAmountReceived(value);
            if (isEditingSale) {
              setTabs((prev) => prev.map((tab) => tab.id === activeTabId
                ? { ...tab, source: { ...tab.source, amountReceived: value } }
                : tab));
            }
          }}
          changeAmount={changeAmount}
          remainingAmount={remainingAmount}
          paymentError={paymentError}

          formatMoney={formatMoney}
          customerName={selectedCustomer?.name || 'زبون نقدي'}
          isCashCustomer={isCashCustomer}
          isPermanentCustomer={isPermanentCustomer}
          previousBalance={previousBalance}
          isEditingSale={isEditingSale}
          isCustomerChangedInEdit={isCustomerChangedInEdit}
          previousCustomerName={previousCustomerName}
        />
      )}

      <CustomerSelectModal
        isOpen={customerModalOpen}
        onClose={() => setCustomerModalOpen(false)}
        customers={customers}
        setCustomers={setCustomers}
        selectedCustomerId={selectedCustomerId}
        setSelectedCustomerId={setSelectedCustomerId}
        showToast={showToast}
      />
    </div>
  );
}
