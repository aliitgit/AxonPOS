const { ipcMain, dialog } = require('electron');
const { createBootstrap } = require('./bootstrap.cjs');
const { normalizeRoot } = require('./paths.cjs');
const { authorize } = require('./authorize.cjs');

function messageFor(error) {
  if (['EACCES', 'EPERM', 'EROFS'].includes(error.code)) return 'لا توجد صلاحية للكتابة. اختر مجلداً محلياً آخر.';
  if (error.code === 'ENOSPC') return 'المساحة المتاحة على القرص غير كافية.';
  if (error.code === 'ENOENT') return 'القرص أو المجلد غير متاح.';
  if (error.code) return 'تعذّر الوصول إلى ملفات التخزين (' + error.code + ').';
  return error.message;
}

function registerSetupIpc({ getMainWindow, trustedURL, paths, onReady }) {
  const setup = createBootstrap(paths);
  let allowed;
  let started = false;
  let pending = Promise.resolve();

  function selected(value) {
    if (!allowed || value !== allowed) throw new Error('اختر المجلد من نافذة الاستعراض.');
    return value;
  }

  const handlers = {
    'get-status': async () => {
      const result = await setup.getStatus();
      allowed = result.state === 'first' ? result.path : undefined;
      return result;
    },
    'select-folder': async (win) => {
      const result = await dialog.showOpenDialog(win, {
        title: 'اختر مجلد بيانات Axon POS', properties: ['openDirectory', 'createDirectory'],
      });
      if (result.canceled) return null;
      allowed = normalizeRoot(result.filePaths[0]);
      return allowed;
    },
    'validate-path': (_, value) => setup.validatePath(selected(value)),
    initialize: (_, value) => setup.complete(selected(value), false),
    'recover-path': (_, value) => setup.complete(selected(value), true),
  };

  for (const [name, handler] of Object.entries(handlers)) {
    ipcMain.handle('axon:setup:' + name, (event, value) => {
      const run = async () => {
        try {
          const win = authorize(event, getMainWindow, trustedURL);
          if (started && name !== 'get-status') throw new Error('اكتملت التهيئة مسبقاً.');
          const data = await handler(win, value);
          if (data?.state === 'ready' && !started) {
            onReady();
            started = true;
          }
          return { data };
        } catch (error) { return { error: messageFor(error) }; }
      };
      pending = pending.then(run, run);
      return pending;
    });
  }
}

module.exports = { registerSetupIpc };
