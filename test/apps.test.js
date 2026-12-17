'use strict';
// The Start menu's app list: one copy for open_app and the instant rows, one nickname list, reloaded when stale.
const test = require('node:test');
const assert = require('node:assert');
const tools = require('../src/localtools');
const instant = require('../src/instant');

const APPS = [
  { Name: 'File Explorer', AppID: 'explorer' },
  { Name: 'Visual Studio Code', AppID: 'code' },
  { Name: 'Google Chrome', AppID: 'chrome' },
  { Name: 'Uninstall Google Chrome', AppID: 'chrome-uninstall' },
  { Name: 'Calculator', AppID: 'calc' },
];
const titles = (rows) => rows.map((r) => r.title);

test('the nicknames are the same for the instant rows and for open_app', () => {
  tools.useApps(APPS);
  for (const [said, app] of [['vs code', 'Visual Studio Code'], ['calc', 'Calculator'], ['chrome', 'Google Chrome'], ['files', 'File Explorer'], ['file manager', 'File Explorer']]) {
    assert.strictEqual(tools.findApp(APPS, said).best.Name, app, `open_app: ${said}`);
    assert.strictEqual(instant.searchApps(said, 3)[0].title, app, `instant: ${said}`);
  }
  // an uninstaller is never ahead of the app itself
  assert.deepStrictEqual(titles(instant.searchApps('chrome', 3)).slice(0, 1), ['Google Chrome']);
});

test('the instant rows read the one list, so a reload by open_app reaches them', () => {
  tools.useApps(APPS);
  assert.deepStrictEqual(titles(instant.searchApps('spotify', 3)), []);
  tools.useApps([...APPS, { Name: 'Spotify', AppID: 'spotify' }]); // what a reload after an install brings
  assert.deepStrictEqual(titles(instant.searchApps('spotify', 3)), ['Spotify']);
  assert.strictEqual(instant.stats().apps, 6);
});

test('a list older than ten minutes is read again', () => {
  const now = Date.now();
  tools.useApps(APPS, now - 9 * 60 * 1000);
  assert.strictEqual(tools.appsStale(now), false);
  tools.useApps(APPS, now - 11 * 60 * 1000);
  assert.strictEqual(tools.appsStale(now), true);
  tools.useApps(null, 0);
  assert.strictEqual(tools.appsStale(now), true);
  assert.deepStrictEqual(tools.cachedApps(), []);
});

test('a category lists one kind only: every app by name, an uninstaller left out, or those that match', async () => {
  tools.useApps(APPS);
  const all = await instant.queryWithText('', null, 'app');
  assert.deepStrictEqual(titles(all.rows), ['Calculator', 'File Explorer', 'Google Chrome', 'Visual Studio Code']);
  assert.ok(all.rows.every((r) => r.kind === 'app' && r.iconKey.startsWith('app:')));
  assert.deepStrictEqual(titles((await instant.queryWithText('c', null, 'app')).rows), ['Calculator', 'Google Chrome', 'Visual Studio Code']);
  assert.strictEqual((await instant.queryWithText('calc', null, 'app')).rows[0].title, 'Calculator');
  // an unknown scope is an ordinary search, and nothing typed finds nothing
  assert.deepStrictEqual((await instant.queryWithText('', null, 'everything')).rows, []);
});

test('icons: an app by its Start menu item, a document by its type only, a program by its file', async () => {
  tools.useApps(APPS);
  const asked = [];
  const pictures = { thumbnail: async (item) => { asked.push(item); return 'data:a'; }, fileIcon: async (file) => { asked.push(file); return 'data:f'; } };
  await instant.queryWithText('calculator', null, 'app');
  assert.strictEqual(await instant.icon('r0', pictures), 'data:a');
  const found = async (file) => (await instant.queryWithText('words', async () => ({ hits: [{ path: file, snippet: '' }] }), 'text')).rows[0].iconKey;
  assert.strictEqual(await found('C:\\Work\\plan.docx'), 'type:docx');
  await instant.icon('r0', pictures);
  assert.strictEqual(await found('C:\\Work\\photo.png'), 'file:C:\\Work\\photo.png');
  assert.strictEqual(await found('\\\\server\\share\\photo.png'), 'type:png'); // nothing is read over the network for an icon
  await instant.icon('r0', pictures);
  assert.deepStrictEqual(asked, ['shell:AppsFolder\\calc', 'C:\\file.docx', 'C:\\file.png']);
  assert.strictEqual(await instant.icon('r9', pictures), '');
});
