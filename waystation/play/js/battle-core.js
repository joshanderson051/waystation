// ============================================================
// BUILD THE AGES — the battle core (BATTLES.md section 5): the one source of the raid rules. The game runs it live,
// the account Worker runs it again from the commands (replay) and believes only its own result.
//
// How it is loaded. This file is a classic script with no imports and no exports: it sets globalThis.BattleCore.
//   the game:    <script src="js/battle-core.js"></script>            (a plain copy of this file)
//   a Worker:    import '../../shared/battle-core.js';  const BattleCore = globalThis.BattleCore;
//
// Determinism. No Math.random, no Date, no DOM. Every number in a battle is an integer (1 cell = 1000); the only
// floating point is a / b and Math.sqrt of integers below 2^53 with the result floored at once, which IEEE 754 fixes
// bit for bit on every engine. Units and structures live in arrays and are always walked in index order. The path
// fields are worked out from the state alone and kept outside it (a WeakMap), so a battle is plain data: it can go
// through JSON in the middle of a fight and carry on to the same result.
//
// Coordinates. The map is the town grid with a border 3 cells wide all round. Map cell (cx, cy) = (c + 3, r + 3);
// x runs along the columns, y along the rows, both from the map's top left corner. BattleCore.cellToPos(r, c) gives
// the centre of a town cell.
//
// Events (what step returns, for drawing; u = index in battle.U, s = index in battle.S):
//   spawn   { u, role, team (0 attacker, 1 defender from a guard house), lvl, x, y, s? (the guard house) }
//   move    { u, x, y, tx, ty, speed }     the unit set off for a new point (not one a tick: read battle.U for positions)
//   shot    { k:'u'|'s' (who shot), id, x, y, tx, ty, splash }
//   hit     { k:'u'|'s' (what was hit), id, dmg, hp (left), by }   by: a unit index; -1 - index for a guard-house
//                                                                 defender; -1000 - index for a structure
//   heal    { u, by, amt, hp }
//   die     { u, x, y }          destroy { s, id, r, c }          trap { s, x, y, radius }
//   ability { hero, u, ability, x, y, radius }                    star { stars, pct }
// ============================================================
(function (root) {
  'use strict';

  // 4 (2026-12-08, BATTLES.md section 21): a defender's base may be a fort (base.fort = 1), normalized by its own rules;
  // a town base, the fight, the units and every table are exactly as in 3, so a replay recorded with 3 plays the same
  // (REPLAYS lists the versions whose stored replays this core plays as they were fought).
  const VERSION = 4, REPLAYS = [3, 4];
  const CELL = 1000, TICK_MS = 100, BORDER = 3;
  const SCOUT_TICKS = 300, FIGHT_TICKS = 1800;
  const MAX_ROWS = 15, MAX_COLS = 25, MIN_ROWS = 5, MIN_COLS = 5, MAX_COMMANDS = 600, MAX_TOWN = 12;
  const INF = 0x3fffffff;

  // ---------------------------------------------------------------- tables
  // base * (100 + pct * (level - 1)) / 100, rounded: one growth rule for every table.
  function lv(base, pct, n) { const a = []; for (let i = 0; i < n; i++) a.push(Math.floor((base * (100 + pct * i) + 50) / 100)); return a; }

  // The 24 ordinary buildings and the hub, with the tier the sim gives them (games/*/content/data.js MODULES; the
  // ids are the same in every world).
  const BUILDINGS = {
    hub: 0, dock: 1, warehouse: 1, solar: 1, fuel: 1, quarters: 1, cantina: 1,
    comms: 2, market: 2, rec: 2, hydro: 2, clinic: 2, habitat: 2, reactor: 2, customs: 2, security: 2,
    school: 3, bank: 3, plaza: 3, menagerie: 3, refinery: 3, shipyard: 3, observatory: 4, gate: 4,
  };
  const BUILDING_IDS = Object.keys(BUILDINGS);
  const TIER_HP = [2800, 460, 560, 670, 790];          // tier 0 is the hub
  const LEVEL_HP = [100, 120, 140];                    // percent, by building level 1 to 3
  function buildingHp(id, lvl) { return Math.floor(TIER_HP[BUILDINGS[id]] * LEVEL_HP[lvl - 1] / 100); }

  // Target classes: which structures a role goes for.
  const K_ANY = 0, K_DEF = 1, K_ORD = 2, K_WALL = 3, K_DEFJ = 4, K_ARTJ = 5;   // J: walls are no obstacle; ARTJ: artillery first
  const U = 8;   // unit levels
  // cost: thousandths of the world's reference price (the client multiplies by its own price for one tier 1
  // building and its region price multiplier). trainSec: seconds to train one. upMoney: the same unit, to reach that
  // level; upMedals: medals to reach that level. Level 1 costs nothing to reach.
  const ROLES = {
    line:    { space: 1, target: 'any',       range: 400,  speed: 100, cd: 10, hp: lv(150, 11, U),  dmg: lv(18, 11, U), trainSec: 20,  cost: lv(40, 20, U) },
    ranged:  { space: 1, target: 'any',       range: 3000, speed: 100, cd: 10, hp: lv(38, 11, U),   dmg: lv(8, 11, U), trainSec: 25,  cost: lv(60, 20, U) },
    shield:  { space: 5, target: 'defences',  range: 400,  speed: 60,  cd: 20, hp: lv(1050, 11, U), dmg: lv(32, 11, U), trainSec: 120, cost: lv(300, 20, U) },
    raider:  { space: 1, target: 'buildings', range: 400,  speed: 170, cd: 10, hp: lv(150, 11, U),  dmg: lv(16, 11, U), trainSec: 25,  cost: lv(50, 20, U), buildingMul: 3 },
    breaker: { space: 2, target: 'walls',     range: 400,  speed: 130, cd: 10, hp: lv(240, 11, U),  dmg: lv(20, 11, U), trainSec: 60,  cost: lv(120, 20, U), wallMul: 10, splash: 1200 },
    cavalry: { space: 6, target: 'defences', first: 'artillery',  range: 400,  speed: 200, cd: 10, hp: lv(660, 11, U),  dmg: lv(60, 11, U), trainSec: 120, cost: lv(350, 20, U), jumpsWalls: true },
    siege:   { space: 8, target: 'any',       range: 3600, speed: 50,  cd: 40, hp: lv(150, 11, U),  dmg: lv(70, 11, U), trainSec: 240, cost: lv(600, 20, U), splash: 1200, structuresOnly: true },
    healer:  { space: 8, target: 'none',      range: 3500, speed: 90,  cd: 10, hp: lv(240, 11, U),  dmg: lv(0, 0, U),   trainSec: 240, cost: lv(600, 20, U), heal: lv(30, 11, U), splash: 1200 },
    hero1:   { space: 0, target: 'any',       range: 400,  speed: 120, cd: 10, hp: lv(1100, 11, U), dmg: lv(60, 11, U), trainSec: 600, cost: lv(0, 0, U), hero: true },
    hero2:   { space: 0, target: 'any',       range: 3800, speed: 110, cd: 10, hp: lv(650, 11, U),  dmg: lv(48, 11, U), trainSec: 600, cost: lv(0, 0, U), hero: true },
  };
  const ROLE_IDS = ['line', 'ranged', 'shield', 'raider', 'breaker', 'cavalry', 'siege', 'healer'];
  const HERO_IDS = ['hero1', 'hero2'];
  for (const id of ROLE_IDS.concat(HERO_IDS)) {
    const R = ROLES[id];
    R.upMoney = [0].concat(lv(R.hero ? 4000 : 1500 * Math.max(1, R.space > 4 ? 3 : R.space), 60, U - 1));
    R.upMedals = [0, 10, 25, 50, 90, 150, 240, 360].map(m => R.hero ? m * 2 : m);
  }
  const ROLE_CLASS = { any: K_ANY, defences: K_DEF, buildings: K_ORD, walls: K_WALL, none: K_ANY };

  // The five abilities (a hero fires its one ability once in a battle). radius in fixed point, ticks of 100 ms.
  const ABILITIES = {
    rally:  { radius: 4000, ticks: 80, dmgPct: 150, speedPct: 130 },   // friends nearby hit harder and move faster
    ward:   { radius: 4000, ticks: 80, takenPct: 40 },                 // friends nearby take 40 percent of damage
    charge: { ticks: 60, dmgPct: 300, speedPct: 200 },                 // the hero alone
    volley: { radius: 6000, targets: 6, dmg: lv(170, 11, U) },         // the six nearest structures, and every defender in reach
    fire:   { radius: 2500, dmg: lv(130, 11, U) },                     // everything round the hero's target, walls too
  };
  const ABILITY_IDS = ['rally', 'volley', 'charge', 'ward', 'fire'];

  const D = 3;   // defence levels
  // cost: as for ROLES, to place (level 1) or to reach the level.
  const DEFENCES = {
    wall:      { hp: lv(1200, 45, D), cost: lv(100, 150, D) },
    tower:     { hp: lv(420, 40, D), dmg: lv(150, 35, D), cd: 25, range: 4400, cost: lv(1500, 150, D) },
    artillery: { hp: lv(500, 40, D), dmg: [100, 215, 250], cd: 20, range: 6200, min: 2000, splash: 1700, cost: lv(2500, 150, D) },
    trap:      { dmg: lv(110, 45, D), trigger: 800, splash: 1500, cost: lv(600, 150, D) },
    guard:     { hp: lv(520, 40, D), sight: 4000, n: [3, 4, 5], unitHp: [160, 290, 380], unitDmg: [30, 52, 68], unitSpeed: 120, unitCd: 10, cost: lv(2000, 150, D) },
    // the two buildings that fight (not pieces: they are in `buildings`)
    hub:       { dmg: [0, 60, 85], cd: 10, range: 3000 },
    security:  { dmg: lv(36, 45, D), cd: 10, range: 4000 },
  };
  const DEF_IDS = ['wall', 'tower', 'artillery', 'trap', 'guard'];

  // Index = town level - 1. The sim's own town levels stop at 5 today; the tables go on to 12 so a later rise needs
  // no new version of the rules.
  const rules = {
    TICK_MS, CELL, BORDER, SCOUT_TICKS, FIGHT_TICKS,
    battleFrom: 3, maxTownLevel: MAX_TOWN, maxUnitLevel: U, maxDefLevel: D, maxBuildingLevel: 3,
    minRows: MIN_ROWS, minCols: MIN_COLS, maxRows: MAX_ROWS, maxCols: MAX_COLS, maxCommands: MAX_COMMANDS,
    armySpace:    [20, 30, 40, 55, 90, 95, 100, 105, 110, 115, 120, 125],
    unitLevelCap: [1, 2, 4, 6, 8, 8, 8, 8, 8, 8, 8, 8],
    defLevelCap:  [1, 1, 2, 2, 3, 3, 3, 3, 3, 3, 3, 3],
    defCount: {
      wall:      [0, 8, 18, 30, 44, 50, 56, 62, 68, 74, 80, 86],
      tower:     [0, 2, 4, 5, 7, 7, 8, 8, 9, 9, 10, 10],
      artillery: [0, 0, 1, 2, 2, 3, 3, 3, 4, 4, 4, 4],
      trap:      [0, 1, 2, 3, 4, 5, 5, 6, 6, 7, 7, 8],
      guard:     [0, 0, 1, 1, 2, 2, 2, 3, 3, 3, 3, 3],
    },
    heroFrom: { hero1: 3, hero2: 4 },
    heroAbility: { hero1: 'rally', hero2: 'volley' },        // when the army names none
    abilities: ABILITY_IDS,
    // A town level needs this many "modules" (the sim counts a building as 1 and each level above 1 as a half).
    townLevelModules: [0, 6, 14, 24, 36, 50, 66, 84, 104, 126, 150, 176],
    shieldHours: [0, 8, 12, 16],
    dropClear: 1,                                            // no drop within this many cells of a structure
    wallDetour: 6, buildingDetour: 5,                        // a unit breaks through rather than walk this many cells round
    leagues: [
      { id: 'bronze', name: 'Bronze', floor: 0 }, { id: 'silver', name: 'Silver', floor: 400 },
      { id: 'gold', name: 'Gold', floor: 800 }, { id: 'crystal', name: 'Crystal', floor: 1200 },
      { id: 'master', name: 'Master', floor: 1600 }, { id: 'champion', name: 'Champion', floor: 2000 },
      { id: 'titan', name: 'Titan', floor: 2600 }, { id: 'legend', name: 'Legend', floor: 3200 },
    ],
    seasonFold: 2000,
    // The fort (BATTLES.md section 21): the battle base a player builds apart from the town. Its buildings are four of the
    // ordinary ids, each with one part: the keep is the hub, the barracks a habitat, the storehouse a warehouse and the
    // watchtower the armed security post. The most of each a town level allows (index = town level - 1); the game's own
    // limits by fort level are at most these. A barracks adds army space by its level (to the town level's own).
    fort: {
      buildings: {
        hub:       [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
        habitat:   [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
        warehouse: [1, 2, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8],
        security:  [0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6, 6],
      },
      barracksSpace: [3, 6, 10],
      maxExtraSpace: 10,
    },
  };

  // ---------------------------------------------------------------- small tools
  const isInt = n => typeof n === 'number' && Number.isInteger(n);
  const clampInt = (v, lo, hi, def) => { const n = Math.floor(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : def; };
  const isqrt = n => Math.floor(Math.sqrt(n));
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  function fail(why) { throw new Error('battle: ' + why); }
  function hashStr(s) { let h = 2166136261; s = String(s); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function seedOf(seed) { const n = typeof seed === 'number' && Number.isFinite(seed) ? Math.floor(seed) >>> 0 : hashStr(seed); return (n ^ 0x9e3779b9) >>> 0 || 1; }
  function xs(s) { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return s | 0; }
  function rnd(b) { b.rng = xs(b.rng) || 1; return b.rng >>> 0; }

  // ---------------------------------------------------------------- bases
  // The town level a set of buildings can stand for (the sim also asks for reputation, which a base does not carry).
  function impliedLevel(buildings) {
    let m2 = 0;
    for (const b of buildings) m2 += (b.id === 'hub' ? 0 : 2) + (b.lvl - 1);
    let lvl = 1;
    for (let i = 0; i < MAX_TOWN; i++) if (m2 >= 2 * rules.townLevelModules[i]) lvl = i + 1;
    return lvl;
  }

  // Validates and clamps a base. Throws on nonsense (a base nobody could have built); clamps what is merely too much
  // (levels, the number of pieces a town level allows). The answer is in one fixed order, so the same town always
  // makes the same battle whatever order the client listed it in.
  function normalizeBase(base) {
    if (!base || typeof base !== 'object') fail('no base');
    if (base.fort === 1 || base.fort === true) return normalizeFort(base);
    const rows = base.rows, cols = base.cols;
    if (!isInt(rows) || !isInt(cols) || rows < MIN_ROWS || rows > MAX_ROWS || cols < MIN_COLS || cols > MAX_COLS) fail('grid size');
    if (!Array.isArray(base.buildings) || base.buildings.length < 1 || base.buildings.length > rows * cols) fail('buildings');
    const at = new Int16Array(rows * cols);                 // 0 empty, 1 building, 2 piece
    const buildings = [];
    let hub = -1;
    for (const b of base.buildings) {
      if (!b || typeof b !== 'object' || typeof b.id !== 'string' || !own(BUILDINGS, b.id)) fail('unknown building');
      if (!isInt(b.r) || !isInt(b.c) || b.r < 0 || b.c < 0 || b.r >= rows || b.c >= cols) fail('building off the grid');
      const k = b.r * cols + b.c;
      if (at[k]) fail('two buildings on one cell');
      at[k] = 1;
      if (b.id === 'hub') { if (hub >= 0) fail('two hubs'); hub = k; }
      buildings.push({ id: b.id, r: b.r, c: b.c, lvl: clampInt(b.lvl, 1, 3, 1) });
    }
    if (hub < 0) fail('no hub');
    // every building touches another and reaches the hub (the sim's rule)
    const seen = new Uint8Array(rows * cols), q = [hub];
    seen[hub] = 1;
    let reached = 1;
    for (let i = 0; i < q.length; i++) {
      const k = q[i], r = Math.floor(k / cols), c = k - r * cols;
      if (r > 0 && at[k - cols] && !seen[k - cols]) { seen[k - cols] = 1; q.push(k - cols); reached++; }
      if (r < rows - 1 && at[k + cols] && !seen[k + cols]) { seen[k + cols] = 1; q.push(k + cols); reached++; }
      if (c > 0 && at[k - 1] && !seen[k - 1]) { seen[k - 1] = 1; q.push(k - 1); reached++; }
      if (c < cols - 1 && at[k + 1] && !seen[k + 1]) { seen[k + 1] = 1; q.push(k + 1); reached++; }
    }
    if (reached !== buildings.length) fail('a building is cut off from the hub');
    buildings.sort((a, b) => a.r - b.r || a.c - b.c);
    const level = Math.min(clampInt(base.level, 1, MAX_TOWN, 1), impliedLevel(buildings));

    // pieces: an array [{id, r, c, lvl}] or the save's own map {"r,c": {id, lvl}}
    let raw = base.def == null ? [] : base.def;
    if (!Array.isArray(raw)) {
      if (typeof raw !== 'object') fail('defences');
      const list = [];
      for (const key of Object.keys(raw)) {
        const m = /^(\d{1,3}),(\d{1,3})$/.exec(key), v = raw[key];
        if (!m || !v || typeof v !== 'object') fail('defence key');
        list.push({ id: v.id, r: Number(m[1]), c: Number(m[2]), lvl: v.lvl });
      }
      raw = list;
    }
    if (raw.length > rows * cols) fail('defences');
    const pieces = [];
    for (const d of raw) {
      if (!d || typeof d !== 'object' || typeof d.id !== 'string' || DEF_IDS.indexOf(d.id) < 0) fail('unknown defence');
      if (!isInt(d.r) || !isInt(d.c) || d.r < 0 || d.c < 0 || d.r >= rows || d.c >= cols) fail('defence off the grid');
      const k = d.r * cols + d.c;
      if (at[k]) fail('a defence on a taken cell');
      at[k] = 2;
      pieces.push({ id: d.id, r: d.r, c: d.c, lvl: clampInt(d.lvl, 1, rules.defLevelCap[level - 1], 1) });
    }
    pieces.sort((a, b) => a.r - b.r || a.c - b.c);
    const left = {}, def = [];
    for (const id of DEF_IDS) left[id] = rules.defCount[id][level - 1];
    for (const d of pieces) if (left[d.id] > 0) { left[d.id]--; def.push(d); }     // more than the level allows: the extra ones are left out
    return { rows, cols, level, buildings, def };
  }

  // A fort (base.fort = 1; BATTLES.md section 21). The same shape and the same checks as a town, with three differences:
  // only the four fort buildings may stand (one keep, one barracks, storehouses and watchtowers up to rules.fort), they
  // need not touch one another (a fort is walls and towers round open yards), and the level is taken as given: a fort's
  // buildings say nothing about the town level, so whoever stores one holds the level to the town's own (the account
  // Worker clamps it to the level of the city's last /presence). The answer carries fort: 1, so it normalizes to itself.
  const FORT_IDS = ['hub', 'habitat', 'warehouse', 'security'];
  function normalizeFort(base) {
    const rows = base.rows, cols = base.cols;
    if (!isInt(rows) || !isInt(cols) || rows < MIN_ROWS || rows > MAX_ROWS || cols < MIN_COLS || cols > MAX_COLS) fail('grid size');
    if (!Array.isArray(base.buildings) || base.buildings.length < 1 || base.buildings.length > rows * cols) fail('buildings');
    const level = clampInt(base.level, 1, MAX_TOWN, 1);
    const at = new Int16Array(rows * cols), all = [];
    for (const b of base.buildings) {
      if (!b || typeof b !== 'object' || typeof b.id !== 'string' || FORT_IDS.indexOf(b.id) < 0) fail('not a fort building');
      if (!isInt(b.r) || !isInt(b.c) || b.r < 0 || b.c < 0 || b.r >= rows || b.c >= cols) fail('building off the grid');
      const k = b.r * cols + b.c;
      if (at[k]) fail('two buildings on one cell');
      at[k] = 1;
      all.push({ id: b.id, r: b.r, c: b.c, lvl: clampInt(b.lvl, 1, 3, 1) });
    }
    if (all.filter(b => b.id === 'hub').length !== 1) fail(all.some(b => b.id === 'hub') ? 'two hubs' : 'no hub');
    all.sort((a, b) => a.r - b.r || a.c - b.c);
    const room = {}, buildings = [];
    for (const id of FORT_IDS) room[id] = rules.fort.buildings[id][level - 1];
    for (const b of all) { if (room[b.id] > 0) { room[b.id]--; buildings.push(b); } else at[b.r * cols + b.c] = 0; }   // more than the level allows: left out, the cell free
    let raw = base.def == null ? [] : base.def;
    if (!Array.isArray(raw)) {
      if (typeof raw !== 'object') fail('defences');
      const list = [];
      for (const key of Object.keys(raw)) {
        const m = /^(\d{1,3}),(\d{1,3})$/.exec(key), v = raw[key];
        if (!m || !v || typeof v !== 'object') fail('defence key');
        list.push({ id: v.id, r: Number(m[1]), c: Number(m[2]), lvl: v.lvl });
      }
      raw = list;
    }
    if (raw.length > rows * cols) fail('defences');
    const pieces = [];
    for (const d of raw) {
      if (!d || typeof d !== 'object' || typeof d.id !== 'string' || DEF_IDS.indexOf(d.id) < 0) fail('unknown defence');
      if (!isInt(d.r) || !isInt(d.c) || d.r < 0 || d.c < 0 || d.r >= rows || d.c >= cols) fail('defence off the grid');
      const k = d.r * cols + d.c;
      if (at[k]) fail('a defence on a taken cell');
      at[k] = 2;
      pieces.push({ id: d.id, r: d.r, c: d.c, lvl: clampInt(d.lvl, 1, rules.defLevelCap[level - 1], 1) });
    }
    pieces.sort((a, b) => a.r - b.r || a.c - b.c);
    const left = {}, def = [];
    for (const id of DEF_IDS) left[id] = rules.defCount[id][level - 1];
    for (const d of pieces) if (left[d.id] > 0) { left[d.id]--; def.push(d); }
    return { rows, cols, level, buildings, def, fort: 1 };
  }
  // The army space a fort's barracks adds (0 for a town, or a fort without one). base: what normalizeBase answered.
  function fortSpace(base) {
    if (!base || !(base.fort === 1 || base.fort === true) || !Array.isArray(base.buildings)) return 0;
    const b = base.buildings.find(x => x && x.id === 'habitat');
    return b ? rules.fort.barracksSpace[clampInt(b.lvl, 1, 3, 1) - 1] : 0;
  }
  // Whether a fort's keep stands behind a closed ring: nobody walking in from outside the grid (in eight directions, as
  // units walk) reaches a cell beside the keep without passing a building, a wall or another standing piece (a trap does
  // not block; a gate is open ground). -> { keep, closed, towers }
  function fortShape(base) {
    const n = normalizeBase(base), R = n.rows, C = n.cols, block = new Uint8Array(R * C);
    for (const b of n.buildings) block[b.r * C + b.c] = 1;
    for (const d of n.def) if (d.id !== 'trap') block[d.r * C + d.c] = 1;
    const hub = n.buildings.find(b => b.id === 'hub'), seen = new Uint8Array(R * C), q = [];
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) if ((r === 0 || c === 0 || r === R - 1 || c === C - 1) && !block[r * C + c]) { seen[r * C + c] = 1; q.push(r * C + c); }
    let open = false;
    for (let i = 0; i < q.length && !open; i++) {
      const r = Math.floor(q[i] / C), c = q[i] - r * C;
      if (Math.abs(r - hub.r) <= 1 && Math.abs(c - hub.c) <= 1) open = true;
      for (let k = 0; k < 8; k++) {
        const r2 = r + DY[k], c2 = c + DX[k], j = r2 * C + c2;
        if (r2 < 0 || c2 < 0 || r2 >= R || c2 >= C || seen[j] || block[j]) continue;
        if (k >= 4 && (block[r * C + c2] || block[r2 * C + c])) continue;      // as units walk: a corner is passed only with both sides open
        seen[j] = 1; q.push(j);
      }
    }
    // a keep on the edge of the grid is open to the field itself
    if (hub.r === 0 || hub.c === 0 || hub.r === R - 1 || hub.c === C - 1) open = true;
    return { keep: !!hub, closed: !open, towers: n.def.filter(d => d.id === 'tower').length, fort: !!n.fort };
  }

  // army = { units:{role:count}, levels:{role:lvl}, heroes:[role..], abilities:{hero:ability} } -> true or why not
  // extra: army space a fort's barracks adds (fortSpace), to rules.fort.maxExtraSpace at most
  function validArmy(army, townLevel, extra) {
    if (!army || typeof army !== 'object') return 'no army';
    const L = clampInt(townLevel, 1, MAX_TOWN, 1);
    const units = army.units == null ? {} : army.units, levels = army.levels == null ? {} : army.levels;
    if (typeof units !== 'object' || Array.isArray(units)) return 'units';
    if (typeof levels !== 'object' || Array.isArray(levels)) return 'levels';
    let space = 0, any = 0;
    for (const k of Object.keys(units)) {
      if (ROLE_IDS.indexOf(k) < 0) return 'unknown role ' + k;
      const n = units[k];
      if (!isInt(n) || n < 0 || n > 1000) return 'count of ' + k;
      space += n * ROLES[k].space; any += n;
    }
    if (space > rules.armySpace[L - 1] + clampInt(extra, 0, rules.fort.maxExtraSpace, 0)) return 'too many units for town level ' + L;
    const cap = rules.unitLevelCap[L - 1];
    for (const k of Object.keys(levels)) {
      if (!own(ROLES, k)) return 'unknown role ' + k;
      if (!isInt(levels[k]) || levels[k] < 1 || levels[k] > cap) return 'level of ' + k;
    }
    const heroes = army.heroes == null ? [] : army.heroes;
    if (!Array.isArray(heroes) || heroes.length > 2) return 'heroes';
    for (let i = 0; i < heroes.length; i++) {
      const h = heroes[i];
      if (HERO_IDS.indexOf(h) < 0 || heroes.indexOf(h) !== i) return 'heroes';
      if (L < rules.heroFrom[h]) return h + ' needs town level ' + rules.heroFrom[h];
    }
    const ab = army.abilities == null ? {} : army.abilities;
    if (typeof ab !== 'object' || Array.isArray(ab)) return 'abilities';
    for (const k of Object.keys(ab)) if (HERO_IDS.indexOf(k) < 0 || ABILITY_IDS.indexOf(ab[k]) < 0) return 'abilities';
    if (any + heroes.length < 1) return 'empty army';
    return true;
  }

  // ---------------------------------------------------------------- a battle
  // structure kinds
  const S_BLD = 0, S_WALL = 1, S_TOWER = 2, S_ART = 3, S_TRAP = 4, S_GUARD = 5;
  const KIND_OF = { wall: S_WALL, tower: S_TOWER, artillery: S_ART, trap: S_TRAP, guard: S_GUARD };

  function cellToPos(r, c) { return { x: (c + BORDER) * CELL + CELL / 2, y: (r + BORDER) * CELL + CELL / 2 }; }

  function create(opts) {
    if (!opts || typeof opts !== 'object') fail('no battle');
    const base = normalizeBase(opts.base);
    const ok = validArmy(opts.army, opts.townLevel == null ? MAX_TOWN : opts.townLevel, opts.extraSpace);
    if (ok !== true) fail(ok);
    const army = opts.army, W = base.cols + 2 * BORDER, H = base.rows + 2 * BORDER;
    const b = {
      v: VERSION, rng: seedOf(opts.seed), t: 0, phase: 'scout', start: -1, over: false, ended: '',
      rows: base.rows, cols: base.cols, W, H, level: base.level,
      S: [], U: [], cell: new Array(W * H).fill(0), nodrop: new Array(W * H).fill(0),
      pool: {}, levels: {}, heroes: {}, used: {},
      total: 0, down: 0, hubDown: false, stars: 0, sv: 0,
      nDef: 0, nOrd: 0, nWall: 0, nArt: 0, nAtk: 0, nGuards: 0, left: 0, refused: 0,
    };
    const add = (id, kind, r, c, lvl) => {
      const cx = c + BORDER, cy = r + BORDER, i = b.S.length;
      const s = { i, id, kind, r, c, lvl, x: cx * CELL + CELL / 2, y: cy * CELL + CELL / 2, hp: 1, max: 1, alive: true,
        def: false, counts: kind !== S_WALL && kind !== S_TRAP, dmg: 0, rng: 0, min: 0, spl: 0, cdm: 0, cd: 0, out: false };
      let T = null;
      if (kind === S_BLD) {
        s.hp = buildingHp(id, lvl);
        if (id === 'hub' && lvl >= 2) T = DEFENCES.hub; else if (id === 'security') T = DEFENCES.security;
        if (T) { s.dmg = T.dmg[lvl - 1]; s.rng = T.range; s.cdm = T.cd; s.def = true; }
      } else {
        T = DEFENCES[id];
        if (kind !== S_TRAP) s.hp = T.hp[lvl - 1];
        if (kind === S_TOWER || kind === S_ART) { s.dmg = T.dmg[lvl - 1]; s.rng = T.range; s.min = T.min || 0; s.spl = T.splash || 0; s.cdm = T.cd; }
        if (kind === S_TRAP) { s.dmg = T.dmg[lvl - 1]; s.spl = T.splash; }
        s.def = kind === S_TOWER || kind === S_ART || kind === S_GUARD;
      }
      s.max = s.hp;
      b.S.push(s);
      if (kind !== S_TRAP) {
        b.cell[cy * W + cx] = i + 1;
        for (let dy = -rules.dropClear; dy <= rules.dropClear; dy++) for (let dx = -rules.dropClear; dx <= rules.dropClear; dx++) b.nodrop[(cy + dy) * W + cx + dx] = 1;
      }
      if (s.counts) b.total++;
      if (kind === S_WALL) b.nWall++; else if (s.def) b.nDef++; else if (kind === S_BLD) b.nOrd++;
      if (kind === S_ART) b.nArt++;
    };
    for (const x of base.buildings) add(x.id, S_BLD, x.r, x.c, x.lvl);
    for (const x of base.def) add(x.id, KIND_OF[x.id], x.r, x.c, x.lvl);
    for (const r of ROLE_IDS) {
      const n = army.units && army.units[r] ? army.units[r] : 0;
      b.pool[r] = n; b.used[r] = 0;
      if (r !== 'healer') b.left += n;
    }
    for (const r of ROLE_IDS.concat(HERO_IDS)) b.levels[r] = army.levels && army.levels[r] ? army.levels[r] : 1;
    for (const h of HERO_IDS) {
      const has = Array.isArray(army.heroes) && army.heroes.indexOf(h) >= 0;
      b.heroes[h] = { has, u: -1, fired: false, ability: army.abilities && army.abilities[h] ? army.abilities[h] : rules.heroAbility[h] };
      b.used[h] = 0;
      if (has) b.left++;
    }
    return b;
  }

  // ---------------------------------------------------------------- path fields
  // For each target class one field over the map: from any cell, the next cell on the cheapest way to the nearest
  // target, where a wall or a building in the way may be broken through at the cost of a detour. Worked out from the
  // targets outward (Dijkstra) and thrown away whenever a structure falls.
  const CACHE = new WeakMap();
  function fieldsOf(b) {
    let c = CACHE.get(b);
    if (!c || c.sv !== b.sv) { c = { sv: b.sv, f: [null, null, null, null, null, null] }; CACHE.set(b, c); }
    return c;
  }
  function isTarget(s, k) {
    if (k === K_ANY) return s.kind !== S_WALL;
    if (k === K_DEF || k === K_DEFJ) return s.def;
    if (k === K_ARTJ) return s.kind === S_ART;
    if (k === K_ORD) return s.kind === S_BLD && !s.def;
    return s.kind === S_WALL;
  }
  const DX = [1, -1, 0, 0, 1, 1, -1, -1], DY = [0, 0, 1, -1, 1, -1, 1, -1];
  function buildField(b, k) {
    const W = b.W, H = b.H, N = W * H, S = b.S, cell = b.cell;
    const dist = new Int32Array(N).fill(INF), next = new Int16Array(N).fill(-1), src = new Int16Array(N).fill(-1);
    const type = new Uint8Array(N), pen = new Int32Array(N);       // 0 open, 1 in the way (can be broken), 2 a target
    const wallPen = rules.wallDetour * 10, bldPen = rules.buildingDetour * 10;
    for (let i = 0; i < N; i++) {
      const si = cell[i];
      if (!si) continue;
      const s = S[si - 1];
      if (isTarget(s, k)) type[i] = 2;
      else if ((k === K_DEFJ || k === K_ARTJ) && s.kind === S_WALL) type[i] = 0;
      else { type[i] = 1; pen[i] = s.kind === S_WALL ? wallPen : bldPen; }
    }
    const hd = [], hn = [];                                        // a binary heap of (distance, cell)
    const push = (d, n) => {
      let i = hd.length; hd.push(d); hn.push(n);
      while (i > 0) { const p = (i - 1) >> 1; if (hd[p] <= d) break; hd[i] = hd[p]; hn[i] = hn[p]; i = p; }
      hd[i] = d; hn[i] = n;
    };
    const pop = () => {
      const n = hn[0], d = hd.pop(), m = hn.pop(), len = hd.length;
      if (len > 0) {
        let i = 0;
        for (;;) {
          let c = 2 * i + 1;
          if (c >= len) break;
          if (c + 1 < len && hd[c + 1] < hd[c]) c++;
          if (hd[c] >= d) break;
          hd[i] = hd[c]; hn[i] = hn[c]; i = c;
        }
        hd[i] = d; hn[i] = m;
      }
      return n;
    };
    for (let j = 0; j < S.length; j++) {
      const s = S[j];
      if (!s.alive || s.kind === S_TRAP || !isTarget(s, k)) continue;
      const cx = s.c + BORDER, cy = s.r + BORDER;
      for (let e = 0; e < 8; e++) {
        const x = cx + DX[e], y = cy + DY[e];
        if (x < 0 || y < 0 || x >= W || y >= H) continue;
        const n = y * W + x;
        if (type[n] === 2) continue;
        let d;
        if (e < 4) d = 10 + pen[n];
        else { if (type[n] !== 0 || type[cy * W + x] !== 0 || type[y * W + cx] !== 0) continue; d = 14; }
        if (d < dist[n]) { dist[n] = d; src[n] = j; next[n] = -1; push(d, n); }
      }
    }
    while (hd.length) {
      const d = hd[0], a = pop();
      if (d > dist[a]) continue;
      const ax = a % W, ay = (a - ax) / W;
      for (let e = 0; e < 8; e++) {
        const x = ax + DX[e], y = ay + DY[e];
        if (x < 0 || y < 0 || x >= W || y >= H) continue;
        const n = y * W + x;
        if (type[n] === 2) continue;
        let nd;
        if (e < 4) nd = d + 10 + pen[n];
        else { if (type[a] !== 0 || type[n] !== 0 || type[ay * W + x] !== 0 || type[y * W + ax] !== 0) continue; nd = d + 14; }
        if (nd < dist[n]) { dist[n] = nd; src[n] = src[a]; next[n] = a; push(nd, n); }
      }
    }
    return { dist, next, src };
  }
  function field(b, c, k) { return c.f[k] || (c.f[k] = buildField(b, k)); }
  function effClass(b, k) {
    if (k === K_ARTJ) return b.nArt > 0 ? k : b.nDef > 0 ? K_DEFJ : K_ANY;
    if (k === K_DEF || k === K_DEFJ) return b.nDef > 0 ? k : K_ANY;
    if (k === K_ORD) return b.nOrd > 0 ? k : K_ANY;
    if (k === K_WALL) return b.nWall > 0 ? k : K_ANY;
    return K_ANY;
  }

  // ---------------------------------------------------------------- damage
  function stars(b) { const pct = Math.floor(b.down * 100 / b.total); return (pct >= 50 ? 1 : 0) + (b.hubDown ? 1 : 0) + (pct >= 100 ? 1 : 0); }
  function release(b, s, ev) {
    if (s.out) return;
    s.out = true;
    const T = DEFENCES.guard, n = T.n[s.lvl - 1];
    for (let i = 0; i < n; i++) {
      const u = { i: b.U.length, role: 'guard', team: 1, lvl: s.lvl, x: s.x + (rnd(b) % 801) - 400, y: s.y + (rnd(b) % 801) - 400,
        hp: T.unitHp[s.lvl - 1], max: T.unitHp[s.lvl - 1], dmg: T.unitDmg[s.lvl - 1], rng: 400, spd: T.unitSpeed, cdm: T.unitCd, cd: i * 2,
        cls: K_ANY, tgt: -1, alive: true, rally: 0, ward: 0, charge: 0, wx: -1, wy: -1 };
      b.U.push(u); b.nGuards++;
      if (ev) ev.push({ e: 'spawn', u: u.i, role: 'guard', team: 1, lvl: u.lvl, x: u.x, y: u.y, s: s.i });
    }
  }
  function hitStruct(b, s, dmg, ev, by) {
    if (!s.alive) return;
    s.hp -= dmg;
    if (ev) ev.push({ e: 'hit', k: 's', id: s.i, dmg, hp: s.hp > 0 ? s.hp : 0, by });
    if (s.kind === S_GUARD) release(b, s, ev);
    if (s.hp > 0) return;
    s.hp = 0; s.alive = false; b.sv++;
    b.cell[(s.r + BORDER) * b.W + s.c + BORDER] = 0;
    if (s.kind === S_WALL) b.nWall--; else if (s.def) b.nDef--; else if (s.kind === S_BLD) b.nOrd--;
    if (s.kind === S_ART) b.nArt--;
    if (ev) ev.push({ e: 'destroy', s: s.i, id: s.id, r: s.r, c: s.c });
    if (!s.counts) return;
    b.down++;
    if (s.id === 'hub') b.hubDown = true;
    const n = stars(b);
    if (n > b.stars) { b.stars = n; if (ev) ev.push({ e: 'star', stars: n, pct: Math.floor(b.down * 100 / b.total) }); }
  }
  function hitUnit(b, u, dmg, ev, by) {
    if (!u.alive) return;
    if (u.ward > b.t) dmg = Math.floor(dmg * ABILITIES.ward.takenPct / 100);
    u.hp -= dmg;
    if (ev) ev.push({ e: 'hit', k: 'u', id: u.i, dmg, hp: u.hp > 0 ? u.hp : 0, by });
    if (u.hp > 0) return;
    u.hp = 0; u.alive = false;
    if (u.team === 1) b.nGuards--; else if (u.role !== 'healer') b.nAtk--;
    if (ev) ev.push({ e: 'die', u: u.i, x: u.x, y: u.y });
  }

  // ---------------------------------------------------------------- units
  function moveToward(b, u, tx, ty, ev) {
    let sp = u.spd;
    if (u.rally > b.t) sp = Math.floor(sp * ABILITIES.rally.speedPct / 100);
    if (u.charge > b.t) sp = Math.floor(sp * ABILITIES.charge.speedPct / 100);
    if (ev && (u.wx !== tx || u.wy !== ty)) ev.push({ e: 'move', u: u.i, x: u.x, y: u.y, tx, ty, speed: sp });
    u.wx = tx; u.wy = ty;
    const dx = tx - u.x, dy = ty - u.y, d2 = dx * dx + dy * dy;
    if (d2 <= sp * sp) { u.x = tx; u.y = ty; return; }
    const d = isqrt(d2);
    u.x += Math.trunc(dx * sp / d); u.y += Math.trunc(dy * sp / d);
  }
  function unitDamage(b, u) {
    let d = u.dmg;
    if (u.rally > b.t) d = Math.floor(d * ABILITIES.rally.dmgPct / 100);
    if (u.charge > b.t) d = Math.floor(d * ABILITIES.charge.dmgPct / 100);
    return d;
  }
  function strike(b, u, s, ev) {
    const R = ROLES[u.role];
    let d = unitDamage(b, u);
    u.cd = u.cdm;
    if (ev && u.rng >= 1500) ev.push({ e: 'shot', k: 'u', id: u.i, x: u.x, y: u.y, tx: s.x, ty: s.y, splash: R.structuresOnly ? R.splash : 0 });
    if (R.buildingMul && s.kind === S_BLD && !s.def) d *= R.buildingMul;
    if (R.wallMul && s.kind === S_WALL) {
      d *= R.wallMul;
      const r2 = R.splash * R.splash, S = b.S, sx = s.x, sy = s.y;
      for (let j = 0; j < S.length; j++) {
        const o = S[j];
        if (o.alive && o.kind === S_WALL && o !== s) { const dx = o.x - sx, dy = o.y - sy; if (dx * dx + dy * dy <= r2) hitStruct(b, o, d, ev, u.i); }
      }
    } else if (R.structuresOnly) {
      const r2 = R.splash * R.splash, S = b.S, sx = s.x, sy = s.y;
      for (let j = 0; j < S.length; j++) {
        const o = S[j];
        if (o.alive && o.kind !== S_TRAP && o !== s) { const dx = o.x - sx, dy = o.y - sy; if (dx * dx + dy * dy <= r2) hitStruct(b, o, d, ev, u.i); }
      }
    }
    hitStruct(b, s, d, ev, u.i);
  }
  function engage(b, u, s, ev) {                           // in reach: strike when ready; else close in
    const dx = s.x - u.x, dy = s.y - u.y, r = u.rng + 500;
    if (dx * dx + dy * dy <= r * r) { if (u.cd === 0) strike(b, u, s, ev); return; }
    moveToward(b, u, s.x, s.y, ev);
  }

  function actAttacker(b, u, F, ev) {
    if (u.cd > 0) u.cd--;
    const S = b.S, R = ROLES[u.role];
    // a defender within reach comes first, for the roles that fight people at all
    if (b.nGuards > 0 && u.cls === K_ANY && !R.structuresOnly) {
      const r = u.rng + 300, r2 = r * r, Us = b.U;
      let best = null, bd = r2 + 1;
      for (let j = 0; j < Us.length; j++) {
        const o = Us[j];
        if (!o.alive || o.team !== 1) continue;
        const dx = o.x - u.x, dy = o.y - u.y, d2 = dx * dx + dy * dy;
        if (d2 < bd) { bd = d2; best = o; }
      }
      if (best) {
        if (u.cd === 0) {
          u.cd = u.cdm;
          if (ev && u.rng >= 1500) ev.push({ e: 'shot', k: 'u', id: u.i, x: u.x, y: u.y, tx: best.x, ty: best.y, splash: 0 });
          hitUnit(b, best, unitDamage(b, u), ev, u.i);
        }
        return;
      }
    }
    let s = u.tgt >= 0 ? S[u.tgt] : null;
    if (s && !s.alive) { s = null; u.tgt = -1; }
    const reach = u.rng + 500, reach2 = reach * reach;
    if (s) { const dx = s.x - u.x, dy = s.y - u.y; if (dx * dx + dy * dy <= reach2) { if (u.cd === 0) strike(b, u, s, ev); return; } }
    const k = effClass(b, u.cls);
    if (u.rng >= 1500 && ((b.t + u.i) & 3) === 0) {        // anything of its kind already in reach?
      let best = null, bd = reach2 + 1;
      for (let j = 0; j < S.length; j++) {
        const o = S[j];
        if (!o.alive || o.kind === S_TRAP || !isTarget(o, k)) continue;
        const dx = o.x - u.x, dy = o.y - u.y, d2 = dx * dx + dy * dy;
        if (d2 < bd) { bd = d2; best = o; }
      }
      if (best) { u.tgt = best.i; if (u.cd === 0) strike(b, u, best, ev); return; }
    }
    const W = b.W, cx = Math.floor(u.x / CELL), cy = Math.floor(u.y / CELL), c = cy * W + cx;
    const jump = R.jumpsWalls === true;
    const here = b.cell[c];
    if (here && !(jump && S[here - 1].kind === S_WALL)) { u.tgt = here - 1; engage(b, u, S[here - 1], ev); return; }
    let f = field(b, F, k);
    if (f.dist[c] >= INF) { if (k === K_ANY) return; f = field(b, F, K_ANY); if (f.dist[c] >= INF) return; }
    const nx = f.next[c];
    if (nx < 0) { u.tgt = f.src[c]; engage(b, u, S[u.tgt], ev); return; }
    const there = b.cell[nx];
    if (there && !(jump && S[there - 1].kind === S_WALL)) { u.tgt = there - 1; engage(b, u, S[there - 1], ev); return; }
    const ny = Math.floor(nx / W);
    moveToward(b, u, (nx - ny * W) * CELL + CELL / 2, ny * CELL + CELL / 2, ev);
  }

  function actHealer(b, u, F, ev) {
    if (u.cd > 0) u.cd--;
    const Us = b.U, R = ROLES.healer;
    let near = null, nd = INF * 4;
    for (let j = 0; j < Us.length; j++) {
      const o = Us[j];
      if (!o.alive || o.team !== 0 || o.role === 'healer') continue;
      const dx = o.x - u.x, dy = o.y - u.y, d2 = dx * dx + dy * dy;
      if (d2 < nd) { nd = d2; near = o; }
    }
    if (!near) return;
    if (u.cd === 0) {
      const r2 = u.rng * u.rng;
      let worst = null;
      for (let j = 0; j < Us.length; j++) {
        const o = Us[j];
        if (!o.alive || o.team !== 0 || o.role === 'healer' || o.hp >= o.max) continue;
        const dx = o.x - u.x, dy = o.y - u.y;
        if (dx * dx + dy * dy > r2) continue;
        if (!worst || o.hp * worst.max < worst.hp * o.max) worst = o;
      }
      if (worst) {
        u.cd = u.cdm;
        const amt = R.heal[u.lvl - 1], s2 = R.splash * R.splash, wx = worst.x, wy = worst.y;
        for (let j = 0; j < Us.length; j++) {
          const o = Us[j];
          if (!o.alive || o.team !== 0 || o.hp >= o.max) continue;
          const dx = o.x - wx, dy = o.y - wy;
          if (dx * dx + dy * dy > s2) continue;
          o.hp = Math.min(o.max, o.hp + amt);
          if (ev) ev.push({ e: 'heal', u: o.i, by: u.i, amt, hp: o.hp });
        }
      }
    }
    if (nd <= 1500 * 1500) return;
    // walk to the nearest friend: straight when the way is clear, else the way the army went
    const dx = near.x - u.x, dy = near.y - u.y, d = isqrt(nd) || 1, W = b.W;
    const px = u.x + Math.trunc(dx * u.spd / d), py = u.y + Math.trunc(dy * u.spd / d);
    if (!b.cell[Math.floor(py / CELL) * W + Math.floor(px / CELL)]) { moveToward(b, u, near.x, near.y, ev); return; }
    const c = Math.floor(u.y / CELL) * W + Math.floor(u.x / CELL), f = field(b, F, K_ANY), nx = f.next[c];
    if (f.dist[c] >= INF || nx < 0 || b.cell[nx]) return;
    const ny = Math.floor(nx / W);
    moveToward(b, u, (nx - ny * W) * CELL + CELL / 2, ny * CELL + CELL / 2, ev);
  }

  // A defender from a guard house: it knows its own town, so it walks straight at the nearest attacker.
  function actGuard(b, u, ev) {
    if (u.cd > 0) u.cd--;
    const Us = b.U;
    let best = null, bd = INF * 4;
    for (let j = 0; j < Us.length; j++) {
      const o = Us[j];
      if (!o.alive || o.team !== 0) continue;
      const dx = o.x - u.x, dy = o.y - u.y, d2 = dx * dx + dy * dy;
      if (d2 < bd) { bd = d2; best = o; }
    }
    if (!best) return;
    const r = u.rng + 300;
    if (bd <= r * r) { if (u.cd === 0) { u.cd = u.cdm; hitUnit(b, best, u.dmg, ev, -1 - u.i); } return; }
    moveToward(b, u, best.x, best.y, ev);
  }

  // ---------------------------------------------------------------- structures
  function actStructure(b, s, ev) {
    const Us = b.U;
    if (s.kind === S_TRAP) {
      const T = DEFENCES.trap, t2 = T.trigger * T.trigger;
      let sprung = false;
      for (let j = 0; j < Us.length && !sprung; j++) {
        const o = Us[j];
        if (o.alive && o.team === 0) { const dx = o.x - s.x, dy = o.y - s.y; if (dx * dx + dy * dy <= t2) sprung = true; }
      }
      if (!sprung) return;
      s.alive = false;
      if (ev) ev.push({ e: 'trap', s: s.i, x: s.x, y: s.y, radius: s.spl });
      const r2 = s.spl * s.spl;
      for (let j = 0; j < Us.length; j++) {
        const o = Us[j];
        if (o.alive && o.team === 0) { const dx = o.x - s.x, dy = o.y - s.y; if (dx * dx + dy * dy <= r2) hitUnit(b, o, s.dmg, ev, -1000 - s.i); }
      }
      return;
    }
    if (s.kind === S_GUARD) {
      if (s.out || ((b.t + s.i) & 1)) return;
      const T = DEFENCES.guard, r2 = T.sight * T.sight;
      for (let j = 0; j < Us.length; j++) {
        const o = Us[j];
        if (o.alive && o.team === 0) { const dx = o.x - s.x, dy = o.y - s.y; if (dx * dx + dy * dy <= r2) { release(b, s, ev); return; } }
      }
      return;
    }
    if (!s.dmg) return;
    if (s.cd > 0) { s.cd--; return; }
    const r2 = s.rng * s.rng, m2 = s.min * s.min;
    let best = null, bd = r2 + 1;
    for (let j = 0; j < Us.length; j++) {
      const o = Us[j];
      if (!o.alive || o.team !== 0) continue;
      const dx = o.x - s.x, dy = o.y - s.y, d2 = dx * dx + dy * dy;
      if (d2 < bd && d2 >= m2) { bd = d2; best = o; }
    }
    if (!best) { s.cd = 1; return; }
    s.cd = s.cdm - 1;
    if (ev) ev.push({ e: 'shot', k: 's', id: s.i, x: s.x, y: s.y, tx: best.x, ty: best.y, splash: s.spl });
    if (s.spl) {
      const q2 = s.spl * s.spl, bx = best.x, by = best.y;
      for (let j = 0; j < Us.length; j++) {
        const o = Us[j];
        if (o.alive && o.team === 0) { const dx = o.x - bx, dy = o.y - by; if (dx * dx + dy * dy <= q2) hitUnit(b, o, s.dmg, ev, -1000 - s.i); }
      }
    } else hitUnit(b, best, s.dmg, ev, -1000 - s.i);
  }

  // ---------------------------------------------------------------- commands
  function canDrop(b, x, y) {
    if (!isInt(x) || !isInt(y) || x < 0 || y < 0 || x >= b.W * CELL || y >= b.H * CELL) return false;
    return !b.nodrop[Math.floor(y / CELL) * b.W + Math.floor(x / CELL)];
  }
  function spawn(b, role, x, y, ev) {
    const R = ROLES[role], lvl = b.levels[role];
    const u = { i: b.U.length, role, team: 0, lvl, x, y, hp: R.hp[lvl - 1], max: R.hp[lvl - 1], dmg: R.dmg[lvl - 1], rng: R.range, spd: R.speed,
      cdm: R.cd, cd: rnd(b) % 5, cls: R.jumpsWalls ? K_ARTJ : ROLE_CLASS[R.target], tgt: -1, alive: true, rally: 0, ward: 0, charge: 0, wx: -1, wy: -1 };
    b.U.push(u);
    b.used[role]++;
    if (role !== 'healer') { b.nAtk++; b.left--; }
    if (ev) ev.push({ e: 'spawn', u: u.i, role, team: 0, lvl, x, y });
    return u;
  }
  function fire(b, h, ev) {
    const H = b.heroes[h], u = b.U[H.u], A = ABILITIES[H.ability], Us = b.U, S = b.S;
    H.fired = true;
    if (ev) ev.push({ e: 'ability', hero: h, u: u.i, ability: H.ability, x: u.x, y: u.y, radius: A.radius || 0 });
    if (H.ability === 'charge') { u.charge = b.t + A.ticks; return; }
    if (H.ability === 'rally' || H.ability === 'ward') {
      const r2 = A.radius * A.radius;
      for (let j = 0; j < Us.length; j++) {
        const o = Us[j];
        if (!o.alive || o.team !== 0) continue;
        const dx = o.x - u.x, dy = o.y - u.y;
        if (dx * dx + dy * dy <= r2) { if (H.ability === 'rally') o.rally = b.t + A.ticks; else o.ward = b.t + A.ticks; }
      }
      return;
    }
    const dmg = A.dmg[u.lvl - 1], r2 = A.radius * A.radius;
    let ox = u.x, oy = u.y;
    if (H.ability === 'fire' && u.tgt >= 0 && S[u.tgt].alive) { ox = S[u.tgt].x; oy = S[u.tgt].y; }
    for (let j = 0; j < Us.length; j++) {
      const o = Us[j];
      if (o.alive && o.team === 1) { const dx = o.x - ox, dy = o.y - oy; if (dx * dx + dy * dy <= r2) hitUnit(b, o, dmg, ev, u.i); }
    }
    if (H.ability === 'fire') {
      for (let j = 0; j < S.length; j++) {
        const o = S[j];
        if (o.alive && o.kind !== S_TRAP) { const dx = o.x - ox, dy = o.y - oy; if (dx * dx + dy * dy <= r2) hitStruct(b, o, dmg, ev, u.i); }
      }
      return;
    }
    const got = [];                                        // volley: the nearest few, nearest first
    for (let n = 0; n < A.targets; n++) {
      let best = null, bd = r2 + 1;
      for (let j = 0; j < S.length; j++) {
        const o = S[j];
        if (!o.alive || o.kind === S_TRAP || o.kind === S_WALL || got.indexOf(j) >= 0) continue;
        const dx = o.x - ox, dy = o.y - oy, d2 = dx * dx + dy * dy;
        if (d2 < bd) { bd = d2; best = o; }
      }
      if (!best) break;
      got.push(best.i);
    }
    for (const j of got) {
      if (ev) ev.push({ e: 'shot', k: 'u', id: u.i, x: u.x, y: u.y, tx: S[j].x, ty: S[j].y, splash: 0 });
      hitStruct(b, S[j], dmg, ev, u.i);
    }
  }
  function finish(b, why) { if (!b.over) { b.over = true; b.phase = 'over'; b.ended = why; } }
  function checkEnd(b) {
    if (b.over) return;
    if (b.down >= b.total) finish(b, 'destroyed');
    else if (b.start >= 0 && b.nAtk === 0 && b.left === 0) finish(b, 'army');
    else if (b.start >= 0 && b.t - b.start >= FIGHT_TICKS) finish(b, 'time');
  }

  // cmd = { t, kind:'drop', role, x, y } | { t, kind:'ability', hero } | { t, kind:'end' }. A command is for the
  // tick the battle stands at (cmd.t === battle.t); anything else is refused. Returns true when it was carried out.
  // Events it makes are kept and come out with the next step.
  function command(b, cmd) {
    if (!b || b.over || !cmd || typeof cmd !== 'object' || cmd.t !== b.t) return false;
    const ev = b.ev || (b.ev = []);
    if (cmd.kind === 'end') { finish(b, 'ended'); return true; }
    if (cmd.kind === 'drop') {
      const role = cmd.role;
      if (typeof role !== 'string' || !own(ROLES, role) || !canDrop(b, cmd.x, cmd.y)) return false;
      if (ROLES[role].hero) {
        const H = b.heroes[role];
        if (!H.has || H.u >= 0) return false;
        H.u = spawn(b, role, cmd.x, cmd.y, ev).i;
      } else {
        if (!(b.pool[role] > 0)) return false;
        b.pool[role]--;
        spawn(b, role, cmd.x, cmd.y, ev);
      }
      if (b.start < 0) { b.start = b.t; b.phase = 'fight'; }
      return true;
    }
    if (cmd.kind === 'ability') {
      const h = cmd.hero;
      if (typeof h !== 'string' || HERO_IDS.indexOf(h) < 0) return false;
      const H = b.heroes[h];
      if (!H.has || H.u < 0 || H.fired || !b.U[H.u].alive) return false;
      fire(b, h, ev);
      checkEnd(b);
      return true;
    }
    return false;
  }

  function tick(b, ev) {
    if (b.over) return;
    if (b.start < 0 && b.t >= SCOUT_TICKS) { b.start = b.t; b.phase = 'fight'; }
    if (b.start >= 0) {
      const Us = b.U, S = b.S;
      let F = fieldsOf(b);
      for (let j = 0; j < S.length; j++) { const s = S[j]; if (s.alive && s.kind === S_TRAP) actStructure(b, s, ev); }
      for (let j = 0; j < Us.length; j++) {
        const u = Us[j];
        if (!u.alive) continue;
        if (u.team === 1) { actGuard(b, u, ev); continue; }
        if (F.sv !== b.sv) F = fieldsOf(b);
        if (u.role === 'healer') actHealer(b, u, F, ev); else actAttacker(b, u, F, ev);
      }
      for (let j = 0; j < S.length; j++) { const s = S[j]; if (s.alive && s.kind !== S_TRAP && s.kind !== S_WALL) actStructure(b, s, ev); }
    }
    b.t++;
    checkEnd(b);
  }
  // One tick. Returns what happened in it (and in the commands given since the last step), for drawing.
  function step(b) {
    const ev = b.ev || [];
    b.ev = null;
    tick(b, ev);
    return ev;
  }
  function result(b) {
    const used = {};
    for (const r of ROLE_IDS.concat(HERO_IDS)) used[r] = b.used[r];
    return { over: b.over, stars: b.stars, pct: Math.floor(b.down * 100 / b.total), hubDown: b.hubDown, destroyed: b.down, used, ticks: b.t, ended: b.ended, refused: b.refused };
  }
  // What the server calls: the whole battle from the commands. Commands must come in order of t; one that is out of
  // order, late or against the rules is refused and counted in result.refused (an honest client never has one).
  function replay(opts) {
    const b = create(opts), cmds = opts.commands == null ? [] : opts.commands;
    if (!Array.isArray(cmds) || cmds.length > MAX_COMMANDS) fail('commands');
    let i = 0;
    while (!b.over) {
      while (i < cmds.length) {
        const c = cmds[i];
        if (c && typeof c === 'object' && isInt(c.t) && c.t > b.t) break;
        if (!command(b, c)) b.refused++;
        i++;
        if (b.over) break;
      }
      b.ev = null;
      tick(b, null);
    }
    b.refused += cmds.length - i;
    return result(b);
  }

  // ---------------------------------------------------------------- generated rivals
  // What a town at these trophies is like: the level of the town, of the attacker's units that should meet it, and
  // of its defences (tenths: 15 = half at level 1, half at level 2).
  function tierFor(trophies) {
    const t = clampInt(trophies, 0, 6000, 0);
    const townLevel = t < 300 ? 3 : t < 800 ? 4 : 5;
    return {
      townLevel,
      unitLevel: Math.min(rules.unitLevelCap[townLevel - 1], 1 + Math.floor(t / 400)),
      defLevel10: t < 800 ? Math.min(rules.defLevelCap[townLevel - 1] * 10, 10 + Math.floor(t / 150)) : Math.min(30, 18 + Math.floor((t - 800) / 200)),
      buildingLevel10: Math.min(30, 10 + Math.floor(t / 140)),
      fill: 85, spread: 15,                                  // percent of the allowed towers, walls and traps it has built: 70 to 100
      built: Math.min(100, 72 + Math.floor(t / 10)),         // ... times this: a beginner's town is not finished (all of it from 280 trophies)
    };
  }
  const GRIDS = [[9, 15], [9, 17], [11, 15], [11, 17], [11, 19]];
  // Diamond angle of (dx, dy): 0 to 4 round the circle, from + and / alone.
  function dangle(dx, dy) {
    if (dx === 0 && dy === 0) return 0;
    const a = Math.abs(dx) + Math.abs(dy), p = dx / a;
    return dy >= 0 ? 1 - p : 3 + p;
  }
  // A generated rival: a walled town with houses outside the walls. The inner town grows from the hub by the sim's
  // touching rule; round it runs a yard where the towers, artillery and guard house stand, and round the yard the
  // wall; one or two streets cross yard and wall, and the rest of the town grows outside from those. Every town of a
  // trophy level is defended alike (70 to 100 percent of its towers, walls and traps, all of its artillery); what
  // differs is the shape: how much is inside the walls, where the gates and the guns are, how the outside sprawls.
  function generateBase(opts) {
    opts = opts || {};
    let st = seedOf(String(opts.world || '') + ':' + String(opts.seed));
    const r = () => { st = xs(st) || 1; return st >>> 0; };
    for (let i = 0; i < 4; i++) r();
    const trophies = clampInt(opts.trophies, 0, 6000, 0), T = tierFor(trophies), L = T.townLevel;
    let ids = (Array.isArray(opts.townIds) ? opts.townIds : BUILDING_IDS).filter(id => typeof id === 'string' && own(BUILDINGS, id) && id !== 'hub' && BUILDINGS[id] <= L);
    if (!ids.length) ids = BUILDING_IDS.filter(id => id !== 'hub' && BUILDINGS[id] <= L);
    const want = L === 3 ? 14 + r() % 7 : L === 4 ? 24 + r() % 9 : 36 + Math.min(18, Math.floor((trophies - 800) / 130)) + r() % 9;
    let inner = Math.max(7, Math.floor(want * (L === 3 ? 40 + r() % 16 : L === 4 ? 78 + r() % 18 : 88 + r() % 13) / 100));   // a beginner's wall holds half the town      // a beginner's town is one piece, with no yard
    const room = g => Math.floor((g[0] - 6) * (g[1] - 6) * 7 / 10);
    const mine = GRIDS.slice(0, L === 3 ? 2 : L === 4 ? 4 : 5);
    let fits = mine.filter(g => room(g) >= inner);
    if (!fits.length) fits = GRIDS.filter(g => room(g) >= inner);
    if (!fits.length) { fits = [GRIDS[GRIDS.length - 1]]; inner = room(fits[0]); }
    const g = fits[r() % fits.length], rows = g[0], cols = g[1], N = rows * cols;
    const pickLevel = (lvl10, cap) => Math.min(cap, Math.floor(lvl10 / 10) + (r() % 10 < lvl10 % 10 ? 1 : 0));

    const at = new Int8Array(N), hr = Math.floor(rows / 2), hc = Math.floor(cols / 2);     // 0 empty, 1 building, 2 piece, 3 kept clear
    const buildings = [{ id: 'hub', r: hr, c: hc, lvl: Math.min(3, 2 + Math.floor(trophies / 1600)) }];
    at[hr * cols + hc] = 1;
    let front = [], inFront = new Uint8Array(N), margin = 3;
    const open = k => {
      const rr = Math.floor(k / cols), cc = k - rr * cols;
      const tryAdd = (y, x) => {
        if (y < margin || x < margin || y >= rows - margin || x >= cols - margin) return;
        const n = y * cols + x;
        if (!at[n] && !inFront[n]) { inFront[n] = 1; front.push(n); }
      };
      tryAdd(rr - 1, cc); tryAdd(rr + 1, cc); tryAdd(rr, cc - 1); tryAdd(rr, cc + 1);
    };
    const count = {}, weights = ids.map(id => 5 - BUILDINGS[id]), wsum = weights.reduce((a, x) => a + x, 0);
    const build = k => {
      let id = ids[0];
      for (let n = 0; n < 6; n++) {
        let x = r() % wsum, j = 0;
        while (x >= weights[j]) { x -= weights[j]; j++; }
        id = ids[j];
        if ((count[id] || 0) < (BUILDINGS[id] >= 4 ? 1 : BUILDINGS[id] === 3 ? 2 : 5)) break;
      }
      count[id] = (count[id] || 0) + 1;
      at[k] = 1;
      const rr = Math.floor(k / cols);
      buildings.push({ id, r: rr, c: k - rr * cols, lvl: pickLevel(T.buildingLevel10, 3) });
      open(k);
    };
    const grow = (total, tries, wr, wc) => {
      while (buildings.length < total && front.length) {
        let bi = -1, bs = INF;
        for (let n = 0; n < tries; n++) {
          const i = r() % front.length, k = front[i], rr = Math.floor(k / cols), cc = k - rr * cols;
          const sc = (rr - hr) * (rr - hr) * wr + (cc - hc) * (cc - hc) * wc;
          if (sc < bs) { bs = sc; bi = i; }
        }
        const k = front[bi];
        front[bi] = front[front.length - 1]; front.pop();
        if (!at[k]) build(k);
      }
    };
    // the cells round the cells marked in `set` (8 neighbours) that are still empty
    const ringOf = set => {
      const out = [];
      for (let k = 0; k < N; k++) {
        if (at[k] || set[k]) continue;
        const rr = Math.floor(k / cols), cc = k - rr * cols;
        let touch = false;
        for (let e = 0; e < 8 && !touch; e++) { const y = rr + DY[e], x = cc + DX[e]; if (y >= 0 && x >= 0 && y < rows && x < cols && set[y * cols + x]) touch = true; }
        if (touch) out.push(k);
      }
      return out;
    };
    const byAngle = list => list.sort((a, b2) => {
      const ar = Math.floor(a / cols), br = Math.floor(b2 / cols);
      return dangle(a - ar * cols - hc, ar - hr) - dangle(b2 - br * cols - hc, br - hr) || a - b2;
    });

    // 1. the inner town
    open(hr * cols + hc);
    grow(1 + inner, 2 + r() % 3, 2 + r() % 5, 1 + r() % 3);
    const core = new Uint8Array(N);
    for (let k = 0; k < N; k++) if (at[k] === 1) core[k] = 1;
    const yard = ringOf(core), inside = new Uint8Array(N);
    for (let k = 0; k < N; k++) inside[k] = core[k];
    for (const k of yard) inside[k] = 1;
    const wallLine = ringOf(inside), isLine = new Uint8Array(N);
    for (const k of wallLine) isLine[k] = 1;

    // 2. the streets out: a yard cell beside the inner town and the wall cell straight beyond it
    const gates = [];
    if (buildings.length < want + 1) {
      const cand = [];
      for (const k of yard) {
        const rr = Math.floor(k / cols), cc = k - rr * cols;
        for (let e = 0; e < 4; e++) {
          const y = rr + DY[e], x = cc + DX[e], oy = rr - DY[e], ox = cc - DX[e];
          if (core[y * cols + x] && oy >= 0 && ox >= 0 && oy < rows && ox < cols && isLine[oy * cols + ox]) { cand.push([k, oy * cols + ox]); break; }
        }
      }
      for (let n = 1 + r() % 2; n > 0 && cand.length; n--) {
        let bi = r() % cand.length;
        if (gates.length) {
          let bs = -1;
          for (let i = 0; i < cand.length; i++) {
            const a = cand[i][0], b2 = gates[0][0], dr = Math.floor(a / cols) - Math.floor(b2 / cols), dc = a % cols - b2 % cols, d = dr * dr + dc * dc;
            if (d > bs) { bs = d; bi = i; }
          }
        }
        gates.push(cand[bi]);
        cand.splice(bi, 1);
      }
    }
    front = []; inFront = new Uint8Array(N); margin = 0;
    const outer = [];
    for (const gt of gates) { build(gt[0]); outer.push(gt[1]); }
    front = []; inFront = new Uint8Array(N);
    for (const k of outer) if (!at[k]) build(k);

    // 3. the guns in the yard, as far from each other as they can stand
    const fillOf = () => T.fill - T.spread + r() % (2 * T.spread + 1), shift = r() % 7 - 3;
    const allow = (id, pct) => Math.floor((rules.defCount[id][L - 1] * Math.min(100, pct) * T.built + 5000) / 10000);
    const dcap = rules.defLevelCap[L - 1], dl10 = L === 3 ? 10 : Math.max(10, Math.min(dcap * 10, T.defLevel10 + shift));
    const def = [], strong = [];
    for (let i = 0; i < allow('artillery', 100); i++) strong.push('artillery');
    if (trophies >= 200) for (let i = 0; i < allow('guard', 100); i++) strong.push('guard');      // a beginner's town has no guard house yet
    for (let i = allow('tower', fillOf()); i > 0; i--) strong.push('tower');
    const spots = yard.filter(k => !at[k]), placed = [];
    for (const id of strong) {
      if (!spots.length) break;
      let bi = r() % spots.length;
      if (placed.length) {
        let bs = -1;
        for (let i = 0; i < spots.length; i++) {
          const k = spots[i], rr = Math.floor(k / cols), cc = k - rr * cols;
          let m = INF;
          for (const p of placed) { const d = (p.r - rr) * (p.r - rr) + (p.c - cc) * (p.c - cc); if (d < m) m = d; }
          m = m * 8 + r() % 8;
          if (m > bs) { bs = m; bi = i; }
        }
      }
      const k = spots[bi], rr = Math.floor(k / cols), p = { id, r: rr, c: k - rr * cols, lvl: pickLevel(dl10, dcap) };
      spots[bi] = spots[spots.length - 1]; spots.pop();
      at[k] = 2;
      placed.push(p); def.push(p);
    }
    for (const k of spots) at[k] = 3;                        // the rest of the yard stays open

    // 4. the wall: all the way round when there is enough of it, else with a gap
    const line = byAngle(wallLine.filter(k => !at[k]));
    const walls = Math.min(allow('wall', fillOf() + 10), line.length), from = line.length ? r() % line.length : 0;
    const isWall = new Uint8Array(N);
    for (let i = 0; i < walls; i++) {
      const k = line[(from + i) % line.length], rr = Math.floor(k / cols);
      isWall[k] = 1; at[k] = 2;
      def.push({ id: 'wall', r: rr, c: k - rr * cols, lvl: pickLevel(dl10, dcap) });
    }

    // 5. the town outside the walls, from the streets
    for (const b of buildings) if (isLine[b.r * cols + b.c]) open(b.r * cols + b.c);
    grow(1 + want, 1 + r() % 3, 1 + r() % 4, 1 + r() % 3);

    // 6. traps on the way in, just outside the wall
    const near = ringOf(isWall);
    for (let i = allow('trap', fillOf()); i > 0 && near.length; i--) {
      const j = r() % near.length, k = near[j], rr = Math.floor(k / cols);
      near[j] = near[near.length - 1]; near.pop();
      at[k] = 2;
      def.push({ id: 'trap', r: rr, c: k - rr * cols, lvl: pickLevel(dl10, dcap) });
    }
    // a town that came out small for its level has older, bigger buildings instead
    for (let i = 1; impliedLevel(buildings) < L && i < buildings.length * 2; i++) { const b = buildings[1 + (i - 1) % (buildings.length - 1)]; if (b.lvl < 3) b.lvl++; }
    const base = normalizeBase({ rows, cols, level: L, buildings, def });
    base.name = null;
    base.trophies = trophies;
    return base;
  }

  // A generated FORT (BATTLES.md section 21): the practice rival when no real player stands within the trophy window,
  // laid out the way a player's fort is (js/fort.js template): the keep in the middle, guard houses on its corners and
  // the artillery on its sides, the barracks and storehouses round them, towers and watch posts on the ring inside the
  // wall, a square ring of wall (towers and storehouses close it where wall runs short; a beginner's is unfinished),
  // gates at the middles of sides with traps behind them. Its size and how much of it is built follow the trophies
  // (tierFor), exactly as a generated town's do. The same world, trophies and seed always give the same fort. No floats
  // decide anything: angles round the keep are the integer diamond angle.
  const FORT_SIDE = [9, 11, 12, 13, 15];
  const FORT_GEN = { tower: 100, wall: 90, trap: 90, artillery: 60, guard: 100, security: 100, outside: 50 };   // tools/battle-bot.mjs --fort: sensible armies win 57 to 70 percent at every band
  function generateFort(opts) {
    opts = opts || {};
    let st = seedOf('fort:' + String(opts.world || '') + ':' + String(opts.seed));
    const r = () => { st = xs(st) || 1; return st >>> 0; };
    for (let i = 0; i < 4; i++) r();
    const trophies = clampInt(opts.trophies, 0, 6000, 0), T = tierFor(trophies), L = T.townLevel, FL = Math.min(5, L);
    const n = FORT_SIDE[FL - 1], m = n >> 1, dcap = rules.defLevelCap[L - 1];
    const dl10 = L === 3 ? 10 : Math.max(10, Math.min(dcap * 10, T.defLevel10));
    const pickLevel = (lvl10, cap) => Math.min(cap, Math.floor(lvl10 / 10) + (r() % 10 < lvl10 % 10 ? 1 : 0));
    const fillOf = () => T.fill - T.spread + (r() % (2 * T.spread + 1));
    const allow = (id, pct) => Math.floor((rules.defCount[id][L - 1] * Math.min(100, pct) * T.built + 5000) / 10000);
    // A practice fort is a fair fight for the army of its trophies (tools/battle-bot.mjs --fort): part of what the level
    // allows (FORT_GEN percent), its storehouses and barracks outside the wall where raiders can reach them.
    const G = FORT_GEN, want = {
      tower: allow('tower', fillOf() * G.tower / 100), wall: allow('wall', (fillOf() + 10) * G.wall / 100), trap: allow('trap', fillOf() * G.trap / 100),
      artillery: allow('artillery', G.artillery), guard: trophies < 200 ? 0 : allow('guard', G.guard),
      hub: 1, habitat: 1, warehouse: Math.max(1, Math.floor(rules.fort.buildings.warehouse[L - 1] * T.built / 100)),
      security: Math.floor(rules.fort.buildings.security[L - 1] * T.built * G.security / 10000),
    };
    const turn = r() % 4, gates = want.wall >= 8 ? r() % 3 : 0;
    const left = Object.assign({}, want), used = new Uint8Array(n * n), out = [];
    const put = (id, rr, cc) => { if (rr < 0 || cc < 0 || rr >= n || cc >= n || used[rr * n + cc] || !(left[id] > 0)) return false; used[rr * n + cc] = 1; out.push({ id, r: rr, c: cc }); left[id]--; return true; };
    const cheb = (rr, cc) => Math.max(Math.abs(rr - m), Math.abs(cc - m));
    // the cells at distance d from the keep, in order round it (starting where `turn` says)
    const ring = d => { const cells = []; for (let rr = m - d; rr <= m + d; rr++) for (let cc = m - d; cc <= m + d; cc++) if (rr >= 0 && cc >= 0 && rr < n && cc < n && cheb(rr, cc) === d) cells.push({ r: rr, c: cc, a: (dangle(cc - m, rr - m) * 1000 + turn * 1000) % 4000 }); return cells.sort((p, q) => p.a - q.a || p.r - q.r || p.c - q.c); };
    const spread = (cells, k) => { const o = []; for (let i = 0; i < k && cells.length; i++) o.push(cells[Math.floor(i * cells.length / k) % cells.length]); return o; };
    // the ring's radius: room inside for what stands inside, wall enough to close it, the field beyond
    const inside = want.guard + want.artillery + want.security + Math.min(want.tower, 8);
    let k = 1; while (k < m - 1 && (2 * k - 1) * (2 * k - 1) - 1 < inside) k++;
    const kmax = Math.max(k, Math.min(m - 1, Math.floor((want.wall + want.tower + want.warehouse) / 8)));
    k = Math.min(m - 1, k + (kmax > k ? r() % (kmax - k + 1) : 0));
    put('hub', m, m);
    const mid = s => [[m - k, m], [m, m + k], [m + k, m], [m, m - k]][(s + turn) % 4], away = s => [[-1, 0], [0, 1], [1, 0], [0, -1]][(s + turn) % 4];
    const gateCells = new Uint8Array(n * n), gs = gates === 2 ? [0, 2] : gates === 1 ? [0] : [];
    for (const s of gs) { const [gr, gc] = mid(s); gateCells[gr * n + gc] = 1; used[gr * n + gc] = 1; }
    for (const q of ring(1)) if (q.r !== m && q.c !== m) put('guard', q.r, q.c);
    for (const q of ring(1)) if (q.r === m || q.c === m) put('artillery', q.r, q.c);
    const inner = []; for (let d = 1; d < k; d++) for (const q of ring(d)) inner.push(q);
    for (const id of ['artillery', 'guard']) for (const q of inner) if (left[id] > 0) put(id, q.r, q.c);
    let inW = want.warehouse - Math.floor(want.warehouse * G.outside / 100);
    for (const q of inner) if (inW > 0 && put('warehouse', q.r, q.c)) inW--;
    if (k >= 2) {
      const ri = ring(k - 1).filter(q => !used[q.r * n + q.c]);
      for (const q of spread(ri, Math.min(left.tower, ri.length))) put('tower', q.r, q.c);
      for (const q of spread(ring(k - 1).filter(q => !used[q.r * n + q.c]), left.security)) put('security', q.r, q.c);
    }
    for (const q of inner) if (left.security > 0) put('security', q.r, q.c);
    // the wall from a point the seed picks, a cell at a time round the ring: an unfinished fort has a gap
    const wr = ring(k).filter(q => !used[q.r * n + q.c]), from = wr.length ? r() % wr.length : 0;
    for (let i = 0; i < wr.length; i++) { const q = wr[(from + i) % wr.length]; put('wall', q.r, q.c); }
    for (const s of gs) { const [gr, gc] = mid(s), [dr, dc] = away(s); put('trap', gr + dr, gc + dc); put('trap', gr + 2 * dr, gc + 2 * dc); }
    for (const q of spread(ring(k + 1).filter(q => !used[q.r * n + q.c]), left.trap)) put('trap', q.r, q.c);
    const rest = []; for (let d = k + 1; d <= m; d++) for (const q of ring(d)) rest.push(q);
    // the barracks and storehouses outside the wall, spread round it (a raid that cannot breach still takes something)
    const outside = ring(Math.min(m, k + 2)).filter(q => !used[q.r * n + q.c]);
    for (const q of spread(outside, left.habitat + left.warehouse)) put(left.habitat > 0 ? 'habitat' : 'warehouse', q.r, q.c);
    for (const id of ['tower', 'security', 'warehouse', 'habitat', 'artillery', 'guard', 'wall', 'trap']) for (const q of rest) if (left[id] > 0) put(id, q.r, q.c);
    const buildings = [], def = [];
    for (const d of out) {
      if (own(BUILDINGS, d.id)) buildings.push({ id: d.id, r: d.r, c: d.c, lvl: d.id === 'hub' ? Math.min(3, 2 + Math.floor(trophies / 1600)) : pickLevel(T.buildingLevel10, Math.min(3, FL)) });
      else def.push({ id: d.id, r: d.r, c: d.c, lvl: trophies < 280 ? 1 : pickLevel(dl10, dcap) });
    }
    const base = normalizeFort({ fort: 1, rows: n, cols: n, level: L, buildings, def });
    base.name = null;
    base.trophies = trophies;
    return base;
  }

  // ---------------------------------------------------------------- trophies, leagues, loot
  const divRound = (a, d) => Math.floor((a + d / 2) / d);
  const STAR_GAIN = [0, 60, 80, 100];
  // The attacker's and the defender's trophies before the battle, and the stars. A win is one star or more.
  function trophyChange(attacker, defender, starsWon) {
    const a = clampInt(attacker, 0, 1e6, 0), d = clampInt(defender, 0, 1e6, 0);
    const gap = Math.max(-600, Math.min(600, d - a));
    if (clampInt(starsWon, 0, 3, 0) >= 1) {
      const full = Math.max(5, Math.min(59, 30 + divRound(gap, 12)));
      const gain = Math.max(5, divRound(full * STAR_GAIN[clampInt(starsWon, 1, 3, 1)], 100));        // 1 star 60 percent, 2 stars 80, 3 all of it
      return { attacker: gain, defender: -Math.min(d, divRound(gain * 2, 3)) };
    }
    const loss = Math.max(5, Math.min(59, 20 - divRound(gap, 15)));
    return { attacker: -Math.min(a, loss), defender: divRound(loss * 2, 3) };
  }
  const TIER_NAMES = ['', 'I', 'II', 'III'];
  function league(trophies) {
    const t = clampInt(trophies, 0, 1e6, 0), Ls = rules.leagues;
    let i = 0;
    for (let j = 0; j < Ls.length; j++) if (t >= Ls[j].floor) i = j;
    const lo = Ls[i].floor, span = i + 1 < Ls.length ? Ls[i + 1].floor - lo : 1200, third = Math.floor(span / 3);
    const k = Math.min(2, Math.floor((t - lo) / third)), tier = 3 - k;                 // III, then II, then I
    const top = i + 1 >= Ls.length && k === 2;
    return { id: Ls[i].id, index: i, tier, name: Ls[i].name + ' ' + TIER_NAMES[tier], floor: lo + k * third, next: top ? null : k === 2 ? lo + span : lo + (k + 1) * third };
  }
  const LOOT_HOURS_PM = [0, 250, 500, 1000];              // thousandths of an hour of income, by stars
  const LOOT_MEDALS = [0, 1, 2, 4];
  function loot(opts) {
    opts = opts || {};
    const s = clampInt(opts.stars, 0, 3, 0);
    let i = 0;
    for (let j = 0; j < rules.leagues.length; j++) if (rules.leagues[j].id === opts.leagueId) i = j;
    if (s < 1) return { money: 0, medals: 0 };
    const income = Math.max(0, Number(opts.hourlyIncome) || 0), mul = Math.max(1, Number(opts.priceMul) || 1);
    const pay = Math.floor(income * LOOT_HOURS_PM[s] * (100 + 15 * i) / 100000);
    const least = Math.floor(150 * s * (i + 1) * mul);                                 // a new town with no income still wins something
    return { money: Math.max(pay, least), medals: LOOT_MEDALS[s] + Math.floor(i / 2) };
  }

  root.BattleCore = {
    VERSION, REPLAYS, ROLES, DEFENCES, ABILITIES, BUILDINGS, rules,
    buildingHp, normalizeBase, fortSpace, fortShape, validArmy, create, command, step, result, replay, generateBase, generateFort,
    trophyChange, league, loot, tierFor, canDrop, cellToPos,
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
