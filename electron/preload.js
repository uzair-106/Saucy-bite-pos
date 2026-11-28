const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  isElectron: true,
  backendUrl: 'http://127.0.0.1:5000',
  getAppVersion: () => ipcRenderer.invoke('app:get-version'),
  // Silent thermal receipt printing (80mm POS-80)
  printSilent: (options) => ipcRenderer.invoke('printer:print-silent', options),
  getPrinters: () => ipcRenderer.invoke('printer:list'),
  // License management
  getLicenseStatus: () => ipcRenderer.invoke('license:get-status'),
  activateLicense: (payload) => ipcRenderer.invoke('license:activate', payload),
  verifyLicense: () => ipcRenderer.invoke('license:verify'),
  // GitHub Auto-Updater
  checkForUpdates: () => ipcRenderer.invoke('updater:check'),
  downloadUpdate: () => ipcRenderer.invoke('updater:download'),
  installUpdate: () => ipcRenderer.invoke('updater:install'),
  getUpdateStatus: () => ipcRenderer.invoke('updater:get-status'),
  onUpdateStatus: (callback) => {
    const listener = (_event, data) => callback(data);
    ipcRenderer.on('updater:status', listener);
    return () => ipcRenderer.removeListener('updater:status', listener);
  }
});
