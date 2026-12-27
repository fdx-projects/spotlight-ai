'use strict';
/*
 * The calendar of the Microsoft accounts signed in under /mail (Microsoft Graph, permission Calendars.Read: nothing
 * here can create, change or answer an event). Two uses: a card shortly before a meeting starts, and a list of
 * events for the model's list_events tool. The card is put together from the event's own facts, with no model, so
 * it also comes while a game has the graphics card.
 */
const fs = require('fs');
const ical = require('./ical');
const caldav = require('./caldav');
const { tokenSource, graphGet, graphPost, graphSend, noMailbox } = require('./msgraph');
const { whenText } = require('./reminders');

const DEFAULT_LEAD = 10; // minutes before the start, when the event has no reminder of its own
const LONGEST_LEAD = 60; // an event's own "remind me a day before" is not what a corner card is for
const LATE_MINUTES = 5; // a meeting that started this long ago still gets its card (the PC was asleep, the app just started)
const FIELDS = 'id,subject,start,end,isAllDay,isCancelled,showAs,organizer,attendees,isOnlineMeeting,onlineMeeting,location,bodyPreview,isReminderOn,reminderMinutesBeforeStart,responseStatus';

/** Graph gives times without a zone when asked for UTC: "2026-12-14T10:00:00.0000000". */
const utc = (value) => {
  const text = String((value && value.dateTime) || '');
  const ms = Date.parse(/[zZ]|[+-]\d\d:\d\d$/.test(text) ? text : `${text}Z`);
  return Number.isFinite(ms) ? ms : 0;
};

/** One event as the rest of the app uses it. */
function readEvent(e, account = {}) {
  const organizer = (e.organizer && e.organizer.emailAddress) || {};
  const mine = String(account.address || '').toLowerCase();
  const others = (e.attendees || [])
    .map((a) => (a && a.emailAddress) || {})
    .filter((a) => a.address && String(a.address).toLowerCase() !== mine)
    .map((a) => String(a.name || a.address).trim());
  return {
    id: String(e.id || ''),
    title: String(e.subject || '').trim() || '(no title)',
    start: utc(e.start),
    end: utc(e.end),
    allDay: !!e.isAllDay,
    cancelled: !!e.isCancelled,
    showAs: String(e.showAs || 'busy'),
    response: String((e.responseStatus && e.responseStatus.response) || ''),
    organizer: String(organizer.name || organizer.address || '').trim(),
    byMe: !!organizer.address && String(organizer.address).toLowerCase() === mine,
    others,
    online: !!e.isOnlineMeeting || !!(e.onlineMeeting && e.onlineMeeting.joinUrl),
    joinUrl: ical.joinLink(e.onlineMeeting && e.onlineMeeting.joinUrl, e.location && e.location.displayName, e.bodyPreview),
    place: String((e.location && e.location.displayName) || '').trim(),
    text: String(e.bodyPreview || '').replace(/\r/g, '').trim(),
    reminderOn: !!e.isReminderOn,
    reminderMinutes: Number(e.reminderMinutesBeforeStart) || 0,
    account: String(account.address || ''),
    accountId: String(account.id || ''),
  };
}

/** Why an event gets no card, or '' when it gets one. mode: meetings (with other people, or online) / all / off. */
function whyNoCard(event, mode = 'meetings') {
  if (mode === 'off') return 'calendar cards are off';
  if (event.cancelled) return 'cancelled';
  if (event.allDay) return 'an all-day entry';
  if (event.response === 'declined') return 'declined';
  if (event.showAs === 'free') return 'marked as free';
  if (mode !== 'all' && !event.others.length && !event.online) return 'not a meeting (nobody else in it)';
  return '';
}

/** How many minutes before the start the card comes. */
function leadMinutes(event, fallback = DEFAULT_LEAD) {
  if (event.reminderOn && event.reminderMinutes > 0) return Math.min(event.reminderMinutes, LONGEST_LEAD);
  return fallback;
}

/**
 * Whether the card the calendar shows before an entry starts already says what a reminder at this moment would: the
 * reminder is within a minute of the card's own moment (the entry's start minus the lead). Entries that carry their
 * own alarm are not judged here: this is for the ones the app added without one.
 */
