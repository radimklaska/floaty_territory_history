// Stats page: "What about my club?"
import { baseIndex, dateText, growth, rivalries, sinceText, streak } from './stats-data.js';
import { esc, num, signed, plural, key, tip, svg, rect, up, down, yAxis, xTime, line, hits, barWidth, sparkline, swatch } from './stats-draw.js';

const { d3 } = window;
const byName = (a, b) => a.name.localeCompare(b.name);
const table = { sort: 'now', all: false, filter: '' };           // how the visitor left the club table

export const cards = [
  {
    id: 'P1', wide: true, height: 560, uses: ['period', 'club'], title: () => 'Club profile',
    note: () => 'Choose a club. The address of this page then links to its profile.',
    draw(el, { m, w, base, from, label, state, choose }) {
      const c = m.clubs.find((x) => x.id === state.club), days = m.days;
      const best = d3.maxIndex(c.gained), rank = 1 + m.clubs.filter((x) => x.now > c.now).length;
      const tiles = [
        c.now ? [`#${num(rank)}`, `of ${plural(m.clubs.filter((x) => x.now).length, 'club')}`] : ['0', 'No hexagons now'],
        c.now ? [num(c.now), `${c.now === 1 ? 'hexagon' : 'hexagons'}, about ${num(c.km2)} km²`] : null,
        [signed(growth(c, base)), label],
        c.gained[best] ? [num(c.gained[best]), `best day: ${dateText(days[best].date)}`] : null,
        streak(c) > 1 ? [plural(streak(c), 'day'), 'longest claiming streak'] : null,
      ].filter(Boolean);
      const two = w > 700, W = two ? Math.floor((w - 32) / 2) : w, h = 190, x = xTime(m, base, [48, W - 10]);
      const held = d3.scaleLinear(d3.extent(c.held.slice(base)), [h - 24, 10]);
      if (held.domain()[0] === held.domain()[1]) held.domain([Math.max(0, c.now - 1), c.now + 1]);
      held.nice();
      const xd = xTime(m, from, [56, W - 12]), bw = Math.min(12, barWidth(xd.step));
      const daily = d3.scaleLinear([-Math.max(1, d3.max(c.lost.slice(from))), Math.max(1, d3.max(c.gained.slice(from)))], [h - 24, 10]).nice();
      const rivals = rivalries(m, base).filter((p) => p.a === c || p.b === c).slice(0, 5).map((p) => (p.a === c ? [p.b, p.x, p.y] : [p.a, p.y, p.x]));
      el.innerHTML = (state.missing ? `<p class="broken" style="padding:0 0 10px">That club isn't in the data. Showing ${esc(c.name)} instead.</p>` : '')
        + `<div class="row"><select aria-label="Club">${[...m.clubs].sort(byName).map((x) => `<option value="${esc(x.id)}"${x === c ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select>`
        + `${c.now ? `<a href="./#c=${encodeURIComponent(c.id)}">Show on the map</a>` : ''}</div>`
        + `<div class="tiles" style="margin:14px 0 18px">${tiles.map(([b, s]) => `<div><b>${esc(b)}</b><span>${esc(s)}</span></div>`).join('')}</div>`
        + `<div style="display:grid;gap:18px 32px;grid-template-columns:repeat(${two ? 2 : 1},minmax(0,1fr))"><div><div class="key">Hexagons held</div>`
        + svg(W, h, yAxis(held, W, 42, 4) + `<path d="${line(c.held, base, x, held)}" fill="none" stroke="var(--b)" stroke-width="2"/>` + x.axis(h - 4) + hits(m, base, x, h - 20, (d) => `${dateText(days[d].date)}\n${plural(c.held[d], 'hexagon')}`))
        + `</div><div>${key([['var(--b)', 'Gained each day'], ['var(--o)', 'Lost']])}`
        + svg(W, h, yAxis(daily, W, 42, 4, (v) => num(Math.abs(v))) + days.map((_, d) => (d < from ? '' : `<path d="${up(xd(d) - bw / 2, daily(c.gained[d]), bw, daily(0) - daily(c.gained[d]))}" fill="var(--b)"/><path d="${down(xd(d) - bw / 2, daily(0), bw, daily(-c.lost[d]) - daily(0))}" fill="var(--o)"/>`)).join('')
          + xd.axis(h - 4) + hits(m, from, xd, h - 20, (d) => `${dateText(days[d].date)}\nGained ${num(c.gained[d])}, lost ${num(c.lost[d])}`))
        + `</div></div><div style="margin-top:14px">${rivals.length
          ? `<table><thead><tr><th>Main rivals ${esc(label)}</th><th>Took from them</th><th>Lost to them</th></tr></thead><tbody>${rivals.map(([r, took, lost]) => `<tr><td>${swatch(r)}${esc(r.name)}</td><td>${num(took)}</td><td>${num(lost)}</td></tr>`).join('')}</tbody></table>`
          : `<p class="muted">No takeovers with other clubs ${esc(label)}.</p>`}</div>`;
      const select = el.querySelector('select');
      select.onchange = () => { choose(select.value); el.querySelector('select').focus(); };
      return { head: ['Date', 'Held', 'Gained', 'Lost'], rows: days.map((d, i) => [d.date, c.held[i], c.gained[i], c.lost[i]]).slice(from) };
    },
  },
  {
    id: 'P2', wide: true, height: 1000, title: () => 'All clubs at a glance',
    note: () => 'Click a heading to sort, or a club to open its profile.',
    draw(el, { m, w, choose, open }) {
      const base = baseIndex(m.days.map((d) => d.date), 7), small = w < 640, SHOWN = 25, trend = small ? 40 : 110;
      const columns = [
        { id: 'name', label: 'Club' },
        { id: 'now', label: 'Hexagons', value: (c) => c.now, show: num },
        { label: 'Trend' },
        { id: 'week', label: '7 days', value: (c) => growth(c, base), show: signed },
        ...(small ? [] : [
          { id: 'growth', label: sinceText(m, Infinity).replace(/^s/, 'S'), value: (c) => growth(c, 0), show: signed },
          { id: 'taken', label: 'Taken', value: (c) => d3.sum(c.taken), show: num },
          { id: 'streak', label: 'Streak', value: (c) => streak(c), show: (v) => plural(v, 'day') },
        ]),
      ];
      if (!columns.some((c) => c.id === table.sort)) table.sort = 'now';
      el.innerHTML = '<div class="row"><input type="search" aria-label="Filter clubs" placeholder="Filter clubs…" /></div><div class="list"></div>';
      const input = el.querySelector('input'), list = el.querySelector('.list');
      const render = () => {
        const { value } = columns.find((c) => c.id === table.sort), words = table.filter.trim().toLowerCase();
        const found = m.clubs.filter((c) => c.name.toLowerCase().includes(words)).sort((a, b) => (value ? value(b) - value(a) : 0) || byName(a, b));
        const shown = table.all || words ? found : found.slice(0, SHOWN);
        list.innerHTML = !found.length ? '<p class="broken">No club matches.</p>'
          : `<table><thead><tr>${columns.map((c) => (c.id ? `<th${c.id === table.sort ? ` aria-sort="${value ? 'descending' : 'ascending'}"` : ''}><button type="button" data-sort="${c.id}">${esc(c.label)}</button></th>` : `<th>${c.label}</th>`)).join('')}</tr></thead>`
            + `<tbody>${shown.map((c) => `<tr><td><div class="club">${swatch(c)}<button type="button" data-club="${c.i}">${esc(c.name)}</button></div></td>${columns.slice(1).map((col) => `<td>${col.value ? col.show(col.value(c)) : sparkline(c.held, trend, 22)}</td>`).join('')}</tr>`).join('')}</tbody></table>`
            + (shown.length < found.length ? `<button type="button" data-all style="margin-top:12px">Show all ${num(found.length)} clubs</button>` : '');
      };
      input.value = table.filter;
      input.oninput = () => { table.filter = input.value; render(); };
      list.onclick = (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        if (b.dataset.club) { choose(m.clubs[b.dataset.club].id); open('P1'); return; }
        if (b.dataset.sort) table.sort = b.dataset.sort; else table.all = true;
        render();
        if (b.dataset.sort) list.querySelector(`[data-sort="${table.sort}"]`).focus();
      };
      render();
    },
  },
];
