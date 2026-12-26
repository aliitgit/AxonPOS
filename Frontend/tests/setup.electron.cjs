// Run after npm run build with node tests/setup.electron.cjs
const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { pathToFileURL } = require('node:url');
const assert = require('node:assert/strict');
const { setTimeout: delay } = require('node:timers/promises');
const { registerSetupIpc } = require('../electron/core/setup.ipc.cjs');
const { createPathManager } = require('../electron/core/paths.cjs');
const { registerPrinterIpc } = require('../electron/printing/printer.ipc.cjs');
const { createUpdater } = require('../updater.cjs');

if (!process.versions.electron) {
  const { spawnSync } = require('node:child_process');
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'axon-ui-'));
  try {
    const env = { ...process.env, AXON_TEST_PROFILE: temp };
    delete env.ELECTRON_RUN_AS_NODE;
    for (const stage of process.env.AXON_LIVE_URL ? ['live'] : ['first', 'restart']) {
      const child = spawnSync(require('electron'), [__filename, stage], {
        env,
        stdio: 'inherit',
        timeout: process.env.AXON_LIVE_URL ? 100000 : 30000,
      });
      assert.equal(child.status, 0, String(child.error || stage));
    }
  } finally {
    fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
  return;
}
const root = process.env.AXON_TEST_PROFILE;
app.setPath('userData', root);
const index = path.resolve(__dirname, '../dist/index.html');
const home = path.join(root, 'home');
fs.mkdirSync(home, { recursive: true });
// Separate the test profile from the selected storage directory.
const profile = path.join(root, 'profile');
fs.mkdirSync(profile, { recursive: true });
const paths = createPathManager({
  getPath: (key) => ({ home, userData: profile })[key] || app.getPath(key),
  getAppPath: () => app.getAppPath(),
});

function checkShortcut() {
  if (process.platform !== 'win32') return;
  const { shortcut } = require('../electron/core/setup.windows.cjs');
  const { shell } = require('electron');
  const testApp = { isPackaged: true, getPath: (key) => (key === 'desktop' ? home : app.getPath(key)) };
  const state = shortcut(testApp, shell);
  // Respect a public shortcut on the test PC, too.
  if (state === 'available') {
    assert.equal(shortcut(testApp, shell, true), 'exists');
    assert.equal(shortcut(testApp, shell, true), 'exists');
    assert.equal(fs.readdirSync(home).filter((v) => v.endsWith('.lnk')).length, 1);
    console.log('PASS temporary Windows desktop shortcut, no duplicates');
  } else assert.ok(['occupied', 'exists'].includes(state));
}

