// Tests for site/stats-data.js — the stats page's calculations on stats.json.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { baseIndex as statsBaseIndex } from './stats.js';
import {
  decode, baseIndex, growth, streak, dailyTotals, ridingDays, weekdayAverages, rivalries, records,
  defaultClub, parseHash, safeColor, sinceText, dateText,
} from './site/stats-data.js';

// a stats.json with the given days and clubs; a day is a date, or [date, takenAt]
const stats = (days, clubs, more = {}) => ({
  days: days.map((d) => (Array.isArray(d) ? [...d, 100] : [d, `${d}T00:45:00.000Z`, 100])),
  fixDay: null,
  clubs: clubs.map((c, i) => ({ id: `id${i}`, name: `Club ${i}`, color: '#123456', start: 0, fix: 0, first: 0, now: 0, patches: 0, big: 0, km2: 0, ev: [], ...c })),
  takeovers: [], hexes: [], topHex: null, survival: { curve: [1], captures: 0, ended: 0, back: 0 }, world: [], ...more,
});
const run = (first, n) => Array.from({ length: n }, (_, k) => new Date(Date.parse(first) + k * 864e5).toISOString().slice(0, 10));

test('held adds up and counts fix cells from the start', () => {
  const [c] = decode(stats(run('2026-10-08', 4), [{ start: 5, fix: 2, ev: [[1, 3, 1, 0], [3, 0, 0, 2]] }])).clubs;
  assert.deepEqual(c.held, [7, 11, 11, 9]);
  assert.deepEqual([c.claimed, c.taken, c.lost, c.gained], [[0, 3, 0, 0], [0, 1, 0, 0], [0, 0, 0, 2], [0, 4, 0, 0]]);
  assert.deepEqual([c.i, c.id, growth(c, 0), growth(c, 2)], [0, 'id0', 2, -2]);
});

test('daily totals over all clubs', () => {
  const m = decode(stats(run('2026-10-08', 3), [{ ev: [[1, 2, 0, 0]] }, { start: 1, ev: [[1, 1, 1, 0], [2, 0, 0, 1]] }]));
  assert.deepEqual(dailyTotals(m), { claimed: [0, 3, 0], taken: [0, 1, 0], clubsOut: [0, 2, 0] });
});

test('riding day is the UTC date of the midpoint', () => {
  const m = decode(stats([['2026-10-08', '2026-10-08T15:15:00Z'], ['2026-10-09', '2026-10-09T01:12:00Z'], ['2026-10-10', '2026-10-10T01:10:00Z']],
    [{ ev: [[1, 5, 0, 0], [2, 0, 7, 0]] }]));
  assert.deepEqual(ridingDays(m, 0), [{ date: '2026-10-08', total: 5, normal: false }, { date: '2026-10-09', total: 7, normal: true }]);
  assert.deepEqual(ridingDays(m, 1), [{ date: '2026-10-09', total: 7, normal: true }]);
});

test('a missed snapshot is a gap, and its long interval stays out of the averages', () => {
  const m = decode(stats(['2026-10-10', '2026-10-11', '2026-10-13'], [{ ev: [[1, 4, 0, 0], [2, 90, 0, 0]] }]));
  assert.deepEqual(ridingDays(m, 0), [
    { date: '2026-10-10', total: 4, normal: true }, { date: '2026-10-11', total: null, normal: false }, { date: '2026-10-12', total: 90, normal: false },
  ]);
  const week = weekdayAverages(m, 0);                                    // 2026-10-10 is a Saturday
  assert.deepEqual(week[5], { average: 4, days: 1 });
  assert.deepEqual(week[0], { average: null, days: 0 });
  assert.equal(week.length, 7);
});

test('two intervals on the same riding day add up and are not normal', () => {
  const m = decode(stats([['2026-10-10', '2026-10-10T00:45:00Z'], ['2026-10-10', '2026-10-10T10:00:00Z'], ['2026-10-11', '2026-10-11T00:45:00Z']],
    [{ ev: [[1, 4, 0, 0], [2, 3, 0, 0]] }]));
  assert.deepEqual(ridingDays(m, 0), [{ date: '2026-10-10', total: 7, normal: false }]);
});

test('baseIndex agrees with stats.js', () => {
  const lists = [['2026-10-01', '2026-10-02', '2026-10-05', '2026-10-09'], ['2026-10-01'], run('2026-01-01', 120)];
  for (const d of lists) for (const n of [0, 5, 7, 30, 90, Infinity]) assert.equal(baseIndex(d, n), statsBaseIndex(d, n));
  assert.equal(baseIndex(lists[0], 7), 1);
});

