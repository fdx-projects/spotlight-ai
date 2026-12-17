'use strict';
/* global enterPrefs, leavePrefs, showGroup, api, markdown, startBackdrop, restBackdrop, backdrop, voicePlaceholder, swapping, historyOpen, setHistory, chatsCleared, chatMode, prefsComing, setChatMode, syncHint, syncHome, scopePlaceholder */
const $ = (id) => document.getElementById(id);
const root = $('root');
const prompt = $('prompt');
const feed = $('feed');

const ICONS = {
  done: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8.5l3.2 3.2L13 5"/></svg>',
  error: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 4l8 8M12 4l-8 8"/></svg>',
  blocked: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="8" cy="8" r="5.500"/><path d="M4.200 11.800l7.600-7.600"/></svg>',
  denied: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 8h8"/></svg>',
  waiting: '<svg viewBox="0 0 16 16" fill="currentColor"><rect x="4" y="3.500" width="2.800" height="9" rx="1"/><rect x="9.200" y="3.500" width="2.800" height="9" rx="1"/></svg>',
  running: '<div class="spinner"></div>',
};
// The ring of dots shown left of the status text while the model works (animated in style.css).
const SPARK = '<svg class="ring" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><g class="open"><g class="turn-it"><g transform="rotate(0 10 10)"><ellipse class="dot d1" cx="10" cy="3.5" rx="2.5" ry="2.15"/></g><g transform="rotate(60 10 10)"><ellipse class="dot d2" cx="10" cy="3.5" rx="2.5" ry="2.15"/></g><g transform="rotate(120 10 10)"><ellipse class="dot d3" cx="10" cy="3.5" rx="2.5" ry="2.15"/></g><g transform="rotate(180 10 10)"><ellipse class="dot d4" cx="10" cy="3.5" rx="2.5" ry="2.15"/></g><g transform="rotate(240 10 10)"><ellipse class="dot d5" cx="10" cy="3.5" rx="2.5" ry="2.15"/></g><g transform="rotate(300 10 10)"><ellipse class="dot d6" cx="10" cy="3.5" rx="2.5" ry="2.15"/></g></g></g></svg>';

let state = { models: [], model: '', busy: false };
let busy = false;
let turn = null; // DOM nodes of the turn in progress
let confirmReq = null;
let attached = []; // pictures and documents waiting to go out with the next request
let confirmShownAt = 0;
let pending = false; // a first request is being worked on behind the small pill: its answer has not opened yet
let lastError = false;
const past = [];
let pastIndex = -1;

// ---------------------------------------------------------------- helpers

