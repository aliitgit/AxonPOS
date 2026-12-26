import {BarcodeTab, barcodeSnapshot} from './printing/barcodeTab';
import { usePageData } from '../constants/pageRefresh';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import ThemedPage from '../constants/ThemedPage';
import { selectTheme } from '../constants/selectTheme';
import Select from 'react-select';
import { Plus } from 'lucide-react';
import { hasPermission } from '../../utils/permissionHelper';
import { createItem, updateItem, getItemById } from '../../api/items/itemapi';
import { getCategories } from '../../api/categoriesapi/categoriesapi';
import { getSuppliers } from '../../api/suppliers/suppliersapi';
import { getWarehouses } from '../../api/warehouses/warehousesapi';
import { getUnits } from '../../api/unit/unitsapi';

const MAX_PACKAGES = 3;
const DEFAULT_UNITS = [];

const ROUND_OPTIONS = [
  { value: 0, label: 'بدون تقريب' },
  { value: 25, label: 'لأقرب 25' },
  { value: 50, label: 'لأقرب 50' },
  { value: 250, label: 'لأقرب 250' },
  { value: 1000, label: 'لأقرب 1000' },
];

const INITIAL_GENERAL = {
  name: '',
  code: '',
  categoryId: '',
  supplierId: '',
  warehouseId: '',
  minAlert: '',
  notes: '',
  isActive: true,
  isFavorite: false,
};

const toNum = (value) =>
  value === '' || value === null || value === undefined ? NaN : Number(value);

const formatNumber = (value) =>
  Number.isFinite(value)
    ? value.toLocaleString('en-US', { maximumFractionDigits: 2 })
    : '—';

const roundValue = (value, step) => {
  if (!Number.isFinite(value)) return NaN;
  return step > 0
    ? Math.round(value / step) * step
    : Math.round(value * 100) / 100;
};

const createEAN13 = () => {
  const base =
    '629' + Array.from({ length: 9 }, () => Math.floor(Math.random() * 10)).join('');
  const sum = base
    .split('')
    .reduce((total, digit, index) => total + Number(digit) * (index % 2 === 0 ? 1 : 3), 0);
  return base + ((10 - (sum % 10)) % 10);
};

const asArray = (value) => (Array.isArray(value) ? value : []);

const isEnabled = (value) => value === true || value === 1 || value === '1' || value === 'true';

const extractList = (response, key) => {
  if (Array.isArray(response)) return response;
  if (Array.isArray(response?.[key])) return response[key];
  if (Array.isArray(response?.data?.[key])) return response.data[key];
  return [];
};

const getRecordId = (record, alternateKey) => record?.id ?? record?.[alternateKey] ?? '';

const fieldClass = (hasError = false, extra = '') =>
  `h-11 w-full min-w-0 rounded-lg border px-3.5 text-sm text-page-text outline-none transition placeholder:text-page-muted
   ${hasError
     ? 'border-page-danger/60 bg-page-danger-soft/60 focus:border-page-danger focus:ring-2 focus:ring-page-danger/15'
     : 'border-page-border bg-page-subtle hover:border-page-muted/60 focus:border-page-accent focus:bg-page-panel focus:ring-2 focus:ring-page-accent-soft'}
   disabled:cursor-not-allowed disabled:opacity-60 ${extra}`;

function Field({ label, required = false, hint, error, children, className = '' }) {
  return (
    <div className={className} data-error={error ? 'true' : undefined}>
      {/* تم التعديل هنا لجعل العنوان والتلخيص على نفس السطر باستخدام justify-between */}
      <label className="mb-2 flex min-h-4 items-center justify-between gap-2 text-xs font-semibold text-page-secondary">
        <div className="flex items-center gap-1">
          <span>{label}</span>
          {required && <span className="text-page-danger">*</span>}
        </div>
        {hint && <span className="font-normal text-page-muted text-page-label" dir="ltr">{hint}</span>}
      </label>
      {children}
      {error && <p className="mt-1.5 text-page-label font-medium text-page-danger">{error}</p>}
    </div>
  );
}

function Toast({ toast, onClose }) {
  if (!toast) return null;
  const isError = toast.type === 'error';

  return (
    <div
      role="status"
      aria-live="polite"
      className={`fixed bottom-5 left-5 z-[100] flex max-w-[calc(100vw-2.5rem)] items-center gap-3 rounded-xl border px-4 py-3 text-sm shadow-[0_10px_35px_rgba(15,23,42,0.14)] ${
        isError ? 'border-page-danger/40 bg-page-danger-soft text-page-danger' : 'border-page-border bg-page-panel text-page-text'
      }`}
    >
      <span className="min-w-0 flex-1">{toast.message}</span>
      <button
        type="button"
        onClick={onClose}
        className="shrink-0 rounded-md px-2 py-1 text-xs font-semibold text-page-secondary transition hover:bg-page-hover hover:text-page-text"
      >
        إغلاق
      </button>
    </div>
  );
}

