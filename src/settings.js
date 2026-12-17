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
  { group: 'Model', items: [ // before these come the model in use and its own settings (modelItems)
    { key: 'keepModelLoaded', kind: 'check', label: 'Keep the model loaded (makes way for games)' },
    { key: 'showSpeed', kind: 'check', label: 'Show the speed under each answer (tokens per second)' },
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
  { group: 'Look', items: [
    { key: 'instantGlass', kind: 'check', label: 'Keep the glass ready while the bar is hidden, so it is there at once', help: 'Takes a little of the processor all the time. Pauses in games, on battery and while the PC is locked.' },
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

const CONTEXT_SIZES = [8192, 16384, 20480, 24576, 32768, 49152, 65536, 131072];
const tokens = (n) => `${n.toLocaleString('en-US')} tokens`;

/**
 * The model in use and its own settings, for the top of the Model page: what /models, /context and /tune hold. Their keys
 * start with "model." and they are stored per model, so they are checked by readModel, not by clean.
 * @param {object} o   builtIn, model, models (ids), max (the longest context the model was made for, 0: not known), and
 *   settings (engine.modelSettings), autoContext, suggested for the built-in engine, or context for another server
 */
function modelItems({ builtIn, model, models = [], max = 0, settings = {}, autoContext = false, suggested = 0, context = 0 }) {
  if (!models.length) return [];
  const use = { key: 'model.use', kind: 'choice', label: 'Model in use', value: model || '', choices: [...(models.includes(model) ? [] : [[model || '', model ? `${model} (not found)` : 'None chosen']]), ...models.map((id) => [id, id])] };
  if (!models.includes(model)) return [use, { kind: 'heading', label: 'Every model' }];
  const now = builtIn ? settings.context : context;
  const sizes = [...new Set([...CONTEXT_SIZES.filter((n) => !max || n <= max), ...(now > 0 ? [now] : [])])].sort((a, b) => a - b).map((n) => [String(n), tokens(n)]);
  const size = {
    key: 'model.context', kind: 'choice', label: 'Context size', value: builtIn && autoContext ? 'auto' : String(now || 0),
    choices: [...(builtIn ? [['auto', `Automatic (${tokens(suggested)})`]] : []), ...sizes, ['0', builtIn ? 'As large as fits in memory' : 'The server\'s own setting']],
    help: 'How much conversation, documents and tool results fit. Automatic goes by your graphics card; larger takes more graphics memory. For any other number type /context and the number in the bar.',
  };
  const own = !builtIn ? [size] : [
    size,
    { key: 'model.temperature', kind: 'number', label: 'Temperature', min: 0, max: 2, value: settings.temperature, help: 'How freely it words its answers, 0 to 2. Low is steady and best for using tools; 0.2 is the usual.' },
    { key: 'model.thinking', kind: 'check', label: 'Think before answering (models that can; off answers sooner)', value: settings.thinking },
    { key: 'model.gpuLayers', kind: 'choice', label: 'Runs on', value: String(settings.gpuLayers), choices: [['auto', 'Graphics card, what fits'], ['0', 'Processor only'], ...(Number(settings.gpuLayers) > 0 ? [[String(settings.gpuLayers), `${settings.gpuLayers} layers on the card`]] : [])] },
    { key: 'model.cacheType', kind: 'choice', label: 'Conversation memory', value: settings.cacheType, choices: [['f16', 'Exact'], ['q8_0', 'Smaller (8-bit)'], ['q4_0', 'Smallest (4-bit)']], help: 'Smaller saves graphics memory and is a little less exact.' },
    { key: 'model.flashAttention', kind: 'choice', label: 'Flash attention', value: settings.flashAttention, choices: [['auto', 'Automatic'], ['on', 'On'], ['off', 'Off']] },
    { key: 'model.threads', kind: 'number', label: 'Processor threads (0: automatic)', min: 0, max: 512, whole: true, value: settings.threads },
    { key: 'model.keepInMemory', kind: 'check', label: 'Stop Windows from moving the model to disk', value: settings.keepInMemory },
    { key: 'model.extra', kind: 'text', label: 'Extra engine options', value: settings.extra, help: 'llama-server options, written as on a command line.' },
  ];
  return [use, { kind: 'heading', label: 'This model', own: true }, ...own.map((item) => ({ ...item, own: true })), { kind: 'heading', label: 'Every model' }];
}

/**
 * What the page sent about the model, checked against the items it was shown.
 * @returns {{ use: string, changes: {key: string, value: any}[], errors: string[] }}   use: another model to switch to; the
 *   settings on the page were then the old model's, so none of them is taken
 */
function readModel(values, items) {
  const out = { use: '', changes: [], errors: [] };
  for (const item of items) {
    const given = item.key && values ? values[item.key] : undefined;
    if (given === undefined || String(given).trim() === String(item.value)) continue;
    const key = item.key.slice('model.'.length);
    const n = Number(String(given).trim().replace(',', '.'));
    if (item.kind === 'check') {
      if (typeof given === 'boolean') out.changes.push({ key, value: given });
    } else if (item.kind === 'choice') {
      if (!item.choices.some(([value]) => value === given)) out.errors.push(`${item.label}: not one of the choices.`);
      else if (key === 'use') out.use = given;
      else out.changes.push({ key, value: /^\d+$/.test(given) ? Number(given) : given });
    } else if (item.kind === 'number') {
      if (String(given).trim() === '' || !Number.isFinite(n) || n < item.min || n > item.max) out.errors.push(`${item.label}: a number from ${item.min} to ${item.max}.`);
      else out.changes.push({ key, value: item.whole ? Math.round(n) : Math.round(n * 100) / 100 });
    } else out.changes.push({ key, value: String(given).trim().slice(0, 2000) });
  }
  return out.use ? { use: out.use, changes: [], errors: [] } : out;
}

/** The form with the current values filled in, for the page. ownItems: what modelItems gave. */
function form(config, languages = [], ownItems = []) {
  return FORM.map((g) => ({
    group: g.group,
    items: [...(g.group === 'Model' ? ownItems : []), ...g.items.map((item) => {
      const raw = config[item.key];
      let value = raw;
      if (item.kind === 'check') value = raw !== false;
      else if (item.kind === 'number') value = Math.round((Number(raw) || 0) / (item.scale || 1));
      else if (item.kind === 'languages') value = Array.isArray(raw) ? raw : ['en'];
      else value = raw == null ? '' : String(raw);
      return { ...item, value, ...(item.kind === 'languages' ? { languages } : {}) };
    })],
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

module.exports = { modelItems, readModel, FORM, SHORTCUTS, form, clean, shortcut };
