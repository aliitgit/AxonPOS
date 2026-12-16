const { appendFileSync, mkdirSync, renameSync, statSync } = require('node:fs');
const { access, open } = require('node:fs/promises');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');

const CHECK_INTERVAL = 15 * 60 * 1000;
const LOG_LIMIT = 1024 * 1024;
const LOG_TAIL = 24 * 1024;

function createUpdater({ app, updater, publish, stopBackend, startBackend, isQuitting }) {
  const supported = app.isPackaged && process.platform === 'win32';
  const logPath = path.join(app.getPath('userData'), 'logs', 'updater.log');
  let state = {
    appVersion: app.getVersion(),
    status: supported ? 'idle' : 'unsupported',
    version: null,
    percent: null,
    lastCheckedAt: null,
    error: null,
    installError: false,
    ready: false,
    logPath: supported ? logPath : null,
  };
  let timer;
  let checking = false;
  let applying = false;
  let handoff = false;
  let backendStopped = false;
  let checkSource;

  function log(event, detail = '') {
    try {
      mkdirSync(path.dirname(logPath), { recursive: true });
      if (statSync(logPath, { throwIfNoEntry: false })?.size >= LOG_LIMIT) {
        renameSync(logPath, `${logPath}.1`);
      }
      appendFileSync(logPath, `${new Date().toISOString()} [${event}]${detail ? ` ${detail}` : ''}\n`);
    } catch (error) {
      console.error('Updater log:', error.message);
    }
  }

  function setState(patch) {
    state = { ...state, ...patch };
    publish(state);
  }

  function recordError(error) {
    const message = String(error?.message || error).split(/\r?\n/, 1)[0]
      .replace(/(https?:\/\/[^\s?]+)\?\S*/g, '$1')
      .slice(0, 700);
    if (state.status === 'error' && state.error === message) return;

    const installError = applying;
    log('error', message);
    if (applying && !handoff) {
      applying = false;
      if (backendStopped && !isQuitting()) startBackend();
    }
    setState({ status: 'error', error: message, installError });
  }

  if (supported) {
    updater.autoDownload = true;
    updater.autoInstallOnAppQuit = true;
    updater.on('checking-for-update', () => {
      log('checking-for-update', checkSource);
      setState({
        status: 'checking',
        lastCheckedAt: new Date().toISOString(),
        error: null,
        installError: false,
        percent: null,
        version: null,
      });
    });
    updater.on('update-available', ({ version }) => {
      log('update-available', version);
      setState({ status: 'available', version });
    });
    updater.on('download-progress', ({ percent, transferred, total }) => {
      const progress = Number.isFinite(percent) ? Math.min(100, Math.max(0, Math.round(percent))) : null;
      log('download-progress', `${progress ?? '?'}% (${transferred}/${total} bytes)`);
      setState({ status: 'downloading', percent: progress });
    });
    updater.on('update-downloaded', ({ version }) => {
      log('update-downloaded', version);
      updater.autoInstallOnAppQuit = true;
      setState({ status: 'ready', version, percent: 100, ready: true });
    });
    updater.on('update-not-available', ({ version }) => {
      log('update-not-available', version);
      setState({ status: 'current' });
    });
    updater.on('error', recordError);
  }

  async function check(source) {
    if (!supported || checking || applying || state.ready || isQuitting()) return;
    checking = true;
    checkSource = source;
    try {
      const result = await updater.checkForUpdates();
      if (!result) setState({ status: 'unsupported' });
      await result?.downloadPromise;
    } catch (error) {
      recordError(error);
    } finally {
      checking = false;
    }
  }

  async function install() {
    if (!state.ready || applying || isQuitting()) return;
    applying = true;
    backendStopped = false;
    log('install-requested', state.version);
    setState({ status: 'installing', error: null, installError: false });
    try {
      await access(updater.installerPath);
    } catch {
      updater.autoInstallOnAppQuit = false;
      setState({ ready: false });
      recordError(new Error('Downloaded installer is unavailable. Check for updates again.'));
      return;
    }

    try {
      await Promise.all([stopBackend(), delay(250)]);
      backendStopped = true;
      if (!applying) {
        if (!isQuitting()) startBackend();
        return;
      }
      log('install-handoff', state.version);
      updater.quitAndInstall(true, true);
    } catch (error) {
      recordError(error);
    }
  }

  async function readLog() {
    if (!supported) return '';
    let file;
    try {
      file = await open(logPath, 'r');
      const { size } = await file.stat();
      const start = Math.max(0, size - LOG_TAIL);
      const buffer = Buffer.alloc(size - start);
      const { bytesRead } = await file.read(buffer, 0, buffer.length, start);
      const text = buffer.toString('utf8', 0, bytesRead);
      return (start ? text.slice(text.indexOf('\n') + 1) : text).trimEnd().split('\n').slice(-30).join('\n');
    } catch (error) {
      if (error.code === 'ENOENT') return '';
      throw error;
    } finally {
      await file?.close();
    }
  }

  return {
    snapshot: () => state,
    readLog,
    check,
    install,
    blocksQuit: () => applying && !handoff,
    allowInstallerQuit: () => { handoff = true; },
    start() {
      if (!supported) return;
      void check('startup');
      timer = setInterval(() => { void check('scheduled'); }, CHECK_INTERVAL);
    },
    stop: () => clearInterval(timer),
  };
}

module.exports = { createUpdater };
