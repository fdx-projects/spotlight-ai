'use strict';
/*
 * Past chats: the bar's conversations, kept so the side panel can list them and one can be taken up again.
 * Only what was said is kept: the user's words and the model's answers. Tool calls and their results (file text, mail,
 * web pages, the screen) are not, nor pictures or the text of attached documents. A chat whose conversation held such
 * outside text is marked `outside`, so the safety rules still treat it that way when it is taken up again.
 * The file is encrypted by the caller (`seal` / `open`: Windows' own encryption in main.js); without them nothing is written.
 */
const fs = require('fs');

const MAX_CHATS = 100;
const KEEP_MS = 30 * 86400000;
const MAX_TURNS = 80; // turns kept of one chat (the oldest go first)
const MAX_ANSWER = 12000; // characters kept of one answer
const MAX_QUESTION = 4000;
const ATTACHED = /\n\n\(Attached: [^)]*\.\)$/; // what agent.js adds to a request that came with files

const fold = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/\p{M}+/gu, '').replace(/đ/g, 'd');

/** The chat's name in the list: the user's first request, on one line, cut at a word. */
function titleOf(text) {
  const line = String(text || '').replace(ATTACHED, '').replace(/\s+/g, ' ').trim();
  if (line.length <= 60) return line || 'Chat';
  const cut = line.slice(0, 60);
  const space = cut.lastIndexOf(' ');
  return `${(space > 30 ? cut.slice(0, space) : cut).replace(/[\s,.;:!?-]+$/, '')}…`;
}

/** Which group of the list a moment falls in, counted in local days. */
function groupOf(at, now = Date.now()) {
  const day = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
  const days = Math.round((day(now) - day(at)) / 86400000);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 7) return 'This week';
  return 'Earlier';
}

class ChatHistory {
  /** @param {{file: string, seal?: (text: string) => Buffer, open?: (data: Buffer) => string, max?: number, keepMs?: number, log?: Function}} o */
  constructor({ file, seal = null, open = null, max = MAX_CHATS, keepMs = KEEP_MS, log = () => {} }) {
    Object.assign(this, { file, seal, open, max, keepMs, log });
    this.chats = []; // newest first: { id, at, updated, title, outside, turns: [{ q, a, picture?, files? }] }
  }

  start(now = Date.now()) {
    this.chats = [];
    if (!this.open) return;
    let data;
    try { data = fs.readFileSync(this.file); } catch { return; } // none yet
    try {
      const saved = JSON.parse(this.open(data));
      this.chats = (Array.isArray(saved) ? saved : []).filter((c) => c && typeof c.id === 'string' && Number.isFinite(c.updated) && Array.isArray(c.turns) && c.turns.length && now - c.updated < this.keepMs).slice(0, this.max);
    } catch (err) {
      this.log(`chats: the past chats could not be read (${err.message}); starting an empty list`);
    }
  }

  save() {
    if (!this.seal) return;
    try { fs.writeFileSync(this.file, this.seal(JSON.stringify(this.chats))); } catch (err) { this.log(`chats: the past chats could not be saved: ${err.message}`); }
  }

  /**
   * A turn finished. Adds it to chat `id`, or starts a new chat when there is none with that id; the chat moves to the top.
   * @returns {string} the chat's id
   */
  addTurn(id, turn, { outside = false } = {}, now = Date.now()) {
    const q = String(turn.q || '').replace(ATTACHED, '').trim().slice(0, MAX_QUESTION);
    const a = String(turn.a || '').trim().slice(0, MAX_ANSWER);
    if (!q && !a) return id;
    const one = { q, a, ...(turn.picture ? { picture: true } : {}), ...(Array.isArray(turn.files) && turn.files.length ? { files: turn.files.slice(0, 10).map(String) } : {}) };
    let chat = id ? this.chats.find((c) => c.id === id) : null;
    if (!chat) {
      chat = { id: `${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`, at: now, updated: now, title: titleOf(q), outside: false, turns: [] };
    }
    chat.turns = [...chat.turns, one].slice(-MAX_TURNS);
    chat.updated = now;
    chat.outside = chat.outside || !!outside;
    this.chats = [chat, ...this.chats.filter((c) => c.id !== chat.id)].slice(0, this.max);
    this.save();
    return chat.id;
  }

  get(id) {
    return this.chats.find((c) => c.id === id) || null;
  }

  remove(id) {
    const before = this.chats.length;
    this.chats = this.chats.filter((c) => c.id !== id);
    if (this.chats.length !== before) this.save();
  }

  clear() {
    this.chats = [];
    try { fs.rmSync(this.file, { force: true }); } catch { /* already gone */ }
  }

  /** The list for the side panel, newest first; with words, only chats that hold every word (accents folded). */
  list(query = '', now = Date.now()) {
    const before = this.chats.length;
    this.chats = this.chats.filter((c) => now - c.updated < this.keepMs);
    if (this.chats.length !== before) this.save();
    const words = fold(query).split(/\s+/).filter(Boolean);
    const found = words.length ? this.chats.filter((c) => {
      const text = fold([c.title, ...c.turns.flatMap((t) => [t.q, t.a])].join('\n'));
      return words.every((w) => text.includes(w));
    }) : this.chats;
    return found.map((c) => ({ id: c.id, title: c.title, updated: c.updated, group: groupOf(c.updated, now), turns: c.turns.length }));
  }
}

module.exports = { ChatHistory, titleOf, groupOf, MAX_CHATS, KEEP_MS };
