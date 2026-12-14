'use strict';
/* global api, $, el, prompt, closeSheets, enterPrefs */
// The /mail panel: the accounts whose inbox is watched, adding one, and which mail gets a card.
// A password typed here goes straight to the app's main process, which checks it against the server and stores it encrypted.

const STATUS = { connected: 'watching', connecting: 'connecting…', offline: 'offline, trying again', 'sign-in failed': 'sign-in failed', 'no mailbox': 'no Microsoft mailbox, mail not read', 'no Teams': 'Teams cannot be read' };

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
  const cal = kind === 'calendar';
  $('mail-kind-imap').setAttribute('aria-selected', String(!ms && !cal));
  $('mail-kind-ms').setAttribute('aria-selected', String(ms));
  $('mail-kind-cal').setAttribute('aria-selected', String(cal));
  $('mail-imap').hidden = ms || cal;
  $('mail-microsoft').hidden = !ms;
  $('mail-calendar').hidden = !cal;
  $('mail-add').hidden = ms || cal;
  $('mail-ms').hidden = !ms;
  $('cal-add').hidden = !cal;
}

/** One setting under an account: its name on the left, the controls on the right. */
function mailOpt(name, ...controls) {
  const label = el('label', 'mail-opt');
  const box = el('span', 'mail-opt-controls');
  box.append(...controls);
  label.append(el('span', 'mail-opt-name', name), box);
  return label;
}

/** An account's row: address and status with Remove beside them, its settings underneath. */
function mailRow(who, id, opts) {
  const row = el('div', 'mail-row');
  const head = el('div', 'mail-head');
  const remove = el('button', 'btn', 'Remove');
  remove.addEventListener('click', async () => { drawMail(await api.mail('remove', { id })); });
  head.append(who, remove);
  row.append(head);
  if (opts.length) { const box = el('div', 'mail-opts'); box.append(...opts); row.append(box); }
  return row;
}

/** Which of a calendar's entries get a card before they start. */
function calendarPick(id, mode) {
  const pick = el('select');
  for (const [value, name] of [['meetings', 'Meetings only'], ['all', 'Every entry'], ['off', 'None']]) { const o = el('option', '', name); o.value = value; pick.append(o); }
  pick.value = mode;
  pick.title = 'Meetings: entries with other people in them, or online';
  pick.addEventListener('change', async () => { drawMail(await api.mail('calendar', { id, mode: pick.value })); });
  return mailOpt('Calendar cards', pick);
}

/** A Microsoft account's Teams line: allow reading its chats, or which of them get a card and a way to stop. */
function teamsOpt(a) {
  if (!a.teams) {
    const allow = el('button', 'btn', 'Allow reading Teams chats');
    allow.title = 'Opens Microsoft\'s sign-in page once more, to also allow reading the chats this account is in (work accounts with Teams only). Nothing is ever sent.';
    allow.addEventListener('click', async (e) => { e.preventDefault(); allow.disabled = true; say('Your browser is opening Microsoft\'s sign-in page. Finish there, then come back.'); const info = await api.mail('teams-read', { id: a.id }); say(''); drawMail(info); });
    return mailOpt('Teams', allow);
  }
  const pick = el('select');
  for (const [value, name] of [['all', 'Every chat'], ['direct', 'One-to-one and @mentions'], ['off', 'No cards']]) { const o = el('option', '', name); o.value = value; pick.append(o); }
  pick.value = a.teamsCards;
  pick.title = 'Which new chat messages get a card. The bar can read your chats either way.';
  pick.addEventListener('change', async () => { drawMail(await api.mail('teams-cards', { id: a.id, mode: pick.value })); });
  const state = el('span', `mail-status ${a.teamsStatus === 'connected' ? 'ok' : a.teamsStatus === 'connecting' ? '' : 'bad'}`, STATUS[a.teamsStatus] || a.teamsStatus);
  if (a.teamsError) state.title = a.teamsError;
  const stop = el('button', 'btn', 'Stop reading');
  stop.addEventListener('click', async (e) => { e.preventDefault(); drawMail(await api.mail('teams-stop', { id: a.id })); });
  return mailOpt('Teams cards', pick, state, stop);
}

