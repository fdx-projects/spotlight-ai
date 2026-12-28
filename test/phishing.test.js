'use strict';
const test = require('node:test');
const assert = require('node:assert');
const ph = require('../src/phishing');
const { material } = require('../src/background');

const has = (lines, re) => lines.some((l) => re.test(l));

test('base domain keeps what a company owns', () => {
  assert.strictEqual(ph.baseDomain('mail.paypal.com'), 'paypal.com');
  assert.strictEqual(ph.baseDomain('e.mail.paypal.co.uk'), 'paypal.co.uk');
  assert.strictEqual(ph.baseDomain('shop.example.com.hr'), 'example.com.hr');
  assert.strictEqual(ph.baseDomain('example.org'), 'example.org');
});

test('a brand in the name with an address elsewhere is a warning sign', () => {
  const f = ph.facts({ from: 'Coinbase Support', address: 'alerts@secure-wallet-update.example', title: 'Action needed on your account', text: 'Update your details: https://secure-wallet-update.example/login' });
  assert.ok(has(f.signs, /says Coinbase, but the address alerts@secure-wallet-update\.example/));
  assert.ok(has(f.lines, /links go to: secure-wallet-update\.example \(all at the sender's domain\)/));
});

test('the real brand sending from its own domain is no warning sign', () => {
  const f = ph.facts({ from: 'PayPal', address: 'service@mail.paypal.de', title: 'Receipt for your payment', text: 'See https://www.paypal.com/activity' });
  assert.deepStrictEqual(f.signs, []);
  assert.ok(has(f.lines, /names PayPal, and the sender's domain paypal\.de belongs to it/));
  const ms = ph.facts({ from: 'Microsoft account team', address: 'account-security-noreply@accountprotection.microsoft.com', title: 'Unusual sign-in activity', text: 'https://account.live.com/activity' });
  assert.deepStrictEqual(ms.signs, []);
});

test('a brand-like link domain that is not the brand', () => {
  const f = ph.facts({ from: 'PayPal Service', address: 'service@paypal-billing-update.example', title: 'Payment failed', text: 'https://paypal-billing-update.example/restore' });
  assert.ok(has(f.signs, /link goes to paypal-billing-update\.example, which uses the name PayPal/));
});

test('a link whose text shows one address and leads to another', () => {
  const links = ph.linksFromHtml('<p>Log in at <a href="https://evil.example/x?a=1&amp;b=2">https://www.paypal.com/signin</a> or <a href="https://evil.example">Click</a></p>');
  assert.deepStrictEqual(links[0], { href: 'https://evil.example/x?a=1&b=2', shown: 'https://www.paypal.com/signin' });
  const f = ph.facts({ from: 'Billing', address: 'billing@evil.example', title: 'Invoice', text: 'Pay today.', links });
  assert.ok(has(f.signs, /shows www\.paypal\.com as its text but leads to evil\.example/));
});

test('reply-to elsewhere, an address in the name, bare internet addresses', () => {
  const f = ph.facts({ from: 'ceo@example.org', address: 'boss.office@gmail.com', replyTo: 'payments@other.example', title: 'Urgent', text: 'Open http://203.0.113.7/pay' });
  assert.ok(has(f.signs, /name shows the address ceo@example\.org/));
  assert.ok(has(f.signs, /Replies would go to payments@other\.example/));
  assert.ok(has(f.signs, /bare internet address \(203\.0\.113\.7\)/));
  assert.ok(has(f.lines, /free mail service \(gmail\.com\)/));
  assert.ok(!has(f.signs, /free mail/), 'people write from free mail too: a fact for the model, not a sign by itself');
});

test('cryptocurrency addresses, but not tokens inside links', () => {
  assert.deepStrictEqual(ph.cryptoAddresses('Send 0.1 BTC to bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh now'), ['bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh']);
  assert.deepStrictEqual(ph.cryptoAddresses('to 1BoatSLRHtKNngkdXEeobR76b53LETtpyT'), ['1BoatSLRHtKNngkdXEeobR76b53LETtpyT']);
  assert.deepStrictEqual(ph.cryptoAddresses('https://track.example/c/1BoatSLRHtKNngkdXEeobR76b53LETtpyT'), []);
  assert.deepStrictEqual(ph.cryptoAddresses('Order 2026-0067, invoice 2026-118, tracking ZX 0000 1234'), []);
  const f = ph.facts({ from: 'Hacker', address: 'x@mail.example', title: 'I have your data', text: 'Pay to bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh' });
  assert.ok(has(f.signs, /cryptocurrency address/));
});

test('the user\'s own domain and mail without links are said', () => {
  const f = ph.facts({ from: 'Nina Park', address: 'nina.park@example.org', account: 'sam@example.org', title: 'VPN passwords expire Friday', text: 'Change yours in the portal.' });
  assert.ok(has(f.lines, /same domain as the user's own address/));
  assert.ok(has(f.lines, /no links/));
  assert.deepStrictEqual(f.signs, []);
});

const answer = (claims, asks, signs = []) => JSON.stringify({ claims_to_be: claims, asks, signs });
const [PERSON, OWN, BRAND, NOONE] = ph.CLAIMS;
const [NOTHING, OFFER, SIGNIN, PAY, GIFT] = ph.ASKS;

test('the verdict is made in code from what the mail asks and the checked facts', () => {
  const fake = ph.facts({ from: 'PayPal Service', address: 'service@paypal-billing-update.example', title: 'Payment failed', text: 'https://paypal-billing-update.example/restore' });
  assert.strictEqual(ph.parseCheck(answer(BRAND, PAY, ['Urgent.']), fake).phishing, true);
  assert.strictEqual(ph.parseCheck(answer(BRAND, NOTHING), fake).phishing, false, 'a wrong domain alone, asking nothing, is no warning');
  const real = ph.facts({ from: 'PayPal', address: 'service@paypal.de', title: 'Receipt', text: 'https://www.paypal.com/activity' });
  assert.strictEqual(ph.parseCheck(answer(BRAND, SIGNIN, ['Asks to sign in.']), real).phishing, false, 'the real service asking to sign in');
  const colleague = ph.facts({ from: 'Tom Baker', address: 'tom.baker@example.org', account: 'sam@example.org', title: 'Favour', text: 'Buy gift cards' });
  assert.strictEqual(ph.parseCheck(answer(PERSON, GIFT), colleague).phishing, true, 'gift cards always warn: a sender can be forged');
  assert.strictEqual(ph.parseCheck(answer(PERSON, PAY), colleague).phishing, false);
  const admin = ph.facts({ from: 'Mail Administrator', address: 'admin@mail-storage-verify.example', account: 'sam@example.org', title: 'Mailbox full', text: 'verify' });
  assert.match(ph.parseCheck(answer(OWN, SIGNIN), admin).why, /own company or mail provider from mail-storage-verify\.example/);
  assert.strictEqual(ph.parseCheck(answer(BRAND, SIGNIN), admin).phishing, true, 'an administrator name counts even when the model says a named company');
  const helpdesk = ph.facts({ from: 'IT Helpdesk', address: 'helpdesk@example.org', account: 'sam@example.org', title: 'Password', text: '' });
  assert.strictEqual(ph.parseCheck(answer(OWN, SIGNIN), helpdesk).phishing, false, 'the real helpdesk at the user\'s own domain');
  assert.strictEqual(ph.facts({ from: 'Microsoft account team', address: 'x@y.example' }).admin, false, 'a brand is named: the brand rule decides');
  const it = ph.facts({ from: 'Nina Park', address: 'nina.park@example.org', account: 'sam@example.org', title: 'VPN', text: 'change it' });
  assert.strictEqual(ph.parseCheck(answer(OWN, SIGNIN), it).phishing, false);
  const ms = ph.facts({ from: 'Microsoft account team', address: 'x@accountprotection.microsoft.com', account: 'sam@hotmail.com', title: 'Sign-in', text: '' });
  assert.strictEqual(ph.parseCheck(answer(OWN, SIGNIN), ms).phishing, false, 'the mail provider of a Hotmail user is Microsoft');
  const free = ph.facts({ from: 'Stein Accounts', address: 'stein.accounts@gmail.com', title: 'Invoice', text: '' });
  assert.strictEqual(ph.parseCheck(answer(BRAND, PAY), free).phishing, true);
  const coins = ph.facts({ from: 'x', address: 'x@mail.example', title: 'I recorded you', text: 'bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh' });
  assert.strictEqual(ph.parseCheck(answer(NOONE, PAY), coins).phishing, true);
  assert.strictEqual(ph.parseCheck(answer(NOONE, OFFER), coins).phishing, false);
});

const REDEEM = 'https://login.microsoftonline.com/redeem?rd=https%3a%2f%2finvitations.microsoft.com%2fredeem%2f%3ftenant%3d1%26user%3d2%26ticket%3dabc%26ver%3d2.0';
const invitation = (change = {}, href = REDEEM) => ({
  from: 'Microsoft Invitations on behalf of Stein Furniture', address: 'invites@stein-furniture.example', replyTo: 'laura@stein.example', account: 'sam@example.org',
  title: 'Laura Stein invited you to collaborate with Stein Furniture', text: 'Accept invitation',
  links: [{ href: 'https://myapplications.microsoft.com/?tenantid=1', shown: 'https://myapplications.microsoft.com/?tenantid=1' }, { href, shown: 'Accept invitation' }, { href: 'http://go.microsoft.com/fwlink/?LinkId=521839', shown: 'Privacy Statement' }],
  ...change,
});
const judged = (item, asks = SIGNIN, claims = BRAND) => ph.parseCheck(answer(claims, asks), ph.facts(item)).phishing;

test('a Microsoft guest invitation sent for another company is no phishing', () => {
  assert.strictEqual(judged(invitation()), false);
  assert.strictEqual(judged(invitation({ address: 'invites@steinfurniture.onmicrosoft.com' })), false);
  assert.strictEqual(judged(invitation({ from: 'Pozivnice tvrtke Microsoft u ime tvrtke STEIN d.o.o.' })), false, 'in any language');
  assert.strictEqual(judged(invitation(), SIGNIN, OWN), false);
  assert.ok(has(ph.facts(invitation()).lines, /Replies would go to laura@stein\.example/), 'the model still hears it');
  assert.match(ph.inviteNote(invitation()), /Accept only if you expect it from laura@stein\.example\.$/);
});

test('a fake invitation is still caught', () => {
  const EVIL = [
    'https://evil.example/redeem', 'https://login.microsoftonline.com.evil.example/redeem', 'http://login.microsoftonline.com/redeem',
    'https://login.microsoftonline.com@evil.example/redeem', 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize?client_id=1',
    REDEEM.replace('invitations.microsoft.com', 'evil.example'), REDEEM.replace('invitations.microsoft.com', 'invitations.microsoft.com.evil.example'),
    REDEEM.replace('invitations.microsoft.com', 'invitations.microsoft.com%40evil.example'), 'https://stein.sharepoint.com/x',
  ];
  for (const href of EVIL) {
    assert.strictEqual(judged(invitation({}, href)), true, href);
    const beside = invitation();
    beside.links.push({ href, shown: 'More' });
    assert.strictEqual(judged(beside), true, `beside the real link: ${href}`);
  }
  assert.strictEqual(judged(invitation({ text: 'Accept here: https://evil.example/x' })), true, 'a link in the text');
  assert.strictEqual(judged(invitation({ oddLinks: true })), true);
  assert.strictEqual(judged(invitation({ links: [] })), true, 'no invitation link at all');
  assert.strictEqual(judged(invitation({ address: 'support@stein-furniture.example' })), true);
  assert.strictEqual(judged(invitation({ from: 'Microsoft Invitations on behalf of Microsoft Billing' })), true, 'a company calling itself Microsoft');
  assert.strictEqual(judged(invitation({ from: 'Microsoft Invitations on behalf of PayPal' })), true);
  assert.strictEqual(judged(invitation(), PAY), true);
  assert.strictEqual(judged(invitation(), GIFT), true);
});

test('replies to another domain of the same company are no warning sign', () => {
  const mail = (address, replyTo) => ({ from: 'PlayStation', address, replyTo, title: 'Privacy policy update', text: 'Sign in to read it.' });
  assert.strictEqual(judged(mail('email@email.playstation.com', 'reply-1.2@playstation.sony.com')), false);
  assert.strictEqual(judged(mail('email@email.playstation.com', 'reply@playstation.sony.example')), true);
  assert.strictEqual(judged(mail('email@email.playstation.com', 'reply@playstation-sony.com')), true);
  assert.strictEqual(judged(mail('accounts@stein-office.example', 'accounts@stein-office.sony.com')), true, 'only the company\'s own domains among themselves');
});

test('a copied invitation warns even when the model sees nothing in it', () => {
  for (const href of ['https://login.microsoftonline.com.evil.example/redeem', 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize?client_id=1']) assert.strictEqual(judged(invitation({}, href), NOTHING, PERSON), true, href);
  assert.strictEqual(judged(invitation(), NOTHING, PERSON), false);
  const more = invitation(); // a real one whose company links its own privacy statement: not certain, so the model's answer still counts
  more.links.push({ href: 'https://stein-furniture.example/privacy', shown: 'Privacy' });
  assert.strictEqual(judged(more, NOTHING), false);
  assert.strictEqual(judged({ from: 'Microsoft', address: 'invites@microsoft.com', title: 'x', links: [{ href: 'https://www.microsoft.com/x', shown: 'x' }] }, NOTHING), false, 'Microsoft itself');
  assert.strictEqual(judged({ from: 'Ann Lee', address: 'invites@party.example', title: 'Party', links: [{ href: 'https://party.example', shown: 'x' }] }, NOTHING), false, 'an ordinary invites@ address');
});

test('links the app cannot read are noticed', () => {
  assert.strictEqual(ph.oddLinks('<link rel="x" href="y"><a href="https://a.example">A</a><a href="mailto:a@example.org">m</a>'), false);
  assert.strictEqual(ph.oddLinks(''), false);
  for (const bad of ['<a href="tel:+1555">call</a>', '<a href="//evil.example">x</a>', '<a href="&#104;ttps://evil.example">x</a>', '<form action="https://evil.example">', '<a href="https://evil.example">never closed', '<area href="https://evil.example">']) assert.strictEqual(ph.oddLinks(`<a href="https://a.example">A</a>${bad}`), true, bad);
});

test('an answer that is not the shape is not phishing', () => {
  assert.strictEqual(ph.parseCheck('not json', { signs: ['x'] }).phishing, false);
  assert.strictEqual(ph.parseCheck('{"claims_to_be":"x","asks":"pay"}', { signs: ['x'] }).phishing, false);
});

test('the warning is written by the app, facts first, at most four signs', () => {
  const item = { from: 'Coinbase', address: 'a@b-wallet.example', title: 'Verify', text: 'x' };
  const text = ph.warning(item, { phishing: true, why: 'x', signs: ['The sender\'s email address is not from Coinbase', 'Threatens to close the account', 'Asks to verify through a link', 'Urgent deadline', 'Generic greeting'] });
  const lines = text.split('\n');
  assert.match(lines[0], /^Likely phishing or a scam\. Do not open its links/);
  assert.match(lines[1], /says Coinbase/);
  assert.deepStrictEqual(lines.slice(2), ['- Threatens to close the account.', '- Urgent deadline.'], 'address and link talk is left to the checked facts; two of the model\'s own at most');
  assert.ok(lines.slice(1).every((l) => /^- .*\.$/.test(l)));
  const bare = ph.warning({ from: 'Tom', address: 'tom@example.org', title: 'x', text: 'no links here' }, { phishing: true, why: 'asks for gift cards, cryptocurrency or an urgent transfer', signs: [] });
  assert.match(bare, /\n- It asks for gift cards, cryptocurrency or an urgent transfer\.$/);
});

test('the request carries the facts and the sender\'s address', () => {
  const messages = ph.checkMessages({ source: 'Mail', from: 'PayPal Service', address: 'service@paypal-billing-update.example', title: 'Payment failed', text: 'Hi' }, material);
  assert.strictEqual(messages[0].role, 'system');
  assert.match(messages[1].content, /^Facts checked by the app:\n- The sender's address is service@paypal-billing-update\.example/);
  assert.match(messages[1].content, /From: PayPal Service <service@paypal-billing-update\.example>/);
});
