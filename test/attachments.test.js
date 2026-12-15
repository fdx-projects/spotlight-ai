'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { nameOf, cleanName, choose, save, sweep } = require('../src/attachments');
const { opensSafely, classify } = require('../src/safety');
const { MailWatch } = require('../src/mail');
const { GraphWatch, signIn } = require('../src/msgraph');
const { fakeImap, rawMail } = require('./fake-imap');
const { fakeMicrosoft } = require('./fake-microsoft');

const until = async (what, ms = 4000) => { const end = Date.now() + ms; while (!what()) { if (Date.now() > end) throw new Error('waited too long'); await new Promise((r) => setTimeout(r, 15)); } };
const scratch = () => fs.mkdtempSync(path.join(os.tmpdir(), 'spot-attach-'));
const PDF = Buffer.from('%PDF-1.4 a bill \u0001\u00ff'.repeat(5000), 'latin1'); // longer than what a list reads of a mail

test('a name the sender chose cannot leave the folder or hide what the file is', () => {
  assert.strictEqual(cleanName('Račun 11-2026.pdf'), 'Račun 11-2026.pdf');
  assert.strictEqual(cleanName('..\\..\\Startup\\bill.pdf'), 'bill.pdf');
  assert.strictEqual(cleanName('C:/Windows/bill.pdf'), 'bill.pdf');
  assert.strictEqual(cleanName('bill.pdf:evil.exe'), 'bill.pdf_evil.exe'); // no hidden stream
  assert.strictEqual(cleanName('con.pdf'), '_con.pdf');
  assert.strictEqual(cleanName('..'), 'attachment');
  assert.strictEqual(cleanName(`${'a'.repeat(400)}.pdf`), `${'a'.repeat(100)}.pdf`);
  for (const bad of ['bill.pdf.exe', 'bill.pdf.exe. . ', 'bill\u202Efdp.exe', 'bill.docm', 'page.html', 'bill.zip', 'bill.lnk', 'bill', 'bill.pdf:x.js']) assert.strictEqual(opensSafely(cleanName(bad)), false, bad);
  for (const good of ['bill.PDF', 'scan.jpg', 'offer.docx']) assert.strictEqual(opensSafely(cleanName(good)), true, good);
});

test('a logo in the text is no attachment; the one meant is found by its name', () => {
  assert.strictEqual(nameOf({ type: 'image/png', name: 'logo.png', cid: '<x>', disposition: 'inline' }), '');
  assert.strictEqual(nameOf({ type: 'image/png', name: 'photo.png', cid: '<x>', disposition: 'attachment' }), 'photo.png');
  assert.strictEqual(nameOf({ type: 'application/pdf', disposition: 'attachment' }), 'attachment.pdf');
  const files = [{ name: 'Račun studeni.pdf' }, { name: 'Uplatnica studeni.pdf' }];
  assert.strictEqual(choose(files, 'racun'), files[0]);
  assert.strictEqual(choose(files, 'Uplatnica studeni.pdf'), files[1]);
  assert.strictEqual(choose(files, 'studeni'), null); // both
  assert.strictEqual(choose(files, ''), null);
  assert.strictEqual(choose([files[0]], ''), files[0]);
  assert.strictEqual(choose([files[0]], 'contract'), null); // not what was asked for
});

test('a saved attachment is marked as coming from the internet, and goes after a day', async () => {
  const dir = scratch();
  const file = await save(dir, 'bill.pdf', PDF);
  assert.ok(fs.readFileSync(file).equals(PDF));
  if (process.platform === 'win32') assert.match(fs.readFileSync(`${file}:Zone.Identifier`, 'utf8'), /ZoneId=3/);
  fs.writeFileSync(path.join(dir, 'other.txt'), 'x');
  await sweep(dir);
  assert.ok(fs.existsSync(file));
  await sweep(dir, Date.now() + 25 * 3600000);
  assert.ok(!fs.existsSync(file) && fs.existsSync(path.join(dir, 'other.txt')));
  fs.rmSync(dir, { recursive: true });
});

