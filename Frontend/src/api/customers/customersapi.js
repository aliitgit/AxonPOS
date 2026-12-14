import { apiRequest } from '../client';
import { API_ROUTES } from '../poroject';

// جلب جميع الزبائن
export const getCustomers = async () => {
  try {
    return await apiRequest(API_ROUTES.customers, { method: 'GET' });
  } catch (error) {
    console.error('حدث خطأ أثناء جلب الزبائن:', error);
    throw error;
  }
};

// إضافة زبون جديد
export const createCustomer = async (data) => {
  try {
    return await apiRequest(API_ROUTES.customers, {
      method: 'POST',
      body: data,
    });
  } catch (error) {
    console.error('حدث خطأ أثناء إضافة الزبون:', error);
    throw error;
  }
};

// تحديث بيانات زبون
export const updateCustomer = async (id, data) => {
  try {
    return await apiRequest(`${API_ROUTES.customers}?id=${id}`, {
      method: 'PUT',
      body: data,
    });
  } catch (error) {
    console.error('حدث خطأ أثناء تحديث الزبون:', error);
    throw error;
  }
};

// حذف زبون (Soft Delete)
export const deleteCustomer = async (id) => {
  try {
    return await apiRequest(`${API_ROUTES.customers}?id=${id}`, {
      method: 'DELETE',
    });
  } catch (error) {
    console.error('حدث خطأ أثناء حذف الزبون:', error);
    throw error;
  }
};

// تحديث رصيد الزبون الفعلي / الافتتاحي
export const updateCustomerBalance = async (id, data) => {
  try {
    return await apiRequest(`${API_ROUTES.customers}/opening-balance?id=${id}`, {
      method: 'PUT',
      body: data,
    });
  } catch (error) {
    console.error('حدث خطأ أثناء تحديث رصيد الزبون:', error);
    throw error;
  }
};