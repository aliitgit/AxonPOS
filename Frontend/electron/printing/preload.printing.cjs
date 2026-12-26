const { contextBridge, ipcRenderer } = require('electron');
function authenticated(channel, ...args) {
  return ipcRenderer.invoke(channel, sessionStorage.getItem('casher-token'), ...args);
}
contextBridge.exposeInMainWorld('axonPrinting', {
  labelSettings: () => authenticated('axon:printing:label-settings'),
  saveLabel: options => authenticated('axon:printing:save-label', options),
  label: (action,job) => authenticated('axon:printing:label', action,job),
  documentSettings: () => authenticated('axon:printing:document-settings'),
  saveDocument: options => authenticated('axon:printing:save-document', options),
  document: (action,job) => authenticated('axon:printing:document', action,job),
  getSettings: () => authenticated('axon:printing:get-settings'),
  saveA4Settings: (options) => authenticated('axon:printing:save-a4', options),
  listPrinters: () => authenticated('axon:printing:list'),
  previewA4: (options) => authenticated('axon:printing:preview-a4', options),
  testA4: (options) => authenticated('axon:printing:test-a4', options),
});

contextBridge.exposeInMainWorld('axonWindow', {
  minimize: () => ipcRenderer.send('window-min'),
  toggleMaximize: () => ipcRenderer.send('window-max'),
  close: () => ipcRenderer.send('window-close'),
  getBackendUrl: () => ipcRenderer.invoke('backend-url'),
});

contextBridge.exposeInMainWorld('axonSchema', {
  snapshot: () => ipcRenderer.invoke('axon:schema:snapshot'),
  retry: () => ipcRenderer.invoke('axon:schema:retry'),
  subscribe: callback => {
    const listener = (_, state) => callback(state);
    ipcRenderer.on('axon:schema:state', listener);
    return () => ipcRenderer.removeListener('axon:schema:state', listener);
  },
});

contextBridge.exposeInMainWorld('axonUpdates', {
  snapshot: () => ipcRenderer.invoke('updates:snapshot'),
  check: () => ipcRenderer.invoke('updates:check'),
  install: () => authenticated('updates:install'),
  log: () => authenticated('updates:log'),
  subscribe: (callback) => {
    const listener = (_, state) => callback(state);
    ipcRenderer.on('updates:state', listener);
    return () => ipcRenderer.removeListener('updates:state', listener);
  },
});

contextBridge.exposeInMainWorld('axonSetup', {
  getStatus: () => ipcRenderer.invoke('axon:setup:get-status'),
  selectFolder: () => ipcRenderer.invoke('axon:setup:select-folder'),
  validatePath: (path) => ipcRenderer.invoke('axon:setup:validate-path', path),
  checkDatabase: retry => ipcRenderer.invoke('axon:setup:check-database', retry === true),
  createShortcut: () => ipcRenderer.invoke('axon:setup:create-shortcut'),
  initialize: (path, cleanup) => ipcRenderer.invoke('axon:setup:initialize', { path, cleanup: cleanup === true }),
  verifyStation: () => ipcRenderer.invoke('axon:setup:verify-station'),
  provision: data => ipcRenderer.invoke('axon:setup:provision',data),
  backupFolder: () => ipcRenderer.invoke('axon:setup:backup-folder'),
});
