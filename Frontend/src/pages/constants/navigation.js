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
  { id: 'pos', title: 'الكاشير', shortcut: 'F2', path: '/pos', icon: ShoppingCart },
{
  id: 'warehouse',
  title: 'المخازن',
  shortcut: 'F2',
  path: '/warehouse',
  defaultChildPath: '/warehouse',
  icon: Warehouse,
  children: [
    {
      id: 'warehouse',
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
    },
  ],
},
  { id: 'sales', title: 'قوائم البيع', shortcut: 'F3', path: '/sales', icon: Receipt },
  { id: 'categories', title: 'الاصناف', shortcut: 'F4', path: '/categories', icon: Layers },
  { id: 'units', title: 'الوحدات', shortcut: 'F4', path: '/units', icon: Boxes },
  { id: 'suppliers', title: 'الموردين', shortcut: 'F5', path: '/suppliers', icon: MapPin },
  
  // 👈 إضافة القائمة الفرعية للمواد هنا
  { 
    id: 'item', 
    title: 'المواد', 
    shortcut: 'F11', 
    path: '/item', 
    icon: Package,
    children: [
      { id: 'item', title: 'عرض الكل', path: '/item' },
      { id: 'item-add', title: 'إضافة مادة', path: '/item/add' }
    ]
  },

{
  id: 'reports',
  title: 'التقارير',
  shortcut: 'F7',
  path: '/reports',
  icon: BarChart3,
  children: [
    { id: 'account-statement', title: 'كشف حساب', path: '/reports/account-statement' },
    { id: 'receipt-voucher', title: 'سند قبض', path: '/reports/receipt-voucher' },
    { id: 'profit-report', title: 'كشف الأرباح', path: '/reports/profit-report' },
    { id: 'sales-report', title: 'كشف المبيعات', path: '/reports/sales' },
    { id: 'dept-report', title: 'كشف الديون', path: '/reports/debts' },
  ],
},
{
  id: 'users',
  title: 'المستخدمون',
  shortcut: 'F9',
  path: '/users',
  defaultChildPath: '/users',
  icon: UserCheck,
  permission: 'VIEW_USERS',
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
    },
  ],
},
  { id: 'settings', title: 'الإعدادات', shortcut: 'F10', path: '/settings', icon: Settings },
];