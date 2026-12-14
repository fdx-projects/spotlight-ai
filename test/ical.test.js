'use strict';
const test = require('node:test');
const assert = require('node:assert');
const ical = require('../src/ical');

const file = (...events) => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'X-WR-CALNAME:pat@example.org', ...events.flat(), 'END:VCALENDAR'].join('\r\n');
const event = (...lines) => ['BEGIN:VEVENT', ...lines, 'END:VEVENT'];
const utc = (text) => Date.parse(text);
const iso = (ms) => new Date(ms).toISOString().slice(0, 16);
const starts = (text, from, to) => ical.eventsBetween(text, utc(from), utc(to)).map((e) => iso(e.start));

test('calendar file: times in UTC, in a named zone, all-day and without a zone', () => {
  const text = file(
    event('UID:a', 'SUMMARY:Call with Sam', 'DTSTART:20261214T090000Z', 'DTEND:20261214T093000Z'),
    event('UID:b', 'SUMMARY:Winter lunch', 'DTSTART;TZID=Europe/Zagreb:20261214T120000', 'DTEND;TZID=Europe/Zagreb:20261214T130000'),
    event('UID:c', 'SUMMARY:Summer lunch', 'DTSTART;TZID=Europe/Zagreb:20260714T120000', 'DURATION:PT45M'),
    event('UID:d', 'SUMMARY:Day off', 'DTSTART;VALUE=DATE:20261214', 'DTEND;VALUE=DATE:20261215'),
    event('UID:e', 'SUMMARY:No zone', 'DTSTART:20261214T180000', 'DTEND:20261214T190000'),
  );
  const all = ical.eventsBetween(text, utc('2026-07-01T00:00Z'), utc('2026-12-31T00:00Z'), { id: 'c1', address: 'Family' });
  const by = Object.fromEntries(all.map((e) => [e.title, e]));
  assert.deepStrictEqual([iso(by['Call with Sam'].start), iso(by['Call with Sam'].end)], ['2026-12-14T09:00', '2026-12-14T09:30']);
  assert.deepStrictEqual([iso(by['Winter lunch'].start), iso(by['Winter lunch'].end)], ['2026-12-14T11:00', '2026-12-14T12:00']); // UTC+1
  assert.deepStrictEqual([iso(by['Summer lunch'].start), iso(by['Summer lunch'].end)], ['2026-07-14T10:00', '2026-07-14T10:45']); // UTC+2
  assert.deepStrictEqual([by['Day off'].allDay, iso(by['Day off'].start), by['Day off'].end - by['Day off'].start], [true, '2026-12-14T00:00', 86400000]);
  assert.strictEqual(by['No zone'].start, new Date(2026, 11, 14, 18, 0).getTime()); // this PC's own clock
  assert.deepStrictEqual([by['Call with Sam'].account, by['Call with Sam'].accountId, by['Call with Sam'].readOnly], ['Family', 'c1', true]);
  // only what is between the two moments
  assert.deepStrictEqual(ical.eventsBetween(text, utc('2026-12-14T09:10Z'), utc('2026-12-14T10:00Z')).map((e) => e.title).sort(), ['Call with Sam', 'Day off']);
  assert.throws(() => ical.eventsBetween('<html>Sign in</html>', 0, 1), /did not give a calendar file/);
});

