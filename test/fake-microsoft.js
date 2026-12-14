'use strict';
// A stand-in for Microsoft's sign-in service and Microsoft Graph, for tests and test copies: one user, one inbox.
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
  const calls = [];
  let n = 0;
  const state = { deny, revoked: false };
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
        for (const scope of q.get('scope').split(' ')) if (/Write|Send/i.test(scope) && scope !== 'Calendars.ReadWrite') return json(res, 400, { error: 'invalid_scope' }); // mail is only ever read; the calendar may be written when asked
        back.searchParams.set('state', q.get('state'));
        const hinted = people.findIndex((p) => p.address === q.get('login_hint'));
        const user = hinted >= 0 ? hinted : Math.min(signIns++, people.length - 1);
        if (state.deny) { back.searchParams.set('error', 'access_denied'); back.searchParams.set('error_description', state.deny); }
        else { const code = `code-${++n}`; codes.set(code, { challenge: q.get('code_challenge'), write: /Calendars\.ReadWrite/.test(q.get('scope')), user }); back.searchParams.set('code', code); }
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
          grant = { write: code.write, user: code.user };
        } else if (f.get('grant_type') === 'refresh_token') {
          grant = refreshTokens.get(f.get('refresh_token'));
          if (state.revoked || !grant) return json(res, 400, { error: 'invalid_grant', error_description: 'The refresh token has expired or was revoked.' });
          // asking for more than was allowed at sign-in is refused, and the permission stays as it was
          if (/Calendars\.ReadWrite/.test(f.get('scope') || '') && !grant.write) return json(res, 400, { error: 'invalid_scope', error_description: 'The user has not consented to Calendars.ReadWrite.' });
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
      if (url.pathname === '/graph/me') return json(res, 200, { displayName: me.name, mail: me.address, userPrincipalName: me.address });
      if (url.pathname === '/graph/me/mailFolders/inbox/messages' && url.searchParams.get('$search')) {
        // like Graph: a search comes without a filter or an order
        if (url.searchParams.get('$filter') || url.searchParams.get('$orderby')) return json(res, 400, { error: { message: 'The query parameter $search is not supported with $filter or $orderby.' } });
        const words = url.searchParams.get('$search').replace(/"/g, ' ').toLowerCase().split(/\s+/).filter(Boolean);
        const hits = inbox.filter((m) => words.every((w) => `${m.subject} ${m.from.emailAddress.name} ${m.from.emailAddress.address} ${m.body.content}`.toLowerCase().includes(w)));
        return json(res, 200, { value: hits.sort((a, b) => b.receivedDateTime.localeCompare(a.receivedDateTime)).slice(0, Number(url.searchParams.get('$top')) || 10) });
      }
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
        add: ({ from = 'Tom Baker', address: sender = 'tom@example.org', subject = 'Hello', text = 'Hi', headers = [], isRead = false, at = new Date().toISOString() }) => {
          inbox.push({ id: `msg-${++n}`, subject, from: { emailAddress: { name: from, address: sender } }, receivedDateTime: at, isRead, hasAttachments: false, body: { contentType: 'text', content: text }, internetMessageHeaders: headers });
        },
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
// The info file gets the two addresses; every line added to the feed file arrives as a mail: From|Subject|Text|Header-Name: value
if (require.main === module) {
  const fs = require('fs');
  const [clientId, infoFile, feedFile] = process.argv.slice(2);
  fakeMicrosoft({ clientId, users: [{ address: 'ann@example.org', name: 'Ann Lee' }, { address: 'ann.lee@outlook.example', name: 'Ann Lee' }] }).then((ms) => {
    fs.writeFileSync(infoFile, JSON.stringify({ loginUrl: ms.loginUrl, graphUrl: ms.graphUrl }));
    let taken = 0;
    let written = 0;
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
        } else if (from && subject) ms.add({ from, subject, text: (text || '').replace(/\\n/g, '\n'), headers: headers.map((h) => ({ name: h.split(':')[0].trim(), value: h.split(':').slice(1).join(':').trim() })) });
      }
      taken = lines.length;
    }, 500);
  });
}
