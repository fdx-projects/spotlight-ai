'use strict';
/*
 * Microsoft accounts (Hotmail, Outlook.com, Microsoft 365): these take no password over IMAP, so the user signs in
 * on Microsoft's own page in their browser and the app gets permission to READ mail and calendar through
 * Microsoft Graph. The app never sees the password. What it keeps is a refresh token, stored encrypted by main.js.
 *
 * Sign-in is the standard flow for desktop apps: authorization code with PKCE, answered on a port of this PC.
 * It needs an application (client) ID registered with Microsoft; that ID is an identifier, not a secret.
 */
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const codes = require('./codes');
const { nameOf, MOST_BYTES } = require('./attachments');

const LOGIN = () => process.env.SPOTLIGHT_AI_MS_LOGIN_URL || 'https://login.microsoftonline.com/common/oauth2/v2.0';
const GRAPH = () => process.env.SPOTLIGHT_AI_GRAPH_URL || 'https://graph.microsoft.com/v1.0';
// Spotlight AI's own registration with Microsoft (an identifier, not a secret). A user can put their own in its place (/mail).
const BUILT_IN_CLIENT_ID = 'b80ed48c-58c5-49a6-95f4-e6dc50dffe47';
const SCOPES = 'offline_access User.Read Mail.Read Calendars.Read'; // read-only; nothing here can send or change anything
// Only for an account the user allowed it for in /mail: entries can then be added to its calendar. Mail stays read-only.
const SCOPES_WRITE = 'offline_access User.Read Mail.Read Calendars.ReadWrite';
/**
 * What one account is allowed, as the scopes its sign-in and every renewal ask for. Each is its own choice in /mail:
 * writing to the calendar, and reading Teams chats (Chat.Read: only chats the person is in, never sending). Asking a
 * renewal for more than was granted fails, so this must match what the account's last sign-in allowed.
 */
const scopesFor = ({ write = false, teams = false } = {}) => `${write ? SCOPES_WRITE : SCOPES}${teams ? ' Chat.Read' : ''}`;
const CATCH_UP_HOURS = 12;
const CATCH_UP_MOST = 5;

const isClientId = (text) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(text || '').trim());
const b64url = (buffer) => buffer.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function pkce() {
  const verifier = b64url(crypto.randomBytes(48));
  return { verifier, challenge: b64url(crypto.createHash('sha256').update(verifier).digest()) };
}

async function tokenRequest(fields) {
  let res;
  try {
    res = await fetch(`${LOGIN()}/token`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields).toString() });
  } catch (err) {
    const fail = new Error(`Microsoft's sign-in service could not be reached (${err.message}).`);
    fail.offline = true;
    throw fail;
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.access_token) {
    const fail = new Error(String(json.error_description || json.error || `Microsoft answered ${res.status}`).split(/\r?\n/)[0].slice(0, 240));
    fail.code = json.error || '';
    fail.signInAgain = ['invalid_grant', 'interaction_required', 'consent_required', 'invalid_client', 'unauthorized_client', 'invalid_scope'].includes(fail.code);
    throw fail;
  }
  return { accessToken: json.access_token, refreshToken: json.refresh_token || '', expiresAt: Date.now() + (Number(json.expires_in) || 3600) * 1000 };
}

/** A new access token from the stored refresh token. Microsoft hands out a new refresh token each time: keep it. */
const refresh = (clientId, refreshToken, scopes = SCOPES) => tokenRequest({ client_id: clientId, grant_type: 'refresh_token', refresh_token: refreshToken, scope: scopes });

