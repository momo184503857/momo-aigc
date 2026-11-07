'use strict'

const { contextBridge, ipcRenderer } = require('electron')

// Expose specific operations, never ipcRenderer, filesystem paths, or Node access.
contextBridge.exposeInMainWorld('easyaiDesktop', {
  initialSettings: ipcRenderer.sendSync('easyai:storage-settings'),
  getSettings: () => ipcRenderer.invoke('easyai:storage', 'getSettings'),
  getDownloadSettings: () => ipcRenderer.invoke('easyai:storage', 'getDownloadSettings'),
  selectDownloadFolder: () => ipcRenderer.invoke('easyai:storage', 'selectDownloadFolder'),
  openDownloadFolder: () => ipcRenderer.invoke('easyai:storage', 'openDownloadFolder'),
  retryDownloadCopies: () => ipcRenderer.invoke('easyai:storage', 'retryDownloadCopies'),
  saveDownloads: files => ipcRenderer.invoke('easyai:storage', 'saveDownloads', files),
  migrateFolder: () => ipcRenderer.invoke('easyai:storage', 'migrateFolder'),
  restartMigration: () => ipcRenderer.invoke('easyai:storage', 'restartMigration'),
  startCloudMigration: input => ipcRenderer.invoke('easyai:storage', 'startCloudMigration', input),
  cloudMigrationStatus: owner => ipcRenderer.invoke('easyai:storage', 'cloudMigrationStatus', { owner }),
  cancelCloudMigration: owner => ipcRenderer.invoke('easyai:storage', 'cancelCloudMigration', { owner }),
  onCloudMigrationFinished: callback => {
    const listener = (_event, result) => callback(result)
    ipcRenderer.on('easyai:cloud-migration-finished', listener)
    return () => ipcRenderer.removeListener('easyai:cloud-migration-finished', listener)
  },
  saveImage: input => ipcRenderer.invoke('easyai:storage', 'saveImage', input),
  api: input => ipcRenderer.invoke('easyai:storage', 'api', input),
  request: input => ipcRenderer.invoke('easyai:storage', 'request', input),
  openFolder: () => ipcRenderer.invoke('easyai:storage', 'openFolder'),
})
