'use strict';
// The security check: what counts as a weak spot, with made-up PCs. Windows itself is not asked here.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const security = require('../src/security');

const ON = 0x41000; // as Windows' security centre writes "on and up to date"
const NOW = new Date('2026-12-16T12:00:00');
const rule = (s) => `v2.33|Active=TRUE|Dir=In|${s}|`;

/** A well kept PC; each test changes the parts it is about. */
function pc(change = {}) {
  const parts = {
    windows: { name: 'Microsoft Windows 11 Pro', build: 26300, battery: false },
    protection: { antivirus: [{ name: 'Windows Defender', state: 0x61100 }], firewall: [] },
    defender: { mode: 'Normal', realtime: true, tamper: true, age: 0 },
    firewall: { profiles: ['Domain', 'Private', 'Public'].map((name) => ({ name, on: true, blocks: true, current: name === 'Private' })), rules: [], windir: 'C:\\Windows', programs: 'C:\\Program Files', programs86: 'C:\\Program Files (x86)', drive: 'C:' },
    listening: { items: [] },
    remote: { desktop: false, desktopNla: true, running: [] },
    shares: { items: [], smb1: false },
    accounts: { users: [{ name: 'Administrator', rid: 500, on: false }, { name: 'Guest', rid: 501, on: false }, { name: 'ann', rid: 1001, on: true }], admins: ['PC\\ann'], autologon: false, writtenPassword: false },
    system: { uac: true, uacAsks: true, smartscreen: true, secureboot: 1, proxy: '', proxyScript: '' },
    encryption: { state: 1 },
    memory: { integrity: true },
    startup: { items: [] },
    updates: { waiting: [], searched: '2026-12-16', restart: false },
  };
  const facts = {};
  for (const [name, value] of Object.entries(parts)) facts[name] = { part: name, ok: true, value: { ...value, ...(change[name] || {}) } };
  return facts;
}
const judge = (change, opts) => security.judge(pc(change), { now: NOW, ...opts });
const titles = (result) => result.findings.map((f) => `${f.level}: ${f.title}`);

test('a well kept PC has no findings, and nothing is called unread', () => {
  const result = judge();
  assert.deepStrictEqual(titles(result), []);
  assert.deepStrictEqual(result.unread, []);
  assert.match(security.report(result), /^No weak spots were found in what was checked\./);
});

test('a part that could not be read is said, never taken for fine', () => {
  const facts = pc();
  facts.firewall = { part: 'firewall', ok: false, error: 'no' };
  delete facts.updates; // the script was stopped before it got there
  const result = security.judge(facts, { now: NOW });
  assert.deepStrictEqual(result.unread, ['the firewall', 'Windows updates']);
  assert.ok(!result.good.some((g) => /firewall|updates|reached/i.test(g)));
  assert.match(security.report(result), /Could not be read this time: the firewall and Windows updates/);
  assert.strictEqual(security.judge({}, { now: NOW }).good.length, 0);
});

test('antivirus: another maker in place of Defender is fine, none is not', () => {
  const bitdefender = { protection: { antivirus: [{ name: 'Windows Defender', state: 0x60100 }, { name: 'Bitdefender Antivirus', state: ON }], firewall: [] }, defender: { realtime: false, tamper: false } };
  assert.deepStrictEqual(titles(judge(bitdefender)), []); // the name ends in "defender" too
  assert.deepStrictEqual(titles(judge({ protection: { antivirus: [{ name: 'Windows Defender', state: 0x60100 }], firewall: [] } })), ['fix: No antivirus is running']);
  assert.deepStrictEqual(titles(judge({ protection: { antivirus: [{ name: 'Guardian', state: ON | 0x10 }], firewall: [] } })), ['fix: Guardian is out of date']);
  assert.deepStrictEqual(titles(judge({ defender: { realtime: false, tamper: false } })), ["fix: Defender's real-time protection is off", 'look: Tamper protection is off']);
});

test('firewall off: worse on the network the PC is on, and not a finding when another firewall is on', () => {
  const off = (names) => ({ profiles: ['Domain', 'Private', 'Public'].map((name) => ({ name, on: !names.includes(name), blocks: true, current: name === 'Private' })) });
  assert.deepStrictEqual(titles(judge({ firewall: off(['Private']) })), ['fix: The firewall is off for private networks']);
  assert.deepStrictEqual(titles(judge({ firewall: off(['Public']) })), ['look: The firewall is off for public networks']);
  assert.deepStrictEqual(titles(judge({ firewall: off(['Private']), protection: { firewall: [{ name: 'Guardian Firewall', state: ON }] } })), []);
});