async function graphGet(pathOrUrl, accessToken, headers = {}) {
  const url = /^https?:/.test(pathOrUrl) ? pathOrUrl : `${GRAPH()}${pathOrUrl}`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}`, ...headers } });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    const fail = new Error(String((body.error && body.error.message) || `Microsoft Graph answered ${res.status}`).slice(0, 240));
    fail.status = res.status;
    fail.code = String((body.error && body.error.code) || '');
    throw fail;
  }
  return res.json();
}

/** Graph answers 401 to a mailbox call when the user has no Microsoft mailbox (a Teams-only plan), as well as when the sign-in is bad: the token is good when /me still answers. */
async function noMailbox(err, accessToken) {
  if (!err || err.status !== 401 || !accessToken) return false;
  try { await graphGet('/me?$select=id', accessToken); return true; } catch { return false; }
}

/** The bytes of something Graph holds: an attached file. */
async function graphBytes(path, accessToken) {
  const res = await fetch(`${GRAPH()}${path}`, { headers: { Authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(120000) });
  if (!res.ok) throw new Error(`Microsoft Graph answered ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

const graphPost = (path, accessToken, body) => graphSend('POST', path, accessToken, body);

/** POST, PATCH or DELETE. Only the calendar of an account the user allowed it for is ever written. */
async function graphSend(method, path, accessToken, body) {
  const res = await fetch(`${GRAPH()}${path}`, { method, headers: { Authorization: `Bearer ${accessToken}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const fail = new Error(String((json.error && json.error.message) || `Microsoft Graph answered ${res.status}`).slice(0, 240));
    fail.status = res.status;
    throw fail;
  }
  return json;
}

const PAGE = (title, text) => `<!doctype html><meta charset="utf-8"><title>Spotlight AI</title><body style="font-family:Segoe UI,system-ui,sans-serif;background:#16161a;color:#fff;display:grid;place-items:center;height:100vh;margin:0"><div style="text-align:center"><h2 style="font-weight:600">${title}</h2><p style="color:#aaa">${text}</p></div>`;

/**
 * Let the user sign in in their browser.
 * @param {object} o
 * @param {string} o.clientId
 * @param {(url: string) => any} o.openUrl   opens the user's browser
 * @param {number} [o.timeoutMs]
 * @param {string} [o.scopes]   what is asked for; reading only unless the user asked for more
 * @param {string} [o.hint]     the address the sign-in page should offer
 * @returns {Promise<{refreshToken: string, address: string, name: string}>}
 */
function signIn({ clientId, openUrl, timeoutMs = 240000, scopes = SCOPES, hint = '', done = '' }) {
  return new Promise((resolve, reject) => {
    const { verifier, challenge } = pkce();
    const state = b64url(crypto.randomBytes(16));
    let redirect = '';
    let done = false;
    const finish = (err, value) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      setTimeout(() => server.close(), 300); // let the page that says "done" go out first
      if (err) reject(err); else resolve(value);
    };
    const server = http.createServer(async (req, res) => {
      const url = new URL(req.url, 'http://localhost');
      const say = (title, text) => { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(PAGE(title, text)); };
      if (url.pathname !== '/' || (!url.searchParams.has('code') && !url.searchParams.has('error'))) { res.writeHead(404); res.end(); return; }
      if (url.searchParams.get('state') !== state) { say('That did not come from this sign-in', 'Close this tab and start again from Spotlight.'); return; } // someone else's page calling the port
      if (url.searchParams.has('error')) {
        const why = String(url.searchParams.get('error_description') || url.searchParams.get('error')).split(/\r?\n/)[0].slice(0, 240);
        say('Sign-in was not completed', 'You can close this tab.');
        finish(new Error(/consent|admin/i.test(why) ? `Microsoft did not allow it: ${why} Your company's administrator has to approve the app for work accounts.` : `Microsoft did not complete the sign-in: ${why}`));
        return;
      }
      try {
        const tokens = await tokenRequest({ client_id: clientId, grant_type: 'authorization_code', code: url.searchParams.get('code'), redirect_uri: redirect, code_verifier: verifier, scope: scopes });
        if (!tokens.refreshToken) throw new Error('Microsoft gave no lasting permission (no refresh token).');
        const me = await graphGet('/me?$select=displayName,mail,userPrincipalName', tokens.accessToken);
        say('Signed in', `${done || 'Spotlight AI can now read new mail for this account.'} You can close this tab.`);
        finish(null, { refreshToken: tokens.refreshToken, address: String(me.mail || me.userPrincipalName || '').toLowerCase(), name: String(me.displayName || '') });
      } catch (err) {
        say('Sign-in failed', 'Go back to Spotlight to see why. You can close this tab.');
        finish(err);
      }
    });
    const timer = setTimeout(() => finish(new Error('No answer came back from Microsoft\'s sign-in page. If it said the app needs admin approval, your company\'s administrator has to allow it; otherwise try again.')), timeoutMs);
    if (timer.unref) timer.unref();
    server.on('error', (err) => finish(new Error(`Could not open a port for the sign-in answer: ${err.message}`)));
    server.listen(0, '127.0.0.1', () => {
      redirect = `http://localhost:${server.address().port}`;
      const query = new URLSearchParams({ client_id: clientId, response_type: 'code', redirect_uri: redirect, response_mode: 'query', scope: scopes, state, code_challenge: challenge, code_challenge_method: 'S256', prompt: 'select_account', ...(hint ? { login_hint: hint } : {}) });
      Promise.resolve().then(() => openUrl(`${LOGIN()}/authorize?${query}`)).catch((err) => finish(new Error(`The browser could not be opened: ${err.message}`)));
    });
  });
}

