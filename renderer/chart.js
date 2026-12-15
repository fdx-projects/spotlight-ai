'use strict';
/**
 * Line, bar and pie charts in an answer. The model writes a ```chart block with the figures as JSON; markdown.js hands it
 * here and gets back an SVG drawn for the dark glass. One series is white like everything else in the app; colour comes in
 * only where it has to tell series or slices apart. No libraries, and no style attributes: the pages' rules forbid them.
 */
// Checked with a colour-blindness script against the glass (#1c1c20): every neighbour stays apart, all 3:1 or better.
const CHART_COLORS = ['#5f9cf0', '#d98236', '#34ad88', '#a978ea', '#b8952a', '#dd5f8b'];
const CHART_INK = '#f2f2f4';
const CHART_OTHER = '#85858c';
const CHART_W = 600;

const chartEsc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const chartCut = (s, n) => (s.length > n ? `${s.slice(0, Math.max(1, n - 1))}…` : s);
const r1 = (n) => Math.round(n * 10) / 10;

/** A figure as the model wrote it: 12.5, "12.5", "1,234", "118,26 EUR". null when it is none. */
function chartNumber(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  let s = (String(v ?? '').replace(/(\d)\s+(?=\d{3}\b)/g, '$1').match(/-?\d[\d.,]*/) || [''])[0].replace(/[.,]$/, '');
  if (!s) return null;
  const comma = s.lastIndexOf(',');
  const dot = s.lastIndexOf('.');
  if (comma >= 0 && dot >= 0) s = comma > dot ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  else if (comma >= 0) s = /^-?\d{1,3}(,\d{3})+$/.test(s) ? s.replace(/,/g, '') : s.replace(',', '.');
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** The block's JSON as { type, title, unit, labels, series: [{ name, values }] }, or null when nothing can be drawn from it. */
function chartSpec(text) {
  let raw;
  try { raw = JSON.parse(text); } catch {
    try { raw = JSON.parse(text.replace(/,\s*([\]}])/g, '$1')); } catch { return null; } // a comma too many is the usual slip
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const kind = String(raw.type || '').toLowerCase();
  let type = /pie|donut|doughnut/.test(kind) ? 'pie' : /line|area/.test(kind) ? 'line' : 'bar';
  const given = Array.isArray(raw.series) ? raw.series : [raw.values];
  let list = given.length && given.every((s) => !s || typeof s !== 'object') ? [{ values: given }] : given.map((s) => (Array.isArray(s) ? { values: s } : s || {}));
  let labels = (Array.isArray(raw.labels) ? raw.labels : []).map((l) => String(l ?? '').replace(/\s+/g, ' ').trim());
  // Slices written as a series each, with a name and one figure and no labels (Qwen does this with pies): the names are the labels.
  if (!labels.length && list.length && list.every((s) => s.name && Array.isArray(s.values) && s.values.length === 1)) {
    labels = list.map((s) => String(s.name).trim());
    list = [{ values: list.map((s) => s.values[0]) }];
  }
  const series = list.filter((s) => Array.isArray(s.values)).map((s) => ({ name: String(s.name || '').trim().slice(0, 40), values: s.values.map(chartNumber) }));
  const n = Math.min(labels.length, 200);
  labels = labels.slice(0, n);
  for (const s of series) { s.values = s.values.slice(0, n); while (s.values.length < n) s.values.push(null); }
  const drawn = series.filter((s) => s.values.some((v) => v !== null));
  if (!n || !drawn.length) return null;
  if (type === 'pie' && (drawn[0].values.some((v) => v < 0) || !drawn[0].values.some((v) => v > 0))) type = 'bar'; // a share cannot be negative
  if (type === 'line' && n === 1) type = 'bar';
  return { type, title: String(raw.title || '').trim().slice(0, 120), unit: String(raw.unit || '').trim().slice(0, 12), labels, series: drawn.slice(0, CHART_COLORS.length), left: Math.max(0, drawn.length - CHART_COLORS.length) };
}