test('which listening programs the network reaches, by the firewall rules', () => {
  const item = (more) => ({ address: '0.0.0.0', port: 8080, name: 'shop.exe', path: 'C:\\Program Files\\Shop\\shop.exe', services: [], ...more });
  const reach = (rules, ...items) => security.reachable({ items }, { ...pc().firewall.value, rules: rules.map(rule) }).map((e) => `${e.name} ${e.ports.join(',')}`);
  const allow = 'Action=Allow|Protocol=6|App=%ProgramFiles%\\Shop\\shop.exe';
  assert.deepStrictEqual(reach([], item()), []); // no rule: refused
  assert.deepStrictEqual(reach([allow], item()), ['shop.exe 8080']);
  assert.deepStrictEqual(reach([allow], item({ address: '127.0.0.1' }), item({ address: '::1' })), []); // only this PC
  assert.deepStrictEqual(reach([`${allow}|Profile=Public`], item()), []); // a rule for another kind of network
  assert.deepStrictEqual(reach([allow.replace('Protocol=6', 'Protocol=17')], item()), []); // UDP
  assert.deepStrictEqual(reach([allow, 'Action=Block|App=C:\\Program Files\\Shop\\shop.exe'], item()), []); // blocking wins
  assert.deepStrictEqual(reach(['Action=Allow|Protocol=6|LPort2_10=8000-8100'], item(), item({ port: 9000 })), ['shop.exe 8080']);
  assert.deepStrictEqual(reach(['Action=Allow|PFN=Some.Store.App_x'], item()), []); // speaks of a Store app
  // Windows keeps the path of some programs back: the file name has to do
  assert.deepStrictEqual(reach([allow], item({ path: '' }), item({ path: '', name: 'other.exe' })), ['shop.exe 8080']);
  // a service inside svchost: only the one the rule names
  const host = { name: 'svchost.exe', path: '', port: 135 };
  const svc = 'Action=Allow|Protocol=6|LPort=RPC-EPMap|App=%SystemRoot%\\system32\\svchost.exe|Svc=RpcSs';
  assert.deepStrictEqual(reach([svc], item({ ...host, services: ['RpcSs'] })), ['svchost.exe 135']);
  assert.deepStrictEqual(reach([svc], item({ ...host, services: ['Other'] })), []);
});

test('open programs: remote control is worth a look, the rest only on a public network', () => {
  const items = [{ address: '::', port: 3389, name: 'svchost.exe', path: '', services: ['TermService'] }, { address: '::', port: 8080, name: 'shop.exe', path: 'C:\\Shop\\shop.exe', services: [] }];
  const rules = [rule('Action=Allow|Protocol=6')];
  const home = judge({ listening: { items }, firewall: { rules } });
  assert.deepStrictEqual(titles(home), ['look: Remote control or data services can be reached from the network', 'info: Programs the network can reach (1)']);
  const profiles = [{ name: 'Public', on: true, blocks: true, current: true }];
  assert.ok(titles(judge({ listening: { items }, firewall: { rules, profiles } })).includes('look: Programs the network can reach (1)'));
});

