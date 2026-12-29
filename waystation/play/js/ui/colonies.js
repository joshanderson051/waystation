// ============================================================
// BUILD THE AGES — ui/colonies.js: the Colonies tab of the Expeditions panel (Voyages, Journeys or Surveys in a
// world's words) and the notices colonies send. The rules are in colonies.js; this file only reads Colonies.view() and
// calls Colonies' actions. A world without COLONIES never shows the tab (panels.js asks Colonies.on first).
//
// Colonies v3 (colonies-v3): the tab is a small screen of its own with three steps, one at a time:
//   the map    - the lands the player can act on now (planets under open sectors in Port Solace, provinces, coasts
//                and so on in a world), each drawn from its region's picture, with a dot per colony; under it the
//                player's colonies as short rows. Lands not yet in reach are only counted ("More planets appear ...").
//   a land     - its open areas: each colony there, or a site to found with its specialty and cost.
//   a colony   - a picture of the colony drawn from the region's theme (domes in Port Solace, houses in a world, more
//                of them each level), its numbers and the next step as one clear button.
// Calm by design (owner, 2026-12-19): no new popups. A new area is one line in the game log and a "new" dot on the tab,
// cleared when the tab opens.
//
// Wording: generic words here are Port Solace's (credits, station, sector, Antimatter) and the build's lexicon turns
// them into each world's; a colony's own words come from COLONIES.words, its sites and history from COLONIES.sites.
// Phone: every button at least 44 px tall, text at least 12 px (the style block below).
//
// Exports (global): ColonyPanel
// ============================================================
'use strict';

