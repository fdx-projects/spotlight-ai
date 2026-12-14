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
