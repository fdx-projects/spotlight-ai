'use strict';
const test = require('node:test');
const assert = require('node:assert');
const lang = require('../src/lang');
const asked = require('../src/asked');

test.beforeEach(() => lang.use(['en', 'hr']));

test('dark or light mode comes from the user when they say to switch one on', () => {
  for (const s of ['upali tamni način rada', 'uključi tamnu temu', 'turn on dark mode', 'switch dark mode on please']) assert.strictEqual(asked.themeAsked(s), 'dark', s);
  for (const s of ['upali svijetli način rada', 'turn on light mode']) assert.strictEqual(asked.themeAsked(s), 'light', s);
  for (const s of ['ugasi tamni način rada', 'turn off dark mode', 'it is too dark, change the theme', 'turn on light mode instead of dark mode', 'turn on the wifi', '']) assert.strictEqual(asked.themeAsked(s), '', s);
});

test('the day of a calendar listing comes from the user when the model left it out', () => {
  const now = new Date(2026, 11, 15, 10, 0); // a Tuesday
  assert.strictEqual(asked.dayAsked('što imam u kalendaru sutra?', '', 1, now), '2026-12-16');
  assert.strictEqual(asked.dayAsked('what is on tomorrow?', '2026-12-15', undefined, now), '2026-12-16');
  assert.strictEqual(asked.dayAsked('am I free on Friday afternoon?', '', 1, now), '2026-12-18');
  assert.strictEqual(asked.dayAsked('what is on tomorrow?', '2026-12-16', 1, now), '', 'the model had it right');
  assert.strictEqual(asked.dayAsked('what is on tomorrow?', '2026-12-18', 1, now), '', 'the model chose another day');
  assert.strictEqual(asked.dayAsked('am I free on Friday?', '', 7, now), '', 'Friday is among the days asked for');
  assert.strictEqual(asked.dayAsked('what is on today?', '', 1, now), '');
  assert.strictEqual(asked.dayAsked('am I free tomorrow or on Friday?', '', 1, now), '', 'two days: left alone');
  assert.strictEqual(asked.dayAsked('when is my next meeting?', '', 1, now), '');
});

test('a document asked for by name is looked for in the user\'s files first', () => {
  assert.deepStrictEqual(asked.ownFileWords('nađi mi ponudu za Hotel Jadran', 'Hotel Jadran ponuda'), ['hotel', 'jadran']);
  assert.deepStrictEqual(asked.ownFileWords('find the invoice from Northwind', 'Northwind invoice'), ['northwind']);
  for (const s of ['pronađi na internetu ponudu za Hotel Jadran', 'search the web for the Northwind contract', 'who won the Champions League final?', 'show me pictures of Split', 'best price for a Sony WH-1000XM5']) assert.deepStrictEqual(asked.ownFileWords(s, 'Hotel Jadran'), [], s);
  assert.deepStrictEqual(asked.ownFileWords('koje računalo da kupim za Split', 'Split računalo'), [], 'a computer is not an invoice');
  assert.deepStrictEqual(asked.ownFileWords('find my invoice', 'invoice'), [], 'nothing left to look for');
});

test('a text handed back instead of translated is seen, also a little reworded', () => {
  const mail = 'Hi Petra, thanks for the offer. The price is fine, but we need delivery by 22 January at the latest. Could you check with the warehouse and let me know by Wednesday?';
  assert.ok(asked.comesBack(mail, mail));
  assert.ok(asked.comesBack('Hi Petra, thanks for sending the offer. The price is fine, but we would need delivery by 22 January at the latest. Could you check with the warehouse and let me know by Wednesday?', mail));
  assert.ok(!asked.comesBack('Pozdrav Petra, hvala na ponudi. Cijena je u redu, ali trebamo isporuku najkasnije do 22. siječnja. Možeš li provjeriti u skladištu i javiti mi do srijede?', mail));
  assert.ok(!asked.comesBack('Good morning, Ivana', 'Dobro jutro, Ivana'));
  assert.ok(!asked.comesBack('', mail));
});

test('a bill for a month is said to arrive in the next one, only when the user named both', () => {
  assert.match(asked.billMonths('find my gas bill for November 2024 and tell me the amount'), /for November 2024 is likely the mail of December 2024/);
  assert.match(asked.billMonths('compare the October 2026 gas bill to October 2025'), /October 2026 is likely the mail of November 2026, the one for October 2025 is likely the mail of November 2025/);
  assert.match(asked.billMonths('koliko je iznosio račun za plin za prosinac 2025?'), /December 2025 is likely the mail of January 2026/);
  assert.match(asked.billMonths('can you compare Oct 2026 to Oct 2025', ['find my last 5 gas bills']), /for October 2025 is likely the mail of November 2025/);
  assert.match(asked.billMonths('create a yearly chart of my bills for 2026'), /January to December 2026 are likely the mails of February 2026 to January 2027/);
  assert.strictEqual(asked.billMonths('can you compare Oct 2026 to Oct 2025', ['hello']), '');
  for (const s of ['find my last gas bill', 'mail from Ann in November 2024', 'what came in 2024']) assert.strictEqual(asked.billMonths(s), '', s);
});

test('the months the user named', () => {
  assert.deepStrictEqual(asked.monthsNamed('can you create a yearly chart of my gas bills for 2026?'), ['2026']);
  assert.deepStrictEqual(asked.monthsNamed('compare Oct 2026 to Oct 2025'), ['2026-10', '2025-10']);
  assert.deepStrictEqual(asked.monthsNamed('compare my gas bills'), []);
});