const chartFigure = (v, unit) => {
  const money = /^(EUR|USD|GBP|CHF|[€$£])$/i.test(unit) && !Number.isInteger(v); // 13.40 EUR, not 13.4
  const n = v.toLocaleString('en-US', { minimumFractionDigits: money ? 2 : 0, maximumFractionDigits: money || Math.abs(v) < 1000 ? 2 : 1 });
  return !unit ? n : /^[$£]$/.test(unit) ? `${v < 0 ? '-' : ''}${unit}${n.replace('-', '')}` : unit === '%' ? `${n}%` : `${n} ${unit}`;
};
const chartTick = (v) => (Math.abs(v) >= 1e4 ? v.toLocaleString('en-US', { notation: 'compact', maximumFractionDigits: 1 }) : v.toLocaleString('en-US', { maximumFractionDigits: 4 }));

/** Round steps from at most `low` to at least `high`, about four of them. */
function chartTicks(low, high) {
  if (low === high) { if (high === 0) high = 1; else if (high > 0) low = 0; else high = 0; }
  const rough = (high - low) / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].find((m) => m * power >= rough * 0.999) * power;
  const ticks = [];
  for (let i = Math.floor(low / step + 1e-9); ; i++) {
    ticks.push(Number((i * step).toPrecision(12)));
    if (i * step >= high - step * 1e-6) break;
  }
  return ticks;
}

/** A bar with its data end rounded and its foot square on the baseline. */
function chartBar(x, y, w, h, side, color) {
  const r = Math.min(4, w / 2, h / 2);
  const [a, b, c, d] = [[side === 'up' || side === 'left', side === 'up' || side === 'right'], [side === 'down' || side === 'right', side === 'down' || side === 'left']].flat().map((on) => (on ? r1(r) : 0)); // top left, top right, bottom right, bottom left
  return `<path class="mark" fill="${color}" d="M${r1(x + a)} ${r1(y)}H${r1(x + w - b)}q${b} 0 ${b} ${b}V${r1(y + h - c)}q0 ${c} ${-c} ${c}H${r1(x + d)}q${-d} 0 ${-d} ${-d}V${r1(y + a)}q0 ${-a} ${a} ${-a}z"/>`;
}

const chartText = (x, y, text, anchor = 'middle', cls = '') => `<text x="${r1(x)}" y="${r1(y)}" text-anchor="${anchor}"${cls ? ` class="${cls}"` : ''}>${chartEsc(text)}</text>`;
const chartTip = (spec, i) => chartEsc([spec.labels[i], ...spec.series.map((s) => `${s.name && spec.series.length > 1 ? `${s.name}: ` : ''}${s.values[i] === null ? 'no figure' : chartFigure(s.values[i], spec.unit)}`)].join('\n'));
const chartColors = (spec) => (spec.series.length === 1 ? [CHART_INK] : CHART_COLORS);

