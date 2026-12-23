const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const { setTimeout: delay } = require('node:timers/promises');

async function launch() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'axon-labels-'));
  try {
    const { build } = await import('vite');
    await build({
      define: { 'process.env.NODE_ENV': JSON.stringify('production') },
      logLevel: 'error',
      build: {
        outDir: root,
        emptyOutDir: false,
        lib: {
          entry: path.join(__dirname, 'labels.fixture.jsx'),
          name: 'LabelsTest',
          formats: ['iife'],
          fileName: () => 'fixture.js',
        },
      },
    });
    fs.writeFileSync(
      path.join(root, 'index.html'),
      '<meta charset=utf-8><link rel=stylesheet href=' +
        fs.readdirSync(root).find((f) => f.endsWith('.css')) +
        '><div id=root></div><script src=fixture.js></script>',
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
      backgroundThrottling: false,
      plugins: true,
      preload: path.resolve(__dirname, '../electron/printing/preload.printing.cjs'),
    },
  });
  win.show = () => {};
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
  const valid = {
    valid: true,
    state: 'active',
    license_id: 'QA-01',
    customer: 'عميل تجريبي',
    key_type: 'USB',
    usb_connected: true,
    issued_at: '2025-01-01T00:00:00Z',
  };
  let current = valid;
  ipcMain.handle('axon:license:status', () => current);
  ipcMain.handle('updates:snapshot', () => ({ status: 'idle', appVersion: '1.0.11' }));
  ipcMain.handle('backend-url', () => 'http://fixture.invalid');
  const evaluate = async (s) => {
    try {
      return await win.webContents.executeJavaScript(s);
    } catch (e) {
      throw new Error(s.slice(0, 110) + ' ' + e.message);
    }
  };
  const buttons = "visible('button')";
  const btn = (t) => buttons + '.find(b=>b.textContent.trim()===' + JSON.stringify(t) + ')';
  async function until(expr) {
    for (let i = 0; i < 65; i++) {
      if (await evaluate('Boolean(' + expr + ')')) return;
      await delay(80);
    }
    throw Error(expr + ' ' + (await evaluate('document.body.innerText.slice(-1800)')));
  }
  async function click(t) {
    await until(btn(t) + ' && !' + btn(t) + '.disabled');
    await evaluate(btn(t) + '.click()');
  }

  const config = paths.getPrinterSettingsPath();
  const saved = () => JSON.parse(fs.readFileSync(config));
  const out = path.join(root, 'output.pdf');
  const qa = process.env.AXON_LABEL_QA;
  const screenshot = async (name) => {
    await delay(500);
    if (qa) await win.webContents.capturePage();
    await delay(120);
    if (qa) fs.writeFileSync(path.join(qa, name + '.png'), (await win.webContents.capturePage()).toPNG());
  };
  dialog.showSaveDialog = async () => ({ filePath: out, canceled: false });
  const restart = process.argv[2] === 'restart';
  if (!restart)
    fs.writeFileSync(
      config,
      JSON.stringify({ schemaVersion: 1, a4: null, receipt: { preserved: true }, document: { copies: 2 } }),
    );

  await win.loadFile(index);
  await until("tab('الرئيسية')");
  if (restart) {
    assert.equal(await evaluate('(async()=> (await axonPrinting.labelSettings()).copies)()'), 3);
    console.log('PASS reload local settings');
    return app.exit(0);
  }
  const set = async (t, v) =>
    evaluate('change(findField(' + JSON.stringify(t) + '),' + JSON.stringify(v) + ')');
  const open = async (id) => evaluate('openTab("' + id + '")');
  const press = async (expr) => {
    await until(expr + ' && !(' + expr + ').disabled');
    await evaluate('(' + expr + ').click()');
  };
  const removeAndReconnect = async (field) => {
    await evaluate('window.preservedField=' + field + ';true');
    const tabs = await evaluate("visible('span[title]').map(t=>t.title)");
    const cart = await evaluate("localStorage.getItem('matri-pos-active-tabs-v1')");
    current = { valid: false, state: 'missing_usb' };
    win.webContents.send('axon:license:state', current);
    await until("document.querySelector('#license-title') && preservedField.closest('[inert]')");
    assert(await evaluate("document.querySelector('dialog[open]').contains(document.activeElement)"));
    await evaluate("window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))");
    current = valid;
    win.webContents.send('axon:license:state', valid);
    await until("!document.querySelector('#license-title') && preservedField.isConnected");
    assert(await evaluate('preservedField===(' + field + ')'));
    assert.deepEqual(await evaluate("visible('span[title]').map(t=>t.title)"), tabs);
    assert.equal(await evaluate("localStorage.getItem('matri-pos-active-tabs-v1')"), cart);
    assert.deepEqual(await evaluate('logs.writes'), []);
  };
  // Exercise Electron's real document preparation without sending anything to a spooler.
  const calls = [];
  const paper = require('../electron/printing/printer.paper.cjs');
  paper.resolvePaper = async (options) => {
    if (options.width === 99) throw Error('unsupported');
    return 'virtual-label-device';
  };
  app.on('browser-window-created', (_, child) => {
    child.webContents.print = (settings, callback) => {
      calls.push(settings);
      child.webContents
        .executeJavaScript('document.querySelectorAll("section").length')
        .then((n) => callback(n === 1));
    };
  });
  const mockPrint = async (patch) =>
    evaluate(
      "(async()=>{ const options=await axonPrinting.labelSettings();Object.assign(options,{deviceName:'@default',copies:4,dpi:300}," +
        JSON.stringify(patch) +
        ");return axonPrinting.label('print',{sample:true,options})})()",
    );
  await assert.rejects(mockPrint({ width: 99 }), /unsupported/);
  assert.equal(calls.length, 0);
  assert.equal(await mockPrint({}), true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].copies, 4);
  assert.deepEqual(calls[0].dpi, { horizontal: 300, vertical: 300 });
  assert.deepEqual(calls[0].pageSize, { width: 50000, height: 30000 });
  assert.equal(calls[0].silent, true);
  const { normalize } = require('../electron/printing/LabelPrintTemplate.cjs');
  for (const keys of [['name'], ['price', 'barcode'], ['custom', 'store']]) {
    const elements = normalize().elements.map((e) => ({ ...e, visible: keys.includes(e.key) }));
    assert.equal(await mockPrint({ elements, store: 'تجربة', custom: 'عرض' }), true);
  }
  assert.equal(calls.length, 4);
  console.log(
    'PASS print dimensions, unsupported driver rejection, copies once, name-only, price+bars and store',
  );

  await open('settings');
  await press("visible('button').find(b=>b.innerText.includes('حول النظام والإصدار'))");
  await until("document.body.innerText.includes('QA-01') && document.body.innerText.includes('عميل تجريبي')");
  assert(
    await evaluate(
      "document.body.innerText.includes('بدون انتهاء') && !document.querySelector('#license-info').parentElement.querySelector('input')",
    ),
  );
  await press("visible('button').find(b=>b.innerText.includes('الطابعات والأجهزة'))");
  await click('الليبلات والباركود');
  await until("preview().includes('4006381333931')");
  await set('القياس بالملم', '30×20');
  await until("document.body.innerText.includes('المحتوى يتجاوز')");
  assert(await evaluate("btn('تصدير PDF').disabled"));
  await set('قالب سريع', 'الاسم فقط');
  await until("preview().includes('ورق') && !btn('تصدير PDF').disabled");
  assert(!(await evaluate("preview().includes('4006381333931')")));
  await set('القياس بالملم', 'custom');
  await set('العرض', '50');
  await set('الارتفاع', '30');
  await press("visible('summary').find(s=>s.innerText.includes('الدقة'))");
  await set('أعلى', '1.5');
  await set('قالب سريع', 'الاسم والسعر والباركود');
  await set('عدد النسخ', '3');
  await screenshot('settings');
  assert(await evaluate("btn('حفظ إعدادات الليبلات').getBoundingClientRect().bottom <= innerHeight"));
  await until('logs.jobs.at(-1).options.copies===3');
  await click('حفظ إعدادات الليبلات');
  await until("document.body.innerText.includes('تم حفظ القالب')");
  assert.equal(saved().label.copies, 3);
  assert.equal(saved().label.top, 1.5);
  assert.equal(saved().document.copies, 2);
  assert.equal(saved().receipt.preserved, true);
  const before = fs.readFileSync(config, 'utf8');
  await evaluate("tab('الإعدادات').querySelector('button').click()");
  await open('item');
  await press('visible(\'button[title="تعديل المادة"]\')[0]');
  await until("visible('input[name=name]')[0]?.value==='مادة الاختبار'");
  await evaluate("change(visible('input[name=name]')[0],'تعديل مؤقت')");
  await press("visible('button').find(b=>b.innerText.includes('الباركود المتعدد'))");
  await press("btn('طباعة',2)");
  await until("preview().includes('0012AB') && !btn('تصدير PDF').disabled");
  assert.equal(await evaluate('logs.jobs.at(-1).item.price'), 12500);
  assert.equal(await evaluate('logs.jobs.at(-1).item.unit'), 'درزن');
  assert.equal(await evaluate('logs.jobs.at(-1).item.name'), 'تعديل مؤقت');
  await screenshot('item');
  await set('طابعة الليبلات', '@default');
  await until("!btn('طباعة الليبلات').disabled");
  await evaluate("btn('طباعة الليبلات').click();btn('طباعة الليبلات').click()");
  await until("document.body.innerText.includes('قائمة انتظار Windows')");
  assert.equal(calls.length, 5);
  assert.equal(calls.at(-1).copies, 3);
  await set('طابعة الليبلات', '');
  await until("!btn('تصدير PDF').disabled");
  await press("visible('button[title*=الداكن]')[0]");
  await screenshot('dark');
  assert(await evaluate("btn('تصدير PDF').getBoundingClientRect().bottom <= innerHeight"));
  await evaluate("visible('summary').find(e=>e.innerText.includes('مخصصان')).click()");
  await set('اسم العرض', 'عرض خاص');
  await set('سعر العرض', '7000');
  await until("preview().includes('عرض خاص') && preview().includes('7,000')");
  assert(await evaluate("document.body.innerText.includes('12,500')"));
  await click('استعادة الإعدادات الافتراضية');
  await until("preview().includes('12,500') && !btn('تصدير PDF').disabled");
  await click('تصدير PDF');
  await until("document.body.innerText.includes('تم حفظ PDF')");
  function checkPDF(width, height, copies, code) {
    const bytes = fs.readFileSync(out);
    const pages = Array.from(bytes.toString('latin1').matchAll(/\/MediaBox\s*\[0 0 ([\d.]+) ([\d.]+)\]/g));
    console.log(
      code,
      pages.map((p) => p.slice(1)),
    );
    assert.equal(pages.length, copies);
    for (const [, w, h] of pages) {
      assert(Math.abs((+w * 25.4) / 72 - width) < 0.6);
      assert(Math.abs((+h * 25.4) / 72 - height) < 0.6);
    }
    if (qa) fs.writeFileSync(path.join(qa, code + '.pdf'), bytes);
  }
  checkPDF(50, 30, 3, '0012AB');
  await set('الباركود الحالي', '96385074');
  await until("preview().includes('96385074') && !btn('تصدير PDF').disabled");
  await click('تصدير PDF');
  await until("document.body.innerText.includes('تم حفظ PDF')");
  checkPDF(50, 30, 3, '96385074');
  await set('التعبئة', '0');
  await until("preview().includes('4006381333931') && !btn('تصدير PDF').disabled");
  assert.equal(await evaluate('logs.jobs.at(-1).item.price'), 125000);
  await set('القياس بالملم', '60×40');
  await until('logs.jobs.at(-1).options.width===60');
  await click('تصدير PDF');
  await until("document.body.innerText.includes('تم حفظ PDF')");
  checkPDF(60, 40, 3, '4006381333931');
  await set('التعبئة', '1');
  await until("preview().includes('96385074')");
  await set('عدد النسخ', '4');
  await until('logs.jobs.at(-1).options.copies===4');
  await evaluate("tab('إضافة مادة').click()");
  assert.equal(await evaluate("visible('input').some(i=>i.value==='0012AB')"), true);
  await press("btn('طباعة',0)");
  await until("preview().includes('4006381333931')");
  assert.equal(await evaluate("findField('عدد النسخ').value"), '3');
  await click('رجوع');
  await evaluate("tab('طباعة باركود').click()");
  await until("findField('عدد النسخ')?.value==='4'");
  await click('استعادة الإعدادات الافتراضية');
  await until("findField('عدد النسخ')?.value==='3'");
  await click('رجوع');
  await evaluate("change(visible('input').find(i=>i.value==='0012AB'),'UNSAVED')");
  await press("btn('طباعة',2)");
  await until("preview().includes('UNSAVED')");
  assert.equal(await evaluate("btn('تصدير PDF').disabled"), true);
  await click('رجوع');
  assert.equal(await evaluate("visible('input').some(i=>i.value==='UNSAVED')"), true);
  await evaluate("tab('إضافة مادة').querySelector('button').click()");
  console.log('PASS item form, packaging, barcode, tabs, preview-only drafts, defaults');
  await open('sales');
  await press('visible(\'button[title="تفاصيل وتعديل المادة"]\')[0]');
  await press("visible('button').find(b=>b.innerText.includes('التعبئات والمخزون'))");
  await click('0012AB');
  await evaluate("change(visible('input[placeholder*=باركود]')[1],'KEEP')");
  await removeAndReconnect("visible('input').find(i=>i.value==='KEEP')");
  console.log('PASS license info and removal inside an edited invoice, tabs and unsaved changes');
  await press("btn('طباعة',1)");
  await until("preview().includes('0012AB') && !btn('تصدير PDF').disabled");
  assert.equal(await evaluate('logs.jobs.at(-1).item.price'), 12500);
  await evaluate('revoke()');
  await click('تصدير PDF');
  await until("document.body.innerText.includes('لم يعد الباركود')");
  await click('رجوع');
  await until("visible('input').some(i=>i.value==='KEEP')");
  assert(
    await evaluate("document.body.innerText.includes('250,000')||document.body.innerText.includes('250000')"),
  );
  assert.deepEqual(await evaluate('logs.writes'), []);
  assert.equal(fs.readFileSync(config, 'utf8'), before);
  console.log('PASS sales modal, draft, invoice, stale registration, no writes');
  await evaluate("tab('قوائم المبيعات').querySelector('button').click()");
  for (const [id, title, tab] of [
    ['pos', 'تفاصيل وتعديل المادة', 'الكاشير'],
    ['warehouse-count', 'تعديل بيانات المادة', 'جرد مخزني'],
  ]) {
    await open(id);
    if (id === 'pos') {
      const row = `visible('button[title="تفاصيل وتعديل المادة"]')[0]`;
      await until(row);
      // POS hydrates available stock asynchronously after the tab first opens.
      await until("JSON.parse(localStorage.getItem('matri-pos-active-tabs-v1'))[0].cart[0].availableStock===99");
      await removeAndReconnect(row);
      assert.equal(
        await evaluate("JSON.parse(localStorage.getItem('matri-pos-active-tabs-v1'))[0].cart[0].qty"),
        2,
      );
      console.log('PASS license lock and resume POS cart');
    }
    await press('visible(\'button[title="' + title + '"]\')[0]');
    await press("visible('button').find(b=>b.innerText.includes('التعبئات والمخزون'))");
    await click('96385074');
    await press('visible(\'button[title="طباعة ليبل درزن"]\')[0]');
    await until("preview().includes('96385074') && !btn('تصدير PDF').disabled");
    await click('رجوع');
    await until("btn('96385074')");
    if (id === 'pos')
      assert.equal(
        await evaluate("JSON.parse(localStorage.getItem('matri-pos-active-tabs-v1'))[0].cart[0].qty"),
        2,
      );
    await evaluate("tab('" + tab + "').querySelector('button').click()");
  }
  console.log('PASS POS cart and warehouse count');
  await open('item-add');
  await press("visible('button').find(b=>b.innerText.includes('الباركود المتعدد'))");
  await until("visible('input[placeholder*=الباركود]').length===1");
  await evaluate("change(visible('input[placeholder*=الباركود]')[0],'0012AB')");
  await click('طباعة');
  await until("preview().includes('0012AB')");
  assert.equal(await evaluate("btn('تصدير PDF').disabled"), true);
  assert.deepEqual(await evaluate('logs.writes'), []);
  console.log('PASS unsaved new item');
  app.exit(0);
}
(process.versions.electron ? run() : launch()).catch((e) => {
  console.error(e);
  if (process.versions.electron) require('electron').app.exit(1);
  else process.exitCode = 1;
});
