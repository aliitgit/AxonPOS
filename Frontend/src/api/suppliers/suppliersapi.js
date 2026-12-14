import { apiRequest } from '../client';
import { API_ROUTES } from '../poroject';

export const getSuppliers = async () => {
  try {
    const response = await apiRequest(API_ROUTES.suppliers, { method: 'GET' });
    return response;
  } catch (error) {
    console.error('حدث خطأ أثناء جلب الموردين:', error);
    throw error;
  }
};

export const createSupplier = async (data) => {
  try {
    const response = await apiRequest(API_ROUTES.suppliers, {
      method: 'POST',
      body: data,
    });
    return response;
  } catch (error) {
    console.error('حدث خطأ أثناء إضافة المورد:', error);
    throw error;
  }
};

export const updateSupplier = async (id, data) => {
  try {
    const response = await apiRequest(`${API_ROUTES.suppliers}?id=${id}`, {
      method: 'PUT',
      body: data,
    });
    return response;
  } catch (error) {
    console.error('حدث خطأ أثناء تحديث المورد:', error);
    throw error;
  }
};

export const deleteSupplier = async (id) => {
  try {
    const response = await apiRequest(`${API_ROUTES.suppliers}?id=${id}`, {
      method: 'DELETE',
    });
    return response;
  } catch (error) {
    console.error('حدث خطأ أثناء حذف المورد:', error);
    throw error;
  }
};