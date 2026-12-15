// Tests for stats.js — the numbers behind the stats page. Run by the daily Action's
// stats step, apart from the snapshot's own tests: a failure here must not cost a snapshot.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as h3 from 'h3-js';
import { buildStats, baseIndex, statsText, writeStats } from './stats.js';

const PRG = h3.gridDisk(h3.latLngToCell(50.08, 14.43, 8), 2);          // 19 cells around Prague
const TPE = h3.latLngToCell(25.03, 121.56, 8), MIA = h3.latLngToCell(25.77, -80.19, 8), TAMPA = h3.latLngToCell(27.95, -82.46, 8);

// clubs: { id: [cells] } or { id: { name, color, cells } }
const day = (date, clubs, unnamed = {}, takenAt = `${date}T00:45:00.000Z`) => {
  const full = Object.fromEntries(Object.entries(clubs).map(([id, c]) => [id, Array.isArray(c) ? { name: `Club ${id}`, color: '#123456', cells: c } : c]));
  const cells = Object.values(full).reduce((n, c) => n + c.cells.length, 0) + Object.values(unnamed).flat().length;
  return { date, doc: { date, takenAt, totals: { cells }, clubs: full, unnamed } };
};
const adds = (c) => c.start + c.fix + c.ev.reduce((n, e) => n + e[1] + e[2] - e[3], 0);

test('events: claimed, taken, lost and unclaimed', () => {
  const s = buildStats([
    day('2026-10-08', { a: [PRG[0], PRG[1]] }),
    day('2026-10-09', { a: [PRG[0], PRG[2]], b: [PRG[1]] }),             // a claims one, b takes one
    day('2026-10-10', { a: [PRG[0]], b: [PRG[1]] }),                     // PRG[2] unclaimed
  ]);
  const [a, b] = s.clubs;
  assert.deepEqual(a.ev, [[1, 1, 0, 1], [2, 0, 0, 1]]);
  assert.deepEqual(b.ev, [[1, 0, 1, 0]]);
  assert.deepEqual([a.start, a.now, a.first, b.start, b.now, b.first], [2, 1, 0, 0, 1, 1]);
  assert.deepEqual(s.takeovers, [[1, 0, 1, 1]]);
  for (const c of s.clubs) assert.equal(adds(c), c.now);
  assert.deepEqual(s.days[1], ['2026-10-09', '2026-10-09T00:45:00.000Z', 3]);
  assert.equal(s.fixDay, null);
});

test('scraper fix: cells revealed on 2026-11-20 are not new', () => {
  const s = buildStats([
    day('2026-11-19', { a: [PRG[0]], tampa: [TAMPA] }),                  // Tampa shares Miami's zoom-5 tile
    day('2026-11-20', { a: [PRG[0], PRG[1]], tampa: [TAMPA], tw: [TPE], fl: [MIA] }),
  ]);
  const by = Object.fromEntries(s.clubs.map((c) => [c.id, c]));
  assert.equal(s.fixDay, 1);
  assert.deepEqual([by.tw.fix, by.tw.first, by.tw.ev], [1, 0, []]);      // empty zoom-5 tile
  assert.deepEqual([by.fl.fix, by.fl.first, by.fl.ev], [1, 0, []]);      // South Florida
  assert.deepEqual([by.a.fix, by.a.ev], [0, [[1, 1, 0, 0]]]);            // a real claim that day
  for (const c of s.clubs) assert.equal(adds(c), c.now);
});

test('scraper fix: the same cells on any other day are ordinary claims', () => {
  const s = buildStats([day('2026-11-20', { a: [PRG[0]] }), day('2026-11-21', { a: [PRG[0]], tw: [TPE], fl: [MIA] })]);
  assert.deepEqual(s.clubs.map((c) => c.fix), [0, 0, 0]);
  assert.deepEqual(s.clubs[1].ev, [[1, 1, 0, 0]]);
});

test('cells without a club name count as unclaimed', () => {
  const s = buildStats([day('2026-10-08', {}, { '#FFDC16': [PRG[0]] }), day('2026-10-09', { a: [PRG[0]] })]);
  assert.deepEqual(s.clubs[0].ev, [[1, 1, 0, 0]]);
  assert.deepEqual(s.takeovers, []);
  assert.equal(s.days[0][2], 1);                                         // still in the raw total
});

