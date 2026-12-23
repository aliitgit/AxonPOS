function bridge() {
  const api = window.axonPrinting;
  if (!api || typeof api.listPrinters !== 'function' || typeof api.testA4 !== 'function' || typeof api.previewA4 !== 'function') {
    throw new Error('واجهة الطباعة غير متاحة. افتح تطبيق Electron وتأكد من إعداد preload و IPC.');
  }
  return api;
}

export const printingService = {
  available: () => typeof window !== 'undefined' &&
    typeof window.axonPrinting?.listPrinters === 'function' &&
    typeof window.axonPrinting?.testA4 === 'function' &&
    typeof window.axonPrinting?.previewA4 === 'function',
  settingsAvailable: () => typeof window !== 'undefined' &&
    typeof window.axonPrinting?.getSettings === 'function' &&
    typeof window.axonPrinting?.saveA4Settings === 'function',
  labelSettings: () => bridge().labelSettings(),
  saveLabel: options => bridge().saveLabel(options),
  label: (action,job) => bridge().label(action,job),
  documentSettings: () => bridge().documentSettings(),
  saveDocument: options => bridge().saveDocument(options),
  document: (action,job) => bridge().document(action,job),
  getSettings: () => bridge().getSettings(),
  saveA4Settings: (settings) => bridge().saveA4Settings(settings),
  listPrinters: () => bridge().listPrinters(),
  previewA4: (settings) => bridge().previewA4(settings),
  testA4: (settings) => bridge().testA4(settings),
};
