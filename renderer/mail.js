'use strict';
/* global api, $, el, prompt, closeSheets */
// The /mail panel: the accounts whose inbox is watched, adding one, and which mail gets a card.
// A password typed here goes straight to the app's main process, which checks it against the server and stores it encrypted.

const STATUS = { connected: 'watching', connecting: 'connecting…', offline: 'offline, trying again', 'sign-in failed': 'sign-in failed' };

let changingId = false; // the saved application ID is being replaced
let mailKind = 'imap'; // which kind of account the form adds: 'imap' or 'microsoft'

function say(text) {
  const box = $('mail-msg');
  box.textContent = text || '';
  box.hidden = !text;
}

function showKind(kind) {
  mailKind = kind;
  const ms = kind === 'microsoft';
  $('mail-kind-imap').setAttribute('aria-selected', String(!ms));
  $('mail-kind-ms').setAttribute('aria-selected', String(ms));
  $('mail-imap').hidden = ms;
  $('mail-microsoft').hidden = !ms;
  $('mail-add').hidden = ms;
  $('mail-ms').hidden = !ms;
}

function drawMail(info) {
  const list = $('mail-list');
  list.textContent = '';
  if (!info.accounts.length) list.append(el('p', 'help', 'No account yet. Add one below: new mail then shows as a card at the top right, with a summary.'));
  for (const a of info.accounts) {
    const row = el('div', 'mail-row');
    const text = el('div', 'mail-who');
    text.append(el('span', 'mail-address', a.address), el('span', `mail-status ${a.status === 'connected' ? 'ok' : a.status === 'connecting' ? '' : 'bad'}`, `${STATUS[a.status] || a.status} · ${a.host}`));
    if (a.error) text.append(el('span', 'mail-error', a.error));
    if (a.calendar) { // a Microsoft account: which of its calendar entries get a card before they start
      const label = el('label', 'mail-cal', 'Calendar cards');
      const pick = el('select');
      for (const [value, name] of [['meetings', 'Meetings only'], ['all', 'Every entry'], ['off', 'None']]) { const o = el('option', '', name); o.value = value; pick.append(o); }
      pick.value = a.calendar;
      pick.title = 'Meetings: entries with other people in them, or online';
      pick.addEventListener('change', async () => { drawMail(await api.mail('calendar', { id: a.id, mode: pick.value })); });
      label.append(pick);
      text.append(label);
      // what the calendar is called ("put it in my work calendar"), and whether entries may be added to it
      const named = el('label', 'mail-cal', 'Calendar name');
      const name = el('input');
      name.value = a.label;
      name.maxLength = 24;
      name.spellcheck = false;
      name.title = 'How you call this calendar when asking: work, private, family…';
      name.addEventListener('change', async () => { drawMail(await api.mail('label', { id: a.id, label: name.value })); });
      name.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); name.blur(); } });
      named.append(name);
      if (a.write) named.append(el('span', 'mail-status ok', 'entries can be added and changed'));
      else {
        const allow = el('button', 'btn', 'Allow adding entries'); // covers changing and deleting too
        allow.title = 'Opens Microsoft\'s sign-in page once more, to also allow adding, changing and deleting entries in this calendar';
        allow.addEventListener('click', async (e) => { e.preventDefault(); allow.disabled = true; say('Your browser is opening Microsoft\'s sign-in page. Finish there, then come back.'); const info = await api.mail('calendar-write', { id: a.id }); say(''); drawMail(info); });
        named.append(allow);
      }
      text.append(named);
    }
    const remove = el('button', 'btn', 'Remove');
    remove.addEventListener('click', async () => { drawMail(await api.mail('remove', { id: a.id })); });
    row.append(text, remove);
    list.append(row);
  }
  $('mail-mode').value = info.mode;
  $('mail-client-label').hidden = !changingId; // the app has its own ID; the field is only for putting another in its place
  $('mail-client-change').hidden = changingId || !!info.ownClientId;
  $('mail-client-reset').hidden = changingId || !info.ownClientId;
  if (info.text) say(info.text);
  if (!info.canEncrypt) say('Windows cannot encrypt passwords for this app right now, so accounts cannot be added.');
}

async function toggleMail(force) {
  const panel = $('mail');
  const open = force ?? panel.hidden;
  closeSheets();
  if (!open) return prompt.focus();
  say('');
  changingId = false;
  $('mail-pass').value = '';
  showKind(mailKind);
  panel.hidden = false;
  (mailKind === 'microsoft' ? $('mail-ms') : $('mail-address')).focus();
  drawMail(await api.mail('list'));
}

async function addMail() {
  const address = $('mail-address').value.trim();
  const password = $('mail-pass').value;
  if (!address || !password) { say('Fill in the address and the password.'); return; }
  $('mail-add').disabled = true;
  say('Signing in…');
  const info = await api.mail('add', { address, password, server: $('mail-server').value.trim() });
  $('mail-add').disabled = false;
  $('mail-pass').value = ''; // never kept in the page
  if (info.ok) { $('mail-address').value = ''; $('mail-server').value = ''; }
  say('');
  drawMail(info);
}

async function signInMicrosoft() {
  $('mail-ms').disabled = true;
  say('Your browser is opening Microsoft\'s sign-in page. Finish there, then come back.');
  const info = await api.mail('microsoft', { clientId: $('mail-client').value.trim() });
  $('mail-ms').disabled = false;
  if (info.ok) { $('mail-client').value = ''; changingId = false; }
  say('');
  drawMail(info);
}

$('mail-ms').addEventListener('click', signInMicrosoft);
$('mail-client-change').addEventListener('click', () => {
  changingId = true;
  $('mail-client-label').hidden = false;
  $('mail-client-change').hidden = true;
  say('Paste your ID and sign in. Accounts added with another ID have to be removed and signed in again.');
  $('mail-client').focus();
});
$('mail-kind-imap').addEventListener('click', () => { showKind('imap'); say(''); $('mail-address').focus(); });
$('mail-kind-ms').addEventListener('click', () => { showKind('microsoft'); say(''); $('mail-ms').focus(); });
$('mail-client-reset').addEventListener('click', async () => { drawMail(await api.mail('client-reset')); });
$('mail-client').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); signInMicrosoft(); } });
$('mail-add').addEventListener('click', addMail);
$('mail-close').addEventListener('click', () => toggleMail(false));
$('mail-mode').addEventListener('change', async () => { drawMail(await api.mail('mode', { mode: $('mail-mode').value })); });
for (const id of ['mail-address', 'mail-pass', 'mail-server']) {
  $(id).addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); addMail(); }
  });
}
// keep the list's status fresh while the panel is open
setInterval(async () => { if (!$('mail').hidden && !$('mail-add').disabled && !$('mail-ms').disabled && !(document.activeElement && document.activeElement.closest('#mail-list select, #mail-list input, #mail-list button'))) drawMail(await api.mail('list')); }, 3000);
