'use strict';
/*
 * The changes the app can make after a security check (/fixes and the security_fix tool). A short fixed list: the model
 * and the page only name one of the changes the last check offered; the command behind it is written here.
 *
 * - Each change is shown first. What needs administrator rights goes through Windows' own prompt, one command at a time;
 *   the app itself never gets those rights.
 * - Windows is asked afterwards whether the change is really there. Only that counts, not what the command said.
 * - Each change has its undo, kept in security-fixes.json. What is read from that file is checked like anything else.
 */
const { spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');

const list = (v) => (v === undefined || v === null ? [] : [].concat(v));
// Inside single quotes PowerShell acts on nothing but the quote itself, of which it knows several. A double quote would
// end the command line, and the rest are wildcards for some commands: a name with one of those gets no fix.
const safe = (s, max = 260) => typeof s === 'string' && s.length > 0 && s.length <= max && !/[\u0000-\u001f\u007f\u2018-\u201f\u2028\u2029"*?[\]]/.test(s);
const q = (s) => `'${s.replace(/'/g, "''")}'`;

const TS = 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Terminal Server';
const RULES = 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\SharedAccess\\Parameters\\FirewallPolicy\\FirewallRules';
const SERVICES = { WinRM: 'Windows remote management (WinRM)', RemoteRegistry: 'Remote Registry', sshd: 'the SSH server', TlntSvr: 'the Telnet server' };
const PROFILES = { Domain: 1, Private: 2, Public: 4 };

const registry = (key, name, value) => ({
  set: (v) => `Set-ItemProperty -LiteralPath ${q(key)} -Name ${name} -Value ${v}`,
  is: `(Get-ItemProperty -LiteralPath ${q(key)}).${name} -eq ${value}`,
});
const ruleName = (f) => `SpotlightAI-${crypto.createHash('sha256').update(f.path.toLowerCase()).digest('hex').slice(0, 16)}`;
const approvedKey = (f) => `${f.hive}:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\${f.where}`;
const startupBytes = (f, first) => `if (-not (Test-Path -LiteralPath ${q(approvedKey(f))})) { New-Item -Path ${q(approvedKey(f))} -Force | Out-Null }; New-ItemProperty -LiteralPath ${q(approvedKey(f))} -Name ${q(f.value)} -PropertyType Binary -Value ([byte[]](${first},0,0,0,0,0,0,0,0,0,0,0)) -Force | Out-Null`;

/**
 * Per kind: ok(fix) says whether its parts are what they should be; title; detail, what exactly changes; note, what
 * stops working; run and back, the commands; done, a question to Windows that is true once the change is there.
 */
const KINDS = {
  block: {
    ok: (f) => safe(f.name, 80) && safe(f.path) && /^[a-z]:\\.+\.[a-z0-9]{1,5}$/i.test(f.path),
    id: (f) => `block:${f.name}`,
    title: (f) => `Block ${f.name} from the network`,
    detail: (f) => `Adds a rule to Windows Firewall that refuses every connection coming in to ${f.path}`,
    note: () => 'Other devices can no longer reach it (streaming, remote play, sharing, a VPN). Connections it makes itself still work. An update that moves the program to another folder leaves the rule behind.',
    run: (f) => `New-NetFirewallRule -Name ${q(ruleName(f))} -DisplayName ${q(`Spotlight AI: ${f.name} blocked`)} -Direction Inbound -Action Block -Profile Any -Program ${q(f.path)} -ErrorAction Stop | Out-Null`,
    back: (f) => `Remove-NetFirewallRule -Name ${q(ruleName(f))} -ErrorAction Stop`,
    done: (f) => `[string](Get-Item -LiteralPath ${q(RULES)}).GetValue(${q(ruleName(f))}) -match 'Action=Block.*Active=TRUE'`,
  },
  firewall: {
    ok: (f) => list(f.profiles).length > 0 && list(f.profiles).every((p) => Object.hasOwn(PROFILES, p)),
    id: () => 'firewall-on',
    title: (f) => `Turn Windows Firewall on for ${list(f.profiles).join(', ').toLowerCase()} networks`,
    detail: () => 'Connections from outside are refused unless a rule allows them',
    note: () => 'A program that other devices reach without a rule of its own stops being reachable.',
    run: (f) => `Set-NetFirewallProfile -Name ${list(f.profiles).join(',')} -Enabled True -ErrorAction Stop`,
    back: (f) => `Set-NetFirewallProfile -Name ${list(f.profiles).join(',')} -Enabled False -ErrorAction Stop`,
    done: (f) => `$p = New-Object -ComObject HNetCfg.FwPolicy2; ${list(f.profiles).map((p) => `$p.FirewallEnabled(${PROFILES[p]})`).join(' -and ')}`,
  },
  'remote-desktop': {
    ok: () => true,
    id: () => 'remote-desktop-off',
    title: () => 'Turn Remote Desktop off',
    detail: () => 'Sets "Deny connections" for Remote Desktop, the same switch as in Settings > System > Remote Desktop',
    note: () => (/^rdp/i.test(process.env.SESSIONNAME || '') ? 'YOU ARE CONNECTED THROUGH REMOTE DESKTOP RIGHT NOW: you would not get back in this way.' : 'You can no longer sign in to this PC from another one.'),
    run: () => registry(TS, 'fDenyTSConnections', 1).set(1),
    back: () => registry(TS, 'fDenyTSConnections', 1).set(0),
    done: () => registry(TS, 'fDenyTSConnections', 1).is,
  },
  'remote-desktop-password': {
    ok: () => true,
    id: () => 'remote-desktop-password-first',
    title: () => 'Make Remote Desktop ask for the password first',
    detail: () => 'Requires Network Level Authentication: the password is checked before the sign-in screen is shown',
    note: () => 'Very old Remote Desktop programs can no longer connect.',
    run: () => registry(`${TS}\\WinStations\\RDP-Tcp`, 'UserAuthentication', 1).set(1),
    back: () => registry(`${TS}\\WinStations\\RDP-Tcp`, 'UserAuthentication', 1).set(0),
    done: () => registry(`${TS}\\WinStations\\RDP-Tcp`, 'UserAuthentication', 1).is,
  },
  service: {
    ok: (f) => Object.hasOwn(SERVICES, f.service) && ['Automatic', 'Manual'].includes(f.start),
    id: (f) => `service-off:${f.service}`,
    title: (f) => `Stop ${SERVICES[f.service]}`,
    detail: (f) => `Stops the service ${f.service} and sets it to Disabled (now: ${f.start})`,
    note: () => 'Whatever manages this PC from another one this way stops working.',
    run: (f) => `Stop-Service -Name ${f.service} -Force; Set-Service -Name ${f.service} -StartupType Disabled`,
    back: (f) => `Set-Service -Name ${f.service} -StartupType ${f.start}; Start-Service -Name ${f.service}`,
    done: (f) => `$s = Get-Service -Name ${f.service}; $s.Status -eq 'Stopped' -and $s.StartType -eq 'Disabled'`,
  },
  guest: {
    ok: () => true,
    id: () => 'guest-off',
    title: () => 'Turn the Guest account off',
    detail: () => 'Disables the built-in Guest account; nothing is deleted',
    note: () => 'Shared folders opened as a guest can no longer be reached.',
    run: () => "Get-LocalUser | Where-Object { $_.SID.Value -match '-501$' } | Disable-LocalUser",
    back: () => "Get-LocalUser | Where-Object { $_.SID.Value -match '-501$' } | Enable-LocalUser",
    done: () => "-not (Get-LocalUser | Where-Object { $_.SID.Value -match '-501$' }).Enabled",
  },
  startup: {
    ok: (f) => safe(f.name, 80) && safe(f.value) && ['HKCU', 'HKLM'].includes(f.hive) && ['Run', 'Run32', 'StartupFolder'].includes(f.where),
    id: (f) => `startup-off:${f.name}`,
    title: (f) => `Stop ${f.name} from starting by itself`,
    detail: (f) => `Switches the entry "${f.value}" off, the same as Disable in Task Manager > Startup apps. The program stays installed`,
    note: () => 'You can still start it yourself.',
    plain: (f) => f.hive === 'HKCU', // the user's own settings need no administrator
    run: (f) => startupBytes(f, 3),
    back: (f) => startupBytes(f, 2),
    done: (f) => `$i = Get-Item -LiteralPath ${q(approvedKey(f))} -ErrorAction SilentlyContinue; $b = $null; if ($i) { $b = $i.GetValue(${q(f.value)}) }; [bool]($b -and ($b[0] -band 1))`,
  },
  task: {
    ok: (f) => safe(f.name, 80) && safe(f.task) && safe(f.folder) && /^\\(.*\\)?$/.test(f.folder) && !/^\\microsoft\\/i.test(f.folder),
    id: (f) => `startup-off:${f.name}`,
    title: (f) => `Stop ${f.name} from starting by itself`,
    detail: (f) => `Disables the scheduled task ${f.folder}${f.task}. Nothing is deleted`,
    note: () => 'You can still start the program yourself. If the task did something else as well, such as updates, that stops too.',
    run: (f) => `Disable-ScheduledTask -TaskPath ${q(f.folder)} -TaskName ${q(f.task)} -ErrorAction Stop | Out-Null`,
    back: (f) => `Enable-ScheduledTask -TaskPath ${q(f.folder)} -TaskName ${q(f.task)} -ErrorAction Stop | Out-Null`,
    done: (f) => `(Get-ScheduledTask -TaskPath ${q(f.folder)} -TaskName ${q(f.task)}).State -eq 'Disabled'`,
  },
};

const valid = (f) => !!f && typeof f === 'object' && Object.hasOwn(KINDS, f.kind) && !!KINDS[f.kind].ok(f);

/** A change in words and commands, or null when its parts are not what they should be. */
function plan(fix, undo = false) {
  if (!valid(fix)) return null;
  const k = KINDS[fix.kind];
  return {
    fix, undo, id: k.id(fix), elevate: !(k.plain && k.plain(fix)),
    title: undo ? `Undo: ${k.title(fix)}` : k.title(fix),
    detail: undo ? 'Puts this back as it was before' : k.detail(fix),
    note: undo ? 'The weak spot is open again afterwards.' : k.note(fix),
    command: undo ? k.back(fix) : k.run(fix),
    done: k.done(fix),
  };
}

/** The changes offered by a check, each once, under names that stay apart. @returns {{id: string, plan: object}[]} */
function offered(result, applied = []) {
  const seen = new Set(applied.map((a) => JSON.stringify(a.fix)));
  const ids = new Set();
  const out = [];
  for (const fix of list(result && result.findings).flatMap((f) => list(f.fixes))) {
    const p = plan(fix);
    const key = JSON.stringify(fix);
    if (!p || seen.has(key)) continue;
    seen.add(key);
    for (let n = 2; ids.has(p.id.toLowerCase()); n += 1) p.id = `${KINDS[fix.kind].id(fix)} (${n})`;
    ids.add(p.id.toLowerCase());
    out.push({ id: p.id, plan: p });
  }
  return out;
}

// ------------------------------------------------------------------ carrying out

const LAUNCH = `$ErrorActionPreference = 'Stop'
$how = @{ FilePath = "$env:SystemRoot\\System32\\WindowsPowerShell\\v1.0\\powershell.exe"; WindowStyle = 'Hidden'; Wait = $true; PassThru = $true
  ArgumentList = '-NoProfile -NonInteractive -WindowStyle Hidden -Command "' + $env:SPOT_FIX + '"' }
if ($env:SPOT_ELEVATE -eq '1') { $how.Verb = 'RunAs' }
try { 'exit ' + (Start-Process @how).ExitCode } catch { 'refused' }`;

// What differs goes in the environment: letters such as č do not survive standard input
const ASK = "$ErrorActionPreference = 'Stop'; try { [string][bool](& ([scriptblock]::Create($env:SPOT_ASK))) } catch { 'unknown' }";

function powershell(script, env, timeout) {
  return new Promise((resolve) => {
    const ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '& ([scriptblock]::Create([Console]::In.ReadToEnd()))'], { windowsHide: true, env: { ...process.env, ...env } });
    let out = '';
    const timer = setTimeout(() => ps.kill(), timeout);
    ps.stdout.setEncoding('utf8');
    ps.stdout.on('data', (d) => { out += d; });
    ps.stderr.resume();
    ps.stdin.on('error', () => {});
    ps.on('error', () => { clearTimeout(timer); resolve(''); });
    ps.on('close', () => { clearTimeout(timer); resolve(out.trim()); });
    ps.stdin.end(script);
  });
}

