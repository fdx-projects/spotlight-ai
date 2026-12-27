'use strict';
const lang = require('./lang');
/**
 * An answer that says the assistant added, removed or opened something when no tool did it in this request. The small model
 * wrote "I've added the entry" after a turn with no tool call at all, and the user went on from that. Narrow on purpose:
 * first-person past ("I've added") or "has been added", about the SSH settings or a connection, and never a sentence
 * that denies it ("I cannot add", "not added").
 */
const DONE = '(?:added|saved|removed|deleted|erased|opened|connected|dodao|dodala|spremio|spremila|uklonio|uklonila|obrisao|obrisala|otvorio|otvorila|spojio|spojila)';
const ACTS = [
  { tool: 'add_ssh_server', verbs: /^(?:added|saved|dodao|dodala|spremio|spremila)$/, about: /\b(?:ssh|config|konfig\w*)/i, what: 'added to the SSH settings' },
  { tool: 'remove_ssh_server', verbs: /^(?:removed|deleted|erased|uklonio|uklonila|obrisao|obrisala)$/, about: /\b(?:ssh|config|konfig\w*)/i, what: 'removed from the SSH settings' },
  { tool: 'connect_computer', verbs: /^(?:opened|connected|otvorio|otvorila|spojio|spojila)$/, about: /\b(?:terminal|ssh|window|session|desktop)\b/i, what: 'opened a connection' },
];
const FIRST = new RegExp(`\\b(?:i(?:'ve| have)?|ja sam|sam)\\s+(?:just\\s+|now\\s+|also\\s+|successfully\\s+)?(${DONE})\\b|\\b(?:has|have) been (${DONE})\\b|\\b(${DONE}) sam\\b`, 'i');
const DENIES = /\b(?:not|never|cannot|can't|can not|unable|couldn't|didn't|haven't|wasn't|won't|nisam|nije|ne mogu|without)\b|n't\b/i;

/**
 * @param {string} answer
 * @param {Set<string>} done tools that ran and did not fail in this request
 * @returns {{tool: string, what: string}[]} what the answer claims and no tool did
 */
function unbacked(answer, done) {
  const found = [];
  for (const sentence of String(answer || '').split(/(?<=[.!?\n])\s+/)) {
    const m = sentence.match(FIRST);
    if (!m || DENIES.test(sentence)) continue;
    // "I've removed the old one and added the new one": every verb of the sentence counts once it speaks of what was done
    const verbs = (sentence.match(new RegExp(`\\b${DONE}\\b`, 'gi')) || []).map((v) => v.toLowerCase());
    for (const a of ACTS) {
      if (verbs.some((v) => a.verbs.test(v)) && a.about.test(sentence) && !done.has(a.tool) && !found.some((f) => f.tool === a.tool)) found.push({ tool: a.tool, what: a.what });
    }
  }
  return found;
}

/**
 * "The amounts are not publicly available", said without a search in this request: the model said it twice about figures
 * that two of its own search results had. The phrases are `missing` in the language files, all languages at once.
 * @param {string} answer
 */
function gaveUp(answer) {
  const text = lang.fold(String(answer || '').replace(/[*_`]/g, '').replace(/['’]/g, '')).replace(/\s+/g, ' ');
  return Object.values(lang.FILES).some((f) => f.missing.some((p) => new RegExp(`(?<![a-z])${p}`).test(text)));
}

module.exports = { unbacked, gaveUp };
