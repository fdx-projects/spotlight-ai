'use strict';
/* global nt, markdown, startBackdrop, stopBackdrop, glassDrawn, drawBackdrops, riseIn, stillOnly */
// The corner cards' page: draws what main sends, keyed by card so a typed question survives the next update.
const box = document.getElementById('cards');
const SHOWN = 3; // the newest three; the rest wait behind "+N more"
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const made = new Map(); // id -> { root, src, title, summary, code, extra, thread, ask }

function make(card) {
  const root = el('article', 'card glass pre'); // unseen until the window has room for it (see 'nt-sized')
  const head = el('header');
  const src = el('span', 'src');
  const close = el('button', 'x');
  close.title = 'Dismiss';
  close.setAttribute('aria-label', 'Dismiss');
  close.innerHTML = '<svg viewBox="0 0 16 16" width="10" height="10" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M4 4l8 8M12 4l-8 8"/></svg>';
  close.addEventListener('click', () => nt.dismiss(card.id));
  head.append(src, close);
  const title = el('h2');
  const summary = el('div', 'summary');
  // a one-time code: the code large, and a button that copies it (main copies its own copy of the code, the page sends only the id)
  const code = el('div', 'code');
  const value = el('span', 'value');
  const copy = el('button', 'copy', 'Copy');
  copy.addEventListener('click', () => {
    nt.copy(card.id);
    copy.textContent = 'Copied';
    copy.classList.add('done');
    clearTimeout(copy.timer);
    copy.timer = setTimeout(() => { copy.textContent = 'Copy'; copy.classList.remove('done'); }, 2000);
  });
  code.append(value, copy);
  code.hidden = true;
  // a card's own action (Join on an online meeting): main knows the address, the page only names the card
  const actions = el('div', 'actions');
  const go = el('button', 'go');
  go.addEventListener('click', () => nt.open(card.id));
  actions.append(go);
  actions.hidden = true;
  // one word of the message the app does not know: the user can say what it is (saved for every later card) or skip it for good
  const learn = el('div', 'learn');
  const learnQ = el('div', 'learn-q');
  const learnRow = el('div', 'learn-row');
  const learnIn = el('input', 'learn-in');
  learnIn.type = 'text';
  learnIn.autocomplete = 'off';
  learnIn.spellcheck = false;
  learnIn.maxLength = 200;
  learnIn.placeholder = 'What it is, in a few words';
  learnIn.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && learnIn.value.trim()) { nt.term(card.id, learnIn.value); learnIn.value = ''; }
    else if (e.key === 'Escape') { e.preventDefault(); nt.dismiss(card.id); }
  });
  const skip = el('button', 'learn-skip', 'Skip');
  skip.title = 'Never ask about this word again';
  skip.addEventListener('click', () => nt.skipTerm(card.id));
  learnRow.append(learnIn, skip);
  learn.append(learnQ, learnRow);
  learn.hidden = true;
  const learned = el('div', 'learned');
  const terms = el('div', 'terms');
  const extra = el('div', 'extra');
  const thread = el('div', 'thread');
  const ask = el('input', 'ask');
  ask.type = 'text';
  ask.placeholder = 'Ask a follow-up';
  ask.autocomplete = 'off';
  ask.spellcheck = false;
  ask.setAttribute('aria-label', 'Ask a follow-up');
  ask.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && ask.value.trim()) { nt.ask(card.id, ask.value); ask.value = ''; }
    else if (e.key === 'Escape') { e.preventDefault(); nt.dismiss(card.id); }
  });
  const blur = el('div', 'backdrop'); // the blurred screen behind the card, painted by backdrop.js
  blur.setAttribute('aria-hidden', 'true');
  blur.append(el('canvas'));
  root.append(blur, head, title, summary, code, actions, extra, learn, learned, terms, thread, ask); // what the user has to do before what the app would like to know
  return { root, src, title, summary, code, value, actions, go, terms, learn, learnQ, learnIn, learned, extra, thread, ask };
}

const CARD_WAIT = 140; // a new card's text starts when the card itself is nearly there (card-in in notice.css)

/** The summary rises in row by row; when it stands, it is plain text again. */
function riseSummary(parts, wait) {
  if (stillOnly() || parts.summary.hidden || !parts.sumText) return;
  parts.summary.textContent = parts.sumText;
  const left = riseIn(parts.summary, [], wait);
  clearTimeout(parts.sumTimer);
  const text = parts.sumText;
  parts.sumTimer = setTimeout(() => { if (parts.sumText === text) parts.summary.textContent = text; }, Math.max(0, left) + 80);
}

