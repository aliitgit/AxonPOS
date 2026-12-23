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
    for (const stage of ['first', 'restart']) {
      const child = spawnSync(require('electron'), [__filename, stage], { env, stdio: 'inherit', timeout: 30000 });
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
  getPath: key => ({ home, userData: profile })[key] || app.getPath(key),
  getAppPath: () => app.getAppPath(),
});

async function run() {
  const win = new BrowserWindow({ show: false, width: 1280, height: 720, frame: false,
    webPreferences: { preload: path.resolve(__dirname, '../electron/printing/preload.printing.cjs'),
      contextIsolation: true, nodeIntegration: false },
  });
  const context = { paths, trustedURL: pathToFileURL(index).href, getMainWindow: () => win };
  let starts = 0;
  registerSetupIpc({ ...context, onReady() {
    starts++;
    registerPrinterIpc(context);
    const updater = createUpdater({ app, logPath: path.join(paths.getLogsPath(), 'updater.log') });
    ipcMain.handle('updates:snapshot', updater.snapshot);
    ipcMain.handle('axon:license:status', () => ({valid:true,state:'active'}));
    ipcMain.handle('axon:schema:snapshot', () => ({status:'ready'}));
  } });
  const evaluate = script => win.webContents.executeJavaScript(script);
  async function until(condition) {
    for (let i = 0; i < 100; i++) {
      if (await evaluate(condition)) return;
      await delay(100);
    }
    throw new Error('Timeout: ' + condition + ' ' + await evaluate('document.body.innerText.slice(0, 500)'));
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
  await until("document.body.innerText.includes('المسار صالح')");
  assert.equal(starts, 0);
  assert.equal(await evaluate("!!document.querySelector('input[type=password]')"), false);
  assert.equal(await evaluate("document.querySelector('main').scrollHeight <= innerHeight"), true);
  assert.ok((await evaluate("window.axonSetup.initialize('unapproved')")).error);
  await evaluate("localStorage.removeItem('token')");
  const selected = path.join(home, 'بيانات الجهاز');
  fs.mkdirSync(selected);
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [selected] });
  const click = label => evaluate("[...document.querySelectorAll('button')].find(b => b.innerText.includes('" + label + "')).click()");
  await click('استعراض');
  await until("document.querySelector('#dataPath').value.includes('بيانات') && document.body.innerText.includes('المسار صالح')");
  await click('تهيئة النظام والبدء');
  await until("!!document.querySelector('input[type=password]')");
  assert.equal(paths.getDataPath(), selected);
  const printers = await evaluate('window.axonPrinting.listPrinters()');
  console.log('Windows printers:', printers.length);
  const options = { orientation: 'portrait', copies: 1, color: false };
  const html = await evaluate('window.axonPrinting.previewA4(' + JSON.stringify(options) + ')');
  assert.ok(html.includes('100 mm'));
  if (printers.length) {
    await evaluate('window.axonPrinting.saveA4Settings(' + JSON.stringify({ ...options, deviceName: printers[0].name }) + ')');
  }
  const files=[paths.bootstrapFile,paths.getPrinterSettingsPath()].filter(file=>fs.existsSync(file));
  const saved=files.map(f=>fs.readFileSync(f));
  await win.loadFile(index);
  await until("!!document.querySelector('input[type=password]')");
  assert.deepEqual(files.map(f=>fs.readFileSync(f)),saved);
  assert.equal(starts, 1);
  if (printers.length) assert.equal((await evaluate('window.axonPrinting.getSettings()')).a4.deviceName, printers[0].name);
  assert.equal((await evaluate('window.axonUpdates.snapshot()')).status, 'unsupported');
  const browser = new BrowserWindow({ show: false });
  await browser.loadFile(index);
  await delay(500);
  assert.ok(await browser.webContents.executeJavaScript("document.body.innerText.includes('المتصفح') && !document.querySelector('input[type=password]')"));
  browser.destroy();
  win.destroy();
  console.log('PASS: browser fallback, setup, token gate, IPC, login, preview, reload, update snapshot');
}

app.on('window-all-closed', () => {});
app.whenReady().then(run).then(() => app.exit(0)).catch(err => { console.error(err); app.exit(1); });
