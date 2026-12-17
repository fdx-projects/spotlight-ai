'use strict';
/* global api, $, el, prompt, closeSheets, enterPrefs */
// The /watchers panel: web pages the app reads by itself, what each found last, and the form to add or change one.

let watchEditing = ''; // the id of the watcher in the form, '' for a new one

function watchSay(text) {
  const box = $('watch-msg');
  box.textContent = text || '';
  box.hidden = !text;
}

const FIELDS = ['watch-name', 'watch-words', 'watch-number', 'watch-url', 'watch-question', 'watch-times'];

function watchForm(w) {
  watchEditing = w ? w.id : '';
  $('watch-name').value = w ? w.name : '';
  $('watch-words').value = w ? w.words : '';
  $('watch-number').value = w ? (w.number || '') : '';
  $('watch-url').value = w ? w.url : '';
  $('watch-question').value = w ? w.question : '';
  $('watch-times').value = w ? w.times.join(', ') : '';
  const days = $('watch-days');
  days.value = String(w ? w.days : 0);
  if (days.selectedIndex < 0) days.value = '0';
  $('watch-save').textContent = w ? 'Save changes' : 'Add watcher';
  $('watch-title').textContent = w ? 'Change this watcher' : 'Add a watcher';
  $('watch-cancel').hidden = !w;
}

function lookedText(w) {
  if (w.on === false) return 'off';
  if (!w.looked) return 'not read yet';
  const d = new Date(w.looked);
  const today = new Date().toDateString() === d.toDateString();
  return `read ${today ? 'today' : d.toLocaleDateString([], { day: 'numeric', month: 'short' })} at ${d.toTimeString().slice(0, 5)}`;
}

function drawWatch(info) {
  const list = $('watch-list');
  list.textContent = '';
  if (!info.watchers.length) list.append(el('p', 'help', 'No watcher yet. Add a page below, or ask in the bar: "let me know when this page lists my street".'));
  for (const w of info.watchers) {
    const row = el('div', 'mail-row');
    const head = el('div', 'mail-head');
    const who = el('div', 'mail-who');
    const bad = /could not be read/.test(w.result || '');
    who.append(
      el('span', 'mail-address', w.name),
      el('span', `mail-status ${bad ? 'bad' : w.on === false ? '' : 'ok'}`, `${lookedText(w)} · ${w.times.join(', ')}${w.days ? ` · ${w.days + 1} days` : ''} · "${w.words}"${w.number ? ` ${w.number}` : ''}`),
    );
    if (w.result) who.append(el('span', 'mail-error', w.result));
    const actions = el('div', 'watch-actions');
    const on = el('label', 'watch-on');
    const box = el('input');
    box.type = 'checkbox';
    box.checked = w.on !== false;
    box.title = 'Read this page at its times';
    box.addEventListener('change', async () => { drawWatch(await api.watchers('toggle', { id: w.id, on: box.checked })); });
    on.append(box, document.createTextNode('on'));
    const check = el('button', 'btn', 'Check now');
    check.title = 'Read the page now and ask the model, also about entries it has seen before';
    check.addEventListener('click', async () => {
      check.disabled = true;
      watchSay(`Reading ${w.name}…`);
      const res = await api.watchers('check', { id: w.id });
      watchSay('');
      drawWatch(res);
    });
    const edit = el('button', 'btn', 'Edit');
    edit.addEventListener('click', () => { watchForm(w); watchSay(''); $('watch-name').focus(); });
    const remove = el('button', 'btn', 'Remove');
    remove.addEventListener('click', async () => { if (watchEditing === w.id) watchForm(null); drawWatch(await api.watchers('remove', { id: w.id })); });
    actions.append(on, check, edit, remove);
    head.append(who, actions);
    row.append(head);
    list.append(row);
  }
  if (info.text) watchSay(info.text);
}

async function saveWatch() {
  const data = {
    id: watchEditing || undefined,
    name: $('watch-name').value.trim(),
    words: $('watch-words').value.trim(),
    number: $('watch-number').value.trim(),
    url: $('watch-url').value.trim(),
    question: $('watch-question').value.trim(),
    times: $('watch-times').value.trim(),
    days: Number($('watch-days').value),
  };
  $('watch-save').disabled = true;
  watchSay(data.days > 0 && !/\{date/i.test(data.url) ? 'Looking at the page for its other days…' : 'Saving…');
  const res = await api.watchers('save', data);
  $('watch-save').disabled = false;
  if (res.ok) watchForm(null);
  watchSay('');
  drawWatch(res);
}

async function toggleWatch(force) {
  const panel = $('watch');
  const open = force ?? panel.hidden;
  closeSheets();
  if (!open) return prompt.focus();
  watchSay('');
  watchForm(null);
  panel.hidden = false;
  enterPrefs('watch');
  $('watch-name').focus();
  drawWatch(await api.watchers('list'));
}

$('watch-save').addEventListener('click', saveWatch);
$('watch-cancel').addEventListener('click', () => { watchForm(null); watchSay(''); });
$('watch-close').addEventListener('click', () => toggleWatch(false));
for (const id of FIELDS.filter((f) => f !== 'watch-question')) {
  $(id).addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); saveWatch(); } });
}
// keep what each watcher found fresh while the panel is open
setInterval(async () => { if (!$('watch').hidden && !$('watch-save').disabled && !(document.activeElement && document.activeElement.closest('#watch-list'))) drawWatch(await api.watchers('list')); }, 5000);
