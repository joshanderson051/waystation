// ============================================================
// BUILD THE AGES — ui/colonies.js: the Colonies tab of the Expeditions panel (Voyages, Journeys or Surveys in a
// world's words) and the notices colonies send. The rules are in colonies.js; this file only reads Colonies.view() and
// calls Colonies' actions. A world without COLONIES never shows the tab (panels.js asks Colonies.on first).
//
// Wording: generic words here are Port Solace's (credits, station, sector, Antimatter) and the build's lexicon turns
// them into each world's; a colony's own words come from COLONIES.words, its sites and history from COLONIES.sites.
// Phone: one list, every button at least 44 px tall, text at least 12 px (the style block below).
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

  // ---------------------------------------------------------------- styles, added once with the first render
  function css() {
    if (document.getElementById('col-css')) return;
    const st = document.createElement('style'); st.id = 'col-css';
    st.textContent = `.col-card { position: relative; display: grid; grid-template-columns: 64px 1fr; gap: 6px 12px; padding: 10px 12px 10px 16px; margin-bottom: 8px; background: var(--glass-2); border: 1px solid var(--edge); border-radius: 3px; --spine: var(--ice); }
.col-card.quiet { --spine: var(--warn); }
.col-card.decide { border-color: var(--amber); }
.col-card .spine { top: 8px; bottom: 8px; }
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
.col-acts .btn, .col-site .btn, .col-top .btn { min-height: 44px; flex: 1 1 140px; }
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
.col-sum { font: 400 12px/1.3 var(--font-body); color: var(--ink-2); margin: -2px 0 8px; }
.col-card small, .col-site small, .col-top small, .col-card .lvl-n { font-size: 12px; }
@media (max-width: 420px) { .col-card { grid-template-columns: 52px 1fr; } .col-card .col-art { width: 52px; height: 52px; } }`;
    document.head.appendChild(st);
  }

  // ---------------------------------------------------------------- the tab strip (panels.js frame)
  function tabs() {
    const v = Colonies.view();
    return [{ id: 'voyages', label: 'Expeditions', icon: 'expeditions' }, { id: 'colonies', label: v.words.title, icon: 'planet', badge: Colonies.badge() || 0 }];
  }
  function badge(F) {
    if (!F.tabs) return;
    const b = F.tabs.querySelector('.ptab[data-tab="colonies"]'); if (!b) return;
    const n = Colonies.badge(); let el = b.querySelector('.ptab-badge');
    if (!n) { if (el) el.remove(); return; }
    if (!el) { el = document.createElement('span'); el.className = 'ptab-badge'; b.appendChild(el); }
    if (el.textContent !== String(n)) el.textContent = String(n);
  }

  // ---------------------------------------------------------------- the body
  function lockedHtml(v) {
    const W = v.words, first = v.sites.slice(0, 3);
    const row = (ok, label, have, need) => `<div class="${ok ? 'ok' : ''}">${icon(ok ? 'check' : 'lock', 14)}<span>${label}</span><span class="num">${Fmt.n(Math.min(have, need))} / ${Fmt.n(need)}</span></div>`;
    let h = `<div class="col-lock"><i class="spine"></i><div class="col-art">${first[0] ? pic(first[0].site.region, 128, 64, 64, first[0].site.name) : icon('planet', 40)}</div>` +
      `<div class="col-main"><div class="col-name">${esc(W.title)}</div><div class="col-kind">Not open yet</div></div>` +
      `<p>${esc(W.lockedText)}</p><div class="col-need">` +
      row(v.realm.level >= v.need.level, `Station level ${v.need.level}`, v.realm.level, v.need.level) +
      row(v.realm.regions >= v.need.regions, `${v.need.regions} sectors open`, v.realm.regions, v.need.regions) + `</div></div>`;
    h += shelf(W.sites, esc(`${v.sites.length}`), { hue: 'var(--ice)' });
    for (const s of first) h += `<div class="col-site locked"><div class="col-art">${pic(s.site.region, 128, 52, 52, s.site.name)}</div><div class="col-main"><div class="col-name">${esc(s.site.name)}</div><div class="col-kind">${esc(s.site.kind || W.site)}</div><div class="col-line">${esc(s.site.history || '')}</div></div></div>`;
    return h;
  }

  function colonyHtml(c, W) {
    const name = esc(c.site.name), actions = [];
    let state = '', cls = c.status === 'voyage' ? 'voyage' : c.thriving ? 'thriving' : 'quiet';
    if (c.event) cls += ' decide';
    if (c.status === 'voyage') {
      state = `<div class="col-line"><span class="col-chip ice">${icon('expeditions', 12)}${esc(W.voyage)}</span>${countdown(c.arriveAt, 'c-ice')}</div>`;
      actions.push(`<button type="button" class="btn am" data-col-act="skip" data-col="${esc(c.id)}">${icon('skip', 14)}<span>Skip ${M()} ${c.skipAM} AM</span></button>`);
    } else if (c.lvl < 1) {
      state = `<div class="col-line"><span class="col-chip ice">${icon('build', 12)}${esc(W.settling)}</span>${countdown(c.readyAt, 'c-ice')}</div>`;
      actions.push(`<button type="button" class="btn am" data-col-act="skip" data-col="${esc(c.id)}">${icon('skip', 14)}<span>Skip ${M()} ${c.skipAM} AM</span></button>`);
    } else {
      const chip = c.supplyAt ? `<span class="col-chip ice">${icon('expeditions', 12)}${esc(W.supplyVoyage)}</span>${countdown(c.supplyAt, 'c-ice')}`
        : c.thriving ? `<span class="col-chip good">${icon('check', 12)}${esc(W.thriving)}</span><span>${countdown(c.suppliedUntil)}</span>`
        : c.hitUntil ? `<span class="col-chip warn">${icon('warn', 12)}${esc(W.quiet)}</span>${countdown(c.hitUntil)}<span class="c-warn">${esc(W.hitText)}</span>`
        : `<span class="col-chip warn">${icon('warn', 12)}${esc(W.quiet)}</span><span class="c-warn">${esc(W.quietText)}</span>`;
      state = `<div class="col-line">${chip}</div>`;
      if (c.up) state += `<div class="col-line">${icon('upgrade', 12)}<span>Level ${c.up} in</span>${countdown(c.readyAt, 'c-ice')}</div>`;
      const pct = c.cap.money ? Math.min(100, c.bank / c.cap.money * 100) : 0;
      state += `<div class="col-bank"><span class="meter${c.full ? ' good' : ''}" style="--p:${pct.toFixed(1)}%"></span>` +
        `<div class="col-line">${icon('collect', 12)}<span>${esc(W.tribute)}</span><span class="num">${Fmt.n(c.bank)} / ${money(c.cap.money)}</span></div>` +
        `<div class="col-line">${icon(c.good, 12)}<span>${esc(goodName(c.good))}</span><span class="num">${Fmt.n(c.goods)} / ${Fmt.n(c.cap.goods)}</span></div>` +
        `<div class="col-line">${icon('trend-up', 12)}<span>${money(Math.round(c.rate * 60))} an hour ${M()} +${Math.round(Colonies.rules.bonusPerLevel * 100 * c.lvl)}% income at home</span></div>` +
        (c.store ? `<div class="col-line">${icon('cargo', 12)}<span>${esc(W.storehouse)} +${Math.round(c.store * 100)}% storage</span></div>` : '') + `</div>`;
      if (c.event) actions.push(`<button type="button" class="btn primary" data-col-act="decide" data-col="${esc(c.id)}">${icon('warn', 14)}<span>${esc(c.event.title || 'Decide')}</span></button>`);
      actions.push(`<button type="button" class="btn${c.bank >= 1 && !c.event ? ' primary' : ''}" data-col-act="collect" data-col="${esc(c.id)}"${c.bank >= 1 || c.goods >= 1 ? '' : ' disabled'}>${icon('collect', 14)}<span>Collect</span></button>`);
      if (c.canSupply) actions.push(`<button type="button" class="btn" data-col-act="supply" data-col="${esc(c.id)}">${icon('expeditions', 14)}<span>${esc(W.supply)} ${M()} ${Fmt.n(c.supplyBill.money)}<small> cr</small></span></button>`);
      if (c.up) actions.push(`<button type="button" class="btn am" data-col-act="skip" data-col="${esc(c.id)}">${icon('skip', 14)}<span>Skip ${M()} ${c.skipAM} AM</span></button>`);
      else if (c.next) actions.push(`<button type="button" class="btn" data-col-act="grow" data-col="${esc(c.id)}">${icon('upgrade', 14)}<span>Level ${c.next.lvl} ${M()} ${Fmt.n(c.next.cost)}<small> cr</small></span></button>`);
    }
    return `<div class="col-card ${cls}" data-col-card="${esc(c.id)}"><i class="spine"></i><div class="col-art">${pic(c.site.region, 128, 64, 64, c.site.name)}</div>` +
      `<div class="col-main"><div class="col-name">${name}${c.lvl >= 1 && typeof lvlTicks === 'function' ? lvlTicks(c.lvl) : ''}${c.held ? `<span class="col-chip gold">${icon('award', 12)}${esc(W.richer)}</span>` : ''}</div><div class="col-kind">${esc(c.site.kind || W.one)}</div>${state}</div>` +
      (c.site.history ? `<p class="col-hist">${esc(c.site.history)}</p>` : '') +
      `<div class="col-acts">${actions.join('')}</div></div>`;
  }

  function siteHtml(s, v) {
    if (s.held) return heldHtml(s, v);
    const W = v.words, can = s.can, locked = !s.open;
    const meta = `${icon('clock', 12)}${Fmt.dur(s.ms)} ${M()} ${icon('credits', 12)}${money(s.cost + s.bill.money)} ${M()} ${icon('people', 12)}${Fmt.n(s.settlers)} ${esc(W.settlers)}`;
    return `<div class="col-site${locked ? ' locked' : ''}"><div class="col-art">${pic(s.site.region, 128, 52, 52, s.site.name)}</div>` +
      `<div class="col-main"><div class="col-name">${esc(s.site.name)}</div><div class="col-kind">${esc(s.site.kind || W.site)}</div>` +
      `<div class="col-line">${meta}</div><div class="col-line">${icon(s.good, 12)}<span>${esc(W.tribute)}: ${esc(goodName(s.good))}</span></div>` +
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
    const v = Colonies.view(), W = v.words;
    badge(F);
    if (!v.open) {
      F.setSub(`${esc(W.title)} ${M()} station level ${v.need.level} and ${v.need.regions} sectors`);
      paint(F.body, lockedHtml(v), sig, 'col');
      return;
    }
    F.setSub(`${v.used} of ${v.slots} ${esc(v.slots === 1 ? W.one : W.many)} ${M()} +${Math.round(v.bonus * 100)}% income`);
    let h = '';
    if (v.colonies.length) {
      const ready = v.colonies.filter(c => c.bank >= 1 || c.goods >= 1).length;
      h += shelf(W.title, esc(`+${Math.round(v.bonus * 100)}% income`), { first: true, hue: 'var(--ice)' });
      if (ready > 1) h += `<div class="col-top"><button type="button" class="btn primary" data-col-act="collect-all">${icon('collect', 14)}<span>Collect all ${M()} ${ready}</span></button></div>`;
      for (const c of v.colonies) h += colonyHtml(c, W);
    }
    const free = Math.max(0, v.slots - v.used);
    h += shelf(W.sites, esc(`${free} free`), { first: !v.colonies.length, hue: 'var(--ice)' });
    if (v.used >= v.rules.slotLevels.length) h += `<p class="col-sum">All ${v.rules.slotLevels.length} ${esc(W.many)} founded.</p>`;
    else if (!free) h += `<p class="col-sum">Reach station level ${v.rules.slotLevels[v.used]} for another.</p>`;
    if (v.sites.some(s => s.open && s.bill.goods.some(g => g.have < g.qty))) h += `<p class="col-sum">* Goods this station lacks are bought at market price.</p>`;
    for (const s of v.sites) h += siteHtml(s, v);
    paint(F.body, h, sig, 'col');
    tickTimers(F.body);
  }

  // ---------------------------------------------------------------- actions
  const said = (res, fallback) => { if (!res || res.ok === false) { UI.toast((res && res.why) || fallback, 'warn', { chip: Colonies.words.title }); if (typeof Sound !== 'undefined' && Sound.error) Sound.error(); return false; } return true; };
  function click(e, ctx, rerender) {
    const b = e.target.closest('button[data-col-act]'); if (!b || b.disabled) return;
    const act = b.dataset.colAct, id = b.dataset.col, W = Colonies.words;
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
        Colonies.attack(s.id, show).then(r => { if (r && r.ok === false) said({ ok: false, why: r.why === 'empty' || r.why === 'army' ? `${bw('train', 'Train')} your ${bw('army', 'Army').toLowerCase()} first` : r.why === 'fighting' ? 'A battle is on' : r.why === 'view' ? 'The battle could not open' : r.why }, 'The battle could not open'); });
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
      UI.confirm(`${c.site.name}: level ${c.next.lvl}?`, `Takes ${Fmt.dur(c.next.ms)} and costs <b>${money(c.next.cost)}</b>. Tribute rises and the home station earns ${Math.round(Colonies.rules.bonusPerLevel * 100)}% more.${c.next.lvl >= 3 ? ` At level 3 it adds a storehouse: +${Math.round(Colonies.rules.storePerTop * 100)}% storage at home.` : ''}`, () => { said(Colonies.upgrade(id), 'Not enough credits'); UI.refresh(); }, { yes: `Level ${c.next.lvl} ${M()} ${Fmt.n(c.next.cost)} cr`, tag: W.title });
    } else if (act === 'skip' && c) {
      UI.confirm('Finish now?', `<b>${esc(c.site.name)}</b> for <b class="c-am">${c.skipAM} AM</b>.`, () => { said(Colonies.skip(id), 'Not enough Antimatter'); UI.refresh(); }, { kind: 'store', yes: `Skip ${M()} ${c.skipAM} AM`, am: true, tag: 'Antimatter' });
    } else if (act === 'decide' && c && c.event) decide(c);
    if (rerender) rerender();
  }
  function decide(c) {
    const E = c.event, W = Colonies.words, fill = t => String(t || '').replace(/\{colony\}/g, c.site.name);
    const go = yes => { const r = Colonies.decide(c.id, yes); if (said(r, 'Not enough credits')) { if (r.money) UI.toast(`+${Fmt.n(r.money)} credits`, 'good', { chip: W.title }); } UI.refresh(); };
    Overlays.modal({ kind: 'event', tag: `${W.title} ${M()} ${c.site.name}`, title: fill(E.title || 'A decision'), html: esc(fill(E.text || '')),
      actions: [{ label: fill(E.yes || 'Yes'), primary: true, fn: () => go(true) }, { label: fill(E.no || 'No'), fn: () => go(false) }], dismissible: true });
  }

  // ---------------------------------------------------------------- the panel on the Colonies tab, from anywhere
  function show() {
    if (typeof UI === 'undefined') return;
    UI.openPanel('expeditions');
    setTimeout(() => { if (UI._inst && UI._inst.setTab) UI._inst.setTab('colonies'); }, 0);
  }

  // ---------------------------------------------------------------- notices: colonies opening, settlers landing, levels, decisions
  const ready = () => typeof UI !== 'undefined' && UI.started && !(typeof Tutorial !== 'undefined' && Tutorial && Tutorial.active);
  function later(fn, tries = 0) { if (ready()) fn(); else if (tries < 120) setTimeout(() => later(fn, tries + 1), 1000); }
  if (typeof Sim !== 'undefined') Sim.on('colony', d => {
    if (!on() || !d) return;
    const W = Colonies.words, site = d.site ? Colonies.site(d.site) : null, name = site ? site.name : '';
    if (d.kind === 'open') later(() => {
      Overlays.celebrate('unlock', { kicker: 'New', title: W.openTitle, sub: W.openText, hue: 'ice' });
      UI.toast(W.openText, 'info', { icon: 'planet', chip: W.title, ms: 15000, action: { label: 'Show me', fn: show } });
    });
    else if (d.kind === 'arrived' && site && d.at != null && Date.now() - d.at > 10 * 60e3) later(() => UI.toast(`${W.arrived}: ${name}`, 'good', { icon: 'expeditions', chip: W.title, action: { label: 'Open', fn: show } }));   // landed while away: one line each
    else if (d.kind === 'arrived' && site) later(() => {
      const img = typeof Art !== 'undefined' && Art.url ? Art.url('sectors', site.region, 192) : null;
      Overlays.celebrate('unlock', { kicker: W.arrived, title: name, sub: site.history || '', hue: 'ice', img, imgAlt: name });
    });
    else if (d.kind === 'level' && site && d.lvl >= 1) later(() => UI.toast(`${name}: level ${d.lvl}`, 'good', { icon: 'upgrade', chip: W.title, action: { label: 'Open', fn: show } }));
    else if (d.kind === 'event' && site) later(() => { const E = (COLONIES.events || {})[d.event] || {}; UI.toast(`${name}: ${String(E.title || 'A decision').replace(/\{colony\}/g, name)}`, 'gold', { icon: 'warn', chip: W.title, ms: 8000, action: { label: 'Open', fn: show } }); });
    else if (d.kind === 'supplied' && site) later(() => UI.toast(`${name}: ${W.thriving}`, 'good', { icon: 'check', chip: W.title }));
  });

  return { tabs, badge, render, click, show };
})();
