// Stats page: "Is Floaty growing?" and the headline numbers.
import { records, ridingDays, weekday, weekdayAverages, dateText, sinceText } from './stats-data.js';
import { esc, num, signed, plural, key, tip, svg, text, rect, up, yAxis, xTime, line, hits, barWidth, columns, levels, levelKey, shade } from './stats-draw.js';

const { d3 } = window;
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const busy = (ctx) => ctx.totals.claimed.map((v, d) => v + ctx.totals.taken[d]);

export const top = {
  id: 'W9', wide: true, height: 110, title: () => 'At a glance',
  draw(el, { m }) {
    const r = records(m), day = (d) => dateText(m.days[d].date), tile = (b, label) => `<div><b>${b}</b><span>${label}</span></div>`;
    const at = r.topHex?.at.map((v) => v.toFixed(4)).join('/');
    el.innerHTML = `<div class="tiles">${[
      tile(signed(r.week), 'hexagons worldwide in the last 7 days'),
      r.bestDay && tile(num(r.bestDay.cells), `most gained in a day: ${esc(r.bestDay.club.name)}, ${day(r.bestDay.day)}`),
      r.raid && tile(num(r.raid.cells), `biggest raid: ${esc(r.raid.to.name)} on ${esc(r.raid.from.name)}, ${day(r.raid.day)}`),
      r.streak && tile(plural(r.streak.days, 'day'), `longest claiming streak: ${esc(r.streak.club.name)}`),
      r.topHex && tile(`${num(r.topHex.changes)}×`, `changes of owner for the <a href="./#m=13/${at}">most fought-over hexagon</a>`),
    ].filter(Boolean).join('')}</div>`;
  },
};

