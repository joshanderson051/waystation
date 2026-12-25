// ============================================================
// PORT SOLACE v2 — ui/format.js
// Engineer H. Source of truth: DESIGN2.md 2.3 (type roles), 2.6 (counters),
// DESIGN.md 6.0 (icon library), 6.2 (tickers).
//
// Shared helpers for every ui/* file: DOM shortcuts, escaping, typographic
// glyphs, number and time formatting, the v2 UI icon additions (registered
// into the art.js ICONS library at load so Icons.svg stays the only icon
// renderer), and Counter: tweened numeric readouts in one shared rAF loop.
//
// Exports (globals): $, $$, esc, GLYPH, UI_ICONS, icon, Fmt, Counter, Motion
// ============================================================
'use strict';

// ------------------------------------------------------------
// 1. DOM shortcuts and escaping
// ------------------------------------------------------------
const $ = sel => document.querySelector(sel);
const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
const esc = str => String(str == null ? '' : str).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));

// Plain glyphs the three faces carry (never emoji)
const GLYPH = { mid: '·', up: '▲', down: '▼', sq: '■', minus: '−', times: '×', arrow: '→', half: '½' };

// ------------------------------------------------------------
// 2. Icons: v2 additions in the art.js grammar (24x24, 1.5 stroke, round
//    joins, content within 2..22). Registered into ICONS when the library
//    is present so Icons.svg / Icons.path render them; `icon()` falls back
//    to an equivalent inline renderer when art.js is absent (harness).
// ------------------------------------------------------------
const UI_ICONS = {
  // premium currency: two crossed orbits around a core
  am:          { d: 'M4.21 16.5A9 3.5 -30 1 0 19.79 7.5A9 3.5 -30 1 0 4.21 16.5Z M4.21 7.5A9 3.5 30 1 0 19.79 16.5A9 3.5 30 1 0 4.21 7.5Z M13.5 12a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0Z' },
  // command rail
  build:       { d: 'M4 4h16v16H4Z M12 8.5v7 M8.5 12h7' },
  station:     { d: 'M12 2.5 20.23 7.25v9.5L12 21.5l-8.23-4.75v-9.5Z M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z M12 11.75v.5' },
  fleet:       { d: 'M3 12 20.5 4.5l-4 7.5 4 7.5Z M3 12h13.5' },
  expeditions: { d: 'M12 2.5c3 2.5 4.5 6.5 4.5 10.5v3H7.5V13C7.5 9 9 5 12 2.5Z M7.5 13 4.5 16v3.5L8 17.5 M16.5 13l3 3v3.5L16 17.5 M10 19.5h4 M12 9.75v.5' },
  map:         { d: 'M7 17.5a1.5 1.5 0 1 0-3 0 1.5 1.5 0 0 0 3 0Z M13.5 6.5a1.5 1.5 0 1 0-3 0 1.5 1.5 0 0 0 3 0Z M20.5 14a1.5 1.5 0 1 0-3 0 1.5 1.5 0 0 0 3 0Z M6.3 16.1l4.9-8.3 M13.4 7.4l4.5 5.4 M7 17.1l10.6-3.3' },
  missions:    { d: 'M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z M8.5 12.5 11 15l4.5-5.5' },
  registry:    { d: 'M5 4.5h13a1.5 1.5 0 0 1 1.5 1.5v13.5H6.5A1.5 1.5 0 0 1 5 18Z M5 18a1.5 1.5 0 0 1 1.5-1.5h13 M9 8.5h6 M9 12h4' },
  store:       { d: 'M6 8.5h12l1 12H5Z M9 8.5V7a3 3 0 0 1 6 0v1.5' },
  settings:    { d: 'M4 7h16 M4 12h16 M4 17h16 M9 5v4 M15 10v4 M8 15v4' },
  // status bar and context bar
  bell:        { d: 'M6 17h12l-1.5-2.5V10a4.5 4.5 0 0 0-9 0v4.5Z M10 19.5a2 2 0 0 0 4 0 M12 3.5v2' },
  calendar:    { d: 'M4 6.5h16v14H4Z M4 10.5h16 M8 3.5v4 M16 3.5v4 M12 14.25v.5' },
  focus:       { d: 'M12 4v3 M12 17v3 M4 12h3 M17 12h3 M16.5 12a4.5 4.5 0 1 1-9 0 4.5 4.5 0 0 1 9 0Z' },
  collect:     { d: 'M12 3.5v11 M8 10.5l4 4 4-4 M4 15v4.5h16V15' },
  upgrade:     { d: 'M6 13l6-6 6 6 M6 19l6-6 6 6' },
  skip:        { d: 'M4 6l8 6-8 6Z M13 6l8 6-8 6Z' },
  clock:       { d: 'M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z M12 7.5V12l3 2' },
  chart:       { d: 'M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z M12 6.5l2 3.5 3.5 2-3.5 2-2 3.5-2-3.5L6.5 12l3.5-2Z' },
  keys:        { d: 'M3 7h18v10H3Z M6 10.25v.5 M9.5 10.25v.5 M13 10.25v.5 M16.5 10.25v.5 M7 14h10' },
  export:      { d: 'M12 15V3.5 M8 7.5l4-4 4 4 M4 14v6.5h16V14' },
  import:      { d: 'M12 3.5V15 M8 11l4 4 4-4 M4 14v6.5h16V14' },
  planet:      { d: 'M18 12a6 6 0 1 1-12 0 6 6 0 0 1 12 0Z M4.5 9.8C2.3 11.5 2.6 13.4 5.5 14.3 M19.5 9.8c2.2 1.7 1.9 3.6-1 4.5' },
  travel:      { d: 'M4 8h13l-3-3 M20 16H7l3 3' },
  species:     { d: 'M12 3.5c4.5 0 7.5 3.5 7.5 7.5 0 4.5-4 9.5-7.5 9.5S4.5 15.5 4.5 11c0-4 3-7.5 7.5-7.5Z M8.5 10.5c1.5-.5 2.5.5 2.5 1.5 M15.5 10.5c-1.5-.5-2.5.5-2.5 1.5' },
  artifact:    { d: 'M12 3.5 20.5 10 12 20.5 3.5 10Z M3.5 10h17 M8 10l4 10.5L16 10 M8 10l4-6.5 4 6.5' },
  'chevron-right': { d: 'M9 6l6 6-6 6' },
  xp:          { d: 'M12 20V6 M6 12l6-6 6 6' },
  // A1: territory (plot corners) and achievement rosette
  territory:   { d: 'M4 8V4h4 M16 4h4v4 M20 16v4h-4 M8 20H4v-4 M9 12h6 M12 9v6' },
  award:       { d: 'M12 3.5a5.5 5.5 0 1 1 0 11 5.5 5.5 0 0 1 0-11Z M8.5 13.5 7 21l5-2.5 5 2.5-1.5-7.5 M12 7.75v.5' },
  // A2: cloud save, password visibility, copy, account, tour replay
  cloud:       { d: 'M7 18.5h10a4 4 0 0 0 .6-7.95A5.5 5.5 0 0 0 7 9.6a4.5 4.5 0 0 0 0 8.9Z' },
  eye:         { d: 'M3 12c2.5-4.5 5.5-6.5 9-6.5s6.5 2 9 6.5c-2.5 4.5-5.5 6.5-9 6.5S5.5 16.5 3 12Z M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z' },
  'eye-off':   { d: 'M3 12c2.5-4.5 5.5-6.5 9-6.5 1.4 0 2.7.3 3.9.9 M21 12c-2.5 4.5-5.5 6.5-9 6.5-1.4 0-2.7-.3-3.9-.9 M4 20 20 4 M9.9 14.1a3 3 0 0 1 4.2-4.2' },
  copy:        { d: 'M8 8.5h11v11H8Z M5 15.5V4.5h11' },
  user:        { d: 'M15.5 8a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0Z M5 20.5v-1a6 6 0 0 1 6-6h2a6 6 0 0 1 6 6v1' },
  play:        { d: 'M7 5l11 7-11 7Z' },
  // A4 phone: the status-bar menu and the dock's More button
  menu:        { d: 'M4 7h16 M4 12h16 M4 17h16' },
  more:        { d: 'M4 4h6.5v6.5H4Z M13.5 4H20v6.5h-6.5Z M4 13.5h6.5V20H4Z M13.5 13.5H20V20h-6.5Z' },
};
// A world's own voyages (expeditions) and colonies (planet) icons, in the same grammar, in place of the rocket and the
// ringed planet, which are Port Solace's (it has no GAME_INFO and keeps them)
const WORLD_ICONS = {
  // a galley, a temple
  greece: {
    expeditions: { d: 'M2.5 14h16l2.5-2.5c.5 4.5-1.5 7-5 7H7.5c-2.5 0-4.2-1.5-5-4.5Z M11 14V3.5 M6.5 5h9v6h-9Z M8.5 18.5 7 21 M12.5 18.5 11 21 M16.5 18.5 15 21' },
    planet:      { d: 'M3 8.5 12 3.5l9 5Z M6.5 8.5v9 M10.2 8.5v9 M13.8 8.5v9 M17.5 8.5v9 M5 17.5h14 M3.5 20h17' },
  },
  // a merchantman, a town gate
  rome: {
    expeditions: { d: 'M3 14.5h17c-.5 3.5-2.5 5.5-6 5.5H9c-3.5 0-5.5-2-6-5.5Z M20 14.5c1.7-1 1.7-3 .2-3.7 M11.5 14.5V3 M6 7.5h11l-1.5 4.5h-8Z M8 7.5 11.5 3.5 15 7.5' },
    planet:      { d: 'M3.5 20V5h17v15h-5v-5.5a3.5 3.5 0 0 0-7 0V20Z M3.5 8.5h17' },
  },
  // a junk, a pagoda
  china: {
    expeditions: { d: 'M2.5 14.5 5 20h13.5l3-7-4 1.5Z M11 14.5V3 M11 3.5c4 .5 6.5 3 7 7.5h-7 M11 6h5 M11 8.5h6.5 M8 6.5V11H4.5C4.8 8.8 6 7.3 8 6.5Z' },
    planet:      { d: 'M12 2.5v2 M7 8.5c2.5-.7 4-2 5-4 1 2 2.5 3.3 5 4Z M5 14.5c2.5-.8 3.7-2.5 4-6h6c.3 3.5 1.5 5.2 4 6Z M7 14.5v6 M17 14.5v6 M10.3 20.5v-3h3.4v3 M4 20.5h16' },
  },
  // a river boat, pyramids
  egypt: {
    expeditions: { d: 'M2 11.5c1 5.5 4.5 8 10 8s9-2.5 10-8c-2 2.7-5 3.5-10 3.5s-8-.8-10-3.5Z M12 15V3 M8 4h8l1.5 7h-11Z' },
    planet:      { d: 'M2.5 19.5 10 5l7.5 14.5Z M10 5l2.5 14.5 M14.3 13.3l2-3.3 5.2 9.5h-4' },
  },
  // a canoe and paddle, a stepped temple
  maya: {
    expeditions: { d: 'M2 12c1 5 4.5 7.5 10 7.5S21 17 22 12c-2.5 1.7-5.5 2.3-10 2.3S4.5 13.7 2 12Z M9 14.2 15.3 6 M15.3 6c-.6-1.5.3-3.3 2.2-3.8 1 1.7.3 3.7-1.2 4.5Z' },
    planet:      { d: 'M3 20h18 M4.5 20v-4h15v4 M6.5 16v-4h11v4 M8.5 12V8.5h7V12 M10 8.5v-4h4v4 M10.7 20V8.5 M13.3 20V8.5' },
  },
  // a covered wagon, a homestead
  oldwest: {
    expeditions: { d: 'M4.5 13C3.3 9 4 5.5 6.5 4.5h11C20 5.5 20.7 9 19.5 13 M3 13h18v3H3Z M9.5 4.5V13 M14.5 4.5V13 M9.3 18.7a2.3 2.3 0 1 1-4.6 0 2.3 2.3 0 0 1 4.6 0Z M19.3 18.7a2.3 2.3 0 1 1-4.6 0 2.3 2.3 0 0 1 4.6 0Z' },
    planet:      { d: 'M2.5 12 12 4.5l9.5 7.5 M5 10v10h14V10 M10 20v-5.5h4V20 M16.5 8V4.5H19V10' },
  },
  // a longship, a longhouse
  norse: {
    expeditions: { d: 'M2.5 8C2 14.5 4.5 18.5 9 18.5h6c4.5 0 7-4 6.5-10.5 M2.5 8c.2-1.7 2.3-1.7 2.3 0 M21.5 8c-.2-1.7-2.3-1.7-2.3 0 M3.5 13.5c4.5 1.3 12.5 1.3 17 0 M12 14.3V11 M12 4.5V2.5 M7 4.5h10V11H7Z M10.3 4.5V11 M13.7 4.5V11' },
    planet:      { d: 'M3.5 14.5 13.5 3 M20.5 14.5 10.5 3 M6 12v8h12v-8 M10 20v-4.5h4V20 M3.5 20h17' },
  },
};
if (typeof GAME_INFO !== 'undefined' && GAME_INFO && WORLD_ICONS[GAME_INFO.id]) Object.assign(UI_ICONS, WORLD_ICONS[GAME_INFO.id]);
if (typeof ICONS !== 'undefined' && ICONS) {
  for (const k of Object.keys(UI_ICONS)) if (!Object.prototype.hasOwnProperty.call(ICONS, k)) ICONS[k] = UI_ICONS[k];
}

