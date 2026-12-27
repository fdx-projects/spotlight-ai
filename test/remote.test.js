'use strict';
// Connections to other computers: names, files and words. No connection is made and nothing on the PC is changed.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { Remote, parseTarget, fingerprint, ownAddresses, setupFile, readServers, whyNot } = require('../src/remote');

const HOST_KEY = `ssh-ed25519 ${Buffer.alloc(51, 7).toString('base64')}`;
const store = () => new Remote({ dir: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'spot-remote-')), 'My 100% files', 'ssh'), seal: (s) => `sealed:${Buffer.from(s).toString('hex')}`, open: (s) => Buffer.from(s.slice(7), 'hex').toString() });

test('what is typed after /connect', () => {
  assert.deepStrictEqual(parseTarget('ann@192.168.1.20'), { user: 'ann', host: '192.168.1.20', port: 22, name: '192.168.1.20' });
  assert.deepStrictEqual(parseTarget(' Ann Smith@Office-PC:2222 Office PC '), { user: 'Ann Smith', host: 'office-pc', port: 2222, name: 'Office PC' });
  assert.strictEqual(parseTarget('čedo@laptop').user, 'čedo');
  for (const bad of ['', 'ann', '@host', 'ann@', 'ann@-oProxyCommand=calc', 'ann@host:0', 'ann@host:99999', 'a"b@host', 'ann@ho st\nx', 'ann\nProxyCommand calc@host', '-l@host', 'ann@host a"b', 'ann@host x\ny', 'ann%h@host']) {
    assert.strictEqual(parseTarget(bad), null, bad);
  }
});

test('the fingerprint is the one ssh-keygen shows', () => {
  const pub = 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIK0o+PI5Z9IQqZku6RUmIduGYKOMwDjef20BcBWkVNub';
  assert.match(fingerprint(pub), /^SHA256:[A-Za-z0-9+/]{43}$/);
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'spot-key-')), 'k.pub');
  fs.writeFileSync(file, `${pub} x\n`);
  const said = spawnSync('C:\\Windows\\System32\\OpenSSH\\ssh-keygen.exe', ['-l', '-f', file], { encoding: 'utf8' });
  if (!said.error) assert.strictEqual(said.stdout.split(' ')[1], fingerprint(pub));
});

test("ssh's settings file holds only what was checked", () => {
  const r = store();
  const c = { id: 'pc-0123abcd', name: 'Office', user: 'WORK\\ann', host: 'office-pc', port: 2222, hostKey: HOST_KEY };
  r.save([c]);
  const text = fs.readFileSync(r.file('config'), 'utf8');
  assert.match(text, /User "WORK\\\\ann"/);
  assert.match(text, /100%% files\/ssh\/known_hosts"/); // ssh fills in % signs itself
  assert.match(text, /StrictHostKeyChecking yes/);
  assert.ok(text.indexOf('Host pc-0123abcd') < text.indexOf('Host *'));
  assert.strictEqual(fs.readFileSync(r.file('known_hosts'), 'utf8'), `pc-0123abcd ${HOST_KEY}\n`);
  assert.strictEqual(r.find('office').id, c.id);
  assert.strictEqual(r.find('off').id, c.id);
  assert.strictEqual(r.find('my office pc').id, c.id);
  assert.strictEqual(r.find('officer'), null);
  assert.strictEqual(r.find('home'), null);
  assert.strictEqual(r.find(''), null);
  // a list that was tampered with
  for (const bad of [{ host: 'x\n  ProxyCommand calc' }, { user: 'a"\n  ProxyCommand calc' }, { id: 'pc-1\nHost *' }, { port: '22' }, { hostKey: `${HOST_KEY}\nother key` }, { name: 5 }]) {
    fs.writeFileSync(r.file('computers.json'), JSON.stringify([{ ...c, ...bad }]));
    assert.deepStrictEqual(r.list(), [], JSON.stringify(bad));
  }
  fs.writeFileSync(r.file('computers.json'), 'null');
  assert.deepStrictEqual(r.list(), []);
});

test('two computers of one name are told apart, and one part of a name that fits two chooses neither', async () => {
  const r = store();
  r.test = async () => ({ ok: true, text: '' });
  await r.add(parseTarget('ann@pc-one Office'), HOST_KEY);
  await r.add(parseTarget('ann@pc-two Office'), HOST_KEY);
  assert.deepStrictEqual(r.list().map((c) => c.name), ['Office', 'Office 2']);
  assert.strictEqual(r.find('offic'), null);
  await r.add(parseTarget('ann@pc-two Attic'), HOST_KEY); // the same one again: replaced
  assert.deepStrictEqual(r.list().map((c) => c.name), ['Office', 'Attic']);
  r.test = async () => ({ ok: false, text: 'no' });
  assert.strictEqual((await r.add(parseTarget('ann@pc-three'), HOST_KEY)).ok, false);
  assert.strictEqual(r.list().length, 2);
  r.remove(r.list()[0].id);
  assert.deepStrictEqual(r.list().map((c) => c.name), ['Attic']);
});

test('the setup file lets in one key, from this PC only, and holds no secret', () => {
  const text = setupFile({ publicKey: `${HOST_KEY} spotlight-ai`, pc: "ANN'S-PC\"", addresses: ['192.168.1.5', '10.0.0.2'] });
  assert.ok(text.includes(`$key = 'restrict,pty,port-forwarding,permitopen="127.0.0.1:3389" ${HOST_KEY} spotlight-ai-ANNS-PC'`));
  assert.ok(text.includes("$addresses = @('192.168.1.5', '10.0.0.2')"));
  assert.ok(!/__[A-Z]+__/.test(text.replace(/__PROGRAMDATA__/g, '')));
  assert.ok(!/PRIVATE KEY|SPOT_SSH_PASS/.test(text));
  assert.ok(!/[^\r]\n/.test(text)); // cmd needs Windows line ends
  assert.ok(/^[\x00-\x7f]*$/.test(text)); // no letters that a code page could change
  assert.strictEqual(text.indexOf('#SETUP#'), text.lastIndexOf('#SETUP#')); // the line that looks for the mark must not be found itself
  assert.throws(() => setupFile({ publicKey: 'nothing', pc: 'x', addresses: ['10.0.0.2'] }));
  assert.throws(() => setupFile({ publicKey: HOST_KEY, pc: 'x', addresses: [] }));
  assert.throws(() => setupFile({ publicKey: HOST_KEY, pc: 'x', addresses: ["10.0.0.2'); calc"] }));
  const script = text.slice(text.indexOf('#SETUP#') + 7);
  const said = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "$e = $null; [void][Management.Automation.Language.Parser]::ParseInput([Console]::In.ReadToEnd(), [ref]$null, [ref]$e); \"errors: $($e.Count) $e\""], { input: script, encoding: 'utf8' });
  if (!said.error) assert.match(said.stdout, /^errors: 0/);
});

