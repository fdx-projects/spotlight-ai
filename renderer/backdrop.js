'use strict';
/* global Liquid */
/* exported startBackdrop, stopBackdrop, restBackdrop, glassDrawn, drawBackdrops, pointerMoved */
// In screenshot mode (info.freeze) the video stops after its first clean pictures and the last one is kept as a
// still. The window can then be let into screen captures without the backdrop photographing the window itself.
// ---------------------------------------------------------------- blurred backdrop
//
// A live, low-resolution video of the screen runs while the bar (or the selection toolbar) is open. Each glass surface
// shows the patch of screen that lies behind it, drawn as glass that bends it at the edges (liquid.js). Without WebGL the
// patch goes into a small canvas, which CSS then blurs.
// The capture runs outside the app's main thread, so it never delays typing.

const BLEED = 40; // px the canvas extends past its surface, so the blur has no faded edge
const FREEZE_AFTER = 4; // frames
const backdrop = { info: null, stream: null, video: null, still: null, stillTimer: null, token: 0, draws: 0, opening: '', keep: false, lost: null, takenAt: 0, stillHole: null };

// How dark the tint over the blurred picture must be for white text to stay readable: little over a dark screen,
// much over a white one. Measured from a 6 x 6 copy of the patch behind each surface, every few pictures.
const PROBE = 6;
const probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
probe.canvas.width = PROBE;
probe.canvas.height = PROBE;
const TINT_DARK = 0.44;
const TINT_BRIGHT = 0.84;

function tintFor(video, sx, sy, sw, sh) {
  probe.clearRect(0, 0, PROBE, PROBE);
  probe.drawImage(video, sx, sy, sw, sh, 0, 0, PROBE, PROBE);
  const px = probe.getImageData(0, 0, PROBE, PROBE).data;
  let light = 0;
  let seen = 0;
  for (let i = 0; i < px.length; i += 4) {
    if (!px[i + 3]) continue; // past the edge of the screen
    light += (0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2]) / 255;
    seen++;
  }
  if (!seen) return null;
  return TINT_DARK + (TINT_BRIGHT - TINT_DARK) * Math.min(1, (light / seen) * 1.15);
}

// The glass is drawn for one size and one place, so it is drawn again whenever a surface changes either, not only when
// the screen does. An observer runs after layout and before painting: the glass never trails behind its surface.
const sized = new ResizeObserver(() => drawBackdrops());
const watched = new WeakSet();

// The video of the screen has the mouse pointer in it, and this Electron offers no way to leave it out: over the bar it
// shone through the glass as a blurred spot. So the place where the pointer was when the picture was taken is filled from
// what is around it (liquid.js cover). Positions are kept for a moment, as a picture is a little older than the pointer.
const POINTER = { left: 15, right: 26, up: 15, down: 32 }; // CSS px around its tip: the arrow hangs below it, others stand around it
const trail = []; // { t, x, y }: where the pointer was, on the screen
let pointerAt = null; // where it is in the window
let pointerTimer = null;

function notePointer(x, y) {
  const t = performance.now();
  trail.push({ t, x, y });
  while (trail.length > 1 && trail[1].t < t - 400) trail.shift();
}

/** The pointer moved over the window, or (no event) the window moved along with it. */
function pointerMoved(e) {
  if (e) pointerAt = { x: e.clientX, y: e.clientY };
  if (!pointerAt || !backdrop.info) return;
  const at = backdrop.info.win || { x: window.screenX, y: window.screenY };
  notePointer(at.x + pointerAt.x, at.y + pointerAt.y);
  // over a still screen no further picture may come after the one drawn just before this was known
  clearTimeout(pointerTimer);
  pointerTimer = setTimeout(() => { if (backdrop.video && !document.body.classList.contains('closed')) drawBackdrops(); }, 40);
}
window.addEventListener('mousemove', pointerMoved, { capture: true, passive: true });

/** The box the pointer was in when the picture was taken, in picture px. */
function pointerHole(takenAt, kx, ky, display) {
  if (!trail.length) return null;
  let first = trail.length - 1;
  while (first > 0 && trail[first].t > takenAt - 60) first--; // where it stood before that, and every place since
  const places = trail.slice(first).filter((p, i) => i === 0 || p.t < takenAt + 25);
  const xs = places.map((p) => p.x - display.x);
  const ys = places.map((p) => p.y - display.y);
  const x = Math.min(...xs) - POINTER.left;
  const y = Math.min(...ys) - POINTER.up;
  return { x: x * kx, y: y * ky, w: (Math.max(...xs) + POINTER.right - x) * kx, h: (Math.max(...ys) + POINTER.down - y) * ky };
}

