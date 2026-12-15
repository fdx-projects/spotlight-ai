'use strict';
// A stand-in mail server for tests and test copies: one INBOX, plain connection, just enough IMAP for imapflow
// to sign in, open the inbox read-only, fetch messages by number and wait for new ones (IDLE).
const net = require('net');

/**
 * @param {{user: string, pass: string, messages?: {raw: string, flags?: string[]}[]}} o
 * @returns {Promise<{port: number, add: (raw: string, flags?: string[]) => void, commands: string[], close: () => Promise<void>, writes: string[]}>}
 */
function fakeImap({ user, pass, messages = [] }) {
  const box = messages.map((m, i) => ({ uid: i + 1, raw: m.raw, flags: m.flags || [] }));
  const sockets = new Set();
  const commands = [];
  const writes = []; // commands that would change the mailbox; a read-only client sends none
  const server = net.createServer((socket) => {
    sockets.add(socket);
    let buffer = '';
    let idleTag = null;
    let authTag = null;
    let known = box.length;
    const send = (line) => { if (!socket.destroyed) socket.write(`${line}\r\n`); };
    socket.announce = () => { if (idleTag && box.length > known) { known = box.length; send(`* ${box.length} EXISTS`); } };
    send('* OK [CAPABILITY IMAP4rev1 IDLE AUTH=PLAIN] stand-in ready');
    const fetch = (tag, set, items, byUid) => {
      const ranges = set.split(',').map((part) => { const [from, to] = part.split(':'); return [Number(from), to === undefined ? Number(from) : to === '*' ? Infinity : Number(to)]; });
      box.forEach((m, i) => {
        const n = byUid ? m.uid : i + 1;
        if (!ranges.some(([lo, hi]) => n >= lo && n <= hi)) return;
        const parts = [`UID ${m.uid}`];
        if (/FLAGS/i.test(items)) parts.push(`FLAGS (${m.flags.join(' ')})`);
        if (/INTERNALDATE/i.test(items)) { // an hour ago: a fixed day would stop counting as recent mail once it was over
          const d = new Date(Date.now() - 3600000);
          const two = (n) => String(n).padStart(2, '0');
          parts.push(`INTERNALDATE "${two(d.getUTCDate())}-${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()]}-${d.getUTCFullYear()} ${two(d.getUTCHours())}:${two(d.getUTCMinutes())}:00 +0000"`);
        }
        if (/RFC822\.SIZE/i.test(items)) parts.push(`RFC822.SIZE ${Buffer.byteLength(m.raw)}`);
        const outline = m.raw.match(/^Content-Type: multipart\/mixed; boundary="([^"]+)"/m);
        if (/BODYSTRUCTURE/i.test(items) && outline) { // the mail's text, then its files, as rawMail writes them
          const files = [...m.raw.matchAll(/^Content-Type: (\w+)\/([\w.+-]+); name="([^"]+)"/gm)];
          parts.push(`BODYSTRUCTURE (("TEXT" "PLAIN" ("CHARSET" "utf-8") NIL NIL "8BIT" 10 1 NIL NIL NIL NIL)${files.map((f) => `("${f[1]}" "${f[2]}" ("NAME" "${f[3]}") NIL NIL "BASE64" 100 NIL ("ATTACHMENT" ("FILENAME" "${f[3]}")) NIL NIL)`).join('')} "MIXED" ("BOUNDARY" "${outline[1]}") NIL NIL NIL)`);
        }
        const body = items.match(/BODY(?:\.PEEK)?\[\](?:<(\d+)\.(\d+)>)?/i);
        if (body) {
          if (!/PEEK/i.test(body[0])) writes.push('FETCH without PEEK'); // would mark the message as read
          const bytes = Buffer.from(m.raw).subarray(0, body[2] ? Number(body[2]) : undefined);
          socket.write(`* ${i + 1} FETCH (${parts.join(' ')} BODY[]${body[2] ? '<0>' : ''} {${bytes.length}}\r\n`);
          socket.write(bytes);
          send(')');
        } else send(`* ${i + 1} FETCH (${parts.join(' ')})`);
      });
      send(`${tag} OK FETCH done`);
    };
    socket.on('data', (data) => {
      buffer += data.toString('latin1');
      let nl;
      while ((nl = buffer.indexOf('\r\n')) >= 0) {
        const line = buffer.slice(0, nl);
        buffer = buffer.slice(nl + 2);
        if (authTag) {
          const [, name, word] = Buffer.from(line, 'base64').toString('utf8').split('\0');
          send(name === user && word === pass ? `${authTag} OK signed in` : `${authTag} NO [AUTHENTICATIONFAILED] wrong name or password`);
          authTag = null;
          continue;
        }
        if (idleTag && /^DONE$/i.test(line)) { send(`${idleTag} OK IDLE done`); idleTag = null; continue; }
        const m = line.match(/^(\S+) (UID )?(\S+) ?(.*)$/);
        if (!m) continue;
        const [, tag, uid, name, rest] = m;
        const cmd = name.toUpperCase();
        commands.push(`${uid ? 'UID ' : ''}${cmd}`);
        if (cmd === 'CAPABILITY') { send('* CAPABILITY IMAP4rev1 IDLE AUTH=PLAIN'); send(`${tag} OK`); }
        else if (cmd === 'LOGIN') {
          const args = [...rest.matchAll(/"((?:[^"\\]|\\.)*)"|(\S+)/g)].map((a) => (a[1] !== undefined ? a[1].replace(/\\(.)/g, '$1') : a[2]));
          if (args[0] === user && args[1] === pass) send(`${tag} OK signed in`);
          else send(`${tag} NO [AUTHENTICATIONFAILED] wrong name or password`);
        } else if (cmd === 'AUTHENTICATE') {
          authTag = tag;
          send('+ ');
        } else if (cmd === 'EXAMINE' || cmd === 'SELECT') {
          if (cmd === 'SELECT') writes.push('SELECT (opened for changes)');
          known = box.length;
          send(`* ${box.length} EXISTS`);
          send('* 0 RECENT');
          send('* FLAGS (\\Seen \\Answered \\Flagged \\Deleted \\Draft)');
          send('* OK [UIDVALIDITY 77] valid');
          send(`* OK [UIDNEXT ${box.length + 1}] next`);
          send(`${tag} OK [${cmd === 'EXAMINE' ? 'READ-ONLY' : 'READ-WRITE'}] opened`);
        } else if (cmd === 'FETCH') {
          const sp = rest.indexOf(' ');
          fetch(tag, rest.slice(0, sp), rest.slice(sp + 1), !!uid);
        } else if (cmd === 'SEARCH') { // TEXT word, with or without SINCE and BEFORE day-Mon-year
          const word = rest.match(/\bTEXT (?:"((?:[^"\\]|\\.)*)"|(\S+))/i) || [];
          const needle = String(word[1] !== undefined ? word[1] : word[2] || '').toLowerCase();
          const since = rest.match(/\bSINCE "?(\d{1,2})-([A-Za-z]{3})-(\d{4})"?/i);
          const from = since ? Date.parse(`${since[1]} ${since[2]} ${since[3]} 00:00:00 UTC`) : 0;
          const until = rest.match(/\bBEFORE "?(\d{1,2})-([A-Za-z]{3})-(\d{4})"?/i);
          const to = until ? Date.parse(`${until[1]} ${until[2]} ${until[3]} 00:00:00 UTC`) : Infinity;
          const hits = box.filter((m) => m.raw.toLowerCase().includes(needle) && (!from || Date.parse((m.raw.match(/^Date: (.*)$/m) || [])[1] || '') >= from) && (to === Infinity || Date.parse((m.raw.match(/^Date: (.*)$/m) || [])[1] || '') < to));
          send(`* SEARCH ${hits.map((m) => m.uid).join(' ')}`.trimEnd()); // in this stand-in a message's number is its uid
          send(`${tag} OK SEARCH done`);
        } else if (cmd === 'IDLE') { idleTag = tag; send('+ idling'); socket.announce(); }
        else if (cmd === 'NOOP') { if (box.length > known) { known = box.length; send(`* ${box.length} EXISTS`); } send(`${tag} OK`); }
        else if (cmd === 'LOGOUT') { send('* BYE'); send(`${tag} OK`); socket.end(); }
        else if (['STORE', 'EXPUNGE', 'APPEND', 'COPY', 'MOVE', 'DELETE', 'CREATE', 'RENAME'].includes(cmd)) { writes.push(cmd); send(`${tag} NO not here`); }
        else send(`${tag} OK`); // ID, NAMESPACE, ENABLE and the like
      }
    });
    socket.on('error', () => {});
    socket.on('close', () => sockets.delete(socket));
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({
      port: server.address().port,
      commands,
      writes,
      /** A new message arrives. */
      add: (raw, flags = []) => { box.push({ uid: box.length + 1, raw, flags }); for (const s of sockets) s.announce(); },
      /** The server drops every connection (as after a network break). */
      drop: () => { for (const s of sockets) s.destroy(); },
      close: () => new Promise((done) => { for (const s of sockets) s.destroy(); server.close(() => done()); }),
    }));
  });
}