function TabButton({ active, complete, number, title, description, onClick, disabled }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-current={active ? 'step' : undefined}
      className={`relative flex min-w-0 flex-1 items-center gap-3 px-4 py-4 text-right transition sm:px-6 ${
        active ? 'bg-page-panel' : 'bg-transparent hover:bg-page-hover'
      } disabled:cursor-not-allowed disabled:opacity-60`}
    >
      <span
        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold transition ${
          active
            ? 'bg-page-accent text-page-on-accent'
            : complete
              ? 'bg-page-accent-soft text-page-accent-text'
              : 'bg-page-hover text-page-muted'
        }`}
      >
        {complete ? '✓' : number}
      </span>
      <span className="min-w-0">
        <span className={`block truncate text-sm font-bold ${active ? 'text-page-text' : 'text-page-secondary'}`}>
          {title}
        </span>
        <span className="mt-0.5 hidden truncate text-page-label text-page-muted sm:block">
          {description}
        </span>
      </span>
      {active && <span className="absolute inset-x-4 bottom-0 h-[2px] rounded-full bg-page-accent sm:inset-x-6" />}
    </button>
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
      className={`relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-50 ${
        checked ? 'bg-page-accent' : 'bg-page-border'
      }`}
    >
      <span
        className={`absolute top-0.5 h-5 w-5 rounded-full shadow-sm transition-all ${
          checked ? 'right-0.5 bg-page-on-accent' : 'right-[22px] bg-page-panel'
        }`}
      />
    </button>
  );
}

function LookupSelect({ addLabel, onAdd, ...props }) {
  return (
    <div className="flex items-center gap-2">
      <SearchableSelect {...props} className="min-w-0 flex-1" />
      {onAdd && (
        <button
          type="button"
          aria-label={addLabel}
          title={addLabel}
          onClick={onAdd}
          disabled={props.disabled}
          className="grid size-10 shrink-0 cursor-pointer place-items-center rounded-xl border border-page-accent/30 bg-page-accent-soft text-page-accent-text transition hover:bg-page-accent hover:text-page-on-accent focus-visible:outline-2 focus-visible:outline-page-accent disabled:opacity-50"
        >
          <Plus size={19} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

function SearchableSelect({
  value,
  options,
  onChange,
  placeholder,
  noOptionsMessage,
  disabled,
  hasError = false,
  className = '',
}) {
  return (
    <Select
      className={className}
      value={options.find((option) => String(option.value) === String(value)) || null}
      onChange={(option) => onChange(option ? option.value : '')}
      options={options}
      placeholder={placeholder}
      noOptionsMessage={() => noOptionsMessage}
      isDisabled={disabled}
      isClearable
      isSearchable
      isRtl
      theme={selectTheme}
      styles={{
        control: (base, state) => ({
          ...base,
          minHeight: '44px',
          height: '44px',
          borderRadius: '9px',
          borderColor: hasError ? 'var(--page-danger)' : state.isFocused ? 'var(--theme-color)' : 'var(--page-border)',
          backgroundColor: hasError ? 'var(--page-danger-soft)' : state.isFocused ? 'var(--page-panel)' : 'var(--page-subtle)',
          boxShadow: state.isFocused ? '0 0 0 2px var(--theme-color-soft)' : 'none',
        }),
        placeholder: (base) => ({
          ...base,
          fontSize: 'var(--text-xs)',
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
        }),
        option: (base, state) => ({
          ...base,
          color: state.isSelected ? 'var(--theme-on-color)' : state.isDisabled ? 'var(--page-muted)' : 'var(--page-text)',
        }),
        menu: (base) => ({ ...base, zIndex: 9999, textAlign: 'right' }),
        menuPortal: (base) => ({ ...base, zIndex: 9999 }),
        menuList: (base) => ({ ...base, maxHeight: '200px', overflowY: 'auto' }),
      }}
    />
  );
}

function PackagingCard({
  onNewUnit,
  row,
  units,
  previousUnitName,
  unitName,
  openingQty,
  qtyError,
  errors,
  showErrors,
  smartPricing,
  onChange,
  onOpeningQtyChange,
  onSetDefault,
  onResetAuto,
  saving,
  isEdit = false,
  stockNow = null,
  stockEditValue = null,
  stockLocked = false,
  onStockEdit,
}) {
  const { p, i, count } = row;
  const error = showErrors ? errors || {} : {};
  const thisUnitName = unitName(p) || 'هذه الوحدة';
  const prevName = previousUnitName || 'الوحدة الأكبر';
  const title = count === 1
    ? 'الوحدة الوحيدة'
    : i === 0
      ? 'الوحدة الكبرى'
      : i === count - 1
        ? 'الوحدة الصغرى'
        : 'الوحدة الوسطى';

  const profit = Number.isFinite(row.buyNum) && Number.isFinite(row.sellNum)
    ? row.sellNum - row.buyNum
    : NaN;
  const margin = Number.isFinite(profit) && row.buyNum > 0 ? (profit / row.buyNum) * 100 : NaN;
  const unitOptions = asArray(units).map((unit) => ({
    value: getRecordId(unit, 'unit_id'),
    label: unit?.name || 'وحدة بدون اسم',
  })).filter((option) => option.value !== '');

  const handleChange = (field) => (event) => onChange(p.uid, field, event.target.value);
  const unitSpansFull = !(i === 0 && !isEdit);

  return (
    <section className={`min-w-0 rounded-xl bg-page-panel p-4 shadow-[0_2px_12px_rgba(15,23,42,0.035)] sm:p-5 ${
      p.isDefault ? 'ring-1 ring-page-accent/40' : 'ring-1 ring-page-border'
    }`}>
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-xs font-bold ${
            p.isDefault ? 'bg-page-accent text-page-on-accent' : 'bg-page-subtle text-page-secondary'
          }`}>
            {i + 1}
          </span>
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-page-text">{title}</h3>
            <p className="mt-1 max-w-sm text-page-label leading-5 text-page-muted">
              {i === 0
                ? 'أكبر وحدة تبيعها أو تشتريها (مثل: كرتون).'
                : `وحدة أصغر موجودة داخل ${prevName}.`}
            </p>
          </div>
        </div>

        <label className={`inline-flex items-center gap-2 rounded-lg px-2.5 py-2 text-page-label font-semibold transition ${
          isEdit ? 'cursor-not-allowed opacity-70' : 'cursor-pointer'
        } ${p.isDefault ? 'bg-page-accent-soft text-page-accent-text' : 'bg-page-subtle text-page-muted hover:bg-page-hover'}`}>
          <input
            type="radio"
            name="default-sale-packaging"
            checked={p.isDefault}
            onChange={() => onSetDefault(p.uid)}
            disabled={saving || isEdit}
            className="h-3.5 w-3.5 accent-page-accent"
          />
          الافتراضية للبيع
        </label>
      </div>

      <div className="grid grid-cols-1 gap-x-4 gap-y-4 sm:grid-cols-2">
       <Field label="اسم الوحدة" required error={error.unit} className={unitSpansFull ? 'sm:col-span-2' : ''}>
  <LookupSelect
    addLabel="إضافة وحدة جديدة"
    onAdd={!isEdit && onNewUnit ? () => onNewUnit(p.uid) : undefined}
    value={p.unitId}
    options={unitOptions}
    onChange={(value) => onChange(p.uid, 'unitId', value)}
    placeholder="اختر الوحدة كرتون، باكيت، قطعة."
    noOptionsMessage="لا توجد وحدات مطابقة"
    disabled={saving || isEdit}
    hasError={!!error.unit}
    className="[&_input::placeholder]:text-page-caption"
  />
