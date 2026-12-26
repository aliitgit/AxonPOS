const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createBootstrap } = require('../electron/core/bootstrap.cjs');
const { createPathManager, normalizeRoot } = require('../electron/core/paths.cjs');
const { createPrinterSettingsStore } = require('../electron/printing/printer.settings.cjs');

const a4 = { deviceName: 'Test A4', orientation: 'portrait', copies: 2, color: false };
const legacy = JSON.stringify({ schemaVersion: 1, a4, receipt: { width: 58 }, label: null });

function fixture(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'axon-test-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const userData = path.join(home, 'profile');
  fs.mkdirSync(path.join(userData, 'config'), { recursive: true });
  const app = { getPath: k => ({ home, userData, appData: home, exe: process.execPath })[k], getAppPath: () => __dirname };
  function restart() {
    const paths = createPathManager(app);
    return { paths, setup: createBootstrap(paths), store: createPrinterSettingsStore(paths) };
  }
  return { home, userData, restart, ...restart() };
}

test('first run, migration, save, restart and moved volume', async t => {
  const { paths, setup, store, home, restart } = fixture(t);
  assert.throws(store.read);
  fs.writeFileSync(paths.legacyPrinterFile, legacy);
  assert.equal((await setup.getStatus()).state, 'first');
  const root = path.join(home, 'بيانات العمل');
  assert.equal((await setup.validatePath(root)).printers, 'legacy');
  assert.equal(fs.existsSync(root), false);
  await setup.complete(root, false);
  for (const name of ['templates/invoices', 'templates/labels', 'templates/reports', 'exports/pdf', 'exports/excel', 'temp', 'logs', 'config']) {
    assert.ok(fs.statSync(path.join(root, name)).isDirectory());
  }
  assert.equal(fs.readFileSync(paths.getPrinterSettingsPath(), 'utf8'), legacy);
  store.saveA4({ ...a4, copies: 4 });
  assert.equal(fs.readFileSync(paths.legacyPrinterFile, 'utf8'), legacy);
  const next = restart();
  assert.equal((await next.setup.getStatus()).state, 'ready');
  assert.equal(next.store.read().a4.copies, 4);
  assert.equal(next.store.read().receipt.width, 58);
  const before = JSON.parse(fs.readFileSync(paths.bootstrapFile));
  const moved = path.join(home, 'moved');
  fs.renameSync(root, moved);
  assert.throws(next.store.read);
  const recovery = restart();
  assert.equal((await recovery.setup.getStatus()).state, 'recovery');
  assert.equal(fs.existsSync(root), false);
  assert.equal((await recovery.setup.validatePath(moved)).printers, 'existing');
  await recovery.setup.complete(moved, true);
  assert.equal(recovery.store.read().a4.copies, 4);
  const after = JSON.parse(fs.readFileSync(paths.bootstrapFile));
  assert.equal(after.installationId, before.installationId);
  assert.equal(after.createdAt, before.createdAt);
  assert.equal(after.dataPath, moved);
});

test('corrupt bootstrap remains intact until explicit recovery, then backed up', async t => {
  const { paths, setup, userData } = fixture(t);
  fs.writeFileSync(paths.bootstrapFile, '{broken');
  assert.equal((await setup.getStatus()).state, 'corrupt');
  await assert.rejects(setup.complete(paths.suggestedPath, false));
  assert.equal(fs.readFileSync(paths.bootstrapFile, 'utf8'), '{broken');
  await setup.complete(paths.suggestedPath, true);
  const backup = fs.readdirSync(userData).find(x => x.endsWith('.bak'));
  assert.equal(fs.readFileSync(path.join(userData, backup), 'utf8'), '{broken');
});

test('invalid legacy settings block setup, retry preserves existing destination', async t => {
  const { paths, setup } = fixture(t);
  await setup.getStatus();
  fs.writeFileSync(paths.legacyPrinterFile, 'bad');
  await assert.rejects(setup.complete(paths.suggestedPath, false));
  assert.equal(fs.existsSync(paths.bootstrapFile), false);
  const target = paths.pathsFor(paths.suggestedPath).printerSettings;
  fs.writeFileSync(target, legacy);
  fs.writeFileSync(paths.legacyPrinterFile, legacy.replace('Test A4', 'different'));
  await setup.complete(paths.suggestedPath, false);
  assert.equal(fs.readFileSync(target, 'utf8'), legacy);
});

