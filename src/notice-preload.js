'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const EVENTS = ['nt-cards', 'nt-text', 'nt-sized'];

contextBridge.exposeInMainWorld('nt', {
  dismiss: (id) => ipcRenderer.send('nt-dismiss', id),
  ask: (id, question) => ipcRenderer.send('nt-ask', id, question),
  hover: (on) => ipcRenderer.send('nt-hover', on),
  resize: (height) => ipcRenderer.send('nt-resize', height),
  on: (event, handler) => {
    if (EVENTS.includes(event)) ipcRenderer.on(event, (_e, data) => handler(data));
  },
});
