import { apiRequest } from './client';
import { API_ROUTES } from './poroject';
import { setToken, setStoredUser, clearStoredUser } from './session';

export async function login(username, password) {
  const data = await apiRequest(API_ROUTES.login, {
    method: 'POST',
    body: { username, password },
  });

  if (data?.success !== true || !data.token || !data.user) {
    throw new Error(data?.message || 'فشل تسجيل الدخول');
  }

  // 🔑 حفظ توكن JWT وبيانات المستخدم (الدور داخل user.role_name)
  setToken(data.token);
  setStoredUser(data.user);

  return data.user;
}

export async function logout() {
  const revoke = apiRequest('/api/logout', { method: 'POST' });
  clearStoredUser();
  try { await revoke; } catch { /* Local session is already gone if offline. */ }
}
