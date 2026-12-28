// ============================================================
// BUILD THE AGES — ui/specialty.js: the specialty panel (SPECIALTY.md). One screen per specialty: a picture, one status
// line, the output meter, one big Collect button (and the free Tend tap while the works are not in good order), then the
// parts. The rules are in specialty.js; this file only reads Specialty.view() and calls its actions. A game without
// SPECIALTY never shows any of it (Specialty.on is false). The eighth sector's specialty is the resort: its row opens the
// resort's own panel (ui/tourism.js).
//
// No overload (LADDER.md): nothing shows before the ladder's "specialties" step; then the panel is a rail button (on a
// phone a row under More) with a "new" dot until it is opened. A tap on the works on the map opens it on that sector.
// Collect all (the map's button) also empties every specialty's bank. No toasts: the map shows the works.
//
// Wording: generic words here are Port Solace's (credits, station, sector, Antimatter) and the build's lexicon turns them
// into each world's; a specialty's own words come from SPECIALTY. Phone: every button at least 44 px, text at least 12 px.
//
// Exports (global): SpecialtyPanel
// ============================================================
'use strict';

const SpecialtyPanel = (() => {
  const on = () => typeof Specialty !== 'undefined' && Specialty.on;
  const M = () => (typeof GLYPH !== 'undefined' ? GLYPH.mid : '·');
  const goodName = g => (typeof GOODS !== 'undefined' && GOODS[g] ? GOODS[g].name : g);
  const money = n => `${Fmt.n(n)}<small> cr</small>`;
  const pic = (art, lvl, size, alt) => { try { const id = typeof lvlArtId === 'function' ? lvlArtId(art, lvl) : art; return Art.img('modules', id, size, { alt }) || icon(art, 32); } catch (e) { return icon(art, 32); } };
  const billText = (b, cost) => [money(cost), ...b.goods.map(g => `${icon(g.good, 12)}${Fmt.n(g.qty)} ${esc(goodName(g.good))}${g.have < g.qty ? '*' : ''}`)].join(` ${M()} `);
  const PICK = 'M14.5 3.5l6 6-2 2-1.6-1.6L8 18.8 5.2 16l8.9-8.9L12.5 5.5zM4 20l1.2-3.2 2 2z';
  let cur = '';                                    // the sector the panel shows

  function css() {
    if (document.getElementById('sp-css')) return;
    const st = document.createElement('style'); st.id = 'sp-css';
    st.textContent = `body:not([data-specialty]) .rail-btn[data-panel="specialty"] { display: none; }
@media (max-width: 760px), ((pointer: coarse) and (max-width: 1023px)) { .rail-btn[data-panel="specialty"] { display: none; } }
.sp-tabs { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }
.sp-tab { min-height: 44px; padding: 6px 12px; border-radius: 3px; border: 1px solid var(--edge); background: var(--glass-2); color: var(--ink-2); font: 600 13px/1.2 var(--font-cond); letter-spacing: .03em; display: inline-flex; align-items: center; gap: 6px; cursor: pointer; }
.sp-tab[aria-pressed="true"] { border-color: var(--amber); color: var(--ink); background: rgba(242,196,109,.12); }
.sp-tab .sp-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--amber); }
.sp-top { position: relative; display: grid; grid-template-columns: 84px 1fr; gap: 8px 12px; padding: 12px 12px 12px 16px; margin-bottom: 10px; background: var(--glass-2); border: 1px solid var(--edge); border-radius: 3px; --spine: var(--amber); }
.sp-hero { width: 84px; height: 84px; border-radius: 6px; overflow: hidden; display: grid; place-items: center; background: radial-gradient(circle at 50% 60%, rgba(242,196,109,.18), rgba(4,5,10,.35)); box-shadow: 0 0 0 1px var(--edge-2); }
.sp-hero img { width: 100%; height: 100%; object-fit: contain; display: block; }
.sp-info { min-width: 0; display: flex; flex-direction: column; gap: 4px; }
.sp-name { font: 600 17px/1.2 var(--font-display, var(--font-cond)); color: var(--ink); }
.sp-status { font: 400 13px/1.35 var(--font-body); color: var(--ink-2); }
.sp-status.good { color: var(--good, #7ee2a8); }
.sp-wide { grid-column: 1 / -1; display: grid; gap: 6px; }
.sp-line { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; font: 400 13px/1.4 var(--font-body); color: var(--ink-2); }
.sp-line .ic { width: 12px; height: 12px; }
.sp-line .num { margin-left: auto; }
.sp-g { display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; }
.sp-line.keep { flex-wrap: nowrap; align-items: flex-start; } .sp-line.keep .ic { flex: none; margin-top: 3px; } .sp-line.keep > span { min-width: 0; }
.sp-top .meter { height: 8px; }
.sp-acts { display: flex; flex-wrap: wrap; gap: 8px; }
.sp-acts .btn { min-height: 44px; flex: 1 1 140px; }
.sp-acts .btn.sp-tend { flex: 0 1 auto; background: transparent; border-color: var(--edge); color: var(--ink-2); font-weight: 500; }
.sp-note { font: 400 12px/1.4 var(--font-body); color: var(--ink-2); margin: 0 0 8px; }
.sp-card { position: relative; display: grid; grid-template-columns: 64px 1fr; gap: 6px 12px; padding: 10px 12px 10px 16px; margin-bottom: 8px; background: var(--glass-2); border: 1px solid var(--edge); border-radius: 3px; --spine: var(--amber); }
.sp-card.empty { --spine: var(--edge-2, var(--edge)); }
.sp-art { width: 64px; height: 64px; border-radius: 6px; overflow: hidden; box-shadow: 0 0 0 1px var(--edge-2); display: grid; place-items: center; background: rgba(4,5,10,.35); }
.sp-art img { width: 100%; height: 100%; object-fit: contain; display: block; }
.sp-card.empty .sp-art img { filter: grayscale(.8) brightness(.8); opacity: .7; }
.sp-main { min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.sp-pname { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font: 600 15px/1.2 var(--font-display, var(--font-cond)); color: var(--ink); }
.sp-text { font: 400 12px/1.4 var(--font-body); color: var(--ink-2); margin: 0; }
.sp-why { font: 400 12px/1.3 var(--font-body); color: var(--warn); }
.sp-card .sp-acts { grid-column: 1 / -1; }
.sp-card small, .sp-top small { font-size: 12px; }
@media (max-width: 420px) { .sp-top { grid-template-columns: 64px 1fr; } .sp-hero { width: 64px; height: 64px; } .sp-card { grid-template-columns: 52px 1fr; } .sp-art { width: 52px; height: 52px; } }`;
    document.head.appendChild(st);
  }

  // ---------------------------------------------------------------- the panel
  const hours = ms => { const h = Math.max(0, ms) / 3600e3; return h >= 1 ? `${Math.floor(h)} h` : `${Math.max(1, Math.round(h * 60))} min`; };
  function topHtml(v) {
    const art = (v.parts.find(x => x.lvl >= 1) || v.parts[0]).a, lvl = Math.max(1, ...v.parts.map(x => x.lvl));
    const status = v.levels < 1 ? esc(v.words.empty)
      : v.good ? `${esc(v.words.tended)}: +${Math.round(v.tendBonus * 100)}% for ${hours(v.goodUntil - Meta.now())}`
        : `Running at 100%. ${esc(v.tendVerb)} for +${Math.round(v.tendBonus * 100)}%.`;
    let h = `<div class="sp-top"><i class="spine"></i><div class="sp-hero">${pic(art.art, lvl, 150, v.name)}</div>` +
      `<div class="sp-info"><div class="sp-name">${esc(v.name)}</div><div class="sp-status${v.good ? ' good' : ''}">${status}</div>` +
      (v.shareNow > 0 ? `<div class="sp-line keep">${icon('trend-up', 12)}<span>${Math.round(v.shareNow * 1000) / 10}% of bank income ${M()} about ${money(v.perHour)} an hour</span></div>` : '') + '</div>';
    if (v.levels >= 1) {
      const pct = v.cap ? Math.min(100, v.bank / v.cap * 100) : 0;
      h += `<div class="sp-wide"><span class="meter${v.full ? ' good' : ''}" style="--p:${pct.toFixed(1)}%"></span>` +
        `<div class="sp-line">${icon('collect', 12)}<span>${esc(v.words.bank)}</span><span class="num">${Fmt.n(v.bank)} / ${money(v.cap)}</span></div>`;
      if (v.goods.length) h += `<div class="sp-line">${v.goods.map(g => `<span class="sp-g">${icon(g.good, 12)}<span>${Fmt.n(g.have)} ${esc(goodName(g.good))}</span></span>`).join(` ${M()} `)}<span class="num">+${v.goods.map(g => Fmt.n(g.perHour)).join(' / ')} an hour</span></div>`;
      const acts = [];
      const hasGoods = v.goods.some(g => g.have >= 1);
      acts.push(`<button type="button" class="btn primary" data-sp-act="collect"${v.bank >= 1 || hasGoods ? '' : ' disabled'}>${icon('collect', 14)}<span>Collect ${M()} ${Fmt.n(v.bank)}<small> cr</small></span></button>`);
      if (v.canTend) acts.push(`<button type="button" class="btn ghost sp-tend" data-sp-act="tend">${icon('check', 14)}<span>${esc(v.tendVerb)} ${M()} free</span></button>`);
      h += `<div class="sp-acts">${acts.join('')}</div></div>`;
    }
    return h + `</div>`;
  }
  function cardHtml(x, v) {
    const a = x.a, empty = x.lvl < 1 && !x.up, acts = [];
    let state = '';
    if (x.up) {
      state = `<div class="sp-line">${icon('build', 12)}<span>${x.lvl ? `Level ${x.up} in` : 'Ready in'}</span>${countdown(x.readyAt, 'c-ice')}</div>`;
      acts.push(`<button type="button" class="btn am" data-sp-act="skip" data-sp="${esc(x.id)}">${icon('skip', 14)}<span>Skip ${M()} ${x.skipAM} AM</span></button>`);
    } else if (x.next) {
      const can = x.can, label = x.lvl ? `Level ${x.next.lvl}` : 'Build';
      acts.push(`<button type="button" class="btn${can.ok ? ' primary' : ''}" data-sp-act="build" data-sp="${esc(x.id)}"${can.ok ? '' : ' disabled'}>${icon(x.lvl ? 'upgrade' : 'build', 14)}<span>${label} ${M()} ${Fmt.n(x.next.cost + x.next.goods.money)}<small> cr</small></span></button>`);
      if (!can.ok && can.why && !v.busy) state += `<div class="sp-why">${esc(can.why)}</div>`;
    } else state = `<div class="sp-line">${icon('check', 12)}<span>Top level</span></div>`;
    if (typeof Interiors !== 'undefined') { const look = Interiors.button(a, x.lvl); if (look) acts.push(look); }
    return `<div class="sp-card${empty ? ' empty' : ''}${CardPick.is('specialty', x.id) ? ' is-picked' : ''}" data-card="${esc(x.id)}"><i class="spine"></i><div class="sp-art">${pic(a.art, Math.max(1, x.lvl), 150, a.name)}</div>` +
      `<div class="sp-main"><div class="sp-pname">${esc(a.name)}${x.lvl >= 1 && typeof lvlTicks === 'function' ? lvlTicks(x.lvl) : ''}</div><p class="sp-text">${esc(a.text || '')}</p>${state}</div>` +
      (acts.length ? `<div class="sp-acts">${acts.join('')}</div>` : '') + `</div>`;
  }
  function pick() {
    const L = Specialty.list().filter(x => !x.resort), here = Sim.state && Sim.state.sector;
    if (cur && L.some(x => x.sector === cur)) return cur;
    return (L.find(x => x.sector === here) || L[0] || {}).sector || '';
  }
  function panel(host, ctx) {
    css();
    sync();
    const F = frame(host, { id: 'specialty', title: on() ? Specialty.words.title : 'Specialties', sub: '' }, ctx), sig = {};
    const render = () => {
      if (!on()) return;
      const L = Specialty.list(), sid = pick(); cur = sid;
      if (!sid) { paint(F.body, `<p class="sp-note">${esc(Specialty.words.empty)}</p>`, sig, 'sp'); return; }
      Specialty.seen(sid);
      const v = Specialty.view(sid);
      F.setSub(`${esc(v.sectorName)} ${M()} ${v.levels} of ${v.fullLevels} levels`);
      let h = '';
      if (L.length > 1) h += `<div class="sp-tabs" role="group">${L.map(x => `<button type="button" class="sp-tab" data-sp-sec="${esc(x.sector)}"${x.resort ? ' data-sp-resort="1"' : ''} aria-pressed="${x.sector === sid}">${x.fresh ? '<i class="sp-dot"></i>' : ''}${esc(x.sectorName)}</button>`).join('')}</div>`;
      h += topHtml(v);
      if (v.text) h += `<p class="sp-note">${esc(v.text)} ${esc(v.words.tendText)}</p>`;
      h += shelf('Works', esc(`${v.standing} of ${v.parts.length}`), { first: false, hue: 'var(--amber)' });
      if (v.parts.some(x => x.next && x.next.goods.goods.some(g => g.have < g.qty) && !x.up)) h += `<p class="sp-note">* Goods this station lacks are bought at market price.</p>`;
      const busy = v.busy && v.parts.find(x => x.id === v.busy);
      if (busy) h += `<p class="sp-note">${icon('build', 12)} Builders are on the ${esc(busy.a.name)}. One build at a time.</p>`;
      for (const x of v.parts) h += cardHtml(x, v);
      paint(F.body, h, sig, 'sp');
      tickTimers(F.body);
      CardPick.show(F.body, 'specialty');
    };
    F.body.addEventListener('click', e => click(e, render));
    CardPick.watch(F.body);
    render();
    return { update: render, destroy() { CardPick.clear('specialty'); sync(); } };
  }

  // ---------------------------------------------------------------- actions
  const said = (res, fallback) => { if (!res || res.ok === false) { UI.toast((res && res.why) || fallback, 'warn', { chip: Specialty.words.title }); if (typeof Sound !== 'undefined' && Sound.error) Sound.error(); return false; } return true; };
  function click(e, rerender) {
    if (typeof Interiors !== 'undefined' && Interiors.clicked(e)) return;
    const tab = e.target.closest('button[data-sp-sec]');
    if (tab) { if (tab.dataset.spResort && typeof ResortPanel !== 'undefined') { ResortPanel.show(); return; } cur = tab.dataset.spSec; CardPick.clear('specialty'); if (rerender) rerender(); return; }
    const b = e.target.closest('button[data-sp-act]'); if (!b || b.disabled) return;
    const act = b.dataset.spAct, id = b.dataset.sp, sid = cur, v = Specialty.view(sid), x = v && v.parts.find(y => y.id === id);
    if (act === 'collect') {
      const res = Specialty.collect(sid);
      if (said(res, 'Nothing yet')) {
        if (res.money > 0) Overlays.fly(b, UI.anchor('credits'), { n: 8, icon: 'credits', onHit: () => UI.anchorHit('credits') });
        if (typeof Sound !== 'undefined' && Sound.collect) Sound.collect();
      }
      UI.refresh();
    } else if (act === 'tend') {
      if (said(Specialty.tend(sid), 'Already in good order') && typeof Sound !== 'undefined' && Sound.built) Sound.built();
      UI.refresh();
    } else if (act === 'build' && x && x.next) {
      const n = x.next;
      UI.confirm(`${x.a.name}${x.lvl ? `: level ${n.lvl}` : ''}?`, `${esc(x.a.text || '')}<br><br>Takes ${Fmt.dur(n.ms)}. Costs ${billText(n.goods, n.cost)}.`,
        () => { said(Specialty.build(sid, id), 'Not enough credits'); UI.refresh(); }, { yes: `${x.lvl ? `Level ${n.lvl}` : 'Build'} ${M()} ${Fmt.n(n.cost + n.goods.money)} cr`, tag: v.name });
    } else if (act === 'skip' && x) {
      UI.confirm('Finish now?', `<b>${esc(x.a.name)}</b> for <b class="c-am">${x.skipAM} AM</b>.`, () => { said(Specialty.skip(sid, id), 'Not enough Antimatter'); UI.refresh(); }, { kind: 'store', yes: `Skip ${M()} ${x.skipAM} AM`, am: true, tag: 'Antimatter' });
    }
    if (rerender) rerender();
  }

  // ---------------------------------------------------------------- the button: hidden until shown, a "new" dot, then a count
  let installed = false;
  function badge() { const n = on() ? Specialty.badge() : 0; return { n, cls: 'amber' }; }
  function sync() {
    if (!on() || typeof document === 'undefined') return;
    const open = Specialty.anyOpen();
    if (document.body.hasAttribute('data-specialty') !== open) document.body.toggleAttribute('data-specialty', open);
    if (typeof MORE_PANELS !== 'undefined') { const i = MORE_PANELS.indexOf('specialty'); if (open && i < 0) MORE_PANELS.push('specialty'); else if (!open && i >= 0) MORE_PANELS.splice(i, 1); }
    const b = document.querySelector('.rail-btn[data-panel="specialty"] .rail-badge'), v = badge();
    if (b) { const txt = v.n === true ? '' : v.n ? String(v.n) : ''; b.className = 'rail-badge amber' + (v.n === true ? ' dot' : ''); if (b.textContent !== txt) b.textContent = txt; b.hidden = !v.n; }
    if (typeof UI !== 'undefined' && UI.started && typeof UI.refreshBadges === 'function') { const more = document.querySelector('.rail-btn[data-more] .rail-badge'); if (more && v.n && more.hidden) UI.refreshBadges(); }
  }
  function install() {
    if (installed || typeof UI === 'undefined' || !UI.started) return;
    installed = true;
    const badgeFor = UI.badgeFor;
    UI.badgeFor = function (id) { if (id !== 'specialty') return badgeFor.call(this, id); const b = badge(); if (!b.n) { const base = badgeFor.call(this, id); if (base && base.n) return base; } return b; };
    const openPanel = UI.openPanel;
    UI.openPanel = function (id) { if (id === 'specialty' && !(on() && Specialty.anyOpen())) return; return openPanel.apply(this, arguments); };
    // Collect all (the map's button and Q): the specialties' banks come with the buildings'
    const collectAll = UI.collectAll;
    if (typeof collectAll === 'function') UI.collectAll = function () { const r = collectAll.apply(this, arguments); try { if (on() && Specialty.collectAll() > 0) UI.refresh(); } catch (e) { /* the buildings were collected */ } return r; };
    // a tap on the works on the map: on one of its buildings ({ sector, id }), the panel opens at that part's card
    if (typeof Engine !== 'undefined' && typeof Engine.on === 'function') Engine.on('specialty-click', d => { if (!on()) return; const sid = d && d.sector; if (sid && Specialty.open(sid)) { cur = sid; CardPick.set('specialty', d.id); UI.openPanel('specialty'); /* release 1230: on a phone the tap that opened the panel also pressed the button that came up under the finger */ { const p = document.getElementById('panel'); if (p) { p.style.pointerEvents = 'none'; setTimeout(() => { p.style.pointerEvents = ''; }, 400); } } } });
    Sim.on('specialty', d => { sync(); if (UI.panel === 'specialty' && UI._inst) UI._inst.update(); });
    sync();
  }

  // the panel joins the registry here, before hud.js reads it for the rail (as ui/tourism.js does)
  if (on() && typeof PANEL_DEFS !== 'undefined' && typeof Panels !== 'undefined') {
    const at = PANEL_DEFS.findIndex(p => p.id === 'store');
    PANEL_DEFS.splice(at < 0 ? PANEL_DEFS.length : at, 0, { id: 'specialty', label: Specialty.words.title, icon: 'specialty', key: '', hue: 'amber', locked: () => !Specialty.anyOpen() });
    Panels.specialty = panel;
    if (typeof ICONS !== 'undefined' && ICONS && !ICONS.specialty) ICONS.specialty = { d: PICK };
    if (typeof document !== 'undefined') { css(); setInterval(() => { install(); sync(); }, 2000); }
    if (typeof UI !== 'undefined' && UI && UI.ctx && typeof UI.buildRail === 'function') {
      try {
        const keep = {}; for (const x of document.querySelectorAll('#rail .rail-btn[data-panel]')) keep[x.dataset.panel] = Object.assign({}, x.dataset);
        UI.buildRail();
        for (const x of document.querySelectorAll('#rail .rail-btn[data-panel]')) { const k = keep[x.dataset.panel]; if (k) for (const n in k) if (!(n in x.dataset)) x.dataset[n] = k[n]; const a = x.dataset.panel === UI.panel; x.classList.toggle('active', a); x.setAttribute('aria-pressed', String(a)); }
        if (typeof UI.refreshBadges === 'function') UI.refreshBadges();
        sync();
      } catch (e) { /* the next sync */ }
    }
  }

  return { sync, badge, show(sid) { if (sid) cur = sid; if (typeof UI !== 'undefined') UI.openPanel('specialty'); } };
})();