const ColonyPanel = (() => {
  const on = () => typeof Colonies !== 'undefined' && Colonies.on;
  const M = () => (typeof GLYPH !== 'undefined' ? GLYPH.mid : '·');
  const goodName = g => (typeof GOODS !== 'undefined' && GOODS[g] ? GOODS[g].name : g);
  const pic = (region, size, w, h, alt) => (typeof Art !== 'undefined' && Art.img ? Art.img('sectors', region, size, { alt, cls: 'col-img', w, h, fallback: typeof planetSvg === 'function' ? planetSvg(region, w, SECTORS[region]) : '' }) : '') || (typeof planetSvg === 'function' ? planetSvg(region, w, SECTORS[region]) : '');
  const money = n => `${Fmt.n(n)}<small> cr</small>`;
  const bw = (k, d) => (typeof Battle !== 'undefined' && Battle && Battle.on && typeof Battle.word === 'function' ? Battle.word(k, d) : d);   // the world's battle words (trophies, army, units, stars)
  const billText = (b, extra) => {
    const parts = [];
    if (extra) parts.push(money(extra + b.money));
    for (const g of b.goods) parts.push(`${icon(g.good, 12)}${Fmt.n(g.qty)} ${esc(goodName(g.good))}${g.have < g.qty ? '*' : ''}`);
    return parts.join(` ${M()} `);
  };
  const pct = x => `${Math.round(x * 1000) / 10}%`;
  // where the player is in the tab: the map, a land or a colony
  let nav = { view: 'map', id: null }, body = null;
  const go = (view, id) => { nav = { view, id: id || null }; if (body) body.scrollTop = 0; };

  // ---------------------------------------------------------------- styles, added once with the first render
  function css() {
    if (document.getElementById('col-css')) return;
    const st = document.createElement('style'); st.id = 'col-css';
    st.textContent = `.col-card { position: relative; display: grid; grid-template-columns: 64px 1fr; gap: 6px 12px; padding: 10px 12px 10px 16px; margin-bottom: 8px; background: var(--glass-2); border: 1px solid var(--edge); border-radius: 3px; --spine: var(--ice); }
.col-card.quiet { --spine: var(--warn); }
.col-card.decide { border-color: var(--amber); }
.col-card .spine { top: 8px; bottom: 8px; }
.col-card.detail { grid-template-columns: 1fr; padding: 0 0 12px; overflow: hidden; }
.col-card.detail > .col-main, .col-card.detail > .col-hist, .col-card.detail > .col-acts, .col-card.detail > .col-next { margin-left: 14px; margin-right: 12px; }
.col-art, .col-site .col-art { width: 64px; height: 64px; border-radius: 6px; overflow: hidden; box-shadow: 0 0 0 1px var(--edge-2); flex: none; }
.col-site .col-art { width: 52px; height: 52px; }
.col-art img, .col-art svg { width: 100%; height: 100%; object-fit: cover; display: block; }
.col-main { min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.col-name { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font: 600 16px/1.2 var(--font-display, var(--font-cond)); color: var(--ink); }
.col-kind { font: 500 12px/1.3 var(--font-cond); letter-spacing: .06em; text-transform: uppercase; color: var(--ink-2); }
.col-line { font: 400 13px/1.35 var(--font-body); color: var(--ink-2); display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.col-line .ic { width: 12px; height: 12px; }
.col-line .c-good { color: var(--good); } .col-line .c-warn { color: var(--warn); }
.col-hist { grid-column: 1 / -1; margin: 2px 0 0; font: italic 400 12px/1.4 var(--font-body); color: var(--ink-3, var(--ink-2)); }
.col-bank { display: grid; gap: 4px; margin-top: 2px; }
.col-bank .meter { height: 8px; }
.col-acts { grid-column: 1 / -1; display: flex; flex-wrap: wrap; gap: 8px; margin-top: 4px; }
.col-acts .btn, .col-site .btn, .col-top .btn, .col-next { min-height: 44px; flex: 1 1 140px; }
.col-next { grid-column: 1 / -1; display: flex; margin-top: 6px; }
.col-next .btn { flex: 1 1 100%; min-height: 48px; font-size: 15px; }
.col-site { position: relative; display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; padding: 10px 12px; margin-bottom: 6px; background: var(--glass-2); border: 1px solid var(--edge); border-radius: 3px; }
.col-site .col-main { flex: 1 1 180px; }
.col-site.locked { opacity: .62; }
.col-site .btn { flex: 1 1 100%; }
.col-why { font: 400 12px/1.3 var(--font-body); color: var(--warn); }
.col-site.held { border-color: color-mix(in srgb, var(--rose, #e0607e) 55%, var(--edge)); }
.col-chip.rose { color: var(--rose, #e0607e); border-color: var(--rose, #e0607e); } .col-chip.gold { color: var(--amber); border-color: var(--amber); }
.col-lock { display: grid; grid-template-columns: 64px 1fr; gap: 10px 12px; padding: 12px 12px 12px 16px; background: var(--glass-2); border: 1px solid var(--edge); border-radius: 3px; position: relative; }
.col-lock p { grid-column: 1 / -1; margin: 0; font: 400 13px/1.45 var(--font-body); color: var(--ink-2); }
.col-need { grid-column: 1 / -1; display: grid; gap: 6px; }
.col-need div { display: flex; align-items: center; gap: 8px; min-height: 28px; font: 500 13px/1.3 var(--font-body); color: var(--ink-2); }
.col-need .ok { color: var(--good); }
.col-need .num { margin-left: auto; }
.col-top { display: flex; gap: 8px; margin: 0 0 8px; }
.col-chip { display: inline-flex; align-items: center; gap: 5px; min-height: 22px; padding: 2px 8px; border-radius: 11px; font: 600 12px/1 var(--font-cond); letter-spacing: .06em; text-transform: uppercase; background: rgba(4,5,10,.4); border: 1px solid var(--edge); color: var(--ink); }
.col-chip.good { color: var(--good); border-color: var(--good); } .col-chip.warn { color: var(--warn); border-color: var(--warn); } .col-chip.ice { color: var(--ice); border-color: var(--ice); }
.col-chip.spec { color: var(--ink); border-color: var(--edge-2, var(--edge)); background: rgba(4,5,10,.25); }
.col-sum { font: 400 12px/1.4 var(--font-body); color: var(--ink-2); margin: -2px 0 8px; }
.col-card small, .col-site small, .col-top small, .col-card .lvl-n, .col-row small, .col-row .lvl-n { font-size: 12px; }
.col-back { display: inline-flex; align-items: center; gap: 6px; min-height: 44px; margin: 0 0 8px; padding: 0 14px 0 8px; }
.col-back .ic { transform: scaleX(-1); }
.col-map { position: relative; width: 100%; aspect-ratio: 34 / 36; min-height: 390px; max-height: 420px; margin: 0 0 8px; border-radius: 6px; overflow: hidden; border: 1px solid var(--edge);
  background: radial-gradient(1px 1px at 12% 22%, rgba(255,255,255,.7), transparent 60%), radial-gradient(1px 1px at 38% 68%, rgba(255,255,255,.55), transparent 60%), radial-gradient(1px 1px at 64% 14%, rgba(255,255,255,.6), transparent 60%), radial-gradient(1px 1px at 82% 52%, rgba(255,255,255,.5), transparent 60%), radial-gradient(1.5px 1.5px at 24% 88%, rgba(255,255,255,.6), transparent 60%), radial-gradient(1px 1px at 92% 84%, rgba(255,255,255,.5), transparent 60%), radial-gradient(120% 90% at 30% 20%, rgba(70,90,160,.28), transparent 60%), radial-gradient(90% 80% at 80% 90%, rgba(150,70,120,.2), transparent 60%), #05070d; }
.col-map.houses { background: repeating-linear-gradient(0deg, transparent 0 39px, color-mix(in srgb, var(--ink) 7%, transparent) 39px 40px), repeating-linear-gradient(90deg, transparent 0 39px, color-mix(in srgb, var(--ink) 7%, transparent) 39px 40px), radial-gradient(120% 100% at 50% 40%, color-mix(in srgb, var(--amber) 14%, var(--glass-2)), var(--glass-3, var(--glass-2))); }
.col-node { position: absolute; transform: translate(-50%, -24px); display: flex; flex-direction: column; align-items: center; gap: 3px; width: 84px; min-height: 66px; padding: 0; background: none; border: 0; color: var(--ink); cursor: pointer; font: inherit; }
/* two buttons' boxes can overlap where places stand close: only the round picture, the words and the dots take the tap, so each place keeps its own 48 px */
.col-node { pointer-events: none; } .col-node-art, .col-node-name, .col-pips { pointer-events: auto; }
/* the name above its place (panels.js fitMapLabels), where there is no room under it: the button goes up with it */
.col-node.up { flex-direction: column-reverse; transform: translate(-50%, calc(24px - 100%)); }
.col-node.one .col-node-name { max-width: none; white-space: nowrap; }
.col-node-art { position: relative; width: 48px; height: 48px; border-radius: 50%; overflow: hidden; box-shadow: 0 0 0 1px var(--edge-2, var(--edge)), 0 2px 10px rgba(0,0,0,.45); background: rgba(0,0,0,.25); }
.col-node-art img, .col-node-art svg { width: 100%; height: 100%; object-fit: cover; display: block; }
.col-node.has .col-node-art { box-shadow: 0 0 0 2px var(--ice), 0 2px 10px rgba(0,0,0,.45); }
.col-node-name { max-width: 84px; font: 600 12px/1.15 var(--font-cond); letter-spacing: .02em; text-align: center; text-shadow: 0 1px 2px rgba(0,0,0,.9), 0 0 6px rgba(0,0,0,.6); }
.col-pips { display: flex; gap: 3px; min-height: 6px; }
.col-pips i { width: 7px; height: 7px; border-radius: 50%; border: 1px solid var(--ice); background: transparent; }
.col-pips i.on { background: var(--ice); } .col-pips i.l3 { background: var(--amber); border-color: var(--amber); }
.col-node-dot { position: absolute; top: -2px; right: -2px; min-width: 16px; height: 16px; padding: 0 3px; border-radius: 8px; background: var(--amber); color: #111; font: 700 12px/16px var(--font-cond); text-align: center; }
.col-node:focus-visible .col-node-art { outline: 2px solid var(--ice); outline-offset: 2px; }
.col-row { display: grid; grid-template-columns: 44px 1fr auto; align-items: center; gap: 10px; width: 100%; min-height: 56px; margin: 0 0 6px; padding: 6px 10px; background: var(--glass-2); border: 1px solid var(--edge); border-radius: 3px; color: var(--ink); text-align: left; cursor: pointer; font: inherit; }
.col-row.want { border-color: var(--amber); }
.col-row .col-art { width: 44px; height: 44px; }
.col-row .col-name { font-size: 15px; }
.col-row .col-line { font-size: 12px; }
.col-row > .ic { color: var(--ink-2); }
.col-landhead { display: grid; grid-template-columns: 88px 1fr; gap: 12px; align-items: center; margin: 0 0 10px; }
.col-landhead .col-art { width: 88px; height: 88px; border-radius: 50%; }
.col-scene { display: block; width: 100%; height: 170px; }
.col-scene-wrap { position: relative; }
.col-scene-cap { position: absolute; left: 0; right: 0; bottom: 0; padding: 12px 14px 6px; background: linear-gradient(transparent, rgba(0,0,0,.7)); display: flex; align-items: flex-end; gap: 8px; flex-wrap: wrap; color: #fff; }
.col-scene-cap .col-name { color: #fff; text-shadow: 0 1px 3px rgba(0,0,0,.8); }
.col-scene-cap .col-kind { color: rgba(255,255,255,.85); width: 100%; }
@media (max-width: 420px) { .col-card:not(.detail) { grid-template-columns: 52px 1fr; } .col-card:not(.detail) .col-art { width: 52px; height: 52px; } }`;
    // v3: the desktop rail button shows once colonies open; on a phone the dock stays as it is (the row sits under More)
    st.textContent += `\n.rail-btn.col-rail { display: none; } .rail-btn.col-rail.on { display: flex; }\n@media (max-width: 760px), ((pointer: coarse) and (max-width: 1023px)) { .rail-btn.col-rail, .rail-btn.col-rail.on { display: none; } }`;
    document.head.appendChild(st);
  }

  // ---------------------------------------------------------------- the tab strip (panels.js frame)
  // the count of colonies that want a tap, else a dot when something is new (a new area, colonies just opened)
  const tabBadge = () => Colonies.badge() || (Colonies.isNew && Colonies.isNew() ? '•' : 0);
  function tabs() {
    const v = Colonies.view();
    return [{ id: 'voyages', label: 'Expeditions', icon: 'expeditions' }, { id: 'colonies', label: v.words.title, icon: 'planet', badge: tabBadge() || 0 }];
  }
  function badge(F) {
    if (!F.tabs) return;
    const b = F.tabs.querySelector('.ptab[data-tab="colonies"]'); if (!b) return;
    const n = tabBadge(); let el = b.querySelector('.ptab-badge');
    if (!n) { if (el) el.remove(); return; }
    if (!el) { el = document.createElement('span'); el.className = 'ptab-badge'; b.appendChild(el); }
    if (el.textContent !== String(n)) el.textContent = String(n);
  }

  // ---------------------------------------------------------------- the locked tab (as v1)
  function lockedHtml(v) {
    const W = v.words, first = v.sites.slice(0, 3);
    const row = (ok, label, have, need) => `<div class="${ok ? 'ok' : ''}">${icon(ok ? 'check' : 'lock', 14)}<span>${label}</span><span class="num">${Fmt.n(Math.min(have, need))} / ${Fmt.n(need)}</span></div>`;
    let h = `<div class="col-lock"><i class="spine"></i><div class="col-art">${first[0] ? pic(first[0].site.region, 128, 64, 64, first[0].site.name) : icon('planet', 40)}</div>` +
      `<div class="col-main"><div class="col-name">${esc(W.title)}</div><div class="col-kind">Not open yet</div></div>` +
      `<p>${esc(W.lockedText)}</p><div class="col-need">` +
      row(v.realm.level >= v.need.level, `Station level ${v.need.level}`, v.realm.level, v.need.level) +
      row(v.realm.regions >= v.need.regions, `${v.need.regions} sectors open`, v.realm.regions, v.need.regions) + `</div></div>`;
    h += shelf(W.sites, esc(`${v.sites.filter(s => !s.idx).length}`), { hue: 'var(--ice)' });
    for (const s of first) h += `<div class="col-site locked"><div class="col-art">${pic(s.site.region, 128, 52, 52, s.site.name)}</div><div class="col-main"><div class="col-name">${esc(s.site.name)}</div><div class="col-kind">${esc(s.site.kind || W.site)}</div><div class="col-line">${esc(s.site.history || '')}</div></div></div>`;
    return h;
  }

  // ---------------------------------------------------------------- shared bits
  const specChip = (k, W) => `<span class="col-chip spec">${icon(k === 'research' ? 'chart' : k === 'haven' ? 'people' : k === 'mine' ? 'cargo' : k === 'trade' ? 'market' : 'collect', 12)}${esc((W.specs || {})[k] || k)}</span>`;
  // what an area gives besides tribute, in one line
  function specLine(k, good, R, perk) {
    if (k === 'research') return `${icon('clock', 12)}<span>${perk && perk.build ? `Building ${pct(perk.build)} faster at home` : `Building ${pct(R.researchPerLevel)} faster at home per level`}</span>`;
    if (k === 'haven') return `${icon('people', 12)}<span>${perk && perk.homes ? `+${pct(perk.homes)} homes at home` : `+${pct(R.havenPerLevel)} homes at home per level`}</span>`;
    return `${icon(good, 12)}<span>${esc(goodName(good))}</span>`;
  }
  // a colony's state as one chip (and a timer)
  function stateChip(c, W) {
    if (c.status === 'voyage') return `<span class="col-chip ice">${icon('expeditions', 12)}${esc(W.voyage)}</span>${countdown(c.arriveAt, 'c-ice')}`;
    if (c.lvl < 1) return `<span class="col-chip ice">${icon('build', 12)}${esc(W.settling)}</span>${countdown(c.readyAt, 'c-ice')}`;
    if (c.event) return `<span class="col-chip gold">${icon('warn', 12)}${esc(c.event.title ? String(c.event.title).replace(/\{colony\}/g, c.site.name) : 'Decide')}</span>`;
    if (c.full) return `<span class="col-chip good">${icon('collect', 12)}${esc(W.tribute)}</span>`;
    if (c.supplyAt) return `<span class="col-chip ice">${icon('expeditions', 12)}${esc(W.supplyVoyage)}</span>`;
    if (c.thriving) return `<span class="col-chip good">${icon('check', 12)}${esc(W.thriving)}</span>`;
    return `<span class="col-chip warn">${icon('warn', 12)}${esc(W.quiet)}</span>`;
  }
  const NODE = [[.12, .70], [.24, .30], [.36, .74], [.48, .28], [.60, .72], [.72, .26], [.84, .68], [.90, .24]];

  // China calls the land and the colony on it both "commandery": there the hint says "place on the map"
  const landWord = W => { const land = String(W.land).toLowerCase(); return land === String(W.one).toLowerCase() ? 'place on the map' : land; };

  // ---------------------------------------------------------------- 1. the map
  function mapHtml(v) {
    const W = v.words, look = (W.look === 'houses' ? 'houses' : 'domes');
    let h = '';
    const ready = v.colonies.filter(c => c.bank >= 1 || c.goods >= 1).length;
    if (ready > 1) h += `<div class="col-top"><button type="button" class="btn primary" data-col-act="collect-all">${icon('collect', 14)}<span>Collect all ${M()} ${ready}</span></button></div>`;
    h += shelf(W.map, esc(`${v.used} of ${v.slots} ${v.slots === 1 ? W.one : W.many}`), { first: true, hue: 'var(--ice)' });
    if (!v.colonies.length) h += `<p class="col-sum">Tap a ${esc(landWord(W))} to found your first ${esc(W.one)}.</p>`;   // over the map: under it, it fell on a phone panel's bottom edge
    h += `<div class="col-map ${look}" role="group" aria-label="${esc(W.map)}">`;
    for (const L of v.lands) {
      const [x, y] = L.map || NODE[L.index % NODE.length];
      const pips = L.areas.map(a => `<i class="${a.colony ? (a.colony.lvl >= 3 ? 'on l3' : a.colony.status === 'settled' && a.colony.lvl >= 1 ? 'on' : '') : ''}"></i>`).join('');
      h += `<button type="button" class="col-node${L.colonies ? ' has' : ''}" data-col-act="land" data-land="${esc(L.id)}" style="left:${(x * 100).toFixed(1)}%;top:${(y * 100).toFixed(1)}%" aria-label="${esc(`${L.name}: ${L.colonies} ${L.colonies === 1 ? W.one : W.many}`)}">` +
        `<span class="col-node-art">${pic(L.region, 128, 48, 48, L.name)}${L.attention ? `<span class="col-node-dot">${L.attention}</span>` : ''}</span><span class="col-node-name">${esc(L.name)}</span><span class="col-pips">${pips}</span></button>`;
    }
    h += `</div>`;
    if (v.hidden) h += `<p class="col-sum">${esc(W.moreLands)}</p>`;
    if (v.slotWhy && v.used >= v.slots) h += `<p class="col-sum">${esc(v.slotWhy)}.</p>`;
    if (v.colonies.length) {
      h += shelf(W.yours, esc(`+${Math.round(v.bonus * 100)}% income`), { hue: 'var(--ice)' });
      for (const c of v.colonies) {
        const want = !!c.event || c.full || (c.canSupply && !c.thriving);
        h += `<button type="button" class="col-row${want ? ' want' : ''}" data-col-act="colony" data-col="${esc(c.id)}"><span class="col-art">${pic(c.site.region, 128, 44, 44, c.site.name)}</span>` +
          `<span class="col-main"><span class="col-name">${esc(c.site.name)}${c.lvl >= 1 && typeof lvlTicks === 'function' ? lvlTicks(c.lvl) : ''}</span><span class="col-line">${stateChip(c, W)}<span>${esc(c.landName)}</span></span></span>${icon('chevron-right', 16)}</button>`;
      }
    }
    return h;
  }

  // ---------------------------------------------------------------- 2. a land and its areas
  function landHtml(v, L) {
    const W = v.words;
    let h = `<button type="button" class="btn col-back" data-col-act="back">${icon('chevron-right', 14)}<span>${esc(W.map)}</span></button>`;
    h += `<div class="col-landhead"><div class="col-art">${pic(L.region, 192, 88, 88, L.name)}</div><div class="col-main"><div class="col-kind">${esc(W.land)}</div><div class="col-name">${esc(L.name)}</div>` +
      `<div class="col-line">${icon('planet', 12)}<span>${L.colonies} ${esc(L.colonies === 1 ? W.one : W.many)}</span></div></div></div>`;
    h += shelf(W.areas, esc(`${L.areas.length}`), { first: false, hue: 'var(--ice)' });
    const anyFree = v.sites.some(s => s.open && s.bill.goods.some(g => g.have < g.qty));
    for (const a of L.areas) {
      if (a.colony) {
        const c = a.colony;
        h += `<button type="button" class="col-row${c.event || c.full ? ' want' : ''}" data-col-act="colony" data-col="${esc(c.id)}"><span class="col-art">${pic(c.site.region, 128, 44, 44, c.site.name)}</span>` +
          `<span class="col-main"><span class="col-name">${esc(c.site.name)}${c.lvl >= 1 && typeof lvlTicks === 'function' ? lvlTicks(c.lvl) : ''}</span><span class="col-line">${specChip(c.spec, W)}${stateChip(c, W)}</span></span>${icon('chevron-right', 16)}</button>`;
      } else h += siteHtml(v.sites.find(s => s.id === a.id) || a, v);
    }
    const last = L.areas[L.areas.length - 1];
    if (L.hidden && last && last.colony) h += `<p class="col-sum">${esc(String(W.moreAreas).replace(/\{name\}/g, last.colony.site.name))}</p>`;
    if (anyFree && L.areas.some(a => !a.colony)) h += `<p class="col-sum">* Goods this station lacks are bought at market price.</p>`;
    if (v.slotWhy && v.used >= v.slots && L.areas.some(a => !a.colony)) h += `<p class="col-sum">${esc(v.slotWhy)}.</p>`;
    return h;
  }

  // ---------------------------------------------------------------- 3. a colony: its picture, numbers and next step
  const hashStr = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
  // a picture of the colony from its region's theme: sky and ground in the region's colours, domes (Port Solace) or
  // houses (a world), more of them each level, and one mark of its specialty. No image files.
  function sceneSvg(c, W) {
    const def = SECTORS[c.site.region] || {}, th = def.theme || {}, pl = (th.planet && typeof th.planet === 'object') ? th.planet : {};
    const neb = Array.isArray(th.nebula) && th.nebula.length ? th.nebula : ['#1C2440', '#3B2A14', '#1C2440'];
    const ground = pl.color || '#8A6A40', rim = pl.rim || '#FFE2A8', light = (th.light && th.light.color) || '#FFF1D6';
    const houses = W.look === 'houses', Wd = 340, Hd = 170, gy = 96, seed = hashStr(c.id);
    const n = c.status === 'voyage' ? 0 : c.lvl < 1 ? 1 : 1 + 2 * c.lvl;
    let s = `<svg class="col-scene" viewBox="0 0 ${Wd} ${Hd}" preserveAspectRatio="xMidYMid slice" role="img" aria-label="${esc(`${c.site.name}, level ${Math.max(0, c.lvl)}`)}"><defs>` +
      `<linearGradient id="cs-sky-${esc(c.id)}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${houses ? shade(light, .05) : '#04060c'}"/><stop offset="1" stop-color="${houses ? rim : neb[1]}"/></linearGradient>` +
      `<linearGradient id="cs-gr-${esc(c.id)}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${ground}"/><stop offset="1" stop-color="${shade(ground, .55)}"/></linearGradient></defs>` +
      `<rect width="${Wd}" height="${Hd}" fill="url(#cs-sky-${esc(c.id)})"/>`;
    if (!houses) for (let i = 0; i < 26; i++) { const r = hashStr(`${c.id}:${i}`); s += `<circle cx="${r % Wd}" cy="${(r >>> 9) % (gy - 12)}" r="${(r >>> 20) % 3 === 0 ? 1.2 : .7}" fill="#fff" opacity="${.35 + ((r >>> 4) % 50) / 100}"/>`; }
    if (!houses && !pl.none) s += `<circle cx="${280 - seed % 60}" cy="30" r="16" fill="${rim}" opacity=".55"/>`;
    if (houses) s += `<circle cx="${270 - seed % 50}" cy="28" r="13" fill="${light}" opacity=".9"/>`;
    // the ground: a gentle hill line
    s += `<path d="M0 ${gy} Q ${Wd * .3} ${gy - 10 - seed % 8} ${Wd * .55} ${gy - 2} T ${Wd} ${gy - 6} V ${Hd} H 0 Z" fill="url(#cs-gr-${esc(c.id)})"/>`;
    // the specialty's mark, on the left
    const k = c.spec, x0 = 26;
    if (k === 'farm') for (let i = 0; i < 5; i++) s += `<path d="M${x0 - 14 + i * 9} ${gy + 6} l 26 34" stroke="${houses ? '#9DB85A' : '#6FD3A3'}" stroke-width="4" opacity=".75" stroke-linecap="round"/>`;
    else if (k === 'mine') s += houses ? `<path d="M${x0 - 20} ${gy + 4} q 22 -36 46 0 Z" fill="${shade(ground, .35)}"/><path d="M${x0 - 4} ${gy + 4} v -10 q 6 -7 12 0 v 10 Z" fill="#1a1410"/>`
      : `<path d="M${x0} ${gy + 2} l 8 -40 l 8 40 M${x0 + 3} ${gy - 14} h 10 M${x0 + 5} ${gy - 26} h 6" stroke="${rim}" stroke-width="2" fill="none"/><circle cx="${x0 + 8}" cy="${gy - 40}" r="2.5" fill="#FF8F3D"/>`;
    else if (k === 'research') s += houses ? `<rect x="${x0 - 14}" y="${gy - 26}" width="34" height="26" fill="#EDE3CC"/><path d="M${x0 - 18} ${gy - 26} l 21 -12 l 21 12 Z" fill="#D8CBB0"/>${[0, 1, 2, 3].map(i => `<rect x="${x0 - 11 + i * 8}" y="${gy - 23}" width="3" height="21" fill="#B9AA8C"/>`).join('')}`
      : `<path d="M${x0 + 8} ${gy} v -22" stroke="${rim}" stroke-width="2"/><path d="M${x0 - 6} ${gy - 30} q 14 14 28 0" stroke="${rim}" stroke-width="2.5" fill="none"/><circle cx="${x0 + 8}" cy="${gy - 26}" r="2" fill="${rim}"/>`;
    else if (k === 'haven') for (let i = 0; i < 3; i++) s += houses ? `<circle cx="${x0 - 8 + i * 14}" cy="${gy - 10 - (i % 2) * 6}" r="9" fill="#5E8C46"/><rect x="${x0 - 9 + i * 14}" y="${gy - 4}" width="2" height="8" fill="#5a3d24"/>`
      : `<path d="M${x0 - 14 + i * 14} ${gy + 2} a 8 8 0 0 1 16 0 Z" fill="#6FD3A3" opacity=".7"/>`;
    else s += `<path d="M${x0 - 6} ${gy} v -30 l 20 8 l -20 8" stroke="${rim}" stroke-width="2" fill="${houses ? '#C0392B' : rim}" fill-opacity=".7"/>`;
    // the settlement: n buildings from left to right, the first ones biggest
    const left = 70, span = Wd - left - 20;
    for (let i = 0; i < n; i++) {
      const cx = left + (n === 1 ? span / 2 : span * i / (n - 1)), big = 1 - (i % 3) * .18, yb = gy + 4 + (i % 2) * 6;
      if (houses) {
        const w = 26 * big, hgt = 20 * big, wall = shade('#F2E6CC', (hashStr(`${c.id}w${i}`) % 20) / 100), roof = i % 3 === 0 ? '#A0522D' : i % 3 === 1 ? '#8B3A1E' : '#7A5230';
        s += `<rect x="${cx - w / 2}" y="${yb - hgt}" width="${w}" height="${hgt}" fill="${wall}"/><path d="M${cx - w / 2 - 3} ${yb - hgt} L ${cx} ${yb - hgt - 12 * big} L ${cx + w / 2 + 3} ${yb - hgt} Z" fill="${roof}"/>` +
          `<rect x="${cx - 3}" y="${yb - 9 * big}" width="6" height="${9 * big}" fill="#4a3322"/>`;
      } else {
        const r = 17 * big;
        s += `<path d="M${cx - r} ${yb} a ${r} ${r} 0 0 1 ${2 * r} 0 Z" fill="${rim}" fill-opacity=".22" stroke="${rim}" stroke-width="1.5"/><path d="M${cx - r * .55} ${yb - r * .55} a ${r * .8} ${r * .8} 0 0 1 ${r * .6} -${r * .3}" stroke="#fff" stroke-opacity=".6" stroke-width="1.5" fill="none"/>` +
          `<rect x="${cx - 2}" y="${yb - 6}" width="4" height="4" fill="#FFD27A"/>`;
      }
    }
    // a founding voyage: the lander (or the wagons) on the way
    if (c.status === 'voyage') s += houses ? `<path d="M150 ${gy - 2} h 40 l -4 10 h -32 Z" fill="#7A5230"/><circle cx="158" cy="${gy + 9}" r="4" fill="#3a2a1a"/><circle cx="182" cy="${gy + 9}" r="4" fill="#3a2a1a"/>`
      : `<path d="M170 46 l 10 18 h -20 Z" fill="#DDE6FF"/><path d="M164 64 l -4 8 M176 64 l 4 8" stroke="#DDE6FF" stroke-width="2"/><path d="M170 72 v 18" stroke="#FFB36B" stroke-width="3" stroke-dasharray="3 4" opacity=".8"/>`;
    return s + `</svg>`;
  }
  // the one thing to do next, then the rest
  function steps(c, W, R) {
    const out = [];
    const b = (act, cls, ic, label, dis) => `<button type="button" class="btn${cls ? ' ' + cls : ''}" data-col-act="${act}" data-col="${esc(c.id)}"${dis ? ` disabled data-why="${esc(dis)}"` : ''}>${icon(ic, 14)}<span>${label}</span></button>`;
    if (c.status === 'voyage' || c.lvl < 1) { out.push({ k: 'skip', html: cls => b('skip', `am ${cls}`, 'skip', `Skip ${M()} ${c.skipAM} AM`) }); return out; }
    if (c.event) out.push({ k: 'decide', html: cls => b('decide', `primary ${cls}`, 'warn', esc(String(c.event.title || 'Decide').replace(/\{colony\}/g, c.site.name))) });
    const supply = c.canSupply ? { k: 'supply', html: cls => b('supply', cls, 'expeditions', `${esc(W.supply)} ${M()} ${Fmt.n(c.supplyBill.money)}<small> cr</small>`) } : null;
    const collect = { k: 'collect', html: cls => b('collect', cls, 'collect', 'Collect', c.bank >= 1 || c.goods >= 1 ? '' : 'Nothing to collect here yet. It fills by itself') };
    const grow = c.up ? { k: 'skip', html: cls => b('skip', `am ${cls}`, 'skip', `Skip ${M()} ${c.skipAM} AM`) } : c.next ? { k: 'grow', html: cls => b('grow', cls, 'upgrade', `Level ${c.next.lvl} ${M()} ${Fmt.n(c.next.cost)}<small> cr</small>`) } : null;
    const canGrow = c.next && !c.up && typeof Sim !== 'undefined' && Sim.state && Sim.state.credits >= c.next.cost;
    if (supply && !c.thriving) out.push(supply);
    if (c.bank >= c.cap.money * 0.5 || c.full) out.push(collect);
    if (grow && canGrow) out.push(grow);
    for (const x of [supply, collect, grow]) if (x && !out.includes(x)) out.push(x);
    return out;
  }
  // Look inside (ui/interiors.js): a colony's rooms go by its trade (farm, mine, ...); the building its people came to work in where a set has none
  const ROOM = { farm: 'hydro', mine: 'refinery', research: 'school', haven: 'habitat', trade: 'market' };
  const lookBtn = c => (typeof Interiors === 'undefined' ? '' : Interiors.button({ id: 'col_' + c.spec, like: ROOM[c.spec] || 'hub', name: c.site.name }, c.lvl));
  function colonyHtml(c, v) {
    const W = v.words, R = v.rules, name = esc(c.site.name);
    let cls = c.status === 'voyage' ? 'voyage' : c.thriving ? 'thriving' : 'quiet';
    if (c.event) cls += ' decide';
    let h = `<button type="button" class="btn col-back" data-col-act="land" data-land="${esc(c.land)}">${icon('chevron-right', 14)}<span>${esc(c.landName)}</span></button>`;
    let state = `<div class="col-line">${specChip(c.spec, W)}${c.held ? `<span class="col-chip gold">${icon('award', 12)}${esc(W.richer)}</span>` : ''}</div>`;
    if (c.status === 'voyage' || c.lvl < 1) state += `<div class="col-line">${stateChip(c, W)}</div>`;
    else {
      const chip = c.supplyAt ? `<span class="col-chip ice">${icon('expeditions', 12)}${esc(W.supplyVoyage)}</span>${countdown(c.supplyAt, 'c-ice')}`
        : c.thriving ? `<span class="col-chip good">${icon('check', 12)}${esc(W.thriving)}</span><span>${countdown(c.suppliedUntil)}</span>`
        : c.hitUntil ? `<span class="col-chip warn">${icon('warn', 12)}${esc(W.quiet)}</span>${countdown(c.hitUntil)}<span class="c-warn">${esc(W.hitText)}</span>`
        : `<span class="col-chip warn">${icon('warn', 12)}${esc(W.quiet)}</span><span class="c-warn">${esc(W.quietText)}</span>`;
      state += `<div class="col-line">${chip}</div>`;
      if (c.up) state += `<div class="col-line">${icon('upgrade', 12)}<span>Level ${c.up} in</span>${countdown(c.readyAt, 'c-ice')}</div>`;
      const p = c.cap.money ? Math.min(100, c.bank / c.cap.money * 100) : 0;
      state += `<div class="col-bank"><span class="meter${c.full ? ' good' : ''}" style="--p:${p.toFixed(1)}%"></span>` +
        `<div class="col-line">${icon('collect', 12)}<span>${esc(W.tribute)}</span><span class="num">${Fmt.n(c.bank)} / ${money(c.cap.money)}</span></div>` +
        (c.makesGoods ? `<div class="col-line">${icon(c.good, 12)}<span>${esc(goodName(c.good))}</span><span class="num">${Fmt.n(c.goods)} / ${Fmt.n(c.cap.goods)}</span></div>` : `<div class="col-line">${specLine(c.spec, c.good, R, c.perk)}</div>`) +
        `<div class="col-line">${icon('trend-up', 12)}<span>${money(Math.round(c.rate * 60))} an hour ${M()} +${Math.round((c.bonusPer || R.bonusPerLevel) * 100 * c.lvl)}% income at home</span></div>` +
        (c.store ? `<div class="col-line">${icon('cargo', 12)}<span>${esc(W.storehouse)} +${Math.round(c.store * 100)}% storage</span></div>` : '') + `</div>`;
    }
    const look = lookBtn(c);
    const list = steps(c, W, R), first = list[0] && list[0].k !== 'skip' ? list[0] : null, rest = first ? list.slice(1) : list;   // a paid skip is never the big button
    h += `<div class="col-card detail ${cls}" data-col-card="${esc(c.id)}"><div class="col-scene-wrap">${sceneSvg(c, W)}<div class="col-scene-cap"><span class="col-name">${name}${c.lvl >= 1 && typeof lvlTicks === 'function' ? lvlTicks(c.lvl) : ''}</span><span class="col-kind">${esc(c.site.kind || W.one)} ${M()} ${esc(c.landName)}</span></div></div>` +
      (look ? `<div class="col-acts">${look}</div>` : '') + `<div class="col-main">${state}</div>` + (c.site.history ? `<p class="col-hist">${esc(c.site.history)}</p>` : '') +
      (first ? `<div class="col-next">${first.html(first.k === 'decide' ? '' : 'primary')}</div>` : '') +
      (rest.length ? `<div class="col-acts">${rest.map(x => x.html('')).join('')}</div>` : '') + `</div>`;
    return h;
  }

  // ---------------------------------------------------------------- a site to found (v1), now with its specialty
  function siteHtml(s, v) {
    if (s.held) return heldHtml(s, v);
    const W = v.words, can = s.can, locked = !s.open;
    const meta = `${icon('clock', 12)}${Fmt.dur(s.ms)} ${M()} ${icon('credits', 12)}${money(s.cost + s.bill.money)} ${M()} ${icon('people', 12)}${Fmt.n(s.settlers)} ${esc(W.settlers)}`;
    return `<div class="col-site${locked ? ' locked' : ''}"><div class="col-art">${pic(s.site.region, 128, 52, 52, s.site.name)}</div>` +
      `<div class="col-main"><div class="col-name">${esc(s.site.name)}</div><div class="col-kind">${esc(s.site.kind || W.site)}</div>` +
      `<div class="col-line">${specChip(s.spec, W)}</div><div class="col-line">${meta}</div><div class="col-line">${specLine(s.spec, s.good, v.rules)}</div>` +
      (s.site.history ? `<div class="col-line">${esc(s.site.history)}</div>` : '') +
      (can.ok ? '' : `<div class="col-why">${esc(locked ? s.why : can.why)}</div>`) + `</div>` +
      (locked ? '' : `<button type="button" class="btn${can.ok ? ' primary' : ''}" data-col-act="found" data-site="${esc(s.id)}"${can.ok ? '' : ` disabled title="${esc(can.why)}"`}>${icon('expeditions', 14)}<span>${esc(W.found)} ${esc(s.site.name)}</span></button>`) + `</div>`;
  }

  // a winning site (v2): held by a garrison; beating it claims the site, with no money or goods to pay
  function heldHtml(s, v) {
    const W = v.words, can = s.take || { ok: false, why: '' }, locked = !s.open, g = s.garrison;
    const meta = `${icon('clock', 12)}${Fmt.dur(s.ms)} ${M()} ${icon('people', 12)}${Fmt.n(s.settlers)} ${esc(W.settlers)}`;
    const gl = g ? `<div class="col-line">${icon('award', 12)}<span>${esc(W.garrison)}: level ${g.level} ${M()} ${Fmt.n(g.trophies)} ${esc(bw('trophies', 'Trophies').toLowerCase())}</span></div>` : '';
    return `<div class="col-site held${locked ? ' locked' : ''}"><div class="col-art">${pic(s.site.region, 128, 52, 52, s.site.name)}</div>` +
      `<div class="col-main"><div class="col-name">${esc(s.site.name)}<span class="col-chip rose">${icon('lock', 12)}${esc(W.held)}</span></div><div class="col-kind">${esc(s.site.kind || W.site)}</div>` +
      `<div class="col-line">${meta}</div><div class="col-line">${icon(s.good, 12)}<span>${esc(W.tribute)}: ${esc(goodName(s.good))} ${M()} +${Math.round((v.rules.heldMul - 1) * 100)}%</span></div>${gl}` +
      (can.ok ? '' : `<div class="col-why">${esc(locked ? s.why : can.why)}</div>`) + `</div>` +
      (locked ? '' : `<button type="button" class="btn${can.ok ? ' primary' : ''}" data-col-act="take" data-site="${esc(s.id)}"${can.ok ? '' : ` disabled title="${esc(can.why)}"`}>${icon('award', 14)}<span>${esc(W.take)}</span></button>`) + `</div>`;
  }

  function render(F, ctx, sig) {
    css();
    body = F.body;
    const v = Colonies.view(), W = v.words;
    if (!v.open) {
      badge(F);
      F.setSub(`${esc(W.title)} ${M()} station level ${v.need.level} and ${v.need.regions} sectors`);
      paint(F.body, lockedHtml(v), sig, 'col');
      return;
    }
    if (v.isNew && Colonies.markSeen) Colonies.markSeen();   // the "new" dot clears when the tab opens
    badge(F);
    F.setSub(`${v.used} of ${v.slots} ${esc(v.slots === 1 ? W.one : W.many)} ${M()} +${Math.round(v.bonus * 100)}% income`);
    let h = '';
    const L = nav.view === 'land' ? v.lands.find(x => x.id === nav.id) : null, c = nav.view === 'colony' ? v.colonies.find(x => x.id === nav.id) : null;
    if (L) h = landHtml(v, L);
    else if (c) h = colonyHtml(c, v);
    else { nav = { view: 'map', id: null }; h = mapHtml(v); }
    if (paint(F.body, h, sig, 'col')) fitMapLabels(F.body, '.col-map');   // panels.js: no name past the map's edge
    tickTimers(F.body);
  }

  // ---------------------------------------------------------------- actions
  const said = (res, fallback) => { if (!res || res.ok === false) { UI.toast((res && res.why) || fallback, 'warn', { chip: Colonies.words.title }); if (typeof Sound !== 'undefined' && Sound.error) Sound.error(); return false; } return true; };
  function click(e, ctx, rerender) {
    if (typeof Interiors !== 'undefined' && Interiors.clicked(e)) return;
    const b = e.target.closest('button[data-col-act]'); if (!b || b.disabled) return;
    const act = b.dataset.colAct, id = b.dataset.col, W = Colonies.words;
    if (act === 'land' || act === 'colony' || act === 'back') {
      go(act === 'back' ? 'map' : act, act === 'land' ? b.dataset.land : id);
      if (ctx && ctx.sound && ctx.sound.click) ctx.sound.click();
      if (rerender) rerender();
      if (body) body.scrollTop = 0;
      return;
    }
    const v = Colonies.view(), c = v.colonies.find(x => x.id === id);
    if (act === 'found') {
      const s = v.sites.find(x => x.id === b.dataset.site); if (!s) return;
      UI.confirm(`${W.found} ${s.site.name}?`, `${esc(s.site.history || '')}<br><br>${esc(W.voyage)}: ${Fmt.dur(s.ms)}. ${Fmt.n(s.settlers)} ${esc(W.settlers)} leave this station.<br>Costs ${billText(s.bill, s.cost)}.`, () => {
        if (said(Colonies.found(s.id), 'The voyage could not leave')) { if (typeof Sound !== 'undefined' && Sound.open) Sound.open(); UI.toast(`${W.voyage}: ${s.site.name}`, 'info', { icon: 'expeditions', chip: W.title }); }
        UI.refresh();
      }, { yes: `${W.found} ${M()} ${Fmt.n(s.cost + s.bill.money)} cr`, tag: W.title });
    } else if (act === 'take') {
      const s = v.sites.find(x => x.id === b.dataset.site); if (!s) return;
      const g = s.garrison;
      UI.confirm(`${W.take}: ${s.site.name}?`, `${esc(s.site.history || '')}<br><br>${g ? `${esc(W.garrison)}: level ${g.level}, ${Fmt.n(g.trophies)} ${esc(bw('trophies', 'Trophies').toLowerCase())}.<br>` : ''}Your ${esc(bw('army', 'Army').toLowerCase())} in camp fights. Win a ${esc(bw('stars', 'Stars').toLowerCase().replace(/s$/, ''))} and the site is yours: ${Fmt.n(s.settlers)} ${esc(W.settlers)} leave, with nothing to pay. No ${esc(bw('trophies', 'Trophies').toLowerCase())} are won or lost, and the ${esc(bw('units', 'Units').toLowerCase())} you send in are spent.`, () => {
        Colonies.attack(s.id, () => show(s.id)).then(r => { if (r && r.ok === false) said({ ok: false, why: r.why === 'empty' || r.why === 'army' ? `${bw('train', 'Train')} your ${bw('army', 'Army').toLowerCase()} first` : r.why === 'fighting' ? 'A battle is on' : r.why === 'view' ? 'The battle could not open' : r.why }, 'The battle could not open'); });
      }, { yes: W.take, tag: W.title });
    } else if (act === 'collect' || act === 'collect-all') {
      const res = act === 'collect' ? Colonies.collect(id) : Colonies.collectAll();
      if (said(res, 'The bank is empty')) {
        if (res.money) Overlays.fly(b, UI.anchor('credits'), { n: 8, icon: 'credits', onHit: () => UI.anchorHit('credits') });
        if (typeof Sound !== 'undefined' && Sound.collect) Sound.collect();
        UI.toast(`${W.tribute}: +${Fmt.n(res.money)} credits${res.qty ? `, ${Fmt.n(res.qty)} ${act === 'collect' ? goodName(res.good) : 'goods'}` : ''}`, 'good', { icon: 'collect', chip: W.title });
      }
      UI.refresh();
    } else if (act === 'supply' && c) {
      if (said(Colonies.supply(id), 'The supplies could not leave')) UI.toast(`${W.supplyVoyage}: ${c.site.name}`, 'info', { icon: 'expeditions', chip: W.title });
      UI.refresh();
    } else if (act === 'grow' && c && c.next) {
      const R = Colonies.rules, opens = c.next.lvl === R.areaOpensAt && Colonies.areasOf(c.land)[c.idx + 1] && !v.colonies.some(y => y.id === Colonies.areasOf(c.land)[c.idx + 1].id);
      UI.confirm(`${c.site.name}: level ${c.next.lvl}?`, `Takes ${Fmt.dur(c.next.ms)} and costs <b>${money(c.next.cost)}</b>. Tribute rises and the home station earns ${Math.round((c.bonusPer || R.bonusPerLevel) * 100)}% more.${c.next.lvl >= 3 ? ` At level 3 it adds a storehouse: +${Math.round(R.storePerTop * 100)}% storage at home.` : ''}${opens ? ` It also finds a new ${esc(String(W.area).toLowerCase())} on ${esc(c.landName)}.` : ''}`, () => { said(Colonies.upgrade(id), 'Not enough credits'); UI.refresh(); }, { yes: `Level ${c.next.lvl} ${M()} ${Fmt.n(c.next.cost)} cr`, tag: W.title });
    } else if (act === 'skip' && c) {
      UI.confirm('Finish now?', `<b>${esc(c.site.name)}</b> for <b class="c-am">${c.skipAM} AM</b>.`, () => { said(Colonies.skip(id), 'Not enough Antimatter'); UI.refresh(); }, { kind: 'store', yes: `Skip ${M()} ${c.skipAM} AM`, am: true, tag: 'Antimatter' });
    } else if (act === 'decide' && c && c.event) decide(c);
    if (rerender) rerender();
  }
  function decide(c) {
    const E = c.event, W = Colonies.words, fill = t => String(t || '').replace(/\{colony\}/g, c.site.name);
    const go2 = yes => { const r = Colonies.decide(c.id, yes); if (said(r, 'Not enough credits')) { if (r.money) UI.toast(`+${Fmt.n(r.money)} credits`, 'good', { chip: W.title }); } UI.refresh(); };
    Overlays.modal({ kind: 'event', tag: `${W.title} ${M()} ${c.site.name}`, title: fill(E.title || 'A decision'), html: esc(fill(E.text || '')),
      actions: [{ label: fill(E.yes || 'Yes'), primary: true, fn: () => go2(true) }, { label: fill(E.no || 'No'), fn: () => go2(false) }], dismissible: true });
  }

  // ---------------------------------------------------------------- the panel on the Colonies tab, from anywhere
  // show() opens the map; show(id) opens a colony's card (or a land) when the id is one
  function show(id) {
    if (typeof UI === 'undefined') return;
    const mine = typeof id === 'string' && Meta.profile && Meta.profile.colonies && Meta.profile.colonies.list.some(x => x.site === id);
    if (mine) go('colony', id); else if (typeof id === 'string' && Colonies.land(id)) go('land', Colonies.land(id).id); else go('map');
    UI.openPanel('expeditions');
    setTimeout(() => { if (UI._inst && UI._inst.setTab) UI._inst.setTab('colonies'); }, 0);
  }

  // ---------------------------------------------------------------- notices: colonies opening, settlers landing, levels, decisions
  // (as v1; v3 adds none: a new area is one line in the log, written by colonies.js, and the dot on the tab)
  const ready = () => typeof UI !== 'undefined' && UI.started && !(typeof Tutorial !== 'undefined' && Tutorial && Tutorial.active);
  function later(fn, tries = 0) { if (ready()) fn(); else if (tries < 120) setTimeout(() => later(fn, tries + 1), 1000); }
  if (typeof Sim !== 'undefined') Sim.on('colony', d => {
    if (!on() || !d) return;
    const W = Colonies.words, site = d.site ? Colonies.site(d.site) : null, name = site ? site.name : '';
    const open = () => show(d.site);
    if (d.kind === 'open') later(() => {
      Overlays.celebrate('unlock', { kicker: 'New', title: W.openTitle, sub: W.openText, hue: 'ice' });
      UI.toast(W.openText, 'info', { icon: 'planet', chip: W.title, ms: 15000, action: { label: 'Show me', fn: () => show() } });
    });
    else if (d.kind === 'arrived' && site && d.at != null && Date.now() - d.at > 10 * 60e3) later(() => UI.toast(`${W.arrived}: ${name}`, 'good', { icon: 'expeditions', chip: W.title, action: { label: 'Open', fn: open } }));   // landed while away: one line each
    else if (d.kind === 'arrived' && site) later(() => {
      const img = typeof Art !== 'undefined' && Art.url ? Art.url('sectors', site.region, 192) : null;
      Overlays.celebrate('unlock', { kicker: W.arrived, title: name, sub: site.history || '', hue: 'ice', img, imgAlt: name });
    });
    else if (d.kind === 'level' && site && d.lvl >= 1) later(() => UI.toast(`${name}: level ${d.lvl}`, 'good', { icon: 'upgrade', chip: W.title, action: { label: 'Open', fn: open } }));
    else if (d.kind === 'event' && site) later(() => { const E = (COLONIES.events || {})[d.event] || {}; UI.toast(`${name}: ${String(E.title || 'A decision').replace(/\{colony\}/g, name)}`, 'gold', { icon: 'warn', chip: W.title, ms: 8000, action: { label: 'Open', fn: open } }); });
    else if (d.kind === 'supplied' && site) later(() => UI.toast(`${name}: ${W.thriving}`, 'good', { icon: 'check', chip: W.title }));
  });

  // v3 entry points (ui/hud.js, engine/input.js): null until colonies open, then the label and the badge (a count or a dot)
  function entry() { if (!on() || !Colonies.open || !Colonies.open()) return null; const n = Colonies.badge() || (Colonies.isNew && Colonies.isNew() ? true : 0); return { label: Colonies.words.title || 'Colonies', n }; }
  // the planet tap (engine/input.js): colonies open, no tutorial, and no panel open (a tap beside a panel closes it instead)
  const planetTap = () => !!entry() && !(typeof Tutorial !== 'undefined' && Tutorial && Tutorial.active) && !(typeof UI !== 'undefined' && UI && UI.panel);

  return { tabs, badge, render, click, show, go: (view, id) => go(view, id), nav: () => Object.assign({}, nav), entry, planetTap };
})();
