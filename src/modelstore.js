'use strict';
/**
 * Model files for the built-in engine: which ones are on this PC, what each can do, and getting
 * more from Hugging Face (search, the files of one model, download with resume and checksum).
 *
 * Models are GGUF files. The folder layout is "<publisher>/<model>/<file>.gguf", the same LM Studio
 * uses, so one folder can serve both. A file whose name starts with "mmproj" is the part that lets
 * the model next to it see pictures; it is attached to that model and not listed by itself.
 *
 * No Electron in here, so the tests can load it.
 */
const fs = require('fs');
const path = require('path');
const { download, CLIENT } = require('./engine');

const HUB = (process.env.SPOTLIGHT_AI_HUB_URL || 'https://huggingface.co').replace(/\/+$/, '');
// With nothing typed, the list shows what is most downloaded from this publisher: plain conversions of the
// makers' own models, each with its picture part, and none of the altered variants a general list is full of.
const STARTER_PUBLISHER = 'lmstudio-community';

const PART = /-(\d{5})-of-(\d{5})\.gguf$/i; // a model split over several files
const isPicturePart = (name) => /^mmproj/i.test(path.basename(name));

/** "Q4_K_M", "Q8_0", "BF16"… from a file name; '' when it carries none. */
function quantOf(name) {
  const m = path.basename(name).replace(PART, '.gguf').match(/(?:^|[-._])((?:I?Q\d+(?:_[A-Z0-9]+)*)|BF16|F16|F32|MXFP\d+)\.gguf$/i);
  return m ? m[1].toUpperCase() : '';
}

/** Of several picture parts, the one to use: the 16-bit one when there is a choice (small file, full quality). */
function pickPicturePart(names) {
  const list = names.filter(isPicturePart).sort();
  return list.find((n) => /f16/i.test(n)) || list[0] || '';
}

// ---------------------------------------------------------------- what is on this PC

/**
 * The models under `folder`: [{ id, path, mmproj, sizeBytes, quant }], by name.
 * id is the file name without ".gguf" (and without the part number of a split model).
 */
function scanModels(folder, maxDepth = 4) {
  const found = [];
  const walk = (dir, depth) => {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    const files = entries.filter((e) => e.isFile() && /\.gguf$/i.test(e.name)).map((e) => e.name);
    const mmproj = pickPicturePart(files);
    for (const name of files) {
      if (isPicturePart(name)) continue;
      const part = name.match(PART);
      if (part && part[1] !== '00001') continue; // the engine opens the other parts by itself
      const parts = part ? files.filter((f) => f.replace(PART, '') === name.replace(PART, '')) : [name];
      let sizeBytes = 0;
      for (const f of parts) try { sizeBytes += fs.statSync(path.join(dir, f)).size; } catch { /* vanished */ }
      found.push({ id: name.replace(PART, '.gguf').replace(/\.gguf$/i, ''), path: path.join(dir, name), mmproj: mmproj ? path.join(dir, mmproj) : '', sizeBytes, quant: quantOf(name) });
    }
    if (depth < maxDepth) for (const e of entries) if (e.isDirectory() && !e.name.startsWith('.')) walk(path.join(dir, e.name), depth + 1);
  };
  if (folder) walk(folder, 0);
  // Two files with one name (the same model from two publishers): tell them apart by their folder.
  const seen = new Map();
  for (const m of found) seen.set(m.id.toLowerCase(), (seen.get(m.id.toLowerCase()) || 0) + 1);
  for (const m of found) if (seen.get(m.id.toLowerCase()) > 1) m.id = `${m.id} (${path.basename(path.dirname(path.dirname(m.path))) || path.basename(path.dirname(m.path))})`;
  return found.sort((a, b) => a.id.localeCompare(b.id));
}

// ---------------------------------------------------------------- what a model file says about itself

const GGUF_LIMIT = 96 * 1048576; // the facts wanted sit before or just after the word list, well inside this

/** Reads a file front to back in pieces; throws 'short' at the end of the file or of the limit. */
class Reader {
  constructor(fd) {
    this.fd = fd;
    this.at = 0;
    this.buf = Buffer.alloc(0); // a window of the file, refilled as reading moves on
    this.start = 0;
  }

