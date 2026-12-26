// One period for all totals. Filtering by movement type affects the table only.
// Convert each SQL DECIMAL(18,4) amount to ten-thousandths before adding it.
const units = (n) => Math.round((Number(n) || 0) * 10000);
const emptyInvoice = { total: 0, paid: 0 };

function invoiceAmounts(row) {
  if (row.finalInvoice) return row.finalInvoice;
  if (row.paymentType === 'SALE_DELETE') return emptyInvoice;
  if (row.type.startsWith('invoice')) {
    return { total: row.invoiceTotal ?? row.debit, paid: row.paidAmount ?? row.credit ?? 0 };
  }
  // An intermediate edit only records the net change, not the two amounts.
  return null;
}

export function statementPeriod(movements, from, to, type = '') {
  let running = 0, prior = 0, sales = 0, payments = 0, adjustments = 0;
  const rows = [];
  const invoices = new Map();
  const ordered = [...(movements || [])].sort((a,b) =>
    a.date.localeCompare(b.date) || (a.time || '').localeCompare(b.time || '') ||
    (Number(a.id.replace(/^ldg-/, '')) || 0) - (Number(b.id.replace(/^ldg-/, '')) || 0));
  for (const row of ordered) {
    if (to && row.date > to) break;
    const delta = units(row.delta);
    const previousAmount = running / 10000;
    running += delta;
    const before = Boolean(from && row.date < from);
    const invoice = row.type.startsWith('invoice');
    if (row.invoiceKey || invoice || row.paymentType === 'SALE_EDIT' || row.paymentType === 'SALE_DELETE') {
      const key = row.invoiceKey ?? row.saleId ?? row.reference ?? row.id;
      const state = invoices.get(key) ?? { start: emptyInvoice, end: emptyInvoice, delta: 0 };
      // A backdated final edit still supersedes the original invoice.
      if (!state.final) {
        state.end = invoiceAmounts(row);
        state.final = Boolean(row.finalInvoice);
      }
      if (before) state.start = state.end;
      else {
        state.changed = true;
        state.delta += delta;
      }
      invoices.set(key, state);
    } else if (!before) {
      if (row.type === 'payment' || row.voucherChange) payments -= delta;
      else if (row.type === 'opening' && row === ordered[0]) prior = running;
      else adjustments += delta;
    }
    if (before) { prior = running; continue; }
    const group = invoice ? 'invoice' : row.type === 'payment' ? 'payment' : 'adjustment';
    if (!type || group === type) rows.push({
      ...row, previousAmount, netAmount: running / 10000,
      debit: row.debit ?? Math.max(0, row.delta),
      credit: row.credit ?? Math.max(0, -row.delta),
    });
  }
  // Count each invoice once. If it predates the period, include only the change.
  let complete = true;
  for (const { start, end, changed, delta } of invoices.values()) {
    if (!changed) continue;
    if (!start || !end) { complete = false; break; }
    const purchases = units(end.total) - units(start.total);
    const paid = units(end.paid) - units(start.paid);
    if (purchases - paid !== delta) { complete = false; break; }
    sales += purchases;
    payments += paid;
  }
  return { rows, openingBalance: prior / 10000, totalBalance: running / 10000,
    sales: complete ? sales / 10000 : null, paymentsTotal: complete ? payments / 10000 : null,
    adjustments: adjustments / 10000 };
}
export const balanceLabel = n => n > 0 ? 'بذمة الزبون' : n < 0 ? 'لصالح الزبون' : 'الحساب مسدد';
