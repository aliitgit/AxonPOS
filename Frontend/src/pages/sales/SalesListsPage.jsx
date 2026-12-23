import { usePageData } from '../constants/pageRefresh';
import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';



import {
  createSalesList,
  updateSalesList,
  deleteSalesList,
  getSalesListDetail,
  getUnifiedSalesHistory,
  getSalesListById,
} from '../../api/sales/salesListsApi';

import {getCustomerBalance} from '../../api/cashersales/Customerbalanceapi';
import {hasPermission} from '../../utils/permissionHelper';


import {
  Receipt,
  History,
  RotateCcw,
  CheckCircle2,
  AlertCircle,
  X,
  Trash2,
  ExternalLink,
} from 'lucide-react';
import { apiRequest } from '../../api/client';
import { getWarehouses } from '../../api/warehouses/warehousesapi';
import CustomerPrepCard from './components/CustomerPrepCard';
import SmartItemSearchBar from './components/SmartItemSearchBar';
import SalesListItemsTable from './components/SalesListItemsTable';
import SalesListSummaryCard from './components/SalesListSummaryCard';
import SalesListPrintModal, { paymentLabel } from './SalesListModals/SalesListPrintModal';
import UnifiedSalesHistoryModal from './SalesListModals/UnifiedSalesHistoryModal';
import DuplicateItemModal from './SalesListModals/DuplicateItemModal';
import DeleteSalesListModal from './SalesListModals/DeleteSalesListModal';
import ItemDetailsModal from './SalesListModals/ItemDetailsModal';
import SalesListSettingsModal from './SalesListModals/SalesListSettingsModal';
import { useSalesListSettings } from './components/salesListSettings';
import {
  clearSavedTabState,
  customerData,
  derivePayment,
  extractList,
  historyCustomer,
  idOf,
  localDate,
  makeLine,
  mergeLines,
  normalizePaymentMode,
  packagesFor,
  printSalesList,
  readSavedTabState,
  resolveUserAccess,
  restoreLines,
  round2,
  same,
  totalsFor,
  unwrap,
  validNumber,
  validateSalesList,
  writeSavedTabState,
} from './components/salesListsHelpers';

const EMPTY_CUSTOMER = { name: '', phone: '', address: '' };
const MAX_TABS = 5;
const TOP_BTN_CLASS =
  'flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40';



 



function useAvailablePageHeight(ref) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    let raf = 0;
    let disposed = false;

    const ancestors = [];
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      ancestors.push(p);
    }

    const measure = () => {
      if (disposed || !el.getClientRects().length) return;
      const r = el.getBoundingClientRect();
      if (r.width <= 0) return;

      let bottom = Math.min(window.innerHeight, window.visualViewport?.height ?? window.innerHeight);
      let top = r.top;

      for (const p of ancestors) {
        const css = getComputedStyle(p);
        if (/auto|scroll|hidden|clip/.test(css.overflowY) && p.clientHeight > 0) {
          const b = p.getBoundingClientRect();
          bottom = Math.min(
            bottom,
            b.top + p.clientTop + p.clientHeight - (parseFloat(css.paddingBottom) || 0)
          );
          top = Math.max(top, b.top + p.clientTop + (parseFloat(css.paddingTop) || 0));
        }
      }

      const height = Math.max(0, Math.floor(bottom - top - 2));
      if (height > 0 && el.style.getPropertyValue('--sales-available-height') !== `${height}px`) {
        el.style.setProperty('--sales-available-height', `${height}px`);
      }
    };

    const schedule = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(measure);
    };

    measure();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(schedule) : null;
    for (const p of ancestors) ro?.observe(p);

    window.addEventListener('resize', schedule);
    window.addEventListener('scroll', schedule, true);
    window.visualViewport?.addEventListener('resize', schedule);

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      ro?.disconnect();
      window.removeEventListener('resize', schedule);
      window.removeEventListener('scroll', schedule, true);
      window.visualViewport?.removeEventListener('resize', schedule);
    };
  }, [ref]);
}

