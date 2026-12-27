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
  // 16,384 tokens, 5,000 of them instructions and tools, 3,000 kept free: about 8,000 tokens of conversation.
  const words = (messages) => messages.map((m) => (m.role === 'tool' ? { ...m, content: m.content.replace(/x{4}/g, 'word ').slice(0, 6000) } : m));
  const small = new Agent({ settings: () => ({ contextTokens: 16384 }) });
  small.baseTokens = 5000;
  small.history = [...words([...turn('tell me about this mouse', 2, 12000, 'It is a mouse.'), ...turn('any competitors?', 6, 12000, 'Several.')]), { role: 'user', content: 'how does it compare to the other one?' }];
  small.trimHistory();
  assert.ok(small.promptTokens() <= 16384 - 3000);
  assert.strictEqual(small.history[small.history.length - 1].content, 'how does it compare to the other one?');
  assert.ok(small.history.some((m) => /removed to save space/.test(m.content))); // older pages shortened

  // The same conversation with twice the context is left whole.
  const large = new Agent({ settings: () => ({ contextTokens: 32768 }) });
  large.baseTokens = 5000;
  const before = [...words([...turn('tell me about this mouse', 2, 12000, 'It is a mouse.'), ...turn('any competitors?', 6, 12000, 'Several.')]), { role: 'user', content: 'how does it compare to the other one?' }];
  large.history = structuredClone(before);
  large.trimHistory();
  assert.deepStrictEqual(large.history, before);

  // No context size known (another server with its own setting): the fixed limit as before.
  assert.strictEqual(new Agent({ settings: () => ({}) }).contextTokens(), 0);
  assert.strictEqual(new Agent({}).contextTokens(), 0);
});