/** A follow-up's answer, drawn again with every piece that arrives: what is new rises, the rest carries on. */
function riseAnswer(parts, a, text, done) {
  a.innerHTML = markdown(text);
  const live = parts.live;
  if (!live || stillOnly()) return;
  clearTimeout(live.timer);
  const left = riseIn(a, live.born, 0, done);
  if (!done && live.born.waiting) live.timer = setTimeout(() => { if (parts.live === live && a.isConnected) riseAnswer(parts, a, text, false); }, 300);
  if (done) live.timer = setTimeout(() => { if (parts.live === live) parts.live = null; if (a.isConnected) a.innerHTML = markdown(text); }, Math.max(0, left) + 80);
}

// The working ring of the bar (drawn by style.css), shown while a follow-up's answer is on its way.
const RING = '<svg class="ring" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><g class="open"><g class="turn-it"><g transform="rotate(0 10 10)"><ellipse class="dot d1" cx="10" cy="3.5" rx="2.5" ry="2.15"/></g><g transform="rotate(60 10 10)"><ellipse class="dot d2" cx="10" cy="3.5" rx="2.5" ry="2.15"/></g><g transform="rotate(120 10 10)"><ellipse class="dot d3" cx="10" cy="3.5" rx="2.5" ry="2.15"/></g><g transform="rotate(180 10 10)"><ellipse class="dot d4" cx="10" cy="3.5" rx="2.5" ry="2.15"/></g><g transform="rotate(240 10 10)"><ellipse class="dot d5" cx="10" cy="3.5" rx="2.5" ry="2.15"/></g><g transform="rotate(300 10 10)"><ellipse class="dot d6" cx="10" cy="3.5" rx="2.5" ry="2.15"/></g></g></g></svg>';

function fill(parts, card) {
  parts.src.textContent = '';
  if (card.source) parts.src.append(card.source, card.from ? ' · ' : '');
  if (card.from) parts.src.append(el('b', '', card.from));
  parts.ask.placeholder = card.placeholder || 'Ask a follow-up';
  parts.root.classList.toggle('warn', !!card.warn); // a mail the phishing check flagged
  parts.title.textContent = card.title;
  parts.title.hidden = !card.title;
  const sumText = card.summary || card.note || '';
  parts.summary.classList.toggle('none', !card.summary);
  parts.summary.hidden = !!card.copy;
  if (sumText !== parts.sumText) { // only a new text is drawn: drawing the same one again would cut its way in short
    parts.sumText = sumText;
    clearTimeout(parts.sumTimer);
    parts.summary.textContent = sumText;
    if (parts.root.classList.contains('pre')) parts.sumWaits = true; // it rises when the card shows ('nt-sized')
    else riseSummary(parts, 0);
  }
  parts.code.hidden = !card.copy;
  parts.value.textContent = card.copy || '';
  parts.ask.hidden = !!card.noAsk;
  parts.actions.hidden = !card.openLabel;
  parts.go.textContent = card.openLabel || '';
  parts.learn.hidden = !card.question;
  parts.learnQ.textContent = card.question ? `What is ${card.question}?` : '';
  parts.learned.textContent = card.learned || '';
  parts.learned.hidden = !card.learned;
  parts.terms.textContent = card.terms.length ? `Using your words: ${card.terms.map((t) => t.word).join(', ')}` : '';
  parts.terms.title = card.terms.map((t) => `${t.word}: ${t.meaning}`).join('\n');
  parts.terms.hidden = !card.terms.length;
  parts.extra.textContent = card.extra || '';
  parts.extra.hidden = !card.extra;
  // The thread is drawn again with every update: it keeps its place, and it does not follow an answer as it is written.
  const thread = parts.thread;
  const was = thread.scrollTop;
  const full = thread.scrollHeight > thread.clientHeight + 1;
  const first = parts.turns === undefined;
  const grew = !first && card.thread.length > parts.turns;
  if (grew && full) parts.pinned = card.thread.length - 1; // a new question in a thread that already scrolls goes to the top
  parts.turns = card.thread.length;
  let lastQ = null;
  thread.textContent = '';
  card.thread.forEach((turn, i) => {
    lastQ = el('div', 'q', turn.q);
    parts.thread.append(lastQ);
    const a = el('div', `a${turn.error ? ' error' : ''}`);
    const last = i === card.thread.length - 1;
    if (turn.a && last && parts.live && parts.live.i === i) riseAnswer(parts, a, turn.a, !card.busy);
    else if (turn.a) a.innerHTML = markdown(turn.a);
    else if (last && card.busy) {
      a.classList.add('wait', 'status');
      // the same node over the thread's redraws, so the ring keeps turning and does not open again
      if (!parts.waitRing) { parts.waitRing = el('span', 'ring-box'); parts.waitRing.innerHTML = RING; }
      a.append(parts.waitRing, el('span', 'label', 'Thinking'));
      if (!parts.live || parts.live.i !== i) parts.live = { i, born: [] }; // this answer is on its way: it will rise
    }
    parts.thread.append(a);
    // room under a question that went to the top, so it can stand there before its answer is long
    if (last && parts.pinned === i) a.style.minHeight = `${Math.max(0, thread.clientHeight - lastQ.offsetHeight - 8)}px`;
  });
  if (first) thread.scrollTop = thread.scrollHeight; // a card shown again: the end of what was said
  else if (grew && lastQ) thread.scrollTop = parts.pinned === card.thread.length - 1 ? thread.scrollTop + lastQ.getBoundingClientRect().top - thread.getBoundingClientRect().top : thread.scrollHeight;
  else thread.scrollTop = was;
  parts.ask.disabled = card.busy;
}

