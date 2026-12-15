#!/usr/bin/env node
// Build stats.json from the daily/ files: everything the stats page (/stats) draws,
// in one small file, so a browser never has to load the daily snapshots.
//
//   { "days":      [["2026-10-08", "<takenAt>", 63645], …],      date, takenAt, raw total
//     "fixDay":    43,                                           the scraper fix, or null
//     "clubs":     [{ id, name, color, start, fix, first, now, patches, big, km2,
//                     ev: [[day, claimed, taken, lost], …] }, …],
//     "takeovers": [[day, fromClub, toClub, cells], …],
//     "hexes":     [{ h, at: [lat, lng], changes, o: [[day, club], …] }, …],
//                                  most changes of owner in the last 90 days
//     "topHex":    { h, at, changes },                           the same over all days, or null
//     "survival":  { curve: [1, …], captures, ended, back },     share still held after t days
//     "world":     [[lat, lng, claimed, changes], …] }           changes: the last 90 days
//
// A day is an index into days, a club an index into clubs (-1: unclaimed). Clubs are listed in order
// of first appearance, so a new club never renumbers the others. Every club's
// start + fix + claimed + taken − lost adds up to now.
//
// Cells without a club name count as unclaimed (except in the raw total).
// Rebuilt from scratch each time, so it heals itself.
//
// Usage: node stats.js [outDir]   (default: this directory)

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as h3 from 'h3-js';

// On this day the scraper started to see areas it had missed before (PR #6): 759
// cells in Taiwan, South Florida, Buenos Aires, Singapore and Panama. Nobody claimed
// them that day, so they count as held since the first snapshot.
const FIX_DATE = '2026-11-20';
const tile5 = ([lat, lng]) => {
  const r = lat * Math.PI / 180;
  return Math.floor((lng + 180) / 360 * 32) + '/' + Math.floor((1 - Math.asinh(Math.tan(r)) / Math.PI) / 2 * 32);
};
const RECENT_DAYS = 90;        // hexes and world changes cover this many days
const HEXES = 14;
const SURVIVAL_DAYS = 42;

const inSouthFlorida = ([lat, lng]) => lat > 24.4 && lat < 27.9 && lng > -81.8 && lng < -79.5;

// the last day at least n days before the newest one, or the first day
export function baseIndex(dates, n) {
  const limit = Date.parse(dates.at(-1)) - n * 864e5;
  return Math.max(0, dates.findLastIndex((d) => Date.parse(d) <= limit));
}

// days: [{ date, doc }] in date order (doc may be loaded lazily via a function)
export function buildStats(days) {
  const clubs = [], index = new Map();                         // club id -> index into clubs
  const history = new Map();                                   // h3 -> [[day, club or -1], …]
  const takeovers = [], outDays = [];
  const fixDay = days.findIndex((d) => d.date === FIX_DATE);
  let prev = new Map();                                        // h3 -> club index

  days.forEach(({ doc: load }, d) => {
    const doc = typeof load === 'function' ? load() : load;
    outDays.push([doc.date, doc.takenAt, doc.totals.cells]);
    const cur = new Map();
    for (const id of Object.keys(doc.clubs).sort()) {
      const { name, color, cells } = doc.clubs[id];
      if (!index.has(id)) { index.set(id, clubs.length); clubs.push({ id, start: 0, fix: 0, first: d, ev: new Map() }); }
      const i = index.get(id);
      Object.assign(clubs[i], { name, color });
      for (const h of cells) cur.set(h, i);
    }
    if (d === 0) {
      for (const [h, i] of cur) { clubs[i].start++; history.set(h, [[0, i]]); }
    } else {
      const ev = (i) => { const m = clubs[i].ev; if (!m.has(d)) m.set(d, [0, 0, 0]); return m.get(d); };
      const seen = d === fixDay ? new Set([...prev.keys()].map((h) => tile5(h3.cellToLatLng(h)))) : null;
      const revealed = (h) => { const at = h3.cellToLatLng(h); return !seen.has(tile5(at)) || inSouthFlorida(at); };
      const pairs = new Map();
      for (const [h, i] of cur) {
        const was = prev.get(h);
        if (was === i) continue;
        if (was === undefined && seen && !history.has(h) && revealed(h)) {
          clubs[i].fix++;
          clubs[i].first = 0;
          history.set(h, [[0, i]]);
          continue;
        }
        if (was === undefined) ev(i)[0]++;
        else { ev(i)[1]++; ev(was)[2]++; pairs.set(`${was},${i}`, (pairs.get(`${was},${i}`) || 0) + 1); }
        if (!history.has(h)) history.set(h, []);
        history.get(h).push([d, i]);
      }
      for (const [h, i] of prev) if (!cur.has(h)) { ev(i)[2]++; history.get(h).push([d, -1]); }
      for (const [k, n] of pairs) takeovers.push([d, ...k.split(',').map(Number), n]);
    }
    prev = cur;
  });

  const dates = outDays.map((d) => d[0]);
  const base = baseIndex(dates, RECENT_DAYS);
  const cells = clubs.map(() => []);
  for (const [h, i] of prev) cells[i].push(h);
  return {
    days: outDays,
    fixDay: fixDay > 0 ? fixDay : null,
    clubs: clubs.map(({ id, name, color, start, fix, first, ev }, i) => ({
      id, name, color, start, fix, first, now: cells[i].length, ...shape(cells[i]),
      ev: [...ev].sort((a, b) => a[0] - b[0]).map(([d, e]) => [d, ...e]),
    })),
    takeovers: takeovers.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]),
    hexes: contested(history, base).slice(0, HEXES),
    topHex: topHex(history),
    survival: survival(history, dates),
    world: world(history, base),
  };
}

