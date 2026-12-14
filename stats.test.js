// Tests for stats.js — the numbers behind the stats page. Run by the daily Action's
// stats step, apart from the snapshot's own tests: a failure here must not cost a snapshot.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as h3 from 'h3-js';
import { buildStats, baseIndex } from './stats.js';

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
