import React from 'react';
import { createRoot } from 'react-dom/client';
import { ThemeProvider } from '../src/pages/constants/ThemeContext';
import LicenseGate from '../src/licensing/LicenseGate';
import { UpdateProvider } from '../src/updates/UpdateProvider';
import Home from '../src/pages/home/home';
import { printingService } from '../src/services/printingService';
import '../src/index.css';

const item = {
  id: 1,
  code: 'ABC',
  name: 'مادة الاختبار',
  warehouse_id: 1,
  quantity: 99,
  is_active: true,
  packagings: [
    {
      id: 10,
      tier_level: 1,
      unit_id: 1,
      unit_name: 'شليف',
      sell_price: 125000,
      purchase_price: 83000,
      barcodes: ['4006381333931'],
      is_default_sale: true,
      available_quantity: 10,
    },
    {
      id: 11,
      tier_level: 2,
      unit_id: 2,
      unit_name: 'درزن',
      qty_per_parent: 10,
      sell_price: 12500,
      purchase_price: 8300,
      barcodes: ['96385074', '0012AB'],
      available_quantity: 100,
    },
  ],
};
const line = {
  rowKey: 'fixture',
  item_id: 1,
  item_name: item.name,
  warehouse_id: 1,
  warehouse_name: 'المخزن',
  item_code: 'ABC',
  unit_name: 'شليف',
  packaging_id: 10,
  packaging_factor: 1,
  quantity: 2,
  stock_base_qty: 99,
  unit_price: 125000,
  approved_sell_price: 125000,
  packagings: [],
};
localStorage.setItem(
  'matri-pos-active-tabs-v1',
  JSON.stringify([
    {
      id: 1,
      customerId: 1,
      cart: [
        {
          lineKey: '1-10',
          itemId: 1,
          itemName: item.name,
          packagings: item.packagings,
          packagingId: 10,
          packaging: item.packagings[0],
          unitName: 'شليف',
          price: 125000,
          qty: 2,
          discount: 0,
        },
      ],
    },
  ]),
);
window.logs = { jobs: [], writes: [] };
window.fetch = async (url, opts = {}) => {
  const route = new URL(url).pathname;
  if (opts.method && !['GET', 'HEAD'].includes(opts.method)) logs.writes.push(url);
  const result = { success: true };
  if (route.includes('items')) Object.assign(result, { item, items: [item] });
  if (route.includes('stock-count'))
    result.items = [{ item_id: 1, item_name: item.name, warehouse_id: 1, is_active: true, quantity: 10 }];
  if (route.includes('warehouses')) result.warehouses = [{ id: 1, name: 'المخزن' }];
  if (route.includes('settings')) result.settings = { project_name: 'متجر تجريبي' };
  if (route.includes('units'))
    result.units = [
      { id: 1, name: 'شليف' },
      { id: 2, name: 'درزن' },
    ];
  if (route.includes('customers')) result.customers = [];
  if (route.includes('suppliers')) result.suppliers = [];
  if (route.includes('categories')) result.categories = [];
  return new Response(JSON.stringify(result));
};
const label = printingService.label;
printingService.label = (action, job) => {
  logs.jobs.push({ action, ...job });
  return label(action, job);
};
sessionStorage.setItem('casher-user', JSON.stringify({ role_id: 1 }));
sessionStorage.setItem(
  'sales_lists_tab_state_v1:sales',
  JSON.stringify({ selectedWarehouseId: '1', lines: [line] }),
);
window.openTab = (id) => window.dispatchEvent(new CustomEvent('open-app-tab', { detail: { id } }));
window.visible = (selector) =>
  Array.from(document.querySelectorAll(selector)).filter((el) => el.getClientRects().length);
window.btn = (t, i = 0) => visible('button').filter((b) => b.innerText.trim() === t)[i];
window.findField = (t) =>
  visible('[data-label-editor] label')
    .find((l) => l.textContent.startsWith(t))
    ?.querySelector('input,select');
window.change = (el, v) => {
  Object.getOwnPropertyDescriptor(el.constructor.prototype, 'value').set.call(el, v);
  el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
};
window.preview = () => visible('iframe[title="معاينة الليبل"]')[0]?.contentDocument.body.innerText || '';
window.tab = (t) => visible('span[title]').find((el) => el.title.startsWith(t))?.parentElement;
window.revoke = () => item.packagings[1].barcodes.pop();
createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ThemeProvider>
      <UpdateProvider>
        <LicenseGate>
          <Home />
        </LicenseGate>
      </UpdateProvider>
    </ThemeProvider>
  </React.StrictMode>,
);