</Field>
        {i === 0 && !isEdit && (
          <Field label="الكمية الافتتاحية" hint={thisUnitName !== 'هذه الوحدة' ? `(${thisUnitName})` : ''} error={qtyError}>
            <input
              type="number"
              min="0"
              step="any"
              inputMode="decimal"
              value={openingQty}
              onChange={(event) => onOpeningQtyChange(event.target.value)}
              disabled={saving}
              placeholder="0"
              className={fieldClass(!!qtyError, 'tabular-nums')}
            />
          </Field>
        )}

        {i > 0 && (
          <div className="sm:col-span-2 rounded-lg bg-page-subtle px-4 py-3.5">
            <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-page-secondary">
              <span>كل 1 {prevName} يحتوي على</span>
              <div className="w-24 shrink-0">
                <input
                  type="number"
                  min="1"
                  step="any"
                  inputMode="decimal"
                  value={p.factor}
                  onChange={handleChange('factor')}
                  disabled={saving || isEdit}
                  placeholder="مثلاً 12"
                  className={fieldClass(!!error.factor, 'h-10 text-center tabular-nums')}
                />
              </div>
              <span>{thisUnitName}</span>
            </div>
            {error.factor && <p className="mt-1.5 text-page-label font-medium text-page-danger">{error.factor}</p>}
            {!isEdit && Number.isFinite(row.qty) && row.qty > 0 && (
              <p className="mt-2 text-page-label text-page-muted">
                إجمالي الكمية الافتتاحية بهذه الوحدة: <b className="tabular-nums text-page-secondary">{formatNumber(row.qty)}</b> {thisUnitName}
              </p>
            )}
          </div>
        )}

        {isEdit && stockNow !== null && stockNow !== undefined && (
          <div className={`sm:col-span-2 rounded-lg px-4 py-3 ${stockEditValue !== null ? 'bg-page-warning-soft ring-1 ring-page-warning/40' : 'bg-page-success-soft'}`}>
            <div className="flex items-center justify-between gap-3">
              <span className={`text-page-label font-medium ${stockEditValue !== null ? 'text-page-warning' : 'text-page-success'}`}>
                الكمية الحالية بهذه الوحدة <span className="opacity-70">(قابلة للتعديل)</span>
              </span>
              <div className="flex items-center gap-2">
                <div className="w-28 shrink-0">
                  <input
                    type="number"
                    min="0"
                    step="any"
                    inputMode="decimal"
                    value={stockEditValue !== null ? stockEditValue : String(Number(stockNow))}
                    onChange={(event) => onStockEdit && onStockEdit(event.target.value)}
                    disabled={saving || stockLocked}
                    className={fieldClass(false, 'h-9 text-center tabular-nums font-bold')}
                  />
                </div>
                <span className="text-page-label font-medium text-page-secondary">{thisUnitName}</span>
              </div>
            </div>
            {stockEditValue !== null && (
              <p className="mt-2 text-page-caption text-page-warning">
                سيصبح المخزون {stockEditValue === '' ? '—' : stockEditValue} {thisUnitName} عند الحفظ، وتُحدَّث بقية الوحدات تلقائياً بعد الحفظ.
              </p>
            )}
            {stockLocked && (
              <p className="mt-2 text-page-caption text-page-muted">تعديل الكمية يتم من وحدة واحدة فقط، وتُحدَّث هذه بعد الحفظ.</p>
            )}
          </div>
        )}

        <Field label={`سعر الشراء (لكل 1 ${thisUnitName})`} required error={error.purchase} hint={row.buyAuto ? 'تلقائي' : ''}>
          <input
            type="number"
            min="0"
            step="any"
            inputMode="decimal"
            value={row.buyValue}
            onChange={handleChange('purchasePrice')}
            disabled={saving}
            placeholder="0"
            className={fieldClass(!!error.purchase, 'tabular-nums')}
          />
          {i > 0 && smartPricing && p.purchaseManual && (
            <button type="button" onClick={() => onResetAuto(p.uid, 'purchase')} className="mt-1.5 text-page-label font-semibold text-page-accent-text hover:underline">
              استعادة الحساب التلقائي
            </button>
          )}
          {row.buyAuto && row.buyNote && <p className="mt-1 text-page-caption text-page-muted" dir="ltr">{row.buyNote}</p>}
        </Field>

        <Field label={`سعر البيع (لكل 1 ${thisUnitName})`} required error={error.sell} hint={row.sellAuto ? 'تلقائي' : ''}>
          <input
            type="number"
            min="0"
            step="any"
            inputMode="decimal"
            value={row.sellValue}
            onChange={handleChange('sellPrice')}
            disabled={saving}
            placeholder="0"
            className={fieldClass(!!error.sell || (Number.isFinite(row.sellNum) && Number.isFinite(row.buyNum) && row.sellNum < row.buyNum), 'tabular-nums')}
          />
          {Number.isFinite(row.sellNum) && Number.isFinite(row.buyNum) && row.sellNum < row.buyNum && (
            <p className="mt-1 text-page-label font-bold text-page-danger flex items-center gap-1">
              ⚠️ تنبيه: سعر البيع أقل من سعر الشراء (هناك خسارة)!
            </p>
          )}
          {i > 0 && smartPricing && p.sellManual && (
            <button type="button" onClick={() => onResetAuto(p.uid, 'sell')} className="mt-1.5 text-page-label font-semibold text-page-accent-text hover:underline">
              استعادة الحساب التلقائي
            </button>
          )}
          {row.sellAuto && row.sellNote && <p className="mt-1 text-page-caption text-page-muted" dir="ltr">{row.sellNote}</p>}
        </Field>
      </div>

      {Number.isFinite(profit) && (
        <div className="mt-4 flex items-center justify-between border-t border-page-border pt-3 text-page-label">
          <span className="text-page-muted">الربح لكل 1 {thisUnitName}</span>
          <span className={`tabular-nums font-bold ${profit < 0 ? 'text-page-danger' : 'text-page-accent-text'}`} dir="ltr">
            {formatNumber(profit)} {Number.isFinite(margin) ? `· ${formatNumber(margin)}%` : ''}
          </span>
        </div>
      )}
    </section>
  );
}

function SummaryBar({ rows, chain, totalQuantity, smallestUnitName, quantityLabel = 'الكمية بالوحدة الأصغر' }) {
  const defaultRow = rows.find((row) => row.p.isDefault) || rows[0];
  const purchase = defaultRow?.buyNum;
  const sell = defaultRow?.sellNum;
  const profit = Number.isFinite(purchase) && Number.isFinite(sell) ? sell - purchase : NaN;
  const margin = Number.isFinite(profit) && purchase > 0 ? (profit / purchase) * 100 : NaN;

  return (
    <section className="overflow-hidden rounded-xl border border-page-accent/25 bg-page-panel shadow-[0_2px_12px_rgba(15,23,42,0.035)]">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
        <div>
          <h3 className="text-xs font-bold text-page-text">ملخص المادة</h3>
          <p className="mt-0.5 text-page-caption text-page-muted">القيم محسوبة حسب وحدة البيع الافتراضية.</p>
        </div>
        <span className="rounded-full bg-page-panel/80 px-2.5 py-1 text-page-caption font-semibold text-page-accent-text">
          {defaultRow ? (defaultRow.p.isDefault ? 'وحدة البيع الافتراضية محددة' : 'أول تعبئة') : 'لم تُحدد تعبئة'}
        </span>
      </div>

      <div className="grid grid-cols-2 divide-x divide-x-reverse divide-page-border border-t border-page-border sm:grid-cols-4">
        <div className="px-4 py-3">
          <p className="text-page-caption font-medium text-page-muted">سعر الشراء</p>
          <p className="mt-1 tabular-nums text-sm font-bold text-page-text">{formatNumber(purchase)}</p>
        </div>
        <div className="border-t border-page-border px-4 py-3 sm:border-t-0">
          <p className="text-page-caption font-medium text-page-muted">سعر البيع</p>
          <p className="mt-1 tabular-nums text-sm font-bold text-page-text">{formatNumber(sell)}</p>
        </div>
        <div className="border-t border-page-border px-4 py-3 sm:border-t-0">
          <p className="text-page-caption font-medium text-page-muted">الربح / الهامش</p>
          <p className={`mt-1 tabular-nums text-sm font-bold ${Number.isFinite(profit) && profit < 0 ? 'text-page-danger' : 'text-page-accent-text'}`}>
            {formatNumber(profit)}{Number.isFinite(margin) ? ` · ${formatNumber(margin)}%` : ''}
          </p>
        </div>
        <div className="border-t border-page-border px-4 py-3 sm:border-t-0">
          <p className="text-page-caption font-medium text-page-muted">{quantityLabel}</p>
          <p className="mt-1 tabular-nums text-sm font-bold text-page-text">
            {formatNumber(totalQuantity)} <span className="text-page-caption font-medium text-page-muted">{smallestUnitName}</span>
          </p>
        </div>
      </div>
    </section>
  );
}

