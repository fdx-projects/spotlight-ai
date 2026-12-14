'use strict';
/*
 * Words the user has explained: codes, product names and everyday terms of their own work that no model can know
 * ("MP105A" is a salon code, "EDITH" is a client's app, "prijava" here means a login). A plain file in the data folder,
 * one entry per line ("- TERM: meaning"), which the user can open and edit (/glossary).
 *
 * Entries come only from the user's own words: the field under a card's question, "X is Y" typed into a card, or the
 * file itself. Never from a message, so a mail or chat cannot plant a meaning. The entries a message mentions go with
 * its summary request (matched here in code, not by the model), and all of them into the bar's instructions.
 *
 * Which word a card asks about is also decided here: models do not know what they do not know (Qwen3.5-9B wrote
 * "MP105A form" without a doubt), so a word is picked by its form: a code of letters and digits, or a word in capitals.
 */
const fs = require('fs');

const HEAD = '# Words Spotlight knows\n\nWhat your own codes, names and terms mean, one per line: "- TERM: meaning". Edit or delete lines freely.\n\n';
const MAX_ENTRIES = 300;
const MAX_MEANING = 200;
const MAX_TERM = 40;

// Capital-letter words everyone knows: never asked about. Anything else can be skipped once on its card.
const COMMON = new Set(('ok okay pdf usb ceo cto cfo asap fyi btw tbd eta kpi hr pr eu usa uk vat pdv oib iban bic swift url api csv xls xlsx doc docx ppt pptx png jpg jpeg gif mp3 mp4 cet cest gmt utc eur usd hrk gbp chf am pm ai sms mms tv pc cv ms it ict sql erp crm nda re fw fwd aw cc bcc rsvp faq diy gps wifi lan vpn ssd hdd cpu gpu ram rom os ios id pin qr nb ps pps att ad doo dd jdoo obrt rh hr sad uae eu covid dm pm ceo hitno urgent important info news sale new free and the for not you are with ili ali ima nema').split(' '));
const STOP = new Set('this that these those it its he she they we you i what which who here there to ovo ono to taj ta te ti on ona oni mi vi ja sve sto što tko gdje kad'.split(' '));

const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
const plain = (s) => String(s || '').replace(/\s+/g, ' ').trim();

/** A code's shape: the leading letters kept, each run of digits as #, later letters as @. MP105A and MP112B share "mp#@", so one answer covers a family. */
const shapeOf = (term) => { const s = fold(term).replace(/\d+/g, '#'); const i = s.indexOf('#'); return i < 0 ? s : s.slice(0, i) + s.slice(i).replace(/\p{L}+/gu, '@'); };
const isCode = (term) => /\p{L}/u.test(term) && /\d/.test(term);

function ensure(file) {
  if (!fs.existsSync(file)) fs.writeFileSync(file, HEAD);
  return file;
}

