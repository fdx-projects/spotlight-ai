'use strict';
/**
 * The built-in engine: llama.cpp's own server (llama-server.exe), fetched from its GitHub releases
 * and run as a background process on a local port. It speaks the protocol the app already uses with
 * LM Studio, so the request loop does not change: only the address differs.
 *
 * Three parts:
 *  - which build suits this PC and which release files belong to it (pure, tested);
 *  - downloading and unpacking a build into the data folder, and replacing it with a newer one;
 *  - starting, watching and stopping the process (class Engine).
 *
 * No Electron in here, so the tests can load it.
 */
const { spawn, execFile } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const net = require('net');
const path = require('path');

const RELEASES_URL = process.env.SPOTLIGHT_AI_ENGINE_URL || 'https://api.github.com/repos/ggml-org/llama.cpp/releases?per_page=8';
const CLIENT = 'SpotlightAI (Windows desktop assistant)'; // GitHub's API refuses requests without a client name
const EXE = 'llama-server.exe';

/**
 * The engine builds offered, best first for a PC that can run them. `engine` matches the release file with the
 * program; `runtime` the separate file with the graphics maker's libraries, which changes far less often.
 */
const VARIANTS = [
  { id: 'cuda13', label: 'NVIDIA graphics card (CUDA 13)', engine: /^llama-.+-bin-win-cuda-13\.\d+-x64\.zip$/, runtime: /^cudart-llama-bin-win-cuda-13\.\d+-x64\.zip$/ },
  { id: 'cuda12', label: 'NVIDIA graphics card, older driver (CUDA 12)', engine: /^llama-.+-bin-win-cuda-12\.\d+-x64\.zip$/, runtime: /^cudart-llama-bin-win-cuda-12\.\d+-x64\.zip$/ },
  { id: 'vulkan', label: 'Any graphics card (Vulkan)', engine: /^llama-.+-bin-win-vulkan-x64\.zip$/, runtime: null },
  { id: 'cpu', label: 'Processor only', engine: /^llama-.+-bin-win-cpu-x64\.zip$/, runtime: null },
];
const variant = (id) => VARIANTS.find((v) => v.id === id) || null;

// ---------------------------------------------------------------- which build

/** The NVIDIA card in this PC ({ name, driver, memoryMB }), or null when there is none (or its tool does not answer). */
function detectGraphics() {
  return new Promise((resolve) => {
    execFile('nvidia-smi', ['--query-gpu=name,driver_version,memory.total', '--format=csv,noheader,nounits'], { timeout: 8000, windowsHide: true }, (err, stdout) => {
      if (err) return resolve(null);
      resolve(parseGraphics(String(stdout)));
    });
  });
}

/** The card with the most memory out of nvidia-smi's lines. */
function parseGraphics(text) {
  const cards = String(text).split(/\r?\n/).map((line) => line.split(',').map((x) => x.trim())).filter((p) => p.length >= 3 && Number(p[2]) > 0)
    .map(([name, driver, memory]) => ({ name, driver, memoryMB: Number(memory) }));
  return cards.sort((a, b) => b.memoryMB - a.memoryMB)[0] || null;
}

/**
 * The build for a PC. An NVIDIA card gets CUDA: version 13 needs a driver from the 580 series or newer, older
 * drivers get version 12. Any other PC gets Vulkan, which runs on AMD and Intel cards and falls back to the
 * processor when there is no usable card.
 */
function chooseVariant(graphics) {
  if (!graphics) return 'vulkan';
  return Number(String(graphics.driver).split('.')[0]) >= 580 ? 'cuda13' : 'cuda12';
}

/**
 * From GitHub's list of releases (newest first), the newest one that has this build:
 * { tag, engine: { name, url, size, sha256 }, runtime: the same or null }.
 */
