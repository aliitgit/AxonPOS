// Read-only field check. Uses actual packaged Go process, a loopback port
// and the existing development connection. Never authorizes SQL upgrades.
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { createInterface } = require('node:readline');
const { once } = require('node:events');
const { setTimeout: pause } = require('node:timers/promises');
async function check(seconds) {
  const child = spawn(
    path.resolve(__dirname, '../backend-bin/axon-backend.exe'),
    ['--electron', '--env-file', path.resolve(__dirname, '../../Backend/.env')],
    {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'ignore'],
      env: { ...process.env, PORT: '0', AXON_MIGRATE: '0' },
    },
  );
  const exit = once(child, 'close');
  child.stdin.on('error', () => {});
  let port;
  try {
    for await (const line of createInterface({ input: child.stdout })) {
      const match = /^AXON_BACKEND_PORT=(\d+)$/.exec(line);
      if (match) {
        port = match[1];
        break;
      }
    }
    assert.ok(port, 'No API port. Verify local database compatibility and .env.');
    const base = 'http://127.0.0.1:' + port;
    const req = (url, opts = {}) => fetch(base + url, { ...opts, signal: AbortSignal.timeout(7500) });
    const health = await (await req('/api/health')).json();
    assert.ok(health.db && health.schema_version > 0);
    assert.equal(health.backend_version, require('../package.json').version);
    let last;
    const end = Date.now() + 1000 * seconds;
    do {
      const s = await (await req('/license/status')).json();
      assert.ok(!s.customer && !s.device && !s.license_id);
      if (last !== s.state) {
        const status = (await req('/api/me')).status;
        assert.equal(status, s.valid ? 401 : 423);
        console.log(new Date().toISOString(), s.state, '/api/me', status);
        last = s.state;
      }
      await pause(350);
    } while (Date.now() < end);
    const recheck = await (
      await req('/license/recheck', { method: 'POST', headers: { 'X-Axon-Desktop': '1' } })
    ).json();
    if (recheck.valid)
      assert.ok(recheck.license_id && recheck.customer && recheck.usb_connected && !recheck.device);
    console.log('manual check', recheck.state);
  } finally {
    child.stdin.end();
    const [code] = await exit;
    assert.equal(code, 0);
  }
}
(async () => {
  for (let i = 0; i < Number(process.argv[3] || 1); i++) await check(Number(process.argv[2] || 3));
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
