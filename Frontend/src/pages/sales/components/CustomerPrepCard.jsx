import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import DatePicker, { registerLocale } from 'react-datepicker';
import { ar } from 'date-fns/locale';
import 'react-datepicker/dist/react-datepicker.css';
import { offset, flip, shift } from '@floating-ui/react';
import { Store, User, Search, X, Check, Calendar, Hash, FileText } from 'lucide-react';

registerLocale('ar', ar);

// يبقي التقويم داخل الشاشة حتى لو كان الحقل على الحافة
const POPPER_MODIFIERS = [offset(6), flip({ padding: 8 }), shift({ padding: 8 })];
// أسماء أيام مختصرة غير متداخلة: «الجمعة» → «جمع»
const shortWeekDay = (name) => String(name).replace(/^ال/, '').slice(0, 3);

const field =
  'h-9 w-full min-w-0 rounded-lg border border-slate-200 bg-[#F8FAFC] px-2.5 text-xs font-semibold text-slate-900 outline-none transition focus:border-teal-600 focus:bg-white focus:ring-2 focus:ring-teal-600/10 disabled:opacity-70';
const label = 'mb-1 block truncate text-[11px] font-semibold text-slate-500';
const idOf = (c) => String(c.id ?? c.ID ?? '');
const nameOf = (c) => c.name ?? c.Name ?? '';
const phoneOf = (c) => c.phone ?? c.Phone ?? '';
const normalize = (v) =>
  String(v ?? '')
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[\u064b-\u065f\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 1632))
    .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 1776))
    .trim();

const pad = (n) => String(n).padStart(2, '0');
const todayDate = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
// 'YYYY-MM-DD' <-> Date محلي (بدون انزياح المنطقة الزمنية)
const parseYmd = (v) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v || ''));
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
};
const toYmd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

const groupTitle = 'mb-1.5 flex items-center gap-1 text-[10px] font-extrabold tracking-wide text-slate-400';

