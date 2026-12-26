import { usePageData } from '../constants/pageRefresh';
import React, { useEffect, useMemo, useState } from 'react';
import {
  Building2,
  Plus,
  Search,
  RefreshCw,
  Loader2,
  CheckCircle2,
  XCircle,
  Phone,
  MapPin,
  Edit3,
  Trash2,
  X,
  AlertCircle,
  Truck,
} from 'lucide-react';

import { hasPermission } from '../../utils/permissionHelper';


import {
  getSuppliers,
  createSupplier,
  updateSupplier,
  deleteSupplier,
} from '../../api/suppliers/suppliersapi';
import { useTheme } from '../constants/ThemeContext';
import { appearanceClasses } from '../constants/theme';

const initialFormData = {
  name: '',
  phone: '',
  address: '',
  is_active: true,
};

const isSupplierActive = (value) =>
  value === true || value === 1 || value === '1' || value === 'true';

const getInitials = (name = '') => {
  const words = String(name).trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '؟';

  const chars = words.length === 1
    ? Array.from(words[0]).slice(0, 2)
    : [Array.from(words[0])[0], Array.from(words[1])[0]];

  return chars.join('');
};

export default function SuppliersPage({ onItemLookupDone }) {
  const { theme, currentThemeKey } = useTheme();
  const [suppliers, setSuppliers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [error, setError] = useState('');
  const [toast, setToast] = useState(null);

  const [isModalOpen, setIsModalOpen] = useState(Boolean(onItemLookupDone));
  const [editingSupplier, setEditingSupplier] = useState(null);
  const [formData, setFormData] = useState(initialFormData);

  const showToast = (message, type = 'success') => {
    setToast({ message, type });
  };

  useEffect(() => {
    if (!toast) return undefined;

    const timer = window.setTimeout(() => setToast(null), 3600);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const fetchSuppliersData = usePageData(async (current, background) => {
    try {
      if (!background) setLoading(true);
      setError('');

      const response = await getSuppliers();
      if (!current()) return;

      if (response?.success === false) {
        throw new Error(response.message || 'تعذر تحميل قائمة الموردين.');
      }

      const list = Array.isArray(response)
        ? response
        : Array.isArray(response?.suppliers)
          ? response.suppliers
          : [];

      setSuppliers(list);
    } catch (err) {
      if (!current()) return;
      if (background) throw err;
      const message = err.message || 'فشل تحميل قائمة الموردين.';
      setError(message);
      showToast(message, 'error');
    } finally {
      if (current()) setLoading(false);
    }
  }, []);

  const activeSuppliersCount = suppliers.filter((supplier) =>
    isSupplierActive(supplier.is_active)
  ).length;
  const inactiveSuppliersCount = suppliers.length - activeSuppliersCount;

  const filteredSuppliers = useMemo(() => {
    const keyword = searchTerm.trim().toLocaleLowerCase();
    if (!keyword) return suppliers;

    return suppliers.filter((supplier) =>
      [supplier.name, supplier.phone, supplier.address].some((value) =>
        String(value || '').toLocaleLowerCase().includes(keyword)
      )
    );
  }, [suppliers, searchTerm]);

  const handleOpenAddModal = () => {
    setEditingSupplier(null);
    setFormData({ ...initialFormData });
    setIsModalOpen(true);
  };

  const handleOpenEditModal = (supplier) => {
    setEditingSupplier(supplier.id);
    setFormData({
      name: supplier.name || '',
      phone: supplier.phone || '',
      address: supplier.address || '',
      is_active: isSupplierActive(supplier.is_active),
    });
    setIsModalOpen(true);
  };

  const handleCloseModal = () => {
    if (saving) return;
    if (onItemLookupDone) return onItemLookupDone();
    setIsModalOpen(false);
    setEditingSupplier(null);
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (saving) return;

    const cleanName = formData.name.trim();
    if (!cleanName) {
      showToast('يرجى إدخال اسم المورد أو الشركة.', 'error');
      return;
    }

    const payload = {
      name: cleanName,
      phone: formData.phone.trim() !== '' ? formData.phone.trim() : null,
      address: formData.address.trim() !== '' ? formData.address.trim() : null,
      is_active: formData.is_active,
    };

    try {
      setSaving(true);

      if (editingSupplier !== null) {
        await updateSupplier(editingSupplier, payload);
        showToast('تم تحديث بيانات المورد بنجاح.');
      } else {
        const result = await createSupplier(payload);
        if (!result?.id || result.success === false) {
          throw new Error(result?.message || 'تعذر تأكيد الإضافة.');
        }
        if (onItemLookupDone) {
          onItemLookupDone({ ...payload, id: result.id });
          return;
        }
        showToast('تمت إضافة المورد الجديد بنجاح.');
      }

      setIsModalOpen(false);
      setEditingSupplier(null);
      await fetchSuppliersData();
    } catch (err) {
      showToast(err.message || 'حدث خطأ أثناء حفظ بيانات المورد.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id) => {
    const confirmed = window.confirm('هل أنت متأكد من رغبتك في حذف هذا المورد؟');
    if (!confirmed) return;

    try {
      setDeletingId(id);
      await deleteSupplier(id);
      showToast('تم حذف المورد بنجاح.');
      await fetchSuppliersData();
    } catch (err) {
      showToast(err.message || 'فشل حذف المورد. حاول مرة أخرى.', 'error');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div
      className={`themed-page relative w-full ${theme.bgMain} p-3 ${theme.textPrimary} sm:p-4`}
      style={{ colorScheme: currentThemeKey }}
      dir="rtl"
    >
      {/* إشعارات النظام */}
      {toast && (
        <div
          role="status"
          className={`fixed left-1/2 top-4 z-[100] mx-4 flex w-[calc(100%-2rem)] max-w-md -translate-x-1/2 items-center gap-3 rounded-2xl border ${theme.borderCard} ${theme.bgCard} px-5 py-3.5 shadow-2xl backdrop-blur-md`}
        >
          <div
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
              toast.type === 'success' ? theme.success : theme.danger
            }`}
          >
            {toast.type === 'success' ? (
              <CheckCircle2 className="h-5 w-5" />
            ) : (
              <AlertCircle className="h-5 w-5" />
            )}
          </div>

          <div className="min-w-0 flex-1">
            <p className={`text-xs font-bold ${theme.textPrimary}`}>
              {toast.type === 'success' ? 'عملية ناجحة' : 'تنبيه النظام'}
            </p>
            <p className={`mt-0.5 truncate text-xs ${theme.textSecondary}`}>{toast.message}</p>
          </div>

          <button
            type="button"
            onClick={() => setToast(null)}
            title="إغلاق الإشعار"
            className={`rounded-lg p-1 ${theme.iconBtn} ${theme.bgHover} transition`}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      <div className="w-full space-y-3">
        {/* رأس الصفحة */}
        <section className={`flex flex-col gap-5 rounded-[22px] border ${theme.borderCard} ${theme.bgCard} p-4 shadow-[0_8px_28px_rgba(31,55,83,0.05)] sm:flex-row sm:items-center sm:justify-between sm:p-5`}>
          <div className="flex items-center gap-4">
            <div className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl ${appearanceClasses.accent}`}>
              <Truck className="h-7 w-7" strokeWidth={1.8} />
            </div>

            <div>
              <div className="mb-1 flex flex-wrap items-center gap-2">
                <h1 className={`text-xl font-extrabold tracking-tight ${theme.textHeading} sm:text-2xl`}>
                  إدارة الموردين
                </h1>
                <span className={`rounded-full border border-[var(--theme-color-soft)] ${appearanceClasses.accent} px-2.5 py-1 text-[length:calc(var(--app-font-size)*10/14)] font-bold`}>
                  دليل الموردين
                </span>
              </div>
              <p className={`text-xs leading-6 ${theme.textSecondary} sm:text-sm`}>
                تنظيم بيانات الشركات والجهات الموردة ومتابعة حالة التعامل معها.
              </p>
            </div>
          </div>

{hasPermission('MANAGE_SUPPLIERS') && (
          <button
            type="button"
            onClick={handleOpenAddModal}
            className={`inline-flex items-center justify-center gap-2 rounded-xl ${appearanceClasses.button} px-5 py-3 text-sm font-bold shadow-md transition hover:-translate-y-0.5 hover:shadow-lg focus:outline-none ${appearanceClasses.focus}`}
          >

            إضافة مورد جديد
                        <Plus className="h-4 w-4" />
          </button>
)}
        </section>

        {/* ملخص سريع */}
        <section className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className={`flex items-center gap-3 rounded-2xl border ${theme.borderCard} ${theme.bgCard} px-4 py-4 shadow-sm`}>
            <div className={`flex h-11 w-11 items-center justify-center rounded-xl ${theme.info}`}>
              <Building2 className="h-5 w-5" />
            </div>
            <div>
              <p className={`text-xs font-medium ${theme.textSecondary}`}>إجمالي الموردين</p>
              <p className={`mt-1 text-xl font-extrabold tabular-nums ${theme.textHeading}`}>
                {suppliers.length}
              </p>
            </div>
          </div>

          <div className={`flex items-center gap-3 rounded-2xl border ${theme.borderCard} ${theme.bgCard} px-4 py-4 shadow-sm`}>
            <div className={`flex h-11 w-11 items-center justify-center rounded-xl ${theme.success}`}>
              <CheckCircle2 className="h-5 w-5" />
            </div>
            <div>
              <p className={`text-xs font-medium ${theme.textSecondary}`}>موردون نشطون</p>
              <p className={`mt-1 text-xl font-extrabold tabular-nums ${theme.textHeading}`}>
                {activeSuppliersCount}
              </p>
            </div>
          </div>

          <div className={`flex items-center gap-3 rounded-2xl border ${theme.borderCard} ${theme.bgCard} px-4 py-4 shadow-sm`}>
            <div className={`flex h-11 w-11 items-center justify-center rounded-xl ${theme.danger}`}>
              <XCircle className="h-5 w-5" />
            </div>
            <div>
              <p className={`text-xs font-medium ${theme.textSecondary}`}>موردون متوقفون</p>
              <p className={`mt-1 text-xl font-extrabold tabular-nums ${theme.textHeading}`}>
                {inactiveSuppliersCount}
              </p>
            </div>
          </div>
        </section>

        {/* دليل الموردين */}
        <section className={`overflow-hidden rounded-[22px] border ${theme.borderCard} ${theme.bgCard} shadow-[0_10px_35px_rgba(31,55,83,0.06)]`}>
          <div className={`flex flex-col gap-4 border-b ${theme.border} px-5 py-5 lg:flex-row lg:items-center lg:justify-between lg:px-6`}>
            <div>
              <div className="flex items-center gap-2">
                <h2 className={`text-base font-extrabold ${theme.textHeading}`}>دليل الموردين</h2>
                <span className={`rounded-lg ${theme.bgBadge} px-2 py-1 text-[length:calc(var(--app-font-size)*11/14)] font-bold tabular-nums ${theme.textCard}`}>
                  {filteredSuppliers.length} / {suppliers.length}
                </span>
              </div>
              <p className={`mt-1 text-xs ${theme.textSecondary}`}>
                بيانات الاتصال والعناوين وحالة الموردين المسجلين
              </p>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <div className="relative min-w-0 sm:w-[330px]">
                <Search className={`pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 ${theme.textSecondary}`} />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(event) => setSearchTerm(event.target.value)}
                  placeholder="ابحث باسم المورد أو الهاتف أو العنوان..."
                  className={`h-11 w-full rounded-xl border ${theme.borderCard} ${theme.bgField} py-2 pl-10 pr-10 text-sm ${theme.textPrimary} outline-none transition ${theme.placeholder} ${appearanceClasses.focus}`}
                />

                {searchTerm && (
                  <button
                    type="button"
                    onClick={() => setSearchTerm('')}
                    title="مسح البحث"
                    className={`absolute left-3 top-1/2 -translate-y-1/2 rounded-md p-1 ${theme.textSecondary} transition ${theme.bgHover}`}
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={fetchSuppliersData}
                disabled={loading}
                title="تحديث القائمة"
                className={`inline-flex h-11 items-center justify-center gap-2 rounded-xl border ${theme.borderCard} ${theme.bgCard} px-3.5 text-xs font-bold ${theme.textCard} transition ${appearanceClasses.accentHover} disabled:cursor-not-allowed disabled:opacity-50`}
              >
                <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
                <span className="sm:hidden">تحديث</span>
              </button>
            </div>
          </div>

          {error && !loading && (
            <div className={`mx-5 mt-5 flex items-center gap-2 rounded-xl border ${theme.danger} px-4 py-3 text-xs font-medium lg:mx-6`}>
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
              <button
                type="button"
                onClick={fetchSuppliersData}
                className="mr-auto font-bold underline underline-offset-2"
              >
                إعادة المحاولة
              </button>
            </div>
          )}

          {loading ? (
            <div className={`flex min-h-[300px] flex-col items-center justify-center gap-3 ${theme.textSecondary}`}>
              <div className={`flex h-12 w-12 items-center justify-center rounded-2xl ${appearanceClasses.accent}`}>
                <Loader2 className="h-6 w-6 animate-spin" />
              </div>
              <p className="text-sm font-semibold">جارٍ تحميل بيانات الموردين...</p>
            </div>
          ) : filteredSuppliers.length === 0 ? (
            <div className="flex min-h-[300px] flex-col items-center justify-center px-5 py-12 text-center">
              <div className={`mb-4 flex h-16 w-16 items-center justify-center rounded-2xl ${theme.bgBadge} ${theme.textSecondary}`}>
                {searchTerm ? <Search className="h-7 w-7" /> : <Building2 className="h-8 w-8" />}
              </div>

              <h3 className={`text-base font-extrabold ${theme.textPrimary}`}>
                {searchTerm ? 'لا توجد نتائج مطابقة' : 'لا يوجد موردون حتى الآن'}
              </h3>
              <p className={`mt-2 max-w-sm text-xs leading-6 ${theme.textSecondary}`}>
                {searchTerm
                  ? 'جرّب البحث باسم آخر أو باستخدام رقم الهاتف أو العنوان.'
                  : 'ابدأ بإضافة بيانات الشركات والجهات التي تتعامل معها.'}
              </p>

              {!searchTerm && (
                <button
                  type="button"
                  onClick={handleOpenAddModal}
                  className={`mt-4 inline-flex items-center gap-2 rounded-xl ${appearanceClasses.button} px-4 py-2.5 text-xs font-bold transition`}
                >
                  <Plus className="h-4 w-4" />
                  إضافة أول مورد
                </button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[900px] border-collapse text-right">
                <thead>
                  <tr className={`${theme.bgField} text-[length:calc(var(--app-font-size)*11/14)] font-bold ${theme.textSecondary}`}>
                    <th className="w-16 px-5 py-4 text-center">#</th>
                    <th className="px-5 py-4">المورد / الشركة</th>
                    <th className="px-5 py-4">رقم الهاتف</th>
                    <th className="px-5 py-4">العنوان</th>
                    <th className="px-5 py-4">حالة المورد</th>
                    <th className="px-5 py-4 text-center">إدارة</th>
                  </tr>
                </thead>

                <tbody className={`divide-y ${theme.divide}`}>
                  {filteredSuppliers.map((supplier, index) => {
                    const active = isSupplierActive(supplier.is_active);
                    const deleting = deletingId === supplier.id;

                    return (
                      <tr
                        key={supplier.id}
                        className={`group transition-colors duration-150 ${theme.bgHover}`}
                      >
                        <td className="px-5 py-4 text-center">
                          <span className={`inline-flex h-8 min-w-8 items-center justify-center rounded-lg ${theme.bgBadge} px-2 text-xs font-bold tabular-nums ${theme.textSecondary}`}>
                            {String(index + 1).padStart(2)}
                          </span>
                        </td>

                        <td className="px-5 py-4">
                          <div className="flex min-w-[210px] items-center gap-3">
                            <div
                              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] text-sm font-extrabold ring-1 ring-inset ${appearanceClasses.accent} ${theme.avatarRing}`}
                            >
                              {getInitials(supplier.name)}
                            </div>
                            <div className="min-w-0">
                              <p className={`truncate text-sm font-extrabold ${theme.textPrimary}`}>
                                {supplier.name || 'مورد بدون اسم'}
                              </p>
                              <p className={`mt-1 text-[length:calc(var(--app-font-size)*10/14)] ${theme.textSecondary}`}>
                                رقم المورد{' '}
                                <span className="font-semibold tabular-nums">#{supplier.id}</span>
                              </p>
                            </div>
                          </div>
                        </td>

                        <td className="px-5 py-4">
                          {supplier.phone ? (
                            <div className={`flex items-center gap-2 text-sm font-semibold ${theme.textCard}`}>
                              <span className={`flex h-7 w-7 items-center justify-center rounded-lg ${theme.bgBadge} ${theme.textSecondary}`}>
                                <Phone className="h-3.5 w-3.5" />
                              </span>
                              <span dir="ltr" className={`tabular-nums text-[length:calc(var(--app-font-size)*13/14)] ${theme.textCard}`}>
                                {supplier.phone}
                              </span>
                            </div>
                          ) : (
                            <span className={`text-xs ${theme.textSecondary}`}>غير مسجل</span>
                          )}
                        </td>

                        <td className="px-5 py-4">
                          {supplier.address ? (
                            <div className={`flex max-w-[260px] items-center gap-2 text-xs ${theme.textCard}`}>
                              <MapPin className={`h-4 w-4 shrink-0 ${theme.textSecondary}`} />
                              <span className="truncate" title={supplier.address}>
                                {supplier.address}
                              </span>
                            </div>
                          ) : (
                            <span className={`text-xs ${theme.textSecondary}`}>غير مسجل</span>
                          )}
                        </td>

                        <td className="px-5 py-4">
                          <span
                            className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-[length:calc(var(--app-font-size)*11/14)] font-bold ${
                              active ? theme.success : `${theme.borderCard} ${theme.bgBadge} ${theme.textSecondary}`
                            }`}
                          >
                            <span className="h-1.5 w-1.5 rounded-full bg-current" />
                            {active ? 'نشط' : 'متوقف'}
                          </span>
                        </td>

                        <td className="px-5 py-4">
                          <div className="flex items-center justify-center gap-2">

                            {hasPermission('MANAGE_SUPPLIERS') && (
                              <button
                                type="button"
                                onClick={() => handleOpenEditModal(supplier)}
                                title="تعديل بيانات المورد"
                                className={`flex h-9 w-9 items-center justify-center rounded-xl border ${theme.borderCard} ${theme.bgCard} ${theme.textSecondary} transition ${appearanceClasses.accentHover}`}
                            >
                              <Edit3 className="h-4 w-4" />
                            </button>
                            )}

                            {hasPermission('MANAGE_SUPPLIERS') && (

                            <button
                              type="button"
                              onClick={() => handleDelete(supplier.id)}
                              disabled={deleting}
                              title="حذف المورد"
                              className={`flex h-9 w-9 items-center justify-center rounded-xl border ${theme.borderCard} ${theme.bgCard} ${theme.textSecondary} transition ${theme.dangerHover} disabled:cursor-not-allowed disabled:opacity-50`}
                            >
                              {deleting ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                <Trash2 className="h-4 w-4" />
                              )}
                            </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      {/* نافذة إضافة / تعديل المورد */}
      {isModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/45 p-4 backdrop-blur-[3px]"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) handleCloseModal();
          }}
        >
          <div className={`my-auto w-full max-w-lg overflow-hidden rounded-[24px] border ${theme.borderCard} ${theme.bgCard} shadow-[0_24px_80px_rgba(15,23,42,0.25)]`}>
            <div className={`flex items-start justify-between border-b ${theme.border} px-6 py-5`}>
              <div className="flex items-center gap-3">
                <div className={`flex h-11 w-11 items-center justify-center rounded-xl ${appearanceClasses.accent}`}>
                  {editingSupplier !== null ? (
                    <Edit3 className="h-5 w-5" />
                  ) : (
                    <Building2 className="h-5 w-5" />
                  )}
                </div>
                <div>
                  <h2 className={`text-base font-extrabold ${theme.textHeading}`}>
                    {editingSupplier !== null ? 'تعديل بيانات المورد' : 'إضافة مورد جديد'}
                  </h2>
                  <p className={`mt-1 text-[length:calc(var(--app-font-size)*11/14)] ${theme.textSecondary}`}>
                    {editingSupplier !== null
                      ? 'حدّث بيانات الاتصال والعنوان وحالة المورد.'
                      : 'أدخل بيانات الشركة أو الجهة الموردة.'}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={handleCloseModal}
                disabled={saving}
                title="إغلاق"
                className={`rounded-lg p-2 ${theme.textSecondary} transition ${theme.bgHover} disabled:opacity-50`}
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-5 px-6 py-5">
              <div>
                <label className={`mb-2 block text-xs font-bold ${theme.textCard}`}>
                  اسم المورد / الشركة <span className={theme.textDanger}>*</span>
                </label>
                <div className="relative">
                  <Building2 className={`pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 ${theme.textSecondary}`} />
                  <input
                    type="text"
                    required
                    autoFocus
                    maxLength={150} value={formData.name}
                    onChange={(event) =>
                      setFormData({ ...formData, name: event.target.value })
                    }
                    placeholder="مثال: شركة التجهيزات الحديثة"
                    className={`h-11 w-full rounded-xl border ${theme.borderCard} ${theme.bgField} py-2 pl-3.5 pr-10 text-sm ${theme.textPrimary} outline-none transition ${theme.placeholder} ${appearanceClasses.focus}`}
                  />
                </div>
              </div>

              <div>
                <label className={`mb-2 block text-xs font-bold ${theme.textCard}`}>
                  رقم الهاتف
                </label>
                <div className="relative">
                  <Phone className={`pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 ${theme.textSecondary}`} />
                  <input
                    type="tel"
                    dir="ltr"
                    maxLength={50} value={formData.phone}
                    onChange={(event) =>
                      setFormData({ ...formData, phone: event.target.value })
                    }
                    placeholder="07xx xxx xxxx"
                    className={`h-11 w-full rounded-xl border ${theme.borderCard} ${theme.bgField} py-2 pl-3.5 pr-10 text-left tabular-nums text-sm ${theme.textPrimary} outline-none transition ${theme.placeholder} ${appearanceClasses.focus}`}
                  />
                </div>
              </div>

              <div>
                <label className={`mb-2 block text-xs font-bold ${theme.textCard}`}>
                  العنوان
                </label>
                <div className="relative">
                  <MapPin className={`pointer-events-none absolute right-3.5 top-3.5 h-4 w-4 ${theme.textSecondary}`} />
                  <textarea
                    rows={2}
                    maxLength={255} value={formData.address}
                    onChange={(event) =>
                      setFormData({ ...formData, address: event.target.value })
                    }
                    placeholder="المدينة، المنطقة، أو تفاصيل عنوان المورد..."
                    className={`w-full resize-y rounded-xl border ${theme.borderCard} ${theme.bgField} py-3 pl-3.5 pr-10 text-sm ${theme.textPrimary} outline-none transition ${theme.placeholder} ${appearanceClasses.focus}`}
                  />
                </div>
              </div>

              <label className={`flex cursor-pointer items-center justify-between rounded-xl border ${theme.borderCard} ${theme.bgField} px-4 py-3 transition ${appearanceClasses.accentHover}`}>
                <div className="flex items-center gap-3">
                  <div className={`flex h-9 w-9 items-center justify-center rounded-lg ${theme.success}`}>
                    <CheckCircle2 className="h-4 w-4" />
                  </div>
                  <div>
                    <span className={`block text-xs font-bold ${theme.textCard}`}>تفعيل المورد</span>
                    <span className={`mt-1 block text-[length:calc(var(--app-font-size)*10/14)] ${theme.textSecondary}`}>
                      المورد النشط يظهر ضمن الموردين المتاحين للتعامل.
                    </span>
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={formData.is_active}
                  onChange={(event) =>
                    setFormData({ ...formData, is_active: event.target.checked })
                  }
                  className={`h-4 w-4 cursor-pointer ${appearanceClasses.checkbox}`}
                />
              </label>

              <div className={`flex flex-col-reverse gap-2 border-t ${theme.border} pt-4 sm:flex-row sm:justify-end`}>
                <button
                  type="button"
                  onClick={handleCloseModal}
                  disabled={saving}
                  className={`rounded-xl border ${theme.borderCard} ${theme.bgCard} px-5 py-2.5 text-xs font-bold ${theme.textCard} transition ${theme.bgHover} disabled:opacity-50`}
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className={`inline-flex items-center justify-center gap-2 rounded-xl ${appearanceClasses.button} px-6 py-2.5 text-xs font-bold shadow-md transition disabled:cursor-not-allowed disabled:opacity-60`}
                >
                  {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                  {saving ? 'جارٍ الحفظ...' : 'حفظ البيانات'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
