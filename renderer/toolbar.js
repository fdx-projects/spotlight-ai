'use strict';
/* global tb, markdown, startBackdrop, stopBackdrop, glassDrawn, riseIn, stillOnly */
const $ = (id) => document.getElementById(id);
const root = $('root');
const thread = $('thread');
const LABELS = { summarize: 'Summarizing', translate: 'Translating', ask: 'Thinking', replace: 'Rewriting' };
let answerNode = null; // the answer currently being written
let pinTo = null; // the follow-up question whose answer is on its way: it goes to the top of the thread and stays
let rewriting = false; // the thread shows a Rewrite: the box underneath changes the pasted text again

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function setPressed(kind) {
  for (const id of ['summarize', 'translate', 'rewrite']) $(id).setAttribute('aria-pressed', String(id === kind || (id === 'rewrite' && kind === 'replace')));
}

function reset() {
  setPressed(null);
  $('output').hidden = true;
  $('foot').hidden = true;
  $('note').hidden = true;
  $('edit').hidden = true;
  $('instruction').value = '';
  thread.replaceChildren();
  answerNode = null;
  pinTo = null;
  $('ask').value = '';
  $('copy').textContent = 'Copy';
  rewriting = false;
  $('ask').placeholder = 'Ask a follow-up';
  $('replace').hidden = false;
  $('presets').hidden = true;
  $('langs').hidden = true;
  $('langs').replaceChildren();
}

// Under a translation: the same text into another language, one click for the user's own and the ones typed before.
function fillLanguages(names, current) {
  const box = el('input');
  box.id = 'language';
  box.type = 'text';
  box.placeholder = 'Other language';
  box.autocomplete = 'off';
  box.spellcheck = false;
  box.setAttribute('aria-label', 'Translate into another language');
  $('langs').replaceChildren(...names.map((name) => {
    const button = el('button', null, name);
    button.setAttribute('aria-pressed', String(name === current));
    button.addEventListener('click', () => tb.act('translate', name));
    return button;
  }), box);
}

function scrollDown() {
  thread.scrollTop = thread.scrollHeight;
}

/**
 * Draw the answer being written. The thread does not follow it: a follow-up's question went to the top of the view
 * when it was asked (with room under it once the thread scrolls), and the text grows below. Rows come in as in the
 * bar's chat window (rise.js).
 */
function drawAnswer(node, text, done) {
  node.innerHTML = markdown(text);
  clearTimeout(node.timer);
  if (stillOnly()) return;
  const born = node.born || (node.born = []);
  const left = riseIn(node, born, 0, done);
  if (done) node.timer = setTimeout(() => { if (node.isConnected) node.innerHTML = markdown(text); }, Math.max(0, left) + 80);
  else if (born.waiting) node.timer = setTimeout(() => { if (node.isConnected && node === answerNode) drawAnswer(node, text, false); }, 300);
}

function sendQuestion() {
  const question = $('ask').value.trim();
  if (!question) return;
  $('ask').value = '';
  if (rewriting) tb.rewrite(question);
  else tb.ask(question);
}

function sendInstruction() {
  const instruction = $('instruction').value.trim();
  if (instruction) tb.rewrite(instruction);
}

// Replace: first ask what should change; the rewritten text then goes straight over the selection.
$('rewrite').addEventListener('click', () => {
  reset();
  setPressed('replace');
  $('status').hidden = true;
  $('output').hidden = false;
  $('edit').hidden = false;
  $('presets').hidden = !$('presets').childElementCount;
  $('instruction').focus();
});
$('go').addEventListener('click', sendInstruction);
$('summarize').addEventListener('click', () => tb.act('summarize'));
$('translate').addEventListener('click', () => tb.act('translate'));
$('close').addEventListener('click', () => tb.close());
$('replace').addEventListener('click', () => tb.replace());
$('copy').addEventListener('click', () => {
  tb.copy();
  $('copy').textContent = 'Copied';
  setTimeout(() => { $('copy').textContent = 'Copy'; }, 1400);
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') tb.close();
  else if (e.key === 'Enter' && document.activeElement === $('ask')) sendQuestion();
  else if (e.key === 'Enter' && document.activeElement === $('instruction')) sendInstruction();
  else if (e.key === 'Enter' && document.activeElement && document.activeElement.id === 'language' && document.activeElement.value.trim()) tb.act('translate', document.activeElement.value.trim());
});

