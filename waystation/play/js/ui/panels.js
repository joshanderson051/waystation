// ============================================================
// PORT SOLACE v2 — ui/panels.js
// Engineer H. Source of truth: DESIGN2.md 5.2 (panels), 7.3 (store panel),
// 4.5–4.10 (the data each panel shows); DESIGN.md 6.1–6.6 (v1 content
// grammar: build cards, QoL, market table, company cards) carried over.
//
// Every panel is Panels.<id>(host, ctx) -> { update(), destroy() }.
//   host : the #panel element (glass frame; this file writes head/body/foot)
//   ctx  : { ui, meta, engine, store, sound, state() } from hud.js
//          ui    = the UI facade plus the panel verbs it exposes (place,
//                  collect, collectAll, skipBuild, upgrade, demolish, travel,
//                  unlock, launch, debrief, instantReturn, claimMission,
//                  purchase, restore, focusCell, focusShip, rename, ...)
//          meta  = the Meta adapter (names fixed in hud.js, section 0)
//          state = () => Sim.state
// Rendering is signature-diffed: update() re-renders only when the HTML
// changes, countdown labels and rings tick in place every 250ms.
//
// Exports (global): Panels, PANEL_DEFS, SILHOUETTES, SECTOR_LOOK
// ============================================================
'use strict';

// Inside a store app (store.js appShell: the App Store, Google Play and Microsoft Store apps) there is no browser, tab or
// site to speak of: the save lives on "this device". Wording that names the place a save is kept asks here.
const IN_STORE_APP = () => { try { return typeof Store !== 'undefined' && !!Store && !!Store.shell; } catch (e) { return false; } };

// Panel registry: order = rail order (settings pinned at the bottom by CSS)
const PANEL_DEFS = [
  { id: 'build', label: 'Build', icon: 'build', key: 'B', hue: 'amber' },
  { id: 'station', label: 'Station', icon: 'station', key: 'S', hue: 'ice' },
  { id: 'market', label: 'Market', icon: 'market', key: 'M', hue: 'amber' },
  { id: 'fleet', label: 'Fleet', icon: 'fleet', key: 'F', hue: 'sage' },
  { id: 'expeditions', label: 'Expeditions', icon: 'expeditions', key: 'E', hue: 'ice' },
  { id: 'map', label: 'Map', icon: 'map', key: 'G', hue: 'ivory' },
  { id: 'missions', label: 'Missions', icon: 'missions', key: 'J', hue: 'amber' },
  { id: 'registry', label: 'Registry', icon: 'registry', key: 'R', hue: 'rose' },
  { id: 'store', label: 'Store', icon: 'store', key: '', hue: 'am' },
  { id: 'settings', label: 'Settings', icon: 'settings', key: '', hue: 'ice', pinned: true },
];

// Sector looks for planet thumbnails and map nodes (4.5); SECTORS[id].theme
// overrides base / rim when present.
const SECTOR_LOOK = {
  home:     { kind: 'rock',   base: '#D9A866', dark: '#8A5A2A', rim: '#FFE9B8', bands: true, caps: true },
  sable:    { kind: 'rock',   base: '#B8793A', dark: '#5A3414', rim: '#E9C27C', storms: true },
  kessler:  { kind: 'belt',   base: '#8C949F', dark: '#3A404A', rim: '#BFC6D0' },
  thessaly: { kind: 'rock',   base: '#2F6FB5', dark: '#12305E', rim: '#BFE8F4', swirls: true },
  marrow:   { kind: 'rock',   base: '#4A1E1E', dark: '#1A0808', rim: '#FF6A3D', lava: true },
  oros:     { kind: 'gas',    base: '#C9A26A', dark: '#6A4A2E', rim: '#FFE1A8', bands: true, rings: true },
  keth:     { kind: 'rock',   base: '#4FA86B', dark: '#1E5A3A', rim: '#CBE2C4', bands: true, caps: true },
  aurelia:  { kind: 'nebula', base: '#7A4CC8', dark: '#2A1250', rim: '#DDB8FF', dwarf: true },
};
// expedition fallbacks by sector order (A1.1) when EXPEDITIONS does not carry them
const EXPEDITION_MINUTES = [30, 60, 120, 240, 360, 480, 720, 1440];
// build times by tier (A1.1) when neither MODULES[id].buildMs nor TIMERS.BUILD_MS exists
const TIER_BUILD_MS = { 1: 90e3, 2: 720e3, 3: 3600e3, 4: 14400e3 };

// 48x48 silhouettes for the Registry (4.10); ids are the HUD's own, data2
// entries map by `silhouette`, by id, else by index so no card is blank.
const SILHOUETTES = {
  ships: {
    courier:   'M24 4l6 14v16l-6 10-6-10V18Z M18 24l-8 6v8l8-4 M30 24l8 6v8l-8-4 M24 14v16',
    freighter: 'M18 6h12l4 8v22l-4 8H18l-4-8V14Z M14 20H8v10h6 M34 20h6v10h-6 M20 12h8 M20 36h8',
    hauler:    'M12 8h24v32H12Z M12 16h24 M12 24h24 M12 32h24 M8 12H4v24h4 M40 12h4v24h-4 M18 40l2 6h8l2-6',
    liner:     'M24 2c6 6 10 16 10 28l-4 12H18l-4-12C14 18 18 8 24 2Z M14 24l-8 10v6l8-6 M34 24l8 10v6l-8-6 M20 14h8 M20 20h8 M20 26h8',
  },
  // the twelve species silhouette ids from COLLECTION.species[].silhouette
  species: {
    dustkin:    'M24 6a6 6 0 1 1 0 12 6 6 0 0 1 0-12Z M12 44c0-12 4-20 12-22 8 2 12 10 12 22Z M19 11h10',
    gardener:   'M24 4a5 5 0 1 1 0 10 5 5 0 0 1 0-10Z M16 44c0-16 3-26 8-28 5 2 8 12 8 28Z M32 20c6-2 10 0 12 4-4 2-8 2-12-4Z',
    foundry:    'M24 4C14 8 10 18 10 44h28C38 18 34 8 24 4Z M16 18h16v4H16Z',
    swimmer:    'M24 4a5 5 0 1 1 0 10 5 5 0 0 1 0-10Z M16 44c0-14 3-22 8-24 5 2 8 10 8 24Z M14 26l-8 6 6 2 M34 26l8 6-6 2',
    nomad:      'M24 4a5 5 0 1 1 0 10 5 5 0 0 1 0-10Z M14 44c0-14 4-22 10-24 6 2 10 10 10 24Z M38 12v32',
    canopy:     'M24 6a4 4 0 1 1 0 8 4 4 0 0 1 0-8Z M24 14v14 M24 20l-10-6 M24 20l10-6 M24 28l-8 14 M24 28l8 14',
    envoy:      'M24 4a6 6 0 1 1 0 12 6 6 0 0 1 0-12Z M14 44c0-14 4-22 10-24 6 2 10 10 10 24Z M10 10a14 4 0 1 0 28 0',
    moth:       'M24 10v30 M24 18c-6-8-14-10-20-6 2 8 10 12 20 10 M24 18c6-8 14-10 20-6-2 8-10 12-20 10 M24 26c-6 0-12 4-14 12 6-2 10-4 14-8 M24 26c6 0 12 4 14 12-6-2-10-4-14-8 M20 10l-4-6 M28 10l4-6',
    tidesinger: 'M6 30c4-8 10-10 14-6s8 4 12-2 8-8 10-4-2 10-8 10-8-4-12 0-8 8-12 8-6-2-4-6Z M8 28l-2-6 M11 27l-1-7',
    ashwalker:  'M8 40l4-14 6 6 6-20 6 20 6-6 4 14Z M20 28l4-8 4 8',
    drifter:    'M24 4a14 14 0 1 1 0 28 14 14 0 0 1 0-28Z M18 32l-2 12 M24 32v12 M30 32l2 12 M18 18h2 M28 18h2',
    warden:     'M24 4C14 8 10 18 10 44h28C38 18 34 8 24 4Z M24 12c-4 0-6 4-6 8 0 5 6 8 6 8s6-3 6-8c0-4-2-8-6-8Z',
  },
  // the sixteen artifact ids from COLLECTION.artifacts
  artifacts: {
    beacon_shard:   'M24 4l8 14-8 26-8-26Z M24 4v40',
    survey_plate:   'M8 10h32v28H8Z M12 14h24v20H12Z M16 20l6 4 6-6 6 8',
    storm_glass:    'M4 24c6-10 12-14 20-14s14 4 20 14c-6 10-12 14-20 14S10 34 4 24Z M24 16a8 8 0 1 0 0 16 8 8 0 0 0 0-16Z M24 21a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z',
    foundry_seal:   'M6 24a18 18 0 1 0 36 0 18 18 0 0 0-36 0Z M12 24a12 12 0 1 0 24 0 12 12 0 0 0-24 0Z M24 16v16 M18 20l12 8 M30 20l-12 8',
    core_fragment:  'M10 14h18l10 10-10 10H10Z M10 14v20 M16 20v8 M22 18v12 M38 24h6 M44 20v8',
    dead_ship_log:  'M10 8h24a4 4 0 0 1 4 4v28H14a4 4 0 0 1-4-4Z M14 40a4 4 0 0 1 0-8h24 M16 14h14 M16 20h10 M16 26h12',
    deep_pearl:     'M24 10a12 12 0 1 0 0 24 12 12 0 0 0 0-24Z M12 40h24 M16 34l-4 6 M32 34l4 6 M18 16c2-2 4-3 6-3',
    tide_compass:   'M6 24a18 18 0 1 0 36 0 18 18 0 0 0-36 0Z M24 8 29 24 24 40 19 24Z M24 20a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z',
    obsidian_idol:  'M18 6h12l2 8-4 4v8l6 6-2 12H16l-2-12 6-6v-8l-4-4Z M22 12h4',
    caravan_ledger: 'M8 8h32v32H8Z M8 16h32 M8 24h32 M8 32h32 M16 8v32',
    ring_lens:      'M24 6a18 18 0 1 0 0 36 18 18 0 0 0 0-36Z M24 14a10 10 0 1 0 0 20 10 10 0 0 0 0-20Z M12 18c4-4 8-6 12-6',
    halo_chime:     'M12 6h24 M18 6v26a6 6 0 0 0 12 0V6 M16 40h16 M24 32v8',
    seed_key:       'M24 4a10 10 0 1 0 0 20 10 10 0 0 0 0-20Z M24 10a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z M24 24v20 M24 34h8 M24 40h6',
    meridian_loom:  'M8 8h32v32H8Z M14 8v32 M20 8v32 M26 8v32 M32 8v32 M8 16h32 M8 24h32 M8 32h32',
    gate_resonator: 'M24 4l10 10-10 30-10-30Z M24 4v40 M8 20c-2 3-2 6 0 9 M40 20c2 3 2 6 0 9',
    first_chart:    'M10 8h28v32H10Z M6 8h4v32H6Z M38 8h4v32h-4Z M18 18l2 2 M28 24l2 2 M22 30l2 2 M20 20l8 4-6 6',
  },
};

// ------------------------------------------------------------
// 1. Shared helpers
// ------------------------------------------------------------
const FAM_FALLBACK = {
  hub: 'hub', dock: 'ops', comms: 'ops', customs: 'ops', security: 'ops', shipyard: 'ops',
  solar: 'power', reactor: 'power', warehouse: 'trade', fuel: 'trade', market: 'trade', bank: 'trade', refinery: 'trade',
  quarters: 'life', cantina: 'life', hydro: 'life', clinic: 'life', habitat: 'life', school: 'life',
  rec: 'culture', plaza: 'culture', menagerie: 'culture', observatory: 'culture', gate: 'culture',
};
const FAM_HUE = { hub: 'var(--ivory)', ops: 'var(--ice)', power: 'var(--gold)', trade: 'var(--amber)', life: 'var(--sage)', culture: 'var(--rose)' };
const KIND_FALLBACK = { mineral: '#8C949F', crop: '--sage', animal: '--rose', made: '--amber' };
const famOf = id => (typeof FAMILY !== 'undefined' && FAMILY && FAMILY[id]) || FAM_FALLBACK[id] || 'hub';
const famHue = id => FAM_HUE[famOf(id)] || 'var(--amber)';
function kindHue(kind) {
  const k = (typeof KIND_COLOR !== 'undefined' && KIND_COLOR && KIND_COLOR[kind]) || KIND_FALLBACK[kind] || '--ink-2';
  return k.startsWith('--') ? `var(${k})` : k;
}
function coHue(id) {
  if (typeof COMPANY_COLOR !== 'undefined' && COMPANY_COLOR && COMPANY_COLOR[id]) return COMPANY_COLOR[id];
  const c = (typeof COMPANIES !== 'undefined' ? COMPANIES : []).find(x => x.id === id);
  return c ? c.color : 'var(--amber)';
}
const coDef = id => (typeof COMPANIES !== 'undefined' ? COMPANIES : []).find(x => x.id === id);
const thr = v => v > 0.75 ? 'good' : v > 0.4 ? 'warn' : 'bad';
const trustCls = t => t > 70 ? 'good' : t > 40 ? 'warn' : 'bad';
const TIER_WORD = { good: 'OK', warn: 'Low', bad: 'Bad' };
const TIER_SHAPE = { good: 'up', warn: 'sq', bad: 'down' };
const MID = GLYPH.mid;

// module meta with 4.2 / 4.3 fallbacks when data.js has not been extended yet
const modRate = (id, lvl = 1) => { const d = MODULES[id]; const base = d.rate != null ? d.rate : (id === 'hub' ? 10 : Math.round(d.cost / 40)); return Math.round(base * Sim.rateMul(lvl)); };
const modBuildMs = (id, sectorIdx = 0) => {
  const d = MODULES[id], T = (typeof TIMERS !== 'undefined' && TIMERS && TIMERS.BUILD_MS) || null;
  const base = d.buildMs != null ? d.buildMs : (T && T[d.tier] != null) ? T[d.tier] : (TIER_BUILD_MS[d.tier] || 90e3);
  const def = sectorList()[sectorIdx], mul = def && def.buildMul ? def.buildMul : (sectorIdx >= 4 ? 1.5 : 1);
  return base * mul;
};
// upgrades take 2x the build time to level 2 and 5x to level 3 (A1.1)
const upgradeMs = (id, toLvl, sectorIdx = 0) => modBuildMs(id, sectorIdx) * (toLvl >= 3 ? 5 : 2);

// sectors in order whether SECTORS is an array or an id-keyed object
function sectorList() {
  if (typeof SECTORS === 'undefined' || !SECTORS) return [];
  return Array.isArray(SECTORS) ? SECTORS : Object.keys(SECTORS).map(k => Object.assign({ id: k }, SECTORS[k]));
}
const sectorIndex = id => Math.max(0, sectorList().findIndex(s => s.id === id));

// A5 livery preview: the hub, three trusses and three plates in the livery's strip / seam / rim / hubCore; family hues stay on the silhouettes
function liveryPreviewSvg(l) {
  const fam = ['var(--ice)', 'var(--amber)', 'var(--sage)'], hull = 'var(--hull)', edge = 'var(--hull-edge)';
  const strip = i => (!l.strip || l.strip === 'family') ? fam[i] : esc(l.strip);
  const plate = (x, i) => `<g transform="translate(${x} 8)"><rect x="0" y="0" width="48" height="48" rx="6" fill="${hull}" stroke="var(--hull-rim)"/><rect x="8" y="4" width="32" height="3" rx="1" fill="${strip(i)}"/><rect x="12" y="14" width="24" height="24" rx="4" fill="${fam[i]}" fill-opacity=".55" stroke="${fam[i]}" stroke-width="1.5"/></g>`;
  const truss = x => `<rect x="${x}" y="28" width="26" height="8" fill="var(--truss)" stroke="${edge}"/><line x1="${x + 4}" y1="32" x2="${x + 22}" y2="32" stroke="${esc(l.seam || '#8FD3E8')}" stroke-width="1.5" stroke-opacity=".9"/>`;
  const rim = esc(l.rim || '#F3E9D6'), core = esc(l.hubCore || '#F3E9D6');
  const hex = Array.from({ length: 6 }, (_, k) => { const a = -Math.PI / 2 + k * Math.PI / 3; return `${(34 + Math.cos(a) * 26).toFixed(1)},${(32 + Math.sin(a) * 26).toFixed(1)}`; }).join(' ');
  return `<svg class="livery-svg" viewBox="0 0 300 64" preserveAspectRatio="xMidYMid meet" aria-hidden="true">` +
    `<polygon points="${hex}" fill="${hull}" stroke="${rim}" stroke-width="2"/><circle cx="34" cy="32" r="21" fill="none" stroke="var(--ice)" stroke-opacity=".6"/><circle cx="34" cy="32" r="13" fill="none" stroke="${rim}" stroke-width="1.5"/>` +
    `<circle cx="34" cy="32" r="9" fill="${core}" fill-opacity=".25"/><circle cx="34" cy="32" r="3.5" fill="${core}"/>` +
    truss(62) + plate(90, 0) + truss(140) + plate(168, 1) + truss(218) + plate(246, 2) + '</svg>';
}

// 5.4 / 2.5 shelf: label on the rule, mono tag right; `tag` is HTML, `label` escaped
function shelf(label, tag, o = {}) {
  const cls = ['shelf', o.first ? 'first' : '', o.cls || ''].filter(Boolean).join(' ');
  const hue = o.hue ? ` style="--hue:${o.hue}"` : '';
  const tagHtml = tag == null ? '' : `<span class="shelf-tag${o.tagCls ? ' ' + o.tagCls : ''}">${tag}</span>`;
  return `<h3 class="${cls}"${hue}${o.attrs || ''}><span class="shelf-label">${esc(label)}</span>${tagHtml}</h3>`;
}
// SVG progress ring (2.5): 2px track, 3px arc, rounded caps; pct 0..1
// timer = { until, total } makes the arc live (tickTimers drives the offset); otherwise pct is static
function ring(pct, size = 44, hue = 'var(--ice)', inner = '', timer = null) {
  const r = (size - 4) / 2, c = 2 * Math.PI * r, p = Math.max(0, Math.min(1, pct || 0));
  const live = timer ? ` data-until="${Math.round(timer.until)}" data-total="${Math.round(timer.total)}"` : '';
  return `<span class="ring" style="--size:${size}px;--hue:${hue}"><svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" aria-hidden="true">` +
    `<circle class="ring-track" cx="${size / 2}" cy="${size / 2}" r="${r}"/>` +
    `<circle class="ring-arc" cx="${size / 2}" cy="${size / 2}" r="${r}" stroke-dasharray="${c.toFixed(2)}" stroke-dashoffset="${timer ? c.toFixed(2) : (c * (1 - p)).toFixed(2)}" data-c="${c.toFixed(2)}"${live}/></svg>` +
    (inner ? `<span class="ring-in">${inner}</span>` : '') + `</span>`;
}
// a segmented bar: 20 segments, filled round(v*20), hue by class
const segBar = (v, cls) => `<span class="segbar ${cls || ''}" style="--n:${Math.round(Math.max(0, Math.min(1, v)) * 20)}"></span>`;
const pips = (power) => {
  const ap = Math.abs(power), n = Math.min(6, ap);
  let h = '';
  if (ap > 6) h += `<span class="pnum">${power > 0 ? '+' : GLYPH.minus}${ap}</span>`;
  h += (power > 0 ? '<i class="pip"></i>' : '<i class="pip off"></i>').repeat(n);
  return `<span class="pips">${h}</span>`;
};
// A6.3: the module render (modules/256 at 64px) on the family plate; the glyph plate stays as the fallback
const plate = (id, size = 22) => { const img = Art.img('modules', id, 64, { alt: MODULES[id] ? MODULES[id].name : id }); return `<span class="plate${img ? ' art-plate' : ''}" style="--hue:${famHue(id)}">${img || icon(id, size)}</span>`; };
const countdown = (until, cls = '') => `<span class="num cd ${cls}" data-until="${Math.round(until)}"></span>`;   // text filled by tickTimers
/*lv:ticks*/ // a level reads as a metal everywhere: bronze, silver, gold (the same as the pin on the building's roof)
const LVL_METAL = ['', 'Bronze', 'Silver', 'Gold'];
// levels 4 to 10 (GRADES, data2.js) carry their grade's mark in place of the ticks: a star, a crown, then the diamond of level 10
const gradeName = lvl => (lvl > 3 ? GRADES.names[Math.min(2, Math.floor((lvl - 4) / 3))] : '');
const lvlTicks = lvl => lvl > 3 ? `<span class="lvl t${lvl > 9 ? 4 : (lvl - 4) % 3 + 1} g${Math.min(3, Math.floor((lvl - 1) / 3))}" title="Level ${lvl} ${GLYPH.mid} ${esc(gradeName(lvl))}"><b class="lvl-medal"></b><span class="lvl-n">L${lvl}</span></span>`
  : `<span class="lvl t${lvl}" title="Level ${lvl} ${GLYPH.mid} ${LVL_METAL[lvl] || ''}"><b class="lvl-medal"></b>${[1, 2, 3].map(i => `<i class="${i <= lvl ? 'on' : ''}"></i>`).join('')}<span class="lvl-n">L${lvl}</span></span>`;
// the art id for a building at a level: that level's own picture when the pack has it, else the level below's, else the first
// what the next level gives, in one plain line (the building sheet)
// a rate before and after: one decimal where the smaller is under 20 a minute, so the figures agree with the % beside them
const rateTxt = (v, low = v) => (low < 20 ? String(+v.toFixed(1)) : Fmt.n(v));
function gainLine(m, up, rate) {
  const n = up.next, pct = rate > 0 ? Math.round((n.rate / rate - 1) * 100) : 0, out = [];
  if (pct > 0) out.push(`+${pct}% income`);
  else if (!(rate > 0) && (MODULES[m.id] || {}).rate > 0) out.push(`+${Math.round((Sim.rateMul(n.lvl) / Sim.rateMul(up.lvl) - 1) * 100)}% income once staffed`);   // no workers yet: 0 now and 0 after
  if (n.kind === 'dock' && n.effect) out.push('ships served faster');
  else if (n.kind === 'capacity' && n.effect) out.push('more room');
  else if (n.kind === 'power' && n.effect) out.push('more power');
  if (m.id === 'hub' && n.lvl > 3) return `Level ${n.lvl} gives ${out.join(', ')} and lets every module here reach level ${n.lvl}.`;
  if (gradeName(n.lvl) !== gradeName(up.lvl)) out.push(`the ${gradeName(n.lvl)} mark`);
  return `Level ${n.lvl} gives ${out.length > 1 ? `${out.slice(0, -1).join(', ')} and ${out[out.length - 1]}` : out[0] || 'a better building'}.`;
}
const lvlArtId = (id, lvl) => { for (let n = lvl || 1; n > 1; n--) if (Art.url('modules', `${id}@${n}`, 64)) return `${id}@${n}`; return id; };

