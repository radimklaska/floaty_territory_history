// Drawing helpers of the stats page: small functions that return SVG or HTML strings.
// Everything that comes from the data (club names, colours) goes through esc() or
// safeColor() here, so the graphs themselves never build markup from a raw name.
import { dateText, safeColor } from './stats-data.js';

const { d3 } = window;

export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const num = (n) => Math.round(n).toLocaleString('en-US');
export const signed = (n) => (n > 0 ? '+' : n < 0 ? '−' : '') + num(Math.abs(n));
export const plural = (n, one, many = one + 's') => `${num(n)} ${n === 1 ? one : many}`;
export const cut = (s, n) => { const a = [...s]; return a.length > n ? a.slice(0, Math.max(1, n - 1)).join('').trimEnd() + '…' : s; };
export const fit = (name, px) => cut(name, Math.floor(px / 7.4));          // 12px text, about 7.4px a letter

export const swatch = (club) => `<i class="sw" style="background:${safeColor(club.color)}"></i>`;
export const key = (items) => `<div class="key">${items.map(([color, label]) => `<span><i class="sw" style="background:${color}"></i>${esc(label)}</span>`).join('')}</div>`;
export const tip = (s) => `data-tip="${esc(s)}"`;
export const svg = (w, h, body) => `<svg viewBox="0 0 ${w} ${h}" height="${h}">${body}</svg>`;
export const text = (x, y, s, anchor = 'start', cls = '') => `<text x="${x}" y="${y}" text-anchor="${anchor}" class="${cls}">${esc(s)}</text>`;
export const rect = (x, y, w, h, fill, rx = 0, more = '') => `<rect x="${x}" y="${y}" width="${Math.max(0, w)}" height="${Math.max(0, h)}" rx="${rx}" fill="${fill}" ${more}/>`;
export const EMPTY = '<p class="broken">No takeovers in this period.</p>';

const ruler = document.createElement('canvas').getContext('2d');
ruler.font = '12px system-ui,sans-serif';
export const textWidth = (s) => ruler.measureText(s).width;

// columns growing up or down from a baseline, rounded at the far end
export const up = (x, y, w, h) => { const r = Math.min(4, h, w / 2); return h > 0 ? `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z` : ''; };
export const down = (x, y, w, h) => { const r = Math.min(4, h, w / 2); return h > 0 ? `M${x},${y}V${y + h - r}Q${x},${y + h} ${x + r},${y + h}H${x + w - r}Q${x + w},${y + h} ${x + w},${y + h - r}V${y}Z` : ''; };

// Everything here is counted in whole hexagons, clubs or percent: a tick at 4.5 would be labelled 5.
export const yAxis = (y, w, left, n = 4, format = num) => y.ticks(n).filter(Number.isInteger).map((t) => `<line x1="${left}" x2="${w}" y1="${y(t)}" y2="${y(t)}" stroke="var(--line)"/>` + text(left - 6, y(t) + 4, format(t), 'end', 'ax')).join('');

// x for a day index, placed by its date, so a missing snapshot leaves a gap.
// x.step is the width of one day, x.axis(y) the date labels.
export function xTime(model, from, [x0, x1]) {
  const time = (d) => Date.parse(model.days[d].date) / 864e5;
  const first = time(from), span = Math.max(1, time(model.days.length - 1) - first);
  const at = (t) => x0 + (t - first) / span * (x1 - x0);
  const x = (d) => at(time(d));
  x.step = (x1 - x0) / span;
  x.date = (date) => at(Date.parse(date) / 864e5);
  x.axis = (y) => {
    const every = [1, 2, 7, 14, 28, 56, 91, 182, 364, 728].find((n) => n * x.step >= 64) ?? 1456;
    let out = '';
    for (let t = 0; t <= span && (t === 0 || t * x.step < x1 - x0 - 14); t += every) {
      out += text(at(first + t), y, dateText(new Date((first + t) * 864e5).toISOString().slice(0, 10)), t ? 'middle' : 'start');
    }
    return out;
  };
  return x;
}
export const line = (values, from, x, y) => 'M' + values.slice(from).map((v, k) => `${x(from + k).toFixed(1)},${y(v).toFixed(1)}`).join('L');
// invisible full-height targets, one per day, for the tooltips
export const hits = (model, from, x, h, label) => model.days.slice(from).map((_, k) => rect(x(from + k) - x.step / 2, 0, x.step, h, 'transparent', 0, tip(label(from + k)))).join('');
export const barWidth = (step) => (step > 4 ? Math.min(24, step - 2) : step * 0.8);

