import { usePageData } from '../constants/pageRefresh';
import React, { useEffect, useMemo, useState } from 'react';
import ThemedPage from '../constants/ThemedPage';
import {
  Warehouse,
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
  ShieldCheck,
  User,
  Hash,
  
} from 'lucide-react';
import {
  getWarehouses,
  createWarehouse,
  updateWarehouse,
  deleteWarehouse,
} from '../../api/warehouses/warehousesapi'; // عدل المسار حسب هيكلة مشروعك


import { hasPermission } from '../../utils/permissionHelper';


const initialFormData = {
  name: '',
  code: '',
  address: '',
  phone: '',
  manager_name: '',
  is_main: false,
  is_active: true,
};

const isWarehouseActive = (value) =>
  value === true || value === 1 || value === '1' || value === 'true';

const getInitials = (name = '') => {
  const words = String(name).trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '؟';

  const chars = words.length === 1
    ? Array.from(words[0]).slice(0, 2)
    : [Array.from(words[0])[0], Array.from(words[1])[0]];

  return chars.join('');
};

const getAvatarTone = (seed = '') => {
  const tones = [
    'bg-page-sky-soft text-page-sky ring-page-sky/30',
    'bg-page-info-soft text-page-info ring-page-info/30',
    'bg-page-warning-soft text-page-warning ring-page-warning/30',
    'bg-page-success-soft text-page-success ring-page-success/30',
    'bg-page-danger-soft text-page-danger ring-page-danger/30',
    'bg-page-info-soft text-page-info ring-page-info/30',
  ];

  const value = Array.from(String(seed)).reduce(
    (total, char) => total + char.charCodeAt(0),
    0
  );

  return tones[value % tones.length];
};

