'use strict';
// The built-in engine: which build suits a PC, which release files belong to it, how a model is started,
// what the model files on disk are and say about themselves, and downloads that continue and are checked.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const engine = require('../src/engine');
const store = require('../src/modelstore');

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'spotlight-engine-'));
test.after(() => fs.rmSync(scratch, { recursive: true, force: true }));

const asset = (name, size = 10) => ({ name, size, digest: `sha256:${'ab'.repeat(32)}`, browser_download_url: `https://example.test/${name}` });
const RELEASES = [
  { tag_name: 'v2.0.0', assets: [asset('llama-v2.0.0-ui.tar.gz')] }, // a release without Windows builds is passed over
  { tag_name: 'b200', draft: true, assets: [asset('llama-b200-bin-win-cpu-x64.zip')] },
  {
    tag_name: 'b150',
    assets: [
      asset('llama-b150-bin-win-cuda-13.5-x64.zip', 225), asset('cudart-llama-bin-win-cuda-13.5-x64.zip', 407),
      asset('llama-b150-bin-win-cuda-13.5-arm64.zip'), asset('cudart-llama-bin-win-cuda-13.5-arm64.zip'),
      asset('llama-b150-bin-win-cuda-12.4-x64.zip'), asset('cudart-llama-bin-win-cuda-12.4-x64.zip'),
      asset('llama-b150-bin-win-vulkan-x64.zip'), asset('llama-b150-bin-win-cpu-x64.zip'), asset('llama-b150-bin-ubuntu-x64.tar.gz'),
    ],
  },
  { tag_name: 'b100', assets: [asset('llama-b100-bin-win-cpu-x64.zip')] },
];

test('engine: the build follows the graphics card', () => {
  assert.strictEqual(engine.chooseVariant(null), 'vulkan');
  assert.strictEqual(engine.chooseVariant({ name: 'A card', driver: '621.01', memoryMB: 16000 }), 'cuda13');
  assert.strictEqual(engine.chooseVariant({ name: 'An older card', driver: '546.33', memoryMB: 8000 }), 'cuda12');
  assert.deepStrictEqual(engine.parseGraphics('Small Card, 600.10, 4096\r\nBig Card, 600.10, 16303\r\n'), { name: 'Big Card', driver: '600.10', memoryMB: 16303 });
  assert.strictEqual(engine.parseGraphics('not a card list'), null);
});

test('engine: the newest release that has the build, with its runtime file and checksum', () => {
  const cuda = engine.pickAssets(RELEASES, 'cuda13');
  assert.strictEqual(cuda.tag, 'b150');
  assert.strictEqual(cuda.engine.name, 'llama-b150-bin-win-cuda-13.5-x64.zip'); // not the arm64 one
  assert.strictEqual(cuda.runtime.name, 'cudart-llama-bin-win-cuda-13.5-x64.zip');
  assert.strictEqual(cuda.engine.sha256, 'ab'.repeat(32));
  assert.strictEqual(cuda.engine.size, 225);
  const cpu = engine.pickAssets(RELEASES, 'cpu');
  assert.strictEqual(cpu.tag, 'b150'); // the draft b200 does not count
  assert.strictEqual(cpu.runtime, null);
  assert.strictEqual(engine.pickAssets(RELEASES, 'nonsense'), null);
  assert.strictEqual(engine.pickAssets([{ tag_name: 'b1', assets: [asset('llama-b1-bin-win-cuda-13.5-x64.zip')] }], 'cuda13'), null); // the build without its runtime is no use
  assert.ok(engine.buildNumber('b13171') > engine.buildNumber('b9999'));
});

