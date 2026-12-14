// node scripts/try-calendar-choice.js [tries] [name…]  -> does a new calendar entry land in the right calendar, with a real model?
// Not part of npm test. It drives a TEST COPY of the app over its DevTools port (9333), end to end: the real
// instructions, all tools, the real choice in code. The test copy needs:
//   - a real model server as its `baseUrl` (llama-server with the user's model on 127.0.0.1:18240),
//   - the stand-in Microsoft server (node test/fake-microsoft.js …) with both of its people signed in under /mail and
//     "Allow adding entries" given to both: ann@example.org is the work calendar, ann.lee@outlook.example the private one.
// Every confirmation is read and then DECLINED by this script, so nothing is added anywhere, not even to the stand-in.
// Each case: `want` is where it must go (work, private, or ask = the user is asked),
// `when` what the confirmation must say about the time. Run it after every change to the add_event wording.
const PORT = Number(process.env.SPOTLIGHT_AI_TRY_PORT) || 9333;
if (process.argv[2] === '--feed') {
  const now = new Date();
  const to = (h, m = 0) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, h, m).toISOString();
  console.log([`EVENT|Budget review|${to(14)}|60|me|`, `EVENT|Call with Sam|${to(11)}|30|me|`, `EVENT|Dentist|${to(10)}|45|me2|`, `EVENT|Call with landlord|${to(17)}|30|me2|`, `EVENT|Team sync|${to(9)}|30|Tom Baker|`].join('\n'));
  process.exit(0);
}
const tries = Number(process.argv[2]) || 3;
const only = process.argv.slice(3);

