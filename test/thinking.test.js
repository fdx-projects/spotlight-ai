'use strict';
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const thinking = require('../src/thinking');

test('a model whose template refuses both thinking switches is asked with the first alone, and remembered', async () => {
  const seen = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => { body += d; });
    req.on('end', () => {
      const kwargs = JSON.parse(body).chat_template_kwargs || {};
      seen.push(kwargs);
      if ('reasoning_effort' in kwargs) { res.writeHead(500); res.end('Error: Jinja Exception: Conflicting thinking settings: enable_thinking=false with reasoning_effort=low.'); } else { res.writeHead(200); res.end('ok'); }
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}/v1/chat/completions`;
  const ask = (model, builtIn = true) => thinking.post(url, { headers: { 'content-type': 'application/json' }, body: { model, messages: [] }, model, think: false, builtIn });
  try {
    assert.strictEqual((await ask('picky')).status, 200);
    assert.deepStrictEqual(seen, [{ enable_thinking: false, reasoning_effort: 'low' }, { enable_thinking: false }]);
    assert.strictEqual((await ask('picky')).status, 200); // no second try needed
    assert.strictEqual(seen.length, 3);
    thinking.refused.clear();
    seen.length = 0;
    assert.strictEqual((await ask('plain', false)).status, 200); // another server: no switches at all
    assert.deepStrictEqual(seen, [{}]);
  } finally { server.close(); }
});