/** Line charts and standing bars: figures up the left side, labels along the bottom. */
function chartUpright(spec) {
  const line = spec.type === 'line';
  const { labels, series, unit } = spec;
  const colors = chartColors(spec);
  const all = series.flatMap((s) => s.values).filter((v) => v !== null);
  const high = Math.max(...all);
  const low = Math.min(...all);
  // A few single bars carry their own figures, so they need no scale. Bars always stand on zero; a line may start higher.
  const named = !line && series.length === 1 && labels.length <= 8;
  const ticks = chartTicks(line && low > 0 && low > high * 0.5 ? low : Math.min(0, low), Math.max(line && high < 0 && high < low * 0.5 ? high : 0, high));
  const [bottom, top] = [ticks[0], ticks[ticks.length - 1]];
  const left = named ? 4 : 14 + Math.max(...ticks.map((t) => chartTick(t).length)) * 6.8;
  const right = CHART_W - 8;
  const y0 = 206;
  const y1 = 20;
  const y = (v) => y0 - ((v - bottom) / (top - bottom)) * (y0 - y1);
  const slot = (right - left) / labels.length;
  const x = (i) => (line ? left + 10 + (i * (right - left - 20)) / Math.max(1, labels.length - 1) : left + slot * (i + 0.5));
  let grid = '';
  let marks = '';
  let hits = '';
  const base = Math.min(top, Math.max(bottom, 0));
  if (!named) for (const t of ticks) grid += `<line class="${t === base ? 'base' : 'grid'}" x1="${r1(left)}" x2="${right}" y1="${r1(y(t))}" y2="${r1(y(t))}"/>${chartText(left - 8, y(t) + 4, chartTick(t), 'end')}`;
  else grid = `<line class="base" x1="${left}" x2="${right}" y1="${r1(y(base))}" y2="${r1(y(base))}"/>`;
  // as many labels as stand side by side, the last one always
  const widest = Math.max(...labels.map((l) => Math.min(l.length, 16))) * 6.8 + 10;
  const every = Math.max(1, Math.ceil(widest / (line ? (right - left - 20) / Math.max(1, labels.length - 1) : slot)));
  labels.forEach((l, i) => {
    if ((labels.length - 1 - i) % every) return;
    const half = Math.min(l.length, 16) * 3.4;
    grid += chartText(Math.min(right - half, Math.max(half, x(i))), y0 + 20, chartCut(l, 16));
  });
  if (line) {
    series.forEach((s, k) => {
      let path = '';
      s.values.forEach((v, i) => { if (v !== null) path += `${i && s.values[i - 1] !== null ? 'L' : 'M'}${r1(x(i))} ${r1(y(v))}`; });
      if (series.length === 1 && !s.values.includes(null)) marks += `<path class="wash" fill="${colors[k]}" d="${path}L${r1(x(labels.length - 1))} ${r1(y(base))}L${r1(x(0))} ${r1(y(base))}z"/>`;
      marks += `<path class="line" stroke="${colors[k]}" d="${path}"/>`;
      const alone = (i) => (s.values[i - 1] ?? null) === null && (s.values[i + 1] ?? null) === null;
      s.values.forEach((v, i) => { if (v !== null && (labels.length <= 14 || alone(i))) marks += `<circle class="mark" fill="${colors[k]}" cx="${r1(x(i))}" cy="${r1(y(v))}" r="${labels.length <= 14 ? 3.5 : 3}"/>`; });
    });
    if (series.length === 1) {
      // the highest point and the last one say their figure, when they do not stand on each other
      const v = series[0].values;
      const most = v.indexOf(high);
      const last = v.findLastIndex((n) => n !== null);
      for (const i of new Set([last, Math.abs(x(most) - x(last)) > 90 ? most : last])) {
        const figure = chartFigure(v[i], unit);
        const half = figure.length * 3.5;
        // above the point, unless the line comes down to the last one: there it would run through the figure
        const falling = i === last && i > 0 && v[i - 1] !== null && y(v[i]) - y(v[i - 1]) > 6 && y(v[i]) + 18 < y0;
        marks += chartText(Math.min(right - half, Math.max(left + half, x(i))), y(v[i]) + (falling ? 19 : -10), figure, 'middle', 'value');
      }
    }
  } else {
    const wide = Math.min(named ? 44 : 24, (slot * 0.72 - 2 * (series.length - 1)) / series.length);
    const group = wide * series.length + 2 * (series.length - 1);
    labels.forEach((_l, i) => series.forEach((s, k) => {
      const v = s.values[i];
      if (v === null) return;
      const at = x(i) - group / 2 + k * (wide + 2);
      const h = Math.max(v ? 1.5 : 0, Math.abs(y(v) - y(base)));
      marks += chartBar(at, v >= 0 ? y(base) - h : y(base), wide, h, v >= 0 ? 'up' : 'down', colors[k]);
      if (named) marks += chartText(x(i), v >= 0 ? y(v) - 7 : y(v) + 15, chartFigure(v, unit).length * 6.8 < slot ? chartFigure(v, unit) : chartTick(v), 'middle', 'value');
    }));
  }
  labels.forEach((_l, i) => {
    const from = line ? (i ? (x(i - 1) + x(i)) / 2 : 0) : left + slot * i;
    const to = line ? (i < labels.length - 1 ? (x(i) + x(i + 1)) / 2 : CHART_W) : from + slot;
    const across = line
      ? `<line class="cross" x1="${r1(x(i))}" x2="${r1(x(i))}" y1="${y1}" y2="${y0}"/>${series.map((s, k) => (s.values[i] === null ? '' : `<circle class="dot" fill="${colors[k]}" cx="${r1(x(i))}" cy="${r1(y(s.values[i]))}" r="5"/>`)).join('')}`
      : '';
    hits += `<g class="spot"${named ? '' : ` data-tip="${chartTip(spec, i)}"`}>${across}<rect class="hit" x="${r1(from)}" y="0" width="${r1(to - from)}" height="${y0 + 26}"/></g>`;
  });
  return { height: y0 + 30, body: grid + marks + hits };
}

