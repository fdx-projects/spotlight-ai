'use strict';
/* global api, $, el, state, prompt, toggleSettings, toggleMail, toggleWatch, movedTo, applyLayout, chatMode, makeRoom, snapOnce, toBar */
/* exported enterPrefs, leavePrefs, showGroup */
// The settings window: /settings, /mail and /watchers are pages of one window with their list on the left, the way past
// chats are a list beside the conversation. The pages are the same panels as before (#settings, #mail, #watch); this file
// only gives them the window and the list. The window is the chat window's glass at the width it has with past chats.

const PREFS_LAYOUT = { history: true, chat: true };
const OTHER_PAGES = [['mail', 'Accounts and calendars'], ['watch', 'Watchers']];
let prefsPage = ''; // 'settings', 'mail' or 'watch'
let settingsGroup = 'General';
let prefsToken = 0;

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
    ...groupNames().map((name) => item(name, name, () => { if ($('settings').hidden) toggleSettings(true); showGroup(name); })),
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

/** A settings panel was opened: give it the window. */
async function enterPrefs(page) {
  prefsPage = page;
  drawNav();
  const body = document.body;
  if (body.classList.contains('prefs')) return;
  const token = ++prefsToken;
  if (body.classList.contains('chat')) {
    body.classList.add('prefs'); // from a conversation: the list slides open beside it, as the past chats do
  } else {
    await makeRoom(); // from the bar: the window is tall enough first, then the settings window is there in one step
    if (token !== prefsToken || $('settings').hidden && $('mail').hidden && $('watch').hidden) return;
    snapOnce();
    body.classList.add('prefs', 'chat');
    // the panel could not take the keyboard while it was not drawn
    const field = [...document.querySelectorAll(':is(#settings, #mail, #watch):not([hidden]) :is(input:not([type="checkbox"]), select)')].find((f) => f.offsetParent);
    if (field) field.focus();
  }
  movedTo(await api.chats('layout', PREFS_LAYOUT));
}

/** The last settings panel closed: back to the bar, or to the conversation that was there. */
function leavePrefs() {
  prefsToken++;
  const body = document.body;
  if (!body.classList.contains('prefs')) return;
  prefsPage = '';
  if (!chatMode) toBar(); // straight back to the bar
  body.classList.remove('prefs');
  if (!chatMode) body.classList.remove('chat', 'morphed');
  applyLayout();
  prompt.focus();
}

// Shown again after a while, main.js gives the window the bar's width: ask for this window's width again.
api.on('shown', () => { if (document.body.classList.contains('prefs')) api.chats('layout', PREFS_LAYOUT).then(movedTo); });
