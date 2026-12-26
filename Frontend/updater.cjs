const { regularFile, fileDigest, appendLog } = require('./electron/core/files.cjs');
const semver = require('semver');
const { open } = require('node:fs/promises');
const { setTimeout: delay } = require('node:timers/promises');

const CHECK_INTERVAL = 15 * 60 * 1000;
const LOG_TAIL = 24 * 1024;

function createUpdater({ app, updater, logPath, publish, stopBackend, startBackend, isQuitting, canInstall = () => true, canAutoInstall = canInstall }) {
  const supported = app.isPackaged && process.platform === 'win32';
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
      appendLog(logPath, `${new Date().toISOString()} [${event}]${detail ? ` ${detail}` : ''}\n`);
    } catch (error) {
      console.error('Updater log:', error.code);
    }
  }

  function setState(patch) {
    state = { ...state, ...patch };
    publish(state);
  }

  function recordError(error) {
    const message = 'تعذر التحقق من التحديث أو تثبيته. أعد الفحص لاحقاً.';
    const reason = /^(ENOENT|EPERM|ENOTFOUND|ETIMEDOUT|ECONNRESET|EINTEGRITY)$/.test(error?.code) ? error.code : 'update';
    if (state.status === 'error' && state.error === message) return;

    const installError = applying;
    log('error', reason);
    if (applying && !handoff) {
      applying = false;
      if (backendStopped && !isQuitting()) startBackend();
    }
    setState({ status: 'error', error: message, installError });
  }

  let verified;
  function verifyOnQuit() {
    try {
      if (verified) regularFile(verified.path, 1024 ** 3);
      if (!verified || updater.installerPath !== verified.path || fileDigest(verified.path) !== verified.sha512)
        throw new Error();
      return true;
    } catch {
      updater.autoInstallOnAppQuit = false;
      verified = undefined;
      if (state.ready) {
        setState({ ready: false });
        recordError({ code: 'EINTEGRITY' });
      }
      return false;
    }
  }

  if (supported) {
    updater.logger = null;
    updater.allowDowngrade = false;
    updater.allowPrerelease = false;
    updater.setFeedURL({ provider: 'github', owner: 'aliitgit', repo: 'AxonPOS', private: false });
    updater.autoDownload = true;
    updater.autoInstallOnAppQuit = false;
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
      if (!semver.valid(version)) return;
      log('update-available', version);
      setState({ status: 'available', version });
    });
    updater.on('download-progress', ({ percent, transferred, total }) => {
      const progress = Number.isFinite(percent) ? Math.min(100, Math.max(0, Math.round(percent))) : null;
      log('download-progress', `${progress ?? '?'}% (${transferred}/${total} bytes)`);
      setState({ status: 'downloading', percent: progress });
    });
    updater.on('update-downloaded', ({ version, downloadedFile, files }) => {
      const sha512 = files?.find(file => /\.exe$/i.test(file.url))?.sha512;
      if (!semver.valid(version) || semver.prerelease(version) || !semver.gt(version, app.getVersion()) ||
          !sha512 || !/\.exe$/i.test(downloadedFile)) {
        updater.autoInstallOnAppQuit = false;
        recordError({ code: 'EINTEGRITY' });
        return;
      }
      verified = { path: downloadedFile, sha512 };
      if (!verifyOnQuit()) { recordError({ code: 'EINTEGRITY' }); return; }
      log('update-downloaded', version);
      updater.autoInstallOnAppQuit = canAutoInstall();
      setState({ status: 'ready', version, percent: 100, ready: true });
    });
    updater.on('update-not-available', ({ version }) => {
      log('update-not-available', semver.valid(version));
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
    if (!state.ready || applying || isQuitting() || !canInstall()) return;
    applying = true;
    backendStopped = false;
    log('install-requested', state.version);
    setState({ status: 'installing', error: null, installError: false });
    if (!verifyOnQuit()) return;

    try {
      await Promise.all([stopBackend(), delay(250)]);
      backendStopped = true;
      if (!applying) {
        if (!isQuitting()) startBackend();
        return;
      }
      if (!verifyOnQuit()) return;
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
      regularFile(logPath, 2 * 1024 ** 2);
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
    verifyOnQuit,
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