async function addCalendar() {
  const name = $('cal-name').value.trim();
  const address = $('cal-address').value.trim();
  if (!name || !address) { say('Fill in a name and the calendar\'s address.'); return; }
  $('cal-add').disabled = true;
  say('Reading the calendar…');
  const info = await api.mail('calendar-add', { name, address });
  $('cal-add').disabled = false;
  $('cal-address').value = ''; // never kept in the page
  if (info.ok) $('cal-name').value = '';
  say('');
  drawMail(info);
}

function drawMail(info) {
  const list = $('mail-list');
  list.textContent = '';
  if (!info.accounts.length && !(info.calendars || []).length) list.append(el('p', 'help', 'No account yet. Add one below: new mail then shows as a card at the top right, with a summary.'));
  for (const a of info.accounts) {
    const text = el('div', 'mail-who');
    const opts = [];
    text.append(el('span', 'mail-address', a.address), el('span', `mail-status ${a.status === 'connected' ? 'ok' : a.status === 'connecting' ? '' : 'bad'}`, `${STATUS[a.status] || a.status} · ${a.host}`));
    if (a.error) text.append(el('span', 'mail-error', a.error));
    if (a.calendar) { // a Microsoft account: which of its calendar entries get a card before they start
      opts.push(calendarPick(a.id, a.calendar));
      // what the calendar is called ("put it in my work calendar"), and whether entries may be added to it
      const name = el('input');
      name.type = 'text';
      name.value = a.label;
      name.maxLength = 24;
      name.spellcheck = false;
      name.title = 'How you call this calendar when asking: work, private, family…';
      name.addEventListener('change', async () => { drawMail(await api.mail('label', { id: a.id, label: name.value })); });
      name.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); name.blur(); } });
      let extra;
      if (a.write) extra = el('span', 'mail-status ok', 'can add and change entries');
      else {
        const allow = el('button', 'btn', 'Allow adding entries'); // covers changing and deleting too
        allow.title = 'Opens Microsoft\'s sign-in page once more, to also allow adding, changing and deleting entries in this calendar';
        allow.addEventListener('click', async (e) => { e.preventDefault(); allow.disabled = true; say('Your browser is opening Microsoft\'s sign-in page. Finish there, then come back.'); const info = await api.mail('calendar-write', { id: a.id }); say(''); drawMail(info); });
        extra = allow;
      }
      opts.push(mailOpt('Calendar name', name, extra));
      opts.push(teamsOpt(a));
      if (a.teams && a.teamsError) text.append(el('span', 'mail-error', a.teamsError));
    }
    list.append(mailRow(text, a.id, opts));
  }
  for (const c of info.calendars || []) { // calendars read by their address
    const text = el('div', 'mail-who');
    text.append(el('span', 'mail-address', c.name), el('span', `mail-status ${c.read ? 'ok' : c.error ? 'bad' : ''}`, `${c.read ? 'read' : c.error ? 'not read' : c.calendar === 'off' ? 'off' : 'reading…'} · calendar by address, read-only`));
    if (c.error) text.append(el('span', 'mail-error', c.error));
    list.append(mailRow(text, c.id, [calendarPick(c.id, c.calendar)]));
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
  enterPrefs('mail');
  $('cal-address').value = '';
  (mailKind === 'microsoft' ? $('mail-ms') : mailKind === 'calendar' ? $('cal-name') : $('mail-address')).focus();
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
$('mail-kind-cal').addEventListener('click', () => { showKind('calendar'); say(''); $('cal-name').focus(); });
$('cal-add').addEventListener('click', addCalendar);
for (const id of ['cal-name', 'cal-address']) $(id).addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); addCalendar(); } });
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
