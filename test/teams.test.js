'use strict';
// Teams chats: reading Teams' HTML, which chats get a card, and watching the chats on a stand-in Microsoft server.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { signIn, tokenSource, scopesFor, GraphWatch } = require('../src/msgraph');
const { whyNoCard: mailWhy } = require('../src/mail');
const { TeamsWatch, chatText, readChatMessage, chatName, whyNoCard } = require('../src/teams');
const { fakeMicrosoft } = require('./fake-microsoft');

const ID = '11111111-2222-3333-4444-555555555555';
const until = async (check, ms = 4000) => { const t0 = Date.now(); while (!check()) { if (Date.now() - t0 > ms) throw new Error('waited too long'); await new Promise((r) => setTimeout(r, 25)); } };
const scratch = (name) => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'spot-teams-')), name);
const use = (ms) => { process.env.SPOTLIGHT_AI_MS_LOGIN_URL = ms.loginUrl; process.env.SPOTLIGHT_AI_GRAPH_URL = ms.graphUrl; };
const browser = (url) => fetch(url).then((r) => r.text());
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

test('Teams HTML becomes plain text: mentions as names, emoji, paragraphs as lines', () => {
  assert.strictEqual(chatText('<p>Hi <at id="0">Ann Lee</at>, can you check the <b>totals</b>?</p><p>Thanks &amp; bye <emoji id="smile" alt="🙂" title="Smile"></emoji></p>'), 'Hi Ann Lee, can you check the totals?\nThanks & bye 🙂');
  assert.strictEqual(chatText('Line one<br>Line two'), 'Line one\nLine two');
  assert.strictEqual(chatText('<p>See this</p><attachment id="1"></attachment>'), 'See this\n(attachment)');
  const m = readChatMessage({ id: '1', messageType: 'message', createdDateTime: '2026-12-14T10:00:00Z', from: { user: { id: 'u-me', displayName: 'Ann Lee' } }, body: { content: '<p>x</p>' }, mentions: [] }, 'u-me');
  assert.deepStrictEqual([m.mine, m.person, m.real], [true, true, true]);
  assert.strictEqual(readChatMessage({ messageType: 'systemEventMessage', body: { content: '' } }).real, false);
  assert.strictEqual(readChatMessage({ messageType: 'message', deletedDateTime: '2026-12-14T10:00:00Z', body: { content: '' } }).real, false);
  assert.strictEqual(readChatMessage({ messageType: 'message', from: { application: { displayName: 'Build bot' } }, body: { content: 'done' } }).person, false);
  assert.strictEqual(chatName({ topic: 'Launch' }, ['Tom']), 'Launch');
  assert.strictEqual(chatName({ chatType: 'oneOnOne' }, ['Tom Baker']), 'Chat with Tom Baker');
  assert.strictEqual(chatName({ chatType: 'group' }, ['A', 'B', 'C', 'D']), 'Chat with A, B, C and 1 more');
});

test('which chats get a card: every chat, or one-to-one and @mentions, or none', () => {
  const tom = { from: 'Tom', person: true, mentionsMe: false };
  assert.strictEqual(whyNoCard({ chatType: 'group' }, [tom], 'all'), '');
  assert.match(whyNoCard({ chatType: 'group' }, [tom], 'direct'), /does not mention/);
  assert.strictEqual(whyNoCard({ chatType: 'group' }, [{ ...tom, mentionsMe: true }], 'direct'), '');
  assert.strictEqual(whyNoCard({ chatType: 'oneOnOne' }, [tom], 'direct'), '');
  assert.match(whyNoCard({ chatType: 'oneOnOne' }, [tom], 'off'), /off/);
  assert.match(whyNoCard({ chatType: 'group' }, [{ from: 'CI', person: false }], 'all'), /bots/);
  assert.match(whyNoCard({ chatType: 'group' }, [], 'all'), /nothing new/);
});

