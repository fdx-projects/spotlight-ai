'use strict';
/*
 * Files attached to a mail, for the model's mail_attachment tool: which of them is meant, a name that is safe to write
 * to disk, and a place for them in the temporary folder. They are kept a day, so the user can save one elsewhere from
 * the program it opened in. The mail itself is never changed.
 */
const fs = require('fs');
const path = require('path');
const { fold } = require('./fileindex');

const MOST_BYTES = 50 * 1024 * 1024; // larger than any ordinary mail service lets through
const KEEP_MS = 24 * 3600000;

/**
 * The name a part of a mail goes by, or '' when it is not a file the sender attached: the mail's own text, or a
 * picture drawn inside it (a logo in a signature).
 */
function nameOf({ type = '', name = '', disposition = '', cid = '' }) {
  const attached = /^attachment$/i.test(disposition || '');
  if (/^image\//i.test(type) && cid && !attached) return '';
  if (name) return String(name);
  if (/^application\/pdf$/i.test(type)) return 'attachment.pdf';
  return '';
}

/**
 * The sender chose the name, so it is taken apart: no folders, no signs Windows refuses or reads as a hidden stream, no
 * invisible or direction-changing characters (they make "exe" look like "pdf"), no trailing dots, not too long.
 */
function cleanName(name) {
  const last = String(name || '').split(/[\\/]/).pop();
  const plain = last.replace(/[\p{Cc}\p{Cf}]/gu, '').replace(/[<>:"|?*]/g, '_').replace(/\s+/g, ' ').replace(/^[\s.]+|[\s.]+$/g, '');
  const ext = path.extname(plain).slice(0, 12);
  const stem = plain.slice(0, plain.length - path.extname(plain).length).slice(0, 100).trim();
  const safe = `${/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(stem) ? '_' : ''}${stem}${ext}`;
  return safe || 'attachment';
}

/** The attachment meant: the only one, or the only one whose name has the words (all of them, in any order). Null when it is not clear. */
function choose(files, wanted) {
  const words = fold(String(wanted || '')).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  if (!words.length) return files.length === 1 ? files[0] : null;
  const exact = files.filter((f) => fold(f.name) === fold(String(wanted).trim()));
  if (exact.length) return exact[0];
  const hits = files.filter((f) => words.every((w) => fold(f.name).includes(w)));
  return hits.length === 1 ? hits[0] : null;
}

/**
 * Write one to a folder of its own under `dir`, marked as coming from the internet, so Office opens it in Protected
 * View as it does with a file saved from a mail program. @returns {Promise<string>} its full path
 */
async function save(dir, name, data) {
  await fs.promises.mkdir(dir, { recursive: true });
  const file = path.join(await fs.promises.mkdtemp(path.join(dir, 'mail-')), cleanName(name));
  await fs.promises.writeFile(file, data);
  await fs.promises.writeFile(`${file}:Zone.Identifier`, '[ZoneTransfer]\r\nZoneId=3\r\n').catch(() => {}); // a drive without such marks
  return file;
}

/** Remove the ones older than a day. One that is still open stays until the next time. */
async function sweep(dir, now = Date.now()) {
  let names = [];
  try { names = await fs.promises.readdir(dir); } catch { return; }
  for (const name of names.filter((n) => n.startsWith('mail-'))) {
    const folder = path.join(dir, name);
    try { if (now - (await fs.promises.stat(folder)).mtimeMs > KEEP_MS) await fs.promises.rm(folder, { recursive: true, force: true }); } catch { /* open in a program */ }
  }
}

module.exports = { nameOf, cleanName, choose, save, sweep, MOST_BYTES };
