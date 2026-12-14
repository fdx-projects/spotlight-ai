'use strict';
// Watchers: web pages looked at by themselves, the user's words picking the entries, one card per new entry.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const w = require('../src/watchers');

const day = (d, h = 9, m = 0) => new Date(2026, 11, d, h, m, 0);

// An invented outage page: a menu, its own day links, entries between dividing lines, a footer.
const entry = (place, streets, time) => `<div class="item"><div><strong>Place:</strong> ${place}</div><div><strong>Streets:</strong> ${streets}</div><div><strong>Expected:</strong> <div>${time}</div><div>Works: planned</div></div></div><hr>`;
const PAGE = (date) => `<html><head><title>Outages</title></head><body>
<nav><a href="/a">Home</a></nav>
<div>Area North - ${date}</div>
<a href="?area=north&amp;day=14.12.2026">MON</a><a href="?area=north&amp;day=15.12.2026">TUE</a><a href="?area=south&amp;day=15.12.2026">other area</a>
<div class="list"><hr>
${entry('ELMWOOD, MILLBROOK', 'ELMWOOD 2-8 even, 11-15 odd, MILLBROOK 4', '09:00 - 12:00')}
${entry('OAKDALE', 'MAIN STREET 1-9 odd', '13:00 - 14:30')}
${entry('RIVERTON', 'QUAY 3, 5', '08:00 - 10:00')}
</div><footer>News and links</footer></body></html>`;

test('a watcher is checked before it is kept', () => {
  assert.match(w.clean({ url: 'http://example.org/', words: 'x' }).error, /https/);
  assert.match(w.clean({ url: 'https://192.168.1.10/', words: 'x' }).error, /https/);
  assert.match(w.clean({ url: 'https://router.local/', words: 'x' }).error, /https/);
  assert.match(w.clean({ url: 'https://example.org/' }).error, /what to look for/);
  const { watcher } = w.clean({ url: 'https://www.example.org/out?day={date:DD.MM.YYYY}', words: 'Elmwood', times: '7, 18.30, 25:00', days: 12 });
  assert.strictEqual(watcher.name, 'example.org');
  assert.deepStrictEqual(watcher.times, ['07:00', '18:30']);
  assert.strictEqual(watcher.days, 7);
  assert.strictEqual(w.clean({ url: 'https://example.org/', words: 'x', days: 3 }).watcher.days, 0); // no {date}: one page only
  const many = Array.from({ length: w.MAX_WATCHERS }, () => ({}));
  assert.match(w.clean({ url: 'https://example.org/', words: 'x' }, many).error, /already/);
});

test('the day goes into the address in the page\'s own form', () => {
  assert.strictEqual(w.fillDate('https://e.org/?d={date}', day(5)), 'https://e.org/?d=2026-12-05');
  assert.strictEqual(w.fillDate('https://e.org/?d={date:DD.MM.YYYY}', day(5)), 'https://e.org/?d=05.12.2026');
  assert.strictEqual(w.fillDate('https://e.org/{date:YYYY/MM/DD}/', day(5)), 'https://e.org/2026/12/05/');
  assert.strictEqual(w.fillDate('https://e.org/?d={date:D.M.YYYY}', day(5)), 'https://e.org/?d=5.12.2026');
});

test('a page that links to its own days gives the dated address by itself', () => {
  const t = w.dateTemplate('https://e.org/out?area=north', PAGE('14.12.2026'), day(14));
  assert.strictEqual(t, 'https://e.org/out?area=north&day={date:DD.MM.YYYY}');
  // the link for another area does not count, and a page with no day links gives nothing
  assert.strictEqual(w.dateTemplate('https://e.org/out?area=east', PAGE('14.12.2026'), day(14)), null);
  assert.strictEqual(w.dateTemplate('https://e.org/out', '<a href="/x">x</a>', day(14)), null);
});

test('the page is cut into entries, and the words pick them', () => {
  const page = w.pageEntries(PAGE('14.12.2026'));
  assert.strictEqual(page.title, 'Outages');
  const hits = page.entries.filter((e) => w.matches(e, w.wordList('Millbrook')));
  assert.strictEqual(hits.length, 1);
  assert.match(hits[0], /09:00 - 12:00/);
  assert.doesNotMatch(hits[0], /OAKDALE/);
  // any of several phrases; accents and case do not matter
  assert.strictEqual(page.entries.filter((e) => w.matches(e, w.wordList('riverton, Oákdale'))).length, 2);
  assert.strictEqual(w.matches('Ulica: ČAĐAVAC 2', w.wordList('cadavac')), true);
});

