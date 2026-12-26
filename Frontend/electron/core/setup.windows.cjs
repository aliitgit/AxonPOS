const path = require('node:path');
const fs = require('node:fs');
const { promisify } = require('node:util');
const { execFile } = require('node:child_process');
const { regularFile, fileDigest } = require('./files.cjs');

function shortcut(app, shell, create = false) {
  if (!app.isPackaged || process.platform !== 'win32') return 'unsupported';
  const target = app.getPath('exe');
  const name = 'Axon POS.lnk';
  const desktop = app.getPath('desktop');
  const dirs = [desktop, process.env.PUBLIC && path.join(process.env.PUBLIC, 'Desktop')].filter(Boolean);
  for (const dir of dirs) {
    const link = path.join(dir, name);
    if (!fs.existsSync(link)) continue;
    try {
      if (shell.readShortcutLink(link).target.toLowerCase() === target.toLowerCase()) return 'exists';
    } catch {
      /* Don't overwrite an unrelated or invalid shortcut. */
    }
    return 'occupied';
  }
  if (!create) return 'available';
  const link = path.join(desktop, name);
  if (
    !shell.writeShortcutLink(link, 'create', {
      target,
      cwd: path.dirname(target),
      appUserModelId: 'com.axon.pos',
    })
  )
    throw new Error('تعذر إنشاء اختصار سطح المكتب.');
  return 'exists';
}

function installerSource(app, resources) {
  if (!app.isPackaged || process.platform !== 'win32') return null;
  try {
    const record = path.join(resources, 'setup-origin.txt');
    regularFile(record, 4096);
    const [source, cache] = fs.readFileSync(record, 'utf16le').split('\n');
    const expected = path.join(process.env.LOCALAPPDATA, 'axonpos-updater', 'installer.exe');
    if (
      !/^[a-z]:\\/i.test(source) ||
      path.resolve(source) !== source ||
      path.basename(source) !== 'Axon-POS-Setup-' + app.getVersion() + '.exe' ||
      cache.toLowerCase() !== expected.toLowerCase()
    )
      return null;
    const stat = regularFile(source, 1024 ** 3);
    if (!stat.size || stat.size !== regularFile(expected).size) return null;
    const actual = fs.realpathSync.native(source).toLowerCase();
    if (
      actual !== source.toLowerCase() ||
      [
        path.dirname(app.getPath('exe')),
        process.env.LOCALAPPDATA,
        app.getPath('appData'),
        process.env.SystemRoot,
        process.env.ProgramFiles,
      ]
        .filter(Boolean)
        .some((dir) => actual.startsWith(dir.toLowerCase() + path.sep))
    )
      return null;
    return { source, cache: expected };
  } catch {
    return null;
  }
}

async function cleanup(app, shell, dialog, win, resources) {
  const candidate = installerSource(app, resources);
  if (!candidate) return false;
  const { source, cache } = candidate;
  const answer = await dialog.showMessageBox(win, {
    type: 'question',
    buttons: ['احتفاظ', 'نقل إلى سلة المحذوفات'],
    cancelId: 0,
    defaultId: 0,
    message: 'هل تريد إزالة ملف التنصيب الأصلي فقط؟',
    detail: source,
  });
  if (answer.response !== 1) return false;
  const exe = path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  await promisify(execFile)(
    exe,
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      "$ErrorActionPreference='Stop'; [IO.File]::Open($env:AXON_SOURCE,'Open','Read','None').Dispose()",
    ],
    { env: { ...process.env, AXON_SOURCE: source }, windowsHide: true, timeout: 8000 },
  );
  if (installerSource(app, resources)?.source !== source || fileDigest(source) !== fileDigest(cache))
    return false;
  await shell.trashItem(source);
  return true;
}
module.exports = { shortcut, installerSource, cleanup };
