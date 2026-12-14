// The stats page's calculations on stats.json (its format is described in stats.js in
// the repo root). Pure functions, no DOM: tested by stats-page.test.js under Node.

const DAY = 864e5;
const sum = (a) => a.reduce((n, v) => n + v, 0);

// the last day at least n days before the newest one, or the first day (as in stats.js)
export function baseIndex(dates, n) {
  const limit = Date.parse(dates.at(-1)) - n * DAY;
  return Math.max(0, dates.findLastIndex((d) => Date.parse(d) <= limit));
}
const baseOf = (model, n) => baseIndex(model.days.map((d) => d.date), n);

// stats.json with each club's changes spread over all the days. `held` counts the cells
// revealed by the scraper fix from day 0: nobody claimed them on the day they appeared.
export function decode(json) {
  const n = json.days.length;
  const clubs = json.clubs.map(({ ev, ...c }, i) => {
    const club = { ...c, i, claimed: Array(n).fill(0), taken: Array(n).fill(0), lost: Array(n).fill(0) };
    for (const [d, claimed, taken, lost] of ev) { club.claimed[d] = claimed; club.taken[d] = taken; club.lost[d] = lost; }
    club.gained = club.claimed.map((v, d) => v + club.taken[d]);
    let held = c.start + c.fix;
    club.held = club.gained.map((v, d) => (held += v - club.lost[d]));
    return club;
  });
  return { ...json, days: json.days.map(([date, takenAt, cells]) => ({ date, takenAt, cells })), clubs };
}

export const growth = (club, base) => club.held.at(-1) - club.held[base];

// the longest run of snapshots, after day `base`, in which the club gained cells
export function streak(club, base = 0) {
  let best = 0, run = 0;
  for (const v of club.gained.slice(base + 1)) { run = v ? run + 1 : 0; best = Math.max(best, run); }
  return best;
}

export function dailyTotals(model) {
  const per = (f) => model.days.map((_, d) => sum(model.clubs.map((c) => f(c, d))));
  return { claimed: per((c, d) => c.claimed[d]), taken: per((c, d) => c.taken[d]), clubsOut: per((c, d) => (c.gained[d] ? 1 : 0)) };
}

// Cells claimed or taken per riding day. A snapshot runs around 00:45 UTC and mostly
// shows the day before, so its changes belong to the date halfway to the previous one.
// One entry per calendar date: `total` is null where no snapshot covers it, and `normal`
// is false unless it's one interval of about a day.
export function ridingDays(model, base) {
  const { claimed, taken } = dailyTotals(model);
  const byDate = new Map();
  for (let d = base + 1; d < model.days.length; d++) {
    const from = Date.parse(model.days[d - 1].takenAt), to = Date.parse(model.days[d].takenAt);
    const date = new Date((from + to) / 2).toISOString().slice(0, 10), hours = (to - from) / 36e5;
    const same = byDate.get(date);
    byDate.set(date, { total: (same?.total ?? 0) + claimed[d] + taken[d], normal: !same && hours >= 20 && hours <= 28 });
  }
  const dates = [...byDate.keys()], out = [];
  if (!dates.length) return out;
  for (let t = Date.parse(dates[0]); t <= Date.parse(dates.at(-1)); t += DAY) {
    const date = new Date(t).toISOString().slice(0, 10);
    out.push({ date, ...(byDate.get(date) ?? { total: null, normal: false }) });
  }
  return out;
}

export const weekday = (date) => (new Date(date).getUTCDay() + 6) % 7;    // Monday is 0

export function weekdayAverages(model, base) {
  const days = Array.from({ length: 7 }, () => []);
  for (const r of ridingDays(model, base)) if (r.normal) days[weekday(r.date)].push(r.total);
  return days.map((v) => ({ average: v.length ? sum(v) / v.length : null, days: v.length }));
}

// Pairs of clubs that took cells from each other after day `base`, the fiercest first:
// a took x from b, b took y from a, x >= y. `key` names the pair whoever leads.
export function rivalries(model, base) {
  const pairs = new Map();
  for (const [d, from, to, n] of model.takeovers) {
    if (d <= base) continue;
    const lo = Math.min(from, to), hi = Math.max(from, to), key = `${lo},${hi}`;
    const p = pairs.get(key) || [0, 0];                          // taken by lo, taken by hi
    p[to === lo ? 0 : 1] += n;
    pairs.set(key, p);
  }
  return [...pairs].map(([key, [x, y]]) => {
    const [lo, hi] = key.split(',').map((i) => model.clubs[i]);
    return x >= y ? { key, a: lo, b: hi, x, y } : { key, a: hi, b: lo, x: y, y: x };
  }).sort((p, q) => q.x + q.y - p.x - p.y || p.a.i - q.a.i || p.b.i - q.b.i);
}

export function records(model) {
  let bestDay = null, raid = null, best = null;
  for (const club of model.clubs) {
    club.gained.forEach((cells, day) => { if (cells > (bestDay?.cells ?? 0)) bestDay = { club, day, cells }; });
    const days = streak(club);
    if (days > (best?.days ?? 0)) best = { club, days };
  }
  for (const [day, from, to, cells] of model.takeovers) {
    if (cells > (raid?.cells ?? 0)) raid = { from: model.clubs[from], to: model.clubs[to], day, cells };
  }
  const base = baseOf(model, 7);
  return { week: sum(model.clubs.map((c) => growth(c, base))), bestDay, raid, streak: best, topHex: model.topHex };
}

export function defaultClub(model) {
  const base = baseOf(model, 7);
  return [...model.clubs].sort((a, b) => growth(b, base) - growth(a, base) || b.now - a.now)[0];
}

export const SECTIONS = ['growth', 'clubs', 'rivalries', 'hexagons', 'my-club'];
export function parseHash(hash) {
  const h = hash.replace(/^#/, '');
  const club = new URLSearchParams(h).get('c') || null;
  return { section: club ? 'my-club' : SECTIONS.includes(h) ? h : null, club };
}

// names and colours come from other people; a colour goes into a style attribute
export const safeColor = (c) => (/^#[0-9a-f]{3,8}$/i.test(String(c)) ? String(c) : '#888888');

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const dateText = (date) => `${+date.slice(8)} ${MONTHS[date.slice(5, 7) - 1].slice(0, 3)}`;

// "in the last 30 days", or "since 8 October" when that is all there is
export function sinceText(model, n) {
  const first = model.days[0].date, last = model.days.at(-1).date;
  if (Date.parse(last) - n * DAY >= Date.parse(first)) return `in the last ${n} days`;
  return `since ${+first.slice(8)} ${MONTHS[first.slice(5, 7) - 1]}` + (first.slice(0, 4) === last.slice(0, 4) ? '' : ` ${first.slice(0, 4)}`);
}
