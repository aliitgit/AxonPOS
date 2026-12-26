const fs = require('node:fs');
const { randomUUID } = require('node:crypto');
const { normalizeRoot } = require('./paths.cjs');
const { migratePrinterSettings, inspectPrinterSettings } = require('../printing/printer.settings.cjs');

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const isDate = value => typeof value === 'string' && Number.isFinite(Date.parse(value));

function readBootstrap(file) {
  let raw;
  try {
    require('./files.cjs').regularFile(file, 1024 * 1024);
    raw = fs.readFileSync(file, 'utf8');
  }
  catch (error) { if (error.code === 'ENOENT') return { state: 'first' }; throw error; }
  let data;
  try {
    data = JSON.parse(raw);
    if (data?.schemaVersion === 1 && typeof data.setupCompleted === 'boolean' &&
        typeof data.installationId === 'string' && uuid.test(data.installationId) &&
        isDate(data.createdAt) && isDate(data.updatedAt) &&
        normalizeRoot(data.dataPath) === data.dataPath) {
      return { state: data.setupCompleted ? 'configured' : 'partial', data, raw };
    }
  } catch { /* Recovery requires explicit confirmation. */ }
  return { state: 'corrupt', raw, data };
}

function commit(file, previous, data) {
  const temp = file + '.' + randomUUID() + '.tmp';
  const fd = fs.openSync(temp, 'wx', 0o600);
  try {
    try {
      fs.writeFileSync(fd, JSON.stringify(data, null, 2) + '\n');
      fs.fsyncSync(fd);
    } finally { fs.closeSync(fd); }
    if (readBootstrap(file).raw !== previous.raw) throw new Error('تغيّر ملف التهيئة. أعد الفحص.');
    if (previous.state === 'corrupt') {
      fs.copyFileSync(file, file + '.' + randomUUID() + '.bak', fs.constants.COPYFILE_EXCL);
    }
    fs.renameSync(temp, file);
  } finally {
    try { fs.unlinkSync(temp); } catch (error) { if (error.code !== 'ENOENT') console.warn(error.code); }
  }
}

function createBootstrap(paths) {
  const file = paths.bootstrapFile;
  let last;
  let ready = false;

  function activate(root) {
    paths.activate(root);
    ready = true;
    return { state: 'ready' };
  }

  async function getStatus() {
    if (ready) return { state: 'ready' };
    last = readBootstrap(file);
    if (last.state === 'first') return { state: 'first', path: paths.suggestedPath };
    if (last.state === 'partial') return { state: 'partial', path: last.data.dataPath };
    if (last.state === 'corrupt') return { state: 'corrupt', path: '' };
    try {
      const root = await paths.initializePaths(last.data.dataPath, true);
      return activate(root);
    } catch (error) {
      return { state: 'recovery', path: last.data.dataPath, reason: error.code ? undefined : error.message };
    }
  }

  async function validatePath(input) {
    const root = await paths.validateDataPath(input);
    let free;
    try {
      const stats = fs.statfsSync(fs.existsSync(root) ? root : require('node:path').dirname(root));
      free = stats.bavail * stats.bsize;
    } catch { /* Some removable drives do not report capacity. */ }
    return { path: root, printers: inspectPrinterSettings(paths, root), free };
  }

  async function complete(input, recovering) {
    if (ready || !last || recovering !== (last.state !== 'first') || readBootstrap(file).raw !== last.raw) {
      throw new Error('تغيّرت حالة التهيئة. أعد الفحص.');
    }
    const root = await paths.initializePaths(input, false);
    migratePrinterSettings(paths, root);
    const now = new Date().toISOString();
    const oldId = last.data?.installationId;
    commit(file, last, {
      schemaVersion: 1, setupCompleted: true, dataPath: root,
      installationId: typeof oldId === 'string' && uuid.test(oldId) ? oldId : randomUUID(),
      createdAt: isDate(last.data?.createdAt) ? last.data.createdAt : now,
      updatedAt: now,
    });
    return activate(root);
  }
  return { getStatus, validatePath, complete };
}

module.exports = { createBootstrap };
