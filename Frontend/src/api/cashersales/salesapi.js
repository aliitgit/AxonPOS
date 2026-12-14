import { apiRequest } from '../client';
import { API_ROUTES } from '../poroject';

export async function getSales({ limit = 20, offset = 0 } = {}) {
  const separator = String(API_ROUTES.sales).includes('?') ? '&' : '?';
  return apiRequest(`${API_ROUTES.sales}${separator}limit=${limit}&offset=${offset}`);
}

export async function createSale(saleData) {
  return apiRequest(API_ROUTES.sales, {
    method: 'POST',
    body: saleData,
  });
}

export async function getSaleById(id) {
  return apiRequest(API_ROUTES.saleById(id));
}

export async function deleteSale(id) {
  return apiRequest(API_ROUTES.saleById(id), {
    method: 'DELETE',
  });
}

export async function updateSale(id, saleData) {
  return apiRequest(API_ROUTES.saleById(id), {
    method: 'PUT',
    body: saleData,
  });
}