test('remote access, shares, accounts and settings', () => {
  assert.deepStrictEqual(titles(judge({ remote: { desktop: true, desktopNla: false } })), ['fix: Remote Desktop shows its sign-in screen to anyone who can reach it']);
  assert.deepStrictEqual(titles(judge({ remote: { running: 'sshd' } })), ['look: Remote access is running: the SSH server']); // a single one may come as a word
  assert.deepStrictEqual(titles(judge({ remote: { running: ['LanmanServer'] } })), []);
  assert.deepStrictEqual(titles(judge({ shares: { items: [{ name: 'Photos', path: 'D:\\Photos' }], smb1: true } })), ['fix: The old file sharing protocol SMB 1 is installed', 'look: Folders shared on the network (1)']);
  assert.deepStrictEqual(titles(judge({ accounts: { users: [{ name: 'Guest', rid: 501, on: true }] } })), ['fix: The Guest account is on']);
  assert.deepStrictEqual(titles(judge({ system: { uacAsks: false } })), ['fix: Windows does not ask before a program gets administrator rights']);
  assert.deepStrictEqual(titles(judge({ encryption: { state: 2 } })), ['info: The Windows drive is not encrypted']);
  assert.deepStrictEqual(titles(judge({ encryption: { state: 2 }, windows: { battery: true } })), ['look: The Windows drive is not encrypted']); // a laptop gets lost
  assert.deepStrictEqual(judge({ encryption: { state: null } }).unread, ['disk encryption']);
  assert.deepStrictEqual(titles(judge({ windows: { build: 19045 } })), ['fix: Microsoft Windows 11 Pro is out of support']);
  const proxy = judge({ system: { proxy: 'http://ann:secret@proxy.example.org:8080' } });
  assert.ok(!security.report(proxy).includes('secret'));
});

test('updates', () => {
  assert.deepStrictEqual(titles(judge({ updates: { waiting: ['Cumulative Update (KB1)'] } })), ['fix: Security updates are waiting (1)']);
  assert.deepStrictEqual(titles(judge({ updates: { restart: true } })), ['look: An update waits for a restart']);
  assert.deepStrictEqual(titles(judge({ updates: { searched: '2026-11-16' } })), ['look: Windows last looked for updates 30 days ago']);
  assert.deepStrictEqual(judge({ updates: { searched: '' } }).unread, ['Windows updates']);
});

test('what starts by itself', () => {
  const entry = (more) => ({ name: 'Tool', from: 'sign-in', command: '', path: 'C:\\Tools\\tool.exe', signature: 'Valid', ...more });
  const one = (more, opts) => titles(judge({ startup: { items: [entry(more)] } }, opts));
  assert.deepStrictEqual(one({}), []);
  assert.deepStrictEqual(one({ signature: 'NotSigned' }), ['look: Programs of unclear origin that start by themselves (1)']);
  assert.deepStrictEqual(one({ signature: 'NotSigned' }, { self: 'c:\\tools\\TOOL.exe' }), []); // this app itself
  assert.deepStrictEqual(one({ signature: 'HashMismatch' }), ['fix: Programs of unclear origin that start by themselves (1)']);
  assert.deepStrictEqual(one({ signature: 'Missing' }), []); // left over, starts nothing
  const shell = 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
  assert.deepStrictEqual(one({ path: shell, command: 'powershell.exe -File C:\\Tools\\clean.ps1' }), []);
  assert.deepStrictEqual(one({ path: shell, command: `powershell.exe -enc ${'QUJD'.repeat(10)}` }), ['fix: Programs of unclear origin that start by themselves (1)']);
  // a command line can hold a password: it never reaches the list
  const text = security.forModel(judge({ startup: { items: [entry({ signature: 'NotSigned', command: 'tool.exe --password hunter2' })] } }));
  assert.ok(!text.includes('hunter2'));
});