// ------------------------------------------------------------
// 2b. Art (Addendum A6): the illustrated pack through ARTPACK (js/artpack.js).
//     Every helper returns null / '' when the pack or the id is missing, so a
//     caller keeps its procedural fallback (plates, planets, silhouettes).
// ------------------------------------------------------------
const Art = {
  ok() { return typeof ARTPACK !== 'undefined' && !!ARTPACK && !!ARTPACK.groups && typeof ARTPACK.url === 'function'; },
  has(group, id) { return this.ok() && !!ARTPACK.groups[group] && Array.isArray(ARTPACK.groups[group].ids) && ARTPACK.groups[group].ids.includes(id); },
  // the smallest render at least twice the CSS size (crisp on 2x screens), else the largest the group has
  url(group, id, px) {
    if (!this.has(group, id)) return null;
    const sizes = (ARTPACK.groups[group].sizes || []).slice().sort((a, b) => a - b), want = Math.max(1, Math.round(px || 0)) * 2;
    /*lv:url*/ const u = ARTPACK.url(group, id, sizes.find(s => s >= want) || sizes[sizes.length - 1]);
    return u && String(id).includes('@') ? u.replace('@', '%40') : u;   // as the engine asks for it (stage.js packUrl)
  },
  // <img> markup: width and height set, alt text, lazy unless o.eager (first-screen images); o.fallback comes back when the id has no render
  img(group, id, px, o = {}) {
    const url = this.url(group, id, px); if (!url) return o.fallback || '';
    const w = o.w || px, h = o.h || px;
    return `<img class="art${o.cls ? ' ' + o.cls : ''}" src="${url}" width="${w}" height="${h}" alt="${esc(o.alt == null ? '' : o.alt)}"${o.eager ? '' : ' loading="lazy"'} decoding="async" draggable="false"${o.attrs || ''}>`;
  },
  // img() inside a <picture> whose source, on screens 600 px and wider, offers the group's larger render
  // (ARTPACK.groups.<group>.large, e.g. the 1024 px sector cut) beside the usual one; the browser takes the large one
  // only where o.sizes (the drawn CSS width) times the screen's density needs more than the usual 512. Phones keep the
  // 512 (QA-1218.md: the Map hero drawn 732 px wide on a tablet). Without a large render it is plain img().
  picture(group, id, px, o = {}) {
    const img = this.img(group, id, px, o), url = img && this.url(group, id, px), L = url && ARTPACK.groups[group].large;
    const w = L && +(String(url).match(/\/(\d+)\/[^/]+$/) || [])[1];
    if (!L || !w || L <= w) return img;
    const big = ARTPACK.base + group + '/' + L + '/' + id + '.webp';
    return `<picture class="art-pic"><source media="(min-width: 600px)" srcset="${url} ${w}w, ${big} ${L}w" sizes="${esc(o.sizes || px + 'px')}">${img}</picture>`;
  },
  keyart(small) { return this.ok() && typeof ARTPACK.keyartUrl === 'function' ? ARTPACK.keyartUrl(!!small) : null; },
  rankId(level) { return 'rank_' + String(Math.max(1, Math.min(10, Number(level) || 1))).padStart(2, '0'); },
  tierId(level) { return 'tier_' + Math.max(1, Math.min(5, Number(level) || 1)); },
  achId(tier) { const t = typeof tier === 'string' ? tier.toLowerCase() : (tier >= 3 ? 'gold' : tier === 2 ? 'silver' : 'bronze'); return 'ach_' + (t === 'gold' || t === 'silver' ? t : 'bronze'); },
  // A6.2 render pick for a ship: a named render carried on the ship, then company_class, then the class default
  shipId(ship) {
    if (!ship) return null;
    for (const k of ['render', 'art', 'named']) if (typeof ship[k] === 'string' && this.has('ships', ship[k])) return ship[k];
    const co = `${ship.company}_${ship.cls}`; if (this.has('ships', co)) return co;
    const dflt = { courier: 'kestrel_courier', freighter: 'halvorsen_freighter', hauler: 'halvorsen_hauler', liner: 'aurelian_liner' }[ship.cls] || null;
    return dflt && this.has('ships', dflt) ? dflt : null;
  },
  // a company's flagship: its first class with a render, else any render carrying the company's id
  flagship(companyId) {
    const co = (typeof COMPANIES !== 'undefined' ? COMPANIES : []).find(c => c.id === companyId);
    for (const cls of (co && co.ships) || ['freighter', 'hauler', 'courier', 'liner']) if (this.has('ships', `${companyId}_${cls}`)) return `${companyId}_${cls}`;
    if (!this.ok()) return null;
    return ARTPACK.groups.ships.ids.find(id => id.startsWith(companyId + '_')) || null;
  },
};