  bytes(n) {
    if (this.at + n > GGUF_LIMIT) throw new Error('short');
    if (this.at < this.start || this.at + n > this.start + this.buf.length) {
      const chunk = Buffer.alloc(Math.max(n, 1048576));
      const got = fs.readSync(this.fd, chunk, 0, chunk.length, this.at);
      if (got < n) throw new Error('short');
      this.buf = chunk.subarray(0, got);
      this.start = this.at;
    }
    const from = this.at - this.start;
    this.at += n;
    return this.buf.subarray(from, from + n);
  }

  skip(n) { this.at += n; if (this.at > GGUF_LIMIT) throw new Error('short'); }
  u32() { return this.bytes(4).readUInt32LE(0); }
  u64() { return Number(this.bytes(8).readBigUInt64LE(0)); }
  text(max = 4 * 1048576) {
    const length = this.u64();
    if (length > max) { this.skip(length); return ''; }
    return this.bytes(length).toString('utf8');
  }
}

const SIZES = { 0: 1, 1: 1, 2: 2, 3: 2, 4: 4, 5: 4, 6: 4, 7: 1, 10: 8, 11: 8, 12: 8 };

function ggufValue(r, type, wanted) {
  if (type === 8) return r.text();
  if (type === 9) { // a list: only stepped over
    const itemType = r.u32();
    const count = r.u64();
    if (itemType === 8) {
      for (let i = 0; i < count; i++) r.skip(r.u64());
    } else if (itemType === 9) {
      for (let i = 0; i < count; i++) ggufValue(r, 9, false);
    } else {
      r.skip(count * (SIZES[itemType] || 0));
    }
    return undefined;
  }
  const size = SIZES[type];
  if (!size) throw new Error('short');
  if (!wanted) { r.skip(size); return undefined; }
  const buf = r.bytes(size);
  if (type === 4) return buf.readUInt32LE(0);
  if (type === 5) return buf.readInt32LE(0);
  if (type === 10) return Number(buf.readBigUInt64LE(0));
  if (type === 11) return Number(buf.readBigInt64LE(0));
  return undefined;
}

/**
 * Facts from a model file's own header: { name, architecture, maxContextLength, trainedForToolUse }.
 * Whatever cannot be read stays empty/0/null; a file that is not a model gives null.
 */
function readModelFacts(file) {
  let fd;
  try { fd = fs.openSync(file, 'r'); } catch { return null; }
  const facts = { name: '', architecture: '', maxContextLength: 0, trainedForToolUse: null };
  try {
    const r = new Reader(fd);
    if (r.bytes(4).toString('latin1') !== 'GGUF') return null;
    r.u32(); // format version
    r.u64(); // number of tensors
    const count = r.u64();
    for (let i = 0; i < count; i++) {
      const key = r.text(4096);
      const type = r.u32();
      const numeric = /\.context_length$/.test(key);
      const value = ggufValue(r, type, numeric);
      if (key === 'general.name' && typeof value === 'string') facts.name = value;
      else if (key === 'general.architecture' && typeof value === 'string') facts.architecture = value;
      else if (numeric && Number(value) > 0) facts.maxContextLength = Number(value);
      else if (key === 'tokenizer.chat_template' && typeof value === 'string') {
        facts.trainedForToolUse = /\btools?\b|tool_call/i.test(value); // the model's own prompt format has a place for tools
        break; // nothing wanted comes after it
      }
    }
  } catch { /* the rest stays unknown */ } finally {
    fs.closeSync(fd);
  }
  return facts;
}

const factsCache = new Map();
/** readModelFacts, remembered until the file changes. */
function modelFacts(file) {
  let stamp = '';
  try { const s = fs.statSync(file); stamp = `${s.size}:${s.mtimeMs}`; } catch { return null; }
  const hit = factsCache.get(file);
  if (hit && hit.stamp === stamp) return hit.facts;
  const facts = readModelFacts(file);
  factsCache.set(file, { stamp, facts });
  return facts;
}

// ---------------------------------------------------------------- Hugging Face

async function hub(pathAndQuery, signal) {
  let res;
  try {
    res = await fetch(`${HUB}${pathAndQuery}`, { headers: { 'User-Agent': CLIENT }, signal: signal || AbortSignal.timeout(20000) });
  } catch (err) {
    throw new Error(err.name === 'TimeoutError' ? 'Hugging Face did not answer in time.' : 'Hugging Face could not be reached. Check the internet connection.');
  }
  if (res.status === 404) throw new Error('Hugging Face has no model of that name.');
  if (res.status === 401 || res.status === 403) throw new Error('That model needs a Hugging Face account, so it cannot be downloaded from here.');
  if (!res.ok) throw new Error(`Hugging Face did not answer the question (${res.status}).`);
  return res.json();
}

