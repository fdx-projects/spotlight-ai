'use strict';
// A stand-in for Microsoft's sign-in service and Microsoft Graph, for tests and test copies: one user, one inbox,
// a calendar, and Teams chats (only with the Chat.Read permission).
// The sign-in page answers at once (no person, no password) by sending the browser back with a code.
const http = require('http');
const crypto = require('crypto');

function fakeMicrosoft({ clientId, address = 'ann@example.org', name = 'Ann Lee', deny = '', users = null }) {
  const people = users || [{ address, name }]; // more than one: each sign-in without a hint is the next person
  const codes = new Map(); // code -> { challenge, write, user }
  const refreshTokens = new Map(); // refresh token -> { write, user }
  const access = new Map(); // access token -> { write, user }
  const created = []; // entries added through POST /me/events
  const altered = []; // entries changed or deleted
  let signIns = 0;
  const inbox = [];
  const calendar = [];
  const chats = []; // { id, topic, chatType, members: [user index or { name }], messages: [], readAt: {user index: ISO} }
  const calls = [];
  const userId = (i) => `user-${i}`;
  let lastSaid = 0;
  let n = 0;
  const state = { deny, revoked: false, noMailbox: false, noTeams: false };
  const json = (res, status, body) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    let body = '';
    req.on('data', (d) => { body += d; });
    req.on('end', () => {
      calls.push(`${req.method} ${url.pathname}`);
      if (url.pathname === '/login/authorize') {
        const q = url.searchParams;
        const back = new URL(q.get('redirect_uri'));
        if (q.get('client_id') !== clientId || q.get('response_type') !== 'code' || q.get('code_challenge_method') !== 'S256' || back.hostname !== 'localhost') return json(res, 400, { error: 'invalid_request' });
        for (const scope of q.get('scope').split(' ')) if (/Write|Send|\.All$/i.test(scope) && scope !== 'Calendars.ReadWrite') return json(res, 400, { error: 'invalid_scope' }); // mail and chats are only ever read; the calendar may be written when asked
        back.searchParams.set('state', q.get('state'));
        const hinted = people.findIndex((p) => p.address === q.get('login_hint'));
        const user = hinted >= 0 ? hinted : Math.min(signIns++, people.length - 1);
        if (state.deny) { back.searchParams.set('error', 'access_denied'); back.searchParams.set('error_description', state.deny); }
        else { const code = `code-${++n}`; codes.set(code, { challenge: q.get('code_challenge'), write: /Calendars\.ReadWrite/.test(q.get('scope')), teams: /\bChat\.Read\b/.test(q.get('scope')), user }); back.searchParams.set('code', code); }
        res.writeHead(302, { Location: back.toString() });
        return res.end();
      }
      if (url.pathname === '/login/token') {
        const f = new URLSearchParams(body);
        if (f.get('client_id') !== clientId) return json(res, 400, { error: 'invalid_client', error_description: 'unknown application' });
        let grant = null;
        if (f.get('grant_type') === 'authorization_code') {
          const code = codes.get(f.get('code'));
          codes.delete(f.get('code'));
          const sent = crypto.createHash('sha256').update(f.get('code_verifier') || '').digest('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
          if (!code || code.challenge !== sent) return json(res, 400, { error: 'invalid_grant', error_description: 'the code or its proof is wrong' });
          grant = { write: code.write, teams: code.teams, user: code.user };
        } else if (f.get('grant_type') === 'refresh_token') {
          grant = refreshTokens.get(f.get('refresh_token'));
          if (state.revoked || !grant) return json(res, 400, { error: 'invalid_grant', error_description: 'The refresh token has expired or was revoked.' });
          // asking for more than was allowed at sign-in is refused, and the permission stays as it was
          if (/Calendars\.ReadWrite/.test(f.get('scope') || '') && !grant.write) return json(res, 400, { error: 'invalid_scope', error_description: 'The user has not consented to Calendars.ReadWrite.' });
          if (/\bChat\.Read\b/.test(f.get('scope') || '') && !grant.teams) return json(res, 400, { error: 'invalid_scope', error_description: 'The user has not consented to Chat.Read.' });
          grant = { ...grant, teams: grant.teams && /\bChat\.Read\b/.test(f.get('scope') || '') }; // asking for less gives less
          refreshTokens.delete(f.get('refresh_token'));
        } else return json(res, 400, { error: 'unsupported_grant_type' });
        const refresh = `refresh-${++n}`;
        refreshTokens.set(refresh, grant); // a new one each time; the old one stops working
        access.set(`access-${n}`, grant);
        return json(res, 200, { access_token: `access-${n}`, refresh_token: refresh, expires_in: 3600 });
      }
      const who = access.get(String(req.headers.authorization || '').replace(/^Bearer /, ''));
      if (!who || state.revoked) return json(res, 401, { error: { message: 'Access token is missing or invalid.' } });
      const me = people[who.user];
      if (req.method === 'POST' && url.pathname === '/graph/me/events') {
        if (!who.write) return json(res, 403, { error: { message: 'Access is denied. Check credentials and try again.' } });
        let entry = null;
        try { entry = JSON.parse(body); } catch { /* not JSON */ }
        if (!entry || !entry.subject || !entry.start || !entry.end || !entry.start.timeZone) return json(res, 400, { error: { message: 'The entry is not complete.' } });
        const made = { id: `event-${++n}`, owner: who.user, ...entry, organizer: { emailAddress: me }, attendees: [], isCancelled: false, showAs: 'busy', responseStatus: { response: 'organizer' } };
        created.push({ account: me.address, ...entry });
        if (entry.start.timeZone === 'UTC') calendar.push(made);
        return json(res, 201, made);
      }
      const one = /^\/graph\/me\/events\/([^/]+)$/.exec(url.pathname);
      if (one && (req.method === 'PATCH' || req.method === 'DELETE')) {
        if (!who.write) return json(res, 403, { error: { message: 'Access is denied. Check credentials and try again.' } });
        const at = calendar.findIndex((e) => e.id === decodeURIComponent(one[1]) && (e.owner || 0) === who.user);
        if (at < 0) return json(res, 404, { error: { message: 'The specified object was not found in the store.' } });
        if (req.method === 'DELETE') { altered.push({ account: me.address, deleted: calendar[at].subject }); calendar.splice(at, 1); res.writeHead(204); return res.end(); }
        let patch = null;
        try { patch = JSON.parse(body); } catch { /* not JSON */ }
        if (!patch || !Object.keys(patch).length) return json(res, 400, { error: { message: 'Nothing to change.' } });
        altered.push({ account: me.address, changed: calendar[at].subject, ...patch });
        const { start, end, ...rest } = patch;
        Object.assign(calendar[at], rest, start && start.timeZone === 'UTC' ? { start, end } : {});
        return json(res, 200, calendar[at]);
      }
      if (req.method !== 'GET') return json(res, 405, { error: { message: 'read-only stand-in' } });
      if (url.pathname === '/graph/me') return json(res, 200, { id: userId(who.user), displayName: me.name, mail: me.address, userPrincipalName: me.address });
      if (/^\/graph\/me\/mailFolders\//.test(url.pathname) && state.noMailbox) return json(res, 404, { error: { code: 'MailboxNotEnabledForRESTAPI', message: 'The mailbox is either inactive, soft-deleted, or is hosted on-premise.' } });
      if (url.pathname === '/graph/me/chats' || url.pathname.startsWith('/graph/chats/')) {
        if (!who.teams) return json(res, 403, { error: { code: 'Forbidden', message: 'Missing scope permissions on the request. API requires one of Chat.ReadBasic, Chat.Read, Chat.ReadWrite.' } });
        if (state.noTeams) return json(res, 403, { error: { code: 'Forbidden', message: 'Failed to get license information for the user. Ensure user has a valid Office365 license assigned to them.' } });
        const mineChats = chats.filter((c) => c.members.includes(who.user));
        const person = (m) => (typeof m === 'number' ? { id: userId(m), displayName: people[m].name } : { id: `ext-${m.name}`, displayName: m.name });
        const out = (c, m) => ({ id: m.id, messageType: m.system ? 'systemEventMessage' : 'message', createdDateTime: m.at, deletedDateTime: null, from: m.bot ? { application: { displayName: m.bot } } : { user: person(m.from) }, body: { contentType: 'html', content: m.html }, mentions: (m.mentions || []).map((i, k) => ({ id: k, mentioned: { user: person(i) } })) });
        if (url.pathname === '/graph/me/chats') {
          if (url.searchParams.get('$expand') !== 'lastMessagePreview') return json(res, 400, { error: { message: 'this stand-in expects $expand=lastMessagePreview' } });
          const last = (c) => c.messages[c.messages.length - 1];
          const list = mineChats.filter((c) => c.messages.length).sort((a, b) => last(b).at.localeCompare(last(a).at)).slice(0, Number(url.searchParams.get('$top')) || 20);
          return json(res, 200, { value: list.map((c) => ({ id: c.id, topic: c.topic, chatType: c.chatType, lastUpdatedDateTime: last(c).at, lastMessagePreview: { ...out(c, last(c)), isDeleted: false }, viewpoint: { lastMessageReadDateTime: c.readAt[who.user] || '0001-01-01T00:00:00Z' } })) });
        }
        const one = /^\/graph\/chats\/([^/]+)\/(messages|members)$/.exec(url.pathname);
        const chat = one && mineChats.find((c) => c.id === decodeURIComponent(one[1]));
        if (!chat) return json(res, 404, { error: { code: 'NotFound', message: 'chat not found' } });
        if (one[2] === 'members') return json(res, 200, { value: chat.members.map((m) => { const p = person(m); return { userId: p.id, displayName: p.displayName }; }) });
        const list = [...chat.messages].sort((a, b) => b.at.localeCompare(a.at)).slice(0, Number(url.searchParams.get('$top')) || 20);
        return json(res, 200, { value: list.map((m) => out(chat, m)) });
      }
      const held = /^\/graph\/me\/messages\/([^/]+)\/attachments(?:\/([^/]+)\/\$value)?$/.exec(url.pathname);
      if (held) {
        const mail = inbox.find((m) => m.id === decodeURIComponent(held[1]));
        if (!mail) return json(res, 404, { error: { message: 'The specified object was not found in the store.' } });
        if (!held[2]) return json(res, 200, { value: mail.files.map((f, i) => ({ '@odata.type': `#microsoft.graph.${f.kind || 'fileAttachment'}`, id: `file-${i}=`, name: f.name, contentType: f.type || 'application/pdf', size: Buffer.byteLength(f.content || ''), isInline: !!f.inline })) });
        res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
        return res.end(mail.files[Number(decodeURIComponent(held[2]).match(/\d+/)[0])].content);
      }
      if (url.pathname === '/graph/me/mailFolders/inbox/messages' && url.searchParams.get('$search')) {
        // like Graph: a search comes without a filter or an order
        if (url.searchParams.get('$filter') || url.searchParams.get('$orderby')) return json(res, 400, { error: { message: 'The query parameter $search is not supported with $filter or $orderby.' } });
        const words = url.searchParams.get('$search').replace(/"/g, ' ').toLowerCase().split(/\s+/).filter(Boolean);
        const hits = inbox.filter((m) => words.every((w) => `${m.subject} ${m.from.emailAddress.name} ${m.from.emailAddress.address} ${m.body.content}`.toLowerCase().includes(w)));
        const top = Math.min(state.pageSize || 1000, Number(url.searchParams.get('$top')) || 10);
        const skip = Number(url.searchParams.get('$skiptoken')) || 0;
        const next = new URL(url);
        next.searchParams.set('$skiptoken', skip + top);
        const list = hits.sort((a, b) => b.receivedDateTime.localeCompare(a.receivedDateTime));
        return json(res, 200, { value: list.slice(skip, skip + top).map((m) => ({ ...m, body: undefined, bodyPreview: m.body.content.slice(0, 255) })), ...(list.length > skip + top ? { '@odata.nextLink': `http://${req.headers.host}${next.pathname}${next.search}` } : {}) });
      }
      const whole = /^\/graph\/me\/messages\/([^/]+)$/.exec(url.pathname);
      if (whole && req.method === 'GET') { const mail = inbox.find((m) => m.id === decodeURIComponent(whole[1])); return mail ? json(res, 200, { id: mail.id, body: mail.body }) : json(res, 404, { error: { message: 'not found' } }); }
      if (url.pathname === '/graph/me/mailFolders/inbox/messages') {
        const since = (url.searchParams.get('$filter') || '').match(/receivedDateTime ge (\S+)/);
        const from = since ? since[1] : '';
        const unreadOnly = /isRead eq false/.test(url.searchParams.get('$filter') || '');
        const down = /desc/.test(url.searchParams.get('$orderby') || '');
        const list = inbox.filter((m) => m.receivedDateTime >= from && (!unreadOnly || !m.isRead)).sort((a, b) => a.receivedDateTime.localeCompare(b.receivedDateTime));
        return json(res, 200, { value: (down ? list.reverse() : list).slice(0, Number(url.searchParams.get('$top')) || 10) });
      }
      if (url.pathname === '/graph/me/calendarView') {
        if (state.noCalendar) return json(res, 403, { error: { message: 'Access is denied.' } });
        const from = Date.parse(url.searchParams.get('startDateTime'));
        const to = Date.parse(url.searchParams.get('endDateTime'));
        const at = (e, side) => Date.parse(`${e[side].dateTime}Z`);
        return json(res, 200, { value: calendar.filter((e) => (e.owner || 0) === who.user && at(e, 'end') > from && at(e, 'start') < to) });
      }
      return json(res, 404, { error: { message: 'not here' } });
    });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const base = `http://127.0.0.1:${server.address().port}`;
      resolve({
        loginUrl: `${base}/login`,
        graphUrl: `${base}/graph`,
        calls,
        state,
        created,
        altered,
        /** A mail arrives. */
        add: ({ from = 'Tom Baker', address: sender = 'tom@example.org', subject = 'Hello', text = 'Hi', headers = [], isRead = false, at = new Date().toISOString(), files = [] }) => { // files: [{ name, content, type, inline, kind }]
          inbox.push({ id: `msg-${++n}`, subject, from: { emailAddress: { name: from, address: sender } }, receivedDateTime: at, isRead, hasAttachments: files.some((f) => !f.inline), files, body: { contentType: 'text', content: text }, internetMessageHeaders: headers });
        },
        /**
         * A Teams chat. members: user indexes (0 = the first person) or { name } for people of other organizations.
         * @returns its id
         */
        addChat: ({ topic = null, type = 'oneOnOne', members = [0, { name: 'Tom Baker' }] } = {}) => { const id = `19:chat-${++n}@thread.v2`; chats.push({ id, topic, chatType: type, members, messages: [], readAt: {} }); return id; },
        /** A message in a chat. from: a user index or { name }; bot: a connector's name instead; mentions: user indexes. */
        say: (chatId, { from = { name: 'Tom Baker' }, text = 'Hi', html = '', bot = '', system = false, mentions = [], at = '' } = {}) => {
          const chat = chats.find((c) => c.id === chatId);
          if (!at) { lastSaid = Math.max(Date.now(), lastSaid + 1); at = new Date(lastSaid).toISOString(); } // each later than the one before, as in Teams
          chat.messages.push({ id: `${Date.parse(at)}${++n}`, from, bot, system, mentions, at, html: html || `<p>${text}</p>` });
          if (typeof from === 'number') chat.readAt[from] = at; // writing in a chat marks it read for the writer, as Teams does
        },
        /** The person has read a chat up to now. */
        read: (chatId, user = 0) => { chats.find((c) => c.id === chatId).readAt[user] = new Date().toISOString(); },
        /** A calendar entry. start and end are Dates (or anything Date takes); with: [{ name, address }]. */
        addEvent: ({ subject = 'Meeting', start, end, organizer = { name: 'Tom Baker', address: 'tom@example.org' }, with: others = [], online = false, place = '', text = '', allDay = false, cancelled = false, showAs = 'busy', response = 'accepted', reminder = null, owner = 0, own = false }) => {
          const stamp = (d) => ({ dateTime: new Date(d).toISOString().replace('Z', '0000'), timeZone: 'UTC' });
          const event = {
            id: `event-${++n}`, owner, subject, start: stamp(start), end: stamp(end || new Date(start).getTime() + 3600000), isAllDay: allDay, isCancelled: cancelled, showAs,
            // own: an entry the person made for themself, nobody else in it
            organizer: { emailAddress: own ? people[owner] : organizer }, attendees: own ? [] : [{ emailAddress: people[owner] }, ...others.map((o) => ({ emailAddress: o }))],
            isOnlineMeeting: online, onlineMeeting: online ? { joinUrl: 'https://meet.example.org/abc' } : null, location: { displayName: place }, bodyPreview: text,
            isReminderOn: reminder !== null, reminderMinutesBeforeStart: reminder === null ? 15 : reminder, responseStatus: { response },
          };
          calendar.push(event);
          return event.id;
        },
        close: () => new Promise((done) => { server.closeAllConnections(); server.close(() => done()); }),
      });
    });
  });
}

