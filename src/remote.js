'use strict';
/*
 * Secure connections to the user's other computers (/connect and the connect_computer tool), with the SSH that comes
 * with Windows. The app makes one key for this PC, a setup file that lets this key in on the other PC, and keeps
 * which computers were added. Everything lives in <data>/ssh:
 *
 *   id_ed25519      the key, locked with a password of its own
 *   computers.json  the computers, each with the host key the user compared
 *   pass            that password, sealed by Windows for this user
 *   config          written from computers.json for ssh; known_hosts likewise
 *
 * The model can ask for a window to a computer that was added. It gets no way to run anything there.
 */
const { spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');

const TOOLS = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'OpenSSH');
const SETUP = path.join(__dirname, 'remote-setup.ps1');
const ASKPASS = path.join(__dirname, 'askpass.cmd');
const HOST_KEY = /^ssh-ed25519 [A-Za-z0-9+/]{60,80}={0,2}$/;

/** "ann@192.168.1.20", "ann@office-pc:2222 Office": { user, host, port, name }, or null. */
function parseTarget(text) {
  const m = String(text || '').trim().match(/^([^@"]{1,64})@([a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?)(?::(\d{1,5}))?(?:\s+(.{1,40}))?$/i);
  if (!m) return null;
  const t = { user: m[1].trim(), host: m[2].toLowerCase(), port: Number(m[3] || 22), name: (m[4] || m[2]).trim() };
  return valid(t) ? t : null;
}

// These end up in ssh's settings file: letters and a few signs, nothing that could start a line, an option or a quote
const valid = (c) => !!c && typeof c.user === 'string' && /^[\p{L}\p{N}_][\p{L}\p{N}_. \\-]{0,63}$/u.test(c.user)
  && typeof c.host === 'string' && /^[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?$/.test(c.host)
  && Number.isInteger(c.port) && c.port > 0 && c.port < 65536
  && typeof c.name === 'string' && /^[\p{L}\p{N}][\p{L}\p{N}_. ()-]{0,39}$/u.test(c.name);

const fingerprint = (hostKey) => `SHA256:${crypto.createHash('sha256').update(Buffer.from(hostKey.split(' ')[1], 'base64')).digest('base64').replace(/=+$/, '')}`;

// Rented VPNs: their addresses are the same for many people and lead to no computer of the user's
const RENTED = /nord|proton|mullvad|surfshark|expressvpn|windscribe/i;

/** This PC's own addresses, for the other PC's firewall. */
function ownAddresses(interfaces = os.networkInterfaces()) {
  return [...new Set(Object.entries(interfaces).filter(([name]) => !RENTED.test(name)).flatMap(([, list]) => list || []).filter((a) => a && a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')).map((a) => a.address))];
}

/** The file for the other PC: a few lines that ask for administrator rights, then remote-setup.ps1 in the same file. */
function setupFile({ publicKey, pc, addresses }) {
  const bare = String(publicKey).trim().split(/\s+/).slice(0, 2).join(' ');
  if (!HOST_KEY.test(bare)) throw new Error('The key of this PC could not be read.');
  if (!addresses.length || !addresses.every((a) => net.isIPv4(a))) throw new Error('This PC is not connected to a network.');
  const from = String(pc).replace(/[^A-Za-z0-9_-]/g, '') || 'PC';
  // May open a window and pass Remote Desktop through, and nothing else
  const line = `restrict,pty,port-forwarding,permitopen="127.0.0.1:3389" ${bare} spotlight-ai-${from}`;
  const script = fs.readFileSync(SETUP, 'utf8').replace('__KEY__', () => line).replace('__FROM__', () => from).replace('__ADDRESSES__', () => addresses.join("', '"));
  const head = [
    '@echo off',
    'set "SPOT_SELF=%~f0"',
    'if "%~1"=="admin" goto admin',
    'powershell -NoProfile -Command "Start-Process -Verb RunAs -FilePath $env:SPOT_SELF -ArgumentList admin"',
    'exit /b',
    ':admin',
    // the part after the mark, read from this same file
    'powershell -NoProfile -ExecutionPolicy Bypass -Command "$t = [IO.File]::ReadAllText($env:SPOT_SELF); & ([scriptblock]::Create($t.Substring($t.IndexOf(\'#\' + \'SETUP#\') + 7)))"',
    'exit /b',
    '#SETUP#',
  ];
  return `${head.join('\r\n')}\r\n${script.replace(/\r?\n/g, '\r\n')}`;
}

/**
 * The servers of the user's own SSH settings (~/.ssh/config, which VS Code writes too): names, addresses and accounts.
 * The keys are left to ssh. Patterns (Host *) are no servers, and files named with Include are not followed.
 */
function readServers(text) {
  const found = new Map();
  let now = [];
  for (const line of String(text).split(/\r?\n/)) {
    const m = line.match(/^\s*([a-z]+)(?:\s*=\s*|\s+)(.+?)\s*$/i);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const value = m[2].replace(/^"(.*)"$/, '$1');
    if (key === 'match') now = [];
    else if (key === 'host') {
      // the name goes into a command line, so only plain ones; one that starts with - would be an option
      now = value.split(/\s+/).filter((n) => /^[a-z0-9_][a-z0-9._-]{0,200}$/i.test(n)).map((n) => {
        if (!found.has(n)) found.set(n, { id: `ssh:${n}`, name: n, own: true, user: '', host: '' });
        return found.get(n);
      });
    } else if (key === 'hostname') now.forEach((s) => { s.host = s.host || value; }); // ssh goes by the first one as well
    else if (key === 'user') now.forEach((s) => { s.user = s.user || value; });
  }
  return [...found.values()].map((s) => ({ ...s, where: `${s.user ? `${s.user}@` : ''}${s.host || s.name}` }));
}

/**
 * A server to write into the user's SSH settings, checked: plain characters only, since these go into a file that ssh reads
 * line by line. Nothing is written for a name that is already there. @returns {{name, host, user, port, block}|{error: string}}
 */
function planServer(args, taken = []) {
  const a = args || {};
  const host = String(a.host || '').trim().toLowerCase();
  const user = String(a.user || '').trim();
  const port = a.port === undefined || a.port === '' || a.port === null ? 22 : Number(a.port);
  const name = String(a.name || '').trim() || host;
  if (!/^[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?$/.test(host)) return { error: 'the address is not a plain host name or IPv4 address' };
  if (user && !/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}$/.test(user)) return { error: 'the account name has signs that are not allowed (letters, digits, _ . - only)' };
  if (!Number.isInteger(port) || port < 1 || port > 65535) return { error: 'the port is not a number from 1 to 65535' };
  if (!/^[A-Za-z0-9_][A-Za-z0-9._-]{0,60}$/.test(name)) return { error: 'the name has signs that are not allowed (letters, digits, _ . - only)' };
  if (taken.some((t) => String(t).toLowerCase() === name.toLowerCase())) return { error: `a server or computer called ${name} already exists` };
  const lines = [`Host ${name}`, `    HostName ${host}`];
  if (user) lines.push(`    User ${user}`);
  if (port !== 22) lines.push(`    Port ${port}`);
  return { name, host, user, port, block: lines.join('\n') };
}

/**
 * Where the block of one server stands in the text of the SSH settings: its Host line up to the next Host or Match line, with the
 * note Spotlight AI writes above its own blocks. Only a Host line with that one name qualifies: a line shared with other names
 * or patterns is the user's to edit. @returns {{from, to, lines: string[]}|{error: string}}
 */
function findBlock(text, name) {
  const lines = String(text).split(/\r?\n/);
  const want = String(name || '').trim().toLowerCase();
  if (!/^[a-z0-9_][a-z0-9._-]{0,200}$/.test(want)) return { error: 'there is no server of that name' };
  const heads = [];
  lines.forEach((l, i) => { const m = l.match(/^\s*(host|match)(?:\s*=\s*|\s+)(.*?)\s*$/i); if (m) heads.push({ i, host: m[1].toLowerCase() === 'host', names: m[2].replace(/"/g, '').split(/\s+/).filter(Boolean) }); });
  const at = heads.filter((h) => h.host && h.names.some((n) => n.toLowerCase() === want));
  if (!at.length) return { error: 'there is no server of that name in the SSH settings' };
  if (at.length > 1 || at[0].names.length > 1) return { error: 'its Host line is shared with other names, or the name stands more than once: the user has to edit the file by hand' };
  const h = at[0];
  const next = heads.find((x) => x.i > h.i);
  let to = next ? next.i : lines.length;
  while (to > h.i + 1 && !lines[to - 1].trim()) to--; // blank lines after it stay
  let from = h.i;
  if (from > 0 && /^# added by Spotlight AI\s*$/.test(lines[from - 1])) from--;
  return { from, to, lines: lines.slice(from, to) };
}

/** What ssh said when it did not work, in plain words. */
function whyNot(said, c) {
  if (/host key verification failed|identification has changed/i.test(said)) return { changed: true, text: `STOPPED: ${c.name} does not show the key you confirmed. Either Windows or its SSH server was installed again there, or another computer is answering at ${c.host}. If you cannot explain it, do not connect. If you can, remove the computer in /connect and add it again.` };
  if (/could not resolve|name or service not known|no such host/i.test(said)) return { text: `There is no computer called ${c.host} in this network. Try its address in numbers.` };
  if (/timed out|unreachable|no route/i.test(said)) return { text: `${c.name} did not answer at ${c.host}. It may be off or asleep, or this PC has a new address (now ${ownAddresses().join(', ') || 'none'}) that its firewall does not know. In that case make a new setup file and run it there.` };
  if (/connection refused/i.test(said)) return { text: `${c.name} is on, but its SSH server is not running. Run the setup file there again.` };
  if (/permission denied|too many authentication/i.test(said)) return { text: `${c.name} did not let the key in for "${c.user}". Check the account name, and that the setup file was made on this PC.` };
  return { text: `No connection to ${c.name}: ${String(said).replace(/\s+/g, ' ').trim().slice(-200) || 'ssh gave no reason'}` };
}

class Remote {
  /** @param {{dir: string, seal: (s: string) => string, open: (s: string) => string}} how seal/open: Windows' encryption for this user */
  constructor({ dir, seal, open, servers = '' }) {
    this.dir = dir;
    this.serversFile = servers;
    this.seal = seal;
    this.unseal = open;
    this.tunnels = new Set();
  }

  file(name) { return path.join(this.dir, name); }

  available() { return fs.existsSync(path.join(TOOLS, 'ssh.exe')); }

  list() {
    try { return [].concat(JSON.parse(fs.readFileSync(this.file('computers.json'), 'utf8'))).filter((c) => valid(c) && /^pc-[a-f0-9]{8}$/.test(c.id) && HOST_KEY.test(c.hostKey)); } catch { return []; }
  }

  servers() {
    try { return readServers(fs.readFileSync(this.serversFile, 'utf8')); } catch { return []; }
  }

  /** Check a server the model wants added; the names in use are the added computers and the servers of the file. */
  planServer(args) {
    return planServer(args, [...this.list().map((c) => c.name), ...this.servers().map((s) => s.name)]);
  }

  /** Append a checked plan to the user's SSH settings; the rest of the file is left as it is. */
  addServer(plan) {
    if (!plan || plan.error || !this.serversFile) throw new Error('nothing to add');
    let old = '';
    try { old = fs.readFileSync(this.serversFile, 'utf8'); } catch { /* no file yet */ }
    fs.mkdirSync(path.dirname(this.serversFile), { recursive: true });
    const eol = old.includes('\r\n') || !old ? '\r\n' : '\n';
    const gap = old && !old.endsWith('\n') ? eol : '';
    fs.appendFileSync(this.serversFile, `${gap}${old ? eol : ''}# added by Spotlight AI${eol}${plan.block.replace(/\n/g, eol)}${eol}`);
  }

  /** Check which server of the SSH settings the model wants gone. @returns {{name, block}|{error: string}} */
  planRemove(name) {
    if (this.list().some((c) => c.name.toLowerCase() === String(name || '').trim().toLowerCase())) return { error: 'that computer was added in /connect and is removed there, not here' };
    let text;
    try { text = fs.readFileSync(this.serversFile, 'utf8'); } catch { return { error: 'there are no SSH settings yet' }; }
    const b = findBlock(text, name);
    return b.error ? b : { name: String(name).trim(), block: b.lines.join('\n') };
  }

  /** Cut that block out of the file. A copy of the file as it was is kept beside it first. The block must still be as it was shown. */
  removeServer(plan) {
    if (!plan || plan.error || !this.serversFile) throw new Error('nothing to remove');
    const text = fs.readFileSync(this.serversFile, 'utf8');
    const b = findBlock(text, plan.name);
    if (b.error || b.lines.join('\n') !== plan.block) throw new Error('the file has changed since it was shown');
    const eol = text.includes('\r\n') ? '\r\n' : '\n';
    const lines = text.split(/\r?\n/);
    lines.splice(b.from, b.to - b.from);
    // two blank lines in a row where the block stood become one
    if (b.from > 0 && b.from < lines.length && !lines[b.from - 1].trim() && !lines[b.from].trim()) lines.splice(b.from, 1);
    fs.copyFileSync(this.serversFile, `${this.serversFile}.spotlight-backup`);
    fs.writeFileSync(this.serversFile, lines.join(eol));
  }

  /** The computer the user means, among the added ones and the servers. @returns {{computer}|{several: string[]}|{}} */
  choose(words) {
    const w = String(words || '').trim().toLowerCase();
    const servers = this.servers();
    const computer = this.find(w) || servers.find((s) => s.name.toLowerCase() === w);
    if (computer) return { computer };
    // "the maple server" for maple.dev.local: the words that stand in some name count, the others do not
    const known = w.split(/[\s,]+/).filter((x) => x.length > 2 && servers.some((s) => s.name.toLowerCase().includes(x)));
    const close = known.length ? servers.filter((s) => known.every((x) => s.name.toLowerCase().includes(x))) : [];
    return close.length === 1 ? { computer: close[0] } : close.length ? { several: close.map((s) => s.name) } : {};
  }

  find(words) {
    const w = String(words || '').trim().toLowerCase();
    const all = this.list();
    if (!w) return null;
    // "office" for "Office PC" and "my office pc" for "Office", as long as only one fits
    const close = all.filter((c) => c.name.toLowerCase().includes(w) || ` ${w} `.includes(` ${c.name.toLowerCase()} `));
    return all.find((c) => c.name.toLowerCase() === w || c.host === w) || (close.length === 1 ? close[0] : null);
  }

  save(list) {
    fs.mkdirSync(this.dir, { recursive: true });
    fs.writeFileSync(this.file('computers.json.part'), JSON.stringify(list, null, 2));
    fs.renameSync(this.file('computers.json.part'), this.file('computers.json'));
    this.writeConfig(list);
  }

  // In ssh's settings: forward slashes, and % doubled, since ssh fills in things like %h itself
  quoted(name) { return `"${this.file(name).replace(/\\/g, '/').replace(/%/g, '%%')}"`; }

  entry(c, known) {
    return [`Host ${c.id}`, `  HostName ${c.host}`, `  Port ${c.port}`, `  User "${c.user.replace(/\\/g, '\\\\')}"`, `  HostKeyAlias ${c.id}`, `  UserKnownHostsFile ${this.quoted(known)}`].join('\n');
  }

  writeConfig(list) {
    const common = ['Host *', `  IdentityFile ${this.quoted('id_ed25519')}`, '  IdentitiesOnly yes', '  IdentityAgent none', '  PreferredAuthentications publickey', '  PasswordAuthentication no', '  HostKeyAlgorithms ssh-ed25519', '  StrictHostKeyChecking yes', '  GlobalKnownHostsFile none', '  UpdateHostKeys no', '  AddressFamily inet', '  ConnectTimeout 8', '  ServerAliveInterval 30', '  ForwardAgent no', '  NumberOfPasswordPrompts 1'];
    fs.writeFileSync(this.file('known_hosts'), list.map((c) => `${c.id} ${c.hostKey}\n`).join(''));
    fs.writeFileSync(this.file('config'), `# Written by Spotlight AI\n${[...list.map((c) => this.entry(c, 'known_hosts')), common.join('\n')].join('\n\n')}\n`);
  }

  // The key's password reaches ssh through askpass.cmd, in the environment of that one process
  env() {
    return { ...process.env, SSH_ASKPASS: ASKPASS, SSH_ASKPASS_REQUIRE: 'force', SPOT_SSH_PASS: this.unseal(fs.readFileSync(this.file('pass'), 'utf8')) };
  }

  run(tool, args, { env = process.env, timeout = 20000 } = {}) {
    return new Promise((resolve) => {
      const p = spawn(path.join(TOOLS, tool), args, { windowsHide: true, env, stdio: ['ignore', 'pipe', 'pipe'] });
      let out = '';
      let err = '';
      const timer = setTimeout(() => { err += ' timed out'; p.kill(); }, timeout);
      p.stdout.on('data', (d) => { out += d; });
      p.stderr.on('data', (d) => { err += d; });
      p.on('error', (e) => { clearTimeout(timer); resolve({ code: -1, out, err: e.message }); });
      p.on('close', (code) => { clearTimeout(timer); resolve({ code, out, err }); });
    });
  }

  /** The public half of this PC's key; the key is made the first time. */
  async publicKey() {
    const key = this.file('id_ed25519');
    if (!fs.existsSync(key) || !fs.existsSync(this.file('pass'))) {
      fs.mkdirSync(this.dir, { recursive: true });
      for (const f of ['id_ed25519', 'id_ed25519.pub']) fs.rmSync(this.file(f), { force: true }); // without its password it opens nothing
      const pass = crypto.randomBytes(24).toString('base64url').replace(/^-/, 'a');
      fs.writeFileSync(this.file('pass'), this.seal(pass)); // first, and it fails when Windows cannot seal it
      const made = await this.run('ssh-keygen.exe', ['-q', '-t', 'ed25519', '-N', pass, '-C', 'spotlight-ai', '-f', key]);
      if (made.code !== 0) throw new Error(`The key could not be made: ${made.err.trim().slice(0, 200)}`);
    }
    return fs.readFileSync(`${key}.pub`, 'utf8').trim();
  }

  async setup() { return setupFile({ publicKey: await this.publicKey(), pc: os.hostname(), addresses: ownAddresses() }); }

  /** First contact: which host key answers there? Nothing is trusted or saved yet. @returns {{hostKey, fingerprint}|{error}} */
  async look(target) {
    await this.publicKey();
    this.writeConfig(this.list());
    const id = 'pc-look';
    fs.rmSync(this.file('known_look'), { force: true });
    fs.writeFileSync(this.file('config_look'), `${this.entry({ ...target, id }, 'known_look')}\n  StrictHostKeyChecking accept-new\n  PreferredAuthentications none\n  HostKeyAlgorithms ssh-ed25519\n  AddressFamily inet\n  ConnectTimeout 8\n  BatchMode yes\n`);
    const said = await this.run('ssh.exe', ['-F', this.file('config_look'), id, 'exit']);
    let hostKey = '';
    try { hostKey = fs.readFileSync(this.file('known_look'), 'utf8').split(/\r?\n/)[0].split(' ').slice(1, 3).join(' '); } catch { /* it never got that far */ }
    for (const f of ['known_look', 'config_look']) fs.rmSync(this.file(f), { force: true });
    return HOST_KEY.test(hostKey) ? { hostKey, fingerprint: fingerprint(hostKey) } : { error: whyNot(said.err, target).text };
  }

  /** The user compared the fingerprint: keep the computer, if the key gets in. */
  async add(target, hostKey) {
    if (!valid(target) || !HOST_KEY.test(hostKey)) return { ok: false, text: 'That is not a computer this can connect to.' };
    const others = this.list().filter((c) => !(c.host === target.host && c.port === target.port && c.user === target.user));
    let name = target.name;
    for (let n = 2; others.some((c) => c.name.toLowerCase() === name.toLowerCase()); n += 1) name = `${target.name.slice(0, 34)} ${n}`;
    const c = { id: `pc-${crypto.randomBytes(4).toString('hex')}`, name, user: target.user, host: target.host, port: target.port, hostKey };
    const before = this.list();
    this.save([...others, c]);
    const res = await this.test(c);
    if (!res.ok) { this.save(before); return { ok: false, text: `Not added. ${res.text}` }; }
    return { ok: true, computer: c, text: `${c.name} is added, and the connection works.` };
  }

  remove(id) {
    const gone = this.list().find((c) => c.id === id);
    if (gone) this.save(this.list().filter((c) => c.id !== id));
    return gone;
  }

  async test(c) {
    const said = await this.run('ssh.exe', ['-F', this.file('config'), c.id, 'echo spotlight-ok'], { env: this.env(), timeout: 25000 });
    if (said.code === 0 && said.out.includes('spotlight-ok')) return { ok: true, text: `The connection to ${c.name} works.` };
    return { ok: false, ...whyNot(said.err, c) };
  }

  /** The same as typing "ssh name" in a window: the user's own settings and keys. It stays open when ssh ends with an error. */
  async server(s) {
    const script = "Start-Process -FilePath $env:ComSpec -ArgumentList ('/d /c title ' + $env:SPOT_TO + ' & ' + $env:SPOT_EXE + ' ' + $env:SPOT_TO + ' || pause')";
    const ok = await startWindow(script, { ...process.env, SPOT_EXE: path.join(TOOLS, 'ssh.exe'), SPOT_TO: s.name });
    return ok ? { ok, text: `A window to ${s.name} is open. If it asks for something, answer there.` } : { ok, text: 'The window could not be opened.' };
  }

  /** A window of its own with a session on that computer. */
  async terminal(c) {
    const res = await this.test(c);
    if (!res.ok) return res;
    const script = "Start-Process -FilePath $env:SPOT_EXE -ArgumentList ('-t -F \"' + $env:SPOT_CONFIG + '\" ' + $env:SPOT_TO)";
    const ok = await startWindow(script, { ...this.env(), SPOT_EXE: path.join(TOOLS, 'ssh.exe'), SPOT_CONFIG: this.file('config'), SPOT_TO: c.id });
    return ok ? { ok, text: `A window to ${c.name} is open. Type exit in it to leave.` } : { ok, text: 'The window could not be opened.' };
  }

  /** Pass a port of that computer through the connection. @returns {{ok: true, port, stop} | {ok: false, text}} */
  async tunnel(c, to = 3389) {
    const port = await new Promise((resolve, reject) => { const s = net.createServer(); s.on('error', reject); s.listen(0, '127.0.0.1', () => { const { port: p } = s.address(); s.close(() => resolve(p)); }); });
    const p = spawn(path.join(TOOLS, 'ssh.exe'), ['-F', this.file('config'), '-N', '-o', 'ExitOnForwardFailure=yes', '-L', `127.0.0.1:${port}:127.0.0.1:${to}`, c.id], { windowsHide: true, env: this.env(), stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    let gone = false;
    p.stderr.on('data', (d) => { err = (err + d).slice(-2000); });
    p.on('error', (e) => { err += e.message; gone = true; });
    p.on('close', () => { gone = true; this.tunnels.delete(p); });
    this.tunnels.add(p);
    const stop = () => { this.tunnels.delete(p); p.kill(); };
    const until = Date.now() + 15000;
    while (!gone && Date.now() < until) {
      const state = await knock(port);
      if (state === 'open') return { ok: true, port, stop };
      if (state === 'shut') { stop(); return { ok: false, text: `The connection to ${c.name} works, but Remote Desktop is off there. Turn it on in its Settings > System > Remote Desktop (Windows Pro only). It needs no opening in the firewall for this.` }; }
      await new Promise((r) => setTimeout(r, 250));
    }
    stop();
    return { ok: false, ...whyNot(err || 'timed out', c) };
  }

  /** Remote Desktop through the connection; it ends when the Remote Desktop window closes. */
  async desktop(c) {
    const t = await this.tunnel(c);
    if (!t.ok) return t;
    const win = spawn(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'mstsc.exe'), [`/v:127.0.0.1:${t.port}`], { stdio: 'ignore' });
    win.on('error', t.stop);
    win.on('close', t.stop);
    return { ok: true, text: `Remote Desktop to ${c.name} is opening, through the encrypted connection. Windows may say it does not know 127.0.0.1: that is this end of the connection, and you checked the computer itself when you added it.` };
  }

  stopAll() { for (const p of this.tunnels) p.kill(); this.tunnels.clear(); }
}

function startWindow(script, env) {
  return new Promise((resolve) => {
    const ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, stdio: 'ignore', env });
    ps.on('error', () => resolve(false));
    ps.on('close', (code) => resolve(code === 0));
  });
}

/** Is something behind the local end? ssh accepts first and hangs up when the port on the other side is shut. */
function knock(port) {
  return new Promise((resolve) => {
    const s = net.connect(port, '127.0.0.1');
    let connected = false;
    const done = (state) => { clearTimeout(timer); s.destroy(); resolve(state); };
    let timer = setTimeout(() => done('none'), 1500);
    s.on('connect', () => { connected = true; clearTimeout(timer); timer = setTimeout(() => done('open'), 2500); }); // a closed port comes back sooner than this
    s.on('close', () => done(connected ? 'shut' : 'none'));
    s.on('error', () => done(connected ? 'shut' : 'none'));
  });
}

module.exports = { Remote, parseTarget, valid, fingerprint, ownAddresses, setupFile, readServers, planServer, findBlock, whyNot, knock, SETUP };
