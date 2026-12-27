'use strict';
// CalDAV: finding the calendars of a login, reading a period, and adding one entry, against a stand-in server.
const test = require('node:test');
const assert = require('node:assert');
const caldav = require('../src/caldav');
const ical = require('../src/ical');
const { fakeCaldav, eventText } = require('./fake-caldav');

const DAY = 86400000;
const seed = () => [
  eventText('a1', 'Dentist', '20261221T090000Z', '20261221T100000Z', 'LOCATION:Main Street 4\\, Zagreb\r\n'),
  eventText('a2', 'Team lunch', '20261222T113000Z', '20261222T123000Z'),
];

test('the server address is made into an https address, a local test server may stay http', () => {
  assert.strictEqual(caldav.cleanServer('caldav.example.com'), 'https://caldav.example.com/');
  assert.strictEqual(caldav.cleanServer('https://caldav.example.com/dav'), 'https://caldav.example.com/dav');
  assert.strictEqual(caldav.cleanServer('http://example.com/'), ''); // the password would travel in the open
  assert.strictEqual(caldav.cleanServer('http://127.0.0.1:8080/'), 'http://127.0.0.1:8080/');
  assert.strictEqual(caldav.cleanServer('https://me:pw@example.com/'), ''); // no login inside the address
  assert.strictEqual(caldav.cleanServer(''), '');
});

test('discovery finds the event calendar, not the task list, whatever prefix the server writes', async () => {
  for (const prefix of ['D', '']) {
    const s = await fakeCaldav({ prefix });
    try {
      const found = await caldav.discover(s.url, s.user, s.password);
      assert.strictEqual(found.length, 1, `prefix "${prefix}"`);
      assert.strictEqual(found[0].url, `${s.url}calendars/me/default/`);
      assert.strictEqual(found[0].name, 'Calendar & more');
    } finally { await s.stop(); }
  }
});

test('discovery falls back to /.well-known/caldav and says a wrong password plainly, without repeating it', async () => {
  const s = await fakeCaldav();
  try {
    const found = await caldav.discover(`${s.url}nowhere/`, s.user, s.password);
    assert.strictEqual(found.length, 1);
    await assert.rejects(() => caldav.discover(s.url, s.user, 'wrong-password-123'), (err) => err.status === 401 && /address and password/.test(err.message) && !err.message.includes('wrong-password-123'));
    await assert.rejects(() => caldav.discover(s.url, '', ''), /both needed/);
  } finally { await s.stop(); }
});

test('a redirect to another host is not followed: the password would go with it', async () => {
  const s = await fakeCaldav();
  try {
    s.state.other = `http://localhost:${new URL(s.url).port}/`;
    await assert.rejects(() => caldav.discover(`${s.url}nowhere/`, s.user, s.password), /another address/);
  } finally { await s.stop(); }
});

test('the entries of a period come back as one calendar the iCal reader understands', async () => {
  const s = await fakeCaldav({ seed: seed() });
  try {
    const [cal] = await caldav.discover(s.url, s.user, s.password);
    const from = Date.UTC(2026, 11, 20);
    const text = await caldav.fetchEntries(cal.url, s.user, s.password, from, from + 7 * DAY);
    const events = ical.eventsBetween(text, from, from + 7 * DAY, { id: 'x', address: 'Spacemail' });
    assert.deepStrictEqual(events.map((e) => e.title), ['Dentist', 'Team lunch']);
    assert.strictEqual(events[0].start, Date.UTC(2026, 11, 21, 9));
    assert.strictEqual(events[0].place, 'Main Street 4, Zagreb');
    const report = s.state.requests.find((r) => r.method === 'REPORT');
    assert.match(report.body, /time-range start="20261220T000000Z" end="20261227T000000Z"/);
    assert.strictEqual(report.depth, '1');
  } finally { await s.stop(); }
});

