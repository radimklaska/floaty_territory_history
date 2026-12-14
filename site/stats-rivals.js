// Stats page: "Who is fighting whom?" Takeovers only; "lost" in R6 also counts cells
// that became unclaimed.
import { rivalries, dateText } from './stats-data.js';
import { esc, num, plural, cut, fit, key, tip, svg, text, rect, yAxis, xTime, line, hits, BLUES, levels, levelKey, shade, EMPTY } from './stats-draw.js';

const { d3 } = window;
const pairTip = ({ a, b, x, y }) => `${a.name} took ${num(x)}\n${b.name} took ${num(y)}`;
const pairRows = (pairs) => ({ head: ['Club', 'Rival', 'Took', 'Lost'], rows: pairs.map(({ a, b, x, y }) => [a.name, b.name, x, y]) });
// the clubs of the strongest pairs, strongest first, and who took how much from whom
const clubsOf = (pairs, max = Infinity) => [...new Set(pairs.flatMap((p) => [p.a, p.b]))].slice(0, max);
function takenFrom(pairs) {
  const map = new Map();
  for (const { a, b, x, y } of pairs) { map.set(`${a.i},${b.i}`, x); map.set(`${b.i},${a.i}`, y); }
  return (taker, loser) => map.get(`${taker.i},${loser.i}`) ?? 0;
}

