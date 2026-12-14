'use strict';
/* global api, markdown, startBackdrop, stopBackdrop, voicePlaceholder */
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
// The sparkle shown left of the status text while the model works (animated in style.css).
const SPARK = '<svg class="spark" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><path class="s1" d="M8.5 5C9.1 9.5 10.5 10.9 15 11.5 10.5 12.1 9.1 13.5 8.5 18 7.9 13.5 6.5 12.1 2 11.5 6.5 10.9 7.9 9.5 8.5 5Z"/><path class="s2" d="M15.5 1.5C15.78 3.58 16.42 4.22 18.5 4.5 16.42 4.78 15.78 5.42 15.5 7.5 15.22 5.42 14.58 4.78 12.5 4.5 14.58 4.22 15.22 3.58 15.5 1.5Z"/><path class="s3" d="M3.5 2C3.68 3.38 4.12 3.82 5.5 4 4.12 4.18 3.68 4.62 3.5 6 3.32 4.62 2.88 4.18 1.500 4 2.88 3.82 3.32 3.38 3.5 2Z"/></svg>';

let state = { models: [], model: '', busy: false };
let busy = false;
let turn = null; // DOM nodes of the turn in progress
let confirmReq = null;
let attached = []; // pictures and documents waiting to go out with the next request
let confirmShownAt = 0;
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

/** Show the working line of the turn in progress with this text. */
function setStatus(text) {
  if (!turn || !turn.status.isConnected) return;
  turn.status.hidden = false;
  turn.status.lastChild.textContent = text;
}

function scrollDown() {
  feed.scrollTop = feed.scrollHeight;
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
  prompt.placeholder = listening ? listening : busy ? '' : attached.length ? (attached.length === 1 && attached[0].kind === 'picture' ? 'Ask about this picture, or just press Enter' : 'Ask about what you attached, or just press Enter') : talking ? 'Ask a follow-up' : `Ask anything${indexNote}${jobNote}`;
  $('clear').hidden = busy || !talking;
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
  status.append(el('span', 'label', 'Thinking…'));
  const answer = el('div', 'a');
  answer.hidden = true;
  node.append(q, steps, status, answer);
  feed.append(node);
  turn = { node, steps, status, answer, stepNodes: new Map() };
  scrollDown();
}

/** Draw the pictures and documents waiting to go out with the next request. A click on one removes it. */
function setAttachments(items) {
  attached = Array.isArray(items) ? items : [];
  const row = $('attachments');
  row.replaceChildren(...attached.map((item) => {
    const tile = el('button', 'tile');
    tile.type = 'button';
    tile.title = `Remove ${item.name}`;
    tile.setAttribute('aria-label', `Remove ${item.name}`);
    if (item.kind === 'picture') {
      const img = el('img');
      img.src = item.thumb;
      img.alt = '';
      tile.append(img);
    } else {
      tile.append((item.type || 'file').slice(0, 4));
    }
    tile.addEventListener('click', () => {
      api.detach(item.id);
      prompt.focus();
    });
    return tile;
  }));
  row.hidden = !attached.length;
  row.parentElement.classList.toggle('has-files', attached.length > 0);
  syncBar();
}

function ask() {
  let text = prompt.value.trim();
  if (!text && attached.length) text = attached.every((item) => item.kind === 'picture') ? (attached.length === 1 ? 'What is this? Tell me what it is and what you know about it.' : 'What are these? Tell me what they show.') : 'Summarize what I attached.';
  if (!text || busy) return;
  closeSheets();
  lastError = false;
  past.unshift(text);
  pastIndex = -1;
  prompt.value = '';
  startTurn(text, attached);
  api.ask(text, { withAttachments: attached.length > 0 });
  setAttachments([]);
}

function renderStep(s) {
  if (!turn) return;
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
    turn.steps.append(node);
  }
  node.dataset.state = s.state;
  if (s.state === 'running' || s.state === 'waiting') setStatus(s.state === 'waiting' ? 'Waiting for your approval…' : 'Running…');
  node.querySelector('.dot').innerHTML = ICONS[s.state] || '';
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
  scrollDown();
}

function renderAnswer({ text, done, muted }, isError) {
  if (!turn) startTurn('');
  turn.answer.hidden = false;
  turn.answer.className = `a${muted ? ' muted' : ''}${isError ? ' error' : ''}`;
  turn.answer.innerHTML = markdown(text);
  turn.status.hidden = true;
  if (done) turn.status.remove();
  scrollDown();
}

