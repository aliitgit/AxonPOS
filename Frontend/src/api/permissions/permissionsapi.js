import { apiRequest } from '../client';
import { API_ROUTES } from '../poroject';

// جلب جميع الصلاحيات
export const getPermissions = async () => {
  try {
    const response = await apiRequest(API_ROUTES.permissions, { method: 'GET' });
    return response;
  } catch (error) {
    console.error('حدث خطأ أثناء جلب الصلاحيات:', error);
    throw error;
  }
};

// حفظ أو تحديث صلاحيات ودور المستخدم
export const updateUserPermissions = async (data) => {
  try {
    // 👈 التعديل الصحيح: تمرير الكائن الذي يحتوي على الـ method والـ body
    const response = await apiRequest(API_ROUTES.updateUserPermissions, {
      method: 'PUT',
      body: data,
    });
    return response;
  } catch (error) {
    console.error('حدث خطأ أثناء حفظ صلاحيات المستخدم:', error);
    throw error;
  }
};

// جلب صلاحيات مستخدم محدد
export const getUserPermissions = async (userId) => {
  try {
    const response = await apiRequest(`${API_ROUTES.updateUserPermissions}?userId=${userId}`, { method: 'GET' });
    return response;
  } catch (error) {
    console.error('حدث خطأ أثناء جلب صلاحيات المستخدم:', error);
    throw error;
  }
};