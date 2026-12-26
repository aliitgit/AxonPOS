const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createUpdater } = require('../updater.cjs');
const { authorize } = require('../electron/core/authorize.cjs');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');

test('only the trusted main frame may invoke desktop APIs', () => {
  const frame = { url: 'file:///C:/Axon/index.html' };
  const win = { webContents: { mainFrame: frame }, isDestroyed: () => false };
  const event = { sender: win.webContents, senderFrame: frame };
  const check = input => authorize(input, () => win, 'file:///C:/Axon/index.html');
  assert.equal(check(event), win);
  assert.throws(() => check({ ...event, senderFrame: { ...frame } }));
  frame.url = 'https://example.org/';
  assert.throws(() => check(event));
});

test('never arm installation for an older version or expose updater errors', t => {
  if (process.platform !== 'win32') return t.skip();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axon-updater-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const updater = new EventEmitter();
  updater.setFeedURL = config => assert.equal(config.provider, 'github');
  const u = createUpdater({ app: { isPackaged: true, getVersion: () => '2.0.0' },
    updater, logPath: path.join(dir, 'updater.log'), publish() {} });
  updater.emit('update-downloaded', { version: '1.9.0' });
  assert.equal(updater.allowDowngrade, false);
  assert.equal(updater.autoInstallOnAppQuit, false);
  assert.equal(u.snapshot().ready, false);
  updater.emit('error', new Error('sensitive-url'));
  assert.ok(!JSON.stringify(u.snapshot()).includes('sensitive-url'));
  assert.ok(!fs.readFileSync(path.join(dir, 'updater.log'), 'utf8').includes('sensitive-url'));
});

test('financial retry keeps its key, overlapping submissions share a request, 401 clears storage', async t => {
  const { apiRequest, UNAUTHORIZED_EVENT } = await import('../src/api/client.js');
  const makeStore = () => {
    const data = new Map();
    return { getItem: k => data.get(k), setItem: (k, v) => data.set(k, v), removeItem: k => data.delete(k), data };
  };
  global.window = new EventTarget();
  global.sessionStorage = makeStore();
  global.localStorage = makeStore();
  t.after(() => { delete global.window; delete global.sessionStorage; delete global.localStorage; });
  sessionStorage.setItem('casher-token', 'session');
  sessionStorage.setItem('casher-user', JSON.stringify({ id: 4 }));
  const ids = [];
  t.mock.method(global, 'fetch', async (url, options) => {
    if (url.endsWith('/me')) return Response.json({}, { status: 401 });
    if (url.includes('items')) return Response.json(url.includes('cursor=9')
      ? { items: [8], next_cursor: 0 } : { items: [9], next_cursor: 9 });
    ids.push(options.headers['Idempotency-Key']);
    if (ids.length === 1) throw new Error('connection lost');
    await new Promise(resolve => setTimeout(resolve, 30));
    return Response.json({ success: true });
  });
  const submit = () => apiRequest('/api/sales', { method: 'POST', body: { notes: 'private' } });
  await assert.rejects(submit());
  assert.ok(!JSON.stringify([...localStorage.data]).includes('private'));
  await Promise.all([submit(), submit()]);
  assert.equal(ids.length, 2);
  assert.ok(ids[0] && ids[0] === ids[1]);
  assert.equal(localStorage.data.size, 0);
  assert.deepEqual((await apiRequest('/api/items')).items, [9, 8]);
  let ended = false;
  window.addEventListener(UNAUTHORIZED_EVENT, () => { ended = true; });
  await assert.rejects(apiRequest('/api/me'));
  assert.ok(ended && !sessionStorage.getItem('casher-token'));
});

test('read-only build verification accepts sync links while writes refuse them', t => {
  const { regularFile, fileDigest, appendLog } = require('../electron/core/files.cjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axon-file-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const source = path.join(dir, 'sample.exe');
  fs.writeFileSync(source, 'packaged bytes');
  const hash = fileDigest(source);
  fs.linkSync(source, path.join(dir, 'sync'));
  assert.equal(fileDigest(source), hash);
  assert.throws(() => regularFile(source));
  assert.throws(() => appendLog(source, 'invalid write'));
  assert.equal(fileDigest(source), hash);
});
