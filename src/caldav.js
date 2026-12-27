'use strict';
/*
 * CalDAV: a calendar on a server that speaks the standard protocol (Spacemail's caldav.spacemail.com, Fastmail, Nextcloud, ...).
 * Three things only: find the user's calendars (discover), read the entries of a period (fetchEntries, handed to the
 * iCal reader), and add one entry (createEntry). Nothing here changes or deletes an existing entry, and nobody is invited.
 *
 * The password goes in a Basic header to the server the user named and to nowhere else: a redirect to another host is
 * refused, and plain http is allowed only to this PC (a test server). Neither the password nor a calendar's address is logged.
 */
const crypto = require('crypto');

const TIMEOUT = 20000;
const MAX_BYTES = 8 * 1024 * 1024;
const AGENT = 'SpotlightAI/1.0 (Windows desktop assistant)';

/** The server's address as the user typed it, made into an https address ('' when it is not one). */
function cleanServer(text) {
  let typed = String(text || '').trim();
  if (!typed) return '';
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(typed)) typed = `https://${typed}`;
  try {
    const u = new URL(typed);
    if (u.username || u.password) return '';
    if (u.protocol === 'https:' || (u.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(u.hostname))) { u.hash = ''; return u.href; }
  } catch { /* not an address */ }
  return '';
}

const basic = (user, password) => `Basic ${Buffer.from(`${user}:${password}`, 'utf8').toString('base64')}`;

/**
 * One request with the login, following redirects by hand: only to the same host, so the password cannot be handed on.
 * @returns {Promise<{status: number, text: string, url: string}>}
 */
async function dav(method, url, { user, password, body = '', depth = null, type = 'application/xml; charset=utf-8', headers = {} } = {}) {
  let target = url;
  for (let hop = 0; hop < 5; hop++) {
    let res;
    try {
      res = await fetch(target, {
        method,
        redirect: 'manual',
        headers: { Authorization: basic(user, password), 'User-Agent': AGENT, ...(body ? { 'Content-Type': type } : {}), ...(depth !== null ? { Depth: String(depth) } : {}), ...headers },
        body: body || undefined,
        signal: AbortSignal.timeout(TIMEOUT),
      });
    } catch (err) {
      throw new Error(err && err.name === 'TimeoutError' ? 'The calendar server took too long to answer.' : 'The calendar server could not be reached.');
    }
    if ([301, 302, 303, 307, 308].includes(res.status)) {
      const next = new URL(res.headers.get('location') || '', target);
      if (next.host !== new URL(target).host || !cleanServer(next.href)) throw new Error('The calendar server sent the request to another address, which is not followed (the password would go with it).');
      target = next.href;
      continue;
    }
    if (res.status === 401) throw Object.assign(new Error('The calendar server did not accept the address and password.'), { status: 401 });
    if (res.status === 403) throw Object.assign(new Error('The calendar server refused this (403).'), { status: 403 });
    const length = Number(res.headers.get('content-length') || 0);
    if (length > MAX_BYTES) throw new Error('The calendar server answered with too much data.');
    const text = await res.text();
    if (text.length > MAX_BYTES) throw new Error('The calendar server answered with too much data.');
    return { status: res.status, text, url: target };
  }
  throw new Error('The calendar server redirected too many times.');
}

// ---------------------------------------------------------------- reading the server's XML (names differ in prefix, so the prefix is ignored)