test('reject protected paths, network shares, junctions and failed writes', async t => {
  const { paths, setup, home, userData } = fixture(t);
  await setup.getStatus();
  await assert.rejects(paths.validateDataPath(userData));
  await assert.rejects(paths.validateDataPath(__dirname));
  assert.throws(() => normalizeRoot('../relative'));
  if (process.platform === 'win32') {
    assert.throws(() => normalizeRoot('\\\\server\\share'));
    assert.equal(normalizeRoot('D:\\'), 'D:\\AxonPOS');
    await assert.rejects(paths.validateDataPath(process.env.SystemRoot));
  }
  const link = path.join(home, 'link');
  fs.symlinkSync(userData, link, 'junction');
  await assert.rejects(paths.validateDataPath(link));
  if (process.platform === 'win32') {
    const target = paths.pathsFor(paths.suggestedPath).printerSettings;
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, legacy);
    fs.chmodSync(target, 0o444);
    try { await assert.rejects(paths.validateDataPath(paths.suggestedPath)); }
    finally { fs.chmodSync(target, 0o666); }
  }
  const original = fs.openSync;
  t.mock.method(fs, 'openSync', (file, ...args) => {
    if (file.includes('.axon-write-')) throw Object.assign(new Error('denied'), { code: 'EACCES' });
    return original(file, ...args);
  });
  await assert.rejects(setup.complete(paths.suggestedPath, false), { code: 'EACCES' });
  assert.equal(fs.existsSync(paths.bootstrapFile), false);
});

test('update checks, downloaded state and local log use selected storage', async t => {
  const { setup, paths } = fixture(t);
  await setup.getStatus();
  await setup.complete(paths.suggestedPath, false);
  const { EventEmitter } = require('node:events');
  const { createUpdater } = require('../updater.cjs');
  const updater = new EventEmitter();
  updater.setFeedURL = feed => assert.equal(feed.repo, 'AxonPOS');
  updater.installerPath = path.join(paths.getLogsPath(), 'sample.exe');
  fs.writeFileSync(updater.installerPath, 'installer');
  const sha512 = require('node:crypto').createHash('sha512').update('installer').digest('base64');
  updater.checkForUpdates = async () => {
    updater.emit('checking-for-update');
    updater.emit('update-downloaded', { version: '2.0.0', downloadedFile: updater.installerPath, files: [{ url: 'sample.exe', sha512 }] });
    return {};
  };
  const logPath = path.join(paths.getLogsPath(), 'updater.log');
  const updates = createUpdater({
    app: { isPackaged: true, getVersion: () => '1.0.0' },
    updater, logPath, publish() {}, isQuitting: () => false,
  });
  await updates.check('manual');
  if (process.platform === 'win32') {
    assert.equal(updates.snapshot().ready, true);
    assert.match(await updates.readLog(), /update-downloaded/);
    assert.ok(fs.existsSync(logPath));
    fs.appendFileSync(updater.installerPath, 'unexpected');
    assert.equal(updates.verifyOnQuit(), false);
    assert.equal(updates.snapshot().ready, false);
    assert.equal(updater.autoInstallOnAppQuit, false);
  }
});

test('partial bootstrap resumes with the approved folder and keeps its identity', async t => {
  const { paths, setup, restart } = fixture(t);
  await setup.getStatus();
  await setup.complete(paths.suggestedPath, false);
  const previous = JSON.parse(fs.readFileSync(paths.bootstrapFile));
  previous.setupCompleted = false;
  fs.writeFileSync(paths.bootstrapFile, JSON.stringify(previous));
  const next = restart().setup;
  assert.deepEqual(await next.getStatus(), { state: 'partial', path: paths.suggestedPath });
  await assert.rejects(next.complete(paths.suggestedPath, false));
  await next.complete(paths.suggestedPath, true);
  const updated = JSON.parse(fs.readFileSync(paths.bootstrapFile));
  assert.equal(updated.installationId, previous.installationId);
  assert.equal(updated.setupCompleted, true);
});
