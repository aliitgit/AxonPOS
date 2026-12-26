const { shortcut, installerSource, cleanup } = require('./setup.windows.cjs');
const fs = require('node:fs');
const { regularFile } = require('./files.cjs');
const { app, safeStorage, shell, ipcMain, dialog } = require('electron');
const { createBootstrap } = require('./bootstrap.cjs');
const { normalizeRoot } = require('./paths.cjs');
const { authorize } = require('./authorize.cjs');

function messageFor(error) {
  if (['EACCES', 'EPERM', 'EROFS'].includes(error.code))
    return 'لا توجد صلاحية للكتابة. اختر مجلداً محلياً آخر.';
  if (error.code === 'ENOSPC') return 'المساحة المتاحة على القرص غير كافية.';
  if (error.code === 'ENOENT') return 'القرص أو المجلد غير متاح.';
  if (error.code) return 'تعذّر الوصول إلى ملفات التخزين (' + error.code + ').';
  return error.message;
}

function registerSetupIpc({ getMainWindow, trustedURL, paths, onReady, checkDatabase, provision }) {
  const setup = createBootstrap(paths);
  // Preserve only a folder chosen in the native picker. Never deserialize a
  // path supplied by the renderer as an approved location after a restart.
  const draft = paths.bootstrapFile + '.pending';
  async function resumeFolder() {
    try {
      if (regularFile(draft, 16384, true) && (await safeStorage.isAsyncEncryptionAvailable()))
        return normalizeRoot((await safeStorage.decryptStringAsync(fs.readFileSync(draft))).result);
    } catch {
      /* A damaged draft never replaces the approved default. */
    }
  }
  async function rememberFolder(root) {
    try {
      if (!first || !(await safeStorage.isAsyncEncryptionAvailable())) return;
      if (regularFile(draft, 16384, true)) fs.unlinkSync(draft);
      if (root !== paths.suggestedPath)
        fs.writeFileSync(draft, await safeStorage.encryptStringAsync(root), { flag: 'wx', mode: 0o600 });
    } catch {
      /* User can still reselect a directory after interruption. */
    }
  }
  let allowed;
  let first = false;
  let verified = false;
  let repair = false,
    recovering = false,
    needsData = false;
  function firstRun() {
    if (!first && !repair) throw new Error('هذه العملية متاحة عند الإعداد الأول فقط.');
  }
  let started = false;
  let pending = Promise.resolve();

  function selected(value) {
    if (!allowed || value !== allowed) throw new Error('اختر المجلد من نافذة الاستعراض.');
    return value;
  }

  const handlers = {
    'get-status': async () => {
      const result = await setup.getStatus();
      recovering = ['corrupt', 'recovery', 'partial'].includes(result.state);
      first = result.state === 'first' || recovering;
      allowed = first ? result.path : undefined;
      if (first) {
        if (!recovering) result.path = allowed = (await resumeFolder()) || allowed;
        result.version = require('../../package.json').version;
        result.shortcut = shortcut(app, shell);
        result.cleanup = Boolean(installerSource(app, process.resourcesPath));
      }
      return result;
    },
    'verify-station': async () => {
      if (!started) throw new Error('افحص ملفات المحطة أولاً.');
      const db = await checkDatabase(false);
      if (db.status !== 'ready' || !db.setup) throw new Error('تعذّر فحص جاهزية المشروع.');
      repair = !db.setup.ready;
      if (!repair) return { state: 'ready' };
      allowed = paths.getDataPath();
      return {
        state: 'incomplete',
        path: allowed,
        version: require('../../package.json').version,
        shortcut: shortcut(app, shell),
      };
    },
    'select-folder': async (win) => {
      if (repair) throw new Error('المسار الحالي معتمد.');
      const result = await dialog.showOpenDialog(win, {
        title: 'اختر مجلد بيانات Axon POS',
        properties: ['openDirectory', 'createDirectory'],
      });
      if (result.canceled) return null;
      allowed = normalizeRoot(result.filePaths[0]);
      return allowed;
    },
    'validate-path': async (_, value) => {
      const validation = await setup.validatePath(selected(value));
      if (first) await rememberFolder(validation.path);
      return validation;
    },
    'check-database': async (_, retry) => {
      firstRun();
      const state = await checkDatabase(retry === true);
      needsData = !!state.setup?.allowed && !state.setup.ready;
      verified = !!state.setup && state.status === 'ready' && state.connected && state.done > 0;
      return state;
    },
    provision: async (_, input) => {
      firstRun();
      if (!verified || !needsData) throw new Error('تتطلب التهيئة فحص قاعدة البيانات أولاً.');
      const result = await provision(input);
      needsData = false;
      return result;
    },
    'backup-folder': async (win) => {
      firstRun();
      if (!verified || !needsData) throw new Error('افحص جاهزية المشروع.');
      const selected = await dialog.showOpenDialog(win, {
        title: 'مجلد النسخ على هذا الجهاز',
        properties: ['openDirectory', 'createDirectory'],
      });
      return selected.canceled ? null : selected.filePaths[0];
    },
    'create-shortcut': () => {
      firstRun();
      if (!verified) throw new Error('اختبر الاتصال أولاً.');
      return shortcut(app, shell, true);
    },
    initialize: async (win, options) => {
      firstRun();
      const approved = selected(options?.path);
      if (!verified) throw new Error('تحقق من اتصال قاعدة البيانات.');
      const final = await checkDatabase(false);
      if (final.status !== 'ready' || !final.setup?.ready) throw new Error('تحقق من جاهزية المشروع.');
      if (repair) {
        await paths.initializePaths(approved, true);
        repair = false;
        return { state: 'ready' };
      }
      const result = await setup.complete(approved, recovering);
      await rememberFolder(paths.suggestedPath);
      if (options.cleanup === true) {
        try {
          result.cleaned = await cleanup(app, shell, dialog, win, process.resourcesPath);
        } catch {
          result.cleaned = false;
        }
      }
      return result;
    },
  };

  for (const [name, handler] of Object.entries(handlers)) {
    ipcMain.handle('axon:setup:' + name, (event, value) => {
      const run = async () => {
        try {
          const win = authorize(event, getMainWindow, trustedURL);
          if (started && !repair && !['get-status', 'verify-station'].includes(name))
            throw new Error('اكتملت التهيئة مسبقاً.');
          const data = await handler(win, value);
          if (data?.state === 'ready' && !started) {
            onReady();
            first = false;
            started = true;
          }
          return { data };
        } catch (error) {
          return { error: messageFor(error) };
        }
      };
      pending = pending.then(run, run);
      return pending;
    });
  }
}

module.exports = { registerSetupIpc };
