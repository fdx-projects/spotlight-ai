'use strict';
/* Shared by the Spotlight bar and the selection toolbar. */

const escapeHtml = (s) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Tiny markdown: code blocks, inline code, bold, bullet lists, tables, paragraphs. Input is escaped first. */
function markdown(src) {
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
      return `<tr>${list.map((c, i) => `<${tag}${align[i] ? ` style="text-align:${align[i]}"` : ''}>${inline(c)}</${tag}>`).join('')}</tr>`;
    };
    return `<div class="table"><table><thead>${row(lines[0], 'th')}</thead><tbody>${lines.slice(2).map((l) => row(l, 'td')).join('')}</tbody></table></div>`;
  };
  const plain = (lines) => {
    if (!lines.length) return '';
    if (lines.every((l) => /^\s*([-*•]|\d+\.)\s+/.test(l))) {
      return `<ul>${lines.map((l) => `<li>${inline(l.replace(/^\s*([-*•]|\d+\.)\s+/, ''))}</li>`).join('')}</ul>`;
    }
    return `<p>${lines.map((l) => inline(l.replace(/^#+\s*/, ''))).join('<br>')}</p>`;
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
    .map((part, i) => {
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