/** [{ term, meaning }] in the file's order. */
function entries(file) {
  let text = '';
  try { text = fs.readFileSync(file, 'utf8'); } catch { return []; }
  return text.split(/\r?\n/).map((l) => l.match(/^\s*[-*]\s+(.+?)\s*:\s+(.+?)\s*$/)).filter(Boolean).map((m) => ({ term: m[1].replace(/^["'“]|["'”]$/g, ''), meaning: m[2] }));
}

/** Add or replace an entry. @returns {{ok: boolean, text: string, entry?: object}} */
function add(file, term, meaning) {
  const t = plain(term).replace(/^["'“]|["'”:]$/g, '');
  const m = plain(meaning).replace(/^[:=–-]\s*/, '');
  if (!t || !m) return { ok: false, text: 'Both the word and what it means are needed.' };
  if (t.length > MAX_TERM || /[:\n]/.test(t)) return { ok: false, text: 'That word is too long to keep.' };
  if (m.length > MAX_MEANING) return { ok: false, text: `Say what it means in at most ${MAX_MEANING} characters.` };
  const have = entries(file);
  const others = have.filter((e) => fold(e.term) !== fold(t));
  if (others.length >= MAX_ENTRIES) return { ok: false, text: `There are already ${MAX_ENTRIES} words. Tidy them with /glossary.` };
  ensure(file);
  const head = fs.readFileSync(file, 'utf8').split(/\r?\n/).filter((l) => !/^\s*[-*]\s+.+?\s*:\s+/.test(l)).join('\n').replace(/\n+$/, '');
  const entry = { term: t, meaning: m };
  fs.writeFileSync(file, `${head || HEAD.trimEnd()}\n\n${[...others, entry].map((e) => `- ${e.term}: ${e.meaning}`).join('\n')}\n`);
  return { ok: true, text: `Saved: ${t} means ${m}.`, entry };
}

/** Words in a text, with where they stand. URLs and mail addresses are left out (their parts are not words of the user's work). */
function words(text) {
  const clean = String(text || '').replace(/https?:\/\/\S+|www\.\S+|\S+@\S+\.\S+/gi, ' ');
  return [...clean.matchAll(/[\p{L}\p{N}](?:[\p{L}\p{N}-]*[\p{L}\p{N}])?/gu)].map((m) => m[0]);
}

/** Does this word of a message stand for that entry? Same word, a code of the same shape, or a longer word's ending (prijava, prijave). */
function matches(word, entry) {
  const w = fold(word);
  const t = fold(entry.term);
  if (w === t) return true;
  if (isCode(entry.term)) return isCode(word) && shapeOf(word) === shapeOf(entry.term);
  if (/\s/.test(t) || t.length < 5) return false;
  const stem = t.replace(/[aeiou]$/, '');
  return w.startsWith(stem) && w.length <= stem.length + 3;
}

/**
 * The entries a text mentions: [{ term, meaning, as }], `as` the word as it stands in the text when it differs (MP112B for MP105A).
 * Phrases of several words are matched as phrases.
 */
function find(list, text) {
  const ws = words(text);
  const folded = ` ${fold(text).replace(/[^\p{L}\p{N}]+/gu, ' ')} `;
  const out = [];
  for (const e of list) {
    if (/\s/.test(e.term)) { if (folded.includes(` ${fold(e.term).replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `)) out.push({ ...e }); continue; }
    const hit = ws.find((w) => matches(w, e));
    if (hit) out.push(fold(hit) === fold(e.term) ? { ...e } : { ...e, as: hit });
  }
  return out;
}

/** Could this word be one of the user's own codes or names, worth one question? */
function askable(word) {
  if (word.length < 3 || word.length > 12) return false;
  if (COMMON.has(fold(word))) return false;
  if (isCode(word)) {
    const digits = (word.match(/\d/g) || []).length;
    return /^\p{L}/u.test(word) && digits <= 4 && (word.match(/\p{L}/gu) || []).length >= 2; // MP105A; not Q1, A4, 3pm or order numbers
  }
  return /^\p{Lu}{3,10}$/u.test(word); // a word in capitals: EDITH
}

/**
 * The one word of this text worth asking the user about, or ''. Not one already explained (also by shape), not one
 * skipped before, and not a word the text writes in capitals throughout (a shouted mail).
 */
function unknown(list, skipped, text) {
  const ws = words(text);
  const letters = String(text || '').replace(/[^\p{L}]/gu, '');
  if (letters.length && (letters.match(/\p{Lu}/gu) || []).length / letters.length > 0.5) return '';
  const skip = new Set((skipped || []).map(fold));
  for (const w of ws) {
    if (!askable(w)) continue;
    if (skip.has(fold(w)) || (isCode(w) && [...skip].some((s) => /\d/.test(s) && shapeOf(s) === shapeOf(w)))) continue;
    if (list.some((e) => matches(w, e))) continue;
    return w;
  }
  return '';
}

/**
 * "MP105A is a salon code", "prijava ovdje znači login", "EDITH = client's ordering app": the user explaining a word of
 * this message in a card. Only a word that stands in the message counts, so an ordinary question is never taken for one.
 * @returns {{term: string, meaning: string}|null}
 */
function taught(said, text) {
  const m = plain(said).match(/^["'“]?([\p{L}\p{N}][\p{L}\p{N}-]{1,38})["'”]?\s*(?:(?:here|ovdje|tu)\s+)?(?:is|are|means|stands for|=|:|je|su|znači|znaci|označava|oznacava)\s+(.{2,200}?)\s*\.?$/iu);
  if (!m || STOP.has(fold(m[1]))) return null;
  if (!words(text).some((w) => matches(w, { term: m[1] }))) return null;
  return { term: m[1], meaning: m[2] };
}

/** The part of a card's text the question is about: a chat card's new messages, not its background lines. */
const newPart = (text) => { const s = String(text || ''); const at = s.lastIndexOf('\nNew messages:\n'); return at >= 0 ? s.slice(at + 15) : s; };

/** For a request: the entries as lines. */
const lines = (found) => found.map((e) => `- ${e.as ? `${e.as} (like ${e.term})` : e.term}: ${e.meaning}`);

module.exports = { ensure, entries, add, find, unknown, taught, newPart, lines, matches, shapeOf, askable };