function cardCovers(start, remindAt, leadMinutes) {
  return Number.isFinite(start) && Number.isFinite(remindAt) && Math.abs(start - leadMinutes * 60000 - remindAt) <= 60000;
}

const clock = (ms) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });

function people(event) {
  const names = event.byMe || !event.organizer ? event.others : [event.organizer, ...event.others.filter((n) => n !== event.organizer)];
  if (!names.length) return '';
  return names.length <= 3 ? `with ${names.join(', ')}` : `with ${names.slice(0, 2).join(', ')} and ${names.length - 2} others`;
}

/** The card for an event that is about to start: put together from its facts, no model needed. */
function cardFor(event, now = Date.now()) {
  const minutes = Math.round((event.start - now) / 60000);
  const starts = minutes > 1 ? `Starts in ${minutes} minutes, at ${clock(event.start)}` : minutes >= 0 ? `Starts now, at ${clock(event.start)}` : `Started at ${clock(event.start)}`;
  const where = event.place || (event.online ? 'online meeting' : '');
  const facts = [starts + (event.end > event.start ? ` (until ${clock(event.end)})` : ''), where, people(event)].filter(Boolean);
  return {
    id: `calendar:${event.accountId}:${event.id}:${event.start}`, // per account: two accounts can hold the same entry with different choices
    source: 'Calendar',
    from: event.byMe ? '' : event.organizer,
    title: event.title,
    when: `${whenText(new Date(event.start), new Date(now))} to ${clock(event.end)}`,
    summary: `${facts.join(' · ')}.`,
    // an online meeting: a Join button on the card; main opens this address itself, the page only names the card
    ...(event.joinUrl ? { open: event.joinUrl, openLabel: 'Join' } : {}),
    // what a follow-up question on the card can draw on
    text: [where && `Where: ${where}`, people(event) && `People: ${people(event)}`, event.text && `Notes in the entry:\n${event.text}`].filter(Boolean).join('\n') || '(the entry has no further text)',
  };
}

/** One line per event, for the model's list_events tool. */
function lineFor(event, now = Date.now()) {
  const day = new Date(event.start).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  const time = event.allDay ? 'all day' : `${clock(event.start)}-${clock(event.end)}`;
  const marks = [event.cancelled && 'cancelled', event.response === 'declined' && 'declined', event.response === 'tentativelyAccepted' && 'tentative', event.end < now && 'over'].filter(Boolean);
  return [`${day} ${time}`, event.title, event.place || (event.online ? 'online' : ''), people(event), marks.length ? `(${marks.join(', ')})` : ''].filter(Boolean).join(' | ');
}

// ---------------------------------------------------------------- adding an entry
// Which calendar an entry goes into is decided here, not by the model: only the user's own words can pick one.
// When they name none, nothing is added and the user is asked. The model's own choice is not taken: tried with
// Qwen3.5-9B it left the calendar out even for a dentist, and when it did choose it put a plain "call" into work.

const fold = (text) => String(text || '').toLowerCase().normalize('NFD').replace(/\p{M}+/gu, '').replace(/đ/g, 'd');
const wordsOf = (text) => fold(text).split(/[^a-z0-9]+/).filter(Boolean);

/** What an account's calendar is called: the name given in /mail, else "private" for Microsoft's own mail domains and "work" for the rest. */
function labelOf(account) {
  if (account && (account.kind === 'ical' || account.kind === 'caldav')) return wordsOf(account.address).join(' ').slice(0, 24) || 'other'; // a calendar read by its address goes by the name the user gave it
  const own = wordsOf(account && account.label).join(' ').slice(0, 24);
  return own || (/@(hotmail|outlook|live|msn|windowslive)\./i.test(String((account && account.address) || '')) ? 'private' : 'work');
}

/** Every word that names this account's calendar: its label, and for "work" or "private" the same in the user's languages. */
function namesOf(account, groups = {}) {
  const label = labelOf(account);
  const names = new Set(label.split(' '));
  for (const [key, list] of Object.entries(groups)) if (key !== 'calendar' && (key === label || list.includes(label))) for (const w of [key, ...list]) names.add(w);
  return names;
}

/**
 * The calendars a text names. A name counts next to the word "calendar" ("my work calendar", "calendar for work"), or
 * in a short answer ("work", "the private one"): "lunch after work" names none.
 */
