'use strict';
/* A click anywhere, told to the app while its bar is up but does not have the keyboard.

   The bar closes on a click elsewhere because Windows then takes the keyboard from it ("blur"). A bar that finished its
   answer while the user was working in another program never had the keyboard, so no click can take it away. For that
   time only, a small PowerShell process looks at the state of the mouse buttons (nothing else: no position, no keys)
   and writes a line when one goes down. (The script goes as an encoded command: a loop sent on standard input never ran.) It is stopped as soon as the bar hides or gets the keyboard. */
const { spawn } = require('child_process');

const SCRIPT = [
  "$sig = '[DllImport(\"user32.dll\")] public static extern short GetAsyncKeyState(int key);'",
  "$n = Add-Type -MemberDefinition $sig -Name Buttons -Namespace SpotClick -PassThru",
  '$was = $true', // a button already down when the watch starts is not a click
  'while ($true) {',
  '  $down = (($n::GetAsyncKeyState(1) -band 0x8000) -ne 0) -or (($n::GetAsyncKeyState(2) -band 0x8000) -ne 0)',
  "  if ($down -and -not $was) { [Console]::Out.WriteLine('click'); [Console]::Out.Flush() }",
  '  $was = $down',
  '  Start-Sleep -Milliseconds 40',
  '}',
].join('\n');

class ClickAway {
  constructor(onClick) {
    this.onClick = onClick;
    this.child = null;
  }

  get watching() { return !!this.child; }

  start() {
    if (this.child) return;
    let child;
    try {
      child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(SCRIPT, 'utf16le').toString('base64')], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    } catch { return; }
    this.child = child;
    child.on('error', () => { if (this.child === child) this.child = null; });
    child.on('exit', () => { if (this.child === child) this.child = null; });
    child.stdout.on('data', (data) => { if (this.child === child && String(data).includes('click')) this.onClick(); });
  }

  stop() {
    const child = this.child;
    this.child = null;
    if (child) { try { child.kill(); } catch { /* already gone */ } }
  }
}

module.exports = { ClickAway, SCRIPT };
