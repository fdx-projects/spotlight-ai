'use strict';
// The changes after a security check, with a stand-in for Windows: nothing here touches the PC.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Fixes, plan, offered, valid, KINDS } = require('../src/fixes');

const ONE_OF_EACH = [
  { kind: 'block', name: 'shop.exe', path: "C:\\Program Files\\Ann's Shop\\shop.exe" },
  { kind: 'firewall', profiles: ['Private', 'Public'] },
  { kind: 'remote-desktop' },
  { kind: 'remote-desktop-password' },
  { kind: 'service', service: 'sshd', start: 'Automatic' },
  { kind: 'guest' },
  { kind: 'startup', name: 'Tool', hive: 'HKCU', where: 'Run', value: 'Tool' },
  { kind: 'task', name: 'Tool task', folder: '\\Tools\\', task: 'Tool task' },
];

/** Windows as a set of switches; say(p) may stand in for what the prompt does. */
function windows(say) {
  const done = new Set();
  const ran = [];
  return {
    done, ran,
    look: async (p) => done.has(p.done),
    run: async (p) => { ran.push(p.command); if (say) return say(p, done); if (p.undo) done.delete(p.done); else done.add(p.done); return 'exit 0'; },
  };
}
const store = (w) => new Fixes(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'spot-fixes-')), 'security-fixes.json'), w);

