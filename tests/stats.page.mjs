/**
 * The stats page in a real browser: npm run test:page (config: playwright.stats.config.mjs).
 *
 * Serves site/ like Cloudflare does (/stats gives stats.html, the CSP from _headers) and
 * the repo's own data under /data/, which the page is pointed at with ?data=/data/. d3 comes from
 * unpkg, as in production. The calculations have their own tests: stats-page.test.js.
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { baseIndex, decode, defaultClub, rivalries, sinceText } from '../site/stats-data.js';

const CARDS = ['w9', 'w1', 'w2', 'w3', 'w5', 'w6',
  'c1', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8', 'c9', 'c11', 'c10',
  'r7', 'r4', 'r6', 'r1', 'r2', 'r5',
  'h1', 'h3', 'p1', 'p2'];

const STATS = JSON.parse(fs.readFileSync('stats.json', 'utf8'));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json' };
// upgrade-insecure-requests is left out: the test server has no https
const CSP = fs.readFileSync('site/_headers', 'utf8').match(/Content-Security-Policy: (.*)/)[1].replace('; upgrade-insecure-requests', '');
let server, origin;

test.beforeAll(async () => {
  server = http.createServer((req, res) => {
    const p = new URL(req.url, 'http://x').pathname;
    const file = p.startsWith('/data/') ? path.normalize(p.slice(6)) : path.join('site', p === '/' ? 'index.html' : p === '/stats' ? 'stats.html' : path.normalize(p));
    if (!fs.existsSync(file)) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'content-security-policy': CSP }).end(fs.readFileSync(file));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  origin = `http://127.0.0.1:${server.address().port}`;
});
test.afterAll(() => server.close());
// the base map: one blank tile for all, so that no test depends on Esri
const TILE = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
test.beforeEach(({ page }) => page.route('https://server.arcgisonline.com/**', (r) => r.fulfill({ contentType: 'image/png', body: TILE })));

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
      await expect(card(page, id).locator('.viz :is(svg, table, .tiles, .race)').first()).toBeVisible();
      expect(await card(page, id).innerHTML(), id).not.toMatch(/NaN|undefined|Infinity|null/);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    expect(errors).toEqual([]);
  });
}

// the zoom level of the world map's tiles, and where its visible dots are (Leaflet doesn't place the others)
const mapState = (page) => card(page, 'w6').locator('.worldmap').evaluate((el) => {
  const box = el.getBoundingClientRect(), dots = {};
  for (const p of el.querySelectorAll('path[data-tip]')) {
    const r = p.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2;
    if (p.getAttribute('d') !== 'M0 0' && x > box.left && x < box.right && y > box.top && y < box.bottom) dots[p.dataset.tip] = x - box.left;
  }
  const zoom = Math.max(...[...el.querySelectorAll('img.leaflet-tile')].map((t) => +t.src.split('/tile/')[1].split('/')[0]));
  return { zoom, dots, scroll: scrollY };
});
// how far right the dots went that are visible in both
const movedRight = (a, b) => {
  const both = Object.keys(a.dots).filter((k) => k in b.dots);
  expect(both.length).toBeGreaterThan(0);
  return both.reduce((sum, k) => sum + b.dots[k] - a.dots[k], 0) / both.length;
};

test('the world map zooms with its buttons and moves by dragging', async ({ page }) => {
  await open(page);
  const map = card(page, 'w6').locator('.worldmap');
  await map.scrollIntoViewIfNeeded();
  await expect(map.locator('path[data-tip]')).toHaveCount(STATS.world.length);
  const start = await mapState(page);
  await map.getByRole('button', { name: 'Zoom in' }).click();
  await expect.poll(async () => (await mapState(page)).zoom).toBe(start.zoom + 1);
  await page.waitForTimeout(400);                                        // the zoom animation
  const before = await mapState(page), box = await map.boundingBox();
  await page.mouse.move(box.x + 500, box.y + 200);
  await page.mouse.down();
  await page.mouse.move(box.x + 400, box.y + 200, { steps: 5 });
  await page.waitForTimeout(200);                                        // no inertia
  await page.mouse.up();
  const after = await mapState(page);
  expect(movedRight(before, after)).toBeLessThan(-80);
  // another window width keeps the place
  await page.setViewportSize({ width: 1000, height: 900 });
  await expect(card(page, 'w6').locator('.viz')).not.toHaveAttribute('data-drawn', String(Math.floor(box.width)));
  expect((await mapState(page)).zoom).toBe(after.zoom);
});

test('the scroll wheel scrolls the page past the world map, and zooms it with Ctrl', async ({ page }) => {
  await open(page);
  const map = card(page, 'w6').locator('.worldmap');
  await map.scrollIntoViewIfNeeded();
  await map.hover();
  const start = await mapState(page);
  await page.mouse.wheel(0, -200);
  await expect.poll(async () => (await mapState(page)).scroll).toBeLessThan(start.scroll);
  expect((await mapState(page)).zoom).toBe(start.zoom);
  await map.hover();
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -200);
  await page.keyboard.up('Control');
  await expect.poll(async () => (await mapState(page)).zoom).toBeGreaterThan(start.zoom);
});

test('on a touchscreen one finger scrolls the page, two move and zoom the world map', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true });
  const page = await context.newPage(), cdp = await context.newCDPSession(page);
  await page.route('https://server.arcgisonline.com/**', (r) => r.fulfill({ contentType: 'image/png', body: TILE }));
  await open(page);
  const map = card(page, 'w6').locator('.worldmap');
  await card(page, 'w6').scrollIntoViewIfNeeded();                       // it draws when it is near
  await map.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await expect(map.locator('path[data-tip]').first()).toBeVisible();
  const box = await map.boundingBox(), cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  const touch = async (from, to) => {                                    // fingers glide from one set of points to the other
    const at = (k) => from.map(([x, y], id) => ({ id, x: cx + x + (to[id][0] - x) * k, y: cy + y + (to[id][1] - y) * k }));
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) });
    for (let k = 1; k <= 8; k++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(k / 8) }); await page.waitForTimeout(20); }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(400);                                      // the zoom animation
  };
  const start = await mapState(page);
  await touch([[-30, 0], [30, 0]], [[-120, 0], [120, 0]]);
  const zoomed = await mapState(page);
  expect(zoomed.zoom).toBeGreaterThan(start.zoom);
  expect(zoomed.scroll).toBe(start.scroll);
  await touch([[-40, 0], [40, 0]], [[-100, 0], [-20, 0]]);
  const moved = await mapState(page);
  expect(movedRight(zoomed, moved)).toBeLessThan(-30);
  expect(moved.zoom).toBe(zoomed.zoom);
  await touch([[0, 60]], [[0, -60]]);
  expect((await mapState(page)).scroll).toBeGreaterThan(start.scroll + 50);
  await context.close();
});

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
  expect(await page.locator('main img:not(.leaflet-tile), header img').count()).toBe(0);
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

test('the calendar spans the page and grows with the history', async ({ page }) => {
  await withStats(page, (s) => {                                         // a year of daily snapshots
    const last = Date.parse(s.days.at(-1)[0]);
    const extra = Array.from({ length: 300 }, (_, i) => new Date(last + (i + 1) * 864e5).toISOString().slice(0, 10));
    s.days.push(...extra.map((date) => [date, `${date}T00:45:00Z`, s.days.at(-1)[2]]));
  });
  await open(page);                                                      // the period stays at 90 days
  await drawAll(page);
  const grid = await page.locator('.grid').first().boundingBox(), cal = await card(page, 'w3').boundingBox();
  expect(cal.width).toBeGreaterThan(grid.width - 2);
  const cells = card(page, 'w3').locator('rect[data-tip]'), widths = () => cells.evaluateAll((a) => a.map((r) => r.getBoundingClientRect().width));
  expect(await cells.count()).toBeGreaterThan(360);
  expect(Math.min(...await widths())).toBeGreaterThan(12);              // a year of weeks still readable at 1200 px
  await expect(card(page, 'w3').locator('.note')).toContainText('since 8 October');
  await expect(card(page, 'w3').locator('details tbody tr')).toHaveCount(await cells.count());

  const latest = await cells.last().getAttribute('data-tip');
  await page.setViewportSize({ width: 360, height: 800 });              // a phone shows the latest weeks that fit
  await expect(card(page, 'w3').locator('.note')).toContainText(/in the last \d+ weeks/);
  expect(await cells.count()).toBeLessThan(360);
  expect(Math.min(...await widths())).toBeGreaterThanOrEqual(7);
  expect(await cells.last().getAttribute('data-tip')).toBe(latest);
});

test('a tooltip follows the pointer', async ({ page }) => {
  await open(page);
  await drawAll(page);
  await card(page, 'w3').locator('[data-tip*="claimed or taken"]').last().hover();
  await expect(page.locator('#tip')).toContainText('claimed or taken');
});

// ---------- Who is winning? ----------
test('the race plays, pauses and follows the slider', async ({ page }) => {
  await open(page);
  await drawAll(page);
  const race = card(page, 'c3'), slider = race.getByRole('slider'), last = STATS.days.length - 1;
  await expect(slider).toHaveValue(String(last));                        // starts on the last day
  const leader = await race.locator('.race > div').evaluateAll((a) => a.find((d) => d.dataset.place === '0').textContent);
  await race.getByRole('button', { name: 'Play' }).click();              // from the end: starts over
  await expect.poll(async () => +(await slider.inputValue())).toBeLessThan(last - 5);
  await expect.poll(async () => +(await slider.inputValue())).toBeGreaterThan(2);
  await race.getByRole('button', { name: 'Pause' }).click();
  const paused = await slider.inputValue();
  await page.waitForTimeout(600);
  expect(await slider.inputValue()).toBe(paused);
  await slider.fill(String(last));
  expect(await race.locator('.race > div').evaluateAll((a) => a.find((d) => d.dataset.place === '0').textContent)).toBe(leader);
});

test('race bars are as long as the gains, beside small swatches', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page);
  await drawAll(page);
  const rows = await card(page, 'c3').locator('.race > div').evaluateAll((a) => a.filter((d) => d.dataset.place >= 0).map((d) => ({
    gain: +d.querySelector('em').textContent.replace(/[^\d]/g, ''), bar: d.querySelector('.bar')?.getBoundingClientRect().width, swatch: d.querySelector('.sw').getBoundingClientRect().width,
  })));
  expect(rows).toHaveLength(10);
  const best = rows.reduce((a, b) => (b.gain > a.gain ? b : a));
  for (const r of rows) { expect(r.swatch).toBe(11); expect(r.bar / best.bar).toBeCloseTo(r.gain / best.gain, 1); }
});

test('the race jumps with reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page);
  await drawAll(page);
  expect(await card(page, 'c3').locator('.race > div').first().evaluate((e) => getComputedStyle(e).transitionProperty)).toBe('none');
});

test('a period change stops a running race', async ({ page }) => {
  await open(page);
  await drawAll(page);
  await card(page, 'c3').getByRole('button', { name: 'Play' }).click();
  await page.getByRole('button', { name: '30 days' }).click();
  await expect(card(page, 'c3').getByRole('button', { name: 'Play' })).toBeVisible();
  await page.waitForTimeout(600);
  await expect(card(page, 'c3').getByRole('slider')).toHaveValue(String(STATS.days.length - 1));
});

test('titles follow the period', async ({ page }) => {
  await open(page);
  await drawAll(page);
  await page.getByRole('button', { name: '30 days' }).click();
  await expect(card(page, 'c4').locator('h3')).toHaveText('Growth in the last 30 days');
  await page.getByRole('button', { name: 'All', exact: true }).click();
  await expect(card(page, 'c4').locator('h3')).toHaveText(`Growth ${sinceText(decode(STATS), Infinity)}`);
});

test('clubs without hexagons are not counted among the others', async ({ page }) => {
  await open(page);
  await drawAll(page);
  const holding = STATS.clubs.filter((c) => c.now).length;
  await expect(card(page, 'c8')).toContainText(`${holding - 60} other clubs`);
});

// ---------- Who is fighting whom? ----------
const M = decode(STATS);
const pairName = (p) => `${p.a.name} vs ${p.b.name}`;
const chosen = (page) => card(page, 'r4').locator('select').evaluate((s) => s.selectedOptions[0].textContent);

for (const how of ['click', 'Enter']) {
  test(`a rivalry opens its tug of war (${how})`, async ({ page }) => {
    await open(page);
    await drawAll(page);
    const third = card(page, 'r7').getByRole('button').nth(2), pair = rivalries(M, baseIndex(M.days.map((d) => d.date), 90))[2];
    if (how === 'click') await third.click(); else { await third.focus(); await page.keyboard.press('Enter'); }
    expect(await chosen(page)).toBe(pairName(pair));
    await expect(card(page, 'r4').locator('h3')).toBeInViewport();
  });
}

test('a period without takeovers says so', async ({ page }) => {
  await withStats(page, (s) => { s.takeovers = []; });
  await open(page);
  await drawAll(page);
  for (const id of ['r7', 'r4', 'r1', 'r2', 'r5']) await expect(card(page, id).locator('.viz'), id).toHaveText('No takeovers in this period.');
});

test('the chosen rivalry survives a period change', async ({ page }) => {
  // one old feud, then 13 stronger ones in the last week
  await withStats(page, (s) => {
    const last = s.days.length - 1;
    s.takeovers = [[1, 0, 1, 500], ...Array.from({ length: 13 }, (_, k) => [last, 2 + 2 * k, 3 + 2 * k, 20 + k])];
  });
  await open(page);
  await drawAll(page);
  await page.getByRole('button', { name: 'All', exact: true }).click();
  await card(page, 'r4').locator('select').selectOption({ index: 0 });
  const name = await chosen(page);
  expect(name).toBe(`${M.clubs[1].name} vs ${M.clubs[0].name}`);
  await page.getByRole('button', { name: '30 days' }).click();
  expect(await chosen(page)).toBe(name);
  await expect(card(page, 'r4').locator('svg')).toBeVisible();
});

// ---------- Which hexagons matter most? What about my club? ----------
test('one broken card leaves the rest', async ({ page }) => {
  await withStats(page, (s) => { s.world = null; });
  await open(page);
  await drawAll(page);
  await expect(page.getByText("This graph couldn't be drawn.")).toHaveCount(1);
  await expect(card(page, 'w6')).toContainText("This graph couldn't be drawn.");
  await expect(card(page, 'p2').locator('table').first()).toBeVisible();
});

test('hexagon rows link to the map', async ({ page }) => {
  await open(page);
  await drawAll(page);
  const links = await card(page, 'h1').locator('svg a').evaluateAll((a) => a.map((x) => x.getAttribute('href')));
  expect(links).toHaveLength(STATS.hexes.length);
  for (const { at } of STATS.hexes) expect(links).toContain(`./#m=13/${at[0].toFixed(4)}/${at[1].toFixed(4)}`);
});

const club = (page) => card(page, 'p1').locator('select').evaluate((s) => s.selectedOptions[0].value);
const [CZ, VX] = ['Czech riders', 'VXwheel'].map((n) => STATS.clubs.find((c) => c.name === n));

test('a club link opens its profile', async ({ page }) => {
  await open(page, `#c=${CZ.id}`);
  expect(await club(page)).toBe(CZ.id);
  await expect(card(page, 'p1').locator('h3')).toBeInViewport();
  await expect(card(page, 'p1')).toContainText(CZ.now.toLocaleString('en-US'));
  await expect(card(page, 'p1').getByRole('link', { name: 'Show on the map' })).toHaveAttribute('href', `./#c=${CZ.id}`);
});

test('a new club link in an open tab switches', async ({ page }) => {
  await open(page, `#c=${CZ.id}`);
  await page.evaluate((id) => { location.hash = `c=${id}`; }, VX.id);
  await expect.poll(() => club(page)).toBe(VX.id);
  await expect(card(page, 'p1').locator('h3')).toBeInViewport();
});

test('an unknown club falls back and says so', async ({ page }) => {
  await open(page, '#c=nobody');
  const fallback = defaultClub(M);
  await expect(card(page, 'p1')).toContainText(`That club isn't in the data. Showing ${fallback.name} instead.`);
  expect(await club(page)).toBe(fallback.id);
  await card(page, 'p1').locator('select').selectOption(CZ.id);
  await expect(card(page, 'p1')).not.toContainText("isn't in the data");
});

test('a club that holds nothing still has a profile', async ({ page }) => {
  const gone = STATS.clubs.find((c) => !c.now);
  await open(page, `#c=${gone.id}`);
  expect(await club(page)).toBe(gone.id);
  const p1 = card(page, 'p1');
  await expect(p1).toContainText('No hexagons now');
  expect(await p1.locator('.tiles').textContent()).not.toContain('#');
  expect(await p1.innerHTML()).not.toMatch(/NaN|undefined|Infinity/);
  await expect(p1.getByRole('link', { name: 'Show on the map' })).toHaveCount(0);
});

test('choosing a club updates the link and is remembered', async ({ page }) => {
  await open(page);
  await drawAll(page);
  await card(page, 'p1').locator('select').selectOption(CZ.id);
  expect(new URL(page.url()).hash).toBe(`#c=${CZ.id}`);
  await page.goto('about:blank');
  await open(page);
  await drawAll(page);
  expect(await club(page)).toBe(CZ.id);
  await page.goto('about:blank');
  await open(page, `#c=${VX.id}`);                                       // a link wins over the remembered club …
  expect(await club(page)).toBe(VX.id);
  await page.goto('about:blank');
  await open(page);
  await drawAll(page);
  expect(await club(page)).toBe(CZ.id);                                  // … but doesn't replace it
});

test('the club table sorts, filters and shows all', async ({ page }) => {
  await open(page);
  await drawAll(page);
  const p2 = card(page, 'p2'), rows = p2.locator('tbody tr');
  await expect(rows).toHaveCount(25);
  await expect(rows.first()).toContainText([...STATS.clubs].sort((a, b) => b.now - a.now)[0].name);
  await p2.getByRole('button', { name: 'Taken' }).click();
  await expect(p2.locator('th[aria-sort]')).toHaveText('Taken');
  const most = [...M.clubs].sort((a, b) => b.taken.reduce((n, v) => n + v) - a.taken.reduce((n, v) => n + v))[0];
  await expect(rows.first()).toContainText(most.name);
  await p2.getByRole('button', { name: /^Show all/ }).click();
  await expect(rows).toHaveCount(STATS.clubs.length);
  await p2.getByRole('searchbox').fill('czech RID');
  await expect(rows).toHaveCount(STATS.clubs.filter((c) => c.name.toLowerCase().includes('czech rid')).length);
  await rows.getByRole('button', { name: 'Czech riders' }).click();
  expect(await club(page)).toBe(CZ.id);
  await expect(card(page, 'p1').locator('h3')).toBeInViewport();
  await p2.getByRole('searchbox').fill('no such club');
  await expect(p2).toContainText('No club matches.');
});

test('on a phone the menu fits, tiles pair up and swatches sit beside names', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await open(page);
  await drawAll(page);
  expect(await page.locator('nav').evaluate((n) => n.scrollWidth - n.clientWidth)).toBeLessThanOrEqual(0);
  const tops = await card(page, 'p1').locator('.tiles > div').evaluateAll((a) => a.map((d) => d.getBoundingClientRect().top));
  expect(tops[1]).toBe(tops[0]);
  const gaps = await card(page, 'p2').locator('tbody tr').evaluateAll((a) => a.map((r) => r.querySelector('button').getBoundingClientRect().left - r.querySelector('.sw').getBoundingClientRect().right));
  expect(Math.min(...gaps)).toBeGreaterThan(0);
});

// ---------- the map ----------
test('the map links to the stats, and to the selected club\'s profile', async ({ page }) => {
  await page.route(/tile/, (r) => r.abort());                            // no map pictures needed
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`${origin}/?data=/data/#c=${CZ.id}`);
  const side = page.locator('#side'), profile = side.getByRole('link', { name: 'Club stats' });
  const go = side.getByRole('link', { name: 'Statistics & graphs' });     // a blue button between the texts and the dates
  await expect(go).toHaveAttribute('href', 'stats');
  await expect(go).toHaveCSS('background-color', 'rgb(78, 161, 255)');
  const [sub, button, dates] = await Promise.all([side.locator('.sub'), go, page.locator('#date')].map((l) => l.boundingBox()));
  expect(button.y).toBeGreaterThanOrEqual(sub.y + sub.height);
  expect(button.y + button.height).toBeLessThanOrEqual(dates.y);
  await expect(profile).toHaveAttribute('href', `stats#c=${CZ.id}`);
  await page.locator('#clubs li', { hasText: VX.name }).first().click();
  await expect(profile).toHaveAttribute('href', `stats#c=${VX.id}`);
  await page.locator('#unfocus').click();
  await expect(profile).toBeHidden();
  expect(errors).toEqual([]);
});

// ---------- found in review ----------
test('axes never repeat a number, also for a club that barely moved', async ({ page }) => {
  await open(page);
  await drawAll(page);
  const repeats = (id) => card(page, id).locator('svg').evaluateAll((all) => all.flatMap((s) => {
    const t = [...s.querySelectorAll('text.ax')].map((x) => x.textContent);
    return t.some((v, i) => i && v === t[i - 1]) ? [t.join(' ')] : [];
  }));
  const quiet = M.clubs.filter((c) => c.now && c.now < 12).slice(0, 12);
  expect(quiet.length).toBeGreaterThan(3);
  for (const period of ['90 days', '30 days']) {
    await page.getByRole('button', { name: period }).click();
    for (const c of quiet) {
      await card(page, 'p1').locator('select').selectOption(c.id);
      expect(await repeats('p1'), `${c.name}, ${period}`).toEqual([]);
    }
  }
  expect(await card(page, 'h3').locator('text.ax').allTextContents()).toEqual(['0%', '20%', '40%', '60%', '80%', '100%']);
});

for (const width of [360, 720, 1200]) {
  test(`names on the map of rivalries don't overlap at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await open(page);
    await drawAll(page);
    for (const period of ['30 days', '90 days', 'All']) {
      await page.getByRole('button', { name: period, exact: true }).click();
      const clashes = await card(page, 'r5').locator('svg').evaluate((s) => {
        const box = s.getBoundingClientRect(), b = [...s.querySelectorAll('text')].map((t) => ({ n: t.textContent, r: t.getBoundingClientRect() }));
        const out = b.filter(({ r }) => r.left < box.left - 8 || r.right > box.right + 8 || r.bottom > box.bottom + 2).map(({ n }) => `${n} sticks out`);
        // 2px of slack: line boxes are taller than the letters
        b.forEach((p, i) => b.slice(i + 1).forEach((q) => {
          if (Math.min(p.r.right, q.r.right) - Math.max(p.r.left, q.r.left) > 2 && Math.min(p.r.bottom, q.r.bottom) - Math.max(p.r.top, q.r.top) > 2) out.push(`${p.n} / ${q.n}`);
        }));
        return out;
      });
      expect(clashes, period).toEqual([]);
    }
  });
}