/** Lying bars, for names too long to stand under a bar. */
function chartLying(spec) {
  const { labels, series, unit } = spec;
  const colors = chartColors(spec);
  const thick = series.length === 1 ? 18 : 12;
  const group = thick * series.length + 2 * (series.length - 1);
  const row = group + 14;
  const all = series.flatMap((s) => s.values).filter((v) => v !== null);
  const high = Math.max(0, ...all);
  const low = Math.min(0, ...all);
  const left = Math.min(220, Math.max(...labels.map((l) => l.length)) * 6.8 + 14);
  const room = Math.max(...all.map((v) => chartFigure(v, unit).length)) * 7 + 12;
  const from = left + (low < 0 ? room : 0);
  const x = (v) => from + ((v - low) / ((high - low) || 1)) * (CHART_W - room - from);
  let body = '';
  let hits = '';
  labels.forEach((l, i) => {
    const at = 4 + row * i;
    body += chartText(left - 12, at + row / 2 + 4, chartCut(l, 30), 'end', 'name');
    series.forEach((s, k) => {
      const v = s.values[i];
      if (v === null) return;
      const top = at + 7 + k * (thick + 2);
      const w = Math.max(v ? 1.5 : 0, Math.abs(x(v) - x(0)));
      body += chartBar(v >= 0 ? x(0) : x(0) - w, top, w, thick, v >= 0 ? 'right' : 'left', colors[k]);
      body += chartText(v >= 0 ? x(0) + w + 7 : x(0) - w - 7, top + thick / 2 + 4, chartFigure(v, unit), v >= 0 ? 'start' : 'end', 'value');
    });
    // the pointer's label only where the name was cut or there are several bars: one bar says its figure itself
    hits += `<g class="spot"${series.length > 1 || l.length > 30 ? ` data-tip="${chartTip(spec, i)}"` : ''}><rect class="hit" x="0" y="${at}" width="${CHART_W}" height="${row}"/></g>`;
  });
  const height = row * labels.length + 8;
  return { height, body: `<line class="base" x1="${r1(x(0))}" x2="${r1(x(0))}" y1="4" y2="${height - 4}"/>${body}${hits}` };
}

/** A pie, the largest slice first from the top, with each slice's figure and share beside it. */
function chartPie(spec) {
  let slices = spec.labels.map((label, i) => ({ label, value: spec.series[0].values[i] || 0 })).filter((s) => s.value > 0).sort((a, b) => b.value - a.value);
  if (slices.length > 6) slices = [...slices.slice(0, 5), { label: `Other (${slices.length - 5})`, value: slices.slice(5).reduce((n, s) => n + s.value, 0), other: true }];
  const total = slices.reduce((n, s) => n + s.value, 0);
  const height = Math.max(200, slices.length * 26 + 20);
  const [cx, cy, r] = [112, height / 2, 88];
  let angle = -Math.PI / 2;
  let body = '';
  slices.forEach((s, i) => {
    const color = s.other ? CHART_OTHER : CHART_COLORS[i];
    const turn = (s.value / total) * Math.PI * 2;
    const mid = angle + turn / 2;
    const share = (s.value / total) * 100;
    const percent = `${share < 1 ? '<1' : Math.round(share)}%`;
    let shape;
    if (slices.length === 1) shape = `<circle class="mark" fill="${color}" cx="${cx}" cy="${cy}" r="${r}"/>`;
    else {
      // each slice stands a pixel out from the middle: the glass shows between them
      const out = Math.min(8, 1 / Math.max(0.12, Math.sin(Math.min(turn, Math.PI) / 2)));
      const [ox, oy] = [cx + out * Math.cos(mid), cy + out * Math.sin(mid)];
      const p = (a) => `${r1(ox + (r - out) * Math.cos(a))} ${r1(oy + (r - out) * Math.sin(a))}`;
      shape = `<path class="mark" fill="${color}" d="M${r1(ox)} ${r1(oy)}L${p(angle)}A${r1(r - out)} ${r1(r - out)} 0 ${turn > Math.PI ? 1 : 0} 1 ${p(angle + turn)}z"/>`;
    }
    const y = cy - (slices.length * 26) / 2 + i * 26 + 13;
    body += `<g class="spot slice"${s.label.length > 26 ? ` data-tip="${chartEsc(`${s.label}\n${chartFigure(s.value, spec.unit)}`)}"` : ''}>${shape}<rect class="hit" x="236" y="${r1(y - 13)}" width="${CHART_W - 236}" height="26"/><circle fill="${color}" cx="246" cy="${r1(y)}" r="5"/>${chartText(262, y + 4, chartCut(s.label, 26), 'start', 'name')}${chartText(spec.unit === '%' ? CHART_W - 8 : CHART_W - 60, y + 4, chartFigure(s.value, spec.unit), 'end', 'value')}${spec.unit === '%' ? '' : chartText(CHART_W - 8, y + 4, percent, 'end')}</g>`;
    angle += turn;
  });
  return { height, body };
}

