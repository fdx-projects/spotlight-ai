'use strict';
// A stand-in CalDAV server: one login, a principal, a calendar home with an event calendar and a task list, and the
// three requests the app makes (PROPFIND, REPORT, PUT). Entries put into it are kept and come back in the next REPORT.
// Run by itself for a test copy: node test/fake-caldav.js <info file> [user] [password]
const http = require('http');

function fakeCaldav({ user = 'me@example.org', password = 'secret', prefix = 'D', seed = [] } = {}) {
  const state = { entries: new Map(seed.map((e, i) => [`seed${i}.ics`, e])), puts: [], requests: [], readOnly: false, other: '' };
  const P = prefix; // the XML prefix for DAV: ('' for none), to prove the app does not depend on one
  const tag = (name, inside = '') => (P ? `<${P}:${name}>${inside}</${P}:${name}>` : `<${name}>${inside}</${name}>`);
  const ns = P ? `xmlns:${P}="DAV:"` : 'xmlns="DAV:"';
  const multi = (items) => `<?xml version="1.0" encoding="utf-8"?><${P ? `${P}:` : ''}multistatus ${ns} xmlns:C="urn:ietf:params:xml:ns:caldav">${items.join('')}</${P ? `${P}:` : ''}multistatus>`;
  const item = (href, props) => tag('response', `${tag('href', href)}${tag('propstat', `${tag('prop', props)}${tag('status', 'HTTP/1.1 200 OK')}`)}`);

  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      state.requests.push({ method: req.method, url: req.url, depth: req.headers.depth, auth: req.headers.authorization, body });
      const ok = req.headers.authorization === `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`;
      if (!ok) { res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="x"' }); return res.end(); }
      const send = (code, text = '', type = 'application/xml; charset=utf-8') => { res.writeHead(code, { 'Content-Type': type }); res.end(text); };
      const path = decodeURIComponent(req.url.split('?')[0]);
      if (path === '/.well-known/caldav') { res.writeHead(301, { Location: state.other || '/' }); return res.end(); }
      if (req.method === 'PROPFIND') {
        if (path === '/') return send(207, multi([item('/', tag('current-user-principal', tag('href', '/principals/me/')))]));
        if (path === '/principals/me/') return send(207, multi([item('/principals/me/', `<C:calendar-home-set>${tag('href', '/calendars/me/')}</C:calendar-home-set>`)]));
        if (path === '/calendars/me/') {
          return send(207, multi([
            item('/calendars/me/', tag('resourcetype', tag('collection'))),
            item('/calendars/me/default/', `${tag('resourcetype', `${tag('collection')}<C:calendar/>`)}${tag('displayname', 'Calendar &amp; more')}<C:supported-calendar-component-set><C:comp name="VEVENT"/></C:supported-calendar-component-set>`),
            item('/calendars/me/tasks/', `${tag('resourcetype', `${tag('collection')}<C:calendar/>`)}${tag('displayname', 'Tasks')}<C:supported-calendar-component-set><C:comp name="VTODO"/></C:supported-calendar-component-set>`),
          ]));
        }
        return send(404);
      }
      if (req.method === 'REPORT' && path === '/calendars/me/default/') {
        const items = [...state.entries].map(([name, text]) => item(`/calendars/me/default/${name}`, `<C:calendar-data>${text.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</C:calendar-data>`));
        return send(207, multi(items));
      }
      if (req.method === 'PUT' && path.startsWith('/calendars/me/default/')) {
        const name = path.split('/').pop();
        if (state.readOnly) return send(403);
        if (req.headers['if-none-match'] === '*' && state.entries.has(name)) return send(412);
        state.entries.set(name, body);
        state.puts.push({ name, body, type: req.headers['content-type'] });
        return send(201);
      }
      return send(404);
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({
    url: `http://127.0.0.1:${server.address().port}/`,
    state,
    user,
    password,
    stop: () => new Promise((r) => server.close(r)),
  })));
}

const eventText = (uid, summary, start, end, extra = '') => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:${uid}\r\nDTSTART:${start}\r\nDTEND:${end}\r\nSUMMARY:${summary}\r\n${extra}END:VEVENT\r\nEND:VCALENDAR\r\n`;

if (require.main === module) {
  const [, , infoFile, user, password] = process.argv;
  fakeCaldav({ user: user || 'me@example.org', password: password || 'secret' }).then((s) => {
    require('fs').writeFileSync(infoFile, JSON.stringify({ url: s.url, user: s.user, password: s.password }));
  });
}

module.exports = { fakeCaldav, eventText };
