'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { entry, filesFromArgv, FLAG } = require('../src/explorermenu');

test('File Explorer entry: the installed app and a copy run from source start themselves differently', () => {
  const installed = entry({ execPath: 'C:\\Apps\\Spotlight AI\\Spotlight AI.exe', appPath: 'C:\\Apps\\Spotlight AI\\resources\\app', packaged: true });
  assert.strictEqual(installed.command, '"C:\\Apps\\Spotlight AI\\Spotlight AI.exe" --ask-files "%1"');
  assert.strictEqual(installed.icon, 'C:\\Apps\\Spotlight AI\\Spotlight AI.exe,0');
  assert.strictEqual(installed.label, 'Ask Spotlight AI');
  assert.match(installed.key, /^HKCU\\Software\\Classes\\\*\\shell\\/); // the user's own part of the registry only
  const source = entry({ execPath: 'D:\\dev\\electron.exe', appPath: 'D:\\dev\\app', packaged: false });
  assert.strictEqual(source.command, '"D:\\dev\\electron.exe" "D:\\dev\\app" --ask-files "%1"');
});

test('File Explorer entry: the chosen files are found among the arguments, wherever Chromium puts them', () => {
  const app = 'D:\\dev\\app';
  assert.deepStrictEqual(filesFromArgv(['D:\\dev\\electron.exe', app, FLAG, 'C:\\docs\\offer.pdf'], app), ['C:\\docs\\offer.pdf']);
  // a second instance: switches added and moved, the app folder written with a trailing dot
  assert.deepStrictEqual(filesFromArgv(['D:\\dev\\electron.exe', '--allow-file-access-from-files', FLAG, 'D:\\dev\\app\\.', 'C:\\docs\\a b.docx', 'C:\\docs\\c.png'], app), ['C:\\docs\\a b.docx', 'C:\\docs\\c.png']);
  // without the flag nothing is taken, whatever else is there
  assert.deepStrictEqual(filesFromArgv(['D:\\dev\\electron.exe', app, 'C:\\docs\\offer.pdf'], app), []);
  assert.deepStrictEqual(filesFromArgv(['x.exe', FLAG, 'relative.txt', '--hidden'], app), []);
  assert.deepStrictEqual(filesFromArgv(undefined, app), []);
});
