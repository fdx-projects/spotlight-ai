'use strict';
// Microsoft accounts: the browser sign-in (code + proof), reading new mail through Graph, and losing permission.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { GraphWatch, signIn, pkce, isClientId, SCOPES } = require('../src/msgraph');
const { whyNoCard } = require('../src/mail');
const { fakeMicrosoft } = require('./fake-microsoft');

const ID = '11111111-2222-3333-4444-555555555555';
const until = async (check, ms = 4000) => { const t0 = Date.now(); while (!check()) { if (Date.now() - t0 > ms) throw new Error('waited too long'); await new Promise((r) => setTimeout(r, 25)); } };
const stateFile = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'spot-graph-')), 'graph-state.json');
const use = (ms) => { process.env.SPOTLIGHT_AI_MS_LOGIN_URL = ms.loginUrl; process.env.SPOTLIGHT_AI_GRAPH_URL = ms.graphUrl; };
const browser = (url) => fetch(url).then((r) => r.text()); // the stand-in sign-in page sends the "browser" straight back

test('only read permissions are asked for, and an application ID has its form', () => {
  assert.strictEqual(SCOPES, 'offline_access User.Read Mail.Read Calendars.Read');
  assert.ok(isClientId(ID) && isClientId(` ${ID.toUpperCase()} `));
  assert.ok(!isClientId('spotlight') && !isClientId(''));
  assert.ok(isClientId(require('../src/msgraph').BUILT_IN_CLIENT_ID)); // the app's own registration is there to fall back on
  const { verifier, challenge } = pkce();
  assert.ok(verifier.length >= 43 && /^[\w-]+$/.test(verifier) && /^[\w-]{43}$/.test(challenge));
});

test('signing in in the browser gives the account and a lasting permission', async () => {
  const ms = await fakeMicrosoft({ clientId: ID, address: 'Ann@Example.org' });
  use(ms);
  const got = await signIn({ clientId: ID, openUrl: browser });
  assert.strictEqual(got.address, 'ann@example.org');
  assert.strictEqual(got.name, 'Ann Lee');
  assert.match(got.refreshToken, /^refresh-/);
  assert.deepStrictEqual(ms.calls, ['GET /login/authorize', 'POST /login/token', 'GET /graph/me']);
  // refused on Microsoft's side (a company that wants its administrator to approve apps)
  ms.state.deny = 'AADSTS65001: The user or administrator has not consented to use the application.';
  await assert.rejects(signIn({ clientId: ID, openUrl: browser }), /administrator has to approve/);
  // an unknown application
  ms.state.deny = '';
  await assert.rejects(signIn({ clientId: '99999999-2222-3333-4444-555555555555', openUrl: browser, timeoutMs: 600 }), /No answer came back/);
  // nobody finishes the sign-in
  await assert.rejects(signIn({ clientId: ID, openUrl: () => {}, timeoutMs: 100 }), /No answer came back/);
  await ms.close();
});

test('an answer that does not carry this sign-in\'s own mark is ignored', async () => {
  const ms = await fakeMicrosoft({ clientId: ID });
  use(ms);
  let said = '';
  const got = await signIn({
    clientId: ID,
    openUrl: async (url) => {
      const back = new URL(new URL(url).searchParams.get('redirect_uri'));
      said = await fetch(`${back}?code=stolen&state=someone-elses`).then((r) => r.text()); // another page calling the port
      await browser(url);
    },
  });
  assert.match(said, /did not come from this sign-in/);
  assert.match(got.refreshToken, /^refresh-/);
  await ms.close();
});

test('new mail is read through Graph: old mail gets no card, new mail does once, and the token is renewed and kept', async () => {
  const ms = await fakeMicrosoft({ clientId: ID });
  use(ms);
  ms.add({ subject: 'Already there', at: '2020-01-01T00:00:00Z' });
  const { refreshToken } = await signIn({ clientId: ID, openUrl: browser });
  const account = { id: 'g1', address: 'ann@example.org' };
  const tokens = [refreshToken];
  const got = [];
  const file = stateFile();
  const make = () => new GraphWatch({ clientId: () => ID, accounts: () => [account], token: () => tokens[tokens.length - 1], saveToken: (_a, t) => tokens.push(t), stateFile: file, onMail: (item) => got.push(item), whyNoCard, everyMs: 40 });
  let watch = make();
  watch.refresh();
  await until(() => watch.status()[0].status === 'connected');
  assert.strictEqual(tokens.length, 2); // the renewed one was saved; the first no longer works
  ms.add({ from: 'Tom Baker', subject: 'Server room on Tuesday', text: 'Can you let them in?\n> quoted earlier words' });
  ms.add({ from: 'Deals', address: 'newsletter@shop.example', subject: 'Offers', headers: [{ name: 'List-Unsubscribe', value: '<mailto:x@shop.example>' }] });
  await until(() => got.length === 1);
  await new Promise((r) => setTimeout(r, 150)); // several more looks: nothing is shown twice
  assert.strictEqual(got.length, 1);
  assert.deepStrictEqual({ ...got[0], id: 'x', when: '' }, { id: 'x', source: 'Mail', account: 'ann@example.org', from: 'Tom Baker', address: 'tom@example.org', replyTo: '', to: '', cc: '', title: 'Server room on Tuesday', text: 'Can you let them in?', when: '' });
  watch.stop();
  // while the app is closed: one read elsewhere, one unread
  ms.add({ subject: 'Read on the phone', isRead: true });
  ms.add({ subject: 'Still unread' });
  watch = make();
  watch.refresh();
  await until(() => got.length === 2);
  assert.strictEqual(got[1].title, 'Still unread');
  // permission is withdrawn (password changed, access removed): said once, not asked again
  ms.state.revoked = true;
  watch.stop();
  watch = make();
  watch.running.clear();
  watch.refresh();
  await until(() => watch.status()[0].status === 'sign-in failed');
  const calls = ms.calls.length;
  await new Promise((r) => setTimeout(r, 150));
  assert.strictEqual(ms.calls.length, calls);
  assert.match(watch.status()[0].error, /sign in again/);
  watch.stop();
  assert.ok(ms.calls.every((c) => c.startsWith('GET ') || c === 'POST /login/token')); // nothing but reading
  await ms.close();
});

test('a 401 on the mailbox with a token /me still accepts means no mailbox, not a lost sign-in', async () => {
  const { noMailbox } = require('../src/msgraph');
  const http = require('http');
  const server = http.createServer((req, res) => {
    const good = req.headers.authorization === 'Bearer good' && req.url.startsWith('/me');
    res.writeHead(good ? 200 : 401, { 'Content-Type': 'application/json' });
    res.end(good ? '{"id":"x"}' : '{}');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const before = process.env.SPOTLIGHT_AI_GRAPH_URL;
  process.env.SPOTLIGHT_AI_GRAPH_URL = `http://127.0.0.1:${server.address().port}`;
  try {
    assert.strictEqual(await noMailbox({ status: 401 }, 'good'), true);
    assert.strictEqual(await noMailbox({ status: 401 }, 'bad'), false); // the token itself is refused: sign in again
    assert.strictEqual(await noMailbox({ status: 401 }, ''), false);
    assert.strictEqual(await noMailbox({ status: 500 }, 'good'), false);
    assert.strictEqual(await noMailbox(new Error('x'), 'good'), false);
  } finally {
    if (before === undefined) delete process.env.SPOTLIGHT_AI_GRAPH_URL; else process.env.SPOTLIGHT_AI_GRAPH_URL = before;
    server.close();
  }
});
