'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');

// Pasting files or a picture into the bar attaches them to the next request. It is handled here
// because only this side can ask where a pasted file lives on disk.
window.addEventListener('paste', (e) => {
  const files = [...((e.clipboardData && e.clipboardData.files) || [])];
  if (!files.length) return; // plain text: a normal paste
  e.preventDefault();
  const paths = [];
  for (const file of files) {
    let where = '';
    try { where = webUtils.getPathForFile(file); } catch { /* not a file on disk */ }
    if (where) paths.push(where);
    else if (/^image\/(png|jpeg)$/.test(file.type)) {
      const reader = new FileReader();
      reader.onload = () => ipcRenderer.invoke('attach-picture', reader.result);
      reader.readAsDataURL(file);
    }
  }
  if (paths.length) ipcRenderer.invoke('attach-files', paths);
}, true);

const EVENTS = ['shown', 'clear', 'attach', 'links', 'pictures', 'hiding', 'hidden', 'open-settings', 'state', 'engine-job', 'engine-done', 'busy', 'status', 'step', 'answer', 'tokens', 'error', 'confirm', 'confirm-closed', 'voice-start', 'voice-progress', 'text-index', 'chats-changed', 'moved', 'backdrop', 'glass'];

contextBridge.exposeInMainWorld('api', {
  getState: () => ipcRenderer.invoke('get-state'),
  restoredNote: () => ipcRenderer.invoke('restored-note'),
  saveSettings: (settings) => ipcRenderer.invoke('save-settings', settings),
  command: (name, arg) => ipcRenderer.invoke('command', name, arg),
  mail: (action, data) => ipcRenderer.invoke('mail', action, data),
  watchers: (action, data) => ipcRenderer.invoke('watchers', action, data),
  chats: (action, data) => ipcRenderer.invoke('chats', action, data),
  instant: (text, scope) => ipcRenderer.invoke('instant', text, scope),
  instantIcon: (id) => ipcRenderer.invoke('instant-icon', id),
  instantRun: (id) => ipcRenderer.invoke('instant-run', id),
  instantPreview: (id) => ipcRenderer.invoke('instant-preview', id),
  ask: (text, options) => ipcRenderer.send('ask', text, options),
  voiceStart: () => ipcRenderer.send('voice-start'),
  voiceTranscribe: (samples) => ipcRenderer.invoke('voice-transcribe', samples),
  attachFiles: (paths) => ipcRenderer.invoke('attach-files', paths),
  detach: (id) => ipcRenderer.send('detach', id),
  stop: () => ipcRenderer.send('stop'),
  newChat: () => ipcRenderer.send('new-chat'),
  openPicture: (id, index) => ipcRenderer.send('picture-open', { id, index }),
  hide: () => ipcRenderer.send('hide'),
  drag: (on) => ipcRenderer.send('drag', on === true),
  passThrough: (on) => ipcRenderer.send('pass-through', on === true),
  backdropFrozen: () => ipcRenderer.send('backdrop-frozen'),
  glassReady: (kept) => ipcRenderer.send('glass-ready', kept === true),
  resize: (height) => ipcRenderer.send('resize', height),
  setModel: (model) => ipcRenderer.send('set-model', model),
  confirmReply: (id, ok) => ipcRenderer.send('confirm-reply', { id, ok }),
  on: (event, handler) => {
    if (EVENTS.includes(event)) ipcRenderer.on(event, (_e, data) => handler(data));
  },
});
