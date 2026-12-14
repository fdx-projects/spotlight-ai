'use strict';
/*
 * Reminders and timers: a list in the data folder, a Windows notification when one is due.
 * One that came due while the app was closed is shown at the next start.
 * A repeating one (every hour, day, weekday, week, month or year, or every so many of them: "every 2 hours", "every second
 * week") moves on to its next time when shown.
 */
const fs = require('fs');

const MAX = 50;
const REPEATS = ['hourly', 'daily', 'weekdays', 'weekly', 'monthly', 'yearly'];
const MOST_EVERY = { hourly: 24, daily: 31, weekly: 52, monthly: 24, yearly: 10 };

/** How many units between two times: 1 unless the repeat takes a count (not weekdays) and a whole number of 2 or more is given. */
function everyOf(repeat, every) {
  const n = Number(every);
  return MOST_EVERY[repeat] && Number.isInteger(n) && n >= 2 && n <= MOST_EVERY[repeat] ? n : 1;
}
const pad = (n) => String(n).padStart(2, '0');
const daysIn = (year, month) => new Date(year, month + 1, 0).getDate();

/** '' for none, the repeat's name, or null when the word is not one of them. */
function repeatOf(word) {
  const w = String(word || '').trim().toLowerCase();
  if (!w || w === 'none' || w === 'once' || w === 'no') return '';
  return REPEATS.includes(w) ? w : null;
}

/**
 * The next time of a repeating reminder after `now`, on the clock time it was set for. A monthly one set for the 31st
 * comes on the last day of a shorter month. @param {{at: number, repeat: string, dom?: number, every?: number}} item
 */
function nextTime(item, now = Date.now()) {
  const d = new Date(item.at);
  const dom = item.dom || d.getDate();
  const n = everyOf(item.repeat, item.every);
  let steps = 0;
  do {
    if (item.repeat === 'hourly') d.setTime(d.getTime() + n * 3600000);
    else if (item.repeat === 'weekly') d.setDate(d.getDate() + 7 * n);
    else if (item.repeat === 'weekdays') do { d.setDate(d.getDate() + 1); } while (d.getDay() % 6 === 0);
    else if (item.repeat === 'monthly' || item.repeat === 'yearly') {
      const month = d.getMonth() + (item.repeat === 'monthly' ? 1 : 12) * n;
      d.setDate(1);
      d.setMonth(month);
      d.setDate(Math.min(dom, daysIn(d.getFullYear(), d.getMonth())));
    } else d.setDate(d.getDate() + n);
  } while (d.getTime() <= now && ++steps < 40000);
  return d.getTime();
}

/** "every Monday", "every month on day 14", "every 2 hours", "every 2 weeks on Monday" */
function repeatText(item) {
  const d = new Date(item.at);
  const n = everyOf(item.repeat, item.every);
  const every = (one, many) => (n === 1 ? `every ${one}` : `every ${n} ${many}`);
  if (item.repeat === 'hourly') return every('hour', 'hours');
  if (item.repeat === 'daily') return every('day', 'days');
  if (item.repeat === 'weekdays') return 'every weekday';
  if (item.repeat === 'weekly') return n === 1 ? `every ${d.toLocaleDateString('en-GB', { weekday: 'long' })}` : `every ${n} weeks on ${d.toLocaleDateString('en-GB', { weekday: 'long' })}`;
  if (item.repeat === 'monthly') return `${every('month', 'months')} on day ${item.dom || d.getDate()}`;
  if (item.repeat === 'yearly') return `${every('year', 'years')} on ${item.dom || d.getDate()} ${d.toLocaleDateString('en-GB', { month: 'long' })}`;
  return '';
}

/**
 * When is it for? `at` is local time, "15:00" (the next time the clock shows it, or on `day` when one is given)
 * or "2026-12-14T09:00"; `minutes` counts from now. With `repeat`, a first time that has passed moves on to the next.
 * @param {{at?: string, minutes?: number, day?: Date, repeat?: string}} o
 * @returns {Date|string} the moment, or what is wrong
 */
function resolveTime({ at, minutes, day, repeat }, now = new Date()) {
  const passed = (when) => (repeat ? new Date(nextTime({ at: when.getTime(), repeat }, now.getTime())) : `That time has passed (it is ${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())} now).`);
  if (repeat && repeat !== 'hourly' && !String(at || '').trim()) return 'A repeating reminder needs "at": the time of day as HH:MM.';
  if (minutes !== undefined && minutes !== null && minutes !== '') {
    const n = Number(minutes);
    if (!Number.isFinite(n) || n <= 0 || n > 525600) return 'in_minutes must be a number of minutes from now, more than 0 and at most a year.';
    return new Date(now.getTime() + Math.round(n * 60000));
  }
  const text = String(at || '').trim();
  let m = text.match(/^(\d{1,2})[:.](\d{2})$/);
  if (m) {
    if (+m[1] > 23 || +m[2] > 59) return 'That is not a time of day.';
    if (day) {
      const when = new Date(day.getFullYear(), day.getMonth(), day.getDate(), +m[1], +m[2], 0);
      return when <= now ? passed(when) : when;
    }
    const when = new Date(now.getFullYear(), now.getMonth(), now.getDate(), +m[1], +m[2], 0);
    if (when <= now) when.setDate(when.getDate() + 1);
    return when;
  }
  m = text.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (m) {
    const when = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], 0);
    if (Number.isNaN(when.getTime()) || when.getMonth() !== +m[2] - 1) return 'That is not a date.';
    return when <= now ? passed(when) : when;
  }
  return 'Give "at" as HH:MM (24-hour, local time) or as YYYY-MM-DDTHH:MM, or give in_minutes.';
}