let _svgSeq = 0;
// darken a hex colour toward black by k (0..1) for terminators and bands
function shade(hex, k) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim()); if (!m) return hex;
  const n = parseInt(m[1], 16), f = v => Math.round(v * (1 - k)).toString(16).padStart(2, '0');
  return '#' + f((n >> 16) & 255) + f((n >> 8) & 255) + f(n & 255);
}
// Sector planet thumbnail (4.5 themes): a disc with terminator, rim glow and the theme's feature.
// SECTORS[id].theme.planet { kind, color, rim, bands, caps, storms, swirls, cracks, rings, dwarf, none } wins over SECTOR_LOOK.
function planetSvg(id, size = 56, def) {
  const look = Object.assign({}, SECTOR_LOOK[id] || SECTOR_LOOK.home);
  const th = def && def.theme && def.theme.planet && typeof def.theme.planet === 'object' ? def.theme.planet : null;
  if (th) {
    if (th.color) { look.base = th.color; look.dark = shade(th.color, .6); }
    if (th.rim) look.rim = th.rim;
    if (th.none || th.kind === 'none') look.kind = 'belt'; else if (th.kind === 'gas') look.kind = 'gas'; else if (th.dwarf || th.kind === 'dwarf') look.kind = 'nebula'; else look.kind = 'rock';
    for (const k of ['bands', 'caps', 'storms', 'swirls', 'rings', 'dwarf']) if (th[k] != null) look[k] = !!th[k];
    if (th.cracks != null) look.lava = !!th.cracks;
    if (look.kind === 'nebula') { look.base = (def.theme.nebula && def.theme.nebula[1]) || look.base; look.rim = th.rim || look.rim; }
  }
  const u = 'p' + (++_svgSeq), c = size / 2, R = size * 0.36;
  let body = '';
  if (look.kind === 'belt') {
    const rocks = [[.3, .45, .11], [.52, .3, .07], [.68, .55, .13], [.42, .7, .08], [.78, .3, .05], [.22, .72, .05], [.6, .78, .06]];
    body = rocks.map(([x, y, r]) => `<circle cx="${(x * size).toFixed(1)}" cy="${(y * size).toFixed(1)}" r="${(r * size).toFixed(1)}" fill="url(#${u}g)"/>`).join('');
  } else if (look.kind === 'nebula') {
    body = `<ellipse cx="${c}" cy="${c}" rx="${R * 1.3}" ry="${R * .9}" fill="url(#${u}n)" transform="rotate(-25 ${c} ${c})"/>` +
      `<ellipse cx="${c * .9}" cy="${c * 1.1}" rx="${R * .9}" ry="${R * .5}" fill="url(#${u}n)" opacity=".7" transform="rotate(20 ${c} ${c})"/>` +
      (look.dwarf ? `<circle cx="${c * 1.15}" cy="${c * .85}" r="${size * .055}" fill="#FFFFFF"/><circle cx="${c * 1.15}" cy="${c * .85}" r="${size * .11}" fill="#FFFFFF" opacity=".25"/>` : '');
  } else {
    body = `<circle cx="${c}" cy="${c}" r="${R}" fill="url(#${u}g)"/>`;
    if (look.bands) body += `<path d="M${c - R * .98} ${c - R * .3}q${R} ${R * .25} ${R * 1.96} 0 M${c - R * .9} ${c + R * .25}q${R} ${R * .2} ${R * 1.8} 0 M${c - R * .7} ${c + R * .6}q${R * .7} ${R * .15} ${R * 1.4} 0" stroke="${look.dark}" stroke-width="${size * .035}" fill="none" opacity=".55" stroke-linecap="round"/>`;
    if (look.caps) body += `<ellipse cx="${c}" cy="${c - R * .82}" rx="${R * .5}" ry="${R * .14}" fill="#FFFFFF" opacity=".55"/>`;
    if (look.swirls) body += `<path d="M${c - R * .6} ${c - R * .2}c${R * .3} -${R * .3} ${R * .7} -${R * .1} ${R * .9} ${R * .2} M${c - R * .4} ${c + R * .45}c${R * .3} -${R * .25} ${R * .6} -${R * .05} ${R * .8} ${R * .15}" stroke="#FFFFFF" stroke-width="${size * .03}" fill="none" opacity=".6" stroke-linecap="round"/>`;
    if (look.storms) body += `<circle cx="${c + R * .3}" cy="${c + R * .2}" r="${R * .22}" fill="${look.rim}" opacity=".5"/><circle cx="${c - R * .35}" cy="${c - R * .3}" r="${R * .14}" fill="${look.rim}" opacity=".4"/>`;
    if (look.lava) body += `<path d="M${c - R * .7} ${c + R * .1}l${R * .4} -${R * .3} ${R * .3} ${R * .4} ${R * .5} -${R * .2} M${c - R * .2} ${c + R * .7}l${R * .3} -${R * .4} ${R * .4} ${R * .2}" stroke="${look.rim}" stroke-width="${size * .03}" fill="none" stroke-linecap="round" opacity=".9"/>`;
    if (look.rings) body += `<ellipse cx="${c}" cy="${c}" rx="${R * 1.55}" ry="${R * .32}" stroke="${look.rim}" stroke-width="${size * .04}" fill="none" opacity=".75" transform="rotate(-18 ${c} ${c})"/>`;
    body += `<circle cx="${c}" cy="${c}" r="${R}" fill="url(#${u}t)"/>`;
  }
  return `<svg class="planet" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" aria-hidden="true"><defs>` +
    `<radialGradient id="${u}g" cx="38%" cy="35%" r="70%"><stop offset="0" stop-color="${look.rim}" stop-opacity=".9"/><stop offset=".35" stop-color="${look.base}"/><stop offset="1" stop-color="${look.dark}"/></radialGradient>` +
    `<linearGradient id="${u}t" x1="0" y1="0" x2="1" y2="1"><stop offset=".45" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".7"/></linearGradient>` +
    `<radialGradient id="${u}n" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="${look.rim}" stop-opacity=".9"/><stop offset=".5" stop-color="${look.base}" stop-opacity=".6"/><stop offset="1" stop-color="${look.base}" stop-opacity="0"/></radialGradient>` +
    `</defs><circle cx="${c}" cy="${c}" r="${R * 1.12}" fill="${look.rim}" opacity="${look.kind === 'rock' || look.kind === 'gas' ? '.14' : '0'}"/>${body}</svg>`;
}
// 48px silhouette card art; `found` draws in hue, else a dark ghost
function silhouette(group, idOrItem, index, found, hue) {
  const set = SILHOUETTES[group] || SILHOUETTES.artifacts, keys = Object.keys(set);
  const item = typeof idOrItem === 'object' ? idOrItem : { id: idOrItem };
  const key = (item.silhouette && set[item.silhouette]) ? item.silhouette : (item.cls && set[item.cls]) ? item.cls : set[item.id] ? item.id : keys[(index || 0) % keys.length];
  return `<svg class="sil${found ? ' found' : ''}" viewBox="0 0 48 48" width="48" height="48" aria-hidden="true" style="--hue:${hue || 'var(--ivory)'}"><path d="${set[key]}"/></svg>`;
}
// A6.3 sector art (sectors/256 clipped to a circle) with the procedural planet as the fallback
function sectorArt(id, def, size, cls = 'round') { return Art.img('sectors', id, size, { alt: (def && def.name) || id, cls, fallback: planetSvg(id, size, def) }); }

// Signature-diffed render that keeps the scroll position and staggers rows on first paint (2.2).
// Live values (countdowns, rings, hopper banks) are filled by tickTimers right after the paint and
// every 250ms after that, so a ticking number never forces a whole-panel re-render.
/*qa:H3paint*/ // A repaint replaces every control in the panel body, so two things have to survive it:
//  - a press. A click only lands when the press and the release meet the same element, so while a mouse, a pen or a
//    finger is down inside the body the repaint waits; the panel's next update, a quarter of a second later, does it.
//  - the keyboard's place. Someone moving through the panel with Tab keeps the control they are on, and a box keeps
//    what is in it unless the new HTML gives that box another value.
// Hands also tells the HUD how the player is steering (hud.js onKey: Space on a control reached with Tab presses it;
// Space after a mouse click is the pause key).
const Hands = { down: null, at: 0, keys: false, held() { return !!this.down && Date.now() - this.at < 10000; } };   // held: a finger or button is down now (a press whose end was never heard counts for 10 s only)
if (typeof document !== 'undefined' && document.addEventListener) {
  const up = () => { Hands.down = null; };
  document.addEventListener('pointerdown', e => { Hands.down = e.target; Hands.at = Date.now(); Hands.keys = false; }, true);
  document.addEventListener('pointerup', up, true);
  document.addEventListener('pointercancel', up, true);
  document.addEventListener('pointermove', e => { if (Hands.down && e.pointerType === 'mouse' && !e.buttons) up(); }, true);   // let go outside the window
  document.addEventListener('keydown', e => { if (e.key === 'Tab') Hands.keys = true; }, true);
  window.addEventListener('blur', up);
}
// what a control is, apart from how it looks, and where it sits: enough to find the same one in the new HTML
const ctlSig = n => { let s = `${n.tagName}#${n.id}`; for (const a of n.attributes) if (a.name.startsWith('data-') || a.name === 'name' || a.name === 'type' || a.name === 'role' || a.name === 'href') s += `|${a.name}=${a.value}`; return s; };
const ctlMark = (n, root) => {
  const sig = ctlSig(n), path = []; let nth = 0;
  for (const c of root.getElementsByTagName(n.tagName)) { if (c === n) break; if (ctlSig(c) === sig) nth++; }
  for (let x = n; x && x !== root; x = x.parentElement) path.unshift(Array.prototype.indexOf.call(x.parentElement.children, x));
  return { tag: n.tagName, sig, nth, path };
};
const ctlFind = (root, m) => {
  let k = 0;
  for (const c of root.getElementsByTagName(m.tag)) if (ctlSig(c) === m.sig && k++ === m.nth) return c;
  let n = root; for (const i of m.path) { n = n.children[i]; if (!n) return null; }
  return n !== root && n.tagName === m.tag ? n : null;
};
function paint(el, html, store, key, meta) {
  if (!el) return false;
  if (store[key] === html && store.__last === key) return false;   // same key and same HTML: nothing to do; a different key (tab) always repaints
  if (Hands.held() && el.contains(Hands.down)) return false;   // a control in here is being pressed
  const first = store[key] == null, same = !first && store.__last === key;
  store[key] = html; store.__last = key;
  const scroll = el.scrollTop;
  const act = document.activeElement, inside = !!act && act !== el && el.contains(act), typing = inside && /^(INPUT|TEXTAREA|SELECT)$/.test(act.tagName);
  const focus = inside && same && (Hands.keys || typing) ? ctlMark(act, el) : null;
  let sel = null; if (focus && typing) { try { if (act.selectionStart != null) sel = [act.selectionStart, act.selectionEnd]; } catch (e) { /* a number box has no selection */ } }
  const boxes = [];
  if (same) for (const f of el.querySelectorAll('input, textarea')) if (f.type !== 'checkbox' && f.type !== 'radio' && f.value !== f.defaultValue) boxes.push({ m: ctlMark(f, el), value: f.value, def: f.defaultValue });
  el.innerHTML = html;
  for (const b of boxes) { const f = ctlFind(el, b.m); if (f && f.defaultValue === b.def) f.value = b.value; }
  if (focus) {
    const f = ctlFind(el, focus);
    if (f && !f.disabled && typeof f.focus === 'function') { f.focus({ preventScroll: true }); if (sel) { try { f.setSelectionRange(sel[0], sel[1]); } catch (e) { /* not a text box */ } } }
    else el.focus({ preventScroll: true });
  } else if (inside && Hands.keys) el.focus({ preventScroll: true });   // another view: the keyboard stays in the panel
  if (first) {
    let i = 0;
    for (const ch of el.children) {
      ch.style.setProperty('--i', String(i++)); ch.classList.add('row-in');
      // drop the finished animation: a retained fill-mode keeps a compositor layer that paints stale under glass
      const done = () => ch.classList.remove('row-in');
      ch.addEventListener('animationend', done, { once: true });
      setTimeout(done, 1200);
    }
  }
  el.scrollTop = scroll;
  tickTimers(el, meta);
  return true;
}
// The building tapped on the map, in a panel with a card for each of its buildings (the resort's, the specialties'): its card
// is ringed (.is-picked, style.css) and brought into view. Set before the panel opens; gone when it closes. For a few
// seconds the card is kept in view (the Look inside buttons may still be coming and move it), until the player scrolls.
const CardPick = {
  panel: '', id: '', until: 0,
  set(panel, id) { this.panel = id ? panel : ''; this.id = id || ''; this.until = id ? Date.now() + 4000 : 0; },
  clear(panel) { if (this.panel === panel) this.set('', ''); },
  is(panel, id) { return !!id && this.panel === panel && this.id === id; },
  watch(body) { for (const ev of ['pointerdown', 'wheel', 'keydown']) body.addEventListener(ev, () => { this.until = 0; }, { passive: true }); },
  // after each render. Offsets, not screen boxes: the panel is still sliding in. Only the panel scrolls, never the page
  show(body, panel) {
    if (this.panel !== panel || Date.now() > this.until) return;
    const el = body.querySelector('.is-picked'); if (!el) return;
    const top = el.offsetTop - (el.offsetParent === body ? 0 : body.offsetTop);
    if (top < body.scrollTop || top + el.offsetHeight > body.scrollTop + body.clientHeight) body.scrollTop = Math.max(0, top - 12);
  },
};
// Live readouts between renders: [data-until] countdowns, .ring-arc[data-until] arcs,
// [data-live="bank:r,c" | "bankpct:r,c" | "banked"] hopper figures.
// OFFERS.md 7: a special's end to the second ("23:59:41", and "5d 03:12:41" from two days up), so the time is always seen
// running: "5 d 3 h" stood still for an hour at a time and looked frozen
const clockOf = ms => { const t = Math.max(0, Math.floor(ms / 1000)), p = n => String(n).padStart(2, '0'); if (t >= 48 * 3600) return `${Math.floor(t / 86400)}d ${p(Math.floor(t / 3600) % 24)}:${p(Math.floor(t / 60) % 60)}:${p(t % 60)}`; return `${Math.floor(t / 3600)}:${p(Math.floor(t / 60) % 60)}:${p(t % 60)}`; };
function tickTimers(root, meta) {
  if (!root) return;
  const now = Date.now();
  for (const el of root.querySelectorAll('[data-until]')) { if (el.classList.contains('ring-arc')) continue; const s = el.classList.contains('clock') ? clockOf(+el.dataset.until - now) : Fmt.ms(+el.dataset.until - now); if (el.textContent !== s) el.textContent = s; }
  for (const el of root.querySelectorAll('.ring-arc[data-until]')) {
    const total = +el.dataset.total || 1, left = Math.max(0, +el.dataset.until - now), c = +el.dataset.c;
    el.setAttribute('stroke-dashoffset', (c * (left / total)).toFixed(2));
  }
  if (!meta) return;
  for (const el of root.querySelectorAll('[data-live]')) {
    const [kind, rc] = el.dataset.live.split(':');
    if (kind === 'banked') { const s = Fmt.n(meta.bankedTotal()); if (el.textContent !== s) el.textContent = s; continue; }
    const [r, c] = (rc || '').split(',').map(Number), hp = meta.hopper(r, c); if (!hp) continue;
    if (kind === 'bank') { const s = Fmt.n(Math.floor(hp.bank)); if (el.textContent !== s) el.textContent = s; }
    else if (kind === 'bankpct') el.style.setProperty('--p', (hp.cap ? Math.min(100, hp.bank / hp.cap * 100) : 0).toFixed(1) + '%');
  }
}

// ---------------------------------------------------------------- the names on a map (the Map panel, the colonies' map)
// A name is centred on its place, so a long one near the edge ran past it and was cut off. placeLabels keeps every name
// inside: it slides along the edge, goes to the other side of its place or onto one line, and stays off the other places
// (their round tap areas) and the other names. w, h: the map; an item: x, y its place, r its tap area's radius, its name's
// size bw, bh, its usual top bt and, where it can be set on one line, that size (one: { bw, bh }, with a top bt of its own
// for a name that usually stands over its place) and how much farther from its place it may stand (far). Two names keep a
// small gap (8 to the side, 3 up and down, in pixels of the screen: px is how many of the map's units one pixel is, on a map
// drawn smaller than its units) where the map allows it, or they read as one line. It gives { left,
// top, bw, bh, up, one } for each: up = on the other side than usual, one = on one line. A name with room is not moved.
function placeLabels(w, h, items, m = 3, px = 1) {
  const gx = 8 * Math.max(1, px), gy = 3 * Math.max(1, px);
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v)), over = (a, b) => Math.max(0, Math.min(a.left + a.bw, b.left + b.bw) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.top + a.bh, b.top + b.bh) - Math.max(a.top, b.top));
  // how far a name reaches into a place's circle
  const into = (o, q) => Math.max(0, q.r - Math.hypot(q.x - clamp(q.x, o.left, o.left + o.bw), q.y - clamp(q.y, o.top, o.top + o.bh)));
  const at = (it, k, up, one, off = 0) => { const { bw, bh, bt = it.bt } = one ? it.one : it, top = up ? 2 * it.y - bt - bh : bt; return { left: clamp(it.x - bw / 2 + k * bw, m, Math.max(m, w - m - bw)), top: top < it.y ? top - off : top + off, bw, bh, up, one, off }; };
  const out = items.map(it => at(it, 0, false, false));
  const cost = (i, o) => {
    const home = at(items[i], 0, false, o.one);
    let c = Math.abs(o.left - home.left) * .05 + o.off * .2 + (o.up ? 4 : 0) + (o.one ? 3 : 0) + (o.top < m || o.top + o.bh > h - m ? 1e6 : 0);
    const near = { left: o.left - gx, top: o.top - gy, bw: o.bw + 2 * gx, bh: o.bh + 2 * gy };
    items.forEach((q, k) => { if (k !== i) c += 300 * into(o, q) + 10 * over(o, out[k]) + over(near, out[k]); });
    return c;
  };
  for (let pass = 0; pass < 4; pass++) {
    let moved = false;
    items.forEach((it, i) => {
      let best = out[i], low = cost(i, best);
      for (const one of it.one ? [false, true] : [false]) for (const up of [false, true]) for (const off of it.far ? [0, it.far / 2, it.far] : [0]) for (const k of [0, -.125, .125, -.25, .25, -.375, .375, -.5, .5]) {
        const o = at(it, k, up, one, off), c = cost(i, o);
        if (c < low - .01) { low = c; best = o; moved = true; }
      }
      out[i] = best;
    });
    if (!moved) break;
  }
  return out;
}
// Puts placeLabels to work on a drawn map: the Map panel's picture (svg.galaxy) or the colonies' (.col-map), measured in the
// map's own units, so a panel still sliding in is measured right. Again whenever the map's size changes or its letters arrive.
// body: the panel's body, which keeps one watcher however often its map is drawn again; sel: the map in it.
const MAP_WATCH = new WeakMap();
function fitMapLabels(body, sel) {
  const map = body.querySelector(sel); let w = MAP_WATCH.get(body);
  if (!w) {
    if (!map) return;
    w = { map, ro: typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => placeMapNames(w.map)) : null }; MAP_WATCH.set(body, w);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => placeMapNames(w.map));
  }
  w.map = map;
  if (w.ro) { w.ro.disconnect(); if (map) w.ro.observe(map); }
  placeMapNames(map);
}
// the panel is closing: its watcher goes with it (the letters' arrival may still call placeMapNames, with no map)
function dropMapLabels(body) { const w = MAP_WATCH.get(body); if (!w) return; if (w.ro) w.ro.disconnect(); w.map = null; MAP_WATCH.delete(body); }
function placeMapNames(map) {
  if (!map || !map.isConnected || !map.getBoundingClientRect().width) return;
  if (map.viewBox) {
    // the picture shrinks with the panel, its letters do not: 12 px on the screen at any width. On the taller map of a
    // narrow phone (Panels.map) a name of two words takes two lines, or one where that fits better
    const { width: w, height: h } = map.viewBox.baseVal, nodes = [...map.querySelectorAll('.node')], texts = nodes.map(n => n.querySelector('.node-lbl'));
    const px = w / (map.clientWidth || map.getBoundingClientRect().width), size = Math.max(12, Math.ceil(120 * px) / 10), tall = h > w / 2;
    const set = (t, lines) => { t.innerHTML = lines.length < 2 ? esc(lines[0]) : lines.map((s, i) => `<tspan x="${t.getAttribute('x')}" dy="${i ? '1.1em' : 0}">${esc(s)}</tspan>`).join(''); };
    const items = nodes.map((n, i) => {
      const t = texts[i], c = n.querySelector('.halo'), d = n.querySelector('.disc'), x = +c.getAttribute('cx'), y = +c.getAttribute('cy'), gap = +d.getAttribute('r') + 5, over = +t.getAttribute('y') < y;
      const name = t.dataset.name || (t.dataset.name = t.textContent), words = name.split(' ');
      t.removeAttribute('transform'); t.style.fontSize = size + 'px';
      const as = lines => { set(t, lines); const b = t.getBBox(); return { lines, box: b, bw: b.width, bh: b.height, bt: over ? y - gap - b.height : y + gap }; };
      const one = as([name]); let two = null;
      if (tall && words.length > 1) { let k = 1, long = Infinity; for (let j = 1; j < words.length; j++) { const l = Math.max(words.slice(0, j).join(' ').length, words.slice(j).join(' ').length); if (l < long) { long = l; k = j; } } two = as([words.slice(0, k).join(' '), words.slice(k).join(' ')]); }
      return { x, y, r: +c.getAttribute('r'), far: tall ? size : 0, ...(two || one), ...(two ? { one } : {}) };
    });
    placeLabels(w, h, items, 1, px).forEach((o, i) => { const s = o.one ? items[i].one : items[i], dx = o.left - s.box.x, dy = o.top - s.box.y; set(texts[i], s.lines); if (Math.abs(dx) > .01 || Math.abs(dy) > .01) texts[i].setAttribute('transform', `translate(${dx.toFixed(2)} ${dy.toFixed(2)})`); });
    return;
  }
  const nodes = [...map.querySelectorAll('.col-node')], name = n => n.querySelector('.col-node-name'), pips = n => n.querySelector('.col-pips');
  for (const n of nodes) { n.classList.remove('up', 'one'); name(n).style.transform = pips(n).style.transform = ''; }
  const size = n => { const a = name(n), p = pips(n); return { bw: Math.max(a.offsetWidth, p.offsetWidth), bh: p.offsetTop + p.offsetHeight - a.offsetTop }; };
  const items = nodes.map(n => ({ x: n.offsetLeft, y: n.offsetTop, r: n.querySelector('.col-node-art').offsetHeight / 2, ...size(n), bt: n.offsetTop - 24 + name(n).offsetTop }));
  for (const n of nodes) n.classList.add('one');
  nodes.forEach((n, i) => { const s = size(n); if (s.bh < items[i].bh) items[i].one = s; });
  placeLabels(map.clientWidth, map.clientHeight, items).forEach((o, i) => { const n = nodes[i], dx = o.left - (items[i].x - o.bw / 2); n.classList.toggle('up', o.up); n.classList.toggle('one', o.one); if (Math.abs(dx) > .5) name(n).style.transform = pips(n).style.transform = `translateX(${dx.toFixed(1)}px)`; });
}

const TIER_WORDS = ['bronze', 'silver', 'gold'];

// TREASURY.md: what a special or a purchase brings, in this world's words. Money is "about" a figure rounded to two
// significant digits (Store.hoursToMoney: the hours at this city's income, with the region's floor), so the line does not
// change with every building placed. Plain text: escape it into HTML. Also used by hud.js (the confirm and the Treasury sheet).
const aboutN = v => { v = Math.max(0, Math.round(Number(v) || 0)); if (v < 1000) return Math.round(v / 10) * 10; const p = Math.pow(10, Math.floor(Math.log10(v)) - 1); return Math.round(v / p) * p; };
const shopMoney = hours => (typeof Store !== 'undefined' && Store && typeof Store.hoursToMoney === 'function' ? Store.hoursToMoney(hours) : 0);
function shopItemName(id) {
  const e = typeof Store !== 'undefined' && Store && typeof Store.item === 'function' ? Store.item(id) : null;
  if (e && e.title) return e.title;
  const pk = typeof Packs !== 'undefined' && Packs.itemName ? Packs.itemName(id) : null;   /*pk*/ // a theme pack
  return pk || String(id);
}
// -> "about 48,000 credits at your station's income, plus 280 Antimatter"
function shopContentLine(c) {
  if (!c || typeof c !== 'object') return '';
  const parts = [];
  if (c.hours > 0) parts.push(`about ${Fmt.n(aboutN(shopMoney(c.hours)))} credits at your station's income`);
  if (c.gold > 0) parts.push(`${Fmt.n(c.gold)} Antimatter`);
  for (const id of Array.isArray(c.items) ? c.items : []) parts.push(shopItemName(id));
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')}, plus ${parts[parts.length - 1]}` : parts[0] || '';
}

// A1.2 Territory block for the Station overview: plot size, ring k of n, Expand or the clearing timer.
// A compact plan of the grid shows the plot (ice) and the next ring (dashed).
function territoryBlock(s, ctx) {
  const p = ctx.meta.plot(); if (!p || p.whole) return '';
  const rows = s.grid.length, cols = s.grid[0].length, w = p.c1 - p.c0 + 1, hgt = p.r1 - p.r0 + 1, cl = p.clearing, nx = p.next;
  const g = 4, W = cols * g, H = rows * g;
  const nb = { r0: Math.max(0, p.r0 - 1), c0: Math.max(0, p.c0 - 1), r1: Math.min(rows - 1, p.r1 + 1), c1: Math.min(cols - 1, p.c1 + 1) };
  const plan = `<svg class="plot-plan" viewBox="-1 -1 ${W + 2} ${H + 2}" width="${Math.round(W * 1.4)}" height="${Math.round(H * 1.4)}" aria-hidden="true">` +
    `<rect class="pp-grid" x="0" y="0" width="${W}" height="${H}"/>` +
    (nx || cl ? `<rect class="pp-next${cl ? ' clearing' : ''}" x="${nb.c0 * g}" y="${nb.r0 * g}" width="${(nb.c1 - nb.c0 + 1) * g}" height="${(nb.r1 - nb.r0 + 1) * g}"/>` : '') +
    `<rect class="pp-plot" x="${p.c0 * g}" y="${p.r0 * g}" width="${w * g}" height="${hgt * g}"/></svg>`;
  let h = shelf('Territory', esc(`${p.ring ? `Ring ${p.ring} of ${Math.max(1, p.rings - 1)}` : 'Starting plot'} ${MID} ${w}x${hgt} plot`), { hue: 'var(--ice)' });
  if (cl) {
    const left = cl.remainingMs != null ? cl.remainingMs : Math.max(0, (cl.endsAt || 0) - Date.now()), until = cl.endsAt || Date.now() + left, total = Math.max(1, cl.totalMs || left);
    const am = cl.skipAM != null ? cl.skipAM : Math.max(1, Math.ceil(left / 480000));
    h += `<div class="block ice terr"><i class="spine"></i>${ring(0, 56, 'var(--ice)', icon('territory', 22), { until, total })}` +
      `<div class="block-main"><span class="tile-lbl">Clearing ring ${cl.ring}</span><span class="bank-val num c-ice">${countdown(until)}</span><span class="bank-note">Crews are clearing the debris. The plot grows to ring ${cl.ring} when they finish.</span></div>` +
      `<button type="button" class="btn big am" data-act="skip-plot" title="Finish now">${icon('skip', 16)}<span>Skip ${MID} ${am} AM</span></button></div>`;
  } else if (nx) {
    const short = s.credits < nx.cost ? nx.cost - s.credits : 0, cannot = !!short || nx.affordable === false;
    h += `<div class="block ice terr"><i class="spine"></i>${plan}<div class="block-main"><span class="tile-lbl">Next ring ${nx.ring} ${MID} ${Fmt.n(nx.cells)} cells</span><span class="bank-val num c-ice">${Fmt.n(nx.cost)}<small> cr</small></span><span class="bank-note">${icon('clock', 12)} ${Fmt.dur(nx.ms)} to clear${cannot ? ` ${MID} <span class="c-warn">${short ? `need ${Fmt.n(short)} more` : 'not yet affordable'}</span>` : ''}</span></div>` +
      `<button type="button" class="btn big${cannot ? '' : ' primary'}" data-act="expand">${icon('territory', 16)}<span>Expand</span></button></div>`;
  } else {
    h += `<div class="block ice terr"><i class="spine"></i>${plan}<div class="block-main"><span class="tile-lbl">Whole sector claimed</span><span class="bank-note">${w}x${hgt}, ${Fmt.n(p.cells)} cells. Nothing left to clear here.</span></div></div>`;
  }
  return h;
}