test("this PC's addresses: not its own loop, not a rented VPN", () => {
  const a = (address, more) => ({ family: 'IPv4', internal: false, address, ...more });
  assert.deepStrictEqual(ownAddresses({ Ethernet: [a('192.168.1.5'), { family: 'IPv6', address: 'fe80::1' }], Loopback: [a('127.0.0.1', { internal: true })], 'Wi-Fi': [a('169.254.1.1')], NordLynx: [a('10.5.0.2')], 'Home VPN': [a('10.9.0.3')] }), ['192.168.1.5', '10.9.0.3']);
});

test('what went wrong, in plain words', () => {
  const c = { name: 'Office', user: 'ann', host: 'office-pc' };
  assert.ok(whyNot('Host key verification failed.', c).changed);
  assert.match(whyNot('connect to host office-pc port 22: Connection timed out', c).text, /did not answer/);
  assert.match(whyNot('connect to host office-pc port 22: Connection refused', c).text, /setup file there again/);
  assert.match(whyNot('ann@office-pc: Permission denied (publickey).', c).text, /did not let the key in/);
  assert.match(whyNot('Could not resolve hostname office-pc: No such host is known.', c).text, /no computer called/);
});

const CONFIG = `# my servers
Host web.example shop
  HostName 192.0.2.10
  User ann
  IdentityFile ~/.ssh/secret
Host *
  User nobody
host = "api.example"
\tUSER=bob
Host shop.example !old -oProxyCommand=calc a&calc x|y %PATH%
  HostName 192.0.2.11
Host web.example
  User second
Match host web.example
  User third
`;

test("the servers of the user's own SSH settings", () => {
  assert.deepStrictEqual(readServers(CONFIG).map((x) => [x.name, x.where]), [['web.example', 'ann@192.0.2.10'], ['shop', 'ann@192.0.2.10'], ['api.example', 'bob@api.example'], ['shop.example', '192.0.2.11']]);
  assert.ok(!JSON.stringify(readServers(CONFIG)).includes('secret'));
  assert.deepStrictEqual(readServers(''), []);
});

test('which computer is meant', () => {
  const r = store();
  assert.deepStrictEqual(r.choose('web'), {}); // no such file: nothing known
  r.serversFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'spot-config-')), 'config');
  fs.writeFileSync(r.serversFile, CONFIG.replace(/\n/g, '\r\n'));
  assert.strictEqual(r.choose('the web server').computer.name, 'web.example');
  assert.strictEqual(r.choose('API').computer.name, 'api.example');
  assert.strictEqual(r.choose('shop').computer.name, 'shop'); // the exact name wins over shop.example
  assert.deepStrictEqual(r.choose('example').several, ['web.example', 'api.example', 'shop.example']);
  for (const none of ['garage', '', 'my pc', undefined]) assert.deepStrictEqual(r.choose(none), {}, String(none));
  r.save([{ id: 'pc-0123abcd', name: 'Web', user: 'ann', host: 'attic', port: 22, hostKey: HOST_KEY }]);
  assert.strictEqual(r.choose('web').computer.id, 'pc-0123abcd'); // one the user added and named comes first
});

