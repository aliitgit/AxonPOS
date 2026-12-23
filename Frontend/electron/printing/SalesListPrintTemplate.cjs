const qrcode = require('qrcode-generator');
const schema = require('./document.json');
const keys = Object.keys(Object.assign({}, schema.header, schema.meta, schema.columns, schema.summary));
function range(value, min, max) {
  if (!Number.isFinite(value) || value < min || value > max)
    throw new Error('راجع أبعاد الورق والهوامش وحجم الخط وعدد النسخ.');
  return value;
}

function normalize(options) {
  const { paper, width, height, orientation, copies, font, margins, deviceName, color, visible } = options;
  if (
    (!Object.hasOwn(schema.papers, paper) && paper !== 'Custom') ||
    !['portrait', 'landscape'].includes(orientation) ||
    !Number.isInteger(copies) ||
    typeof deviceName !== 'string' ||
    deviceName.length > 512 ||
    typeof color !== 'boolean'
  )
    throw new Error('خيارات طباعة غير صالحة.');
  const dims = paper === 'Custom' ? [range(width, 25, 1200), range(height, 25, 1200)] : schema.papers[paper];
  const [w, h] = orientation === 'landscape' ? [...dims].reverse() : dims;
  const m = Object.fromEntries(
    ['top', 'right', 'bottom', 'left'].map((k) => [k, range(margins?.[k], 0, 100)]),
  );
  if (w - m.left - m.right < 20 || h - m.top - m.bottom < 20)
    throw new Error('الهوامش تترك مساحة غير كافية للمستند.');
  if (!visible || keys.some((k) => typeof visible[k] !== 'boolean'))
    throw new Error('خيارات القالب غير صالحة.');
  return {
    paper,
    width: dims[0],
    height: dims[1],
    orientation,
    copies: range(copies, 1, 20),
    printAfterSale: options.printAfterSale === true,
    font: range(font, 6, 24),
    margins: m,
    bannerWidth: range(options.bannerWidth ?? 100, 10, 100),
    bannerHeight: options.bannerHeight == null ? null : range(options.bannerHeight, 1, h - m.top - m.bottom),
    deviceName,
    color,
    visible: Object.fromEntries(keys.map((k) => [k, visible[k]])),
  };
}
const present = (v) => (typeof v === 'number' && Number.isFinite(v)) || (typeof v === 'string' && !!v.trim());
function esc(v) {
  if (!present(v)) return '';
  return String(v).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
}
function image(src, cls) {
  return typeof src === 'string' && /^data:image\/(?:png|jpeg|webp|gif);base64,[a-z\d+/=\s]+$/i.test(src)
    ? '<img class="' + cls + '" src="' + src + '">'
    : '';
}
qrcode.stringToBytes = qrcode.stringToBytesFuncs['UTF-8'];
const numberFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 20 });

function saleTitle(invoice, showPayment) {
  if (!showPayment) return 'قائمة بيع';
  const remaining = invoice.outstanding_amount;
  if (present(remaining) && Number.isFinite(Number(remaining))) {
    return Number(remaining) > 0 ? 'قائمة بيع آجل' : 'قائمة بيع نقدي';
  }
  if (['آجل', 'جزئي', 'credit', 'partial'].includes(invoice.payment_method)) return 'قائمة بيع آجل';
  return ['نقدي', 'cash'].includes(invoice.payment_method) ? 'قائمة بيع نقدي' : 'قائمة بيع';
}

function invoiceCode(number) {
  if (!present(number) || String(number).length > 128) return '';
  const code = qrcode(0, 'M');
  code.addData(String(number));
  code.make();
  return (
    '<div class="code"><img alt="" src="' + code.createDataURL(4) + '"><bdi>' + esc(number) + '</bdi></div>'
  );
}

function valueText(value, currency = false) {
  const text = typeof value === 'number' ? numberFormat.format(value) : value;
  return '<bdi>' + esc(text) + '</bdi>' + (currency && present(value) ? '&nbsp;د.ع' : '');
}

