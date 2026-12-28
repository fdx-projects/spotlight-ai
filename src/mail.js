'use strict';
/*
 * Mail: watches the inbox of each account the user added (IMAP, read-only) and hands new messages to the
 * background queue, which summarizes them and shows a card (background.js, notice.js).
 * Nothing is ever changed in a mailbox: the inbox is opened read-only, so nothing is marked as read, moved or deleted.
 * Passwords never pass through here in the settings file's form: main.js decrypts one only to sign in.
 */
const fs = require('fs');
const dns = require('dns');
const { ImapFlow } = require('imapflow');
const { simpleParser } = require('mailparser');
const codes = require('./codes');
const lang = require('./lang');
const { nameOf, MOST_BYTES } = require('./attachments');
const { linksFromHtml, oddLinks } = require('./phishing');

const SOURCE_BYTES = 300000; // how much of one message is fetched: enough for its text, not for its attachments
const CATCH_UP_HOURS = 12; // after a restart: unread mail newer than this still gets a card…
const CATCH_UP_MOST = 5; // …but only the newest few per account
const KNOWN = [ // mail domain or the name in its MX record -> where its IMAP server is
  [/(^|\.)gmail\.com$|(^|\.)googlemail\.com$|google\.com$/, 'imap.gmail.com'],
  [/spacemail\.com$/, 'mail.spacemail.com'],
  [/(^|\.)yahoo\.[a-z.]+$|yahoodns\.net$/, 'imap.mail.yahoo.com'],
  [/(^|\.)icloud\.com$|(^|\.)me\.com$/, 'imap.mail.me.com'],
  [/(^|\.)zoho\.[a-z]+$/, 'imap.zoho.com'],
];
// Microsoft's services no longer take a password over IMAP: they need Microsoft's own sign-in, which is not built yet.
const MICROSOFT = /(^|\.)(hotmail|outlook|live|msn)\.[a-z.]+$|outlook\.com$|protection\.outlook\.com$|office365\.com$/;

const domainOf = (address) => String(address || '').trim().toLowerCase().split('@')[1] || '';

/** "mail.example.org", "mail.example.org:993" or "127.0.0.1:1143" -> { host, port, secure }. A plain connection only to this PC. */
function parseServer(text) {
  const m = String(text || '').trim().toLowerCase().match(/^([a-z0-9.-]+)(?::(\d{1,5}))?$/);
  if (!m) return null;
  const port = Number(m[2]) || 993;
  const local = m[1] === '127.0.0.1' || m[1] === 'localhost';
  if (port < 1 || port > 65535 || (port !== 993 && !local)) return null; // anywhere else only the encrypted port
  return { host: m[1], port, secure: !(local && port !== 993) };
}

/**
 * Where is this address's mail server? From the address itself, or from where the domain's mail is delivered.
 * @returns {Promise<{host?: string, microsoft?: boolean}>}
 */
async function guessServer(address, resolveMx = dns.promises.resolveMx) {
  const domain = domainOf(address);
  if (!domain) return {};
  if (MICROSOFT.test(domain)) return { microsoft: true };
  for (const [re, host] of KNOWN) if (re.test(domain)) return { host };
  let mx = [];
  try { mx = (await resolveMx(domain)).sort((a, b) => a.priority - b.priority).map((r) => String(r.exchange).toLowerCase().replace(/\.$/, '')); } catch { /* no answer: the user names the server */ }
  for (const name of mx) {
    if (MICROSOFT.test(name)) return { microsoft: true };
    for (const [re, host] of KNOWN) if (re.test(name)) return { host };
  }
  return {};
}

/** Text of a message as it travels -> what a card needs. */
/** "Ann Lee <ann@example.org>, Tom Baker <tom@example.org>" from a To or Cc header: at most eight, then "and N more". */
function people(field) {
  const list = [].concat(field || []).flatMap((f) => (f && f.value) || []).filter((p) => p && (p.address || p.name));
  const shown = list.slice(0, 8).map((p) => (p.name && p.address ? `${p.name} <${p.address}>` : p.address || p.name));
  return shown.join(', ') + (list.length > 8 ? ` and ${list.length - 8} more` : '');
}

