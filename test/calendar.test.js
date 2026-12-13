'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { fakeMicrosoft } = require('./fake-microsoft');

const CLIENT = '11111111-2222-3333-4444-555555555555';
const MIN = 60000;

async function signedIn() {
  const ms = await fakeMicrosoft({ clientId: CLIENT });
  process.env.SPOTLIGHT_AI_MS_LOGIN_URL = ms.loginUrl;
  process.env.SPOTLIGHT_AI_GRAPH_URL = ms.graphUrl;
  const { signIn } = require('../src/msgraph');
  const got = await signIn({ clientId: CLIENT, openUrl: (url) => fetch(url).then((r) => r.text()) });
  return { ms, account: { id: 'g1', address: got.address, token: got.refreshToken } };
}

function watchFor(account, o = {}) {
  const { CalendarWatch } = require('../src/calendar');
  const due = [];
  const log = [];
  const watch = new CalendarWatch({
    clientId: () => CLIENT, accounts: () => [account], token: (a) => a.token, saveToken: (a, t) => { a.token = t; },
    onDue: (card, event) => due.push({ card, event }), log: (line) => log.push(line), ...o,
  });
  return { watch, due, log };
}

test('which calendar entries get a card, and when', () => {
  const { readEvent, whyNoCard, leadMinutes, cardFor, lineFor } = require('../src/calendar');
  const me = { address: 'ann@example.org' };
  const raw = (o = {}) => ({
    id: 'e1', subject: 'Budget review', start: { dateTime: '2026-12-14T10:00:00.0000000' }, end: { dateTime: '2026-12-14T11:00:00.0000000' },
    organizer: { emailAddress: { name: 'Tom Baker', address: 'tom@example.org' } },
    attendees: [{ emailAddress: { name: 'Ann Lee', address: 'ANN@example.org' } }, { emailAddress: { name: 'Mia Novak', address: 'mia@example.org' } }],
    isOnlineMeeting: true, location: { displayName: 'Room 2' }, bodyPreview: 'Bring the cost sheet.', responseStatus: { response: 'accepted' }, ...o,
  });
  const event = readEvent(raw(), me);
  assert.strictEqual(event.start, Date.UTC(2026, 11, 14, 10));
  assert.deepStrictEqual(event.others, ['Mia Novak']); // the user is not their own company
  assert.strictEqual(whyNoCard(event), '');
  assert.match(whyNoCard(readEvent(raw({ isCancelled: true }), me)), /cancelled/);
  assert.match(whyNoCard(readEvent(raw({ isAllDay: true }), me)), /all-day/);
  assert.match(whyNoCard(readEvent(raw({ responseStatus: { response: 'declined' } }), me)), /declined/);
  assert.match(whyNoCard(readEvent(raw({ showAs: 'free' }), me)), /free/);
  const alone = readEvent(raw({ attendees: [], isOnlineMeeting: false, organizer: { emailAddress: { name: 'Ann Lee', address: 'ann@example.org' } } }), me);
  assert.match(whyNoCard(alone), /not a meeting/); // a block in the user's own calendar
  assert.strictEqual(whyNoCard(alone, 'all'), '');
  assert.match(whyNoCard(event, 'off'), /off/);

  assert.strictEqual(leadMinutes(event), 10);
  assert.strictEqual(leadMinutes(readEvent(raw({ isReminderOn: true, reminderMinutesBeforeStart: 15 }), me)), 15);
  assert.strictEqual(leadMinutes(readEvent(raw({ isReminderOn: true, reminderMinutesBeforeStart: 1440 }), me)), 60); // "a day before" is not a corner card
  assert.strictEqual(leadMinutes(readEvent(raw({ isReminderOn: true, reminderMinutesBeforeStart: 0 }), me), 5), 5);

  const card = cardFor(event, event.start - 10 * MIN);
  assert.strictEqual(card.source, 'Calendar');
  assert.strictEqual(card.title, 'Budget review');
  assert.strictEqual(card.from, 'Tom Baker');
  assert.match(card.summary, /^Starts in 10 minutes, at \d\d:\d\d \(until \d\d:\d\d\) · Room 2 · with Tom Baker, Mia Novak\.$/);
  assert.match(card.text, /Bring the cost sheet/);
  assert.match(cardFor(event, event.start + 2 * MIN).summary, /^Started at/);
  assert.match(lineFor(event, event.start - MIN), /Budget review \| Room 2 \| with Tom Baker, Mia Novak$/);
  assert.match(lineFor(readEvent(raw({ isCancelled: true }), me), event.start - MIN), /\(cancelled\)$/);
});