async function run() {
  checkShortcut();
  const win = new BrowserWindow({
    show: false,
    width: 1280,
    height: 720,
    frame: false,
    webPreferences: {
      backgroundThrottling: false,
      preload: path.resolve(__dirname, '../electron/printing/preload.printing.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  const context = { paths, trustedURL: pathToFileURL(index).href, getMainWindow: () => win };
  let starts = 0;
  const live = process.argv.includes('live');
  const url = process.env.AXON_LIVE_URL;
  const nonce = process.env.AXON_LIVE_NONCE;
  if (live) {
    assert.match(url, /^http:\/\/127\.0\.0\.1:\d+$/);
    ipcMain.handle('backend-url', () => url);
    win.webContents.session.webRequest.onBeforeSendHeaders({ urls: [url + '/*'] }, (info, cb) => {
      if (info.webContentsId === win.webContents.id && info.method !== 'OPTIONS')
        info.requestHeaders['X-Axon-Client'] = nonce;
      cb({ requestHeaders: info.requestHeaders });
    });
  }
  let attempts = 0;
  registerSetupIpc({
    ...context,
    async checkDatabase() {
      if (live) {
        const res = await fetch(url + '/api/health', { headers: { 'X-Axon-Client': nonce } });
        const health = await res.json();
        assert.ok(health.db && health.schema_version > 0);
        return {
          status: 'ready',
          connected: true,
          done: health.schema_version,
          total: health.schema_version,
          database: { database: 'CasherDB_QA', server: '127.0.0.1', auth: 'Windows' },
        };
      }
      attempts++;
      if (attempts === 1) return { status: 'failed', code: 'connection' };
      if (attempts === 2) return { status: 'waiting-for-admin', connected: true, total: 5, done: 4 };
      return {
        status: 'ready',
        connected: true,
        done: 5,
        total: 5,
        database: { database: 'QA', server: 'localhost', auth: 'Windows' },
      };
    },
    onReady() {
      starts++;
      registerPrinterIpc({ ...context, requireSession: async () => {} });
      const updater = createUpdater({ app, logPath: path.join(paths.getLogsPath(), 'updater.log') });
      ipcMain.handle('updates:snapshot', updater.snapshot);
      ipcMain.handle('axon:schema:snapshot', () => ({ status: 'ready' }));
    },
  });
  const evaluate = async (script) => {
    try {
      return await win.webContents.executeJavaScript(script);
    } catch {
      throw new Error(
        'Electron action failed: ' +
          script.split('=')[0].slice(0, 66) +
          ' / ' +
          (await win.webContents.executeJavaScript("document.querySelector('.au-panel h1')?.innerText")),
      );
    }
  };
  async function until(condition) {
    for (let i = 0; i < 100; i++) {
      if (await evaluate(condition)) return;
      await delay(100);
    }
    throw new Error(
      'Timeout: ' + condition + ' ' + (await evaluate('document.body.innerText.slice(0, 500)')),
    );
  }
  await win.loadFile(index);
  if (process.argv.includes('restart')) {
    await until("!!document.querySelector('input[type=password]')");
    assert.equal(starts, 1);
    assert.equal(paths.getDataPath(), path.join(home, 'بيانات الجهاز'));
    if (fs.existsSync(paths.getPrinterSettingsPath())) {
      assert.ok((await evaluate('window.axonPrinting.getSettings()')).a4.deviceName);
    }
    console.log('PASS: fresh Electron process restored storage and reached login');
    win.destroy();
    return;
  }
  await evaluate("localStorage.setItem('token', 'test-only')");
  await win.loadFile(index);
  const snap = async (name) => {
    if (!process.env.AXON_SETUP_IMAGES) return;
    await evaluate(
      'document.fonts.ready.then(()=>document.getAnimations().filter(a=>a.effect.getTiming().iterations===1).forEach(a=>a.finish()))',
    );
    for (let i = 0; i < 6; i++) {
      try {
        await win.webContents.capturePage();
        break;
      } catch {
        await delay(120);
      }
    }
    await delay(350);
    await win.webContents.capturePage();
    await delay(150);
    const p = await win.webContents.capturePage();
    fs.writeFileSync(
      path.join(process.env.AXON_SETUP_IMAGES, name + '.png'),
      p.resize({ width: 940 }).toPNG(),
    );
  };
  const click = (label) =>
    evaluate(
      "[...document.querySelectorAll('button')].find(b => b.innerText.includes('" + label + "')).click()",
    );
  const waitFor = (text) => until('document.body.innerText.includes(' + JSON.stringify(text) + ')');
  await waitFor('بدء الإعداد');
  await snap('welcome');
  assert.equal(starts, 0);
  assert.equal(await evaluate("!!document.querySelector('input[type=password]')"), false);
  assert.equal(await evaluate("document.querySelector('main').scrollHeight <= innerHeight"), true);
  assert.ok((await evaluate("window.axonSetup.initialize('unapproved')")).error);
  await evaluate("localStorage.removeItem('token')");
  const selected = path.join(home, 'بيانات الجهاز');
  fs.mkdirSync(selected);
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [selected] });
  await click('بدء الإعداد');
  await waitFor('إضافة محطة عمل');
  if (live) {
    await click('تسجيل دخول الإدارة');
    await until("!!document.querySelector('input[name=pass]')");
    await evaluate(`document.querySelector('input[name=user]').value=${JSON.stringify(process.env.AXON_LIVE_USER)};
      document.querySelector('input[name=pass]').value=${JSON.stringify(process.env.AXON_LIVE_PASS)};
      document.querySelector('.au-access form').requestSubmit()`);
    await waitFor('تعديل هوية المشروع');
    assert.ok(await evaluate("document.querySelector('fieldset').disabled"));
  }
  await click('التالي');
  await waitFor('معاينة مباشرة');
  await click('داكن');
  await evaluate(
    "document.querySelector('[aria-label=بنفسجي]').click();const sel=document.querySelector('.au-card select');sel.selectedIndex=1;sel.dispatchEvent(new Event('change',{bubbles:true}))",
  );
  await until("document.querySelector('.au-mini.dark')?.style.getPropertyValue('--tint')==='#9333ea'");
  await snap('appearance');
  if (!live) {
    await win.loadFile(index);
    await waitFor('استئناف الإعداد');
    await click('استئناف الإعداد');
    await click('التالي');
    await until("!!document.querySelector('.au-mini.dark')");
    win.setSize(820, 610);
    await snap('small');
    assert.ok(
      await evaluate(
        "document.querySelector('.au-panel').scrollWidth <= document.querySelector('.au-panel').clientWidth+1",
      ),
    );
    win.setSize(1440, 850);
    await click('فاتح');
    await until("!!document.querySelector('.au-mini.light')");
    await click('داكن');
  }
  await click('التالي');
  await waitFor('المسار صالح');
  await click('استعراض');
  await until(
    "document.querySelector('#dataPath').value.includes('بيانات') && document.body.innerText.includes('المسار صالح')",
  );
  if (!live) {
    await win.loadFile(index);
    await waitFor('استئناف الإعداد');
    await click('استئناف الإعداد');
    await click('التالي');
    await click('التالي');
    await waitFor('المسار صالح');
    assert.equal(await evaluate("document.querySelector('#dataPath').value"), selected);
  }
  await click('التالي');
  await waitFor(live ? 'تعديل سياسة النسخ' : 'الاحتفاظ بسياسة النسخ');
  if (live) {
    await evaluate("document.querySelector('.au-toggle input').click()");
    await until("!document.querySelector('fieldset').disabled");
    await evaluate("document.querySelector('.au-toggle input').click()");
  }
  await click('التالي');
  await waitFor('اختبار الاتصال');
  await click('اختبار الاتصال');
  if (!live) {
    await waitFor('تعذّر الاتصال');
    assert.ok(!fs.existsSync(paths.bootstrapFile));
    await click('اختبار الاتصال');
    await waitFor('بانتظار جهاز الإدارة');
  }
  await waitFor('تم الاتصال بنجاح');
  await until("document.querySelector('footer .au-primary')?.disabled===false");
  await snap('database');
  await click('التالي');
  await until("document.querySelector('h1')?.innerText==='مراجعة الإعدادات'");
  await snap('review');
  await evaluate("document.querySelector('footer .au-primary').click()");
  await waitFor('أصبح Axon POS جاهزاً للعمل');
  await snap('success');
  assert.equal(await evaluate("localStorage.getItem('casher_theme')"), 'dark');
  assert.match(
    await evaluate("getComputedStyle(document.documentElement).getPropertyValue('--app-font-family')"),
    /Tajawal/,
  );
  await click('الدخول إلى النظام');
  await until("!!document.querySelector('#login-password')");
  console.log('PASS Aurora welcome, appearance, storage, backup, database, review, finalization and login');
  assert.equal(paths.getDataPath(), selected);
  const printers = await evaluate('window.axonPrinting.listPrinters()');
  console.log('Windows printers:', printers.length);
  const options = { orientation: 'portrait', copies: 1, color: false };
  const html = await evaluate('window.axonPrinting.previewA4(' + JSON.stringify(options) + ')');
  assert.ok(html.includes('100 mm'));
  if (printers.length) {
    await evaluate(
      'window.axonPrinting.saveA4Settings(' +
        JSON.stringify({ ...options, deviceName: printers[0].name }) +
        ')',
    );
  }
  const files = [paths.bootstrapFile, paths.getPrinterSettingsPath()].filter((file) => fs.existsSync(file));
  const saved = files.map((f) => fs.readFileSync(f));
  await win.loadFile(index);
  await until("!!document.querySelector('input[type=password]')");
  assert.deepEqual(
    files.map((f) => fs.readFileSync(f)),
    saved,
  );
  assert.equal(starts, 1);
  if (printers.length)
    assert.equal((await evaluate('window.axonPrinting.getSettings()')).a4.deviceName, printers[0].name);
  assert.equal((await evaluate('window.axonUpdates.snapshot()')).status, 'unsupported');
  if (process.argv.includes('live')) {
    await require('./pos.live.cjs')({ win, ipcMain, evaluate, delay });
    win.destroy();
    return;
  }
  ipcMain.handle('backend-url', () => 'http://127.0.0.1:8080');
  await evaluate(`
    window.fetch = async (url, opts) => {
      if (url.endsWith('/api/login')) return Response.json({
        success: true, token: 'test-session', user: { id: 7, username: 'qa', role_id: 1 }
      });
      if (url.endsWith('/api/logout')) {
        window.logoutSent = opts.method === 'POST' && opts.headers.Authorization === 'Bearer test-session';
        return new Promise(() => {});
      }
      return Response.json({ success: true, settings: {} });
    };
    for (const field of document.querySelectorAll('form input')) {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, 'qa');
      field.dispatchEvent(new Event('input', { bubbles: true }));
    }
    document.querySelector('form').requestSubmit();
  `);
  await until(`!!document.querySelector('button[title="تسجيل الخروج"]')`);
  await evaluate(`document.querySelector('button[title="تسجيل الخروج"]').click()`);
  await until("!!document.querySelector('#login-password') && window.logoutSent");
  assert.equal(
    await evaluate("sessionStorage.getItem('casher-token') || sessionStorage.getItem('casher-user')"),
    null,
  );
  console.log('PASS: logout returns to login while server response is pending');
  const browser = new BrowserWindow({ show: false });
  await browser.loadFile(index);
  await delay(500);
  assert.ok(
    await browser.webContents.executeJavaScript(
      "document.body.innerText.includes('المتصفح') && !document.querySelector('input[type=password]')",
    ),
  );
  browser.destroy();
  win.destroy();
  console.log('PASS: browser fallback, setup, token gate, IPC, login, preview, reload, update snapshot');
}

app.on('window-all-closed', () => {});
app
  .whenReady()
  .then(run)
  .then(() => app.exit(0))
  .catch((err) => {
    console.error(err);
    app.exit(1);
  });
