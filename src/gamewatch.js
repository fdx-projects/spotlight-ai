'use strict';
/*
 * Notices that a game has started, so the app can give the graphics card back.
 *
 * No list of games is in the code. Windows keeps one per user: every program it has recognised as a game
 * (Game Mode, Game Bar) gets an entry under HKCU\System\GameConfigStore\Children with the full path of its
 * program file, added the first time the game runs. A running program whose path is in that list is a game.
 * The watcher only looks while something of the app's is on the card, and reports each game once: if the
 * user asks for the model again while that game runs, it stays loaded.
 */
const { execFile } = require('child_process');
const path = require('path');

const run = (file, args, timeout = 8000) => new Promise((resolve) => {
  execFile(file, args, { timeout, windowsHide: true, maxBuffer: 8 * 1024 * 1024 }, (err, stdout) => resolve(err ? '' : String(stdout)));
});

/** The program files Windows has marked as games: lower-case full paths, from `reg query ... /s /v MatchedExeFullPath`. */
function parseGames(text) {
  const games = new Set();
  for (const line of String(text || '').split(/\r?\n/)) {
    const m = line.match(/^\s*MatchedExeFullPath\s+REG_SZ\s+(.+?)\s*$/i);
    if (m && /\.exe$/i.test(m[1])) games.add(path.win32.normalize(m[1]).toLowerCase());
  }
  return games;
}

/** Running programs from `tasklist /FO CSV /NH`: [{ name, pid }]. */
function parseTasklist(csv) {
  const list = [];
  for (const line of String(csv || '').split(/\r?\n/)) {
    const m = line.match(/^"([^"]+)","(\d+)"/);
    if (m) list.push({ name: m[1], pid: Number(m[2]) });
  }
  return list;
}

/** Running programs whose file name is the name of a known game; the path still has to be confirmed. */
function candidates(processes, games) {
  const names = new Set([...games].map((g) => path.win32.basename(g)));
  return processes.filter((p) => names.has(p.name.toLowerCase()));
}

/**
 * Is this running program one of the games? `where` is its full path, or '' when Windows would not say
 * (a game protected by anti-cheat hides it); then the file name alone decides.
 */
function isGame(name, where, games) {
  if (where) return games.has(path.win32.normalize(where).toLowerCase());
  const lower = String(name).toLowerCase();
  return [...games].some((g) => path.win32.basename(g) === lower);
}

async function readGames() {
  const stand = process.env.SPOTLIGHT_AI_GAMES; // test copies: program paths separated by |
  if (stand !== undefined) return new Set(stand.split('|').filter(Boolean).map((p) => path.win32.normalize(p).toLowerCase()));
  return parseGames(await run('reg', ['query', 'HKCU\\System\\GameConfigStore\\Children', '/s', '/v', 'MatchedExeFullPath']));
}

/** Full paths of the given process numbers ('' where Windows refuses). One PowerShell call, only made when a name matched. */
async function pathsOf(pids) {
  if (!pids.length) return new Map();
  const script = `foreach ($id in ${pids.map(Number).join(',')}) { $p = ''; try { $p = (Get-Process -Id $id -ErrorAction Stop).Path } catch {}; "$id|$p" }`;
  const out = await run('powershell', ['-NoProfile', '-NonInteractive', '-Command', script], 15000);
  const map = new Map();
  for (const line of out.split(/\r?\n/)) {
    const at = line.indexOf('|');
    if (at > 0) map.set(Number(line.slice(0, at)), line.slice(at + 1).trim());
  }
  return map;
}

class GameWatch {
  /**
   * @param {object} o
   * @param {() => boolean} o.active   is anything of the app's on the graphics card right now?
   * @param {(game: {name: string, pid: number}) => Promise<boolean>|boolean} o.onGame  free the card; false = could not yet, ask again
   * @param {() => boolean} [o.always]  keep watching while nothing is loaded too (so the end of a game is noticed)
   * @param {() => Promise<void>|void} [o.onClear]  no game is running any more (two looks in a row); only while `always`
   * @param {number} [o.everyMs]
   */
  constructor({ active, onGame, always = () => false, onClear = () => {}, everyMs = 5000, log = () => {} }) {
    Object.assign(this, { active, onGame, always, onClear, everyMs, log });
    this.playing = false; // a game is running, as far as the last look knows
    this.looked = false; // has there been a look since the watch (re)started?
    this.clearLooks = 0;
    this.timer = null;
    this.busy = false;
    this.wasActive = false;
    this.handled = new Set(); // process numbers of games already acted on
    this.cleared = new Map(); // process number -> a matching name that turned out not to be a game
    this.games = new Set();
    this.gamesAt = 0;
  }

  start() {
    if (this.timer) return;
    this.timer = setInterval(() => this.tick().catch((err) => this.log(`game watch: ${err.message}`)), this.everyMs);
    if (this.timer.unref) this.timer.unref();
  }

  stop() {
    clearInterval(this.timer);
    this.timer = null;
  }

  /** The games running right now: [{ name, pid }]. */
  async running() {
    if (Date.now() - this.gamesAt > 60000) { // a game played for the first time is added by Windows as it starts
      this.games = await readGames();
      this.gamesAt = Date.now();
    }
    if (!this.games.size) return [];
    const processes = parseTasklist(await run('tasklist', ['/FO', 'CSV', '/NH']));
    const alive = new Set(processes.map((p) => p.pid));
    for (const pid of this.handled) if (!alive.has(pid)) this.handled.delete(pid);
    for (const pid of this.cleared.keys()) if (!alive.has(pid)) this.cleared.delete(pid);
    const maybe = candidates(processes, this.games).filter((p) => this.cleared.get(p.pid) !== p.name);
    const unknown = maybe.filter((p) => !this.handled.has(p.pid));
    const where = await pathsOf(unknown.map((p) => p.pid));
    const found = [];
    for (const p of maybe) {
      if (this.handled.has(p.pid) || isGame(p.name, where.get(p.pid) || '', this.games)) found.push(p);
      else this.cleared.set(p.pid, p.name);
    }
    return found;
  }

  async tick() {
    const on = this.active();
    const always = this.always();
    if (!on) this.wasActive = false;
    if (!on && !always) { this.playing = false; this.looked = false; return; }
    if (this.busy) return;
    // A game that was already running when the model was loaded stays as it is: the user asked for the model then.
    const justLoaded = on && !this.wasActive;
    if (on) this.wasActive = true;
    this.busy = true;
    try {
      const games = await this.running();
      this.looked = true; // `playing` is now a fact, not a leftover
      for (const game of on ? games : []) {
        if (this.handled.has(game.pid)) continue;
        if (justLoaded) { this.handled.add(game.pid); continue; }
        if ((await this.onGame(game)) !== false) this.handled.add(game.pid);
      }
      if (games.length) {
        this.playing = true;
        this.clearLooks = 0;
      } else if (this.playing && ++this.clearLooks >= 2) { // twice, so a launcher handing over to the game is not an ending
        this.playing = false;
        this.clearLooks = 0;
        if (always) await this.onClear();
      }
    } finally {
      this.busy = false;
    }
  }
}

module.exports = { parseGames, parseTasklist, candidates, isGame, GameWatch };