// ------------------------------------------------------------
// 2. Panel frame: head (Display title + micro subtitle + close), optional
//    tab strip, scrollable body, optional sticky footer.
// ------------------------------------------------------------
const PTAB_ICON = { missions: 'missions', achievements: 'award', ships: 'fleet', species: 'species', artifacts: 'artifact' };
// QA 1218: a number keeps the word after it on its line ("0 laurels", "3 of 3") and a dot stays at the end of the part before it, so
// a subtitle that wraps on a phone never leaves a lone figure at a line's end or starts a line with "·".
// Only spaces in text are touched, never inside a tag.
const subWrap = html => String(html).replace(/(\d) (?=[^<>]*(?:<|$))/g, '$1&nbsp;').replace(/ · (?=[^<>]*(?:<|$))/g, '&nbsp;· ');   // &nbsp;: innerHTML writes it back the same, so setSub's comparison holds
function frame(host, spec, ctx) {
  const def = PANEL_DEFS.find(p => p.id === spec.id) || {};
  host.dataset.hue = spec.hue || def.hue || 'amber';
  // the town look (town polish, 2026-12-10): every panel's title sits on a plate with its own crest and every tab carries an
  // icon over its word; the Battle panel draws its own (battle-panel.js adds .bt-panel; style.css btq)
  const own = spec.id !== 'battle', tabIc = t => own ? `<span class="ptab-ic" aria-hidden="true">${icon(t.icon || PTAB_ICON[t.id] || def.icon || 'award', 16)}</span>` : '';
  const strip = (list, tab) => `<div class="panel-tabs" role="tablist">${list.map(t => `<button type="button" role="tab" class="ptab${t.id === tab ? ' active' : ''}" data-tab="${t.id}" aria-selected="${t.id === tab}">${tabIc(t)}${esc(t.label)}${t.badge ? `<span class="ptab-badge">${t.badge}</span>` : ''}</button>`).join('')}</div>`;
  const tabs = spec.tabs ? strip(spec.tabs, spec.tab) : '';
  host.classList.remove('bt-panel');   // the Battle panel's own look must not stay on the panel opened after it
  host.innerHTML = `<i class="spine"></i><header class="panel-head"><div class="panel-head-main">${own ? `<span class="panel-crest" aria-hidden="true">${icon(def.icon || spec.icon || 'award', 22)}</span>` : ''}<h2 class="panel-title">${esc(spec.title)}</h2><div class="panel-sub micro">${subWrap(spec.sub || '')}</div></div>` +
    `<button type="button" class="btn icon ghost panel-close" title="Close (Esc)" aria-label="Close panel">${icon('close', 16)}</button></header>${tabs}<div class="panel-body" tabindex="0"></div>${spec.foot ? '<footer class="panel-foot"></footer>' : ''}`;
  const body = host.querySelector('.panel-body'), foot = host.querySelector('.panel-foot');
  host.querySelector('.panel-close').addEventListener('click', () => ctx.ui.closePanel());
  return {
    body, foot, sub: host.querySelector('.panel-sub'), tabs: host.querySelector('.panel-tabs'),
    setSub(html) { const s = host.querySelector('.panel-sub'); html = subWrap(html); if (s && s.innerHTML !== html) s.innerHTML = html; },
    // a panel that opened without tabs gets its strip while it stays open (Expeditions, when colonies unlock)
    addTabs(list, tab) { if (this.tabs) return; body.insertAdjacentHTML('beforebegin', strip(list, tab)); this.tabs = host.querySelector('.panel-tabs'); },
    setTab(id) { for (const b of $$('.ptab', host)) { const on = b.dataset.tab === id; b.classList.toggle('active', on); b.setAttribute('aria-selected', String(on)); } },
  };
}

// ------------------------------------------------------------
// 2c. Quality of life advice (2026-11-13). Each of the four readings on the Station overview opens a sheet that says how
// the reading is worked out for this station right now and what would raise it. Every figure is read from the simulation
// (Sim.totals, Sim.amenity) and every building from MODULES, so a game's own names and numbers appear; none of it is fixed
// advice. What the sim does with the readings is in Sim.amenity (the score and its weights) and Sim.dailyTick (what
// visitors spend, residents moving in or leaving, reputation): change the words here when those change.
// ------------------------------------------------------------
const QOL_ROWS = [['food', 'Food'], ['beds', 'Beds for crews'], ['fun', 'Entertainment'], ['health', 'Health care']];
const QOL_WEIGHT = { food: 35, beds: 20, fun: 25, health: 20 };       // Sim.amenity: each reading's share of the score, in percent
const QOL_FUN = { ids: ['rec', 'plaza', 'menagerie'], each: 40 };      // Sim.totalsOf counts these three; Sim.amenity gives each 40 people
function qolAdvice(key) {
  const s = Sim.state; if (!s) return null;
  const T = Sim.totals(), A = Sim.amenity(T), people = T.visitors + s.residents, v = A[key];
  const kit = typeof Kit !== 'undefined' && Kit.on;
  const count = (n, one, many) => `${Fmt.n(n)} ${n === 1 ? one : many}`;
  // a building that raises the reading, and whether it can be built now
  const option = (id, gain) => {
    const d = MODULES[id]; if (!d || id === 'hub') return null;
    const lock = kit && Kit.moduleLock ? Kit.moduleLock(id) : null, open = Sim.tierUnlocked(d.tier) && !lock;
    const price = Sim.costOf(id, s), th = LEVEL_THRESHOLDS.find(t => t.level === d.tier), poor = s.credits < price;
    const why = lock ? `Needs ${lock}` : !open ? `Unlocks at level ${d.tier}${th ? `: ${th.modules} modules and ${th.rep.toFixed(1)} reputation` : ''}` : poor ? `Need ${Fmt.n(price - s.credits)} more credits` : '';
    // a building that waits on a discovery (a game with ages): the sheet offers the way to that panel instead
    const eras = lock && typeof PANEL_DEFS !== 'undefined' ? PANEL_DEFS.find(p => p.id === 'eras') : null;
    return { id, name: d.name, gain, price, open, can: open && !poor, why, have: T.counts[id] || 0, study: eras ? { id: eras.id, label: eras.label, icon: eras.icon } : null };
  };
  // how many of these are built, and how many of them are short of workers (a game with workers only)
  const built = ids => { let n = 0, low = 0; for (const { r, c, m } of Sim.cells()) { if (!ids.includes(m.id) || Sim.isBuilding(r, c)) continue; n++; if (kit && Kit.staffing && Kit.staffing(r, c, s) < 1) low++; } return { n, low }; };
  const out = { key, value: v, lead: '', facts: [], options: [], notes: [], staff: null };
  if (key === 'food') {
    const ids = MODULE_ORDER.filter(id => MODULES[id].food);
    out.lead = !people ? 'Nobody needs feeding yet, so this reads 100%. It starts to matter when visitors arrive and residents move in.'
      : v >= 1 ? `${Fmt.n(T.food)} meals are served a day, enough for all ${count(people, 'person', 'people')} here.`
      : `${Fmt.n(T.food)} meals are served a day and ${count(people, 'person needs', 'people need')} feeding, so this reads ${Fmt.pct(v)}.`;
    out.facts = [['Meals served a day', Fmt.n(T.food)], ['People to feed', Fmt.n(people)], ['Visitors', Fmt.n(T.visitors)], ['Residents', Fmt.n(s.residents)]];
    if (people && v < 1) out.notes.push(`${count(Math.ceil(people - T.food), 'more meal', 'more meals')} a day would feed everyone.`);
    out.options = ids.map(id => option(id, `Serves ${Fmt.n(MODULES[id].food)} meals a day`)).filter(Boolean);
    out.staff = built(ids);
    out.notes.push('Visitors spend more the better they are fed.');
  } else if (key === 'beds') {
    const ids = MODULE_ORDER.filter(id => MODULES[id].beds);
    out.lead = !T.visitors ? 'No visitors are here right now, so nobody needs a bed and this reads 100%. Visitors need a bed for as long as they stay.'
      : v >= 1 ? `${count(T.beds, 'bed', 'beds')}, enough for all ${count(T.visitors, 'visitor', 'visitors')} here now.`
      : `${count(T.beds, 'bed', 'beds')} for ${count(T.visitors, 'visitor', 'visitors')}, so this reads ${Fmt.pct(v)}.`;
    out.facts = [['Visitor beds', Fmt.n(T.beds)], ['Visitors here now', Fmt.n(T.visitors)]];
    if (T.visitors && v < 1) out.notes.push(`${count(Math.ceil(T.visitors - T.beds), 'more bed', 'more beds')} would give every visitor one.`);
    out.options = ids.map(id => option(id, `Adds ${count(MODULES[id].beds, 'bed', 'beds')}`)).filter(Boolean);
    for (const id of ids) {
      const d = MODULES[id], e2 = Sim.upgradeEffect(id, 'capacity', 2), e3 = Sim.upgradeEffect(id, 'capacity', 3);
      if (id !== 'hub' && e2 > 1) out.notes.push(`Upgrading ${Fmt.aOrAn(d.name)} also adds beds: ${Fmt.n(Math.round(d.beds * e2))} at level 2 and ${Fmt.n(Math.round(d.beds * e3))} at level 3.`);
    }
    out.staff = built(ids);
    out.notes.push('Residents live in homes and do not use these beds.');
    out.notes.push('Visitors spend more when they have a bed.');
  } else if (key === 'fun') {
    const ids = QOL_FUN.ids.filter(id => MODULES[id]), n = T.funCount, each = QOL_FUN.each;
    out.lead = !people ? (n ? 'Nobody is here to entertain yet, so this reads 100%.' : `Nobody is here yet. With no place of entertainment this reads 50%; the first one makes it 100% until more than ${each} people are here.`)
      : v >= 1 ? `Your ${n === 1 ? 'place of entertainment looks' : `${Fmt.n(n)} places of entertainment look`} after all ${count(people, 'person', 'people')} here.`
      : n ? `Each place of entertainment looks after ${each} people. You have ${Fmt.n(n)} for ${count(people, 'person', 'people')}, so this reads ${Fmt.pct(v)}.`
      : `There is no place of entertainment yet for the ${count(people, 'person', 'people')} here, so this reads ${Fmt.pct(v)}.`;
    out.facts = [['Places of entertainment', Fmt.n(n)], ['People they look after', Fmt.n(n * each)], ['People here', Fmt.n(people)]];
    if (people && v < 1) out.notes.push(`${count(Math.ceil(people / each) - n, 'more place', 'more places')} of entertainment would cover everyone here.`);
    out.options = ids.map(id => option(id, `Looks after ${each} more people`)).filter(Boolean);
    out.notes.push('Visitors spend more the better they are entertained: it adds more to their spending than food or beds do.');
  } else if (key === 'health') {
    const d = MODULES.clinic, name = d ? d.name : 'clinic';
    out.lead = T.hasClinic ? `Your ${name} keeps this at 100%. One is enough: a second does not raise it further.`
      : `There is no ${name} here yet. Without one this reads 70% while 20 people or fewer are here, and 40% once there are more.${people ? ` ${count(people, 'person is', 'people are')} here now.` : ''}`;
    out.facts = [[name, T.hasClinic ? 'Built' : 'Not built'], ['People here', Fmt.n(people)]];
    if (!T.hasClinic) out.options = [option('clinic', 'Brings this reading to 100%')].filter(Boolean);
  } else return null;
  out.notes.push(`This reading is ${QOL_WEIGHT[key]}% of the quality of life score.`);
  if (T.efficiency < 1) out.notes.unshift(`Power is short: ${Fmt.n(T.produced)} produced and ${Fmt.n(T.used)} needed. That holds the whole quality of life score to ${Fmt.pct(T.efficiency)} of what the four readings would give.`);
  return out;
}
function qolShowInBuild(id, ctx) {
  Panels._reveal = id;   // the Build panel opens this building's tier (the others may be folded)
  ctx.ui.openPanel('build');
  // the panel paints on the next frame: then bring the card into view and mark it for a moment
  setTimeout(() => {
    const card = document.querySelector(`#panel .card[data-mod="${id}"]`); if (!card) return;
    card.scrollIntoView({ block: 'center' });
    card.classList.add('qol-flash'); setTimeout(() => card.classList.remove('qol-flash'), 2600);
  }, 280);
}
function qolSheet(key, ctx) {
  const a = qolAdvice(key); if (!a) return;
  const label = (QOL_ROWS.find(r => r[0] === key) || [])[1] || '', c = thr(a.value);
  const facts = a.facts.map(([k, val]) => `<div class="qol-fact"><span>${esc(k)}</span><span class="num">${esc(String(val))}</span></div>`).join('');
  const opts = a.options.map(o => `<div class="qol-opt${o.open ? '' : ' locked'}">${plate(o.id)}<div class="qol-opt-main">` +
    `<span class="qol-opt-name">${esc(o.name)}${o.have ? ` <span class="tag">${GLYPH.times}${o.have}</span>` : ''}</span>` +
    `<span class="qol-opt-gain">${esc(o.gain)} ${MID} <span class="num">${Fmt.n(o.price)} cr</span></span>` +
    (o.why ? `<span class="qol-opt-why">${icon(o.open ? 'credits' : 'lock', 12)} ${esc(o.why)}</span>` : '') + `</div>` +
    (o.open ? `<button type="button" class="btn${o.can ? ' primary' : ''}" data-qol-build="${o.id}">${icon('build', 14)}<span>Show in Build</span></button>`
      : o.study ? `<button type="button" class="btn" data-qol-go="${o.study.id}">${icon(o.study.icon || 'lock', 14)}<span>${esc(o.study.label)}</span></button>` : '') + `</div>`).join('');
  const short = a.staff && a.staff.low ? `<p class="fine warn">${icon('people', 12)}<span>${a.staff.low} of the ${a.staff.n} you have ${a.staff.low === 1 ? 'is' : 'are'} short of workers and ${a.staff.low === 1 ? 'gives' : 'give'} less than a full one.</span></p>` : '';
  const html = `<div class="sheet-kicker">Quality of life</div>` +
    `<h2 class="sheet-title qol-title">${esc(label)} <span class="chip ${c}" data-shape="${TIER_SHAPE[c]}">${Fmt.pct(a.value)} ${MID} ${TIER_WORD[c]}</span></h2>` +
    `<p class="sheet-lead">${esc(a.lead)}</p><div class="qol-facts">${facts}</div>` +
    (opts ? `<div class="section qol-head">${a.options.length === 1 ? 'What raises it' : 'What raises it: any of these'}</div><div class="qol-opts">${opts}</div>` : '') + short +
    a.notes.map(n => `<p class="fine">${icon('info', 12)}<span>${esc(n)}</span></p>`).join('') +
    `<p class="fine">${icon('info', 12)}<span>Above 55% quality of life, new residents move in while homes are free, and it is the largest part of reputation. Under 35%, residents leave.</span></p>`;
  const actions = [];
  const wp = short && typeof PANEL_DEFS !== 'undefined' ? PANEL_DEFS.find(p => p.id === 'workers') : null;
  if (wp) actions.push({ id: 'workers', label: wp.label, icon: 'people', fn: () => { ctx.ui.openPanel('workers'); } });
  actions.push({ id: 'close', label: 'Close', ghost: true });
  Overlays.sheet({ id: 'qol', hue: c === 'good' ? 'good' : 'amber', html, actions });
  // the sheet focuses its Close button, which sits at the foot of a tall sheet on a phone: it still opens at its title
  const sheetBox = document.querySelector('#sheet .sheet-box'); if (sheetBox) sheetBox.scrollTop = 0;
  const box = document.querySelector('#sheet .qol-opts');
  if (box) box.addEventListener('click', e => {
    const b = e.target.closest('[data-qol-build], [data-qol-go]'); if (!b || b.disabled) return;
    Overlays.closeSheet();
    if (b.dataset.qolGo) ctx.ui.openPanel(b.dataset.qolGo); else qolShowInBuild(b.dataset.qolBuild, ctx);
  });
}

// ------------------------------------------------------------
// 2d. Simpler panels (UX plan 1219, ux-c): the Build list's one-line cards and their detail sheet, the town readings'
// causes with a Fix button, and the few rules of their own look (added once, like ui/liveops-panel.js; style.css untouched).
// ------------------------------------------------------------
function uxStyle() {
  if (document.getElementById('uxc-style')) return;
  const el = document.createElement('style'); el.id = 'uxc-style';
  el.textContent = [
    // Build: a card is one row: picture, name over one line, cost, and an info button
    '.card.bcard.ux1{grid-template-columns:48px minmax(0,1fr) auto 44px;column-gap:10px;min-height:60px;padding:6px 4px 6px 12px;margin-bottom:5px}',
    '.card.bcard.ux1 .plate.art-plate{width:48px;height:48px}',
    '.card.bcard.ux1 .plate .art{width:46px;height:46px}',
    '.card.bcard.ux1 .card-meta{display:block;font:400 13px/16px var(--font-body);color:var(--ink-2)}',
    '.card.bcard.ux1 .card-main{min-width:0}',
    '.card.bcard.ux1 .card-meta .bc-line{display:block;white-space:normal}',   // the whole sentence, wrapped: a cut line reads as broken
    '.card.bcard.ux1.selected .card-meta, .card.bcard.ux1.selected .card-meta .bc-line{white-space:normal;color:var(--ink)}',
    '.card.bcard.ux1 .card-side{gap:2px}',
    '.bc-info{display:grid;place-items:center;width:44px;height:44px;padding:0;border:0;border-radius:50%;background:none;color:var(--ink-3);cursor:pointer}',
    '.bc-info:hover,.bc-info:focus-visible{color:var(--ink);background:rgba(255,255,255,.06)}',
    '#panel .shelf.chapter.tier-head{width:100%;min-height:44px;height:auto;border:0;background:none;text-align:left;font:inherit}',
    '#panel .shelf.chapter.tier-head .shelf-label{display:inline-flex;align-items:center;gap:6px}',
    '.bd-hero{display:flex;gap:12px;align-items:center;margin:2px 0 10px}',
    '.bd-hero .art{width:96px;height:96px;flex:none;object-fit:contain}',
    '.bd-hero .bd-lead{margin:0}',
    '.bd-why{margin:8px 0 0;color:var(--warn)}',
    // the town readings: what is behind a short or full one, and the building that fixes it
    '.ux-causes{display:flex;flex-direction:column;gap:6px;margin:8px 0 10px}',
    '.ux-cause{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:4px 10px;padding:8px 10px 8px 12px;border-radius:8px;background:color-mix(in srgb,var(--warn) 9%,rgba(0,0,0,.25));box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--warn) 40%,transparent)}',
    '.ux-cause.bad{background:color-mix(in srgb,var(--bad) 10%,rgba(0,0,0,.25));box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--bad) 45%,transparent)}',
    '.ux-cause-main{display:flex;flex-direction:column;gap:2px;min-width:0}',
    '.ux-cause-main b{font:600 14px/18px var(--font-cond);letter-spacing:.02em;color:var(--ink)}',
    '.ux-cause-main span{font:400 13px/17px var(--font-body);color:var(--ink-2)}',
    '.ux-cause .btn{min-height:44px;min-width:64px;justify-content:center}',
    // Settings: the account text takes the row and its button goes under it on a phone, never a narrow column beside it
    '#panel .acct{flex-wrap:wrap;padding:10px 12px}',
    '#panel .acct .acct-main{flex:1 1 220px}',
    '#panel .acct .setting-sub{line-height:1.4}',
    '@media (max-width: 600px){#panel .acct > .btn{flex:1 1 100%;justify-content:center;min-height:44px}}',
    '#save-io[hidden]{display:none}',
    '#panel .sil-card{min-height:44px}',   // the registry's cards stay a full tap tall in landscape
    '.ux-livery-row{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:4px 0 8px}',
    '.ux-livery-row .fine{flex:1 1 200px;margin:0}',
  ].join('\n');
  document.head.appendChild(el);
}
// a building's one benefit: the first sentence of its own description (each world writes its own)
const benefitOf = d => { const t = String((d && d.desc) || ''); const m = t.match(/^.*?[.!?](?=\s|$)/); return m ? m[0] : t; };
// a building the player can place now (its tier open and, in a game with ages, nothing left to discover)
const canOpenMod = id => { const d = MODULES[id]; if (!d || id === 'hub' || !Sim.tierUnlocked(d.tier)) return false; return !(typeof Kit !== 'undefined' && Kit.on && Kit.moduleLock && Kit.moduleLock(id)); };
// the detail of a Build card: the picture, the whole description, the figures that were on the long card, and Build
function buildDetail(id, ctx) {
  const d = MODULES[id], s = ctx.state(); if (!d || !s || typeof Overlays === 'undefined') return;
  const T = Sim.totals(), price = Sim.costOf(id, s), poor = s.credits < price, sIdx = sectorIndex(s.sector || 'home');
  const kit = typeof Kit !== 'undefined' && Kit.on, lock = kit && Kit.moduleLock ? Kit.moduleLock(id) : null, tierOpen = Sim.tierUnlocked(d.tier);
  const img = Art.img('modules', id, 150, { alt: d.name, eager: true });
  const rows = [['Cost', `${Fmt.n(price)} cr`], ['Build time', Fmt.dur(modBuildMs(id, sIdx))], ['Income', `+${Fmt.n(modRate(id))} cr / min`],
    ['Power', d.power > 0 ? `+${d.power} made` : d.power < 0 ? `${-d.power} used` : 'None']];
  if (d.upgrade) rows.push(['Upgrades', `L2 ${Fmt.dur(upgradeMs(id, 2, sIdx))} ${MID} L3 ${Fmt.dur(upgradeMs(id, 3, sIdx))}`]);
  if (T.counts[id]) rows.push(['Built', `${GLYPH.times}${Fmt.n(T.counts[id])}`]);
  const kitMeta = kit && Kit.cardMeta ? Kit.cardMeta(id) : '';
  const why = lock ? `Needs ${lock}` : !tierOpen ? `Opens at station level ${d.tier}` : poor ? `Need ${Fmt.n(price - s.credits)} more credits` : '';
  const html = `<div class="sheet-kicker">Tier ${d.tier} ${MID} ${esc(TIER_NAMES[d.tier] || '')}</div><h2 class="sheet-title">${esc(d.name)}</h2>` +
    `<div class="bd-hero">${img || plate(id, 28)}<p class="sheet-lead bd-lead">${esc(d.desc)}</p></div>` +
    (kitMeta ? `<div class="card-meta">${kitMeta}</div>` : '') +
    `<div class="kv tight">${rows.map(([k, v]) => `<span>${esc(k)}</span><span class="num">${esc(v)}</span>`).join('')}</div>` +
    (why ? `<p class="fine bd-why">${icon(lock || !tierOpen ? 'lock' : 'credits', 12)} ${esc(why)}</p>` : '');
  const actions = [];
  if (tierOpen && !lock) actions.push({ id: 'build', label: 'Build', icon: 'build', primary: !poor, fn: () => { ctx.ui.place(id); } });
  // one that stands can be looked into from its card too, at the highest level built
  const top = T.counts[id] ? Math.max(...Sim.cells().filter(x => x.m.id === id).map(x => { const c = s.cells && s.cells[x.r + ',' + x.c]; return (c && c.lvl) || 1; })) : 0;
  if (top && typeof Interiors !== 'undefined' && (typeof Ladder === 'undefined' || !Ladder.on || Ladder.ok('interiors')) && Interiors.has(id)) actions.push({ id: 'look', label: 'Look inside', icon: 'eye', fn: () => Interiors.open(id, top) });
  actions.push({ id: 'close', label: 'Close', ghost: true });
  Overlays.sheet({ id: 'build-detail', hue: 'amber', html, actions });
}
// The town readings that need a look (UX plan 1219): power short, residents with no home or every home full, income below
// nothing. Each says why in one line and names the building or the panel that fixes it. Read from the simulation; the
// words go through a world's lexicon like the rest of this file. Exported as Panels.townCauses for the HUD's town sheet.
function townCauses(s) {
  if (!s || typeof Sim === 'undefined') return [];
  const T = Sim.totals(), A = Sim.amenity(T), out = [];
  const firstOf = test => MODULE_ORDER.filter(id => test(MODULES[id]) && canOpenMod(id)).sort((a, b) => Sim.costOf(a, s) - Sim.costOf(b, s))[0] || null;
  const homeId = () => firstOf(m => m.homes > 0), name = id => MODULES[id] ? MODULES[id].name : '';
  if (T.used > T.produced) {
    const id = firstOf(m => m.power > 0);
    out.push({ key: 'power', tone: 'bad', icon: 'power', title: `Power ${Fmt.n(T.used)} / ${Fmt.n(T.produced)}`,
      line: `Modules need ${Fmt.n(T.used)} power and get ${Fmt.n(T.produced)}, so everything runs at ${Fmt.pct(T.efficiency)}.`,
      fix: id ? { go: `build:${id}`, label: `Build ${name(id)}` } : null });
  }
  const homes = T.homes || 0, res = s.residents || 0;
  if (!homes || res >= homes || A.score < 0.55) {
    const id = homeId(), title = `Residents ${Fmt.n(res)} / ${Fmt.n(homes)} homes`;
    if (!homes) { if (id) out.push({ key: 'homes', tone: 'warn', icon: 'people', title, line: `No homes yet: residents move in only where there are homes.`, fix: { go: `build:${id}`, label: `Build ${name(id)}` } }); }   // named only once a home can be built: no warning a new player cannot act on
    else if (res >= homes) out.push({ key: 'homes', tone: 'warn', icon: 'people', title, line: `Every home is taken: more homes bring more residents and rent.`, fix: id ? { go: `build:${id}`, label: `Build ${name(id)}` } : null });
    else {
      const c = typeof Sim.condition === 'function' ? Sim.condition(s) : null, low = QOL_ROWS.map(r => r[0]).sort((a, b) => A[a] - A[b])[0];
      out.push({ key: 'homes', tone: 'warn', icon: 'people', title, line: `Quality of life is ${Fmt.pct(A.score)}: new residents move in above 55%.`,
        fix: c && c.fix && canOpenMod(c.fix.id) ? { go: `build:${c.fix.id}`, label: `Build ${c.fix.name}` } : { go: `qol:${low}`, label: 'What raises it' } });
    }
  }
  const y = s.income ? s.income.yesterday : 0;
  if (y < 0) {
    const neg = Object.entries((s.income && s.income.breakdown) || {}).filter(([, v]) => v < 0).sort((a, b) => a[1] - b[1])[0];
    const cat = neg ? neg[0] : 'upkeep', title = `Income ${Fmt.signed(y)} / day`;
    if (cat === 'cargo bought') out.push({ key: 'income', tone: 'bad', icon: 'credits', title, line: `Buying cargo cost more than everything else brought in.`, fix: { go: 'panel:market', label: 'Market' } });
    else {
      const id = res >= homes ? homeId() : firstOf(m => m.docks > 0);
      out.push({ key: 'income', tone: 'bad', icon: 'credits', title, line: cat === 'upkeep' ? `Upkeep costs more than rent and visitors bring in.` : `${Fmt.cap(cat)} cost more than everything else brought in.`,
        fix: id ? { go: `build:${id}`, label: `Build ${name(id)}` } : null });
    }
  }
  return out;
}
function causesHtml(list) {
  if (!list.length) return '';
  uxStyle();
  return `<div class="ux-causes">` + list.map(c => `<div class="ux-cause ${c.tone}" data-cause="${esc(c.key)}"><div class="ux-cause-main"><b>${esc(c.title)}</b><span>${esc(c.line)}</span></div>` +
    (c.fix ? `<button type="button" class="btn primary" data-act="fix" data-fix="${esc(c.fix.go)}" aria-label="${esc(c.fix.label)}" title="${esc(c.fix.label)}">${icon('build', 14)}<span>Fix</span></button>` : '') + `</div>`).join('') + `</div>`;
}
function causeGo(go, ctx) {
  const [kind, id] = String(go).split(':');
  if (kind === 'build') { if (typeof ctx.ui.buildFix === 'function') ctx.ui.buildFix(id); else { Panels._reveal = id; ctx.ui.openPanel('build'); ctx.ui.place(id); } }
  else if (kind === 'qol') qolSheet(id, ctx);
  else if (kind === 'panel') ctx.ui.openPanel(id);
}

