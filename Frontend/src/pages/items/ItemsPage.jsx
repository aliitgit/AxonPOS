import { usePageData } from '../constants/pageRefresh';
import React, { useCallback, useMemo, useState } from 'react';
import ThemedPage from '../constants/ThemedPage';
import { getItems, deleteItem } from '../../api/items/itemapi';
import { hasPermission } from '../../utils/permissionHelper'; // حسب مسار الملف لديك
import {
  AlertCircle,
  Barcode,
  CheckCircle2,
  ChevronDown,
  Columns3,
  Filter,
  Layers3,
  Loader2,
  MapPin,
  Package,
  PackageSearch,
  Pencil,
  RefreshCw,
  Search,
  ShieldCheck,
  Store,
  Tags,
  Trash2,
  Truck,
  X,
} from 'lucide-react';

const COLUMN_OPTIONS = [
  { key: 'name', label: 'اسم المادة', width: 'min-w-[220px]' },
  { key: 'warehouse', label: 'المخزن', width: 'min-w-[145px]' },
  { key: 'supplier', label: 'المورد', width: 'min-w-[155px]' },
  { key: 'barcode', label: 'الباركود', width: 'min-w-[165px]' },
  { key: 'purchase', label: 'سعر الشراء', width: 'min-w-[125px]' },
  { key: 'sell', label: 'سعر البيع', width: 'min-w-[125px]' },
  { key: 'profit', label: 'ربح المادة', width: 'min-w-[125px]' },
  { key: 'code', label: 'كود المادة', width: 'min-w-[155px]' },
  { key: 'quantity', label: 'الكمية', width: 'min-w-[115px]' },
  { key: 'status', label: 'الحالة', width: 'min-w-[110px]' },
];

const INITIAL_COLUMNS = COLUMN_OPTIONS.reduce((result, column) => {
  result[column.key] = true;
  return result;
}, {});

