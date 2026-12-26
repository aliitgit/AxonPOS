import { hasPermission } from '../../utils/permissionHelper';
import { usePageData } from '../constants/pageRefresh';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ThemedPage from '../constants/ThemedPage';
import {
  Users,
  UserPlus,
  Search,
  Phone,
  MapPin,
  ShieldCheck,
  Trash2,
  X,
  CheckCircle2,
  AlertCircle,
  Loader2,
  RotateCcw,
  Save,
  Wallet,
  FileSpreadsheet,
  Receipt,
} from 'lucide-react';
import {
  getCustomers,
  createCustomer,
  updateCustomer,
  deleteCustomer,
} from '../../api/customers/customersapi';
import { getCustomerBalance } from '../../api/cashersales/Customerbalanceapi';
import { apiRequest } from '../../api/client';

const EMPTY_FORM = {
  name: '',
  phone: '',
  address: '',
  is_permanent: false,
};

const formatMoney = (value) => {
  const num = Number(value);
  if (!Number.isFinite(num)) return '0';
  return num.toLocaleString('en-US', { maximumFractionDigits: 2 });
};

const formatDate = (dateStr) => {
  if (!dateStr) return '—';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return String(dateStr).slice(0, 10);
  return d.toLocaleDateString('en-CA');
};