/** The names of the attached files, from the server's own outline of a message: nothing of the files is fetched. */
function attachedNames(node) {
  if (!node) return [];
  if (node.childNodes && !/^message\//i.test(node.type || '')) return node.childNodes.flatMap(attachedNames);
  const name = nameOf({ type: node.type, name: (node.dispositionParameters || {}).filename || (node.parameters || {}).name, disposition: node.disposition, cid: node.id });
  return name ? [name] : [];
}

async function readMessage(source) {
  const mail = await simpleParser(source, { skipImageLinks: true, skipTextToHtml: true, skipTextLinks: true });
  const replyTo = (mail.replyTo && mail.replyTo.value && mail.replyTo.value[0] && mail.replyTo.value[0].address) || '';
  const from = (mail.from && mail.from.value && mail.from.value[0]) || {};
  const headers = new Map();
  for (const h of mail.headerLines || []) headers.set(h.key, String(h.line).slice(h.key.length + 1).trim());
  // the new part only: what the sender quoted from earlier mails is left out
  const text = String(mail.text || '').replace(/\r/g, '').split('\n').filter((line) => !/^\s*>/.test(line)).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return {
    from: String(from.name || from.address || '').trim(),
    address: String(from.address || '').toLowerCase(),
    subject: String(mail.subject || '').trim(),
    text,
    html: String(mail.html || ''), // for the code finder: some senders put the code only there
    date: mail.date instanceof Date && !Number.isNaN(mail.date.getTime()) ? mail.date : null,
    to: people(mail.to),
    cc: people(mail.cc),
    attachments: (mail.attachments || []).map((a) => a.filename).filter(Boolean),
    headers,
    links: linksFromHtml(mail.html), // where the HTML part's links really lead, for the phishing check
    oddLinks: oddLinks(mail.html),
    replyTo: String(replyTo).toLowerCase(),
  };
}

/**
 * Does this message get a card? With 'people' only mail a person wrote: newsletters, lists and automatic senders are
 * left out. With 'all' everything except what the user sent themselves.
 * @returns {string} '' for yes, or why not
 */
/**
 * Why a mail gets no card, or ''. Modes: 'people' (the default) leaves out newsletters, mailing lists, bulk mail,
 * out-of-office replies and bounces, but not the automatic mail that is about the user: a delivery notice, an order or a
 * booking from a no-reply address with no list headers (the user missed a courier's notice, 2026-12-14). 'automatic' is
 * the strict question "did a machine send this?" (no-reply addresses and auto-generated mail too), asked by the sign-in
 * code finder and by the day's card, which lists only mail people wrote. 'all' and 'off' as they say.
 */
/**
 * An automatic sign-in mail that did not get a code card (older than 15 minutes, or code cards off) gets no ordinary card
 * either: its summary would carry the code onto the list of past cards. Automatic mail never had a card before
 * automatic notices were let in, so this keeps code mail as it was.
 */
const stalecode = (message, automatic, mode) => (mode !== 'all' && automatic && codes.find(message, true) ? 'a sign-in code mail that is no longer fresh, or code cards are off' : '');

function whyNoCard(message, account, mode = 'people') {
  if (mode === 'off') return 'cards are off';
  if (message.address && message.address === String(account.address || '').toLowerCase()) return 'sent by the account itself';
  if (mode === 'all') return '';
  const h = message.headers;
  if (h.has('list-unsubscribe') || h.has('list-id')) return 'a newsletter or mailing list';
  if (/bulk|list|junk/i.test(h.get('precedence') || '')) return 'bulk mail';
  if (/^auto-replied/i.test(h.get('auto-submitted') || '') || h.has('x-autoreply') || h.has('x-autorespond')) return 'an automatic reply';
  if (/^(mailer-daemon|postmaster|bounces?)[^@]*@/i.test(message.address)) return 'a delivery failure notice';
  if (/^(newsletters?|news|marketing|promo(tions?)?)[^@]*@/i.test(message.address)) return 'a newsletter sender';
  if (mode !== 'automatic') return '';
  if (h.has('auto-submitted') && !/^no\b/i.test(h.get('auto-submitted'))) return 'an automatic message';
  if (/^(no[-_.]?reply|do[-_.]?not[-_.]?reply|notifications?)[^@]*@/i.test(message.address)) return 'an automatic sender';
  return '';
}

class MailWatch {
  /** A mail that speaks of a code but had none the finder could pick: said in the log, with the numbers blotted out. */
  logMissed(message, account, automatic) {
    const lines = this.codeCards() && !codes.find(message, true) ? codes.missed(message, automatic) : '';
    if (lines) this.log(`mail: ${account.address}: looks like a code mail, but no single code was found in it: ${lines}`);
  }

  /**
   * @param {object} o
   * @param {() => object[]} o.accounts       [{ id, address, host, port, secure, user }]
   * @param {(account: object) => string} o.password
   * @param {string} o.stateFile              where the last message seen per account is kept
   * @param {(item: object) => void} o.onMail
   * @param {() => string} [o.mode]           'people' | 'all' | 'off'
   * @param {() => boolean} [o.codes]         a mail with a one-time code gets a code card (src/codes.js)
   */
  constructor({ accounts, password, stateFile, onMail, mode = () => 'people', codes: codeCards = () => true, log = () => {}, retryMs = 30000, noopMs = 120000 }) {
    Object.assign(this, { accounts, password, stateFile, onMail, mode, codeCards, log, retryMs, noopMs });
    this.running = new Map(); // account id -> { stop(), status, error, client }
    this.state = {};
    try { this.state = JSON.parse(fs.readFileSync(stateFile, 'utf8')) || {}; } catch { /* first run */ }
  }

  saveState() {
    try { fs.writeFileSync(this.stateFile, JSON.stringify(this.state)); } catch (err) { this.log(`mail: could not save its place: ${err.message}`); }
  }

  /** Start watching the accounts that are set up, stop the ones that are gone. Call again after the list changes. */
  refresh() {
    const want = new Map(this.accounts().map((a) => [a.id, a]));
    for (const [id, run] of this.running) if (!want.has(id)) { run.stop(); this.running.delete(id); delete this.state[id]; this.saveState(); }
    for (const [id, account] of want) if (!this.running.has(id)) this.running.set(id, this.watch(account));
  }

  stop() {
    for (const run of this.running.values()) run.stop();
    this.running.clear();
  }

  /** [{ id, status: 'connecting' | 'connected' | 'offline' | 'sign-in failed', error }] */
  status() {
    return [...this.running].map(([id, run]) => ({ id, status: run.status, error: run.error || '' }));
  }

  /**
   * The unread mail of every watched inbox, newest first, for the model's check_mail tool. Looks at the newest 60
   * messages of each; reads without marking anything (the inbox is open read-only).
   * @returns {Promise<{ account: string, error?: string, mails: object[] }[]>}
   */
  async unread(most = 8, { days = 0 } = {}) {
    const since = days > 0 ? Date.now() - days * 86400000 : 0; // the day's card only wants what is recent
    const accounts = new Map(this.accounts().map((a) => [a.id, a]));
    const out = [];
    for (const [id, run] of this.running) {
      const account = accounts.get(id);
      if (!account) continue;
      const client = run.client;
      if (run.status !== 'connected' || !client || !client.mailbox) { out.push({ account: account.address, error: run.error || 'not connected right now', mails: [] }); continue; }
      try {
        const exists = Number(client.mailbox.exists) || 0;
        const fresh = [];
        if (exists) {
          for await (const msg of client.fetch(`${Math.max(1, exists - 59)}:*`, { uid: true, flags: true, internalDate: true })) {
            if (!(msg.flags && msg.flags.has('\\Seen')) && (!since || !msg.internalDate || new Date(msg.internalDate).getTime() >= since)) fresh.push({ uid: msg.uid, at: msg.internalDate });
          }
        }
        fresh.sort((a, b) => b.uid - a.uid);
        const mails = await this.readFor(client, fresh.slice(0, most), account);
        out.push({ account: account.address, more: Math.max(0, fresh.length - mails.length), mails });
      } catch (err) {
        out.push({ account: account.address, error: err.message, mails: [] });
      }
    }
    return out;
  }

  /**
   * The mail of every watched inbox, read or unread, old or new, that holds all the words (in its sender, subject or
   * text), newest first. The server does the looking, one word at a time; only the inbox, the one folder that is open.
   * @param {string} words
   * @param {{days?: number, before?: Date, most?: number}} [o]   days: only mail of the last so many days; before: only mail from before this day; also: the same words in other languages,
   *   each of which finds mail by itself
   */
  async search(words, { days = 0, before = null, most = 30, also = [] } = {}) {
    // The server looks for a piece of text, so a word goes without its ending: "struja" has to find "struju" too
    const lists = [words, ...also].map((text) => String(text || '').replace(/["\\]/g, ' ').split(/\s+/).filter((w) => w.length > 1).slice(0, 5).map((w) => lang.stem(w.toLowerCase()))).filter((list) => list.length);
    const since = days > 0 ? new Date(Date.now() - days * 86400000) : null;
    const accounts = new Map(this.accounts().map((a) => [a.id, a]));
    const out = [];
    for (const [id, run] of this.running) {
      const account = accounts.get(id);
      if (!account) continue;
      const client = run.client;
      if (run.status !== 'connected' || !client || !client.mailbox) { out.push({ account: account.address, error: run.error || 'not connected right now', mails: [] }); continue; }
      try {
        const all = new Set();
        for (const list of lists) {
          let uids = null;
          for (const word of list) {
            const found = await client.search({ text: word, ...(since ? { since } : {}), ...(before ? { before } : {}) }, { uid: true });
            const has = new Set(found || []);
            uids = uids ? uids.filter((uid) => has.has(uid)) : [...has];
            if (!uids.length) break;
          }
          for (const uid of uids) all.add(uid);
        }
        const uids = [...all].sort((a, b) => b - a);
        const mails = await this.readFor(client, uids.slice(0, most).map((uid) => ({ uid })), account);
        out.push({ account: account.address, more: Math.max(0, uids.length - mails.length), mails });
      } catch (err) {
        out.push({ account: account.address, error: err.message, mails: [] });
      }
    }
    return out;
  }

  /** These messages as the model gets them: the first 24 kB of each, read without marking anything. */
  async readFor(client, picks, account = {}) {
    const mails = [];
    const validity = String(client.mailbox.uidValidity);
    if (!picks.length) return mails;
    const got = new Map(); // all of them in one request: a long list would otherwise wait for the server once per mail
    for await (const one of client.fetch(picks.map((m) => m.uid).join(','), { uid: true, bodyStructure: true, source: { maxLength: 24000 } }, { uid: true })) got.set(one.uid, one);
    for (const m of picks) {
      const one = got.get(m.uid);
      if (!one || !one.source) continue;
      const message = await readMessage(one.source);
      // `auto`: why this one would get no card of its own (a newsletter, an automatic sender), or ''
      mails.push({ from: message.from, address: message.address, subject: message.subject || '(no subject)', date: message.date || (m.at ? new Date(m.at) : null), text: message.text, auto: whyNoCard(message, account, 'automatic'), attachments: attachedNames(one.bodyStructure), files: () => this.files(account.id, validity, m.uid) });
    }
    return mails;
  }

  /**
   * The files attached to one message. The whole message is fetched for them, still without marking anything.
   * @returns {Promise<{ name: string, size: number, get: () => Promise<Buffer> }[]>}
   */
  async files(id, validity, uid) {
    const run = this.running.get(id);
    const client = run && run.client;
    if (!client || run.status !== 'connected' || !client.mailbox) throw new Error('the mail account is not connected right now');
    if (String(client.mailbox.uidValidity) !== validity) throw new Error('the mailbox was rebuilt since the mail was listed; list it again');
    const facts = await client.fetchOne(String(uid), { uid: true, size: true }, { uid: true });
    if (!facts) throw new Error('the mail is no longer in the inbox');
    if (facts.size > MOST_BYTES * 1.4) throw new Error('the mail is too large'); // attachments travel about a third larger than they are
    const one = await client.fetchOne(String(uid), { uid: true, source: true }, { uid: true });
    if (!one || !one.source) throw new Error('the mail is no longer in the inbox');
    const mail = await simpleParser(one.source, { skipImageLinks: true, skipTextToHtml: true, skipTextLinks: true });
    return (mail.attachments || []).map((a) => ({ name: nameOf({ type: a.contentType, name: a.filename, disposition: a.contentDisposition, cid: a.cid }), size: a.size, get: async () => a.content })).filter((f) => f.name);
  }

  client(account, pass) {
    const client = new ImapFlow({ host: account.host, port: account.port, secure: account.secure !== false, auth: { user: account.user || account.address, pass }, logger: false, clientInfo: { name: 'Spotlight AI' } });
    client.on('error', () => {}); // reported through the promise that failed; an unhandled one would end the app
    return client;
  }

  /** Can this account sign in and open its inbox? @returns {Promise<{ok: boolean, text: string}>} */
  async test(account, pass) {
    const client = this.client(account, pass);
    try {
      await client.connect();
      const box = await client.mailboxOpen('INBOX', { readOnly: true });
      await client.logout().catch(() => {});
      return { ok: true, text: `Signed in: ${box.exists.toLocaleString()} messages in the inbox.` };
    } catch (err) {
      try { client.close(); } catch { /* never opened */ }
      return { ok: false, text: explain(err, account) };
    }
  }

  watch(account) {
    const run = { status: 'connecting', error: '', stopped: false, client: null, wake: null };
    run.stop = () => { run.stopped = true; if (run.wake) run.wake(); if (run.client) { try { run.client.close(); } catch { /* already closed */ } } };
    const pause = (ms) => new Promise((resolve) => { const t = setTimeout(resolve, ms); if (t.unref) t.unref(); run.wake = () => { clearTimeout(t); resolve(); }; });
    (async () => {
      let wait = this.retryMs;
      while (!run.stopped) {
        const client = this.client(account, this.password(account));
        run.client = client;
        try {
          await client.connect();
          const box = await client.mailboxOpen('INBOX', { readOnly: true });
          wait = this.retryMs;
          const validity = String(box.uidValidity);
          let place = this.state[account.id];
          const first = !place || place.validity !== validity;
          if (first) { // a new account (or a rebuilt mailbox): what is already there gets no card
            place = { validity, last: Number(box.uidNext) - 1 };
            this.state[account.id] = place;
            this.saveState();
          }
          run.status = 'connected';
          run.error = '';
          this.log(`mail: ${account.address} connected (${box.exists} in the inbox)`);
          let busy = false;
          let again = false;
          const look = async (catchUp) => {
            if (busy) { again = true; return; }
            busy = true;
            try {
              do {
                again = false;
                await this.fetchNew(client, account, place, catchUp);
              } while (again && !run.stopped);
            } catch (err) {
              if (!run.stopped) this.log(`mail: ${account.address}: reading new mail failed: ${err.message}`);
            } finally {
              busy = false;
            }
          };
          client.on('exists', () => { look(false); });
          if (!first) await look(true);
          // The server says when mail arrives; a quiet question now and then also notices a connection that died silently.
          const closed = new Promise((resolve) => client.once('close', resolve));
          const tick = setInterval(() => { if (!busy) client.noop().catch(() => {}); }, this.noopMs);
          if (tick.unref) tick.unref();
          await closed;
          clearInterval(tick);
          if (run.stopped) break;
          run.status = 'offline';
          run.error = 'The connection was lost; trying again.';
          this.log(`mail: ${account.address} lost its connection; trying again`);
        } catch (err) {
          try { client.close(); } catch { /* never opened */ }
          if (run.stopped) break;
          run.error = explain(err, account);
          if (err && err.authenticationFailed) { // a wrong password is not retried: some services lock the account
            run.status = 'sign-in failed';
            this.log(`mail: ${account.address}: sign-in failed; not trying again until the account is added anew`);
            return;
          }
          run.status = 'offline';
          this.log(`mail: ${account.address}: ${run.error}`);
        }
        await pause(wait);
        wait = Math.min(wait * 2, 300000);
      }
    })();
    return run;
  }

  /** Read what came in after the last message seen and hand over the ones that get a card. */
  async fetchNew(client, account, place, catchUp) {
    const got = [];
    for await (const msg of client.fetch(`${place.last + 1}:*`, { uid: true, flags: true, internalDate: true, source: { maxLength: SOURCE_BYTES } }, { uid: true })) {
      if (msg.uid > place.last) got.push({ uid: msg.uid, seen: msg.flags && msg.flags.has('\\Seen'), at: msg.internalDate, source: msg.source });
    }
    if (!got.length) return;
    got.sort((a, b) => a.uid - b.uid);
    place.last = got[got.length - 1].uid;
    this.saveState();
    let fresh = got;
    if (catchUp) { // mail from while the app was closed: only unread, recent, and not a flood
      const since = Date.now() - CATCH_UP_HOURS * 3600000;
      fresh = got.filter((m) => !m.seen && (!m.at || new Date(m.at).getTime() > since)).slice(-CATCH_UP_MOST);
    }
    const mode = this.mode();
    for (const m of fresh) {
      let message;
      try { message = await readMessage(m.source); } catch (err) { this.log(`mail: ${account.address}: a message could not be read: ${err.message}`); continue; }
      const automatic = !!whyNoCard(message, account, 'automatic');
      const code = codes.codeOf(message, account, { on: this.codeCards(), mode, automatic });
      const why = code ? '' : stalecode(message, automatic, mode) || whyNoCard(message, account, mode);
      if (why) { this.log(`mail: ${account.address}: no card for "${message.subject.slice(0, 60)}" from ${message.from} (${why})`); this.logMissed(message, account, automatic); continue; }
      const more = message.attachments.length ? `\n\n(Attached: ${message.attachments.slice(0, 8).join(', ')})` : '';
      this.onMail({
        id: `mail:${account.id}:${place.validity}:${m.uid}`,
        source: 'Mail',
        account: account.address,
        from: message.from,
        address: message.address,
        replyTo: message.replyTo,
        links: message.links,
        ...(message.oddLinks ? { oddLinks: true } : {}),
        to: message.to,
        cc: message.cc,
        title: message.subject || '(no subject)',
        text: `${message.text}${more}`,
        when: message.date ? message.date.toISOString().slice(0, 16).replace('T', ' ') : '',
        ...(code ? { code } : {}),
      });
    }
  }
}

/** A sign-in or connection failure in words the user can act on. */
function explain(err, account) {
  const text = String((err && (err.responseText || err.message)) || 'unknown error');
  if (err && err.authenticationFailed) {
    if (/gmail|google/.test(account.host || '')) return 'Google refused the sign-in. Gmail needs an app password (Google account > Security > 2-Step Verification > App passwords), not your normal password, and IMAP switched on in Gmail\'s settings.';
    return `The mail server refused the sign-in: wrong address or password. (${text.slice(0, 120)})`;
  }
  if (/ENOTFOUND|EAI_AGAIN/.test(text) || (err && /ENOTFOUND|EAI_AGAIN/.test(String(err.code)))) return `The server ${account.host} was not found. Check the server name.`;
  if (/ECONNREFUSED|ETIMEDOUT|timeout/i.test(text) || (err && /ECONNREFUSED|ETIMEDOUT/.test(String(err.code)))) return `The server ${account.host} did not answer on port ${account.port}.`;
  return `Could not connect to ${account.host}: ${text.slice(0, 160)}`;
}

module.exports = { MailWatch, guessServer, parseServer, readMessage, whyNoCard, stalecode, domainOf };
