'use strict';
const test = require('node:test');
const assert = require('node:assert');
const settings = require('../src/settings');

test('shortcuts: one key with Ctrl, Alt or the Windows key, written the way Electron wants', () => {
  const s = settings.shortcut;
  assert.strictEqual(s('alt+`'), 'Alt+`');
  assert.strictEqual(s('shift + ctrl + k'), 'Ctrl+Shift+K');
  assert.strictEqual(s('Control+Alt+F5'), 'Ctrl+Alt+F5');
  assert.strictEqual(s('F9'), 'F9');
  assert.strictEqual(s('Alt+space'), null); // the window menu
  assert.strictEqual(s('Ctrl+Space'), 'Ctrl+Space');
  assert.strictEqual(s('Ctrl++'), 'Ctrl+Plus');
  for (const no of ['', 'K', 'Shift+K', 'Ctrl', 'Ctrl+Alt', 'Ctrl+K+L', 'Ctrl+C', 'Alt+F4', 'Alt+Tab', 'Super+L', 'Ctrl+F25', 'Ctrl+Hello', 'Alt+']) assert.strictEqual(s(no), null, no);
});

test('settings from the panel: only what is in the form, only values that fit', () => {
  const config = { hotkey: 'Alt+`', toolbarHotkey: 'Alt+S', snipHotkey: 'Alt+A', voiceHotkey: 'Alt+V' };
  const langs = ['en', 'hr', 'de'];
  let r = settings.clean({ voiceAutoSend: false, toolbarTrigger: 'copy', modelIdleSeconds: '30', maxSteps: 25, briefingTime: '7:30', languages: ['HR', 'en', 'xx', 'hr'], calendarLeadMinutes: '15' }, config, langs);
  assert.deepStrictEqual(r, { changes: { voiceAutoSend: false, toolbarTrigger: 'copy', modelIdleSeconds: 1800, maxSteps: 25, briefingTime: '07:30', languages: ['hr', 'en'], calendarLeadMinutes: 15 }, errors: [] });
  // keys outside the form never get through, whatever the page sends
  r = settings.clean({ apiKeyEnc: 'x', mailAccounts: [], baseUrl: 'http://evil.example', model: 'm', microsoftClientId: 'x', excludedFolders: [], engine: 'external' }, config, langs);
  assert.deepStrictEqual(r, { changes: {}, errors: [] });
  // values that do not fit are said, and nothing of them is kept
  r = settings.clean({ toolbarTrigger: 'always', maxSteps: 500, modelIdleSeconds: 'soon', briefingTime: '25:00', languages: ['xx'], hotkey: 'K', voiceAutoSend: 'yes' }, config, langs);
  assert.deepStrictEqual(r.changes, {});
  assert.strictEqual(r.errors.length, 6);
  // an empty time means no card; an empty shortcut only where the feature can go without one
  r = settings.clean({ briefingTime: '', snipHotkey: '', voiceHotkey: ' ', hotkey: '', toolbarHotkey: '' }, config, langs);
  assert.deepStrictEqual(r.changes, { briefingTime: '', snipHotkey: '', voiceHotkey: '' });
  assert.strictEqual(r.errors.length, 2);
});

test('settings from the panel: two of the app\'s shortcuts cannot be the same keys', () => {
  const config = { hotkey: 'Alt+`', toolbarHotkey: 'Alt+S', snipHotkey: 'Alt+A', voiceHotkey: 'Alt+V' };
  let r = settings.clean({ snipHotkey: 'alt+s' }, config);
  assert.deepStrictEqual(r.changes, {});
  assert.match(r.errors[0], /Alt\+S is set for both/);
  r = settings.clean({ snipHotkey: 'Alt+S', toolbarHotkey: 'Alt+A' }, config); // swapped: fine
  assert.deepStrictEqual(r, { changes: { snipHotkey: 'Alt+S', toolbarHotkey: 'Alt+A' }, errors: [] });
  r = settings.clean({ maxSteps: 10 }, { ...config, snipHotkey: 'Alt+S' }); // an old clash in the file does not block other settings
  assert.deepStrictEqual(r, { changes: { maxSteps: 10 }, errors: [] });
});

