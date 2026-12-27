'use strict';
/* global api, $, el, prompt, closeSheets, enterPrefs */
// The /mail panel: the accounts whose inbox is watched, adding one, and which mail gets a card.
// A password typed here goes straight to the app's main process, which checks it against the server and stores it encrypted.

// What an account's chip says, and how it is coloured: ok (green), wait and off (grey), bad (amber).
const STATUS = {
  connected: ['Watching', 'ok'],
  connecting: ['Connecting…', 'wait'],
  offline: ['Offline, trying again', 'bad'],
  'sign-in failed': ['Sign-in failed', 'bad'],
  'no mailbox': ['No Microsoft mailbox', 'off'],
  'no Teams': ['Teams cannot be read', 'bad'],
};
// The same in a sentence, for the opened account.
const STATUS_LONG = { 'no mailbox': 'This account has no Microsoft mailbox, so no mail is read from it.', 'no Teams': 'The Teams chats of this account cannot be read.' };

let openId = ''; // the account whose options are showing: one at a time, so a long list stays short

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
  const dav = kind === 'caldav';
  $('mail-kind-dav').setAttribute('aria-selected', String(dav));
  $('mail-caldav').hidden = !dav;
  $('dav-add').hidden = !dav;
  $('mail-kind-imap').setAttribute('aria-selected', String(!ms && !cal && !dav));
  $('mail-kind-ms').setAttribute('aria-selected', String(ms));
  $('mail-kind-cal').setAttribute('aria-selected', String(cal));
  $('mail-imap').hidden = ms || cal || dav;
  $('mail-microsoft').hidden = !ms;
  $('mail-calendar').hidden = !cal;
  $('mail-add').hidden = ms || cal || dav;
  $('mail-ms').hidden = !ms;
  $('cal-add').hidden = !cal;
}

/** One setting of an opened account: its name on the left, the controls on the right. */
function mailOpt(name, ...controls) {
  const label = el('label', 'mail-opt');
  const box = el('span', 'mail-opt-controls');
  box.append(...controls);
  label.append(el('span', 'mail-opt-name', name), box);
  return label;
}

/** A status chip: a dot and a few words. */
function chip(text, kind, title) {
  const node = el('span', `chip ${kind || 'wait'}`);
  node.append(el('span', 'chip-dot'), el('span', 'chip-text', text));
  if (title) node.title = title;
  return node;
}

function statusChip(status, error, prefix) {
  const [text, kind] = STATUS[status] || [status, 'bad'];
  return chip(prefix && status !== 'no Teams' ? `${prefix}: ${text.toLowerCase()}` : text, kind, error);
}

/** What kind of account it is, from where its mail is read. */
function kindOf(host) {
  if (host === 'Microsoft') return 'Microsoft';
  if (/(^|\.)(gmail|googlemail)\.com$/i.test(host || '')) return 'Gmail';
  return 'IMAP';
}

/**
 * An account's line: name, kind and status chips, and a button that opens its options underneath.
 * `notes` are sentences about what is wrong, `about` the small print beside Remove.
 */
function mailRow({ id, name, kind, chips, notes, opts, about }) {
  const open = openId === id;
  const row = el('div', `acct${open ? ' open' : ''}`);
  const head = el('button', 'acct-head');
  head.type = 'button';
  head.dataset.id = id;
  head.setAttribute('aria-expanded', String(open));
  const who = el('span', 'acct-name', name);
  who.title = name;
  const state = el('span', 'acct-chips');
  state.append(...chips);
  const arrow = el('span', 'acct-arrow');
  arrow.setAttribute('aria-hidden', 'true');
  const left = el('span', 'acct-who');
  left.append(who, el('span', 'acct-kind', kind));
  head.append(left, state, arrow);
  head.addEventListener('click', () => {
    openId = open ? '' : id;
    for (const other of $('mail-list').querySelectorAll('.acct')) {
      const mine = other === row && !open;
      other.classList.toggle('open', mine);
      other.querySelector('.acct-head').setAttribute('aria-expanded', String(mine));
      other.querySelector('.acct-more').hidden = !mine;
    }
  });
  const more = el('div', 'acct-more');
  more.hidden = !open;
  if (notes && notes.length) { const box = el('div', 'acct-notes'); for (const text of notes) box.append(el('p', 'acct-note', text)); more.append(box); }
  if (opts.length) { const box = el('div', 'mail-opts'); box.append(...opts); more.append(box); }
  const foot = el('div', 'acct-foot');
  const remove = el('button', 'btn quiet', 'Remove');
  remove.title = `Remove ${name} from Spotlight AI`;
  remove.addEventListener('click', async () => { if (openId === id) openId = ''; drawMail(await api.mail('remove', { id })); });
  foot.append(el('span', 'acct-about', about || ''), remove);
  more.append(foot);
  row.append(head, more);
  return row;
}