// Inline SVG icon through the library; the fallback mirrors Icons.svg exactly.
function icon(id, size = 16, cls = '') {
  if (typeof Icons !== 'undefined' && Icons && typeof Icons.svg === 'function') return Icons.svg(id, size, cls);
  const ic = UI_ICONS[id] || { d: 'M4 4h16v16H4Z' };
  const paint = ic.fill ? 'fill="currentColor" stroke="none"' : 'fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"';
  return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" class="ic${cls ? ' ' + cls : ''}" aria-hidden="true"><path d="${ic.d}" ${paint}/></svg>`;
}

// ------------------------------------------------------------
// 3. Fmt: numbers and time. Real time is wall-clock ms; game time is days.
// ------------------------------------------------------------
const Fmt = {
  n(v) { return Math.round(Number(v) || 0).toLocaleString('en-US'); },
  /*qa:short*/ // the status bar's balances: every digit below a billion, then 1.23B, 45.6T, 1.2Qa, cut (never rounded up)
  short(v) {
    v = Math.round(Number(v) || 0); const a = Math.abs(v);
    if (a < 1e9) return v.toLocaleString('en-US');
    const [div, unit] = a < 1e12 ? [1e9, 'B'] : a < 1e15 ? [1e12, 'T'] : a < 1e18 ? [1e15, 'Qa'] : [1e18, 'Qi'];
    const x = a / div, places = x >= 100 ? 0 : x >= 10 ? 1 : 2, cut = Math.floor(x * 10 ** places) / 10 ** places;
    return (v < 0 ? '-' : '') + cut.toLocaleString('en-US', { minimumFractionDigits: places, maximumFractionDigits: places }) + unit;
  },
  signed(v) { v = Number(v) || 0; return (v >= 0 ? '+' : GLYPH.minus) + Fmt.n(Math.abs(v)); },
  pct(v) { return Math.round((Number(v) || 0) * 100) + '%'; },
  pad2(n) { return String(n).padStart(2, '0'); },
  pad3(n) { return String(n).padStart(3, '0'); },
  day(n) { return 'Day ' + Fmt.pad3(n); },
  grid(r, c) { return `${r + 1}:${Fmt.pad2(c + 1)}`; },
  // live countdown (A1.1): "0:45" and "4:12" under ten minutes, "28 min" under an hour, "4 h 12 m" under a day, "1 d 3 h" beyond
  ms(ms) {
    ms = Math.max(0, Number(ms) || 0);
    const s = Math.round(ms / 1000);
    if (s < 600) return `${Math.floor(s / 60)}:${Fmt.pad2(s % 60)}`;
    const m = Math.floor(s / 60);
    if (m < 60) return `${m} min`;
    const h = Math.floor(m / 60);
    if (h < 24) return `${h} h ${Fmt.pad2(m % 60)} m`;
    return `${Math.floor(h / 24)} d ${h % 24} h`;
  },
  // durations in copy (A1.1): "45 s", "28 min", "4 h 12 min", "4 h", "1 d 3 h", "2 d"
  dur(ms) {
    const sec = Math.round(Math.max(0, ms) / 1000);
    if (sec < 60) return `${sec} s`;
    const m = Math.floor(sec / 60), sr = sec % 60;
    if (m < 10) return sr ? `${m} min ${sr} s` : `${m} min`;
    if (m < 60) return `${m} min`;
    const h = Math.floor(m / 60), r = m % 60;
    if (h < 24) return r ? `${h} h ${r} min` : `${h} h`;
    const d = Math.floor(h / 24), hr = h % 24; return hr ? `${d} d ${hr} h` : `${d} d`;
  },
  ago(ms) {
    const m = Math.round(ms / 60000);
    if (m < 1) return 'moments'; if (m < 60) return `${m} minute${m === 1 ? '' : 's'}`;
    const h = Math.floor(m / 60); if (h < 48) return `${h} hour${h === 1 ? '' : 's'}`;
    return `${Math.floor(h / 24)} days`;
  },
  // ms until the next local midnight (daily reward boundary, 4.8)
  toMidnight(now = Date.now()) { const d = new Date(now); d.setHours(24, 0, 0, 0); return d.getTime() - now; },
  cap(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; },
  aOrAn(name) { return (/^[aeiou]/i.test(name) ? 'an ' : 'a ') + name; },
  plural(n, w, ws) { return `${Fmt.n(n)} ${n === 1 ? w : (ws || w + 's')}`; },
};

