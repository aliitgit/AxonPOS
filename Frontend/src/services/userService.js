import { apiRequest } from '../api/client';
import { API_ROUTES } from '../api/poroject';

// جلب كافة المستخدمين
export async function getUsers() {
  return apiRequest(API_ROUTES.users);
}

// إضافة مستخدم جديد
export async function createUser(userData) {
  return apiRequest(API_ROUTES.users, {
    method: 'POST',
    body: userData,
  });
}

// تعديل بيانات مستخدم
export async function updateUser(id, userData) {
  return apiRequest(API_ROUTES.userById(id), {
    method: 'PUT',
    body: userData,
  });
}

// حذف مستخدم (Soft Delete)
export async function deleteUser(id) {
  return apiRequest(API_ROUTES.userById(id), {
    method: 'DELETE',
  });
}