function report() {
  // after layout, so the window is made exactly as tall as the cards
  requestAnimationFrame(() => nt.resize(box.childElementCount ? Math.ceil(box.getBoundingClientRect().height) : 0));
}

nt.on('nt-cards', (cards) => {
  const shown = cards.slice(0, SHOWN);
  const keep = new Set(shown.map((c) => c.id));
  for (const [id, parts] of made) if (!keep.has(id)) { leave(parts.root); made.delete(id); }
  const old = box.querySelector('.more');
  if (old) old.remove();
  shown.forEach((card, i) => {
    let parts = made.get(card.id);
    if (!parts) { parts = make(card); made.set(card.id, parts); }
    fill(parts, card);
    const live = [...box.children].filter((c) => !c.classList.contains('out')); // a card on its way out keeps its place
    if (live[i] !== parts.root) box.insertBefore(parts.root, live[i] || null);
  });
  if (cards.length > SHOWN) {
    const more = el('button', 'more', `+${cards.length - SHOWN} more · dismiss all`);
    more.addEventListener('click', () => nt.dismiss('*'));
    box.append(more);
  }
  report();
});

/** A card that is gone shrinks away first, then gives its room back. */
function leave(root) {
  if (root.classList.contains('pre')) { root.remove(); return; }
  root.classList.remove('in');
  root.classList.add('out');
  let done = false;
  const gone = () => { if (done) return; done = true; root.remove(); report(); };
  root.addEventListener('animationend', gone, { once: true });
  setTimeout(gone, 260); // should the animation never report its end
}

// The window is now as tall as the cards, and on screen: the ones waiting may appear.
nt.on('nt-sized', async () => {
  await glassDrawn(600); // nobody waits for a card, so it comes with its glass
  drawBackdrops(); // a card added to others: over a still screen the next picture can be long in coming
  // two frames on, so a window that was hidden a moment ago has drawn itself once before anything moves
  requestAnimationFrame(() => requestAnimationFrame(() => {
    for (const root of box.querySelectorAll('.card.pre')) { root.classList.remove('pre'); root.classList.add('in'); }
    for (const parts of made.values()) if (parts.sumWaits) { parts.sumWaits = false; riseSummary(parts, CARD_WAIT); }
  }));
});

// The window was shown (what to watch for the blur) or hidden (nothing: stop watching the screen).
nt.on('nt-backdrop', (info) => { if (info) startBackdrop(info, () => nt.backdropFrozen()); else stopBackdrop(); });

nt.on('nt-text', ({ id, text }) => {
  const parts = made.get(id);
  const a = parts && parts.thread.querySelector('.a:last-child');
  if (!a) return;
  a.classList.remove('wait', 'status'); // 'status' lays its children side by side: the answer's paragraphs stood in columns
  riseAnswer(parts, a, text, false);
  report();
});

document.addEventListener('mouseenter', () => nt.hover(true));
document.addEventListener('mouseleave', () => nt.hover(false));
