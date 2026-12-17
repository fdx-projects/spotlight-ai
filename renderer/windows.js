'use strict';
/* global api, $, startBackdrop, stopBackdrop, restBackdrop, glassDrawn, backdrop, pointerMoved, movedTo */
/* exported swapWindow, swapping, settleHome */
// The chat window and the settings window: how one gives way to the other, and moving them with the mouse.

const stillWindows = window.matchMedia('(prefers-reduced-motion: reduce)');
const OUT_MS = 210;
const IN_MS = 480;
let swaps = 0; // how many are under way

const swapping = () => swaps > 0;

/** Where a window stands beside the middle: turned a little away, smaller, out of focus. side: -1 left, 1 right. */
const beside = (side) => ({ opacity: 0, transform: `perspective(1500px) translateX(${side * 64}px) rotateY(${side * -16}deg) scale(0.9)`, filter: 'blur(9px)', transformOrigin: '50% 50%' });
const inPlace = { opacity: 1, transform: 'perspective(1500px) translateX(0px) rotateY(0deg) scale(1)', filter: 'blur(0px)', transformOrigin: '50% 50%' };

/**
 * The window that is showing turns away to one side and fades; the next one comes in from the other side. `change` puts the
 * next one in place while nothing is seen, so no width or position is ever seen changing.
 * These run from script and not as classes: a class taken away again would replay the stage's own opening animation.
 * @param {number} towards  1: settings (comes from the right), -1: back from them
 * @param {() => (Element[]|void|Promise<Element[]|void>)} change  may return rows that come up one after the other
 */
async function swapWindow(towards, change) {
  const stage = $('stage');
  const calm = stillWindows.matches;
  swaps++;
  const out = stage.animate(calm ? [{ opacity: 1 }, { opacity: 0 }] : [inPlace, beside(-towards)], { duration: calm ? 90 : OUT_MS, easing: 'cubic-bezier(0.5, 0, 0.9, 0.5)', fill: 'forwards' });
  try {
    await Promise.race([out.finished, new Promise((r) => setTimeout(r, OUT_MS + 120))]);
    const rows = (await change()) || [];
    if (calm) stage.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 120 });
    else {
      stage.animate([beside(towards), { ...inPlace, opacity: 1, offset: 1 }], { duration: IN_MS, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' });
      [...rows].slice(0, 14).forEach((row, i) => row.animate([{ opacity: 0, transform: 'translateX(14px)' }, { opacity: 1, transform: 'none' }], { duration: 300, delay: 90 + i * 24, easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)', fill: 'backwards' }));
    }
  } finally {
    out.cancel();
    swaps--;
  }
}

// ---------------------------------------------------------------- moving a window

// The top line of a window, and the empty parts of its list, take hold of it. main.js moves the window with the pointer
// until the button is let go: the page itself moves along, so its own coordinates would not do.
const HOLD = 62; // px, the top line (style.css --head)
let dragging = false;

function canHold(e) {
  if (e.button !== 0 || !document.body.classList.contains('chat') || !(e.target instanceof Element)) return false;
  if (!e.target.closest('#stage') || e.target.closest('button, input, select, textarea, a, summary, label')) return false;
  return e.clientY - $('stage').getBoundingClientRect().top < HOLD || e.target.matches('#side, #side-list, #nav, #nav-list');
}

function letGo() {
  if (!dragging) return;
  dragging = false;
  api.drag(false);
}

$('stage').addEventListener('pointerdown', (e) => {
  if (!canHold(e)) return;
  dragging = true;
  $('stage').setPointerCapture(e.pointerId);
  api.drag(true);
});
$('stage').addEventListener('mousedown', (e) => { if (canHold(e)) e.preventDefault(); }); // no text selection, and the field keeps the keyboard
$('stage').addEventListener('pointermove', (e) => { if (!(e.buttons & 1)) letGo(); });
for (const end of ['pointerup', 'pointercancel', 'lostpointercapture']) $('stage').addEventListener(end, letGo);

let away = false; // the window was moved: the bar it turns back into stands somewhere else (applyLayout in chats.js: it is back)

/** Back to the bar. From a moved window it fades out there and comes up in the bar's usual place, so no jump is seen. */
async function settleHome(change) {
  const far = away && document.body.classList.contains('open');
  if (!far) return change();
  const all = $('root'); // not the stage: its own opening animation would show through for a frame
  swaps++;
  const out = all.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 130, easing: 'ease-in', fill: 'forwards' });
  try {
    await Promise.race([out.finished, new Promise((r) => setTimeout(r, 250))]);
    await change();
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); // the window has moved by then
    all.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: 'ease-out' });
  } finally {
    out.cancel();
    swaps--;
  }
}

let movedAt = null;
api.on('moved', (at) => {
  away = true;
  if (!movedAt) requestAnimationFrame(() => { const last = movedAt; movedAt = null; movedTo(last); if (dragging) pointerMoved(); });
  movedAt = at;
});
api.on('backdrop', (info) => startBackdrop(info, () => api.backdropFrozen())); // moved onto another screen

// Keep the video of the screen while the bar is hidden, or stop keeping it (main.js syncGlass). With `info` the hidden window was
// put on screen, unseen, just to open the video: a hidden one may not. It goes away again at 'glass-ready'.
backdrop.lost = () => { if (document.body.classList.contains('closed')) { stopBackdrop(); api.glassReady(false); } };
api.on('glass', async ({ keep, info }) => {
  backdrop.keep = keep;
  const unseen = () => document.body.classList.contains('closed');
  if (!unseen()) return;
  if (!keep) return stopBackdrop();
  if (!info) return;
  await startBackdrop(info);
  await glassDrawn(2500);
  void getComputedStyle(document.querySelector('.pill .backdrop')).opacity; // settled now, or it would still fade in once the bar shows
  api.glassReady(unseen() ? restBackdrop() : true); // opened by the user meanwhile: it is in use
});
