import { apiRequest } from '../client';
import { API_ROUTES } from '../poroject';

export async function createSalesList(payload) {
  return apiRequest(API_ROUTES.salesLists, {
    method: 'POST',
    body: payload,
  });
}

export async function getPreviousCustomerOrder({ customerId = '', customerName = '', customerPhone = '' } = {}) {
  const params = new URLSearchParams();
  if (customerId) params.set('customer_id', String(customerId));
  if (customerName) params.set('customer_name', customerName);
  if (customerPhone) params.set('customer_phone', customerPhone);
  const qs = params.toString() ? `?${params.toString()}` : '';
  return apiRequest(`${API_ROUTES.previousCustomerOrder}${qs}`, {
    method: 'GET',
  });
}

export async function getUnifiedSalesHistory({ includePos = true } = {}) {
  const qs = includePos ? '?include_pos=1' : '?include_pos=0';
  return apiRequest(`${API_ROUTES.salesHistory}${qs}`, {
    method: 'GET',
  });
}
// Reuse the existing authenticated route; the updated handler accepts sale_id.
export async function getSalesListById(saleId) {
  const id = Number(saleId);
  if (!Number.isSafeInteger(id) || id <= 0) throw new Error('معرف القائمة غير صالح.');
  const qs = new URLSearchParams({ sale_id: String(id) });
  return apiRequest(`${API_ROUTES.previousCustomerOrder}?${qs}`, { method: 'GET' });
}

// ===== إدارة قائمة البيع المحفوظة (تفاصيل / تعديل في مكانها / حذف مع تسوية) =====
const manageUrl = (id) => {
  const n = Number(id);
  if (!Number.isSafeInteger(n) || n <= 0) throw new Error('معرف القائمة غير صالح.');
  const base = API_ROUTES.salesListManage ?? '/api/sales/lists/manage';
  return `${base}?id=${n}`;
};

// تفاصيل القائمة مع مخزن كل سطر وأثرها الحالي على حساب الزبون
export async function getSalesListDetail(saleId) {
  return apiRequest(manageUrl(saleId), { method: 'GET' });
}

export async function updateSalesList(saleId, payload) {
  return apiRequest(manageUrl(saleId), { method: 'PUT', body: payload });
}

// حذف ناعم (is_deleted=1) + إرجاع المخزون + إسقاط الدين من حساب الزبون
export async function deleteSalesList(saleId) {
  return apiRequest(manageUrl(saleId), { method: 'DELETE' });
}