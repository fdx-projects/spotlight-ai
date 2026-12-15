'use strict';
/*
 * Going through a series of mails (monthly bills, payslips, statements, weekly reports) the model loses count: it read
 * numbers 1 to 5 and went on with 7, and then gave the month it had skipped a neighbour's figures. Which ones it has
 * read is known here, so it is told which one it left out. Nothing here knows what the mails are about.
 */
const { fold } = require('./lang');

const MOST_MISSING = 2; // more than this left out in a row was a choice: October this year against October last year
const ENOUGH_READ = 4; // fewer than this is not going through a series

const keyOf = (mail) => [mail.account, mail.address, mail.subject, mail.date ? mail.date.getTime() : ''].join('|');
// the words of a subject without its numbers: "Invoice 1009 for May 2026" and "Invoice 1010 for June 2026" are of one kind
const wordsOf = (subject) => fold(subject || '').split(/[^\p{L}\p{N}]+/u).filter((w) => w && !/\d/.test(w));

/** Of one series: the same sender, and subjects that share most of their words (a month's name may differ). */
function alike(a, b) {
  if (a.account !== b.account || fold(a.from || '') !== fold(b.from || '') || a.address !== b.address) return false;
  const [x, y] = [wordsOf(a.subject), wordsOf(b.subject)];
  if (!x.length || !y.length) return x.length === y.length;
  return x.filter((w) => y.includes(w)).length / Math.max(x.length, y.length) >= 0.6;
}

/**
 * The mails of a series left out between ones that were read.
 * @param {object[]} list  the numbered list, newest first
 * @param {Set<string>} read  keyOf of every mail read in this conversation
 * @param {object} mail  the one read now
 * @returns {{number: number, mail: object}[]}
 */
function skipped(list, read, mail) {
  const series = list.map((m, i) => ({ number: i + 1, mail: m, read: read.has(keyOf(m)) })).filter((e) => alike(e.mail, mail));
  if (series.filter((e) => e.read).length < ENOUGH_READ) return [];
  const out = [];
  let run = null; // the ones left out since the last one read; null before the first
  for (const e of series) {
    if (!e.read) { if (run) run.push(e); continue; }
    if (run && run.length <= MOST_MISSING) out.push(...run);
    run = [];
  }
  return out.map(({ number, mail: m }) => ({ number, mail: m }));
}

const NOTE = /\n*\[Left out so far: [^\n]*\]/g;

/** What the model is told, or ''. */
function note(list, read, mail) {
  const missing = skipped(list, read, mail);
  if (!missing.length) return '';
  const day = (d) => (d ? ` of ${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}` : '');
  const names = missing.map((e) => `number ${e.number}${day(e.mail.date)}`).join(' and ');
  return `[Left out so far: ${names}, though you read the ones before and after. If what the user asked covers ${missing.length > 1 ? 'them, read them' : 'it, read it'} too before you answer. Never give a document you did not read the figures of another.]`;
}

module.exports = { keyOf, alike, skipped, note, withoutNote: (text) => String(text).replace(NOTE, '') };
