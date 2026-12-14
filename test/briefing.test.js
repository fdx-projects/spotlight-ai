'use strict';
// The day's card and the list of past cards.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const briefing = require('../src/briefing');
const { CardHistory } = require('../src/cardhistory');

const at = (h, m = 0, day = 14) => new Date(2026, 11, day, h, m, 0);

test('the day\'s card comes once a day, from the set time on, for five hours', () => {
  assert.strictEqual(briefing.due('08:00', '', at(7, 59)), false);
  assert.strictEqual(briefing.due('08:00', '', at(8, 0)), true);
  assert.strictEqual(briefing.due('08:00', '', at(12, 59)), true); // the PC was switched on late
  assert.strictEqual(briefing.due('08:00', '', at(13, 0)), false); // too late to be the morning's card
  assert.strictEqual(briefing.due('08:00', '2026-12-14', at(9, 0)), false); // shown today
  assert.strictEqual(briefing.due('08:00', '2026-12-13', at(9, 0)), true);
  for (const off of ['', 'off', undefined, null, '25:00', '8']) assert.strictEqual(briefing.due(off, '', at(9, 0)), false, String(off));
  assert.strictEqual(briefing.timeOf('7.30'), 450);
});

test('the day\'s card is made of the facts: calendar, tasks due, today\'s reminders, unread mail', () => {
  const now = at(8, 0);
  const card = briefing.card({
    now,
    events: [
      { title: 'Stand-up', start: at(9, 0).getTime(), end: at(9, 30).getTime(), online: true, others: ['Tom Baker'], organizer: 'Tom Baker', text: 'Bring the figures.' },
      { title: 'Review', start: at(14, 0).getTime(), end: at(15, 0).getTime(), place: 'Room 2', others: [] },
      { title: 'Called off', start: at(16, 0).getTime(), end: at(17, 0).getTime(), cancelled: true, others: [] },
      { title: 'Not going', start: at(17, 0).getTime(), end: at(18, 0).getTime(), response: 'declined', others: [] },
    ],
    tasks: [
      { id: 1, text: 'Send the totals', date: '2026-12-14', from: 'Ann Lee' },
      { id: 2, text: 'Sign the confirmation', date: '2026-12-11' },
      { id: 3, text: 'Book the room', date: '2026-12-20' },
      { id: 4, text: 'Tidy the shared folder' },
    ],
    dueText: (t) => (t.date === '2026-12-14' ? 'due today' : 'overdue'),
    reminders: [{ text: 'Call the bank', at: at(15, 0).getTime() }, { text: 'Weekly report', at: at(9, 0, 21).getTime(), repeat: 'weekly' }],
    boxes: [
      { account: 'me@example.org', more: 0, mails: [{ from: 'Tom Baker', subject: 'Lunch', text: 'Wednesday at 12:30?', date: at(7, 0) }, { from: 'Ann Lee', subject: 'Figures', text: 'Totals attached.', date: at(7, 30) }] },
      { account: 'work@example.org', error: 'not connected right now', mails: [] },
    ],
  });
  assert.deepStrictEqual([card.id, card.source, card.title, card.empty], ['briefing:2026-12-14', 'Today', 'Monday 14 December', false]);
  assert.strictEqual(card.summary, [
    'Calendar',
    '• 09:00–09:30  Stand-up · online',
    '• 14:00–15:00  Review · Room 2',
    '',
    'Tasks',
    '• Send the totals — due today (Ann Lee)',
    '• Sign the confirmation — overdue',
    '(2 more tasks on the list · /tasks)',
    '',
    'Reminders',
    '• 15:00  Call the bank',
    '',
    'Mail',
    '2 unread from the last 3 days:',
    '• Ann Lee — Figures',
    '• Tom Baker — Lunch',
    'work@example.org could not be read: not connected right now',
  ].join('\n'));
  assert.match(card.text, /Bring the figures/); // a follow-up question can draw on more than the card shows
  assert.match(card.text, /Wednesday at 12:30/);
  assert.doesNotMatch(card.summary, /Called off|Not going|Weekly report/);
});

