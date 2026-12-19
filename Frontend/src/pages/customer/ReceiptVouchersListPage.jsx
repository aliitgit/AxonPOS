import { usePageData } from '../constants/pageRefresh';
import React, { useMemo, useState } from 'react';
import ThemedPage from '../constants/ThemedPage';
import { customerSelectStyles, selectTheme } from '../constants/selectTheme';
import Select from 'react-select';
import DatePicker, { registerLocale } from 'react-datepicker';
import { ar } from 'date-fns/locale';
import 'react-datepicker/dist/react-datepicker.css';
import {
  History,
  Search,
  UserCheck,
  Edit3,
  Ban,
  X,
  Save,
  PlusCircle,
  Loader2,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import { getCustomers } from '../../api/customers/customersapi';
import {
  getReceiptVouchers,
  cancelReceiptVoucher,
} from '../../api/customers/receiptVoucherApi';
import { apiRequest } from '../../api/client';

registerLocale('ar', ar);



const formatMoney = (value) => {
  const num = Number(value);
  if (!Number.isFinite(num)) return '0';
  return num.toLocaleString('en-US', { maximumFractionDigits: 2 });
};

const parseISODate = (str) => {
  if (!str) return null;
  const [y, m, d] = str.split('-').map(Number);
  if (!y || !m || !d) return null;
  return new Date(y, m - 1, d);
};

const formatISODate = (date) => {
  if (!date || !(date instanceof Date) || Number.isNaN(date.getTime())) return '';
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const getPaymentMethodLabel = (method) => {
  switch (String(method || '').toLowerCase()) {
    case 'cash':
      return 'نقدي';
    case 'network':
      return 'شبكة / تحويل';
    case 'visa':
      return 'فيزا';
    default:
      return method || 'نقدي';
  }
};

export default function ReceiptVouchersListPage({ onOpenNewVoucher }) {
  const [customers, setCustomers] = useState([]);
  const [customersLoading, setCustomersLoading] = useState(true);

  const [vouchers, setVouchers] = useState([]);
  const [totalCollected, setTotalCollected] = useState(0);
  const [loading, setLoading] = useState(false);

  const [filterCustomerId, setFilterCustomerId] = useState('');
  const [filterFrom, setFilterFrom] = useState('');
  const [filterTo, setFilterTo] = useState('');
  const [searchTerm, setSearchTerm] = useState('');

  const [feedback, setFeedback] = useState(null);
  const [cancellingId, setCancellingId] = useState(null);

  // نافذة فتح / تعديل سند قبض
  const [editingVoucher, setEditingVoucher] = useState(null);
  const [editForm, setEditForm] = useState({
    voucher_number: '',
    voucher_date: '',
    received_amount: '',
    payment_method: 'cash',
    notes: '',
  });
  const [savingEdit, setSavingEdit] = useState(false);

  usePageData(async (current, background) => {
    if (!background) setCustomersLoading(true);
    try {
      const res = await getCustomers();
      if (!current()) return;
      const list = Array.isArray(res)
        ? res
        : Array.isArray(res?.customers)
        ? res.customers
        : Array.isArray(res?.data?.customers)
        ? res.data.customers
        : [];
      setCustomers(list.filter((c) => Number(c.id) !== 1));
    } finally {
      if (current()) setCustomersLoading(false);
    }
  }, []);

  const loadVouchers = usePageData(async (current, background) => {
    if (!background) setLoading(true);
    try {
      const res = await getReceiptVouchers({
        customerId: filterCustomerId,
        from: filterFrom,
        to: filterTo,
      });
      if (!current()) return;
      setVouchers(Array.isArray(res?.vouchers) ? res.vouchers : []);
      setTotalCollected(Number(res?.total_collected ?? 0));
    } catch (err) {
      if (!current()) return;
      if (background) throw err;
      console.error('فشل جلب السندات:', err);
      setVouchers([]);
      setTotalCollected(0);
    } finally {
      if (current()) setLoading(false);
    }
  }, [filterCustomerId, filterFrom, filterTo]);

  const customerOptions = useMemo(
    () =>
      customers.map((c) => ({
        value: String(c.id),
        label: c.phone ? `${c.name} — ${c.phone}` : c.name || `زبون #${c.id}`,
      })),
    [customers]
  );

  const filteredVouchers = useMemo(() => {
    const q = searchTerm.trim().toLocaleLowerCase();
    if (!q) return vouchers;
    return vouchers.filter((v) => {
      const vNum = String(v.voucher_number || '').toLocaleLowerCase();
      const cName = String(v.customer_name || '').toLocaleLowerCase();
      const collector = String(v.collected_by_name || '').toLocaleLowerCase();
      const note = String(v.notes || '').toLocaleLowerCase();
      return vNum.includes(q) || cName.includes(q) || collector.includes(q) || note.includes(q);
    });
  }, [vouchers, searchTerm]);

  const openEditModal = (voucher) => {
    setEditingVoucher(voucher);
    setEditForm({
      voucher_number: voucher.voucher_number || '',
      voucher_date: voucher.voucher_date || '',
      received_amount: String(voucher.received_amount ?? ''),
      payment_method: voucher.payment_method || 'cash',
      notes: voucher.notes || '',
    });
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (!editingVoucher?.id) return;

    const newAmount = Number(editForm.received_amount);
    if (!Number.isFinite(newAmount) || newAmount <= 0) {
      setFeedback({ type: 'error', text: 'مبلغ القبض يجب أن يكون أكبر من صفر.' });
      return;
    }

    setSavingEdit(true);
    setFeedback(null);
    try {
      const res = await apiRequest(`/api/receipt-vouchers/${editingVoucher.id}`, {
        method: 'PUT',
        body: {
          voucher_number: editForm.voucher_number.trim(),
          voucher_date: editForm.voucher_date,
          received_amount: newAmount,
          payment_method: editForm.payment_method,
          notes: editForm.notes.trim() || null,
        },
      });
      if (res?.success === false) {
        throw new Error(res?.message || 'تعذر تعديل السند.');
      }
      setFeedback({
        type: 'success',
        text: `تم تحديث سند القبض رقم (${editForm.voucher_number || editingVoucher.voucher_number}) بنجاح.`,
      });
      setEditingVoucher(null);
      await loadVouchers();
    } catch (err) {
      setFeedback({ type: 'error', text: err?.message || 'فشل تعديل السند.' });
    } finally {
      setSavingEdit(false);
    }
  };

  const handleCancelVoucher = async (voucher) => {
    if (!voucher?.id || cancellingId) return;
    const confirmed = window.confirm(
      `هل أنت متأكد من إلغاء/حذف السند رقم (${voucher.voucher_number}) بمبلغ ${formatMoney(voucher.received_amount)} د.ع؟`
    );
    if (!confirmed) return;

    setCancellingId(voucher.id);
    setFeedback(null);
    try {
      const res = await cancelReceiptVoucher(voucher.id, 'إلغاء من شاشة السندات السابقة');
      if (res?.success === false) {
        throw new Error(res?.message || 'تعذر إلغاء السند.');
      }
      setFeedback({
        type: 'success',
        text: `تم إلغاء السند رقم (${voucher.voucher_number}) وتسوية الرصيد بنجاح.`,
      });
      await loadVouchers();
    } catch (err) {
      setFeedback({ type: 'error', text: err?.message || 'فشل إلغاء السند.' });
    } finally {
      setCancellingId(null);
    }
  };

  return (
    <ThemedPage className="space-y-5 p-4 sm:p-6 lg:p-7">
      {/* رأس الصفحة */}
      <div className="relative flex flex-wrap items-center justify-between gap-4 overflow-hidden rounded-[22px] border border-page-border/80 bg-page-panel px-5 py-5 shadow-[0_8px_28px_-22px_rgba(15,23,42,0.22)] sm:px-7">
        <div className="flex items-center gap-3">
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-page-accent-soft text-page-accent-text ring-1 ring-page-accent/25">
            <History className="h-5 w-5" />
          </span>
          <div>
            <h1 className="text-lg font-black tracking-tight text-page-text sm:text-xl">
              سندات القبض السابقة
            </h1>
            <p className="text-[length:calc(var(--app-font-size)*13/14)] leading-6 text-page-muted">
              استعراض جميع السندات مع فتح السند وتعديله أو إلغائه
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="rounded-xl border border-page-success/25 bg-page-success-soft/70 px-4 py-2.5 text-xs">
            <span className="font-bold text-page-success">الإجمالي: </span>
            <strong className="tabular-nums text-sm font-black text-page-success">
              {formatMoney(totalCollected)} د.ع
            </strong>
          </div>

          <button
            type="button"
            onClick={() => {
              if (typeof onOpenNewVoucher === 'function') {
                onOpenNewVoucher();
              } else {
                window.dispatchEvent(
                  new CustomEvent('open-app-tab', {
                    detail: { id: 'receipt-voucher', title: 'سند قبض' },
                  })
                );
              }
            }}
            className="inline-flex h-11 items-center gap-2 rounded-xl bg-page-accent px-5 text-sm font-extrabold text-page-on-accent shadow-sm transition duration-200 hover:-translate-y-0.5 hover:bg-page-accent-hover cursor-pointer"
          >
            <PlusCircle className="h-4 w-4" />
            سند قبض جديد
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`flex items-start gap-2.5 rounded-xl border px-4 py-3.5 text-sm font-bold ${
            feedback.type === 'success'
              ? 'border-page-accent/40 bg-page-accent-soft text-page-accent-text'
              : 'border-page-danger/40 bg-page-danger-soft text-page-danger'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-page-accent-text" />
          ) : (
            <AlertCircle className="h-4 w-4 shrink-0 text-page-danger" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* الفلاتر */}
      <div className="grid grid-cols-1 gap-4 rounded-[22px] border border-page-border/80 bg-page-panel p-5 shadow-[0_8px_30px_-24px_rgba(15,23,42,0.25)] md:grid-cols-12 sm:p-6">
        <div className="md:col-span-4">
          <label className="mb-1 block text-page-label font-extrabold text-page-secondary">الزبون</label>
          <Select
            theme={selectTheme}
            styles={customerSelectStyles}
            isLoading={customersLoading}
            isRtl
            isSearchable
            isClearable
            placeholder="كل الزبائن..."
            noOptionsMessage={() => 'لا يوجد زبائن'}
            options={customerOptions}
            value={customerOptions.find((o) => o.value === String(filterCustomerId)) || null}
            onChange={(opt) => setFilterCustomerId(opt ? opt.value : '')}
          />
        </div>

        <div className="md:col-span-2">
          <label className="mb-1 block text-page-label font-extrabold text-page-secondary">من تاريخ</label>
          <DatePicker
            locale="ar"
            selected={parseISODate(filterFrom)}
            onChange={(date) => setFilterFrom(formatISODate(date))}
            dateFormat="yyyy/MM/dd"
            placeholderText="البداية"
            isClearable
            wrapperClassName="w-full"
            className="h-11 w-full rounded-xl border border-page-border bg-page-subtle px-3.5 text-sm font-bold text-page-text outline-none transition focus:border-page-accent focus:bg-page-panel focus:ring-4 focus:ring-page-accent-soft"
          />
        </div>

        <div className="md:col-span-2">
          <label className="mb-1 block text-page-label font-extrabold text-page-secondary">إلى تاريخ</label>
          <DatePicker
            locale="ar"
            selected={parseISODate(filterTo)}
            onChange={(date) => setFilterTo(formatISODate(date))}
            dateFormat="yyyy/MM/dd"
            placeholderText="النهاية"
            isClearable
            wrapperClassName="w-full"
            className="h-11 w-full rounded-xl border border-page-border bg-page-subtle px-3.5 text-sm font-bold text-page-text outline-none transition focus:border-page-accent focus:bg-page-panel focus:ring-4 focus:ring-page-accent-soft"
          />
        </div>

        <div className="md:col-span-4">
          <label className="mb-1 block text-page-label font-extrabold text-page-secondary">
            بحث سريع
          </label>
          <div className="relative">
            <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-page-muted" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="رقم السند، الزبون، القابض..."
              className="h-11 w-full rounded-xl border border-page-border bg-page-subtle pr-10 pl-3.5 text-sm font-bold text-page-text outline-none transition focus:border-page-accent focus:bg-page-panel focus:ring-4 focus:ring-page-accent-soft"
            />
          </div>
        </div>
      </div>

      {/* الجدول */}
      <div className="rounded-[22px] border border-page-border/80 bg-page-panel p-5 shadow-[0_8px_30px_-24px_rgba(15,23,42,0.25)] sm:p-6">
        {loading ? (
          <div className="flex min-h-40 items-center justify-center text-xs font-bold text-page-muted">
            جارٍ تحميل السندات...
          </div>
        ) : filteredVouchers.length === 0 ? (
          <div className="flex min-h-40 items-center justify-center rounded-xl border border-dashed border-page-border bg-page-subtle/50 text-xs font-bold text-page-muted">
            لا توجد سندات قبض مطابقة.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-page-border/80">
            <table className="w-full min-w-[940px] border-separate border-spacing-0 text-right text-[length:calc(var(--app-font-size)*13/14)]">
              <thead>
                <tr className="border-b border-page-border bg-page-subtle text-page-secondary">
                  <th className="px-4 py-4 font-extrabold">رقم السند</th>
                  <th className="px-4 py-4 font-extrabold">التاريخ</th>
                  <th className="px-4 py-4 font-extrabold">الزبون</th>
                  <th className="px-4 py-4 font-extrabold">المبلغ السابق</th>
                  <th className="px-4 py-4 font-extrabold">مبلغ القبض</th>
                  <th className="px-4 py-4 font-extrabold">المبلغ المتبقي</th>
                  <th className="px-4 py-4 font-extrabold">طريقة القبض</th>
                  <th className="px-4 py-4 font-extrabold">المستخدم القابض</th>
                  <th className="px-4 py-4 font-extrabold">ملاحظات</th>
                  <th className="px-3 py-3 text-center font-extrabold">الإجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-page-border/90">
                {filteredVouchers.map((v) => (
                  <tr key={v.id} className="transition-colors duration-150 hover:bg-page-accent-soft/30">
                    <td className="whitespace-nowrap px-4 py-3.5 tabular-nums font-extrabold text-page-text">
                      {v.voucher_number}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5 tabular-nums text-page-secondary">
                      {v.voucher_date}
                    </td>
                    <td className="px-4 py-3.5 font-bold text-page-text">{v.customer_name}</td>
                    <td className="whitespace-nowrap px-4 py-3.5 tabular-nums font-bold text-page-secondary">
                      {formatMoney(v.previous_balance)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5 tabular-nums font-extrabold text-page-success">
                      {formatMoney(v.received_amount)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5 tabular-nums font-black text-page-accent-text">
                      {formatMoney(v.remaining_balance)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5">
                      <span className="inline-flex rounded-full border border-page-border bg-page-subtle px-3 py-1 text-page-label font-bold text-page-secondary">
                        {getPaymentMethodLabel(v.payment_method)}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5 font-bold text-page-info">
                      <span className="inline-flex items-center gap-1">
                        <UserCheck className="h-3.5 w-3.5" />
                        {v.collected_by_name || 'مستخدم النظام'}
                      </span>
                    </td>
                    <td className="max-w-xs px-4 py-3.5 text-page-secondary">{v.notes || '—'}</td>
                    <td className="whitespace-nowrap px-4 py-3.5 text-center">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditModal(v)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-page-accent/25 bg-page-accent-soft px-3 py-2 text-xs font-bold text-page-accent-text transition hover:border-page-accent hover:bg-page-accent-soft cursor-pointer"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          فتح / تعديل
                        </button>

                        <button
                          type="button"
                          disabled={cancellingId === v.id}
                          onClick={() => handleCancelVoucher(v)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-page-danger/25 bg-page-danger-soft px-3 py-2 text-xs font-bold text-page-danger transition hover:border-page-danger/40 hover:bg-page-danger/15 disabled:opacity-40 cursor-pointer"
                        >
                          <Ban className="h-3.5 w-3.5" />
                          حذف / إلغاء
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* نافذة فتح وتعديل السند */}
      {editingVoucher && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-[3px]">
          <div className="w-full max-w-lg rounded-[24px] border border-page-border/80 bg-page-panel p-6 shadow-[0_24px_80px_-24px_rgba(15,23,42,0.35)]">
            <div className="flex items-center justify-between border-b border-page-border pb-3">
              <div>
                <h3 className="text-sm font-extrabold text-page-text">
                  فتح وتعديل سند قبض — {editingVoucher.customer_name}
                </h3>
                <p className="text-page-label text-page-muted">
                  المبلغ السابق المسجل للسند: {formatMoney(editingVoucher.previous_balance)} د.ع
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingVoucher(null)}
                className="rounded-lg p-1 text-page-muted hover:bg-page-hover hover:text-page-secondary cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="mt-4 space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-bold text-page-secondary">رقم السند</label>
                  <input
                    type="text"
                    value={editForm.voucher_number}
                    onChange={(e) =>
                      setEditForm((prev) => ({ ...prev, voucher_number: e.target.value }))
                    }
                    className="h-11 w-full rounded-xl border border-page-border bg-page-subtle px-3.5 tabular-nums text-sm font-bold text-page-text outline-none transition focus:border-page-accent focus:bg-page-panel focus:ring-4 focus:ring-page-accent-soft"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-bold text-page-secondary">
                    مبلغ القبض (د.ع)
                  </label>
                  <input
                    type="number"
                    min="0.01"
                    step="any"
                    value={editForm.received_amount}
                    onChange={(e) =>
                      setEditForm((prev) => ({ ...prev, received_amount: e.target.value }))
                    }
                    className="h-11 w-full rounded-xl border border-page-border bg-page-subtle px-3.5 tabular-nums text-base font-black text-page-text outline-none transition focus:border-page-accent focus:bg-page-panel focus:ring-4 focus:ring-page-accent-soft"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-page-secondary">ملاحظات</label>
                <input
                  type="text"
                  value={editForm.notes}
                  onChange={(e) => setEditForm((prev) => ({ ...prev, notes: e.target.value }))}
                  className="h-11 w-full rounded-xl border border-page-border bg-page-subtle px-3.5 text-sm font-medium text-page-text outline-none transition focus:border-page-accent focus:bg-page-panel focus:ring-4 focus:ring-page-accent-soft"
                />
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-page-border pt-3">
                <button
                  type="button"
                  onClick={() => setEditingVoucher(null)}
                  className="h-11 rounded-xl border border-page-border px-5 text-sm font-bold text-page-secondary transition hover:bg-page-hover cursor-pointer"
                >
                  إغلاق
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="inline-flex h-11 items-center gap-2 rounded-xl bg-page-accent px-6 text-sm font-extrabold text-page-on-accent shadow-sm transition hover:bg-page-accent-hover disabled:opacity-50 cursor-pointer"
                >
                  {savingEdit && <Loader2 className="h-4 w-4 animate-spin" />}
                  <Save className="h-4 w-4" />
                  حفظ التعديل
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </ThemedPage>
  );
}
