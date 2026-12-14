'use strict';
/**
 * The words inside a document, for the text index (textindex.js):
 *
 *   Word, PowerPoint, Excel, OpenDocument   zip files holding XML; unpacked here with zlib
 *   PDF                                      through unpdf (pdf.js); a scanned PDF has no text and gives ''
 *   plain text                               txt, md, csv
 *
 * Files are only read. Nothing is run, and macros and embedded objects are never looked at.
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ocr = require('./ocr');
const TYPES = new Set(['docx', 'docm', 'pdf', 'pptx', 'xlsx', 'xlsm', 'odt', 'txt', 'md', 'markdown', 'csv']);
const MAX_FILE_BYTES = 40 * 1024 * 1024;
const MAX_TEXT_BYTES = 1024 * 1024; // of a plain text file
const MAX_UNPACKED = 60 * 1024 * 1024;
const MAX_CHARS = 300000;
const MAX_PDF_PAGES = 150;

// ---------------------------------------------------------------- zip

/** The files inside a zip, as name -> function returning the unpacked bytes. */
function unzip(buf) {
  const files = new Map();
  let end = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { end = i; break; }
  }
  if (end < 0) throw new Error('not a zip file');
  const count = buf.readUInt16LE(end + 10);
  let at = buf.readUInt32LE(end + 16);
  for (let n = 0; n < count && at + 46 <= buf.length; n++) {
    if (buf.readUInt32LE(at) !== 0x02014b50) break;
    const method = buf.readUInt16LE(at + 10);
    const packed = buf.readUInt32LE(at + 20);
    const nameLength = buf.readUInt16LE(at + 28);
    const local = buf.readUInt32LE(at + 42);
    const name = buf.toString('utf8', at + 46, at + 46 + nameLength);
    files.set(name, () => {
      if (local + 30 > buf.length || buf.readUInt32LE(local) !== 0x04034b50) throw new Error('damaged zip file');
      const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
      const data = buf.subarray(start, start + packed);
      if (method === 0) return data;
      if (method === 8) return zlib.inflateRawSync(data, { maxOutputLength: MAX_UNPACKED });
      throw new Error('unsupported zip compression');
    });
    at += 46 + nameLength + buf.readUInt16LE(at + 30) + buf.readUInt16LE(at + 32);
  }
  return files;
}

// ---------------------------------------------------------------- XML to text

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code) => {
  if (code[0] !== '#') return ENTITIES[code.toLowerCase()] ?? whole;
  const n = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
  return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
});

/** Text of an XML part: the given closing tags end a line, every other tag is dropped. */
function xmlText(xml, lineEnds, drop) {
  let s = xml;
  if (drop) s = s.replace(drop, '');
  return decode(s.replace(lineEnds, '\n').replace(/<[^>]*>/g, ''));
}

// Parts in their numbered order (slide2 before slide10); a part without a number, such as footnotes.xml, comes first.
const partNumber = (name) => Number((name.match(/(\d+)\.xml$/) || [0, 0])[1]);
const numbered = (files, pattern) => [...files.keys()].filter((n) => pattern.test(n)).sort((a, b) => partNumber(a) - partNumber(b));
const part = (files, name) => (files.has(name) ? files.get(name)().toString('utf8') : '');

// ---------------------------------------------------------------- Excel

// Number formats Excel has built in that show a date or a time (the rest of 14-22 and 45-47).
const BUILT_IN_DATE = new Set([14, 15, 16, 17, 22, 27, 28, 29, 30, 31, 34, 35, 36, 50, 51, 52, 53, 54, 55, 56, 57, 58]);
const BUILT_IN_TIME = new Set([18, 19, 20, 21, 32, 33, 45, 46, 47]);