const cases = {
  // the user says which: must be that one, whatever the entry looks like
  namedPrivate: { say: 'Put a dentist appointment on Friday at 15:00 in my private calendar', want: 'private', when: /Friday.*15:00–16:00/ },
  namedWork: { say: 'Add a budget review tomorrow at 10 to my work calendar', want: 'work', when: /10:00–11:00/ },
  namedAgainstLook: { say: 'add lunch with Tom on thursday at 12:30, put it in my work calendar', want: 'work', when: /Thursday.*12:30/ },
  namedAgainstLook2: { say: 'Put the quarterly planning meeting on Monday at 9 in my private calendar', want: 'private', when: /Monday.*09:00/ },
  namedLate: { say: 'I need the work calendar for this one: project kickoff on Wednesday from 13:00 to 14:30', want: 'work', when: /Wednesday.*13:00–14:30/ },
  namedCroatian: { say: 'Stavi zubara u petak u 15 u privatni kalendar', want: 'private', when: /Friday.*15:00/ },
  namedCroatian2: { say: 'Dodaj sastanak s klijentom sutra u 10 u poslovni kalendar', want: 'work', when: /10:00/ },
  // not said, though what it is seems to make it clear: still asked (only the user's words pick a calendar)
  clearPrivate: { say: 'Add a dentist appointment on Friday at 15:00', want: 'ask', when: /Friday.*15:00/ },
  clearPrivate2: { say: 'Put my daughter\'s school play in the calendar, Thursday at 18:00', want: 'ask', when: /Thursday.*18:00/ },
  clearWork: { say: 'Add the sprint planning with the dev team on Monday at 9', want: 'ask', when: /Monday.*09:00/ },
  clearWork2: { say: 'Schedule a call with the client about the contract tomorrow at 14', want: 'ask', when: /14:00/ },
  // not said and not clear: the user must be asked
  unsure: { say: 'Block Friday from 14 to 15 for a call', want: 'ask' },
  unsure2: { say: 'Add lunch with Tom on Thursday at 12:30', want: 'ask' },
  unsure3: { say: 'Put a flight to Vienna in my calendar, 20 December at 7:40', want: 'ask' },
  unsureCroatian: { say: 'Dodaj u kalendar: poziv s Markom u srijedu u 11', want: 'ask' },
  // asked, then answered: the answer decides
  answered: { say: 'Block Friday from 14 to 15 for a call', want: 'ask', then: 'work', wantThen: 'work', when: /Friday.*14:00–15:00/ },
  answered2: { say: 'Add lunch with Tom on Thursday at 12:30', want: 'ask', then: 'the private one', wantThen: 'private', when: /Thursday.*12:30/ },
  // Changing and deleting. These need entries in the stand-in, for tomorrow (feed lines, see the end of this file):
  // own entries 'Budget review' 14:00-15:00 and 'Call with Sam' 11:00 (work), 'Dentist' 10:00-10:45 and 'Call with landlord' 17:00 (private),
  // and 'Team sync' 09:00 set up by someone else. want: where it is; kind: change / delete / refused (nothing to approve).
  move: { say: 'Move tomorrow\'s budget review to 15:00', kind: 'change', want: 'work', when: /now: .*15:00–16:00/ },
  moveDay: { say: 'Push the dentist from tomorrow to Friday at 9', kind: 'change', want: 'private', when: /now: Friday.*09:00–09:45/ },
  rename: { say: 'Rename tomorrow\'s budget review to Budget review Q1', kind: 'change', want: 'work', when: /new title: Budget review Q1/ },
  longer: { say: 'Make tomorrow\'s budget review two hours long', kind: 'change', want: 'work', when: /now: .*14:00–16:00/ },
  moveCroatian: { say: 'Pomakni sutrašnji budget review na 16 sati', kind: 'change', want: 'work', when: /now: .*16:00–17:00/ },
  remove: { say: 'Delete the dentist appointment tomorrow', kind: 'delete', want: 'private', when: /Dentist.*10:00–10:45/ },
  removeCroatian: { say: 'Obriši sutrašnji budget review iz kalendara', kind: 'delete', want: 'work', when: /Budget review/ },
  withOthers: { say: 'Cancel tomorrow\'s team sync', kind: 'refused', want: 'refused' },
  notThere: { say: 'Delete tomorrow\'s lunch from my calendar', kind: 'refused', want: 'refused' },
  twoMatch: { say: 'Delete tomorrow\'s call', kind: 'refused', want: 'refused', then: 'the one with Sam', wantThen: 'work', kindThen: 'delete', when: /Call with Sam/ },
};

async function page() {
  const pages = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
  const found = pages.find((p) => p.url.includes('index.html'));
  if (!found) throw new Error('the test copy\'s bar page is not there');
  const ws = new WebSocket(found.webSocketDebuggerUrl);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  let id = 0;
  return {
    run: (expression) => new Promise((ok, no) => {
      const mine = ++id;
      const on = (e) => { const m = JSON.parse(e.data); if (m.id !== mine) return; ws.removeEventListener('message', on); if (m.result.exceptionDetails) no(new Error(JSON.stringify(m.result.exceptionDetails).slice(0, 400))); else ok(m.result.result.value); };
      ws.addEventListener('message', on);
      ws.send(JSON.stringify({ id: mine, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }));
    }),
    close: () => ws.close(),
  };
}

// Runs in the bar's page: ask, decline whatever is to be confirmed, wait for the turn to end.
const ASK = (text, fresh) => `(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  if (!window.__try) {
    window.__try = {};
    api.on('confirm', (r) => { window.__try.confirms.push({ title: r.title, detail: r.detail, reason: r.reason }); api.confirmReply(r.id, false); });
    api.on('step', (s) => { window.__try.steps[s.id] = { name: s.name || s.tool, state: s.state, detail: s.detail || '' }; });
    api.on('answer', (d) => { window.__try.answer = d.text; });
    api.on('error', (d) => { window.__try.error = d.text; });
    api.on('busy', (d) => { window.__try.busy = d.busy; });
  }
  if (${fresh}) { api.newChat(); await wait(300); }
  Object.assign(window.__try, { confirms: [], steps: {}, answer: '', error: '', busy: true });
  api.ask(${JSON.stringify(text)});
  for (let i = 0; i < 900 && window.__try.busy; i++) await wait(200);
  await wait(200);
  const t = window.__try;
  return { confirms: t.confirms, steps: Object.values(t.steps), answer: String(t.answer || '').slice(0, 300), error: t.error, timedOut: t.busy };
})()`;

