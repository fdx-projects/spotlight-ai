'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { unbacked, gaveUp } = require('../src/claims');
const { Agent } = require('../src/agent');

const none = new Set();
const tools = (...n) => new Set(n);

test('an answer that says something was done which no tool did is found', () => {
  assert.deepStrictEqual(unbacked("I've added the correct entry sam-web@192.0.2.55 to your SSH config.", none).map((c) => c.tool), ['add_ssh_server']);
  assert.deepStrictEqual(unbacked('Done. The old entry has been removed from your SSH config.', none).map((c) => c.tool), ['remove_ssh_server']);
  assert.deepStrictEqual(unbacked('I opened a terminal window to the server.', none).map((c) => c.tool), ['connect_computer']);
  assert.deepStrictEqual(unbacked("I've removed the old entry and added the new one to your SSH config.", none).map((c) => c.tool).sort(), ['add_ssh_server', 'remove_ssh_server']);
  assert.deepStrictEqual(unbacked('Dodao sam novi unos u SSH konfiguraciju.', none).map((c) => c.tool), ['add_ssh_server']);
});

test('what a tool did in this request, a denial and other talk are left alone', () => {
  assert.deepStrictEqual(unbacked("I've added it to your SSH config.", tools('add_ssh_server')), []);
  assert.deepStrictEqual(unbacked("I've added it to your SSH config and opened a terminal.", tools('add_ssh_server')).map((c) => c.tool), ['connect_computer']);
  for (const fine of [
    "I cannot add new SSH connections or save SSH config files.",
    "I haven't added it: the tool said no.",
    'Nothing was added to your SSH config.',
    'I can add it to your SSH config if you like.',
    'You added it to your SSH config earlier.',
    "I've added the event to your work calendar.",
    "I've opened the file.",
  ]) assert.deepStrictEqual(unbacked(fine, none), [], fine);
});

/** An agent whose model says what the replies say and whose tools answer with the given text. */
function scripted(replies, results = {}) {
  const answers = [];
  const known = ['add_ssh_server', 'remove_ssh_server', 'connect_computer'];
  const agent = new Agent({
    settings: () => ({ model: 'm', maxSteps: 10 }),
    mcp: { connect: async () => {}, has: () => false },
    local: { has: (n) => known.includes(n) },
    safetyCtx: {},
    emit: (event, data) => { if (event === 'answer' && data.done) answers.push(data.text); },
  });
  agent.runTool = async (call) => results[call.name] || 'Added.';
  agent.complete = async () => { const r = replies.shift(); return { content: r.content || '', toolCalls: r.call ? [{ id: `c${replies.length}`, name: r.call, arguments: '{}' }] : [] }; };
  return { agent, answers };
}

test('a claim with no tool call is sent back once, and the honest answer is shown', async () => {
  const s = scripted([{ content: "I've added the entry to your SSH config." }, { content: 'I did not add anything yet. Shall I?' }]);
  await s.agent.run('add the new entry');
  assert.deepStrictEqual(s.answers, ['I did not add anything yet. Shall I?']);
  assert.ok(s.agent.history.some((m) => m.role === 'user' && /no tool did that/.test(m.content)));
  assert.ok(!s.agent.history.some((m) => m.role === 'assistant' && /added the entry/.test(m.content)));
});

test('it is sent back once only; a claim after a tool that worked is shown; one after a failed tool is not', async () => {
  const twice = scripted([{ content: "I've added the entry to your SSH config." }, { content: "I've added the entry to your SSH config." }]);
  await twice.agent.run('add it');
  assert.strictEqual(twice.answers.length, 1);
  const worked = scripted([{ call: 'add_ssh_server' }, { content: "I've added the entry to your SSH config." }]);
  await worked.agent.run('add it');
  assert.deepStrictEqual(worked.answers, ["I've added the entry to your SSH config."]);
  const failed = scripted([{ call: 'add_ssh_server' }, { content: "I've added the entry to your SSH config." }, { content: 'It was not added: the name is taken.' }], { add_ssh_server: 'ERROR: nothing was written: a server called x already exists.' });
  await failed.agent.run('add it');
  assert.deepStrictEqual(failed.answers, ['It was not added: the name is taken.']);
});

test('an answer that says something is not to be found, in any language', () => {
  for (const t of ['The amounts are **not publicly available**.', "I couldn't find the figures.", 'Točni iznosi **nisu javno dostupni**.', 'Podaci nisu objavljeni u javnim izvorima.', 'Nisam pronašao podatke.', 'Ne mogu pronaći točne iznose.', 'Nisam uspio pronaći iznose.', 'I cannot find the amounts.', 'Je ne peux pas trouver les chiffres.', 'Die Zahlen sind nicht öffentlich verfügbar.', 'Los datos no están disponibles.', "Les chiffres ne sont pas disponibles.", 'I dati non sono disponibili.']) assert.ok(gaveUp(t), t);
  for (const t of ['The profit was 12.50 EUR.', 'Dobit je bila 12,50 EUR.', 'It is available in three colours.', 'Podaci su javno dostupni.']) assert.ok(!gaveUp(t), t);
});

/** The scripted agent, with web search, in a chat that searched before (or not). */
function searching(replies, { before = true } = {}) {
  const s = scripted(replies);
  const has = s.agent.local.has;
  s.agent.local.has = (n) => n === 'web_search' || n === 'find_files' || has(n);
  s.agent.history = before ? [{ role: 'user', content: 'how did Example Ltd do?' }, { role: 'assistant', content: '', tool_calls: [{ id: 'w', type: 'function', function: { name: 'web_search', arguments: '{}' } }] }, { role: 'tool', tool_call_id: 'w', content: 'a page' }, { role: 'assistant', content: 'Sales grew.' }] : [];
  return s;
}
const GONE = { content: 'The amounts are not publicly available.' };

test('"not available" without a search in this request is sent back once', async () => {
  const s = searching([GONE, { call: 'web_search' }, { content: 'The profit was 12 million.' }]);
  await s.agent.run('what was their profit?');
  assert.deepStrictEqual(s.answers, ['The profit was 12 million.']);
  const again = searching([GONE, GONE]);
  await again.agent.run('what was their profit?');
  assert.deepStrictEqual(again.answers, [GONE.content]);
});

test('it is shown after a search, when another tool ran, and in a chat that never searched', async () => {
  for (const [replies, options] of [[[{ call: 'web_search' }, GONE]], [[{ call: 'find_files' }, GONE]], [[GONE], { before: false }]]) {
    const s = searching(replies, options);
    await s.agent.run('what was their profit?');
    assert.deepStrictEqual(s.answers, [GONE.content]);
  }
});
