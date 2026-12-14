import { apiRequest } from '../client';
import { API_ROUTES } from '../poroject';

export async function getCustomerStatement(customerId, { from = '', to = '' } = {}) {
  if (!customerId) {
    return null;
  }

  return apiRequest(API_ROUTES.customerStatement(customerId, { from, to }));
}