test('a meeting gets one card when its time comes; other entries get none', async () => {
  const { ms, account } = await signedIn();
  const stateFile = path.join(os.tmpdir(), `spot-cal-${process.pid}-${Date.now()}.json`);
  let now = Date.now();
  try {
    ms.addEvent({ subject: 'Budget review', start: now + 30 * MIN, with: [{ name: 'Mia Novak', address: 'mia@example.org' }], text: 'Bring the cost sheet.' });
    ms.addEvent({ subject: 'Focus time', start: now + 30 * MIN, organizer: { name: 'Ann Lee', address: 'ann@example.org' } }); // the user's own block
    ms.addEvent({ subject: 'Stand-up', start: now + 45 * MIN, online: true, reminder: 15 });
    ms.addEvent({ subject: 'Next week', start: now + 6 * 24 * 60 * MIN, online: true });
    const { watch, due, log } = watchFor(account, { stateFile, now: () => now });
    await watch.fetch();
    watch.check();
    assert.strictEqual(due.length, 0); // half an hour away: too early
    now += 21 * MIN; // 9 minutes before the first two
    watch.check();
    assert.deepStrictEqual(due.map((d) => d.card.title), ['Budget review']);
    assert.match(due[0].card.summary, /^Starts in 9 minutes/);
    assert.ok(log.some((l) => /no card for "Focus time" \(not a meeting/.test(l)));
    watch.check();
    assert.strictEqual(due.length, 1); // not twice
    now += 10 * MIN; // 14 minutes before the stand-up, whose own reminder says 15
    watch.check();
    assert.deepStrictEqual(due.map((d) => d.card.title), ['Budget review', 'Stand-up']);

    // after a restart nothing is shown again
    const again = watchFor(account, { stateFile, now: () => now });
    await again.watch.fetch();
    again.watch.check();
    assert.strictEqual(again.due.length, 0);

    // the model's tool: a range across accounts
    const week = await watch.list(now, now + 7 * 24 * 60 * MIN);
    assert.deepStrictEqual(week.events.map((e) => e.title).sort(), ['Budget review', 'Focus time', 'Next week', 'Stand-up']); // one that has begun and still runs counts
    assert.deepStrictEqual(week.problems, []);

    // everything asked was a read
    assert.ok(ms.calls.every((c) => /^(GET|POST \/login\/token)/.test(c)));
    assert.ok(ms.calls.some((c) => c === 'GET /graph/me/calendarView'));
  } finally {
    fs.rmSync(stateFile, { force: true });
    await ms.close();
  }
});

test('a sign-in without the calendar is said once, and the mode "off" asks nothing', async () => {
  const { ms, account } = await signedIn();
  try {
    ms.state.noCalendar = true;
    const { watch, due, log } = watchFor(account);
    await watch.fetch();
    await watch.fetch();
    assert.strictEqual(log.filter((l) => /does not include the calendar/.test(l)).length, 1);
    assert.strictEqual(due.length, 0);
    const listed = await watch.list(Date.now(), Date.now() + MIN);
    assert.strictEqual(listed.events.length, 0);
    assert.strictEqual(listed.problems.length, 1);

    ms.state.noCalendar = false;
    const before = ms.calls.length;
    const off = watchFor(account, { mode: () => 'off' });
    await off.watch.fetch();
    off.watch.check();
    assert.strictEqual(ms.calls.length, before);
  } finally {
    await ms.close();
  }
});

test('mail and calendar starting at the same moment share one renewal of the sign-in', async () => {
  const { ms, account } = await signedIn();
  try {
    const { tokenSource, GraphWatch } = require('../src/msgraph');
    const { CalendarWatch } = require('../src/calendar');
    const access = tokenSource({ clientId: () => CLIENT, token: (a) => a.token, saveToken: (a, t) => { a.token = t; } });
    const log = [];
    const stateFile = path.join(os.tmpdir(), `spot-cal-mail-${process.pid}-${Date.now()}.json`);
    const mail = new GraphWatch({ clientId: () => CLIENT, accounts: () => [account], access, stateFile, onMail: () => {}, whyNoCard: () => '', log: (l) => log.push(l), everyMs: 3600000 });
    const calendar = new CalendarWatch({ clientId: () => CLIENT, accounts: () => [account], access, onDue: () => {}, log: (l) => log.push(l) });
    mail.refresh();
    await calendar.fetch();
    await new Promise((r) => setTimeout(r, 150));
    mail.stop();
    fs.rmSync(stateFile, { force: true });
    assert.strictEqual(ms.calls.filter((c) => c === 'POST /login/token').length, 2); // the sign-in itself and one renewal, not two
    assert.ok(log.some((l) => /connected \(Microsoft\)/.test(l)), log.join(' | '));
    assert.ok(log.some((l) => /calendar: .* read/.test(l)), log.join(' | '));
    assert.ok(!log.some((l) => /expired|revoked|sign-in/.test(l)), log.join(' | '));
  } finally {
    await ms.close();
  }
});

test('each account has its own choice of calendar cards', async () => {
  const { ms, account } = await signedIn();
  try {
    const now = Date.now();
    ms.addEvent({ subject: 'Focus time', start: now + 5 * MIN, organizer: { name: 'Ann Lee', address: 'ann@example.org' } });
    const second = { id: 'g2', address: account.address, token: account.token };
    const choice = { g1: 'meetings', g2: 'all' };
    const { tokenSource } = require('../src/msgraph');
    const access = tokenSource({ clientId: () => CLIENT, token: () => account.token, saveToken: (a, t) => { account.token = t; } });
    const { CalendarWatch } = require('../src/calendar');
    const due = [];
    const watch = new CalendarWatch({ clientId: () => CLIENT, accounts: () => [account, second], access, mode: (a) => choice[a.id], onDue: (card, event) => due.push(event.account + ' ' + card.title) });
    await watch.fetch();
    watch.check();
    assert.strictEqual(due.length, 1); // the user's own block: a card only from the account set to every entry
    choice.g2 = 'off';
    const before = ms.calls.length;
    await watch.fetch();
    assert.strictEqual(ms.calls.filter((x) => x === 'GET /graph/me/calendarView').length - ms.calls.slice(0, before).filter((x) => x === 'GET /graph/me/calendarView').length, 1); // only the account that is on is read
  } finally {
    await ms.close();
  }
});

test('the unread mail of a Microsoft inbox is listed for the model, newest first', async () => {
  const { ms, account } = await signedIn();
  try {
    const { GraphWatch } = require('../src/msgraph');
    const watch = new GraphWatch({ clientId: () => CLIENT, accounts: () => [account], token: (a) => a.token, saveToken: (a, t) => { a.token = t; }, stateFile: path.join(os.tmpdir(), `spot-unread-${process.pid}.json`), onMail: () => {}, whyNoCard: () => '' });
    ms.add({ from: 'Ann Lee', subject: 'Figures by Friday', text: 'Please send the totals.', at: '2026-12-13T09:00:00Z' });
    ms.add({ from: 'Old Friend', subject: 'Read long ago', isRead: true, at: '2026-12-13T10:00:00Z' });
    ms.add({ from: 'Tom Baker', subject: 'Lunch', text: 'Wednesday at 12:30?', at: '2026-12-13T11:00:00Z' });
    const [box] = await watch.unread();
    assert.deepStrictEqual(box.mails.map((x) => `${x.from}: ${x.subject}`), ['Tom Baker: Lunch', 'Ann Lee: Figures by Friday']);
    assert.match(box.mails[1].text, /Please send the totals/);
    assert.ok(ms.calls.every((x) => /^(GET|POST \/login\/token)/.test(x)));
    ms.state.revoked = true;
    const [failed] = await new GraphWatch({ clientId: () => CLIENT, accounts: () => [account], token: () => 'gone', saveToken: () => {}, stateFile: path.join(os.tmpdir(), 'x.json'), onMail: () => {}, whyNoCard: () => '' }).unread();
    assert.ok(failed.error);
    assert.deepStrictEqual(failed.mails, []);
  } finally {
    await ms.close();
  }
});
