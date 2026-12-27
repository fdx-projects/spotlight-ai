'use strict';
const lang = require('./lang');
/*
 * Sums the app does itself. A language model writes a total that looks right: from ten correct amounts Qwen
 * made a total a quarter too high, and "lower every month" where five months were higher. read_mails gets totals and
 * differences from here unasked; for every other list of numbers there is the calculate tool. No Electron in here.
 */

/**
 * An amount as people write it: "1.234,56 EUR", "148.52", "214,36€", "-0,83", "1 318,64 kn".
 * @returns {{ value: number, unit: string, decimals: number } | null} null when there is no number, or it can be read two ways
 */
function amountOf(text) {
  if (typeof text === 'number') return Number.isFinite(text) ? { value: text, unit: '', decimals: Math.min(6, (String(text).split('.')[1] || '').length) } : null;
  const t = String(text === null || text === undefined ? '' : text).replace(/[  ]/g, ' ').replace(/[−–]/g, '-').trim();
  const found = t.match(/\d(?:[\d.,']|\s(?=\d{3}(?!\d)))*/g) || [];
  // "m3" and "CO2" are units, not a second number
  const numbers = found.filter((n, i) => i === 0 || !new RegExp(`\\p{L}${n.replace(/[.]/g, '\\.')}(?![\\d.,])`, 'u').test(t));
  if (numbers.length !== 1) return null;
  const raw = numbers[0].replace(/[.,']+$/, '');
  const at = t.indexOf(raw);
  const unit = unitOf(t.slice(0, at).replace(/[-+=\s]+$/, '') || t.slice(at + raw.length));
  let digits = raw.replace(/[\s']/g, '');
  const dots = (digits.match(/\./g) || []).length;
  const commas = (digits.match(/,/g) || []).length;
  let mark = ''; // the decimal sign
  if (dots && commas) mark = digits.lastIndexOf('.') > digits.lastIndexOf(',') ? '.' : ',';
  else if (dots + commas === 1) {
    const sign = dots ? '.' : ',';
    const [whole, rest] = digits.split(sign);
    if (rest.length !== 3 || whole.length > 3 || /^0/.test(whole)) mark = sign;
    else if (!MONEY.has(unit)) return null; // "1.875 kWh": two and a half, or two and a half thousand? Money has no three decimals.
  }
  if (mark) digits = digits.split(mark === '.' ? ',' : '.').join('').replace(mark, '.');
  else digits = digits.replace(/[.,]/g, '');
  const value = Number(digits);
  if (!Number.isFinite(value)) return null;
  const minus = /-\s*(?:\p{Sc}\s*)?$/u.test(t.slice(0, at));
  return { value: minus ? -value : value, unit, decimals: Math.min(6, (digits.split('.')[1] || '').length) };
}

const MONEY = new Set(['EUR', 'USD', 'GBP', 'HRK', 'CHF']);
const UNITS = { '€': 'EUR', euro: 'EUR', eura: 'EUR', euros: 'EUR', eur: 'EUR', $: 'USD', usd: 'USD', '£': 'GBP', gbp: 'GBP', kn: 'HRK', hrk: 'HRK', chf: 'CHF', 'm³': 'm3', kwh: 'kWh' };
function unitOf(text) {
  const t = String(text).replace(/[=:;()\s]+/g, ' ').trim();
  return UNITS[t.toLowerCase()] || t.slice(0, 12);
}

const round = (n, decimals) => { const k = 10 ** decimals; return Math.round((n + Math.sign(n) * Number.EPSILON * Math.abs(n)) * k) / k; };
const show = (n, decimals, unit) => `${round(n, decimals).toFixed(decimals)}${unit ? ` ${unit}` : ''}`;
const signed = (n, decimals, unit) => `${round(n, decimals) > 0 ? '+' : ''}${show(n, decimals, unit)}`;
const percent = (from, to) => (from > 0 ? `, ${to >= from ? '+' : ''}${(((to - from) / from) * 100).toFixed(1)} %` : '');

// a change is given to two decimals: with 0.7 in the result, a right 0.66 in the answer counted as made up
const change = (from, to) => (from > 0 ? ` (${to >= from ? '+' : ''}${round(((to - from) / from) * 100, 2).toFixed(2)} %)` : '');

/** Labels that stand for a time: "2025", "May 2026", "ožujak", "Q3". Only then does "from one to the next" mean anything. */
const isPeriod = (label) => /(?<!\d)(?:19|20)\d\d(?!\d)|^Q[1-4]\b/i.test(label) || lang.fold(label).split(/[^a-z]+/).some((w) => w && lang.monthOf(w) >= 0);

/** One list over time, each value against the one before it, and the last against the first: "how did it change" is asked most. */
function steps(name, list, labels) {
  if (labels.length !== list.items.length || !labels.every(isPeriod)) return [];
  let there = list.items.map((x, i) => ({ x, label: labels[i] })).filter((e) => e.x);
  const year = (e) => Number((/(?:19|20)\d\d/.exec(e.label) || [])[0]);
  if (there.length < 2) return [];
  if (year(there[0]) > year(there[there.length - 1])) there = there.reverse(); // newest first, as many pages list them
  const from = (a, b) => `${a.label} to ${b.label} ${signed(b.x.value - a.x.value, list.decimals, list.unit)}${change(a.x.value, b.x.value)}`;
  const one = there.slice(1).map((e, i) => from(there[i], e));
  return [`${name}, change over time: ${one.join('; ')}${there.length > 2 ? `; over the whole time, ${from(there[0], there[there.length - 1])}` : ''}.`];
}

const MISSING = /^(?:null|none|n\/?a|missing|undefined|[-–—?])?$/i; // how a model writes "no value"

/** A list of amounts in one unit, or why it cannot be added up. An empty place ('' or null) is a missing value, not a zero. */
function listOf(values) {
  const items = values.map((v) => (v === null || v === undefined || MISSING.test(String(v).trim()) ? null : amountOf(v) || { bad: String(v).slice(0, 30) }));
  const bad = items.filter((x) => x && x.bad).map((x) => x.bad);
  const good = items.filter((x) => x && !x.bad);
  const units = [...new Set(good.map((x) => x.unit).filter(Boolean))];
  if (bad.length) return { error: `not clear as a number: ${bad.slice(0, 3).join('; ')}` };
  if (units.length > 1) return { error: `different units (${units.slice(0, 4).join(', ')})` };
  if (!good.length) return { error: 'no numbers' };
  return { items, unit: units[0] || '', decimals: Math.max(...good.map((x) => x.decimals)), total: good.reduce((n, x) => n + x.value, 0), count: good.length };
}

/** One list in a line: its total, average, highest and lowest. */
function summary(name, list, labels = []) {
  const { items, unit, decimals, total, count } = list;
  const there = items.map((x, i) => ({ x, label: labels[i] || `number ${i + 1}` })).filter((e) => e.x);
  const top = there.reduce((a, b) => (b.x.value > a.x.value ? b : a));
  const low = there.reduce((a, b) => (b.x.value < a.x.value ? b : a));
  const gaps = items.length - count;
  return `${name}: total ${show(total, decimals, unit)}, from ${count} value${count === 1 ? '' : 's'}${gaps ? ` (${gaps} missing)` : ''}${count > 1 ? `; average ${show(total / count, Math.max(2, decimals), unit)}; highest ${top.label} ${show(top.x.value, decimals, unit)}; lowest ${low.label} ${show(low.x.value, decimals, unit)}` : ''}.`;
}

/** Two lists place by place, only where both have a value: the totals of those places and every single difference. */
function compare(a, b, labels) {
  if (a.list.unit && b.list.unit && a.list.unit !== b.list.unit) return [];
  const decimals = Math.max(a.list.decimals, b.list.decimals);
  const unit = a.list.unit || b.list.unit;
  const both = labels.map((label, i) => ({ label, from: a.list.items[i], to: b.list.items[i] })).filter((p) => p.from && p.to).map((p) => ({ label: p.label, from: p.from.value, to: p.to.value }));
  if (!both.length) return [];
  const from = both.reduce((n, p) => n + p.from, 0);
  const to = both.reduce((n, p) => n + p.to, 0);
  const is = (n) => (round(n, decimals) > 0 ? 'higher' : round(n, decimals) < 0 ? 'lower' : 'the same');
  const names = (test) => both.filter((p) => test(round(p.to - p.from, decimals))).map((p) => p.label);
  const up = names((d) => d > 0);
  const down = names((d) => d < 0);
  return [
    `${b.name} against ${a.name}, only the ${both.length} that both have: ${show(from, decimals, unit)} in ${a.name}, ${show(to, decimals, unit)} in ${b.name}, so ${b.name} is ${is(to - from)}${round(to - from, decimals) ? ` by ${show(Math.abs(to - from), decimals, unit)}${percent(from, to)}` : ''}.${both.length > 1 ? ` On average over these: ${show(from / both.length, Math.max(2, decimals), unit)} in ${a.name}, ${show(to / both.length, Math.max(2, decimals), unit)} in ${b.name}.` : ''}`,
    `Each one: ${both.map((p) => `${p.label} ${signed(p.to - p.from, decimals)}${change(p.from, p.to)}`).join(', ')}.`,
    `${b.name} is higher in ${up.length} (${up.join(', ') || 'none'}) and lower in ${down.length} (${down.join(', ') || 'none'}).`,
  ];
}

/** The numbers as written in a text. A chart's "162.35,112.4,58.27" is three of them, "1.318,64" is one. */
function writtenIn(text) {
  return (String(text).match(/\d[\d.,']*/g) || []).map((n) => n.replace(/[.,']+$/, ''))
    .flatMap((n) => (/^(?:\d+|\d{1,3}(?:[.,']\d{3})+)(?:[.,]\d+)?$/.test(n) ? [n] : n.split(',').filter(Boolean)));
}

/** Every number written in these texts, as a value: a number handed to the calculator should be one of them. */
function numbersIn(texts) {
  const out = new Set();
  for (const text of texts) for (const n of writtenIn(text)) {
    for (const unit of ['', ' EUR']) { const a = amountOf(n + unit); if (a) out.add(Math.abs(a.value)); }
  }
  return out;
}

const NEXT_TO_MONEY = /^\s?(?:%|€|\$|£|(?:EUR|USD|GBP|CHF|HRK|kn|kWh|m3|m³)(?![\p{L}\d]))/iu;
const AFTER_MONEY = /(?:€|\$|£|\b(?:EUR|USD|GBP|CHF))\s?$/i;

const MOST_PAIRED = 30; // with more amounts than this, some two of them differ by any figure

/**
 * The amounts in an answer that no tool result, document or word of the user's holds, so the model worked them out
 * itself. Only numbers with one or two decimals: whole numbers are counts, years and days. Known figures may be rounded.
 * A lone 3.14 is no sum: it counts with a currency or % beside it, or in an answer that repeats known amounts.
 * A difference that is right is left alone: when it is exactly that of two known amounts in the same answer, and a percentage
 * when it belongs to such a difference that is written there too. Sending right figures back only made the answer worse.
 * @param {string} answer
 * @param {Set<number>} known
 * @returns {string[]} as written
 */
function unsourced(answer, known) {
  const exact = [...known].filter((v) => !Number.isInteger(v));
  if (exact.length < 2) return []; // a conversation without figures
  const near = new Set([...known].flatMap((v) => [v, round(v, 1), round(v, 2)]));
  const text = String(answer || '')
    .replace(/```(\w*)([\s\S]*?)(?:```|$)/g, (_, kind, inside) => (kind === 'chart' ? ` ${inside} ` : ' ')) // whole blocks, or the end of a chart would open one
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/(?<![\d.,])(?:0?[1-9]|[12]\d|3[01])\.\s?(?:0?[1-9]|1[0-2])\.(?:\s?\d{4})?(?!\s?(?:€|EUR|\d))/g, ' '); // 15.12. and 15.12.2026
  const strange = [];
  let repeated = 0;
  const given = new Set(); // the known amounts this answer repeats
  const written = new Set(); // every amount in it
  for (const m of text.matchAll(/\d[\d.,']*/g)) {
    const pieces = writtenIn(m[0]);
    for (const piece of pieces) {
      const a = amountOf(`${piece} EUR`);
      if (!a || a.decimals < 1 || a.decimals > 2) continue;
      written.add(a.value);
      if (near.has(a.value)) { repeated++; given.add(a.value); continue; }
      const end = m.index + m[0].replace(/[.,']+$/, '').length;
      strange.push({ piece, value: a.value, decimals: a.decimals, percent: /^\s?%/.test(text.slice(end, end + 2)), money: pieces.length === 1 && (NEXT_TO_MONEY.test(text.slice(end, end + 8)) || AFTER_MONEY.test(text.slice(Math.max(0, m.index - 5), m.index))) });
    }
  }
  const amounts = [...given];
  const pairs = amounts.length > MOST_PAIRED ? [] : amounts.flatMap((x, i) => amounts.slice(i + 1).map((y) => ({ x, y, gap: round(Math.abs(x - y), 2) })));
  const right = (s) => pairs.some((p) => (s.percent ? written.has(p.gap) && [p.x, p.y].some((base) => round((p.gap / base) * 100, s.decimals) === s.value) : p.gap === s.value));
  return [...new Set(strange.filter((s) => (s.money || repeated > 1) && !right(s)).map((s) => s.piece))];
}

/**
 * The amounts in a plain sum. What multiplies or divides (1.25, the 12 of an average) and small whole numbers are the
 * model's to choose, so they are not amounts it should have copied from somewhere.
 */
function amountsIn(expression) {
  return [...expression.matchAll(/([*/×÷x]\s*)?(\d[\d.,']*)(\s*%)?/g)]
    .filter((m) => !m[1] && !m[3]).map((m) => amountOf(`${m[2]} EUR`)).filter((a) => a && !(Number.isInteger(a.value) && a.value < 100)).map((a) => a.value);
}

const MOST = 400; // numbers in one list

/**
 * The calculate tool.
 * @param {{ labels?: string[], lists?: {name?: string, values?: any[]}[], expression?: string }} args
 * @param {{ evaluate: (text: string) => number|null, texts?: string[], known?: Set<number> }} o  what was said and read so far, as texts or as the numbers in them
 * @returns {{ isError: boolean, detail?: string, text: string }}
 */
function run(args, { evaluate, texts = [], known = numbersIn(texts) }) {
  const lists = [].concat(args.lists || []).filter((l) => l && Array.isArray(l.values) && l.values.length).slice(0, 6);
  const expression = String(args.expression || '').trim().slice(0, 300);
  if (!lists.length && !expression) return { isError: true, text: 'ERROR: give "lists", each with a name and its values, or an "expression" such as "1234.5 * 1.25".' };
  const labels = [].concat(args.labels || []).map((x) => String(x).replace(/\s+/g, ' ').trim().slice(0, 40));
  const out = [];
  const read = [];
  for (const [i, l] of lists.entries()) {
    const name = String(l.name || `List ${i + 1}`).replace(/\s+/g, ' ').trim().slice(0, 60);
    if (l.values.length > MOST) return { isError: true, text: `ERROR: ${name} has more than ${MOST} values.` };
    if (labels.length && l.values.length !== labels.length) return { isError: true, text: `ERROR: ${name} has ${l.values.length} values but there are ${labels.length} labels. Give one value per label, and "" where one is missing.` };
    const list = listOf(l.values);
    if (list.error) return { isError: true, text: `ERROR: ${name} was not added up: ${list.error}. Write numbers plainly, such as 1234.56, in one unit.` };
    read.push({ name, list });
    out.push(summary(name, list, labels), ...steps(name, list, labels));
  }
  if (read.length > 1) {
    const same = read.every((r) => r.list.items.length === read[0].list.items.length);
    const places = labels.length ? labels : read[0].list.items.map((_, i) => `number ${i + 1}`);
    if (same) for (const r of read.slice(1)) out.push(...compare(read[0], r, places));
    else out.push('The lists have different lengths, so they were not compared place by place. Give "labels" and one value for each.');
  }
  let answer = null;
  let neat = ''; // 452.44, not the computer's 452.43999999999994
  if (expression) {
    // "1.250": one and a quarter, or twelve hundred and fifty? A wrong guess would be a wrong total nobody notices.
    const unclear = (expression.match(/\d[\d.,']*/g) || []).find((n) => /^[1-9]\d{0,2}[.,]\d{3}$/.test(n));
    if (unclear) return { isError: true, text: `ERROR: "${unclear}" can be read two ways. Write ${unclear.replace(/[.,]/, '')} if it is thousands, or ${unclear.replace(',', '.')}0 if it is a decimal number, and call this again.` };
    answer = evaluate(expression);
    if (answer === null || !Number.isFinite(answer)) return { isError: true, text: `ERROR: "${expression.slice(0, 80)}" could not be worked out. Use numbers with + - * / ( ) and %.` };
    neat = String(Number(answer.toPrecision(12)));
    out.push(`${expression} = ${neat}`);
  }
  let strange = [];
  const learned = numbersIn(out); // what the app worked out counts as known from now on
  if (known.size) {
    const given = [...read.flatMap((r) => r.list.items.filter(Boolean).map((x) => x.value)), ...amountsIn(expression)];
    strange = [...new Set(given.filter((v) => !known.has(Math.abs(v))).map(String))];
    for (const v of strange) learned.delete(Math.abs(Number(v))); // but a number copied wrong does not become right by being used
    if (strange.length) out.push(`Careful: ${strange.slice(0, 8).join(', ')} ${strange.length === 1 ? 'stands' : 'stand'} nowhere in this conversation. If a number was copied wrong, call this again with the right one; if it is right, go on.`);
  }
  return { isError: false, figures: learned, detail: read.length ? read.map((r) => `${r.name}: ${show(r.list.total, r.list.decimals, r.list.unit)}`).join(', ').slice(0, 100) : `${neat} = ${expression}`.slice(0, 100), text: [...out, 'These were worked out by the app: use them as they are.'].join('\n') };
}

module.exports = { amountOf, listOf, summary, compare, numbersIn, unsourced, run };
