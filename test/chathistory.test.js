'use strict';
// Past chats: what is kept, the list and its search, the limits, and that the file is written only through seal/open.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { ChatHistory, titleOf, groupOf } = require('../src/chathistory');

const scratch = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'chats-')), 'chats.dat');
// a stand-in for Windows' encryption: reversible, and plainly not the JSON itself
const seal = (text) => Buffer.from(Buffer.from(text, 'utf8').toString('base64').split('').reverse().join(''), 'utf8');
const open = (data) => Buffer.from(data.toString('utf8').split('').reverse().join(''), 'base64').toString('utf8');

test('a chat keeps the words and answers, gets its name from the first request, and moves to the top', () => {
  const file = scratch();
  const h = new ChatHistory({ file, seal, open });
  const a = h.addTurn(null, { q: 'How tall is the tallest mountain in the Alps?', a: 'Mont Blanc, about 4,806 m.' }, {}, 1000);
  const b = h.addTurn(null, { q: 'Set a timer for ten minutes', a: 'Timer set.' }, {}, 2000);
  assert.notStrictEqual(a, b);
  assert.deepStrictEqual(h.list('', 2000).map((c) => c.id), [b, a]);
  assert.strictEqual(h.addTurn(a, { q: 'And in the Pyrenees?\n\n(Attached: a document, whose text is in my previous message.)', a: 'Aneto, 3,404 m.', files: ['notes.txt'] }, {}, 3000), a);
  const chat = h.get(a);
  assert.strictEqual(chat.title, 'How tall is the tallest mountain in the Alps?');
  assert.deepStrictEqual(chat.turns[1], { q: 'And in the Pyrenees?', a: 'Aneto, 3,404 m.', files: ['notes.txt'] }); // the app's note about attachments is not the user's words
  assert.deepStrictEqual(h.list('', 3000).map((c) => c.id), [a, b]);
  // nothing said: nothing kept
  assert.strictEqual(h.addTurn(null, { q: ' ', a: '' }, {}, 4000), null);
  assert.strictEqual(h.list('', 4000).length, 2);
});

test('the file on disk is sealed, comes back whole, and is not written without seal/open', () => {
  const file = scratch();
  const h = new ChatHistory({ file, seal, open });
  const id = h.addTurn(null, { q: 'What is the capital of Australia?', a: 'Canberra.' }, { outside: true }, 1000);
  assert.ok(!fs.readFileSync(file, 'utf8').includes('Canberra'));
  const again = new ChatHistory({ file, seal, open });
  again.start(2000);
  assert.strictEqual(again.get(id).turns[0].a, 'Canberra.');
  assert.strictEqual(again.get(id).outside, true);
  // without encryption nothing reaches the disk
  const plainFile = scratch();
  const plain = new ChatHistory({ file: plainFile });
  plain.addTurn(null, { q: 'hello', a: 'hi' }, {}, 1000);
  assert.strictEqual(fs.existsSync(plainFile), false);
  assert.strictEqual(plain.list('', 1000).length, 1); // still listed while the app runs
  // a file that cannot be read starts an empty list
  fs.writeFileSync(file, 'not sealed');
  const broken = new ChatHistory({ file, seal, open });
  broken.start(2000);
  assert.deepStrictEqual(broken.chats, []);
});

test('outside text sticks to a chat once it was there', () => {
  const h = new ChatHistory({ file: scratch(), seal, open });
  const id = h.addTurn(null, { q: 'summarize my last mail', a: 'Ann asks for the report.' }, { outside: true }, 1000);
  h.addTurn(id, { q: 'thanks', a: 'You are welcome.' }, { outside: false }, 2000);
  assert.strictEqual(h.get(id).outside, true);
});

test('at most 100 chats, none older than the keeping time, and the oldest turns go first', () => {
  const h = new ChatHistory({ file: scratch(), seal, open, max: 3, keepMs: 10000 });
  const ids = [1, 2, 3, 4].map((n) => h.addTurn(null, { q: `question ${n}`, a: `answer ${n}` }, {}, n * 1000));
  assert.deepStrictEqual(h.list('', 4000).map((c) => c.id), [ids[3], ids[2], ids[1]]);
  assert.deepStrictEqual(h.list('', 12500).map((c) => c.id), [ids[3], ids[2]]); // the one from 2,000 is over 10 s old
  const long = new ChatHistory({ file: scratch(), seal, open });
  let id = null;
  for (let n = 0; n < 90; n++) id = long.addTurn(id, { q: `q${n}`, a: `a${n}` }, {}, 1000 + n);
  assert.strictEqual(long.get(id).turns.length, 80);
  assert.strictEqual(long.get(id).turns[0].q, 'q10');
  assert.strictEqual(long.get(id).title, 'q0'); // the name stays the first request's
});

test('search finds every word in titles, questions and answers, accents folded', () => {
  const h = new ChatHistory({ file: scratch(), seal, open });
  const a = h.addTurn(null, { q: 'Recipe for crème brûlée', a: 'You need cream, sugar and eggs.' }, {}, 1000);
  h.addTurn(null, { q: 'Weather tomorrow', a: 'Sunny, 21 °C.' }, {}, 2000);
  assert.deepStrictEqual(h.list('creme sugar', 3000).map((c) => c.id), [a]);
  assert.deepStrictEqual(h.list('creme rain', 3000), []);
  assert.strictEqual(h.list('', 3000).length, 2);
});

test('remove and clear', () => {
  const file = scratch();
  const h = new ChatHistory({ file, seal, open });
  const a = h.addTurn(null, { q: 'one', a: '1' }, {}, 1000);
  h.addTurn(null, { q: 'two', a: '2' }, {}, 2000);
  h.remove(a);
  assert.deepStrictEqual(h.list('', 3000).map((c) => c.title), ['two']);
  h.clear();
  assert.deepStrictEqual(h.list('', 3000), []);
  assert.strictEqual(fs.existsSync(file), false);
});

test('names and groups', () => {
  assert.strictEqual(titleOf('  short   one  '), 'short one');
  assert.strictEqual(titleOf(''), 'Chat');
  const long = titleOf('Please compare the three offers for the new office printers and tell me which one is cheapest over five years');
  assert.ok(long.length <= 61 && long.endsWith('…') && !/\s…$/.test(long), long);
  const noon = new Date(2026, 11, 14, 12).getTime();
  assert.strictEqual(groupOf(new Date(2026, 11, 14, 0, 5).getTime(), noon), 'Today');
  assert.strictEqual(groupOf(new Date(2026, 11, 13, 23, 50).getTime(), noon), 'Yesterday');
  assert.strictEqual(groupOf(new Date(2026, 11, 9).getTime(), noon), 'This week');
  assert.strictEqual(groupOf(new Date(2026, 11, 1).getTime(), noon), 'Earlier');
});
