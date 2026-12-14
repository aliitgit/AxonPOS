import { apiRequest } from '../../services/client'; // أو حسب مسار ملف الـ client عندك
import { API_ROUTES } from '../../services/poroject';

// جلب جميع المستخدمين
export async function fetchUsers() {
  return apiRequest(API_ROUTES.users);
}

// إضافة مستخدم جديد
export async function addUser(userData) {
  return apiRequest(API_ROUTES.users, {
    method: 'POST',
    body: userData,
  });
}

// تعديل بيانات مستخدم
export async function editUser(id, userData) {
  return apiRequest(`${API_ROUTES.users}/${id}`, {
    method: 'PUT',
    body: userData,
  });
}

// حذف مستخدم (Soft Delete)
export async function removeUser(id) {
  return apiRequest(`${API_ROUTES.users}/${id}`, {
    method: 'DELETE',
  });
}