test('engine: settings are made safe and become the right options', () => {
  assert.deepStrictEqual(engine.modelSettings({ context: 'many', gpuLayers: -3, cacheType: 'zip', flashAttention: 'maybe', threads: 1e9, nonsense: 1 }), engine.modelSettings(undefined));
  assert.strictEqual(engine.modelSettings({}).context, 16384);
  assert.strictEqual(engine.modelSettings({}).temperature, 0.2);
  assert.strictEqual(engine.modelSettings({ temperature: 0.704 }).temperature, 0.7);
  assert.strictEqual(engine.modelSettings({ temperature: 5 }).temperature, 0.2);
  assert.strictEqual(engine.modelSettings({ temperature: 0 }).temperature, 0);
  // Until a context size is chosen, it follows what the card has left after the model, Windows and the speech model.
  const GB = 1073741824;
  assert.strictEqual(engine.suggestContext(3 * GB, 16303), 32768); // a small model on a 16 GB card
  assert.strictEqual(engine.suggestContext(6.1 * GB, 16303), 24576); // a 9B model with its picture part
  assert.strictEqual(engine.suggestContext(11.3 * GB, 16303), 16384); // a 20B model: little room left
  assert.strictEqual(engine.suggestContext(5 * GB, 8192), 16384); // an 8 GB card
  assert.strictEqual(engine.suggestContext(6 * GB, 24564), 32768); // a 24 GB card
  assert.strictEqual(engine.suggestContext(33 * GB, 16303), 16384); // larger than the card
  assert.strictEqual(engine.suggestContext(5 * GB, 0), 16384); // no card known
  const model = { id: 'Example-9B-Q4_K_M', path: 'D:\\models\\Example-9B-Q4_K_M.gguf', mmproj: 'D:\\models\\mmproj-Example-9B-F16.gguf' };
  assert.deepStrictEqual(engine.engineArgs(model, {}, { idleSeconds: 3600 }), [
    '-m', model.path, '--mmproj', model.mmproj, '--alias', model.id, '--jinja', '-np', '1', '--no-webui', '--cache-ram', '1024', '--ctx-checkpoints', '4', '-c', '16384', '--fit', 'on', '--sleep-idle-seconds', '3600',
  ]);
  const tuned = engine.engineArgs({ ...model, mmproj: '' }, { context: 0, gpuLayers: 20, threads: 8, flashAttention: 'on', cacheType: 'q8_0', keepInMemory: true, thinking: false, extra: '--top-k 20 --grammar-file "C:\\my files\\g.txt"' });
  assert.deepStrictEqual(tuned, [
    '-m', model.path, '--alias', model.id, '--jinja', '-np', '1', '--no-webui', '--cache-ram', '1024', '--ctx-checkpoints', '4', '--fit', 'off', '-ngl', '20', '-t', '8', '-fa', 'on', '-ctk', 'q8_0', '-ctv', 'q8_0', '--mlock',
    '--reasoning-budget', '0', '--top-k', '20', '--grammar-file', 'C:\\my files\\g.txt',
  ]);
  assert.ok(!tuned.includes('--mmproj') && !tuned.includes('-c'));
});

/** A small model file in the real format: the header facts, a word list to step over, then the prompt format. */
function gguf(facts) {
  const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
  const u64 = (n) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };
  const text = (s) => Buffer.concat([u64(Buffer.byteLength(s)), Buffer.from(s)]);
  const pairs = [
    [text('general.architecture'), u32(8), text(facts.architecture)],
    [text('general.name'), u32(8), text(facts.name)],
    [text(`${facts.architecture}.context_length`), u32(4), u32(facts.context)],
    [text(`${facts.architecture}.block_count`), u32(4), u32(32)],
    [text('tokenizer.ggml.tokens'), u32(9), u32(8), u64(3), text('a'), text('bb'), text('ccc')],
    [text('tokenizer.ggml.scores'), u32(9), u32(6), u64(3), Buffer.alloc(12)],
    [text('tokenizer.chat_template'), u32(8), text(facts.template)],
    [text('general.after'), u32(4), u32(1)],
  ];
  return Buffer.concat([Buffer.from('GGUF'), u32(3), u64(0), u64(pairs.length), ...pairs.flat()]);
}

test('models: files on disk become models; picture parts and later parts of a split model are not listed', () => {
  const dir = path.join(scratch, 'models');
  const a = path.join(dir, 'maker', 'Example-9B-GGUF');
  const b = path.join(dir, 'other', 'Big-GGUF');
  fs.mkdirSync(a, { recursive: true });
  fs.mkdirSync(b, { recursive: true });
  fs.writeFileSync(path.join(a, 'Example-9B-Q4_K_M.gguf'), gguf({ architecture: 'example', name: 'Example 9B', context: 131072, template: '{% if tools %}<tool_call>{% endif %}' }));
  fs.writeFileSync(path.join(a, 'mmproj-Example-9B-Q8_0.gguf'), 'x');
  fs.writeFileSync(path.join(a, 'mmproj-Example-9B-F16.gguf'), 'x');
  fs.writeFileSync(path.join(a, 'Example-9B-Q8_0.gguf.part'), 'half a download');
  fs.writeFileSync(path.join(b, 'Big-Q4_K_M-00001-of-00002.gguf'), 'x'.repeat(10));
  fs.writeFileSync(path.join(b, 'Big-Q4_K_M-00002-of-00002.gguf'), 'x'.repeat(5));
  fs.writeFileSync(path.join(b, 'plain.gguf'), gguf({ architecture: 'old', name: 'Plain', context: 2048, template: '{{ messages }}' }));
  fs.writeFileSync(path.join(b, 'notes.txt'), 'not a model');

  const models = store.scanModels(dir);
  assert.deepStrictEqual(models.map((m) => m.id), ['Big-Q4_K_M', 'Example-9B-Q4_K_M', 'plain']);
  const [big, example, plain] = models;
  assert.strictEqual(big.sizeBytes, 15); // both parts
  assert.strictEqual(big.mmproj, '');
  assert.strictEqual(example.quant, 'Q4_K_M');
  assert.strictEqual(path.basename(example.mmproj), 'mmproj-Example-9B-F16.gguf'); // the 16-bit picture part when there is a choice
  assert.deepStrictEqual(store.modelFacts(example.path), { name: 'Example 9B', architecture: 'example', maxContextLength: 131072, trainedForToolUse: true });
  assert.strictEqual(store.modelFacts(plain.path).trainedForToolUse, false);
  assert.strictEqual(store.modelFacts(plain.path).maxContextLength, 2048);
  assert.strictEqual(store.modelFacts(path.join(b, 'notes.txt')), null);
  assert.deepStrictEqual(store.scanModels(path.join(scratch, 'no such folder')), []);
});

