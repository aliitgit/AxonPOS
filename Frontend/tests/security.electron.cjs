const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { pathToFileURL } = require('node:url');
const { app, BrowserWindow } = require('electron');
const { secureContents } = require('../electron/core/authorize.cjs');

if (!process.versions.electron) {
  const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'axon-origin-'));
  try {
    const env = { ...process.env, QA_ORIGIN_DIR: root };
    delete env.ELECTRON_RUN_AS_NODE;
    const result = require('node:child_process').spawnSync(require('electron'), [__filename], {
      env, timeout: 30000, stdio: 'inherit',
    });
    assert.equal(result.status, 0);
  } finally { fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }); }
  return;
}
app.setPath('userData', process.env.QA_ORIGIN_DIR);
app.whenReady().then(async () => {
  const token = require('node:crypto').randomBytes(32).toString('hex');
  const index = path.resolve(__dirname, '../dist/index.html');
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
  let origin;
  const listen = async () => {
    const server = http.createServer((req, res) => {
      origin = req.headers.origin;
      res.setHeader('Access-Control-Allow-Origin', origin || 'null');
      res.setHeader('Access-Control-Allow-Methods', 'POST');
      res.setHeader('Access-Control-Allow-Headers', 'content-type,authorization,idempotency-key,x-axon-client');
      res.end(String(req.headers['x-axon-client'] === token));
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    return 'http://127.0.0.1:' + server.address().port;
  };
  const local = await listen(), foreign = await listen();
  secureContents(win, pathToFileURL(index).href, false, () => local, token);
  await win.loadFile(index);
  const run = script => win.webContents.executeJavaScript(script);
  const request = base => run(`fetch('${base}/api/login', {method:'POST',headers:{'Content-Type':'application/json'},body:'{}'}).then(r=>r.text())`);
  assert.equal(await request(local), 'true');
  assert.ok(origin === undefined || origin === 'null');
  await assert.rejects(request(foreign));
  assert.equal(await run('typeof require'), 'undefined');
  assert.equal(await run('window.open("about:blank") === null'), true);
  assert.equal(await run('Boolean(crypto.subtle && crypto.randomUUID)'), true);
  console.log('PASS desktop origin, client binding, popup denial and browser crypto');
  app.exit(0);
}).catch(error => { console.error(error); app.exit(1); });