module.exports = { fakeMicrosoft };

// Two people (ann@example.org, then ann.lee@outlook.example) when run by itself, so a test copy can have a work
// and a private calendar; entries added to either are written to <info file>.created as JSON lines.
// Run by itself for a test copy: node test/fake-microsoft.js <client id> <info file> <feed file>
// The info file gets the two addresses; every line added to the feed file arrives as a mail: From|Subject|Text|Header-Name: value (or FILE:<path>, an attachment)
// A Teams message: CHAT|chat name|From|Text   (a new name makes a one-to-one chat with that person; "group:Name" a group chat
// called Name with Tom Baker and Mia Novak in it). NO-MAILBOX as a line makes the first person's inbox disappear.
if (require.main === module) {
  const fs = require('fs');
  const [clientId, infoFile, feedFile] = process.argv.slice(2);
  fakeMicrosoft({ clientId, users: [{ address: 'ann@example.org', name: 'Ann Lee' }, { address: 'ann.lee@outlook.example', name: 'Ann Lee' }] }).then((ms) => {
    fs.writeFileSync(infoFile, JSON.stringify({ loginUrl: ms.loginUrl, graphUrl: ms.graphUrl }));
    let taken = 0;
    let written = 0;
    const chatIds = new Map();
    setInterval(() => {
      for (const entry of [...ms.created, ...ms.altered].slice(written)) fs.appendFileSync(`${infoFile}.created`, `${JSON.stringify(entry)}\n`);
      written = ms.created.length + ms.altered.length;
      let lines = [];
      try { lines = fs.readFileSync(feedFile, 'utf8').split(/\r?\n/).filter(Boolean); } catch { return; }
      for (const line of lines.slice(taken)) {
        const [from, subject, text, ...headers] = line.split('|');
        if (from === 'EVENT') { // EVENT|Subject|minutes from now|length in minutes|Organizer|notes   (Organizer "me" or "me2": the first or second person's own entry, nobody else in it)
          const [, title, inMinutes, length, who, notes] = line.split('|');
          const start = /^\d{4}-/.test(inMinutes || '') ? Date.parse(inMinutes) : Date.now() + Number(inMinutes || 10) * 60000; // a moment, or minutes from now
          if (/^me2?$/.test(who || '')) ms.addEvent({ subject: title, start, end: start + Number(length || 30) * 60000, own: true, owner: who === 'me2' ? 1 : 0, text: (notes || '').replace(/\\n/g, '\n') });
          else ms.addEvent({ subject: title, start, end: start + Number(length || 30) * 60000, organizer: { name: who || 'Tom Baker', address: 'tom@example.org' }, online: true, text: (notes || '').replace(/\\n/g, '\n') });
        } else if (from === 'CHAT') {
          const [, name, who, said] = line.split('|');
          if (!chatIds.has(name)) chatIds.set(name, /^group:/.test(name) ? ms.addChat({ topic: name.slice(6), type: 'group', members: [0, { name: 'Tom Baker' }, { name: 'Mia Novak' }] }) : ms.addChat({ members: [0, { name }] }));
          ms.say(chatIds.get(name), { from: who === 'me' ? 0 : { name: who || name }, text: (said || '').replace(/\\n/g, '<br>') });
        } else if (from === 'NO-MAILBOX') ms.state.noMailbox = true;
        else if (from && subject) ms.add({ from, subject, text: (text || '').replace(/\\n/g, '\n'), files: headers.filter((h) => h.startsWith('FILE:')).map((h) => ({ name: require('path').basename(h.slice(5)), content: fs.readFileSync(h.slice(5)) })), headers: headers.filter((h) => !h.startsWith('FILE:')).map((h) => ({ name: h.split(':')[0].trim(), value: h.split(':').slice(1).join(':').trim() })) });
      }
      taken = lines.length;
    }, 500);
  });
}
