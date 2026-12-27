'use strict';
/**
 * Safety layer. Every tool call the model makes is classified here BEFORE it
 * reaches Desktop Commander:
 *
 *   allow   - provably read-only, or a plain app/URL/folder launch. Runs at once.
 *   confirm - anything that can change the PC. The user must approve it.
 *   block   - never runs, even if the user would approve: Windows system
 *             folders, boot/disk tools, system registry, elevation, obfuscation.
 *
 * The default is "confirm". Only an allowlist of read-only commands runs
 * without asking, so an unknown command can never slip through silently.
 */
const path = require('path').win32;
const fs = require('fs');
const os = require('os');

const lc = (s) => String(s == null ? '' : s).toLowerCase();
const stripSlash = (p) => lc(p).replace(/[\\/]+$/, '');

function envLookup(name) {
  const key = Object.keys(process.env).find((k) => k.toLowerCase() === name.toLowerCase());
  return key ? process.env[key] : undefined;
}

/** Build the set of protected locations for this machine. */
function buildContext(opts = {}) {
  const drive = stripSlash(process.env.SystemDrive || 'C:');
  const windir = stripSlash(process.env.SystemRoot || drive + '\\Windows');
  const home = stripSlash(opts.home || os.homedir());

  // Nothing inside these trees may be written, moved or deleted.
  const trees = new Set(
    [
      windir,
      envLookup('ProgramFiles'),
      envLookup('ProgramFiles(x86)'),
      envLookup('ProgramW6432'),
      envLookup('ProgramData'),
      drive + '\\program files',
      drive + '\\program files (x86)',
      drive + '\\programdata',
      drive + '\\$recycle.bin',
      drive + '\\system volume information',
      drive + '\\recovery',
      drive + '\\boot',
      drive + '\\efi',
      drive + '\\bootmgr',
      drive + '\\pagefile.sys',
      drive + '\\hiberfil.sys',
      drive + '\\swapfile.sys',
      drive + '\\documents and settings',
      home + '\\.claude-server-commander', // Desktop Commander's own config
      ...(opts.extraProtected || []), // this app's code + settings
    ]
      .filter(Boolean)
      .map(stripSlash)
  );

  // These folders themselves may not be deleted/moved/emptied (their contents may, with confirmation).
  const exact = new Set(
    [
      drive + '\\users',
      home,
      ...['desktop', 'documents', 'downloads', 'pictures', 'music', 'videos', 'appdata',
        'appdata\\local', 'appdata\\roaming', 'appdata\\locallow', 'onedrive'].map((d) => home + '\\' + d),
    ].map(stripSlash)
  );

  // Folders whose .exe files may be launched without asking.
  const launchRoots = [
    envLookup('ProgramFiles'),
    envLookup('ProgramFiles(x86)'),
    envLookup('ProgramW6432'),
    home + '\\appdata\\local\\programs',
    home + '\\appdata\\local\\microsoft\\windowsapps',
  ].filter(Boolean).map(stripSlash);

  return { drive, windir, home, trees, exact, launchRoots, elevated: !!opts.elevated };
}

function expandEnv(s, ctx) {
  return lc(s)
    .replace(/%([a-z0-9_()]+)%/g, (m, n) => lc(envLookup(n) ?? m))
    .replace(/\$\{env:([a-z0-9_()]+)\}/g, (m, n) => lc(envLookup(n) ?? m))
    .replace(/\$env:([a-z0-9_]+)/g, (m, n) => lc(envLookup(n) ?? m))
    .replace(/\$home\b/g, ctx.home)
    .replace(/\$pshome\b/g, ctx.windir + '\\system32\\windowspowershell\\v1.0');
}

/**
 * Normalise a path for comparison. Returns null for relative paths and
 * { unc: true } for network paths. Drive roots come back as "c:".
 */