// one column per day
export function columns(model, from, w, h, values, label, color) {
  const x = xTime(model, from, [56, w - 12]), bw = barWidth(x.step);
  const y = d3.scaleLinear([0, d3.max(values.slice(from)) || 1], [h - 24, 8]).nice();
  return svg(w, h, yAxis(y, w, 40) + values.map((v, d) => (d < from ? '' : `<path d="${up(x(d) - bw / 2, y(v), bw, y(0) - y(v))}" fill="${color}"/>`)).join('')
    + x.axis(h - 4) + hits(model, from, x, h - 20, label));
}

// ranked horizontal bars: rows of { name, value, tip, club? }
export function bars(w, rows) {
  const H = 26, left = Math.min(190, w * 0.4), x = d3.scaleLinear([0, d3.max(rows, (r) => r.value) || 1], [0, w - left - 62]);
  return svg(w, rows.length * H, rows.map((r, i) => {
    const y = i * H, b = Math.max(4, x(r.value)), pad = r.club ? 16 : 0;
    return `<g ${tip(r.tip)}>${rect(0, y, w, H, 'transparent')}${r.club ? rect(0, y + 8, 10, 10, safeColor(r.club.color), 2) : ''}${text(pad, y + 18, fit(r.name, left - pad - 6), 'start', 's')}`
      + `<path d="M${left},${y + 4}h${b - 4}q4,0 4,4v10q0,4 -4,4h${4 - b}Z" fill="var(--b)"/>${text(left + b + 7, y + 18, num(r.value), 'start', 's')}</g>`;
  }).join(''));
}

// a whole club history as a small line
export function sparkline(values, w, h) {
  const [lo, hi] = d3.extent(values), x = d3.scaleLinear([0, Math.max(1, values.length - 1)], [1, w - 1]);
  const y = d3.scaleLinear(lo === hi ? [lo - 1, hi + 1] : [lo, hi], [h - 2, 2]);
  return `<svg viewBox="0 0 ${w} ${h}" style="width:${w}px;height:${h}px;margin-left:auto" aria-hidden="true"><path d="M${values.map((v, d) => `${x(d).toFixed(1)},${y(v).toFixed(1)}`).join('L')}" fill="none" stroke="var(--b)" stroke-width="2" stroke-linejoin="round"/></svg>`;
}

// Heatmap shades, from "nothing" to the most. levels() picks three round limits from the
// data itself, so a quiet month still shows its better days.
export const BLUES = ['#222b38', '#173f6b', '#1b5ca6', '#338ced', '#84b9f3'];
export function levels(values) {
  const sorted = values.filter((v) => v > 0).sort(d3.ascending);
  const round = (v) => (v < 20 ? Math.round(v) : v < 100 ? Math.round(v / 5) * 5 : Math.round(v / 10) * 10);
  const out = [];
  for (const q of [0.3, 0.6, 0.85]) out.push(Math.max((out.at(-1) ?? 1) + 1, round(d3.quantile(sorted, q) ?? 0)));
  return out;
}
export const shade = (v, limits) => BLUES[v > 0 ? 1 + limits.filter((l) => v >= l).length : 0];
export const levelKey = (limits, none = 'None') => key([[BLUES[0], none], [BLUES[1], limits[0] === 2 ? '1' : `1–${num(limits[0] - 1)}`],
  ...limits.slice(0, -1).map((l, i) => [BLUES[i + 2], limits[i + 1] - 1 === l ? num(l) : `${num(l)}–${num(limits[i + 1] - 1)}`]), [BLUES[4], `${num(limits.at(-1))} or more`]]);

export function table(head, rows) {
  const cell = (v) => (typeof v === 'number' ? v.toLocaleString('en-US') : esc(v));
  return `<table><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((v) => `<td>${cell(v)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
}

// one tooltip for everything with data-tip: follows the mouse, or stays where you tap
export function initTooltip(el) {
  const show = (e) => {
    const t = e.target.closest?.('[data-tip]');
    el.hidden = !t;
    if (!t) return;
    el.textContent = t.dataset.tip;
    const r = el.getBoundingClientRect(), above = e.clientY - r.height - 12;
    el.style.left = Math.max(6, Math.min(innerWidth - r.width - 6, e.clientX + 14)) + 'px';
    el.style.top = (above < 4 ? e.clientY + 18 : above) + 'px';
  };
  document.addEventListener('pointermove', show);
  document.addEventListener('pointerdown', show);
  document.addEventListener('scroll', () => { el.hidden = true; }, { passive: true });
}
