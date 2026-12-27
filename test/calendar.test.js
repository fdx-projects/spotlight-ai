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

test('an online meeting\'s card has a Join button; the address is checked first', () => {
  const { readEvent, cardFor } = require('../src/calendar');
  const { joinLink } = require('../src/ical');
  const me = { address: 'ann@example.org' };
  const raw = (o = {}) => ({ id: 'e2', subject: 'Weekly sync', start: { dateTime: '2026-12-14T10:00:00.0000000' }, end: { dateTime: '2026-12-14T10:30:00.0000000' }, organizer: { emailAddress: { name: 'Tom Baker', address: 'tom@example.org' } }, attendees: [], ...o });
  const teams = readEvent(raw({ isOnlineMeeting: true, onlineMeeting: { joinUrl: 'https://teams.microsoft.com/l/meetup-join/abc' } }), me);
  const card = cardFor(teams, teams.start - 5 * MIN);
  assert.deepStrictEqual([card.open, card.openLabel], ['https://teams.microsoft.com/l/meetup-join/abc', 'Join']);
  // a link in the place or the notes counts only on a known meeting service
  assert.strictEqual(readEvent(raw({ location: { displayName: 'https://us02web.zoom.us/j/123?pwd=x' } }), me).joinUrl, 'https://us02web.zoom.us/j/123?pwd=x');
  assert.strictEqual(readEvent(raw({ bodyPreview: 'Join: https://meet.google.com/abc-defg-hij.' }), me).joinUrl, 'https://meet.google.com/abc-defg-hij');
  assert.strictEqual(readEvent(raw({ bodyPreview: 'Slides: https://files.example.org/?zoom.us' }), me).joinUrl, '');
  assert.strictEqual(readEvent(raw({ onlineMeeting: { joinUrl: 'http://teams.microsoft.com/x' } }), me).joinUrl, ''); // https only
  const room = readEvent(raw({ location: { displayName: 'Room 2' } }), me);
  assert.strictEqual(cardFor(room, room.start).open, undefined);
  assert.strictEqual(joinLink('javascript:alert(1)'), '');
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

test('a search of a Microsoft inbox reads on until the list is full, and from before a day', async () => {
  const { ms, account } = await signedIn();
  try {
    const { GraphWatch } = require('../src/msgraph');
    const watch = new GraphWatch({ clientId: () => CLIENT, accounts: () => [account], token: (a) => a.token, saveToken: (a, t) => { a.token = t; }, stateFile: path.join(os.tmpdir(), `spot-far-${process.pid}.json`), onMail: () => {}, whyNoCard: () => '' });
    for (let back = 0; back < 20; back++) for (const kind of ['Gas', 'Power']) ms.add({ from: 'Utility', subject: `${kind} bill ${back}`, text: `Your bill is attached. ${'x'.repeat(300)} the end`, isRead: true, at: new Date(Date.UTC(2026, 11 - back, kind === 'Gas' ? 10 : 12, 9)).toISOString() });
    ms.state.pageSize = 12; // Microsoft gives a search in pages
    const [box] = await watch.search('bill');
    assert.deepStrictEqual([box.mails.length, box.mails[0].subject, box.mails[29].subject], [30, 'Power bill 0', 'Gas bill 14']);
    assert.ok(box.more > 0);
    assert.ok(!/the end/.test(box.mails[0].text)); // the list has the first lines only
    assert.match(await box.mails[0].body(), /the end$/);
    const [old] = await watch.search('bill', { before: new Date(Date.UTC(2025, 9, 1)) });
    assert.deepStrictEqual([old.mails.length, old.mails[0].subject, old.more], [10, 'Power bill 15', 0]);
    const [recent] = await watch.search('bill', { days: 36500 });
    assert.strictEqual(recent.mails.length, 30);
  } finally {
    await ms.close();
  }
});

test('old mail of a Microsoft inbox is found by its words, read or unread', async () => {
  const { ms, account } = await signedIn();
  try {
    const { GraphWatch } = require('../src/msgraph');
    const watch = new GraphWatch({ clientId: () => CLIENT, accounts: () => [account], token: (a) => a.token, saveToken: (a, t) => { a.token = t; }, stateFile: path.join(os.tmpdir(), `spot-search-${process.pid}.json`), onMail: () => {}, whyNoCard: () => '' });
    const ago = (days) => new Date(Date.now() - days * 86400000).toISOString();
    ms.add({ from: 'Ann Lee', address: 'ann@example.org', subject: 'Lease renewal', text: 'The new lease starts in March.', isRead: true, at: ago(40) });
    ms.add({ from: 'Tom Baker', subject: 'Lunch', text: 'Shall we talk about the lease over lunch?', isRead: true, at: ago(2) });
    ms.add({ from: 'Ann Lee', address: 'ann@example.org', subject: 'Figures', text: 'Totals attached.', at: ago(1) });
    const subjects = (boxes) => boxes[0].mails.map((x) => `${x.from}: ${x.subject}`);
    const found = await watch.search('lease');
    assert.deepStrictEqual(subjects(found), ['Tom Baker: Lunch', 'Ann Lee: Lease renewal']);
    assert.match(found[0].mails[1].text, /starts in March/);
    assert.deepStrictEqual(subjects(await watch.search('ann "lease" (zebra:')), []); // the search's own signs are taken out, the words stay: no mail has all three
    assert.deepStrictEqual(subjects(await watch.search('ann: "lease"')), ['Ann Lee: Lease renewal']);
    assert.deepStrictEqual(subjects(await watch.search('lease', { days: 7 })), ['Tom Baker: Lunch']);
    assert.strictEqual((await watch.search('lease', { most: 1 }))[0].more, 1);
    assert.ok(ms.calls.every((x) => /^(GET|POST \/login\/token)/.test(x)));
  } finally {
    await ms.close();
  }
});

test('which calendar an entry goes into: the one the user names, else they are asked', () => {
  const { chooseCalendar, namedIn, labelOf } = require('../src/calendar');
  const lang = require('../src/lang');
  lang.use(['en', 'hr', 'de']);
  const groups = lang.calendars();
  const work = { id: 'w', address: 'ann@company.example', write: true };
  const home = { id: 'p', address: 'ann.lee@outlook.example', write: true };
  const both = [work, home];
  assert.deepStrictEqual([labelOf(work), labelOf(home), labelOf({ address: 'x@y.example', label: ' Family! ' })], ['work', 'private', 'family']);
  const pick = (userText, said = '', accounts = both, earlier = '') => { const c = chooseCalendar({ accounts, said, userText, earlier, groups }); return c.account ? `${c.account.id}:${c.how}` : c.ask ? 'ask' : `error: ${c.error}`; };
  // said by the user: that one, whatever the model gave
  assert.strictEqual(pick('put the dentist on friday at 3 in my private calendar', 'work'), 'p:named');
  assert.strictEqual(pick('Add a review tomorrow at 10 to the work calendar'), 'w:named');
  assert.strictEqual(pick('stavi sastanak sutra u 10 u poslovni kalendar'), 'w:named');
  assert.strictEqual(pick('zubar u petak u 15, privatni kalendar', 'work'), 'p:named');
  assert.strictEqual(pick('Trag das Meeting morgen um 10 in meinen Arbeitskalender ein'), 'w:named');
  assert.strictEqual(pick('add it to ann.lee@outlook.example please'), 'p:named');
  // a short answer to "which calendar?"
  assert.strictEqual(pick('work'), 'w:named');
  assert.strictEqual(pick('the personal one', 'work'), 'p:named');
  // "work" as an ordinary word names no calendar
  assert.deepStrictEqual(namedIn('lunch with Tom after work on friday at one, add it to my calendar', both, groups), []);
  assert.strictEqual(pick('lunch with Tom after work on friday at one, add it to my calendar'), 'ask');
  assert.strictEqual(pick('block friday 14 to 15 for a call'), 'ask');
  assert.strictEqual(pick('put it in both my work calendar and my private calendar'), 'ask');
  // not said: the model's own choice is not taken, however sure it sounds
  assert.strictEqual(pick('dentist on friday at 3', 'private'), 'ask');
  assert.strictEqual(pick('dentist on friday at 3', 'personal calendar'), 'ask');
  assert.strictEqual(pick('dentist on friday at 3', 'my calendar'), 'ask');
  assert.strictEqual(pick('dentist on friday at 3', 'holidays'), 'ask');
  // said earlier in the conversation, and the model kept to it
  assert.strictEqual(pick('at 15:00', 'private', both, 'add a dentist appointment to my private calendar on friday'), 'p:named');
  // one calendar only: no question
  assert.strictEqual(pick('dentist on friday at 3', '', [home]), 'p:only');
  // a calendar that may only be read
  const readOnly = [work, { ...home, write: false }];
  assert.match(pick('put it in my private calendar', '', readOnly), /^error: The private calendar \(ann\.lee@outlook\.example\) is read-only/);
  assert.strictEqual(pick('dentist on friday at 3', '', readOnly), 'ask');
  assert.match(pick('dentist', '', [{ ...work, write: false }]), /^error: No calendar can be added to yet/);
  // a name of the user's own
  const named = [work, { ...home, label: 'family' }];
  assert.strictEqual(pick('add the school play on friday at 18 to the family calendar', '', named), 'p:named');
  assert.strictEqual(pick('add it to my private calendar', '', named), 'ask');
});

test('an entry\'s times come from the day and the clock times as said', () => {
  const { eventTimes, whenLine, eventBody } = require('../src/calendar');
  const day = new Date(2026, 11, 18);
  const hm = (t) => (t.error ? t.error : `${whenLine(t)}`);
  assert.strictEqual(hm(eventTimes({ day, start: '14:00', end: '15:30' })), 'Friday, 18 December 2026, 14:00–15:30');
  assert.strictEqual(hm(eventTimes({ day, start: '9' })), 'Friday, 18 December 2026, 09:00–10:00'); // an hour when no end is given
  assert.strictEqual(hm(eventTimes({ day, start: '3pm', minutes: 30 })), 'Friday, 18 December 2026, 15:00–15:30');
  assert.strictEqual(hm(eventTimes({ day, start: '22:00', end: '01:00' })), 'Friday, 18 December 2026, 22:00–01:00 the next day');
  assert.strictEqual(hm(eventTimes({ day, allDay: true })), 'Friday, 18 December 2026, all day');
  assert.match(hm(eventTimes({ day })), /start time is missing/);
  assert.match(hm(eventTimes({ day, start: 'afternoon' })), /is not a time/);
  assert.match(hm(eventTimes({ day: null, start: '10:00' })), /day is missing/);
  const body = eventBody({ title: ' Dentist ', ...eventTimes({ day, start: '14:00' }), place: 'Main Street 4', zone: 'Europe/Zagreb' });
  assert.deepStrictEqual(body, { subject: 'Dentist', start: { dateTime: '2026-12-18T14:00:00', timeZone: 'Europe/Zagreb' }, end: { dateTime: '2026-12-18T15:00:00', timeZone: 'Europe/Zagreb' }, isAllDay: false, location: { displayName: 'Main Street 4' } });
  assert.strictEqual(body.attendees, undefined); // nobody is ever invited
  const whole = eventBody({ title: 'Day off', ...eventTimes({ day, allDay: true }), zone: 'UTC' });
  assert.deepStrictEqual([whole.start.dateTime, whole.end.dateTime, whole.isAllDay], ['2026-12-18T00:00:00', '2026-12-19T00:00:00', true]);
});

test('an entry is added only to an account that was signed in for it', async () => {
  const ms = await fakeMicrosoft({ clientId: CLIENT, users: [{ address: 'ann@example.org', name: 'Ann Lee' }, { address: 'ann.lee@outlook.example', name: 'Ann Lee' }] });
  process.env.SPOTLIGHT_AI_MS_LOGIN_URL = ms.loginUrl;
  process.env.SPOTLIGHT_AI_GRAPH_URL = ms.graphUrl;
  const msgraph = require('../src/msgraph');
  const { CalendarWatch, eventTimes } = require('../src/calendar');
  const open = (url) => fetch(url).then((r) => r.text());
  const first = await msgraph.signIn({ clientId: CLIENT, openUrl: open });
  const second = await msgraph.signIn({ clientId: CLIENT, openUrl: open });
  assert.deepStrictEqual([first.address, second.address], ['ann@example.org', 'ann.lee@outlook.example']);
  const work = { id: 'w', address: first.address, token: first.refreshToken, write: false };
  const home = { id: 'p', address: second.address, token: second.refreshToken, write: false };
  const access = msgraph.tokenSource({ clientId: () => CLIENT, token: (a) => a.token, saveToken: (a, t) => { a.token = t; }, scopes: (a) => (a.write ? msgraph.SCOPES_WRITE : msgraph.SCOPES) });
  const watch = new CalendarWatch({ clientId: () => CLIENT, accounts: () => [work, home], access, onDue: () => {} });
  const entry = { title: 'Dentist', ...eventTimes({ day: new Date(2026, 11, 18), start: '14:00' }), place: 'Main Street 4' };
  // signed in to read only: Microsoft refuses, and the message says what to do
  await assert.rejects(watch.create(home, entry), /covers reading only\. Allow adding entries for it under \/mail/);
  assert.strictEqual(ms.created.length, 0);
  // the user allows it for the private account: the same account signs in again, asking for the calendar as well
  const again = await msgraph.signIn({ clientId: CLIENT, openUrl: open, scopes: msgraph.SCOPES_WRITE, hint: home.address });
  assert.strictEqual(again.address, home.address);
  home.token = again.refreshToken;
  home.write = true;
  access.forget(home.id);
  await watch.create(home, entry);
  assert.deepStrictEqual(ms.created.map((e) => [e.account, e.subject, e.start.dateTime, e.end.dateTime, e.location.displayName, e.attendees]), [['ann.lee@outlook.example', 'Dentist', '2026-12-18T14:00:00', '2026-12-18T15:00:00', 'Main Street 4', undefined]]);
  // the other account still cannot be written to, and its mail permission was not touched
  await assert.rejects(watch.create(work, entry), /covers reading only/);
  assert.strictEqual(ms.created.length, 1);
  assert.strictEqual(ms.calls.filter((c) => c.startsWith('POST /graph')).length, 3);
  await ms.close();
});

test('the entry a change means is found by its title words, and keeps what was not asked to change', () => {
  const { findEntries, movedTimes, whenLine, changeBody, timesOf } = require('../src/calendar');
  const at = (h, m = 0) => new Date(2026, 11, 15, h, m).getTime();
  const entry = (title, h, o = {}) => ({ event: { title, start: at(h), end: at(h + 1), allDay: false, ...o }, account: { id: 'w' } });
  const day = [entry('Budget review', 14), entry('Dentist', 10), entry('Dentist check-up for Mia', 16), entry('Zubar – kontrola', 18)];
  const titles = (which, time) => findEntries(day, which, time).map((e) => e.event.title);
  assert.deepStrictEqual(titles('budget review'), ['Budget review']);
  assert.deepStrictEqual(titles('the review'), ['Budget review']);
  assert.deepStrictEqual(titles('reviews'), ['Budget review']); // a plural still finds it
  assert.deepStrictEqual(titles('dentist'), ['Dentist', 'Dentist check-up for Mia']); // two: the user is asked
  assert.deepStrictEqual(titles('dentist', '16:00'), ['Dentist check-up for Mia']);
  assert.deepStrictEqual(titles('dentist check-up'), ['Dentist check-up for Mia']); // more words in common wins
  assert.deepStrictEqual(titles('zubar'), ['Zubar – kontrola']);
  assert.deepStrictEqual(titles('lunch'), []);
  assert.strictEqual(titles('').length, 4); // no words: everything that day, so a day with one entry needs none
  const review = day[0].event;
  const line = (o) => { const t = movedTimes(review, o); return t.error || whenLine(t); };
  assert.strictEqual(line({ start: '15:00' }), 'Tuesday, 15 December 2026, 15:00–16:00'); // same day, same length
  assert.strictEqual(line({ day: new Date(2026, 11, 18) }), 'Friday, 18 December 2026, 14:00–15:00'); // same time
  assert.strictEqual(line({ day: new Date(2026, 11, 18), start: '9', end: '11:30' }), 'Friday, 18 December 2026, 09:00–11:30');
  assert.strictEqual(line({ minutes: 30 }), 'Tuesday, 15 December 2026, 14:00–14:30');
  assert.match(line({ start: 'later' }), /is not a time/);
  const dayOff = { title: 'Day off', start: Date.UTC(2026, 11, 15), end: Date.UTC(2026, 11, 16), allDay: true };
  assert.strictEqual(whenLine(timesOf(dayOff)), 'Tuesday, 15 December 2026, all day');
  assert.strictEqual(whenLine(movedTimes(dayOff, { day: new Date(2026, 11, 18) })), 'Friday, 18 December 2026, all day');
  assert.deepStrictEqual(changeBody({ title: 'Budget review Q1' }), { subject: 'Budget review Q1' }); // only what changes is sent
  assert.deepStrictEqual(Object.keys(changeBody({ times: movedTimes(review, { start: '15:00' }), zone: 'UTC' })), ['start', 'end', 'isAllDay']);
});

test('an entry is changed and deleted only in an account that allows it', async () => {
  const ms = await fakeMicrosoft({ clientId: CLIENT });
  process.env.SPOTLIGHT_AI_MS_LOGIN_URL = ms.loginUrl;
  process.env.SPOTLIGHT_AI_GRAPH_URL = ms.graphUrl;
  const msgraph = require('../src/msgraph');
  const { CalendarWatch, movedTimes } = require('../src/calendar');
  const open = (url) => fetch(url).then((r) => r.text());
  const start = new Date(2026, 11, 15, 14, 0);
  ms.addEvent({ subject: 'Budget review', start, own: true });
  const account = { id: 'w', address: 'ann@example.org', token: (await msgraph.signIn({ clientId: CLIENT, openUrl: open })).refreshToken, write: false };
  const access = msgraph.tokenSource({ clientId: () => CLIENT, token: (a) => a.token, saveToken: (a, t) => { a.token = t; }, scopes: (a) => (a.write ? msgraph.SCOPES_WRITE : msgraph.SCOPES) });
  const watch = new CalendarWatch({ clientId: () => CLIENT, accounts: () => [account], access, onDue: () => {} });
  const dayStart = new Date(2026, 11, 15).getTime();
  const read = async () => (await watch.entries(dayStart, dayStart + 86400000)).entries;
  const [found] = await read();
  assert.deepStrictEqual([found.event.title, found.event.others, found.event.byMe, found.account.id], ['Budget review', [], true, 'w']);
  await assert.rejects(watch.alter(account, found.event.id, { title: 'Other' }), /covers reading only/);
  await assert.rejects(watch.alter(account, found.event.id), /covers reading only/);
  account.token = (await msgraph.signIn({ clientId: CLIENT, openUrl: open, scopes: msgraph.SCOPES_WRITE, hint: account.address })).refreshToken;
  account.write = true;
  access.forget(account.id);
  await watch.alter(account, found.event.id, { title: 'Budget review Q1', times: movedTimes(found.event, { start: '15:00' }) });
  assert.deepStrictEqual([ms.altered[0].changed, ms.altered[0].subject, ms.altered[0].start.dateTime, ms.altered[0].end.dateTime], ['Budget review', 'Budget review Q1', '2026-12-15T15:00:00', '2026-12-15T16:00:00']);
  assert.strictEqual((await read())[0].event.title, 'Budget review Q1');
  await watch.alter(account, found.event.id);
  assert.deepStrictEqual(ms.altered[1], { account: 'ann@example.org', deleted: 'Budget review Q1' });
  assert.deepStrictEqual(await read(), []);
  await assert.rejects(watch.alter(account, 'event-999'), /not found/);
  await ms.close();
});

test('a CalDAV calendar is read and takes a new entry, through the same watcher as the others', async () => {
  const { CalendarWatch } = require('../src/calendar');
  const { fakeCaldav, eventText } = require('./fake-caldav');
  const caldav = require('../src/caldav');
  const soon = new Date(Date.now() + 8 * MIN);
  const compact = (d) => d.toISOString().replace(/[-:]|\.\d{3}/g, '');
  const s = await fakeCaldav({ seed: [eventText('d1', 'Design review', compact(soon), compact(new Date(soon.getTime() + 30 * MIN)), 'ATTENDEE;CN=Ann:mailto:ann@example.org\r\n')] });
  try {
    const [cal] = await caldav.discover(s.url, s.user, s.password);
    const account = { id: 'c1', kind: 'caldav', address: 'work', calendar: 'all', write: true };
    const due = [];
    const watch = new CalendarWatch({ clientId: () => CLIENT, accounts: () => [account], dav: () => ({ calendarUrl: cal.url, user: s.user, password: s.password }), mode: () => 'all', onDue: (card, event) => due.push(`${card.title} (${event.account})`), log: () => {} });
    await watch.fetch();
    assert.strictEqual(watch.status.get('c1'), ''); // read without trouble
    watch.check();
    assert.deepStrictEqual(due, ['Design review (work)']); // the card comes shortly before it starts
    const tomorrow = new Date(Date.now() + 26 * 3600000);
    await watch.create(account, { title: 'Dentist', start: tomorrow, end: new Date(tomorrow.getTime() + 3600000), allDay: false, place: 'Clinic', notes: '' });
    const listed = await watch.list(Date.now(), Date.now() + 3 * 86400000);
    assert.deepStrictEqual(listed.events.map((e) => e.title), ['Design review', 'Dentist']);
    assert.deepStrictEqual(listed.problems, []);
    // no login available: the reason is said, nothing crashes
    const lost = new CalendarWatch({ clientId: () => CLIENT, accounts: () => [account], dav: () => null, onDue: () => {}, log: () => {} });
    const none = await lost.list(Date.now(), Date.now() + 86400000);
    assert.match(none.problems[0], /password are not available/);
  } finally { await s.stop(); }
});

test('a CalDAV calendar goes by the name the user gave it', () => {
  const { labelOf } = require('../src/calendar');
  assert.strictEqual(labelOf({ kind: 'caldav', address: 'Work Spacemail' }), 'work spacemail');
});

test('a CalDAV calendar is chosen by the name the user gave it, next to Microsoft ones', () => {
  const { chooseCalendar } = require('../src/calendar');
  const accounts = [
    { id: 'g1', address: 'ann@contoso.example', label: 'work', write: true },
    { id: 'c1', address: 'Spacemail', label: 'Spacemail', write: true },
    { id: 'c2', address: 'Family', label: 'Family', write: false },
  ];
  assert.strictEqual(chooseCalendar({ accounts, userText: 'put the dentist in my spacemail calendar on friday' }).account.id, 'c1');
  assert.match(chooseCalendar({ accounts, userText: 'put the dentist in my family calendar' }).error, /read-only/); // not allowed to take entries
  assert.strictEqual(chooseCalendar({ accounts, userText: 'add the dentist on friday' }).ask.length, 2); // not named: the user is asked, among those that can take it
});

test('a reminder at the moment the entry\'s own card comes is covered by the card; another moment is not', () => {
  const { cardCovers } = require('../src/calendar');
  const start = Date.UTC(2026, 11, 18, 18, 0);
  assert.strictEqual(cardCovers(start, start - 10 * MIN, 10), true);
  assert.strictEqual(cardCovers(start, start - 10 * MIN + 40000, 10), true); // within a minute
  assert.strictEqual(cardCovers(start, start - 30 * MIN, 10), false); // the user asked for half an hour before
  assert.strictEqual(cardCovers(start, start, 10), false);
  assert.strictEqual(cardCovers(NaN, start, 10), false);
});