// ------------------------------------------------------------
// 3. Panels
// ------------------------------------------------------------
const Panels = {
  // ---------------------------------------------------------- Build (5.2)
  build(host, ctx) {
    uxStyle();
    const F = frame(host, { id: 'build', title: 'Build', sub: '' }, ctx), sig = {};
    // UX 1219 #10: the tier the town is on stands open, the others fold to one line; the player's own folding is kept while
    // the panel stays open. A tier with the building being placed, or one asked for (qolShowInBuild), opens too.
    const openT = new Set(); let mine = false;
    const render = () => {
      const s = ctx.state(); if (!s) return;
      const T = Sim.totals(), placing = ctx.engine.placing();
      const rate = Sim.cells().reduce((a, { r, c, m }) => { const hp = ctx.meta.hopper(r, c); return a + (hp ? hp.rate : modRate(m.id)); }, 0);
      F.setSub(`Level ${s.level} ${MID} ${T.modules} module${T.modules === 1 ? '' : 's'} ${MID} ${Fmt.n(s.credits)} cr`);
      const over = T.used > T.produced;
      let h = `<div class="tiles"><div class="tile" data-why="What everything you have built earns together each minute"><span class="tile-lbl">Station rate</span><span class="tile-val num c-amber-hi">+${Fmt.n(rate)}<small>/min</small></span></div>` +
        `<div class="tile" data-why="What is needed, and what you make. When the first is higher, everything runs slower: build more of what makes it"><span class="tile-lbl">Power</span><span class="tile-val num ${over ? 'c-bad' : T.flare ? 'c-warn' : 'c-ice'}">${over ? GLYPH.down + ' ' : T.flare ? GLYPH.sq + ' ' : ''}${T.used}<small> / ${T.produced}</small></span></div>` +   /*qa:L6*/ // the second figure small, as in the station panel: at full size "▼ 213 / 145" was cut short
        `<div class="tile" data-why="How many can call here at once. Room for more brings more trade"><span class="tile-lbl">Berths</span><span class="tile-val num c-ice">${T.docks}</span></div></div>`;
      if (typeof Battle !== 'undefined' && Battle.on && typeof BattlePanel !== 'undefined' && BattlePanel.buildJump) h += BattlePanel.buildJump();   /*bt:build*/ // a way down to the Defences shelf
      const sIdx = sectorIndex(s.sector || 'home');
      // A1.2: is there any empty cell inside the plot that touches the station? If not, every tier needs more plot.
      const plot = ctx.meta.plot();
      let freeInPlot = !plot;
      if (plot) {
        outer: for (let r = plot.r0; r <= plot.r1; r++) for (let c = plot.c0; c <= plot.c1; c++) {
          if (!s.grid[r] || s.grid[r][c] || !ctx.meta.inPlot(r, c)) continue;
          if ([[r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]].some(([nr, nc]) => s.grid[nr] && s.grid[nr][nc])) { freeInPlot = true; break outer; }
        }
      }
      const tiers = [1, 2, 3, 4], cur = tiers.filter(t => Sim.tierUnlocked(t)).pop() || 1;
      if (!mine) { openT.clear(); openT.add(cur); }
      if (placing && MODULES[placing]) openT.add(MODULES[placing].tier);
      // an asked-for tier stays open (as if the player had opened it) until the player folds it or the panel closes
      if (Panels._reveal && MODULES[Panels._reveal]) { openT.add(MODULES[Panels._reveal].tier); mine = true; Panels._reveal = null; }
      for (const tier of tiers) {
        const ids = MODULE_ORDER.filter(id => MODULES[id].tier === tier);
        const unlocked = Sim.tierUnlocked(tier), th = LEVEL_THRESHOLDS.find(t => t.level === tier);
        const builtKinds = ids.filter(id => T.counts[id]).length;
        const tag = !unlocked ? `${GLYPH.sq} Locked ${MID} ${th.modules} modules ${MID} ${th.rep.toFixed(1)} rep` : !freeInPlot ? `${GLYPH.sq} Needs more plot ${MID} ${builtKinds}/${ids.length} built` : `${builtKinds}/${ids.length} built`;
        const placingTier = placing && MODULES[placing] && MODULES[placing].tier === tier, isOpen = openT.has(tier);
        h += `<button type="button" class="shelf chapter tier-head${tier === 1 ? ' first' : ''}${unlocked ? '' : ' locked'}${placingTier ? ' placing' : ''}${isOpen ? ' open' : ''}" data-tier="${tier}" aria-expanded="${isOpen}">` +
          `<span class="shelf-label">${icon('chevron-right', 12, 'chev')}Tier ${tier} ${MID} ${esc(TIER_NAMES[tier])}</span><span class="shelf-tag${unlocked && freeInPlot ? '' : ' warn'}">${esc(tag)}</span></button>`;
        if (!isOpen) continue;
        for (const id of ids) {
          const d = MODULES[id], price = Sim.costOf(id, s), poor = s.credits < price, sel = placing === id, count = T.counts[id] || 0;
          const cls = ['card', 'bcard', 'ux1', sel ? 'selected' : '', !unlocked ? 'locked' : poor ? 'poor' : ''].filter(Boolean).join(' ');
          // one line under the name: the building's first sentence (its one benefit), or what to do while placing it
          const line = sel ? (ctx.ui.phone ? 'Tap a bracketed cell beside the station.' : 'Click a bracketed cell. Right-click or Esc to stop.') : benefitOf(d);
          h += `<div class="${cls}" data-mod="${id}" data-fam="${famOf(id)}" title="${esc(d.desc)}" role="button" tabindex="0"><i class="spine"></i>${plate(id)}` +
            `<div class="card-main"><div class="name">${esc(d.name)}${sel ? ' <span class="chip ivory">Placing</span>' : count ? ` <span class="tag">${GLYPH.times}${count}</span>` : ''}</div>` +
            `<div class="card-meta"><span class="m bc-line">${esc(line)}</span></div></div>` +
            `<div class="card-side"><div class="cost">${Fmt.n(price)}</div>${unlocked && poor ? `<div class="need">Need ${Fmt.n(price - s.credits)}</div>` : ''}</div>` +
            `<button type="button" class="bc-info" data-info="${id}" aria-label="About ${esc(d.name)}" title="About ${esc(d.name)}">${icon('info', 16)}</button></div>`;
        }
      }
      if (typeof Battle !== 'undefined' && Battle.on && typeof BattlePanel !== 'undefined' && BattlePanel.buildShelf) {   /*bt:build*/ // the Defences shelf: pieces that guard against raids (ui/battle-panel.js)
        // UX 1219: before battles open the shelf folds to its heading, like a locked tier; once open it stands open
        // the unlock ladder (ladder.js, LADDER.md): no shelf at all before battles open (no locked teaser)
        const bs = Battle.unlocked() ? BattlePanel.buildShelf() : '', m = false;
        if (!m) h += bs;
        else {
          const isOpen = openT.has('def');
          h += `<button type="button" class="shelf chapter tier-head locked${isOpen ? ' open' : ''}" data-tier="def" aria-expanded="${isOpen}">${m[1].replace('<span class="shelf-label">', `<span class="shelf-label">${icon('chevron-right', 12, 'chev')}`)}</button>` + (isOpen ? bs.slice(m[0].length) : '');
        }
      }
      paint(F.body, h, sig, 'b');
    };
    const click = e => {
      if (typeof Battle !== 'undefined' && Battle.on && typeof BattlePanel !== 'undefined' && BattlePanel.buildClick && BattlePanel.buildClick(e)) return;   /*bt:build*/ // a defence piece's card
      const th = e.target.closest('.tier-head[data-tier]');
      if (th) { const t = th.dataset.tier === 'def' ? 'def' : +th.dataset.tier; mine = true; if (openT.has(t)) openT.delete(t); else openT.add(t); ctx.sound.click(); sig.b = ''; render(); return; }
      const info = e.target.closest('[data-info]');
      if (info) { e.stopPropagation(); ctx.sound.click(); buildDetail(info.dataset.info, ctx); return; }
      const card = e.target.closest('.card[data-mod]'); if (!card) return;
      const id = card.dataset.mod, d = MODULES[id]; if (!d) return;
      if (!Sim.tierUnlocked(d.tier)) {
        // a tier that opens with the station's level: a sheet says what that level takes and how far there is to go
        ctx.sound.error();
        const th = LEVEL_THRESHOLDS.find(t => t.level === d.tier), T = Sim.totals(), s = ctx.state();
        if (!th || !s || typeof Overlays === 'undefined') { ctx.ui.toast(`Reach station level ${d.tier} to unlock ${d.name}`, 'warn'); return; }
        const opens = MODULE_ORDER.filter(m => MODULES[m].tier === d.tier).map(m => MODULES[m].name);
        const step = (done, txt) => `<li>${txt}${done ? ` ${MID} done` : ""}</li>`;
        Overlays.modal({ kind: 'confirm', icon: 'lock', tag: `Locked ${MID} tier ${d.tier}`, title: `${d.name} opens at station level ${d.tier}`,
          html: `<div class="lock-why"><p>Tier ${d.tier} opens ${opens.length} modules, ${esc(d.name)} among them, once the station reaches level ${d.tier}. The level rises by itself when both of these are true:</p>` +
            `<ol class="kit-steps">${step(T.modules >= th.modules, `<b>${th.modules} modules</b> built ${MID} you have ${Fmt.n(T.modules)}`)}${step((s.rep || 0) >= th.rep, `<b>${th.rep.toFixed(1)} reputation</b> ${MID} you have ${(s.rep || 0).toFixed(1)}`)}</ol>` +
            `<p class="fine">Build more of what is open now, and keep visitors fed, powered and happy to raise reputation.</p></div>`,
          actions: [{ label: 'Close', primary: true }] });
        return;
      }
      ctx.ui.place(ctx.engine.placing() === id ? null : id);
    };
    F.body.addEventListener('click', click);
    F.body.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.card[data-mod], .card[data-bdef]')) { e.preventDefault(); click(e); } });
    render();
    return { update: render, destroy() { } };
  },

  // ---------------------------------------------------------- Station (5.2): overview or selected module
  station(host, ctx) {
    uxStyle();
    const F = frame(host, { id: 'station', title: 'Station', sub: '' }, ctx), sig = {};
    const render = () => {
      const s = ctx.state(); if (!s) return;
      const sel = ctx.engine.selected();
      const m = sel && s.grid[sel.r] && s.grid[sel.r][sel.c];
      if (m) renderSelected(s, sel, m); else renderOverview(s);
    };
    const renderOverview = s => {
      const T = Sim.totals(), A = Sim.amenity(T), q = A.score, qc = thr(q);
      F.setSub(`${esc(s.name)} ${MID} ${Fmt.day(s.day)} ${MID} L${s.level} ${esc(TIER_NAMES[s.level] || 'Galactic Hub')}`);
      const ready = ctx.meta.readyCells(), banked = ctx.meta.bankedTotal(), canAll = ctx.meta.canCollectAll();
      let h = `<div class="name-row"><input type="text" id="station-name-input" class="input" maxlength="28" value="${esc(s.name)}" aria-label="Station name" spellcheck="false"><button type="button" class="btn" data-act="rename">Rename</button></div>`;
      // A6.3 the level block: the tier badge, the level name and what the next threshold asks
      const tierImg = Art.img('badges', Art.tierId(s.level), 56, { alt: `Level ${s.level} badge` });
      if (tierImg) {
        const th = (typeof LEVEL_THRESHOLDS !== 'undefined' && Array.isArray(LEVEL_THRESHOLDS) ? LEVEL_THRESHOLDS : []).find(t => t.level === s.level + 1);
        h += `<div class="level-strip" data-why="${th ? `Build more and keep people happy. Level ${th.level} then comes by itself` : 'This is the top level'}"><i class="spine"></i>${tierImg}<div class="level-main"><span class="tile-lbl">Station level ${s.level}</span><span class="level-name">${esc(TIER_NAMES[s.level] || 'Galactic Hub')}</span><span class="bank-note">${th ? `Level ${th.level} at ${th.modules} modules and ${Number(th.rep).toFixed(1)} reputation` : 'Top level reached'}</span></div></div>`;
      }
      h += `<div class="hero-row">` +
        `<div class="qol-card" data-why="How well people live here. Tap a line below to see what raises it"><div class="qol-ring-wrap">${ring(q, 64, `var(--${qc})`, `<span class="num qol-pct">${Fmt.pct(q)}</span>`)}</div><div class="qol-meta"><span class="tile-lbl">Quality of life</span><span class="chip ${qc}" data-shape="${TIER_SHAPE[qc]}">${TIER_WORD[qc]}</span></div></div>` +
        `<div class="tiles col"><div class="tile" data-why="People living here, and room in the homes. Build homes and they move in by themselves"><span class="tile-lbl">Residents</span><span class="tile-val num c-sage">${s.residents} <small>/ ${T.homes} homes</small></span></div>` +
        `<div class="tile" data-why="What is needed, and what you make. When the first is higher, everything runs slower: build more of what makes it"><span class="tile-lbl">Power</span><span class="tile-val num ${T.used > T.produced ? 'c-bad' : 'c-ice'}">${T.used} <small>/ ${T.produced}</small></span></div>` +
        `<div class="tile" data-why="How many can call here at once, and how many visitors are here now. Room for more brings more trade"><span class="tile-lbl">Berths</span><span class="tile-val num c-ice">${T.docks} <small>${T.visitors} aboard</small></span></div></div></div>`;
      h += causesHtml(townCauses(s));   // UX 1219: a short or full reading says why, with a Fix
      // each reading is a button: it opens the advice sheet for that reading (qolSheet)
      for (const [key, label] of QOL_ROWS) {
        const v = A[key], c = thr(v);
        h += `<button type="button" class="qol-row ${c}" data-act="qol" data-qol="${key}" title="What raises this reading"><span class="qol-lbl">${label}</span>${segBar(v, c)}<span class="qol-val num">${Fmt.pct(v)}</span><span class="chip ${c}" data-shape="${TIER_SHAPE[c]}">${TIER_WORD[c]}</span><span class="qol-go">${icon('chevron-right', 12)}</span></button>`;
      }
      // banked total + Collect all (rank 3+)
      h += `<div class="bank-card${ready.length ? ' ready' : ''}"><i class="spine"></i><div class="bank-main"><span class="tile-lbl">Banked across the station</span><span class="bank-val num c-amber-hi"><span data-live="banked"></span><small> cr</small></span><span class="bank-note">${ready.length ? `${ready.length} hopper${ready.length === 1 ? '' : 's'} ready to tap` : 'Hoppers fill while you are away'}</span></div>` +
        `<button type="button" class="btn big primary" data-act="collect-all"${(!canAll || !banked) ? ' disabled' : ''} title="${!canAll ? 'Rank 3 Harbourmaster unlocks Collect all. Until then, tap the hoppers one by one' : banked ? 'Collect every hopper' : 'There is nothing to collect yet. The hoppers fill by themselves'}">${icon('collect', 16)}<span>Collect all</span></button></div>` +
        (canAll ? '' : `<p class="fine">${icon('lock', 12)} Collect all unlocks at rank 3. Tap hoppers on the station to collect them one by one.</p>`);
      h += territoryBlock(s, ctx);
      h += shelf('Income', esc(Fmt.signed(s.income.yesterday) + ' yesterday'), { tagCls: s.income.yesterday >= 0 ? 'c-good' : 'c-bad' });
      const cats = Object.entries(s.income.breakdown || {}).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
      h += `<div class="kv"><span>Today so far</span><span class="num ink">${Fmt.signed(s.income.today)}</span>`;
      for (const [cat, v] of cats) h += `<span>${esc(Fmt.cap(cat))}</span><span class="num ${v >= 0 ? 'good' : 'bad'}">${Fmt.signed(v)}</span>`;
      h += `</div>`;
      h += shelf('Telemetry', esc(`Storage ${Fmt.n(T.stockTotal)} / ${Fmt.n(T.storage)}`));
      h += `<div class="kv"><span>Modules</span><span class="num">${T.modules}</span><span>Berths</span><span class="num">${T.docks}</span>` +
        `<span>Livery</span><span class="ink"><button type="button" class="linkish" data-act="liveries" title="Choose a livery in Settings">${esc(ctx.meta.livery().name)}</button></span>` +   // A5
        `<span>Food served / day</span><span class="num">${T.food}</span><span>Visitor beds</span><span class="num">${T.beds}</span>` +
        `<span>Power</span><span class="num">${T.used} / ${T.produced}${T.flare ? ' <span class="chip warn" data-shape="sq">Flare</span>' : ''}</span>` +
        `<span>Ships served</span><span class="num">${Fmt.n(s.stats.shipsServed)}</span><span>Cargo traded</span><span class="num">${Fmt.n(s.stats.cargoTraded)} units</span>` +
        `<span>Lifetime earnings</span><span class="num amber">${Fmt.n(s.stats.earned)}</span></div>`;
      h += `<p class="idle">${ctx.ui.phone ? 'Tap' : 'Click'} a module on the station to inspect, collect, upgrade or scrap it.</p>`;
      paint(F.body, h, sig, 'ov', ctx.meta);
    };
    const renderSelected = (s, sel, m) => {
      const d = MODULES[m.id], hp = ctx.meta.hopper(sel.r, sel.c), bd = ctx.meta.build(sel.r, sel.c), up = ctx.meta.upgrade(sel.r, sel.c);
      const lvl = up ? up.lvl : ((s.cells && s.cells[`${sel.r},${sel.c}`] && s.cells[`${sel.r},${sel.c}`].lvl) || 1);
      F.setSub(`Grid ${Fmt.grid(sel.r, sel.c)} ${MID} ${esc(famOf(m.id))} ${MID} <button type="button" class="linkish" data-act="back">${GLYPH.arrow} Station overview</button>`);
      // A6.3: the 512 render as a 160px hero with the name over its lower edge; the static card is the fallback
      const heroImg = Art.img('modules', lvlArtId(m.id, lvl), 150, { alt: d.name, eager: true });   /*lv:hero*/
      // Look inside (ui/interiors.js): the module's cutaway at this level, for the modules that have one
      const look = typeof Interiors !== 'undefined' && (typeof Ladder === 'undefined' || !Ladder.on || Ladder.ok('interiors')) && Interiors.has(m.id) ? `<div class="actions mod-look"><button type="button" class="btn" data-act="interior" data-interior="${esc(m.id)}" data-lvl="${lvl}">${icon('eye', 14)}<span>Look inside</span></button></div>` : '';
      // theme packs (ui/collection.js): this module alone, or the whole station. Its button sits with Look inside, under
      // the picture, both before the description
      /*pk*/ const dress = typeof Packs !== 'undefined' && Packs.on() && Panels.collection && (typeof Ladder === 'undefined' || !Ladder.on || Ladder.ok('collection')) ? `<div class="actions mod-look"><button type="button" class="btn" data-act="dress">${icon('rep', 14)}<span>Change its look</span></button></div>` : '';
      let h = heroImg
        ? `<div class="mod-hero" data-fam="${famOf(m.id)}">${heroImg}<div class="mod-hero-cap"><div class="name">${esc(d.name)} ${lvlTicks(lvl)}</div><div class="card-side"><div class="cost">${Fmt.n(Sim.costOf(m.id, s))}</div>${pips(d.power)}</div></div></div>${look}${dress}<p class="mod-desc">${esc(d.desc)}</p>`
        : `<div class="card bcard static" data-mod="${m.id}" data-fam="${famOf(m.id)}"><i class="spine"></i>${plate(m.id, 24)}<div class="card-main"><div class="name">${esc(d.name)} ${lvlTicks(lvl)}</div><div class="desc wrap">${esc(d.desc)}</div></div>` +
          `<div class="card-side"><div class="cost">${Fmt.n(Sim.costOf(m.id, s))}</div>${pips(d.power)}</div></div>${look}${dress}`;
      // tell state line
      if (d.docks && m.id !== 'hub') {
        h += Sim.dockUsable(sel.r, sel.c) ? `<p class="status good">${GLYPH.up} Berth clear</p>` : `<p class="status bad">${GLYPH.down} Berth blocked: no empty side for ships to pull up to</p>`;
        const ship = s.ships.find(sh => sh.dock && sh.dock.r === sel.r && sh.dock.c === sel.c && sh.state === 'docked');
        if (ship) { const co = coDef(ship.company); h += `<p class="status">Docked: ${esc(ship.captain)}, ${esc(co ? co.name : ship.company)} ${MID} leaves in ${Math.max(0, ship.dockedUntil - Sim.now()).toFixed(1)} d</p>`; }
      }
      // under construction
      if (bd && bd.building) {
        const until = Date.now() + bd.remainingMs, total = Math.max(1, bd.totalMs), startedAt = until - total;
        h += shelf('Under construction', countdown(until), { tagCls: 'c-ice' });
        h += `<div class="block ice"><i class="spine"></i>${ring(0, 56, 'var(--ice)', icon(m.id, 22), { until, total })}` +
          `<div class="block-main"><span class="tile-lbl">Scaffold ${MID} ${Fmt.dur(Date.now() - startedAt)} in</span><p class="body">Welding crews are on it. The module goes live when the ring closes.</p></div>` +
          `<button type="button" class="btn big am" data-act="skip" title="Skip the wait">${icon('skip', 16)}<span>Skip ${MID} ${bd.skipAM} AM</span></button></div>`;
      } else if (hp) {
        // hopper bank: the figure and the meter are live (data-live), the note re-renders by the minute
        const rc = hp.full ? 'full' : hp.ready ? 'ready' : '', minsLeft = Math.ceil((hp.cap - hp.bank) / Math.max(1, hp.rate));
        h += shelf('Hopper', esc(`${rateTxt(hp.rate)} cr / min ${MID} cap ${Fmt.n(hp.cap)}`));
        h += `<div class="block amber ${rc}"><i class="spine"></i><div class="block-main"><span class="tile-lbl">Banked</span><span class="bank-val num c-amber-hi"><span data-live="bank:${sel.r},${sel.c}"></span><small> cr</small></span>` +
          `<span class="meter amber" data-live="bankpct:${sel.r},${sel.c}"></span><span class="bank-note">${hp.full ? `${GLYPH.sq} Full. Nothing more accrues until you collect.` : hp.ready ? `${GLYPH.up} Ready to collect` : `Fills in ${Fmt.dur(minsLeft * 60000)}`}</span></div>` +
          `<button type="button" class="btn big primary" data-act="collect"${hp.bank < 1 ? ' disabled title="This hopper is still empty. It fills by itself"' : ''}>${icon('collect', 16)}<span>Collect</span></button></div>`;
      }
      // upgrade
      if (!(bd && bd.building)) {   /*core:panel*/ // the core too
        if (up && up.next) {
          const n = up.next, poor = s.credits < n.cost, lock = n.locked || '';
          const coreFirst = !!n.coreFirst;   /*gr:sheet*/ // levels 4 to 10 wait for the core: the one button then opens the core's own sheet
          h += shelf(`Upgrade to level ${lvl + 1}`, esc(`${Fmt.n(n.cost)} cr ${MID} ${Fmt.dur(n.ms || upgradeMs(m.id, lvl + 1, sectorIndex(s.sector || 'home')))}`));
          h += `<div class="kv tight"><span>Rate</span><span class="num">${rateTxt(hp ? hp.rate : modRate(m.id, lvl))} ${GLYPH.arrow} <b class="c-amber-hi">${rateTxt(n.rate, hp ? hp.rate : modRate(m.id, lvl))}</b> / min</span><span>Capacity</span><span class="num">${Fmt.n(hp ? hp.cap : 0)} ${GLYPH.arrow} <b class="c-amber-hi">${Fmt.n(n.cap)}</b></span>${n.note ? `<span>Also</span><span class="ink">${esc(n.note)}</span>` : ''}</div>` +
            `<p class="status good gain-line">${GLYPH.up} ${esc(gainLine(m, up, hp ? hp.rate : modRate(m.id, lvl)))}</p>` +
            (n.gains ? `<p class="status">${GLYPH.up} ${esc(n.gains)}</p>` : '') + /*core:gainsLine*/ `<div class="actions"><button type="button" class="btn big primary" data-act="upgrade"${!coreFirst && (poor || lock) ? ' disabled' : ''} title="${lock ? esc(lock) : poor ? `Need ${Fmt.n(n.cost - s.credits)} more credits` : 'Start the upgrade'}">${icon('upgrade', 16)}<span>${coreFirst ? 'Upgrade the Core Hub first' : `Upgrade to level ${lvl + 1} ${MID} ${Fmt.n(n.cost)}`}</span></button>${coreFirst ? `<span class="why">It must reach level ${lvl + 1} before this can</span>` : lock ? `<span class="why">${esc(lock)}</span>` : poor ? `<span class="why">Need ${Fmt.n(n.cost - s.credits)} more</span>` : ''}</div>`;   /*core:panelBtn*/
        } else if (up) {
          h += shelf('Upgrade', lvl > 9 ? `${GLYPH.up} ${esc(gradeName(lvl))} ${MID} top level` : `${GLYPH.sq} Max level`, { tagCls: 'c-ink2' });
        }
      }
      // demolish
      if (m.id === 'hub') h += `<p class="status">The Core Hub cannot be removed.</p>`;
      else {
        const dem = Sim.canDemolish(sel.r, sel.c);
        h += `<div class="actions end"><button type="button" class="btn danger" data-act="scrap"${dem.ok ? '' : ` disabled title="${esc(dem.why)}"`}>${icon('scrap', 14)}<span>Scrap for ${Fmt.n(Math.round(Sim.costOf(m.id, s) * 0.5))}</span></button>${dem.ok ? '' : `<span class="why">${esc(dem.why)}</span>`}</div>`;
      }
      paint(F.body, h, sig, 'sel:' + sel.r + ',' + sel.c, ctx.meta);
    };
    const click = e => {
      const b = e.target.closest('[data-act]'); if (!b || b.disabled) return;
      const sel = ctx.engine.selected(), act = b.dataset.act;
      if (act === 'rename') { const inp = host.querySelector('#station-name-input'); if (inp) ctx.ui.rename(inp.value); }
      else if (act === 'collect-all') ctx.ui.collectAll(b);
      else if (act === 'qol') qolSheet(b.dataset.qol, ctx);
      else if (act === 'fix') causeGo(b.dataset.fix, ctx);
      else if (act === 'expand') ctx.ui.plotConfirm();
      else if (act === 'skip-plot') ctx.ui.skipPlot();
      else if (act === 'back') ctx.ui.deselect();
      else if (act === 'dress') ctx.ui.openPanel('collection');   /*pk*/
      else if (act === 'interior') Interiors.open(b.dataset.interior, +b.dataset.lvl);
      else if (!sel) return;
      else if (act === 'collect') ctx.ui.collect(sel.r, sel.c);
      else if (act === 'skip') ctx.ui.skipBuild(sel.r, sel.c);
      else if (act === 'upgrade') ctx.ui.upgrade(sel.r, sel.c);
      else if (act === 'scrap') ctx.ui.demolish(sel.r, sel.c);
    };
    // #panel outlives this panel: its listeners go in destroy(), or each opening adds another and one click acts once per
    // opening (Look inside then built a viewer, and a WebGL context, per past opening until the map's own context was lost)
    const keydown = e => { if (e.key === 'Enter' && e.target.id === 'station-name-input') { e.preventDefault(); ctx.ui.rename(e.target.value); } };
    host.addEventListener('click', click);
    host.addEventListener('keydown', keydown);
    render();
    return { update() { tickTimers(F.body, ctx.meta); if (document.activeElement && document.activeElement.id === 'station-name-input') return; render(); }, destroy() { host.removeEventListener('click', click); host.removeEventListener('keydown', keydown); } };
  },

  // ---------------------------------------------------------- Market (6.4 → 14px rows)
  market(host, ctx) {
    const F = frame(host, { id: 'market', title: 'Market', sub: '' }, ctx), sig = {};
    let openRow = null;   // A4: the good whose From / Wanted by line is open (tap or click a row)
    // Best moves now: up to three things that would earn more at this moment, the most valuable first. Each is read from
    // the same numbers the trades use (Sim.buyPrice / sellPrice, storage, the Boom and the Glut), so it never promises
    // what the sim does not do.
    const wanted = g => Object.values(PLANETS).some(pl => pl.imports.includes(g));
    const usual = g => GOODS[g].base * (((Sim.bias(Sim.state) || {}).goods || {})[g] || 1);   // the base price, as this region values it
    const vsUsual = g => Math.round((Sim.effPrice(g) / usual(g) - 1) * 100);
    const tips = (s, T, boom, glut, buyPct, sellPct) => {
      const out = [], room = T.storage - T.stockTotal, nm = g => esc(GOODS[g].name);
      const sw = (g, k, on) => T.hasMarket ? `<button type="button" class="btn" data-tip-g="${g}" data-tip-k="${k}" data-tip-v="${on ? 1 : 0}">Turn ${k === 'buy' ? 'Buy' : 'Sell'} ${on ? 'on' : 'off'}</button>` : '';
      const build = `<button type="button" class="btn" data-act="mbuild">Open Build</button>`;
      if (!T.hasMarket) out.push([`Build a Trade Exchange. It unlocks the Buy and Sell switches, and each one widens what you keep on every trade by 10 points.`, build]);
      if (boom && s.stock[boom.good] > 0 && !s.policy[boom.good].sell) out.push([`Boom: ${nm(boom.good)} sells at three times its price until day ${boom.until}, and you hold ${s.stock[boom.good]}. Turn Sell on while it lasts.`, sw(boom.good, 'sell', true)]);
      if (boom && s.policy[boom.good].buy) out.push([`While the Boom lasts, ships charge three times as much for ${nm(boom.good)}. Turn Buy off until day ${boom.until}.`, sw(boom.good, 'buy', false)]);
      if (glut && s.stock[glut.good] > 0 && s.policy[glut.good].sell) out.push([`Glut: ${nm(glut.good)} sells at half price until day ${glut.until}. Turn Sell off and hold your ${s.stock[glut.good]}.`, sw(glut.good, 'sell', false)]);
      if (T.storage > 0 && room <= Math.max(5, T.storage * 0.1)) out.push([`Storage is nearly full (${Fmt.n(T.stockTotal)} of ${Fmt.n(T.storage)}). Ships can only sell you what fits, and what does not fit goes to a broker at half price. Build a Cargo Warehouse.`, build]);
      const dear = GOOD_IDS.filter(g => !(boom && boom.good === g) && s.stock[g] > 0 && !s.policy[g].sell && vsUsual(g) >= 20).sort((a, b) => vsUsual(b) - vsUsual(a))[0];
      if (dear) out.push([`${nm(dear)} is ${vsUsual(dear)}% above its usual price and you hold ${s.stock[dear]}. Turn Sell on.`, sw(dear, 'sell', true)]);
      const cheap = GOOD_IDS.filter(g => !(boom && boom.good === g) && !s.policy[g].buy && room > 0 && wanted(g) && vsUsual(g) <= -15).sort((a, b) => vsUsual(a) - vsUsual(b))[0];
      if (cheap) out.push([`${nm(cheap)} is ${-vsUsual(cheap)}% below its usual price. Turn Buy on and hold it until the price comes back.`, sw(cheap, 'buy', true)]);
      const dead = GOOD_IDS.filter(g => s.stock[g] > 0 && !wanted(g)).sort((a, b) => s.stock[b] - s.stock[a])[0];
      if (dead && T.storage > 0 && room <= T.storage * 0.3) out.push([`Nobody nearby wants ${nm(dead)}, and your ${s.stock[dead]} take up room. The broker pays half price for it.`, '']);
      if (!out.length) out.push([`Nothing needs changing. Every unit bought at ${buyPct}% and sold at ${sellPct}% keeps ${sellPct - buyPct}% of its price: more ships and another Trade Exchange mean more of that.`, '']);
      return out.slice(0, 3);
    };
    const guide = (T, buyPct, sellPct) => Overlays.modal({ kind: 'confirm', icon: 'market', tag: 'Market', title: 'How trading pays',
      html: `<ol class="mguide"><li>A ship that arrives sells you its cargo, for every good whose <b>Buy</b> switch is on. You pay <b>${buyPct}%</b> of the price in the table.</li>` +
        `<li>Then it buys what its home world needs from your stock, for every good whose <b>Sell</b> switch is on. It pays <b>${sellPct}%</b>.</li>` +
        `<li>So a unit bought and sold at the same price keeps <b>${sellPct - buyPct}%</b> of it. Each Trade Exchange you build adds 10 more.</li>` +
        `<li>Room left in its hold it fills with your other goods on Sell, at <b>${Math.round((0.85 + T.margin) * 100)}%</b>.</li>` +
        `<li>Prices drift a little each day and pull back toward their usual level. A Boom triples one good for four days; a Glut halves one.</li></ol>` +
        `<p class="mguide-h">To earn more</p><ul class="mguide"><li>Keep room in storage. A ship can only sell you what fits, and what does not fit goes to a broker at half price.</li>` +
        `<li>Keep credits on hand. A ship can only sell you what you can pay for.</li>` +
        `<li>Choose a good in the table to see which worlds want it, and stock what your visitors buy.</li>` +
        `<li>Turn Sell off to hold a good through a Glut. Turn it on again when the price recovers or a Boom comes.</li>` +
        `<li>More ships mean more trades: build another Docking Bay, raise your reputation and sign a Trade Contract.</li>` +
        `<li>The broker pays half price. Use it only to clear what nobody wants.</li></ul>`,
      actions: [{ label: 'Got it', primary: true }] });
    const render = () => {
      const s = ctx.state(); if (!s) return;
      const T = Sim.totals();
      const buyPct = Math.round((0.65 - T.margin) * 100), sellPct = Math.round((1.05 + T.margin) * 100);
      F.setSub(`Trade exchange ${MID} Storage ${Fmt.n(T.stockTotal)} / ${Fmt.n(T.storage)}`);
      let h = `<p class="lead">Ships sell cargo into your warehouses at <span class="num">${buyPct}%</span> of market price and buy what their home world needs at <span class="num">${sellPct}%</span>. ${ctx.ui.phone ? 'Tap a row to see which worlds sell it and which want it.' : 'Hover or click a row for the worlds that want it.'} <button type="button" class="linkish" data-act="mguide">How trading pays</button></p>`;
      const boom = s.fx.boom && s.day < s.fx.boom.until ? s.fx.boom : null, glut = s.fx.glut && s.day < s.fx.glut.until ? s.fx.glut : null;
      if (boom || glut) {
        h += `<div class="chips">`;
        if (boom) h += `<span class="chip good" data-shape="up">Boom ${MID} ${esc(GOODS[boom.good].name)} ${GLYPH.times}3 ${GLYPH.arrow} D${boom.until}</span>`;
        if (glut) h += `<span class="chip warn" data-shape="sq">Glut ${MID} ${esc(GOODS[glut.good].name)} ${GLYPH.times}${GLYPH.half} ${GLYPH.arrow} D${glut.until}</span>`;
        h += `</div>`;
      }
      if (!T.hasMarket) h += `<div class="shelf-note warn"><i class="sq"></i>Needs a Trade Exchange ${MID} policies locked</div>`;
      h += `<div class="mtips"><p class="mtips-h">Best moves now</p>${tips(s, T, boom, glut, buyPct, sellPct).map(([t, b]) => `<div class="mtip"><span>${t}</span>${b}</div>`).join('')}</div>`;
      h += `<table class="market"><thead><tr><th class="kind"></th><th class="icon"></th><th>Good</th><th class="r stock">Stock</th><th class="r price">Price</th><th class="pol">Policy</th><th class="act"></th></tr></thead><tbody>`;
      for (const g of GOOD_IDS) {
        const G = GOODS[g], p = Sim.effPrice(g), pol = s.policy[g], stock = s.stock[g];
        const tr = p > G.base * 1.05 ? 'up c-good' : p < G.base * 0.95 ? 'down c-bad' : 'flat';
        const rowCls = boom && boom.good === g ? ' class="boom"' : glut && glut.good === g ? ' class="glut"' : '';
        const mult = boom && boom.good === g ? `<span class="mult">${GLYPH.times}3</span>` : glut && glut.good === g ? `<span class="mult">${GLYPH.times}${GLYPH.half}</span>` : '';
        const from = Object.values(PLANETS).filter(pl => pl.exports.includes(g)).map(pl => pl.name).join(', ');
        const to = Object.values(PLANETS).filter(pl => pl.imports.includes(g)).map(pl => pl.name).join(', ');
        const dis = T.hasMarket ? '' : ` disabled data-why="${esc(`Build ${MODULES.market ? MODULES.market.name : 'a market'} first: it opens buying and selling`)}"`;
        h += `<tr${rowCls} data-row="${g}" aria-expanded="${openRow === g}" title="From: ${esc(from)}&#10;Wanted by: ${esc(to || 'nobody nearby')}" style="--hue:${kindHue(G.kind)}"><td class="kind"><i></i></td><td class="icon">${Art.img('goods', g, 28, { alt: G.name, fallback: icon(g, 16) })}</td><td class="gname">${esc(G.name)}</td>` +
          `<td class="stock num">${stock}</td><td class="price num"><i class="tri ${tr}"></i><span class="prc">${p.toFixed(1)}</span>${mult}</td>` +
          `<td class="pol"><div class="seg small"><button type="button" data-g="${g}" data-k="buy" class="${pol.buy ? 'on' : ''}"${dis} title="Buy ${esc(G.name)} from ships">Buy</button><button type="button" data-g="${g}" data-k="sell" class="${pol.sell ? 'on' : ''}"${dis} title="Sell ${esc(G.name)} to ships">Sell</button></div></td>` +
          `<td class="act"><button type="button" class="btn icon small danger dump" data-dump="${g}" title="Sell all to a passing broker at half price" aria-label="Sell all ${esc(G.name)} to a broker"${stock ? '' : ` disabled data-why="You have no ${esc(G.name)} to sell"`}>${icon('dump', 14)}</button></td></tr>`;
        if (openRow === g) h += `<tr class="mdetail" style="--hue:${kindHue(G.kind)}"><td class="kind"><i></i></td><td colspan="6"><span class="mdl">Price</span> ${p.toFixed(1)} now ${MID} ${usual(g).toFixed(1)} usual (${vsUsual(g) >= 0 ? '+' : ''}${vsUsual(g)}%)<br><span class="mdl">From</span> ${esc(from || 'nowhere nearby')}<br><span class="mdl">Wanted by</span> ${esc(to || 'nobody nearby')}<br><button type="button" class="btn danger mbroker" data-dump="${g}"${stock ? '' : ` disabled data-why="You have no ${esc(G.name)} to sell"`}>${icon('dump', 14)}<span>Broker: sell all at half price</span></button></td></tr>`;
      }
      h += `</tbody></table>`;
      paint(F.body, h, sig, 'm');
    };
    F.body.addEventListener('click', e => {
      const act = e.target.closest('[data-act]');
      if (act && act.dataset.act === 'mguide') { const T = Sim.totals(); guide(T, Math.round((0.65 - T.margin) * 100), Math.round((1.05 + T.margin) * 100)); return; }
      if (act && act.dataset.act === 'mbuild') { ctx.ui.openPanel('build'); return; }
      const tip = e.target.closest('button[data-tip-g]');
      if (tip) { Sim.setPolicy(tip.dataset.tipG, tip.dataset.tipK, tip.dataset.tipV === '1'); ctx.sound.click(); render(); return; }
      const pol = e.target.closest('button[data-g][data-k]');
      if (pol) { if (pol.disabled) return; Sim.setPolicy(pol.dataset.g, pol.dataset.k, !ctx.state().policy[pol.dataset.g][pol.dataset.k]); ctx.sound.click(); return; }
      const dump = e.target.closest('button[data-dump]');
      if (!dump) { const row = e.target.closest('tr[data-row]'); if (row) { openRow = openRow === row.dataset.row ? null : row.dataset.row; render(); return; } }
      if (dump && !dump.disabled) ctx.ui.confirm('Sell to a broker?', `Everything in stock of <b>${esc(GOODS[dump.dataset.dump].name)}</b> goes to a passing broker at half price.`, () => Sim.dumpStock(dump.dataset.dump), { yes: 'Sell all', danger: true });
    });
    render();
    return { update: render, destroy() { } };
  },

  // ---------------------------------------------------------- Fleet (5.2): ships in the sector + companies
  fleet(host, ctx) {
    const F = frame(host, { id: 'fleet', title: 'Fleet', sub: '' }, ctx), sig = {};
    const STATE_WORD = { docked: ['Docked', 'good'], approach: ['On approach', 'ice'], queue: ['Holding', 'warn'], depart: ['Departing', 'ink'], leaving: ['Departing', 'ink'] };
    const render = () => {
      const s = ctx.state(); if (!s) return;
      const T = Sim.totals();
      const docked = s.ships.filter(x => x.state === 'docked').length, hold = s.ships.filter(x => x.state === 'queue').length;
      F.setSub(`${docked} docked ${MID} ${hold} holding ${MID} ${T.docks} berth${T.docks === 1 ? '' : 's'}${s.recentAway > 1.5 ? ` ${MID} <span class="c-warn">${GLYPH.sq} diverting</span>` : ''}`);
      let h = shelf('Ships in the sector', esc(`${s.ships.length} ship${s.ships.length === 1 ? '' : 's'}`), { first: true, hue: 'var(--ice)' });
      if (!s.ships.length) h += `<p class="idle">No ships in the lanes right now. Comms Relays and trust bring more.</p>`;
      const focused = ctx.ui.focusedShip();
      for (const sh of [...s.ships].sort((a, b) => (a.state === 'docked' ? 0 : a.state === 'approach' ? 1 : 2) - (b.state === 'docked' ? 0 : b.state === 'approach' ? 1 : 2))) {
        const co = coDef(sh.company), cls = SHIP_CLASSES[sh.cls], [word, wc] = STATE_WORD[sh.state] || ['In lane', 'ink'];
        const held = Object.values(sh.cargo || {}).reduce((a, q) => a + Math.max(0, q), 0);
        const extra = sh.state === 'docked' ? `leaves in ${Math.max(0, sh.dockedUntil - Sim.now()).toFixed(1)} d` : sh.state === 'queue' ? `${Math.max(0, Sim.now() - sh.waitStart).toFixed(1)} d for a berth` : sh.dock ? `Berth ${Fmt.grid(sh.dock.r, sh.dock.c)}` : '';
        // A6.3: the ship render, picked with the engine's rule (A6.2); the glyph stays as the fallback
        const sid = Art.shipId(sh), shipArt = sid ? `<span class="ship-art">${Art.img('ships', sid, 56, { alt: `${co ? co.name : sh.company} ${cls.name}`, w: 60, h: 56 })}</span>` : `<span class="ship-ic">${icon('ship', 18)}</span>`;
        h += `<div class="ship-row${focused === sh.id ? ' focused' : ''}" data-ship="${sh.id}" style="--hue:${coHue(sh.company)}" role="button" tabindex="0" title="Focus the camera on this ship">` +
          `<span class="ship-dot"></span>${shipArt}<div class="ship-main"><span class="ship-name">${esc(co ? co.name : sh.company)} <span class="tag">${esc(cls.name)}</span></span><span class="ship-sub">${esc(sh.captain)} ${MID} hold ${held}/${cls.cargo}${extra ? ` ${MID} ${esc(extra)}` : ''}</span></div>` +
          `<span class="chip ${wc}" data-shape="${wc === 'good' ? 'up' : wc === 'warn' ? 'sq' : 'sq'}">${word}</span></div>`;
      }
      const avg = Math.round(COMPANIES.reduce((a, c) => a + s.companies[c.id].trust, 0) / COMPANIES.length);
      h += shelf('Shipping companies', esc(`Trust avg ${avg}`), { hue: 'var(--sage)' });
      const goodsRow = (label, ids) => `<div class="goods-row"><span class="lbl">${label}</span>${ids.map(g => `<span style="color:${kindHue(GOODS[g].kind)}" title="${esc(GOODS[g].name)}">${Art.img('goods', g, 24, { alt: GOODS[g].name, fallback: icon(g, 14) })}</span>`).join('')}</div>`;
      for (const c of COMPANIES) {
        const co = s.companies[c.id], pl = PLANETS[c.home], locked = !!c.galactic && !T.galactic;
        let chips = '';
        if (co.office) chips += `<span class="chip good" data-shape="up">Office</span>`;
        if (s.day < co.contractUntil) chips += `<span class="chip ice" data-shape="sq">Contract ${GLYPH.arrow} D${co.contractUntil}</span>`;
        if (locked) chips += `<span class="chip ink" data-shape="sq">Needs Jump Gate</span>`;
        if (co.loan) chips += `<span class="chip amber" data-shape="sq">Loan ${Fmt.n(co.loan.remaining)} left ${MID} ${Fmt.n(co.loan.perDay)}/day</span>`;
        const tc = trustCls(co.trust), filled = Math.min(10, Math.floor(co.trust / 10));
        const flag = Art.flagship(c.id), flagArt = flag ? Art.img('ships', flag, 84, { alt: `${c.name} flagship`, cls: 'co-art' }) : '';   // A6.3 the company flagship
        const lend = (!locked && !co.loan) ? `<button type="button" class="btn${T.hasBank ? ' primary' : ''}" data-lend="${c.id}"${T.hasBank ? '' : ' disabled title="Build a Mercantile Bank first"'}>${icon('lend', 14)}<span>Lend</span></button>` : '';
        h += `<div class="co${locked ? ' locked' : ''}" style="--hue:${coHue(c.id)}"><i class="spine"></i>${flagArt}<div class="co-head"><span class="name">${esc(c.name)}</span><span class="tag">${esc(pl.name)}</span></div>` +
          `<div class="co-chips">${chips}</div><p class="blurb">${esc(c.blurb)}</p>` +
          goodsRow('Brings', pl.exports) + goodsRow('Buys', pl.imports) +
          `<div class="trust" title="Trust ${co.trust} / 100"><div class="trust-bar">${'<i class="on"></i>'.repeat(filled)}${'<i></i>'.repeat(10 - filled)}</div><span class="trust-val num">${co.trust} / 100</span><span class="chip ${tc}" data-shape="${TIER_SHAPE[tc]}">${TIER_WORD[tc]}</span></div>` +
          `<div class="co-foot"><span class="tag">Ships served ${co.served}</span>${lend}</div></div>`;
      }
      paint(F.body, h, sig, 'f');
    };
    F.body.addEventListener('click', e => {
      const b = e.target.closest('button[data-lend]'); if (b && !b.disabled) { ctx.ui.lendDialog(b.dataset.lend); return; }
      const row = e.target.closest('.ship-row[data-ship]'); if (row) ctx.ui.focusShip(+row.dataset.ship);
    });
    F.body.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.closest('.ship-row')) ctx.ui.focusShip(+e.target.closest('.ship-row').dataset.ship); });
    render();
    return { update: render, destroy() { } };
  },

  // ---------------------------------------------------------- Expeditions (4.6, 5.2)
  expeditions(host, ctx) {
    /*col:tabs*/ const colOpen = () => typeof Colonies !== 'undefined' && Colonies.on && (typeof Colonies.unlocked !== 'function' || Colonies.unlocked()) && typeof ColonyPanel !== 'undefined';   // a Colonies tab (ui/colonies.js), only once colonies are open (the unlock ladder: no locked tab)
    let col = colOpen(), tab = 'voyages';
    const F = frame(host, { id: 'expeditions', title: 'Expeditions', sub: '', tabs: col ? ColonyPanel.tabs() : null, tab }, ctx), sig = {};
    const wireTabs = () => { if (F.tabs) F.tabs.addEventListener('click', e => { const b = e.target.closest('.ptab'); if (b) { setTab(b.dataset.tab); ctx.sound.click(); } }); };
    // colonies unlocked while this panel is open: the tabs come at once, but never under a finger that is down (the strip moves the list)
    const addCol = () => { if (col || Hands.held() || !colOpen()) return; col = true; F.addTabs(ColonyPanel.tabs(), tab); wireTabs(); };
    const render = () => {
      const s = ctx.state(); if (!s) return;
      addCol();
      if (col && tab === 'colonies') { ColonyPanel.render(F, ctx, sig); return; }   /*col:render*/
      if (col) ColonyPanel.badge(F);
      const T = Sim.totals(), slots = ctx.meta.slots(), list = ctx.meta.expeditions().filter(x => x.status !== 'claimed');
      const hasDock = (T.counts.dock || 0) > 0;
      F.setSub(`${slots.used} of ${slots.max} slot${slots.max === 1 ? '' : 's'} in use ${MID} ${hasDock ? 'docking bay ready' : `<span class="c-warn">${GLYPH.sq} needs a Docking Bay</span>`}`);
      let h = '';
      const ready = list.filter(x => x.status === 'ready'), out = list.filter(x => x.status === 'out');
      if (list.length) {
        h += shelf('Under way', esc(`${ready.length} ready ${MID} ${out.length} out`), { first: true, hue: 'var(--ice)' });
        for (const x of [...ready, ...out]) {
          const def = sectorList().find(d => d.id === x.sector) || { id: x.sector, name: x.sector };
          const total = Math.max(1, x.endsAt - x.startedAt), left = Math.max(0, x.endsAt - Date.now());
          const skipAM = Math.max(1, Math.ceil(left / 60000 / 8));
          if (x.status === 'ready') {
            h += `<div class="exp-card ready" data-exp="${esc(x.id)}"><i class="spine"></i>${sectorArt(def.id, def, 52)}<div class="exp-main"><span class="exp-name">${esc(def.name)}</span><span class="exp-sub c-good">${GLYPH.up} Returned ${MID} loot sealed</span></div>` +
              `<button type="button" class="btn big primary" data-act="debrief" data-exp="${esc(x.id)}">${icon('chart', 16)}<span>Debrief</span></button></div>`;
          } else {
            h += `<div class="exp-card" data-exp="${esc(x.id)}"><i class="spine"></i>${ring(0, 52, 'var(--ice)', sectorArt(def.id, def, 34), { until: x.endsAt, total })}<div class="exp-main"><span class="exp-name">${esc(def.name)}</span><span class="exp-sub">Back in ${countdown(x.endsAt, 'c-ice')}</span></div>` +
              `<button type="button" class="btn am" data-act="instant" data-exp="${esc(x.id)}" title="Bring the crew home now">${icon('skip', 14)}<span>Return ${MID} ${skipAM} AM</span></button></div>`;
          }
        }
      }
      h += shelf('Destinations', esc(`${Fmt.n(s.credits)} cr available`), { first: !list.length, hue: 'var(--ice)' });
      if (!hasDock) h += `<div class="shelf-note warn"><i class="sq"></i>Build a Docking Bay to launch expeditions</div>`;
      const free = slots.used < slots.max;
      h += `<div class="dest-grid">`;
      sectorList().forEach((def, i) => {
        const ex = def.expedition || {}, EX = (typeof EXPEDITIONS !== 'undefined' && EXPEDITIONS) || {};
        const minutes = ex.minutes || (Array.isArray(EX.minutes) && EX.minutes[i]) || EXPEDITION_MINUTES[i] || 30;
        const cost = ex.cost || Math.round((EX.costBase || 400) * (1 + (EX.costPerIndex != null ? EX.costPerIndex : 0.5) * i));
        const charts = ctx.meta.charts(def.id), running = list.some(x => x.sector === def.id);
        const can = hasDock && free && s.credits >= cost && !running;
        const why = !hasDock ? 'Needs a Docking Bay' : running ? 'Crew already out there' : !free ? 'No free slot' : s.credits < cost ? `Need ${Fmt.n(cost - s.credits)} more` : '';
        h += `<div class="dest${running ? ' running' : ''}" style="--hue:${(SECTOR_LOOK[def.id] || SECTOR_LOOK.home).rim}">${Art.img('sectors', def.id, 192, { alt: def.name, cls: 'dest-art', w: 192, h: 120, fallback: planetSvg(def.id, 56, def) })}<div class="dest-main"><span class="dest-name">${esc(def.name)}</span>` +
          `<span class="dest-meta">${icon('clock', 12)}${Fmt.dur(minutes * 60000)}<span class="sep">${MID}</span>${icon('credits', 12)}${Fmt.n(cost)}</span>` +
          `<span class="charts" title="Charts ${charts} / 3">${[0, 1, 2].map(k => `<i class="${k < charts ? 'on' : ''}"></i>`).join('')}<span class="charts-lbl">${charts}/3 charted</span></span></div>` +
          `<button type="button" class="btn${can ? ' primary' : ''}" data-act="launch" data-sector="${esc(def.id)}"${can ? '' : ` disabled title="${esc(why)}"`}>${icon('expeditions', 14)}<span>${running ? 'Out' : 'Launch'}</span></button></div>`;
      });
      h += `</div>`;
      paint(F.body, h, sig, 'e', ctx.meta);
    };
    F.body.addEventListener('click', e => {
      if (col && tab === 'colonies') { ColonyPanel.click(e, ctx, render); return; }   /*col:click*/
      const b = e.target.closest('button[data-act]'); if (!b || b.disabled) return;
      const act = b.dataset.act;
      if (act === 'launch') ctx.ui.launch(b.dataset.sector);
      else if (act === 'debrief') ctx.ui.debrief(b.dataset.exp, b);
      else if (act === 'instant') ctx.ui.instantReturn(b.dataset.exp);
    });
    /*col:tab*/ const setTab = id => { addCol(); tab = col && id === 'colonies' ? 'colonies' : 'voyages'; F.setTab(tab); render(); };
    wireTabs();
    render();
    return { update() { tickTimers(F.body, ctx.meta); render(); }, destroy() { dropMapLabels(F.body); }, setTab };
  },

  // ---------------------------------------------------------- Map (4.5, 5.2): SVG constellation + sector card
  map(host, ctx) {
    const F = frame(host, { id: 'map', title: 'Galaxy', sub: '' }, ctx), sig = {};
    let picked = null;
    const NODE = [[.09, .70], [.22, .30], [.35, .74], [.48, .28], [.61, .70], [.74, .26], [.86, .66], [.95, .24]];
    const render = () => {
      const s = ctx.state(); if (!s) return;
      const rows = ctx.meta.sectors();
      if (!rows.length) { paint(F.body, '<p class="idle">Charting the galaxy…</p>', sig, 'map'); return; }
      const active = rows.find(r => r.status === 'active') || rows[0];
      if (!picked) picked = active.def.id;
      const owned = rows.filter(r => r.status === 'active' || r.status === 'owned').length;
      F.setSub(`${owned} of ${rows.length} sectors ${MID} ${esc(active.def.name)} active`);
      const W = 400, H = innerWidth < 400 ? 270 : 200, HALO = innerWidth < 340 ? 34 : innerWidth < 400 ? 32 : 26;   // the halo is the touch area: 44 px on a narrow phone too, whatever the name's width
      let svg = `<svg class="galaxy" viewBox="0 0 ${W} ${H}" width="100%" aria-label="Galaxy map" role="group">`;
      // routes
      for (let i = 0; i < rows.length - 1 && i < NODE.length - 1; i++) {
        const [ax, ay] = NODE[i], [bx, by] = NODE[i + 1];
        const lit = (rows[i].status === 'active' || rows[i].status === 'owned') && (rows[i + 1].status === 'active' || rows[i + 1].status === 'owned');
        svg += `<line class="route${lit ? ' lit' : ''}" x1="${ax * W}" y1="${ay * H}" x2="${bx * W}" y2="${by * H}"/>`;
      }
      rows.forEach((r, i) => {
        const [nx, ny] = NODE[i] || [.5, .5], x = nx * W, y = ny * H, look = SECTOR_LOOK[r.def.id] || SECTOR_LOOK.home;
        const cls = ['node', r.status, picked === r.def.id ? 'picked' : ''].filter(Boolean).join(' ');
        // A6.3: sector thumbnails (sectors/256) clipped to the node circles; the painted disc stays under them as the fallback
        const R = r.status === 'active' ? 16 : r.status === 'locked' ? 10 : 13, imgUrl = Art.url('sectors', r.def.id, R * 2);
        svg += `<g class="${cls}" data-sector="${esc(r.def.id)}" tabindex="0" role="button" aria-label="${esc(r.def.name)} ${esc(r.status)}" style="--hue:${look.rim}">` +
          `<circle class="halo" cx="${x}" cy="${y}" r="${HALO}"/><circle class="glow" cx="${x}" cy="${y}" r="${R + 6}"/><circle class="disc" cx="${x}" cy="${y}" r="${R}" fill="${r.status === 'locked' ? 'var(--surface-3)' : look.base}"/>` +
          (imgUrl ? `<clipPath id="gm-${esc(r.def.id)}"><circle cx="${x}" cy="${y}" r="${R - 1}"/></clipPath><image class="node-img" href="${imgUrl}" x="${x - R}" y="${y - R}" width="${R * 2}" height="${R * 2}" clip-path="url(#gm-${esc(r.def.id)})" preserveAspectRatio="xMidYMid slice"/>` : '') +
          (r.status === 'locked' ? `<path class="lock" d="M${x - 3} ${y - .5}h6v4h-6Z M${x - 2} ${y - .5}v-1.5a2 2 0 0 1 4 0v1.5" />` : '') +
          `<text class="node-lbl" x="${x}" y="${y + (ny > .5 ? R + 16 : -(R + 8))}" text-anchor="middle">${esc(r.def.name.toUpperCase())}</text></g>`;
      });
      svg += `</svg>`;
      const r = rows.find(x => x.def.id === picked) || active;
      const def = r.def, look = SECTOR_LOOK[def.id] || SECTOR_LOOK.home, sum = r.summary || {};
      const status = { active: ['Active sector', 'good', 'up'], owned: ['Owned', 'ice', 'sq'], unlockable: ['Ready to unlock', 'amber', 'sq'], locked: ['Locked', 'ink', 'sq'] }[r.status] || ['', 'ink', 'sq'];
      const gridTxt = `${esc(def.grid ? (Array.isArray(def.grid) ? def.grid.join('x') : `${def.grid.cols || def.grid.w || 15}x${def.grid.rows || def.grid.h || 9}`) : '15x9')} plot ${MID} ${esc(def.planet || def.world || (look.kind === 'belt' ? 'asteroid belt' : look.kind === 'nebula' ? 'violet nebula' : 'world'))}`;
      // A6.3: sectors/512 as a 16:10 hero with the name and the status chip over it; the planet head is the fallback
      const heroArt = Art.picture('sectors', def.id, 392, { alt: def.name, w: 392, h: 245, eager: true, sizes: '(min-width: 1100px) 420px, 100vw' });   // QA-1218: the 1024 cut where it is drawn wider than 512 (not on phones)
      let card = `<div class="sector-card" data-status="${esc(r.status)}" style="--hue:${look.rim}"><i class="spine"></i>` + (heroArt
        ? `<div class="sector-hero">${heroArt}<div class="sector-hero-cap"><span class="sector-name">${esc(def.name)}</span><span class="chip ${status[1]}" data-shape="${status[2]}">${status[0]}</span></div></div><div class="sector-grid micro">${gridTxt}</div>`
        : `<div class="sector-head">${planetSvg(def.id, 72, def)}<div class="sector-title"><span class="sector-name">${esc(def.name)}</span><span class="chip ${status[1]}" data-shape="${status[2]}">${status[0]}</span><span class="sector-grid micro">${gridTxt}</span></div></div>`);
      if (def.flavour || def.flavor || def.desc) card += `<p class="body sector-flavour">${esc(def.flavour || def.flavor || def.desc)}</p>`;
      const bias = biasText(def);
      if (bias) card += `<div class="sector-bias">${icon('trend-up', 12)}<span>${esc(bias)}</span></div>`;
      card += onlyHere(def.id, r.status === 'active' || r.status === 'owned');
      const ex = def.expedition || {};
      if (ex.minutes) card += `<div class="sector-bias">${icon('expeditions', 12)}<span>Expedition ${Fmt.dur(ex.minutes * 60000)} ${MID} ${Fmt.n(ex.cost || 0)} cr ${MID} ${ctx.meta.charts(def.id)}/3 charts</span></div>`;
      if (r.status === 'active' || r.status === 'owned') {
        card += `<div class="kv tight"><span>Station</span><span class="ink">${esc(sum.name || '—')}</span><span>Level</span><span class="num">${sum.level || 1}</span><span>Modules</span><span class="num">${sum.modules || 0}</span><span>Banked</span><span class="num amber">${Fmt.n(sum.banked || 0)} cr</span></div>`;
      } else {
        card += `<div class="sector-lock"><span class="lock-ic">${icon('lock', 16)}</span><span class="lock-text">${esc(r.why || unlockText(def))}</span></div>`;
      }
      const amCost = def.unlock && (def.unlock.am || def.unlock.AM);
      card += `<div class="actions">`;
      if (r.status === 'active') card += `<span class="why">You are here.</span>`;
      else if (r.status === 'owned') card += `<button type="button" class="btn big primary" data-act="travel" data-sector="${esc(def.id)}">${icon('travel', 16)}<span>Travel</span></button>`;
      else {
        card += `<button type="button" class="btn big primary" data-act="unlock" data-sector="${esc(def.id)}"${r.status === 'unlockable' ? '' : ` disabled data-why="${esc(r.why || unlockText(def))}"`}>${icon('lock', 16)}<span>Unlock</span></button>`;
        if (amCost) card += `<button type="button" class="btn big am" data-act="unlock-am" data-sector="${esc(def.id)}"${ctx.meta.am() >= amCost ? '' : ` disabled title="Need ${Fmt.n(amCost - ctx.meta.am())} more AM"`}>${icon('am', 16)}<span>Unlock ${MID} ${amCost} AM</span></button>`;
        if (def.unlock && def.unlock.pass) card += `<button type="button" class="btn big am" data-act="store">${icon('store', 16)}<span>Sector Pass</span></button>`;
      }
      card += `</div></div>`;
      if (paint(F.body, `<div class="galaxy-wrap">${svg}</div>${card}`, sig, 'map')) fitMapLabels(F.body, '.galaxy');
    };
    // what only this region can build, owned or not; the button only where its screen is open already (the ladder's word)
    const onlyHere = (id, owned) => {
      const o = ctx.meta.onlyHere(id); if (!o) return '';
      let open = false;
      try { open = owned && (o.resort ? typeof Tourism !== 'undefined' && typeof ResortPanel !== 'undefined' && !!Tourism.unlocked() : typeof Specialty !== 'undefined' && typeof SpecialtyPanel !== 'undefined' && !!Specialty.open(id)); } catch (e) { /* not ready yet: the text alone */ }
      // an owned region stays quiet until the ladder's step, so a new town never names a screen it cannot open; the others show what is to come
      if (owned && !open && typeof Ladder !== 'undefined' && Ladder && Ladder.on && !Ladder.ok('specialties')) return '';
      return `<div class="only-here"><b>Only here: ${esc(o.name)}</b>${o.parts.length ? `<span>${esc(o.parts.join(', '))}</span>` : ''}${o.later.map(x => `<span>${esc(x.name)} ${/s$/.test(x.name) ? 'open' : 'opens'} at station level ${x.level}</span>`).join('')}` +
        `${open ? `<button type="button" class="btn big" data-act="only-here" data-sector="${esc(id)}"><span>Open ${esc(o.name)}</span></button>` : ''}</div>`;
    };
    const unlockText = def => {
      const u = def.unlock; if (!u) return 'Reach the next level to chart a route.';
      if (typeof u === 'string') return u;
      const parts = [];
      if (u.level > 1) parts.push(`station level ${u.level}`); if (u.credits) parts.push(`${Fmt.n(u.credits)} cr`); if (u.charts) parts.push(`${u.charts} chart${u.charts === 1 ? '' : 's'}`);
      let t = parts.length ? `Needs ${parts.join(', ')}` : 'Locked';
      if (u.am) t += ` ${MID} or ${u.am} AM now`; if (u.pass) t += ` ${MID} or the Sector Pass`;
      return t;
    };
    // SECTORS[id].bias { goods: {ore: 1.4}, events: {flare: 2}, residents, rent, refinery, fuel, gate, traffic } -> one line
    const biasText = def => {
      if (def.biasText) return def.biasText;
      const b = def.bias; if (!b) return '';
      if (typeof b === 'string') return b;
      const out = [], pct = v => `${v >= 1 ? '+' : ''}${Math.round((v - 1) * 100)}%`;
      const goods = Object.entries(b.goods || {}).filter(([, v]) => v !== 1);
      if (goods.length) { const byV = {}; for (const [g, v] of goods) (byV[v] ||= []).push(GOODS[g] ? GOODS[g].name.toLowerCase() : g); for (const [v, names] of Object.entries(byV)) out.push(`${Fmt.cap(names.join(', '))} ${pct(+v)}`); }
      for (const [ev, v] of Object.entries(b.events || {})) if (v !== 1) out.push(`${Fmt.cap(ev === 'flare' ? 'flares' : ev)} ${GLYPH.times}${v}`);
      if (b.residents === 0) out.push('No residents'); else if (b.residents && b.residents !== 1) out.push(`Residents grow ${GLYPH.times}${b.residents}`);
      if (b.rent && b.rent !== 1) out.push(`Rent ${pct(b.rent)}`); if (b.refinery && b.refinery !== 1) out.push(`Refinery ${pct(b.refinery)}`);
      if (b.fuel && b.fuel !== 1) out.push(`Fuel ${pct(b.fuel)}`); if (b.gate && b.gate !== 1) out.push(`Gate traffic ${pct(b.gate)}`); if (b.traffic && b.traffic !== 1) out.push(`Traffic ${pct(b.traffic)}`);
      return out.length ? out.join(` ${MID} `) : 'Balanced lanes';
    };
    F.body.addEventListener('click', e => {
      const n = e.target.closest('.node[data-sector]'); if (n) { picked = n.dataset.sector; ctx.sound.click(); sig.map = ''; render(); return; }
      const b = e.target.closest('button[data-act]'); if (!b || b.disabled) return;
      const id = b.dataset.sector, act = b.dataset.act;
      if (act === 'travel') ctx.ui.travel(id);
      else if (act === 'unlock') ctx.ui.unlock(id, false);
      else if (act === 'unlock-am') ctx.ui.unlock(id, true);
      else if (act === 'only-here') { const o = ctx.meta.onlyHere(id); if (o && o.resort) { if (typeof ResortPanel !== 'undefined') ResortPanel.show(); } else if (typeof SpecialtyPanel !== 'undefined') SpecialtyPanel.show(id); }
      else if (act === 'store') ctx.ui.openPanel('store');
    });
    F.body.addEventListener('keydown', e => { const n = e.target.closest && e.target.closest('.node[data-sector]'); if (n && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); picked = n.dataset.sector; sig.map = ''; render(); } });
    render();
    return { update: render, destroy() { dropMapLabels(F.body); }, pick(id) { picked = id; sig.map = ''; render(); } };
  },

  // ---------------------------------------------------------- Missions (4.7, 5.2)
  missions(host, ctx) {
    let tab = 'missions';
    const LO = typeof LiveOpsPanel !== 'undefined' ? LiveOpsPanel : null;   /*lo:tab*/ // the calendar's Events tab (ui/liveops-panel.js)
    const F = frame(host, { id: 'missions', title: 'Missions', sub: '', tabs: [{ id: 'missions', label: 'Missions' }, { id: 'achievements', label: 'Achievements' }].concat(LO ? LO.tabs() : []), tab }, ctx), sig = {};
    const open = new Set();
    const render = () => { if (tab === 'events' && LO) LO.render(F, ctx, sig); else if (tab === 'achievements') renderAch(); else renderMissions(); };
    // A1.3: lifetime, tiered; claimable first, then in progress, gold last
    const renderAch = () => {
      const list = ctx.meta.achievements();
      const claimable = list.filter(a => a.claimable).length, golds = list.filter(a => a.done).length;
      F.setSub(`${golds} of ${list.length} gold${claimable ? ` ${MID} <span class="c-amber">${claimable} to claim</span>` : ''}`);
      const order = a => a.claimable ? 0 : a.done ? 2 : 1;
      let h = shelf('Career', esc(claimable ? `${claimable} to claim` : 'bronze · silver · gold'), { first: true });
      if (!list.length) h += `<p class="idle">Achievements track your whole career: ships served, credits collected, rings cleared, sectors opened.</p>`;
      for (const a of [...list].sort((x, y) => order(x) - order(y))) h += achRow(a);
      paint(F.body, h, sig, 'ach');
    };
    const achRow = a => {
      const tier = Math.max(0, Math.min(3, a.tier || 0)), goal = Math.max(1, a.goal || 1), p = a.done ? 1 : Math.min(1, (a.progress || 0) / goal);
      const segs = TIER_WORDS.map((w, i) => `<i class="${i < tier ? 'on ' + w : i === tier && !a.done ? 'cur ' + w : ''}"${i === tier && !a.done ? ` style="--p:${(p * 100).toFixed(1)}%"` : ''}></i>`).join('');
      const ic = (typeof Icons !== 'undefined' && Icons && typeof Icons.has === 'function' && a.icon && Icons.has(a.icon)) ? a.icon : 'award';
      // A6.3: the badge of the highest tier earned (bronze, dimmed, before the first); the glyph is the fallback
      const earned = a.done ? 'gold' : tier ? TIER_WORDS[tier - 1] : null;
      const badge = Art.img('badges', Art.achId(earned || 'bronze'), 44, { alt: earned ? `${Fmt.cap(earned)} badge` : 'No badge yet' });
      return `<div class="ach${a.claimable ? ' claimable' : a.done ? ' done' : ''}" data-ach="${esc(a.id)}"><i class="spine"></i><span class="ach-ic${badge ? (earned ? ' ' + earned : ' none') : ''}">${badge || icon(ic, 20)}</span>` +
        `<div class="ach-main"><div class="ach-title">${esc(a.title)}${a.done ? ` <span class="tier-chip gold">Gold</span>` : tier ? ` <span class="tier-chip ${TIER_WORDS[tier - 1]}">${Fmt.cap(TIER_WORDS[tier - 1])}</span>` : ''}</div>` +
        `<div class="ach-desc">${esc(a.desc || '')}</div>` +
        `<div class="ach-prog"><span class="tiers" title="Bronze, silver, gold">${segs}</span><span class="num">${a.done ? 'Complete' : `${Fmt.n(Math.min(a.progress || 0, goal))} / ${Fmt.n(goal)}`}</span>${!a.done && a.nextAM ? `<span class="rchip am sm">${icon('am', 12)}<span>${Fmt.n(a.nextAM)} AM</span></span>` : ''}</div></div>` +
        (a.claimable ? `<button type="button" class="btn big primary" data-claim-ach="${esc(a.id)}">${icon('collect', 16)}<span>Claim</span></button>` : '') + `</div>`;
    };
    const renderMissions = () => {
      const all = ctx.meta.missions();
      // three active at a time (4.7): the `active` flag when Meta sets it, else the next open mission in each chapter
      let active;
      if (all.some(m => m.active != null)) active = all.filter(m => m.active || m.claimable);
      else {
        const slots = ctx.meta.rank().level >= 4 ? 4 : 3, seen = new Set(); active = [];
        for (const m of all) { if (m.done || m.claimed) continue; if (m.claimable) { active.push(m); continue; } if (seen.has(m.chapter)) continue; seen.add(m.chapter); active.push(m); }
        active = active.sort((a, b) => (b.claimable ? 1 : 0) - (a.claimable ? 1 : 0)).slice(0, slots);
      }
      const claimable = all.filter(m => m.claimable).length, done = all.filter(m => m.done || m.claimed).length;
      F.setSub(`${done} of ${all.length} complete${claimable ? ` ${MID} <span class="c-amber">${claimable} to claim</span>` : ''}`);
      let h = shelf('Active', esc(`${active.length} of ${(typeof Meta !== 'undefined' && typeof Meta.missionSlots === 'function') ? Meta.missionSlots() : 3}`), { first: true });
      if (!active.length) h += `<p class="idle">Every goal is complete. New chapters open as the station grows.</p>`;
      for (const m of active) h += missionCard(m, true);
      const chapters = [];
      for (const m of all) { let ch = chapters.find(c => c.name === (m.chapter || 'Missions')); if (!ch) { ch = { name: m.chapter || 'Missions', items: [] }; chapters.push(ch); } ch.items.push(m); }
      for (const ch of chapters) {
        const d = ch.items.filter(m => m.done || m.claimed).length, isOpen = open.has(ch.name);
        h += `<button type="button" class="shelf chapter${isOpen ? ' open' : ''}" data-chapter="${esc(ch.name)}" aria-expanded="${isOpen}"><span class="shelf-label">${icon('chevron-right', 12, 'chev')}${esc(ch.name)}</span><span class="shelf-tag">${d}/${ch.items.length} done</span></button>`;
        if (isOpen) h += `<div class="chapter-body">${ch.items.map(m => missionCard(m, false)).join('')}</div>`;
      }
      paint(F.body, h, sig, 'mi');
    };
    const missionCard = (m, big) => {
      const goal = Math.max(1, m.goal || 1), p = Math.min(1, (m.progress || 0) / goal), state = m.claimable ? 'claimable' : (m.done || m.claimed) ? 'done' : '';
      return `<div class="mission${big ? ' big' : ''} ${state}" data-mission="${esc(m.id)}"><i class="spine"></i><div class="mission-main"><div class="mission-title">${(m.done || m.claimed) && !m.claimable ? icon('check', 14) : ''}${esc(m.title)}</div>` +
        (big || !state ? `<div class="mission-desc">${esc(m.desc || '')}</div>` : '') +
        `<div class="mission-prog"><span class="meter amber" style="--p:${(p * 100).toFixed(1)}%"></span><span class="num">${Fmt.n(Math.min(m.progress || 0, goal))} / ${Fmt.n(goal)}</span></div>` +
        `<div class="mission-reward">${Overlays.rewardChips(m.reward, 'sm')}</div></div>` +
        (m.claimable ? `<button type="button" class="btn big primary" data-claim="${esc(m.id)}">${icon('collect', 16)}<span>Claim</span></button>` : (m.done || m.claimed) ? `<span class="chip good" data-shape="up">Claimed</span>` : '') + `</div>`;
    };
    const setTab = id => { tab = id === 'achievements' ? 'achievements' : id === 'events' && LO && LO.tabs().length ? 'events' : 'missions'; F.setTab(tab); render(); };
    if (F.tabs) F.tabs.addEventListener('click', e => { const b = e.target.closest('.ptab'); if (b) { setTab(b.dataset.tab); ctx.sound.click(); } });
    F.body.addEventListener('click', e => {
      if (tab === 'events' && LO && LO.click(e, ctx, () => { sig.lo = ''; render(); })) return;
      const b = e.target.closest('button[data-claim]'); if (b) { ctx.ui.claimMission(b.dataset.claim, b); return; }
      const ab = e.target.closest('button[data-claim-ach]'); if (ab) { ctx.ui.claimAchievement(ab.dataset.claimAch, ab); return; }
      const ch = e.target.closest('.chapter[data-chapter]'); if (ch) { const n = ch.dataset.chapter; if (open.has(n)) open.delete(n); else open.add(n); ctx.sound.click(); sig.mi = ''; render(); }
    });
    render();
    return { update: render, destroy() { }, setTab };
  },

  // ---------------------------------------------------------- Registry (4.10, 5.2)
  registry(host, ctx) {
    uxStyle();   // the cards' tap height (UX 1219)
    let tab = 'ships';
    const F = frame(host, { id: 'registry', title: 'Registry', sub: '', tabs: [{ id: 'ships', label: 'Ships' }, { id: 'species', label: 'Species' }, { id: 'artifacts', label: 'Artifacts' }], tab }, ctx), sig = {};
    const RARITY_HUE = { common: 'var(--ice)', uncommon: 'var(--sage)', rare: 'var(--amber)', epic: 'var(--rose)', legendary: 'var(--am)' };
    const render = () => {
      const col = ctx.meta.collection(); const items = col[tab] || [];
      const found = items.filter(i => i.found).length;
      const totalAll = ['ships', 'species', 'artifacts'].reduce((a, k) => a + (col[k] || []).length, 0), foundAll = ['ships', 'species', 'artifacts'].reduce((a, k) => a + (col[k] || []).filter(i => i.found).length, 0);
      F.setSub(`${foundAll} of ${totalAll} catalogued ${MID} ${esc(Fmt.cap(tab))} ${found}/${items.length}`);
      // sets from COLLECTION.sets (4.10): all ships of a company, all species, all artifacts of a sector; leftovers in "Catalogue"
      const defs = (typeof COLLECTION !== 'undefined' && COLLECTION && Array.isArray(COLLECTION.sets)) ? COLLECTION.sets.filter(s => s.kind === tab) : [];
      const sets = defs.map(s => ({ key: s.name, id: s.id, reward: s.reward, items: s.items.map(id => items.find(i => i.id === id)).filter(Boolean) })).filter(s => s.items.length);
      const placed = new Set(sets.flatMap(s => s.items.map(i => i.id)));
      const rest = items.filter(i => !placed.has(i.id));
      if (rest.length) sets.push({ key: sets.length ? 'Catalogue' : Fmt.cap(tab), items: rest });
      const hueOf = it => tab === 'ships' ? coHue(it.fam || it.company) : (SECTOR_LOOK[it.fam] || {}).rim || RARITY_HUE[it.rarity] || 'var(--ivory)';
      let h = `<div class="setbar"><span class="tile-lbl">${esc(Fmt.cap(tab))} found</span><span class="meter rose" style="--p:${items.length ? (found / items.length * 100).toFixed(1) : 0}%"></span><span class="num">${found} / ${items.length}</span></div>`;
      if (!items.length) h += `<p class="idle">Nothing catalogued yet. Serve ships and launch expeditions to fill the registry.</p>`;
      sets.forEach((set, si) => {
        const d = set.items.filter(i => i.found).length, complete = d === set.items.length && set.items.length > 0;
        const reward = set.reward;
        h += shelf(set.key, `${d}/${set.items.length}${complete ? ` ${MID} <span class="c-good">${GLYPH.up} complete</span>` : reward ? ` ${MID} pays ${reward.am ? reward.am + ' AM' : reward.credits ? Fmt.n(reward.credits) + ' cr' : ''}${reward.title ? ` + "${esc(reward.title)}"` : ''}` : ''}`, { first: si === 0, hue: 'var(--rose)' });
        h += `<div class="sil-grid">`;
        set.items.forEach((it, i) => {
          const hue = hueOf(it);
          // A6.3: the 256 render (found in colour, unfound as a dark cut-out with the lock); the silhouette is the fallback
          const art = Art.img(tab, it.id, 76, { alt: it.found ? it.name : 'Unknown', cls: it.found ? '' : 'unfound' });
          h += `<div class="sil-card${it.found ? ' found' : ''}" style="--hue:${hue}" title="${esc(it.found ? (it.lore || it.name) : 'Not yet found')}" tabindex="0" role="button" data-item="${esc(it.id)}">${art ? `<span class="sil-art">${art}${it.found ? '' : `<span class="sil-lock">${icon('lock', 14)}</span>`}</span>` : silhouette(tab, it, si * 7 + i, it.found, hue)}` +
            `<span class="sil-name">${it.found ? esc(it.name) : 'Unknown'}</span>${it.rarity ? `<span class="sil-rarity micro">${esc(it.rarity)}</span>` : ''}${it.found && it.count > 1 ? `<span class="sil-count tag">${GLYPH.times}${it.count}</span>` : ''}` +
            (it.found && it.lore ? `<p class="sil-lore">${esc(it.lore)}</p>` : '') + `</div>`;
        });
        h += `</div>`;
      });
      paint(F.body, h, sig, 'r:' + tab);
    };
    // A6.3 detail sheet: the 512 render, the lore, and how it was (or can be) found
    const openDetail = (kind, it) => {
      if (!it) return;
      const hue = kind === 'ships' ? coHue(it.fam || it.company) : (SECTOR_LOOK[it.fam] || {}).rim || RARITY_HUE[it.rarity] || 'var(--ivory)', src = it.source || {};
      const img = Art.img(kind, it.id, 200, { alt: it.found ? it.name : 'Unknown', cls: it.found ? '' : 'unfound', eager: true });
      let how = '';
      if (src.serve) { const co = coDef(src.serve.company), n = src.serve.count || 1, cl = src.serve.cls && SHIP_CLASSES[src.serve.cls] ? ` ${SHIP_CLASSES[src.serve.cls].name.toLowerCase()}` : ''; how = `Serve ${n} ${co ? co.name : src.serve.company}${cl} ship${n === 1 ? '' : 's'}`; }
      else if (Array.isArray(src.expedition) && src.expedition.length) how = `Expeditions to ${src.expedition.map(id => (sectorList().find(d => d.id === id) || { name: id }).name).join(', ')}`;
      const kindWord = kind === 'ships' ? 'Ship' : kind === 'species' ? 'Species' : 'Artifact', kv = [];
      if (it.found && it.count) kv.push(`<span>Logged</span><span class="num">${GLYPH.times}${Fmt.n(it.count)}</span>`);
      if (kind === 'ships' && it.cls) kv.push(`<span>Class</span><span class="ink">${esc(SHIP_CLASSES[it.cls] ? SHIP_CLASSES[it.cls].name : it.cls)}</span>`);
      if (kind === 'ships' && it.fam && coDef(it.fam)) kv.push(`<span>Operator</span><span class="ink">${esc(coDef(it.fam).name)}</span>`);
      if (kind !== 'ships' && it.fam) kv.push(`<span>Sector</span><span class="ink">${esc((sectorList().find(d => d.id === it.fam) || { name: it.fam }).name)}</span>`);
      if (how) kv.push(`<span>${it.found ? 'Found by' : 'How to find'}</span><span class="ink">${esc(how)}</span>`);
      Overlays.sheet({ id: 'registry', hue: 'rose', html: `<div class="reg-detail" style="--hue:${hue}"><div class="reg-art">${img || silhouette(kind, it, 0, it.found, hue)}</div><div class="reg-main">` +
        `<div class="sheet-kicker">${kindWord}${it.rarity ? ` ${MID} ${esc(it.rarity)}` : ''}</div><h2 class="sheet-title">${it.found ? esc(it.name) : 'Unknown'}</h2>` +
        (it.found && it.lore ? `<p class="sheet-lead reg-lore">${esc(it.lore).replace(/\n/g, '<br>')}</p>` : `<p class="sheet-lead">Not yet catalogued.${how ? '' : ' Keep serving ships and launching expeditions.'}</p>`) +
        (kv.length ? `<div class="kv tight">${kv.join('')}</div>` : '') + `</div></div>`, actions: [{ id: 'ok', label: 'Close', ghost: true }] });
    };
    const detail = (kind, id) => { const col = ctx.meta.collection(); openDetail(kind, (col[kind] || []).find(i => i.id === id)); };
    const setTab = id => { tab = ['ships', 'species', 'artifacts'].includes(id) ? id : 'ships'; F.setTab(tab); render(); };
    if (F.tabs) F.tabs.addEventListener('click', e => { const b = e.target.closest('.ptab'); if (!b) return; setTab(b.dataset.tab); ctx.sound.click(); });
    F.body.addEventListener('click', e => { const c = e.target.closest('.sil-card[data-item]'); if (c) { ctx.sound.click(); detail(tab, c.dataset.item); } });
    F.body.addEventListener('keydown', e => { const c = e.target.closest && e.target.closest('.sil-card[data-item]'); if (c && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); detail(tab, c.dataset.item); } });
    render();
    return { update: render, destroy() { }, setTab, detail };
  },

  // ---------------------------------------------------------- Store (7.3)
  store(host, ctx) {
    const F = frame(host, { id: 'store', title: 'Store', sub: '' }, ctx), sig = {};
    const want = { gold: null, hours: null };   // what the player typed into Bring here, kept across repaints
    // TREASURY.md 1: the Specials first (from the store Worker), then the Treasury (signed in), then the regular packs
    const specials = () => {
      const o = ctx.ui.shop().offers;
      if (!o.on || (o.why && !o.list)) return `<p class="fine shop-quiet">${icon('info', 12)}<span>Specials need a connection.</span></p>`;
      let h = shelf('Specials', o.list && o.list.length ? esc(`${o.list.length} for you now`) : null, { first: true, hue: 'var(--am)' });
      if (!o.list) return h + `<p class="fine shop-quiet">${icon('clock', 12)}<span>Looking for specials…</span></p>`;
      if (!o.list.length) return h + `<p class="fine shop-quiet">${icon('info', 12)}<span>No specials right now. New ones follow your station's level and sector.</span></p>`;
      // the one that gives the most for a dollar, by its own amounts and price, if it beats every bundle too (bestOf)
      // OFFERS.md 7: the deal of the moment leads, large: a running one-time offer, else this week's special, else the best value
      const at = featured(o.list), rest = o.list.map((x, i) => [x, i]).filter(([, i]) => i !== at);
      return h + dealHero(o.list[at], at === winner.offer) + (rest.length ? `<div class="offer-list">${rest.map(([x, i]) => offerCard(x, i === winner.offer)).join('')}</div>` : '') + valueNote();
    };
    const timedAt = (list, kind) => list.findIndex(x => x.kind === kind && x.endsAt && x.endsAt > Date.now());
    // a player who has never bought here is shown the Founding Offer (double on the first purchase) after a running one-time offer
    const featured = list => { let i = timedAt(list, 'timed'); if (i >= 0) return i; i = list.findIndex(x => x.id === 'welcome'); if (i >= 0) return i; i = timedAt(list, 'weekly'); if (i >= 0) return i; if (winner.offer >= 0) return winner.offer; i = list.findIndex(x => !(x.content.items || []).length); return i >= 0 ? i : 0; };
    // the hero: the ribbon says only what is true of it (a real 24-hour clock, a real week, the computed best value)
    const dealHero = (o, best) => {
      const r = OfferValue.ratio(o.content, o.priceCents), l = OfferValue.label(r), kind = o.kind === 'timed' && o.endsAt ? 'timed' : o.kind === 'weekly' && o.endsAt ? 'weekly' : '';
      const ribbon = kind === 'timed' ? 'One-time offer' : kind === 'weekly' ? 'This week only' : o.id === 'welcome' ? 'First purchase: double' : best ? 'Best value' : 'Special';
      const big = l ? `<b class="num">${esc(l)}</b><span>${l.endsWith('×') ? 'value' : 'more'}</span>` : '';
      return `<div class="deal-hero offer${kind ? ' ' + kind : ''}${best ? ' best' : ''}"><i class="spine"></i><span class="deal-ribbon">${esc(ribbon)}</span>` +
        `${OfferArt.html(o.content, { cls: 'offer-pic deal-pic', fallback: icon('am', 40) })}` +
        `<div class="deal-head"><span class="deal-name">${esc(o.title)}</span><span class="deal-what">${esc(Fmt.cap(shopContentLine(o.content)))}</span></div>` +
        (big ? `<div class="deal-val" title="${esc(Fmt.cap(OfferValue.sentence(r)))}"><span class="deal-big">${big}</span>${best && kind ? `<span class="val-chip best">Best value</span>` : ''}<span class="deal-small">${esc(Fmt.cap(OfferValue.sentence(r)))}.</span></div>` : '') +
        (o.endsAt ? `<div class="deal-ends">${icon('clock', 16)}<span>${kind === 'timed' ? 'One time only, ends in' : 'Ends in'}</span> ${countdown(o.endsAt, 'clock')}</div>` : '') +
        `<button type="button" class="deal-buy" data-offer="${esc(o.id)}" aria-label="${esc(o.title)} for ${esc(o.priceLabel)}"><span>Get it</span><span class="num">${esc(o.priceLabel)}</span></button></div>`;
    };
    // OFFERS.md: every card shows its own picture (a pile as large as the amount, a pack's own pictures), says plainly
    // what it brings, and how far a dollar goes in it against the smallest regular bundle. "Best value" is worked out
    // here from the amounts and the price; a badge from the store that claims it for another offer is not shown.
    const valueChip = (r, best) => { const l = OfferValue.label(r); return (best ? `<span class="val-chip best">Best value</span>` : '') + (l ? `<span class="val-chip" title="${esc(Fmt.cap(OfferValue.sentence(r)))}">${esc(l)} value</span>` : ''); };
    const valueNote = () => { const b = OfferValue.base(), g = b.goldSku; return g ? `<p class="fine val-note">${icon('info', 12)}<span>"Value" is what ${ctx.store.mode() === 'native' ? 'your money' : 'a dollar'} buys, against the smallest bundle: ${Fmt.n(OfferValue.goldOf(g))} Antimatter for ${esc(g.priceLabel)}${b.hoursSku ? `, or ${Fmt.n(OfferValue.hoursOf(b.hoursSku))} hours of income for ${esc(b.hoursSku.priceLabel)}` : ''}.</span></p>` : ''; };
    const offerCard = (o, best) => {
      const r = OfferValue.ratio(o.content, o.priceCents), n = (o.content.items || []).length, each = n > 1 ? (ctx.store.mode() === 'native' ? `${Fmt.n(n)} looks` : `${Fmt.n(n)} looks, $${(o.priceCents / 100 / n).toFixed(2)} each`) : '';   // a store app shows the store's own price in the buyer's currency: no dollar figure worked out from the catalogue beside it
      const badge = o.badge && !(/best value/i.test(o.badge)) ? `<span class="offer-badge">${esc(o.badge)}</span>` : '';
      return `<div class="offer${best ? ' best' : ''}${n > 1 ? ' wide' : ''}${o.kind === 'timed' ? ' timed' : o.kind === 'weekly' ? ' weekly' : ''}"><i class="spine"></i>${OfferArt.html(o.content, { fallback: icon('am', 20) })}` +
        `<div class="offer-main">${badge}<span class="offer-name">${esc(o.title)}</span>` +
        `<span class="offer-what">${esc(Fmt.cap(shopContentLine(o.content)))}</span>${o.blurb ? `<span class="offer-blurb">${esc(o.blurb)}</span>` : ''}` +
        `<span class="offer-val">${valueChip(r, best)}${each ? `<span class="val-chip">${esc(each)}</span>` : ''}</span>` +
        (o.endsAt ? `<span class="offer-ends">${icon('clock', 12)}<span>${o.kind === 'timed' ? 'One time only, ends in' : 'Ends in'} ${countdown(o.endsAt, 'clock')}</span></span>` : '')   /*OFFERS.md 6*/ + `</div>` +
        `<button type="button" class="btn am offer-buy" data-offer="${esc(o.id)}" aria-label="${esc(o.title)} for ${esc(o.priceLabel)}">${esc(o.priceLabel)}</button></div>`;
    };
    const treasury = () => {
      const acct = ctx.account;
      if (!acct || !acct.available()) return '';
      if (!acct.state().signedIn) return `<div class="tre-invite"><span class="fine">${icon('cloud', 12)}<span>Sign in to keep purchases in a Treasury that every game shares.</span></span><button type="button" class="btn ghost" data-act="signin">${icon('cloud', 14)}<span>Sign in</span></button></div>`;
      const t = ctx.ui.shop().treasury;
      if (!t.data && !t.busy && !t.why) ctx.ui.shopRefresh();   // signed in while the panel was open
      let h = shelf('Treasury', 'shared by every game', { hue: 'var(--am)' });
      if (!t.data) return h + `<p class="fine shop-quiet">${icon(t.why ? 'warn' : 'clock', 12)}<span>${t.why ? 'The Treasury did not answer. What it holds is safe, and shows here when it does.' : 'Opening your Treasury…'}</span></p>`;
      const d = t.data, gold = want.gold == null ? d.gold : Math.max(0, Math.min(d.gold, Math.floor(want.gold) || 0)), hours = want.hours == null ? d.hours : Math.max(0, Math.min(d.hours, Math.round((want.hours || 0) * 10) / 10));
      h += `<div class="treasury"><i class="spine"></i>`;
      if (!d.gold && !d.hours) h += `<p class="tre-empty">Empty for now. Purchases made while signed in wait here for any game on your account.</p>`;
      else {
        if (d.gold) h += `<label class="tre-row"><span class="tre-ic">${Art.img('icons', 'antimatter', 28, { alt: '', fallback: icon('am', 18) })}</span><span class="tre-main"><span class="tre-val num">${Fmt.n(d.gold)}</span><span class="tre-lbl">Antimatter</span></span>` +
          `<input type="number" class="input tre-in" data-tre="gold" min="0" max="${d.gold}" step="1" value="${gold}" inputmode="numeric" aria-label="Antimatter to bring here"></label>`;
        if (d.hours) h += `<label class="tre-row"><span class="tre-ic">${Art.img('icons', 'credits', 28, { alt: '', fallback: icon('credits', 18) })}</span><span class="tre-main"><span class="tre-val num">${d.hours.toFixed(1)}</span><span class="tre-lbl">hours of income</span><span class="tre-sub">about ${Fmt.n(aboutN(shopMoney(d.hours)))} credits here</span></span>` +
          `<input type="number" class="input tre-in" data-tre="hours" min="0" max="${d.hours}" step="0.1" value="${hours}" inputmode="decimal" aria-label="Hours of income to bring here"></label>`;
        h += `<div class="tre-foot"><span class="fine">Hours turn into credits at this station's income when they arrive.</span><button type="button" class="btn primary" data-act="tre-bring">${icon('collect', 16)}<span>Bring here</span></button></div>`;
      }
      if (d.items.length) h += `<div class="tre-keep"><span class="tile-lbl">Keepsakes</span><span class="chips">${Overlays.rewardChips({ items: d.items.map(shopItemName) }, 'sm')}</span><span class="fine">Each one reaches every game on its own.</span></div>`;
      return h + `</div>`;
    };
    // "Best value" is said once in the whole Store: of the specials and the Antimatter bundles together, the one that
    // gives the most for a dollar
    const winner = { offer: -1, tile: -1 };
    const bestOf = am => {
      const o = ctx.ui.shop().offers, list = (o.on && o.list) || [];
      const all = [...list.map(x => ({ content: x.content, priceCents: x.priceCents })), ...am.map(i => ({ content: { gold: amOf(i) }, priceCents: i.priceCents }))];
      const at = OfferValue.best(all);
      winner.offer = at >= 0 && at < list.length ? at : -1; winner.tile = at >= list.length ? at - list.length : -1;
    };
    const render = () => {
      const cat = ctx.store.catalog(), mode = ctx.store.mode();
      bestOf(cat.filter(i => i.kind === 'am'));
      // each half keeps its words together: a narrow phone breaks the line at the dot, never inside "secure checkout"
      const nativeName = () => ({ apple: 'App Store', google: 'Google Play Store', microsoft: 'Microsoft Store' })[typeof Store !== 'undefined' && Store ? Store.nativeStore : ''] || 'store';
      F.setSub(`<span class="sub-part">${Art.img('icons', 'antimatter', 14, { alt: '' })}${Fmt.n(ctx.meta.am())} AM on hand</span> ${MID} <span class="sub-part">${mode === 'stripe' ? 'secure checkout' : mode === 'native' ? nativeName() : 'sandbox'}</span>`);
      const am = cat.filter(i => i.kind === 'am'), boosts = cat.filter(i => i.kind === 'credits' || i.kind === 'boost'), passes = cat.filter(i => i.kind === 'pass'), cosm = cat.filter(i => i.kind === 'cosmetic');
      const kept = ((ctx.ui.shop().treasury.data || {}).items) || [];   // keepsakes this account owns, on their way to this world
      for (const i of [...passes, ...cosm]) if (!i.owned && kept.includes(i.sku)) { i.owned = true; i.kept = true; }
      let h = mode !== 'stripe' && mode !== 'native' ? `<div class="ribbon"><i class="sq"></i>Test mode. Purchases are free and local until Stripe is connected.</div>` : '';
      h += specials() + treasury();
      h += `<div class="store-hero"><i class="spine"></i><div class="store-hero-head"><span class="store-hero-ic">${Art.img('icons', 'antimatter', 48, { alt: 'Antimatter', fallback: icon('am', 28) })}</span><div><div class="store-hero-title">Antimatter</div><p class="body">Skip waits, bring crews home early and open sectors on your own schedule. Earned by play, or bought here.</p></div></div>` +
        `<div class="am-tiles">${am.map((i, n) => tile(i, n === winner.tile)).join('')}</div></div>`;
      const relief = (typeof TIMERS !== 'undefined' && TIMERS.RELIEF_CONVOY) || { am: 10, minutes: 30 };
      const reliefRow = `<div class="sku" style="--hue:var(--am)"><i class="spine"></i><span class="sku-ic">${Art.img('icons', 'credits', 36, { alt: '', fallback: icon('credits', 20) })}</span><div class="sku-main"><span class="sku-name">Relief Convoy</span><span class="sku-desc">${relief.minutes} minutes of your whole station's rate, delivered now, paid with Antimatter you already hold.</span></div><button type="button" class="btn am" data-act="relief">${icon('am', 14)}<span>${relief.am} AM</span></button></div>`;
      h += shelf('Boosts', 'credits now', { hue: 'var(--amber)' }); h += `<div class="sku-list">${boosts.map(i => row(i, 'amber')).join('')}${reliefRow}</div>`;
      if (passes.length || cosm.length) { h += shelf('Passes and cosmetics', 'liveries show on your station', { hue: 'var(--rose)' }); h += `<div class="sku-list">${[...passes, ...cosm].map(i => row(i, i.kind === 'pass' ? 'am' : 'rose')).join('')}</div>`; }
      h += shelf('Restore purchases', null, { hue: 'var(--ice)' });
      // a store app restores through its own store (Apple: what this Apple ID owns), so it asks for no email "used at checkout"
      h += mode === 'native'
        ? `<div class="restore"><button type="button" class="btn" data-act="restore">${icon('reroll', 14)}<span>Restore purchases</span></button></div>`
        : `<div class="restore"><input type="email" class="input" id="restore-email" placeholder="email used at checkout" aria-label="Email used at checkout" autocomplete="email"><button type="button" class="btn" data-act="restore">${icon('reroll', 14)}<span>Restore</span></button></div>`;
      h += mode === 'native'
        // a store app: the store sets the price in the player's currency and handles refunds (Apple, Google Play, Microsoft)
        ? `<p class="legal micro">Prices are set by the ${nativeName()}, in your currency. Antimatter is a game currency with no cash value and cannot be transferred to another account. Refunds go through the ${nativeName()}.</p>`
        : `<p class="legal micro">Prices in USD. Antimatter is a game currency with no cash value and cannot be refunded or transferred to another account.${mode !== 'stripe' ? ' Sandbox grants are local to this browser.' : ''}</p>`;
      paint(F.body, h, sig, 's');
    };
    // Store.catalog() entries: { sku, kind, title, desc, amount, grant, priceCents, priceLabel, badge, owned }
    const rawOf = sku => (typeof STORE_CATALOG !== 'undefined' && Array.isArray(STORE_CATALOG)) ? STORE_CATALOG.find(x => x.sku === sku) || {} : {};
    const amOf = i => (i.grant && i.grant.am) || (i.kind === 'am' ? i.amount : 0) || 0;
    // OFFERS.md: a tile's pile is as large as its amount; the figure under it is what one dollar buys, and how much more
    // that is than in the smallest tile (worked out from the amounts and prices, not read from a written percentage)
    const tile = (i, best) => {
      const am = amOf(i), r = OfferValue.ratio({ gold: am }, i.priceCents), more = OfferValue.label(r), per = Math.round(OfferValue.perDollar(am, i.priceCents));
      return `<button type="button" class="am-tile${best ? ' lifted' : ''}${i.owned ? ' owned' : ''}" data-sku="${esc(i.sku)}"${i.owned ? ' disabled data-why="This is already yours"' : ''} aria-label="${Fmt.n(am)} Antimatter for ${esc(i.priceLabel)}${more ? `, ${esc(OfferValue.sentence(r))}` : ''}"><i class="spine"></i>${best ? `<span class="am-badge">Best value</span>` : more ? `<span class="am-badge more">${esc(more)} more</span>` : ''}` +
        `${OfferArt.html({ gold: am }, { cls: 'am-pic' })}<span class="am-amount num">${Fmt.n(am)}</span><span class="am-lbl">${per && ctx.store.mode() !== 'native' ? `${Fmt.n(per)} per $1` : 'AM'}${more ? ` <span class="c-good">${esc(more)}</span>` : ''}</span><span class="am-price num">${esc(i.priceLabel || '')}</span></button>`;
    };
    // A5: cosmetics are live (the engine renders liveries); an owned cosmetic row links to the Livery shelf in Settings
    const row = (i, hue) => { const hrs = i.kind === 'credits' ? OfferValue.hoursOf(i) : 0, r = hrs ? OfferValue.ratio({ hours: hrs }, i.priceCents) : null, more = OfferValue.label(r); return `<div class="sku${i.owned ? ' owned' : ''}${hrs ? ' has-pic' : ''}" style="--hue:var(--${hue})"><i class="spine"></i>${hrs ? OfferArt.html({ hours: hrs }, { cls: 'sku-pic' }) : `<span class="sku-ic">${i.kind === 'pass' || i.kind === 'cosmetic' ? icon(i.kind === 'pass' ? 'map' : 'ship', 20) : Art.img('icons', 'credits', 36, { alt: '', fallback: icon('credits', 20) })}</span>`}` +
      `<div class="sku-main"><span class="sku-name">${esc(i.title || i.sku)}</span><span class="sku-desc">${esc(i.desc || '')}</span>${hrs ? `<span class="offer-val"><span class="val-chip">about ${Fmt.n(aboutN(shopMoney(hrs)))} credits here now</span>${more ? `<span class="val-chip" title="${esc(Fmt.cap(OfferValue.sentence(r)))}">${esc(more)} value</span>` : ''}</span>` : ''}</div>` +
      (i.owned ? `<span class="chip good" data-shape="up">Owned</span>${i.kind === 'cosmetic' && !i.kept ? `<button type="button" class="btn ghost" data-act="liveries" title="Choose a livery in Settings">${icon('settings', 14)}<span>Choose</span></button>` : ''}` : `<button type="button" class="btn${hue === 'am' ? ' am' : ' primary'}" data-sku="${esc(i.sku)}">${esc(i.priceLabel || 'Buy')}</button>`) + `</div>`; };
    F.body.addEventListener('input', e => { const i = e.target.closest('[data-tre]'); if (i) want[i.dataset.tre] = i.value === '' ? 0 : Number(i.value); });
    F.body.addEventListener('click', e => {
      const b = e.target.closest('[data-sku]'); if (b && !b.disabled) { ctx.ui.purchase(b.dataset.sku, b); return; }
      const of = e.target.closest('[data-offer]'); if (of && !of.disabled) { ctx.ui.purchaseOffer(of.dataset.offer, of); return; }
      if (e.target.closest('[data-act="signin"]')) { ctx.ui.openPortal('login'); return; }
      const tb = e.target.closest('[data-act="tre-bring"]');
      if (tb) {
        const val = k => { const i = host.querySelector(`[data-tre="${k}"]`); return i ? Number(i.value) || 0 : 0; };
        ctx.ui.treasuryBring(val('gold'), val('hours'), tb);
        want.gold = want.hours = null;
        return;
      }
      const lv = e.target.closest('[data-act="liveries"]'); if (lv) { ctx.ui.openLiveries(); return; }
      const rl = e.target.closest('[data-act="relief"]');
      if (rl) {
        const res = (typeof Meta !== 'undefined' && typeof Meta.reliefConvoy === 'function') ? Meta.reliefConvoy() : null;
        if (res && res.ok) { ctx.ui.toast(`Relief Convoy arrived: +${Fmt.n(res.credits)} credits`, 'good'); if (ctx.sound && ctx.sound.click) ctx.sound.click(); }
        else { ctx.ui.toast((res && res.why) || 'Not enough Antimatter', 'warn'); if (ctx.sound && ctx.sound.error) ctx.sound.error(); }
        sig.s = ''; render(); ctx.ui.refresh(); return;
      }
      const r = e.target.closest('[data-act="restore"]'); if (r) { const inp = host.querySelector('#restore-email'); ctx.ui.restore(inp ? inp.value.trim() : ''); }
    });
    // the Specials and the Treasury: asked for when the panel opens and every minute while it stays open (ctx.ui.shopRefresh redraws)
    ctx.ui.shopRefresh();
    const every = setInterval(() => ctx.ui.shopRefresh(), 60e3);
    render();
    return { update() { tickTimers(F.body, ctx.meta); if (F.body.contains(document.activeElement) && document.activeElement.matches('input')) return; render(); }, destroy() { clearInterval(every); } };
  },

  // ---------------------------------------------------------- Settings (5.2)
  settings(host, ctx) {
    uxStyle();
    // UX 1219 #11: Account, Sound, Notifications, Save data first; the Livery and the motion settings after them. The
    // liveries for sale are in the Store: here only the ones the player can put on now (owned, or for a token held)
    const F = frame(host, { id: 'settings', title: 'Settings', sub: 'Account, sound, notifications, save data' }, ctx), sig = {};
    let ioOpen = false;   // the save text box, shown once Export or Import is pressed
    const folds = new Set();   // release 1219: Motion, Danger, Help and About are one folded row each until tapped
    const fold = (key, label, tag) => `<button type="button" class="shelf chapter tier-head${folds.has(key) ? ' open' : ''}" data-fold="${key}" aria-expanded="${folds.has(key)}"><span class="shelf-label">${icon('chevron-right', 12, 'chev')}${esc(label)}</span>${tag ? `<span class="shelf-tag">${esc(tag)}</span>` : ''}</button>`;
    // A3 push notifications: js/notify.js loads after this file and may be absent in previews, so every call is guarded
    const notifyApi = () => (typeof Notify !== 'undefined' && Notify && typeof Notify.state === 'function') ? Notify : null;
    const NOTIFY_CHIP = { on: ['good', 'On'], off: ['ink', 'Off'], pending: ['ice', 'Connecting'], blocked: ['warn', 'Blocked'], error: ['warn', 'Offline'], unsupported: ['ink', 'Unavailable'], unconfigured: ['ink', 'Not connected'] };
    const NOTIFY_SUB = {
      off: IN_STORE_APP() ? 'A notification when a build, upgrade, expedition or clearing finishes, even with the game closed' : 'A browser notification when a build, upgrade, expedition or clearing finishes, even with the tab closed',
      pending: IN_STORE_APP() ? 'Asking for permission and the notification service' : 'Asking the browser and the notification service',
      blocked: IN_STORE_APP() ? 'Notifications are blocked for this app. Allow them in your device\'s settings, then switch this on again.' : 'Notifications are blocked for this site. Allow them in the browser\'s site settings, then switch this on again.',
      unsupported: IN_STORE_APP() ? 'Notifications are not available in this version of the app yet.' : 'This browser cannot show notifications for a closed tab.',
      unconfigured: 'The notification service is not connected yet.',
    };
    /*qa:H3fpsFn*/ const fps = () => { const f = F.body.querySelector('[data-fps]'); if (!f) return; const p = ctx.engine.perf(), t = p ? ` ${MID} ${Math.round(p.fps)} fps` : ''; if (f.textContent !== t) f.textContent = t; };
    const render = () => {
      const st = ctx.meta.settings(), snd = ctx.sound.settings;
      const sw = (id, on, label, sub, o = {}) => `<div class="setting"><div class="setting-main"><span class="setting-lbl">${esc(label)}</span>${sub ? `<span class="setting-sub">${esc(sub)}</span>` : ''}</div>${o.chip ? `<span class="chip ${o.chip[0]}">${esc(o.chip[1])}</span>` : ''}<button type="button" class="switch${on ? ' on' : ''}" role="switch" aria-checked="${on}" data-switch="${id}" aria-label="${esc(label)}"${o.disabled ? ` disabled data-why="${esc(sub || 'This cannot be switched here')}"` : ''}><i></i></button></div>`;
      const notifyRows = () => {
        const N = notifyApi() ? notifyApi().state() : { status: 'unsupported', wanted: false, daily: false, detail: '' };
        const s2 = NOTIFY_CHIP[N.status] ? N.status : 'off';
        const live = s2 === 'on' || (s2 === 'error' && N.wanted);
        const sub = s2 === 'on' ? NOTIFY_SUB.off : s2 === 'error' ? (N.detail || 'The notification service could not be reached. It keeps trying.') : (NOTIFY_SUB[s2] || NOTIFY_SUB.off);
        let h2 = sw('notify', live || s2 === 'pending', 'Notify me when something finishes', sub, { chip: NOTIFY_CHIP[s2], disabled: s2 === 'unsupported' || s2 === 'unconfigured' || s2 === 'pending' });
        if (live) {
          h2 += sw('notifyDaily', !!N.daily, 'Daily reward reminder', 'At 9 in the morning when a reward is waiting');
          h2 += `<div class="actions"><button type="button" class="btn" data-act="notify-test">${icon('bell', 14)}<span>Send a test notification</span></button></div>`;
        }
        return h2;
      };
      // gate.js: marketing notifications are opt-in and have their own switch (only in a build that has them)
      const offersRow = () => {
        const G = typeof Gate !== 'undefined' && Gate && Gate.offers ? Gate.offers.state() : null;
        if (!G || !G.enabled) return '';
        const sub = !G.signedIn ? 'Sign in to choose. This week\'s specials, sent to this device at most once every few days.'
          : G.blocked ? 'Notifications are blocked for this site. Allow them in the browser\'s site settings, then switch this on.'
          : !G.supported ? 'This device cannot show notifications here.'
          : 'This week\'s specials and news, at most once every few days and never at night.';
        return sw('offersPush', G.on, 'Special offers and news', sub, { chip: G.on ? ['good', 'On'] : G.blocked ? ['warn', 'Blocked'] : ['ink', 'Off'], disabled: !G.signedIn || !G.supported || (G.blocked && !G.on) });
      };
      const slider = (id, v, label) => `<div class="setting"><div class="setting-main"><span class="setting-lbl">${esc(label)}</span></div><input type="range" class="slider" min="0" max="100" value="${Math.round(v * 100)}" data-slider="${id}" aria-label="${esc(label)}"><span class="num slider-val">${Math.round(v * 100)}</span></div>`;
      const liveryRows = () => {
        const list = ctx.meta.liveries(), tokens = ctx.meta.liveryTokens(), active = list.find(l => l.active) || list[0];
        const off = ctx.store.off(), shown = list.filter(l => l.owned || (tokens > 0 && l.id !== 'founder')), more = list.length - shown.length;
        const FAMILY_DOT = 'conic-gradient(var(--ice), var(--gold), var(--amber), var(--sage), var(--rose), var(--ice))';
        let h2 = `<div class="livery-preview">${liveryPreviewSvg(active)}<span class="livery-preview-lbl">${esc(active.name)}${active.desc ? ` ${MID} ${esc(active.desc)}` : ''}</span></div>`;
        h2 += `<div class="livery-grid">` + shown.map(l => {
          const state = l.active ? `<span class="chip good" data-shape="up">Active</span>` : l.owned ? `<span class="chip ink">Owned</span>` : `<span class="chip ivory">Token</span>`;
          const hint = l.active ? `${l.name}: on your station now` : l.owned ? `Apply ${l.name}` : `Spend a livery token on ${l.name}`;
          return `<button type="button" class="livery-card${l.active ? ' active' : ''}${l.owned ? ' owned' : ' locked'}" data-livery="${esc(l.id)}" style="--c1:${esc((!l.strip || l.strip === 'family') ? FAMILY_DOT : l.strip)};--c2:${esc(l.seam || '#8FD3E8')};--c3:${esc(l.rim || '#F3E9D6')}" title="${esc(hint)}" aria-label="${esc(hint)}" aria-pressed="${l.active}"><i class="spine"></i><span class="livery-dots"><i class="d1"></i><i class="d2"></i><i class="d3"></i></span><span class="livery-main"><span class="livery-name">${esc(l.name)}</span>${state}</span></button>`;
        }).join('') + '</div>';
        const note = tokens ? `${tokens} livery token${tokens === 1 ? '' : 's'} to spend: pick any sector livery.` : more && !off ? `${more} more in the Store. Day 7 of the daily streak also grants a livery token.` : 'Day 7 of the daily streak grants a livery token.';
        h2 += `<div class="ux-livery-row"><p class="fine">${icon('ship', 12)} ${esc(note)}</p>${more && !off ? `<button type="button" class="btn" data-act="store">${icon('store', 14)}<span>Store</span></button>` : ''}</div>`;
        return h2;
      };
      const seg = (id, val, opts, label) => `<div class="setting"><div class="setting-main"><span class="setting-lbl">${esc(label)}</span></div><div class="seg">${opts.map(([v, l]) => `<button type="button" data-seg="${id}" data-v="${v}" class="${String(val) === String(v) ? 'on' : ''}">${esc(l)}</button>`).join('')}</div></div>`;
      // A2.1 account shelf: not connected / signed out / signed in
      const acct = ctx.account, ast = acct ? acct.state() : null;
      let h = shelf('Account', null, { first: true, hue: 'var(--ice)', attrs: ' id="acct-shelf"' });
      if (!acct || !acct.available()) h += typeof Store !== 'undefined' && Store && Store.shell === 'ios'   // the App Store app has no sign-in yet (account.js)
        ? `<p class="fine acct-off">${icon('cloud', 14)} Cloud saves are not in this app yet. Everything you build is saved on this device; export it from Save data to keep a copy.</p>`
        : `<p class="fine acct-off">${icon('cloud', 14)} Cloud saves are not connected on this build yet. Your profile is saved in this browser; export it from Save data to move it.</p>`;
      else if (!ast.signedIn && ctx.ui.signInRequired && ctx.ui.signInRequired()) h += `<div class="acct"><div class="acct-main"><span class="setting-lbl">Not signed in</span><span class="setting-sub">Sign in to reach your cloud save on any device.</span></div><button type="button" class="btn primary" data-act="signin">${icon('cloud', 14)}<span>Sign in</span></button></div>`;   // QA 2026-12-09: no guest wording where sign-in is required
      else if (!ast.signedIn) h += `<div class="acct"><div class="acct-main"><span class="setting-lbl">Save this station to a free account</span><span class="setting-sub">Keep it safe and play it on any device. ${ctx.ui.ACCOUNT_BONUS} Antimatter the first time you sign in.</span></div><button type="button" class="btn primary" data-act="signin">${icon('cloud', 14)}<span>Sign in or create</span></button></div>`;
      else {
        const when = ast.lastSyncAt ? `${Fmt.ago(Date.now() - ast.lastSyncAt)} ago` : 'not yet', line = ast.syncing ? 'Syncing…' : ast.lastError ? `Error: ${ast.lastError}` : ast.dirty ? 'Saved here, waiting to sync to your account' : 'Saved to your account';   // sign-in is required: say where the save lives
        h += `<div class="acct signed">${ctx.ui.emblemSvg && ctx.ui.emblemSvg(44) ? `<button type="button" class="acct-emblem" data-act="emblem" aria-label="Your emblem: change it" title="Change your emblem">${ctx.ui.emblemSvg(44)}</button>` : ''}<div class="acct-main"><span class="setting-lbl">${ctx.ui.emblemSvg && ctx.ui.emblemSvg(44) ? '' : icon('user', 14) + ' '}${esc(ast.user ? ast.user.email : '')}</span><span class="setting-sub">${esc(line)} ${MID} last synced ${esc(when)}</span></div></div>` +
          `<div class="actions">${ctx.ui.emblemSvg && ctx.ui.emblemSvg(44) ? `<button type="button" class="btn" data-act="emblem">${icon('user', 14)}<span>Change emblem</span></button>` : ''}<button type="button" class="btn" data-act="sync">${icon('reroll', 14)}<span>Sync now</span></button><button type="button" class="btn ghost" data-act="signout">${icon('cloud', 14)}<span>Sign out</span></button><button type="button" class="btn ghost danger" data-act="delete-account">${icon('scrap', 14)}<span>Delete account</span></button></div>`;
        // the recovery phrase: a gentle reminder while the account has none (made under SIGNUP_PHRASE=later), else a quiet button
        h += ast.user && ast.user.noPhrase
          ? `<div class="acct phrase-due"><div class="acct-main"><span class="setting-lbl">${icon('lock', 14)} Save a recovery phrase</span><span class="setting-sub">Ten words that open your account if you lose your password and your email.</span></div><button type="button" class="btn primary" data-act="phrase">${icon('lock', 14)}<span>Save a phrase</span></button></div>`
          : `<div class="actions"><button type="button" class="btn ghost" data-act="phrase">${icon('lock', 14)}<span>New recovery phrase</span></button></div>`;
      }
      // M3: players from the old address (before portsolace.com) bring their station over; only where the game now lives
      if (ctx.ui.canMoveStation && ctx.ui.canMoveStation()) h += '<div class="actions"><button type="button" class="btn ghost" data-act="move-station">' + icon('import', 14) + '<span>Bring your station from the old address</span></button></div>' +
        '<p class="fine">Played before the move to portsolace.com? A station saved in this browser at the old github.io address comes over in one step.</p>';
      h += shelf('Sound', null, { hue: 'var(--ice)' });
      h += sw('sfx', snd.sfx, 'Interface sounds', 'Clicks, collects, chimes') + slider('sfxVol', snd.sfxVol, 'Effects volume');
      h += sw('music', snd.music, 'Bridge ambience', 'A low hum and a slow pad') + slider('musicVol', snd.musicVol, 'Ambience volume');
      h += shelf('Notifications', null, { hue: 'var(--ice)' });
      h += notifyRows() + offersRow();
      /*op*/ if (typeof OfferPop !== 'undefined' && OfferPop.available()) h += sw('offerPop', !OfferPop.isOff(), 'Store offers', 'A notice about one Store offer at a level-up or a new region, or a one-time offer, at most once a day');
      // js/stats.js (STATS.md): anonymous usage counts, on unless switched off here, Do Not Track or Global Privacy Control
      /*st*/ if (typeof Stats !== 'undefined') h += sw('stats', !st.noStats && !Stats.privacyOff(), 'Anonymous usage counts', Stats.privacyOff() ? 'Off: this browser asks sites not to track it.' : 'Daily counts of which panels are opened, with no name, account or device id. Helps us improve the game.', { disabled: Stats.privacyOff() });
      h += shelf('Save data', null, { hue: 'var(--amber)' });
      h += `<div class="actions"><button type="button" class="btn" data-act="export">${icon('export', 14)}<span>Export save</span></button><button type="button" class="btn" data-act="import">${icon('import', 14)}<span>Import save</span></button><button type="button" class="btn" data-act="restore">${icon('reroll', 14)}<span>Restore purchases</span></button></div>`;
      // the text box only once Export or Import is pressed (UX 1219: a shorter Settings)
      h += `<textarea id="save-io" class="input io"${ioOpen ? '' : ' hidden'} rows="3" placeholder="Export writes your profile here. Paste a profile and press Import to load it." aria-label="Save data" spellcheck="false"></textarea>`;
      // A5 livery shelf: the preview strip, swatch cards (click applies, spends a token, or points at the Store) and the token hint
      h += shelf('Livery', esc(ctx.meta.livery().name), { hue: 'var(--rose)', attrs: ' id="livery-shelf"' });
      h += liveryRows();
      h += fold('motion', 'Motion and performance');
      if (folds.has('motion')) h += seg('motion', st.motion || 'auto', [['auto', 'System'], ['reduced', 'Reduced'], ['full', 'Full']], 'Motion');
      if (folds.has('motion')) h += seg('perf', st.perf == null ? 'auto' : st.perf, [['auto', 'Auto'], ['2', 'High'], ['1', 'Medium'], ['0', 'Low']], 'Effects tier').replace('Effects tier</span>', 'Effects tier<span data-fps></span></span>');   /*qa:H3fps*/ // the frame rate has its own element (fps() below): printed in the HTML it rebuilt the whole panel whenever it changed
      if (folds.has('motion')) h += sw('perfTag', !!st.perfTag, 'Show performance readout', 'fps and tier in the context bar');
      h += fold('danger', 'Danger zone', 'Scrap or reset');
      if (folds.has('danger')) h += `<div class="actions"><button type="button" class="btn danger" data-act="scrap-station">${icon('scrap', 14)}<span>Scrap this station</span></button><button type="button" class="btn danger" data-act="reset-profile">${icon('bad', 14)}<span>Reset profile</span></button></div>` +
        `<p class="fine">Scrapping starts a new station in this sector; your rank, Antimatter and other sectors stay. Resetting the profile erases everything.</p>`;
      if (typeof Admin !== 'undefined' && Admin.configured()) {
        h += shelf('Admin', null, { hue: 'var(--am)' });
        h += `<div class="actions"><button type="button" class="btn am" data-act="admin">${icon('lock', 14)}<span>${Admin.unlocked() ? 'Bridge admin console' : 'Bridge admin…'}</span></button></div>` +
          `<p class="fine">Passphrase-protected testing console (also Ctrl+Shift+A). Grants made there are tagged admin in the profile history.</p>`;
      }
      // Build the Ages: where to write for help, the privacy page and the terms. They live on the hub, and a player or a store
      // reviewer looks for them inside the game. Each opens in a new tab, so the station keeps running.
      if (typeof HUB_URL !== 'undefined' && HUB_URL) {
        const at = p => esc((HUB_URL.endsWith('/') ? HUB_URL : HUB_URL + '/') + p);
        const out = (p, ic, label) => `<a class="btn" href="${at(p)}" target="_blank" rel="noopener">${icon(ic, 14)}<span>${label}</span></a>`;
        h += fold('help', 'Help and legal', 'Support, privacy, terms');
        if (folds.has('help')) h += `<div class="actions">${out('support', 'info', 'Support')}${out('privacy', 'lock', 'Privacy')}${out('terms', 'registry', 'Terms')}</div>`;
      }
      h += fold('about', 'About', 'Tour, manual, version');
      if (folds.has('about')) h += `<div class="actions"><button type="button" class="btn" data-act="replay-tour">${icon('play', 14)}<span>Replay the tour</span></button>${typeof Store !== 'undefined' && Store && Store.shell === 'ios' ? '' : `<a class="btn" href="../manual/" target="_blank" rel="noopener">${icon('registry', 14)}<span>Open the manual</span></a>`}${typeof HUB_URL !== 'undefined' && HUB_URL ? `<a class="btn" href="${esc(HUB_URL)}">${hubMark(14)}<span>All games</span></a>` : ''}</div>`;
      { // inside a store app it is a game, not a browser game made of web pages
        const about = `Port Solace v2 ${MID} a browser space-station builder. All original work; PixiJS under MIT.`;   // UX 1219: one line
        if (folds.has('about')) h += `<p class="fine">${IN_STORE_APP() ? about.replace('a browser ', 'a ') : about}</p>`; }
      paint(F.body, h, sig, 'st'); fps();   /*qa:H3fpsPaint*/
    };
    const click = e => {
      const fh = e.target.closest('.tier-head[data-fold]');
      if (fh) { const k = fh.dataset.fold; if (folds.has(k)) folds.delete(k); else folds.add(k); ctx.sound.click(); sig.st = ''; render(); return; }
      const sw = e.target.closest('[data-switch]');
      if (sw) {
        const id = sw.dataset.switch, on = !sw.classList.contains('on');
        if (id === 'offerPop') { if (typeof OfferPop !== 'undefined') OfferPop.setOff(!on); ctx.sound.click(); sig.st = ''; render(); return; }
        if (id === 'stats') { if (sw.disabled) return; ctx.ui.setSetting('noStats', !on); ctx.sound.click(); sig.st = ''; render(); return; }
        if (id === 'offersPush') {
          if (sw.disabled || typeof Gate === 'undefined') return;
          const p = on ? Gate.offers.allow() : Gate.offers.stop();   // allow() runs inside the click: the system prompt needs the gesture
          p.then(r => { if (on && !(r && r.ok)) ctx.ui.toast(r && r.blocked ? 'Notifications are blocked for this site.' : 'Notifications could not be switched on just now.', 'warn'); sig.st = ''; render(); });
          ctx.sound.click(); return;
        }
        if (id === 'notify' || id === 'notifyDaily') {
          const N = notifyApi(); if (!N || sw.disabled) return;
          if (id === 'notify') { const p = on ? N.enable() : N.disable(); if (p && typeof p.then === 'function') p.then(() => { sig.st = ''; render(); }); }   // enable() must run inside the click: the permission prompt needs the gesture
          else N.setDaily(on);
          ctx.sound.click(); sig.st = ''; render(); return;
        }
        if (id === 'sfx' || id === 'music') ctx.sound.set(id, on); else ctx.ui.setSetting(id, on);
        ctx.sound.click(); sig.st = ''; render(); return;
      }
      const seg = e.target.closest('[data-seg]');
      if (seg) { ctx.ui.setSetting(seg.dataset.seg, seg.dataset.v); ctx.sound.click(); sig.st = ''; render(); return; }
      const lc = e.target.closest('[data-livery]');
      if (lc) { ctx.ui.chooseLivery(lc.dataset.livery); sig.st = ''; render(); return; }
      const b = e.target.closest('button[data-act]'); if (!b) return;
      const act = b.dataset.act;
      if ((act === 'export' || act === 'import') && !ioOpen) { ioOpen = true; sig.st = ''; render(); }
      const io = host.querySelector('#save-io');
      if (act === 'import' && io && !io.value.trim()) { io.focus(); ctx.ui.toast('Paste a profile in the box, then press Import save', 'info'); return; }
      if (act === 'export') { const txt = ctx.meta.exportSave(); if (io) { io.value = txt || ''; io.focus(); io.select(); } ctx.ui.toast(txt ? 'Profile exported. Copy the text to keep it safe.' : 'Nothing to export yet', txt ? 'good' : 'warn'); }
      else if (act === 'import') { const txt = io ? io.value.trim() : ''; if (!txt) { ctx.ui.toast('Paste a profile first', 'warn'); return; } ctx.ui.confirm('Import this profile?', IN_STORE_APP() ? 'The current profile on this device will be replaced.' : 'The current profile in this browser will be replaced.', () => { /*qa:M3import*/ const res = ctx.meta.importSave(txt), ok = !!res && res.ok !== false; ctx.ui.toast(ok ? 'Profile imported' : (res && res.why) || 'That does not look like a Port Solace profile', ok ? 'good' : 'bad'); if (ok) ctx.ui.refresh(); }, { yes: 'Import', danger: true }); }
      else if (act === 'restore' || act === 'store') ctx.ui.openPanel('store');
      else if (act === 'notify-test') { const N = notifyApi(); if (N) N.test().then(ok => ctx.ui.toast(ok ? 'A test notification is on its way. It can take up to a minute.' : 'The test could not be sent. Check the notification service.', ok ? 'good' : 'warn')); }
      else if (act === 'scrap-station') ctx.ui.scrapStation();
      else if (act === 'reset-profile') ctx.ui.resetProfile();
      else if (act === 'admin') { if (typeof Admin !== 'undefined') Admin.open(); }
      else if (act === 'signin') ctx.ui.openPortal('login');
      else if (act === 'move-station') ctx.ui.moveStation();
      else if (act === 'sync') ctx.ui.accountSync(b);
      else if (act === 'emblem') ctx.ui.openEmblem();
      else if (act === 'signout') ctx.ui.accountSignOut();
      else if (act === 'delete-account') ctx.ui.accountDelete();
      else if (act === 'phrase') ctx.ui.accountPhrase();
      else if (act === 'replay-tour') ctx.ui.replayTour();
    };
    const input = e => {
      const sl = e.target.closest('[data-slider]'); if (!sl) return;
      const v = (+sl.value) / 100; ctx.sound.set(sl.dataset.slider, v);
      const out = sl.parentElement.querySelector('.slider-val'); if (out) out.textContent = String(Math.round(v * 100));
      sig.st = '';
    };
    host.addEventListener('click', click);   // #panel outlives this panel: removed in destroy() (see Station)
    host.addEventListener('input', input);
    render();
    return { update() { /*qa:H3fpsTick*/ fps(); if (host.contains(document.activeElement) && document.activeElement.matches('input,textarea')) return; render(); }, destroy() { host.removeEventListener('click', click); host.removeEventListener('input', input); } };
  },
};
// UX 1219: not panels (their names start with "_"): a tier to open in Build, and the town readings' causes for the HUD
Panels._reveal = null;
Panels._townCauses = townCauses;
Panels._causesHtml = causesHtml;   // the HUD's town sheet shows the same rows: one wording, one Fix
Panels._causeGo = causeGo;
