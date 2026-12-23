// ============================================================
// BUILD THE AGES — specialty.js: the sector specialties (SPECIALTY.md; design in bta-trees/specialties/DESIGN.md, part 1).
// The same file runs in the seven worlds (platform/play/js) and, copied by hand, in Port Solace (waystation/play/js).
//
// Every sector (region) a town owns has works of its own: Port Solace's Kessler Belt a mining operation, Rome's Hispania
// silver mines, and so on. Each specialty has up to five parts, built and levelled 1 to 3 like the resort's attractions
// (money and goods, a timer skippable with Antimatter, one build at a time per specialty). Standing parts fill a bank that
// holds 8 hours: a share of the town's bank income (the largest seen, as tourism.js reckons it, never added to that income,
// so nothing compounds) in proportion to the levels built, plus the sector's product (goods into stock when collected).
// One free "tend" tap puts the works in good order for 24 hours: +25%. After that they run at 100%. Nothing ever drops
// below 100%, nothing breaks, nothing is lost, no timer nags. Offline the bank is reckoned from two timestamps.
//
// The eighth sector's specialty is the resort (kind 'resort'): tourism.js runs it; this file only points at it.
//
// When it shows (ladder.js, LADDER.md): the ladder's step "specialties" (three sectors owned, after colonies, never in a
// first session) shows the system with its one short card; that session the specialty of the sector the player is in
// (or the third sector's) becomes known. After that one more becomes known per quiet session (one in which nothing else
// was new), when the player is in that sector: one log line and a "new" dot, no card. Without the ladder (the economy
// tests) every owned sector's specialty is known.
//
// Data: SPECIALTY in data2.js { words, rules, sectors: { <sectorId>: { kind, name, text, tend, share, product: { goods },
// look, parts: [{ id, name, art, goods, text }] } } }. A game or a sector without an entry runs as before (every hook a
// no-op). Time: Meta.now(); no Math.random. Read by ui/specialty.js (the panel) and engine/specialty.js (the works on the map).
//
// Save: profile.specialty = { v, ref, known {sector: ms}, fresh {sector: 1}, knownN, list { <sector>: { parts { id: { lvl,
//       up, readyAt, totalMs } }, keep { id: part }, bank, goods { good: n }, at, tendAt, stats { built, levels, collected,
//       collects, tends } } }, keep { <sector>: ... } }. keep (both levels): what this copy of the game does not know (a newer
//       release's sector or part, or a save from one) is parked there exactly as it was, never counted, and taken back by a
//       copy that knows it, so an older tab or a rollback never destroys it.
// Exports (global): Specialty
// ============================================================
'use strict';

