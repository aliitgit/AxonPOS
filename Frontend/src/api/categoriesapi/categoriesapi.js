import { apiRequest } from '../client';
import { API_ROUTES } from '../poroject';

// جلب جميع الأصناف
export const getCategories = async () => {
  try {
    const response = await apiRequest(API_ROUTES.categories, { method: 'GET' });
    return response;
  } catch (error) {
    console.error('حدث خطأ أثناء جلب الأصناف:', error);
    throw error;
  }
};

// إضافة صنف جديد
export const createCategory = async (data) => {
  try {
    const response = await apiRequest(API_ROUTES.categories, {
      method: 'POST',
      body: data,
    });
    return response;
  } catch (error) {
    console.error('حدث خطأ أثناء إضافة الصنف:', error);
    throw error;
  }
};

// تحديث صنف موجود
export const updateCategory = async (id, data) => {
  try {
    const response = await apiRequest(`${API_ROUTES.categories}?id=${id}`, {
      method: 'PUT',
      body: data,
    });
    return response;
  } catch (error) {
    console.error('حدث خطأ أثناء تحديث الصنف:', error);
    throw error;
  }
};

// حذف صنف (Soft Delete)
export const deleteCategory = async (id) => {
  try {
    const response = await apiRequest(`${API_ROUTES.categories}?id=${id}`, {
      method: 'DELETE',
    });
    return response;
  } catch (error) {
    console.error('حدث خطأ أثناء حذف الصنف:', error);
    throw error;
  }
};