const real = {
  /** Run one command, through the administrator prompt when it needs it. 'refused' when Windows or the user said no. */
  run: (p) => powershell(LAUNCH, { SPOT_FIX: `$ErrorActionPreference = 'Stop'; try { ${p.command}; exit 0 } catch { exit 1 }`, SPOT_ELEVATE: p.elevate ? '1' : '0' }, 180000), // the prompt itself gives up after two minutes
  /** Is the change there? true, false, or null when Windows did not say. */
  look: async (p) => { const said = (await powershell(ASK, { SPOT_ASK: p.done }, 30000)).split(/\r?\n/).pop(); return said === 'True' ? true : said === 'False' ? false : null; },
};

class Fixes {
  /** @param {string} file where the changes made are kept @param {{run, look}} [windows] a stand-in for tests */
  constructor(file, windows = real) {
    this.file = file;
    this.windows = windows;
    this.busy = false;
  }

  /** The changes made and not undone, newest first: { fix, at }. */
  applied() {
    try { return list(JSON.parse(fs.readFileSync(this.file, 'utf8'))).filter((a) => a && valid(a.fix)); } catch { return []; }
  }

  save(items) {
    fs.writeFileSync(`${this.file}.part`, JSON.stringify(items, null, 2));
    fs.renameSync(`${this.file}.part`, this.file);
  }

