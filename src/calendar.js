'use strict';
/*
 * The calendar of the Microsoft accounts signed in under /mail (Microsoft Graph, permission Calendars.Read: nothing
 * here can create, change or answer an event). Two uses: a card shortly before a meeting starts, and a list of
 * events for the model's list_events tool. The card is put together from the event's own facts, with no model, so
 * it also comes while a game has the graphics card.
 */
const fs = require('fs');
const { tokenSource, graphGet } = require('./msgraph');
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
  constructor({ clientId, accounts, token, saveToken, access, onDue, stateFile = '', mode = () => 'meetings', lead = () => DEFAULT_LEAD, log = () => {}, fetchMs = 5 * 60000, checkMs = 20000, now = () => Date.now() }) {
    Object.assign(this, { clientId, accounts, token, saveToken, onDue, stateFile, mode, lead, log, fetchMs, checkMs, now });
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
    if (this.timers.length) this.fetch().then(() => this.check()).catch((err) => this.log(`calendar: ${err.message}`));
  }

  /** The events of one account between two moments, soonest first. */
  async between(account, from, to) {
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
        const why = err.status === 403 ? 'the sign-in does not include the calendar; remove the account and sign in again' : err.message;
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

module.exports = { CalendarWatch, readEvent, whyNoCard, leadMinutes, cardFor, lineFor, DEFAULT_LEAD };
