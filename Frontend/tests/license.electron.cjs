const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');
const { app, BrowserWindow, ipcMain } = require('electron');

if (!process.versions.electron) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'axon-license-'));
  const env = { ...process.env, AXON_LICENSE_PROFILE: root };
  delete env.ELECTRON_RUN_AS_NODE;
  try {
    const run = spawnSync(require('electron'), [__filename, ...process.argv.slice(2)], {
      env,
      timeout: 75000,
      stdio: 'inherit',
    });
    assert.equal(run.status, 0, String(run.error || 'Electron test failed'));
  } finally {
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 6 });
  }
  return;
}
const root = process.env.AXON_LICENSE_PROFILE;
app.setPath('userData', root);

async function run() {
  const win = new BrowserWindow({
    width: 1024,
    height: 640,
    frame: false,
    show: false,
    webPreferences: {
      backgroundThrottling: false,
      preload: path.resolve(__dirname, '../electron/printing/preload.printing.cjs'),
    },
  });
  const read = (s) => win.webContents.executeJavaScript(s);
  const text = () => read('document.body.innerText');
  async function until(s) {
    for (let i = 0; i < 200; i++) {
      if (await read('Boolean(' + s + ')')) return;
      await delay(60);
    }
    throw Error(s + ' ' + (await text()));
  }

  const { registerLicenseIpc } = require('../electron/licensing/license.ipc.cjs');
  const { authorize } = require('../electron/core/authorize.cjs');
  const index = path.resolve(__dirname, '../dist/index.html');
  const trustedURL = require('node:url').pathToFileURL(index).href;
  if (process.argv.includes('--device')) {
    const { createBackend } = require('../electron/core/backend.cjs');
    const backend = createBackend({
      binary: path.resolve(
        __dirname,
        '../release/usb-local/win-unpacked/resources/backend-bin/axon-backend.exe',
      ),
      envFile: path.resolve(__dirname, '../../Backend/.env'),
      logs: root,
      version: require('../package.json').version,
      publish: (s) => win.webContents.send('axon:schema:state', s),
      spawnChild: (bin, args, options) =>
        require('node:child_process').spawn(bin, args, {
          ...options,
          env: { ...process.env, AXON_MIGRATE: '0', PORT: '0' },
        }),
    });
    const stop = registerLicenseIpc({
      authorize: (event) => authorize(event, () => win, trustedURL),
      getBackendUrl: backend.url,
    });
    ipcMain.handle('axon:setup:get-status', () => ({ data: { state: 'ready' } }));
    ipcMain.handle('axon:schema:snapshot', backend.snapshot);
    ipcMain.handle('updates:snapshot', () => ({ status: 'idle', appVersion: '1.0.11' }));
    ipcMain.handle('backend-url', backend.url);
    backend.start();
    try {
      await win.loadFile(index);
      await until("document.querySelector('#license-title,input[type=password]')");
      const s = await read('axonLicense.recheck()');
      assert.notEqual(s.state, 'unavailable');
      assert(!s.device && !s.signature);
      await until(
        s.valid
          ? "document.querySelector('input[type=password]')"
          : "document.querySelector('dialog[open] #license-title') && !document.querySelector('input[type=password]')",
      );
      assert.equal((await fetch(backend.url() + '/api/me')).status, s.valid ? 401 : 423);
      console.log('PASS packaged backend, real USB scan, IPC and UI:', s.state, s.valid ? 'login' : 'locked');
    } finally {
      stop();
      await backend.stop();
      win.destroy();
    }
    return;
  }
  const active = {
    valid: true,
    state: 'active',
    license_id: 'test-id',
    customer: 'customer',
    device: 'secret',
    signature: 'secret',
    key_type: 'USB',
    usb_connected: true,
  };
  let state = { valid: false, state: 'missing_usb' },
    retries = 0,
    updates = 0,
    closes = 0,
    installs = 0;
  const server = require('node:http').createServer((req, res) => {
    assert.equal(req.headers['x-axon-desktop'], '1');
    if (req.url === '/license/recheck') {
      retries++;
      assert.equal(req.method, 'POST');
    } else assert.equal(req.url, '/license/status');
    if (state === null) res.writeHead(404);
    res.end(JSON.stringify(state));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  let target = base;
  const stop = registerLicenseIpc({
    authorize: (event) => authorize(event, () => win, trustedURL),
    getBackendUrl: () => target,
  });
  ipcMain.handle('axon:setup:get-status', () => ({ data: { state: 'ready' } }));
  ipcMain.handle('updates:snapshot', () => ({ status: 'idle', appVersion: '1.0.11' }));
  ipcMain.handle('updates:check', () => {
    updates++;
  });
  ipcMain.handle('updates:install', () => {
    installs++;
  });
  ipcMain.on('window-close', () => {
    closes++;
  });
  ipcMain.handle('axon:schema:snapshot', () => ({ status: 'ready' }));
  const lock = "document.querySelector('dialog[aria-labelledby=license-title][open]')";
  const login = "document.querySelector('input[type=password]')";
  const click = (label) =>
    read(
      "Array.from(document.querySelectorAll('dialog[open] button')).find(b=>b.innerText.includes(" +
        JSON.stringify(label) +
        ')).click()',
    );
  const title = (label) =>
    until("document.querySelector('#license-title')?.textContent.includes(" + JSON.stringify(label) + ')');
  async function snap(name) {
    await delay(250);
    assert(
      await read(
        lock +
          '.scrollWidth<=innerWidth && ' +
          lock +
          ".querySelector('section').getBoundingClientRect().bottom<=innerHeight",
      ),
    );
    if (!process.env.AXON_LICENSE_IMAGES) return;
    await win.webContents.capturePage();
    await delay(100);
    fs.writeFileSync(
      path.join(process.env.AXON_LICENSE_IMAGES, name + '.png'),
      (await win.webContents.capturePage()).toPNG(),
    );
  }
  await win.loadFile(index);
  await title('وصّل');
  assert.equal(await read('!!' + login), false);
  await snap('light');
  await read("localStorage.setItem('casher_theme','dark');localStorage.setItem('token','qa')");
  await win.loadFile(index);
  await title('وصّل');
  await read("localStorage.removeItem('token')");
  assert.equal(await read("document.querySelector('dialog main').dataset.theme"), 'dark');
  await read("document.querySelector('dialog').requestClose();document.elementFromPoint(3,120).click()");
  await delay(180);
  assert(await read('!!' + lock));
  await click('إعادة التحقق');
  await until("document.body.innerText.includes('لم يتم التفعيل')");
  assert.equal(retries, 1);
  await click('إغلاق البرنامج');
  await click('فحص التحديثات');
  await delay(100);
  assert.equal(closes, 1);
  assert.equal(updates, 1);
  win.webContents.send('updates:state', { status: 'ready', ready: true, version: '1.1' });
  await until("document.body.innerText.includes('تثبيت وإعادة التشغيل')");
  await click('تثبيت وإعادة التشغيل');
  await delay(100);
  assert.equal(installs, 1);
  win.webContents.send('updates:state', { status: 'installing', version: '1.1' });
  await until("document.querySelector('#installing-update-title') && !" + lock);
  win.webContents.send('updates:state', { status: 'current', version: '1.1' });
  await title('وصّل');
  state = null;
  await title('تحديث');
  target = 'https://example.invalid:5555';
  await title('الاتصال');
  target = base;
  for (const [code, msg] of Object.entries({
    expired: 'انتهت',
    hardware_mismatch: 'يطابق',
    invalid_signature: 'غير صالح',
    missing_license: 'غير موجود',
    verification_error: 'تعذّر التحقق',
  })) {
    state = { valid: false, state: code };
    await title(msg);
    assert.equal(await read('!!' + login), false);
  }
  state = active;
  await until(login);
  assert(!(await read("axonLicense.status().then(s=>JSON.stringify(s).includes('secret'))")));
  await read(
    'window.loginField=' +
      login +
      ';loginField.focus();window.sounds=0;window.AudioContext=class extends AudioContext{constructor(){super();window.sounds++}};true',
  );
  state = { valid: false, state: 'missing_usb' };
  await title('وصّل');
  await snap('dark');
  assert.equal(await read('window.sounds'), 1);
  assert(await read("loginField.closest('[inert]')!==null && !loginField.getClientRects().length"));
  assert(await read("!window.dispatchEvent(new KeyboardEvent('keydown',{key:'F3',cancelable:true}))"));
  state = active;
  await until('!' + lock);
  assert(await read('loginField===' + login + ' && loginField===document.activeElement'));
  await read("window.dispatchEvent(new Event('axon:license-required'))");
  await until(lock);
  await until('!' + lock);
  assert.equal(await read('window.sounds'), 2);
  console.log(
    'PASS real license IPC and preload, dynamic URL, updates/install, stale backend, retry, close, RTL themes, sound trigger, 423, keyboard and focus',
  );
  stop();
  server.close();
  win.destroy();
}
app.on('window-all-closed', () => {});
app
  .whenReady()
  .then(run)
  .then(() => app.exit(0))
  .catch((e) => {
    console.error(e);
    app.exit(1);
  });