function drawBackdrops() {
  const { info } = backdrop;
  const video = backdrop.still || backdrop.video; // the kept still, or the live picture
  const videoWidth = video && (video.videoWidth || video.width);
  if (!video || !info || !videoWidth) return;
  const kx = videoWidth / info.display.width;
  const ky = (video.videoHeight || video.height) / info.display.height;
  const at = info.win || { x: window.screenX, y: window.screenY }; // no fixed position given: the window may move, so ask where it is now
  const measure = backdrop.draws++ % 4 === 0;
  const liquid = Liquid.ready();
  document.body.classList.toggle('liquid', liquid);
  if (liquid) Liquid.load(video, backdrop.still ? backdrop.stillHole : pointerHole(backdrop.takenAt || performance.now(), kx, ky, info.display));
  for (const canvas of document.querySelectorAll('.backdrop canvas')) {
    const surface = canvas.parentElement.parentElement;
    if (!watched.has(surface)) { watched.add(surface); sized.observe(surface); }
    if (!surface.offsetWidth || !canvas.parentElement.offsetWidth) continue;
    let x = 0;
    let y = 0;
    for (let node = surface; node; node = node.offsetParent) {
      x += node.offsetLeft;
      y += node.offsetTop;
    }
    if (!liquid && (measure || surface.dataset.tint === undefined)) { // the glass presses bright places down by itself
      const tint = tintFor(video, (at.x - info.display.x + x) * kx, (at.y - info.display.y + y) * ky, surface.offsetWidth * kx, surface.offsetHeight * ky);
      if (tint !== null && Math.abs(tint - Number(surface.dataset.tint || 0)) > 0.015) {
        surface.dataset.tint = tint.toFixed(3);
        surface.style.setProperty('--tint', tint.toFixed(3));
      }
    }
    if (liquid) {
      const style = getComputedStyle(surface);
      Liquid.draw(canvas, {
        x: at.x - info.display.x + x,
        y: at.y - info.display.y + y,
        w: surface.offsetWidth,
        h: surface.offsetHeight,
        screen: info.display,
        radius: parseFloat(style.borderTopLeftRadius) || 0,
        deep: Math.max(0, Math.min(1, ((Number(style.getPropertyValue('--more')) || 0) - 0.1) / 0.14)), // style.css: 0.1 a panel, 0.24 a window
        bar: surface.classList.contains('pill'),
      });
      continue;
    }
    const w = surface.offsetWidth + BLEED * 2;
    const h = surface.offsetHeight + BLEED * 2;
    const cw = Math.max(1, Math.round(w / 4));
    const ch = Math.max(1, Math.round(h / 4));
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
    }
    canvas.getContext('2d').drawImage(
      video,
      (at.x - info.display.x + x - BLEED) * kx, (at.y - info.display.y + y - BLEED) * ky, w * kx, h * ky,
      0, 0, cw, ch
    );
  }
  document.body.classList.add('has-shot');
}

function stopBackdrop() {
  backdrop.token++;
  if (backdrop.stream) backdrop.stream.getTracks().forEach((t) => t.stop());
  clearInterval(backdrop.stillTimer);
  backdrop.stream = null;
  backdrop.video = null;
  backdrop.still = null;
  backdrop.stillHole = null;
  backdrop.takenAt = 0;
  backdrop.opening = '';
  document.body.classList.remove('has-shot');
}

// Opening the video of the screen takes about 0.2 s, and the glass used to come in that much after the bar. So the bar's
// page keeps it while the bar is hidden (`keep`, set by main.js syncGlass), slowed down and with nothing drawn: the picture
// is there when the bar opens, at most a quarter of a second old, and the next one follows at once.
const WATCH_FPS = 24;
const REST_FPS = 4;

const sameScreen = (a, b) => !!a && !!b && a.sourceId === b.sourceId && a.display.width === b.display.width && a.display.height === b.display.height;
const isLive = () => !!backdrop.stream && backdrop.stream.getVideoTracks().some((t) => t.readyState === 'live');