test('models: Hugging Face file lists become versions, smallest first, with split files joined', () => {
  const lfs = (size, ch) => ({ size, oid: ch.repeat(64), pointerSize: 100 });
  const { versions, picturePart } = store.versionsFrom([
    { type: 'file', path: 'README.md', size: 2000 },
    { type: 'directory', path: 'extra' },
    { type: 'file', path: 'Example-9B-Q8_0.gguf', size: 9000, lfs: lfs(9000, 'a') },
    { type: 'file', path: 'Example-9B-Q4_K_M.gguf', size: 5000, lfs: lfs(5000, 'b') },
    { type: 'file', path: 'Example-9B-BF16-00002-of-00002.gguf', size: 8000, lfs: lfs(8000, 'c') },
    { type: 'file', path: 'Example-9B-BF16-00001-of-00002.gguf', size: 8000, lfs: lfs(8000, 'd') },
    { type: 'file', path: 'mmproj-Example-9B-BF16.gguf', size: 900, lfs: lfs(900, 'e') },
  ]);
  assert.deepStrictEqual(versions.map((v) => [v.quant, v.size, v.files.length]), [['Q4_K_M', 5000, 1], ['Q8_0', 9000, 1], ['BF16', 16000, 2]]);
  assert.strictEqual(versions[2].files[0].path, 'Example-9B-BF16-00001-of-00002.gguf');
  assert.strictEqual(versions[0].files[0].sha256, 'b'.repeat(64));
  assert.strictEqual(picturePart.path, 'mmproj-Example-9B-BF16.gguf');
  assert.strictEqual(store.fitOf(5 * 1073741824, 16303), 'fits');
  assert.strictEqual(store.fitOf(14.5 * 1073741824, 16303), 'tight');
  assert.strictEqual(store.fitOf(33 * 1073741824, 16303), 'large');
  assert.strictEqual(store.fitOf(5 * 1073741824, 0), '');
  assert.ok(store.validRepo('maker/Example-9B-GGUF') && !store.validRepo('../maker/x') && !store.validRepo('maker/x/y'));
});

