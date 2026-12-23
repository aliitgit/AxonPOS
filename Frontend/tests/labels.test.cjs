const test = require('node:test');
const assert = require('node:assert/strict');
const { normalize, render, encode } = require('../electron/printing/LabelPrintTemplate.cjs');
const item = {
  id: 11,
  packagingId: 12,
  registered: true,
  name: 'اسم اختباري',
  price: 12500,
  unit: 'درزن',
  barcode: '000123',
  code: 'CODE',
};
function options(...keys) {
  const o = normalize();
  for (const e of o.elements) e.visible = keys.includes(e.key);
  return o;
}

test('offline symbols, EAN validation and leading zeroes', () => {
  assert.equal(encode('4006381333931', 'auto').bcid, 'ean13');
  assert.equal(encode('96385074', 'auto').bcid, 'ean8');
  assert.equal(encode('000123', 'auto').bcid, 'code128');
  assert.notEqual(encode('000123', 'auto').path, encode('123', 'auto').path);
  for (const bad of ['4006381333932', '96385075', '١٢٣', 'bad\n', ''])
    assert.throws(() => encode(bad, 'auto'));
  assert.throws(() => encode('1234567', 'ean8'));
  assert.equal(encode('96385075', 'code128').bcid, 'code128');
});

test('all nine elements can stand alone, including digits without bars', () => {
  const values = {
    name: item.name,
    price: '12,500 د.ع',
    unit: item.unit,
    store: 'المتجر',
    custom: 'نص خاص',
    code: 'CODE',
    barcode: '<svg',
    digits: item.barcode,
    logo: '<img',
  };
  for (const [key, expected] of Object.entries(values)) {
    const o = options(key);
    o.custom = 'نص خاص';
    const { html } = render(
      { options: o, item, project: { project_name: 'المتجر', logo_data: 'data:image/png;base64,AAAA' } },
      'pdf',
    );
    assert(html.includes(expected), key);
    for (const [other, value] of Object.entries(values))
      if (other !== key) assert(!html.includes(value), other);
  }
  const o = options('name', 'store', 'price', 'custom');
  Object.assign(o, {
    store: 'المتجر المخصص',
    custom: '<script>alert()</script>',
    currency: false,
    grouped: false,
    rotation: 90,
  });
  o.elements.reverse();
  const html = render({ options: o, item }, 'print').html;
  assert(html.includes('المتجر المخصص'));
  assert(html.includes('12500'));
  assert(!html.includes('د.ع'));
  assert(!html.includes('<script>'));
  assert(html.indexOf('12500') < html.indexOf(item.name));
  assert(html.includes('rotate(90deg)'));
});

test('block unregistered, invalid or compressed codes, allow text-only labels', () => {
  const draft = { ...item, registered: false };
  for (const action of ['pdf', 'print']) {
    assert.throws(() => render({ options: normalize(), item: draft }, action));
    assert.throws(() => render({ options: options('digits'), item: draft }, action));
    assert.throws(() => render({ options: options('name'), item: { ...item, id: null } }, action));
    assert.throws(() =>
      render({ options: normalize(), item: { ...item, barcode: '4006381333932' } }, action),
    );
    assert.throws(() => render({ options: { ...normalize(), barWidth: 10 }, item }, action));
    assert(render({ options: options('name'), item: draft }, action).html.includes(item.name));
    assert(render({ options: options('price', 'barcode'), item }, action).html.includes('<svg'));
  }
  assert(render({ options: normalize(), item: draft }).html.includes('000123'));
  assert(render({ options: { ...normalize(), barWidth: 10 }, item }).blocked);
});

test('settings allow-list and measurement limits', () => {
  assert.deepEqual(normalize({ ...normalize(), item, barcode: 'SENSITIVE', price: 12500 }), normalize());
  for (const patch of [
    { copies: 0 },
    { copies: 1.1 },
    { copies: 501 },
    { dpi: 0 },
    { width: -2 },
    { height: NaN },
    { elements: [] },
    { direction: 'bad' },
    { rotation: 23 },
    { deviceName: 1 },
  ])
    assert.throws(() => normalize(patch));
  assert.throws(() => render({ options: { ...normalize(), top: 30 }, item }));
  assert.throws(() => render({ options: options(), item }));
});
