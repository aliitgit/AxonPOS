import React, { useEffect, useMemo, useState } from 'react';
import Select from 'react-select';
import { X, Edit3, Save, AlertTriangle, Package, Lock, Loader2, Plus, Printer, Trash2 } from 'lucide-react';
import { getItemById, updateItem } from '../../../api/items/itemapi';
import { getCategories } from '../../../api/categoriesapi/categoriesapi';
import { getSuppliers } from '../../../api/suppliers/suppliersapi';
import { getWarehouses } from '../../../api/warehouses/warehousesapi';

// نفس تنسيق الحقول المستخدم في ItemsAddPage
const fieldClass = (hasError = false, extra = '') =>
  `h-11 w-full min-w-0 rounded-lg border px-3.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400
   ${hasError
     ? 'border-rose-300 bg-rose-50/60 focus:border-rose-500 focus:ring-2 focus:ring-rose-500/10'
     : 'border-slate-200 bg-[#F8FAFC] hover:border-slate-300 focus:border-blue-600 focus:bg-white focus:ring-2 focus:ring-blue-600/10'}
   disabled:cursor-not-allowed disabled:opacity-60 ${extra}`;

const createEAN13 = () => {
  const base = '629' + Array.from({ length: 9 }, () => Math.floor(Math.random() * 10)).join('');
  const sum = base.split('').reduce((total, digit, index) => total + Number(digit) * (index % 2 === 0 ? 1 : 3), 0);
  return base + ((10 - (sum % 10)) % 10);
};

const asArray = (value) => (Array.isArray(value) ? value : []);
const getRecordId = (record, alternateKey) => record?.id ?? record?.[alternateKey] ?? '';
const toNum = (value) => (value === '' || value === null || value === undefined ? NaN : Number(value));
const formatNumber = (value) =>
  Number.isFinite(value) ? value.toLocaleString('en-US', { maximumFractionDigits: 2 }) : '—';

const extractList = (response, key) => {
  if (Array.isArray(response)) return response;
  if (Array.isArray(response?.[key])) return response[key];
  if (Array.isArray(response?.data?.[key])) return response.data[key];
  return [];
};

function Field({ label, required = false, hint, error, children, className = '' }) {
  return (
    <div className={className}>
      <label className="mb-2 flex min-h-4 items-center justify-between gap-2 text-[12px] font-semibold text-slate-700">
        <span className="flex items-center gap-1">
          <span>{label}</span>
          {required && <span className="text-rose-500">*</span>}
        </span>
        {hint && <span className="text-[11px] font-normal text-slate-400">{hint}</span>}
      </label>
      {children}
      {error && <p className="mt-1.5 text-[11px] font-medium text-rose-600">{error}</p>}
    </div>
  );
}

function Toggle({ checked, onChange, disabled }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-50 ${checked ? 'bg-blue-600' : 'bg-slate-300'}`}
    >
      <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-all ${checked ? 'right-0.5' : 'right-[22px]'}`} />
    </button>
  );
}