/** A Graph message -> the same shape mail.js reads an IMAP message into. */
const graphPeople = (list) => { const all = (list || []).map((r) => (r && r.emailAddress) || {}).filter((p) => p.address || p.name); return all.slice(0, 8).map((p) => (p.name && p.address && p.name !== p.address ? `${p.name} <${p.address}>` : p.address || p.name)).join(', ') + (all.length > 8 ? ` and ${all.length - 8} more` : ''); };

function readGraphMessage(m) {
  const from = (m.from && m.from.emailAddress) || {};
  const headers = new Map();
  for (const h of m.internetMessageHeaders || []) headers.set(String(h.name || '').toLowerCase(), String(h.value || ''));
  const text = String((m.body && m.body.content) || '').replace(/\r/g, '').split('\n').filter((line) => !/^\s*>/.test(line)).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  const replyTo = String((((m.replyTo || [])[0] || {}).emailAddress || {}).address || '').toLowerCase();
  return { from: String(from.name || from.address || '').trim(), address: String(from.address || '').toLowerCase(), replyTo, subject: String(m.subject || '').trim(), to: graphPeople(m.toRecipients), cc: graphPeople(m.ccRecipients), text, date: m.receivedDateTime ? new Date(m.receivedDateTime) : null, attachments: [], hasAttachments: !!m.hasAttachments, headers };
}

/**
 * One place that renews an account's access: mail and calendar both ask here. Microsoft hands out a new lasting
 * permission at each renewal, so two renewals at once with the same one can leave the loser signed out.
 * @returns {(account: object) => Promise<string>} the access token, renewed when it is about to run out
 */
function tokenSource({ clientId, token, saveToken, scopes = () => SCOPES }) {
  const have = new Map(); // account id -> { accessToken, expiresAt }
  const busy = new Map(); // account id -> the renewal under way
  const source = (account) => {
    const got = have.get(account.id);
    if (got && got.expiresAt - Date.now() > 120000) return Promise.resolve(got.accessToken);
    if (!busy.has(account.id)) {
      busy.set(account.id, refresh(clientId(), token(account), scopes(account)).then((tokens) => {
        if (tokens.refreshToken) saveToken(account, tokens.refreshToken);
        have.set(account.id, tokens);
        return tokens.accessToken;
      }).finally(() => busy.delete(account.id)));
    }
    return busy.get(account.id);
  };
  /** The account signed in again (with other permissions): the access it had is no longer the right one. */
  source.forget = (id) => { have.delete(id); };
  return source;
}

/** A message from Graph as the model gets it. */
function forModel(m) {
  const r = readGraphMessage(m);
  return { from: r.from, address: r.address, subject: r.subject || '(no subject)', date: m.receivedDateTime ? new Date(m.receivedDateTime) : null, text: r.text, attachments: [], hasAttachments: r.hasAttachments };
}