/** A named group of account lines in one box. */
function mailGroup(title, rows) {
  const group = el('div', 'acct-group');
  const head = el('h3', 'acct-title', title);
  head.append(el('span', 'acct-count', String(rows.length)));
  const box = el('div', 'acct-box');
  box.append(...rows);
  group.append(head, box);
  return group;
}

/** What a calendar read by address or CalDAV is called: how you say where an entry goes. */
function calendarNameOpt(c) {
  const name = el('input');
  name.type = 'text';
  name.value = c.name;
  name.maxLength = 24;
  name.spellcheck = false;
  name.title = 'How you call this calendar when asking: work, family, club…';
  name.addEventListener('change', async () => { drawMail(await api.mail('calendar-rename', { id: c.id, name: name.value })); });
  name.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); name.blur(); } });
  return mailOpt('Calendar name', name);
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
    return mailOpt('Teams chats', allow);
  }
  const pick = el('select');
  for (const [value, name] of [['all', 'Every chat'], ['direct', 'One-to-one and @mentions'], ['off', 'No cards']]) { const o = el('option', '', name); o.value = value; pick.append(o); }
  pick.value = a.teamsCards;
  pick.title = 'Which new chat messages get a card. The bar can read your chats either way.';
  pick.addEventListener('change', async () => { drawMail(await api.mail('teams-cards', { id: a.id, mode: pick.value })); });
  const stop = el('button', 'btn', 'Stop reading');
  stop.addEventListener('click', async (e) => { e.preventDefault(); drawMail(await api.mail('teams-stop', { id: a.id })); });
  return mailOpt('Teams cards', pick, stop);
}

