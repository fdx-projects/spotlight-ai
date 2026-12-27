'use strict';
// One-time codes in mail: which mails have one, which code it is, and that every other mail still goes the usual way.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const codes = require('../src/codes');
const { MailWatch, readMessage, whyNoCard } = require('../src/mail');
const { fakeImap, rawMail } = require('./fake-imap');

const until = async (check, ms = 4000) => { const t0 = Date.now(); while (!check()) { if (Date.now() - t0 > ms) throw new Error('waited too long'); await new Promise((r) => setTimeout(r, 25)); } };
const find = (subject, text, automatic = true) => codes.find({ subject, text }, automatic);

test('the code is found in the subject, on the line that announces it, or on the lines around it', () => {
  assert.strictEqual(find('Your verification code', 'Hi,\n\nYour verification code is:\n\n482913\n\nIt expires in 10 minutes.'), '482913');
  assert.strictEqual(find('G-123456 is your Google verification code', ''), 'G-123456');
  assert.strictEqual(find('Sign in to Example', 'Use this code to sign in: 735 201\nIf this was not you, ignore this mail.'), '735 201');
  assert.strictEqual(find('Example confirmation code: ABC-DEF', ''), 'ABC-DEF');
  assert.strictEqual(find('Your code', 'Your one-time passcode is K7Q2ZP. Call +44 20 7946 0958 for help.'), 'K7Q2ZP');
  assert.strictEqual(find('Example', 'Your Example code: 1234'), '1234'); // a short code right after "code:"
  assert.strictEqual(find('Sign in', '519 302\nis your sign-in code.'), '519 302');
  // other languages: a mail is written in its sender's language, so every language's words count
  assert.strictEqual(find('Vaš kod za prijavu', 'Vaš jednokratni kod je 5521.\nVrijedi 5 minuta.'), '5521');
  assert.strictEqual(find('Ihr Bestätigungscode', 'Ihr Bestätigungscode lautet 662190.'), '662190');
});

test('no code where there is none: times, dates, years, prices, discounts, a person\'s "code"', () => {
  assert.strictEqual(find('Meeting', 'See you at 14:30 on 12.12.2026, room 4021'), '');
  assert.strictEqual(find('Invoice 2026-0412', 'Your code is in the attachment.'), '');
  assert.strictEqual(find('Big sale', 'Use promo code SAVE2026 for 20% off'), '');
  assert.strictEqual(find('Your parcel', 'Tracking code: 00340434161094042557'), '');
  assert.strictEqual(find('Code review', 'The code review moved to 1430 tomorrow.', false), ''); // a person: the plain word is not enough
  assert.strictEqual(find('Code review', 'The code review moved to 1430 tomorrow.', true), ''); // automatic: a short number needs "code:"
  assert.strictEqual(find('Price', 'The code costs 1500 € and ships in 2026.'), '');
  assert.strictEqual(find('Two', 'Your code is 111111\nor use 222222\nyour code 333333'), ''); // two different codes: not guessed at
  assert.strictEqual(find('Re: login code', 'Hi,\n\n> Your login code is 448812\n\nwhy did I get this?', false), ''); // only in the quoted part
});

/** A mail as an HTML-only sender writes it, with the footer that has a postcode in it. */
const htmlMail = (body, type = 'text/html; charset=utf-8') => readMessage(`From: Parcel App <info@parcel.example>\r\nTo: me@example.org\r\nSubject: One more step - verification of your address\r\nDate: ${new Date().toUTCString()}\r\nMIME-Version: 1.0\r\nList-Unsubscribe: <https://parcel.example/u>\r\nContent-Type: ${type}\r\n\r\n${body}`);
const FOOT = '<p>Parcel Ltd<br>1 Mill Lane<br>10000 Springfield</p>';

test('the ways a verification mail is laid out', async () => {
  const digits = (tag) => [...'065155'].map((d) => `<${tag}>${d}</${tag}>`).join('');
  for (const [name, body] of Object.entries({
    'under the words': `<p>Your verification code:</p><h1>065155</h1>${FOOT}`,
    'the words again above the postcode': `<p>Enter the code in the app</p><h1>065155</h1><p>The code is valid for 10 minutes.</p>${FOOT}`,
    'another form of the word': `<p>Dovrši registraciju unosom verifikacijskog koda:</p><h1>065155</h1>${FOOT}`,
    'never called a code': `<p>Type this number into the app to go on.</p><h1>065155</h1>${FOOT}`,
    'a box for each digit': `<p>Your verification code:</p><table><tr>${digits('td')}</tr></table>${FOOT}`,
    'a line for each digit': `<p>Your verification code:</p>${digits('div')}${FOOT}`,
    'more text in between': `<p>Your verification code is ready.</p><p>Thank you.</p><p>Type it into the app.</p><p>It is valid for 10 minutes.</p><h1>065155</h1>${FOOT}`,
  })) assert.strictEqual(codes.find(await htmlMail(body), true), '065155', name);
  const stub = '--b\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nPlease open this mail in a browser.\r\n--b\r\nContent-Type: text/html; charset=utf-8\r\n\r\n<style>.a{color:#065156}</style><p>Your verification code:</p><h1>065155</h1>\r\n--b--\r\n';
  assert.strictEqual(codes.find(await htmlMail(stub, 'multipart/alternative; boundary="b"'), true), '065155', 'only in the HTML part');
});

