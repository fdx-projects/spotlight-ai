'use strict';
/*
 * Calendars by their address: the private iCal address that Google Calendar, iCloud, Nextcloud and others give for a
 * calendar. Reading only: the file is fetched and its entries between two moments are worked out, repeating ones
 * included. Nothing is ever written back; such an address cannot be written to.
 * No Electron here, so it can be tested.
 */

const DAY = 86400000;
const MAX_BYTES = 10 * 1024 * 1024;
const WEEKDAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

// ---------------------------------------------------------------- the file's lines

/** One content line: NAME;PARAM=value;…:value (a parameter in quotes may hold ":" and ";"). */
function readLine(line) {
  let quoted = false;
  let colon = -1;
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '"') quoted = !quoted;
    else if (line[i] === ':' && !quoted) { colon = i; break; }
  }
  if (colon < 1) return null;
  const head = [];
  let part = '';
  quoted = false;
  for (const ch of line.slice(0, colon)) {
    if (ch === '"') quoted = !quoted;
    else if (ch === ';' && !quoted) { head.push(part); part = ''; } else part += ch;
  }
  head.push(part);
  const params = {};
  for (const p of head.slice(1)) { const eq = p.indexOf('='); if (eq > 0) params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1); }
  return { name: head[0].toUpperCase(), params, value: line.slice(colon + 1) };
}

/** The file as nested parts: { name, props: [{ name, params, value }], parts: [] }. */
function readParts(text) {
  const root = { name: '', props: [], parts: [] };
  const stack = [root];
  for (const raw of String(text).replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n')) {
    const line = readLine(raw);
    if (!line) continue;
    if (line.name === 'BEGIN') {
      const part = { name: line.value.trim().toUpperCase(), props: [], parts: [] };
      stack[stack.length - 1].parts.push(part);
      stack.push(part);
    } else if (line.name === 'END') {
      if (stack.length > 1) stack.pop();
    } else stack[stack.length - 1].props.push(line);
  }
  return root;
}

const prop = (part, name) => part.props.find((p) => p.name === name);
const valueOf = (part, name) => { const p = prop(part, name); return p ? p.value : ''; };
const plain = (text) => String(text || '').replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1').trim();

// ---------------------------------------------------------------- times

/** "20261214T093000Z" / "20261214T093000" / "20261214" as wall-clock milliseconds (the clock's numbers read as UTC). */
function readTime(value) {
  const m = String(value || '').trim().match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/i);
  if (!m) return null;
  return { wall: Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)), date: !m[4], utc: !!m[7] };
}

const formats = new Map();
/** How far a named time zone is ahead of UTC at a moment, in minutes; null when the name is not one this PC knows. */
function namedOffset(zone, utcMs) {
  if (!formats.has(zone)) {
    let f = null;
    try { f = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }); } catch { /* not a zone name */ }
    formats.set(zone, f);
  }
  const f = formats.get(zone);
  if (!f) return null;
  const p = Object.fromEntries(f.formatToParts(new Date(utcMs)).map((x) => [x.type, Number(x.value)]));
  return Math.round((Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - utcMs) / 60000);
}

const offsetMinutes = (text) => { const m = String(text || '').trim().match(/^([+-])(\d{2})(\d{2})/); return m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) : 0; };

/** The nth (1…, or -1 for the last) given weekday of a month, as wall-clock midnight. */
function nthWeekday(year, month, weekday, nth) {
  if (nth > 0) {
    const first = new Date(Date.UTC(year, month, 1)).getUTCDay();
    return Date.UTC(year, month, 1 + ((weekday - first + 7) % 7) + (nth - 1) * 7);
  }
  const days = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const last = new Date(Date.UTC(year, month, days)).getUTCDay();
  return Date.UTC(year, month, days - ((last - weekday + 7) % 7) + (nth + 1) * 7);
}

/** A time zone the file describes itself (VTIMEZONE): its summer and winter parts with their yearly change. */
function readZone(part) {
  return part.parts.filter((p) => p.name === 'STANDARD' || p.name === 'DAYLIGHT').map((p) => {
    const start = readTime(valueOf(p, 'DTSTART'));
    const rule = Object.fromEntries(valueOf(p, 'RRULE').split(';').map((x) => x.split('=')).filter((x) => x.length === 2).map(([k, v]) => [k.toUpperCase(), v]));
    const by = String(rule.BYDAY || '').match(/^(-?\d)([A-Z]{2})$/);
    return { offset: offsetMinutes(valueOf(p, 'TZOFFSETTO')), start: start ? start.wall : 0, yearly: rule.FREQ === 'YEARLY' && rule.BYMONTH && by ? { month: Number(rule.BYMONTH) - 1, nth: Number(by[1]), weekday: WEEKDAYS.indexOf(by[2]) } : null };
  }).filter((o) => Number.isFinite(o.offset));
}