/** Models that match the words, most downloaded first: [{ repo, downloads, likes }]. No words: a starter list. */
async function searchModels(words, signal) {
  const q = String(words || '').trim();
  const query = q ? `search=${encodeURIComponent(q)}` : `author=${STARTER_PUBLISHER}`;
  const list = await hub(`/api/models?${query}&filter=gguf&sort=downloads&direction=-1&limit=${q ? 25 : 15}`, signal);
  return (Array.isArray(list) ? list : []).filter((m) => m && typeof m.id === 'string' && !m.private && !m.gated)
    .map((m) => ({ repo: m.id, downloads: Number(m.downloads) || 0, likes: Number(m.likes) || 0 }));
}

/**
 * The downloadable versions of one model, smallest first, out of Hugging Face's file list:
 * { versions: [{ name, quant, size, files: [{ path, size, sha256 }] }], picturePart: { path, size, sha256 } | null }
 */
function versionsFrom(tree) {
  const files = (Array.isArray(tree) ? tree : []).filter((f) => f && f.type === 'file' && /\.gguf$/i.test(f.path))
    .map((f) => ({ path: f.path, size: Number((f.lfs && f.lfs.size) || f.size) || 0, sha256: f.lfs && /^[0-9a-f]{64}$/i.test(f.lfs.oid || '') ? f.lfs.oid.toLowerCase() : '' }));
  const groups = new Map();
  for (const f of files) {
    if (isPicturePart(f.path)) continue;
    const name = f.path.replace(PART, '.gguf');
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(f);
  }
  const versions = [...groups].map(([name, parts]) => ({ name: path.posix.basename(name), quant: quantOf(name), size: parts.reduce((n, f) => n + f.size, 0), files: parts.sort((a, b) => a.path.localeCompare(b.path)) }))
    .sort((a, b) => a.size - b.size);
  const chosen = pickPicturePart(files.map((f) => f.path));
  return { versions, picturePart: files.find((f) => f.path === chosen) || null };
}

const validRepo = (repo) => /^[\w.-]+\/[\w.-]+$/.test(String(repo));

async function repoVersions(repo, signal) {
  if (!validRepo(repo)) throw new Error('A model is named like publisher/model.');
  return versionsFrom(await hub(`/api/models/${repo}/tree/main?recursive=true`, signal));
}

/**
 * Download one version of a model (and its picture part) into "<folder>/<publisher>/<model>/".
 * onProgress({ name, done, total }) counts bytes across all the files. Resolves with the model file's path.
 */
async function downloadModel(repo, version, picturePart, folder, { onProgress, signal } = {}) {
  if (!validRepo(repo)) throw new Error('A model is named like publisher/model.');
  const dir = path.join(folder, ...repo.split('/'));
  const wanted = [...version.files, ...(picturePart ? [picturePart] : [])];
  const total = wanted.reduce((n, f) => n + f.size, 0);
  let before = 0;
  for (const file of wanted) {
    const name = path.basename(file.path);
    if (!/^[\w.()+-]+\.gguf$/i.test(name)) throw new Error(`Unexpected file name: ${name}`);
    const dest = path.join(dir, name);
    let have = -1;
    try { have = fs.statSync(dest).size; } catch { /* not there */ }
    if (have !== file.size) {
      const url = `${HUB}/${repo}/resolve/main/${file.path.split('/').map(encodeURIComponent).join('/')}`;
      await download(url, dest, { size: file.size, sha256: file.sha256, signal, onProgress: (done) => onProgress && onProgress({ name, done: before + done, total }) });
    }
    before += file.size;
    if (onProgress) onProgress({ name, done: before, total });
  }
  return path.join(dir, path.basename(version.files[0].path));
}

/**
 * How a version sits on a graphics card with `memoryMB` of memory: 'fits' with room for a conversation,
 * 'tight', or 'large' (part of it would run on the processor, which is much slower). '' when the memory is unknown.
 */
function fitOf(sizeBytes, memoryMB) {
  if (!memoryMB || !sizeBytes) return '';
  const needMB = sizeBytes / 1048576;
  if (needMB + 2500 <= memoryMB) return 'fits';
  if (needMB + 800 <= memoryMB) return 'tight';
  return 'large';
}

module.exports = { scanModels, readModelFacts, modelFacts, quantOf, pickPicturePart, searchModels, versionsFrom, repoVersions, downloadModel, fitOf, validRepo, STARTER_PUBLISHER };
