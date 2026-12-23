const STORAGE_PREFIX = 'sales_lists_tab_state_v1';
const keyFor = (tabId) => `${STORAGE_PREFIX}:${tabId || 'default'}`;
const PAYMENT_MODES = ['cash', 'credit', 'partial'];
const MODE_LABELS = { cash: 'نقدي', credit: 'آجل', partial: 'جزئي' };

export const unwrap = (res) =>
  res?.data && !Array.isArray(res.data) ? res.data : res;

export const extractList = (res, key) =>
  Array.isArray(res)
    ? res
    : Array.isArray(res?.[key])
      ? res[key]
      : Array.isArray(res?.data?.[key])
        ? res.data[key]
        : Array.isArray(res?.data)
          ? res.data
          : [];

export const idOf = (v) => v?.id ?? v?.ID;
export const same = (a, b) => String(a) === String(b);

export const localDate = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
};

export function readSavedTabState(tabId) {
  try {
    const raw = window.sessionStorage.getItem(keyFor(tabId));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

export function writeSavedTabState(tabId, state) {
  try {
    window.sessionStorage.setItem(keyFor(tabId), JSON.stringify(state));
  } catch {
    // تجاهل أخطاء الحصة أو القيود الأمنية للمتصفح
  }
}

export function clearSavedTabState(tabId) {
  try {
    window.sessionStorage.removeItem(keyFor(tabId));
  } catch {
    // تجاهل
  }
}

export const fmt = (v) =>
  Number(v || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });

export const round2 = (v) => Math.round((v + Number.EPSILON) * 100) / 100;

export const validNumber = (v, min = 0) =>
  v !== '' && v != null && Number.isFinite(Number(v)) && Number(v) >= min;

export const newRowKey = (base) =>
  `${base}-${globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`}`;

export const customerData = (c) => ({
  name: c?.name ?? c?.Name ?? '',
  phone: c?.phone ?? c?.Phone ?? '',
  address: c?.address ?? c?.Address ?? '',
});

export const packagesFor = (item) =>
  (Array.isArray(item?.packagings) ? item.packagings : []).filter(
    (p) => Number(p.id) > 0
  );

export function normalizePaymentMode(mode) {
  return PAYMENT_MODES.includes(mode) ? mode : 'cash';
}

export function resolveUserAccess() {
  try {
    const raw =
      window.sessionStorage.getItem('casher-user') ||
      window.localStorage.getItem('casher-user');
    if (!raw) return { isAdmin: false, permissions: [], user: null };

    const user = JSON.parse(raw);
    const roleName = String(user?.role_name ?? '').trim().toLowerCase();
    const roleId = Number(user?.role_id ?? 0);
    const permissions = Array.isArray(user?.permissions)
      ? user.permissions.map((p) => String(p).trim().toUpperCase())
      : [];

    const isAdmin =
      roleName === 'admin' ||
      roleName === 'super_admin' ||
      roleId === 1 ||
      permissions.includes('ADMIN');

    return { isAdmin, permissions, user };
  } catch {
    return { isAdmin: false, permissions: [], user: null };
  }
}

export function makeLine(item, pkg, qty = 1, unique = false, notes = '', warehouse = null) {
  const rawStock = item.quantity;
  const stock =
    rawStock == null || rawStock === '' || !Number.isFinite(Number(rawStock))
      ? null
      : Number(rawStock);

  const whId = Number(warehouse?.id ?? item.warehouse_id ?? 0);
  const whName = warehouse?.name ?? item.warehouse_name ?? '';
  const baseKey = `${whId}-${item.id}-${pkg.id}`;

  return {
    rowKey: unique ? newRowKey(baseKey) : baseKey,
    warehouse_id: whId,
    warehouse_name: whName,
    item_id: Number(item.id),
    item_name: item.name,
    item_code: item.code || '',
    stock_base_qty: stock,
    packagings: packagesFor(item),
    packaging_id: Number(pkg.id),
    unit_name: pkg.unit_name || 'وحدة',
    packaging_factor: Number(pkg.factor) > 0 ? Number(pkg.factor) : 1,
    quantity: qty,
    approved_sell_price: Number(pkg.sell_price),
    unit_price: Number(pkg.sell_price),
    notes: typeof notes === 'string' ? notes : '',
  };
}

export function validateSalesList({
  lines,
  totals,
  selectedWarehouseId,
  selectedCustomerId,
  paymentMode,
  partialPaidInput,
  isEditing = false,
}) {
  if (!selectedWarehouseId) return 'حدد المخزن أولاً.';
  if (!lines.length) {
    return isEditing
      ? 'لا يمكن حفظ قائمة فارغة. لإلغاء القائمة استخدم زر "حذف القائمة".'
      : 'القائمة فارغة، أضف مادة واحدة على الأقل.';
  }

  for (let i = 0; i < lines.length; i += 1) {
    const l = lines[i];
    const n = `السطر ${i + 1} (${l.item_name || 'مادة'})`;
    if (!Number.isSafeInteger(l.warehouse_id) || l.warehouse_id <= 0) return `${n}: المخزن غير محدد.`;
    if (!Number.isSafeInteger(l.item_id) || l.item_id <= 0) return `${n}: المادة غير صالحة.`;
    if (!Number.isSafeInteger(l.packaging_id) || l.packaging_id <= 0) return `${n}: التعبئة غير محددة.`;
    if (!validNumber(l.quantity) || Number(l.quantity) <= 0) return `${n}: الكمية يجب أن تكون أكبر من صفر.`;
    if (!validNumber(l.unit_price)) return `${n}: السعر غير صالح.`;
  }



  if (!Number.isFinite(totals.netTotal) || !Number.isFinite(totals.totalUnits)) {
    return 'إجمالي القائمة غير صالح.';
  }

  if (paymentMode === 'partial') {
    if (partialPaidInput === '' || partialPaidInput == null) return 'أدخل المبلغ المدفوع للدفع الجزئي.';
    const paid = Number(partialPaidInput);
    if (!Number.isFinite(paid)) return 'المبلغ المدفوع غير صالح.';
    if (paid <= 0) return 'المبلغ المدفوع في الدفع الجزئي يجب أن يكون أكبر من صفر.';
    if (paid >= totals.netTotal) {
      return 'المدفوع الجزئي يجب أن يكون أقل من الإجمالي الصافي. إذا دفع الزبون كامل المبلغ اختر "نقدي".';
    }
    if (totals.outstandingAmount <= 0) return 'لا يوجد مبلغ متبقٍ فعلي، اختر "نقدي".';
  }

  if (paymentMode === 'credit' && !(totals.netTotal > 0)) {
    return 'لا يمكن حفظ قائمة آجلة بإجمالي صفر.';
  }

  if (totals.outstandingAmount > 0 && !selectedCustomerId) {
    return 'اختر زبوناً دائمياً مسجلاً قبل الحفظ، لأن الدفع آجل أو يوجد مبلغ متبقٍ.';
  }
  return '';
}

export function mergeLines(previous, incoming) {
  const result = previous.map((l) => ({ ...l }));
  for (const l of incoming) {
    const found = result.find(
      (p) =>
        same(p.warehouse_id, l.warehouse_id) &&
        same(p.item_id, l.item_id) &&
        same(p.packaging_id, l.packaging_id) &&
        Number(p.unit_price) === Number(l.unit_price) &&
        validNumber(p.quantity, 0) &&
        Number(p.quantity) > 0
    );
    if (found) {
      found.quantity = Number(found.quantity) + Number(l.quantity);
    } else {
      result.push({ ...l, rowKey: newRowKey(l.rowKey) });
    }
  }
  return result;
}

export function sumQuantities(lines) {
  return lines.reduce((sum, line) => sum + Math.max(0, Number(line.quantity) || 0), 0);
}

export function totalsFor(lines, mode, partial) {
  const subtotal = round2(
    lines.reduce(
      (sum, l) =>
        sum +
        round2(Math.max(0, Number(l.quantity) || 0) * Math.max(0, Number(l.unit_price) || 0)),
      0
    )
  );
  const received =
    mode === 'credit'
      ? 0
      : mode === 'partial'
        ? round2(Math.min(subtotal, Math.max(0, Number(partial) || 0)))
        : subtotal;

  return {
    itemsCount: lines.length,
    totalUnits: sumQuantities(lines),
    subtotal,
    netTotal: subtotal,
    amountReceived: received,
    outstandingAmount: round2(subtotal - received),
  };
}

// يحدد نمط الدفع من المبالغ المحفوظة: نقدي / آجل كلياً / جزئي
export function derivePayment(total, received) {
  const t = round2(Number(total) || 0);
  const r = round2(Number(received) || 0);
  if (round2(t - r) > 0.0001) {
    return r > 0.0001 ? { mode: 'partial', paid: String(r) } : { mode: 'credit', paid: '' };
  }
  return { mode: 'cash', paid: '' };
}

/**
 * يعيد بناء أسطر القائمة المستدعاة من الكتالوج الحالي.
 * editing=true  → تعديل قائمة محفوظة: نحتفظ بالأسعار المحفوظة وبكل الأسطر كما هي (دون دمج)،
 *                 ونضيف الكمية التي تحجزها القائمة نفسها إلى الرصيد المتاح لها.
 * editing=false → نسخ كقائمة جديدة بالأسعار الحالية.
 */
export function restoreLines(items, catalog, { editing = false } = {}) {
  const lookup = new Map(catalog.map((i) => [String(i.id), i]));
  // عند عرض كل المخازن قد تتكرر المادة، فنفضّل مخزن السطر الأصلي إن وُجد
  const byWarehouse = new Map(
    catalog.filter((i) => i.warehouse_id != null).map((i) => [`${i.warehouse_id}-${i.id}`, i])
  );
  const rows = [];
  const skipped = [];

  // ما تحجزه القائمة المحفوظة من كل (مخزن، مادة) بالوحدة الأصغر
  const heldBase = new Map();
  if (editing) {
    for (const old of items) {
      const item =
        (old.warehouse_id != null && byWarehouse.get(`${old.warehouse_id}-${old.item_id}`)) ||
        lookup.get(String(old.item_id));
      const pkg = packagesFor(item).find((p) => same(p.id, old.packaging_id));
      const factor = Number(old.packaging_factor) > 0 ? Number(old.packaging_factor) : Number(pkg?.factor) > 0 ? Number(pkg.factor) : 1;
      const k = `${old.warehouse_id}-${old.item_id}`;
      heldBase.set(k, (heldBase.get(k) || 0) + (Number(old.quantity) || 0) * factor);
    }
  }

  for (const old of items) {
    const item =
      (old.warehouse_id != null && byWarehouse.get(`${old.warehouse_id}-${old.item_id}`)) ||
      lookup.get(String(old.item_id));
    const pkg = packagesFor(item).find((p) => same(p.id, old.packaging_id));
    if (
      !item ||
      !pkg ||
      !validNumber(pkg.sell_price) ||
      !validNumber(old.quantity) ||
      Number(old.quantity) <= 0 ||
      (editing && !validNumber(old.unit_price))
    ) {
      skipped.push(old.item_name || `#${old.item_id}`);
      continue;
    }

    if (!editing) {
      rows.push(makeLine(item, pkg, Number(old.quantity), false, old.notes || ''));
      continue;
    }

    const wh = {
      id: Number(old.warehouse_id || item.warehouse_id || 0),
      name: item.warehouse_name || '',
    };
    const line = makeLine(item, pkg, Number(old.quantity), true, old.notes || '', wh);
    line.unit_price = Number(old.unit_price); // السعر المحفوظ وقت البيع (المعتمد الحالي يظهر كفرق)
    if (line.stock_base_qty != null) {
      line.stock_base_qty += heldBase.get(`${wh.id}-${old.item_id}`) || 0;
    }
    rows.push(line);
  }

  return { rows, skipped };
}

