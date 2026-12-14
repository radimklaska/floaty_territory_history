// Floaty stats page: every graph is drawn from one file, stats.json, which the daily
// Action rebuilds (stats.js in the repo root). This script loads it, builds the cards,
// and handles the period, the links and errors. The graphs are in stats-<section>.js,
// each a list of cards:
//
//   { id, wide, height,             height is kept free until the card draws
//     title(ctx), note(ctx),        plain text
//     uses: ['period', …],          the state it depends on; changing that redraws it
//     draw(el, ctx) }               fills el; may return { head, rows } for "Show numbers"
//
//   ctx: m      the decoded stats.json        totals  dailyTotals(m)
//        base   day index the period starts from      from  the first day after it
//        label  "in the last 90 days", or "since …"   w     width in px
//        state, set(patch), open(cardId), choose(clubId)
import { decode, baseIndex, dailyTotals, defaultClub, sinceText, parseHash } from './stats-data.js';
import { esc, table, initTooltip } from './stats-draw.js';
import { top, cards as world } from './stats-world.js';
import { cards as clubs } from './stats-clubs.js';
import { cards as rivals } from './stats-rivals.js';
import { cards as hexes } from './stats-hexes.js';
import { cards as myClub } from './stats-myclub.js';

const $ = (id) => document.getElementById(id);

// Data: this repo on GitHub, or ?data=<url on this site> to test locally — never another
// site, so a crafted link can't feed the page data (the same rule as the map's).
const DATA = (() => {
  const q = new URLSearchParams(location.search).get('data');
  const u = q && new URL(q, location.href);
  return u && u.origin === location.origin ? u.href : 'https://raw.githubusercontent.com/radimklaska/floaty_territory_history/main/';
})();

const PERIODS = [[30, '30 days'], [90, '90 days'], [Infinity, 'All']];
const SECTIONS = [
  { id: 'growth', link: 'Growth', title: 'Is Floaty growing?', text: 'The whole world, all clubs together.', cards: world },
  { id: 'clubs', link: 'Clubs', title: 'Who is winning?', text: 'Who holds the most, who grows fastest, and who rides every day.', cards: clubs },
  { id: 'rivalries', link: 'Rivalries', title: 'Who is fighting whom?', text: (m) => `${m.survival.captures.toLocaleString('en-US')} takeovers so far.`, cards: rivals },
  { id: 'hexagons', link: 'Hexagons', title: 'Which hexagons matter most?', text: 'What only a daily archive can tell: Floaty itself shows just the present.', cards: hexes },
  { id: 'my-club', link: 'My club', title: 'What about my club?', text: 'Every club has a profile.', cards: myClub },
];
const ALL = [top, ...SECTIONS.flatMap((s) => s.cards)];
const state = { period: 90, duel: null, club: null, missing: false };   // missing: the link named an unknown club
const REMEMBERED = 'floaty-stats-club';
let m, totals;

const cardEl = (card) => $(`g-${card.id.toLowerCase()}`);
const viz = (card) => cardEl(card).querySelector('.viz');

function context(card) {
  const base = baseIndex(m.days.map((d) => d.date), state.period);
  return { m, totals, base, from: Math.min(base + 1, m.days.length - 1), label: sinceText(m, state.period), w: Math.floor(viz(card).clientWidth), state, set, open, choose };
}

const cardHtml = (c) => `<article class="card${c.wide ? ' wide' : ''}" id="g-${c.id.toLowerCase()}"><h3></h3><p class="note"></p><div class="viz" style="min-height:${c.height}px"></div></article>`;

function draw(card) {
  const el = cardEl(card), box = viz(card), ctx = context(card);
  if (!ctx.w) return;
  let numbers;
  try {
    el.querySelector('h3').textContent = card.title(ctx);
    el.querySelector('.note').textContent = card.note?.(ctx) ?? '';
    numbers = card.draw(box, ctx);
    for (const s of box.querySelectorAll('svg:not([aria-hidden])')) {
      if (!s.querySelector('a, [role=button]')) { s.setAttribute('role', 'img'); s.setAttribute('aria-label', card.title(ctx)); }
    }
  } catch (e) {
    console.error(`${card.id}:`, e);
    box.innerHTML = '<p class="broken">This graph couldn\'t be drawn.</p>';
  }
  box.style.minHeight = '';
  box.dataset.drawn = ctx.w;
  let details = el.querySelector('details');
  if (!numbers) { details?.remove(); return; }
  if (!details) {
    el.insertAdjacentHTML('beforeend', '<details><summary>Show numbers</summary><div class="scroll" tabindex="0"></div></details>');
    details = el.querySelector('details');
  }
  details.querySelector('.scroll').innerHTML = table(numbers.head, numbers.rows);
}