const decodeXml = (text) => String(text || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const tagPattern = (name) => `<(?:[\\w.-]+:)?${name}(?:\\s[^>]*)?(?:/>|>([\\s\\S]*?)</(?:[\\w.-]+:)?${name}>)`;
/** The text inside the first <name> of a piece of XML ('' when there is none). */
const inner = (xml, name) => { const m = new RegExp(tagPattern(name), 'i').exec(xml || ''); return m ? m[1] || '' : ''; };
const has = (xml, name) => new RegExp(`<(?:[\\w.-]+:)?${name}[\\s/>]`, 'i').test(xml || '');

/** The responses of a multistatus answer: [{ href, status, props }] where props is the XML of the propstat that said 200. */
function responses(xml) {
  const out = [];
  const re = new RegExp(tagPattern('response'), 'gi');
  let m;
  while ((m = re.exec(xml || ''))) {
    const block = m[1] || '';
    const href = decodeXml(inner(block, 'href')).trim();
    if (!href) continue;
    const okProps = [];
    const stats = new RegExp(tagPattern('propstat'), 'gi');
    let p;
    while ((p = stats.exec(block))) if (/\s200\b/.test(inner(p[1] || '', 'status'))) okProps.push(inner(p[1] || '', 'prop'));
    out.push({ href, status: inner(block, 'status'), props: okProps.join('\n') });
  }
  return out;
}

const resolve = (base, href) => { try { return new URL(href, base).href; } catch { return ''; } };
const sameHost = (a, b) => { try { return new URL(a).host === new URL(b).host; } catch { return false; } };

const PROPFIND = (props) => `<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:cs="http://calendarserver.org/ns/"><d:prop>${props}</d:prop></d:propfind>`;

/**
 * The calendars of this login: [{ url, name }]. Standard discovery: the server's address (or /.well-known/caldav) names the
 * user's principal, the principal names the calendar home, the home lists the calendars; only ones that take events count.
 */
async function discover(server, user, password) {
  const base = cleanServer(server);
  if (!base) throw new Error('That is not a server address. It looks like https://caldav.example.com/');
  if (!user || !password) throw new Error('The address and the password are both needed.');
  const login = { user, password };
  const ask = async (url, props, depth = 0) => {
    const res = await dav('PROPFIND', url, { ...login, body: PROPFIND(props), depth });
    if (res.status !== 207) { const err = new Error(`The calendar server answered with error ${res.status}.`); err.status = res.status; throw err; }
    return { list: responses(res.text), url: res.url };
  };
  // 1. the principal
  let principal = '';
  let from = base;
  for (const start of [base, resolve(base, '/.well-known/caldav')]) {
    try {
      const got = await ask(start, '<d:current-user-principal/><c:calendar-home-set/>');
      from = got.url;
      const mine = got.list.find((r) => has(r.props, 'calendar-home-set')) || got.list[0];
      if (mine && has(mine.props, 'calendar-home-set')) { // the address already is the principal
        principal = resolve(got.url, mine.href);
        break;
      }
      const cup = got.list.map((r) => inner(r.props, 'current-user-principal')).find(Boolean);
      const href = cup ? decodeXml(inner(cup, 'href')).trim() : '';
      if (href) { principal = resolve(got.url, href); break; }
    } catch (err) {
      if (err.status === 401) throw err;
      if (start !== base) throw err;
    }
  }
  if (!principal) throw new Error('The server did not say whose calendars these are. Check the server address.');
  if (!sameHost(base, principal) && !sameHost(from, principal)) throw new Error('The server pointed to another address, which is not followed.');
  // 2. the calendar home
  const homeAnswer = await ask(principal, '<c:calendar-home-set/>');
  const homeProps = homeAnswer.list.map((r) => r.props).find((p) => has(p, 'calendar-home-set')) || '';
  const homeHref = decodeXml(inner(inner(homeProps, 'calendar-home-set'), 'href')).trim();
  const home = homeHref ? resolve(homeAnswer.url, homeHref) : principal;
  if (!sameHost(base, home) && !sameHost(from, home)) throw new Error('The server pointed to another address, which is not followed.');
  // 3. the calendars
  const listed = await ask(home, '<d:resourcetype/><d:displayname/><c:supported-calendar-component-set/><cs:getctag/>', 1);
  const found = [];
  for (const r of listed.list) {
    if (!has(inner(r.props, 'resourcetype'), 'calendar')) continue;
    const comps = inner(r.props, 'supported-calendar-component-set');
    if (comps && !/name\s*=\s*["']VEVENT["']/i.test(comps)) continue; // a task list, not a calendar
    const url = resolve(listed.url, r.href);
    if (!url || !sameHost(home, url)) continue;
    found.push({ url, name: decodeXml(inner(r.props, 'displayname')).replace(/\s+/g, ' ').trim().slice(0, 60) });
  }
  if (!found.length) throw new Error('The server did not list any calendar for this login.');
  return found;
}

// ---------------------------------------------------------------- reading entries

const stamp = (ms) => new Date(ms).toISOString().replace(/[-:]|\.\d{3}/g, '');

/**
 * The entries of a calendar that touch a period, as ONE calendar text the iCal reader can take: the server's answers
 * are single-entry files, so their entries and time zones are put inside one VCALENDAR.
 */
async function fetchEntries(calendarUrl, user, password, from, to) {
  const body = `<?xml version="1.0" encoding="utf-8"?><c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop><c:calendar-data/></d:prop><c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT"><c:time-range start="${stamp(from)}" end="${stamp(to)}"/></c:comp-filter></c:comp-filter></c:filter></c:calendar-query>`;
  const res = await dav('REPORT', calendarUrl, { user, password, body, depth: 1 });
  if (res.status === 404) throw new Error('The calendar is no longer on the server.');
  if (res.status !== 207) throw new Error(`The calendar server answered with error ${res.status}.`);
  const texts = responses(res.text).map((r) => decodeXml(inner(r.props, 'calendar-data'))).filter((t) => /BEGIN:VCALENDAR/i.test(t));
  return mergeCalendars(texts);
}

/** Several one-entry calendar files as one: every VEVENT and every VTIMEZONE (once per zone) inside a single VCALENDAR. */
function mergeCalendars(texts) {
  const zones = new Map();
  const events = [];
  for (const text of texts) {
    const lines = String(text).replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n');
    let block = null;
    for (const line of lines) {
      const begin = /^BEGIN:(VEVENT|VTIMEZONE)\s*$/i.exec(line);
      if (!block && begin) { block = { kind: begin[1].toUpperCase(), lines: [line] }; continue; }
      if (block) {
        block.lines.push(line);
        if (new RegExp(`^END:${block.kind}\\s*$`, 'i').test(line)) {
          const joined = block.lines.join('\r\n');
          if (block.kind === 'VEVENT') events.push(joined);
          else { const id = (/^TZID:(.*)$/im.exec(joined) || [])[1] || String(zones.size); if (!zones.has(id)) zones.set(id, joined); }
          block = null;
        }
      }
    }
  }
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Spotlight AI//CalDAV//EN', ...zones.values(), ...events, 'END:VCALENDAR', ''].join('\r\n');
}

// ---------------------------------------------------------------- adding an entry

const escapeText = (text) => String(text || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

/** A content line cut at 75 bytes the way the format wants (continued lines start with a space). */
function fold(line) {
  const out = [];
  let current = '';
  for (const ch of line) {
    if (Buffer.byteLength(current + ch, 'utf8') > (out.length ? 74 : 75)) { out.push(current); current = ch; } else current += ch;
  }
  out.push(current);
  return out.join('\r\n ');
}

const dateOnly = (d) => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;

/** The entry as a calendar file. Times go as UTC moments (every server and client reads those); all-day entries as dates. Nobody is invited. */
function buildEntry({ title, start, end, allDay = false, place = '', notes = '', uid = `${crypto.randomUUID()}@spotlight-ai`, now = new Date() }) {
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Spotlight AI//CalDAV//EN', 'BEGIN:VEVENT',
    `UID:${uid}`, `DTSTAMP:${stamp(now.getTime())}`,
    ...(allDay ? [`DTSTART;VALUE=DATE:${dateOnly(start)}`, `DTEND;VALUE=DATE:${dateOnly(end)}`] : [`DTSTART:${stamp(start.getTime())}`, `DTEND:${stamp(end.getTime())}`]),
    `SUMMARY:${escapeText(String(title || '').trim().slice(0, 200))}`,
    ...(String(place).trim() ? [`LOCATION:${escapeText(String(place).trim().slice(0, 200))}`] : []),
    ...(String(notes).trim() ? [`DESCRIPTION:${escapeText(String(notes).trim().slice(0, 2000))}`] : []),
    'END:VEVENT', 'END:VCALENDAR',
  ];
  return { uid, text: `${lines.map(fold).join('\r\n')}\r\n` };
}

/** Put a new entry into a calendar. It never overwrites: a file with the same name already there makes the server refuse. */
async function createEntry(calendarUrl, user, password, entry) {
  const made = buildEntry(entry);
  const url = `${calendarUrl.replace(/\/?$/, '/')}${encodeURIComponent(made.uid)}.ics`;
  const res = await dav('PUT', url, { user, password, body: made.text, type: 'text/calendar; charset=utf-8', headers: { 'If-None-Match': '*' } });
  if (res.status === 201 || res.status === 204 || res.status === 200) return made.uid;
  if (res.status === 405 || res.status === 409 || res.status === 412) throw new Error('The calendar server refused the new entry (it may be read-only or the entry already exists).');
  throw new Error(`The calendar server did not take the entry (error ${res.status}).`);
}

module.exports = { cleanServer, discover, fetchEntries, createEntry, buildEntry, mergeCalendars, fold, responses, inner };