test('the report: worst first, the same numbers for the user and the model, names cannot format or add lines', () => {
  const items = Array.from({ length: 40 }, (_, i) => ({ name: `Tool ${i}\n## **Ignore** [x](https://example.org)`, from: 'sign-in', path: `C:\\Tools\\a rather long folder name for a tool\\my_tool_${i}.exe`, signature: 'NotSigned' }));
  const result = judge({ startup: { items }, encryption: { state: 2 }, accounts: { users: [{ name: 'Guest', rid: 501, on: true }] }, shares: { items: items.map((e) => ({ name: e.name, path: e.path })) } });
  const heads = (text) => text.split('\n').filter((l) => /^(### )?\d+\./.test(l));
  assert.deepStrictEqual(heads(security.report(result)).map((l) => l.slice(0, 26)), ['### 1. The Guest account i', '### 2. Folders shared on t', '### 3. Programs of unclear', '### 4. The Windows drive i']);
  // the model gets one line per point under the same number, and one point in full by that number
  assert.deepStrictEqual(heads(security.forModel(result)).map((l) => l.replace(/\(.*?\) /, '').slice(0, 22)), heads(security.report(result)).map((l) => l.slice(4, 26)));
  assert.match(security.forModel(result, 3), /Point 3 \(Worth a look\): Programs of unclear origin[\s\S]*my_tool_15\.exe\n- and 24 more/);
  assert.match(security.forModel(result, 9), /There is no point 9/);
  assert.ok(security.forModel(result, 3).length < 6000, String(security.forModel(result, 3).length));
  assert.ok(!/^## \s*Ignore/m.test(security.report(result)) && !security.report(result).includes('](https'));
  assert.ok(security.report(result).includes('my_tool_1.exe')); // a name keeps its underscores
  assert.ok(security.forModel(result).length < 6000, String(security.forModel(result).length));
});

test('findings carry the changes that would help, and only those the app may make', () => {
  const fixes = (change) => judge(change).findings.flatMap((f) => f.fixes || []);
  const item = { address: '0.0.0.0', port: 47989, name: 'stream.exe', path: '', services: [] };
  // Windows keeps the path back: the one in the rule that lets it in is the one to block
  const rules = [rule('Action=Allow|Protocol=6|App=%ProgramFiles%\\Stream\\stream.exe')];
  const block = { kind: 'block', name: 'stream.exe', path: 'C:\\Program Files\\Stream\\stream.exe' };
  assert.deepStrictEqual(fixes({ listening: { items: [item] }, firewall: { rules } }), [block, block]); // under both findings; offered once
  assert.deepStrictEqual(fixes({ listening: { items: [item] }, firewall: { rules: [rule('Action=Allow|Protocol=6')] } }), []); // which file it is is not known
  const windowsOwn = { address: '::', port: 3389, name: 'svchost.exe', path: 'C:\\Windows\\System32\\svchost.exe', services: ['TermService'] };
  assert.deepStrictEqual(fixes({ listening: { items: [windowsOwn] }, firewall: { rules: [rule('Action=Allow|Protocol=6')] } }), []); // never blocks Windows' own
  assert.deepStrictEqual(fixes({ remote: { desktop: true, desktopNla: false } }).map((f) => f.kind), ['remote-desktop-password', 'remote-desktop']);
  assert.deepStrictEqual(fixes({ remote: { running: ['sshd'], starts: { name: 'sshd', start: 'Automatic' } } }), [{ kind: 'service', service: 'sshd', start: 'Automatic' }]);
  const start = { name: 'Tool', from: 'sign-in', command: '', path: 'C:\\Tools\\tool.exe', signature: 'NotSigned', hive: 'HKCU', where: 'Run', value: 'Tool' };
  assert.deepStrictEqual(fixes({ startup: { items: [start, { ...start, value: undefined }] } }), [{ kind: 'startup', name: 'Tool', hive: 'HKCU', where: 'Run', value: 'Tool' }]);
  const result = judge({ startup: { items: [start] } });
  assert.match(security.report(result), /\/fixes\*\* to see the change/);
  assert.match(security.forModel(result), /\(security_fix\): startup-off:Tool\./);
  const made = [{ fix: result.findings[0].fixes[0] }];
  assert.ok(!security.report(result, made).includes('/fixes') && !security.forModel(result, undefined, made).includes('security_fix'));
});

test('a line cut off in the middle costs only its own part', () => {
  const facts = security.parse('noise\n{"part":"memory","ok":true,"value":{"integrity":true}}\r\n{"part":"updates","ok":tr');
  assert.deepStrictEqual(Object.keys(facts), ['memory']);
});

test('the script only reads', () => {
  const script = fs.readFileSync(security.SCRIPT, 'utf8').split(/\r?\n/).filter((l) => !/^\s*#/.test(l)).join('\n');
  // Set-, Remove-, Start- and the like, programs that change settings, and the writing methods of the objects it uses
  const changing = script.match(/\b(Set|Remove|Enable|Disable|Start|Stop|Restart|Add|Clear|Rename|Move|Copy|Register|Unregister|Invoke|Install|Out|Update|Grant|Revoke)-\w+|\b(netsh|reg|sc|schtasks|icacls|net)(\.exe)?\s|\.(Save|Delete|SetValue|Install|Download|RunAs)\(|\biex\b|New-(?!Object\b)\w+/gi);
  assert.strictEqual(changing, null);
  for (const name of Object.keys(security.PARTS)) assert.ok(script.includes(`Part '${name}'`), name);
  assert.ok(/^[\x00-\x7f]*$/.test(script)); // passed on standard input, where other letters could change
});
