const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

function normalizeA4(value) {
  if (!value || typeof value !== 'object' || typeof value.deviceName !== 'string' ||
      !value.deviceName.trim() || value.deviceName.length > 512 ||
      !['portrait', 'landscape'].includes(value.orientation) ||
      !Number.isInteger(value.copies) || value.copies < 1 || value.copies > 5 ||
      typeof value.color !== 'boolean') {
    throw new Error('إعدادات طابعة A4 غير صالحة.');
  }
  return { deviceName: value.deviceName, paperSize: 'A4', orientation: value.orientation,
    copies: value.copies, color: value.color, silent: true };
}

function readSettings(file) {
  const empty = () => ({ schemaVersion: 1, a4: null, receipt: null, label: null });
  let raw;
  try {
    require('../core/files.cjs').regularFile(file, 1024 * 1024);
    raw = fs.readFileSync(file, 'utf8');
  }
  catch (err) { if (err.code === 'ENOENT') return empty(); throw err; }
  let data;
  try { data = JSON.parse(raw); }
  catch { throw new Error('ملف إعدادات الطباعة تالف. احتفظ بنسخة منه قبل إصلاحه.'); }
  if (!data || data.schemaVersion !== 1 || !Object.hasOwn(data, 'a4')) {
    throw new Error('إصدار ملف إعدادات الطباعة غير مدعوم.');
  }
  return { ...empty(), ...data, a4: data.a4 === null ? null : normalizeA4(data.a4) };
}

function inspectPrinterSettings(paths, root) {
  const target = paths.pathsFor(root).printerSettings;
  const source = paths.legacyPrinterFile;
  if (fs.lstatSync(target, { throwIfNoEntry: false })) {
    readSettings(target);
    return 'existing';
  }
  const legacy = fs.lstatSync(source, { throwIfNoEntry: false });
  if (!legacy) return 'empty';
  if (!legacy.isFile()) throw new Error('ملف إعدادات الطابعة القديم ليس ملفاً عادياً.');
  readSettings(source);
  return 'legacy';
}

function migratePrinterSettings(paths, root) {
  if (inspectPrinterSettings(paths, root) !== 'legacy') return;
  const target = paths.pathsFor(root).printerSettings;
  fs.copyFileSync(paths.legacyPrinterFile, target, fs.constants.COPYFILE_EXCL);
  readSettings(target);
}

function createPrinterSettingsStore(paths) {
  function read() {
    const dir = fs.lstatSync(paths.getConfigPath(), { throwIfNoEntry: false });
    if (!dir?.isDirectory()) throw new Error('مجلد إعدادات الطباعة غير متاح. أعد توصيل القرص.');
    return readSettings(paths.getPrinterSettingsPath());
  }

  function saveA4(input) {
    const a4 = normalizeA4(input);
    return write({ ...read(), a4 });
  }

  function write(next) {
    const file = paths.getPrinterSettingsPath();
    const dir = path.dirname(file);
    const temp = path.join(dir, `.printers-${randomUUID()}.tmp`);
    try {
      const fd = fs.openSync(temp, 'wx', 0o600);
      try { fs.writeFileSync(fd, JSON.stringify(next, null, 2) + '\n', 'utf8'); fs.fsyncSync(fd); }
      finally { fs.closeSync(fd); }
      fs.renameSync(temp, file);
    } finally {
      try { fs.unlinkSync(temp); } catch (err) { if (err.code !== 'ENOENT') console.warn('Could not remove temporary printer config', err.code); }
    }
    return next;
  }
  return { read, saveA4, saveLabel: label => write({ ...read(), label }), saveDocument: document => write({ ...read(), document }) };
}

module.exports = { createPrinterSettingsStore, normalizeA4, inspectPrinterSettings, migratePrinterSettings };