async function addCaldav() {
  const name = $('dav-name').value.trim();
  const server = $('dav-server').value.trim();
  const user = $('dav-user').value.trim();
  const password = $('dav-pass').value;
  if (!name || !server || !user || !password) { say('Fill in a name, the server, the login and the password.'); return; }
  $('dav-add').disabled = true;
  say('Asking the server for your calendars…');
  const info = await api.mail('caldav-add', { name, server, user, password });
  $('dav-add').disabled = false;
  $('dav-pass').value = ''; // never kept in the page
  if (info.ok) { $('dav-name').value = ''; $('dav-user').value = ''; $('dav-server').value = ''; }
  say('');
  drawMail(info);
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
  const page = $('mail');
  const top = page.scrollTop;
  const held = document.activeElement && document.activeElement.closest('#mail-list .acct-head'); // the list is drawn anew: the keyboard stays on its line
  const heldId = held ? held.dataset.id : '';
  list.textContent = '';
  if (!info.accounts.length && !(info.calendars || []).length) list.append(el('p', 'help', 'No account yet. Add one below: new mail then shows as a card at the top right, with a summary.'));
  const microsoft = [];
  const boxes = [];
  for (const a of info.accounts) {
    const kind = kindOf(a.host);
    const chips = [statusChip(a.status, a.error)];
    const notes = [];
    const opts = [];
    if (STATUS_LONG[a.status]) notes.push(STATUS_LONG[a.status]);
    if (a.error) notes.push(a.error);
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
      opts.push(mailOpt('Calendar name', name));
      let extra;
      if (a.write) extra = el('span', 'mail-status ok', 'Allowed: entries can be added and changed');
      else {
        const allow = el('button', 'btn', 'Allow adding entries'); // covers changing and deleting too
        allow.title = 'Opens Microsoft\'s sign-in page once more, to also allow adding, changing and deleting entries in this calendar';
        allow.addEventListener('click', async (e) => { e.preventDefault(); allow.disabled = true; say('Your browser is opening Microsoft\'s sign-in page. Finish there, then come back.'); const info = await api.mail('calendar-write', { id: a.id }); say(''); drawMail(info); });
        extra = allow;
      }
      opts.push(mailOpt('Calendar entries', extra));
      opts.push(teamsOpt(a));
      if (a.teams) {
        // Teams gets a chip of its own only when it is not simply working: the line stays short, a problem stays in view
        if (a.teamsStatus !== 'connected') chips.push(statusChip(a.teamsStatus, a.teamsError, 'Teams'));
        if (a.teamsError) notes.push(`Teams: ${a.teamsError}`); // the server's own words say more than ours
        else if (STATUS_LONG[a.teamsStatus]) notes.push(STATUS_LONG[a.teamsStatus]);
      }
    }
    const about = kind === 'Microsoft' ? `Microsoft sign-in · mail and calendar${a.teams ? ', Teams chats' : ''}` : `${a.host} · inbox, read-only`;
    (kind === 'Microsoft' ? microsoft : boxes).push(mailRow({ id: a.id, name: a.address, kind, chips, notes, opts, about }));
  }
  const calendars = [];
  for (const c of info.calendars || []) { // calendars read by their address, or from a CalDAV server
    const state = c.read ? chip('Read', 'ok') : c.error ? chip('Not read', 'bad', c.error) : c.calendar === 'off' ? chip('Off', 'off') : chip('Reading…', 'wait');
    if (c.kind !== 'caldav') { calendars.push(mailRow({ id: c.id, name: c.name, kind: 'iCal', chips: [state], notes: c.error ? [c.error] : [], opts: [calendarNameOpt(c), calendarPick(c.id, c.calendar)], about: 'Calendar by address · read-only' })); continue; }
    const chips = [state];
    if (c.write) chips.push(chip('Can add entries', 'ok', 'Entries can be added from the bar; each one is shown to you first'));
    const toggle = el('button', 'btn', c.write ? 'Stop adding' : 'Allow adding entries');
    toggle.title = c.write ? 'Spotlight AI will only read this calendar again' : 'Lets Spotlight AI add entries to this calendar. Each one is shown to you first; nothing existing is changed or deleted, and nobody is invited.';
    toggle.addEventListener('click', async (e) => { e.preventDefault(); toggle.disabled = true; drawMail(await api.mail(c.write ? 'caldav-write-off' : 'caldav-write', { id: c.id })); });
    const entries = c.write ? mailOpt('Calendar entries', el('span', 'mail-status ok', 'Allowed: new entries can be added'), toggle) : mailOpt('Calendar entries', toggle);
    calendars.push(mailRow({ id: c.id, name: c.name, kind: 'CalDAV', chips, notes: c.error ? [c.error] : [], opts: [calendarNameOpt(c), calendarPick(c.id, c.calendar), entries], about: `${c.server || 'CalDAV'} · ${c.user || ''}`.replace(/ · $/, '') }));
  }
  if (microsoft.length) list.append(mailGroup('Microsoft accounts', microsoft));
  if (boxes.length) list.append(mailGroup('Mailboxes', boxes));
  if (calendars.length) list.append(mailGroup('Other calendars', calendars));
  page.scrollTop = top;
  if (heldId) { const again = [...list.querySelectorAll('.acct-head')].find((b) => b.dataset.id === heldId); if (again) again.focus({ preventScroll: true }); }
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
  openId = '';
  $('mail-pass').value = '';
  showKind(mailKind);
  panel.hidden = false;
  enterPrefs('mail');
  $('cal-address').value = '';
  $('dav-pass').value = '';
  // the page opens at its top, on the accounts: the field that takes the keyboard is below them and must not pull the view down
  (mailKind === 'microsoft' ? $('mail-ms') : mailKind === 'calendar' ? $('cal-name') : $('mail-address')).focus({ preventScroll: true });
  panel.scrollTop = 0;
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
$('mail-kind-dav').addEventListener('click', () => { showKind('caldav'); say(''); $('dav-name').focus(); });
$('dav-add').addEventListener('click', addCaldav);
for (const id of ['dav-name', 'dav-server', 'dav-user', 'dav-pass']) $(id).addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); addCaldav(); } });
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
// keep the list's status fresh while the panel is open (not while a field or button of an opened account has the keyboard)
setInterval(async () => { if (!$('mail').hidden && !$('mail-add').disabled && !$('mail-ms').disabled && !(document.activeElement && document.activeElement.closest('#mail-list select, #mail-list input, #mail-list .btn'))) drawMail(await api.mail('list')); }, 3000);
