'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const EVENTS = ['nt-cards', 'nt-text', 'nt-sized', 'nt-backdrop'];

contextBridge.exposeInMainWorld('nt', {
  dismiss: (id) => ipcRenderer.send('nt-dismiss', id),
  ask: (id, question) => ipcRenderer.send('nt-ask', id, question),
  copy: (id) => ipcRenderer.send('nt-copy', id),
  open: (id) => ipcRenderer.send('nt-open', id),
  term: (id, meaning) => ipcRenderer.send('nt-term', id, meaning),
  skipTerm: (id) => ipcRenderer.send('nt-term-skip', id),
  hover: (on) => ipcRenderer.send('nt-hover', on),
  resize: (height) => ipcRenderer.send('nt-resize', height),
  backdropFrozen: () => ipcRenderer.send('backdrop-frozen'),
  on: (event, handler) => {
    if (EVENTS.includes(event)) ipcRenderer.on(event, (_e, data) => handler(data));
  },
});
