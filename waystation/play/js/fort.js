// ============================================================
// BUILD THE AGES / PORT SOLACE — fort.js: the battle base a player builds apart from the town (BATTLES.md section 21).
// The owner, 2026-12-08: "you should have your normal base, and then you should also have like a battle base ... build
// walls, build defenses, build different buildings for it ... the defensive base will be separate from your main normal
// base." Raiders meet the fort, never the town: the town's grid, buildings and land are not touched by anything here.
//
// The fort is its own square grid (9 x 9 at fort level 1 to 15 x 15 at level 5), kept in the save as
// profile.battle.fort = { v, lvl, at: { "r,c": { id, lvl } }, spare: [{ id, lvl }], guide, paid, test, best, heldDay, from, made }.
//   buildings  keep (the hub: one star), barracks (army space for the player's own attacks), store (a storehouse: a target
//              that counts toward the raider's percent; nothing in it is ever taken), watch (a watchtower: the armed post)
//   pieces     the five defence pieces of the town before (wall, tower, artillery, trap, guard), by the same rules and prices
//   gate       an opening in a wall: open ground to the battle core (raiders walk through it), drawn as a gateway
// What the battle core and the account Worker see is base(): { fort: 1, rows, cols, level (the town level), buildings, def }.
//
// Migration (once, on load): a save from before has its pieces in the town (profile.battle.def). They move into a new fort
// laid out round the town's own centre: the pieces keep their places relative to the town centre, the town centre becomes
// the keep, the security post, storehouse and houses nearest it become a watchtower, storehouses and the barracks, and
// whatever does not fit waits in `spare` (placed again for nothing). The town keeps every building, its grid is never
// changed; its pieces are kept in profile.battle.defTown (never drawn, never sent) and profile.battle.def is emptied, so the
// town screen shows no battle clutter and its land is free again.
//
// No Math.random and no clock in the planner or the strength: the same fort always gets the same answer.
// Loaded only with battles on (after battle.js). Exports (global): Fort
// ============================================================
'use strict';

