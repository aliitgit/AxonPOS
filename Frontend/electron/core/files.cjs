const fs = require('node:fs');
const { createHash } = require('node:crypto');
const { Writable } = require('node:stream');

function regularFile(file, maxSize = Infinity, optional = false) {
  const meta = fs.lstatSync(file, { throwIfNoEntry: !optional });
  if (!meta && optional) return;
  if (!meta.isFile() || meta.nlink !== 1 || meta.size > maxSize) throw new Error('ملف غير صالح أو حجمه كبير.');
  return meta;
}

function fileDigest(file) {
  // The digest covers bytes, not link count. Backup and sync tools can
  // legitimately create extra hard links to read-only release artifacts.
  const source = fs.lstatSync(file);
  if (!source.isFile() || source.size > 1024 ** 3) throw new Error('ملف تنفيذي غير صالح.');
  const hash = createHash('sha512');
  const data = Buffer.allocUnsafe(256 * 1024);
  const fd = fs.openSync(file, 'r');
  try {
    const opened = fs.fstatSync(fd);
    if (opened.dev !== source.dev || opened.ino !== source.ino || opened.size !== source.size)
      throw new Error('تغيّر الملف أثناء الفحص.');
    let size, remaining = source.size;
    while ((size = fs.readSync(fd, data)) > 0) {
      remaining -= size;
      if (remaining < 0) throw new Error('تغيّر الملف أثناء الفحص.');
      hash.update(data.subarray(0, size));
    }
    if (remaining !== 0) throw new Error('تغيّر الملف أثناء الفحص.');
    return hash.digest('base64');
  } finally { fs.closeSync(fd); }
}

function appendLog(file, data) {
  if (regularFile(file, Infinity, true)?.size >= 1024 * 1024) {
    regularFile(file + '.1', Infinity, true);
    fs.renameSync(file, file + '.1');
  }
  fs.appendFileSync(file, data, { mode: 0o600 });
}

function logStream(file) {
  return new Writable({
    write(data, _encoding, done) {
      try { appendLog(typeof file === 'function' ? file() : file, data); } catch (err) { console.warn('Log write failed', err.code); }
      done();
    },
  });
}

module.exports = { regularFile, fileDigest, appendLog, logStream };
