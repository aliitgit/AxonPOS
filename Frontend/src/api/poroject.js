export function getApiBaseUrl() {
  if (import.meta.env.DEV || !window.require) return 'http://localhost:8080';
  return window.require('electron').ipcRenderer.invoke('backend-url');
}

export const API_ROUTES = {
  login: '/api/login',
  me: '/api/me',

  // Users
  users: '/api/users',                  // 👈 إضافة مسار جلب وإنشاء المستخدمين
  userById: (id) => `/api/users/${id}`, // 👈 إضافة مسار التعديل والحذف برقم المعرف


  // Permissions
  permissions: '/api/permissions', // 👈 إضافة مسار جلب الصلاحيات
  updateUserPermissions: '/api/user-permissions',



  // Categories
  categories: '/api/categories',


  // Suppliers
  suppliers: '/api/suppliers',

  // Units
  units: '/api/units',

  // في ملف poroject.js
 warehouses: '/api/warehouses',

 // في ملف poroject.js
userWarehouses: '/api/user-warehouses',

// Items
// Items & Packagings
  items: '/api/items',
  itemById: (id) => `/api/items?id=${id}`,
  itemBarcode: (barcode) => `/api/items/barcode?barcode=${barcode}`,

  

//customers
  customers: '/api/customers',
  customerBalance: '/api/customers/balance',
  customerStatement: (id, { from = '', to = '' } = {}) => {
    const params = new URLSearchParams();
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    const query = params.toString() ? `?${params.toString()}` : '';
    return `/api/customers/${encodeURIComponent(id)}/statement${query}`;
  },

  //Saher sales 
  sales: '/api/sales',
  saleById: (id) => `/api/sales/${id}`,
  customerBalance: '/api/customers/balance',


  // Receipt Vouchers
  receiptVouchers: '/api/receipt-vouchers',
  receiptVoucherById: (id) => `/api/receipt-vouchers/${encodeURIComponent(id)}`,


  // Sales Lists (قوائم البيع)
  salesLists: '/api/sales/lists',
  previousCustomerOrder: '/api/sales/previous-order',
  salesHistory: '/api/sales/history',
  salesListManage: '/api/sales/lists/manage',
};