/** Minutes ahead of UTC for a wall-clock time in a zone the file describes. */
function describedOffset(parts, wall) {
  let best = null;
  for (const o of parts) {
    let from = o.start;
    if (o.yearly) {
      const time = ((o.start % DAY) + DAY) % DAY; // zones are often described from the year 1601
      const year = new Date(wall).getUTCFullYear();
      const change = (y) => nthWeekday(y, o.yearly.month, o.yearly.weekday, o.yearly.nth) + time;
      from = change(year) <= wall ? change(year) : change(year - 1);
      if (from < o.start) continue; // this part did not exist yet
    } else if (from > wall) continue;
    if (!best || from > best.from) best = { from, offset: o.offset };
  }
  return best ? best.offset : parts.length ? parts[0].offset : 0;
}

/** A wall-clock time in a zone as a real moment. Zone: a name this PC knows, one the file describes, or none (this PC's own). */
function toMoment(wall, zone, zones) {
  if (zone === 'UTC') return wall;
  const guess = (offsetAt) => { const first = wall - offsetAt(wall) * 60000; return wall - offsetAt(first) * 60000; };
  if (zone && namedOffset(zone, wall) !== null) return guess((ms) => namedOffset(zone, ms));
  if (zone && zones.has(zone)) return wall - describedOffset(zones.get(zone), wall) * 60000;
  const d = new Date(wall);
  return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()).getTime();
}

/** "PT1H30M", "P1D", "-PT15M" in milliseconds. */
function readDuration(value) {
  const m = String(value || '').trim().match(/^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i);
  if (!m) return null;
  return (m[1] === '-' ? -1 : 1) * ((+m[2] || 0) * 7 * DAY + (+m[3] || 0) * DAY + (+m[4] || 0) * 3600000 + (+m[5] || 0) * 60000 + (+m[6] || 0) * 1000);
}

// ---------------------------------------------------------------- repeating entries

const daysIn = (year, month) => new Date(Date.UTC(year, month + 1, 0)).getUTCDate();

/** The days of one month that a rule's BYDAY / BYMONTHDAY name, as wall-clock midnights. */
function daysOfMonth(year, month, byDay, byMonthDay, fallbackDay) {
  const total = daysIn(year, month);
  let days = null;
  if (byDay.length) {
    days = [];
    for (const { nth, weekday } of byDay) {
      if (nth) { const at = nthWeekday(year, month, weekday, nth); if (new Date(at).getUTCMonth() === ((month % 12) + 12) % 12) days.push(at); } else for (let d = 1; d <= total; d++) if (new Date(Date.UTC(year, month, d)).getUTCDay() === weekday) days.push(Date.UTC(year, month, d));
    }
  }
  if (byMonthDay.length) {
    const named = byMonthDay.map((d) => (d > 0 ? d : total + 1 + d)).filter((d) => d >= 1 && d <= total).map((d) => Date.UTC(year, month, d));
    days = days ? days.filter((d) => named.includes(d)) : named;
  }
  if (!days) days = fallbackDay <= total ? [Date.UTC(year, month, fallbackDay)] : []; // no 31st in this month: no occurrence
  return [...new Set(days)].sort((a, b) => a - b);
}

/**
 * The starts of a repeating entry between two wall-clock times. A rule with parts this does not know (by hour, by
 * week number, by day of the year…) gives only the first start, rather than invented ones.
 * @param {(wall: number) => number} moment  wall-clock time to real moment, for an UNTIL given in UTC
 */
