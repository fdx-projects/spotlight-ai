'use strict';
/**
 * What the user's own words say, held against what the model asked a tool for. Small models understand a request and then
 * fill in one argument wrongly; where the user's words settle it, the code does (all measured with Qwen3.5-9B, 2026-12-15).
 * Every rule here is narrow: without clear words from the user the model's choice stands. Nothing here needs Electron.
 */
const lang = require('./lang');
const { daysIn } = require('./tasks');

const flat = (text) => lang.fold(text).replace(/['’]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const ends = (word) => word.replace(/[aeiou]$/, ''); // tamni, tamna, tamnu: the ending changes with the case

/** Do the words hold this phrase, whatever the endings of its words? ("tamni nacin" in "upali tamni nacin rada") */
const holds = (said, phrase) => new RegExp(`(?:^| )${flat(phrase).split(' ').map((w) => `${ends(w)}[a-z]{0,3}`).join(' ')}(?= |$)`).test(said);

/**
 * "upali tamni nacin rada" set light mode in 3 of 10 tries. Only when the user says to switch ONE of the two on is it taken
 * from their words: "it is too dark" and "turn dark mode off" are left to the model.
 * @returns 'dark', 'light' or '' (leave it as it is)
 */
function themeAsked(said) {
  const w = lang.controls();
  const text = flat(said);
  const word = (list) => (list || []).some((x) => new RegExp(`(?:^| )(?:${x})(?= |$)`).test(text));
  if (!word(w.on) || word(w.off)) return '';
  const dark = (w.dark || []).some((p) => holds(text, p));
  const light = (w.light || []).some((p) => holds(text, p));
  return dark === light ? '' : dark ? 'dark' : 'light';
}

const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/**
 * "što imam u kalendaru sutra?" asked for today's entries in 8 of 10 tries: the day was left out, and the default is today.
 * When the user's words name one day, the model gave no other first day, and that day is not among those it asked for,
 * the calendar is read from that day.
 * @param {string} from  the day the model asked for, already read (YYYY-MM-DD), or ''
 * @returns the day to read from (YYYY-MM-DD), or '' (leave it as it is)
 */
function dayAsked(said, from, days, now = new Date()) {
  const today = iso(now);
  if (from && from !== today) return '';
  const named = daysIn(said, now);
  if (named.length !== 1 || named[0] <= today) return '';
  const last = iso(new Date(now.getFullYear(), now.getMonth(), now.getDate() + Math.max(1, Math.round(Number(days)) || 1) - 1));
  return named[0] > last ? named[0] : '';
}

// "bill" is not among the document words: in a file name it is as often a person
const isPaper = (word) => /^bills?$/.test(word) || lang.isPaper(word);

const WEB = /(?:^| )(?:web|internet[a-z]*|online|google[a-z]*|news|vijesti|www|http[s]?)(?= |$)/;

/**
 * "nadi mi ponudu za Hotel Jadran" searched the web in 20 of 20 tries. When the user names a kind of document (an offer, an
 * invoice, a contract) and does not speak of the web, these are the other words of the search, to look for in their own files
 * first; [] when the search is none of that.
 */
function ownFileWords(said, query) {
  const text = flat(said);
  if (WEB.test(text) || !text.split(' ').some((w) => lang.isPaper(w))) return [];
  return [...new Set(flat(query).split(' ').filter((w) => w.length >= 3 && !lang.isPaper(w) && !lang.isFiller(w)))].slice(0, 6);
}

/**
 * Is this answer the text itself, word for word or a little reworded? Asked to translate into the language a text is already
 * in, Qwen hands it back; the Q6 version changes a word or two on the way ("we would need delivery"), which a plain
 * comparison took for a translation (6 of 40 tries). A translation shares only names with its text.
 */
function comesBack(answer, input) {
  const words = (t) => flat(t).split(' ').filter((w) => /^\p{L}{2,}$/u.test(w));
  const mine = words(answer);
  if (!mine.length) return flat(answer) === flat(input) && !!flat(answer);
  const theirs = new Set(words(input));
  const shared = mine.filter((w) => theirs.has(w)).length;
  return shared / mine.length >= (mine.length < 5 ? 1 : 0.75);
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/**
 * "find my gas bill for November 2024": a monthly bill comes in the month after the one it is for, and Qwen answered from the
 * one that ARRIVED in November (8 of 12 tries). When the user's words name a bill, a month and a year, this says which is which.
 * A year without a month counts too: a chart for 2026 left May out, whose bill came in June.
 * @param {string[]} [earlier]  what the user said before: "compare Oct 2026 to Oct 2025" is about the bills of the question before
 * @returns a sentence for the search result, or ''
 */
function billMonths(said, earlier = []) {
  const words = flat(said).split(' ');
  if (![said, ...earlier].some((text) => flat(text).split(' ').some(isPaper))) return '';
  const named = [];
  words.forEach((w, i) => {
    const month = lang.monthOf(w);
    const year = Number(words[i + 1]);
    if (month >= 0 && year >= 1990 && year <= 2100) named.push(`the one for ${MONTHS[month]} ${year} is likely the mail of ${MONTHS[(month + 1) % 12]} ${month === 11 ? year + 1 : year}`);
  });
  if (!named.length) for (const w of new Set(words)) if (/^(19[9]\d|20\d\d)$/.test(w)) named.push(`the ones for January to December ${w} are likely the mails of February ${w} to January ${Number(w) + 1}`);
  return named.length ? `A monthly bill arrives in the month after the one it is for: ${[...new Set(named)].slice(0, 4).join(', ')}. Read the one of every month asked for, and check the billing period in it before you answer.` : '';
}

/**
 * The months the user named, for read_mails when the model gave none: "a yearly chart for 2026" brought only the newest six.
 * @returns {string[]} "2026-10" for a month with its year, else "2026" for a year alone
 */
function monthsNamed(said) {
  const words = flat(said).split(' ');
  const year = (w) => /^20\d\d$/.test(w || '');
  const months = words.flatMap((w, i) => (lang.monthOf(w) >= 0 && year(words[i + 1]) ? [`${words[i + 1]}-${String(lang.monthOf(w) + 1).padStart(2, '0')}`] : []));
  return [...new Set(months.length ? months : words.filter(year))];
}

module.exports = { monthsNamed, themeAsked, dayAsked, ownFileWords, comesBack, billMonths, isPaper, iso };
