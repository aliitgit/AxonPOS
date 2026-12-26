import { canOpenPage } from '../constants/navigation';
import { PageRefresh } from '../constants/pageRefresh';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Header from '../constants/header';
import Sidebar from '../constants/Sidebar';
import { useTheme } from '../constants/ThemeContext';
import Users from '../users/users';
import UserPermissions from '../users/UserPermissions';
import Categories from '../categories/CategoriesPage';
import SuppliersPage from '../suppliers/Suppliers';
import Units from '../unit/Unit';
import WarehousesPage from '../warehouses/WarehousesPage';
import ItemsPage from '../items/ItemsPage';
import ItemsAddPage from '../items/addItemsPage';
import CasherPos from '../pos/casher_pos';
import { getStoredUser } from '../../api/session';
import { createSale } from '../../api/cashersales/salesapi';
import AccountStatementPage from '../customer/AccountStatemen';
import ReceiptVoucherPage from '../customer/ReceiptVoucherPage';
import ReceiptVouchersListPage from '../customer/ReceiptVouchersListPage';
import CustomersPage from '../customer/CustomersPage';
import ProfitReportPage from '../report/ProfitReportPage';
import SalesReportPage from '../report/SalesReportPage';
import DebtsReportPage from '../report/DebtReportPage';
import WarehouseCountPage from '../warehouses/WarehouseCountPage';
import UserCashboxReportPage from '../report/UserCashboxReportPage';
import { BarcodeTab } from '../items/printing/barcodeTab';
import ItemBarcodePrintPage from '../items/printing/ItemBarcodePrintPage';
import SalesListsPage from '../sales/SalesListsPage';
import SettingsPage from '../settings/SettingsPage';
import { hasPermission } from '../../utils/permissionHelper';

import {
  Barcode,
  ShoppingCart,
  Layers,
  MapPin,
  Package,
  FileText,
  BarChart3,
  Users as UsersIconGroup,
  UserCheck,
  Settings,
  SlidersHorizontal,
  Home as HomeIcon,
  X,
  ShieldCheck,
  Warehouse,
  Boxes,
} from 'lucide-react';

const MAX_TABS = 5;

/* ------------------------------------------------------------------ */
/*  allModules: قائمة ثابتة كاملة — لا يُحذف منها أي عنصر أبداً        */
/*  (الاختصارات والتبويبات تعتمد عليها). الإخفاء يتم فقط على العرض.     */
/* ------------------------------------------------------------------ */
const allModules = [
  { id: 'home', title: 'الرئيسية', icon: HomeIcon, fixed: true },
  { id: 'pos', title: 'الكاشير', shortcut: 'F2', icon: ShoppingCart },
  { id: 'warehouse', title: 'المخازن', shortcut: 'F3', icon: Warehouse },
  { id: 'warehouse-count', title: 'جرد مخزني', shortcut: 'F3', icon: Warehouse },
  { id: 'categories', title: 'الاصناف', shortcut: 'F4', icon: Layers },
  { id: 'units', title: 'الوحدات', shortcut: 'F4', icon: Boxes },
  { id: 'sales', title: 'قوائم المبيعات', shortcut: 'F4', icon: Boxes },
  { id: 'suppliers', title: 'الموردين', shortcut: 'F5', icon: MapPin },
  { id: 'item', title: 'عرض المواد', shortcut: 'F11', icon: Package },
  { id: 'item-add', title: 'إضافة مادة', icon: Package , permission: 'ADD_ITEMS'},
  { id: 'invoices', title: 'الفواتير', shortcut: 'F6', icon: FileText },
  { id: 'reports', title: 'التقارير', shortcut: 'F7', icon: BarChart3 },
  { id: 'account-statement', title: 'كشف حساب', icon: FileText, hiddenByDefault: true },
  { id: 'receipt-voucher', title: 'سند قبض', icon: FileText, hiddenByDefault: true },
  { id: 'receipt-vouchers-list', title: 'السندات السابقة', icon: FileText, hiddenByDefault: true },
  { id: 'profit-report', title: 'كشف الأرباح', path: '/reports/profit-report', icon: FileText, hiddenByDefault: true },
  { id: 'sales-report', title: 'كشف المبيعات', path: '/reports/sales', icon: FileText, hiddenByDefault: true },
  { id: 'dept-report', title: 'كشف الديون', path: '/reports/debts', icon: FileText, hiddenByDefault: true },
  { id: 'customers', title: 'العملاء', shortcut: 'F8', icon: UsersIconGroup },
  { id: 'users', title: 'المستخدمون', shortcut: 'F9', icon: UserCheck },
  { id: 'cashbox-report', title: 'كشف الصندوق', icon: FileText, hiddenByDefault: true },
  { id: 'settings', title: 'الإعدادات', shortcut: 'F10', icon: Settings },
];