test('rivalries: both directions, winner first, only after base', () => {
  const m = decode(stats(run('2026-10-08', 4), [{}, {}, {}], { takeovers: [[1, 0, 1, 50], [2, 0, 1, 3], [2, 1, 0, 8], [3, 2, 1, 4]] }));
  const brief = (r) => r.map(({ a, b, x, y }) => [a.i, b.i, x, y]);
  assert.deepEqual(brief(rivalries(m, 0)), [[1, 0, 53, 8], [1, 2, 4, 0]]);
  assert.deepEqual(brief(rivalries(m, 1)), [[0, 1, 8, 3], [1, 2, 4, 0]]);
  assert.equal(rivalries(m, 0)[0].key, rivalries(m, 1)[0].key);          // the same pair, whoever leads
  assert.deepEqual(rivalries(m, 3), []);
});

test('streak ignores missing dates and respects base', () => {
  const ev = [1, 2, 3, 5].map((d) => [d, 1, 0, 0]);
  const [c] = decode(stats(['2026-10-08', '2026-10-09', '2026-10-10', '2026-10-14', '2026-10-15', '2026-10-16'], [{ ev }])).clubs;
  assert.deepEqual([streak(c), streak(c, 2), streak(c, 4), streak(c, 5)], [3, 1, 1, 0]);
});

test('records', () => {
  const topHex = { h: 'x', at: [1, 2], changes: 3 };
  const m = decode(stats(run('2026-10-01', 10), [
    { start: 10, ev: [[1, 20, 0, 0], [5, 1, 0, 0], [9, 1, 0, 2]] },
    { ev: [[2, 1, 0, 0], [3, 1, 0, 0], [8, 0, 6, 0]] },
  ], { takeovers: [[8, 0, 1, 6]], topHex }));
  const r = records(m);
  assert.equal(r.week, 7);                                               // after day 2: club 0 +1 +1 −2, club 1 +1 +6
  assert.deepEqual([r.bestDay.club.i, r.bestDay.day, r.bestDay.cells], [0, 1, 20]);
  assert.deepEqual([r.raid.from.i, r.raid.to.i, r.raid.day, r.raid.cells], [0, 1, 8, 6]);
  assert.deepEqual([r.streak.club.i, r.streak.days], [1, 2]);
  assert.deepEqual(r.topHex, topHex);
  assert.deepEqual(records(decode(stats(run('2026-10-01', 2), [{ start: 1 }]))), { week: 0, bestDay: null, raid: null, streak: null, topHex: null });
});

test('the default club grew most in 7 days', () => {
  const m = decode(stats(run('2026-10-01', 10), [{ now: 99, ev: [[1, 99, 0, 0]] }, { now: 5, ev: [[8, 5, 0, 0]] }, { now: 4, ev: [[8, 4, 0, 0]] }]));
  assert.equal(defaultClub(m).i, 1);
});

test('parseHash', () => {
  assert.deepEqual(parseHash('#rivalries'), { section: 'rivalries', club: null });
  assert.deepEqual(parseHash('#c=05QF5z9yFOta4vFH83t3'), { section: 'my-club', club: '05QF5z9yFOta4vFH83t3' });
  assert.deepEqual(parseHash('#nonsense'), { section: null, club: null });
  assert.deepEqual(parseHash(''), { section: null, club: null });
  assert.deepEqual(parseHash('#c=%E0%A4%A'), { section: 'my-club', club: parseHash('#c=%E0%A4%A').club });   // broken escapes don't throw
});

test('safeColor', () => {
  assert.equal(safeColor('red;x'), '#888888');
  assert.equal(safeColor(undefined), '#888888');
  assert.equal(safeColor('#22C55E'), '#22C55E');
});

test('sinceText says what a period really covers', () => {
  const m = decode(stats(run('2026-10-08', 40), []));
  assert.equal(sinceText(m, 30), 'in the last 30 days');
  assert.equal(sinceText(m, 90), 'since 8 October');                     // only 40 days on file
  assert.equal(sinceText(m, Infinity), 'since 8 October');
  assert.equal(sinceText(decode(stats(run('2026-10-08', 120), [])), Infinity), 'since 8 October 2026');   // now in 2027
  assert.equal(dateText('2026-12-04'), '4 Dec');
});