function newChat() {
  if (busy) return;
  api.newChat();
  clearFeed();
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
  $('set-speed').checked = !!state.showSpeed;
  $('set-keep').checked = !!state.keepModelLoaded;
  drawSettingsForm(state.form || []);
  $('set-msg').textContent = '';
  panel.hidden = false;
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
    box.append(el('h3', '', group.group));
    for (const item of group.items) {
      if (item.kind === 'check') {
        const row = el('label', 'row');
        const input = document.createElement('input');
        input.type = 'checkbox';
        input.checked = !!item.value;
        row.append(input, ` ${item.label}`);
        box.append(row);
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
        box.append(el('label', '', item.label), boxes, first);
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
          if (item.kind !== 'shortcut') input.className = 'short';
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
        box.append(row);
        settingReaders.push(() => [item.key, input.value]);
      }
      if (item.help) box.append(el('p', 'help', item.help));
    }
  }
}

async function saveSettings() {
  $('set-save').disabled = true;
  $('set-msg').textContent = 'Checking connection…';
  const next = await api.saveSettings({ baseUrl: $('set-url').value, apiKey: $('set-key').value, searchKey: $('set-search').value, searchService: $('set-service').value, autostart: $('set-auto').checked, showSpeed: $('set-speed').checked, keepModelLoaded: $('set-keep').checked, values: Object.fromEntries(settingReaders.map((read) => read())) });
  $('set-save').disabled = false;
  applyState(next);
  if ((next.settingsErrors || []).length) {
    drawSettingsForm(next.form || []); // what was accepted is shown as stored; the rest is back to what it was
    $('set-msg').textContent = next.settingsErrors.join(' ');
  } else if (next.models.length || next.builtIn) {
    toggleSettings(false);
  } else {
    $('set-msg').textContent = 'Saved, but the model server did not answer. Check the token and address.';
  }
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

// ---------------------------------------------------------------- wiring

$('set-save').addEventListener('click', saveSettings);
$('stop').addEventListener('click', () => api.stop());
$('clear').addEventListener('click', newChat);
$('allow').addEventListener('click', () => answerConfirm(true));
$('deny').addEventListener('click', () => answerConfirm(false));

document.addEventListener('keydown', (e) => {
  if (confirmReq) {
    if (e.key === 'Escape') { e.preventDefault(); answerConfirm(false); }
    else if (e.key === 'Enter' && document.activeElement !== $('deny')) { e.preventDefault(); answerConfirm(true); }
    return;
  }
  if (e.key === 'Escape') {
    e.preventDefault();
    if (busy) api.stop();
    else if (!$('settings').hidden || !$('mail').hidden || !$('watch').hidden) { closeSheets(); prompt.focus(); }
    else api.hide();
  } else if (e.key === 'Enter') {
    if (!$('settings').hidden) saveSettings();
    else if (document.activeElement === prompt) ask();
  } else if (e.key.toLowerCase() === 'n' && e.ctrlKey) {
    e.preventDefault();
    newChat();
  } else if (e.key === ',' && e.ctrlKey) {
    e.preventDefault();
    toggleSettings();
  } else if (document.activeElement === prompt && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
    if (e.key === 'ArrowUp' && pastIndex < past.length - 1) pastIndex++;
    else if (e.key === 'ArrowDown' && pastIndex > -1) pastIndex--;
    else return;
    e.preventDefault();
    prompt.value = pastIndex === -1 ? '' : past[pastIndex];
  }
});

api.on('shown', (d) => {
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
  setAttachment(null); // an unsent picture is dropped when the bar closes
  stopBackdrop();
});
api.on('open-settings', () => toggleSettings(true));
api.on('clear', () => { if (!busy) clearFeed(); });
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
    turn?.status.remove();
    // How fast the last reply of this turn was written, when the setting asks for it.
    if (turn && turn.speed && state.showSpeed && !turn.node.querySelector('.speed')) {
      turn.node.append(el('div', 'speed', `${Math.round(turn.speed.speed)} tokens/s · ${turn.speed.answer.toLocaleString()} tokens`));
      scrollDown();
    }
    prompt.focus();
  }
  setMode();
});
api.on('status', (d) => {
  setStatus(`${d.text}…`);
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
  scrollDown();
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
  scrollDown();
});
api.on('answer', (d) => renderAnswer(d, false));
api.on('tokens', (d) => { if (turn && d.speed) turn.speed = d; });
api.on('error', (d) => {
  lastError = true;
  renderAnswer({ text: d.text, done: true }, true);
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
  api.resize(root.offsetHeight);
  drawBackdrops();
}).observe(root);
api.getState().then(applyState);
api.restoredNote().then((text) => { if (text) note('/restore', text); }); // the start that follows a restore says what came back
prompt.focus();