function pickAssets(releases, variantId) {
  const kind = variant(variantId);
  if (!kind || !Array.isArray(releases)) return null;
  const file = (asset) => ({ name: asset.name, url: asset.browser_download_url, size: Number(asset.size) || 0, sha256: /^sha256:[0-9a-f]{64}$/i.test(asset.digest || '') ? asset.digest.slice(7).toLowerCase() : '' });
  for (const release of releases) {
    if (!release || release.draft || !Array.isArray(release.assets)) continue;
    const engine = release.assets.find((a) => kind.engine.test(a.name));
    if (!engine) continue;
    const runtime = kind.runtime ? release.assets.find((a) => kind.runtime.test(a.name)) : null;
    if (kind.runtime && !runtime) continue;
    return { tag: String(release.tag_name), engine: file(engine), runtime: runtime ? file(runtime) : null };
  }
  return null;
}

/** "b13171" → 13171, so two builds can be compared; 0 when the tag is not a build number. */
const buildNumber = (tag) => Number((String(tag).match(/^b(\d+)$/) || [0, 0])[1]);

// ---------------------------------------------------------------- downloading

function hashFile(file) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    fs.createReadStream(file).on('data', (chunk) => hash.update(chunk)).on('end', () => resolve(hash.digest('hex'))).on('error', reject);
  });
}

/** Free bytes on the drive holding `dir`, or Infinity when Windows will not say. */
function freeSpace(dir) {
  try {
    const s = fs.statfsSync(dir);
    return s.bavail * s.bsize;
  } catch {
    return Infinity;
  }
}

/**
 * Download to `dest`, through "<dest>.part" so an interrupted download continues where it stopped.
 * With `sha256` the finished file is checked and thrown away when it does not match.
 */
async function download(url, dest, { size = 0, sha256 = '', onProgress, signal } = {}) {
  const part = `${dest}.part`;
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  let have = 0;
  try { have = fs.statSync(part).size; } catch { /* nothing yet */ }
  if (size && have > size) { fs.rmSync(part, { force: true }); have = 0; }
  if (size && freeSpace(path.dirname(dest)) < size - have + 200 * 1048576) throw new Error(`There is not enough free space on that drive: ${Math.ceil((size - have) / 1048576).toLocaleString()} MB are needed.`);
  if (!(size && have === size)) {
    let res = await fetch(url, { headers: { 'User-Agent': CLIENT, ...(have ? { Range: `bytes=${have}-` } : {}) }, signal });
    if (have && res.status !== 206) { // the server would not continue: start again
      fs.rmSync(part, { force: true });
      have = 0;
      if (res.status === 416) res = await fetch(url, { headers: { 'User-Agent': CLIENT }, signal });
    }
    if (!res.ok || !res.body) throw new Error(`The download was refused (${res.status}).`);
    const total = size || have + (Number(res.headers.get('content-length')) || 0);
    const out = fs.createWriteStream(part, { flags: have ? 'a' : 'w' });
    try {
      for await (const chunk of res.body) {
        if (!out.write(chunk)) await new Promise((resolve) => out.once('drain', resolve));
        have += chunk.length;
        if (onProgress) onProgress(have, total);
      }
    } finally {
      await new Promise((resolve) => out.end(resolve));
    }
    if (size && have !== size) throw new Error('The download stopped early. Start it again and it continues from there.');
  }
  if (sha256 && (await hashFile(part)) !== sha256) {
    fs.rmSync(part, { force: true });
    throw new Error('The downloaded file is damaged (its checksum does not match). Start it again.');
  }
  fs.rmSync(dest, { force: true });
  fs.renameSync(part, dest);
}

/** Unpack a zip with the tar program that comes with Windows. */
function extract(zip, dir) {
  fs.mkdirSync(dir, { recursive: true });
  const tar = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
  return new Promise((resolve, reject) => {
    execFile(tar, ['-xf', zip, '-C', dir], { windowsHide: true, timeout: 10 * 60 * 1000 }, (err, _out, stderr) => (err ? reject(new Error(`Could not unpack ${path.basename(zip)}: ${String(stderr || err.message).trim().split(/\r?\n/).pop()}`)) : resolve()));
  });
}

async function fetchReleases(signal) {
  const res = await fetch(RELEASES_URL, { headers: { 'User-Agent': CLIENT, Accept: 'application/vnd.github+json' }, signal });
  if (res.status === 403 || res.status === 429) throw new Error('GitHub is not answering more questions from this address for now. Try again in an hour.');
  if (!res.ok) throw new Error(`GitHub did not give the list of engine builds (${res.status}).`);
  return res.json();
}

