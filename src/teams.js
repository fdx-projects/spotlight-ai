'use strict';
/*
 * Teams chats of a Microsoft work account, read through Microsoft Graph with the Chat.Read permission (delegated: only
 * the chats the signed-in person is in). Two uses:
 *  - TeamsWatch looks once a minute for new messages and hands each chat that got some to the background queue, which
 *    summarizes it on a card like a mail (no tools, so a chat message can only ever become text).
 *  - chats() and messages() serve the model's check_teams tool.
 * Read-only: nothing is sent, marked as read or changed. Only accounts the user allowed it for in /mail (`teams: true`).
 * Graph does not offer chats of personal Microsoft accounts; a work account needs a Teams licence in its organization.
 */
const fs = require('fs');
const { graphGet } = require('./msgraph');

const CATCH_UP_HOURS = 12; // after a restart: messages newer than this still get a card…
const CATCH_UP_MOST = 5; // …in the newest few chats only
const MOST_MESSAGES = 30; // read per chat: the new messages and the lines before them
const CONTEXT_LINES = 12; // earlier lines given with a card, so "da?" or "Vesna has no orders" can be understood
const MODES = ['all', 'direct', 'off']; // every chat / one-to-one chats and messages that @mention the user / none

/** Teams sends HTML: the text, with mentions as names, emoji as themselves, and paragraphs as lines. */
function chatText(html) {
  return String(html || '')
    .replace(/<emoji[^>]*\balt="([^"]*)"[^>]*>(?:<\/emoji>)?/gi, '$1')
    .replace(/<attachment[^>]*>(?:<\/attachment>)?/gi, ' (attachment) ')
    .replace(/<(br|\/p|\/div|\/li)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    .replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** One Graph chat message, as the rest of the app uses it. `mine`: the user wrote it. */
function readChatMessage(m, meId = '') {
  const user = (m.from && m.from.user) || null;
  const app = (m.from && m.from.application) || null;
  return {
    id: String(m.id || ''),
    at: m.createdDateTime ? new Date(m.createdDateTime) : null,
    from: String((user && user.displayName) || (app && app.displayName) || 'Someone').trim(),
    mine: !!(user && meId && user.id === meId),
    person: !!user, // not a bot or a connector
    text: chatText(m.body && m.body.content),
    real: (m.messageType || 'message') === 'message' && !m.deletedDateTime,
    mentionsMe: !!meId && (m.mentions || []).some((x) => x && x.mentioned && x.mentioned.user && x.mentioned.user.id === meId),
  };
}

const clock = (d) => (d ? `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` : '');

/** The chat's name: its topic, else the other people in it. */
function chatName(chat, names = []) {
  const topic = String(chat.topic || '').trim();
  if (topic) return topic;
  const others = [...new Set(names.filter(Boolean))];
  if (!others.length) return chat.chatType === 'oneOnOne' ? 'One-to-one chat' : chat.chatType === 'meeting' ? 'Meeting chat' : 'Group chat';
  return chat.chatType === 'oneOnOne' ? `Chat with ${others[0]}` : `Chat with ${others.slice(0, 3).join(', ')}${others.length > 3 ? ` and ${others.length - 3} more` : ''}`;
}

/**
 * Does this chat's news get a card? @returns '' for yes, or why not
 * @param {object} chat  Graph chat (chatType)
 * @param {object[]} fresh  readChatMessage results, the new ones from other people
 */
function whyNoCard(chat, fresh, mode = 'all') {
  if (mode === 'off') return 'Teams cards are off';
  if (!fresh.length) return 'nothing new from other people';
  if (!fresh.some((m) => m.person)) return 'only from bots or connectors';
  if (mode === 'direct' && chat.chatType !== 'oneOnOne' && !fresh.some((m) => m.mentionsMe)) return 'a group chat that does not mention you';
  return '';
}

/**
 * The item a chat's new messages become: one card per chat, however many messages came. `before`: the chat's earlier
 * lines (the user's own as "You"). Chat messages are short and lean on what came before: alone, Qwen3.5-9B read
 * "the number of logins seems low" as "check the registration number" and "da?" as "answer her question 'da?'".
 */
function itemFor(account, chat, fresh, before = []) {
  const last = fresh[fresh.length - 1];
  const people = [...new Set(fresh.map((m) => m.from))];
  return {
    id: `teams:${account.id}:${chat.id}:${last.id}`,
    source: 'Teams',
    account: account.address,
    from: people.slice(0, 3).join(', ') + (people.length > 3 ? ` and ${people.length - 3} more` : ''),
    title: chatName(chat, people),
    text: [
      before.length ? `Earlier in this chat (background only: it explains the new messages; do not retell it):\n${before.map((m) => `${m.mine ? 'You' : m.from} (${clock(m.at)}): ${m.text.length > 400 ? `${m.text.slice(0, 400)}…` : m.text}`).join('\n')}\n\nNew messages:` : '',
      fresh.map((m) => `${m.from} (${clock(m.at)}): ${m.text}`).join('\n\n'),
    ].filter(Boolean).join('\n'),
    when: last.at ? last.at.toISOString().slice(0, 16).replace('T', ' ') : '',
  };
}

/** Oldest first by time; Graph's message ids are the moment in milliseconds, which settles a tie. */
const oldestFirst = (list) => [...list].sort((a, b) => ((a.at ? a.at.getTime() : 0) - (b.at ? b.at.getTime() : 0)) || (Number(a.id) - Number(b.id)) || 0);

const latest = (chat) => (chat.lastMessagePreview && chat.lastMessagePreview.createdDateTime) || chat.lastUpdatedDateTime || '';

class TeamsWatch {
  /**
   * @param {object} o
   * @param {() => object[]} o.accounts                  Microsoft accounts with Teams reading allowed: [{ id, address, teamsCards }]
   * @param {(account: object) => Promise<string>} o.access  the shared tokenSource (its permission includes Chat.Read)
   * @param {string} o.stateFile                         where the newest message seen per account is kept
   * @param {(item: object) => void} o.onChat
   */
  constructor({ accounts, access, stateFile, onChat, log = () => {}, everyMs = 60000 }) {
    Object.assign(this, { accounts, access, stateFile, onChat, log, everyMs });
    this.running = new Map();
    this.names = new Map(); // chat id -> [display names of its members], for the tool's list
    this.state = {};
    try { this.state = JSON.parse(fs.readFileSync(stateFile, 'utf8')) || {}; } catch { /* first run */ }
  }

  saveState() {
    try { fs.writeFileSync(this.stateFile, JSON.stringify(this.state)); } catch (err) { this.log(`teams: could not save its place: ${err.message}`); }
  }

  refresh() {
    const want = new Map(this.accounts().map((a) => [a.id, a]));
    for (const [id, run] of this.running) if (!want.has(id)) { run.stop(); this.running.delete(id); delete this.state[id]; this.saveState(); }
    for (const [id, account] of want) if (!this.running.has(id)) this.running.set(id, this.watch(account));
  }

  stop() {
    for (const run of this.running.values()) run.stop();
    this.running.clear();
  }

  /** [{ id, status: 'connecting' | 'connected' | 'offline' | 'sign-in failed' | 'no Teams', error }] */
  status() {
    return [...this.running].map(([id, run]) => ({ id, status: run.status, error: run.error || '' }));
  }

  /** The user's own id in their organization, so their own messages are told apart. */
  async meId(account, token) {
    const place = this.state[account.id];
    if (place && place.me) return place.me;
    const me = await graphGet('/me?$select=id', token);
    return String(me.id || '');
  }

  watch(account) {
    const run = { status: 'connecting', error: '', stopped: false, timer: null };
    run.stop = () => { run.stopped = true; clearTimeout(run.timer); };
    const again = (ms) => { if (run.stopped) return; run.timer = setTimeout(look, ms); if (run.timer.unref) run.timer.unref(); };
    const look = async () => {
      if (run.stopped) return;
      try {
        const token = await this.access(account);
        const me = await this.meId(account, token);
        let place = this.state[account.id];
        const first = !place;
        if (first) { // a new account: what is already there gets no card
          place = { me, since: new Date().toISOString() };
          this.state[account.id] = place;
          this.saveState();
        }
        place.me = me;
        const catchUp = !first && run.status !== 'connected';
        await this.fetchNew(token, account, place, catchUp);
        if (run.status !== 'connected') this.log(`teams: ${account.address} connected`);
        run.status = 'connected';
        run.error = '';
        again(this.everyMs);
      } catch (err) {
        if (run.stopped) return;
        if (err.signInAgain || err.status === 401) {
          run.status = 'sign-in failed';
          run.error = `Microsoft no longer accepts the saved sign-in (${err.message}). Allow Teams again in /mail.`;
          this.log(`teams: ${account.address}: ${run.error}`);
          return;
        }
        if (err.status === 403) { // signed in, but no Teams here: a personal account, no licence, or the organization does not allow it
          run.status = 'no Teams';
          run.error = `Microsoft does not let this account's chats be read (${err.message}). It needs a work account with a Teams licence, and the permission given at sign-in.`;
          this.log(`teams: ${account.address}: ${run.error}`);
          again(3600000); // a licence can come later; look again in an hour, quietly
          return;
        }
        if (run.status !== 'offline') this.log(`teams: ${account.address}: ${err.message}; trying again`);
        run.status = 'offline';
        run.error = err.message;
        again(Math.min(this.everyMs * 2, 300000));
      }
    };
    look();
    return run;
  }

  /** The newest chats, the ones with something newer than the place first. */
  async listChats(token, most = 25) {
    const query = new URLSearchParams({ $expand: 'lastMessagePreview', $orderby: 'lastMessagePreview/createdDateTime desc', $top: String(most) });
    const page = await graphGet(`/me/chats?${query}`, token);
    return page.value || [];
  }

  /** The last messages of one chat, oldest first. */
  async recentMessages(token, chatId, me) {
    const query = new URLSearchParams({ $top: String(MOST_MESSAGES), $orderby: 'createdDateTime desc' });
    const page = await graphGet(`/chats/${encodeURIComponent(chatId)}/messages?${query}`, token);
    return oldestFirst((page.value || []).map((m) => readChatMessage(m, me)));
  }

  /**
   * A chat with news waits one look before it gets a card (`place.waiting`, kept in the state file). Then it gets none
   * when the user has read it in Teams meanwhile or written in it after the news: someone chatting with Teams open
   * does not need a card for every line (a real 50-minute chat would have given 12). New messages during the wait
   * make it wait another look, so a burst of short lines becomes one card.
   */
  async fetchNew(token, account, place, catchUp) {
    const lookStart = Date.now();
    const chats = await this.listChats(token);
    let since = place.since;
    if (catchUp) since = [since, new Date(lookStart - CATCH_UP_HOURS * 3600000).toISOString()].sort().pop(); // older than that: no card
    const waiting = place.waiting || (place.waiting = {});
    const changed = chats.filter((c) => latest(c) > since);
    for (const chat of catchUp ? changed.slice(0, CATCH_UP_MOST) : changed) {
      waiting[chat.id] = { after: waiting[chat.id] ? waiting[chat.id].after : since, seen: lookStart };
    }
    if (changed.length) place.since = changed.map(latest).sort().pop();
    const mode = MODES.includes(account.teamsCards) ? account.teamsCards : 'all';
    const due = Object.keys(waiting).filter((id) => waiting[id].seen < lookStart);
    // oldest news first, so the newest card ends on top
    due.sort((a, b) => String(latest(chats.find((c) => c.id === a) || {})).localeCompare(String(latest(chats.find((c) => c.id === b) || {}))));
    for (const id of due) {
      const { after } = waiting[id];
      delete waiting[id];
      const chat = chats.find((c) => c.id === id);
      if (!chat) continue; // fell out of the newest chats: long ago
      let all;
      try { all = await this.recentMessages(token, id, place.me); } catch (err) { this.log(`teams: ${account.address}: a chat could not be read: ${err.message}`); continue; }
      const cut = Date.parse(after);
      const fresh = all.filter((m) => m.real && !m.mine && m.text && m.at && m.at.getTime() > cut);
      const name = chatName(chat, fresh.map((m) => m.from)).slice(0, 60);
      if (!fresh.length) continue;
      const lastAt = fresh[fresh.length - 1].at.getTime();
      const read = Date.parse((chat.viewpoint && chat.viewpoint.lastMessageReadDateTime) || '') || 0;
      if (read >= lastAt) { this.log(`teams: ${account.address}: no card for "${name}" (read in Teams)`); continue; }
      if (all.some((m) => m.mine && m.at && m.at.getTime() > lastAt)) { this.log(`teams: ${account.address}: no card for "${name}" (you answered)`); continue; }
      const why = whyNoCard(chat, fresh, mode);
      if (why) { this.log(`teams: ${account.address}: no card for "${name}" (${why})`); continue; }
      const firstAt = fresh[0].at.getTime();
      const before = all.filter((m) => m.real && m.text && m.at && m.at.getTime() < firstAt).slice(-CONTEXT_LINES);
      this.onChat(itemFor(account, chat, fresh, before));
    }
    this.saveState();
  }

  /** Display names of a chat's members other than the user, kept for the app's run. */
  async memberNames(token, chat, me) {
    if (chat.topic) return [];
    if (this.names.has(chat.id)) return this.names.get(chat.id);
    let names = [];
    try {
      const page = await graphGet(`/chats/${encodeURIComponent(chat.id)}/members`, token);
      names = (page.value || []).filter((m) => m.userId !== me).map((m) => String(m.displayName || '').trim()).filter(Boolean);
    } catch { /* the list then shows the chat without names */ }
    this.names.set(chat.id, names);
    return names;
  }

  /**
   * The newest chats of every Teams account, for the model's check_teams tool: name, unread or not, the last message.
   * @returns {Promise<{account: string, error?: string, chats: object[]}[]>}
   */
  async chats(most = 12) {
    const out = [];
    for (const account of this.accounts()) {
      try {
        const token = await this.access(account);
        const me = await this.meId(account, token);
        const list = await this.listChats(token, most);
        const chats = [];
        for (const chat of list) {
          const last = chat.lastMessagePreview ? readChatMessage({ messageType: 'message', ...chat.lastMessagePreview }, me) : null;
          const read = chat.viewpoint && chat.viewpoint.lastMessageReadDateTime;
          chats.push({
            account, id: chat.id, type: chat.chatType,
            name: chatName(chat, await this.memberNames(token, chat, me)),
            unread: !!(last && !last.mine && (!read || latest(chat) > read)),
            last,
          });
        }
        out.push({ account: account.address, chats });
      } catch (err) {
        out.push({ account: account.address, error: err.message, chats: [] });
      }
    }
    return out;
  }

  /** The last messages of one chat, oldest first. */
  async messages(account, chatId, most = 15) {
    const token = await this.access(account);
    const me = await this.meId(account, token);
    const query = new URLSearchParams({ $top: String(Math.min(50, most)), $orderby: 'createdDateTime desc' });
    const page = await graphGet(`/chats/${encodeURIComponent(chatId)}/messages?${query}`, token);
    return oldestFirst((page.value || []).map((m) => readChatMessage(m, me)).filter((m) => m.real && m.text));
  }
}

module.exports = { TeamsWatch, chatText, readChatMessage, chatName, whyNoCard, itemFor, MODES };
