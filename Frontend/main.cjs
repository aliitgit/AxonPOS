const { app, BrowserWindow, ipcMain, dialog, autoUpdater: electronUpdater } = require('electron');
const { autoUpdater } = require('electron-updater');
const { spawn } = require('node:child_process');
const { createWriteStream } = require('node:fs');
const { createInterface } = require('node:readline');
const path = require('path');
const { createUpdater } = require('./updater.cjs');
const { registerPrinterIpc } = require('./electron/printing/printer.ipc.cjs');
const { registerSetupIpc } = require('./electron/core/setup.ipc.cjs');
const { createPathManager } = require('./electron/core/paths.cjs');
const { pathToFileURL } = require('node:url');

const paths = createPathManager(app);
const isDev = !app.isPackaged;
const trustedURL = isDev ? 'http://localhost:3000' : pathToFileURL(path.join(__dirname, 'dist', 'index.html')).href;
let backend;
let backendReady;
let backendUrl;
let quitting = false;
let updates;

function startBackend() {
  const logPath = path.join(paths.getLogsPath(), 'backend.log');
  try {
    const resourceDir = path.join(process.resourcesPath, 'backend-bin');
    const child = spawn(path.join(resourceDir, 'axon-backend.exe'), [
      '--electron', '--env-file', paths.backendEnv,
    ], {
      cwd: resourceDir,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    const log = createWriteStream(logPath, { flags: 'a' });
    log.on('error', (error) => console.error('Backend log:', error));
    child.stderr.pipe(log);
    child.stdin.on('error', (error) => console.error('Backend stdin:', error));
    child.on('error', (error) => log.write(`${error.message}\n`));

    const instance = { child, exited: new Promise((resolve) => child.once('close', resolve)) };
    backend = instance;
    backendReady = new Promise((resolve) => {
      const lines = createInterface({ input: child.stdout });
      lines.on('line', (line) => {
        const port = /^AXON_BACKEND_PORT=(\d+)$/.exec(line)?.[1];
        if (port && !instance.stopping) {
          backendUrl = `http://127.0.0.1:${port}`;
          resolve();
        }
      });
      instance.exited.then(() => {
        backend = undefined;
        backendUrl = undefined;
        resolve();
        if (!instance.stopping) {
          dialog.showErrorBox('Axon POS', `توقفت خدمة Axon POS. راجع سجل الخدمة:\n${logPath}`);
        }
      });
    });
  } catch (error) {
    dialog.showErrorBox('Axon POS', `تعذر تشغيل خدمة Axon POS.\n${error.message}`);
  }
}

function stopBackend() {
  if (!backend) return Promise.resolve();
  const instance = backend;
  if (!instance.stopping) {
    backendUrl = undefined;
    instance.child.stdin.end();
    const timeout = setTimeout(() => instance.child.kill(), 7000);
    instance.stopping = instance.exited.finally(() => clearTimeout(timeout));
  }
  return instance.stopping;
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
    stopBackend,
    startBackend,
    isQuitting: () => quitting,
  });

  const handlers = {
    snapshot: updates.snapshot,
    check: () => { void updates.check('manual'); },
    install: () => { void updates.install(); },
    log: updates.readLog,
  };
  for (const [action, handler] of Object.entries(handlers)) {
    ipcMain.handle(`updates:${action}`, (event) => {
      if (mainWindow.isDestroyed() || event.sender !== mainWindow.webContents ||
          !event.senderFrame || event.senderFrame !== event.sender.mainFrame) {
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
  registerSetupIpc({
    ...context,
    onReady() {
      if (!isDev) startBackend();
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

  ipcMain.handle('backend-url', async () => {
    await backendReady;
    return backendUrl ?? null;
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
  if (!backend) return;
  event.preventDefault();
  stopBackend().then(() => app.quit());
});

app.on('window-all-closed', () => {
  app.quit();
});
