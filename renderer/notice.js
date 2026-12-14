'use strict';
/* global nt, markdown, startBackdrop, stopBackdrop */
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
  close.textContent = '✕';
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
  root.append(blur, head, title, summary, code, actions, terms, learn, learned, extra, thread, ask);
  return { root, src, title, summary, code, value, actions, go, terms, learn, learnQ, learnIn, learned, extra, thread, ask };
}

function fill(parts, card) {
  parts.src.textContent = '';
  if (card.source) parts.src.append(card.source, card.from ? ' · ' : '');
  if (card.from) parts.src.append(el('b', '', card.from));
  parts.ask.placeholder = card.placeholder || 'Ask a follow-up';
  parts.title.textContent = card.title;
  parts.title.hidden = !card.title;
  parts.summary.textContent = card.summary || card.note;
  parts.summary.classList.toggle('none', !card.summary);
  parts.summary.hidden = !!card.copy;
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
  parts.thread.textContent = '';
  card.thread.forEach((turn, i) => {
    parts.thread.append(el('div', 'q', turn.q));
    const a = el('div', `a${turn.error ? ' error' : ''}`);
    const last = i === card.thread.length - 1;
    if (turn.a) a.innerHTML = markdown(turn.a);
    else if (last && card.busy) { a.classList.add('wait'); a.textContent = 'Thinking…'; }
    parts.thread.append(a);
  });
  parts.thread.scrollTop = parts.thread.scrollHeight;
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
nt.on('nt-sized', () => {
  // two frames on, so a window that was hidden a moment ago has drawn itself once before anything moves
  requestAnimationFrame(() => requestAnimationFrame(() => {
    for (const root of box.querySelectorAll('.card.pre')) { root.classList.remove('pre'); root.classList.add('in'); }
  }));
});

// The window was shown (what to watch for the blur) or hidden (nothing: stop watching the screen).
nt.on('nt-backdrop', (info) => { if (info) startBackdrop(info, () => nt.backdropFrozen()); else stopBackdrop(); });

nt.on('nt-text', ({ id, text }) => {
  const parts = made.get(id);
  const a = parts && parts.thread.querySelector('.a:last-child');
  if (!a) return;
  a.classList.remove('wait');
  a.innerHTML = markdown(text);
  parts.thread.scrollTop = parts.thread.scrollHeight;
  report();
});

document.addEventListener('mouseenter', () => nt.hover(true));
document.addEventListener('mouseleave', () => nt.hover(false));