// ---------------------------------------------------------------- the installed engine

const stateFile = (dir) => path.join(dir, 'installed.json');

/** The program inside an unpacked build: at the top, or one folder down. */
function findExe(folder) {
  if (fs.existsSync(path.join(folder, EXE))) return path.join(folder, EXE);
  try {
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
      if (entry.isDirectory() && fs.existsSync(path.join(folder, entry.name, EXE))) return path.join(folder, entry.name, EXE);
    }
  } catch { /* not there */ }
  return '';
}

/** What is installed in `dir`: { variant, tag, exe, runtimeDir }, or null. */
function installed(dir) {
  try {
    const state = JSON.parse(fs.readFileSync(stateFile(dir), 'utf8'));
    const exe = findExe(path.join(dir, path.basename(String(state.folder))));
    if (!exe) return null;
    const runtimeDir = state.runtime ? path.join(dir, path.basename(String(state.runtime))) : '';
    return { variant: String(state.variant), tag: String(state.tag), exe, runtimeDir: runtimeDir && fs.existsSync(runtimeDir) ? runtimeDir : '' };
  } catch {
    return null;
  }
}

/** Is there a newer build than the installed one? { current, latest, newer, size } */
async function checkUpdate(dir, variantId, signal) {
  const now = installed(dir);
  const pick = pickAssets(await fetchReleases(signal), variantId || (now && now.variant));
  if (!pick) return { current: now ? now.tag : '', latest: '', newer: false, size: 0 };
  const sameKind = now && now.variant === (variantId || now.variant);
  return { current: now ? now.tag : '', latest: pick.tag, newer: !sameKind || buildNumber(pick.tag) > buildNumber(now.tag) || (!buildNumber(pick.tag) && pick.tag !== now.tag), size: pick.engine.size };
}

/**
 * Download the newest build of one kind into `dir` and make it the installed one.
 * The engine must not be running. Older builds are deleted afterwards.
 * onProgress({ name, done, total }) reports bytes across everything that has to be fetched.
 */
async function install(dir, variantId, { onProgress, signal, log = () => {} } = {}) {
  const pick = pickAssets(await fetchReleases(signal), variantId);
  if (!pick) throw new Error('The latest releases have no engine build of that kind.');
  fs.mkdirSync(dir, { recursive: true });
  const downloads = path.join(dir, 'downloads');
  const folder = `${variantId}-${pick.tag.replace(/[^\w.-]/g, '_')}`;
  const runtimeFolder = pick.runtime ? `runtime-${variantId}` : '';
  const marker = runtimeFolder ? path.join(dir, runtimeFolder, 'runtime.json') : '';
  let runtimeReady = false;
  try { runtimeReady = !!marker && JSON.parse(fs.readFileSync(marker, 'utf8')).name === pick.runtime.name; } catch { /* fetch it */ }

  const wanted = [pick.engine, ...(pick.runtime && !runtimeReady ? [pick.runtime] : [])];
  const total = wanted.reduce((n, f) => n + f.size, 0);
  let before = 0;
  const fetchOne = async (file) => {
    const zip = path.join(downloads, file.name);
    await download(file.url, zip, { size: file.size, sha256: file.sha256, signal, onProgress: (done) => onProgress && onProgress({ name: file.name, done: before + done, total }) });
    before += file.size;
    return zip;
  };

  const engineZip = await fetchOne(pick.engine);
  const target = path.join(dir, folder);
  fs.rmSync(target, { recursive: true, force: true });
  await extract(engineZip, target);
  if (!findExe(target)) throw new Error('The engine build did not contain the server program.');
  if (pick.runtime && !runtimeReady) {
    const runtimeZip = await fetchOne(pick.runtime);
    const runtimeDir = path.join(dir, runtimeFolder);
    fs.rmSync(runtimeDir, { recursive: true, force: true });
    await extract(runtimeZip, runtimeDir);
    fs.writeFileSync(marker, JSON.stringify({ name: pick.runtime.name }));
  }
  fs.writeFileSync(stateFile(dir), JSON.stringify({ variant: variantId, tag: pick.tag, folder, runtime: runtimeFolder, at: new Date().toISOString() }, null, 2));
  log(`engine: installed ${pick.tag} (${variantId})`);

  // Tidy up: the zips, and every build and runtime that is no longer the installed one.
  fs.rmSync(downloads, { recursive: true, force: true });
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const old = entry.isDirectory() && entry.name !== folder && entry.name !== runtimeFolder && (VARIANTS.some((v) => entry.name.startsWith(`${v.id}-`)) || entry.name.startsWith('runtime-'));
    if (old) try { fs.rmSync(path.join(dir, entry.name), { recursive: true, force: true }); } catch { /* still in use: next time */ }
  }
  return installed(dir);
}

