'use strict';
/*
 * The settings shown in /settings beyond the keys and the server: what each is called, what it may hold, and the
 * check that everything typed into the panel passes before it reaches the settings file. No Electron here, so the
 * checks can be tested. A setting that is a list of the user's own (rewrite presets, search links) is not in the form.
 */

const SHORTCUTS = ['hotkey', 'toolbarHotkey', 'snipHotkey', 'voiceHotkey'];

const FORM = [
  { group: 'Shortcuts', items: [
    { key: 'hotkey', kind: 'shortcut', label: 'Open the bar' },
    { key: 'toolbarHotkey', kind: 'shortcut', label: 'Selection toolbar' },
    { key: 'snipHotkey', kind: 'shortcut', label: 'Select an area of the screen', optional: true },
    { key: 'voiceHotkey', kind: 'shortcut', label: 'Speak a request', optional: true },
    { key: 'toolbarTrigger', kind: 'choice', label: 'The selection toolbar appears', choices: [['hotkey', 'On its shortcut'], ['copy', 'Whenever I copy text'], ['off', 'Never']] },
  ] },
  { group: 'Languages', items: [
    { key: 'languages', kind: 'languages', label: 'Languages you work in', help: 'Used for speech, file and document search, instant answers and translation. The main one is tried first.' },
  ] },
  { group: 'Voice', items: [
    { key: 'voiceAutoSend', kind: 'check', label: 'Send the request as soon as I stop talking' },
    { key: 'voiceKeepListening', kind: 'check', label: 'Listen again after each answer' },
    { key: 'voiceDevice', kind: 'choice', label: 'The speech model runs on', choices: [['auto', 'The graphics card, else the processor'], ['gpu', 'The graphics card'], ['cpu', 'The processor']] },
  ] },
  { group: 'Model', items: [
    { key: 'ejectForGames', kind: 'check', label: 'Unload the model when a game starts' },
    { key: 'modelIdleSeconds', kind: 'number', label: 'Unload the model after this many minutes unused (0: never)', min: 0, max: 1440, scale: 60 },
    { key: 'keepConversationSeconds', kind: 'number', label: 'Reopening the bar continues the conversation for this many seconds', min: 0, max: 3600 },
    { key: 'maxSteps', kind: 'number', label: 'Most steps the model may take for one request', min: 3, max: 60 },
    { key: 'modelProfile', kind: 'choice', label: 'Model family', choices: [['auto', 'By the model\'s name'], ['qwen', 'Qwen'], ['general', 'General']] },
  ] },
  { group: 'Search and files', items: [
    { key: 'keylessSearch', kind: 'check', label: 'Search news and Wikipedia when there is no search key' },
    { key: 'contentSearch', kind: 'check', label: 'Find documents by what they say (text index)' },
    { key: 'ocr', kind: 'check', label: 'Read scanned PDFs and pictures of documents (text recognition, on this PC)' },
    { key: 'indexQuickAccess', kind: 'check', label: 'Include the folders from File Explorer\'s Quick Access' },
    { key: 'explorerMenu', kind: 'check', label: '"Ask Spotlight AI" in File Explorer\'s right-click menu' },
    { key: 'clipboardHistory', kind: 'check', label: 'Keep the last copied texts in memory (/clipboard)' },
  ] },
  { group: 'Past chats', items: [
    { key: 'chatHistory', kind: 'check', label: 'Keep past chats beside the bar (your requests and the answers, encrypted on this PC)', help: 'Turning this off deletes the past chats.' },
    { key: 'chatDays', kind: 'number', label: 'Keep a chat for this many days after it was last used', min: 1, max: 365 },
  ] },
  { group: 'Mail, calendar and tasks', items: [
    { key: 'termQuestions', kind: 'check', label: 'Let a card ask what an unknown code or name in the message is, and remember the answer' },
    { key: 'phishingCheck', kind: 'check', label: 'Check new mail for phishing and scams before its card' },
    { key: 'codeCards', kind: 'check', label: 'Show sign-in codes from mail on a card with a Copy button' },
    { key: 'mailTasks', kind: 'check', label: 'List what each mail asks of me (/tasks)' },
    { key: 'taskCheckIns', kind: 'check', label: 'Ask how the tasks are going' },
    { key: 'briefingTime', kind: 'time', label: 'The card with my day comes at (empty: never)' },
    { key: 'calendarLeadMinutes', kind: 'number', label: 'Minutes before a calendar entry its card comes', min: 1, max: 60 },
  ] },
];

const ITEMS = new Map(FORM.flatMap((g) => g.items).map((item) => [item.key, item]));

const MODIFIERS = { ctrl: 'Ctrl', control: 'Ctrl', commandorcontrol: 'Ctrl', cmdorctrl: 'Ctrl', alt: 'Alt', option: 'Alt', shift: 'Shift', super: 'Super', meta: 'Super', win: 'Super' };
const NAMED = ['Space', 'Tab', 'Enter', 'Up', 'Down', 'Left', 'Right', 'Home', 'End', 'PageUp', 'PageDown', 'Insert', 'Delete', 'Backspace', 'Plus'];
const TAKEN = new Set(['Alt+F4', 'Alt+Tab', 'Alt+Space', 'Ctrl+Alt+Delete', 'Ctrl+Shift+Esc', 'Ctrl+C', 'Ctrl+V', 'Ctrl+X', 'Ctrl+Z', 'Ctrl+Y', 'Ctrl+A', 'Ctrl+S', 'Ctrl+F', 'Ctrl+P', 'Ctrl+N', 'Ctrl+T', 'Ctrl+W', 'Super+L', 'Super+D', 'Super+E', 'Super+R']);