// cards draw when they are about to come into view, and again when their width changes
const soon = new IntersectionObserver((entries) => {
  for (const e of entries) if (e.isIntersecting) { const c = ALL.find((x) => viz(x) === e.target); if (!e.target.dataset.drawn) draw(c); soon.unobserve(e.target); }
}, { rootMargin: '600px' });
const resized = new ResizeObserver((entries) => {
  for (const e of entries) { const { drawn } = e.target.dataset; if (drawn && +drawn !== Math.floor(e.target.clientWidth)) draw(ALL.find((x) => viz(x) === e.target)); }
});

function set(patch) {
  Object.assign(state, patch);
  for (const c of ALL) if (viz(c).dataset.drawn && c.uses?.some((k) => k in patch)) draw(c);
}

// Scroll to a section or card. Everything above it draws first, so that nothing moves it
// away afterwards.
function show(el) {
  for (const c of ALL) {
    if (!viz(c).dataset.drawn && (el.contains(cardEl(c)) || el.compareDocumentPosition(cardEl(c)) & Node.DOCUMENT_POSITION_PRECEDING)) draw(c);
  }
  el.scrollIntoView();
}
const open = (cardId) => show($(`g-${cardId.toLowerCase()}`));

// the visitor picked a club: link to it and remember it
function choose(id) {
  history.replaceState(null, '', `#c=${encodeURIComponent(id)}`);
  try { localStorage.setItem(REMEMBERED, id); } catch { /* storage is off: only the link keeps it */ }
  set({ club: id, missing: false });
}
function initialClub() {
  let id = null;
  try { id = localStorage.getItem(REMEMBERED); } catch { /* storage is off */ }
  return m.clubs.some((c) => c.id === id) ? id : defaultClub(m).id;
}

function followHash() {
  const { section, club } = parseHash(location.hash);
  if (club) {
    const known = m.clubs.some((c) => c.id === club);
    set({ club: known ? club : state.club, missing: !known });
    open('P1');
  } else if (section) show($(section));
}

function build() {
  $('loading').remove();
  $('asof').append(` As of ${new Date(m.days.at(-1).date).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })}.`);
  $('top').innerHTML = `<div class="grid">${cardHtml(top)}</div>`;
  $('main').innerHTML = SECTIONS.map((s) => `<section id="${s.id}"><h2>${esc(s.title)}</h2><p class="muted">${esc(typeof s.text === 'function' ? s.text(m) : s.text)}</p><div class="grid">${s.cards.map(cardHtml).join('')}</div></section>`).join('');
  const nav = document.querySelector('nav');
  nav.innerHTML = SECTIONS.map((s) => `<a href="#${s.id}">${esc(s.link)}</a>`).join('');
  nav.onclick = (e) => {
    const a = e.target.closest('a');
    if (!a || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();                                          // also works when the link is already in the URL
    history.pushState(null, '', a.hash);
    followHash();
  };
  $('period').innerHTML = PERIODS.map(([n, label]) => `<button type="button" aria-pressed="${n === state.period}">${label}</button>`).join('');
  [...$('period').children].forEach((b, i) => {
    b.onclick = () => {
      for (const o of $('period').children) o.setAttribute('aria-pressed', o === b);
      set({ period: PERIODS[i][0] });
    };
  });
  const fixed = m.clubs.reduce((n, c) => n + c.fix, 0);
  if (fixed) $('fixnote').textContent = `${fixed.toLocaleString('en-US')} hexagons, mostly in Taiwan, South Florida and Buenos Aires, only became visible when the snapshots were fixed on 20 November 2026. Except in the total, they count as held from the start, so they don't show up as new claims or new clubs.`;
  $('bar').hidden = $('foot').hidden = false;
  for (const c of ALL) { soon.observe(viz(c)); resized.observe(viz(c)); }
  state.club = initialClub();
  addEventListener('hashchange', followHash);
  followHash();
}

function problem(what, retry) {
  $('main').innerHTML = `<div id="problem" role="alert"><p>${esc(what)}</p><button type="button" class="go">Try again</button></div>`;
  $('problem').querySelector('button').onclick = retry;
}

async function load() {
  $('main').innerHTML = '<p class="muted" id="loading" style="padding:40px 0">Loading the numbers…</p>';
  if (!window.d3) return problem("The drawing library couldn't be loaded.", () => location.reload());
  try {
    const r = await fetch(DATA + 'stats.json');
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    m = decode(await r.json());
    totals = dailyTotals(m);
  } catch (e) {
    console.warn(e);
    return problem("The stats couldn't be loaded. Check your connection, or try again in a minute.", load);
  }
  build();
}

initTooltip($('tip'));
load();