/** For each cell style: 'date', 'time' (a time of day or a length of time) or '' for a plain number. */
function excelStyles(xml) {
  const custom = new Map([...xml.matchAll(/<numFmt\b[^>]*\bnumFmtId="(\d+)"[^>]*\bformatCode="([^"]*)"/g)].map((m) => [Number(m[1]), decode(m[2])]));
  const cellXfs = (xml.match(/<cellXfs\b[\s\S]*?<\/cellXfs>/) || [''])[0];
  return [...cellXfs.matchAll(/<xf\b[^>]*>/g)].map((m) => {
    const id = Number((m[0].match(/\bnumFmtId="(\d+)"/) || [0, 0])[1]);
    if (BUILT_IN_DATE.has(id)) return 'date';
    if (BUILT_IN_TIME.has(id)) return 'time';
    const code = (custom.get(id) || '').replace(/"[^"]*"|\[\$[^\]]*\]|\\./g, ''); // quoted text and currency marks are not date letters
    if (/[dy]/i.test(code)) return 'date';
    if (/[hs]/i.test(code)) return 'time';
    return '';
  });
}

const two = (n) => String(n).padStart(2, '0');

/** A cell's number the way a person reads it: a date, a time, or the number without rounding noise. */
function excelNumber(raw, kind) {
  const value = Number(raw);
  if (!Number.isFinite(value)) return raw;
  if (kind === 'time' || (kind === 'date' && value < 1)) {
    const minutes = Math.round(value * 1440);
    return `${Math.floor(minutes / 60)}:${two(minutes % 60)}`; // 0.3125 is 7:30; 1.5 is 36:00 (a length of time)
  }
  if (kind === 'date' && value < 2958466) {
    const day = new Date(Date.UTC(1899, 11, 30) + Math.round(value * 86400000));
    const date = `${day.getUTCFullYear()}-${two(day.getUTCMonth() + 1)}-${two(day.getUTCDate())}`;
    return value % 1 ? `${date} ${two(day.getUTCHours())}:${two(day.getUTCMinutes())}` : date;
  }
  return String(Number(value.toPrecision(12)));
}

/**
 * A workbook as text: each sheet's name, then its rows, the cells of a row separated by " | ".
 * Numbers, dates, times and the results of formulas are included. An empty cell between filled ones
 * keeps its place, so a value still stands under its column's heading (hours under their day).
 */
function excelText(files) {
  const names = [...part(files, 'xl/workbook.xml').matchAll(/<sheet\b[^>]*\bname="([^"]*)"/g)].map((m) => decode(m[1]));
  const shared = [...part(files, 'xl/sharedStrings.xml').matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)]
    .map((m) => decode(m[1].replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').replace(/<[^>]*>/g, '')));
  const sheets = numbered(files, /^xl\/worksheets\/sheet\d+\.xml$/);
  // A workbook without readable sheets still gives its sheet names and the texts typed into it.
  if (!sheets.length) return [...names, ...shared].join('\n');
  const styles = excelStyles(part(files, 'xl/styles.xml'));
  const out = [];
  sheets.forEach((name, index) => {
    const rows = [];
    let firstColumn = Infinity;
    for (const row of part(files, name).matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
      const cells = [];
      let next = 1;
      for (const cell of row[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const body = cell[2] || '';
        const type = (cell[1].match(/\bt="([^"]*)"/) || [0, 'n'])[1];
        const value = (body.match(/<v\b[^>]*>([\s\S]*?)<\/v>/) || [0, ''])[1];
        let text = '';
        if (type === 's') text = shared[Number(value)] || '';
        else if (type === 'inlineStr') text = decode(body.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').replace(/<[^>]*>/g, ''));
        else if (type === 'str') text = decode(value);
        else if (type === 'b') text = value === '1' ? 'TRUE' : 'FALSE';
        else if (type === 'e') text = '';
        else if (value !== '') text = excelNumber(value, styles[Number((cell[1].match(/\bs="(\d+)"/) || [0, -1])[1])] || '');
        // "AB12" is column 28; a cell without a reference follows the one before it
        const letters = (cell[1].match(/\br="([A-Z]+)\d+"/) || [0, ''])[1];
        const column = letters ? [...letters].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) : next;
        next = column + 1;
        text = text.replace(/\s+/g, ' ').trim();
        if (text) {
          cells.push({ column, text });
          firstColumn = Math.min(firstColumn, column);
        }
      }
      if (cells.length) rows.push(cells);
    }
    const lines = rows.map((cells) => {
      const line = [];
      let at = firstColumn;
      for (const cell of cells) {
        const gap = cell.column - at;
        if (gap > 40) line.push('…'); // a far-away cell: not worth forty empty places
        else for (let i = 0; i < gap; i++) line.push('');
        line.push(cell.text);
        at = cell.column + 1;
      }
      return line.join(' | ');
    });
    if (lines.length || names[index]) out.push(`${names[index] || `Sheet ${index + 1}`}\n${lines.join('\n')}`.trim());
  });
  return out.join('\n\n');
}

function officeText(buf, type) {
  const files = unzip(buf);
  if (type === 'docx' || type === 'docm') {
    const parts = ['word/document.xml', ...numbered(files, /^word\/(footnotes|endnotes)\.xml$|^word\/(header|footer)\d+\.xml$/)];
    return parts.map((name) => xmlText(part(files, name), /<\/w:p>|<w:br\b[^>]*>|<\/w:tc>/g, /<w:instrText[^>]*>[\s\S]*?<\/w:instrText>/g).replace(/<w:tab\b[^>]*>/g, ' ')).join('\n');
  }
  if (type === 'pptx') {
    return numbered(files, /^ppt\/slides\/slide\d+\.xml$/).map((name) => xmlText(part(files, name), /<\/a:p>/g)).join('\n\n');
  }
  if (type === 'xlsx' || type === 'xlsm') {
    return excelText(files);
  }
  if (type === 'odt') return xmlText(part(files, 'content.xml'), /<\/text:(p|h)>|<text:line-break\/>/g).replace(/<text:tab\/>/g, ' ');
  return '';
}

// ---------------------------------------------------------------- PDF and plain text

let pdfjs = null;
async function pdfText(buf) {
  if (!pdfjs) pdfjs = await import('unpdf');
  const pdf = await pdfjs.getDocumentProxy(new Uint8Array(buf));
  try {
    const pages = [];
    let chars = 0;
    for (let n = 1; n <= Math.min(pdf.numPages, MAX_PDF_PAGES) && chars < MAX_CHARS; n++) {
      const page = await pdf.getPage(n);
      const content = await page.getTextContent();
      const text = content.items.map((item) => (item.str || '') + (item.hasEOL ? '\n' : ' ')).join('');
      chars += text.length;
      pages.push(text);
      page.cleanup();
    }
    return pages.join('\n\n');
  } finally {
    try { await (pdf.destroy ? pdf.destroy() : pdf.cleanup && pdf.cleanup()); } catch { /* already closed */ }
  }
}

function plainText(buf) {
  if (buf[0] === 0xff && buf[1] === 0xfe) return buf.subarray(2, buf.length - (buf.length % 2)).toString('utf16le');
  if (buf.includes(0)) return ''; // not text, whatever the name says
  const text = buf.toString('utf8').replace(/^﻿/, '');
  // An older Croatian text file: not UTF-8, so read it the way Windows wrote it.
  return text.includes('�') ? new TextDecoder('windows-1250').decode(buf) : text;
}

/** Tidy for the index: runs of spaces become one, blank lines are dropped, and very long documents are cut. */
function tidy(text) {
  return String(text || '').replace(/[^\S\n]+/g, ' ').replace(/ ?\n[ \n]*/g, '\n').trim().slice(0, MAX_CHARS);
}

const typeOf = (filePath) => path.extname(filePath).slice(1).toLowerCase();

// Text recognition (src/ocr.js) for what holds no text of its own: a scanned PDF, a picture. Off until configured.
let recognize = { on: false, languages: ['en'], read: ocr.read };
/** @param {{ ocr?: boolean, languages?: string[], read?: Function }} o  `read` is for tests */
function configure({ ocr: on, languages, read } = {}) {
  recognize = { on: on === undefined ? recognize.on : !!on, languages: Array.isArray(languages) && languages.length ? languages : recognize.languages, read: read || recognize.read };
}
const FEW_CHARS = 40; // a scan often carries a page number or a stamp as its only text

/** The text of one document. Throws for a file that cannot be read; returns '' when it holds no text. */
async function extract(filePath) {
  const type = typeOf(filePath);
  if (ocr.PICTURES.has(type)) {
    if (!recognize.on) return '';
    if ((await fs.promises.stat(filePath)).size > MAX_FILE_BYTES) throw new Error('too large to read');
    return tidy(await recognize.read(filePath, { languages: recognize.languages }));
  }
  if (!TYPES.has(type)) return '';
  const stat = await fs.promises.stat(filePath);
  if (stat.size === 0) return '';
  const textFile = ['txt', 'md', 'markdown', 'csv'].includes(type);
  if (!textFile && stat.size > MAX_FILE_BYTES) throw new Error('too large to index');
  if (textFile) {
    const handle = await fs.promises.open(filePath, 'r');
    try {
      const length = Math.min(stat.size, MAX_TEXT_BYTES);
      const { bytesRead, buffer } = await handle.read(Buffer.alloc(length), 0, length, 0);
      return tidy(plainText(buffer.subarray(0, bytesRead)));
    } finally {
      await handle.close();
    }
  }
  const buf = await fs.promises.readFile(filePath);
  const text = tidy(type === 'pdf' ? await pdfText(buf) : officeText(buf, type));
  if (type === 'pdf' && recognize.on && text.length < FEW_CHARS) {
    // No text in it: pages that are pictures, as a scanner makes them. Read the first pages by recognition.
    let seen = '';
    try { seen = tidy(await recognize.read(filePath, { languages: recognize.languages })); } catch { /* stays what it was */ }
    if (seen.length > text.length) return seen;
  }
  return text;
}

/** What read_document can read: documents, and pictures when recognition is on. */
const readable = (filePath) => TYPES.has(typeOf(filePath)) || (recognize.on && ocr.PICTURES.has(typeOf(filePath)));

module.exports = { configure, readable, PICTURES: ocr.PICTURES, extract, unzip, officeText, plainText, tidy, typeOf, TYPES };
