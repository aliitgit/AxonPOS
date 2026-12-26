const { app, BrowserWindow, dialog, ipcMain, autoUpdater: electronUpdater } = require('electron');
const { autoUpdater } = require('electron-updater');
const { createBackend } = require('./electron/core/backend.cjs');
const { authorize, secureContents } = require('./electron/core/authorize.cjs');
const path = require('path');
const { createUpdater } = require('./updater.cjs');
const { registerPrinterIpc } = require('./electron/printing/printer.ipc.cjs');
const { registerSetupIpc } = require('./electron/core/setup.ipc.cjs');
const { createPathManager } = require('./electron/core/paths.cjs');
const { pathToFileURL } = require('node:url');

const desktopToken = require('node:crypto').randomBytes(32).toString('hex');
const paths = createPathManager(app);
const isDev = !app.isPackaged;
const trustedURL = isDev
  ? 'http://localhost:3000'
  : pathToFileURL(path.join(__dirname, 'dist', 'index.html')).href;
let backend;
let quitting = false;
let updates;
function getBackendUrl() {
  if (!isDev) return backend?.url() ?? null;
  const port = Number(process.env.AXON_DEV_PORT || 8080);
  return Number.isInteger(port) && port > 0 && port <= 65535 ? 'http://127.0.0.1:' + port : null;
}

function setupBackend(context) {
  const { getMainWindow, trustedURL } = context;
  const win = getMainWindow();
  if (!isDev) {
    backend = createBackend({
      binary: path.join(process.resourcesPath, 'backend-bin', 'axon-backend.exe'),
      envFile: paths.backendEnv,
      desktopToken,
      expectedDigest: require('./dist/backend-digest.json').sha512,
      logs: () => {
        try { return paths.getLogsPath(); }
        catch { return app.getPath('userData'); }
      },
      version: app.getVersion(),
      publish(state) {
        if (!quitting) autoUpdater.autoInstallOnAppQuit = state.status === 'ready' && !!updates?.snapshot().ready;
        if (!win.isDestroyed() && !win.webContents.isDestroyed())
          win.webContents.send('axon:schema:state', state);
      },
    });
  }
  for (const action of ['snapshot', 'retry']) {
    ipcMain.handle('axon:schema:' + action, async (event) => {
      authorize(event, getMainWindow, trustedURL);
      if (isDev) {
        // Development launches Go separately. It exposes health only after the same checks.
        let state = { status: 'failed', code: 'service', version: app.getVersion() };
        try {
          const res = await fetch(getBackendUrl() + '/api/health', { redirect: 'error', signal: AbortSignal.timeout(5000) });
          const health = await res.json();
          if (res.ok && health.db && health.schema_version > 0)
            state = { status: 'ready', version: app.getVersion() };
        } catch {
          /* Keep the gate closed until the local service is available. */
        }
        if (action === 'retry' && !win.isDestroyed()) win.webContents.send('axon:schema:state', state);
        return state;
      }
      if (action === 'retry' && !quitting && !updates?.blocksQuit()) return backend.retry();
      return backend.snapshot();
    });
  }
  backend?.start();
}

async function requireSession(token, settings = false) {
  const base = getBackendUrl();
  if (base && typeof token === 'string' && token.length <= 2048) {
    try {
      const response = await fetch(base + '/api/me', {
        headers: { Authorization: 'Bearer ' + token, ...(!isDev && { 'X-Axon-Client': desktopToken }) },
        redirect: 'error', signal: AbortSignal.timeout(5000),
      });
      const user = response.ok && (await response.json()).user;
      if (user?.id > 0 && (!settings || user.role_id === 1 || user.permissions?.includes('MANAGE_SETTINGS'))) return;
    } catch { /* Fail closed if Go cannot confirm the grant. */ }
  }
  throw new Error('تحقق من تسجيل الدخول والصلاحيات.');
}