function setMode() {
  document.body.dataset.mode = confirmReq ? 'confirm' : busy ? 'busy' : lastError ? 'error' : 'idle';
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

/** Put a status word into its place; a word that changed blurs in. */
function setLabel(node, text) {
  if (node.textContent === text) return false;
  node.textContent = text;
  node.classList.remove('swap');
  void node.offsetWidth; // so the animation starts again
  node.classList.add('swap');
  return true;
}

/** Show the working line of the turn in progress with this text (and in the small pill, while that is what shows). */
// The word changes calmly: one word stays at least 1.2 s, "Thinking" between two steps waits 2.5 s before it takes a
// step's own word away (so search, read, search does not flash Thinking in between), and the latest word asked for wins.
const statusNow = { shown: '', at: 0, turn: null, timer: null };
function setStatus(text, atOnce) {
  let words = String(text).replace(/…$/, '');
  if (words === 'Working' || words === 'Running') words = 'Thinking';
  clearTimeout(statusNow.timer);
  statusNow.timer = null;
  const fresh = statusNow.turn !== turn || !statusNow.shown;
  const wait = statusNow.at + (words === 'Thinking' ? 2500 : 1200) - Date.now();
  if (atOnce || fresh || words === statusNow.shown || wait <= 0) return showStatus(words);
  const mine = turn;
  statusNow.timer = setTimeout(() => { statusNow.timer = null; if (turn === mine && busy) showStatus(words); }, wait);
}
function showStatus(words) {
  if (words !== statusNow.shown || statusNow.turn !== turn) statusNow.at = Date.now();
  statusNow.shown = words;
  statusNow.turn = turn;
  if (pending) setWorkLabel(words);
  if (!turn || !turn.status.isConnected) return;
  turn.status.hidden = false;
  setLabel(turn.status.lastChild, words);
}

// ---------------------------------------------------------------- the working pill, and the answer growing out of it

/** The pill is as wide as its ring and words. */
function setWorkLabel(text) {
  setLabel($('work-label'), text);
  document.body.style.setProperty('--work-w', `${Math.ceil($('work').offsetWidth)}px`);
}

/** A first request: the bar shrinks to a small pill that says what is going on. */
function beginWork() {
  pending = true;
  setWorkLabel('Working');
  const ring = $('work').querySelector('.open'); // the ring opens out of one dot each time
  ring.style.animation = 'none';
  void ring.getBoundingClientRect();
  ring.style.animation = '';
  document.body.classList.add('working');
}

const nextFrame = () => new Promise((r) => requestAnimationFrame(r));

/** There is something to show: the window takes the chat window's size and the pill's outline opens into it. */
async function openCard() {
  if (!pending) return;
  pending = false;
  const body = document.body;
  body.style.setProperty('--from-w', `${$('work').offsetWidth}px`);
  body.classList.add('opening', 'morphed');
  await setChatMode(true);
  body.classList.remove('working');
  // the window grows after the page asks for it: wait until it holds the whole card, or the first frames show a cut one
  for (let i = 0; i < 24 && window.innerHeight < root.offsetHeight - 2; i++) await nextFrame();
  await nextFrame();
  body.classList.add('opened');
  follow();
  setTimeout(() => body.classList.remove('opening', 'opened'), 560);
}

function scrollDown() {
  feed.scrollTop = feed.scrollHeight;
}

/**
 * A new question goes to the top of the view and stays there: the view does not follow the answer as it is written
 * (the user reads from the top while it grows). For that the newest turn is as tall as the view, so there is room
 * below the question from the start; the turn before gives its extra height back.
 */
function pinTurn(node) {
  for (const other of feed.children) other.style.minHeight = '';
  if (feed.children.length < 2 || !feed.clientHeight) return scrollDown(); // the first question is at the top anyway
  const style = getComputedStyle(feed);
  const above = parseFloat(style.paddingTop) || 0;
  node.style.boxSizing = 'border-box';
  node.style.minHeight = `${Math.max(0, feed.clientHeight - above - (parseFloat(style.paddingBottom) || 0))}px`;
  feed.scrollTop += node.getBoundingClientRect().top - feed.getBoundingClientRect().top - above;
}

/** Keep up with what is added, but only until the answer's text has begun. */
function follow() {
  if (!turn || !turn.printing) scrollDown();
}

// ---------------------------------------------------------------- conversation

// While the text index is reading documents, the empty bar says so; searches inside documents may miss files until it is done.
let indexNote = '';
api.on('text-index', (state) => {
  indexNote = state && state.working && state.todo ? `  ·  reading documents ${state.done.toLocaleString()} of ${state.todo.toLocaleString()}` : '';
  syncBar();
});

// A download for the built-in engine (the engine itself or a model) shows in the empty bar and in /engine and /get.
let jobNote = '';
api.on('engine-job', (job) => {
  state.job = job;
  jobNote = job ? `  ·  downloading ${job.name}${job.total ? ` ${Math.floor((job.done / job.total) * 100)}%` : ''}` : '';
  syncBar();
  if (typeof engineJobChanged === 'function') engineJobChanged(job);
});
api.on('engine-done', (outcome) => {
  const tell = () => (busy ? setTimeout(tell, 1000) : note('Download', outcome.text)); // not in the middle of an answer
  tell();
});

/** Keep the placeholder and the clear button in step with whether a conversation is on screen. */
function syncBar() {
  const talking = feed.children.length > 0;
  const listening = typeof voicePlaceholder === 'function' ? voicePlaceholder() : '';
  prompt.placeholder = listening ? listening : busy ? '' : !talking && typeof scopePlaceholder === 'function' && scopePlaceholder() ? scopePlaceholder() : attached.length ? (attached.length === 1 ? 'Ask about it, or press Enter' : 'Ask about these, or press Enter') : talking ? 'Ask a follow-up' : `Search or ask${indexNote}${jobNote}`;
  $('clear').hidden = busy || !talking;
  $('talk').hidden = busy || !!listening;
  $('chats-btn').hidden = busy || !!listening;
  $('plus').disabled = busy;
  if (typeof syncHint === 'function') { syncHint(); syncHome(); }
}

/** Empty the conversation on screen (the main process has its own copy to reset). */
function clearFeed() {
  feed.replaceChildren();
  turn = null;
  lastError = false;
  setMode();
  syncBar();
}

function startTurn(question, items) {
  if (!pending && typeof setChatMode === 'function') setChatMode(true); // the bar turns into the chat window (a first request does it when its answer is there: openCard)
  const node = el('div', 'turn');
  const pictures = (items || []).filter((item) => item.kind === 'picture');
  const documents = (items || []).filter((item) => item.kind === 'document');
  if (pictures.length) {
    const shots = el('div', pictures.length > 1 ? 'shots many' : 'shots');
    for (const item of pictures) {
      const picture = el('img', 'shot');
      picture.src = item.thumb;
      picture.alt = item.name;
      shots.append(picture);
    }
    node.append(shots);
  }
  if (documents.length) {
    const files = el('div', 'files');
    for (const item of documents) files.append(el('span', '', item.name));
    node.append(files);
  }
  const q = el('div', 'q', question);
  const steps = el('div', 'steps');
  const status = el('div', 'status');
  status.innerHTML = SPARK;
  status.append(el('span', 'label', 'Thinking'));
  const answer = el('div', 'a');
  answer.hidden = true;
  node.append(q, status, steps, answer);
  feed.append(node);
  turn = { node, steps, status, answer, question, stepNodes: new Map() };
  pinTurn(node);
}

/**
 * Draw what waits to go out with the next request: the one added last as a cover, with +N for the others. A click removes
 * the one that is shown, and the one before it comes up.
 */
function setAttachments(items) {
  attached = Array.isArray(items) ? items : [];
  const row = $('attachments');
  row.replaceChildren();
  const item = attached[attached.length - 1];
  if (item) {
    const more = attached.length - 1;
    const tile = el('button', 'tile');
    tile.type = 'button';
    tile.title = more ? `Remove ${item.name}\nAlso attached: ${attached.slice(0, -1).map((a) => a.name).join(', ')}` : `Remove ${item.name}`;
    tile.setAttribute('aria-label', tile.title);
    const cover = el('span', 'cover');
    if (item.kind === 'picture') {
      const img = el('img');
      img.src = item.thumb;
      img.alt = '';
      cover.append(img);
    } else {
      cover.append((item.type || 'file').slice(0, 4));
    }
    tile.append(cover);
    if (more) tile.append(el('span', 'more', `+${more}`));
    tile.addEventListener('click', () => {
      api.detach(item.id);
      prompt.focus();
    });
    row.append(tile);
  }
  row.hidden = !item;
  row.parentElement.classList.toggle('has-files', !!item);
  syncBar();
}

function ask() {
  let text = prompt.value.trim();
  if (!text && attached.length) text = attached.every((item) => item.kind === 'picture') ? (attached.length === 1 ? 'What is this? Tell me what it is and what you know about it.' : 'What are these? Tell me what they show.') : 'Summarize what I attached.';
  if (!text || busy) return;
  past.unshift(text);
  pastIndex = -1;
  prompt.value = '';
  submit(text, attached);
  setAttachments([]);
}

/** Send a request: what was typed, or one that failed and is tried again. */
function submit(text, items) {
  closeSheets();
  lastError = false;
  if (!document.body.classList.contains('chat')) beginWork();
  startTurn(text, items);
  api.ask(text, { withAttachments: items.length > 0 });
}

// What the model did, as one small badge under the ring: an icon per kind of step, how many, and the last thing it
// searched for. A click opens the list of the steps themselves.
const KIND_ICONS = {
  web: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="8" r="5.6"/><path d="M2.4 8h11.2M8 2.4c2 2 2 9.2 0 11.2M8 2.4c-2 2-2 9.2 0 11.2"/></svg>',
  find: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="7" cy="7" r="4.2"/><path d="M10.2 10.2l3.3 3.3"/></svg>',
  doc: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4 2.2h5l3 3v8.6H4z"/><path d="M9 2.2v3h3M6.2 8.5h3.6M6.2 11h3.6"/></svg>',
  eye: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M1.8 8s2.3-4 6.2-4 6.2 4 6.2 4-2.3 4-6.2 4-6.2-4-6.2-4z"/><circle cx="8" cy="8" r="1.8"/></svg>',
  mail: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3.5" width="12" height="9" rx="1.6"/><path d="M2.6 4.6L8 8.8l5.4-4.2"/></svg>',
  cal: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="3.2" width="11" height="10" rx="1.6"/><path d="M2.5 6.6h11M5.5 2v2.2M10.500 2v2.2"/></svg>',
  term: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="12" height="10" rx="1.6"/><path d="M4.800 6.500l2 1.700-2 1.700M8.500 10h2.600"/></svg>',
  edit: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M10.700 2.800l2.500 2.500-7.400 7.400-3 .500.500-3z"/></svg>',
  tool: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2.200l1.500 4.300L13.800 8l-4.300 1.500L8 13.800l-1.500-4.300L2.200 8l4.300-1.500z"/></svg>',
  bad: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="8" r="5.6"/><path d="M8 5v3.400M8 10.800v.1"/></svg>',
  chevron: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M6 4l4 4-4 4"/></svg>',
};
function stepKind(s) {
  const t = String(s.tool || s.title || '').toLowerCase();
  if (/web|link/.test(t)) return 'web';
  if (/mail|teams/.test(t)) return 'mail';
  if (/event|calendar|remind|task|check_in/.test(t)) return 'cal';
  if (/screen/.test(t)) return 'eye';
  if (/process|command|execute|shell/.test(t)) return 'term';
  if (/write|edit|move|recycle|create|delete/.test(t)) return 'edit';
  if (/find|search|list_dir|watcher/.test(t)) return 'find';
  if (/read|document|file|info/.test(t)) return 'doc';
  return 'tool';
}
function drawBadge(t) {
  const all = [...t.stepData.values()];
  const kinds = [...new Set(all.map(stepKind))];
  const bad = all.filter((s) => s.state === 'error' || s.state === 'blocked' || s.state === 'denied').length;
  const searched = all.filter((s) => /search|find/i.test(s.tool || '') && s.detail).pop();
  const words = searched ? String(searched.detail).split('\n')[0].replace(/^["']|["']$/g, '') : '';
  t.badge.innerHTML = '';
  const icons = el('span', 'icons');
  icons.innerHTML = kinds.map((k) => KIND_ICONS[k]).join('');
  t.badge.append(icons, el('span', 'count', all.length === 1 ? '1 step' : `${all.length} steps`));
  if (words) t.badge.append(el('span', 'words', words.length > 42 ? `${words.slice(0, 40)}…` : words));
  if (bad) { const mark = el('span', 'failed'); mark.innerHTML = KIND_ICONS.bad; mark.append(String(bad)); t.badge.append(mark); }
  const arrow = el('span', 'chevron'); arrow.innerHTML = KIND_ICONS.chevron;
  t.badge.append(arrow);
  t.badge.title = all.map((s) => s.title || s.tool || 'Step').join(', ');
}

function renderStep(s) {
  if (!turn) return;
  if (!turn.badge) {
    turn.badge = el('button', 'badge');
    turn.badge.setAttribute('aria-expanded', 'false');
    turn.list = el('div', 'step-list');
    turn.list.hidden = true;
    turn.stepData = new Map();
    const t = turn;
    t.badge.addEventListener('click', () => {
      t.list.hidden = !t.list.hidden;
      t.badge.setAttribute('aria-expanded', String(!t.list.hidden));
    });
    turn.steps.append(turn.badge, turn.list);
  }
  turn.stepData.set(s.id, s);
  drawBadge(turn);
  let node = turn.stepNodes.get(s.id);
  if (!node) {
    node = el('div', 'step');
    const head = el('button', 'step-head');
    head.append(el('span', 'dot'), el('span', 'name'), el('span', 'detail'));
    head.addEventListener('click', () => {
      const pre = node.querySelector('pre');
      if (pre) pre.hidden = !pre.hidden;
    });
    node.append(head);
    turn.stepNodes.set(s.id, node);
    turn.list.append(node);
  }
  node.dataset.state = s.state;
  if (s.state === 'running' || s.state === 'waiting') setStatus(s.state === 'waiting' ? 'Waiting for your approval' : s.title || 'Working', s.state === 'waiting');
  node.querySelector('.dot').innerHTML = s.state === 'done' ? KIND_ICONS[stepKind(s)] : ICONS[s.state] || '';
  node.querySelector('.name').textContent = s.title || s.tool || 'Step';
  node.querySelector('.detail').textContent = String(s.detail || '').split('\n')[0];
  node.querySelector('.note')?.remove();
  node.querySelector('pre')?.remove();
  if (s.state === 'blocked' || s.state === 'denied') {
    node.append(el('div', 'note', s.output));
  } else if (s.output) {
    const pre = el('pre', '', s.output);
    pre.hidden = s.state !== 'error';
    node.append(pre);
  }
  follow();
}

function renderAnswer(d, isError) {
  const { text, done, muted, still } = d;
  if (!turn) startTurn('');
  if (d.withdrawn) { // the draft held sums of the model's own: it goes away and the ring is back until the checked one comes
    clearTimeout(turn.settle);
    clearTimeout(turn.again);
    turn.answer.hidden = true;
    turn.answer.innerHTML = '';
    turn.born = [];
    turn.status.hidden = false;
    return;
  }
  openCard();
  turn.answer.hidden = false;
  turn.printing = true; // from here on the view stays where it is
  turn.answer.className = `a${muted ? ' muted' : ''}${isError ? ' error' : ''}`;
  turn.answer.innerHTML = markdown(text);
  clearTimeout(turn.settle);
  clearTimeout(turn.again);
  let shows = true;
  if (!still && !stillOnly()) {
    const born = turn.born || (turn.born = []);
    const left = riseIn(turn.answer, born, 0, !!done);
    shows = born.length > 0;
    const mine = turn;
    // once the whole answer stands, it is drawn plainly again: the word wrappers are only for the way in
    const answer = turn.answer;
    if (done) turn.settle = setTimeout(() => { answer.innerHTML = markdown(text); }, Math.max(0, left) + 80);
    // a row is held back until it is whole: should no further piece come for a while, look again
    else if (born.waiting) turn.again = setTimeout(() => { if (turn === mine) renderAnswer(d, isError); }, 300);
  }
  if (shows || done) turn.status.hidden = true; // the ring stays until the first row is there
  if (done) turn.status.remove();
}

function newChat() {
  if (busy) return;
  api.newChat();
  clearFeed();
  if (typeof chatsCleared === 'function') chatsCleared();
  prompt.focus();
}

// ---------------------------------------------------------------- confirmation

function showConfirm(req) {
  confirmReq = req;
  confirmShownAt = Date.now();
  $('confirm-title').textContent = `${req.title}?`;
  $('confirm-reason').textContent = req.reason || 'This can change things on your PC';
  $('confirm-detail').textContent = req.detail;
  $('confirm').hidden = false;
  openCard(); // a question to the user cannot wait behind the pill
  setMode();
  $('allow').focus();
}

function answerConfirm(ok) {
  if (!confirmReq) return;
  // Ignore keys pressed in the first moment, so a stray Enter can't approve something unseen.
  if (ok && Date.now() - confirmShownAt < 500) return;
  api.confirmReply(confirmReq.id, ok);
}

function closeConfirm() {
  confirmReq = null;
  $('confirm').hidden = true;
  setMode();
}

// ---------------------------------------------------------------- model menu + settings

function closeSheets() {
  $('settings').hidden = true;
  $('mail').hidden = true;
  $('watch').hidden = true;
  // The three live in the settings window (prefs.js). One of them opening closes the others first, so the window
  // is left only when none is showing once whoever called this is through.
  if (document.body.classList.contains('prefs')) Promise.resolve().then(() => { if ($('settings').hidden && $('mail').hidden && $('watch').hidden) leavePrefs(); });
}

function toggleSettings(force) {
  const panel = $('settings');
  const open = force ?? panel.hidden;
  closeSheets();
  if (!open) return prompt.focus();
  $('set-server').hidden = !!state.builtIn; // the address and token belong to another server, not to the built-in engine
  $('set-url').value = state.baseUrl || '';
  $('set-key').value = '';
  $('set-key').placeholder = state.hasApiKey ? 'Saved. Leave blank to keep it' : 'Paste token';
  $('set-search').value = '';
  $('set-search').placeholder = state.hasSearchKey ? 'Saved. Leave blank to keep it' : 'Paste the key';
  $('set-service').value = state.searchService || 'brave';
  $('set-auto').checked = !!state.autostart;
  drawSettingsForm(state.form || []);
  $('set-msg').textContent = '';
  panel.hidden = false;
  enterPrefs('settings');
  (state.builtIn ? $('set-search') : state.hasApiKey ? $('set-url') : $('set-key')).focus();
}

// The rest of the settings: main.js sends the form (src/settings.js) with the current values, and checks what comes back.
const CODE_KEYS = { Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Backslash: '\\', Space: 'Space', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown', Insert: 'Insert' };
let settingReaders = []; // one per setting: () => [key, value]

/** The keys of a key press as a shortcut ("Ctrl+Alt+K"), or '' while only Ctrl, Alt or Shift are down. */
function keysOf(e) {
  const code = e.code || '';
  const key = /^Key[A-Z]$/.test(code) ? code.slice(3) : /^Digit\d$/.test(code) ? code.slice(5) : /^F\d{1,2}$/.test(code) ? code : CODE_KEYS[code] || '';
  if (!key) return '';
  return [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Super', key].filter(Boolean).join('+');
}

function drawSettingsForm(groups) {
  const box = $('set-more');
  box.textContent = '';
  settingReaders = [];
  for (const group of groups) {
    const into = el('div', 'set-group'); // one page of the settings window
    into.dataset.group = group.group;
    box.append(into);
    const ownRows = []; // settings of the model in use alone
    for (const item of group.items) {
      if (item.kind === 'heading') {
        const head = el('h3', 'sub', item.label);
        into.append(head);
        if (item.own) ownRows.push(head);
        continue;
      }
      const before = into.childElementCount;
      const readersBefore = settingReaders.length;
      if (item.kind === 'check') {
        const row = el('label', 'row');
        const input = document.createElement('input');
        input.type = 'checkbox';
        input.checked = !!item.value;
        row.append(input, ` ${item.label}`);
        into.append(row);
        settingReaders.push(() => [item.key, input.checked]);
      } else if (item.kind === 'languages') {
        const main = document.createElement('select');
        const boxes = el('div', 'langs');
        const checks = item.languages.map((l) => {
          const row = el('label', 'row');
          const input = document.createElement('input');
          input.type = 'checkbox';
          input.checked = item.value.includes(l.code);
          row.append(input, ` ${l.name}`);
          boxes.append(row);
          return [l, input];
        });
        const fillMain = (keep) => {
          main.textContent = '';
          for (const [l, input] of checks) if (input.checked) main.append(new Option(l.name, l.code));
          if ([...main.options].some((o) => o.value === keep)) main.value = keep;
        };
        for (const [, input] of checks) input.addEventListener('change', () => fillMain(main.value));
        fillMain(item.value[0]);
        const first = el('label', 'side', 'Main language');
        first.append(main);
        into.append(el('label', '', item.label), boxes, first);
        settingReaders.push(() => { const chosen = checks.filter(([, i]) => i.checked).map(([l]) => l.code); return [item.key, [main.value, ...chosen.filter((c) => c !== main.value)].filter(Boolean)]; });
      } else {
        const row = el('label', 'side', item.label);
        let input;
        if (item.kind === 'choice') {
          input = document.createElement('select');
          for (const [value, label] of item.choices) input.append(new Option(label, value));
          input.value = item.value;
        } else {
          input = document.createElement('input');
          input.type = 'text';
          input.autocomplete = 'off';
          input.spellcheck = false;
          input.value = item.value;
          if (item.kind !== 'shortcut' && item.kind !== 'text') input.className = 'short';
          if (item.kind === 'time') input.placeholder = '08:00';
        }
        if (item.kind === 'shortcut') {
          // Click (or Enter) and press the keys; Backspace clears where the feature can go without a shortcut.
          input.className = 'keys';
          input.readOnly = true;
          input.placeholder = item.optional ? 'None' : '';
          input.title = `Click, then press the keys${item.optional ? '. Backspace: none' : ''}. Esc keeps what it was.`;
          const stop = () => input.classList.remove('catching');
          input.addEventListener('click', () => input.classList.add('catching'));
          input.addEventListener('blur', stop);
          input.addEventListener('keydown', (e) => {
            if (!input.classList.contains('catching')) { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); input.classList.add('catching'); } return; }
            if (e.key === 'Tab') return stop();
            e.preventDefault();
            e.stopPropagation();
            if (e.key === 'Escape') return stop();
            if ((e.key === 'Backspace' || e.key === 'Delete') && item.optional) { input.value = ''; return stop(); }
            const keys = keysOf(e);
            if (keys) { input.value = keys; stop(); }
          });
        }
        row.append(input);
        into.append(row);
        settingReaders.push(() => [item.key, input.value]);
      }
      if (item.help) into.append(el('p', 'help', item.help));
      if (String(item.key).startsWith('model.')) {
        // Only what was changed here is sent, so a size set with /tune meanwhile is not put back
        const [read] = settingReaders.splice(readersBefore);
        settingReaders.push(() => { const pair = read(); return String(pair[1]) === String(item.value) ? null : pair; });
      }
      if (item.own) ownRows.push(...[...into.children].slice(before));
      if (item.key === 'model.use') {
        const note = el('p', 'help', 'Save to switch; that model\'s own settings show then.');
        note.hidden = true;
        into.append(note);
        const pick = into.querySelector('select');
        pick.addEventListener('change', () => { note.hidden = pick.value === item.value; for (const row of ownRows) row.hidden = pick.value !== item.value; });
      }
    }
  }
  showGroup(); // the page that was showing, or the first
}

async function saveSettings() {
  $('set-save').disabled = true;
  $('set-msg').textContent = 'Checking connection…';
  const next = await api.saveSettings({ baseUrl: $('set-url').value, apiKey: $('set-key').value, searchKey: $('set-search').value, searchService: $('set-service').value, autostart: $('set-auto').checked, values: Object.fromEntries(settingReaders.map((read) => read()).filter(Boolean)) });
  $('set-save').disabled = false;
  applyState(next);
  if ((next.settingsErrors || []).length) {
    drawSettingsForm(next.form || []); // what was accepted is shown as stored; the rest is back to what it was
    $('set-msg').textContent = next.settingsErrors.join(' ');
  } else if (next.models.length || next.builtIn) {
    drawSettingsForm(next.form || []);
    $('set-msg').textContent = 'Saved.';
  } else {
    $('set-msg').textContent = 'Saved, but the model server did not answer. Check the token and address.';
  }
  $('set-msg').title = $('set-msg').textContent; // only two lines fit beside Save
}

function applyState(next) {
  state = { ...state, ...next };
  if (Array.isArray(next.attachments) && (next.attachments.length || attached.length)) setAttachments(next.attachments);
  const banner = $('banner');
  let message = null;
  let action = null;
  if (state.elevated) {
    message = 'Running as administrator. For safety, only read-only actions are allowed. Restart without admin rights for full use.';
  } else if (state.serverError) {
    message = state.serverError.text;
    if (state.serverError.code === 'auth') action = ['Add token', () => toggleSettings(true)];
    if (state.serverError.code === 'engine') action = ['Set up', () => openCommand('/engine ')];
    if (state.serverError.code === 'no-model') action = ['Get a model', () => openCommand('/get ')];
  } else if (state.hotkeyOk === false) {
    message = `The shortcut ${state.hotkey} is held by another program right now. It will start working as soon as it is free; until then, open me from the tray icon.`;
  }
  banner.replaceChildren();
  banner.hidden = !message;
  if (message) {
    banner.append(el('span', '', message));
    if (action) {
      const b = el('button', 'btn', action[0]);
      b.addEventListener('click', action[1]);
      banner.append(b);
    }
  }
}

// The blurred backdrop behind the glass lives in backdrop.js (shared with the selection toolbar).

// ---------------------------------------------------------------- the window's empty sides

// The window keeps one width (main.js layoutWidth), so beside the bar it is empty: there the mouse goes through to
// whatever is behind. Not while a button is held, or a selection dragged out of the answer would lose its end.
let through = false;
function setThrough(on) {
  if (on === through) return;
  through = on;
  api.passThrough(on);
}
document.addEventListener('mousemove', (e) => { if (!e.buttons) setThrough(!(e.target instanceof Element && e.target.closest('#stage'))); }, true);

// ---------------------------------------------------------------- wiring

$('set-save').addEventListener('click', saveSettings);
$('stop').addEventListener('click', () => api.stop());
$('clear').addEventListener('click', newChat);
// The X is the way back to the bar from every window: settings, a conversation, and the past chats (there it
// closes the list as well; the conversation shown stays among the past chats).
$('card-close').addEventListener('click', () => {
  if (document.body.classList.contains('prefs')) return closeSheets();
  if (!historyOpen) return newChat();
  if (!busy) { api.newChat(); clearFeed(); chatList.current = null; }
  setHistory(false);
});
$('card-gear').addEventListener('click', () => toggleSettings(true));
$('card-more').addEventListener('click', () => setHistory(!historyOpen));
$('talk').addEventListener('click', () => api.voiceStart());
$('plus').addEventListener('click', () => api.command('attach'));
$('allow').addEventListener('click', () => answerConfirm(true));
$('deny').addEventListener('click', () => answerConfirm(false));

document.addEventListener('keydown', (e) => {
  if (confirmReq) {
    if (e.key === 'Escape') { e.preventDefault(); answerConfirm(false); }
    else if (e.key === 'Enter' && document.activeElement !== $('deny')) { e.preventDefault(); answerConfirm(true); }
    return;
  }
  if (swapping() && (e.key === 'Escape' || e.key === 'Enter')) { e.preventDefault(); return; } // between two windows there is nothing to close or send
  if (e.key === 'Escape') {
    e.preventDefault();
    if (busy) api.stop();
    else if (!$('settings').hidden || !$('mail').hidden || !$('watch').hidden) { closeSheets(); prompt.focus(); }
    else if (historyOpen) setHistory(false);
    else api.hide();
  } else if (document.body.classList.contains('prefs') && e.ctrlKey && (e.key.toLowerCase() === 'n' || e.key.toLowerCase() === 'h')) {
    e.preventDefault(); // no new chat and no chat list from inside the settings window
  } else if (e.key === 'Enter') {
    if (!$('settings').hidden) saveSettings();
    else if (document.activeElement === prompt) ask();
  } else if (e.key.toLowerCase() === 'n' && e.ctrlKey) {
    e.preventDefault();
    newChat();
  } else if (e.key.toLowerCase() === 'h' && e.ctrlKey) {
    e.preventDefault();
    setHistory(!historyOpen);
  } else if (e.key === ',' && e.ctrlKey) {
    e.preventDefault();
    toggleSettings();
  } else if (document.activeElement === prompt && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
    if (e.key === 'ArrowUp' && pastIndex < past.length - 1) pastIndex++;
    else if (e.key === 'ArrowDown' && pastIndex > -1) pastIndex--;
    else return;
    e.preventDefault();
    prompt.value = pastIndex === -1 ? '' : past[pastIndex];
    syncHome();
  }
});

api.on('shown', (d) => {
  through = true;
  setThrough(false); // the window takes the mouse until the pointer says where it is
  startBackdrop(d && d.backdrop, () => api.backdropFrozen());
  document.body.classList.remove('closed', 'closing');
  document.body.classList.add('open');
  if (confirmReq) $('allow').focus();
  else if ($('settings').hidden) { prompt.focus(); prompt.select(); }
});
api.on('hiding', () => {
  document.body.classList.remove('open');
  document.body.classList.add('closing');
});
api.on('hidden', () => {
  document.body.classList.remove('closing');
  document.body.classList.add('closed');
  document.body.classList.remove('morphed', 'back'); // the next time it shows, the bar or the chat window pops in as a whole
  setThrough(false);
  if (!restBackdrop() && backdrop.keep) api.glassReady(false); // unsent attachments are dropped by main.js, which sends the empty list
  if (historyOpen) setHistory(false); // the bar opens alone again
});
api.on('open-settings', () => toggleSettings(true));
api.on('clear', () => { if (!busy) { clearFeed(); if (typeof chatsCleared === 'function') chatsCleared(); } });
api.on('attach', (d) => {
  if (d.items.length > attached.length) closeSheets();
  setAttachments(d.items);
  if (d.note) note('Attach', d.note);
  prompt.focus();
});
api.on('state', applyState);
api.on('busy', (d) => {
  busy = d.busy;
  prompt.disabled = busy;
  $('stop').hidden = !busy;
  syncBar();
  if (!busy) {
    openCard(); // stopped or ended with nothing said: what there is still shows
    turn?.status.remove();
    // How fast the last reply of this turn was written, when the setting asks for it.
    if (turn && turn.speed && state.showSpeed && !turn.node.querySelector('.speed')) {
      turn.node.append(el('div', 'speed', `${Math.round(turn.speed.speed)} tokens/s · ${turn.speed.answer.toLocaleString()} tokens`));
    }
    prompt.focus();
  }
  setMode();
});
api.on('status', (d) => {
  setStatus(d.text);
});
api.on('step', renderStep);
// Search buttons offered by the model: built by the app, opened in the default browser.
api.on('links', ({ query, items, label }) => {
  if (!turn) return;
  // One row per search, so asking about two products keeps both sets of buttons (a repeat of the same search replaces its row).
  for (const old of turn.node.querySelectorAll('.links')) if (old.dataset.query === query) old.remove();
  const row = el('div', 'links');
  row.dataset.query = query;
  row.append(el('span', 'links-label', label || `Search for ${query}`));
  for (const item of items) {
    const a = el('a', 'chip', item.name);
    a.href = item.url;
    a.target = '_blank';
    a.rel = 'noreferrer';
    a.title = item.url;
    row.append(a);
  }
  turn.node.append(row);
  follow();
});
// Pictures a web search found: a grid in the answer; a click opens that one at full size (main.js fetched them, the page loads nothing from the web).
api.on('pictures', ({ id, query, from, items }) => {
  if (!turn) return;
  const box = el('div', 'pictures');
  box.append(el('span', 'links-label', `Pictures of ${query} · ${from}`));
  const grid = el('div', 'pic-grid');
  items.forEach((item, i) => {
    const one = el('button', 'pic');
    one.title = [item.title, item.host].filter(Boolean).join(' · ');
    const img = document.createElement('img');
    img.src = item.thumb;
    img.alt = item.title || `Picture ${i + 1}`;
    img.draggable = false;
    one.append(img);
    one.addEventListener('click', () => api.openPicture(id, i));
    grid.append(one);
  });
  box.append(grid);
  turn.node.append(box);
  follow();
});
api.on('answer', (d) => renderAnswer(d, false));
api.on('tokens', (d) => { if (turn && d.speed) turn.speed = d; });
api.on('error', (d) => {
  lastError = true;
  renderAnswer({ text: d.text, done: true }, true);
  if (d.retry && turn && turn.question) {
    const mine = turn;
    const again = el('button', 'retry', 'Try again');
    again.type = 'button';
    again.addEventListener('click', () => { if (busy) return; again.remove(); submit(mine.question, []); });
    mine.node.append(again);
  }
  if (d.code === 'auth') toggleSettings(true);
  setMode();
});
api.on('confirm', showConfirm);
api.on('confirm-closed', closeConfirm);

new ResizeObserver(() => {
  // The window grows to at most 72% of the screen's height (main.js): a panel longer than what is left scrolls inside itself.
  const room = Math.round(window.screen.availHeight * 0.72);
  for (const id of ['settings', 'mail', 'watch']) {
    const panel = $(id);
    if (panel.hidden) continue;
    const limit = `${Math.max(180, room - (root.offsetHeight - panel.offsetHeight))}px`;
    if (panel.style.maxHeight !== limit) panel.style.maxHeight = limit;
  }
  // A window keeps room for its full height, also while a conversation alone takes less: growing then needs no new window
  // size. And from the moment it is on its way: the bar still changing its height cut the window short for a frame.
  const tall = document.body.classList.contains('chat') || (typeof chatMode !== 'undefined' && (chatMode || historyOpen)) || (typeof prefsComing !== 'undefined' && prefsComing);
  const full = tall ? (parseFloat(document.documentElement.style.getPropertyValue('--hist-h')) || 0) + 152 : 0;
  api.resize(Math.max(root.offsetHeight, full));
  drawBackdrops();
}).observe(root);
api.getState().then(applyState);
api.restoredNote().then((text) => { if (text) note('/restore', text); }); // the start that follows a restore says what came back
prompt.focus();
