// Run after npm run build and npm run build:backend. Standalone, isolated UI test.
// Optional AXON_TEST_DATABASE must point to a disposable AxonMigrationQA restore.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawn, spawnSync } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');
const { app, BrowserWindow, ipcMain } = require('electron');
const { createBackend } = require('../electron/core/backend.cjs');
if (!process.versions.electron) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'axon-schema-'));
  const env = { ...process.env, AXON_SCHEMA_PROFILE: root };
  delete env.ELECTRON_RUN_AS_NODE;
  try {
    const run = spawnSync(require('electron'), [__filename], { env, timeout: 75000, stdio: 'inherit' });
    assert.equal(run.status, 0, String(run.error || 'Electron test failed'));
  } finally {
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 6 });
  }
  return;
}
const root = process.env.AXON_SCHEMA_PROFILE;
app.setPath('userData', root);
let backend;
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
  const button =
    "Array.from(document.querySelectorAll('button')).find(b=>b.textContent.includes('إعادة المحاولة'))";
  const login = "document.querySelector('input[type=password]')";
  const snap = async (name) => {
    if (!process.env.AXON_SCHEMA_IMAGES) return;
    await delay(350);
    await win.webContents.capturePage();
    await delay(120);
    fs.writeFileSync(
      path.join(process.env.AXON_SCHEMA_IMAGES, name + '.png'),
      (await win.webContents.capturePage()).toPNG(),
    );
  };
  let state = {
    status: 'waiting-for-lock',
    total: 4,
    done: 1,
    current: '002_example.sql',
    connected: true,
    version: '1.0.11',
    backup: 'none',
  };
  function publish(s) {
    state = s;
    win.webContents.send('axon:schema:state', s);
  }
  let retries = 0;
  ipcMain.handle('axon:setup:verify-station', () => ({ data: { state: 'ready' } }));
  ipcMain.handle('axon:setup:get-status', () => ({ data: { state: 'ready' } }));
  ipcMain.handle('updates:snapshot', () => ({ status: 'idle', appVersion: '1.0.11' }));
  ipcMain.handle('axon:schema:snapshot', () => state);
  ipcMain.handle('axon:schema:retry', () => {
    retries++;
    if (backend) return backend.retry();
    publish({ ...state, status: 'checking' });
    return state;
  });
  const index = path.resolve(__dirname, '../dist/index.html');
  await win.loadFile(index);
  await until("document.querySelector('progress')?.value===1");
  assert.equal(await read('!!' + login), false);
  assert.equal(await read("document.querySelector('progress').max"), 4);
  assert((await text()).includes('المتبقي 3'));
  await read("localStorage.setItem('token','test');localStorage.setItem('casher_theme','dark')");
  publish({ ...state, status: 'backup', backup: 'running' });
  await until("document.body.innerText.includes('جارٍ إنشاء نسخة')");
  publish({ ...state, status: 'migrating', backup: 'verified', done: 2, current: '003_example.sql' });
  await until("document.querySelector('progress').value===2");
  await snap('migrating');
  publish({ ...state, status: 'incompatible', code: 'newer', error: 'password=SECRET' });
  await win.loadFile(index);
  await until(button);
  assert(!(await text()).includes('SECRET'));
  assert(!(await text()).includes('الاختصارات'));
  assert.equal(await read("document.querySelector('main').dataset.theme"), 'dark');
  assert(await read(button + '.getBoundingClientRect().bottom<=innerHeight'));
  await snap('incompatible');
  await read("localStorage.removeItem('token');" + button + '.click()');
  await until("!document.querySelector('[role=alert]')");
  assert.equal(retries, 1);
  publish({ ...state, status: 'completed', done: 4 });
  await delay(100);
  assert.equal(await read('!!' + login), false);
  publish({ ...state, status: 'ready' });
  await until(login);
  assert(!(await text()).includes('تحديث قاعدة البيانات'));
  console.log('PASS schema gate, progress, dark theme, token, reload, sanitized errors, retry and login');
  if (!process.env.AXON_TEST_DATABASE) return;
  const db = process.env.AXON_TEST_DATABASE;
  assert.match(db, /^AxonMigrationQA_[a-f0-9]{12,16}R?$/);
  const events = [];
  const envFile = path.join(root, 'test.env');
  fs.writeFileSync(envFile, 'PORT=0\n');
  let allow = '0',
    dir = '';
  const desktopToken = require('node:crypto').randomBytes(32).toString('hex');
  const headers = { 'X-Axon-Client': desktopToken };
  backend = createBackend({
    desktopToken,
    binary: path.resolve(__dirname, '../backend-bin/axon-backend.exe'),
    envFile,
    logs: root,
    version: '1.0.11',
    publish(s) {
      events.push(s);
      publish(s);
    },
    spawnChild(bin, args, opts) {
      return spawn(bin, args, {
        ...opts,
        env: {
          ...opts.env,
          APPDATA: root,
          PORT: '0',
          DB_SERVER: '127.0.0.1',
          DB_PORT: '1433',
          DB_NAME: db,
          DB_PASSWORD: '',
          AXON_MIGRATE: allow,
          AXON_MIGRATION_BACKUP_DIR: dir,
        },
      });
    },
  });
  backend.start();
  await until("document.body.innerText.includes('بانتظار جهاز الإدارة')");
  assert.equal(backend.url(), null);
  await backend.stop();
  allow = '1';
  dir = 'C:\\' + db + '-missing';
  backend.start();
  await until(button);
  assert.equal(state.code, 'backup');
  assert.equal(backend.url(), null);
  dir = '';
  await read(button + '.click()');
  await until("document.querySelector('input[type=password]')?.getClientRects().length");
  assert.equal(state.status, 'ready');
  assert(events.some((s) => s.status === 'migrating' && s.backup === 'verified'));
  assert.equal(events.at(-2).status, 'completed');
  const health = await (await fetch(backend.url() + '/api/health', { headers })).json();
  assert.equal(health.schema_version, 2);
  assert.equal(health.backend_version, require('../package.json').version);
  const session = await fetch(backend.url() + '/api/me', { headers });
  assert.equal(session.status, 401);
  assert.equal((await session.json()).success, false);
  await backend.stop();
  events.length = 0;
  allow = '0';
  backend.start();
  await until("document.querySelector('input[type=password]')?.getClientRects().length");
  assert.deepEqual(events.map((s) => s.status).slice(-2), ['completed', 'ready']);
  assert(!events.some((s) => s.status === 'backup' || s.status === 'migrating'));
  assert.equal(fs.readFileSync(envFile, 'utf8'), 'PORT=0\n');
  console.log(
    'PASS real EXE startup gate, cancellation, failed backup, retry, verified migration, port and read-only restart',
  );
}
app.on('window-all-closed', () => {});
app
  .whenReady()
  .then(run)
  .then(async () => {
    await backend?.stop();
    app.exit(0);
  })
  .catch(async (e) => {
    console.error(e);
    await backend?.stop();
    app.exit(1);
  });
