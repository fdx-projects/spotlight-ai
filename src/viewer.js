'use strict';
/*
 * The picture viewer: pictures a web search found, one at a time at full size, over a dimmed screen.
 * Left and Right step through them, Esc or a click beside the picture closes. The page never loads anything from the
 * web itself: main.js fetches each picture, checks that it is one, and hands it over as a data address.
 */
const path = require('path');
const { BrowserWindow, ipcMain, screen } = require('electron');

/**
 * @param {object} o
 * @param {(item: object) => Promise<string>} o.load   the picture at full size as a data address ('' when it cannot be had)
 * @param {(item: object) => void} o.openPage          open the page the picture is from in the browser
 * @param {(open: boolean) => void} [o.onToggle]       the viewer opened or closed
 */
function createViewer({ load, openPage, onToggle = () => {}, log = () => {} }) {
  let win = null;
  let items = [];
  let ready = false;
  let first = 0;

  const send = (channel, data) => { if (win && !win.isDestroyed() && ready) win.webContents.send(channel, data); };
  const start = () => send('viewer-show', { index: first, items: items.map((p) => ({ thumb: p.thumb, title: p.title, host: p.host })) });

  function close() {
    if (!win || win.isDestroyed()) return;
    const w = win;
    win = null;
    ready = false;
    w.destroy();
    onToggle(false);
  }

  function open(list, index, near) {
    items = list;
    first = Math.max(0, Math.min(index, list.length - 1));
    if (win && !win.isDestroyed()) { start(); win.focus(); return; }
    const area = screen.getDisplayNearestPoint(near || screen.getCursorScreenPoint()).workArea;
    win = new BrowserWindow({
      ...area,
      show: false,
      frame: false,
      transparent: true,
      resizable: false,
      movable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      hasShadow: false,
      backgroundColor: '#00000000',
      webPreferences: { preload: path.join(__dirname, 'viewer-preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false },
    });
    win.setAlwaysOnTop(true, 'screen-saver'); // above the bar, which is always on top too
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (e) => e.preventDefault());
    win.on('blur', () => { if (!process.env.SPOTLIGHT_AI_KEEP_OPEN) close(); });
    win.on('closed', () => { if (win) { win = null; ready = false; onToggle(false); } });
    win.loadFile(path.join(__dirname, '..', 'renderer', 'viewer.html'));
    onToggle(true);
  }

  ipcMain.on('viewer-ready', (e) => {
    if (!win || e.sender !== win.webContents) return;
    ready = true;
    start();
    win.show();
    win.focus();
  });
  ipcMain.handle('viewer-load', async (e, index) => {
    if (!win || e.sender !== win.webContents || !items[index]) return '';
    try { return await load(items[index]); } catch (err) { log(`picture: ${err.message}`); return ''; }
  });
  ipcMain.on('viewer-page', (e, index) => { if (win && e.sender === win.webContents && items[index]) { openPage(items[index]); close(); } });
  ipcMain.on('viewer-close', (e) => { if (win && e.sender === win.webContents) close(); });

  return { open, close, isOpen: () => !!win };
}

module.exports = { createViewer };