function setupAutoUpdater(mainWindow) {
  updates = createUpdater({
    app,
    updater: autoUpdater,
    logPath: path.join(paths.getLogsPath(), 'updater.log'),
    publish: (state) => {
      if (!mainWindow.isDestroyed() && !mainWindow.webContents.isDestroyed()) {
        mainWindow.webContents.send('updates:state', state);
      }
    },
    stopBackend: () => backend?.stop(),
    startBackend: () => backend?.start(),
    canInstall: () => !backend?.busy(),
    canAutoInstall: () => Boolean(backend?.url()),
    isQuitting: () => quitting,
  });

  const handlers = {
    snapshot: updates.snapshot,
    check: () => {
      void updates.check('manual');
    },
    install: () => {
      void updates.install();
    },
    log: updates.readLog,
  };
  for (const [action, handler] of Object.entries(handlers)) {
    ipcMain.handle(`updates:${action}`, async (event, token) => {
      authorize(event, () => mainWindow, trustedURL);
      if (action === 'install' && ['incompatible', 'failed'].includes(backend?.snapshot().status)) {
        // A newer server schema may prevent login. Only the pinned update can run.
        const choice = await dialog.showMessageBox(mainWindow, {
          type: 'question', buttons: ['إلغاء', 'تثبيت التحديث'], defaultId: 0, cancelId: 0,
          message: 'يتطلب توافق قاعدة البيانات تحديث التطبيق. هل تريد تثبيت الإصدار المحمّل؟',
        });
        if (choice.response !== 1) return;
      } else if (action === 'install' || action === 'log') {
        await requireSession(token, true);
      }
      authorize(event, () => mainWindow, trustedURL);
      return handler();
    });
  }
  electronUpdater.on('before-quit-for-update', updates.allowInstallerQuit);
  mainWindow.on('close', (event) => {
    if (updates.blocksQuit()) event.preventDefault();
  });
  updates.start();
}

function createWindow() {
  const mainWindow = new BrowserWindow({
    width: 1280,
    height: 720,
    frame: false,
    backgroundColor: '#090d16',
    icon: path.join(__dirname, 'public', 'img', 'AxonPOS.ico'),
    webPreferences: {
      preload: path.join(__dirname, 'electron', 'printing', 'preload.printing.cjs'),
      plugins: true, // Chromium PDF preview
      sandbox: true,
      webSecurity: true,
      devTools: isDev,
      webviewTag: false,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.maximize();

  secureContents(mainWindow, trustedURL, isDev, getBackendUrl, desktopToken);
  function windowCommand(name, run) {
    ipcMain.on(name, event => {
      try { authorize(event, () => mainWindow, trustedURL); } catch { return; }
      run();
    });
  }
  windowCommand('window-min', () => mainWindow.minimize());
  windowCommand('window-max', () => {
    if (mainWindow.isMaximized()) {
      mainWindow.unmaximize();
    } else {
      mainWindow.maximize();
    }
  });
  windowCommand('window-close', () => mainWindow.close());

  const context = { getMainWindow: () => mainWindow, trustedURL, paths };
  ipcMain.handle('backend-url', (event) => {
    authorize(event, context.getMainWindow, trustedURL);
    return getBackendUrl();
  });
  let running = false;
  function startService() {
    if (!running) {
      setupBackend(context);
      running = true;
    }
  }
  registerSetupIpc({
    ...context,
    async checkDatabase(retry) {
      startService();
      if (retry && !quitting) backend?.retry();
      const state = backend?.snapshot();
      if (state && state.status !== 'ready') return state;
      try {
        const response = await fetch(getBackendUrl() + (isDev ? '/api/health?setup=1' : '/api/health'), {
          headers: isDev ? {} : { 'X-Axon-Client': desktopToken },
          redirect: 'error', signal: AbortSignal.timeout(5500),
        });
        const result = await response.json();
        if (response.ok && result.db && result.schema_version > 0) {
          const setup = backend
            ? await backend.project('inspect')
            : result.project_ready === true
              ? { ready: true }
              : { ready: false, problem: 'تهيئة قاعدة جديدة تتطلب نسخة سطح المكتب المثبّتة.' };
          return {
            ...state, status: 'ready', connected: true, setup,
            done: result.schema_version, total: result.schema_version,
          };
        }
      } catch { /* The wizard must stay open until the API is healthy. */ }
      return { ...state, status: 'failed', code: 'connection', connected: false };
    },
    provision: input => backend.project('provision', input),
    onReady() {
      startService();
      setupAutoUpdater(mainWindow);
      registerPrinterIpc({ ...context, requireSession });
    },
  });

  if (isDev) {
    mainWindow.loadURL(trustedURL);
  } else {
    mainWindow.loadFile(path.join(__dirname, 'dist', 'index.html'));
  }
  return mainWindow;
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const window = BrowserWindow.getAllWindows()[0];
    if (window?.isMinimized()) window.restore();
    window?.focus();
  });



  app.whenReady().then(createWindow);
}

app.on('before-quit', (event) => {
  if (updates?.blocksQuit()) {
    event.preventDefault();
    return;
  }
  if (!quitting) updates?.verifyOnQuit();
  quitting = true;
  updates?.stop();
  if (!backend?.busy() && !backend?.url()) return;
  event.preventDefault();
  backend.stop().then(() => app.quit());
});

app.on('window-all-closed', () => {
  app.quit();
});