export const cards = [
  {
    id: 'R7', wide: true, height: 330, uses: ['period'], title: ({ label }) => `Biggest rivalries ${label}`,
    note: () => 'Each row is one feud, and the longer side is winning. Choose a row to see its tug of war.',
    draw(el, { m, w, base, set, open }) {
      const pairs = rivalries(m, base), top = pairs.slice(0, 10);
      if (!top.length) { el.innerHTML = EMPTY; return undefined; }
      const small = w < 560, mid = w / 2, names = small ? 0 : Math.min(230, w * 0.24), H = small ? 46 : 30, x = d3.scaleLinear([0, d3.max(top, (p) => p.x)], [0, w / 2 - names - 44]);
      el.innerHTML = key([['var(--b)', 'Took more'], ['var(--o)', 'Took less']]) + svg(w, top.length * H, top.map((p, i) => {
        const y = i * H + (small ? 20 : 6), a = fit(p.a.name, small ? mid - 12 : names), b = fit(p.b.name, small ? mid - 12 : names);
        return `<g role="button" tabindex="0" data-pair="${p.key}" aria-label="${esc(`${pairTip(p).replace('\n', ', ')}. Show the tug of war`)}" ${tip(pairTip(p))}>${rect(0, i * H, w, H, 'transparent')}`
          + (small ? text(mid - 8, i * H + 14, a, 'end', 's') + text(mid + 8, i * H + 14, b, 'start', 's') : text(0, y + 14, a, 'start', 's') + text(w, y + 14, b, 'end', 's'))
          + `${rect(mid - 1 - x(p.x), y, x(p.x), 18, 'var(--b)', 3)}${rect(mid + 1, y, x(p.y), 18, 'var(--o)', 3)}${text(mid - 8 - x(p.x), y + 14, num(p.x), 'end', 's')}${text(mid + 8 + x(p.y), y + 14, num(p.y), 'start', 's')}</g>`;
      }).join(''));
      const choose = (e) => { const g = e.target.closest('[data-pair]'); if (g) { set({ duel: g.dataset.pair }); open('R4'); } };
      el.onclick = choose;
      el.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(e); } };
      return pairRows(pairs);
    },
  },
  {
    id: 'R4', height: 290, uses: ['period', 'duel'], title: ({ label }) => `Tug of war ${label}`,
    note: () => 'One rivalry as a line: whoever it leans towards is ahead.',
    draw(el, { m, w, base, from, state, set }) {
      const pairs = rivalries(m, base), top = pairs.slice(0, 12);
      // a chosen pair stays chosen, also when it was quiet in this period
      const pair = state.duel ? pairs.find((p) => p.key === state.duel) ?? rivalries(m, 0).find((p) => p.key === state.duel) : top[0];
      if (!pair) { el.innerHTML = EMPTY; return undefined; }
      if (!top.some((p) => p.key === pair.key)) top.push(pair);
      const { a, b } = pair, per = m.days.map(() => 0);
      for (const [d, loser, taker, n] of m.takeovers) {
        if (d <= base) continue;
        if (taker === a.i && loser === b.i) per[d] += n; else if (taker === b.i && loser === a.i) per[d] -= n;
      }
      const v = [...d3.cumsum(per)], h = 230, most = d3.max(v, Math.abs) || 1, x = xTime(m, base, [44, w - 12]), y = d3.scaleLinear([-most, most], [h - 24, 6]).nice();
      const shape = line(v, base, x, y), area = `${shape}L${x(v.length - 1)},${y(0)}L${x(base)},${y(0)}Z`;
      const half = (id, top0, color) => `<clipPath id="tug-${id}">${rect(0, top0, w, id === 'a' ? y(0) : h, '#000')}</clipPath><g clip-path="url(#tug-${id})"><path d="${area}" fill="${color}" opacity=".18"/><path d="${shape}" fill="none" stroke="${color}" stroke-width="2"/></g>`;
      el.innerHTML = `<div class="row"><select aria-label="Rivalry">${top.map((p) => `<option value="${p.key}"${p.key === pair.key ? ' selected' : ''}>${esc(`${p.a.name} vs ${p.b.name}`)}</option>`).join('')}</select></div>`
        + svg(w, h, yAxis(y, w, 38, 4, (n) => num(Math.abs(n))) + half('a', 0, 'var(--b)') + half('b', y(0), 'var(--o)')
          + `<line x1="38" x2="${w}" y1="${y(0)}" y2="${y(0)}" stroke="#6b778a"/>${text(46, 18, `${cut(a.name, 26)} ahead`, 'start', 's')}${text(46, h - 32, `${cut(b.name, 26)} ahead`, 'start', 's')}`
          + x.axis(h - 4) + hits(m, base, x, h - 20, (d) => `${dateText(m.days[d].date)}\n${v[d] ? `${(v[d] > 0 ? a : b).name} ahead by ${num(Math.abs(v[d]))}` : 'Level'}`));
      const select = el.querySelector('select');
      select.onchange = () => { set({ duel: select.value }); el.querySelector('select').focus(); };
      return { head: ['Date', `${a.name} ahead by`], rows: m.days.map((d, i) => [d.date, v[i]]).slice(from) };
    },
  },
  {
    id: 'R6', height: 340, uses: ['period'], title: ({ label }) => `Attackers and defenders ${label}`,
    note: () => 'Hexagons taken from other clubs against hexagons lost, including the few that just became unclaimed.',
    draw(el, { m, w, from }) {
      const all = m.clubs.map((c) => ({ c, taken: d3.sum(c.taken.slice(from)), lost: d3.sum(c.lost.slice(from)) })).filter((r) => r.taken + r.lost).sort((p, q) => q.taken + q.lost - p.taken - p.lost);
      const top = all.slice(0, 12);
      if (!top.length) { el.innerHTML = EMPTY; return undefined; }
      const H = 25, left = Math.min(170, w * 0.36), mid = left + (w - left) / 2, x = d3.scaleLinear([0, d3.max(top, (r) => Math.max(r.taken, r.lost))], [0, (w - left) / 2 - 38]);
      el.innerHTML = key([['var(--o)', 'Lost'], ['var(--b)', 'Taken']]) + svg(w, top.length * H, top.map(({ c, taken, lost }, i) => `<g ${tip(`${c.name}\nTook ${num(taken)}, lost ${num(lost)}`)}>${rect(0, i * H, w, H, 'transparent')}${text(0, i * H + 17, fit(c.name, left - 6), 'start', 's')}`
        + `${rect(mid - 1 - x(lost), i * H + 4, x(lost), 17, 'var(--o)', 3)}${rect(mid + 1, i * H + 4, x(taken), 17, 'var(--b)', 3)}${text(mid - 7 - x(lost), i * H + 17, num(lost), 'end', 's')}${text(mid + 7 + x(taken), i * H + 17, num(taken), 'start', 's')}</g>`).join(''));
      return { head: ['Club', 'Taken', 'Lost'], rows: all.map(({ c, taken, lost }) => [c.name, taken, lost]) };
    },
  },
  {
    id: 'R1', height: 480, uses: ['period'], title: ({ label }) => `Who takes from whom ${label}`,
    note: () => 'Read across: the club on the left took that many from the club on top. Mostly empty when clubs fight just their neighbours.',
    draw(el, { m, w, base }) {
      const pairs = rivalries(m, base), clubs = clubsOf(pairs.slice(0, 9), 14), took = takenFrom(pairs);
      if (!clubs.length) { el.innerHTML = EMPTY; return undefined; }
      const left = Math.min(170, w * 0.36), s = (w - left) / clubs.length, H = Math.min(30, Math.max(20, s)), T = 112;
      const limits = levels(clubs.flatMap((a) => clubs.map((b) => took(a, b))));
      el.innerHTML = levelKey(limits) + svg(w, T + clubs.length * H, clubs.map((c, i) => `<text transform="translate(${left + i * s + s / 2 + 4},${T - 6}) rotate(-90)">${esc(cut(c.name, 15))}</text>${text(0, T + i * H + H / 2 + 4, fit(c.name, left - 6), 'start', 's')}`).join('')
        + clubs.flatMap((a, i) => clubs.map((b, k) => {
          if (a === b) return rect(left + k * s, T + i * H, s - 2, H - 2, '#11151b', 2);
          const v = took(a, b), fill = shade(v, limits);
          return rect(left + k * s, T + i * H, s - 2, H - 2, fill, 2, tip(`${a.name} took ${num(v)}\nfrom ${b.name}`))
            + (v && s > 27 ? `<text x="${left + k * s + s / 2 - 1}" y="${T + i * H + H / 2 + 3}" text-anchor="middle" pointer-events="none" style="fill:${fill === BLUES[4] ? '#0b0b0b' : '#fff'}">${num(v)}</text>` : '');
        })).join(''));
      return { head: ['Club', 'Took from', 'Hexagons'], rows: clubs.flatMap((a) => clubs.map((b) => [a.name, b.name, took(a, b)])).filter((r) => r[2]).sort((p, q) => q[2] - p[2]) };
    },
  },
  {
    id: 'R2', height: 420, uses: ['period'], title: ({ label }) => `Flow of hexagons between clubs ${label}`,
    note: () => 'The six biggest rivalries. Each ribbon is what one club took from another, and the biggest rivalry is in colour.',
    draw(el, { m, w, base }) {
      const pairs = rivalries(m, base).slice(0, 6), clubs = clubsOf(pairs), took = takenFrom(pairs);
      if (!clubs.length) { el.innerHTML = EMPTY; return undefined; }
      const h = Math.min(w, 420), r = h / 2 - (w < 480 ? 84 : 60), letters = Math.max(6, Math.floor((w / 2 - r - 18) / 7.4));
      const chords = d3.chordDirected().padAngle(0.05).sortSubgroups(d3.descending)(clubs.map((a) => clubs.map((b) => (a === b ? 0 : took(a, b)))));
      const color = (i) => ['var(--b)', 'var(--o)'][i] ?? '#5d6a7d', ribbon = d3.ribbon().radius(r - 3), arc = d3.arc().innerRadius(r).outerRadius(r + 8);
      el.innerHTML = svg(w, h, `<g transform="translate(${w / 2},${h / 2})">` + chords.map((c) => `<path d="${ribbon(c)}" fill="${color(c.source.index)}" fill-opacity="${c.source.index < 2 ? 0.75 : 0.4}" stroke="var(--panel)" ${tip(`${clubs[c.source.index].name} took ${num(c.source.value)}\nfrom ${clubs[c.target.index].name}`)}/>`).join('')
        + chords.groups.map((g) => {
          const angle = (g.startAngle + g.endAngle) / 2, tx = Math.sin(angle) * (r + 14), ty = -Math.cos(angle) * (r + 14);
          return `<path d="${arc(g)}" fill="${color(g.index)}"/>${text(tx, ty + 4, cut(clubs[g.index].name, letters), Math.abs(tx) < 14 ? 'middle' : tx > 0 ? 'start' : 'end', 's')}`;
        }).join('') + '</g>');
      return pairRows(pairs);
    },
  },
  {
    id: 'R5', wide: true, height: 430, uses: ['period'], title: ({ label }) => `Map of rivalries ${label}`,
    note: () => 'The 25 biggest rivalries, with thicker lines for fiercer fights. Clubs that end up connected share a local scene.',
    draw(el, { m, w, base }) {
      const pairs = rivalries(m, base).slice(0, 25), clubs = clubsOf(pairs);
      if (!clubs.length) { el.innerHTML = EMPTY; return undefined; }
      const small = w < 600, h = small ? 560 : 430, side = small ? 40 : 80, total = (p) => p.x + p.y;
      const nodes = clubs.map((club, i) => ({ club, x: w / 2 + Math.cos(i * 2.4) * w / 4, y: h / 2 + Math.sin(i * 2.4) * h / 4, size: d3.sum(pairs, (p) => (p.a === club || p.b === club ? total(p) : 0)) }));
      const links = pairs.map((p) => ({ p, source: clubs.indexOf(p.a), target: clubs.indexOf(p.b) }));
      const sim = d3.forceSimulation(nodes).force('link', d3.forceLink(links).distance(small ? 50 : 85)).force('charge', d3.forceManyBody().strength(small ? -110 : -260))
        .force('collide', d3.forceCollide(small ? 34 : 62)).force('x', d3.forceX(w / 2).strength(small ? 0.12 : 0.045)).force('y', d3.forceY(h / 2).strength(small ? 0.05 : 0.11)).stop();
      for (let i = 0; i < 300; i++) {
        sim.tick();
        for (const n of nodes) { n.x = Math.max(side, Math.min(w - side, n.x)); n.y = Math.max(12, Math.min(h - 24, n.y)); }
      }
      const widest = d3.scaleSqrt([0, d3.max(pairs, total)], [1, 12]), radius = d3.scaleSqrt([0, d3.max(nodes, (n) => n.size)], [4, 11]);
      el.innerHTML = svg(w, h, links.map(({ p, source, target }) => `<line x1="${source.x}" y1="${source.y}" x2="${target.x}" y2="${target.y}" stroke="var(--o)" stroke-opacity=".65" stroke-width="${widest(total(p))}" ${tip(pairTip(p))}/>`).join('')
        + nodes.map(({ club, x, y, size }) => `<circle cx="${x}" cy="${y}" r="${radius(size)}" fill="var(--fg)" stroke="var(--panel)" stroke-width="2" ${tip(`${club.name}\n${plural(size, 'hexagon')} changed hands`)}/>`
          + `<text x="${x}" y="${y + radius(size) + 13}" text-anchor="middle" class="s" style="paint-order:stroke;stroke:var(--panel);stroke-width:4px">${esc(cut(club.name, small ? 11 : 20))}</text>`).join(''));
      return pairRows(pairs);
    },
  },
];
