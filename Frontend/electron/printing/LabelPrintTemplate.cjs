const bwip = require('bwip-js');

const defaults = {
  deviceName: '',
  copies: 1,
  dpi: 203,
  direct: true,
  width: 50,
  height: 30,
  rotation: 0,
  direction: 'rtl',
  top: 1,
  bottom: 1,
  left: 1,
  right: 1,
  gap: 0.4,
  format: 'auto',
  barHeight: 9,
  barWidth: 100,
  currency: true,
  grouped: true,
  store: '',
  custom: '',
  logoHeight: 5,
  elements: Object.entries({
    logo: 8,
    store: 8,
    name: 10,
    unit: 8,
    price: 12,
    code: 8,
    barcode: 8,
    digits: 8,
    custom: 8,
  }).map(([key, size]) => ({
    key,
    size,
    visible: ['name', 'price', 'barcode', 'digits'].includes(key),
    bold: ['price', 'name'].includes(key),
    align: 'center',
    lines: key === 'name' ? 2 : 1,
    space: 0,
  })),
};
const sample = { name: 'ورق مكتبي أبيض', code: 'P-01', unit: 'رزمة', price: 12500, barcode: '4006381333931' };
const error = (message) => {
  throw new Error(message);
};
function number(value, min, max, integer = false) {
  if (!Number.isFinite(value) || value < min || value > max || (integer && !Number.isInteger(value)))
    error('تحقق من حدود القياسات والأرقام المدخلة.');
  return value;
}
function choice(value, allowed) {
  if (!allowed.includes(value)) error('خيار ليبل غير صالح.');
  return value;
}
function string(value, max = 250) {
  if (typeof value !== 'string' || value.length > max || value.includes('\0')) error('تحقق من النص وطوله.');
  return value;
}
function normalize(input = defaults) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) error('إعدادات الليبل غير صالحة.');
  const v = { ...defaults, ...input };
  const options = {
    deviceName: string(v.deviceName, 512),
    copies: number(v.copies, 1, 500, true),
    dpi: choice(v.dpi, [203, 300, 600]),
    direct: choice(v.direct, [true, false]),
    width: number(v.width, 10, 300),
    height: number(v.height, 10, 300),
    rotation: choice(v.rotation, [0, 90, 180, 270]),
    direction: choice(v.direction, ['rtl', 'ltr']),
    top: number(v.top, 0, 100),
    bottom: number(v.bottom, 0, 100),
    left: number(v.left, 0, 100),
    right: number(v.right, 0, 100),
    gap: number(v.gap, 0, 20),
    format: choice(v.format, ['auto', 'code128', 'ean13', 'ean8']),
    barHeight: number(v.barHeight, 2, 200),
    barWidth: number(v.barWidth, 10, 100),
    logoHeight: number(v.logoHeight, 2, 100),
    currency: choice(v.currency, [true, false]),
    grouped: choice(v.grouped, [true, false]),
    store: string(v.store),
    custom: string(v.custom),
  };
  const keys = new Set(defaults.elements.map((e) => e.key));
  if (!Array.isArray(v.elements) || v.elements.length !== keys.size) error('قائمة عناصر الليبل غير صالحة.');
  options.elements = v.elements.map((e) => {
    if (!e || !keys.delete(e.key)) error('عنصر ليبل غير صالح.');
    return {
      key: e.key,
      visible: choice(e.visible, [true, false]),
      size: number(e.size, 4, 80),
      bold: choice(e.bold, [true, false]),
      align: choice(e.align, ['left', 'center', 'right']),
      lines: number(e.lines, 1, 6, true),
      space: number(e.space, 0, 20),
    };
  });
  return options;
}
function encode(text, format) {
  if (!/^[\x20-\x7e]{1,80}$/.test(text) || !text.trim() || text !== text.trim())
    error('اختر باركوداً صالحاً من الأرقام أو الحروف والرموز الإنجليزية.');
  const bcid =
    format === 'auto'
      ? /^\d{13}$/.test(text)
        ? 'ean13'
        : /^\d{8}$/.test(text)
          ? 'ean8'
          : 'code128'
      : format;
  if (bcid !== 'code128') {
    const length = bcid === 'ean13' ? 13 : 8;
    if (
      !/^\d+$/.test(text) ||
      text.length !== length ||
      [...text].reverse().reduce((sum, d, i) => sum + Number(d) * (i % 2 ? 3 : 1), 0) % 10
    )
      error('تحقق من عدد الأرقام ورقم التحقق في EAN-' + length + '، أو اختر Code 128 للرمز الداخلي.');
  }
  const [{ sbs }] = bwip.raw({ bcid, text });
  // Keep integer printer dots per module, including blank quiet zones on both sides.
  const quiet = bcid === 'ean13' ? 11 : 10;
  let x = quiet,
    path = '';
  sbs.forEach((width, i) => {
    if (i % 2 === 0) path += 'M' + x + ' 0h' + width + 'v1h-' + width + 'Z';
    x += width;
  });
  return { modules: x + quiet, path, bcid };
}
const esc = (value) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
function render(job, action = 'preview') {
  if (
    !job ||
    typeof job !== 'object' ||
    !job.options ||
    (job.sample !== undefined && typeof job.sample !== 'boolean')
  )
    error('مهمة ليبل غير صالحة.');
  const o = normalize(job.options);
  const item =
    job.sample === true
      ? { ...sample, barcode: o.format === 'ean8' ? '96385074' : sample.barcode }
      : job.item;
  if (!item || typeof item !== 'object') error('بيانات المادة غير متاحة.');
  const project = job.project || {};
  const rotated = o.rotation % 180 !== 0;
  const width = (rotated ? o.height : o.width) - o.left - o.right;
  const height = (rotated ? o.width : o.height) - o.top - o.bottom;
  if (width < 2 || height < 2) error('الهوامش أكبر من مساحة الليبل.');
  const visible = o.elements.filter((e) => e.visible);
  if (!visible.length) error('اختر عنصراً واحداً على الأقل.');
  const needsCode = visible.some((e) => ['digits', 'barcode'].includes(e.key));
  if (
    action !== 'preview' &&
    job.sample !== true &&
    (!Number.isSafeInteger(item.id) ||
      item.id <= 0 ||
      (needsCode &&
        (!Number.isSafeInteger(item.packagingId) || item.packagingId <= 0 || item.registered !== true)))
  )
    error('احفظ المادة والباركود أولاً ثم أعد فتح تبويب الطباعة.');
  const symbol = needsCode ? encode(string(item.barcode, 80), o.format) : null;
  const values = {
    name: item.name,
    unit: item.unit,
    code: item.code,
    digits: item.barcode,
    custom: o.custom,
    store: o.store.trim() || project.project_name,
  };
  let warning = '',
    blocked = false;
  const rows = visible
    .map((e) => {
      if (
        action === 'preview' &&
        !item.id &&
        job.sample !== true &&
        ((e.key === 'name' && !item.name?.trim()) || (e.key === 'price' && !Number.isFinite(item.price)))
      )
        return '';
      let content;
      if (e.key === 'barcode') {
        const { modules, path } = symbol;
        const dots = Math.floor((((width * o.barWidth) / 100) * o.dpi) / 25.4 / modules);
        const mm = (dots * 25.4) / o.dpi;
        if (dots < 2 || mm < 0.16) {
          warning = 'الباركود ضيق جداً للمسح. زد العرض أو اختر ليبلاً أكبر.';
          blocked = true;
        } else if (mm < 0.25 || o.barHeight < 6)
          warning = 'الباركود صغير. يُفضّل زيادة أبعاده واختبار المسح.';
        const size = blocked ? (width * o.barWidth) / 100 : mm * modules;
        content =
          '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' +
          modules +
          ' 1" preserveAspectRatio="none" width="' +
          size +
          'mm" height="' +
          o.barHeight +
          'mm"><path d="' +
          path +
          '"/></svg>';
      } else if (e.key === 'logo') {
        const logo = string(project.logo_data || '', 8000000);
        if (!/^data:image\/(?:png|jpeg|webp);base64,[a-z\d+/=]+$/i.test(logo))
          error('أضف شعار المتجر في الإعدادات أو أخفِ الشعار.');
        content = '<img style="height:' + o.logoHeight + 'mm" src="' + logo + '">';
      } else {
        if (e.key === 'price') {
          if (!Number.isFinite(item.price) || item.price < 0 || item.price > 1e15)
            error('أدخل سعر بيع صالحاً.');
          values.price =
            item.price.toLocaleString('en-US', { useGrouping: o.grouped, maximumFractionDigits: 4 }) +
            (o.currency ? ' د.ع' : '');
        }
        const value = string(values[e.key] ?? '', 512);
        if (!value.trim()) error('أكمل بيانات العناصر الظاهرة أو أخفِ العنصر الفارغ.');
        content =
          '<span dir="' +
          (['digits', 'code'].includes(e.key) ? 'ltr' : o.direction) +
          '" style="-webkit-line-clamp:' +
          e.lines +
          '">' +
          esc(value) +
          '</span>';
      }
      return (
        '<div style="margin-top:' +
        e.space +
        'mm;font-size:' +
        e.size +
        'pt;font-weight:' +
        (e.bold ? 700 : 400) +
        ';text-align:' +
        e.align +
        '">' +
        content +
        '</div>'
      );
    })
    .join('');
  if (!rows) error('أكمل بيانات الليبل أو اختر عناصر أخرى.');
  if (action !== 'preview' && blocked) error(warning);
  const sheet = '<section><article>' + rows + '</article></section>';
  // A small allowance for Chromium page rounding avoids extra pages.
  const html = `<!doctype html><html dir="${o.direction}" lang="ar"><head><meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:;style-src 'unsafe-inline'">
    <style>@page{size:${o.width}mm ${o.height}mm;margin:0}
    html,body{margin:0;background:white;color:black;font-family:Tahoma,Arial,sans-serif}
    section{position:relative;width:${o.width}mm;height:${o.height - 0.35}mm;overflow:hidden}
    section+section{break-before:page}
    article{position:absolute;left:50%;top:calc(50% + 0.175mm);transform:translate(-50%,-50%) rotate(${o.rotation}deg);
      width:${width}mm;height:${height}mm;padding:${o.top}mm ${o.right}mm ${o.bottom}mm ${o.left}mm;
      display:flex;flex-direction:column;justify-content:safe center;gap:${o.gap}mm}
    div{flex:none;line-height:0}span{display:-webkit-box;-webkit-box-orient:vertical;line-height:1.18;overflow:hidden;overflow-wrap:anywhere}
    img,svg{vertical-align:top}img{max-width:100%;object-fit:contain;filter:grayscale(1) contrast(1.6)}
    </style></head><body>${sheet}</body></html>`;
  return { html, options: o, warning, blocked, format: symbol?.bcid };
}
const { labelOverflows } = require('./labelOverflow.js');
const overflowScript = '(' + labelOverflows.toString() + ')(document)';
module.exports = { normalize, render, encode, overflowScript };
