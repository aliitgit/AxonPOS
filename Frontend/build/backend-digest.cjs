const { fileDigest } = require('../electron/core/files.cjs');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

// Hash the final bytes after any Authenticode signature. The extraResources
// copy excludes exactly this filename from a second signing pass.
module.exports = async function beforePack({ packager }) {
  const file = path.resolve('backend-bin/axon-backend.exe');
  const temp = path.resolve('backend-bin', randomUUID() + '.exe');
  fs.copyFileSync(file, temp, fs.constants.COPYFILE_EXCL);
  try {
    await packager.signIf(temp);
    fs.renameSync(temp, file);
  } finally {
    if (fs.existsSync(temp)) fs.unlinkSync(temp);
  }
  const sha512 = fileDigest(file);
  fs.writeFileSync('dist/backend-digest.json', JSON.stringify({ sha512 }));
};