test('the form: every setting once, with the value the panel shows', () => {
  const keys = settings.FORM.flatMap((g) => g.items.map((i) => i.key));
  assert.strictEqual(new Set(keys).size, keys.length);
  const flat = Object.fromEntries(settings.form({ modelIdleSeconds: 3600, contentSearch: false, briefingTime: '08:00', languages: ['en', 'hr'] }, [{ code: 'en', name: 'English' }]).flatMap((g) => g.items).map((i) => [i.key, i]));
  assert.strictEqual(flat.modelIdleSeconds.value, 60); // shown in minutes
  assert.strictEqual(flat.contentSearch.value, false);
  assert.strictEqual(flat.clipboardHistory.value, true); // not in the file yet: on
  assert.strictEqual(flat.briefingTime.value, '08:00');
  assert.deepStrictEqual(flat.languages.value, ['en', 'hr']);
  assert.deepStrictEqual(flat.languages.languages, [{ code: 'en', name: 'English' }]);
});

test('backup: holds settings, notes, reminders and tasks, and never a password, key or sign-in', () => {
  const backup = require('../src/backup');
  const config = {
    hotkey: 'Alt+K', languages: ['en', 'de'], apiKeyEnc: 'SECRET1', searchKeyEnc: 'SECRET2', engineVariant: 'cuda13', workFolders: ['D:\\Work', 'E:\\Gone'], modelsFolder: 'E:\\Models',
    mailAccounts: [{ id: 'a1', address: 'me@example.org', host: 'mail.example.org', passEnc: 'SECRET3' }, { id: 'a2', kind: 'microsoft', address: 'me@outlook.example', tokenEnc: 'SECRET4', write: true, label: 'private' }],
    calendars: [{ id: 'c1', name: 'Family', urlEnc: 'SECRET5', calendar: 'meetings' }, { id: 'c2', name: 'Club', urlEnc: 'SECRET6', calendar: 'all' }],
  };
  const text = backup.pack({ config, notes: '- likes short answers\n- works at Example Ltd\n', reminders: [{ id: 1, text: 'call Sam' }], tasks: { next: 3, tasks: [{ id: 1 }, { id: 2 }] }, appVersion: '1.3.0', now: new Date('2026-12-14T10:00:00Z') });
  assert.ok(!/SECRET/.test(text));
  assert.ok(!/cuda13/.test(text)); // which engine build suits is this PC's business
  const back = backup.unpack(text);
  assert.strictEqual(back.made.toISOString(), '2026-12-14T10:00:00.000Z');
  assert.strictEqual(backup.describe(back), 'settings, 2 notes, 1 reminder and 2 tasks');
  assert.deepStrictEqual(back.settings.mailAccounts[1], { id: 'a2', kind: 'microsoft', address: 'me@outlook.example', write: true, label: 'private' });

  // Restored on a PC that holds one of the accounts under another id, and one folder
  const defaults = { hotkey: 'Alt+`', languages: ['en'], workFolders: [], modelsFolder: '', mailAccounts: [], calendars: [], maxSteps: 20, apiKeyEnc: '', searchKeyEnc: '', engineVariant: '' };
  const here = { ...defaults, calendars: [{ id: 'k1', name: 'family', urlEnc: 'MINE4', calendar: 'all' }], apiKeyEnc: 'MINE1', engineVariant: 'vulkan', maxSteps: 30, mailAccounts: [{ id: 'x9', kind: 'microsoft', address: 'ME@outlook.example', tokenEnc: 'MINE2' }, { id: 'x7', address: 'new@example.org', passEnc: 'MINE3' }] };
  const r = backup.merge({ ...back.settings, maxSteps: 'many', unknownSetting: 1, apiKeyEnc: 'FORGED', mailAccounts: [...back.settings.mailAccounts, { address: 'forged@example.org', passEnc: 'FORGED' }] }, here, defaults, (f) => f === 'D:\\Work');
  assert.strictEqual(r.config.hotkey, 'Alt+K');
  assert.deepStrictEqual(r.config.languages, ['en', 'de']);
  assert.strictEqual(r.config.maxSteps, 30); // a value of the wrong kind is not taken
  assert.ok(!('unknownSetting' in r.config));
  assert.deepStrictEqual([r.config.apiKeyEnc, r.config.engineVariant], ['MINE1', 'vulkan']); // this PC's own
  assert.deepStrictEqual(r.config.workFolders, ['D:\\Work']);
  assert.strictEqual(r.config.modelsFolder, '');
  assert.deepStrictEqual(r.missing, ['E:\\Models', 'E:\\Gone']);
  // the account this PC is signed in to keeps its sign-in (and does not gain write permission it has not got); a newer one stays
  assert.deepStrictEqual(r.config.mailAccounts, [{ id: 'x9', kind: 'microsoft', address: 'me@outlook.example', label: 'private', tokenEnc: 'MINE2' }, { id: 'x7', address: 'new@example.org', passEnc: 'MINE3' }]);
  assert.deepStrictEqual(r.signIn, ['me@example.org', 'forged@example.org', 'the Club calendar']);
  assert.deepStrictEqual(r.config.calendars, [{ id: 'k1', name: 'family', urlEnc: 'MINE4', calendar: 'meetings' }]); // this PC's address, the backup's choice
  assert.ok(!/FORGED/.test(JSON.stringify(r.config)));

  for (const bad of ['', 'hello', '[]', '{"kind":"something else","settings":{}}', JSON.stringify({ kind: backup.KIND, format: 1, settings: [] })]) assert.throws(() => backup.unpack(bad), /not a Spotlight AI backup/);
  assert.throws(() => backup.unpack(JSON.stringify({ kind: backup.KIND, format: 99, settings: {} })), /newer version/);
});