test('every kind of change has words, a command, an undo and a question to Windows', () => {
  assert.deepStrictEqual(ONE_OF_EACH.map((f) => f.kind).sort(), Object.keys(KINDS).sort());
  for (const fix of ONE_OF_EACH) {
    const p = plan(fix);
    const u = plan(fix, true);
    for (const part of ['id', 'title', 'detail', 'note', 'command', 'done']) assert.ok(p[part] && typeof p[part] === 'string', `${fix.kind} ${part}`);
    assert.notStrictEqual(p.command, u.command, fix.kind);
    assert.strictEqual(p.done, u.done);
    assert.ok(!/["\r\n]/.test(p.command + u.command), fix.kind); // a double quote would end the command line
  }
  // only the user's own start-up entries do without the administrator prompt
  assert.deepStrictEqual(ONE_OF_EACH.filter((f) => !plan(f).elevate).map((f) => f.kind), ['startup']);
  assert.strictEqual(plan({ ...ONE_OF_EACH[6], hive: 'HKLM' }).elevate, true);
});

test('names from the PC cannot become part of a command', () => {
  assert.ok(plan(ONE_OF_EACH[0]).command.includes("'C:\\Program Files\\Ann''s Shop\\shop.exe'")); // the quote is doubled
  const bad = [
    { kind: 'block', name: 'x.exe', path: 'C:\\x" ; calc ; ".exe' },
    { kind: 'block', name: 'x.exe', path: 'C:\\x\u2019; calc; \u2019.exe' }, // PowerShell takes this for a quote
    { kind: 'block', name: 'x.exe', path: 'C:\\x\ncalc.exe' },
    { kind: 'block', name: 'x.exe', path: '\\\\server\\x.exe' },
    { kind: 'block', name: 'x.exe', path: 'System' },
    { kind: 'startup', name: 'x', hive: 'HKCU:\\Other', where: 'Run', value: 'x' },
    { kind: 'startup', name: 'x', hive: 'HKCU', where: 'Run', value: '*' }, // would mean every entry
    { kind: 'startup', name: 'x', hive: 'HKCU', where: 'Run' },
    { kind: 'task', name: 'x', folder: '\\Microsoft\\Windows\\', task: 'x' },
    { kind: 'service', service: 'WinDefend', start: 'Automatic' },
    { kind: 'service', service: 'sshd', start: 'Automatic; calc' },
    { kind: 'service', service: 'constructor', start: 'Manual' },
    { kind: 'firewall', profiles: ['Private; calc'] },
    { kind: 'firewall', profiles: [] },
    { kind: 'toString' }, { kind: 'run', command: 'calc' }, null, 'block',
  ];
  for (const fix of bad) { assert.strictEqual(valid(fix), false, JSON.stringify(fix)); assert.strictEqual(plan(fix), null); }
});

test('what a check offers: each change once, under names that stay apart, without those already made', () => {
  const other = { kind: 'block', name: 'shop.exe', path: 'D:\\Shop\\shop.exe' };
  const result = { findings: [{ fixes: [ONE_OF_EACH[0]] }, {}, { fixes: [ONE_OF_EACH[0], other, { kind: 'nothing' }] }] };
  assert.deepStrictEqual(offered(result).map((o) => [o.id, o.plan.fix.path]), [['block:shop.exe', ONE_OF_EACH[0].path], ['block:shop.exe (2)', other.path]]);
  assert.deepStrictEqual(offered(result, [{ fix: ONE_OF_EACH[0] }]).map((o) => o.plan.fix.path), [other.path]);
  assert.deepStrictEqual(offered(null), []);
});

test('a change is made, checked, kept for the undo, and put back', async () => {
  const w = windows();
  const fixes = store(w);
  const res = await fixes.carryOut(plan(ONE_OF_EACH[0]));
  assert.match(res.text, /^Done and checked: Block shop\.exe/);
  assert.deepStrictEqual(new Fixes(fixes.file, w).applied().map((a) => a.fix), [ONE_OF_EACH[0]]); // also after a restart
  const back = await fixes.carryOut(plan(ONE_OF_EACH[0], true));
  assert.strictEqual(back.ok, true);
  assert.deepStrictEqual(fixes.applied(), []);
  assert.strictEqual(w.done.size, 0);
});

test('only what Windows says afterwards counts', async () => {
  const refused = store(windows(() => 'refused'));
  const no = await refused.carryOut(plan({ kind: 'guest' }));
  assert.deepStrictEqual([no.ok, no.text], [false, 'Nothing was changed: Windows did not get your permission.']);
  assert.deepStrictEqual(refused.applied(), []);
  const failed = store(windows(() => 'exit 1'));
  const bad = await failed.carryOut(plan({ kind: 'guest' }));
  assert.deepStrictEqual([bad.ok, /did not accept it/.test(bad.text), failed.applied().length], [false, true, 0]);
  // "worked", but it does not show: not called done, and not called unchanged either, so the undo stays
  const ignored = store(windows(() => 'exit 0'));
  const odd = await ignored.carryOut(plan({ kind: 'guest' }));
  assert.deepStrictEqual([odd.ok, /does not show/.test(odd.text), ignored.applied().length], [false, true, 1]);
  // no exit code came back, yet the change is there
  assert.strictEqual((await store(windows((p, done) => { done.add(p.done); return ''; })).carryOut(plan({ kind: 'guest' }))).ok, true);
  // Windows does not say: never called done, and the undo stays at hand
  const w = windows();
  let looks = 0;
  const unknown = store({ ...w, look: async () => (looks++ ? null : false) });
  assert.strictEqual((await unknown.carryOut(plan({ kind: 'guest' }))).ok, false);
  assert.strictEqual(unknown.applied().length, 1);
});

test('an undo that Windows refuses stays in the list; one that is no longer needed leaves it', async () => {
  let allow = true;
  const w = windows((p, done) => { if (!allow) return 'refused'; if (p.undo) done.delete(p.done); else done.add(p.done); return 'exit 0'; });
  const fixes = store(w);
  await fixes.carryOut(plan({ kind: 'remote-desktop' }));
  allow = false;
  assert.strictEqual((await fixes.carryOut(plan({ kind: 'remote-desktop' }, true))).ok, false);
  assert.strictEqual(fixes.applied().length, 1);
  w.done.clear(); // put back by hand in Settings
  assert.match((await fixes.carryOut(plan({ kind: 'remote-desktop' }, true))).text, /already put back/);
  assert.strictEqual(fixes.applied().length, 0);
});

test('what was already so is not claimed as a change, so the undo cannot open something the user closed', async () => {
  const w = windows();
  const p = plan({ kind: 'remote-desktop' });
  w.done.add(p.done);
  const fixes = store(w);
  assert.match((await fixes.carryOut(p)).text, /already so/);
  assert.deepStrictEqual([w.ran.length, fixes.applied().length], [0, 0]);
});

test('one at a time, and a file that was tampered with brings nothing in', async () => {
  let release;
  const fixes = store(windows((p, done) => new Promise((resolve) => { release = () => { done.add(p.done); resolve('exit 0'); }; })));
  const first = fixes.carryOut(plan({ kind: 'guest' }));
  while (!release) await new Promise((r) => setImmediate(r));
  assert.match((await fixes.carryOut(plan({ kind: 'remote-desktop' }))).text, /Another change/);
  release();
  assert.strictEqual((await first).ok, true);
  fs.writeFileSync(fixes.file, JSON.stringify([{ fix: { kind: 'service', service: 'WinDefend', start: 'Manual' } }, { fix: { kind: 'guest' } }, null]));
  assert.deepStrictEqual(fixes.applied().map((a) => a.fix.kind), ['guest']);
  fs.writeFileSync(fixes.file, 'not json');
  assert.deepStrictEqual(fixes.applied(), []);
});
