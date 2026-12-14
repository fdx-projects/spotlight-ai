'use strict';
/*
 * System controls: volume, mute, brightness, dark or light mode, Wi-Fi, Bluetooth, lock, and what is playing
 * (play, pause, next, previous: asked of the player through Windows, so "pause" never starts anything).
 * The work is done by controls.ps1; this side checks what is asked and words the answer.
 */
const { spawn, execFile } = require('child_process');
const fs = require('fs');
const path = require('path');

const SCRIPT = path.join(__dirname, 'controls.ps1');
const ON_OFF = new Set(['on', 'off']);
const MEDIA = { play: 'play', resume: 'play', pause: 'pause', toggle: 'toggle', playpause: 'toggle', next: 'next', skip: 'next', previous: 'previous', prev: 'previous', back: 'previous', stop: 'stop' };
const MEDIA_WORDS = { play: 'Resume what was playing', pause: 'Pause what is playing', toggle: 'Play or pause', next: 'Skip to the next track', previous: 'Go back to the previous track', stop: 'Stop what is playing' };

/** What may be asked: { control, value } in a fixed form, or { error }. */
function check(control, value) {
  const c = String(control || '').toLowerCase().replace(/[^a-z]/g, '');
  const v = typeof value === 'string' ? value.trim().toLowerCase().replace(/%$/, '') : value;
  if (c === 'volume' || c === 'brightness') {
    const n = Number(v);
    if (v === '' || v === null || v === undefined || !Number.isFinite(n) || n < 0 || n > 100) return { error: `${c} takes a number from 0 to 100.` };
    return { control: c, value: Math.round(n) };
  }
  if (c === 'mute') return { control: 'mute', value: !(v === false || v === 'false' || v === 'off' || v === 'no' || v === 0) };
  if (c === 'unmute') return { control: 'mute', value: false };
  if (c === 'theme' || c === 'darkmode') {
    const t = v === true || v === 'on' || v === 'dark' ? 'dark' : v === false || v === 'off' || v === 'light' ? 'light' : '';
    return t ? { control: 'theme', value: t } : { error: 'theme takes dark or light.' };
  }
  if (c === 'wifi' || c === 'bluetooth') {
    const s = v === true ? 'on' : v === false ? 'off' : String(v);
    return ON_OFF.has(s) ? { control: c, value: s } : { error: `${c} takes on or off.` };
  }
  if (c === 'lock') return { control: 'lock', value: '' };
  if (c === 'media' || c === 'music' || c === 'playback') {
    const m = MEDIA[String(v ?? '').replace(/[^a-z]/g, '')];
    return m ? { control: 'media', value: m } : { error: 'media takes play, pause, toggle, next, previous or stop.' };
  }
  return { error: 'Unknown control. Use volume, mute, brightness, theme, wifi, bluetooth, lock or media.' };
}

/** A few words for a row or a confirmation. */
function describe({ control, value }) {
  switch (control) {
    case 'volume': return `Set the volume to ${value}%`;
    case 'brightness': return `Set the screen brightness to ${value}%`;
    case 'mute': return value ? 'Mute the sound' : 'Turn the sound back on';
    case 'theme': return `Switch Windows to ${value} mode`;
    case 'wifi': return `Turn Wi-Fi ${value}`;
    case 'bluetooth': return `Turn Bluetooth ${value}`;
    case 'lock': return 'Lock the PC';
    case 'media': return MEDIA_WORDS[value] || 'Media';
    default: return String(control);
  }
}

function script(control, value) {
  return new Promise((resolve) => {
    let text;
    try { text = fs.readFileSync(SCRIPT, 'utf8'); } catch (err) { return resolve({ ok: false, error: err.message }); }
    const ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '& ([scriptblock]::Create([Console]::In.ReadToEnd()))'], {
      windowsHide: true,
      env: { ...process.env, SPOT_CONTROL: String(control), SPOT_VALUE: String(value) },
    });
    let out = '';
    const timer = setTimeout(() => { ps.kill(); resolve({ ok: false, error: 'Windows took too long to answer.' }); }, 25000);
    ps.stdout.on('data', (d) => { out += d; });
    ps.on('error', (err) => { clearTimeout(timer); resolve({ ok: false, error: err.message }); });
    ps.on('close', () => {
      clearTimeout(timer);
      const line = out.trim().split(/\r?\n/).filter((l) => l.startsWith('{')).pop();
      try { resolve(JSON.parse(line)); } catch { resolve({ ok: false, error: 'Windows gave no answer.' }); }
    });
    ps.stdin.end(text);
  });
}

// A test copy changes nothing on the PC: it answers as if it had (main.js turns this on).
let dry = false;
const setDry = (on) => { dry = !!on; };

/** Carry one out. @returns {Promise<{ok: boolean, text: string}>} */
async function apply(asked) {
  const { control, value } = asked;
  if (dry) return { ok: true, text: `${describe(asked)}: done (test copy, nothing changed).` };
  if (control === 'lock') {
    await new Promise((resolve) => execFile('rundll32.exe', ['user32.dll,LockWorkStation'], { windowsHide: true }, () => resolve()));
    return { ok: true, text: 'Locked the PC.' };
  }
  const res = await script(control, value);
  if (!res.ok) return { ok: false, text: res.error || 'That did not work.' };
  switch (control) {
    case 'volume': return { ok: true, text: `Volume is at ${res.volume}%.` };
    case 'mute': return { ok: true, text: res.muted ? 'Sound is muted.' : 'Sound is on.' };
    case 'brightness': return { ok: true, text: `Brightness is at ${[].concat(res.brightness).join('% and ')}%.` };
    case 'theme': return { ok: true, text: `Windows is in ${res.theme} mode.` };
    case 'media': {
      const now = String(res.playing || '').toLowerCase();
      if (value === 'next' || value === 'previous') return { ok: true, text: `Went to the ${value} track${now ? `; the player is ${now}` : ''}.` };
      return { ok: true, text: `The player is ${now || 'done'}.` };
    }
    default: return { ok: true, text: `${control === 'wifi' ? 'Wi-Fi' : 'Bluetooth'} is ${String(res.state).toLowerCase()}.` };
  }
}

/** Where things stand now: { volume, muted, brightness: number[], theme, radios: [{kind, state}], media: 'Playing' | 'Paused' | … | '' }. */
async function status() {
  if (dry) return { ok: true, volume: 50, muted: false, brightness: [70], theme: 'dark', radios: [{ kind: 'WiFi', state: 'On' }, { kind: 'Bluetooth', state: 'Off' }], media: 'Paused' };
  const res = await script('status', '');
  return res.ok ? { ...res, brightness: [].concat(res.brightness === undefined ? [] : res.brightness), radios: [].concat(res.radios || []) } : res;
}

module.exports = { check, describe, apply, status, setDry };
