import { apiRequest } from '../client';
import { API_ROUTES } from '../poroject';

// جلب قائمة المخازن وحالة صلاحية الوصول للمستخدم المحدد
export const getUserWarehouses = async (userId) => {
  try {
    const response = await apiRequest(`${API_ROUTES.userWarehouses}?user_id=${userId}`, {
      method: 'GET',
    });
    return response;
  } catch (error) {
    console.error('حدث خطأ أثناء جلب صلاحيات مخازن المستخدم:', error);
    throw error;
  }
};

// تحديث وحفظ صلاحيات المخازن للمستخدم (إرسال الـ user_id ومصفوفة الـ warehouse_ids المسموحة)
export const updateUserWarehouses = async (data) => {
  try {
    const response = await apiRequest(API_ROUTES.userWarehouses, {
      method: 'POST',
      body: data,
    });
    return response;
  } catch (error) {
    console.error('حدث خطأ أثناء تحديث صلاحيات مخازن المستخدم:', error);
    throw error;
  }
};