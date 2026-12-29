// ============================================================
// BUILD THE AGES / PORT SOLACE — ui/fort-editor.js: the fort editor (BATTLES.md section 21).
// The player's fort in the fight screen's own scene (ui/battle-view.js, mode 'edit'): the same ground, building pictures
// and textured walls a raider will see, with a build bar of fort pieces only, a card for the piece tapped, the guided
// first setup, the strength meter, Auto-arrange, a recommended layout, and a test attack by the real battle core.
// Every rule is fort.js's (global Fort); this file only shows and asks. Never loaded with the page: Fort.open() fetches it
// (after ui/battle-view.js) the first time the fort is opened. Phone first: targets at least 44 px, text at least 12 px;
// pinch, pan and zoom stay inside the canvas.
// Exports (global): FortEditor
// ============================================================
'use strict';

const FortEditor = (() => {
  const E = { view: null, placing: null, sel: null, moving: false, prop: null, results: null, more: false, busy: '', toastT: 0 };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const nf = n => (typeof Fmt !== 'undefined' && Fmt && typeof Fmt.n === 'function' ? Fmt.n(n) : Math.round(n).toLocaleString('en-US'));
  const BW = (k, d) => (typeof Battle !== 'undefined' && Battle.word ? Battle.word(k, d) : d);
  const phone = () => matchMedia('(max-width: 760px), ((pointer: coarse) and (max-width: 1023px))').matches;
  const tap = () => (phone() ? 'Tap' : 'Click');
  const STAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.8l2.75 5.75 6.3.85-4.6 4.4 1.15 6.25L12 17.05 6.4 20.05l1.15-6.25-4.6-4.4 6.3-.85z"/></svg>';
  const stars = n => `<span class="fe-stars" role="img" aria-label="${n} of 3 stars">${[1, 2, 3].map(i => `<i class="${i <= n ? 'on' : ''}">${STAR}</i>`).join('')}</span>`;
  const coin = n => `<span class="fe-coin"><b class="num">${nf(n)}</b></span>`;
  const ORDER = ['keep', 'barracks', 'wall', 'gate', 'tower', 'artillery', 'guard', 'trap', 'watch', 'store'];
  const ARMY_NAME = { mixed: 'A mixed army', assault: 'Shields and riders', strike: 'A cavalry strike' };
  const sound = k => { try { if (typeof Sound !== 'undefined' && Sound && typeof Sound[k] === 'function') Sound[k](); } catch (e) { /* quiet */ } };

  // ---------------------------------------------------------------- pictures
  // a fort building wears its module picture (or the world's choice, BATTLE.fort.pictures); a piece its battle picture or
  // the drawn stand-in (BattleTown.cardUrl); a gate a small drawing
  const GATE_SVG = '<svg viewBox="0 0 48 48" class="fe-gate" aria-hidden="true"><path d="M6 42V16l6-6h4v32M42 42V16l-6-6h-4v32M16 18h16M12 42h24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linejoin="round" stroke-linecap="round"/><path d="M19 42V27a5 5 0 0110 0v15" fill="none" stroke="currentColor" stroke-width="3.2"/></svg>';
  // a gate's card: the gateway the fort draws (both posts and the lintel, BattlePieces.gate), in the world's wall look
  const gateCards = new Map();
  function gateUrl(lvl) {
    const v = E.view, n = Math.max(1, Math.min(3, lvl | 0 || 1)), k = n + ':' + (v ? v.wallVer | 0 : 'x'); let u = gateCards.get(k);
    if (u == null) { try { const a = v && v.wallArgs ? v.wallArgs(n) : { lvl: n, scale: 3 }; u = BattlePieces.gateCard(a, 160).toDataURL(); } catch (e) { u = ''; } if (u) gateCards.set(k, u); }
    return u || '';
  }
  // a wall's card: a short run as the fort draws it, in the world's one wall look (BATTLES.md 25)
  const wallCards = new Map();
  function wallUrl(lvl) {
    const v = E.view, n = Math.max(1, Math.min(3, lvl | 0 || 1)), k = n + ':' + (v ? v.wallVer | 0 : 'x'); let u = wallCards.get(k);
    if (u == null) { try { const a = v && v.wallArgs ? v.wallArgs(n) : { lvl: n, scale: 3 }; u = BattlePieces.wallCard(a, 160).toDataURL(); } catch (e) { u = ''; } if (u) wallCards.set(k, u); }
    return u || '';
  }
  function picUrl(id, lvl) {
    if (id === 'gate') return typeof BattlePieces !== 'undefined' && BattlePieces.gateCard ? gateUrl(lvl) : '';
    if (id === 'wall' && typeof BattlePieces !== 'undefined' && BattlePieces.wallCard && E.view) { const u = wallUrl(lvl); if (u) return u; }
    if (Fort.CORE[id]) { const pic = Fort.pictureOf(id); try { if (typeof Art !== 'undefined' && Art.has('modules', pic)) return Art.url('modules', pic, 64) || ''; } catch (e) { /* none */ } return ''; }
    try { if (typeof Art !== 'undefined' && Art.has('battle', id + '@' + (lvl || 1))) return Art.url('battle', id + '@' + (lvl || 1), 64) || ''; } catch (e) { /* the stand-in */ }
    try { return typeof BattleTown !== 'undefined' && BattleTown.cardUrl ? BattleTown.cardUrl(id, lvl || 1) : ''; } catch (e) { return ''; }
  }
  const pic = (id, lvl, size) => { const u = picUrl(id, lvl); return `<span class="fe-pic" style="--s:${size || 44}px">${u ? `<img alt="" src="${esc(u)}" draggable="false">` : id === 'gate' ? GATE_SVG : `<i class="fe-dot"></i>`}</span>`; };

  // ---------------------------------------------------------------- opening and closing
  function open(o) {
    if (typeof BattleView === 'undefined' || typeof Fort === 'undefined' || !Fort.on) return false;
    E.placing = null; E.sel = null; E.moving = false; E.prop = null; E.results = null; E.more = false; E.busy = '';
    const ok = BattleView.open({ mode: 'edit', base: Fort.display(), world: typeof BATTLE !== 'undefined' ? BATTLE : {}, title: Fort.word(), kicker: 'Your battle base', subtitle: subLine(),
      onReady(v) { E.view = v; build(); if (o && o.sel && Fort.at(o.sel.r, o.sel.c)) E.sel = o.sel; if (o && o.pick) startPlacing(o.pick); if (o && o.test) runTest(); refresh(); barHome(); },
      onTap: cellTap,
      onEscape() { if (E.prop || E.results || E.sel || E.placing || E.more) { reset(); refresh(); return true; } return false; },
      onClose() { E.view = null; clearTimeout(E.toastT); if (typeof o.onClose === 'function') o.onClose(); } });
    if (ok) listen();
    return ok;
  }
  let listening = false;
  function listen() {
    if (listening) return; listening = true;
    Sim.on('battle', d => {
      if (!E.view || !d) return;
      if (d.kind === 'fort' && d.what === 'reward') say(d.local ? `${Fort.word()} built: a shield for ${d.shieldHours} hours and ${nf(d.money)} added` : `${Fort.word()} built: a shield for ${d.shieldHours} hours, and your reward is on its way`, 'good', 6000);
      if (d.kind === 'fort' && d.what === 'strength') paintTop();
    });
  }
  const subLine = () => { const L = Fort.level(), n = Fort.side(); return `Level ${L} ${'·'} ${n} × ${n}`; };
  function reset() { E.placing = null; E.sel = null; E.moving = false; E.prop = null; E.results = null; E.more = false; }

  // ---------------------------------------------------------------- the page: the strength and guide on top, the bar below
  function build() {
    const v = E.view; if (!v || !v.el) return;
    v.el.edit.innerHTML = `<div class="fe-panel" aria-live="polite"></div><div class="fe-bar" role="list" data-scroll-x></div>`;
    v.el.editTop.innerHTML = `<div class="fe-top"></div>`;
    v.el.edit.addEventListener('click', onClick); v.el.editTop.addEventListener('click', onClick);
  }
  function refresh() {
    const v = E.view; if (!v || !v.el) return;
    paintTop(); paintPanel(); paintBar(); paintMarks();
    const sub = v.root.querySelector('.bv-sub'); if (sub) sub.textContent = subLine();
    v.measure();
  }
  // the build bar back at its start, the first card whole (on opening, and once a layout is taken or put away)
  function barHome() { const b = E.view && E.view.el.edit.querySelector('.fe-bar'); if (b) b.scrollLeft = 0; }
  function redraw() { if (E.view) E.view.setBase(E.prop ? proposedBase() : Fort.display()); refresh(); }

  function meterHtml() {
    const s = Fort.strength(), w = s.none ? 'none' : s.word, label = s.none ? `No ${Fort.nameOf('keep').toLowerCase()} yet` : s.word === 'strong' ? 'Strong' : s.word === 'fair' ? 'Fair' : 'Weak';
    return `<button type="button" class="fe-meter" data-fe="test" data-w="${w}" aria-label="Strength ${s.none ? 0 : s.score} of 100: ${label}. Test attack">` +
      `<span class="fe-meter-l"><b>Strength</b><span class="fe-meter-w">${label}${s.ready || s.none ? '' : '…'}</span></span>` +
      `<span class="fe-meter-bar"><i style="width:${s.none ? 0 : Math.max(4, s.score)}%"></i></span>` +
      `<span class="fe-meter-n num">${s.none ? '–' : s.score}</span>` +
      (s.none ? '' : `<span class="fe-meter-s">${stars(s.stars)}</span>`) + `</button>`;
  }
  function guideHtml(g) {
    const step = (n, done, text) => `<li class="${done ? 'done' : g.step === n ? 'now' : ''}"><i>${done ? '✓' : n}</i><span>${text}</span></li>`;
    const keep = esc(Fort.nameOf('keep')), wall = esc(Fort.nameOf('wall')), tower = esc(Fort.nameOf('tower'));
    const go = g.step === 1 ? `Raise the ${keep}` : g.step === 2 ? `Lay the ${wall}` : g.step === 3 ? (g.towersAllowed ? `Place a ${tower}` : '') : '';
    return `<div class="fe-guide"><div class="fe-guide-h"><b>Build your ${esc(Fort.word().toLowerCase())}</b><span class="num">${Math.min(3, g.step)} of 3</span><button type="button" class="fe-link" data-fe="guide-skip">Skip</button></div>` +
      `<ol>${step(1, g.keep, `Raise the <b>${keep}</b> in the middle`)}${step(2, g.closed, `Close a ring of <b>${wall}</b> round it`)}${step(3, g.tower, `Place a <b>${tower}</b>`)}</ol>` +
      `<p class="fe-guide-r">Done: a shield for ${Fort.FORT_PAY.setupShieldHours} hours and an hour of income.</p>` +
      (go ? `<button type="button" class="bv-btn bv-primary fe-wide" data-fe="guide-go">${go}</button>` : '') + `</div>`;
  }
  function paintTop() {
    const v = E.view; if (!v || !v.el) return;
    const top = v.el.editTop.querySelector('.fe-top'); if (!top) return;
    const g = Fort.guide(), show = g && !g.done && !E.prop && !E.results;
    const h = meterHtml() + (show ? guideHtml(g) : '');
    if (top._h !== h) { top._h = h; top.innerHTML = h; v.measure(); }
  }

  // ---------------------------------------------------------------- the bottom panel: what is going on now
  function paintPanel() {
    const v = E.view; if (!v) return;
    const el = v.el.edit.querySelector('.fe-panel'); if (!el) return;
    let h = '', kind = 'acts';
    if (E.busy) { kind = 'busy'; h = `<div class="fe-busy"><i class="fe-spin" aria-hidden="true"></i><span>${esc(E.busy)}</span></div>`; }
    else if (E.results) { kind = 'test'; h = resultsHtml(E.results); }
    else if (E.prop) { kind = 'prop'; h = proposalHtml(E.prop); }
    else if (E.sel && Fort.at(E.sel.r, E.sel.c)) { kind = 'sel'; h = selHtml(E.sel); }
    else if (E.placing) { kind = 'place'; h = placingHtml(E.placing); }
    else if (E.more) { kind = 'more'; h = moreHtml(); }
    else h = actsHtml();
    if (el._h !== h) { el._h = h; el.innerHTML = h; el.dataset.kind = kind; }
  }
  function actsHtml() {
    return `<div class="fe-acts"><button type="button" class="bv-btn" data-fe="arrange" aria-label="Auto-arrange"><span>Arrange</span></button>` +
      `<button type="button" class="bv-btn" data-fe="recommend"><span>Best layout</span></button>` +
      `<button type="button" class="bv-btn bv-primary" data-fe="test"><span>Test attack</span></button>` +
      `<button type="button" class="bv-btn bv-ghost" data-fe="more" aria-label="More: expand or turn the ${esc(Fort.word().toLowerCase())}"><span>More</span></button></div>`;
  }
  function placingHtml(id) {
    const n = Fort.counts()[id], lim = Fort.limit(id), free = Fort.spareOf(id), price = Fort.cost(id, 1);
    const hint = id === 'gate' ? `${tap()} a length of ${esc(Fort.nameOf('wall').toLowerCase())} to open it, or an empty square` : `${tap()} a lit square`;
    return `<div class="fe-mode">${pic(id, 1, 40)}<div class="fe-mode-m"><b>${esc(Fort.nameOf(id))} <small class="num">${n} / ${lim}</small></b><span>${hint} ${'·'} ${free ? `${free} free to place` : price ? `${nf(price)} each` : 'free'}</span></div>` +
      `<button type="button" class="bv-btn" data-fe="done">Done</button></div>`;
  }
  // Look inside (ui/interiors.js): a fort building shows the rooms of the town building it wears, a tower and a guard post
  // the guards' own. Walls, gates, traps and engines have no rooms, and their card says so.
  function lookOf(d) {
    if (typeof Interiors === 'undefined') return null;
    const a = { id: 'fort_' + d.id, like: Fort.CORE[d.id] ? Fort.pictureOf(d.id) : d.id === 'tower' || d.id === 'guard' ? 'security' : '', name: Fort.nameOf(d.id) };
    return a.like && Interiors.button(a, d.lvl || 1) ? { room: Interiors.roomOf(a), lvl: d.lvl || 1, name: a.name } : null;
  }
  const SOLID = { wall: 1, gate: 1, trap: 1, artillery: 1 };
  function selHtml(sel) {
    const d = Fort.at(sel.r, sel.c), u = Fort.upgradeInfo(sel.r, sel.c), money = Sim.state ? Sim.state.credits : 0, permanent = d.id === 'keep' || d.id === 'barracks';
    const extra = d.id === 'barracks' ? ` +${Fort.armySpace()} army room.` : SOLID[d.id] ? ' It has no rooms inside.' : '';
    const upBit = d.id === 'gate' ? '' : u.max ? `<span class="fe-cant">Top level</span>` : u.locked ? `<span class="fe-cant">Level ${u.next} at ${u.by === 'town' ? 'town' : esc(Fort.word().toLowerCase())} level ${u.need}</span>`
      : `<button type="button" class="bv-btn${money >= u.money ? ' bv-primary' : ''}" data-fe="up"${money >= u.money ? '' : ' aria-disabled="true"'}><span>Upgrade</span>${coin(u.money)}</button>`;
    return `<div class="fe-sel"><div class="fe-sel-top">${pic(d.id, d.lvl, 48)}<div class="fe-mode-m"><b>${esc(Fort.nameOf(d.id))}${d.id === 'gate' ? '' : ` <small>Lv ${d.lvl}</small>`}</b><span>${E.moving ? `${tap()} a lit square to move it there. Moving is free.` : esc(Fort.textOf(d.id) || pieceText(d.id)) + extra}</span></div>` +
      `<button type="button" class="bv-btn bv-x fe-x" data-fe="done" aria-label="Done">×</button></div>` +
      `<div class="fe-sel-acts">${upBit}${lookOf(d) ? '<button type="button" class="bv-btn" data-fe="look"><span>Look inside</span></button>' : ''}<button type="button" class="bv-btn${E.moving ? ' bv-primary' : ''}" data-fe="move">${E.moving ? 'Moving' : 'Move'}</button>` +
      (permanent ? '' : `<button type="button" class="bv-btn bv-danger" data-fe="remove"><span>${d.id === 'gate' ? 'Close it' : 'Remove'}</span>${d.id === 'gate' ? '' : coin(Fort.refundOf(d))}</button>`) + `</div></div>`;
  }
  const PIECE_TEXT = { wall: 'Blocks the way in. Wall breakers bring it down fast.', tower: 'Shoots one raider at a time, and hits hard.', artillery: 'Throws shot that hurts a whole group. It cannot hit anyone close to it.', trap: 'Hidden until a raider steps near; hurts all round it, once.', guard: 'Sends out defenders when raiders come near.' };
  const pieceText = id => PIECE_TEXT[id] || '';
  function proposalHtml(p) {
    if (p.same) return `<div class="fe-mode"><div class="fe-mode-m"><b>Nothing to change</b><span>${p.kind === 'arrange' ? 'Everything you can place stands already, or the purse does not reach another piece.' : 'Your fort already stands as the best layout would put it.'}</span></div><button type="button" class="bv-btn bv-primary" data-fe="prop-no">OK</button></div>`;
    const money = Sim.state ? Sim.state.credits : 0;
    const bits = [p.adds ? `<span><i class="fe-key new"></i>${p.adds} new</span>` : '', p.moves ? `<span><i class="fe-key moved"></i>${p.moves} moved, free</span>` : '', p.score != null ? `<span>strength ${p.score}</span>` : ''].filter(Boolean).join('');
    return `<div class="fe-mode"><div class="fe-mode-m"><b>${p.kind === 'recommended' ? 'Best layout' : 'Proposed layout'}</b><span class="fe-bits">${bits}${p.cost > money ? '<span class="fe-warn">not enough money for all</span>' : ''}</span></div>` +
      `<div class="fe-two"><button type="button" class="bv-btn bv-primary" data-fe="prop-yes"><span>Accept</span>${p.cost ? coin(p.cost) : ''}</button><button type="button" class="bv-btn bv-ghost" data-fe="prop-no">Cancel</button></div></div>`;
  }
  function moreHtml() {
    const x = Fort.expandInfo(), money = Sim.state ? Sim.state.credits : 0, w = esc(Fort.word());
    const exp = x.max ? `<span class="fe-cant">${w} at its largest</span>` : x.locked ? `<span class="fe-cant">Level ${x.next} at town level ${x.locked}</span>`
      : `<button type="button" class="bv-btn${money >= x.money ? ' bv-primary' : ''}" data-fe="expand"${money >= x.money ? '' : ' aria-disabled="true"'}><span>Expand to ${x.size} × ${x.size}</span>${coin(x.money)}</button>`;
    return `<div class="fe-sel"><div class="fe-sel-top"><div class="fe-mode-m"><b>${w} level ${Fort.level()}</b><span>A larger ${w.toLowerCase()} holds more storehouses, watch posts and gates. What stands moves out with the middle.</span></div><button type="button" class="bv-btn bv-x fe-x" data-fe="done" aria-label="Done">×</button></div>` +
      `<div class="fe-sel-acts">${exp}<button type="button" class="bv-btn" data-fe="turn">Turn a quarter</button></div></div>`;
  }
  function resultsHtml(t) {
    if (!t.runs) return `<div class="fe-mode"><div class="fe-mode-m"><b>Nothing to attack yet</b><span>Raise the ${esc(Fort.nameOf('keep'))} first.</span></div><button type="button" class="bv-btn" data-fe="test-close">OK</button></div>`;
    const worst = t.runs.slice().sort((a, b) => b.stars - a.stars || b.pct - a.pct)[0];
    const line = t.stars === 0 ? `Your ${esc(Fort.word().toLowerCase())} held against all three raids.` : `A raider of your level would win ${t.stars} star${t.stars === 1 ? '' : 's'}.`;
    return `<div class="fe-test"><div class="fe-test-h"><b>Test attack</b><span class="num">Strength ${t.score}</span></div><p>${line}</p>` +
      `<ul>${t.runs.map(r => `<li><span>${esc(ARMY_NAME[r.name] || r.name)}</span>${stars(r.stars)}<b class="num">${r.pct}%</b></li>`).join('')}</ul>` +
      `<div class="fe-two"><button type="button" class="bv-btn bv-primary" data-fe="test-watch" data-run="${t.runs.indexOf(worst)}"><span>Watch the best raid</span></button><button type="button" class="bv-btn bv-ghost" data-fe="test-close">Close</button></div></div>`;
  }

  // ---------------------------------------------------------------- the build bar: fort pieces only
  function paintBar() {
    const v = E.view; if (!v) return;
    const el = v.el.edit.querySelector('.fe-bar'); if (!el) return;
    const c = Fort.counts(), money = Sim.state ? Sim.state.credits : 0;
    const h = ORDER.map(id => {
      const lim = Fort.limit(id), n = c[id], free = Fort.spareOf(id), price = Fort.cost(id, 1), full = n >= lim, poor = !free && !full && money < price;
      const lock = lim < 1 ? (Fort.PIECES.includes(id) ? 'Town level ' + (BattleCore.rules.defCount[id].findIndex(x => x > 0) + 1) : `${Fort.word()} level ` + (Fort.LIMITS[id].findIndex(x => x > 0) + 1)) : '';
      const tag = lock ? `<span class="fe-c-lock">${esc(lock)}</span>` : full ? `<span class="fe-c-full">All placed</span>` : free ? `<span class="fe-c-free">${free} free</span>` : price ? coin(price) : `<span class="fe-c-free">Free</span>`;
      return `<button type="button" class="fe-card${E.placing === id ? ' on' : ''}${lock ? ' locked' : full ? ' full' : poor ? ' poor' : ''}" role="listitem" data-fe="pick" data-id="${id}" aria-pressed="${E.placing === id}" aria-label="${esc(Fort.nameOf(id))}: ${lock ? esc(lock) : `${n} of ${lim}`}">` +
        `${pic(id, 1, 40)}<span class="fe-c-n">${esc(Fort.nameOf(id))}</span><span class="fe-c-k num">${lock ? '' : `${n}/${lim}`}</span>${tag}</button>`;
    }).join('');
    if (el._h !== h) { const x = el.scrollLeft; el._h = h; el.innerHTML = h; el.scrollLeft = x; }
  }

  // ---------------------------------------------------------------- the marks on the ground
  function paintMarks() {
    const v = E.view; if (!v || !v.setMarks) return;
    const n = Fort.side(), cells = [];
    let ring = null, sel = null;
    if (E.prop) {
      for (const d of E.prop.layout) if (d.r >= 0 && (d.state === 'new' || d.state === 'moved')) cells.push({ r: d.r, c: d.c, kind: d.state });
    } else if (E.placing) {
      for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) { const here = Fort.at(r, c); if (!here || (E.placing === 'gate' && here.id === 'wall')) { if (Fort.canPlace(E.placing, r, c).ok) cells.push({ r, c, kind: 'ok' }); } }
    } else if (E.sel && E.moving) {
      for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (!Fort.at(r, c)) cells.push({ r, c, kind: 'ok' });
    }
    for (const d of Fort.items()) if (d.id === 'gate' && !E.prop) cells.push({ r: d.r, c: d.c, kind: 'gate' });
    if (E.sel && Fort.at(E.sel.r, E.sel.c)) { sel = E.sel; const R = Fort.reach(Fort.at(E.sel.r, E.sel.c).id); if (R) ring = Object.assign({ r: E.sel.r, c: E.sel.c }, R); }
    else if (E.placing && E.last && E.last.id === E.placing) { const R = Fort.reach(E.placing); if (R) ring = Object.assign({ r: E.last.r, c: E.last.c }, R); }
    v.setMarks({ cells, sel, ring });
  }
  // the proposal, drawn as if built (the editor's scene shows it; nothing is changed until Accept)
  function proposedBase() {
    const n = Fort.side(), b = { rows: n, cols: n, level: Fort.townLevel(), fort: 1, buildings: [], def: [] };
    for (const d of E.prop.layout) { if (d.r < 0) continue; if (Fort.CORE[d.id]) b.buildings.push({ id: Fort.CORE[d.id], r: d.r, c: d.c, lvl: d.lvl }); else if (Fort.PIECES.includes(d.id)) b.def.push({ id: d.id, r: d.r, c: d.c, lvl: d.lvl }); }
    return b;
  }

  // ---------------------------------------------------------------- what the hands do
  function startPlacing(id) { reset(); E.placing = id; E.last = null; }
  const WHY = { taken: 'Something stands there', off: 'Outside the fort', count: 'All of those are placed. Upgrade them instead', level: 'Not at this level yet', money: 'Not enough money', none: 'Nothing there', permanent: 'That stays: move or upgrade it', max: 'Top level', town: 'Needs a higher town level', fort: 'Expand the fort first', stale: 'The fort has changed' };
  const why = r => (r && r.why === 'money' && r.need ? `Need ${nf(r.need)} more` : WHY[r && r.why] || 'That cannot be done');
  function cellTap(cell) {
    if (!E.view || E.busy) return;
    if (E.prop || E.results || E.more) return;                 // a proposal or the results wait for their buttons
    if (!cell) { if (E.sel && !E.moving) { E.sel = null; refresh(); } return; }
    const here = Fort.at(cell.r, cell.c);
    if (E.moving && E.sel) {
      const r = Fort.move(E.sel.r, E.sel.c, cell.r, cell.c);
      if (r.ok) { E.sel = { r: cell.r, c: cell.c }; E.moving = false; sound('click'); redraw(); } else { say(why(r), 'warn'); sound('error'); }
      return;
    }
    if (E.placing && (!here || (E.placing === 'gate' && here.id === 'wall'))) {
      const id = E.placing, guided = !!Fort.guide(), r = Fort.place(id, cell.r, cell.c);
      if (r.ok) {
        sound('click'); E.last = { r: cell.r, c: cell.c, id };
        if (Fort.counts()[id] >= Fort.limit(id) || (!Fort.spareOf(id) && (Sim.state ? Sim.state.credits : 0) < Fort.cost(id, 1))) E.placing = null;
        if (id === 'keep') { E.placing = null; const g = Fort.guide(); if (g && g.step === 2) { E.placing = 'wall'; say(`Now close a ring of ${Fort.nameOf('wall').toLowerCase()} round the ${Fort.nameOf('keep').toLowerCase()}`, 'good', 4500); } }
        else { const g = Fort.guide(); if (g && g.step === 3 && id === 'wall') { E.placing = Fort.limit('tower') ? 'tower' : null; say(`Closed. Now place a ${Fort.nameOf('tower').toLowerCase()}`, 'good', 4000); } else if (guided && !g) E.placing = null; }   // the setup is done: hands free, the reward is said
        redraw();
      } else { say(why(r), 'warn'); sound('error'); if (r.why === 'count' || r.why === 'money') { E.placing = null; refresh(); } }
      return;
    }
    if (here) { E.placing = null; E.sel = { r: cell.r, c: cell.c }; E.moving = false; sound('click'); refresh(); return; }
    E.sel = null; refresh();
  }
  async function onClick(e) {
    const b = e.target.closest('[data-fe]'); if (!b || !E.view) return;
    if (b.getAttribute('aria-disabled') === 'true') { sound('error'); const act = b.dataset.fe; say(act === 'up' || act === 'expand' ? 'Not enough money' : 'Not now', 'warn'); return; }
    const a = b.dataset.fe;
    if (a === 'pick') {
      const id = b.dataset.id, lim = Fort.limit(id);
      if (lim < 1) { say(`${Fort.nameOf(id)}: not at this level yet`, 'warn'); sound('error'); return; }
      if (Fort.counts()[id] >= lim) { say(`All ${lim} placed. ${tap()} one in the ${Fort.word().toLowerCase()} to upgrade it`, 'warn'); return; }
      if (E.placing === id) E.placing = null; else startPlacing(id);
      sound('click'); refresh(); return;
    }
    if (a === 'done') { reset(); refresh(); return; }
    if (a === 'guide-skip') { Fort.guideSkip(); refresh(); return; }
    if (a === 'guide-go') { const g = Fort.guide(); if (!g) return; startPlacing(g.step === 1 ? 'keep' : g.step === 2 ? 'wall' : 'tower'); refresh(); return; }
    if (a === 'up' && E.sel) { const r = Fort.upgrade(E.sel.r, E.sel.c); if (r.ok) { sound('click'); say(`${Fort.nameOf(Fort.at(E.sel.r, E.sel.c).id)} is now level ${r.lvl}`, 'good', 2500); } else say(why(r), 'warn'); redraw(); return; }
    if (a === 'look' && E.sel) {                               // the rooms take the sheet this page stands on: the fort comes back, the same piece in hand, when they close
      const sel = E.sel, L = lookOf(Fort.at(sel.r, sel.c)); if (!L) return;
      E.view.close(); setTimeout(() => { if (!Interiors.open(L.room, L.lvl, L.name, () => setTimeout(() => Fort.open({ sel }), 80))) Fort.open({ sel }); }, 80);   // the rooms could not open (a notice holds the sheet): the fort comes back
      return;
    }
    if (a === 'move' && E.sel) { E.moving = !E.moving; refresh(); return; }
    if (a === 'remove' && E.sel) { const r = Fort.remove(E.sel.r, E.sel.c); if (r.ok) { sound('click'); E.sel = null; E.moving = false; } else say(why(r), 'warn'); redraw(); return; }
    if (a === 'more') { reset(); E.more = true; refresh(); return; }
    if (a === 'expand') { const r = Fort.expand(); if (r.ok) { sound('click'); E.more = false; say(`${Fort.word()} level ${r.lvl}: ${Fort.side()} × ${Fort.side()}`, 'good', 3000); } else say(why(r), 'warn'); redraw(); return; }
    if (a === 'turn') { Fort.turn(); sound('click'); redraw(); return; }
    if (a === 'arrange') { const p = Fort.arrange(); if (!p) return; reset(); E.prop = p; sound('click'); redraw(); return; }
    if (a === 'recommend') {
      reset(); E.busy = 'Trying layouts against three raids…'; refresh();
      await new Promise(r => setTimeout(r, 30));
      const p = await Fort.recommend({ onStep: (i, n) => { E.busy = `Trying layout ${i} of ${n} against the raids…`; paintPanel(); } });
      E.busy = ''; if (!E.view) return;
      E.prop = p; redraw(); return;
    }
    if (a === 'prop-no') { E.prop = null; redraw(); barHome(); return; }
    if (a === 'prop-yes' && E.prop) {
      const r = Fort.apply(E.prop);
      if (!r.ok) { say(why(r), 'warn'); E.prop = null; redraw(); return; }
      E.prop = null; sound('click');
      say([r.placed ? `${r.placed} placed` : '', r.moved ? `${r.moved} moved` : '', r.short ? `${r.short} left out: not enough money` : ''].filter(Boolean).join(' · ') || 'Nothing changed', r.short ? 'warn' : 'good', 3500);
      redraw(); barHome(); if (E.view && E.view.recentre) E.view.recentre();   // framed again on the fort as it now stands
      return;
    }
    if (a === 'test') { runTest(); return; }
    if (a === 'test-close') { E.results = null; redraw(); return; }
    if (a === 'test-watch' && E.results && E.results.runs) {
      const run = E.results.runs[Number(b.dataset.run) || 0];
      Fort.watch(run, { onClose: () => setTimeout(() => Fort.open({}), 80) });
      return;
    }
  }
  async function runTest() {
    reset(); E.busy = 'Three raids on your ' + Fort.word().toLowerCase() + ' are under way…'; refresh();
    await new Promise(r => setTimeout(r, 40));
    let t = null; try { t = Fort.test(); } catch (e) { t = null; }
    E.busy = ''; if (!E.view) return;
    E.results = t || { runs: null };
    sound('click'); refresh();
  }
  function say(text, kind, ms) {
    const v = E.view; if (!v || !v.el || !v.el.hint) return;
    const h = v.el.hint; clearTimeout(E.toastT);
    h.textContent = text || ''; h.dataset.kind = kind || ''; h.classList.toggle('on', !!text);
    if (text) E.toastT = setTimeout(() => h.classList.remove('on'), ms || 2400);
  }

  return { open, get state() { return E; }, refresh, cellTap, runTest };
})();
if (typeof window !== 'undefined') window.FortEditor = FortEditor;