// The two old placeholder cards had no screens. Reports and invoices are
// available through their concrete modules and the sales history.
const available = mod => !['reports','invoices'].includes(mod.id) && canOpenPage(mod.id);
const ALL_MODULE_IDS = allModules.map((m) => m.id);
const FIXED_IDS = allModules.filter((m) => m.fixed).map((m) => m.id);
const DEFAULT_VISIBLE_IDS = allModules
  .filter((m) => !m.hiddenByDefault)
  .map((m) => m.id);

/* ------------------------------------------------------------------ */
/*  تخزين الإظهار/الإخفاء لكل مستخدم                                   */
/*  الصيغة: { visible: [...ids], known: [...ids] }                     */
/*  known = العناصر التي كانت موجودة وقت الحفظ؛ أي عنصر جديد يُضاف     */
/*  لاحقاً للنظام يظهر تلقائياً (إلا إذا hiddenByDefault).              */
/* ------------------------------------------------------------------ */
function sanitizeIds(list) {
  if (!Array.isArray(list)) return [];
  return list.filter((id) => typeof id === 'string' && ALL_MODULE_IDS.includes(id));
}

function withFixed(ids) {
  return Array.from(new Set([...FIXED_IDS, ...ids]));
}

function loadVisibleIds(storageKey) {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return DEFAULT_VISIBLE_IDS;
    const parsed = JSON.parse(raw);

    // صيغة قديمة: مصفوفة فقط
    if (Array.isArray(parsed)) {
      return withFixed(sanitizeIds(parsed));
    }

    if (parsed && Array.isArray(parsed.visible)) {
      const visible = sanitizeIds(parsed.visible);
      const known = new Set(sanitizeIds(parsed.known));
      const newlyAdded = allModules
        .filter((m) => !known.has(m.id) && !m.hiddenByDefault)
        .map((m) => m.id);
      return withFixed([...visible, ...newlyAdded]);
    }
  } catch {
    // تجاهل أي خطأ في التخزين المحلي
  }
  return DEFAULT_VISIBLE_IDS;
}

function saveVisibleIds(storageKey, ids) {
  try {
    localStorage.setItem(
      storageKey,
      JSON.stringify({ visible: withFixed(sanitizeIds(ids)), known: ALL_MODULE_IDS })
    );
  } catch {
    // تجاهل أي خطأ في التخزين المحلي
  }
}

function resolveCurrentUserKey(user) {
  const direct = user?.id ?? user?.user_id ?? user?.username ?? user?.user_name;
  if (direct !== undefined && direct !== null && String(direct).trim() !== '') {
    return String(direct);
  }
  try {
    const raw = localStorage.getItem('user') || localStorage.getItem('currentUser');
    const parsed = raw ? JSON.parse(raw) : null;
    const fallback = parsed?.id ?? parsed?.user?.id ?? parsed?.username ?? parsed?.user?.username;
    if (fallback !== undefined && fallback !== null && String(fallback).trim() !== '') {
      return String(fallback);
    }
  } catch {
    // تجاهل
  }
  return 'guest';
}

function getNextSalesTabNumber(tabs) {
  const usedNumbers = new Set();
  for (const tab of tabs) {
    if ((tab.moduleId || tab.id) === 'sales' && typeof tab.tabNumber === 'number') {
      usedNumbers.add(tab.tabNumber);
    }
  }
  let num = 1;
  while (usedNumbers.has(num)) {
    num += 1;
  }
  return num;
}