export function historyCustomer(s) {
  const c = customerData({
    name: s.customer_name,
    phone: s.customer_phone,
    address: s.customer_address,
  });
  if (!s.customer_id && String(s.notes || '').startsWith('[SALES_LIST]')) {
    const parts = String(s.notes).split(' | ');
    for (const [key, prefix] of [
      ['name', 'الزبون: '],
      ['phone', 'الهاتف: '],
      ['address', 'العنوان: '],
    ]) {
      const part = parts.find((p) => p.startsWith(prefix));
      if (part) c[key] = part.slice(prefix.length);
    }
  }
  if (c.name === 'زبون نقدي' && !s.customer_id) c.name = '';
  return c;
}

// Isolated print document: never changes table columns or exposes application chrome.
export function printSalesList({ lines, totals, customer, warehouse, mode, saved, date, picking }) {
  const frame = document.createElement('iframe');
  frame.title = 'طباعة قائمة البيع';
  frame.setAttribute('aria-hidden', 'true');
  Object.assign(frame.style, {
    position: 'fixed',
    width: '1px',
    height: '1px',
    left: '-10000px',
    border: '0',
  });
  document.body.appendChild(frame);

  try {
    const doc = frame.contentDocument;
    doc.open();
    doc.write(
      '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>قائمة البيع</title><style>@page{size:A4;margin:12mm}*{box-sizing:border-box}body{font:12px Tahoma,Arial,sans-serif;color:#111;margin:0}h1{font-size:20px;margin:0 0 8px}p{margin:5px 0}table{width:100%;border-collapse:collapse;margin-top:15px}thead{display:table-header-group}tr{break-inside:avoid}td,th{padding:7px;border:1px solid #aaa;text-align:right}th{background:#f0f0f0}tfoot{display:table-row-group}.totals{margin-top:12px;border-top:1px solid #aaa;padding-top:8px;break-inside:avoid}</style></head><body></body></html>'
    );
    doc.close();

    const body = doc.body;
    const add = (tag, text, parent = body) => {
      const e = doc.createElement(tag);
      e.textContent = text;
      parent.appendChild(e);
      return e;
    };

    add('h1', picking ? 'قائمة المواد والكميات' : 'قائمة البيع');
    add(
      'p',
      `${saved?.invoice_number ? `رقم القائمة: ${saved.invoice_number} · ` : ''}التاريخ: ${
        date || saved?.date || localDate()
      }`
    );
    add('p', `الزبون: ${customer.name || 'زبون نقدي'}`);
    add('p', `الهاتف: ${customer.phone || '—'} · العنوان: ${customer.address || '—'}`);

    const table = add('table', '');
    const head = add('tr', '', add('thead', '', table));
    const headers = picking
      ? ['#', 'المادة', 'التعبئة', 'الكمية', 'ملاحظات']
      : ['#', 'المادة', 'التعبئة', 'الكمية', 'السعر', 'الإجمالي', 'ملاحظات'];
    headers.push('المخزن');
    headers.forEach((t) => add('th', t, head));

    const tbody = add('tbody', '', table);
    lines.forEach((l, i) => {
      const row = add('tr', '', tbody);
      const cells = [i + 1, l.item_name, l.unit_name, fmt(l.quantity)];
      if (!picking) {
        cells.push(fmt(l.unit_price), fmt(round2(Number(l.quantity) * Number(l.unit_price))));
      }
      cells.push(l.notes || '—', l.warehouse_name || warehouse || '—');
      cells.forEach((v) => add('td', String(v), row));
    });

    const summary = add('div', '');
    summary.className = 'totals';
    add('p', `عدد البنود: ${totals.itemsCount} · مجموع الكميات: ${fmt(totals.totalUnits)}`, summary);
    if (!picking) {
      add('p', `طريقة الدفع: ${MODE_LABELS[mode] || mode}`, summary);
      add(
        'p',
        `الصافي: ${fmt(totals.netTotal)} د.ع · المدفوع: ${fmt(
          totals.amountReceived
        )} د.ع · المتبقي: ${fmt(totals.outstandingAmount)} د.ع`,
        summary
      );
    }

    const win = frame.contentWindow;
    win.addEventListener('afterprint', () => frame.remove(), { once: true });
    win.focus();
    win.print();
    window.setTimeout(() => frame.remove(), 120000);
  } catch (e) {
    frame.remove();
    throw e;
  }
}