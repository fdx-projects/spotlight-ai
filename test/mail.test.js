'use strict';
// Mail: finding the server, which messages get a card, and watching an inbox on a stand-in server without changing it.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { MailWatch, guessServer, parseServer, readMessage, whyNoCard } = require('../src/mail');
const { fakeImap, rawMail } = require('./fake-imap');

const until = async (check, ms = 4000) => { const t0 = Date.now(); while (!check()) { if (Date.now() - t0 > ms) throw new Error('waited too long'); await new Promise((r) => setTimeout(r, 25)); } };
const stateFile = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'spot-mail-')), 'mail-state.json');

test('the mail server is found from the address or from where the domain\'s mail goes', async () => {
  const mx = (answers) => async (domain) => { if (!answers[domain]) throw new Error('ENOTFOUND'); return answers[domain].map((exchange, i) => ({ exchange, priority: i })); };
  assert.deepStrictEqual(await guessServer('ann@gmail.com', mx({})), { host: 'imap.gmail.com' });
  assert.deepStrictEqual(await guessServer('info@example.org', mx({ 'example.org': ['mx1.spacemail.com.'] })), { host: 'mail.spacemail.com' });
  assert.deepStrictEqual(await guessServer('ann@example.org', mx({ 'example.org': ['aspmx.l.google.com'] })), { host: 'imap.gmail.com' });
  assert.deepStrictEqual(await guessServer('ann@hotmail.com', mx({})), { microsoft: true });
  assert.deepStrictEqual(await guessServer('ann@example.org', mx({ 'example.org': ['example-org.mail.protection.outlook.com'] })), { microsoft: true });
  assert.deepStrictEqual(await guessServer('ann@example.org', mx({ 'example.org': ['mail.elsewhere.net'] })), {}); // unknown: the user names it
  assert.deepStrictEqual(await guessServer('ann@nowhere.example', mx({})), {});
  assert.deepStrictEqual(await guessServer('not an address', mx({})), {});
});

test('a server is the encrypted port, or a plain one on this PC only', () => {
  assert.deepStrictEqual(parseServer('Mail.Example.org'), { host: 'mail.example.org', port: 993, secure: true });
  assert.deepStrictEqual(parseServer('mail.example.org:993'), { host: 'mail.example.org', port: 993, secure: true });
  assert.deepStrictEqual(parseServer('127.0.0.1:1143'), { host: '127.0.0.1', port: 1143, secure: false });
  assert.strictEqual(parseServer('mail.example.org:143'), null); // a password must not travel in the clear
  assert.strictEqual(parseServer('mail example'), null);
  assert.strictEqual(parseServer(''), null);
});

test('mail a person wrote gets a card, and so does automatic mail about you; newsletters, lists, replies and bounces do not', async () => {
  const account = { address: 'me@example.org' };
  const why = async (o, mode) => whyNoCard(await readMessage(rawMail(o)), account, mode);
  assert.strictEqual(await why({}), '');
  assert.strictEqual(await why({ headers: ['List-Unsubscribe: <mailto:leave@example.org>'] }), 'a newsletter or mailing list');
  assert.strictEqual(await why({ headers: ['List-Id: <team.example.org>'] }), 'a newsletter or mailing list');
  assert.strictEqual(await why({ headers: ['Precedence: bulk'] }), 'bulk mail');
  assert.strictEqual(await why({ headers: ['Auto-Submitted: auto-replied'] }), 'an automatic reply');
  assert.strictEqual(await why({ headers: ['X-Autoreply: yes'] }), 'an automatic reply');
  assert.strictEqual(await why({ headers: ['Auto-Submitted: no'] }), '');
  // automatic mail about the user (a courier's notice, an order) gets a card; the strict question still calls it automatic
  assert.strictEqual(await why({ from: 'Courier <no-reply@courier.example>' }), '');
  assert.strictEqual(await why({ from: 'Shop <notifications@shop.example>', headers: ['Auto-Submitted: auto-generated'] }), '');
  assert.strictEqual(await why({ from: 'Courier <no-reply@courier.example>' }, 'automatic'), 'an automatic sender');
  assert.strictEqual(await why({ headers: ['Auto-Submitted: auto-generated'] }, 'automatic'), 'an automatic message');
  assert.strictEqual(await why({ from: 'Courier <no-reply@courier.example>', headers: ['List-Unsubscribe: <mailto:x@courier.example>'] }), 'a newsletter or mailing list');
  assert.strictEqual(await why({ from: 'Mail system <MAILER-DAEMON@example.org>' }), 'a delivery failure notice');
  assert.strictEqual(await why({ from: 'Shop <newsletter@shop.example>' }), 'a newsletter sender');
  assert.strictEqual(await why({}, 'automatic'), '');
  assert.strictEqual(await why({ from: 'Nora Reply <nora.reply@example.org>' }), ''); // a person whose name merely resembles one
  assert.strictEqual(await why({ from: 'Me <ME@example.org>' }), 'sent by the account itself');
  assert.strictEqual(await why({ from: 'Shop <no-reply@shop.example>' }, 'all'), '');
  assert.strictEqual(await why({ from: 'Me <me@example.org>' }, 'all'), 'sent by the account itself');
  assert.strictEqual(await why({}, 'off'), 'cards are off');
});

