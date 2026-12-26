import { getApiBaseUrl } from './poroject.js';
import { getToken, getStoredUser, clearStoredUser } from './session.js';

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
const inFlight = new Map();
let dataRevision = 0;
export const getDataRevision = () => dataRevision;

export async function apiRequest(path, { method = 'GET', body, headers = {} } = {}) {
  const payload = body === undefined ? undefined : JSON.stringify(body);
  const token = getToken();
  const financial = /^(POST|PUT|PATCH|DELETE)$/.test(method)
    && /^\/api\/(?:sales|receipt-vouchers|customers\/\d+\/opening-balance)(?:[/?]|$)/.test(path);
  if (!financial) {
    const result = await send(path, method, payload, headers, token);
    const key = /^\/api\/(items|customers)(?:\?|$)/.exec(path)?.[1];
    if (method !== 'GET' || !key || !result?.next_cursor || /[?&]cursor=/.test(path)) return result;
    const seen = new Set();
    while (result.next_cursor) {
      const cursor = result.next_cursor;
      if (seen.has(cursor) || !Number.isSafeInteger(cursor) || getToken() !== token)
        throw new ApiError('تعذر استكمال تحميل البيانات.', 409, null);
      seen.add(cursor);
      const page = await send(path + (path.includes('?') ? '&' : '?') + 'cursor=' + cursor, method, payload, headers, token);
      result[key].push(...page[key]);
      result.next_cursor = page.next_cursor;
    }
    return result;
  }

  // Persist only a digest and random request ID. A lost response must not turn
  // the same sale into a second transaction, even after restarting Electron.
  const raw = JSON.stringify([getStoredUser()?.id, method, path, payload]);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw));
  const key = 'axon:pending:' + Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
  if (inFlight.has(key)) return inFlight.get(key);
  const previous = localStorage.getItem(key);
  if (previous === 'confirmed' && !window.confirm('تم تسجيل عملية مطابقة مسبقاً. هل راجعت السجل وتريد تسجيل عملية جديدة؟')) {
    throw new ApiError('لم يتم تكرار العملية', 409, null);
  }
  const id = previous && previous !== 'confirmed' ? previous : crypto.randomUUID();
  localStorage.setItem(key, id);
  const pending = send(path, method, payload, { ...headers, 'Idempotency-Key': id }, token);
  inFlight.set(key, pending);
  try {
    const result = await pending;
    localStorage.removeItem(key);
    return result;
  } catch (err) {
    if (err.data?.code === 'OPERATION_EXISTS') localStorage.setItem(key, 'confirmed');
    else if (!previous && err.status >= 400 && err.status < 500) localStorage.removeItem(key);
    throw err;
  } finally {
    inFlight.delete(key);
  }
}

async function send(path, method, payload, headers, token) {
  let response;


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
      body: payload,
      redirect: 'error',
      signal: AbortSignal.timeout(path.includes('/settings/') ? 920000 : 70000),
    });
  } catch {
    throw new ApiError('تعذر الاتصال بالسيرفر الرئيسي، تأكد من تشغيل الباك إند.', 0, null);
  }

  let data = null;
  try {
    if (response.status !== 204) data = await response.json();
  } catch {
    if (response.ok) throw new ApiError('تعذر تأكيد العملية. تحقق من السجل قبل إعادة المحاولة.', 0, null);
  }

  if (!response.ok) {
    // 401 مع وجود توكن = انتهت صلاحية الـ JWT أو صار غير صالح
    // (عند فشل تسجيل الدخول نفسه لا يوجد توكن، فلا نلمس شيئاً)
    if (response.status === 401 && token && token === getToken()) {
      clearStoredUser();
      window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
    }

    const errorMsg = data?.message || data?.error || data?.err || response.statusText || 'حدث خطأ غير متوقع';
    throw new ApiError(errorMsg, response.status, data);
  }

  if (method !== 'GET' && /^\/api\/(?:items|customers|categories|units|suppliers|warehouses|sales|receipt-vouchers|warehouse)(?:[/?]|$)/.test(path)) {
    dataRevision++;
  }
  return data;
}