export default function WarehousesPage({ onItemLookupDone }) {
  const [warehouses, setWarehouses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [error, setError] = useState('');
  const [toast, setToast] = useState(null);

  const [isModalOpen, setIsModalOpen] = useState(Boolean(onItemLookupDone));
  const [editingWarehouse, setEditingWarehouse] = useState(null);
  const [formData, setFormData] = useState(initialFormData);

  const showToast = (message, type = 'success') => {
    setToast({ message, type });
  };

  useEffect(() => {
    if (!toast) return undefined;
    const timer = window.setTimeout(() => setToast(null), 3600);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const fetchWarehousesData = usePageData(async (current, background) => {
    try {
      if (!background) setLoading(true);
      setError('');

      const response = await getWarehouses();
      if (!current()) return;

      if (response?.success === false) {
        throw new Error(response.message || 'تعذر تحميل قائمة المخازن.');
      }

      const list = Array.isArray(response)
        ? response
        : Array.isArray(response?.warehouses)
          ? response.warehouses
          : [];

      setWarehouses(list);
    } catch (err) {
      if (!current()) return;
      if (background) throw err;
      const message = err.message || 'فشل تحميل قائمة المخازن.';
      setError(message);
      showToast(message, 'error');
    } finally {
      if (current()) setLoading(false);
    }
  }, []);

  const activeWarehousesCount = warehouses.filter((w) =>
    isWarehouseActive(w.is_active)
  ).length;
  const mainWarehouse = warehouses.find((w) => w.is_main);

  const filteredWarehouses = useMemo(() => {
    const keyword = searchTerm.trim().toLocaleLowerCase();
    if (!keyword) return warehouses;

    return warehouses.filter((w) =>
      [w.name, w.code, w.address, w.phone, w.manager_name].some((val) =>
        String(val || '').toLocaleLowerCase().includes(keyword)
      )
    );
  }, [warehouses, searchTerm]);

  const handleOpenAddModal = () => {
    setEditingWarehouse(null);
    setFormData({ ...initialFormData });
    setIsModalOpen(true);
  };

  const handleOpenEditModal = (w) => {
    setEditingWarehouse(w.id);
    setFormData({
      name: w.name || '',
      code: w.code || '',
      address: w.address || '',
      phone: w.phone || '',
      manager_name: w.manager_name || '',
      is_main: Boolean(w.is_main),
      is_active: isWarehouseActive(w.is_active),
    });
    setIsModalOpen(true);
  };

  const handleCloseModal = () => {
    if (saving) return;
    if (onItemLookupDone) return onItemLookupDone();
    setIsModalOpen(false);
    setEditingWarehouse(null);
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (saving) return;

    const cleanName = formData.name.trim();
    if (!cleanName) {
      showToast('يرجى إدخال اسم المخزن.', 'error');
      return;
    }

    const payload = {
      name: cleanName,
      code: formData.code.trim() !== '' ? formData.code.trim() : null,
      address: formData.address.trim() !== '' ? formData.address.trim() : null,
      phone: formData.phone.trim() !== '' ? formData.phone.trim() : null,
      manager_name: formData.manager_name.trim() !== '' ? formData.manager_name.trim() : null,
      is_main: formData.is_main,
      is_active: formData.is_active,
    };

    try {
      setSaving(true);

      if (editingWarehouse !== null) {
        await updateWarehouse(editingWarehouse, payload);
        showToast('تم تحديث بيانات المخزن بنجاح.');
      } else {
        const result = await createWarehouse(payload);
        if (onItemLookupDone) return onItemLookupDone({ ...payload, id: result.id });
        showToast('تمت إضافة المخزن الجديد بنجاح.');
      }

      setIsModalOpen(false);
      setEditingWarehouse(null);
      await fetchWarehousesData();
    } catch (err) {
      showToast(err.message || 'حدث خطأ أثناء حفظ بيانات المخزن.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id) => {
    const confirmed = window.confirm('هل أنت متأكد من رغبتك في حذف هذا المخزن؟');
    if (!confirmed) return;

    try {
      setDeletingId(id);
      await deleteWarehouse(id);
      showToast('تم حذف المخزن بنجاح.');
      await fetchWarehousesData();
    } catch (err) {
      showToast(err.message || 'فشل حذف المخزن. حاول مرة أخرى.', 'error');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <ThemedPage className="relative w-full p-3 sm:p-4">
      {/* إشعارات النظام */}
      {toast && (
        <div
          role="status"
          className="fixed left-1/2 top-4 z-[100] mx-4 flex w-[calc(100%-2rem)] max-w-md -translate-x-1/2 items-center gap-3 rounded-2xl border border-page-border bg-page-panel px-5 py-3.5 text-page-text shadow-2xl backdrop-blur-md"
        >
          <div
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
              toast.type === 'success'
                ? 'bg-page-success/20 text-page-success'
                : 'bg-page-danger/20 text-page-danger'
            }`}
          >
            {toast.type === 'success' ? (
              <CheckCircle2 className="h-5 w-5" />
            ) : (
              <AlertCircle className="h-5 w-5" />
            )}
          </div>

          <div className="min-w-0 flex-1">
            <p className="text-xs font-bold text-page-text">
              {toast.type === 'success' ? 'عملية ناجحة' : 'تنبيه النظام'}
            </p>
            <p className="mt-0.5 truncate text-xs text-page-secondary">{toast.message}</p>
          </div>

          <button
            type="button"
            onClick={() => setToast(null)}
            title="إغلاق الإشعار"
            className="rounded-lg p-1 text-page-muted transition hover:bg-page-hover hover:text-page-text"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      <div className="w-full space-y-3">
        {/* رأس الصفحة */}
        <section className="flex flex-col gap-5 rounded-[22px] border border-page-border/80 bg-page-panel p-4 shadow-[0_8px_28px_rgba(31,55,83,0.05)] sm:flex-row sm:items-center sm:justify-between sm:p-5">
          <div className="flex items-center gap-4">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-page-accent-soft text-page-accent-text">
              <Warehouse className="h-7 w-7" strokeWidth={1.8} />
            </div>

            <div>
              <div className="mb-1 flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-extrabold tracking-tight text-page-text sm:text-2xl">
                  إدارة المخازن والفروع
                </h1>
                <span className="rounded-full border border-page-info/25 bg-page-info-soft px-2.5 py-1 text-page-caption font-bold text-page-info">
                  إدارة المستودعات
                </span>
              </div>
              <p className="text-xs leading-6 text-page-muted sm:text-sm">
                تنظيم المستودعات وتحديد المخزن الرئيسي وأرصدة ومسؤولي الفروع.
              </p>
            </div>
          </div>

          {hasPermission('MANAGE_WAREHOUSES') && (
            <button
              type="button"
              onClick={handleOpenAddModal}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-page-accent px-5 py-3 text-sm font-bold text-page-on-accent shadow-md transition hover:-translate-y-0.5 hover:bg-page-accent-hover hover:shadow-lg focus:outline-none focus:ring-4 focus:ring-page-accent-soft"
            >

            إضافة مخزن جديد
                        <Plus className="h-4 w-4" />
          </button>
          )}
        </section>

        {/* ملخص سريع */}
        <section className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="flex items-center gap-3 rounded-2xl border border-page-border/80 bg-page-panel px-4 py-4 shadow-sm">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-page-sky-soft text-page-sky">
              <Warehouse className="h-5 w-5" />
            </div>
            <div>
              <p className="text-xs font-medium text-page-muted">إجمالي المخازن</p>
              <p className="mt-1 text-xl font-extrabold tabular-nums text-page-text">
                {warehouses.length}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 rounded-2xl border border-page-border/80 bg-page-panel px-4 py-4 shadow-sm">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-page-success-soft text-page-success">
              <CheckCircle2 className="h-5 w-5" />
            </div>
            <div>
              <p className="text-xs font-medium text-page-muted">المخازن النشطة</p>
              <p className="mt-1 text-xl font-extrabold tabular-nums text-page-text">
                {activeWarehousesCount}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 rounded-2xl border border-page-border/80 bg-page-panel px-4 py-4 shadow-sm">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-page-info-soft text-page-info">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <p className="text-xs font-medium text-page-muted">المخزن الرئيسي</p>
              <p className="mt-1 text-sm font-extrabold text-page-text truncate max-w-[180px]">
                {mainWarehouse ? mainWarehouse.name : 'غير محدد'}
              </p>
            </div>
          </div>
        </section>

        {/* جدول المخازن */}
        <section className="overflow-hidden rounded-[22px] border border-page-border/90 bg-page-panel shadow-[0_10px_35px_rgba(31,55,83,0.06)]">
          <div className="flex flex-col gap-4 border-b border-page-border px-5 py-5 lg:flex-row lg:items-center lg:justify-between lg:px-6">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-extrabold text-page-text">قائمة المخازن</h2>
                <span className="rounded-lg bg-page-subtle px-2 py-1 text-page-label font-bold tabular-nums text-page-secondary">
                  {filteredWarehouses.length} / {warehouses.length}
                </span>
              </div>
              <p className="mt-1 text-xs text-page-muted">
                بيانات المستودعات، الرموز، المسؤولين، وأحوال التشغيل
              </p>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <div className="relative min-w-0 sm:w-[330px]">
                <Search className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-page-muted" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(event) => setSearchTerm(event.target.value)}
                  placeholder="ابحث باسم المخزن، الكود، أو المسؤول..."
                  className="h-11 w-full rounded-xl border border-page-border bg-page-subtle/80 py-2 pl-10 pr-10 text-sm text-page-text outline-none transition placeholder:text-page-muted hover:border-page-muted/60 focus:border-page-accent focus:bg-page-panel focus:ring-4 focus:ring-page-accent-soft"
                />

                {searchTerm && (
                  <button
                    type="button"
                    onClick={() => setSearchTerm('')}
                    title="مسح البحث"
                    className="absolute left-3 top-1/2 -translate-y-1/2 rounded-md p-1 text-page-muted transition hover:bg-page-hover hover:text-page-secondary"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={fetchWarehousesData}
                disabled={loading}
                title="تحديث القائمة"
                className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-page-border bg-page-panel px-3.5 text-xs font-bold text-page-secondary transition hover:border-page-info/40 hover:bg-page-info-soft hover:text-page-info disabled:cursor-not-allowed disabled:opacity-50"
              >
                <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
                <span className="sm:hidden">تحديث</span>
              </button>
            </div>
          </div>

          {error && !loading && (
            <div className="mx-5 mt-5 flex items-center gap-2 rounded-xl border border-page-danger/25 bg-page-danger-soft px-4 py-3 text-xs font-medium text-page-danger lg:mx-6">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
              <button
                type="button"
                onClick={fetchWarehousesData}
                className="mr-auto font-bold underline underline-offset-2"
              >
                إعادة المحاولة
              </button>
            </div>
          )}

          {loading ? (
            <div className="flex min-h-[300px] flex-col items-center justify-center gap-3 text-page-muted">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-page-info-soft text-page-info">
                <Loader2 className="h-6 w-6 animate-spin" />
              </div>
              <p className="text-sm font-semibold">جارٍ تحميل بيانات المخازن...</p>
            </div>
          ) : filteredWarehouses.length === 0 ? (
            <div className="flex min-h-[300px] flex-col items-center justify-center px-5 py-12 text-center">
              <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-page-subtle text-page-muted">
                {searchTerm ? <Search className="h-7 w-7" /> : <Warehouse className="h-8 w-8" />}
              </div>

              <h3 className="text-base font-extrabold text-page-text">
                {searchTerm ? 'لا توجد نتائج مطابقة' : 'لا توجد مخازن حتى الآن'}
              </h3>
              <p className="mt-2 max-w-sm text-xs leading-6 text-page-muted">
                {searchTerm
                  ? 'جرّب البحث بمعايير أخرى.'
                  : 'ابدأ بإضافة مخازن النظام وفروع التخزين.'}
              </p>

              {!searchTerm && (
                <button
                  type="button"
                  onClick={handleOpenAddModal}
                  className="mt-4 inline-flex items-center gap-2 rounded-xl bg-page-accent px-4 py-2.5 text-xs font-bold text-page-on-accent transition hover:bg-page-accent-hover"
                >
                  <Plus className="h-4 w-4" />
                  إضافة أول مخزن
                </button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[950px] border-collapse text-right">
                <thead>
                  <tr className="bg-page-subtle text-page-label font-bold text-page-muted">
                    <th className="w-16 px-5 py-4 text-center">#</th>
                    <th className="px-5 py-4">اسم المخزن / الكود</th>
                    <th className="px-5 py-4">المسؤول والهاتف</th>
                    <th className="px-5 py-4">العنوان</th>
                    <th className="px-5 py-4">التصنيف</th>
                    <th className="px-5 py-4">الحالة</th>
                    <th className="px-5 py-4 text-center">إدارة</th>
                  </tr>
                </thead>

                <tbody className="divide-y divide-page-border">
                  {filteredWarehouses.map((w, index) => {
                    const active = isWarehouseActive(w.is_active);
                    const deleting = deletingId === w.id;

                    return (
                      <tr
                        key={w.id}
                        className="group transition-colors duration-150 hover:bg-page-hover"
                      >
                        <td className="px-5 py-4 text-center">
                          <span className="inline-flex h-8 min-w-8 items-center justify-center rounded-lg bg-page-subtle px-2 text-xs font-bold tabular-nums text-page-muted">
                            {String(index + 1).padStart(2)}
                          </span>
                        </td>

                        <td className="px-5 py-4">
                          <div className="flex min-w-[210px] items-center gap-3">
                            <div
                              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] text-sm font-extrabold ring-1 ring-inset ${getAvatarTone(
                                w.name || w.id
                              )}`}
                            >
                              {getInitials(w.name)}
                            </div>
                            <div className="min-w-0">
                              <p className="truncate text-sm font-extrabold text-page-text">
                                {w.name || 'مخزن بدون اسم'}
                              </p>
                              {w.code && (
                                <p className="mt-0.5 flex items-center gap-1 text-page-label tabular-nums text-page-muted">
                                  <Hash className="h-3 w-3 text-page-muted" />
                                  <span>{w.code}</span>
                                </p>
                              )}
                            </div>
                          </div>
                        </td>

                        <td className="px-5 py-4">
                          <div className="space-y-1">
                            {w.manager_name ? (
                              <div className="flex items-center gap-1.5 text-xs font-bold text-page-secondary">
                                <User className="h-3.5 w-3.5 text-page-muted" />
                                <span>{w.manager_name}</span>
                              </div>
                            ) : (
                              <span className="text-xs text-page-muted">بدون مسؤول</span>
                            )}
                            {w.phone && (
                              <div className="flex items-center gap-1.5 text-xs tabular-nums text-page-secondary" dir="ltr">
                                <Phone className="h-3.5 w-3.5 text-page-muted" />
                                <span>{w.phone}</span>
                              </div>
                            )}
                          </div>
                        </td>

                        <td className="px-5 py-4">
                          {w.address ? (
                            <div className="flex max-w-[220px] items-center gap-1.5 text-xs text-page-secondary">
                              <MapPin className="h-4 w-4 shrink-0 text-page-muted" />
                              <span className="truncate" title={w.address}>
                                {w.address}
                              </span>
                            </div>
                          ) : (
                            <span className="text-xs text-page-muted">غير مسجل</span>
                          )}
                        </td>

                        <td className="px-5 py-4">
                          {w.is_main ? (
                            <span className="inline-flex items-center gap-1.5 rounded-full border border-page-info/25 bg-page-info-soft px-3 py-1 text-page-label font-bold text-page-info">
                              <ShieldCheck className="h-3.5 w-3.5" />
                              المخزن الرئيسي
                            </span>
                          ) : (
                            <span className="text-xs text-page-muted">مخزن فرعي</span>
                          )}
                        </td>

                        <td className="px-5 py-4">
                          <span
                            className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-page-label font-bold ${
                              active
                                ? 'border-page-success/25 bg-page-success-soft text-page-success'
                                : 'border-page-border bg-page-subtle text-page-muted'
                            }`}
                          >
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${
                                active ? 'bg-page-success' : 'bg-page-muted'
                              }`}
                            />
                            {active ? 'نشط' : 'معطل'}
                          </span>
                        </td>

                       <td className="px-5 py-4 text-center">
  <div className="flex items-center justify-center gap-2">
    {/* 👈 زر إدارة صلاحيات / نطاق المخزن */}
    {/* <button
      type="button"
      onClick={() => handleOpenPermissionsModal && handleOpenPermissionsModal(w)}
      title="إدارة صلاحيات المخزن"
      className="flex h-9 w-9 items-center justify-center rounded-xl border border-page-border bg-page-panel text-page-info transition hover:border-page-info/40 hover:bg-page-info-soft"
    >
      <ShieldCheck className="h-4 w-4" />
    </button> */}

    {/* زر التعديل */}
    {hasPermission('MANAGE_WAREHOUSES') && 
    <button
      type="button"
      onClick={() => handleOpenEditModal(w)}
      title="تعديل بيانات المخزن"
      className="flex h-9 w-9 items-center justify-center rounded-xl border border-page-border bg-page-panel text-page-muted transition hover:border-page-info/40 hover:bg-page-info-soft hover:text-page-info"
    >
      <Edit3 className="h-4 w-4" />
    </button>
    }

    {/* زر الحذف */}
    {hasPermission('MANAGE_WAREHOUSES') && (
      <button
        type="button"
        onClick={() => handleDelete(w.id)}
        disabled={deleting}
        title="حذف المخزن"
      className="flex h-9 w-9 items-center justify-center rounded-xl border border-page-border bg-page-panel text-page-muted transition hover:border-page-danger/40 hover:bg-page-danger-soft hover:text-page-danger disabled:cursor-not-allowed disabled:opacity-50"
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

      {/* نافذة الإضافة والتعديل */}
      {isModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/45 p-4 backdrop-blur-[3px]"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) handleCloseModal();
          }}
        >
          <div className="my-auto w-full max-w-lg overflow-hidden rounded-[24px] border border-page-border bg-page-panel shadow-[0_24px_80px_rgba(15,23,42,0.25)]">
            <div className="flex items-start justify-between border-b border-page-border px-6 py-5">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-page-info-soft text-page-info">
                  {editingWarehouse !== null ? (
                    <Edit3 className="h-5 w-5" />
                  ) : (
                    <Warehouse className="h-5 w-5" />
                  )}
                </div>
                <div>
                  <h2 className="text-base font-extrabold text-page-text">
                    {editingWarehouse !== null ? 'تعديل بيانات المخزن' : 'إضافة مخزن جديد'}
                  </h2>
                  <p className="mt-1 text-page-label text-page-muted">
                    {editingWarehouse !== null
                      ? 'حدّث تفاصيل المستودع والمسؤول.'
                      : 'أدخل معلومات المستودع الجديد.'}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={handleCloseModal}
                disabled={saving}
                title="إغلاق"
                className="rounded-lg p-2 text-page-muted transition hover:bg-page-hover hover:text-page-secondary disabled:opacity-50"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4 px-6 py-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="mb-1.5 block text-xs font-bold text-page-secondary">
                    اسم المخزن <span className="text-page-danger">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    autoFocus
                    maxLength={150} value={formData.name}
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                    placeholder="مثال: المستودع الرئيسي"
                    className="h-11 w-full rounded-xl border border-page-border bg-page-subtle px-3.5 text-sm text-page-text outline-none transition focus:border-page-accent focus:bg-page-panel focus:ring-4 focus:ring-page-accent-soft"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-bold text-page-secondary">
                    كود أو رمز المخزن
                  </label>
                  <input
                    type="text"
                    maxLength={50} value={formData.code}
                    onChange={(e) => setFormData({ ...formData, code: e.target.value })}
                    placeholder="مثال: WH-01"
                    className="h-11 w-full rounded-xl border border-page-border bg-page-subtle px-3.5 tabular-nums text-sm text-page-text outline-none transition focus:border-page-accent focus:bg-page-panel focus:ring-4 focus:ring-page-accent-soft"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="mb-1.5 block text-xs font-bold text-page-secondary">
                    مسؤول المخزن
                  </label>
                  <input
                    type="text"
                    maxLength={100} value={formData.manager_name}
                    onChange={(e) => setFormData({ ...formData, manager_name: e.target.value })}
                    placeholder="اسم المسؤول المباشر"
                    className="h-11 w-full rounded-xl border border-page-border bg-page-subtle px-3.5 text-sm text-page-text outline-none transition focus:border-page-accent focus:bg-page-panel focus:ring-4 focus:ring-page-accent-soft"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-bold text-page-secondary">
                    رقم الهاتف
                  </label>
                  <input
                    type="tel"
                    dir="ltr"
                    maxLength={50} value={formData.phone}
                    onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                    placeholder="07xx xxx xxxx"
                    className="h-11 w-full rounded-xl border border-page-border bg-page-subtle px-3.5 text-left tabular-nums text-sm text-page-text outline-none transition focus:border-page-accent focus:bg-page-panel focus:ring-4 focus:ring-page-accent-soft"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-bold text-page-secondary">
                  العنوان
                </label>
                <textarea
                  rows={2}
                  maxLength={255} value={formData.address}
                  onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                  placeholder="عنوان المخزن أو الفرع بالتفصيل..."
                  className="w-full resize-y rounded-xl border border-page-border bg-page-subtle p-3 text-sm text-page-text outline-none transition focus:border-page-accent focus:bg-page-panel focus:ring-4 focus:ring-page-accent-soft"
                />
              </div>

              <div className="space-y-2.5 pt-2">
                <label className="flex cursor-pointer items-center justify-between rounded-xl border border-page-border bg-page-subtle px-4 py-3 transition hover:border-page-info/40 hover:bg-page-info-soft/50">
                  <div className="flex items-center gap-3">
                    <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-page-info-soft text-page-info">
                      <ShieldCheck className="h-4 w-4" />
                    </div>
                    <div>
                      <span className="block text-xs font-bold text-page-secondary">مخزن رئيسي افتراضي</span>
                      <span className="mt-0.5 block text-page-caption text-page-muted">
                        الاعتماد عليه تلقائياً في عمليات البيع والخصم السريع.
                      </span>
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={formData.is_main}
                    onChange={(e) => setFormData({ ...formData, is_main: e.target.checked })}
                    className="h-4 w-4 cursor-pointer accent-page-accent"
                  />
                </label>

                <label className="flex cursor-pointer items-center justify-between rounded-xl border border-page-border bg-page-subtle px-4 py-3 transition hover:border-page-success/40 hover:bg-page-success-soft/50">
                  <div className="flex items-center gap-3">
                    <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-page-success-soft text-page-success">
                      <CheckCircle2 className="h-4 w-4" />
                    </div>
                    <div>
                      <span className="block text-xs font-bold text-page-secondary">تفعيل المخزن</span>
                      <span className="mt-0.5 block text-page-caption text-page-muted">
                        السماح بإجراء حركات وإدخالات بضائع عليه.
                      </span>
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={formData.is_active}
                    onChange={(e) => setFormData({ ...formData, is_active: e.target.checked })}
                    className="h-4 w-4 cursor-pointer accent-page-success"
                  />
                </label>
              </div>

              <div className="flex flex-col-reverse gap-2 border-t border-page-border pt-4 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={handleCloseModal}
                  disabled={saving}
                  className="rounded-xl border border-page-border bg-page-panel px-5 py-2.5 text-xs font-bold text-page-secondary transition hover:bg-page-hover disabled:opacity-50"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-page-accent px-6 py-2.5 text-xs font-bold text-page-on-accent shadow-md transition hover:bg-page-accent-hover disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                  {saving ? 'جارٍ الحفظ...' : 'حفظ البيانات'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </ThemedPage>
  );
}
