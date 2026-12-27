'use strict';
/*
 * One-time codes in mail: "Your verification code is 482913", "G-123456 is your Google verification code". Found in code,
 * not by the model, so the card comes at once (also during a game) and the code is never retyped by a model that could get
 * a digit wrong. A mail with a code gets its own card with a Copy button instead of the usual summary; every other mail
 * goes the usual way. The words that announce a code are in the language files (`codes`), all languages at once, since a
 * mail is written in its sender's language.
 */
const lang = require('./lang');

const FRESH_MINUTES = 15; // an older code has most likely run out: that mail goes the usual way
const NEAR_LINES = 3; // a code often stands under "Your code is:"
const ALONE_LINES = 8; // and when it has a line to itself, there may be more text in between

// A code: 4 to 8 digits (also "123 456" and "123-456"), letters and digits with a dash ("ABC-123"), or 6 to 8 capitals
// and digits with at least one of each ("K7Q2ZP"). A Google-style "G-" in front is kept apart.
const TOKEN = /(?<![\p{L}\p{N}@#$€£%/:.,+_-])(?:([A-Z])-)?(\d{3}[ -]\d{3}|\d{4,8}|[A-Z0-9]{3,4}-[A-Z0-9]{3,4}|(?=[A-Z0-9]*\d)(?=[A-Z0-9]*[A-Z])[A-Z0-9]{6,8})(?![\p{L}\p{N}@/%_]|[.,:-]\d|[ -]\d)/gu;

const plain = (s) => lang.fold(s).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** Words from every language file, folded: { phrases, word, not, verify } (see 'codes' in the language files). */
function words() {
  const out = { phrases: new Set(), word: new Set(), not: new Set(), verify: new Set() };
  for (const file of Object.values(lang.FILES)) for (const part of Object.keys(out)) for (const w of (file.codes || {})[part] || []) out[part].add(plain(w));
  return Object.fromEntries(Object.entries(out).map(([part, list]) => [part, [...list].filter(Boolean)]));
}

/** Is one of the words in this line? Whole words only: "code" must not match "barcode" or "encoded". */
const has = (line, list) => {
  const p = ` ${plain(line)} `;
  return list.some((w) => p.includes(` ${w} `));
};

/** "Code: 1234": the plain word right before a colon. */
const labelled = (line, list) => list.some((w) => new RegExp(`(^|[^\\p{L}])${w}\\s*:`, 'u').test(lang.fold(line)));

/** The code-like strings of one line, in order. Years and clock times are not codes. */
function tokens(line) {
  const out = [];
  for (const m of String(line).matchAll(TOKEN)) {
    const code = m[2];
    if (/^(19|20)\d\d$/.test(code)) continue; // a year
    if (/^[A-Z]+-[A-Z]+$/.test(code) && !/[A-Z]{3}-[A-Z]{3}/.test(code)) continue; // two words with a dash
    if (/^\d+-\d+$/.test(code) && code.length !== 7) continue; // a range of numbers, not 123-456
    out.push(m[1] ? `${m[1]}-${code}` : code);
  }
  return out;
}

/** The lines of a mail's text as the finder reads them: no quoted part, and a code drawn one digit to a box put together again. */
function linesOf(text) {
  const lines = String(text || '').replace(/[\u200b-\u200d\u2060\ufeff\u00ad]/g, '').replace(/[\u00a0\u2000-\u200a\u202f]/g, ' ').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('>'));
  const out = [];
  for (let i = 0; i < lines.length && out.length < 80; i++) {
    let j = i;
    while (j < lines.length && /^\d$/.test(lines[j])) j++;
    if (j - i >= 4 && j - i <= 8) { out.push(lines.slice(i, j).join('')); i = j - 1; continue; }
    out.push(/^\d(\s+\d){3,7}$/.test(lines[i]) ? lines[i].replace(/\s+/g, '') : lines[i]);
  }
  return out;
}

/** The code of a line that holds nothing else ("**482913**" too), or ''. */
function alone(line) {
  const bare = line.replace(/^[\s*_"'„“”|\[(-]+|[\s*_"'“”|\])-]+$/g, '');
  const [code] = tokens(bare);
  return code && code === bare ? code : '';
}

/** An HTML part as plain lines, for the finder only: some senders leave the code out of the plain part. */
function textOfHtml(html) {
  return String(html || '').slice(0, 300000)
    .replace(/<!--[\s\S]*?-->|<(style|script|head|title)\b[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/[\r\n]+/g, ' ')
    .replace(/<\/t[dh]\s*>/gi, ' ')
    .replace(/<br\b[^>]*>|<\/?(p|div|h[1-6]|tr|table|li|ul|ol|hr|section|blockquote)\b[^>]*>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&(nbsp|#160|#xa0);/gi, ' ').replace(/&#(\d{1,6});/g, (_, n) => String.fromCodePoint(Math.min(Number(n), 0x10ffff))).replace(/&(zwnj|zwj|shy);/gi, '').replace(/&amp;/gi, '&');
}

/**
 * The one-time code in a mail, or '' when it has none. Looked for in the subject first, then on the lines that announce
 * a code and the few lines after them (and the one before: "482913\nis your code"). Only one distinct code counts: a mail
 * with two different candidates near the words is not guessed at.
 *
 * A phrase ("verification code", "your code") announces a code in any mail. The plain word for code does only in automatic
 * mail, and then the code must look like one: five or more characters, or right after "code:". A line with a 'not' word
 * (promo, discount, tracking) is about another kind of code.
 *
 * What stands on a line of its own, or on the line with the phrase, counts before any other number near the words (the
 * postcode under "The code is valid for 10 minutes"). An automatic mail about confirming an address or a sign-in (`verify`
 * words in the subject) may never say "code": there the only code on a line of its own is it.
 * @param {{subject?: string, title?: string, text?: string, html?: string}} message
 * @param {boolean} [automatic]  the mail came from an automatic sender (whyNoCard in its 'automatic' mode said so)
 */
function find(message, automatic = false) {
  return findIn(message, message.text, automatic) || (message.html ? findIn(message, textOfHtml(message.html), automatic) : '');
}

function findIn(message, text, automatic) {
  const w = words();
  /** The codes a line offers: null when it announces none, else a filter for the candidates. */
  const announce = (line) => {
    if (has(line, w.not)) return null;
    if (has(line, w.phrases)) return () => true;
    if (!automatic || !has(line, w.word)) return null;
    return labelled(line, w.word) ? () => true : (code) => code.replace(/[^A-Z0-9]/gi, '').length >= 5;
  };
  const subject = String(message.subject || message.title || '');
  const lines = linesOf(text);
  const inSubject = announce(subject);
  if (inSubject) {
    const got = [...new Set(tokens(subject).filter(inSubject))];
    if (got.length === 1) return got[0];
  }
  const sure = [];
  const found = [];
  lines.forEach((line, i) => {
    const ok = announce(line);
    if (!ok) return;
    const own = tokens(line).filter(ok);
    if (own.length && has(line, w.phrases)) { sure.push(own[0]); return; }
    const by = own.length ? '' : [...lines.slice(i + 1, i + 1 + ALONE_LINES), lines[i - 1] || ''].map(alone).filter((c) => c && ok(c))[0];
    if (by) { sure.push(by); return; }
    const near = own.length ? own : [...lines.slice(i + 1, i + 1 + NEAR_LINES), lines[i - 1] || ''].flatMap((l) => (l.length <= 40 ? tokens(l) : [])).filter(ok);
    found.push(...near.slice(0, 1));
  });
  if (!sure.length && !found.length && automatic && has(subject, w.verify) && !has(subject, w.not)) sure.push(...lines.map(alone).filter((c) => c.replace(/[^A-Z0-9]/gi, '').length >= 5));
  const distinct = [...new Set(sure.length ? sure : found)];
  return distinct.length === 1 ? distinct[0] : '';
}

/**
 * The code a new mail's card should show, or '' when the mail goes the usual way: code cards on, mail cards not off, not
 * the user's own mail, and fresh.
 */
function codeOf(message, account, { on = true, mode = 'people', automatic = false, now = Date.now() } = {}) {
  if (!on || mode === 'off') return '';
  if (message.address && message.address === String(account.address || '').toLowerCase()) return '';
  const at = message.date ? new Date(message.date).getTime() : NaN;
  if (Number.isFinite(at) && now - at > FRESH_MINUTES * 60000) return '';
  return find(message, automatic);
}

/**
 * For the log, when a mail speaks of a code and none was found: the lines that matter with every digit and code-like string
 * blotted out, so the reason can be seen and the code cannot. '' when the mail does not look like a code mail.
 */
function missed(message, automatic) {
  const w = words();
  const subject = String(message.subject || '');
  const lines = linesOf(message.text);
  if (!automatic || has(subject, w.not) || !(has(subject, w.verify) || [subject, ...lines].some((l) => has(l, w.phrases)))) return '';
  const blot = (l) => l.replace(/[\p{L}\p{N}-]*\d[\p{L}\p{N}-]*|\b[A-Z]{3}-[A-Z]{3}\b/gu, (t) => '#'.repeat(t.length)).slice(0, 60);
  return lines.filter((l) => /\d|\b[A-Z]{3}-[A-Z]{3}\b/.test(l) || has(l, [...w.phrases, ...w.word])).slice(0, 6).map(blot).join(' | ') || 'no number in its text';
}

/** What the Copy button puts on the clipboard: '482 913' and 'G-482913' as the digits a sign-in field takes; 'ABC-DEF' as it is. */
const forCopy = (code) => (/^([A-Z]-)?\d{3}[ -]\d{3}$|^[A-Z]-\d+$/.test(code) ? code.replace(/^[A-Z]-/, '').replace(/\D/g, '') : code);

/** The card for a mail with a code: the code and a Copy button, no model. Its follow-up field is hidden. */
function card(item) {
  return {
    ...item,
    kind: 'code',
    summary: item.code,
    copy: forCopy(item.code),
    noAsk: true,
    stayMs: 2 * 60000,
  };
}

module.exports = { find, missed, codeOf, card, forCopy, tokens, words, FRESH_MINUTES };