export default function SalesListsPage({
  tabId = 'default',
  active = true,
  onOpenNewSalesTab,
  onOpenRestoredSaleInNewTab,
  initialRestoredSale = null,
}) {
  const initialSavedState = useMemo(() => readSavedTabState(tabId), [tabId]);
  const { isAdmin } = useMemo(() => resolveUserAccess(), []);
  const pageRef = useRef(null);
  useAvailablePageHeight(pageRef);

  const [warehouses, setWarehouses] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [catalogItems, setCatalogItems] = useState([]);

  const [selectedWarehouseId, setSelectedWarehouseId] = useState(
    () =>
      initialSavedState?.selectedWarehouseId ??
      (initialRestoredSale?.warehouse_id ? String(initialRestoredSale.warehouse_id) : '')
  );
  const [selectedCustomerId, setSelectedCustomerId] = useState(
    () => initialSavedState?.selectedCustomerId ?? ''
  );
  const [customer, setCustomer] = useState(() =>
    initialSavedState?.customer && typeof initialSavedState.customer === 'object'
      ? {
          name: String(initialSavedState.customer.name || ''),
          phone: String(initialSavedState.customer.phone || ''),
          address: String(initialSavedState.customer.address || ''),
        }
      : EMPTY_CUSTOMER
  );
  const [lines, setLines] = useState(() =>
    Array.isArray(initialSavedState?.lines) ? initialSavedState.lines : []
  );
  const [paymentMode, setPaymentMode] = useState(() =>
    normalizePaymentMode(initialSavedState?.paymentMode)
  );
  const [partialPaidInput, setPartialPaidInput] = useState(() =>
    initialSavedState?.partialPaidInput != null ? String(initialSavedState.partialPaidInput) : ''
  );

  const [invoiceDate, setInvoiceDate] = useState(() =>
    /^\d{4}-\d{2}-\d{2}$/.test(initialSavedState?.invoiceDate || '')
      ? initialSavedState.invoiceDate
      : localDate()
  );
  const [listNumber, setListNumber] = useState(() =>
    initialSavedState?.listNumber != null ? String(initialSavedState.listNumber) : ''
  );

  // قائمة مستدعاة تنتظر جاهزية الكتالوج (تبويب "تعديل قائمة بيع" أو تبديل المخزن)
  const [pendingSale, setPendingSale] = useState(null);
  // قائمة جاءت من تبويب جديد: تُجلب تفاصيلها بعد جاهزية الصفحة
  const [initialRecall, setInitialRecall] = useState(() =>
    initialRestoredSale && !(Array.isArray(initialSavedState?.lines) && initialSavedState.lines.length)
      ? initialRestoredSale
      : null
  );
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [catalogWh, setCatalogWh] = useState(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [highlightedIdx, setHighlightedIdx] = useState(0);
  const [duplicatePrompt, setDuplicatePrompt] = useState(null);
  const tableSettings = useSalesListSettings();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [editLine, setEditLine] = useState(null);

  const [loadingInit, setLoadingInit] = useState(true);
  const [initError, setInitError] = useState('');
  const [reload, setReload] = useState(0);
  const [saveAction, setSaveAction] = useState(null);
  const saving = saveAction !== null;
  const pendingSearchFocus = useRef(false);
  const [saved, setSaved] = useState(() =>
    initialSavedState?.saved && typeof initialSavedState.saved === 'object'
      ? initialSavedState.saved
      : null
  );
  const [toast, setToast] = useState(null);

  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyList, setHistoryList] = useState([]);
  const [historyError, setHistoryError] = useState('');
  const [restoringId, setRestoringId] = useState(null);

  const searchInputRef = useRef(null);
  const [printRequest, setPrintRequest] = useState(null);
  const [uncertainSave, setUncertainSave] = useState(Boolean(initialSavedState?.uncertainSave));
  const busy = useRef(false);
  const toastTimer = useRef(null);
  const historyToken = useRef(0);
  const restoreToken = useRef(0);

  const locked = saving || !!saved || !!restoringId || deleting;
  const lockedRef = useRef(locked);
  lockedRef.current = locked;

  // هل في هذا التبويب عمل جارٍ؟ (مواد، قائمة محفوظة، زبون، أو دفع معدّل)
  const hasWork =
    lines.length > 0 ||
    !!saved ||
    !!selectedCustomerId ||
    !!(customer.name.trim() || customer.phone.trim() || customer.address.trim()) ||
    paymentMode !== 'cash' ||
    partialPaidInput !== '' ||
    listNumber.trim() !== '';
  const unavailable = locked || loadingInit || !!initError;

  const totals = useMemo(
    () => totalsFor(lines, paymentMode, partialPaidInput),
    [lines, paymentMode, partialPaidInput]
  );

  const showToast = useCallback((message, type = 'success', action = null) => {
    clearTimeout(toastTimer.current);
    setToast({ message, type, action });
    toastTimer.current = setTimeout(() => setToast(null), 6500);
  }, []);

  const focusSearch = useCallback(
    () => requestAnimationFrame(() => searchInputRef.current?.focus()),
    []
  );


  // Wait for the stock refresh and the print dialog before returning to the scanner.
  useEffect(() => {
    if (!active || !pendingSearchFocus.current || unavailable || printRequest || historyOpen) return;
    const frame = requestAnimationFrame(() => {
      if (document.querySelector('dialog[open]') || searchInputRef.current?.disabled) return;
      pendingSearchFocus.current = false;
      searchInputRef.current?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [active, unavailable, printRequest, historyOpen, reload]);

  const [restoredMeta, setRestoredMeta] = useState(() =>
  initialSavedState?.restoredMeta && typeof initialSavedState.restoredMeta === 'object'
    ? initialSavedState.restoredMeta
    : null
);
  // وضع التعديل: قائمة محفوظة مفتوحة للتعديل في مكانها (نفس الرقم) — وما سواه نسخة/مسودة جديدة
  const isEdit = restoredMeta?.mode === 'edit';

  const resetSearchState = useCallback(() => {
    setSearchQuery('');
    setSearchOpen(false);
    setHighlightedIdx(0);
  }, []);

  useEffect(
    () => () => {
      clearTimeout(toastTimer.current);
      historyToken.current++;
      restoreToken.current++;
    },
    []
  );

  useEffect(() => {
    writeSavedTabState(tabId, {
      // An interrupted request may already have reached the ledger.
      uncertainSave: uncertainSave || saving,
      selectedWarehouseId,
      selectedCustomerId,
      customer,
      lines,
      paymentMode,
      partialPaidInput,
      saved,
      invoiceDate,
      listNumber,
      restoredMeta,
    });
  }, [
    tabId,
    saving,
    uncertainSave,
    invoiceDate,
    listNumber,
    restoredMeta,
    selectedWarehouseId,
    selectedCustomerId,
    customer,
    lines,
    paymentMode,
    partialPaidInput,
    saved,
  ]);

  usePageData(async (current, background) => {
    if (!background) {
      setLoadingInit(true);
      setInitError('');
    }
    try {
      const isAllWarehouses = isAdmin && selectedWarehouseId === 'all';
      const itemsUrl =
        selectedWarehouseId && !isAllWarehouses
          ? `/api/items?active=1&warehouse_id=${encodeURIComponent(String(selectedWarehouseId))}`
          : '/api/items?active=1';

      const [w, c, i] = await Promise.all([
        getWarehouses(),
        apiRequest('/api/customers', { method: 'GET' }),
        apiRequest(itemsUrl, { method: 'GET' }),
      ]);
      if (!current()) return;

      for (const res of [w, c, i]) {
        if (unwrap(res)?.success === false) {
          throw new Error(unwrap(res).message || 'تعذر تحميل البيانات');
        }
      }

      const wh = extractList(w, 'warehouses');
      setWarehouses(wh);
      setCustomers(extractList(c, 'customers'));

      const activeWhId =
        selectedWarehouseId && (isAllWarehouses || wh.some((v) => same(idOf(v), selectedWarehouseId)))
          ? selectedWarehouseId
          : String(idOf(wh.find((v) => v.is_main || v.IsMain) || wh[0]) ?? '');

      if (activeWhId !== selectedWarehouseId) {
        setSelectedWarehouseId(activeWhId);
      }

      const rawItems = extractList(i, 'items');
      const whMap = new Map(wh.map((v) => [String(idOf(v)), v.name ?? v.Name ?? '']));

      if (!activeWhId) {
        setCatalogItems([]);
      } else if (isAdmin && activeWhId === 'all') {
        const expanded = [];
        for (const item of rawItems) {
          if (Array.isArray(item.warehouse_stocks) && item.warehouse_stocks.length) {
            for (const s of item.warehouse_stocks) {
              const wId = Number(s.warehouse_id ?? s.WarehouseID ?? 0);
              if (!wId) continue;
              expanded.push({
                ...item,
                warehouse_id: wId,
                warehouse_name: s.warehouse_name ?? whMap.get(String(wId)) ?? '',
                quantity: s.current_quantity ?? s.quantity ?? s.stock_quantity ?? 0,
              });
            }
          } else {
            const wId = Number(item.warehouse_id ?? idOf(wh[0]) ?? 0);
            expanded.push({
              ...item,
              warehouse_id: wId,
              warehouse_name: item.warehouse_name ?? whMap.get(String(wId)) ?? '',
            });
          }
        }
        setCatalogItems(expanded);
      } else {
        const whName = whMap.get(String(activeWhId)) || '';
        const filtered = rawItems
          .map((item) => {
            if (Array.isArray(item.warehouse_stocks)) {
              const stockEntry = item.warehouse_stocks.find((s) =>
                same(s.warehouse_id ?? s.WarehouseID, activeWhId)
              );
              if (!stockEntry) return null;
              return {
                ...item,
                warehouse_id: Number(activeWhId),
                warehouse_name: whName,
                quantity:
                  stockEntry.current_quantity ??
                  stockEntry.quantity ??
                  stockEntry.stock_quantity ??
                  0,
              };
            }
            if (item.in_warehouse === false || item.is_linked === false) return null;
            if (item.warehouse_id != null && !same(item.warehouse_id, activeWhId)) return null;
            return {
              ...item,
              warehouse_id: Number(activeWhId),
              warehouse_name: whName,
            };
          })
          .filter(Boolean);
        setCatalogItems(filtered);
      }
      setCatalogWh(activeWhId);
      setInitError('');
    } catch (e) {
      if (background) throw e;
      if (current()) setInitError(e.message || 'تعذر تحميل بيانات الصفحة.');
    } finally {
      if (current()) setLoadingInit(false);
    }
  }, [reload, selectedWarehouseId, isAdmin]);



const [customerBalanceInfo, setCustomerBalanceInfo] = useState(null);
const [loadingCustomerDebt, setLoadingCustomerDebt] = useState(false);
const [balanceTick, setBalanceTick] = useState(0);

usePageData(async (current, background) => {
  if (!selectedCustomerId) {
    setCustomerBalanceInfo(null);
    setLoadingCustomerDebt(false);
    return;
  }

  if (!background) setLoadingCustomerDebt(true);
  try {
    const res = unwrap(await getCustomerBalance(selectedCustomerId));
    if (!current()) return;
    setCustomerBalanceInfo(res?.balance ?? res ?? null);
  } catch (error) {
    if (background) throw error;
    if (current()) setCustomerBalanceInfo(null);
  } finally {
    if (current()) setLoadingCustomerDebt(false);
  }
}, [selectedCustomerId, balanceTick]);

// الرصيد السابق الحقيقي بإشارته = رصيد الحساب الحالي − أثر هذه القائمة نفسها (عند تعديلها لنفس الزبون)
// حتى لا يُحسب دينها مرتين عند تغيير طريقة الدفع.
const previousDebt = useMemo(() => {
  if (!selectedCustomerId || !customerBalanceInfo || customerBalanceInfo.has_account === false) return 0;
  const raw = Number(customerBalanceInfo.current_balance ?? customerBalanceInfo.balance ?? 0);
  if (!Number.isFinite(raw)) return 0;
  const own =
    isEdit && same(restoredMeta?.customer_id, selectedCustomerId)
      ? Number(restoredMeta?.ledger_outstanding) || 0
      : 0;
  return round2(raw - own);
}, [selectedCustomerId, customerBalanceInfo, isEdit, restoredMeta]);








  useEffect(() => {
    const onKeyDown = (e) => {
      if (!active || printRequest || settingsOpen || deleteTarget || editLine || document.querySelector('dialog[open]')) return;
      if (e.key === 'F2' && !historyOpen && !duplicatePrompt && !unavailable) {
        e.preventDefault();
        focusSearch();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [active, printRequest, settingsOpen, deleteTarget, editLine, historyOpen, duplicatePrompt, unavailable, focusSearch]);

  function selectCustomer(id) {
    setSelectedCustomerId(id);
    setCustomer(customerData(customers.find((c) => same(idOf(c), id))));
  }

  function editCustomer(key, value) {
    if (key === 'name' && selectedCustomerId) {
      setSelectedCustomerId('');
      setCustomer({ name: value, phone: '', address: '' });
      return;
    }
    setCustomer((c) => ({ ...c, [key]: value }));
  }

  function addItem(item, pkgId) {
    if (unavailable) return;
    if (!selectedWarehouseId) {
      showToast('اختر المخزن أولاً.', 'error');
      return;
    }

    const targetWhId = Number(
      item?.warehouse_id || (selectedWarehouseId !== 'all' ? selectedWarehouseId : 0)
    );
    if (!targetWhId) {
      showToast('تعذر تحديد مخزن هذه المادة.', 'error');
      return;
    }

    const whObj = warehouses.find((w) => same(idOf(w), targetWhId));
    const targetWhName = item?.warehouse_name || whObj?.name || whObj?.Name || '';



    const pkg = packagesFor(item).find((p) => same(p.id, pkgId));
    if (!pkg || !validNumber(pkg.sell_price)) {
      showToast('التعبئة أو السعر غير صالح.', 'error');
      return;
    }

    const matchingLines = lines.filter(
      (l) =>
        same(l.warehouse_id, targetWhId) &&
        same(l.item_id, item.id) &&
        same(l.packaging_id, pkg.id)
    );
    if (matchingLines.length) {
      const lastMatch = matchingLines[matchingLines.length - 1];
      setSearchOpen(false);
      setDuplicatePrompt({
        item,
        pkg,
        warehouse: { id: targetWhId, name: targetWhName },
        existingRowKey: lastMatch.rowKey,
        existingCount: matchingLines.length,
        currentQty: lastMatch.quantity,
      });
      return;
    }

    setLines((old) => [
      ...old,
      makeLine(item, pkg, 1, true, '', { id: targetWhId, name: targetWhName }),
    ]);
    resetSearchState();
    focusSearch();
  }

  function openNewSalesListTab() {
    if (typeof onOpenNewSalesTab === 'function') {
      onOpenNewSalesTab();
      return;
    }
    window.dispatchEvent(
      new CustomEvent('open-app-tab', { detail: { id: 'sales', forceNew: true } })
    );
  }

  function handleIncrementDuplicate() {
    if (unavailable || !duplicatePrompt) return;
    const { existingRowKey, item, pkg, warehouse } = duplicatePrompt;
    setLines((old) => {
      const idx = old.findIndex((l) => l.rowKey === existingRowKey);
      if (idx < 0) return [...old, makeLine(item, pkg, 1, true, '', warehouse)];
      return old.map((l, i) =>
        i !== idx
          ? l
          : { ...l, quantity: validNumber(l.quantity, 0) ? round2(Number(l.quantity) + 1) : 1 }
      );
    });
    setDuplicatePrompt(null);
    resetSearchState();
    focusSearch();
    showToast(`تمت زيادة كمية (${item.name} - ${pkg.unit_name || 'وحدة'}).`);
  }

  function handleRepeatDuplicateRow() {
    if (unavailable || !duplicatePrompt) return;
    const { item, pkg, warehouse } = duplicatePrompt;
    setLines((old) => [...old, makeLine(item, pkg, 1, true, '', warehouse)]);
    setDuplicatePrompt(null);
    resetSearchState();
    focusSearch();
    showToast(`تم تكرار (${item.name} - ${pkg.unit_name || 'وحدة'}) كسطر جديد.`);
  }

  function handleCancelDuplicate() {
    setDuplicatePrompt(null);
    focusSearch();
  }

  function updateLine(key, patch) {
    if (locked) return;
    setLines((old) =>
      old.map((l) => {
        if (l.rowKey !== key) return l;
        if (patch.packaging_id !== undefined) {
          const pkg = l.packagings.find((p) => same(p.id, patch.packaging_id));
          if (!pkg || !validNumber(pkg.sell_price)) return l;
          return {
            ...l,
            ...patch,
            unit_name: pkg.unit_name || 'وحدة',
            packaging_factor: Number(pkg.factor) > 0 ? Number(pkg.factor) : 1,
            approved_sell_price: Number(pkg.sell_price),
            unit_price: Number(pkg.sell_price),
          };
        }
        return { ...l, ...patch };
      })
    );
  }








  const closeHistory = useCallback(() => {
    if (busy.current) return;
    historyToken.current++;
    setHistoryOpen(false);
  }, []);

  async function openHistory() {
    setToast(null);
    setHistoryOpen(true);
    setHistoryLoading(true);
    setHistoryError('');
    setHistoryList([]);
    const token = ++historyToken.current;

    try {
      const res = unwrap(await getUnifiedSalesHistory({ includePos: true }));
      if (token !== historyToken.current) return;
      if (res?.success === false || !Array.isArray(res?.sales)) {
        throw new Error(res?.message || 'تعذر قراءة السجل.');
      }
      setHistoryList(
        res.sales.map((s) => {
          const c = historyCustomer(s);
          return {
            ...s,
            customer_name: c.name,
            customer_phone: c.phone,
            customer_address: c.address,
          };
        })
      );
    } catch (e) {
      if (token === historyToken.current) setHistoryError(e.message || 'تعذر جلب السجل.');
    } finally {
      if (token === historyToken.current) setHistoryLoading(false);
    }
  }

  function openSaleInNewTab(sale) {
    let opened;
    if (typeof onOpenRestoredSaleInNewTab === 'function') {
      opened = onOpenRestoredSaleInNewTab(sale);
    } else {
      window.dispatchEvent(
        new CustomEvent('open-app-tab', {
          detail: {
            id: 'sales',
            forceNew: true,
            customTitle: 'تعديل قائمة بيع',
            restoredSale: sale,
          },
        })
      );
    }
    if (opened === false) {
      showToast(
        `وصلت للحد الأقصى (${MAX_TABS} تبويبات). أغلق تبويباً ثم أعد استدعاء القائمة.`,
        'error'
      );
      return;
    }
    historyToken.current++;
    setHistoryOpen(false);
    showToast(
      `القائمة الحالية قيد العمل، فُتحت القائمة #${sale.invoice_number || sale.id} في تبويب جديد "تعديل قائمة بيع" دون المساس بالقائمة الجارية.`,
      'warning'
    );
  }

  function handleSelectSale(sale) {
    if (!sale || unavailable || busy.current) return;
    if (hasWork) {
      openSaleInNewTab(sale);
      return;
    }
    startRecall(sale);
  }

  // 1) نجلب التفاصيل أولاً (مخزن كل سطر + الدفع + أثر الحساب) 2) نجهّز المخزن الصحيح 3) نعرض القائمة
  async function startRecall(sale) {
    if (!sale || busy.current) return;
    busy.current = true;
    const token = ++restoreToken.current;
    setRestoringId(sale.id);
    let handedOff = false;

    try {
      const edit = sale.sale_source === 'sales_list';
      let data;
      if (edit) {
        data = unwrap(await getSalesListDetail(sale.id));
        if (data?.success === false || !data?.sale || !Array.isArray(data?.items)) {
          throw new Error(data?.message || 'تعذر قراءة تفاصيل القائمة.');
        }
        if (!same(data.sale.id, sale.id)) {
          throw new Error('الخادم لم يرجع القائمة المحددة. تأكد من تثبيت مسار إدارة القوائم في Backend.');
        }
      } else {
        const res = unwrap(await getSalesListById(sale.id));
        if (res?.success === false || !Array.isArray(res?.items)) {
          throw new Error(res?.message || 'تعذر قراءة مواد الفاتورة.');
        }
        if (!same(res.sale_id, sale.id)) {
          throw new Error('الخادم لم يرجع الفاتورة المحددة.');
        }
        data = { sale, items: res.items };
      }
      if (token !== restoreToken.current) return;
      if (!data.items.length) throw new Error('لا توجد مواد في القائمة.');

      let target;
      if (edit) {
        if (data.can_edit === false) {
          throw new Error(
            'تعذر تحديد مخزن بعض مواد هذه القائمة، لذلك لا يمكن تعديلها. يمكنك حذفها من سجل القوائم.'
          );
        }
        const whs = [...new Set(data.items.map((i) => Number(i.warehouse_id)).filter(Boolean))];
        if (whs.length > 1) {
          if (!isAdmin) {
            throw new Error('هذه القائمة تضم مواد من عدة مخازن ولا يمكن تعديلها إلا بصلاحية عرض جميع المخازن.');
          }
          target = 'all';
        } else if (whs.length === 1) {
          target = String(whs[0]);
          if (!warehouses.some((w) => same(idOf(w), target))) {
            throw new Error('لا تملك صلاحية الوصول إلى مخزن هذه القائمة.');
          }
        }
      }

      handedOff = true;
      setHistoryOpen(false);
      setPendingSale({ sale, data, edit, target });
    } catch (e) {
      if (token === restoreToken.current) showToast(e.message || 'تعذر استرجاع القائمة.', 'error');
    } finally {
      if (!handedOff && token === restoreToken.current) {
        busy.current = false;
        setRestoringId(null);
      }
    }
  }

  function applyRecall({ sale, data, edit }) {
    try {
      const src = edit ? data.sale : sale;
      const { rows, skipped } = restoreLines(data.items, catalogItems, { editing: edit });

      if (edit) {
        // لا نحفظ قائمة ناقصة: أي مادة غير متاحة تعني فقدان بند عند الحفظ
        if (skipped.length) {
          throw new Error(
            `لا يمكن تعديل القائمة لأن مواد غير متاحة حالياً: ${skipped.slice(0, 5).join('، ')}. يمكنك حذف القائمة من السجل إن لزم.`
          );
        }
      } else {
        if (!rows.length) throw new Error('جميع المواد أو تعبئاتها غير متوفرة حالياً في هذا المخزن.');
        if (
          skipped.length &&
          !window.confirm(
            `سيتم نسخ ${rows.length} بند، وتخطي ${skipped.length} بند غير متاح: ${skipped
              .slice(0, 5)
              .join('، ')}. متابعة؟`
          )
        ) {
          return;
        }
      }

      const cid = Number(src.customer_id) > 1 ? String(src.customer_id) : '';
      const registered = cid ? customers.find((c) => same(idOf(c), cid)) : null;
      setSelectedCustomerId(registered ? cid : '');
      setCustomer(
        registered
          ? customerData(registered)
          : historyCustomer({
              customer_id: null,
              customer_name: src.customer_name,
              customer_phone: src.customer_phone,
              customer_address: src.customer_address,
              notes: src.notes,
            })
      );

      // نمط الدفع يُشتق تلقائياً من القائمة المستدعاة (نقدي / آجل / جزئي)
      const pay = derivePayment(src.total_amount, src.amount_received);
      setPaymentMode(pay.mode);
      setPartialPaidInput(pay.paid);

      const srcDate = String(src.invoice_date || '').slice(0, 10);
      const validDate = /^\d{4}-\d{2}-\d{2}$/.test(srcDate) ? srcDate : localDate();
      if (edit) {
        setLines(rows);
        setInvoiceDate(validDate);
        setRestoredMeta({
          id: sale.id,
          mode: 'edit',
          invoice_number: src.invoice_number ?? sale.invoice_number,
          invoice_date: validDate,
          customer_id: cid ? Number(cid) : null,
          ledger_outstanding: Number(src.ledger_outstanding) || 0,
          total_amount: Number(src.total_amount) || 0,
          amount_received: Number(src.amount_received) || 0,
          outstanding_amount: Number(src.outstanding_amount) || 0,
        });
      } else {
        setLines(mergeLines([], rows));
        setInvoiceDate(localDate());
        setRestoredMeta({ id: sale.id, mode: 'copy', invoice_number: sale.invoice_number });
      }
      setUncertainSave(false);
      setListNumber('');
      setDuplicatePrompt(null);
      setBalanceTick((v) => v + 1);
      showToast(
        edit
          ? `فُتحت القائمة #${src.invoice_number ?? sale.invoice_number} للتعديل بأسعارها المحفوظة، ونمط الدفع: ${
              { cash: 'نقدي', credit: 'آجل', partial: 'جزئي' }[pay.mode]
            }.`
          : `تم نسخ ${rows.length} بند كقائمة جديدة بالأسعار الحالية${
              skipped.length ? `، وتخطي ${skipped.length}` : ''
            }.`,
        'success'
      );
    } catch (e) {
      showToast(e.message || 'تعذر استرجاع القائمة.', 'error');
    } finally {
      busy.current = false;
      setRestoringId(null);
      focusSearch();
    }
  }

  // تنفيذ القائمة المنتظرة بعد جاهزية الكتالوج للمخزن المطلوب
  useEffect(() => {
    if (!pendingSale || loadingInit || initError || !selectedWarehouseId) return;
    const { target } = pendingSale;
    if (target && !same(selectedWarehouseId, target)) {
      setSelectedWarehouseId(String(target));
      return;
    }
    if (!same(catalogWh, selectedWarehouseId)) return;
    const p = pendingSale;
    setPendingSale(null);
    applyRecall(p);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingSale, loadingInit, initError, selectedWarehouseId, catalogWh]);

  // قائمة وصلت من تبويب جديد (زر "استدعاء" مع قائمة جارية)
  useEffect(() => {
    if (!initialRecall || loadingInit || initError || !selectedWarehouseId) return;
    if (!same(catalogWh, selectedWarehouseId)) return;
    const s = initialRecall;
    setInitialRecall(null);
    startRecall(s);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialRecall, loadingInit, initError, selectedWarehouseId, catalogWh]);

  function removeLine(key) {
    if (locked) return;
    const idx = lines.findIndex((l) => l.rowKey === key);
    if (idx < 0) return;
    const removed = lines[idx];
    setLines((old) => old.filter((l) => l.rowKey !== key));
    showToast(`حُذف (${removed.item_name} - ${removed.unit_name}).`, 'warning', {
      label: 'تراجع',
      run: () => {
        if (lockedRef.current) return;
        setLines((old) => {
          if (old.some((l) => l.rowKey === removed.rowKey)) return old;
          const at = Math.min(idx, old.length);
          return [...old.slice(0, at), removed, ...old.slice(at)];
        });
        setToast(null);
      },
    });
  }

  // فتح نافذة تأكيد الحذف (من السجل أو من القائمة المفتوحة للتعديل)
  function requestDelete(sale) {
    if (!sale || deleting || saving || busy.current) return;
    setDeleteError('');
    setDeleteTarget({
      id: sale.id,
      invoice_number: sale.invoice_number,
      invoice_date: sale.invoice_date,
      customer_name: sale.customer_name,
      total_amount: sale.total_amount,
      outstanding_amount: sale.outstanding_amount,
      has_customer: Number(sale.customer_id) > 1,
    });
  }

  function requestDeleteCurrent() {
    if (!isEdit) return;
    requestDelete({
      id: restoredMeta.id,
      invoice_number: restoredMeta.invoice_number,
      invoice_date: restoredMeta.invoice_date,
      customer_name: customer.name,
      customer_id: restoredMeta.customer_id,
      total_amount: restoredMeta.total_amount,
      outstanding_amount: restoredMeta.outstanding_amount,
    });
  }

  async function confirmDelete() {
    if (!deleteTarget || deleting || busy.current) return;
    busy.current = true;
    setDeleting(true);
    setDeleteError('');
    const { id, invoice_number: num } = deleteTarget;

    try {
      const res = unwrap(await deleteSalesList(id));
      if (res?.success !== true) throw new Error(res?.message || 'لم يؤكد الخادم الحذف.');

      setDeleteTarget(null);
      setHistoryList((list) => list.filter((s) => !same(s.id, id)));
      if (restoredMeta && same(restoredMeta.id, id)) resetPage();
      setReload((v) => v + 1); // الأرصدة المخزنية تغيّرت
      setBalanceTick((v) => v + 1); // رصيد الزبون تغيّر
      const dropped = Number(res.debt_reversed) || 0;
      showToast(
        `تم حذف القائمة #${num} وإرجاع موادها للمخزن${
          dropped > 0.0001 ? ` وإسقاط دين ${dropped.toLocaleString('en-US')} د.ع من حساب الزبون` : ''
        }.`
      );
    } catch (e) {
      setDeleteError(`${e.message || 'تعذر حذف القائمة.'} لم يتغير شيء في المخزون أو الحساب.`);
    } finally {
      busy.current = false;
      setDeleting(false);
    }
  }

  function warehouseNames() {
    return Object.fromEntries(warehouses.map(w=>[idOf(w),w.name ?? w.Name]));
  }
  function snapshotInvoice() {
    const items=lines.map(l=>({item_name:l.item_name,item_code:l.item_code,notes:l.notes,unit_name:l.unit_name,
      warehouse:l.warehouse_name,quantity:l.quantity,unit_price:l.unit_price,line_total:round2(Number(l.quantity)*Number(l.unit_price))}));
    const confirmedBalance=selectedCustomerId && !loadingCustomerDebt && customerBalanceInfo?.has_account &&
      same(customerBalanceInfo.customer_id,selectedCustomerId) && Number.isFinite(customerBalanceInfo.current_balance);
    return {invoice_number:isEdit?restoredMeta.invoice_number:listNumber,invoice_date:invoiceDate,
      customer_name:customer.name,customer_phone:customer.phone,customer_address:customer.address,
      payment_method:paymentLabel(paymentMode),items,count:totals.totalUnits,total_amount:totals.netTotal,
      amount_received:totals.amountReceived,outstanding_amount:totals.outstandingAmount,
      previous:confirmedBalance?previousDebt:null,after:confirmedBalance?round2(previousDebt+totals.outstandingAmount):null};
  }

  async function save(withPrint = false, printOptions = null) {
    if (!active || unavailable || busy.current || (printRequest && !printOptions)) return;
    function report(message) {
      if (printOptions) return { error: message };
      showToast(message, 'error');
    }
    const issue = validateSalesList({
      lines,
      totals,
      selectedWarehouseId,
      selectedCustomerId,
      paymentMode,
      partialPaidInput,
      isEditing: isEdit,
    });
    if (issue) {
      return report(issue);
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(invoiceDate)) {
      return report('حدد تاريخ القائمة.');
    }
    if (uncertainSave && !window.confirm('نتيجة الحفظ السابق غير مؤكدة. هل تحققت من السجل وتريد الحفظ مرة أخرى؟')) return;
    if (
      isEdit &&
      !window.confirm(
        `حفظ تعديلات القائمة #${restoredMeta.invoice_number}؟ ستُسوّى كميات المخزون وحساب الزبون حسب الفروقات.`
      )
    ) {
      return;
    }

    busy.current = true;
    setSaveAction(withPrint ? 'print' : 'sale');
    setToast(null);

    try {
      const manualNumber = !restoredMeta ? listNumber.trim() : '';
      const uniqueLineWarehouses = [
        ...new Set(lines.map((l) => Number(l.warehouse_id)).filter(Boolean)),
      ];
      const headerWarehouseId =
        uniqueLineWarehouses.length === 1
          ? uniqueLineWarehouses[0]
          : selectedWarehouseId !== 'all'
            ? Number(selectedWarehouseId)
            : 0;

      const payload = {
        invoice_date: invoiceDate,
        ...(manualNumber ? { invoice_number: manualNumber } : {}),
        warehouse_id: headerWarehouseId,
        customer_id: selectedCustomerId ? Number(selectedCustomerId) : null,
        customer_name: customer.name.trim(),
        customer_phone: customer.phone.trim(),
        customer_address: customer.address.trim(),
        prep_status: '',
        payment_method: paymentMode,
        subtotal: totals.subtotal,
        discount_total: 0,
        total_amount: totals.netTotal,
        amount_received: totals.amountReceived,
        outstanding_amount: totals.outstandingAmount,
        notes: null,
        items: lines.map((l) => ({
          item_id: l.item_id,
          warehouse_id: Number(l.warehouse_id),
          packaging_id: l.packaging_id,
          quantity: Number(l.quantity),
          unit_price: Number(l.unit_price),
          discount: 0,
          line_total: round2(Number(l.quantity) * Number(l.unit_price)),
          notes: typeof l.notes === 'string' && l.notes.trim() ? l.notes.trim() : null,
        })),
      };

      const snapshot = snapshotInvoice();
      const names = warehouseNames();
      const res = unwrap(
        isEdit ? await updateSalesList(restoredMeta.id, payload) : await createSalesList(payload)
      );
      if (res?.success === false) {
        setUncertainSave(false);
        return report(res.message || 'لم يتم حفظ القائمة. راجع البيانات وأعد المحاولة.');
      }
      if (res?.success !== true) throw new Error('لم يؤكد الخادم الحفظ.');

      const id = isEdit ? restoredMeta.id : res.sale_id;
      const number = res.invoice_number || (isEdit ? restoredMeta.invoice_number : '');
      const receipt = {
        id,
        source: isEdit ? 'edit' : 'sale',
        warehouses: names,
        printOptions,
        snapshot: {
          ...snapshot,
          invoice_number: number,
          after: res.new_customer_balance ?? (isEdit ? snapshot.after : null),
        },
      };
      resetPage();
      setReload((v) => v + 1);
      setBalanceTick((v) => v + 1);
      pendingSearchFocus.current = true;
      if (withPrint && id) {
        setPrintRequest(receipt);
      } else {
        setPrintRequest(null);
        if (withPrint) showToast('تم الحفظ. راجع القوائم السابقة للطباعة لأن رقم السجل لم يصل.', 'warning');
        else showReceipt(receipt);
      }
    } catch (error) {
      if (error.status === 0 || error.status === 408 || error.status >= 500 || error.status == null) {
        setUncertainSave(true);
        return report('تعذر تأكيد الحفظ. راجع القوائم السابقة قبل تكرار البيع.');
      }
      return report(error.message || 'تعذر حفظ القائمة.');
    } finally {
      busy.current = false;
      setSaveAction(null);
    }
  }

  function showReceipt(receipt, printed = false) {
    const number = receipt.snapshot.invoice_number || receipt.id || '';
    const message = receipt.source === 'edit' ? 'تم حفظ التعديلات' : 'تم حفظ البيع';
    const action = receipt.id ? {
      label: printed ? 'إعادة الطباعة' : 'طباعة',
      run: () => {
        if (busy.current) return;
        setToast(null);
        setPrintRequest({ ...receipt, source: 'history', printOptions: null });
      },
    } : null;
    showToast(message + (number ? ' · قائمة ' + number : '') + (printed ? ' · أُرسلت للطابعة' : ''), 'success', action);
  }

  function closePrint(printed = false) {
    setPrintRequest(null);
    pendingSearchFocus.current = true;
    if (printRequest.source === 'sale' || printRequest.source === 'edit') {
      showReceipt(printRequest, printed);
    } else if (printed) {
      showToast('أُرسلت القائمة إلى الطابعة.');
    }
  }

  function resetPage() {
    setUncertainSave(false);
    clearSavedTabState(tabId);
    setSaved(null);
    setLines([]);
    setCustomer(EMPTY_CUSTOMER);
    setSelectedCustomerId('');
    setPaymentMode('cash');
    setPartialPaidInput('');
    setRestoredMeta(null);
    setListNumber('');
    setInvoiceDate(localDate());
    resetSearchState();
    setDuplicatePrompt(null);
  }

  // زر واحد واضح: في التعديل = إلغاء التعديل (لا يمسّ القائمة المحفوظة)، وفي المسودة = تفريغ الصفحة
  function reset() {
    if (busy.current) return;
    const msg = isEdit
      ? 'إلغاء التعديل؟ ستبقى القائمة المحفوظة كما هي دون أي تغيير.'
      : lines.length
        ? 'تفريغ الصفحة وإلغاء المسودة الحالية؟ لن يتغير المخزون أو حساب أي زبون.'
        : '';
    if (msg && !window.confirm(msg)) return;
    resetPage();
    setToast(null);
    focusSearch();
  }

  function print(mode) {
    if (!lines.length || busy.current || (mode !== 'picking' && (printRequest || unavailable))) return;
    const invalid = lines.some(
      (l) => !validNumber(l.quantity) || Number(l.quantity) <= 0 || !validNumber(l.unit_price)
    );
    if (invalid) {
      showToast('صحح الكميات والأسعار قبل الطباعة.', 'error');
      return;
    }
    if(mode!=='picking') {
      setToast(null);
      setPrintRequest({ source: 'preview', snapshot: snapshotInvoice() });
      return;
    }
    try {
      const wh =
        selectedWarehouseId === 'all'
          ? { name: 'جميع المخازن' }
          : warehouses.find((w) => same(idOf(w), selectedWarehouseId));
      printSalesList({
        lines,
        totals,
        customer,
        warehouse: wh?.name ?? wh?.Name,
        mode: paymentMode,
        saved,
        date: invoiceDate,
        picking: mode === 'picking',
      });
    } catch {
      showToast('تعذر فتح نافذة الطباعة.', 'error');
    }
  }

  return (
    <main
      ref={pageRef}
      dir="rtl"
      style={{ height: 'var(--sales-available-height, 100%)', boxSizing: 'border-box' }}
      className="relative flex min-h-0 min-w-0 flex-col gap-2 overflow-visible bg-[#F8FAFC] p-2.5 text-slate-800"
    >
      {toast && (
        <div
          role="status"
          className={`fixed left-1/2 top-4 z-[140] flex w-[calc(100%-24px)] max-w-lg -translate-x-1/2 items-center gap-2 rounded-xl border bg-white px-3 py-2.5 shadow-lg ${
            toast.type === 'error'
              ? 'border-rose-200'
              : toast.type === 'warning'
                ? 'border-amber-300'
                : 'border-teal-200'
          }`}
        >
          {toast.type === 'error' ? (
            <AlertCircle className="h-5 w-5 shrink-0 text-rose-600" />
          ) : toast.type === 'warning' ? (
            <AlertCircle className="h-5 w-5 shrink-0 text-amber-600" />
          ) : (
            <CheckCircle2 className="h-5 w-5 shrink-0 text-teal-700" />
          )}
          <span className="flex-1 text-xs font-bold">{toast.message}</span>
          {toast.action && (
            <button
              type="button"
              onClick={toast.action.run}
              className="rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-extrabold text-amber-800 hover:bg-amber-100"
            >
              {toast.action.label}
            </button>
          )}
          <button
            type="button"
            aria-label="إغلاق الرسالة"
            onClick={() => setToast(null)}
          >
            <X className="h-4 w-4 text-slate-500" />
          </button>
        </div>
      )}

      <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 px-1 py-1">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-teal-100 bg-teal-50 text-teal-800">
            <Receipt className="h-5 w-5" />
          </div>
          <div>
            <h1 className="flex items-center gap-2 text-lg font-black leading-tight text-slate-900">
              <span>قوائم البيع</span>
              <span
                className={`rounded-md border px-2 py-0.5 text-[11px] font-bold ${
                  isEdit
                    ? 'border-sky-200 bg-sky-50 text-sky-800'
                    : 'border-amber-200 bg-amber-50 text-amber-800'
                }`}
              >
                {isEdit
                  ? `تعديل القائمة #${restoredMeta.invoice_number}`
                  : restoredMeta
                    ? `نسخة من #${restoredMeta.invoice_number} (قائمة جديدة)`
                    : 'مسودة جديدة'}
              </span>
            </h1>
            <p className="text-[11px] text-slate-500">
              {isEdit
                ? 'عدّل المواد أو الدفع ثم احفظ التعديلات، أو احذف القائمة بالكامل'
                : 'إدخال ومراجعة المواد قبل الحفظ'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
{hasPermission('VIEW_SALES_LIST') && (
  <button
    type="button"
    disabled={saving || !!restoringId || deleting || loadingInit || !!initError}
    onClick={openHistory}
    className={TOP_BTN_CLASS}
  >
    <History className="h-4 w-4" />
    <span>القوائم السابقة</span>
  </button>
)}

          {isEdit && (
            <button
              type="button"
              disabled={saving || !!restoringId || deleting}
              onClick={requestDeleteCurrent}
              title="حذف القائمة مع إرجاع المواد للمخزن وإسقاط الدين من حساب الزبون"
              className={`${TOP_BTN_CLASS} border-rose-200 text-rose-700 hover:bg-rose-50`}
            >
              <Trash2 className="h-4 w-4" />
              <span>حذف القائمة</span>
            </button>
          )}

          <button
            type="button"
            disabled={saving || !!restoringId || deleting || !hasWork}
            onClick={reset}
            title={
              isEdit
                ? 'إغلاق التعديل دون أي تغيير في القائمة المحفوظة'
                : 'مسح المواد والزبون والبدء بقائمة جديدة في نفس التبويب'
            }
            className={TOP_BTN_CLASS}
          >
            <RotateCcw className="h-4 w-4" />
            <span>{isEdit ? 'إلغاء التعديل' : 'تفريغ الصفحة'}</span>
          </button>

          <button
            type="button"
            disabled={saving}
            onClick={openNewSalesListTab}
            title="فتح قائمة بيع جديدة في تبويب مستقل"
            className={`${TOP_BTN_CLASS} border-teal-200 bg-teal-50/70 text-teal-800 hover:bg-teal-100/70`}
          >
            <ExternalLink className="h-4 w-4" />
            <span>قائمة جديدة</span>
          </button>
        </div>
      </header>

      {uncertainSave && !saving && (
        <div role="alert" className="flex items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          لم يصل تأكيد البيع. تحقق من السجل قبل الحفظ مرة أخرى.
          {hasPermission('VIEW_SALES_LIST') && (
            <button type="button" disabled={locked} className="font-bold underline" onClick={openHistory}>مراجعة السجل</button>
          )}
        </div>
      )}
      {initError && (
        <div
          role="alert"
          className="flex shrink-0 items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800"
        >
          <span>{initError}</span>
          <button
            type="button"
            onClick={() => setReload((v) => v + 1)}
            className="font-bold underline"
          >
            إعادة المحاولة
          </button>
        </div>
      )}

      <CustomerPrepCard
        invoiceDate={invoiceDate}
        onInvoiceDateChange={setInvoiceDate}
        listNumber={isEdit ? restoredMeta?.invoice_number : listNumber}
        onListNumberChange={setListNumber}
        isRestored={isEdit}
        warehouses={warehouses}
        selectedWarehouseId={selectedWarehouseId}
        onWarehouseChange={setSelectedWarehouseId}
        customers={customers}
        selectedCustomerId={selectedCustomerId}
        onSelectCustomer={selectCustomer}
        customerName={customer.name}
        onCustomerNameChange={(v) => editCustomer('name', v)}
        customerPhone={customer.phone}
        onCustomerPhoneChange={(v) => editCustomer('phone', v)}
        customerAddress={customer.address}
        onCustomerAddressChange={(v) => editCustomer('address', v)}
        disabled={unavailable}
        isAdmin={isAdmin}
      />

      <SmartItemSearchBar
        inputRef={searchInputRef}
        catalogItems={catalogItems}
        searchQuery={searchQuery}
        onSearchQueryChange={setSearchQuery}
        searchOpen={searchOpen}
        onSearchOpenChange={setSearchOpen}
        highlightedIdx={highlightedIdx}
        onHighlightedIdxChange={setHighlightedIdx}
        onSelectItem={addItem}
        loadingInit={loadingInit}
        disabled={unavailable}
      />

      <SalesListItemsTable
        lines={lines}
        onUpdateLine={updateLine}
        onRemoveLine={removeLine}
        onEditItem={setEditLine}
        settings={tableSettings.settings}
        onColumnResize={tableSettings.setColumnWidth}
        onOpenSettings={() => setSettingsOpen(true)}
        disabled={locked}
        onFocusSearch={focusSearch}
      />

<SalesListSummaryCard
        totals={totals}
        paymentMode={paymentMode}
        onPaymentModeChange={(m) => {
          if (m === 'partial' && paymentMode !== 'partial') setPartialPaidInput('');
          setPaymentMode(m);
        }}
        partialPaidInput={partialPaidInput}
        onPartialPaidInputChange={setPartialPaidInput}
        saveAction={saveAction}
        saved={saved}
        disabled={unavailable}
        onSave={save}
        onPrint={print}
        hasLines={!!lines.length}
        selectedCustomerId={selectedCustomerId}
        customerName={customer.name}
        previousDebt={previousDebt}
        customerBalanceInfo={customerBalanceInfo}
        loadingCustomerDebt={loadingCustomerDebt}
        isEditing={isEdit}
      />

      {active && printRequest && (
        <SalesListPrintModal
          key={printRequest.source}
          request={printRequest}
          onClose={closePrint}
          onPicking={printRequest.source === 'preview' ? () => print('picking') : undefined}
          onCommit={printRequest.source === 'preview' ? options => save(true, options) : undefined}
          isEditing={isEdit}
        />
      )}
      <UnifiedSalesHistoryModal
        open={historyOpen}
        onClose={closeHistory}
        loading={historyLoading}
        sales={historyList}
        onSelectSale={handleSelectSale}
        restoringId={restoringId}
        error={historyError}
        onRetry={openHistory}
        onPrintSale={(sale) => {
          if (!hasPermission('VIEW_SALES_LIST')) return;
          setHistoryOpen(false);
          setPrintRequest({
            source: 'history',
            id: sale.id,
            warehouses: warehouseNames(),
            snapshot: {
              customer_name: sale.customer_name,
              customer_address: sale.customer_address,
              customer_phone: sale.customer_phone,
            },
          });
        }}
        onDeleteSale={requestDelete}
        canRestore={!unavailable}
      />

      <DeleteSalesListModal
        target={deleteTarget}
        deleting={deleting}
        error={deleteError}
        onConfirm={confirmDelete}
        onCancel={() => {
          if (!deleting) setDeleteTarget(null);
        }}
      />

      <SalesListSettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        settings={tableSettings.settings}
        patchSetting={tableSettings.patchSetting}
        resetColumnWidths={tableSettings.resetColumnWidths}
        resetAll={tableSettings.resetAll}
      />

      <ItemDetailsModal
        isOpen={Boolean(editLine)}
        onClose={() => setEditLine(null)}
        lineItem={editLine}
        onSaved={() => {
          setReload((v) => v + 1);
          showToast('تم تحديث بيانات المادة. حدّث المادة في السطر بإعادة إضافتها لتظهر الأسعار الجديدة.', 'warning');
        }}
      />

      <DuplicateItemModal
        prompt={duplicatePrompt}
        onIncrement={handleIncrementDuplicate}
        onRepeat={handleRepeatDuplicateRow}
        onCancel={handleCancelDuplicate}
      />
    </main>
  );
}