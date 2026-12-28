// ============================================================
// BUILD THE AGES — ui/tourism.js: the Resort panel (a leisure quarter in a world) and how it is introduced. The rules
// are in tourism.js; this file only reads Tourism.view() and calls Tourism's actions. A world without TOURISM never
// shows any of it (Tourism.on is false).
//
// No overload (owner, 2026-12-19): nothing about the resort shows before it opens at town level 4 (no locked button,
// no teaser). It is introduced once: the level 4 card says so (hud.js asks levelSub), or, for a town already past
// level 4 when this arrives, one short card. Its button (a rail button; on a phone a row under More) carries a "new"
// dot until the panel is first opened. No toasts for liners or builds: the map shows them (engine/resort.js).
//
// Wording: generic words here are Port Solace's (credits, station, Antimatter) and the build's lexicon turns them into
// each world's; the resort's own words come from TOURISM.words. Phone: every button at least 44 px, text at least 12 px.
//
// Specialties (1223): the resort belongs to the eighth sector. A resort still beside the station (a save from before) is
// offered the move there once, with one card, when the town owns that sector; its panel keeps a Move button until then.
// Outside the home sector the panel shows everything and builds nothing ("Built only at ...").
//
// Exports (global): ResortPanel
// ============================================================
'use strict';

const ResortPanel = (() => {
  const on = () => typeof Tourism !== 'undefined' && Tourism.on;
  const M = () => (typeof GLYPH !== 'undefined' ? GLYPH.mid : '·');
  const goodName = g => (typeof GOODS !== 'undefined' && GOODS[g] ? GOODS[g].name : g);
  const money = n => `${Fmt.n(n)}<small> cr</small>`;
  const starRow = (n, cls = '') => `<span class="rs-stars ${cls}" aria-label="${n} of 5 stars">${'★'.repeat(n)}<span class="rs-off">${'☆'.repeat(5 - n)}</span></span>`;
  const pic = (art, lvl, size, alt) => { try { const id = typeof lvlArtId === 'function' ? lvlArtId(art, lvl) : art; return Art.img('modules', id, size, { alt }) || icon(art, 32); } catch (e) { return icon(art, 32); } };
  const billText = (b, cost) => [money(cost), ...b.goods.map(g => `${icon(g.good, 12)}${Fmt.n(g.qty)} ${esc(goodName(g.good))}${g.have < g.qty ? '*' : ''}`)].join(` ${M()} `);
  const STAR = 'M12 3.2l2.6 5.6 6.1.7-4.5 4.2 1.2 6-5.4-3-5.4 3 1.2-6-4.5-4.2 6.1-.7Z';

  // ---------------------------------------------------------------- styles, added once
  function css() {
    if (document.getElementById('rs-css')) return;
    const st = document.createElement('style'); st.id = 'rs-css';
    st.textContent = `body:not([data-resort]) .rail-btn[data-panel="resort"] { display: none; }
@media (max-width: 760px), ((pointer: coarse) and (max-width: 1023px)) { .rail-btn[data-panel="resort"] { display: none; } }
.rs-top { position: relative; display: grid; gap: 8px; padding: 12px 12px 12px 16px; margin-bottom: 10px; background: var(--glass-2); border: 1px solid var(--edge); border-radius: 3px; --spine: var(--rose, #e0607e); }
.rs-stars { color: var(--amber); letter-spacing: 1px; font-size: 16px; line-height: 1; white-space: nowrap; }
.rs-stars .rs-off { color: var(--ink-3, var(--ink-2)); opacity: .55; }
.rs-head { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; font: 600 16px/1.2 var(--font-display, var(--font-cond)); color: var(--ink); }
.rs-line { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; font: 400 13px/1.4 var(--font-body); color: var(--ink-2); }
.rs-line .ic { width: 12px; height: 12px; }
.rs-line .num { margin-left: auto; }
.rs-top .meter { height: 8px; }
.rs-top .btn, .rs-card .btn { min-height: 44px; flex: 1 1 140px; }
.rs-acts { display: flex; flex-wrap: wrap; gap: 8px; }
.rs-chip { display: inline-flex; align-items: center; gap: 5px; min-height: 22px; padding: 2px 8px; border-radius: 11px; font: 600 12px/1 var(--font-cond); letter-spacing: .05em; text-transform: uppercase; border: 1px solid var(--amber); color: var(--amber); background: rgba(4,5,10,.4); }
.rs-next { font: 400 12px/1.4 var(--font-body); color: var(--ink-2); margin: 0; }
.rs-card { position: relative; display: grid; grid-template-columns: 64px 1fr; gap: 6px 12px; padding: 10px 12px 10px 16px; margin-bottom: 8px; background: var(--glass-2); border: 1px solid var(--edge); border-radius: 3px; --spine: var(--rose, #e0607e); }
.rs-card.empty { --spine: var(--edge-2, var(--edge)); }
.rs-art { width: 64px; height: 64px; border-radius: 6px; overflow: hidden; box-shadow: 0 0 0 1px var(--edge-2); display: grid; place-items: center; background: rgba(4,5,10,.35); }
.rs-art img { width: 100%; height: 100%; object-fit: contain; display: block; }
.rs-card.empty .rs-art img { filter: grayscale(.8) brightness(.8); opacity: .7; }
.rs-main { min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.rs-name { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font: 600 16px/1.2 var(--font-display, var(--font-cond)); color: var(--ink); }
.rs-text { font: 400 12px/1.4 var(--font-body); color: var(--ink-2); margin: 0; }
.rs-why { font: 400 12px/1.3 var(--font-body); color: var(--warn); }
.rs-card .rs-acts { grid-column: 1 / -1; }
.rs-rev { position: relative; padding: 10px 12px 10px 16px; margin-bottom: 8px; background: var(--glass-2); border: 1px solid var(--edge); border-radius: 3px; }
.rs-rev q { display: block; font: italic 400 13px/1.45 var(--font-body); color: var(--ink); quotes: "\\201C" "\\201D"; }
.rs-rev .rs-by { display: flex; align-items: center; gap: 8px; margin-top: 4px; font: 400 12px/1.3 var(--font-body); color: var(--ink-2); }
.rs-rev .rs-stars { font-size: 13px; }
.rs-card small, .rs-top small { font-size: 12px; }
@media (max-width: 420px) { .rs-card { grid-template-columns: 52px 1fr; } .rs-art { width: 52px; height: 52px; } }`;
    document.head.appendChild(st);
  }

  // ---------------------------------------------------------------- the panel
  function topHtml(v) {
    const W = v.words;
    if (v.stars < 1) return `<div class="rs-top"><i class="spine"></i><div class="rs-head">${starRow(0)}</div><p class="rs-next">${esc(W.empty)}</p></div>`;
    const pct = v.cap ? Math.min(100, v.bank / v.cap * 100) : 0;
    let h = `<div class="rs-top"><i class="spine"></i><div class="rs-head">${starRow(v.stars)}${v.season ? `<span class="rs-chip">${esc(W.season)}</span>` : ''}</div>` +
      `<span class="meter${v.full ? ' good' : ''}" style="--p:${pct.toFixed(1)}%"></span>` +
      `<div class="rs-line">${icon('collect', 12)}<span>${esc(W.bank)}</span><span class="num">${Fmt.n(v.bank)} / ${money(v.cap)}</span></div>` +
      `<div class="rs-line">${icon('ship', 12)}<span>${esc(W.liner)}: ${Fmt.n(v.guests)} ${esc(W.guests)} ${M()} ${money(v.pay)}</span>${v.nextAt ? countdown(v.nextAt, 'c-ice') : ''}</div>`;
    h += `<div class="rs-line">${icon('trend-up', 12)}<span>About ${money(v.perHour)} an hour</span></div>`;
    h += `<div class="rs-acts"><button type="button" class="btn${v.bank >= 1 ? ' primary' : ''}" data-rs-act="collect"${v.bank >= 1 ? '' : ' disabled'}>${icon('collect', 14)}<span>Collect ${M()} ${Fmt.n(v.bank)}<small> cr</small></span></button></div>`;
    return h + `</div>`;
  }
  // what the next star wants, in one plain line
  function nextHtml(v) {
    const n = v.next; if (!n) return `<p class="rs-next">Five stars: the finest ${esc(v.words.place)} there is.</p>`;
    const parts = [];
    if (n.have.n < n.n) parts.push(n.n === 1 ? 'one attraction' : `${n.n} different attractions`);
    if (n.have.lv < n.lv) parts.push(`${n.lv} ${n.lv === 1 ? 'level' : 'levels'} in all (now ${n.have.lv})`);
    if (n.have.happy < n.happy) parts.push(`quality of life ${Math.round(n.happy * 100)}% (now ${Math.round(n.have.happy * 100)}%)`);
    return `<p class="rs-next">${starRow(n.stars)} next: ${esc(parts.join(', ') || 'keep going')}. ${esc(v.words.season)}: ${esc(v.words.seasonText)}</p>`;
  }
  function cardHtml(x, v) {
    const a = x.a, empty = x.lvl < 1 && !x.up, acts = [];
    let state = '';
    if (x.up) {
      state = `<div class="rs-line">${icon('build', 12)}<span>${x.lvl ? `Level ${x.up} in` : 'Ready in'}</span>${countdown(x.readyAt, 'c-ice')}</div>`;
      acts.push(`<button type="button" class="btn am" data-rs-act="skip" data-rs="${esc(x.id)}">${icon('skip', 14)}<span>Skip ${M()} ${x.skipAM} AM</span></button>`);
    } else if (x.next) {
      const can = x.can, label = x.lvl ? `Level ${x.next.lvl}` : 'Build';
      acts.push(`<button type="button" class="btn${can.ok ? ' primary' : ''}" data-rs-act="build" data-rs="${esc(x.id)}"${can.ok ? '' : ' disabled'}>${icon(x.lvl ? 'upgrade' : 'build', 14)}<span>${label} ${M()} ${Fmt.n(x.next.cost + x.next.goods.money)}<small> cr</small></span></button>`);
      if (!can.ok && can.why && !v.busy && !can.there) state += `<div class="rs-why">${esc(can.why)}</div>`;   // builders busy, or not here: said once, over the list
    } else state = `<div class="rs-line">${icon('check', 12)}<span>Top level</span></div>`;
    if (typeof Interiors !== 'undefined') { const look = Interiors.button(a, x.lvl); if (look) acts.push(look); }
    return `<div class="rs-card${empty ? ' empty' : ''}${CardPick.is('resort', x.id) ? ' is-picked' : ''}" data-card="${esc(x.id)}"><i class="spine"></i><div class="rs-art">${pic(a.art, Math.max(1, x.lvl), 150, a.name)}</div>` +
      `<div class="rs-main"><div class="rs-name">${esc(a.name)}${x.lvl >= 1 && typeof lvlTicks === 'function' ? lvlTicks(x.lvl) : ''}${x.heritage ? `<span class="rs-chip">${esc(v.words.heritage)}</span>` : ''}</div><p class="rs-text">${esc(a.text || '')}</p>${state}</div>` +
      (acts.length ? `<div class="rs-acts">${acts.join('')}</div>` : '') + `</div>`;
  }
  function revHtml(r, W) {
    return `<div class="rs-rev"><q>${esc(r.text)}</q><div class="rs-by">${starRow(r.stars)}<span>${esc(r.by)}</span></div></div>`;
  }
  function panel(host, ctx) {
    css();
    if (on()) Tourism.seen();
    sync();
    const W = on() ? Tourism.words : { title: 'Resort' };
    const F = frame(host, { id: 'resort', title: W.title, sub: '' }, ctx), sig = {};
    const render = () => {
      if (!on()) return;
      const v = Tourism.view(), Wd = v.words;
      if (!v.open) { paint(F.body, `<p class="rs-next">${esc(Wd.empty)}</p>`, sig, 'rs'); return; }
      F.setSub(`${'★'.repeat(v.stars) || 'No stars yet'} ${M()} ${Fmt.n(v.totalGuests)} ${esc(Wd.guests)} so far`);
      let h = topHtml(v) + nextHtml(v);
      if (v.canMove) h += `<div class="rs-acts" style="margin-bottom:10px"><button type="button" class="btn primary" data-rs-act="move">${icon('ship', 14)}<span>${esc(fill(Wd.moveTitle, { title: Wd.title, place: v.place }))}</span></button></div>`;
      else if (!v.here && v.place) h += `<p class="rs-next">${icon('lock', 12)} ${esc(fill(Wd.buildThere, { place: v.place }))}. Travel there to build; fees come in wherever you are.</p>`;
      h += shelf('Attractions', esc(`${v.count.n} of 5`), { first: false, hue: 'var(--rose, #e0607e)' });
      if (v.attractions.some(x => x.next && x.next.goods.goods.some(g => g.have < g.qty) && !x.up)) h += `<p class="rs-next">* Goods this station lacks are bought at market price.</p>`;
      const busy = v.busy && v.attractions.find(x => x.id === v.busy);
      if (busy) h += `<p class="rs-next">${icon('build', 12)} Builders are on the ${esc(busy.a.name)}. One build at a time.</p>`;
      for (const x of v.attractions) h += cardHtml(x, v);
      if (v.reviews.length) { h += shelf('Guest reviews', null, { hue: 'var(--rose, #e0607e)' }); for (const r of v.reviews.slice(0, 3)) h += revHtml(r, Wd); }
      paint(F.body, h, sig, 'rs');
      tickTimers(F.body);
      CardPick.show(F.body, 'resort');
    };
    F.body.addEventListener('click', e => click(e, render));
    CardPick.watch(F.body);
    render();
    return { update: render, destroy() { CardPick.clear('resort'); sync(); } };
  }

  // ---------------------------------------------------------------- actions
  const said = (res, fallback) => { if (!res || res.ok === false) { UI.toast((res && res.why) || fallback, 'warn', { chip: Tourism.words.title }); if (typeof Sound !== 'undefined' && Sound.error) Sound.error(); return false; } return true; };
  function click(e, rerender) {
    if (typeof Interiors !== 'undefined' && Interiors.clicked(e)) return;
    const b = e.target.closest('button[data-rs-act]'); if (!b || b.disabled) return;
    const act = b.dataset.rsAct, id = b.dataset.rs, W = Tourism.words, v = Tourism.view(), x = v.attractions.find(y => y.id === id);
    if (act === 'move') { moveNow(); return; }
    if (act === 'collect') {
      const res = Tourism.collect();
      if (said(res, 'No fees yet')) {
        Overlays.fly(b, UI.anchor('credits'), { n: 8, icon: 'credits', onHit: () => UI.anchorHit('credits') });
        if (typeof Sound !== 'undefined' && Sound.collect) Sound.collect();
      }
      UI.refresh();
    } else if (act === 'build' && x && x.next) {
      const n = x.next;
      UI.confirm(`${x.a.name}${x.lvl ? `: level ${n.lvl}` : ''}?`, `${esc(x.a.text || '')}<br><br>Takes ${Fmt.dur(n.ms)}. Costs ${billText(n.goods, n.cost)}.`,
        () => { said(Tourism.build(id), 'Not enough credits'); UI.refresh(); }, { yes: `${x.lvl ? `Level ${n.lvl}` : 'Build'} ${M()} ${Fmt.n(n.cost + n.goods.money)} cr`, tag: W.title });
    } else if (act === 'skip' && x) {
      UI.confirm('Finish now?', `<b>${esc(x.a.name)}</b> for <b class="c-am">${x.skipAM} AM</b>.`, () => { said(Tourism.skip(id), 'Not enough Antimatter'); UI.refresh(); }, { kind: 'store', yes: `Skip ${M()} ${x.skipAM} AM`, am: true, tag: 'Antimatter' });
    }
    if (rerender) rerender();
  }

  // ---------------------------------------------------------------- the button: hidden until open, a "new" dot, then a count
  let installed = false;
  function badge() { const n = on() ? Tourism.badge() : 0; return { n, cls: 'amber' }; }
  function sync() {
    if (!on() || typeof document === 'undefined') return;
    const open = Tourism.unlocked();
    if (document.body.hasAttribute('data-resort') !== open) document.body.toggleAttribute('data-resort', open);
    // on a phone the resort is a row under More, there only once it is open
    if (typeof MORE_PANELS !== 'undefined') { const i = MORE_PANELS.indexOf('resort'); if (open && i < 0) MORE_PANELS.push('resort'); else if (!open && i >= 0) MORE_PANELS.splice(i, 1); }
    const b = document.querySelector('.rail-btn[data-panel="resort"] .rail-badge'), v = badge();
    if (b) { const txt = v.n === true ? '' : v.n ? String(v.n) : ''; b.className = 'rail-badge amber' + (v.n === true ? ' dot' : ''); if (b.textContent !== txt) b.textContent = txt; b.hidden = !v.n; }
    if (typeof UI !== 'undefined' && UI.started && typeof UI.refreshBadges === 'function') { const more = document.querySelector('.rail-btn[data-more] .rail-badge'); if (more && v.n && more.hidden) UI.refreshBadges(); }
  }
  const T0 = typeof performance !== 'undefined' && performance.timeOrigin ? performance.timeOrigin : Date.now();   // this page's start
  function install() {
    if (installed || typeof UI === 'undefined' || !UI.started) return;
    installed = true;
    // this file comes after the title (main.js): a town past level 4 may have been told by tourism.js's tick before the
    // listener below was there; it still gets its one card (told during this page's life, so not on an earlier visit)
    try { const T = Meta.profile && Meta.profile.tourism; if (T && T.told >= T0 && Tourism.unlocked()) later(openCard); } catch (e) { /* no card, the button's dot still says it */ }
    const badgeFor = UI.badgeFor;
    UI.badgeFor = function (id) { return id === 'resort' ? badge() : badgeFor.call(this, id); };
    const openPanel = UI.openPanel;
    UI.openPanel = function (id) { if (id === 'resort' && !(on() && Tourism.unlocked())) return; return openPanel.call(this, id); };
    // a tap on the wing on the map: on one of its buildings ({ id }), the panel opens at that building's card
    if (typeof Engine !== 'undefined' && typeof Engine.on === 'function') Engine.on('resort-click', d => { if (on() && Tourism.unlocked()) { CardPick.set('resort', d && d.id); UI.openPanel('resort'); /* release 1230: on a phone the tap that opened the panel also pressed the button that came up under the finger */ { const p = document.getElementById('panel'); if (p) { p.style.pointerEvents = 'none'; setTimeout(() => { p.style.pointerEvents = ''; }, 400); } } } });
    Sim.on('levelup', sync);
    Sim.on('tourism', d => { sync(); if (UI.panel === 'resort' && UI._inst) UI._inst.update(); if (d && d.kind === 'open') later(openCard); });
    sync();
  }
  // the move to the home sector: one card, offered once (Tourism.askMove), the panel's button after that
  const fill = (t, o) => String(t || '').replace(/\{(\w+)\}/g, (m, k) => (o[k] != null ? o[k] : m));
  function moveNow() { const r = Tourism.move(); if (r && r.ok) { UI.toast(`${Tourism.words.title}: ${Tourism.view().place}`, 'good', { chip: Tourism.words.title }); sync(); } UI.refresh(); }
  function moveCard() {
    if (!on() || typeof Tourism.askMove !== 'function' || !ready() || (typeof Overlays !== 'undefined' && Overlays.anyOpen && Overlays.anyOpen())) return;
    if (typeof Ladder !== 'undefined' && Ladder && Ladder.on && typeof Ladder.recent === 'function' && Ladder.recent(10 * 60e3)) return;   // never beside a new system
    // only in a quiet session (nothing new shown in it) with nothing else on the ladder due
    if (typeof Ladder !== 'undefined' && Ladder && Ladder.on && ((typeof Ladder.quietSession === 'function' && !Ladder.quietSession()) || (typeof Ladder.next === 'function' && Ladder.next()))) return;
    if (!Tourism.canMove() || !Tourism.askMove()) return;
    const W = Tourism.words, place = Tourism.view().place;
    UI.confirm(fill(W.moveTitle, { title: W.title, place }), esc(W.moveText), moveNow, { yes: W.moveYes, no: 'Later', tag: W.title });
  }
  // the one card for a town that is already past level 4 when the resort arrives (the level 4 card says it otherwise)
  function openCard() { const W = Tourism.words; Overlays.celebrate('unlock', { kicker: 'New', title: W.openTitle, sub: W.openText, hue: 'rose' }); }
  const ready = () => typeof UI !== 'undefined' && UI.started && !(typeof Tutorial !== 'undefined' && Tutorial && Tutorial.active);
  function later(fn, tries = 0) { if (ready()) fn(); else if (tries < 120) setTimeout(() => later(fn, tries + 1), 1000); }

  // hud.js's level card: "New modules unlocked" and, the one time the resort opens with this level, its line
  function levelSub(level) {
    if (!on() || level < Tourism.rules.unlockLevel || !Tourism.tell()) return '';
    setTimeout(sync, 0);
    return `New modules unlocked. ${Tourism.words.levelLine}`;
  }

  // the panel joins the registry here, before hud.js reads it for the rail (as battle-panel.js does)
  if (on() && typeof PANEL_DEFS !== 'undefined' && typeof Panels !== 'undefined') {
    const at = PANEL_DEFS.findIndex(p => p.id === 'store');
    PANEL_DEFS.splice(at < 0 ? PANEL_DEFS.length : at, 0, { id: 'resort', label: Tourism.words.title, icon: 'resort', key: '', hue: 'rose', locked: () => !Tourism.unlocked() });
    Panels.resort = panel;
    if (typeof ICONS !== 'undefined' && ICONS && !ICONS.resort) ICONS.resort = { d: STAR };
    if (typeof document !== 'undefined') { css(); setInterval(() => { install(); sync(); if (installed) moveCard(); }, 2000); }
    // a page that loads this file after the HUD is built (main.js, after the title): the rail takes the button now
    if (typeof UI !== 'undefined' && UI && UI.ctx && typeof UI.buildRail === 'function') {
      try {
        // the rail is rebuilt from PANEL_DEFS; marks other files put on its buttons after the HUD was built (kit.js data-kit-panel,
        // which keeps a world's own panels out of the phone's dock) are carried over
        const keep = {}; for (const x of document.querySelectorAll('#rail .rail-btn[data-panel]')) keep[x.dataset.panel] = Object.assign({}, x.dataset);
        UI.buildRail();
        for (const x of document.querySelectorAll('#rail .rail-btn[data-panel]')) { const k = keep[x.dataset.panel]; if (k) for (const n in k) if (!(n in x.dataset)) x.dataset[n] = k[n]; const a = x.dataset.panel === UI.panel; x.classList.toggle('active', a); x.setAttribute('aria-pressed', String(a)); }
        if (typeof UI.refreshBadges === 'function') UI.refreshBadges();
        sync();
      } catch (e) { /* the next sync */ }
    }
  }

  return { levelSub, sync, badge, show() { if (typeof UI !== 'undefined') UI.openPanel('resort'); } };
})();
