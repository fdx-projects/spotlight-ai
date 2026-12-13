'use strict';
/*
 * Clipboard history: the last pieces of text the user copied, kept in memory only (never written to disk,
 * gone when the app quits). What a password manager copies is left out: such programs mark their copies
 * with a clipboard format that asks history tools to look away, and this one does.
 */
const HIDDEN = /ExcludeClipboardContentFromMonitorProcessing|CanIncludeInClipboardHistory|Clipboard Viewer Ignore/i;

class ClipHistory {
  /**
   * @param {{read: () => string, formats: () => string[], max?: number, everyMs?: number, maxChars?: number}} o
   */
  constructor({ read, formats, max = 30, everyMs = 1200, maxChars = 20000 }) {
    Object.assign(this, { read, formats, max, everyMs, maxChars });
    this.items = []; // newest first: { text, at }
    this.last = null;
    this.timer = null;
    this.pausedUntil = 0;
  }

  start() {
    if (this.timer) return;
    // What was copied before the app started is not history. (Electron reads the clipboard asynchronously.)
    Promise.resolve().then(() => this.read()).then((text) => { this.last = text; }, () => { this.last = ''; });
    this.timer = setInterval(() => { this.tick().catch(() => {}); }, this.everyMs);
    if (this.timer.unref) this.timer.unref();
  }

  stop() {
    clearInterval(this.timer);
    this.timer = null;
    this.items = [];
  }

  /** The app is about to use the clipboard itself (the selection toolbar copies and pastes through it). */
  pause(ms) {
    this.pausedUntil = Math.max(this.pausedUntil, Date.now() + ms);
  }

  async tick(now = Date.now()) {
    let text;
    try { text = await this.read(); } catch { return; }
    if (typeof text !== 'string') return;
    if (text === this.last) return;
    this.last = text;
    if (now < this.pausedUntil) return;
    if (!text || !text.trim() || text.length > this.maxChars) return;
    let hidden = false;
    try { hidden = [].concat((await this.formats()) || []).some((f) => HIDDEN.test(f)); } catch { /* no formats to be had */ }
    if (hidden) return;
    this.items = [{ text, at: now }, ...this.items.filter((i) => i.text !== text)].slice(0, this.max);
  }

  /** Text the app itself puts on the clipboard is not something the user copied. */
  wrote(text) {
    this.last = text;
  }

  list() {
    return this.items.map((i) => ({ ...i }));
  }
}

module.exports = { ClipHistory };