function namedIn(text, accounts, groups = {}) {
  const words = wordsOf(text);
  const calendarWords = groups.calendar || ['calendar'];
  const at = words.map((w, i) => (calendarWords.some((c) => w.includes(c)) ? i : -1)).filter((i) => i >= 0);
  const short = words.length <= 4;
  const lower = String(text || '').toLowerCase();
  return accounts.filter((a) => {
    if (a.address && lower.includes(String(a.address).toLowerCase())) return true;
    const names = namesOf(a, groups);
    return words.some((w, i) => names.has(w) && (short || at.some((c) => Math.abs(c - i) <= 2)));
  });
}

/**
 * @param {object} o
 * @param {object[]} o.accounts   [{ id, address, label, write }]
 * @param {string} o.said         the calendar the model gave, if any
 * @param {string} o.userText     the user's latest words
 * @param {string} [o.earlier]    what the user said before that in this conversation
 * @param {object} o.groups       lang.calendars()
 * @returns {{account: object, how: 'named'|'only'} | {ask: object[]} | {error: string}}
 */
function chooseCalendar({ accounts = [], said = '', userText = '', earlier = '', groups = {} }) {
  const writable = accounts.filter((a) => a.write);
  if (!writable.length) return { error: 'No calendar can be added to yet. The user allows it per account under /mail ("Allow adding entries").' };
  const readOnly = (a) => ({ error: `The ${labelOf(a)} calendar (${a.address}) is read-only here. The user can allow adding entries to it under /mail.` });
  const named = namedIn(userText, accounts, groups);
  if (named.length === 1) return named[0].write ? { account: named[0], how: 'named' } : readOnly(named[0]);
  if (named.length > 1) return { ask: writable };
  if (accounts.length === 1) return { account: writable[0], how: 'only' };
  // The user named none in what they just said. The model's choice counts only when the user named that same
  // calendar earlier in this conversation ("…in my private calendar" / "what time?" / "at 15:00").
  const wanted = wordsOf(said).filter((w) => !(groups.calendar || ['calendar']).some((c) => w.includes(c)));
  const guess = wanted.length ? accounts.filter((a) => { const names = namesOf(a, groups); return wanted.some((w) => names.has(w)) || fold(said).includes(fold(a.address)); }) : [];
  if (guess.length === 1 && namedIn(earlier, accounts, groups).some((a) => a.id === guess[0].id)) return guess[0].write ? { account: guess[0], how: 'named' } : readOnly(guess[0]);
  return { ask: writable };
}

