'use strict'

const { contextBridge, ipcRenderer } = require('electron')

// Expose specific operations, never ipcRenderer, filesystem paths, or Node access.
contextBridge.exposeInMainWorld('easyaiDesktop', {
  initialSettings: ipcRenderer.sendSync('easyai:storage-settings'),
  getSettings: () => ipcRenderer.invoke('easyai:storage', 'getSettings'),
  migrateFolder: () => ipcRenderer.invoke('easyai:storage', 'migrateFolder'),
  restartMigration: () => ipcRenderer.invoke('easyai:storage', 'restartMigration'),
  startCloudMigration: input => ipcRenderer.invoke('easyai:storage', 'startCloudMigration', input),
  cloudMigrationStatus: owner => ipcRenderer.invoke('easyai:storage', 'cloudMigrationStatus', { owner }),
  cancelCloudMigration: owner => ipcRenderer.invoke('easyai:storage', 'cancelCloudMigration', { owner }),
  saveImage: input => ipcRenderer.invoke('easyai:storage', 'saveImage', input),
  api: input => ipcRenderer.invoke('easyai:storage', 'api', input),
  request: input => ipcRenderer.invoke('easyai:storage', 'request', input),
  openFolder: () => ipcRenderer.invoke('easyai:storage', 'openFolder'),
})
