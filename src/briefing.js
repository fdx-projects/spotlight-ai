'use strict';
/*
 * The day on one card: today's calendar, the tasks that are due, today's reminders and the unread mail.
 * It is put together from the facts themselves, with no model: nothing is summarized, so nothing can be left out or
 * made up, and it needs no graphics card. main.js gathers the facts and decides when; this file words the card.
 */
const pad = (n) => String(n).padStart(2, '0');
const clock = (ms) => { const d = new Date(ms); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const WINDOW_MS = 5 * 3600000; // a PC switched on at noon still gets the morning's card; in the evening it would be noise

/** "08:00" -> minutes after midnight; -1 for off or anything else. */
function timeOf(setting) {
  const m = /^(\d{1,2})[:.](\d{2})$/.exec(String(setting || '').trim());
  return m && +m[1] <= 23 && +m[2] <= 59 ? +m[1] * 60 + +m[2] : -1;
}

/** Is it time for today's card? From the set time on, for five hours, once a day. */
function due(setting, shownDay, now = new Date()) {
  const minutes = timeOf(setting);
  if (minutes < 0 || shownDay === dayKey(now)) return false;
  const at = new Date(now.getFullYear(), now.getMonth(), now.getDate(), Math.floor(minutes / 60), minutes % 60, 0).getTime();
  return now.getTime() >= at && now.getTime() - at < WINDOW_MS;
}

const few = (lines, most, rest) => (lines.length > most ? [...lines.slice(0, most), `(${rest(lines.length - most)})`] : lines);

/**
 * The card. A part that is null was not asked for (no calendar or no mail account is set up) and gets no heading.
 * @param {object} o
 * @param {Date} o.now
 * @param {object[]|null} o.events     today's calendar entries (calendar.js readEvent), or null
 * @param {string[]} [o.problems]      calendars that could not be read
 * @param {object[]} o.tasks           the open tasks, soonest deadline first
 * @param {(task: object, now: Date) => string} o.dueText
 * @param {object[]} o.reminders       the waiting reminders ({ text, at, repeat })
 * @param {object[]|null} o.boxes      unread mail per inbox ({ account, mails, more, error }), or null
 * @returns {object} the card; `empty` is true when there is nothing on it
 */
function card({ now = new Date(), events = null, problems = [], tasks = [], dueText = () => '', reminders = [], boxes = null }) {
  const today = dayKey(now);
  const tomorrow = dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1));
  const endOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime();
  const parts = [];
  const more = []; // what a follow-up question can draw on beyond the card's own lines
  let count = 0;

  if (events) {
    const mine = events.filter((e) => !e.cancelled && e.response !== 'declined');
    const lines = mine.map((e) => {
      const where = e.place || (e.online ? 'online' : '');
      const over = !e.allDay && e.end < now.getTime() ? ' (over)' : '';
      return `• ${e.allDay ? 'All day' : `${clock(e.start)}–${clock(e.end)}`}  ${e.title || '(no title)'}${where ? ` · ${where}` : ''}${over}`;
    });
    count += lines.length;
    if (lines.length) parts.push(['Calendar', ...few(lines, 8, (n) => `${n} more`)]);
    else if (!problems.length) parts.push(['Calendar', 'Nothing in the calendar today.']);
    if (problems.length) parts.push(['Calendar', `Could not be read: ${problems.join(' ')}`]);
    for (const e of mine) if (e.text || (e.others || []).length) more.push(`Calendar entry "${e.title}": ${[e.organizer && `organizer ${e.organizer}`, (e.others || []).length && `with ${e.others.join(', ')}`, e.text].filter(Boolean).join('; ')}`);
  }

  const soon = tasks.filter((t) => t.date && t.date <= tomorrow);
  if (tasks.length) {
    const lines = soon.map((t) => `• ${t.text}${dueText(t, now) ? ` — ${dueText(t, now)}` : ''}${t.from ? ` (${t.from})` : ''}`);
    const others = tasks.length - soon.length;
    count += soon.length;
    if (lines.length) parts.push(['Tasks', ...few(lines, 6, (n) => `${n} more due`), ...(others ? [`(${plural(others, 'more task')} on the list · /tasks)`] : [])]);
    else parts.push(['Tasks', `${plural(tasks.length, 'open task')}, none due today or tomorrow · /tasks`]);
  }

  const todays = reminders.filter((r) => r.at < endOfDay).sort((a, b) => a.at - b.at);
  if (todays.length) {
    count += todays.length;
    parts.push(['Reminders', ...few(todays.map((r) => `• ${clock(r.at)}  ${r.text}`), 6, (n) => `${n} more`)]);
  }

  if (boxes) {
    const mails = boxes.flatMap((b) => (b.mails || []).map((m) => ({ ...m, account: b.account }))).sort((a, b) => (b.date ? b.date.getTime() : 0) - (a.date ? a.date.getTime() : 0));
    const failed = boxes.filter((b) => b.error);
    const atLeast = boxes.some((b) => b.more);
    count += mails.length;
    const lines = [];
    if (mails.length) lines.push(`${atLeast ? 'More than ' : ''}${mails.length} unread:`, ...few(mails.map((m) => `• ${m.from || m.address || 'Someone'} — ${m.subject}`), 5, (n) => `${n} more`));
    else if (failed.length < boxes.length) lines.push('No unread mail.');
    for (const b of failed) lines.push(`${b.account} could not be read: ${b.error}`);
    if (lines.length) parts.push(['Mail', ...lines]);
    for (const m of mails.slice(0, 8)) more.push(`Unread mail from ${m.from || m.address} to ${m.account}, "${m.subject}": ${String(m.text || '').replace(/\s+/g, ' ').trim().slice(0, 400)}`);
  }

  const date = now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
  const summary = parts.length ? parts.map(([head, ...lines]) => `${head}\n${lines.join('\n')}`).join('\n\n') : 'Nothing is waiting: no tasks and no reminders for today.';
  return {
    id: `briefing:${today}`,
    source: 'Today',
    title: date,
    summary,
    text: [`The user's day, ${date}, as shown on the card:`, summary, ...(more.length ? ['Details:', ...more] : [])].join('\n'),
    stayMs: 3 * 60000,
    placeholder: 'Ask about today',
    empty: count === 0,
  };
}

module.exports = { card, due, timeOf, dayKey };