// ---------------------------------------------------------------- settings for one model

/** What a model loads with when nothing was chosen for it. */
const SETTING_DEFAULTS = {
  context: 16384, // tokens; 0 lets the engine take as much as fits in memory. Until one is chosen the app picks it for the card (suggestContext)
  temperature: 0.2, // how freely the model words its answers: low is steady and suits tool use; sent with each request
  gpuLayers: 'auto', // 'auto' fits as much of the model on the graphics card as there is room for; a number is exact; 0 is processor only
  threads: 0, // processor threads; 0 lets the engine decide
  flashAttention: 'auto', // 'auto', 'on' or 'off'
  cacheType: 'f16', // how the conversation memory is stored: 'f16' (exact), 'q8_0' or 'q4_0' (smaller, slightly less exact)
  keepInMemory: false, // stop Windows from paging the model out to disk
  thinking: true, // let a model that reasons before answering do so
  extra: '', // further llama-server options, written as on a command line
};
const CACHE_TYPES = ['f16', 'q8_0', 'q4_0'];

/** Saved settings made safe: unknown keys dropped, wrong values replaced by the default. */
function modelSettings(saved) {
  const s = saved && typeof saved === 'object' ? saved : {};
  const whole = (value, min, max, fallback) => (Number.isFinite(Number(value)) && value !== '' && value !== null && Number(value) >= min && Number(value) <= max ? Math.round(Number(value)) : fallback);
  return {
    context: whole(s.context, 0, 4194304, SETTING_DEFAULTS.context),
    temperature: Number.isFinite(Number(s.temperature)) && s.temperature !== '' && s.temperature !== null && Number(s.temperature) >= 0 && Number(s.temperature) <= 2 ? Math.round(Number(s.temperature) * 100) / 100 : SETTING_DEFAULTS.temperature,
    gpuLayers: s.gpuLayers === 'auto' || s.gpuLayers === undefined ? 'auto' : whole(s.gpuLayers, 0, 999, 'auto'),
    threads: whole(s.threads, 0, 512, 0),
    flashAttention: ['auto', 'on', 'off'].includes(s.flashAttention) ? s.flashAttention : 'auto',
    cacheType: CACHE_TYPES.includes(s.cacheType) ? s.cacheType : 'f16',
    keepInMemory: s.keepInMemory === true,
    thinking: s.thinking !== false,
    extra: typeof s.extra === 'string' ? s.extra.trim().slice(0, 2000) : '',
  };
}

/**
 * The context size a model starts with until the user chooses one, from the graphics card's memory.
 * Measured on a 9B model: context is cheap next to the model itself (about 260 MB per 8,000 tokens), so the question is
 * only what else must fit. 6 GB are kept back: about 2.5 for Windows and other programs, about 3.5 for the app's own
 * speech model, which sits on the same card. The instructions and tools take 5,000 tokens, so less than 16,384 is no use.
 */
function suggestContext(modelBytes, memoryMB) {
  if (!(memoryMB > 0) || !(modelBytes > 0)) return SETTING_DEFAULTS.context;
  const spareMB = memoryMB - modelBytes / 1048576 - 6000;
  return spareMB >= 6000 ? 32768 : spareMB >= 3000 ? 24576 : 16384;
}

/** A command line split into its parts; double quotes keep spaces together. */
function splitArgs(text) {
  return [...String(text || '').matchAll(/"([^"]*)"|(\S+)/g)].map((m) => (m[1] !== undefined ? m[1] : m[2]));
}