test('the day\'s card leaves out what is not set up, and knows when it is empty', () => {
  const none = briefing.card({ now: at(8, 0) });
  assert.strictEqual(none.empty, true);
  assert.doesNotMatch(none.summary, /Calendar|Mail/);
  const quiet = briefing.card({ now: at(8, 0), events: [], boxes: [{ account: 'me@example.org', mails: [] }], tasks: [{ id: 1, text: 'Some day' }] });
  assert.strictEqual(quiet.empty, true); // nothing today: the card is not shown by itself
  assert.match(quiet.summary, /Nothing in the calendar today\./);
  assert.match(quiet.summary, /1 open task, none due today or tomorrow/);
  assert.match(quiet.summary, /No unread mail from people in the last 3 days\./);
  assert.match(quiet.text, /Open tasks:\n1\. Some day — no deadline/); // a question in the card can be answered: every open task is in what the model gets
  const many = briefing.card({ now: at(8, 0), boxes: [{ account: 'me@example.org', more: 3, mails: Array.from({ length: 7 }, (_, i) => ({ from: `Sender ${i}`, subject: `Subject ${i}`, date: at(7, i) })) }] });
  assert.match(many.summary, /More than 7 unread from the last 3 days:/);
  assert.match(many.summary, /\(2 more\)/);
  // newsletters and automatic notices are counted, not listed
  const mixed = briefing.card({ now: at(8, 0), boxes: [{ account: 'me@example.org', mails: [{ from: 'Ann Lee', subject: 'Figures', date: at(7, 0) }, { from: 'Shop', subject: 'New order 67', date: at(7, 5), auto: 'an automatic sender' }, { from: 'Shop', subject: 'New order 66', date: at(7, 4), auto: 'an automatic sender' }] }] });
  assert.match(mixed.summary, /1 unread from the last 3 days:\n• Ann Lee — Figures\n\(2 newsletter or automatic mails besides\)/);
  assert.doesNotMatch(mixed.summary, /New order/);
  const onlyAuto = briefing.card({ now: at(8, 0), boxes: [{ account: 'me@example.org', mails: [{ from: 'Shop', subject: 'New order 67', date: at(7, 5), auto: 'an automatic sender' }] }] });
  assert.strictEqual(onlyAuto.empty, true);
});

test('past cards are kept for a week, newest first, without the message\'s text on disk', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'spot-cards-')), 'cards.json');
  const now = Date.now();
  const first = new CardHistory({ file, max: 3 });
  first.start();
  first.add({ id: 'mail:1', source: 'Mail', from: 'Ann Lee', title: 'Figures', summary: 'Ann asks for the totals.', text: 'The whole mail, word for word.', to: 'me@example.org', taskIds: [4] }, now - 3000);
  first.add({ id: 'cal:1', source: 'Calendar', title: 'Review', summary: 'Starts in 10 minutes.' }, now - 2000);
  first.add({ id: 'mail:1', source: 'Mail', from: 'Ann Lee', title: 'Figures', summary: 'Ann asks for the totals.', text: 'The whole mail, word for word.' }, now - 1000); // shown twice: listed once
  assert.deepStrictEqual(first.list().map((e) => e.item.id), ['mail:1', 'cal:1']);
  assert.strictEqual(first.get('mail:1').item.text, 'The whole mail, word for word.'); // whole while the app runs
  assert.strictEqual(first.get('nothing'), null);
  assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /word for word|me@example\.org/);
  for (const n of [2, 3, 4]) first.add({ id: `cal:${n}`, title: `Entry ${n}`, summary: 's' }, now);
  assert.strictEqual(first.list().length, 3); // no more than it is set to keep
  // after a restart: the card's face is back, the message's text is not; old ones are gone
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  saved.push({ at: now - 8 * 86400000, item: { id: 'old', title: 'Long ago', summary: 's' } });
  fs.writeFileSync(file, JSON.stringify(saved));
  const second = new CardHistory({ file });
  second.start();
  assert.deepStrictEqual(second.list().map((e) => e.item.title), ['Entry 4', 'Entry 3', 'Entry 2']);
  assert.strictEqual(second.get('old'), null);
  const third = new CardHistory({ file: path.join(path.dirname(file), 'none.json') });
  third.start();
  assert.deepStrictEqual(third.list(), []);
});