function invoiceDetails(invoice, show) {
  function field(key) {
    if (!show[key] || !present(invoice[key])) return '';
    return (
      '<div class="field"><span>' + schema.meta[key] + '</span><bdi>' + esc(invoice[key]) + '</bdi></div>'
    );
  }
  const customer = field('customer_name') + field('customer_address');
  const reference = field('invoice_number') + field('invoice_date') + field('customer_phone');
  return (
    '<section class="details"><div class="recipient"><h1>' +
    saleTitle(invoice, show.payment_method) +
    '</h1>' +
    customer +
    '</div>' +
    (reference ? '<div class="reference">' + reference + '</div>' : '') +
    '</section>'
  );
}

function accounts(invoice, show) {
  function pair(key) {
    if (!show[key] || !present(invoice[key])) return '';
    return (
      '<div class="pair ' +
      key +
      '"><span>' +
      schema.summary[key] +
      '</span><strong>' +
      valueText(invoice[key], key !== 'count') +
      '</strong></div>'
    );
  }
  const content = [
    ['count', 'total_amount'],
    ['previous', 'amount_received'],
    ['after', 'outstanding_amount'],
  ]
    .map(([right, left]) => {
      const a = pair(right),
        b = pair(left);
      return a || b ? '<div class="account-row"><div>' + a + '</div><div>' + b + '</div></div>' : '';
    })
    .join('');
  return content ? '<div class="accounts">' + content + '</div>' : '';
}

