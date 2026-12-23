import React from 'react';
import { createRoot } from 'react-dom/client';
import { ThemeProvider } from '../src/pages/constants/ThemeContext';
import LicenseGate from '../src/licensing/LicenseGate';
import { UpdateProvider } from '../src/updates/UpdateProvider';
import Sales from '../src/pages/sales/SalesListsPage';
import PrintingSettings from '../src/pages/settings/printing/PrintingSettings';
import { printingService } from '../src/services/printingService';

const item = {
  rowKey: 'fixture',
  warehouse_id: 1,
  warehouse_name: 'المخزن',
  item_id: 1,
  item_name: 'مادة الاختبار',
  item_code: 'ABC',
  unit_name: 'قطعة',
  packaging_id: 1,
  packaging_factor: 1,
  quantity: 2,
  stock_base_qty: 99,
  unit_price: 17.25,
  approved_sell_price: 17.25,
  packagings: [],
};
const sale = {
  id: 42,
  invoice_number: 'INV-42',
  invoice_date: '2025-06-01',
  customer_name: 'عميل',
  total_amount: 26,
  amount_received: 26,
  outstanding_amount: 0,
  sale_source: 'sales_list',
  payment_method: 'cash',
};
const project = { project_name: 'مشروع اختباري', print_settings: { show_banner: false } };
window.log = { writes: [], jobs: [], details: 0 };
window.confirm = () => true;
window.fetch = async (url, opts) => {
  const route = new URL(url).pathname;
  let result = { success: true };
  if (['POST', 'PUT'].includes(opts.method)) {
    window.log.writes.push(opts.method);
    if (window.delaySave)
      await new Promise((resolve) => {
        window.confirmSale = resolve;
      });
    if (window.disconnect) throw new Error('connection lost');
    result = { success: !window.failSave, invoice_number: sale.invoice_number, sale_id: sale.id };
  } else if (route.includes('/manage')) {
    window.log.details++;
    if (window.failDetails) return new Response(JSON.stringify({ success: false }));
    result = { sale, items: [{ ...item, item_name: 'مادة محفوظة', unit_price: 13, line_total: 26 }] };
  } else if (route.includes('history')) result = { sales: [sale] };
  else if (route.includes('warehouses')) result = { warehouses: [{ id: 1, name: 'المخزن' }] };
  else if (route.includes('settings')) result = { settings: project };
  else if (route.includes('customers')) result = { customers: [] };
  else if (route.includes('items')) result = { items: [] };
  return new Response(JSON.stringify(result));
};
const documentJob = printingService.document;
printingService.document = (action, job) => {
  window.log.jobs.push({ action, invoice: job.invoice });
  if (action === 'print') {
    if (window.holdPrinter)
      return new Promise((resolve) => {
        window.finishJob = resolve;
      });
    if (window.printSuccess) return true;
    throw new Error('فشل طباعة تجريبي');
  }
  return documentJob(action, job);
};
const root = createRoot(document.getElementById('root'));
sessionStorage.setItem('casher-user', JSON.stringify({ role_id: 1 }));
let seq = 0;
window.mountFixture = (mode) => {
  const tabId = 'test-' + ++seq;
  sessionStorage.setItem(
    'sales_lists_tab_state_v1:' + tabId,
    JSON.stringify({
      selectedWarehouseId: '1',
      lines: [item],
      restoredMeta:
        mode === 'edit' ? { id: sale.id, mode: 'edit', invoice_number: sale.invoice_number } : null,
    }),
  );
  root.render(
    <React.StrictMode>
      <ThemeProvider>
        <UpdateProvider>
          <LicenseGate>
            {mode === 'settings' ? (
              <PrintingSettings project={project} />
            ) : (
              <Sales key={tabId} tabId={tabId} />
            )}
          </LicenseGate>
        </UpdateProvider>
      </ThemeProvider>
    </React.StrictMode>,
  );
};
window.mountFixture('settings');
