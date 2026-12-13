'use strict';
/*
 * Reminders and timers: a list in the data folder, a Windows notification when one is due.
 * One that came due while the app was closed is shown at the next start.
 */
const fs = require('fs');

const MAX = 50;
const pad = (n) => String(n).padStart(2, '0');

/**
 * When is it for? `at` is local time, "15:00" (the next time the clock shows it) or "2026-12-14T09:00";
 * `minutes` counts from now. @returns {Date|string} the moment, or what is wrong
 */
function resolveTime({ at, minutes }, now = new Date()) {
  if (minutes !== undefined && minutes !== null && minutes !== '') {
    const n = Number(minutes);
    if (!Number.isFinite(n) || n <= 0 || n > 525600) return 'in_minutes must be a number of minutes from now, more than 0 and at most a year.';
    return new Date(now.getTime() + Math.round(n * 60000));
  }
  const text = String(at || '').trim();
  let m = text.match(/^(\d{1,2})[:.](\d{2})$/);
  if (m) {
    if (+m[1] > 23 || +m[2] > 59) return 'That is not a time of day.';
    const when = new Date(now.getFullYear(), now.getMonth(), now.getDate(), +m[1], +m[2], 0);
    if (when <= now) when.setDate(when.getDate() + 1);
    return when;
  }
  m = text.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (m) {
    const when = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], 0);
    if (Number.isNaN(when.getTime()) || when.getMonth() !== +m[2] - 1) return 'That is not a date.';
    if (when <= now) return `That time has passed (it is ${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())} now).`;
    return when;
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
  /** @param {{file: string, notify: (r: {text: string, at: number, late: boolean}) => void, log?: Function}} o */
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
    this.nextId = this.items.reduce((n, r) => Math.max(n, Number(r.id) || 0), 0) + 1;
    this.schedule();
  }

  save() {
    try { fs.writeFileSync(this.file, JSON.stringify(this.items, null, 2)); } catch (err) { this.log(`reminders: could not save: ${err.message}`); }
  }

  list() {
    return [...this.items].sort((a, b) => a.at - b.at);
  }

  add(text, when) {
    if (this.items.length >= MAX) return null;
    const item = { id: this.nextId++, text: String(text || '').replace(/\s+/g, ' ').trim().slice(0, 200) || 'Reminder', at: when.getTime() };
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
      this.items = this.items.filter((r) => !due.includes(r));
      this.save();
      for (const r of due) {
        try { this.notify({ text: r.text, at: r.at, late: now - r.at > 90000 }); } catch (err) { this.log(`reminders: ${err.message}`); }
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

module.exports = { Reminders, resolveTime, whenText, spanText };