function render(invoice, project, o) {
  if (
    !Array.isArray(invoice?.items) ||
    invoice.items.length > 20000 ||
    !invoice.items.every((x) => x && typeof x === 'object')
  )
    throw new Error('بنود القائمة غير صالحة.');
  const show = o.visible;
  const [w, h] = o.orientation === 'landscape' ? [o.height, o.width] : [o.width, o.height];
  const { top, right, bottom, left } = o.margins;
  const cells = Object.entries(schema.columns).filter(
    ([k]) => show[k] && (k === 'sequence' || invoice.items.some((row) => present(row[k]))),
  );
  if (!cells.length) throw new Error('اختر عموداً واحداً على الأقل يحتوي بيانات.');
  const banner = show.show_banner && image(project.header_image, 'banner');
  const logo = show.show_logo && image(project.logo_data, 'logo');
  const identity = [
    show.project_name &&
      present(project.project_name) &&
      '<strong>' + esc(project.project_name) + '</strong>',
    show.invoice_header && esc(project.invoice_header),
  ]
    .filter(Boolean)
    .map((v) => '<div>' + v + '</div>')
    .join('');
  const contact = [
    show.show_address && esc(project.location_address),
    show.show_phone &&
      [project.phone_primary, project.phone_secondary]
        .filter(present)
        .map((v) => '<bdi>' + esc(v) + '</bdi>')
        .join(' · '),
  ]
    .filter(Boolean)
    .map((v) => '<div>' + v + '</div>')
    .join('');
  const split = identity && contact;
  const identityRow = [
    identity && '<div class="identity">' + identity + '</div>',
    logo,
    contact && '<div class="contact">' + contact + '</div>',
  ]
    .filter(Boolean)
    .join('');
  const header =
    show.header && (banner || identityRow)
      ? '<header class="invoice-header">' +
        (banner ? '<div class="banner-row">' + banner + '</div>' : '') +
        (identityRow
          ? '<div class="identity-row' + (split ? ' split' : '') + '">' + identityRow + '</div>'
          : '') +
        '</header>'
      : '';
  // Column weights are relative to the enabled columns, so hiding a column
  // redistributes its space without changing the invoice data.
  const columnWeights = {
    sequence: 5,
    item_name: 38,
    item_code: 10,
    unit_name: 10,
    quantity: 10,
    unit_price: 15,
    line_total: 15,
    warehouse: 13,
    notes: 18,
  };
  const weightSum = cells.reduce((sum, [key]) => sum + (columnWeights[key] || 12), 0);
  const colgroup =
    '<colgroup>' +
    cells
      .map(
        ([key]) => '<col style="width:' + (((columnWeights[key] || 12) / weightSum) * 100).toFixed(4) + '%">',
      )
      .join('') +
    '</colgroup>';
  const rows = invoice.items
    .map((row, index) => {
      const entries = cells.map(([key]) => {
        const value = key === 'sequence' ? index + 1 : row[key];
        const monetary = key === 'unit_price' || key === 'line_total';
        const text =
          monetary || key === 'quantity' ? valueText(value, monetary) : '<bdi>' + esc(value) + '</bdi>';
        return '<td class="col-' + key + '">' + text + '</td>';
      });
      return '<tr>' + entries.join('') + '</tr>';
    })
    .join('');
  const contentWidth = w - left - right;
  const contentHeight = h - top - bottom;
  const narrow = contentWidth < 155;
  const bannerMaxHeight = Math.min(contentHeight * 0.16, contentWidth * 0.19);
  const watermark = show.header && logo ? '<div class="watermark">' + logo + '</div>' : '';
  const note =
    show.invoice_footer && present(project.invoice_footer)
      ? '<div class="note">' + esc(project.invoice_footer) + '</div>'
      : '';
  const signature = show.signature
    ? '<div class="signature"><div>اسم المستلم</div><div>توقيع المستلم</div></div>'
    : '';
  const code = show.invoice_number ? invoiceCode(invoice.invoice_number) : '';
  // Encode every character for the CSS margin box, including quotes and tag delimiters.
  const pageInfo = [
    show.customer_name && invoice.customer_name,
    show.invoice_number && invoice.invoice_number,
  ]
    .filter(present)
    .join('  ')
    .slice(0, 65);
  const footerText = Array.from(pageInfo, (c) => '\\' + c.codePointAt(0).toString(16) + ' ').join('');
  const pageNumber = show.pages
    ? '@bottom-left{content:"صفحة " counter(page) " من " counter(pages);font:8pt Arial;direction:rtl}@bottom-center{font:8pt Arial;content:"' +
      footerText +
      '"}'
    : '';
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">
  <style>
  @page{size:${w}mm ${h}mm;margin:${top}mm ${right}mm ${bottom}mm ${left}mm;${pageNumber}}
  *{box-sizing:border-box}
  html,body{margin:0;padding:0}
  body{--shade:${o.color ? '#e6ebee' : '#eee'};--rule:.2mm solid #62676b;--pink:${o.color ? '#ea1963' : '#444'};
    color:#111;font:${o.font}pt/1.3 Arial,Tahoma,sans-serif;overflow-wrap:anywhere;-webkit-print-color-adjust:exact;print-color-adjust:exact}
  bdi{font-variant-numeric:tabular-nums}
  .invoice-header{margin-bottom:${narrow ? 3 : 6}mm;break-inside:avoid}
  .banner-row{width:${o.bannerWidth}%;margin-inline:auto;line-height:0}
  .banner{display:block;width:100%;height:${o.bannerHeight == null ? 'auto' : o.bannerHeight + 'mm'};max-height:${o.bannerHeight == null ? bannerMaxHeight + 'mm' : 'none'};object-fit:${o.bannerHeight == null ? 'contain' : 'fill'}}
  .identity-row{display:flex;align-items:center;justify-content:center;gap:3mm;text-align:center}
  .banner-row+.identity-row{margin-top:1mm}
  .identity-row .logo{max-width:22%;max-height:20mm;object-fit:contain}
  .split .identity,.split .contact{flex:1}
  .contact{min-width:0;background:${o.color ? '#e2eafa' : '#eee'};border:.35mm solid ${o.color ? '#536883' : '#666'};padding:1.2mm 2mm;font-size:.9em}
  .identity{font-size:.95em;white-space:pre-line;min-width:0}
  .identity strong{font-size:1.4em}
  .watermark{position:fixed;inset:16% 10% 12%;display:flex;align-items:center;justify-content:center;z-index:-1;opacity:.12}
  .watermark img{width:100%;height:100%;object-fit:contain}
  img{${o.color ? '' : 'filter:grayscale(1)'}}
  .details{display:flex;justify-content:space-between;align-items:start;margin:0 0 1.8mm;break-inside:avoid;gap:3%}
  .recipient{width:59%}.reference{width:36%}
  h1{font-size:1em;font-weight:normal;line-height:1.4;margin:0 0 2mm 0;width:fit-content;
    padding:.85mm 5mm;background:var(--pink);color:#fff;box-shadow:-2mm 0 color-mix(in srgb,var(--pink) 55%,white),-4mm 0 color-mix(in srgb,var(--pink) 29%,white),-6mm 0 color-mix(in srgb,var(--pink) 12%,white)}
  .field{display:grid;align-items:center;grid-template-columns:6em minmax(0,1fr);gap:1mm;margin-top:.8mm}
  .field bdi{background:#eee;padding:.85mm 1mm;text-align:right}
  table{width:100%;border-collapse:collapse;table-layout:fixed}
  thead{display:table-header-group}
  tr{break-inside:avoid}
  th,td{border:var(--rule);text-align:center;padding:${narrow ? '.55mm .45mm' : '.77mm .9mm'};vertical-align:middle}
  th{background:var(--shade);font-weight:normal;padding-block:1.6mm}
  td.col-item_name,td.col-notes{text-align:right}
  td.col-line_total,td.col-unit_price{font-variant-numeric:tabular-nums}
  .accounts{margin-top:1.6mm;break-inside:avoid}
  .account-row{display:grid;grid-template-columns:65% 35%}
  .account-row+.account-row{margin-top:-.2mm}
  .account-row:first-child{margin-bottom:1.2mm}
  .pair{display:grid;grid-template-columns:35% minmax(0,1fr);height:100%;border:var(--rule)}
  .pair span,.pair strong{display:flex;align-items:center;padding:.7mm 1mm;font-weight:normal}
  .pair span{border-left:var(--rule)}
  .pair strong{justify-content:center;flex-wrap:wrap}
  .pair.count{width:36%;grid-template-columns:55% 45%}
  .pair.total_amount{background:var(--shade)}
  .end{display:flex;justify-content:space-between;gap:3mm;margin-top:2mm;break-inside:avoid}
  .note{white-space:pre-line}
  .signature{width:34%;flex:none}
  .signature div{display:flex;gap:1mm;align-items:baseline;margin-bottom:2mm}
  .signature div::after{content:"";flex:1;border-bottom:.35mm dotted #444}
  .code{width:fit-content;max-width:30mm;text-align:center;font-size:.8em;break-inside:avoid}
  .code img{display:block;width:19mm;margin:auto;image-rendering:pixelated}
  ${narrow ? '.recipient,.reference{width:49%}.field{display:block}.field bdi{display:block}.account-row{grid-template-columns:53% 47%}.pair.count{width:80%}.pair{grid-template-columns:40% 60%}.signature{width:43%}' : ''}
  </style></head><body>
  ${watermark}${header}${invoiceDetails(invoice, show)}
  <table>${colgroup}<thead><tr>${cells.map(([key, label]) => '<th class="col-' + key + '">' + esc(label) + '</th>').join('')}</tr></thead><tbody>${rows}</tbody></table>
  <footer>${accounts(invoice, show)}
  ${note || signature || code ? '<div class="end"><div>' + note + code + '</div>' + signature + '</div>' : ''}
  </footer></body></html>`;
}
module.exports = { normalize, render };