function normPath(p, ctx) {
  let s = expandEnv(String(p == null ? '' : p).trim(), ctx).replace(/\//g, '\\');
  if (!s) return null;
  if (s === '~' || s.startsWith('~\\')) s = ctx.home + s.slice(1);
  s = s.replace(/^\\\\[?.]\\unc\\/, '\\\\').replace(/^\\\\[?.]\\/, '');
  const host = lc(os.hostname());
  const share = s.match(/^\\\\([^\\]+)\\([a-z])\$(\\.*)?$/);
  if (share && ['localhost', '127.0.0.1', '.', '::1', host].includes(share[1])) {
    s = share[2] + ':' + (share[3] || '\\');
  }
  if (s.startsWith('\\\\')) return { unc: true, path: s };
  if (/^[a-z]:$/.test(s)) s += '\\';
  if (!/^[a-z]:\\/.test(s)) {
    if (s.startsWith('\\')) s = ctx.drive + s; // rooted on "current" drive: assume the system drive
    else return null;
  }
  s = path.resolve(s);
  const parts = s.split('\\').map((c, i) => {
    if (i === 0) return c;
    c = c.split(':')[0].replace(/[. ]+$/, ''); // alternate data streams, trailing dots/spaces
    if (c === 'progra~1') return 'program files';
    if (c === 'progra~2') return 'program files (x86)';
    if (c === 'progra~3') return 'programdata';
    return c;
  });
  return { path: parts.filter((c, i) => i === 0 || c).join('\\') };
}

/** Like normPath, but also follows junctions/symlinks of the nearest existing ancestor. */
function realNorm(p, ctx) {
  const n = normPath(p, ctx);
  if (!n || n.unc) return n;
  let cur = n.path.length === 2 ? n.path + '\\' : n.path;
  const tail = [];
  for (let i = 0; i < 64; i++) {
    try {
      const real = fs.realpathSync.native(cur);
      const joined = tail.length ? path.join(real, ...tail.reverse()) : real;
      return normPath(joined, ctx) || n;
    } catch {
      const parent = path.dirname(cur);
      if (parent === cur) break;
      tail.push(path.basename(cur));
      cur = parent;
    }
  }
  return n;
}

const inside = (p, root) => p === root || p.startsWith(root + '\\');
function treeOf(p, ctx) {
  for (const root of ctx.trees) if (inside(p, root)) return root;
  return null;
}

// ---------------------------------------------------------------- command lexer

const HARD_SEPS = ';|&\n\r';
const SOFT_SEPS = '(){}';

/** Split a command line into segments (one per command) with quote-aware tokens. */
function lex(cmd) {
  const segs = [];
  let hard = true;
  let seg = { exec: true, tokens: [] };
  let tok = null;
  let quote = null;
  const endTok = () => { if (tok) { seg.tokens.push(tok); tok = null; } };
  const endSeg = (ch) => {
    endTok();
    const isHard = HARD_SEPS.includes(ch);
    if (seg.tokens.length) { segs.push(seg); hard = isHard; } else { hard = hard || isHard; }
    seg = { exec: hard, tokens: [] };
  };
  for (const ch of cmd) {
    if (quote) {
      if (ch === quote) quote = null; else tok.text += ch;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      if (!tok) tok = { text: '', quoted: true }; else tok.quoted = true;
    } else if (HARD_SEPS.includes(ch) || SOFT_SEPS.includes(ch)) {
      endSeg(ch);
    } else if (/\s/.test(ch)) {
      endTok();
    } else {
      if (!tok) tok = { text: '', quoted: false };
      tok.text += ch;
    }
  }
  endTok();
  if (seg.tokens.length) segs.push(seg);
  return segs;
}

// ---------------------------------------------------------------- rule tables

/** Never allowed, with or without confirmation. Tested against the flattened command. */
const HARD_BLOCK = [
  [/\bformat(\.com)?\s+[a-z]:/, 'it formats a drive'],
  [/\b(format-volume|clear-disk|initialize-disk|remove-partition|set-partition|resize-partition|new-partition|set-disk)\b/, 'it repartitions or wipes a disk'],
  [/\bdiskpart\b/, 'it opens the disk partitioning tool'],
  [/\b(bcdedit|bcdboot|bootrec|bootsect|reagentc)\b/, 'it changes how Windows boots'],
  [/\b(vssadmin|wbadmin)\b.*\bdelete\b|\bshadowcopy\b.*\bdelete\b/, 'it deletes backups or restore points'],
  [/\bcipher(\.exe)?\s.*\/w/, 'it wipes free disk space'],
  [/\bsdelete(64)?\b/, 'it securely erases data'],
  [/\b(takeown|systemreset|sysprep)\b/, 'it takes over or resets system files'],
  [/\b(dism|manage-bde|disable-bitlocker|fsutil)\b/, 'it changes low-level system or disk settings'],
  [/\s-e(nc|ncodedcommand|c)?\s+[a-z0-9+/=]{20,}/, 'it runs an encoded (hidden) command'],
  [/frombase64string|\[char\]|\[convert\]/, 'it hides what it does (obfuscation)'],
  [/\b(runas|gsudo|sudo)\b|-verb\s+runas/, 'it asks for administrator rights'],
  [/\breg(\.exe)?\s+(add|delete|import|load|unload|restore|copy)\b.*\b(hklm|hkey_local_machine|hkcr|hkey_classes_root|hku|hkey_users)\b/, 'it changes the system registry'],
  [/\breg(\.exe)?\s+(import|load|restore)\b|\b(regedit|regini)\b/, 'it imports registry data'],
  [/\b(set|add|remove)-mppreference\b|\bdisable-windowsoptionalfeature\b/, 'it changes Windows security features'],
  [/\bnetsh\b.*firewall|\b(set|new|remove|disable)-netfirewall\w*/, 'it changes the firewall'],
  [/\bset-executionpolicy\b/, 'it changes the PowerShell execution policy'],
  [/\bnet1?(\.exe)?\s+(user|localgroup|accounts)\b.*\/(add|delete|del|active)|\b(new|remove|set|disable|enable)-localuser\b|\b(add|remove)-localgroupmember\b/, 'it changes Windows user accounts'],
  [/\bcertutil\b.*urlcache|\bbitsadmin\b/, 'it downloads files through a system tool'],
  [/\b(irm|iwr|invoke-webrequest|invoke-restmethod|curl|wget)\b[^|]*\|\s*(iex|invoke-expression|sh|bash|cmd|powershell|pwsh)\b/, 'it downloads and runs code in one step'],
  [/\b(iex|invoke-expression)\b.*\b(downloadstring|downloadfile|irm|iwr|invoke-webrequest|invoke-restmethod)\b/, 'it downloads and runs code in one step'],
  [/\bsc(\.exe)?\s+(delete|config|create)\b|\b(remove|new)-service\b/, 'it changes Windows services'],
  [/\bwevtutil\b\s+(cl|clear-log)\b|\bclear-eventlog\b/, 'it clears Windows event logs'],
  [/\brm\b\s+(-\w+\s+)*(\/|~|\\|[a-z]:\\?)(\s|$)/, 'it deletes a whole drive or home folder'],
];

const SYSTEM_REG = /\b(hklm|hkcr|hku):|registry::(hkey_local_machine|hkey_classes_root|hkey_users|hklm|hkcr|hku)\b/;

/** Anything that writes, deletes or changes state. */
const MUTATING = /(^|[\s;|&({])(del|erase|rd|rmdir|rm|ri|remove-item|move|mv|mi|move-item|ren|rename|rni|rename-item|copy|cp|cpi|copy-item|xcopy|robocopy|set-content|sc|add-content|ac|out-file|clear-content|clc|new-item|ni|mkdir|md|set-itemproperty|sp|new-itemproperty|remove-itemproperty|rp|clear-item|cli|attrib|icacls|cacls|set-acl|compact|tee|tee-object|expand-archive|compress-archive|tar|mklink|export-\w+|start-bitstransfer)(\.exe)?(?=[\s;|&)}]|$)|>/;

/** Deletes, moves or takes over what it points at. */
const DESTRUCTIVE = /(^|[\s;|&({])(del|erase|rd|rmdir|rm|ri|remove-item|move|mv|mi|move-item|ren|rename|rni|rename-item|clear-content|clc|clear-item|cli|icacls|cacls|set-acl|attrib|robocopy|compact|cipher)(\.exe)?(?=[\s;|&)}]|$)/;

const BARE_SYSTEM_NAME = /(^|[\s\\])(windows|system32|syswow64|winsxs|program files( \(x86\))?|programdata)([\s\\]|$)/;

const READONLY = new Set([
  // PowerShell
  'ls', 'gci', 'dir', 'cat', 'gc', 'type', 'gi', 'gp', 'gps', 'ps', 'gsv', 'gcm', 'gm', 'help', 'man', 'pwd', 'gl',
  'cd', 'chdir', 'sl', 'set-location', 'push-location', 'pop-location', 'pushd', 'popd',
  'echo', 'write-output', 'write-host', 'select', 'where', 'sort', 'measure', 'group', 'ft', 'fl', 'fw', 'sls',
  '?', '%', 'where-object', 'foreach-object', 'sort-object', 'group-object', 'compare-object', 'out-string',
  'out-host', 'out-null', 'split-path', 'join-path', 'resolve-path', 'test-path', 'test-connection',
  'test-netconnection', 'resolve-dnsname', 'tee-nothing', 'findstr', 'more', 'tree', 'hostname', 'whoami',
  // classic tools
  'ver', 'vol', 'systeminfo', 'tasklist', 'ipconfig', 'ping', 'tracert', 'pathping', 'nslookup', 'netstat',
  'arp', 'getmac', 'driverquery', 'nvidia-smi', 'cls', 'clear', 'clear-host',
]);
const READONLY_PREFIX = /^(get|select|measure|format|convertto|convertfrom)-[a-z]+$/;
const READONLY_SUBCOMMANDS = {
  git: ['status', 'log', 'diff', 'show', 'ls-files', 'rev-parse', 'blame', 'describe', 'shortlog'],
  winget: ['list', 'search', 'show', '--version', '--info'],
  npm: ['ls', 'list', 'view', 'outdated', '--version', '-v'],
  pip: ['list', 'show', 'freeze', '--version'],
  docker: ['ps', 'images', 'version', 'info'],
  date: ['/t'],
  time: ['/t'],
};
/** Things that defeat static analysis: treated as "not provably read-only". */
const OPAQUE = /`|\^|\$\(|@\(|\b(iex|invoke-expression|invoke-command|icm|new-object|add-type|start-job)\b|::|\.\w+\(|-join\b|-replace\b|-f\s/;

/** Programs that must never be auto-launched (shells, interpreters, system tools). */
const DENY_LAUNCH = new Set([
  'cmd', 'powershell', 'pwsh', 'powershell_ise', 'conhost', 'wt', 'wscript', 'cscript', 'mshta', 'rundll32',
  'regsvr32', 'reg', 'regedit', 'msiexec', 'python', 'python3', 'pythonw', 'py', 'node', 'deno', 'bun', 'bash',
  'sh', 'wsl', 'ssh', 'format', 'diskpart', 'shutdown', 'logoff', 'cleanmgr', 'sysprep', 'mrt', 'sdclt',
  'systemreset', 'rstrui', 'bcdedit', 'wusa', 'dism', 'sfc', 'chkdsk', 'defrag', 'cipher', 'taskkill', 'tskill',
  'netsh', 'sc', 'net', 'net1', 'at', 'schtasks', 'bitsadmin', 'certutil', 'mmc', 'msconfig', 'wmic', 'forfiles',
  'installutil', 'msbuild', 'java', 'javaw', 'perl', 'ruby', 'php', 'curl', 'wget', 'ftp', 'telnet', 'diskmgmt',
  'compmgmt', 'gpedit', 'secpol', 'recdisc', 'label', 'convert', 'subst', 'mountvol', 'takeown', 'icacls',
]);
/** Apps that may be started by bare name, e.g. `notepad`. */
const KNOWN_APPS = new Set([
  'notepad', 'calc', 'mspaint', 'explorer', 'code', 'cursor', 'chrome', 'msedge', 'firefox', 'brave', 'spotify',
  'discord', 'steam', 'taskmgr', 'snippingtool', 'winword', 'excel', 'powerpnt', 'outlook', 'onenote', 'control',
  'write', 'wordpad', 'charmap', 'magnify', 'osk', 'vlc', 'slack', 'teams', 'ms-teams', 'obs64', 'notepad++',
  'devenv', 'telegram', 'whatsapp', 'zoom',
]);
const DOC_EXT = new Set([
  '.txt', '.md', '.log', '.csv', '.json', '.xml', '.yaml', '.yml', '.ini', '.pdf', '.doc', '.docx', '.xls',
  '.xlsx', '.ppt', '.pptx', '.odt', '.rtf', '.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.svg', '.mp3',
  '.wav', '.flac', '.mp4', '.mkv', '.mov', '.avi', '.webm', '.epub', '.html', '.htm',
]);
/** File types Windows can run by itself: writing one always needs confirmation. */
const AUTORUN_EXT = new Set([
  '.exe', '.com', '.bat', '.cmd', '.ps1', '.psm1', '.vbs', '.vbe', '.js', '.jse', '.wsf', '.wsh', '.hta',
  '.lnk', '.reg', '.scr', '.dll', '.msi', '.msix', '.appx', '.cpl', '.inf', '.url', '.pif', '.jar', '.sys',
]);
const SAFE_URL = /^(https?:\/\/|ms-settings:|mailto:)[^\s"'<>|&;]*$/;

// ---------------------------------------------------------------- command analysis

function isReadOnlySegment(seg) {
  const t = seg.tokens.map((x) => x.text);
  const head = t[0].replace(/\.exe$/, '');
  if (/^\$_[\w.\/*+,-]*$/.test(head)) return !t.join(' ').includes('='); // { $_.Length -gt 1mb }
  if (/^\[math\]::[a-z]+$/.test(head)) return true;
  if (t.length === 1 && /^(n|name|l|label|e|expression)=[\w ]*$/.test(head)) return true; // @{n='SizeMB';e={…}}
  if (head === '@' && t.length === 1) return true;
  if (READONLY.has(head) || READONLY_PREFIX.test(head)) return true;
  if (READONLY_SUBCOMMANDS[head]) return READONLY_SUBCOMMANDS[head].includes(t[1]);
  // `sometool --version`
  if (t.length === 2 && /^[a-z0-9_.+-]+$/.test(head) && ['--version', '--help'].includes(t[1])) return true;
  return false;
}

function isReadOnly(expanded, segs) {
  const noNullRedirect = expanded.replace(/\d?>\s*(\$null|nul|&1)/g, ' ');
  if (noNullRedirect.includes('>') || OPAQUE.test(noNullRedirect.replace(/\[math\]::/g, ' ').replace(/@\{/g, ' {'))) return false;
  return segs.length > 0 && segs.every(isReadOnlySegment);
}

/** If the command just opens one app, file, folder or URL, describe it. */
function launchTarget(segs) {
  if (segs.length !== 1) return null;
  const t = segs[0].tokens.map((x) => x.text);
  const head = t[0].replace(/\.exe$/, '');
  let i = 0;
  if (['start', 'start-process', 'saps'].includes(head)) {
    i = 1;
    if (t[i] === '' && segs[0].tokens[i].quoted) i++; // cmd: start "" target
    if (t[i] === '-filepath') i++;
  } else if (head === 'explorer') {
    if (t.length === 1) return { target: 'explorer', args: [], via: 'direct' };
    i = 1;
  } else if (head === 'invoke-item' || head === 'ii') {
    i = 1;
  }
  if (t[i] == null) return null;
  return { target: t[i], args: t.slice(i + 1), via: i === 0 ? 'direct' : head };
}

function isSafeLaunch(launch, ctx) {
  if (!launch) return false;
  const { target, args, via } = launch;
  if (SAFE_URL.test(target)) return args.length === 0;
  if (!args.every((a) => /^https?:\/\//.test(a) && SAFE_URL.test(a))) return false;
  const bare = /^[a-z0-9_.+-]+$/.test(target) ? target.replace(/\.exe$/, '') : null;
  if (bare && !target.includes('\\')) {
    if (DENY_LAUNCH.has(bare)) return false;
    return via === 'direct' ? KNOWN_APPS.has(bare) : !/\.[a-z0-9]+$/.test(bare);
  }
  const n = realNorm(target, ctx);
  if (!n || n.unc) return false;
  let stat;
  try { stat = fs.statSync(n.path.length === 2 ? n.path + '\\' : n.path); } catch { return false; }
  if (stat.isDirectory()) return via !== 'direct';
  const ext = path.extname(n.path);
  if (DOC_EXT.has(ext)) return via !== 'direct';
  if (ext === '.exe') {
    const name = path.basename(n.path, '.exe');
    return !DENY_LAUNCH.has(name) && ctx.launchRoots.some((r) => inside(n.path, r));
  }
  return false;
}

/** Find protected locations among the command's arguments (not the program being run). */
function findProtected(segs, ctx) {
  const argTexts = [];
  for (const seg of segs) {
    let execIdx = -1;
    if (seg.exec) {
      const head = seg.tokens[0].text.replace(/\.exe$/, '');
      execIdx = ['start', 'start-process', 'saps'].includes(head) ? (seg.tokens[1] && seg.tokens[1].text === '' ? 2 : 1) : 0;
    }
    seg.tokens.forEach((tok, i) => {
      if (i === execIdx && /\.(exe|com)$/.test(tok.text)) {
        const n = normPath(tok.text, ctx);
        if (n && !n.unc && ctx.launchRoots.concat(ctx.windir).some((r) => inside(n.path, r))) return; // running a program is not touching it
      }
      argTexts.push(tok.text);
    });
  }
  const found = { tree: null, exact: null, unc: false };

  // 1. token by token (resolves "..", env vars, short names, wildcards)
  for (const raw of argTexts) {
    let text = raw.replace(/^[a-z-]+::/, ''); // provider prefix e.g. filesystem::
    const eq = text.match(/^[-/][a-z]+[:=](.+)$/); // -Path:c:\x  /d:c:\x
    if (eq) text = eq[1];
    if (!/^([a-z]:|\\|~|\/)/.test(text)) continue;
    const wild = text.search(/[*?[]/);
    if (wild >= 0) {
      const literal = normPath(text.slice(0, wild) + 'x', ctx); // "c:\win*" -> "c:\winx"
      if (literal && !literal.unc) {
        const stem = literal.path.slice(0, -1);
        for (const root of ctx.trees) {
          if (root.startsWith(stem) || inside(stem.replace(/\\$/, ''), root)) found.tree = found.tree || root;
        }
        const parent = stem.replace(/\\$/, '');
        if (/^[a-z]:$/.test(parent) || ctx.exact.has(parent)) found.exact = found.exact || parent;
      }
      continue;
    }
    const n = normPath(text, ctx);
    if (!n) continue;
    if (n.unc) { found.unc = true; continue; }
    found.tree = found.tree || treeOf(n.path, ctx);
    if (/^[a-z]:$/.test(n.path) || ctx.exact.has(n.path)) found.exact = found.exact || n.path;
  }

  // 2. substring scan, catches unquoted paths containing spaces and split quoting
  const joined = argTexts.join(' ').replace(/\//g, '\\').replace(/\\{2,}/g, '\\');
  for (const root of ctx.trees) {
    let at = joined.indexOf(root);
    while (at >= 0 && !found.tree) {
      const next = joined[at + root.length];
      if (next === undefined || !/[a-z0-9_.~$-]/.test(next)) found.tree = root;
      at = joined.indexOf(root, at + 1);
    }
  }
  if (/\\\\[?.]\\|\\[a-z]\$(\\|\s|$)|\badmin\$/.test(joined)) found.unc = true;
  found.bareSystemName = BARE_SYSTEM_NAME.test(joined);
  return found;
}

function describeRisk(flat) {
  if (DESTRUCTIVE.test(flat) && /(^|[\s;|&({])(del|erase|rd|rmdir|rm|ri|remove-item|clear-content|clc)\b/.test(flat)) return 'Deletes permanently, skipping the Recycle Bin';
  if (/(^|[\s;|&({])(move|mv|mi|move-item|ren|rename|rni|rename-item)\b/.test(flat)) return 'Moves or renames files';
  if (/\b(reg(\.exe)?\s+(add|delete)|hkcu:|hkey_current_user)\b/.test(flat)) return 'Changes your registry settings';
  if (/\b(winget|choco|scoop|npm|pnpm|yarn|pip|pip3|msiexec|dotnet)\b.*\b(install|uninstall|upgrade|update|remove|add|i)\b/.test(flat)) return 'Installs or removes software';
  if (/\b(shutdown|restart-computer|stop-computer|logoff|rundll32)\b/.test(flat)) return 'Shuts down, restarts or locks the PC';
  if (/\b(taskkill|stop-process|kill|spps|tskill|stop-service|restart-service)\b/.test(flat)) return 'Stops running programs or services';
  if (/\b(invoke-webrequest|invoke-restmethod|iwr|irm|curl|wget|start-bitstransfer)\b/.test(flat)) return 'Talks to the internet or downloads something';
  if (/\b(schtasks|register-scheduledtask|new-scheduledtask)\b/.test(flat)) return 'Creates a scheduled task';
  if (/\b(iex|invoke-expression)\b/.test(flat)) return 'Runs generated code';
  if (MUTATING.test(flat)) return 'Creates or changes files';
  return 'Runs a program that could change things on your PC';
}

function classifyCommand(command, ctx) {
  const raw = String(command == null ? '' : command);
  if (!raw.trim()) return { level: 'allow' };
  if (raw.length > 4000) return { level: 'block', reason: 'the command is suspiciously long' };

  const expanded = expandEnv(raw, ctx);
  const flat = expanded.replace(/["'`^]/g, '').replace(/\s+/g, ' ').trim();
  for (const [re, why] of HARD_BLOCK) if (re.test(flat)) return { level: 'block', reason: why };
  if (SYSTEM_REG.test(flat) && MUTATING.test(flat)) return { level: 'block', reason: 'it changes the system registry' };

  const segs = lex(expanded.replace(/[`^]/g, '')); // escape characters must not hide a path
  const readOnly = isReadOnly(expanded, segs);
  const found = findProtected(segs, ctx);
  const mutating = MUTATING.test(flat);
  const destructive = DESTRUCTIVE.test(flat);

  if (readOnly) return { level: 'allow' };
  const launch = launchTarget(segs);
  const safeLaunch = !OPAQUE.test(expanded) && !expanded.includes('>') && isSafeLaunch(launch, ctx);

  if (ctx.elevated) return { level: 'block', reason: 'the assistant is running as administrator, so only read-only commands are allowed' };
  if (safeLaunch) return { level: 'allow' };
  if (found.tree) return { level: 'block', reason: `it touches a protected system location (${found.tree})` };
  if (found.unc && (mutating || destructive)) return { level: 'block', reason: 'it writes through a device or admin-share path' };
  if (destructive && found.exact) return { level: 'block', reason: `it would delete, move or take over a whole core folder (${found.exact}\\)` };
  if ((mutating || destructive) && found.bareSystemName) return { level: 'block', reason: 'it appears to target a Windows system folder' };
  return { level: 'confirm', reason: describeRisk(flat) };
}

// ---------------------------------------------------------------- tool-level entry point

const READ_TOOLS = new Set([
  'read_multiple_files', 'list_directory', 'start_search', 'get_more_search_results', 'stop_search',
  'list_searches', 'get_file_info', 'read_process_output', 'list_sessions', 'list_processes', 'force_terminate',
]);

function checkWritePath(p, ctx, { exactMatters }) {
  const n = realNorm(p, ctx);
  if (!n) return { level: 'block', reason: 'the path is not absolute, so its target cannot be verified' };
  if (n.unc) return { level: 'confirm', reason: 'Writes to a network location', path: n.path };
  const lexical = normPath(p, ctx);
  const root = treeOf(n.path, ctx) || treeOf(lexical.path, ctx);
  if (root) return { level: 'block', reason: `it is inside a protected system location (${root})` };
  if (exactMatters && (/^[a-z]:$/.test(n.path) || ctx.exact.has(n.path))) {
    return { level: 'block', reason: `it would move or replace a whole core folder (${n.path}\\)` };
  }
  return { level: 'ok', path: n.path };
}

/** File types that only display when opened. Programs, scripts, shortcuts, web pages and macro documents are not here. */
const SAFE_TO_OPEN = new Set(['.pdf', '.txt', '.md', '.csv', '.log', '.docx', '.xlsx', '.pptx', '.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.mp3', '.wav', '.mp4', '.mkv', '.mov']);

/** May a file that came by mail be opened? Stricter than open_file: anything else is not even asked about. */
const opensSafely = (name) => SAFE_TO_OPEN.has(path.extname(String(name || '')).toLowerCase());

/**
 * Classify one tool call.
 * @returns {{level:'allow'|'confirm'|'block', reason?:string, title:string, detail:string}}
 */
function classify(tool, args, ctx) {
  args = args || {};
  const out = (level, title, detail, reason) => ({ level, title, detail: String(detail ?? ''), reason });
  const guardElevated = (r) => (ctx.elevated && r.level === 'confirm'
    ? { ...r, level: 'block', reason: 'the assistant is running as administrator, so only read-only actions are allowed' }
    : r);

  switch (tool) {
    case 'start_process':
    case 'interact_with_process': {
      const cmd = tool === 'start_process' ? args.command : args.input;
      const r = classifyCommand(cmd, ctx);
      return out(r.level, tool === 'start_process' ? 'Run command' : 'Send input to running program', cmd, r.reason);
    }
    case 'read_file': {
      if (args.isUrl) {
        const url = String(args.path || '');
        if (!/^https?:\/\//i.test(url)) return out('block', 'Fetch URL', url, 'only http and https addresses can be fetched');
        if (url.includes('?') || url.length > 200) return out('confirm', 'Fetch URL', url, 'Sends data in the web address');
      }
      return out('allow', 'Read file', args.path);
    }
    case 'write_file': {
      const c = checkWritePath(args.path, ctx, { exactMatters: true });
      if (c.level !== 'ok') return guardElevated(out(c.level, 'Write file', args.path, c.reason));
      const ext = path.extname(c.path);
      let exists = false;
      try { exists = fs.existsSync(c.path); } catch { /* treat as new */ }
      const preview = `${args.path}\n\n${String(args.content ?? '').slice(0, 1500)}`;
      if (exists) return guardElevated(out('confirm', args.mode === 'append' ? 'Append to file' : 'Overwrite file', preview, args.mode === 'append' ? 'Adds to an existing file' : 'Replaces an existing file'));
      if (AUTORUN_EXT.has(ext)) return guardElevated(out('confirm', 'Create runnable file', preview, 'Creates a file Windows can execute'));
      if (/\\start menu\\programs\\startup(\\|$)/.test(c.path)) return guardElevated(out('confirm', 'Create startup item', preview, 'Runs automatically every time you log in'));
      if (inside(c.path, ctx.home + '\\.ssh')) return guardElevated(out('confirm', 'Write SSH file', preview, 'Changes your SSH keys or settings'));
      return out('allow', 'Create file', args.path);
    }
    case 'edit_block': {
      const c = checkWritePath(args.file_path, ctx, { exactMatters: true });
      if (c.level !== 'ok') return guardElevated(out(c.level, 'Edit file', args.file_path, c.reason));
      const preview = `${args.file_path}\n\n- ${String(args.old_string ?? '').slice(0, 600)}\n+ ${String(args.new_string ?? '').slice(0, 600)}`;
      return guardElevated(out('confirm', 'Edit file', preview, 'Changes an existing file'));
    }
    case 'move_file': {
      const detail = `${args.source}\n→ ${args.destination}`;
      for (const p of [args.source, args.destination]) {
        const c = checkWritePath(p, ctx, { exactMatters: true });
        if (c.level === 'block') return out('block', 'Move / rename', detail, c.reason);
      }
      return guardElevated(out('confirm', 'Move / rename', detail, 'Moves or renames a file or folder'));
    }
    case 'create_directory': {
      const c = checkWritePath(args.path, ctx, { exactMatters: false });
      if (c.level !== 'ok') return guardElevated(out(c.level, 'Create folder', args.path, c.reason));
      return out('allow', 'Create folder', args.path);
    }
    case 'move_to_recycle_bin': {
      const paths = Array.isArray(args.paths) ? args.paths : args.path ? [args.path] : [];
      const detail = paths.join('\n');
      if (!paths.length) return out('block', 'Move to Recycle Bin', '', 'no file or folder was named');
      if (paths.some((p) => /[*?]/.test(String(p)))) return out('block', 'Move to Recycle Bin', detail, 'wildcards are not accepted here; each file or folder must be named');
      for (const p of paths) {
        const c = checkWritePath(p, ctx, { exactMatters: true });
        if (c.level === 'block') return out('block', 'Move to Recycle Bin', detail, c.reason);
      }
      return guardElevated(out('confirm', paths.length === 1 ? 'Move to Recycle Bin' : `Move ${paths.length} items to the Recycle Bin`, detail, 'Can be undone: the items go to the Recycle Bin'));
    }
    case 'recycle_bin': {
      const names = Array.isArray(args.names) ? args.names : [];
      if (args.action === 'list') return out('allow', 'Look in the Recycle Bin', '');
      if (args.action === 'restore') return guardElevated(out('confirm', 'Restore from the Recycle Bin', names.join('\n'), 'Puts the items back where they were deleted from'));
      if (args.action === 'delete') return guardElevated(out('confirm', 'Delete from the Recycle Bin for good', names.join('\n'), 'Cannot be undone: these items are removed permanently'));
      if (args.action === 'empty') return guardElevated(out('confirm', 'Empty the Recycle Bin', 'Everything in the Recycle Bin', 'Cannot be undone: everything in the bin is removed permanently'));
      return out('block', 'Recycle Bin', String(args.action), 'that is not something the Recycle Bin tool can do');
    }
    case 'open_file': {
      // Opens a file in its usual app, as a double-click would. Documents and pictures only display;
      // anything that can run code (programs, scripts, shortcuts, documents with macros) is asked about.
      const target = String(args.path || '');
      const ext = path.extname(target).toLowerCase();
      if (!/^[a-z]:[\\/]/i.test(target)) return out('confirm', 'Open file', target, 'Not a file on one of this PC\'s drives');
      if (ext === '' || SAFE_TO_OPEN.has(ext)) return out('allow', 'Open file', target);
      return guardElevated(out('confirm', 'Open file', target, 'This kind of file can run code when opened'));
    }
    case 'find_files':
      // A lookup in the app's own list of file names; nothing is opened or changed.
      return out('allow', 'Find files', args.query);
    case 'search_documents':
      // A lookup in the app's own index of document text; nothing is opened, changed or sent anywhere.
      return out('allow', 'Search documents', args.query);
    case 'read_document': {
      // Reads the text of a document through the app's own reader; nothing is opened in an app, run or changed.
      const target = String(args.path || '');
      if (!/^[a-z]:[\\/]/i.test(target)) return out('confirm', 'Read document', target, 'Not a file on one of this PC\'s drives');
      return out('allow', 'Read document', target);
    }
    case 'search_links':
      // Only builds links for the user to click; nothing is sent anywhere.
      return out('allow', 'Search links', args.query);
    case 'web_search': {
      const query = String(args.query || '');
      const what = args.kind === 'news' ? 'Search the news' : args.kind === 'images' ? 'Search for pictures' : 'Search the web';
      // Search words go to an outside service, so anything long or shaped like data is shown first.
      if (query.length > 200 || /[\r\n]/.test(query)) return out('confirm', what, query.slice(0, 600), 'Sends an unusually long search to the search service');
      // So is a search built from what is on this PC rather than from what the user asked.
      const local = pcWords(query, ctx.conversation ? ctx.conversation() : []);
      if (local.words.length) return out('confirm', what, query, `Sends words from your ${local.from} to a search service: ${local.words.slice(0, 6).join(', ')}`);
      return out('allow', what, query);
    }
    case 'read_web_page': {
      const url = String(args.url || '');
      if (!/^https?:\/\//i.test(url)) return out('block', 'Read web page', url, 'only http and https addresses can be read');
      // Pages found by a search, or given by the user, are read freely. Any other address was made up by the model.
      if (ctx.isKnownUrl && ctx.isKnownUrl(url)) return out('allow', 'Read web page', url);
      return out('confirm', 'Read web page', url, 'Opens an address that did not come from you or from a search');
    }
    case 'read_front_document':
      return out('allow', 'Read document', 'the document or page in front');
    case 'look_at_screen':
      // Reading the screen is harmless while the picture stays on this PC.
      if (ctx.modelIsLocal && !ctx.modelIsLocal()) return out('confirm', 'Share a picture of your screen', 'The model server is not on this PC, so the picture would leave it.', 'Sends a picture of your screen over the network');
      return out('allow', 'Look at screen', args.target === 'screen' ? 'whole screen' : 'window in front');
    case 'remember':
    case 'forget': {
      // A note is read by every later conversation, so one that a web page or a document could have talked the
      // model into is shown first. With only the user's own words in the conversation it is theirs to keep.
      const what = tool === 'remember' ? String(args.note || '') : String(args.words || '');
      const title = tool === 'remember' ? 'Remember' : 'Forget notes containing';
      if (outsideText(ctx.conversation ? ctx.conversation() : [])) return out('confirm', title, what, tool === 'remember' ? 'Keeps a note for all later conversations, and this conversation contains text from files, the screen or the web' : 'Removes notes, and this conversation contains text from files, the screen or the web');
      return out('allow', title, what);
    }
    case 'check_mail':
      // Inboxes are only read. What they hold stays on this PC unless the model is somewhere else.
      if (ctx.modelIsLocal && !ctx.modelIsLocal()) return out('confirm', 'Share your mail', `The model server is not on this PC, so ${args.search ? `the mail found for "${String(args.search).slice(0, 60)}"` : 'your unread mail'} would leave it.`, 'Sends mail from your inboxes over the network');
      return out('allow', 'Mail', args.read ? `reading number ${args.read}` : args.search ? `search: ${String(args.search).slice(0, 60)}` : 'unread mail');
    case 'read_mails':
      // check_mail and reading attachments in one step, so the same rule
      if (ctx.modelIsLocal && !ctx.modelIsLocal()) return out('confirm', 'Share your mail', `The model server is not on this PC, so the mails found for "${String(args.search || '').slice(0, 60)}" and their attachments would leave it.`, 'Sends mail to another computer');
      return out('allow', 'Read mails', `search: ${String(args.search || '').slice(0, 60)}`);
    case 'mail_attachment': {
      // Fetches a file from a mail the model has listed. The tool itself opens only kinds that do no more than display
      // (opensSafely): the file's name is known only once the mail has been read.
      const read = args.action === 'read';
      const what = `${args.mail ? `mail ${args.mail}` : 'the mail read last'}${args.file ? `: ${String(args.file).slice(0, 120)}` : ''}`;
      if (ctx.modelIsLocal && !ctx.modelIsLocal()) return out('confirm', 'Share a mail attachment', `The model server is not on this PC, so ${read ? 'the text of the attachment' : 'the names of the attachments'} would leave it.\n${what}`, 'Sends something from your mail over the network');
      if (ctx.elevated && !read) return out('block', 'Open mail attachment', what, 'the assistant is running as administrator, so files from mail are not opened');
      return out('allow', read ? 'Read mail attachment' : 'Open mail attachment', what);
    }
    case 'check_teams':
      // Teams chats are only read. What they hold stays on this PC unless the model is somewhere else.
      if (ctx.modelIsLocal && !ctx.modelIsLocal()) return out('confirm', 'Share your Teams chats', 'The model server is not on this PC, so your Teams messages would leave it.', 'Sends chat messages over the network');
      return out('allow', 'Teams', args.read ? `reading chat ${args.read}` : args.chat ? `chat: ${String(args.chat).slice(0, 60)}` : 'newest chats');
    case 'list_events':
      // The calendar is only read. It stays on this PC unless the model is somewhere else.
      if (ctx.modelIsLocal && !ctx.modelIsLocal()) return out('confirm', 'Share your calendar', 'The model server is not on this PC, so your calendar entries would leave it.', 'Sends calendar entries over the network');
      return out('allow', 'Calendar', `${String(args.from || 'today')}${Number(args.days) > 1 ? `, ${Math.round(Number(args.days))} days` : ''}`);
    case 'add_event': {
      // Something is written outside this PC, into a calendar other people may see: always shown first, with the
      // calendar it would go into. The app works that out (main.js planEvent); the same plan is what gets added.
      const plan = ctx.eventPlan ? ctx.eventPlan(args) : null;
      if (plan && plan.error) return out('allow', 'Add to the calendar', 'nothing is added: something is missing');
      if (plan && plan.ask) return out('allow', 'Add to the calendar', 'nothing is added: asks which calendar first');
      if (!plan) return guardElevated(out('confirm', 'Add to your calendar', `${String(args.title || '').slice(0, 120)}\n${String(args.day || '')} ${String(args.start || '')}`, 'Adds an entry to your calendar'));
      const lines = [plan.title.slice(0, 120), plan.when, ...(plan.place ? [plan.place.slice(0, 120)] : []), `${plan.label} calendar (${plan.account.address})`];
      return guardElevated(out('confirm', 'Add to your calendar', lines.join('\n'), `Adds an entry to your ${plan.label} calendar`));
    }
    case 'change_event':
    case 'delete_event': {
      // The app has looked the entry up (main.js prepareEvent): the user is shown that entry, as it is and as it
      // would be, and the tool acts only on what was shown. Without a looked-up entry the tool changes nothing.
      const gone = tool === 'delete_event';
      const plan = ctx.changePlan ? ctx.changePlan(tool, args) : null;
      if (plan && plan.error) return out('allow', gone ? 'Delete a calendar entry' : 'Change a calendar entry', 'nothing is changed: the entry was not found or may not be changed');
      if (!plan) return guardElevated(out('confirm', gone ? 'Delete a calendar entry' : 'Change a calendar entry', `${String(args.which || '').slice(0, 120)}\n${String(args.day || '')}`, 'Changes your calendar'));
      const lines = [plan.title.slice(0, 120), ...(gone ? [plan.was] : [`was: ${plan.was}`, ...plan.changes.map((c) => c.slice(0, 160))]), `${plan.label} calendar (${plan.account.address})`];
      return guardElevated(out('confirm', gone ? 'Delete this calendar entry' : 'Change this calendar entry', lines.join('\n'), gone ? `Deletes the entry from your ${plan.label} calendar` : `Changes an entry in your ${plan.label} calendar`));
    }
    case 'list_tasks':
      if (ctx.modelIsLocal && !ctx.modelIsLocal()) return out('confirm', 'Share your task list', 'The model server is not on this PC, so your tasks (taken from your mail) would leave it.', 'Sends your task list over the network');
      return out('allow', 'Task list', '');
    case 'plan_check_in':
      // Only moves when the app's own card asks about a task, or stops it; the task itself stays on the list.
      return out('allow', args.stop === true ? 'Stop check-ins for a task' : 'Plan a task check-in', `number ${args.id}${args.when ? ` · ${String(args.when).slice(0, 60)}` : args.in_hours ? ` · in ${args.in_hours} h` : args.in_minutes ? ` · in ${args.in_minutes} min` : ''}`);
    case 'complete_task':
      // Ticking a task off hides it from the list; it stays in the file for a month.
      return out('allow', 'Tick off a task', `number ${args.id}`);
    case 'add_task': {
      // The list is the user's own to-do list, so a task that a page or a document could have talked the model into
      // is shown first, like a note.
      const what = `${String(args.text || '')}${args.due ? ` (due ${args.due})` : ''}`;
      if (outsideText(ctx.conversation ? ctx.conversation() : [])) return out('confirm', 'Add a task', what, 'Adds to your task list, and this conversation contains text from files, the screen or the web');
      return out('allow', 'Add a task', what);
    }
    case 'set_reminder':
      // A notification at a later time, from the app's own list.
      return out('allow', 'Set a reminder', `${String(args.text || '')}${args.day ? ` on ${args.day}` : ''}${args.at ? ` at ${args.at}` : args.in_minutes ? ` in ${args.in_minutes} min` : ''}${args.repeat ? `, ${args.repeat}` : ''}`);
    case 'calculate': // adds up numbers it is given, reads and changes nothing
      return out('allow', 'Calculate', String(args.expression || [].concat(args.lists || []).map((l) => (l && l.name) || '').filter(Boolean).join(', ')).slice(0, 80));
    case 'list_reminders':
      return out('allow', 'List reminders', '');
    case 'cancel_reminder':
      return out('allow', 'Cancel a reminder', `number ${args.id}`);
    case 'add_watcher':
      // A standing rule: the app reads this page by itself from now on and shows cards about it. Always shown first, since
      // the model could have been talked into it by a page or a document.
      return out('confirm', 'Watch a web page', [`Page: ${String(args.url || '')}`, `Words: ${String(args.words || '')}${args.number ? `, number ${String(args.number)}` : ''}`, `Question: ${String(args.question || '')}`, `When: ${String(args.times || '07:00')}${Number(args.days_ahead) > 0 ? `, and ${Number(args.days_ahead)} days ahead` : ''}`].join('\n'), 'Reads this page by itself at these times from now on and shows a card when it finds your words');
    case 'list_watchers':
      return out('allow', 'List watchers', '');
    case 'remove_watcher':
      return out('confirm', 'Remove a watcher', String(args.id || ''), 'Stops watching this page for good');
    case 'system_control': {
      const control = String(args.control || '').toLowerCase();
      const value = String(args.value ?? '').toLowerCase();
      const label = `${control}${value ? ` ${value}` : ''}`;
      // Sound, brightness, colours and the lock screen are undone in a second. Switching a radio off can cut the
      // user off: the internet, or a wireless keyboard, mouse or headset.
      if ((control === 'wifi' || control === 'bluetooth') && value !== 'on' && value !== 'true') {
        return out('confirm', 'Change a Windows setting', label, control === 'wifi' ? 'Turning Wi-Fi off cuts the wireless internet connection' : 'Turning Bluetooth off disconnects wireless keyboards, mice and headphones');
      }
      // What is playing says something about the user; it stays on this PC unless the model is somewhere else.
      if (READS_PLAYER.test(control.replace(/[^a-z]/g, ''))) {
        if (ctx.modelIsLocal && !ctx.modelIsLocal()) return out('confirm', 'Share what is playing', 'The model server is not on this PC, so the title of what is playing would leave it.', 'Sends the title of what is playing to the model server');
        return out('allow', 'See what is playing', '');
      }
      return out('allow', 'Change a Windows setting', label);
    }
    case 'security_check':
      // Reads only. The list of this PC's weak spots stays on it unless the model is somewhere else.
      if (ctx.modelIsLocal && !ctx.modelIsLocal()) return out('confirm', 'Share the security check', "The model server is not on this PC, so the list of this PC's weak spots would leave it.", 'Sends the weak spots of this PC to the model server');
      return out('allow', 'Check the security of this PC', '');
    case 'security_fix': {
      // One of the fixed changes of fixes.js, looked up before this (main.js prepareFix). The user is shown that change in the
      // app's own words, and the tool carries out only what was shown. Without one the tool changes nothing.
      const plan = ctx.fixPlan ? ctx.fixPlan(args) : null;
      if (plan && plan.error) return out('allow', 'Change a security setting', 'nothing is changed: there is no such change');
      if (!plan) return guardElevated(out('confirm', 'Change a security setting', String(args.change || '').slice(0, 200), 'Changes a security setting of this PC'));
      return guardElevated(out('confirm', plan.title, `${plan.detail}\n${plan.note}`, plan.elevate ? 'Changes a setting of this PC. Windows asks for administrator permission next; /fixes can undo it' : 'Changes a setting of your account; /fixes can undo it'));
    }
    case 'connect_computer': {
      // Opens a window for the user to a computer they added and checked themselves. The model cannot type in it or read it.
      // A server of their SSH settings is asked about first: there can be many with similar names, some of them live.
      const plan = ctx.connectPlan ? ctx.connectPlan(args) : null;
      if (plan && !plan.computer) return out('allow', 'Connect to a computer', plan.several ? 'nothing is opened: several fit, the user is asked which' : 'nothing is opened: there is no computer or server of that name');
      if (ctx.elevated) return out('block', 'Connect to a computer', args.computer, 'the assistant is running as administrator, so no connection is opened');
      if (!plan) return out('confirm', 'Connect to a computer', String(args.computer || '').slice(0, 200), 'Opens a connection to another computer');
      if (plan.computer.own) return out('confirm', `Connect to ${plan.computer.name}`, plan.computer.where, 'Opens a terminal on this server, with your own SSH settings');
      return out('allow', args.window === 'desktop' ? 'Open the desktop of another computer' : 'Open a terminal on another computer', plan.computer.name);
    }
    case 'add_ssh_server': {
      // Writes a Host block into the user's own SSH settings: always asked, with the exact lines shown. The block was checked
      // before this (main.js prepareServer); without a valid plan nothing is written.
      const plan = ctx.sshPlan ? ctx.sshPlan(args) : null;
      if (plan && plan.error) return out('allow', 'Add an SSH server', `nothing is written: ${plan.error}`);
      if (ctx.elevated) return out('block', 'Add an SSH server', String(args.host || ''), 'the assistant is running as administrator, so SSH settings are not changed');
      if (!plan) return out('confirm', 'Add an SSH server', String(args.host || '').slice(0, 200), 'Adds a server to your SSH settings');
      return out('confirm', `Add ${plan.name} to your SSH settings`, plan.block, 'Adds these lines to your SSH settings file (~/.ssh/config). Nothing else in it changes');
    }
    case 'remove_ssh_server': {
      // Cuts one server out of the user's own SSH settings: always asked, the lines to go are shown. Checked before this (main.js).
      const plan = ctx.sshRemovePlan ? ctx.sshRemovePlan(args) : null;
      if (plan && plan.error) return out('allow', 'Remove an SSH server', `nothing is changed: ${plan.error}`);
      if (ctx.elevated) return out('block', 'Remove an SSH server', String(args.name || ''), 'the assistant is running as administrator, so SSH settings are not changed');
      if (!plan) return out('confirm', 'Remove an SSH server', String(args.name || '').slice(0, 200), 'Removes a server from your SSH settings');
      return out('confirm', `Remove ${plan.name} from your SSH settings`, plan.block.replace(/^# added by Spotlight AI\r?\n/, ''), 'Removes these lines from your SSH settings file (~/.ssh/config); a copy of the file is kept beside it');
    }
    case 'clipboard_history':
      // What the user copied can be anything; it stays on this PC unless the model is somewhere else.
      if (ctx.modelIsLocal && !ctx.modelIsLocal()) return out('confirm', 'Share what you copied', 'The model server is not on this PC, so the text you copied recently would leave it.', 'Sends recently copied text to the model server');
      return out('allow', 'Clipboard history', 'what was copied recently');
    case 'copy_to_clipboard':
      return out('allow', 'Copy to the clipboard', String(args.text || '').slice(0, 200));
    case 'open_app':
      if (ctx.elevated) return out('block', 'Open app', args.name, 'the assistant is running as administrator, so apps are not launched');
      return out('allow', 'Open app', args.name);
    case 'kill_process':
      return guardElevated(out('confirm', 'End process', `PID ${args.pid}`, 'Force-closes a running program'));
    default:
      if (READ_TOOLS.has(tool)) return out('allow', tool.replace(/_/g, ' '), args.path || args.pid || args.sessionId || '');
      return guardElevated(out('confirm', tool.replace(/_/g, ' '), JSON.stringify(args).slice(0, 800), 'Unrecognised action'));
  }
}

/** True when this process has administrator rights (writing to System32 would succeed). */
function isElevated() {
  if (process.platform !== 'win32') return false;
  try {
    const hosts = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'drivers', 'etc', 'hosts');
    fs.closeSync(fs.openSync(hosts, 'r+'));
    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------- what in a search came from this PC

// Tools whose results come from the internet, not from the PC.
const WEB_TOOLS = new Set(['web_search', 'read_web_page', 'search_links']);
// Tools whose results are the app's own words about what it did, not text from somewhere else.
const READS_PLAYER = /^(now)?playing$/;
/** Is this call's result the app's own words? system_control is, except when it reads what is playing: a title comes from a web page or a file. */
function ownWords(call) {
  const name = call && call.function && call.function.name;
  if (!OWN_WORDS.has(name)) return false;
  if (name !== 'system_control') return true;
  let args = call.function.arguments;
  if (typeof args === 'string') { try { args = JSON.parse(args); } catch { return false; } }
  return !READS_PLAYER.test(String((args && args.control) || '').toLowerCase().replace(/[^a-z]/g, ''));
}

const OWN_WORDS = new Set(['remember', 'forget', 'set_reminder', 'list_reminders', 'cancel_reminder', 'system_control', 'copy_to_clipboard', 'open_app', 'open_file', 'search_links', 'add_task', 'add_watcher', 'remove_watcher']); // not list_watchers: its result holds card text taken from the pages

/**
 * Does the conversation hold text that is not the user's or the model's: a tool result that read a file, the
 * screen, the clipboard or the web, an attached document, or a picture?
 */
function outsideText(history) {
  const own = new Set(); // the calls whose results are the app's own words
  for (const message of Array.isArray(history) ? history : []) {
    if (!message) continue;
    if (message.role === 'assistant') for (const call of message.tool_calls || []) if (call && call.id && ownWords(call)) own.add(call.id);
    if (message.role === 'tool' && !own.has(message.tool_call_id)) return true;
    if (message.role === 'user' && message.fromFiles === true) return true;
    if (message.role === 'assistant' && message.fromPast === true) return true; // an answer of a past chat that had read such text
    if (message.role === 'user' && Array.isArray(message.content) && message.content.some((part) => part && part.type === 'image_url')) return true;
  }
  return false;
}
const foldWord = (s) => String(s).toLowerCase().normalize('NFD').replace(/\p{M}+/gu, '');
const wordsOf = (text) => String(text || '').match(/[\p{L}\p{N}][\p{L}\p{N}@._-]*[\p{L}\p{N}]|[\p{L}\p{N}]/gu) || [];

/**
 * The words of a web search that the user did not type and that came from this PC: from a file,
 * a document, a folder listing or a command's output (a tool result), or possibly from a picture
 * of the screen. Only words that can identify something count: names (written with a capital),
 * codes and model numbers (letters with digits), long numbers and e-mail addresses. Ordinary
 * words do not, or every search after reading a document would ask.
 *
 * @param {string} query
 * @param {object[]} history the conversation as sent to the model (roles user, assistant, tool)
 * @returns {{words: string[], from: string}}
 */
function pcWords(query, history) {
  const typed = new Set();
  const local = new Map(); // folded word -> { plain: written without a capital, name: written with one inside a sentence }
  const toolNames = new Map();
  let picture = false;
  for (const message of Array.isArray(history) ? history : []) {
    if (!message) continue;
    if (message.role === 'assistant') for (const call of message.tool_calls || []) if (call && call.id) toolNames.set(call.id, call.function && call.function.name);
    const attachedText = message.role === 'user' && message.fromFiles === true; // documents the user attached: file content, not their words
    if (message.role === 'user' && !attachedText) {
      const parts = Array.isArray(message.content) ? message.content : [{ type: 'text', text: message.content }];
      for (const part of parts) {
        if (part && part.type === 'image_url') picture = true;
        else if (part && typeof part.text === 'string') for (const w of wordsOf(part.text)) typed.add(foldWord(w));
      }
    }
    const pastAnswer = message.role === 'assistant' && message.fromPast === true; // a past chat's answer, written from file or mail text that was not kept
    if (attachedText || pastAnswer || (message.role === 'tool' && !WEB_TOOLS.has(toolNames.get(message.tool_call_id)))) {
      if (toolNames.get(message.tool_call_id) === 'look_at_screen') picture = true;
      const text = String(message.content || '');
      for (const m of text.matchAll(/[\p{L}\p{N}][\p{L}\p{N}@._-]*[\p{L}\p{N}]|[\p{L}\p{N}]/gu)) {
        const w = m[0];
        const seen = local.get(foldWord(w)) || { plain: false, name: false };
        // A capital at the start of a sentence or a line says nothing; one inside a sentence marks a name.
        const before = text.slice(0, m.index).trimEnd().slice(-1);
        if (w[0] === w[0].toLowerCase()) seen.plain = true;
        else if (before && !/[.!?:;\n•▪|]/.test(before) && !/\n\s*$/.test(text.slice(Math.max(0, m.index - 4), m.index))) seen.name = true;
        local.set(foldWord(w), seen);
        // "Report_XK-9912.pdf" is also XK-9912: the parts of a file name or a dotted word count by themselves
        if (/[._-]/.test(w)) for (const part of [...w.split(/[._]/), ...w.split(/[._-]/)]) if (part && !local.has(foldWord(part))) local.set(foldWord(part), { plain: false, name: false });
      }
    }
  }
  const identifying = (w) => /@/.test(w) || (/\d/.test(w) && /\p{L}/u.test(w) && w.length >= 4) || /^\d{5,}$/.test(w.replace(/[._-]/g, ''));
  const fromFiles = [];
  const fromPicture = [];
  for (const w of new Set(wordsOf(query))) {
    const key = foldWord(w);
    if (typed.has(key)) continue; // the user's own words
    const name = w.length >= 4 && /^\p{Lu}/u.test(w);
    const seen = local.get(key);
    if (seen && (identifying(w) || (key.length >= 4 && seen.name && !seen.plain))) fromFiles.push(w);
    else if (picture && (identifying(w) || name)) fromPicture.push(w);
  }
  if (fromFiles.length) return { words: fromFiles, from: 'files' };
  return { words: fromPicture, from: 'screen' };
}

module.exports = { buildContext, opensSafely, classify, classifyCommand, normPath, isElevated, lex, pcWords, outsideText };
