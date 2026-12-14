'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { Agent } = require('../src/agent');

/** A turn that used `steps` tools, each returning `chars` characters, the way a long search does. */
function turn(question, steps, chars, answer) {
  const messages = [{ role: 'user', content: question }];
  for (let i = 0; i < steps; i++) {
    messages.push({ role: 'assistant', content: '', tool_calls: [{ id: `call_${i}`, type: 'function', function: { name: 'search_documents', arguments: `{"query":"try ${i}"}` } }] });
    messages.push({ role: 'tool', tool_call_id: `call_${i}`, content: `result ${i}: ${'x'.repeat(chars)}` });
  }
  messages.push({ role: 'assistant', content: answer });
  return messages;
}

test('"continue" after a long turn still knows what was asked and tried', () => {
  const agent = new Agent({});
  agent.history = [...turn('which document mentions a 30 day notice', 20, 5800, 'Stopped: step limit reached.'), { role: 'user', content: 'yea continue' }];
  agent.trimHistory();
  const h = agent.history;
  assert.strictEqual(h[0].content, 'which document mentions a 30 day notice');
  assert.strictEqual(h[h.length - 1].content, 'yea continue');
  assert.strictEqual(h.length, 43); // nothing dropped
  assert.strictEqual(h.filter((m) => m.tool_calls).length, 20);
  const results = h.filter((m) => m.role === 'tool');
  assert.ok(results[0].content.startsWith('result 0: xxx'));
  assert.ok(results.some((m) => /removed to save space/.test(m.content)));
  assert.ok(JSON.stringify(h).length < 40000);
});

test('a history that fits is left alone', () => {
  const agent = new Agent({});
  const before = [...turn('list my downloads', 2, 3000, 'Here they are.'), { role: 'user', content: 'and the biggest?' }];
  agent.history = structuredClone(before);
  agent.trimHistory();
  assert.deepStrictEqual(agent.history, before);
});

test('only as many old results are shortened as needed, oldest first, and never the current request', () => {
  const agent = new Agent({});
  agent.history = [...turn('first', 6, 5800, 'done'), { role: 'user', content: 'x'.repeat(2000) }];
  agent.trimHistory();
  const results = agent.history.filter((m) => m.role === 'tool');
  assert.ok(/removed to save space/.test(results[0].content));
  assert.ok(!/removed to save space/.test(results[5].content));
  assert.strictEqual(agent.history[agent.history.length - 1].content.length, 2000);
});

test('when shortening is not enough, the oldest whole turns go', () => {
  const agent = new Agent({});
  const long = (n) => ({ role: 'assistant', content: `${n} `.repeat(10000) });
  agent.history = [{ role: 'user', content: 'one' }, long('a'), { role: 'user', content: 'two' }, long('b'), { role: 'user', content: 'three' }];
  agent.trimHistory();
  assert.deepStrictEqual(agent.history.map((m) => m.content.slice(0, 5)), ['two', 'b b b', 'three']);
});

test('with a known context size the conversation is kept to what fits in it', () => {
  // 16,384 tokens, 5,000 of them instructions and tools, 3,000 kept free: about 23,000 characters of conversation.
  const small = new Agent({ settings: () => ({ contextTokens: 16384 }) });
  small.baseTokens = 5000;
  assert.strictEqual(small.contextChars(), Math.floor((16384 - 5000 - 3000) * 2.8));
  small.history = [...turn('tell me about this mouse', 2, 6000, 'It is a mouse.'), ...turn('any competitors?', 3, 6000, 'Several.'), { role: 'user', content: 'how does it compare to the other one?' }];
  small.trimHistory();
  assert.ok(small.historyChars() <= small.contextChars());
  assert.strictEqual(small.history[small.history.length - 1].content, 'how does it compare to the other one?');
  assert.ok(small.history.some((m) => /removed to save space/.test(m.content))); // older pages shortened

  // The same conversation with twice the context is left whole.
  const large = new Agent({ settings: () => ({ contextTokens: 32768 }) });
  large.baseTokens = 5000;
  const before = [...turn('tell me about this mouse', 2, 6000, 'It is a mouse.'), ...turn('any competitors?', 3, 6000, 'Several.'), { role: 'user', content: 'how does it compare to the other one?' }];
  large.history = structuredClone(before);
  large.trimHistory();
  assert.deepStrictEqual(large.history, before);

  // No context size known (another server with its own setting): the fixed limit as before.
  assert.strictEqual(new Agent({ settings: () => ({}) }).contextChars(), 0);
  assert.strictEqual(new Agent({}).contextChars(), 0);
});