let shows = 0; // which showing this is: one that was hidden while it waited for its glass does not appear after all

// The shortcut was pressed: the glass is prepared while the text is still being copied. Nothing was selected: let it go.
tb.on('tb-prepare', (info) => { if (info) startBackdrop(info, () => {}); else if (document.body.classList.contains('closed')) stopBackdrop(); });

tb.on('tb-show', async (d) => {
  const mine = ++shows;
  reset();
  $('presets').replaceChildren(...((d && d.presets) || []).map((preset) => {
    const button = el('button', null, preset.label);
    button.title = preset.instruction;
    button.addEventListener('click', () => tb.rewrite(preset.instruction, preset.label));
    return button;
  }));
  startBackdrop(d && d.backdrop, () => tb.backdropFrozen());
  await glassDrawn(300);
  if (mine !== shows) return;
  document.body.classList.remove('closed', 'closing');
  document.body.classList.add('open');
});
tb.on('tb-hide', () => {
  shows++;
  document.body.classList.remove('open');
  document.body.classList.add('closing');
  setTimeout(() => {
    document.body.classList.remove('closing');
    document.body.classList.add('closed');
    reset();
    stopBackdrop();
  }, 200);
});
tb.on('tb-start', ({ kind, question, follow, before, label, languages, language }) => {
  pinTo = null;
  if (kind === 'ask' || (kind === 'replace' && follow)) {
    pinTo = el('div', 'q', question);
    thread.append(pinTo); // a follow-up continues the thread
  } else {
    reset(); // Summarize / Translate / Rewrite start over
    setPressed(kind);
    if (kind === 'translate') fillLanguages(languages || [], language || '');
    if (kind === 'replace') {
      // Rewrite: what was selected, what was asked, then (below) what it became
      rewriting = true;
      $('ask').placeholder = 'Change something else';
      $('replace').hidden = true;
      if (before) thread.append(el('div', 'before', before));
      if (question) thread.append(el('div', 'q', question));
    }
  }
  answerNode = null;
  $('output').hidden = false;
  $('foot').hidden = true;
  $('status').hidden = false;
  const words = $('status').lastChild;
  words.textContent = label || LABELS[kind] || 'Working';
  words.classList.remove('swap');
  void words.offsetWidth; // so the word comes in again
  words.classList.add('swap');
  scrollDown();
});
tb.on('tb-text', ({ text, done, note }) => {
  if (!answerNode) {
    answerNode = el('div', 'a');
    thread.append(answerNode);
    if (pinTo && thread.scrollHeight > thread.clientHeight + 1) {
      // the thread already scrolls: the question goes to the top, with room under it for the answer
      answerNode.style.minHeight = `${Math.max(0, thread.clientHeight - pinTo.offsetHeight - 10)}px`;
      thread.scrollTop += pinTo.getBoundingClientRect().top - thread.getBoundingClientRect().top;
    }
    pinTo = null;
  }
  drawAnswer(answerNode, text, !!done);
  if (done || stillOnly() || answerNode.born.length) $('status').hidden = true; // the ring stays until the first row is there
  if (done) {
    answerNode = null;
    $('note').textContent = note || '';
    $('note').hidden = !note;
    $('langs').hidden = !$('langs').childElementCount;
    $('foot').hidden = false;
    if (document.hasFocus()) $('ask').focus();
  }
});
tb.on('tb-note', ({ text }) => {
  $('note').textContent = text;
  $('note').hidden = false;
});
tb.on('tb-error', ({ text }) => {
  $('status').hidden = true;
  thread.append(el('div', 'a error', text));
  answerNode = null;
  $('foot').hidden = thread.querySelectorAll('.a:not(.error)').length === 0;
  $('langs').hidden = !$('langs').childElementCount;
  scrollDown();
});

new ResizeObserver(() => tb.resize(root.offsetHeight)).observe(root);