test('downloads: an interrupted one continues, and a file with the wrong checksum is thrown away', async () => {
  const data = crypto.randomBytes(300000);
  const sum = crypto.createHash('sha256').update(data).digest('hex');
  const asked = [];
  const server = http.createServer((req, res) => {
    asked.push(req.headers.range || 'whole');
    const m = /bytes=(\d+)-/.exec(req.headers.range || '');
    const from = m ? Number(m[1]) : 0;
    res.writeHead(m ? 206 : 200, { 'Content-Length': data.length - from });
    res.end(data.subarray(from));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}/file.gguf`;
  try {
    const dest = path.join(scratch, 'dl', 'file.gguf');
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(`${dest}.part`, data.subarray(0, 100000)); // what an earlier attempt left
    const seen = [];
    await engine.download(url, dest, { size: data.length, sha256: sum, onProgress: (done, total) => seen.push([done, total]) });
    assert.deepStrictEqual(asked, ['bytes=100000-']);
    assert.ok(fs.readFileSync(dest).equals(data));
    assert.ok(!fs.existsSync(`${dest}.part`));
    assert.deepStrictEqual(seen[seen.length - 1], [data.length, data.length]);

    const bad = path.join(scratch, 'dl', 'bad.gguf');
    await assert.rejects(engine.download(url, bad, { size: data.length, sha256: '0'.repeat(64) }), /checksum/);
    assert.ok(!fs.existsSync(bad) && !fs.existsSync(`${bad}.part`));
  } finally {
    server.close();
  }
});

test('engine: what is installed is read from its folder, and nothing is reported for a broken one', () => {
  const dir = path.join(scratch, 'engine');
  assert.strictEqual(engine.installed(dir), null);
  fs.mkdirSync(path.join(dir, 'cuda13-b150'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'runtime-cuda13'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'installed.json'), JSON.stringify({ variant: 'cuda13', tag: 'b150', folder: 'cuda13-b150', runtime: 'runtime-cuda13' }));
  assert.strictEqual(engine.installed(dir), null); // the program itself is missing
  fs.writeFileSync(path.join(dir, 'cuda13-b150', 'llama-server.exe'), '');
  assert.deepStrictEqual(engine.installed(dir), { variant: 'cuda13', tag: 'b150', exe: path.join(dir, 'cuda13-b150', 'llama-server.exe'), runtimeDir: path.join(dir, 'runtime-cuda13') });
  // a folder name in the file cannot point outside the engine folder
  fs.writeFileSync(path.join(dir, 'installed.json'), JSON.stringify({ variant: 'cpu', tag: 'b1', folder: '..\\..\\Windows\\System32', runtime: '' }));
  assert.strictEqual(engine.installed(dir), null);
});

test('two requests arriving together start one engine, and a changed model replaces it', async () => {
  const { Engine } = require('../src/engine');
  const engine = new Engine({ log: () => {}, pidFile: path.join(os.tmpdir(), `spot-engine-${process.pid}.json`) });
  const started = [];
  let stopped = 0;
  engine.start = async (spec) => { await new Promise((r) => setTimeout(r, 20)); started.push(spec.model); engine.child = {}; };
  engine.stop = async () => { await new Promise((r) => setTimeout(r, 5)); if (engine.child) stopped++; engine.child = null; };
  const a = { exe: 'x', args: ['-m', 'a'], model: 'a' };
  await Promise.all([engine.ensure(a), engine.ensure(a), engine.ensure(a)]);
  assert.deepStrictEqual(started, ['a']);
  await engine.ensure(a);
  assert.deepStrictEqual(started, ['a']);
  await Promise.all([engine.ensure({ exe: 'x', args: ['-m', 'b'], model: 'b' }), engine.ensure(a)]);
  assert.deepStrictEqual(started, ['a', 'b', 'a']);
  assert.strictEqual(stopped, 2);
});

test('a model started with a small picture limit is loaded again with a proper one', async () => {
  const { Engine, pictureLimit, pictureBoost, pictureParts } = require('../src/engine');
  const said = ['load_hparams: image max tokens is capped to 280 by default, the model supports up to 1120', 'something else'];
  assert.deepStrictEqual(pictureLimit(said), { now: 280, max: 1120 });
  assert.strictEqual(pictureLimit(['nothing about pictures']), null);
  assert.strictEqual(pictureBoost({ now: 280, max: 1120 }, ['-m', 'a']), 512);
  assert.strictEqual(pictureBoost({ now: 2116, max: 4096 }, ['-m', 'a']), 0); // already larger: left alone
  assert.strictEqual(pictureBoost({ now: 280, max: 1120 }, ['-m', 'a', '--image-max-tokens', '300']), 0); // the user's own choice stands
  assert.strictEqual(pictureBoost(null, []), 0);

  const engine = new Engine({ log: () => {}, pidFile: path.join(os.tmpdir(), `spot-engine-p-${process.pid}.json`) });
  const started = [];
  engine.start = async (spec) => { started.push(spec.args.join(' ')); engine.child = {}; if (spec.model === 'small' && !spec.args.includes('--image-max-tokens')) engine.pictureCap = pictureLimit(said); };
  engine.stop = async () => { engine.child = null; engine.signature = ''; };
  const small = { exe: 'x', args: ['-m', 'small'], model: 'small' };
  await engine.ensure(small);
  assert.deepStrictEqual(started, ['-m small', '-m small --image-max-tokens 512']);
  assert.strictEqual(engine.pictureTokens, 512);
  await engine.ensure(small); // the same request again: nothing restarts
  assert.strictEqual(started.length, 2);
  await engine.ensure({ exe: 'x', args: ['-m', 'other'], model: 'other' });
  assert.strictEqual(engine.pictureTokens, 0); // said nothing: not known
  await engine.ensure(small); // learnt: one start, not two
  assert.deepStrictEqual(started.slice(3), ['-m small --image-max-tokens 512']);

  // the whole screen: in parts only for a model with a small picture limit
  assert.strictEqual(pictureParts(4096, 1152, 512), 4);
  assert.strictEqual(pictureParts(1920, 1080, 512), 2);
  assert.strictEqual(pictureParts(3440, 1440, 512), 3);
  assert.strictEqual(pictureParts(1080, 1920, 512), 1);
  assert.strictEqual(pictureParts(4096, 1152, 2116), 1);
  assert.strictEqual(pictureParts(4096, 1152, 0), 1);
});
