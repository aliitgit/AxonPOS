const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const { setTimeout: delay } = require('node:timers/promises');

async function launch() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'axon-print-'));
  try {
    const { build } = await import('vite');
    await build({
      define: { 'process.env.NODE_ENV': JSON.stringify('production') },
      logLevel: 'error',
      build: {
        outDir: root,
        emptyOutDir: false,
        lib: {
          entry: path.join(__dirname, 'sales-print.fixture.jsx'),
          name: 'SalesTest',
          formats: ['iife'],
          fileName: () => 'fixture.js',
        },
      },
    });
    fs.writeFileSync(
      path.join(root, 'index.html'),
      '<meta charset=utf-8><div id=root></div><script src=fixture.js></script>',
    );
    const env = { ...process.env, AXON_PRINT_FIXTURE: root };
    delete env.ELECTRON_RUN_AS_NODE;
    for (const stage of ['workflow', 'restart']) {
      const run = require('node:child_process').spawnSync(require('electron'), [__filename, stage], {
        env,
        stdio: 'inherit',
        timeout: 90000,
      });
      assert.equal(run.status, 0, String(run.error || 'Electron tests failed'));
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}
async function run() {
  const { app, BrowserWindow, dialog, ipcMain } = require('electron');
  const root = process.env.AXON_PRINT_FIXTURE;
  app.setPath('userData', path.join(root, 'profile'));
  await app.whenReady();
  const win = new BrowserWindow({
    show: false,
    width: 1280,
    height: 720,
    webPreferences: {
      plugins: true,
      preload: path.resolve(__dirname, '../electron/printing/preload.printing.cjs'),
    },
  });
  win.webContents.on('console-message', (event) => {
    if (event.level === 'error') console.error(event.message);
  });
  const index = path.join(root, 'index.html');
  const paths = {
    getConfigPath: () => root,
    getPrinterSettingsPath: () => path.join(root, 'printers.json'),
    getPaths: () => ({ exports: root }),
  };
  require('../electron/printing/printer.ipc.cjs').registerPrinterIpc({
    paths,
    getMainWindow: () => win,
    trustedURL: require('node:url').pathToFileURL(index).href,
  });
  let license = { valid: true, state: 'active' };
  ipcMain.handle('axon:license:status', () => license);
  ipcMain.handle('updates:snapshot', () => ({ status: 'idle', appVersion: '1.0.11' }));
  ipcMain.handle('backend-url', () => 'http://fixture.invalid');
  const evaluate = async (s) => {
    try {
      return await win.webContents.executeJavaScript(s);
    } catch (e) {
      throw new Error(s.slice(0, 110) + ' ' + e.message);
    }
  };
  const buttons = "Array.from(document.querySelectorAll('button'))";
  const btn = (t) => buttons + '.find(b=>b.textContent.trim()===' + JSON.stringify(t) + ')';
  async function until(expr) {
    for (let i = 0; i < 120; i++) {
      if (await evaluate(expr)) return;
      await delay(80);
    }
    throw Error(expr + ' ' + (await evaluate('document.body.innerText.slice(-1000)')));
  }
  async function click(t) {
    await until(btn(t) + ' && !' + btn(t) + '.disabled');
    await evaluate(btn(t) + '.click()');
  }
  const preview = () => until("document.querySelector('iframe')?.src.startsWith('blob:')");
  const job = () => evaluate('log.jobs.at(-1).invoice');
  const close = () => evaluate("document.querySelector('dialog button[aria-label=إغلاق]').click()");
  await win.loadFile(index);
  await preview();
  // Wait for Chromium's PDF viewer (its toolbar supplies zoom, fit and page navigation).
  for (
    let i = 0;
    i < 40 && !win.webContents.mainFrame.framesInSubtree.some((f) => f.url.startsWith('chrome-extension:'));
    i++
  )
    await delay(50);
  assert.ok(win.webContents.mainFrame.framesInSubtree.some((f) => f.url.startsWith('chrome-extension:')));
  if (process.argv.includes('restart')) {
    const restored = await evaluate('axonPrinting.documentSettings()');
    assert.equal(restored.paper, 'Custom');
    assert.equal(restored.orientation, 'landscape');
    assert.equal(restored.bannerWidth, 75);
    assert.equal(restored.bannerHeight, 18);
    assert.equal(restored.visible.header, false);
    console.log('PASS: saved paper and template settings on Electron restart');
    app.exit(0);
    return;
  }
  assert.equal((await job()).invoice_number, 'DEMO-001');
  await click('حفظ الإعدادات');
  await until("document.body.innerText.includes('تم حفظ تفضيلات الطباعة')");
  const options = await evaluate('axonPrinting.documentSettings()');
  assert.equal(options.visible.show_banner, false);
  const { normalize, render } = require('../electron/printing/SalesListPrintTemplate.cjs');
  const invoice = {
    invoice_number: '42',
    items: Array.from({ length: 300 }, (_, i) => ({
      item_name: 'اسم ' + i,
      quantity: 1.23456789,
      unit_price: 52.25,
    })),
  };
  const paper = normalize({
    ...options,
    paper: 'Custom',
    width: 100,
    bannerWidth: 75,
    bannerHeight: 18,
    height: 160,
    orientation: 'landscape',
    visible: { ...options.visible, header: false, unit_price: false },
  });
  const html = render(invoice, { project_name: 'PROJECT-HIDDEN' }, paper);
  assert.ok(!html.includes('PROJECT-HIDDEN') && !html.includes('52.25') && html.includes('1.23456789'));
  assert.throws(() => normalize({ ...options, font: 900 }));
  assert.ok(
    html.includes('.banner-row{width:75%') && html.includes('height:18mm;max-height:none;object-fit:fill'),
  );
  assert.throws(() => normalize({ ...options, bannerWidth: 101 }));
  assert.throws(() => normalize({ ...paper, bannerHeight: 200 }));
  const sale = {
    invoice_number: '42',
    draft: 'مسودة غير محفوظة',
    warehouse_name: 'مخزن عام',
    customer_name: 'عميل',
    customer_address: 'بغداد',
    customer_phone: '07701234567',
    payment_method: 'جزئي',
    total_amount: 2500,
    outstanding_amount: 1500,
    amount_received: 1000,
    count: 5,
    previous: 4000,
    after: 5500,
    items: [{ item_name: 'ورق', quantity: 5, warehouse: 'مخزن فرعي', line_total: 2500 }],
  };
  const credit = render(sale, {}, options);
  assert.match(credit, /قائمة بيع آجل/);
  assert.doesNotMatch(credit, /مسودة|غير محفوظة|مخزن عام/);
  assert.match(credit, /<td class="col-warehouse"><bdi>مخزن فرعي/);
  assert.match(credit, /الطلب السابق.*4,000/);
  assert.match(credit, /الطلب الكلي.*5,500/);
  assert.match(credit, /عدد المواد.*<bdi>5<\/bdi>/);
  assert.match(render({ ...sale, outstanding_amount: 0 }, {}, options), /قائمة بيع نقدي/);
  const payload = JSON.stringify({ invoice, project: {}, options: paper });
  dialog.showSaveDialog = async () => ({ filePath: path.join(root, 'document.pdf') });
  await evaluate("axonPrinting.document('pdf'," + payload + ')');
  const pdf = fs.readFileSync(path.join(root, 'document.pdf')).toString('latin1');
  assert.ok(pdf.startsWith('%PDF') && (pdf.match(/\/Type \/Page\b/g) || []).length > 2);
  const box = pdf.match(/\/MediaBox\s*\[0 0 ([\d.]+) ([\d.]+)\]/);
  assert.ok(
    box &&
      Math.abs(Number(box[1]) - (160 * 72) / 25.4) < 2 &&
      Math.abs(Number(box[2]) - (100 * 72) / 25.4) < 2,
  );
  dialog.showSaveDialog = async () => ({ canceled: true });
  assert.equal(await evaluate("axonPrinting.document('pdf'," + payload + ')'), false);
  await assert.rejects(evaluate("axonPrinting.document('print'," + payload + ')'));
  await evaluate("mountFixture('sale')");
  await click('طباعة فقط');
  await preview();
  await evaluate("window.openPreview=document.querySelector('dialog[open]');true");
  license = { valid: false, state: 'missing_usb' };
  win.webContents.send('axon:license:state', license);
  await until(
    "document.querySelector('#license-title') && document.querySelectorAll('dialog[open]').length===2",
  );
  assert(await evaluate("openPreview.closest('[inert]') && !openPreview.contains(document.activeElement)"));
  license = { valid: true, state: 'active' };
  win.webContents.send('axon:license:state', license);
  await until(
    "!document.querySelector('#license-title') && document.querySelector('dialog[open]')===openPreview",
  );
  console.log('PASS license lock above open print preview and resume');
  assert.equal((await job()).items[0].unit_price, 17.25);
  assert.equal((await job()).draft, undefined);
  assert.deepEqual(await evaluate('log.writes'), []);
  await close();
  await click('بيع فقط');
  await until(
    "log.writes.length===1 && !document.querySelector('dialog') && " + btn('بيع فقط') + '?.disabled',
  );
  await evaluate("mountFixture('sale');window.failSave=true");
  await click('بيع وطباعة');
  await until('log.writes.length===2 && ' + btn('بيع وطباعة') + '?.disabled === false');
  assert.equal(await evaluate("!!document.querySelector('dialog')"), false);
  await evaluate('window.failSave=false');
  await click('بيع وطباعة');
  await preview();
  assert.equal((await job()).items[0].unit_price, 13);
  assert.equal((await job()).invoice_number, 'INV-42');
  await evaluate(
    "let select=document.querySelector('dialog select');select.value='@default';select.dispatchEvent(new Event('change',{bubbles:true}))",
  );
  await preview();
  await click('طباعة القائمة');
  await until("document.body.innerText.includes('فشل طباعة تجريبي')");
  assert.ok(await evaluate("document.querySelector('dialog').innerText.includes('تم حفظ البيع')"));
  await click('إعادة محاولة الطباعة');
  await close();
  assert.equal(await evaluate('log.writes.length'), 3);
  await evaluate("mountFixture('edit')");
  await click('طباعة فقط');
  await preview();
  assert.equal((await job()).draft, undefined);
  await close();
  await click('حفظ وطباعة');
  await preview();
  await close();
  assert.deepEqual(await evaluate('log.writes'), ['POST', 'POST', 'POST', 'PUT']);
  await evaluate(
    "mountFixture('sale'); sessionStorage.setItem('sales_lists_tab_state_v1:other','other-draft')",
  );
  await click('القوائم السابقة');
  await click('طباعة');
  await preview();
  assert.equal((await job()).items[0].unit_price, 13);
  assert.equal(await evaluate("sessionStorage.getItem('sales_lists_tab_state_v1:other')"), 'other-draft');
  assert.deepEqual(await evaluate('log.writes'), ['POST', 'POST', 'POST', 'PUT']);
  await close();
  await click('طباعة فقط');
  await preview();
  assert.equal((await job()).items[0].unit_price, 17.25);
  await close();
  console.log('PASS: history and open draft isolation');

  // A printer mock records submissions and never reaches the system spooler.
  const configure = async (changes) =>
    evaluate('axonPrinting.saveDocument(' + JSON.stringify({ ...options, ...changes }) + ')');
  const jobs = () => evaluate("log.jobs.filter(j=>j.action==='print').length");
  const setDefault = () =>
    evaluate(
      "(()=>{const s=document.querySelector('dialog select');s.value='@default';s.dispatchEvent(new Event('change',{bubbles:true}));})()",
    );
  const doubleClick = async (label) => {
    await until(btn(label) + ' && !' + btn(label) + '.disabled');
    await evaluate('(()=>{const b=' + btn(label) + '; b.click(); b.click();})()');
  };
  await configure({ printAfterSale: true, deviceName: '@default' });
  const before = await jobs();
  await evaluate("window.delaySave=true;window.holdPrinter=true;mountFixture('sale')");
  await doubleClick('بيع وطباعة');
  await until('typeof confirmSale==="function"');
  assert.equal(await evaluate('log.writes.length'), 5);
  assert.equal(await jobs(), before);
  await until(
    "Object.keys(sessionStorage).some(key => key.startsWith('sales_lists_tab_state') && sessionStorage.getItem(key).includes('\"uncertainSave\":true'))",
  );
  await evaluate('window.delaySave=false;confirmSale()');
  await until('typeof finishJob==="function"');
  assert.equal(await jobs(), before + 1);
  assert.ok(await evaluate("document.querySelector('dialog').innerText.includes('INV-42')"));
  assert.ok(await evaluate("document.querySelector('dialog button[aria-label=إغلاق]').disabled"));
  await evaluate('window.holdPrinter=false;finishJob(true)');
  await until(
    "!document.querySelector('dialog') && document.activeElement.getAttribute('role')==='combobox'",
  );
  await click('إعادة الطباعة');
  await preview();
  assert.equal(await jobs(), before + 1);
  assert.equal(await evaluate('log.writes.length'), 5);
  await close();

  await configure({ printAfterSale: true, deviceName: '' });
  await evaluate("mountFixture('sale')");
  await click('بيع وطباعة');
  await preview();
  await click('طباعة القائمة');
  await until("document.querySelector('dialog').innerText.includes('اختر الطابعة')");
  assert.equal(await jobs(), before + 1);
  await click('متابعة دون طباعة');
  assert.equal(await evaluate('log.writes.length'), 6);

  await evaluate("mountFixture('sale');window.printSuccess=true");
  await click('طباعة فقط');
  await preview();
  await setDefault();
  await doubleClick('تأكيد البيع والطباعة');
  await until("log.writes.length===7 && !document.querySelector('dialog')");
  assert.equal(await jobs(), before + 2);
  assert.equal((await job()).invoice_number, 'INV-42');
  assert.equal((await job()).items[0].unit_price, 13);

  await evaluate("mountFixture('sale');window.failDetails=true");
  await click('بيع وطباعة');
  await until('!!' + btn('إعادة جلب القائمة'));
  assert.ok(await evaluate("document.querySelector('dialog').innerText.includes('تم حفظ البيع')"));
  await evaluate('window.failDetails=false');
  await click('إعادة جلب القائمة');
  await preview();
  await close();
  assert.equal(await evaluate('log.writes.length'), 8);

  await evaluate("mountFixture('sale');window.disconnect=true");
  await click('بيع وطباعة');
  await until("document.body.innerText.includes('تعذر تأكيد الحفظ')");
  await evaluate('window.confirm=()=>false;window.disconnect=false');
  await click('بيع وطباعة');
  assert.equal(await evaluate('log.writes.length'), 9);
  assert.equal(await jobs(), before + 2);
  await evaluate('window.confirm=()=>true;window.printSuccess=false');
  await configure({ printAfterSale: true, deviceName: '@default' });
  await evaluate("mountFixture('edit')");
  await click('حفظ وطباعة');
  await preview();
  await until("document.querySelector('dialog').innerText.includes('فشل طباعة تجريبي')");
  assert.ok(await evaluate("document.querySelector('dialog').innerText.includes('تم حفظ التعديلات')"));
  assert.equal(await jobs(), before + 3);
  await evaluate('window.printSuccess=true');
  await doubleClick('إعادة محاولة الطباعة');
  await until("!document.querySelector('dialog')");
  assert.equal(await jobs(), before + 4);
  assert.equal(await evaluate('log.writes.length'), 10);
  assert.equal(await evaluate('log.writes.at(-1)'), 'PUT');

  await evaluate("mountFixture('sale')");
  await click('طباعة فقط');
  await preview();
  await click('طباعة دون حفظ');
  await until("!document.querySelector('dialog')");
  assert.equal(await evaluate('log.writes.length'), 10);
  assert.equal(await jobs(), before + 5);
  await click('جزئي');
  await click('طباعة فقط');
  await preview();
  await click('تأكيد البيع والطباعة');
  await until("document.querySelector('dialog').innerText.includes('المبلغ المدفوع')");
  assert.equal(await evaluate('log.writes.length'), 10);
  assert.equal(await jobs(), before + 5);
  await close();
  console.log(
    'PASS: double clicks, server delay, direct print, missing printer, focus, draft commit, detail retry and lost response',
  );
  await evaluate('axonPrinting.saveDocument(' + JSON.stringify(paper) + ')');
  console.log(
    'PASS: settings, PDF pagination and size, printerless export, draft, sale, edit, print retry and cancellation',
  );
  app.exit(0);
}
(process.versions.electron ? run() : launch()).catch((e) => {
  console.error(e);
  if (process.versions.electron) require('electron').app.exit(1);
  else process.exitCode = 1;
});
