/**
 * The stats page in a real browser: npm run test:page (config: playwright.stats.config.mjs).
 *
 * Serves site/ like Cloudflare does (/stats gives stats.html) and the repo's own
 * stats.json under /data/, which the page is pointed at with ?data=/data/. d3 comes from
 * unpkg, as in production. The calculations have their own tests: stats-page.test.js.
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { baseIndex, decode, sinceText } from '../site/stats-data.js';

const CARDS = ['w9', 'w1', 'w2', 'w3', 'w4', 'w5', 'w6'];

const STATS = JSON.parse(fs.readFileSync('stats.json', 'utf8'));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json' };
let server, origin;

test.beforeAll(async () => {
  server = http.createServer((req, res) => {
    const p = new URL(req.url, 'http://x').pathname;
    const file = p === '/data/stats.json' ? 'stats.json' : path.join('site', p === '/' ? 'index.html' : p === '/stats' ? 'stats.html' : path.normalize(p));
    if (!fs.existsSync(file)) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' }).end(fs.readFileSync(file));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  origin = `http://127.0.0.1:${server.address().port}`;
});
test.afterAll(() => server.close());

const open = async (page, hash = '') => {
  await page.goto(`${origin}/stats?data=/data/${hash}`);
  await expect(page.locator('#g-w1')).toBeVisible();
};
const card = (page, id) => page.locator(`#g-${id}`);
// scroll through the page so that every card draws
const drawAll = async (page) => {
  for (const id of CARDS) {
    await card(page, id).scrollIntoViewIfNeeded();
    await expect(card(page, id).locator('.viz')).toHaveAttribute('data-drawn', /./);
  }
};
// the page with a changed stats.json
const withStats = async (page, change) => {
  const s = structuredClone(STATS);
  change(s);
  await page.route('**/data/stats.json', (r) => r.fulfill({ json: s }));
};
const tableRows = (page, id) => card(page, id).locator('details tbody tr');

for (const width of [360, 720, 1200]) {
  test(`every graph draws, without errors or sideways scroll, at ${width}px`, async ({ page }) => {
    const errors = [];
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setViewportSize({ width, height: 900 });
    await open(page);
    await drawAll(page);
    expect(await page.locator('.card').evaluateAll((a) => a.map((c) => c.id.slice(2)))).toEqual(CARDS);
    for (const id of CARDS) {
      await expect(card(page, id).locator('.viz :is(svg, table, .tiles)').first()).toBeVisible();
      expect(await card(page, id).innerHTML(), id).not.toMatch(/NaN|undefined|Infinity|null/);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    expect(errors).toEqual([]);
  });
}

test('only stats.json is fetched from the data folder', async ({ page }) => {
  const urls = [];
  page.on('request', (r) => urls.push(r.url()));
  await open(page);
  await drawAll(page);
  expect(urls.filter((u) => u.includes('/data/')).map((u) => new URL(u).pathname).filter((p) => p !== '/stats')).toEqual(['/data/stats.json']);
  expect(urls.filter((u) => u.includes('raw.githubusercontent.com'))).toEqual([]);
});

test('club names are text', async ({ page }) => {
  const evil = `<img src=x onerror="window.hacked=1"> "🌊'`;
  await withStats(page, (s) => { for (const c of s.clubs) { c.name = evil; c.color = 'red"><img src=x>'; } });
  await open(page);
  await drawAll(page);
  expect(await page.locator('main img, header img').count()).toBe(0);
  expect(await page.evaluate(() => window.hacked)).toBeUndefined();
  await expect(card(page, 'w9')).toContainText(evil);
});

test('section links land on their section', async ({ page }) => {
  await open(page);
  await page.locator('nav a', { hasText: 'Growth' }).click();
  await expect.poll(() => page.locator('#growth h2').evaluate((h) => h.getBoundingClientRect().top)).toBeLessThan(140);
  expect(await page.locator('#growth h2').evaluate((h) => h.getBoundingClientRect().top)).toBeGreaterThan(40);
  expect(new URL(page.url()).hash).toBe('#growth');
});

test('changing the period redraws', async ({ page }) => {
  await open(page);
  await drawAll(page);
  await page.getByRole('button', { name: '30 days' }).click();
  await expect(tableRows(page, 'w2')).toHaveCount(STATS.days.length - 1 - baseIndex(STATS.days.map((d) => d[0]), 30));
  await expect(tableRows(page, 'w1')).toHaveCount(STATS.days.length);
  await page.getByRole('button', { name: 'All', exact: true }).click();
  await expect(tableRows(page, 'w2')).toHaveCount(STATS.days.length - 1);
});

test('a failed download offers one retry', async ({ page }) => {
  let n = 0;
  await page.route('**/data/stats.json', (r) => (n++ ? r.continue() : r.fulfill({ status: 500 })));
  await page.goto(`${origin}/stats?data=/data/`);
  await expect(page.getByText("The stats couldn't be loaded")).toHaveCount(1);
  await expect(page.locator('.card')).toHaveCount(0);
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.locator('.card')).toHaveCount(CARDS.length);
});

test('a missed snapshot shows in the calendar', async ({ page }) => {
  await withStats(page, (s) => {                                         // drop the snapshot 10 days ago, keep its changes
    const gone = s.days.length - 10;
    s.days.splice(gone, 1);
    for (const c of s.clubs) {
      const ev = new Map();
      for (const [d, ...v] of c.ev) { const k = d > gone ? d - 1 : d; ev.set(k, (ev.get(k) || [0, 0, 0]).map((x, i) => x + v[i])); }
      c.ev = [...ev].map(([d, v]) => [d, ...v]);
    }
    s.takeovers = s.takeovers.map(([d, ...t]) => [d > gone ? d - 1 : d, ...t]);
  });
  await open(page);
  await drawAll(page);
  await expect(card(page, 'w3').locator('[data-tip*="No snapshot"]')).toHaveCount(1);
});

test('a tooltip follows the pointer', async ({ page }) => {
  await open(page);
  await drawAll(page);
  await card(page, 'w4').locator('[data-tip^="Sat"]').hover();
  await expect(page.locator('#tip')).toContainText('hexagons on average');
});
