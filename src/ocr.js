'use strict';
/*
 * OCR: the text in a picture or in a scanned PDF, read by the recognizer that is part of Windows (src/ocr.ps1).
 * Everything happens on this PC. One short-lived PowerShell process per file; the callers are the background
 * text index and read_document, neither of which is in a hurry.
 */
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const PICTURES = new Set(['png', 'jpg', 'jpeg', 'bmp', 'tif', 'tiff']);
const MAX_PAGES = 12; // of a scanned PDF: the first pages say what it is, and each takes about a second
const script = () => fs.readFileSync(path.join(__dirname, 'ocr.ps1'), 'utf8');

/** Language codes in the order the recognizer should be tried: a language with letters of its own before English, which every recognizer reads anyway. */
function order(languages) {
  const list = (Array.isArray(languages) ? languages : []).map((c) => String(c).toLowerCase()).filter((c) => /^[a-z]{2,3}$/.test(c));
  return [...list.filter((c) => c !== 'en'), ...list.filter((c) => c === 'en')];
}

/** Lines as the recognizer gave them, tidied: no lines of stray marks, no runs of spaces. */
function tidy(text) {
  return String(text || '').split('\n').map((line) => line.replace(/\s+/g, ' ').trim()).filter((line) => /[\p{L}\p{N}]{2}/u.test(line)).join('\n');
}

/**
 * Read one file. Resolves to the text ('' when nothing is written in it); rejects when Windows cannot read it.
 * @param {string} file  full path of a picture or a PDF
 * @param {{ languages?: string[], pages?: number, timeoutMs?: number }} [o]
 */
function read(file, { languages = ['en'], pages = MAX_PAGES, timeoutMs = 120000 } = {}) {
  if (process.platform !== 'win32') return Promise.reject(new Error('text recognition needs Windows'));
  if (!path.isAbsolute(file) || /^\\\\/.test(file)) return Promise.reject(new Error('only files on this PC are read')); // never a network path
  return new Promise((resolve, reject) => {
    const ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '& ([scriptblock]::Create([Console]::In.ReadToEnd()))'], {
      windowsHide: true,
      env: { ...process.env, SPOT_OCR_FILE: path.normalize(file), SPOT_OCR_PAGES: String(Math.max(1, Math.min(50, pages))), SPOT_OCR_LANGS: order(languages).join(',') },
    });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { ps.kill(); reject(new Error('text recognition took too long')); }, timeoutMs);
    ps.stdout.setEncoding('utf8').on('data', (d) => { out += d; });
    ps.stderr.setEncoding('utf8').on('data', (d) => { err += d; });
    ps.on('error', (e) => { clearTimeout(timer); reject(e); });
    ps.on('close', () => {
      clearTimeout(timer);
      let answer;
      try { answer = JSON.parse(out.slice(out.indexOf('{'))); } catch { return reject(new Error(`text recognition gave no answer${err ? `: ${err.trim().split('\n')[0].slice(0, 160)}` : ''}`)); }
      if (!answer.ok) return reject(new Error(String(answer.error || 'text recognition failed').slice(0, 200)));
      resolve(tidy(answer.text));
    });
    ps.stdin.end(script());
  });
}

module.exports = { read, order, tidy, PICTURES, MAX_PAGES };
