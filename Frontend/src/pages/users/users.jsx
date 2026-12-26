import { getStoredUser } from '../../api/session';
import { usePageData } from '../constants/pageRefresh';
import React, { useMemo, useState } from 'react';
import { getUsers, createUser, updateUser, deleteUser } from '../../services/userService';
import { hasPermission } from '../../utils/permissionHelper'; // حسب مسار الملف لديك
import { useTheme } from '../constants/ThemeContext';
import { appearanceClasses } from '../constants/theme';
import {
  UserPlus,
  Edit3,
  Trash2,
  ShieldCheck,
  Search,
  Loader2,
  CheckCircle2,
  XCircle,
  UsersRound,
  UserRound,
  RefreshCw,
  KeyRound,
  X,
  AlertCircle,
  UserCircle2,
  BadgeCheck,
  UserCog,
} from 'lucide-react';

const initialFormData = {
  username: '',
  full_name: '',
  password: '',
  role_id: 2,
  is_active: true,
};

const isUserActive = (value) =>
  value === true || value === 1 || value === '1' || value === 'true';

const getInitials = (name = '') => {
  const words = String(name).trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '؟';
  return words.length === 1
    ? words[0].slice(0, 2)
    : `${words[0][0]}${words[1][0]}`;
};

export default function Users({ onOpenTab }) {
  const { theme, currentThemeKey } = useTheme();
  const fieldClassName = `h-11 w-full rounded-xl border ${theme.borderCard} ${theme.bgField} px-3.5 text-sm ${theme.textPrimary} outline-none transition ${theme.placeholder} ${appearanceClasses.focus}`;
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [searchTerm, setSearchTerm] = useState('');
  
  // نظام الإشعارات (Toast State)
  const [toast, setToast] = useState(null); // { message: '', type: 'success' | 'error' }

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState(null);
  const [formData, setFormData] = useState(initialFormData);

  // إظهار إشعار مؤقت
  const showToast = (message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => {
      setToast(null);
    }, 4000);
  };

  const fetchUsersData = usePageData(async (current, background) => {
    try {
      if (!background) setLoading(true);
      const response = await getUsers();
      if (!current()) return;
      const list = Array.isArray(response)
        ? response
        : Array.isArray(response?.users)
          ? response.users
          : [];
      setUsers(list);
    } catch (err) {
      if (!current()) return;
      if (background) throw err;
      showToast(err.message || 'تعذر تحميل قائمة المستخدمين.', 'error');
    } finally {
      if (current()) setLoading(false);
    }
  }, []);

  const activeUsersCount = users.filter((user) => isUserActive(user.is_active)).length;
  const inactiveUsersCount = users.length - activeUsersCount;

  const filteredUsers = useMemo(() => {
    const keyword = searchTerm.trim().toLocaleLowerCase();
    if (!keyword) return users;

    return users.filter((user) =>
      [user.full_name, user.username]
        .some((value) => String(value || '').toLocaleLowerCase().includes(keyword))
    );
  }, [users, searchTerm]);

  const handleOpenModal = (user = null) => {
    if (user) {
      setEditingUser(user);
      setFormData({
        username: user.username || '',
        full_name: user.full_name || '',
        password: '',
        role_id: Number(user.role_id) || 2,
        is_active: isUserActive(user.is_active),
      });
    } else {
      setEditingUser(null);
      setFormData({ ...initialFormData });
    }
    setIsModalOpen(true);
  };

  const handleCloseModal = () => {
    if (saving) return;
    setIsModalOpen(false);
    setEditingUser(null);
  };

  // التحقق المحلي (Validation) وحفظ البيانات
  const selfEdit = Number(getStoredUser()?.id) === Number(editingUser?.id);
  const handleSubmit = async (event) => {
    event.preventDefault();
    if (saving) return;

    // 1. فالديشن الاسم الكامل
    if (!formData.full_name.trim()) {
      showToast('يرجى إدخال الاسم الكامل للمستخدم', 'error');
      return;
    }

    // 2. فالديشن اسم المستخدم وخلوه من المسافات
    const cleanUsername = formData.username.trim();
    if (!cleanUsername) {
      showToast('يرجى إدخال اسم الدخول (اسم المستخدم)', 'error');
      return;
    }
    if (/\s/.test(cleanUsername)) {
      showToast('اسم المستخدم يجب ألا يحتوي على مسافات فارغة', 'error');
      return;
    }

    if (!editingUser && !formData.password) {
      showToast('كلمة المرور مطلوبة للمستخدم الجديد', 'error');
      return;
    }
    if (cleanUsername.length > 50 || formData.full_name.trim().length > 100) {
      showToast('اسم المستخدم أو الاسم الكامل أطول من المسموح', 'error');
      return;
    }
    if (formData.password && ([...formData.password.trim()].length < 12 || new TextEncoder().encode(formData.password).length > 72)) {
      showToast('استخدم كلمة مرور من 12 حرفاً على الأقل وبحد أقصى 72 بايت', 'error');
      return;
    }
    try {
      setSaving(true);
      const payload = {
        ...formData,
        username: cleanUsername,
        full_name: formData.full_name.trim(),
      };

      if (editingUser) {
        await updateUser(editingUser.id, payload);
        showToast('تم تحديث بيانات المستخدم بنجاح', 'success');
      } else {
        await createUser(payload);
        showToast('تم إضافة المستخدم الجديد بنجاح', 'success');
      }
      setIsModalOpen(false);
      setEditingUser(null);
      await fetchUsersData();
    } catch (err) {
      showToast(err.message || 'حدث خطأ غير متوقع أثناء الحفظ', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('هل أنت متأكد من رغبتك في حذف هذا المستخدم؟')) return;

    try {
      setDeletingId(id);
      await deleteUser(id);
      showToast('تم حذف المستخدم بنجاح', 'success');
      await fetchUsersData();
    } catch (err) {
      showToast(err.message || 'تعذر حذف المستخدم. حاول مرة أخرى.', 'error');
    } finally {
      setDeletingId(null);
    }
  };


const handleOpenPermissions = (user) => {
    if (onOpenTab) {
      onOpenTab({
        id: `permissions-${user.id}`,
        title: `صلاحيات: ${user.full_name || user.username}`,
        props: { user }
      });
    }
  };












return (
    <div
      className={`themed-page relative w-full ${theme.bgMain} p-3 ${theme.textPrimary}`}
      style={{ colorScheme: currentThemeKey }}
      dir="rtl"
    >
      
      {/* 🟢 نظام الإشعارات العائم (Toast Notification UI) */}
      {toast && (
        <div className={`fixed top-4 left-1/2 -translate-x-1/2 z-[100] flex items-center gap-3 px-5 py-3.5 rounded-2xl shadow-2xl border backdrop-blur-md animate-bounceIn transition-all duration-300 max-w-md w-full mx-4 ${theme.bgCard} ${theme.textPrimary} ${theme.borderCard}`}>
          {toast.type === 'success' ? (
            <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${theme.success}`}>
              <CheckCircle2 className="h-5 w-5" />
            </div>
          ) : (
            <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${theme.danger}`}>
              <AlertCircle className="h-5 w-5" />
            </div>
          )}
          <div className="flex-1 min-w-0">
            <p className={`text-xs font-bold ${theme.textPrimary}`}>
              {toast.type === 'success' ? 'عملية ناجحة' : 'تنبيه النظام'}
            </p>
            <p className={`text-xs ${theme.textSecondary} truncate mt-0.5`}>{toast.message}</p>
          </div>
          <button
            onClick={() => setToast(null)}
            className={`${theme.textSecondary} p-1 rounded-lg transition cursor-pointer`}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* الحاوية الممتدة بعرض الشاشة مع رفع المحتوى للأعلى */}
      <div className="w-full space-y-3">
        {/* Page heading */}
        <section className={`flex flex-col gap-5 rounded-[22px] border ${theme.borderCard} ${theme.bgCard} p-4 sm:p-5 shadow-[0_8px_28px_rgba(31,55,83,0.05)] sm:flex-row sm:items-center sm:justify-between`}>
          <div className="flex items-center gap-4">
            <div className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl ${appearanceClasses.accent}`}>
              <UsersRound className="h-7 w-7" strokeWidth={1.8} />
            </div>
            <div>
              <div className="mb-1 flex flex-wrap items-center gap-2">
                <h1 className={`text-xl font-extrabold tracking-tight ${theme.textHeading} sm:text-2xl`}>
                  المستخدمون والصلاحيات
                </h1>
                <span className={`rounded-full border ${appearanceClasses.accentBorder} ${appearanceClasses.accent} px-2.5 py-1 text-[length:calc(var(--app-font-size)*10/14)] font-bold`}>
                  إدارة الحسابات
                </span>
              </div>
              <p className={`text-xs leading-6 ${theme.textSecondary} sm:text-sm`}>
                تنظيم حسابات فريق العمل والتحكم بمستويات الوصول إلى النظام.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => handleOpenModal()}
            className={`inline-flex items-center justify-center gap-2 rounded-xl ${appearanceClasses.button} px-5 py-3 text-sm font-bold shadow-md transition hover:-translate-y-0.5 hover:shadow-lg focus:outline-none ${appearanceClasses.focus} cursor-pointer`}
          >
            <UserPlus className="h-4 w-4" />
            إضافة مستخدم
          </button>
        </section>

        {/* Quick overview */}
        <section className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className={`flex items-center gap-3 rounded-2xl border ${theme.borderCard} ${theme.bgCard} px-4 py-4 shadow-sm`}>
            <div className={`flex h-11 w-11 items-center justify-center rounded-xl ${theme.info}`}>
              <UsersRound className="h-5 w-5" />
            </div>
            <div>
              <p className={`text-xs font-medium ${theme.textSecondary}`}>إجمالي الحسابات</p>
              <p className={`mt-1 text-xl font-extrabold tabular-nums ${theme.textHeading}`}>{users.length}</p>
            </div>
          </div>
          <div className={`flex items-center gap-3 rounded-2xl border ${theme.borderCard} ${theme.bgCard} px-4 py-4 shadow-sm`}>
            <div className={`flex h-11 w-11 items-center justify-center rounded-xl ${theme.success}`}>
              <CheckCircle2 className="h-5 w-5" />
            </div>
            <div>
              <p className={`text-xs font-medium ${theme.textSecondary}`}>حسابات نشطة</p>
              <p className={`mt-1 text-xl font-extrabold tabular-nums ${theme.textHeading}`}>{activeUsersCount}</p>
            </div>
          </div>
          <div className={`flex items-center gap-3 rounded-2xl border ${theme.borderCard} ${theme.bgCard} px-4 py-4 shadow-sm`}>
            <div className={`flex h-11 w-11 items-center justify-center rounded-xl ${theme.danger}`}>
              <XCircle className="h-5 w-5" />
            </div>
            <div>
              <p className={`text-xs font-medium ${theme.textSecondary}`}>حسابات متوقفة</p>
              <p className={`mt-1 text-xl font-extrabold tabular-nums ${theme.textHeading}`}>{inactiveUsersCount}</p>
            </div>
          </div>
        </section>

        {/* Users directory table */}
        <section className={`overflow-hidden rounded-[22px] border ${theme.borderCard} ${theme.bgCard} shadow-[0_10px_35px_rgba(31,55,83,0.06)]`}>
          <div className={`flex flex-col gap-4 border-b ${theme.border} px-5 py-5 lg:flex-row lg:items-center lg:justify-between lg:px-6`}>
            <div>
              <div className="flex items-center gap-2">
                <h2 className={`text-base font-extrabold ${theme.textHeading}`}>دليل المستخدمين</h2>
                <span className={`rounded-lg ${theme.bgBadge} px-2 py-1 text-[length:calc(var(--app-font-size)*11/14)] font-bold tabular-nums ${theme.textCard}`}>
                  {filteredUsers.length} / {users.length}
                </span>
              </div>
              <p className={`mt-1 text-xs ${theme.textSecondary}`}>بيانات الحسابات والأدوار وحالة الوصول</p>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <div className="relative min-w-0 sm:w-[320px]">
                <Search className={`pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 ${theme.textSecondary}`} />
                <input
                  type="text"
                  placeholder="ابحث بالاسم أو اسم المستخدم..."
                  value={searchTerm}
                  onChange={(event) => setSearchTerm(event.target.value)}
                  className={`h-11 w-full rounded-xl border ${theme.borderCard} ${theme.bgField} py-2 pr-10 pl-4 text-sm ${theme.textPrimary} outline-none transition ${theme.placeholder} ${appearanceClasses.focus}`}
                />
                {searchTerm && (
                  <button
                    type="button"
                    onClick={() => setSearchTerm('')}
                    title="مسح البحث"
                    className={`absolute left-3 top-1/2 -translate-y-1/2 rounded-md p-1 ${theme.textSecondary} transition ${theme.bgHover} cursor-pointer`}
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={fetchUsersData}
                disabled={loading}
                title="تحديث القائمة"
                className={`inline-flex h-11 items-center justify-center gap-2 rounded-xl border ${theme.borderCard} ${theme.bgCard} px-3.5 text-xs font-bold ${theme.textCard} transition ${appearanceClasses.accentHover} disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer`}
              >
                <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
                <span className="sm:hidden">تحديث</span>
              </button>
            </div>
          </div>

          {loading ? (
            <div className={`flex min-h-[300px] flex-col items-center justify-center gap-3 ${theme.textSecondary}`}>
              <div className={`flex h-12 w-12 items-center justify-center rounded-2xl ${appearanceClasses.accent}`}>
                <Loader2 className="h-6 w-6 animate-spin" />
              </div>
              <p className="text-sm font-semibold">جارٍ تحميل بيانات المستخدمين...</p>
            </div>
          ) : filteredUsers.length === 0 ? (
            <div className="flex min-h-[300px] flex-col items-center justify-center px-5 py-12 text-center">
              <div className={`mb-4 flex h-16 w-16 items-center justify-center rounded-2xl ${theme.bgBadge} ${theme.textSecondary}`}>
                {searchTerm ? <Search className="h-7 w-7" /> : <UserCircle2 className="h-8 w-8" />}
              </div>
              <h3 className={`text-base font-extrabold ${theme.textPrimary}`}>
                {searchTerm ? 'لا توجد نتائج مطابقة' : 'لا توجد حسابات حتى الآن'}
              </h3>
              <p className={`mt-2 max-w-sm text-xs leading-6 ${theme.textSecondary}`}>
                {searchTerm ? 'جرّب البحث باستخدام اسم مختلف.' : 'ابدأ بإضافة حسابات فريق العمل.'}
              </p>
              {!searchTerm && (
                <button
                  type="button"
                  onClick={() => handleOpenModal()}
                  className={`mt-4 inline-flex items-center gap-2 rounded-xl ${appearanceClasses.button} px-4 py-2.5 text-xs font-bold transition cursor-pointer`}
                >
                  <UserPlus className="h-4 w-4" />
                  إضافة أول مستخدم
                </button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[850px] border-collapse text-right">
                <thead>
                  <tr className={`${theme.bgField} text-[length:calc(var(--app-font-size)*11/14)] font-bold ${theme.textSecondary}`}>
                    <th className="w-16 px-5 py-4 text-center">#</th>
                    <th className="px-5 py-4">المستخدم</th>
                    <th className="px-5 py-4">اسم الدخول</th>
                    <th className="px-5 py-4">الدور والصلاحية</th>
                    <th className="px-5 py-4">حالة الحساب</th>
                    <th className="px-5 py-4 text-center">إدارة</th>
                  </tr>
                </thead>
                <tbody className={`divide-y ${theme.divide}`}>
                  {filteredUsers.map((user, index) => {
                    const active = isUserActive(user.is_active);
                    const admin = Number(user.role_id) === 1;
                    const deleting = deletingId === user.id;
                    const self = Number(getStoredUser()?.id) === Number(user.id);
                    const canManage = !self && (!admin || Number(getStoredUser()?.role_id) === 1);

                    return (
                      <tr key={user.id} className={`group transition-colors duration-150 ${theme.bgHover}`}>
                        <td className="px-5 py-4 text-center">
                          <span className={`inline-flex h-8 min-w-8 items-center justify-center rounded-lg ${theme.bgBadge} px-2 text-xs font-bold tabular-nums ${theme.textSecondary}`}>
                            {String(index + 1).padStart(2)}
                          </span>
                        </td>
                        <td className="px-5 py-4">
                          <div className="flex min-w-[190px] items-center gap-3">
                            <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] text-sm font-extrabold ring-1 ring-inset ${appearanceClasses.accent} ${theme.avatarRing}`}>
                              {getInitials(user.full_name)}
                            </div>
                            <div className="min-w-0">
                              <p className={`truncate text-sm font-extrabold ${theme.textPrimary}`}>
                                {user.full_name || 'بدون اسم'}
                              </p>
                              <p className={`mt-1 text-[length:calc(var(--app-font-size)*10/14)] ${theme.textSecondary}`}>
                                معرف <span className="font-semibold tabular-nums">#{user.id}</span>
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="px-5 py-4">
                          <div className={`flex items-center gap-2 text-sm font-semibold ${theme.textCard}`}>
                            <span className={`flex h-7 w-7 items-center justify-center rounded-lg ${theme.bgBadge} ${theme.textSecondary}`}>
                              <UserRound className="h-3.5 w-3.5" />
                            </span>
                            <span dir="ltr" className={`text-[length:calc(var(--app-font-size)*13/14)] ${theme.textCard}`}>
                              {user.username || '—'}
                            </span>
                          </div>
                        </td>
                        <td className="px-5 py-4">
                          <span className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-[length:calc(var(--app-font-size)*11/14)] font-bold ${
                            admin
                              ? `${appearanceClasses.accentBorder} ${appearanceClasses.accent}`
                              : `${theme.borderCard} ${theme.info}`
                          }`}>
                            {admin ? <ShieldCheck className="h-3.5 w-3.5" /> : <UserCog className="h-3.5 w-3.5" />}
                            {admin ? 'مدير نظام' : 'كاشير'}
                          </span>
                        </td>
                        <td className="px-5 py-4">
                          <span className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-bold ${
                            active ? theme.success : `${theme.borderCard} ${theme.bgBadge} ${theme.textSecondary}`
                          }`}>
                            <span className="h-1.5 w-1.5 rounded-full bg-current" />
                            {active ? 'نشط' : 'متوقف'}
                          </span>
                        </td>
                       <td className="px-5 py-4">
  <div className="flex items-center justify-center gap-2">
    {/* زر إدارة الصلاحيات */}
{canManage && hasPermission('MANAGE_USER_PERMISSIONS') && (
  <button
    type="button"
    onClick={() => handleOpenPermissions(user)}
    title="إدارة الصلاحيات"
    className={`flex h-9 w-9 items-center justify-center rounded-xl border ${theme.borderCard} ${theme.bgCard} ${theme.textSecondary} transition ${appearanceClasses.accentHover} cursor-pointer`}
  >
    <ShieldCheck className="h-4 w-4" />
  </button>
)}

    {/* زر التعديل */}
{/* زر التعديل - يظهر فقط لمن يمتلك صلاحية EDIT_USERS */}
    {(canManage || (self && admin)) && hasPermission('EDIT_USERS') && (
      <button
        type="button"
        onClick={() => handleOpenModal(user)}
        title="تعديل"
        className={`flex h-9 w-9 items-center justify-center rounded-xl border ${theme.borderCard} ${theme.bgCard} ${theme.textSecondary} transition ${appearanceClasses.accentHover} cursor-pointer`}
      >
        <Edit3 className="h-4 w-4" />
      </button>
    )}

    {/* زر الحذف */}
    {canManage && hasPermission('DELETE_USERS') && (
    <button
      type="button"
      onClick={() => handleDelete(user.id)}
      disabled={deleting}
      title="حذف"
      className={`flex h-9 w-9 items-center justify-center rounded-xl border ${theme.borderCard} ${theme.bgCard} ${theme.textSecondary} transition ${theme.dangerHover} disabled:opacity-50 cursor-pointer`}
    >
      {deleting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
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

      {/* Add / Edit Modal */}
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
                  {editingUser ? <UserCog className="h-5 w-5" /> : <UserPlus className="h-5 w-5" />}
                </div>
                <div>
                  <h2 className={`text-base font-extrabold ${theme.textHeading}`}>
                    {editingUser ? 'تعديل بيانات المستخدم' : 'إضافة مستخدم جديد'}
                  </h2>
                  <p className={`mt-1 text-[length:calc(var(--app-font-size)*11/14)] ${theme.textSecondary}`}>
                    {editingUser ? 'حدّث بيانات الحساب والصلاحيات' : 'أدخل بيانات الحساب الجديد للنظام'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleCloseModal}
                disabled={saving}
                className={`rounded-lg p-2 ${theme.textSecondary} transition ${theme.bgHover} cursor-pointer`}
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-5 px-6 py-5">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className={`mb-2 block text-xs font-bold ${theme.textCard}`}>الاسم الكامل <span className={theme.textDanger}>*</span></label>
                  <input
                    type="text"
                    placeholder="مثال: أحمد علي"
                    value={formData.full_name}
                    onChange={(event) => setFormData({ ...formData, full_name: event.target.value })}
                    className={fieldClassName}
                  />
                </div>

                <div>
                  <label className={`mb-2 block text-xs font-bold ${theme.textCard}`}>اسم المستخدم (الدخول) <span className={theme.textDanger}>*</span></label>
                  <input
                    type="text"
                    dir="ltr"
                    placeholder="ahmed123"
                    value={formData.username}
                    onChange={(event) => setFormData({ ...formData, username: event.target.value })}
                    className={`${fieldClassName} text-left`}
                  />
                </div>

                <div>
                  <label className={`mb-2 flex items-center gap-1.5 text-xs font-bold ${theme.textCard}`}>
                    <KeyRound className={`h-3.5 w-3.5 ${theme.textSecondary}`} />
                    كلمة المرور {!editingUser && <span className={theme.textDanger}>*</span>}
                  </label>
                  <input
                    type="password" disabled={selfEdit || Boolean(editingUser) && Number(getStoredUser()?.role_id) !== 1}
                    placeholder={editingUser ? 'اتركها فارغة لعدم التغيير' : '••••••••'}
                    value={formData.password}
                    onChange={(event) => setFormData({ ...formData, password: event.target.value })}
                    className={fieldClassName}
                  />
                </div>

                <div>
                  <label className={`mb-2 block text-xs font-bold ${theme.textCard}`}>الدور والصلاحية</label>
                  <select
                    disabled={selfEdit || Number(getStoredUser()?.role_id) !== 1} value={formData.role_id}
                    onChange={(event) => setFormData({ ...formData, role_id: Number(event.target.value) })}
                    className={fieldClassName}
                  >
                    <option value={1}>مدير نظام</option>
                    <option value={2}>كاشير</option>
                  </select>
                </div>

                <div className="flex items-end">
                  <label className={`flex h-11 w-full cursor-pointer items-center gap-3 rounded-xl border ${theme.borderCard} ${theme.bgField} px-3.5 transition ${appearanceClasses.accentHover}`}>
                    <input
                      type="checkbox"
                      disabled={selfEdit} checked={formData.is_active}
                      onChange={(event) => setFormData({ ...formData, is_active: event.target.checked })}
                      className={`h-4 w-4 cursor-pointer ${appearanceClasses.checkbox}`}
                    />
                    <span className={`text-xs font-bold ${theme.textCard}`}>تفعيل الحساب</span>
                  </label>
                </div>
              </div>

              <div className={`flex flex-col-reverse gap-2 border-t ${theme.border} pt-4 sm:flex-row sm:justify-end`}>
                <button
                  type="button"
                  onClick={handleCloseModal}
                  disabled={saving}
                  className={`rounded-xl border ${theme.borderCard} ${theme.bgCard} px-5 py-2.5 text-xs font-bold ${theme.textCard} transition ${theme.bgHover} cursor-pointer`}
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className={`inline-flex items-center justify-center gap-2 rounded-xl ${appearanceClasses.button} px-6 py-2.5 text-xs font-bold shadow-md transition disabled:opacity-60 cursor-pointer`}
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
