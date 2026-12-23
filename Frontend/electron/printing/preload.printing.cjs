const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('axonPrinting', {
  labelSettings: () => ipcRenderer.invoke('axon:printing:label-settings'),
  saveLabel: options => ipcRenderer.invoke('axon:printing:save-label', options),
  label: (action,job) => ipcRenderer.invoke('axon:printing:label', action,job),
  documentSettings: () => ipcRenderer.invoke('axon:printing:document-settings'),
  saveDocument: options => ipcRenderer.invoke('axon:printing:save-document', options),
  document: (action,job) => ipcRenderer.invoke('axon:printing:document', action,job),
  getSettings: () => ipcRenderer.invoke('axon:printing:get-settings'),
  saveA4Settings: (options) => ipcRenderer.invoke('axon:printing:save-a4', options),
  listPrinters: () => ipcRenderer.invoke('axon:printing:list'),
  previewA4: (options) => ipcRenderer.invoke('axon:printing:preview-a4', options),
  testA4: (options) => ipcRenderer.invoke('axon:printing:test-a4', options),
});

contextBridge.exposeInMainWorld('axonWindow', {
  minimize: () => ipcRenderer.send('window-min'),
  toggleMaximize: () => ipcRenderer.send('window-max'),
  close: () => ipcRenderer.send('window-close'),
  getBackendUrl: () => ipcRenderer.invoke('backend-url'),
});

contextBridge.exposeInMainWorld('axonLicense', {
  status: () => ipcRenderer.invoke('axon:license:status'),
  recheck: () => ipcRenderer.invoke('axon:license:recheck'),
  subscribe: callback => {
    const listener = (_, state) => callback(state);
    ipcRenderer.on('axon:license:state', listener);
    return () => ipcRenderer.removeListener('axon:license:state', listener);
  },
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
  install: () => ipcRenderer.invoke('updates:install'),
  log: () => ipcRenderer.invoke('updates:log'),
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
  initialize: (path) => ipcRenderer.invoke('axon:setup:initialize', path),
  recoverPath: (path) => ipcRenderer.invoke('axon:setup:recover-path', path),
});