export default function CustomerPrepCard({
  warehouses,
  selectedWarehouseId,
  onWarehouseChange,
  customers,
  selectedCustomerId,
  onSelectCustomer,
  customerName,
  onCustomerNameChange,
  customerPhone,
  onCustomerPhoneChange,
  customerAddress,
  onCustomerAddressChange,
  invoiceDate,
  onInvoiceDateChange,
  listNumber,
  onListNumberChange,
  isRestored = false,
  disabled,
  isAdmin = false,
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const root = useRef(null);
  const input = useRef(null);
  const menu = useRef(null);
  const menuId = useId();

  const dateValue = parseYmd(invoiceDate) || parseYmd(todayDate());
  // رقم القائمة يُعدَّل فقط في القائمة الجديدة؛ في التعديل (مستدعاة) أو بعد الحفظ يكون مقفلاً
  const numberLocked = isRestored || !onListNumberChange;
  const numberValue =
    listNumber != null && String(listNumber).trim() !== '' ? String(listNumber) : '';

  const index = useMemo(
    () =>
      customers
        .filter((c) => idOf(c))
        .map((c) => ({ c, name: normalize(nameOf(c)), phone: normalize(phoneOf(c)) })),
    [customers]
  );

  const results = useMemo(() => {
    const q = normalize(customerName);
    return index
      .filter(({ name, phone }) => !q || name.includes(q) || phone.includes(q))
      .sort(
        (a, b) =>
          Number(b.name === q || b.phone === q) - Number(a.name === q || a.phone === q)
      )
      .slice(0, 40)
      .map((x) => x.c);
  }, [index, customerName]);

  useEffect(() => {
    const close = (e) => {
      if (!root.current?.contains(e.target)) {
        setOpen(false);
        setActive(-1);
      }
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, []);

  useEffect(() => {
    if (disabled) {
      setOpen(false);
      setActive(-1);
    }
  }, [disabled]);

  useEffect(() => {
    if (open && active >= 0) {
      menu.current?.querySelector(`[data-option="${active}"]`)?.scrollIntoView({ block: 'nearest' });
    }
  }, [active, open]);

  function choose(c) {
    onSelectCustomer(idOf(c));
    setOpen(false);
    setActive(-1);
  }

  function key(e) {
    if (e.nativeEvent?.isComposing) return;
    if (e.key === 'Escape' || e.key === 'Tab') {
      setOpen(false);
      setActive(-1);
      return;
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setOpen(true);
      if (results.length) {
        setActive((i) =>
          e.key === 'ArrowDown' ? (i + 1) % results.length : i <= 0 ? results.length - 1 : i - 1
        );
      }
      return;
    }
    if (e.key === 'Enter' && open) {
      e.preventDefault();
      if (active >= 0 && results[active]) choose(results[active]);
      else {
        setOpen(false);
        setActive(-1);
      }
    }
  }

  return (
    <section
      aria-label="بيانات القائمة والزبون"
      className="relative z-30 shrink-0 rounded-xl border border-slate-200 bg-white px-3 py-2"
    >
      <style>{`.sl-datepicker-pop{z-index:300}
.sl-datepicker-pop .react-datepicker{font-family:inherit}
.sl-datepicker-pop .react-datepicker__day-name,.sl-datepicker-pop .react-datepicker__day{width:2.3rem;line-height:2.3rem;margin:.1rem}
.sl-datepicker-pop .react-datepicker__day-name{font-size:.72rem;font-weight:700}
.sl-datepicker-pop .react-datepicker__navigation--previous{left:auto;right:8px;transform:scaleX(-1)}
.sl-datepicker-pop .react-datepicker__navigation--next{right:auto;left:8px;transform:scaleX(-1)}`}</style>

      <div className="flex flex-col gap-3 lg:flex-row">
        {/* اليمين: بيانات الزبون */}
        <div className="min-w-0 flex-1">
          <div className={groupTitle}>
            <User className="h-3 w-3" />
            بيانات الزبون
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1.5fr)_minmax(0,0.9fr)_minmax(0,1.3fr)]">
            <div
              ref={root}
              className="relative min-w-0"
              onBlur={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget)) {
                  setOpen(false);
                  setActive(-1);
                }
              }}
            >
              <label htmlFor={`${menuId}-input`} className={label}>
                اسم الزبون{' '}
                {selectedCustomerId && (
                  <span className="mr-1 font-medium text-teal-700">· مسجل</span>
                )}
              </label>
              <div className="relative">
                <Search className="pointer-events-none absolute right-2.5 top-3 h-3.5 w-3.5 text-slate-400" />
                <input
                  id={`${menuId}-input`}
                  ref={input}
                  role="combobox"
                  aria-expanded={open && !disabled}
                  aria-controls={menuId}
                  aria-autocomplete="list"
                  aria-activedescendant={
                    open && active >= 0 && results[active] ? `${menuId}-${active}` : undefined
                  }
                  autoComplete="off"
                  className={`${field} pr-8 pl-8`}
                  value={customerName}
                  disabled={disabled}
                  placeholder="ابحث بالاسم أو الهاتف، أو اكتب اسماً جديداً"
                  onFocus={(e) => {
                    e.target.select();
                    setOpen(true);
                    setActive(-1);
                  }}
                  onChange={(e) => {
                    onCustomerNameChange(e.target.value);
                    setOpen(true);
                    setActive(-1);
                  }}
                  onKeyDown={key}
                />
                {(customerName || selectedCustomerId) && (
                  <button
                    type="button"
                    aria-label="مسح الزبون"
                    disabled={disabled}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      onSelectCustomer('');
                      setActive(-1);
                      setOpen(true);
                      input.current?.focus();
                    }}
                    className="absolute left-1.5 top-1.5 rounded p-1 text-slate-400 hover:bg-slate-200"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              {open && !disabled && (
                <div className="absolute inset-x-0 top-full z-50 mt-1 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
                  <div className="border-b border-slate-100 px-3 py-2 text-[11px] text-slate-500">
                    اختر زبوناً مسجلاً أو اترك الاسم المكتوب للبيع المباشر
                  </div>
                  <div ref={menu} id={menuId} role="listbox" className="max-h-56 overflow-y-auto overscroll-contain">
                    {results.map((c, i) => (
                      <div
                        key={idOf(c)}
                        id={`${menuId}-${i}`}
                        data-option={i}
                        role="option"
                        aria-selected={idOf(c) === String(selectedCustomerId)}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => choose(c)}
                        onMouseEnter={() => setActive(i)}
                        className={`flex cursor-pointer items-center justify-between gap-2 border-b border-slate-100 px-3 py-2 text-xs ${
                          i === active ? 'bg-teal-50' : 'hover:bg-slate-50'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="truncate font-bold text-slate-800">{nameOf(c)}</div>
                          {phoneOf(c) && (
                            <div dir="ltr" className="text-right text-[11px] text-slate-500">
                              {phoneOf(c)}
                            </div>
                          )}
                        </div>
                        {idOf(c) === String(selectedCustomerId) && (
                          <Check className="h-4 w-4 shrink-0 text-teal-700" />
                        )}
                      </div>
                    ))}
                    {!results.length && (
                      <div className="px-3 py-3 text-xs text-slate-500">
                        لا توجد مطابقة. يمكنك كتابة اسم زبون مباشر.
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            <label className="min-w-0">
              <span className={label}>الهاتف</span>
              <input
                dir="ltr"
                className={`${field} text-right tabular-nums`}
                type="tel"
                value={customerPhone}
                disabled={disabled}
                onChange={(e) => onCustomerPhoneChange(e.target.value)}
                placeholder="07xxxxxxxxx"
              />
            </label>

            <label className="min-w-0">
              <span className={label}>العنوان</span>
              <input
                className={field}
                value={customerAddress}
                disabled={disabled}
                onChange={(e) => onCustomerAddressChange(e.target.value)}
                placeholder="عنوان الزبون"
              />
            </label>
          </div>
        </div>

        {/* اليسار: بيانات القائمة */}
        <div className="min-w-0 lg:w-[480px] lg:shrink-0 lg:border-r lg:border-slate-200 lg:pr-3">
          <div className={groupTitle}>
            <FileText className="h-3 w-3" />
            بيانات القائمة
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            <label className="min-w-0">
              <span className={label}>
                <Store className="ml-1 inline h-3 w-3" />
                المخزن
              </span>
              <select
                className={field}
                value={selectedWarehouseId}
                disabled={disabled}
                onChange={(e) => onWarehouseChange(e.target.value)}
              >
                <option value="">اختر المخزن</option>
                {isAdmin && <option value="all">الكل (جميع المخازن)</option>}
                {warehouses.map((w) => (
                  <option key={w.id ?? w.ID} value={String(w.id ?? w.ID)}>
                    {w.name ?? w.Name}
                  </option>
                ))}
              </select>
            </label>

            <label className="min-w-0">
              <span className={label}>
                <Hash className="ml-1 inline h-3 w-3" />
                رقم القائمة
                {isRestored && <span className="mr-1 font-medium text-amber-700">· تعديل</span>}
              </span>
              <input
                type="text"
                dir="ltr"
                value={numberValue}
                readOnly={numberLocked}
                disabled={disabled && !numberLocked}
                onChange={(e) => onListNumberChange?.(e.target.value)}
                placeholder={numberLocked ? '—' : 'تلقائي'}
                maxLength={30}
                className={`${field} text-center font-bold tabular-nums ${
                  numberLocked ? 'cursor-not-allowed bg-slate-100 text-teal-800' : ''
                }`}
                title={
                  numberLocked
                    ? 'رقم القائمة غير قابل للتغيير في التعديل أو بعد الحفظ'
                    : 'اتركه فارغاً ليُولَّد تلقائياً عند الحفظ'
                }
              />
            </label>

            <div className="col-span-2 min-w-0 sm:col-span-1">
              <span className={label}>
                <Calendar className="ml-1 inline h-3 w-3" />
                التاريخ
              </span>
              <DatePicker
                selected={dateValue}
                onChange={(d) => d && onInvoiceDateChange?.(toYmd(d))}
                locale="ar"
                dateFormat="yyyy/MM/dd"
                calendarStartDay={6}
                showMonthDropdown
                showYearDropdown
                dropdownMode="select"
                disabled={disabled || !onInvoiceDateChange}
                autoComplete="off"
                wrapperClassName="block w-full"
                formatWeekDay={shortWeekDay}
                popperClassName="sl-datepicker-pop"
                popperPlacement="bottom-start"
                popperModifiers={POPPER_MODIFIERS}
                popperProps={{ strategy: 'fixed' }}
                className={`${field} text-center tabular-nums`}
              />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}