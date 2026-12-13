'use strict';
/*
 * What the user asked Spotlight to remember: a plain text file in the data folder, one note per line,
 * which the user can open and edit (/memory). The notes go into the model's instructions with every request.
 */
const fs = require('fs');

const HEAD = '# What Spotlight remembers\n\nOne note per line, each starting with "- ". Edit or delete lines freely; changes count from the next request.\n\n';
const MAX_NOTES = 80;
const MAX_NOTE = 300;

function ensure(file) {
  if (!fs.existsSync(file)) fs.writeFileSync(file, HEAD);
  return file;
}

/** The notes, oldest first. */
function notes(file) {
  let text = '';
  try { text = fs.readFileSync(file, 'utf8'); } catch { return []; }
  return text.split(/\r?\n/).map((l) => l.match(/^\s*[-*]\s+(.+?)\s*$/)).filter(Boolean).map((m) => m[1]);
}

const plain = (s) => String(s || '').replace(/\s+/g, ' ').trim();

/** Add a note. @returns {{ok: boolean, text: string}} */
function add(file, note) {
  const text = plain(note).replace(/^[-*]\s+/, '');
  if (!text) return { ok: false, text: 'There was nothing to remember.' };
  if (text.length > MAX_NOTE) return { ok: false, text: `A note can be at most ${MAX_NOTE} characters. Shorten it to the fact itself.` };
  const have = notes(file);
  if (have.some((n) => n.toLowerCase() === text.toLowerCase())) return { ok: true, text: 'That was already remembered.' };
  if (have.length >= MAX_NOTES) return { ok: false, text: `There are already ${MAX_NOTES} notes. The user can tidy them with /memory.` };
  ensure(file);
  const now = fs.readFileSync(file, 'utf8');
  fs.writeFileSync(file, `${now}${now.endsWith('\n') || !now ? '' : '\n'}- ${text}\n`);
  return { ok: true, text: `Remembered: ${text}` };
}

/** Remove the notes that contain these words. @returns {string[]} the notes removed */
function remove(file, words) {
  const want = plain(words).toLowerCase();
  if (!want) return [];
  let text = '';
  try { text = fs.readFileSync(file, 'utf8'); } catch { return []; }
  const gone = [];
  const kept = text.split(/\r?\n/).filter((line) => {
    const m = line.match(/^\s*[-*]\s+(.+?)\s*$/);
    if (m && m[1].toLowerCase().includes(want)) { gone.push(m[1]); return false; }
    return true;
  });
  if (gone.length) fs.writeFileSync(file, kept.join('\n'));
  return gone;
}

/** The notes as lines for the model's instructions, newest kept when there are too many characters. */
function forPrompt(file, maxChars = 3000) {
  const list = notes(file);
  const lines = [];
  let used = 0;
  for (let i = list.length - 1; i >= 0; i--) {
    const line = `- ${list[i].slice(0, MAX_NOTE)}`;
    if (used + line.length > maxChars) break;
    lines.unshift(line);
    used += line.length + 1;
  }
  return lines;
}

module.exports = { ensure, notes, add, remove, forPrompt, MAX_NOTE };