/**
 * The options llama-server is started with for one model (address and port are added when it starts).
 * model: { id, path, mmproj }; settings: as modelSettings returns them.
 */
const CACHE_RAM_MB = 1024;
const CHECKPOINTS = 4;

function engineArgs(model, settings, { idleSeconds = 0 } = {}) {
  const s = modelSettings(settings);
  const args = ['-m', model.path];
  if (model.mmproj) args.push('--mmproj', model.mmproj); // the part that lets the model see pictures
  args.push('--alias', model.id, '--jinja', '-np', '1', '--no-webui');
  // The engine keeps earlier prompts in ordinary memory so it need not read them again: up to 8 GB and 32 checkpoints of
  // 50 MB by default. With the bar, the cards and the toolbar taking turns that grew by about 420 MB a question and never
  // came back (the user saw "Electron" climb from 900 to 1,500 MB). 1 GB and 4 checkpoints hold the bar's conversation
  // and one other prompt: memory stays level, and the next question still starts in 0.4 s instead of 2 s.
  args.push('--cache-ram', String(CACHE_RAM_MB), '--ctx-checkpoints', String(CHECKPOINTS));
  if (s.context > 0) args.push('-c', String(s.context));
  if (s.gpuLayers === 'auto') args.push('--fit', 'on');
  else args.push('--fit', 'off', '-ngl', String(s.gpuLayers));
  if (s.threads > 0) args.push('-t', String(s.threads));
  if (s.flashAttention !== 'auto') args.push('-fa', s.flashAttention);
  if (s.cacheType !== 'f16') args.push('-ctk', s.cacheType, '-ctv', s.cacheType);
  if (s.keepInMemory) args.push('--mlock');
  if (!s.thinking) args.push('--reasoning-budget', '0');
  if (idleSeconds > 0) args.push('--sleep-idle-seconds', String(Math.round(idleSeconds))); // frees the memory after this long unused; the next request loads it again
  return [...args, ...splitArgs(s.extra)];
}

// ---------------------------------------------------------------- pictures

// Some models (Gemma) are started by llama.cpp with far fewer tokens per picture than they can take: 280 of 1,120,
// which turns a screenshot into a blur the model then describes from imagination. The engine says so while loading.
// 512 is what one batch holds, and such models must take a picture in one batch; it costs no extra memory.
const PICTURE_ROOM = 512;

/** What the engine wrote about its picture limit while loading: { now, max }, or null when it said nothing. */
function pictureLimit(lines) {
  for (const line of lines) {
    const m = /image max tokens is capped to (\d+) by default, the model supports up to (\d+)/.exec(String(line));
    if (m) return { now: Number(m[1]), max: Number(m[2]) };
  }
  return null;
}

/** The limit to start the model with instead, or 0 when it is fine as it is (or the user set one in "extra"). */
function pictureBoost(limit, args) {
  if (!limit || args.includes('--image-max-tokens')) return 0;
  const better = Math.min(limit.max, PICTURE_ROOM);
  return better > limit.now ? better : 0;
}

/**
 * In how many parts, side by side, a picture of the whole screen goes to the model. A model with a small picture
 * limit cannot read a wide screen squeezed into one picture; one with a large limit reads it whole, and parts
 * would only cost it thousands of tokens. tokens: the model's limit per picture, 0 when unknown.
 */
function pictureParts(width, height, tokens) {
  if (!(tokens > 0 && tokens <= PICTURE_ROOM) || !(width > 0 && height > 0)) return 1;
  return Math.min(4, Math.max(1, Math.round(width / height / 0.9)));
}

// ---------------------------------------------------------------- the running process

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

class Engine {
  /** @param {{ log: (line: string) => void, pidFile?: string }} o  pidFile: where the running engine's process number is kept */
  constructor({ log = () => {}, pidFile = '' } = {}) {
    this.log = (text) => log(`[${new Date().toISOString()}] engine: ${text}`);
    this.pidFile = pidFile;
    this.child = null;
    this.port = 0;
    this.signature = '';
    this.model = '';
    this.starting = null;
    this.tail = []; // the engine's last lines, for saying why it stopped
    this.pictureCap = null; // what the engine said about its picture limit while loading
    this.pictureTokens = 0; // tokens one picture may take with the running model; 0 when not known
    this.boosts = new Map(); // model -> the picture limit it is started with, once learnt
    // Requests must carry this, so no other program on the PC can use the engine through its port.
    this.apiKey = crypto.randomBytes(24).toString('hex');
  }

