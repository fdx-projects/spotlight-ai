'use strict';
/* global nt, markdown */
// The corner cards' page: draws what main sends, keyed by card so a typed question survives the next update.
const box = document.getElementById('cards');
const SHOWN = 3; // the newest three; the rest wait behind "+N more"
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const made = new Map(); // id -> { root, src, title, summary, extra, thread, ask }

function make(card) {
  const root = el('article', 'card');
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
  root.append(head, title, summary, extra, thread, ask);
  return { root, src, title, summary, extra, thread, ask };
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
  for (const [id, parts] of made) if (!keep.has(id)) { parts.root.remove(); made.delete(id); }
  const old = box.querySelector('.more');
  if (old) old.remove();
  shown.forEach((card, i) => {
    let parts = made.get(card.id);
    if (!parts) { parts = make(card); made.set(card.id, parts); }
    fill(parts, card);
    if (box.children[i] !== parts.root) box.insertBefore(parts.root, box.children[i] || null);
  });
  if (cards.length > SHOWN) {
    const more = el('button', 'more', `+${cards.length - SHOWN} more · dismiss all`);
    more.addEventListener('click', () => nt.dismiss('*'));
    box.append(more);
  }
  report();
});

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
