// ============================================================
// PORT SOLACE v2 — battle.js (Port Solace's copy of Build the Ages platform/play/js/battle.js): the battle state and rules in the game (BATTLES.md section 7, "Client as built").
// The army and its training queue, unit levels, heroes, the defence pieces of each town, the base a rival meets,
// trophies, medals, leagues, the season, the daily star bonus, the log, finding a rival and finishing a battle.
//
// Two modes. Signed out, or when the account service cannot be reached: local. The rival is a generated town
// (BattleCore.generateBase, named from BATTLE.rivals.towns), the result is worked out here and trophies live in the
// save. Signed in: through the account Worker (Account.battle*), which runs the fight again and believes only its own
// result; its loot arrives as a gift through /presence (gifts.js). Every server failure falls back: no match from the
// server means a local rival, and a finished battle whose result cannot be sent is kept in the save and sent again.
//
// Loaded only in a world built with battles on (tools/build-game.mjs adds js/battle-core.js, js/battle-data.js, this
// file and ui/battle-panel.js). Everything else asks `typeof Battle !== 'undefined'` first, so Port Solace and a world
// built with battles off run exactly as before.
//
// Time: Meta.now() (the wall clock), as build timers use. A queue entry carries its own readyAt, so training goes on
// while the game is closed; a clock that went back never makes an entry wait longer than its own length.
//
// Port Solace: index.html loads this file with js/battle-core.js and js/battle-data.js (no build step), so battles are
// always on here. Changes from Build the Ages' copy, all marked /*ps*/: the game id for generated rivals, the wording
// (a station, not a town), and the fight screen's world carries the space field (BATTLE.field, the sector's nebula).
// Exports (global): Battle
// ============================================================
'use strict';