  get baseUrl() {
    return this.port ? `http://127.0.0.1:${this.port}/v1` : '';
  }

  get running() {
    return !!this.child && !this.starting;
  }

  /**
   * Make sure the engine runs with exactly this model and these options, (re)starting it when it does not.
   * spec: { exe, runtimeDir, model (its id), args }. Resolves when the model is ready to answer.
   */
  ensure(spec, onStatus) {
    // One at a time: two requests arriving together (the bar and a background summary, say) once started an
    // engine each, and the first was left running with its copy of the model.
    const turn = (this.turn || Promise.resolve()).catch(() => {}).then(async () => {
      const signature = JSON.stringify([spec.exe, spec.args]);
      if (this.signature === signature && this.child) return;
      await this.stop();
      this.signature = signature;
      const known = this.boosts.get(spec.model);
      let args = known && !spec.args.includes('--image-max-tokens') ? [...spec.args, '--image-max-tokens', String(known)] : spec.args;
      this.pictureCap = null;
      this.pictureTokens = 0;
      this.starting = this.start({ ...spec, args }, onStatus).finally(() => { this.starting = null; });
      await this.starting;
      // A model that was started with a small share of the picture size it supports is loaded once more with a
      // proper one (a few seconds, once per model while the app runs).
      const boost = pictureBoost(this.pictureCap, args);
      if (boost) {
        this.log(`${spec.model}: pictures were limited to ${this.pictureCap.now} tokens of ${this.pictureCap.max}; loading again with ${boost}`);
        this.boosts.set(spec.model, boost);
        args = [...args, '--image-max-tokens', String(boost)];
        await this.stop();
        this.signature = signature;
        this.starting = this.start({ ...spec, args }, onStatus).finally(() => { this.starting = null; });
        await this.starting;
      }
      const set = args.indexOf('--image-max-tokens');
      this.pictureTokens = set >= 0 ? Number(args[set + 1]) || 0 : this.pictureCap ? this.pictureCap.now : 0;
    });
    this.turn = turn;
    return turn;
  }

  async start(spec, onStatus) {
    const port = await freePort();
    const started = Date.now();
    if (onStatus) onStatus('Loading the model');
    this.tail = [];
    const env = { ...process.env, LLAMA_API_KEY: this.apiKey };
    if (spec.runtimeDir) env.PATH = `${spec.runtimeDir}${path.delimiter}${process.env.PATH || process.env.Path || ''}`; // the graphics maker's libraries
    const child = spawn(spec.exe, [...spec.args, '--host', '127.0.0.1', '--port', String(port)], { cwd: path.dirname(spec.exe), env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    this.child = child;
    this.port = port;
    this.model = spec.model;
    const keep = (data) => {
      for (const line of String(data).split(/\r?\n/)) if (line.trim()) this.tail.push(line.trim());
      this.pictureCap = this.pictureCap || pictureLimit(String(data).split(/\r?\n/));
      if (this.tail.length > 60) this.tail.splice(0, this.tail.length - 60);
    };
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    let exited = null;
    child.once('error', (err) => { exited = exited || err.message; });
    child.once('exit', (code) => {
      exited = exited || `stopped with code ${code}`;
      if (this.child === child) {
        this.child = null;
        this.port = 0;
        this.signature = '';
        this.forgetPid();
        this.log(`${spec.model} ${exited}`);
      }
    });
    this.rememberPid(child.pid, spec.exe);

    // /health answers 503 while the model loads and 200 when it can take requests.
    const deadline = Date.now() + 15 * 60 * 1000;
    for (;;) {
      if (exited) throw new Error(this.explain(exited));
      if (Date.now() > deadline) {
        await this.stop();
        throw new Error('The model did not finish loading within 15 minutes.');
      }
      try {
        const res = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(2000) });
        if (res.ok) break;
      } catch { /* not listening yet */ }
      await sleep(250);
    }
    this.log(`${spec.model} ready in ${((Date.now() - started) / 1000).toFixed(1)} s on port ${port}`);
  }

