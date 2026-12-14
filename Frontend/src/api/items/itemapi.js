import { apiRequest } from '../client';
import { API_ROUTES } from '../poroject';

// جلب كافة المواد مع تعبئاتها
export async function getItems() {
  return apiRequest(API_ROUTES.items);
}

// إضافة مادة جديدة مع التعبئات الثلاث والأكواد
export async function createItem(itemData) {
  return apiRequest(API_ROUTES.items, {
    method: 'POST',
    body: itemData,
  });
}

// تعديل مادة
export async function updateItem(id, itemData) {
  return apiRequest(API_ROUTES.itemById(id), {
    method: 'PUT',
    body: itemData,
  });
}

// حذف مادة (Soft Delete)
export async function deleteItem(id) {
  return apiRequest(API_ROUTES.itemById(id), {
    method: 'DELETE',
  });
}

// البحث عن مادة عبر الباركود (مهم جداً لشاشة الـ POS)
export async function getItemByBarcode(barcode) {
  return apiRequest(API_ROUTES.itemBarcode(barcode));
}

// جلب مادة مفردة مع تفاصيلها وتعبئاتها لتعديلها
export async function getItemById(id) {
  return apiRequest(API_ROUTES.itemById(id)); // يعيد { success, item } مع packagings
}