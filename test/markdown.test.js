'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { markdown } = require('../renderer/markdown.js');

test('a table becomes real columns', () => {
  const html = markdown('Top three:\n\n| Name | Hours |\n|------|------:|\n| Ann **Lee** | 7:30 |\n| Bo | 2.5 |\n\nThat is all.');
  assert.match(html, /<p>Top three:<\/p><div class="table"><table><thead><tr><th>Name<\/th><th style="text-align:right">Hours<\/th><\/tr><\/thead>/);
  assert.match(html, /<tbody><tr><td>Ann <strong>Lee<\/strong><\/td><td style="text-align:right">7:30<\/td><\/tr><tr><td>Bo<\/td>/);
  assert.match(html, /<\/table><\/div><p>That is all.<\/p>$/);
  assert.ok(!html.includes('---'));
});

test('a table right under a line of text, short rows and a pipe inside a cell', () => {
  const html = markdown('Compare:\n| A | B | C |\n|---|---|---|\n| 1 | x \\| y |\nafter');
  assert.match(html, /^<p>Compare:<\/p><div class="table">/);
  assert.match(html, /<td>1<\/td><td>x \| y<\/td><td><\/td>/);
  assert.match(html, /<p>after<\/p>$/);
});

test('text with a pipe or a line of dashes alone is not a table, and cells are escaped', () => {
  assert.strictEqual(markdown('a | b'), '<p>a | b</p>');
  assert.ok(!markdown('Title\n-----').includes('<table'));
  assert.match(markdown('| a |\n|---|\n| <b> |'), /<td>&lt;b&gt;<\/td>/);
});
