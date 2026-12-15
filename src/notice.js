'use strict';
/*
 * The corner cards: a small window at the top right of the screen that shows what arrived in the background
 * (see background.js) with its summary, and takes follow-up questions about it. It appears without taking the
 * keyboard, and a card leaves by itself unless the mouse is on it or a question was asked.
 */
const { BrowserWindow, ipcMain, screen } = require('electron');
const path = require('path');

const WIDTH = 420; // the page's own margin for the shadow included
const STAY_MS = 25000;
const MAX_CARDS = 12;

/**
 * @param {object} o
 * @param {(item: object, thread: object[], question: string, onText: (t: string) => void, signal: AbortSignal) => Promise<string>} o.answer
 * @param {(display: object) => object|null} o.backdrop  what the page watches for its blur (backdropInfo in main.js)
 */
function createNotices({ answer, copy = async () => {}, open = async () => {}, learn = async () => ({ text: '' }), skipTerm = () => {}, log = () => {}, backdrop = () => null, stayMs = STAY_MS }) {
  let win = null;
  let ready = false;
  let cards = []; // newest first: { id, item, summary, thread: [{q, a}], busy, until }
  let hovered = false;
  let height = 0;
  let ticker = null;
  let hiding = null; // the last card is shrinking away: the window hides when it is done
  const LEAVE_MS = 240; // the page's card-out animation (0.18 s) and a little more
  const aborts = new Map();

  const publicCards = () => cards.map((c) => ({ id: c.id, source: c.item.account || c.item.source || '', from: c.item.from || '', title: c.item.title || '', summary: c.summary, note: c.note || '', extra: c.item.extra || '', placeholder: c.item.placeholder || '', copy: c.item.copy || '', openLabel: c.item.open ? c.item.openLabel || 'Open' : '', noAsk: !!c.item.noAsk, warn: !!c.item.phishing, question: c.item.question || '', learned: c.learned || '', terms: (c.item.terms || []).map((t) => ({ word: t.as || t.term, meaning: t.as ? `like ${t.term}: ${t.meaning}` : t.meaning })), thread: c.thread, busy: c.busy }));
  const send = (channel, data) => { if (win && !win.isDestroyed() && ready) win.webContents.send(channel, data); };

  function place() {
    if (!win || win.isDestroyed() || !height) return;
    const area = screen.getPrimaryDisplay().workArea;
    win.setBounds({ x: area.x + area.width - WIDTH, y: area.y, width: WIDTH, height: Math.min(height, area.height) });
  }

  function ensureWindow() {
    if (win && !win.isDestroyed()) return win;
    ready = false;
    win = new BrowserWindow({
      width: WIDTH,
      height: 10,
      show: false,
      frame: false,
      transparent: true,
      resizable: false,
      movable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      hasShadow: false,
      focusable: true,
      backgroundColor: '#00000000',
      webPreferences: { preload: path.join(__dirname, 'notice-preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false },
    });
    // Left out of screen shares and recordings: what a mail says stays private, and the blur never photographs the cards
    // themselves. In screenshot mode main.js lets the window in once the page's blur has frozen ('backdrop-frozen').
    win.setContentProtection(true);
    win.setAlwaysOnTop(true, 'pop-up-menu');
    win.setMenu(null);
    win.loadFile(path.join(__dirname, '..', 'renderer', 'notice.html'));
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (e) => e.preventDefault());
    win.webContents.once('did-finish-load', () => { ready = true; send('nt-cards', publicCards()); });
    win.on('closed', () => { win = null; ready = false; });
    return win;
  }

  function update() {
    if (!cards.length) {
      height = 0;
      send('nt-cards', []);
      clearTimeout(hiding);
      hiding = setTimeout(() => {
        hiding = null;
        if (!cards.length && win && !win.isDestroyed() && win.isVisible()) { send('nt-backdrop', null); win.blur(); win.hide(); } // blur first: a hidden focused window stays Windows' active window
      }, LEAVE_MS);
      clearInterval(ticker);
      ticker = null;
      return;
    }
    clearTimeout(hiding);
    hiding = null;
    ensureWindow();
    send('nt-cards', publicCards());
    if (!ticker) { ticker = setInterval(expire, 1000); if (ticker.unref) ticker.unref(); }
  }

  function expire() {
    const now = Date.now();
    const focused = !!(win && !win.isDestroyed() && win.isFocused());
    if (hovered || focused) { for (const c of cards) c.until = Math.max(c.until, now + 8000); return; } // being read: nothing leaves
    const before = cards.length;
    cards = cards.filter((c) => c.busy || c.thread.length || c.until > now); // one that was asked about stays until it is closed
    if (cards.length !== before) update();
  }

  /** Show something that arrived. */
  function push(item) {
    cards = [{ id: String(item.id), item, summary: item.summary || '', note: item.summary ? '' : 'The model could not be asked for a summary.', thread: [], busy: false, until: Date.now() + (Number(item.stayMs) || stayMs) }, ...cards.filter((c) => c.id !== String(item.id))];
    for (const gone of cards.slice(MAX_CARDS)) { const a = aborts.get(gone.id); if (a) a.abort(); }
    cards = cards.slice(0, MAX_CARDS);
    update();
  }

  function dismiss(id) {
    const a = aborts.get(id);
    if (a) a.abort();
    cards = id === '*' ? [] : cards.filter((c) => c.id !== id);
    if (id === '*') for (const each of aborts.values()) each.abort();
    update();
  }

  async function ask(id, question) {
    const card = cards.find((c) => c.id === id);
    const text = String(question || '').trim().slice(0, 2000);
    if (!card || card.busy || !text) return;
    const turn = { q: text, a: '' };
    card.thread.push(turn);
    card.busy = true;
    const abort = new AbortController();
    aborts.set(id, abort);
    update();
    try {
      turn.a = await answer({ ...card.item, summary: card.summary }, card.thread.slice(0, -1), text, (partial) => send('nt-text', { id, text: partial }), abort.signal);
      if (!turn.a) turn.a = 'The model gave no answer.';
    } catch (err) {
      turn.a = abort.signal.aborted ? '' : (err && err.message) || 'That did not work.';
      turn.error = true;
      log(`card: follow-up failed: ${turn.a}`);
    } finally {
      aborts.delete(id);
      card.busy = false;
      if (cards.includes(card)) update();
    }
  }

  /** The user explained the word the card asked about: saved, and the summary written again with it. */
  async function teach(id, meaning) {
    const card = cards.find((c) => c.id === id);
    const text = String(meaning || '').replace(/\s+/g, ' ').trim().slice(0, 200);
    const term = card && card.item.question;
    if (!term || !text || card.busy) return;
    card.item.question = '';
    card.learned = 'Saved. Writing the summary again…';
    card.busy = true;
    card.until = Math.max(card.until, Date.now() + 15000);
    update();
    try {
      const res = await learn(card.item, term, text);
      card.learned = res.text || '';
      if (res.summary) { card.summary = res.summary; card.note = ''; }
    } catch (err) {
      card.learned = (err && err.message) || 'That did not work.';
      log(`card: could not learn "${term}": ${card.learned}`);
    } finally {
      card.busy = false;
      if (cards.includes(card)) update();
    }
  }

  ipcMain.on('nt-term', (_e, id, meaning) => { teach(String(id), meaning); });
  ipcMain.on('nt-term-skip', (_e, id) => {
    const card = cards.find((c) => c.id === String(id));
    if (!card || !card.item.question) return;
    skipTerm(card.item.question);
    card.item.question = '';
    update();
  });
  ipcMain.on('nt-dismiss', (_e, id) => dismiss(String(id)));
  ipcMain.on('nt-ask', (_e, id, question) => { ask(String(id), question); });
  // the page names the card; the text comes from main's own copy of it, never from the page
  ipcMain.on('nt-copy', (_e, id) => {
    const card = cards.find((c) => c.id === String(id));
    if (!card || !card.item.copy) return;
    card.until = Math.max(card.until, Date.now() + 8000);
    Promise.resolve(copy(String(card.item.copy))).catch((err) => log(`card: copy failed: ${err.message}`));
  });
  // the card's button (Join on an online meeting): the address is main's, the page never sees or sends it
  ipcMain.on('nt-open', (_e, id) => {
    const card = cards.find((c) => c.id === String(id));
    if (!card || !card.item.open) return;
    Promise.resolve(open(String(card.item.open))).catch((err) => log(`card: could not open: ${err.message}`));
  });
  ipcMain.on('nt-hover', (_e, on) => { hovered = !!on; });
  ipcMain.on('nt-resize', (_e, h) => {
    const next = Math.max(0, Math.round(Number(h) || 0));
    if (!win || win.isDestroyed() || !cards.length || !next) return;
    height = next;
    place();
    if (!win.isVisible()) {
      win.showInactive(); // never takes the keyboard from what the user is doing
      send('nt-backdrop', backdrop(screen.getPrimaryDisplay()));
    }
    send('nt-sized'); // the cards that waited for room may appear now
  });

  return {
    push,
    dismiss,
    count: () => cards.length,
    dispose: () => { clearInterval(ticker); clearTimeout(hiding); for (const a of aborts.values()) a.abort(); if (win && !win.isDestroyed()) win.destroy(); },
  };
}

module.exports = { createNotices };