test('calendar file: a zone the file describes itself (Outlook names zones its own way)', () => {
  const zone = ['BEGIN:VTIMEZONE', 'TZID:Central European Standard Time', 'BEGIN:STANDARD', 'DTSTART:16010101T030000', 'TZOFFSETFROM:+0200', 'TZOFFSETTO:+0100', 'RRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=-1SU;BYMONTH=10', 'END:STANDARD',
    'BEGIN:DAYLIGHT', 'DTSTART:16010101T020000', 'TZOFFSETFROM:+0100', 'TZOFFSETTO:+0200', 'RRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=-1SU;BYMONTH=3', 'END:DAYLIGHT', 'END:VTIMEZONE'];
  const text = file(zone,
    event('UID:w', 'SUMMARY:Winter', 'DTSTART;TZID="Central European Standard Time":20261214T100000', 'DTEND;TZID="Central European Standard Time":20261214T110000'),
    event('UID:s', 'SUMMARY:Summer', 'DTSTART;TZID=Central European Standard Time:20260714T100000', 'DTEND;TZID=Central European Standard Time:20260714T110000'),
    event('UID:x', 'SUMMARY:Day before the change', 'DTSTART;TZID=Central European Standard Time:20261024T100000'),
    event('UID:y', 'SUMMARY:Day of the change', 'DTSTART;TZID=Central European Standard Time:20261025T100000'));
  const by = Object.fromEntries(ical.eventsBetween(text, utc('2026-01-01T00:00Z'), utc('2026-12-31T00:00Z')).map((e) => [e.title, iso(e.start)]));
  assert.deepStrictEqual(by, { Summer: '2026-07-14T08:00', 'Day before the change': '2026-10-24T08:00', 'Day of the change': '2026-10-25T09:00', Winter: '2026-12-14T09:00' });
});

test('calendar file: repeating entries', () => {
  // every Monday and Wednesday at 10:00 Zagreb time, one left out, one moved to the afternoon
  const weekly = file(
    event('UID:r', 'SUMMARY:Stand-up', 'DTSTART;TZID=Europe/Zagreb:20261005T100000', 'DTEND;TZID=Europe/Zagreb:20261005T101500', 'RRULE:FREQ=WEEKLY;BYDAY=MO,WE', 'EXDATE;TZID=Europe/Zagreb:20261021T100000'),
    event('UID:r', 'SUMMARY:Stand-up (moved)', 'RECURRENCE-ID;TZID=Europe/Zagreb:20261028T100000', 'DTSTART;TZID=Europe/Zagreb:20261028T150000', 'DTEND;TZID=Europe/Zagreb:20261028T151500'));
  // 10:00 stays 10:00 on the wall across the clock change of 25 October (UTC+2 before, UTC+1 after)
  assert.deepStrictEqual(starts(weekly, '2026-10-19T00:00Z', '2026-11-03T00:00Z'), ['2026-10-19T08:00', '2026-10-26T09:00', '2026-10-28T14:00', '2026-11-02T09:00']);
  const one = (rule, from, to, start = 'DTSTART:20260115T090000Z') => starts(file(event('UID:x', 'SUMMARY:x', start, rule)), from, to);
  assert.deepStrictEqual(one('RRULE:FREQ=DAILY;COUNT=3', '2026-01-01T00:00Z', '2026-12-31T00:00Z'), ['2026-01-15T09:00', '2026-01-16T09:00', '2026-01-17T09:00']);
  assert.deepStrictEqual(one('RRULE:FREQ=DAILY;COUNT=3', '2026-02-01T00:00Z', '2026-12-31T00:00Z'), []); // long over
  assert.deepStrictEqual(one('RRULE:FREQ=DAILY;UNTIL=20260117T090000Z', '2026-01-01T00:00Z', '2026-12-31T00:00Z'), ['2026-01-15T09:00', '2026-01-16T09:00', '2026-01-17T09:00']);
  assert.deepStrictEqual(one('RRULE:FREQ=WEEKLY;INTERVAL=2', '2026-03-01T00:00Z', '2026-04-01T00:00Z'), ['2026-03-12T09:00', '2026-03-26T09:00']);
  assert.deepStrictEqual(one('RRULE:FREQ=MONTHLY;BYDAY=2TU', '2026-05-01T00:00Z', '2026-08-01T00:00Z'), ['2026-05-12T09:00', '2026-06-09T09:00', '2026-07-14T09:00']);
  assert.deepStrictEqual(one('RRULE:FREQ=MONTHLY;BYDAY=-1FR', '2026-05-01T00:00Z', '2026-07-01T00:00Z'), ['2026-05-29T09:00', '2026-06-26T09:00']);
  assert.deepStrictEqual(one('RRULE:FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1', '2026-05-01T00:00Z', '2026-07-01T00:00Z'), ['2026-05-29T09:00', '2026-06-30T09:00']); // last working day
  assert.deepStrictEqual(one('RRULE:FREQ=MONTHLY', '2026-02-01T00:00Z', '2026-06-01T00:00Z', 'DTSTART:20260131T090000Z'), ['2026-03-31T09:00', '2026-05-31T09:00']); // no 31st: no entry
  assert.deepStrictEqual(one('RRULE:FREQ=MONTHLY;BYMONTHDAY=1,-1', '2026-02-01T00:00Z', '2026-03-02T00:00Z'), ['2026-02-01T09:00', '2026-02-28T09:00', '2026-03-01T09:00']);
  assert.deepStrictEqual(one('RRULE:FREQ=YEARLY', '2026-01-01T00:00Z', '2028-01-01T00:00Z', 'DTSTART;VALUE=DATE:19900309'), ['2026-03-09T00:00', '2027-03-09T00:00']); // a birthday
  assert.deepStrictEqual(one('RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=4TH', '2026-01-01T00:00Z', '2028-01-01T00:00Z', 'DTSTART:20201126T170000Z'), ['2026-11-26T17:00', '2027-11-25T17:00']);
  // a rule with parts this does not know gives the first start only, never invented ones
  assert.deepStrictEqual(one('RRULE:FREQ=HOURLY;INTERVAL=3', '2026-01-01T00:00Z', '2026-12-31T00:00Z'), ['2026-01-15T09:00']);
  assert.deepStrictEqual(one('RRULE:FREQ=YEARLY;BYWEEKNO=20', '2026-01-01T00:00Z', '2026-12-31T00:00Z'), ['2026-01-15T09:00']);
});