  /** Why the engine did not start, in words, from what it last wrote. */
  explain(exited) {
    const text = this.tail.join('\n');
    const last = [...this.tail].reverse().find((line) => /error|failed|unable|cannot|not found|invalid/i.test(line)) || this.tail[this.tail.length - 1] || exited;
    if (/out of memory|failed to allocate|unable to allocate|insufficient memory/i.test(text)) return 'The model does not fit in memory with these settings. Choose a smaller context size in /tune, or a smaller model.';
    if (/model loading error|failed to load model|error loading model/i.test(text)) return 'The engine could not load this model file. It may be damaged, or newer than the engine: update the engine in /engine, or download the model again with /get.';
    if (/unknown argument|invalid argument|error: invalid/i.test(text)) return `The engine did not accept its options: ${last.replace(/^.*?(error:)/i, '$1')}`;
    return `The engine could not start: ${last.replace(/^[\d.:\s]+[A-Z]\s+/, '').slice(0, 300)}`;
  }

  /** Is the model in memory right now? False when the engine is stopped or has put the model to sleep. */
  async loaded() {
    if (!this.running) return false;
    try {
      const res = await fetch(`http://127.0.0.1:${this.port}/props`, { headers: { Authorization: `Bearer ${this.apiKey}` }, signal: AbortSignal.timeout(2000) });
      if (!res.ok) return true;
      return (await res.json()).is_sleeping !== true;
    } catch {
      return true;
    }
  }

  /** Stop the engine and free its memory. Resolves with the model that was running, or ''. */
  async stop() {
    const child = this.child;
    const model = this.model;
    if (!child) return '';
    this.child = null;
    this.port = 0;
    this.signature = '';
    const gone = new Promise((resolve) => child.once('exit', resolve));
    try { child.kill(); } catch { /* already gone */ }
    await Promise.race([gone, sleep(5000)]);
    this.forgetPid();
    this.log(`${model} stopped`);
    return model;
  }

  rememberPid(pid, exe) {
    if (!this.pidFile || !pid) return;
    try { fs.mkdirSync(path.dirname(this.pidFile), { recursive: true }); fs.writeFileSync(this.pidFile, JSON.stringify({ pid, exe })); } catch { /* not vital */ }
  }

  forgetPid() {
    if (this.pidFile) try { fs.rmSync(this.pidFile, { force: true }); } catch { /* not vital */ }
  }

  /**
   * An engine left running by a copy of the app that was closed without tidying up (a crash, the Task Manager)
   * would hold the graphics memory for good. Stop it, but only when the remembered process number still
   * belongs to the engine program.
   */
  stopLeftOver() {
    if (!this.pidFile) return Promise.resolve();
    let left;
    try { left = JSON.parse(fs.readFileSync(this.pidFile, 'utf8')); } catch { return Promise.resolve(); }
    this.forgetPid();
    if (!Number.isInteger(left.pid) || left.pid <= 0) return Promise.resolve();
    return new Promise((resolve) => {
      execFile('tasklist', ['/FI', `PID eq ${left.pid}`, '/FO', 'CSV', '/NH'], { windowsHide: true, timeout: 8000 }, (err, stdout) => {
        if (!err && String(stdout).toLowerCase().includes(`"${EXE}"`)) {
          try { process.kill(left.pid); this.log(`stopped an engine left over from last time (process ${left.pid})`); } catch { /* gone meanwhile */ }
        }
        resolve();
      });
    });
  }
}

module.exports = {
  VARIANTS, variant, SETTING_DEFAULTS, CACHE_TYPES,
  detectGraphics, parseGraphics, chooseVariant, pickAssets, buildNumber,
  download, hashFile, freeSpace, extract, installed, checkUpdate, install,
  modelSettings, suggestContext, splitArgs, engineArgs, Engine, CLIENT,
  pictureLimit, pictureBoost, pictureParts,
};
