import { hasPermission } from '../../utils/permissionHelper';
import { 
  Home, 
  ShoppingCart, 
  Receipt, 
  Layers, 
  MapPin, 
  Package, 
  FileText, 
  BarChart3, 
  Users, 
  UserCheck, 
  Warehouse,
  Boxes,
  Settings,
  ClipboardCheck
} from 'lucide-react';

export const NAV_ITEMS = [
  { id: 'home', title: 'الرئيسية', shortcut: 'F1', path: '/', icon: Home },
  { id: 'pos', title: 'الكاشير', shortcut: 'F2', path: '/pos', icon: ShoppingCart,permission: 'VIEW_POS' },
{
  id: 'warehouse',
  title: 'المخازن',
  shortcut: 'F2',
  path: '/warehouse',
  defaultChildPath: '/warehouse',
  icon: Warehouse,

  children: [
    {
      id: 'warehouse', permission: 'VIEW_WAREHOUSES',
      title: 'عرض الكل',
      path: '/warehouse',
      icon: Warehouse,
    },
    {
      id: 'warehouse-count',
      title: 'جرد مخزني',
      shortcut: 'F3',
      path: '/warehouse/count',
      icon: ClipboardCheck,
      permission: 'STOCK_COUNT',
    },
  ],
},
  { id: 'sales', title: 'قوائم البيع', shortcut: 'F3', path: '/sales', icon: Receipt, permission: 'CREATE_SALE' },
  { id: 'categories', title: 'الاصناف', shortcut: 'F4', path: '/categories', icon: Layers, permission: 'MANAGE_CATEGORIES' },
  { id: 'units', title: 'الوحدات', shortcut: 'F4', path: '/units', icon: Boxes, permission: 'MANAGE_CATEGORIES' },
  { id: 'suppliers', title: 'الموردين', shortcut: 'F5', path: '/suppliers', icon: MapPin, permission: 'VIEW_SUPPLIERS' },
  
  // 👈 إضافة القائمة الفرعية للمواد هنا
  { 
    id: 'item', 
    title: 'المواد', 
    shortcut: 'F11', 
    path: '/item', 
    icon: Package,
    children: [
      { id: 'item', title: 'عرض الكل', permission: 'VIEW_ITEMS', path: '/item' },
      { id: 'item-add', title: 'إضافة مادة', path: '/item/add', permission: 'ADD_ITEMS' },
    ]
  },

{
  id: 'reports',
  title: 'التقارير',
  shortcut: 'F7',
  path: '/reports',
  icon: BarChart3,
  children: [
    { id: 'account-statement', title: 'كشف حساب', path: '/reports/account-statement', permission: 'VIEW_REPORTS' },
    { id: 'receipt-voucher', title: 'سند قبض', path: '/reports/receipt-voucher', permission: 'CREATE_VOUCHER' },
    { id: 'profit-report', title: 'كشف الأرباح', path: '/reports/profit-report', permission: 'VIEW_PROFIT_REPORT' },
    { id: 'sales-report', title: 'كشف المبيعات', path: '/reports/sales', permission: 'VIEW_REPORTS' },
    { id: 'dept-report', title: 'كشف الديون', path: '/reports/debts', permission: 'VIEW_REPORTS' },
  ],
},
{
  id: 'users',
  title: 'المستخدمون',
  shortcut: 'F9',
  path: '/users',
  defaultChildPath: '/users',
  icon: UserCheck,
  children: [
    {
      id: 'users',
      title: 'عرض الكل',
      path: '/users',
      permission: 'VIEW_USERS',
    },
    {
      id: 'cashbox-report',
      title: 'كشف صندوق',
      path: '/reports/cashbox',
      permission: 'VIEW_CASHBOX',
    },
  ],
},
  { id: 'customers', title: 'العملاء', path: '/customers', icon: Users, permission: 'VIEW_CUSTOMERS' },
  { id: 'settings', title: 'الإعدادات', shortcut: 'F10', path: '/settings', icon: Settings,  permission: 'MANAGE_SETTINGS', },
];
const grants = Object.fromEntries(NAV_ITEMS.flatMap(item => [item, ...(item.children || [])])
  .filter(item => item.permission).map(item => [item.id, [item.permission]]));
Object.assign(grants, {
  warehouse: ['VIEW_WAREHOUSES','MANAGE_WAREHOUSES'],
  units: ['MANAGE_CATEGORIES','MANAGE_UNITS'],
  suppliers: ['VIEW_SUPPLIERS','MANAGE_SUPPLIERS'],
  customers: ['VIEW_CUSTOMERS','MANAGE_CUSTOMERS'],
  item: ['VIEW_ITEMS','ADD_ITEMS','EDITE_ITEMS','EDIT_ITEMS','DELETE_ITEMS'],
  'receipt-vouchers-list': ['CREATE_VOUCHER','VIEW_VOUCHERS','VIEW_REPORTS'],
  sales: ['CREATE_SALE','VIEW_SALES_LIST','EDIT_SALE'],
});
export function canOpenPage(id) {
  return !grants[id] || grants[id].some(hasPermission);
}