test('a message is read into sender, subject and its own text, without what it quotes', async () => {
  const m = await readMessage(rawMail({ from: '"Lee, Ann" <Ann.Lee@Example.org>', subject: 'Re: Figures', text: 'Fine by me.\r\n\r\n> earlier words\r\n> more of them\r\n\r\n\r\n\r\nSee you Friday.' }));
  assert.deepStrictEqual([m.from, m.address, m.subject, m.text], ['Lee, Ann', 'ann.lee@example.org', 'Re: Figures', 'Fine by me.\n\nSee you Friday.']);
});

test('an inbox is watched read-only: old mail gets no card, new mail does, and the place is kept across a restart', async () => {
  const server = await fakeImap({ user: 'me@example.org', pass: 'stand-in "pw"', messages: [{ raw: rawMail({ subject: 'Already there' }) }] });
  const account = { id: 'a1', address: 'me@example.org', host: '127.0.0.1', port: server.port, secure: false };
  const file = stateFile();
  const got = [];
  const make = () => new MailWatch({ accounts: () => [account], password: () => 'stand-in "pw"', stateFile: file, onMail: (item) => got.push(item), retryMs: 50, noopMs: 60 });
  let watch = make();
  watch.refresh();
  await until(() => watch.status()[0].status === 'connected');
  server.add(rawMail({ from: 'Ann Lee <ann@example.org>', subject: 'Figures by Friday', text: 'Please send the totals.' }));
  server.add(rawMail({ from: 'News <newsletter@shop.example>', subject: 'Deals', headers: ['List-Unsubscribe: <mailto:x@shop.example>'] }));
  await until(() => got.length === 1);
  assert.deepStrictEqual({ ...got[0], when: '' }, { id: 'mail:a1:77:2', source: 'Mail', account: 'me@example.org', from: 'Ann Lee', address: 'ann@example.org', replyTo: '', links: [], to: 'me@example.org', cc: '', title: 'Figures by Friday', text: 'Please send the totals.', when: '' });
  await until(() => JSON.parse(fs.readFileSync(file, 'utf8')).a1.last === 3); // the newsletter was passed over, not forgotten
  // the connection breaks: it comes back by itself and picks up what arrived meanwhile
  server.drop();
  server.add(rawMail({ subject: 'While away' }));
  await until(() => got.length === 2);
  assert.strictEqual(got[1].title, 'While away');
  watch.stop();
  // the app is closed; two mails arrive, one of them already read elsewhere
  server.add(rawMail({ subject: 'Read on the phone' }), ['\\Seen']);
  server.add(rawMail({ subject: 'Still unread' }));
  watch = make();
  watch.refresh();
  await until(() => got.length === 3);
  assert.strictEqual(got[2].title, 'Still unread');
  watch.stop();
  assert.deepStrictEqual(server.writes, []); // nothing was marked, moved or deleted
  assert.ok(server.commands.includes('EXAMINE') && !server.commands.includes('SELECT'));
  await server.close();
});