// ------------------------------------------------------------
// 4. Motion: reduced-motion resolution (2.6, 8). Settings override > media.
// ------------------------------------------------------------
const Motion = {
  _mq: null, override: 'auto',   // 'auto' | 'reduced' | 'full'
  init() {
    try { this._mq = matchMedia('(prefers-reduced-motion: reduce)'); } catch (e) { this._mq = null; }
    const sync = () => this.apply();
    if (this._mq) { if (this._mq.addEventListener) this._mq.addEventListener('change', sync); else if (this._mq.addListener) this._mq.addListener(sync); }
    this.apply();
  },
  reduced() {
    if (this.override === 'reduced') return true;
    if (this.override === 'full') return false;
    return !!(this._mq && this._mq.matches);
  },
  setOverride(v) { this.override = v || 'auto'; this.apply(); },
  apply() {
    const b = document.body; if (!b) return;
    if (this.reduced()) b.setAttribute('data-motion', 'reduced'); else b.removeAttribute('data-motion');
  },
  // tween budget: 400ms normally, 120ms under reduced motion (2.6)
  dur(ms) { return this.reduced() ? Math.min(120, ms) : ms; },
};

// ------------------------------------------------------------
// 5. Counter: tweened readouts (2.6). One shared rAF loop, easeOutCubic,
//    400ms (120ms reduced). On change the element gets .lit for 600ms plus
//    .up / .down so CSS can flash amber or red (violet for AM via .am).
// ------------------------------------------------------------
const Counter = {
  _items: new Map(),   // el -> { cur, from, to, t0, dur, fmt, active }
  _raf: 0,
  boot: false,         // first value ticks up from 0 over 500ms while body[data-boot]

  set(el, value, fmtFn, o = {}) {
    if (!el) return;
    value = Number(value) || 0;
    const f = typeof fmtFn === 'function' ? fmtFn : Fmt.n;
    let it = this._items.get(el);
    if (!it) {
      it = { cur: value, from: value, to: value, t0: 0, dur: 0, fmt: f, active: false };
      this._items.set(el, it);
      if (this.boot && !Motion.reduced() && Math.abs(value) >= 1) {
        it.cur = it.from = 0; it.to = value; it.dur = 500; it.t0 = performance.now(); it.active = true;
        el.textContent = f(0); this._kick(); return;
      }
      el.textContent = f(value); return;
    }
    it.fmt = f;
    if (it.to === value) { if (!it.active) { const s = f(value); if (el.textContent !== s) el.textContent = s; } return; }
    const dir = value > it.to ? 'up' : 'down';
    it.from = it.cur; it.to = value;
    it.dur = o.ms != null ? o.ms : Motion.dur(400);
    if (!o.quiet) this.lit(el, dir);
    if (it.dur <= 0 || Math.abs(it.to - it.from) < 1) { it.cur = value; it.active = false; el.textContent = f(value); return; }
    it.t0 = performance.now(); it.active = true;
    this._kick();
  },

  // 600ms glow in the readout's hue; re-adding restarts the keyframes
  lit(el, dir) {
    if (!el) return;
    el.classList.remove('lit', 'up', 'down');
    void el.offsetWidth;
    el.classList.add('lit', dir === 'down' ? 'down' : 'up');
    clearTimeout(el._litT);
    el._litT = setTimeout(() => el.classList.remove('lit', 'up', 'down'), 600);
  },

  _kick() { if (!this._raf) this._raf = requestAnimationFrame(t => this._step(t)); },
  _step(now) {
    this._raf = 0;
    let live = 0;
    for (const [el, it] of this._items) {
      if (!it.active) continue;
      if (!el.isConnected) { it.active = false; continue; }
      const p = Math.min(1, (now - it.t0) / it.dur);
      const e = 1 - Math.pow(1 - p, 3);
      it.cur = it.from + (it.to - it.from) * e;
      if (p >= 1) { it.cur = it.to; it.active = false; } else live++;
      el.textContent = it.fmt(it.cur);
    }
    if (live) this._kick();
  },
};
