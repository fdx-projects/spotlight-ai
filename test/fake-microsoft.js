'use strict';
// A stand-in for Microsoft's sign-in service and Microsoft Graph, for tests and test copies: one user, one inbox.
// The sign-in page answers at once (no person, no password) by sending the browser back with a code.
const http = require('http');
const crypto = require('crypto');

function fakeMicrosoft({ clientId, address = 'ann@example.org', name = 'Ann Lee', deny = '' }) {
  const codes = new Map(); // code -> challenge
  const refreshTokens = new Set();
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
        for (const scope of q.get('scope').split(' ')) if (/Write|Send|ReadWrite/i.test(scope)) return json(res, 400, { error: 'invalid_scope' }); // the app asks to read, nothing more
        back.searchParams.set('state', q.get('state'));
        if (state.deny) { back.searchParams.set('error', 'access_denied'); back.searchParams.set('error_description', state.deny); }
        else { const code = `code-${++n}`; codes.set(code, q.get('code_challenge')); back.searchParams.set('code', code); }
        res.writeHead(302, { Location: back.toString() });
        return res.end();
      }
      if (url.pathname === '/login/token') {
        const f = new URLSearchParams(body);
        if (f.get('client_id') !== clientId) return json(res, 400, { error: 'invalid_client', error_description: 'unknown application' });
        if (f.get('grant_type') === 'authorization_code') {
          const challenge = codes.get(f.get('code'));
          codes.delete(f.get('code'));
          const sent = crypto.createHash('sha256').update(f.get('code_verifier') || '').digest('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
          if (!challenge || challenge !== sent) return json(res, 400, { error: 'invalid_grant', error_description: 'the code or its proof is wrong' });
        } else if (f.get('grant_type') === 'refresh_token') {
          if (state.revoked || !refreshTokens.delete(f.get('refresh_token'))) return json(res, 400, { error: 'invalid_grant', error_description: 'The refresh token has expired or was revoked.' });
        } else return json(res, 400, { error: 'unsupported_grant_type' });
        const refresh = `refresh-${++n}`;
        refreshTokens.add(refresh); // a new one each time; the old one stops working
        return json(res, 200, { access_token: `access-${n}`, refresh_token: refresh, expires_in: 3600 });
      }
      if (!/^Bearer access-\d+$/.test(req.headers.authorization || '') || state.revoked) return json(res, 401, { error: { message: 'Access token is missing or invalid.' } });
      if (req.method !== 'GET') return json(res, 405, { error: { message: 'read-only stand-in' } });
      if (url.pathname === '/graph/me') return json(res, 200, { displayName: name, mail: address, userPrincipalName: address });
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
        return json(res, 200, { value: calendar.filter((e) => at(e, 'end') > from && at(e, 'start') < to) });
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
        /** A mail arrives. */
        add: ({ from = 'Tom Baker', address: sender = 'tom@example.org', subject = 'Hello', text = 'Hi', headers = [], isRead = false, at = new Date().toISOString() }) => {
          inbox.push({ id: `msg-${++n}`, subject, from: { emailAddress: { name: from, address: sender } }, receivedDateTime: at, isRead, hasAttachments: false, body: { contentType: 'text', content: text }, internetMessageHeaders: headers });
        },
        /** A calendar entry. start and end are Dates (or anything Date takes); with: [{ name, address }]. */
        addEvent: ({ subject = 'Meeting', start, end, organizer = { name: 'Tom Baker', address: 'tom@example.org' }, with: others = [], online = false, place = '', text = '', allDay = false, cancelled = false, showAs = 'busy', response = 'accepted', reminder = null }) => {
          const stamp = (d) => ({ dateTime: new Date(d).toISOString().replace('Z', '0000'), timeZone: 'UTC' });
          const event = {
            id: `event-${++n}`, subject, start: stamp(start), end: stamp(end || new Date(start).getTime() + 3600000), isAllDay: allDay, isCancelled: cancelled, showAs,
            organizer: { emailAddress: organizer }, attendees: [{ emailAddress: { name, address } }, ...others.map((o) => ({ emailAddress: o }))],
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

// Run by itself for a test copy: node test/fake-microsoft.js <client id> <info file> <feed file>
// The info file gets the two addresses; every line added to the feed file arrives as a mail: From|Subject|Text|Header-Name: value
if (require.main === module) {
  const fs = require('fs');
  const [clientId, infoFile, feedFile] = process.argv.slice(2);
  fakeMicrosoft({ clientId }).then((ms) => {
    fs.writeFileSync(infoFile, JSON.stringify({ loginUrl: ms.loginUrl, graphUrl: ms.graphUrl }));
    let taken = 0;
    setInterval(() => {
      let lines = [];
      try { lines = fs.readFileSync(feedFile, 'utf8').split(/\r?\n/).filter(Boolean); } catch { return; }
      for (const line of lines.slice(taken)) {
        const [from, subject, text, ...headers] = line.split('|');
        if (from === 'EVENT') { // EVENT|Subject|minutes from now|length in minutes|Organizer|notes
          const [, title, inMinutes, length, who, notes] = line.split('|');
          const start = Date.now() + Number(inMinutes || 10) * 60000;
          ms.addEvent({ subject: title, start, end: start + Number(length || 30) * 60000, organizer: { name: who || 'Tom Baker', address: 'tom@example.org' }, online: true, text: (notes || '').replace(/\\n/g, '\n') });
        } else if (from && subject) ms.add({ from, subject, text: (text || '').replace(/\\n/g, '\n'), headers: headers.map((h) => ({ name: h.split(':')[0].trim(), value: h.split(':').slice(1).join(':').trim() })) });
      }
      taken = lines.length;
    }, 500);
  });
}