test('documents attached to a request leave with it, and the turn being answered is never cut', () => {
  const agent = new Agent({ settings: () => ({ contextTokens: 8192 }) });
  agent.baseTokens = 5000;
  agent.history = [
    ...turn('an old question', 2, 4000, 'An old answer.'),
    { role: 'user', fromFiles: true, content: 'This is the document I attached to my next message.\n\n' + 'd'.repeat(9000) },
    { role: 'user', content: 'what does it say?' },
  ];
  agent.trimHistory();
  assert.strictEqual(agent.history.length, 2); // the old turn went; the document stayed with its question
  assert.strictEqual(agent.history[0].fromFiles, true);
  assert.strictEqual(agent.history[1].content, 'what does it say?');
});

test('messages go out in an order every chat template accepts', () => {
  const { alternate } = require('../src/agent');
  const picture = [{ type: 'text', text: 'This is the picture.' }, { type: 'image_url', image_url: { url: 'data:x' } }];
  const sent = alternate([
    { role: 'user', content: 'From the attached file: totals' },
    { role: 'user', content: 'what is the total?' },
    { role: 'assistant', content: '', tool_calls: [{ id: 'c1', type: 'function', function: { name: 'look_at_screen', arguments: '{}' } }] },
    { role: 'tool', tool_call_id: 'c1', content: 'Took a picture.' },
    { role: 'user', content: picture },
    { role: 'user', content: 'and the date?' },
  ]);
  assert.deepStrictEqual(sent.map((m) => m.role), ['user', 'assistant', 'tool', 'assistant', 'user']);
  assert.strictEqual(sent[0].content, 'From the attached file: totals\n\nwhat is the total?');
  assert.strictEqual(sent[4].content.length, 3); // the picture message and the question after it, as one
  assert.deepStrictEqual(sent[4].content[2], { type: 'text', text: 'and the date?' });
  // an ordinary conversation is left exactly as it is
  const plain = [{ role: 'user', content: 'hi' }, { role: 'assistant', content: 'hello' }, { role: 'user', content: 'bye' }];
  assert.deepStrictEqual(alternate(plain), plain);
});

test('past chats: the newest request and its answer, and a chat taken up again', () => {
  const agent = new Agent({});
  agent.history = [
    ...turn('first question', 0, 0, 'first answer'),
    { role: 'user', fromFiles: true, content: 'This is the document I attached to my next message.\n\nsome text' },
    ...turn('what does it say?\n\n(Attached: a document, whose text is in my previous message.)', 2, 50, '<think>hm</think>It says hello.'),
  ];
  assert.deepStrictEqual(agent.lastTurn(), { q: 'what does it say?\n\n(Attached: a document, whose text is in my previous message.)', a: 'It says hello.', picture: false });
  // a screenshot look_at_screen took is not the user's request; the user's own picture is
  agent.history.push({ role: 'user', fromUser: true, content: [{ type: 'text', text: 'what is this?' }, { type: 'image_url', image_url: { url: 'data:' } }] });
  agent.history.push({ role: 'user', content: [{ type: 'text', text: 'This is the picture of the screen' }, { type: 'image_url', image_url: { url: 'data:' } }] });
  agent.history.push({ role: 'assistant', content: 'A cat.' });
  assert.deepStrictEqual(agent.lastTurn(), { q: 'what is this?', a: 'A cat.', picture: true });
  agent.dropOldImages(false); // pictures gone: the request's own words still count
  assert.deepStrictEqual(agent.lastTurn(), { q: 'what is this?', a: 'A cat.', picture: true });

  agent.restore([{ q: 'summarize my mail', a: 'Ann asks for the report.' }, { q: 'thanks', a: '' }], { outside: true });
  assert.deepStrictEqual(agent.history, [
    { role: 'user', content: 'summarize my mail' },
    { role: 'assistant', content: 'Ann asks for the report.', fromPast: true },
    { role: 'user', content: 'thanks' },
  ]);
  agent.restore([{ q: 'hi', a: 'hello' }]);
  assert.deepStrictEqual(agent.history[1], { role: 'assistant', content: 'hello' });
});
