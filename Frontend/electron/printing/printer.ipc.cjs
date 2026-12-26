const { ipcMain, BrowserWindow, dialog } = require('electron');
const { createPrinterSettingsStore, normalizeA4 } = require('./printer.settings.cjs');

const CHANNELS = { list: 'axon:printing:list', testA4: 'axon:printing:test-a4', previewA4: 'axon:printing:preview-a4', getSettings: 'axon:printing:get-settings', saveA4: 'axon:printing:save-a4' };

const { authorize } = require('../core/authorize.cjs');

async function listPrinters(contents) {
  const printers = await contents.getPrintersAsync();
  return printers.map(p => ({
    name: p.name,
    displayName: p.displayName || p.name,
    description: p.description || '',
    isDefault: Boolean(p.isDefault),
  }));
}

function validateOptions(value) {
  if (!value || typeof value !== 'object' || typeof value.deviceName !== 'string' ||
      !value.deviceName.trim() || value.deviceName.length > 512 ||
      !Number.isInteger(value.copies) || value.copies < 1 || value.copies > 5 ||
      !['portrait', 'landscape'].includes(value.orientation) ||
      typeof value.silent !== 'boolean' || typeof value.color !== 'boolean') {
    throw new Error('Invalid A4 print settings');
  }
  return value;
}

