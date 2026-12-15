// Stats page: "Who is winning?"
import { growth, streak, baseIndex, dateText, safeColor } from './stats-data.js';
import { esc, num, signed, plural, cut, fit, key, tip, svg, text, rect, up, yAxis, xTime, line, bars, swatch, levelKey, shade } from './stats-draw.js';

const { d3 } = window;
const FADED = '#566274';                                        // lines that are context, not the point
const COLORS = ['var(--b)', 'var(--o)', 'var(--a)'];
const holding = (m) => m.clubs.filter((c) => c.now).sort((a, b) => b.now - a.now);
const byGrowth = (m, base) => [...m.clubs].sort((a, b) => growth(b, base) - growth(a, base));
const change = (c, base, label) => `${c.name}\n${signed(growth(c, base))} ${label}`;

// each club's gain since `base`, day by day, and one y scale that fits them all
const curve = (c, base) => c.held.map((v) => v - c.held[base]);
const gainScale = (clubs, base, range) => {
  const v = clubs.flatMap((c) => curve(c, base).slice(base));
  return d3.scaleLinear([Math.min(0, d3.min(v)), Math.max(1, d3.max(v))], range);
};

export const cards = [
  {
    id: 'C1', wide: true, height: 312, title: () => 'Biggest clubs today',
    draw(el, { m, w }) {
      const top = holding(m).slice(0, 12);
      el.innerHTML = bars(w, top.map((club) => ({ club, name: club.name, value: club.now, tip: `${club.name}\n${plural(club.now, 'hexagon')}, about ${num(club.km2)} km²` })));
      return { head: ['Club', 'Hexagons'], rows: holding(m).map((c) => [c.name, c.now]) };
    },
  },
  {
    id: 'C3', wide: true, height: 430, uses: ['period'], title: ({ label }) => `The race: hexagons gained ${label}`,
    note: () => 'Press play, or drag the slider.',
    draw(el, { m, w, base, from }) {
      const last = m.days.length - 1, left = w < 560 ? 112 : 160, ROW = 36, PLACES = 10;
      const gain = (c, d) => c.held[d] - c.held[base];
      const leaders = (d) => [...m.clubs].sort((a, b) => gain(b, d) - gain(a, d)).slice(0, PLACES);
      const all = [...new Set(d3.range(from, last + 1).flatMap(leaders))];
      clearInterval(el.timer);
      el.innerHTML = `<div class="row"><button type="button" class="go">Play</button><input type="range" min="${from}" max="${last}" aria-label="Day" /><strong></strong></div>`
        + `<div class="race" style="height:${PLACES * ROW}px">${all.map((c) => `<div data-club="${c.i}"><span style="width:${left - 8}px">${swatch(c)}${esc(c.name)}</span><i class="bar" style="left:${left}px"></i><em></em></div>`).join('')}</div>`;
      const button = el.querySelector('button'), slider = el.querySelector('input'), rows = [...el.querySelectorAll('.race > div')];
      const go = (d) => {
        const order = leaders(d), max = Math.max(1, gain(order[0], d));
        slider.value = d;
        slider.setAttribute('aria-valuetext', dateText(m.days[d].date));
        el.querySelector('strong').textContent = dateText(m.days[d].date);
        for (const row of rows) {
          const club = m.clubs[row.dataset.club], place = order.indexOf(club), v = gain(club, d);
          const width = Math.max(2, v / max * (w - left - 64));
          row.dataset.place = place;
          row.style.transform = `translateY(${(place < 0 ? PLACES : place) * ROW}px)`;
          row.style.opacity = place < 0 ? 0 : 1;
          row.querySelector('.bar').style.width = `${width}px`;
          row.querySelector('em').style.left = `${left + width + 8}px`;
          row.querySelector('em').textContent = signed(v);
        }
      };
      const stop = (label) => { clearInterval(el.timer); el.timer = null; button.textContent = label; };
      slider.oninput = () => { stop('Play'); go(+slider.value); };
      button.onclick = () => {
        if (el.timer) return stop('Play');
        if (+slider.value >= last) go(from);
        button.textContent = 'Pause';
        el.timer = setInterval(() => (+slider.value >= last ? stop('Play again') : go(+slider.value + 1)), Math.max(60, Math.min(260, 18000 / (last - from + 1))));
      };
      el.timer = null;
      go(last);
      return { head: ['Club', 'Gained'], rows: byGrowth(m, base).slice(0, 50).map((c) => [c.name, growth(c, base)]) };
    },
  },
  {
    id: 'C4', height: 250, uses: ['period'], title: ({ label }) => `Growth ${label}`,
    note: () => 'The three fastest growers, with the next 17 in grey.',
    draw(el, { m, w, base, label }) {
      const h = 250, right = Math.min(130, w * 0.3), clubs = byGrowth(m, base).slice(0, 20), x = xTime(m, base, [44, w - right]);
      const y = gainScale(clubs, base, [h - 24, 12]).nice();
      // the end labels keep 14px apart
      const ends = clubs.slice(0, 3).map((c) => y(growth(c, base)));
      for (let i = 1; i < ends.length; i++) ends[i] = Math.max(ends[i], ends[i - 1] + 14);
      el.innerHTML = svg(w, h, yAxis(y, w - right, 40) + [...clubs].reverse().map((c) => {
        const k = clubs.indexOf(c), d = line(curve(c, base), base, x, y);
        return `<path d="${d}" fill="none" stroke="${COLORS[k] ?? FADED}" stroke-width="${k > 2 ? 1.2 : 2}"/><path d="${d}" fill="none" stroke="transparent" stroke-width="10" ${tip(change(c, base, label))}/>`;
      }).join('') + clubs.slice(0, 3).map((c, k) => `<circle cx="${x(m.days.length - 1)}" cy="${y(growth(c, base))}" r="4" fill="${COLORS[k]}"/>${text(x(m.days.length - 1) + 9, ends[k] + 4, fit(c.name, right - 9), 'start', 's')}`).join('') + x.axis(h - 4));
      return { head: ['Club', 'Change'], rows: byGrowth(m, base).filter((c) => growth(c, base)).map((c) => [c.name, growth(c, base)]) };
    },
  },
  {
    id: 'C5', height: 250, uses: ['period'], title: ({ label }) => `Twelve growth curves ${label}`,
    note: () => 'The same scale in every box, so steady riders and one-weekend wonders compare.',
    draw(el, { m, w, base, label }) {
      const clubs = byGrowth(m, base).slice(0, 12), n = w < 420 ? 3 : 4, s = w / n, h = 74;
      const x = xTime(m, base, [0, s - 14]), y = gainScale(clubs, base, [h - 8, 24]);
      el.innerHTML = svg(w, Math.ceil(clubs.length / n) * (h + 6), clubs.map((c, i) => {
        const d = line(curve(c, base), base, x, y);
        return `<g transform="translate(${i % n * s},${Math.floor(i / n) * (h + 6)})" ${tip(change(c, base, label))}>${rect(0, 0, s, h, 'transparent')}${text(0, 13, fit(c.name, s - 12), 'start', 's')}`
          + `<path d="${d}L${s - 14},${y(0)}L0,${y(0)}Z" fill="var(--b)" opacity=".13"/><path d="${d}" fill="none" stroke="var(--b)" stroke-width="2"/></g>`;
      }).join(''));
      return { head: ['Club', 'Change'], rows: clubs.map((c) => [c.name, growth(c, base)]) };
    },
  },
  {
    id: 'C6', height: 270, uses: ['period'], title: () => 'Size against growth',
    note({ m, base, label }) {
      const c = d3.greatest(m.clubs.filter((x) => x.held[base] >= 50), (x) => growth(x, base) / x.held[base]);
      return 'Finds small clubs that punch above their weight.' + (c && growth(c, base) > 0 ? ` ${c.name} grew the most for its size: from ${num(c.held[base])} to ${num(c.now)} ${label}.` : '');
    },
    draw(el, { m, w, base, label }) {
      const h = 270, clubs = byGrowth(m, base).filter((c) => growth(c, base) > 0);
      const tens = (max) => d3.range(0, Math.ceil(Math.log10(Math.max(10, max))) + 1).map((k) => 10 ** k);
      const x = d3.scaleLog([1, Math.max(10, d3.max(clubs, (c) => c.now) ?? 1) * 1.3], [44, w - 10]), y = d3.scaleLog([1, Math.max(10, clubs[0] ? growth(clubs[0], base) : 1) * 1.3], [h - 40, 14]);
      const inside = (scale, v) => v <= scale.domain()[1];
      el.innerHTML = svg(w, h, tens(y.domain()[1]).filter((t) => inside(y, t)).map((t) => `<line x1="44" x2="${w}" y1="${y(t)}" y2="${y(t)}" stroke="var(--line)"/>${text(38, y(t) + 4, num(t), 'end')}`).join('')
        + tens(x.domain()[1]).filter((t) => inside(x, t)).map((t) => text(x(t), h - 22, num(t), 'middle')).join('')
        + text(w, h - 4, 'Hexagons held now (each step is 10×)', 'end') + text(0, 8, 'Gained')
        + clubs.map((c) => `<circle cx="${x(c.now)}" cy="${y(growth(c, base))}" r="4.5" fill="var(--b)" fill-opacity=".75" stroke="var(--panel)"/><circle cx="${x(c.now)}" cy="${y(growth(c, base))}" r="10" fill="transparent" ${tip(`${c.name}\n${num(c.now)} held, ${signed(growth(c, base))} ${label}`)}/>`).join('')
        + clubs.slice(0, 2).map((c) => (x(c.now) > 150 ? text(x(c.now) - 9, y(growth(c, base)) + 4, cut(c.name, 18), 'end', 's') : text(x(c.now) + 9, y(growth(c, base)) + 4, cut(c.name, 18), 'start', 's'))).join(''));
      return { head: ['Club', 'Now', 'Change'], rows: clubs.map((c) => [c.name, c.now, growth(c, base)]) };
    },
  },
  {
    id: 'C7', height: 330, title: () => 'Movers of the last 7 days',
    draw(el, { m, w }) {
      const base = baseIndex(m.days.map((d) => d.date), 7), all = byGrowth(m, base).map((club) => ({ club, v: growth(club, base) })).filter((r) => r.v);
      const rows = [...all.filter((r) => r.v > 0).slice(0, 8), ...all.filter((r) => r.v < 0).slice(-5)];
      if (!rows.length) { el.innerHTML = '<p class="broken">No changes in the last 7 days.</p>'; return undefined; }
      const H = 25, left = Math.min(180, w * 0.4), low = Math.min(0, d3.min(rows, (r) => r.v)), x = d3.scaleLinear([low, Math.max(0, d3.max(rows, (r) => r.v))], [left + (low ? 40 : 0), w - 46]);
      el.innerHTML = svg(w, rows.length * H, rows.map(({ club, v }, i) => {
        const a = x(0), b = x(v);
        return `<g ${tip(`${club.name}\n${signed(v)} in 7 days`)}>${rect(0, i * H, w, H, 'transparent')}${text(0, i * H + 17, fit(club.name, left - 6), 'start', 's')}`
          + `${rect(Math.min(a, b), i * H + 4, Math.max(2, Math.abs(b - a)), 17, v < 0 ? '#eb6263' : 'var(--b)', 3)}${text(v < 0 ? b - 6 : b + 6, i * H + 17, signed(v), v < 0 ? 'end' : 'start', 's')}</g>`;
      }).join(''));
      return { head: ['Club', '7 days'], rows: all.map(({ club, v }) => [club.name, v]) };
    },
  },
  {
    id: 'C8', wide: true, height: 420, uses: ['period'], title: () => 'The world split between clubs',
    note({ m, label }) {
      const clubs = holding(m), share = d3.sum(clubs.slice(0, 10), (c) => c.now) / d3.sum(clubs, (c) => c.now);
      return `Box size is territory, and a brighter box grew faster ${label}. The ten biggest clubs hold ${Math.round(share * 100)}% of everything.`;
    },
    draw(el, { m, w, base, label }) {
      const clubs = holding(m), shown = clubs.slice(0, w < 500 ? 30 : 60), others = clubs.slice(shown.length), h = w < 500 ? 420 : 380;
      const boxes = [...shown.map((club) => ({ club, name: club.name, value: club.now })), ...(others.length ? [{ name: `${others.length} other clubs`, value: d3.sum(others, (c) => c.now) }] : [])];
      const root = d3.treemap().size([w, h]).paddingInner(2)(d3.hierarchy({ children: boxes }).sum((d) => d.value ?? 0).sort((a, b) => !a.data.club - !b.data.club || b.value - a.value));
      const LIMITS = [0.03, 0.1, 0.25], FILLS = ['#2b3543', '#173f6b', '#1b5ca6', '#2370cd'], OTHER = '#3a3f47';
      const rate = (c) => growth(c, base) / Math.max(1, c.held[base]);
      el.innerHTML = key([[FILLS[0], 'Grew under 3%'], [FILLS[1], '3–9%'], [FILLS[2], '10–24%'], [FILLS[3], '25% or more'], [OTHER, 'Everyone else']]) + svg(w, h, root.leaves().map(({ x0, x1, y0, y1, data }) => {
        const bw = x1 - x0, bh = y1 - y0, letters = Math.floor((bw - 12) / 7.4), long = [...data.name].length, named = bh > 20 && letters >= 5 && (long <= letters || letters >= 9);
        const { club } = data;
        return `<g ${tip(`${data.name}\n${plural(data.value, 'hexagon')}${club ? `\n${signed(growth(club, base))} ${label}` : ''}`)}>${rect(x0, y0, bw, bh, club ? FILLS[LIMITS.filter((l) => rate(club) >= l).length] : OTHER, 3)}`
          + (named ? `<text x="${x0 + 6}" y="${y0 + 16}" style="fill:#fff">${esc(cut(data.name, letters))}</text>${bh > 40 ? `<text x="${x0 + 6}" y="${y0 + 33}" style="fill:#fff">${num(data.value)}</text>` : ''}` : '') + '</g>';
      }).join(''));
      return { head: ['Club', 'Hexagons', 'Change'], rows: clubs.map((c) => [c.name, c.now, growth(c, base)]) };
    },
  },
  {
    id: 'C9', height: 230, title: () => 'How big is a typical club?',
    note: ({ m }) => `Half of all clubs hold ${num(d3.median(holding(m), (c) => c.now))} hexagons or fewer.`,
    draw(el, { m, w }) {
      const from = [1, 10, 25, 50, 100, 250, 500, 1000], clubs = holding(m), h = 230, s = w / from.length;
      const groups = from.map((a, i) => ({ label: from[i + 1] ? `${a}–${from[i + 1] - 1}` : `${num(a)}+`, n: clubs.filter((c) => c.now >= a && !(c.now >= from[i + 1])).length }));
      const y = d3.scaleLinear([0, d3.max(groups, (g) => g.n)], [h - 40, 22]);
      el.innerHTML = svg(w, h, groups.map(({ label, n }, i) => `<g ${tip(`${label} hexagons\n${plural(n, 'club')}`)}>${rect(i * s, 0, s, h, 'transparent')}<path d="${up(i * s + s / 2 - 12, y(n), 24, y(0) - y(n))}" fill="var(--b)"/>${text(i * s + s / 2, y(n) - 6, n, 'middle', 's')}${text(i * s + s / 2, h - (w < 500 && i % 2 ? 8 : 23), label, 'middle')}</g>`).join(''));
      return { head: ['Hexagons', 'Clubs'], rows: groups.map((g) => [g.label, g.n]) };
    },
  },
  {
    id: 'C11', height: 330, title: () => 'One empire or many islands?',
    note: () => "How much of each club sits in its biggest unbroken patch.",
    draw(el, { m, w }) {
      const clubs = holding(m), top = clubs.slice(0, 12), H = 25, left = Math.min(180, w * 0.4), x = d3.scaleLinear([0, 1], [left, w - 46]);
      el.innerHTML = key([['var(--a)', 'Biggest patch'], ['var(--g)', 'Everything else']]) + svg(w, top.length * H, top.map((c, i) => {
        const p = c.big / c.now;
        return `<g ${tip(`${c.name}\nBiggest patch: ${num(c.big)} of ${num(c.now)}\n${plural(c.patches, 'separate patch', 'separate patches')}`)}>${rect(0, i * H, w, H, 'transparent')}${text(0, i * H + 17, fit(c.name, left - 6), 'start', 's')}`
          + `${rect(left, i * H + 4, x(p) - left - 1, 17, 'var(--a)')}${rect(x(p) + 1, i * H + 4, x(1) - x(p) - 1, 17, 'var(--g)', 3)}${text(w, i * H + 17, `${Math.round(p * 100)}%`, 'end', 's')}</g>`;
      }).join(''));
      return { head: ['Club', 'Biggest patch', 'Total', 'Patches'], rows: clubs.map((c) => [c.name, c.big, c.now, c.patches]) };
    },
  },
  {
    id: 'C10', wide: true, height: 380, uses: ['period'], title: () => 'Who claims every day',
    note: ({ label }) => `One row per club and one square per day ${label}, brighter for more hexagons. Sorted by the longest streak.`,
    draw(el, { m, w, base, from }) {
      const clubs = m.clubs.map((c) => ({ c, days: streak(c, base) })).filter((r) => r.days).sort((a, b) => b.days - a.days || growth(b.c, base) - growth(a.c, base));
      const top = clubs.slice(0, 14), LIMITS = [5, 20, 60], H = 24, left = Math.min(170, w * 0.36), right = w - 62;
      const dates = (Date.parse(m.days.at(-1).date) - Date.parse(m.days[from].date)) / 864e5 + 1, s = (right - left) / dates, x = xTime(m, from, [left, right - s]);
      el.innerHTML = levelKey(LIMITS) + svg(w, top.length * H + 20, top.map(({ c, days }, i) => text(0, i * H + 16, fit(c.name, left - 6), 'start', 's')
        + m.days.map((day, d) => (d < from ? '' : rect(x(d), i * H + 2, Math.max(0.6, s - (s > 5 ? 2 : s * 0.15)), H - 4, shade(c.gained[d], LIMITS), s > 8 ? 2 : 0, tip(`${c.name}, ${dateText(day.date)}\n${num(c.gained[d])} claimed or taken`)))).join('')
        + text(w, i * H + 16, plural(days, 'day'), 'end', 's')).join('') + x.axis(top.length * H + 16));
      return { head: ['Club', 'Longest streak', 'Active days'], rows: clubs.map(({ c, days }) => [c.name, days, c.gained.slice(from).filter(Boolean).length]) };
    },
  },
];