export default function CustomersPage() {
  const [customers, setCustomers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // الزبون المحدد في المربع المعلوماتي على اليسار
  const [selectedCustomerId, setSelectedCustomerId] = useState(null);
  const [sideForm, setSideForm] = useState(EMPTY_FORM);
  const [savingInfo, setSavingInfo] = useState(false);

  // بيانات الرصيد الافتتاحي والحالي للزبون المحدد
// بيانات الرصيد الفعلي للزبون المحدد
const [loadingBalance, setLoadingBalance] = useState(false);
const [balanceUnavailable, setBalanceUnavailable] = useState(false);
const [balanceInput, setBalanceInput] = useState('0');
const [currentBalance, setCurrentBalance] = useState(0);
const [openingUpdatedAt, setOpeningUpdatedAt] = useState(null);
const [savingBalance, setSavingBalance] = useState(false);

  // البحث والفلترة
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState('all'); // 'all' | 'permanent' | 'non_permanent'

  // نافذة إضافة عميل جديد فقط
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [createForm, setCreateForm] = useState(EMPTY_FORM);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');

  // تأكيد الحذف
  const [deletingTarget, setDeletingTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  // إشعارات الصفحة
  const [toast, setToast] = useState(null);

  const showToast = useCallback((type, text) => {
    setToast({ type, text });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(t);
  }, [toast]);

  const loadCustomers = usePageData(async (current, background, preferredId = null) => {
    if (!background) setLoading(true);
    setError('');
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
      const activeList = list.filter((c) => !c.is_deleted);
      setCustomers(activeList);

      setSelectedCustomerId((prev) => {
        const targetId = preferredId ?? prev;
        if (targetId && activeList.some((c) => Number(c.id) === Number(targetId))) {
          return Number(targetId);
        }
        return activeList.length > 0 ? Number(activeList[0].id) : null;
      });
    } catch (err) {
      if (!current()) return;
      if (background) throw err;
      setError(err?.message || 'تعذر جلب قائمة العملاء.');
    } finally {
      if (current()) setLoading(false);
    }
  }, []);

  const selectedCustomer = useMemo(
    () => customers.find((c) => Number(c.id) === Number(selectedCustomerId)) || null,
    [customers, selectedCustomerId]
  );

  // عند تحديث القائمة نحدّث الحقول التي لم يغيّرها المستخدم فقط.
  const previousCustomer = useRef(null);
  useEffect(() => {
    const previous = previousCustomer.current;
    previousCustomer.current = selectedCustomer;
    setSideForm((draft) => {
      if (!selectedCustomer) return EMPTY_FORM;
      const next = {};
      for (const key of Object.keys(EMPTY_FORM)) {
        const value = (customer) => key === 'is_permanent' ? Boolean(customer[key]) : customer[key] || '';
        next[key] = previous && previous.id === selectedCustomer.id && draft[key] !== value(previous)
          ? draft[key]
          : value(selectedCustomer);
      }
      return next;
    });
  }, [selectedCustomer]);

  usePageData(async (current, background) => {
    if (!selectedCustomer) {
      setBalanceInput('0');
      setCurrentBalance(0);
      setOpeningUpdatedAt(null);
      setLoadingBalance(false);
      return;
    }
    if (!background) setLoadingBalance(true);
    try {
      const res = await getCustomerBalance(selectedCustomer.id);
      if (!current()) return;
      const balance = res?.balance ?? res ?? {};
      const amount = Number(balance.current_balance ?? balance.currentBalance ?? 0);
      const safe = Number.isFinite(amount) ? amount : 0;
      setBalanceUnavailable(false);
      setCurrentBalance(safe);
      setBalanceInput((draft) => background && draft !== String(currentBalance) ? draft : String(safe));
      setOpeningUpdatedAt(balance.updated_opening_at ?? balance.updatedOpeningAt ?? null);
    } catch (error) {
      if (!current()) return;
      setBalanceUnavailable(true);
      if (background) throw error;
      setCurrentBalance(0);
      setBalanceInput('0');
      setOpeningUpdatedAt(null);
    } finally {
      if (current()) setLoadingBalance(false);
    }
  }, [selectedCustomer?.id]);

  const stats = useMemo(() => {
    const total = customers.length;
    const permanent = customers.filter((c) => Boolean(c.is_permanent)).length;
    const walkIn = total - permanent;
    return { total, permanent, walkIn };
  }, [customers]);

  const filteredCustomers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return customers.filter((c) => {
      if (typeFilter === 'permanent' && !c.is_permanent) return false;
      if (typeFilter === 'non_permanent' && c.is_permanent) return false;
      if (!q) return true;
      return (
        String(c.name || '').toLowerCase().includes(q) ||
        String(c.phone || '').toLowerCase().includes(q) ||
        String(c.address || '').toLowerCase().includes(q) ||
        String(c.id || '').includes(q)
      );
    });
  }, [customers, searchQuery, typeFilter]);

  // حفظ تعديل معلومات الزبون مباشرة من المربع الجانبي
  const handleSaveCustomerInfo = async (e) => {
    e.preventDefault();
    if (savingInfo || !canEdit || !selectedCustomer || Number(selectedCustomer.id) === 1) return;

    const trimmedName = sideForm.name.trim();
    if (!trimmedName) {
      showToast('error', 'اسم العميل مطلوب.');
      return;
    }

    setSavingInfo(true);
    try {
      await updateCustomer(selectedCustomer.id, {
        name: trimmedName,
        phone: sideForm.phone.trim() ? sideForm.phone.trim() : null,
        address: sideForm.address.trim() ? sideForm.address.trim() : null,
        is_permanent: Boolean(sideForm.is_permanent),
      });
      showToast('success', `تم حفظ تعديلات بيانات "${trimmedName}" بنجاح.`);
      await loadCustomers(selectedCustomer.id);
    } catch (err) {
      showToast('error', err?.message || 'تعذر حفظ تعديلات بيانات العميل.');
    } finally {
      setSavingInfo(false);
    }
  };

  const handleSaveBalance = async () => {
  if (!selectedCustomer || savingBalance || loadingBalance || balanceUnavailable || !canSetBalance) return;
  if (!balanceInput.trim()) return showToast('error','أدخل الرصيد الجديد أو اكتب صفراً لتصفير الحساب');

  const parsedTargetBalance = Number(balanceInput);
  if (!Number.isFinite(parsedTargetBalance)) {
    showToast('error', 'أدخل قيمة رصيد صحيحة.');
    return;
  }

  const diff = parsedTargetBalance - currentBalance;
  if (Math.abs(diff) < 0.0001) {
    showToast('success', 'الرصيد مطابق للقيمة الحالية بالفعل.');
    return;
  }

  setSavingBalance(true);
  try {
    const res = await apiRequest(`/api/customers/${selectedCustomer.id}/opening-balance`, {
      method: 'PUT',
      body: {
        target_balance: parsedTargetBalance,
        previous_balance: currentBalance,
        diff,
      },
    });

    const updatedAt = res?.updated_opening_at || new Date().toISOString();
    const finalBalance =
      res?.current_balance !== undefined && Number.isFinite(Number(res.current_balance))
        ? Number(res.current_balance)
        : parsedTargetBalance;

    setCurrentBalance(finalBalance);
    setBalanceInput(String(finalBalance));
    setOpeningUpdatedAt(updatedAt);

    window.dispatchEvent(
      new CustomEvent('customer-opening-balance-updated', {
        detail: {
          customerId: selectedCustomer.id,
          customerName: selectedCustomer.name,
          previousBalance: currentBalance,
          currentBalance: finalBalance,
          diff: finalBalance - currentBalance,
          updatedAt,
        },
      })
    );

    showToast(
      'success',
      `تم تحديث رصيد "${selectedCustomer.name}" إلى ${formatMoney(finalBalance)} د.ع وتم تنبيه سجل الكشف.`
    );
  } catch (err) {
    showToast('error', err?.message || 'تعذر تحديث الرصيد في قاعدة البيانات.');
  } finally {
    setSavingBalance(false);
  }
};


  const handleCreateCustomer = async (e) => {
    e.preventDefault();
    if (creating) return;
    setCreateError('');

    const trimmedName = createForm.name.trim();
    if (!trimmedName) {
      setCreateError('اسم العميل مطلوب.');
      return;
    }

    setCreating(true);
    try {
      const res = await createCustomer({
        name: trimmedName,
        phone: createForm.phone.trim() ? createForm.phone.trim() : null,
        address: createForm.address.trim() ? createForm.address.trim() : null,
        is_permanent: Boolean(createForm.is_permanent),
      });
      setCreateModalOpen(false);
      setCreateForm(EMPTY_FORM);
      await loadCustomers(res?.id ?? null);
      showToast('success', `تم إضافة العميل "${trimmedName}" بنجاح.`);
    } catch (err) {
      setCreateError(err?.message || 'حدث خطأ أثناء إضافة العميل.');
    } finally {
      setCreating(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingTarget || Number(deletingTarget.id) === 1) return;
    setDeleting(true);
    try {
      await deleteCustomer(deletingTarget.id);
      const removedId = Number(deletingTarget.id);
      setDeletingTarget(null);
      await loadCustomers(removedId === Number(selectedCustomerId) ? null : selectedCustomerId);
      showToast('success', `تم حذف العميل "${deletingTarget.name}" بنجاح.`);
    } catch (err) {
      showToast('error', err?.message || 'تعذر حذف العميل.');
    } finally {
      setDeleting(false);
    }
  };

  const openLinkedTab = (tabId, title) => {
    if (!selectedCustomer) return;
    window.dispatchEvent(
      new CustomEvent('open-app-tab', {
        detail: {
          id: tabId,
          title,
          customerId: selectedCustomer.id,
        },
      })
    );
  };

  const canManage = hasPermission('MANAGE_CUSTOMERS');
  const canEdit = canManage || hasPermission('EDIT_CUSTOMERS');
  const canSetBalance = canManage || hasPermission('EDIT_CUSTOMER_BALANCE');
  const isBaseCashCustomer = selectedCustomer && Number(selectedCustomer.id) === 1;
  const balanceTone = balanceUnavailable ? {text:'text-page-muted',label:'غير متاح'} :
    currentBalance > 0
      ? { text: 'text-page-danger', label: 'عليه (مدين)' }
      : currentBalance < 0
      ? { text: 'text-page-success', label: 'له (دائن)' }
      : { text: 'text-page-secondary', label: 'مسدّد' };

  return (
    <ThemedPage className="px-3 py-4 sm:px-5 sm:py-5 lg:px-7">
      <div className="mx-auto max-w-[1600px] space-y-5">
        {/* Page heading */}
        <header className="flex flex-col gap-4 rounded-[26px] border border-page-border/80 bg-page-panel p-4 shadow-[0_10px_35px_-28px_rgba(15,23,42,0.28)] sm:flex-row sm:items-center sm:justify-between sm:px-6 sm:py-5">
          <div className="flex min-w-0 items-center gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-page-accent-soft text-page-accent-text ring-1 ring-page-accent/25">
              <Users className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="mb-1 flex items-center gap-2">
                <span className="h-1.5 w-1.5 rounded-full bg-page-accent" />
                <p className="text-page-caption font-black tracking-[0.12em] text-page-accent-text">إدارة الحسابات</p>
              </div>
              <h1 className="text-xl font-black tracking-tight text-page-text sm:text-[length:calc(var(--app-font-size)*22/14)]">العملاء</h1>
              <p className="mt-1 text-xs leading-5 text-page-muted sm:text-[length:calc(var(--app-font-size)*13/14)]">
                إدارة بيانات العملاء ومتابعة الأرصدة والحسابات من مكان واحد
              </p>
            </div>
          </div>

          {(canManage || hasPermission('ADD_CUSTOMERS')) && <button
            type="button"
            onClick={() => {
              setCreateForm(EMPTY_FORM);
              setCreateError('');
              setCreateModalOpen(true);
            }}
            className="inline-flex h-11 w-full shrink-0 items-center justify-center gap-2 rounded-xl bg-page-accent px-5 text-sm font-extrabold text-page-on-accent shadow-sm transition hover:bg-page-accent-hover focus:outline-none focus:ring-4 focus:ring-page-accent-soft sm:w-auto"
          >
            <UserPlus className="h-4 w-4" />
            إضافة عميل
          </button>}
        </header>

        {/* Summary */}
        <section className="grid grid-cols-1 gap-3 sm:grid-cols-3" aria-label="إحصائيات العملاء">
          <div className="flex items-center justify-between rounded-2xl border border-page-border/80 bg-page-panel px-4 py-3.5 shadow-[0_8px_24px_-22px_rgba(15,23,42,0.25)]">
            <div>
              <p className="text-xs font-bold text-page-muted">إجمالي العملاء</p>
              <p className="mt-1.5 text-2xl font-black tabular-nums text-page-text">{stats.total.toLocaleString('en-US')}</p>
            </div>
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-page-subtle text-page-secondary">
              <Users className="h-[18px] w-[18px]" />
            </span>
          </div>
          <div className="flex items-center justify-between rounded-2xl border border-page-accent/25 bg-page-panel px-4 py-3.5 shadow-[0_8px_24px_-22px_rgba(15,23,42,0.25)]">
            <div>
              <p className="text-xs font-bold text-page-muted">حسابات دائمة</p>
              <p className="mt-1.5 text-2xl font-black tabular-nums text-page-accent-text">{stats.permanent.toLocaleString('en-US')}</p>
            </div>
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-page-accent-soft text-page-accent-text">
              <ShieldCheck className="h-[18px] w-[18px]" />
            </span>
          </div>
          <div className="flex items-center justify-between rounded-2xl border border-page-info/25 bg-page-panel px-4 py-3.5 shadow-[0_8px_24px_-22px_rgba(15,23,42,0.25)]">
            <div>
              <p className="text-xs font-bold text-page-muted">عملاء نقدي / غير دائم</p>
              <p className="mt-1.5 text-2xl font-black tabular-nums text-page-info">{stats.walkIn.toLocaleString('en-US')}</p>
            </div>
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-page-info-soft text-page-info">
              <UserPlus className="h-[18px] w-[18px]" />
            </span>
          </div>
        </section>

        {/* Main workspace */}
        <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1.55fr)_minmax(350px,0.85fr)]">
          {/* Customers list */}
          <section className="min-w-0 overflow-hidden rounded-[24px] border border-page-border/80 bg-page-panel shadow-[0_10px_32px_-28px_rgba(15,23,42,0.3)]">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-page-border px-4 py-4 sm:px-5">
              <div>
                <h2 className="text-sm font-black text-page-text">قائمة العملاء</h2>
                <p className="mt-1 text-page-label text-page-muted">حدد عميلاً لعرض بياناته وإدارة حسابه</p>
              </div>
              <span className="rounded-lg bg-page-subtle px-2.5 py-1.5 text-page-label font-extrabold tabular-nums text-page-secondary">
                {filteredCustomers.length.toLocaleString('en-US')} من {customers.length.toLocaleString('en-US')}
              </span>
            </div>

            <div className="space-y-3 border-b border-page-border bg-page-subtle p-3.5 sm:p-4">
              <div className="relative">
                <Search className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-page-muted" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="ابحث بالاسم أو الهاتف أو العنوان أو الرقم..."
                  className="h-11 w-full rounded-xl border border-page-border bg-page-panel pr-10 pl-4 text-xs font-semibold text-page-text outline-none transition placeholder:font-medium placeholder:text-page-muted hover:border-page-muted/60 focus:border-page-accent focus:ring-4 focus:ring-page-accent-soft"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-page-border bg-page-panel p-1">
                  {[
                    { key: 'all', label: 'الكل' },
                    { key: 'permanent', label: 'دائمي' },
                    { key: 'non_permanent', label: 'غير دائمي' },
                  ].map((tab) => (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setTypeFilter(tab.key)}
                      className={`rounded-lg px-3 py-2 text-page-label font-extrabold transition ${
                        typeFilter === tab.key
                          ? 'bg-page-accent text-page-on-accent shadow-sm'
                          : 'text-page-muted hover:bg-page-hover hover:text-page-text'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                {(searchQuery || typeFilter !== 'all') && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setTypeFilter('all');
                    }}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-page-label font-bold text-page-muted transition hover:bg-page-hover hover:text-page-text"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    إعادة ضبط
                  </button>
                )}
              </div>
            </div>

            {loading ? (
              <div className="flex min-h-[320px] flex-col items-center justify-center gap-3 text-sm font-semibold text-page-muted">
                <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-page-accent-soft text-page-accent-text">
                  <Loader2 className="h-5 w-5 animate-spin" />
                </span>
                جارٍ تحميل قائمة العملاء...
              </div>
            ) : error ? (
              <div className="flex min-h-[320px] flex-col items-center justify-center gap-3 p-6 text-center">
                <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-page-danger-soft text-page-danger">
                  <AlertCircle className="h-5 w-5" />
                </span>
                <p className="max-w-sm text-sm font-bold text-page-danger">{error}</p>
                <button type="button" onClick={() => loadCustomers()} className="text-xs font-extrabold text-page-accent-text hover:text-page-accent-text">إعادة المحاولة</button>
              </div>
            ) : filteredCustomers.length === 0 ? (
              <div className="flex min-h-[320px] flex-col items-center justify-center gap-2 p-6 text-center">
                <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-page-subtle text-page-muted">
                  <Users className="h-5 w-5" />
                </span>
                <p className="text-sm font-extrabold text-page-secondary">لا توجد نتائج مطابقة</p>
                <p className="text-xs text-page-muted">جرّب تغيير عبارة البحث أو نوع الحساب</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[660px] border-collapse text-right text-xs">
                  <thead>
                    <tr className="border-b border-page-border bg-page-panel text-page-caption font-black tracking-wide text-page-muted">
                      <th className="w-14 px-4 py-3.5 font-black">الرقم</th>
                      <th className="px-3 py-3.5 font-black">العميل</th>
                      <th className="px-3 py-3.5 font-black">رقم الهاتف</th>
                      <th className="px-3 py-3.5 font-black">العنوان</th>
                      <th className="px-4 py-3.5 font-black">نوع الحساب</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-page-border">
                    {filteredCustomers.map((customer) => {
                      const isSelected = Number(customer.id) === Number(selectedCustomerId);
                      const isBase = Number(customer.id) === 1;
                      const isPerm = Boolean(customer.is_permanent);
                      return (
                        <tr
                          key={customer.id}
                          onClick={() => setSelectedCustomerId(Number(customer.id))}
                          aria-selected={isSelected}
                          className={`group cursor-pointer transition-colors ${
                            isSelected ? 'bg-page-accent-soft/75' : 'bg-page-panel hover:bg-page-hover/80'
                          }`}
                        >
                          <td className="px-4 py-3.5 text-page-label font-bold tabular-nums text-page-muted">{customer.id}</td>
                          <td className="px-3 py-3">
                            <div className="flex min-w-0 items-center gap-2.5">
                              <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-xs font-black ${isSelected ? 'bg-page-accent text-page-on-accent' : 'bg-page-subtle text-page-secondary group-hover:bg-page-panel'}`}>
                                {String(customer.name || '؟').trim().charAt(0)}
                              </span>
                              <div className="min-w-0">
                                <div className="flex min-w-0 items-center gap-1.5">
                                  <span className="truncate font-extrabold text-page-text">{customer.name || '—'}</span>
                                  {isBase && <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-page-info" />}
                                </div>
                                {isBase && <span className="mt-0.5 block text-page-caption font-bold text-page-info">الحساب الأساسي</span>}
                              </div>
                            </div>
                          </td>
                          <td className="whitespace-nowrap px-3 py-3.5 tabular-nums text-page-label text-page-secondary">
                            {customer.phone ? <span className="inline-flex items-center gap-1.5"><Phone className="h-3 w-3 text-page-muted" />{customer.phone}</span> : <span className="text-page-secondary">—</span>}
                          </td>
                          <td className="max-w-[190px] px-3 py-3.5 text-page-muted">
                            {customer.address ? <span className="flex items-center gap-1.5"><MapPin className="h-3 w-3 shrink-0 text-page-muted" /><span className="truncate">{customer.address}</span></span> : <span className="text-page-secondary">—</span>}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3.5">
                            <span className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-page-caption font-extrabold ${isPerm ? 'bg-page-accent-soft text-page-accent-text' : 'bg-page-subtle text-page-secondary'}`}>
                              <span className={`h-1.5 w-1.5 rounded-full ${isPerm ? 'bg-page-accent' : 'bg-page-muted'}`} />
                              {isPerm ? 'دائمي' : 'غير دائمي'}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {!loading && !error && filteredCustomers.length > 0 && (
              <div className="border-t border-page-border bg-page-subtle px-4 py-2.5 text-page-caption font-medium text-page-muted">
                اضغط على أي صف لعرض ملف العميل وتحديث بياناته
              </div>
            )}
          </section>

          {/* Customer profile and account controls */}
          <aside className="min-w-0 xl:sticky xl:top-4">
            <section className="overflow-hidden rounded-[24px] border border-page-border/80 bg-page-panel shadow-[0_10px_32px_-28px_rgba(15,23,42,0.3)]">
              {!selectedCustomer ? (
                <div className="flex min-h-[420px] flex-col items-center justify-center p-8 text-center">
                  <span className="flex h-16 w-16 items-center justify-center rounded-[22px] bg-page-subtle text-page-muted"><Users className="h-7 w-7" /></span>
                  <h2 className="mt-4 text-sm font-black text-page-text">ملف العميل</h2>
                  <p className="mt-2 max-w-[230px] text-xs leading-6 text-page-muted">اختر عميلاً من القائمة لعرض تفاصيله وإدارة بياناته ورصيده</p>
                </div>
              ) : (
                <>
                  <div className="border-b border-page-border bg-gradient-to-l from-page-accent-soft/80 via-page-panel to-page-panel p-4 sm:p-5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-page-accent text-lg font-black text-page-on-accent shadow-sm">
                          {String(selectedCustomer.name || '؟').trim().charAt(0)}
                        </div>
                        <div className="min-w-0">
                          <div className="mb-1 flex flex-wrap items-center gap-1.5">
                            <span className="rounded-md bg-page-panel px-1.5 py-0.5 tabular-nums text-page-caption font-black text-page-muted ring-1 ring-page-border">#{selectedCustomer.id}</span>
                            {isBaseCashCustomer ? (
                              <span className="rounded-md bg-page-info-soft px-1.5 py-0.5 text-page-caption font-extrabold text-page-info">حساب أساسي</span>
                            ) : selectedCustomer.is_permanent ? (
                              <span className="rounded-md bg-page-accent-soft px-1.5 py-0.5 text-page-caption font-extrabold text-page-accent-text">حساب دائم</span>
                            ) : (
                              <span className="rounded-md bg-page-subtle px-1.5 py-0.5 text-page-caption font-extrabold text-page-secondary">غير دائم</span>
                            )}
                          </div>
                          <h2 className="truncate text-base font-black text-page-text">{selectedCustomer.name}</h2>
                          <p className="mt-1 text-page-caption font-medium text-page-muted">تاريخ التسجيل: {formatDate(selectedCustomer.created_at)}</p>
                        </div>
                      </div>
                      {!isBaseCashCustomer && (canManage || hasPermission('DELETE_CUSTOMERS')) && (
                        <button
                          type="button"
                          onClick={() => setDeletingTarget(selectedCustomer)}
                          title="حذف العميل"
                          aria-label="حذف العميل"
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-page-border bg-page-panel text-page-muted transition hover:border-page-danger/40 hover:bg-page-danger-soft hover:text-page-danger"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="space-y-5 p-4 sm:p-5">
                    <form onSubmit={handleSaveCustomerInfo} className="space-y-3.5">
                      <div className="flex items-center justify-between">
                        <h3 className="text-xs font-black text-page-text">المعلومات الأساسية</h3>
                        {isBaseCashCustomer && <span className="text-page-caption font-bold text-page-muted">غير قابلة للتعديل</span>}
                      </div>
                      <div>
                        <label className="mb-1.5 block text-page-label font-bold text-page-muted">اسم العميل</label>
                        <input
                          type="text"
                          disabled={isBaseCashCustomer || !canEdit}
                          value={sideForm.name}
                          onChange={(e) => setSideForm((p) => ({ ...p, name: e.target.value }))}
                          className="h-10 w-full rounded-xl border border-page-border bg-page-subtle px-3 text-xs font-bold text-page-text outline-none transition placeholder:text-page-muted focus:border-page-accent focus:bg-page-panel focus:ring-4 focus:ring-page-accent-soft disabled:cursor-not-allowed disabled:opacity-60"
                        />
                      </div>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div>
                          <label className="mb-1.5 block text-page-label font-bold text-page-muted">رقم الهاتف</label>
                          <input
                            type="text"
                            disabled={isBaseCashCustomer || !canEdit}
                            value={sideForm.phone}
                            onChange={(e) => setSideForm((p) => ({ ...p, phone: e.target.value }))}
                            placeholder="غير محدد"
                            className="h-10 w-full rounded-xl border border-page-border bg-page-subtle px-3 tabular-nums text-xs font-bold text-page-text outline-none transition placeholder:text-page-muted focus:border-page-accent focus:bg-page-panel focus:ring-4 focus:ring-page-accent-soft disabled:cursor-not-allowed disabled:opacity-60"
                          />
                        </div>
                        <div>
                          <label className="mb-1.5 block text-page-label font-bold text-page-muted">العنوان</label>
                          <input
                            type="text"
                            disabled={isBaseCashCustomer || !canEdit}
                            value={sideForm.address}
                            onChange={(e) => setSideForm((p) => ({ ...p, address: e.target.value }))}
                            placeholder="المنطقة أو الحي"
                            className="h-10 w-full rounded-xl border border-page-border bg-page-subtle px-3 text-xs font-medium text-page-text outline-none transition placeholder:text-page-muted focus:border-page-accent focus:bg-page-panel focus:ring-4 focus:ring-page-accent-soft disabled:cursor-not-allowed disabled:opacity-60"
                          />
                        </div>
                      </div>
                      <label className={`flex items-start gap-2.5 rounded-xl border px-3 py-3 ${isBaseCashCustomer ? 'cursor-not-allowed border-page-border bg-page-subtle opacity-60' : 'cursor-pointer border-page-border bg-page-subtle hover:border-page-accent'}`}>
                        <input
                          type="checkbox"
                          disabled={isBaseCashCustomer || !canEdit}
                          checked={sideForm.is_permanent}
                          onChange={(e) => setSideForm((p) => ({ ...p, is_permanent: e.target.checked }))}
                          className="mt-0.5 h-4 w-4 rounded border-page-border text-page-accent-text focus:ring-page-accent"
                        />
                        <span>
                          <span className="block text-page-label font-extrabold text-page-secondary">حساب عميل دائم</span>
                          <span className="mt-0.5 block text-page-caption leading-5 text-page-muted">لإدارة الذمم والبيع الآجل وكشف الحساب</span>
                        </span>
                      </label>
                      {!isBaseCashCustomer && canEdit && (
                        <button
                          type="submit"
                          disabled={savingInfo}
                          className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-page-border bg-page-panel text-xs font-extrabold text-page-secondary transition hover:border-page-accent hover:bg-page-accent-soft hover:text-page-accent-text disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {savingInfo ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                          {savingInfo ? 'جارٍ حفظ المعلومات...' : 'حفظ بيانات العميل'}
                        </button>
                      )}
                    </form>

                    <div className="h-px bg-page-subtle" />

                    {/* Balance management */}
                    <section className="space-y-3 rounded-2xl border border-page-accent/25 bg-page-accent-soft p-3.5 sm:p-4">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-page-panel text-page-accent-text ring-1 ring-page-accent/25"><Wallet className="h-4 w-4" /></span>
                          <div>
                            <h3 className="text-xs font-black text-page-text">رصيد العميل</h3>
                            <p className="text-page-caption text-page-muted">القيمة الحالية في الحساب</p>
                          </div>
                        </div>
                        <span className={`rounded-lg bg-page-panel px-2 py-1 text-page-caption font-extrabold ${balanceTone.text}`}>{balanceTone.label}</span>
                      </div>

                      <div className="rounded-xl border border-page-accent/25 bg-page-panel px-3.5 py-3">
                        <p className="text-page-caption font-bold text-page-muted">الرصيد الفعلي الحالي</p>
                        <div className="mt-1 flex items-baseline gap-1.5">
                          <span className={`text-[length:calc(var(--app-font-size)*26/14)] font-black leading-none tabular-nums ${balanceTone.text}`}>
                            {loadingBalance ? '...' : balanceUnavailable ? 'تعذرت قراءة الرصيد' : formatMoney(currentBalance)}
                          </span>
                          <span className="text-page-caption font-extrabold text-page-muted">د.ع</span>
                        </div>
                      </div>

                      <div>
                        <label className="mb-1.5 block text-page-label font-bold text-page-secondary">الرصيد الجديد المراد اعتماده</label>
                        <p className="mb-2 text-page-caption leading-5 text-page-muted">موجب: مبلغ مستحق على العميل · سالب: رصيد للعميل</p>
                        <div className="flex flex-col gap-2 sm:flex-row">
                          <input
                            type="number"
                            step="any"
                            disabled={balanceUnavailable || !canSetBalance || loadingBalance || savingBalance}
                            value={balanceInput}
                            onChange={(e) => setBalanceInput(e.target.value)}
                            placeholder="0"
                            className="h-10 min-w-0 flex-1 rounded-xl border border-page-border bg-page-panel px-3 tabular-nums text-sm font-black text-page-text outline-none transition focus:border-page-accent focus:ring-4 focus:ring-page-accent-soft disabled:opacity-60"
                          />
                          <button
                            type="button"
                            disabled={balanceUnavailable || !canSetBalance || loadingBalance || savingBalance}
                            onClick={handleSaveBalance}
                            className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-page-accent px-4 text-xs font-extrabold text-page-on-accent transition hover:bg-page-accent-hover disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {savingBalance ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                            {savingBalance ? 'جارٍ التحديث' : 'اعتماد الرصيد'}
                          </button>
                        </div>
                      </div>
                      {openingUpdatedAt && (
                        <p className="border-t border-page-accent/25 pt-2 text-page-caption font-medium text-page-muted">
                          آخر تعديل للرصيد: <span className="tabular-nums font-bold text-page-secondary">{formatDate(openingUpdatedAt)}</span>
                        </p>
                      )}
                    </section>

                    {/* Related screens */}
                    <div>
                      <h3 className="mb-2.5 text-page-label font-black text-page-secondary">اختصارات العميل</h3>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => openLinkedTab('account-statement', 'كشف حساب الزبون')}
                          className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-page-border bg-page-panel px-2 text-page-label font-extrabold text-page-secondary transition hover:border-page-accent hover:bg-page-accent-soft hover:text-page-accent-text"
                        >
                          <FileSpreadsheet className="h-3.5 w-3.5 text-page-accent-text" />
                          كشف الحساب
                        </button>
                        <button
                          type="button"
                          onClick={() => openLinkedTab('receipt-voucher', 'سند قبض')}
                          className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-page-border bg-page-panel px-2 text-page-label font-extrabold text-page-secondary transition hover:border-page-info/40 hover:bg-page-info-soft hover:text-page-info"
                        >
                          <Receipt className="h-3.5 w-3.5 text-page-info" />
                          سند قبض
                        </button>
                      </div>
                    </div>
                  </div>
                </>
              )}
            </section>
          </aside>
        </div>
      </div>

      {/* Toast notification */}
      {toast && (
        <div
          role="status"
          className={`fixed left-1/2 top-4 z-[70] flex w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-xs font-bold shadow-xl sm:top-6 ${
            toast.type === 'success' ? 'border-page-accent/40 bg-page-panel text-page-accent-text' : 'border-page-danger/40 bg-page-panel text-page-danger'
          }`}
        >
          <div className="flex min-w-0 items-center gap-2.5">
            {toast.type === 'success' ? <CheckCircle2 className="h-4 w-4 shrink-0 text-page-accent-text" /> : <AlertCircle className="h-4 w-4 shrink-0 text-page-danger" />}
            <span className="min-w-0">{toast.text}</span>
          </div>
          <button type="button" onClick={() => setToast(null)} aria-label="إغلاق الإشعار" className="shrink-0 rounded-lg p-1 text-current/60 transition hover:bg-page-hover hover:text-current">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Create customer modal */}
      {createModalOpen && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center overflow-y-auto bg-slate-950/45 p-3 backdrop-blur-[3px] sm:p-5">
          <div className="my-auto w-full max-w-xl overflow-hidden rounded-[26px] border border-page-border bg-page-panel shadow-[0_25px_80px_-25px_rgba(15,23,42,0.45)]">
            <div className="flex items-start justify-between border-b border-page-border px-5 py-4 sm:px-6">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-page-accent-soft text-page-accent-text"><UserPlus className="h-5 w-5" /></span>
                <div>
                  <h2 className="text-sm font-black text-page-text">إضافة عميل جديد</h2>
                  <p className="mt-1 text-page-caption text-page-muted">أدخل معلومات العميل الأساسية لإنشاء حسابه</p>
                </div>
              </div>
              <button type="button" onClick={() => setCreateModalOpen(false)} disabled={creating} aria-label="إغلاق" className="rounded-xl p-2 text-page-muted transition hover:bg-page-hover hover:text-page-secondary disabled:opacity-40">
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleCreateCustomer} className="space-y-4 px-5 py-5 sm:px-6">
              <div>
                <label className="mb-1.5 block text-xs font-extrabold text-page-secondary">اسم العميل <span className="text-page-danger">*</span></label>
                <input
                  type="text"
                  maxLength={150} value={createForm.name}
                  onChange={(e) => setCreateForm((p) => ({ ...p, name: e.target.value }))}
                  placeholder="اكتب اسم العميل الكامل"
                  autoFocus
                  className="h-11 w-full rounded-xl border border-page-border bg-page-subtle px-3.5 text-sm font-bold text-page-text outline-none transition placeholder:font-medium placeholder:text-page-muted focus:border-page-accent focus:bg-page-panel focus:ring-4 focus:ring-page-accent-soft"
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-extrabold text-page-secondary">رقم الهاتف</label>
                  <input
                    type="text"
                    maxLength={50} value={createForm.phone}
                    onChange={(e) => setCreateForm((p) => ({ ...p, phone: e.target.value }))}
                    placeholder="07xxxxxxxxx"
                    className="h-11 w-full rounded-xl border border-page-border bg-page-subtle px-3.5 tabular-nums text-sm font-bold text-page-text outline-none transition placeholder:font-medium placeholder:text-page-muted focus:border-page-accent focus:bg-page-panel focus:ring-4 focus:ring-page-accent-soft"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-extrabold text-page-secondary">العنوان</label>
                  <input
                    type="text"
                    maxLength={255} value={createForm.address}
                    onChange={(e) => setCreateForm((p) => ({ ...p, address: e.target.value }))}
                    placeholder="المنطقة أو الحي"
                    className="h-11 w-full rounded-xl border border-page-border bg-page-subtle px-3.5 text-sm font-medium text-page-text outline-none transition placeholder:text-page-muted focus:border-page-accent focus:bg-page-panel focus:ring-4 focus:ring-page-accent-soft"
                  />
                </div>
              </div>
              <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-page-border bg-page-subtle p-3.5 transition hover:border-page-accent">
                <input
                  type="checkbox"
                  checked={createForm.is_permanent}
                  onChange={(e) => setCreateForm((p) => ({ ...p, is_permanent: e.target.checked }))}
                  className="mt-0.5 h-4 w-4 rounded border-page-border text-page-accent-text focus:ring-page-accent"
                />
                <span>
                  <span className="block text-xs font-extrabold text-page-text">حساب عميل دائم</span>
                  <span className="mt-1 block text-page-caption leading-5 text-page-muted">يسمح بتسجيل الأرصدة والبيع الآجل ومتابعة كشف الحساب</span>
                </span>
              </label>
              {createError && (
                <div className="flex items-center gap-2 rounded-xl border border-page-danger/40 bg-page-danger-soft px-3.5 py-3 text-xs font-bold text-page-danger">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{createError}</span>
                </div>
              )}
              <div className="flex flex-col-reverse gap-2 border-t border-page-border pt-4 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  disabled={creating}
                  onClick={() => setCreateModalOpen(false)}
                  className="h-10 rounded-xl border border-page-border bg-page-panel px-5 text-xs font-bold text-page-secondary transition hover:bg-page-hover disabled:opacity-50"
                >إلغاء</button>
                <button
                  type="submit"
                  disabled={creating}
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-page-accent px-6 text-xs font-extrabold text-page-on-accent transition hover:bg-page-accent-hover disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {creating && <Loader2 className="h-4 w-4 animate-spin" />}
                  {creating ? 'جارٍ حفظ العميل...' : 'إنشاء العميل'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete confirmation modal */}
      {deletingTarget && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-[3px]">
          <div className="w-full max-w-md overflow-hidden rounded-[24px] border border-page-border bg-page-panel shadow-[0_25px_80px_-25px_rgba(15,23,42,0.45)]">
            <div className="p-5 sm:p-6">
              <div className="flex items-center gap-3">
                <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-page-danger-soft text-page-danger"><Trash2 className="h-5 w-5" /></span>
                <div>
                  <h3 className="text-sm font-black text-page-text">تأكيد حذف العميل</h3>
                  <p className="mt-1 text-page-caption text-page-muted">يرجى التأكد قبل متابعة العملية</p>
                </div>
              </div>
              <p className="mt-4 rounded-xl bg-page-subtle px-3.5 py-3 text-xs leading-6 text-page-secondary">
                هل أنت متأكد من حذف العميل <strong className="text-page-text">{deletingTarget.name}</strong>؟
              </p>
              <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => setDeletingTarget(null)}
                  className="h-10 rounded-xl border border-page-border bg-page-panel px-5 text-xs font-bold text-page-secondary transition hover:bg-page-hover disabled:opacity-50"
                >تراجع</button>
                <button
                  type="button"
                  disabled={deleting}
                  onClick={handleConfirmDelete}
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-page-danger-action px-5 text-xs font-extrabold text-page-on-danger transition hover:bg-page-danger-action/85 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {deleting && <Loader2 className="h-4 w-4 animate-spin" />}
                  {deleting ? 'جارٍ الحذف...' : 'تأكيد حذف العميل'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </ThemedPage>
  );
}
