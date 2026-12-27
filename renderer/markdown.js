'use strict';
/* Shared by the Spotlight bar and the selection toolbar. */

/* global chartHtml */
const escapeHtml = (s) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/**
 * A table the model drew with characters in a code block, as { before, rows, after }, or null when the block is something else.
 * Two kinds: cells between | (or │) with a line of dashes under the heading, and columns lined up with spaces over "----  ----".
 * Every row must have as many cells as the heading, or it stays the code block it was.
 */
function drawnTable(text) {
  const lines = text.replace(/[│┃║]/g, '|').replace(/[─━═]/g, '-').replace(/[┼├┤┌┐└┘┬┴╔╗╚╝╠╣╦╩╬]/g, '+').split('\n').map((l) => l.replace(/\s+$/, ''));
  const rule = (l) => /^[\s|+:=-]*$/.test(l) && /[-=]{2}/.test(l); // a line that only draws
  const piped = lines.some((l) => l.includes('|') && !rule(l));
  const gaps = (l) => l.trim().split(/\s{2,}/);
  const cells = (l) => (piped ? l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim()) : gaps(l));
  const isRow = (l) => !rule(l) && (piped ? l.includes('|') : gaps(l).length > 1);
  // the heading is the first row with a drawn line under it that has columns of its own
  const at = lines.findIndex((l, i) => isRow(l) && i + 1 < lines.length && rule(lines[i + 1]) && (piped || /-{2,}\s{2,}-{2,}/.test(lines[i + 1])));
  if (at < 0) return null;
  let end = at + 1;
  while (end < lines.length && (rule(lines[end]) || isRow(lines[end]))) end++;
  const rows = lines.slice(at, end).filter((l) => !rule(l)).map(cells);
  if (rows.length < 2 || rows[0].length < 2 || rows.some((r) => r.length !== rows[0].length)) return null;
  const words = (part) => part.filter((l) => l.trim() && !rule(l)).map((l) => l.trim());
  return { before: words(lines.slice(0, at)), rows, after: words(lines.slice(end)) };
}

