'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { amountOf, run } = require('../src/calc');
const { calculate } = require('../src/instant');

const of = (t) => { const a = amountOf(t); return a && [a.value, a.unit]; };
const calc = (args, texts) => run(args, { evaluate: calculate, texts });

test('amounts are read however they are written, and one that can be read two ways is not guessed', () => {
  assert.deepStrictEqual(of('1.234,56 EUR'), [1234.56, 'EUR']);
  assert.deepStrictEqual(of('1,318.64'), [1318.64, '']);
  assert.deepStrictEqual(of('148.52 EUR'), [148.52, 'EUR']);
  assert.deepStrictEqual(of('214,36€'), [214.36, 'EUR']);
  assert.deepStrictEqual(of('€ 45'), [45, 'EUR']);
  assert.deepStrictEqual(of('EUR =7,46'), [7.46, 'EUR']);
  assert.deepStrictEqual(of('1 234,50 EUR'), [1234.5, 'EUR']);
  assert.deepStrictEqual(of('1.234.567'), [1234567, '']);
  assert.deepStrictEqual(of('-0,83 EUR'), [-0.83, 'EUR']);
  assert.deepStrictEqual(of('−12 EUR'), [-12, 'EUR']);
  assert.deepStrictEqual(of('233 m3'), [233, 'm3']);
  assert.deepStrictEqual(of('233 m³'), [233, 'm3']);
  assert.deepStrictEqual(of('2.500 EUR'), [2500, 'EUR']);
  assert.deepStrictEqual(of('0.549 EUR'), [0.549, 'EUR']);
  assert.strictEqual(of('1.875 kWh'), null);
  assert.strictEqual(of('10 to 20 EUR'), null);
  assert.strictEqual(of('none'), null);
  assert.deepStrictEqual(of(12.5), [12.5, '']);
});

test('a list: total, average, highest and lowest, with missing values left out and not counted as zero', () => {
  const { text } = calc({ labels: ['January', 'February', 'March', 'April'], lists: [{ name: '2025', values: ['0,10 EUR', '0.20 EUR', '', '30 EUR'] }] });
  assert.match(text, /^2025: total 30\.30 EUR, from 3 values \(1 missing\); average 10\.10 EUR; highest April 30\.00 EUR; lowest January 0\.10 EUR\.\n/);
});

test('two lists are compared where both have a value, one by one', () => {
  const { text } = calc({ labels: ['January', 'February', 'March'], lists: [{ name: '2025', values: ['100', '', '50'] }, { name: '2026', values: ['40', '70', '65,50'] }] });
  assert.match(text, /2026 against 2025, only the 2 that both have: 150\.00 in 2025, 105\.50 in 2026, so 2026 is lower by 44\.50, -29\.7 %\./);
  assert.match(text, /Each one: January -60\.00 \(-[\d.]+ %\), March \+15\.50 \(\+[\d.]+ %\)\./);
  assert.match(text, /higher in 1 \(March\) and lower in 1 \(January\)/);
});

test('what cannot be added up is refused, with the reason', () => {
  assert.match(calc({ lists: [{ name: 'a', values: ['10 EUR', '5 m3'] }] }).text, /different units \(EUR, m3\)/);
  assert.match(calc({ lists: [{ name: 'a', values: ['1.875 kWh', '5 kWh'] }] }).text, /not clear as a number: 1\.875 kWh/);
  assert.match(calc({ labels: ['x', 'y'], lists: [{ name: 'a', values: ['1'] }] }).text, /1 values but there are 2 labels/);
  for (const args of [{}, { lists: [] }, { expression: 'delete everything' }, { lists: [{ name: 'a', values: ['', ''] }] }]) assert.strictEqual(calc(args).isError, true);
});

test('a plain sum, and a number that was never mentioned is pointed out', () => {
  assert.match(calc({ expression: '(80 + 45) / 2' }).text, /^\(80 \+ 45\) \/ 2 = 62\.5\n/);
  const said = ['January was 214,36€ and February 239,41€'];
  assert.ok(!/Careful/.test(calc({ lists: [{ name: 'a', values: ['214.36', '239,41'] }] }, said).text));
  assert.match(calc({ lists: [{ name: 'a', values: ['214.36', '293,41'] }] }, said).text, /Careful: 293\.41 stands nowhere in this conversation/);
});

test('a plain sum is checked for numbers copied wrong too, and shown without the computer\'s rounding', () => {
  const said = ['61,20 €, 48,75 € and 1.093,10 €', 'the total was 452.44'];
  const right = calc({ expression: '61.20 + 48,75 + 1093.10' }, said);
  assert.ok(!/Careful/.test(right.text));
  assert.match(calc({ expression: '61.20 + 47.85' }, said).text, /Careful: 47\.85 stands nowhere/);
  assert.ok(!/Careful/.test(calc({ expression: '452.44 / 12 * 1.25' }, said).text));
  assert.strictEqual(calc({ expression: '61.20 + 48.75 + 93.10 + 55.40 + 72.85 + 39.99 + 81.15' }).detail.split(' = ')[0], '452.44');
});