const SEARCH_PAGES = 6; // of 100 mails each, for one wording of a search

class GraphWatch {
  /**
   * @param {object} o
   * @param {() => string} o.clientId
   * @param {() => object[]} o.accounts                 [{ id, address }]
   * @param {(account: object) => string} o.token       the stored refresh token
   * @param {(account: object, refreshToken: string) => void} o.saveToken
   * @param {(message: object, account: object, mode: string) => string} o.whyNoCard
   * @param {(account: object) => Promise<string>} [o.access]   a shared tokenSource, when the calendar reads the same accounts
   */
  constructor({ clientId, accounts, token, saveToken, access, stateFile, onMail, whyNoCard, mode = () => 'people', codes: codeCards = () => true, log = () => {}, everyMs = 60000 }) {
    this.access = access || tokenSource({ clientId, token, saveToken });
    Object.assign(this, { clientId, accounts, token, saveToken, stateFile, onMail, whyNoCard, mode, codeCards, log, everyMs });
    this.running = new Map();
    this.state = {};
    try { this.state = JSON.parse(fs.readFileSync(stateFile, 'utf8')) || {}; } catch { /* first run */ }
  }

  saveState() {
    try { fs.writeFileSync(this.stateFile, JSON.stringify(this.state)); } catch (err) { this.log(`mail: could not save its place: ${err.message}`); }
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

  status() {
    return [...this.running].map(([id, run]) => ({ id, status: run.status, error: run.error || '' }));
  }

  watch(account) {
    const run = { status: 'connecting', error: '', stopped: false, timer: null };
    run.stop = () => { run.stopped = true; clearTimeout(run.timer); };
    const again = (ms) => { if (run.stopped) return; run.timer = setTimeout(look, ms); if (run.timer.unref) run.timer.unref(); };
    const accessToken = () => this.access(account);
    const look = async () => {
      if (run.stopped) return;
      try {
        const token = await accessToken();
        let place = this.state[account.id];
        const first = !place;
        if (first) { // a new account: what is already there gets no card
          place = { since: new Date().toISOString(), seen: [] };
          this.state[account.id] = place;
          this.saveState();
        }
        const catchUp = !first && run.status !== 'connected'; // the first look after the app (or the connection) was away
        await this.fetchNew(token, account, place, catchUp);
        if (run.status !== 'connected') this.log(`mail: ${account.address} connected (Microsoft)`);
        run.status = 'connected';
        run.error = '';
        again(this.everyMs);
      } catch (err) {
        if (run.stopped) return;
        if (err.status === 404 || err.code === 'MailboxNotEnabledForRESTAPI' || await noMailbox(err, await accessToken().catch(() => ''))) { // signed in, but no Microsoft mailbox (a Teams-only plan): nothing to watch
          if (run.status !== 'no mailbox') this.log(`mail: ${account.address}: no Microsoft mailbox (${err.message}); its mail is not read`);
          run.status = 'no mailbox';
          run.error = '';
          again(3600000); // a mailbox can come later
          return;
        }
        if (err.signInAgain || err.status === 401 || err.status === 403) { // permission is gone: asking again and again helps nobody
          run.status = 'sign-in failed';
          run.error = `Microsoft no longer accepts the saved sign-in (${err.message}). Remove the account and sign in again.`;
          this.log(`mail: ${account.address}: ${run.error}`);
          return;
        }
        if (run.status !== 'offline') this.log(`mail: ${account.address}: ${err.message}; trying again`);
        run.status = 'offline';
        run.error = err.message;
        again(Math.min(this.everyMs * 2, 300000));
      }
    };
    look();
    return run;
  }

  /** The unread mail of every Microsoft inbox, newest first, for the model's check_mail tool. */
  /** The accounts whose inbox can be read: not one known to have no mailbox. */
  inboxes() {
    return this.accounts().filter((a) => !(this.running.get(a.id) && this.running.get(a.id).status === 'no mailbox'));
  }

  async unread(most = 8, { days = 0 } = {}) {
    const since = days > 0 ? new Date(Date.now() - days * 86400000).toISOString().replace(/\.\d+Z$/, 'Z') : '2000-01-01T00:00:00Z';
    const out = [];
    for (const account of this.inboxes()) {
      try {
        const query = new URLSearchParams({
          // Graph wants the field that orders the list in the filter too, and first
          $filter: `receivedDateTime ge ${since} and isRead eq false`,
          $orderby: 'receivedDateTime desc',
          $top: String(most),
          $select: 'id,subject,from,receivedDateTime,isRead,hasAttachments,body',
        });
        const page = await graphGet(`/me/mailFolders/inbox/messages?${query}`, await this.access(account), { Prefer: 'outlook.body-content-type="text"' });
        const mails = (page.value || []).map((m) => ({ ...forModel(m), files: () => this.files(account, m.id), auto: this.whyNoCard ? this.whyNoCard(readGraphMessage(m), account, 'automatic') : '' }));
        out.push({ account: account.address, more: page['@odata.nextLink'] ? 1 : 0, mails });
      } catch (err) {
        out.push({ account: account.address, error: err.message, mails: [] });
      }
    }
    return out;
  }

  /**
   * The mail of every Microsoft inbox, read or unread, old or new, that holds all the words, newest first.
   * Graph's own search does the looking. @param {{days?: number, before?: Date, most?: number, also?: string[]}} [o]
   *   before: only mail from before this day; also: the same words in other languages, each of which finds mail by itself
   * The list comes with the first lines of each mail only; `body()` fetches the whole text of one.
   */
  async search(words, { days = 0, before = null, most = 30, also = [] } = {}) {
    const phrases = [words, ...also].map((text) => String(text || '').replace(/["\\:()]/g, ' ').replace(/\s+/g, ' ').trim()).filter(Boolean); // plain words only: none of the search's own signs
    const since = days > 0 ? Date.now() - days * 86400000 : 0;
    const out = [];
    for (const account of this.inboxes()) {
      try {
        // A search takes neither a filter nor an order with it, so the days are cut and the list is ordered here.
        // Microsoft gives the newest first; pages are read until the list is full, so mail from before a day can be reached too.
        const fits = (m) => { const at = new Date(m.receivedDateTime).getTime(); return at >= since && (!before || at < before.getTime()); };
        let unread = false; // is there a page nobody looked at?
        const lists = await Promise.all(phrases.map(async (clean) => {
          const got = [];
          let next = `/me/mailFolders/inbox/messages?${new URLSearchParams({ $search: `"${clean}"`, $top: '100', $select: 'id,subject,from,receivedDateTime,isRead,hasAttachments,bodyPreview' })}`;
          for (let pages = 0; next && pages < SEARCH_PAGES; pages++) {
            const page = await graphGet(next, await this.access(account));
            const value = page.value || [];
            got.push(...value.filter(fits));
            next = String(page['@odata.nextLink'] || '');
            if (next && !next.startsWith(`${GRAPH()}/`)) next = ''; // the sign-in goes along, so only ever to Microsoft
            if (since && value.length && new Date(value[value.length - 1].receivedDateTime).getTime() < since) next = ''; // the rest is older still
            if (got.length > most) break;
          }
          if (next && got.length <= most) unread = true;
          return got;
        }));
        const found = [...new Map(lists.flat().map((m) => [m.id, m])).values()].sort((a, b) => String(b.receivedDateTime).localeCompare(String(a.receivedDateTime)));
        const mails = found.slice(0, most).map((m) => ({ ...forModel({ ...m, body: { content: m.bodyPreview } }), files: () => this.files(account, m.id), body: () => this.body(account, m.id) }));
        out.push({ account: account.address, more: Math.max(0, found.length - mails.length) || (unread ? 1 : 0), mails });
      } catch (err) {
        out.push({ account: account.address, error: err.message, mails: [] });
      }
    }
    return out;
  }

  /** The whole text of one message. */
  async body(account, id) {
    return forModel(await graphGet(`/me/messages/${encodeURIComponent(id)}?$select=id,body`, await this.access(account), { Prefer: 'outlook.body-content-type="text"' })).text;
  }

  /**
   * The files attached to one message: their names at once, the file itself only when asked for.
   * @returns {Promise<{ name: string, size: number, get: () => Promise<Buffer> }[]>}
   */
  async files(account, id) {
    const where = `/me/messages/${encodeURIComponent(id)}/attachments`;
    const page = await graphGet(`${where}?$select=id,name,contentType,size,isInline`, await this.access(account));
    return (page.value || []).map((a) => ({
      name: nameOf({ type: a.contentType, name: a.name, disposition: a.isInline ? 'inline' : 'attachment', cid: a.isInline ? a.id : '' }),
      size: Number(a.size) || 0,
      get: async () => {
        if (!/fileAttachment$/i.test(a['@odata.type'] || '')) throw new Error('it is a link or another mail or calendar entry, not a file');
        if (a.size > MOST_BYTES) throw new Error('the file is too large');
        return graphBytes(`${where}/${encodeURIComponent(a.id)}/$value`, await this.access(account));
      },
    })).filter((f) => f.name);
  }

  async fetchNew(token, account, place, catchUp) {
    const query = new URLSearchParams({
      $filter: `receivedDateTime ge ${place.since}`,
      $orderby: 'receivedDateTime asc',
      $top: '25',
      $select: 'id,subject,from,replyTo,toRecipients,ccRecipients,receivedDateTime,isRead,hasAttachments,body,internetMessageHeaders',
    });
    const page = await graphGet(`/me/mailFolders/inbox/messages?${query}`, token, { Prefer: 'outlook.body-content-type="text"' });
    const known = new Set(place.seen);
    const got = (page.value || []).filter((m) => m && m.id && !known.has(m.id));
    if (!got.length) return;
    // Remember the newest moment seen and every message at that moment, so the next question starts there without repeats.
    const newest = got[got.length - 1].receivedDateTime;
    place.seen = [...(newest === place.since ? place.seen : []), ...got.filter((m) => m.receivedDateTime === newest).map((m) => m.id)].slice(-50);
    place.since = newest;
    this.saveState();
    let fresh = got;
    if (catchUp) {
      const since = Date.now() - CATCH_UP_HOURS * 3600000;
      fresh = got.filter((m) => !m.isRead && new Date(m.receivedDateTime).getTime() > since).slice(-CATCH_UP_MOST);
    }
    const mode = this.mode();
    for (const m of fresh) {
      const message = readGraphMessage(m);
      const automatic = !!this.whyNoCard(message, account, 'automatic');
      const code = codes.codeOf(message, account, { on: this.codeCards(), mode, automatic });
      const why = code ? '' : (mode !== 'all' && automatic && codes.find(message, true) ? 'a sign-in code mail that is no longer fresh, or code cards are off' : this.whyNoCard(message, account, mode));
      if (why) { this.log(`mail: ${account.address}: no card for "${message.subject.slice(0, 60)}" from ${message.from} (${why})`); continue; }
      this.onMail({
        id: `mail:${account.id}:${m.id}`,
        source: 'Mail',
        account: account.address,
        from: message.from,
        address: message.address,
        replyTo: message.replyTo,
        to: message.to,
        cc: message.cc,
        title: message.subject || '(no subject)',
        text: `${message.text}${message.hasAttachments ? '\n\n(The mail has attachments.)' : ''}`,
        when: message.date ? message.date.toISOString().slice(0, 16).replace('T', ' ') : '',
        ...(code ? { code } : {}),
      });
    }
  }
}

module.exports = { GraphWatch, tokenSource, signIn, refresh, graphGet, graphPost, graphSend, pkce, isClientId, readGraphMessage, noMailbox, scopesFor, SCOPES, SCOPES_WRITE, BUILT_IN_CLIENT_ID };
