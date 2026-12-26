const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { installerSource, cleanup, shortcut } = require('../electron/core/setup.windows.cjs');

test(
  'installer cleanup requires the NSIS record, a matching cached copy and consent',
  { skip: process.platform !== 'win32' },
  async (t) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'axon-source-'));
    const old = process.env.LOCALAPPDATA;
    t.after(() => {
      process.env.LOCALAPPDATA = old;
      fs.rmSync(root, { recursive: true, force: true });
    });
    const local = (process.env.LOCALAPPDATA = path.join(root, 'local'));
    const source = path.join(root, 'Axon-POS-Setup-1.0.13.exe');
    const cache = path.join(local, 'axonpos-updater', 'installer.exe');
    fs.mkdirSync(path.dirname(cache), { recursive: true });
    const app = { isPackaged: true, getVersion: () => '1.0.13', getPath: (k) => path.join(local, k) };
    const seen = [];
    const shell = { trashItem: (file) => seen.push(file) };
    const attempt = (response) =>
      cleanup(app, shell, { showMessageBox: async () => ({ response }) }, null, root);
    fs.writeFileSync(source, 'sample');
    fs.writeFileSync(cache, 'sample');
    assert.equal(installerSource(app, root), null);
    const record = (s) => fs.writeFileSync(path.join(root, 'setup-origin.txt'), s + '\n' + cache, 'utf16le');
    record(cache);
    assert.equal(await attempt(1), false);
    record(source);
    assert.equal(await attempt(0), false);
    fs.writeFileSync(source, 'alter!');
    assert.equal(await attempt(1), false);
    assert.deepEqual(seen, []);
    fs.writeFileSync(source, 'sample');
    assert.equal(await attempt(1), true);
    assert.deepEqual(seen, [source]);
    assert.equal(fs.readFileSync(cache, 'utf8'), 'sample');
  },
);

test(
  'shortcut respects installer link and unrelated desktop items',
  { skip: process.platform !== 'win32' },
  (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axon-link-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const app = { isPackaged: true, getPath: (k) => (k === 'desktop' ? dir : process.execPath) };
    fs.writeFileSync(path.join(dir, 'Axon POS.lnk'), 'fixture');
    assert.equal(shortcut(app, { readShortcutLink: () => ({ target: process.execPath }) }, true), 'exists');
    assert.equal(shortcut(app, { readShortcutLink: () => ({ target: 'unrelated' }) }, true), 'occupied');
  },
);
