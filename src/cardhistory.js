'use strict';
/*
 * Past cards: a card leaves the corner after a short while, and this keeps the recent ones so /cards can show one again.
 * While the app runs a card is kept whole, so a follow-up question still has the message to draw on. The file holds only
 * what the card showed (sender, title, summary): the message's own text is not written to disk.
 */
const fs = require('fs');

const MAX = 50;
const KEEP_MS = 7 * 86400000;

/** What goes into the file: the card's face, not the text it was made from, nor a meeting's join address (it can hold a passcode). */
function face(item) {
  const { text, to, cc, tries, stayMs, open, openLabel, ...rest } = item; // eslint-disable-line no-unused-vars
  return rest;
}

class CardHistory {
  /** @param {{file: string, max?: number, keepMs?: number, log?: Function}} o */
  constructor({ file, max = MAX, keepMs = KEEP_MS, log = () => {} }) {
    Object.assign(this, { file, max, keepMs, log });
    this.items = []; // newest first: { at, item }
  }

  start(now = Date.now()) {
    try {
      const saved = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      this.items = (Array.isArray(saved) ? saved : []).filter((e) => e && Number.isFinite(e.at) && e.item && typeof e.item === 'object' && e.item.id !== undefined && now - e.at < this.keepMs).slice(0, this.max);
    } catch { this.items = []; }
  }

  save() {
    try { fs.writeFileSync(this.file, JSON.stringify(this.items.map((e) => ({ at: e.at, item: face(e.item) })))); } catch (err) { this.log(`cards: the list of past cards could not be saved: ${err.message}`); }
  }

  /** A card was shown. One shown again keeps its place in time only if it is new. */
  add(item, now = Date.now()) {
    const id = String(item.id);
    this.items = [{ at: now, item: { ...item, id } }, ...this.items.filter((e) => String(e.item.id) !== id)].slice(0, this.max);
    this.save();
  }

  /** Newest first, without the ones that are older than a week. */
  list(now = Date.now()) {
    const before = this.items.length;
    this.items = this.items.filter((e) => now - e.at < this.keepMs);
    if (this.items.length !== before) this.save();
    return this.items;
  }

  get(id) {
    return this.items.find((e) => String(e.item.id) === String(id)) || null;
  }
}

module.exports = { CardHistory, face };