  forget(fix) { this.save(this.applied().filter((a) => JSON.stringify(a.fix) !== JSON.stringify(fix))); }

  /** Carry out a plan that was shown to the user. @returns {Promise<{ok: boolean, text: string}>} */
  async carryOut(p) {
    if (this.busy) return { ok: false, text: 'Another change is still waiting for an answer in Windows.' };
    this.busy = true;
    try {
      const wanted = !p.undo;
      if ((await this.windows.look(p)) === wanted) {
        if (p.undo) this.forget(p.fix);
        return { ok: true, text: `Nothing to do: ${p.undo ? 'it was already put back' : 'this is already so'}.` };
      }
      // Written down before the change is made: if the app stops in between, the undo is still there
      if (!p.undo) this.save([{ fix: p.fix, at: new Date().toISOString() }, ...this.applied().filter((a) => JSON.stringify(a.fix) !== JSON.stringify(p.fix))]);
      const said = await this.windows.run(p);
      const now = await this.windows.look(p);
      if (now === wanted) {
        if (p.undo) this.forget(p.fix);
        return { ok: true, text: `Done and checked: ${p.title}.${p.undo ? '' : ' /fixes can undo it.'}` };
      }
      if (now === null) return { ok: false, text: `Windows did not say whether this worked: ${p.title}. ${p.undo ? 'It stays in /fixes.' : 'Run /security to see; /fixes has the undo.'}` };
      // The command says it worked and Windows says it is not there: one of them is wrong, so the undo is kept
      if (said === 'exit 0') return { ok: false, text: `Windows took the command, but the change does not show: ${p.title}. Another security program may be in charge of this setting. ${p.undo ? 'It stays in /fixes.' : '/fixes has the undo.'}` };
      if (!p.undo) this.forget(p.fix);
      return { ok: false, text: said === 'refused' ? 'Nothing was changed: Windows did not get your permission.' : 'Nothing was changed: Windows did not accept it. A rule of your organization or another security program may be in charge of this setting.' };
    } finally { this.busy = false; }
  }
}

module.exports = { Fixes, plan, offered, valid, KINDS, SERVICES };