test('calendar file: people, place, reminder and marks', () => {
  const text = file(
    event('UID:m', 'SUMMARY:Budget\\, second round', 'DTSTART:20261214T130000Z', 'DTEND:20261214T140000Z', 'LOCATION:Room 4\\nSecond floor', 'DESCRIPTION:Bring the numbers.\\nJoin: https://meet.google.com/abc-defg-hij',
      'ORGANIZER;CN="Lee, Ann":mailto:ann@example.org', 'ATTENDEE;CN=Pat;PARTSTAT=ACCEPTED:mailto:pat@example.org', 'ATTENDEE;CN="Lee, Ann";PARTSTAT=ACCEPTED:mailto:ann@example.org', 'ATTENDEE;PARTSTAT=NEEDS-ACTION:mailto:sam@example.org',
      'BEGIN:VALARM', 'ACTION:DISPLAY', 'TRIGGER:-PT30M', 'END:VALARM'),
    event('UID:n', 'SUMMARY:Declined thing', 'DTSTART:20261214T150000Z', 'ATTENDEE;PARTSTAT=DECLINED:mailto:pat@example.org', 'ORGANIZER:mailto:sam@example.org'),
    event('UID:o', 'SUMMARY:Gone', 'DTSTART:20261214T160000Z', 'STATUS:CANCELLED'),
    event('UID:p', 'SUMMARY:Just a note', 'DTSTART:20261214T170000Z', 'TRANSP:TRANSPARENT'),
    ['BEGIN:VEVENT', 'UID:q', 'SUMMARY:A long title that is fol', ' ded over two lines', 'DTSTART:20261214T180000Z', 'END:VEVENT']);
  const [m, n, o, p, q] = ical.eventsBetween(text, utc('2026-12-14T00:00Z'), utc('2026-12-15T00:00Z'));
  assert.deepStrictEqual([m.title, m.place, m.organizer, m.byMe, m.others, m.online, m.reminderOn, m.reminderMinutes, m.response], ['Budget, second round', 'Room 4, Second floor', 'Lee, Ann', false, ['Lee, Ann', 'sam@example.org'], true, true, 30, '']);
  assert.match(m.text, /^Bring the numbers\./);
  assert.deepStrictEqual([n.response, o.cancelled, p.showAs, p.byMe, p.others, q.title], ['declined', true, 'free', true, [], 'A long title that is folded over two lines']);
});