const at = (h, digits) => h3.cellToLatLng(h).map((v) => +v.toFixed(digits));

// cells by changes of owner after day `base`. Each history starts with the owner on
// that day, or with the first claim, which is not a change of owner.
function contested(history, base) {
  const out = [];
  for (const [h, all] of history) {
    const k = Math.max(0, all.findLastIndex(([d]) => d <= base));
    const changes = all.length - 1 - k;
    if (changes) out.push({ h, changes, o: [[Math.max(base, all[k][0]), all[k][1]], ...all.slice(k + 1)] });
  }
  return out.sort((a, b) => b.changes - a.changes || (a.h < b.h ? -1 : 1))
    .map(({ h, changes, o }) => ({ h, at: at(h, 4), changes, o }));
}

function topHex(history) {
  const [top] = contested(history, 0);
  return top ? { h: top.h, at: top.at, changes: top.changes } : null;
}

// How long a cell taken from another club is held (Kaplan–Meier: captures that are
// still held count only for as long as they have been watched).
function survival(history, dates) {
  const time = dates.map((d) => Date.parse(d) / 864e5);
  const captures = [];
  let back = 0;
  for (const all of history.values()) {
    for (let k = 1; k < all.length; k++) {
      const [d, club] = all[k], from = all[k - 1][1], next = all[k + 1];
      if (club < 0 || from < 0) continue;
      captures.push({ days: (next ? time[next[0]] : time.at(-1)) - time[d], ended: !!next });
      if (next && next[1] === from) back++;
    }
  }
  let s = 1;
  const curve = [1];
  for (let t = 1; t <= SURVIVAL_DAYS; t++) {
    const atRisk = captures.filter((c) => c.days >= t).length;
    const ended = captures.filter((c) => c.ended && c.days === t).length;
    if (atRisk) s *= 1 - ended / atRisk;
    curve.push(+s.toFixed(4));
  }
  return { curve, captures: captures.length, ended: captures.filter((c) => c.ended).length, back };
}

// cells ever claimed, and claims and takeovers after day `base`, per H3 resolution 3 cell
function world(history, base) {
  const areas = new Map();
  for (const [h, all] of history) {
    const p = h3.cellToParent(h, 3);
    const a = areas.get(p) || [0, 0];
    a[0]++;
    a[1] += all.filter(([d, club]) => d > base && club >= 0).length;
    areas.set(p, a);
  }
  return [...areas].sort(([a], [b]) => (a < b ? -1 : 1)).map(([p, a]) => [...at(p, 1), ...a]);
}

// contiguous patches, the size of the biggest, and the area in km²
function shape(cells) {
  const left = new Set(cells);
  const sizes = [];
  for (const h of cells) {
    if (!left.delete(h)) continue;
    const queue = [h];
    for (let k = 0; k < queue.length; k++) for (const n of h3.gridDisk(queue[k], 1)) if (left.delete(n)) queue.push(n);
    sizes.push(queue.length);
  }
  return { patches: sizes.length, big: Math.max(0, ...sizes), km2: Math.round(cells.reduce((n, h) => n + h3.cellArea(h, 'km2'), 0)) };
}

// one record per line inside each list, so the daily diff stays readable
export function statsText(stats) {
  const parts = Object.entries(stats).map(([k, v]) => `  ${JSON.stringify(k)}: ` + (Array.isArray(v) && v.length
    ? `[\n${v.map((x) => '    ' + JSON.stringify(x)).join(',\n')}\n  ]` : JSON.stringify(v)));
  return `{\n${parts.join(',\n')}\n}\n`;
}

// read the days listed in index.json, write stats.json next to it
export function writeStats(outDir) {
  const { days } = JSON.parse(fs.readFileSync(path.join(outDir, 'index.json'), 'utf8'));
  const stats = buildStats(days.map((d) => ({ date: d.date, doc: () => JSON.parse(fs.readFileSync(path.join(outDir, d.file), 'utf8')) })));
  const file = path.join(outDir, 'stats.json');
  const text = statsText(stats);
  fs.writeFileSync(file + '.tmp', text);
  fs.renameSync(file + '.tmp', file);
  return { clubs: stats.clubs.length, bytes: Buffer.byteLength(text) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const outDir = path.resolve(process.argv[2] || path.dirname(fileURLToPath(import.meta.url)));
  const { clubs, bytes } = writeStats(outDir);
  console.log(`stats.json: ${clubs} clubs, ${(bytes / 1e3).toFixed(0)} KB`);
}
