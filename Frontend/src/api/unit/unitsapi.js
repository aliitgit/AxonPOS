import { apiRequest } from '../client';
import { API_ROUTES } from '../poroject';

export const getUnits = async () => {
  try {
    const response = await apiRequest(API_ROUTES.units, { method: 'GET' });
    return response;
  } catch (error) {
    console.error('حدث خطأ أثناء جلب الوحدات:', error);
    throw error;
  }
};

export const createUnit = async (data) => {
  try {
    const response = await apiRequest(API_ROUTES.units, {
      method: 'POST',
      body: data,
    });
    return response;
  } catch (error) {
    console.error('حدث خطأ أثناء إضافة الوحدة:', error);
    throw error;
  }
};

export const updateUnit = async (id, data) => {
  try {
    const response = await apiRequest(`${API_ROUTES.units}?id=${id}`, {
      method: 'PUT',
      body: data,
    });
    return response;
  } catch (error) {
    console.error('حدث خطأ أثناء تحديث الوحدة:', error);
    throw error;
  }
};

export const deleteUnit = async (id) => {
  try {
    const response = await apiRequest(`${API_ROUTES.units}?id=${id}`, {
      method: 'DELETE',
    });
    return response;
  } catch (error) {
    console.error('حدث خطأ أثناء حذف الوحدة:', error);
    throw error;
  }
};