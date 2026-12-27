'use strict';
const test = require('node:test');
const assert = require('node:assert');
const lang = require('../src/lang');
const { monthsOf, choose, read, table, reach } = require('../src/readall');

lang.use(['en', 'hr']);
const now = new Date(2026, 11, 15);
const mail = (o) => ({ account: 'me@example.org', from: 'City Gas', address: 'bills@gas.example', subject: 'Your bill', date: now, ...o });
// the bill for a month comes on the 23rd of the next one
const bills = Array.from({ length: 26 }, (_, i) => mail({ date: new Date(2026, 10 - i, 23) }));
const month = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

test('months are read however they are written', () => {
  assert.deepStrictEqual(monthsOf(['2026-10', '2025-10']), ['2025-10', '2026-10']);
  assert.strictEqual(monthsOf('2026').length, 12);
  assert.deepStrictEqual(monthsOf(['2025-11 to 2026-02']), ['2025-11', '2025-12', '2026-01', '2026-02']);
  assert.deepStrictEqual(monthsOf(['October 2026', 'listopad 2025']), ['2025-10', '2026-10']);
  assert.deepStrictEqual(monthsOf(['2026-01..2026-03', '2026-13', 'soon']), ['2026-01', '2026-02', '2026-03']);
  assert.deepStrictEqual(monthsOf(undefined), []);
});

test('the mails that can hold a month are opened, of every series and nothing else', () => {
  const shop = mail({ from: 'Shop', address: 'hi@shop.example', subject: 'Your parcel', date: new Date(2026, 10, 2) });
  const all = [...bills, shop];
  const october = choose(all, { months: ['2025-10', '2026-10'] }).mails.map((m) => month(m.date));
  assert.ok(october.includes('2026-11') && october.includes('2025-11')); // where the two bills are
  assert.ok(october.length <= 6, String(october));
  assert.ok(!choose(all, { months: monthsOf('2026') }).mails.includes(shop));
  for (const k of ['02', '06', '11']) assert.ok(choose(all, { months: monthsOf('2026') }).mails.some((m) => month(m.date) === `2026-${k}`));
  assert.deepStrictEqual(choose(all, { months: [], last: 5 }).mails, bills.slice(0, 5));
  assert.deepStrictEqual(choose([shop], { months: [], last: 5 }).mails, [shop]); // no series at all: what there is
});

test('figures and dates count only when the document has them', () => {
  const text = 'Račun za plin\nObračunsko razdoblje: 01.10.2026 - 31.10.2026\nPotrošnja: 233 m3\nUkupno za platiti: 125,22 EUR\nIzdano 23.11.2026';
  const answer = (o) => JSON.stringify({ document: 'gas bill', from: '2026-10-01', to: '2026-10-31', values: ['125,22 EUR', '233 m3'], ...o });
  assert.deepStrictEqual(read(answer(), text, ['total', 'usage']), { document: 'gas bill', months: ['2026-10'], values: ['125,22 EUR', '233 m3'] });
  assert.deepStrictEqual(read(answer({ values: ['152,22 EUR', 'much'] }), text, ['total', 'usage']).values, ['', '']);
  assert.deepStrictEqual(read(answer({ from: '2026-09-01', to: '2026-09-30' }), text, ['total', 'usage']).months, []); // September is not in it
  assert.deepStrictEqual(read(answer({ from: '', to: '' }), text, ['total', 'usage']).months, []);
  assert.deepStrictEqual(read('no form at all', text, ['total']), { document: '', months: [], values: [''] });
  // from the middle of one month to the middle of the next; a quarter; a month written as a word
  assert.deepStrictEqual(read(answer({ from: '2026-09-28', to: '2026-10-27' }), '28.09.2026 - 27.10.2026', ['x']).months, ['2026-10']);
  assert.deepStrictEqual(read(answer({ from: '2026-01-01', to: '2026-03-31' }), '1.1.2026 - 31.3.2026', ['x']).months, ['2026-01', '2026-02', '2026-03']);
  assert.deepStrictEqual(read(answer({ from: '2026-10-01', to: '2026-10-31' }), 'Payslip for October 2026', ['x']).months, ['2026-10']);
});