const Battle = (() => {
  const on = typeof BATTLE !== 'undefined' && !!BATTLE && typeof BattleCore !== 'undefined' && !!BattleCore;
  if (!on) return { on: false, fixup() { }, tick() { }, blocks() { return false; }, addMedals() { return 0; }, pieceAt() { return null; }, pieces() { return []; } };

  const BC = BattleCore, R = BC.rules;
  const ROLE_IDS = ['line', 'ranged', 'shield', 'raider', 'breaker', 'cavalry', 'siege', 'healer'];
  const HERO_IDS = ['hero1', 'hero2'], DEF_IDS = ['wall', 'tower', 'artillery', 'trap', 'guard'];
  const LOG_MAX = 20, REPLAYS_KEPT = 6, PENDING_GIVE_UP_MS = 30 * 60e3, RETRY_MS = 20e3, BASE_PUSH_MS = 60e3;
  const LEAGUE_AM = [0, 5, 10, 15, 20, 30, 40, 60];            // premium currency for reaching a league the first time
  const PACK_LEAGUES = ['gold', 'master'];           // a theme pack too, when Packs.grant exists (recorded until then)
  const STAR_BONUS = { stars: 5, am: 3 }, CHEST = { medals: 3 };
  const RAID_MS = [6 * 3600e3, 12 * 3600e3];                   // signed out: a generated raid on the town now and then
  // Attacks won in a row: from this many on, each win pays this many medals more (the account Worker's PAY.streakMedals:
  // change both together). A raid that beat the town can be answered once, for REVENGE_MS.
  const STREAK = [[3, 1], [5, 2], [10, 3]], REVENGE_MS = 7 * 86400e3;
  // Practice forts (BATTLES.md section 22): full spoils for the day's first 10 wins against them, half up to 20, then
  // trophies only (the account Worker's PAY.practiceFull and practiceMax: change both together).
  const PRACTICE = { full: 10, max: 20 };
  // Raid and ranked battles (BATTLES.md section 26). Ranked: trophies as before, at most rankedPerDay begun in one UTC day.
  // Raid: as many as the hourly limits allow, no trophies won or lost on either side, full spoils for the day's first
  // raidFull wins, half up to raidMax, then nothing (the account Worker's PAY.rankedPerDay, raidFull, raidMax: change both
  // together). Signed in the Worker keeps the count and decides; signed out the save keeps its own.
  const MODES = { rankedPerDay: 8, raidFull: 10, raidMax: 20 };
  const raidShare = n => (n >= MODES.raidMax ? 0 : n >= MODES.raidFull ? 0.5 : 1);
  const DAY_MS = 86400e3;
  const streakMedals = n => { let m = 0; for (const [at, md] of STREAK) if (n >= at) m = md; return m; };
  const streakNext = n => { for (const [at, md] of STREAK) if (n < at) return { at, medals: md }; return null; };
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const int = (v, lo, hi, d) => { const n = Math.floor(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
  const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
  const now = () => Meta.now();
  let drawn = 0;
  const rand32 = () => { try { const u = new Uint32Array(1); crypto.getRandomValues(u); return u[0] >>> 0; } catch (e) { return (Date.now() ^ Math.imul(++drawn, 0x9e3779b1) ^ 0x5bd1e995) >>> 0; } };   // never Math.random: the sim's seeded runs must not shift
  const emit = (kind, data) => Sim.emit('battle', Object.assign({ kind }, data || {}));
  const word = (k, d) => { const w = BATTLE.words && BATTLE.words[k]; return typeof w === 'string' && w ? w : d; };

  const S = { newDef: [], away: null, scout: null, waiters: {}, lastOut: null, skipped: [], match: null, fighting: false, ver: 0, cache: {}, sending: false, lastTry: 0, basePushed: '', basePushAt: 0, meAt: 0, board: null, boardAt: 0, serverRewards: [], serverLog: null, lastResult: null };
  const P = () => (Meta.profile && Meta.profile.battle) || null;

  // ---------------------------------------------------------------- the save (profile.battle), defaults only
  const utcDay = t => new Date(t).toISOString().slice(0, 10);
  const seasonKey = t => new Date(t).toISOString().slice(0, 7);
  function seasonEnd(t) { const d = new Date(t); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1); }
  function fresh(t) {
    return { v: 1, trophies: 0, best: 0, medals: 0, wins: 0, losses: 0, defWins: 0, defLosses: 0, army: {}, levels: {}, queue: [], rest: {}, def: {}, log: [],
      season: seasonKey(t), paid: {}, daily: { key: '', stars: 0, bonus: false, chest: false }, pending: [], rewards: [], shieldUntil: 0, raidAt: 0, nextId: 1, seen: false, streak: 0, bestStreak: 0, defSeenAt: 0, defGuide: 0, mode: 'ranked' };
  }
  // Called from Meta._fixup on every load, import and cloud pull. A save without the field gets the defaults; what is
  // there is cleaned so that nothing below has to doubt it. profile.v stays 2.
  function fixup(p, t) {
    const F = fresh(t || Date.now()), kind = v => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v);
    const b = isObj(p.battle) ? p.battle : (p.battle = {});
    for (const k in F) if (kind(b[k]) !== kind(F[k])) b[k] = F[k];
    for (const k of ['trophies', 'best', 'medals', 'wins', 'losses', 'defWins', 'defLosses', 'streak', 'bestStreak']) b[k] = int(b[k], 0, 1e9, 0);
    b.best = Math.max(b.best, b.trophies); b.bestStreak = Math.max(b.bestStreak, b.streak);
    if (!Number.isFinite(b.defSeenAt) || b.defSeenAt < 0) b.defSeenAt = 0;
    b.defGuide = b.defGuide === 1 ? 1 : 0;                      // the guided first placement: done once (or skipped), never again
    b.mode = b.mode === 'raid' ? 'raid' : 'ranked';             // the battle mode last chosen (section 26)
    for (const k of Object.keys(b.army)) { if (!ROLE_IDS.includes(k)) delete b.army[k]; else { b.army[k] = int(b.army[k], 0, 1000, 0); if (!b.army[k]) delete b.army[k]; } }
    for (const k of Object.keys(b.levels)) { if (!own(BC.ROLES, k)) delete b.levels[k]; else b.levels[k] = int(b.levels[k], 1, R.maxUnitLevel, 1); }
    b.queue = b.queue.filter(q => isObj(q) && ROLE_IDS.includes(q.role) && Number.isFinite(q.readyAt) && Number.isFinite(q.ms)).slice(0, 400);
    for (const k of Object.keys(b.rest)) if (!HERO_IDS.includes(k) || !Number.isFinite(b.rest[k])) delete b.rest[k];
    for (const sid of Object.keys(b.def)) {
      const m = b.def[sid], st = p.sectors && p.sectors[sid];
      if (!isObj(m)) { delete b.def[sid]; continue; }
      for (const key of Object.keys(m)) {
        const x = /^(\d{1,3}),(\d{1,3})$/.exec(key), d = m[key];
        let ok = !!x && isObj(d) && DEF_IDS.includes(d.id);
        if (ok && st && Array.isArray(st.grid)) { const row = st.grid[+x[1]]; ok = !!row && +x[2] < row.length && !row[+x[2]]; }   // never on a building, never off the grid
        if (!ok) delete m[key]; else d.lvl = int(d.lvl, 1, R.maxDefLevel, 1);
      }
    }
    b.log = b.log.filter(isObj).slice(0, LOG_MAX);
    b.pending = b.pending.filter(q => isObj(q) && typeof q.id === 'string' && isObj(q.army) && Array.isArray(q.commands)).slice(0, 5);
    b.rewards = b.rewards.filter(r => isObj(r) && typeof r.id === 'string').slice(0, 40);
    if (!isObj(b.daily) || typeof b.daily.key !== 'string') b.daily = F.daily;
    b.nextId = int(b.nextId, 1, 1e9, 1);
    if (typeof Fort !== 'undefined' && Fort && Fort.on) Fort.fixup(p, t);   // the fort (fort.js, BATTLES.md section 21): made, or taken over from the town's pieces, once
    S.ver++;
    return b;
  }

  // ---------------------------------------------------------------- the town a rival meets
  const sectorState = id => (Meta.profile && Meta.profile.sectors[id]) || null;
  const activeId = () => Meta.profile.activeSector;
  // the base in the shape BattleCore.normalizeBase wants: the grid, every building with its level, the pieces
  function baseOf(id) {
    const st = sectorState(id || activeId()); if (!st || !Array.isArray(st.grid)) return null;
    const buildings = [];
    for (let r = 0; r < st.grid.length; r++) for (let c = 0; c < st.grid[r].length; c++) {
      const m = st.grid[r][c]; if (!m) continue;
      const cell = st.cells && st.cells[`${r},${c}`];
      buildings.push({ id: m.id, r, c, lvl: int(cell && cell.lvl, 1, 3, 1) });
    }
    const def = {}, map = (P() && P().def[st.sector]) || {};
    for (const k of Object.keys(map)) def[k] = { id: map[k].id, lvl: map[k].lvl };
    return { rows: st.grid.length, cols: st.grid[0].length, level: int(st.level, 1, R.maxTownLevel, 1), buildings, def };
  }
  function cached(key, fn) { const c = S.cache[key]; if (c && c.ver === S.ver) return c.v; const v = fn(); S.cache[key] = { ver: S.ver, v }; return v; }
  // the same base as the core will fight on (clamped and in its fixed order); null when the core refuses it
  function normOf(id) {
    id = id || activeId();
    return cached('norm:' + id, () => { const b = baseOf(id); if (!b) return null; try { return BC.normalizeBase(b); } catch (e) { return null; } });
  }
  const levelOf = id => { const n = normOf(id); return n ? n.level : 1; };
  // The base raiders meet (BATTLES.md section 21): the fort, never the town (null until the fort has its keep). A game
  // without fort.js keeps the town as before.
  const hasFort = () => typeof Fort !== 'undefined' && !!Fort && !!Fort.on;
  function defNorm() { return hasFort() ? Fort.norm() : normOf(baseSector()); }
  const defName = () => { const st = sectorState(baseSector()); return String((st && st.name) || '').slice(0, 40); };
  // army space the fort's barracks adds to the town level's own
  const fortSpace = () => (hasFort() ? Fort.armySpace() : 0);
  // The town that fights: the one the player is in when it is big enough, else their biggest.
  function baseSector() {
    return cached('baseSector', () => {
      const p = Meta.profile, a = p.activeSector;
      if (levelOf(a) >= R.battleFrom) return a;
      let best = a, lvl = levelOf(a);
      for (const id of Object.keys(p.sectors)) { const l = levelOf(id); if (l > lvl) { lvl = l; best = id; } }
      return best;
    });
  }
  const townLevel = () => levelOf(baseSector());
  // the unlock ladder (ladder.js, LADDER.md): battles open at their town level once the ladder has shown them (never in a first
  // session, one new system a session); without ladder.js as before
  function ladderOk() { return typeof Ladder === 'undefined' || !Ladder || !Ladder.on || Ladder.ok('battles'); }
  function unlocked() { const b = P(); return !!b && (b.seen || townLevel() >= R.battleFrom) && ladderOk(); }

  // ---------------------------------------------------------------- money
  // The core's prices are thousandths of the world's price for one tier 1 building (its dock, the first thing every
  // town builds), raised by region like every price in the sim.
  function refPrice() {
    return cached('ref', () => {
      if (typeof MODULES === 'undefined') return 800;
      if (MODULES.dock && MODULES.dock.cost > 0) return MODULES.dock.cost;
      const t1 = Object.keys(MODULES).map(k => MODULES[k]).filter(d => d.tier === 1 && d.cost > 0).map(d => d.cost).sort((a, b) => a - b);
      return t1.length ? t1[t1.length >> 1] : 800;
    });
  }
  const tidy = v => (v >= 1000 ? Math.round(v / 50) * 50 : v >= 100 ? Math.round(v / 5) * 5 : Math.max(1, Math.round(v)));
  const price = (pm, sectorId) => tidy(pm / 1000 * refPrice() * Sim.priceMul(sectorState(sectorId || baseSector()) || Sim.state));
  const money = () => (Sim.state ? Sim.state.credits : 0);
  function pay(n, why) { const s = Sim.state; if (!s || s.credits < n) return false; s.credits -= n; Sim.earn(-n, why || 'battle'); Meta._syncWallet(); return true; }
  function addMedals(n) { const b = P(); if (!b) return 0; n = Math.round(Number(n) || 0); if (n) { b.medals = Math.max(0, b.medals + n); Meta._dirty(); emit('medals', { delta: n }); } return b.medals; }

  // ---------------------------------------------------------------- the army
  const spaceOf = units => { let n = 0; for (const k of Object.keys(units || {})) if (BC.ROLES[k]) n += (units[k] || 0) * BC.ROLES[k].space; return n; };
  const armyCap = () => R.armySpace[townLevel() - 1] + fortSpace();
  const queued = () => { const q = {}; for (const x of P().queue) q[x.role] = (q[x.role] || 0) + 1; return q; };
  const levelCap = () => R.unitLevelCap[townLevel() - 1];
  // a unit fights at its level, or at what the town allows when that is lower (the core refuses an army above the cap)
  const unitLevel = role => Math.min(levelCap(), int(P().levels[role], 1, R.maxUnitLevel, 1));
  const unitCost = role => price(BC.ROLES[role].cost[unitLevel(role) - 1]);
  const trainMs = role => BC.ROLES[role].trainSec * 1000;
  function canTrain(role, n) {
    n = n || 1;
    if (!ROLE_IDS.includes(role)) return { ok: false, why: 'unknown' };
    if (spaceOf(P().army) + spaceOf(queued()) + n * BC.ROLES[role].space > armyCap()) return { ok: false, why: 'space' };
    if (money() < unitCost(role) * n) return { ok: false, why: 'money', need: unitCost(role) * n - money() };
    return { ok: true };
  }
  function train(role, n) {
    n = int(n, 1, 100, 1);
    const chk = canTrain(role, n); if (!chk.ok) return chk;
    const b = P(), t = now(), cost = unitCost(role), ms = trainMs(role);
    if (!pay(cost * n, 'army')) return { ok: false, why: 'money' };
    let at = b.queue.length ? Math.max(t, b.queue[b.queue.length - 1].readyAt) : t;
    for (let i = 0; i < n; i++) { at += ms; b.queue.push({ role, ms, readyAt: at, cost }); }
    Meta._dirty(); Sim.emit('change'); emit('queue');
    return { ok: true, cost: cost * n, readyAt: at };
  }
  // the times of everything behind a change follow from the head: one unit trains at a time
  function requeue(t) { const b = P(); if (!b.queue.length) return; let at = Math.min(Math.max(t, b.queue[0].readyAt - b.queue[0].ms), t); for (const q of b.queue) { at += q.ms; q.readyAt = at; } }
  function cancelTraining(i) {
    const b = P(), q = b.queue[i]; if (!q) return { ok: false };
    const t = now(), head = b.queue[0], started = i === 0 ? null : head.readyAt - head.ms;
    b.queue.splice(i, 1);
    if (b.queue.length) { let at = i === 0 ? t : Math.min(t, started); for (const x of b.queue) { at += x.ms; x.readyAt = at; } }
    Meta.addCredits(q.cost, 'army');
    emit('queue');
    return { ok: true, refund: q.cost };
  }
  function trainingLeft(t) { const b = P(); return b.queue.length ? Math.max(0, b.queue[b.queue.length - 1].readyAt - (t || now())) : 0; }
  // premium currency may speed training (BATTLES.md section 4); it buys no unit, level or stat
  function finishTraining() {
    const b = P(), left = trainingLeft(); if (!b.queue.length) return { ok: false, cost: 0 };
    const cost = Meta.skipCost(left);
    if (!Meta.spendAM(cost, 'skip training')) return { ok: false, cost, why: 'am' };
    for (const q of b.queue) q.readyAt = 0;
    settleQueue(now());
    return { ok: true, cost };
  }
  // A recruit drive (the season pass and the medal shop, liveops.js): the training queue moves on by up to ms, free. It buys
  // no unit, level or stat; it only saves waiting, as premium currency may (finishTraining). Returns the ms it saved.
  function rush(ms) {
    const b = P(); if (!b || !b.queue.length || !(ms > 0)) return 0;
    const t = now(), d = Math.min(ms, trainingLeft(t)); if (!(d > 0)) return 0;
    for (const q of b.queue) q.readyAt -= d;
    settleQueue(t); Meta._dirty(); emit('queue');
    return d;
  }
  function settleQueue(t) {
    const b = P(); if (!b || !b.queue.length) return 0;
    const head = b.queue[0];
    if (head.readyAt - t > head.ms + 1000) { let at = t; for (const q of b.queue) { at += q.ms; q.readyAt = at; } }   // the clock went back: no unit takes longer than its own time
    let done = 0; const roles = {};
    while (b.queue.length && b.queue[0].readyAt <= t) { const q = b.queue.shift(); b.army[q.role] = (b.army[q.role] || 0) + 1; roles[q.role] = (roles[q.role] || 0) + 1; done++; }
    if (done) { Meta._dirty(); emit('trained', { roles, n: done }); }
    return done;
  }
  function dismiss(role, n) { const b = P(); n = Math.min(int(n, 1, 1000, 1), b.army[role] || 0); if (!n) return { ok: false }; b.army[role] -= n; if (!b.army[role]) delete b.army[role]; Meta._dirty(); emit('army'); return { ok: true }; }

  function upgradeInfo(role) {
    const Rr = BC.ROLES[role], lvl = int(P().levels[role], 1, R.maxUnitLevel, 1), cap = levelCap();
    if (lvl >= R.maxUnitLevel) return { lvl, max: true };
    return { lvl, next: lvl + 1, money: price(Rr.upMoney[lvl]), medals: Rr.upMedals[lvl], locked: lvl >= cap ? R.unitLevelCap.findIndex(c => c > lvl) + 1 : 0 };
  }
  function upgradeUnit(role) {
    if (!own(BC.ROLES, role)) return { ok: false, why: 'unknown' };
    const b = P(), u = upgradeInfo(role);
    if (u.max) return { ok: false, why: 'max' };
    if (u.locked) return { ok: false, why: 'town', need: u.locked };
    if (b.medals < u.medals) return { ok: false, why: 'medals', need: u.medals - b.medals };
    if (money() < u.money) return { ok: false, why: 'money', need: u.money - money() };
    pay(u.money, 'army'); b.medals -= u.medals; b.levels[role] = u.next;
    Meta._dirty(); Sim.emit('change'); emit('level', { role, lvl: u.next });
    return { ok: true, lvl: u.next };
  }

  // heroes: there from a town level, never bought, never used up; one that fought rests before it can fight again
  function hero(h) {
    const from = R.heroFrom[h], open = townLevel() >= from, t = now(), rest = P().rest[h] || 0;
    return { id: h, open, from, lvl: unitLevel(h), ready: open && rest <= t, restUntil: rest > t ? rest : 0, ability: (BATTLE.heroes[h] || {}).ability || R.heroAbility[h] };
  }
  // the army as the core takes it, as it stands now
  function armyNow() {
    const b = P(), units = {}, levels = {}, heroes = [], abilities = {};
    for (const r of ROLE_IDS) if (b.army[r] > 0) { units[r] = b.army[r]; levels[r] = unitLevel(r); }
    for (const h of HERO_IDS) { const x = hero(h); if (x.ready) { heroes.push(h); levels[h] = x.lvl; abilities[h] = x.ability; } }
    return { units, levels, heroes, abilities };
  }

  // ---------------------------------------------------------------- defence pieces
  const key = (r, c) => `${r},${c}`;
  const defMap = sid => { const b = P(); sid = sid || activeId(); return b.def[sid] || (b.def[sid] = {}); };
  function pieceAt(r, c, sid) { const b = P(); if (!b) return null; const m = b.def[sid || activeId()]; return (m && m[key(r, c)]) || null; }
  function pieces(sid) { const b = P(); if (!b) return []; const m = b.def[sid || activeId()] || {}; return Object.keys(m).map(k => { const i = k.indexOf(','); return { r: +k.slice(0, i), c: +k.slice(i + 1), id: m[k].id, lvl: m[k].lvl }; }); }
  const blocks = (r, c, st) => !!pieceAt(r, c, (st && st.sector) || undefined);
  function defCounts(sid) { const n = {}; for (const id of DEF_IDS) n[id] = 0; for (const d of pieces(sid)) n[d.id]++; return n; }
  const defLimit = (id, sid) => R.defCount[id][levelOf(sid || activeId()) - 1];
  const defLevelCap = sid => R.defLevelCap[levelOf(sid || activeId()) - 1];
  const defCost = (id, lvl) => price(BC.DEFENCES[id].cost[(lvl || 1) - 1], activeId());
  // a row beyond the coast is water (engine/sea.js; Port Solace has none): Auto-arrange lays nothing there (by hand a
  // player still may, as before: on a small plot the water can be the only room left)
  const dryRow = (r, s) => { try { return typeof EngineSpace === 'undefined' || typeof EngineSpace.isDry !== 'function' || EngineSpace.isDry(r, s); } catch (e) { return true; } };
  function cellFree(r, c) {
    const s = Sim.state;
    if (!s || !s.grid[r] || c < 0 || c >= s.grid[r].length) return 'off';
    if (s.grid[r][c]) return 'building';
    if (!Sim.inPlot(r, c, s)) return 'plot';
    if (pieceAt(r, c)) return 'piece';
    return '';
  }
  function canPlaceDef(id, r, c) {
    if (!DEF_IDS.includes(id)) return { ok: false, why: 'unknown' };
    const why = cellFree(r, c); if (why) return { ok: false, why };
    if (defCounts()[id] >= defLimit(id)) return { ok: false, why: 'count' };
    if (money() < defCost(id, 1)) return { ok: false, why: 'money', need: defCost(id, 1) - money() };
    return { ok: true };
  }
  const defChanged = (what, d) => { S.ver++; Meta._dirty(); Sim.emit('change'); emit('def', Object.assign({ what }, d)); };
  function placeDef(id, r, c) {
    const chk = canPlaceDef(id, r, c); if (!chk.ok) return chk;
    const cost = defCost(id, 1);
    pay(cost, 'defences'); defMap()[key(r, c)] = { id, lvl: 1 };
    defChanged('place', { id, r, c });
    return { ok: true, cost };
  }
  function moveDef(r, c, r2, c2) {
    const m = defMap(), d = m[key(r, c)]; if (!d) return { ok: false, why: 'none' };
    if (r === r2 && c === c2) return { ok: true };
    const why = cellFree(r2, c2); if (why) return { ok: false, why };
    delete m[key(r, c)]; m[key(r2, c2)] = d;
    defChanged('move', { id: d.id, r: r2, c: c2, from: { r, c } });
    return { ok: true };
  }
  function defUpgradeInfo(r, c) {
    const d = pieceAt(r, c); if (!d) return null;
    if (d.lvl >= R.maxDefLevel) return { lvl: d.lvl, max: true };
    const cap = defLevelCap();
    return { lvl: d.lvl, next: d.lvl + 1, money: defCost(d.id, d.lvl + 1), locked: d.lvl >= cap ? R.defLevelCap.findIndex(x => x > d.lvl) + 1 : 0 };
  }
  function upgradeDef(r, c) {
    const d = pieceAt(r, c), u = defUpgradeInfo(r, c); if (!d) return { ok: false, why: 'none' };
    if (u.max) return { ok: false, why: 'max' };
    if (u.locked) return { ok: false, why: 'town', need: u.locked };
    if (money() < u.money) return { ok: false, why: 'money', need: u.money - money() };
    pay(u.money, 'defences'); d.lvl = u.next;
    defChanged('upgrade', { id: d.id, r, c, lvl: d.lvl });
    return { ok: true, lvl: d.lvl };
  }
  // the refund rule: half of everything the piece cost, as a demolished building gives half its price
  function defRefund(d) { let n = 0; for (let l = 1; l <= d.lvl; l++) n += defCost(d.id, l); return Math.round(n * 0.5); }
  function removeDef(r, c) {
    const m = defMap(), d = m[key(r, c)]; if (!d) return { ok: false, why: 'none' };
    const refund = defRefund(d);
    delete m[key(r, c)];
    Sim.state.credits += refund; Sim.earn(refund, 'defences'); Meta._syncWallet();
    defChanged('remove', { id: d.id, r, c });
    return { ok: true, refund };
  }

  // ---------------------------------------------------------------- defences, guided (BATTLES.md section 17)
  // Nothing here changes a rule: placing, moving and paying go through the functions above. No random numbers.
  // How far a piece reaches, in cells from the middle of its cell: what a tower or the artillery can hit (the
  // artillery not nearer than `min`), how far a guard house sees, how near a trap lets someone come.
  function defReach(id) {
    const D = BC.DEFENCES[id]; if (!D) return null;
    const max = D.range || D.sight || D.trigger || 0;
    return max ? { max: max / 1000, min: (D.min || 0) / 1000, kind: D.range ? 'shot' : D.sight ? 'sight' : 'trigger' } : null;
  }
  // The four sides as the player sees them on the slanted map: rows count toward the lower left, columns toward the
  // lower right, so the side before the first row is the upper right ("north-east").
  const SIDE_IDS = ['ne', 'se', 'sw', 'nw'];
  function townShape() {
    const s = Sim.state; if (!s || !s.grid || !s.grid.length) return null;
    const pl = s.plot || { r0: 0, c0: 0, r1: s.grid.length - 1, c1: s.grid[0].length - 1 };
    let r0 = 1e9, c0 = 1e9, r1 = -1, c1 = -1, n = 0, sr = 0, sc = 0;
    for (let r = 0; r < s.grid.length; r++) for (let c = 0; c < s.grid[r].length; c++) { if (!s.grid[r][c]) continue; n++; sr += r; sc += c; if (r < r0) r0 = r; if (r > r1) r1 = r; if (c < c0) c0 = c; if (c > c1) c1 = c; }
    if (!n) return null;
    const free = [];
    for (let r = Math.max(0, pl.r0); r <= pl.r1 && r < s.grid.length; r++) for (let c = Math.max(0, pl.c0); c <= pl.c1 && c < s.grid[r].length; c++) if (!s.grid[r][c] && Sim.inPlot(r, c, s)) free.push({ r, c });
    return { box: { r0, c0, r1, c1 }, centre: { x: sc / n + 0.5, y: sr / n + 0.5 }, free, dry: free.filter(q => dryRow(q.r, s)), n };
  }
  // the middles of the cells that lie just outside the buildings' box on one side: where an attacker first stands
  function sidePoints(box, side) {
    const pts = [];
    if (side === 'ne' || side === 'sw') for (let c = box.c0; c <= box.c1; c++) pts.push({ x: c + 0.5, y: side === 'ne' ? box.r0 - 0.5 : box.r1 + 1.5 });
    else for (let r = box.r0; r <= box.r1; r++) pts.push({ x: side === 'nw' ? box.c0 - 0.5 : box.c1 + 1.5, y: r + 0.5 });
    return pts;
  }
  function sideCover(box, list) {
    const shooters = list.filter(d => d.id === 'tower' || d.id === 'artillery').map(d => ({ x: d.c + 0.5, y: d.r + 0.5, R: defReach(d.id) }));
    return SIDE_IDS.map(id => {
      const pts = sidePoints(box, id), seen = new Set(); let covered = 0;
      for (const p of pts) { let hit = false; shooters.forEach((t, i) => { const d = Math.hypot(p.x - t.x, p.y - t.y); if (d <= t.R.max && d >= t.R.min) { hit = true; seen.add(i); } }); if (hit) covered++; }
      return { id, points: pts.length, covered, shooters: seen.size };
    });
  }
  // how many more pieces the free land could take: a town that has filled its land has no room for a defence
  function defRoom() { const T = townShape(); return T ? Math.max(0, T.free.length - pieces().length) : 0; }
  const weakestOf = sides => sides.slice().sort((a, b) => a.covered / a.points - b.covered / b.points || a.shooters - b.shooters || SIDE_IDS.indexOf(a.id) - SIDE_IDS.indexOf(b.id))[0];
  // "Your defence at a glance": how many of each kind stand and may stand, and the side an attacker would choose.
  // state: 'none' (nothing stands), 'open' (a side nothing can shoot at), 'part' (a side partly out of reach), 'good'
  function defGlance() {
    return cached('glance:' + activeId(), () => {
      const T = townShape(), counts = defCounts(), kinds = DEF_IDS.map(id => ({ id, n: counts[id], limit: defLimit(id) }));
      const placed = kinds.reduce((a, k) => a + k.n, 0), allowed = kinds.reduce((a, k) => a + k.limit, 0);
      if (!T) return { kinds, placed, allowed, room: 0, sides: [], weakest: null, state: 'none' };
      const sides = sideCover(T.box, pieces()), w = weakestOf(sides), shooters = counts.tower + counts.artillery;
      return { kinds, placed, allowed, room: Math.max(0, T.free.length - placed), sides, weakest: w.id, state: !placed ? 'none' : !shooters || !w.covered ? 'open' : w.covered < w.points ? 'part' : 'good' };
    });
  }
  // The guided first placement: three steps, shown until done once or skipped (profile.battle.defGuide).
  // null when it is over, or where no tower may stand yet.
  function defGuide() {
    const b = P(); if (!b || b.defGuide || defLimit('tower') < 1) return null;
    const n = defCounts(), walls = Math.min(3, defLimit('wall'));
    return { step: n.tower < 1 ? 1 : n.wall < walls ? 2 : 3, tower: n.tower >= 1, wallsDone: n.wall >= walls, walls, wallsHave: n.wall };
  }
  function defGuideDone(skipped) { const b = P(); if (!b || b.defGuide) return false; b.defGuide = 1; S.ver++; Meta._dirty(); emit('def', { what: 'guide', skipped: !!skipped }); return true; }

  // Auto-arrange: a sensible place for every piece that stands and for the new ones the money reaches, at this town
  // level. The guard house and the artillery nearest the middle, towers spread round the buildings so every side is in
  // reach, one line of wall a step outside them starting on the side least in reach, traps where the wall ends. The same town, pieces and
  // purse always give the same answer. Returns { layout: [{ id, lvl, r, c, state: 'same'|'moved'|'new', from? }],
  // adds, moves, cost, same } or null where there is no town.
  function defArrange() {
    const T = townShape(); if (!T) return null;
    const s = Sim.state, have = pieces().sort((a, b) => b.lvl - a.lvl || a.r - b.r || a.c - b.c), counts = defCounts(), box = T.box;
    const taken = new Set(), cx = T.centre.x, cy = T.centre.y;
    const open = f => !taken.has(key(f.r, f.c));
    const nearest = (x, y, list) => { let best = null, bd = 1e9; for (const f of list || T.dry) { if (!open(f)) continue; const d = Math.hypot(f.c + 0.5 - x, f.r + 0.5 - y); if (d < bd - 1e-9) { bd = d; best = f; } } return best; };
    // how many steps of free land lie between a cell and the nearest building (1: it touches one, corners count)
    const built = (r, c) => !!(s.grid[r] && s.grid[r][c]);
    const stepsOut = f => { for (let k = 1; k <= 3; k++) for (let r = f.r - k; r <= f.r + k; r++) for (let c = f.c - k; c <= f.c + k; c++) if (built(r, c)) return k; return 4; };
    // the free cells at one distance from the town, in order round it
    const band = [[], [], [], [], []];
    for (const f of T.dry) band[stepsOut(f)].push({ r: f.r, c: f.c, a: Math.atan2(f.r + 0.5 - cy, f.c + 0.5 - cx) });
    for (const b of band) b.sort((p, q) => p.a - q.a || p.r - q.r || p.c - q.c);
    // from one cell of a band outward, one to each hand in turn
    const outward = (list, start) => { const n = list.length, o = []; if (!n) return o; o.push(list[start]); for (let i = 1; o.length < n; i++) { o.push(list[(start + i) % n]); if (o.length < n) o.push(list[(start - i + n * 2) % n]); } return o; };

    // what to lay out: all that stands, then new pieces while the money lasts, a round at a time so no kind is left
    // out. Walls only as far as one line round the town takes them: a second line is the player's own choice.
    const cap = id => (id === 'wall' ? Math.max(counts.wall, Math.min(defLimit(id), band[2].length)) : defLimit(id));
    const want = Object.assign({}, counts); let purse = money(), room = T.dry.length - have.filter(d => dryRow(d.r, s)).length;
    for (let bought = true; bought && room > 0;) {
      bought = false;
      for (const id of ['tower', 'guard', 'artillery', 'trap', 'wall']) {
        for (let i = id === 'wall' ? 4 : 1; i > 0 && room > 0; i--) { const cost = defCost(id, 1); if (want[id] >= cap(id) || purse < cost) break; want[id]++; purse -= cost; room--; bought = true; }
      }
    }
    const slots = { wall: [], tower: [], artillery: [], trap: [], guard: [] };
    const take = (id, f) => { if (!f) return false; taken.add(key(f.r, f.c)); slots[id].push({ r: f.r, c: f.c }); return true; };
    for (let i = 0; i < want.guard; i++) take('guard', nearest(cx, cy));
    for (let i = 0; i < want.artillery; i++) take('artillery', nearest(cx, cy));
    // towers: evenly round the cells that touch the town; fewer than four start toward a corner, where one sees two sides
    if (want.tower) {
      const ring = band[1].filter(open), n = want.tower, L = ring.length;
      const corner = n >= 4 || !L ? 0 : ring.reduce((b, q, i) => (Math.hypot(q.c - box.c1 - 1, q.r - box.r0 + 1) < Math.hypot(ring[b].c - box.c1 - 1, ring[b].r - box.r0 + 1) ? i : b), 0);
      for (let i = 0; i < n; i++) { const q = L ? ring[(corner + Math.round(i * L / n)) % L] : null; take('tower', q && open(q) ? q : nearest(q ? q.c + 0.5 : cx, q ? q.r + 0.5 : cy)); }
    }
    // walls one step outside the towers, from the middle of the side least in reach; traps where the wall ends
    const shots = slots.tower.map(q => ({ id: 'tower', r: q.r, c: q.c })).concat(slots.artillery.map(q => ({ id: 'artillery', r: q.r, c: q.c })));
    const weak = weakestOf(sideCover(box, shots)).id, pts = sidePoints(box, weak), mid = pts[Math.floor(pts.length / 2)];
    // One unbroken line: from the cell nearest the weak side's middle, a cell at a time to each hand in turn, always to
    // a cell that shares an edge with the line's end (cells that only touch at a corner do not join into a wall). What
    // the line cannot reach that way comes after, in the old order, so a count is still met where the land is broken.
    const from = list => {
      let b = -1, bd = 1e9; list.forEach((q, i) => { if (!open(q)) return; const d = Math.hypot(q.c + 0.5 - mid.x, q.r + 0.5 - mid.y); if (d < bd - 1e-9) { bd = d; b = i; } });
      if (b < 0) return [];
      const used = new Set([b]), out = [list[b]], ends = [list[b], list[b]];
      for (let grew = true; grew;) {
        grew = false;
        for (const side of [0, 1]) {
          const e = ends[side]; let pick = -1;
          list.forEach((q, i) => { if (pick < 0 && !used.has(i) && open(q) && Math.abs(q.r - e.r) + Math.abs(q.c - e.c) === 1) pick = i; });
          if (pick >= 0) { used.add(pick); out.push(list[pick]); ends[side] = list[pick]; grew = true; }
        }
      }
      return out.concat(outward(list, b).filter(q => !out.includes(q)));
    };
    const line = from(band[2]).concat(from(band[3]), from(band[1]), from(band[4]));
    let at = 0;
    const next = () => { for (; at < line.length; at++) if (open(line[at])) return line[at++]; return null; };
    for (let i = 0; i < want.wall; i++) if (!take('wall', next())) break;
    for (let i = 0; i < want.trap; i++) if (!take('trap', next())) break;

    // who goes where: a piece already on one of its kind's places stays; the others take the places left, best first
    const layout = []; let cost = 0, adds = 0, moves = 0;
    for (const id of DEF_IDS) {
      const mine = have.filter(d => d.id === id), list = slots[id].slice(), rest = [];
      for (const d of mine) { const i = list.findIndex(q => q.r === d.r && q.c === d.c); if (i >= 0) { list.splice(i, 1); layout.push({ id, lvl: d.lvl, r: d.r, c: d.c, state: 'same' }); } else rest.push(d); }
      for (const d of rest) {
        const q = list.shift();
        if (q) { layout.push({ id, lvl: d.lvl, r: q.r, c: q.c, state: 'moved', from: { r: d.r, c: d.c } }); moves++; }
      }
      for (const q of list) { layout.push({ id, lvl: 1, r: q.r, c: q.c, state: 'new' }); cost += defCost(id, 1); adds++; }
    }
    return { layout, adds, moves, cost, same: !adds && !moves, open: weak };
  }
  // Accept a proposal: the moves are free and happen together, the new pieces are bought one by one through placeDef
  // (the ordinary price and every ordinary rule). A town that has changed under the proposal refuses it ('stale').
  function applyArrange(p) {
    if (!p || !Array.isArray(p.layout)) return { ok: false, why: 'none' };
    const s = Sim.state, m = defMap(), movers = p.layout.filter(d => d.state === 'moved'), from = new Set(movers.map(d => key(d.from.r, d.from.c)));
    const ground = (r, c) => !!s && !!s.grid[r] && c >= 0 && c < s.grid[r].length && !s.grid[r][c] && Sim.inPlot(r, c, s);
    for (const d of movers) { const o = m[key(d.from.r, d.from.c)]; if (!o || o.id !== d.id || !ground(d.r, d.c) || (m[key(d.r, d.c)] && !from.has(key(d.r, d.c)))) return { ok: false, why: 'stale' }; }
    for (const d of p.layout) if (d.state === 'new' && (!ground(d.r, d.c) || (m[key(d.r, d.c)] && !from.has(key(d.r, d.c))))) return { ok: false, why: 'stale' };
    const held = movers.map(d => { const o = m[key(d.from.r, d.from.c)]; delete m[key(d.from.r, d.from.c)]; return o; });
    movers.forEach((d, i) => { m[key(d.r, d.c)] = held[i]; });
    if (movers.length) defChanged('arrange', { moved: movers.length });
    let placed = 0, spent = 0, short = 0;
    for (const d of p.layout) { if (d.state !== 'new') continue; const r = placeDef(d.id, d.r, d.c); if (r.ok) { placed++; spent += r.cost; } else short++; }
    return { ok: true, moved: movers.length, placed, spent, short };
  }

  // ---------------------------------------------------------------- trophies, leagues, season, daily
  const league = t => BC.league(t == null ? P().trophies : t);
  const hourly = () => Math.round(Meta.totalRate() * 60);
  const lootFor = (stars, lg) => BC.loot({ stars, leagueId: (lg || league()).id, hourlyIncome: hourly(), priceMul: Sim.priceMul() });
  function hoursToMoney(hours) {
    if (!(hours > 0)) return 0;
    if (typeof Store !== 'undefined' && Store && typeof Store.hoursToMoney === 'function') return Store.hoursToMoney(hours);
    return Math.round(Math.max(hours * 60 * Meta.totalRate(), hours * 5000 * Sim.priceMul()));
  }
  function addReward(r) { const b = P(); if (b.rewards.some(x => x.id === r.id)) return; b.rewards.push(Object.assign({ at: now(), claimed: false }, r)); }
  // every league reached for the first time pays once (local battles; the server keeps its own list for an account)
  function leagueRewards(t) {
    const b = P(), reached = [];
    R.leagues.forEach((L, i) => {
      if (i === 0 || t < L.floor || b.paid[L.id]) return;
      b.paid[L.id] = now();
      addReward({ id: 'league:' + L.id, kind: 'league', league: L.id, am: LEAGUE_AM[i] || 0, pack: PACK_LEAGUES.includes(L.id) });
      reached.push(L.id);
    });
    return reached;
  }
  function rollSeason(t) {
    const b = P(), k = seasonKey(t); if (b.season === k) return false;
    const was = b.season, lg = BC.league(b.trophies);
    if (!signedIn() && (b.wins || b.losses || b.trophies)) {
      if (lg.index > 0) addReward({ id: 'season:' + was, kind: 'season', league: lg.id, season: was, am: 5 * lg.index, medals: 5 * lg.index });
      if (b.trophies > R.seasonFold) b.trophies = R.seasonFold + Math.floor((b.trophies - R.seasonFold) / 2);
    }
    b.season = k; Meta._dirty(); emit('season', { was });
    return true;
  }
  // today's row of counts (UTC): stars, the bonus and chest, practice wins, ranked battles begun, raid wins
  function dayRow(t) { const b = P(), k = utcDay(t); if (b.daily.key !== k) b.daily = { key: k, stars: 0, bonus: false, chest: false, practice: 0, ranked: 0, raid: 0 }; return b.daily; }
  // server: the account pays the five-star bonus itself (a gift); only the count is kept here
  function dailyStars(stars, t, server) {
    const out = {};
    const D = dayRow(t); D.stars += stars;
    if (!D.bonus && D.stars >= STAR_BONUS.stars) { D.bonus = true; if (!server) Meta.addAM(STAR_BONUS.am, 'star bonus'); out.starBonus = STAR_BONUS.am; }
    if (!D.chest && stars >= 3) { D.chest = true; addMedals(CHEST.medals); out.chest = CHEST.medals; }
    return out;
  }
  function daily() { const b = P(), k = utcDay(now()), D = b.daily.key === k ? b.daily : { stars: 0, bonus: false, chest: false }; return { stars: D.stars, goal: STAR_BONUS.stars, am: STAR_BONUS.am, bonus: !!D.bonus, chest: !!D.chest, chestMedals: CHEST.medals }; }

  function rewards() {
    // One list, and no reward twice: signed in, the account's own list comes first, less what this save has already been
    // paid; rewards this save earned in local battles that the account does not know stay claimable here.
    const b = P(), mine = b.rewards.filter(r => !r.claimed).map(r => ({ id: r.id, kind: r.kind, league: r.league, season: r.season, am: r.am || 0, medals: r.medals || 0, pack: !!r.pack }));
    if (!signedIn()) return mine;
    const server = S.serverRewards.filter(r => !b.rewards.some(x => x.id === r.id && x.claimed));
    return server.concat(mine.filter(m => !server.some(r => r.id === m.id)));
  }
  async function claim(id) {
    const b = P(), r = b.rewards.find(x => x.id === id && !x.claimed), sr = signedIn() ? S.serverRewards.find(x => x.id === id) : null;
    if (sr) {
      const a = await Net.claim(sr.id);
      if (!a.ok) return { ok: false, why: a.code || 'offline' };
      S.serverRewards = S.serverRewards.filter(x => x.id !== id);
      if (r) r.claimed = true; else b.rewards.push({ id, kind: sr.kind, league: sr.league, am: sr.am, at: now(), claimed: true });   // remembered, so a local battle never pays it again
      if (sr.kind === 'league') b.paid[sr.league] = b.paid[sr.league] || now();
      Meta._dirty(); Meta.save();
      if (typeof Gifts !== 'undefined' && Gifts && typeof Gifts.checkNow === 'function') Gifts.checkNow({ again: true });   // paid as a gift at /presence
      emit('claim', { reward: sr });
      return { ok: true, reward: { am: sr.am || 0, medals: sr.medals || 0 }, league: sr.league, viaGift: true };
    }
    if (r) {
      r.claimed = true;
      if (r.am) Meta.addAM(r.am, 'battle reward');
      if (r.medals) addMedals(r.medals);
      if (r.pack) { try { if (typeof Packs !== 'undefined' && Packs && typeof Packs.grant === 'function') { const pk = Packs.list().find(p => p.league === r.league); if (pk) { Packs.grant(pk.id, 'league'); r.packPaid = true; } } } catch (e) { /* owed: stays recorded */ } }
      Meta._dirty(); Meta.save(); emit('claim', { reward: r });
      return { ok: true, reward: { am: r.am || 0, medals: r.medals || 0 }, league: r.league };
    }
    return { ok: false };
  }

  // ---------------------------------------------------------------- the log
  function addLog(e) {
    const b = P();
    e.id = e.id || 'l' + (b.nextId++); e.at = e.at || now();
    b.log.unshift(e);
    if (b.log.length > LOG_MAX) b.log.length = LOG_MAX;
    let kept = 0; for (const x of b.log) if (x.replay && ++kept > REPLAYS_KEPT) delete x.replay;   // a replay is the heavy part: only the newest few are kept
    return e;
  }
  function log() { const b = P(); return signedIn() && S.serverLog ? mergeLog(S.serverLog, b.log) : b.log.slice(); }
  // Raids on the town the player has not looked at yet (the Log tab clears them): the HUD's badge and the "New" marks.
  const unseen = () => S.newDef.length;
  const isNew = id => S.newDef.includes(id);
  function seenLog() { if (!S.newDef.length) return false; S.newDef = []; S.away = null; emit('seen'); return true; }
  // Signed in, raids happen while the player is away: every answer of /battle/me is looked through for defences
  // newer than the last one this save has been told about, and the player is told once, in one line.
  function awayReport(b, list, shieldUntil, t) {
    const from = Math.max(b.defSeenAt || 0, t - REVENGE_MS), fresh = list.filter(x => x.kind === 'defence' && x.at > from);
    if (!fresh.length) return null;
    b.defSeenAt = Math.max.apply(null, fresh.map(x => x.at));
    for (const x of fresh) if (!S.newDef.includes(x.id)) S.newDef.push(x.id);
    const lost = fresh.filter(x => x.stars > 0).length;
    return S.away = { n: fresh.length, lost, held: fresh.length - lost, delta: fresh.reduce((n, x) => n + (x.delta || 0), 0), shieldUntil: shieldUntil > t ? shieldUntil : 0, revenge: fresh.filter(x => x.revenge).length, last: fresh[0] };
  }
  // Revenge: a raid that beat this town can be answered once. Signed in, the server offers the raider's own town as it
  // stands now, whatever the trophies between the two (its shield still holds). Signed out, the raider was one of the
  // game's own: a town is grown for them at the trophies they came with, always the same one for the same raid.
  function canRevenge(e) {
    if (!isObj(e) || e.kind !== 'defence' || S.fighting) return false;
    if (typeof Ladder !== 'undefined' && Ladder && Ladder.on && !Ladder.ok('revenge')) return false;   // the unlock ladder: revenge comes at rank 10 (LADDER.md)
    if (e.server != null) return signedIn() && e.revenge === true;
    return !signedIn() && e.stars >= 1 && !e.revenged && (e.at || 0) > now() - REVENGE_MS;
  }
  async function revenge(e) {
    if (S.fighting) return { ok: false, why: 'fighting' };
    if (!canRevenge(e)) return { ok: false, why: 'gone' };
    let m;
    if (e.server != null) {
      const r = await Net.match(Meta.profile.playerId, [], e.server);
      if (!r.ok) {
        if (r.code === 'revenge-shielded') return { ok: false, why: 'shielded', until: Number(r.until) || 0 };
        if (Net.final(r)) { e.revenge = false; emit('me'); return { ok: false, why: 'gone' }; }   // taken, too long ago, or the other account is gone
        return { ok: false, why: 'offline' };
      }
      m = fromServer(r);
    } else {
      m = localMatch({ name: e.name, trophies: int(e.trophies, 0, 1e6, 0), seed: (Math.imul((e.at || 1) >>> 0, 0x9e3779b1) ^ Math.imul(int(e.trophies, 0, 1e6, 0) + 1, 0x85ebca6b)) >>> 0 });
    }
    m.revenge = { id: e.id, local: e.server == null };
    S.match = m; emit('match');
    return { ok: true, match: m };
  }
  // the fight has begun: that raid is answered (the server marks it at /battle/start; the save's own raid here)
  function revengeTaken(m) {
    if (!m.revenge) return;
    const b = P(), mine = b.log.find(x => x.id === m.revenge.id), theirs = (S.serverLog || []).find(x => x.id === m.revenge.id);
    if (mine && m.revenge.local) mine.revenged = true;
    if (theirs) theirs.revenge = false;
  }
  function mergeLog(server, local) { const seen = new Set(server.map(x => x.id)); return server.concat(local.filter(x => !seen.has(x.id) && !x.server)).sort((a, c) => (c.at || 0) - (a.at || 0)).slice(0, LOG_MAX); }
  // The save keeps its own copy of each attack the server counted (sendPending), with the rival's name as it was shown
  // then. The server is the one that knows what that battle is called now: it clears the town name of a deleted account
  // from its records and lets a record go after about 30 days. So every answer of /battle/me is carried into the save:
  // a saved server battle takes the name the server gives it now, and one the server does not list as an attack of
  // this account is dropped (signed in, the panel shows the server's list and hides these copies anyway). `had` is
  // the saved server battles from before the question was asked: one counted while the answer was on its way is not
  // in that answer yet, and stays. A battle fought signed out (no `server`) is the save's own and is never touched.
  function followServer(b, list, had) {
    const names = new Map(list.filter(x => x.kind === 'attack').map(x => [x.id, x.name]));
    b.log = b.log.filter(x => x.server == null || names.has(x.id) || !had.has(x.id));
    for (const x of b.log) if (x.server != null && names.has(x.id)) x.name = names.get(x.id);
  }

  // ---------------------------------------------------------------- the account Worker (BATTLES.md section 6)
  // Every word exchanged with the server is in this one object. Nothing here throws: { ok:false, code, status } instead.
  const account = () => (typeof Account !== 'undefined' && Account ? Account : null);
  function signedIn() { const a = account(); try { return !!(a && a.available && a.state && a.state.signedIn && typeof a.battleMatch === 'function'); } catch (e) { return false; } }
  const gameId = () => (typeof GAME_INFO !== 'undefined' && GAME_INFO && GAME_INFO.id) || 'portsolace';   /*ps*/ // the account Worker's id for Port Solace
  const Net = {
    async go(fn, arg) { const a = account(); if (!a || typeof a[fn] !== 'function') return { ok: false, code: 'unavailable' }; try { const r = await a[fn](arg); return r && r.ok !== false ? Object.assign({ ok: true }, r) : Object.assign({ ok: false, code: 'refused' }, r); } catch (e) { return { ok: false, code: 'offline' }; } },
    // a refusal the server will repeat however often it is asked (as against being out of reach)
    final(r) { return !r.ok && r.status >= 400 && r.status < 500 && r.status !== 401 && r.status !== 408 && r.status !== 429; },
    // a rival is a name (a generated town comes with a seed for one of this world's own names), trophies and a league
    name(n, seed) { const towns = (BATTLE.rivals && BATTLE.rivals.towns) || []; return String(n || (towns.length && seed != null ? towns[(Number(seed) >>> 0) % towns.length] : '') || word('rival', 'Rival Station')).slice(0, 40); },   /*ps*/
    // `real`: the name is one another player typed (the server sent it), not one the game made up. Only such a name
    // can be reported; `seed` is kept so that a name taken away again turns into the same made-up one the server's seed gives.
    real: n => typeof n === 'string' && !!n,
    opponent(o) { o = isObj(o) ? o : {}; const t = int(o.trophies, 0, 1e6, 0); return Object.assign({ name: this.name(o.name, o.nameSeed), trophies: t, league: typeof o.league === 'string' ? o.league : isObj(o.league) && o.league.name ? o.league.name : BC.league(t).name }, this.real(o.name) ? { real: true } : {}, o.nameSeed != null ? { seed: o.nameSeed } : {}); },
    // the server pays in hours of the town's income (the gift format's unit); this is what that comes to here
    loot(l) { l = isObj(l) ? l : {}; return Object.assign({ money: l.money != null ? int(l.money, 0, 1e12, 0) : hoursToMoney(Number(l.hours) || 0), medals: int(l.medals, 0, 1e6, 0) }, Number.isFinite(l.trophies) ? { trophies: l.trophies } : {}); },
    // trophies won signed out go along once, so the account can take them over on its first sign-in
    carry(body) { const b = P(); if (b && !b.carried && b.trophies > 0) body.localTrophies = b.trophies; return body; },
    carried(r) { const b = P(); if (r.ok && b && !b.carried) { b.carried = true; Meta._dirty(); } return r; },
    // the player pressed Attack: the server marks the match as engaged (one with no result then counts as a loss)
    async start(matchId) { const r = await this.go('battleStart', { playerId: Meta.profile.playerId, matchId }); return r.ok ? { ok: true } : { ok: false, code: r.code, status: r.status, open: r.code === 'battle-open' && typeof r.matchId === 'string' && r.matchId !== matchId ? r.matchId : null, missing: r.status === 404 && r.code !== 'unknown-match' }; },
    async me() {
      const r = await this.go('battleMe'); if (!r.ok) return r;
      return { ok: true, trophies: int(r.trophies, 0, 1e6, 0), best: int(r.best, 0, 1e6, 0), wins: int(r.wins, 0, 1e9, 0), losses: int(r.losses, 0, 1e9, 0), shieldUntil: Number(r.shieldUntil) || 0,
        defWins: int(r.defWins, 0, 1e9, 0), defLosses: int(r.defLosses, 0, 1e9, 0), streak: this.streak(r.streak),
        seasonEndsAt: Number(r.seasonEndsAt) || 0, fortSetup: r.fortSetup === true, ranked: this.ranked(r.ranked), raid: this.raid(r.raid),
        rewards: (Array.isArray(r.rewards) ? r.rewards : []).filter(x => isObj(x) && typeof x.id === 'string').map(x => ({ id: x.id, kind: x.kind === 'season' ? 'season' : 'league', league: String(x.league || ''), season: x.kind === 'season' ? x.id.slice(7) : undefined, am: int(x.am, 0, 1e6, 0), medals: int(x.medals, 0, 1e6, 0), pack: !!x.pack, server: true })),
        log: (Array.isArray(r.log) ? r.log : []).filter(x => isObj(x) && x.id != null).map(x => ({ id: String(x.id), server: x.id, at: Number(x.at) || 0, kind: x.role === 'defence' ? 'defence' : 'attack', name: this.name(x.opponent, x.nameSeed), real: this.real(x.opponent), seed: x.nameSeed, stars: int(x.stars, 0, 3, 0), pct: int(x.pct, 0, 100, 0), delta: int(x.delta, -99, 99, 0), revenge: x.role === 'defence' && x.revenge === true, mode: x.mode === 'raid' ? 'raid' : 'ranked' })) };
    },
    // attacks won in a row, as the server counts them (an older Worker says nothing: null, and the save counts)
    streak(s) { return isObj(s) ? { n: int(s.n, 0, 1e6, 0), best: int(s.best, 0, 1e6, 0), medals: int(s.medals, 0, 1e3, 0) } : null; },
    // the day's ranked battles and raid wins as the server counts them (an older Worker says nothing: null)
    ranked(x) { return isObj(x) && Number.isFinite(x.allowance) ? { used: int(x.used, 0, 1e6, 0), allowance: int(x.allowance, 1, 1e6, MODES.rankedPerDay), resetsAt: Number(x.resetsAt) || 0 } : null; },
    raid(x) { return isObj(x) && Number.isFinite(x.wins) ? { wins: int(x.wins, 0, 1e6, 0) } : null; },
    async base(playerId, name, base) { return this.carried(await this.go('battleBase', this.carry({ playerId, name, base }))); },
    async match(playerId, skip, revenge, mode) {
      const r = this.carried(await this.go('battleMatch', this.carry(Object.assign({ playerId, skip: skip || [] }, revenge ? { revenge } : {}, mode ? { mode } : {}))));
      if (!r.ok) { if (r.code === 'ranked-used') serverCounts(this.ranked(r), null); return r; }
      serverCounts(this.ranked(r.ranked), this.raid(r.raid));
      if (r.core !== BC.VERSION) return { ok: false, code: 'core' };                    // the server runs other rules: its result could not be checked against ours
      let base; try { base = BC.normalizeBase(r.base); } catch (e) { return { ok: false, code: 'base' }; }
      if (!r.practice && !revenge && isOwn(base)) return { ok: false, code: 'own' };      // never the player's own fort (section 22): a practice fort instead
      const win = isObj(r.win) ? r.win : {}, lose = isObj(r.lose) ? r.lose : {};
      return { ok: true, matchId: String(r.matchId), seed: r.seed, base, opponent: this.opponent(r.opponent), expiresAt: Number(r.expiresAt) || 0,
        win: Number.isFinite(win.trophies) ? win.trophies : null, lose: Number.isFinite(lose.trophies) ? lose.trophies : null,
        loot: Array.isArray(win.loot) && win.loot.length === 3 ? win.loot.map(l => this.loot(l)) : null, practice: r.practice === true, mode: r.mode === 'raid' ? 'raid' : 'ranked' };
    },
    async result(matchId, army, commands) {
      const r = await this.go('battleResult', { matchId, army, commands, core: BC.VERSION }); if (!r.ok) return r;
      return { ok: true, id: r.battleId, mode: r.mode === 'raid' ? 'raid' : 'ranked', stars: int(r.stars, 0, 3, 0), pct: int(r.pct, 0, 100, 0), trophies: int(r.trophies, 0, 1e6, null), delta: int(r.delta, -99, 99, 0), loot: this.loot(r.loot), giftId: isObj(r.loot) ? r.loot.giftId : null, promoted: !!r.promoted, shieldUntil: Number(r.shieldUntil) || 0, streak: this.streak(r.streak) };
    },
    replay(id) { return this.go('battleReplay', id); },
    async leaderboard() { const r = await this.go('battleLeaderboard'); if (!r.ok) return r; return { ok: true, top: (Array.isArray(r.top) ? r.top : []).filter(isObj).map(x => this.opponent(x)), me: isObj(r.me) ? { place: int(r.me.place, 0, 1e9, 0), trophies: int(r.me.trophies, 0, 1e6, 0) } : null }; },
    claim(reward) { return this.go('battleClaim', { playerId: Meta.profile.playerId, reward }); },
    report(body) { return this.go('battleReport', body); },
  };
  async function refresh() {
    if (!signedIn()) return { ok: false, code: 'signed-out' };
    S.meAt = now();
    const had = new Set(P().log.filter(x => x.server != null).map(x => x.id));
    const r = await Net.me(); if (!r.ok) return r;
    const b = P();
    if (b.carried || r.trophies >= b.trophies) b.trophies = r.trophies;   // until the account has heard of trophies won signed out, the larger number stands
    b.best = Math.max(b.best, r.best, r.trophies); b.wins = Math.max(b.wins, r.wins); b.losses = Math.max(b.losses, r.losses); b.shieldUntil = r.shieldUntil;
    b.defWins = Math.max(b.defWins, r.defWins); b.defLosses = Math.max(b.defLosses, r.defLosses);
    if (r.streak && !b.pending.length) { b.streak = r.streak.n; b.bestStreak = Math.max(b.bestStreak, r.streak.best, r.streak.n); }
    followServer(b, r.log, had);
    S.serverRewards = r.rewards; S.serverLog = r.log; S.seasonEndsAt = r.seasonEndsAt;
    serverCounts(r.ranked, r.raid);
    if (hasFort()) Fort.serverSays(r);
    const away = awayReport(b, r.log, r.shieldUntil, now());
    Meta._dirty(); emit('me');
    if (away) emit('away', away);
    return { ok: true };
  }
  function pushBase(t) {
    if (t >= (S.baseLookAt || 0) && t - (S.baseLookAt || 0) < 5000) return;                // looked at every few seconds, sent at most once a minute
    S.baseLookAt = t;
    if (!signedIn() || !unlocked() || t - S.basePushAt < BASE_PUSH_MS) return;
    const n = defNorm(); if (!n) return;
    const name = defName(), sig = JSON.stringify([name, n]);
    if (sig === S.basePushed) return;
    S.basePushAt = t;
    Net.base(Meta.profile.playerId, name, n).then(r => { if (r.ok && !(r.base && r.base.level < n.level)) S.basePushed = sig; });   // a fort held below its level (the city's presence lagged) goes again
  }
  // The base sent now, past the minute's limit: the owner's tools (ui/admin-base.js) rebuild a town and want the server's
  // copy (what rivals attack) to follow at once. The server takes one upload a minute: with o.wait, a refusal for that
  // reason is waited out once (o.onWait(seconds) is told). -> { ok } | { ok:false, code, status, retryAfter }
  async function pushBaseNow(o) {
    o = o || {};
    if (!signedIn()) return { ok: false, code: 'signed-out' };
    if (!unlocked()) return { ok: false, code: 'locked' };
    const n = defNorm(); if (!n) return { ok: false, code: 'no-base' };
    const name = defName(), sig = JSON.stringify([name, n]);
    S.basePushAt = now();
    let r = await Net.base(Meta.profile.playerId, name, n);
    if (!r.ok && r.status === 429 && o.wait) {
      const secs = Math.min(65, Math.max(1, Number(r.retryAfter) || 60));
      if (typeof o.onWait === 'function') o.onWait(secs);
      await new Promise(res => setTimeout(res, secs * 1000 + 300));
      S.basePushAt = now();
      r = await Net.base(Meta.profile.playerId, name, n);
    }
    if (r.ok && !(r.base && r.base.level < n.level)) S.basePushed = sig;
    return r.ok ? { ok: true } : { ok: false, code: r.code || 'offline', status: r.status || 0, retryAfter: r.retryAfter };
  }
  async function leaderboard() {
    if (!signedIn()) return null;
    if (S.board && now() - S.boardAt < 60e3) return S.board;
    const r = await Net.leaderboard(); if (!r.ok) return S.board;
    S.board = r; S.boardAt = now(); return r;
  }

  // ---------------------------------------------------------------- reporting a town name (BATTLES.md section 13)
  // A town's name is the one thing a player writes that another sees. A signed-in player can report one where it
  // stands: what = { kind: 'rival' } (the rival on the card), { kind: 'log', id } (a battle in the log) or
  // { kind: 'board', i } (a line of the leaderboard). Only a name marked `real` can be: a town the game named has
  // nothing to report, and signed out (and in the App Store app, which has no sign-in) there are no real names at all.
  // The server is told what the player was shown, never who: a match id, a battle id, or the name and its trophies.
  // It stores the report and from then on sends that town without its name and no longer offers it as a rival. Here
  // the name goes at once (the game names the town itself, as it does any town with no name), and the server's own
  // lists are asked for again so that the same player's other lines follow.
  function reportable(what) {
    if (!signedIn() || !isObj(what)) return null;
    if (what.kind === 'rival') { const m = S.match; return m && m.server && m.opponent && m.opponent.real ? { body: { matchId: m.matchId }, entry: m.opponent } : null; }
    if (what.kind === 'log') { const e = (S.serverLog || []).find(x => x.id === what.id); return e && e.real ? { body: { battleId: e.server }, entry: e } : null; }
    if (what.kind === 'board') { const e = S.board && S.board.top[what.i]; return e && e.real ? { body: { name: e.name, trophies: e.trophies }, entry: e } : null; }
    return null;
  }
  async function report(what) {
    const x = reportable(what); if (!x) return { ok: false, why: 'gone' };
    const r = await Net.report(x.body);
    const gone = !r.ok && r.code === 'nothing-to-report';        // nothing is there to report any more (the name was cleared, or its account is gone)
    if (!r.ok && !gone) return { ok: false, why: r.status === 429 ? 'limit' : 'offline' };
    const was = x.entry.name, card = S.match && S.match.server ? S.match.opponent : null;
    x.entry.name = Net.name(null, x.entry.seed); delete x.entry.real;
    if (card && card.real && card.name === was) { card.name = Net.name(null, card.seed); delete card.real; }   // the rival on the card under that same name: the match is not asked for again, so it goes here
    if (what.kind === 'log') { const b = P(), own = b && b.log.find(e => e.server != null && e.id === what.id); if (own) { own.name = x.entry.name; Meta._dirty(); } }
    S.boardAt = 0;
    refresh();
    emit('reported');
    return gone ? { ok: false, why: 'gone' } : { ok: true };
  }

  // ---------------------------------------------------------------- raid or ranked (BATTLES.md section 26)
  // The mode the next rival is sought in: the player's last choice, kept in the save. Changing it lets the rival on the
  // card go (unless it is a revenge, which is ranked whatever the choice).
  function mode() { const b = P(); return b && b.mode === 'raid' ? 'raid' : 'ranked'; }
  function setMode(m) {
    const b = P(); if (!b || (m !== 'raid' && m !== 'ranked') || S.fighting) return false;
    if (b.mode === m) return true;
    b.mode = m; Meta._dirty();
    if (S.match && !S.match.revenge && S.match.mode !== m) S.match = null;
    emit('mode', { mode: m }); emit('match');
    return true;
  }
  // the server's count of today's ranked battles is the one that holds while signed in; its raid wins never lower ours
  function serverCounts(rk, rd) {
    if (!P()) return;
    const t = now(), D = dayRow(t);
    if (rk) { S.rankedAllowance = rk.allowance; if (!rk.resetsAt || rk.resetsAt > t) D.ranked = rk.used; }
    if (rd) D.raid = Math.max(D.raid || 0, rd.wins);
  }
  const todays = () => { const b = P(); return b && b.daily && b.daily.key === utcDay(now()) ? b.daily : {}; };
  // today's ranked battles: { used, allowance, left, resetsAt (the next UTC midnight) }
  function ranked() {
    const t = now(), allowance = signedIn() && S.rankedAllowance ? S.rankedAllowance : MODES.rankedPerDay, used = todays().ranked || 0;
    return { used, allowance, left: Math.max(0, allowance - used), resetsAt: Math.floor(t / DAY_MS) * DAY_MS + DAY_MS };
  }
  // today's raid wins and what is left at full and at half spoils
  function raidLeft() { const n = todays().raid || 0; return { wins: n, full: Math.max(0, MODES.raidFull - n), half: Math.max(0, MODES.raidMax - Math.max(n, MODES.raidFull)), share: raidShare(n) }; }
  // the fort level rivals are matched by in a raid: the fort's (or the town base's), else the town's
  function fortLevel() { const n = defNorm(); return n && n.level ? n.level : townLevel(); }
  // a raid's practice fort: near the player's trophies, never stronger than the fort level meets (the Worker's raidFortTrophies)
  function raidFortTrophies(t0, lvl, seed) { const t = Math.max(0, t0 + (seed % 121) - 60); return lvl <= 3 ? Math.min(t, 299) : lvl === 4 ? Math.min(t, 799) : t; }

  // ---------------------------------------------------------------- finding a rival
  const nextFee = () => price(200);
  function previews(mine, theirs, lg, md) {
    if (md === 'raid') {                                    // a raid: no trophies; the spoils as the day's raid wins have left them
      const sh = raidLeft().share;
      return { win: 0, lose: 0, loot: [1, 2, 3].map(s => { const l = lootFor(s, lg); return Object.assign({ trophies: 0 }, l, { money: Math.floor((l.money || 0) * sh), medals: Math.floor((l.medals || 0) * sh) }); }) };
    }
    // what each number of stars pays (the core decides how the trophies grow with the stars)
    // (a win now would be the streak's next: its medals are in the preview, as the server puts them in its own)
    const more = streakMedals((P().streak || 0) + 1);
    return { win: BC.trophyChange(mine, theirs, 3).attacker, lose: BC.trophyChange(mine, theirs, 0).attacker, loot: [1, 2, 3].map(s => { const l = lootFor(s, lg); return Object.assign({ trophies: BC.trophyChange(mine, theirs, s).attacker }, l, { medals: l.medals + more }); }) };
  }
  // o (a revenge): the raider's name, the trophies they came with and the seed their town grows from
  function localMatch(o, md) {
    const b = P(), seed = o ? o.seed >>> 0 : rand32(), towns = (BATTLE.rivals && BATTLE.rivals.towns) || [];
    const raid = !o && (md || mode()) === 'raid';               // a revenge is ranked
    const theirs = o ? o.trophies : raid ? raidFortTrophies(b.trophies, fortLevel(), seed) : Math.max(0, b.trophies + (seed % 121) - 60);
    const base = BC.generateFort ? BC.normalizeBase(BC.generateFort({ world: gameId(), trophies: theirs, seed })) : BC.generateBase({ world: gameId(), trophies: theirs, seed, townIds: typeof MODULES !== 'undefined' ? Object.keys(MODULES) : undefined });   // a practice fort (section 22)
    const name = o && o.name ? o.name : towns.length ? towns[(seed >>> 7) % towns.length] : word('rival', 'Rival Station');   /*ps*/
    return Object.assign({ id: 'm' + seed.toString(36), server: false, practice: true, seed, base, opponent: { name, trophies: theirs, league: BC.league(theirs).name, practice: true }, expiresAt: 0, townLevel: townLevel(), extraSpace: fortSpace(), mode: raid ? 'raid' : 'ranked' }, previews(b.trophies, theirs, undefined, raid ? 'raid' : 'ranked'));
  }
  // a match as the server offered it (Net.match), in the shape the panel and the fight take
  function fromServer(r) {
    const b = P(), pv = previews(b.trophies, r.opponent.trophies, undefined, r.mode);
    if (r.practice) r.opponent.practice = true;
    return { id: r.matchId, matchId: r.matchId, server: true, practice: !!r.practice, mode: r.mode === 'raid' ? 'raid' : 'ranked', seed: r.seed, base: r.base, opponent: r.opponent, expiresAt: r.expiresAt, townLevel: townLevel(), extraSpace: fortSpace(),
      win: r.win != null ? r.win : pv.win, lose: r.lose != null ? r.lose : pv.lose, loot: (r.loot || pv.loot).map((l, i) => (l.trophies != null ? l : Object.assign({ trophies: pv.loot[i].trophies }, l))) };
  }
  // ---------------------------------------------------------------- the scout's report on the rival on the card
  // What stands in the town (traps are never told) and what a careful, plain attack with the army now in camp would
  // come to: the scripted attack of autoCommands, run through the core. A guide, not a promise: a player who picks
  // the side and the moment does better. Worked out a moment after the card is drawn (it runs a whole battle), once
  // for a rival and an army; emit('scout') says when it is there. scout(true) works it out at once (tests).
  function scoutNow(m, army) {
    const defs = {}; let pieces = 0;
    const list = Array.isArray(m.base.def) ? m.base.def : Object.keys(m.base.def || {}).map(k => m.base.def[k]);
    for (const d of list) if (d && d.id && d.id !== 'trap') { defs[d.id] = (defs[d.id] || 0) + 1; pieces++; }
    let est = null;
    if (BC.validArmy(army, m.townLevel, m.extraSpace) === true) {
      try { const cmds = autoCommands(m.base, army, m.seed, m.townLevel, m.extraSpace), res = BC.replay({ base: m.base, army, seed: m.seed, commands: cmds, townLevel: m.townLevel, extraSpace: m.extraSpace }); est = { stars: res.stars, pct: res.pct }; } catch (e) { est = null; }
    }
    const odds = !est ? '' : est.stars >= 3 ? 'easy' : est.stars === 2 ? 'good' : est.stars === 1 ? 'even' : est.pct >= 25 ? 'hard' : 'veryhard';
    return { defs, pieces, level: m.base.level, mine: townLevel(), est, odds };
  }
  function scout(atOnce) {
    const m = S.match; if (!m) return null;
    const army = armyNow(), sig = m.id + '|' + JSON.stringify([army.units, army.levels, army.heroes]);
    if (S.scout && S.scout.sig === sig && (S.scout.v || !atOnce)) return S.scout.v;
    if (atOnce) { S.scout = { sig, v: scoutNow(m, army) }; return S.scout.v; }
    S.scout = { sig, v: null };
    setTimeout(() => { if (!S.scout || S.scout.sig !== sig || S.scout.v || S.match !== m) return; try { S.scout.v = scoutNow(m, army); } catch (e) { S.scout.v = { defs: {}, pieces: 0, level: m.base.level, mine: townLevel(), est: null, odds: '' }; } emit('scout'); }, 60);
    return null;
  }
  // The first battle: three plain steps on the Attack tab until one has been fought.
  function firstSteps() {
    const b = P(); if (!b || b.wins || b.losses || b.pending.length || b.log.some(x => x.kind === 'attack')) return null;
    const a = armyNow();
    return { army: spaceOf(a.units) > 0, training: b.queue.length > 0, match: !!S.match };
  }
  // o.next: another rival, for a small fee. Never fails for want of a server: a generated town stands in.
  async function find(o) {
    o = o || {};
    if (S.fighting) return { ok: false, why: 'fighting' };
    const md = o.mode === 'raid' || o.mode === 'ranked' ? o.mode : mode();
    if (md === 'ranked' && ranked().left <= 0) return { ok: false, why: 'ranked-used', resetsAt: ranked().resetsAt };   // before any fee is paid
    if (o.next && S.match) { const fee = nextFee(); if (!pay(fee, 'scouting')) return { ok: false, why: 'money', need: fee - money() }; Sim.emit('change'); }
    let m = null;
    if (signedIn()) {
      if (o.next && S.match && S.match.server) S.skipped.push(S.match.matchId);
      const skip = S.skipped.slice(-20);
      const r = await Net.match(Meta.profile.playerId, skip, null, md);
      if (r.ok) m = fromServer(r);
      else if (r.code === 'ranked-used') { if (S.match && S.match.mode === 'ranked') { S.match = null; emit('match'); } return { ok: false, why: 'ranked-used', resetsAt: ranked().resetsAt }; }   // the server's count holds
    }
    if (!m) m = localMatch(null, md);
    S.match = m; emit('match');
    return { ok: true, match: m };
  }

  // ---------------------------------------------------------------- the fight (ui/battle-view.js, loaded when first needed)
  const VIEW_SRC = 'js/ui/battle-view.js';
  let viewLoading = null;
  function loadView() {
    if (typeof window !== 'undefined' && window.BattleView && typeof window.BattleView.open === 'function') return Promise.resolve(window.BattleView);
    if (!viewLoading) viewLoading = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = VIEW_SRC; s.async = true;
      s.onload = () => (window.BattleView && typeof window.BattleView.open === 'function' ? resolve(window.BattleView) : reject(new Error('no BattleView')));
      s.onerror = () => { s.remove(); reject(new Error('could not load ' + VIEW_SRC)); };
      document.head.appendChild(s);
    }).catch(e => { viewLoading = null; throw e; });
    return viewLoading;
  }
  // /*ps*/ What the fight screen is told about this world: the content, and for Port Solace the space field with the
  // active sector's painted nebula behind the station (engine/space.js paints the same picture behind the real one).
  function worldFor() {
    if (!BATTLE.field) return BATTLE;
    let backdrop = null;
    try { const ST = typeof EngineStage !== 'undefined' ? EngineStage : null, id = Meta.profile && Meta.profile.activeSector; backdrop = ST && ST.assets && (ST.assets.url('nebula', id, 960) || ST.assets.url('nebula', 'home', 960)); } catch (e) { backdrop = null; }
    return Object.assign({}, BATTLE, { field: Object.assign({}, BATTLE.field, backdrop ? { backdrop } : {}) });
  }
  function canAttack() {
    const m = S.match; if (!m) return { ok: false, why: 'no-match' };
    if (S.fighting) return { ok: false, why: 'fighting' };
    if (m.expiresAt && now() > m.expiresAt - 5000) return { ok: false, why: 'expired' };
    const v = BC.validArmy(armyNow(), townLevel(), fortSpace());
    return v === true ? { ok: true } : { ok: false, why: v === 'empty army' ? 'empty' : 'army', detail: v };
  }
  async function attack() {
    const chk = canAttack(); if (!chk.ok) return chk;
    const m = S.match, army = armyNow(), counted = m.mode !== 'raid' && !m.revenge && !m.started;   // a ranked battle begun counts against today's
    if (counted && ranked().left <= 0) { S.match = null; emit('match'); return { ok: false, why: 'ranked-used' }; }
    S.fighting = true; emit('fight');
    if (m.server && !m.started) {
      // the server counts the barracks of the fort it holds: a fort changed since its last upload goes first (BATTLES.md 21)
      if (hasFort() && fortSpace() > 0) { const n = defNorm(); if (n && JSON.stringify([defName(), n]) !== S.basePushed) { try { await pushBaseNow({}); } catch (e) { /* sent with the next minute's push */ } } }
      let r = await Net.start(m.matchId);
      if (!r.ok && r.open) { await Net.result(r.open, army, [{ t: 0, kind: 'end' }]); r = await Net.start(m.matchId); }   // an earlier fight was left open: it is ended as it stands, then this one begins
      if (r.ok || r.missing) m.started = r.ok;                                  // (a Worker without /battle/start: the match is fought as before)
      else if (r.code === 'ranked-used') { S.fighting = false; S.match = null; refresh(); emit('match'); emit('fight'); return { ok: false, why: 'ranked-used' }; }
      else { S.fighting = false; S.match = Net.final(r) ? null : localMatch(null, m.mode); emit('match'); emit('fight'); return { ok: false, why: Net.final(r) ? 'expired' : 'offline' }; }
    }
    if (counted) { const D = dayRow(now()); D.ranked = (D.ranked || 0) + 1; Meta._dirty(); }
    // The fight screen calls onEnd once with the result and the commands the core took; what comes back (or what the
    // promise that comes back resolves to) is what the battle paid, for its result card. Closed without an end (the
    // player left while scouting): the same as an end with no commands.
    let done = false;
    const onEnd = (result, commands) => { if (done) return undefined; done = true; S.fighting = false; finish(m, army, Array.isArray(commands) ? commands : []); return outcome(m); };
    let opened = false;
    try {
      const V = await loadView();
      opened = V.open({ base: m.base, army, seed: m.seed, world: worldFor(), opponent: m.opponent, mode: 'fight', commands: null, townLevel: m.townLevel, extraSpace: m.extraSpace || 0, onEnd, onClose() { if (!done) onEnd(null, []); } }) !== false;
    } catch (e) { opened = false; }
    if (!opened) { S.fighting = false; emit('fight'); return { ok: false, why: 'view' }; }
    return { ok: true };
  }
  // A fight the game itself sets (colonies.js: a garrison holding a richer site). o: { base, seed, opponent, onResult(r),
  // again, againLabel }. The army in camp fights; the units sent in are spent as in any battle (heroes rest), and nothing
  // else moves: no trophies, no spoils, no streak, no log, no server. onResult gets { stars, pct, army, commands } (the
  // core's own replay of the commands) and what it returns ({ note }) is the result card's line.
  async function fightLocal(o) {
    o = o || {};
    if (S.fighting) return { ok: false, why: 'fighting' };
    let base; try { base = BC.normalizeBase(o.base); } catch (e) { return { ok: false, why: 'base' }; }
    const army = armyNow(), lvl = townLevel(), extra = fortSpace(), v = BC.validArmy(army, lvl, extra);
    if (v !== true) return { ok: false, why: v === 'empty army' ? 'empty' : 'army', detail: v };
    S.fighting = true; emit('fight');
    let done = false;
    const onEnd = (result, commands) => {
      if (done) return undefined; done = true; S.fighting = false;
      commands = Array.isArray(commands) ? commands : [];
      let res = null; try { res = BC.replay({ base, army, seed: o.seed, commands, townLevel: lvl, extraSpace: extra }); } catch (e) { res = null; }
      const used = {}; let sent = 0;
      if (res) for (const k of Object.keys(res.used || {})) if (res.used[k] > 0) { used[k] = res.used[k]; sent += res.used[k]; }
      if (!res || !sent) { emit('fight'); return { note: '' }; }                   // nobody was sent in: the army is whole and nothing counts
      const b = P(), t = now();
      for (const k of Object.keys(used)) {
        if (HERO_IDS.includes(k)) b.rest[k] = t + BC.ROLES[k].trainSec * 1000;
        else { b.army[k] = Math.max(0, (b.army[k] || 0) - used[k]); if (!b.army[k]) delete b.army[k]; }
      }
      let out = {}; try { out = (typeof o.onResult === 'function' && o.onResult({ stars: res.stars, pct: res.pct, army, commands })) || {}; } catch (e) { out = {}; }
      Meta._dirty(); Meta.save(); emit('fight');
      return out;
    };
    let opened = false;
    try {
      const V = await loadView();
      opened = V.open({ base, army, seed: o.seed, world: BATTLE, opponent: o.opponent || { name: word('rival', 'Rival Town'), trophies: 0, league: BC.league(0).name }, mode: 'fight', commands: null, townLevel: lvl, extraSpace: extra,
        again: typeof o.again === 'function' ? o.again : null, againLabel: o.againLabel || '', onEnd, onClose() { if (!done) onEnd(null, []); } }) !== false;
    } catch (e) { opened = false; }
    if (!opened) { S.fighting = false; emit('fight'); return { ok: false, why: 'view' }; }
    return { ok: true };
  }
  // what the fight screen's result card shows: at once for a local battle, when the server has answered for one of its own
  function shown(d) { return d.cancelled ? { note: '' } : { trophies: d.delta, trophiesNow: d.trophies, loot: d.loot, league: d.league && d.league.name, promoted: !!d.promoted, streak: d.streak || 0, streakMedals: d.streakMedals || 0 }; }
  function outcome(m) {
    if (!m.server) return S.lastOut ? shown(S.lastOut) : undefined;
    return new Promise((resolve, reject) => { S.waiters[m.matchId] = { resolve, reject }; if (!P().pending.some(q => q.id === m.matchId)) { delete S.waiters[m.matchId]; resolve(S.lastOut ? shown(S.lastOut) : {}); } });
  }
  function settle(id, d, fail) { S.lastOut = d; const w = S.waiters[id]; if (w) { delete S.waiters[id]; if (fail) w.reject(new Error('not sent')); else w.resolve(shown(d)); } }
  async function watch(entry) {
    let rp = entry && entry.replay;
    if (!rp && entry && entry.server != null) { const r = await Net.replay(entry.server); if (r.ok && r.core === BC.VERSION) rp = { base: r.base, army: r.army, seed: r.seed, commands: r.commands }; }
    if (!rp) return { ok: false, why: 'gone' };
    try {
      const V = await loadView();
      V.open({ base: rp.base, army: rp.army, seed: rp.seed, world: worldFor(), opponent: { name: entry.name || '', trophies: entry.trophies || 0, league: BC.league(entry.trophies || 0).name }, mode: 'replay', own: entry.kind === 'defence', commands: rp.commands, onEnd() { } });
    } catch (e) { return { ok: false, why: 'view' }; }
    return { ok: true };
  }

  // The fight is over. The commands are what counts: the result is worked out again from them here (and, signed in,
  // once more on the server). Units that were sent in are gone, win or lose; the ones still in camp stay.
  function finish(m, army, commands) {
    const b = P(), t = now();
    let res = null;
    try { res = BC.replay({ base: m.base, army, seed: m.seed, commands, townLevel: m.townLevel, extraSpace: m.extraSpace || 0 }); } catch (e) { res = null; }
    const used = {}; let sent = 0;
    if (res) for (const k of Object.keys(res.used || {})) if (res.used[k] > 0) { used[k] = res.used[k]; sent += res.used[k]; }
    if (!res || (!sent && !m.started)) { S.lastOut = { cancelled: true }; emit('fight'); emit('result', { cancelled: true }); return null; }   // nobody was sent in: the army is whole and nothing counts (a match the server holds as begun is answered all the same)
    for (const k of Object.keys(used)) {
      if (HERO_IDS.includes(k)) b.rest[k] = t + BC.ROLES[k].trainSec * 1000;
      else { b.army[k] = Math.max(0, (b.army[k] || 0) - used[k]); if (!b.army[k]) delete b.army[k]; }
    }
    if (m.mode !== 'raid') b.shieldUntil = 0;                                                      // attacking drops the shield (a raid does not: section 26)
    revengeTaken(m);
    S.match = null;
    if (m.server) {
      b.pending.push({ id: m.matchId, army, commands, at: t, used, opp: m.opponent, stars: res.stars, pct: res.pct, practice: !!m.practice, mode: m.mode === 'raid' ? 'raid' : 'ranked', replay: { base: m.base, seed: m.seed } });
      Meta._dirty(); Meta.save();
      emit('fight');
      sendPending(true);
      return res;
    }
    const out = S.lastOut = settleLocal(m, army, commands, res, t);
    Meta._dirty(); Meta.save(); emit('fight'); emit('result', out);
    return res;
  }
  function settleLocal(m, army, commands, res, t) {
    const raid = m.mode === 'raid';                          // a raid: no trophies, no run of wins, no league (section 26)
    const b = P(), before = league(), d = raid ? 0 : BC.trophyChange(b.trophies, m.opponent.trophies, res.stars).attacker;
    const loot = lootFor(res.stars, before);
    if (raid && res.stars >= 1) {                             // a raid's spoils taper off within the day
      const D = dayRow(t), n = D.raid || 0, share = raidShare(n);
      D.raid = n + 1; loot.money = Math.floor((loot.money || 0) * share); loot.medals = Math.floor((loot.medals || 0) * share); loot.raidShare = share;
    } else if (m.practice && res.stars >= 1) {                // a practice fort's spoils taper off within the day (section 22)
      const D = dayRow(t), n = D.practice || 0, share = n >= PRACTICE.max ? 0 : n >= PRACTICE.full ? 0.5 : 1;
      D.practice = n + 1; loot.money = Math.floor((loot.money || 0) * share); loot.medals = Math.floor((loot.medals || 0) * share); loot.practiceShare = share;
    }
    const streak = raid ? b.streak || 0 : res.stars >= 1 ? (b.streak || 0) + 1 : 0, bonus = !raid && res.stars >= 1 && loot.practiceShare !== 0 ? streakMedals(streak) : 0;   // attacks won in a row, this one counted
    if (bonus) loot.medals = (loot.medals || 0) + bonus;
    b.streak = streak; b.bestStreak = Math.max(b.bestStreak || 0, streak);
    b.trophies = Math.max(0, b.trophies + d); b.best = Math.max(b.best, b.trophies);
    if (res.stars >= 1) b.wins++; else b.losses++;
    if (loot.money) Meta.addCredits(loot.money, 'battle');
    if (loot.medals) addMedals(loot.medals);
    const extra = dailyStars(res.stars, t), reached = raid ? [] : leagueRewards(b.trophies), after = league();
    addLog({ kind: 'attack', mode: raid ? 'raid' : 'ranked', name: m.opponent.name, trophies: m.opponent.trophies, stars: res.stars, pct: res.pct, delta: d, loot, replay: { base: m.base, army, seed: m.seed, commands } });
    return S.lastResult = { stars: res.stars, pct: res.pct, delta: d, trophies: b.trophies, loot, name: m.opponent.name, league: after, promoted: after.index > before.index || (after.index === before.index && after.tier < before.tier), reached, starBonus: extra.starBonus || 0, chest: extra.chest || 0, streak, streakMedals: bonus, mode: raid ? 'raid' : 'ranked' };
  }
  // Results the server has not taken yet. Kept in the save; sent again while there is a chance; and when the server
  // will never take one (the match ran out, or it refuses it), the units that fought come back and the player is told.
  async function sendPending(first) {
    const b = P(); if (!b || !b.pending.length || S.sending) return;
    S.sending = true; S.lastTry = now();
    try {
      while (b.pending.length) {
        const q = b.pending[0], t = now();
        const r = signedIn() ? await Net.result(q.id, q.army, q.commands) : { ok: false, code: 'signed-out' };
        if (P() !== b) return;                                                                      // the profile was replaced while we waited
        if (r.ok) {
          b.pending.shift();
          const before = league(), stars = r.stars, loot = r.loot, delta = r.delta;
          b.trophies = r.trophies != null ? r.trophies : Math.max(0, b.trophies + delta); b.best = Math.max(b.best, b.trophies);
          b.shieldUntil = r.shieldUntil;
          if (stars >= 1) b.wins++; else b.losses++;
          const sk = r.streak || { n: stars >= 1 ? (b.streak || 0) + 1 : 0, best: 0, medals: 0 };   // the server's count; an older Worker has none and the save keeps its own
          b.streak = sk.n; b.bestStreak = Math.max(b.bestStreak || 0, sk.best, sk.n);
          const extra = dailyStars(stars, t, true), after = league();
          const raid = r.mode === 'raid' || q.mode === 'raid';
          if (stars >= 1) { const D = dayRow(t); if (raid) D.raid = (D.raid || 0) + 1; else if (q.practice) D.practice = (D.practice || 0) + 1; }
          addLog({ id: r.id ? String(r.id) : undefined, server: r.id || undefined, kind: 'attack', mode: raid ? 'raid' : 'ranked', name: q.opp.name, trophies: q.opp.trophies, stars, pct: r.pct, delta, loot, replay: { base: q.replay.base, army: q.army, seed: q.replay.seed, commands: q.commands } });
          Meta._dirty(); Meta.save();
          if (typeof Gifts !== 'undefined' && Gifts && typeof Gifts.checkNow === 'function') Gifts.checkNow({ again: true });   // the loot is a gift waiting at /presence
          const d = S.lastResult = { stars, pct: r.pct, delta, trophies: b.trophies, loot, name: q.opp.name, league: after, promoted: r.promoted || after.index > before.index, reached: [], starBonus: extra.starBonus || 0, chest: extra.chest || 0, viaGift: true, streak: sk.n, streakMedals: sk.medals, mode: raid ? 'raid' : 'ranked' };
          settle(q.id, d); emit('result', d);
          continue;
        }
        if (Net.final(r) || t - q.at > PENDING_GIVE_UP_MS) {
          b.pending.shift();
          for (const k of Object.keys(q.used || {})) { if (HERO_IDS.includes(k)) delete b.rest[k]; else b.army[k] = (b.army[k] || 0) + q.used[k]; }
          Meta._dirty(); Meta.save();
          settle(q.id, { cancelled: true }); emit('result', { refused: true, name: q.opp.name, code: r.code || '' });
          continue;
        }
        settle(q.id, null, true); if (first) emit('result', { waiting: true, stars: q.stars, pct: q.pct, name: q.opp.name });  // out of reach: it stays in the save and goes again
        break;
      }
    } finally { S.sending = false; }
  }

  // ---------------------------------------------------------------- a scripted attack (generated raids on the town, the stand-in fight, tests)
  // Plays an army against a base the way a careful beginner would: everything at one side, the strong ones first, the
  // heroes' abilities once the fight is on. Returns the commands the core took, in order.
  function autoCommands(base, army, seed, lvl, extra) {
    const b = BC.create({ base, army, seed, townLevel: lvl, extraSpace: extra || 0 }), W = b.W, H = b.H, C = R.CELL;
    const hub = b.S.find(s => s.id === 'hub'); if (!hub) return [];
    // the way in: from the town centre outward in eight directions to the first cell that takes a drop; the side with
    // the fewest defences in reach, then the nearest (the plan of tools/battle-bot.mjs)
    let best = null;
    [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(([dx, dy], i) => {
      let x = hub.x, y = hub.y, at = null;
      for (let n = 0; n < 40 && !at; n++) { x += dx * C; y += dy * C; if (x < 0 || y < 0 || x >= W * C || y >= H * C) break; if (BC.canDrop(b, x, y)) at = { x, y }; }
      if (!at) return;
      let guns = 0;
      for (const s of b.S) if (s.alive && s.dmg && s.id !== 'trap') { const ex = s.x - at.x, ey = s.y - at.y; if (ex * ex + ey * ey <= (s.rng + 1500) * (s.rng + 1500)) guns++; }
      const score = guns * 2500 + Math.abs(at.x - hub.x) + Math.abs(at.y - hub.y) + ((seed + i * 7919) % 1000);
      if (!best || score < best.score) best = { score, at, dx, dy };
    });
    if (!best) return [];
    const len = Math.abs(best.dx) + Math.abs(best.dy) === 2 ? 0.7 : 1;
    const spot = (back, side) => {
      const x = Math.max(100, Math.min(W * C - 100, Math.round(best.at.x + best.dx * back * C * len - best.dy * side * C * len)));
      const y = Math.max(100, Math.min(H * C - 100, Math.round(best.at.y + best.dy * back * C * len + best.dx * side * C * len)));
      return BC.canDrop(b, x, y) ? { x, y } : best.at;
    };
    // the strong ones first to draw the fire, the bows behind them, the raiders last
    const plan = [];
    for (const [role, at, back] of [['shield', 0, 0], ['hero1', 4, 0], ['breaker', 20, 0], ['line', 24, 0.3], ['cavalry', 30, 0], ['ranged', 34, 1], ['hero2', 36, 1], ['siege', 38, 1.6], ['healer', 40, 1.2], ['raider', 50, 0.3]]) {
      const n = HERO_IDS.includes(role) ? ((army.heroes || []).includes(role) ? 1 : 0) : ((army.units || {})[role] || 0);
      for (let i = 0; i < n; i++) plan.push({ t: at + Math.floor(i / 3), role, back: back + (i % 2) * 0.3, side: n === 1 ? 0 : ((i % 9) - 4) * 0.55 * Math.min(1, n / 5) });
    }
    plan.sort((a, c) => a.t - c.t);
    const out = [], send = cmd => { if (BC.command(b, cmd)) out.push(cmd); };
    let i = 0, guard = 0;
    while (!b.over && guard++ < 6000) {
      while (i < plan.length && plan[i].t <= b.t) { const q = plan[i++], p = spot(q.back, q.side); send({ t: b.t, kind: 'drop', role: q.role, x: p.x, y: p.y }); }
      for (const h of HERO_IDS) { const X = b.heroes && b.heroes[h]; if (X && X.has && X.u >= 0 && !X.fired && b.U[X.u].alive && (b.t >= 120 || b.U[X.u].hp * 2 < b.U[X.u].max)) send({ t: b.t, kind: 'ability', hero: h }); }
      if (i >= plan.length && HERO_IDS.every(h => { const X = b.heroes && b.heroes[h]; return !X || !X.has || X.fired || X.u < 0 || !b.U[X.u].alive; })) break;   // nothing left to say: the rest plays itself
      BC.step(b);
    }
    return out;
  }
  // signed out there is nobody to raid the town, so now and then a generated army does (at most one a visit)
  function rivalArmy(trophies, seed) {
    const T = BC.tierFor(trophies), cap = R.armySpace[T.townLevel - 1], units = {}, levels = {};
    const mix = [['shield', 2], ['line', 10], ['ranged', 10], ['breaker', 2], ['raider', 4], ['cavalry', 1], ['siege', 1], ['healer', 1]];
    let left = cap, turn = seed >>> 5;
    for (let pass = 0; pass < 6 && left > 0; pass++) for (const [role, n] of mix) { const sp = BC.ROLES[role].space, take = Math.min(pass ? 1 + (turn++ % 3) : n, Math.floor(left / sp)); if (take > 0) { units[role] = (units[role] || 0) + take; left -= take * sp; } }
    for (const r of Object.keys(units)) levels[r] = T.unitLevel;
    const heroes = HERO_IDS.filter(h => T.townLevel >= R.heroFrom[h]); for (const h of heroes) levels[h] = T.unitLevel;
    return { army: { units, levels, heroes }, townLevel: T.townLevel };
  }
  function localRaid(t) {
    const b = P(); if (signedIn() || !unlocked() || S.fighting) return null;
    if (!b.raidAt) { b.raidAt = t + RAID_MS[0] + rand32() % (RAID_MS[1] - RAID_MS[0]); return null; }
    if (t < b.raidAt || t < b.shieldUntil) return null;
    b.raidAt = t + RAID_MS[0] + rand32() % (RAID_MS[1] - RAID_MS[0]);
    const base = defNorm(); if (!base || base.level < R.battleFrom) return null;   // the fort (BATTLES.md section 21); none until it has its keep
    const seed = rand32(), theirs = Math.max(0, b.trophies + (seed % 81) - 40), A = rivalArmy(theirs, seed), leaders = (BATTLE.rivals && BATTLE.rivals.leaders) || [];
    let commands, res;
    try { commands = autoCommands(base, A.army, seed, A.townLevel); res = BC.replay({ base, army: A.army, seed, commands, townLevel: A.townLevel }); } catch (e) { return null; }
    const d = BC.trophyChange(theirs, b.trophies, res.stars).defender;
    b.trophies = Math.max(0, b.trophies + d); b.best = Math.max(b.best, b.trophies);
    if (res.stars >= 1) { b.defLosses++; b.shieldUntil = t + R.shieldHours[res.stars] * 3600e3; } else b.defWins++;
    const e = addLog({ kind: 'defence', name: leaders.length ? leaders[(seed >>> 9) % leaders.length] : word('rival', 'Rival'), trophies: theirs, stars: res.stars, pct: res.pct, delta: d, replay: { base, army: A.army, seed, commands } });
    if (!S.newDef.includes(e.id)) S.newDef.push(e.id);
    Meta._dirty(); emit('raided', { entry: e });
    return e;
  }

  // ---------------------------------------------------------------- the tick (Meta.tick calls it; cheap)
  function tick(t) {
    const b = P(); if (!b) return;
    t = t || now();
    settleQueue(t);
    rollSeason(t);
    if (!b.seen && townLevel() >= R.battleFrom && ladderOk()) { b.seen = true; Meta._dirty(); emit('unlocked'); }
    if (b.pending.length && !S.sending && t - S.lastTry > RETRY_MS) sendPending(false);
    pushBase(t);
    if (hasFort()) Fort.tick(t);
    if (signedIn() && unlocked() && t - S.meAt > 10 * 60e3) refresh();
    localRaid(t);
  }
  // the player's own fort (or town), as raiders meet it: a match that offers it back is refused (BATTLES.md section 22)
  function isOwn(base) { try { const mine = defNorm(); return !!mine && JSON.stringify(BC.normalizeBase(base)) === JSON.stringify(mine) && !!base.fort === !!mine.fort; } catch (e) { return false; } }
  // practice wins left today at full and at half spoils
  function practiceLeft() { const b = P(), k = utcDay(now()), n = b && b.daily && b.daily.key === k ? b.daily.practice || 0 : 0; return { full: Math.max(0, PRACTICE.full - n), half: Math.max(0, PRACTICE.max - Math.max(n, PRACTICE.full)), wins: n }; }
  // anything that changes a town changes its base and what it may field
  if (typeof Sim !== 'undefined' && Sim && typeof Sim.on === 'function') for (const evt of ['built', 'demolished', 'upgrade', 'build-done', 'sector', 'levelup']) Sim.on(evt, () => { S.ver++; });

  return {
    on: true, ROLE_IDS, HERO_IDS, DEF_IDS, word,
    fixup, tick,
    // the town and its level
    base: baseOf, normBase: normOf, baseSector, townLevel, levelOf, unlocked,
    // money and medals
    refPrice, addMedals, get medals() { return P() ? P().medals : 0; },
    // the army
    armyCap, armySpace: () => spaceOf(P().army), queuedSpace: () => spaceOf(queued()), unitLevel, unitCost, trainMs, canTrain, train, cancelTraining, finishTraining, trainingLeft, rush, dismiss,
    upgradeInfo, upgradeUnit, hero, army: armyNow, get queue() { return P() ? P().queue : []; }, get units() { return P() ? P().army : {}; },
    // defence pieces
    pieceAt, pieces, blocks, defCounts, defLimit, defLevelCap, defCost, defRefund, canPlaceDef, canStandDef: (r, c) => !cellFree(r, c), placeDef, moveDef, upgradeDef, defUpgradeInfo, removeDef,
    // defences, guided (BATTLES.md section 17): a piece's reach, the defence at a glance, the first placement's steps, auto-arrange
    defReach, defRoom, defGlance, defGuide, defGuideDone, defArrange, applyArrange,
    // trophies and rewards
    get trophies() { return P() ? P().trophies : 0; }, get state() { return P(); }, league, daily, rewards, claim, seasonEnd: () => (signedIn() && S.seasonEndsAt > now() ? S.seasonEndsAt : seasonEnd(now())), log, leaderboard, lootFor,
    get shieldUntil() { const b = P(); return b && b.shieldUntil > now() ? b.shieldUntil : 0; },
    // a rival and the fight
    get match() { return S.match; }, get fighting() { return S.fighting; }, get lastResult() { return S.lastResult; }, get pending() { return P() ? P().pending.length : 0; },
    nextFee, find, canAttack, attack, watch, finish, autoCommands, sendPending, loadView, worldFor,
    fightLocal,   // a fight the game sets itself (colonies.js garrisons): no trophies, no spoils
    // the base raiders meet: the fort (fort.js, BATTLES.md section 21), and the army space its barracks adds
    defBase: defNorm, fortSpace,
    // the scout's report, the first battle's steps, wins in a row, raids not yet looked at, revenge (BATTLES.md section 15)
    scout, firstSteps, streak: () => { const b = P(), n = b ? b.streak || 0 : 0; return { n, best: b ? Math.max(b.bestStreak || 0, n) : 0, medals: streakMedals(n + 1), next: streakNext(n) }; },
    unseen, isNew, seenLog, get away() { return S.away; }, canRevenge, revenge, REVENGE_MS,
    signedIn, refresh, pushBaseNow, net: Net,
    // practice forts and the player's own fort (BATTLES.md section 22)
    PRACTICE, practiceLeft, isOwn,
    // raid or ranked (BATTLES.md section 26)
    MODES, mode, setMode, ranked, raidLeft, fortLevel,
    // a town name another player typed: whether it can be reported, the name as shown, and the report itself
    canReport: what => !!reportable(what), reportName: what => { const x = reportable(what); return x ? x.entry.name : null; }, report,
    // gifts.js: a battle's spoils have been added to the town (money and medals); the HUD says so
    giftArrived(g) { emit('spoils', { credits: g.credits || 0, medals: g.medals || 0 }); return true; },
    _S: S, _localRaid: localRaid, _rivalArmy: rivalArmy,
  };
})();