/** A plain mail as it travels. files: [{ name, type, content }] are attached to it. */
function rawMail({ from = 'Ann Lee <ann@example.org>', to = 'me@example.org', subject = 'Hello', text = 'Hi there', headers = [], date = 'Sun, 13 Dec 2026 10:00:00 +0000', files = [] }) {
  if (files.length) {
    const parts = files.map((f) => `--part\r\nContent-Type: ${f.type || 'application/pdf'}; name="${f.name}"\r\nContent-Transfer-Encoding: base64\r\nContent-Disposition: attachment; filename="${f.name}"\r\n\r\n${Buffer.from(f.content).toString('base64').replace(/.{76}/g, '$&\r\n')}\r\n`);
    return [`From: ${from}`, `To: ${to}`, `Subject: ${subject}`, `Date: ${date}`, 'MIME-Version: 1.0', 'Content-Type: multipart/mixed; boundary="part"', ...headers, '', '--part', 'Content-Type: text/plain; charset=utf-8', '', text, `${parts.join('')}--part--`, ''].join('\r\n');
  }
  return [`From: ${from}`, `To: ${to}`, `Subject: ${subject}`, `Date: ${date}`, `Message-ID: <${Math.random().toString(36).slice(2)}@example.org>`, 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=utf-8', ...headers, '', text, ''].join('\r\n');
}

module.exports = { fakeImap, rawMail };

// Run by itself for a test copy: node test/fake-imap.js <port file> <feed file>
// Every line added to the feed file arrives as a mail: From|Subject|Text (\n for a new line)|extra header|…
// An extra header "FILE:<path>" attaches that file.
if (require.main === module) {
  const fs = require('fs');
  const [portFile, feedFile] = process.argv.slice(2);
  fakeImap({ user: 'me@example.org', pass: 'stand-in-password' }).then((server) => {
    fs.writeFileSync(portFile, String(server.port));
    let taken = 0;
    setInterval(() => {
      let lines = [];
      try { lines = fs.readFileSync(feedFile, 'utf8').split(/\r?\n/).filter(Boolean); } catch { return; }
      for (const line of lines.slice(taken)) {
        const [from, subject, text, ...rest] = line.split('|');
        const headers = rest.filter((h) => !h.startsWith('FILE:'));
        const files = rest.filter((h) => h.startsWith('FILE:')).map((h) => ({ name: require('path').basename(h.slice(5)), content: fs.readFileSync(h.slice(5)) }));
        if (from && subject) server.add(rawMail({ from, subject, text: (text || '').replace(/\\n/g, '\n'), headers, files, date: new Date().toUTCString() })); // dated now: a code card needs a fresh mail
      }
      taken = lines.length;
    }, 500);
  });
}
