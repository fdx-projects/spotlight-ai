'use strict';
/* global $, prompt */
/* exported moveCaret */
// The text cursor of the bar's field, with the glow it has on macOS. A browser's own cursor can only be given a colour, so it
// is made see-through (style.css) and this one is drawn in its place.

const caret = $('caret');
const caretRuler = document.createElement('canvas').getContext('2d');
const typedText = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value'); // what stands in the field itself, without a badge's command (instant.js tuck)
let caretAsked = false;

function placeCaret() {
  caretAsked = false;
  const at = prompt.selectionStart;
  const show = document.hasFocus() && document.activeElement === prompt && !prompt.disabled && !prompt.readOnly && at === prompt.selectionEnd;
  caret.hidden = !show;
  if (!show) return;
  const style = getComputedStyle(prompt);
  caretRuler.font = style.font;
  const left = parseFloat(style.paddingLeft);
  const room = prompt.clientWidth - left - parseFloat(style.paddingRight);
  const x = caretRuler.measureText(typedText.get.call(prompt).slice(0, at)).width - prompt.scrollLeft;
  const height = Math.round(parseFloat(style.fontSize) * 1.25);
  caret.style.height = `${height}px`;
  const spot = `translate(${prompt.offsetLeft + left + Math.max(0, Math.min(room, x)) - 1}px, ${prompt.offsetTop + (prompt.offsetHeight - height) / 2}px)`;
  if (caret.style.transform === spot) return;
  caret.style.transform = spot;
  for (const blink of caret.getAnimations()) blink.currentTime = 0; // it stays lit while it moves
}

/** Put the cursor where it belongs, once the field has been laid out and scrolled. */
function moveCaret() {
  if (caretAsked) return;
  caretAsked = true;
  requestAnimationFrame(placeCaret);
}

for (const event of ['input', 'focus', 'blur', 'keydown', 'pointerup', 'scroll']) prompt.addEventListener(event, moveCaret);
for (const event of ['focus', 'blur']) window.addEventListener(event, moveCaret);
document.addEventListener('selectionchange', moveCaret);
new ResizeObserver(moveCaret).observe(prompt);
new MutationObserver(moveCaret).observe(prompt, { attributes: true, attributeFilter: ['disabled', 'readonly'] });
new MutationObserver(moveCaret).observe(document.body, { attributes: true, attributeFilter: ['class'] });