const Specialty = (() => {
  const D = typeof SPECIALTY !== 'undefined' && SPECIALTY && SPECIALTY.sectors && typeof SPECIALTY.sectors === 'object' ? SPECIALTY : null;
  const off = { on: false, fixup() { }, tick() { }, timers() { return []; }, badge() { return 0; }, works() { return null; }, list() { return []; }, collectAll() { return 0; }, open() { return false; }, anyOpen() { return false; } };
  if (!D) return off;

  const MIN = 60e3, HOUR = 3600e3;
  const R = Object.assign({
    bankHours: 8,                // the bank holds this many hours of income
    buildMinutes: [30, 240, 720],// level 1, 2 and 3 of a part (as the resort's attractions)
    costMul: 3,                  // level 1 costs this many times the building it looks like (its art)
    levelCostMul: [2, 5],        // level 2 and 3: this many times the level 1 cost
    goodsMul: [1, 2, 4],         // its goods at level 1, 2 and 3
    tendHours: 24,               // a tend keeps the works in good order this long
    tendBonus: 0.25,             // ... at this much more
    fullLevels: 15,              // five parts at level 3: the specialty's whole share
    minRef: 60,                  // the least town income (money a minute) the share is reckoned from
    revealStep: 'specialties',   // the ladder's step that shows the system
    first: 'kessler',            // the specialty made known with the system when the player's own sector has none
  }, D.rules || {});
  const W = Object.assign({
    title: 'Specialties', works: 'works', bank: 'Output', tend: 'Tend', tended: 'In good order', tendText: 'Tend once a day: +25% for 24 hours. Never less than 100%.',
    newLine: 'New in {sector}: {name}. Tap its works beside the station.', built: '{name} is ready', bankFull: '{name}: output is full', allFull: '{title}: output is full',
    empty: 'Build a part and the works start to earn.',
  }, D.words || {});
  const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
  const num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  const fill = (t, o) => String(t || '').replace(/\{(\w+)\}/g, (m, k) => (o[k] != null ? o[k] : m));
  // the specialties this game has: a known sector, a kind, a name and one to five parts (the resort's entry only points at Tourism)
  const SPEC = {}, ORDER = [];
  // a part's own photograph (pack id spec_<part>) takes the place of the building it borrowed; `like` keeps the price
  const ownPic = a => { const id = 'spec_' + a.id, g = typeof ARTPACK !== 'undefined' && ARTPACK && ARTPACK.groups && ARTPACK.groups.modules; return g && Array.isArray(g.ids) && g.ids.includes(id) ? Object.assign({}, a, { like: a.like || a.art, art: id }) : a; };
  const sectorIds = typeof SECTOR_ORDER !== 'undefined' && Array.isArray(SECTOR_ORDER) ? SECTOR_ORDER : Object.keys(typeof SECTORS !== 'undefined' ? SECTORS : {});
  for (const sid of sectorIds) {
    const x = D.sectors[sid]; if (!isObj(x) || typeof x.kind !== 'string' || typeof SECTORS === 'undefined' || !SECTORS[sid]) continue;
    if (x.kind === 'resort') { SPEC[sid] = { id: sid, kind: 'resort', name: x.name || '', resort: true }; ORDER.push(sid); continue; }
    const parts = (Array.isArray(x.parts) ? x.parts : []).filter(a => a && typeof a.id === 'string' && typeof a.name === 'string').slice(0, 5).map(ownPic);
    if (!parts.length || typeof x.name !== 'string') continue;
    const by = {}; for (const a of parts) by[a.id] = a;
    const share = Math.max(0, Math.min(0.2, num(x.share, 0.05)));
    const goods = {}; if (isObj(x.product) && isObj(x.product.goods)) for (const g in x.product.goods) if (typeof GOODS === 'undefined' || GOODS[g]) goods[g] = Math.max(0, num(x.product.goods[g]));
    SPEC[sid] = { id: sid, kind: x.kind, name: x.name, text: x.text || '', tend: x.tend || W.tend, share, goods, look: isObj(x.look) ? x.look : {}, parts, by, words: isObj(x.words) ? x.words : {} };
    ORDER.push(sid);
  }
  const WORKS = ORDER.filter(id => !SPEC[id].resort);
  if (!WORKS.length) return off;

  const now = () => Meta.now();
  const P = () => (Meta.profile && Meta.profile.specialty) || null;
  const emit = (kind, data) => Sim.emit('specialty', Object.assign({ kind }, data || {}));
  const Fmt0 = n => (typeof Fmt !== 'undefined' && Fmt.n ? Fmt.n(n) : String(Math.round(n)));
  const sectorName = id => (typeof SECTORS !== 'undefined' && SECTORS[id] ? SECTORS[id].name : id);

  // ---------------------------------------------------------------- the save (profile.specialty), defaults only
  const freshSpec = () => ({ parts: {}, bank: 0, goods: {}, at: 0, tendAt: 0, stats: { built: 0, levels: 0, collected: 0, collects: 0, tends: 0 } });
  function fixup(p, t) {
    t = t || Date.now();
    const S = isObj(p.specialty) ? p.specialty : (p.specialty = { v: 1, ref: 0, known: {}, fresh: {}, knownN: 0, list: {} });
    if (S.v !== 1) S.v = 1;
    S.ref = Math.max(0, num(S.ref)); S.knownN = Math.max(0, Math.floor(num(S.knownN)));
    for (const k of ['known', 'fresh', 'list', 'keep']) if (!isObj(S[k])) S[k] = {};
    // a sector this copy does not know keeps its "known" mark (nothing reads it here); the resort's is never kept here
    for (const id of Object.keys(S.known)) if ((SPEC[id] && SPEC[id].resort) || !(num(S.known[id]) > 0)) delete S.known[id];
    for (const id of Object.keys(S.fresh)) if (!S.known[id]) delete S.fresh[id];
    for (const sid of Object.keys(S.keep)) {                   // parked by an older copy: back into the list once known here
      const X = S.keep[sid]; if (!isObj(X)) { delete S.keep[sid]; continue; }
      if (SPEC[sid] && !SPEC[sid].resort) { if (!isObj(S.list[sid])) S.list[sid] = X; delete S.keep[sid]; }
    }
    for (const sid of Object.keys(S.list)) {
      const X = S.list[sid], sp = SPEC[sid];
      if (!isObj(X) || (sp && sp.resort)) { delete S.list[sid]; continue; }
      if (!sp) { S.keep[sid] = X; delete S.list[sid]; continue; }   // a newer release's sector: parked, untouched
      const F = freshSpec();
      for (const k of ['bank', 'at', 'tendAt']) X[k] = Math.max(0, num(X[k]));
      if (!isObj(X.stats)) X.stats = F.stats;
      for (const k in F.stats) X.stats[k] = Math.max(0, Math.floor(num(X.stats[k])));
      if (!isObj(X.goods)) X.goods = {};
      // goods this copy does not make stay as they are (a newer release's product), cleaned only if they are not a count
      for (const g of Object.keys(X.goods)) { if (g in sp.goods) X.goods[g] = Math.max(0, num(X.goods[g])); else if (!(num(X.goods[g], -1) >= 0)) delete X.goods[g]; }
      if (!isObj(X.parts)) X.parts = {};
      if (!isObj(X.keep)) X.keep = {};
      for (const id of Object.keys(X.keep)) {
        const x = X.keep[id]; if (!isObj(x)) { delete X.keep[id]; continue; }
        if (sp.by[id]) { if (!isObj(X.parts[id])) X.parts[id] = x; delete X.keep[id]; }
      }
      for (const id of Object.keys(X.parts)) {
        const x = X.parts[id];
        if (!isObj(x)) { delete X.parts[id]; continue; }
        if (!sp.by[id]) { X.keep[id] = x; delete X.parts[id]; continue; }   // a newer release's part: parked, untouched
        x.lvl = Math.max(0, Math.min(3, Math.floor(num(x.lvl))));
        x.up = x.up == null ? null : Math.max(1, Math.min(3, Math.floor(num(x.up, x.lvl + 1))));
        if (x.up != null && x.up <= x.lvl) x.up = null;
        x.readyAt = x.up == null ? null : num(x.readyAt, t);
        x.totalMs = x.up == null ? 0 : Math.max(0, num(x.totalMs));
        if (x.lvl === 0 && x.up == null) delete X.parts[id];
      }
    }
  }
  const specOf = sid => { const S = P(); if (!S) return null; return S.list[sid] || null; };
  const make = sid => { const S = P(); return S.list[sid] || (S.list[sid] = freshSpec()); };

  // ---------------------------------------------------------------- when it shows
  const ladder = () => (typeof Ladder !== 'undefined' && Ladder && Ladder.on ? Ladder : null);
  const owns = sid => { const p = Meta.profile; return !!p && Array.isArray(p.unlocked) && p.unlocked.includes(sid); };
  const shown = () => { const L = ladder(); return !L || L.ok('specialties'); };   // the ladder's step (R.revealStep)
  // the system is shown (the ladder's step, or no ladder)
  function sysOpen() { return !!Meta.profile && shown(); }
  // a specialty may be used: its sector owned, the system shown, and (with the ladder) made known
  function open(sid) {
    const sp = SPEC[sid]; if (!sp || sp.resort || !sysOpen() || !owns(sid)) return false;
    if (!ladder()) return true;
    const S = P(); return !!S && num(S.known[sid]) > 0;
  }
  const opened = () => WORKS.filter(open);
  function anyOpen() { return WORKS.some(open); }

  // ---------------------------------------------------------------- the economy of one specialty
  const levelsOf = sid => { const X = specOf(sid), sp = SPEC[sid]; let lv = 0, n = 0; if (X && sp) for (const id in X.parts) { const x = X.parts[id]; if (x.lvl >= 1) { lv += x.lvl; n++; } } return { lv: Math.min(R.fullLevels, lv), n }; };
  const ref = () => Math.max(R.minRef, num((P() || {}).ref));
  const tendMul = (X, t) => (X && X.tendAt > 0 && t >= X.tendAt && t < X.tendAt + R.tendHours * HOUR ? 1 + R.tendBonus : 1);
  // money a minute at 100%, from the levels standing
  const rateOf = sid => { const sp = SPEC[sid]; return sp ? ref() * sp.share * levelsOf(sid).lv / R.fullLevels : 0; };
  const goodsRateOf = sid => { const sp = SPEC[sid], lv = levelsOf(sid).lv, out = {}; if (sp) for (const g in sp.goods) out[g] = sp.goods[g] * lv; return out; };   // units an hour at 100%
  const capOf = (sid, t) => Math.round(rateOf(sid) * 60 * R.bankHours * tendMul(specOf(sid), t));
  const goodsCapOf = (sid, g, t) => Math.round((goodsRateOf(sid)[g] || 0) * R.bankHours * tendMul(specOf(sid), t));
  // the bank from X.at to t: the part of it inside the good-order window at +25%, the rest at 100%, up to the cap
  function accrue(sid, X, t) {
    if (!X.at) { X.at = t; return; }
    if (t <= X.at) return;                                     // the clock went back: nothing until it is past the latest moment counted
    const a = X.at, b = t, end = X.tendAt > 0 ? X.tendAt + R.tendHours * HOUR : 0;
    const inGood = end > a && X.tendAt < b ? Math.max(0, Math.min(b, end) - Math.max(a, X.tendAt)) : 0;
    const eff = (b - a) + inGood * R.tendBonus;                // ms at 100%, the good-order part counted at 125%
    const rate = rateOf(sid);
    if (rate > 0) { const cap = capOf(sid, t), add = rate * eff / MIN; if (X.bank < cap) X.bank = Math.min(cap, X.bank + add); }
    const gr = goodsRateOf(sid);
    for (const g in gr) if (gr[g] > 0) { const cap = goodsCapOf(sid, g, t), have = num(X.goods[g]); if (have < cap) X.goods[g] = Math.min(cap, have + gr[g] * eff / HOUR); }
    X.at = t;
  }
  // finished builds in time order, the bank reckoned up to each, then up to t
  function settle(sid, t) {
    const X = specOf(sid), sp = SPEC[sid]; if (!X || !sp) return;
    for (const id in X.parts) { const x = X.parts[id]; if (x.readyAt != null && x.totalMs > 0 && x.readyAt - t > x.totalMs + 1000) x.readyAt = t + x.totalMs; }
    const done = Object.keys(X.parts).filter(id => { const x = X.parts[id]; return x.up != null && x.readyAt != null && x.readyAt <= t; }).sort((a, b) => X.parts[a].readyAt - X.parts[b].readyAt);
    for (const id of done) {
      const x = X.parts[id];
      accrue(sid, X, Math.max(X.at || 0, x.readyAt));
      const was = x.lvl; x.lvl = x.up; x.up = null; x.readyAt = null; x.totalMs = 0;
      if (was === 0) X.stats.built++; else X.stats.levels++;
      Meta._dirty(); emit('built', { sector: sid, id, lvl: x.lvl, name: sp.by[id].name });
    }
    accrue(sid, X, t);
  }

  // ---------------------------------------------------------------- the clock
  let lastTick = 0, lastRef = 0;
  function tick(t) {
    if (!P() && Meta.profile && !Meta.newer) { try { fixup(Meta.profile, t); } catch (e) { return; } }
    const S = P(); if (!S) return;
    if (t - lastTick < 1000 && t >= lastTick) return;
    lastTick = t;
    if (!sysOpen()) return;
    // the town's bank income, the largest seen (as tourism.js: the colonies' part left out, so two late systems never compound)
    if (Sim.state && (t - lastRef > 10e3 || t < lastRef || !S.ref)) {
      lastRef = t;
      try {
        const col = typeof Colonies !== 'undefined' && Colonies && Colonies.on && typeof Colonies.rateBonus === 'function' ? Math.max(1, num(Colonies.rateBonus(), 1)) : 1;
        const rate = num(Sim.totals().rate) * (typeof Meta._rateBonus === 'function' ? num(Meta._rateBonus(), 1) : 1) / col;
        if (rate > S.ref) { S.ref = Math.round(rate * 100) / 100; Meta._dirty(); }
      } catch (e) { /* the last reading stands */ }
    }
    reveal(t);
    for (const sid of WORKS) if (S.list[sid]) settle(sid, t);
  }
  // one specialty becomes known: with the system's own reveal, or later in a quiet session, in the sector the player is in
  function reveal(t) {
    const L = ladder(), S = P(); if (!L || !S || !Sim.state) return;
    const st = typeof L.state === 'function' ? L.state() : null; if (!st) return;
    const n = Math.floor(num(st.n, 1)); if (S.knownN === n || n <= 1) return;
    const here = Sim.state.sector, can = sid => SPEC[sid] && !SPEC[sid].resort && owns(sid) && !(num(S.known[sid]) > 0);
    let sid = null;
    // the first: in the session the ladder showed the system (or any quiet one after it, should that session have passed
    // without a tick here), the sector the player is in, else the third sector's, else the first owned
    // a quiet session counts only when nothing else on the ladder is due (that system's session comes first)
    const quiet = () => L.quietSession() && !(typeof L.next === 'function' && L.next());
    if (!WORKS.some(id => num(S.known[id]) > 0)) { if ((typeof L.lastShown === 'function' && L.lastShown() === R.revealStep) || quiet()) sid = can(here) ? here : can(R.first) ? R.first : WORKS.find(can) || null; }
    else if (quiet() && can(here)) sid = here;
    if (!sid) return;
    S.known[sid] = t; S.fresh[sid] = 1; S.knownN = n; Meta._dirty();
    // a log line for each after the first (the first came with the ladder's card)
    if (WORKS.filter(id => num(S.known[id]) > 0).length > 1 && typeof Sim.log === 'function') Sim.log(fill(W.newLine, { sector: sectorName(sid), name: SPEC[sid].name }), 'good');
    emit('known', { sector: sid });
  }

  // ---------------------------------------------------------------- costs (as the resort's attractions)
  const costBase = a => { const like = typeof MODULES !== 'undefined' && MODULES[a.like || a.art]; return num(a.cost, like ? like.cost * R.costMul : 3000); };
  const costOf = (a, toLvl) => Math.round(costBase(a) * (toLvl <= 1 ? 1 : R.levelCostMul[Math.min(1, toLvl - 2)]) / 50) * 50;
  const goodsOf = (a, toLvl) => { const out = {}, g = isObj(a.goods) ? a.goods : { alloy: 20 }, k = R.goodsMul[Math.max(1, Math.min(3, toLvl)) - 1]; for (const id in g) out[id] = Math.round(num(g[id]) * k); return out; };
  const buildMs = toLvl => Math.round(R.buildMinutes[Math.max(1, Math.min(3, toLvl)) - 1] * MIN);
  function goodsBill(want) {
    const s = Sim.state, out = { goods: [], money: 0 };
    for (const g in want) {
      if (typeof GOODS !== 'undefined' && !GOODS[g]) continue;
      const qty = want[g], have = Math.max(0, Math.min(qty, Math.floor((s && s.stock && s.stock[g]) || 0)));
      out.goods.push({ good: g, qty, have });
      if (qty > have) out.money += Math.round((qty - have) * (typeof Sim.effPrice === 'function' ? Sim.effPrice(g) : 10));
    }
    return out;
  }
  const busy = sid => { const X = specOf(sid); if (!X) return null; for (const id in X.parts) if (X.parts[id].up != null) return id; return null; };
  function canBuild(sid, id) {
    const sp = SPEC[sid], a = sp && sp.by && sp.by[id], s = Sim.state;
    if (!a || !s || !P()) return { ok: false, why: 'Unknown part' };
    if (!open(sid)) return { ok: false, why: 'Not open yet' };
    const X = specOf(sid), lvl = X && X.parts[id] ? X.parts[id].lvl : 0; if (lvl >= 3) return { ok: false, why: 'Top level' };
    const b = busy(sid); if (b) return { ok: false, why: b === id ? 'Building now' : `Builders busy: ${sp.by[b].name}` };
    const to = lvl + 1, bill = goodsBill(goodsOf(a, to)), total = costOf(a, to) + bill.money;
    if (s.credits < total) return { ok: false, why: `Needs ${Fmt0(total)} credits`, cost: total, bill };
    return { ok: true, cost: total, bill, to };
  }

  // ---------------------------------------------------------------- the read model (ui/specialty.js reads only this)
  function view(sid) {
    const sp = SPEC[sid]; if (!sp) return null;
    if (sp.resort) return { sector: sid, sectorName: sectorName(sid), resort: true, name: sp.name, open: owns(sid) };
    const t = now(), X = specOf(sid), L = levelsOf(sid), good = tendMul(X, t) > 1, cap = capOf(sid, t), bank = X ? Math.floor(X.bank) : 0;
    const goods = [], gr = goodsRateOf(sid);
    for (const g in sp.goods) goods.push({ good: g, have: X ? Math.floor(num(X.goods[g])) : 0, cap: goodsCapOf(sid, g, t), perHour: Math.round(gr[g] * tendMul(X, t)) });
    const out = { sector: sid, sectorName: sectorName(sid), kind: sp.kind, name: sp.name, text: sp.text, tendVerb: sp.tend, words: W, look: sp.look, open: open(sid),
      levels: L.lv, standing: L.n, fullLevels: R.fullLevels, share: sp.share, shareNow: sp.share * L.lv / R.fullLevels,
      bank, cap, full: L.lv > 0 && X && X.bank >= cap - 0.5, half: L.lv > 0 && X && X.bank >= cap * 0.5,
      perHour: Math.round(rateOf(sid) * 60 * tendMul(X, t)), good, goodUntil: good ? X.tendAt + R.tendHours * HOUR : 0, canTend: L.lv > 0 && !good,
      tendBonus: R.tendBonus, goods, busy: busy(sid), fresh: !!(P() && P().fresh[sid]), parts: [] };
    for (const a of sp.parts) {
      const x = X && X.parts[a.id], lvl = x ? x.lvl : 0, up = x && x.up != null ? x.up : null, to = lvl < 3 && up == null ? lvl + 1 : null;
      out.parts.push({ id: a.id, a, lvl, up, readyAt: x && x.readyAt, totalMs: x ? x.totalMs : 0,
        skipAM: x && x.readyAt != null && x.readyAt > t ? Meta.skipCost(x.readyAt - t) : 0,
        next: to ? { lvl: to, cost: costOf(a, to), goods: goodsBill(goodsOf(a, to)), ms: buildMs(to) } : null, can: to ? canBuild(sid, a.id) : { ok: false } });
    }
    return out;
  }
  // every specialty the town may use, in sector order (the panel's switcher), the resort's entry where the town owns it
  function list() { return ORDER.filter(sid => (SPEC[sid].resort ? owns(sid) && sysOpen() : open(sid))).map(sid => ({ sector: sid, sectorName: sectorName(sid), name: SPEC[sid].name, kind: SPEC[sid].kind, resort: !!SPEC[sid].resort, fresh: !!(P() && P().fresh[sid]) })); }

  // ---------------------------------------------------------------- actions (each returns { ok, why })
  function build(sid, id) {
    const chk = canBuild(sid, id); if (!chk.ok) return chk;
    const s = Sim.state, sp = SPEC[sid], t = now();
    s.credits -= chk.cost; Sim.earn(-chk.cost, 'specialty'); Meta._syncWallet();
    for (const g of chk.bill.goods) s.stock[g.good] -= g.have;
    const X = make(sid); settle(sid, t);
    const x = X.parts[id] || (X.parts[id] = { lvl: 0, up: null, readyAt: null, totalMs: 0 });
    x.up = chk.to; x.totalMs = buildMs(chk.to); x.readyAt = t + x.totalMs;
    Meta._dirty(); emit('building', { sector: sid, id, lvl: chk.to, name: sp.by[id].name }); Sim.emit('change'); Meta.save();
    return { ok: true, cost: chk.cost, ms: x.totalMs };
  }
  function skip(sid, id) {
    const X = specOf(sid), x = X && X.parts[id]; if (!x || x.up == null) return { ok: false, why: 'Nothing to skip' };
    const t = now(); settle(sid, t);
    if (x.up == null) { Sim.emit('change'); return { ok: false, why: 'Nothing to skip' }; }
    const cost = Meta.skipCost(x.readyAt - t);
    if (!Meta.spendAM(cost, 'skip specialty')) return { ok: false, cost, why: 'Not enough Antimatter' };
    if (Meta.profile.stats) Meta.profile.stats.skips = (Meta.profile.stats.skips | 0) + 1;
    x.readyAt = t; settle(sid, t);
    Sim.emit('change'); Meta.save();
    return { ok: true, cost };
  }
  // the free tap: in good order for 24 hours (only when the last one has run out, and only with something standing)
  function tend(sid) {
    if (!open(sid)) return { ok: false, why: 'Not open yet' };
    const t = now(), X = specOf(sid); if (!X || levelsOf(sid).lv < 1) return { ok: false, why: 'Build a part first' };
    settle(sid, t);
    if (tendMul(X, t) > 1) return { ok: false, why: 'Already in good order' };
    X.tendAt = t; X.stats.tends++;
    Meta._dirty(); emit('tended', { sector: sid }); Sim.emit('change');
    return { ok: true, until: t + R.tendHours * HOUR };
  }
  // money into credits, goods into stock (as much as storage holds; the rest waits in the bank)
  function collect(sid) {
    const X = specOf(sid), sp = SPEC[sid]; if (!X || !Sim.state || !open(sid)) return { ok: false, why: 'Nothing to collect' };
    settle(sid, now());
    const s = Sim.state, money = Math.floor(X.bank), got = {};
    let room = Infinity;
    try { const T = Sim.totals(); room = Math.max(0, num(T.storage) - num(T.stockTotal)); } catch (e) { room = Infinity; }
    for (const g in sp.goods) { if (!(num(X.goods[g]) > 0)) continue; const q = Math.min(Math.floor(X.goods[g]), Math.floor(room)); if (q > 0 && s.stock && g in s.stock) { s.stock[g] += q; X.goods[g] -= q; room -= q; got[g] = q; } }
    if (money < 1 && !Object.keys(got).length) return { ok: false, why: 'Nothing yet' };
    if (money >= 1) { X.bank -= money; s.credits += money; Sim.earn(money, 'specialty'); Meta._syncWallet(); X.stats.collected += money; }
    X.stats.collects++;
    Meta._dirty(); emit('collected', { sector: sid, money, goods: got }); Sim.emit('change');
    return { ok: true, money, goods: got };
  }
  // Collect all (the HUD's button): every open specialty's money; goods too
  function collectAll() { let total = 0; for (const sid of opened()) { const X = specOf(sid); if (X && (X.bank >= 1 || Object.keys(SPEC[sid].goods).some(g => num(X.goods[g]) >= 1))) { const r = collect(sid); if (r.ok) total += r.money; } } return total; }
  // what Collect all would bring now (money only)
  function banked() { let n = 0; const t = now(); for (const sid of opened()) { const X = specOf(sid); if (X) { settle(sid, t); n += Math.floor(X.bank); } } return n; }
  function seen(sid) { const S = P(); if (S && S.fresh[sid]) { delete S.fresh[sid]; Meta._dirty(); } }

  // ---------------------------------------------------------------- hooks the rest of the game calls
  // one "output is full" for all the specialties (the first bank to fill), not one each
  function timers() {
    const out = [], t = now(); let full = 0, fullName = '', n = 0;
    for (const sid of opened()) {
      const X = specOf(sid), sp = SPEC[sid]; if (!X) continue;
      for (const id in X.parts) { const x = X.parts[id]; if (x.up != null && x.readyAt > t) out.push({ id: `specialty:${sid}:${id}`, kind: 'upgrade', title: fill(W.built, { name: sp.by[id].name }), dueAt: x.readyAt }); }
      const rate = rateOf(sid) * tendMul(X, t), cap = capOf(sid, t);
      if (rate > 0 && X.bank < cap) { const at = t + Math.ceil((cap - X.bank) / rate) * MIN; n++; if (!full || at < full) { full = at; fullName = sp.name; } }
    }
    if (full) out.push({ id: 'specialty:bank', kind: 'expedition', title: n > 1 ? fill(W.allFull, { title: W.title }) : fill(W.bankFull, { name: fullName }), dueAt: full });
    return out;
  }
  // a dot while a specialty is new, then a count of banks worth collecting (half full)
  function badge() {
    const S = P(); if (!S || !sysOpen()) return 0;
    const os = opened(); if (os.some(sid => S.fresh[sid])) return true;
    const t = now(); let n = 0;
    for (const sid of os) { const X = specOf(sid); if (X && levelsOf(sid).lv > 0) { const cap = capOf(sid, t); if (cap > 0 && X.bank >= cap * 0.5) n++; } }
    return n;
  }
  // engine/specialty.js: the works of the sector on screen (only once open)
  function works(sid) {
    sid = sid || (Sim.state && Sim.state.sector);
    const sp = SPEC[sid]; if (!sp || sp.resort || !open(sid)) return null;
    const X = specOf(sid), t = now(), L = levelsOf(sid);
    return { sector: sid, kind: sp.kind, name: sp.name, look: sp.look, levels: L.lv, good: tendMul(X, t) > 1, full: !!(X && L.lv > 0 && X.bank >= capOf(sid, t) * 0.5),
      slots: sp.parts.map(a => { const x = X && X.parts[a.id]; return { id: a.id, art: a.art, lvl: x ? x.lvl : 0, building: !!(x && x.up != null), name: a.name, drill: !!a.drill }; }) };
  }
  const liveStats = () => { const S = P(); let built = 0, tends = 0, collects = 0; if (S) for (const sid in S.list) { const st = S.list[sid].stats || {}; built += st.built | 0; tends += st.tends | 0; collects += st.collects | 0; } return { built, tends, collects }; };

  Sim.on('specialty', () => Meta._dirty());
  return { on: true, rules: R, words: W, sectors: ORDER, works: works, specs: SPEC, fixup, tick, settle, open, anyOpen, sysOpen, view, list, canBuild, build, skip, tend, collect, collectAll, banked, seen, timers, badge, liveStats,
    // for the checks (sim-test): the rate, the cap and the share
    rateOf, capOf: sid => capOf(sid, now()), goodsRateOf, levelsOf };
})();
// Loaded after the title (main.js): Meta read the save without this file, so its part of the save is put in order now.
if (typeof Specialty !== 'undefined' && Specialty.on && typeof Meta !== 'undefined' && Meta && Meta.profile && !Meta.newer) { try { Specialty.fixup(Meta.profile, Date.now()); } catch (e) { /* the next tick does it */ } }