test('a wrong password is said plainly and not tried again', async () => {
  const server = await fakeImap({ user: 'me@example.org', pass: 'right' });
  const account = { id: 'a2', address: 'me@example.org', host: '127.0.0.1', port: server.port, secure: false };
  const watch = new MailWatch({ accounts: () => [account], password: () => 'wrong', stateFile: stateFile(), onMail: () => {}, retryMs: 30 });
  assert.deepStrictEqual((await watch.test(account, 'right')).ok, true);
  const bad = await watch.test(account, 'wrong');
  assert.strictEqual(bad.ok, false);
  assert.match(bad.text, /refused the sign-in/);
  watch.refresh();
  await until(() => watch.status()[0].status === 'sign-in failed');
  const tries = server.commands.filter((c) => c === 'AUTHENTICATE' || c === 'LOGIN').length;
  await new Promise((r) => setTimeout(r, 200));
  assert.strictEqual(server.commands.filter((c) => c === 'AUTHENTICATE' || c === 'LOGIN').length, tries);
  watch.stop();
  await server.close();
});

test('old mail is found by its words, read or unread, without marking anything', async () => {
  const ago = (days) => new Date(Date.now() - days * 86400000).toUTCString();
  const server = await fakeImap({ user: 'me@example.org', pass: 'pw', messages: [
    { raw: rawMail({ from: 'Ann Lee <ann@example.org>', subject: 'Lease renewal', text: 'The new lease starts in March.', date: ago(40) }), flags: ['\\Seen'] },
    { raw: rawMail({ from: 'Tom Baker <tom@example.org>', subject: 'Lunch', text: 'Shall we talk about the lease over lunch?', date: ago(2) }), flags: ['\\Seen'] },
    { raw: rawMail({ from: 'Ann Lee <ann@example.org>', subject: 'Figures', text: 'Totals attached.', date: ago(1) }) },
  ] });
  const account = { id: 'a1', address: 'me@example.org', host: '127.0.0.1', port: server.port, secure: false };
  const watch = new MailWatch({ accounts: () => [account], password: () => 'pw', stateFile: stateFile(), onMail: () => {}, retryMs: 50, noopMs: 60000 });
  const subjects = (boxes) => boxes[0].mails.map((x) => x.subject);
  try {
    watch.refresh();
    assert.match((await watch.search('lease'))[0].error || 'not connected', /connect/);
    await until(() => watch.status()[0].status === 'connected');
    const found = await watch.search('lease');
    assert.strictEqual(found[0].account, 'me@example.org');
    assert.deepStrictEqual(subjects(found), ['Lunch', 'Lease renewal']); // newest first, both long read
    assert.match(found[0].mails[1].text, /starts in March/);
    assert.deepStrictEqual(subjects(await watch.search('Ann "lease"')), ['Lease renewal']); // every word, wherever it stands
    assert.deepStrictEqual(subjects(await watch.search('lease', { days: 7 })), ['Lunch']);
    assert.strictEqual((await watch.search('lease', { most: 1 }))[0].more, 1);
    assert.deepStrictEqual(subjects(await watch.search('nothing-like-this')), []);
    assert.deepStrictEqual(subjects(await watch.search('a')), []); // a single letter is no search
    assert.ok(server.commands.includes('UID SEARCH'));
    assert.deepStrictEqual(server.writes, []); // nothing was marked, moved or deleted
  } finally {
    watch.stop();
    await server.close();
  }
});

test('a search reaches far back: a long list, and what is from before a day', async () => {
  const at = (back) => new Date(Date.UTC(2026, 11 - back, 10, 9)).toUTCString(); // one gas bill and one power bill a month, 20 months back
  const messages = [];
  for (let back = 19; back >= 0; back--) for (const kind of ['Gas', 'Power']) messages.push({ raw: rawMail({ from: 'Utility <bills@example.org>', subject: `${kind} bill ${back}`, text: 'Your bill is attached.', date: at(back) }), flags: ['\\Seen'] });
  const server = await fakeImap({ user: 'me@example.org', pass: 'pw', messages });
  const account = { id: 'a1', address: 'me@example.org', host: '127.0.0.1', port: server.port, secure: false };
  const watch = new MailWatch({ accounts: () => [account], password: () => 'pw', stateFile: stateFile(), onMail: () => {} });
  try {
    watch.refresh();
    await until(() => watch.status()[0].status === 'connected');
    const [box] = await watch.search('bill');
    assert.strictEqual(box.mails.length, 30);
    assert.strictEqual(box.mails[0].subject, 'Power bill 0');
    assert.strictEqual(box.mails[29].subject, 'Gas bill 14');
    assert.strictEqual(box.more, 10);
    const [old] = await watch.search('bill', { before: new Date(Date.UTC(2025, 9, 1)) });
    assert.deepStrictEqual([old.mails.length, old.mails[0].subject, old.more], [10, 'Power bill 15', 0]);
    assert.deepStrictEqual(server.writes, []);
  } finally {
    watch.stop();
    await server.close();
  }
});

