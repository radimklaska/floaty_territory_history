// Stats page: "Which hexagons matter most?"
import { baseIndex, dateText, sinceText } from './stats-data.js';
import { num, fit, tip, svg, text, rect, yAxis, xTime } from './stats-draw.js';

const { d3 } = window;
const COLORS = ['var(--b)', 'var(--o)', 'var(--a)'], MORE = '#8a94a3';
const percent = (v) => `${Math.round(v * 100)}%`;

export const cards = [
  {
    id: 'H1', wide: true, height: 420, title: ({ m }) => `The most fought-over hexagons ${sinceText(m, 90)}`,
    note: () => 'Each row is one hexagon, and each change of colour is a change of owner. Its coordinates open it on the map.',
    draw(el, { m, w }) {
      if (!m.hexes.length) { el.innerHTML = '<p class="broken">No hexagon changed owner in this period.</p>'; return undefined; }
      const small = w < 560, left = small ? 112 : 160, last = m.days.length - 1, x = xTime(m, baseIndex(m.days.map((d) => d.date), 90), [left, w - 34]);
      const groups = new Map();                                  // hexagons with the same owners, under those clubs' names
      for (const hex of m.hexes) {
        const clubs = [...new Set(hex.o.map((o) => o[1]).filter((i) => i >= 0))], id = [...clubs].sort().join();
        if (!groups.has(id)) groups.set(id, { clubs, hexes: [] });
        groups.get(id).hexes.push(hex);
      }
      let y = 0, body = '';
      for (const { clubs, hexes } of groups.values()) {
        const room = small ? w : Math.min(260, w / clubs.length);
        clubs.forEach((i, k) => {
          const px = small ? 0 : k * room;
          body += rect(px, y + 5, 11, 11, COLORS[k] ?? MORE, 3) + text(px + 17, y + 15, fit(m.clubs[i].name, room - 24), 'start', 'hd');
          if (small) y += 19;
        });
        y += small ? 4 : 25;
        for (const { at, changes, o } of hexes) {
          const [lat, lng] = at.map((v) => v.toFixed(4));
          body += `<a href="./#m=13/${lat}/${lng}" aria-label="Hexagon at ${lat}, ${lng} on the map">${text(0, y + 15, at.map((v) => v.toFixed(small ? 2 : 3)).join(', '))}</a>`
            + o.map(([d, i], k) => {
              const end = o[k + 1]?.[0] ?? last;
              return rect(x(d), y + 2, Math.max(1, x(end) - x(d) - 1.5), 17, i < 0 ? '#222b38' : COLORS[clubs.indexOf(i)] ?? MORE, 2,
                tip(`${i < 0 ? 'Unclaimed' : m.clubs[i].name}\n${dateText(m.days[d].date)} to ${o[k + 1] ? dateText(m.days[end].date) : 'now'}`));
            }).join('') + text(w, y + 15, `${num(changes)}×`, 'end', 's');
          y += 23;
        }
        y += 14;
      }
      el.innerHTML = svg(w, y + 8, body + x.axis(y + 2));
      return { head: ['Hexagon', 'Clubs', 'Changes of owner'], rows: m.hexes.map((h) => [h.at.join(', '), [...new Set(h.o.map((o) => o[1]).filter((i) => i >= 0))].map((i) => m.clubs[i].name).join(', '), h.changes]) };
    },
  },
  {
    id: 'H3', wide: true, height: 260, title: () => 'How long does a captured hexagon last?',
    note({ m }) {
      const { curve, ended, back } = m.survival;
      return `After a week ${percent(curve[7])} are still held.` + (ended ? ` Of the ${num(ended)} captures that ended, ${num(back)} went straight back to the club that had just lost the hexagon.` : '');
    },
    draw(el, { m, w }) {
      const v = m.survival.curve, h = 250, x = d3.scaleLinear([0, v.length - 1], [44, w - 14]), y = d3.scaleLinear([0, 100], [h - 40, 10]), at = (p) => y(100 * p);
      const steps = `M${x(0)},${at(1)}` + v.slice(1).map((p, i) => `H${x(i + 1)}V${at(p)}`).join(''), slot = x(1) - x(0);
      el.innerHTML = svg(w, h, yAxis(y, w, 40, 4, (t) => `${t}%`) + `<path d="${steps}V${y(0)}H${x(0)}Z" fill="var(--o)" opacity=".1"/><path d="${steps}" fill="none" stroke="var(--o)" stroke-width="2"/>`
        + [7, 14, 28].map((d) => `<circle cx="${x(d)}" cy="${at(v[d])}" r="4" fill="var(--o)"/>${text(x(d), at(v[d]) - 10, percent(v[d]), 'middle', 's')}`).join('')
        + d3.range(0, v.length, 7).map((d) => text(x(d), h - 22, d, 'middle')).join('') + text(w, h - 4, 'Days after the takeover', 'end')
        + v.map((p, d) => rect(x(d) - slot / 2, 0, slot, h - 40, 'transparent', 0, tip(`Day ${d}\n${percent(p)} still held`))).join(''));
      return { head: ['Days', 'Still held'], rows: v.map((p, d) => [d, percent(p)]) };
    },
  },
];
