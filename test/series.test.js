'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { keyOf, skipped, note, withoutNote } = require('../src/series');

const at = (months) => new Date(2026, 10 - months, 7);
const mail = (o) => ({ account: 'me@example.org', from: 'City Gas', address: 'bills@gas.example', subject: 'Your bill', date: at(0), ...o });
const bills = Array.from({ length: 14 }, (_, i) => mail({ date: at(i) }));
const read = (list, numbers) => new Set(numbers.map((n) => keyOf(list[n - 1])));
const left = (list, numbers) => skipped(list, read(list, numbers), list[numbers[numbers.length - 1] - 1]).map((e) => e.number);

test('a mail left out of a series is noticed, in either direction and over two requests', () => {
  assert.deepStrictEqual(left(bills, [1, 2, 3, 4, 5, 7]), [6]);
  assert.deepStrictEqual(left(bills, [11, 10, 9, 7]), [8]);
  assert.deepStrictEqual(left(bills, [1, 2, 3, 6, 7, 9]), [4, 5, 8]);
  assert.deepStrictEqual(left(bills, [1, 2, 3, 4, 5, 6]), []);
  // a new list with other numbers: the mails are the same ones
  const later = [mail({ from: 'Ann', address: 'ann@example.org', subject: 'Lunch', date: at(-1) }), ...bills];
  assert.deepStrictEqual(skipped(later, read(bills, [1, 2, 3, 4, 5, 7]), bills[6]).map((e) => e.number), [7]);
});

test('what was left out on purpose is not mentioned', () => {
  assert.deepStrictEqual(left(bills, [1, 13]), []); // this October against the last
  assert.deepStrictEqual(left(bills, [1, 2, 3, 4, 5, 13]), []); // a long stretch is a choice
  assert.deepStrictEqual(left(bills, [2, 3, 4, 5]), []); // the ends are nobody's gap
  assert.deepStrictEqual(left(bills, [1, 3]), []); // two mails are not a series
  // mail of another kind in between, also from the same address
  const mixed = bills.slice();
  mixed.splice(3, 0, mail({ from: 'Steam', address: 'no-reply@steam.example', subject: 'Your purchase' }), mail({ from: 'City Power', subject: 'Your bill' }), mail({ subject: 'Planned works in your street' }));
  assert.deepStrictEqual(left(mixed, [1, 2, 3, 7, 8]), []);
});

test('subjects with a number or a month in them are one series', () => {
  const slips = ['June', 'May', 'April', 'March', 'February', 'January'].map((m, i) => mail({ subject: `Payslip no. ${90 - i} for ${m} 2026`, date: at(i + 4) }));
  assert.deepStrictEqual(left(slips, [1, 2, 4, 5]), [3]);
});

test('the note names the mail, and is taken out again before a document is summed up', () => {
  const text = note(bills, read(bills, [1, 2, 3, 4, 5, 7]), bills[6]);
  assert.match(text, /^\[Left out so far: number 6 of 7 Jun 2026, though .* read it too .*\]$/);
  assert.strictEqual(note(bills, read(bills, [1, 2, 3, 4, 5, 6, 7]), bills[5]), '');
  assert.strictEqual(withoutNote(`Bill.pdf:\nTotal 10 EUR\n\n${text}`), 'Bill.pdf:\nTotal 10 EUR');
});