function pace(fps) {
  for (const track of backdrop.stream.getVideoTracks()) track.applyConstraints({ frameRate: { max: fps } }).catch(() => {});
}

/** The window is hidden: keep the video of the screen for the next time, or let it go. @returns is it kept? */
function restBackdrop() {
  if (!backdrop.keep || !isLive() || backdrop.opening || (backdrop.info && backdrop.info.freeze)) { stopBackdrop(); return false; }
  backdrop.token++; // nothing more is drawn
  pace(REST_FPS);
  for (const track of backdrop.stream.getVideoTracks()) track.onended = () => { if (backdrop.lost) backdrop.lost(); }; // not called for our own stop()
  return true;
}

/** Wait for the glass that is being prepared, so that what is about to appear appears with it. Not longer than `most` ms. */
async function glassDrawn(most) {
  const until = performance.now() + most;
  while (backdrop.opening && performance.now() < until) await new Promise((r) => setTimeout(r, 8));
}

async function startBackdrop(info, onFrozen) {
  if (info && info.pointer) notePointer(info.pointer.x, info.pointer.y); // before it moves, the page knows of no pointer
  const still = info && info.freeze;
  if (!still && sameScreen(info, backdrop.info)) {
    if (backdrop.opening) { backdrop.info = info; return; } // on its way already
    if (isLive()) {
      backdrop.info = info;
      const token = ++backdrop.token;
      Liquid.renew();
      pace(WATCH_FPS);
      backdrop.takenAt = 0; // the picture that is there: no more than a moment old
      Liquid.forget();
      drawBackdrops();
      const again = (_now, facts) => { if (token !== backdrop.token) return; backdrop.takenAt = facts.captureTime || 0; drawBackdrops(); backdrop.video.requestVideoFrameCallback(again); };
      backdrop.video.requestVideoFrameCallback(again);
      return;
    }
  }
  stopBackdrop();
  const frozen = () => { if (still && onFrozen) onFrozen(); };
  if (!info || !info.sourceId) return frozen();
  const token = backdrop.token;
  backdrop.info = info;
  backdrop.opening = info.sourceId;
  Liquid.renew();
  Liquid.forget();
  // what the glass bends is seen sharply, so it takes a finer picture than a blur does
  const part = Liquid.ready() ? 2 : 4;
  const width = Math.round(info.display.width / part);
  const height = Math.round(info.display.height / part);
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: info.sourceId, maxWidth: width, maxHeight: height, maxFrameRate: part === 2 ? WATCH_FPS : 12 } },
    });
    if (token !== backdrop.token) return stream.getTracks().forEach((t) => t.stop());
    const video = document.createElement('video');
    video.muted = true;
    video.srcObject = stream;
    backdrop.stream = stream;
    backdrop.video = video;
    let frames = 0;
    const onFrame = (_now, facts) => {
      if (token !== backdrop.token) return;
      backdrop.takenAt = facts.captureTime || 0;
      drawBackdrops();
      backdrop.opening = '';
      if (still && ++frames >= FREEZE_AFTER) {
        // keep this picture, stop watching the screen, and keep painting from the still as the window grows
        const kept = document.createElement('canvas');
        kept.width = video.videoWidth;
        kept.height = video.videoHeight;
        kept.getContext('2d').drawImage(video, 0, 0);
        stream.getTracks().forEach((t) => t.stop());
        backdrop.stream = null;
        backdrop.video = null;
        backdrop.still = kept;
        backdrop.stillHole = pointerHole(backdrop.takenAt || performance.now(), kept.width / info.display.width, kept.height / info.display.height, info.display);
        backdrop.stillTimer = setInterval(drawBackdrops, 120);
        return frozen();
      }
      video.requestVideoFrameCallback(onFrame);
    };
    // Ask for frames before playing: a video nobody is watching yet hands over its first picture
    // about 0.3 s later, which showed as the blur arriving well after the bar.
    video.requestVideoFrameCallback(onFrame);
    await video.play();
  } catch (err) {
    // No screen stream: the bar keeps its solid dark glass.
    if (token === backdrop.token) backdrop.opening = '';
    console.warn('backdrop unavailable:', err && err.name, err && err.message);
    frozen();
  }
}