/**
 * A shortcut as Electron wants it ("Ctrl+Alt+K"), or null when it is none: one key, with Ctrl, Alt or the Windows
 * key held (a function key may stand alone), and not one Windows or every program already uses.
 */
function shortcut(text) {
  const parts = String(text || '').split('+').map((p) => p.trim());
  if (String(text || '').trim().endsWith('++')) parts.splice(-2, 2, 'Plus');
  if (!parts.length || parts.some((p) => !p)) return null;
  const mods = new Set();
  let key = '';
  for (const part of parts) {
    const mod = MODIFIERS[part.toLowerCase()];
    if (mod) { mods.add(mod); continue; }
    if (key) return null; // two keys
    if (/^[a-z]$/i.test(part)) key = part.toUpperCase();
    else if (/^\d$/.test(part) || /^[`\-=[\];',./\\]$/.test(part)) key = part;
    else if (/^f([1-9]|1\d|2[0-4])$/i.test(part)) key = part.toUpperCase();
    else {
      const named = NAMED.find((n) => n.toLowerCase() === part.toLowerCase());
      if (!named) return null;
      key = named;
    }
  }
  if (!key) return null;
  const strong = mods.has('Ctrl') || mods.has('Alt') || mods.has('Super');
  if (!strong && !/^F\d+$/.test(key)) return null; // a plain key, or Shift alone, would take that key from every program
  const out = [...['Ctrl', 'Alt', 'Shift', 'Super'].filter((m) => mods.has(m)), key].join('+');
  return TAKEN.has(out) ? null : out;
}

/** The form with the current values filled in, for the page. */
function form(config, languages = []) {
  return FORM.map((g) => ({
    group: g.group,
    items: g.items.map((item) => {
      const raw = config[item.key];
      let value = raw;
      if (item.kind === 'check') value = raw !== false;
      else if (item.kind === 'number') value = Math.round((Number(raw) || 0) / (item.scale || 1));
      else if (item.kind === 'languages') value = Array.isArray(raw) ? raw : ['en'];
      else value = raw == null ? '' : String(raw);
      return { ...item, value, ...(item.kind === 'languages' ? { languages } : {}) };
    }),
  }));
}

/**
 * What the page sent, checked: `changes` holds every value that may be stored as it is, `errors` says in plain
 * words what was refused. Unknown keys are ignored, so the page can never write a setting that is not in the form.
 * @param {object} values   key -> value from the page
 * @param {object} config   the settings as they are (for shortcuts that would now clash)
 * @param {string[]} languageCodes  the languages that have a word file
 */
function clean(values, config = {}, languageCodes = ['en']) {
  const changes = {};
  const errors = [];
  for (const [key, given] of Object.entries(values || {})) {
    const item = ITEMS.get(key);
    if (!item) continue;
    if (item.kind === 'check') {
      if (typeof given === 'boolean') changes[key] = given;
    } else if (item.kind === 'choice') {
      if (item.choices.some(([value]) => value === given)) changes[key] = given;
      else errors.push(`${item.label}: not one of the choices.`);
    } else if (item.kind === 'number') {
      const n = Number(String(given).trim().replace(',', '.'));
      if (String(given).trim() === '' || !Number.isFinite(n) || n < item.min || n > item.max) errors.push(`${item.label}: a number from ${item.min} to ${item.max}.`);
      else changes[key] = Math.round(n * (item.scale || 1));
    } else if (item.kind === 'time') {
      const m = String(given || '').trim().match(/^(\d{1,2})[:.](\d{2})$/);
      if (!String(given || '').trim()) changes[key] = '';
      else if (m && Number(m[1]) < 24 && Number(m[2]) < 60) changes[key] = `${m[1].padStart(2, '0')}:${m[2]}`;
      else errors.push(`${item.label}: a time like 08:00.`);
    } else if (item.kind === 'languages') {
      const list = [...new Set((Array.isArray(given) ? given : []).map((c) => String(c).toLowerCase()).filter((c) => languageCodes.includes(c)))];
      if (list.length) changes[key] = list;
      else errors.push('Choose at least one language.');
    } else if (item.kind === 'shortcut') {
      const typed = String(given || '').trim();
      if (!typed && item.optional) { changes[key] = ''; continue; }
      const keys = shortcut(typed);
      if (keys) changes[key] = keys;
      else errors.push(`${item.label}: "${typed || 'nothing'}" cannot be a shortcut. Use Ctrl, Alt or the Windows key with one other key.`);
    }
  }
  // No two of the app's shortcuts may be the same keys.
  const after = { ...config, ...changes };
  const seen = new Map();
  for (const key of SHORTCUTS) {
    const keys = shortcut(after[key]) || '';
    if (!keys) continue;
    if (seen.has(keys) && (key in changes || seen.get(keys) in changes)) {
      errors.push(`${keys} is set for both "${ITEMS.get(seen.get(keys)).label}" and "${ITEMS.get(key).label}".`);
      delete changes[key];
      delete changes[seen.get(keys)];
    } else seen.set(keys, key);
  }
  return { changes, errors };
}

module.exports = { FORM, SHORTCUTS, form, clean, shortcut };
