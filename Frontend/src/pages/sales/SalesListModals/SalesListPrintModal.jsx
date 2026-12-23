import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Printer, X } from 'lucide-react';
import DocumentPrintPanel from '../../settings/printing/DocumentPrintPanel';
import ThemedPage from '../../constants/ThemedPage';
import { getSalesListDetail } from '../../../api/sales/salesListsApi';
import { sumQuantities, unwrap } from '../components/salesListsHelpers';

const modes = { cash: 'نقدي', partial: 'جزئي', credit: 'آجل' };
export const paymentLabel = (value) => modes[value] || value;

export default function SalesListPrintModal({ request, onClose, onPicking, onCommit, isEditing }) {
  const dialog = useRef(null);
  const [working, setWorking] = useState(false);
  const justSaved = request.source === 'sale' || request.source === 'edit';
  const heading = {
    sale: 'تم حفظ البيع',
    edit: 'تم حفظ التعديلات',
    history: 'إعادة طباعة قائمة محفوظة',
    preview: isEditing ? 'معاينة التعديلات قبل الحفظ' : 'معاينة قبل البيع',
  }[request.source];
  const [invoice, setInvoice] = useState(null),
    [error, setError] = useState(''),
    [attempt, retry] = useState(0);
  const number = invoice?.invoice_number || request.snapshot.invoice_number;
  useEffect(() => {
    const el = dialog.current;
    el.showModal();
    el.querySelector('h2').focus();
    return () => el.close();
  }, []);
  useEffect(() => {
    let active = true;
    async function load() {
      setError('');
      setInvoice(null);
      if (!request.id) {
        setInvoice(request.snapshot);
        return;
      }
      try {
        const data = unwrap(await getSalesListDetail(request.id));
        if (
          data?.success === false ||
          !data?.sale ||
          String(data.sale.id) !== String(request.id) ||
          !Array.isArray(data.items) ||
          !data.items.length
        )
          throw new Error('تعذر قراءة تفاصيل القائمة المحفوظة.');
        if (
          justSaved &&
          request.snapshot.invoice_number &&
          String(data.sale.invoice_number) !== String(request.snapshot.invoice_number)
        ) {
          throw new Error('رقم القائمة المسترجعة لا يطابق رقم البيع. راجع السجل.');
        }
        const sale = data.sale,
          snapshot = request.snapshot || {};
        const warehouse = (id) => request.warehouses?.[id];
        const items = data.items.map((row) => ({ ...row, warehouse: warehouse(row.warehouse_id) }));
        if (active)
          setInvoice({
            ...snapshot,
            ...sale,
            customer_name: sale.customer_name || snapshot.customer_name,
            customer_phone: sale.customer_phone || snapshot.customer_phone,
            customer_address: sale.customer_address || snapshot.customer_address,
            payment_method: paymentLabel(sale.payment_method),
            items,
            count: sumQuantities(items),
          });
      } catch (e) {
        if (active) setError(e.message);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [request, attempt, justSaved]);
  return (
    <dialog
      ref={dialog}
      aria-labelledby="sale-print-heading"
      onCancel={(event) => {
        event.preventDefault();
        if (!working) onClose();
      }}
      className="m-auto max-h-[96vh] w-[min(96vw,1380px)] max-w-none overflow-auto rounded-xl backdrop:bg-black/50"
    >
      <ThemedPage className="p-4">
        <div className="mb-3 flex items-center gap-2">
          <div role="status" className="flex flex-1 flex-wrap items-center gap-2">
            {justSaved ? <CheckCircle2 size={21} className="text-emerald-600" /> : <Printer size={19} />}
            <h2
              id="sale-print-heading"
              tabIndex={-1}
              className={
                'rounded-md px-2 py-1 font-bold outline-none ' +
                (justSaved
                  ? 'bg-emerald-100 text-emerald-900'
                  : onCommit
                    ? 'bg-amber-100 text-amber-900'
                    : 'bg-page-subtle')
              }
            >
              {heading}
            </h2>
            {number && <bdi className="rounded bg-page-subtle px-2 py-1 font-bold">#{number}</bdi>}
            {invoice?.total_amount != null && (
              <span className="text-sm text-page-muted">
                {Number(invoice.total_amount).toLocaleString('en-US')} د.ع
              </span>
            )}
          </div>
          <button
            type="button"
            className="rounded-lg p-2 hover:bg-page-hover disabled:opacity-40"
            aria-label="إغلاق"
            disabled={working}
            onClick={() => onClose()}
          >
            <X />
          </button>
        </div>
        {invoice ? (
          <DocumentPrintPanel
            invoice={invoice}
            picking={onPicking}
            onCommit={onCommit}
            isEditing={isEditing}
            justSaved={justSaved}
            initialOptions={request.printOptions}
            onWorking={setWorking}
            onPrinted={() => onClose(true)}
            onDismiss={() => onClose()}
          />
        ) : error ? (
          <p role="alert">
            تعذر تجهيز المعاينة. {error}{' '}
            <button
              className="rounded-lg border border-page-border px-3 py-2"
              type="button"
              onClick={() => retry((v) => v + 1)}
            >
              إعادة جلب القائمة
            </button>
          </p>
        ) : (
          <p>جارٍ جلب تفاصيل القائمة…</p>
        )}
      </ThemedPage>
    </dialog>
  );
}
