'use strict';
/**
 * "Ask Spotlight AI" in File Explorer's right-click menu.
 *
 * A plain entry under the user's own part of the registry (no administrator rights, nothing
 * system-wide). Windows 11 shows entries of this kind under "Show more options"; the compact
 * menu only takes packaged, signed extensions.
 *
 * Explorer starts the app with the chosen file after the flag below. Only one copy of the app
 * runs, so that start reaches the running app as a "second instance" with the same arguments.
 */
const path = require('path');
const { execFile } = require('child_process');

const KEY = 'HKCU\\Software\\Classes\\*\\shell\\SpotlightAI';
const FLAG = '--ask-files';

/** What is written to the registry. Kept apart from the writing so it can be tested. */
function entry({ execPath, appPath, packaged }) {
  const run = packaged ? `"${execPath}"` : `"${execPath}" "${appPath}"`;
  return {
    key: KEY,
    label: 'Ask Spotlight AI',
    icon: `${execPath},0`,
    command: `${run} ${FLAG} "%1"`,
  };
}

const reg = (args) => new Promise((resolve) => {
  execFile('reg.exe', args, { windowsHide: true }, (err) => resolve(!err));
});

/** Write the entry, or remove it. Resolves to true when the registry now matches. */
async function apply(on, options) {
  if (process.platform !== 'win32') return false;
  if (!on) {
    await reg(['delete', KEY, '/f']); // fails when it is not there, which is the wanted state
    return true;
  }
  const e = entry(options);
  const steps = [
    ['add', e.key, '/ve', '/d', e.label, '/f'],
    ['add', e.key, '/v', 'Icon', '/d', e.icon, '/f'],
    ['add', e.key, '/v', 'MultiSelectModel', '/d', 'Player', '/f'],
    ['add', `${e.key}\\command`, '/ve', '/d', e.command, '/f'],
  ];
  for (const step of steps) if (!(await reg(step))) return false;
  return true;
}

/**
 * The files Explorer handed over: every full path among the arguments, when the flag is there.
 * Chromium moves its own switches around in a second instance's arguments, so position is not relied on.
 */
function filesFromArgv(argv, appPath) {
  const args = Array.isArray(argv) ? argv : [];
  if (!args.includes(FLAG)) return [];
  const own = appPath ? path.resolve(appPath).toLowerCase() : '';
  return args.slice(1).filter((a) => typeof a === 'string' && !a.startsWith('--') && path.isAbsolute(a) && path.resolve(a).toLowerCase() !== own);
}

module.exports = { entry, apply, filesFromArgv, KEY, FLAG };