test('a search in two languages finds the mail of either, newest first, each once', async () => {
  const ago = (days) => new Date(Date.now() - days * 86400000).toUTCString();
  const server = await fakeImap({ user: 'me@example.org', pass: 'pw', messages: [
    { raw: rawMail({ subject: 'Updated terms', text: 'We bill you for gas and more.', date: ago(90) }) },
    { raw: rawMail({ subject: 'Potvrda', text: 'Placanje za struju je zaprimljeno.', date: ago(30) }) },
    { raw: rawMail({ subject: 'Novi racun', text: 'U prilogu je racun za plin (gas bill).', date: ago(20) }) },
    { raw: rawMail({ subject: 'Samo racun', text: 'Za telefon.', date: ago(1) }) },
  ] });
  const account = { id: 'a1', address: 'me@example.org', host: '127.0.0.1', port: server.port, secure: false };
  const watch = new MailWatch({ accounts: () => [account], password: () => 'pw', stateFile: stateFile(), onMail: () => {} });
  const subjects = async (words, also) => (await watch.search(words, { also }))[0].mails.map((x) => x.subject);
  try {
    watch.refresh();
    await until(() => watch.status()[0].status === 'connected');
    assert.deepStrictEqual(await subjects('gas bill', ['racun plin']), ['Novi racun', 'Updated terms']); // never only one of the words
    assert.deepStrictEqual(await subjects('electricity', ['struja']), ['Potvrda']); // "struju" in the mail
    assert.deepStrictEqual(await subjects('nothing-like-this', ['', 'plin']), ['Novi racun']);
    assert.deepStrictEqual(await subjects('', ['x']), []);
  } finally {
    watch.stop();
    await server.close();
  }
});

test('the unread mail of an inbox is listed for the model, newest first, without marking anything', async () => {
  const server = await fakeImap({ user: 'me@example.org', pass: 'pw', messages: [
    { raw: rawMail({ from: 'Old Friend <old@example.org>', subject: 'Read long ago' }), flags: ['\\Seen'] },
    { raw: rawMail({ from: 'Ann Lee <ann@example.org>', subject: 'Figures by Friday', text: 'Please send the totals.' }) },
  ] });
  const account = { id: 'a1', address: 'me@example.org', host: '127.0.0.1', port: server.port, secure: false };
  const watch = new MailWatch({ accounts: () => [account], password: () => 'pw', stateFile: stateFile(), onMail: () => {}, retryMs: 50, noopMs: 60000 });
  try {
    assert.deepStrictEqual(await watch.unread(), []); // nothing is watched yet
    watch.refresh();
    assert.match((await watch.unread())[0].error || 'not connected', /connect/); // said plainly while the connection is not up
    await until(() => watch.status()[0].status === 'connected');
    server.add(rawMail({ from: 'Tom Baker <tom@example.org>', subject: 'Lunch', text: 'Wednesday at 12:30?' }));
    await new Promise((r) => setTimeout(r, 150));
    const [box] = await watch.unread();
    assert.strictEqual(box.account, 'me@example.org');
    assert.deepStrictEqual(box.mails.map((x) => `${x.from}: ${x.subject}`), ['Tom Baker: Lunch', 'Ann Lee: Figures by Friday']);
    assert.match(box.mails[1].text, /Please send the totals/);
    assert.strictEqual(box.mails[1].auto, ''); // from a person
    assert.strictEqual((await watch.unread(8, { days: 1 }))[0].mails.length, 2); // both came within the last day
    assert.strictEqual((await watch.unread(1))[0].more, 1); // one more than was asked for
    assert.deepStrictEqual(server.writes, []); // nothing was marked, moved or deleted
  } finally {
    watch.stop();
    await server.close();
  }
});
