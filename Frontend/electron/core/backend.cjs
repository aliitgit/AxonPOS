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

function createBackend({
  binary,
  envFile,
  desktopToken,
  expectedDigest,
  logs,
  version,
  publish,
  spawnChild = spawn,
}) {
  const initial = {
    status: 'checking',
    connected: false,
    total: 0,
    done: 0,
    backup: 'none',
    current: '',
    code: '',
  };
  let database,
    seq = 0;
  function project(action, input = {}) {
    return new Promise((resolve, reject) => {
      const current = instance;
      if (!url || !current || current.pending || current.stopping)
        return reject(new Error('خدمة التهيئة غير متاحة.'));
      const id = ++seq;
      const payload = JSON.stringify({ ...input, id, action });
      if (Buffer.byteLength(payload) > 2500000) return reject(new Error('حجم بيانات الإعداد كبير جداً.'));
      const finish = (data, error) => {
        clearTimeout(timer);
        current.pending = null;
        if (error) reject(new Error(error));
        else resolve(data);
      };
      const timer = setTimeout(
        () => finish(null, 'انتهت مهلة التهيئة. أعد فحص الحالة.'),
        action === 'inspect' ? 30000 : 920000,
      );
      current.pending = { id, finish };
      current.child.stdin.write(payload + '\n', (err) => {
        if (err && current.pending?.id === id) finish(null, 'تعذّر إرسال طلب الإعداد.');
      });
    });
  }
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
    send(initial);
    let child;
    try {
      if (expectedDigest && fileDigest(binary) !== expectedDigest)
        throw new Error('Backend integrity check failed');
      const env = { ...process.env, AXON_DESKTOP_TOKEN: desktopToken, PORT: '0' };
      for (const name of Object.keys(env)) {
        if (/^(GH_TOKEN|GITHUB_TOKEN|GITHUB_RELEASE_TOKEN|(?:WIN_)?CSC_.*|JWT_SECRET)$/i.test(name))
          delete env[name];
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
      if (instance !== current || current.stopping || failure) return;
      if (url) {
        if (line.startsWith('AXON_SETUP=') && current.pending) {
          try {
            const response = JSON.parse(line.slice('AXON_SETUP='.length));
            if (response.id === current.pending.id) current.pending.finish(response.setup, response.error);
          } catch {
            current.pending.finish(null, 'تعذّر تأكيد نتيجة الإعداد.');
          }
        }
        return;
      }
      if (line.startsWith('AXON_DATABASE=')) {
        try {
          const data = JSON.parse(line.slice(14));
          const fields = ['server', 'database', 'auth', 'port', 'tls'];
          if (fields.every((key) => typeof data[key] === 'string' && data[key].length <= 256))
            database = Object.fromEntries(fields.map((key) => [key, data[key]]));
        } catch {
          /* Never echo unknown backend output. */
        }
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
      current.pending?.finish(null, 'توقفت خدمة التهيئة. أعد الفحص.');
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
    project,
    snapshot: () => (database ? { ...state, database } : state),
    url: () => url,
    busy: () => !!instance && !url,
    retry: () => {
      if (!instance && ['failed', 'incompatible'].includes(state.status)) start();
      return state;
    },
  };
}
module.exports = { createBackend, parse };
