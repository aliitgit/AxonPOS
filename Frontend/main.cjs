const { app, BrowserWindow, ipcMain, autoUpdater: electronUpdater } = require('electron');
const { autoUpdater } = require('electron-updater');
const { createBackend } = require('./electron/core/backend.cjs');
const { authorize } = require('./electron/core/authorize.cjs');
const path = require('path');
const { createUpdater } = require('./updater.cjs');
const { registerLicenseIpc } = require('./electron/licensing/license.ipc.cjs');
const { registerPrinterIpc } = require('./electron/printing/printer.ipc.cjs');
const { registerSetupIpc } = require('./electron/core/setup.ipc.cjs');
const { createPathManager } = require('./electron/core/paths.cjs');
const { pathToFileURL } = require('node:url');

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
      logs: paths.getLogsPath(),
      version: app.getVersion(),
      publish(state) {
        autoUpdater.autoInstallOnAppQuit = state.status === 'ready' && !quitting;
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
    ipcMain.handle(`updates:${action}`, (event) => {
      if (
        mainWindow.isDestroyed() ||
        event.sender !== mainWindow.webContents ||
        !event.senderFrame ||
        event.senderFrame !== event.sender.mainFrame
      ) {
        throw new Error('Update command is only available in the main window');
      }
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
      plugins: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.maximize();

  ipcMain.on('window-min', () => mainWindow.minimize());
  ipcMain.on('window-max', () => {
    if (mainWindow.isMaximized()) {
      mainWindow.unmaximize();
    } else {
      mainWindow.maximize();
    }
  });
  ipcMain.on('window-close', () => mainWindow.close());

  const context = { getMainWindow: () => mainWindow, trustedURL, paths };
  ipcMain.handle('backend-url', (event) => {
    authorize(event, context.getMainWindow, trustedURL);
    return getBackendUrl();
  });
  registerSetupIpc({
    ...context,
    onReady() {
      setupBackend(context);
      const stopLicense = registerLicenseIpc({
        authorize: event => authorize(event, context.getMainWindow, trustedURL),
        getBackendUrl,
      });
      mainWindow.once('closed', stopLicense);
      setupAutoUpdater(mainWindow);
      registerPrinterIpc(context);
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
  quitting = true;
  updates?.stop();
  if (!backend?.busy() && !backend?.url()) return;
  event.preventDefault();
  backend.stop().then(() => app.quit());
});

app.on('window-all-closed', () => {
  app.quit();
});
