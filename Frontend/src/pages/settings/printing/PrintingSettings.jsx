import React, { useState } from 'react';
import { FileText, Receipt, Barcode } from 'lucide-react';
import LabelPrintPanel from './LabelPrintPanel';
import DocumentPrintPanel from './DocumentPrintPanel';
const TABS = [
  { id: 'a4', title: 'القوائم والمستندات', detail: 'القوائم والتقارير', icon: FileText },
  { id: 'receipt', title: 'الفواتير الحرارية', detail: '58 / 80 mm', icon: Receipt },
  { id: 'label', title: 'الليبلات والباركود', detail: 'ملصقات المواد', icon: Barcode },
];

const sample = {
  invoice_number: 'DEMO-001',
  invoice_date: '2026-01-01',
  customer_name: 'شركة المثال',
  customer_phone: '0770 000 0000',
  customer_address: 'بغداد',
  payment_method: 'جزئي',
  items: [
    {
      item_name: 'ورق مكتبي',
      item_code: 'P-01',
      unit_name: 'رزمة',
      quantity: 2,
      unit_price: 6000,
      line_total: 12000,
      warehouse: 'الرئيسي',
    },
    {
      item_name: 'دفتر ملاحظات',
      item_code: 'N-01',
      unit_name: 'قطعة',
      quantity: 4,
      unit_price: 1500,
      line_total: 6000,
      warehouse: 'الرئيسي',
      notes: 'غلاف أزرق',
    },
  ],
  count: 6,
  total_amount: 18000,
  amount_received: 10000,
  outstanding_amount: 8000,
  previous: 3000,
  after: 11000,
};
export default function PrintingSettings({ project }) {
  const [tab, setTab] = useState('a4');
  const [labelsVisited, setLabelsVisited] = useState(false);
  return (
    <section
      dir="rtl"
      className="space-y-3"
      onKeyDown={(event) => {
        if (event.key === 'Enter' && event.target.tagName === 'INPUT') event.preventDefault();
      }}
    >
      <nav
        aria-label="أنواع الطباعة"
        className="flex flex-wrap gap-2 rounded-xl border border-page-border bg-page-panel p-2"
      >
        {TABS.map(({ id, title, icon: Icon }) => (
          <button
            key={id}
            type="button"
            aria-pressed={tab === id}
            onClick={() => {
              setTab(id);
              if (id === 'label') setLabelsVisited(true);
            }}
            className={
              'flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-bold ' +
              (tab === id ? 'bg-page-accent-soft text-page-accent-text' : 'text-page-muted')
            }
          >
            <Icon size={17} />
            {title}
          </button>
        ))}
      </nav>
      {labelsVisited && (
        <div hidden={tab !== 'label'}>
          <LabelPrintPanel project={project} />
        </div>
      )}
      {tab === 'a4' && <DocumentPrintPanel project={project} invoice={sample} sample />}
      {tab === 'receipt' && (
        <div className="rounded-2xl border border-page-border bg-page-panel p-6 text-center">
          <div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-xl bg-page-accent-soft text-page-accent-text">
            <Receipt className="h-6 w-6" />
          </div>
          <h3 className="font-extrabold text-page-text">إعدادات الفواتير الحرارية</h3>
          <p className="mt-2 text-sm text-page-muted">
            هذا القسم مخصص للمرحلة التالية بعد توفير الطابعة واختبارها.
          </p>
        </div>
      )}
    </section>
  );
}
