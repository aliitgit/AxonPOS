import { apiRequest } from '../client';
import { API_ROUTES } from '../poroject';

export const getWarehouses = async () => {
  try {
    const response = await apiRequest(API_ROUTES.warehouses, { method: 'GET' });
    return response;
  } catch (error) {
    console.error('حدث خطأ أثناء جلب المخازن:', error);
    throw error;
  }
};

export const createWarehouse = async (data) => {
  try {
    const response = await apiRequest(API_ROUTES.warehouses, {
      method: 'POST',
      body: data,
    });
    return response;
  } catch (error) {
    console.error('حدث خطأ أثناء إضافة المخزن:', error);
    throw error;
  }
};

export const updateWarehouse = async (id, data) => {
  try {
    const response = await apiRequest(`${API_ROUTES.warehouses}?id=${id}`, {
      method: 'PUT',
      body: data,
    });
    return response;
  } catch (error) {
    console.error('حدث خطأ أثناء تحديث المخزن:', error);
    throw error;
  }
};

export const deleteWarehouse = async (id) => {
  try {
    const response = await apiRequest(`${API_ROUTES.warehouses}?id=${id}`, {
      method: 'DELETE',
    });
    return response;
  } catch (error) {
    console.error('حدث خطأ أثناء حذف المخزن:', error);
    throw error;
  }
};