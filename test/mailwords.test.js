'use strict';
const test = require('node:test');
const assert = require('node:assert');
require('../src/lang').use(['en', 'hr']);
const { wordings, parse, format } = require('../src/mailwords');

const two = ['English', 'Croatian'];
const said = (o) => JSON.stringify({ given: 'words', names: [], English: [], Croatian: [], ...o });

test('the words in the other languages are searched too, without joining words or what was already given', () => {
  assert.deepStrictEqual(parse(said({ English: ['gas bill'], Croatian: ['račun za plin'] }), 'Gas bill', two), ['račun plin']);
  assert.deepStrictEqual(parse(said({ English: ['dentist'], Croatian: ['zubar', 'stomatolog'] }), 'dentist', two), ['zubar', 'stomatolog']);
  assert.deepStrictEqual(parse(said({ English: ['bill invoice'], Croatian: ['račun', 'račun za plin'] }), 'gas bill', two), ['račun plin']); // a wording of document words only would find every shop's mail
  assert.deepStrictEqual(parse(said({ English: ['gas bill', 'energy bill'], Croatian: ['račun za plin', 'račun za struju'] }), 'gas bill', two), ['račun plin']); // one wording of a phrase in each language
  assert.deepStrictEqual(parse(said({ English: ['invoice'], Croatian: ['račun'] }), 'bill', two), ['invoice', 'račun']); // unless that is all that was asked
  assert.deepStrictEqual(parse(said({ English: ['flight'], Croatian: ['let'] }), 'flight', two), ['let']); // short, but all there is
});

test('two halves of one wording are put together, two German compounds are not', () => {
  assert.deepStrictEqual(parse(said({ Croatian: ['narudžba', 'potvrda'] }), 'order confirmation', two), ['narudžba potvrda']);
  assert.deepStrictEqual(parse(JSON.stringify({ given: 'words', names: [], English: [], German: ['Mieterhöhung', 'Mietanpassung'] }), 'rent increase', ['English', 'German']), ['Mieterhöhung', 'Mietanpassung']);
});

test('a name is not translated, and one inside the words is kept', () => {
  assert.deepStrictEqual(parse(said({ given: 'name', Croatian: ['pošta'] }), 'Spacemail', two), []);
  assert.deepStrictEqual(parse(said({ names: ['Tom'], Croatian: ['ručak'] }), 'Tom lunch', two), ['Tom ručak']);
  assert.deepStrictEqual(parse(said({ names: ['Mallory'], Croatian: ['ručak'] }), 'Tom lunch', two), ['ručak']); // not a name the user gave
});

test('without a usable answer the search goes on with the given words, and an answer is kept', async () => {
  for (const bad of ['', 'sorry', '{"given":"words","Croatian":"x"}', '[]']) assert.deepStrictEqual(parse(bad, 'gas bill', two), []);
  let asked = 0;
  const find = wordings({ names: () => two, ask: async (messages, o) => { asked++; assert.strictEqual(messages[1].content, 'gas bill'); assert.deepStrictEqual(o.format, format(two)); return said({ Croatian: ['račun za plin'] }); } });
  assert.deepStrictEqual([await find('gas bill'), await find('gas bill'), asked], [['račun plin'], ['račun plin'], 1]);
  assert.deepStrictEqual(await find('ann@example.org'), []);
  const logged = [];
  assert.deepStrictEqual(await wordings({ names: () => two, ask: async () => { throw new Error('no model'); }, log: (t) => logged.push(t) })('gas bill'), []);
  assert.match(logged[0], /no model/);
  assert.deepStrictEqual(await wordings({ names: () => ['English'], ask: async () => assert.fail('nothing to translate') })('gas bill'), []);
});
