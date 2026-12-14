'use strict';
/*
 * Backup and restore: the settings, the notes, the reminders and the task list in one file the user can keep or
 * carry to another PC. Passwords, keys and sign-ins are never in it: they are encrypted for this Windows user and
 * would be useless elsewhere, and the file may end up in a cloud folder. No Electron here, so it can be tested.
 */

const KIND = 'Spotlight AI backup';
const FORMAT = 1;
const MAX_BYTES = 8 * 1024 * 1024;
// Encrypted secrets, and what belongs to this PC rather than to the user.
const NEVER = new Set(['apiKeyEnc', 'searchKeyEnc', 'engineVariant', 'settingsVersion']);
const ACCOUNT_SECRETS = ['passEnc', 'tokenEnc', 'urlEnc'];

const plainAccount = (a) => Object.fromEntries(Object.entries(a || {}).filter(([k]) => !ACCOUNT_SECRETS.includes(k)));

/** Everything worth keeping, as the text of the backup file. */
function pack({ config, notes = '', glossary = '', reminders = null, tasks = null, appVersion = '', now = new Date() }) {
  const settings = Object.fromEntries(Object.entries(config || {}).filter(([k]) => !NEVER.has(k)));
  settings.mailAccounts = (Array.isArray(settings.mailAccounts) ? settings.mailAccounts : []).map(plainAccount);
  settings.calendars = (Array.isArray(settings.calendars) ? settings.calendars : []).map(plainAccount);
  return JSON.stringify({ kind: KIND, format: FORMAT, made: now.toISOString(), appVersion, settings, notes: String(notes || ''), glossary: String(glossary || ''), reminders, tasks }, null, 1);
}

/** The backup file's text back as an object; throws with a plain sentence when it is not one. */
function unpack(text) {
  if (typeof text !== 'string' || text.length > MAX_BYTES) throw new Error('This file is too large to be a backup.');
  let data;
  try { data = JSON.parse(text.replace(/^﻿/, '')); } catch { throw new Error('This file is not a Spotlight AI backup.'); }
  if (!data || data.kind !== KIND || typeof data.settings !== 'object' || !data.settings || Array.isArray(data.settings)) throw new Error('This file is not a Spotlight AI backup.');
  if (!(Number(data.format) <= FORMAT)) throw new Error('This backup was made by a newer version of Spotlight AI. Update the app first.');
  const made = new Date(data.made);
  return {
    made: Number.isNaN(made.getTime()) ? null : made,
    settings: data.settings,
    notes: typeof data.notes === 'string' ? data.notes : '',
    glossary: typeof data.glossary === 'string' ? data.glossary : '',
    reminders: data.reminders && typeof data.reminders === 'object' ? data.reminders : null,
    tasks: data.tasks && typeof data.tasks === 'object' ? data.tasks : null,
  };
}

const sameKind = (a, b) => (Array.isArray(a) ? Array.isArray(b) : a !== null && typeof a === typeof b && !Array.isArray(b));
const accountKey = (a) => `${a.kind || 'imap'}|${String(a.address || '').toLowerCase()}`;

/**
 * The settings after a restore. Only settings the app knows (those with a default) are taken, and only when they are
 * of the right kind; secrets stay what they are on this PC. An account comes back only when this PC still holds its
 * password or sign-in; the others are named in `signIn` so the user can add them again.
 * @param {(folder: string) => boolean} [exists]  for folders that may not be on this PC
 */
function merge(settings, current, defaults, exists = () => true) {
  const next = { ...current };
  for (const [key, value] of Object.entries(settings || {})) {
    if (NEVER.has(key) || key === 'mailAccounts' || key === 'calendars' || !(key in defaults)) continue;
    if (sameKind(defaults[key], value)) next[key] = value;
  }
  const missing = [];
  if (next.modelsFolder && !exists(next.modelsFolder)) { missing.push(next.modelsFolder); next.modelsFolder = current.modelsFolder || ''; }
  if (Array.isArray(next.workFolders)) {
    missing.push(...next.workFolders.filter((f) => typeof f === 'string' && !exists(f)));
    next.workFolders = next.workFolders.filter((f) => typeof f === 'string' && exists(f));
  }
  const here = new Map((Array.isArray(current.mailAccounts) ? current.mailAccounts : []).map((a) => [accountKey(a), a]));
  const accounts = [];
  const signIn = [];
  for (const saved of Array.isArray(settings.mailAccounts) ? settings.mailAccounts : []) {
    if (!saved || typeof saved !== 'object' || typeof saved.address !== 'string') continue;
    const mine = here.get(accountKey(saved));
    if (!mine) { signIn.push(saved.address); continue; }
    accounts.push({ ...plainAccount(saved), id: mine.id, ...Object.fromEntries(ACCOUNT_SECRETS.filter((k) => mine[k]).map((k) => [k, mine[k]])), ...(mine.write ? { write: true } : { write: undefined }) });
    here.delete(accountKey(saved));
  }
  next.mailAccounts = [...accounts.map((a) => Object.fromEntries(Object.entries(a).filter(([, v]) => v !== undefined))), ...here.values()]; // accounts added since the backup stay
  // A calendar read by its address comes back only when this PC still holds that address.
  const mine = new Map((Array.isArray(current.calendars) ? current.calendars : []).map((c) => [String(c.name || '').toLowerCase(), c]));
  for (const saved of Array.isArray(settings.calendars) ? settings.calendars : []) {
    if (!saved || typeof saved.name !== 'string') continue;
    const kept = mine.get(saved.name.toLowerCase());
    if (!kept) signIn.push(`the ${saved.name} calendar`);
    else if (['meetings', 'all', 'off'].includes(saved.calendar)) kept.calendar = saved.calendar;
  }
  next.calendars = [...mine.values()];
  return { config: next, signIn, missing };
}

/** One line saying what a backup holds. */
function describe(backup) {
  const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const notes = backup.notes.split('\n').filter((l) => l.trim().startsWith('- ')).length;
  const reminders = Array.isArray(backup.reminders) ? backup.reminders.length : Array.isArray((backup.reminders || {}).items) ? backup.reminders.items.length : 0;
  const list = backup.tasks && (Array.isArray(backup.tasks) ? backup.tasks : backup.tasks.tasks || backup.tasks.items);
  const tasks = Array.isArray(list) ? list.length : 0;
  return `settings, ${count(notes, 'note')}, ${count(reminders, 'reminder')} and ${count(tasks, 'task')}`;
}

module.exports = { pack, unpack, merge, describe, KIND };
