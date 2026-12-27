'use strict';
/* global api, $, el, state, prompt, toggleSettings, toggleMail, toggleWatch, movedTo, applyLayout, chatMode, makeRoom, snapOnce, toBar, swapWindow, frame */
/* exported enterPrefs, leavePrefs, showGroup */
// The settings window: /settings, /mail and /watchers are pages of one window with their list on the left, the way past
// chats are a list beside the conversation. The pages are the same panels as before (#settings, #mail, #watch); this file
// only gives them the window and the list. To the user it is a window of its own: the bar or the chat window turns away and
// fades before it comes in, and the other way round when it closes (swapWindow in windows.js).

const PREFS_LAYOUT = { history: true, chat: true };
const OTHER_PAGES = [['mail', 'Accounts and calendars'], ['watch', 'Watchers']];
let prefsPage = ''; // 'settings', 'mail' or 'watch'
let settingsGroup = 'General';
let prefsToken = 0;
let prefsComing = false; // what was there before is on its way out
let prefsGoing = false; // the settings window is on its way out

const groupNames = () => ['General', ...(state.form || []).map((g) => g.group)];

function drawNav() {
  const current = prefsPage === 'settings' ? settingsGroup : prefsPage;
  const item = (key, label, run) => {
    const b = el('button', 'nav-item', label);
    b.setAttribute('role', 'listitem');
    b.setAttribute('aria-current', String(key === current));
    b.addEventListener('click', run);
    return b;
  };
  $('nav-list').replaceChildren(
    ...groupNames().map((name) => item(name, name, () => { if ($('settings').hidden) toggleSettings(true); $('set-msg').textContent = ''; showGroup(name); })),
    el('div', 'nav-gap'),
    ...OTHER_PAGES.map(([key, label]) => item(key, label, () => { if (prefsPage !== key) (key === 'mail' ? toggleMail : toggleWatch)(true); })),
  );
  $('prefs-title').textContent = prefsPage === 'settings' ? settingsGroup : (OTHER_PAGES.find(([key]) => key === prefsPage) || [])[1] || '';
}

/** Show one page of /settings (its other pages keep what was typed into them until Save). */
function showGroup(name) {
  if (name) settingsGroup = name;
  if (!groupNames().includes(settingsGroup)) settingsGroup = 'General';
  $('set-general').hidden = settingsGroup !== 'General';
  for (const group of document.querySelectorAll('#set-more .set-group')) group.hidden = group.dataset.group !== settingsGroup;
  $('settings').scrollTop = 0;
  drawNav();
}

const noPanel = () => $('settings').hidden && $('mail').hidden && $('watch').hidden;

/** A settings panel was opened: give it the window. */
async function enterPrefs(page) {
  prefsPage = page;
  drawNav();
  const body = document.body;
  if (prefsComing) return;
  if (body.classList.contains('prefs')) {
    if (prefsGoing) prefsToken++; // opened again while it was leaving: it comes back instead
    return;
  }
  prefsComing = true;
  const room = body.classList.contains('chat') ? null : makeRoom(); // from the bar: the window has to be taller
  await swapWindow(1, async () => {
    await room;
    prefsComing = false;
    if (noPanel()) return []; // closed again meanwhile: what was there comes back
    snapOnce();
    body.classList.add('prefs', 'chat');
    // the panel could not take the keyboard while it was not drawn
    const field = [...document.querySelectorAll(':is(#settings, #mail, #watch):not([hidden]) :is(input:not([type="checkbox"]), select)')].find((f) => f.offsetParent);
    if (field) field.focus({ preventScroll: true }); // a page opens at its top, whatever stands above its first field
    movedTo(await api.chats('layout', PREFS_LAYOUT));
    return $('nav-list').children;
  });
}

/** The last settings panel closed: back to the bar, or to the conversation that was there. */
async function leavePrefs() {
  const body = document.body;
  if (!body.classList.contains('prefs')) return;
  const panel = $(prefsPage);
  panel.hidden = false; // it stays to be seen while the window leaves
  if (prefsGoing) return;
  prefsGoing = true;
  const token = ++prefsToken;
  await swapWindow(-1, async () => {
    prefsGoing = false;
    if (token !== prefsToken) return [];
    panel.hidden = true;
    prefsPage = '';
    if (chatMode) snapOnce();
    else {
      $('root').style.opacity = '0'; // the bar's own opening animation would show through before the window has moved
      toBar(); // straight back to the bar
    }
    body.classList.remove('prefs');
    if (!chatMode) body.classList.remove('chat', 'morphed');
    const placed = applyLayout();
    if (!chatMode) {
      try { await placed; await frame(); } finally { $('root').style.opacity = ''; }
    } // a moved window: the bar goes to its usual place before it is seen
    prompt.focus();
    return historyOpen ? $('side-list').children : [];
  });
}

// Shown again after a while, main.js gives the window the bar's width: ask for this window's width again.
api.on('shown', () => { if (document.body.classList.contains('prefs')) api.chats('layout', PREFS_LAYOUT).then(movedTo); });