test('latest name and colour win, order is by first appearance', () => {
  const s = buildStats([
    day('2026-10-08', { z: { name: 'Old', color: '#111111', cells: [PRG[0]] } }),
    day('2026-10-09', { a: [PRG[1]], z: { name: 'New', color: '#222222', cells: [PRG[0]] } }),
  ]);
  assert.deepEqual(s.clubs.map((c) => c.id), ['z', 'a']);
  assert.deepEqual([s.clubs[0].name, s.clubs[0].color], ['New', '#222222']);
});

test('patches, biggest patch and area', () => {
  const cells = [PRG[0], PRG[1], TPE];
  const [a] = buildStats([day('2026-10-08', { a: cells })]).clubs;
  assert.deepEqual([a.patches, a.big], [2, 2]);
  assert.equal(a.km2, Math.round(cells.reduce((n, h) => n + h3.cellArea(h, 'km2'), 0)));
});

test('a club that lost everything stays, with nothing now', () => {
  const s = buildStats([day('2026-10-08', { a: [PRG[0]] }), day('2026-10-09', { b: [PRG[0]] })]);
  const { now, patches, big, km2 } = s.clubs[0];
  assert.deepEqual({ now, patches, big, km2 }, { now: 0, patches: 0, big: 0, km2: 0 });
});

test('days can be loaded lazily', () => {
  const days = [day('2026-10-08', { a: [PRG[0]] }), day('2026-10-09', { b: [PRG[0]] })];
  assert.deepEqual(buildStats(days.map((d) => ({ date: d.date, doc: () => d.doc }))), buildStats(days));
});

test('baseIndex counts days, not snapshots', () => {
  const d = ['2026-10-01', '2026-10-02', '2026-10-05', '2026-10-09'];
  assert.equal(baseIndex(d, 7), 1);
  assert.equal(baseIndex(d, 5), 1);                                      // 10-04 is missing: the one before
  assert.equal(baseIndex(d, 90), 0);
  assert.equal(baseIndex(d, Infinity), 0);
});

// one cell's owner per date; null = unclaimed
const oneCell = (owners, h = PRG[0]) => Object.entries(owners).map(([date, id]) => day(date, id ? { [id]: [h] } : {}));

test('survival counts captures, and who got the hexagon back', () => {
  const { survival } = buildStats(oneCell({
    '2026-10-08': 'a', '2026-10-09': 'b', '2026-10-10': 'b', '2026-10-11': 'a', '2026-10-12': 'c', '2026-10-13': 'c', '2026-10-14': null,
  }));
  const { curve, ...counts } = survival;
  assert.deepEqual(counts, { captures: 3, ended: 3, back: 1 });          // they lasted 2, 1 and 2 days
  assert.deepEqual(curve.slice(0, 4), [1, 0.6667, 0, 0]);
  assert.equal(curve.length, 43);
});

test('survival measures days, also across a missing snapshot', () => {
  const { curve } = buildStats(oneCell({ '2026-10-08': 'a', '2026-10-09': 'b', '2026-10-12': 'a' })).survival;
  assert.deepEqual(curve.slice(0, 4), [1, 1, 1, 0]);
});

test('survival: captures still held only count while they were watched', () => {
  const s = buildStats(oneCell({ '2026-10-08': 'a', '2026-10-09': 'b', '2026-10-10': 'b' })).survival;
  assert.deepEqual([s.captures, s.ended, s.back, s.curve[1], s.curve[42]], [1, 0, 0, 1, 1]);
  assert.equal(buildStats(oneCell({ '2026-10-08': 'a' })).survival.curve[42], 1);       // no captures at all
});

test('hexes: most changes of owner in the last 90 days, history clipped to them', () => {
  const days = [
    day('2026-06-01', { a: [PRG[0], PRG[1]] }),
    day('2026-06-02', { b: [PRG[0]], a: [PRG[1]] }),                     // too long ago to count
    day('2026-07-10', { b: [PRG[0]], a: [PRG[1]] }),                     // 90 days before the last one
    day('2026-10-06', { a: [PRG[0], PRG[1], PRG[2]] }),                  // PRG[2]: a first claim, no change of owner
    day('2026-10-07', { b: [PRG[0], PRG[2]], a: [PRG[1]] }),
    day('2026-10-08', { a: [PRG[0], PRG[1]], b: [PRG[2]] }),
  ];
  const { hexes } = buildStats(days);
  assert.deepEqual(hexes.map(({ h, changes, o }) => ({ h, changes, o })), [
    { h: PRG[0], changes: 3, o: [[2, 1], [3, 0], [4, 1], [5, 0]] },
    { h: PRG[2], changes: 1, o: [[3, 0], [4, 1]] },
  ]);
  assert.deepEqual(hexes[0].at, h3.cellToLatLng(PRG[0]).map((v) => +v.toFixed(4)));
});

