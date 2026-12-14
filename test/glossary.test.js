'use strict';
// Words the user explained: the file, which entries a message mentions, which word a card asks about, "X is Y" in a card.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const g = require('../src/glossary');
const bg = require('../src/background');
const backup = require('../src/backup');

const scratch = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'spot-gloss-')), 'glossary.md');

test('the file: entries added, replaced by a new meaning, and edited by hand', () => {
  const file = scratch();
  assert.deepStrictEqual(g.entries(file), []);
  assert.ok(g.add(file, 'MP105A', 'a salon code (the location)').ok);
  assert.ok(g.add(file, 'EDITH', "the client's ordering app").ok);
  assert.ok(g.add(file, 'mp105a', 'a salon code').ok); // the same word again: the meaning is replaced
  assert.deepStrictEqual(g.entries(file), [{ term: 'EDITH', meaning: "the client's ordering app" }, { term: 'mp105a', meaning: 'a salon code' }]);
  assert.strictEqual(g.add(file, 'X', '').ok, false);
  assert.strictEqual(g.add(file, 'X', 'y'.repeat(201)).ok, false);
  fs.appendFileSync(file, '- prijava: a login to the app\nnot an entry\n');
  assert.strictEqual(g.entries(file).length, 3);
  assert.match(fs.readFileSync(file, 'utf8'), /^# Words Spotlight knows/);
});

test('which entries a message mentions: the word, a code of the same family, an ending, a phrase', () => {
  const list = [{ term: 'MP105A', meaning: 'a salon code' }, { term: 'prijava', meaning: 'a login' }, { term: 'EDITH', meaning: 'an app' }, { term: 'red room', meaning: 'the big meeting room' }, { term: 'Ana', meaning: 'x' }];
  const found = g.find(list, 'Salon MP112B: broj prijave je mali. See you in the Red Room.');
  assert.deepStrictEqual(found.map((e) => [e.term, e.as || '']), [['MP105A', 'MP112B'], ['prijava', 'prijave'], ['red room', '']]);
  assert.deepStrictEqual(g.find(list, 'Banana, MP7, prijavljen, Edith Piaf'), [{ term: 'EDITH', meaning: 'an app' }]); // short words only whole; another code shape, a longer word: no
  assert.deepStrictEqual(g.lines(found), ['- MP112B (like MP105A): a salon code', '- prijave (like prijava): a login', '- red room: the big meeting room']);
});

test('the one word a card asks about: codes and capital-letter names, never common ones, skipped ones or a known family', () => {
  const text = 'treba mi salon (u ovoj formi MP105A); za EDITH';
  assert.strictEqual(g.unknown([], [], text), 'MP105A');
  assert.strictEqual(g.unknown([{ term: 'MP112B', meaning: 'salon' }], [], text), 'EDITH'); // the same family is known
  assert.strictEqual(g.unknown([], ['mp999z', 'edith'], text), ''); // skipping one code skips its family
  for (const plain of ['Send the PDF ASAP, thanks', 'Q1 numbers by 3pm', 'Order INV20260042 shipped', 'Meet at https://zoom.us/j/ABC123 or mail ANN@EXAMPLE.ORG', 'ok', 'URGENT: PLEASE CALL ABOUT THE XR200 TODAY']) {
    assert.strictEqual(g.unknown([], [], plain), '', plain);
  }
  assert.strictEqual(g.newPart('Earlier in this chat (background only…):\nYou (14:00): EDITH?\n\nNew messages:\nTom (14:01): MP105A'), 'Tom (14:01): MP105A');
});

test('"X is Y" typed into a card is saved only for a word of the message', () => {
  const text = 'Dragana: treba mi salon u formi MP105A, broj prijava';
  assert.deepStrictEqual(g.taught('MP105A is a salon code (the location)', text), { term: 'MP105A', meaning: 'a salon code (the location)' });
  assert.deepStrictEqual(g.taught('prijava ovdje znači login', text), { term: 'prijava', meaning: 'login' });
  assert.deepStrictEqual(g.taught('"MP105A" = salon', text), { term: 'MP105A', meaning: 'salon' });
  for (const q of ['is she happy?', 'what is MP105A?', 'EDITH is our app', 'this is wrong', 'to je ok', 'Summarize it']) assert.strictEqual(g.taught(q, text), null, q);
});

test('explained words go with the instructions of a summary and a follow-up, never with the message', () => {
  const item = { source: 'Teams', from: 'Tom', title: 'Chat', text: 'Salon MP112B?', terms: [{ term: 'MP105A', meaning: 'a salon code', as: 'MP112B' }] };
  const [system, user] = bg.summaryMessages(item);
  assert.match(system.content, /explained to you[\s\S]*- MP112B \(like MP105A\): a salon code$/);
  assert.doesNotMatch(user.content, /salon code/);
  assert.match(bg.followMessages(item, [], 'what is it?')[0].content, /MP112B \(like MP105A\)/);
  assert.doesNotMatch(bg.summaryMessages({ ...item, terms: [] })[0].content, /explained/);
});

test('the words travel with a backup', () => {
  const text = backup.pack({ config: {}, glossary: '- EDITH: an app\n' });
  assert.strictEqual(backup.unpack(text).glossary, '- EDITH: an app\n');
  assert.strictEqual(backup.unpack(backup.pack({ config: {} })).glossary, '');
});

test('a sign-in mail is never asked about: the code finder sees it, so main.js asks nothing', () => {
  const codes = require('../src/codes');
  const mail = { title: 'Your verification code', text: 'Your verification code is G7XK2P. It expires in 10 minutes.' };
  assert.strictEqual(g.unknown([], [], mail.text), 'G7XK2P'); // the word on its own would be asked about…
  assert.strictEqual(codes.find(mail, true), 'G7XK2P'); // …so prepareTerms checks for a code first and asks nothing
  assert.strictEqual(codes.find({ title: 'Table', text: 'Treba mi salon u formi MP105A' }, true), ''); // an ordinary mail still asks
});