const Fort = (() => {
  const on = typeof Battle !== 'undefined' && !!Battle && !!Battle.on && typeof BattleCore !== 'undefined';
  if (!on) return { on: false, fixup() { }, tick() { }, ready() { return false; }, base() { return null; }, norm() { return null; }, armySpace() { return 0; } };

  const BC = BattleCore, R = BC.rules;
  const FC = (typeof BATTLE !== 'undefined' && BATTLE && BATTLE.fort) || {};
  const SIZE = [9, 11, 12, 13, 15], MAX_LEVEL = 5;
  const KINDS = ['keep', 'barracks', 'store', 'watch'], PIECES = ['wall', 'tower', 'artillery', 'trap', 'guard'];
  const ITEMS = KINDS.concat(PIECES, ['gate']);
  const CORE = { keep: 'hub', barracks: 'habitat', store: 'warehouse', watch: 'security' };
  const KIND_OF = { hub: 'keep', habitat: 'barracks', warehouse: 'store', security: 'watch' };
  // How many may stand, by fort level (never more than BattleCore.rules.fort allows at the town level; pieces follow the
  // town level as before). A world may set its own in BATTLE.fort.limits.
  const LIMITS = Object.assign({ keep: [1, 1, 1, 1, 1], barracks: [1, 1, 1, 1, 1], store: [1, 2, 3, 4, 4], watch: [0, 1, 1, 2, 3], gate: [1, 2, 2, 3, 4] }, FC.limits || {});
  // Prices in thousandths of the world's price for one tier 1 building (as the core prices pieces), by level. The keep and
  // the barracks come with the fort; raising them costs. Expanding the fort to level 2 to 5.
  const COST = Object.assign({ keep: [0, 4000, 9000], barracks: [0, 3000, 7000], store: [800, 1600, 3000], watch: [1800, 3500, 6000], gate: [0] }, FC.cost || {});
  const EXPAND = FC.expand || [0, 3000, 8000, 16000, 30000];
  const PERMANENT = { keep: true, barracks: true };
  // what the fort pays (the account Worker's PAY.heldMedals, setupHours, setupShieldHours: change both together)
  const FORT_PAY = { heldMedals: 3, setupHours: 1, setupShieldHours: 8 };
  const SEEDS = [0x5EED01, 0x5EED02, 0x5EED03];

  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const int = (v, lo, hi, d) => { const n = Math.floor(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
  const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
  const key = (r, c) => r + ',' + c;
  const cellOf = k => { const i = k.indexOf(','); return { r: +k.slice(0, i), c: +k.slice(i + 1) }; };
  const now = () => Meta.now();
  const emit = (what, d) => { S.ver++; Sim.emit('battle', Object.assign({ kind: 'fort', what }, d || {})); };
  const S = { ver: 1, cache: {}, testT: 0, setupAt: 0, setupTries: 0 };
  const P = () => (Meta.profile && Meta.profile.battle && Meta.profile.battle.fort) || null;
  const cached = (k, fn) => { const c = S.cache[k]; if (c && c.ver === S.ver) return c.v; const v = fn(); S.cache[k] = { ver: S.ver, v }; return v; };

  // ---------------------------------------------------------------- words
  const W = (k, d) => { const n = FC.names && FC.names[k]; return typeof n === 'string' && n ? n : d; };
  const DEFAULT_NAMES = { keep: 'Keep', barracks: 'Barracks', store: 'Storehouse', watch: 'Watch Post', gate: 'Gate', fort: 'Fort' };
  function nameOf(id) {
    if (own(DEFAULT_NAMES, id)) return W(id, DEFAULT_NAMES[id]);
    const d = typeof BATTLE !== 'undefined' && BATTLE.defences && BATTLE.defences[id];
    return (d && d.name) || id;
  }
  const word = () => W('fort', 'Fort');
  const TEXT = {
    keep: 'The heart of the fort. A raider who brings it down wins a star. From level 2 it shoots back.',
    barracks: 'Where your army camps: each level adds room for more soldiers in your own attacks.',
    store: 'Raiders count it toward their percent. Nothing in it is ever taken: it is a target to keep behind your walls.',
    watch: 'An armed post: it shoots raiders within its reach, one at a time.',
    gate: 'An opening in your wall. Raiders can walk through it, so lay traps behind it.',
  };
  const textOf = id => (FC.text && FC.text[id]) || TEXT[id] || '';
  const pictureOf = id => (CORE[id] && FC.pictures && FC.pictures[CORE[id]]) || CORE[id] || id;   // the module picture a fort building wears

  // ---------------------------------------------------------------- the save
  function fresh() { return { v: 1, lvl: 1, at: {}, spare: [], guide: 0, paid: 0, test: null, best: 0, heldDay: '', from: 'new', made: 0 }; }
  const sideOf = lvl => SIZE[int(lvl, 1, MAX_LEVEL, 1) - 1];
  const levelCapOf = id => (PIECES.includes(id) ? R.maxDefLevel : id === 'gate' ? 1 : 3);
  // Called from Battle.fixup on every load, import and cloud pull (after profile.battle is cleaned). p: the profile.
  function fixup(p, t) {
    const b = p.battle; if (!isObj(b)) return;
    let made = false;
    if (!isObj(b.fort)) { b.fort = fresh(); b.fort.made = t || Date.now(); made = true; }
    const f = b.fort, F = fresh();
    for (const k of Object.keys(F)) if (typeof f[k] !== typeof F[k] || (Array.isArray(F[k]) !== Array.isArray(f[k])) || (isObj(F[k]) && !isObj(f[k]))) f[k] = F[k];
    f.lvl = int(f.lvl, 1, MAX_LEVEL, 1); f.guide = f.guide === 1 || f.guide === 2 ? f.guide : 0; f.paid = f.paid === 1 ? 1 : 0;
    f.best = int(f.best, 0, 100, 0);
    if (f.test !== null && !isObj(f.test)) f.test = null;
    const n = sideOf(f.lvl), seen = { keep: 0, barracks: 0 };
    for (const k of Object.keys(f.at)) {
      const x = /^(\d{1,2}),(\d{1,2})$/.exec(k), d = f.at[k];
      if (!x || !isObj(d) || !ITEMS.includes(d.id) || +x[1] >= n || +x[2] >= n) { delete f.at[k]; continue; }
      if (own(seen, d.id) && seen[d.id]++ > 0) { delete f.at[k]; continue; }   // one keep, one barracks
      d.lvl = int(d.lvl, 1, levelCapOf(d.id), 1);
    }
    f.spare = f.spare.filter(s => isObj(s) && PIECES.includes(s.id)).map(s => ({ id: s.id, lvl: int(s.lvl, 1, R.maxDefLevel, 1) })).slice(0, 400);
    // pieces in the town: from before the fort (a fresh fort takes them over), or put there since by an older copy of the game
    const town = pieceList(b.def);
    if (made && (town.length || b.seen)) migrate(p, f, t);
    else if (town.length) { for (const d of town) f.spare.push({ id: d.id, lvl: d.lvl }); archive(b); }
    S.ver++;
    return f;
  }
  function pieceList(def) {
    const out = [];
    if (!isObj(def)) return out;
    for (const sid of Object.keys(def)) { const m = def[sid]; if (!isObj(m)) continue; for (const k of Object.keys(m)) { const d = m[k], x = /^(\d{1,3}),(\d{1,3})$/.exec(k); if (x && isObj(d) && PIECES.includes(d.id)) out.push({ sid, r: +x[1], c: +x[2], id: d.id, lvl: int(d.lvl, 1, R.maxDefLevel, 1) }); } }
    return out;
  }
  // the town's pieces are kept aside, never drawn and never sent (an older copy of the game finds an empty town)
  function archive(b) {
    const keep = isObj(b.defTown) ? b.defTown : {};
    for (const sid of Object.keys(b.def || {})) { const m = b.def[sid]; if (!isObj(m) || !Object.keys(m).length) continue; keep[sid] = Object.assign(isObj(keep[sid]) ? keep[sid] : {}, JSON.parse(JSON.stringify(m))); }
    b.defTown = keep; b.def = {};
  }
  // a town base as battle.js builds one, for the town level at migration (the profile may not be Meta.profile yet)
  function townLevelOf(st) {
    if (!st || !Array.isArray(st.grid) || !st.grid.length) return 1;
    const buildings = [];
    for (let r = 0; r < st.grid.length; r++) for (let c = 0; c < st.grid[r].length; c++) { const m = st.grid[r][c]; if (!m) continue; const cell = st.cells && st.cells[key(r, c)]; buildings.push({ id: m.id, r, c, lvl: int(cell && cell.lvl, 1, 3, 1) }); }
    try { return BC.normalizeBase({ rows: st.grid.length, cols: st.grid[0].length, level: int(st.level, 1, R.maxTownLevel, 1), buildings, def: [] }).level; } catch (e) { return int(st.level, 1, MAX_LEVEL, 1); }
  }
  function migrate(p, f, t) {
    const b = p.battle, town = pieceList(b.def), sectors = isObj(p.sectors) ? p.sectors : {};
    // the town that fought: the one with the most pieces, else the one battle.js would pick (the active one at level 3+, else the biggest)
    const by = {}; for (const d of town) by[d.sid] = (by[d.sid] || 0) + 1;
    let sid = Object.keys(by).sort((a, c) => by[c] - by[a] || (a === p.activeSector ? -1 : c === p.activeSector ? 1 : a < c ? -1 : 1))[0];
    if (!sid || !sectors[sid]) { sid = p.activeSector; let best = townLevelOf(sectors[sid]); if (best < R.battleFrom) for (const id of Object.keys(sectors)) { const l = townLevelOf(sectors[id]); if (l > best) { best = l; sid = id; } } }
    const st = sectors[sid], T = townLevelOf(st), L = int(T, 1, MAX_LEVEL, 1), n = sideOf(L), m = n >> 1;
    f.lvl = L; f.at = {}; f.from = 'migrated'; f.migratedAt = t || Date.now(); f.migratedFrom = sid || '';
    let hub = null;
    if (st && Array.isArray(st.grid)) for (let r = 0; r < st.grid.length && !hub; r++) for (let c = 0; c < st.grid[r].length; c++) if (st.grid[r][c] && st.grid[r][c].id === 'hub') { hub = { r, c }; break; }
    const lvlAt = (r, c) => int(st && st.cells && st.cells[key(r, c)] && st.cells[key(r, c)].lvl, 1, 3, 1);
    const cap = Math.min(3, L), room = id => Math.min(LIMITS[id][L - 1], (R.fort.buildings[CORE[id]] || [])[Math.min(T, R.maxTownLevel) - 1] || 0);
    const count = id => Object.values(f.at).filter(d => d.id === id).length;
    if (hub) {
      const r0 = hub.r - m, c0 = hub.c - m, inside = (r, c) => r >= 0 && c >= 0 && r < n && c < n;
      f.at[key(m, m)] = { id: 'keep', lvl: Math.min(cap, lvlAt(hub.r, hub.c)) };
      // the town's pieces where they stood round the town centre
      for (const d of town) {
        const r = d.r - r0, c = d.c - c0;
        if (d.sid === sid && inside(r, c) && !f.at[key(r, c)]) f.at[key(r, c)] = { id: d.id, lvl: d.lvl };
        else f.spare.push({ id: d.id, lvl: d.lvl });
      }
      // the town's own buildings nearest its centre become the fort's: the armed post a watchtower, storehouses storehouses,
      // houses the barracks, then any other near building a storehouse, while the fort level allows
      const near = [];
      for (let r = 0; r < st.grid.length; r++) for (let c = 0; c < st.grid[r].length; c++) { const x = st.grid[r][c]; if (!x || x.id === 'hub') continue; const fr = r - r0, fc = c - c0; if (inside(fr, fc) && !f.at[key(fr, fc)]) near.push({ id: x.id, r: fr, c: fc, d: Math.abs(r - hub.r) + Math.abs(c - hub.c), lvl: lvlAt(r, c) }); }
      near.sort((a, c) => a.d - c.d || a.r - c.r || a.c - c.c);
      const take = (want, as) => { for (const x of near) { if (x.used || (want && x.id !== want) || count(as) >= room(as) || f.at[key(x.r, x.c)]) continue; f.at[key(x.r, x.c)] = { id: as, lvl: Math.min(cap, x.lvl) }; x.used = true; } };
      take('security', 'watch'); take('warehouse', 'store');
      for (const want of ['habitat', 'quarters']) if (!count('barracks')) take(want, 'barracks');
      take(null, 'store');
    } else f.at[key(m, m)] = { id: 'keep', lvl: 1 };
    // a barracks and a storehouse at least, beside the keep
    for (const id of ['barracks', 'store']) if (!count(id) && room(id) > 0) { const q = nearestFree(f, n, m, m); if (q) f.at[key(q.r, q.c)] = { id, lvl: 1 }; }
    archive(b);
  }
  function nearestFree(f, n, r0, c0, avoid) {
    let best = null, bd = 1e9;
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) { if (f.at[key(r, c)] || (avoid && avoid.has(key(r, c)))) continue; const d = Math.max(Math.abs(r - r0), Math.abs(c - c0)) * 100 + Math.abs(r - r0) + Math.abs(c - c0); if (d < bd) { bd = d; best = { r, c }; } }
    return best;
  }

  // ---------------------------------------------------------------- reading the fort
  const level = () => (P() ? P().lvl : 1);
  const side = () => sideOf(level());
  const townLevel = () => Battle.townLevel();
  const items = () => { const f = P(); if (!f) return []; return Object.keys(f.at).map(k => Object.assign(cellOf(k), { id: f.at[k].id, lvl: f.at[k].lvl })); };
  const at = (r, c) => { const f = P(); return f ? f.at[key(r, c)] || null : null; };
  const hasKeep = () => items().some(d => d.id === 'keep');
  function counts() { const n = {}; for (const id of ITEMS) n[id] = 0; for (const d of items()) n[d.id]++; return n; }
  function spareOf(id) { const f = P(); return f ? f.spare.filter(s => s.id === id).length : 0; }
  function limit(id) {
    const T = townLevel(), L = level();
    if (PIECES.includes(id)) return R.defCount[id][T - 1];
    if (!LIMITS[id]) return 0;
    const mine = LIMITS[id][L - 1];
    return CORE[id] ? Math.min(mine, R.fort.buildings[CORE[id]][T - 1]) : mine;
  }
  const levelCap = id => (PIECES.includes(id) ? R.defLevelCap[townLevel() - 1] : id === 'gate' ? 1 : Math.min(3, level()));
  // prices: the core's thousandths times the world's tier 1 price times the region's multiplier, rounded like every price
  const tidy = v => (v >= 1000 ? Math.round(v / 50) * 50 : v >= 100 ? Math.round(v / 5) * 5 : Math.max(1, Math.round(v)));
  const priceOf = pm => (pm > 0 ? tidy(pm / 1000 * Battle.refPrice() * Sim.priceMul(Sim.state)) : 0);
  function cost(id, lvl) {
    lvl = lvl || 1;
    if (PIECES.includes(id)) return Battle.defCost(id, lvl);
    const t = COST[id]; return t && t[lvl - 1] != null ? priceOf(t[lvl - 1]) : 0;
  }
  const money = () => (Sim.state ? Sim.state.credits : 0);
  function pay(n, why) { if (!n) return true; const s = Sim.state; if (!s || s.credits < n) return false; s.credits -= n; Sim.earn(-n, why || 'fort'); Meta._syncWallet(); return true; }
  function refund(n) { if (n > 0) Meta.addCredits(n, 'fort'); }
  const refundOf = d => { let n = 0; for (let l = 1; l <= d.lvl; l++) n += cost(d.id, l); return Math.round(n * 0.5); };

  // ---------------------------------------------------------------- what the core sees
  function base() {
    const f = P(); if (!f) return null;
    const n = sideOf(f.lvl), buildings = [], def = [];
    for (const d of items()) { if (CORE[d.id]) buildings.push({ id: CORE[d.id], r: d.r, c: d.c, lvl: d.lvl }); else if (PIECES.includes(d.id)) def.push({ id: d.id, r: d.r, c: d.c, lvl: d.lvl }); }
    if (!buildings.some(b => b.id === 'hub')) return null;
    return { fort: 1, rows: n, cols: n, level: townLevel(), buildings, def };
  }
  const norm = () => cached('norm', () => { const b = base(); if (!b) return null; try { return BC.normalizeBase(b); } catch (e) { return null; } });
  const ready = () => !!norm();
  const armySpace = () => BC.fortSpace(norm());
  // the keep walled in, towers: { keep, closed, towers }
  const shape = () => cached('shape', () => { const b = base(); if (!b) return { keep: false, closed: false, towers: 0 }; try { return BC.fortShape(b); } catch (e) { return { keep: true, closed: false, towers: 0 }; } });
  // a base of the fort for the view (the editor may show one with no keep yet): the items as the view draws them
  function display() {
    const f = P(), n = sideOf(level()), b = base();
    return { rows: n, cols: n, level: townLevel(), fort: 1, buildings: items().filter(d => CORE[d.id]).map(d => ({ id: CORE[d.id], r: d.r, c: d.c, lvl: d.lvl })), def: items().filter(d => PIECES.includes(d.id)).map(d => ({ id: d.id, r: d.r, c: d.c, lvl: d.lvl })), gates: items().filter(d => d.id === 'gate').map(d => ({ r: d.r, c: d.c })), complete: !!b, spare: f ? f.spare.length : 0 };
  }

  // ---------------------------------------------------------------- changing it
  const changed = (what, d) => { Meta._dirty(); Sim.emit('change'); emit(what, d); checkGuide(); scheduleTest(); };
  function canPlace(id, r, c) {
    if (!ITEMS.includes(id)) return { ok: false, why: 'unknown' };
    const n = side();
    if (!(r >= 0 && c >= 0 && r < n && c < n)) return { ok: false, why: 'off' };
    const here = at(r, c);
    if (here && !(id === 'gate' && here.id === 'wall')) return { ok: false, why: 'taken' };
    if (counts()[id] >= limit(id)) return { ok: false, why: limit(id) ? 'count' : 'level' };
    const free = PIECES.includes(id) && spareOf(id) > 0;
    if (!free && money() < cost(id, 1)) return { ok: false, why: 'money', need: cost(id, 1) - money() };
    return { ok: true, free };
  }
  // id on an empty cell; a gate on a wall turns that length of wall into an opening (half its price back, as a removal)
  function place(id, r, c) {
    const chk = canPlace(id, r, c); if (!chk.ok) return chk;
    const f = P(); let spent = 0, lvl = 1, back = 0;
    if (chk.free) { const i = f.spare.map((s, j) => [s, j]).filter(x => x[0].id === id).sort((a, b) => b[0].lvl - a[0].lvl)[0][1]; lvl = f.spare[i].lvl; f.spare.splice(i, 1); }
    else { spent = cost(id, 1); if (!pay(spent, 'defences')) return { ok: false, why: 'money' }; }
    if (id === 'gate' && at(r, c)) { back = refundOf(at(r, c)); refund(back); }
    f.at[key(r, c)] = { id, lvl };
    changed('place', { id, r, c });
    return { ok: true, cost: spent, free: !!chk.free, refund: back };
  }
  function move(r, c, r2, c2) {
    const f = P(), d = at(r, c); if (!d) return { ok: false, why: 'none' };
    if (r === r2 && c === c2) return { ok: true };
    const n = side(); if (!(r2 >= 0 && c2 >= 0 && r2 < n && c2 < n)) return { ok: false, why: 'off' };
    if (at(r2, c2)) return { ok: false, why: 'taken' };
    delete f.at[key(r, c)]; f.at[key(r2, c2)] = d;
    changed('move', { id: d.id, r: r2, c: c2, from: { r, c } });
    return { ok: true };
  }
  function upgradeInfo(r, c) {
    const d = at(r, c); if (!d) return null;
    const top = levelCapOf(d.id);
    if (d.lvl >= top) return { lvl: d.lvl, max: true };
    const cap = levelCap(d.id);
    if (d.lvl >= cap) return { lvl: d.lvl, next: d.lvl + 1, money: cost(d.id, d.lvl + 1), locked: true, by: PIECES.includes(d.id) ? 'town' : 'fort', need: PIECES.includes(d.id) ? R.defLevelCap.findIndex(x => x > d.lvl) + 1 : d.lvl + 1 };
    return { lvl: d.lvl, next: d.lvl + 1, money: cost(d.id, d.lvl + 1) };
  }
  function upgrade(r, c) {
    const d = at(r, c), u = upgradeInfo(r, c); if (!d) return { ok: false, why: 'none' };
    if (u.max) return { ok: false, why: 'max' };
    if (u.locked) return { ok: false, why: u.by, need: u.need };
    if (money() < u.money) return { ok: false, why: 'money', need: u.money - money() };
    pay(u.money, 'defences'); d.lvl = u.next;
    changed('upgrade', { id: d.id, r, c, lvl: d.lvl });
    return { ok: true, lvl: d.lvl, cost: u.money };
  }
  function remove(r, c) {
    const f = P(), d = at(r, c); if (!d) return { ok: false, why: 'none' };
    if (PERMANENT[d.id]) return { ok: false, why: 'permanent' };
    const back = refundOf(d);
    delete f.at[key(r, c)]; refund(back);
    changed('remove', { id: d.id, r, c });
    return { ok: true, refund: back };
  }
  // the whole fort a quarter turn clockwise (the fort is square): pieces keep their levels, nothing is paid
  function turn() {
    const f = P(), n = side(), next = {};
    for (const k of Object.keys(f.at)) { const q = cellOf(k); next[key(q.c, n - 1 - q.r)] = f.at[k]; }
    f.at = next; changed('turn');
    return { ok: true };
  }
  // fort level: a larger square, up to the town level; what stands moves out with the middle
  function expandInfo() {
    const L = level(); if (L >= MAX_LEVEL) return { lvl: L, max: true };
    const need = L + 1, T = townLevel();
    return { lvl: L, next: need, money: priceOf(EXPAND[need - 1]), size: sideOf(need), locked: T < need ? need : 0 };
  }
  function expand() {
    const u = expandInfo(); if (u.max) return { ok: false, why: 'max' };
    if (u.locked) return { ok: false, why: 'town', need: u.locked };
    if (money() < u.money) return { ok: false, why: 'money', need: u.money - money() };
    pay(u.money, 'defences');
    const f = P(), d = (sideOf(u.next) - side()) >> 1, next = {};
    for (const k of Object.keys(f.at)) { const q = cellOf(k); next[key(q.r + d, q.c + d)] = f.at[k]; }
    f.at = next; f.lvl = u.next;
    changed('expand', { lvl: f.lvl });
    return { ok: true, lvl: f.lvl, cost: u.money };
  }
  function reach(id) {
    const T = CORE[id] ? BC.DEFENCES[CORE[id]] : BC.DEFENCES[id]; if (!T) return null;
    const max = T.range || T.sight || T.trigger || 0;
    return max ? { max: max / 1000, min: (T.min || 0) / 1000 } : null;
  }

  // ---------------------------------------------------------------- the first setup, guided (three steps and a reward)
  // 1 raise the keep, 2 close a ring of wall round it, 3 place a tower. Once done: a shield and an hour of income, once.
  function guide() {
    const f = P(); if (!f || f.guide === 2 || (f.guide === 1 && f.paid)) return null;
    const sh = shape(), towersAllowed = limit('tower') > 0;
    const steps = { keep: sh.keep, closed: sh.keep && sh.closed, tower: sh.towers > 0 };
    const step = !steps.keep ? 1 : !steps.closed ? 2 : !steps.tower ? 3 : 4;
    return Object.assign({ step, done: step === 4, towersAllowed, paying: f.guide === 1 && !f.paid }, steps);
  }
  function guideSkip() { const f = P(); if (!f || f.guide) return false; f.guide = 2; Meta._dirty(); emit('guide', { skipped: true }); return true; }
  function checkGuide() {
    const f = P(); if (!f || f.guide || !Battle.unlocked()) return;
    const g = guide(); if (!g || !g.done) return;
    f.guide = 1; Meta._dirty();
    emit('guide', { done: true });
    payGuide();
  }
  // signed out: paid here at once. Signed in: the account Worker checks the stored fort and pays (a gift and the shield);
  // the base goes first. A refusal because the stored fort lags behind is asked again in a while (tick).
  async function payGuide() {
    const f = P(); if (!f || f.guide !== 1 || f.paid) return;
    const b = Meta.profile.battle;
    if (!Battle.signedIn()) {
      f.paid = 1;
      b.shieldUntil = Math.max(b.shieldUntil || 0, now() + FORT_PAY.setupShieldHours * 3600e3);
      const money = Math.round(Math.max(FORT_PAY.setupHours * 60 * Meta.totalRate(), FORT_PAY.setupHours * 5000 * Sim.priceMul()));
      if (money > 0) Meta.addCredits(money, 'fort');
      Meta._dirty(); Meta.save();
      emit('reward', { money, shieldHours: FORT_PAY.setupShieldHours, local: true });
      return;
    }
    if (S.paying) return;
    S.paying = true; S.setupAt = now(); S.setupTries++;
    try {
      const up = await Battle.pushBaseNow({ wait: true });
      const a = typeof Account !== 'undefined' && Account && typeof Account.battleFortSetup === 'function' ? Account : null;
      if (!a) { f.paid = 1; Meta._dirty(); return; }      // an older account service: nothing to ask; the fort is built all the same
      let r = null; try { r = await a.battleFortSetup({ playerId: Meta.profile.playerId }); } catch (e) { r = null; }
      if (P() !== f) return;
      if (r && r.ok !== false) {
        f.paid = 1;
        if (Number(r.shieldUntil) > 0) b.shieldUntil = Math.max(b.shieldUntil || 0, Number(r.shieldUntil));
        Meta._dirty(); Meta.save();
        if (typeof Gifts !== 'undefined' && Gifts && typeof Gifts.checkNow === 'function') Gifts.checkNow({ again: true });
        emit('reward', { shieldHours: FORT_PAY.setupShieldHours, viaGift: true, duplicate: !!r.duplicate, pushed: !!(up && up.ok) });
      } else if (r && r.status >= 400 && r.status < 500 && r.status !== 409 && r.status !== 429 && r.status !== 401) { f.paid = 1; Meta._dirty(); }   // a refusal it will repeat
    } finally { S.paying = false; }
  }

  // ---------------------------------------------------------------- strength: the real battle core against the fort
  // Three standard raids of the player's own town level and league (every unit at the level a raider of the player's
  // trophies brings, never above what the town level allows; both heroes when the town level allows them), played the way Battle.autoCommands plays a careful attack, on fixed seeds. The score is the owner
  // tools' own (ui/admin-base.js): 100 when no raid wins a star or destroys anything, 0 for three stars and everything.
  const raidLevel = L => Math.max(1, Math.min(R.unitLevelCap[L - 1], 1 + Math.floor((Battle.trophies || 0) / 400)));
  function armies(L, unitLvl) {
    L = int(L || townLevel(), 1, R.maxTownLevel, 1);
    const SP = {}, RO = BC.ROLES, space = R.armySpace[L - 1], lvl = unitLvl || raidLevel(L);
    for (const r of Object.keys(RO)) SP[r] = RO[r].space;
    const usedBy = a => Object.keys(a).reduce((n, r) => n + a[r] * SP[r], 0);
    const mixed = () => { const a = { shield: Math.floor(space * 0.2 / SP.shield), cavalry: Math.max(1, Math.round(space * 0.2 / SP.cavalry)), breaker: Math.max(2, Math.round(space * 0.08 / SP.breaker)), siege: 1, healer: 1 }; const left = space - usedBy(a); a.ranged = Math.floor(left * 0.45); a.raider = Math.floor(left * 0.2); a.line = left - a.ranged - a.raider; return a; };
    const assault = () => { const a = { shield: Math.floor(space * 0.2 / SP.shield), cavalry: Math.floor(space * 0.38 / SP.cavalry), healer: 1 }; const left = space - usedBy(a); a.ranged = Math.floor(left * 0.6); a.line = left - a.ranged; return a; };
    const strike = () => { const a = { cavalry: Math.floor(space * 0.55 / SP.cavalry) }; const left = space - usedBy(a); a.ranged = Math.floor(left * 0.4); a.line = left - a.ranged; return a; };
    const heroes = ['hero1', 'hero2'].filter(h => L >= R.heroFrom[h]);
    return [['mixed', mixed()], ['assault', assault()], ['strike', strike()]].map(([name, units]) => {
      const levels = {}; for (const r of Object.keys(units)) { if (!(units[r] > 0)) delete units[r]; else levels[r] = lvl; }
      for (const h of heroes) levels[h] = lvl;
      return { name, army: { units, levels, heroes: heroes.slice() } };
    });
  }
  const scoreOf = runs => Math.round(runs.reduce((n, x) => n + (3 - x.stars) / 3 * 60 + (100 - x.pct) * 0.4, 0) / Math.max(1, runs.length));
  function attackBase(b, set, L, from) {
    const runs = [];
    for (let i = 0; i < set.length; i++) {
      const a = set[i], seed = SEEDS[(i + (from || 0)) % SEEDS.length];
      let commands = [], res = { stars: 3, pct: 100 };
      try { commands = Battle.autoCommands(b, a.army, seed, L); res = BC.replay({ base: b, army: a.army, seed, commands, townLevel: L }); } catch (e) { /* a fort the core will not take: the worst */ }
      runs.push({ name: a.name, stars: res.stars, pct: res.pct, hubDown: !!res.hubDown, seed, army: a.army, commands });
    }
    return runs;
  }
  // -> { score, stars (the most a raid won), pct (the most destroyed), runs, word, sig } ; null without a keep
  function test() {
    const n = norm(); if (!n) return null;
    const sig = JSON.stringify(n) + '|' + raidLevel(n.level);
    if (S.last && S.last.sig === sig) return S.last;
    return keepTest(n, sig, attackBase(n, armies(n.level), n.level));
  }
  // The same, a raid at a time between frames (the meter after a change: three whole battles at once would hold a slow
  // phone's screen still for most of a second). Resolves to what test() gives, or null when the fort changed meanwhile.
  async function testSoon() {
    const n = norm(); if (!n) return null;
    const sig = JSON.stringify(n) + '|' + raidLevel(n.level);
    if (S.last && S.last.sig === sig) return S.last;
    const set = armies(n.level), runs = [];
    for (let i = 0; i < set.length; i++) {
      await yieldNow();
      const now = norm(); if (!now || JSON.stringify(now) + '|' + raidLevel(now.level) !== sig) return null;
      runs.push(attackBase(n, [set[i]], n.level, i)[0]);
    }
    return keepTest(n, sig, runs);
  }
  function keepTest(n, sig, runs) {
    const score = scoreOf(runs);
    const out = { sig, score, stars: Math.max.apply(null, runs.map(x => x.stars)), pct: Math.max.apply(null, runs.map(x => x.pct)), runs, word: wordOf(score), level: n.level, unitLevel: raidLevel(n.level) };
    S.last = out;
    const f = P(); f.test = { sig, score: out.score, stars: out.stars, pct: out.pct, at: now() }; f.best = Math.max(f.best || 0, score);
    Meta._dirty(); emit('strength', { score });
    return out;
  }
  const wordOf = s => (s >= 60 ? 'strong' : s >= 35 ? 'fair' : 'weak');
  // The meter as it stands: from the last test of this very fort (kept in the save), else worked out a moment later.
  function strength() {
    const f = P(), n = norm();
    if (!f || !n) return { score: 0, word: 'none', stars: 3, pct: 100, ready: true, none: true };
    const sig = JSON.stringify(n) + '|' + raidLevel(n.level);
    if (f.test && f.test.sig === sig) return { score: f.test.score, word: wordOf(f.test.score), stars: f.test.stars, pct: f.test.pct, ready: true };
    scheduleTest(true);
    return f.test ? { score: f.test.score, word: wordOf(f.test.score), stars: f.test.stars, pct: f.test.pct, ready: false, stale: true } : { score: 0, word: 'none', stars: 3, pct: 100, ready: false };
  }
  function scheduleTest(keep) { if (typeof setTimeout !== 'function' || (keep && S.testT)) return; clearTimeout(S.testT); S.testT = setTimeout(() => { S.testT = 0; try { if (norm()) testSoon().catch(() => {}); } catch (e) { /* the meter waits for the next change */ } }, 900); }
  const weak = () => { if (!Battle.unlocked()) return false; const s = strength(); return s.none || (s.ready && s.word === 'weak'); };

  // ---------------------------------------------------------------- layouts: a recommended one, and Auto-arrange
  // A layout is a list of { id, r, c }: the keep in the middle; guard houses and artillery beside it; the barracks and
  // storehouses round them; towers on the ring just inside the wall; a closed square ring of wall at radius k (towers,
  // watchtowers and storehouses close it where the wall runs short); gates at the middles of sides with traps behind
  // them; any trap left on the ring outside. v = { k, gates: [side..], turn }.
  function template(n, want, v) {
    const m = n >> 1, out = [], used = new Set(), left = Object.assign({}, want);
    const put = (id, r, c) => { if (r < 0 || c < 0 || r >= n || c >= n || used.has(key(r, c)) || !(left[id] > 0)) return false; used.add(key(r, c)); out.push({ id, r, c }); left[id]--; return true; };
    const cheb = (r, c) => Math.max(Math.abs(r - m), Math.abs(c - m));
    const ang = (r, c) => { const a = Math.atan2(r - m, c - m) + (v.turn ? Math.PI / 4 : 0); return (a + Math.PI * 4) % (Math.PI * 2); };
    const ring = k => { const cells = []; for (let r = m - k; r <= m + k; r++) for (let c = m - k; c <= m + k; c++) if (cheb(r, c) === k && r >= 0 && c >= 0 && r < n && c < n) cells.push({ r, c, a: ang(r, c) }); return cells.sort((p, q) => p.a - q.a || p.r - q.r || p.c - q.c); };
    const spread = (cells, k) => { const o = []; if (!k || !cells.length) return o; for (let i = 0; i < k; i++) o.push(cells[Math.floor(i * cells.length / k) % cells.length]); return o; };
    const k = v.k;
    put('keep', m, m);
    const sideMid = s => [[m - k, m], [m, m + k], [m + k, m], [m, m - k]][s];
    const out1 = s => [[-1, 0], [0, 1], [1, 0], [0, -1]][s];
    const gates = (v.gates || []).filter(s => k >= 1).slice(0, want.gate || 0);
    for (const s of gates) { const [r, c] = sideMid(s); put('gate', r, c); }
    // round the keep: guard houses on the corners, artillery on the sides (each covers the other's blind ring)
    for (const q of ring(1).filter(q => q.r !== m && q.c !== m)) put('guard', q.r, q.c);
    for (const q of ring(1).filter(q => q.r === m || q.c === m)) put('artillery', q.r, q.c);
    // then the barracks, storehouses and watchtowers inside the wall, nearest the keep first
    const inner = []; for (let d = 1; d < k; d++) for (const q of ring(d)) inner.push(q);
    for (const id of ['artillery', 'guard', 'barracks', 'store']) for (const q of inner) if (left[id] > 0) put(id, q.r, q.c);
    // towers on the ring just inside the wall, evenly; watchtowers between them
    if (k >= 2) { const ri = ring(k - 1).filter(q => !used.has(key(q.r, q.c))); for (const q of spread(ri, Math.min(left.tower || 0, ri.length))) put('tower', q.r, q.c); for (const q of spread(ring(k - 1).filter(q => !used.has(key(q.r, q.c))), left.watch || 0)) put('watch', q.r, q.c); }
    for (const q of inner) if (left.watch > 0) put('watch', q.r, q.c);
    // the wall, then what else stands in its line where the wall runs short
    const wr = ring(k).filter(q => !used.has(key(q.r, q.c)));
    for (const q of wr) { if (!put('wall', q.r, q.c)) for (const id of ['tower', 'watch', 'store']) if (put(id, q.r, q.c)) break; }
    // traps behind each gate (outside it), then round the outside
    for (const s of gates) { const [r, c] = sideMid(s), [dr, dc] = out1(s); put('trap', r + dr, c + dc); put('trap', r + 2 * dr, c + 2 * dc); }
    const outer = ring(k + 1);
    for (const q of spread(outer, left.trap || 0)) put('trap', q.r, q.c);
    // anything still to place: outward from the wall, nearest first
    const rest = []; for (let d = k + 1; d <= m; d++) for (const q of ring(d)) rest.push(q);
    for (const id of ['tower', 'watch', 'store', 'barracks', 'artillery', 'guard', 'wall', 'trap']) for (const q of rest) if (left[id] > 0) put(id, q.r, q.c);
    for (const id of ['tower', 'watch', 'store', 'barracks', 'artillery', 'guard']) for (const q of inner) if (left[id] > 0) put(id, q.r, q.c);
    return out;
  }
  // the radius of the ring: room inside for what should stand inside, wall enough to close it, and the field outside
  function radii(n, want) {
    const m = n >> 1, inside = (want.guard || 0) + (want.artillery || 0) + (want.barracks || 0) + (want.store || 0) + (want.watch || 0) + Math.min(want.tower || 0, 8);
    let kmin = 1; while (kmin < m - 1 && (2 * kmin - 1) * (2 * kmin - 1) - 1 < inside) kmin++;
    const blockers = (want.wall || 0) + (want.tower || 0) + (want.watch || 0) + (want.store || 0);
    let kmax = Math.max(kmin, Math.min(m - 1, Math.floor(blockers / 8)));
    if (kmax > m - 1) kmax = m - 1;
    return { kmin: Math.min(kmin, m - 1), kmax: Math.max(1, kmax) };
  }
  function variants(n, want) {
    const { kmin, kmax } = radii(n, want), ks = [...new Set([kmin, Math.round((kmin + kmax) / 2), kmax])].filter(k => k >= 1);
    const gs = [[]]; if ((want.gate || 0) >= 1 && (want.wall || 0) >= 8) gs.push([0], [1], [2], [3]); if ((want.gate || 0) >= 2 && (want.wall || 0) >= 8) gs.push([0, 2], [1, 3]);
    const out = []; for (const k of ks) for (const gates of gs) for (const turn of [0, 1]) out.push({ k, gates, turn });
    return out;
  }
  const yieldNow = () => new Promise(res => (typeof setTimeout === 'function' ? setTimeout(res, 0) : res()));
  // The best of the seeded variants for `want` (counts by id) and levels by id: each played once by the mixed raid, the
  // best few by all three. -> { layout, score, tried }
  async function planBest(want, lvls, o) {
    o = o || {};
    const n = o.n || side(), L = o.townLevel || townLevel(), set = armies(L, o.unitLevel), V = variants(n, want);
    const baseOfLayout = layout => {
      const buildings = [], def = [];
      for (const d of layout) { const lv = Math.min(levelCapOf(d.id), (lvls && lvls[d.id]) || 1); if (CORE[d.id]) buildings.push({ id: CORE[d.id], r: d.r, c: d.c, lvl: lv }); else if (PIECES.includes(d.id)) def.push({ id: d.id, r: d.r, c: d.c, lvl: lv }); }
      try { return BC.normalizeBase({ fort: 1, rows: n, cols: n, level: L, buildings, def }); } catch (e) { return null; }
    };
    const scored = [];
    for (let i = 0; i < V.length; i++) {
      const layout = template(n, want, V[i]), b = baseOfLayout(layout); if (!b) continue;
      scored.push({ v: V[i], layout, b, quick: scoreOf(attackBase(b, [set[0]], L)) });
      if (typeof o.onStep === 'function') o.onStep(i + 1, V.length);
      if (i % 3 === 2) await yieldNow();
    }
    scored.sort((a, c) => c.quick - a.quick);
    let best = null;
    for (const s of scored.slice(0, o.finalists || 3)) { s.score = scoreOf(attackBase(s.b, set, L)); if (!best || s.score > best.score) best = s; await yieldNow(); }
    return best ? { layout: best.layout, score: best.score, tried: scored.length, v: best.v } : null;
  }
  // What the player has, by id (placed and spare), and the best level of each
  function holdings() {
    const have = {}, lvls = {};
    for (const id of ITEMS) have[id] = 0;
    for (const d of items()) { have[d.id]++; lvls[d.id] = Math.max(lvls[d.id] || 0, d.lvl); }
    for (const s of P().spare) { if (have[s.id] < limit(s.id)) have[s.id]++; lvls[s.id] = Math.max(lvls[s.id] || 0, s.lvl); }
    return { have, lvls };
  }
  // Recommended: everything the player has (placed, spare, and the gates the level allows: they are free) re-laid by the
  // planner. Nothing is bought; moves are free. -> a proposal
  async function recommend(o) {
    if (!P()) return null;
    const { have, lvls } = holdings(); have.gate = limit('gate'); have.keep = 1;
    const best = await planBest(have, lvls, o); if (!best) return null;
    return proposal(best.layout, { buy: false, score: best.score, kind: 'recommended' });
  }
  // Auto-arrange: everything stays where it stands; what the purse reaches is added (a round at a time, so no kind is left
  // out) on the places a recommended layout would give it, or the nearest free cell. Spare pieces go first, for nothing.
  function arrange() {
    const f = P(); if (!f) return null;
    const n = side(), c0 = counts(), want = Object.assign({}, c0), sp = {};
    for (const s of f.spare) sp[s.id] = (sp[s.id] || 0) + 1;
    let purse = money(), room = n * n - items().length;
    if (!want.keep) { want.keep = 1; room--; }
    for (let bought = true; bought && room > 0;) {
      bought = false;
      for (const id of ['tower', 'guard', 'artillery', 'watch', 'store', 'trap', 'wall']) {
        for (let i = id === 'wall' ? 4 : 1; i > 0 && room > 0; i--) {
          if (want[id] >= limit(id)) break;
          const free = (sp[id] || 0) > 0, price = free ? 0 : cost(id, 1); if (purse < price) break;
          want[id]++; room--; purse -= price; bought = true; if (free) sp[id]--;
        }
      }
    }
    want.barracks = Math.max(want.barracks, limit('barracks') ? 1 : 0); want.gate = c0.gate;
    const { kmin, kmax } = radii(n, want), tpl = template(n, want, { k: Math.round((kmin + kmax) / 2), gates: [], turn: 0 });
    const taken = new Set(items().map(d => key(d.r, d.c))), layout = items().map(d => ({ id: d.id, r: d.r, c: d.c, lvl: d.lvl, state: 'same' }));
    const need = {}; for (const id of ITEMS) need[id] = Math.max(0, want[id] - c0[id]);
    const avoid = new Set(tpl.map(q => key(q.r, q.c)));
    for (const q of tpl) { if (!(need[q.id] > 0) || taken.has(key(q.r, q.c))) continue; taken.add(key(q.r, q.c)); layout.push({ id: q.id, r: q.r, c: q.c, lvl: 1, state: 'new' }); need[q.id]--; }
    const m = n >> 1;
    for (const id of ITEMS) while (need[id] > 0) { const q = nearestFreeSet(taken, n, m, m, avoid) || nearestFreeSet(taken, n, m, m); if (!q) break; taken.add(key(q.r, q.c)); layout.push({ id, r: q.r, c: q.c, lvl: 1, state: 'new' }); need[id]--; }
    return finishProposal(layout, 'arrange');
  }
  function nearestFreeSet(taken, n, r0, c0, avoid) {
    let best = null, bd = 1e9;
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) { const k = key(r, c); if (taken.has(k) || (avoid && avoid.has(k))) continue; const d = Math.max(Math.abs(r - r0), Math.abs(c - c0)) * 100 + Math.abs(r - r0) + Math.abs(c - c0); if (d < bd) { bd = d; best = { r, c }; } }
    return best;
  }
  // a layout of ids into a proposal: what stands is matched to a place of its kind (highest level first: the strongest to
  // the first places), the rest moved; spare pieces fill places for nothing; places left over are bought (o.buy) or dropped
  function proposal(tpl, o) {
    const f = P(), have = items(), spare = f.spare.map(s => ({ id: s.id, lvl: s.lvl })), out = [];
    const slots = {}; for (const q of tpl) (slots[q.id] = slots[q.id] || []).push(q);
    for (const id of ITEMS) {
      const list = slots[id] || [], mine = have.filter(d => d.id === id).sort((a, b) => b.lvl - a.lvl || a.r - b.r || a.c - b.c), free = list.slice();
      // a piece already on one of its kind's places stays there
      const rest = [];
      for (const d of mine) { const i = free.findIndex(q => q.r === d.r && q.c === d.c); if (i >= 0) { free.splice(i, 1); out.push({ id, lvl: d.lvl, r: d.r, c: d.c, state: 'same' }); } else rest.push(d); }
      for (const d of rest) { const q = free.shift(); if (q) out.push({ id, lvl: d.lvl, r: q.r, c: q.c, state: 'moved', from: { r: d.r, c: d.c } }); else out.push({ id, lvl: d.lvl, r: -1, c: -1, state: 'spare', from: { r: d.r, c: d.c } }); }
      const sp = spare.filter(s => s.id === id).sort((a, b) => b.lvl - a.lvl);
      for (const q of free) { const s = sp.shift(); if (s) out.push({ id, lvl: s.lvl, r: q.r, c: q.c, state: 'new', free: true }); else if (id === 'gate' || o.buy) out.push({ id, lvl: 1, r: q.r, c: q.c, state: 'new', free: id === 'gate' }); }
    }
    // a building the layout had no place for is never dropped: it goes to the nearest cell left free
    const n = side(), m = n >> 1, taken = new Set(out.filter(d => d.r >= 0).map(d => key(d.r, d.c)));
    for (const d of out) { if (d.state !== 'spare' || PIECES.includes(d.id) || d.id === 'gate') continue; const q = nearestFreeSet(taken, n, m, m); if (!q) continue; taken.add(key(q.r, q.c)); d.r = q.r; d.c = q.c; d.state = d.from.r === q.r && d.from.c === q.c ? 'same' : 'moved'; if (d.state === 'same') delete d.from; }
    return finishProposal(out, o.kind, o.score);
  }
  function finishProposal(layout, kind, score) {
    let cost0 = 0, adds = 0, moves = 0;
    for (const d of layout) { if (d.state === 'new') { adds++; if (!d.free && d.id !== 'gate') cost0 += cost(d.id, 1); } else if (d.state === 'moved') moves++; }
    // a spare piece used in Auto-arrange's layout comes for nothing
    if (kind === 'arrange') { const sp = {}; for (const s of P().spare) sp[s.id] = (sp[s.id] || 0) + 1; cost0 = 0; for (const d of layout) if (d.state === 'new' && d.id !== 'gate') { if (sp[d.id] > 0) { sp[d.id]--; d.free = true; } else cost0 += cost(d.id, 1); } }
    const sig = JSON.stringify(items().sort((a, b) => a.r - b.r || a.c - b.c)) + '|' + P().spare.length;
    return { layout, adds, moves, cost: cost0, same: !adds && !moves && !layout.some(d => d.state === 'spare'), kind, score: score == null ? null : score, sig };
  }
  // Accept: the moves happen together (free), then the new ones go in one by one through place() (the ordinary price, or
  // a spare piece for nothing). A fort that changed under the proposal refuses it ('stale').
  function apply(p) {
    const f = P(); if (!f || !p || !Array.isArray(p.layout)) return { ok: false, why: 'none' };
    const sig = JSON.stringify(items().sort((a, b) => a.r - b.r || a.c - b.c)) + '|' + f.spare.length;
    if (sig !== p.sig) return { ok: false, why: 'stale' };
    const n = side(), next = {};
    for (const d of p.layout) if (d.state === 'same' || d.state === 'moved') next[key(d.r, d.c)] = { id: d.id, lvl: d.lvl };
    for (const d of p.layout) if (d.state === 'spare' && PIECES.includes(d.id)) f.spare.push({ id: d.id, lvl: d.lvl });   // (a gate the layout has no place for is simply gone: gates are free)
    f.at = next;
    let placed = 0, spent = 0, short = 0;
    for (const d of p.layout) {
      if (d.state !== 'new' || d.r < 0 || d.r >= n || d.c < 0 || d.c >= n) continue;
      const r = place(d.id, d.r, d.c);
      if (r.ok) { placed++; spent += r.cost || 0; } else short++;
    }
    changed('apply', { kind: p.kind });
    return { ok: true, moved: p.moves, placed, spent, short };
  }

  // ---------------------------------------------------------------- raids, the editor, the tick
  // the first raid the fort holds off in a UTC day pays medals (signed in, the account Worker pays it as a gift)
  function onRaid(e) {
    const f = P(); if (!f || !e || e.stars > 0 || Battle.signedIn()) return 0;
    const day = new Date(now()).toISOString().slice(0, 10);
    if (f.heldDay === day) return 0;
    f.heldDay = day; Battle.addMedals(FORT_PAY.heldMedals); e.heldMedals = FORT_PAY.heldMedals; Meta._dirty();   // the raid's own notice says so
    emit('held', { medals: FORT_PAY.heldMedals });
    return FORT_PAY.heldMedals;
  }
  const EDITOR_SRC = 'js/ui/fort-editor.js';
  let edLoading = null;
  function loadEditor() {
    if (typeof window !== 'undefined' && window.FortEditor && typeof window.FortEditor.open === 'function') return Promise.resolve(window.FortEditor);
    if (!edLoading) edLoading = new Promise((resolve, reject) => {
      const s = document.createElement('script'); s.src = EDITOR_SRC; s.async = true;
      s.onload = () => (window.FortEditor ? resolve(window.FortEditor) : reject(new Error('no FortEditor')));
      s.onerror = () => { s.remove(); reject(new Error('could not load ' + EDITOR_SRC)); };
      document.head.appendChild(s);
    }).catch(e => { edLoading = null; throw e; });
    return edLoading;
  }
  // o: { pick: an id to have in hand, test: open with the test attack }
  async function open(o) {
    if (!Battle.unlocked()) return { ok: false, why: 'locked' };
    if (Battle.fighting) return { ok: false, why: 'fighting' };
    try {
      await Battle.loadView();
      const E = await loadEditor();
      return E.open(o || {}) ? { ok: true } : { ok: false, why: 'view' };
    } catch (e) { return { ok: false, why: 'view' }; }
  }
  // the test attack, watched: the raid that did best, in the fight screen as a replay
  async function watch(run, o) {
    o = o || {};
    const n = norm(); if (!n || !run) return { ok: false, why: 'none' };
    try {
      const V = await Battle.loadView();
      V.open({ base: n, army: run.army, seed: run.seed, world: BATTLE, opponent: { name: 'Test attack on your ' + word().toLowerCase(), trophies: null, league: '' }, mode: 'replay', own: true, commands: run.commands, townLevel: n.level, speed: 2, onEnd() { }, onClose: o.onClose });
      return { ok: true };
    } catch (e) { return { ok: false, why: 'view' }; }
  }
  function tick(t) {
    const f = P(); if (!f) return;
    if (!f.guide && Battle.unlocked() && t - (S.guideAt || 0) > 4000) { S.guideAt = t; checkGuide(); }   // a fort that came done (a migrated one) is paid too
    if (f.guide === 1 && !f.paid && Battle.signedIn() && !S.paying && t - S.setupAt > 60e3 * Math.min(30, 1 + S.setupTries)) payGuide();
  }
  // the account Worker says the setup was paid (another device, or an earlier session): nothing more to ask
  function serverSays(me) { const f = P(); if (!f || !me) return; if (me.fortSetup && !f.paid) { f.paid = 1; if (!f.guide) f.guide = 1; Meta._dirty(); emit('guide', { paid: true }); } }

  // ---------------------------------------------------------------- missions and achievements (the game's own systems)
  // Achievements are profile-wide and tiered: a fort's strength (the best score it has reached) and raids held off.
  try {
    if (typeof ACHIEVEMENTS !== 'undefined' && Array.isArray(ACHIEVEMENTS) && typeof achDef === 'function' && !ACHIEVEMENTS.some(a => a.id === 'fortress')) {
      ACHIEVEMENTS.push(achDef('fortress', W('achievement', 'Fortress'), 'Raise your ' + word().toLowerCase() + '\'s strength (Test attack).', 'battle', 'station', 'fortBest', [40, 60, 80]));
      ACHIEVEMENTS.push(achDef('stalwart', W('achievementHeld', 'Stalwart'), 'Hold off raids on your ' + word().toLowerCase() + '.', 'battle', 'station', 'raidsHeld', [1, 10, 50]));
      const stats = Meta.lifetimeStats;
      Meta.lifetimeStats = function () { const o = stats.apply(this, arguments); const b = this.profile && this.profile.battle; o.fortBest = b && b.fort ? b.fort.best || 0 : 0; o.raidsHeld = b ? b.defWins || 0 : 0; return o; };
    }
  } catch (e) { /* the achievements stay as they were */ }

  if (typeof Sim !== 'undefined' && Sim && typeof Sim.on === 'function') {
    Sim.on('battle', d => { if (d && d.kind === 'raided' && d.entry) onRaid(d.entry); });
    for (const evt of ['levelup', 'built', 'demolished', 'upgrade', 'build-done', 'sector']) Sim.on(evt, () => { S.ver++; });
  }

  return {
    on: true, ITEMS, KINDS, PIECES, CORE, KIND_OF, SIZE, LIMITS, FORT_PAY,
    fixup, tick, get state() { return P(); }, ready, hasKeep,
    level, side, townLevel, items, at, counts, limit, levelCap, cost, spareOf, get spare() { return P() ? P().spare.slice() : []; },
    nameOf, textOf, pictureOf, word, reach,
    base, norm, display, armySpace, shape,
    canPlace, place, move, upgradeInfo, upgrade, remove, refundOf, turn, expandInfo, expand,
    guide, guideSkip, armies, test, strength, weak, get lastTest() { return S.last || null; },
    template, planBest, recommend, arrange, apply,
    onRaid, open, watch, loadEditor, serverSays,
    _S: S, _migrate: migrate,
  };
})();