export default function ItemsAddPage({
  onBack,
  onSaved,
  onOpenLookup,
  editItemId = null,
  units: propUnits,
  categories: propCategories,
  suppliers: propSuppliers,
  warehouses: propWarehouses,
}) {
  const uidRef = useRef(1);
  const basicPanelRef = useRef(null);
  const packagesPanelRef = useRef(null);

  const [categories, setCategories] = useState(() => asArray(propCategories));
  const [suppliers, setSuppliers] = useState(() => asArray(propSuppliers));
  const [warehouses, setWarehouses] = useState(() => asArray(propWarehouses));
  const [units, setUnits] = useState(() => asArray(propUnits));

  const makePackage = (overrides = {}) => ({
    uid: uidRef.current++,
    unitId: '',
    factor: '',
    barcodes: [''], // 👈 دعم مصفوفة باركودات آمنة
    purchasePrice: '',
    sellPrice: '',
    purchaseManual: false,
    sellManual: false,
    isDefault: false,
    ...overrides,
  });

  const openBarcode = React.useContext(BarcodeTab);
  const [activeTab, setActiveTab] = useState('basic');
  const [general, setGeneral] = useState({ ...INITIAL_GENERAL });
  const [packages, setPackages] = useState(() => [makePackage({ isDefault: true })]);
  const [openingQty, setOpeningQty] = useState('');
  const [smartPricing, setSmartPricing] = useState(true);
  const [roundStep, setRoundStep] = useState(0);
  const [showErrors, setShowErrors] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loadingItem, setLoadingItem] = useState(false);
  const [toast, setToast] = useState(null);
  const isEdit = !!editItemId;
  const [currentStock, setCurrentStock] = useState(null); // { base, byId } قادمة من الـ Backend
  const [stockEdit, setStockEdit] = useState(null); // { packagingId, value } عند تعديل الكمية من سطر وحدة

  // جلب البيانات الأساسية
  usePageData(async (current) => {
    const loadList = async (request, key, setter) => {
      const response = await request();
      if (current()) {
        const options = extractList(response, key).filter(o => o.is_active !== false || isEdit);
        setter(options);
        if (key === 'warehouses' && !isEdit) {
          const main = options.find(w => w.is_main) || (options.length === 1 ? options[0] : null);
          setGeneral(draft => draft.warehouseId || !main ? draft : { ...draft, warehouseId: String(main.id) });
        }
      }
    };

    const results = await Promise.allSettled([
      loadList(getCategories, 'categories', setCategories),
      loadList(getSuppliers, 'suppliers', setSuppliers),
      loadList(getWarehouses, 'warehouses', setWarehouses),
      loadList(getUnits, 'units', setUnits),
    ]);
    const failure = results.find((result) => result.status === 'rejected');
    if (failure) throw failure.reason;
  }, []);

  // جلب بيانات المادة في وضع التعديل (مع معالجة آمنة لمتغير pkg)
  useEffect(() => {
    if (!editItemId) return;
    let mounted = true;
    setLoadingItem(true);

    getItemById(editItemId)
      .then((res) => {
        if (!mounted) return;
        const item = res?.item
          || (Array.isArray(res?.items)
            ? res.items.find((i) => String(i.id) === String(editItemId))
            : null);
        if (item) {
setGeneral({
  name: item.name || '',
  code: item.code || item.codes?.find(c => c.code_type === 'PRIMARY')?.code_value || item.codes?.[0]?.code_value || '',
  createdAt: item.created_at || '', // 👈 جلب التاريخ من الاستعلام
  categoryId: item.category_id !== null && item.category_id !== undefined ? String(item.category_id) : '',
  supplierId: item.supplier_id !== null && item.supplier_id !== undefined ? String(item.supplier_id) : '',
  warehouseId: item.warehouse_id !== null && item.warehouse_id !== undefined ? String(item.warehouse_id) : '',
  minAlert: item.min_stock_alert !== undefined ? String(item.min_stock_alert) : '',
  notes: item.notes || '',
  isActive: item.is_active ?? item.isActive ?? true,
  isFavorite: item.is_favorite ?? item.isFavorite ?? false,
});

          if (Array.isArray(item.packagings) && item.packagings.length > 0) {
            const loadedPackages = item.packagings.map((pkg, idx) => {
              let pkgBarcodes = [''];
              if (Array.isArray(pkg.barcodes) && pkg.barcodes.length > 0) {
                pkgBarcodes = pkg.barcodes;
              } else if (pkg.barcode) {
                pkgBarcodes = [pkg.barcode];
              }

              return {
                uid: uidRef.current++,
                unitId: pkg.unit_id !== null && pkg.unit_id !== undefined ? String(pkg.unit_id) : '',
                id: pkg.id,
                // نعرض العدد النسبي (كم وحدة داخل الوحدة الأكبر) وليس المعامل المطلق
                factor: idx === 0 ? '' : String(pkg.qty_per_parent || ''),
                barcodes: pkgBarcodes,
                purchasePrice: pkg.purchase_price !== undefined ? String(pkg.purchase_price) : '',
                sellPrice: pkg.sell_price !== undefined ? String(pkg.sell_price) : '',
                purchaseManual: true,
                sellManual: true,
                isDefault: isEnabled(pkg.is_default_sale),
              };
            });
            setPackages(loadedPackages);
            setCurrentStock({
              base: Number(item.quantity) || 0,
              byId: Object.fromEntries(item.packagings.map((pkg) => [pkg.id, pkg.available_quantity])),
            });
          }
        }
      })
      .catch((err) => {
        console.error('فشل جلب بيانات المادة:', err);
        setToast({ type: 'error', message: 'تعذّر تحميل بيانات المادة للتعديل' });
      })
      .finally(() => {
        if (mounted) setLoadingItem(false);
      });

    return () => { mounted = false; };
  }, [editItemId]);

  const safeUnits = asArray(units);
  const safeCategories = asArray(categories);
  const safeSuppliers = asArray(suppliers);
  const safeWarehouses = asArray(warehouses);

  const unitName = (packaging) => {
    const found = safeUnits.find((unit) => String(getRecordId(unit, 'unit_id')) === String(packaging?.unitId));
    return found?.name || '';
  };

  const rows = useMemo(() => {
    const opening = toNum(openingQty);
    let factorFromLargest = 1;
    let previousBuy = NaN;
    let previousSell = NaN;

    return packages.map((packaging, index) => {
      const factor = index === 0 ? 1 : toNum(packaging.factor);
      if (index > 0) factorFromLargest *= factor;

      let buyRaw;
      let sellRaw;
      let buyAuto = false;
      let sellAuto = false;
      let buyNote = '';
      let sellNote = '';

      if (index === 0) {
        buyRaw = toNum(packaging.purchasePrice);
        sellRaw = toNum(packaging.sellPrice);
      } else {
        buyAuto = smartPricing && !packaging.purchaseManual;
        sellAuto = smartPricing && !packaging.sellManual;
        buyRaw = buyAuto ? previousBuy / factor : toNum(packaging.purchasePrice);
        sellRaw = sellAuto ? previousSell / factor : toNum(packaging.sellPrice);
        if (buyAuto && Number.isFinite(buyRaw)) buyNote = `${formatNumber(previousBuy)} ÷ ${formatNumber(factor)}`;
        if (sellAuto && Number.isFinite(sellRaw)) sellNote = `${formatNumber(previousSell)} ÷ ${formatNumber(factor)}`;
      }

      const buyValue = buyAuto
        ? Number.isFinite(buyRaw) ? String(roundValue(buyRaw, roundStep)) : ''
        : packaging.purchasePrice;
      const sellValue = sellAuto
        ? Number.isFinite(sellRaw) ? String(roundValue(sellRaw, roundStep)) : ''
        : packaging.sellPrice;

      previousBuy = buyRaw;
      previousSell = sellRaw;

      return {
        p: packaging,
        i: index,
        count: packages.length,
        factor,
        factorFromLargest,
        qty: Number.isFinite(opening) ? opening * (index === 0 ? 1 : factorFromLargest) : NaN,
        buyAuto,
        sellAuto,
        buyNote,
        sellNote,
        buyValue,
        sellValue,
        buyNum: toNum(buyValue),
        sellNum: toNum(sellValue),
      };
    });
  }, [packages, openingQty, smartPricing, roundStep]);

  const lastRow = rows[rows.length - 1];
  const totalBaseQuantity = lastRow?.qty ?? NaN;
  const smallestUnitName = lastRow ? unitName(lastRow.p) : '';

  const basicErrors = useMemo(() => {
    const errors = { name: '', minAlert: '' };
    if (!general.warehouseId && !isEdit) errors.warehouse = 'اختر المخزن';
    if (general.name.trim().length > 150) errors.name = 'الحد الأقصى 150 حرفاً';
    if (!general.name.trim()) errors.name = 'اسم المادة مطلوب';
    return errors;
  }, [general, isEdit]);

  const packagingErrors = useMemo(() => {
    const errors = { qty: '', packages: {} };
    rows.forEach((row) => {
      const packaging = row.p;
      const errorsForPackage = {};
      if (!isEdit && !packaging.unitId) errorsForPackage.unit = 'اختر الوحدة';
      if (!isEdit && row.i > 0 && !(row.factor >= 1)) errorsForPackage.factor = 'أدخل عدداً يساوي 1 أو أكثر';
      if (!Number.isFinite(row.buyNum) || row.buyNum < 0) errorsForPackage.purchase = 'أدخل سعر شراء صحيحاً';
      if (!Number.isFinite(row.sellNum) || row.sellNum < 0) errorsForPackage.sell = 'أدخل سعر بيع صحيحاً';
      if (Object.keys(errorsForPackage).length) errors.packages[packaging.uid] = errorsForPackage;
    });
    return errors;
  }, [rows, isEdit]);

  const hasBasicErrors = Object.values(basicErrors).some(Boolean);
  const hasPackagingErrors = !!packagingErrors.qty || Object.keys(packagingErrors.packages).length > 0;

  const handleGeneralChange = (event) => {
    const { name, value } = event.target;
    setGeneral((current) => ({ ...current, [name]: value }));
  };

  const handlePackageChange = (uid, field, value) => {
    setPackages((current) => current.map((packaging) => {
      if (packaging.uid !== uid) return packaging;
      const next = { ...packaging, [field]: value };
      if (field === 'purchasePrice') next.purchaseManual = true;
      if (field === 'sellPrice') next.sellManual = true;
      return next;
    }));
  };

  const handleResetAuto = (uid, type) => {
    setPackages((current) => current.map((packaging) =>
      packaging.uid === uid
        ? { ...packaging, [type === 'purchase' ? 'purchaseManual' : 'sellManual']: false }
        : packaging
    ));
  };

  const handleAddPackage = () => {
    if (packages.length >= MAX_PACKAGES || saving) return;
    setPackages((current) => [...current, makePackage()]);
  };

  const handleRemovePackage = () => {
    if (packages.length <= 1 || saving) return;
    setPackages((current) => current.slice(0, -1));
  };

  const handleSetDefault = (uid) => {
    setPackages((current) => current.map((packaging) => ({ ...packaging, isDefault: packaging.uid === uid })));
  };

  const handleGenerateBarcode = (uid) => {
    const newCode = createEAN13();
    setPackages((current) => current.map((pkg) => {
      if (pkg.uid !== uid) return pkg;
      const currentBarcodes = Array.isArray(pkg.barcodes) && pkg.barcodes.length > 0 ? [...pkg.barcodes] : [''];
      currentBarcodes[0] = newCode;
      return { ...pkg, barcodes: currentBarcodes };
    }));
  };

  // تعديل الكمية من سطر وحدة: القيمة الجديدة تمثل الرصيد الكلي بوحدة هذا السطر
  const handleStockEdit = (packagingId, value) => {
    const original = currentStock?.byId?.[packagingId];
    if (value !== '' && Number(value) === Number(original)) {
      setStockEdit(null);
      return;
    }
    setStockEdit({ packagingId, value });
  };

  const handleCancel = () => {
    if (onBack) onBack();
  };

  const handleSubmit = async (event) => {
    event?.preventDefault();
    if (saving) return;
    setShowErrors(true);

    if (hasBasicErrors || hasPackagingErrors) {
      setActiveTab(hasBasicErrors ? 'basic' : 'packaging');
      setToast({ type: 'error', message: 'يرجى مراجعة الحقول المطلوبة' });
      return;
    }

    let setStock = null;
    if (isEdit && stockEdit) {
      const qty = Number(stockEdit.value);
      if (stockEdit.value === '' || !Number.isFinite(qty) || qty < 0) {
        setActiveTab('packaging');
        setToast({ type: 'error', message: 'أدخل كمية صحيحة (صفر أو أكثر) للمخزون' });
        return;
      }
      setStock = { packaging_id: Number(stockEdit.packagingId), quantity: qty };
    }

    const packagings = rows.map((row) => ({
      id: row.p.id || 0,
      tier_level: row.i + 1,
      unit_id: Number(row.p.unitId),
      unit_name: unitName(row.p),
      factor: row.i === 0 ? 1 : row.factor,
      purchase_price: row.buyNum,
      sell_price: row.sellNum,
      barcodes: Array.isArray(row.p.barcodes) ? row.p.barcodes.filter((b) => b.trim() !== '') : [],
      barcode: row.p.barcodes?.[0] || '',
      is_default_sale: row.p.isDefault,
      opening_quantity: Number.isFinite(row.qty) ? row.qty : 0,
    }));

const payload = {
  name: general.name.trim(),
  code: general.code.trim() || null,
  category_id: general.categoryId ? Number(general.categoryId) : null,
  supplier_id: general.supplierId ? Number(general.supplierId) : null,
  warehouse_id: general.warehouseId ? Number(general.warehouseId) : null,
  min_stock_alert: Number(general.minAlert) || 0,
  notes: general.notes.trim(),
  is_active: general.isActive,
  is_favorite: general.isFavorite,
  opening_quantity_base: Number.isFinite(totalBaseQuantity) ? totalBaseQuantity : 0,
  codes: [],
  packagings,
  set_stock: setStock,
};

    setSaving(true);

    try {
      let response;
      if (editItemId) {
        response = await updateItem(editItemId, payload);
      } else {
        response = await createItem(payload);
      }
      setToast({ type: 'success', message: response?.message || (editItemId ? 'تم تحديث المادة بنجاح' : 'تمت إضافة المادة بنجاح') });
      if (onSaved) onSaved(response);
    } catch (error) {
      let errorMsg = 'تعذر الحفظ. حاول مرة أخرى.';

      if (typeof error === 'string') {
        errorMsg = error;
      } else if (error?.data?.error) {
        errorMsg = error.data.error; 
      } else if (error?.message) {
        errorMsg = error.message;
      }

      setToast({ type: 'error', message: errorMsg });
    } finally {
      setSaving(false);
    }
  };

  const chain = useMemo(() => {
    if (rows.length <= 1) return [];
    const result = [];
    for (let index = 0; index < rows.length - 1; index += 1) {
      result.push(`1 ${unitName(rows[index].p) || '—'} = ${formatNumber(rows[index + 1].factor)} ${unitName(rows[index + 1].p) || '—'}`);
    }
    return result;
  }, [rows, units]);

  const addLookup = (moduleId, field, setOptions) => {
    onOpenLookup(moduleId, (record) => {
      setOptions((options) => [...options.filter(o => o.id !== record.id), record]);
      setGeneral((draft) => ({ ...draft, [field]: String(record.id) }));
    });
  };

  const selectOptions = {
    categories: safeCategories.map((c) => ({ value: getRecordId(c, 'category_id'), label: c?.name || '' })).filter((o) => o.value !== ''),
    suppliers: safeSuppliers.map((s) => ({ value: getRecordId(s, 'supplier_id'), label: s?.name || '' })).filter((o) => o.value !== ''),
    warehouses: safeWarehouses.map((w) => ({ value: getRecordId(w, 'warehouse_id'), label: w?.name || '' })).filter((o) => o.value !== ''),
  };

  if (loadingItem) {
    return (
      <ThemedPage className="flex min-h-[400px] items-center justify-center">
        <p className="text-sm font-bold text-page-secondary">جارٍ تحميل بيانات المادة للتعديل...</p>
      </ThemedPage>
    );
  }

  return (
    <ThemedPage className="w-full sm:py-7">
      <div className="w-full space-y-5 px-2 sm:px-4">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex min-w-0 items-start gap-3">
            {onBack && (
              <button
                type="button"
                onClick={handleCancel}
                disabled={saving}
                className="mt-0.5 rounded-lg bg-page-panel px-3.5 py-2.5 text-xs font-semibold text-page-secondary shadow-sm transition hover:bg-page-hover disabled:opacity-50"
              >
                رجوع
              </button>
            )}
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-bold tracking-tight text-page-text sm:text-2xl">
                  {editItemId ? `تعديل المادة: ${general.name || ''}` : 'إضافة مادة جديدة'}
                </h1>
                <span className="rounded-md bg-page-accent-soft px-2 py-1 text-page-caption font-bold text-page-accent-text">
                  {activeTab === 'basic' ? '01' : activeTab === 'packaging' ? '02' : '03'} / 03
                </span>
              </div>
              <p className="mt-1 text-xs leading-5 text-page-muted sm:text-sm">
                {editItemId ? 'تعديل بيانات المادة الحالية وتحديث التعبئات والباركودات.' : 'أدخل المعلومات الأساسية، التعبئات، وإدارة الباركودات المتعددة بكل مرونة.'}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={handleCancel}
              disabled={saving}
              className="rounded-lg bg-page-panel px-4 py-2.5 text-xs font-semibold text-page-secondary shadow-sm transition hover:bg-page-hover disabled:opacity-50"
            >
              إلغاء
            </button>
            <button
              type="submit"
              form="item-add-form"
              disabled={saving}
              className="inline-flex min-w-[125px] items-center justify-center gap-2 rounded-lg bg-page-accent px-5 py-2.5 text-xs font-bold text-page-on-accent shadow-sm transition hover:bg-page-accent-hover disabled:opacity-60"
            >
              {saving && <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-page-on-accent/40 border-t-page-on-accent" />}
              {saving ? 'جارٍ الحفظ...' : (editItemId ? 'حفظ التعديلات' : 'حفظ المادة')}
            </button>
          </div>
        </header>

        <form id="item-add-form" onSubmit={handleSubmit} noValidate>
          <div className="overflow-visible rounded-2xl bg-page-panel shadow-[0_8px_35px_rgba(15,23,42,0.055)]">
            
            {/* شريط التبويبات (3 خطوات) */}
            <nav className="flex overflow-hidden rounded-t-2xl bg-page-subtle" aria-label="خطوات إضافة المادة">
              <TabButton
                active={activeTab === 'basic'}
                complete={!hasBasicErrors}
                number="1"
                title="البيانات الأساسية"
                description="التعريف والتصنيف والجهات"
                onClick={() => setActiveTab('basic')}
                disabled={saving}
              />
              <TabButton
                active={activeTab === 'packaging'}
                complete={!hasPackagingErrors}
                number="2"
                title="التعبئات والأسعار"
                description="الوحدات والكميات والتسعير"
                onClick={() => setActiveTab('packaging')}
                disabled={saving}
              />
              <TabButton
                active={activeTab === 'barcode'}
                complete={false}
                number="3"
                title="الباركود المتعدد"
                description="إدارة الباركود والطباعة"
                onClick={() => setActiveTab('barcode')}
                disabled={saving}
              />
            </nav>

            {/* التاب الأول: البيانات الأساسية */}
           {activeTab === 'basic' && (
  <div ref={basicPanelRef} className="space-y-7 px-4 py-6 sm:px-7 sm:py-8">
    <div className="grid grid-cols-1 gap-x-6 gap-y-5 md:grid-cols-2 xl:grid-cols-3">
      <Field label={<span className="text-base sm:text-lg font-extrabold text-page-text">اسم المادة</span>} required error={showErrors ? basicErrors.name : ''} className="md:col-span-2 xl:col-span-2">
        <input
          autoFocus
          type="text"
          name="name" maxLength={150}
          value={general.name}
          onChange={handleGeneralChange}
          disabled={saving}
          placeholder="أدخل اسم المادة"
          className={`${fieldClass(showErrors && !!basicErrors.name)} text-sm sm:text-base py-3`}
        />
      </Field>
      
      <Field label={<span className="text-base sm:text-lg font-extrabold text-page-text">كود المادة</span>} hint="اختياري">
        <input
          type="text"
          name="code" maxLength={100}
          value={general.code || ''}
          onChange={handleGeneralChange}
          disabled={saving}
          placeholder="مثلاً ITM-001"
          dir="ltr"
          className={fieldClass(false, 'text-left tabular-nums')}
        />
      </Field>

      {/* 👈 ظهور حقل تاريخ الإدخال حصرياً في وضع التعديل (Edit Mode) */}
      {/* ظهور حقل تاريخ الإدخال حصرياً في وضع التعديل (Edit Mode) */}
{editItemId && (
  <Field label={<span className="text-base sm:text-lg font-extrabold text-page-text">تاريخ الإدخال في النظام</span>} hint="من قاعدة البيانات">
    <input
      type="text"
      value={(() => {
        if (!general.createdAt) return '—';
        // استخراج أجزاء التاريخ والوقت مباشرة من النص الخام لتجنب تغيير التوقيت المحلي للمتصفح
        const match = general.createdAt.match(/^(\d{4})-(\d{2})-(\d{2})[T\s](\d{2}):(\d{2}):(\d{2})/);
        if (!match) return general.createdAt;
        const [, year, month, day, hourStr, minute, second] = match;
        
        // تحويل الساعة إلى نظام 12 ساعة مع AM/PM
        let hour = parseInt(hourStr, 10);
        const ampm = hour >= 12 ? 'PM' : 'AM';
        hour = hour % 12;
        hour = hour ? hour : 12;
        const formattedHour = String(hour).padStart(2, '0');

        // التنسيق المطلوب: اليوم / الشهر / السنة (الشهر يتوسط النصف)
        return `${day}/${month}/${year} - ${formattedHour}:${minute}:${second} ${ampm}`;
      })()}
      disabled
      dir="ltr"
      className={fieldClass(false, 'bg-page-subtle text-left tabular-nums cursor-not-allowed text-page-muted')}
    />
  </Field>
)}
      <Field label={<span className="text-base sm:text-lg font-extrabold text-page-text">الصنف الرئيسي</span>}>
        <LookupSelect
          addLabel="إضافة صنف جديد"
          onAdd={onOpenLookup && hasPermission('MANAGE_CATEGORIES')
            ? () => addLookup('categories', 'categoryId', setCategories)
            : undefined}
          value={general.categoryId}
          options={selectOptions.categories}
          onChange={(value) => setGeneral((current) => ({ ...current, categoryId: value }))}
          placeholder="ابحث عن الصنف أو اختره"
          disabled={saving}
        />
      </Field>
      <Field label={<span className="text-base sm:text-lg font-extrabold text-page-text">المورد الرئيسي</span>}>
        <LookupSelect
          addLabel="إضافة مورد جديد"
          onAdd={onOpenLookup && hasPermission('MANAGE_SUPPLIERS')
            ? () => addLookup('suppliers', 'supplierId', setSuppliers)
            : undefined}
          value={general.supplierId}
          options={selectOptions.suppliers}
          onChange={(value) => setGeneral((current) => ({ ...current, supplierId: value }))}
          placeholder="ابحث عن المورد أو اختره"
          disabled={saving}
        />
      </Field>
      <Field label={<span className="text-base sm:text-lg font-extrabold text-page-text">المخزن</span>} required error={showErrors ? basicErrors.warehouse : ''} hint={isEdit ? 'مقفل بعد الإنشاء' : ''}>
        <LookupSelect
          addLabel="إضافة مخزن جديد"
          onAdd={!isEdit && onOpenLookup && hasPermission('MANAGE_WAREHOUSES')
            ? () => addLookup('warehouse', 'warehouseId', setWarehouses)
            : undefined}
          value={general.warehouseId}
          options={selectOptions.warehouses}
          onChange={(value) => setGeneral((current) => ({ ...current, warehouseId: value }))}
          placeholder="ابحث عن المخزن أو اختره"
          disabled={saving || isEdit}
        />
      </Field>
      <Field label="ملاحظات المادة" hint="اختياري" className="md:col-span-2 xl:col-span-2">
        <textarea
          name="notes" maxLength={500}
          rows={2}
          value={general.notes || ''}
          onChange={handleGeneralChange}
          disabled={saving}
          placeholder="أي ملاحظات داخلية تساعد فريق العمل..."
          className="min-h-[88px] w-full resize-y rounded-lg border border-page-border bg-page-subtle px-3.5 py-3 text-sm text-page-text outline-none transition placeholder:text-page-muted"
        />
      </Field>

      <div className="md:col-span-2 xl:col-span-3 grid grid-cols-1 sm:grid-cols-2 gap-4 rounded-xl border border-page-border bg-page-subtle p-4">
        <div className="flex items-center justify-between">
          <div>
            <span className="text-xs font-bold text-page-text block">حالة المادة (تفعيل / تعطيل)</span>
            <span className="text-page-caption text-page-muted">المواد المعطلة لن تظهر في شاشة المبيعات (POS).</span>
          </div>
          <Toggle
            checked={general.isActive}
            onChange={(val) => setGeneral((curr) => ({ ...curr, isActive: val }))}
            disabled={saving}
          />
        </div>

        <div className="flex items-center justify-between border-t sm:border-t-0 sm:border-r border-page-border pt-3 sm:pt-0 sm:pr-4">
          <div>
            <span className="text-xs font-bold text-page-text block">إضافة للمفضلة ⭐</span>
            <span className="text-page-caption text-page-muted">إظهار المادة في قائمة الوصول السريع للمفضلة.</span>
          </div>
          <Toggle
            checked={general.isFavorite}
            onChange={(val) => setGeneral((curr) => ({ ...curr, isFavorite: val }))}
            disabled={saving}
          />
        </div>
      </div>

    </div>

    <div className="flex flex-col-reverse justify-between gap-3 border-t border-page-border pt-5 sm:flex-row sm:items-center">
      <p className="text-page-label text-page-muted">الحقول المعلّمة بـ (*) مطلوبة لإتمام الحفظ.</p>
      <button
        type="button"
        onClick={() => setActiveTab('packaging')}
        disabled={saving}
        className="rounded-lg bg-page-accent px-5 py-3 text-xs font-bold text-page-on-accent transition hover:bg-page-accent-hover disabled:opacity-50"
      >
        متابعة إلى التعبئات والأسعار
      </button>
    </div>
  </div>
)}

            {/* التاب الثاني: التعبئات والأسعار */}
            {activeTab === 'packaging' && (
              <div ref={packagesPanelRef} className="space-y-5 rounded-b-2xl bg-page-subtle px-4 py-6 sm:px-6 sm:py-7">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  {/* <div>
                    <h2 className="text-base font-bold text-page-text">التعبئات والتسعير</h2>
                    <p className="mt-1 text-xs leading-5 text-page-muted">{isEdit ? 'عدّل الأسعار أو أضف رصيداً للمخزن.' : 'يمكن تعريف حتى ثلاث وحدات للمادة، من الأكبر إلى الأصغر.'}</p>
                  </div> */}
                  <div className="flex items-center gap-2">
                    <span className="rounded-lg bg-page-panel px-3 py-2 text-page-label font-semibold text-page-muted shadow-sm">
                      {packages.length} / {MAX_PACKAGES} تعبئات
                    </span>
                    {!isEdit && (
                      <>
                        <button
                      type="button"
                      onClick={handleRemovePackage}
                      disabled={packages.length <= 1 || saving}
                      className="rounded-lg bg-page-panel px-3.5 py-2.5 text-xs font-semibold text-page-secondary shadow-sm transition hover:bg-page-hover disabled:opacity-40"
                    >
                      حذف الأخيرة
                    </button>
                    <button
                      type="button"
                      onClick={handleAddPackage}
                      disabled={packages.length >= MAX_PACKAGES || saving}
                      className="rounded-lg bg-page-accent px-3.5 py-2.5 text-xs font-semibold text-page-on-accent transition hover:bg-page-accent-hover disabled:opacity-40"
                    >
                      + إضافة تعبئة
                    </button>
                      </>
                    )}
                  </div>
                </div>

                {/* {isEdit ? (
                  // <div className="flex items-start gap-2 rounded-xl border border-page-warning/40 bg-page-warning-soft px-4 py-3 text-xs leading-6 text-page-warning">
                  //   <span>🔒</span>
                  //   <p>الوحدات وعدد القطع داخل كل وحدة مقفلة بعد إنشاء المادة. يمكنك هنا تعديل الأسعار وإضافة رصيد فقط. لتغيير الوحدات احذف المادة وأضفها من جديد.</p>
                  // </div>
                ) : (
                  // <div className="rounded-xl border border-page-accent/25 bg-page-accent-soft/60 px-4 py-3 text-xs leading-6 text-page-accent-text">
                  //   ابدأ بالوحدة الأكبر (مثل كرتون)، ثم أضف وحدة أصغر داخلها (مثل باكيت) واكتب كم باكيت داخل الكرتون الواحد. كرر نفس الشيء للوحدة الأصغر (قطعة).
                  // </div>
                )} */}

               

                <div className="grid grid-cols-1 items-start gap-4 2xl:grid-cols-3">
                  {rows.map((row) => (
                    <PackagingCard
                      key={row.p.uid}
                      row={row}
                      units={safeUnits}
                      previousUnitName={row.i > 0 ? unitName(rows[row.i - 1].p) : ''}
                      unitName={unitName}
                      openingQty={openingQty}
                      qtyError={showErrors ? packagingErrors.qty : ''}
                      errors={packagingErrors.packages[row.p.uid]}
                      showErrors={showErrors}
                      smartPricing={smartPricing}
                      onChange={handlePackageChange}
                      onNewUnit={onOpenLookup && (hasPermission('MANAGE_CATEGORIES') || hasPermission('MANAGE_UNITS'))
                        ? (uid) => onOpenLookup('units', (record) => {
                            setUnits(prev => [...prev.filter(u => u.id !== record.id), record]);
                            handlePackageChange(uid, 'unitId', String(record.id));
                          })
                        : undefined}
                      onOpeningQtyChange={setOpeningQty}
                      onGenerateBarcode={handleGenerateBarcode}
                      onSetDefault={handleSetDefault}
                      onResetAuto={handleResetAuto}
                      isEdit={isEdit}
                      stockNow={currentStock?.byId?.[row.p.id] ?? null}
                      stockEditValue={stockEdit && stockEdit.packagingId === row.p.id ? stockEdit.value : null}
                      stockLocked={!!stockEdit && stockEdit.packagingId !== row.p.id}
                      onStockEdit={(value) => handleStockEdit(row.p.id, value)}
                      saving={saving}
                    />
                  ))}
                </div>

                <SummaryBar
                  rows={rows}
                  chain={chain}
                  totalQuantity={isEdit && currentStock ? currentStock.base : totalBaseQuantity}
                  quantityLabel={isEdit ? 'المخزون الحالي (بالوحدة الأصغر)' : 'الكمية بالوحدة الأصغر'}
                  smallestUnitName={smallestUnitName}
                />

                <div className="flex flex-col-reverse justify-between gap-3 border-t border-page-border pt-5 sm:flex-row sm:items-center">
                  <button
                    type="button"
                    onClick={() => setActiveTab('basic')}
                    disabled={saving}
                    className="rounded-lg bg-page-panel px-5 py-3 text-xs font-semibold text-page-secondary shadow-sm transition hover:bg-page-hover"
                  >
                    العودة إلى البيانات الأساسية
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('barcode')}
                    disabled={saving}
                    className="rounded-lg bg-page-accent px-5 py-3 text-xs font-bold text-page-on-accent transition hover:bg-page-accent-hover"
                  >
                    متابعة إلى خطوة الباركود ➔
                  </button>
                </div>
              </div>
            )}

            {/* التاب الثالث الجديد: إدارة الباركودات المتعددة والطباعة لكل تعبئة */}
            {activeTab === 'barcode' && (
              <div className="space-y-6 rounded-b-2xl bg-page-subtle px-4 py-6 sm:px-6 sm:py-8" dir="rtl">
                <div className="border-b border-page-border pb-4">
                  <h2 className="text-base font-extrabold text-page-text">إدارة الباركود والطباعة للتعبئات</h2>
                  <p className="mt-1 text-xs text-page-muted">
                    تم جلب التعبئات التي حددتها تلقائياً. يمكنك إضافة أكثر من باركود لكل تعبئة (مثل باركودات الشحنات المختلفة أو الشركات المصنعة).
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-6">
                  {rows.map((row, index) => {
                    const currentUnitName = unitName(row.p);
                    const cardTitle = index === 0 ? 'التعبئة الكبرى (الأساسية)' : index === 1 ? 'التعبئة الوسطى' : 'التعبئة الصغرى';
                    const barcodesList = Array.isArray(row.p.barcodes) ? row.p.barcodes : [''];

                    return (
                      <div 
                        key={row.p.uid} 
                        className="rounded-xl border border-page-border bg-page-panel p-5 shadow-[0_2px_10px_rgba(15,23,42,0.02)]"
                      >
                        {/* رأس الكارد - اسم التعبئة والوحدة */}
                        <div className="mb-4 flex flex-wrap items-center justify-between border-b border-page-border pb-3">
                          <div className="flex items-center gap-3">
                            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-page-accent-soft text-xs font-bold text-page-accent-text">
                              {index + 1}
                            </span>
                            <div>
                              <h3 className="text-sm font-bold text-page-text">{cardTitle}</h3>
                              <span className="text-page-label font-semibold text-page-muted">الوحدة: {currentUnitName || 'غير محددة'}</span>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setPackages((current) => current.map((pkg) => {
                                if (pkg.uid !== row.p.uid) return pkg;
                                const currentCodes = Array.isArray(pkg.barcodes) ? pkg.barcodes : [''];
                                return { ...pkg, barcodes: [...currentCodes, ''] };
                              }));
                            }}
                            disabled={saving}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-page-accent/40 bg-page-accent-soft/50 px-3 py-1.5 text-xs font-bold text-page-accent-text transition hover:bg-page-accent/20"
                          >
                            + إضافة باركود إضافي لهذه التعبئة
                          </button>
                        </div>

                        {/* خانات الباركود (تدعم تعدد الباركودات لكل تعبئة) */}
                        <div className="space-y-3">
                          {barcodesList.map((barcodeVal, bIndex) => (
                            <div key={bIndex} className="flex items-center gap-2">
                              <div className="relative flex-1">
                                <input
                                  type="text"
                                  dir="ltr"
                                  value={barcodeVal}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setPackages((current) => current.map((pkg) => {
                                      if (pkg.uid !== row.p.uid) return pkg;
                                      const currentCodes = Array.isArray(pkg.barcodes) ? [...pkg.barcodes] : [''];
                                      currentCodes[bIndex] = val;
                                      return { ...pkg, barcodes: currentCodes };
                                    }));
                                  }}
                                  placeholder="امسح الباركود أو أدخله هنا..."
                                  disabled={saving}
                                  className="h-11 w-full rounded-lg border border-page-border bg-page-subtle px-3.5 text-sm tabular-nums text-left text-page-text outline-none transition focus:border-page-accent focus:bg-page-panel focus:ring-2 focus:ring-page-accent-soft"
                                />
                              </div>

                              {/* زر توليد تلقائي EAN13 */}
                              <button
                                type="button"
                                onClick={() => {
                                  const newCode = createEAN13();
                                  setPackages((current) => current.map((pkg) => {
                                    if (pkg.uid !== row.p.uid) return pkg;
                                    const currentCodes = Array.isArray(pkg.barcodes) ? [...pkg.barcodes] : [''];
                                    currentCodes[bIndex] = newCode;
                                    return { ...pkg, barcodes: currentCodes };
                                  }));
                                }}
                                disabled={saving}
                                className="h-11 shrink-0 rounded-lg border border-page-border bg-page-subtle px-3.5 text-xs font-semibold text-page-secondary transition hover:bg-page-hover"
                              >
                                توليد EAN13
                              </button>

                              {/* زر طباعة الباركود */}
                              <button
                                type="button"
                                onClick={() => {
                                  const packages = rows.map(r => ({
                                    id:r.p.id, uid:r.p.uid, unitName:unitName(r.p),
                                    sell:r.sellNum, barcodes:r.p.barcodes || []
                                  }));
                                  if (!openBarcode?.(barcodeSnapshot(editItemId, general, packages, index, barcodeVal.trim() ? barcodeVal : ''))) {
                                    setToast({type:'error', message:'أغلق تبويباً لفتح طباعة الباركود.'});
                                  }
                                }}
                                disabled={saving}
                                title={barcodeVal.trim() ? 'معاينة وطباعة الباركود' : 'فتح محرر ليبل بدون باركود'}
                                className="h-11 shrink-0 rounded-lg border border-page-success/40 bg-page-success-soft px-3.5 text-xs font-bold text-page-success transition hover:bg-page-success/15 disabled:opacity-40"
                              >
                                طباعة
                              </button>

                              {/* زر حذف سطر الباركود الإضافي */}
                              {barcodesList.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setPackages((current) => current.map((pkg) => {
                                      if (pkg.uid !== row.p.uid) return pkg;
                                      const currentCodes = Array.isArray(pkg.barcodes) ? pkg.barcodes : [''];
                                      const newBarcodes = currentCodes.filter((_, idx) => idx !== bIndex);
                                      return { ...pkg, barcodes: newBarcodes.length ? newBarcodes : [''] };
                                    }));
                                  }}
                                  disabled={saving}
                                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-page-danger/40 bg-page-danger-soft text-page-danger transition hover:bg-page-danger/15"
                                  title="حذف هذا الباركود"
                                >
                                  ✕
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* أزرار التنقل السفلية للتاب */}
                <div className="flex justify-between border-t border-page-border pt-5">
                  <button
                    type="button"
                    onClick={() => setActiveTab('packaging')}
                    disabled={saving}
                    className="rounded-lg border border-page-border bg-page-panel px-5 py-3 text-xs font-semibold text-page-secondary shadow-sm transition hover:bg-page-hover"
                  >
                    السابق (التعبئات والأسعار)
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="inline-flex items-center justify-center gap-2 rounded-lg bg-page-accent px-7 py-3 text-xs font-bold text-page-on-accent shadow-sm transition hover:bg-page-accent-hover disabled:opacity-60"
                  >
                    {saving && <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-page-on-accent/40 border-t-page-on-accent" />}
                    {saving ? 'جارٍ الحفظ...' : (editItemId ? 'حفظ التعديلات نهائياً' : 'حفظ المادة الجديدة')}
                  </button>
                </div>
              </div>
            )}

          </div>
        </form>
      </div>
      <Toast toast={toast} onClose={() => setToast(null)} />
    </ThemedPage>
  );
}
