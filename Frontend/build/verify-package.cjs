const path = require('node:path');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { getCurrentFuseWire, FuseV1Options } = require('@electron/fuses');
const { listPackage, extractFile } = require('@electron/asar');
const { fileDigest } = require('../electron/core/files.cjs');
const { load } = require('js-yaml');
const { version } = require('../package.json');

async function verify() {
  const app = 'release/win-unpacked/';
  const asar = app + 'resources/app.asar';
  const files = listPackage(asar).map((file) => file.replaceAll('\\', '/'));
  const unexpected = files.filter((file) =>
    /(?:^|\/)(?:\.env(?:\..*)?|tests?|__tests__|experiment|licensing)(?:$|\/)|\.(?:test\.cjs|map|bak|sql|key|pfx|pem|mdf|ldf|ts)$/i.test(
      file,
    ),
  );
  assert.deepEqual(unexpected, []);
  for (const module of [
    'qrcode-generator/dist/qrcode.js',
    'bwip-js/dist/bwip-js-node.js',
    'electron-updater/package.json',
  ]) {
    assert.ok(files.includes('/node_modules/' + module), module);
  }
  const pkg = JSON.parse(extractFile(asar, 'package.json'));
  assert.equal(pkg.version, version);
  const entry = fs.readFileSync('dist/index.html', 'utf8').match(/assets\/index-[\w-]+\.js/)[0];
  for (const source of [
    'dist/index.html',
    'dist/' + entry,
    'main.cjs',
    'electron/core/setup.ipc.cjs',
    'electron/core/backend.cjs',
    'electron/printing/preload.printing.cjs',
    'dist/img/aurora-pos.png',
  ]) {
    assert.ok(
      extractFile(asar, path.normalize(source)).equals(fs.readFileSync(source)),
      source + ' is stale',
    );
  }
  assert.ok(
    extractFile(asar, path.join('dist', entry)).toString().includes('مدير النظام الأول'),
    'missing first-start setup',
  );
  const manifest = JSON.parse(extractFile(asar, 'dist/backend-digest.json'));
  assert.equal(fileDigest('backend-bin/axon-backend.exe'), manifest.sha512);
  assert.equal(fileDigest(app + 'resources/backend-bin/axon-backend.exe'), manifest.sha512);
  const feed = load(fs.readFileSync(app + 'resources/app-update.yml', 'utf8'));
  assert.deepEqual(
    [feed.provider, feed.owner, feed.repo, feed.token],
    ['github', 'aliitgit', 'AxonPOS', undefined],
  );
  const latest = load(fs.readFileSync('release/latest.yml', 'utf8'));
  assert.equal(latest.version, version);
  assert.equal(latest.path, 'Axon-POS-Setup-' + version + '.exe');
  assert.equal(fileDigest('release/' + latest.path), latest.sha512);
  const wire = await getCurrentFuseWire(app + 'Axon POS.exe');
  for (const name of ['RunAsNode', 'EnableNodeOptionsEnvironmentVariable', 'EnableNodeCliInspectArguments'])
    assert.equal(wire[FuseV1Options[name]], 48, name);
  for (const name of ['EnableEmbeddedAsarIntegrityValidation', 'OnlyLoadAppFromAsar'])
    assert.equal(wire[FuseV1Options[name]], 49, name);
  console.log('PASS packaged files, provider, SHA-512, backend integrity and Electron fuses');
}
verify().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