test('safety: opening and reading are free on this PC, asked about when the model is elsewhere', () => {
  const at = (args, ctx) => classify('mail_attachment', args, ctx).level;
  for (const action of ['open', 'read']) {
    assert.strictEqual(at({ action, mail: 1 }, { modelIsLocal: () => true }), 'allow');
    assert.strictEqual(at({ action, mail: 1 }, { modelIsLocal: () => false }), 'confirm');
  }
  assert.strictEqual(at({ action: 'open' }, { elevated: true, modelIsLocal: () => true }), 'block');
  assert.strictEqual(at({ action: 'read' }, { elevated: true, modelIsLocal: () => true }), 'allow');
});

test('IMAP: the list names the attachments, the file comes whole, and nothing is marked', async () => {
  const server = await fakeImap({ user: 'me@example.org', pass: 'pw', messages: [
    { raw: rawMail({ subject: 'Gas bill', text: 'Your bill is attached.', files: [{ name: 'bill.pdf', content: PDF }, { name: 'data.xml', type: 'application/xml', content: '<a/>' }] }) },
    { raw: rawMail({ subject: 'Gas prices', text: 'No file here.' }) },
  ] });
  const account = { id: 'a1', address: 'me@example.org', host: '127.0.0.1', port: server.port, secure: false };
  const watch = new MailWatch({ accounts: () => [account], password: () => 'pw', stateFile: path.join(scratch(), 's.json'), onMail: () => {} });
  try {
    watch.refresh();
    await until(() => watch.status()[0].status === 'connected');
    const [box] = await watch.search('gas');
    assert.deepStrictEqual(box.mails.map((m) => m.attachments), [[], ['bill.pdf', 'data.xml']]);
    assert.deepStrictEqual(await box.mails[0].files(), []);
    const files = await box.mails[1].files();
    assert.deepStrictEqual(files.map((f) => f.name), ['bill.pdf', 'data.xml']);
    assert.ok((await files[0].get()).equals(PDF));
    assert.deepStrictEqual((await watch.unread())[0].mails[1].attachments, ['bill.pdf', 'data.xml']);
    assert.deepStrictEqual(server.writes, []);
    watch.stop();
    await assert.rejects(box.mails[1].files(), /not connected/);
  } finally {
    watch.stop();
    await server.close();
  }
});

test('Microsoft: names when asked, the file itself only when it is opened, links are refused', async () => {
  const ID = '11111111-2222-3333-4444-555555555555';
  const ms = await fakeMicrosoft({ clientId: ID });
  process.env.SPOTLIGHT_AI_MS_LOGIN_URL = ms.loginUrl;
  process.env.SPOTLIGHT_AI_GRAPH_URL = ms.graphUrl;
  ms.add({ subject: 'Gas bill', files: [{ name: 'logo.png', type: 'image/png', inline: true, content: 'x' }, { name: 'bill.pdf', content: PDF }, { name: 'Shared plan', kind: 'referenceAttachment' }] });
  let { refreshToken } = await signIn({ clientId: ID, openUrl: (url) => fetch(url).then((r) => r.text()) });
  const watch = new GraphWatch({ clientId: () => ID, accounts: () => [{ id: 'g1', address: 'ann@example.org' }], token: () => refreshToken, saveToken: (_a, t) => { refreshToken = t; }, stateFile: path.join(scratch(), 's.json'), onMail: () => {}, whyNoCard: () => '' });
  try {
    for (const [box] of [await watch.search('gas'), await watch.unread()]) {
      assert.strictEqual(box.mails[0].hasAttachments, true);
      const files = await box.mails[0].files();
      assert.deepStrictEqual(files.map((f) => f.name), ['bill.pdf', 'Shared plan']);
      assert.ok((await files[0].get()).equals(PDF));
      await assert.rejects(files[1].get(), /a link/);
    }
    ms.add({ subject: 'Novi racun', text: 'racun za plin' });
    const both = await watch.search('gas bill', { also: ['racun plin', 'gas'] }); // the bill is found by two of them, and listed once
    assert.deepStrictEqual(both[0].mails.map((m) => m.subject), ['Novi racun', 'Gas bill']);
    assert.ok(ms.calls.every((c) => c.startsWith('GET ') || c === 'POST /login/token'));
  } finally {
    await ms.close();
  }
});
