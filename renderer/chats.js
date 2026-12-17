'use strict';
/* global settleHome, away:writable, api, el, $, prompt, feed, busy, confirmReq, clearFeed, startTurn, renderAnswer, syncBar, scrollDown, note, setMode */
/* exported setHistory, historyOpen, chatsCleared, setChatMode */
// Past chats: the button left of the text field widens the bar and lists the kept chats beside it. A click takes one up
// again (main.js puts its requests and answers back into the conversation), and what is typed next continues it.

let historyOpen = false;
let chatMode = false; // after the first request the bar turns into a chat window: messages right, answers left, the field at the bottom
let chatList = { items: [], current: null };
let searchTimer = null;

/** The time beside a chat: the clock today, the weekday this week, else the date. */
function chatWhen(at) {
  const d = new Date(at);
  const today = new Date();
  if (d.toDateString() === today.toDateString()) return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  if (today - d < 6 * 86400000) return d.toLocaleDateString([], { weekday: 'long' });
  return d.toLocaleDateString([], { day: 'numeric', month: 'short', ...(d.getFullYear() !== today.getFullYear() ? { year: 'numeric' } : {}) });
}

function drawChats() {
  const list = $('side-list');
  list.replaceChildren();
  if (chatList.off) {
    const off = el('div', 'side-note', 'Past chats are turned off.');
    const on = el('button', 'link', 'Turn them on in /settings');
    on.addEventListener('click', () => toggleSettings(true));
    off.append(on);
    list.append(off);
    return;
  }
  if (!chatList.items.length) {
    list.append(el('div', 'side-note', $('side-search').value.trim() ? 'No chat has these words.' : 'Your chats will be listed here. Only your requests and the answers are kept, encrypted on this PC.'));
    return;
  }
  let group = '';
  for (const chat of chatList.items) {
    if (chat.group !== group) {
      group = chat.group;
      list.append(el('div', 'chat-group', group));
    }
    const row = el('div', `chat-row${chat.id === chatList.current ? ' current' : ''}`);
    row.setAttribute('role', 'listitem');
    const open = el('button', 'chat-open');
    open.title = chat.title;
    open.append(el('span', 'chat-title', chat.title), el('span', 'chat-when', chatWhen(chat.updated)));
    open.addEventListener('click', () => openChat(chat.id));
    const del = el('button', 'chat-del');
    del.innerHTML = ICONS.error; // a drawn ×: the letter sat low in its circle
    del.title = 'Remove this chat';
    del.setAttribute('aria-label', `Remove ${chat.title}`);
    del.addEventListener('click', () => removeChat(chat.id));
    row.append(open, del);
    list.append(row);
  }
}

async function loadChats() {
  if (!historyOpen) return;
  chatList = await api.chats('list', { query: $('side-search').value });
  drawChats();
}

/** Show a past chat in the bar and make it the conversation the next request continues. */
async function openChat(id) {
  if (busy || confirmReq) return;
  if (id === chatList.current && feed.children.length) return prompt.focus();
  const chat = await api.chats('open', { id });
  if (chat.error) { note('Chats', chat.error); return; }
  clearFeed();
  for (const t of chat.turns) {
    const items = [...(t.picture ? [{ kind: 'document', name: 'Picture' }] : []), ...(t.files || []).map((name) => ({ kind: 'document', name }))];
    startTurn(t.q, items);
    renderAnswer({ text: t.a || 'No answer was kept.', done: true, muted: !t.a, still: true }, false); // a chat taken up again is simply there
  }
  syncBar();
  for (const node of feed.children) node.style.minHeight = ''; // no room kept under the last answer of a chat that is simply shown
  scrollDown();
  chatList.current = chat.id;
  drawChats();
  prompt.focus();
}

async function removeChat(id) {
  if (busy) return;
  const result = await api.chats('remove', { id });
  if (result && result.wasOpen) { clearFeed(); if (!historyOpen) setChatMode(false); }
  await loadChats();
  prompt.focus();
}

/**
 * Before the page turns into something taller (the chat window, the settings window): ask for the window's height
 * and wait until it is there. The window otherwise grows a frame or two after the page, and the new thing shows cut
 * off at the bottom first.
 */
async function makeRoom() {
  const room = Math.round(window.screen.availHeight * 0.72) - 152; // the window's own margins (style.css --pad, twice)
  const height = Math.max(300, Math.min(620, room));
  document.documentElement.style.setProperty('--hist-h', `${height}px`);
  const need = height + 152;
  if (window.innerHeight >= need - 2) return;
  api.resize(need);
  for (let i = 0; i < 30 && window.innerHeight < need - 2; i++) await new Promise((r) => requestAnimationFrame(r));
}