function occurrences(start, ruleText, from, to, moment = (w) => w) {
  if (!ruleText) return [start];
  const r = Object.fromEntries(String(ruleText).split(';').map((x) => x.split('=')).filter((x) => x.length === 2).map(([k, v]) => [k.toUpperCase(), v.toUpperCase()]));
  const interval = Math.max(1, Number(r.INTERVAL) || 1);
  if (!['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].includes(r.FREQ) || r.BYHOUR || r.BYMINUTE || r.BYSECOND || r.BYYEARDAY || r.BYWEEKNO) return [start];
  const count = Number(r.COUNT) > 0 ? Number(r.COUNT) : Infinity;
  const until = readTime(r.UNTIL);
  const byDay = String(r.BYDAY || '').split(',').filter(Boolean).map((d) => { const m = d.match(/^([+-]?\d{1,2})?([A-Z]{2})$/); return m && WEEKDAYS.includes(m[2]) ? { nth: Number(m[1]) || 0, weekday: WEEKDAYS.indexOf(m[2]) } : null; });
  if (byDay.includes(null)) return [start];
  const numbers = (text) => String(text || '').split(',').filter(Boolean).map(Number).filter(Number.isFinite);
  const byMonthDay = numbers(r.BYMONTHDAY);
  const byMonth = numbers(r.BYMONTH).map((m) => m - 1);
  const setPos = numbers(r.BYSETPOS);
  const time = ((start % DAY) + DAY) % DAY;
  const day0 = start - time;
  const s = new Date(day0);
  const weekStart = WEEKDAYS.includes(r.WKST) ? WEEKDAYS.indexOf(r.WKST) : 1;
  const pick = (days) => (setPos.length ? setPos.map((p) => (p > 0 ? days[p - 1] : days[days.length + p])).filter((d) => d !== undefined).sort((a, b) => a - b) : days);

  /** The days of period number p (p = 0 holds the first start). */
  const period = (p) => {
    if (r.FREQ === 'DAILY') {
      const d = day0 + p * interval * DAY;
      const okDay = !byDay.length || byDay.some((b) => b.weekday === new Date(d).getUTCDay());
      const okMonth = !byMonth.length || byMonth.includes(new Date(d).getUTCMonth());
      return okDay && okMonth ? [d] : [];
    }
    if (r.FREQ === 'WEEKLY') {
      const week = day0 - ((s.getUTCDay() - weekStart + 7) % 7) * DAY + p * interval * 7 * DAY;
      const days = (byDay.length ? byDay.map((b) => b.weekday) : [s.getUTCDay()]).map((w) => week + ((w - weekStart + 7) % 7) * DAY);
      return pick([...new Set(days)].sort((a, b) => a - b)).filter((d) => !byMonth.length || byMonth.includes(new Date(d).getUTCMonth()));
    }
    if (r.FREQ === 'MONTHLY') {
      const month = s.getUTCMonth() + p * interval;
      const year = s.getUTCFullYear() + Math.floor(month / 12);
      if (byMonth.length && !byMonth.includes(((month % 12) + 12) % 12)) return [];
      return pick(daysOfMonth(year, ((month % 12) + 12) % 12, byDay, byMonthDay, s.getUTCDate()));
    }
    const year = s.getUTCFullYear() + p * interval;
    const months = byMonth.length ? byMonth : [s.getUTCMonth()];
    return pick(months.flatMap((m) => daysOfMonth(year, m, byDay, byMonthDay, s.getUTCDate())).sort((a, b) => a - b));
  };

  // With no COUNT nothing before the window matters: start near it instead of walking through every year since.
  let p = 0;
  if (count === Infinity && from > start) {
    const unit = { DAILY: DAY, WEEKLY: 7 * DAY, MONTHLY: 31 * DAY, YEARLY: 366 * DAY }[r.FREQ] * interval;
    p = Math.max(0, Math.floor((from - start) / unit) - 1);
  }
  const out = [];
  let made = 0;
  if (p === 0) { out.push(start); made = 1; } // the first start always counts, also when the rule would not name it
  for (let turns = 0; turns < 50000 && made < count; turns++, p++) {
    let past = false;
    for (const d of period(p)) {
      const at = d + time;
      if (at <= start) continue;
      if (until && (until.utc ? moment(at) > until.wall : at > (until.date ? until.wall + DAY - 1 : until.wall))) { past = true; break; }
      if (at > to) { past = true; break; }
      made += 1;
      out.push(at);
      if (made >= count) break;
    }
    if (past) break;
  }
  return out.filter((at) => at >= from && at <= to);
}

// ---------------------------------------------------------------- entries

const MEETING_HOSTS = ['meet.google.com', 'zoom.us', 'teams.microsoft.com', 'teams.live.com', 'webex.com', 'whereby.com', 'meet.jit.si'];

/**
 * The address to join an online meeting, or ''. The service's own field (Microsoft's joinUrl, Google's conference entry)
 * counts when it is https; a link in the place or the notes only when its host is a known meeting service, since anyone
 * who sends an invitation writes those.
 */
function joinLink(own, ...texts) {
  const https = (u) => { try { const url = new URL(String(u).trim()); return url.protocol === 'https:' ? url : null; } catch { return null; } };
  const ownUrl = own && https(own);
  if (ownUrl) return ownUrl.href;
  for (const t of texts) {
    for (const m of String(t || '').matchAll(/https:\/\/[^\s"<>]+/gi)) {
      const url = https(m[0].replace(/[).,;]+$/, ''));
      if (url && MEETING_HOSTS.some((h) => url.hostname === h || url.hostname.endsWith(`.${h}`))) return url.href;
    }
  }
  return '';
}

const MEETING_LINK = /https?:\/\/[^\s"<>]*(?:meet\.google\.com|zoom\.us|teams\.microsoft\.com|teams\.live\.com|webex\.com|whereby\.com|meet\.jit\.si)[^\s"<>]*/i;
const mailOf = (value) => String(value || '').replace(/^mailto:/i, '').trim().toLowerCase();

/**
 * The entries of a calendar file between two moments, in the shape the rest of the app uses (see readEvent in calendar.js).
 * @param {string} text   the .ics file
 * @param {number} from   moment (ms)
 * @param {number} to     moment (ms)
 * @param {{ id?: string, address?: string }} [account]
 */
function eventsBetween(text, from, to, account = {}) {
  if (typeof text !== 'string' || text.length > MAX_BYTES) throw new Error('The calendar file is too large.');
  const calendar = readParts(text).parts.find((p) => p.name === 'VCALENDAR');
  if (!calendar) throw new Error('The address did not give a calendar file.');
  const zones = new Map(calendar.parts.filter((p) => p.name === 'VTIMEZONE').map((p) => [valueOf(p, 'TZID'), readZone(p)]));
  const calName = valueOf(calendar, 'X-WR-CALNAME').trim().toLowerCase();
  const mine = /^[^\s@]+@[^\s@]+$/.test(calName) ? calName : ''; // Google names a person's own calendar by their address
  const moment = (p) => { const t = readTime(p.value); return t ? { ...t, zone: t.utc ? 'UTC' : (p.params.TZID || '').replace(/^"|"$/g, '') } : null; };
  const vevents = calendar.parts.filter((p) => p.name === 'VEVENT');
  // A changed single occurrence of a repeating entry stands in the file as an entry of its own.
  const moved = new Map();
  for (const e of vevents) {
    const rid = prop(e, 'RECURRENCE-ID') && moment(prop(e, 'RECURRENCE-ID'));
    if (rid) { const uid = valueOf(e, 'UID'); if (!moved.has(uid)) moved.set(uid, new Set()); moved.get(uid).add(rid.date ? rid.wall : toMoment(rid.wall, rid.zone, zones)); }
  }
  const out = [];
  for (const e of vevents) {
    const start = prop(e, 'DTSTART') && moment(prop(e, 'DTSTART'));
    if (!start) continue;
    const endProp = prop(e, 'DTEND') && moment(prop(e, 'DTEND'));
    const at = (wall) => (start.date ? wall : toMoment(wall, start.zone, zones));
    const length = endProp ? (endProp.date ? endProp.wall : toMoment(endProp.wall, endProp.zone, zones)) - at(start.wall) : readDuration(valueOf(e, 'DURATION')) ?? (start.date ? DAY : 0);
    const uid = valueOf(e, 'UID');
    const single = !!prop(e, 'RECURRENCE-ID');
    const slack = Math.max(length, 0) + 2 * DAY; // wall clock and moment differ by a zone's offset at most
    let starts = single ? [start.wall] : occurrences(start.wall, valueOf(e, 'RRULE'), from - slack, to + slack, at);
    if (!single) {
      const extra = e.props.filter((p) => p.name === 'RDATE').flatMap((p) => p.value.split(',').map((v) => readTime(v))).filter(Boolean).map((t) => t.wall);
      const gone = new Set(e.props.filter((p) => p.name === 'EXDATE').flatMap((p) => p.value.split(',').map((v) => { const t = readTime(v); return t ? (t.date ? t.wall : toMoment(t.wall, t.utc ? 'UTC' : (p.params.TZID || '').replace(/^"|"$/g, ''), zones)) : null; })));
      const changed = moved.get(uid) || new Set();
      starts = [...new Set([...starts, ...extra])].filter((wall) => !gone.has(at(wall)) && !changed.has(at(wall)));
    }
    const organizer = prop(e, 'ORGANIZER');
    const attendees = e.props.filter((p) => p.name === 'ATTENDEE');
    const me = attendees.find((a) => mine && mailOf(a.value) === mine);
    const description = plain(valueOf(e, 'DESCRIPTION'));
    const place = plain(valueOf(e, 'LOCATION')).replace(/\n+/g, ', ');
    const alarm = e.parts.filter((p) => p.name === 'VALARM').map((a) => readDuration(valueOf(a, 'TRIGGER'))).find((ms) => ms !== null && ms <= 0);
    for (const wall of starts) {
      const begins = at(wall);
      const ends = begins + Math.max(length, 0);
      if (begins >= to || (ends <= from && !(begins >= from))) continue;
      out.push({
        id: `${uid || valueOf(e, 'SUMMARY')}|${begins}`,
        title: plain(valueOf(e, 'SUMMARY')) || '(no title)',
        start: begins,
        end: ends,
        allDay: start.date,
        cancelled: valueOf(e, 'STATUS').trim().toUpperCase() === 'CANCELLED',
        showAs: valueOf(e, 'TRANSP').trim().toUpperCase() === 'TRANSPARENT' ? 'free' : 'busy',
        response: me && String(me.params.PARTSTAT || '').toUpperCase() === 'DECLINED' ? 'declined' : me && String(me.params.PARTSTAT || '').toUpperCase() === 'TENTATIVE' ? 'tentativelyAccepted' : '',
        organizer: organizer ? plain(String(organizer.params.CN || '').replace(/^"|"$/g, '')) || mailOf(organizer.value) : '',
        byMe: !organizer || (!!mine && mailOf(organizer.value) === mine),
        others: attendees.filter((a) => mailOf(a.value) !== mine).map((a) => plain(String(a.params.CN || '').replace(/^"|"$/g, '')) || mailOf(a.value)).filter(Boolean),
        online: !!valueOf(e, 'X-GOOGLE-CONFERENCE') || MEETING_LINK.test(`${place} ${description}`),
        joinUrl: joinLink(valueOf(e, 'X-GOOGLE-CONFERENCE'), place, description),
        place: /^https?:\/\//i.test(place) ? '' : place,
        text: description.replace(/<[^>]+>/g, ' ').replace(/[ \t]+/g, ' ').slice(0, 300),
        reminderOn: alarm !== undefined,
        reminderMinutes: alarm !== undefined ? Math.round(-alarm / 60000) : 0,
        account: String(account.address || ''),
        accountId: String(account.id || ''),
        readOnly: true,
      });
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

/** The address as it will be fetched: webcal becomes https; plain http only for this PC itself. '' when it cannot be one. */
function cleanAddress(text) {
  const typed = String(text || '').trim().replace(/^webcals?:\/\//i, 'https://');
  try {
    const u = new URL(typed);
    if (u.protocol === 'https:' || (u.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(u.hostname))) return u.href;
  } catch { /* not an address */ }
  return '';
}

/** Fetch the calendar file. The address is a secret (anyone holding it can read the calendar): it is never logged. */
async function fetchCalendar(address, signal) {
  const url = cleanAddress(address);
  if (!url) throw new Error('That is not a calendar address (it starts with https:// or webcal://).');
  let res;
  try {
    res = await fetch(url, { headers: { Accept: 'text/calendar, text/plain;q=0.8', 'User-Agent': 'SpotlightAI/1.0 (Windows desktop assistant)' }, signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(20000)]) : AbortSignal.timeout(20000) });
  } catch (err) {
    throw new Error(err.name === 'TimeoutError' ? 'The calendar\'s server took too long to answer.' : 'The calendar\'s server could not be reached.');
  }
  if (res.status === 401 || res.status === 403 || res.status === 404) throw new Error('The server refused the address. A private calendar address stops working when it is reset; copy the current one.');
  if (!res.ok) throw new Error(`The calendar's server answered with error ${res.status}.`);
  if (Number(res.headers.get('content-length') || 0) > MAX_BYTES) throw new Error('The calendar file is too large.');
  const text = await res.text();
  if (!/BEGIN:VCALENDAR/i.test(text.slice(0, 2000))) throw new Error('The address did not give a calendar file. Use the calendar\'s private iCal address, not the page you see it on.');
  return text;
}

module.exports = { joinLink, MEETING_LINK, eventsBetween, occurrences, fetchCalendar, cleanAddress, readTime, readDuration, toMoment, readParts };
