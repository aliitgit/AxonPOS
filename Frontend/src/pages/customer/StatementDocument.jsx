import React, { useRef, useState } from 'react';
import { apiRequest } from '../../api/client';
import { getSaleById } from '../../api/cashersales/salesapi';

export default function StatementDocument({ row, customerId, money }) {
  const dialog = useRef(null);
  const [details, setDetails] = useState(null);
  const [error, setError] = useState('');
  const voucher = row.type === 'payment';
  if (!row.saleId && !voucher) return row.reference || '—';
  const open = async () => {
    setDetails(null);
    setError('');
    dialog.current.showModal();
    try {
      if (voucher) {
        const data = await apiRequest('/api/receipt-vouchers?include_cancelled=1&customer_id=' + encodeURIComponent(customerId));
        const doc = data.vouchers.find(v => 'ldg-' + v.ledger_entry_id === row.id);
        if (!doc) throw new Error('تعذر العثور على السند المرتبط بالحركة');
        setDetails([['رقم السند',doc.voucher_number],['التاريخ',doc.voucher_date],
          ['حالة السند',doc.is_cancelled ? 'ملغى' : 'معتمد'],['الواصل',money(doc.received_amount)],
          ['المستلم',doc.collected_by_name],['ملاحظات',doc.notes]]);
      } else {
        const {sale} = await getSaleById(row.saleId);
        if (String(sale.customer_id) !== String(customerId)) throw new Error('تم تغيير زبون الفاتورة. حدّث الكشف');
        setDetails([['رقم الفاتورة',sale.invoice_number],['التاريخ',sale.invoice_date],
          ['قبل الخصم',money(sale.subtotal)],['الخصم',money(sale.discount_total)],
          ['الصافي',money(sale.total_amount)],['الواصل',money(sale.amount_received)]]);
      }
    } catch (e) { setError(e.message); }
  };
  return <>
    <button type="button" className="cursor-pointer text-page-accent-text underline" title={voucher ? 'عرض السند' : 'عرض الفاتورة'} onClick={open}>{row.reference}</button>
    <dialog ref={dialog} dir="rtl" className="m-auto w-[min(94vw,26rem)] whitespace-normal rounded-xl bg-page-panel p-5 text-page-text backdrop:bg-slate-950/50">
      <h3 className="mb-3 font-bold">{voucher ? 'سند القبض' : 'فاتورة البيع'} · بيانات المستند الحالية</h3>
      {error || (details ? details.map(([name,value]) => <div key={name} className="flex justify-between gap-2 border-b border-page-border py-2"><span>{name}</span><span className="break-all">{value ?? '—'}</span></div>) : 'جارٍ التحميل…')}
      <button type="button" className="mt-4 text-page-accent-text" onClick={() => dialog.current.close()}>إغلاق</button>
    </dialog>
  </>;
}
