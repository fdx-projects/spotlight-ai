'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { parseGames, parseTasklist, candidates, isGame, GameWatch } = require('../src/gamewatch');

const REG = [
  'HKEY_CURRENT_USER\\System\\GameConfigStore\\Children\\0a1b',
  '    MatchedExeFullPath    REG_SZ    D:\\Games\\Space Racer\\bin\\SpaceRacer.exe',
  '',
  'HKEY_CURRENT_USER\\System\\GameConfigStore\\Children\\0c2d',
  '    MatchedExeFullPath    REG_SZ    D:\\Games\\Online\\Client.exe',
  'End of search: 2 match(es) found.',
].join('\r\n');
const TASKS = '"System","4","Services","0","2,000 K"\r\n"SpaceRacer.exe","4120","Console","1","900,000 K"\r\n"Client.exe","5200","Console","1","40,000 K"\r\n"notepad.exe","77","Console","1","9,000 K"\r\n';

test('the games Windows knows and the running programs are read', () => {
  const games = parseGames(REG);
  assert.deepStrictEqual([...games], ['d:\\games\\space racer\\bin\\spaceracer.exe', 'd:\\games\\online\\client.exe']);
  const tasks = parseTasklist(TASKS);
  assert.strictEqual(tasks.length, 4);
  assert.deepStrictEqual(candidates(tasks, games).map((p) => p.pid), [4120, 5200]);
});

test('a matching name is a game only at the game\'s own path, or when Windows hides the path', () => {
  const games = parseGames(REG);
  assert.ok(isGame('SpaceRacer.exe', 'D:\\Games\\Space Racer\\bin\\SpaceRacer.exe', games));
  assert.ok(!isGame('Client.exe', 'C:\\Program Files\\Mail\\Client.exe', games)); // another program with a common name
  assert.ok(isGame('Client.exe', '', games)); // protected by anti-cheat: no path to be had
  assert.ok(!isGame('notepad.exe', '', games));
});

test('a game is reported once, not while a request runs, and not when it was there before the model', async () => {
  let active = true;
  let allow = true;
  const seen = [];
  const watch = new GameWatch({ active: () => active, onGame: (g) => { if (!allow) return false; seen.push(g.pid); return true; } });
  let now = [];
  watch.running = async () => now;
  await watch.tick(); // the model has just been loaded; nothing runs
  now = [{ name: 'SpaceRacer.exe', pid: 1 }];
  allow = false;
  await watch.tick(); // a request is running: not yet
  assert.deepStrictEqual(seen, []);
  allow = true;
  await watch.tick();
  await watch.tick(); // the user loaded the model again while playing: it stays
  assert.deepStrictEqual(seen, [1]);
  active = false;
  await watch.tick();
  now = [{ name: 'SpaceRacer.exe', pid: 2 }]; // a game starts while nothing is loaded
  await watch.tick();
  active = true; // the user asks something mid-game: the model loads and is left alone
  await watch.tick();
  await watch.tick();
  assert.deepStrictEqual(seen, [1]);
  now = [{ name: 'SpaceRacer.exe', pid: 2 }, { name: 'Client.exe', pid: 3 }]; // a second game starts
  await watch.tick();
  assert.deepStrictEqual(seen, [1, 3]);
});

test('with "keep loaded" the watch goes on while the model is out and reports the end of the game', async () => {
  let active = true;
  let keep = true;
  const events = [];
  const watch = new GameWatch({ active: () => active, always: () => keep, onGame: (g) => { events.push('game ' + g.pid); active = false; return true; }, onClear: () => { events.push('clear'); active = true; } });
  let now = [];
  watch.running = async () => now;
  await watch.tick();
  now = [{ name: 'SpaceRacer.exe', pid: 1 }];
  await watch.tick(); // the game starts: the model goes
  assert.deepStrictEqual(events, ['game 1']);
  await watch.tick(); // still playing, nothing loaded
  assert.strictEqual(watch.playing, true);
  now = [];
  await watch.tick(); // gone once: could be a launcher handing over
  assert.deepStrictEqual(events, ['game 1']);
  now = [{ name: 'SpaceRacer.exe', pid: 2 }];
  await watch.tick(); // it was: the game itself is up now, and nothing is loaded to take away
  now = [];
  await watch.tick();
  await watch.tick(); // gone twice: over
  assert.deepStrictEqual(events, ['game 1', 'clear']);
  assert.strictEqual(watch.playing, false);
  await watch.tick();
  assert.deepStrictEqual(events, ['game 1', 'clear']); // said once
  // without "keep loaded" nothing is watched while the model is out, and nothing comes back by itself
  keep = false;
  now = [{ name: 'SpaceRacer.exe', pid: 3 }];
  await watch.tick();
  now = [];
  await watch.tick(); await watch.tick(); await watch.tick();
  assert.deepStrictEqual(events, ['game 1', 'clear', 'game 3']);
});