test('chats are watched: a card a look later, only when still unread and not answered, with the earlier lines', async () => {
  const ms = await fakeMicrosoft({ clientId: ID });
  use(ms);
  const tom = ms.addChat({ members: [0, { name: 'Tom Baker' }] });
  const team = ms.addChat({ topic: 'Launch', type: 'group', members: [0, { name: 'Tom Baker' }, { name: 'Mia Novak' }] });
  ms.say(tom, { text: 'Old news', at: '2026-01-01T09:00:00Z' });
  const { refreshToken } = await signIn({ clientId: ID, openUrl: browser, scopes: scopesFor({ teams: true }) });
  const account = { id: 'g1', address: 'ann@example.org', teamsCards: 'all' };
  let token = refreshToken;
  const access = tokenSource({ clientId: () => ID, token: () => token, saveToken: (_a, t) => { token = t; }, scopes: () => scopesFor({ teams: true }) });
  const got = [];
  const logs = [];
  const file = scratch('teams-state.json');
  const make = (everyMs = 60) => new TeamsWatch({ accounts: () => [account], access, stateFile: file, onChat: (item) => got.push(item), log: (l) => logs.push(l), everyMs });
  let watch = make();
  watch.refresh();
  await until(() => watch.status()[0].status === 'connected');
  await pause(150);
  assert.strictEqual(got.length, 0); // what was there before gets no card
  ms.say(tom, { from: 0, text: 'Did the totals come?' });
  ms.say(tom, { text: 'Can you send me the <b>budget</b> today?' });
  ms.say(tom, { text: 'The Q1 one' });
  await until(() => got.length === 1);
  await pause(200); // several more looks: nothing is shown twice
  assert.strictEqual(got.length, 1);
  const text = got[0].text.replace(/\(\d\d:\d\d\)/g, '(hh:mm)');
  assert.deepStrictEqual({ ...got[0], id: 'x', text: '', when: '' }, { id: 'x', source: 'Teams', account: 'ann@example.org', from: 'Tom Baker', title: 'Chat with Tom Baker', text: '', when: '' });
  assert.strictEqual(text, 'Earlier in this chat (background only: it explains the new messages; do not retell it):\nTom Baker (hh:mm): Old news\nYou (hh:mm): Did the totals come?\n\nNew messages:\nTom Baker (hh:mm): Can you send me the budget today?\n\nTom Baker (hh:mm): The Q1 one');
  watch.stop();
  // the rest is timed by hand: one look a second, each message said right after a look
  watch = make(1000);
  const lookDone = async () => { const n = ms.calls.filter((c) => c.startsWith('GET /graph/me/chats')).length; await until(() => ms.calls.filter((c) => c.startsWith('GET /graph/me/chats')).length > n, 3000); await pause(60); };
  watch.refresh();
  await lookDone();
  // read in Teams before the next look: no card
  ms.say(tom, { text: 'Never mind, found it' });
  await lookDone();
  ms.read(tom);
  await lookDone();
  // answered in Teams: no card
  ms.say(tom, { text: 'One more thing' });
  await lookDone();
  ms.say(tom, { from: 0, text: 'Sure' });
  await lookDone();
  assert.strictEqual(got.length, 1);
  assert.ok(logs.some((l) => /read in Teams/.test(l)) && logs.some((l) => /no card .*\((read in Teams|you answered)\)/.test(l)));
  // a burst over two looks becomes one card
  ms.say(team, { from: { name: 'Mia Novak' }, text: 'Who has the slides?' });
  await lookDone();
  ms.say(team, { from: { name: 'Mia Novak' }, text: 'Need them by 3' });
  await lookDone();
  await lookDone();
  assert.strictEqual(got.length, 2);
  assert.match(got[1].text, /Who has the slides\?[\s\S]*Need them by 3/);
  // one-to-one and mentions only: a plain group message gets none, one that mentions the user does
  account.teamsCards = 'direct';
  ms.say(team, { from: { name: 'Mia Novak' }, text: 'Lunch?' });
  await lookDone(); await lookDone();
  assert.strictEqual(got.length, 2);
  ms.say(team, { from: { name: 'Mia Novak' }, text: '<at id="0">Ann Lee</at> can you review the slides?', mentions: [0] });
  await lookDone(); await lookDone();
  assert.strictEqual(got.length, 3);
  assert.deepStrictEqual([got[2].title, got[2].from], ['Launch', 'Mia Novak']);
  watch.stop();
  // while the app was closed: picked up after the restart
  ms.say(tom, { text: 'Did you see my message?' });
  watch = make();
  watch.refresh();
  await until(() => got.length === 4);
  assert.match(got[3].text, /New messages:\nTom Baker \(\d\d:\d\d\): Did you see my message\?$/);

  // the tool's list: newest first, names, unread marks; and one chat's messages
  ms.read(team);
  const [box] = await watch.chats();
  assert.deepStrictEqual(box.chats.map((c) => [c.name, c.unread]), [['Chat with Tom Baker', true], ['Launch', false]]);
  const messages = await watch.messages(account, tom);
  assert.deepStrictEqual(messages.map((m) => [m.mine ? 'me' : m.from, m.text]).slice(-2), [['me', 'Sure'], ['Tom Baker', 'Did you see my message?']]);
  watch.stop();
  assert.ok(ms.calls.every((c) => c.startsWith('GET ') || c.startsWith('POST /login')), 'nothing but reading'); // nothing sent, nothing marked
  await ms.close();
});

