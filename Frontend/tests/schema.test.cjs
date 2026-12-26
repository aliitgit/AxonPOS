const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const { setImmediate: tick } = require('node:timers/promises');
const { createBackend, parse } = require('../electron/core/backend.cjs');
const { createUpdater } = require('../updater.cjs');

function folder(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axon-state-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 4 }));
  return dir;
}
test('invalid output, early ports, retry and cancellation', async (t) => {
  const children = [],
    states = [];
  const backend = createBackend({
    binary: 'test.exe',
    logs: folder(t),
    version: 'qa',
    publish: (s) => states.push(s),
    spawnChild() {
      const child = Object.assign(new EventEmitter(), {
        stdout: new PassThrough(),
        stderr: new PassThrough(),
        stdin: new PassThrough(),
        kill() {
          throw Error('no hard stop');
        },
      });
      children.push(child);
      return child;
    },
  });
  backend.start();
  const line = (text) => children.at(-1).stdout.write(text + '\n');
  const stage = (status, done = 0) =>
    line(
      'AXON_MIGRATION=' + JSON.stringify({ status, connected: true, total: 1, done, password: 'REDACTED' }),
    );
  assert(!parse('AXON_MIGRATION={'));
  line('AXON_DATABASE=' + JSON.stringify({server:'localhost',database:'qa',auth:'Windows',port:'1433',tls:'verify',password:'SECRET'}));
  assert.equal(backend.snapshot().database.database,'qa');
  assert.ok(!JSON.stringify(backend.snapshot()).includes('SECRET'));
  stage('waiting-for-admin');
  assert.equal(backend.snapshot().status, 'waiting-for-admin');
  assert.equal(backend.url(), null);
  stage('completed');
  line('AXON_BACKEND_PORT=5000');
  assert.equal(backend.url(), null);
  stage('incompatible');
  children[0].emit('close');
  await tick();
  assert.equal(backend.snapshot().status, 'incompatible');
  backend.retry();
  backend.retry();
  assert.equal(children.length, 2);
  stage('backup');
  const stopped = backend.stop();
  assert(children[1].stdin.writableEnded);
  children[1].emit('close');
  await stopped;
  backend.start();
  stage('completed', 1);
  line('AXON_BACKEND_PORT=1234');
  assert.equal(backend.url(), 'http://127.0.0.1:1234');
  children[2].emit('close');
  await tick();
  assert.equal(backend.url(), null);
  assert(!JSON.stringify(states).includes('REDACTED'));
});
test('download may finish during migration without triggering an installation', async (t) => {
  const updater = new EventEmitter();
  updater.setFeedURL = feed => assert.equal(feed.repo, 'AxonPOS');
  updater.installerPath = path.join(folder(t), 'sample.exe');
  fs.writeFileSync(updater.installerPath, 'installer');
  const sha512 = require('node:crypto').createHash('sha512').update('installer').digest('base64');
  const updates = createUpdater({
    app: { isPackaged: true, getVersion: () => '1.0.0' },
    updater,
    canInstall: () => false,
    logPath: path.join(folder(t), 'updater.log'),
    publish() {},
    isQuitting: () => false,
  });
  updater.emit('update-downloaded', { version: '2.0.0', downloadedFile: updater.installerPath, files: [{ url: 'sample.exe', sha512 }] });
  if (process.platform === 'win32') {
    await updates.install();
    assert.equal(updater.autoInstallOnAppQuit, false);
    assert.equal(updates.snapshot().status, 'ready');
  }
});
