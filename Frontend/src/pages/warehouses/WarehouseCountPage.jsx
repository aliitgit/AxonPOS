import { usePageData } from '../constants/pageRefresh';
import React, { useEffect, useMemo, useState } from 'react';
import ThemedPage from '../constants/ThemedPage';
import {
  ClipboardCheck,
  Search,
  RotateCcw,
  Printer,
  Pencil,
  Check,
  Loader2,
  AlertCircle,
  PackageSearch,
  Eraser,
  Warehouse,
  RefreshCw,
  SlidersHorizontal,
  ListChecks,
  CheckCircle2,
  Clock3,
  Barcode,
  Truck,
  Tag,
  X,
  CheckSquare,
  Square,
  ChevronDown,
  Info,
  Calculator,
  Save,
  StickyNote,
} from 'lucide-react';
import { apiRequest } from '../../api/client';
import { getWarehouses } from '../../api/warehouses/warehousesapi';
import { getCategories } from '../../api/categoriesapi/categoriesapi';
import { getSuppliers } from '../../api/suppliers/suppliersapi';
import ItemDetailsModal from '../../pages/pos/PosModals/ItemDetailsModal';

const COLORS = {
  emerald: {
    label: 'أخضر',
    dot: 'bg-page-success',
    row: 'bg-page-success-soft/70',
    badge: 'border-page-success/40 bg-page-success-soft text-page-success',
    ring: 'ring-page-success/30',
  },
  amber: {
    label: 'أصفر',
    dot: 'bg-page-warning',
    row: 'bg-page-warning-soft/70',
    badge: 'border-page-warning/40 bg-page-warning-soft text-page-warning',
    ring: 'ring-page-warning/30',
  },
  sky: {
    label: 'أزرق',
    dot: 'bg-page-sky',
    row: 'bg-page-sky-soft/70',
    badge: 'border-page-sky/40 bg-page-sky-soft text-page-sky',
    ring: 'ring-page-sky/30',
  },
  indigo: {
    label: 'بنفسجي',
    dot: 'bg-page-info',
    row: 'bg-page-info-soft/70',
    badge: 'border-page-info/40 bg-page-info-soft text-page-info',
    ring: 'ring-page-info/30',
  },
};

const asList = (res, key) =>
  Array.isArray(res)
    ? res
    : Array.isArray(res?.[key])
      ? res[key]
      : Array.isArray(res?.data?.[key])
        ? res.data[key]
        : [];

const fmt = (value) => {
  const number = Number(value ?? 0);
  return Number.isFinite(number)
    ? number.toLocaleString('en-US', { maximumFractionDigits: 2 })
    : '0';
};

// الكميات محفوظة في قاعدة البيانات بالوحدة الصغرى، لكن شاشة الجرد تعرضها بالتعبئة الكبرى.
const getTier1Factor = (item) => {
  const factor = Number(item?.tier1_factor);
  return Number.isFinite(factor) && factor > 0 ? factor : 1;
};

const toTier1Quantity = (quantityInSmallUnit, item) =>
  Number(quantityInSmallUnit ?? 0) / getTier1Factor(item);

const toSmallUnitQuantity = (quantityInTier1, item) =>
  Number(quantityInTier1 ?? 0) * getTier1Factor(item);

const fmtQty = (value) => {
  const number = Number(value ?? 0);
  return Number.isFinite(number)
    ? number.toLocaleString('en-US', { maximumFractionDigits: 4 })
    : '0';
};

const inputQty = (value) => {
  const number = Number(value ?? 0);
  return Number.isFinite(number) ? String(Number(number.toFixed(6))) : '0';
};