const two = (n) => String(n).padStart(2, '0');
const local = (d) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}:00`;
const clockOf = (text) => {
  const m = /^(\d{1,2})(?:[:.h](\d{2}))?\s*(am|pm)?$/i.exec(String(text || '').trim());
  if (!m) return null;
  let h = Number(m[1]);
  if (m[3]) h = (h % 12) + (/pm/i.test(m[3]) ? 12 : 0);
  return h <= 23 && Number(m[2] || 0) <= 59 ? { h, m: Number(m[2] || 0) } : null;
};

/**
 * The entry's start and end from the day (a Date at local midnight) and the clock times the model copied.
 * Without an end it lasts an hour. @returns {{start: Date, end: Date, allDay: boolean} | {error: string}}
 */
function eventTimes({ day, start, end, minutes, allDay }) {
  if (!day || Number.isNaN(day.getTime())) return { error: 'the day is missing' };
  const at = (c, plusDays = 0) => new Date(day.getFullYear(), day.getMonth(), day.getDate() + plusDays, c.h, c.m, 0);
  if (allDay || !String(start || '').trim()) {
    if (!allDay) return { error: 'the start time is missing: give "start" as HH:MM, or set all_day' };
    return { start: at({ h: 0, m: 0 }), end: at({ h: 0, m: 0 }, 1), allDay: true };
  }
  const from = clockOf(start);
  if (!from) return { error: `"${String(start).slice(0, 20)}" is not a time: give "start" as HH:MM` };
  let until = null;
  if (String(end || '').trim()) {
    const to = clockOf(end);
    if (!to) return { error: `"${String(end).slice(0, 20)}" is not a time: give "end" as HH:MM` };
    until = at(to);
    if (until <= at(from)) until = at(to, 1); // 22:00 to 01:00 ends the next day
  } else {
    const length = Number(minutes) > 0 ? Math.min(Number(minutes), 24 * 60) : 60;
    until = new Date(at(from).getTime() + length * 60000);
  }
  return { start: at(from), end: until, allDay: false };
}

/** "Friday, 18 December 2026, 14:00–15:00" */
function whenLine({ start, end, allDay }) {
  const day = (d) => d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const hm = (d) => `${two(d.getHours())}:${two(d.getMinutes())}`;
  if (allDay) return `${day(start)}, all day`;
  const sameDay = start.toDateString() === end.toDateString();
  return `${day(start)}, ${hm(start)}–${sameDay ? hm(end) : `${hm(end)} the next day`}`;
}

/**
 * The entries a description means, among those of one day: the ones whose title shares the most words with it
 * (a word counts when one begins with the other), narrowed by the start time when one is given.
 * @param {object[]} entries   each has `event` (readEvent's shape)
 */
function findEntries(entries, which, at = '') {
  const asked = wordsOf(which).filter((w) => w.length > 2);
  const score = (e) => { const title = wordsOf(e.event.title); return asked.filter((w) => title.some((t) => t.startsWith(w) || (t.length > 2 && w.startsWith(t)))).length; };
  let found = entries;
  if (asked.length) {
    const scored = entries.map((e) => ({ e, n: score(e) })).filter((s) => s.n > 0);
    const best = Math.max(0, ...scored.map((s) => s.n));
    found = scored.filter((s) => s.n === best).map((s) => s.e);
  }
  const time = clockOf(at);
  if (time && found.length > 1) {
    const same = found.filter((e) => { const d = new Date(e.event.start); return !e.event.allDay && d.getHours() === time.h && d.getMinutes() === time.m; });
    if (same.length) found = same;
  }
  return found;
}

/** When an entry is, as the app's own Dates: an all-day entry comes from Microsoft as midnight UTC. */
function timesOf(event) {
  if (!event.allDay) return { start: new Date(event.start), end: new Date(event.end), allDay: false };
  const day = (ms) => { const d = new Date(ms); return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()); };
  return { start: day(event.start), end: day(event.end), allDay: true };
}

/**
 * An entry's new times: what was not asked for stays (the day, the start, the length).
 * @returns {{start: Date, end: Date, allDay: boolean} | {error: string}}
 */
function movedTimes(event, { day = null, start = '', end = '', minutes = 0 }) {
  const was = timesOf(event);
  const onDay = day || new Date(was.start.getFullYear(), was.start.getMonth(), was.start.getDate());
  if (was.allDay && !String(start).trim()) return eventTimes({ day: onDay, allDay: true });
  const hm = (d) => `${two(d.getHours())}:${two(d.getMinutes())}`;
  const length = Number(minutes) > 0 ? Number(minutes) : was.allDay ? 60 : Math.max(1, Math.round((event.end - event.start) / 60000));
  return eventTimes({ day: onDay, start: String(start).trim() || hm(was.start), end, minutes: length });
}

/** Only what changes, as Microsoft Graph takes it. */
function changeBody({ title = '', times = null, place = null, zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' }) {
  return {
    ...(String(title).trim() ? { subject: String(title).trim().slice(0, 200) } : {}),
    ...(times ? { start: { dateTime: local(times.start), timeZone: zone }, end: { dateTime: local(times.end), timeZone: zone }, isAllDay: !!times.allDay } : {}),
    ...(place !== null && String(place).trim() ? { location: { displayName: String(place).trim().slice(0, 200) } } : {}),
  };
}

/** The entry as Microsoft Graph takes it. Nobody is invited: an entry made here never sends anything to other people. */
function eventBody({ title, start, end, allDay, place = '', notes = '', zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' }) {
  return {
    subject: String(title || '').trim().slice(0, 200),
    start: { dateTime: local(start), timeZone: zone },
    end: { dateTime: local(end), timeZone: zone },
    isAllDay: !!allDay,
    ...(String(place).trim() ? { location: { displayName: String(place).trim().slice(0, 200) } } : {}),
    ...(String(notes).trim() ? { body: { contentType: 'text', content: String(notes).trim().slice(0, 2000) } } : {}),
  };
}

class CalendarWatch {
  /**
   * @param {object} o
   * @param {() => string} o.clientId
   * @param {() => object[]} o.accounts                 the Microsoft accounts: [{ id, address }]
   * @param {(account: object) => string} o.token       the stored refresh token
   * @param {(account: object, refreshToken: string) => void} o.saveToken
   * @param {(account: object) => Promise<string>} [o.access]   the tokenSource shared with the mail watcher
   * @param {(card: object, event: object) => void} o.onDue   an event is about to start
   * @param {(account: object) => string} [o.mode]   meetings / all / off, for each account
   * @param {() => number} [o.lead]   minutes before the start, for events without a reminder of their own
   */
  constructor({ clientId, accounts, token, saveToken, access, address = () => '', onDue, stateFile = '', dav = () => null, mode = () => 'meetings', lead = () => DEFAULT_LEAD, log = () => {}, fetchMs = 5 * 60000, checkMs = 20000, now = () => Date.now() }) {
    Object.assign(this, { clientId, accounts, token, saveToken, onDue, stateFile, dav, mode, lead, log, fetchMs, checkMs, now });
    this.address = address; // (account) => the private address of a calendar that is read by its address
    this.files = new Map(); // account id -> { text, at }: such a calendar's file, kept for a few minutes
    this.access = access || tokenSource({ clientId, token, saveToken });
    this.events = new Map(); // account id -> events of the next day
    this.status = new Map(); // account id -> '' | what went wrong
    this.shown = []; // card ids already shown, so a restart does not repeat them
    try { this.shown = JSON.parse(fs.readFileSync(stateFile, 'utf8')).shown || []; } catch { /* first run */ }
    this.timers = [];
  }

  start() {
    if (this.timers.length) return;
    const every = (ms, work) => { const t = setInterval(() => work().catch((err) => this.log(`calendar: ${err.message}`)), ms); if (t.unref) t.unref(); this.timers.push(t); };
    every(this.fetchMs, () => this.fetch());
    every(this.checkMs, async () => this.check());
    this.fetch().then(() => this.check()).catch((err) => this.log(`calendar: ${err.message}`));
  }

  stop() {
    for (const t of this.timers) clearInterval(t);
    this.timers = [];
  }

  /** Accounts changed (one added or removed): look again now. */
  refresh() {
    const ids = new Set(this.accounts().map((a) => a.id));
    for (const id of [...this.events.keys()]) if (!ids.has(id)) { this.events.delete(id); this.status.delete(id); }
    for (const id of [...this.files.keys()]) if (!ids.has(id)) this.files.delete(id);
    if (this.timers.length) this.fetch().then(() => this.check()).catch((err) => this.log(`calendar: ${err.message}`));
  }

  /** The events of one account between two moments, soonest first. */
  async between(account, from, to) {
    if (account.kind === 'caldav') {
      // A calendar on a CalDAV server: the server picks the entries of the period, the iCal reader works out repeats and times.
      const login = this.dav(account);
      if (!login) throw new Error('its address and password are not available');
      const text = await caldav.fetchEntries(login.calendarUrl, login.user, login.password, from, to);
      return ical.eventsBetween(text, from, to, account).slice(0, 200);
    }
    if (account.kind === 'ical') {
      // The whole calendar is one file: fetch it at most every few minutes, and work out the entries from it.
      const kept = this.files.get(account.id);
      let text = kept && this.now() - kept.at < Math.min(this.fetchMs, 5 * 60000) - 5000 ? kept.text : '';
      if (!text) {
        text = await ical.fetchCalendar(this.address(account));
        this.files.set(account.id, { text, at: this.now() });
      }
      return ical.eventsBetween(text, from, to, account).slice(0, 200);
    }
    const query = new URLSearchParams({ startDateTime: new Date(from).toISOString(), endDateTime: new Date(to).toISOString(), $orderby: 'start/dateTime', $top: '50', $select: FIELDS });
    const page = await graphGet(`/me/calendarView?${query}`, await this.access(account), { Prefer: 'outlook.timezone="UTC"' });
    return (page.value || []).map((e) => readEvent(e, account)).filter((e) => e.id && e.start).sort((a, b) => a.start - b.start);
  }

  /** Read the next day of every account. A failing account is said once and tried again at the next turn. */
  async fetch() {
    for (const account of this.accounts()) {
      if (this.mode(account) === 'off') { this.events.delete(account.id); this.status.delete(account.id); continue; }
      try {
        this.events.set(account.id, await this.between(account, this.now() - LATE_MINUTES * 60000, this.now() + 24 * 3600000));
        if (this.status.get(account.id) !== '') this.log(`calendar: ${account.address} read (${this.events.get(account.id).length} in the next 24 hours)`);
        this.status.set(account.id, '');
      } catch (err) {
        const why = err.status === 403 ? 'the sign-in does not include the calendar; remove the account and sign in again' : (await noMailbox(err, await this.access(account).catch(() => ''))) ? 'no Microsoft mailbox, so no calendar to read' : err.message;
        if (this.status.get(account.id) !== why) this.log(`calendar: ${account.address}: ${why}`);
        this.status.set(account.id, why);
      }
    }
  }

  /** Show the card of every event whose moment has come. */
  check() {
    const now = this.now();
    const accounts = new Map(this.accounts().map((a) => [a.id, a]));
    for (const [id, events] of this.events) {
      const mode = accounts.has(id) ? this.mode(accounts.get(id)) : 'off';
      if (mode === 'off') continue;
      for (const event of events) {
        const card = cardFor(event, now);
        if (this.shown.includes(card.id)) continue;
        if (now < event.start - leadMinutes(event, this.lead()) * 60000 || now > event.start + LATE_MINUTES * 60000) continue;
        this.shown.push(card.id);
        if (this.shown.length > 200) this.shown.splice(0, this.shown.length - 200);
        if (this.stateFile) { try { fs.writeFileSync(this.stateFile, JSON.stringify({ shown: this.shown })); } catch { /* shown again after a restart at worst */ } }
        const why = whyNoCard(event, mode);
        if (why) { this.log(`calendar: no card for "${event.title.slice(0, 60)}" (${why})`); continue; }
        this.onDue(card, event);
      }
    }
  }

  /** Add an entry to one account's own calendar. Needs the account's permission to write (asked for in /mail). */
  async create(account, entry) {
    if (account.kind === 'caldav') {
      const login = this.dav(account);
      if (!login) throw new Error('its address and password are not available');
      const uid = await caldav.createEntry(login.calendarUrl, login.user, login.password, entry);
      this.refresh();
      return uid;
    }
    let made;
    try {
      made = await graphPost('/me/events', await this.access(account), eventBody(entry));
    } catch (err) {
      if (err.status === 403) throw new Error(`Microsoft did not allow adding to ${account.address}: the sign-in covers reading only. Allow adding entries for it under /mail.`);
      throw err;
    }
    this.refresh(); // so its card and the day's list know about it
    return String((made && made.id) || '');
  }

  /** Change one entry (title, time, place) or, with no changes given, delete it. */
  async alter(account, id, changes = null) {
    try {
      await graphSend(changes ? 'PATCH' : 'DELETE', `/me/events/${encodeURIComponent(id)}`, await this.access(account), changes ? changeBody(changes) : undefined);
    } catch (err) {
      if (err.status === 403) throw new Error(`Microsoft did not allow changing ${account.address}'s calendar: the sign-in covers reading only. Allow adding entries for it under /mail.`);
      throw err;
    }
    this.refresh();
  }

  /** Every account's entries between two moments, each with the account it is in. */
  async entries(from, to) {
    const found = [];
    const problems = [];
    for (const account of this.accounts()) {
      try { for (const event of await this.between(account, from, to)) found.push({ event, account }); } catch (err) { problems.push(`${account.address}: ${err.message}`); }
    }
    return { entries: found.sort((a, b) => a.event.start - b.event.start), problems };
  }

  /** For the model's tool: every account's events between two moments, or the reasons none could be read. */
  async list(from, to) {
    const events = [];
    const problems = [];
    for (const account of this.accounts()) {
      try { events.push(...await this.between(account, from, to)); } catch (err) { problems.push(`${account.address}: ${err.message}`); }
    }
    return { events: events.sort((a, b) => a.start - b.start), problems };
  }
}

module.exports = { cardCovers, CalendarWatch, readEvent, whyNoCard, leadMinutes, cardFor, lineFor, DEFAULT_LEAD, labelOf, namesOf, namedIn, chooseCalendar, eventTimes, whenLine, eventBody, findEntries, timesOf, movedTimes, changeBody };