test('a number in a plain sum that can be read two ways is sent back', () => {
  for (const n of ['1.250', '1,250']) assert.match(calc({ expression: `${n} + 10` }).text, /can be read two ways\. Write 1250 if it is thousands, or 1\.2500/);
  assert.match(calc({ expression: '1250 + 10' }).text, /= 1260\n/);
  assert.match(calc({ expression: '1.2500 + 10' }).text, /= 11\.25\n/);
  assert.match(calc({ expression: '0.125 * 8' }).text, /= 1\n/);
});

test('numbers packed together in a chart are read one by one, and "null" is a missing value', () => {
  const { numbersIn } = require('../src/calc');
  const known = numbersIn(['"values":[162.35,112.4,58.27,null]', 'in all 1.318,64 EUR']);
  for (const n of [162.35, 112.4, 58.27, 1318.64]) assert.ok(known.has(n), String(n));
  assert.match(calc({ lists: [{ name: 'a', values: ['null', '5', null, '-'] }] }).text, /total 5, from 1 value \(3 missing\)/);
});

test('figures an answer holds and nobody gave are found; repeated, rounded and everyday numbers are not', () => {
  const { numbersIn, unsourced } = require('../src/calc');
  const known = numbersIn(['January 20,50 EUR, February 31.25 EUR, March 1.140,00 EUR', 'average 397.2517']);
  const of = (answer) => unsourced(answer, known);
  assert.deepStrictEqual(of('January 20.50 EUR and February 31,25 € make **52.75 EUR** (+14.3%).'), ['52.75', '14.3']);
  assert.deepStrictEqual(of('| 2025 | 20.50 | 31.25 | 52.75 |'), ['52.75']); // no currency beside it, but the answer is about known amounts
  assert.deepStrictEqual(of('January 20.50 EUR, March 1,140.00 EUR, on average 397.25 EUR.'), []);
  assert.deepStrictEqual(of('Paid on 15.12.2026 and due 22.12. for 20,50 EUR and 31,25 EUR, 2 of 3 bills.'), []);
  assert.deepStrictEqual(of('Pi is 3.14.'), []);
  assert.deepStrictEqual(of('See https://example.com/v/20.75 and ```js\nx = 99.95 € \n```'), []);
  assert.deepStrictEqual(of('```chart\n{"values":[20.5,31.25,52.75]}\n```'), ['52.75']); // a figure copied wrong into a chart
  assert.deepStrictEqual(of('```chart\n{"values":[20.5,31.25]}\n```\n\nTotal: 52.75 EUR'), ['52.75']); // what comes after a chart
  assert.deepStrictEqual(unsourced('It costs 12.50 EUR.', numbersIn(['hello, 3 files'])), []); // no figures in the conversation
});

test('a number copied wrong does not become a known one by being used', () => {
  const said = ['January 20,50 €, February 31,25 €'];
  const r = calc({ lists: [{ name: 'a', values: ['20.50', '32.15'] }] }, said);
  assert.ok(!r.figures.has(32.15) && r.figures.has(20.5) && r.figures.has(52.65));
});

test('values over time: each against the one before, also when the newest comes first; other lists have no such order', () => {
  const income = { name: 'Income', values: ['1000.00', '1100.50', '990.45'] };
  const want = /Income, change over time: 2023 to 2024 \+100\.50 \(\+10\.05 %\); 2024 to 2025 -110\.05 \(-10\.00 %\); over the whole time, 2023 to 2025 -9\.55 \(-0\.9[56] %\)\./;
  assert.match(calc({ labels: ['2023', '2024', '2025'], lists: [income] }).text, want);
  assert.match(calc({ labels: ['2025', '2024', '2023'], lists: [{ name: 'Income', values: [...income.values].reverse() }] }).text, want);
  assert.match(calc({ labels: ['May', 'June'], lists: [{ name: 'Gas', values: ['10', '12'] }] }).text, /May to June \+2 \(\+20\.00 %\)\./);
  assert.ok(!/over time/.test(calc({ labels: ['Rent', 'Food'], lists: [{ name: 'Costs', values: ['10', '12'] }] }).text));
  assert.ok(!/over time/.test(calc({ lists: [income] }).text));
});

test('a right difference of two amounts in the answer is left alone, a wrong one is not', () => {
  const { numbersIn, unsourced } = require('../src/calc');
  const known = numbersIn(['2024: 22.175,14 EUR, 2025: 22.320,80 EUR']);
  assert.deepStrictEqual(unsourced('From 22.175,14 EUR to 22.320,80 EUR: up 145,66 EUR (0,66 %).', known), []);
  assert.deepStrictEqual(unsourced('From 22.175,14 EUR to 22.320,80 EUR: up 154,66 EUR (0,66 %).', known), ['154,66', '0,66']);
  assert.deepStrictEqual(unsourced('From 22.175,14 EUR to 22.320,80 EUR: up 145,66 EUR (0,76 %).', known), ['0,76']);
  assert.deepStrictEqual(unsourced('It went up by 145,66 EUR.', known), ['145,66']); // without the amounts beside it there is nothing to check it by
});
