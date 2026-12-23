// Run after the local --dir build. No signing secrets or issuance utilities
// should ever enter the installer inputs.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const asar = require('@electron/asar');
const root = path.resolve(process.argv[2] || 'release/usb-local/win-unpacked');
const resources = path.join(root, 'resources');
const archive = path.join(resources, 'app.asar');
const backend = path.join(resources, 'backend-bin', 'axon-backend.exe');
assert(fs.statSync(path.join(root, 'Axon POS.exe')).size > 0);
const entries = asar.listPackage(archive).map((s) => s.replaceAll('\\', '/'));
assert(entries.includes('/electron/licensing/license.ipc.cjs'));
assert(asar.extractFile(archive, 'main.cjs').includes('registerLicenseIpc'));
assert(
  asar.extractFile(archive, path.normalize('electron/printing/preload.printing.cjs')).includes('axonLicense'),
);
const key = fs.readFileSync(path.resolve(__dirname, '../../Backend/licensing/public_key.txt'), 'utf8').trim();
const bytes = fs.readFileSync(backend);
assert(bytes.equals(fs.readFileSync(path.resolve(__dirname, '../backend-bin/axon-backend.exe'))));
assert(bytes.includes(key) && bytes.includes('LICENSE_REQUIRED') && bytes.includes('casher/licensing'));
assert(!bytes.includes('casher/tools/axon-license') && !bytes.includes('private PEM path'));
const banned =
  /(^|[\\/])(?:axon\.license|\.env(?:\..*)?|axon-license(?:\.exe)?|[^\\/]+\.(?:pem|key|pfx|p12))$/i;
const files = fs.readdirSync(root, { recursive: true });
for (const name of [...entries, ...files]) assert(!banned.test(name), name);
for (const name of files) {
  const file = path.join(root, name);
  if (!fs.statSync(file).isFile()) continue;
  const b = fs.readFileSync(file);
  assert(
    !b.includes('-----BEGIN PRIVATE KEY-----') && !b.includes('-----BEGIN ENCRYPTED PRIVATE KEY-----'),
    name,
  );
}
console.log(
  'PASS local EXE, backend byte match, embedded public key and IPC; no private key markers, license files, env files or issuing tool found',
);
