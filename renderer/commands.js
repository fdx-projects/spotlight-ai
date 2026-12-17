'use strict';
/* global api, $, el, prompt, busy, state, confirmReq, startTurn, setStatus, renderAnswer, syncBar, newChat, toggleSettings, toggleMail, toggleWatch, closeSheets, turn, syncHome, drawScope */
/* exported commandBadge */
/**
 * Slash commands. Typing "/" in the bar lists them; they act on the app, the built-in engine
 * or LM Studio directly and are never sent to the model.
 */
const palette = $('palette');

const COMMANDS = [
  { name: 'settings', hint: 'Shortcuts, languages, voice, model, search and cards; keys and server', run: () => { finish(); toggleSettings(true); } },
  { name: 'models', hint: 'Choose which model answers', run: showModels },
  { name: 'get', hint: 'Download a model', builtIn: true, run: () => openCommand('/get ') },
  { name: 'tune', hint: 'How the model in use loads: context size, graphics card, memory', builtIn: true, run: () => openCommand('/tune ') },
  { name: 'context', hint: 'Context size for the model in use', run: showContext },
  { name: 'load', hint: 'Load the model in use into memory now', run: loadModel },
  { name: 'eject', hint: 'Unload the model from memory', run: eject },
  { name: 'snip', hint: 'Select an area of the screen to ask about', run: () => { finish(); api.command('snip').then((res) => { if (res && res.text) note('/snip', res.text); }); } },
  { name: 'attach', hint: 'Attach pictures or documents to your next request', run: () => { finish(); api.command('attach'); } },
  { name: 'voice', hint: 'Speak your request instead of typing it', run: () => { finish(); api.voiceStart(); } },
  { name: 'folders', hint: 'Which folders are searched for files', run: showFolders },
  { name: 'memory', hint: 'Open the notes Spotlight remembers about you', run: () => { finish(); api.command('memory').then((res) => { if (res && res.text) note('/memory', res.text); }); } },
  { name: 'glossary', hint: 'Open the words you explained to Spotlight (codes, names, terms)', run: () => { finish(); api.command('glossary').then((res) => { if (res && res.text) note('/glossary', res.text); }); } },
  { name: 'reminders', hint: 'Reminders and timers that are waiting', run: () => showList('/reminders ') },
  { name: 'tasks', hint: 'What your mail asked you to do; Enter ticks one off', run: () => showList('/tasks ') },
  { name: 'clipboard', hint: 'Text you copied recently; Enter copies it again', run: () => showList('/clipboard ') },
  { name: 'mail', hint: 'Mail accounts to watch and calendars to read; what gets a card', run: () => { finish(); toggleMail(true); } },
  { name: 'card', hint: 'Show a sample of the corner card (a made-up mail, summarized)', run: () => { finish(); api.command('card').then((res) => { if (res && res.text) note('/card', res.text); }); } },
  { name: 'watchers', hint: 'Web pages read by themselves; a card when they mention your words', run: () => { finish(); toggleWatch(true); } },
  { name: 'cards', hint: 'The cards of the last week; Enter shows one again', run: () => showList('/cards ') },
  { name: 'backup', hint: 'Save your settings, notes, reminders and tasks to a file', run: () => { finish(); api.command('backup').then((res) => { if (res && res.text) note('/backup', res.text); }); } },
  { name: 'restore', hint: 'Put a backup file in place of what is here; the app starts again', run: () => { finish(); api.command('restore').then((res) => { if (res && res.text) note('/restore', res.text); }); } },
  { name: 'today', hint: 'Your day on a card: calendar, tasks due, reminders, unread mail', run: () => { finish(); api.command('today').then((res) => { if (res && res.text) note('/today', res.text); }); } },
  { name: 'security', hint: 'Look for weak spots of this PC: firewall, updates, open programs, accounts', run: checkSecurity },
  { name: 'fixes', hint: 'What Spotlight can change after a security check, and undo what it changed', run: () => { fixChosen = null; showList('/fixes '); } },
  { name: 'connect', hint: 'Open a terminal on your servers, or connect to another PC of yours', run: () => { farChosen = null; showList('/connect '); } },
  { name: 'clear', hint: 'Start a new conversation', run: () => { finish(); newChat(); } },
  { name: 'engine', hint: 'What runs the model: the built-in engine, its updates, the models folder', run: () => openCommand('/engine ') },
];

let rows = []; // what the list currently shows: { label, hint, tag, run, disabled }
let selected = 0;
let modelInfo = null; // answer to the last "which models are there" question
let contextInfo = null; // answer to the last "what context size is set" question
let folderInfo = null; // answer to the last "which folders are indexed" question
let listInfo = null; // what /reminders or /clipboard shows: { command, at, ...answer }
let listAsking = false;
let fixChosen = null; // the change of /fixes that is shown before it is made
let farChosen = null; // the computer of /connect whose choices are shown
let engineInfo = null; // answer to the last "what about the engine" question
let getInfo = null; // what /get shows: { words, results } for a search, { repo, versions } for one model
let getTimer = null;
let tuneInfo = null; // the settings of the model in use
let tuneNote = ''; // what the last change to them did

