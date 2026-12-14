'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('viewer', {
  onShow: (handler) => ipcRenderer.on('viewer-show', (_e, data) => handler(data)),
  ready: () => ipcRenderer.send('viewer-ready'),
  load: (index) => ipcRenderer.invoke('viewer-load', index),
  openPage: (index) => ipcRenderer.send('viewer-page', index),
  close: () => ipcRenderer.send('viewer-close'),
});