/** The bar becomes a window in one step: no sliding of widths that were the bar's (style.css body.snap). */
function toBar() {
  snapOnce();
  document.body.classList.add('back'); // style.css: the bar settles instead of popping
}

function snapOnce() {
  document.body.classList.add('snap');
  requestAnimationFrame(() => requestAnimationFrame(() => document.body.classList.remove('snap')));
}

/** Tell main.js what is shown (bar or chat window, with or without the list), and have the room for it. */
async function applyLayout() {
  if (chatMode || historyOpen) await makeRoom();
  const at = await api.chats('layout', { history: historyOpen, chat: chatMode });
  movedTo(at);
  if (!chatMode && !historyOpen) away = false; // main.js put the bar back in its usual place
  // The page must take the window's new width. If it did not within a few frames, main.js logs it and sets the size again.
  for (let frame = 0; at && frame < 6 && Math.abs(window.innerWidth - at.width) > 8; frame++) await new Promise((r) => requestAnimationFrame(r));
  if (at && Math.abs(window.innerWidth - at.width) > 8) movedTo(await api.chats('layout-check', { seen: window.innerWidth }));
}

const LIST_MS = 300; // the list sliding open or shut (style.css: #stage and #side width transitions)
const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

/**
 * Open or close the list of past chats. It lives in the chat window: from the bar, the bar turns into the chat window with
 * the list, and closing the list with nothing asked goes back to the bar. The window takes its new width at once (the
 * chat column keeps its own width, centred, so nothing jumps); the list then slides open inside it, and on closing the
 * window narrows only after the list has slid shut.
 */
async function setHistory(open) {
  if (open === historyOpen || document.body.classList.contains('prefs')) return;
  historyOpen = open;
  $('chats-btn').setAttribute('aria-pressed', String(open));
  $('card-more').setAttribute('aria-pressed', String(open));
  if (open) {
    $('side-search').value = '';
    loadChats();
    const fromBar = !chatMode;
    chatMode = true;
    await applyLayout();
    if (fromBar) {
      snapOnce();
      document.body.classList.add('chat', 'history'); // the chat window appears with the list already open
    } else {
      await frame(); // let the narrow list be drawn first, so its width has something to slide from
      document.body.classList.add('history');
    }
  } else {
    document.body.classList.remove('history');
    if (!feed.children.length) {
      chatMode = false; // nothing asked: back to the bar
      await settleHome(async () => {
        if (chatMode || historyOpen) return; // opened again meanwhile
        toBar();
        document.body.classList.remove('chat', 'morphed');
        await applyLayout();
      });
    } else {
      await new Promise((r) => setTimeout(r, LIST_MS));
      if (!historyOpen) await applyLayout();
    }
  }
  prompt.focus();
}

/** The bar, or the chat window it turns into once something was asked. Growing: the window first; shrinking: the page first. */
async function setChatMode(on) {
  if (on === chatMode) return;
  chatMode = on;
  if (document.body.classList.contains('prefs')) return; // the settings window is up: it puts the bar or the chat window back when it closes (prefs.js)
  if (on) {
    await applyLayout();
    snapOnce();
    document.body.classList.add('chat');
  } else {
    await settleHome(async () => {
      if (chatMode) return; // something was asked meanwhile
      toBar();
      document.body.classList.remove('chat', 'morphed', 'opening', 'opened');
      await applyLayout();
    });
  }
}

/** The blurred backdrop copies the screen behind the window from where the window is: tell it where it went. */
function movedTo(at) {
  if (at && typeof backdrop !== 'undefined' && backdrop.info && backdrop.info.win) backdrop.info.win = { x: at.x, y: at.y };
  if (typeof drawBackdrops === 'function') drawBackdrops();
}

/** The conversation in the bar was cleared (new chat, or a fresh start on reopening): no chat is the current one. */
function chatsCleared() {
  chatList.current = null;
  if (!historyOpen) setChatMode(false); // a new chat starts from the bar again; with the list open it stays in the chat window
  if (historyOpen) drawChats();
}

$('chats-btn').addEventListener('click', () => setHistory(!historyOpen));
$('side-new').addEventListener('click', () => { newChat(); chatsCleared(); });
$('side-search').addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(loadChats, 150);
});
$('side-search').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    e.stopPropagation();
    if (chatList.items && chatList.items[0]) openChat(chatList.items[0].id);
  }
});
api.on('chats-changed', () => loadChats());