const gigabytes = (bytes) => (bytes < 1073741824 ? `${Math.round(bytes / 1048576)} MB` : `${(bytes / 1073741824).toFixed(1)} GB`);
const compact = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} M` : n >= 1e3 ? `${Math.round(n / 1e3)} k` : String(n));
const progressText = (job) => (job.total ? `${gigabytes(job.done)} of ${gigabytes(job.total)} (${Math.floor((job.done / job.total) * 100)}%)` : 'starting…');

const CONTEXT_SIZES = [8192, 16384, 20480, 24576, 32768, 49152, 65536, 131072];

// The settings /tune offers for a model in the built-in engine.
const TUNE = [
  {
    key: 'context', label: 'Context size', hint: 'how much conversation, documents and tool results fit',
    show: (s, info) => (s.context ? `${s.context.toLocaleString()} tokens${info && info.autoContext ? ' (chosen for your card)' : ''}` : 'as large as fits'),
    choices: (info) => [...CONTEXT_SIZES.filter((n) => !info.max || n <= info.max).map((n) => [`${n.toLocaleString()} tokens`, n]), ['As large as fits in memory', 0]],
    typed: /^\d+$/, typedLabel: (v) => `Set to ${Number(v).toLocaleString()} tokens`, typedHelp: 'Or type a number of tokens',
  },
  {
    key: 'gpuLayers', label: 'Graphics card', hint: 'how much of the model runs on the card',
    show: (s) => (s.gpuLayers === 'auto' ? 'automatic' : s.gpuLayers === 0 ? 'processor only' : `${s.gpuLayers} layers`),
    choices: () => [['Automatic: as much as fits', 'auto'], ['Processor only', 0]],
    typed: /^\d+$/, typedLabel: (v) => `${Number(v)} layers on the card`, typedHelp: 'Or type a number of layers',
  },
  {
    key: 'cacheType', label: 'Conversation memory', hint: 'smaller saves graphics memory, a little less exact',
    show: (s) => ({ f16: 'exact', q8_0: 'smaller', q4_0: 'smallest' })[s.cacheType],
    choices: () => [['Exact', 'f16'], ['Smaller (8-bit)', 'q8_0'], ['Smallest (4-bit)', 'q4_0']],
  },
  {
    key: 'flashAttention', label: 'Flash attention', hint: 'a faster way to compute; automatic suits most cards',
    show: (s) => (s.flashAttention === 'auto' ? 'automatic' : s.flashAttention),
    choices: () => [['Automatic', 'auto'], ['On', 'on'], ['Off', 'off']],
  },
  {
    key: 'threads', label: 'Processor threads', hint: 'matters when part of the model runs on the processor',
    show: (s) => (s.threads ? String(s.threads) : 'automatic'),
    choices: () => [['Automatic', 0]],
    typed: /^\d+$/, typedLabel: (v) => `${Number(v)} threads`, typedHelp: 'Or type a number of threads',
  },
  {
    key: 'temperature', label: 'Temperature', hint: 'how freely it words answers; low is steady and best for tools',
    show: (s) => String(s.temperature),
    choices: () => [['0 (always the likeliest word)', 0], ['0.2 (the usual)', 0.2], ['0.5', 0.5], ['0.7', 0.7], ['1', 1]],
    typed: /^[0-2](\.\d{1,2})?$/, typedLabel: (v) => `Set to ${Number(v)}`, typedHelp: 'Or type a number from 0 to 2',
  },
  { key: 'keepInMemory', label: 'Keep in memory', hint: 'stops Windows moving the model to disk', show: (s) => (s.keepInMemory ? 'on' : 'off'), toggle: true },
  { key: 'thinking', label: 'Thinking before answering', hint: 'for models that reason first; off answers sooner', show: (s) => (s.thinking ? 'on' : 'off'), toggle: true },
  { key: 'extra', label: 'Extra engine options', hint: 'llama-server options, as on a command line', show: (s) => s.extra || 'none', free: true },
];

function close() {
  rows = [];
  palette.hidden = true;
  palette.replaceChildren();
  drawScope();
}

/**
 * In the bar a command stands as a badge in front of the field, like a category: "/" as Actions, "/clipboard " as Clipboard.
 * prompt.value keeps the command (everything here reads it), but the field itself holds only what comes after it (instant.js tuck).
 * @returns {{prefix: string, name: string}|null}
 */
function commandBadge() {
  const typed = prompt.value;
  if (!typed.startsWith('/') || document.body.classList.contains('chat')) return null;
  const word = (typed.match(/^\/(\w+)\s/) || [])[1];
  if (!word || !COMMANDS.some((c) => c.name === word.toLowerCase())) return { prefix: '/', name: 'actions' };
  return { prefix: typed.slice(0, word.length + 2), name: word.toLowerCase() };
}

/** Leave command mode: empty the bar and hide the list. */
function finish() {
  prompt.value = '';
  modelInfo = null;
  contextInfo = null;
  folderInfo = null;
  engineInfo = null;
  getInfo = null;
  tuneInfo = null;
  tuneNote = '';
  fixChosen = null;
  farChosen = null;
  if (listInfo && listInfo.command === 'connect') listInfo = null; // looked up anew the next time
  close();
  syncHome();
}

/** Show a command's outcome in the conversation area, without involving the model. */
function note(command, text) {
  startTurn(command);
  renderAnswer({ text, done: true, muted: true }, false);
  syncBar();
}

function draw() {
  palette.replaceChildren(
    ...rows.map((row, i) => {
      const button = el('button', row.full ? 'row full' : 'row'); // full: the label is shown whole, on more lines if need be
      button.disabled = !!row.disabled;
      if (row.strong) button.classList.add('strong'); // information that has to be read
      button.setAttribute('aria-selected', String(i === selected && !row.disabled));
      button.append(el('span', 'label', row.label));
      if (row.hint) button.append(el('span', 'hint', row.hint));
      if (row.tag) button.append(el('span', 'tag', row.tag));
      button.addEventListener('click', () => { if (row.run) row.run(); });
      return button;
    })
  );
  palette.hidden = rows.length === 0;
  drawScope();
  palette.querySelector("[aria-selected='true']")?.scrollIntoView({ block: 'nearest' });
}

/** Rebuild the list from what is typed. */
function update() {
  const typed = prompt.value;
  if (!typed.startsWith('/') || busy) return close();
  closeSheets();
  const models = typed.match(/^\/models(?:\s+(.*))?$/i);
  if (models) {
    if (!modelInfo) {
      rows = [{ label: 'Looking for models…', disabled: true }];
      api.command('models').then((info) => {
        modelInfo = info;
        if (/^\/models(\s|$)/i.test(prompt.value)) update();
      });
    } else {
      const filter = (models[1] || '').trim().toLowerCase();
      rows = modelInfo.models
        .filter((id) => id.toLowerCase().includes(filter))
        .map((id) => ({
          label: id,
          tag: [
            id === modelInfo.current ? 'in use' : '',
            modelInfo.loaded.includes(id) ? 'in memory' : '',
            modelInfo.info[id] && modelInfo.info[id].context ? `${Math.round(modelInfo.info[id].context / 1024)}k context` : '',
            modelInfo.info[id] && modelInfo.info[id].trainedForToolUse === false ? 'not trained for tools' : '',
          ].filter(Boolean).join(' · '),
          run: () => useModel(id),
        }));
      if (!rows.length) rows = [{ label: modelInfo.models.length ? 'No model matches' : modelInfo.builtIn ? 'No models yet' : 'No models found. Is LM Studio running?', disabled: true }];
      const current = rows.findIndex((r) => r.label === modelInfo.current);
      if (selected >= rows.length || (filter === '' && current >= 0 && selected === 0)) selected = Math.max(0, current);
      if (modelInfo.builtIn && !filter) {
        if (!modelInfo.engineInstalled) rows.push({ label: 'Set up the engine…', hint: 'It is not installed yet', run: () => openCommand('/engine ') });
        rows.push({ label: 'Download a model…', hint: 'Search Hugging Face', run: () => openCommand('/get ') });
        if (!modelInfo.models.length) selected = rows.length - (modelInfo.engineInstalled ? 1 : 2);
      }
    }
  } else if (/^\/folders(\s|$)/i.test(typed)) {
    const change = (arg) => async () => {
      rows = [{ label: arg.add ? 'Choose a folder in the window that opened…' : 'Updating the index…', disabled: true }];
      draw();
      folderInfo = await api.command('folders', arg);
      prompt.focus();
      if (/^\/folders(\s|$)/i.test(prompt.value)) update();
    };
    if (!folderInfo) {
      rows = [{ label: 'Looking at the folders…', disabled: true }];
      api.command('folders').then((info) => {
        folderInfo = info;
        if (/^\/folders(\s|$)/i.test(prompt.value)) update();
      });
    } else {
      rows = [
        { label: `${folderInfo.total.toLocaleString()} files and folders are indexed`, hint: folderInfo.message || 'Enter on a folder removes it', disabled: true },
        ...(folderInfo.text ? [{
          label: `The text of ${folderInfo.text.readable.toLocaleString()} documents can be searched`,
          hint: folderInfo.text.working && folderInfo.text.todo ? `reading ${folderInfo.text.done.toLocaleString()} of ${folderInfo.text.todo.toLocaleString()} now` : `${folderInfo.text.files.toLocaleString()} documents found`,
          disabled: true,
        }] : []),
        { label: 'Add a folder…', hint: 'Opens a folder window', run: change({ add: true }) },
        ...folderInfo.roots.map((root) => ({
          label: root.path,
          tag: root.missing ? `${root.kind} · not found right now` : `${root.kind} · ${root.count.toLocaleString()}`,
          run: change({ remove: root.path }),
        })),
        ...folderInfo.removed.map((folder) => ({ label: folder, tag: 'removed · Enter puts it back', run: change({ restore: folder }) })),
      ];
      if (selected === 0) selected = 1; // the first row is information, not a choice
    }
  } else if (/^\/(reminders|clipboard|tasks|cards|fixes|connect)(\s|$)/i.test(typed)) {
    const command = typed.match(/^\/(\w+)/)[1].toLowerCase();
    const still = () => new RegExp(`^/${command}(\\s|$)`, 'i').test(prompt.value);
    const ask = (arg) => { listAsking = true; return api.command(command, arg).then((info) => { listAsking = false; listInfo = { command, at: Date.now(), ...info }; if (still()) update(); }); };
    if (!listInfo || listInfo.command !== command) {
      rows = [{ label: command === 'fixes' ? 'Checking this PC…' : 'Looking…', hint: command === 'fixes' ? 'This takes about ten seconds' : '', disabled: true }];
      if (!listAsking) ask();
      return draw();
    }
    if (command !== 'fixes' && command !== 'connect' && Date.now() - listInfo.at > 4000 && !listAsking) ask(); // what is shown may be from an earlier look: refresh it behind the list
    if (command === 'fixes') {
      rows = fixRows(ask);
      if (rows[selected] && rows[selected].disabled) selected = Math.max(0, rows.findIndex((r) => !r.disabled));
    } else if (command === 'connect') {
      rows = connectRows(ask, typed.replace(/^\/connect\s*/i, '').trim());
      if (rows[selected] && rows[selected].disabled) selected = Math.max(0, rows.findIndex((r) => !r.disabled));
    } else if (command === 'tasks') {
      const typedTask = typed.replace(/^\/tasks\s*/i, '').trim();
      const count = listInfo.items.length;
      rows = [
        ...(typedTask ? [{ label: `Add: ${typedTask}`, full: true, tag: 'Enter adds it', run: () => { prompt.value = '/tasks '; return ask({ add: typedTask }); } }] : []),
        { label: count ? `${count} to do` : 'Nothing to do', hint: listInfo.message || (count ? 'Enter on one ticks it off · type after /tasks to add one' : listInfo.fromMail ? 'Tasks from your mail appear here · type after /tasks to add one' : 'Type after /tasks to add one'), disabled: true },
        ...listInfo.items.map((t) => ({ label: t.text, full: true, tag: [t.due, t.from].filter(Boolean).join(' · '), run: () => ask({ done: t.id }) })),
      ];
      if (rows[selected] && rows[selected].disabled && rows.length > selected + 1) selected += 1;
    } else if (command === 'cards') {
      rows = listInfo.items.length
        ? [{ label: `${listInfo.items.length} card${listInfo.items.length === 1 ? '' : 's'} from the last week`, hint: listInfo.message || 'Enter shows one again at the top right', disabled: true },
          ...listInfo.items.map((c) => ({ label: c.title, full: true, tag: [c.from, c.age].filter(Boolean).join(' · '), run: () => ask({ show: c.id }) }))]
        : [{ label: 'No cards yet', hint: 'Cards for new mail, meetings and tasks are kept here for a week', disabled: true }];
      if (selected === 0 && rows.length > 1) selected = 1;
    } else if (command === 'reminders') {
      rows = listInfo.items.length
        ? [{ label: `${listInfo.items.length} waiting`, hint: listInfo.message || 'Enter on one cancels it', disabled: true },
          ...listInfo.items.map((r) => ({ label: r.text, tag: r.when, run: () => ask({ cancel: r.id }) }))]
        : [{ label: 'No reminders or timers are waiting', hint: listInfo.message || 'Type "timer 10 min", or ask: remind me at 15:00 to call back', disabled: true }];
      if (selected === 0 && rows.length > 1) selected = 1;
    } else if (listInfo.off) {
      rows = [{ label: 'Clipboard history is turned off', hint: 'the clipboardHistory setting', disabled: true }];
    } else {
      rows = listInfo.items.length
        ? [{ label: 'Copied recently', hint: 'Enter copies it again · kept only while the app runs', disabled: true },
          ...listInfo.items.map((c) => ({ label: c.text, tag: `${c.age}${c.length > 140 ? ` · ${c.length.toLocaleString()} characters` : ''}`, run: async () => { const res = await api.command('clipboard', { copy: c.index }); finish(); if (res && res.text) note('/clipboard', res.text); } }))]
        : [{ label: 'Nothing copied since Spotlight started', hint: 'Text you copy from now on appears here', disabled: true }];
      if (selected === 0 && rows.length > 1) selected = 1;
    }
  } else if (/^\/engine(\s|$)/i.test(typed)) {
    const act = (arg, waiting) => async () => {
      rows = [{ label: waiting || 'Working…', disabled: true }];
      draw();
      engineInfo = await api.command('engine', arg);
      prompt.focus();
      if (/^\/engine(\s|$)/i.test(prompt.value)) update();
    };
    if (!engineInfo) {
      rows = [{ label: 'Looking at the engine…', disabled: true }];
      api.command('engine').then((info) => {
        engineInfo = info;
        if (/^\/engine(\s|$)/i.test(prompt.value)) update();
      });
    } else if (engineInfo.text) {
      rows = [{ label: engineInfo.text, disabled: true }];
    } else {
      const info = engineInfo;
      const kind = (id) => (info.variants.find((v) => v.id === id) || { label: id }).label;
      rows = [];
      if (info.message) rows.push({ label: info.message, disabled: true });
      if (!info.builtIn) {
        rows.push({ label: 'The model runs on another server', hint: info.server, disabled: true });
        rows.push({ label: 'Use the built-in engine', hint: 'Runs the model inside this app; no other program needed', run: act({ mode: 'builtin' }) });
      } else {
        if (info.job) {
          rows.push({ label: `Downloading ${info.job.name}`, hint: progressText(info.job), disabled: true });
          rows.push({ label: 'Cancel the download', hint: 'It can be continued later', run: act({ cancel: true }) });
        }
        rows.push({
          label: info.installed ? `Engine: llama.cpp ${info.installed.tag}` : 'The engine is not installed yet',
          hint: info.installed ? info.installed.label : info.card ? `${info.card.name}, ${Math.round(info.card.memoryMB / 1024)} GB` : 'No NVIDIA graphics card found',
          disabled: true,
        });
        if (!info.job) {
          if (!info.installed) rows.push({ label: 'Download the engine', hint: kind(info.variant), run: act({ install: true }, 'Starting the download…') });
          else if (info.update && info.update.error) rows.push({ label: info.update.error, disabled: true });
          else if (info.update && info.update.newer) rows.push({ label: `Update to llama.cpp ${info.update.latest}`, hint: `${Math.round(info.update.size / 1048576)} MB`, run: act({ install: true }, 'Starting the download…') });
          else if (info.update) rows.push({ label: 'The engine is up to date', disabled: true });
          else rows.push({ label: 'Check for a newer engine', run: act({ check: true }, 'Asking GitHub…') });
        }
        rows.push({ label: 'Models folder', hint: info.modelsFolder, tag: `${info.models} model${info.models === 1 ? '' : 's'} · Enter changes it`, run: act({ folder: true }, 'Choose a folder in the window that opened…') });
        for (const v of info.variants) {
          const current = v.id === (info.installed ? info.installed.variant : info.variant);
          rows.push({ label: `Engine for: ${v.label}`, tag: current ? 'in use' : info.job ? '' : 'Enter downloads it', disabled: current || !!info.job, run: act({ variant: v.id }, 'Starting the download…') });
        }
        rows.push({ label: 'Use another server instead', hint: 'LM Studio or any OpenAI-compatible server', run: act({ mode: 'external' }) });
      }
      while (rows[selected] && rows[selected].disabled && selected < rows.length - 1) selected++;
    }
  } else if (/^\/get(\s|$)/i.test(typed)) {
    const words = typed.replace(/^\/get\s*/i, '').trim();
    const job = typeof state === 'object' && state.job;
    const head = job ? [{ label: `Downloading ${job.name}`, hint: progressText(job), disabled: true }] : [];
    if (getInfo && getInfo.repo && words === getInfo.repo) {
      // the downloadable versions of one model
      if (getInfo.error) rows = [...head, { label: getInfo.error, disabled: true }];
      else if (!getInfo.versions) rows = [...head, { label: 'Looking at its files…', disabled: true }];
      else {
        const fit = { fits: 'fits your graphics card', tight: 'a tight fit on your card', large: 'larger than your card: slow' };
        rows = [
          ...head,
          { label: getInfo.repo, full: true, hint: `${getInfo.versions.length} version${getInfo.versions.length === 1 ? '' : 's'}${getInfo.picturePart ? ' · can see pictures' : ''}`, disabled: true },
          ...getInfo.versions.map((v) => ({
            label: v.quant || v.name,
            hint: gigabytes(v.size + getInfo.picturePart),
            tag: v.have ? 'already downloaded' : fit[v.fit] || '',
            disabled: v.have || !!job,
            run: async () => { const repo = getInfo.repo; finish(); note('/get', (await api.command('get', { download: { repo, name: v.name } })).text); },
          })),
        ];
        if (!getInfo.versions.length) rows.push({ label: 'This model has no files the engine can run', disabled: true });
        // start on the largest version that fits, else the smallest
        if (selected === 0) {
          const best = [...getInfo.versions].reverse().find((v) => v.fit === 'fits' && !v.have) || getInfo.versions.find((v) => !v.have);
          selected = Math.max(0, rows.findIndex((r) => best && r.label === (best.quant || best.name)));
        }
      }
    } else {
      if (!getInfo || getInfo.repo || getInfo.words !== words) {
        getInfo = { words, results: null };
        clearTimeout(getTimer);
        getTimer = setTimeout(async () => {
          const answer = await api.command('get', { search: words });
          if (getInfo && getInfo.words === words && !getInfo.repo) {
            getInfo = { words, results: answer.results || [], error: answer.error };
            if (/^\/get(\s|$)/i.test(prompt.value)) update();
          }
        }, words ? 350 : 0);
      }
      const openRepo = (repo) => async () => {
        getInfo = { repo };
        prompt.value = `/get ${repo}`;
        selected = 0;
        update();
        const answer = await api.command('get', { repo });
        if (getInfo && getInfo.repo === repo) {
          getInfo = { repo, ...answer };
          if (/^\/get(\s|$)/i.test(prompt.value)) update();
        }
      };
      if (getInfo.error) rows = [...head, { label: getInfo.error, disabled: true }];
      else if (!getInfo.results) rows = [...head, { label: words ? 'Searching Hugging Face…' : 'Looking for models…', disabled: true }];
      else {
        rows = [
          ...head,
          { label: words ? `Models matching "${words}"` : 'Models to start with', hint: words ? 'from Hugging Face, most downloaded first' : 'type a name to search Hugging Face', disabled: true },
          ...getInfo.results.map((m) => ({ label: m.repo, full: true, tag: `${compact(m.downloads)} downloads`, run: openRepo(m.repo) })),
        ];
        if (!getInfo.results.length) rows.push({ label: 'Nothing found', disabled: true });
      }
      while (rows[selected] && rows[selected].disabled && selected < rows.length - 1) selected++;
    }
  } else if (/^\/tune(\s|$)/i.test(typed)) {
    const rest = typed.replace(/^\/tune\s*/i, '');
    const key = (rest.match(/^(\w+)/) || [])[1];
    const value = rest.replace(/^\w+\s*/, '');
    const setting = TUNE.find((t) => t.key.toLowerCase() === String(key || '').toLowerCase());
    const save = (change) => async () => {
      rows = [{ label: 'Saving…', disabled: true }];
      draw();
      const answer = await api.command('tune', change);
      tuneInfo = null;
      tuneNote = answer.text || '';
      prompt.value = '/tune ';
      selected = 0;
      update();
    };
    if (!tuneInfo) {
      rows = [{ label: 'Checking…', disabled: true }];
      api.command('tune').then((info) => {
        tuneInfo = info;
        if (/^\/tune(\s|$)/i.test(prompt.value)) update();
      });
    } else if (tuneInfo.text) {
      rows = [{ label: tuneInfo.text, disabled: true }];
    } else if (setting && !setting.toggle) {
      const s = tuneInfo.settings;
      rows = [{ label: setting.label, hint: `now: ${setting.show(s, tuneInfo)}${setting.hint ? ` · ${setting.hint}` : ''}`, disabled: true }];
      if (setting.free) {
        rows.push({ label: value.trim() ? `Use: ${value.trim()}` : 'Type the options after "/tune extra", then press Enter', disabled: !value.trim(), run: save({ key: setting.key, value: value.trim() }) });
        if (s.extra) rows.push({ label: 'Remove the extra options', run: save({ key: setting.key, value: '' }) });
      } else {
        if (setting.typed && setting.typed.test(value.trim())) rows.push({ label: setting.typedLabel(value.trim()), run: save({ key: setting.key, value: Number(value.trim()) }) });
        for (const [label, choice] of setting.choices(tuneInfo)) rows.push({ label, tag: String(s[setting.key]) === String(choice) ? 'current' : '', run: save({ key: setting.key, value: choice }) });
        if (setting.typed) rows.push({ label: setting.typedHelp, disabled: true });
      }
      if (selected === 0) selected = 1;
    } else {
      const s = tuneInfo.settings;
      rows = [
        { label: tuneInfo.model, hint: tuneNote || `${gigabytes(tuneInfo.sizeBytes)}${tuneInfo.card ? ` · ${tuneInfo.card.name}, ${Math.round(tuneInfo.card.memoryMB / 1024)} GB` : ''}`, disabled: true },
        ...TUNE.map((t) => ({
          label: t.label,
          hint: t.hint,
          tag: t.show(s, tuneInfo),
          run: t.toggle ? save({ key: t.key, value: !s[t.key] }) : () => { prompt.value = `/tune ${t.key} `; selected = 0; update(); },
        })),
        { label: 'Back to the usual settings', run: save({ reset: true }) },
      ];
      if (selected === 0) selected = 1;
    }
  } else if (/^\/context(\s|$)/i.test(typed)) {
    const wanted = typed.replace(/^\/context\s*/i, '').trim().toLowerCase();
    if (!contextInfo) {
      rows = [{ label: 'Checking…', disabled: true }];
      api.command('context').then((info) => {
        contextInfo = info;
        if (/^\/context(\s|$)/i.test(prompt.value)) update();
      });
    } else if (contextInfo.text) {
      rows = [{ label: contextInfo.text, disabled: true }];
    } else {
      const { model, current, max } = contextInfo;
      const set = (size) => async () => { finish(); note('/context', (await api.command('context', size)).text); };
      const own = contextInfo.builtIn ? 'as large as fits in memory' : "LM Studio's own setting";
      const now = current ? `${current.toLocaleString()} tokens` : own;
      rows = [{ label: model, hint: `now: ${now}${max ? `, supports up to ${max.toLocaleString()}` : ''}`, disabled: true }];
      if (/^\d+$/.test(wanted)) {
        rows.push({ label: `Set to ${Number(wanted).toLocaleString()} tokens`, run: set(Number(wanted)) });
      } else {
        for (const size of CONTEXT_SIZES) {
          if (!max || size <= max) rows.push({ label: `${size.toLocaleString()} tokens`, tag: size === current ? 'current' : '', run: set(size) });
        }
        rows.push({ label: contextInfo.builtIn ? 'As large as fits in memory' : "Use LM Studio's own setting", tag: current ? '' : 'current', run: set(0) });
      }
      if (selected === 0) selected = 1; // the first row is information, not a choice
    }
  } else {
    const word = typed.trim().toLowerCase();
    rows = COMMANDS.filter((c) => ('/' + c.name).startsWith(word) && (!c.builtIn || state.builtIn)).map((c) => ({ label: '/' + c.name, hint: c.hint, run: c.run }));
    if (!rows.length) rows = [{ label: 'No such command', hint: 'Type / to see the list', disabled: true }];
  }
  selected = Math.min(selected, rows.length - 1);
  draw();
}

/** /fixes: the list of changes, or the one that was chosen, shown in full before it is made. */
function fixRows(ask) {
  if (listInfo.error) return [{ label: listInfo.error, full: true, disabled: true }];
  if (listInfo.elevated) return [{ label: 'Spotlight is running as administrator and changes nothing', hint: 'Start it normally to use this', disabled: true }];
  const back = { label: 'Back', run: () => { fixChosen = null; selected = 0; update(); } };
  if (fixChosen) {
    const f = fixChosen;
    return [
      { label: f.title, full: true, disabled: true },
      { label: `${f.detail}.`, full: true, disabled: true },
      { label: f.note, full: true, disabled: true },
      back, // first, so that Enter pressed twice changes nothing
      {
        label: f.undo ? 'Undo it' : 'Make this change', hint: f.asks ? 'Windows asks for administrator permission next' : 'Only for your account',
        run: () => {
          rows = [{ label: f.asks ? 'Waiting for your answer in the Windows prompt…' : 'Changing…', disabled: true }];
          draw();
          fixChosen = null;
          selected = 0;
          ask({ run: f.index }).then(() => prompt.focus());
        },
      },
    ];
  }
  const choose = (f) => ({ label: f.title, full: true, tag: f.undo ? 'made by Spotlight' : '', run: () => { fixChosen = f; selected = 0; update(); } });
  const can = listInfo.items.filter((f) => !f.undo);
  const made = listInfo.items.filter((f) => f.undo);
  return [
    ...(listInfo.message ? [{ label: listInfo.message, full: true, disabled: true }] : []),
    { label: can.length ? `${can.length} change${can.length === 1 ? '' : 's'} Spotlight can make` : 'No change to offer', hint: can.length ? 'Enter shows what it does; nothing changes yet' : 'Type /security for the whole check', disabled: true },
    ...can.map(choose),
    ...made.map(choose),
  ];
}

/** /connect: the computers that were added, one of them, or a new one whose fingerprint the user compares. */
function connectRows(ask, typed) {
  if (listInfo.error) return [{ label: listInfo.error, full: true, disabled: true }];
  const act = (arg, waiting) => () => {
    rows = [{ label: waiting, disabled: true }];
    draw();
    farChosen = null;
    selected = 0;
    prompt.value = '/connect ';
    ask(arg).then(() => prompt.focus());
  };
  const words = typed.toLowerCase().split(/\s+/).filter(Boolean);
  const fits = (c) => words.every((w) => `${c.name} ${c.where}`.toLowerCase().includes(w));
  const computers = listInfo.items.filter(fits).map((c) => ({ label: c.name, tag: c.where, run: () => { farChosen = c; selected = 0; prompt.value = '/connect '; update(); } }));
  const servers = listInfo.servers.filter(fits).map((s) => ({ label: s.name, tag: s.where, run: act({ id: s.id }, 'Opening a window…') }));
  if (typed) {
    if (computers.length || servers.length) return [...computers, ...servers];
    return /^[^@\s][^@]*@\S+/.test(typed)
      ? [{ label: `Connect to ${typed}`, full: true, hint: 'Shows its fingerprint first; nothing is added yet', run: act({ look: typed }, 'Asking that computer…') }]
      : [{ label: 'No computer or server of that name', hint: 'To add a PC, type it as account@address', disabled: true }];
  }
  const p = listInfo.pending;
  if (p) {
    return [
      { label: `${p.name} answered. Compare this with the fingerprint its setup file shows:`, full: true, disabled: true },
      { label: p.fingerprint, full: true, strong: true, disabled: true },
      { label: 'They must be exactly the same. If not, another computer may be answering in its place.', full: true, disabled: true },
      { label: 'Not the same, or not sure', hint: 'Nothing is added', run: () => { listInfo.pending = null; selected = 0; update(); } }, // first, so that Enter pressed twice adds nothing
      { label: 'Exactly the same: add it', hint: `${p.user}@${p.host}`, run: act({ trust: p.fingerprint }, 'Connecting…') },
    ];
  }
  if (farChosen) {
    const c = farChosen;
    return [
      { label: c.name, hint: c.where, disabled: true },
      { label: 'Open a terminal', hint: 'A window with a session on that computer', run: act({ id: c.id, action: 'terminal' }, 'Connecting…') },
      { label: 'Open its desktop', hint: 'Remote Desktop, through the encrypted connection', run: act({ id: c.id, action: 'desktop' }, 'Connecting…') },
      { label: 'Check the connection', run: act({ id: c.id, action: 'test' }, 'Connecting…') },
      { label: 'Back', run: () => { farChosen = null; selected = 0; update(); } },
      { label: 'Remove it', hint: 'Only from this list', run: act({ id: c.id, action: 'remove' }, 'Removing…') },
    ];
  }
  const count = listInfo.items.length;
  return [
    ...(listInfo.message ? [{ label: listInfo.message, full: true, disabled: true }] : []),
    ...(count || !servers.length ? [{ label: count ? `${count} computer${count === 1 ? '' : 's'} added` : 'No computer added yet', hint: count ? 'Enter shows what you can open' : 'Make the setup file, then run it on the other PC', disabled: true }] : []),
    ...computers,
    ...(servers.length ? [{ label: `${servers.length} server${servers.length === 1 ? '' : 's'} from your SSH settings`, hint: 'Type part of a name to find it', disabled: true }, ...servers] : []),
    { label: 'Make the setup file for another PC…', hint: `${listInfo.addresses.length ? 'It lets in this PC only' : 'No network now'}`, run: act({ setup: true }, 'Choose where to save it…') },
    { label: 'After running it there, type /connect account@address here', full: true, disabled: true },
  ];
}

/** Put a command in the bar and show its list. */
function openCommand(text) {
  prompt.value = text;
  engineInfo = null;
  getInfo = null;
  tuneInfo = null;
  tuneNote = '';
  selected = 0;
  prompt.focus();
  update();
}

/** A download moved on: redraw the lists that show it. */
function engineJobChanged(job) {
  if (engineInfo && !engineInfo.text) engineInfo.job = job;
  if (/^\/(engine|get)(\s|$)/i.test(prompt.value) && !palette.hidden) {
    if (!job) engineInfo = null; // finished: ask again what is installed
    update();
  }
}

function showModels() {
  prompt.value = '/models ';
  modelInfo = null;
  selected = 0;
  prompt.focus();
  update();
}

function showList(command) {
  prompt.value = command;
  listInfo = null;
  selected = 0;
  prompt.focus();
  update();
}

function showFolders() {
  prompt.value = '/folders ';
  folderInfo = null;
  selected = 0;
  prompt.focus();
  update();
}

function showContext() {
  prompt.value = '/context ';
  contextInfo = null;
  selected = 0;
  prompt.focus();
  update();
}

async function useModel(id) {
  finish();
  const result = await api.command('use', id);
  note('/models', result.text);
}

async function loadModel() {
  finish();
  startTurn('/load');
  setStatus('Loading the model…', true);
  const result = await api.command('load');
  renderAnswer({ text: result.text, done: true, muted: true }, false);
  syncBar();
}

async function checkSecurity() {
  finish();
  startTurn('/security');
  setStatus('Checking this PC…', true);
  const result = await api.command('security');
  renderAnswer({ text: result.text, done: true }, false);
  syncBar();
}

async function eject() {
  finish();
  startTurn('/eject');
  setStatus('Unloading…', true);
  const result = await api.command('eject');
  renderAnswer({ text: result.text, done: true, muted: true }, false);
  syncBar();
}

prompt.addEventListener('input', () => { selected = 0; update(); });

// Runs before the bar's own key handling, and keeps command keys away from it.
document.addEventListener('keydown', (e) => {
  if (confirmReq || document.activeElement !== prompt || !prompt.value.startsWith('/')) return;
  const usable = rows.filter((r) => !r.disabled).length > 0;
  const stop = () => { e.preventDefault(); e.stopPropagation(); };
  const badge = commandBadge();
  if (badge && e.key === 'Backspace' && prompt.value === badge.prefix) { stop(); finish(); return; } // nothing typed after the badge: it goes
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    stop();
    if (!usable) return;
    do { selected = (selected + (e.key === 'ArrowDown' ? 1 : rows.length - 1)) % rows.length; } while (rows[selected].disabled); // skip information rows
    draw();
  } else if (e.key === 'Tab') {
    stop();
    if (usable && rows[selected].label.startsWith('/')) { prompt.value = rows[selected].label + (['/models', '/context', '/folders', '/engine', '/get', '/tune', '/reminders', '/clipboard', '/tasks', '/cards', '/connect'].includes(rows[selected].label) ? ' ' : ''); update(); }
  } else if (e.key === 'Enter') {
    stop(); // a line starting with "/" is never sent to the model
    if (usable && rows[selected] && rows[selected].run) rows[selected].run();
  } else if (e.key === 'Escape') {
    stop(); // first Esc leaves command mode; the next one closes the bar as usual
    finish();
  }
}, true);