test('without dividing lines, a label that starts many lines begins each entry', () => {
  const html = '<body><p>Menu</p><p>Place: A</p><p>Time: 9</p><p>Place: B</p><p>Time: 10</p><p>Place: C</p><p>Time: 11</p></body>';
  const { entries } = w.pageEntries(html);
  assert.deepStrictEqual(entries.slice(-3).map((e) => e.replace(/\n/g, ' ')), ['Place: A Time: 9', 'Place: B Time: 10', 'Place: C Time: 11']);
});

test('a long entry keeps its end, where the time usually is', () => {
  const long = `<body><hr><p>Place: X</p><p>${'STREET 1, '.repeat(800)}</p><p>Expected: 09:00 - 10:00</p><hr><p>Place: Y</p><hr></body>`;
  const big = w.pageEntries(long).entries.find((e) => e.startsWith('Place: X'));
  assert.ok(big.length < 4100);
  assert.match(big, /09:00 - 10:00/);
});

test('a look is due once for each of its times, also later the same day', () => {
  const watcher = { on: true, times: ['07:00', '18:00'] };
  assert.strictEqual(w.due(watcher, '', day(14, 6, 59)), false);
  assert.strictEqual(w.due(watcher, '', day(14, 7)), true);
  assert.strictEqual(w.due(watcher, day(14, 7, 1).toISOString(), day(14, 12)), false);
  assert.strictEqual(w.due(watcher, day(14, 7, 1).toISOString(), day(14, 19)), true); // the PC was off at 18:00
  assert.strictEqual(w.due(watcher, day(13, 18, 5).toISOString(), day(14, 10)), true); // the next morning
  assert.strictEqual(w.due({ ...watcher, on: false }, '', day(14, 10)), false);
});

test('the model\'s answer is read, and anything else counts as nothing to tell', () => {
  assert.deepStrictEqual(w.parseAnswer('{"relevant":"yes","card":"Power off Tuesday 9-12."}'), { relevant: true, card: 'Power off Tuesday 9-12.' });
  assert.strictEqual(w.parseAnswer('{"relevant":"yes","card":""}').relevant, false);
  assert.strictEqual(w.parseAnswer('{"relevant":"no","card":""}').relevant, false);
  assert.strictEqual(w.parseAnswer('sure, here it is').relevant, false);
});