test('the Model page: the model in use and its own settings, only what was changed, checked', () => {
  const engine = require('../src/engine');
  const base = { builtIn: true, model: 'a', models: ['a', 'b'], max: 32768, suggested: 24576, autoContext: true, settings: { ...engine.modelSettings({}), context: 24576 } };
  const items = settings.modelItems(base);
  const item = (key, list = items) => list.find((i) => i.key === `model.${key}`);
  // every setting /tune has is here
  assert.deepStrictEqual(Object.keys(engine.SETTING_DEFAULTS).filter((key) => !item(key)), []);
  assert.strictEqual(item('context').value, 'auto');
  assert.deepStrictEqual(item('context').choices.map(([v]) => v), ['auto', '8192', '16384', '20480', '24576', '32768', '0']); // not more than the model was made for
  // a size and a number of layers set by hand are shown as they are
  const own = settings.modelItems({ ...base, autoContext: false, settings: { ...base.settings, context: 40000, gpuLayers: 12 } });
  assert.deepStrictEqual([item('context', own).value, item('gpuLayers', own).value], ['40000', '12']);
  for (const i of own.filter((x) => x.kind === 'choice')) assert.ok(i.choices.some(([v]) => v === i.value), i.key);

  const read = (values) => settings.readModel(values, items);
  assert.deepStrictEqual(read(Object.fromEntries(items.filter((i) => i.key).map((i) => [i.key, i.value]))), { use: '', changes: [], errors: [] });
  assert.deepStrictEqual(read({ 'model.context': '32768', 'model.temperature': '0,7', 'model.thinking': false, 'model.gpuLayers': '0', 'model.extra': ' --foo 1 ' }).changes, [
    { key: 'context', value: 32768 }, { key: 'temperature', value: 0.7 }, { key: 'thinking', value: false }, { key: 'gpuLayers', value: 0 }, { key: 'extra', value: '--foo 1' }]);
  assert.strictEqual(read({ 'model.context': '999', 'model.temperature': '5', 'model.threads': 'x', 'model.nonsense': 1 }).errors.length, 3);
  // another model: the settings on the page were the old one's
  assert.deepStrictEqual(read({ 'model.use': 'b', 'model.context': '8192' }), { use: 'b', changes: [], errors: [] });
  // clean leaves the model's keys alone, and the form has them on the Model page
  assert.deepStrictEqual(settings.clean({ 'model.context': '8192' }).changes, {});
  const page = settings.form({}, [], items).find((g) => g.group === 'Model').items.map((i) => i.key);
  assert.ok(page.indexOf('model.use') === 0 && page.includes('keepModelLoaded') && page.includes('showSpeed'));
  // another server: the model and its context size; no models: nothing
  assert.deepStrictEqual(settings.modelItems({ builtIn: false, model: 'a', models: ['a'] }).filter((i) => i.key).map((i) => [i.key, i.value]), [['model.use', 'a'], ['model.context', '0']]);
  assert.deepStrictEqual(settings.modelItems({ builtIn: true, model: '', models: [] }), []);
});