/** The HTML for one ```chart block. done: false while the model is still writing it. */
function chartHtml(text, done = true) {
  if (!done) return '<div class="chart waiting"><span>Drawing the chart</span></div>';
  const spec = chartSpec(text);
  if (!spec) return `<div class="chart failed"><span>This chart could not be drawn. What the model wrote:</span><code>${chartEsc(text.trim().slice(0, 1500))}</code></div>`;
  const slot = (CHART_W - 50) / spec.labels.length;
  const long = Math.max(...spec.labels.map((l) => l.length)) * 6.8 + 8 > slot;
  const lying = spec.type === 'bar' && long && spec.labels.length <= 20;
  const { height, body } = spec.type === 'pie' ? chartPie(spec) : lying ? chartLying(spec) : chartUpright(spec);
  const said = chartEsc(`${spec.type} chart${spec.title ? `, ${spec.title}` : ''}: ${spec.labels.slice(0, 40).map((l, i) => `${l} ${spec.series.map((s) => `${s.name ? `${s.name} ` : ''}${s.values[i] === null ? 'no figure' : chartFigure(s.values[i], spec.unit)}`).join(', ')}`).join('; ')}`);
  const legend = spec.type !== 'pie' && spec.series.length > 1
    ? `<div class="chart-legend">${spec.series.map((s, k) => `<span><svg width="10" height="10" aria-hidden="true"><circle cx="5" cy="5" r="5" fill="${CHART_COLORS[k]}"/></svg>${chartEsc(s.name || `Series ${k + 1}`)}</span>`).join('')}${spec.left ? `<span>and ${spec.left} more not shown</span>` : ''}</div>`
    : '';
  const own = spec.type === 'bar' && spec.series.length === 1 && spec.labels.length <= 8; // each bar says its unit itself
  const scale = spec.type !== 'pie' && spec.unit && !lying && !own ? `<small>${chartEsc(spec.unit)}</small>` : '';
  return `<div class="chart">${spec.title || scale ? `<div class="chart-title">${chartEsc(spec.title)}${scale}</div>` : ''}${legend}<svg class="plot" viewBox="0 0 ${CHART_W} ${Math.round(height)}" role="img" aria-label="${said}">${body}</svg></div>`;
}

// The figures under the pointer, in a small label that stays inside the chart.
if (typeof document !== 'undefined') {
  const tip = document.createElement('div');
  tip.className = 'chart-tip';
  document.addEventListener('pointermove', (e) => {
    const spot = e.target.closest ? e.target.closest('.chart .spot[data-tip]') : null;
    if (!spot) { if (tip.isConnected) tip.remove(); return; }
    const chart = spot.closest('.chart');
    if (tip.parentNode !== chart) chart.append(tip);
    const [head, ...rest] = spot.dataset.tip.split('\n');
    tip.replaceChildren(...[head, ...rest].map((line, i) => { const row = document.createElement(i ? 'div' : 'strong'); row.textContent = line; return row; }));
    const box = chart.getBoundingClientRect();
    const x = e.clientX - box.left;
    const y = e.clientY - box.top;
    tip.style.left = `${x + 14 + tip.offsetWidth > box.width - 6 ? Math.max(6, x - tip.offsetWidth - 14) : x + 14}px`;
    tip.style.top = `${Math.max(6, Math.min(y - 10, box.height - tip.offsetHeight - 6))}px`;
  });
}

if (typeof module !== 'undefined') module.exports = { chartHtml, chartSpec, chartNumber, chartTicks, CHART_COLORS };