test('a mail about confirming something without a code, or with two, gets none; the log line shows no digits', async () => {
  const link = await htmlMail(`<p>Press the button to confirm your address.</p>${FOOT}`);
  assert.strictEqual(codes.find(link, true), '');
  const two = await htmlMail(`<p>Type this number:</p><h1>065155</h1><p>or this one:</p><h1>774201</h1>${FOOT}`);
  assert.strictEqual(codes.find(two, true), '');
  assert.match(codes.missed(two, true), /^###### \| ###### \|/);
  assert.ok(!/\d/.test(codes.missed(two, true)));
  assert.ok(!/K7Q|ZP/.test(codes.missed({ subject: 'Verification', text: 'Take K7Q2ZP or ABC-DEF' }, true)));
  assert.strictEqual(codes.missed({ subject: 'Winter sale', text: 'Only 4999 today' }, true), '');
  // the same number in a shop's mail, or in a person's, is no code
  assert.strictEqual(find('Your order has shipped', 'Order number:\n\n551020\n\nThank you.'), '');
  assert.strictEqual(find('Verification of the drawings', 'The numbers are:\n551020', false), '');
});

test('a code card only for fresh mail that is not the user\'s own, and not when cards or code cards are off', () => {
  const account = { address: 'me@example.org' };
  const now = Date.parse('2026-12-14T10:00:00Z');
  const message = { address: 'no-reply@shop.example', subject: 'Your verification code', text: 'Your verification code is 482913', date: new Date(now - 60000) };
  assert.strictEqual(codes.codeOf(message, account, { now }), '482913');
  assert.strictEqual(codes.codeOf({ ...message, date: new Date(now - 20 * 60000) }, account, { now }), ''); // most likely run out
  assert.strictEqual(codes.codeOf(message, account, { now, on: false }), '');
  assert.strictEqual(codes.codeOf(message, account, { now, mode: 'off' }), '');
  assert.strictEqual(codes.codeOf({ ...message, address: 'me@example.org' }, account, { now }), '');
  const card = codes.card({ id: 'x', title: 'Your verification code', code: '482913' });
  assert.deepStrictEqual([card.copy, card.noAsk, card.kind], ['482913', true, 'code']);
  assert.deepStrictEqual(['482 913', '482-913', 'G-123456', 'ABC-DEF', 'K7Q2ZP'].map(codes.forCopy), ['482913', '482913', '123456', 'ABC-DEF', 'K7Q2ZP']);
});

test('an inbox: a code mail from an automatic sender gets a code card, other mail goes the usual way, a delivery notice too', async () => {
  const server = await fakeImap({ user: 'me@example.org', pass: 'pw', messages: [] });
  const account = { id: 'a1', address: 'me@example.org', host: '127.0.0.1', port: server.port, secure: false };
  const got = [];
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'spot-codes-')), 'mail-state.json');
  let on = true;
  const watch = new MailWatch({ accounts: () => [account], password: () => 'pw', stateFile: file, codes: () => on, onMail: (item) => got.push(item), retryMs: 50, noopMs: 60 });
  watch.refresh();
  await until(() => watch.status()[0].status === 'connected');
  const date = new Date().toUTCString();
  server.add(rawMail({ from: 'Example <no-reply@example.com>', subject: 'Your sign-in code', text: 'Your sign-in code is 904417.', date }));
  server.add(rawMail({ from: 'Ann Lee <ann@example.org>', subject: 'Figures by Friday', text: 'Please send the totals by 1500.', date }));
  server.add(rawMail({ from: 'Shop <no-reply@shop.example>', subject: 'Your order has shipped', text: 'Order 55102 is on its way.', date }));
  await until(() => got.length === 3);
  assert.deepStrictEqual(got.map((m) => [m.title, m.code]), [['Your sign-in code', '904417'], ['Figures by Friday', undefined], ['Your order has shipped', undefined]]);
  // code cards off, or a code mail no longer fresh: the automatic sender's code mail gets no card at all, as before
  on = false;
  server.add(rawMail({ from: 'Example <no-reply@example.com>', subject: 'Your sign-in code', text: 'Your sign-in code is 120934.', date }));
  server.add(rawMail({ from: 'Ann Lee <ann@example.org>', subject: 'Later', text: 'One more thing.', date }));
  await until(() => got.length >= 4);
  on = true; // the next one is on, but an hour old
  server.add(rawMail({ from: 'Example <no-reply@example.com>', subject: 'Your sign-in code', text: 'Your sign-in code is 555123.', date: new Date(Date.now() - 3600000).toUTCString() }));
  server.add(rawMail({ from: 'Ann Lee <ann@example.org>', subject: 'Last', text: 'Done.', date }));
  await until(() => got.length >= 5);
  await new Promise((r) => setTimeout(r, 150));
  assert.deepStrictEqual(got.slice(3).map((m) => m.title), ['Later', 'Last']);
  watch.stop();
  await server.close();
});

test('whyNoCard is unchanged for mail without a code', async () => {
  const account = { address: 'me@example.org' };
  const m = await readMessage(rawMail({ from: 'Shop <no-reply@shop.example>', subject: 'Deals', text: 'Big savings.' }));
  assert.strictEqual(whyNoCard(m, account, 'automatic'), 'an automatic sender');
  assert.strictEqual(codes.codeOf(m, account, { automatic: true, now: m.date.getTime() }), '');
});