test('a look asks the model only about new entries with the user\'s words, one day at a time', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spot-watch-'));
  try {
    const state = new w.WatchState(path.join(dir, 'watchers.json'));
    const fetched = [];
    const fetcher = async (url) => { fetched.push(url); return PAGE(url.split('day=')[1]); };
    const asked = [];
    const ask = async (messages) => { asked.push(messages); return '{"relevant":"yes","card":"No power in Millbrook 4 from 09:00 to 12:00."}'; };
    const watcher = w.clean({ name: 'Power', url: 'https://e.org/out?area=north&day={date:DD.MM.YYYY}', words: 'Millbrook', question: 'Is Millbrook 4 listed?', days: 1 }).watcher;

    const first = await w.look(watcher, { state, ask, fetcher, now: day(14, 7) });
    assert.deepStrictEqual(fetched, ['https://e.org/out?area=north&day=14.12.2026', 'https://e.org/out?area=north&day=15.12.2026']);
    assert.strictEqual(first.matched, 2);
    assert.strictEqual(asked.length, 1);
    const sent = asked[0][1].content;
    assert.match(sent, /Monday 14 December 2026/);
    assert.match(sent, /Tuesday 15 December 2026/);
    assert.doesNotMatch(sent, /OAKDALE|RIVERTON|News and links/); // only the user's entries reach the model
    assert.strictEqual(first.relevant, true);
    const card = w.cardFor(watcher, first);
    assert.strictEqual(card.title, 'Power');
    assert.strictEqual(card.from, 'e.org');
    assert.match(card.text, /MILLBROOK/);

    // the same entries again: no model, no card
    const again = await w.look(watcher, { state, ask, fetcher, now: day(14, 18) });
    assert.strictEqual(asked.length, 1);
    assert.strictEqual(again.fresh, 0);
    assert.match(again.result, /already seen/);
    // Check now asks anyway
    await w.look(watcher, { state, ask, fetcher, now: day(14, 18, 5), force: true });
    assert.strictEqual(asked.length, 2);
    // kept across a restart
    assert.strictEqual(new w.WatchState(path.join(dir, 'watchers.json')).of(watcher.id).last, day(14, 18).toISOString());

    // words that are not on the page: no model
    const none = await w.look({ ...watcher, id: 'other', words: 'Nowhere' }, { state, ask, fetcher, now: day(14, 7) });
    assert.strictEqual(asked.length, 2);
    assert.match(none.result, /not on them/);

    // a model that fails leaves the entries unseen, so the next look asks again
    const failing = { ...watcher, id: 'failing' };
    await assert.rejects(w.look(failing, { state, ask: async () => { throw new Error('model gone'); }, fetcher, now: day(14, 7) }));
    await w.look(failing, { state, ask, fetcher, now: day(14, 8) });
    assert.strictEqual(asked.length, 3);

    // a page that cannot be read says so
    const broken = await w.look({ ...watcher, id: 'broken' }, { state, ask, fetcher: async () => { throw new Error('the page answered with error 503'); }, now: day(14, 7) });
    assert.match(broken.result, /could not be read: the page answered with error 503/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the page cannot send the look to this PC or the local network', async () => {
  await assert.rejects(w.fetchHtml('http://127.0.0.1:9/'), /public web pages/);
  assert.strictEqual(w.publicAddress('https://example.org/?d={date:DD.MM.YYYY}'), true);
  assert.strictEqual(w.publicAddress('https://localhost/'), false);
  assert.strictEqual(w.publicAddress('file:///C:/x'), false);
});

test('a house number is checked in code against the numbers and ranges after the words', () => {
  const entry = 'Place: ELMWOOD, MILLBROOK\nStreets: ELMWOOD: ELMWOOD 4-6 even, 8/A, 18-22 even, 9-11 odd, MILLBROOK: MILLBROOK 2, 12, 78-80 even, 80/2, 177-185 odd, 217,221,225-227 odd, 369-371odd\nExpected: 09:00 - 12:00';
  const at = (words, n) => w.numberListed(entry, w.wordList(words), n);
  for (const n of ['2', '12', '78', '80', '177', '181', '185', '221', '227', '371', '80/2', '80 / 2']) assert.strictEqual(at('Millbrook', n), true, n);
  for (const n of ['3', '13', '79', '182', '186', '223', '370', '80/3', '4', '20']) assert.strictEqual(at('Millbrook', n), false, n); // 4 and 20 are Elmwood's
  for (const n of ['4', '6', '8/A', '8a', '20', '9', '11']) assert.strictEqual(at('Elmwood', n), true, n);
  for (const n of ['5', '8', '21', '10', '12']) assert.strictEqual(at('Elmwood', n), false, n);
  // the place line alone has no numbers: nothing to check against
  assert.strictEqual(w.numberListed('Place: STONEY\nExpected: 12:00', w.wordList('Stoney'), '3'), null);
  // the page's own language marks the ranges
  assert.strictEqual(w.numberListed('BREZA: BREZA 4-6 par, 9-11 nep', w.wordList('Breza'), '5'), false);
  assert.strictEqual(w.numberListed('BREZA: BREZA 4-6 par, 9-11 nep', w.wordList('Breza'), '11'), true);
  assert.match(w.clean({ url: 'https://e.org/', words: 'x', number: 'twelve' }).error, /digits/);
  assert.match(w.clean({ url: 'https://e.org/', question: 'q', number: '12' }).error, /words/);
});

test('with a number, only entries that list it reach the model', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spot-watch-'));
  try {
    const state = new w.WatchState(path.join(dir, 'watchers.json'));
    const fetcher = async () => PAGE('14.12.2026');
    let asked = 0;
    const ask = async (messages) => { asked += 1; assert.match(messages[1].content, /Number: 4 \(the app checked/); return '{"relevant":"yes","card":"Off 09:00-12:00."}'; };
    const base = w.clean({ name: 'Power', url: 'https://e.org/out', words: 'Millbrook', number: '4', question: 'Is it listed?' }).watcher;
    assert.strictEqual((await w.look(base, { state, ask, fetcher, now: day(14, 7) })).relevant, true);
    const not = await w.look({ ...base, id: 'n', number: '5' }, { state, ask, fetcher, now: day(14, 7) });
    assert.strictEqual(asked, 1);
    assert.match(not.result, /number 5 is not listed/);
    // words with no list of numbers after them: cannot be checked, so no card, and the result says what to change
    const place = await w.look({ ...base, id: 'p', words: 'Oakdale' }, { state, ask, fetcher, now: day(14, 7) });
    assert.strictEqual(asked, 1);
    assert.match(place.result, /no list of numbers follows them/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a house number left in the words or the question becomes the number', () => {
  assert.strictEqual(w.numberFrom('Millbrook', 'Is Millbrook 12 on the list?'), '12');
  assert.strictEqual(w.numberFrom('Millbrook', 'Is Millbrook 80/2 listed?'), '80/2');
  assert.strictEqual(w.numberFrom('Elm Street', 'Is Elm Street 12A or Elm Street 14 listed?'), ''); // two: not guessed
  assert.strictEqual(w.numberFrom('Oakdale', 'Will Oakdale be off on 15 December?'), ''); // a date is not a house number
  const a = w.clean({ url: 'https://e.org/', words: 'Millbrook 12', question: 'q' }).watcher;
  assert.deepStrictEqual([a.words, a.number], ['Millbrook', '12']);
  const b = w.clean({ url: 'https://e.org/', words: 'Millbrook', question: 'Is Millbrook 12 on the list?' }).watcher;
  assert.deepStrictEqual([b.words, b.number], ['Millbrook', '12']);
  assert.strictEqual(w.clean({ url: 'https://e.org/', words: 'Millbrook,12', number: '12', question: 'q' }).watcher.words, 'Millbrook'); // Qwen once gave it like this
  assert.strictEqual(w.clean({ url: 'https://e.org/', words: 'Millbrook', number: '7', question: 'Is Millbrook 12 listed?' }).watcher.number, '7'); // a given number wins
});

test('an entry for today whose times have all passed is over', () => {
  const entry = 'Place: OAKDALE\nExpected:\n11:00 - 12:00\nWorks: planned';
  assert.strictEqual(w.ended(entry, day(14), day(14, 12, 27)), true);
  assert.strictEqual(w.ended(entry, day(14), day(14, 11, 30)), false); // still on
  assert.strictEqual(w.ended(entry, day(15), day(14, 12, 27)), false); // tomorrow's
  assert.strictEqual(w.ended(entry, null, day(14, 12, 27)), false); // a page without days: its day is not known
  assert.strictEqual(w.ended('09:00 - 10:00, then 13:00 - 14:00', day(14), day(14, 12)), false); // one part still to come
  assert.strictEqual(w.ended('22:00 - 02:00', day(14), day(14, 23)), false); // ends after midnight
  assert.strictEqual(w.ended('11.00 - 12.00', day(14), day(14, 13)), true);
  assert.strictEqual(w.ended('Area North - 14.12.2026 - 15.12.2026', day(14), day(14, 23)), false); // dates are not times
});

test('a look leaves out what is over today, and tells the model the time', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spot-watch-'));
  try {
    const state = new w.WatchState(path.join(dir, 'watchers.json'));
    const fetcher = async (url) => PAGE(url.split('day=')[1]);
    const sent = [];
    const ask = async (messages) => { sent.push(messages[1].content); return '{"relevant":"yes","card":"Off."}'; };
    const watcher = w.clean({ name: 'Power', url: 'https://e.org/out?area=north&day={date:DD.MM.YYYY}', words: 'Oakdale', question: 'q', days: 1 }).watcher;
    // Oakdale is listed 13:00 - 14:30 on both days; at 15:00 today's is over, tomorrow's is not
    await w.look(watcher, { state, ask, fetcher, now: day(14, 15), force: true });
    assert.strictEqual(sent.length, 1);
    assert.match(sent[0], /It is now Monday 14 December 2026, 15:00/);
    assert.doesNotMatch(sent[0], /The page for Monday/);
    assert.match(sent[0], /The page for Tuesday 15 December/);
    // only today's page: nothing to ask
    const today = await w.look({ ...watcher, id: 't', days: 0 }, { state, ask, fetcher, now: day(14, 15), force: true });
    assert.strictEqual(sent.length, 1);
    assert.match(today.result, /already over today/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
