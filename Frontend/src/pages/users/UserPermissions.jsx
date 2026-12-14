import React, { useState, useEffect } from 'react';
import { 
  ShieldCheck, 
  Save, 
  ArrowRight, 
  CheckSquare, 
  Square, 
  Loader2,
  AlertCircle,
  UserCog,
  Warehouse
} from 'lucide-react';
import { getPermissions, updateUserPermissions, getUserPermissions } from '../../api/permissions/permissionsapi';
import { getUserWarehouses, updateUserWarehouses } from '../../api/warehouses/userwarehousesapi';
import { useTheme } from '../constants/ThemeContext';
import { appearanceClasses } from '../constants/theme';

export default function UserPermissions({ user, onClose, onSaveSuccess }) {
  const { theme, currentThemeKey } = useTheme();
  // حالة هل المستخدم مدير نظام أم لا
  const [isAdmin, setIsAdmin] = useState(Number(user?.role_id) === 1);
  // حالة الصلاحيات المحددة للمستخدم
  const [selectedPermissions, setSelectedPermissions] = useState([]);
  const [permissionsList, setPermissionsList] = useState([]);

  // حالات صلاحيات المخازن
  const [warehousesList, setWarehousesList] = useState([]);
  const [selectedWarehouses, setSelectedWarehouses] = useState([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  // جلب الصلاحيات العامة والمخازن وصلاحيات المستخدم عند فتح التاب
  useEffect(() => {
    const fetchData = async () => {
      try {
        setLoading(true);
        setError(null);

        // 1. جلب كافة صلاحيات النظام العامة
        const res = await getPermissions();
        let allPerms = [];
        if (res && res.permissions) {
          allPerms = res.permissions;
        } else if (Array.isArray(res)) {
          allPerms = res;
        }
        setPermissionsList(allPerms);

        // 2. جلب جميع المخازن وحالة وصول المستخدم إليها
        const whRes = await getUserWarehouses(user.id);
        let allWarehouses = [];
        if (whRes && whRes.warehouses) {
          allWarehouses = whRes.warehouses;
        } else if (Array.isArray(whRes)) {
          allWarehouses = whRes;
        }
        setWarehousesList(allWarehouses);

        const isUserAdmin = Number(user?.role_id) === 1;
        setIsAdmin(isUserAdmin);

        if (isUserAdmin) {
          // إذا كان مديراً، تفعيل كافة الصلاحيات وكل المخازن تلقائياً
          setSelectedPermissions(allPerms.map(p => p.code));
          setSelectedWarehouses(allWarehouses.map(w => w.warehouse_id));
        } else {
          // إذا لم يكن مديراً، جلب صلاحياته الخاصة بالنظام
          const userPermsRes = await getUserPermissions(user.id);
          if (userPermsRes && userPermsRes.permissions) {
            setSelectedPermissions(userPermsRes.permissions);
          } else {
            setSelectedPermissions([]);
          }

          // جلب المخازن التي يمتلك صلاحية الوصول إليها فقط
          const activeWhs = allWarehouses.filter(w => w.has_access).map(w => w.warehouse_id);
          setSelectedWarehouses(activeWhs);
        }

      } catch (err) {
        console.error('فشل جلب البيانات:', err);
        setError('تعذر تحميل قائمة الصلاحيات والمخازن من الخادم.');
      } finally {
        setLoading(false);
      }
    };

    if (user?.id) {
      fetchData();
    }
  }, [user]);

  // التعامل مع خيار "تعيين مدير"
  const handleToggleAdmin = (e) => {
    const checked = e.target.checked;
    setIsAdmin(checked);

    if (checked) {
      // إذا تم تفعيل خيار المدير، نحدد كل الصلاحيات وكل المخازن تلقائياً
      const allCodes = permissionsList.map(p => p.code);
      setSelectedPermissions(allCodes);
      const allWhIds = warehousesList.map(w => w.warehouse_id);
      setSelectedWarehouses(allWhIds);
    } else {
      setSelectedPermissions([]);
      setSelectedWarehouses([]);
    }
  };

  // تبديل اختيار صلاحية محددة للنظام
  const togglePermission = (code) => {
    if (isAdmin) {
      setIsAdmin(false); // إلغاء خيار المدير الكلي عند التعديل اليدوي
    }

    setSelectedPermissions(prev => 
      prev.includes(code)
        ? prev.filter(c => c !== code)
        : [...prev, code]
    );
  };

  // تبديل اختيار مخزن محدد
  const toggleWarehouse = (warehouseId) => {
    if (isAdmin) {
      setIsAdmin(false); // إلغاء خيار المدير الكلي عند التعديل اليدوي
    }

    setSelectedWarehouses(prev => 
      prev.includes(warehouseId)
        ? prev.filter(id => id !== warehouseId)
        : [...prev, warehouseId]
    );
  };

  // تحديد أو إلغاء تحديد كل الصلاحيات يدوياً
  const toggleAllPermissions = () => {
    const allCodes = permissionsList.map(p => p.code);
    const isAllSelected = allCodes.length > 0 && allCodes.every(c => selectedPermissions.includes(c));

    if (isAllSelected) {
      setSelectedPermissions([]);
      setIsAdmin(false);
    } else {
      setSelectedPermissions(allCodes);
    }
  };

  // تحديد أو إلغاء تحديد كل المخازن يدوياً
  const toggleAllWarehouses = () => {
    const allWhIds = warehousesList.map(w => w.warehouse_id);
    const isAllSelected = allWhIds.length > 0 && allWhIds.every(id => selectedWarehouses.includes(id));

    if (isAllSelected) {
      setSelectedWarehouses([]);
    } else {
      setSelectedWarehouses(allWhIds);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const payloadPermissions = {
        userId: user?.id,
        role_id: isAdmin ? 1 : 2, 
        permissions: selectedPermissions
      };

      const payloadWarehouses = {
        user_id: user?.id,
        warehouse_ids: selectedWarehouses
      };

      console.log('إرسال بيانات الحفظ للـ Backend:', { payloadPermissions, payloadWarehouses });
      
      // حفظ صلاحيات النظام ودور المستخدم وحفظ صلاحيات المخازن معاً
      await updateUserPermissions(payloadPermissions);
      await updateUserWarehouses(payloadWarehouses);

      if (onSaveSuccess) {
        onSaveSuccess(`تم تحديث صلاحيات ودور المستخدم ${user?.full_name || user?.username} بنجاح`);
      }
    } catch (err) {
      console.error(err);
      alert('حدث خطأ أثناء حفظ الصلاحيات، يرجى المحاولة مرة أخرى.');
    } finally {
      setSaving(false);
    }
  };

  const isAllPermissionsSelected = permissionsList.length > 0 && permissionsList.every(p => selectedPermissions.includes(p.code));
  const isAllWarehousesSelected = warehousesList.length > 0 && warehousesList.every(w => selectedWarehouses.includes(w.warehouse_id));
  const unselectedClasses = `${theme.bgField} ${theme.borderCard} ${theme.textCard} ${theme.bgHover}`;

  return (
    <div
      className={`themed-page relative w-full ${theme.bgMain} p-3 ${theme.textPrimary}`}
      style={{ colorScheme: currentThemeKey }}
      dir="rtl"
    >
      <div className="w-full space-y-4">
        
        {/* Header الصفحة */}
        <section className={`flex flex-col gap-4 rounded-[22px] border ${theme.borderCard} ${theme.bgCard} p-4 sm:p-5 shadow-[0_8px_28px_rgba(31,55,83,0.05)] sm:flex-row sm:items-center sm:justify-between`}>
          <div className="flex items-center gap-4">
            <div className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${appearanceClasses.accent}`}>
              <ShieldCheck className="h-6 w-6" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className={`text-lg font-extrabold ${theme.textHeading}`}>
                  صلاحيات المستخدم: <span className={appearanceClasses.accentText}>{user?.full_name || user?.username}</span>
                </h1>
                <span className={`rounded-full border ${appearanceClasses.accentBorder} ${appearanceClasses.accent} px-2.5 py-0.5 text-[length:calc(var(--app-font-size)*10/14)] font-bold`}>
                  {isAdmin ? 'مدير نظام' : 'مستخدم / كاشير'}
                </span>
              </div>
              <p className={`text-xs ${theme.textSecondary} mt-0.5`}>
                تحديد وإدارة مستويات الوصول والوظائف والمخازن المسموح بها لهذا الحساب[cite: 4].
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 self-end sm:self-auto">
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className={`inline-flex items-center gap-1.5 rounded-xl border ${theme.borderCard} ${theme.bgCard} px-4 py-2.5 text-xs font-bold ${theme.textCard} ${theme.bgHover} transition cursor-pointer`}
              >
                <ArrowRight className="h-4 w-4" />
                إغلاق التاب
              </button>
            )}

            <button
              type="button"
              onClick={handleSave}
              disabled={saving || loading}
              className={`inline-flex items-center gap-2 rounded-xl ${appearanceClasses.button} px-5 py-2.5 text-xs font-bold shadow-md transition cursor-pointer disabled:opacity-50`}
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              {saving ? 'جارٍ الحفظ...' : 'حفظ الصلاحيات'}
            </button>
          </div>
        </section>

        {/* زر تعيين مدير النظام السريع */}
        <div className={`flex items-center justify-between gap-3 rounded-[20px] border p-4 ${appearanceClasses.accentBorder} ${appearanceClasses.accent}`}>
          <div className="flex items-center gap-3">
            <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${appearanceClasses.accent} shadow-sm`}>
              <UserCog className="h-5 w-5" />
            </div>
            <div>
              <h4 className={`text-xs font-extrabold ${theme.textHeading}`}>منح صلاحيات المدير الكاملة</h4>
              <p className={`text-[length:calc(var(--app-font-size)*11/14)] ${appearanceClasses.accentText} mt-0.5`}>تفعيل هذا الخيار يجعل المستخدم مديراً للنظام ويمنحه كافة الصلاحيات وصلاحيات جميع المخازن تلقائياً.</p>
            </div>
          </div>
          
          <label className="relative inline-flex shrink-0 cursor-pointer items-center">
            <input 
              type="checkbox" 
              checked={isAdmin} 
              onChange={handleToggleAdmin}
              aria-label="منح صلاحيات المدير الكاملة"
              className="sr-only peer" 
            />
            <div className={`h-6 w-11 rounded-full ${theme.divider} ${appearanceClasses.switchTrack} after:absolute after:top-0.5 after:left-0.5 after:h-5 after:w-5 after:rounded-full after:bg-white after:transition-transform after:content-[''] peer-checked:after:translate-x-full`} />
          </label>
        </div>

        {/* حالة التحميل */}
        {loading && (
          <div className={`flex flex-col items-center justify-center py-16 ${theme.bgCard} rounded-[20px] border ${theme.borderCard}`}>
            <Loader2 className={`h-8 w-8 animate-spin ${appearanceClasses.accentText} mb-2`} />
            <p className={`text-xs font-bold ${theme.textSecondary}`}>جاري جلب الصلاحيات والمخازن من قاعدة البيانات...</p>
          </div>
        )}

        {/* حالة الخطأ */}
        {error && !loading && (
          <div className={`flex items-center gap-3 p-4 border ${theme.danger} rounded-[20px] text-xs font-bold`}>
            <AlertCircle className="h-5 w-5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {!loading && !error && (
          <div className="space-y-4">
            
            {/* قسم صلاحيات المخازن الجديد */}
            <div className={`rounded-[20px] border ${theme.borderCard} ${theme.bgCard} p-5 shadow-sm`}>
              <div className={`flex items-center justify-between border-b ${theme.border} pb-4 mb-4`}>
                <h3 className={`text-sm font-extrabold ${theme.textPrimary} flex items-center gap-2`}>
                  <Warehouse className={`h-4 w-4 ${appearanceClasses.accentText}`} />
                  صلاحيات المخازن المتاحة ({warehousesList.length})
                </h3>
                <button
                  type="button"
                  onClick={toggleAllWarehouses}
                  className={`text-xs font-bold ${appearanceClasses.accentText} hover:underline transition cursor-pointer`}
                >
                  {isAllWarehousesSelected ? 'إلغاء تحديد كل المخازن' : 'تحديد كل المخازن'}
                </button>
              </div>

              {warehousesList.length === 0 ? (
                <p className={`text-xs ${theme.textSecondary} py-4 text-center`}>لا توجد مخازن مضافة في النظام حالياً.</p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {warehousesList.map((wh) => {
                    const isChecked = selectedWarehouses.includes(wh.warehouse_id);
                    return (
                      <div
                        key={wh.warehouse_id}
                        onClick={() => toggleWarehouse(wh.warehouse_id)}
                        className={`flex items-center justify-between p-3.5 rounded-xl border transition cursor-pointer select-none ${
                          isChecked ? appearanceClasses.selected : unselectedClasses
                        }`}
                      >
                        <div className="flex flex-col gap-0.5">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-bold">{wh.warehouse_name}</span>
                            {wh.is_main && (
                              <span className={`rounded-full ${appearanceClasses.accent} text-[length:calc(var(--app-font-size)*9/14)] px-2 py-0.5 font-bold`}>رئيسي</span>
                            )}
                          </div>
                          <span className={`text-[length:calc(var(--app-font-size)*10/14)] ${theme.textSecondary}`}>كود: {wh.code || 'بدون كود'}</span>
                        </div>
                        {isChecked ? (
                          <CheckSquare className={`h-5 w-5 ${appearanceClasses.accentText} shrink-0`} />
                        ) : (
                          <Square className={`h-5 w-5 ${theme.textSecondary} shrink-0`} />
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* شبكة صلاحيات النظام العامة */}
            <div className={`rounded-[20px] border ${theme.borderCard} ${theme.bgCard} p-5 shadow-sm`}>
              <div className={`flex items-center justify-between border-b ${theme.border} pb-4 mb-4`}>
                <h3 className={`text-sm font-extrabold ${theme.textPrimary} flex items-center gap-2`}>
                  <ShieldCheck className={`h-4 w-4 ${appearanceClasses.accentText}`} />
                  الصلاحيات العامة المتاحة في النظام ({permissionsList.length})
                </h3>
                <button
                  type="button"
                  onClick={toggleAllPermissions}
                  className={`text-xs font-bold ${appearanceClasses.accentText} hover:underline transition cursor-pointer`}
                >
                  {isAllPermissionsSelected ? 'إلغاء تحديد الكل' : 'تحديد الكل'}
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {permissionsList.map((perm) => {
                  const isChecked = selectedPermissions.includes(perm.code);
                  return (
                    <div
                      key={perm.id}
                      onClick={() => togglePermission(perm.code)}
                      className={`flex items-center justify-between p-3.5 rounded-xl border transition cursor-pointer select-none ${
                        isChecked ? appearanceClasses.selected : unselectedClasses
                      }`}
                    >
                      <div className="flex flex-col gap-0.5">
                        <span className="text-xs font-bold">{perm.description || perm.code}</span>
                        <span className={`text-[length:calc(var(--app-font-size)*10/14)] ${theme.textSecondary}`}>{perm.code}</span>
                      </div>
                      {isChecked ? (
                        <CheckSquare className={`h-5 w-5 ${appearanceClasses.accentText} shrink-0`} />
                      ) : (
                        <Square className={`h-5 w-5 ${theme.textSecondary} shrink-0`} />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

          </div>
        )}

      </div>
    </div>
  );
}