function TabButton({ active, number, title, onClick, disabled }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-current={active ? 'step' : undefined}
      className={`relative flex min-w-0 flex-1 items-center gap-3 px-4 py-3.5 text-right transition ${active ? 'bg-white' : 'bg-transparent hover:bg-white/60'} disabled:opacity-60`}
    >
      <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${active ? 'bg-blue-600 text-white' : 'bg-slate-200 text-slate-500'}`}>
        {number}
      </span>
      <span className={`truncate text-sm font-bold ${active ? 'text-slate-900' : 'text-slate-600'}`}>{title}</span>
      {active && <span className="absolute inset-x-4 bottom-0 h-[2px] rounded-full bg-blue-600" />}
    </button>
  );
}

function SearchableSelect({ value, options, onChange, placeholder, disabled }) {
  return (
    <Select
      value={options.find((option) => String(option.value) === String(value)) || null}
      onChange={(option) => onChange(option ? option.value : '')}
      options={options}
      placeholder={placeholder}
      noOptionsMessage={() => 'لا توجد نتائج'}
      isDisabled={disabled}
      isClearable
      isSearchable
      isRtl
      menuPortalTarget={typeof document !== 'undefined' ? document.body : undefined}
      menuPosition="fixed"
      styles={{
        control: (base, state) => ({
          ...base,
          minHeight: '44px',
          height: '44px',
          borderRadius: '9px',
          borderColor: state.isFocused ? '#2563EB' : '#e2e8f0',
          backgroundColor: state.isFocused ? '#ffffff' : '#F8FAFC',
          boxShadow: state.isFocused ? '0 0 0 2px rgba(37, 99, 235, 0.10)' : 'none',
          fontSize: '13px',
        }),
        placeholder: (base) => ({ ...base, fontSize: '12px', color: '#94a3b8' }),
        menu: (base) => ({ ...base, textAlign: 'right' }),
        menuPortal: (base) => ({ ...base, zIndex: 400 }),
        menuList: (base) => ({ ...base, maxHeight: '190px' }),
      }}
    />
  );
}

/**
 * مودل تعديل المادة من شاشة الكاشير.
 * - تاب 1: البيانات الأساسية (الاسم، الكود، الصنف، المورد، المخزن، الحالة).
 * - تاب 2: التعبئات: الكمية الحالية (قابلة للتعديل) + الأسعار + الباركود.
 * الوحدات وعدد القطع داخل كل وحدة والمخزن مقفلة بعد الإنشاء، كما في ItemsAddPage.
 * onSaved(response) يُستدعى بعد نجاح الحفظ لتحديث المواد والأرصدة في الكاشير.
 */
export default function ItemDetailsModal({
  isOpen,
  onClose,
  lineItem,
  onSaved,
  categories: propCategories,
  suppliers: propSuppliers,
  warehouses: propWarehouses,
}) {
  const itemId = lineItem?.itemId ?? lineItem?.item_id ?? null;

  const [tab, setTab] = useState('basic');
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [showErrors, setShowErrors] = useState(false);

  const [general, setGeneral] = useState(null);
  const [pkgs, setPkgs] = useState([]);
  const [stock, setStock] = useState(null); // { base, byId }
  const [stockEdit, setStockEdit] = useState(null); // { packagingId, value }
  const [barcodeMsg, setBarcodeMsg] = useState(null); // { id, text }
  const [lists, setLists] = useState({
    categories: asArray(propCategories),
    suppliers: asArray(propSuppliers),
    warehouses: asArray(propWarehouses),
  });

  // تحميل المادة والقوائم عند فتح المودل
  useEffect(() => {
    if (!isOpen || !itemId) return undefined;
    let mounted = true;
    setTab('basic');
    setLoading(true);
    setLoadError('');
    setSaveError('');
    setShowErrors(false);
    setStockEdit(null);
    setBarcodeMsg(null);

    getItemById(itemId)
      .then((res) => {
        if (!mounted) return;
        const item = res?.item;
        if (!item) {
          setLoadError('تعذر العثور على المادة.');
          return;
        }
        setGeneral({
          name: item.name || '',
          code: item.code || '',
          createdAt: item.created_at || '',
          categoryId: item.category_id != null ? String(item.category_id) : '',
          supplierId: item.supplier_id != null ? String(item.supplier_id) : '',
          warehouseId: item.warehouse_id != null ? String(item.warehouse_id) : '',
          warehouseName: item.warehouse_name || '',
          isActive: item.is_active ?? true,
          isFavorite: item.is_favorite ?? false,
        });
        const list = asArray(item.packagings);
        setPkgs(list.map((pkg) => ({
          id: pkg.id,
          tier: pkg.tier_level,
          unitName: pkg.unit_name || 'وحدة',
          perParent: pkg.qty_per_parent,
          isDefault: !!pkg.is_default_sale,
          purchase: pkg.purchase_price != null ? String(pkg.purchase_price) : '',
          sell: pkg.sell_price != null ? String(pkg.sell_price) : '',
          barcodes: asArray(pkg.barcodes).filter(Boolean),
          sel: asArray(pkg.barcodes).filter(Boolean).length ? 0 : -1,
          draft: '',
        })));
        setStock({
          base: Number(item.quantity) || 0,
          byId: Object.fromEntries(list.map((pkg) => [pkg.id, pkg.available_quantity])),
        });
      })
      .catch((err) => {
        console.error('فشل جلب المادة:', err);
        if (mounted) setLoadError('تعذر تحميل بيانات المادة.');
      })
      .finally(() => { if (mounted) setLoading(false); });

    const loadList = async (request, key, field, provided) => {
      if (asArray(provided).length) return;
      try {
        const response = await request();
        if (mounted) setLists((current) => ({ ...current, [field]: extractList(response, key) }));
      } catch (error) {
        console.error('تعذر جلب القائمة:', error);
      }
    };
    loadList(getCategories, 'categories', 'categories', propCategories);
    loadList(getSuppliers, 'suppliers', 'suppliers', propSuppliers);
    loadList(getWarehouses, 'warehouses', 'warehouses', propWarehouses);

    return () => { mounted = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, itemId]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKeyDown = (event) => {
      if (event.key === 'Escape' && !saving) onClose?.();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose, saving]);

  const selectOptions = useMemo(() => ({
    categories: asArray(lists.categories).map((c) => ({ value: getRecordId(c, 'category_id'), label: c?.name || '' })).filter((o) => o.value !== ''),
    suppliers: asArray(lists.suppliers).map((s) => ({ value: getRecordId(s, 'supplier_id'), label: s?.name || '' })).filter((o) => o.value !== ''),
    warehouses: asArray(lists.warehouses).map((w) => ({ value: getRecordId(w, 'warehouse_id'), label: w?.name || '' })).filter((o) => o.value !== ''),
  }), [lists]);

  if (!isOpen || !lineItem) return null;

  const smallestUnitName = pkgs.length ? pkgs[pkgs.length - 1].unitName : '';
  const nameError = showErrors && !general?.name?.trim() ? 'اسم المادة مطلوب' : '';

  const priceErrors = (pkg) => ({
    purchase: !Number.isFinite(toNum(pkg.purchase)) || toNum(pkg.purchase) < 0 ? 'أدخل سعر شراء صحيحاً' : '',
    sell: !Number.isFinite(toNum(pkg.sell)) || toNum(pkg.sell) < 0 ? 'أدخل سعر بيع صحيحاً' : '',
  });

  const updatePkg = (id, field, value) =>
    setPkgs((current) => current.map((pkg) => (pkg.id === id ? { ...pkg, [field]: value } : pkg)));

  const setBarcodeMessage = (id, text) => setBarcodeMsg(text ? { id, text } : null);

  // إضافة باركود (من الماسح أو الكتابة) مع منع التكرار داخل المادة
  const addBarcode = (id, rawValue) => {
    const code = String(rawValue || '').trim();
    if (!code) return;
    if (pkgs.some((p) => p.barcodes.includes(code))) {
      setBarcodeMessage(id, 'هذا الباركود موجود مسبقاً في هذه المادة.');
      return;
    }
    setBarcodeMessage(id, '');
    setPkgs((current) => current.map((pkg) => (
      pkg.id === id ? { ...pkg, barcodes: [...pkg.barcodes, code], sel: pkg.barcodes.length, draft: '' } : pkg
    )));
  };

  const generateBarcode = (id) => {
    let code = createEAN13();
    while (pkgs.some((p) => p.barcodes.includes(code))) code = createEAN13();
    addBarcode(id, code);
  };

  const deleteBarcode = (id) => {
    setBarcodeMessage(id, '');
    setPkgs((current) => current.map((pkg) => {
      if (pkg.id !== id || pkg.sel < 0 || pkg.sel >= pkg.barcodes.length) return pkg;
      const barcodes = pkg.barcodes.filter((_, idx) => idx !== pkg.sel);
      return { ...pkg, barcodes, sel: barcodes.length ? Math.min(pkg.sel, barcodes.length - 1) : -1 };
    }));
  };

  // طباعة ملصق الباركود المحدد (يحتاج اتصالاً بالإنترنت لتحميل مكتبة الرسم، وإلا يُطبع الرقم نصاً)
  const printBarcode = (pkg) => {
    const code = pkg.barcodes[pkg.sel];
    if (!code) return;
    const win = window.open('', '_blank', 'width=420,height=360');
    if (!win) {
      setSaveError('اسمح بالنوافذ المنبثقة لتتمكن من الطباعة.');
      return;
    }
    const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const codeJson = JSON.stringify(code).replace(/</g, '\\u003c');
    win.document.write(`<!doctype html><html dir="rtl"><head><meta charset="utf-8"><title>باركود</title>
<style>@page{size:50mm 30mm;margin:2mm}body{margin:0;font-family:sans-serif;text-align:center}
.n{font-size:11px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.u{font-size:10px;color:#444}svg{width:100%;height:15mm}.t{font:11px monospace;direction:ltr}</style></head>
<body><div class="n">${esc(general?.name || '')}</div><div class="u">${esc(pkg.unitName)}</div>
<svg id="b"></svg><div class="t">${esc(code)}</div>
<script src="https://cdnjs.cloudflare.com/ajax/libs/jsbarcode/3.11.6/JsBarcode.all.min.js"><\/script>
<script>
var c=${codeJson};
try{JsBarcode("#b",c,{format:"EAN13",displayValue:false,margin:0,height:50});}
catch(e){try{JsBarcode("#b",c,{format:"CODE128",displayValue:false,margin:0,height:50});}catch(e2){}}
window.onload=function(){setTimeout(function(){window.print();},200);};
<\/script></body></html>`);
    win.document.close();
  };

  // تعديل الكمية من سطر وحدة: القيمة الجديدة تمثل الرصيد الكلي بوحدة هذا السطر
  const handleStockEdit = (packagingId, value) => {
    const original = stock?.byId?.[packagingId];
    if (value !== '' && Number(value) === Number(original)) {
      setStockEdit(null);
      return;
    }
    setStockEdit({ packagingId, value });
  };

  const handleClose = () => {
    if (!saving) onClose?.();
  };

  const handleSubmit = async (event) => {
    event?.preventDefault();
    if (saving || !general) return;
    setShowErrors(true);
    setSaveError('');

    if (!general.name.trim()) {
      setTab('basic');
      return;
    }
    if (pkgs.some((pkg) => priceErrors(pkg).purchase || priceErrors(pkg).sell)) {
      setTab('packaging');
      return;
    }

    let setStockPayload = null;
    if (stockEdit) {
      const qty = Number(stockEdit.value);
      if (stockEdit.value === '' || !Number.isFinite(qty) || qty < 0) {
        setTab('packaging');
        setSaveError('أدخل كمية صحيحة (صفر أو أكثر) للمخزون.');
        return;
      }
      setStockPayload = { packaging_id: Number(stockEdit.packagingId), quantity: qty };
    }

const code = general.code.trim();
    const payload = {
      name: general.name.trim(),
      code: code || null,
      category_id: general.categoryId ? Number(general.categoryId) : null,
      supplier_id: general.supplierId ? Number(general.supplierId) : null,
      warehouse_id: general.warehouseId ? Number(general.warehouseId) : null,
      is_active: general.isActive,
      is_favorite: general.isFavorite,
      codes: [],
      packagings: pkgs.map((pkg) => ({
        id: pkg.id,
        tier_level: pkg.tier,
        purchase_price: toNum(pkg.purchase),
        sell_price: toNum(pkg.sell),
        barcodes: [...new Set([...pkg.barcodes, pkg.draft].map((b) => String(b || '').trim()).filter(Boolean))],
      })),
      set_stock: setStockPayload,
    };
    try {
      setSaving(true);
      const response = await updateItem(itemId, payload);
      await onSaved?.(response);
      onClose?.();
} catch (error) {
      let message = 'تعذر حفظ التعديلات. حاول مرة أخرى.';
      if (typeof error === 'string') message = error;
      else if (error?.data?.error) message = error.data.error;
      else if (error?.message) message = error.message;

      if (message.includes('UQ_item_codes_value') || message.includes('duplicate key')) {
        message = 'هذا الكود أو الباركود مستخدم مسبقاً في النظام.';
      }
      setSaveError(message);
    } finally {
      setSaving(false);
    }
  };

  const itemTitle = general?.name || lineItem.itemName || lineItem.name || 'مادة';

  return (
    <div
      className="fixed inset-0 z-[220] flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-[2px] sm:p-5"
      dir="rtl"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) handleClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-[#F8FAFC] shadow-[0_20px_70px_rgba(15,23,42,0.28)]"
      >
        {/* الرأس */}
        <header className="flex items-start justify-between gap-4 border-b border-slate-200 bg-[#F7F9FF] px-4 py-4 sm:px-6">
          <div className="flex min-w-0 items-start gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-100 text-blue-700">
              <Edit3 className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <h2 className="text-base font-bold tracking-tight text-slate-900 sm:text-lg">تعديل المادة</h2>
              <p className="mt-0.5 truncate text-sm font-semibold text-slate-700" title={itemTitle}>{itemTitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            disabled={saving}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 shadow-sm transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50"
            aria-label="إغلاق النافذة"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        {loading || loadError || !general ? (
          <div className="flex min-h-[280px] flex-col items-center justify-center gap-3 p-6 text-center">
            {loading ? (
              <>
                <Loader2 className="h-6 w-6 animate-spin text-blue-600" />
                <p className="text-sm font-semibold text-slate-600">جارٍ تحميل بيانات المادة...</p>
              </>
            ) : (
              <>
                <AlertTriangle className="h-6 w-6 text-rose-500" />
                <p className="text-sm font-bold text-rose-700">{loadError || 'تعذر تحميل المادة.'}</p>
                <button type="button" onClick={handleClose} className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-600">إغلاق</button>
              </>
            )}
          </div>
        ) : (
          <form onSubmit={handleSubmit} noValidate className="flex min-h-0 flex-1 flex-col">
            <nav className="flex bg-[#F7F9FF]" aria-label="أقسام المادة">
              <TabButton active={tab === 'basic'} number="1" title="البيانات الأساسية" onClick={() => setTab('basic')} disabled={saving} />
              <TabButton active={tab === 'packaging'} number="2" title="التعبئات والمخزون" onClick={() => setTab('packaging')} disabled={saving} />
            </nav>

            <div className="min-h-0 flex-1 overflow-y-auto">
              {/* التاب الأول */}
              {tab === 'basic' && (
                <div className="space-y-5 bg-white px-4 py-5 sm:px-6 sm:py-6">
                  <div className="grid grid-cols-1 gap-x-4 gap-y-4 sm:grid-cols-2">
                    <Field label="اسم المادة" required error={nameError} className="sm:col-span-2">
                      <input
                        type="text"
                        value={general.name}
                        onChange={(e) => setGeneral((g) => ({ ...g, name: e.target.value }))}
                        disabled={saving}
                        placeholder="أدخل اسم المادة"
                        className={fieldClass(!!nameError)}
                      />
                    </Field>

                    <Field label="كود المادة" hint="اختياري">
                      <input
                        type="text"
                        value={general.code}
                        onChange={(e) => setGeneral((g) => ({ ...g, code: e.target.value }))}
                        disabled={saving}
                        placeholder="مثلاً ITM-001"
                        dir="ltr"
                        className={fieldClass(false, 'text-left font-mono')}
                      />
                    </Field>

                    <Field label="تاريخ الإدخال" hint="للعرض فقط">
                      <input
                        type="text"
                        value={general.createdAt ? general.createdAt.replace('T', ' ').slice(0, 16) : '—'}
                        disabled
                        dir="ltr"
                        className={fieldClass(false, 'bg-slate-100 text-left font-mono text-slate-500')}
                      />
                    </Field>

                    <Field label="الصنف الرئيسي">
                      <SearchableSelect
                        value={general.categoryId}
                        options={selectOptions.categories}
                        onChange={(value) => setGeneral((g) => ({ ...g, categoryId: value }))}
                        placeholder="اختر الصنف"
                        disabled={saving}
                      />
                    </Field>

                    <Field label="المورد الرئيسي">
                      <SearchableSelect
                        value={general.supplierId}
                        options={selectOptions.suppliers}
                        onChange={(value) => setGeneral((g) => ({ ...g, supplierId: value }))}
                        placeholder="اختر المورد"
                        disabled={saving}
                      />
                    </Field>

                    <Field label="المخزن" hint="مقفل بعد الإنشاء" className="sm:col-span-2">
                      <SearchableSelect
                        value={general.warehouseId}
                        options={selectOptions.warehouses}
                        onChange={() => {}}
                        placeholder={general.warehouseName || 'المخزن'}
                        disabled
                      />
                    </Field>
                  </div>

                  <div className="grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-[#F8FAFC] p-4 sm:grid-cols-2">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <span className="block text-xs font-bold text-slate-800">حالة المادة (تفعيل / تعطيل)</span>
                        <span className="text-[10px] text-slate-500">المعطّلة لا تظهر في شاشة المبيعات.</span>
                      </div>
                      <Toggle checked={general.isActive} onChange={(v) => setGeneral((g) => ({ ...g, isActive: v }))} disabled={saving} />
                    </div>
                    <div className="flex items-center justify-between gap-3 border-t border-slate-200 pt-3 sm:border-r sm:border-t-0 sm:pr-4 sm:pt-0">
                      <div>
                        <span className="block text-xs font-bold text-slate-800">إضافة للمفضلة ⭐</span>
                        <span className="text-[10px] text-slate-500">وصول سريع للمادة.</span>
                      </div>
                      <Toggle checked={general.isFavorite} onChange={(v) => setGeneral((g) => ({ ...g, isFavorite: v }))} disabled={saving} />
                    </div>
                  </div>
                </div>
              )}

              {/* التاب الثاني */}
              {tab === 'packaging' && (
                <div className="space-y-4 bg-[#F1F5FB] px-4 py-5 sm:px-6 sm:py-6">
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-white px-4 py-3 ring-1 ring-emerald-200">
                    <div>
                      <p className="text-[11px] font-semibold text-slate-500">المخزون الحالي</p>
                      <p className="font-mono text-xl font-extrabold text-emerald-700">
                        {formatNumber(stock?.base)} <span className="font-sans text-xs font-semibold text-slate-500">{smallestUnitName}</span>
                      </p>
                    </div>
                    <p className="flex items-center gap-1.5 text-[11px] text-slate-500">
                      <Lock className="h-3.5 w-3.5" /> الوحدات مقفلة. الكمية والأسعار والباركودات قابلة للتعديل.
                    </p>
                  </div>

                  <div className={`grid grid-cols-1 items-start gap-4 ${pkgs.length >= 3 ? 'lg:grid-cols-3' : pkgs.length === 2 ? 'lg:grid-cols-2' : ''}`}>
                  {pkgs.map((pkg, index) => {
                    const errs = showErrors ? priceErrors(pkg) : {};
                    const purchaseNum = toNum(pkg.purchase);
                    const sellNum = toNum(pkg.sell);
                    const loss = Number.isFinite(purchaseNum) && Number.isFinite(sellNum) && sellNum < purchaseNum;
                    const profit = Number.isFinite(purchaseNum) && Number.isFinite(sellNum) ? sellNum - purchaseNum : NaN;
                    const editing = stockEdit && stockEdit.packagingId === pkg.id;
                    const stockLocked = !!stockEdit && !editing;
                    const stockNow = stock?.byId?.[pkg.id];
                    const prevName = index > 0 ? pkgs[index - 1].unitName : '';
                    const hasSel = pkg.sel >= 0 && pkg.sel < pkg.barcodes.length;
                    const msg = barcodeMsg && barcodeMsg.id === pkg.id ? barcodeMsg.text : '';

                    return (
                      <section key={pkg.id} className={`min-w-0 rounded-xl bg-white p-4 ring-1 ${pkg.isDefault ? 'ring-blue-200' : 'ring-slate-100'}`}>
                        {/* رأس التعبئة */}
                        <div className="mb-3 flex items-start gap-2.5">
                          <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-xs font-bold ${pkg.isDefault ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-600'}`}>{index + 1}</span>
                          <div className="min-w-0">
                            <h3 className="flex flex-wrap items-center gap-1.5 text-sm font-bold text-slate-900">
                              <Package className="h-3.5 w-3.5 text-blue-600" /> {pkg.unitName}
                              {pkg.isDefault && <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold text-blue-700">الافتراضية للبيع</span>}
                            </h3>
                            {index > 0 && pkg.perParent > 0 && (
                              <p className="text-[11px] text-slate-400">كل 1 {prevName} = {formatNumber(Number(pkg.perParent))} {pkg.unitName}</p>
                            )}
                          </div>
                        </div>

                        {/* الكمية والأسعار */}
                        <div className="grid grid-cols-2 gap-3">
                          <Field label="الكمية الحالية" hint={pkg.unitName} className="col-span-2">
                            <input
                              type="number"
                              min="0"
                              step="any"
                              inputMode="decimal"
                              value={editing ? stockEdit.value : String(Number(stockNow ?? 0))}
                              onChange={(e) => handleStockEdit(pkg.id, e.target.value)}
                              disabled={saving || stockLocked}
                              className={fieldClass(false, `font-mono font-bold ${editing ? 'border-amber-300 bg-amber-50' : 'bg-emerald-50'}`)}
                            />
                          </Field>
                          <Field label="سعر الشراء" error={errs.purchase}>
                            <input
                              type="number"
                              min="0"
                              step="any"
                              inputMode="decimal"
                              value={pkg.purchase}
                              onChange={(e) => updatePkg(pkg.id, 'purchase', e.target.value)}
                              disabled={saving}
                              placeholder="0"
                              className={fieldClass(!!errs.purchase, 'font-mono')}
                            />
                          </Field>
                          <Field label="سعر البيع" error={errs.sell}>
                            <input
                              type="number"
                              min="0"
                              step="any"
                              inputMode="decimal"
                              value={pkg.sell}
                              onChange={(e) => updatePkg(pkg.id, 'sell', e.target.value)}
                              disabled={saving}
                              placeholder="0"
                              className={fieldClass(!!errs.sell || loss, 'font-mono')}
                            />
                          </Field>
                        </div>

                        {editing && (
                          <p className="mt-2 text-[10px] text-amber-700">
                            سيصبح المخزون {stockEdit.value === '' ? '—' : stockEdit.value} {pkg.unitName} عند الحفظ.
                          </p>
                        )}
                        {stockLocked && (
                          <p className="mt-2 text-[10px] text-slate-400">تعديل الكمية من وحدة واحدة فقط في كل مرة.</p>
                        )}
                        {loss && (
                          <div className="mt-2 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50/70 px-3 py-2 text-[11px] font-semibold text-rose-700">
                            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                            <span>سعر البيع أقل من الشراء (خسارة {formatNumber(Math.abs(profit))}).</span>
                          </div>
                        )}

                        {/* الباركودات */}
                        <div className="mt-4">
                          <p className="mb-2 flex items-center justify-between text-[12px] font-semibold text-slate-700">
                            <span>الباركودات</span>
                            <span className="text-[11px] font-normal text-slate-400">{pkg.barcodes.length}</span>
                          </p>
                          <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-2">
                            <input
                              type="text"
                              dir="ltr"
                              value={pkg.draft}
                              onChange={(e) => updatePkg(pkg.id, 'draft', e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault(); // منع حفظ النموذج، والماسح يرسل Enter
                                  addBarcode(pkg.id, pkg.draft);
                                }
                              }}
                              disabled={saving}
                              placeholder="امسح أو اكتب باركود ثم Enter"
                              className="mb-2 h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-left font-mono text-xs text-slate-800 outline-none transition placeholder:font-sans placeholder:text-slate-400 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/10 disabled:opacity-60"
                            />
                            <div className="max-h-32 min-h-[72px] space-y-1 overflow-y-auto">
                              {pkg.barcodes.length === 0 ? (
                                <p className="flex min-h-[72px] items-center justify-center text-[11px] text-slate-400">لا توجد باركودات لهذه التعبئة</p>
                              ) : pkg.barcodes.map((code, bIndex) => (
                                <button
                                  key={`${code}-${bIndex}`}
                                  type="button"
                                  onClick={() => updatePkg(pkg.id, 'sel', bIndex)}
                                  disabled={saving}
                                  dir="ltr"
                                  className={`flex w-full items-center gap-2 rounded-md border px-2.5 py-1.5 text-left font-mono text-xs transition ${
                                    pkg.sel === bIndex
                                      ? 'border-blue-300 bg-blue-50 font-bold text-blue-800'
                                      : 'border-transparent bg-white text-slate-700 hover:border-slate-200'
                                  }`}
                                >
                                  <span className={`h-2 w-2 shrink-0 rounded-full ${pkg.sel === bIndex ? 'bg-blue-600' : 'bg-slate-300'}`} />
                                  <span className="truncate">{code}</span>
                                </button>
                              ))}
                            </div>
                          </div>
                          {msg && <p className="mt-1.5 text-[11px] font-medium text-rose-600">{msg}</p>}

                          <div className="mt-2 grid grid-cols-3 gap-2">
                            <button
                              type="button"
                              onClick={() => generateBarcode(pkg.id)}
                              disabled={saving}
                              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 text-xs font-bold text-blue-700 transition hover:bg-blue-100 disabled:opacity-50"
                            >
                              <Plus className="h-4 w-4" /> توليد
                            </button>
                            <button
                              type="button"
                              onClick={() => printBarcode(pkg)}
                              disabled={saving || !hasSel}
                              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 text-xs font-bold text-emerald-700 transition hover:bg-emerald-100 disabled:opacity-40"
                            >
                              <Printer className="h-4 w-4" /> طباعة
                            </button>
                            <button
                              type="button"
                              onClick={() => deleteBarcode(pkg.id)}
                              disabled={saving || !hasSel}
                              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 text-xs font-bold text-rose-600 transition hover:bg-rose-100 disabled:opacity-40"
                            >
                              <Trash2 className="h-4 w-4" /> حذف
                            </button>
                          </div>
                        </div>
                      </section>
                    );
                  })}
                  </div>
                </div>
              )}
            </div>

            {saveError && (
              <div role="alert" className="border-t border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-700 sm:px-6">
                {saveError}
              </div>
            )}

            <footer className="flex items-center justify-between gap-2 border-t border-slate-200 bg-white px-4 py-3.5 sm:px-6">
              <p className="hidden text-[11px] text-slate-400 sm:block">التعديلات تُحفظ على المادة نفسها في النظام.</p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleClose}
                  disabled={saving}
                  className="h-11 rounded-lg border border-slate-200 bg-white px-5 text-xs font-semibold text-slate-600 shadow-sm transition hover:bg-slate-50 disabled:opacity-50"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex h-11 min-w-[145px] items-center justify-center gap-2 rounded-lg bg-blue-700 px-5 text-xs font-bold text-white shadow-sm transition hover:bg-blue-800 disabled:opacity-60"
                >
                  {saving ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" /> : <Save className="h-4 w-4" />}
                  {saving ? 'جارٍ الحفظ...' : 'حفظ التعديلات'}
                </button>
              </div>
            </footer>
          </form>
        )}
      </section>
    </div>
  );
}