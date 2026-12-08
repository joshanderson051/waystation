// ============================================================
// BUILD THE AGES / PORT SOLACE — ui/admin-base.js: the owner's tools behind the admin console (BATTLES.md section 16).
//   Build the best fort   (BATTLES.md section 21) the fort, the battle base apart from the town, as large as the town
//                         level allows, every building and piece the levels allow at the top level each may reach, laid
//                         out by fort.js's planner (Fort.planBest: seeded layouts scored by the real battle core against
//                         three standard raids) and built through Fort.expand, Fort.place and Fort.upgrade. The town is
//                         not touched. Undo puts the fort back as it was.
//   (Build the best base  the earlier tool, kept for the code that calls it: a planner lays out the region's town: every building at level 3 for the most income the game's
//                         own formulas give with power, people and food in balance, and the strongest defence the town
//                         level allows, picked from seeded candidates by running the real battle core against a set of
//                         standard attacks. It is then built through the game's own functions (Sim.place, Meta.upgradeModule,
//                         Meta.expandPlot, Kit.startDiscovery, Battle.placeDef, Battle.upgradeDef): the save, the tab lock
//                         and the base the server keeps stay what normal play would have made.
//   Undo                  the town, army and wallet from before, kept in the save (profile.admin.backup).
//   Max my army           every unit and hero at the highest level the town allows, and a full camp.
//   Set my league         trophies for the owner's own town: in the save when signed out, through
//                         POST /battle/admin-league when signed in (the account Worker allows it only for an account on
//                         OWNER_EMAILS that also carries the admin proof; the passphrase is never sent).
// Everything is an admin action: what was granted is written to profile.admin.log and, as the console's other grants
// are, to profile.entitlements.history with mode 'admin'.
//
// Never loaded with the page: ui/admin.js fetches this file when the unlocked console asks for it, so no player's
// browser ever runs it, and the App Store app (where the console does not exist) never can.
// No Math.random and no Date in the planner: the same town gets the same plan.
// Classic script; exposes the global `AdminBase`.
// ============================================================
'use strict';