test('hexes: at most 14, ties in H3 order', () => {
  const { hexes } = buildStats([day('2026-10-08', { a: PRG }), day('2026-10-09', { b: PRG })]);
  assert.deepEqual(hexes.map((x) => x.h), [...PRG].sort().slice(0, 14));
});

test('topHex covers the whole history, and is null when nothing changed owner', () => {
  const s = buildStats([...oneCell({ '2026-01-01': 'a', '2026-01-02': 'b' }), ...oneCell({ '2026-10-08': 'b' })]);
  assert.deepEqual([s.topHex.h, s.topHex.changes], [PRG[0], 1]);
  assert.deepEqual(s.hexes, []);
  assert.equal(buildStats(oneCell({ '2026-10-08': 'a' })).topHex, null);
});

test('world groups cells by resolution 3 parent', () => {
  const { world } = buildStats([
    day('2026-11-19', { a: [PRG[0], PRG[1]] }),
    day('2026-11-20', { a: [PRG[0], PRG[2]], b: [PRG[1]], tw: [TPE] }),  // a claim, a takeover, a revealed cell
    day('2026-11-21', { a: [PRG[0]], b: [PRG[1]], tw: [TPE] }),          // PRG[2] unclaimed: not a change here
  ]);
  const at = (h) => h3.cellToLatLng(h3.cellToParent(h, 3)).map((v) => +v.toFixed(1));
  assert.deepEqual(world.find((w) => w[3] > 0), [...at(PRG[0]), 3, 2]);
  assert.deepEqual(world.find((w) => w[3] === 0), [...at(TPE), 1, 0]);
  assert.equal(world.length, 2);
});

test('statsText is valid JSON with one club per line', () => {
  const s = buildStats([day('2026-10-08', { a: [PRG[0]], b: [PRG[1]] }), day('2026-10-09', { a: [PRG[0], PRG[1]] })]);
  const text = statsText(s);
  assert.deepEqual(JSON.parse(text), s);
  assert.equal(text.split('\n').filter((l) => l.includes('"name":')).length, 2);
  assert.ok(text.endsWith('}\n'));
  assert.deepEqual(JSON.parse(statsText(buildStats(oneCell({ '2026-10-08': 'a' })))).takeovers, []);
});

test('writeStats reads the days in index.json and leaves no .tmp', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'floaty-stats-'));
  const days = oneCell({ '2026-10-08': 'a', '2026-10-09': 'b' });
  fs.mkdirSync(path.join(dir, 'daily/2026'), { recursive: true });
  for (const d of days) fs.writeFileSync(path.join(dir, `daily/2026/${d.date}.json`), JSON.stringify(d.doc));
  fs.writeFileSync(path.join(dir, 'index.json'), JSON.stringify({ days: days.map((d) => ({ date: d.date, file: `daily/2026/${d.date}.json` })) }));
  assert.deepEqual(writeStats(dir), { clubs: 2, bytes: fs.statSync(path.join(dir, 'stats.json')).size });
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'stats.json'), 'utf8')), buildStats(days));
  assert.ok(!fs.existsSync(path.join(dir, 'stats.json.tmp')));
});

test('the real history up to 2026-12-14', { skip: !fs.existsSync('index.json') }, () => {
  const days = JSON.parse(fs.readFileSync('index.json', 'utf8')).days.filter((d) => d.date <= '2026-12-14');
  const s = buildStats(days.map((d) => ({ date: d.date, doc: () => JSON.parse(fs.readFileSync(d.file, 'utf8')) })));
  assert.equal(s.clubs.reduce((n, c) => n + c.fix, 0), 759);
  assert.deepEqual([s.survival.captures, s.survival.ended, s.survival.back], [2876, 831, 769]);
  assert.deepEqual([s.topHex.h, s.topHex.changes], ['8844ccc943fffff', 10]);
  for (const c of s.clubs) assert.equal(adds(c), c.now, c.name);
});