test('no Teams for this account: said once and looked at again later, not every minute', async () => {
  const ms = await fakeMicrosoft({ clientId: ID });
  use(ms);
  ms.state.noTeams = true; // signed in with Chat.Read, but no Teams licence
  const { refreshToken } = await signIn({ clientId: ID, openUrl: browser, scopes: scopesFor({ teams: true }) });
  let token = refreshToken;
  const access = tokenSource({ clientId: () => ID, token: () => token, saveToken: (_a, t) => { token = t; }, scopes: () => scopesFor({ teams: true }) });
  const logs = [];
  const watch = new TeamsWatch({ accounts: () => [{ id: 'g1', address: 'ann@example.org' }], access, stateFile: scratch('t.json'), onChat: () => {}, log: (l) => logs.push(l), everyMs: 40 });
  watch.refresh();
  await until(() => watch.status()[0].status === 'no Teams');
  assert.match(watch.status()[0].error, /licence|license/i);
  const calls = ms.calls.length;
  await pause(150);
  assert.strictEqual(ms.calls.length, calls);
  watch.stop();
  // an account signed in without Chat.Read cannot renew with it: a new sign-in is needed
  const { refreshToken: plain } = await signIn({ clientId: ID, openUrl: browser, scopes: scopesFor({}) });
  const noScope = tokenSource({ clientId: () => ID, token: () => plain, saveToken: () => {}, scopes: () => scopesFor({ teams: true }) });
  const w2 = new TeamsWatch({ accounts: () => [{ id: 'g2', address: 'ann@example.org' }], access: noScope, stateFile: scratch('t2.json'), onChat: () => {} });
  w2.refresh();
  await until(() => w2.status()[0].status === 'sign-in failed');
  w2.stop();
  await ms.close();
});

test('a Microsoft account without a mailbox (Teams only) is left alone by the mail watcher', async () => {
  const ms = await fakeMicrosoft({ clientId: ID });
  use(ms);
  ms.state.noMailbox = true;
  const { refreshToken } = await signIn({ clientId: ID, openUrl: browser });
  const tokens = [refreshToken];
  const logs = [];
  const watch = new GraphWatch({ clientId: () => ID, accounts: () => [{ id: 'g1', address: 'ann@example.org' }], token: () => tokens[tokens.length - 1], saveToken: (_a, t) => tokens.push(t), stateFile: scratch('g.json'), onMail: () => {}, whyNoCard: mailWhy, log: (l) => logs.push(l), everyMs: 40 });
  watch.refresh();
  await until(() => watch.status()[0].status === 'no mailbox');
  const calls = ms.calls.length;
  await pause(150);
  assert.strictEqual(ms.calls.length, calls); // not asked again every minute
  assert.strictEqual(logs.filter((l) => /no Microsoft mailbox/.test(l)).length, 1);
  assert.deepStrictEqual(await watch.unread(), []); // the bar's check_mail skips it
  watch.stop();
  await ms.close();
});
