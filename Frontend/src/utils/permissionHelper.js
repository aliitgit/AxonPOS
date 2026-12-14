import { getStoredUser } from '../api/session'; // تأكد من مطابقة مسار ملف الsession لديك

/**
 * دالة للتحقق مما إذا كان المستخدم الحالي يمتلك صلاحية معينة
 */
export function hasPermission(permissionCode) {
  const user = getStoredUser();
  if (!user) return false;

  // إذا كان مديراً (role_id == 1)، فهو يمتلك كل الصلاحيات تلقائياً
  if (Number(user.role_id) === 1) {
    return true;
  }

  // التحقق من وجود الصلاحية ضمن مصفوفة صلاحيات المستخدم في التوكن
  if (user.permissions && Array.isArray(user.permissions)) {
    return user.permissions.includes(permissionCode);
  }

  return false;
}