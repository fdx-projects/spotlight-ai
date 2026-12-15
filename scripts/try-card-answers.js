// node scripts/try-card-answers.js [tries] [name…]  -> what typed into a mail card changes on the task list, with a real model.
// Not part of npm test: it needs a model server on 127.0.0.1:18240 (or SPOTLIGHT_AI_TRY_URL; SPOTLIGHT_AI_TRY_KEY if it asks for one).
// It runs the same steps as the card in main.js: the check-in reading, and only when that reports something is it applied;
// otherwise the text is a question about the mail (a draft, a reply) and the list must stay as it was. Run it after any change
// to CHECKIN_PROMPT or to what counts as reporting something (parseCheckIn's `says`).
const fs = require('fs');
const os = require('os');
const path = require('path');
const P = path.join(__dirname, '..', 'src') + '/';
const bg = require(P + 'background.js');
const tl = require(P + 'tasks.js');
require(P + 'lang').use(['en', 'hr']);
const KEY = process.env.SPOTLIGHT_AI_TRY_KEY || '';
const server = { ensureModel: async () => {}, settings: () => ({ baseUrl: process.env.SPOTLIGHT_AI_TRY_URL || 'http://127.0.0.1:18240/v1', model: 'x', idleSeconds: 0, builtIn: true }), headers: () => ({ 'content-type': 'application/json', ...(KEY ? { authorization: `Bearer ${KEY}` } : {}) }) };
const NOW = new Date(2026, 11, 15, 10, 0); // Tuesday 15 December 2026

// day: the day the check-in must move to (YYYY-MM-DD); none: nothing on the list may change; done: ticked off; removed: off the list; open: still to do
const answers = {
  sendFriday: { said: 'Ill send by friday', day: '2026-12-18' },
  doThursday: { said: "I'll do it on Thursday", day: '2026-12-17' },
  getMonday: { said: 'will get to it monday', day: '2026-12-21' },
  readyWednesday: { said: "I'll have the estimate ready by Wednesday", day: '2026-12-16' },
  croatianReady: { said: 'bit će gotovo do srijede', day: '2026-12-16' },
  croatianFriday: { said: 'poslat ću to u petak', day: '2026-12-18' },
  remindTomorrow: { said: 'remind me about it tomorrow', day: '2026-12-16' },
  draftFriday: { said: "draft a reply saying I'll send it by Friday", none: true },
  tellFriday: { said: 'tell them Friday works for me', none: true },
  writeBack: { said: 'write back that I can do Thursday', none: true },
  replyMonday: { said: 'can you reply that the estimate comes Monday?', none: true },
  croatianDraft: { said: 'napiši odgovor da ću poslati u petak', none: true },
  question: { said: 'what exactly do they need by Friday?', none: true },
  // the older kinds of answer, so a change for the ones above is seen to leave them alone
  done: { said: 'already sent it, done', done: true },
  doneCroatian: { said: 'to je gotovo', done: true },
  doneTell: { said: "it's done, I'll call her about it on Friday", done: true },
  sentMonday: { said: 'I sent it on Monday', done: true },
  notDone: { said: 'nije još gotovo', open: true },
  remove: { said: 'remove that task, it is not mine', removed: true },
  removeCroatian: { said: 'makni to s liste', removed: true },
  notYet: { said: 'not yet, ask me tomorrow at 9', day: '2026-12-16' },
  thanksDraft: { said: 'done, and draft a short thank-you to Ana', done: true },
};

(async () => {
  const tries = Number(process.argv[2]) || 3;
  const only = process.argv.slice(3);
  let bad = 0, runs = 0;
  for (const [name, a] of Object.entries(answers)) {
    if (only.length && !only.includes(name)) continue;
    const marks = [];
    let shown = '';
    for (let i = 0; i < tries; i++) {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spot-card-'));
      const tasks = new tl.Tasks({ file: path.join(dir, 'tasks.json') });
      const task = tasks.add({ text: 'Give an estimate on when the project will be done.', from: 'Ana Kralj', subject: 'Checking in on project status', source: 'mail:x', received: new Date(2026, 11, 14, 22, 0) });
      const before = tasks.get(task.id).check;
      let raw = '';
      try { raw = await bg.plainChat(server, tl.checkInMessages([tasks.get(task.id)], [], a.said, NOW), { maxTokens: 500, format: tl.CHECKIN_FORMAT }); } catch (e) { raw = 'ERROR ' + e.message; }
      const parsed = tl.parseCheckIn(raw, [task.id], a.said, NOW);
      const lines = parsed.says ? tl.applyCheckIn(tasks, [task.id], parsed, NOW, a.said) : [];
      const after = tasks.get(task.id);
      const day = after && after.check ? after.check.slice(0, 10) : '';
      const localDay = after && after.check ? new Date(after.check).toLocaleDateString('sv-SE') : '';
      const ok = a.removed ? !after : a.open ? !!(after && !after.done) : a.done ? !!(after && after.done) : a.none ? !parsed.says && after && !after.done && after.check === before : parsed.says && after && !after.done && localDay === a.day;
      runs++;
      if (!ok) bad++;
      marks.push(ok ? 'ok' : 'WRONG');
      if (!ok || i === 0) shown = `      ${parsed.says ? `applied: ${lines.join(' / ') || '(no lines)'} -> check ${localDay || day}` : 'question about the mail: nothing changed'}${parsed.updates.length ? ` | note "${parsed.updates[0].note}" again "${parsed.updates[0].again}"` : ''}`;
      fs.rmSync(dir, { recursive: true, force: true });
    }
    console.log(`${marks.every((m) => m === 'ok') ? 'ok  ' : 'BAD '} ${name.padEnd(16)} ${marks.join(' ')}  "${a.said}"\n${shown}`);
  }
  console.log(`\n${bad} wrong of ${runs}`);
})();
