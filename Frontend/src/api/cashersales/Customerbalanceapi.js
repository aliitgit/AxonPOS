import { apiRequest } from '../client';
import { API_ROUTES } from '../poroject';

// رصيد حساب زبون (من دفتر الحساب). الزبون بدون حساب يرجع has_account=false
export async function getCustomerBalance(customerId) {
  const base = API_ROUTES.customerBalance ?? '/api/customers/balance';
  return apiRequest(`${base}?customer_id=${encodeURIComponent(customerId)}`);
}