/** "today 15:00 (in 2 h 10 min)" */
function whenText(date, now = new Date()) {
  const days = Math.round((new Date(date.getFullYear(), date.getMonth(), date.getDate()) - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
  const day = days === 0 ? 'today' : days === 1 ? 'tomorrow' : date.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
  const mins = Math.max(0, Math.round((date - now) / 60000));
  const span = mins < 1 ? 'less than a minute' : mins < 60 ? `${mins} min` : mins < 1440 ? `${Math.floor(mins / 60)} h${mins % 60 ? ` ${mins % 60} min` : ''}` : `${Math.round(mins / 1440)} days`;
  return `${day} ${pad(date.getHours())}:${pad(date.getMinutes())} (in ${span})`;
}

/** "1 h 30 min" for a number of seconds. */
function spanText(seconds) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return [h && `${h} h`, m && `${m} min`, s && `${s} s`].filter(Boolean).join(' ') || '0 s';
}

class Reminders {
  /** @param {{file: string, notify: (r: {text: string, at: number, late: boolean, repeat?: string}) => void, log?: Function}} o */
  constructor({ file, notify, log = () => {} }) {
    Object.assign(this, { file, notify, log });
    this.items = [];
    this.timer = null;
    this.nextId = 1;
  }

  start() {
    try {
      const saved = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      this.items = (Array.isArray(saved) ? saved : []).filter((r) => r && Number.isFinite(r.at) && typeof r.text === 'string').slice(0, MAX);
    } catch { this.items = []; }
    for (const r of this.items) { if (!REPEATS.includes(r.repeat)) delete r.repeat; if (r.every !== undefined && everyOf(r.repeat, r.every) === 1) delete r.every; }
    this.nextId = this.items.reduce((n, r) => Math.max(n, Number(r.id) || 0), 0) + 1;
    this.schedule();
  }

  save() {
    try { fs.writeFileSync(this.file, JSON.stringify(this.items, null, 2)); } catch (err) { this.log(`reminders: could not save: ${err.message}`); }
  }

  list() {
    return [...this.items].sort((a, b) => a.at - b.at);
  }

  /** @param {string} [repeat] hourly | daily | weekdays | weekly | monthly | yearly  @param {number} [every] that many units apart */
  add(text, when, repeat = '', every = 1) {
    if (this.items.length >= MAX) return null;
    const first = new Date(when.getTime());
    if (repeat === 'weekdays') while (first.getDay() % 6 === 0) first.setDate(first.getDate() + 1); // set on a weekend: Monday is the first
    const item = { id: this.nextId++, text: String(text || '').replace(/\s+/g, ' ').trim().slice(0, 200) || 'Reminder', at: first.getTime() };
    if (REPEATS.includes(repeat)) {
      item.repeat = repeat;
      if (repeat === 'monthly' || repeat === 'yearly') item.dom = first.getDate(); // kept, so the 31st stays the 31st after a short month
      if (everyOf(repeat, every) > 1) item.every = everyOf(repeat, every);
    }
    this.items.push(item);
    this.save();
    this.schedule();
    return item;
  }

  cancel(id) {
    const at = this.items.findIndex((r) => String(r.id) === String(id));
    if (at < 0) return null;
    const [gone] = this.items.splice(at, 1);
    this.save();
    this.schedule();
    return gone;
  }

  schedule() {
    clearTimeout(this.timer);
    this.timer = null;
    const now = Date.now();
    const due = this.items.filter((r) => r.at <= now + 500);
    if (due.length) {
      this.items = this.items.filter((r) => r.repeat || !due.includes(r));
      const show = due.map((r) => ({ text: r.text, at: r.at, late: now - r.at > 90000, repeat: r.repeat || '' }));
      for (const r of due) if (r.repeat) r.at = nextTime(r, now); // one missed several times over is shown once
      this.save();
      for (const r of show) {
        try { this.notify(r); } catch (err) { this.log(`reminders: ${err.message}`); }
      }
    }
    const next = this.items.reduce((min, r) => Math.min(min, r.at), Infinity);
    if (next !== Infinity) {
      this.timer = setTimeout(() => this.schedule(), Math.min(next - Date.now(), 2 ** 31 - 1)); // a timer cannot wait longer than 24 days
      if (this.timer.unref) this.timer.unref();
    }
  }

  stop() {
    clearTimeout(this.timer);
    this.timer = null;
  }
}

/**
 * Does the day the model named say when a repeating reminder starts? For "every day" and "every weekday" a weekday name
 * does not: asked for "every weekday at 8:30" on a Monday morning, the model gave day "monday" and the first one came a
 * week later instead of the next morning. Such a reminder starts the next time the clock shows its time.
 * @param {(word: string) => boolean} isWeekday  does this word name a weekday in the user's languages?
 */
function dayStarts(repeat, dayText, isWeekday) {
  const text = String(dayText || '').trim().toLowerCase();
  if (!text) return false;
  if (repeat !== 'daily' && repeat !== 'weekdays') return true;
  return !text.split(/[^\p{L}\d]+/u).filter(Boolean).some((word) => isWeekday(word) || isWeekday(word.replace(/s$/, '')));
}

module.exports = { Reminders, resolveTime, whenText, spanText, repeatOf, repeatText, nextTime, dayStarts, everyOf, REPEATS };
