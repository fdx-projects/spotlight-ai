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

test('headings: a title, a section label, and a line that is only bold', () => {
  const html = markdown('# Cape Verra\n\n### History\nBuilt in 1871.\n\n**Visiting**\nOpen in **summer**.');
  assert.strictEqual(html, '<h2>Cape Verra</h2><h3>History</h3><p>Built in 1871.</p><h3>Visiting</h3><p>Open in <strong>summer</strong>.</p>');
  assert.strictEqual(markdown('It costs **12 euros** today.'), '<p>It costs <strong>12 euros</strong> today.</p>'); // bold inside a sentence stays a sentence
});

test('a sign with nothing after it yet is left out: the next bullet, a heading, bold', () => {
  const list = '### Visiting\n- Open from April\n- 198 steps';
  assert.equal(markdown(list + '\n-'), markdown(list));
  assert.equal(markdown(list + '\n- '), markdown(list));
  assert.equal(markdown('1. one\n2.'), markdown('1. one'));
  assert.equal(markdown('Text.\n\n###'), markdown('Text.'));
  assert.equal(markdown('Text.\n\n**'), markdown('Text.'));
  assert.equal(markdown('- '), '');
  assert.match(markdown(list + '\n- T'), /<li>T<\/li><\/ul>$/);
  // not inside a code block that is still being written
  assert.match(markdown('```\na\n-'), /a\n-/);
});

test('bold text still being written is bold from its first word, without stars', () => {
  assert.equal(markdown('It costs **12'), '<p>It costs <strong>12</strong></p>');
  assert.equal(markdown('It costs **12 euros '), '<p>It costs <strong>12 euros</strong></p>');
  assert.equal(markdown('It costs **'), '<p>It costs</p>');
  assert.equal(markdown('It costs *'), '<p>It costs</p>');
  assert.equal(markdown('It costs **12 euros*'), '<p>It costs <strong>12 euros</strong></p>'); // half of the closing pair
  assert.equal(markdown('It costs **12 euros** today'), '<p>It costs <strong>12 euros</strong> today</p>');
  assert.equal(markdown('- one\n- **two'), '<ul><li>one</li><li><strong>two</strong></li></ul>');
  assert.equal(markdown('**Done** above.\n\nNext **part** and **more'), '<p><strong>Done</strong> above.</p><p>Next <strong>part</strong> and <strong>more</strong></p>');
  assert.match(markdown('```\na **b'), /a \*\*b/); // code is left alone
  assert.equal(markdown('Prices may vary*'), '<p>Prices may vary*</p>'); // a footnote star is text
});

test('an answer with bullets never shows a raw dash, number or star while it is written', () => {
  const text = 'Here is what I found about **The Long Road** (2001):\n\n**Director & Writers:**\n- Directed by **Ann Lee**\n- Written by Bo Park and Cy Diaz\n\n**Main Cast:**\n- **Dana Fox** as Mia\n- **Eli Gray** as Tom\n\nIntro line:\n- first\n- second\n\n1. one\n2. two\n10. ten\n\nThe end.';
  for (let i = 1; i <= text.length; i++) {
    const html = markdown(text.slice(0, i));
    assert.ok(!/(<p>|<br>)\s*(-|\d+\.)(\s|<|$)/.test(html) && !/(<br>)\d+<\/p>$/.test(html) && !html.includes('*') && !html.includes('<p></p>'), `after ${JSON.stringify(text.slice(Math.max(0, i - 16), i))}: ${html.slice(-80)}`);
  }
  assert.match(markdown(text), /<p>Intro line:<\/p><ul><li>first<\/li><li>second<\/li><\/ul><ul><li>one<\/li><li>two<\/li><li>ten<\/li><\/ul><p>The end.<\/p>$/);
});