test('several one-entry files become one calendar with each time zone once', () => {
  const zone = 'BEGIN:VTIMEZONE\r\nTZID:Europe/Zagreb\r\nBEGIN:STANDARD\r\nDTSTART:19701025T030000\r\nTZOFFSETFROM:+0200\r\nTZOFFSETTO:+0100\r\nEND:STANDARD\r\nEND:VTIMEZONE\r\n';
  const one = (uid) => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\n${zone}BEGIN:VEVENT\r\nUID:${uid}\r\nDTSTART;TZID=Europe/Zagreb:20261221T100000\r\nDTEND;TZID=Europe/Zagreb:20261221T110000\r\nSUMMARY:${uid}\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`;
  const merged = caldav.mergeCalendars([one('first'), one('second')]);
  assert.strictEqual((merged.match(/BEGIN:VCALENDAR/g) || []).length, 1);
  assert.strictEqual((merged.match(/BEGIN:VTIMEZONE/g) || []).length, 1);
  const events = ical.eventsBetween(merged, Date.UTC(2026, 11, 20), Date.UTC(2026, 11, 23));
  assert.deepStrictEqual(events.map((e) => e.title).sort(), ['first', 'second']);
  assert.strictEqual(events[0].start, Date.UTC(2026, 11, 21, 9)); // 10:00 in Zagreb in winter
});

test('an added entry is a plain calendar file: UTC moments, text escaped, long lines folded, nobody invited', () => {
  const made = caldav.buildEntry({ title: 'Plan; review, "Q1"', start: new Date(Date.UTC(2026, 11, 23, 14)), end: new Date(Date.UTC(2026, 11, 23, 15)), place: 'Room 2', notes: `line one\nline two ${'x'.repeat(200)}`, uid: 'u-1@test', now: new Date(Date.UTC(2026, 11, 18, 12)) });
  const lines = made.text.split('\r\n');
  assert.ok(lines.includes('SUMMARY:Plan\\; review\\, "Q1"'));
  assert.ok(lines.includes('DTSTART:20261223T140000Z') && lines.includes('DTEND:20261223T150000Z'));
  assert.ok(lines.includes('DTSTAMP:20261218T120000Z'));
  assert.ok(lines.every((l) => Buffer.byteLength(l) <= 75), 'a line is longer than 75 bytes');
  assert.ok(!/ATTENDEE|ORGANIZER/.test(made.text));
  const back = ical.eventsBetween(made.text, Date.UTC(2026, 11, 23), Date.UTC(2026, 11, 24));
  assert.strictEqual(back[0].text.startsWith('line one\nline two x'), true);
  const allDay = caldav.buildEntry({ title: 'Day off', start: new Date(2026, 11, 24), end: new Date(2026, 11, 25), allDay: true });
  assert.match(allDay.text, /DTSTART;VALUE=DATE:20261224\r\nDTEND;VALUE=DATE:20261225\r\n/);
});

test('adding puts the file in the calendar without overwriting, and the entry is read back', async () => {
  const s = await fakeCaldav({ seed: seed() });
  try {
    const [cal] = await caldav.discover(s.url, s.user, s.password);
    const uid = await caldav.createEntry(cal.url, s.user, s.password, { title: 'Dentist follow-up', start: new Date(Date.UTC(2026, 11, 23, 8)), end: new Date(Date.UTC(2026, 11, 23, 9)), place: 'Clinic' });
    assert.match(uid, /@spotlight-ai$/);
    const put = s.state.puts[0];
    assert.strictEqual(put.name, `${uid}.ics`);
    assert.match(put.type, /^text\/calendar/);
    const sent = s.state.requests.find((r) => r.method === 'PUT');
    assert.strictEqual(sent.auth.startsWith('Basic '), true);
    const from = Date.UTC(2026, 11, 20);
    const events = ical.eventsBetween(await caldav.fetchEntries(cal.url, s.user, s.password, from, from + 7 * DAY), from, from + 7 * DAY);
    assert.ok(events.some((e) => e.title === 'Dentist follow-up' && e.start === Date.UTC(2026, 11, 23, 8) && e.place === 'Clinic'));
  } finally { await s.stop(); }
});

test('a read-only calendar refuses, and the message says so', async () => {
  const s = await fakeCaldav();
  try {
    s.state.readOnly = true;
    const [cal] = await caldav.discover(s.url, s.user, s.password);
    await assert.rejects(() => caldav.createEntry(cal.url, s.user, s.password, { title: 'x', start: new Date(), end: new Date() }), /refused/);
  } finally { await s.stop(); }
});
