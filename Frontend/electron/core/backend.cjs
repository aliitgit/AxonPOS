const { spawn } = require('node:child_process');
const { logStream, fileDigest } = require('./files.cjs');
const { createInterface } = require('node:readline');
const path = require('node:path');

const prefix = 'AXON_MIGRATION=';
const stages = new Set([
  'checking',
  'waiting-for-lock',
  'waiting-for-admin',
  'backup',
  'migrating',
  'completed',
  'failed',
  'incompatible',
]);
function parse(line) {
  if (!line.startsWith(prefix)) return;
  let msg;
  try {
    msg = JSON.parse(line.slice(prefix.length));
  } catch {
    return;
  }
  if (
    !stages.has(msg?.status) ||
    !Number.isSafeInteger(msg.total) ||
    !Number.isSafeInteger(msg.done) ||
    msg.done < 0 ||
    msg.total < msg.done ||
    typeof msg.connected !== 'boolean'
  )
    return;
  const { status, total, done, connected } = msg;
  if (status === 'completed' && (!connected || !total || done !== total)) return;
  return {
    status,
    total,
    done,
    connected,
    backup: ['none', 'running', 'verified', 'failed'].includes(msg.backup) ? msg.backup : 'none',
    current:
      typeof msg.current === 'string' && /^\d{3,}_[a-z0-9_]+\.sql$/.test(msg.current) ? msg.current : '',
    code: typeof msg.code === 'string' && /^[a-z-]{1,24}$/.test(msg.code) ? msg.code : '',
  };
}

function createBackend({ binary, envFile, desktopToken, expectedDigest, logs, version, publish, spawnChild = spawn }) {
  const initial = {
    status: 'checking',
    connected: false,
    total: 0,
    done: 0,
    backup: 'none',
    current: '',
    code: '',
  };
  let database, noAdmin;
  let instance,
    url = null,
    state = { ...initial, version };
  function send(next) {
    state = { ...next, version };
    if (instance?.log?.writable)
      instance.log.write(new Date().toISOString() + ' [schema] ' + JSON.stringify(state) + '\n');
    publish(state);
  }
  function start() {
    if (instance) return;
    url = null;
    database = undefined;
    noAdmin = false;
    send(initial);
    let child;
    try {
      if (expectedDigest && fileDigest(binary) !== expectedDigest) throw new Error('Backend integrity check failed');
      const env = { ...process.env, AXON_DESKTOP_TOKEN: desktopToken, PORT: '0' };
      for (const name of Object.keys(env)) {
        if (/^(GH_TOKEN|GITHUB_TOKEN|GITHUB_RELEASE_TOKEN|(?:WIN_)?CSC_.*|JWT_SECRET)$/i.test(name)) delete env[name];
      }
      child = spawnChild(binary, ['--electron', '--env-file', envFile], {
        cwd: path.dirname(binary),
        env,
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
      });
    } catch {
      send({ ...initial, status: 'failed', code: 'service' });
      return;
    }
    const log = logStream(() => path.join(typeof logs === 'function' ? logs() : logs, 'backend.log'));
    log.on('error', (e) => console.error('Backend log:', e.code));
    child.stderr.pipe(log, { end: false });
    child.stdin.on('error', () => {});
    child.on('error', (e) => log.write('Backend process: ' + e.code + '\n'));
    const current = { child, log, exited: new Promise((resolve) => child.once('close', resolve)) };
    instance = current;
    let checked = false,
      failure;
    const lines = createInterface({ input: child.stdout });
    lines.on('line', (line) => {
      if (instance !== current || current.stopping || failure || url) return;
      if (line === 'AXON_NO_ADMIN') {
        noAdmin = true;
        return;
      }
      if (line.startsWith('AXON_DATABASE=')) {
        try {
          const data = JSON.parse(line.slice(14));
          const fields = ['server', 'database', 'auth', 'port', 'tls'];
          if (fields.every(key => typeof data[key] === 'string' && data[key].length <= 256))
            database = Object.fromEntries(fields.map(key => [key, data[key]]));
        } catch { /* Never echo unknown backend output. */ }
        return;
      }
      const next = parse(line);
      if (next) {
        checked = next.status === 'completed';
        if (['incompatible', 'failed'].includes(next.status)) failure = next;
        else send(next);
        return;
      }
      const port = Number(/^AXON_BACKEND_PORT=(\d{1,5})$/.exec(line)?.[1]);
      if (checked && port > 0 && port <= 65535) {
        url = 'http://127.0.0.1:' + port;
        send({ ...state, status: 'ready' });
      }
    });
    current.exited.then(() => {
      if (instance === current) {
        url = null;
        if (!current.stopping)
          send(failure || { ...state, connected: false, status: 'failed', code: 'service' });
        instance = null;
      }
      log.end();
    });
  }
  function stop() {
    const current = instance;
    if (!current) return Promise.resolve();
    if (!current.stopping) {
      // Closing stdin cancels SQL commands and allows rollback and lock release.
      // Only an already-serving API may fall back to a hard stop.
      const timer = url ? setTimeout(() => current.child.kill(), 7000) : null;
      url = null;
      current.stopping = current.exited.finally(() => clearTimeout(timer));
      current.child.stdin.end();
    }
    return current.stopping;
  }
  return {
    start,
    stop,
    snapshot: () => database ? { ...state, database, noAdmin } : state,
    url: () => url,
    busy: () => !!instance && !url,
    retry: () => {
      if (!instance && ['failed', 'incompatible'].includes(state.status)) start();
      return state;
    },
  };
}
module.exports = { createBackend, parse };