test('calendar address: https or webcal, plain http only for this PC', () => {
  assert.strictEqual(ical.cleanAddress(' webcal://cal.example.org/private-abc/basic.ics '), 'https://cal.example.org/private-abc/basic.ics');
  assert.strictEqual(ical.cleanAddress('https://cal.example.org/x.ics'), 'https://cal.example.org/x.ics');
  assert.strictEqual(ical.cleanAddress('http://127.0.0.1:8080/x.ics'), 'http://127.0.0.1:8080/x.ics');
  for (const no of ['http://cal.example.org/x.ics', 'file:///C:/x.ics', 'cal.example.org', 'javascript:alert(1)', '']) assert.strictEqual(ical.cleanAddress(no), '', no);
});

test('calendar by address: the watcher reads it like an account, shows a card, and never asks Microsoft', async () => {
  const http = require('node:http');
  const { CalendarWatch } = require('../src/calendar');
  const now = Date.parse('2026-12-14T08:55:00Z');
  let asked = 0;
  let body = file(
    event('UID:1', 'SUMMARY:Parents evening', 'DTSTART:20261214T090000Z', 'DTEND:20261214T100000Z', 'LOCATION:School hall'),
    event('UID:2', 'SUMMARY:Football practice', 'DTSTART:20261207T170000Z', 'DTEND:20261207T180000Z', 'RRULE:FREQ=WEEKLY'));
  const server = http.createServer((req, res) => {
    asked += 1;
    if (req.url !== '/secret-abc/basic.ics') { res.writeHead(404); return res.end('no'); }
    res.writeHead(200, { 'Content-Type': 'text/calendar' });
    res.end(body);
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const base = `http://127.0.0.1:${server.address().port}`;
  const cards = [];
  const logs = [];
  const accounts = [{ id: 'c1', kind: 'ical', address: 'Family', calendar: 'all' }];
  let address = `${base}/secret-abc/basic.ics`;
  const watch = new CalendarWatch({ clientId: () => 'x', accounts: () => accounts, token: () => '', saveToken: () => {}, access: async () => { throw new Error('Microsoft must not be asked for a calendar read by its address'); }, address: () => address, mode: () => 'all', onDue: (card, e) => cards.push([card.title, e.title]), log: (t) => logs.push(t), now: () => now });
  try {
    await watch.fetch();
    watch.check();
    assert.deepStrictEqual(cards.map((c) => c[1]), ['Parents evening']);
    assert.strictEqual(watch.status.get('c1'), '');
    const { events, problems } = await watch.list(now, now + 8 * 86400000);
    assert.deepStrictEqual(problems, []);
    assert.deepStrictEqual(events.map((e) => [e.title, new Date(e.start).toISOString().slice(0, 16), e.account]), [['Parents evening', '2026-12-14T09:00', 'Family'], ['Football practice', '2026-12-14T17:00', 'Family'], ['Football practice', '2026-12-21T17:00', 'Family']]);
    assert.strictEqual(asked, 1); // the file is kept for a few minutes, not fetched for every question
    assert.ok(!logs.join('\n').includes('secret-abc')); // the address is a secret
    // an address that stopped working is said plainly, and the secret stays out of the message
    address = `${base}/reset/basic.ics`;
    watch.files.clear();
    await watch.fetch();
    assert.match(watch.status.get('c1'), /refused the address/);
    assert.ok(!logs.join('\n').includes('reset/basic'));
  } finally {
    await new Promise((ok) => server.close(ok));
  }
});
