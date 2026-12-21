const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');

const folders = ['config', 'logs', 'templates', 'templates/invoices', 'templates/labels',
  'templates/reports', 'exports', 'exports/pdf', 'exports/excel', 'temp'];

function inside(base, target) {
  const relative = path.relative(base, target);
  return !path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep);
}

function normalizeRoot(input) {
  if (typeof input !== 'string' || !path.isAbsolute(input) || input.includes('\0') ||
      input.split(path.sep).some(part => part === '..' || part === '.')) {
    throw new Error('اختر مساراً محلياً كاملاً.');
  }
  if (process.platform === 'win32' && (!/^[a-z]:\\/i.test(input) ||
      input.slice(3).split('\\').some(part => /[<>:"/|?*\x00-\x1f]|[. ]$/.test(part) ||
        /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(part)))) {
    throw new Error('اختر مجلداً على قرص محلي، مسارات الشبكة غير مدعومة.');
  }
  const result = path.resolve(input);
  return result === path.parse(result).root ? path.join(result, 'AxonPOS') : result;
}

async function ensureLocal(root) {
  if (process.platform !== 'win32') return;
  // Drive letters can point to mapped shares. Only pass the validated drive letter.
  const exe = path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  let type;
  try {
    const { stdout } = await promisify(execFile)(exe, ['-NoProfile', '-NonInteractive', '-Command',
      "[IO.DriveInfo]::new('" + root[0] + ":\\').DriveType.ToString()"],
      { windowsHide: true, timeout: 8000 });
    type = stdout.trim();
  } catch {
    throw new Error('تعذّر التحقق من نوع القرص المحلي عبر Windows PowerShell.');
  }
  if (!['Fixed', 'Removable'].includes(type)) throw new Error('القرص غير متاح أو غير محلي.');
}

function probe(dir) {
  const file = path.join(dir, '.axon-write-' + randomUUID());
  const fd = fs.openSync(file, 'wx', 0o600);
  try { fs.writeSync(fd, 'ok'); }
  finally { fs.closeSync(fd); fs.unlinkSync(file); }
}

function statDirectory(dir) {
  const stat = fs.lstatSync(dir, { throwIfNoEntry: false });
  if (stat && !stat.isDirectory()) throw new Error('المسار يحتوي على ملف أو رابط بدلاً من مجلد محلي.');
  return stat;
}

function createPathManager(app) {
  const userData = app.getPath('userData');
  const protectedDirs = [userData, path.dirname(app.getPath('exe')), app.getAppPath(),
    process.env.SystemRoot, process.env.ProgramFiles, process.env['ProgramFiles(x86)'],
    process.env.ProgramW6432, process.env.ProgramData,
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs')].filter(Boolean);
  // The installer preserves the backend connection file separately from workstation data.
  const backendEnv = path.join(app.getPath('appData'), 'Axon POS', 'backend', '.env');
  const bootstrapFile = path.join(userData, 'bootstrap.json');
  const legacyPrinterFile = path.join(userData, 'config', 'printers.json');
  const suggestedPath = path.join(app.getPath('home'), 'AxonPOS');
  let current;

  async function validateDataPath(input, { create = false, existing = false } = {}) {
    const root = normalizeRoot(input);
    if (protectedDirs.some(dir => inside(dir, root)) ||
        /^(\$Recycle\.Bin|System Volume Information)$/i.test(root.slice(path.parse(root).root.length).split(path.sep)[0])) {
      throw new Error('اختر مجلداً خارج النظام ومجلد تنصيب البرنامج.');
    }
    await ensureLocal(root);
    const parent = path.dirname(root);
    let cursor = path.parse(root).root;
    for (const part of root.slice(cursor.length).split(path.sep)) {
      cursor = path.join(cursor, part);
      if (!statDirectory(cursor)) {
        if (cursor !== root || existing) throw new Error('مجلد البيانات غير متاح. أعد توصيل القرص أو اختر مجلداً آخر.');
        break;
      }
      const actual = fs.realpathSync.native(cursor);
      if (protectedDirs.some(dir => inside(dir, actual))) throw new Error('هذا المسار محمي.');
    }

    if (!statDirectory(root)) {
      if (!create) { probe(parent); return root; }
      fs.mkdirSync(root);
    }
    probe(root);
    for (const name of folders) {
      const dir = path.join(root, name);
      if (!statDirectory(dir)) {
        if (existing && name === 'config') throw new Error('مجلد الإعدادات مفقود. تأكد من اختيار قرص البيانات الصحيح.');
        if (!create) continue;
        fs.mkdirSync(dir);
      }
      probe(dir);
    }
    for (const name of ['config/printers.json', 'logs/backend.log', 'logs/updater.log']) {
      const stat = fs.lstatSync(path.join(root, name), { throwIfNoEntry: false });
      if (stat && (!stat.isFile() || stat.nlink !== 1)) throw new Error('ملف الإعدادات أو السجل ليس ملفاً محلياً عادياً.');
      if (stat) fs.accessSync(path.join(root, name), fs.constants.R_OK | fs.constants.W_OK);
    }
    return root;
  }

  function getPaths() {
    if (!current) throw new Error('لم تكتمل تهيئة التخزين المحلي.');
    return current;
  }

  function pathsFor(root) {
    return Object.freeze({
      root, config: path.join(root, 'config'), logs: path.join(root, 'logs'),
      printerSettings: path.join(root, 'config', 'printers.json'),
      templates: path.join(root, 'templates'), exports: path.join(root, 'exports'), temp: path.join(root, 'temp'),
    });
  }

  return {
    backendEnv, bootstrapFile, legacyPrinterFile, suggestedPath, validateDataPath, pathsFor, getPaths,
    initializePaths: (root, existing) => validateDataPath(root, { create: true, existing }),
    activate(root) { current = pathsFor(root); },
    getDataPath: () => getPaths().root,
    getPrinterSettingsPath: () => getPaths().printerSettings,
    getConfigPath: () => getPaths().config,
    getLogsPath: () => getPaths().logs,
  };
}

module.exports = { createPathManager, normalizeRoot };