test('the list is by month, says what is missing and what is not over yet', () => {
  const row = (k, value, o = {}) => ({ mail: mail({}), file: `Bill_${k}.pdf`, document: 'gas bill', months: k ? [k] : [], values: [value], ...o });
  const months = monthsOf('2026');
  const rows = months.filter((k) => !['2026-05', '2026-11', '2026-12'].includes(k)).reverse().map((k) => row(k, `${Number(k.slice(5))}0 EUR`));
  const { text, missing, count } = table([...rows, row('2025-12', '99 EUR'), row('', '7 EUR'), { mail: mail({}), error: 'it is locked' }], { months, figures: ['total'], now });
  assert.strictEqual(count, 9);
  assert.deepStrictEqual(missing, ['2026-05', '2026-11']);
  assert.match(text, /\n1\. January 2026: total: 10 EUR \(gas bill, City Gas, Bill_2026-01\.pdf\)\n2\. February 2026/);
  assert.match(text, /No document was found for: May 2026, November 2026\./);
  assert.match(text, /Not over yet, so without a document: December 2026\./);
  assert.ok(!text.includes('99 EUR')); // a month nobody asked for
  assert.match(text, /period is not certain:\n- no period named/);
  assert.match(text, /could not be read: it is locked/);
  // without months: a hole between the first and the last is said too
  assert.match(table([row('2026-08', '1 EUR'), row('2026-10', '2 EUR')], { months: [], figures: ['total'], now }).text, /No document was found for: September 2026/);
});

test('the search reaches back to the first month and not past the last', () => {
  assert.deepStrictEqual(reach([], now), { days: 0, before: null });
  const { days, before } = reach(['2025-10'], now);
  assert.ok(days > 436 && days < 445, String(days));
  assert.ok(before > new Date(2025, 11, 31) && before < new Date(2026, 1, 1));
  assert.strictEqual(reach(['2026-10'], now).before, null);
});

test('totals and the difference between two years come with the list, also when the years were read one after the other', () => {
  const row = (k, value, o = {}) => ({ mail: mail({}), file: 'Bill.pdf', document: 'gas bill', months: [k], values: [value], ...o });
  const figures = ['total'];
  const first = table([row('2026-01', '10,50 EUR'), row('2026-02', '20.25 EUR')], { months: monthsOf('2026-01 to 2026-02'), figures, now });
  assert.match(first.text, /City Gas, total, 2026: total 30\.75 EUR, from 2 values; average 15\.38 EUR; highest February/);
  assert.ok(!/against/.test(first.text));
  const earlier = first.good.map((r) => ({ ...r, figures }));
  const second = table([row('2025-01', '30 EUR'), row('2025-02', '5 EUR'), row('2025-03', '7 EUR')], { months: monthsOf('2025-01 to 2025-03'), figures, earlier, now });
  assert.match(second.text, /2025: total 42 EUR, from 3 values/);
  assert.match(second.text, /2026 against 2025, only the 2 that both have: 35\.00 EUR in 2025, 30\.75 EUR in 2026, so 2026 is lower by 4\.25 EUR/);
  assert.match(second.text, /January -19\.50 \(-65\.00 %\), February \+15\.25 \(\+305\.00 %\)/);
  // the same bill sent twice counts once; two different ones for a month are not added up; senders stay apart
  assert.match(table([row('2026-01', '10 EUR'), row('2026-01', '10 EUR'), row('2026-02', '5 EUR')], { months: [], figures, now }).text, /total 15 EUR, from 2 values/);
  assert.match(table([row('2026-01', '10 EUR'), row('2026-01', '11 EUR'), row('2026-02', '5 EUR')], { months: [], figures, now }).text, /not added up, because January 2026 has two documents/);
  const power = { mail: mail({ from: 'City Power' }) };
  const two = table([row('2026-01', '1 EUR'), row('2026-02', '2 EUR'), row('2026-01', '50 EUR', power), row('2026-02', '60 EUR', power)], { months: [], figures, now }).text;
  assert.match(two, /City Gas, total, 2026: total 3 EUR/);
  assert.match(two, /City Power, total, 2026: total 110 EUR/);
});

test('two senders of one year are compared month by month', () => {
  const row = (k, value, from) => ({ mail: mail({ from }), file: 'Bill.pdf', document: 'bill', months: [k], values: [value] });
  const { text } = table([row('2026-01', '10 EUR', 'City Gas'), row('2026-02', '40 EUR', 'City Gas'), row('2026-01', '25 EUR', 'City Power'), row('2026-02', '30 EUR', 'City Power')], { months: [], figures: ['total'], now });
  assert.match(text, /City Power 2026 against City Gas 2026, only the 2 that both have: 50 EUR in City Gas 2026, 55 EUR in City Power 2026/);
  assert.match(text, /City Power 2026 is higher in 1 \(January\) and lower in 1 \(February\)/);
});
