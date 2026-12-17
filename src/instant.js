'use strict';
/**
 * Instant results: things the bar can answer as you type, without the model.
 *
 *   apps    installed apps from the Start menu, matched by name
 *   files   files and folders in your usual folders, matched by name
 *   sums    arithmetic such as 128*1.25 or "15% of 80"
 *   links   a web address typed as-is
 *   units, dates, Windows Settings pages   see quick.js
 *   text    documents that contain the typed words (from the text index), offered under the name matches
 *
 * Everything here is a lookup in memory, so it answers in a few milliseconds.
 * The model is only involved when you choose to ask it.
 */
const path = require('path');
const { execFile } = require('child_process');
const { startApps, cachedApps, appsStale, appAlias, NOISE } = require('./localtools');
const fileIndex = require('./fileindex');
const quick = require('./quick');
const controls = require('./controls');
const { spanText } = require('./reminders');
const previewer = require('./preview');


const norm = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}+#.]+/gu, ' ').trim();

// ---------------------------------------------------------------- sums

/** Evaluate plain arithmetic. Returns a number, or null when the text is not a sum. No eval involved. */
function calculate(text) {
  let s = String(text).trim().replace(/[×x](?=\s*[\d(.-])/gi, '*').replace(/÷/g, '/').replace(/,(?=\d{3}\b)/g, '').replace(/(\d),(\d)/g, '$1.$2');
  const percentOf = s.match(/^(-?[\d.]+)\s*%\s*of\s*(-?[\d.]+)$/i);
  if (percentOf) s = `(${percentOf[1]}/100)*${percentOf[2]}`;
  // "100 - 20%" means twenty percent off 100, the way a pocket calculator reads it
  const offBy = s.match(/^(-?[\d.]+)\s*([+-])\s*([\d.]+)\s*%$/);
  if (offBy) s = `${offBy[1]}${offBy[2]}(${offBy[1]}*${offBy[3]}/100)`;
  s = s.replace(/=\s*$/, '');
  if (!/^[\d\s+\-*/^%().]+$/.test(s) || !/\d/.test(s) || !/[+\-*/^%]/.test(s.replace(/^\s*-/, ''))) return null;
  let i = 0;
  const peek = () => { while (s[i] === ' ') i++; return s[i]; };
  const number = () => {
    peek();
    const m = /^\d*\.?\d+(?:e[+-]?\d+)?/i.exec(s.slice(i));
    if (!m) throw new Error('number expected');
    i += m[0].length;
    let v = parseFloat(m[0]);
    if (peek() === '%' && !/^\s*%\s*[\d(]/.test(s.slice(i))) { i++; v /= 100; } // "20%" means 0.2, "7 % 3" is a remainder
    return v;
  };
  const factor = () => {
    const c = peek();
    if (c === '-') { i++; return -factor(); }
    if (c === '+') { i++; return factor(); }
    if (c === '(') { i++; const v = sum(); if (peek() !== ')') throw new Error(') expected'); i++; return v; }
    return number();
  };
  const power = () => { const base = factor(); if (peek() === '^') { i++; return base ** power(); } return base; };
  const product = () => {
    let v = power();
    for (;;) {
      const c = peek();
      if (c === '*') { i++; v *= power(); } else if (c === '/') { i++; v /= power(); } else if (c === '%') { i++; v %= power(); } else return v;
    }
  };
  function sum() {
    let v = product();
    for (;;) {
      const c = peek();
      if (c === '+') { i++; v += product(); } else if (c === '-') { i++; v -= product(); } else return v;
    }
  }
  try {
    const value = sum();
    if (peek() !== undefined || !Number.isFinite(value)) return null;
    return value;
  } catch {
    return null;
  }
}

function formatNumber(n) {
  const rounded = Number(n.toPrecision(12));
  return Math.abs(rounded) >= 1e15 || (rounded !== 0 && Math.abs(rounded) < 1e-6) ? rounded.toExponential(6) : rounded.toLocaleString('en-US', { maximumFractionDigits: 10 });
}

// ---------------------------------------------------------------- files

/** Files and folders by name, from the shared file index (see fileindex.js). */
function searchFiles(query, limit) {
  if (norm(query).length < 3) return [];
  return fileIndex.search(query, { limit }).map(fileRow);
}
const fileRow = (hit) => ({ kind: hit.dir ? 'folder' : 'file', title: hit.name, subtitle: path.dirname(hit.path), target: hit.path, changed: hit.mtime || 0, score: hit.score });

// ---------------------------------------------------------------- apps

async function loadApps(refresh) {
  try { await startApps(refresh); } catch { /* keep what we had */ }
}

function searchApps(query, limit) {
  let q = norm(query);
  if (q.length < 2) return [];
  q = appAlias(q);
  const hits = [];
  for (const app of cachedApps()) {
    const n = norm(app.Name);
    let score = 0;
    if (n === q) score = 100;
    else if (n.startsWith(q)) score = 90;
    else if (n.split(' ').some((w) => w.startsWith(q))) score = 80;
    else if (q.includes(' ') && q.split(' ').every((w) => n.split(' ').some((x) => x.startsWith(w)))) score = 78;
    else if (q.length >= 3 && n.includes(q)) score = 55;
    if (!score) continue;
    if (NOISE.test(n)) score -= 40;
    score -= Math.min(n.length, 60) / 30;
    score += 15; // an app is a likelier target than a file with a similar name
    hits.push({ app, score });
  }
  hits.sort((a, b) => b.score - a.score);
  return hits.slice(0, limit).map(({ app, score }) => ({ kind: 'app', title: app.Name, subtitle: '', target: app.AppID, score }));
}

// ---------------------------------------------------------------- query + run

let lastRows = new Map();
let querySeq = 0;
const MAX_ROWS = 6;
const publicRows = (top) => top.map((r, i) => ({ id: `r${i}`, kind: r.kind, title: r.title, subtitle: r.subtitle, changed: r.changed || 0, iconKey: iconKey(r) }));

// ---------------------------------------------------------------- pictures beside the rows

const PICTURES = new Set(['png', 'jpg', 'jpeg', 'gif', 'bmp', 'webp']);
const extension = (file) => path.extname(file).slice(1).toLowerCase();
const onNetwork = (file) => /^[\\/]{2}/.test(file);

/** What a row's icon belongs to, so the page asks for each one once: the app, the picture file or program itself, or the file type. '' = a drawn one. */
function iconKey(row) {
  if (row.kind === 'app') return `app:${row.target}`;
  if (row.kind !== 'file' && row.kind !== 'text') return '';
  const type = extension(row.target);
  return !onNetwork(row.target) && (PICTURES.has(type) || type === 'exe') ? `file:${row.target}` : `type:${type}`;
}

/**
 * The icon Windows shows for a row of the last query, as a data: address; '' when there is none.
 * @param {{thumbnail: (item: string) => Promise<string>, fileIcon: (path: string) => Promise<string>}} tools
 */
async function icon(id, tools) {
  const row = lastRows.get(id);
  const key = row ? iconKey(row) : '';
  if (!key) return '';
  try {
    if (key.startsWith('app:')) return await tools.thumbnail(`shell:AppsFolder\\${row.target}`);
    if (key.startsWith('file:') && PICTURES.has(extension(row.target))) return await tools.thumbnail(row.target);
    // by type only: a made-up name, so a file on a slow or sleeping drive is not touched
    return await tools.fileIcon(key.startsWith('type:') ? `C:\\file.${extension(row.target)}` : row.target);
  } catch { return ''; }
}

/**
 * @returns {{rows: {id:string, kind:string, title:string, subtitle:string}[], strong: boolean}}
 * `strong` means the first row is very likely what was meant, so Enter should run it rather than ask the model.
 */
function query(text) {
  const found = lookUp(text);
  lastRows = new Map(found.top.map((r, i) => [`r${i}`, r]));
  return { rows: publicRows(found.top), strong: found.strong };
}

/**
 * The same, followed by documents that contain the words when there is room left for them.
 * @param {(query: string, limit: number) => Promise<{hits: {path: string, snippet: string}[], partial: boolean}>} searchText
 * @param {string} [scope] one of SCOPES: only that kind, and more of it
 */
async function queryWithText(text, searchText, scope) {
  const seq = ++querySeq;
  if (SCOPES.includes(scope)) {
    const rows = await searchIn(scope, String(text || '').trim().slice(0, 120), searchText);
    if (seq === querySeq) lastRows = new Map(rows.map((r, i) => [`r${i}`, r]));
    return { rows: publicRows(rows), strong: rows.length > 0 };
  }
  const found = lookUp(text);
  let top = found.top;
  if (searchText && found.textQuery && top.length < MAX_ROWS) {
    let result = null;
    try { result = await searchText(found.textQuery, MAX_ROWS); } catch { /* the name matches are shown without it */ }
    if (result && !result.partial) {
      const have = new Set(top.map((r) => String(r.target).toLowerCase()));
      const extra = result.hits.filter((h) => !have.has(h.path.toLowerCase())).slice(0, Math.min(3, MAX_ROWS - top.length));
      top = [...top, ...extra.map(textRow)];
    }
  }
  if (seq === querySeq) lastRows = new Map(top.map((r, i) => [`r${i}`, r])); // a newer keystroke owns the rows otherwise
  return { rows: publicRows(top), strong: found.strong };
}

// One kind only: a category chosen under the empty bar, or a button above the results. 'files' is files and folders together.
const SCOPES = ['app', 'files', 'file', 'folder', 'text', 'setting'];
const SCOPE_ROWS = 40;

async function searchIn(scope, text, searchText) {
  if (scope === 'app') {
    if (norm(text).length > 1) return searchApps(text, SCOPE_ROWS);
    const starts = norm(text);
    return cachedApps().filter((a) => !NOISE.test(norm(a.Name)) && norm(a.Name).split(' ').some((w) => w.startsWith(starts)))
      .sort((a, b) => a.Name.localeCompare(b.Name, undefined, { sensitivity: 'base', numeric: true }))
      .map((a) => ({ kind: 'app', title: a.Name, subtitle: '', target: a.AppID, score: 0 }));
  }
  if (scope === 'setting') return quick.settingsPages(text).map((p) => ({ kind: 'setting', title: p.title, subtitle: 'Windows Settings', target: p.target, score: p.score }));
  if (scope === 'text') {
    if (!searchText || !text) return [];
    try { return (await searchText(text, SCOPE_ROWS / 2)).hits.map(textRow); } catch { return []; }
  }
  if (norm(text).length < 2) return scope === 'folder' ? [] : fileIndex.recent(SCOPE_ROWS).map(fileRow);
  return fileIndex.search(text, { limit: SCOPE_ROWS, kind: scope === 'files' ? 'any' : scope }).map(fileRow);
}
const textRow = (h) => ({ kind: 'text', title: path.basename(h.path), subtitle: h.snippet, target: h.path, score: 30 });

function lookUp(text) {
  const raw = String(text || '').trim();
  if (!raw || raw.length > 120) return { top: [], strong: false, textQuery: '' };
  // "open chrome" and "launch spotify" are still just a name to look up
  const verb = raw.match(/^(open|launch|start|run)\s+(.+)$/i);
  const name = verb ? verb[2] : raw;
  const rows = [];

  const value = calculate(raw);
  if (value !== null) rows.push({ kind: 'sum', title: `= ${formatNumber(value)}`, subtitle: 'Enter copies the result', target: String(Number(value.toPrecision(12))), score: 200 });

  // Unit conversions and dates are shown and copied the same way as a sum.
  const answer = value === null ? quick.convert(raw) || quick.dateAnswer(raw) : null;
  if (answer) rows.push({ kind: 'sum', title: answer.title, subtitle: `${answer.subtitle} · Enter copies`, target: answer.copy, score: 200 });

  // Typed controls ("volume 30", "wifi off") and timers ("timer 10 min") act on Enter.
  const asked = value === null && !answer ? quick.control(raw) : null;
  if (asked) rows.push({ kind: 'control', title: controls.describe(asked), subtitle: 'Enter does it', target: asked, score: 210 });
  const countdown = value === null && !answer && !asked ? quick.timer(raw) : null;
  if (countdown) rows.push({ kind: 'timer', title: `Timer: ${spanText(countdown.seconds)}${countdown.label ? ` · ${countdown.label}` : ''}`, subtitle: 'Enter starts it; Windows shows a notification when it ends', target: countdown, score: 210 });

  if (/^(https?:\/\/|www\.)\S+$/i.test(raw) || /^[a-z0-9-]+(\.[a-z0-9-]+)*\.(com|org|net|io|dev|ai|app|de|hr|uk|eu|fr|it|es|nl|at|ch)(\/\S*)?$/i.test(raw)) {
    rows.push({ kind: 'link', title: raw, subtitle: 'Open in browser', target: /^https?:\/\//i.test(raw) ? raw : `https://${raw}`, score: 150 });
  }

  const questionLike = /\?$/.test(raw) || /^(what|how|why|when|where|who|which|can|could|should|is|are|do|does|did|please|tell|show|list|find|summarize|explain|create|make|delete|move|rename|write)\b/i.test(raw);
  // Five words or more is a sentence for the model, not the name of something to open.
  if (!questionLike && name.trim().split(/\s+/).length <= 4) {
    rows.push(...searchApps(name, 3));
    if (!answer) rows.push(...quick.settingsPages(name).map((p) => ({ kind: 'setting', title: p.title, subtitle: 'Windows Settings', target: p.target, score: p.score })));
    if (!verb || rows.length === 0) rows.push(...searchFiles(name, 4));
  }

  rows.sort((a, b) => b.score - a.score);
  const top = rows.slice(0, MAX_ROWS);
  const words = name.split(/\s+/).length;
  const strong = top.length > 0 && (top[0].kind === 'sum' || top[0].kind === 'link' || top[0].kind === 'control' || top[0].kind === 'timer' || (top[0].score >= 90 && words <= 4));
  // Words that are neither a sum, a date, an address nor a question may be words from inside a document.
  const textQuery = value === null && !answer && !top.some((r) => r.kind === 'link') && !questionLike && !verb && name.trim().length >= 4 && words <= 6 ? name.trim() : '';
  return { top, strong, textQuery };
}

/** Carry out a row from the last query. Returns a short description of what happened. */
async function run(id, { shell, clipboard, control, timer }) {
  const row = lastRows.get(id);
  if (!row) return { ok: false, text: 'That result is no longer available.' };
  if (row.kind === 'control') {
    const res = await control(row.target);
    return { ok: res.ok, text: res.text, stay: true, note: '' };
  }
  if (row.kind === 'timer') {
    const res = await timer(row.target.seconds, row.target.label);
    return { ok: res.ok, text: res.text, stay: true, note: '/reminders shows and cancels it' };
  }
  if (row.kind === 'app') {
    await new Promise((resolve) => execFile('explorer.exe', [`shell:AppsFolder\\${row.target}`], { windowsHide: true }, () => resolve()));
    return { ok: true, text: `Opened ${row.title}` };
  }
  if (row.kind === 'file' || row.kind === 'folder' || row.kind === 'text') {
    const error = await shell.openPath(row.target);
    return error ? { ok: false, text: `Could not open ${row.title}: ${error}` } : { ok: true, text: `Opened ${row.title}` };
  }
  if (row.kind === 'setting') {
    await shell.openExternal(row.target); // an ms-settings: page from the fixed list in quick.js
    return { ok: true, text: `Opened ${row.title} in Windows Settings` };
  }
  if (row.kind === 'link') {
    await shell.openExternal(row.target);
    return { ok: true, text: `Opened ${row.target}` };
  }
  if (row.kind === 'sum') {
    await Promise.resolve(clipboard.writeText(row.target));
    return { ok: true, text: `Copied ${row.target}`, stay: true };
  }
  return { ok: false, text: 'Unknown result.' };
}

/** A quick look at a file or folder row from the last query, without opening it. */
async function preview(id, tools) {
  const row = lastRows.get(id);
  if (!row || !['file', 'folder', 'text'].includes(row.kind)) return { ok: false, text: 'Nothing to preview.' };
  return previewer.describe(row.target, tools);
}

/** Load the app list and file index in the background. Safe to call often: each is read again only when it is stale. */
function warm() {
  if (appsStale()) loadApps(true);
  fileIndex.refresh();
}

module.exports = { query, queryWithText, run, preview, icon, warm, calculate, formatNumber, searchFiles, searchApps, loadApps, stats: () => ({ apps: cachedApps().length, files: fileIndex.status().total }) };
