import { usePageData } from '../constants/pageRefresh';
import React, { useEffect, useMemo, useState } from 'react';
import ThemedPage from '../constants/ThemedPage';
import {
  Boxes,
  Plus,
  Search,
  RefreshCw,
  Loader2,
  CheckCircle2,
  Edit3,
  Trash2,
  X,
  AlertCircle,
  Tag,
  Calendar,
} from 'lucide-react';
import {
  getUnits,
  createUnit,
  updateUnit,
  deleteUnit,
} from '../../api/unit/unitsapi';

const initialFormData = {
  name: '',
};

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

export default function UnitsPage({ onItemLookupDone }) {
  const [units, setUnits] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [error, setError] = useState('');
  const [toast, setToast] = useState(null);

  const [isModalOpen, setIsModalOpen] = useState(Boolean(onItemLookupDone));
  const [editingUnit, setEditingUnit] = useState(null);
  const [formData, setFormData] = useState(initialFormData);

  const showToast = (message, type = 'success') => {
    setToast({ message, type });
  };

  useEffect(() => {
    if (!toast) return undefined;

    const timer = window.setTimeout(() => setToast(null), 3600);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const fetchUnitsData = usePageData(async (current, background) => {
    try {
      if (!background) setLoading(true);
      setError('');

      const response = await getUnits();
      if (!current()) return;

      if (response?.success === false) {
        throw new Error(response.message || 'تعذر تحميل قائمة الوحدات.');
      }

      const list = Array.isArray(response)
        ? response
        : Array.isArray(response?.units)
          ? response.units
          : [];

      setUnits(list);
    } catch (err) {
      if (!current()) return;
      if (background) throw err;
      const message = err.message || 'فشل تحميل قائمة الوحدات.';
      setError(message);
      showToast(message, 'error');
    } finally {
      if (current()) setLoading(false);
    }
  }, []);

  const filteredUnits = useMemo(() => {
    const keyword = searchTerm.trim().toLocaleLowerCase();
    if (!keyword) return units;

    return units.filter((unit) =>
      String(unit.name || '').toLocaleLowerCase().includes(keyword)
    );
  }, [units, searchTerm]);

  const handleOpenAddModal = () => {
    setEditingUnit(null);
    setFormData({ ...initialFormData });
    setIsModalOpen(true);
  };

  const handleOpenEditModal = (unit) => {
    setEditingUnit(unit.id);
    setFormData({
      name: unit.name || '',
    });
    setIsModalOpen(true);
  };

  const handleCloseModal = () => {
    if (saving) return;
    if (onItemLookupDone) return onItemLookupDone();
    setIsModalOpen(false);
    setEditingUnit(null);
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (saving) return;

    const cleanName = formData.name.trim();
    if (!cleanName) {
      showToast('يرجى إدخال اسم الوحدة.', 'error');
      return;
    }

    const payload = {
      name: cleanName,
    };

    try {
      setSaving(true);

      if (editingUnit !== null) {
        await updateUnit(editingUnit, payload);
        showToast('تم تحديث بيانات الوحدة بنجاح.');
      } else {
        const result = await createUnit(payload);
        if (onItemLookupDone) return onItemLookupDone({ ...payload, id: result.id });
        showToast('تمت إضافة الوحدة الجديدة بنجاح.');
      }

      setIsModalOpen(false);
      setEditingUnit(null);
      await fetchUnitsData();
    } catch (err) {
      showToast(err.message || 'حدث خطأ أثناء حفظ بيانات الوحدة.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id) => {
    const confirmed = window.confirm('هل أنت متأكد من رغبتك في حذف هذه الوحدة؟');
    if (!confirmed) return;

    try {
      setDeletingId(id);
      await deleteUnit(id);
      showToast('تم حذف الوحدة بنجاح.');
      await fetchUnitsData();
    } catch (err) {
      showToast(err.message || 'فشل حذف الوحدة. حاول مرة أخرى.', 'error');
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
              <Boxes className="h-7 w-7" strokeWidth={1.8} />
            </div>

            <div>
              <div className="mb-1 flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-extrabold tracking-tight text-page-text sm:text-2xl">
                  إدارة وحدات القياس
                </h1>
                <span className="rounded-full border border-page-accent/25 bg-page-accent-soft px-2.5 py-1 text-page-caption font-bold text-page-accent-text">
                  دليل الوحدات
                </span>
              </div>
              <p className="text-xs leading-6 text-page-muted sm:text-sm">
                تنظيم وحدات تعبئة وتغليف المنتجات والمواد (مثل قطعة، كرتونة، كيلو).
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleOpenAddModal}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-page-accent px-5 py-3 text-sm font-bold text-page-on-accent shadow-md transition hover:-translate-y-0.5 hover:bg-page-accent-hover hover:shadow-lg focus:outline-none focus:ring-4 focus:ring-page-accent-soft"
          >
            <Plus className="h-4 w-4" />
            إضافة وحدة جديدة
          </button>
        </section>

        {/* ملخص سريع */}
        <section className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="flex items-center gap-3 rounded-2xl border border-page-border/80 bg-page-panel px-4 py-4 shadow-sm">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-page-sky-soft text-page-sky">
              <Boxes className="h-5 w-5" />
            </div>
            <div>
              <p className="text-xs font-medium text-page-muted">إجمالي الوحدات المسجلة</p>
              <p className="mt-1 text-xl font-extrabold tabular-nums text-page-text">
                {units.length}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 rounded-2xl border border-page-border/80 bg-page-panel px-4 py-4 shadow-sm">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-page-success-soft text-page-success">
              <Tag className="h-5 w-5" />
            </div>
            <div>
              <p className="text-xs font-medium text-page-muted">الوحدات المعروضة بالبحث</p>
              <p className="mt-1 text-xl font-extrabold tabular-nums text-page-text">
                {filteredUnits.length}
              </p>
            </div>
          </div>
        </section>

        {/* دليل الوحدات */}
        <section className="overflow-hidden rounded-[22px] border border-page-border/90 bg-page-panel shadow-[0_10px_35px_rgba(31,55,83,0.06)]">
          <div className="flex flex-col gap-4 border-b border-page-border px-5 py-5 lg:flex-row lg:items-center lg:justify-between lg:px-6">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-extrabold text-page-text">دليل الوحدات</h2>
                <span className="rounded-lg bg-page-subtle px-2 py-1 text-page-label font-bold tabular-nums text-page-secondary">
                  {filteredUnits.length} / {units.length}
                </span>
              </div>
              <p className="mt-1 text-xs text-page-muted">
                قائمة وحدات القياس المتاحة لاستخدامها في تفاصيل المواد والمنتجات
              </p>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <div className="relative min-w-0 sm:w-[330px]">
                <Search className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-page-muted" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(event) => setSearchTerm(event.target.value)}
                  placeholder="ابحث باسم الوحدة..."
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
                onClick={fetchUnitsData}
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
            <div className="mx-5 mt-5 flex items-center gap-2 rounded-xl border border-page-danger/25 bg-page-danger-soft px-4 py-3 text-xs font-medium text-page-danger lg:mx-6">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
              <button
                type="button"
                onClick={fetchUnitsData}
                className="mr-auto font-bold underline underline-offset-2"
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
              <p className="text-sm font-semibold">جارٍ تحميل بيانات الوحدات...</p>
            </div>
          ) : filteredUnits.length === 0 ? (
            <div className="flex min-h-[300px] flex-col items-center justify-center px-5 py-12 text-center">
              <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-page-subtle text-page-muted">
                {searchTerm ? <Search className="h-7 w-7" /> : <Boxes className="h-8 w-8" />}
              </div>

              <h3 className="text-base font-extrabold text-page-text">
                {searchTerm ? 'لا توجد نتائج مطابقة' : 'لا توجد وحدات حتى الآن'}
              </h3>
              <p className="mt-2 max-w-sm text-xs leading-6 text-page-muted">
                {searchTerm
                  ? 'جرّب البحث باسم وحدة آخر.'
                  : 'ابدأ بإضافة وحدات القياس الخاصة بالمواد مثل قطعة، كرتونة، إلخ.'}
              </p>

              {!searchTerm && (
                <button
                  type="button"
                  onClick={handleOpenAddModal}
                  className="mt-4 inline-flex items-center gap-2 rounded-xl bg-page-accent px-4 py-2.5 text-xs font-bold text-page-on-accent transition hover:bg-page-accent-hover"
                >
                  <Plus className="h-4 w-4" />
                  إضافة أول وحدة
                </button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[700px] border-collapse text-right">
                <thead>
                  <tr className="bg-page-subtle text-page-label font-bold text-page-muted">
                    <th className="w-16 px-5 py-4 text-center">#</th>
                    <th className="px-5 py-4">اسم الوحدة</th>
                    <th className="px-5 py-4">تاريخ الإضافة</th>
                    <th className="px-5 py-4 text-center">إدارة</th>
                  </tr>
                </thead>

                <tbody className="divide-y divide-page-border">
                  {filteredUnits.map((unit, index) => {
                    const deleting = deletingId === unit.id;

                    return (
                      <tr
                        key={unit.id}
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
                                unit.name || unit.id
                              )}`}
                            >
                              {getInitials(unit.name)}
                            </div>
                            <div className="min-w-0">
                              <p className="truncate text-sm font-extrabold text-page-text">
                                {unit.name || 'وحدة بدون اسم'}
                              </p>
                              <p className="mt-1 text-page-caption text-page-muted">
                                رقم الوحدة{' '}
                                <span className="font-semibold tabular-nums">#{unit.id}</span>
                              </p>
                            </div>
                          </div>
                        </td>

                        <td className="px-5 py-4">
                          <div className="flex items-center gap-2 text-xs font-semibold text-page-secondary">
                            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-page-subtle text-page-muted">
                              <Calendar className="h-3.5 w-3.5" />
                            </span>
                            <span className="tabular-nums text-page-secondary">
                              {unit.created_at
                                ? new Date(unit.created_at).toLocaleDateString('ar-IQ')
                                : '—'}
                            </span>
                          </div>
                        </td>

                        <td className="px-5 py-4">
                          <div className="flex items-center justify-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleOpenEditModal(unit)}
                              title="تعديل بيانات الوحدة"
                              className="flex h-9 w-9 items-center justify-center rounded-xl border border-page-border bg-page-panel text-page-muted transition hover:border-page-accent hover:bg-page-accent-soft hover:text-page-accent-text"
                            >
                              <Edit3 className="h-4 w-4" />
                            </button>

                            <button
                              type="button"
                              onClick={() => handleDelete(unit.id)}
                              disabled={deleting}
                              title="حذف الوحدة"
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

      {/* نافذة إضافة / تعديل الوحدة */}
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
                  {editingUnit !== null ? (
                    <Edit3 className="h-5 w-5" />
                  ) : (
                    <Boxes className="h-5 w-5" />
                  )}
                </div>
                <div>
                  <h2 className="text-base font-extrabold text-page-text">
                    {editingUnit !== null ? 'تعديل بيانات الوحدة' : 'إضافة وحدة جديدة'}
                  </h2>
                  <p className="mt-1 text-page-label text-page-muted">
                    {editingUnit !== null
                      ? 'حدّث اسم وحدة القياس.'
                      : 'أدخل اسم وحدة تعبئة أو قياس جديدة.'}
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

            <form onSubmit={handleSubmit} className="space-y-5 px-6 py-5">
              <div>
                <label className="mb-2 block text-xs font-bold text-page-secondary">
                  اسم الوحدة <span className="text-page-danger">*</span>
                </label>
                <div className="relative">
                  <Tag className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-page-muted" />
                  <input
                    type="text"
                    required
                    autoFocus
                    maxLength={50} value={formData.name}
                    onChange={(event) =>
                      setFormData({ ...formData, name: event.target.value })
                    }
                    placeholder="مثال: قطعة، كرتونة، كيلو، باكيت..."
                    className="h-11 w-full rounded-xl border border-page-border bg-page-subtle py-2 pl-3.5 pr-10 text-sm text-page-text outline-none transition placeholder:text-page-muted focus:border-page-accent focus:bg-page-panel focus:ring-4 focus:ring-page-accent-soft"
                  />
                </div>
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