const toNumber = (value) => {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

const formatNumber = (value) => {
  const number = toNumber(value);
  if (number === null) return '—';
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(number);
};

const isEnabled = (value) => value === true || value === 1 || value === '1' || value === 'true';

// كمية على مستوى المادة إن أعادها الـ API (مخزون فعلي مستقبلاً)
const getItemQuantity = (item) => item?.quantity ?? item?.stock_quantity ?? null;

const getItemCodes = (item) => Array.isArray(item?.codes)
  ? item.codes.map((code) => code?.code_value).filter(Boolean)
  : [];

const getPackagingForDisplay = (item, selectedTier) => {
  const packagings = Array.isArray(item?.packagings) ? item.packagings : [];
  if (!packagings.length) return null;

  if (selectedTier !== 'all') {
    return packagings.find((packaging) => String(packaging.tier_level) === String(selectedTier)) || null;
  }

  return packagings.find((packaging) => isEnabled(packaging.is_default_sale))
    || packagings.find((packaging) => Number(packaging.tier_level) === 1)
    || packagings[0];
};

const IconTile = ({ children, tone = 'teal' }) => {
  const tones = {
    teal: 'bg-page-accent-soft text-page-accent-text',
    blue: 'bg-page-accent-soft text-page-accent-text',
    violet: 'bg-page-info-soft text-page-info',
    amber: 'bg-page-warning-soft text-page-warning',
  };
  return <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${tones[tone] || tones.teal}`}>{children}</div>;
};

export default function ItemsPage({ onOpenAdd, onOpenEdit })  {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState(null);
  const [deletingId, setDeletingId] = useState(null);

  const [searchTerm, setSearchTerm] = useState('');
  const [selectedWarehouse, setSelectedWarehouse] = useState('all');
  const [selectedSupplier, setSelectedSupplier] = useState('all');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [selectedPackaging, setSelectedPackaging] = useState('all');
  const [selectedStatus, setSelectedStatus] = useState('all');
  const [isFilterPanelOpen, setIsFilterPanelOpen] = useState(false);
  const [visibleColumns, setVisibleColumns] = useState(INITIAL_COLUMNS);
  const [isColumnMenuOpen, setIsColumnMenuOpen] = useState(false);

  const showToast = useCallback((message, type = 'success') => {
    setToast({ message, type });
    window.setTimeout(() => setToast(null), 3500);
  }, []);

  const fetchItemsData = usePageData(async (current, background, isRefresh = background) => {
    try {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError('');
      const response = await getItems();
      if (!current()) return;
      if (response?.success) {
        setItems(Array.isArray(response.items) ? response.items : []);
      } else {
        throw new Error('تعذر تحميل قائمة المواد من الخادم.');
      }
    } catch (err) {
      if (!current()) return;
      if (background) throw err;
      if (isRefresh) {
        showToast(err?.message || 'تعذر تحديث قائمة المواد.', 'error');
        return;
      }
      setError(`حدث خطأ أثناء الاتصال بالخادم: ${err?.message || 'خطأ غير معروف'}`);
    } finally {
      if (current()) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  const warehouses = useMemo(() => {
    const unique = new Map();
    items.forEach((item) => {
      if (item?.warehouse_id !== null && item?.warehouse_id !== undefined && item?.warehouse_name) {
        unique.set(String(item.warehouse_id), item.warehouse_name);
      }
    });
    return Array.from(unique, ([id, name]) => ({ id, name }));
  }, [items]);

  const suppliers = useMemo(() => {
    const unique = new Map();
    items.forEach((item) => {
      if (item?.supplier_name) {
        const key = item.supplier_id !== null && item.supplier_id !== undefined
          ? String(item.supplier_id)
          : `name:${item.supplier_name}`;
        unique.set(key, item.supplier_name);
      }
    });
    return Array.from(unique, ([id, name]) => ({ id, name }));
  }, [items]);

  const categories = useMemo(() => {
    const unique = new Map();
    items.forEach((item) => {
      if (item?.category_name) {
        unique.set(String(item.category_id ?? item.category_name), item.category_name);
      }
    });
    return Array.from(unique, ([id, name]) => ({ id, name }));
  }, [items]);

  const packagingTiers = useMemo(() => {
    const unique = new Map();
    items.forEach((item) => {
      (item?.packagings || []).forEach((packaging) => {
        if (packaging?.tier_level !== null && packaging?.tier_level !== undefined) {
          const tier = String(packaging.tier_level);
          const label = packaging.unit_name
            ? `التعبئة ${tier} · ${packaging.unit_name}`
            : `التعبئة ${tier}`;
          if (!unique.has(tier)) unique.set(tier, label);
        }
      });
    });
    return Array.from(unique, ([id, label]) => ({ id, label }));
  }, [items]);

  const filteredItems = useMemo(() => {
    const keyword = searchTerm.trim().toLocaleLowerCase();

    return items.filter((item) => {
      const codes = getItemCodes(item);
      const packagings = Array.isArray(item?.packagings) ? item.packagings : [];
      const searchableValues = [
        item?.name,
        item?.warehouse_name,
        item?.supplier_name,
        item?.category_name,
        ...codes,
        ...packagings.map((packaging) => packaging?.barcode),
      ];
      const matchesSearch = !keyword || searchableValues.some((value) =>
        String(value || '').toLocaleLowerCase().includes(keyword),
      );

      const matchesWarehouse = selectedWarehouse === 'all'
        || String(item?.warehouse_id ?? '') === selectedWarehouse;
      const supplierKey = item?.supplier_id !== null && item?.supplier_id !== undefined
        ? String(item.supplier_id)
        : `name:${item?.supplier_name || ''}`;
      const matchesSupplier = selectedSupplier === 'all' || supplierKey === selectedSupplier;
      const categoryKey = String(item?.category_id ?? item?.category_name ?? '');
      const matchesCategory = selectedCategory === 'all' || categoryKey === selectedCategory;
      const matchesPackaging = selectedPackaging === 'all'
        || packagings.some((packaging) => String(packaging?.tier_level) === selectedPackaging);
      const matchesStatus = selectedStatus === 'all'
        || (selectedStatus === 'active' ? isEnabled(item?.is_active) : !isEnabled(item?.is_active));

      return matchesSearch && matchesWarehouse && matchesSupplier && matchesCategory && matchesPackaging && matchesStatus;
    });
  }, [items, searchTerm, selectedWarehouse, selectedSupplier, selectedCategory, selectedPackaging, selectedStatus]);

  const activeCount = items.filter((item) => isEnabled(item?.is_active)).length;
  const inactiveCount = items.length - activeCount;
  const displayedColumns = COLUMN_OPTIONS.filter((column) => visibleColumns[column.key]);
  const activeFilterCount = [
    selectedWarehouse !== 'all',
    selectedSupplier !== 'all',
    selectedCategory !== 'all',
    selectedPackaging !== 'all',
    selectedStatus !== 'all',
  ].filter(Boolean).length;

  const resetFilters = () => {
    setSearchTerm('');
    setSelectedWarehouse('all');
    setSelectedSupplier('all');
    setSelectedCategory('all');
    setSelectedPackaging('all');
    setSelectedStatus('all');
  };

  const toggleColumn = (key) => {
    setVisibleColumns((current) => ({ ...current, [key]: !current[key] }));
  };

  const handleDelete = async (id) => {
    if (!window.confirm('هل أنت متأكد من حذف هذه المادة؟')) return;

    try {
      setDeletingId(id);
      const response = await deleteItem(id);
      if (response?.success) {
        setItems((current) => current.filter((item) => item.id !== id));
        showToast('تم حذف المادة بنجاح.');
      } else {
        showToast('تعذر حذف المادة. حاول مرة أخرى.', 'error');
      }
    } catch (err) {
      showToast(`حدث خطأ أثناء الحذف: ${err?.message || 'خطأ غير معروف'}`, 'error');
    } finally {
      setDeletingId(null);
    }
  };

  const renderCell = (key, item) => {
    const packaging = getPackagingForDisplay(item, selectedPackaging);
    const codes = getItemCodes(item);
    // الكمية: حقل مباشر من الـ API إن وُجد، وإلا الكمية الافتتاحية للتعبئة المعروضة
// الكمية تتبع التعبئة المعروضة (وبالتالي فلتر "التعبئة")
const quantity = getItemQuantity(item) ?? toNumber(packaging?.opening_quantity);
    const purchase = toNumber(packaging?.purchase_price);
    const cost = toNumber(packaging?.cost_price) ?? purchase;
    const sell = toNumber(packaging?.sell_price);
    const profit = sell !== null && cost !== null ? sell - cost : null;

    switch (key) {
      case 'name':
        return (
          <div className="min-w-[190px]">
            <div className="flex items-center gap-3">
              
              <div className="min-w-0">
                <p className="truncate text-sm font-extrabold text-page-text">{item?.name || 'مادة بدون اسم'}</p>
                {/* <p className="mt-1 text-page-caption text-page-muted">معرّف المادة · #{item?.id ?? '—'}</p> */}
                {item?.category_name && <span className="mt-1 inline-flex rounded-md bg-page-info-soft px-2 py-0.5 text-page-caption font-bold text-page-info">{item.category_name}</span>}
              </div>
            </div>
          </div>
        );
      case 'warehouse':
        return <span className="inline-flex items-center gap-1.5 rounded-lg bg-page-accent-soft px-2.5 py-1.5 text-xs font-semibold text-page-accent-text">{item?.warehouse_name || 'غير محدد'}</span>;
      case 'supplier':
        return <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-page-secondary">{item?.supplier_name || 'غير محدد'}</span>;
case 'barcode':
  return packaging?.barcode ? (
    <div className="min-w-[145px]">
      <div className="inline-flex items-center gap-2 rounded-lg border border-page-border/80 bg-page-subtle px-2.5 py-1.5" dir="ltr">
        <Barcode className="h-3.5 w-3.5 text-page-muted" />
        <span className="tabular-nums text-xs font-semibold text-page-secondary">{packaging.barcode}</span>
      </div>
      <p className="mt-1 text-page-caption text-page-muted">{packaging.unit_name || `التعبئة ${packaging.tier_level ?? ''}`}</p>
    </div>
  ) : <span className="text-xs text-page-muted">لا يوجد باركود</span>;
      case 'purchase':
        return <span className="text-sm font-bold tabular-nums text-page-danger">{formatNumber(purchase)}</span>;
      case 'sell':
        return <span className="text-sm font-bold tabular-nums text-page-success">{formatNumber(sell)}</span>;
      case 'profit':
        return profit === null
          ? <span className="text-xs text-page-muted">—</span>
          : <span className={`inline-flex rounded-lg px-2.5 py-1.5 text-xs font-extrabold tabular-nums ${profit >= 0 ? 'bg-page-success-soft text-page-success' : 'bg-page-danger-soft text-page-danger'}`}>{formatNumber(profit)}</span>;
      case 'code':
        return codes.length ? (
          <div className="flex max-w-[190px] flex-wrap gap-1.5" dir="ltr">
            {codes.slice(0, 2).map((code, index) => <span key={`${code}-${index}`} className="rounded-md border border-page-border/80 bg-page-subtle px-2 py-1 tabular-nums text-page-caption font-semibold text-page-secondary">{code}</span>)}
            {codes.length > 2 && <span className="rounded-md bg-page-subtle px-2 py-1 text-page-caption font-bold text-page-muted">+{codes.length - 2}</span>}
          </div>
        ) : <span className="text-xs text-page-muted">لا يوجد كود</span>;
      case 'quantity':
        return quantity === null || quantity === undefined || quantity === ''
          ? <span title="خدمة جلب المواد الحالية لا تعيد كمية المخزون بعد" className="inline-flex rounded-lg bg-page-warning-soft px-2.5 py-1.5 text-page-caption font-bold text-page-warning">غير متاحة من API</span>
          : <span className="text-sm font-extrabold tabular-nums text-page-text">{formatNumber(quantity)}</span>;
      case 'status':
        return isEnabled(item?.is_active)
          ? <span className="inline-flex items-center gap-2 rounded-full border border-page-success/25 bg-page-success-soft/80 px-3 py-1.5 text-xs font-extrabold text-page-success"><span className="h-2 w-2 rounded-full bg-page-success ring-2 ring-page-success/20" />نشطة</span>
          : <span className="inline-flex items-center gap-2 rounded-full border border-page-border bg-page-subtle px-3 py-1.5 text-xs font-bold text-page-secondary"><span className="h-2 w-2 rounded-full bg-page-muted ring-2 ring-page-border" />متوقفة</span>;
      default:
        return null;
    }
  };

  return (
    <ThemedPage className="relative w-full space-y-4 p-3 sm:p-4">
      {toast && (
        <div className={`fixed left-1/2 top-4 z-[100] flex w-[calc(100%-2rem)] max-w-md -translate-x-1/2 items-center gap-3 rounded-2xl border px-4 py-3 shadow-2xl ${toast.type === 'error' ? 'border-page-danger/40 bg-page-panel' : 'border-page-success/40 bg-page-panel'}`}>
          <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${toast.type === 'error' ? 'bg-page-danger-soft text-page-danger' : 'bg-page-success-soft text-page-success'}`}>
            {toast.type === 'error' ? <AlertCircle className="h-5 w-5" /> : <CheckCircle2 className="h-5 w-5" />}
          </div>
          <p className="flex-1 text-xs font-bold text-page-secondary">{toast.message}</p>
          <button type="button" onClick={() => setToast(null)} className="rounded-lg p-1 text-page-muted transition hover:bg-page-hover hover:text-page-secondary" aria-label="إغلاق الإشعار"><X className="h-4 w-4" /></button>
        </div>
      )}

      {/* Page heading */}
      <section className="flex flex-col gap-4 rounded-[22px] border border-page-border/80 bg-page-panel p-4 shadow-[0_8px_28px_rgba(31,55,83,0.05)] sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div className="flex items-center gap-4">
          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-page-accent-soft text-page-accent-text">
            <PackageSearch className="h-7 w-7" strokeWidth={1.8} />
          </div>
          <div>
            <div className="mb-1 flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-extrabold tracking-tight text-page-text sm:text-2xl">دليل المواد والمخزون</h1>
              <span className="rounded-full border border-page-accent/25 bg-page-accent-soft px-2.5 py-1 text-page-caption font-bold text-page-accent-text">إدارة المنتجات</span>
            </div>
            <p className="text-xs leading-6 text-page-muted sm:text-sm">استعراض المواد وتفاصيل التعبئات والأسعار والأكواد المرتبطة بها.</p>
          </div>
        </div>
       {(() => {
  const canAdd = hasPermission('ADD_ITEMS');
  return (
    <button
      type="button"
      onClick={() => canAdd && onOpenAdd?.()}
      disabled={!canAdd}
      title={canAdd ? "إضافة مادة جديدة" : "عذراً، ليس لديك صلاحية لإضافة مواد جديدة"}
      className={`inline-flex items-center justify-center gap-2 rounded-xl px-5 py-3 text-sm font-bold transition-all duration-200 ${
        !canAdd 
          ? 'bg-page-subtle text-page-muted border border-page-border/60 cursor-not-allowed select-none shadow-none opacity-70' 
          : 'bg-page-accent text-page-on-accent shadow-md hover:-translate-y-0.5 hover:bg-page-accent-hover hover:shadow-lg'
      }`}
    >
      إضافة مادة جديدة
      <span className="text-lg leading-none">+</span>
    </button>
  );
})()}
      </section>

      {/* Summary cards */}
      <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="flex items-center gap-3 rounded-2xl border border-page-border/80 bg-page-panel px-4 py-4 shadow-sm">
          <IconTile tone="teal"><Package className="h-5 w-5" /></IconTile>
          <div><p className="text-xs font-medium text-page-muted">إجمالي المواد</p><p className="mt-1 text-xl font-extrabold tabular-nums text-page-text">{items.length}</p></div>
        </div>
        <div className="flex items-center gap-3 rounded-2xl border border-page-border/80 bg-page-panel px-4 py-4 shadow-sm">
          <IconTile tone="blue"><CheckCircle2 className="h-5 w-5" /></IconTile>
          <div><p className="text-xs font-medium text-page-muted">مواد نشطة</p><p className="mt-1 text-xl font-extrabold tabular-nums text-page-text">{activeCount}</p></div>
        </div>
        <div className="flex items-center gap-3 rounded-2xl border border-page-border/80 bg-page-panel px-4 py-4 shadow-sm">
          <IconTile tone="amber"><Layers3 className="h-5 w-5" /></IconTile>
          <div><p className="text-xs font-medium text-page-muted">الأصناف الرئيسية</p><p className="mt-1 text-xl font-extrabold tabular-nums text-page-text">{categories.length}</p></div>
        </div>
        <div className="flex items-center gap-3 rounded-2xl border border-page-border/80 bg-page-panel px-4 py-4 shadow-sm">
          <IconTile tone="violet"><AlertCircle className="h-5 w-5" /></IconTile>
          <div><p className="text-xs font-medium text-page-muted">مواد متوقفة</p><p className="mt-1 text-xl font-extrabold tabular-nums text-page-text">{inactiveCount}</p></div>
        </div>
      </section>

      {/* Search, advanced filters and table customization */}
      <section className="rounded-[22px] border border-page-border/90 bg-page-panel p-4 shadow-[0_8px_28px_rgba(31,55,83,0.04)] sm:p-5">
        <div className="mb-4 flex flex-col gap-3 border-b border-page-border pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-page-accent-soft text-page-accent-text"><Search className="h-4 w-4" /></div>
            <div>
              <h2 className="text-sm font-extrabold text-page-text">البحث في دليل المواد</h2>
              <p className="mt-0.5 text-page-label text-page-muted">ابحث بالاسم أو الباركود أو كود المادة، واستخدم التصفية عند الحاجة</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <button
                type="button"
                aria-expanded={isFilterPanelOpen}
                onClick={() => setIsFilterPanelOpen((open) => !open)}
                className={`inline-flex h-10 items-center gap-2 rounded-xl border px-3.5 text-xs font-bold transition ${isFilterPanelOpen || activeFilterCount ? 'border-page-accent/40 bg-page-accent-soft text-page-accent-text' : 'border-page-border bg-page-panel text-page-secondary hover:border-page-accent hover:bg-page-accent-soft hover:text-page-accent-text'}`}
              >
                <Filter className="h-4 w-4" />
                تصفية متقدمة
                {activeFilterCount > 0 && <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-page-accent px-1.5 text-page-caption font-extrabold text-page-on-accent">{activeFilterCount}</span>}
                <ChevronDown className={`h-3.5 w-3.5 transition-transform duration-200 ${isFilterPanelOpen ? 'rotate-180' : ''}`} />
              </button>
            </div>
            <div className="relative">
              <button type="button" onClick={() => setIsColumnMenuOpen((open) => !open)} className="inline-flex h-10 items-center gap-2 rounded-xl border border-page-border bg-page-panel px-3.5 text-xs font-bold text-page-secondary transition hover:border-page-accent hover:bg-page-accent-soft hover:text-page-accent-text">
                <Columns3 className="h-4 w-4" /> تخصيص الأعمدة <ChevronDown className={`h-3.5 w-3.5 transition ${isColumnMenuOpen ? 'rotate-180' : ''}`} />
              </button>
              {isColumnMenuOpen && (
                <>
                  <button type="button" aria-label="إغلاق قائمة الأعمدة" className="fixed inset-0 z-20 cursor-default" onClick={() => setIsColumnMenuOpen(false)} />
                  <div className="absolute left-0 top-12 z-30 w-64 rounded-2xl border border-page-border bg-page-panel p-3 shadow-xl">
                    <div className="mb-2 flex items-center justify-between border-b border-page-border pb-2"><p className="text-xs font-extrabold text-page-text">الأعمدة الظاهرة</p><button type="button" onClick={() => setVisibleColumns(INITIAL_COLUMNS)} className="text-page-caption font-bold text-page-accent-text hover:text-page-accent-text">إظهار الكل</button></div>
                    <div className="grid grid-cols-2 gap-2">
                      {COLUMN_OPTIONS.map((column) => (
                        <label key={column.key} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-2 text-page-label font-semibold text-page-secondary transition hover:bg-page-hover">
                          <input type="checkbox" checked={!!visibleColumns[column.key]} onChange={() => toggleColumn(column.key)} className="h-3.5 w-3.5 rounded border-page-border accent-page-accent" />
                          {column.label}
                        </label>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </div>
            <button type="button" onClick={() => fetchItemsData(true)} disabled={loading || refreshing} className="inline-flex h-10 items-center gap-2 rounded-xl border border-page-border bg-page-panel px-3.5 text-xs font-bold text-page-secondary transition hover:border-page-accent hover:bg-page-accent-soft hover:text-page-accent-text disabled:cursor-not-allowed disabled:opacity-50">
              <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} /> تحديث البيانات
            </button>
          </div>
        </div>

        <div className="relative">
          <Search className="pointer-events-none absolute right-4 top-1/2 h-4 w-4 -translate-y-1/2 text-page-muted" />
          <input type="text" value={searchTerm} onChange={(event) => setSearchTerm(event.target.value)} placeholder="ابحث باسم المادة أو الباركود أو كود المادة..." className="h-12 w-full rounded-xl border border-page-border bg-page-subtle/80 py-2 pr-11 pl-11 text-sm text-page-text outline-none transition placeholder:text-page-muted hover:border-page-muted/60 focus:border-page-accent focus:bg-page-panel focus:ring-4 focus:ring-page-accent-soft" />
          {searchTerm && <button type="button" onClick={() => setSearchTerm('')} className="absolute left-3 top-1/2 -translate-y-1/2 rounded-md p-1 text-page-muted hover:bg-page-hover hover:text-page-secondary" aria-label="مسح البحث"><X className="h-3.5 w-3.5" /></button>}
        </div>

        <div className={`grid transition-all duration-300 ease-in-out ${isFilterPanelOpen ? 'mt-4 grid-rows-[1fr] opacity-100' : 'mt-0 grid-rows-[0fr] opacity-0'}`}>
          <div className="min-h-0 overflow-hidden">
            <div className="rounded-2xl border border-page-border bg-page-subtle/80 p-3 sm:p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-extrabold text-page-text">تصفية النتائج</p>
                  <p className="mt-0.5 text-page-caption text-page-muted">يمكنك الجمع بين أكثر من معيار لتضييق النتائج</p>
                </div>
                <button type="button" onClick={resetFilters} className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-page-label font-bold text-page-danger transition hover:bg-page-danger-soft">
                  <X className="h-3.5 w-3.5" /> مسح جميع الفلاتر
                </button>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
                <div>
                  <label className="mb-1.5 flex items-center gap-1.5 text-page-label font-bold text-page-secondary"><Store className="h-3.5 w-3.5 text-page-muted" /> المخزن</label>
                  <select value={selectedWarehouse} onChange={(event) => setSelectedWarehouse(event.target.value)} className="h-10 w-full rounded-xl border border-page-border bg-page-panel px-3 text-xs font-semibold text-page-secondary outline-none transition focus:border-page-accent focus:ring-4 focus:ring-page-accent-soft">
                    <option value="all">جميع المخازن</option>{warehouses.map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className="mb-1.5 flex items-center gap-1.5 text-page-label font-bold text-page-secondary"><Truck className="h-3.5 w-3.5 text-page-muted" /> المورد</label>
                  <select value={selectedSupplier} onChange={(event) => setSelectedSupplier(event.target.value)} className="h-10 w-full rounded-xl border border-page-border bg-page-panel px-3 text-xs font-semibold text-page-secondary outline-none transition focus:border-page-accent focus:ring-4 focus:ring-page-accent-soft">
                    <option value="all">جميع الموردين</option>{suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className="mb-1.5 flex items-center gap-1.5 text-page-label font-bold text-page-secondary"><Tags className="h-3.5 w-3.5 text-page-muted" /> الصنف الرئيسي</label>
                  <select value={selectedCategory} onChange={(event) => setSelectedCategory(event.target.value)} className="h-10 w-full rounded-xl border border-page-border bg-page-panel px-3 text-xs font-semibold text-page-secondary outline-none transition focus:border-page-accent focus:ring-4 focus:ring-page-accent-soft">
                    <option value="all">جميع الأصناف</option>{categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className="mb-1.5 flex items-center gap-1.5 text-page-label font-bold text-page-secondary"><Layers3 className="h-3.5 w-3.5 text-page-muted" /> التعبئة</label>
                  <select value={selectedPackaging} onChange={(event) => setSelectedPackaging(event.target.value)} className="h-10 w-full rounded-xl border border-page-border bg-page-panel px-3 text-xs font-semibold text-page-secondary outline-none transition focus:border-page-accent focus:ring-4 focus:ring-page-accent-soft">
                    <option value="all">التعبئة الافتراضية</option>{packagingTiers.map((tier) => <option key={tier.id} value={tier.id}>{tier.label}</option>)}
                  </select>
                </div>
                <div>
                  <label className="mb-1.5 flex items-center gap-1.5 text-page-label font-bold text-page-secondary"><ShieldCheck className="h-3.5 w-3.5 text-page-muted" /> حالة المادة</label>
                  <select value={selectedStatus} onChange={(event) => setSelectedStatus(event.target.value)} className="h-10 w-full rounded-xl border border-page-border bg-page-panel px-3 text-xs font-semibold text-page-secondary outline-none transition focus:border-page-accent focus:ring-4 focus:ring-page-accent-soft">
                    <option value="all">كل الحالات</option><option value="active">نشطة فقط</option><option value="inactive">متوقفة فقط</option>
                  </select>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-page-border pt-3">
          <p className="text-page-label text-page-muted">نتائج العرض: <strong className="font-extrabold tabular-nums text-page-text">{filteredItems.length}</strong> من أصل <strong className="font-extrabold tabular-nums text-page-text">{items.length}</strong> مادة</p>
          <p className="text-page-caption text-page-muted">التعبئة الافتراضية تعرض تعبئة البيع المحددة، أو التعبئة الأولى عند عدم وجودها</p>
        </div>
      </section>

      {/* Items table */}
      <section className="overflow-hidden rounded-[22px] border border-page-border/90 bg-page-panel shadow-[0_10px_35px_rgba(31,55,83,0.06)]">
        <div className="flex flex-col gap-2 border-b border-page-border px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div>
            <div className="flex items-center gap-2"><h2 className="text-base font-extrabold text-page-text">جدول تفاصيل المواد</h2><span className="rounded-lg bg-page-subtle px-2 py-1 text-page-caption font-bold tabular-nums text-page-secondary">{filteredItems.length} سجل</span></div>
            <p className="mt-1 text-page-label text-page-muted">كل معلومة معروضة في عمود مستقل لتسهيل القراءة والمراجعة</p>
          </div>
          <div className="flex items-center gap-2 text-page-caption font-semibold text-page-muted"><MapPin className="h-3.5 w-3.5" /> عرض أفقي قابل للتمرير عند ضيق الشاشة</div>
        </div>

        {loading ? (
          <div className="m-4 flex min-h-[280px] flex-col items-center justify-center gap-3 rounded-[20px] border border-page-border bg-page-panel px-5 text-page-muted">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-page-accent-soft text-page-accent-text"><Loader2 className="h-6 w-6 animate-spin" /></div>
            <p className="text-sm font-semibold">جارٍ تحميل بيانات المواد...</p>
          </div>
        ) : error ? (
          <div className="m-4 flex min-h-[260px] flex-col items-center justify-center rounded-[20px] border border-page-border bg-page-panel px-5 text-center">
            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-page-danger-soft text-page-danger"><AlertCircle className="h-6 w-6" /></div>
            <p className="max-w-lg text-sm font-bold text-page-danger">{error}</p>
            <button type="button" onClick={() => fetchItemsData()} className="mt-4 rounded-xl bg-page-accent px-4 py-2.5 text-xs font-bold text-page-on-accent transition hover:bg-page-accent-hover">إعادة المحاولة</button>
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="m-4 flex min-h-[260px] flex-col items-center justify-center rounded-[20px] border border-page-border bg-page-panel px-5 text-center">
            <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-page-subtle text-page-muted"><PackageSearch className="h-7 w-7" /></div>
            <h3 className="text-sm font-extrabold text-page-text">لا توجد مواد مطابقة</h3>
            <p className="mt-1 text-xs text-page-muted">غيّر كلمات البحث أو خيارات التصفية لعرض نتائج أخرى.</p>
            <button type="button" onClick={resetFilters} className="mt-4 rounded-xl border border-page-border px-4 py-2 text-xs font-bold text-page-secondary transition hover:bg-page-hover">مسح جميع الفلاتر</button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1450px] border-collapse text-right">
              <thead>
                <tr className="bg-page-subtle text-page-label font-extrabold text-page-muted">
                  <th className="w-14 border-l border-page-border px-3 py-4 text-center">ت</th>
                  {displayedColumns.map((column) => <th key={column.key} className={`${column.width} border-l border-page-border px-4 py-4`}>{column.label}</th>)}
                  <th className="w-28 min-w-[112px] px-3 py-4 text-center">الإجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-page-border">
                {filteredItems.map((item, index) => (
                  <tr key={item.id} className="group transition-colors duration-150 odd:bg-page-subtle/35 hover:bg-page-accent-soft/50">
                    <td className="border-l border-page-border px-3 py-4 text-center"><span className="inline-flex h-7 min-w-7 items-center justify-center rounded-lg bg-page-subtle px-2 text-page-caption font-bold tabular-nums text-page-muted">{String(index + 1).padStart(2, '0')}</span></td>
                    {displayedColumns.map((column) => (
                      <td key={column.key} className="border-l border-page-border px-4 py-4 align-middle">{renderCell(column.key, item)}</td>
                    ))}
                    <td className="w-28 min-w-[112px] px-3 py-4 text-center align-middle">
                      <div className="flex items-center justify-center gap-2">


                        {/* زر التعديل */}
{(() => {
  const canEdit = hasPermission('EDITE_ITEMS');
  return (
    <button 
      type="button" 
      onClick={() => canEdit && onOpenEdit(item.id)}
      disabled={!canEdit}
      title={canEdit ? "تعديل المادة" : "عذراً، ليس لديك صلاحية لتعديل المواد"}
      className={`flex h-9 w-9 items-center justify-center rounded-xl border transition-all duration-200 ${
        !canEdit 
          ? 'border-page-border/60 bg-page-subtle/50 text-page-muted/50 cursor-not-allowed select-none shadow-none' 
          : 'border-page-border bg-page-panel text-page-muted hover:-translate-y-0.5 hover:border-page-accent hover:bg-page-accent-soft hover:text-page-accent-text hover:shadow-sm'
      }`}
    >
      <Pencil className="h-3.5 w-3.5" />
    </button>
  );
})()}

{/* زر الحذف */}
{(() => {
  const canDelete = hasPermission('DELETE_ITEMS');
  return (
    <button 
      type="button" 
      onClick={() => canDelete && handleDelete(item.id)} 
      disabled={!canDelete || deletingId === item.id} 
      title={canDelete ? "حذف المادة" : "عذراً، ليس لديك صلاحية لحذف المواد"}
      className={`flex h-9 w-9 items-center justify-center rounded-xl border transition-all duration-200 ${
        !canDelete 
          ? 'border-page-border/60 bg-page-subtle/50 text-page-muted/50 cursor-not-allowed select-none shadow-none' 
          : 'border-page-border bg-page-panel text-page-muted hover:-translate-y-0.5 hover:border-page-danger/60 hover:bg-page-danger-soft hover:text-page-danger hover:shadow-sm'
      } disabled:opacity-70`}
    >
      {deletingId === item.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
    </button>
  );
})()}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <p className="px-1 text-page-caption leading-5 text-page-muted">ملاحظة: يتم حساب ربح التعبئة من سعر البيع ناقص تكلفة التعبئة المحسوبة من الخادم، وعند عدم توفر تكلفة التعبئة يُستخدم سعر الشراء. عمود الكمية ينتظر إضافة كمية المخزون إلى استجابة API.</p>
    </ThemedPage>
  );
}
