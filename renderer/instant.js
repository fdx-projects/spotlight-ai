'use strict';
/* global moveCaret, api, $, el, prompt, busy, pending, attached, confirmReq, feed, syncBar, openCommand, showList, commandBadge, finish */
/* exported syncHint, syncHome, scopePlaceholder, drawScope */
/**
 * Instant results under the bar: apps, files, sums and web addresses matched as you
 * type, without the model. One row always offers to ask the model instead.
 *
 * Enter runs the first row: the best match when it is a confident one, with "Ask Spotlight AI" as the
 * last row; otherwise "Ask Spotlight AI" comes first, so plain questions behave as before.
 * Ctrl+Enter always asks the model.
 *
 * Under the empty bar stand four categories (#home, Ctrl+1 to Ctrl+4). The first two limit what is typed to apps
 * or files (the scope); buttons above mixed results do the same for what is already typed.
 *
 * Right arrow (with the cursor at the end of the text) shows a quick look at the highlighted
 * file or folder without opening it; Left arrow or Esc closes it again.
 */
const instantBox = $('instant');
const homeBox = $('home');
const VERB = { sum: 'Copy', control: 'Do it', timer: 'Start' }; // what Enter does with a row; "Open" for the rest
const line = (inner) => `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;
// Drawn icons: the categories, and rows for which Windows has no picture.
const GLYPHS = {
  app: line('<rect x="3" y="3" width="5.800" height="5.800" rx="1.700"/><rect x="11.200" y="3" width="5.800" height="5.800" rx="1.700"/><rect x="3" y="11.200" width="5.800" height="5.800" rx="1.700"/><rect x="11.200" y="11.200" width="5.800" height="5.800" rx="1.700"/>'),
  folder: line('<path d="M2.500 6A1.800 1.800 0 0 1 4.300 4.200h3l1.800 1.900h6.600a1.800 1.800 0 0 1 1.800 1.800v6.100a1.800 1.800 0 0 1-1.800 1.800H4.300A1.800 1.800 0 0 1 2.500 14z"/><path d="M2.500 8.600h15"/>'),
  file: line('<path d="M5 2.800h6.200L15.500 7v10.200H5z"/><path d="M11.200 2.800V7h4.300"/>'),
  actions: line('<path d="M10 2.600l6.200 3.600L10 9.800 3.800 6.200z"/><path d="M3.800 10L10 13.600 16.200 10M3.800 13.700L10 17.300l6.200-3.600"/>'),
  clipboard: line('<path d="M7.500 5.800V4.300A1.500 1.500 0 0 1 9 2.800h4.200l3.300 3.300v6.400a1.500 1.500 0 0 1-1.500 1.500h-2.500"/><rect x="3.500" y="6" width="9" height="11.200" rx="1.500"/>'),
  setting: line('<path d="M3 6h7.500M14.500 6H17M3 14h2.500M9.500 14H17"/><circle cx="12.500" cy="6" r="1.900"/><circle cx="7.500" cy="14" r="1.900"/>'),
  link: line('<circle cx="10" cy="10" r="7"/><path d="M3 10h14M10 3c2.500 2.500 2.500 11.500 0 14M10 3c-2.500 2.500-2.500 11.500 0 14"/>'),
  sum: line('<path d="M5 7.500h10M5 12.500h10"/>'),
  timer: line('<circle cx="10" cy="11" r="6.200"/><path d="M10 7.500V11l2.200 1.600M8 2.500h4"/>'),
  ask: line('<path d="M9 3l1.700 5.300L16 10l-5.300 1.700L9 17l-1.700-5.300L2 10l5.300-1.700z"/><path d="M16 2.800v3.400M14.300 4.500h3.400"/>'),
};
GLYPHS.control = GLYPHS.setting;
GLYPHS.text = GLYPHS.file;

// What a search can be limited to (src/instant.js SCOPES). 'files' is files and folders together.
const SCOPE_NAMES = { app: 'Applications', files: 'Files', file: 'Files', folder: 'Folders', text: 'In documents', setting: 'Settings' };
let scope = '';
let browsing = false; // the scope was chosen before anything was typed: it stands in the field; otherwise it is a pressed button above the results
let kindsFound = []; // the kinds among the results for everything, for those buttons

let instantRows = [];
let instantSelected = 0;
let instantToken = 0;
let instantTimer = null;
const INSTANT_PAUSE_MS = 220;
// While a sentence is being typed (three words or more, no sure match), the rows wait behind a small "Show results"
// pill under the bar: Down arrow or a click shows them, Enter asks the model.
let instantCollapsed = false;
let instantFor = ''; // the text the rows were found for
let leaving = false; // something was opened and the bar is on its way out
const resultsChip = $('results-chip');
const hintPill = $('hint').parentElement;
const ghost = $('ghost');
const ruler = document.createElement('canvas').getContext('2d');

/**
 * Under what is typed: "— Ask Spotlight AI" when Enter would ask the model. Beside it: the name of the match Enter
 * would open instead, when the first row is a sure one.
 */
function syncHint() {
  const text = prompt.value;
  const typing = !busy && !confirmReq && !!text.trim() && !text.startsWith('/') && !prompt.readOnly && !document.body.classList.contains('chat');
  const row = instantRows[instantSelected];
  const fresh = instantFor === text;
  const match = typing && fresh && row && instantSelected === 0 && row.kind !== 'ask' && row.kind !== 'none' && (instantBox.hidden === false);
  // not while the rows for this text are still on their way, or the line would flash under every word of a file name
  const asks = typing && !scope && !match && (fresh ? (!row || row.kind === 'ask') : hintPill.classList.contains('hinted'));
  hintPill.classList.toggle('hinted', !!asks);
  const picture = $('match-icon');
  picture.hidden = !match;
  hintPill.classList.toggle('matched', !!match); // the microphone and settings buttons give their place to the match's icon
  if (match) picture.replaceChildren(iconFor(row));
  let shown = false;
  const left = match ? prompt.offsetLeft + measured(text) : 0;
  if (match && prompt.scrollWidth <= prompt.clientWidth) {
    // the rest of the name in the same line when the typed text begins it, as if it had been typed
    const begins = row.title.toLowerCase().startsWith(text.toLowerCase());
    const verb = VERB[row.kind] || 'Open';
    ghost.textContent = row.kind === 'sum' ? row.title : begins ? `${row.title.slice(text.length)} — ${verb}` : `${row.title} — ${verb}`;
    ghost.hidden = false;
    ghost.style.left = `${Math.ceil(left) + (begins ? 1 : 8)}px`;
    const room = prompt.offsetLeft + prompt.clientWidth - ghost.offsetLeft;
    ghost.style.maxWidth = `${Math.max(0, room)}px`; // a long name ends in an ellipsis
    shown = room > 60 || ghost.scrollWidth <= room;
  }
  ghost.hidden = !shown;
}

function measured(text) {
  ruler.font = getComputedStyle(prompt).font;
  return ruler.measureText(text).width;
}

// ---------------------------------------------------------------- icons

const icons = new Map(); // iconKey -> a data: address, '' when Windows has none, or the answer on its way

/** A row's icon: the drawn one at once, the one Windows shows as soon as the row is in view and it has come. */
function iconFor(row) {
  const box = el('span', 'ico');
  const known = icons.get(row.iconKey);
  if (typeof known === 'string' && known) showIcon(box, known);
  else {
    box.innerHTML = GLYPHS[row.kind] || GLYPHS.file;
    if (row.iconKey && known !== '') { box.row = row; inView.observe(box); }
  }
  return box;
}

function showIcon(box, address) {
  const img = el('img');
  img.alt = '';
  img.src = address;
  box.replaceChildren(img);
  box.classList.add('real');
}

// The list of all apps is long: only the icons of rows that are looked at are asked for.
const inView = new IntersectionObserver((seen) => {
  for (const { target: box, isIntersecting } of seen) {
    if (!isIntersecting) continue;
    inView.unobserve(box);
    const { id, iconKey } = box.row;
    if (!icons.has(iconKey)) {
      icons.set(iconKey, api.instantIcon(id).then((address) => {
        // '' can also mean the rows had changed before the question arrived: asked again the next time
        if (address) icons.set(iconKey, address); else icons.delete(iconKey);
        return address;
      }));
    }
    Promise.resolve(icons.get(iconKey)).then((address) => { if (address && box.isConnected) showIcon(box, address); });
  }
});

// ---------------------------------------------------------------- the categories under the empty bar

const HOME = [
  { label: 'Applications', icon: 'app', run: () => enterScope('app') },
  { label: 'Files', icon: 'folder', run: () => enterScope('files') },
  { label: 'Actions', icon: 'actions', run: () => openCommand('/') },
  { label: 'Clipboard', icon: 'clipboard', run: () => showList('/clipboard ') },
];
let homeSelected = -1; // nothing is chosen until an arrow key is used

homeBox.append(...HOME.map((item, i) => {
  const button = el('button', 'row');
  const box = el('span', 'ico');
  box.innerHTML = GLYPHS[item.icon];
  button.append(box, el('span', 'label', item.label), el('span', 'tag', `Ctrl ${i + 1}`));
  button.addEventListener('click', () => item.run());
  return button;
}));

function selectHome(i) {
  homeSelected = i;
  [...homeBox.children].forEach((row, n) => row.setAttribute('aria-selected', String(n === i)));
}

/** They show while the bar stands there with nothing typed, asked, attached or listened to. */
function syncHome() {
  const show = !prompt.value && !scope && !busy && !pending && !attached.length && !confirmReq && !prompt.readOnly && !feed.children.length && !document.body.classList.contains('chat');
  if (homeBox.hidden === !show) return;
  selectHome(-1);
  homeBox.hidden = !show;
}
new MutationObserver(() => { syncHome(); drawScope(); }).observe(document.body, { attributes: true, attributeFilter: ['class'] }); // the bar turns into a window and back

// ---------------------------------------------------------------- searching one kind only

// The command a badge stands for is not in the field at all: the field holds what comes after it. Everything that reads or
// sets prompt.value still works with the whole text ("/tasks invoice"). Sliding the command out of sight was not enough:
// the browser scrolls a field by a pixel or two for its cursor, and the end of the "/" came back into view.
const fieldText = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
let tucked = ''; // the part of the text the badge stands for
let badgeDrawn = ''; // that part as last drawn
Object.defineProperty(prompt, 'value', {
  configurable: true,
  get: () => tucked + fieldText.get.call(prompt),
  set: (text) => { tucked = ''; fieldText.set.call(prompt, text); if (typeof moveCaret === 'function') moveCaret(); },
});

/** Take the badge's part out of the field, or put it back in when there is no badge; the cursor keeps its place in the text. */
function tuck(part) {
  if (part === tucked) return;
  const whole = prompt.value;
  const shift = tucked.length - part.length;
  const [from, to] = [prompt.selectionStart, prompt.selectionEnd].map((at) => Math.max(0, at + shift));
  tucked = part;
  fieldText.set.call(prompt, whole.slice(part.length));
  prompt.setSelectionRange(from, to);
}

function scopePlaceholder() {
  if (tucked) return tucked === '/' ? 'Search actions' : ' '; // the list under the bar says what can be typed after a command
  return browsing && scope ? `Search ${SCOPE_NAMES[scope].toLowerCase()}` : '';
}

function drawScope() {
  const token = $('scope');
  const command = commandBadge();
  token.hidden = !browsing && !command;
  if (command) {
    token.innerHTML = GLYPHS[command.name] || GLYPHS.actions;
    token.append(el('span', '', command.name[0].toUpperCase() + command.name.slice(1)));
  } else if (browsing) token.innerHTML = `${GLYPHS[scope === 'app' ? 'app' : 'folder']}<span>${SCOPE_NAMES[scope]}</span>`;
  const part = command ? command.prefix : '';
  tuck(part);
  if (part !== badgeDrawn) { badgeDrawn = part; syncBar(); } // the field asks for something else now
  syncHint();
}

function enterScope(kind) {
  scope = kind;
  browsing = true;
  drawScope();
  syncBar();
  prompt.focus();
  updateInstant();
}

/** Back to searching everything; what was typed stays. */
function leaveScope() {
  scope = '';
  browsing = false;
  drawScope();
  syncBar();
}

$('scope').addEventListener('click', () => {
  if (prompt.value.startsWith('/')) finish();
  else { leaveScope(); updateInstant(); }
  prompt.focus();
});

function expandInstant() {
  instantCollapsed = false;
  instantSelected = 0;
  drawInstant();
}

const previewBox = $('preview');
let previewOn = false;
let previewToken = 0;
const canPreview = (row) => !!row && (row.kind === 'file' || row.kind === 'folder' || row.kind === 'text');

function closePreview() {
  previewOn = false;
  previewToken++;
  previewBox.hidden = true;
  previewBox.replaceChildren();
}

/** Show the quick look for the highlighted row; rows that are not files leave the panel empty until a file is highlighted again. */
async function showPreview() {
  const row = instantRows[instantSelected];
  const token = ++previewToken;
  previewOn = true;
  if (!canPreview(row)) { previewBox.hidden = true; previewBox.replaceChildren(); return; }
  const data = await api.instantPreview(row.id);
  if (token !== previewToken) return; // another row has been highlighted meanwhile
  const parts = [];
  if (!data.ok) parts.push(el('div', 'facts', data.text));
  else {
    if (data.kind === 'text') parts.push(el('pre', 'look', data.more ? data.text + '\n…' : data.text));
    else if (data.kind === 'folder' && data.items.length) {
      const list = el('div', 'look list');
      list.append(...data.items.map((item) => el('div', item.dir ? 'dir' : '', item.name)));
      if (data.more) list.append(el('div', 'rest', '…'));
      parts.push(list);
    } else if (data.image) {
      const img = el('img', 'look');
      img.alt = '';
      img.src = data.image;
      parts.push(img);
    }
    const facts = el('div', 'facts');
    facts.append(el('div', 'name', data.name), el('div', '', data.details), el('div', '', 'Changed ' + data.changed), el('div', 'where', data.where), el('div', 'keys', 'Enter opens · ← closes'));
    parts.push(facts);
  }
  previewBox.replaceChildren(...parts);
  previewBox.hidden = false;
}

function closeInstant() {
  instantToken++;
  instantRows = [];
  instantCollapsed = false;
  instantFor = prompt.value;
  kindsFound = [];
  if (scope) leaveScope();
  resultsChip.hidden = true;
  instantBox.hidden = true;
  instantBox.replaceChildren();
  closePreview();
  syncHint();
  syncHome();
}

/** A file's second line: when it was changed (the time today, else the day) and the last two folders it is in; the preview has the whole path. */
function subtitleOf(row) {
  if (row.kind !== 'file' && row.kind !== 'folder') return row.subtitle;
  const folders = row.subtitle.split('\\').filter(Boolean);
  const where = folders.slice(-2).join(' › ');
  if (!row.changed) return where;
  const d = new Date(row.changed);
  const now = new Date();
  const day = d.toDateString() === now.toDateString()
    ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString([], { day: 'numeric', month: 'short', ...(d.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) });
  return `${day} · ${where}`;
}

/** The right end of a row: the key that does something more with it, only where it is of use. */
function tagFor(row, chosen) {
  const tag = el('span', 'tag');
  if (row.kind === 'ask') tag.append(el('kbd', '', chosen ? 'Enter' : 'Ctrl Enter'));
  else if (chosen && canPreview(row)) tag.append(previewOn ? 'Close ' : 'Preview ', el('kbd', '', previewOn ? '←' : '→'));
  else if (chosen && row.kind !== 'none') tag.append(`${VERB[row.kind] || 'Open'} `, el('kbd', '', 'Enter'));
  return tag;
}

/** Highlight another row without drawing the list again, so a long one keeps its place. */
function selectInstant(i) {
  instantSelected = i;
  const buttons = instantBox.querySelectorAll('.row');
  buttons.forEach((button, n) => {
    if (button.getAttribute('aria-selected') === 'true' || n === i) {
      button.setAttribute('aria-selected', String(n === i));
      button.querySelector('.tag').replaceWith(tagFor(instantRows[n], n === i));
    }
  });
  if (buttons[i]) buttons[i].scrollIntoView({ block: 'nearest' });
  syncHint();
}

/** The buttons above mixed results: one per kind found. Pressing one shows only that kind, and more of it. */
function kindButtons() {
  if (browsing || kindsFound.length < 2) return [];
  const bar = el('div', 'kinds');
  bar.append(...kindsFound.map((kind) => {
    const button = el('button', 'kind', SCOPE_NAMES[kind]);
    button.setAttribute('aria-pressed', String(kind === scope));
    button.addEventListener('click', () => { scope = kind === scope ? '' : kind; prompt.focus(); updateInstant(); });
    return button;
  }));
  return [bar];
}

function drawInstant() {
  const list = el('div', 'list');
  inView.disconnect(); // the rows it was waiting for are gone
  list.append(...instantRows.map((row, i) => {
    const button = el('button', `row ${row.kind}`);
    button.setAttribute('aria-selected', String(i === instantSelected));
    const words = el('span', 'words');
    words.append(el('span', 'label', row.title));
    const second = subtitleOf(row);
    if (second) words.append(el('span', 'hint', second));
    button.append(...(row.kind === 'none' ? [] : [iconFor(row)]), words, tagFor(row, i === instantSelected));
    button.addEventListener('click', () => { instantSelected = i; runInstant(); });
    return button;
  }));
  instantBox.replaceChildren(...kindButtons(), list);
  instantBox.hidden = instantRows.length === 0 || instantCollapsed;
  resultsChip.hidden = !(instantRows.length && instantCollapsed);
  syncHint();
}

async function updateInstant() {
  const text = prompt.value;
  if (busy || attached.length || confirmReq || (!text.trim() && !browsing) || text.startsWith('/')) return closeInstant();
  const token = ++instantToken;
  const result = await api.instant(text, scope);
  if (token !== instantToken || prompt.value !== text) return; // a newer keystroke has taken over
  if (!result.rows.length && !scope) return closeInstant();
  const ask = { id: 'ask', kind: 'ask', title: 'Ask Spotlight AI', subtitle: '' };
  if (scope) instantRows = result.rows.length ? result.rows : [{ id: 'none', kind: 'none', title: 'Nothing found', subtitle: '' }];
  else {
    instantRows = result.strong ? [...result.rows, ask] : [ask, ...result.rows];
    kindsFound = [...new Set(result.rows.map((r) => r.kind))].filter((kind) => SCOPE_NAMES[kind]);
  }
  instantSelected = 0;
  instantCollapsed = !scope && !result.strong && text.trim().split(/\s+/).length >= 3;
  instantFor = text;
  closePreview(); // the rows it belonged to are gone
  drawInstant();
}

async function runInstant() {
  const row = instantRows[instantSelected];
  if (!row) return;
  if (row.kind === 'ask') {
    closeInstant();
    prompt.focus();
    prompt.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); // hand over to the normal "ask" path
    return;
  }
  const result = await api.instantRun(row.id);
  if (!result.ok) {
    instantRows = [{ id: 'none', kind: 'none', title: result.text, subtitle: '' }];
    instantSelected = -1;
    return drawInstant();
  }
  if (result.stay) {
    // a copied sum: say so in place, and leave the bar open for the next one
    instantRows = [{ id: 'none', kind: 'none', title: result.text, subtitle: result.note === undefined ? 'on the clipboard' : result.note }];
    instantSelected = -1;
    drawInstant();
    prompt.select();
    return;
  }
  leaving = true; // the list stays as it is while the bar fades; 'hidden' empties it
  api.hide();
}

prompt.addEventListener('input', () => {
  clearTimeout(instantTimer);
  // Wait for a short pause in the typing, so results do not flash past while a question is being written.
  // Clearing the box, a sum or a command reacts at once.
  const text = prompt.value;
  const atOnce = !text.trim() || text.startsWith('/') || /^[\d\s+\-*/^%().,=x×÷]+$/i.test(text);
  syncHint();
  syncHome();
  instantTimer = setTimeout(updateInstant, atOnce ? 0 : INSTANT_PAUSE_MS);
});

resultsChip.addEventListener('click', () => { expandInstant(); prompt.focus(); });

// Runs before the bar's own key handling.
document.addEventListener('keydown', (e) => {
  if (leaving) { e.preventDefault(); e.stopPropagation(); return; }
  if (document.activeElement === prompt && !confirmReq && !busy) {
    const digit = e.ctrlKey && !e.altKey && !e.shiftKey && /^Digit[1-4]$/.test(e.code) ? Number(e.code.slice(5)) - 1 : -1;
    // the first two also work on what is already typed, or to change from one to the other
    const usable = digit >= 0 && (!homeBox.hidden || (digit < 2 && !document.body.classList.contains('chat') && !prompt.value.startsWith('/')));
    const steps = homeBox.hidden ? 0 : e.key === 'ArrowDown' || (e.key === 'Tab' && !e.shiftKey) ? 1 : (e.key === 'ArrowUp' || e.key === 'Tab') && homeSelected >= 0 ? -1 : 0;
    const chosen = !homeBox.hidden && homeSelected >= 0 && e.key === 'Enter';
    const out = browsing && (e.key === 'Escape' && !previewOn || e.key === 'Backspace' && !prompt.value);
    if (usable || steps || chosen || out) {
      e.preventDefault();
      e.stopPropagation();
      if (usable) HOME[digit].run();
      else if (chosen) HOME[homeSelected].run();
      else if (out) { leaveScope(); updateInstant(); }
      else selectHome(homeSelected + steps >= HOME.length ? 0 : homeSelected + steps);
      return;
    }
  }
  if (instantCollapsed && instantRows.length && !confirmReq && document.activeElement === prompt && (e.key === 'ArrowDown' || e.key === 'Tab')) {
    e.preventDefault();
    e.stopPropagation();
    return expandInstant();
  }
  if (instantBox.hidden || confirmReq || document.activeElement !== prompt) return;
  const stop = () => { e.preventDefault(); e.stopPropagation(); };
  const choices = instantRows.filter((r) => r.kind !== 'none').length;
  if ((e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Tab') && choices) {
    stop();
    const step = e.key === 'ArrowUp' || (e.key === 'Tab' && e.shiftKey) ? instantRows.length - 1 : 1;
    selectInstant((Math.max(instantSelected, 0) + step) % instantRows.length);
    if (previewOn) showPreview();
  } else if (e.key === 'ArrowRight' && !previewOn && canPreview(instantRows[instantSelected]) && prompt.selectionStart === prompt.value.length && prompt.selectionEnd === prompt.value.length) {
    stop();
    showPreview();
    selectInstant(instantSelected);
  } else if ((e.key === 'ArrowLeft' || e.key === 'Escape') && previewOn) {
    stop(); // closes the quick look only; the results stay
    closePreview();
    selectInstant(instantSelected);
  } else if (e.key === 'Enter') {
    const row = instantRows[instantSelected];
    if (scope && !e.ctrlKey && row && row.kind === 'none') return stop(); // nothing found among the apps or files: not a question for the model
    if (e.ctrlKey || !row || row.kind === 'ask' || row.kind === 'none') return closeInstant(); // falls through: the bar asks the model
    stop();
    runInstant();
  } else if (e.key === 'Escape') {
    stop(); // first Esc dismisses the results; the next one closes the bar
    closeInstant();
  }
}, true);

api.on('busy', closeInstant);
function barGone() {
  if (leaving) prompt.value = '';
  leaving = false;
  closeInstant();
}
api.on('hidden', barGone);
api.on('shown', () => { if (leaving) barGone(); }); // opened again before it was quite gone
syncHome();
api.on('attach', closeInstant);