/** Tiny markdown: code blocks, inline code, bold, headings, bullet lists, tables, paragraphs. Input is escaped first. */
function markdown(src) {
  // An answer is drawn again with every piece that arrives. A last line that is so far only the sign of what is coming
  // (the dash of the next bullet, "2.", the signs of a heading, the stars of bold text) is left out until its first
  // word is there: with the bare dash, a list was no list for one drawing and showed as plain lines with dashes.
  if ((src.match(/```/g) || []).length % 2 === 0) {
    // the sign of what is coming, with nothing after it yet; a bare number only under a numbered line ("1. one\n2")
    const sign = (s) => s.replace(/(^|\n)[ \t]*([-*•]|\*\*|\d+\.|#{1,6})[ \t]*$/, '').replace(/(\n[ \t]*\d+\.[ \t][^\n]*)\n[ \t]*\d+$/, '$1');
    src = sign(src);
    // Bold text still being written ("It costs **12 eu") is bold from its first word: its last line gets the closing
    // stars it does not have yet. Stars that have only just arrived, with no word after them, are left out.
    let line = src.slice(src.lastIndexOf('\n') + 1);
    // one star at the very end is half of a pair: after a space, or while bold is open (a footnote star after a word stays)
    if (/(\s\*|[^*\s]\*)$/.test(line) && (/\s\*$/.test(line) || (line.match(/\*\*/g) || []).length % 2)) { src = src.slice(0, -1); line = line.slice(0, -1); }
    if ((line.match(/\*\*/g) || []).length % 2) src = /\*\*\s*$/.test(line) ? src.replace(/\s*\*\*\s*$/, '') : `${src.replace(/\s+$/, '')}**`; 
    src = sign(src); // taking stars away can leave a bare dash ("- **"): once more
  }
  // Links open in the default browser (the app's window handler allows http and https only).
  const link = (url, text) => `<a href="${url}" target="_blank" rel="noreferrer">${text}</a>`;
  const inline = (s) => escapeHtml(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_m, text, url) => link(url, text))
    .replace(/(^|[\s(])(https?:\/\/[^\s<)]+[^\s<).,;:!?])/g, (_m, before, url) => before + link(url, url.replace(/^https?:\/\/(www\.)?/, '').slice(0, 48)));
  // A table as models write it: a heading row, a row of dashes (colons there set the alignment), then the rows.
  const DASHES = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;
  const cells = (line) => line.trim().replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
  const table = (lines) => {
    const align = cells(lines[1]).map((c) => (/^:-+:$/.test(c) ? 'center' : /-:$/.test(c) ? 'right' : ''));
    const row = (line, tag) => {
      const list = cells(line);
      while (list.length < align.length) list.push('');
      return `<tr>${list.map((c, i) => `<${tag}${align[i] ? ` class="${align[i]}"` : ''}>${inline(c)}</${tag}>`).join('')}</tr>`;
    };
    return `<div class="table"><table><thead>${row(lines[0], 'th')}</thead><tbody>${lines.slice(2).filter((l) => !DASHES.test(l)).map((l) => row(l, 'td')).join('')}</tbody></table></div>`;
  };
  // A heading as models write it: "# Title" (one or two signs: a title, more: a section label), or a line that is bold and nothing else.
  const heading = (line) => {
    const signs = /^\s*(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (signs) return `<${signs[1].length <= 2 ? 'h2' : 'h3'}>${inline(signs[2].replace(/^\*\*(.+)\*\*$/, '$1'))}</${signs[1].length <= 2 ? 'h2' : 'h3'}>`;
    const bold = /^\s*\*\*([^*]{2,60})\*\*:?\s*$/.exec(line);
    return bold ? `<h3>${inline(bold[1].replace(/:$/, ''))}</h3>` : '';
  };
  // Lines that stand together: headings, runs of list lines, runs of other lines. A list right under a line of text
  // ("The cast:" and then the dashes, with no empty line between) is still a list.
  const LIST = /^\s*([-*•]|\d+\.)\s+/;
  const plain = (lines) => {
    let html = '';
    for (let i = 0; i < lines.length;) {
      const head = heading(lines[i]);
      if (head) { html += head; i++; continue; }
      const list = LIST.test(lines[i]);
      let j = i + 1;
      while (j < lines.length && LIST.test(lines[j]) === list && !heading(lines[j])) j++;
      const run = lines.slice(i, j);
      html += list ? `<ul>${run.map((l) => `<li>${inline(l.replace(LIST, ''))}</li>`).join('')}</ul>` : `<p>${run.map((l) => inline(l.replace(/^#+\s*/, ''))).join('<br>')}</p>`;
      i = j;
    }
    return html;
  };
  const blockHtml = (lines) => {
    const at = lines.findIndex((l, i) => l.includes('|') && i + 1 < lines.length && DASHES.test(lines[i + 1]) && lines[i + 1].includes('-'));
    if (at < 0) return plain(lines);
    let end = at + 2;
    while (end < lines.length && lines[end].includes('|')) end++;
    return plain(lines.slice(0, at)) + table(lines.slice(at, end)) + blockHtml(lines.slice(end));
  };
  return src
    .split(/```/)
    .map((part, i, parts) => {
      // A chart (chart.js, loaded on the bar's page): drawn once its block is closed; until then a quiet place for it.
      if (i % 2 && typeof chartHtml === 'function') {
        const open = i === parts.length - 1;
        // Qwen sometimes calls the block "json": a chart by what is in it, then.
        if (/^chart\s*\n/i.test(part) || /^(json)?\s*\n\s*\{\s*"type"\s*:\s*"(line|bar|pie)"\s*,\s*"(title|unit|labels|series)"/i.test(part)) return chartHtml(part.replace(/^[a-z]*\s*\n/i, ''), !open);
        // only the beginning of the block is there yet: wait until it is clear what it is
        if (open && ('chart'.startsWith(part.toLowerCase()) || /^(j|js|jso|json)?\s*(\n\s*(\{[^\n]{0,28})?)?$/i.test(part))) return '';
      }
      // A table drawn with characters becomes a real one. While it is written, its last line is not whole yet and waits.
      const drawn = i % 2 && /^(text|txt|plaintext|markdown|md|table)?[ \t]*\n/i.test(part)
        && drawnTable(part.slice(part.indexOf('\n') + 1, i === parts.length - 1 ? part.lastIndexOf('\n') : undefined));
      if (drawn) {
        const amount = (c) => /^[-+−]?[\d.,\s]*\d(\s?(%|€|\$|£|[A-Z]{3}))?$/.test(c);
        const right = drawn.rows[0].map((_, c) => drawn.rows.slice(1).every((r) => !r[c] || amount(r[c])) && c > 0);
        const row = (r, tag) => `<tr>${r.map((c, n) => `<${tag}${right[n] ? ' class="right"' : ''}>${inline(c)}</${tag}>`).join('')}</tr>`;
        const text = (part_) => (part_.length ? `<p>${part_.map(inline).join('<br>')}</p>` : '');
        return `${text(drawn.before)}<div class="table"><table><thead>${row(drawn.rows[0], 'th')}</thead><tbody>${drawn.rows.slice(1).map((r) => row(r, 'td')).join('')}</tbody></table></div>${text(drawn.after)}`;
      }
      if (i % 2) return `<pre><code>${escapeHtml(part.replace(/^[a-z0-9]*\n/i, '').replace(/\n$/, ''))}</code></pre>`;
      return part
        .split(/\n{2,}/)
        .map((block) => block.trim())
        .filter(Boolean)
        .map((block) => blockHtml(block.split('\n')))
        .join('');
    })
    .join('');
}

if (typeof module !== 'undefined') module.exports = { markdown }; // for the tests; the pages load this file as a plain script