/* ------------------------------------------------------------------ */
/*  مودل تخصيص الإجراءات السريعة                                       */
/*  معرّف خارج Home حتى لا يُعاد إنشاؤه عند كل render.                 */
/* ------------------------------------------------------------------ */
function CustomizeModulesModal({ open, onClose, visibleIds, onChangeVisibleIds, onResetDefault }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const visibleSet = new Set(visibleIds);
  const shownCount = allModules.filter(m => available(m) && (m.fixed || visibleSet.has(m.id))).length;

  const toggleModule = (mod) => {
    if (mod.fixed) return;
    if (visibleSet.has(mod.id)) {
      onChangeVisibleIds(visibleIds.filter((id) => id !== mod.id));
    } else {
      onChangeVisibleIds([...visibleIds, mod.id]);
    }
  };

  return (
    <div
      dir="rtl"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="تخصيص الاختصارات"
        className="themed-page w-full max-w-xl rounded-2xl border border-page-border bg-page-panel p-5 text-page-text shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between border-b border-page-border pb-3">
          <div>
            <h2 className="text-base font-bold text-page-text">تخصيص الاختصارات</h2>
            <p className="text-xs text-page-muted">
              اختر الأقسام التي تظهر في الشاشة الرئيسية لحسابك فقط ({shownCount} من{' '}
              {allModules.length})
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-2 py-1 text-sm font-bold text-page-muted hover:bg-page-hover"
            aria-label="إغلاق"
          >
            ✕
          </button>
        </div>

        <div className="grid max-h-[60vh] grid-cols-2 gap-2.5 overflow-y-auto sm:grid-cols-3">
          {allModules.filter(available).map((mod) => {
            const checked = Boolean(mod.fixed) || visibleSet.has(mod.id);
            return (
              <label
                key={mod.id}
                title={mod.fixed ? 'عنصر ثابت لا يمكن إخفاؤه' : ''}
                className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-xs font-bold transition ${
                  mod.fixed
                    ? 'cursor-not-allowed border-page-border bg-page-subtle text-page-muted'
                    : checked
                      ? 'cursor-pointer border-page-accent bg-page-accent-soft text-page-accent-text'
                      : 'cursor-pointer border-page-border bg-page-panel text-page-secondary hover:bg-page-hover'
                }`}
              >
                <span className="truncate">{mod.title}</span>
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={Boolean(mod.fixed)}
                  onChange={() => toggleModule(mod)}
                  className="h-4 w-4 accent-page-accent"
                />
              </label>
            );
          })}
        </div>

        <div className="mt-4 flex items-center justify-between border-t border-page-border pt-3">
          <button
            type="button"
            onClick={onResetDefault}
            className="rounded-xl border border-page-border px-3.5 py-2 text-xs font-bold text-page-secondary hover:bg-page-hover"
          >
            استعادة الافتراضي
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-page-accent px-4 py-2 text-xs font-bold text-page-on-accent hover:bg-page-accent-hover"
          >
            حفظ وإغلاق
          </button>
        </div>
      </div>
    </div>
  );
}

export default function Home({ onLogout }) {
  const { theme, currentThemeKey } = useTheme();
  const [isCollapsed, setIsCollapsed] = useState(false);

  const [openTabs, setOpenTabs] = useState([
    { id: 'home', moduleId: 'home', title: 'الرئيسية', icon: HomeIcon, fixed: true },
  ]);
  const [activeTab, setActiveTab] = useState('home');
  const refreshHandlers = useMemo(() => new Set(), [activeTab]);
  const [tabNotice, setTabNotice] = useState('');
  const [customizeOpen, setCustomizeOpen] = useState(false);

  /* ----------------------- المستخدم الحالي ----------------------- */
  const storedData = (typeof getStoredUser === 'function' ? getStoredUser() : null) || {};
  const user = storedData.user || storedData;
  const currentUserKey = resolveCurrentUserKey(user);
  const storageKey = `home_visible_modules_${currentUserKey}`;

  /* ------------------- إخفاء/إظهار العناصر لكل مستخدم ------------------- */
  const [visibleModuleIds, setVisibleModuleIds] = useState(() => loadVisibleIds(storageKey));

  // إذا تغيّر المستخدم دون إعادة تحميل الصفحة، حمّل إعداداته هو
  useEffect(() => {
    setVisibleModuleIds(loadVisibleIds(storageKey));
  }, [storageKey]);

  const updateVisibleIds = useCallback(
    (nextIds) => {
      const safe = withFixed(sanitizeIds(nextIds));
      setVisibleModuleIds(safe);
      saveVisibleIds(storageKey, safe);
    },
    [storageKey]
  );

  const resetVisibleIds = useCallback(() => {
    setVisibleModuleIds(DEFAULT_VISIBLE_IDS);
    saveVisibleIds(storageKey, DEFAULT_VISIBLE_IDS);
  }, [storageKey]);

  const closeCustomize = useCallback(() => setCustomizeOpen(false), []);

// العناصر المعروضة فقط في الشاشة الرئيسية (allModules نفسها لا تتغير)
  const displayedModules = useMemo(() => {
    const visibleSet = new Set(visibleModuleIds);
    return allModules.filter(
      (mod) =>
        !mod.fixed &&
        visibleSet.has(mod.id) &&
        available(mod)
    );
  }, [visibleModuleIds]);

  /* ----------------------------- التبويبات ----------------------------- */
  const notifyTabLimit = () => {
    setTabNotice(`الحد الأقصى هو ${MAX_TABS} تبويبات مفتوحة. أغلق تبويباً لفتح تبويب جديد.`);
  };

  useEffect(() => {
    if (!tabNotice) return undefined;
    const timer = setTimeout(() => setTabNotice(''), 4000);
    return () => clearTimeout(timer);
  }, [tabNotice]);

  const handleOpenTab = (input, { forceNew = false, customTitle = '', restoredSale = null, editing = false } = {}) => {
    // البحث دائماً في allModules الكاملة (حتى لو كان العنصر مخفياً من الشاشة الرئيسية)
    const item = typeof input === 'string' ? allModules.find((m) => m.id === input) : input;
    if (!item?.id || !available(item)) {
      if (item?.id !== 'item-add' || !(hasPermission('EDITE_ITEMS') || hasPermission('EDIT_ITEMS')) || !editing) return false;
    }

    // يرجع true إذا فُتح التبويب أو فُعّل، و false إذا منع الحد الأقصى فتحه
    if (!forceNew) {
      const existingTab = openTabs.find((t) => (t.moduleId || t.id) === item.id);
      if (existingTab) {
        setActiveTab(existingTab.id);
        return true;
      }
    }

    if (openTabs.length >= MAX_TABS) {
      notifyTabLimit();
      return false;
    }

    const nextNum = item.id === 'sales' && !customTitle ? getNextSalesTabNumber(openTabs) : null;
    const tabId =
      item.id === 'sales' &&
      (forceNew || customTitle || openTabs.some((t) => (t.moduleId || t.id) === 'sales'))
        ? `${item.id}-${nextNum || 'edit'}-${Date.now().toString(36)}`
        : item.id;
    const tabTitle = customTitle || (nextNum ? `${item.title} #${nextNum}` : item.title);

    const newTab = {
      id: tabId,
      moduleId: item.id,
      title: tabTitle,
      icon: item.icon,
      ...(nextNum ? { tabNumber: nextNum } : {}),
      ...(restoredSale ? { restoredSale } : {}),
    };

    setOpenTabs((prev) => [...prev, newTab]);
    setActiveTab(tabId);
    return true;
  };

  useEffect(() => {
    const onOpenAppTab = (event) => {
      handleOpenTab(event?.detail?.id, {
        forceNew: Boolean(event?.detail?.forceNew),
        customTitle: event?.detail?.customTitle || '',
        restoredSale: event?.detail?.restoredSale || null,
      });
    };
    window.addEventListener('open-app-tab', onOpenAppTab);
    return () => window.removeEventListener('open-app-tab', onOpenAppTab);
  });

  const openBarcode = (data) => {
    if (openTabs.length >= MAX_TABS) {
      notifyTabLimit();
      return false;
    }
    const id = 'item-print-' + crypto.randomUUID();
    const title = 'طباعة باركود — ' + (data.name.trim() || 'مادة جديدة');
    setOpenTabs(tabs => [...tabs, { id, title, icon:Barcode, barcode:data, source:activeTab }]);
    setActiveTab(id);
    return true;
  };

  const handleCloseTab = (e, tabId) => {
    e?.stopPropagation();
    if (tabId === 'item-add') setSelectedEditId(null);
    const updatedTabs = openTabs.filter((t) => t.id !== tabId);
    const safeTabs =
      updatedTabs.length > 0
        ? updatedTabs
        : [{ id: 'home', moduleId: 'home', title: 'الرئيسية', icon: HomeIcon, fixed: true }];

    setOpenTabs(safeTabs);

    if (activeTab === tabId) {
      const source = openTabs.find(t => t.id === tabId)?.source;
      setActiveTab(safeTabs.find(t => t.id === source)?.id || safeTabs[safeTabs.length - 1]?.id || 'home');
    }
  };

  const [selectedEditId, setSelectedEditId] = useState(null);

  const [itemLookup, setItemLookup] = useState(null);

  const openItemLookup = (moduleId, onCreated) => {
    const alreadyOpen = openTabs.some((tab) => tab.id === moduleId);
    // A shortcut should never replace the item draft or another open tab.
    if (!alreadyOpen && openTabs.length >= MAX_TABS) {
      notifyTabLimit();
      return;
    }
    if (handleOpenTab(moduleId)) {
      setItemLookup({ moduleId, alreadyOpen, onCreated });
    }
  };

  useEffect(() => {
    if (itemLookup && activeTab !== itemLookup.moduleId) setItemLookup(null);
  }, [activeTab, itemLookup]);

  const finishItemLookup = (record) => {
    if (record) itemLookup.onCreated(record);
    if (!itemLookup.alreadyOpen) {
      setOpenTabs((tabs) => tabs.filter((tab) => tab.id !== itemLookup.moduleId));
    }
    setItemLookup(null);
    setActiveTab('item-add');
  };

  const openItemForm = (editId = null) => {
    if (handleOpenTab('item-add', { editing: Boolean(editId) })) setSelectedEditId(editId);
  };

  const closeItemForm = () => {
    setOpenTabs((tabs) => {
      const remaining = tabs.filter((t) => t.id !== 'item-add');
      if (!remaining.some((t) => t.id === 'item')) {
        remaining.push({ id: 'item', moduleId: 'item', title: 'عرض المواد', icon: Package });
      }
      return remaining;
    });
    setSelectedEditId(null);
    setActiveTab('item');
  };

  return (
    <div
      className={`themed-surface flex h-screen ${theme.bgPrimary} ${theme.textPrimary} overflow-hidden`}
      data-theme={currentThemeKey}
      dir="rtl"
    >
      <Sidebar
        activeTab={activeTab}
        setActiveTab={(id) => {
          const item = allModules.find((m) => m.id === id);
          if (item) handleOpenTab(item);
        }}
        isCollapsed={isCollapsed}
        setIsCollapsed={setIsCollapsed}
      />

      <PageRefresh.Provider value={refreshHandlers}>
      <div className={`flex-1 flex flex-col h-full overflow-hidden ${theme.bgPrimary}`}>
        <Header activeTab={activeTab} onLogout={onLogout} />

        <div
          className="themed-page flex items-center justify-between gap-3 overflow-x-auto border-b border-page-border bg-page-background px-4 py-2 text-xs select-none"
        >
          <div className="flex items-center gap-2">
            {openTabs.map((tab) => {
              const isActive = activeTab === tab.id;
              const TabIcon = tab.icon;

              return (
                <div
                  key={tab.id}
                  ref={node => { if (node && isActive) node.scrollIntoView({block:'nearest', inline:'nearest'}); }}
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex items-center gap-2 px-3.5 py-1.5 rounded-md border cursor-pointer transition-all duration-150 ${
                    isActive
                      ? 'border-page-accent bg-page-accent font-bold text-page-on-accent shadow-md'
                      : 'border-page-border bg-page-panel text-page-secondary hover:bg-page-hover hover:text-page-text'
                  }`}
                >
                  {TabIcon && (
                    <TabIcon
                      className={`h-3.5 w-3.5 ${isActive ? 'text-page-on-accent' : 'text-page-accent-text'}`}
                    />
                  )}
                  <span className="max-w-52 truncate" data-tab={tab.id} title={tab.title}>{tab.title}</span>

                  {!tab.fixed && (
                    <button
                      onClick={(e) => handleCloseTab(e, tab.id)}
                      className={`rounded-full p-0.5 transition ${isActive ? 'hover:bg-page-on-accent/20' : 'text-page-muted hover:bg-page-hover hover:text-page-text'}`}
                      title="إغلاق التبويب"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {tabNotice && (
            <span className="shrink-0 rounded-md border border-page-warning/30 bg-page-warning-soft px-2.5 py-1 text-page-label font-bold text-page-warning">
              {tabNotice}
            </span>
          )}
        </div>

        <main className={`flex-1 p-1 overflow-y-auto ${theme.bgMain} ${theme.textPrimary}`}>
          {activeTab === 'home' && (
            <div className="themed-page min-h-full bg-page-background text-page-text">
              <section aria-labelledby="home-shortcuts-title" className="mx-auto max-w-[78rem] px-4 py-6 sm:px-6 sm:py-8">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-page-border pb-4">
                  <h1 id="home-shortcuts-title" className="text-xl font-bold">الاختصارات</h1>
                  <button
                    type="button"
                    onClick={() => setCustomizeOpen(true)}
                    aria-haspopup="dialog"
                    className="inline-flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-xl border border-page-border bg-page-panel px-3.5 text-xs font-bold text-page-secondary transition-colors hover:border-page-accent hover:text-page-accent-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-page-accent"
                  >
                    <SlidersHorizontal aria-hidden="true" className="size-4 text-page-accent-text" />
                    تخصيص الاختصارات
                  </button>
                </div>

                {displayedModules.length > 0 ? (
                  <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,8.25rem),1fr))] gap-3 sm:grid-cols-[repeat(auto-fill,minmax(min(100%,10rem),1fr))]">
                    {displayedModules.map((card) => {
                      const IconComp = card.icon;
                      return (
                        <button
                          key={card.id}
                          data-module={card.id}
                          type="button"
                          onClick={() => handleOpenTab(card)}
                          className="group flex min-h-28 cursor-pointer flex-col justify-between gap-3 rounded-xl border border-page-border bg-page-panel p-3.5 text-start shadow-sm transition-colors hover:border-page-accent hover:bg-page-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-page-accent"
                        >
                          <span className="flex w-full items-start justify-between gap-2">
                            <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-page-accent-soft text-page-accent-text">
                              <IconComp aria-hidden="true" className="size-5" />
                            </span>
                            {card.shortcut && (
                              <kbd dir="ltr" className="rounded-md border border-page-border bg-page-subtle px-1.5 py-0.5 font-mono text-[10px] leading-4 text-page-secondary">
                                {card.shortcut}
                              </kbd>
                            )}
                          </span>
                          <span className="text-sm font-bold leading-6 transition-colors group-hover:text-page-accent-text">
                            {card.title}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <p className="rounded-xl border border-dashed border-page-border py-8 text-center text-sm text-page-muted">
                    اختر الأقسام من «تخصيص الاختصارات» لعرضها هنا.
                  </p>
                )}
              </section>
            </div>
          )}

          {activeTab === 'users' && (
            <div className="animate-fadeIn">
              <Users
                onOpenTab={(newTab) => {
                  const existingTab = openTabs.find((t) => t.id === newTab.id);
                  if (existingTab) {
                    setActiveTab(newTab.id);
                  } else if (openTabs.length >= MAX_TABS) {
                    notifyTabLimit();
                  } else {
                    setOpenTabs([
                      ...openTabs,
                      {
                        id: newTab.id,
                        moduleId: newTab.id,
                        title: newTab.title,
                        icon: ShieldCheck,
                        user: newTab.props.user,
                      },
                    ]);
                    setActiveTab(newTab.id);
                  }
                }}
              />
            </div>
          )}

          {activeTab.startsWith('permissions-') && (
            <div className="animate-fadeIn">
              <UserPermissions
                user={openTabs.find((t) => t.id === activeTab)?.user}
                onRoleSaved={(roleId) => {
                  setOpenTabs((tabs) => tabs.map((tab) => (
                    tab.id === activeTab && tab.user
                      ? { ...tab, user: { ...tab.user, role_id: roleId } }
                      : tab
                  )));
                }}
                onClose={() => {
                  const updatedTabs = openTabs.filter((t) => t.id !== activeTab);
                  setOpenTabs(updatedTabs);
                  setActiveTab('users');
                }}
              />
            </div>
          )}

          {activeTab === 'categories' && (
            <div className="animate-fadeIn">
              <Categories onItemLookupDone={itemLookup?.moduleId === 'categories' ? finishItemLookup : undefined} />
            </div>
          )}

          {activeTab === 'suppliers' && (
            <div className="animate-fadeIn">
              <SuppliersPage onItemLookupDone={itemLookup?.moduleId === 'suppliers' ? finishItemLookup : undefined} />
            </div>
          )}

          {activeTab === 'units' && (
            <div className="animate-fadeIn">
              <Units onItemLookupDone={itemLookup?.moduleId === 'units' ? finishItemLookup : undefined} />
            </div>
          )}

          {activeTab === 'warehouse' && (
            <div className="animate-fadeIn">
              <WarehousesPage onItemLookupDone={itemLookup?.moduleId === 'warehouse' ? finishItemLookup : undefined} />
            </div>
          )}

          {activeTab === 'item' && (
            <div className="animate-fadeIn">
              <ItemsPage
                onOpenAdd={() => openItemForm(null)}
                onOpenEdit={(id) => openItemForm(id)}
              />
            </div>
          )}

          {openTabs.some((t) => t.id === 'item-add') && (
            <div className={`p-4 ${activeTab === 'item-add' ? 'animate-fadeIn' : 'hidden'}`}>
              <PageRefresh.Provider value={activeTab === 'item-add' ? refreshHandlers : null}>
                <BarcodeTab.Provider value={activeTab === 'item-add' ? openBarcode : null}>
                  <ItemsAddPage
                    key={selectedEditId ?? 'new'}
                    editItemId={selectedEditId}
                    onOpenLookup={openItemLookup}
                    onBack={closeItemForm}
                    onSaved={closeItemForm}
                  />
                </BarcodeTab.Provider>
              </PageRefresh.Provider>
            </div>
          )}

          {openTabs
            .filter((t) => (t.moduleId || t.id) === 'sales')
            .map((tab) => (
              <div key={tab.id} className={activeTab === tab.id ? 'animate-fadeIn' : 'hidden'}>
                <PageRefresh.Provider value={activeTab === tab.id ? refreshHandlers : null}>
                  <BarcodeTab.Provider value={activeTab === tab.id ? openBarcode : null}>
                    <SalesListsPage
                      tabId={tab.id}
                      active={activeTab === tab.id}
                      initialRestoredSale={tab.restoredSale || null}
                      onOpenNewSalesTab={() => handleOpenTab('sales', { forceNew: true })}
                      onOpenRestoredSaleInNewTab={(sale) =>
                        handleOpenTab('sales', {
                          forceNew: true,
                          customTitle: 'تعديل قائمة بيع',
                          restoredSale: sale,
                        })
                      }
                    />
                  </BarcodeTab.Provider>
                </PageRefresh.Provider>
              </div>
            ))}

          {openTabs.filter(t => t.barcode).map(tab => (
            <div key={tab.id} className={activeTab === tab.id ? 'h-full' : 'hidden'}>
              <ItemBarcodePrintPage data={tab.barcode} onClose={() => handleCloseTab(null,tab.id)} />
            </div>
          ))}

          {openTabs.some(t => t.id === 'pos') && (
            <div className={activeTab === 'pos' ? 'h-full' : 'hidden'}>
              <PageRefresh.Provider value={activeTab === 'pos' ? refreshHandlers : null}>
                <BarcodeTab.Provider value={activeTab === 'pos' ? openBarcode : null}>
                  <CasherPos
                    active={activeTab === 'pos'}
                    onClose={() => {
                      const updatedTabs = openTabs.filter((t) => t.id !== 'pos');
                      setOpenTabs(
                        updatedTabs.length > 0
                          ? updatedTabs
                          : [{ id: 'home', moduleId: 'home', title: 'الرئيسية', icon: HomeIcon, fixed: true }]
                      );
                      setActiveTab('home');
                    }}
                    onCompleteSale={async (invoiceData) => {
                      return await createSale(invoiceData);
                    }}
                  />
                </BarcodeTab.Provider>
              </PageRefresh.Provider>
            </div>
          )}

          {activeTab === 'account-statement' && (
            <div className="animate-fadeIn">
              <AccountStatementPage />
            </div>
          )}

          {activeTab === 'receipt-voucher' && (
            <div className="animate-fadeIn">
              <ReceiptVoucherPage
                onOpenVouchersList={() => handleOpenTab('receipt-vouchers-list')}
              />
            </div>
          )}

          {activeTab === 'receipt-vouchers-list' && (
            <div className="animate-fadeIn">
              <ReceiptVouchersListPage
                onOpenNewVoucher={() => handleOpenTab('receipt-voucher')}
              />
            </div>
          )}

          {activeTab === 'customers' && (
            <div className="animate-fadeIn">
              <CustomersPage />
            </div>
          )}

          {activeTab === 'profit-report' && (
            <div className="animate-fadeIn">
              <ProfitReportPage />
            </div>
          )}

          {activeTab === 'sales-report' && (
            <div className="animate-fadeIn">
              <SalesReportPage />
            </div>
          )}

          {activeTab === 'dept-report' && (
            <div className="animate-fadeIn">
              <DebtsReportPage />
            </div>
          )}

          {openTabs.some(t => t.id === 'warehouse-count') && (
            <div className={activeTab === 'warehouse-count' ? 'animate-fadeIn' : 'hidden'}>
              <PageRefresh.Provider value={activeTab === 'warehouse-count' ? refreshHandlers : null}>
                <BarcodeTab.Provider value={activeTab === 'warehouse-count' ? openBarcode : null}>
                  <WarehouseCountPage />
                </BarcodeTab.Provider>
              </PageRefresh.Provider>
            </div>
          )}

          {activeTab === 'cashbox-report' && (
            <div className="animate-fadeIn">
              <UserCashboxReportPage />
            </div>
          )}

          {activeTab === 'settings' && (
            <div className="animate-fadeIn">
              <SettingsPage />
            </div>
          )}

          {activeTab !== 'home' &&
            activeTab !== 'users' &&
            !activeTab.startsWith('permissions-') &&
            !activeTab.startsWith('categories') &&
            !activeTab.startsWith('suppliers') &&
            !activeTab.startsWith('units') &&
            !activeTab.startsWith('warehouse') &&
            !activeTab.startsWith('item') &&
            !activeTab.startsWith('pos') &&
            !activeTab.startsWith('account-statemen') &&
            !activeTab.startsWith('receipt-voucher') &&
            !activeTab.startsWith('receipt-vouchers-list') &&
            !activeTab.startsWith('customers') &&
            !activeTab.startsWith('profit-report') &&
            !activeTab.startsWith('sales-report') &&
            !activeTab.startsWith('dept-report') &&
            !activeTab.startsWith('cashbox-report') &&
            !activeTab.startsWith('sales') &&

            !activeTab.startsWith('settings') &&
            (() => {
              const currentModule = allModules.find((m) => m.id === activeTab);
              return (
                <div className="themed-page flex h-full flex-col items-center justify-center bg-page-background py-12 text-center text-page-text">
                  <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl border border-page-accent/25 bg-page-accent-soft text-page-accent-text shadow-inner">
                    {React.createElement(currentModule?.icon || FileText, { className: 'w-8 h-8' })}
                  </div>
                  <h2 className="mb-2 text-xl font-bold">
                    شاشة {currentModule?.title || 'النظام'}
                  </h2>
                  <p className="max-w-md text-sm text-page-muted">
                    جاري العمل على تجهيز محتوى هذه الشاشة وربطها بقاعدة بيانات SQL Server والـ Backend
                    قريباً.
                  </p>
                  <button
                    onClick={() => setActiveTab('home')}
                    className="mt-6 rounded-xl bg-page-accent px-5 py-2.5 text-xs font-bold text-page-on-accent shadow-lg transition hover:bg-page-accent-hover"
                  >
                    العودة إلى الرئيسية
                  </button>
                </div>
              );
            })()}
        </main>
      </div>
      </PageRefresh.Provider>

      <CustomizeModulesModal
        open={customizeOpen}
        onClose={closeCustomize}
        visibleIds={visibleModuleIds}
        onChangeVisibleIds={updateVisibleIds}
        onResetDefault={resetVisibleIds}
      />
    </div>
  );
}
