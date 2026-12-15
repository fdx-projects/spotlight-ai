'use strict';
const test = require('node:test');
const assert = require('node:assert');
const chart = require('../renderer/chart.js');
global.chartHtml = chart.chartHtml; // the page has it as a plain script
const { markdown } = require('../renderer/markdown.js');

const block = (o) => `\`\`\`chart\n${typeof o === 'string' ? o : JSON.stringify(o)}\n\`\`\``;
const bills = { type: 'bar', title: 'Bills', unit: 'EUR', labels: ['May', 'June', 'July'], series: [{ name: 'Gas', values: [38.52, 15.2, 12.81] }] };
const count = (html, what) => html.split(what).length - 1;
const sound = (html) => { assert.ok(!/NaN|undefined|Infinity/.test(html), html); assert.ok(!/\sstyle=/.test(html)); return html; };

test('figures however the model writes them', () => {
  for (const [given, want] of [[12.5, 12.5], ['12.5', 12.5], ['118,26 EUR', 118.26], ['1,234', 1234], ['1.234,56', 1234.56], ['1,234.56', 1234.56], ['12 500', 12500], ['-3', -3], [null, null], ['n/a', null], ['', null]]) assert.strictEqual(chart.chartNumber(given), want, String(given));
  assert.deepStrictEqual(chart.chartTicks(0, 118.26), [0, 50, 100, 150]);
  assert.deepStrictEqual(chart.chartTicks(0, 0), [0, 0.25, 0.5, 0.75, 1]);
  assert.ok(chart.chartTicks(-7, 22)[0] <= -7);
});

test('bar, line and pie are drawn with every figure', () => {
  let html = sound(markdown(`Here it is:\n\n${block(bills)}\n\nJuly was lowest.`));
  assert.strictEqual(count(html, 'class="mark"'), 3);
  for (const s of ['<p>Here it is:</p>', '>Bills<', '38.52 EUR', '12.81 EUR', '<p>July was lowest.</p>']) assert.ok(html.includes(s), s);
  html = sound(markdown(block({ ...bills, type: 'line', series: [{ name: 'A', values: [1, null, 3] }, { name: 'B', values: [2, 2, 2] }] })));
  assert.strictEqual(count(html, 'class="line"'), 2);
  assert.ok(html.includes('chart-legend') && html.includes('no figure'));
  html = sound(markdown(block({ ...bills, type: 'pie' })));
  assert.strictEqual(count(html, 'class="mark"'), 3);
  assert.ok(html.includes('>58%<'));
  // slices written as a series each, the names instead of labels
  html = sound(markdown(block({ type: 'pie', unit: 'EUR', series: [{ name: 'Rent', values: [650] }, { name: 'Food', values: [420.5] }] })));
  assert.ok(count(html, 'class="mark"') === 2 && html.includes('>Rent<') && html.includes('420.50 EUR'));
  // many slices: the five largest and the rest together
  html = sound(chart.chartHtml(JSON.stringify({ type: 'pie', labels: 'abcdefghij'.split(''), series: [{ values: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] }] })));
  assert.strictEqual(count(html, 'class="mark"'), 6);
  assert.ok(html.includes('Other (5)'));
});

test('odd input: one point, zeros, negatives, long names, too few values, many series', () => {
  for (const type of ['bar', 'line', 'pie']) {
    for (const values of [[5], [0], [-4], [0, 0, 0], [-3, 4, 5], [1e7, 2e7], [0.001, 0.002], [7, 7, 7]]) {
      sound(chart.chartHtml(JSON.stringify({ type, labels: values.map((_v, i) => `L${i}`), series: [{ values }] })));
      sound(chart.chartHtml(JSON.stringify({ type, labels: values.map((_v, i) => `A rather long name for number ${i}`), series: [{ values }, { values }] })));
    }
  }
  const many = chart.chartSpec(JSON.stringify({ type: 'line', labels: ['a', 'b'], series: Array.from({ length: 9 }, (_, i) => ({ name: `s${i}`, values: [i] })) }));
  assert.deepStrictEqual([many.series.length, many.left, many.series[0].values], [6, 3, [0, null]]);
  assert.strictEqual(chart.chartSpec('{"type":"bar","labels":["a","b"],"values":[1,2],}').series[0].values[1], 2); // a comma too many, values without series
  assert.deepStrictEqual(chart.chartSpec('{"type":"bar","labels":["a","b"],"series":[1,2]}').series[0].values, [1, 2]);
});

test('a chart that cannot be drawn says so, and nothing the model writes becomes part of the page', () => {
  assert.match(markdown(block('{"type":"bar", oops')), /could not be drawn.*oops/);
  assert.match(markdown(block({ type: 'bar', labels: [], series: [] })), /could not be drawn/);
  const evil = '"><img src=x onerror=alert(1)>';
  for (const type of ['bar', 'line', 'pie']) {
    const html = markdown(block({ type, title: evil, unit: evil, labels: [evil, 'b'], series: [{ name: evil, values: [1, 2] }, { name: evil, values: [1, 2] }] }));
    assert.ok(!html.includes('<img'));
  }
});

test('while the block is being written there is a quiet place for it, never raw JSON', () => {
  const text = `Look:\n\n${block(bills)}\n\nDone.`;
  for (let i = text.indexOf('```') + 3; i < text.length; i++) {
    const html = markdown(text.slice(0, i));
    assert.ok(!/<pre>|labels|\{/.test(html), text.slice(0, i));
  }
  // the same block called "json"
  const json = text.replace('```chart', '```json');
  for (let i = json.indexOf('```') + 3; i <= json.length; i++) assert.ok(!/<pre>/.test(markdown(json.slice(0, i))), json.slice(0, i));
  assert.ok(markdown(json).includes('class="plot"'));
  assert.match(markdown('```json\n{"name": "x", "type": "module"}\n```'), /^<pre>/); // other JSON stays code
  assert.match(markdown('```js\nlet a = 1;\n```'), /^<pre><code>let a/); // other code stays code
});