test('documents attached to a request leave with it, and the turn being answered is never cut', () => {
  const agent = new Agent({ settings: () => ({ contextTokens: 8192 }) });
  agent.baseTokens = 5000;
  agent.history = [
    ...turn('an old question', 2, 4000, 'An old answer.'),
    { role: 'user', fromFiles: true, content: 'This is the document I attached to my next message.\n\n' + 'word '.repeat(3000) },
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

// ---- a stand-in model server that counts tokens its own way and refuses what does not fit

const http = require('node:http');
const bill = (n) => [`Bill_${n}.pdf:`, '', ...Array.from({ length: 150 }, (_, i) => `${n}${i} = ${i},${n}7 EUR & %`)].join('\n');
const fits = (messages) => messages.reduce((n, m) => n + Math.ceil(String(m.content || '').length / 1.7) + (m.tool_calls ? 40 : 0), 0);

/** replies: per request, (messages) => a text, or { tool, args }. */
async function withServer(context, base, reply, run) {
  const seen = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => { body += d; }).on('end', () => {
      const { messages } = JSON.parse(body);
      const tokens = base + fits(messages.slice(1));
      seen.push({ tokens, messages });
      if (tokens > context) { res.statusCode = 400; return res.end(JSON.stringify({ error: { message: `request (${tokens} tokens) exceeds the available context size (${context} tokens)`, n_prompt_tokens: tokens } })); }
      const r = reply(messages, seen.length);
      const delta = typeof r === 'string' ? { content: r } : { tool_calls: [{ index: 0, id: `c${seen.length}`, function: { name: r.tool, arguments: JSON.stringify(r.args) } }] };
      return res.end(`data: ${JSON.stringify({ choices: [{ delta, finish_reason: 'stop' }], timings: { prompt_n: tokens, cache_n: 0, predicted_n: 5 } })}\n\ndata: [DONE]\n\n`);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try { await run(`http://127.0.0.1:${server.address().port}/v1`, seen); } finally { server.closeAllConnections(); server.close(); }
}
function agentAt(baseUrl, contextTokens, extra = {}) {
  const events = [];
  const agent = new Agent({
    settings: () => ({ baseUrl, model: 'm', maxSteps: 12, contextTokens }),
    mcp: { connect: async () => {}, tools: [], has: () => false },
    local: { specs: [{ function: { name: 'mail_attachment' } }], has: () => true, call: async (_n, args) => ({ text: bill(args.mail) }) },
    safetyCtx: { modelIsLocal: () => true, conversation: () => [] },
    confirm: async () => true,
    systemPrompt: () => 'Be brief.',
    emit: (name, data) => events.push([name, data]),
    ...extra,
  });
  agent.events = events;
  return agent;
}

test('six bills in a small context: each gives way to its key facts and nothing overruns', async () => {
  const size = Math.ceil(bill(1).length / 1.7);
  await withServer(10900 + 3000 + size * 3, 10900, (_m, n) => (n <= 6 ? { tool: 'mail_attachment', args: { action: 'read', mail: n } } : 'Compared.'), async (url, seen) => {
    const asked = [];
    const agent = agentAt(url, 10900 + 3000 + size * 3, { digest: async (text, request) => { asked.push(request); return `Total: ${text.split('\n', 1)[0]}`; } });
    await agent.run('compare my last 6 bills');
    assert.ok(!agent.events.some(([name]) => name === 'error'), JSON.stringify(agent.events.filter(([name]) => name === 'error')));
    assert.strictEqual(seen.length, 7);
    const results = agent.history.filter((m) => m.role === 'tool').map((m) => m.content);
    assert.strictEqual(results.length, 6);
    results.forEach((text, i) => assert.ok(text.includes(`Bill_${i + 1}.pdf`)));
    assert.match(results[0], /key facts:\]\nTotal: Bill_1\.pdf/);
    assert.ok(results[5].startsWith(bill(6))); // the newest is whole
    assert.ok(asked.every((r) => r === 'compare my last 6 bills'));
    assert.ok(!JSON.stringify(seen[6].messages).includes('"short"'));
  });
});

test('a request the server refuses as too long is shortened and asked again; with nothing to shorten the user is told', async () => {
  // Text the estimate takes for a third of its real size: only the server knows better.
  const odd = (n) => `File ${n}:\n${'abcdefghijklmnopqrstuvwxyz'.repeat(230)}`;
  const local = { specs: [], has: () => true, call: async (_n, args) => ({ text: odd(args.mail) }) };
  await withServer(9000, 500, (_m, n) => (n <= 3 ? { tool: 'mail_attachment', args: { action: 'read', mail: n } } : 'Done reading.'), async (url, seen) => {
    const agent = agentAt(url, 9000, { local });
    agent.baseTokens = 10;
    await agent.run('read these');
    assert.ok(!agent.events.some(([name]) => name === 'error'));
    assert.ok(seen.length >= 4);
  });
  await withServer(600, 500, () => 'never', async (url) => {
    const agent = agentAt(url, 600);
    agent.history = [{ role: 'user', content: 'hi' }, { role: 'assistant', content: 'hello' }];
    await agent.run('word '.repeat(400));
    assert.ok(agent.events.some(([name, data]) => name === 'error' && data.code === 'context'));
    assert.ok(!agent.history.some((m) => /word word/.test(m.content))); // the failed turn is forgotten
  });
});

test('the same document read twice is not put in twice; a mail list keeps its numbers when shortened', async () => {
  await withServer(60000, 1000, (_m, n) => (n <= 2 ? { tool: 'mail_attachment', args: { action: 'read', mail: 1 } } : 'ok'), async (url) => {
    const agent = agentAt(url, 60000);
    await agent.run('read it');
    const results = agent.history.filter((m) => m.role === 'tool').map((m) => m.content);
    assert.ok(results[0].startsWith(bill(1)));
    assert.match(results[1], /^Bill_1\.pdf:\nYou have read exactly this already/);
  });
  const agent = new Agent({ settings: () => ({ contextTokens: 8000 }) });
  agent.baseTokens = 5000;
  const list = ['16 mails:', ...Array.from({ length: 16 }, (_, i) => `${i + 1}. Ann — Bill ${i}\n   ${'the beginning of the mail '.repeat(30)}`)].join('\n');
  agent.history = [{ role: 'user', content: 'find my bills' }, { role: 'assistant', content: '', tool_calls: [{ id: 'a', function: { name: 'check_mail', arguments: '{}' } }] }, { role: 'tool', tool_call_id: 'a', content: list }, { role: 'user', content: 'and?' }];
  await agent.makeRoom();
  assert.match(agent.history[2].content, /^16 mails:\n1\. Ann — Bill 0\n2\. /);
  assert.match(agent.history[2].content, /\n16\. Ann — Bill 15\n/);
});

const cutOff = (messages) => messages.filter((m) => m.role === 'tool').length >= 3;

test('an answer cut off by a full context is asked for again from what was found, and a failure keeps it for another try', async () => {
  // The server fills up while answering as long as the tool results themselves are in the conversation
  const server = (always) => http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => { body += d; }).on('end', () => {
      const { messages } = JSON.parse(body);
      server.seen.push(messages);
      const n = messages.filter((m) => m.role === 'tool').length;
      const resumed = messages.some((m) => /^What I found and did so far/.test(m.content || ''));
      const full = cutOff(messages) || (resumed && always());
      const delta = full ? { content: 'The table beg' } : resumed ? { content: 'All compared.' } : { tool_calls: [{ index: 0, id: `c${n}`, function: { name: 'mail_attachment', arguments: JSON.stringify({ action: 'read', mail: n + 1 }) } }] };
      res.end(`data: ${JSON.stringify({ choices: [{ delta, finish_reason: full ? 'length' : 'stop' }], timings: { prompt_n: 7900, cache_n: 0, predicted_n: 5 } })}\n\ndata: [DONE]\n\n`);
    });
  });
  let fail = false;
  server.seen = [];
  const s = server(() => fail);
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${s.address().port}/v1`;
  const small = { local: { specs: [], has: () => true, call: async (_n, args) => ({ text: `Bill_${args.mail}.pdf:\nTotal ${args.mail}0 EUR` }) } };
  try {
    const agent = agentAt(url, 9000, small);
    await agent.run('compare my bills');
    assert.ok(!agent.events.some(([name]) => name === 'error'));
    assert.strictEqual(agent.events.filter(([name]) => name === 'answer').pop()[1].text, 'All compared.');
    for (const n of [1, 2, 3]) assert.match(JSON.stringify(server.seen[server.seen.length - 1]), new RegExp(`Bill_${n}.pdf:.{1,3}Total ${n}0 EUR`));

    // Documents that can be shortened first: the answer is cut off again after that, and only then is it put together
    const long = agentAt(url, 9000, { digest: async (text) => `Total: ${text.split('\n', 1)[0]}` });
    await long.run('compare my long bills');
    assert.ok(!long.events.some(([name]) => name === 'error'));
    assert.strictEqual(long.events.filter(([name]) => name === 'answer').pop()[1].text, 'All compared.');

    fail = true; // not even that fits
    const again = agentAt(url, 9000, small);
    again.history = [{ role: 'user', content: 'hi' }, { role: 'assistant', content: 'hello' }];
    await again.run('compare my bills');
    const error = again.events.find(([name]) => name === 'error')[1];
    assert.strictEqual(error.retry, true);
    assert.match(error.text, /Try again goes on from there/);
    assert.deepStrictEqual(again.history.map((m) => m.role), ['user', 'assistant', 'user', 'assistant']);
    assert.match(again.history[3].content, /Bill_1.pdf:\nTotal 10 EUR\n\nBill_2.pdf/);
    assert.strictEqual(require('../src/safety').outsideText(again.history), true); // still text from outside, for the safety rules
    fail = false;
    await again.run('compare my bills');
    assert.strictEqual(again.events.filter(([name]) => name === 'answer').pop()[1].text, 'All compared.');
  } finally { s.closeAllConnections(); s.close(); }
});

test('to make room an older mail list goes first, and a document put away is not read in whole again', async () => {
  const list = (from) => [`It is now. 30 mails from before ${from}:`, ...Array.from({ length: 30 }, (_, i) => `${i + 1}. Shop — Order ${from}-${i} ${'of the week '.repeat(14)}`)].join('\n');
  const call = (id, name) => ({ role: 'assistant', content: '', tool_calls: [{ id, function: { name, arguments: '{}' } }] });
  const agent = new Agent({ settings: () => ({ contextTokens: 9000 }) });
  agent.baseTokens = 4000;
  agent.history = [{ role: 'user', content: 'find my bills' }, call('a', 'check_mail'), { role: 'tool', tool_call_id: 'a', content: list('June') }, call('b', 'check_mail'), { role: 'tool', tool_call_id: 'b', content: list('May') }, call('c', 'x'), { role: 'tool', tool_call_id: 'c', content: 'ok' }];
  await agent.makeRoom();
  assert.match(agent.history[2].content, /^It is now\. 30 mails from before June:\n\[An older list/);
  assert.match(agent.history[4].content, /\n30\. Shop/);

  const size = Math.ceil(bill(1).length / 1.7);
  await withServer(10900 + 3000 + size * 2, 10900, (_m, n) => (n <= 4 ? { tool: 'mail_attachment', args: { action: 'read', mail: [1, 2, 3, 1][n - 1] } } : 'Compared.'), async (url) => {
    const reader = agentAt(url, 10900 + 3000 + size * 2, { digest: async (text) => `Total: ${text.split('\n', 1)[0]}` });
    await reader.run('compare my bills');
    const results = reader.history.filter((m) => m.role === 'tool').map((m) => m.content);
    assert.match(results[3], /key facts:\]\nTotal: Bill_1\.pdf[\s\S]*call the tool again with "find"/);
    assert.ok(results[3].length < 1000);
  });
});

test('what the app noticed about a call reaches the model, also with a long text or one read before', async () => {
  const note = '[Left out so far: number 6 of 7 Jun 2026, though you read the ones before and after.]';
  const local = { specs: [], has: () => true, call: async () => ({ text: `${bill(1)}\n${'more '.repeat(2000)}`, note }) };
  await withServer(60000, 1000, (_m, n) => (n <= 2 ? { tool: 'mail_attachment', args: { action: 'read', mail: 7 } } : 'ok'), async (url) => {
    const agent = agentAt(url, 60000, { local });
    await agent.run('read it');
    const results = agent.history.filter((m) => m.role === 'tool').map((m) => m.content);
    assert.ok(results[0].includes('output truncated') && results[0].endsWith(note));
    assert.ok(/read exactly this already/.test(results[1]) && results[1].endsWith(note));
  });
});

test('an answer given while a mail of the series is unread is asked for once more, and only once', async () => {
  const note = '[Left out so far: number 6 of 7 Jun 2026.]';
  for (const [reads, requests] of [[[7, 6], 5], [[7], 4]]) { // the model goes back for it, or answers without it
    const local = { specs: [], has: () => true, call: async (_n, args) => ({ text: bill(args.mail), note: args.mail === 7 ? note : '' }) };
    const todo = [{ tool: 'mail_attachment', args: { mail: 7 } }, 'Without May.', ...reads.slice(1).map((mail) => ({ tool: 'mail_attachment', args: { mail } })), 'All of them.', 'Next answer.'];
    await withServer(60000, 1000, (_m, n) => todo[n - 1], async (url, seen) => {
      const agent = agentAt(url, 60000, { local });
      await agent.run('a chart of the year');
      assert.strictEqual(agent.events.filter(([name, d]) => name === 'answer' && d.done).pop()[1].text, 'All of them.');
      assert.match(seen[2].messages[seen[2].messages.length - 1].content, /number 6 of 7 Jun 2026/);
      assert.ok(!agent.history.some((m) => m.content === 'Without May.'));
      await agent.run('thanks');
      assert.strictEqual(seen.length, requests); // a new request starts without the reminder
    });
  }
});

test('a list by month from read_mails is never cut, and all of it is kept when a request starts over', async () => {
  const table = ['12 documents read:', ...Array.from({ length: 12 }, (_, i) => `${i + 1}. Month ${i + 1}: total: ${i}7,10 EUR; usage: ${i}3 m3 (gas bill, City Gas, Bill_${i}.pdf)`), 'No document was found for: May 2026.', 'x'.repeat(400)].join('\n');
  const agent = new Agent({ settings: () => ({ contextTokens: 4000 }) });
  agent.baseTokens = 3000;
  const before = [];
  agent.history = [{ role: 'user', content: 'a chart of the year' }, { role: 'assistant', content: '', tool_calls: [{ id: 'a', function: { name: 'read_mails', arguments: '{}' } }] }, { role: 'tool', tool_call_id: 'a', content: table }, { role: 'assistant', content: 'hm' }];
  await agent.makeRoom();
  assert.strictEqual(agent.history[2].content, table);
  assert.strictEqual(await agent.condense(before), true);
  assert.ok(agent.history[1].content.includes(table));
});

test('key facts: a line with a figure that is not in the document is left out', () => {
  const digest = require('../src/digest');
  const source = 'Racun 0417-052\nRazdoblje 01.10.2026 - 31.10.2026\nUkupno =118,26 EUR\nEnergija 1.875 kWh';
  assert.strictEqual(digest.checked('Number: 0417-052\nPeriod: 1.10.2026 - 31.10.2026\nTotal: 118,26 EUR\nEnergy: 1875 kWh\nDue: 06.12.2026\nTax: 19,99 EUR', source), 'Number: 0417-052\nPeriod: 1.10.2026 - 31.10.2026\nTotal: 118,26 EUR\nEnergy: 1875 kWh');
  assert.strictEqual(digest.checked('Total: 5,00 EUR', source), '');
});

/** An agent with a scripted model: each entry is one reply, { content } or { call: [tool, args] }. */
function scripted(replies, { calculate = true } = {}) {
  const calc = require('../src/calc');
  const tools = { bills: async () => ({ text: 'January 20,50 EUR, February 31.25 EUR' }) };
  const answers = [];
  const agent = new Agent({
    settings: () => ({ model: 'm', maxSteps: 10 }),
    mcp: { connect: async () => {}, has: () => false },
    local: { has: (n) => n in tools },
    safetyCtx: {},
    emit: (event, data) => { if (event === 'answer' && data.done) answers.push(data.text); },
  });
  if (calculate) tools.calculate = async (args) => calc.run(args, { evaluate: () => null, known: agent.figures });
  agent.runTool = async (call) => { const r = await tools[call.name](JSON.parse(call.arguments)); agent.learn(r.figures || r.text); return r.text; };
  agent.complete = async () => { const r = replies.shift(); return { content: r.content || '', toolCalls: r.call ? [{ id: 'c', name: r.call[0], arguments: JSON.stringify(r.call[1] || {}) }] : [] }; };
  return { agent, answers, replies };
}

test('an answer with a total the model made up is sent back, and the one worked out by the app is shown', async () => {
  const sum = { lists: [{ name: '2026', values: ['20.50', '31.25'] }] };
  const s = scripted([{ call: ['bills'] }, { content: 'Together 53.75 EUR.' }, { call: ['calculate', sum] }, { content: 'Together 51.75 EUR.' }]);
  await s.agent.run('what did I pay?');
  assert.deepStrictEqual(s.answers, ['Together 51.75 EUR.']);
  assert.ok(s.agent.history.some((m) => m.role === 'user' && /stand in no result.*53\.75/.test(m.content)));
  assert.ok(!s.agent.history.some((m) => m.role === 'assistant' && /53\.75/.test(m.content)));
  assert.strictEqual(s.agent.lastTurn().q, 'what did I pay?');
  // a follow-up that repeats the total is left alone, also with the result gone from the conversation
  s.agent.history = [];
  s.replies.push({ content: 'It was 51.75 EUR.' });
  await s.agent.run('say it again');
  assert.strictEqual(s.answers.pop(), 'It was 51.75 EUR.');
});

test('it is sent back twice at most, and never when there is no calculator', async () => {
  const s = scripted([{ call: ['bills'] }, { content: 'So 1.10 EUR.' }, { content: 'So 2.20 EUR.' }, { content: 'So 3.30 EUR.' }]);
  await s.agent.run('what did I pay?');
  assert.deepStrictEqual(s.answers, ['So 3.30 EUR.']);
  const none = scripted([{ call: ['bills'] }, { content: 'So 1.10 EUR.' }], { calculate: false });
  await none.agent.run('what did I pay?');
  assert.deepStrictEqual(none.answers, ['So 1.10 EUR.']);
});

test('the same figures are not objected to twice', async () => {
  const s = scripted([{ call: ['bills'] }, { content: 'So 1.10 EUR.' }, { content: 'So 1.10 EUR.' }, { content: 'never asked for' }]);
  await s.agent.run('what did I pay?');
  assert.deepStrictEqual(s.answers, ['So 1.10 EUR.']);
  assert.strictEqual(s.replies.length, 1);
});

test('once something was looked up, a request carries the reminder to judge, and keeps it in later turns', async () => {
  await withServer(100000, 100, () => 'Noted.', async (url, seen) => {
    const agent = agentAt(url, 100000);
    await agent.run('hello');
    const asked = (i) => seen[i].messages.filter((m) => m.role === 'user').map((m) => /Reminder from the app/.test(m.content));
    assert.deepStrictEqual(asked(0), [false]);
    agent.history.push({ role: 'assistant', content: '', tool_calls: [{ id: 'w', type: 'function', function: { name: 'web_search', arguments: '{}' } }] }, { role: 'tool', tool_call_id: 'w', content: 'a page' }, { role: 'assistant', content: 'Found a page.' });
    await agent.run('so that proves it');
    await agent.run('thanks');
    assert.deepStrictEqual(asked(1), [false, true]);
    assert.deepStrictEqual(asked(2), [false, true, true]); // unchanged, so the engine need not read the conversation again
    assert.ok(seen[2].messages.every((m) => !('judge' in m)));
    assert.ok(agent.history.every((m) => !/Reminder from the app/.test(m.content))); // not the user's words: past chats and the safety rules never see it
  });
});
