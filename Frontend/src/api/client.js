import { getApiBaseUrl } from './poroject';
import { getToken, clearStoredUser } from './session';

// حدث يُطلق عند انتهاء الجلسة (401) ليعرف التطبيق أنه يجب العودة لشاشة الدخول
export const UNAUTHORIZED_EVENT = 'auth:unauthorized';

/**
 * كلاس مخصص لأخطاء الـ API مع الاحتفاظ بالحالة والبيانات القادمة من السيرفر.
 */
export class ApiError extends Error {
  constructor(message, status, data) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
  }
}

/**
 * دالة عامة لأي طلب API بالمشروع.
 * كل الطلبات تمر من هنا:
 * - يضيف توكن JWT تلقائياً بترويسة Authorization
 * - معالجة موحدة لانتهاء الجلسة (401)
 */
export async function apiRequest(path, { method = 'GET', body, headers = {} } = {}) {
  let response;

  // التوكن المحفوظ عند تسجيل الدخول
  const token = getToken();

  try {
    const apiBaseUrl = await getApiBaseUrl();
    if (!apiBaseUrl) throw new Error('Axon POS backend is unavailable');
    response = await fetch(`${apiBaseUrl}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (networkError) {
    throw new ApiError('تعذر الاتصال بالسيرفر الرئيسي، تأكد من تشغيل الباك إند.', 0, null);
  }

  let data = null;
  try {
    data = await response.json();
  } catch {
    // الاستجابة موجودة بس مو JSON صالح، نكمل بـ data = null
  }

  if (!response.ok) {
    if (response.status === 423 && data?.code === 'LICENSE_REQUIRED') {
      window.dispatchEvent(new Event('axon:license-required'));
    }
    // 401 مع وجود توكن = انتهت صلاحية الـ JWT أو صار غير صالح
    // (عند فشل تسجيل الدخول نفسه لا يوجد توكن، فلا نلمس شيئاً)
    if (response.status === 401 && token) {
      clearStoredUser();
      window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
    }

    const errorMsg = data?.message || data?.error || data?.err || response.statusText || 'حدث خطأ غير متوقع';
    throw new ApiError(errorMsg, response.status, data);
  }

  return data;
}
