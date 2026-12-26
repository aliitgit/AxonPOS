import { usePageData } from '../constants/pageRefresh';
import React, { useMemo, useState } from 'react';
import ThemedPage from '../constants/ThemedPage';
import {
  Tags,
  Plus,
  Search,
  RefreshCw,
  Loader2,
  CheckCircle2,
  AlertCircle,
  X,
  Edit3,
  Trash2,
  Star,
  EyeOff,
  Palette,
  Hash,
  Power,
  Layers3,
  Tag,
} from 'lucide-react';
import {
  getCategories,
  createCategory,
  updateCategory,
  deleteCategory,
} from '../../api/categoriesapi/categoriesapi';

const DEFAULT_COLOR = '#0F766E';

const initialFormData = {
  name: '',
  sort_order: 0,
  is_favorite: true,
  color: DEFAULT_COLOR,
  is_active: true,
};

const isEnabled = (value) =>
  value === true || value === 1 || value === '1' || value === 'true';

const getNextSortOrder = (categories) => {
  const highestOrder = categories.reduce(
    (highest, category) => Math.max(highest, Number(category.sort_order) || 0),
    0
  );
  return highestOrder + 1;
};

export default function CategoriesPage({ onItemLookupDone }) {
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [error, setError] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [toast, setToast] = useState(null);

  const [isModalOpen, setIsModalOpen] = useState(Boolean(onItemLookupDone));
  const [editingCategory, setEditingCategory] = useState(null);
  const [formData, setFormData] = useState(() =>
    onItemLookupDone ? { ...initialFormData, sort_order: null } : initialFormData
  );
  const sortOrder = formData.sort_order ?? getNextSortOrder(categories);

  const showToast = (message, type = 'success') => {
    setToast({ message, type });
    window.setTimeout(() => setToast(null), 3500);
  };

  const fetchCategoriesData = usePageData(async (current, background) => {
    try {
      if (!background) setLoading(true);
      setError('');

      const response = await getCategories();
      if (!current()) return;
      if (response?.success === false) {
        throw new Error(response.message || 'تعذر تحميل قائمة الأصناف.');
      }

      const list = Array.isArray(response)
        ? response
        : Array.isArray(response?.categories)
          ? response.categories
          : [];

      setCategories(list);
    } catch (err) {
      if (!current()) return;
      if (background) throw err;
      const message = err?.message || 'فشل تحميل قائمة الأصناف.';
      setError(message);
      showToast(message, 'error');
    } finally {
      if (current()) setLoading(false);
    }
  }, []);

  const favoriteCount = categories.filter((category) =>
    isEnabled(category.is_favorite)
  ).length;
  const activeCount = categories.filter((category) =>
    isEnabled(category.is_active)
  ).length;

  const filteredCategories = useMemo(() => {
    const keyword = searchTerm.trim().toLocaleLowerCase();
    const result = categories.filter((category) => {
      if (!keyword) return true;
      return String(category.name || '').toLocaleLowerCase().includes(keyword);
    });

    return result.sort((a, b) => {
      const orderA = Number(a.sort_order) || 0;
      const orderB = Number(b.sort_order) || 0;
      return orderA - orderB;
    });
  }, [categories, searchTerm]);

  const handleOpenAddModal = () => {
    setEditingCategory(null);
    setFormData({
      ...initialFormData,
      sort_order: getNextSortOrder(categories),
    });
    setIsModalOpen(true);
  };

  const handleOpenEditModal = (category) => {
    setEditingCategory(category.id);
    setFormData({
      name: category.name || '',
      sort_order: Number(category.sort_order) || 0,
      is_favorite: isEnabled(category.is_favorite),
      color: category.color || DEFAULT_COLOR,
      is_active: isEnabled(category.is_active),
    });
    setIsModalOpen(true);
  };

  const handleCloseModal = () => {
    if (saving) return;
    if (onItemLookupDone) return onItemLookupDone();
    setIsModalOpen(false);
    setEditingCategory(null);
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (saving) return;

    const cleanName = formData.name.trim();
    if (!cleanName) {
      showToast('يرجى إدخال اسم الصنف.', 'error');
      return;
    }

    const payload = {
      ...formData,
      name: cleanName,
      sort_order: Number(sortOrder) || 0,
      is_favorite: Boolean(formData.is_favorite),
      is_active: Boolean(formData.is_active),
    };

    try {
      setSaving(true);
      if (editingCategory !== null) {
        await updateCategory(editingCategory, payload);
        showToast('تم تحديث بيانات الصنف بنجاح.');
      } else {
        const result = await createCategory(payload);
        if (!result?.id || result.success === false) {
          throw new Error(result?.message || 'تعذر تأكيد الإضافة.');
        }
        if (onItemLookupDone) {
          onItemLookupDone({ ...payload, id: result.id });
          return;
        }
        showToast('تمت إضافة الصنف الجديد بنجاح.');
      }

      setIsModalOpen(false);
      setEditingCategory(null);
      await fetchCategoriesData();
    } catch (err) {
      showToast(err?.message || 'حدث خطأ أثناء حفظ بيانات الصنف.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id) => {
    const confirmed = window.confirm('هل أنت متأكد من حذف هذا الصنف؟');
    if (!confirmed) return;

    try {
      setDeletingId(id);
      await deleteCategory(id);
      showToast('تم حذف الصنف بنجاح.');
      await fetchCategoriesData();
    } catch (err) {
      showToast(err?.message || 'فشل حذف الصنف. حاول مرة أخرى.', 'error');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <ThemedPage className="relative w-full p-3 sm:p-4">
      {/* إشعار العمليات */}
      {toast && (
        <div
          role="status"
          className={`fixed left-1/2 top-4 z-[100] flex w-[calc(100%-2rem)] max-w-md -translate-x-1/2 items-center gap-3 rounded-2xl border px-4 py-3.5 text-page-text shadow-2xl backdrop-blur-md ${
            toast.type === 'success'
              ? 'border-page-success/40 bg-page-panel/95'
              : 'border-page-danger/40 bg-page-panel/95'
          }`}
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
            aria-label="إغلاق الإشعار"
            className="rounded-lg p-1 text-page-muted transition hover:bg-page-hover hover:text-page-text"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      <div className="w-full space-y-3">
        {/* رأس الصفحة */}
        <section className="flex flex-col gap-4 rounded-[22px] border border-page-border/80 bg-page-panel p-4 shadow-[0_8px_28px_rgba(31,55,83,0.05)] sm:flex-row sm:items-center sm:justify-between sm:p-5">
          <div className="flex items-center gap-4">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-page-accent-soft text-page-accent-text">
              <Tags className="h-7 w-7" strokeWidth={1.8} />
            </div>
            <div>
              <div className="mb-1 flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-extrabold tracking-tight text-page-text sm:text-2xl">
                  إدارة الأصناف
                </h1>
                <span className="rounded-full border border-page-accent/25 bg-page-accent-soft px-2.5 py-1 text-page-caption font-bold text-page-accent-text">
                  تصنيفات الكاشير
                </span>
              </div>
              <p className="text-xs leading-6 text-page-muted sm:text-sm">
                تنظيم أصناف المواد والتحكم بطريقة ظهورها وترتيبها في شاشة نقاط البيع.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleOpenAddModal}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-page-accent px-5 py-3 text-sm font-bold text-page-on-accent shadow-md transition hover:-translate-y-0.5 hover:bg-page-accent-hover hover:shadow-lg focus:outline-none focus:ring-4 focus:ring-page-accent-soft"
          >
            <Plus className="h-4 w-4" />
            إضافة صنف جديد
          </button>
        </section>

        {/* ملخص سريع */}
        <section className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="flex items-center gap-3 rounded-2xl border border-page-border/80 bg-page-panel px-4 py-4 shadow-sm">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-page-sky-soft text-page-sky">
              <Layers3 className="h-5 w-5" />
            </div>
            <div>
              <p className="text-xs font-medium text-page-muted">إجمالي الأصناف</p>
              <p className="mt-1 text-xl font-extrabold tabular-nums text-page-text">
                {categories.length}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 rounded-2xl border border-page-border/80 bg-page-panel px-4 py-4 shadow-sm">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-page-warning-soft text-page-warning">
              <Star className="h-5 w-5" />
            </div>
            <div>
              <p className="text-xs font-medium text-page-muted">ظاهرة في شاشة الكاشير</p>
              <p className="mt-1 text-xl font-extrabold tabular-nums text-page-text">
                {favoriteCount}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 rounded-2xl border border-page-border/80 bg-page-panel px-4 py-4 shadow-sm">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-page-success-soft text-page-success">
              <Power className="h-5 w-5" />
            </div>
            <div>
              <p className="text-xs font-medium text-page-muted">أصناف نشطة</p>
              <p className="mt-1 text-xl font-extrabold tabular-nums text-page-text">
                {activeCount}
              </p>
            </div>
          </div>
        </section>

        {/* دليل الأصناف */}
        <section className="overflow-hidden rounded-[22px] border border-page-border/90 bg-page-panel shadow-[0_10px_35px_rgba(31,55,83,0.06)]">
          <div className="flex flex-col gap-4 border-b border-page-border px-5 py-5 lg:flex-row lg:items-center lg:justify-between lg:px-6">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-extrabold text-page-text">دليل الأصناف</h2>
                <span className="rounded-lg bg-page-subtle px-2 py-1 text-page-label font-bold tabular-nums text-page-secondary">
                  {filteredCategories.length} / {categories.length}
                </span>
              </div>
              <p className="mt-1 text-xs text-page-muted">
                بيانات التصنيفات وألوانها وإعدادات ظهورها في الكاشير
              </p>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <div className="relative min-w-0 sm:w-[320px]">
                <Search className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-page-muted" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(event) => setSearchTerm(event.target.value)}
                  placeholder="ابحث باسم الصنف..."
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
                onClick={fetchCategoriesData}
                disabled={loading}
                title="تحديث القائمة"
                className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-page-border bg-page-panel px-3.5 text-xs font-bold text-page-secondary transition hover:border-page-accent hover:bg-page-accent-soft hover:text-page-accent-text disabled:cursor-not-allowed disabled:opacity-50"
              >
                <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
                <span className="sm:hidden">تحديث</span>
              </button>
            </div>
          </div>

          {error && !loading && (
            <div className="mx-5 mt-5 flex items-center gap-3 rounded-xl border border-page-danger/25 bg-page-danger-soft px-4 py-3 text-xs text-page-danger sm:mx-6">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span className="flex-1">{error}</span>
              <button
                type="button"
                onClick={fetchCategoriesData}
                className="font-bold underline underline-offset-2"
              >
                إعادة المحاولة
              </button>
            </div>
          )}

          {loading ? (
            <div className="flex min-h-[300px] flex-col items-center justify-center gap-3 text-page-muted">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-page-accent-soft text-page-accent-text">
                <Loader2 className="h-6 w-6 animate-spin" />
              </div>
              <p className="text-sm font-semibold">جارٍ تحميل بيانات الأصناف...</p>
            </div>
          ) : filteredCategories.length === 0 ? (
            <div className="flex min-h-[300px] flex-col items-center justify-center px-5 py-12 text-center">
              <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-page-subtle text-page-muted">
                {searchTerm ? <Search className="h-7 w-7" /> : <Tag className="h-8 w-8" />}
              </div>
              <h3 className="text-base font-extrabold text-page-text">
                {searchTerm ? 'لا توجد نتائج مطابقة' : 'لا توجد أصناف مضافة حتى الآن'}
              </h3>
              <p className="mt-2 max-w-sm text-xs leading-6 text-page-muted">
                {searchTerm
                  ? 'جرّب البحث باسم صنف آخر.'
                  : 'ابدأ بإضافة الأصناف لتنظيم المواد وعرضها في شاشة الكاشير.'}
              </p>
              {!searchTerm && (
                <button
                  type="button"
                  onClick={handleOpenAddModal}
                  className="mt-4 inline-flex items-center gap-2 rounded-xl bg-page-accent px-4 py-2.5 text-xs font-bold text-page-on-accent transition hover:bg-page-accent-hover"
                >
                  <Plus className="h-4 w-4" />
                  إضافة أول صنف
                </button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[900px] border-collapse text-right">
                <thead>
                  <tr className="bg-page-subtle text-page-label font-bold text-page-muted">
                    <th className="w-16 px-5 py-4 text-center">#</th>
                    <th className="px-5 py-4">اسم الصنف</th>
                    <th className="px-5 py-4">لون العرض</th>
                    <th className="px-5 py-4">ترتيب العرض</th>
                    <th className="px-5 py-4">شاشة الكاشير</th>
                    <th className="px-5 py-4">حالة الصنف</th>
                    <th className="px-5 py-4 text-center">إدارة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-page-border">
                  {filteredCategories.map((category, index) => {
                    const favorite = isEnabled(category.is_favorite);
                    const active = isEnabled(category.is_active);
                    const deleting = deletingId === category.id;
                    const color = category.color || '#CBD5E1';

                    return (
                      <tr
                        key={category.id}
                        className="group transition-colors duration-150 hover:bg-page-hover"
                      >
                        <td className="px-5 py-4 text-center">
                          <span className="inline-flex h-8 min-w-8 items-center justify-center rounded-lg bg-page-subtle px-2 text-xs font-bold tabular-nums text-page-muted">
                            {String(index + 1).padStart(2)}
                          </span>
                        </td>

                        <td className="px-5 py-4">
                          <div className="flex min-w-[190px] items-center gap-3">
                            <div
                              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] text-white shadow-sm ring-1 ring-page-border"
                              style={{ backgroundColor: color }}
                            >
                              <Tag className="h-5 w-5" strokeWidth={2} />
                            </div>
                            <div className="min-w-0">
                              <p className="truncate text-sm font-extrabold text-page-text">
                                {category.name || 'بدون اسم'}
                              </p>
                              <p className="mt-1 text-page-caption text-page-muted">
                                معرف <span className="font-semibold tabular-nums">#{category.id}</span>
                              </p>
                            </div>
                          </div>
                        </td>

                        <td className="px-5 py-4">
                          <div className="flex items-center gap-2.5">
                            <span
                              className="h-7 w-7 shrink-0 rounded-lg border border-page-border shadow-sm"
                              style={{ backgroundColor: color }}
                            />
                            <span className="tabular-nums text-page-label font-semibold uppercase text-page-muted" dir="ltr">
                              {color}
                            </span>
                          </div>
                        </td>

                        <td className="px-5 py-4">
                          <span className="inline-flex items-center gap-1.5 rounded-lg bg-page-subtle px-3 py-2 text-xs font-bold tabular-nums text-page-secondary">
                            <Hash className="h-3.5 w-3.5 text-page-muted" />
                            {Number(category.sort_order) || 0}
                          </span>
                        </td>

                        <td className="px-5 py-4">
                          {favorite ? (
                            <span className="inline-flex items-center gap-2 rounded-lg border border-page-warning/25 bg-page-warning-soft px-3 py-2 text-page-label font-bold text-page-warning">
                              <Star className="h-3.5 w-3.5 fill-page-warning text-page-warning" />
                              يظهر في الكاشير
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-2 rounded-lg border border-page-border bg-page-subtle px-3 py-2 text-page-label font-bold text-page-muted">
                              <EyeOff className="h-3.5 w-3.5" />
                              غير معروض
                            </span>
                          )}
                        </td>

                        <td className="px-5 py-4">
                          <span className={`inline-flex items-center gap-2 text-xs font-bold ${active ? 'text-page-success' : 'text-page-muted'}`}>
                            <span
                              className={`h-2 w-2 rounded-full ${
                                active
                                  ? 'bg-page-success shadow-[0_0_0_3px_rgba(16,185,129,0.12)]'
                                  : 'bg-page-muted'
                              }`}
                            />
                            {active ? 'نشط' : 'معطل'}
                          </span>
                        </td>

                        <td className="px-5 py-4">
                          <div className="flex items-center justify-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleOpenEditModal(category)}
                              title="تعديل الصنف"
                              className="flex h-9 w-9 items-center justify-center rounded-xl border border-page-border bg-page-panel text-page-muted transition hover:border-page-accent hover:bg-page-accent-soft hover:text-page-accent-text"
                            >
                              <Edit3 className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDelete(category.id)}
                              disabled={deleting}
                              title="حذف الصنف"
                              className="flex h-9 w-9 items-center justify-center rounded-xl border border-page-border bg-page-panel text-page-muted transition hover:border-page-danger/40 hover:bg-page-danger-soft hover:text-page-danger disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              {deleting ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                <Trash2 className="h-4 w-4" />
                              )}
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
        </section>
      </div>

      {/* نافذة إضافة / تعديل الصنف */}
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
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-page-accent-soft text-page-accent-text">
                  {editingCategory !== null ? (
                    <Edit3 className="h-5 w-5" />
                  ) : (
                    <Plus className="h-5 w-5" />
                  )}
                </div>
                <div>
                  <h2 className="text-base font-extrabold text-page-text">
                    {editingCategory !== null ? 'تعديل بيانات الصنف' : 'إضافة صنف جديد'}
                  </h2>
                  <p className="mt-1 text-page-label text-page-muted">
                    {editingCategory !== null
                      ? 'حدّث بيانات التصنيف وإعدادات ظهوره في الكاشير'
                      : 'أدخل بيانات التصنيف الجديد وحدد طريقة عرضه'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleCloseModal}
                disabled={saving}
                aria-label="إغلاق النافذة"
                className="rounded-lg p-2 text-page-muted transition hover:bg-page-hover hover:text-page-secondary disabled:opacity-50"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-5 px-6 py-5">
              <div>
                <label className="mb-2 block text-xs font-bold text-page-secondary">
                  اسم الصنف <span className="text-page-danger">*</span>
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  maxLength={150} value={formData.name}
                  onChange={(event) =>
                    setFormData({ ...formData, name: event.target.value })
                  }
                  placeholder="مثال: المشروبات، الوجبات، الحلويات..."
                  className="h-11 w-full rounded-xl border border-page-border bg-page-subtle px-3.5 text-sm text-page-text outline-none transition placeholder:text-page-muted focus:border-page-accent focus:bg-page-panel focus:ring-4 focus:ring-page-accent-soft"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-2 block text-xs font-bold text-page-secondary">
                    ترتيب الظهور
                  </label>
                  <div className="relative">
                    <Hash className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-page-muted" />
                    <input
                      type="number"
                      min="0"
                      value={sortOrder}
                      onChange={(event) =>
                        setFormData({
                          ...formData,
                          sort_order: Number.parseInt(event.target.value, 10) || 0,
                        })
                      }
                      className="h-11 w-full rounded-xl border border-page-border bg-page-subtle py-2 pl-3 pr-10 text-sm text-page-text outline-none transition focus:border-page-accent focus:bg-page-panel focus:ring-4 focus:ring-page-accent-soft"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-2 block text-xs font-bold text-page-secondary">
                    لون الصنف في الكاشير
                  </label>
                  <div className="flex h-11 items-center gap-3 rounded-xl border border-page-border bg-page-subtle px-3">
                    <input
                      type="color"
                      value={formData.color}
                      onChange={(event) =>
                        setFormData({ ...formData, color: event.target.value })
                      }
                      aria-label="اختيار لون الصنف"
                      className="h-7 w-9 cursor-pointer rounded-md border-0 bg-transparent p-0"
                    />
                    <span className="tabular-nums text-xs font-semibold uppercase text-page-muted" dir="ltr">
                      {formData.color}
                    </span>
                    <span
                      className="mr-auto h-6 w-6 rounded-lg border border-page-border shadow-sm"
                      style={{ backgroundColor: formData.color }}
                    />
                  </div>
                </div>
              </div>

              <div className="rounded-2xl border border-page-border bg-page-subtle/80 p-4">
                <div className="mb-3 flex items-center gap-2">
                  <Palette className="h-4 w-4 text-page-accent-text" />
                  <p className="text-xs font-extrabold text-page-secondary">إعدادات ظهور الصنف</p>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-page-border bg-page-panel px-3.5 py-3 transition hover:border-page-warning/40 hover:bg-page-warning-soft/40">
                    <input
                      type="checkbox"
                      checked={Boolean(formData.is_favorite)}
                      onChange={(event) =>
                        setFormData({ ...formData, is_favorite: event.target.checked })
                      }
                      className="h-4 w-4 cursor-pointer accent-page-warning"
                    />
                    <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-page-warning-soft text-page-warning">
                      <Star className="h-4 w-4" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-xs font-bold text-page-secondary">
                        يظهر في الكاشير
                      </span>
                      <span className="mt-0.5 block text-page-caption text-page-muted">
                        ضمن التصنيفات المعروضة
                      </span>
                    </span>
                  </label>

                  <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-page-border bg-page-panel px-3.5 py-3 transition hover:border-page-success/40 hover:bg-page-success-soft/40">
                    <input
                      type="checkbox"
                      checked={Boolean(formData.is_active)}
                      onChange={(event) =>
                        setFormData({ ...formData, is_active: event.target.checked })
                      }
                      className="h-4 w-4 cursor-pointer accent-page-success"
                    />
                    <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-page-success-soft text-page-success">
                      <Power className="h-4 w-4" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-xs font-bold text-page-secondary">
                        الصنف نشط
                      </span>
                      <span className="mt-0.5 block text-page-caption text-page-muted">
                        السماح باستخدام التصنيف
                      </span>
                    </span>
                  </label>
                </div>
              </div>

              {/* معاينة سريعة */}
              <div className="flex items-center justify-between rounded-xl border border-dashed border-page-border px-4 py-3">
                <div>
                  <p className="text-page-caption font-semibold text-page-muted">معاينة الصنف</p>
                  <p className="mt-1 text-sm font-extrabold text-page-secondary">
                    {formData.name.trim() || 'اسم الصنف'}
                  </p>
                </div>
                <span
                  className="flex h-10 min-w-10 items-center justify-center rounded-xl px-3 text-white shadow-sm"
                  style={{ backgroundColor: formData.color }}
                >
                  <Tag className="h-4 w-4" />
                </span>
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
