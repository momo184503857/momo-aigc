'use strict'

const { contextBridge, ipcRenderer } = require('electron')

// Expose specific operations, never ipcRenderer, filesystem paths, or Node access.
contextBridge.exposeInMainWorld('easyaiDesktop', {
  initialSettings: ipcRenderer.sendSync('easyai:storage-settings'),
  getSettings: () => ipcRenderer.invoke('easyai:storage', 'getSettings'),
  setMode: mode => ipcRenderer.invoke('easyai:storage', 'setMode', mode),
  saveImage: input => ipcRenderer.invoke('easyai:storage', 'saveImage', input),
  api: input => ipcRenderer.invoke('easyai:storage', 'api', input),
  request: input => ipcRenderer.invoke('easyai:storage', 'request', input),
  openFolder: () => ipcRenderer.invoke('easyai:storage', 'openFolder'),
})
