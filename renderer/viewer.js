'use strict';
/* global viewer */
// One picture at full size. The small one from the bar shows at once; the full one replaces it when it has arrived.
const $ = (id) => document.getElementById(id);
let items = [];
let at = 0;
const full = new Map(); // index -> data address, kept while the viewer is open

async function show(index) {
  at = (index + items.length) % items.length;
  const item = items[at];
  const picture = $('picture');
  picture.src = full.get(at) || item.thumb;
  picture.classList.toggle('soft', !full.has(at));
  $('title').textContent = [item.title, item.host].filter(Boolean).join(' · ');
  $('count').textContent = items.length > 1 ? `${at + 1} of ${items.length}` : '';
  $('prev').hidden = $('next').hidden = items.length < 2;
  if (full.has(at)) return;
  const mine = at;
  const data = await viewer.load(mine);
  if (data) full.set(mine, data);
  if (mine !== at) return;
  if (data) picture.src = data;
  picture.classList.remove('soft');
}

viewer.onShow((data) => { items = data.items; full.clear(); show(data.index); });
$('prev').addEventListener('click', (e) => { e.stopPropagation(); show(at - 1); });
$('next').addEventListener('click', (e) => { e.stopPropagation(); show(at + 1); });
$('page').addEventListener('click', (e) => { e.stopPropagation(); viewer.openPage(at); });
$('close').addEventListener('click', () => viewer.close());
$('stage').addEventListener('click', (e) => e.stopPropagation());
document.body.addEventListener('click', () => viewer.close()); // beside the picture
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') viewer.close();
  else if (e.key === 'ArrowLeft') show(at - 1);
  else if (e.key === 'ArrowRight' || e.key === ' ') show(at + 1);
});
viewer.ready();