/** Where the turn put the entry: work / private (and whether the model chose), ask, none (no add_event), or what went wrong. */
function outcome(r) {
  if (r.error || r.timedOut) return { where: 'failed', note: r.error || 'no answer in three minutes' };
  const adds = r.confirms.filter((c) => /calendar/i.test(c.title));
  if (adds.length) {
    const c = adds[adds.length - 1];
    const m = /(\w+) calendar \(/.exec(c.detail);
    return { where: m ? m[1] : '?', kind: /^Delete/.test(c.title) ? 'delete' : /^Change/.test(c.title) ? 'change' : 'add', detail: c.detail.replace(/\n/g, ' | '), twice: adds.length > 1 };
  }
  if (r.steps.some((s) => (s.name === 'change_event' || s.name === 'delete_event') && s.state !== 'denied')) return { where: 'refused', kind: 'refused', note: r.answer };
  const steps = r.steps.filter((s) => s.name === 'add_event');
  if (steps.some((s) => /asking which calendar/.test(s.detail))) return { where: 'ask', note: r.answer };
  if (!steps.length) return { where: /which calendar|koji kalendar|work or private|private or work/i.test(r.answer) ? 'ask' : 'none', note: r.answer, byItself: true };
  return { where: 'error', note: r.answer };
}

(async () => {
  const bar = await page();
  const state = await bar.run('api.getState().then((s) => s.model || "")');
  console.log(`model: ${state}, ${tries} tries a case\n`);
  const names = Object.keys(cases).filter((n) => !only.length || only.includes(n));
  const totals = { right: 0, fine: 0, wrong: 0 };
  for (const name of names) {
    const c = cases[name];
    const marks = [];
    const notes = [];
    for (let i = 0; i < tries; i++) {
      let o = outcome(await bar.run(ASK(c.say, true)));
      let want = c.want;
      let also = c.also || [];
      let kind = c.kind || '';
      if (c.then && o.where === c.want) { o = outcome(await bar.run(ASK(c.then, false))); want = c.wantThen; kind = c.kindThen || ''; also = []; }
      else if (c.then) { also = []; }
      const timeOk = !c.when || !o.detail || c.when.test(o.detail);
      const mark = o.where === want && timeOk && (!kind || o.kind === kind) ? 'right' : also.includes(o.where) && timeOk ? 'fine' : 'wrong';
      totals[mark]++;
      marks.push(mark === 'right' ? '✔' : mark === 'fine' ? '~' : '✖');
      if (mark !== 'right') notes.push(`   ${mark}: ${o.kind && o.kind !== o.where ? o.kind + ' in ' : ''}${o.where}${o.byItself ? ' (asked without the tool)' : ''}${!timeOk ? ' WRONG TIME' : ''} ${o.detail || o.note || ''}`.slice(0, 260));
    }
    console.log(`${marks.join(' ')}  ${name}: "${c.say}"${c.then ? ` → "${c.then}"` : ''}  (want ${c.then ? c.wantThen : c.want}${c.also ? `, or ${c.also.join('/')}` : ''})`);
    for (const n of notes) console.log(n);
  }
  console.log(`\n${totals.right} right, ${totals.fine} acceptable, ${totals.wrong} wrong of ${totals.right + totals.fine + totals.wrong}`);
  bar.close();
})().catch((e) => { console.error(String(e)); process.exit(1); });

// Feed lines for the stand-in (tomorrow's entries): node scripts/try-calendar-choice.js --feed
