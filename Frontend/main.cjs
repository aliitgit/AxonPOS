const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const { autoUpdater } = require('electron-updater');
const { spawn } = require('node:child_process');
const { createWriteStream, mkdirSync } = require('node:fs');
const { createInterface } = require('node:readline');
const path = require('path');

const isDev = !app.isPackaged;
let backend;
let backendReady;
let backendUrl;
let quitting = false;
let installingUpdate = false;

autoUpdater.autoDownload = true;
autoUpdater.autoInstallOnAppQuit = true;

function startBackend() {
  const dataDir = path.join(app.getPath('appData'), 'Axon POS', 'backend');
  const logPath = path.join(dataDir, 'backend.log');
  try {
    mkdirSync(dataDir, { recursive: true });
    const resourceDir = path.join(process.resourcesPath, 'backend-bin');
    const child = spawn(path.join(resourceDir, 'axon-backend.exe'), [
      '--electron', '--env-file', path.join(dataDir, '.env'),
    ], {
      cwd: resourceDir,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    const log = createWriteStream(logPath, { flags: 'w' });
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
  if (isDev) return;

  autoUpdater.on('update-available', (info) => {
    console.log('تحديث جديد متوفر:', info.version);
  });

  autoUpdater.on('download-progress', (progress) => {
    console.log(`جاري تحميل التحديث: ${Math.round(progress.percent)}%`);
  });

  autoUpdater.on('update-downloaded', (info) => {
    dialog
      .showMessageBox(mainWindow, {
        type: 'info',
        title: 'تحديث جديد لـ Axon POS',
        message: `تم تحميل الإصدار ${info.version} بنجاح. هل تريد إعادة تشغيل التطبيق لتثبيته الآن؟`,
        buttons: ['تحديث وإعادة التشغيل', 'لاحقاً'],
      })
      .then(async (result) => {
        if (result.response === 0 && !quitting) {
          installingUpdate = true;
          await stopBackend();
          if (quitting) return;
          autoUpdater.quitAndInstall();
        }
      })
      .catch((error) => {
        console.error('Update prompt:', error);
      });
  });

  autoUpdater.on('error', (err) => {
    console.error('خطأ في التحديث التلقائي:', err);
    if (installingUpdate && !quitting && !backend) {
      installingUpdate = false;
      startBackend();
    }
  });

  autoUpdater.checkForUpdates().catch(() => {}); // The updater also emits 'error'.
}

function createWindow() {
  const mainWindow = new BrowserWindow({
    width: 1280,
    height: 720,
    frame: false,
    backgroundColor: '#090d16',
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false,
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

  if (isDev) {
    mainWindow.loadURL('http://localhost:3000');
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

  app.whenReady().then(() => {
    if (!isDev) startBackend();
    setupAutoUpdater(createWindow());
  });
}

app.on('before-quit', (event) => {
  quitting = true;
  if (!backend) return;
  event.preventDefault();
  stopBackend().then(() => app.quit());
});

app.on('window-all-closed', () => {
  app.quit();
});