const formatCountDate = (value) => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString('ar-IQ', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const inputClass =
  'h-10 w-full rounded-xl border border-page-border bg-page-subtle px-3 text-xs font-semibold text-page-text outline-none transition placeholder:font-medium placeholder:text-page-muted hover:border-page-muted/60 focus:border-page-accent focus:bg-page-panel focus:ring-4 focus:ring-page-accent-soft';

function QtyCell({ item }) {
  const quantity = item.tier1_quantity !== null && item.tier1_quantity !== undefined
    ? Number(item.tier1_quantity)
    : toTier1Quantity(item.system_quantity, item);
  const isNegative = quantity < 0;

  return (
    <div className="min-w-[150px] leading-5">
      <div className={`tabular-nums text-sm font-black ${isNegative ? 'text-page-danger' : 'text-page-text'}`}>
        {fmtQty(quantity)}{' '}
        <span className="text-page-label font-bold text-page-secondary">
          {item.tier1_unit_name || 'وحدة'}
        </span>
      </div>
      <div className="mt-0.5 text-page-caption font-medium text-page-muted">بالتعبئة الكبرى</div>
    </div>
  );
}

function FilterSelect({ label, value, onChange, children, className = '' }) {
  return (
    <label className={`block min-w-0 ${className}`}>
      <span className="mb-1.5 block text-page-label font-bold text-page-muted">{label}</span>
      <select value={value} onChange={onChange} className={inputClass}>
        {children}
      </select>
    </label>
  );
}

function SummaryCard({ label, value, hint, icon: Icon, tone = 'slate' }) {
  const tones = {
    slate: 'bg-page-subtle text-page-secondary',
    teal: 'bg-page-accent-soft text-page-accent-text',
    amber: 'bg-page-warning-soft text-page-warning',
  };

  return (
    <div className="rounded-2xl border border-page-border/80 bg-page-panel p-4 shadow-[0_5px_20px_-18px_rgba(15,23,42,0.25)]">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-page-label font-bold text-page-muted">{label}</p>
          <p className="mt-2 tabular-nums text-2xl font-black tracking-tight text-page-text">{value}</p>
          {hint && <p className="mt-1 text-page-caption font-medium text-page-muted">{hint}</p>}
        </div>
        {Icon && (
          <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${tones[tone]}`}>
            <Icon className="h-4 w-4" />
          </span>
        )}
      </div>
    </div>
  );
}

export default function WarehouseCountPage() {
  const [warehouses, setWarehouses] = useState([]);
  const [categories, setCategories] = useState([]);
  const [suppliers, setSuppliers] = useState([]);

  const [warehouseId, setWarehouseId] = useState('');
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [categoryId, setCategoryId] = useState('all');
  const [supplierId, setSupplierId] = useState('all');
  const [status, setStatus] = useState('all');
  const [countStatus, setCountStatus] = useState('all');
  const [qtyFilter, setQtyFilter] = useState('all');
  const [minQty, setMinQty] = useState('');
  const [maxQty, setMaxQty] = useState('');
  const [markColor, setMarkColor] = useState('emerald');
  const [filtersOpen, setFiltersOpen] = useState(false);

  const [items, setItems] = useState([]);
  const [summary, setSummary] = useState({ total_items: 0, counted_count: 0, uncounted_count: 0 });
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [editing, setEditing] = useState(null);
  const [countEditing, setCountEditing] = useState(null);
  const [countForm, setCountForm] = useState({ counted_quantity: '', notes: '' });
  const [savingCount, setSavingCount] = useState(false);
  const [toast, setToast] = useState(null);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(null), 3800);
    return () => clearTimeout(timer);
  }, [toast]);

  usePageData(async (current, background) => {
    const [warehouses, categories, suppliers] = await Promise.allSettled([
      getWarehouses(), getCategories(), getSuppliers(),
    ]);
    if (!current()) return;
    if (warehouses.status === 'fulfilled') {
      const list = asList(warehouses.value, 'warehouses').filter((warehouse) => !warehouse.is_deleted);
      setWarehouses(list);
      setWarehouseId((id) => id || (list[0] ? String(list[0].id) : ''));
    } else {
      setError('تعذر جلب قائمة المخازن.');
    }
    if (categories.status === 'fulfilled') setCategories(asList(categories.value, 'categories'));
    if (suppliers.status === 'fulfilled') setSuppliers(asList(suppliers.value, 'suppliers'));
    const failure = [warehouses, categories, suppliers].find((result) => result.status === 'rejected');
    if (background && failure) throw failure.reason;
  }, []);

  const load = usePageData(async (current, background) => {
    if (!warehouseId) {
      setItems([]);
      setSummary({ total_items: 0, counted_count: 0, uncounted_count: 0 });
      setLoading(false);
      return;
    }

    if (!background) setLoading(true);
    setError('');

    const params = new URLSearchParams({ warehouse_id: warehouseId });
    if (debounced) params.set('search', debounced);
    if (categoryId !== 'all') params.set('category_id', categoryId);
    if (supplierId !== 'all') params.set('supplier_id', supplierId);
    if (status !== 'all') params.set('status', status);
    if (countStatus !== 'all') params.set('count_status', countStatus);
    if (qtyFilter !== 'all') params.set('qty_filter', qtyFilter);
    if (minQty !== '') params.set('min_qty', minQty);
    if (maxQty !== '') params.set('max_qty', maxQty);

    try {
      const response = await apiRequest(`/api/warehouse/stock-count?${params.toString()}`);
      if (!current()) return;

      const nextItems = Array.isArray(response?.items) ? response.items : [];
      setItems(nextItems);
      setSummary(response?.summary || { total_items: 0, counted_count: 0, uncounted_count: 0 });

      // أبقِ التحديد فقط للمواد التي ما زالت ظاهرة في نتيجة البحث الحالية.
      const visibleIds = new Set(nextItems.map((item) => Number(item.item_id)));
      setSelectedIds((previous) => new Set([...previous].filter((id) => visibleIds.has(Number(id)))));
    } catch (err) {
      if (!current()) return;
      if (background) throw err;
      setError(err?.message || 'تعذر جلب مواد الجرد.');
    } finally {
      if (current()) setLoading(false);
    }
  }, [warehouseId, debounced, categoryId, supplierId, status, countStatus, qtyFilter, minQty, maxQty]);

  const toggle = async (item, color) => {
    if (!warehouseId || busyId !== null || bulkBusy) return;
    setBusyId(item.item_id);

    try {
      const body = {
        warehouse_id: Number(warehouseId),
        item_id: item.item_id,
        highlight_color: color || markColor,
      };

      // عند تغيير لون مادة مجرودة نحافظ على حالة الجرد؛ وإلا نعكس الحالة.
      if (item.is_counted && color) body.is_counted = true;

      await apiRequest('/api/warehouse/stock-count/toggle', { method: 'POST', body });
      await load();
    } catch (err) {
      setToast({ type: 'error', text: err?.message || 'تعذر حفظ حالة الجرد.' });
    } finally {
      setBusyId(null);
    }
  };

  const openCountEditor = (item) => {
    const storedQuantity = item.counted_quantity ?? item.system_quantity ?? 0;
    setCountEditing(item);
    setCountForm({
      // القيم القديمة محفوظة بالصغرى؛ نحوّلها للكبرى عند العرض والتحرير.
      counted_quantity: inputQty(toTier1Quantity(storedQuantity, item)),
      notes: item.notes ?? '',
    });
  };

  const saveCountResult = async (event) => {
    event.preventDefault();
    if (!countEditing || !warehouseId || savingCount) return;

    const actualQuantityInTier1 = Number(countForm.counted_quantity);
    if (!Number.isFinite(actualQuantityInTier1) || actualQuantityInTier1 < 0) {
      setToast({ type: 'error', text: 'أدخل كمية فعلية صحيحة، ولا يمكن أن تكون سالبة.' });
      return;
    }

    // الـ API وقاعدة البيانات يحتفظان بالوحدة الصغرى؛ التحويل يتم هنا فقط للحفظ.
    const actualQuantityInSmallUnit = toSmallUnitQuantity(actualQuantityInTier1, countEditing);

    setSavingCount(true);
    try {
      await apiRequest('/api/warehouse/stock-count/toggle', {
        method: 'POST',
        body: {
          warehouse_id: Number(warehouseId),
          item_id: countEditing.item_id,
          is_counted: true,
          counted_quantity: actualQuantityInSmallUnit,
          notes: countForm.notes,
          highlight_color: countEditing.is_counted ? (countEditing.highlight_color || markColor) : markColor,
        },
      });
      setCountEditing(null);
      setToast({ type: 'success', text: `تم حفظ نتيجة جرد «${countEditing.item_name}» بنجاح.` });
      await load();
    } catch (err) {
      setToast({ type: 'error', text: err?.message || 'تعذر حفظ نتيجة الجرد.' });
    } finally {
      setSavingCount(false);
    }
  };

  const resetSelected = async () => {
    const ids = [...selectedIds];
    if (!warehouseId || ids.length === 0 || bulkBusy) return;

    const confirmed = window.confirm(`إلغاء تعليم الجرد عن ${ids.length} مادة محددة؟`);
    if (!confirmed) return;

    setBulkBusy(true);
    try {
      await apiRequest('/api/warehouse/stock-count/reset', {
        method: 'POST',
        body: { warehouse_id: Number(warehouseId), item_ids: ids },
      });
      setSelectedIds(new Set());
      setToast({ type: 'success', text: `تم إلغاء تعليم ${ids.length} مادة بنجاح.` });
      await load();
    } catch (err) {
      setToast({ type: 'error', text: err?.message || 'تعذر إلغاء تعليم المواد المحددة.' });
    } finally {
      setBulkBusy(false);
    }
  };

  const resetAll = async () => {
    if (!warehouseId || bulkBusy) return;
    const confirmed = window.confirm('إلغاء تعليم الجرد عن جميع مواد هذا المخزن؟ لا يمكن التراجع عن هذه العملية.');
    if (!confirmed) return;

    setBulkBusy(true);
    try {
      await apiRequest('/api/warehouse/stock-count/reset', {
        method: 'POST',
        body: { warehouse_id: Number(warehouseId) },
      });
      setSelectedIds(new Set());
      setToast({ type: 'success', text: 'تم إلغاء تعليم الجرد لجميع مواد المخزن.' });
      await load();
    } catch (err) {
      setToast({ type: 'error', text: err?.message || 'تعذر إلغاء تعليم الجرد.' });
    } finally {
      setBulkBusy(false);
    }
  };

  const filterCount = [
    categoryId !== 'all',
    supplierId !== 'all',
    status !== 'all',
    qtyFilter !== 'all',
    minQty !== '',
    maxQty !== '',
  ].filter(Boolean).length;

  const hasFilters = Boolean(
    search || categoryId !== 'all' || supplierId !== 'all' || status !== 'all' ||
    countStatus !== 'all' || qtyFilter !== 'all' || minQty !== '' || maxQty !== ''
  );

  const clearFilters = () => {
    setSearch('');
    setCategoryId('all');
    setSupplierId('all');
    setStatus('all');
    setCountStatus('all');
    setQtyFilter('all');
    setMinQty('');
    setMaxQty('');
  };

  const warehouseName = useMemo(
    () => warehouses.find((warehouse) => String(warehouse.id) === String(warehouseId))?.name || '',
    [warehouses, warehouseId]
  );

  const totalItems = Number(summary.total_items ?? items.length);
  const countedCount = Number(summary.counted_count ?? items.filter((item) => item.is_counted).length);
  const uncountedCount = Number(summary.uncounted_count ?? Math.max(0, totalItems - countedCount));
  const progress = totalItems > 0 ? Math.min(100, Math.round((countedCount / totalItems) * 100)) : 0;
  const allVisibleSelected = items.length > 0 && items.every((item) => selectedIds.has(Number(item.item_id)));

  const toggleSelectAll = () => {
    setSelectedIds((previous) => {
      const next = new Set(previous);
      if (allVisibleSelected) {
        items.forEach((item) => next.delete(Number(item.item_id)));
      } else {
        items.forEach((item) => next.add(Number(item.item_id)));
      }
      return next;
    });
  };

  return (
    <ThemedPage className="space-y-5 p-4 sm:p-6 lg:p-7">
      <style>{`
        @media print {
          .no-print { display: none !important; }
          body { background: #fff !important; }
          .count-print-surface { border: 0 !important; box-shadow: none !important; }
          .count-print-table { min-width: 100% !important; }
          .count-print-table th, .count-print-table td { padding: 7px 8px !important; }
          .count-print-table tr { break-inside: avoid; }
        }
      `}</style>

      {/* رأس الصفحة */}
      <section className="rounded-[22px] border border-page-border/80 bg-page-panel p-4 shadow-[0_8px_28px_-24px_rgba(15,23,42,0.28)] sm:p-5">
        <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-page-accent-soft text-page-accent-text ring-1 ring-page-accent/25">
              <ClipboardCheck className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-lg font-black tracking-tight text-page-text sm:text-xl">الجرد المخزني</h1>
                {warehouseName && (
                  <span className="rounded-lg bg-page-subtle px-2.5 py-1 text-page-caption font-bold text-page-secondary">
                    {warehouseName}
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs leading-5 text-page-muted">
                متابعة المواد التي تم جردها داخل المخزن، مع تصنيف النتائج حسب الصنف والمورد وحالة المادة والكمية
              </p>
            </div>
          </div>

          <div className="no-print flex flex-wrap items-center gap-2">
            <label className="relative min-w-[190px] flex-1 xl:flex-none">
              <Warehouse className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-page-accent-text" />
              <select
                value={warehouseId}
                onChange={(event) => {
                  setWarehouseId(event.target.value);
                  setSelectedIds(new Set());
                }}
                className={`${inputClass} pr-9 xl:w-[210px]`}
                aria-label="اختيار المخزن"
              >
                {warehouses.length === 0 && <option value="">لا توجد مخازن</option>}
                {warehouses.map((warehouse) => (
                  <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>
                ))}
              </select>
            </label>

            <button
              type="button"
              onClick={load}
              disabled={loading || !warehouseId}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-page-border bg-page-panel px-3.5 text-xs font-bold text-page-secondary transition hover:bg-page-hover disabled:cursor-not-allowed disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              تحديث
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              disabled={!warehouseId}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-page-border bg-page-panel px-3.5 text-xs font-bold text-page-secondary transition hover:bg-page-hover disabled:opacity-50"
            >
              <Printer className="h-3.5 w-3.5 text-page-accent-text" />
              طباعة
            </button>
            <button
              type="button"
              onClick={resetAll}
              disabled={!warehouseId || bulkBusy}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-page-danger/40 bg-page-danger-soft px-3.5 text-xs font-bold text-page-danger transition hover:bg-page-danger/15 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {bulkBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Eraser className="h-3.5 w-3.5" />}
              إلغاء الكل
            </button>
          </div>
        </div>
      </section>

      {/* التنبيهات */}
      {toast && (
        <div className={`no-print flex items-start justify-between gap-3 rounded-xl border px-4 py-3 text-xs font-bold ${
          toast.type === 'success'
            ? 'border-page-success/40 bg-page-success-soft text-page-success'
            : 'border-page-danger/40 bg-page-danger-soft text-page-danger'
        }`}>
          <div className="flex items-center gap-2">
            {toast.type === 'success' ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /> : <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />}
            <span>{toast.text}</span>
          </div>
          <button type="button" onClick={() => setToast(null)} className="rounded-md p-0.5 opacity-70 hover:bg-page-hover" aria-label="إغلاق التنبيه">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
      {error && (
        <div className="no-print flex items-center justify-between gap-3 rounded-xl border border-page-danger/40 bg-page-danger-soft px-4 py-3 text-xs font-bold text-page-danger">
          <span className="flex items-center gap-2"><AlertCircle className="h-4 w-4 shrink-0" />{error}</span>
          <button type="button" onClick={load} className="rounded-lg border border-page-danger/40 bg-page-panel px-3 py-1.5 text-page-label font-extrabold hover:bg-page-danger/15">إعادة المحاولة</button>
        </div>
      )}

      {/* ملخص تقدم الجرد */}
      <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard label="المواد ضمن النتائج" value={fmt(totalItems)} hint="بحسب الفلاتر الحالية" icon={PackageSearch} />
        <SummaryCard label="تم تعليمها كمجرودة" value={fmt(countedCount)} hint={`${progress}% من المواد المعروضة`} icon={CheckCircle2} tone="teal" />
        <SummaryCard label="مواد لم تُجرد بعد" value={fmt(uncountedCount)} hint="المتبقي من النتائج الحالية" icon={Clock3} tone="amber" />
        <div className="rounded-2xl border border-page-border/80 bg-page-panel p-4 shadow-[0_5px_20px_-18px_rgba(15,23,42,0.25)]">
          <div className="flex items-center justify-between gap-3">
            <span className="text-page-label font-bold text-page-muted">إنجاز الجرد</span>
            <span className="tabular-nums text-lg font-black text-page-accent-text">{progress}%</span>
          </div>
          <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-page-subtle">
            <div className="h-full rounded-full bg-page-accent transition-all duration-500" style={{ width: `${progress}%` }} />
          </div>
          <div className="mt-2 flex items-center justify-between text-page-caption font-semibold text-page-muted">
            <span>{fmt(countedCount)} مكتملة</span>
            <span>{fmt(uncountedCount)} متبقية</span>
          </div>
        </div>
      </section>

      {/* البحث والفلاتر */}
      <section className="no-print overflow-hidden rounded-[20px] border border-page-border/80 bg-page-panel shadow-[0_5px_20px_-18px_rgba(15,23,42,0.25)]">
        <div className="space-y-4 p-4 sm:p-5">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-page-muted" />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="ابحث باسم المادة أو الكود أو امسح الباركود..."
                className={`${inputClass} h-11 bg-page-subtle pr-10 text-sm`}
              />
              {search && (
                <button type="button" onClick={() => setSearch('')} className="absolute left-3 top-1/2 -translate-y-1/2 rounded-md p-1 text-page-muted hover:bg-page-hover hover:text-page-secondary" aria-label="مسح البحث">
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-xl border border-page-border bg-page-subtle/80 p-1">
                {[
                  ['all', 'كل المواد'],
                  ['uncounted', 'غير مجرودة'],
                  ['counted', 'مجرودة'],
                ].map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setCountStatus(key)}
                    className={`rounded-lg px-3 py-2 text-page-label font-extrabold transition ${
                      countStatus === key
                        ? 'bg-page-panel text-page-text shadow-sm'
                        : 'text-page-muted hover:text-page-text'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setFiltersOpen((open) => !open)}
                className={`inline-flex h-10 items-center gap-2 rounded-xl border px-3.5 text-xs font-extrabold transition ${
                  filtersOpen || filterCount > 0
                    ? 'border-page-accent/40 bg-page-accent-soft text-page-accent-text'
                    : 'border-page-border bg-page-panel text-page-secondary hover:bg-page-hover'
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                تصفية متقدمة
                {filterCount > 0 && <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-page-accent px-1 text-page-caption text-page-on-accent">{filterCount}</span>}
                <ChevronDown className={`h-3.5 w-3.5 transition-transform ${filtersOpen ? 'rotate-180' : ''}`} />
              </button>
              {hasFilters && (
                <button type="button" onClick={clearFilters} className="inline-flex h-10 items-center gap-1.5 rounded-xl px-2.5 text-xs font-bold text-page-muted transition hover:bg-page-hover hover:text-page-text">
                  <RotateCcw className="h-3.5 w-3.5" /> مسح
                </button>
              )}
            </div>
          </div>

          {filtersOpen && (
            <div className="border-t border-page-border pt-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <FilterSelect label="الصنف" value={categoryId} onChange={(event) => setCategoryId(event.target.value)}>
                  <option value="all">جميع الأصناف</option>
                  {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
                </FilterSelect>
                <FilterSelect label="المورد" value={supplierId} onChange={(event) => setSupplierId(event.target.value)}>
                  <option value="all">جميع الموردين</option>
                  {suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}
                </FilterSelect>
                <FilterSelect label="حالة المادة" value={status} onChange={(event) => setStatus(event.target.value)}>
                  <option value="all">كل الحالات</option>
                  <option value="active">مفعّلة</option>
                  <option value="inactive">معطّلة</option>
                </FilterSelect>
                <FilterSelect label="تصنيف الكمية" value={qtyFilter} onChange={(event) => setQtyFilter(event.target.value)}>
                  <option value="all">جميع الكميات</option>
                  <option value="zero">رصيد صفري</option>
                  <option value="negative">رصيد سالب</option>
                  <option value="below">أقل من الحد الأدنى</option>
                  <option value="above">أعلى من الحد الأعلى</option>
                </FilterSelect>
              </div>

              <div className="mt-3 flex flex-col gap-3 rounded-xl bg-page-subtle/80 p-3 sm:flex-row sm:items-end sm:justify-between">
                <div className="grid flex-1 grid-cols-1 gap-3 sm:grid-cols-2">
                  <label>
                    <span className="mb-1.5 block text-page-label font-bold text-page-muted">الحد الأدنى للكمية (بالتعبئة الكبرى)</span>
                    <input type="number" step="any" value={minQty} onChange={(event) => setMinQty(event.target.value)} placeholder="مثال: 5" className={`${inputClass} bg-page-panel font-mono`} />
                  </label>
                  <label>
                    <span className="mb-1.5 block text-page-label font-bold text-page-muted">الحد الأعلى للكمية (بالتعبئة الكبرى)</span>
                    <input type="number" step="any" value={maxQty} onChange={(event) => setMaxQty(event.target.value)} placeholder="مثال: 100" className={`${inputClass} bg-page-panel font-mono`} />
                  </label>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-page-label font-bold text-page-muted">لون التعليم الافتراضي:</span>
                  <div className="flex items-center gap-1.5 rounded-xl border border-page-border bg-page-panel px-2.5 py-2">
                    {Object.entries(COLORS).map(([key, color]) => (
                      <button
                        key={key}
                        type="button"
                        title={color.label}
                        aria-label={`اختيار اللون ${color.label}`}
                        onClick={() => setMarkColor(key)}
                        className={`h-5 w-5 rounded-full ${color.dot} transition ${markColor === key ? 'ring-2 ring-offset-2 ring-page-muted/60' : 'opacity-65 hover:opacity-100'}`}
                      />
                    ))}
                  </div>
                </div>
              </div>
              <p className="mt-2 flex items-start gap-1.5 text-page-caption leading-5 text-page-muted">
                <Info className="mt-0.5 h-3 w-3 shrink-0" /> حدود الكمية وتصنيفاتها وجميع الأرصدة المعروضة تعتمد التعبئة الكبرى المحددة لكل مادة.
              </p>
            </div>
          )}
        </div>
      </section>

      {/* أدوات التحديد */}
      <div className="no-print flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2 text-xs text-page-muted">
          <ListChecks className="h-4 w-4 text-page-muted" />
          <span>قائمة مواد المخزن</span>
          <span className="rounded-md bg-page-subtle px-2 py-0.5 tabular-nums text-page-caption font-bold text-page-secondary">{fmt(items.length)} مادة</span>
          {loading && <span className="inline-flex items-center gap-1 text-page-accent-text"><Loader2 className="h-3 w-3 animate-spin" /> تحديث النتائج</span>}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {selectedIds.size > 0 && (
            <>
              <span className="text-page-label font-bold text-page-muted">تم تحديد {selectedIds.size} مادة</span>
              <button
                type="button"
                onClick={resetSelected}
                disabled={bulkBusy || busyId !== null}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-page-warning/40 bg-page-warning-soft px-3 text-page-label font-extrabold text-page-warning transition hover:bg-page-warning/15 disabled:opacity-50"
              >
                {bulkBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Eraser className="h-3.5 w-3.5" />}
                إلغاء تعليم المحدد
              </button>
              <button type="button" onClick={() => setSelectedIds(new Set())} className="inline-flex h-9 items-center gap-1 rounded-xl px-2.5 text-page-label font-bold text-page-muted hover:bg-page-hover">
                <X className="h-3.5 w-3.5" /> إلغاء التحديد
              </button>
            </>
          )}
        </div>
      </div>

      {/* جدول الجرد */}
      <section className="count-print-surface overflow-hidden rounded-[20px] border border-page-border/80 bg-page-panel shadow-[0_8px_28px_-24px_rgba(15,23,42,0.28)]">
        <div className="flex flex-col gap-2 border-b border-page-border px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div>
            <h2 className="text-sm font-black text-page-text">تفاصيل المواد</h2>
            <p className="mt-0.5 text-page-caption font-medium text-page-muted">الرصيد الحالي، الكمية الفعلية، فرق الجرد، ومعلومات المسؤول عن الجرد</p>
          </div>
          <div className="flex items-center gap-2 text-page-caption font-bold text-page-muted">
            <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-page-accent" /> مجرودة</span>
            <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-page-border" /> غير مجرودة</span>
          </div>
        </div>

        {!warehouseId ? (
          <div className="flex min-h-64 flex-col items-center justify-center gap-2 px-5 text-center">
            <Warehouse className="h-9 w-9 text-page-secondary" />
            <p className="text-sm font-bold text-page-secondary">اختر مخزناً لعرض المواد</p>
            <p className="text-xs text-page-muted">ستظهر هنا مواد المخزن وحالة جرد كل مادة</p>
          </div>
        ) : loading && items.length === 0 ? (
          <div className="flex min-h-64 items-center justify-center gap-2 text-xs font-bold text-page-muted">
            <Loader2 className="h-4 w-4 animate-spin text-page-accent-text" /> جارٍ تحميل مواد الجرد...
          </div>
        ) : error && items.length === 0 ? (
          <div className="flex min-h-64 flex-col items-center justify-center gap-2 text-page-danger">
            <AlertCircle className="h-7 w-7" />
            <p className="text-sm font-bold">تعذر تحميل البيانات</p>
            <button type="button" onClick={load} className="rounded-lg border border-page-danger/40 bg-page-panel px-3 py-1.5 text-xs font-bold hover:bg-page-danger-soft">إعادة المحاولة</button>
          </div>
        ) : items.length === 0 ? (
          <div className="flex min-h-64 flex-col items-center justify-center gap-2 px-5 text-center">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-page-subtle text-page-muted"><PackageSearch className="h-6 w-6" /></span>
            <p className="text-sm font-bold text-page-secondary">لا توجد مواد مطابقة</p>
            <p className="max-w-sm text-xs leading-5 text-page-muted">جرّب تغيير البحث أو إزالة بعض الفلاتر لعرض مواد أكثر.</p>
            {hasFilters && <button type="button" onClick={clearFilters} className="mt-1 text-xs font-extrabold text-page-accent-text hover:text-page-accent-text">مسح جميع الفلاتر</button>}
          </div>
        ) : (
          <div className={`overflow-x-auto transition-opacity ${loading ? 'opacity-60' : 'opacity-100'}`}>
            <table className="count-print-table w-full min-w-[1280px] border-collapse text-right text-xs">
              <thead className="sticky top-0 z-10 bg-page-subtle/95 text-page-secondary backdrop-blur-sm">
                <tr className="border-b border-page-border">
                  <th className="no-print w-10 px-3 py-3 text-center">
                    <button type="button" onClick={toggleSelectAll} title={allVisibleSelected ? 'إلغاء تحديد الظاهر' : 'تحديد جميع الظاهر'} className="inline-flex items-center justify-center text-page-muted hover:text-page-accent-text">
                      {allVisibleSelected ? <CheckSquare className="h-4 w-4 text-page-accent-text" /> : <Square className="h-4 w-4" />}
                    </button>
                  </th>
                  <th className="w-12 px-3 py-3 font-extrabold">#</th>
                  <th className="min-w-[230px] px-3 py-3 font-extrabold">المادة والرمز</th>
                  <th className="min-w-[180px] px-3 py-3 font-extrabold">الصنف / المورد</th>
                  <th className="min-w-[170px] px-3 py-3 font-extrabold">الرصيد الحالي (التعبئة الكبرى)</th>
                  <th className="min-w-[160px] px-3 py-3 font-extrabold">الكمية الفعلية (التعبئة الكبرى)</th>
                  <th className="min-w-[135px] px-3 py-3 font-extrabold">الفرق (التعبئة الكبرى)</th>
                  <th className="min-w-[160px] px-3 py-3 font-extrabold">حالة الجرد</th>
                  <th className="no-print min-w-[275px] px-3 py-3 font-extrabold">إجراءات الجرد</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-page-border">
                {items.map((item, index) => {
                  const color = COLORS[item.highlight_color] || COLORS.emerald;
                  const isBusy = busyId === item.item_id;
                  const isSelected = selectedIds.has(Number(item.item_id));
                  const hasMeaningfulUpdate = item.updated_at && item.counted_at &&
                    Math.abs(new Date(item.updated_at).getTime() - new Date(item.counted_at).getTime()) > 60000;

                  return (
                    <tr
                      key={item.item_id}
                      className={`transition-colors ${
                        isSelected
                          ? 'bg-page-accent-soft/80'
                          : item.is_counted
                            ? color.row
                            : 'bg-page-panel hover:bg-page-hover/80'
                      }`}
                    >
                      <td className="no-print px-3 py-3 text-center">
                        <button
                          type="button"
                          onClick={() => setSelectedIds((previous) => {
                            const next = new Set(previous);
                            if (next.has(Number(item.item_id))) next.delete(Number(item.item_id));
                            else next.add(Number(item.item_id));
                            return next;
                          })}
                          className="inline-flex items-center justify-center text-page-secondary transition hover:text-page-accent-text"
                          aria-label={isSelected ? 'إلغاء تحديد المادة' : 'تحديد المادة'}
                        >
                          {isSelected ? <CheckSquare className="h-4 w-4 text-page-accent-text" /> : <Square className="h-4 w-4" />}
                        </button>
                      </td>
                      <td className="px-3 py-3 tabular-nums text-page-caption font-bold text-page-muted">{index + 1}</td>
                      <td className="px-3 py-3">
                        <div className="flex items-start gap-2">
                          <span className={`mt-0.5 h-2 w-2 shrink-0 rounded-full ${item.is_counted ? color.dot : 'bg-page-hover'}`} />
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-extrabold leading-5 text-page-text">{item.item_name || '—'}</span>
                              {!item.is_active && <span className="rounded-md border border-page-border bg-page-subtle px-1.5 py-0.5 text-[length:calc(var(--app-font-size)*9/14)] font-bold text-page-muted">معطّلة</span>}
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-page-caption font-medium text-page-muted">
                              <span className="inline-flex items-center gap-1 tabular-nums"><Tag className="h-3 w-3" />{item.item_code || 'بدون كود'}</span>
                              {item.barcode && <span className="inline-flex items-center gap-1 tabular-nums"><Barcode className="h-3 w-3" />{item.barcode}</span>}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        <div className="font-bold text-page-secondary">{item.category_name || 'بدون صنف'}</div>
                        <div className="mt-1 inline-flex items-center gap-1 text-page-caption text-page-muted">
                          <Truck className="h-3 w-3" /> {item.supplier_name || 'بدون مورد'}
                        </div>
                      </td>
                      <td className="px-3 py-3"><QtyCell item={item} /></td>
                      <td className="px-3 py-3">
                        {item.is_counted && item.counted_quantity !== null && item.counted_quantity !== undefined ? (
                          <div className="leading-5">
                            <div className="tabular-nums text-sm font-black text-page-text">{fmtQty(toTier1Quantity(item.counted_quantity, item))}</div>
                            <div className="text-page-caption font-semibold text-page-muted">{item.tier1_unit_name || 'وحدة'}</div>
                            {item.counted_system_quantity !== null && item.counted_system_quantity !== undefined && (
                              <div className="mt-1 text-[length:calc(var(--app-font-size)*9/14)] text-page-muted">النظام وقت الجرد: {fmtQty(toTier1Quantity(item.counted_system_quantity, item))} {item.tier1_unit_name || 'وحدة'}</div>
                            )}
                            {item.notes && (
                              <div className="mt-1 flex max-w-[180px] items-start gap-1 text-page-caption leading-4 text-page-muted" title={item.notes}>
                                <StickyNote className="mt-0.5 h-3 w-3 shrink-0 text-page-warning" />
                                <span className="line-clamp-2">{item.notes}</span>
                              </div>
                            )}
                          </div>
                        ) : <span className="text-page-caption font-semibold text-page-secondary">لم تسجل بعد</span>}
                      </td>
                      <td className="px-3 py-3">
                        {item.is_counted && item.variance_quantity !== null && item.variance_quantity !== undefined ? (() => {
                          const variance = toTier1Quantity(item.variance_quantity, item);
                          const positive = variance > 0;
                          const negative = variance < 0;
                          return (
                            <div className="space-y-1">
                              <span className={`inline-flex rounded-lg border px-2 py-1 tabular-nums text-page-label font-black ${
                                positive ? 'border-page-success/40 bg-page-success-soft text-page-success' : negative ? 'border-page-danger/40 bg-page-danger-soft text-page-danger' : 'border-page-border bg-page-subtle text-page-secondary'
                              }`}>
                                {positive ? '+' : ''}{fmtQty(variance)} {item.tier1_unit_name || 'وحدة'}
                              </span>
                              <div className={`text-[length:calc(var(--app-font-size)*9/14)] font-bold ${positive ? 'text-page-success' : negative ? 'text-page-danger' : 'text-page-muted'}`}>
                                {positive ? 'زيادة عن رصيد النظام' : negative ? 'عجز عن رصيد النظام' : 'مطابق لرصيد النظام'}
                              </div>
                            </div>
                          );
                        })() : <span className="text-page-caption text-page-secondary">—</span>}
                      </td>
                      <td className="px-3 py-3">
                        {item.is_counted ? (
                          <div className="space-y-1.5">
                            <span className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-page-caption font-extrabold ${color.badge}`}>
                              <Check className="h-3 w-3" /> تم الجرد
                            </span>
                            {item.counted_by_name && <div className="text-page-caption font-semibold text-page-muted">بواسطة: {item.counted_by_name}</div>}
                            {item.counted_at && <div className="text-[length:calc(var(--app-font-size)*9/14)] font-medium text-page-muted">{formatCountDate(item.counted_at)}</div>}
                            {hasMeaningfulUpdate && <div className="text-[length:calc(var(--app-font-size)*9/14)] text-page-muted">آخر تعديل: {formatCountDate(item.updated_at)}</div>}
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 rounded-lg border border-page-border bg-page-subtle px-2.5 py-1 text-page-caption font-bold text-page-muted">
                            <Clock3 className="h-3 w-3" /> بانتظار الجرد
                          </span>
                        )}
                      </td>
                      <td className="no-print px-3 py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isBusy || bulkBusy || savingCount}
                            onClick={() => openCountEditor(item)}
                            className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg bg-page-accent px-3 text-page-caption font-extrabold text-page-on-accent transition hover:bg-page-accent-hover disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            <Calculator className="h-3 w-3" />
                            {item.is_counted ? 'تعديل النتيجة' : 'تسجيل الجرد'}
                          </button>

                          <button
                            type="button"
                            disabled={isBusy || bulkBusy || savingCount}
                            onClick={() => toggle(item)}
                            title={item.is_counted ? 'إلغاء حالة الجرد' : 'اعتماد رصيد النظام ككمية فعلية'}
                            className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border px-2.5 text-page-caption font-extrabold transition disabled:cursor-not-allowed disabled:opacity-50 ${
                              item.is_counted
                                ? 'border-page-border bg-page-panel text-page-secondary hover:border-page-warning/40 hover:bg-page-warning-soft hover:text-page-warning'
                                : 'border-page-border bg-page-panel text-page-secondary hover:border-page-accent hover:bg-page-accent-soft hover:text-page-accent-text'
                            }`}
                          >
                            {isBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : item.is_counted ? <RotateCcw className="h-3 w-3" /> : <Check className="h-3 w-3" />}
                            {item.is_counted ? 'إلغاء' : 'اعتماد النظام'}
                          </button>

                          {item.is_counted && (
                            <div className="flex items-center gap-1 rounded-lg border border-page-border/80 bg-page-panel px-1.5 py-1" title="تغيير لون علامة الجرد">
                              {Object.entries(COLORS).map(([key, option]) => (
                                <button
                                  key={key}
                                  type="button"
                                  title={`لون ${option.label}`}
                                  aria-label={`تغيير لون التعليم إلى ${option.label}`}
                                  disabled={isBusy || bulkBusy}
                                  onClick={() => toggle(item, key)}
                                  className={`h-3.5 w-3.5 rounded-full ${option.dot} transition disabled:opacity-40 ${item.highlight_color === key ? 'ring-2 ring-offset-1 ring-page-muted/60' : 'opacity-55 hover:opacity-100'}`}
                                />
                              ))}
                            </div>
                          )}

                          <button
                            type="button"
                            title="تعديل بيانات المادة"
                            onClick={() => setEditing(item)}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-page-border bg-page-panel text-page-muted transition hover:border-page-info/40 hover:bg-page-info-soft hover:text-page-info"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {items.length > 0 && (
          <div className="flex flex-col gap-2 border-t border-page-border bg-page-subtle/70 px-4 py-3 text-page-caption font-semibold text-page-muted sm:flex-row sm:items-center sm:justify-between sm:px-5">
            <span>المعروض: {fmt(items.length)} مادة</span>
            <span>تم جرد {fmt(items.filter((item) => item.is_counted).length)} من المواد الظاهرة</span>
          </div>
        )}
      </section>

      {/* تنويه طريقة عمل التعليم الحالية */}
      <div className="no-print flex items-start gap-2 rounded-xl border border-page-border/70 bg-page-panel/80 px-4 py-3 text-page-caption leading-5 text-page-muted">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-page-muted" />
        <p>جميع الكميات في هذه الصفحة تُعرض وتُدخل بالتعبئة الكبرى. يحوّل النظام القيم تلقائياً إلى الوحدة الأساسية عند الحفظ لضمان دقة الأرصدة والفرق. خيار «اعتماد النظام» يسجل الرصيد النظامي ككمية فعلية، وتغيير اللون لا يغيّر نتيجة الجرد.</p>
      </div>

      {countEditing && (
        <div className="no-print fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/45 p-3 backdrop-blur-[3px] sm:p-5">
          <div className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-[22px] border border-page-border bg-page-panel shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-page-border px-5 py-4 sm:px-6">
              <div className="flex items-start gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-page-accent-soft text-page-accent-text">
                  <ClipboardCheck className="h-5 w-5" />
                </span>
                <div>
                  <h3 className="text-sm font-black text-page-text">{countEditing.is_counted ? 'تعديل نتيجة الجرد' : 'تسجيل جرد فعلي'}</h3>
                  <p className="mt-1 text-xs font-semibold text-page-muted">{countEditing.item_name}</p>
                  <p className="mt-0.5 tabular-nums text-page-caption text-page-muted">{countEditing.item_code || countEditing.barcode || `#${countEditing.item_id}`}</p>
                </div>
              </div>
              <button type="button" onClick={() => setCountEditing(null)} disabled={savingCount} className="rounded-lg p-2 text-page-muted transition hover:bg-page-hover hover:text-page-secondary disabled:opacity-40" aria-label="إغلاق">
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={saveCountResult} className="space-y-4 p-5 sm:p-6">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-page-border bg-page-subtle p-3">
                  <p className="text-page-caption font-bold text-page-muted">رصيد النظام الحالي</p>
                  <p className="mt-1 tabular-nums text-xl font-black text-page-text">{fmtQty(toTier1Quantity(countEditing.system_quantity, countEditing))}</p>
                  <p className="text-page-caption text-page-muted">{countEditing.tier1_unit_name || 'التعبئة الكبرى'}</p>
                </div>
                <div className="rounded-xl border border-page-accent/25 bg-page-accent-soft/70 p-3">
                  <p className="text-page-caption font-bold text-page-accent-text">رصيد المقارنة</p>
                  <p className="mt-1 tabular-nums text-xl font-black text-page-accent-text">
                    {fmtQty(toTier1Quantity(countEditing.counted_system_quantity ?? countEditing.system_quantity, countEditing))}
                  </p>
                  <p className="text-page-caption text-page-accent-text/70">{countEditing.tier1_unit_name || 'التعبئة الكبرى'}</p>
                  <p className="text-page-caption text-page-accent-text/70">{countEditing.is_counted ? 'الرصيد المحفوظ عند الجرد السابق' : 'لقطة من الرصيد الحالي عند الحفظ'}</p>
                </div>
              </div>

              <label className="block">
                <span className="mb-1.5 block text-xs font-extrabold text-page-secondary">الكمية الفعلية التي تم عدّها (التعبئة الكبرى)</span>
                <div className="relative">
                  <input
                    type="number"
                    min="0"
                    step="any"
                    autoFocus
                    value={countForm.counted_quantity}
                    onChange={(event) => setCountForm((previous) => ({ ...previous, counted_quantity: event.target.value }))}
                    className="h-12 w-full rounded-xl border border-page-border bg-page-panel px-4 pl-20 tabular-nums text-lg font-black text-page-text outline-none transition focus:border-page-accent focus:ring-4 focus:ring-page-accent-soft"
                    placeholder="0"
                    required
                  />
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-page-label font-bold text-page-muted">{countEditing.tier1_unit_name || 'وحدة'}</span>
                </div>
                <span className="mt-1 block text-page-caption font-medium text-page-muted">أدخل الكمية بالتعبئة الكبرى. يمكنك إدخال كسور التعبئة عند الحاجة، وسيتم التحويل تلقائياً عند الحفظ.</span>
              </label>

              {countForm.counted_quantity !== '' && Number.isFinite(Number(countForm.counted_quantity)) && Number(countForm.counted_quantity) >= 0 && (
                <div className="flex items-center justify-between gap-3 rounded-xl border border-page-border bg-page-subtle px-3.5 py-3">
                  <span className="text-xs font-bold text-page-secondary">الفرق المتوقع</span>
                  {(() => {
                    const comparison = toTier1Quantity(
                      countEditing.counted_system_quantity ?? countEditing.system_quantity ?? 0,
                      countEditing
                    );
                    const difference = Number(countForm.counted_quantity) - comparison;
                    return (
                      <span className={`tabular-nums text-sm font-black ${difference > 0 ? 'text-page-success' : difference < 0 ? 'text-page-danger' : 'text-page-secondary'}`}>
                        {difference > 0 ? '+' : ''}{fmtQty(difference)} {countEditing.tier1_unit_name || 'وحدة'} {difference > 0 ? '(زيادة)' : difference < 0 ? '(عجز)' : '(مطابق)'}
                      </span>
                    );
                  })()}
                </div>
              )}

              <label className="block">
                <span className="mb-1.5 block text-xs font-extrabold text-page-secondary">ملاحظات الجرد <span className="font-medium text-page-muted">(اختياري)</span></span>
                <textarea
                  rows={3}
                  value={countForm.notes}
                  onChange={(event) => setCountForm((previous) => ({ ...previous, notes: event.target.value }))}
                  placeholder="مثال: تلف جزء من الكمية، أو فرق بسبب خطأ سابق..."
                  className="w-full resize-y rounded-xl border border-page-border bg-page-subtle px-3 py-2.5 text-xs font-medium leading-5 text-page-text outline-none transition placeholder:text-page-muted focus:border-page-accent focus:bg-page-panel focus:ring-4 focus:ring-page-accent-soft"
                />
              </label>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-page-border pt-4">
                <div>
                  <p className="text-page-caption font-bold text-page-muted">لون علامة الجرد</p>
                  <div className="mt-2 flex items-center gap-2">
                    {Object.entries(COLORS).map(([key, option]) => {
                      const activeColor = countEditing.is_counted ? (countEditing.highlight_color || markColor) : markColor;
                      return (
                        <button
                          key={key}
                          type="button"
                          title={option.label}
                          onClick={() => {
                            setMarkColor(key);
                            setCountEditing((previous) => ({ ...previous, highlight_color: key }));
                          }}
                          className={`h-5 w-5 rounded-full ${option.dot} ${activeColor === key ? 'ring-2 ring-offset-2 ring-page-muted/60' : 'opacity-60 hover:opacity-100'}`}
                        />
                      );
                    })}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => setCountEditing(null)} disabled={savingCount} className="h-10 rounded-xl border border-page-border bg-page-panel px-4 text-xs font-bold text-page-secondary transition hover:bg-page-hover disabled:opacity-50">إلغاء</button>
                  <button type="submit" disabled={savingCount || !countForm.counted_quantity.trim()} className="inline-flex h-10 items-center gap-2 rounded-xl bg-page-accent px-5 text-xs font-extrabold text-page-on-accent transition hover:bg-page-accent-hover disabled:cursor-not-allowed disabled:opacity-50">
                    {savingCount ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                    {savingCount ? 'جارٍ الحفظ...' : 'حفظ نتيجة الجرد'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      <ItemDetailsModal
        isOpen={Boolean(editing)}
        lineItem={editing ? { itemId: editing.item_id, itemName: editing.item_name } : null}
        onClose={() => setEditing(null)}
        onSaved={load}
        categories={categories}
        suppliers={suppliers}
        warehouses={warehouses}
      />
    </ThemedPage>
  );
}
