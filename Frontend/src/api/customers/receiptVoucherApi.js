import { apiRequest } from '../client';
import { API_ROUTES } from '../poroject';

const BASE_ROUTE = API_ROUTES.receiptVouchers ?? '/api/receipt-vouchers';
const BY_ID_ROUTE =
  typeof API_ROUTES.receiptVoucherById === 'function'
    ? API_ROUTES.receiptVoucherById
    : (id) => `${BASE_ROUTE}/${encodeURIComponent(id)}`;

// جلب سندات القبض الكلية أو الخاصة بزبون معين مع الفلاتر
export async function getReceiptVouchers({
  customerId = '',
  collectedBy = '',
  from = '',
  to = '',
  includeCancelled = false,
} = {}) {
  const params = new URLSearchParams();
  if (customerId) params.set('customer_id', String(customerId));
  if (collectedBy) params.set('collected_by', String(collectedBy));
  if (from) params.set('from', from);
  if (to) params.set('to', to);
  if (includeCancelled) params.set('include_cancelled', '1');

  const query = params.toString() ? `?${params.toString()}` : '';
  return apiRequest(`${BASE_ROUTE}${query}`);
}

// إنشاء وحفظ سند قبض جديد
export async function createReceiptVoucher(payload) {
  return apiRequest(BASE_ROUTE, {
    method: 'POST',
    body: payload,
  });
}

// إلغاء سند قبض مع عكس أثره المالي في دفتر الحساب
export async function cancelReceiptVoucher(voucherId, reason = '') {
  return apiRequest(BY_ID_ROUTE(voucherId), {
    method: 'DELETE',
    body: reason ? { reason } : {},
  });
}

// تعديل سند قبض وتسوية أثره المالي
export async function updateReceiptVoucher(voucherId, payload) {
  return apiRequest(BY_ID_ROUTE(voucherId), {
    method: 'PUT',
    body: payload,
  });
}