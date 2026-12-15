'use strict';
// Text that arrives row by row, as Apple's answers do (read from the user's screen recording, frame by frame): the
// text is never typed out. A row shows only once it is whole, then fades in with a soft sweep from its left end to
// its right while it rises a little, and the next row follows a moment later.
// Shared by the bar's page (answers) and the cards' page (summaries and follow-up answers); the look is
// ".w" / ".rise" / ".unborn" / "rise-dot" in style.css and notice.css.

/** Whether the user asked Windows for less motion. */
const stillOnly = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

const RISE_MS = 500; // style.css: .a .rise
const ROW_MS = 50; // one row after the other (Apple: nine rows in about 0.45 s)
const SWEEP_MS = 90; // from a row's first word to its last
const PATIENCE_MS = 1100; // a row that takes longer than this to fill (a slow model) shows what it has

/**
 * Bring in what is new in an answer, whole rows at a time. The answer is drawn again with every piece that arrives,
 * so each word's start time is kept (born, by the word's place in the answer; always the first so many words) and a
 * word on its way carries on from where it was. The last row waits unseen until the text has gone on to the next
 * row or the answer is done. Code blocks and tables show at once and as one piece: they can be long.
 * born.waiting says that words are still held back, so the caller can look again when no new piece comes.
 */
function riseIn(answer, born, wait = 0, done = true) {
  const units = [];
  const items = []; // list items with the place of their first word: the bullet comes with that row
  const walk = (node) => {
    for (const child of [...node.childNodes]) {
      if (child.nodeType === 3) {
        if (!child.nodeValue.trim()) continue;
        const parts = document.createDocumentFragment();
        for (const piece of child.nodeValue.split(/(\s+)/)) {
          if (!piece) continue;
          if (/^\s+$/.test(piece)) { parts.append(piece); continue; }
          const word = document.createElement('span');
          word.className = 'w';
          word.textContent = piece;
          units.push(word);
          parts.append(word);
        }
        child.replaceWith(parts);
      } else if (child.nodeType === 1) {
        if (child.matches('pre, .table, .chart')) { units.push(child); continue; }
        if (child.tagName === 'LI') items.push([child, units.length]);
        walk(child);
      }
    }
  };
  walk(answer);

  const now = performance.now();
  const seen = born.seen || (born.seen = []); // when a word was first there, for PATIENCE_MS
  const old = Math.min(born.length, units.length);
  born.length = old;
  // read every place first, write after
  const rects = units.slice(old).map((u) => u.getBoundingClientRect());
  const topOf = (i) => Math.round(rects[i - old].top);
  let lastTop = old ? Math.round(units[old - 1].getBoundingClientRect().top) : null;
  const step = Math.min(ROW_MS, 1400 / Math.max(1, new Set(rects.map((r) => Math.round(r.top))).size)); // a long answer that is all there is not kept waiting
  let clock = Math.max(now + wait, (born.lastRow || 0) + step);
  let i = old;
  while (i < units.length) {
    let j = i;
    while (j + 1 < units.length && topOf(j + 1) === topOf(i)) j++;
    if (seen[i] === undefined) seen[i] = now;
    const block = units[i].matches('pre, .table, .chart');
    const joins = i === old && lastTop !== null && topOf(i) === lastTop; // the rest of a row that already shows
    const whole = done || block || j < units.length - 1;
    if (!whole && !joins && now - seen[i] < PATIENCE_MS) break;
    const start = joins ? now : clock;
    const left = rects[i - old].left;
    const width = Math.max(1, rects[j - old].right - left);
    for (let k = i; k <= j; k++) born[k] = start + (joins ? 0 : SWEEP_MS * (rects[k - old].left - left) / width);
    if (!joins) { born.lastRow = start; clock = start + step; }
    lastTop = topOf(i);
    i = j + 1;
  }
  born.waiting = i < units.length;

  let last = now - RISE_MS;
  units.forEach((u, k) => {
    if (born[k] === undefined) { u.classList.add('unborn'); return; }
    last = Math.max(last, born[k]);
    if (now - born[k] >= RISE_MS) return;
    u.classList.add('rise');
    u.style.animationDelay = `${Math.round(born[k] - now)}ms`;
  });
  for (const [item, first] of items) {
    if (born[first] === undefined) { item.classList.add('unborn-dot'); continue; }
    if (now - born[first] >= RISE_MS) continue;
    item.classList.add('rise-dot');
    item.style.setProperty('--d', `${Math.round(born[first] - now)}ms`);
  }
  return last + RISE_MS - now; // how long until all that shows stands still
}