test('saving a server in the SSH settings: checked, appended, nothing else touched', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spot-sshcfg-'));
  const file = path.join(dir, '.ssh', 'config');
  const r = new Remote({ dir, seal: (s) => s, open: (s) => s, servers: file });
  const plan = r.planServer({ host: '192.0.2.55', user: 'sam-web', name: 'maple' });
  assert.deepStrictEqual(plan, { name: 'maple', host: '192.0.2.55', user: 'sam-web', port: 22, block: 'Host maple\n    HostName 192.0.2.55\n    User sam-web' });
  assert.strictEqual(r.planServer({ host: 'Web.Example', port: 2222 }).block, 'Host web.example\n    HostName web.example\n    Port 2222'); // no name: the host
  r.addServer(plan); // no file yet: made
  assert.deepStrictEqual(r.servers().map((s) => [s.name, s.where]), [['maple', 'sam-web@192.0.2.55']]);
  fs.writeFileSync(file, 'Host old\n  HostName old.example\n  IdentityFile ~/k'); // no final newline
  r.addServer(r.planServer({ host: '192.0.2.56', user: 'bob', name: 'two' }));
  const text = fs.readFileSync(file, 'utf8');
  assert.ok(text.startsWith('Host old\n  HostName old.example\n  IdentityFile ~/k\n'));
  assert.deepStrictEqual(r.servers().map((s) => s.name), ['old', 'two']);
  assert.match(r.planServer({ host: '192.0.2.57', name: 'OLD' }).error, /already exists/); // never twice
  for (const bad of [{ host: '' }, { host: 'a b' }, { host: 'h\nProxyCommand calc' }, { host: '-oProxyCommand=calc' }, { host: 'h', user: 'a b' }, { host: 'h', user: 'a\nHost x' }, { host: 'h', user: '-l' }, { host: 'h', port: 0 }, { host: 'h', port: '22x' }, { host: 'h', name: 'x\ny' }, { host: 'h', name: '-x' }]) {
    assert.ok(r.planServer(bad).error, JSON.stringify(bad));
  }
  assert.throws(() => r.addServer({ error: 'x' }));
});

test('removing a server from the SSH settings: only its block, a copy kept, shared lines left alone', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spot-sshrm-'));
  const file = path.join(dir, 'config');
  const r = new Remote({ dir, seal: (s) => s, open: (s) => s, servers: file });
  const original = 'Host keep\r\n  HostName keep.example\r\n\r\n# added by Spotlight AI\r\nHost maple\r\n    HostName 192.0.2.55\r\n    User bob\r\n\r\nHost a b\r\n  HostName shared.example\r\n\r\nHost last\r\n  HostName last.example\r\n';
  fs.writeFileSync(file, original);
  const plan = r.planRemove('Maple');
  assert.deepStrictEqual(plan, { name: 'Maple', block: '# added by Spotlight AI\nHost maple\n    HostName 192.0.2.55\n    User bob' });
  r.removeServer(plan);
  assert.strictEqual(fs.readFileSync(file, 'utf8'), 'Host keep\r\n  HostName keep.example\r\n\r\nHost a b\r\n  HostName shared.example\r\n\r\nHost last\r\n  HostName last.example\r\n');
  assert.strictEqual(fs.readFileSync(`${file}.spotlight-backup`, 'utf8'), original);
  assert.deepStrictEqual(r.servers().map((s) => s.name), ['keep', 'a', 'b', 'last']);
  assert.match(r.planRemove('a').error, /shared/); // a line with two names is the user's to edit
  assert.match(r.planRemove('nothing').error, /no server/);
  for (const bad of ['', '*', '-x', 'a b', 'keep\nHost last']) assert.ok(r.planRemove(bad).error, bad);
  const p2 = r.planRemove('last'); // the last block, and a file that changed after it was shown
  fs.appendFileSync(file, '  User changed\r\n');
  assert.throws(() => r.removeServer(p2), /changed/);
  r.removeServer(r.planRemove('last'));
  assert.ok(!fs.readFileSync(file, 'utf8').includes('last'));
  r.save([{ id: 'pc-0123abcd', name: 'Web', user: 'ann', host: 'attic', port: 22, hostKey: HOST_KEY }]);
  assert.match(r.planRemove('web').error, /\/connect/);
});
