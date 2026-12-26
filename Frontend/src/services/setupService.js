async function call(method, ...args) {
  const api = window.axonSetup;
  if (!api?.[method])
    throw new Error('افتح تطبيق Axon POS لتهيئة التخزين المحلي. اختيار المجلد غير متاح من المتصفح.');
  let result;
  try {
    result = await api[method](...args);
  } catch {
    throw new Error('تعذّر الاتصال بخدمة التهيئة. أعد تشغيل التطبيق.');
  }
  if (result.error) throw new Error(result.error);
  return result.data;
}

export const setupService = {
  getStatus: () => call('getStatus'),
  selectFolder: () => call('selectFolder'),
  validatePath: (path) => call('validatePath', path),
  checkDatabase: (retry) => call('checkDatabase', retry),
  createShortcut: () => call('createShortcut'),
  initialize: (path, cleanup) => call('initialize', path, cleanup),
  verifyStation: () => call('verifyStation'),
  provision: (data) => call('provision', data),
  backupFolder: () => call('backupFolder'),
};