// Static trusted test document: no renderer HTML, paths, or URLs are accepted.
function testDocument(orientation, color) {
  const landscape = orientation === 'landscape';
  const width = landscape ? '297mm' : '210mm';

  const colors = color ? ['#2563eb', '#dc2626', '#16a34a'] : ['#777', '#999', '#aaa'];
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
  <style>@page{size:A4 ${landscape ? 'landscape' : 'portrait'};margin:0}*{box-sizing:border-box}html,body{margin:0;padding:0}body{width:${width};padding:15mm;font:14px Tahoma,Arial,sans-serif;color:#111;background:white;print-color-adjust:exact;-webkit-print-color-adjust:exact}header{display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #111;padding-bottom:12px}h1{font-size:22px;margin:0}h2{font-size:18px;margin:24px 0 12px}p{line-height:1.8}table{width:100%;border-collapse:collapse;table-layout:fixed}th,td{border:1px solid #777;padding:10px;text-align:right}th{background:#eee}.scale{width:100mm;max-width:100%;height:12mm;border:1px solid #111;display:flex;margin-top:12px}.scale span{width:10%;border-left:1px solid #111}.scale span:nth-child(even){background:#ddd}.scale-label{width:100mm;max-width:100%;text-align:center;direction:ltr;margin:4px 0 12px}footer{margin-top:24px;border-top:1px solid #999;padding-top:10px;font-size:12px}</style></head>
  <body><header><h1 dir="ltr">Axon POS</h1><strong dir="ltr">A4 / PRINT TEST</strong></header>
  <h2>صفحة اختبار الطباعة</h2><p>اختبار اتجاه الورق، وضوح اللغة العربية، حدود الجدول ومقياس الطباعة.</p>
  <table><thead><tr><th>المادة</th><th>الكمية</th><th>المبلغ (د.ع)</th></tr></thead><tbody><tr><td>مادة تجريبية 01</td><td>2</td><td>2,000</td></tr><tr><td>مادة تجريبية 02</td><td>1</td><td>3,000</td></tr><tr><td>الإجمالي</td><td>3</td><td>5,000</td></tr></tbody></table>
  <h2>اختبار القياس</h2><p>عرض المسطرة أدناه 100 ملم عند الطباعة بالحجم الفعلي.</p><div class="scale">${'<span></span>'.repeat(10)}</div><p class="scale-label">0 — 100 mm</p><div style="display:flex;gap:4mm"><span style="width:22mm;height:9mm;background:${colors[0]};border:1px solid #777"></span><span style="width:22mm;height:9mm;background:${colors[1]};border:1px solid #777"></span><span style="width:22mm;height:9mm;background:${colors[2]};border:1px solid #777"></span></div><footer>مستند اختبار فقط — ليس فاتورة بيع.</footer></body></html>`;
}

function registerPrinterIpc({ getMainWindow, trustedURL, paths, requireSession }) {
  if (typeof getMainWindow !== 'function' || typeof trustedURL !== 'string') {
    throw new TypeError('getMainWindow and trustedURL are required');
  }
  function handle(channel, run) {
    ipcMain.handle(channel, async (event, token, ...args) => {
      authorize(event, getMainWindow, trustedURL);
      await requireSession(token, channel.startsWith('axon:printing:save-'));
      if (args.length > 2 || JSON.stringify(args).length > 6 * 1024 * 1024) throw new Error('طلب الطباعة كبير جداً.');
      return run(event, ...args);
    });
  }
  const store = createPrinterSettingsStore(paths);
  handle(CHANNELS.getSettings, (event) => {
    authorize(event, getMainWindow, trustedURL);
    return { a4: store.read().a4 };
  });
  handle(CHANNELS.saveA4, async (event, input) => {
    authorize(event, getMainWindow, trustedURL);
    const a4 = normalizeA4(input);
    const printers = await listPrinters(event.sender);
    authorize(event, getMainWindow, trustedURL);
    if (!printers.some(p => p.name === a4.deviceName)) {
      throw new Error('الطابعة المحددة غير معرّفة على هذا الجهاز. حدّث القائمة.');
    }
    return { a4: store.saveA4(a4).a4 };
  });
  const { normalize, render } = require('./SalesListPrintTemplate.cjs');
  const fs = require('node:fs/promises');
  const path = require('node:path');
  handle('axon:printing:document-settings', event => {
    authorize(event, getMainWindow, trustedURL);
    const { a4, document } = store.read();
    return document || (a4 && { deviceName:a4.deviceName, orientation:a4.orientation, copies:a4.copies, color:a4.color });
  });
  handle('axon:printing:save-document', async (event, input) => {
    authorize(event, getMainWindow, trustedURL);
    const settings = normalize(input);
    if (settings.deviceName && settings.deviceName !== '@default' && !(await listPrinters(event.sender)).some(p=>p.name===settings.deviceName)) throw new Error('الطابعة المحددة غير متاحة.');
    authorize(event, getMainWindow, trustedURL);
    store.saveDocument(settings);
  });
  const labels = require('./LabelPrintTemplate.cjs');
  handle('axon:printing:label-settings', event => {
    authorize(event, getMainWindow, trustedURL);
    return labels.normalize(store.read().label ?? undefined);
  });
  handle('axon:printing:save-label', async (event, input) => {
    authorize(event, getMainWindow, trustedURL);
    const settings = labels.normalize(input);
    if (settings.deviceName && settings.deviceName !== '@default' && !(await listPrinters(event.sender)).some(p=>p.name===settings.deviceName)) throw new Error('الطابعة المحددة غير متاحة.');
    authorize(event, getMainWindow, trustedURL);
    store.saveLabel(settings);
  });
  let printing = false;
  handle('axon:printing:document', (event, action, job) => output(event, action, job, false));
  handle('axon:printing:label', (event, action, job) => output(event, action, job, true));
  async function output(event, action, job, label) {
    const parent = authorize(event, getMainWindow, trustedURL);
    if (!['preview','pdf','print'].includes(action)) throw new Error('إجراء غير صالح.');
    const result = label ? labels.render(job, action) : null;
    if (label && action === 'preview') return result;
    const options = label ? { ...result.options, paper:'Custom', color:false } : normalize(job.options);
    const html = label ? result.html : render(job.invoice, job.project || {}, options);
    if (action === 'print' && printing) throw new Error('توجد مهمة طباعة قيد التنفيذ.');
    if (action === 'print') printing = true;
    let win;
    try {
      let deviceName;
      if (action === 'print') {
        if (!options.deviceName) throw new Error('اختر طابعة أولاً.');
        if (options.deviceName !== '@default') {
          const installed = (await listPrinters(event.sender)).some(p=>p.name===options.deviceName);
          if (!installed) throw new Error('الطابعة غير متاحة. حدّث القائمة.');
        }
        deviceName = await require('./printer.paper.cjs').resolvePaper(options);
      }
      let destination;
      if (action === 'pdf') {
        const number = String(label ? (job.sample ? 'تجربة' : job.item.name) : job.options.visible.invoice_number && job.invoice.invoice_number || 'بيع').replace(/[^\p{L}\p{N}_-]/gu,'_').slice(0,80);
        const result = await dialog.showSaveDialog(parent, {defaultPath:path.join(paths.getPaths().exports,'pdf',(label ? 'ليبل-' : 'قائمة-')+number+'.pdf'),filters:[{name:'PDF',extensions:['pdf']}]});
        if (result.canceled) return false;
        destination = result.filePath;
        require('../core/paths.cjs').normalizeRoot(destination);
        if (path.extname(destination).toLowerCase() !== '.pdf') throw new Error('اختر ملف PDF.');
        const existing = await fs.lstat(destination).catch(err => {
          if (err.code !== 'ENOENT') throw err;
        });
        if (existing && (!existing.isFile() || existing.nlink !== 1)) throw new Error('وجهة غير صالحة.');
      }
      win = new BrowserWindow({parent,show:false,focusable:false,skipTaskbar:true,webPreferences:{webSecurity:true,devTools:false,sandbox:true,contextIsolation:true,nodeIntegration:false}});
      win.webContents.on('will-navigate', event => event.preventDefault());
      win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
      await win.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent(html));
      if (label && action === 'pdf' && options.copies > 1) {
        await win.webContents.executeJavaScript('for(let i=1;i<'+options.copies+';i++) document.body.append(document.querySelector("section").cloneNode(true));true');
      }
      await win.webContents.executeJavaScript('Promise.all([document.fonts.ready,...Array.from(document.images,i=>i.decode())]).then(()=>true)');
      if (label && await win.webContents.executeJavaScript(labels.overflowScript)) throw new Error('المحتوى يتجاوز مساحة الليبل. قلّل الأحجام أو الهوامش.');
      if (action === 'print') {
        let timeout;
        try {
          await new Promise((resolve, reject) => {
            const unknown = () => reject(new Error('تعذر تأكيد إرسال المهمة. راجع قائمة انتظار الطابعة قبل إعادة الطباعة.'));
            timeout = setTimeout(unknown, 60000);
            win.once('closed', unknown);
            win.webContents.print({
              silent: true,
              deviceName,
              copies: options.copies,
              ...(label ? { dpi: { horizontal:options.dpi, vertical:options.dpi } } : {}),
              color: options.color,
              pageSize: options.paper === 'Custom'
                ? { width: Math.round(options.width * 1000), height: Math.round(options.height * 1000) }
                : options.paper,
              landscape: options.orientation === 'landscape',
              printBackground: true,
              margins: { marginType: 'none' },
              scaleFactor: 100,
            }, (ok, reason) => {
              win.removeListener('closed', unknown);
              if (ok) resolve();
              else reject(new Error(reason || 'رفضت الطابعة المهمة. تحقق من دعم قياس الورق.'));
            });
          });
        } finally {
          clearTimeout(timeout);
        }
        return true;
      }
      const bytes=await win.webContents.printToPDF({preferCSSPageSize:true,printBackground:true, margins:{top:0,right:0,bottom:0,left:0}});
      if (action==='preview') return bytes;
      authorize(event, getMainWindow, trustedURL);
      const temp = destination + '.' + require('node:crypto').randomUUID() + '.tmp';
      await fs.writeFile(temp, bytes, { flag: 'wx', mode: 0o600, flush: true }).catch(async err => {
        if (err.code !== 'EEXIST') await fs.unlink(temp).catch(() => {});
        throw err;
      });
      try { await fs.rename(temp, destination); }
      finally { await fs.unlink(temp).catch(() => {}); }
      return true;
    } finally {
      if (win && !win.isDestroyed()) win.destroy();
      if (action==='print') {
        printing=false;
        if (!parent.isDestroyed()) {if(parent.isMinimized()) parent.restore();parent.show();parent.focus();parent.webContents.focus();}
      }
    }
  }
  handle(CHANNELS.list, async (event) => {
    authorize(event, getMainWindow, trustedURL);
    return listPrinters(event.sender);
  });
  handle(CHANNELS.previewA4, (event, input) => {
    authorize(event, getMainWindow, trustedURL);
    if (!input || !['portrait', 'landscape'].includes(input.orientation) || typeof input.color !== 'boolean') {
      throw new Error('Invalid A4 preview settings');
    }
    return testDocument(input.orientation, input.color);
  });
  handle(CHANNELS.testA4, async (event, input) => {
    const parent = authorize(event, getMainWindow, trustedURL);
    const settings = validateOptions(input);
    if (printing) throw new Error('A print job is already in progress');
    printing = true;
    let win;
    try {
      const printers = await listPrinters(event.sender);
      if (!printers.some(p => p.name === settings.deviceName)) {
        throw new Error('Selected printer is no longer installed. Refresh the list.');
      }
      win = new BrowserWindow({
        parent, show: false, skipTaskbar: true, focusable: false, width: 1200, height: 1150,
        webPreferences: { webSecurity: true, devTools: false, nodeIntegration: false, contextIsolation: true, sandbox: true },
      });
      win.webContents.on('will-navigate', event => event.preventDefault());
      win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      win.webContents.on('will-navigate', e => e.preventDefault());
      await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(testDocument(settings.orientation, settings.color)));
      await win.webContents.executeJavaScript('document.fonts.ready.then(() => true)');
      return await new Promise((resolve, reject) => {
        const onClosed = () => reject(new Error('Print window closed'));
        win.once('closed', onClosed);
        try {
          win.webContents.print({
            deviceName: settings.deviceName,
            silent: true,
            pageSize: 'A4', landscape: settings.orientation === 'landscape',
            color: settings.color, copies: settings.copies, scaleFactor: 100,
            printBackground: true, margins: { marginType: 'none' },
          }, (success, failureReason) => {
            win.removeListener('closed', onClosed);
            resolve({ success, failureReason: failureReason || '' });
          });
        } catch (err) { win.removeListener('closed', onClosed); reject(err); }
      });
    } finally {
      try {
        if (win && !win.isDestroyed()) win.destroy();
      } finally {
        printing = false;
        if (win && !parent.isDestroyed()) {
          if (parent.isMinimized()) parent.restore();
          if (!parent.isVisible()) parent.show();
          parent.focus();
          if (!parent.webContents.isDestroyed()) parent.webContents.focus();
        }
      }
    }
  });
}

module.exports = { registerPrinterIpc };