export const cards = [
  {
    id: 'W1', height: 230, title: () => 'Total claimed hexagons',
    note: ({ m }) => `${num(m.days[0].cells)} to ${num(m.days.at(-1).cells)} since the first snapshot.`
      + (m.fixDay ? ` The step on ${dateText(m.days[m.fixDay].date)} is a fix: areas the snapshots had missed until then.` : ''),
    draw(el, { m, w }) {
      const h = 230, v = m.days.map((d) => d.cells), x = xTime(m, 0, [52, w - 12]), y = d3.scaleLinear(d3.extent(v), [h - 24, 10]).nice();
      const fix = m.fixDay && x(m.fixDay), right = fix < w / 3;
      el.innerHTML = svg(w, h, yAxis(y, w, 46, 5)
        + (fix ? `<line x1="${fix}" x2="${fix}" y1="8" y2="${h - 24}" stroke="var(--muted)" stroke-width="1.5" stroke-dasharray="6 4"/>${text(fix + (right ? 6 : -6), right ? 20 : h - 34, 'Scraper fix', right ? 'start' : 'end')}` : '')
        + `<path d="${line(v, 0, x, y)}" fill="none" stroke="var(--b)" stroke-width="2"/><circle cx="${x(v.length - 1)}" cy="${y(v.at(-1))}" r="4" fill="var(--b)"/>`
        + x.axis(h - 4) + hits(m, 0, x, h - 20, (d) => `${dateText(m.days[d].date)}\n${num(v[d])} hexagons`));
      return { head: ['Date', 'Hexagons'], rows: m.days.map((d) => [d.date, d.cells]) };
    },
  },
  {
    id: 'W2', height: 260, uses: ['period'], title: ({ label }) => `New claims and takeovers ${label}`,
    note: () => 'How busy each day was, and whether riders were exploring or fighting.',
    draw(el, ctx) {
      const { m, w, from } = ctx, { claimed, taken } = ctx.totals, all = busy(ctx), h = 230;
      const x = xTime(m, from, [56, w - 12]), bw = barWidth(x.step), y = d3.scaleLinear([0, d3.max(all.slice(from)) || 1], [h - 24, 8]).nice();
      el.innerHTML = key([['var(--b)', 'Newly claimed'], ['var(--o)', 'Taken from another club']]) + svg(w, h, yAxis(y, w, 40)
        + all.map((v, d) => (d < from ? '' : rect(x(d) - bw / 2, y(claimed[d]), bw, y(0) - y(claimed[d]), 'var(--b)')
          + `<path d="${up(x(d) - bw / 2, y(v), bw, y(claimed[d]) - y(v) - (taken[d] && claimed[d] ? 2 : 0))}" fill="var(--o)"/>`)).join('')
        + x.axis(h - 4) + hits(m, from, x, h - 20, (d) => `${dateText(m.days[d].date)}\n${num(claimed[d])} new\n${num(taken[d])} taken`));
      return { head: ['Date', 'New', 'Taken'], rows: all.map((_, d) => [m.days[d].date, claimed[d], taken[d]]).slice(from) };
    },
  },
  {
    id: 'W3', height: 260, uses: ['period'], title: () => 'Riding calendar',
    note: ({ label }) => `Hexagons claimed or taken per riding day ${label}.`,
    draw(el, { m, base, w }) {
      const days = ridingDays(m, base), limits = levels(days.map((d) => d.total ?? 0)), off = weekday(days[0].date);
      const weeks = Math.ceil((days.length + off) / 7), s = Math.min(38, (w - 44) / weeks), H = Math.max(20, Math.min(30, s)), gap = s > 8 ? 2 : 1;
      const every = Math.ceil(52 / s);
      el.innerHTML = levelKey(limits) + svg(w, 7 * H + 22, WEEKDAYS.map((n, i) => text(0, i * H + H / 2 + 4, n)).join('')
        + days.map(({ date, total }, k) => {
          const px = 40 + Math.floor((k + off) / 7) * s, py = weekday(date) * H;
          return total === null ? rect(px + 0.5, py + 0.5, s - gap - 1, H - gap - 1, 'transparent', 2, `stroke="var(--g)" ${tip(`${dateText(date)}\nNo snapshot`)}`)
            : rect(px, py, s - gap, H - gap, shade(total, limits), Math.min(3, s / 4), tip(`${dateText(date)}\n${plural(total, 'hexagon')} claimed or taken`));
        }).join('')
        + d3.range(0, weeks, every).filter((i) => !i || 40 + i * s < w - 36).map((i) => text(40 + i * s, 7 * H + 16, dateText(days[Math.max(0, i * 7 - off)].date))).join(''));
      return { head: ['Riding day', 'Hexagons'], rows: days.map((d) => [d.date, d.total ?? 'No snapshot']) };
    },
  },
  {
    id: 'W4', height: 220, uses: ['period'], title: () => 'Which weekday claims most',
    note({ m, base, label }) {
      const v = weekdayAverages(m, base).map((d) => d.average), mean = (a) => d3.mean(a.filter((n) => n !== null));
      const ratio = mean(v.slice(5)) / mean(v.slice(0, 5));
      const what = !Number.isFinite(ratio) ? 'Average hexagons claimed or taken per riding day'
        : ratio >= 1.1 ? `A weekend day brought ${ratio.toFixed(1)}× as many hexagons as a weekday`
          : ratio <= 0.9 ? `A weekday brought ${(1 / ratio).toFixed(1)}× as many hexagons as a weekend day` : 'Weekdays and weekend days brought about the same';
      return `${what} ${label}.`;
    },
    draw(el, { m, base, w }) {
      const v = weekdayAverages(m, base), h = 220, s = w / 7, y = d3.scaleLinear([0, d3.max(v, (d) => d.average) || 1], [h - 26, 24]);
      el.innerHTML = svg(w, h, v.map(({ average, days }, i) => `<g ${tip(`${WEEKDAYS[i]}\n${average === null ? 'No full day yet' : `${num(average)} hexagons on average`}\n${plural(days, 'day')}`)}>${rect(i * s, 0, s, h, 'transparent')}`
        + `<path d="${up(i * s + s / 2 - 12, y(average ?? 0), 24, y(0) - y(average ?? 0))}" fill="${i > 4 ? 'var(--b)' : 'var(--g)'}"/>`
        + `${text(i * s + s / 2, y(average ?? 0) - 7, average === null ? '–' : num(average), 'middle', 's')}${text(i * s + s / 2, h - 6, WEEKDAYS[i], 'middle')}</g>`).join(''));
      return { head: ['Riding day', 'Average hexagons', 'Days'], rows: v.map((d, i) => [WEEKDAYS[i], d.average === null ? '–' : Math.round(d.average), d.days]) };
    },
  },
  {
    id: 'W5', wide: true, height: 220, uses: ['period'], title: ({ label }) => `Clubs out riding ${label}`,
    note({ totals, from }) {
      const v = totals.clubsOut.slice(from);
      return `On a typical day ${plural(d3.median(v), 'club')} gained at least one hexagon. The best day had ${num(d3.max(v))}.`;
    },
    draw(el, { m, w, from, totals }) {
      el.innerHTML = columns(m, from, w, 220, totals.clubsOut, (d) => `${dateText(m.days[d].date)}\n${plural(totals.clubsOut[d], 'club')} gained hexagons`, 'var(--a)');
      return { head: ['Date', 'Clubs'], rows: totals.clubsOut.map((v, d) => [m.days[d].date, v]).slice(from) };
    },
  },
  {
    id: 'W6', wide: true, height: 300, title: () => 'Where the action is',
    note: ({ m }) => `Grey dots are claimed territory. The bigger a blue bubble, the more claims and takeovers there were ${sinceText(m, 90)}.`,
    draw(el, { m, w }) {
      const h = w * 0.42, x = d3.scaleLinear([-170, 180], [0, w]), y = d3.scaleLinear([72, -48], [0, h]);
      const spots = [...m.world].sort((a, b) => b[3] - a[3]), r = d3.scaleSqrt([0, spots[0]?.[3] || 1], [0, Math.max(12, w / 45)]);
      el.innerHTML = svg(w, h, spots.map(([lat, lng]) => `<circle cx="${x(lng)}" cy="${y(lat)}" r="${w < 500 ? 1.2 : 2}" fill="#6b778a"/>`).join('')
        + spots.filter((s) => s[3]).map(([lat, lng, cells, changes]) => `<circle cx="${x(lng)}" cy="${y(lat)}" r="${Math.max(2, r(changes))}" fill="var(--b)" fill-opacity=".55" stroke="var(--panel)" ${tip(`Around ${lat}, ${lng}\n${plural(changes, 'change')}\n${plural(cells, 'hexagon')} claimed so far`)}/>`).join(''));
      return { head: ['Around (lat, lng)', 'Claimed so far', 'Changes'], rows: spots.slice(0, 50).map(([lat, lng, ...v]) => [`${lat}, ${lng}`, ...v]) };
    },
  },
];