// eslint-disable-next-line no-var
var AdminBase = (() => {
  const LEVEL = 5;                    // the highest town level the sim has
  const CANDIDATES = 40;              // seeded layouts tried for a town
  const FINALISTS = 6;                // of those, how many meet the whole set of standard attacks
  const QUICK = 3, FULL = 9;          // attacks in the quick look and in the standard set
  const LOG_MAX = 40;
  const TROPHY_MAX = 5000;            // the account Worker's ADMIN_TROPHY_MAX
  const TOOLS_ID = 'adm-tools';

  const $ = s => document.querySelector(s);
  const clone = v => JSON.parse(JSON.stringify(v));
  const K = (r, c) => r + ',' + c;
  const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const kit = () => typeof Kit !== 'undefined' && !!Kit && !!Kit.on;
  const hasTerrain = () => kit() && typeof KIT !== 'undefined' && !!KIT && !!KIT.terrain;
  const ready = () => typeof Sim !== 'undefined' && !!Sim.state && typeof Meta !== 'undefined' && !!Meta.profile && typeof Battle !== 'undefined' && !!Battle.on && typeof BattleCore !== 'undefined';
  const allowed = () => typeof Admin !== 'undefined' && !!Admin && Admin.unlocked();
  const isWorld = () => typeof GAME_INFO !== 'undefined' && !!GAME_INFO;
  const townWord = () => (isWorld() ? 'town' : 'station');
  const gameId = () => (isWorld() && GAME_INFO.id) || 'portsolace';
  const nf = n => Math.round(n).toLocaleString('en-US');
  function hashStr(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  const tick = () => new Promise(res => setTimeout(res, 0));
  let busy = false;

  // ---------------------------------------------------------------- the save: profile.admin = { v, log, backup }
  function adminRec() {
    const p = Meta.profile;
    if (!p.admin || typeof p.admin !== 'object' || Array.isArray(p.admin)) p.admin = { v: 1, log: [] };
    if (!Array.isArray(p.admin.log)) p.admin.log = [];
    return p.admin;
  }
  function logAct(act, data) {
    const A = adminRec();
    A.log.push(Object.assign({ at: Meta.now(), act }, data || {}));
    if (A.log.length > LOG_MAX) A.log.splice(0, A.log.length - LOG_MAX);
    Meta._dirty();
  }
  // what a tool had to give itself: counted, then written down once
  let G = { credits: 0, am: 0, medals: 0 };
  function needCredits(n) { const s = Sim.state; n = Math.ceil(n); if (s.credits >= n) return; const add = n - Math.floor(s.credits); Meta.addCredits(add, 'admin'); G.credits += add; }
  function needAM(n) { n = Math.ceil(n); const have = Meta.am; if (have >= n) return; Meta.addAM(n - have, 'admin'); G.am += n - have; }
  function needMedals(n) { const have = Battle.medals; if (have >= n) return; Battle.addMedals(n - have); G.medals += n - have; }
  // A tool costs the owner nothing: what it spent of his own money, premium currency and medals is put back.
  let purse = null;
  function openPurse() { Meta._syncWallet(); purse = { credits: Meta.profile.credits, am: Meta.am, medals: Battle.medals }; G = { credits: 0, am: 0, medals: 0 }; }
  function writeGrants(tool) {
    if (purse) {
      const s = Sim.state;
      if (s.credits < purse.credits) { const add = Math.ceil(purse.credits - s.credits); Meta.addCredits(add, 'admin'); G.credits += add; }
      if (Meta.am < purse.am) { const add = purse.am - Meta.am; Meta.addAM(add, 'admin'); G.am += add; }
      if (Battle.medals < purse.medals) { const add = purse.medals - Battle.medals; Battle.addMedals(add); G.medals += add; }
      purse = null;
    }
    const g = G; G = { credits: 0, am: 0, medals: 0 };
    for (const kind of ['credits', 'am']) {
      if (!g[kind]) continue;
      const grantId = 'admin-' + Meta.now().toString(36) + '-' + kind + '-' + (adminRec().log.length + 1).toString(36);
      Meta.grantEntitlement('admin_' + kind, { grantId, mode: 'admin', at: Meta.now(), sku: 'admin_' + kind, kind: 'admin', tool, granted: { [kind]: g[kind] } });
    }
    return g;
  }
  // the game hears nothing while a town is being torn down and put up again; then it is told once
  function quiet(fn) { const was = Sim._muted; Sim._muted = true; try { return fn(); } finally { Sim._muted = was; Sim.floaters = []; } }
  function redraw() {
    if (Battle._S) { Battle._S.ver++; }
    Sim.touch();
    Sim.emit('sector', { id: Meta.profile.activeSector, state: 'switched' });
    Sim.emit('change'); Sim.emit('log');
    Sim.emit('battle', { kind: 'def', what: 'admin' }); Sim.emit('battle', { kind: 'army' });
    if (typeof UI !== 'undefined' && UI && typeof UI.refresh === 'function') UI.refresh();
  }

  // ---------------------------------------------------------------- Undo: the town from before
  // Kept: every region a tool rebuilt (as it stood), its defence pieces, the army, the wallet, the discoveries, rank and
  // counters. The first backup stands until Undo is used, so "before" is always the town the owner built himself.
  function backup(ids) {
    const A = adminRec(), p = Meta.profile, b = p.battle;
    Meta._syncWallet();
    if (!A.backup) {
      A.backup = { v: 1, at: Meta.now(), sectors: {}, def: {}, credits: p.credits, am: p.am, rank: clone(p.rank), stats: clone(p.stats),
        battle: { army: clone(b.army), levels: clone(b.levels), queue: clone(b.queue), rest: clone(b.rest), medals: b.medals } };
      if (p.kit !== undefined) A.backup.kit = clone(p.kit);
    }
    if (b.fort && A.backup.fort === undefined) A.backup.fort = clone(b.fort);   // the fort (BATTLES.md section 21), as it stood
    for (const id of ids) {
      if (A.backup.sectors[id] || !p.sectors[id]) continue;
      A.backup.sectors[id] = clone(p.sectors[id]);
      A.backup.def[id] = b.def[id] ? clone(b.def[id]) : null;
    }
    Meta._dirty();
    return A.backup;
  }
  const hasBackup = () => !!(Meta.profile && Meta.profile.admin && Meta.profile.admin.backup);
  function undo() {
    if (!allowed()) return { ok: false, why: 'locked' };
    if (!ready() || busy) return { ok: false, why: 'busy' };
    if (Meta.stoodDown) return { ok: false, why: 'tab' };
    const A = adminRec(), B = A.backup; if (!B) return { ok: false, why: 'none' };
    const p = Meta.profile, b = p.battle, ids = Object.keys(B.sectors);
    quiet(() => {
      for (const id of ids) {
        p.sectors[id] = clone(B.sectors[id]);
        if (B.def[id]) b.def[id] = clone(B.def[id]); else delete b.def[id];
      }
      for (const k of ['army', 'levels', 'queue', 'rest']) b[k] = clone(B.battle[k]);
      if (B.fort !== undefined) b.fort = clone(B.fort);
      b.medals = B.battle.medals;
      p.credits = B.credits; p.am = B.am; p.rank = clone(B.rank); p.stats = clone(B.stats);
      if (B.kit !== undefined) p.kit = clone(B.kit);
      Meta._bindActive();
    });
    delete A.backup;
    logAct('undo', { from: B.at, sectors: ids });
    redraw();
    Meta.save();
    return { ok: true, at: B.at, sectors: ids };
  }

  // ---------------------------------------------------------------- the planner: the shape of the land
  function shapeOf(s) {
    const rows = Sim.rows(s), cols = Sim.cols(s), T = hasTerrain();
    const terr = (r, c) => (T ? Kit.terrainAt(r, c, s) : 'land');
    const coast = T ? Kit.coastRow(s) : -1;
    return { rows, cols, hub: s.hub, T, terr, coast, bottom: T ? coast : rows - 1 };
  }
  const R = () => BattleCore.rules;
  const limitOf = id => R().defCount[id][LEVEL - 1];
  const pieceLevel = () => R().defLevelCap[LEVEL - 1];

  // the cells of a box's edge, clockwise from its top left corner
  function ringOf(r0, c0, r1, c1) {
    const out = [];
    if (r1 < r0 || c1 < c0) return out;
    if (r0 === r1) { for (let c = c0; c <= c1; c++) out.push({ r: r0, c }); return out; }
    if (c0 === c1) { for (let r = r0; r <= r1; r++) out.push({ r, c: c0 }); return out; }
    for (let c = c0; c <= c1; c++) out.push({ r: r0, c });
    for (let r = r0 + 1; r <= r1; r++) out.push({ r, c: c1 });
    for (let c = c1 - 1; c >= c0; c--) out.push({ r: r1, c });
    for (let r = r1 - 1; r > r0; r--) out.push({ r, c: c0 });
    return out;
  }

  // One layout from one set of choices, or null when it cannot stand. The wall is a closed box round the town: its
  // sea side (a world with a coast) is the waterfront itself, where harbour buildings stand shoulder to shoulder with
  // lengths of wall; Port Solace's docks stand in the wall the same way, facing out. Inside: the town centre in the
  // middle, the guard houses beside it, the artillery to either side so each covers the other's blind ring, the towers
  // round the inside of the wall within reach of each other, and every other cell a building. A gap, when the choice
  // has one, is a deliberate way in that leads over the traps and under the guns.
  function layoutOf(sh, o) {
    const { rows, cols, hub } = sh, wallMax = limitOf('wall');
    let R0 = o.top, R1 = sh.bottom - (sh.T ? 0 : o.inset), C0 = o.inset, C1 = cols - 1 - o.inset;
    if (!(R0 < hub.r && hub.r < R1)) { R0 = 0; R1 = sh.bottom; }
    let ring, edge, gaps;
    for (let guard = 0; guard < 12; guard++) {
      if (!(C0 < hub.c - 1 && hub.c + 1 < C1)) return null;
      ring = ringOf(R0, C0, R1, C1);
      const corner = q => (q.r === R0 || q.r === R1) && (q.c === C0 || q.c === C1);
      // where a building may stand in the wall: the waterfront (a world with a coast), any side (a station)
      const slots = ring.filter(q => !corner(q) && (sh.T ? q.r === R1 : true) && sh.terr(q.r, q.c) !== 'water');
      // a way in: on the land side, near the middle
      gaps = [];
      const topCols = o.gaps === 1 ? [hub.c + o.gapOff] : o.gaps === 2 ? [hub.c - 3 - o.gapOff2, hub.c + 3 + o.gapOff2] : [];
      for (const c of topCols) if (c > C0 + 1 && c < C1 - 1 && R0 + 1 < hub.r) gaps.push({ r: R0, c });
      const gapKey = new Set(gaps.map(q => K(q.r, q.c)));
      const free = slots.filter(q => !gapKey.has(K(q.r, q.c)));
      let nE = Math.max(sh.T ? Math.round(o.edge * free.length) : o.docks, ring.length - gaps.length - wallMax);
      if (nE > free.length) { C0++; C1--; continue; }                        // too long a wall for the town level: a narrower town
      edge = [];
      for (let i = 0; i < nE; i++) edge.push(free[Math.floor((i + o.phase) * free.length / nE) % free.length]);
      edge = [...new Map(edge.map(q => [K(q.r, q.c), q])).values()];
      if (ring.length - gaps.length - edge.length > wallMax) { C0++; C1--; continue; }
      break;
    }
    if (!ring || ring.length - gaps.length - edge.length > wallMax) return null;

    const inside = (r, c) => r > R0 && r < R1 && c > C0 && c < C1;
    const used = new Map();                                                   // "r,c" -> what stands there that is not a building
    const take = (r, c, id) => { if (!inside(r, c) || used.has(K(r, c)) || (r === hub.r && c === hub.c) || sh.terr(r, c) === 'water') return false; used.set(K(r, c), id); return true; };
    // nearest free inside cell to a wish, by rings outward (deterministic)
    const near = (r, c, id) => { for (let d = 0; d < 6; d++) for (let dr = -d; dr <= d; dr++) for (let dc = -d; dc <= d; dc++) if (Math.max(Math.abs(dr), Math.abs(dc)) === d && take(r + dr, c + dc, id)) return true; return false; };
    // the way in behind each gap stays open, and holds the traps
    const traps = [];
    for (const g of gaps) { traps.push({ r: g.r, c: g.c }); if (inside(g.r + 1, g.c) && !(g.r + 1 === hub.r && g.c === hub.c)) { used.set(K(g.r + 1, g.c), 'lane'); traps.push({ r: g.r + 1, c: g.c }); } }
    for (const sgn of [-1, 1]) near(hub.r, hub.c + sgn * o.guardD, 'guard');
    for (const sgn of [-1, 1]) near(hub.r + o.artRow, hub.c + sgn * o.artD, 'artillery');
    let ti = o.towerInset; if (R1 - R0 - 2 * ti < 0 || C1 - C0 - 2 * ti < 0) ti = 1;
    const loop = ringOf(R0 + ti, C0 + ti, R1 - ti, C1 - ti), nT = limitOf('tower');
    for (let i = 0; i < nT && loop.length; i++) {
      const at = Math.floor((i + o.phase) * loop.length / nT) % loop.length;
      for (let k = 0; k < loop.length; k++) { const q = loop[(at + k) % loop.length]; if (take(q.r, q.c, 'tower')) break; }
    }
    // what is left of the traps: outside the wall where there is ground outside, else deeper down the way in
    const outside = [];
    if (R0 > 0) for (const c of gaps.length ? gaps.flatMap(g => [g.c - 1, g.c + 1]) : [hub.c - 4, hub.c - 1, hub.c + 1, hub.c + 4]) if (c >= 0 && c < cols) outside.push({ r: R0 - 1, c });
    if (!sh.T && o.inset > 0) { outside.push({ r: R1 + 1, c: hub.c - 2 }, { r: R1 + 1, c: hub.c + 2 }, { r: hub.r, c: C0 - 1 }, { r: hub.r, c: C1 + 1 }); }
    for (const q of outside) if (traps.length < limitOf('trap') && q.r >= 0 && q.r < rows && q.c >= 0 && q.c < cols && sh.terr(q.r, q.c) !== 'water') traps.push(q);
    for (const g of gaps) if (traps.length < limitOf('trap') && inside(g.r + 2, g.c) && !used.has(K(g.r + 2, g.c)) && !(g.r + 2 === hub.r && g.c === hub.c)) { used.set(K(g.r + 2, g.c), 'lane'); traps.push({ r: g.r + 2, c: g.c }); }
    traps.length = Math.min(traps.length, limitOf('trap'));

    // the buildings: everything inside that reaches the town centre through its neighbours, then the wall's own buildings
    const cells = [], seen = new Set([K(hub.r, hub.c)]), q = [[hub.r, hub.c]];
    while (q.length) {
      const [r, c] = q.shift();
      for (const [nr, nc] of [[r - 1, c], [r, c - 1], [r, c + 1], [r + 1, c]]) {
        const k = K(nr, nc);
        if (!inside(nr, nc) || seen.has(k) || used.has(k) || sh.terr(nr, nc) === 'water') continue;
        seen.add(k); q.push([nr, nc]); cells.push({ r: nr, c: nc, edge: false });
      }
    }
    const edgeB = edge.filter(e => [[e.r - 1, e.c], [e.r + 1, e.c], [e.r, e.c - 1], [e.r, e.c + 1]].some(([r, c]) => seen.has(K(r, c)) && !(r === hub.r && c === hub.c)));
    for (const e of edgeB) cells.push({ r: e.r, c: e.c, edge: true });
    const edgeKey = new Set(edgeB.map(e => K(e.r, e.c))), gapKey = new Set(gaps.map(g => K(g.r, g.c)));
    const walls = ring.filter(p => !edgeKey.has(K(p.r, p.c)) && !gapKey.has(K(p.r, p.c)));
    if (walls.length > wallMax) return null;
    // a pocket the buildings cannot reach is walled up while there is wall left
    for (let r = R0 + 1; r < R1 && walls.length < wallMax; r++) for (let c = C0 + 1; c < C1 && walls.length < wallMax; c++) if (!seen.has(K(r, c)) && !used.has(K(r, c)) && sh.terr(r, c) !== 'water') walls.push({ r, c });

    const def = [];
    for (const w of walls) def.push({ id: 'wall', r: w.r, c: w.c });
    for (const [k, id] of used) { if (id === 'lane') continue; const i = k.indexOf(','); def.push({ id, r: +k.slice(0, i), c: +k.slice(i + 1) }); }
    for (const t of traps) def.push({ id: 'trap', r: t.r, c: t.c });
    const n = {}; for (const d of def) n[d.id] = (n[d.id] || 0) + 1;
    for (const id of Object.keys(n)) if (n[id] > limitOf(id)) return null;
    return { cells, def, box: { R0, C0, R1, C1 }, gaps: gaps.length, sig: cells.map(c => K(c.r, c.c) + (c.edge ? 'e' : '')).join(';') };
  }

  // the choices a layout is made from, drawn from the town's own seed
  function choices(sh, seed, n) {
    const rnd = rng(seed), pick = list => list[Math.floor(rnd() * list.length)], out = [], seen = new Set();
    for (let i = 0; i < n * 6 && out.length < n; i++) {
      const o = { top: i === 0 ? 0 : pick([0, 0, 1]), inset: sh.T ? 0 : pick([0, 0, 1]), gaps: i === 0 ? 0 : pick([0, 0, 1, 1, 2]), gapOff: pick([-2, -1, 0, 1, 2]), gapOff2: pick([0, 1]),
        edge: pick([0.3, 0.45, 0.6, 0.8]), docks: pick([3, 4, 5, 6]), towerInset: pick([1, 1, 2]), artD: pick([2, 3, 4]), artRow: pick([-1, 0, 0, 1]), guardD: pick([1, 1, 2]), phase: Math.floor(rnd() * 100) / 100 };
      const key = JSON.stringify(o); if (seen.has(key)) continue;
      seen.add(key); out.push(o);
    }
    return out;
  }

  // ---------------------------------------------------------------- the planner: what to build where (the game's own sums)
  function planState(s) {
    const rows = Sim.rows(s), cols = Sim.cols(s), grid = [];
    for (let r = 0; r < rows; r++) grid.push(new Array(cols).fill(null));
    const ps = Object.assign({}, s, { grid, cells: {}, ships: [], residents: 0, level: LEVEL, pending: null, fx: { flareUntil: 0, boom: null, glut: null, festivalUntil: 0 } });
    ps.plot = Sim.plotAt(ps, 99);
    return ps;
  }
  // No kind of building fills the town: each has a cap, so the best base is a whole city and not forty of whatever the
  // income formula likes best. What keeps the others running is never capped (homes, food, beds, storage, berths), and
  // power is built past its cap only when the town would otherwise run short.
  const essential = d => !!d.homes || !!d.food || !!d.beds || !!d.storage || (d.docks || 0) > 0;
  function ecoPlan(s, sh, layout, refine) {
    const ps = planState(s), hub = sh.hub, cells = layout.cells.map(c => ({ r: c.r, c: c.c, edge: c.edge, id: null }));
    const ids = Object.keys(MODULES).filter(id => id !== 'hub' && Sim.tierUnlocked(MODULES[id].tier));
    let stamp = 1;
    const meta = () => ({ lvl: 3, bank: 0, readyAt: null, builtAt: ++stamp, at: 0 });
    ps.grid[hub.r][hub.c] = { id: 'hub' }; ps.cells[K(hub.r, hub.c)] = meta();
    const put = (cell, id) => {
      if (id) { ps.grid[cell.r][cell.c] = { id }; ps.cells[K(cell.r, cell.c)] = meta(); } else { ps.grid[cell.r][cell.c] = null; delete ps.cells[K(cell.r, cell.c)]; }
      cell.id = id || null;
    };
    const legal = (id, cell) => {
      const d = MODULES[id];
      if (kit() && Kit.canPlace(id, cell.r, cell.c, ps)) return false;       // the ground and the ages, as Sim.canPlace asks them
      if (!sh.T && ((d.docks || 0) > 0) !== !!cell.edge) return false;       // a station's docks face out through the wall, and only docks stand in it
      return true;
    };
    const can = cells.map(cell => ids.filter(id => legal(id, cell)));
    const cap = Math.max(2, Math.ceil(cells.length / 14)), count = {};
    const capOf = id => (essential(MODULES[id]) ? 999 : cap);
    const bias = Sim.bias(ps);
    function look() {
      ps.residents = 0; Sim.touch();
      let T = Sim._totalsOf(ps, bias);
      ps.residents = T.homes; Sim.touch();                                    // a finished town's homes are lived in
      T = Sim._totalsOf(ps, bias);
      const W = kit() ? Kit.workforce(ps) : null;
      let rate = 0;
      for (const k in ps.cells) {
        const i = k.indexOf(','), r = +k.slice(0, i), c = +k.slice(i + 1), id = ps.grid[r][c].id;
        let v = Meta._rate(MODULES[id], 3);
        if (W) { const x = W.cells.get(r * 1024 + c); v *= Kit.bankMul(ps, r, c, id, x ? x.got / x.need : 1); }
        rate += v;
      }
      const deficit = Math.max(0, T.used - T.produced), visitors = T.docks * 12;
      const A = Sim.amenity(Object.assign({}, T, { visitors }), ps);
      const short = W ? Math.max(0, W.short) : 0, jobs = W ? W.jobs : 0;
      const J = deficit > 0 ? -1e6 - deficit * 1000 + rate : rate * (0.55 + 0.45 * Math.min(1, A.score / 0.85)) * (1 + 0.01 * Math.min(T.docks, 8)) * (short > 0 ? 0.9 - 0.5 * short / Math.max(1, jobs) : 1);
      return { J, rate, deficit, amenity: A.score, short, homes: T.homes, power: [T.produced, T.used], docks: T.docks };
    }
    const bump = (id, d) => { if (id) count[id] = (count[id] || 0) + d; };
    // 1. cell by cell outward from the centre: whatever adds most
    cells.forEach((cell, i) => {
      let best = null, bj = -Infinity;
      for (const id of can[i]) { if ((count[id] || 0) >= capOf(id)) continue; put(cell, id); const j = look().J; if (j > bj) { bj = j; best = id; } }
      if (bj < 0) for (const id of can[i]) { if (!(MODULES[id].power > 0)) continue; put(cell, id); const j = look().J; if (j > bj) { bj = j; best = id; } }   // short of power: more of it, cap or no cap
      put(cell, best); bump(best, 1);
    });
    // 2. one of everything the town may have
    for (const id of ids) {
      if (count[id]) continue;
      let best = -1, bj = -Infinity;
      cells.forEach((cell, i) => { if (!can[i].includes(id) || !cell.id || count[cell.id] < 2) return; const was = cell.id; put(cell, id); const j = look().J; put(cell, was); if (j > bj) { bj = j; best = i; } });
      if (best >= 0) { bump(cells[best].id, -1); put(cells[best], id); bump(id, 1); }
    }
    // 3. the finished plan only: every cell asked again, then pairs changed over (good ground to the buildings it favours)
    if (refine) {
      let cur = look().J;
      for (let pass = 0; pass < 2; pass++) cells.forEach((cell, i) => {
        if (!cell.id || count[cell.id] < 2) return;
        const was = cell.id; let best = was;
        for (const id of can[i]) { if (id === was || (count[id] || 0) >= capOf(id)) continue; put(cell, id); const j = look().J; if (j > cur + 1e-9) { cur = j; best = id; } }
        put(cell, best); if (best !== was) { bump(was, -1); bump(best, 1); }
      });
      for (let i = 0; i < cells.length; i++) for (let j = i + 1; j < cells.length; j++) {
        const a = cells[i], b = cells[j];
        if (!a.id || !b.id || a.id === b.id || !can[i].includes(b.id) || !can[j].includes(a.id)) continue;
        const ia = a.id, ib = b.id; put(a, ib); put(b, ia);
        const v = look().J; if (v > cur + 1e-9) cur = v; else { put(a, ia); put(b, ib); }
      }
    }
    // 4. never short of power
    for (let guard = 0; guard < 40 && look().deficit > 0; guard++) {
      let done = false;
      for (let i = cells.length - 1; i >= 0 && !done; i--) {
        const cell = cells[i], was = cell.id; if (!was || MODULES[was].power > 0 || count[was] < 2) continue;
        const src = can[i].filter(id => MODULES[id].power > 0).sort((a, b) => MODULES[b].power - MODULES[a].power)[0];
        if (src) { put(cell, src); bump(was, -1); bump(src, 1); done = true; }
      }
      if (!done) break;
    }
    // 5. and never short of hands: homes in place of whatever is worth least, until every job is filled
    for (let guard = 0; guard < 12 && look().short > 0; guard++) {
      let best = null, bj = -Infinity;
      cells.forEach((cell, i) => {
        const was = cell.id; if (!was || MODULES[was].homes || MODULES[was].power > 0 || count[was] < 2) return;
        for (const id of can[i]) { if (!MODULES[id].homes) continue; put(cell, id); const v = look(); if (v.deficit === 0 && v.J > bj) { bj = v.J; best = { i, id }; } }
        put(cell, was);
      });
      if (!best) break;
      bump(cells[best.i].id, -1); put(cells[best.i], best.id); bump(best.id, 1);
    }
    // the order to build in: each new building beside one that stands
    const at = new Map(cells.filter(c => c.id).map(c => [K(c.r, c.c), c])), order = [], seen = new Set([K(hub.r, hub.c)]), q = [[hub.r, hub.c]];
    while (q.length) { const [r, c] = q.shift(); for (const [nr, nc] of [[r - 1, c], [r, c - 1], [r, c + 1], [r + 1, c]]) { const k = K(nr, nc), x = at.get(k); if (!x || seen.has(k)) continue; seen.add(k); order.push({ id: x.id, r: nr, c: nc }); q.push([nr, nc]); } }
    return { buildings: order, eco: look() };
  }

  // ---------------------------------------------------------------- the planner: how a layout stands up to attack
  // Three sensible armies of the top league (the balance bot's: mixed; tanks and cavalry with bows behind; a cavalry
  // strike), every unit and both heroes at level 8, each sent in by the game's own scripted attack on fixed seeds.
  function armies() {
    const SP = {}, RO = BattleCore.ROLES, space = R().armySpace[LEVEL - 1], lvl = R().unitLevelCap[LEVEL - 1];
    for (const r of Object.keys(RO)) SP[r] = RO[r].space;
    const usedBy = a => Object.keys(a).reduce((n, r) => n + a[r] * SP[r], 0);
    const mixed = () => { const a = { shield: Math.floor(space * 0.2 / SP.shield), cavalry: Math.max(1, Math.round(space * 0.2 / SP.cavalry)), breaker: Math.max(2, Math.round(space * 0.08 / SP.breaker)), siege: 1, healer: 1 }; const left = space - usedBy(a); a.ranged = Math.floor(left * 0.45); a.raider = Math.floor(left * 0.2); a.line = left - a.ranged - a.raider; return a; };
    const assault = () => { const a = { shield: Math.floor(space * 0.2 / SP.shield), cavalry: Math.floor(space * 0.38 / SP.cavalry), healer: 1 }; const left = space - usedBy(a); a.ranged = Math.floor(left * 0.6); a.line = left - a.ranged; return a; };
    const strike = () => { const a = { cavalry: Math.floor(space * 0.55 / SP.cavalry) }; const left = space - usedBy(a); a.ranged = Math.floor(left * 0.4); a.line = left - a.ranged; return a; };
    return [mixed(), assault(), strike()].map(units => {
      const levels = {}; for (const r of Object.keys(units)) { if (!(units[r] > 0)) delete units[r]; else levels[r] = lvl; }
      levels.hero1 = lvl; levels.hero2 = lvl;
      return { units, levels, heroes: ['hero1', 'hero2'] };
    });
  }
  function attackSet(n) { const A = armies(), out = []; for (let i = 0; i < n; i++) out.push({ army: A[i % A.length], seed: Math.imul(i + 1, 0x9e3779b1) >>> 0 }); return out; }
  // 0 to 100: an attack that wins no star and destroys nothing scores 100; three stars and all of it, 0
  function scoreBase(base, set) {
    let sum = 0, stars = 0, pct = 0;
    for (const a of set) {
      const cmds = Battle.autoCommands(base, a.army, a.seed, LEVEL);
      const res = BattleCore.replay({ base, army: a.army, seed: a.seed, commands: cmds, townLevel: LEVEL });
      sum += (3 - res.stars) / 3 * 60 + (100 - res.pct) * 0.4; stars += res.stars; pct += res.pct;
    }
    return { score: Math.round(sum / set.length), stars: Math.round(stars / set.length * 100) / 100, pct: Math.round(pct / set.length) };
  }
  const baseOfPlan = (sh, buildings, def) => BattleCore.normalizeBase({ rows: sh.rows, cols: sh.cols, level: LEVEL,
    buildings: [{ id: 'hub', r: sh.hub.r, c: sh.hub.c, lvl: 3 }].concat(buildings.map(b => ({ id: b.id, r: b.r, c: b.c, lvl: 3 }))), def: def.map(d => ({ id: d.id, r: d.r, c: d.c, lvl: pieceLevel() })) });
  // generated rivals of the top league against the same attacks: what the best base has to beat
  function rivalScores(n) {
    const out = [], set = attackSet(FULL), townIds = typeof MODULES !== 'undefined' ? Object.keys(MODULES) : undefined;
    for (let i = 0; i < (n || 5); i++) {
      const trophies = 3200 + i * 200, base = BattleCore.generateBase({ world: gameId(), trophies, seed: 7001 + i * 131, townIds });
      out.push(Object.assign({ trophies }, scoreBase(base, set)));
    }
    return out;
  }

  // the plan for the town the player is in: the best of the seeded layouts
  async function plan(onStep) {
    const s = Sim.state, sh = shapeOf(s), seed = hashStr(gameId() + ':' + s.sector + ':' + sh.rows + 'x' + sh.cols);
    const quick = attackSet(QUICK), full = attackSet(FULL), eco = new Map(), list = [];
    const opts = choices(sh, seed, CANDIDATES);
    for (let i = 0; i < opts.length; i++) {
      if (onStep) onStep(i + 1, opts.length);
      await tick();
      const L = layoutOf(sh, opts[i]); if (!L || L.cells.length < 8) continue;
      if (!eco.has(L.sig)) eco.set(L.sig, ecoPlan(s, sh, L, false));
      const E = eco.get(L.sig);
      let base; try { base = baseOfPlan(sh, E.buildings, L.def); } catch (e) { continue; }
      if (base.def.length !== L.def.length) continue;                          // the core left a piece out: not a layout the town may have
      list.push({ L, E, base, def: scoreBase(base, quick) });
    }
    if (!list.length) return null;
    const top = Math.max.apply(null, list.map(x => x.E.eco.rate)) || 1;
    // the defence first, then the income; a layout that uses its traps wins a tie
    const total = x => x.def.score + 15 * x.E.eco.rate / top + 0.5 * x.L.def.filter(d => d.id === 'trap').length;
    list.sort((a, b) => total(b) - total(a));
    const finalists = list.slice(0, FINALISTS);
    for (const x of finalists) { await tick(); x.def = scoreBase(x.base, full); }
    finalists.sort((a, b) => total(b) - total(a));
    const best = finalists[0];
    await tick();
    const fine = ecoPlan(s, sh, best.L, true);
    const count = (x, id) => x.L.def.filter(d => d.id === id).length;
    return { buildings: fine.buildings, def: best.L.def, eco: fine.eco, tried: list.length, planned: best.def.score, box: best.L.box, gaps: best.L.gaps,
      all: list.map(x => ({ score: x.def.score, stars: x.def.stars, pct: x.def.pct, rate: Math.round(x.E.eco.rate), buildings: x.E.buildings.length, walls: count(x, 'wall'), traps: count(x, 'trap'), gaps: x.L.gaps, box: x.L.box })) };
  }

  // ---------------------------------------------------------------- building it, through the game's own functions
  function finishTimers(s) {
    const now = Meta.now();
    for (const k in s.cells) if (s.cells[k].readyAt != null) s.cells[k].readyAt = now - 1;
    Meta._settleBuilds(s, now);
  }
  // what a finished town needs first: the ages known, the land cleared, the town level and its good name
  function prepare(s) {
    const was = { level: s.level, rep: Math.round(s.rep * 100) / 100, ring: s.plot ? s.plot.ring : 0 };
    if (s.level < LEVEL) s.level = LEVEL;
    if (s.rep < 5) s.rep = 5;
    Sim.touch();
    let studied = 0;
    if (kit() && typeof Kit.discoveries === 'function') {
      for (let guard = 0; guard < 400; guard++) {
        const st = Kit.state();
        if (st.active) { needAM(Meta.skipCost(st.active.endsAt - Date.now())); if (!Kit.skipDiscovery().ok) break; studied++; continue; }
        const next = Kit.discoveries().find(d => d.state === 'ready'); if (!next) break;
        needCredits(next.cost);
        if (!Kit.startDiscovery(next.id).ok) break;
        if (!Kit.state().active) studied++;
      }
    }
    for (let guard = 0; guard < 40; guard++) {
      const info = Meta.plot(); if (!info) break;
      if (info.clearing) { s.plot.clearing.endsAt = Meta.now() - 1; Meta._settlePlot(s, Meta.now()); continue; }
      if (!info.next) break;
      needCredits(info.next.cost);
      if (!Meta.expandPlot().ok) break;
    }
    return { was, studied, ring: s.plot ? s.plot.ring : 0 };
  }
  function construct(s, P) {
    const fails = [];
    Meta.collectAll();                                                         // a bank is lost with its building
    for (const d of Battle.pieces()) Battle.removeDef(d.r, d.c);
    s.ships = [];                                                              // a ship at a berth would hold its dock in place
    // the old town comes down from the outside in, so nothing is ever cut off from the centre
    const dist = new Map([[K(s.hub.r, s.hub.c), 0]]), q = [[s.hub.r, s.hub.c]];
    while (q.length) { const [r, c] = q.shift(); for (const [nr, nc] of Sim.neighbors(r, c)) { const k = K(nr, nc); if (!Sim.occupied(nr, nc) || dist.has(k)) continue; dist.set(k, dist.get(K(r, c)) + 1); q.push([nr, nc]); } }
    for (let pass = 0; pass < 4; pass++) {
      const left = Sim.cells().filter(x => x.m.id !== 'hub').sort((a, b) => (dist.get(K(b.r, b.c)) || 0) - (dist.get(K(a.r, a.c)) || 0));
      if (!left.length) break;
      for (const x of left) Sim.demolish(x.r, x.c);
    }
    let placed = 0;
    for (const b of P.buildings) {
      if (Sim.occupied(b.r, b.c)) { fails.push({ what: b.id, r: b.r, c: b.c, why: 'occupied' }); continue; }
      needCredits(Sim.costOf(b.id));
      if (Sim.place(b.id, b.r, b.c)) placed++; else fails.push({ what: b.id, r: b.r, c: b.c, why: String(Sim.canPlace(b.id, b.r, b.c).why || 'refused') });
    }
    finishTimers(s);
    for (let round = 0; round < 2; round++) {
      for (const { r, c, m } of Sim.cells()) {
        const u = Meta.upgrade(r, c); if (!u || !u.next) continue;
        needCredits(u.next.cost);
        const x = Meta.upgradeModule(r, c);
        if (!x.ok) fails.push({ what: m.id, r, c, why: String(x.why || 'no upgrade') });
      }
      finishTimers(s);
    }
    const T = Sim.totals(), moved = Math.max(0, T.homes - s.residents);
    if (moved > 0) s.residents = T.homes;                                      // the new homes are lived in
    Sim.touch(); Sim.recomputeLevel(s);
    if (Battle._S) Battle._S.ver++;                                            // the town changed while the game was not listening
    let pieces = 0;
    for (const d of P.def) {
      needCredits(Battle.defCost(d.id, 1));
      const r = Battle.placeDef(d.id, d.r, d.c);
      if (!r.ok) { fails.push({ what: d.id, r: d.r, c: d.c, why: String(r.why || 'refused') }); continue; }
      pieces++;
      for (let l = 0; l < 4; l++) { const u = Battle.defUpgradeInfo(d.r, d.c); if (!u || u.max || u.locked) break; needCredits(u.money); if (!Battle.upgradeDef(d.r, d.c).ok) break; }
    }
    return { placed, pieces, fails, moved };
  }

  // What stands in the town the player is in, checked against the rules (the result line and the tests read this).
  function verify() {
    const s = Sim.state, cellsNow = Sim.cells(), n = Battle.normBase(), counts = Battle.defCounts(), pcs = Battle.pieces();
    const T = Sim.totals(), W = kit() ? Kit.workforce(s) : null;
    const low = cellsNow.filter(x => Sim.levelOf(x.r, x.c) < 3 || Sim.isBuilding(x.r, x.c)).length;
    const over = Battle.DEF_IDS.filter(id => counts[id] > Battle.defLimit(id));
    const kinds = new Set(cellsNow.map(x => x.m.id));
    // on foot from outside the town, with every trap counted as shut, nothing inside the wall can be reached
    const walls = pcs.filter(d => d.id === 'wall'), rows = Sim.rows(s), cols = Sim.cols(s);
    let open = -1;
    if (walls.length) {
      const R0 = Math.min.apply(null, walls.map(d => d.r)), R1 = Math.max.apply(null, walls.map(d => d.r)), C0 = Math.min.apply(null, walls.map(d => d.c)), C1 = Math.max.apply(null, walls.map(d => d.c));
      const shut = new Set(pcs.map(d => K(d.r, d.c))), seen = new Set(), q = [];
      const walk = (r, c) => { const k = K(r, c); if (r < -1 || c < -1 || r > rows || c > cols || seen.has(k)) return; if (r >= 0 && c >= 0 && r < rows && c < cols && (s.grid[r][c] || shut.has(k))) return; seen.add(k); q.push([r, c]); };
      walk(-1, -1);
      while (q.length) { const [r, c] = q.pop(); walk(r - 1, c); walk(r + 1, c); walk(r, c - 1); walk(r, c + 1); }
      open = 0; for (const k of seen) { const i = k.indexOf(','), r = +k.slice(0, i), c = +k.slice(i + 1); if (r > R0 && r < R1 && c > C0 && c < C1) open++; }
    }
    return { open, sector: s.sector, level: s.level, base: !!n, baseLevel: n ? n.level : 0, buildings: cellsNow.length - 1, lowLevel: low, pieces: pcs.length, counts, over,
      pieceLow: pcs.filter(d => d.lvl < Battle.defLevelCap()).length, limits: Battle.DEF_IDS.reduce((o, id) => { o[id] = Battle.defLimit(id); return o; }, {}),
      power: [T.produced, T.used], efficiency: T.efficiency, short: W ? W.short : 0, jobs: W ? W.jobs : 0, residents: s.residents, homes: T.homes,
      amenity: Math.round(Sim.amenity(T, s).score * 100) / 100, rate: Math.round(Meta.totalRate()), kinds: kinds.size, ring: s.plot ? s.plot.ring : 0, rings: Sim.plotRingsOf(s).length };
  }
  const scoreNow = () => { const n = Battle.defBase ? Battle.defBase() : Battle.normBase(); return n ? scoreBase(n, attackSet(FULL)) : null; };   // the base raiders meet: the fort (section 21)

  // o: { all: every region the player owns, onStep(text) }
  async function build(o) {
    o = o || {};
    if (!allowed()) return { ok: false, why: 'locked' };
    if (!ready()) return { ok: false, why: 'not-ready' };
    if (busy) return { ok: false, why: 'busy' };
    if (Meta.stoodDown) return { ok: false, why: 'tab' };
    if (Battle.fighting) return { ok: false, why: 'fighting' };
    busy = true;
    const p = Meta.profile, home = p.activeSector, say = t => { if (typeof o.onStep === 'function') o.onStep(t); };
    const ids = o.all ? SECTOR_ORDER.filter(id => p.unlocked.includes(id) && p.sectors[id]) : [home];
    const out = { ok: true, regions: [], placed: 0, defences: 0, score: null, fails: 0 };
    try {
      backup(ids);
      openPurse();
      for (const id of ids) {
        if (p.activeSector !== id) { const sw = Meta.switchSector(id); if (!sw.ok) { out.regions.push({ id, ok: false, why: sw.why }); continue; } }
        const s = Sim.state, name = (SECTORS[id] && SECTORS[id].name) || id;
        const pre = quiet(() => prepare(s));
        redraw();
        const P = await plan((i, n) => say(`${name}: trying layout ${i} of ${n}`));
        if (!P) { out.regions.push({ id, ok: false, why: 'no-layout' }); continue; }
        say(`${name}: building`);
        await tick();
        const done = quiet(() => construct(s, P));
        redraw();
        const sc = scoreNow();
        out.regions.push({ id, ok: true, placed: done.placed, defences: done.pieces, score: sc ? sc.score : null, stars: sc ? sc.stars : null, pct: sc ? sc.pct : null, tried: P.tried, fails: done.fails, moved: done.moved, studied: pre.studied, was: pre.was, rate: Math.round(Meta.totalRate()) });
        out.placed += done.placed; out.defences += done.pieces; out.fails += done.fails.length;
        if (id === home || out.score == null) out.score = sc ? sc.score : null;
      }
      if (p.activeSector !== home) Meta.switchSector(home);
      const g = writeGrants('best-base');
      out.granted = g;
      logAct('best-base', { sectors: out.regions.map(r => ({ id: r.id, ok: r.ok, placed: r.placed || 0, defences: r.defences || 0, score: r.score == null ? null : r.score, level: r.was ? [r.was.level, LEVEL] : null, rep: r.was ? [r.was.rep, 5] : null, residents: r.moved || 0, studied: r.studied || 0, fails: r.fails ? r.fails.length : 0 })), granted: g });
      redraw();
      Meta.save();
      out.ok = out.regions.some(r => r.ok);
      out.undo = hasBackup();
      return out;
    } catch (e) {
      try { writeGrants('best-base'); redraw(); Meta.save(); } catch (e2) { /* the town is as far as it got; Undo has the one from before */ }
      return { ok: false, why: 'error', message: String((e && e.message) || e), undo: hasBackup() };
    } finally { busy = false; }
  }

  // ---------------------------------------------------------------- Build the best fort (BATTLES.md section 21)
  // The fort as large as the town level allows, every building and piece the levels allow at the top level each may
  // reach, on the planner's best layout. What it costs is granted (and logged), so the wallet ends where it began; the
  // fort from before is kept for Undo; the town is not touched. -> { ok, placed, score, stars, pct, level, size, town, top, tried }
  const fortOn = () => typeof Fort !== 'undefined' && !!Fort && !!Fort.on;
  async function buildFort(o) {
    o = o || {};
    if (!allowed()) return { ok: false, why: 'locked' };
    if (!ready() || !fortOn()) return { ok: false, why: 'not-ready' };
    if (busy) return { ok: false, why: 'busy' };
    if (Meta.stoodDown) return { ok: false, why: 'tab' };
    if (Battle.fighting) return { ok: false, why: 'fighting' };
    if (!Battle.unlocked()) return { ok: false, why: 'fort-locked' };
    busy = true;
    const say = t => { if (typeof o.onStep === 'function') o.onStep(t); };
    try {
      backup([]);
      openPurse();
      const F = Fort, f = Meta.profile.battle.fort, town = Battle.townLevel();
      if (!f.guide) { f.guide = 1; f.paid = 1; }                    // an admin build is no first setup: nothing is paid for it
      quiet(() => { for (let x = F.expandInfo(); !x.max && !x.locked; x = F.expandInfo()) { needCredits(x.money); if (!F.expand().ok) break; } });
      const want = {}, lvls = {};
      for (const id of F.ITEMS) { want[id] = F.limit(id); lvls[id] = F.levelCap(id); }
      const best = await F.planBest(want, lvls, { onStep: (i, n) => say(`Trying layout ${i} of ${n}`), finalists: 4, unitLevel: R().unitLevelCap[town - 1] });   // planned against the strongest raids the town level meets
      if (!best) return { ok: false, why: 'no-layout' };
      say('Building');
      await tick();
      let placed = 0, fails = 0;
      quiet(() => {
        f.at = {}; f.spare = [];                                      // the fort from before is in the backup
        for (const d of best.layout) {
          needCredits(F.cost(d.id, 1));
          if (!F.place(d.id, d.r, d.c).ok) { fails++; continue; }
          placed++;
          for (let u = F.upgradeInfo(d.r, d.c); u && !u.max && !u.locked; u = F.upgradeInfo(d.r, d.c)) { needCredits(u.money); if (!F.upgrade(d.r, d.c).ok) break; }
        }
      });
      const t = F.test(), g = writeGrants('best-fort');
      logAct('best-fort', { placed, fails, score: t ? t.score : null, level: F.level(), size: F.side(), town, granted: g });
      redraw();
      Meta.save();
      return { ok: true, placed, fails, score: t ? t.score : null, stars: t ? t.stars : null, pct: t ? t.pct : null, level: F.level(), size: F.side(), town, top: town >= LEVEL, tried: best.tried, undo: hasBackup(), granted: g };
    } catch (e) {
      try { writeGrants('best-fort'); redraw(); Meta.save(); } catch (e2) { /* the fort is as far as it got; Undo has the one from before */ }
      return { ok: false, why: 'error', message: String((e && e.message) || e), undo: hasBackup() };
    } finally { busy = false; }
  }

  // ---------------------------------------------------------------- Max my army
  function maxArmy() {
    if (!allowed()) return { ok: false, why: 'locked' };
    if (!ready() || busy) return { ok: false, why: 'busy' };
    if (Meta.stoodDown) return { ok: false, why: 'tab' };
    if (Battle.fighting) return { ok: false, why: 'fighting' };
    backup([]);
    openPurse();
    const b = Meta.profile.battle, town = Battle.townLevel(), cap = R().unitLevelCap[town - 1];
    let raised = 0, trained = 0;
    quiet(() => {
      for (const role of Battle.ROLE_IDS.concat(Battle.HERO_IDS)) {
        for (let guard = 0; guard < 12; guard++) {
          const u = Battle.upgradeInfo(role); if (u.max || u.locked) break;
          needMedals(u.medals); needCredits(u.money);
          if (!Battle.upgradeUnit(role).ok) break;
          raised++;
        }
      }
      for (const h of Battle.HERO_IDS) delete b.rest[h];                        // rested and ready
      // a full camp: what is there stays; the room left is filled in the proportions of a sensible mixed army
      const mix = [['shield', 2], ['cavalry', 3], ['healer', 1], ['siege', 1], ['breaker', 3], ['line', 16], ['ranged', 18], ['raider', 6]], capSpace = Battle.armyCap();
      const room = () => capSpace - Battle.armySpace() - Battle.queuedSpace();
      const scale = room() / 90;
      for (const [role, n] of mix) {
        const sp = BattleCore.ROLES[role].space, want = Math.min(Math.floor(n * scale), Math.floor(room() / sp));
        if (want > 0) { needCredits(Battle.unitCost(role) * want); if (Battle.train(role, want).ok) trained += want; }
      }
      for (const role of ['ranged', 'line']) { const want = Math.floor(room() / BattleCore.ROLES[role].space / (role === 'ranged' ? 2 : 1)); if (want > 0) { needCredits(Battle.unitCost(role) * want); if (Battle.train(role, want).ok) trained += want; } }
      if (Battle.queue.length) { needAM(Meta.skipCost(Battle.trainingLeft())); Battle.finishTraining(); }
    });
    const g = writeGrants('max-army');
    const levels = {}; for (const role of Battle.ROLE_IDS.concat(Battle.HERO_IDS)) levels[role] = Battle.unitLevel(role);
    logAct('max-army', { town, cap, raised, trained, space: [Battle.armySpace(), Battle.armyCap()], granted: g });
    redraw();
    Meta.save();
    return { ok: true, town, cap, raised, trained, space: Battle.armySpace(), room: Battle.armyCap(), levels, top: cap >= R().maxUnitLevel };
  }

  // ---------------------------------------------------------------- Set my league
  function leagues() {
    return R().leagues.map((L, i) => ({ id: L.id, name: L.name, floor: L.floor, index: i }));
  }
  const proofText = (game, playerId, trophies, ts) => `bta-admin-league-v1\n${game}\n${playerId}\n${trophies}\n${ts}`;
  // o: { pass }: the admin passphrase, when this tab has not heard it since the page loaded (it is turned into the proof
  // key here and forgotten; neither it nor the key is sent or stored)
  async function setLeague(trophies, o) {
    o = o || {};
    if (!allowed()) return { ok: false, why: 'locked' };
    if (!ready() || busy) return { ok: false, why: 'busy' };
    if (Meta.stoodDown) return { ok: false, why: 'tab' };
    const t = Math.floor(Number(trophies));
    if (!Number.isFinite(t) || t < 0 || t > TROPHY_MAX) return { ok: false, why: 'range' };
    const b = Meta.profile.battle, before = b.trophies;
    // Signed out, but this save's trophies already belong to an account (b.carried): a change here would be put back to
    // the account's number the moment the page signs in again (Battle.refresh), so it is not made.
    if (!Battle.signedIn() && b.carried) return { ok: false, why: 'sign-in-first' };
    if (!Battle.signedIn()) {
      b.trophies = t; b.best = Math.max(b.best, t);
      logAct('league', { where: 'save', before, after: t, league: BattleCore.league(t).id });
      Meta._dirty(); Sim.emit('battle', { kind: 'me' }); Meta.save();
      return { ok: true, where: 'save', trophies: t, league: BattleCore.league(t) };
    }
    if (o.pass && !(await Admin.learn(o.pass))) return { ok: false, why: 'passphrase' };
    if (!Admin.hasProof()) return { ok: false, why: 'need-passphrase' };
    const playerId = Meta.profile.playerId, ts = Date.now();
    const proof = await Admin.sign(proofText(gameId(), playerId, t, ts));
    if (!proof || typeof Account === 'undefined' || typeof Account.battleAdminLeague !== 'function') return { ok: false, why: 'unavailable' };
    let r; try { r = await Account.battleAdminLeague({ playerId, trophies: t, ts, proof }); } catch (e) { r = { ok: false }; }
    if (!r || r.ok === false || typeof r.trophies !== 'number') {
      let code = (r && (r.error || r.code)) || 'offline';
      if (r && r.status === 401) code = 'signed-out';                          // the sign-in had run out: the page is signed out now
      logAct('league', { where: 'account', refused: String(code).slice(0, 40), asked: t });
      Meta.save();
      return { ok: false, server: true, why: String(code), status: (r && r.status) || 0, detail: r && typeof r.why === 'string' ? r.why.slice(0, 200) : '', retryAfter: r && r.retryAfter };
    }
    b.trophies = r.trophies; b.best = Math.max(b.best, r.trophies); b.carried = true;
    logAct('league', { where: 'account', before, after: r.trophies, league: BattleCore.league(r.trophies).id });
    Meta._dirty(); Meta.save();
    try { await Battle.refresh(); } catch (e) { /* the next look brings it */ }
    Sim.emit('battle', { kind: 'me' });
    return { ok: true, where: 'account', trophies: r.trophies, league: BattleCore.league(r.trophies) };
  }

  // ---------------------------------------------------------------- to the account, at once
  // After a tool has changed the town or the army: signed in, the cloud save is sent now (Account.pushNow: the push normal
  // play makes a few seconds later, never forced, so a newer save from another device is never written over) and, with
  // o.base, the town the server keeps for battles (what rivals attack) too (Battle.pushBaseNow), instead of within the
  // minute normal play waits. -> { where: 'save' } signed out | { where: 'account', save, base, why }
  async function toServer(o) {
    o = o || {};
    if (typeof Battle === 'undefined' || !Battle.signedIn()) return { where: 'save' };
    const out = { where: 'account', save: false, base: o.base ? false : null, why: '' };
    try {
      const s = typeof Account !== 'undefined' && Account && typeof Account.pushNow === 'function' ? await Account.pushNow() : null;
      out.save = !!(s && s.ok); if (!out.save) out.why = String((s && (s.code || s.status)) || 'offline');
    } catch (e) { out.why = 'offline'; }
    if (o.base) {
      try {
        const r = typeof Battle.pushBaseNow === 'function' ? await Battle.pushBaseNow({ wait: true, onWait: o.onWait }) : null;
        out.base = !!(r && r.ok); if (!out.base && !out.why) out.why = String((r && r.code) || 'offline');
      } catch (e) { if (!out.why) out.why = 'offline'; }
    }
    return out;
  }
  function serverNote(sv) {
    if (!sv || sv.where === 'save') return ' Signed out: kept in this save on this device only.';
    if (sv.save && sv.base !== false) return sv.base ? ` Saved to your account, and your battle base (the ${fortOn() ? Fort.word().toLowerCase() : townWord()} rivals attack) is updated.` : ' Saved to your account.';
    const what = !sv.save && sv.base === false ? 'the save and the battle base' : !sv.save ? 'the save' : 'the battle base';
    return ` Done here, but ${what} did not reach your account yet (${sv.why || 'no answer'}); the game sends it again by itself.`;
  }

  // ---------------------------------------------------------------- the sheet (big buttons, a question first, one result line)
  const WHY = {
    locked: 'The admin console is locked.', busy: 'Still working on the last thing.', tab: 'Another tab owns this save now. Use that tab.', fighting: 'A battle is on. Finish it first.',
    'not-ready': 'Battles are not part of this game yet.', none: 'There is nothing to undo.', range: `Trophies must be a number from 0 to ${nf(TROPHY_MAX)}.`,
    passphrase: 'Not set: that is not the admin passphrase. Nothing was changed.',
    'need-passphrase': 'Not set, and nothing was sent: this page has forgotten the admin passphrase (it does after every reload). Type it in the box above, then press Set my league again.',
    unavailable: 'Not set: the account service is not reachable from this page. Nothing was changed.',
    'not-owner': 'Not set: the account service says the signed-in account is not on its owner list. The email in OWNER_EMAILS must be the one this game is signed in with (Settings shows it). Nothing was changed.',
    'admin-not-configured': 'Not set: the account service has no admin proof key yet. Copy the server key below and set it once. Nothing was changed.',
    'bad-proof': 'Not set: the account service did not accept the proof, so ADMIN_PROOF_KEY is not the key this passphrase makes. Copy the server key below and set it again. Nothing was changed.',
    'not-your-player': 'Not set: this save is not linked to the signed-in account yet. Play a moment signed in, then try again. Nothing was changed.',
    'rate-limited': 'Not set: too many changes in an hour. Try again later. Nothing was changed.',
    offline: 'Not set: the account service could not be reached. Nothing was changed.', 'no-layout': 'No layout fits this region.',
    'signed-out': 'Not set: this page is signed out (the sign-in may have run out). Sign in, then try again. Nothing was changed.',
    'fort-locked': 'Battles are not open in this town yet (town level 3). Nothing was changed.',
    'sign-in-first': 'Not set: this save\'s trophies are kept by your account, and you are signed out here. Sign in first; a change made signed out would be undone at the next sign-in.',
  };
  const why = r => WHY[r.why] || (r.message ? `It stopped: ${r.message}`
    : r.server ? `Not set: the account service answered "${r.why}"${r.status ? ` (${r.status})` : ''}${r.detail ? `: ${r.detail}` : ''}. Nothing was changed.`
      : r.why ? `That did not work (${r.why}). Nothing else was changed.` : 'That did not work. Nothing else was changed.');
  function styles() {
    if (document.getElementById('adm-tools-style')) return;
    const st = document.createElement('style'); st.id = 'adm-tools-style';
    st.textContent = `
.adm-tools{display:flex;flex-direction:column;gap:14px;text-align:left}
.adm-tools h3{margin:0;font-size:13px;letter-spacing:.06em;text-transform:uppercase;opacity:.75}
.adm-tools .adm-sec{display:flex;flex-direction:column;gap:8px}
.adm-tools .btn.big{width:100%;min-height:48px;justify-content:center;font-size:15px;line-height:1.25;white-space:normal;text-align:center}
.adm-tools .adm-row{display:flex;gap:8px;flex-wrap:wrap}
.adm-tools .adm-row>label{flex:1 1 210px;min-width:0;display:flex;flex-direction:column;gap:4px;font-size:13px}
.adm-tools select,.adm-tools input{min-height:46px;font-size:16px;width:100%;box-sizing:border-box}
.adm-tools .adm-ask{border:1px solid rgba(128,128,128,.55);border-radius:10px;padding:12px;display:flex;flex-direction:column;gap:8px}
.adm-tools .adm-ask p{margin:0;font-size:14px;line-height:1.4}
.adm-tools .adm-out{font-size:14px;line-height:1.45;min-height:1.45em;margin:0;font-weight:600;overflow-wrap:anywhere}
.adm-tools .adm-out[data-kind="bad"]{color:#e0564a}
.adm-tools .fine{margin:0;font-size:12.5px;line-height:1.4}
.adm-tools [hidden]{display:none!important}`;
    document.head.appendChild(st);
  }
  function when(at) { try { return new Date(at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); } catch (e) { return 'earlier'; } }
  function open() {
    if (!allowed() || typeof Overlays === 'undefined') return false;
    if (!ready()) { if (typeof UI !== 'undefined' && UI.toast) UI.toast(WHY['not-ready'], 'warn'); return false; }
    styles();
    const b = Meta.profile.battle, town = townWord(), cur = BattleCore.league(b.trophies), signed = Battle.signedIn();
    const opt = leagues().map(L => `<option value="${L.floor}" data-id="${L.id}"${L.id === cur.id ? ' selected' : ''}>${esc(L.name)} · ${nf(L.floor)}+</option>`).join('');
    const html = `<div class="${TOOLS_ID}">
<div class="sheet-kicker">Admin &middot; owner tools</div><h2 class="sheet-title">Best base and league</h2>
<p class="fine">Each of these is written into the save as an admin action. Players never see this sheet.</p>
<div class="adm-sec"><h3>${esc(fortOn() ? Fort.word() : town)}</h3>
${fortOn() ? `<button type="button" class="btn big primary" data-at="fort">Build the best ${esc(Fort.word().toLowerCase())}</button>` : `<button type="button" class="btn big primary" data-at="build">Build the best base here</button>
<button type="button" class="btn big" data-at="build-all">Build the best base in every region I own</button>`}
<button type="button" class="btn big" data-at="undo">Undo (restore what was there before)</button></div>
<div class="adm-sec"><h3>Army</h3><button type="button" class="btn big" data-at="army">Max my army</button></div>
<div class="adm-sec"><h3>League</h3>
<div class="adm-row"><label>League<select class="input" id="adm-league" aria-label="League">${opt}</select></label>
<label>Trophies<input class="input" id="adm-trophies" type="number" inputmode="numeric" min="0" max="${TROPHY_MAX}" step="1" value="${b.trophies}" aria-label="Trophies"></label></div>
${signed ? `<label class="fine"${Admin.hasProof() ? ' hidden' : ''} id="adm-pass-row">Admin passphrase (to prove it is you; it is not sent)<input class="input" id="adm-pass2" type="password" autocomplete="off" spellcheck="false" aria-label="Admin passphrase"></label>` : ''}
<button type="button" class="btn big" data-at="league">Set my league</button>
<p class="fine">${signed ? 'Signed in: the account service sets it for your own town only, and takes the town off the public leaderboard and out of other players\' matches.' : 'Signed out: the trophies are set in this save.'}</p>
${signed ? '<button type="button" class="btn big ghost" data-at="key">Copy the server key (first-time setup)</button>' : ''}</div>
<div class="adm-ask" id="adm-ask" hidden><p id="adm-ask-text"></p><button type="button" class="btn big primary" data-at="yes">Yes</button><button type="button" class="btn big ghost" data-at="no">Cancel</button></div>
<p class="adm-out" id="adm-out" role="status" aria-live="polite"></p>
</div>`;
    Overlays.sheet({ id: 'admin-tools', hue: 'am', wide: false, html, actions: [{ id: 'ok', label: 'Close', ghost: true }] });
    const root = $('.' + TOOLS_ID); if (!root) return false;
    // the sheet opens at its top, on the first button (it would otherwise open scrolled down to Close)
    for (let el = root; el && el.id !== 'sheet'; el = el.parentElement) el.scrollTop = 0;
    try { root.querySelector('[data-at="build"]').focus({ preventScroll: true }); } catch (e) { /* no focus: fine */ }
    const out = root.querySelector('#adm-out'), askBox = root.querySelector('#adm-ask'), askText = root.querySelector('#adm-ask-text');
    const say = (t, kind) => { out.textContent = t; out.dataset.kind = kind || ''; };
    const lock = on => { for (const el of root.querySelectorAll('button, select, input')) el.disabled = !!on; };
    const sync = () => { const u = root.querySelector('[data-at="undo"]'); if (u) u.disabled = !hasBackup(); };
    let pending = null;
    const ask = (text, label, fn) => { pending = fn; askText.textContent = text; askBox.querySelector('[data-at="yes"]').firstChild.textContent = label; askBox.hidden = false; say(''); askBox.scrollIntoView({ block: 'nearest' }); askBox.querySelector('[data-at="yes"]').focus(); };
    const run = async fn => { askBox.hidden = true; lock(true); try { await fn(); } catch (e) { say(`It stopped: ${String((e && e.message) || e)}`, 'bad'); } lock(false); sync(); out.scrollIntoView({ block: 'nearest' }); };
    const sel = root.querySelector('#adm-league'), num = root.querySelector('#adm-trophies');
    sel.addEventListener('change', () => { num.value = sel.value; });
    num.addEventListener('input', () => { const L = BattleCore.league(Math.max(0, Math.floor(Number(num.value) || 0))); for (const o of sel.options) o.selected = o.dataset.id === L.id; });
    const buildLine = r => {
      if (!r.ok) return [why(r.regions && r.regions[0] ? r.regions[0] : r), 'bad'];
      const ok = r.regions.filter(x => x.ok), where = ok.length > 1 ? ` in ${ok.length} regions` : '';
      return [`Placed ${nf(r.placed)} buildings and ${nf(r.defences)} defences${where}. Defence score ${r.score == null ? '?' : r.score}/100.${r.fails ? ` ${r.fails} could not be placed.` : ''} Undo available.`, r.fails ? 'warn' : 'good'];
    };
    root.addEventListener('click', e => {
      const btn = e.target.closest('[data-at]'); if (!btn || btn.disabled || !allowed()) return;
      const at = btn.dataset.at, name = (Sim.state && Sim.state.name) || `this ${town}`;
      if (at === 'no') { pending = null; askBox.hidden = true; return; }
      if (at === 'yes') { const fn = pending; pending = null; if (fn) run(fn); return; }
      if (at === 'fort') {
        const fw = Fort.word().toLowerCase();
        ask(`Build the best ${fw}? It is made as large as your town level allows and everything is placed at the top level, on the layout that holds best against three standard raids. Your ${town} is not touched. The ${fw} you have now is kept, and Undo brings it back.`, 'Yes, build it',
          async () => {
            say('Working…');
            const r = await buildFort({ onStep: t => say(t + '…') });
            if (!r.ok) { say(why(r), 'bad'); return; }
            const t = `Built your ${fw}: ${r.size} × ${r.size}, ${nf(r.placed)} pieces and buildings at the top level. Strength ${r.score}/100 (a raid of your level wins ${r.stars} star${r.stars === 1 ? '' : 's'}, ${r.pct}%).${r.top ? '' : ` Town level ${r.town}: a larger ${town} allows a larger ${fw}.`}${r.fails ? ` ${r.fails} could not be placed.` : ''} Undo available.`;
            say(t + ' Sending it to your account…', r.fails ? 'warn' : 'good');
            const sv = await toServer({ base: true, onWait: secs => say(t + ` The account service takes one upload a minute: sending your ${fw} in ${secs} s…`, '') });
            say(t + serverNote(sv), sv.where === 'account' && !(sv.save && sv.base) ? 'warn' : r.fails ? 'warn' : 'good');
          });
      } else if (at === 'build' || at === 'build-all') {
        const all = at === 'build-all';
        ask(`${all ? `Rebuild every region you own` : `Rebuild ${name}`}? The ${town} that stands now is taken down and the best base is built in its place: every building at level 3, the strongest defences. Your ${town} is kept first, and Undo brings it back.`, 'Yes, build it',
          async () => {
            say('Working…'); const r = await build({ all, onStep: t => say(t + '…') }); const [t, k] = buildLine(r);
            if (!r.ok) { say(t, k); return; }
            say(t + ' Sending it to your account…', k);
            const sv = await toServer({ base: true, onWait: secs => say(t + ` The account service takes one town a minute: sending your battle base in ${secs} s…`, '') });
            say(t + serverNote(sv), sv.where === 'account' && !(sv.save && sv.base) ? 'warn' : k);
          });
      } else if (at === 'undo') {
        const B = Meta.profile.admin && Meta.profile.admin.backup; if (!B) { say(WHY.none, 'bad'); return; }
        ask(`Put back your ${town}, army and wallet as they were on ${when(B.at)}? What was built since then in those regions is removed.`, 'Yes, restore it',
          async () => {
            const r = undo(); if (!r.ok) { say(why(r), 'bad'); return; }
            const t = `Restored your ${town} from ${when(r.at)}.`;
            say(t + ' Sending it to your account…', 'good');
            const sv = await toServer({ base: true, onWait: secs => say(t + ` The account service takes one town a minute: sending your battle base in ${secs} s…`, '') });
            say(t + serverNote(sv), sv.where === 'account' && !(sv.save && sv.base) ? 'warn' : 'good');
          });
      } else if (at === 'army') {
        ask('Raise every unit and hero to the highest level this town allows and fill the camp?', 'Yes, max it',
          async () => {
            const r = maxArmy(); if (!r.ok) { say(why(r), 'bad'); return; }
            const t = `Army ready: units at level ${r.cap}${r.top ? '' : ` (town level ${r.town}; build the best base for level ${R().maxUnitLevel})`}, camp ${r.space} of ${r.room}.`;
            say(t + ' Sending it to your account…', r.top ? 'good' : 'warn');
            const sv = await toServer({ base: false });
            say(t + serverNote(sv), sv.where === 'account' && !sv.save ? 'warn' : r.top ? 'good' : 'warn');
          });
      } else if (at === 'league') {
        const t = Math.floor(Number(num.value)), L = Number.isFinite(t) && t >= 0 ? BattleCore.league(Math.min(t, TROPHY_MAX)) : null;
        if (!L || t > TROPHY_MAX) { say(WHY.range, 'bad'); return; }
        const passEl = root.querySelector('#adm-pass2');
        ask(`Set your trophies to ${nf(t)} (${L.name})?`, 'Yes, set it', async () => {
          say('Working…');
          const r = await setLeague(t, { pass: passEl && !Admin.hasProof() ? passEl.value : '' });
          if (passEl) passEl.value = '';
          const row = root.querySelector('#adm-pass-row'); if (row) row.hidden = Admin.hasProof();
          if (!r.ok && (r.why === 'need-passphrase' || r.why === 'passphrase') && passEl) { try { passEl.focus({ preventScroll: true }); row.scrollIntoView({ block: 'nearest' }); } catch (e) { /* no focus: fine */ } }
          say(r.ok ? `You are in ${r.league.name} with ${nf(r.trophies)} trophies${r.where === 'account' ? ' (set on your account)' : ' (set in this save)'}.` : why(r), r.ok ? 'good' : 'bad');
        });
      } else if (at === 'key') {
        const passEl = root.querySelector('#adm-pass2');
        run(async () => {
          if (!Admin.hasProof() && !(passEl && passEl.value && await Admin.learn(passEl.value))) { say(WHY['need-passphrase'], 'bad'); return; }
          if (passEl) passEl.value = '';
          const row = root.querySelector('#adm-pass-row'); if (row) row.hidden = Admin.hasProof();
          const ok = await Admin.copyServerKey();
          say(ok ? 'Server key copied. Paste it when wrangler asks for ADMIN_PROOF_KEY.' : 'The browser would not copy it. Try again from a desktop browser.', ok ? 'good' : 'bad');
        });
      }
    });
    sync();
    return true;
  }

  return { open, build, buildFort, undo, maxArmy, setLeague, toServer, verify, scoreNow, rivalScores, leagues, hasBackup, plan, get busy() { return busy; }, LEVEL, TROPHY_MAX };
})();
