#!/usr/bin/env node
// ============================================================
// PORT SOLACE v2 — simulation and meta-game harness (DESIGN2.md 4.13)
//   node play/dev/sim-test.js            run every check, print the economy and pacing tables, exit 0 on success
//   node play/dev/sim-test.js --quick    skip the 25-day pacing bot
//   node play/dev/sim-test.js --days 10  pacing bot horizon (default 40); --no-compare prints only the shipped-preset table
//   node play/dev/sim-test.js --tuning '{"rateDivisor":120,"sectorCosts":{"aurelia":2000000}}'   pacing bot under a PORTSOLACE_TUNING override
// Loads data.js, data2.js, sim.js, meta.js inside a vm context with a localStorage shim and a
// controllable clock (Date.now is replaced; Math.random can be seeded), then walks the journey:
// new profile -> tutorial builds instant -> timers -> offline accrual at +3 h -> expedition round trip ->
// mission completion and claim -> sector unlock and switch -> migration from a v1 save -> export/import,
// plus hopper caps, skip costs, upgrades, loot odds, daily streak, ranks, store grants and every v1 Sim method.
// The numeric sections run under PORTSOLACE_TUNING = { preset: 'spec' } (the DESIGN2 formulas, asserted with their
// own numbers); one section asserts that the file default is the shipped 'slow' preset; the pacing bots run under
// the file default and, for comparison, under 'spec'.
// ============================================================
'use strict';
const vm = require('vm'), fs = require('fs'), path = require('path');

const ROOT = path.resolve(__dirname, '..', 'js');
const FILES = ['data.js', 'data2.js', 'sim.js', 'meta.js'];
const SOURCES = FILES.map(f => ({ f, code: fs.readFileSync(path.join(ROOT, f), 'utf8') }));
const ARGS = process.argv.slice(2);
const QUICK = ARGS.includes('--quick');
const DAYS = (() => { const i = ARGS.indexOf('--days'); return i >= 0 ? Math.max(1, +ARGS[i + 1] || 40) : 40; })();
const TUNING_ARG = (() => { const i = ARGS.indexOf('--tuning'); return i >= 0 ? JSON.parse(ARGS[i + 1]) : null; })();   // e.g. --tuning '{"rateDivisor":120}'
// tuning selectors: the numeric sections assert the DESIGN2 formulas under SPEC; the shipped curve is the data2.js file default
const SPEC = { preset: 'spec' };            // the DESIGN2 numbers; makeWorld() applies it unless told otherwise
const FILE_DEFAULT = 'default';             // makeWorld({ tuning: FILE_DEFAULT }) loads data2.js with no override

const MIN = 60e3, HOUR = 3600e3, DAY = 86400e3;
const START = new Date(2026, 9, 19, 12, 0, 0).getTime();     // a local noon, so calendar-day tests are unambiguous

// ------------------------------------------------------------ tiny test framework
const results = { pass: 0, fail: 0, failures: [] };
let section = '';
function sec(name) { section = name; console.log(`\n== ${name}`); }
function check(name, cond, detail) {
  if (cond) { results.pass++; console.log(`  ok   ${name}`); }
  else { results.fail++; results.failures.push(`${section}: ${name}${detail !== undefined ? ` (${typeof detail === 'string' ? detail : JSON.stringify(detail)})` : ''}`); console.log(`  FAIL ${name}${detail !== undefined ? `  -> ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
function near(a, b, tol) { return Math.abs(a - b) <= tol; }

// ------------------------------------------------------------ world factory: a fresh vm context over a shared storage + clock
function makeStorage() {
  const m = new Map();
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: k => { m.delete(k); }, clear: () => m.clear(),
    key: i => [...m.keys()][i] ?? null, get length() { return m.size; }, _map: m };
}
function mulberry32(seed) { let a = seed >>> 0; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

function makeWorld(opts = {}) {
  const storage = opts.storage || makeStorage();
  const clock = opts.clock || { now: opts.start || START };
  const tuning = opts.tuning === FILE_DEFAULT ? undefined : (opts.tuning || SPEC);
  const ctx = vm.createContext({ console, localStorage: storage, PORTSOLACE_TUNING: tuning });
  vm.runInContext('Date', ctx).now = () => clock.now;
  if (opts.seed != null) vm.runInContext('Math', ctx).random = mulberry32(opts.seed);
  for (const { f, code } of (opts.sources || SOURCES).concat(opts.extra || [])) vm.runInContext(code, ctx, { filename: f });
  const G = name => vm.runInContext(name, ctx);
  const W = { ctx, G, storage, clock, Sim: G('Sim'), Meta: G('Meta'), MODULES: G('MODULES'), SECTORS: G('SECTORS'), TIMERS: G('TIMERS'), ECON: G('ECON'),
    MISSIONS: G('MISSIONS'), COLLECTION: G('COLLECTION'), RANKS: G('RANKS'), STORE_CATALOG: G('STORE_CATALOG'), EXPEDITIONS: G('EXPEDITIONS'), DAILY_REWARDS: G('DAILY_REWARDS'),
    MODULE_ORDER: G('MODULE_ORDER'), GOOD_IDS: G('GOOD_IDS'), PACING_PRESET: G('PACING_PRESET'), PACING_PRESETS: G('PACING_PRESETS'), TUNING: G('TUNING'),
    PLOT: G('PLOT'), plotRings: G('plotRings'), plotCost: G('plotCost'), plotMs: G('plotMs'), ACHIEVEMENTS: G('ACHIEVEMENTS'), events: [] };
  W.record = (...names) => { for (const n of names) W.Sim.on(n, d => W.events.push({ evt: n, data: d })); };
  W.count = evt => W.events.filter(e => e.evt === evt).length;
  W.last = evt => { const l = W.events.filter(e => e.evt === evt); return l.length ? l[l.length - 1].data : null; };
  // wall-clock passes without the game running (offline); Meta.tick settles timers
  W.advance = ms => { clock.now += ms; W.Meta.tick(clock.now); };
  // the game runs live for `seconds` of real time at the station's speed; transmissions are read as they arrive
  W.run = (seconds, step = 0.1) => {
    for (let t = 0; t < seconds; t += step) {
      W.Sim.tick(step);
      if (W.Sim.state.pending) W.Sim.resolveEvent(true);
      clock.now += step * 1000;
      W.Meta.tick(clock.now);
    }
  };
  // place a module on the free cell nearest the hub that accepts it
  W.placeNear = id => {
    const s = W.Sim.state, hub = s.hub, spots = [];
    for (let r = 0; r < s.grid.length; r++) for (let c = 0; c < s.grid[0].length; c++) spots.push({ r, c, d: Math.abs(r - hub.r) + Math.abs(c - hub.c) + (c - hub.c) * 0.01 });
    spots.sort((a, b) => a.d - b.d);
    for (const sp of spots) { if (s.grid[sp.r][sp.c]) continue; if (W.Sim.canPlace(id, sp.r, sp.c).ok) { if (W.Sim.place(id, sp.r, sp.c)) return sp; } }
    return null;
  };
  W.cellOf = id => { const s = W.Sim.state; for (let r = 0; r < s.grid.length; r++) for (let c = 0; c < s.grid[0].length; c++) if (s.grid[r][c] && s.grid[r][c].id === id) return { r, c }; return null; };
  W.modules = (s = W.Sim.state) => W.Sim.cellsOf(s).length - 1;
  return W;
}

// ============================================================ tests
function testNewProfileAndTutorial() {
  sec('1. New profile, tutorial instant builds, timers, skip');
  const W = makeWorld({ seed: 1 });
  W.record('build-start', 'build-done', 'upgrade', 'hopper', 'collect', 'am', 'change');
  const r = W.Meta.init();
  const S = W.Sim, M = W.Meta, p = M.profile;
  check('fresh profile created (not resumed)', r.resumed === false && !!p && p.v === 2);
  check('starts with 20 AM and 6,000 credits', M.am === W.TIMERS.START_AM && S.state.credits === 6000 && p.credits === 6000, { am: M.am, cr: S.state.credits });
  check('active sector is home with a 15x9 grid', S.state.sector === 'home' && S.state.grid.length === 9 && S.state.grid[0].length === 15);
  check('hub has cell meta and a 10/min hopper', !!S.cellMeta(S.state.hub.r, S.state.hub.c) && M.hopper(S.state.hub.r, S.state.hub.c).rate === 10);
  check('profile.sectors.home is Sim.state (shared reference)', p.sectors.home === S.state);

  const dock = W.placeNear('dock'), wh = W.placeNear('warehouse'), sol = W.placeNear('solar');
  check('first three tier-1 builds placed', !!dock && !!wh && !!sol);
  check('they are instant (no timer)', !M.build(dock.r, dock.c).building && !M.build(wh.r, wh.c).building && !M.build(sol.r, sol.c).building);
  check('three build-done events, no build-start', W.count('build-done') === 3 && W.count('build-start') === 0, { done: W.count('build-done'), start: W.count('build-start') });
  check('instant builds count toward totals', S.totals().docks === 2 && S.totals().storage === 250);

  const fuel = W.placeNear('fuel');
  const b = M.build(fuel.r, fuel.c);
  check('fourth tier-1 build has a 45 s timer', b.building && b.totalMs === 45000 && near(b.remainingMs, 45000, 1), b);
  check('build-start emitted with totalMs', W.last('build-start') && W.last('build-start').totalMs === 45000);
  check('skipAM for 45 s is 1', b.skipAM === 1);
  const T = S.totals();
  check('cell under construction: power draw counts, income does not', T.used === 2 + 1 + 1 && T.fuelIncome === 0 && !T.counts.fuel && T.building === 1, { used: T.used, fuel: T.fuelIncome, building: T.building });
  check('hopper is null while building', M.hopper(fuel.r, fuel.c) === null);
  check('nextUp lists the build (daily, claimable now, sorts first) and is sorted', M.nextUp().some(x => x.kind === 'build' && x.id === 'fuel') && M.nextUp()[0].kind === 'daily' && M.nextUp().every((x, i, a) => i === 0 || a[i - 1].endsAt <= x.endsAt), M.nextUp());
  W.advance(44 * 1000);
  check('still building at 44 s', M.build(fuel.r, fuel.c).building);
  W.advance(1000);
  check('build-done after 45 s', !M.build(fuel.r, fuel.c).building && W.count('build-done') === 4);
  check('module active after completion', S.totals().counts.fuel === 1 && S.totals().fuelIncome > 0);

  // skip cost formula 4.3
  check('skip cost: 4 min -> 1, 60 min -> 8, 100 min -> 13, 0 -> 1', M.skipCost(4 * MIN) === 1 && M.skipCost(60 * MIN) === 8 && M.skipCost(100 * MIN) === 13 && M.skipCost(0) === 1);

  // upgrades 4.3
  const u0 = M.upgrade(dock.r, dock.c);
  check('dock upgrade to level 2 costs 2x (1,600) and takes 90 s', u0.lvl === 1 && u0.next.cost === 1600 && u0.next.ms === 90000 && u0.next.rate === 32 && u0.next.cap === 2880, u0);
  const credits0 = S.state.credits;
  const up = M.upgradeModule(dock.r, dock.c);
  check('upgrade starts and deducts credits', up.ok && up.cost === 1600 && up.totalMs === 90000 && S.state.credits === credits0 - 1600, up);
  check('dock keeps its berth while upgrading', S.totals().docks === 2 && S.active(dock.r, dock.c));
  const sk = M.skipBuild(dock.r, dock.c);
  check('skipping the upgrade costs 1 AM (90 s)', sk.ok && sk.cost === 1 && M.am === 19, sk);
  check('upgrade event and level 2', W.count('upgrade') === 1 && M.upgrade(dock.r, dock.c).lvl === 2);
  check('level 2 hopper: rate 32, cap 2,880', M.hopper(dock.r, dock.c).rate === 32 && M.hopper(dock.r, dock.c).cap === 2880);
  const u3 = M.upgradeModule(dock.r, dock.c);
  check('level 3 refused without 4,000 credits', !u3.ok && u3.cost === 4000, u3);
  M.addCredits(10000, 'test');
  check('upgrades count as half a module each for level thresholds', near(S.totals().modules, 4.5, 1e-9), S.totals().modules);
  const u3b = M.upgradeModule(dock.r, dock.c);
  check('level 3 upgrade starts (5x cost)', u3b.ok && u3b.cost === 4000);
  W.advance(90 * 1000);
  check('level 3 after 90 s: rate 48, cap 5,760, dock time x0.70', M.hopper(dock.r, dock.c).rate === 48 && M.hopper(dock.r, dock.c).cap === 5760 && near(S.dockTimeMul(dock), 0.7, 1e-9));
  check('upgrade read model: no next at level 3', M.upgrade(dock.r, dock.c).next === null);
  check('solar upgrade raises power 25%', (() => { const c = M.upgradeModule(sol.r, sol.c); if (!c.ok) return false; M.skipBuild(sol.r, sol.c); return S.totals().produced === 10 + Math.round(6 * 1.25); })(), S.totals().produced);
  return W;
}

function testHoppers() {
  sec('2. Hoppers: accrual, caps, thresholds, collect, collectAll gate');
  const W = makeWorld({ seed: 2 });
  W.record('hopper', 'collect');
  const M = W.Meta, S = W.Sim; M.init();
  const dock = W.placeNear('dock');
  const h0 = M.hopper(dock.r, dock.c);
  check('dock hopper starts empty: rate 20, cap 1,200', h0.bank === 0 && h0.rate === 20 && h0.cap === 1200 && !h0.ready && !h0.full, h0);
  W.advance(30 * MIN);
  const h1 = M.hopper(dock.r, dock.c);
  check('30 min later the bank holds 600', near(h1.bank, 600, 0.01) && h1.ready && !h1.full, h1.bank);
  check('hopper event fired when the bank crossed 25%', W.count('hopper') >= 1 && W.events.some(e => e.evt === 'hopper' && e.data.r === dock.r && e.data.c === dock.c));
  W.advance(3 * HOUR);
  const h2 = M.hopper(dock.r, dock.c);
  check('bank caps at 60 minutes of rate', h2.bank === 1200 && h2.full, h2.bank);
  check('full crossing emitted', W.events.some(e => e.evt === 'hopper' && e.data.full));
  const hub = S.state.hub;
  check('hub bank capped at 600', M.hopper(hub.r, hub.c).bank === 600);
  const before = S.state.credits, xp0 = M.rank.xp;
  const got = M.collect(dock.r, dock.c);
  check('collect moves the bank to credits (floor)', got === 1200 && S.state.credits === before + 1200 && M.hopper(dock.r, dock.c).bank === 0, got);
  check('collect event and 12 XP (1 per 100 cr)', W.count('collect') === 1 && M.rank.xp === xp0 + 12);
  check('wallet mirrors Sim.state.credits', M.profile.credits === S.state.credits);
  const early = M.collectAll();
  check('collectAll is open before rank 3', early === 600 && M.hopper(hub.r, hub.c).bank === 0, early);
  M._addXP(900, 'test');
  check(`rank 3 reached (${rankTitle(W, 3)})`, M.rank.level === 3 && M.rank.title === rankTitle(W, 3), M.rank.title);
  const all = M.collectAll();
  check('collectAll with every bank empty gathers nothing', all === 0, all);
  check('Meta.totalRate is the active station rate per real minute (rank 3: +2%)', Math.abs(M.totalRate() - 30.6) < 1e-6, M.totalRate());
  M.profile.rank.xp = 4500; M.profile.rank.level = 5;
  check(`${rankTitle(W, 5)} adds 5% to rates`, near(M.hopper(dock.r, dock.c).rate, 21, 1e-9) && M.totalRate() === 31.5, M.hopper(dock.r, dock.c).rate);
  // demolish loses the bank
  W.advance(10 * MIN);
  const wh = W.placeNear('warehouse'); W.advance(20 * MIN);
  const lost = M.hopper(wh.r, wh.c).bank;
  check('warehouse banked 300 in 20 min (with the 5% bonus: 315)', near(lost, 315, 0.01), lost);
  check('demolish clears the cell meta', S.demolish(wh.r, wh.c) && !S.cellMeta(wh.r, wh.c));
}

function testOffline() {
  sec('3. Offline: save, +3 h, reload -> banks, builds, catch-up, offline event');
  const storage = makeStorage(), clock = { now: START };
  const W = makeWorld({ storage, clock, seed: 3 });
  W.Meta.init();
  const dock = W.placeNear('dock'); W.placeNear('warehouse'); W.placeNear('solar');
  const fuel = W.placeNear('fuel');
  check('fuel depot is building at save time', W.Meta.build(fuel.r, fuel.c).building);
  const exp = W.Meta.launchExpedition('home');
  check('expedition launched before leaving', exp.ok);
  W.Meta.save();
  const day0 = W.Sim.state.day;
  clock.now += 3 * HOUR;
  const W2 = makeWorld({ storage, clock, seed: 4 });
  W2.record('offline', 'build-done', 'expedition');
  const r = W2.Meta.init();
  const M = W2.Meta, S = W2.Sim;
  check('profile resumed', r.resumed === true && !r.migrated);
  const off = W2.last('offline');
  check('offline event emitted once with ms ~ 3 h', W2.count('offline') === 1 && off && near(off.ms, 3 * HOUR, 1000), off && off.ms);
  check('banks accrued while away (dock full at 1,200)', M.hopper(dock.r, dock.c).bank === 1200 && off.banked >= 1200 + 600);
  check('the build finished while away', !M.build(fuel.r, fuel.c).building && W2.count('build-done') >= 1);
  check('the expedition came back ready', M.expeditions().some(e => e.status === 'ready') && W2.events.some(e => e.evt === 'expedition' && e.data.state === 'ready'));
  const capDays = W2.TIMERS.OFFLINE_SIM_CAP_MS / W2.TIMERS.DAY_MS;
  check(`catch-up simulated ${capDays} game days (2 h cap)`, near(S.state.day - day0, capDays, 1) && near(off.summary.days, capDays, 0.5), { days: S.state.day - day0, sum: off.summary.days });
  check('catch-up served ships and earned live credits', off.summary.served > 0 && off.credits !== 0, { served: off.summary.served, credits: off.credits });
  const sum = M.offlineSummary;
  check('offlineSummary reads once then nulls', !!sum && sum.ms === off.ms && M.offlineSummary === null);
  check('wallet consistent after reload', M.profile.credits === S.state.credits);
  // a 20-minute reload still settles timers but is not an "away"
  M.save(); clock.now += 20 * 1000;
  const W3 = makeWorld({ storage, clock, seed: 5 }); W3.record('offline'); W3.Meta.init();
  check('short gaps (< 60 s) emit no offline event', W3.count('offline') === 0 && W3.Meta.offlineSummary === null);
  check('Sim.catchUp is bounded by the 2 h cap', W3.Sim.catchUp(10 * HOUR).ms === W3.TIMERS.OFFLINE_SIM_CAP_MS);
}

function testExpeditions() {
  sec('4. Expeditions: launch, slots, ready, claim, skip, loot odds over 1,000 runs');
  const W = makeWorld({ seed: 6 });
  W.record('expedition', 'discover', 'am');
  const M = W.Meta, S = W.Sim; M.init();
  check('needs a Docking Bay', !M.launchExpedition('home').ok);
  W.placeNear('dock'); W.placeNear('warehouse'); W.placeNear('solar');
  const c0 = S.state.credits;
  const e1 = M.launchExpedition('home');
  check('launch to home costs 400 and takes 10 min', e1.ok && e1.cost === 400 && S.state.credits === c0 - 400 && near(e1.endsAt - W.clock.now, 10 * MIN, 1), e1);
  check('one slot without a Comms Relay', M.expeditionSlots() === 1 && !M.launchExpedition('sable').ok);
  check('expeditions() shows it out with remainingMs', M.expeditions()[0].status === 'out' && near(M.expeditions()[0].remainingMs, 10 * MIN, 1));
  check('costs scale with distance: sable 600, aurelia 1,800', M.expeditionCost(W.SECTORS.sable) === 600 && M.expeditionCost(W.SECTORS.aurelia) === 1800);
  W.advance(10 * MIN);
  check('ready after 10 minutes (event)', M.expeditions()[0].status === 'ready' && W.events.some(e => e.evt === 'expedition' && e.data.state === 'ready'));
  const xp0 = M.rank.xp, stock0 = W.GOOD_IDS.reduce((a, g) => a + S.state.stock[g], 0);
  const loot = M.claimExpedition(e1.id);
  check('claim returns loot with goods', !!loot && loot.goods.length >= 1 && loot.goods.every(g => g.qty > 0), loot);
  const stock1 = W.GOOD_IDS.reduce((a, g) => a + S.state.stock[g], 0);
  check('goods went into stock (or were brokered)', stock1 > stock0 || loot.brokered > 0);
  check('claim pays 20 XP and emits claimed', M.rank.xp >= xp0 + 20 && W.events.some(e => e.evt === 'expedition' && e.data.state === 'claimed'));
  check('runs counted and claimed stays in the list', M.profile.expeditions.runs.home === 1 && M.expeditions().some(e => e.status === 'claimed'));
  // skip
  const e2 = M.launchExpedition('sable');
  const am0 = M.am;
  const sk = M.skipExpedition(e2.id);
  check('instant return costs ceil(20/8) = 3 AM', sk.ok && sk.cost === 3 && M.am === am0 - 3, sk);
  check('skipped expedition is ready', M.expeditions().find(e => e.id === e2.id).status === 'ready');
  M.claimExpedition(e2.id);
  // guarantee: runs 3, 6, 9 always carry a chart
  let guaranteed = true;
  for (let i = 0; i < 100; i++) { M.profile.expeditions.runs.kessler = 2; if (!M._rollLoot(W.SECTORS.kessler).chart) guaranteed = false; }
  check('chart guaranteed on the third run (100 trials)', guaranteed);
  // distribution over 1,000 non-guaranteed rolls
  const N = 1000, tally = { chart: 0, am: 0, discovery: 0, credits: 0, goodsOk: 0 };
  for (let i = 0; i < N; i++) {
    M.profile.expeditions.runs.sable = 0;
    const l = M._rollLoot(W.SECTORS.sable);
    if (l.chart) tally.chart++; if (l.am) tally.am++; if (l.discovery) tally.discovery++; if (l.credits) tally.credits++;
    const total = l.goods.reduce((a, g) => a + g.qty, 0); if (total >= 20 && total <= 80) tally.goodsOk++;
  }
  console.log(`     loot over ${N} runs: chart ${(tally.chart / N * 100).toFixed(1)}%  AM ${(tally.am / N * 100).toFixed(1)}%  discovery ${(tally.discovery / N * 100).toFixed(1)}%  credits ${(tally.credits / N * 100).toFixed(1)}%`);
  check('chart ~60%', near(tally.chart / N, 0.6, 0.05), tally.chart / N);
  check('AM ~35%', near(tally.am / N, 0.35, 0.05), tally.am / N);
  check('discovery ~45%', near(tally.discovery / N, 0.45, 0.05), tally.discovery / N);
  check('credits ~20%', near(tally.credits / N, 0.2, 0.05), tally.credits / N);
  check('goods always 20..80 units', tally.goodsOk === N, tally.goodsOk);
  // 1,000 full claims through the public path: discoveries land in the registry and sets pay out
  M.addCredits(5e6, 'test');
  let claimed = 0, charts0 = M.charts('oros');
  for (let i = 0; i < 1000; i++) {
    const e = M.launchExpedition('oros'); if (!e.ok) break;
    W.clock.now = e.endsAt; M.tick(W.clock.now);
    if (M.claimExpedition(e.id)) claimed++;
  }
  check('1,000 claims through the public path', claimed === 1000, claimed);
  check('charts accumulate', M.charts('oros') - charts0 > 500, M.charts('oros'));
  const col = M.collection();
  check('oros discoveries found: Ring Ice Lens, Halo Chime, Ring Drifters', col.artifacts.find(a => a.id === 'ring_lens').found && col.artifacts.find(a => a.id === 'halo_chime').found && col.species.find(s => s.id === 'ring_drifter').found);
  check('Relics of Oros Halo set completed and paid AM', col.sets.find(s => s.id === 'set_art_oros').done && W.events.some(e => e.evt === 'discover' && e.data.kind === 'set' && e.data.id === 'set_art_oros'));
  check('three slots with Comms Relay and Shipyard', (() => { S.state.level = 3; W.placeNear('comms'); W.placeNear('shipyard'); for (const id of ['comms', 'shipyard']) { const c = W.cellOf(id); M.skipBuild(c.r, c.c); } return M.expeditionSlots() === 3; })(), M.expeditionSlots());
}

function testMissions() {
  sec('5. Missions: the tutorial chain from a fresh profile by doing the things');
  const W = makeWorld({ seed: 7 });
  W.record('mission');
  const M = W.Meta, S = W.Sim; M.init();
  const active = () => M.missions().filter(m => m.active).map(m => m.id);
  check('three mission slots at rank 1', M.missionSlots() === 3);
  check('first active mission is First Berth (build a dock)', active()[0] === 'c_dock' && !M.missions()[0].done);
  check('Crew and Trade chapters wait for the tutorial', !active().includes('k_quarters') && !active().includes('t_fuel'));
  const claim = id => { const m = M.missions().find(x => x.id === id); if (!m || !m.claimable) return null; return M.claimMission(id); };
  W.placeNear('dock'); W.advance(300);
  check('placing the dock completes First Berth', M.missions().find(m => m.id === 'c_dock').claimable);
  let rw = claim('c_dock');
  check('claim pays 300 cr + 5 AM', rw && rw.credits === 300 && rw.am === 5 && M.am === 25, rw);
  check('Room to Breathe is now active', active().includes('c_warehouse'));
  W.placeNear('warehouse'); W.advance(300); rw = claim('c_warehouse');
  check('warehouse mission claimed', !!rw);
  W.placeNear('solar'); W.advance(300); rw = claim('c_solar');
  check('solar mission claimed; Crew chapter opens', !!rw && active().includes('k_quarters'));
  check('Tap the Bank active and waiting', active().includes('c_collect') && !M.missions().find(m => m.id === 'c_collect').done);
  W.advance(2 * MIN);
  const hub = S.state.hub; M.collect(hub.r, hub.c); W.advance(300);
  rw = claim('c_collect');
  check('collecting a bank completes Tap the Bank', !!rw);
  let guard = 0;
  while (S.state.stats.shipsServed < 3 && guard++ < 600) W.run(1);
  W.advance(300);
  rw = claim('c_serve3');
  check('serving three ships completes Open for Business', !!rw, { served: S.state.stats.shipsServed });
  guard = 0;
  while (M.profile.stats.transmissions < 1 && guard++ < 1200) W.run(1);
  W.advance(300);
  rw = claim('c_transmission');
  check('reading a transmission completes Incoming Transmission', !!rw, { tx: M.profile.stats.transmissions });
  check('tutorial paid 30 AM in total (20 + 30 = 50 on hand)', M.am === 50, M.am);
  const ms = M.missions();
  const first = ms.filter(m => m.chapter === firstChapter(W) && m.id !== 'c_plot1');
  check(`the six original ${firstChapter(W)} missions claimed; Clear Your First Ring is now active`, first.length === 6 && first.every(m => m.claimed) && active().includes('c_plot1'), first.map(m => m.id));
  check('mission events: progress, complete and claimed all fired', W.events.some(e => e.evt === 'mission' && e.data.state === 'complete') && W.events.some(e => e.evt === 'mission' && e.data.state === 'claimed'));
  check('Trade and Reach chapters are open now', active().includes('t_fuel') && active().includes('k_quarters'));
  check('50 missions in 7 chapters (48 + the two plot missions)', W.MISSIONS.length === 50 && new Set(W.MISSIONS.map(m => m.chapter)).size === 7 && W.MISSIONS.some(m => m.id === 'c_plot1') && W.MISSIONS.some(m => m.id === 'w_plot4'));
  check('every mission has a working tracker', W.MISSIONS.every(m => typeof m.track(S.state, M.profile) === 'number'));
  check('every requires id exists', W.MISSIONS.every(m => m.requires.every(id => W.MISSIONS.some(x => x.id === id))));
  // throttle: evaluation at most once per 250 ms
  const t0 = M._acc.lastMission; M._dirty(); M.tick(W.clock.now + 100);
  check('mission evaluation throttled to 250 ms', M._acc.lastMission === t0);
  M.tick(W.clock.now + 300);
  check('...and runs once the window passes', M._acc.lastMission !== t0);
}

function testDaily() {
  sec('6. Daily reward: streak, reset, repair');
  const W = makeWorld({ seed: 8 });
  W.record('daily');
  const M = W.Meta, S = W.Sim; M.init();
  let d = M.daily();
  check('claimable on first run, day index 0', d.claimable && d.dayIndex === 0 && d.streak === 0);
  const c0 = S.state.credits;
  let r = M.claimDaily();
  check('day 1 pays at least 1,500 credits', r && r.credits >= 1500 && S.state.credits === c0 + r.credits && r.streak === 1, r);
  check('not claimable again today', !M.daily().claimable && M.claimDaily() === null);
  W.advance(DAY);
  r = M.claimDaily();
  check('next day: streak 2, 3,000+ credits', r && r.streak === 2 && r.credits >= 3000, r);
  W.advance(DAY);
  const am0 = M.am; r = M.claimDaily();
  check('day 3 pays 5 AM', r && r.streak === 3 && r.am === 5 && M.am === am0 + 5, r);
  W.advance(2 * DAY);
  d = M.daily();
  check('a missed day breaks the streak (repairable within 48 h)', d.broken && d.repairable && d.streakIfClaim === 1, d);
  r = M.claimDaily();
  check('claiming after a miss resets to day 1', r && r.streak === 1, r);
  // repair path
  W.advance(DAY); M.claimDaily();
  W.advance(2 * DAY);
  d = M.daily();
  check('broken again', d.broken && d.repairable && M.daily().streak === 2);
  const am1 = M.am;
  const rep = M.repairStreak();
  check('repair costs 5 AM', rep.ok && rep.cost === 5 && M.am === am1 - 5, rep);
  check('after repair the streak is intact', !M.daily().broken && M.daily().streakIfClaim === 3);
  r = M.claimDaily();
  check('claim continues the streak at 3', r && r.streak === 3, r);
  check('repair refused when not broken', !M.repairStreak().ok);
  W.advance(5 * DAY);
  d = M.daily();
  check('repair window closes after 48 h', d.broken && !d.repairable && !M.repairStreak().ok);
  // rewards loop 1..7 and day 7 grants a livery token
  M.profile.daily = { streak: 6, lastClaimAt: W.clock.now - DAY, lastClaimKey: null };
  r = M.claimDaily();
  check('day 7: 25 AM and a livery token', r && r.streak === 7 && r.am === 25 && r.token === 'livery' && M.profile.entitlements.tokens.livery === 1, r);
  W.advance(DAY); r = M.claimDaily();
  check('day 8 loops back to the day-1 reward', r && r.day === 1 && r.credits >= 1500);
  check('daily events fired', W.count('daily') >= 8);
  check('nextUp includes the daily timer at local midnight', M.nextUp().some(x => x.kind === 'daily' && x.endsAt > W.clock.now));
}

// The words the checks expect. Port Solace's are written out here. Run on a world's data (tools/release-gate.mjs and
// validate-content.mjs set SIM_GAME) they are that world's own, and testWords looks at the list itself.
const PS_RANKS = ['Ensign', 'Lieutenant', 'Harbourmaster', 'Commodore', 'Admiral of the Reach'];
const simGame = () => (typeof SIM_GAME === 'string' && SIM_GAME) || '';
const rankTitle = (W, n) => (simGame() ? W.RANKS[n - 1].title : PS_RANKS[n - 1]);
const firstChapter = W => (simGame() ? W.MISSIONS.find(m => m.id === 'c_dock').chapter : 'Commissioning');
function testWords() {
  if (!simGame()) return;
  sec(`7a. The words of ${simGame()}`);
  const W = makeWorld({ seed: 9 }), titles = W.RANKS.map(r => r.title), only = ['Ensign', 'Lieutenant', 'Commodore', 'Admiral of the Reach'];   // a Harbourmaster is at home in Greece and Egypt too
  check('ten rank titles, all there and all different', titles.length === 10 && titles.every(t => typeof t === 'string' && t.trim()) && new Set(titles).size === 10, titles);
  check('no rank keeps a title of Port Solace', !titles.some(t => only.includes(t)), titles);
  check('the first chapter of missions has a name of its own', !!firstChapter(W) && firstChapter(W) !== 'Commissioning', firstChapter(W));
}
function testRanks() {
  sec('7. Ranks: thresholds, AM grants, slots');
  const W = makeWorld({ seed: 9 });
  W.record('rank', 'am');
  const M = W.Meta; M.init();
  check(`rank 1 ${rankTitle(W, 1)} at 0 XP`, M.rank.level === 1 && M.rank.title === rankTitle(W, 1) && M.rank.next === 300);
  const am0 = M.am;
  M._addXP(299, 'test'); check(`299 XP still ${rankTitle(W, 1)}`, M.rank.level === 1);
  M._addXP(1, 'test'); check(`300 XP -> ${rankTitle(W, 2)}, +20 AM`, M.rank.level === 2 && M.am === am0 + 20);
  M._addXP(600, 'test'); check(`900 XP -> ${rankTitle(W, 3)}, +30 AM, Collect All`, M.rank.level === 3 && M.am === am0 + 50 && M.canCollectAll());
  check('three mission slots below Commodore', M.missionSlots() === 3);
  M._addXP(1100, 'test'); check('2,000 XP -> Commodore, fourth mission slot', M.rank.level === 4 && M.missionSlots() === 4);
  M._addXP(2500, 'test'); check(`4,500 XP -> ${rankTitle(W, 5)}`, M.rank.level === 5 && M.rank.title === rankTitle(W, 5), M.rank.title);
  M._addXP(3000, 'test'); check('7,500 XP -> rank 6 (+3,000 per rank)', M.rank.level === 6);
  check('rank events fired for each promotion', W.count('rank') === 5);
  check('rank.pct within 0..1', M.rank.pct >= 0 && M.rank.pct <= 1);
  check('level-ups pay 100 XP', (() => { const x = M.rank.xp; M.onLevelUp(W.Sim.state, 2); return M.rank.xp === x + 100; })());
}

function testSectors() {
  sec('8. Sectors: lock reasons, unlock, AM shortcut, pass, switch preserving both stations');
  const W = makeWorld({ seed: 10 });
  W.record('sector');
  const M = W.Meta, S = W.Sim; M.init();
  let list = M.sectors();
  check('eight sectors, home active', list.length === 8 && list[0].id === 'home' && list[0].status === 'active');
  const sable = list.find(x => x.id === 'sable');
  check('sable locked: needs level 2', sable.status === 'locked' && /level 2/.test(sable.why), sable.why);
  check('sable AM option listed (60 AM, not affordable with 20)', sable.amOption && sable.amOption.am === 60 && !sable.amOption.affordable);
  check('unlock refused while locked', !M.unlockSector('sable').ok);
  S.state.level = 2;
  check('with level 2 the reason becomes credits', /credits/.test(M.sectors().find(x => x.id === 'sable').why));
  M.addCredits(20000, 'test');
  check('sable unlockable now', M.sectors().find(x => x.id === 'sable').status === 'unlockable');
  const w0 = S.state.credits;
  const u = M.unlockSector('sable');
  check('unlock deducts 18,000 and creates the station', u.ok && u.mode === 'credits' && S.state.credits === w0 - 18000 && !!M.profile.sectors.sable && M.profile.unlocked.includes('sable'), u);
  check('sector unlocked event', W.events.some(e => e.evt === 'sector' && e.data.state === 'unlocked' && e.data.id === 'sable'));
  check('kessler needs a chart', /chart/.test(M.sectors().find(x => x.id === 'kessler').why));
  M.profile.expeditions.charts.kessler = 1; M.addCredits(30000, 'test');
  check('kessler unlockable with 1 chart + 30,000', M.sectors().find(x => x.id === 'kessler').status === 'unlockable');
  check('thessaly has no AM shortcut', !M.unlockSector('thessaly', { withAM: true }).ok);
  // switch preserving both
  W.placeNear('dock'); W.placeNear('warehouse'); W.placeNear('solar'); W.placeNear('fuel');
  const homeGrid = JSON.stringify(S.state.grid), homeState = S.state, wallet = S.state.credits;
  const sw = M.switchSector('sable');
  check('switch to sable', sw.ok && S.state.sector === 'sable' && S.state !== homeState);
  check('wallet travels: credits equal in both', S.state.credits === wallet && M.profile.credits === wallet);
  check('sable starts with just the hub and its own name', W.modules() === 0 && W.SECTORS.sable.names.includes(S.state.name));
  check('sable grid 15x9', S.state.grid.length === 9 && S.state.grid[0].length === 15);
  const sd = W.placeNear('dock');
  check('dock in sable has a timer (instant builds spent in home)', M.build(sd.r, sd.c).building);
  const back = M.switchSector('home');
  check('switch back to home', back.ok && S.state === homeState && S.state.sector === 'home');
  check('home grid intact', JSON.stringify(S.state.grid) === homeGrid && W.modules() === 4);
  check('sable kept its dock', M.profile.sectors.sable.grid[sd.r][sd.c].id === 'dock');
  check('summary of sable shows 1 module', M.sectors().find(x => x.id === 'sable').summary.modules === 1);
  check('a dock costs 15% more in the second region', S.costOf('dock', M.profile.sectors.sable) === 920 && S.costOf('dock', homeState) === 800, S.costOf('dock', M.profile.sectors.sable));
  check('wallet after round trip (the dock at the region price)', S.state.credits === wallet - 920 && M.profile.credits === S.state.credits);
  check('inactive sector banks keep filling', (() => { W.advance(6000); W.advance(30 * MIN); return M.bankedTotal(M.profile.sectors.sable) >= 300; })(), M.bankedTotal(M.profile.sectors.sable));
  // AM shortcut on a fresh profile
  const W2 = makeWorld({ seed: 11 }); W2.Meta.init(); W2.Meta.addAM(40, 'test');
  const a = W2.Meta.unlockSector('sable', { withAM: true });
  check('AM shortcut: 60 AM unlocks sable at level 1', a.ok && a.mode === 'am' && W2.Meta.am === 0 && W2.Meta.profile.unlocked.includes('sable'), a);
  // sector pass
  const W3 = makeWorld({ seed: 12 }); W3.Meta.init();
  W3.Meta.grantEntitlement('sector_pass', { grantId: 'g1', mode: 'sandbox', at: 1, sku: 'sector_pass', kind: 'pass', granted: true });
  check('with the pass every sector reads unlockable', W3.Meta.sectors().filter(x => x.status === 'unlockable').length === 7);
  const added = W3.Meta.unlockAllSectors('test');
  check('unlockAllSectors opens the other seven', added.length === 7 && W3.Meta.profile.unlocked.length === 8);
  check('aurelia grid 19x11 and buildMul 1.5', W3.Meta.profile.sectors.aurelia.grid.length === 11 && W3.Meta.profile.sectors.aurelia.grid[0].length === 19 && W3.SECTORS.aurelia.buildMul === 1.5);
  W3.Meta.switchSector('marrow'); W3.Sim.state.level = 2; W3.Meta.profile.stats.instantBuilds = 3;
  const md = W3.placeNear('comms');
  check('far sectors build 1.5x slower (comms 6 min)', W3.Meta.build(md.r, md.c).totalMs === 360000, W3.Meta.build(md.r, md.c).totalMs);
  check('sector bias reaches prices (sable ore x1.4)', (() => { W3.Meta.switchSector('sable'); const s = W3.Sim.state; s.prices.ore = 10; return near(W3.Sim.effPrice('ore'), 14, 1e-9); })());
  check('kessler has no residents', (() => { W3.Meta.switchSector('kessler'); return W3.Sim.bias().residents === 0; })());
}

function testExportImportAndReset() {
  sec('9. Export / import round trip, reset, rename, new station here');
  const W = makeWorld({ seed: 13 });
  const M = W.Meta, S = W.Sim; M.init();
  W.placeNear('dock'); W.placeNear('warehouse'); M.addAM(7, 'test');
  const id = M.profile.playerId, grid = JSON.stringify(S.state.grid), json = M.export();
  check('export is JSON of the profile', typeof json === 'string' && JSON.parse(json).playerId === id);
  M.resetProfile();
  check('reset gives a fresh profile', M.profile.playerId !== id && W.modules() === 0 && M.am === 20);
  const imp = M.import(json);
  check('import restores the profile', imp.ok && M.profile.playerId === id && JSON.stringify(S.state.grid) === grid && M.am === 27, imp);
  check('import rejects garbage', !M.import('{"v":1}').ok && !M.import('nope').ok);
  check('rename station', M.renameStation('  Lantern Reach  ') && S.state.name === 'Lantern Reach');
  const wallet = S.state.credits;
  M.newStationHere();
  check('new station here keeps the wallet and the sector', S.state.sector === 'home' && W.modules() === 0 && S.state.credits === wallet && M.profile.sectors.home === S.state);
}

function testMigration() {
  sec('10. v1 migration preserves the grid; the v1 key becomes .bak');
  const storage = makeStorage();
  // build a v1-shaped save with the current code, then strip the v2 fields
  const W0 = makeWorld({ seed: 14 });
  const v1 = W0.Sim.makeState('home');
  delete v1.sector; delete v1.cells;
  const place = (id, r, c) => { v1.grid[r][c] = { id, built: 3 }; };
  place('dock', 4, 8); place('warehouse', 4, 6); place('solar', 3, 7); place('fuel', 5, 7); place('quarters', 4, 9); place('cantina', 4, 5);
  v1.credits = 4321; v1.day = 41; v1.level = 2; v1.rep = 1.4; v1.stats.shipsServed = 12; v1.name = 'Old Faithful';
  storage.setItem('portsolace-save-v1', JSON.stringify(v1));
  const W = makeWorld({ storage, seed: 15 });
  const r = W.Meta.init();
  const M = W.Meta, S = W.Sim;
  check('migrated on first v2 load', r.resumed && r.migrated && M.profile.migratedFrom === 'v1');
  check('station is sectors.home with the same grid', S.state.sector === 'home' && JSON.stringify(S.state.grid) === JSON.stringify(v1.grid) && S.state.name === 'Old Faithful');
  check('credits became the wallet', M.profile.credits === 4321 && S.state.credits === 4321);
  check('rank xp = served x 5', M.profile.rank.xp === 60);
  check('every occupied cell has meta', W.Sim.cellsOf(S.state).every(({ r, c }) => { const m = S.cellMeta(r, c); return m && m.lvl === 1 && m.bank === 0 && m.readyAt === null; }));
  check('v1 key renamed to .bak', storage.getItem('portsolace-save-v1') === null && !!storage.getItem('portsolace-save-v1.bak'));
  check('v2 profile written', !!storage.getItem('portsolace.profile.v2'));
  check('no instant builds for a migrated station', (() => { const d = W.placeNear('dock'); return d && M.build(d.r, d.c).building; })());
  check('tutorial missions complete from the existing station', M.missions().find(m => m.id === 'c_dock').claimable);
  // a second load does not migrate again
  const W2 = makeWorld({ storage, seed: 16 }); const r2 = W2.Meta.init();
  check('second load resumes the v2 profile', r2.resumed && !r2.migrated && W2.Sim.state.name === 'Old Faithful');
}

function testV1Sim() {
  sec('11. Every v1 Sim method still works; 200 game days without exceptions; events resolve');
  const W = makeWorld({ seed: 17 });
  W.record('built', 'demolished', 'dock', 'depart', 'spawn', 'levelup', 'day', 'change', 'log', 'toast', 'event');
  const M = W.Meta, S = W.Sim; M.init();
  check('newGame(sectorId) sizes the grid from the sector', (() => { M.unlockAllSectors('test'); S.newGame('oros'); return S.state.sector === 'oros' && S.state.grid.length === 11 && S.state.grid[0].length === 17 && M.profile.sectors.oros === S.state; })());
  S.newGame('home');
  check('newGame(home) resets the home station and keeps the profile', S.state.sector === 'home' && M.profile.sectors.home === S.state);
  check('canPlace reasons', S.canPlace('dock', 0, 0).why === 'plot' && S.canPlace('dock', S.state.plot.r0, S.state.plot.c0).why === 'Must touch the station' && S.canPlace('gate', S.state.hub.r, S.state.hub.c + 1).why === 'Needs station level 4' && S.canPlace('dock', S.state.hub.r, S.state.hub.c).why === 'Occupied' && (() => { const c = S.state.credits; S.state.credits = 0; const w = S.canPlace('dock', S.state.hub.r, S.state.hub.c + 1).why; S.state.credits = c; return w === 'Not enough credits'; })());
  for (const id of ['dock', 'warehouse', 'solar', 'fuel', 'quarters', 'cantina']) W.placeNear(id);
  check('six modules placed, built events', W.modules() === 6 && W.count('built') === 6);
  const q = W.cellOf('quarters');
  check('canDemolish / demolish refund', S.canDemolish(q.r, q.c).ok && S.demolish(q.r, q.c) && W.count('demolished') === 1);
  check('hub cannot be demolished', !S.canDemolish(S.state.hub.r, S.state.hub.c).ok);
  W.placeNear('quarters');
  M.profile.stats.instantBuilds = 3;
  for (const k in S.state.cells) { const c = S.state.cells[k]; if (c.readyAt != null) c.readyAt = W.clock.now; }
  M.tick(W.clock.now);
  check('totals', (() => { const T = S.totals(); return T.docks === 2 && T.beds === 26 && T.food === 40 && T.produced === 16 && T.used === 8 && T.efficiency === 1 && T.rate === ['hub', 'dock', 'warehouse', 'solar', 'fuel', 'quarters', 'cantina'].reduce((a, id) => a + W.MODULES[id].rate, 0); })(), S.totals());
  check('amenity score in 0..1', (() => { const a = S.amenity(S.totals()); return a.score >= 0 && a.score <= 1; })());
  check('setPolicy', (() => { S.setPolicy('ore', 'buy', false); return S.state.policy.ore.buy === false; })());
  S.setPolicy('ore', 'buy', true);
  check('effPrice / buyPrice / sellPrice', S.buyPrice('ore') < S.effPrice('ore') && S.sellPrice('ore') > S.effPrice('ore'));
  check('spawnShip / findBerth / routeShip', (() => { const sh = S.spawnShip(); return sh && sh.state === 'approach' && sh.dock && sh.hold >= 1; })());
  check('ship holds are live-scaled (freighter 80 -> 5)', S.holdOf(W.G('SHIP_CLASSES').freighter) === Math.max(1, Math.round(80 * W.ECON.live)));
  check('dumpStock', (() => { S.state.stock.ore = 10; const c = S.state.credits; S.dumpStock('ore'); return S.state.stock.ore === 0 && S.state.credits > c; })());
  check('lend needs a bank', (() => { S.lend('halvorsen', 1000); return !S.state.companies.halvorsen.loan; })());
  // 200 game days live
  let events = 0, ex = null;
  const days0 = S.state.day;
  const onEvent = () => events++;
  S.on('event', onEvent);
  try { W.run(200 * (W.TIMERS.DAY_MS / 1000), 0.1); } catch (e) { ex = e; }
  S.off('event', onEvent);
  check('200 game days ticked without exceptions', !ex && S.state.day - days0 >= 199, ex ? String(ex && ex.stack) : S.state.day - days0);
  check('ships were served and left', S.state.stats.shipsServed > 20 && W.count('dock') > 20 && W.count('depart') > 10, S.state.stats.shipsServed);
  check('day events and level 2 reached', W.count('day') >= 199 && S.state.level >= 2 && W.count('levelup') >= 1, { level: S.state.level, rep: S.state.rep });
  // UX-1219: no world events below level 2 (bar the dispatch the Incoming Transmission mission asks for, sim.js eventPool), then they come
  check('no transmissions below level 2 unless a mission asks', S.state.level >= 2 || events === 0 || !!M.profile.missions.completed.c_serve3, { events, level: S.state.level });
  S.state.level = Math.max(3, S.state.level); S.on('event', onEvent);
  try { W.run(120 * (W.TIMERS.DAY_MS / 1000), 0.1); } catch (e) { ex = e; }
  S.off('event', onEvent);
  check('transmissions arrived and resolved', !ex && events >= 5 && M.profile.stats.transmissions >= 5 && !S.state.pending, events);
  S.hold = true; const held0 = events, nd = S.state.nextEventDay;
  S.on('event', onEvent); try { W.run(30 * (W.TIMERS.DAY_MS / 1000), 0.1); } catch (e) { ex = e; } S.off('event', onEvent); S.hold = false;
  check('no transmissions while the tour holds them (Sim.hold)', !ex && events === held0 && S.state.nextEventDay === nd, events - held0);
  check('credits finite', Number.isFinite(S.state.credits));
  check('Sim.now', near(S.now(), S.state.day + S.state.t, 1e-9));
  check('save/load wrappers', S.save() === true && S.load() === true);
  check('Sim.reset recommissions the active sector', (() => { S.reset(); return S.state.sector === 'home' && W.modules() === 0; })());
  // every exported event name is reachable on the bus
  check('v1 event bus: on/off/emit', (() => { let n = 0; const f = () => n++; S.on('x', f); S.emit('x'); S.off('x', f); S.emit('x'); return n === 1; })());
  check('tick ignores a pending transmission', (() => { S.state.pending = { id: 'flare', choice: false }; const d = S.state.day, t = S.state.t; S.tick(5); const same = S.state.day === d && S.state.t === t; S.resolveEvent(true); return same; })());
  // resolve every event type at least once through the public path
  const EV = W.G('EVENTS');
  let resolved = 0;
  for (const e of EV) { S.state.level = 3; S.state.pending = null; S.state.nextEventDay = 0; S.rollEvent(); S.state.pending = Object.assign(S.state.pending, { id: e.id }); if (e.id === 'boom' || e.id === 'glut') S.state.pending.data.good = 'ore'; if (e.id === 'contract') S.state.pending.data.company = 'kestrel'; S.resolveEvent(true); resolved++; }
  check('every event id resolves', resolved === EV.length && !S.state.pending);
}

function testStore() {
  sec('12. Store grants and catalog');
  const W = makeWorld({ seed: 18 });
  W.record('am', 'change', 'sector');
  const M = W.Meta, S = W.Sim; M.init();
  check('catalog: 9 skus with priceCents, priceLabel, badge and kind', W.STORE_CATALOG.length === 9 && W.STORE_CATALOG.every(i => Number.isInteger(i.priceCents) && typeof i.priceLabel === 'string' && 'badge' in i && i.kind));
  check('am_140 is Popular, am_900 is Best value', W.STORE_CATALOG.find(i => i.sku === 'am_140').badge === 'Popular' && W.STORE_CATALOG.find(i => i.sku === 'am_900').badge === 'Best value');
  const am0 = M.am;
  check('addAM(50, purchase)', M.addAM(50, 'purchase') === am0 + 50 && W.last('am').reason === 'purchase' && W.last('am').total === am0 + 50 && M.profile.stats.amBought === 50);
  const c0 = S.state.credits;
  check('addCredits', M.addCredits(1234, 'purchase') === c0 + 1234 && M.profile.credits === c0 + 1234);
  check('spendAM refuses overdraft', !M.spendAM(10000, 'test') && M.spendAM(5, 'test') && M.am === am0 + 45);
  const v = M.grantValue('credits_s');
  check('credits_s grants max(10,000, 120 min of rate)', v.credits === Math.max(10000, Math.round(M.totalRate() * 120)) && v.credits >= 10000, v);
  check('credits_l floor 40,000', M.grantValue('credits_l').credits >= 40000);
  const payload = { grantId: 'cs_test_1', mode: 'sandbox', at: 123, sku: 'founder', kind: 'cosmetic', granted: true, livery: 'founder', title: 'Founder' };
  check('hasEntitlement false before', !M.hasEntitlement('founder'));
  M.grantEntitlement('founder', payload);
  check('grantEntitlement pushes the payload into history (grantId readable)', M.profile.entitlements.history.some(h => h.grantId === 'cs_test_1' && h.sku === 'founder'));
  check('founder owned, livery and title stored', M.hasEntitlement('founder') && M.profile.entitlements.liveries.includes('founder') && M.profile.entitlements.titles.includes('Founder'));
  M.grantEntitlement('liveries', { grantId: 'cs_test_2', mode: 'sandbox', at: 124, sku: 'liveries', kind: 'cosmetic', granted: true, liveries: ['sable', 'kessler', 'thessaly', 'marrow', 'oros', 'keth'] });
  check('six sector liveries stored', ['sable', 'kessler', 'thessaly', 'marrow', 'oros', 'keth'].every(l => M.profile.entitlements.liveries.includes(l)));
  const a1 = M.am;
  const g = M.grantSku('am_320', { grantId: 'cs_test_3' });
  check('grantSku(am_320) adds 320 AM and records the entitlement', g.am === 320 && M.am === a1 + 320 && M.profile.entitlements.history.some(h => h.grantId === 'cs_test_3'));
  check('grantSku(sector_pass) unlocks everything', (() => { M.grantSku('sector_pass', { grantId: 'cs_test_4' }); return M.profile.unlocked.length === 8 && M.hasEntitlement('sector_pass'); })());
  check('relief convoy: 10 AM for 30 min of rate', (() => { const a = M.am, c = S.state.credits, r = M.reliefConvoy(); return r.ok && r.cost === 10 && M.am === a - 10 && S.state.credits === c + Math.round(M.totalRate() * 30); })());
  check('entitlements survive save/load', (() => { M.save(); const ok = M.load(); return ok && M.hasEntitlement('founder') && M.profile.entitlements.history.length === 4; })());
}

function testConvoyAndMisc() {
  sec('13. Convoy window, collection read model, data integrity');
  const W = makeWorld({ seed: 19 });
  W.record('convoy', 'discover');
  const M = W.Meta, S = W.Sim; M.init();
  check('no convoy in the first week', !M.convoyActive() && M.convoy().startsAt === M.profile.createdAt + 7 * DAY);
  W.advance(7 * DAY + 1000);
  check('convoy opens 7 days after creation (event)', M.convoyActive() && W.count('convoy') === 1 && W.last('convoy').active);
  W.advance(48 * HOUR);
  check('convoy closes after 48 h', !M.convoyActive() && W.count('convoy') === 2);
  check('rift is present but disabled', M.rift().enabled === false);
  const col = M.collection();
  check('collection: 24 ships, 12 species, 16 artifacts, 16 sets', col.ships.length === 24 && col.species.length === 12 && col.artifacts.length === 16 && col.sets.length === 16);
  check('every set item exists', W.COLLECTION.sets.every(s => s.items.every(id => W.COLLECTION[s.kind].some(x => x.id === id))));
  check('all dark at the start', col.ships.every(x => !x.found) && col.species.every(x => !x.found));
  check('serving a Halvorsen hauler logs the livery', (() => { S.state.companies.halvorsen.served = 1; M._onDock({ company: 'halvorsen', cls: 'hauler' }); return M.collection().ships.find(x => x.id === 'halvorsen_hauler').found && W.count('discover') === 1; })());
  check('fifth Halvorsen ship reveals the Varroan Dustkin', (() => { S.state.companies.halvorsen.served = 5; M._onDock({ company: 'halvorsen', cls: 'freighter' }); return M.collection().species.find(x => x.id === 'varroan').found; })());
  check('discoveries pay 15 XP each', M.rank.xp >= 3 * 15);
  check('sectors: 8 with themes, names, unlock defs, expedition defs', Object.keys(W.SECTORS).length === 8 && Object.values(W.SECTORS).every(s => s.theme && s.theme.planet && s.theme.nebula.length >= 3 && s.names.length >= 6 && s.unlock && s.expedition && s.bias && s.grid));
  check('expedition durations follow sector order', Object.values(W.SECTORS).every(s => s.expedition.minutes === W.EXPEDITIONS.minutes[s.index]));
  check('MODULES extended: rate, cap, buildMs, upgrade', W.MODULE_ORDER.every(id => { const d = W.MODULES[id]; return d.rate === Math.round(d.cost / 40) && d.cap === d.rate * 60 && d.buildMs === W.TIMERS.BUILD_MS[d.tier] && d.upgrade; }));
  check('spec examples: warehouse 15, dock 20, cantina 20, market 38, reactor 75, bank 100, gate 300, hub 10', [['warehouse', 15], ['dock', 20], ['cantina', 20], ['market', 38], ['reactor', 75], ['bank', 100], ['gate', 300], ['hub', 10]].every(([id, r]) => W.MODULES[id].rate === r));
  check('ranks: 10 with Harbourmaster at 900 and Commodore at 2,000', W.RANKS.length === 10 && W.RANKS[2].xp === 900 && W.RANKS[3].xp === 2000 && W.RANKS[4].xp === 4500);
  check('daily rewards: 7, day 3/6/7 AM 5/10/25', W.DAILY_REWARDS.length === 7 && W.DAILY_REWARDS[2].amount === 5 && W.DAILY_REWARDS[5].amount === 10 && W.DAILY_REWARDS[6].amount === 25);
  check('data.js untouched globals still exported', ['MODULES', 'GOODS', 'GOOD_IDS', 'PLANETS', 'COMPANIES', 'SHIP_CLASSES', 'EVENTS', 'TIER_NAMES', 'STATION_NAMES', 'GRID_COLS', 'GRID_ROWS', 'pick', 'rnd', 'irnd', 'fmt', 'SAVE_KEY'].every(n => W.G(`typeof ${n}`) !== 'undefined'));
  check('Meta public API present', ['init', 'tick', 'save', 'load', 'export', 'import', 'collect', 'collectAll', 'skipBuild', 'upgradeModule', 'launchExpedition', 'claimExpedition', 'skipExpedition', 'claimMission', 'claimDaily', 'repairStreak', 'unlockSector', 'switchSector', 'spendAM', 'renameStation', 'newStationHere', 'resetProfile', 'hopper', 'build', 'upgrade', 'sectors', 'expeditions', 'missions', 'daily', 'collection', 'nextUp', 'addAM', 'addCredits', 'unlockAllSectors', 'grantEntitlement', 'hasEntitlement', 'totalRate', 'plot', 'expandPlot', 'skipPlot', 'achievements', 'claimAchievement', 'achievementBadge', 'lifetimeStats'].every(n => typeof M[n] === 'function') && typeof M.am === 'number' && typeof M.rank === 'object');
}

function testShippedPreset() {
  sec('14. Shipped pacing preset: the file default is patient (A1.1)');
  const W = makeWorld({ tuning: FILE_DEFAULT, seed: 21 });
  const P = W.PACING_PRESETS.patient;
  check("data2.js ships with PACING_PRESET = 'patient'", W.PACING_PRESET === 'patient', W.PACING_PRESET);
  check("'slow' and 'spec' stay selectable", makeWorld({ tuning: { preset: 'slow' }, seed: 22 }).MODULES.dock.rate === 7 && makeWorld({ tuning: SPEC, seed: 23 }).MODULES.dock.rate === 20);
  check('build times 90 s / 12 min / 60 min / 4 h', W.TIMERS.BUILD_MS[1] === 90e3 && W.TIMERS.BUILD_MS[2] === 720e3 && W.TIMERS.BUILD_MS[3] === 3600e3 && W.TIMERS.BUILD_MS[4] === 14400e3 && W.MODULES.gate.buildMs === 14400e3);
  check('upgrades: level 2 = 2x, level 3 = 5x the build time', JSON.stringify(W.TIMERS.UPGRADE_TIME_MUL) === JSON.stringify([2, 5]));
  check('rate = cost/150: dock 5, warehouse 4, reactor 20, gate 80, hub 3', W.MODULES.dock.rate === 5 && W.MODULES.warehouse.rate === 4 && W.MODULES.reactor.rate === 20 && W.MODULES.gate.rate === 80 && W.MODULES.hub.rate === 3);
  check('caps 180/240/360 minutes of rate (dock cap 900)', JSON.stringify(W.TIMERS.CAP_MINUTES) === JSON.stringify([180, 240, 360]) && W.MODULES.dock.cap === 900);
  check('offline accrual cap 24 h', W.TIMERS.OFFLINE_BANK_CAP_MS === 24 * HOUR);
  check('expeditions 30 min .. 24 h by sector, costs unchanged', JSON.stringify(W.EXPEDITIONS.minutes) === JSON.stringify([30, 60, 120, 240, 360, 480, 720, 1440]) && W.SECTORS.aurelia.expedition.minutes === 1440 && W.Meta.expeditionCost(W.SECTORS.aurelia) === 1800);
  check('DAY_MS 48,000, shipSpeed 40, speeds 0 | 1, live 0.06', W.TIMERS.DAY_MS === 48000 && W.ECON.shipSpeed === 40 && JSON.stringify(W.TIMERS.SPEEDS) === JSON.stringify([0, 1]) && W.ECON.live === 0.06);
  check('sector costs come from the preset', Object.keys(P.sectorCosts).every(id => W.SECTORS[id].unlock.credits === P.sectorCosts[id]) && W.SECTORS.home.unlock.credits === 0);
  check('skip formula unchanged: a 4 h build costs 30 AM', W.Meta.skipCost(4 * HOUR) === 30 && W.TIMERS.SKIP_MINUTES_PER_AM === 8);
  // the shipped numbers flow through the live game
  const M = W.Meta, S = W.Sim; M.init();
  S.state.speed = 4; S.tick(0.1);
  check('Sim.tick clamps speed to 0 or 1 (2x / 4x gone)', S.state.speed === 1 && (() => { S.state.speed = 0; S.tick(0.1); return S.state.speed === 0; })());
  S.state.speed = 1;
  const d = W.placeNear('dock'); W.placeNear('warehouse'); W.placeNear('solar');
  check('first three builds still instant', !M.build(d.r, d.c).building);
  const f = W.placeNear('fuel');
  check('fourth tier-1 build takes 90 s and costs 1 AM to skip', M.build(f.r, f.c).totalMs === 90000 && M.build(f.r, f.c).skipAM === 1);
  const u = M.upgrade(d.r, d.c);
  check('dock to level 2 takes 3 min, to level 3 7.5 min (2x / 5x of 90 s)', u.next.ms === 180000 && (() => { const k = d.r + ',' + d.c; S.state.cells[k].lvl = 2; const u3 = M.upgrade(d.r, d.c); S.state.cells[k].lvl = 1; return u3.next.ms === 450000; })(), u.next.ms);
  check('a tier-3 module at level 3 is a five-hour project; the Jump Gate twenty hours', M.upgradeMs(W.MODULES.bank, 2) === 5 * HOUR && M.upgradeMs(W.MODULES.gate, 2) === 20 * HOUR);
  W.advance(5 * HOUR);
  check('dock bank caps at 900 (180 min of 5)', M.hopper(d.r, d.c).bank === 900);
  M.save(); const c0 = W.clock.now; W.clock.now += 30 * HOUR;
  const W2 = makeWorld({ storage: W.storage, clock: W.clock, tuning: FILE_DEFAULT, seed: 24 }); W2.Meta.init();
  check('offline: hub bank after 30 h away is the 24 h-capped rate (hub 3/min -> cap 540)', W2.Meta.hopper(S.state.hub.r, S.state.hub.c).bank === 540, W2.Meta.hopper(S.state.hub.r, S.state.hub.c).bank);
  W.clock.now = c0;
}

function testPlots() {
  sec('15. Plot expansion (A1.2): rings, costs, timers, skip, migration, canPlace outside the plot');
  const W = makeWorld({ seed: 25 });
  const dims = b => (b.c1 - b.c0 + 1) + 'x' + (b.r1 - b.r0 + 1);
  const seq = (rows, cols) => W.plotRings(rows, cols, { r: Math.floor(rows / 2), c: Math.floor(cols / 2) }).map(dims);
  check('home 15x9: 7x5 -> 9x7 -> 11x7 -> 13x9 -> 15x9', JSON.stringify(seq(9, 15)) === JSON.stringify(['7x5', '9x7', '11x7', '13x9', '15x9']), seq(9, 15));
  for (const [rows, cols] of [[9, 17], [11, 15], [11, 17], [11, 19]]) {
    const q = seq(rows, cols);
    check(cols + 'x' + rows + ': starts 7x5, ends at the full grid, grows monotonically (' + q.join(' -> ') + ')', q[0] === '7x5' && q[q.length - 1] === cols + 'x' + rows && q.every((d, i) => i === 0 || (+d.split('x')[0] >= +q[i - 1].split('x')[0] && +d.split('x')[1] >= +q[i - 1].split('x')[1])));
  }
  check('ring costs 4,000 x 2.2^(k-1): 4,000 / 8,800 / 19,360 / 42,592', W.plotCost(1) === 4000 && W.plotCost(2) === 8800 && W.plotCost(3) === 19360 && W.plotCost(4) === 42592);
  check('ring times 15 min x 1.9^(k-1); far sectors x1.5', W.plotMs(1) === 15 * MIN && W.plotMs(2) === Math.round(28.5 * MIN) && W.plotMs(1, 1.5) === Math.round(22.5 * MIN));
  W.record('plot');
  const M = W.Meta, S = W.Sim; M.init();
  const hub = S.state.hub;
  check('a new station starts at ring 0, 7x5 around the hub', S.state.plot.ring === 0 && S.state.plot.r0 === hub.r - 2 && S.state.plot.r1 === hub.r + 2 && S.state.plot.c0 === hub.c - 3 && S.state.plot.c1 === hub.c + 3 && !S.state.plot.clearing);
  let info = M.plot();
  check('Meta.plot(): 35 cells, 5 rings, next ring 1 costs 4,000 for 28 cells in 15 min', info.cells === 35 && info.rings === 5 && info.next && info.next.ring === 1 && info.next.cost === 4000 && info.next.cells === 28 && info.next.ms === 15 * MIN && info.next.affordable && info.clearing === null, info);
  check('Sim.inPlot', S.inPlot(hub.r, hub.c + 3) && !S.inPlot(hub.r, hub.c + 4) && !S.inPlot(0, 0));
  check("canPlace outside the plot -> why 'plot' and place refuses", S.canPlace('dock', hub.r, hub.c + 4).why === 'plot' && !S.place('dock', hub.r, hub.c + 4) && !S.state.grid[hub.r][hub.c + 4]);
  // the tutorial inside 7x5: three instant builds, a dock on the plot edge still has an open side (ships berth from unclaimed space)
  check('dock on the plot edge is usable (open side toward unclaimed space)', S.place('dock', hub.r, hub.c + 1) && S.place('dock', hub.r, hub.c + 2) && S.place('dock', hub.r, hub.c + 3) && S.dockUsable(hub.r, hub.c + 3) && S.findBerth() !== null);
  check('31 free cells left in the start plot: enough for the tutorial and the first chapters', (() => { let n = 0; for (let r = S.state.plot.r0; r <= S.state.plot.r1; r++) for (let c = S.state.plot.c0; c <= S.state.plot.c1; c++) if (!S.state.grid[r][c]) n++; return n === 31; })());
  // expand
  M.addCredits(100000, 'test');
  const wallet = S.state.credits;
  const e = M.expandPlot();
  check('expandPlot deducts 4,000 and starts a 15 min clearing', e.ok && e.cost === 4000 && S.state.credits === wallet - 4000 && near(e.endsAt - W.clock.now, 15 * MIN, 1), e);
  check("plot event 'start' with ring and bounds", W.last('plot') && W.last('plot').state === 'start' && W.last('plot').ring === 1 && W.last('plot').bounds.c1 - W.last('plot').bounds.c0 + 1 === 9);
  info = M.plot();
  check('Meta.plot() while clearing: clearing block, no next', info.clearing && info.clearing.ring === 1 && near(info.clearing.remainingMs, 15 * MIN, 1) && info.clearing.totalMs === 15 * MIN && info.clearing.skipAM === 2 && info.next === null);
  check('a second expandPlot is refused while clearing', !M.expandPlot().ok);
  check("nextUp lists the clearing (kind 'plot')", M.nextUp().some(x => x.kind === 'plot' && x.endsAt === info.clearing.endsAt));
  check('still outside the plot until the timer passes', S.canPlace('dock', hub.r, hub.c + 4).why === 'plot');
  W.advance(15 * MIN);
  check("ring 1 cleared on time: 9x7, event 'done'", S.state.plot.ring === 1 && dims(S.state.plot) === '9x7' && !S.state.plot.clearing && W.last('plot').state === 'done' && W.last('plot').ring === 1);
  check('the new cells accept modules', S.canPlace('dock', hub.r, hub.c + 4).ok && S.place('warehouse', hub.r, hub.c + 4));
  // skip
  const e2 = M.expandPlot();
  check('ring 2 costs 8,800 and takes 28.5 min', e2.ok && e2.cost === 8800 && near(e2.endsAt - W.clock.now, 28.5 * MIN, 1));
  const am0 = M.am;
  const sk = M.skipPlot();
  check('skipPlot costs ceil(28.5/8) = 4 AM and clears at once', sk.ok && sk.cost === 4 && M.am === am0 - 4 && S.state.plot.ring === 2 && dims(S.state.plot) === '11x7' && W.last('plot').state === 'skip');
  check('skip refused with nothing clearing', !M.skipPlot().ok);
  check('plotRings stat counts rings across the profile', M.profile.stats.plotRings === 2);
  // clear the rest and run out of rings
  while (M.plot().next) { M.expandPlot(); W.advance(M.plot().clearing.totalMs); }
  check('after the last ring the plot is the full grid and next is null', S.state.plot.ring === 4 && dims(S.state.plot) === '15x9' && M.plot().next === null && !M.expandPlot().ok);
  // migration: a station saved without a plot gets the smallest ring holding every module
  const v1 = S.makeState('home'); delete v1.plot;
  v1.grid[v1.hub.r][v1.hub.c + 5] = { id: 'dock', built: 2 };          // two cells beyond the 7x5 edge -> ring 2 (11x7)
  const mig = S.sanitize(v1);
  check('migration ring = smallest ring containing every module (11x7 -> ring 2)', mig.plot.ring === 2 && dims(mig.plot) === '11x7');
  const v0 = S.makeState('home'); delete v0.plot; v0.grid[v0.hub.r][v0.hub.c + 1] = { id: 'dock', built: 2 };
  check('a compact station migrates to ring 0', S.sanitize(v0).plot.ring === 0);
  // far sectors: timers x1.5; inactive sectors settle their clearing in tick
  M.unlockAllSectors('test'); M.switchSector('marrow');
  check('marrow ring 1 takes 22.5 min', M.plot().next.ms === Math.round(22.5 * MIN));
  M.addCredits(10000, 'test'); M.expandPlot(); M.switchSector('home');
  W.advance(6000); W.advance(23 * MIN);
  check('an inactive sector finishes its clearing while you are elsewhere', M.profile.sectors.marrow.plot.ring === 1 && !M.profile.sectors.marrow.plot.clearing);
  // missions
  const W2 = makeWorld({ seed: 26 }); W2.Meta.init(); W2.Meta.addCredits(5000, 'test');
  for (const id of ['c_dock', 'c_warehouse', 'c_solar', 'c_collect', 'c_serve3', 'c_transmission']) { W2.Meta.profile.missions.completed[id] = 1; W2.Meta.profile.missions.claimed[id] = 1; }
  W2.Meta.evalMissions(W2.clock.now, true);
  check(`Clear Your First Ring is the next ${firstChapter(W2)} mission`, W2.Meta.missions().find(m => m.id === 'c_plot1').active);
  W2.Meta.expandPlot(); W2.advance(15 * MIN); W2.advance(300);
  check('...and completes when ring 1 is cleared (+5 AM on claim)', W2.Meta.missions().find(m => m.id === 'c_plot1').claimable && W2.Meta.claimMission('c_plot1').am === 5);
  check('Room to Grow tracks ring 4 in Town', W2.MISSIONS.find(m => m.id === 'w_plot4').goal === 4 && W2.MISSIONS.find(m => m.id === 'w_plot4').chapter === 'Town');
  // offline: a clearing that ended while away is settled on load and counted
  W2.Meta.addCredits(10000, 'test'); W2.Meta.expandPlot(); W2.Meta.save(); W2.clock.now += 2 * HOUR;
  const W3 = makeWorld({ storage: W2.storage, clock: W2.clock, seed: 27 }); W3.record('offline'); W3.Meta.init();
  check('offline: the ring finished while away', W3.Sim.state.plot.ring === 2 && W3.last('offline').summary.plots === 1);
}

function testAchievements() {
  sec('16. Achievements (A1.3): 24 x 3 tiers, progression, claim once, badge');
  const W = makeWorld({ seed: 28 });
  W.record('achievement', 'am');
  const A = W.ACHIEVEMENTS;
  check('24 achievements, three tiers each, ascending goals', A.length === 24 && A.every(a => a.tiers.length === 3 && a.tiers[0].goal < a.tiers[1].goal && a.tiers[1].goal < a.tiers[2].goal && a.id && a.title && a.desc && a.icon && a.fam && a.stat));
  check('tiers pay 5 / 15 / 40 AM, gold 60 on the hardest', A.every(a => a.tiers[0].am === 5 && a.tiers[1].am === 15 && (a.tiers[2].am === 40 || a.tiers[2].am === 60)) && A.filter(a => a.tiers[2].am === 60).length >= 6);
  check('the named ones from the addendum exist with their goals', [['harbourmaster', 50, 500, 5000], ['banker', 50000, 1000000, 20000000], ['architect', 10, 100, 500], ['foreman', 5, 50, 200], ['surveyor', 3, 25, 150], ['cartographer', 3, 12, 24], ['collector', 10, 30, 52], ['pioneer', 2, 5, 8], ['landholder', 2, 10, 30], ['regular', 7, 30, 100], ['patron', 50, 500, 5000], ['town_planner', 20, 60, 150]].every(([id, ...g]) => { const a = A.find(x => x.id === id); return a && a.tiers.map(t => t.goal).join() === g.join(); }));
  check('one per station tier and the rank milestones', ['way_station', 'trading_hub', 'town_in_space', 'galactic_hub', 'officer', 'flag_officer', 'legend'].every(id => A.some(a => a.id === id)));
  const M = W.Meta, S = W.Sim; M.init();
  check('every stat key resolves in Meta.lifetimeStats()', (() => { const L = M.lifetimeStats(); return A.every(a => typeof L[a.stat] === 'number'); })(), Object.keys(M.lifetimeStats()));
  check('fresh profile: nothing claimable, badge 0, all tier 0', M.achievements().every(a => !a.claimable && a.tier === 0 && !a.done) && M.achievementBadge() === 0);
  const row = id => M.achievements().find(a => a.id === id);
  check('progress and goal point at the next tier', row('harbourmaster').goal === 50 && row('harbourmaster').nextAM === 5 && row('harbourmaster').progress === 0);
  M.profile.stats.servedTotal = 50; M.evalMissions(W.clock.now, true);
  check("tier 1 reached: event 'complete', claimable, badge 1", W.events.some(e => e.evt === 'achievement' && e.data.id === 'harbourmaster' && e.data.tier === 1 && e.data.state === 'complete') && row('harbourmaster').claimable && M.achievementBadge() === 1);
  const am0 = M.am;
  let c = M.claimAchievement('harbourmaster');
  check('claim pays 5 AM for bronze', c && c.am === 5 && c.tier === 1 && M.am === am0 + 5 && W.events.some(e => e.evt === 'achievement' && e.data.state === 'claimed' && e.data.tier === 1));
  check('claim once: a second claim returns null, badge 0', M.claimAchievement('harbourmaster') === null && M.achievementBadge() === 0 && row('harbourmaster').tier === 1 && row('harbourmaster').goal === 500);
  M.profile.stats.servedTotal = 5000; M.evalMissions(W.clock.now, true);
  check('jumping two tiers completes both; claims go one tier at a time', row('harbourmaster').reached === 3 && row('harbourmaster').claimable && M.claimAchievement('harbourmaster').am === 15 && M.claimAchievement('harbourmaster').am === 60 && M.claimAchievement('harbourmaster') === null);
  check('done after gold', row('harbourmaster').done && row('harbourmaster').tier === 3 && row('harbourmaster').nextAM === 0);
  check('unknown id -> null', M.claimAchievement('nope') === null);
  // derived stats
  M.profile.sectors.home.level = 3; M.unlockAllSectors('test'); M.profile.sectors.sable.level = 2;
  M.profile.rank.xp = 2000; M.profile.rank.level = 4;
  M.profile.expeditions.charts = { sable: 2, oros: 1 };
  M.profile.collection.found = { a: { count: 1 }, b: { count: 1 } };
  M.evalMissions(W.clock.now, true);
  const L = M.lifetimeStats();
  check('derived: sectorsAtL2 2, sectorsAtL3 1, rankLevel 4, chartsTotal 3, registryFound 2, sectorsUnlocked 7', L.sectorsAtL2 === 2 && L.sectorsAtL3 === 1 && L.rankLevel === 4 && L.chartsTotal === 3 && L.registryFound === 2 && M.profile.stats.sectorsUnlocked === 7);
  check('Way Station Keeper bronze, Trading Hub Director bronze, Commissioned Officer gold (rank 4), Pioneer gold (8 sectors)', row('way_station').reached === 1 && row('trading_hub').reached === 1 && row('officer').reached === 3 && row('pioneer').reached === 3);
  check('residents peak tracked by tick', (() => { S.state.residents = 25; M.tick(W.clock.now + 1); return M.profile.stats.residentsPeak === 25 && M.lifetimeStats().residentsPeak === 25; })());
  check('Aurelian liners counted on dock', (() => { S.state.companies.aurelian.served = 1; M._onDock({ company: 'aurelian', cls: 'liner' }); return M.profile.stats.aurelianServed === 1; })());
  // migration defaults: an older profile without the new fields
  M.save(); const raw = JSON.parse(W.storage.getItem('portsolace.profile.v2')); delete raw.stats.residentsPeak; delete raw.stats.aurelianServed; delete raw.stats.plotRings;
  const noAch = JSON.parse(JSON.stringify(raw)); delete noAch.achievements;
  W.storage.setItem('portsolace.profile.v2', JSON.stringify(raw));
  const W2 = makeWorld({ storage: W.storage, clock: W.clock, seed: 29 }); W2.Meta.init();
  check('older profiles get the new stats with defaults; claims survive save/load', W2.Meta.profile.stats.residentsPeak === 0 && W2.Meta.profile.stats.plotRings === 0 && W2.Meta.profile.achievements.claimed.harbourmaster === 3 && W2.Meta.achievements().length === 24);
  W.storage.setItem('portsolace.profile.v2', JSON.stringify(noAch));
  const W3 = makeWorld({ storage: W.storage, clock: W.clock, seed: 30 }); W3.Meta.init();
  check('a profile without the achievements block gets it and re-derives reached tiers from its stats', !!W3.Meta.profile.achievements && W3.Meta.achievements().find(a => a.id === 'harbourmaster').reached === 3 && W3.Meta.achievementBadge() >= 1);
}

// ============================================================ economy table
function economyTable() {
  sec('Economy table, shipped preset (per module; rate in credits per real minute; payback = cost / level-1 rate)');
  const W = makeWorld({ tuning: FILE_DEFAULT, seed: 20 });
  console.log(`  PACING_PRESET = '${W.PACING_PRESET}'  rate = cost/${W.ECON.rateDivisor}, caps ${W.TIMERS.CAP_MINUTES.join('/')} min`);
  const rows = [['module', 'tier', 'cost', 'rate L1/L2/L3', 'cap L1/L2/L3', 'build', 'upgrade L2/L3', 'payback']];
  const fmtMs = ms => ms >= 3600e3 ? `${ms / 3600e3} h` : ms >= 60e3 ? `${ms / 60e3} min` : `${ms / 1000} s`;
  for (const id of ['hub', ...W.MODULE_ORDER]) {
    const d = W.MODULES[id], r = d.rate, R = W.TIMERS.RATE_MUL, C = W.TIMERS.CAP_MINUTES;
    rows.push([d.name, String(d.tier), String(d.cost), `${r}/${+(r * R[1]).toFixed(1)}/${+(r * R[2]).toFixed(1)}`, `${r * C[0]}/${Math.round(r * R[1] * C[1])}/${Math.round(r * R[2] * C[2])}`,
      d.buildMs ? fmtMs(d.buildMs) : '-', d.upgrade ? `${d.cost * 2}/${d.cost * 5}` : '-', r ? `${Math.round(d.cost / r)} min` : '-']);
  }
  const widths = rows[0].map((_, i) => Math.max(...rows.map(r => r[i].length)));
  for (const r of rows) console.log('  ' + r.map((c, i) => c.padEnd(widths[i])).join('  '));
  console.log(`\n  live economy: ECON.live = ${W.ECON.live}, TIMERS.DAY_MS = ${W.TIMERS.DAY_MS} (one game day = ${W.TIMERS.DAY_MS / 1000} s at speed 1), ship speed ${W.ECON.shipSpeed} cells/day, speeds ${W.TIMERS.SPEEDS.join('/')}`);
  console.log(`  upgrades: level 2 = ${W.TIMERS.UPGRADE_TIME_MUL[0]}x build time, level 3 = ${W.TIMERS.UPGRADE_TIME_MUL[1]}x; offline bank cap ${W.TIMERS.OFFLINE_BANK_CAP_MS / 3600e3} h`);
  console.log('  plot rings (home 15x9): ' + W.plotRings(9, 15, { r: 4, c: 7 }).map((b, k) => `ring ${k} ${b.c1 - b.c0 + 1}x${b.r1 - b.r0 + 1}${k ? ` ${W.plotCost(k).toLocaleString('en-US')} cr / ${Math.round(W.plotMs(k) / 60e3)} min` : ''}`).join('; '));
  console.log('  sector unlocks: ' + Object.values(W.SECTORS).map(s => `${s.id} L${s.unlock.level} ${s.unlock.credits.toLocaleString('en-US')}${s.unlock.charts ? ` +${s.unlock.charts} chart` : ''}${s.unlock.am ? ` | ${s.unlock.am} AM` : ''}${s.unlock.pass ? ' | pass' : ''}`).join('; '));
  console.log('  expeditions: ' + Object.values(W.SECTORS).map(s => `${s.id} ${s.expedition.minutes} min / ${W.Meta.expeditionCost(s)} cr`).join('; '));
}

// ------------------------------------------------------------ js/liveops.js: themed days, weekly events, the season track (LIVEOPS-1215.md)
// All UTC: the instants below are UTC, and one check runs the calendar in other time zones in child processes.
const LIVEOPS_SRC = { f: 'liveops.js', code: fs.readFileSync(path.join(ROOT, 'liveops.js'), 'utf8') };
const MON = Date.UTC(2026, 11, 14, 12, 0, 0);               // Monday 14 December 2026, 12:00 UTC (a weekly-specials week)
// The theme packs (packs-data.js, packs.js), loaded as the game loads them since Port Solace has packs; noPacks: a game without
const PACKS_SRC = ['packs-data.js', 'packs.js'].map(f => ({ f, code: fs.readFileSync(path.join(ROOT, f), 'utf8') }));
function liveWorld(o = {}) {
  const W = makeWorld(Object.assign({}, o, { seed: 77, start: o.start || MON, extra: (o.noPacks ? [] : PACKS_SRC).concat([LIVEOPS_SRC], o.extra || []) }));
  const M = W.Meta; M.init();
  W.L = W.G('LiveOps');
  if (o.rank !== 1) { M.profile.rank.xp = 300; M.profile.rank.level = 2; }
  W.tickL = () => { W.L._reset(); W.L.tick(W.clock.now); };
  W.tickL();
  return W;
}
function testLiveOpsCalendar() {
  sec('LiveOps 1. The calendar: UTC day, week and month keys, rollovers and time zones');
  const W = liveWorld(), L = W.L;
  const k = t => L.keys(t);
  check('Monday 12:00 UTC: day, week (its Monday) and month', k(MON).day === '2026-12-14' && k(MON).week === '2026-12-14' && k(MON).month === '2026-12' && k(MON).weekday === 0, k(MON));
  check('Sunday 23:59:59 UTC is still the same week', k(Date.UTC(2026, 11, 20, 23, 59, 59)).week === '2026-12-14' && k(Date.UTC(2026, 11, 20, 23, 59, 59)).weekday === 6);
  check('Monday 00:00 UTC begins the next week', k(Date.UTC(2026, 11, 21, 0, 0, 0)).week === '2026-12-21' && k(Date.UTC(2026, 11, 21)).weekNo === k(MON).weekNo + 1);
  check('the week key is the weekly specials\' week (a Monday)', new Date(Date.parse(k(Date.UTC(2027, 0, 1, 5)).week + 'T00:00:00Z')).getUTCDay() === 1 && k(Date.UTC(2027, 0, 1, 5)).week === '2026-12-28');
  check('a week that spans two months keeps one key', k(Date.UTC(2026, 11, 31, 22)).week === k(Date.UTC(2027, 0, 3, 1)).week);
  check('month rollover at 1 January 00:00 UTC', k(Date.UTC(2026, 11, 31, 23, 59, 59)).month === '2026-12' && k(Date.UTC(2027, 0, 1)).month === '2027-01' && k(Date.UTC(2026, 11, 31, 23)).monthEnd === Date.UTC(2027, 0, 1));
  check('February in a leap year ends on the 29th', k(Date.UTC(2028, 1, 29, 23)).month === '2028-02' && k(Date.UTC(2028, 1, 29, 23)).monthEnd === Date.UTC(2028, 2, 1));
  check('week numbers are consecutive across a year end', k(Date.UTC(2027, 0, 4)).weekNo - k(Date.UTC(2026, 11, 28)).weekNo === 1);
  // the same instants in other time zones (child processes, so TZ takes hold before any Date is made)
  const { execFileSync } = require('child_process');
  const probe = `const vm=require('vm'),fs=require('fs');const c=vm.createContext({console});vm.runInContext(fs.readFileSync(${JSON.stringify(path.join(ROOT, 'liveops.js'))},'utf8')+';this.L=LiveOps;',c);` +
    `const ts=[${[MON, Date.UTC(2026, 11, 20, 23, 30), Date.UTC(2026, 11, 21, 0, 30), Date.UTC(2026, 11, 31, 23, 30), Date.UTC(2027, 0, 1, 0, 30)].join(',')}];` +
    `process.stdout.write(JSON.stringify([new Date(2026,0,1).getTimezoneOffset(),ts.map(t=>{const k=c.L.keys(t);return [k.day,k.week,k.month,k.weekday,k.weekNo,c.L.themeFor(t)];})]));`;
  const runIn = tz => { try { return JSON.parse(execFileSync(process.execPath, ['-e', probe], { env: Object.assign({}, process.env, { TZ: tz }), encoding: 'utf8' })); } catch (e) { return null; } };
  const zones = ['UTC', 'Pacific/Kiritimati', 'America/Los_Angeles', 'Asia/Kolkata', 'Pacific/Pago_Pago'];
  const outs = zones.map(runIn);
  check('the child processes ran in different time zones', outs.every(Boolean) && new Set(outs.map(o => o[0])).size >= 3, outs.map(o => o && o[0]));
  check('every time zone gives the same day, week, month, weekday, week number and theme', outs.every(o => o && JSON.stringify(o[1]) === JSON.stringify(outs[0][1])), outs.map(o => o && o[1][2]));
}
function testLiveOpsDays() {
  sec('LiveOps 2. Themed days: unlock, themes, tasks, the bonus, claims and the chest');
  const W0 = liveWorld({ rank: 1 });
  check('locked before rank 2: no periods, nothing claimable', !W0.L.unlocked() && !W0.Meta.profile.liveops.day && W0.L.claimable() === 0 && W0.L.today() === null);
  W0.Meta.profile.rank.level = 2; W0.tickL();
  check('rank 2 opens the calendar on the next tick', W0.L.unlocked() && !!W0.L.today() && !!W0.L.week() && !!W0.L.season());

  const W = liveWorld(), L = W.L, M = W.Meta, p = M.profile;
  let t = L.today();
  check('Monday is Build day with three tasks', t.theme === 'build' && t.tasks.length === 3 && t.tasks.every(x => x.progress === 0 && x.goal >= 1), t);
  check('the plan: Tuesday Trade, Wednesday Expedition, Saturday Festival, Sunday Harvest', ['trade', 'expedition', null, null, 'festival', 'harvest'].every((id, i) => !id || L.themeFor(MON + (i + 1) * DAY) === id));
  check('Thursday without battles falls back to Trade day; Friday without colonies to Build day', L.themeFor(MON + 3 * DAY) === 'trade' && L.themeFor(MON + 4 * DAY) === 'build');
  // progress from the lifetime counters
  p.stats.servedTotal += 40; p.stats.buildsDone += 3; p.stats.upgrades += 1; p.stats.collectedCredits += 1e7;
  W.clock.now += 5000; W.tickL(); t = L.today();
  check('progress is counted from the lifetime counters', t.tasks.every(x => x.done && !x.claimed) && L.claimable() === 3, t.tasks);
  check('the Build day bonus paid 3 minutes of income for each of the 3 builds', t.tips === 3 && p.liveops.day.paid.min === 9, { tips: t.tips, paid: p.liveops.day.paid });
  const cr0 = W.Sim.state.credits, pts0 = p.liveops.month.pts, ev0 = p.liveops.week.prog;
  const g = L.claimTask(0);
  check('a claimed task pays 10 minutes of income and 10 season points', g && g.credits === L.money(10) && W.Sim.state.credits === cr0 + g.credits && p.liveops.month.pts === pts0 + 10, { g, pts: p.liveops.month.pts - pts0 });
  check('...and moves the weekly event by 5', p.liveops.week.prog === ev0 + 5 && p.liveops.week.extra === 5);
  check('a task claims once', L.claimTask(0) === null);
  check('the chest waits for all three', L.claimChest() === null);
  L.claimTask(1); L.claimTask(2);
  const am0 = M.am, ch = L.claimChest();
  check('all three claimed: the chest pays 1 Antimatter and a goods crate', ch && ch.am === 1 && M.am === am0 + 1 && ch.goods === 6 && L.today().chest.claimed, ch);
  check('nothing left to claim today', L.today().tasks.every(x => x.claimed) && L.today().chest.claimed && !L.today().chest.ready);
  // the bonus is capped at 10 a day
  p.stats.buildsDone += 25; W.clock.now += 5000; W.tickL();
  check('the Build day bonus stops at 10 builds', L.today().tips === 10 && p.liveops.day.paid.min === 30 + 30, { tips: L.today().tips, paid: p.liveops.day.paid });
  check('season points from builds stop at 20 a day', p.liveops.day.act.build === 20, p.liveops.day.act);

  // Festival pays double; the theme a day begins with stays all day
  const WF = liveWorld({ start: MON + 5 * DAY });
  check('Saturday is Festival day: tasks show double income', WF.L.today().theme === 'festival' && WF.L.today().tasks[0].reward.min === 20);
  WF.Meta.profile.stats.servedTotal += 100; WF.clock.now += 5000; WF.tickL();
  const gf = WF.L.claimTask(0);
  check('a Festival task pays 20 minutes of income', gf && gf.credits === WF.L.money(20), gf);

  // colonies: the theme and the week switch on only with the feature (release 1215: the stubs carry the no-op hooks meta.js now calls)
  const stub = { f: 'colonies-stub.js', code: "var Colonies = { on: true, fixup() {}, tick() {}, rateBonus() { return 1; }, busySlots() { return 0; }, badge() { return 0; }, timers() { return []; }, unlocked() { return true; }, liveStats() { return { founded: 1, supplied: this.s || 0, collects: this.c || 0 }; } };" };
  const WC = liveWorld({ start: MON + 4 * DAY, extra: [stub] });
  check('with colonies open, Friday is Colony day', WC.L.coloniesOpen() && WC.L.today().theme === 'colony', WC.L.today() && WC.L.today().theme);
  WC.G('Colonies').c = 2; WC.G('Colonies').s = 1; WC.clock.now += 5000; WC.tickL();
  check('colony tasks count Colonies.liveStats()', WC.L.today().tasks[0].done && WC.L.today().tasks[1].done, WC.L.today().tasks);
  check('Colony week joins the rotation only with colonies', WC.L.TEMPLATES.some(x => x.id === 'colonists') && !W.L.TEMPLATES.filter(x => !x.needs).some(x => x.id === 'colonists'));
  const closed = { f: 'colonies-closed.js', code: 'var Colonies = { on: true, fixup() {}, tick() {}, rateBonus() { return 1; }, busySlots() { return 0; }, badge() { return 0; }, timers() { return []; }, unlocked() { return false; } };' };
  const WX = liveWorld({ start: MON + 4 * DAY, extra: [closed] });
  check('colonies in the build but not open yet: Friday falls back to Build day', !WX.L.coloniesOpen() && WX.L.today().theme === 'build');
}
function testLiveOpsWeeks() {
  sec('LiveOps 3. Weekly events: templates, daily caps, milestones, countdown, rollover');
  const W = liveWorld(), L = W.L, M = W.Meta, p = M.profile;
  const w = L.week();
  check('a template runs this week with five milestones and a countdown to Monday 00:00 UTC', !!w && w.milestones.length === 5 && w.endsAt === Date.UTC(2026, 11, 21), w && { id: w.id, endsAt: new Date(w.endsAt).toISOString() });
  const ids = []; for (let i = 0; i < 6; i++) ids.push(L.templateFor(MON + i * 7 * DAY).id);
  check('the templates rotate week by week', new Set(ids.slice(0, 3)).size === 3 && ids[0] === ids[3], ids);
  check('every template meets the same milestones, whatever the town', L.TEMPLATES.every(x => JSON.stringify(x.at) === JSON.stringify(L.TEMPLATES[0].at)) && L.TEMPLATES[0].at[4] === 600);
  check('the milestone rewards: income, goods, Antimatter, income, a pack (or Antimatter)', JSON.stringify(L.MILESTONE_REWARDS.map(r => Object.keys(r).filter(k => k !== 'pts').sort())) === JSON.stringify([['min'], ['goods'], ['am'], ['min'], ['am', 'pack']]));
  // a day of far more play than the caps: each source stops at its daily share
  const tpl = L.TEMPLATES.find(x => x.id === w.id), STAT = { served: 'servedTotal', built: 'buildsDone', upgrades: 'upgrades', launched: 'expeditionsLaunched', returned: 'expeditionsClaimed', discoveries: 'discoveries' };
  const dayMax = tpl.src.reduce((a, x) => a + x.cap, 0);
  const play = k => { for (const x of tpl.src) p.stats[STAT[x.key]] += k * Math.ceil(x.cap / x.pts) * x.every; W.clock.now += 5000; W.tickL(); };
  play(10);
  check('one long day gives no more than each source\'s daily share', L.week().points === dayMax, { points: L.week().points, dayMax, tpl: tpl.id });
  for (let d = 1; L.week().points < L.week().milestones[2].at && d < 6; d++) { W.clock.now = MON + d * DAY; W.tickL(); play(1); }
  const w2 = L.week();
  check('a few days of play reach the third milestone', w2.milestones.filter(m => m.reached).length >= 3, { points: w2.points, tpl: tpl.id });
  const am0 = M.am, g = L.claimMilestone(2);
  check('milestone 3 pays 3 Antimatter and 15 season points', g && g.am === 3 && M.am === am0 + 3, g);
  check('a milestone claims once', L.claimMilestone(2) === null);
  check('a milestone not reached cannot be claimed', L.claimMilestone(4) === null);
  // rollover: what was reached and left is paid, the new week begins at nothing
  const left = L.week().milestones.filter(m => m.reached && !m.claimed).length, cr0 = W.Sim.state.credits;
  W.clock.now = Date.UTC(2026, 11, 21, 0, 0, 30); W.tickL();
  const w3 = L.week();
  check('Monday 00:00 UTC: a new week with the next template and no points', w3.key === '2026-12-21' && w3.id !== w.id && w3.points === 0 && w3.milestones.every(m => !m.claimed), w3 && { key: w3.key, id: w3.id, pts: w3.points });
  check('the milestones reached and not claimed were paid at the rollover', left >= 2 && W.Sim.state.credits > cr0, { left });
  check('the new day is Build day again (a new Monday)', L.today().theme === 'build' && L.today().key === '2026-12-21');
  check('tasks claimed add to the week (5 each)', (() => { p.stats.buildsDone += 2; W.clock.now += 5000; W.tickL(); const before = L.week().points; L.claimTask(0); return L.week().points === before + 5; })());
}
function testLiveOpsSeason() {
  sec('LiveOps 4. The season track: 30 steps, points, the month rollover, the paid lane');
  const W = liveWorld({ start: Date.UTC(2026, 11, 30, 12) }), L = W.L, M = W.Meta, p = M.profile;
  const s = L.season();
  check('30 steps of 35 points, ending with the UTC month', s.total === 30 && s.stepPts === 35 && s.steps.length === 30 && s.endsAt === Date.UTC(2027, 0, 1) && s.month === 'December', { endsAt: new Date(s.endsAt).toISOString(), month: s.month });
  check('step 30 is a pack (else Antimatter), every fifth step Antimatter', L.stepReward(30).pack && L.stepReward(30).am === 6 && [5, 10, 15, 20, 25].every(n => L.stepReward(n).am > 0));
  check('the Antimatter on the whole track stays inside the month cap', [...Array(30)].reduce((a, _, i) => a + (L.stepReward(i + 1).am || 0), 0) <= L.CAPS.month.am);
  check('the paid lane is the season pass, closed without this month\'s pass', !!L.PAID_LANE && L.PAID_LANE.skus.join() === 'season_pass,season_pass_plus' && s.pass && s.pass.owned === false && s.pass.item === 'pass_2026_12');
  // points from tasks and builds; the day holds them to 100
  p.stats.buildsDone += 50; p.stats.upgrades += 5;
  W.clock.now += 5000; W.tickL();
  check('builds give a point each, 20 a day at most', p.liveops.month.pts === 20, p.liveops.month.pts);
  // a month of points straight into the save, then the step claims
  p.liveops.month.pts = 7 * L.STEP_PTS + 5;
  const r = L.claimAll();
  const reached = Math.floor(p.liveops.month.pts / L.STEP_PTS);
  check('claim all pays every step reached, and only those', r.n >= 7 && reached >= 7 && p.liveops.month.claimed.slice(0, reached).every(Boolean) && !p.liveops.month.claimed[reached] && L.claimable() === 0, { r, reached });
  // rollover into January: reached steps are paid, the track starts again
  p.liveops.month.pts = 12 * L.STEP_PTS;
  const am0 = M.am;
  W.clock.now = Date.UTC(2027, 0, 1, 0, 0, 20); W.tickL();
  const s2 = L.season();
  check('1 January 00:00 UTC: a new track, no points, nothing claimed', s2.key === '2027-01' && s2.points === 0 && s2.steps.every(x => !x.claimed) && s2.month === 'January', s2 && { key: s2.key, pts: s2.points });
  check('steps reached in December and left were paid at the rollover (8 to 12; step 10 is 3 Antimatter)', M.am - am0 === 3 + 0, { am: M.am - am0 });
}
// ------------------------------------------------------------ the season pass's lane and the medal shop (PASS-1218.md)
// A stand-in Battle (medals, a training queue) so the shop and the drives can be tried without a town at level 3.
const STUB_BATTLE = { f: 'stub-battle.js', code: "var Battle = { on: true, medals: 0, left: 0, fixup() { }, tick() { }, blocks() { return false; }, pieceAt() { return null; }, pieces() { return []; }, unlocked() { return true; }, word(k, d) { return d; }, addMedals(n) { this.medals = Math.max(0, this.medals + Math.round(n)); return this.medals; }, trainingLeft() { return this.left; }, rush(ms) { const d = Math.min(ms, this.left); this.left -= d; return d; } };" };
function testSeasonPass() {
  sec('LiveOps 6. The season pass: the premium lane, bought mid-season, the bundle, fair limits');
  const W = liveWorld({ start: Date.UTC(2026, 11, 16, 12), extra: [STUB_BATTLE] }), L = W.L, M = W.Meta, p = M.profile;
  const total = [...Array(30)].reduce((a, _, i) => { const r = L.passReward(i + 1, '2026-12'); return a + (r.am || 0); }, 0);
  check('the lane\'s Antimatter (pack step counted as Antimatter) is under what $4.99 buys in the Store (140)', total === 120 && total < 140, total);
  const kinds = new Set(); for (let s = 1; s <= 30; s++) Object.keys(L.passReward(s, '2026-12')).forEach(k => kinds.add(k));
  check('the lane holds cosmetics and time only (income, Antimatter, Liveries, drives, the pack)', [...kinds].every(k => ['min', 'am', 'livery', 'drives', 'passPack'].includes(k)), [...kinds]);
  check('two season Liveries change with the month; the pack follows workers/shared/season.js', L.passReward(5, '2026-12').livery !== L.passReward(5, '2027-01').livery && L.seasonPack('2026-12') === 'royal_purple' && L.passItem('2026-12', true) === 'passplus_2026_12');
  p.liveops.month.pts = 8 * L.STEP_PTS; L.claimAll();
  check('without the pass nothing of the lane is claimable or paid', L.claimable() === 0 && p.liveops.month.prem.every(x => !x) && L.claimPass(1) === null);
  // bought mid-season: steps 1 to 8 open at once
  M.grantEntitlement('pass_2026_12', { mode: 'test' });
  W.clock.now += 5000; W.tickL();
  check('bought mid-season: every step already reached opens (8)', L.claimable() === 8 && L.season().pass.owned, L.claimable());
  const am0 = M.am, cr0 = W.Sim.state.credits;
  const r = L.claimAll();
  check('claim all pays the 8 pass steps: a Livery at 5, Antimatter at 6, a drive at 3', r.n === 8 && (r.liveries || []).length === 1 && M.am - am0 === 15 && r.drives === 1 && p.liveops.drives === 1 && W.Sim.state.credits > cr0, { r, am: M.am - am0 });
  check('the pass Livery is owned and listed', M.ownsLivery(L.passReward(5, '2026-12').livery) && M.liveries().some(x => x.id === L.passReward(5, '2026-12').livery && x.source === 'pass'));
  check('the pass pays outside the calendar\'s Antimatter cap', p.liveops.month.amAll <= L.CAP_AM_MONTH_ALL && p.liveops.month.ppaid.am === 15);
  check('a pass step pays once', L.claimPass(6) === null && L.claimable() === 0);
  // a drive moves the training queue on, never below zero; none without a queue
  W.G('Battle').left = 0;
  check('a drive needs something training', !L.useDrive().ok && p.liveops.drives === 1);
  W.G('Battle').left = 3 * 3600e3;
  const d = L.useDrive();
  check('a drive takes 2 hours off the queue and is spent', d.ok && d.saved === L.DRIVE_MS && W.G('Battle').left === 3600e3 && p.liveops.drives === 0, d);
  // the bundle: ten steps once a month
  const pts0 = p.liveops.month.pts;
  M.grantEntitlement('passplus_2026_12', { mode: 'test' });
  W.clock.now += 5000; W.tickL(); W.clock.now += 5000; W.tickL();
  check('the bundle adds 10 steps once', p.liveops.month.pts === pts0 + 10 * L.STEP_PTS && p.liveops.month.plus === 1, { before: pts0, after: p.liveops.month.pts });
  // the month ends: pass steps reached and left are paid with the free ones
  p.liveops.month.pts = 30 * L.STEP_PTS;
  const am1 = M.am;
  W.clock.now = Date.UTC(2027, 0, 1, 0, 0, 30); W.tickL();
  check('the rollover pays every pass step left (Antimatter 20+25+30, the pack step 30 or the pack)', M.am - am1 >= 75 && L.season().key === '2027-01' && !L.season().pass.owned, M.am - am1);
  check('January needs January\'s pass', L.claimPass(1) === null && L.season().pass.item === 'pass_2027_01');
  // the save keeps it and cleans it
  const json = M.export(), bad = JSON.parse(json);
  bad.liveops.month.prem = 'all'; bad.liveops.month.plus = 'yes'; bad.liveops.drives = 1e9; bad.liveops.trial = { what: 'pack', id: 'jade', from: 1, until: 1e15 }; bad.liveops.shop = { key: 'later', bought: [1] };
  const imp = M.import(JSON.stringify(bad)), Lq = M.profile.liveops;
  check('a broken pass state is cleaned on load', imp.ok && Lq.month.prem.length === 30 && Lq.month.prem.every(x => x === 0) && Lq.month.plus === 1 && Lq.drives === 99 && !Lq.trial && !Lq.shop, { drives: Lq.drives, trial: Lq.trial, shop: Lq.shop });
}
function testMedalShop() {
  sec('LiveOps 7. The medal shop: four items a week, one of each, a clock set back');
  const W = liveWorld({ extra: [STUB_BATTLE] }), L = W.L, M = W.Meta, p = M.profile, B = W.G('Battle');
  let m = L.medalShop();
  check('four items: a trial, a Livery, hours of income and a drive', m.open && m.items.map(x => x.kind).join() === 'trial,livery,income,drive', m.items.map(x => x.kind));
  const Pk = W.G('Packs');
  check('Port Solace (with packs) tries a theme pack it does not own for three days', m.items[0].what === 'pack' && !!Pk.byId(m.items[0].id) && !Pk.owned(m.items[0].id) && /pack, 3 days$/.test(m.items[0].name), m.items[0]);
  const W0 = liveWorld({ extra: [STUB_BATTLE], noPacks: true }), m0 = W0.L.medalShop();
  check('a game without packs tries a Livery for three days instead', m0.items[0].what === 'livery' && !!m0.items[0].id, m0.items[0]);
  W0.G('Battle').medals = 500;
  const t0 = W0.L.buyShop(0), lid = m0.items[0].id;
  check('...a Livery trial worn while it lasts', t0.ok && W0.L.trialLivery() === lid && W0.Meta.ownsLivery(lid));
  W0.clock.now += 3 * 86400e3 + 1000;
  check('...and gone after three days', W0.L.trialLivery() === '' && !W0.Meta.ownsLivery(lid) && W0.Meta.livery().id !== lid);
  const next = L.shopItems(W.clock.now + 7 * 86400e3);
  check('the items turn over with the UTC week', next[1].id !== m.items[1].id && next[2].hours !== m.items[2].hours);
  check('nothing to buy without the medals', !L.buyShop(1).ok && !p.liveops.shop.bought[1]);
  B.medals = 500;
  const cr0 = W.Sim.state.credits, r2 = L.buyShop(2);
  check('hours of income for medals, once a week', r2.ok && r2.credits > 0 && W.Sim.state.credits - cr0 === r2.credits && !L.buyShop(2).ok && B.medals === 500 - m.items[2].price, { r2, medals: B.medals });
  const r1 = L.buyShop(1);
  check('a Livery for good, worn at once', r1.ok && M.ownsLivery(m.items[1].id) && M.livery().id === m.items[1].id);
  const r3 = L.buyShop(3);
  check('a drive, kept for later', r3.ok && p.liveops.drives === 1);
  const r0 = L.buyShop(0), tid = m.items[0].id;
  check('a three-day trial: the pack is wearable while it lasts, never owned', r0.ok && L.trialPack() === tid && Pk.wearable(tid) && !Pk.owned(tid) && !M.hasEntitlement('pack_' + tid), { r0, tid });
  check('...and the station can wear it', Pk.applyTown(tid).ok && Pk.town() === tid);
  W.clock.now += 3 * 86400e3 + 1000;
  check('...and gone after three days (the station is bare again)', L.trialPack() === '' && !Pk.wearable(tid) && Pk.town() === '' && !Pk.owned(tid));
  // a clock set back: the shop stays shut, nothing bought twice
  const W2 = liveWorld({ extra: [STUB_BATTLE] }); W2.G('Battle').medals = 500; W2.L.buyShop(3);
  W2.clock.now -= 8 * 86400e3;
  const m2 = W2.L.medalShop();
  check('a clock set back a week shuts the shop', !m2.open && m2.shut && !W2.L.buyShop(3).ok && W2.Meta.profile.liveops.shop.bought[3] === 1);
  W2.clock.now += 16 * 86400e3;
  check('the next week opens afresh', W2.L.medalShop().open && W2.L.buyShop(3).ok && W2.Meta.profile.liveops.drives === 2);
  check('a trial clock set before it began ends it', (() => { W2.G('Battle').medals = 500; W2.L.buyShop(0); W2.clock.now -= 86400e3; return W2.L.trialLivery() === ''; })());
}
// ------------------------------------------------------------ theme packs in Port Solace (packs.js, liveops.js /*ps*/)
function testPacks() {
  sec('LiveOps 7b. Theme packs: the pass keeps its Antimatter, the calendar gives a pack, an old save gets its fields');
  // the paid season pass's last step pays exactly what it paid before Port Solace had packs: its 30 Antimatter, no pack
  const W = liveWorld({ start: Date.UTC(2026, 11, 16, 12), extra: [STUB_BATTLE] }), L = W.L, M = W.Meta, p = M.profile, Pk = W.G('Packs');
  check('packs are on in the harness as in the game (27 packs)', Pk.on() && Pk.list().length === 27, Pk.list().length);
  check('the pass\'s last step is still Antimatter (30) and names no pack', JSON.stringify(L.passReward(30, '2026-12')) === JSON.stringify({ passPack: true, am: 30 }) && L.season().pass.packName === null && L.PAID_LANE.am === 120);
  M.grantEntitlement('pass_2026_12', { mode: 'test' });
  p.liveops.month.pts = 30 * L.STEP_PTS; W.clock.now += 5000; W.tickL();
  const am0 = M.am, pk = L.seasonPack('2026-12'), g = L.claimPass(30);
  check('claiming it pays 30 Antimatter, no pack, nothing queued for the account', !!g && g.am === 30 && !g.pack && M.am - am0 === 30 && !Pk.owned(pk) && p.entitlements.packSync.length === 0 && p.liveops.month.ppaid.am === 30, { g, am: M.am - am0, pk });
  // the calendar: milestone 5 gives a pack the player could earn anyway (the first reward pack not owned), not its 5 Antimatter
  const W2 = liveWorld(), L2 = W2.L, M2 = W2.Meta, P2 = W2.G('Packs');
  M2.profile.liveops.week.prog = 10000;   // the week's points past its last milestone (a tick would recount them from play)
  const want = P2.list().find(x => x.source === 'reward' && x.earn && !P2.owned(x.id)), am2 = M2.am, g5 = L2.claimMilestone(4);
  check('milestone 5 gives a theme pack instead of its 5 Antimatter', !!g5 && g5.pack === want.name && g5.am === 0 && M2.am === am2 && P2.owned(want.id), { g5, want: want && want.id });
  check('...told to the account at the next sign-in (packSync, pay reward)', M2.profile.entitlements.packSync.some(x => x.id === want.id && x.pay === 'reward'));
  // an old save (from before packs) loads and gets its pack fields; a pack it owned stays owned
  const W3 = liveWorld({ noPacks: true }), M3 = W3.Meta;
  M3.grantEntitlement('pack_ocean', { mode: 'keepsake', keepsake: true });
  const old = JSON.parse(M3.export()); delete old.settings.pack; delete old.entitlements.packSync;
  const W4 = liveWorld(), M4 = W4.Meta, P4 = W4.G('Packs'), imp = M4.import(JSON.stringify(old));
  check('an old save loads and gets its pack fields', imp.ok && M4.profile.settings.pack === '' && Array.isArray(M4.profile.entitlements.packSync) && M4.profile.entitlements.packSync.length === 0, imp);
  check('...a pack it already owned is still owned and can be worn', P4.owned('ocean') && P4.applyTown('ocean').ok && M4.profile.settings.pack === 'ocean');
  // the second tap before a dear pack (Packs.ask, ui/collection.js): 220 and up asks, a cheaper one does not; asking spends nothing
  {
    const A = P4, C = W4.clock, had = M4.profile.am;
    A.unask();
    check('ask: a pack under 220 is bought at the first tap', A.byId('turquoise').gold < 220 && A.ask('turquoise') === true && !A.asking('turquoise'));
    check('ask: every pack sold for 220 and up asks first', A.list().filter(p => p.source === 'store' && p.gold >= 220).length > 0 && A.list().filter(p => p.source === 'store').every(p => { A.unask(); return A.ask(p.id) === (p.gold < 220); }));
    A.unask();
    const first = A.ask('imperial'); C.now += 100; const quick = A.ask('imperial'); C.now += 900; const second = A.ask('imperial');
    check('ask: first tap asks, a double tap in one go is one tap, the second tap buys', first === false && quick === false && second === true, { first, quick, second });
    check('ask: after a purchase it starts over', !A.asking('imperial') && A.ask('imperial') === false);
    C.now += A.ASK.ms; check('ask: it resets after a few seconds', !A.asking('imperial') && A.ask('imperial') === false);
    C.now += 1000; check('ask: another pack asks for itself', A.ask('gold_leaf') === false && A.asking('gold_leaf') && !A.asking('imperial'));
    A.unask(); check('ask: leaving takes it back', !A.asking('gold_leaf') && A.ask('gold_leaf') === false);
    C.now -= 3600e3; check('ask: a clock set back never leaves it standing', !A.asking('gold_leaf'));
    C.now += 3600e3; A.unask();
    check('ask: nothing was spent and nothing given by asking', M4.profile.am === had && !A.owned('imperial') && !A.owned('gold_leaf'));
    const panel = fs.readFileSync(path.join(ROOT, 'ui', 'collection.js'), 'utf8'), at = panel.indexOf('Packs.ask(p.id)'), buy = panel.indexOf('Packs.buy(');
    check('ask: the Collection asks before its one call that buys', at > 0 && buy > at && panel.split('Packs.buy(').length === 2);
    check('ask: a key held down is never the second tap', /if \(e\.repeat && e\.target\.closest\('\[data-pk="buy"\]'\)\) e\.preventDefault\(\)/.test(panel) && panel.split("addEventListener('keydown', onKey)").length === 3);
  }
}
function testLiveOpsCaps() {
  sec('LiveOps 5. Caps, a clock set back, and the save (fix-up, import, other devices)');
  const W = liveWorld(), L = W.L, M = W.Meta, p = M.profile;
  // Antimatter cap across the month
  p.liveops.month.amAll = L.CAP_AM_MONTH_ALL - 1;
  p.liveops.week.banked = 100000; W.clock.now += 5000; W.tickL();
  const g = L.claimMilestone(2);
  check('the month\'s Antimatter cap for the whole calendar holds (1 of 3 paid)', g && g.am === 1 && g.capped && p.liveops.month.amAll === L.CAP_AM_MONTH_ALL, g);
  // the week's own Antimatter cap
  const W2 = liveWorld(); W2.Meta.profile.liveops.week.paid.am = W2.L.CAPS.week.am; W2.Meta.profile.liveops.week.banked = 100000; W2.clock.now += 5000; W2.tickL();
  const am0 = W2.Meta.am, g2 = W2.L.claimMilestone(2);
  check('the week\'s Antimatter cap holds', g2 && g2.am === 0 && g2.capped && W2.Meta.am === am0, g2);
  // income-minute cap
  W2.Meta.profile.liveops.day.paid.min = W2.L.CAPS.day.min - 4 - 6; W2.Meta.profile.stats.buildsDone += 2; W2.clock.now += 5000; W2.tickL();
  const g3 = W2.L.claimTask(0);
  check('the day\'s income cap holds (4 of 10 minutes)', g3 && g3.credits === W2.L.money(4) && g3.capped, g3);
  // daily season points cap
  const D = p.liveops.day; D.pts = L.PTS_DAY.all - 3; const pts0 = p.liveops.month.pts;
  p.stats.buildsDone += 2; W.clock.now += 5000; W.tickL(); L.claimTask(0);
  check('season points from a day stop at 100', p.liveops.month.pts - pts0 <= 3 && D.pts === L.PTS_DAY.all, { got: p.liveops.month.pts - pts0, day: D.pts });
  // a clock set back never opens yesterday or last week again
  const W3 = liveWorld({ start: MON + DAY });
  const key = W3.L.today().key, wk = W3.L.week().key;
  W3.clock.now = MON - 3 * DAY; W3.tickL();
  check('a clock set back keeps the day and week it had', W3.L.today().key === key && W3.L.week().key === wk);
  W3.Meta.profile.stats.servedTotal += 500; W3.tickL();
  check('...and counts no progress while it is behind', W3.L.today().tasks.every(x => x.progress === 0));
  // the save: export and import keep it; a broken one is cleaned
  const W4 = liveWorld(); W4.Meta.profile.stats.buildsDone += 2; W4.clock.now += 5000; W4.tickL(); W4.L.claimTask(0);
  const json = W4.Meta.export(), before = JSON.stringify(W4.Meta.profile.liveops);
  W4.Meta.resetProfile();
  const imp = W4.Meta.import(json);
  check('export and import keep the calendar (another device gets the same state)', imp.ok && JSON.stringify(W4.Meta.profile.liveops) === before);
  const bad = JSON.parse(json); bad.liveops = { v: 9, day: { key: 'nope', theme: 'x' }, week: { key: '2026-12-14', tpl: 'fair', claimed: 'yes', prog: -5, base: { served: 'a lot' } }, month: { key: '2026-12', pts: 1e9, claimed: [1, 0, 1] } };
  const imp2 = W4.Meta.import(JSON.stringify(bad)), Lq = W4.Meta.profile.liveops;
  check('a broken calendar is cleaned on load', imp2.ok && Lq.day === null && Lq.week.prog === 0 && Lq.week.claimed.length === 5 && Lq.week.banked === 0 && Lq.month.pts === 30 * 35 && Lq.month.claimed.length === 30, Lq);
  const fresh = JSON.parse(json); delete fresh.liveops;
  const imp3 = W4.Meta.import(JSON.stringify(fresh));
  check('a save from before the calendar gets the defaults', imp3.ok && W4.Meta.profile.liveops && W4.Meta.profile.liveops.v === 1 && W4.Meta.profile.liveops.day === null);
}
// A normal player (the pacing bot's three 15-minute sessions a day) with the calendar: how much of it they finish.
function liveOpsPacing(days) {
  sec(`LiveOps pacing: ${days} days of three 15-minute sessions with the calendar`);
  const storage = makeStorage(), clock = { now: Date.UTC(2026, 11, 1, 8) };
  const ORDER = ['dock', 'warehouse', 'solar', 'fuel', 'quarters', 'cantina', 'dock', 'comms', 'market', 'rec', 'habitat', 'reactor', 'customs', 'clinic',
    'warehouse', 'security', 'school', 'plaza', 'bank', 'shipyard', 'hydro', 'dock', 'habitat', 'menagerie', 'observatory', 'gate', 'refinery', 'quarters', 'solar', 'dock', 'habitat', 'warehouse'];
  const perDay = [], weeks = {}, months = {};
  let seed = 500, am = 0;
  for (let day = 1; day <= days; day++) {
    let tasks = 0, chest = 0;
    for (const hour of [8, 13, 20]) {
      clock.now = Date.UTC(2026, 11, day, hour);
      const W = makeWorld({ storage, clock, seed: seed++, tuning: FILE_DEFAULT, extra: [LIVEOPS_SRC] });
      const M = W.Meta, S = W.Sim, L = W.G('LiveOps'); M.init();
      const am0 = M.am;
      const act = () => {
        const s = S.state;
        L._reset(); L.tick(clock.now);
        // a player who reads the calendar: on a day that asks for a build, the cheapest upgrade or module goes up
        const td = L.today();
        if (td && td.tasks.some(x => x.key === 'built' && !x.done)) {
          let cheap = null;
          for (const k of Object.keys(s.cells)) { const [rr, cc] = k.split(',').map(Number); const u = M.upgrade(rr, cc); if (u && u.next && !u.upgrading && !u.building && u.next.cost <= s.credits - 500 && (!cheap || u.next.cost < cheap.cost)) cheap = { rr, cc, cost: u.next.cost }; }
          if (cheap) M.upgradeModule(cheap.rr, cheap.cc);
        }
        if (M.canCollectAll()) M.collectAll(); else for (const k of Object.keys(s.cells)) { const [rr, cc] = k.split(',').map(Number); const h = M.hopper(rr, cc); if (h && h.ready) M.collect(rr, cc); }
        for (const m of M.missions()) if (m.claimable) M.claimMission(m.id);
        if (M.daily().claimable) M.claimDaily();
        for (const e of M.expeditions()) if (e.status === 'ready') M.claimExpedition(e.id);
        const locked = M.sectors().filter(x => x.status !== 'active' && x.status !== 'owned'), target = locked.find(x => x.def.unlock.charts > M.charts(x.id)) || locked[0] || { id: 'home', def: W.SECTORS.home };
        if (target && M.expeditionSlots() > M._openExpeditions().length && s.credits > M.expeditionCost(target.def) + 1500) M.launchExpedition(target.id);
        // as the pacing bot: unlock what can be unlocked, save for the next sector, clear rings, build in order, else upgrade
        for (const x of M.sectors()) if (x.status === 'unlockable') M.unlockSector(x.id);
        const next = locked.find(x => M.bestLevel() >= x.def.unlock.level && M.charts(x.id) >= x.def.unlock.charts), reserve = next ? next.def.unlock.credits : 0;
        const pl = M.plot();
        if (pl && pl.next && !pl.clearing && s.credits - pl.next.cost >= Math.min(reserve, 2000) + 2500) M.expandPlot();
        const counts = {}; for (const { m } of S.cells()) counts[m.id] = (counts[m.id] || 0) + 1;
        const want = {}; let nextId = null;
        for (const id of ORDER) { want[id] = (want[id] || 0) + 1; if ((counts[id] || 0) < want[id]) { nextId = id; break; } }
        if (nextId && S.tierUnlocked(W.MODULES[nextId].tier) && s.credits - W.MODULES[nextId].cost >= Math.min(reserve, 2000) + 500) W.placeNear(nextId);
        else if (!nextId || !S.tierUnlocked(W.MODULES[nextId].tier)) {
          let best = null;
          for (const k of Object.keys(s.cells)) { const [rr, cc] = k.split(',').map(Number); const u = M.upgrade(rr, cc); if (u && u.next && !u.upgrading && !u.building && s.credits - u.next.cost >= reserve + 500) { if (!best || u.next.rate > best.rate) best = { rr, cc, rate: u.next.rate }; } }
          if (best) M.upgradeModule(best.rr, best.cc);
        }
        const before = M.profile.liveops && M.profile.liveops.day ? M.profile.liveops.day.claimed.filter(Boolean).length : 0, chest0 = M.profile.liveops && M.profile.liveops.day ? M.profile.liveops.day.chest : 0;
        L._reset(); L.tick(clock.now);
        L.claimAll();
        if (M.profile.liveops && M.profile.liveops.day) { tasks += M.profile.liveops.day.claimed.filter(Boolean).length - before; chest += M.profile.liveops.day.chest - chest0; }
      };
      act();
      for (let t = 0; t < 15 * 60; t += 10) { W.run(10, 0.2); act(); }
      am += M.am - am0;
      M.save();
      const lo = M.profile.liveops;
      if (lo && lo.week) weeks[lo.week.key] = { tpl: lo.week.tpl, pts: lo.week.prog, claimed: lo.week.claimed.filter(Boolean).length };
      if (lo && lo.month) months[lo.month.key] = { pts: lo.month.pts, claimed: lo.month.claimed.filter(Boolean).length, amAll: lo.month.amAll };
    }
    const pr = JSON.parse(storage.getItem('portsolace.profile.v2')), lo = pr.liveops, st = pr.stats, was = perDay.length ? perDay[perDay.length - 1].st : {};
    const dd = k => (st[k] || 0) - (was[k] || 0);
    perDay.push({ day, theme: lo && lo.day ? lo.day.theme : '-', tasks, chest, rank: pr.rank.level, st: Object.assign({}, st), d: `served ${dd('servedTotal')} collects ${dd('collects')} built ${dd('buildsDone')} placed ${dd('buildsPlaced')} upgr ${dd('upgrades')} exp ${dd('expeditionsLaunched')}/${dd('expeditionsClaimed')} missions ${dd('missionsClaimed')} L${pr.sectors.home.level}${lo && lo.day ? ' | short: ' + lo.day.goals.map((g, i) => lo.day.prog[i] < g ? `${lo.day.theme}#${i} ${lo.day.prog[i]}/${g}` : '').filter(Boolean).join(', ') : ''}` });
  }
  console.log('  day  theme        tasks chest rank  the day\'s play');
  for (const d of perDay) console.log(`  ${String(d.day).padStart(3)}  ${d.theme.padEnd(12)} ${String(d.tasks).padStart(5)} ${String(d.chest).padStart(5)} ${String(d.rank).padStart(4)}  ${d.d}`);
  for (const [k, v] of Object.entries(weeks)) console.log(`  week ${k}: ${v.tpl.padEnd(10)} ${String(v.pts).padStart(5)} points, ${v.claimed} of 5 milestones`);
  for (const [k, v] of Object.entries(months)) console.log(`  month ${k}: ${v.pts} points, ${v.claimed} of 30 steps, ${v.amAll} Antimatter from the calendar`);
  // the bot saves for the next sector and builds little, so Build and Festival days (a build each) are its weak days
  const open = perDay.filter(d => d.theme !== '-'), easy = open.filter(d => d.theme !== 'build' && d.theme !== 'festival'), full = easy.filter(d => d.tasks >= 3).length;
  check('a normal player finishes all three tasks on most days that ask for no build', easy.length > 0 && full >= Math.ceil(easy.length * 0.75), { full, days: easy.length });
  check('...and at least two of three on every open day', open.every(d => d.tasks >= 2), open.map(d => d.tasks).join(''));
  const wk = Object.values(weeks).filter(w => w.claimed >= 0);
  check('a normal player reaches at least the third milestone in a full week', wk.slice(1, -1).every(w => w.claimed >= 3) || wk.length < 3, wk);
  check('nobody reaches the last milestone without playing more than the normal player (not every week at 5 of 5)', !(wk.length >= 3 && wk.slice(1, -1).every(w => w.claimed === 5)), wk);
  check('Antimatter from the calendar stays under the month cap', Object.values(months).every(m => m.amAll <= 60), months);
}

// ============================================================ pacing bot
// Assumptions: a "normal" player logs in three times a day (08:00, 13:00, 20:00 local) for 15 minutes at speed 1,
// collects every ready bank, claims missions and the daily reward, keeps one expedition out toward the next
// sector that needs charts, builds the next module of a sensible order whenever affordable (keeping a small
// reserve), saves for a sector unlock once its level and chart requirements are met, upgrades when there is
// nothing left to build, and stays in the home sector (new sectors only bank their hub).
function pacingBot(days, tuning, label) {
  sec(`Pacing bot [${label}]: ${days} days${tuning === FILE_DEFAULT ? ' (data2.js file default)' : '  tuning ' + JSON.stringify(tuning)}`);
  console.log('  assumptions: 3 sessions a day (08:00, 13:00, 20:00 local) of 15 min at speed 1; every ready bank collected; missions, daily reward and');
  console.log('  returned expeditions claimed; one expedition kept out toward the next sector that needs charts; modules built in a fixed sensible');
  console.log('  order whenever affordable (2,000 reserve), saving for a sector once its level and chart gates are met; upgrades only when nothing is');
  console.log('  left to build; the player stays in the home sector (other stations only bank their hub); no AM spent on skips or shortcuts.');
  const storage = makeStorage(), clock = { now: new Date(2026, 9, 19, 8, 0, 0).getTime() };
  const ORDER = ['dock', 'warehouse', 'solar', 'fuel', 'quarters', 'cantina',
    'dock', 'comms', 'market', 'rec', 'habitat', 'reactor', 'customs', 'clinic',
    'warehouse', 'security', 'school', 'plaza', 'bank', 'shipyard', 'hydro', 'dock', 'habitat', 'menagerie',
    'observatory', 'gate', 'refinery', 'quarters', 'solar', 'dock', 'habitat', 'warehouse'];
  const SESSIONS = [8, 13, 20];
  const firstUnlockable = {}, firstUnlocked = {}, firstLevel = {}, firstRank = {}, firstRing = {};
  const income = { live: 0, banks: 0, catchup: 0, missions: 0, daily: 0, expeditions: 0 };
  let seed = 100, built = 0, totalEarned = 0, lastCredits = null;
  const t0 = Date.now();
  for (let day = 1; day <= days; day++) {
    for (const hour of SESSIONS) {
      clock.now = new Date(2026, 9, 18 + day, hour, 0, 0).getTime();
      const W = makeWorld({ storage, clock, seed: seed++, tuning });
      const M = W.Meta, S = W.Sim;
      let banked = 0, liveBefore;
      S.on('collect', d => { banked += d.amount; });
      const creditsBefore = storage.getItem('portsolace.profile.v2') ? JSON.parse(storage.getItem('portsolace.profile.v2')).credits : 6000;
      const r = M.init();
      const off = M.offlineSummary;
      if (off) income.catchup += off.credits;
      if (lastCredits != null && off) { /* banked offline shows up when collected */ }
      const label = `d${day} ${String(hour).padStart(2, '0')}h`;
      const act = () => {
        const s = S.state;
        // collect
        if (M.canCollectAll()) M.collectAll(); else for (const k of Object.keys(s.cells)) { const [rr, cc] = k.split(',').map(Number); const h = M.hopper(rr, cc); if (h && h.ready) M.collect(rr, cc); }
        // claims
        for (const m of M.missions()) if (m.claimable) { const rw = M.claimMission(m.id); if (rw) income.missions += rw.credits; }
        if (M.daily().claimable) { const rw = M.claimDaily(); if (rw) income.daily += rw.credits; }
        for (const e of M.expeditions()) if (e.status === 'ready') { const l = M.claimExpedition(e.id); if (l) income.expeditions += l.credits + l.brokered; }
        // expeditions toward the next sector that needs charts (else the next locked sector)
        const locked = M.sectors().filter(x => x.status !== 'active' && x.status !== 'owned');
        const needsChart = locked.find(x => x.def.unlock.charts > M.charts(x.id));
        const target = needsChart || locked[0];
        if (target && M.expeditionSlots() > M._openExpeditions().length && s.credits > M.expeditionCost(target.def) + 1500) M.launchExpedition(target.id);
        // unlock when possible (record the first session the gate opened before paying)
        for (const x of M.sectors()) if (x.status === 'unlockable') { if (!firstUnlockable[x.id]) firstUnlockable[x.id] = label; const u = M.unlockSector(x.id); if (u.ok && !firstUnlocked[x.id]) firstUnlocked[x.id] = label; }
        // save for a sector whose level + chart gates are met
        const next = locked.find(x => M.bestLevel() >= x.def.unlock.level && M.charts(x.id) >= x.def.unlock.charts);
        const reserve = next ? next.def.unlock.credits : 0;
        // territory: clear the next ring when it is affordable after the reserve (players expand; the plot missions need it)
        const pl = M.plot();
        if (pl && pl.next && !pl.clearing && s.credits - pl.next.cost >= Math.min(reserve, 2000) + 2500) { if (M.expandPlot().ok && !firstRing[pl.next.ring]) firstRing[pl.next.ring] = label; }
        // build the next module in order if affordable (after the reserve) and its tier is open
        const counts = {}; for (const { m } of S.cells()) counts[m.id] = (counts[m.id] || 0) + 1;
        const want = {}; let nextId = null;
        for (const id of ORDER) { want[id] = (want[id] || 0) + 1; if ((counts[id] || 0) < want[id]) { nextId = id; break; } }
        if (nextId && S.tierUnlocked(W.MODULES[nextId].tier) && s.credits - W.MODULES[nextId].cost >= Math.min(reserve, 2000) + 500) { if (W.placeNear(nextId)) built++; }
        else if (!nextId || !S.tierUnlocked(W.MODULES[nextId].tier)) {
          // nothing buildable: upgrade the best earner that is idle
          let best = null;
          for (const k of Object.keys(s.cells)) { const [rr, cc] = k.split(',').map(Number); const u = M.upgrade(rr, cc); if (u && u.next && !u.upgrading && !u.building && s.credits - u.next.cost >= reserve + 500) { if (!best || u.next.rate > best.rate) best = { rr, cc, rate: u.next.rate }; } }
          if (best) M.upgradeModule(best.rr, best.cc);
        }
        for (const x of M.sectors()) if ((x.status === 'owned' || x.status === 'active') && !firstUnlocked[x.id] && x.id !== 'home') firstUnlocked[x.id] = label;
        const L = M.bestLevel(); if (!firstLevel[L]) firstLevel[L] = label;
        const R = M.rank.level; if (!firstRank[R]) firstRank[R] = label;
      };
      act();
      liveBefore = S.state.credits;
      for (let t = 0; t < 15 * 60; t += 10) {
        const c0 = S.state.credits;
        W.run(10, 0.2);
        income.live += S.state.credits - c0;
        act();
      }
      income.banks += banked;
      M.save();
    }
    if (day <= 3 || day % 5 === 0 || day === days) {
      const p = JSON.parse(storage.getItem('portsolace.profile.v2'));
      const home = p.sectors.home;
      console.log(`  day ${String(day).padStart(2)}: wallet ${Math.round(p.credits).toLocaleString('en-US').padStart(9)}  AM ${String(p.am).padStart(4)}  home L${home.level} rep ${home.rep.toFixed(1)} modules ${home.grid.flat().filter(Boolean).length - 1}  rank ${p.rank.level}  unlocked ${p.unlocked.join(',')}  charts ${JSON.stringify(p.expeditions.charts)}`);
    }
  }
  console.log(`\n  pacing table (first session when each sector became unlockable / was unlocked by the bot):`);
  const W = makeWorld({ storage, clock, seed: 1, tuning });
  const targets = { sable: 'day 2-3', kessler: 'day 4-5', thessaly: 'day 8-10', marrow: 'day 13-15', oros: 'day 18-22', keth: 'day 24-28', aurelia: 'day 32-40' };
  for (const id of Object.keys(W.SECTORS)) if (id !== 'home') console.log(`    ${id.padEnd(9)} unlockable ${String(firstUnlockable[id] || `not within ${days} days`).padEnd(22)} unlocked ${String(firstUnlocked[id] || '-').padEnd(10)} ${targets[id] ? `(target ${targets[id]})` : ''}`);
  console.log(`  station level reached: ${Object.entries(firstLevel).map(([l, d]) => `L${l} ${d}`).join(', ')}`);
  console.log(`  plot rings cleared (home): ${Object.entries(firstRing).map(([k, d]) => `ring ${k} ${d}`).join(', ') || 'none'}`);
  console.log(`  sector costs: ${Object.values(W.SECTORS).filter(x => x.unlock.credits).map(x => `${x.id} ${x.unlock.credits.toLocaleString('en-US')}`).join(', ')}`);
  console.log(`  commander rank reached: ${Object.entries(firstRank).map(([l, d]) => `R${l} ${d}`).join(', ')}`);
  const total = income.live + income.banks + income.catchup + income.missions + income.daily + income.expeditions;
  console.log(`  income over ${days} days (gross, credits): live play ${Math.round(income.live).toLocaleString('en-US')} | banks collected ${Math.round(income.banks).toLocaleString('en-US')} | offline catch-up ${Math.round(income.catchup).toLocaleString('en-US')} | missions ${income.missions.toLocaleString('en-US')} | daily ${income.daily.toLocaleString('en-US')} | expeditions ${Math.round(income.expeditions).toLocaleString('en-US')} | total ${Math.round(total).toLocaleString('en-US')}`);
  console.log(`  (bot ran in ${((Date.now() - t0) / 1000).toFixed(1)} s)`);
  return { firstUnlockable, firstUnlocked };
}

function testLiveries() {
  sec('17. Liveries (A5): definitions, ownership, selection, tokens, persistence');
  const W = makeWorld({ seed: 24 });
  W.record('livery', 'change');
  const M = W.Meta, S = W.Sim; M.init();
  const L = W.G('LIVERIES'), SIX = ['sable', 'kessler', 'thessaly', 'marrow', 'oros', 'keth'], HEX = /^#[0-9A-F]{6}$/i;
  check('eight liveries: default, the six sectors, founder, each with id, name, strip, seam, rim, hubCore', L.length === 8 && L.map(l => l.id).join(',') === ['default', ...SIX, 'founder'].join(',') && L.every(l => l.name && l.strip && HEX.test(l.seam) && HEX.test(l.rim) && HEX.test(l.hubCore)));
  check('default strip is the family hue; sector liveries carry their sector id and a hex strip', L[0].strip === 'family' && SIX.every(id => W.G('liveryDef')(id).sector === id && HEX.test(W.G('liveryDef')(id).strip)));
  check('the liveries sku grants exactly the six sector ids', JSON.stringify(W.STORE_CATALOG.find(i => i.sku === 'liveries').grant.liveries) === JSON.stringify(SIX));
  check('new profile: setting default, Meta.livery() default', M.profile.settings.livery === 'default' && M.livery().id === 'default');
  let list = M.liveries();
  check('liveries(): default owned+active, the rest locked, sources default / sector / store', list.length === 8 && list[0].owned && list[0].active && list[0].source === 'default' && list.slice(1).every(l => !l.owned && !l.active) && SIX.every(id => list.find(l => l.id === id).source === 'sector') && list.find(l => l.id === 'founder').source === 'store');
  const refused = M.setLivery('sable');
  check('setLivery refuses an unowned livery: no event, setting unchanged', !refused.ok && M.profile.settings.livery === 'default' && W.count('livery') === 0, refused);
  check('setLivery refuses an unknown id', !M.setLivery('nope').ok);
  check('redeem refused without a token', !M.redeemLiveryToken('keth').ok && M.liveryTokens() === 0);
  M.profile.daily = { streak: 6, lastClaimAt: W.clock.now - DAY, lastClaimKey: null };
  const r7 = M.claimDaily();
  check('day 7 of the streak grants one livery token', r7 && r7.token === 'livery' && M.liveryTokens() === 1, r7);
  check('a token buys neither founder nor default', !M.redeemLiveryToken('founder').ok && !M.redeemLiveryToken('default').ok && M.liveryTokens() === 1);
  const red = M.redeemLiveryToken('keth');
  check('redeemLiveryToken(keth): token spent, keth owned, source token', red.ok && red.left === 0 && M.liveryTokens() === 0 && M.ownsLivery('keth') && M.liveries().find(l => l.id === 'keth').source === 'token' && M.profile.entitlements.redeemed.includes('keth'), red);
  check('history records the token grant', M.profile.entitlements.history.some(h => h.sku === 'livery_token' && h.livery === 'keth'));
  check('redeem refused for an owned livery', !M.redeemLiveryToken('keth').ok);
  const set = M.setLivery('keth');
  check('setLivery(keth): ok, changed, saved, livery event {id, was}', set.ok && set.changed && M.profile.settings.livery === 'keth' && M.livery().id === 'keth' && W.count('livery') === 1 && W.last('livery').id === 'keth' && W.last('livery').was === 'default' && JSON.parse(W.storage.getItem('portsolace.profile.v2')).settings.livery === 'keth', set);
  check('setting the same livery again is ok but unchanged', M.setLivery('keth').ok && !M.setLivery('keth').changed);
  check('the other sector liveries stay locked (source sector)', !M.ownsLivery('sable') && M.liveries().find(l => l.id === 'sable').source === 'sector');
  M.grantSku('liveries', { grantId: 'cs_liv_1' });
  list = M.liveries();
  check('liveries sku: all six owned, source store (keth keeps token)', SIX.every(id => list.find(l => l.id === id).owned) && list.find(l => l.id === 'sable').source === 'store' && list.find(l => l.id === 'keth').source === 'token');
  check('founder stays locked until its sku', !M.ownsLivery('founder') && !M.setLivery('founder').ok);
  const am0 = M.am;
  M.grantSku('founder', { grantId: 'cs_liv_2' });
  check('founder sku: livery owned, title Founder, +100 AM', M.ownsLivery('founder') && M.profile.entitlements.titles.includes('Founder') && M.am === am0 + 100);
  check('setLivery(founder) ok, exactly one active', M.setLivery('founder').ok && M.livery().id === 'founder' && M.liveries().filter(l => l.active).length === 1);
  M.save();
  check('the choice survives save/load', M.load() && M.livery().id === 'founder' && M.liveryTokens() === 0);
  const json = M.export();
  M.resetProfile();
  check('reset: back to default, nothing owned', M.livery().id === 'default' && !M.ownsLivery('founder') && !M.ownsLivery('keth'));
  check('import restores the founder livery', M.import(json).ok && M.livery().id === 'founder');
  const p = JSON.parse(json); p.entitlements = { owned: {}, history: [], liveries: [], titles: [], tokens: { livery: 0 } };
  check('an unowned saved choice falls back to default; fixup adds redeemed', M.import(JSON.stringify(p)).ok && M.profile.settings.livery === 'founder' && M.livery().id === 'default' && Array.isArray(M.profile.entitlements.redeemed));
  check('hasEntitlement(liveries) alone owns the six (a server grant without the id list)', (() => { M.profile.entitlements.owned.liveries = true; return SIX.every(id => M.ownsLivery(id)) && !M.ownsLivery('founder'); })());
  check('every v1 Sim method still runs after the livery section', typeof S.totals === 'function' && !!S.totals());
}

// ------------------------------------------------------------ js/migrate.js: legacy 'waystation*' keys copied to 'portsolace*'
// A storage shim whose items are also own enumerable properties, like the real localStorage, so the script may
// enumerate with key(i)/length or with Object.keys(localStorage).
function makeEnumerableStorage(init) {
  const m = new Map();
  const s = Object.create({
    getItem(k) { return m.has(k) ? m.get(k) : null; },
    setItem(k, v) { m.set(k, String(v)); Object.defineProperty(s, k, { value: String(v), enumerable: true, configurable: true, writable: true }); },
    removeItem(k) { m.delete(k); delete s[k]; },
    key(i) { return [...m.keys()][i] ?? null; },
    get length() { return m.size; },
  });
  Object.defineProperty(s, '_map', { value: m, enumerable: false });
  for (const [k, v] of Object.entries(init || {})) s.setItem(k, v);
  return s;
}
function runMigrate(code, storage) {
  const ctx = vm.createContext({ console, localStorage: storage });
  ctx.window = ctx;
  vm.runInContext(code, ctx, { filename: 'migrate.js' });
  return ctx;
}
function testMigrateScript() {
  sec('migrate.js: legacy key copy (M1)');
  const file = path.join(ROOT, 'migrate.js');
  if (!fs.existsSync(file)) { console.log('  skip js/migrate.js not present'); return; }
  const code = fs.readFileSync(file, 'utf8');
  const legacy = { 'waystation.profile.v2': '{"name":"Old Faithful"}', 'waystation-save-v1.bak': '{"v":1}', 'waystation.store.grants': '[1]', 'waystation.playerId': 'p_123',
    'waystation.account': '{"t":1}', 'waystation.push': 'on', 'waystation.admin': 'x', 'other.key': 'keep' };
  const st = makeEnumerableStorage(Object.assign({}, legacy, { 'portsolace.push': 'off' }));
  let threw = null;
  try { var ctx = runMigrate(code, st); } catch (e) { threw = e; }
  check('runs without throwing', !threw, threw && String(threw));
  if (threw) return;
  const mapped = k => 'portsolace' + k.slice(10);
  check('every legacy key is copied to its portsolace name', Object.keys(legacy).filter(k => k.startsWith('waystation') && k !== 'waystation.push').every(k => st.getItem(mapped(k)) === legacy[k]));
  check('an existing portsolace key is not overwritten', st.getItem('portsolace.push') === 'off');
  check('legacy keys are never deleted', Object.keys(legacy).every(k => st.getItem(k) === legacy[k]));
  check('unrelated keys are untouched and not copied', st.getItem('other.key') === 'keep' && [...st._map.keys()].filter(k => k.startsWith('other')).length === 1);
  const at = st.getItem('portsolace.migrated.v1');
  check('portsolace.migrated.v1 is an ISO time', !!at && !Number.isNaN(Date.parse(at)) && new Date(at).toISOString() === at, at);
  const api = ctx.PortSolaceMigrate;
  check('window.PortSolaceMigrate.mapKey maps the prefix', !!api && typeof api.mapKey === 'function' && api.mapKey('waystation.profile.v2') === 'portsolace.profile.v2' && api.mapKey('waystation-save-v1') === 'portsolace-save-v1' && api.mapKey('waystation.store.x') === 'portsolace.store.x');
  // a second load: the marker is written once, and a value changed since under the new name is kept
  st.setItem('portsolace.migrated.v1', '2026-01-01T00:00:00.000Z');
  st.setItem('portsolace.profile.v2', '{"name":"New Home"}');
  runMigrate(code, st);
  check('second run keeps the first migration time', st.getItem('portsolace.migrated.v1') === '2026-01-01T00:00:00.000Z');
  check('second run does not clobber newer portsolace data', st.getItem('portsolace.profile.v2') === '{"name":"New Home"}');
  // storage that throws (blocked site data) must never break boot
  const bad = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); }, removeItem() {}, key() { throw new Error('blocked'); }, get length() { throw new Error('blocked'); } };
  let threw2 = null;
  try { runMigrate(code, bad); } catch (e) { threw2 = e; }
  check('throwing storage does not throw out of the script', !threw2, threw2 && String(threw2));
  let threw3 = null;
  try { const c = vm.createContext({ console }); c.window = c; vm.runInContext(code, c, { filename: 'migrate.js' }); } catch (e) { threw3 = e; }
  check('missing localStorage does not throw out of the script', !threw3, threw3 && String(threw3));
}

// ------------------------------------------------------------ play/import.html: the receiver (M5) under a stub DOM
// Runs migrate.js and the page's inline script in one vm context with stub elements, location and history, so the
// hand-off can be driven like a player would: open the link, read the page, click.
function runImportPage(hash, storage) {
  const page = fs.readFileSync(path.join(ROOT, '..', 'import.html'), 'utf8');
  const inline = /<script>\s*([\s\S]*?)<\/script>/.exec(page)[1];
  const els = {};
  const elem = id => els[id] || (els[id] = { id, textContent: '', hidden: true, className: '', value: '', files: null, _on: {},
    addEventListener(t, f) { this._on[t] = f; }, focus() {}, click() { if (this._on.click) this._on.click(); } });
  const replaced = [];
  const location = { hash, pathname: '/play/import.html', search: '', hostname: 'portsolace.com', href: 'https://portsolace.com/play/import.html' + hash,
    replace(u) { replaced.push(u); }, assign() {}, reload() {} };
  const history = { state: null, replaceState() { location.hash = ''; } };
  const ctx = vm.createContext({ console, localStorage: storage, document: { getElementById: elem }, location, history,
    atob, TextDecoder, TextEncoder, Blob, URL, DecompressionStream: globalThis.DecompressionStream, addEventListener() {} });
  ctx.window = ctx;
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'migrate.js'), 'utf8'), ctx, { filename: 'migrate.js' });
  vm.runInContext(inline, ctx, { filename: 'import.html' });
  return { el: elem, replaced };
}
const settle = () => new Promise(r => setTimeout(r, 60));
async function testImportPage() {
  sec('play/import.html: receiver (M5)');
  if (!fs.existsSync(path.join(ROOT, '..', 'import.html'))) { console.log('  skip play/import.html not present'); return; }
  const b64url = s => Buffer.from(s, 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const j = keys => '#ps-import=j.' + b64url(JSON.stringify({ v: 1, from: 'https://joshanderson051.github.io', at: 1, keys }));
  const prof = name => JSON.stringify({ activeSector: 'home', sectors: { home: { name } } });
  const EVIL = { 'waystation.account.config': '{"apiBase":"https://evil.example"}', 'waystation.store': '{"mode":"stripe","apiBase":"https://evil.example"}',
    'waystation.push': '{"apiBase":"https://evil.example"}', 'waystation.migrated.v1': '2020-01-01T00:00:00.000Z' };
  const OVERRIDES = ['portsolace.account.config', 'portsolace.store', 'portsolace.push'];

  // 1. a crafted link that carries only the config overrides writes nothing and does not open the game
  let st = makeEnumerableStorage();
  let p = runImportPage(j(EVIL), st); await settle();
  check('config-only payload: no override key is written', OVERRIDES.every(k => st.getItem(k) === null), [...st._map.keys()]);
  check('config-only payload: the game is not opened', p.replaced.length === 0, p.replaced);
  check('config-only payload: reads as nothing to move', p.el('msg').textContent === 'No station was found at the old address in this browser.', p.el('msg').textContent);

  // 2. a real station plus overrides, empty browser: nothing is written before the click, then only MOVE_KEYS
  st = makeEnumerableStorage();
  p = runImportPage(j(Object.assign({ 'waystation.profile.v2': prof('<b>Old Faithful</b>'), 'waystation.playerId': 'p_1', 'waystation.account': '{"token":"B"}' }, EVIL)), st); await settle();
  check('station payload: nothing written before a click', st.getItem('portsolace.profile.v2') === null && p.replaced.length === 0);
  check('station payload: asks with Bring it over / Cancel and shows the incoming name as text', !p.el('btn-bring').hidden && !p.el('btn-cancel').hidden && p.el('name-old').textContent === '<b>Old Faithful</b>');
  p.el('btn-bring').click();
  check('Bring it over writes the station, player id and session', st.getItem('portsolace.profile.v2') === prof('<b>Old Faithful</b>') && st.getItem('portsolace.playerId') === 'p_1' && st.getItem('portsolace.account') === '{"token":"B"}');
  check('Bring it over never writes an override key', OVERRIDES.every(k => st.getItem(k) === null));
  check('Bring it over opens the game with ?moved=1', p.replaced[0] === './?moved=1', p.replaced);

  // 3. Cancel writes nothing
  st = makeEnumerableStorage();
  p = runImportPage(j({ 'waystation.profile.v2': prof('Old') }), st); await settle();
  p.el('btn-cancel').click();
  check('Cancel writes nothing and stays put', st.getItem('portsolace.profile.v2') === null && p.replaced.length === 0);

  // 4. a sign-in already here is kept unless the player chose Replace
  st = makeEnumerableStorage({ 'portsolace.account': '{"token":"A"}', 'portsolace.migrated.v1': 'x' });
  p = runImportPage(j({ 'waystation.profile.v2': prof('Old'), 'waystation.account': '{"token":"B"}' }), st); await settle();
  p.el('btn-bring').click();
  check('Bring it over keeps a different sign-in already here', st.getItem('portsolace.account') === '{"token":"A"}' && st.getItem('portsolace.profile.v2') === prof('Old'));

  // 5. a different station here: both names, Keep this one changes nothing, Replace takes everything
  const here = { 'portsolace.profile.v2': prof('Here'), 'portsolace.account': '{"token":"A"}', 'portsolace.migrated.v1': 'x' };
  const incoming = j({ 'waystation.profile.v2': prof('Old'), 'waystation.account': '{"token":"B"}' });
  st = makeEnumerableStorage(here);
  p = runImportPage(incoming, st); await settle();
  check('conflict shows both station names', p.el('name-here').textContent === 'Here' && p.el('name-old').textContent === 'Old' && !p.el('btn-replace').hidden && !p.el('btn-keep').hidden);
  p.el('btn-keep').click();
  check('Keep this one changes nothing', st.getItem('portsolace.profile.v2') === prof('Here') && st.getItem('portsolace.account') === '{"token":"A"}' && p.replaced.length === 0);
  st = makeEnumerableStorage(here);
  p = runImportPage(incoming, st); await settle();
  p.el('btn-replace').click();
  check('Replace writes the incoming station and session', st.getItem('portsolace.profile.v2') === prof('Old') && st.getItem('portsolace.account') === '{"token":"B"}' && p.replaced[0] === './?moved=1');

  // 6. the gzip form and the rejects
  if (typeof globalThis.CompressionStream === 'function') {
    const gz = require('zlib').gzipSync(Buffer.from(JSON.stringify({ v: 1, keys: { 'waystation.profile.v2': prof('Zipped') } }), 'utf8'));
    st = makeEnumerableStorage();
    p = runImportPage('#ps-import=g.' + gz.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''), st); await settle();
    check('g. payload decodes and asks', p.el('name-old').textContent === 'Zipped' && !p.el('btn-bring').hidden);
  }
  st = makeEnumerableStorage();
  p = runImportPage(j({ 'waystation.profile.v2': prof('Old'), 'other.key': 'x' }), st); await settle();
  check('a key outside waystation… rejects the whole payload', p.el('head').textContent === 'The station could not be moved' && st._map.size === 1);
}

// ------------------------------------------------------------ js/gifts.js: presence and Port Authority gifts (A9, spec section 4)
// Runs gifts.js alone in a vm context with a fake fetch, a minimal Meta, a stub Overlays and a stub DOM whose nodes
// record every textContent and innerHTML write, so "the note is text" can be asserted directly.
const GIFTS_BASE = 'https://account.example.test';
function makeGiftsWorld(o = {}) {
  const storage = o.storage || makeStorage();
  const clock = { now: START };
  const calls = [], nodes = [], modals = [], listeners = {};
  const respond = o.respond || (() => ({ status: 200, json: { ok: true, gifts: [] } }));
  const fetch = async (url, init) => {
    const call = { url, method: init && init.method, headers: { ...((init && init.headers) || {}) }, body: init && init.body ? JSON.parse(init.body) : null };
    calls.push(call);
    const r = respond(call, calls);
    if (r === 'offline') throw new TypeError('Failed to fetch');
    return { ok: r.status >= 200 && r.status < 300, status: r.status, json: async () => r.json };
  };
  const node = tag => {
    const n = { tag, className: '', children: [], _text: '', htmlSets: [], textSets: [],
      appendChild(c) { this.children.push(c); return c; },
      set textContent(v) { this._text = String(v); this.textSets.push(String(v)); this.children = []; },
      get textContent() { return this._text + this.children.map(c => c.textContent).join(''); },
      set innerHTML(v) { this.htmlSets.push(String(v)); this.children = []; this._text = ''; },
      get innerHTML() { return this.htmlSets.length ? this.htmlSets[this.htmlSets.length - 1] : ''; } };
    nodes.push(n); return n;
  };
  let modalText = node('div');
  const doc = {
    hidden: false, readyState: 'complete',
    body: { getAttribute: () => null },
    querySelector: sel => (sel === 'meta[name="portsolace-account"]' && o.apiBase !== '' ? { getAttribute: () => JSON.stringify({ apiBase: o.apiBase == null ? GIFTS_BASE : o.apiBase }) } : null),
    addEventListener: (evt, fn) => { (listeners[evt] ||= []).push(fn); },
    createElement: tag => node(tag),
    getElementById: id => (id === 'modal-text' ? modalText : null),
  };
  const hist = (o.history || []).slice();
  const M = {
    profile: { playerId: o.playerId || 'p_test_player_1', credits: 6000, am: 20, activeSector: 'home', unlocked: ['home', 'aurelia'], rank: { level: 3 },
      sectors: { home: { name: 'Kestrel Deep', day: 12, level: 4 } }, entitlements: { owned: {}, history: hist } },
    saves: 0, log: [],
    get credits() { return this.profile.credits; },
    addCredits(n, reason) { this.profile.credits += n; this.log.push(['credits', n, reason]); return this.profile.credits; },
    addAM(n, reason) { this.profile.am += n; this.log.push(['am', n, reason]); return this.profile.am; },
    grantEntitlement(sku, payload) { this.profile.entitlements.history.push({ sku, ...payload }); this.profile.entitlements.owned[sku] = true; return true; },
    hasEntitlement(sku) { return !!this.profile.entitlements.owned[sku]; },
    unlockAllSectors(reason) { this.log.push(['unlockAll', reason]); return []; },
    totalRate() { return o.rate || 0; },                       // credits per real minute (TREASURY.md hours -> money)
    save() { this.saves++; },
  };
  const Ov = {
    modal(opts) { modals.push(opts); modalText = node('div'); modalText.innerHTML = opts.html || ''; },
    anyOpen: () => false,
    rewardChips: r => [r.credits ? `<span class="rchip amber"><i class="ic-credits"></i><span>${r.credits} cr</span></span>` : '', r.am ? `<span class="rchip am"><i class="ic-antimatter"></i><span>${r.am} AM</span></span>` : '',
      r.livery ? `<span class="rchip rose"><span>${r.livery}</span></span>` : '', r.title ? `<span class="rchip ivory"><span>${r.title}</span></span>` : '',
      ...(r.items || []).map(n => `<span class="rchip rose"><span>${n}</span></span>`)].join(''),
  };
  const ctx = vm.createContext({ console, localStorage: storage, fetch, document: doc, Meta: M, Overlays: Ov, setTimeout, clearTimeout, setInterval, clearInterval, AbortController });
  if (o.account) ctx.Account = o.account;
  if (o.priceMul) ctx.Sim = { priceMul: () => o.priceMul };    // the region's price factor (Sim.priceMul)
  if (o.battle) ctx.Battle = o.battle;                         // a game with battles: gifts may carry medals
  ctx.window = ctx;
  vm.runInContext('Date', ctx).now = () => clock.now;
  if (o.withPacks) for (const f of ['packs-data.js', 'packs.js']) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  if (o.withStore) vm.runInContext(fs.readFileSync(path.join(ROOT, 'store.js'), 'utf8'), ctx, { filename: 'store.js' });   // keepsakes through Store.grantItems
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'gifts.js'), 'utf8'), ctx, { filename: 'gifts.js' });
  const Gifts = vm.runInContext('Gifts', ctx);
  const visibility = hidden => { doc.hidden = hidden; for (const fn of listeners.visibilitychange || []) fn(); };
  return { Gifts, ctx, M, calls, nodes, modals, clock, doc, storage, visibility, get modalText() { return modalText; } };
}

async function testGifts() {
  sec('18. Gifts (A9): presence and Port Authority gifts (js/gifts.js)');
  const presences = W => W.calls.filter(c => c.url.endsWith('/presence'));
  const acks = W => W.calls.filter(c => c.url.endsWith('/gifts/ack'));
  const gift = (id, credits, am, note) => ({ id, credits, am, note: note || '', createdAt: START - 1000 });
  const settle = () => new Promise(r => setImmediate(r));

  // presence body shape and the Bearer rule
  let W = makeGiftsWorld();
  check('exposes Gifts.init, checkNow, state and window.Gifts', typeof W.Gifts.init === 'function' && typeof W.Gifts.checkNow === 'function' && typeof W.Gifts.state === 'object' && W.ctx.window.Gifts === W.Gifts);
  let r = await W.Gifts.checkNow();
  const p0 = W.calls[0];
  check('presence: one POST to {apiBase}/presence', r.ok && W.calls.length === 1 && p0.url === GIFTS_BASE + '/presence' && p0.method === 'POST' && /application\/json/.test(p0.headers['content-type']), W.calls.map(c => c.url));
  check('presence body: exactly playerId, summary, platform, version and accepts', p0.body && Object.keys(p0.body).sort().join() === 'accepts,platform,playerId,source,summary,version', p0.body);
  check('presence says it applies livery tokens, titles, hours, items and big gifts (reward, Treasury and portal gifts)', JSON.stringify(p0.body.accepts) === JSON.stringify(['tokens', 'title', 'hours', 'items', 'big']), p0.body.accepts);
  check('summary: name, day, level, rank, credits, am, sectors from the profile', JSON.stringify(Object.keys(p0.body.summary).sort()) === JSON.stringify(['am', 'credits', 'day', 'level', 'name', 'rank', 'sectors']) &&
    p0.body.playerId === 'p_test_player_1' && p0.body.summary.name === 'Kestrel Deep' && p0.body.summary.day === 12 && p0.body.summary.level === 4 && p0.body.summary.rank === 3 &&
    p0.body.summary.credits === 6000 && p0.body.summary.am === 20 && p0.body.summary.sectors === 2 && Object.values(p0.body.summary).slice(1).every(Number.isInteger), p0.body.summary);
  check('platform is phone or desktop, version is a string', ['phone', 'desktop'].includes(p0.body.platform) && typeof p0.body.version === 'string', p0.body);
  check('no Account: no Authorization header', !('authorization' in p0.headers));
  check('no gifts: no ack, no modal', acks(W).length === 0 && W.modals.length === 0);

  const st = makeStorage(); st.setItem('portsolace.account', JSON.stringify({ token: 'tok_signed_in', email: 'a@b.co' }));
  W = makeGiftsWorld({ storage: st, account: { state: { signedIn: true }, config: { apiBase: GIFTS_BASE } } });
  await W.Gifts.checkNow();
  check('signed in: Bearer token from Account\'s stored session', W.calls[0].headers.authorization === 'Bearer tok_signed_in', W.calls[0].headers);
  W = makeGiftsWorld({ storage: st, account: { state: { signedIn: false }, config: { apiBase: GIFTS_BASE } } });
  await W.Gifts.checkNow();
  check('a stored token while Account is signed out is not sent', W.calls.length === 1 && !('authorization' in W.calls[0].headers));
  W = makeGiftsWorld({ account: { state: { signedIn: false }, config: { apiBase: 'https://other.example.test/' } } });
  await W.Gifts.checkNow();
  check('uses Account\'s parsed apiBase (trailing slash dropped)', W.calls[0].url === 'https://other.example.test/presence', W.calls[0].url);

  // a gift is applied once, recorded, saved, acked and shown
  const g1 = gift('gft_AAAAAAAAAAAAAAAAAAAAAA', 25000, 75, 'Thanks for testing the gate.');
  W = makeGiftsWorld({ respond: c => (c.url.endsWith('/presence') ? { status: 200, json: { ok: true, gifts: [g1] } } : { status: 200, json: { ok: true, acked: 1 } }) });
  r = await W.Gifts.checkNow();
  const h1 = W.M.profile.entitlements.history.filter(h => h.grantId === g1.id);
  check('gift applied: credits and AM added through Meta with reason gift', W.M.profile.credits === 31000 && W.M.profile.am === 95 && W.M.log.some(l => l[0] === 'credits' && l[1] === 25000 && l[2] === 'gift') && W.M.log.some(l => l[0] === 'am' && l[1] === 75 && l[2] === 'gift'), W.M.log);
  check('history records {sku gift, grantId, mode gift, at, granted, note}', h1.length === 1 && h1[0].sku === 'gift' && h1[0].mode === 'gift' && h1[0].at === START && h1[0].granted.credits === 25000 && h1[0].granted.am === 75 && h1[0].note === g1.note, h1);
  check('profile saved after applying', W.M.saves >= 1);
  check('ack: POST /gifts/ack {playerId, ids:[id]}', acks(W).length === 1 && acks(W)[0].body.playerId === 'p_test_player_1' && JSON.stringify(acks(W)[0].body.ids) === JSON.stringify([g1.id]), acks(W).map(a => a.body));
  check('checkNow reports applied and acked', r.ok && r.acked && JSON.stringify(r.applied) === JSON.stringify([g1.id]), r);
  check('one modal: tag Port Authority, the crew title', W.modals.length === 1 && W.modals[0].tag === 'Port Authority' && W.modals[0].title === 'A gift from the Port Solace crew', W.modals.map(m => m.title));
  check('modal shows the amounts with the credit and Antimatter chips', W.nodes.some(n => n.className === 'chips' && /ic-credits[\s\S]*25000 cr/.test(n.innerHTML) && /ic-antimatter[\s\S]*75 AM/.test(n.innerHTML)) && W.modalText.textContent.includes(g1.note));
  r = await W.Gifts.checkNow();
  check('same gift delivered again: not re-applied, acked again, no second modal', W.M.profile.credits === 31000 && W.M.profile.am === 95 && W.M.profile.entitlements.history.filter(h => h.grantId === g1.id).length === 1 &&
    acks(W).length === 2 && JSON.stringify(r.already) === JSON.stringify([g1.id]) && W.modals.length === 1, r);

  // a reward from the Build the Ages reward center also carries a livery token and a title
  const g9 = { ...gift('gft_RRRRRRRRRRRRRRRRRRRRRR', 0, 120, 'Build the Ages reward: Builder of Ages.'), tokens: 1, title: 'Builder of Ages' };
  W = makeGiftsWorld({ respond: c => (c.url.endsWith('/presence') ? { status: 200, json: { ok: true, gifts: [g9] } } : { status: 200, json: { ok: true } }) });
  r = await W.Gifts.checkNow();
  const h9 = W.M.profile.entitlements.history.find(h => h.grantId === g9.id);
  check('reward gift: the AM, one livery token, and the title on its history entry', W.M.profile.am === 140 && W.M.profile.entitlements.tokens && W.M.profile.entitlements.tokens.livery === 1 && h9 && h9.title === 'Builder of Ages' && h9.granted.tokens === 1, { am: W.M.profile.am, tokens: W.M.profile.entitlements.tokens, h9 });
  check('reward gift: the modal shows the token and the title', W.nodes.some(n => n.className === 'chips' && /Livery token/.test(n.innerHTML) && /Builder of Ages/.test(n.innerHTML)));
  await W.Gifts.checkNow();
  check('reward gift delivered again: no second token', W.M.profile.entitlements.tokens.livery === 1 && W.M.profile.am === 140);
  const junk = { ...gift('gft_SSSSSSSSSSSSSSSSSSSSSS', 0, 1), tokens: 1e9, title: { not: 'text' } };
  W = makeGiftsWorld({ respond: c => (c.url.endsWith('/presence') ? { status: 200, json: { ok: true, gifts: [junk] } } : { status: 200, json: { ok: true } }) });
  await W.Gifts.checkNow();
  check('reward gift: tokens are capped and a title that is not text is dropped', W.M.profile.entitlements.tokens.livery === 10 && !W.M.profile.entitlements.history.find(h => h.grantId === junk.id).title);
  // a gift already in the history is acked but not applied
  const old = gift('gft_BBBBBBBBBBBBBBBBBBBBBB', 9000, 9);
  const g2 = gift('gft_CCCCCCCCCCCCCCCCCCCCCC', 0, 40, 'Second one');
  W = makeGiftsWorld({ history: [{ sku: 'gift', grantId: old.id, mode: 'gift', at: START - 5000, granted: { credits: 9000, am: 9 } }],
    respond: c => (c.url.endsWith('/presence') ? { status: 200, json: { ok: true, gifts: [old, g2] } } : { status: 200, json: { ok: true } }) });
  r = await W.Gifts.checkNow();
  check('already-applied gift: no credits, not recorded twice', W.M.profile.credits === 6000 && W.M.profile.entitlements.history.filter(h => h.grantId === old.id).length === 1);
  check('the new gift alongside it is applied (AM only)', W.M.profile.am === 60 && W.M.profile.entitlements.history.some(h => h.grantId === g2.id) && !W.M.log.some(l => l[0] === 'credits'), W.M.log);
  check('one ack carrying both the applied and the already-applied id', acks(W).length === 1 && [...acks(W)[0].body.ids].sort().join() === [g2.id, old.id].sort().join(), acks(W).map(a => a.body));
  check('the modal lists only the new gift', W.modals.length === 1 && W.nodes.filter(n => n.className === 'gift').length === 1);
  W = makeGiftsWorld({ history: [{ sku: 'gift', grantId: old.id }], respond: c => (c.url.endsWith('/presence') ? { status: 200, json: { ok: true, gifts: [old] } } : { status: 200, json: { ok: true } }) });
  await W.Gifts.checkNow();
  check('only already-applied gifts: acked, no modal', acks(W).length === 1 && W.modals.length === 0 && W.M.saves === 0);

  // ack fails, the next presence re-delivers: no double grant
  const g3 = gift('gft_DDDDDDDDDDDDDDDDDDDDDD', 1000, 5);
  let ackStatus = 500;
  W = makeGiftsWorld({ respond: c => (c.url.endsWith('/presence') ? { status: 200, json: { ok: true, gifts: [g3] } } : { status: ackStatus, json: ackStatus === 200 ? { ok: true } : { error: 'server' } }) });
  r = await W.Gifts.checkNow();
  check('ack failure: gift applied once, ack reported failed, id kept as unacked', !r.acked && W.M.profile.credits === 7000 && W.M.profile.am === 25 && W.Gifts.state.unacked.includes(g3.id), { r, st: W.Gifts.state });
  ackStatus = 200;
  r = await W.Gifts.checkNow();
  check('re-delivery after a failed ack: not applied again, acked now', r.acked && W.M.profile.credits === 7000 && W.M.profile.am === 25 && W.M.profile.entitlements.history.filter(h => h.grantId === g3.id).length === 1 && W.Gifts.state.unacked.length === 0 && W.modals.length === 1, { r, st: W.Gifts.state });
  W = makeGiftsWorld({ respond: c => (c.url.endsWith('/presence') ? { status: 200, json: { ok: true, gifts: [g3] } } : 'offline') });
  r = await W.Gifts.checkNow();
  check('an offline ack is silent and the gift stays applied once', r.ok && !r.acked && W.M.profile.credits === 7000);

  // lost ack, then the admin revokes: presence no longer offers the gift, but the next check-in still sends the ack
  const g4 = gift('gft_GGGGGGGGGGGGGGGGGGGGGG', 0, 3);
  let offer = [g4], ackOk = false;
  W = makeGiftsWorld({ respond: c => (c.url.endsWith('/presence') ? { status: 200, json: { ok: true, gifts: offer } } : ackOk ? { status: 200, json: { ok: true, acked: c.body.ids } } : 'offline') });
  r = await W.Gifts.checkNow();
  const h4 = () => W.M.profile.entitlements.history.find(h => h.grantId === g4.id);
  check('a new gift is recorded with acked:false until the ack succeeds', !r.acked && W.M.profile.am === 23 && h4() && h4().acked === false, h4());
  offer = []; ackOk = true;                                    // the admin revoked it: /presence returns nothing
  const savesBefore = W.M.saves;
  r = await W.Gifts.checkNow();
  check('lost ack + revoke: the next check-in (no gifts offered) re-sends the ack', acks(W).length === 2 && JSON.stringify(acks(W)[1].body.ids) === JSON.stringify([g4.id]) && r.acked, acks(W).map(a => a.body));
  check('after the ack the history entry is marked acked and saved; no second grant', h4().acked === true && W.M.saves > savesBefore && W.M.profile.am === 23 && W.Gifts.state.unacked.length === 0, { h: h4(), st: W.Gifts.state });
  await W.Gifts.checkNow();
  check('nothing outstanding: no further ack', acks(W).length === 2);

  // outstanding acks survive a reload: they come from the stored history, not only memory
  W = makeGiftsWorld({ history: [{ sku: 'gift', grantId: g4.id, mode: 'gift', at: START - 5000, granted: { credits: 0, am: 3 }, acked: false }],
    respond: c => (c.url.endsWith('/presence') ? { status: 200, json: { ok: true, gifts: [] } } : { status: 200, json: { ok: true, acked: [] } }) });
  r = await W.Gifts.checkNow();
  check('after a reload, a history gift still marked acked:false is acked on the first check-in', acks(W).length === 1 && JSON.stringify(acks(W)[0].body.ids) === JSON.stringify([g4.id]) && W.M.profile.entitlements.history[0].acked === true && W.M.profile.am === 20, acks(W).map(a => a.body));

  // a failed profile save: applied in memory, never acked, so the server keeps offering it
  const g5 = gift('gft_HHHHHHHHHHHHHHHHHHHHHH', 400, 0);
  let saveWorks = false;
  W = makeGiftsWorld({ respond: c => (c.url.endsWith('/presence') ? { status: 200, json: { ok: true, gifts: [g5] } } : { status: 200, json: { ok: true, acked: c.body.ids } }) });
  W.M.save = function () { this.saves++; return saveWorks; };
  r = await W.Gifts.checkNow();
  check('save failed (storage full): the gift is not acked', acks(W).length === 0 && r.saved === false && !r.acked && W.Gifts.state.unacked.includes(g5.id) && W.M.profile.credits === 6400, { r, st: W.Gifts.state });
  r = await W.Gifts.checkNow();
  check('still failing: re-offered, not granted twice, still not acked', acks(W).length === 0 && W.M.profile.credits === 6400 && W.M.profile.entitlements.history.filter(h => h.grantId === g5.id).length === 1, { r });
  saveWorks = true;
  r = await W.Gifts.checkNow();
  check('once a save succeeds the gift is acked', acks(W).length === 1 && JSON.stringify(acks(W)[0].body.ids) === JSON.stringify([g5.id]) && r.acked && W.M.profile.credits === 6400 && W.Gifts.state.unacked.length === 0, { r, st: W.Gifts.state });

  // the note is untrusted: text only
  const evil = '<img src=x onerror="alert(1)"><b>bold</b>';
  W = makeGiftsWorld({ respond: c => (c.url.endsWith('/presence') ? { status: 200, json: { ok: true, gifts: [gift('gft_EEEEEEEEEEEEEEEEEEEEEE', 10, 0, evil), gift('gft_FFFFFFFFFFFFFFFFFFFFFF', 0, 1, 'plain')] } } : { status: 200, json: {} }) });
  await W.Gifts.checkNow();
  const noteNode = W.nodes.find(n => n.className === 'gift-note' && n._text === evil);
  check('a note with HTML is set through textContent, verbatim', !!noteNode && noteNode.textSets.includes(evil));
  check('no innerHTML write and no modal option carries the note', W.nodes.every(n => n.htmlSets.every(h => !h.includes('<img') && !h.includes('<b>'))) && W.modals.every(m => !JSON.stringify(m).includes('onerror')));
  check('two gifts at once: one modal listing both', W.modals.length === 1 && W.nodes.filter(n => n.className === 'gift').length === 2);

  // TREASURY.md: an hours gift becomes this city's money, max(hours * 60 * totalRate, hours * 5000 * priceMul)
  const one = g => c => (c.url.endsWith('/presence') ? { status: 200, json: { ok: true, gifts: [g] } } : { status: 200, json: { ok: true } });
  const gh = { ...gift('gft_HOURSHOURSHOURSHOURS01', 0, 30, 'From your Treasury'), hours: 12.5 };
  W = makeGiftsWorld({ rate: 400, priceMul: Math.pow(1.15, 2), respond: one(gh) });
  r = await W.Gifts.checkNow();
  const hh = W.M.profile.entitlements.history.find(h => h.grantId === gh.id);
  check('hours gift: 12.5 hours at 400 cr/min are 300,000 credits (the income beats the region floor)', W.M.profile.credits === 6000 + 300000 && W.M.log.some(l => l[0] === 'credits' && l[1] === 300000 && l[2] === 'gift') && W.M.profile.am === 50, W.M.log);
  check('hours gift: recorded once with granted {credits, am, hours} and acked', hh && hh.granted.credits === 300000 && hh.granted.hours === 12.5 && hh.granted.am === 30 && acks(W).length === 1 && r.acked, hh);
  await W.Gifts.checkNow();
  check('hours gift delivered again: no second payment', W.M.profile.credits === 306000);
  W = makeGiftsWorld({ rate: 0, priceMul: Math.pow(1.15, 2), respond: one({ ...gift('gft_HOURSHOURSHOURSHOURS02', 0, 0), hours: 2, note: 'From your Treasury' }) });
  await W.Gifts.checkNow();
  check('hours gift for a city with no income yet: the floor, 2 h x 5,000 x 1.15^2 = 13,225', W.M.profile.credits === 6000 + 13225, W.M.profile.credits);
  W = makeGiftsWorld({ rate: 100, respond: one({ ...gift('gft_HOURSHOURSHOURSHOURS03', 0, 0), hours_tenths: 25 }) });
  await W.Gifts.checkNow();
  check('hours read from hours_tenths too (25 = 2.5 h): max(15,000, 12,500)', W.M.profile.credits === 6000 + 15000, W.M.profile.credits);
  W = makeGiftsWorld({ rate: 100, respond: one({ ...gift('gft_HOURSHOURSHOURSHOURS04', 0, 0), hours: -5 }) });
  await W.Gifts.checkNow();
  check('negative hours pay nothing', W.M.profile.credits === 6000);
  // the HUD's hook: a Bring here the page asked for, then a Treasury gift that came on its own (after a reload)
  const seen = [];
  W = makeGiftsWorld({ rate: 400, respond: one(gh) });
  W.Gifts.ui.arrived = info => { seen.push(info); return true; };
  W.Gifts.expect(gh.id);
  await W.Gifts.checkNow();
  check('a Bring here the page asked for goes to Gifts.ui.arrived as the player\'s own (kind treasury, asked), no gift box', seen.length === 1 && seen[0].kind === 'treasury' && seen[0].asked === true && seen[0].credits === 300000 && seen[0].am === 30 && W.modals.length === 0, seen);
  W = makeGiftsWorld({ rate: 400, respond: one(gh) });
  W.Gifts.ui.arrived = info => { seen.push(info); return true; };
  await W.Gifts.checkNow();
  check('a Treasury gift nobody waited for still reaches the hook (asked false), no gift box', seen.length === 2 && seen[1].kind === 'treasury' && seen[1].asked === false && W.modals.length === 0, seen[1]);
  W = makeGiftsWorld({ rate: 400, respond: one(gh) });
  await W.Gifts.checkNow();
  check('without the hook a Treasury gift keeps the gift box, its credits on the chips', W.modals.length === 1 && W.nodes.some(n => n.className === 'chips' && /300000 cr/.test(n.innerHTML)));

  // TREASURY.md: an items gift (keepsakes) gets what each sku grants today, through Store.grantItems, without the sku's Antimatter
  const gk = { ...gift('gft_KEEPSAKEKEEPSAKEKEEP01', 0, 0, 'A keepsake from your Treasury'), items: ['sector_pass', 'founder'] };
  const shown = [];
  W = makeGiftsWorld({ withStore: true, respond: one(gk) });
  W.Gifts.ui.arrived = info => { shown.push(info); return true; };
  r = await W.Gifts.checkNow();
  const kh = id => W.M.profile.entitlements.history.find(h => h.grantId === `${gk.id}:${id}`);
  check('items gift: the Sector Pass unlocks every sector and is owned', W.M.log.some(l => l[0] === 'unlockAll') && W.M.hasEntitlement('sector_pass') && kh('sector_pass') && kh('sector_pass').mode === 'keepsake', W.M.log);
  check('items gift: the Founder keepsake brings the livery and the title, not the pack\'s 100 Antimatter', W.M.hasEntitlement('founder') && kh('founder').livery === 'founder' && kh('founder').title === 'Founder' && W.M.profile.am === 20 && W.M.profile.credits === 6000, kh('founder'));
  const gkh = W.M.profile.entitlements.history.find(h => h.grantId === gk.id);
  check('items gift: the gift itself is recorded with its items and acked', gkh && gkh.mode === 'gift' && JSON.stringify(gkh.granted.items) === JSON.stringify(['sector_pass', 'founder']) && acks(W).length === 1 && r.acked && !W.Gifts.state.unacked.length, gkh);
  check('items gift: shown through the hook as a keepsake, by name, no gift box', shown.length === 1 && shown[0].kind === 'keepsake' && shown[0].names.join() === 'Sector Pass,Founder\'s Charter' && W.modals.length === 0, shown);
  await W.Gifts.checkNow();
  check('items gift delivered again: nothing granted twice', W.M.log.filter(l => l[0] === 'unlockAll').length === 1 && W.M.profile.entitlements.history.filter(h => h.sku === 'founder').length === 1);
  W = makeGiftsWorld({ withStore: true, history: [{ sku: 'founder', grantId: 'cs_old_founder' }], respond: one({ ...gift('gft_KEEPSAKEKEEPSAKEKEEP02', 0, 0, 'A keepsake from your Treasury'), items: ['founder'] }) });
  W.M.profile.entitlements.owned.founder = true;
  W.Gifts.ui.arrived = info => { shown.push(info); return true; };
  r = await W.Gifts.checkNow();
  check('a keepsake this city already owns: nothing granted, nothing shown, still acked', shown.length === 1 && W.modals.length === 0 && W.M.profile.entitlements.history.filter(h => h.sku === 'founder').length === 1 && r.acked);
  W = makeGiftsWorld({ respond: one({ ...gift('gft_KEEPSAKEKEEPSAKEKEEP03', 0, 0), items: 'liveries,Founder,<x>,liveries' }) });
  await W.Gifts.checkNow();
  const lh = W.M.profile.entitlements.history.find(h => h.grantId === 'gft_KEEPSAKEKEEPSAKEKEEP03:liveries');
  check('without store.js: items from a comma list, junk ids dropped, the six sector liveries granted', lh && Array.isArray(lh.liveries) && lh.liveries.length === 6 && !W.M.hasEntitlement('Founder') && W.M.profile.entitlements.history.filter(h => h.mode === 'keepsake').length === 1, W.M.profile.entitlements.history);
  check('without the hook a keepsake keeps the gift box and names it on a chip', W.modals.length === 1 && W.nodes.some(n => n.className === 'chips' && /Sector Liveries/.test(n.innerHTML)), W.nodes.filter(n => n.className === 'chips').map(n => n.innerHTML));

  // Release 1233: gifts from the admin portal, up to 1e12 credits, 1e9 Antimatter, 1e6 medals, hours of income and packs
  const chipsOf = X => X.nodes.filter(n => n.className === 'chips').map(n => n.innerHTML + ' ' + n.textContent).join(' ');
  const army = () => { const b = { on: true, medals: 0, addMedals(n) { b.medals += n; return b.medals; }, word: (k, d) => d, giftArrived: () => true }; return b; };
  let bt = army();
  W = makeGiftsWorld({ battle: bt, respond: one({ ...gift('gft_BIGBIGBIGBIGBIGBIG0001', 1e12, 1e9, 'Enjoy'), medals: 1e6 }) });
  r = await W.Gifts.checkNow();
  check('presence says it applies big gifts, and medals in a game with battles', JSON.stringify(W.calls[0].body.accepts) === JSON.stringify(['tokens', 'title', 'hours', 'items', 'big', 'medals']), W.calls[0].body.accepts);
  check('big gift: a trillion credits, a billion Antimatter and a million medals are applied in full and acked', W.M.profile.credits === 6000 + 1e12 && W.M.profile.am === 20 + 1e9 && bt.medals === 1e6 && acks(W).length === 1 && r.acked, W.M.log);
  check('big gift: the gift box names all three amounts', W.modals.length === 1 && /1000000000000 cr/.test(chipsOf(W)) && /1000000000 AM/.test(chipsOf(W)) && /1,000,000 Medals/.test(chipsOf(W)), chipsOf(W));
  await W.Gifts.checkNow();
  check('big gift delivered again: nothing twice; the next check-in reports the wallet above a trillion', W.M.profile.credits === 6000 + 1e12 && bt.medals === 1e6 && W.calls.filter(c => c.url.endsWith('/presence'))[1].body.summary.credits === 6000 + 1e12);
  bt = army();
  W = makeGiftsWorld({ battle: bt, respond: one({ ...gift('gft_BIGBIGBIGBIGBIGBIG0002', 5e12, 5e9), medals: 5e6 }) });
  await W.Gifts.checkNow();
  check('above a ceiling (the worker refuses it): held to the ceiling', W.M.profile.credits === 6000 + 1e12 && W.M.profile.am === 20 + 1e9 && bt.medals === 1e6, W.M.log);
  W = makeGiftsWorld({ rate: 1e6, respond: one({ ...gift('gft_BIGBIGBIGBIGBIGBIG0003', 0, 0), hours: 10000 }) });
  await W.Gifts.checkNow();
  check('10,000 hours at a million credits a minute pay 600 billion, not the old billion', W.M.profile.credits === 6000 + 6e11 && /600000000000 cr/.test(chipsOf(W)), W.M.log);
  W = makeGiftsWorld({ rate: 1e7, respond: one({ ...gift('gft_BIGBIGBIGBIGBIGBIG0004', 1e12, 0), hours: 10000 }) });
  await W.Gifts.checkNow();
  check('hours pay at most a trillion, on top of the credits; the gift box shows the sum', W.M.profile.credits === 6000 + 2e12 && /2000000000000 cr/.test(chipsOf(W)), W.M.log);
  bt = army();
  W = makeGiftsWorld({ battle: bt, respond: one({ ...gift('gft_BIGBIGBIGBIGBIGBIG0005', 0, 0), medals: 250 }) });
  W.Gifts.ui.arrived = () => true;
  await W.Gifts.checkNow();
  check('a gift of medals alone is added and shown in the gift box', bt.medals === 250 && W.modals.length === 1 && /250 Medals/.test(chipsOf(W)), chipsOf(W));
  // packs: owned at once, named in the gift box; the owner's packs are no Treasury notice
  const told = [], packGift = (n, note, items) => ({ ...gift('gft_PACKPACKPACKPACKPACK0' + n, 0, 0, note), items });
  W = makeGiftsWorld({ withStore: true, withPacks: true, respond: one(packGift(1, 'For you', ['pack_ocean'])) });
  W.Gifts.ui.arrived = info => { told.push(info); return true; };
  r = await W.Gifts.checkNow();
  const Pk = vm.runInContext('Packs', W.ctx), ocean = Pk.itemName('pack_ocean');
  check('a pack gift: the pack is owned, the gift box names it and carries the note, no Treasury notice', Pk.owned('ocean') && W.modals.length === 1 && !told.length && chipsOf(W).includes(ocean) && W.nodes.some(n => n.className === 'gift-note' && n._text === 'For you') && r.acked, { ocean, chips: chipsOf(W), told });
  const six = ['pack_ocean', 'pack_jade', 'pack_imperial', 'sector_pass', 'founder', 'liveries'];
  W = makeGiftsWorld({ withStore: true, withPacks: true, respond: one(packGift(2, '', six)) });
  await W.Gifts.checkNow();
  check('six packs and keepsakes: six chips, all owned', (chipsOf(W).match(/rchip rose/g) || []).length === 6 && six.every(i => W.M.hasEntitlement(i)), chipsOf(W));
  W = makeGiftsWorld({ withStore: true, withPacks: true, respond: one(packGift(3, 'A keepsake from your Treasury', ['pack_ocean'])) });
  W.Gifts.ui.arrived = info => { told.push(info); return true; };
  await W.Gifts.checkNow();
  check('the same pack passed on by the account (its own note) is a Treasury notice, no gift box', told.length === 1 && told[0].kind === 'keepsake' && told[0].names.join() === ocean && W.modals.length === 0, told);
  W = makeGiftsWorld({ withStore: true, withPacks: true, respond: one(packGift(4, 'For you', ['pack_ocean'])) });
  W.M.profile.entitlements.owned.pack_ocean = true;
  W.Gifts.ui.arrived = info => { told.push(info); return true; };
  r = await W.Gifts.checkNow();
  check('a gift of only packs this game already has shows nothing and is still acked', told.length === 1 && W.modals.length === 0 && r.acked);
  W = makeGiftsWorld();
  W.M.profile.credits = 5e15; W.M.profile.am = 3e12; W.M.profile.sectors.home.level = 1e15;
  await W.Gifts.checkNow();
  let sm = W.calls[0].body.summary;
  check('the summary reports a wallet above a trillion as it is; the level still stops at 1e12', sm.credits === 5e15 && sm.am === 3e12 && sm.level === 1e12, sm);
  W = makeGiftsWorld(); W.M.profile.credits = 9e16; W.M.profile.am = 9e16;
  await W.Gifts.checkNow(); sm = W.calls[0].body.summary;
  check('...and credits and Antimatter stop at 9e15', sm.credits === 9e15 && sm.am === 9e15, sm);

  // unconfigured, offline, no player id: no requests or silence
  W = makeGiftsWorld({ apiBase: '' });
  r = await W.Gifts.checkNow();
  W.Gifts.init(); await settle();
  check('no apiBase: no requests at all (checkNow and init)', W.calls.length === 0 && !r.ok && r.why === 'unconfigured', r);
  W = makeGiftsWorld({ apiBase: 'not a url' });
  await W.Gifts.checkNow();
  check('a non-http apiBase counts as unconfigured', W.calls.length === 0);
  W = makeGiftsWorld({ respond: () => 'offline' });
  let threw = null;
  try { r = await W.Gifts.checkNow(); } catch (e) { threw = e; }
  check('offline presence fails silently', !threw && !r.ok && r.why === 'offline' && W.Gifts.state.lastOk === false && W.modals.length === 0, r);
  W = makeGiftsWorld({ respond: () => ({ status: 200, json: { ok: true, gifts: [{ id: '<x>', credits: 5 }, null, 'gft_x'] } }) });
  await W.Gifts.checkNow();
  check('malformed gift entries are ignored and never acked', W.M.profile.credits === 6000 && acks(W).length === 0);
  W = makeGiftsWorld({ playerId: 'short' });
  await W.Gifts.checkNow();
  check('an invalid player id sends nothing', W.calls.length === 0);

  // cadence: boot, then on becoming visible after 10+ minutes hidden
  W = makeGiftsWorld();
  W.Gifts.init(); await settle();
  check('init sends presence on boot', presences(W).length === 1 && W.Gifts.state.started);
  W.Gifts.init(); await settle();
  check('init is idempotent', presences(W).length === 1);
  W.visibility(true); W.clock.now += 2 * MIN; W.visibility(false); await settle();
  check('visible again after 2 minutes hidden: no extra check-in', presences(W).length === 1);
  W.visibility(true); W.clock.now += 11 * MIN; W.visibility(false); await settle();
  check('visible again after 11 minutes hidden: one check-in', presences(W).length === 2);
}

// ------------------------------------------------------------ js/store.js: the Treasury and the Specials (TREASURY.md section 6)
// store.js alone in a vm with a stub Meta, Account, Gifts and Sim, and a fake fetch for the store Worker.
function makeStoreWorld(o = {}) {
  const storage = makeStorage(), calls = [], events = [];
  const M = {
    profile: { playerId: 'p_test_player_1', credits: 1000, am: 10, entitlements: { owned: {}, history: [] } }, log: [],
    addAM(n, r) { this.profile.am += n; this.log.push(['am', n, r]); return this.profile.am; },
    addCredits(n, r) { this.profile.credits += n; this.log.push(['credits', n, r]); return this.profile.credits; },
    totalRate: () => o.rate || 0,
    unlockAllSectors(r) { this.log.push(['unlockAll', r]); return []; },
    grantEntitlement(sku, p) { this.profile.entitlements.history.push({ sku, ...p }); this.profile.entitlements.owned[sku] = true; return true; },
    hasEntitlement(sku) { return !!this.profile.entitlements.owned[sku]; },
  };
  const Account = {
    available: true, state: { signedIn: !!o.signedIn },
    async deposit(b) { calls.push(['deposit', b]); return o.deposit ? o.deposit(b, calls) : { ok: false, code: 'offline' }; },
    async withdraw(b) { calls.push(['withdraw', b]); return o.withdraw ? o.withdraw(b, calls) : { ok: true, giftId: 'gft_WITHDRAWWITHDRAW0001', withdrawn: { gold: b.gold, hours: b.hours }, treasury: { gold: 0, hours: 0, items: [] } }; },
    async treasury() { calls.push(['treasury']); return { ok: true, gold: 5, hours: 1.5, items: ['founder'], log: [] }; },
  };
  const Gifts = { checks: [], expected: [], checkNow(a) { calls.push(['presence', a || null]); return Promise.resolve({ ok: true }); }, expect(id) { this.expected.push(id); } };
  const Sim = { state: { level: o.level || 4 }, regionIndex: () => o.region || 0, priceMul: () => Math.pow(1.15, o.region || 0), emit: (e, d) => events.push([e, d]) };
  const fetch = async (url, init) => {
    calls.push(['fetch', url, init && init.body ? JSON.parse(init.body) : null]);
    const r = o.fetch ? o.fetch(url, init) : { status: 404, json: { error: 'not-found' } };
    return { ok: r.status >= 200 && r.status < 300, status: r.status, json: async () => r.json };
  };
  const doc = { readyState: 'complete', body: null, addEventListener() {}, querySelector: sel => (sel === 'meta[name="portsolace-store"]' && o.tag ? { getAttribute: () => JSON.stringify(o.tag) } : null) };
  const ctx = vm.createContext({ console, localStorage: storage, Meta: M, Account, Gifts, Sim, fetch, document: doc, setTimeout, clearTimeout });
  ctx.window = ctx;
  if (o.override) storage.setItem('portsolace.store', JSON.stringify(o.override));
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'store.js'), 'utf8'), ctx, { filename: 'store.js' });
  const Store = vm.runInContext('Store', ctx);
  Store.configure({ latencyMs: 0 });
  Store.ui.confirm = async req => { calls.push(['confirm', req]); return true; };
  Store.on('purchase', d => events.push(['store', d]));
  return { Store, M, calls, events, Gifts, Account, storage };
}

async function testTreasuryStore() {
  sec('19. Treasury and Specials (js/store.js, TREASURY.md section 6)');
  const deposits = W => W.calls.filter(c => c[0] === 'deposit');
  // signed out: as before, this world only
  let W = makeStoreWorld();
  let r = await W.Store.purchase('am_140');
  check('signed out: a sandbox purchase applies here as before, no deposit', r.ok && W.M.profile.am === 150 && !deposits(W).length && !r.treasury, r);
  // signed in, the deposit succeeds: nothing applied here, the HUD hears treasury:true
  W = makeStoreWorld({ signedIn: true, deposit: b => ({ ok: true, deposited: { gold: 140, hours: 0, items: [] }, treasury: { gold: 140, hours: 0, items: [] } }) });
  r = await W.Store.purchase('am_140');
  const dep = deposits(W)[0];
  check('signed in: the purchase goes into the Treasury and nothing is applied here', r.ok && r.treasury === true && r.deposited.gold === 140 && W.M.profile.am === 10 && r.balance.gold === 140, r);
  check('deposit body: game, playerId and the sandbox grant (sku, id)', dep && dep[1].game === 'portsolace' && dep[1].playerId === 'p_test_player_1' && dep[1].sandbox && dep[1].sandbox.sku === 'am_140' && /^sandbox-[0-9a-f-]{36}$/.test(dep[1].sandbox.id) && !dep[1].sessionId, dep && dep[1]);
  check('a presence check-in runs before the deposit (it links this city to the account)', W.calls.findIndex(c => c[0] === 'presence') >= 0 && W.calls.findIndex(c => c[0] === 'presence') < W.calls.findIndex(c => c[0] === 'deposit'));
  check('the deposited grant is recorded in the profile (sku treasury), so it is never applied here later', W.M.profile.entitlements.history.some(h => h.sku === 'treasury' && h.grantId === r.grantId && h.bought === 'am_140'));
  check('Sim purchase event carries treasury and deposited', W.events.some(e => e[0] === 'purchase' && e[1].treasury && e[1].deposited.gold === 140));
  // signed in, the deposit fails: applied here exactly as before (a paid purchase is never lost)
  W = makeStoreWorld({ signedIn: true, deposit: () => ({ ok: false, code: 'offline' }) });
  r = await W.Store.purchase('am_140');
  check('deposit fails: applied here as before', r.ok && !r.treasury && W.M.profile.am === 150 && deposits(W).length === 1, r);
  W = makeStoreWorld({ signedIn: true, deposit: (b, calls) => (calls.filter(c => c[0] === 'deposit').length < 2 ? { ok: false, code: 'not-your-player', status: 403 } : { ok: true, deposited: { gold: 140, hours: 0, items: [] }, treasury: { gold: 140, hours: 0, items: [] } }) });
  r = await W.Store.purchase('am_140');
  check('403 not-your-player: one more check-in, one more try, then the Treasury', r.treasury && deposits(W).length === 2 && W.calls.filter(c => c[0] === 'presence').length === 2 && W.M.profile.am === 10, W.calls.map(c => c[0]));
  // a keeper into the Treasury counts as owned at once
  W = makeStoreWorld({ signedIn: true, deposit: () => ({ ok: true, deposited: { gold: 0, hours: 0, items: ['sector_pass'] }, treasury: { gold: 0, hours: 0, items: ['sector_pass'] } }) });
  r = await W.Store.purchase('sector_pass');
  check('a Sector Pass deposited: owned here at once, not bought twice, no local unlock', r.treasury && W.Store.owned('sector_pass') && !W.M.log.some(l => l[0] === 'unlockAll') && (await W.Store.purchase('sector_pass')).error === 'already-owned');
  // Specials: signed out, a special applies its own content, not its sku's
  const offer = { id: 'frontier', title: 'Frontier Supply', blurb: 'x', badge: 'Grows with your region', sku: 'am_140', priceCents: 499, priceLabel: '$4.99', content: { gold: 40, hours: 10, items: [] }, endsAt: null };
  W = makeStoreWorld({ rate: 100, region: 2 });
  r = await W.Store.purchase('am_140', { offer });
  check('signed out: a special brings its content: 40 Antimatter and 10 hours (max(60,000, 10 x 5,000 x 1.15^2 = 66,125))', r.ok && W.M.profile.am === 50 && W.M.profile.credits === 1000 + 66125 && r.offer === 'frontier' && r.title === 'Frontier Supply', { r, M: W.M.profile });
  check('the special is recorded on its sku with the offer id', W.M.profile.entitlements.history.some(h => h.sku === 'am_140' && h.offer === 'frontier' && h.grantId === r.grantId));
  check('the confirm shows the special\'s title, price and content', W.calls.some(c => c[0] === 'confirm' && c[1].title === 'Frontier Supply' && c[1].priceLabel === '$4.99' && c[1].content.hours === 10 && c[1].offer === 'frontier'));
  W = makeStoreWorld({ signedIn: true, deposit: b => ({ ok: true, deposited: { gold: 40, hours: 10, items: [] }, treasury: { gold: 40, hours: 10, items: [] } }) });
  r = await W.Store.purchase('am_140', { offer });
  check('signed in: a special deposits with its offer id', r.treasury && deposits(W)[0][1].sandbox.offer === 'frontier' && W.M.profile.am === 10 && r.deposited.hours === 10, deposits(W)[0]);
  check('an ended or unknown special is refused before any purchase', (await W.Store.purchase('am_140', { offer: { ...offer, endsAt: 5 } })).error === 'offer-unavailable' && (await W.Store.purchase('am_140', { offer: { ...offer, sku: 'nope' } })).error === 'unknown-offer');
  // the hours conversion
  W = makeStoreWorld({ rate: 400, region: 0 });
  check('hoursToMoney: max(hours x 60 x rate, hours x 5,000 x priceMul)', W.Store.hoursToMoney(12.5) === 300000 && makeStoreWorld({ rate: 0, region: 7 }).Store.hoursToMoney(2) === Math.round(2 * 5000 * Math.pow(1.15, 7)));
  // /offers: only where a store Worker answers this build
  W = makeStoreWorld({ override: { mode: 'sandbox' } });
  r = await W.Store.offers();
  check('a sandbox with no store Worker of its own fetches no specials', !r.ok && r.why === 'no-backend' && !W.calls.some(c => c[0] === 'fetch'));
  W = makeStoreWorld({ tag: { mode: 'stripe', apiBase: 'https://store.example.test' }, override: { mode: 'sandbox' } });
  check('a sandbox forced over a live page (local testing) fetches none either', !(await W.Store.offers()).ok && !W.calls.some(c => c[0] === 'fetch'));
  W = makeStoreWorld({ tag: { mode: 'sandbox', apiBase: 'https://store-staging.example.test' }, level: 5, region: 1,
    fetch: () => ({ status: 200, json: { offers: [offer, { ...offer, id: 'bad', sku: 'no_such_sku' }, { ...offer, id: 'empty', content: {} }, { ...offer, id: 'keep', sku: 'founder' }] } }) });
  r = await W.Store.offers();
  const of = W.calls.find(c => c[0] === 'fetch');
  check('a staging sandbox asks GET /offers?game&playerId&level&region&rank (rank since the one-time offers, OFFERS.md 6)', of && of[1] === 'https://store-staging.example.test/offers?game=portsolace&playerId=p_test_player_1&level=5&region=1&rank=1', of && of[1]);
  check('offers: unknown skus, empty content and keepers are dropped; the rest normalised', r.ok && r.offers.length === 1 && r.offers[0].id === 'frontier' && r.offers[0].content.hours === 10 && r.offers[0].priceLabel === '$4.99', r.offers);
  await W.Store.offers();
  check('a second ask within 30 s answers from memory', W.calls.filter(c => c[0] === 'fetch').length === 1);
  W = makeStoreWorld({ tag: { mode: 'stripe', apiBase: 'https://store.example.test' }, fetch: () => ({ status: 500, json: { error: 'server' } }) });
  r = await W.Store.offers();
  check('offers: a failing store Worker is a quiet failure', !r.ok && r.offers.length === 0);
  // Bring here
  W = makeStoreWorld({ signedIn: true });
  r = await W.Store.withdraw(12.7, 2.46);
  const wd = W.calls.find(c => c[0] === 'withdraw');
  check('withdraw: whole gold, hours to a tenth (2.5), game, playerId and a requestId', r.ok && wd[1].gold === 12 && wd[1].hours === 2.5 && wd[1].game === 'portsolace' && wd[1].playerId === 'p_test_player_1' && /^wd-/.test(wd[1].requestId), wd && wd[1]);
  check('withdraw: the gift is expected and a check-in follows', W.Gifts.expected.includes('gft_WITHDRAWWITHDRAW0001') && W.calls.some(c => c[0] === 'presence' && c[1] && c[1].again));
  let n = 0;
  W = makeStoreWorld({ signedIn: true, withdraw: b => (++n === 1 ? { ok: false, code: 'offline' } : { ok: true, giftId: 'gft_WITHDRAWWITHDRAW0002', duplicate: true }) });
  r = await W.Store.withdraw(5, 0);
  const wds = W.calls.filter(c => c[0] === 'withdraw');
  check('withdraw: a lost answer is retried with the same requestId', r.ok && wds.length === 2 && wds[0][1].requestId === wds[1][1].requestId);
  check('withdraw: nothing asked, nothing sent', (await W.Store.withdraw(0, 0)).why === 'nothing');
  W = makeStoreWorld();
  check('withdraw signed out: refused', (await W.Store.withdraw(5, 0)).why === 'signed-out');
  // Restore: /entitlements also lists grants already deposited. Signed in, nothing it lists is applied here: each goes to the
  // Treasury, whose deposit is idempotent by session (duplicate = already there); a failed deposit waits for the next restore.
  const listed = { status: 200, json: { grants: [{ grantId: 'cs_test_deposited_1', sku: 'am_140', at: 1 }, { grantId: 'cs_test_unclaimed_2', sku: 'am_50', at: 2 }] } };
  const stripeTag = { mode: 'stripe', apiBase: 'https://store.example.test' };
  W = makeStoreWorld({ tag: stripeTag, signedIn: true, fetch: () => listed,
    deposit: b => (b.sessionId === 'cs_test_deposited_1' ? { ok: true, duplicate: true, treasury: { gold: 190, hours: 0, items: [] } } : { ok: true, deposited: { gold: 50, hours: 0, items: [] }, treasury: { gold: 190, hours: 0, items: [] } }) });
  r = await W.Store.restore();
  check('restore signed in: no listed grant is applied here (one already deposited, one deposited now)', r.ok && r.applied.length === 0 && r.deposited.length === 2 && r.deposited.filter(x => !x.duplicate).length === 1 && W.M.profile.am === 10, r);
  check('restore signed in: both are recorded, so the next restore asks nothing', W.M.profile.entitlements.history.filter(h => h.sku === 'treasury').length === 2 && (await W.Store.restore()).deposited.length === 0 && deposits(W).length === 2);
  W = makeStoreWorld({ tag: stripeTag, signedIn: true, fetch: () => listed, deposit: () => ({ ok: false, code: 'offline' }) });
  r = await W.Store.restore();
  check('restore signed in, the Treasury down: nothing applied here, the grants wait for the next restore', r.ok && r.applied.length === 0 && r.waiting === 2 && W.M.profile.am === 10 && !W.M.profile.entitlements.history.length, r);
  W = makeStoreWorld({ tag: stripeTag, fetch: () => listed });
  r = await W.Store.restore();
  check('restore signed out: applied here as before', r.ok && r.applied.length === 2 && W.M.profile.am === 10 + 140 + 50 && !deposits(W).length, r);
}

// Port Solace: its own copies of the battle core, its content and the game's battle.js (no build step)
const BATTLE_SRC = (() => {
  const files = ['battle-core.js', 'battle-data.js', 'battle.js'].map(x => path.join(ROOT, x));
  if (!files.every(x => fs.existsSync(x))) return null;
  return files.map(x => ({ f: path.basename(x), code: fs.readFileSync(x, 'utf8') }));
})();
// the seven worlds' name lists are checked by buildtheages tools/battle-validate.mjs, which does not read Port Solace's
function testRivalNames() {
  sec('Battles: the rival names');
  const ctx = vm.createContext({ console });
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'battle-data.js'), 'utf8'), ctx, { filename: 'battle-data.js' });
  const { towns, leaders } = vm.runInContext('BATTLE.rivals', ctx), low = a => a.map(n => n.toLowerCase());
  const twice = a => a.filter((n, i) => a.indexOf(n) !== i);
  const people = leaders.map(n => n.replace(/^(Commander|Captain|Overseer|Station Master) /, ''));
  check('at least 60 stations and 40 leaders, as in the seven worlds', towns.length >= 60 && leaders.length >= 40, { towns: towns.length, leaders: leaders.length });
  check('no rival name twice: stations, leaders, or one person under two ranks', !twice(low(towns.concat(leaders))).length && !twice(low(people)).length, twice(low(towns.concat(leaders, people))));
  check('every leader has a rank, a first name and a surname, in 26 characters at most', leaders.every((n, i) => n !== people[i] && /^\S+ \S+$/.test(people[i]) && n.length <= 26), leaders.filter((n, i) => n === people[i] || !/^\S+ \S+$/.test(people[i]) || n.length > 26));
}
function testLiveOpsSprint() {
  sec('LiveOps 6. The sprint race: two hours against five computer towns, clock-safe, prizes capped');
  const W = liveWorld(), L = W.L, M = W.Meta, p = M.profile, tick = ms => { W.clock.now += ms; W.tickL(); };
  check('a race can start once the calendar is open', L.canSprint().ok && L.sprint().left === 3 && !L.sprint().run);
  const st = L.startSprint(), lvl = W.Sim.state.level;
  check('a race starts with a goal by town level and ends in two hours', st.ok && st.goal === L.SPRINT.base + L.SPRINT.per * (lvl - 1) && st.endsAt === W.clock.now + 2 * HOUR && L.sprint().left === 2, st);
  const run = L.sprint().run;
  check('five rivals, every one labelled a computer town, and the player', run.field.length === 6 && run.field.filter(x => x.computer).length === 5 && run.field.filter(x => x.you).length === 1, run.field);
  check('a second race cannot start while one runs', L.startSprint().why === 'running');
  p.stats.servedTotal += 10; tick(5000);
  check('ships served while the game runs count', L.sprint().run.prog === 10, L.sprint().run.prog);
  p.stats.servedTotal += 100; tick(5 * MIN);
  check('ships served across a gap of five minutes count for one minute of it (100 -> 20)', L.sprint().run.prog === 30, L.sprint().run.prog);
  const at = W.clock.now; W.clock.now -= HOUR; p.stats.servedTotal += 50; W.tickL(); W.clock.now += 1000; p.stats.servedTotal += 50; W.tickL();
  check('a clock set back counts nothing', L.sprint().run.prog === 30, L.sprint().run.prog);
  W.clock.now = at + 2000; p.stats.servedTotal += 5; W.tickL();
  check('...and counts again once it passes the last moment seen', L.sprint().run.prog === 35, L.sprint().run.prog);
  const ev0 = p.liveops.week.extra, c0 = L.claimable();
  p.stats.servedTotal += 500; tick(5000);
  const done = L.sprint().run;
  const ahead = L.rivalsOf(p.liveops.sprint.run).filter(x => x.finishAt < done.finishedAt).length;
  check('reaching the goal ends the race; the place counts the computer towns that finished first', done.done && done.prog === done.goal && done.place === 1 + ahead && done.ready, done);
  check('finishing adds to the week\'s event and leaves one prize to claim', p.liveops.week.extra === ev0 + 5 && L.claimable() === c0 + 1, { extra: p.liveops.week.extra - ev0 });
  const cr = W.Sim.state.credits, g = L.claimSprint();
  check('the prize pays in what the town already earns', g && g.credits > 0 && W.Sim.state.credits === cr + g.credits && L.claimSprint() === null && !L.sprint().run.ready, g);
  // two more races today, then none
  for (let i = 0; i < 2; i++) { L.startSprint(); p.stats.servedTotal += 1; tick(5000); p.stats.servedTotal += 1000; tick(5000); L.claimSprint(); }
  const sp = p.liveops.sprint.paid;
  check('three races a UTC day, then none until midnight', L.startSprint().why === 'used' && L.sprint().left === 0, L.sprint());
  check('the races\' prizes keep to their own daily caps', sp.min <= L.CAPS.sprint.min && sp.am <= L.CAPS.sprint.am && sp.medals <= L.CAPS.sprint.medals, sp);
  // the next day: a race left alone, then a clock jumped past its end
  const W2 = liveWorld({ start: MON + DAY }), L2 = W2.L, p2 = W2.Meta.profile;
  L2.startSprint(); p2.stats.servedTotal += 7; W2.clock.now += 3000; W2.tickL();
  p2.stats.servedTotal += 900; W2.clock.now += 3 * HOUR; W2.tickL();
  const r2 = L2.sprint().run;
  check('a clock jumped past the end settles the race; the jump adds next to nothing (900 ships over 3 hours -> 5)', r2.done && r2.prog === 12 && r2.place >= 2, r2);
  check('the same day and start give the same computer towns', JSON.stringify(L2.rivalsOf(p2.liveops.sprint.run)) === JSON.stringify(L2.rivalsOf(JSON.parse(JSON.stringify(p2.liveops.sprint.run)))));
  W2.clock.now = MON + 2 * DAY + HOUR; W2.tickL();
  check('an unclaimed prize is paid when the day ends, and the day\'s starts come back', p2.liveops.sprint.run.claimed === 1 && L2.sprint().left === 3);
  // the save
  const json = W2.Meta.export(), bad = JSON.parse(json); bad.liveops.sprint = { key: '2026-12-16', starts: 99, paid: { min: -4 }, run: { start: 'x' } };
  const imp = W2.Meta.import(JSON.stringify(bad)), S2 = W2.Meta.profile.liveops.sprint;
  check('a broken race record is cleaned on load', imp.ok && S2.starts === 3 && S2.paid.min === 0 && S2.run === null, S2);
  const bad2 = JSON.parse(json); bad2.liveops.sprint.run = Object.assign({}, bad2.liveops.sprint.run, { end: 9e15, prog: 1e9 });
  W2.Meta.import(JSON.stringify(bad2)); const r3 = W2.Meta.profile.liveops.sprint.run;
  check('a race\'s end is always two hours after its start, its progress never past the goal', r3.end === r3.start + 2 * HOUR && r3.prog <= r3.goal, r3);
  // release 1218 review: a throttled background tab ticks about once a minute; its ships count in proportion, not dropped
  const W3 = liveWorld({ start: MON + 2 * DAY }), L3 = W3.L, p3 = W3.Meta.profile, t3 = (ms, n) => { p3.stats.servedTotal += n; W3.clock.now += ms; W3.tickL(); };
  L3.startSprint();
  for (let i = 0; i < 4; i++) t3(75e3, 10);
  check('ticks 75 s apart (a throttled tab): 10 ships each count as 8, not 0', L3.sprint().run.prog === 32, L3.sprint().run.prog);
  for (let i = 0; i < 3; i++) t3(61e3, 6);
  check('ticks 61 s apart: every ship counts (6 of 6 each)', L3.sprint().run.prog === 50, L3.sprint().run.prog);
  t3(HOUR, 20);
  check('a clock moved on an hour still counts next to nothing (20 ships -> 0)', L3.sprint().run.prog === 50, L3.sprint().run.prog);
  const r4 = p3.liveops.sprint.run; t3(r4.end - 30e3 - W3.clock.now, 0); t3(60e3, 10);
  check('a tick just after the end counts only the part inside the race (30 of 60 s: 10 -> 5) and settles it', r4.done && r4.prog === 55 && r4.at === r4.end, r4);
}
// ============================================================ raid or ranked (BATTLES.md section 26; js/battle.js)
async function testBattleModes() {
  sec('Battles: raid or ranked (a daily allowance of ranked battles; raids move no trophies)');
  if (!BATTLE_SRC) { console.log('  (no battle core or content in this repository: skipped)'); return; }
  const W = makeWorld({ extra: BATTLE_SRC, seed: 21 }); W.Meta.init();
  const T = W.G('Battle'), s = W.Sim.state, P = () => W.Meta.profile.battle;
  s.credits = 5e6; s.rep = 5;
  const ids = Object.keys(W.MODULES).filter(id => W.MODULES[id].tier === 1);
  for (let n = 0; n < 60 && T.levelOf() < 3; n++) {
    let done = false;
    for (let i = 0; i < ids.length && !done; i++) { const id = ids[(n + i) % ids.length]; for (let r = s.plot.r0; r <= s.plot.r1 && !done; r++) for (let c = s.plot.c0; c <= s.plot.c1 && !done; c++) if (W.Sim.canPlace(id, r, c).ok) done = W.Sim.place(id, r, c); }
    if (!done) { const ring = s.plot.ring; s.plot = W.Sim.plotAt(s, ring + 1); if (s.plot.ring === ring) break; }
    for (const k in s.cells) { s.cells[k].readyAt = null; delete s.cells[k].totalMs; delete s.cells[k].startedAt; }
    W.Sim.recomputeLevel();
  }
  W.Meta.tick(W.clock.now);
  check('a town opens battles in ranked, with the day\'s allowance whole', T.unlocked() && T.mode() === 'ranked' && T.ranked().left === T.MODES.rankedPerDay && T.ranked().allowance === 8, T.ranked());
  check('the mode is the player\'s choice and stays in the save', T.setMode('raid') && P().mode === 'raid' && T.mode() === 'raid' && !T.setMode('nonsense'));
  const fight = async () => { P().army = { shield: 4, ranged: 20 }; P().levels = { shield: 4, ranged: 4, hero1: 4 }; P().rest = {}; T._S.match = null; const f = await T.find(); if (!f.ok) return { f }; const M = T.match, army = T.army(); await T.attack(); T._S.fighting = false;   /* no fight screen here: the attack counts, then the result is made as the screen would */ const res = T.finish(M, army, T.autoCommands(M.base, army, M.seed, T.townLevel(), T.fortSpace())); return { f, M, res, R: T.lastResult }; };
  P().trophies = 1500; P().shieldUntil = W.clock.now + HOUR; P().streak = 2;
  const rd = await fight();
  check('a raid rival puts no trophies at stake, and its practice fort is never past what the fort level meets', rd.M && rd.M.mode === 'raid' && rd.M.win === 0 && rd.M.lose === 0 && rd.M.loot.every(l => l.trophies === 0) && (!rd.M.practice || rd.M.opponent.trophies <= 299), rd.M && { win: rd.M.win, t: rd.M.opponent.trophies });
  check('a raid moves no trophies, keeps the run of wins and the shield', !!rd.R && P().trophies === 1500 && rd.R.delta === 0 && P().streak === 2 && P().shieldUntil > W.clock.now && rd.R.mode === 'raid', rd.R && { d: rd.R.delta, t: P().trophies, streak: P().streak });
  check('the log marks it a raid', P().log[0].mode === 'raid');
  check('a raid does not use a ranked battle', T.ranked().used === 0);
  const shares = []; if (rd.res && rd.res.stars >= 1) shares.push(rd.R.loot.raidShare);
  for (let i = 0; i < 80 && shares.length < 22; i++) { const x = await fight(); if (x.res && x.res.stars >= 1) shares.push(x.R.loot.raidShare); }
  check('raid spoils: full for the day\'s first 10 wins, half to 20, then none', shares.length >= 22 && shares.slice(0, 10).every(x => x === 1) && shares.slice(10, 20).every(x => x === 0.5) && shares.slice(20).every(x => x === 0) && T.raidLeft().full === 0 && T.raidLeft().half === 0, shares);
  // ranked: the allowance
  T.setMode('ranked'); P().trophies = 100; let n = 0, refused = null;
  for (let i = 0; i < 12; i++) { const x = await fight(); if (x.f && !x.f.ok) { refused = x.f; break; } if (x.res) n++; }
  check('eight ranked battles a UTC day, then a refusal before any fee is paid', n === 8 && refused && refused.why === 'ranked-used' && T.ranked().left === 0, { n, refused });
  check('a ranked battle drops the shield, as before', P().shieldUntil <= W.clock.now);
  check('raids stay open when the ranked battles are used', T.setMode('raid') && (await T.find()).ok && T.match.mode === 'raid');
  W.clock.now = Math.floor(W.clock.now / DAY) * DAY + DAY + MIN; W.Meta.tick(W.clock.now);
  check('the allowance comes back at midnight (UTC)', T.ranked().left === 8 && T.ranked().used === 0, T.ranked());
  // signed in: the server's count holds, and the mode is sent
  const sent = [];
  W.ctx.Account = { available: true, state: { signedIn: true }, battleMe: async () => ({ ok: false }),
    battleMatch: async b => { sent.push(b); return { ok: false, code: 'ranked-used', used: 8, allowance: 8, left: 0, resetsAt: W.clock.now + HOUR } } };
  T.setMode('ranked'); T._S.match = null; const sr = await T.find();
  check('signed in, the mode goes to the server, and its refusal holds', sent.length === 1 && sent[0].mode === 'ranked' && !sr.ok && sr.why === 'ranked-used' && T.ranked().left === 0, { sent, sr, rk: T.ranked() });
  delete W.ctx.Account;
}

// ============================================================ the fort (BATTLES.md section 21; js/fort.js)
// A battle base of its own: raiders meet the fort, never the town. Saves from before are taken over once (a fresh player,
// a mid player with defences, a late player with two towns of them): the town is unchanged to the byte, the fort inherits
// every piece. Then the fort's own rules, the guided setup and its reward, the strength from the battle core, the
// layouts, the barracks' army space, raids on the fort, and an older game loading a save that has one.
const FORT_SRC = (() => {
  const f = path.join(ROOT, 'fort.js');
  return BATTLE_SRC && fs.existsSync(f) ? BATTLE_SRC.concat([{ f: 'fort.js', code: fs.readFileSync(f, 'utf8') }]) : null;
})();
async function testFort() {
  sec('The fort: taking over saves from before, the town untouched');
  if (!FORT_SRC) { console.log('  (no fort.js here: skipped)'); return; }
  const townOf = W => { const o = JSON.parse(JSON.stringify(W.Meta.profile.sectors)); for (const id in o) for (const k in o[id].cells) delete o[id].cells[k].at; return JSON.stringify(o); };
  // a town grown to a level: buildings of the lower tiers, upgrades, land claimed as needed
  const growTo = (W, L) => {
    const s = W.Sim.state; s.credits = 5e7; s.rep = 5; const T = W.G('Battle');
    const ids = Object.keys(W.MODULES).filter(id => W.MODULES[id].tier >= 1 && W.MODULES[id].tier <= 2 && id !== 'hub');
    for (let n = 0; n < 400 && s.level < L; n++) {
      let done = false;
      for (let i = 0; i < ids.length && !done; i++) { const id = ids[(n + i) % ids.length]; for (let r = s.plot.r0; r <= s.plot.r1 && !done; r++) for (let c = s.plot.c0; c <= s.plot.c1 && !done; c++) if (W.Sim.canPlace(id, r, c).ok) done = W.Sim.place(id, r, c); }
      if (!done) { for (const x of W.Sim.cells()) { const k = x.r + ',' + x.c; if (s.cells[k] && (s.cells[k].lvl || 1) < 3) { s.cells[k].lvl = (s.cells[k].lvl || 1) + 1; done = true; break; } } }
      if (!done) { const ring = s.plot.ring; s.plot = W.Sim.plotAt(s, ring + 1); if (s.plot.ring === ring) break; }
      for (const k in s.cells) { s.cells[k].readyAt = null; delete s.cells[k].totalMs; delete s.cells[k].startedAt; }
      W.Sim.recomputeLevel();
    }
    W.Meta.tick(W.clock.now); W.Sim.emit('levelup', {});
    return T.levelOf();
  };
  // a save from before the fort: a game with battles but no fort.js, pieces placed in the town
  const before = (seed, L, fill) => {
    const storage = makeStorage(), clock = { now: START };
    const W = makeWorld({ storage, clock, extra: BATTLE_SRC, seed }); W.Meta.init();
    const lvl = L > 1 ? growTo(W, L) : 1;
    if (fill) fill(W);
    W.Meta.save();
    return { storage, clock, W, lvl };
  };
  const control = o => { const copy = makeStorage(); for (const [k, v] of o.storage._map) copy.setItem(k, v); const C = makeWorld({ storage: copy, clock: { now: o.clock.now }, extra: BATTLE_SRC }); C.Meta.init(); return townOf(C); };
  const placeAround = (W, want) => {   // pieces on free land round the town, as a player would have
    const T = W.G('Battle'), s = W.Sim.state, free = []; for (let r = s.plot.r0; r <= s.plot.r1; r++) for (let c = s.plot.c0; c <= s.plot.c1; c++) if (!s.grid[r][c]) free.push({ r, c, d: Math.abs(r - s.hub.r) + Math.abs(c - s.hub.c) });
    free.sort((a, b) => a.d - b.d || a.r - b.r || a.c - b.c);
    let i = 0, n = 0;
    for (const [id, k] of want) for (let j = 0; j < k && i < free.length; j++) { if (T.placeDef(id, free[i].r, free[i].c).ok) n++; i++; }
    for (const p of T.pieces()) if (p.id !== 'wall' && T.defUpgradeInfo(p.r, p.c) && !T.defUpgradeInfo(p.r, p.c).locked) T.upgradeDef(p.r, p.c);
    return n;
  };

  // 1. a fresh player: nothing to take over; a fort with no keep yet
  {
    const o = before(21, 1), town0 = townOf(o.W);
    const W = makeWorld({ storage: o.storage, clock: o.clock, extra: FORT_SRC }); W.Meta.init();
    const F = W.G('Fort'), f = W.Meta.profile.battle.fort;
    check('a fresh player gets an empty fort at level 1 (9 x 9), no keep yet', !!f && f.lvl === 1 && F.side() === 9 && F.items().length === 0 && f.from === 'new' && !F.ready() && F.base() === null, f);
    check('and the town is the town it was', townOf(W) === town0 && JSON.stringify(W.Meta.profile.battle.def) === '{}');
  }
  // 2. a mid player with defences (town level 3)
  let mid = null;
  {
    let placed = 0;
    const o = before(22, 3, W => { placed = placeAround(W, [['tower', 4], ['wall', 18], ['artillery', 1], ['trap', 2], ['guard', 1]]); });
    const T0 = o.W.G('Battle'), pieces0 = T0.pieces().map(p => ({ id: p.id, lvl: p.lvl, dr: p.r - o.W.Sim.state.hub.r, dc: p.c - o.W.Sim.state.hub.c })), town0 = control(o), level0 = T0.townLevel();
    const W = makeWorld({ storage: o.storage, clock: o.clock, extra: FORT_SRC }); W.Meta.init(); W.record('battle');
    const F = W.G('Fort'), T = W.G('Battle'), b = W.Meta.profile.battle, f = b.fort, n = F.side(), m = n >> 1;
    check('a mid player (town level 3, ' + placed + ' pieces) is taken over at fort level 3', o.lvl === 3 && level0 === 3 && placed >= 20 && f.from === 'migrated' && f.lvl === 3 && n === 12, { lvl: o.lvl, placed, fort: f.lvl });
    check('the town is unchanged to the byte, and shows no pieces any more', townOf(W) === town0 && JSON.stringify(b.def) === '{}' && T.pieces().length === 0 && T.townLevel() === level0);
    check('the land under the old pieces is free for buildings again', pieces0.every(p => { const r = W.Sim.state.hub.r + p.dr, c = W.Sim.state.hub.c + p.dc; return !T.blocks(r, c, W.Sim.state); }));
    check('the town\'s pieces are kept aside, never drawn', !!b.defTown && Object.values(b.defTown).reduce((k, x) => k + Object.keys(x).length, 0) === placed);
    const all = F.items().filter(d => F.PIECES.includes(d.id)).concat(F.spare);
    check('the fort inherits every piece with its level (placed or waiting as spare)', all.length === placed && ['wall', 'tower', 'artillery', 'trap', 'guard'].every(id => all.filter(d => d.id === id).length === pieces0.filter(p => p.id === id).length) && JSON.stringify(all.map(d => d.lvl).sort()) === JSON.stringify(pieces0.map(p => p.lvl).sort()));
    check('round the keep, where they stood round the town centre', F.at(m, m) && F.at(m, m).id === 'keep' && pieces0.filter(p => Math.abs(p.dr) <= m && Math.abs(p.dc) <= m).every(p => { const d = F.at(m + p.dr, m + p.dc); return d && d.id === p.id; }));
    check('the town\'s near buildings become a barracks and storehouses', F.counts().barracks === 1 && F.counts().store >= 1 && F.counts().store <= F.limit('store'));
    const nb = F.norm();
    check('the fort is what the core gets: fort 1, the town level, a fixed point', !!nb && nb.fort === 1 && nb.level === 3 && nb.rows === 12 && JSON.stringify(W.G('BattleCore').normalizeBase(JSON.parse(JSON.stringify(nb)))) === JSON.stringify(nb) && JSON.stringify(T.defBase()) === JSON.stringify(nb));
    W.Meta.save();
    const town1 = control(o);
    const again = makeWorld({ storage: o.storage, clock: o.clock, extra: FORT_SRC }); again.Meta.init();
    check('taken over once: loading again changes nothing', JSON.stringify(again.Meta.profile.battle.fort.at) === JSON.stringify(f.at) && JSON.stringify(again.Meta.profile.battle.fort.spare) === JSON.stringify(f.spare) && townOf(again) === town1, { at: JSON.stringify(again.Meta.profile.battle.fort.at) === JSON.stringify(f.at), spare: again.Meta.profile.battle.fort.spare.length + '/' + f.spare.length, town: townOf(again) === town1 });
    const older = makeWorld({ storage: o.storage, clock: o.clock, extra: BATTLE_SRC }); older.Meta.init();
    check('an older game (no fort.js) loads the save, keeps the fort, and finds an empty town', !older.Meta.recovered && !!older.Meta.profile.battle.fort && older.G('Battle').pieces().length === 0 && townOf(older) === town1);
    { const os = older.Sim.state; let put = false; for (let r = os.plot.r0; r <= os.plot.r1 && !put; r++) for (let c = os.plot.c0; c <= os.plot.c1 && !put; c++) if (!os.grid[r][c]) put = older.G('Battle').placeDef('wall', r, c).ok; older.Meta.save(); }
    const back = makeWorld({ storage: o.storage, clock: o.clock, extra: FORT_SRC }); back.Meta.init();
    check('a piece an older game put in the town since goes to the fort\'s spare', back.G('Battle').pieces().length === 0 && back.Meta.profile.battle.fort.spare.length === f.spare.length + 1);
    mid = { W, F, T, o };
  }
  // 3. a late player: town level 5, pieces in two towns
  {
    let placed = 0, other = 0;
    const o = before(23, 5, W => {
      placed = placeAround(W, [['tower', 7], ['wall', 44], ['artillery', 2], ['trap', 4], ['guard', 2]]);
      // a second town that also had pieces (a save may hold them in more than one region)
      W.Meta._addSector('sable'); W.Meta.switchSector('sable');
      const s = W.Sim.state, d = W.Meta.profile.battle.def; d.sable = {}; for (let c = s.plot.c0; c <= s.plot.c1 && other < 3; c++) if (!s.grid[s.plot.r0][c]) { d.sable[s.plot.r0 + ',' + c] = { id: 'wall', lvl: 1 }; other++; }
      W.Meta.switchSector('home');
    });
    const town0 = control(o);
    const W = makeWorld({ storage: o.storage, clock: o.clock, extra: FORT_SRC }); W.Meta.init();
    const F = W.G('Fort'), f = W.Meta.profile.battle.fort, all = F.items().filter(d => F.PIECES.includes(d.id)).concat(F.spare);
    check('a late player (town level 5, ' + placed + ' + ' + other + ' pieces in two towns) gets a fort of level 5, 15 x 15', o.lvl === 5 && f.lvl === 5 && F.side() === 15 && placed >= 20 && other === 3, { lvl: o.lvl, placed, other });
    check('every piece of both towns is the fort\'s, and both towns are unchanged', all.length === placed + other && townOf(W) === town0 && f.migratedFrom === 'home');
    check('a watch post and storehouses up to the level', F.counts().store <= F.limit('store') && F.counts().watch <= F.limit('watch') && F.norm().level === 5);
  }

  sec('The fort: its own rules');
  {
    const { W, F, T } = mid, s = W.Sim.state, K = W.G('BattleCore'), n = F.side();
    W.Meta.addCredits(5e6, 'test'); W.Meta.tick(W.clock.now); W.Meta._syncWallet();
    const sh = F.shape(), fp = W.Meta.profile.battle.fort;
    check('a taken-over fort that already stands walled in with a tower is paid the setup reward on its first look', !(sh.closed && sh.towers) || (fp.guide === 1 && fp.paid === 1), { shape: sh, guide: fp.guide, paid: fp.paid });
    const free = []; for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (!F.at(r, c)) free.push({ r, c });
    const a = free[0], c0 = s.credits;
    const wallsNow = F.counts().wall;
    const spareWall = F.spareOf('wall');
    const p1 = F.place('wall', a.r, a.c);
    check('a piece goes on an empty square of the fort, a spare one for nothing', p1.ok && F.at(a.r, a.c).id === 'wall' && (spareWall ? p1.free && s.credits === c0 : s.credits === c0 - F.cost('wall', 1)), { p1, spareWall, c0, now: s.credits });
    check('not on a taken square, not off the fort', F.canPlace('tower', a.r, a.c).why === 'taken' && F.canPlace('tower', -1, 0).why === 'off' && F.canPlace('tower', n, 0).why === 'off');
    check('the pieces follow the town level; the fort\'s buildings the fort level', F.limit('tower') === K.rules.defCount.tower[2] && F.limit('store') === Math.min(F.LIMITS.store[2], K.rules.fort.buildings.warehouse[2]) && F.limit('keep') === 1);
    const keep = F.items().find(d => d.id === 'keep');
    check('the keep and the barracks stay: moved or raised, never removed', F.remove(keep.r, keep.c).why === 'permanent' && F.canPlace('keep', free[1].r, free[1].c).why === 'count');
    const up = F.upgrade(keep.r, keep.c), up2 = F.upgrade(keep.r, keep.c);
    check('a fort building is raised as far as the fort level (and 3)', up.ok && up.lvl === 2 && up2.ok && up2.lvl === 3 && F.upgrade(keep.r, keep.c).why === 'max');
    const bar = F.items().find(d => d.id === 'barracks');
    while (F.at(bar.r, bar.c).lvl < 3) F.upgrade(bar.r, bar.c);
    check('the barracks adds army room to the town level\'s own', F.armySpace() === K.rules.fort.barracksSpace[2] && T.armyCap() === K.rules.armySpace[2] + K.rules.fort.barracksSpace[2]);
    const bm = F.move(a.r, a.c, free[2].r, free[2].c);
    check('a piece moves for nothing', bm.ok && !F.at(a.r, a.c) && F.at(free[2].r, free[2].c).id === 'wall');
    const g0 = s.credits, w = F.at(free[2].r, free[2].c), back = F.refundOf(w), gt = F.place('gate', free[2].r, free[2].c);
    check('a gate opens a length of wall: the wall\'s half price back, open ground to the core', gt.ok && F.at(free[2].r, free[2].c).id === 'gate' && s.credits === g0 + back && !F.norm().def.some(d => d.r === free[2].r && d.c === free[2].c));
    check('removing a gate closes nothing and costs nothing back', F.remove(free[2].r, free[2].c).ok && !F.at(free[2].r, free[2].c));
    const before = JSON.stringify(F.items().sort((x, y) => x.r - y.r || x.c - y.c));
    F.turn(); F.turn(); F.turn(); F.turn();
    check('four quarter turns bring the fort back', JSON.stringify(F.items().sort((x, y) => x.r - y.r || x.c - y.c)) === before);
    F.turn(); const k2 = F.items().find(d => d.id === 'keep');
    check('a turn moves every square a quarter round', k2.r === keep.c && k2.c === n - 1 - keep.r);
    const ex = F.expandInfo();
    check('the fort cannot grow past the town level', ex.locked === 4 || ex.max === true || (F.level() < 3), ex);
  }

  sec('The fort: the guided setup, its reward, the strength from the battle core');
  {
    const W = makeWorld({ extra: FORT_SRC, seed: 31 }); W.Meta.init(); W.record('battle');
    growTo(W, 3);
    const F = W.G('Fort'), T = W.G('Battle'), s = W.Sim.state, f = W.Meta.profile.battle.fort; s.credits = 5e6;
    T.MODES.rankedPerDay = 1000;   // the practice taper below fights more ranked battles than a day allows
    check('battles open: the guide starts at its first step', T.unlocked() && F.guide().step === 1 && !F.guide().keep);
    const m = F.side() >> 1;
    check('step one: the keep in the middle, for nothing', F.place('keep', m, m).ok && F.guide().step === 2 && F.cost('keep', 1) === 0 && F.ready());
    for (let r = m - 1; r <= m + 1; r++) for (let c = m - 1; c <= m + 1; c++) if (r !== m || c !== m) F.place('wall', r, c);
    check('step two: a ring of eight lengths of wall closes it', F.shape().closed && F.guide().step === 3);
    const shield0 = W.Meta.profile.battle.shieldUntil, c0 = s.credits;
    F.place('tower', m + 2, m);
    check('step three: a tower; the guide is done and pays a shield and an hour of income, once', f.guide === 1 && f.paid === 1 && W.Meta.profile.battle.shieldUntil >= W.clock.now + 8 * 3600e3 - 1000 && s.credits > c0 - F.cost('tower', 1) && F.guide() === null && W.events.some(e => e.data.kind === 'fort' && e.data.what === 'reward'), { guide: f.guide, paid: f.paid });
    const c1 = s.credits; F.place('wall', m + 3, m + 3);
    check('and never again', s.credits === c1 - F.cost('wall', 1) && W.events.filter(e => e.data.kind === 'fort' && e.data.what === 'reward').length === 1);
    const t1 = F.test(), t2 = F.test();
    check('the test attack: three raids of the player\'s own level through the core, the same answer each time', !!t1 && t1.runs.length === 3 && t1 === t2 && t1.score >= 0 && t1.score <= 100 && t1.runs.every(r => r.stars >= 0 && r.stars <= 3), t1 && t1.runs.map(r => [r.stars, r.pct]));
    check('each raid replays to what it reported', t1.runs.every(r => { const x = W.G('BattleCore').replay({ base: F.norm(), army: r.army, seed: r.seed, commands: r.commands, townLevel: F.norm().level }); return x.stars === r.stars && x.pct === r.pct && x.refused === 0; }));
    const st = F.strength();
    check('the strength meter shows the test\'s score, and a small fort is weak', st.ready && st.score === t1.score && st.word === 'weak' && F.weak(), st);
    check('the best score is an achievement\'s count', W.Meta.lifetimeStats().fortBest === f.best && f.best === t1.score && W.ACHIEVEMENTS.some(a => a.id === 'fortress'));
    // Auto-arrange and the best layout
    const p1 = F.arrange(), p2 = F.arrange();
    check('Auto-arrange: the same proposal twice, nothing moved, new pieces on free squares within the limits', JSON.stringify(p1) === JSON.stringify(p2) && p1.moves === 0 && p1.adds > 0 && p1.layout.filter(d => d.state === 'new').every(d => !F.at(d.r, d.c) && d.r >= 0 && d.r < F.side()), { adds: p1.adds, cost: p1.cost });
    const counts0 = F.counts(), a1 = F.apply(p1);
    check('Accept places them at their ordinary price', a1.ok && a1.placed + a1.short === p1.adds && Object.keys(counts0).every(id => F.counts()[id] <= F.limit(id)), a1);
    check('a proposal made before a change is refused as stale', F.apply(p1).why === 'stale');
    const sc0 = F.test().score, rec = await F.recommend({}), rec2 = await F.recommend({});
    check('the best layout: everything re-laid, nothing bought, the same each time', !!rec && JSON.stringify(rec.layout) === JSON.stringify(rec2.layout) && rec.cost === 0 && rec.layout.filter(d => d.state === 'new').every(d => d.free), { moves: rec.moves, score: rec.score });
    const ar = F.apply(rec);
    check('accepted, the fort scores what the planner said', ar.ok && F.test().score === rec.score && F.counts().keep === 1, { was: sc0, now: F.test().score, said: rec.score });
    check('the planner found a layout at least as strong as the one it replaced', rec.score >= sc0, { was: sc0, now: rec.score });
    // a raid on the fort, signed out: the town loses nothing; the first held raid of a day pays medals
    const town0 = townOf(W), b = W.Meta.profile.battle; b.raidAt = W.clock.now - 1; b.shieldUntil = 0;
    let raid = null; for (let i = 0; i < 6 && (!raid || raid.stars > 0); i++) { b.raidAt = W.clock.now - 1; b.shieldUntil = 0; raid = T._localRaid(W.clock.now); }
    check('a raid meets the fort, not the town', !!raid && raid.replay.base.fort === 1 && townOf(W) === town0, raid && raid.replay.base.fort);
    if (raid && raid.stars === 0) check('the first raid it holds off today pays medals, once', f.heldDay !== '' && W.events.filter(e => e.data.kind === 'fort' && e.data.what === 'held').length === 1);
    // an exported save carries the fort
    const json = W.Meta.export(), imp = makeWorld({ extra: FORT_SRC }); imp.Meta.init();
    check('an exported save brings the fort', imp.Meta.import(json).ok && JSON.stringify(imp.Meta.profile.battle.fort.at) === JSON.stringify(f.at) && imp.G('Fort').norm() && JSON.stringify(imp.G('Fort').norm()) === JSON.stringify(F.norm()));
    // BATTLES.md section 22: signed out every rival is a practice fort built for the rank, never the player's own
    const own = JSON.stringify(F.norm()), K = W.G('BattleCore'); let ownSeen = 0, forts = 0, valid = 0;
    for (let i = 0; i < 100; i++) { T._S.match = null; await T.find(); const M = T.match; if (JSON.stringify(M.base) === own) ownSeen++; if (M.practice && M.base.fort === 1 && M.opponent.practice) forts++; try { const nb = K.normalizeBase(M.base); if (nb.buildings.some(x => x.id === 'hub')) valid++; } catch (e) { /* counted as not valid */ } }
    check('100 rivals found signed out: never the player\'s own fort, every one a valid practice fort with a keep', ownSeen === 0 && forts === 100 && valid === 100, { ownSeen, forts, valid });
    check('a server match that offers the player\'s own fort is refused (and a practice fort stands in)', T.isOwn(F.norm()) && !T.isOwn(T.match.base));
    const seedFort = K.generateFort({ world: 'x', trophies: 500, seed: 9 });
    check('the same seed builds the same practice fort', JSON.stringify(seedFort) === JSON.stringify(K.generateFort({ world: 'x', trophies: 500, seed: 9 })));
    // practice spoils taper: full for 10 wins a day, half to 20, then none
    const B0 = W.Meta.profile.battle; B0.daily = { key: '', stars: 0, bonus: false, chest: false, practice: 0 };
    const shares = [];
    for (let i = 0; i < 60 && shares.length < 22; i++) {
      B0.army = { shield: 4, ranged: 20 }; B0.levels = { shield: 4, ranged: 4, hero1: 4 }; B0.rest = {}; B0.trophies = 0; T._S.match = null;
      await T.find(); const M = T.match, army = T.army(), res = T.finish(M, army, T.autoCommands(M.base, army, M.seed, T.townLevel(), T.fortSpace()));
      if (res && res.stars >= 1) shares.push(T.lastResult.loot.practiceShare);
    }
    check('practice spoils: full for the day\'s first 10 wins, half to 20, then nothing but trophies', shares.length >= 22 && shares.slice(0, 10).every(x => x === 1) && shares.slice(10, 20).every(x => x === 0.5) && shares.slice(20).every(x => x === 0) && T.practiceLeft().full === 0, { n: shares.length, shares });
  }
}

// ============================================================ a way back and recruiting (2026-12-08, tools/doom-check.js in Build the Ages)
// A shortage hurts but never traps a station: the loyal core stays, those who left come home quickly once the cause is
// fixed, reputation never drifts under its floor, relief pays for the fix when the treasury cannot, and the core's
// recruit drive fills empty homes (soft currency, cooldown, never past the homes). None of it draws a random number.
function testRecovery() {
  sec('A way back from a shortage, and recruiting');
  const W = makeWorld({ seed: 23, tuning: FILE_DEFAULT }), S = W.Sim, M = W.Meta; M.init();
  const s = S.state; s.level = 3; s.credits = 5e6; s.plot = S.plotAt(s, 99);
  const finish = () => { for (const k in s.cells) { const c = s.cells[k]; if (c.readyAt != null) { c.readyAt = null; c.up = null; } } S.touch(); };
  const has = id => W.MODULES[id] && S.tierUnlocked(W.MODULES[id].tier);
  for (const id of ['dock', 'solar', 'cantina', 'quarters', 'habitat', 'habitat', 'rec', 'clinic', 'hydro', 'reactor']) if (has(id)) W.placeNear(id);
  finish();
  // enough food and fun for a full town before the shortage
  const full = () => { const T1 = S.totals(), keep = s.residents; s.residents = T1.homes; const A1 = S.amenity(T1); s.residents = keep; return A1; };   // quality of life with every home taken
  for (let i = 0; i < 12; i++) { const A = full(); if (A.score >= 0.75) break; W.placeNear(A.food < A.fun ? 'hydro' : 'rec'); finish(); }
  let T = S.totals(); s.residents = T.homes; s.rep = 2;
  const A0 = S.amenity(S.totals());
  check('the test station is a good place to live before the shortage', A0.score > 0.55 && T.efficiency === 1, { qol: A0.score, eff: T.efficiency });
  // sanitize gives an old save the new fields
  const old = JSON.parse(JSON.stringify(s)); for (const k of ['away', 'fresh', 'trickle', 'exodus', 'recruitDay', 'recruitHeat', 'recruitDrive', 'reliefDay']) delete old[k];
  const fixed = S.sanitize(old);
  check('an older save gets nobody away, no drive and no relief taken', fixed.away === 0 && fixed.fresh === 0 && Array.isArray(fixed.exodus) && fixed.recruitDay === null && fixed.recruitDrive === null && fixed.reliefDay === null);
  // the shortage: power-hungry homes, then no power module but the core's own
  const homes0 = T.homes;
  for (let i = 0; i < 40 && S.totals().efficiency > 0.3; i++) { W.placeNear('habitat'); finish(); }
  for (const { r, c, m } of S.cells()) if (m.id === 'solar' || m.id === 'reactor') { s.grid[r][c] = null; delete s.cells[`${r},${c}`]; }
  S.touch(); T = S.totals(); s.residents = T.homes;
  const loyal = Math.ceil(T.homes * 0.2);
  const c0 = S.condition();
  check('the banner names the cause: power, with a power module to build', c0.cause === 'power' && c0.fix && W.MODULES[c0.fix.id].power > 0 && c0.fix.n >= 1, c0 && { cause: c0.cause, fix: c0.fix });
  let rnd = 0; const R0 = W.G('Math').random; W.G('Math').random = () => { rnd++; return R0(); };
  S.condition(); S.recruitInfo(); S.fixFor('power', S.totals());
  W.G('Math').random = R0;
  check('the banner, the fix and the recruit offer draw no random number', rnd === 0, rnd);
  let low = s.residents, repLow = s.rep, leftLog = 0;
  for (let d = 0; d < 80; d++) { s.credits = 5e6; S.dailyTick(); low = Math.min(low, s.residents); repLow = Math.min(repLow, s.rep); leftLog += s.exodus[0] || 0; }
  check('80 days short of power: most leave, the loyal fifth stays (never below it)', low >= loyal && s.residents <= T.homes / 2, { low, loyal, now: s.residents, homes: T.homes });
  check('people left, and the station remembers who', leftLog > 0 && s.away >= 1, { leftLog, away: s.away });
  check('reputation never drifts under the floor of 0.5', repLow >= 0.5 - 1e-9, repLow);
  const c1 = S.condition();
  check('still short of power: the condition says so', c1.cause === 'power' && !c1.recovering, c1.cause);
  // relief: the treasury cannot pay for the fix
  s.credits = 0;
  const ri = S.reliefInfo(s, S.condition().fix, 'power');
  check('with no money, relief covers the fix', ri && ri.ok && ri.amount >= S.condition().fix.cost - 10, ri);
  const rel = S.relief();
  check('relief pays once', rel.ok && s.credits >= S.condition().fix.cost - 10 && !S.relief().ok, { rel, credits: s.credits });
  // the fix: power modules until there is enough
  s.credits = 5e6;
  for (let i = 0; i < 20 && S.totals().efficiency < 1; i++) { const f = S.condition().fix || { id: 'solar' }; if (!W.placeNear(f.id)) break; finish(); }
  // food and fun for the bigger station, as a player following the sheets would
  for (let i = 0; i < 30; i++) { const A2 = full(); if (A2.score >= 0.7) break; W.placeNear(A2.food < A2.fun ? 'hydro' : 'rec'); finish(); }
  for (let i = 0; i < 20 && S.totals().efficiency < 1; i++) { W.placeNear('reactor') || W.placeNear('solar'); finish(); }
  T = S.totals();
  check('power fixed', T.efficiency === 1, { used: T.used, produced: T.produced });
  const away0 = s.away, res0 = s.residents, rep0 = s.rep;
  const recov = S.condition();
  check('fixed: the banner says Recovering', recov.recovering && !recov.cause, { recovering: recov.recovering, cause: recov.cause });
  let days = 0; for (; days < 30 && s.residents < Math.min(T.homes, res0 + away0) * 0.9; days++) S.dailyTick();
  check('those who left come home within 2 weeks (recovery faster than the decline)', days <= 14, { days, residents: s.residents, homes: T.homes, away0 });
  check('reputation climbs back', s.rep > rep0, { rep0, now: s.rep });
  // recruiting
  for (let i = 0; i < 4; i++) { W.placeNear('habitat'); finish(); }
  for (let i = 0; i < 4; i++) { W.placeNear('solar'); finish(); }
  T = S.totals(); s.away = 0; s.residents = Math.min(s.residents, T.homes - 30); s.recruitDay = null; s.recruitHeat = 0;
  s.credits = 1e6;
  const i1 = S.recruitInfo();
  check('recruitInfo: a batch for the empty homes at a soft-currency price', i1.ok && i1.n > 0 && i1.n <= i1.free && i1.cost > 0, i1);
  const r0 = s.residents, cr0 = s.credits, r1 = S.recruit();
  check('recruit(): pays and a third arrive at once', r1.ok && s.credits === cr0 - i1.cost && s.residents === r0 + Math.ceil(i1.n / 3), { r1, got: s.residents - r0 });
  check('a drive cannot run again at once (cooldown)', S.recruitInfo().why === 'busy' || S.recruitInfo().why === 'cooldown');
  for (let d = 0; d < 3; d++) { s.day++; S.dailyTick(); }
  check('the rest arrive over the next days', s.residents >= r0 + i1.n && !s.recruitDrive, { got: s.residents - r0, n: i1.n });
  for (let d = 0; d < 8; d++) { s.day++; S.dailyTick(); }
  const i2 = S.recruitInfo();
  check('after the cooldown it is offered again, and costs more soon after the last', i2.why !== 'cooldown' && (i2.n === 0 || i2.cost / Math.max(1, i2.n) > i1.cost / i1.n), { i1: i1.cost / i1.n, i2: i2.n ? i2.cost / i2.n : null, why: i2.why });
  s.residents = S.totals().homes; s.recruitDay = null;
  check('no drive past the homes', S.recruitInfo().why === 'full' && !S.recruit().ok);
  // recruits into a station still short: they leave first
  s.residents = Math.max(loyal, S.totals().homes - 30); s.recruitDay = null; s.credits = 1e6;
  for (const { r, c, m } of S.cells()) if (W.MODULES[m.id].power > 0 && m.id !== 'hub') { s.grid[r][c] = null; delete s.cells[`${r},${c}`]; }
  S.touch();
  const before = s.residents, rr = S.recruit();
  for (let d = 0; d < 4; d++) S.dailyTick();
  check('recruits who came to a station short of power leave first', rr.ok && s.fresh < rr.now && s.residents < before + rr.n, { fresh: s.fresh, residents: s.residents, before, n: rr.n });
  // the loyal core even with no homes left standing: residents never above homes
  check('residents never exceed homes after all this', s.residents <= S.totals().homes);
}

// ============================================================ colonies (COLONIES.md; js/colonies.js)
// Runs where the data holds a COLONIES block. colonies.js loads as an extra file, so every section above and the
// pacing bots run exactly as before.
const COLONY_SRC = (() => { const f = path.join(ROOT, 'colonies.js'); return fs.existsSync(f) ? [{ f: 'colonies.js', code: fs.readFileSync(f, 'utf8') }] : null; })();
function testColonies() {
  sec('Colonies: the save, opening, founding, settling, tribute, supply, decisions, slots, timers');
  if (!COLONY_SRC) { console.log('  (no colonies.js here: skipped)'); return; }
  const strip = p => { const o = JSON.parse(JSON.stringify(p)); delete o.colonies; delete o.savedAt; delete o.lastSeenAt; for (const id in o.sectors) for (const k in o.sectors[id].cells) delete o.sectors[id].cells[k].at; return JSON.stringify(o); };

  // an old save, from a game without colonies, loads in one with them: defaults added, nothing else changed
  const storage = makeStorage(), clock = { now: START };
  const A = makeWorld({ storage, clock }); A.Meta.init(); A.placeNear('dock'); A.placeNear('solar'); A.advance(10 * MIN); A.Meta.save();
  const before = JSON.parse(storage.getItem(A.G('SAVE_KEY') || 'portsolace.v2') || 'null') || JSON.parse(JSON.stringify(A.Meta.profile));
  const B = makeWorld({ storage, clock, extra: COLONY_SRC }); B.Meta.init();
  const C = B.G('Colonies'), P = () => B.Meta.profile;
  check('colonies.js is on where the data has COLONIES', C.on === true && C.sites.length >= 3, { on: C.on, sites: C.sites.length });
  check('an old save gets profile.colonies with the defaults', P().colonies && P().colonies.v === 1 && Array.isArray(P().colonies.list) && P().colonies.list.length === 0 && P().colonies.told === 0, P().colonies);
  check('nothing else in the old save changes', strip(P()) === strip(A.Meta.profile));
  // a broken colonies block is cleaned, a duplicate dropped, an unknown site dropped, no colony lost for want of a slot
  const s0 = C.sites[0].id, s1 = C.sites[1].id;
  P().colonies = { v: 7, list: [{ site: s0, status: 'weird', lvl: 9, bank: -5, goods: 'x' }, { site: s0, lvl: 1 }, { site: 'atlantis' }, { site: s1, status: 'voyage', arriveAt: clock.now + 3600e3 }], stats: null, told: 'no' };
  B.Meta._fixup(P(), clock.now);
  const L = P().colonies.list;
  check('fixup: duplicates and unknown sites go, values are clamped', L.length === 2 && L[0].lvl === 3 && L[0].status === 'settled' && L[0].bank === 0 && L[0].goods === 0 && P().colonies.v === 1 && P().colonies.stats.founded === 0, L);
  check('fixup: a colony beyond the slots is kept (never lost)', L.length === 2 && C.slots() === 0);
  P().colonies = { v: 1, list: [], told: 0, stats: { founded: 0, collected: 0, goods: 0, supplied: 0, decisions: 0, levels: 0 } };

  // locked until town level 3 and two regions
  const s = B.Sim.state; s.credits = 5e6; s.residents = Math.max(s.residents || 0, 60);
  B.Meta.tick(clock.now);
  check('locked at level 1 with one region: no tab content, no slot, no notice', !C.view().open && C.slots() === 0 && P().colonies.told === 0 && !C.canFound(s0).ok);
  check('rateBonus is 1 with no colonies', C.rateBonus() === 1 && C.busySlots() === 0 && C.timers().length === 0 && C.badge() === 0);
  const home = P().activeSector;
  const other = Object.keys(B.SECTORS).find(id => id !== home && !P().unlocked.includes(id));
  P().sectors[home].level = 3; P().unlocked.push(other);
  B.record('colony');
  B.Meta.tick(clock.now += 2000);
  check('opens at level 3 with two regions, once: told set, one "open" notice', C.view().open && C.slots() === 1 && P().colonies.told > 0 && B.events.filter(e => e.evt === 'colony' && e.data.kind === 'open').length === 1);
  B.Meta.tick(clock.now += 2000);
  check('the notice does not repeat', B.events.filter(e => e.evt === 'colony' && e.data.kind === 'open').length === 1);
  P().sectors[home].level = 4; check('a second slot at level 4', C.slots() === 2);
  P().sectors[home].level = 5; check('a third slot at level 5, never more', C.slots() === 3);
  P().sectors[home].level = 3;

  // founding: needs a voyage slot (shared with expeditions), residents and money
  const slotsExp = B.Meta.expeditionSlots();
  check('a town with a dock has a voyage slot', slotsExp >= 1, slotsExp);
  const v0 = C.view(), site = v0.sites.find(x => x.open);
  const cr0 = s.credits, res0 = s.residents, chk = C.canFound(site.id);
  check('canFound: ok with money, residents and a free slot', chk.ok, chk);
  const f = C.found(site.id);
  check('found(): pays the cost and the settlers leave', f.ok && s.credits === cr0 - chk.cost && s.residents === res0 - C.rules.settlers, { f, paid: cr0 - s.credits, cost: chk.cost, left: res0 - s.residents });
  const x = P().colonies.list[0];
  check('the colony is on its founding voyage for 2 hours', x && x.status === 'voyage' && x.arriveAt === clock.now + C.rules.foundMinutes * MIN && C.busySlots() === 1);
  if (slotsExp === 1) { const ex = B.Meta.launchExpedition(home); check('expedition refused while the colony voyage holds the only slot', !ex || ex.ok === false, ex); }
  check('the same site cannot be founded twice', !C.canFound(site.id).ok);
  check('no second colony while only one slot is open', !C.canFound((C.view().sites.find(y => y.open) || {}).id).ok);
  check('timers: one push for the landing', C.timers().some(t => t.kind === 'expedition' && t.dueAt === x.arriveAt), C.timers());

  // landing, settling (4 h to level 1), then tribute
  B.advance(C.rules.foundMinutes * MIN + 1000);
  check('lands after 2 hours: settling to level 1, supplied for 48 h', x.status === 'settled' && x.lvl === 0 && x.up === 1 && x.suppliedUntil === x.arriveAt + 48 * HOUR && B.events.some(e => e.evt === 'colony' && e.data.kind === 'arrived'));
  check('no tribute while settling', x.bank === 0 && C.busySlots() === 0);
  B.advance(4 * HOUR);
  check('level 1 after 4 hours of settling', x.lvl === 1 && x.up == null);
  const v1 = C.view().colonies[0];
  check('tribute: voyage cost / 20 per minute at level 1', near(v1.rate, B.Meta.expeditionCost(B.SECTORS[x.region]) / C.rules.tributeDiv, 0.01), v1.rate);
  check('rateBonus: +2% per colony level', near(C.rateBonus(), 1.02, 1e-9));
  B.advance(HOUR);
  check('one hour pays 60 minutes of tribute', near(x.bank, v1.rate * 60, 1) && x.goods > 0, { bank: x.bank, want: v1.rate * 60 });
  B.advance(20 * HOUR);
  const cap = C.view().colonies[0].cap;
  check('the bank stops at 8 hours of tribute', near(x.bank, cap.money, 0.5) && C.view().colonies[0].full, { bank: x.bank, cap });
  check('timers: a push when the bank fills, and none once full', !C.timers().some(t => t.dueAt <= clock.now));
  const cr1 = s.credits, cn0 = C.liveStats().collects, col = C.collect(x.site);
  check('collect(): the bank becomes money and goods in stock', col.ok && s.credits === cr1 + col.money && col.money === Math.floor(cap.money) && x.bank < 1 && x.goods < 1, col);
  check('collect() counts one tribute for the live-ops Colony day (liveStats)', C.liveStats().collects === cn0 + 1 && C.liveStats().founded === 1 && C.count() === 1, C.liveStats());
  check('collect on an empty bank is refused', !C.collect(x.site).ok);

  // supply: offered in the last day, half pay when it runs out
  B.advance(Math.max(0, x.suppliedUntil - clock.now) + HOUR);   // an hour past the supplies
  const vq = C.view().colonies[0];
  check('without supplies it is quiet and pays half', !vq.thriving && near(vq.rate, v1.rate * C.rules.quietMul, 0.01), vq.rate);
  C.collect(x.site); const bq = x.bank; B.advance(HOUR);
  check('quiet: one hour pays 30 minutes', near(x.bank - bq, v1.rate * 30, 1), x.bank - bq);
  check('supply is offered', vq.canSupply === true);
  const sp = C.supply(x.site);
  check('supply(): pays and the supplies leave (30 min, no voyage slot)', sp.ok && x.supplyAt === clock.now + 30 * MIN && C.busySlots() === 0, sp);
  check('no second supply while one is on the way', !C.supply(x.site).ok);
  B.advance(31 * MIN);
  check('supplies arrive: thriving 48 h more', C.view().colonies[0].thriving && x.supplyAt === 0 && x.suppliedUntil >= clock.now + 47 * HOUR);
  check('supply is not offered while more than a day is left', !C.supply(x.site).ok);

  // decisions: one comes every day or two; each answer does what it says
  for (let i = 0; i < 6 && !x.event; i++) B.advance(12 * HOUR);
  check('a decision arrives within two days of level 1', !!x.event && ['storm', 'envoys', 'harvest', 'windfall'].includes(x.event.kind), x.event);
  check('the badge counts it', C.badge() >= 1);
  const kind = x.event.kind, crd = s.credits, d = C.decide(x.site, false);
  check(`decide(no) on "${kind}" settles it`, d.ok && !x.event && P().colonies.stats.decisions === 1, d);
  // a no to a storm or a harvest: half pay for a day, then full pay again (supplies permitting)
  x.event = { kind: 'storm', n: 98, at: clock.now }; C.decide(x.site, false);
  check('no to a storm: half pay for a day, shown as quiet', !C.view().colonies[0].thriving && C.view().colonies[0].hitUntil === clock.now + 24 * HOUR);
  C.collect(x.site); const bh = x.bank; B.advance(HOUR);
  check('the half-pay day pays half', near(x.bank - bh, v1.rate * 30, 1), x.bank - bh);
  x.suppliedUntil = clock.now + 48 * HOUR; B.advance(24 * HOUR);
  check('after the day it thrives again', C.view().colonies[0].thriving);
  // force each kind once and say yes
  for (const k of ['storm', 'envoys', 'harvest', 'windfall']) {
    x.event = { kind: k, n: 99, at: clock.now }; s.credits = 5e6; const c0 = s.credits, b0 = x.bank, u0 = x.suppliedUntil;
    const r = C.decide(x.site, true);
    const okk = k === 'storm' ? r.ok && s.credits < c0 : k === 'envoys' ? r.ok && x.bank > b0 - 1 : k === 'harvest' ? r.ok && x.suppliedUntil >= Math.max(u0, clock.now) : r.ok && s.credits > c0;
    check(`decide(yes) on "${k}" does what it says`, okk && !x.event, { r, k });
  }

  // growing: level 2 then 3, with skip
  s.credits = 5e6;
  const g = C.upgrade(x.site);
  check('upgrade(): level 2 takes 12 hours and costs twice the founding', g.ok && x.up === 2 && g.ms === 12 * HOUR, g);
  const am0 = B.Meta.profile.am; B.Meta.addAM(500, 'test');
  const sk = C.skip(x.site);
  check('skip(): finishes now for Antimatter', sk.ok && x.lvl === 2 && B.Meta.profile.am < am0 + 500, sk);
  check('rateBonus rises with the level', near(C.rateBonus(), 1.04, 1e-9));

  // the clock going back: no timer runs longer than its length, the bank does not move
  C.upgrade(x.site); const ready = x.readyAt, bk = x.bank;
  clock.now -= 3 * DAY; B.Meta.tick(clock.now);
  check('clock back 3 days: the level timer is no longer than 24 h', x.readyAt - clock.now <= 24 * HOUR + 1000 && x.bank === bk, { left: x.readyAt - clock.now });
  clock.now += 3 * DAY + 25 * HOUR; B.Meta.tick(clock.now);
  check('and finishes after it', x.lvl === 3 && x.up == null);
  check('level 3 is the top', !C.upgrade(x.site).ok);

  // the save round trip
  B.Meta.save();
  const B2 = makeWorld({ storage, clock, extra: COLONY_SRC }); B2.Meta.init();
  const y = B2.Meta.profile.colonies.list[0];
  check('saved and loaded: the colony is the same', y && y.site === x.site && y.lvl === 3 && B2.G('Colonies').rateBonus() === C.rateBonus());
  // and a game without colonies.js keeps the block as it is
  B.Meta.save();
  const B3 = makeWorld({ storage, clock }); B3.Meta.init(); B3.Meta.save();
  const B4 = makeWorld({ storage, clock, extra: COLONY_SRC }); B4.Meta.init();
  check('a game without colonies leaves the block alone', B4.Meta.profile.colonies && B4.Meta.profile.colonies.list.length === 1 && B4.Meta.profile.colonies.list[0].lvl === 3);
  void before;
}

// ============================================================ run
// ============================================================ release 1215: colonies and the live-ops calendar together
// LiveOps switches on Colony day (Friday) and Colony Week when Colonies says colonies are open (Colonies.unlocked) and
// counts its tasks from Colonies.liveStats().
function testColonyDay() {
  sec('Release 1215: Colony day and Colony Week with colonies.js and liveops.js loaded together');
  if (!COLONY_SRC) { console.log('  (no colonies.js here: skipped)'); return; }
  const W = liveWorld({ extra: COLONY_SRC }), L = W.L, C = W.G('Colonies'), p = W.Meta.profile;
  const FRI = MON + 4 * DAY;
  const weeks = () => { const ids = new Set(); for (let i = 0; i < 8; i++) ids.add(L.templateFor(MON + i * 7 * DAY).id); return ids; };
  check('both globals are there and Colonies offers what LiveOps asks for', C && C.on === true && typeof C.unlocked === 'function' && typeof C.count === 'function' && typeof C.liveStats === 'function');
  check('colonies still locked (level 1, one region): Friday is Build day, no Colony Week', !C.unlocked() && !L.coloniesOpen() && L.themeFor(FRI) === 'build' && !weeks().has('colonists'), { theme: L.themeFor(FRI), weeks: [...weeks()] });
  const home = p.activeSector, other = Object.keys(W.SECTORS).find(id => id !== home && !p.unlocked.includes(id));
  p.sectors[home].level = 3; p.unlocked.push(other);
  check('colonies open (level 3, two regions): Friday is Colony day', C.unlocked() && L.coloniesOpen() && L.themeFor(FRI) === 'colony', { theme: L.themeFor(FRI) });
  check('Colony Week enters the weekly rotation (4 templates)', weeks().has('colonists') && weeks().size === 4, [...weeks()]);
  W.clock.now = FRI + 2 * HOUR; W.tickL();
  let t = L.today();
  check('on Friday the day is Colony day with its tribute and supply tasks', t && t.theme === 'colony' && t.tasks.length === 3, t && t.tasks.map(x => x.kind || x.id));
  const st = p.colonies.stats; st.collects = (st.collects | 0) + 2; st.supplied = (st.supplied | 0) + 1;
  W.clock.now += 5000; W.tickL(); t = L.today();
  const colTasks = t.tasks.filter(x => /coll|supp|tribute/i.test(JSON.stringify(x)));
  check('two tributes and a supply run complete those two tasks (counted through Colonies.liveStats)', colTasks.length >= 2 && colTasks.every(x => x.done), t.tasks);
}

// ============================================================ release 1215 review fixes (colonies.js, meta.js welcome back)
function testColonyReview() {
  sec('Release 1215 review: colony timers in order, collects that count, clamped decisions, skip, welcome-back stamp');
  if (!COLONY_SRC) { console.log('  (no colonies.js here: skipped)'); return; }
  const clock = { now: START }, W = makeWorld({ storage: makeStorage(), clock, extra: COLONY_SRC }); W.Meta.init();
  const C = W.G('Colonies'), p = W.Meta.profile, s = W.Sim.state, home = p.activeSector;
  p.sectors[home].level = 3; p.unlocked.push(Object.keys(W.SECTORS).find(id => id !== home && !p.unlocked.includes(id)));
  const site = C.sites[0], T0 = clock.now;
  const TM = W.G('TIMERS'), MUL = (TM && TM.RATE_MUL) || [1, 1.6, 2.4];
  const rate1 = W.Meta.expeditionCost(W.SECTORS[site.region]) / C.rules.tributeDiv;
  const put = o => { p.colonies.list = [Object.assign({ site: site.id, region: site.region, status: 'settled', foundedAt: T0, arriveAt: T0, lvl: 1, up: null, readyAt: null, totalMs: 0,
    bank: 0, goods: 0, at: T0, suppliedUntil: T0 + 48 * HOUR, quietUntil: 0, supplyAt: 0, shipAt: T0 + 100 * MIN, eventAt: T0 + 40 * HOUR, event: null, events: 0 }, o)]; return p.colonies.list[0]; };

  // 1. a level 1 colony, supplies land at +1 h, level 2 at +3 h, settled at +4 h: 3 h at level 1 and 1 h at level 2
  let x = put({ up: 2, readyAt: T0 + 3 * HOUR, totalMs: 12 * HOUR, supplyAt: T0 + HOUR, suppliedUntil: T0 + 2 * HOUR });
  C.settle(T0 + 4 * HOUR);
  const want = rate1 * 180 + rate1 * MUL[1] * 60;
  check('a supply landing before a level-up is paid in time order (5,520 at a 20-a-minute site; the old order paid 8,760 here)', near(x.bank, want, 1) && x.lvl === 2 && x.supplyAt === 0 && x.suppliedUntil === T0 + 50 * HOUR, { bank: x.bank, want, rate1 });
  const b4 = x.bank; C.settle(T0 + 4 * HOUR); C.settle(T0 + 2 * HOUR);
  check('settling again, or at an earlier time, adds nothing', x.bank === b4, { was: b4, now: x.bank });

  // 3. a collect counts for Colony day / Colony Week only when it takes a tenth of the bank
  clock.now = T0 + 5 * HOUR; x = put({ at: clock.now, suppliedUntil: clock.now + 40 * HOUR, eventAt: clock.now + 40 * HOUR });
  const cap = C.view().colonies[0].cap.money, n0 = C.liveStats().collects;
  x.bank = 1; const r1 = C.collect(site.id);
  check('a 1-credit collect is paid but does not count for live ops', r1.ok && r1.money === 1 && C.liveStats().collects === n0, { r1, collects: C.liveStats().collects });
  x.bank = Math.ceil(cap * 0.1); const r2 = C.collect(site.id);
  check('a collect of a tenth of the bank counts once', r2.ok && C.liveStats().collects === n0 + 1, { r2, cap, collects: C.liveStats().collects });

  // 4. a decision taken with the clock far ahead: supplies, half pay and the next decision are clamped on the way back
  s.credits = 5e6; x.event = { kind: 'harvest', n: 1, at: clock.now };
  clock.now = T0 + 30 * DAY; const d = C.decide(site.id, true);
  x.event = { kind: 'storm', n: 2, at: clock.now }; C.decide(site.id, false);
  clock.now = T0 + 6 * HOUR; C.settle(clock.now);
  check('clock back after a decision: suppliedUntil, quietUntil, eventAt and shipAt are no further off than their lengths',
    d.ok && x.suppliedUntil - clock.now <= 2 * C.rules.supplyHours * HOUR + 1000 && x.quietUntil - clock.now <= 24 * HOUR + 1000 && x.eventAt - clock.now <= C.rules.eventHours[1] * HOUR + 1000 && x.shipAt - clock.now <= C.rules.shipEveryMinutes * MIN + 1000,
    { su: (x.suppliedUntil - clock.now) / HOUR, quiet: (x.quietUntil - clock.now) / HOUR, ev: (x.eventAt - clock.now) / HOUR, ship: (x.shipAt - clock.now) / MIN });

  // 5. skip on a timer that has already run out: it finishes for nothing
  x = put({ at: clock.now, up: 2, readyAt: clock.now - 1000, totalMs: 12 * HOUR, suppliedUntil: clock.now + 40 * HOUR, eventAt: clock.now + 40 * HOUR });
  W.Meta.addAM(50, 'test'); const am0 = p.am;
  check('the view offers no skip for a timer that has run out', C.view().colonies[0].skipAM === 0);
  const sk = C.skip(site.id);
  check('skip() on a run-out timer charges nothing and the level is there', !sk.ok && p.am === am0 && x.lvl === 2 && x.readyAt == null, { sk, am: p.am, am0, lvl: x.lvl });

  // 2. welcome back: three days away and three days since the last gift; a clock moved back and on again gives nothing
  const st2 = makeStorage(), ck = { now: START };
  const open = () => { const M = makeWorld({ storage: st2, clock: ck }); M.Meta.init(); return M; };
  let M = open(); M.Meta.save();
  check('a new profile has had no welcome-back gift (welcomeAt 0)', M.Meta.profile.welcomeAt === 0);
  ck.now = START + 4 * DAY; M = open();
  check('four days away: the welcome-back gift, stamped', !!M.Meta._welcome && M.Meta.profile.welcomeAt === ck.now);
  M.Meta.claimWelcome(); M.Meta.save();
  ck.now = START + HOUR; M = open(); M.Meta.save();
  check('the clock moved back: no gift, and the stamp stays', !M.Meta._welcome && M.Meta.profile.welcomeAt === START + 4 * DAY);
  ck.now = START + 4 * DAY + 2 * HOUR; M = open(); M.Meta.save();
  check('and on again by four days: no second gift (not three real days since the last)', !M.Meta._welcome);
  ck.now = START + 8 * DAY + 3 * HOUR; M = open();
  check('three days after the last gift and three days away: a gift again', !!M.Meta._welcome);
  const old = JSON.parse(JSON.stringify(M.Meta.profile)); delete old.welcomeAt; old.lastSeenAt = ck.now - 5 * DAY;
  M.Meta._fixup(old, ck.now);
  check('an old save without the stamp gets welcomeAt 0', old.welcomeAt === 0);
}

// ============================================================ realms-1218: the landmark puzzle (puzzle.js) and colonies v2 (colonies.js)
const PUZZLE_SRC = (() => { const f = path.join(ROOT, 'puzzle.js'); return fs.existsSync(f) ? [{ f: 'puzzle.js', code: fs.readFileSync(f, 'utf8') }] : null; })();
// release 1218 review: the picture's Antimatter counts in the calendar's monthly cap (CAP_AM_MONTH_ALL), as the sprint's does
function testPuzzleCap() {
  sec('Realms 1b. The picture of the week\'s Antimatter counts in the monthly cap CAP_AM_MONTH_ALL');
  if (!PUZZLE_SRC) { console.log('  (no puzzle.js here: skipped)'); return; }
  const W = liveWorld({ extra: PUZZLE_SRC }), Z = W.G('Puzzle'), L = W.L, p = W.Meta.profile, ck = W.clock;
  const tick = () => { Z._reset(); Z.tick(ck.now); };
  const whole = () => { tick(); p.puzzle.got = 12; p.puzzle.prize = 0; };
  whole(); let am = p.am, a0 = p.liveops.month.amAll, g = Z.claim();
  check('under the cap: 3 Antimatter, added to the month\'s count', g && g.am === 3 && p.am === am + 3 && p.liveops.month.amAll === a0 + 3, { g, amAll: p.liveops.month.amAll });
  p.liveops.month.amAll = L.CAP_AM_MONTH_ALL - 1;
  ck.now += 7 * DAY; whole(); am = p.am; const cr = W.Sim.state.credits; g = Z.claim();
  check('one short of the cap: 1 Antimatter, the cap reached; the income in full', g && g.am === 1 && p.am === am + 1 && p.liveops.month.amAll === L.CAP_AM_MONTH_ALL && g.credits > 0 && W.Sim.state.credits === cr + g.credits, { g, amAll: p.liveops.month.amAll });
  ck.now += 7 * DAY; tick();
  if (p.liveops.month.key === L.keys(ck.now).month) {
    whole(); am = p.am; g = Z.claim();
    check('at the cap: no Antimatter, the income still paid', g && g.am === 0 && p.am === am && g.credits > 0, g);
  }
  ck.now = Date.UTC(2027, 0, 11, 12); whole(); am = p.am; g = Z.claim();
  check('a new month: the cap starts again (3 Antimatter, counted in January)', g && g.am === 3 && p.am === am + 3 && p.liveops.month.key === '2027-01' && p.liveops.month.amAll === 3, { g, month: p.liveops.month.key, amAll: p.liveops.month.amAll });
}
function testPuzzle() {
  sec('Realms 1. The picture of the week: pieces from play, daily caps, the prize, UTC weeks, the clock');
  if (!PUZZLE_SRC) { console.log('  (no puzzle.js here: skipped)'); return; }
  const W0 = liveWorld({ rank: 1, extra: PUZZLE_SRC }), Z0 = W0.G('Puzzle');
  Z0._reset(); Z0.tick(W0.clock.now);
  check('locked before rank 2: no week, no view, nothing to claim', !Z0.unlocked() && Z0.view() === null && Z0.claimable() === 0 && !W0.Meta.profile.puzzle.week);

  const W = liveWorld({ extra: PUZZLE_SRC }), Z = W.G('Puzzle'), p = W.Meta.profile, ck = W.clock;
  W.ctx.Battle = { on: true, unlocked: () => true, fixup() { }, tick() { }, addMedals() { return 0; } };                       // battles open, for the battle source
  p.battle = { wins: 0, losses: 0 };
  const tick = () => { Z._reset(); Z.tick(ck.now); };
  const play = ms => { for (let t = 0; t < ms; t += 1000) { ck.now += 1000; Z.tick(ck.now); } tick(); };
  tick();
  let v = Z.view();
  check('rank 2: this UTC week has a picture of 12 covered pieces', v && v.week === '2026-12-14' && v.total === 12 && v.got === 0 && v.pieces.every(x => !x.open) && v.cols * v.rows === 12, v && { week: v.week, got: v.got });
  check('the picture is one of the world\'s buildings in one of its regions', !!W.MODULES[v.pic.mod] && !!W.SECTORS[v.pic.region], v.pic);
  const ord = p.puzzle.order;
  check('the pieces uncover in a shuffled order, every piece once', ord.length === 12 && new Set(ord).size === 12 && ord.join() !== [...Array(12).keys()].join(), ord);
  check('the order is the same for the same week and player, another for another week', Z.orderFor('2026-12-14', p).join() === ord.join() && Z.orderFor('2026-12-21', p).join() !== ord.join());
  const mods = new Set([0, 1, 2, 3, 4, 5].map(i => Z.picFor(MON + i * 7 * DAY).mod));
  check('the weeks take different landmarks', mods.size >= 4, [...mods]);

  // play: a source met waits for play time; then one piece per source a day
  p.stats.missionsClaimed++; tick();
  check('a mission claimed: no piece until there has been play time', p.puzzle.got === 0);
  play(Z.PLAY_MS + 4000);
  check('a few minutes of play: the mission piece', p.puzzle.got === 1 && p.puzzle.day.src.mission === 1, p.puzzle.day);
  p.stats.missionsClaimed += 5; p.stats.dailyClaims++; play(2 * Z.PLAY_MS);
  check('the same kind of play again the same day: no second piece', p.puzzle.got === 1);
  p.stats.collectedCredits += p.puzzle.day.goal; p.stats.expeditionsClaimed += 1; p.battle.wins += 1; play(4 * Z.PLAY_MS);
  check('collect, voyage and battle all done: only three pieces a day', p.puzzle.got === 3 && p.puzzle.day.n === 3, { got: p.puzzle.got, day: p.puzzle.day });
  check('the view tells the day is full', Z.view().today.n === 3 && Z.view().today.cap === 3);
  // a jump of the clock adds no play time
  p.puzzle.play = 0; Z._reset(); Z.tick(ck.now); ck.now += 2 * HOUR; Z.tick(ck.now);
  check('a jump of two hours adds at most 5 seconds of play', p.puzzle.play <= Z.TICK_MAX, p.puzzle.play);
  // the next UTC day: new day, new pieces
  ck.now = MON + DAY + HOUR; tick();
  check('the next UTC day begins from that day\'s counters', p.puzzle.day.key === '2026-12-15' && p.puzzle.day.n === 0);
  p.battle.wins += 1; play(Z.PLAY_MS + 4000);
  check('a battle won the next day: piece 4', p.puzzle.got === 4 && Z.view().pieces.filter(x => x.open).length === 4);
  // the clock set back: nothing counts until it is past the stored day again
  const keep = JSON.stringify(p.puzzle.day);
  ck.now = MON + HOUR; tick(); p.stats.missionsClaimed++; play(2 * Z.PLAY_MS);
  check('clock back a day: the stored day stays and nothing drops', p.puzzle.got === 4 && p.puzzle.day.key === '2026-12-15' && Z.view().behind === true, { got: p.puzzle.got, day: p.puzzle.day.key });
  ck.now = MON + DAY + 2 * HOUR; tick(); play(Z.PLAY_MS + 4000);
  check('back on the day: the mission done counts then', p.puzzle.got === 5 && JSON.parse(keep).key === p.puzzle.day.key, p.puzzle.got);
  // the last piece and the prize
  p.puzzle.got = 11; p.stats.collectedCredits += 1e9; play(Z.PLAY_MS + 4000);
  v = Z.view();
  check('the twelfth piece: the picture is whole and its prize waits', v.got === 12 && v.prize.ready && Z.claimable() === 1, v.prize);
  const cr0 = W.Sim.state.credits, am0 = p.am, g = Z.claim();
  check('claim: two hours of income and 3 Antimatter, once', g && g.am === 3 && p.am === am0 + 3 && W.Sim.state.credits === cr0 + g.credits && g.credits === Z.money(120) && Z.claim() === null && Z.claimable() === 0, { g, am: p.am - am0 });
  check('a finished picture gives no more pieces', (p.stats.expeditionsClaimed++, play(2 * Z.PLAY_MS), p.puzzle.got === 12));
  // the week ends: a finished picture whose prize was not claimed is paid then; an unfinished one goes
  p.puzzle.prize = 0; const am1 = p.am;
  ck.now = MON + 7 * DAY + HOUR; tick();
  check('next Monday: the unclaimed prize is paid, a new picture begins', p.am === am1 + 3 && p.puzzle.week === '2026-12-21' && p.puzzle.got === 0 && p.puzzle.prize === 0 && p.puzzle.done === 2, { am: p.am - am1, week: p.puzzle.week, done: p.puzzle.done });
  p.puzzle.got = 5; const am2 = p.am;
  ck.now = MON + 14 * DAY + HOUR; tick();
  check('an unfinished picture goes with its week, no prize', p.puzzle.week === '2026-12-28' && p.puzzle.got === 0 && p.am === am2);
  // a clock moved far ahead and back: the week stays ahead, nothing counts until real time catches up
  ck.now = MON + 30 * DAY; tick(); const wk = p.puzzle.week; p.puzzle.got = 0;
  ck.now = MON + 15 * DAY; tick(); p.stats.missionsClaimed++; p.battle.wins++; play(3 * Z.PLAY_MS);
  check('after a jump ahead and back, no piece until the clock is past the stored week', p.puzzle.week === wk && p.puzzle.got === 0, { week: p.puzzle.week, got: p.puzzle.got });
  // the save: cleaned on load, kept on a round trip
  p.puzzle = { week: 'soon', order: [1, 1, 2], got: 99, play: -5, day: { key: 'x' }, done: 'many' };
  W.Meta._fixup(p, ck.now);
  check('fixup: a broken block is cleaned to the defaults', p.puzzle.week === null && p.puzzle.got === 0 && p.puzzle.play === 0 && p.puzzle.day === null && p.puzzle.done === 0, p.puzzle);
  tick(); p.stats.missionsClaimed++; play(Z.PLAY_MS + 4000); W.Meta.save();
  const W2 = makeWorld({ storage: W.storage, clock: ck, extra: [LIVEOPS_SRC].concat(PUZZLE_SRC) }); W2.Meta.init();
  check('saved and loaded: the same week and pieces', W2.Meta.profile.puzzle.week === p.puzzle.week && W2.Meta.profile.puzzle.got === p.puzzle.got && W2.Meta.profile.puzzle.order.join() === p.puzzle.order.join(), W2.Meta.profile.puzzle);
  const W3 = makeWorld({ storage: W.storage, clock: ck }); W3.Meta.init(); W3.Meta.save();
  const W4 = makeWorld({ storage: W.storage, clock: ck, extra: [LIVEOPS_SRC].concat(PUZZLE_SRC) }); W4.Meta.init();
  check('a game without puzzle.js leaves the block alone', W4.Meta.profile.puzzle && W4.Meta.profile.puzzle.got === p.puzzle.got);
}

function testColoniesV2() {
  sec('Realms 2. Colonies v2: winning sites held by a garrison, richer tribute, the storehouse at level 3, Colony Week');
  if (!COLONY_SRC || !BATTLE_SRC) { console.log('  (no colonies.js or battle core here: skipped)'); return; }
  const W = makeWorld({ extra: BATTLE_SRC.concat(COLONY_SRC), seed: 9 }); W.Meta.init();
  const C = W.G('Colonies'), Bt = W.G('Battle'), BC = W.G('BattleCore'), p = W.Meta.profile, s = W.Sim.state, ck = W.clock;
  // a town at level 3 (fourteen buildings), every region open
  s.credits = 5e6; s.rep = 5;
  const ids = Object.keys(W.MODULES).filter(id => W.MODULES[id].tier === 1);
  for (let n = 0; n < 60 && Bt.levelOf() < 3; n++) {
    let done = false;
    for (let i = 0; i < ids.length && !done; i++) { const id = ids[(n + i) % ids.length]; for (let r = s.plot.r0; r <= s.plot.r1 && !done; r++) for (let c = s.plot.c0; c <= s.plot.c1 && !done; c++) if (W.Sim.canPlace(id, r, c).ok) done = W.Sim.place(id, r, c); }
    if (!done) { const ring = s.plot.ring; s.plot = W.Sim.plotAt(s, ring + 1); if (s.plot.ring === ring) break; }
    for (const k in s.cells) { s.cells[k].readyAt = null; delete s.cells[k].totalMs; delete s.cells[k].startedAt; }
    W.Sim.recomputeLevel();
  }
  const home = p.activeSector; p.sectors[home].level = Math.max(3, p.sectors[home].level || 1);
  p.unlocked = Object.keys(W.SECTORS);
  s.residents = Math.max(s.residents || 0, 200); s.credits = 5e6;
  W.Meta.tick(ck.now);
  const held = C.sites.filter(x => C.held(x.id)), plain = C.sites.filter(x => !C.held(x.id));
  check('two sites are held by a garrison (the last two)', held.length === 2 && held[0].id === C.sites[C.sites.length - 2].id && held[1].id === C.sites[C.sites.length - 1].id, held.map(x => x.id));
  const H = held[0].id;
  const cf = C.canFound(H);
  check('a held site cannot be founded for money', !cf.ok && cf.held === true, cf);
  check('battles are open in this town (level 3)', Bt.unlocked() && Bt.townLevel() >= 3, { lvl: Bt.townLevel() });
  const g1 = C.garrison(H), g2 = C.garrison(H);
  check('the garrison is a practice fort of this world, the same each time until beaten', g1 && g1.base && JSON.stringify(g1.base) === JSON.stringify(g2.base) && g1.seed === g2.seed && g1.trophies >= C.rules.garrisonMin[0], g1 && { lvl: g1.level, tr: g1.trophies });
  check('the second site\'s garrison is stronger', C.garrison(held[1].id).trophies > g1.trophies);
  const vs = C.view().sites.find(x => x.id === H);
  check('the site card shows it held, its garrison and the take check', vs.held && vs.garrison && vs.garrison.level >= 1 && vs.take && vs.take.ok === true, vs.take);
  check('a plain site is not held and founds as before', plain.length >= 3 && !C.view().sites.find(x => x.id === plain[0].id).held);
  // an army in camp: as much as the camp holds, a mix
  const cap = BC.rules.armySpace[Bt.townLevel() - 1] + Bt.fortSpace();
  p.battle.army = { line: Math.floor(cap * 0.4), ranged: Math.floor(cap * 0.3), raider: Math.floor(cap * 0.1), breaker: Math.floor(cap * 0.1 / 2) };
  const army = Bt.army();
  check('the army is one this town can field', BC.validArmy(army, Bt.townLevel(), Bt.fortSpace()) === true, BC.validArmy(army, Bt.townLevel(), Bt.fortSpace()));
  const cr0 = s.credits, res0 = s.residents, tr0 = p.battle.trophies, f0 = C.liveStats().founded;
  const lose = C.claim(H, { army, commands: [] });
  check('a fight with nobody sent in claims nothing', lose.ok && lose.won === false && !p.colonies.list.some(x => x.site === H) && p.colonies.stats.attacks === 1, lose);
  check('a told result counts for nothing: only the replay does', !C.claim(H, { army, commands: [{ t: 0, kind: 'end' }], stars: 3 }).won);
  const cmds = Bt.autoCommands(g1.base, army, g1.seed, g1.townLevel, g1.extraSpace);
  const res = BC.replay({ base: g1.base, army, seed: g1.seed, commands: cmds, townLevel: g1.townLevel, extraSpace: g1.extraSpace });
  check('a careful attack with that army beats the garrison (at least one star)', res.stars >= 1, { stars: res.stars, pct: res.pct });
  const win = C.claim(H, { army, commands: cmds });
  const x = p.colonies.list.find(y => y.site === H);
  check('beating the garrison claims the site: the settlers leave, nothing paid', win.ok && win.won && x && x.status === 'voyage' && x.won > 0 && s.credits === cr0 && s.residents === res0 - C.rules.settlers, { win, cr: s.credits - cr0 });
  check('no trophies move, and it counts as a colony founded (Colony Week)', p.battle.trophies === tr0 && C.liveStats().founded === f0 + 1 && p.colonies.stats.taken === 1);
  check('a site already won cannot be taken again', !C.canTake(H).ok);
  // richer tribute once it is settled
  W.advance(C.rules.foundMinutes * MIN + 1000); W.advance(4 * HOUR + 1000);
  const vc = C.view().colonies.find(y => y.id === H);
  const base1 = W.Meta.expeditionCost(W.SECTORS[x.region]) / C.rules.tributeDiv;
  check('a won site pays half as much again (tribute 1.5x)', vc.lvl === 1 && vc.held && near(vc.rate, base1 * C.rules.heldMul, 0.01), { rate: vc.rate, want: base1 * C.rules.heldMul });
  // level 3: the storehouse at home
  W.Sim.touch(); const st2 = W.Sim.totals().storage;
  x.lvl = 3; x.up = null; x.readyAt = null; W.Sim.touch();
  const st3 = W.Sim.totals().storage;
  check('a colony at level 3 adds 15% storage at home', C.storageMul() === 1 + C.rules.storePerTop && Math.abs(st3 - Math.round(st2 * (1 + C.rules.storePerTop))) <= 1, { st2, st3 });
  check('the colony card says so', C.view().colonies.find(y => y.id === H).store === C.rules.storePerTop);
  x.lvl = 2; W.Sim.touch();
  check('below level 3 there is no storehouse', C.storageMul() === 1 && W.Sim.totals().storage === st2);
  check('battle.js offers the game its own fight (no trophies, no spoils)', typeof Bt.fightLocal === 'function');
  // the save keeps the stamp and the counters
  W.Meta.save();
  const W2 = makeWorld({ storage: W.storage, clock: ck, extra: BATTLE_SRC.concat(COLONY_SRC) }); W2.Meta.init();
  const y2 = W2.Meta.profile.colonies.list.find(y => y.site === H);
  check('saved and loaded: the won colony, its stamp and the counters', y2 && y2.won === x.won && W2.Meta.profile.colonies.stats.taken === 1 && W2.Meta.profile.colonies.stats.attacks === 3);
}

// ============================================================ leagues of towns, the game's side (js/leagues.js, LEAGUES.md)
const LEAGUES_SRC = { f: 'leagues.js', code: fs.readFileSync(path.join(ROOT, 'leagues.js'), 'utf8') };
async function testLeagues() {
  sec('leagues: weekly counting in the save, the Monday reset, old and newer saves, the off state');
  const MON0 = Date.UTC(2026, 11, 14, 0, 0, 0);                    // a Monday 00:00 UTC
  const lw = makeWorld({ start: MON0 + 3 * DAY + 5 * HOUR, extra: [LEAGUES_SRC] });
  const Lg = lw.G('Leagues');
  check('the week id is the Monday, as the server counts it', Lg.weekOf(MON0 + 3 * DAY) === '2026-12-14' && Lg.weekOf(MON0 - 1) === '2026-12-07' && Lg.weekOf(MON0) === '2026-12-14' && Lg.weekOf(MON0 + 7 * DAY - 1) === '2026-12-14');
  check('the week starts at Monday 00:00 UTC', Lg.weekStart(MON0 + 2 * DAY + 123) === MON0);
  check('no window: nothing is asked and nothing shows', Lg.status === 'unknown' && Lg.visible() === false);

  // an old save, made before leagues: it loads unchanged and counting starts from that moment
  const old = makeWorld({ start: MON0 + 3 * DAY });
  old.Meta.init(); old.Meta.profile.stats.buildsDone = 7; old.Meta.profile.stats.collects = 30; old.Meta.save();
  const before = old.storage.getItem('portsolace.profile.v2');
  const clock = { now: MON0 + 3 * DAY + HOUR };
  const W1 = makeWorld({ storage: old.storage, clock, extra: [LEAGUES_SRC] }); W1.Meta.init();
  const L1 = W1.G('Leagues'), P1 = () => W1.Meta.profile;
  check('an old save loads with its own counters untouched', P1().stats.buildsDone === 7 && P1().stats.collects === 30 && JSON.parse(before).league === undefined);
  let c = L1.counts(clock.now);
  check('an old save starts the week at zero (nothing from before is counted)', c && c.week === '2026-12-14' && c.counts.build === 0 && c.counts.collect === 0 && c.counts.voyage === 0 && c.counts.colony === 0, c);
  check('nothing in the counts is a battle', c && Object.keys(c.counts).join() === 'build,collect,voyage,colony');
  // play: two builds (one an upgrade), five collections, one expedition
  P1().stats.buildsDone += 1; P1().stats.upgrades = (P1().stats.upgrades | 0) + 1; P1().stats.collects += 5; P1().stats.expeditionsLaunched = (P1().stats.expeditionsLaunched | 0) + 1;
  c = L1.counts(clock.now);
  check('builds and upgrades, collections and expeditions are counted', c.counts.build === 2 && c.counts.collect === 5 && c.counts.voyage === 1, c.counts);
  W1.Meta.save();
  // reload: the same totals, not twice
  const W2 = makeWorld({ storage: old.storage, clock, extra: [LEAGUES_SRC] }); W2.Meta.init();
  const c2 = W2.G('Leagues').counts(clock.now);
  check('a reload counts nothing twice', c2.counts.build === 2 && c2.counts.collect === 5 && c2.counts.voyage === 1, c2.counts);
  // offline catch-up: the game shut for hours; whatever settled while away is counted once, and a second load adds nothing
  clock.now += 5 * HOUR; W2.Meta.tick(clock.now); W2.Meta.profile.stats.buildsDone += 1; W2.Meta.save();
  const W3 = makeWorld({ storage: old.storage, clock, extra: [LEAGUES_SRC] }); W3.Meta.init();
  const c3 = W3.G('Leagues').counts(clock.now), c3b = W3.G('Leagues').counts(clock.now);
  check('offline catch-up counts a finished build once, and asking again adds nothing', c3.counts.build === 3 && c3b.counts.build === 3, c3.counts);
  // the week and its base, in the save
  const W3P = W3.Meta.profile, was = W3P.stats.collects;
  check('the save keeps the week and its base', W3P.league && W3P.league.v === 1 && W3P.league.week === '2026-12-14' && W3P.league.base.build === 7);
  // the Monday reset
  clock.now = MON0 + 7 * DAY + 60e3;
  const c4 = W3.G('Leagues').counts(clock.now);
  check('the UTC Monday starts a new week at zero', c4.week === '2026-12-21' && c4.counts.build === 0 && c4.counts.collect === 0, c4);
  W3P.stats.collects = was + 2;
  check('and counts on from there', W3.G('Leagues').counts(clock.now).counts.collect === 2);
  // a counter that went down (an older save brought back from the cloud) never counts below zero and restarts from there
  W3P.stats.collects = 0;
  const c5 = W3.G('Leagues').counts(clock.now);
  check('a counter that went down counts zero, never negative', c5.counts.collect === 0);
  W3P.stats.collects = 3;
  check('...and counts again from there', W3.G('Leagues').counts(clock.now).counts.collect === 3);

  // a save from a newer game: its league record is left exactly as it is and nothing is counted or sent
  const nw = makeWorld({ storage: old.storage, clock, extra: [LEAGUES_SRC] }); nw.Meta.init();
  nw.Meta.profile.league = { v: 2, week: '2026-12-21', base: { build: 1 }, extra: { keep: true } };
  const snap = JSON.stringify(nw.Meta.profile.league);
  check('a newer league record is not counted', nw.G('Leagues').counts(clock.now) === null);
  check('...and is not changed', JSON.stringify(nw.Meta.profile.league) === snap);
  nw.Meta.profile.league = 'something else';
  check('a league field this game does not understand is left alone', nw.G('Leagues').counts(clock.now) === null && nw.Meta.profile.league === 'something else');
  nw.Meta.profile.league = { v: 1, week: '2026-12-21', base: { build: 0, collect: 0, voyage: 0, colony: 0 }, later: 'kept' };
  nw.G('Leagues').counts(clock.now);
  check('fields added by a newer game of the same version are kept', nw.Meta.profile.league.later === 'kept');
  // an older game (no leagues.js) loads a save with a league record and saves it back untouched
  const og = makeWorld({ storage: old.storage, clock }); og.Meta.init();
  og.Meta.profile.league = { v: 1, week: '2026-12-21', base: { build: 3, collect: 0, voyage: 0, colony: 0 } }; og.Meta.save();
  const og2 = makeWorld({ storage: old.storage, clock }); og2.Meta.init();
  check('an older game keeps the league record it does not know', og2.Meta.profile.league && og2.Meta.profile.league.base.build === 3);

  // ---- the service: off, unreachable, signed out, reporting
  const ACC = (answers, o = {}) => {
    const calls = [];
    const acc = {
      available: o.available !== false, state: { signedIn: !!o.signedIn },
      leagues: async (p, opts) => { calls.push({ p, body: opts && opts.body }); const a = answers[p]; return typeof a === 'function' ? a(opts) : a || { ok: false, code: 'offline', status: 0 }; },
      leaguesProbe: async () => { calls.push({ p: 'probe' }); const a = answers.probe; return a || { ok: false, code: 'offline', status: 0 }; },
      on() { return acc; },
    };
    return { acc, calls };
  };
  const mk = (answers, o) => {
    const w = makeWorld({ storage: old.storage, clock, extra: [LEAGUES_SRC] }); w.Meta.init();
    const a = ACC(answers, o); w.ctx.Account = a.acc;
    if (o && o.session) w.ctx.sessionStorage = o.session;
    return { w, L: w.G('Leagues'), calls: a.calls };
  };
  const OFF = { ok: false, code: 'leagues-off', status: 404, error: 'leagues-off' }, P_OFF = { ok: true, leagues: 'off' }, P_ON = { ok: true, leagues: 'on' };
  const memSession = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; };
  const sess = memSession();
  let t = mk({ probe: P_OFF, me: OFF }, { signedIn: true, session: sess });
  await t.L.probe(); await t.L.probe(); await t.L.report(true); await t.L.refresh();
  check('leagues-off: one plain request (GET /health), then nothing is asked again', t.calls.length === 1 && t.calls[0].p === 'probe', t.calls);
  check('leagues-off: no menu row', t.L.visible() === false && t.L.status === 'off' && t.L.menuMeta() === '');
  t = mk({ probe: P_OFF, me: OFF }, { signedIn: true, session: sess });
  await t.L.probe();
  check('leagues-off is remembered for the session: the next page asks nothing', t.calls.length === 0 && t.L.visible() === false);
  t = mk({ probe: P_OFF }, { signedIn: false });
  await t.L.probe();
  check('signed out and leagues-off: the same one request and no row', t.calls.length === 1 && t.calls[0].p === 'probe' && !t.L.visible());
  t = mk({}, { signedIn: true, session: memSession() });
  await t.L.probe(); await t.L.probe(); await t.L.report(true);
  check('unreachable the first time: one request, no row, no retry', t.calls.length === 1 && !t.L.visible() && t.L.status === 'off');
  t = mk({}, { signedIn: true, available: false });
  await t.L.probe();
  check('no account service in this build: nothing is asked', t.calls.length === 0 && !t.L.visible());
  t = mk({ probe: P_ON }, { signedIn: false });
  await t.L.probe();
  check('pacing (1221): below level 5 leagues stay hidden even while on', t.L.visible() === false && t.L.unlocked() === false && t.L.menuMeta() === '');
  t.w.Meta.bestLevel = () => t.L.UNLOCK_LEVEL;
  check('signed out while leagues are on: the row shows (it offers to sign in)', t.L.visible() === true && t.calls.length === 1);
  check('pacing (1221): at level 5 the row is marked New until the sheet is opened', t.L.isNew() === true && /New/.test(t.L.menuMeta()));
  t.w.Meta.profile.leagueIntro = { at: 1, seen: 2 };
  check('pacing (1221): once opened, no New mark', t.L.isNew() === false && !/New/.test(t.L.menuMeta()));

  // reporting: signed in, in a league, only when a total changed, at most once a minute, never battles
  const ME = { ok: true, week: { id: '2026-12-21', startsAt: MON0 + 7 * DAY, endsAt: MON0 + 14 * DAY }, league: { id: 'lg_x', name: 'Amber Harbour', emblem: 3, size: 2, max: 20, members: [], board: [], completed: 0, chests: [], signals: [] }, you: {}, rejoinAt: 0 };
  let sent = [];
  t = mk({ probe: P_ON, me: ME, report: o => { sent.push(o.body); return { ok: true, credited: {}, done: 0 }; } }, { signedIn: true, session: memSession() });
  t.w.Meta.bestLevel = () => t.L.UNLOCK_LEVEL;
  await t.L.probe();
  check('leagues on and in a league: the row shows', t.L.visible() === true);
  t.w.Meta.profile.league = undefined;
  t.L.counts(clock.now);                                            // the week starts here
  let r = await t.L.report();
  check('nothing done yet: nothing is sent', r === null && sent.length === 0);
  t.w.Meta.profile.stats.collects += 4;
  r = await t.L.report();
  check('a change is sent with the week id and the four kinds only', sent.length === 1 && sent[0].week === '2026-12-21' && sent[0].counts.collect === 4 && !('battle' in sent[0].counts) && typeof sent[0].playerId === 'string', sent[0]);
  t.w.Meta.profile.stats.collects += 1;
  await t.L.report();
  check('within a minute: nothing more is sent', sent.length === 1);
  clock.now += 62e3;
  await t.L.report();
  check('after a minute the new total is sent', sent.length === 2 && sent[1].counts.collect === 5);
  clock.now += 62e3;
  await t.L.report();
  check('no change: nothing is sent', sent.length === 2);
  check('the last total sent is kept in the save, so a reload does not send it again', t.w.Meta.profile.league.sent && t.w.Meta.profile.league.sent.counts.collect === 5);
  // refusals
  const tr = mk({ probe: P_ON, me: ME, report: { ok: false, code: 'city-too-small', status: 409, need: 3 } }, { signedIn: true, session: memSession() });
  await tr.L.probe(); tr.w.Meta.profile.league = undefined; tr.L.counts(clock.now); tr.w.Meta.profile.stats.collects += 2;
  await tr.L.report(); const n1 = tr.calls.length; clock.now += 62e3; await tr.L.report();
  check('city-too-small: no new report for half an hour', tr.calls.length === n1 && tr.L._state.note && tr.L._state.note.need === 3);
  const tq = mk({ probe: P_ON, me: ME, report: { ok: false, code: 'too-new', status: 409, readyAt: clock.now + 5 * HOUR } }, { signedIn: true, session: memSession() });
  await tq.L.probe(); tq.w.Meta.profile.league = undefined; tq.L.counts(clock.now); tq.w.Meta.profile.stats.collects += 2;
  await tq.L.report(); const n2 = tq.calls.length; clock.now += 2 * HOUR; await tq.L.report();
  check('too-new: no new report until the account is old enough', tq.calls.length === n2);
  const tl = mk({ probe: P_ON, me: ME, report: OFF }, { signedIn: true, session: memSession() });
  await tl.L.probe(); tl.w.Meta.profile.league = undefined; tl.L.counts(clock.now); tl.w.Meta.profile.stats.collects += 2;
  await tl.L.report(true);
  check('leagues switched off later: the row goes and reporting stops', !tl.L.visible() && tl.L.status === 'off');
  const ts = mk({ probe: P_ON, me: ME }, { signedIn: false, session: memSession() });
  ts.L._state.status = 'on'; ts.L._state.me = ME; ts.w.Meta.profile.stats.collects += 2;
  await ts.L.report(true);
  check('signed out: nothing is sent', ts.calls.length === 0);
}

// leagues, review round: the server's week, a future week, a bad base, battle-only reports, the waits, the help rule,
// escaping, the refusal notes, a failed list and a change of account
async function testLeaguesReview() {
  sec('leagues (review): the server week, a future week, bad bases, battles, the waits, help, escaping, notes, sign-out');
  const MON0 = Date.UTC(2026, 11, 14, 0, 0, 0), clock = { now: MON0 + 2 * DAY + 3 * HOUR };
  const base = makeWorld({ clock }); base.Meta.init(); base.Meta.profile.stats.buildsDone = 7; base.Meta.profile.stats.collects = 40; base.Meta.save();
  const P_ON = { ok: true, leagues: 'on' };
  const meOf = (week, extra) => Object.assign({ ok: true, week: { id: week, startsAt: Date.parse(week + 'T00:00:00Z'), endsAt: Date.parse(week + 'T00:00:00Z') + 7 * DAY },
    league: { id: 'lg_x', name: 'Amber Harbour', emblem: 3, size: 2, max: 20, members: [{ seat: 1, name: 'Hill', points: 3 }, { seat: 2, name: null, points: 0, you: true }], board: [], completed: 4,
      chests: [{ tier: 1, tasks: 4, hours: 1, reached: true, claimed: false }, { tier: 2, tasks: 8, hours: 2, reached: false, claimed: false }, { tier: 3, tasks: 12, hours: 4, reached: false, claimed: false }], signals: [] },
    you: { done: {}, caps: {} }, rejoinAt: 0 }, extra || {});
  const mk = (answers, signedIn = true) => {
    const w = makeWorld({ storage: base.storage, clock, extra: [LEAGUES_SRC] }); w.Meta.init();
    const calls = [];
    w.ctx.Account = { available: true, state: { signedIn }, on() { return this; },
      leagues: async (p, o) => { calls.push({ p, body: o && o.body, at: clock.now }); const a = answers[p]; return typeof a === 'function' ? a(o) : a || { ok: false, code: 'offline', status: 0 }; },
      leaguesProbe: async () => { calls.push({ p: 'probe' }); return P_ON; } };
    return { w, L: w.G('Leagues'), calls, P: () => w.Meta.profile, sent: () => calls.filter(c => c.p === 'report') };
  };

  // 1. the server's week is trusted once known; a future week in the save is dropped without a backlog
  let t = mk({ me: meOf('2026-12-21') });
  await t.L.probe();
  check('the server\'s week id is used once /leagues/me has said it', t.L.counts(clock.now).week === '2026-12-21');
  t = mk({ me: meOf('2026-12-14') });
  t.P().league = { v: 1, week: '2027-01-04', base: { build: 0, collect: 0, voyage: 0, colony: 0 }, wins: 0 };
  await t.L.probe();
  const fut = t.L.counts(clock.now);
  check('a future week in the save (a clock once ahead) is dropped, and nothing done before counts as one week', fut.week === '2026-12-14' && fut.counts.build === 0 && fut.counts.collect === 0, fut);
  // 3. a missing or broken base counts from now, never the lifetime
  t.P().league = { v: 1, week: '2026-12-14', base: { build: 'x', collect: null, voyage: -4 }, wins: 0 };
  const bad = t.L.counts(clock.now);
  check('a base that is not a number counts from now, not the whole lifetime', bad.counts.build === 0 && bad.counts.collect === 0 && bad.counts.voyage === 0, bad.counts);
  t.P().stats.collects += 2;
  check('...and counts on from there', t.L.counts(clock.now).counts.collect === 2);

  // 2. a battle win alone is reported (without a battle count), still at most once a minute
  t = mk({ me: meOf('2026-12-14'), report: { ok: true, credited: {}, done: { battle: 1 } } });
  await t.L.probe();
  t.P().battle = Object.assign(t.P().battle || {}, { wins: ((t.P().battle || {}).wins | 0) });
  t.L.counts(clock.now);
  check('nothing new: nothing sent', (await t.L.report()) === null && t.sent().length === 0);
  t.P().battle.wins += 1;
  await t.L.report();
  check('a battle win alone is reported, with no battle count in it', t.sent().length === 1 && !('battle' in t.sent()[0].body.counts), t.sent());
  t.P().battle.wins += 1;
  await t.L.report();
  check('a second win within the minute waits', t.sent().length === 1);
  clock.now += 62e3; await t.L.report();
  check('...and goes after it', t.sent().length === 2);
  check('the server\'s weekly total from the report becomes the help shown', t.L._helped() === true);

  // the waits after a refusal
  const waits = async (answer, after, label, me) => {
    const x = mk({ me: me || meOf('2026-12-14'), report: answer }); await x.L.probe(); x.L.counts(clock.now); x.P().stats.collects += 1;
    await x.L.report(); const n = x.sent().length;
    clock.now += after[0]; x.P().stats.collects += 1; await x.L.report();
    const held = x.sent().length === n;
    clock.now += after[1]; await x.L.report();
    check(label, n === 1 && held && x.sent().length === 2, x.sent().length);
    return x;
  };
  await waits({ ok: false, status: 429, code: 'http-429', retryAfter: 150 }, [100e3, 60e3], '429: no report before the time the server asked for, then one');
  await waits({ ok: false, code: 'offline', status: 0 }, [4 * 60e3, 62e3], 'offline: the next report waits five minutes');
  let srvWeek = '2026-12-14';   // the server moves to the next week; its /leagues/me then says so too
  const wc = await waits(() => { srvWeek = '2026-12-21'; return { ok: false, status: 409, code: 'week-changed', week: srvWeek }; }, [9 * 60e3, 62e3], 'week-changed: reports wait ten minutes', () => meOf(srvWeek));
  check('week-changed: the server\'s week is taken and counting starts afresh in it', wc.L.counts(clock.now).week === '2026-12-21');

  // the refusal notes and the help rule, in the panel's markup
  const small = mk({ me: meOf('2026-12-14'), report: { ok: false, status: 409, code: 'city-too-small', need: 3 } }); await small.L.probe(); small.L.counts(clock.now); small.P().stats.collects += 1; await small.L.report();
  const smallMe = small.L.me;
  check('city-too-small: the panel says the level needed', /reaches level 3/.test(small.L._view(smallMe)));
  const young = mk({ me: meOf('2026-12-14'), report: { ok: false, status: 409, code: 'too-new', readyAt: clock.now + 5 * HOUR } }); await young.L.probe(); young.L.counts(clock.now); young.P().stats.collects += 1; await young.L.report();
  check('too-new: the panel says the account must be a day old', /a day old/.test(young.L._view(young.L.me)));
  const noHelp = small.L._view(smallMe);
  check('a chest that is open but this account has not helped (a service from before 1221\'s review): "Help first", no Claim', /Help first/.test(noHelp) && !/data-lg="claim:1"/.test(noHelp));
  check('...and no "Chest ready" in the menu', !/Chest ready/.test(small.L.menuMeta()));
  smallMe.you.done = { battle: 1 };
  check('help in any league this week (you.done) shows Claim and "Chest ready"', /data-lg="claim:1"/.test(small.L._view(smallMe)) && /Chest ready/.test(small.L.menuMeta()));
  // escaping
  const evil = '<img src=x onerror=alert(1)>';
  const em = meOf('2026-12-14'); em.league.name = evil; em.league.members[0].name = evil; em.league.signals = [{ seat: 1, signal: 'hello' }];
  const ev = small.L._view(em);
  check('names from the server are escaped in the league view', !ev.includes('<img') && ev.includes('&lt;img'));
  small.L._state.list = [{ id: '"><script>x</script>', name: evil, emblem: 99, size: 1, max: 20, completed: 0 }];
  const fv = small.L._view({ league: null, rejoinAt: 0 });
  check('names and ids in the list are escaped', !fv.includes('<img') && !fv.includes('<script>') && fv.includes('&lt;img'));
  small.L._state.list = 'error';
  const lf = small.L._view({ league: null, rejoinAt: 0 });
  check('a list that could not be loaded says so, with Try again (not "no league has room")', /could not be loaded/.test(lf) && /data-lg="list"/.test(lf) && !/has room right now/.test(lf));
  // 7. a change of account keeps nothing
  const so = small.L._state; so.note = { kind: 'small', need: 3 }; so.nextAt = clock.now + HOUR; so.list = []; so.wk = '2026-12-14';
  small.w.ctx.Account.state.signedIn = false; small.L._onAccount();
  check('signing out clears the league, the waits, the notes, the list and the server week', so.me === null && so.note === null && so.nextAt === 0 && so.list === null && so.wk === null);
}

// ============================================================ the resort (RESORT.md; js/tourism.js)
// Runs where the data holds a TOURISM block. tourism.js loads as an extra file, so every section above and the pacing
// bots run exactly as before.
const TOURISM_SRC = (() => { const f = path.join(ROOT, 'tourism.js'); return fs.existsSync(f) ? [{ f: 'tourism.js', code: fs.readFileSync(f, 'utf8') }] : null; })();
function testTourism() {
  sec('Resort: the save, opening at level 4, building, stars, liners, the bank, the season, reviews, balance');
  if (!TOURISM_SRC) { console.log('  (no tourism.js here: skipped)'); return; }
  const strip = p => { const o = JSON.parse(JSON.stringify(p)); delete o.tourism; delete o.savedAt; delete o.lastSeenAt; for (const id in o.sectors) for (const k in o.sectors[id].cells) delete o.sectors[id].cells[k].at; return JSON.stringify(o); };

  // a game without the TOURISM block: off, and every hook a no-op
  const noData = SOURCES.map(x => x.f === 'data2.js' ? { f: x.f, code: x.code.replace(/\nconst TOURISM = [\s\S]*$/, '\n') } : x);
  const N = makeWorld({ sources: noData, extra: TOURISM_SRC }); N.Meta.init();
  const TN = N.G('Tourism');
  check('a world without TOURISM: Tourism.on is false and the hooks do nothing', TN.on === false && TN.wing() === null && TN.timers().length === 0 && TN.badge() === 0 && !('tourism' in N.Meta.profile));

  // an old save, from a game without the resort, loads in one with it: defaults added, nothing else changed
  const storage = makeStorage(), clock = { now: START };
  const A = makeWorld({ storage, clock }); A.Meta.init(); A.placeNear('dock'); A.placeNear('solar'); A.advance(10 * MIN); A.Meta.save();
  const B = makeWorld({ storage, clock, extra: TOURISM_SRC }); B.Meta.init();
  const T = B.G('Tourism'), P = () => B.Meta.profile, TP = () => P().tourism;
  check('tourism.js is on where the data has TOURISM, with five attractions (venues; heritage ones besides)', T.on === true && T.attractions.filter(a => !a.heritage).length === 5, { on: T.on, n: T.attractions.length });
  check('an old save gets profile.tourism with the defaults', TP() && TP().v === 1 && TP().told === 0 && TP().seen === 0 && Object.keys(TP().list).length === 0 && TP().bank === 0, TP());
  check('nothing else in the old save changes', strip(P()) === strip(A.Meta.profile));
  // a broken block is cleaned
  // the first two venues with no level rule of their own (a lodging venue opens at level 5, 1223)
  const i0 = T.attractions.findIndex(a => !a.needLevel && !a.heritage), i1 = T.attractions.findIndex((a, i) => i > i0 && !a.needLevel && !a.heritage);
  const a0 = T.attractions[i0].id, a1 = T.attractions[i1].id;
  P().tourism = { v: 9, list: { [a0]: { lvl: 7, up: 2 }, atlantis: { lvl: 1 }, [a1]: { lvl: 0 } }, bank: -4, stats: null, reviews: [{ i: 999 }, 'x'], happy: 4 };
  B.Meta._fixup(P(), clock.now);
  check('fixup: empty builds go, values are clamped, an unknown attraction is parked in keep (not counted)', Object.keys(TP().list).join() === a0 && TP().list[a0].lvl === 3 && TP().list[a0].up === null && TP().bank === 0 && TP().happy === 1 && TP().reviews.length === 0 && TP().stats.built === 0 && Object.keys(TP().keep).filter(id => !TP().list[id]).join() === 'atlantis' && TP().keep.atlantis.lvl === 1 && T.nextStar().have.n === 1, TP());
  // 1222 review: a newer release's venue (1223's restaurant, casino) is kept exactly as it was, through saves, loads and later fixups
  P().tourism = { v: 1, list: { [a0]: { lvl: 2, up: null }, arcade: { lvl: 3, up: null, readyAt: null, totalMs: 0 }, gallery: { lvl: 1, up: 2, readyAt: clock.now + HOUR, totalMs: 4 * HOUR } }, keep: { spaceport: { lvl: 2, up: null } }, home: 'station', moved: 5, bank: 0 };
  const newer = JSON.stringify({ restaurant: P().tourism.list.arcade, casino: P().tourism.list.gallery, spaceport: P().tourism.keep.spaceport });
  B.Meta._fixup(P(), clock.now); B.Meta._fixup(P(), clock.now + DAY);
  check('a newer save\'s venues this game does not know are parked in keep, untouched, and its other fields stay', Object.keys(TP().list).join() === a0 && JSON.stringify({ restaurant: TP().keep.arcade, casino: TP().keep.gallery, spaceport: TP().keep.spaceport }) === newer && TP().home === 'station' && TP().moved === 5, TP());
  B.Meta.save(); const B2 = makeWorld({ storage, clock, extra: TOURISM_SRC }); B2.Meta.init();
  check('...and survive a save and a load', JSON.stringify({ restaurant: B2.Meta.profile.tourism.keep.arcade, casino: B2.Meta.profile.tourism.keep.gallery, spaceport: B2.Meta.profile.tourism.keep.spaceport }) === newer);
  P().tourism = { v: 1, list: {}, keep: { [a1]: { lvl: 2, up: null }, [a0]: 'x' } }; B.Meta._fixup(P(), clock.now);
  check('a kept venue this game knows comes back into the resort', TP().list[a1] && TP().list[a1].lvl === 2 && TP().keep[a1] === TP().list[a1] && !TP().keep[a0] && !TP().list[a0], TP());
  P().tourism = null; B.Meta._fixup(P(), clock.now);
  check('a town with no resort yet builds it in the eighth sector (1223), not beside the station', !T.rules.home || (TP().home === T.rules.home && T.home() === T.rules.home), TP().home);
  TP().home = 'station';   // the rows below: today's resort, beside the station (a save from 1221 keeps it there until it moves)

  // locked until the best town level is 4: nothing shows, nothing is said
  const s = B.Sim.state; s.credits = 5e6;
  B.record('tourism');
  B.Meta.tick(clock.now += 2000);
  const home = P().activeSector;
  P().sectors[home].level = 3; B.Meta.tick(clock.now += 2000);
  check('locked at level 3: no wing, no badge, no timers, no notice', !T.view().open && T.wing() === null && T.badge() === 0 && T.timers().length === 0 && TP().told === 0 && B.count('tourism') === 0 && !T.canBuild(a0).ok);
  // the level card may say it instead of a card of its own (ui/tourism.js levelSub -> Tourism.tell)
  P().sectors[home].level = 4;
  check('tell(): true once at level 4, then false', T.tell() === true && T.tell() === false && TP().told > 0);
  B.Meta.tick(clock.now += 2000);
  check('opened through the level card: no second "open" notice', B.events.filter(e => e.evt === 'tourism' && e.data.kind === 'open').length === 0);
  TP().told = 0; B.Meta.tick(clock.now += 2000); B.Meta.tick(clock.now += 2000);
  check('opened by the clock (a town already past level 4): one "open" notice, never repeated', B.events.filter(e => e.evt === 'tourism' && e.data.kind === 'open').length === 1);
  check('a "new" dot until the panel is first opened', T.badge() === true && T.wing() && T.wing().slots.length === 5);
  T.seen(); check('seen() clears the dot', T.badge() === 0 && TP().seen > 0);
  check('no stars and no liners with nothing built', T.stars() === 0 && TP().nextAt === 0 && T.view().guests === 0);

  // building: money (3 times the building it looks like) and goods, one at a time, a timer, skippable
  const att0 = T.attractions[i0], like0 = B.MODULES[att0.art], v0 = T.view().attractions.find(x => x.id === a0);
  check('level 1 costs three times the building it looks like', v0.next.cost === Math.round(like0.cost * 3 / 50) * 50, { cost: v0.next.cost, like: like0.cost });
  for (const g in v0.next.goods.goods.reduce((o, x) => (o[x.good] = x.qty, o), {})) s.stock[g] = 1000;
  const cr0 = s.credits, stock0 = JSON.parse(JSON.stringify(s.stock));
  const b0 = T.build(a0);
  check('build(): pays money and goods and starts a 30-minute timer', b0.ok && s.credits === cr0 - v0.next.cost && v0.next.goods.goods.every(g => s.stock[g.good] === stock0[g.good] - g.qty) && TP().list[a0].up === 1 && TP().list[a0].readyAt === clock.now + 30 * MIN, { b0, paid: cr0 - s.credits });
  check('one build at a time', !T.canBuild(a1).ok && /busy/i.test(T.canBuild(a1).why), T.canBuild(a1));
  check('a push timer for the build, under a kind the push Worker knows', T.timers().some(x => x.kind === 'upgrade' && x.dueAt === TP().list[a0].readyAt));
  const am0 = P().am = 500, sk = T.view().attractions.find(x => x.id === a0).skipAM, k0 = T.skip(a0);
  check('skip(): the normal skip price in Antimatter finishes it', k0.ok && P().am === am0 - sk && TP().list[a0].lvl === 1 && TP().stats.built === 1, { k0, sk, am: P().am });
  check('one attraction: 1 star', T.stars() === 1 && TP().nextAt === clock.now + 30 * MIN);

  // stars: different attractions, their levels together, happiness
  const setList = (lvls, happy) => { TP().list = {}; T.attractions.forEach((a, i) => { if (lvls[i]) TP().list[a.id] = { lvl: lvls[i], up: null, readyAt: null, totalMs: 0 }; }); TP().happy = happy; };
  setList([1, 1], 0); check('two attractions: 2 stars', T.stars() === 2);
  setList([2, 1, 1], 0.3); check('three attractions and 4 levels need 40% happiness for 3 stars', T.stars() === 2);
  setList([2, 1, 1], 0.45); check('... and with it: 3 stars', T.stars() === 3);
  setList([3, 2, 2, 1], 0.6); check('four attractions, 8 levels, 55% happiness: 4 stars', T.stars() === 4);
  setList([3, 3, 3, 2, 2], 0.8); check('five attractions, 13 levels, 70% happiness: 5 stars', T.stars() === 5);
  setList([3, 3, 3, 3, 3], 0.5); check('a top resort in an unhappy town stays at 3 stars', T.stars() === 3);
  const ns = (setList([1], 0.9), T.nextStar()); check('nextStar says what the next star wants', ns && ns.stars === 2 && ns.n === 2 && ns.have.n === 1, ns);

  // liners and the bank (3 stars, a known town income)
  setList([2, 1, 1], 0.5); TP().ref = 400; TP().bank = 0; TP().nextAt = clock.now + 30 * MIN; TP().reviews = [];
  const mon = Date.UTC(2026, 11, 14, 9, 0, 0);   // a Monday, UTC: no season
  clock.now = mon; TP().at = mon; TP().nextAt = mon + 30 * MIN;
  check('Monday is not Tourist season; Friday to Sunday are', !T.season() && T.season() === false && (() => { const c = clock.now; clock.now = mon + 4 * DAY; const f = T.season(); clock.now = mon + 6 * DAY + 14 * HOUR; const su = T.season(); clock.now = mon + 7 * DAY; const m2 = T.season(); clock.now = c; return f && su && !m2; })());
  const pay3 = T.payOf(3), g3 = T.guestsOf(3);
  check('a liner at 3 stars: 20 guests paying 20% of 30 minutes of town income (1223: up from 12%)', g3 === 20 && pay3 === Math.round(400 * 30 * 0.2), { pay3, g3 });
  B.advance(30 * MIN + 1000);
  check('after 30 minutes a liner has called and paid into the bank', TP().liners === 1 && TP().bank === pay3 && TP().stats.guests === 20 && TP().reviews.length === 1, { liners: TP().liners, bank: TP().bank });
  const rv = T.view().reviews[0];
  check('its review is fixed text from the data, with the stars of the day', rv && typeof rv.text === 'string' && rv.text.length > 5 && rv.stars === 3);
  B.advance(24 * HOUR);
  const cap = T.capOf(3);
  check('away a day: the bank stops at 8 hours of fees', TP().bank === cap && cap === Math.round(400 * 60 * 8 * 0.2), { bank: TP().bank, cap });
  check('a push timer for a full bank appears only while it is filling', !T.timers().some(x => x.id === 'resort:bank'));
  check('the badge counts a bank worth collecting', T.badge() === 1);
  const cr1 = s.credits, col = T.collect();
  check('collect(): the fees become money', col.ok && col.money === cap && s.credits === cr1 + cap && TP().bank === 0 && TP().stats.collected === cap);
  check('an empty bank cannot be collected', !T.collect().ok);
  check('the bank push timer is back while it fills', T.timers().some(x => x.id === 'resort:bank' && x.kind === 'expedition'));
  // the season: Friday UTC
  clock.now = mon + 4 * DAY + 9 * HOUR; TP().at = clock.now; TP().nextAt = clock.now + 1000; TP().bank = 0;
  B.advance(2000);
  check('Tourist season: half as many guests again, and their fees', T.guestsOf(3) === 30 && TP().bank === Math.round(400 * 30 * 0.2 * 1.5), { g: T.guestsOf(3), bank: TP().bank });
  // a clock set back pays nothing twice
  const bank2 = TP().bank, lin2 = TP().liners; clock.now -= 6 * HOUR; B.Meta.tick(clock.now); clock.now += 6 * HOUR; B.Meta.tick(clock.now);
  check('a clock set back and forward again pays nothing twice', TP().liners <= lin2 + 1 && TP().bank <= bank2 + Math.round(400 * 30 * 0.2 * 1.5), { liners: TP().liners - lin2, bank: TP().bank - bank2 });

  // balance: fees as a share of the town's bank income (1223, the owner's "lots of profit": 35% at 5 stars, 52% in season)
  const share = s3 => T.payOf(s3) * (60 / T.rules.linerMinutes) / (TP().ref * 60);
  clock.now = mon; const sh3 = share(3), sh5 = share(5), sh1 = share(1);
  check('3 stars pay about 20% of the town\'s bank income, 5 stars 35%, 1 star 6%', near(sh3, 0.2, 0.005) && near(sh5, 0.35, 0.005) && near(sh1, 0.06, 0.005), { sh1, sh3, sh5 });
  { const c = clock.now; clock.now = mon + 5 * DAY; const shs = share(5); clock.now = c; check('...and 5 stars in Tourist season about 52%', near(shs, 0.525, 0.006), shs); }
  // fees follow the town: the largest bank income seen, never less
  TP().ref = 0; B.Meta.tick(clock.now += 11e3);
  const live = B.Sim.totals().rate * B.Meta._rateBonus();
  check('fees are reckoned from the town\'s bank income while the game runs', near(TP().ref, live, 0.01) || (live < T.rules.minRef && T.payOf(3) === Math.round(T.rules.minRef * 30 * 0.2)), { ref: TP().ref, live });
  const big = TP().ref; TP().ref = big + 1000; B.Meta.tick(clock.now += 11e3);
  check('... and never fall when the town reads lower (a young region)', TP().ref === big + 1000);

  // no Math.random: two seeds, the same resort
  const run = seed => {
    const W2 = makeWorld({ clock: { now: START }, seed, extra: TOURISM_SRC }); W2.Meta.init(); const T2 = W2.G('Tourism'), p = W2.Meta.profile;
    p.sectors[p.activeSector].level = 4; p.tourism.home = 'station'; p.tourism.ref = 300; W2.Sim.state.credits = 1e7;
    for (const a of T2.attractions) { if (a.needLevel) p.sectors[p.activeSector].level = a.needLevel; for (const g in a.goods) W2.Sim.state.stock[g] = 999; T2.build(a.id); W2.advance(13 * HOUR); }
    W2.advance(3 * DAY);
    return JSON.stringify({ t: p.tourism, credits: Math.round(W2.Sim.state.credits) });
  };
  const r1 = run(1), r2 = run(99);
  check('no Math.random in the resort: two seeds give the same resort', JSON.parse(r1).t.liners > 0 && JSON.stringify(JSON.parse(r1).t) === JSON.stringify(JSON.parse(r2).t), { a: JSON.parse(r1).t.liners, b: JSON.parse(r2).t.liners });

  // the save keeps it
  B.Meta.save();
  const C = makeWorld({ storage, clock, extra: TOURISM_SRC }); C.Meta.init();
  check('saved and loaded: attractions, liners and reviews', JSON.stringify(C.Meta.profile.tourism.list) === JSON.stringify(TP().list) && C.Meta.profile.tourism.liners === TP().liners && C.Meta.profile.tourism.reviews.length === TP().reviews.length);
  // a game without tourism.js keeps the block as it is
  const D2 = makeWorld({ storage, clock }); D2.Meta.init();
  check('a game without tourism.js leaves profile.tourism alone', JSON.stringify(D2.Meta.profile.tourism) === JSON.stringify(C.Meta.profile.tourism));
}

// ============================================================ the sector specialties (SPECIALTY.md; js/specialty.js)
// specialty.js loads as an extra file here only (as tourism.js): every section above and the pacing bots run without it.
const SPECIALTY_SRC = (() => { const f = path.join(ROOT, 'specialty.js'); return fs.existsSync(f) ? [{ f: 'specialty.js', code: fs.readFileSync(f, 'utf8') }] : null; })();
const isObjT = v => !!v && typeof v === 'object' && !Array.isArray(v);
// the map's region card (Meta.onlyHere): run on each game's own data by the release gate
function testOnlyHere() {
  sec('The region card: what only this region can build, from the data alone');
  const W = makeWorld({}); W.Meta.init();
  const has = n => W.G(`typeof ${n} !== 'undefined'`);
  if (!has('SPECIALTY') || !has('TOURISM')) { console.log('  (no SPECIALTY here: skipped)'); return; }
  const S = W.G('SPECIALTY').sectors, T = W.G('TOURISM').attractions, ids = W.G('SECTOR_ORDER');
  check('neither specialty.js nor tourism.js is loaded here', !has('Specialty') && !has('Tourism'));
  const rows = ids.map(id => ({ id, o: W.Meta.onlyHere(id) }));
  check('all eight regions have a line with five parts, named as in the data', ids.length === 8 && rows.every(({ id, o }) => o && o.name === S[id].name && o.parts.length === 5
    && o.parts.join() === (S[id].kind === 'resort' ? T.filter(a => !a.heritage) : S[id].parts).map(a => a.name).join()), rows.map(x => x.id + ':' + (x.o ? x.o.parts.length : 0)));
  const R = rows.filter(x => x.o.resort);
  check('one region is the resort: no heritage part, and the place to stay opens at level 5', R.length === 1 && T.filter(a => a.heritage).every(a => !R[0].o.parts.includes(a.name)) && R[0].o.later.length === 1 && R[0].o.later[0].name === T[0].name && R[0].o.later[0].level === 5, R[0] && R[0].o);
  check('a region without a specialty, or an unknown one, gets no line', W.Meta.onlyHere('atlantis') === null && makeWorld({ sources: SOURCES.map(x => x.f === 'data2.js' ? { f: x.f, code: x.code.replace(/\nconst SPECIALTY = [\s\S]*$/, '\n') } : x) }).Meta.onlyHere('home') === null);
}

function testSpecialty() {
  sec('Specialties: the data, the save, opening with the sector, building, the bank, the tend tap, Collect all, balance');
  if (!SPECIALTY_SRC) { console.log('  (no specialty.js here: skipped)'); return; }
  // a game without the SPECIALTY block: off, and every hook a no-op
  const noData = SOURCES.map(x => x.f === 'data2.js' ? { f: x.f, code: x.code.replace(/\nconst SPECIALTY = [\s\S]*$/, '\n') } : x);
  const N = makeWorld({ sources: noData, extra: SPECIALTY_SRC }); N.Meta.init();
  const SN = N.G('Specialty');
  check('a game without SPECIALTY: off, every hook a no-op, the save untouched', SN.on === false && SN.works() === null && SN.timers().length === 0 && SN.badge() === 0 && SN.collectAll() === 0 && !('specialty' in N.Meta.profile));

  const storage = makeStorage(), clock = { now: Date.UTC(2026, 11, 14, 9, 0, 0) };
  const A = makeWorld({ storage, clock }); A.Meta.init(); A.placeNear('dock'); A.placeNear('solar'); A.advance(10 * MIN); A.Meta.save();
  const W = makeWorld({ storage, clock, extra: SPECIALTY_SRC }); W.Meta.init();
  const SP = W.G('Specialty'), GOODS = W.G('GOODS'), p = W.Meta.profile, s = W.Sim.state, X = sid => p.specialty.list[sid];
  const works = SP.sectors.filter(id => !SP.specs[id].resort);
  check('every sector has its specialty: seven works and the resort in the eighth', SP.on && SP.sectors.length === 8 && works.length === 7 && !!SP.specs.aurelia && SP.specs.aurelia.resort === true, SP.sectors);
  check('each works has five parts, each drawn from a building of the game, and a tend line', works.every(id => SP.specs[id].parts.length === 5 && SP.specs[id].parts.every(a => !!W.MODULES[a.like || a.art]) && SP.specs[id].tend.length > 3));
  check('its product is goods of the game', works.every(id => Object.keys(SP.specs[id].goods).length > 0 && Object.keys(SP.specs[id].goods).every(g => !!GOODS[g])));
  const shareSum = works.reduce((a, id) => a + SP.specs[id].share, 0);
  check('the mine earns 8% of bank income at full, the works 6%, the others 5%: all seven about 39%', SP.specs.kessler.share === 0.08 && SP.specs.marrow.share === 0.06 && near(shareSum, 0.39, 0.005), shareSum);
  check('an old save gets profile.specialty with the defaults, nothing else changes', p.specialty && p.specialty.v === 1 && Object.keys(p.specialty.list).length === 0 && (() => { const o = JSON.parse(JSON.stringify(p)), q = JSON.parse(JSON.stringify(A.Meta.profile)); for (const x of [o, q]) { delete x.specialty; delete x.savedAt; delete x.lastSeenAt; for (const id in x.sectors) for (const k in x.sectors[id].cells) delete x.sectors[id].cells[k].at; } return JSON.stringify(o) === JSON.stringify(q); })());
  // a broken block is cleaned
  const K = SP.specs.kessler, k0 = K.parts[0].id, k1 = K.parts[1].id, g0 = Object.keys(K.goods)[0];
  p.specialty = { v: 3, ref: -5, known: { atlantis: 1, kessler: 'x' }, fresh: { home: 1 }, list: { kessler: { parts: { [k0]: { lvl: 9 }, nope: { lvl: 1 }, [k1]: { lvl: 0 } }, bank: -3, goods: { [g0]: -1, fish: 4 }, stats: null }, aurelia: {}, atlantis: {} } };
  W.Meta._fixup(p, clock.now);
  check('fixup: empty builds go, values are clamped; a sector, a part and goods this game does not know are kept apart, untouched', Object.keys(X('kessler').parts).join() === k0 && X('kessler').parts[k0].lvl === 3 && X('kessler').bank === 0 && X('kessler').goods[g0] === 0 && X('kessler').goods.fish === 4 && X('kessler').keep.nope.lvl === 1 && !p.specialty.list.aurelia && !p.specialty.keep.aurelia && !p.specialty.list.atlantis && isObjT(p.specialty.keep.atlantis) && Object.keys(p.specialty.known).join() === 'atlantis' && Object.keys(p.specialty.fresh).length === 0, p.specialty);
  // 1223 review: what a newer release adds (a sector, a part) is never destroyed by this copy, and comes back when known
  p.specialty = { v: 1, ref: 0, known: {}, fresh: {}, knownN: 0, list: {}, keep: { kessler: { parts: { [k0]: { lvl: 2 } }, keep: { [k1]: { lvl: 1 } }, bank: 7 } } };
  W.Meta._fixup(p, clock.now);
  check('a kept sector and a kept part this game knows come back', X('kessler') && X('kessler').parts[k0].lvl === 2 && X('kessler').parts[k1].lvl === 1 && X('kessler').bank === 7 && !p.specialty.keep.kessler && Object.keys(X('kessler').keep).length === 0, p.specialty);
  p.specialty = null; W.Meta._fixup(p, clock.now);

  // only where the sector is owned
  s.credits = 5e7; W.record('specialty');
  W.Meta.tick(clock.now += 2000);
  check('a sector not owned: no works, nothing to build, no badge, no push', !SP.open('kessler') && SP.works('kessler') === null && !SP.canBuild('kessler', k0).ok && SP.badge() === 0 && SP.timers().length === 0);
  p.unlocked.push('kessler');
  check('owned (and, here, no ladder): the works may be built; nothing is earned with nothing standing', SP.open('kessler') && SP.canBuild('kessler', k0).ok && SP.rateOf('kessler') === 0 && SP.works('kessler').slots.length === 5);
  // building: three times the building it is drawn from, goods, a 30-minute timer, one at a time, skippable
  const v0 = SP.view('kessler').parts[0], like = W.MODULES[K.parts[0].art];
  check('level 1 costs three times the building it is drawn from', v0.next.cost === Math.round(like.cost * 3 / 50) * 50, { cost: v0.next.cost, like: like.cost });
  for (const g of v0.next.goods.goods) s.stock[g.good] = 1000;
  const cr0 = s.credits, b0 = SP.build('kessler', k0);
  check('build(): pays money and goods and starts a 30-minute timer', b0.ok && s.credits === cr0 - v0.next.cost && X('kessler').parts[k0].up === 1 && X('kessler').parts[k0].readyAt === clock.now + 30 * MIN, b0);
  check('one build at a time in a specialty', !SP.canBuild('kessler', k1).ok && /busy/i.test(SP.canBuild('kessler', k1).why));
  check('a push timer for the build, under a kind the push Worker knows', SP.timers().some(x => x.kind === 'upgrade' && x.dueAt === X('kessler').parts[k0].readyAt));
  p.am = 500; const sk = SP.view('kessler').parts[0].skipAM, k = SP.skip('kessler', k0);
  check('skip(): the normal skip price in Antimatter finishes it', k.ok && p.am === 500 - sk && X('kessler').parts[k0].lvl === 1 && X('kessler').stats.built === 1, k);

  // the bank: a share of the best bank income, in proportion to the levels standing
  p.specialty.ref = 1200; const sx = X('kessler'); sx.bank = 0; sx.goods = {}; sx.at = clock.now; sx.tendAt = 0;
  const rate1 = SP.rateOf('kessler');
  check('one part at level 1: 1/15 of the mine\'s 8% of bank income', near(rate1, 1200 * 0.08 / 15, 1e-9), rate1);
  W.advance(HOUR);
  check('an hour away: an hour of output, money and goods', near(sx.bank, rate1 * 60, 0.5) && Object.keys(K.goods).every(g => near(sx.goods[g], K.goods[g] * 1, 0.01)), { bank: sx.bank, goods: sx.goods });
  W.advance(2 * DAY);
  const cap = SP.capOf('kessler');
  check('away two days: the bank stops at 8 hours', near(sx.bank, cap, 0.5) && near(cap, rate1 * 60 * 8, 1), { bank: sx.bank, cap });
  check('a bank worth collecting counts on the badge', SP.badge() === 1);
  const st0 = W.Sim.totals(), room = st0.storage - st0.stockTotal, crA = s.credits, col = SP.collect('kessler');
  check('collect(): the money becomes credits and the goods go into stock as far as storage holds them', col.ok && col.money === Math.floor(cap) && s.credits === crA + col.money && Object.values(col.goods).reduce((a, b) => a + b, 0) <= Math.max(0, room), { col, room });
  // the tend tap: +25% for 24 hours, never less than 100%, nothing lost
  sx.bank = 0; sx.at = clock.now;
  const t1 = SP.tend('kessler');
  check('tend(): free, in good order for 24 hours', t1.ok && sx.tendAt === clock.now && SP.view('kessler').good && !SP.view('kessler').canTend);
  check('a second tend while in good order does nothing', !SP.tend('kessler').ok && sx.stats.tends === 1);
  W.advance(HOUR);
  check('in good order: +25% an hour', near(sx.bank, rate1 * 60 * 1.25, 0.5), sx.bank);
  sx.bank = 0; clock.now = sx.tendAt + 22 * HOUR; sx.at = clock.now; W.advance(4 * HOUR);
  check('across the end of good order: 2 hours at 125%, 2 at 100%', near(sx.bank, rate1 * 60 * (2 * 1.25 + 2), 0.5), sx.bank);
  sx.bank = 0; sx.at = clock.now; W.advance(HOUR);
  check('after it: exactly 100%, never less', near(sx.bank, rate1 * 60, 0.5) && !SP.view('kessler').good && SP.view('kessler').canTend, sx.bank);
  sx.bank = cap * 1.1; W.advance(HOUR);
  check('a bank over the cap (good order ran out) keeps what it holds', near(sx.bank, cap * 1.1, 0.01));
  // the clock
  sx.bank = 0; const atC = sx.at; SP.settle('kessler', clock.now - 3 * DAY);
  check('a clock set back: nothing comes in, the latest moment counted stays', sx.bank === 0 && sx.at === atC);
  SP.settle('kessler', clock.now + MIN);
  check('...and forward again: only the minute past it', near(sx.bank, rate1, 0.05), sx.bank);
  // Collect all: every open specialty's bank
  p.unlocked.push('sable');
  const S2 = SP.specs.sable; for (const a of S2.parts) for (const g in a.goods) s.stock[g] = 9999;
  SP.build('sable', S2.parts[0].id); W.advance(31 * MIN);
  X('sable').bank = 0; X('sable').at = clock.now; sx.bank = 0; sx.at = clock.now; W.advance(2 * HOUR);
  const want = Math.floor(X('sable').bank) + Math.floor(sx.bank), crB = s.credits, all = SP.collectAll();
  check('Collect all empties every specialty\'s bank', all === want && s.credits === crB + want && X('sable').bank < 1 && sx.bank < 1, { all, want });
  const tms = SP.timers().filter(x => /:bank$/.test(x.id));
  check('one "output is full" notice for all the specialties (the first bank to fill), not one each', tms.length === 1 && tms[0].id === 'specialty:bank' && tms[0].dueAt === Math.min(...['kessler', 'sable'].map(sid => clock.now + Math.ceil((SP.capOf(sid) - X(sid).bank) / (SP.rateOf(sid) * (X(sid).tendAt > 0 && clock.now < X(sid).tendAt + DAY ? 1.25 : 1))) * MIN)) && /output is full/.test(tms[0].title), tms);

  // the full mine: five parts at level 3, the whole 8%; its income is never part of the bank income it is reckoned from
  const rate0 = W.Sim.totals().rate;
  for (const a of K.parts) sx.parts[a.id] = { lvl: 3, up: null, readyAt: null, totalMs: 0 };
  check('the full mine (15 levels) earns 8% of the best bank income', near(SP.rateOf('kessler'), 1200 * 0.08, 1e-9) && SP.levelsOf('kessler').lv === 15, SP.rateOf('kessler'));
  check('no compounding: the town\'s bank income is the same with the specialty built', W.Sim.totals().rate === rate0, { rate0, now: W.Sim.totals().rate });
  // the shares of every specialty at full, and the resort at five stars (DESIGN.md: about +75%; the owner's 35% for the resort)
  const full = works.reduce((a, id) => a + SP.specs[id].share, 0), resort5 = 0.35;
  check('every specialty at full and a five-star resort, in money: 74% on top of bank income, 91% in Tourist season, 84% tended', near(full + resort5, 0.74, 0.006) && near(full + resort5 * 1.5, 0.915, 0.006) && near(full * 1.25 + resort5, 0.8375, 0.006), { full, resort5 });
  check('...all in (every works tended and Tourist season): 101% on top of bank income, never compounding', near(full * 1.25 + resort5 * 1.5, 1.0125, 0.006), { allIn: full * 1.25 + resort5 * 1.5 });
  // the goods the works make (units an hour, not a share of income): their value at the goods' base prices, untended
  const goodsHr = works.reduce((a, id) => a + Object.keys(SP.specs[id].goods).reduce((b, g) => b + SP.specs[id].goods[g] * 15 * GOODS[g].base, 0), 0);
  const gShare = ref => goodsHr / (ref * 60);
  check(`the specialties' goods at full: worth ${Math.round(goodsHr)} credits an hour at base prices (${(gShare(1200) * 100).toFixed(1)}% of a 1,200 a minute income, ${(gShare(5000) * 100).toFixed(1)}% of 5,000; +25% tended), capped at 8 hours and by storage`, goodsHr > 0 && gShare(1200) < 0.2 && gShare(5000) < 0.05, { goodsHr, at1200: gShare(1200), at5000: gShare(5000) });
  // no Math.random: two seeds, the same specialty
  const run = seed => {
    const W2 = makeWorld({ clock: { now: Date.UTC(2026, 11, 14, 9) }, seed, extra: SPECIALTY_SRC }); W2.Meta.init(); const S3 = W2.G('Specialty'), q = W2.Meta.profile;
    q.unlocked.push('kessler'); q.specialty.ref = 500; W2.Sim.state.credits = 1e8;
    for (const a of S3.specs.kessler.parts) { for (const g in a.goods) W2.Sim.state.stock[g] = 999; S3.build('kessler', a.id); W2.advance(13 * HOUR); if (a === S3.specs.kessler.parts[2]) S3.tend('kessler'); }
    W2.advance(3 * DAY);
    return JSON.stringify(q.specialty);
  };
  const r1 = run(1), r2 = run(99);
  check('no Math.random in the specialties: two seeds give the same works', JSON.parse(r1).list.kessler.stats.built === 5 && r1 === r2);
  // the save keeps it; a game without the file leaves it alone
  W.Meta.save();
  const C = makeWorld({ storage, clock, extra: SPECIALTY_SRC }); C.Meta.init();
  check('saved and loaded: parts, bank and good order', JSON.stringify(C.Meta.profile.specialty.list.kessler.parts) === JSON.stringify(sx.parts) && C.Meta.profile.specialty.list.kessler.tendAt === sx.tendAt);
  const D2 = makeWorld({ storage, clock }); D2.Meta.init();
  check('a game without specialty.js leaves profile.specialty alone', JSON.stringify(D2.Meta.profile.specialty) === JSON.stringify(C.Meta.profile.specialty));

  // the ladder: nothing in the first session; the system with three sectors (after colonies); one more a quiet session
  if (LADDER_SRC) {
    sec('Specialties and the ladder: three sectors, one card, then one specialty a quiet session, where the player is');
    const L0 = makeWorld({ seed: 31, start: MON, extra: SPECIALTY_SRC.concat([LADDER_SRC]) }); L0.Meta.init();
    const Lad = L0.G('Ladder'), S4 = L0.G('Specialty'), q = () => L0.Meta.profile, st = L0.Sim.state;
    const session = () => { L0.clock.now += Lad.GAP_MS + MIN; const r = Lad.tick(L0.clock.now); S4.tick(L0.clock.now); return r; };
    const tick = () => { L0.clock.now += MIN; const r = Lad.tick(L0.clock.now); S4.tick(L0.clock.now); return r; };
    for (const id of ['sable', 'kessler']) q().unlocked.push(id);
    const f1 = tick();
    check('a first session with three sectors: nothing shows, no specialty is open', f1 === null && !S4.anyOpen() && S4.badge() === 0 && Lad.due('specialties'));
    st.sector = 'kessler';                                        // the player is at the mine (only the reveal reads it)
    const r1 = session();
    check('the next session: the system\'s step, and the specialty of the sector the player is in', r1 === 'specialties' && S4.open('kessler') && !S4.open('home') && S4.badge() === true, { r1, known: q().specialty.known });
    const k1 = tick();
    check('nothing more that session', k1 === null && Object.keys(q().specialty.known).length === 1);
    st.sector = 'home';
    session();
    check('a later quiet session in another owned sector: its specialty, with a dot and no card', S4.open('home') && q().specialty.fresh.home === 1 && Object.keys(q().specialty.known).length === 2);
    st.sector = 'sable'; tick();
    check('one a session: a second sector waits for the next', !S4.open('sable'));
    const next0 = Lad.next; Lad.next = () => 'leagues';      // another system is due: its session comes first
    session();
    check('a quiet session with another system due on the ladder: no specialty becomes known', !S4.open('sable'));
    Lad.next = next0;
    session(); st.sector = 'home';
    check('...and arrives in the next quiet one', S4.open('sable'));
    S4.seen('home'); S4.seen('kessler'); S4.seen('sable');
    check('seen() clears the dots', q().specialty.fresh && Object.keys(q().specialty.fresh).length === 0 && S4.badge() !== true);
  }
}

// ============================================================ the resort at Aurelia Gate (SPECIALTY.md; js/tourism.js, 1223)
function testAurelia() {
  sec('Aurelia Resort: only at the eighth sector, the level 5 hotel, the move card for today\'s resort, heritage, the Star Casino\'s words');
  if (!TOURISM_SRC) { console.log('  (no tourism.js here: skipped)'); return; }
  const W = makeWorld({ seed: 8, extra: TOURISM_SRC }); W.Meta.init(); W.placeNear('dock');
  const T = W.G('Tourism'), p = W.Meta.profile, s = W.Sim.state, TP = () => p.tourism, home = T.rules.home;
  if (!home) { console.log('  (no eighth sector here: skipped)'); return; }
  check('a new town\'s resort belongs to the eighth sector', T.home() === home && TP().home === home);
  for (const id in p.sectors) p.sectors[id].level = 4; W.Meta.tick(W.clock.now += 2000);
  check('level 4 no longer opens it (that sector is not owned)', !T.unlocked() && T.wing() === null && !T.tell() && TP().told === 0);
  p.unlocked.push(home); W.Meta.tick(W.clock.now += 2000);
  check('owning the sector opens it: one "open" notice', T.unlocked() && TP().told > 0);
  const lodge = T.attractions.find(a => a.needLevel), venue = T.attractions.find(a => !a.needLevel && !a.heritage);
  s.credits = 1e8; for (const a of T.attractions) for (const g in a.goods) s.stock[g] = 9999;
  const away = T.canBuild(venue.id);
  check('elsewhere: every venue shows, none can be built ("Built only at ...")', !away.ok && away.there === true && T.wing() === null && T.view().here === false, away);
  const sector = s.sector; s.sector = home;                       // at the eighth sector's station (only here() reads it)
  check('there: the venues can be built and the wing stands', T.canBuild(venue.id).ok && T.wing() !== null && T.wing().slots.length === T.attractions.filter(a => !a.heritage).length);
  if (lodge) {
    const c5 = T.canBuild(lodge.id);
    check(`the ${lodge.name} opens at station level 5 of that sector, and says so`, !c5.ok && c5.need === 5 && /level 5/.test(c5.why), c5);
    p.sectors[home] = p.sectors[home] || {}; const lvWas = p.sectors[home].level; p.sectors[home].level = 5;
    check('...and at level 5 it can be built', T.canBuild(lodge.id).ok);
    p.sectors[home].level = lvWas || 1;
    TP().list[lodge.id] = { lvl: 1, up: null, readyAt: null, totalMs: 0 };
    check('one already standing is never locked again (its level 2)', T.canBuild(lodge.id).ok);
    check('it counts double toward the levels the stars ask for', !lodge.double || T.nextStar().have.lv === 2);
    delete TP().list[lodge.id];
  }
  s.sector = sector;
  // heritage attractions: offered to nobody new
  const her = T.attractions.filter(a => a.heritage);
  if (her.length) check('heritage attractions are not offered to a new resort (not in the panel, not buildable)', her.every(a => !T.view().attractions.some(x => x.id === a.id) && !T.canBuild(a.id).ok));

  // today's resort (a 1221 save with attractions built, level 4, the eighth sector not owned): stays where it is, earning
  const O = makeWorld({ seed: 9, extra: TOURISM_SRC }); O.Meta.init();
  const TO = O.G('Tourism'), po = O.Meta.profile, so = O.Sim.state;
  for (const id in po.sectors) po.sectors[id].level = 4;
  const ids = TO.attractions.slice(0, 3).map(a => a.id).concat(her.map(a => a.id));
  po.tourism = { v: 1, told: O.clock.now - DAY, seen: 1, list: Object.fromEntries(ids.map((id, i) => [id, { lvl: i === 0 ? 2 : 1, up: null, readyAt: null, totalMs: 0 }])), bank: 500, ref: 400, happy: 0.6, liners: 12, at: O.clock.now, nextAt: O.clock.now + 30 * MIN, reviews: [{ i: 0, at: O.clock.now, stars: 3, n: 20 }] };
  O.Meta._fixup(po, O.clock.now);
  check('a save with a resort keeps it beside the station, open and earning as before', po.tourism.home === 'station' && TO.unlocked() && TO.here() && TO.wing() !== null && !TO.canMove());
  const lodgeO = TO.attractions.find(a => a.needLevel && !po.tourism.list[a.id]);
  if (lodgeO) { so.credits = 1e8; for (const a of TO.attractions) for (const g in a.goods) so.stock[g] = 9999; const cl = TO.canBuild(lodgeO.id); check(`beside the station the ${lodgeO.name} keeps 1221's rule (no level 5 wait): only Aurelia Gate's asks for it`, !(cl.need > 0) && !/level 5/.test(cl.why || ''), cl); }
  // a stale 1221 tab deletes venues it does not know (it never touches keep): every venue is mirrored in keep, so the next
  // load here takes it back as it was
  const vid = TO.attractions.find(a => !a.heritage && po.tourism.list[a.id]).id, was = JSON.stringify(po.tourism.list[vid]);
  O.Meta._fixup(po, O.clock.now);
  check('every venue is mirrored in keep', ids.every(id => !po.tourism.list[id] || JSON.stringify(po.tourism.keep[id]) === JSON.stringify(po.tourism.list[id])), po.tourism.keep);
  const raw = JSON.parse(JSON.stringify(po.tourism)); delete raw.list[vid]; po.tourism = raw; O.Meta._fixup(po, O.clock.now);
  check('a venue a 1221 tab deleted comes back from keep, as it was', JSON.stringify(po.tourism.list[vid]) === was, po.tourism.list[vid]);
  // home is decided with what stands: a resort built (by a 1222 tab) while the eighth sector is not owned stays beside the station
  const H = makeWorld({ seed: 10, extra: TOURISM_SRC }); H.Meta.init();
  const ph = H.Meta.profile; ph.tourism = { v: 1, home: home, list: { [T.attractions.find(a => !a.heritage && !a.needLevel).id]: { lvl: 1, up: null, readyAt: null, totalMs: 0 } } };
  H.Meta._fixup(ph, H.clock.now);
  check('attractions standing while the eighth sector is not owned: the resort is beside the station', ph.tourism.home === 'station' && !ph.unlocked.includes(home), ph.tourism.home);
  ph.tourism = { v: 1, home: home, list: {} }; H.Meta._fixup(ph, H.clock.now);
  check('...and with nothing built it stays the eighth sector\'s', ph.tourism.home === home);
  if (her.length) check('...its heritage attractions stand and can still be levelled', her.every(a => TO.view().attractions.some(x => x.id === a.id && x.heritage) && (TO.canBuild(a.id).ok || /busy|Needs/.test(TO.canBuild(a.id).why))));
  const before = JSON.stringify({ list: po.tourism.list, liners: po.tourism.liners, reviews: po.tourism.reviews, stars: TO.stars() }), bank0 = po.tourism.bank, pay0 = Math.round(400 * 30 * [0, 0.03, 0.07, 0.12, 0.16, 0.2][TO.stars()]);
  check('the new shares only go up: every star count pays more than 1221 did', TO.payOf(TO.stars()) >= pay0 && [1, 2, 3, 4, 5].every(n => TO.rules.shares[n] > [0, 0.03, 0.07, 0.12, 0.16, 0.2][n]), { now: TO.payOf(TO.stars()), was: pay0 });
  po.unlocked.push(home);
  check('once it owns the eighth sector: the move is offered, once', TO.canMove() && TO.askMove() === true && TO.askMove() === false);
  const mv = TO.move();
  check('move(): free and instant, everything kept (attractions, levels, liners, reviews, stars, the bank)', mv.ok && po.tourism.home === home && JSON.stringify({ list: po.tourism.list, liners: po.tourism.liners, reviews: po.tourism.reviews, stars: TO.stars() }) === before && po.tourism.bank >= bank0 && !TO.canMove(), mv);
  check('after the move the wing stands only at the eighth sector', TO.wing() === null && (so.sector = home, TO.wing() !== null));
  so.sector = 'home';
  O.Meta.save(); const O2 = makeWorld({ storage: O.storage, clock: O.clock, extra: TOURISM_SRC }); O2.Meta.init();
  check('the move is kept in the save', O2.Meta.profile.tourism.home === home);

  // the Star Casino's words (DESIGN.md): no betting words in its name, text or any review; an income venue like the others
  const casino = T.attractions.find(a => a.id === 'casino');
  if (casino) {
    const bad = /\b(bets?|betting|wagers?|gambl\w*|stakes?|odds|jackpots?|win|wins|winning|lucky|luck|chance|slots?|poker|roulette|dice|cards?|chips?)\b/i;
    const reviews = W.G('TOURISM').reviews.map(r => `${r.text} ${r.by || ''}`);
    check('the Star Casino: its name from words.casino, and no betting word in its name, its text or any review', casino.name === (T.words.casino || casino.name) && !bad.test(casino.name) && !bad.test(casino.text) && reviews.every(r => !bad.test(r)), reviews.filter(r => bad.test(r)));
    check('...and nothing random about it: no rules of its own, the same formula as every venue', Object.keys(casino).every(k => ['id', 'name', 'art', 'goods', 'text'].includes(k)));
  }
}

// ============================================================ colonies-v3: lands, areas, specialties, six colonies (COLONIES-V3.md)
function testColoniesV3() {
  sec('Colonies v3: lands and areas, area 2 and 3 open at level 2, specialties, six colonies, the new dot');
  if (!COLONY_SRC) { console.log('  (no colonies.js here: skipped)'); return; }
  const W = makeWorld({ extra: COLONY_SRC, seed: 11 }); W.Meta.init(); W.record('colony'); W.placeNear('dock'); W.placeNear('solar');
  const C = W.G('Colonies'), p = W.Meta.profile, s = W.Sim.state, ck = W.clock, home = p.activeSector;
  const lands = C.sites, L0 = lands[0], A0 = C.areasOf(L0.id);
  check('every land has three areas, area 1 is the v1 site', lands.length >= 3 && lands.every(l => C.areasOf(l.id).length === 3 && C.areasOf(l.id)[0].id === l.id) && C.areas.length === lands.length * 3, C.areas.length);
  check('area ids are all different and every area knows its land', new Set(C.areas.map(a => a.id)).size === C.areas.length && C.areas.every(a => C.land(a.id) && C.areasOf(C.land(a.id).id).some(x => x.id === a.id)));
  check('area 2 is a farm or a mine, area 3 research or a haven', lands.every(l => ['farm', 'mine'].includes(C.specOf(C.areasOf(l.id)[1])) && ['research', 'haven'].includes(C.specOf(C.areasOf(l.id)[2]))));
  check('farm and mine areas name a good the world has', C.areas.every(a => !['farm', 'mine'].includes(C.specOf(a)) || W.G('GOODS')[C.goodOf(a)]));
  // slots: three as before at the top level with two regions, then 4, 5 and 6 with 4, 6 and 8 regions open
  p.sectors[home].level = 5; p.unlocked = [home, Object.keys(W.SECTORS).find(id => id !== home)];
  W.Meta.tick(ck.now += 2000);
  check('three slots at level 5 with two regions (v1 and v2 unchanged)', C.slots() === 3, C.slots());
  const all = Object.keys(W.SECTORS);
  p.unlocked = all.slice(0, 4); check('a fourth slot with four regions open', C.slots() === 4);
  p.unlocked = all.slice(0, 6); check('a fifth with six', C.slots() === 5);
  p.unlocked = all.slice(0, 8); check('a sixth with eight, never more', C.slots() === 6 && C.maxSlots === 6);
  p.sectors[home].level = 4; check('the extra slots need the top level', C.slots() === 2);
  p.sectors[home].level = 5;
  // the new dot: colonies opened, then seen
  check('a dot when colonies open, cleared when the tab is seen', C.isNew() === true && (C.markSeen(), C.isNew() === false));
  // an old save's colony is its land's area 1; area 2 stays hidden until area 1 reaches level 2
  s.credits = 5e6; s.residents = Math.max(s.residents || 0, 300);
  p.colonies.list = [{ site: L0.id, status: 'settled', lvl: 1, at: ck.now, suppliedUntil: ck.now + 48 * HOUR, eventAt: ck.now + 40 * HOUR }];
  W.Meta._fixup(p, ck.now);
  let v = C.view(), land = v.lands.find(l => l.id === L0.id);
  check('a v1 colony shows as area 1 of its land', land && land.areas.length === 1 && land.areas[0].colony && land.areas[0].colony.idx === 0 && land.hidden === 2, land && { n: land.areas.length, hidden: land.hidden });
  check('area 2 cannot be founded yet, and says why', !C.canFound(A0[1].id).ok && /level 2/.test(C.canFound(A0[1].id).why), C.canFound(A0[1].id));
  check('the map shows only lands the player can act on', v.lands.every(l => l.colonies > 0 || l.areas.some(a => a.open)) && v.lands.length + v.hidden === lands.length);
  const x = p.colonies.list[0]; x.up = 2; x.totalMs = 12 * HOUR; x.readyAt = ck.now + 1000; const log0 = (s.log || []).length;
  W.advance(2000);
  v = C.view(); land = v.lands.find(l => l.id === L0.id);
  check('level 2 finds area 2: one log line and the dot, no popup kind', x.lvl === 2 && land.areas.length === 2 && W.events.some(e => e.evt === 'colony' && e.data.kind === 'area' && e.data.site === A0[1].id) && C.isNew(), { lvl: x.lvl, n: land.areas.length });
  check('the log line names the land and the area', s.log.length > log0 && s.log.some(l => String(l.msg).includes(A0[1].name) && String(l.msg).includes(L0.land || L0.name)), s.log.slice(0, 2));
  check('area 3 is still hidden', land.hidden === 1 && !C.canFound(A0[2].id).ok);
  const f2 = C.found(A0[1].id);
  check('area 2 founds like a site: money, settlers, a voyage slot', f2.ok && p.colonies.list.some(y => y.site === A0[1].id && y.status === 'voyage'), f2);
  W.advance(C.rules.foundMinutes * MIN + 1000); W.advance(4 * HOUR + 1000);
  const y = p.colonies.list.find(z => z.site === A0[1].id), vy = C.view().colonies.find(z => z.id === A0[1].id);
  check('area 2 pays the land\'s v1 tribute and its own good', y.lvl === 1 && near(vy.rate, W.Meta.expeditionCost(W.SECTORS[L0.region]) / C.rules.tributeDiv, 0.01) && vy.makesGoods && vy.good === C.goodOf(A0[1]), { rate: vy.rate, good: vy.good });
  // specialties: research shortens builds, havens add homes, both make no goods
  const research = C.areas.find(a => C.specOf(a) === 'research'), haven = C.areas.find(a => C.specOf(a) === 'haven');
  const mul0 = W.Meta.buildMul(); W.Sim.touch && W.Sim.touch(); const homes0 = W.Sim.totals().homes;
  p.colonies.list.push({ site: research.id, status: 'settled', lvl: 3, at: ck.now, suppliedUntil: ck.now + 48 * HOUR, eventAt: ck.now + 40 * HOUR });
  p.colonies.list.push({ site: haven.id, status: 'settled', lvl: 3, at: ck.now, suppliedUntil: ck.now + 48 * HOUR, eventAt: ck.now + 40 * HOUR });
  W.Meta._fixup(p, ck.now); W.Sim.touch && W.Sim.touch();
  check('a research colony at level 3: builds 6% faster at home', near(C.buildMul(), 1 - 3 * C.rules.researchPerLevel, 1e-9) && near(W.Meta.buildMul(), mul0 * (1 - 3 * C.rules.researchPerLevel), 1e-9), { b: C.buildMul(), m: W.Meta.buildMul() });
  check('a haven at level 3: 9% more homes at home', near(C.homesMul(), 1 + 3 * C.rules.havenPerLevel, 1e-9) && W.Sim.totals().homes >= homes0, { h: C.homesMul(), homes0, homes: W.Sim.totals().homes });
  W.advance(HOUR);
  const rr = p.colonies.list.find(z => z.site === research.id);
  check('research and haven colonies pay tribute but no goods', rr.bank > 0 && rr.goods === 0 && !C.view().colonies.find(z => z.id === research.id).makesGoods);
  const r2 = C.areas.filter(a => C.specOf(a) === 'research')[1];
  p.colonies.list.push({ site: r2.id, status: 'settled', lvl: 3, at: ck.now, suppliedUntil: ck.now + 48 * HOUR, eventAt: ck.now + 40 * HOUR }); W.Meta._fixup(p, ck.now);
  check('research is capped at 10%', near(C.buildMul(), 1 - C.rules.researchMax, 1e-9), C.buildMul());
  // storehouses: at most four count
  for (const z of p.colonies.list) { z.status = 'settled'; z.lvl = 3; z.up = null; z.readyAt = null; }
  const extra = C.areas.filter(a => !p.colonies.list.some(z => z.site === a.id)).slice(0, 6 - p.colonies.list.length);
  for (const a of extra) p.colonies.list.push({ site: a.id, status: 'settled', lvl: 3, at: ck.now, suppliedUntil: ck.now + 48 * HOUR, eventAt: ck.now + 40 * HOUR });
  W.Meta._fixup(p, ck.now);
  check('six colonies at level 3: storage +60% (four storehouses count)', p.colonies.list.length === 6 && near(C.storageMul(), 1 + C.rules.storePerTop * C.rules.storeMax, 1e-9), C.storageMul());
  check('all six slots used: no seventh', !C.canFound((C.view().sites.find(z => z.open) || {}).id || 'x').ok);
  // the save round trip, and a pre-v3 save gets one dot
  W.Meta.save();
  const W2 = makeWorld({ storage: W.storage, clock: ck, extra: COLONY_SRC }); W2.Meta.init();
  check('saved and loaded: the area colonies come back', W2.Meta.profile.colonies.list.length === 6 && W2.Meta.profile.colonies.list.some(z => z.site === A0[1].id));
  const old = { v: 1, list: [], told: ck.now - DAY, stats: {} }; W2.Meta.profile.colonies = old; W2.Meta._fixup(W2.Meta.profile, ck.now);
  check('a save from before v3 with colonies open shows the dot once', old.fresh === old.told && old.seen === 0);
}

// ============================================================ release 1221 review fixes (both games)
async function testReview1221() {
  sec('Release 1221 review: leagues retries, the week, the grace outside a league, chest help; one new system a session; the resort clock; colony income');
  const MON0 = Date.UTC(2026, 11, 14, 0, 0, 0), clock = { now: MON0 + 2 * DAY + 3 * HOUR };
  const base = makeWorld({ clock }); base.Meta.init(); base.Meta.save();
  const meOf = (week, extra) => Object.assign({ ok: true, week: { id: week, startsAt: Date.parse(week + 'T00:00:00Z'), endsAt: Date.parse(week + 'T00:00:00Z') + 7 * DAY },
    league: { id: 'lg_x', name: 'Amber Harbour', emblem: 3, size: 2, max: 20, members: [{ seat: 1, name: 'Hill', points: 3 }, { seat: 2, name: null, points: 0, you: true }], board: [], completed: 4,
      chests: [{ tier: 1, tasks: 4, hours: 1, reached: true, claimed: false }, { tier: 2, tasks: 8, hours: 2, reached: false, claimed: false }, { tier: 3, tasks: 12, hours: 4, reached: false, claimed: false }], signals: [] },
    you: { done: {}, caps: {} }, rejoinAt: 0 }, extra || {});
  const mk = (answers, o = {}) => {
    const w = makeWorld({ storage: o.storage || base.storage, clock, extra: [LEAGUES_SRC] }); w.Meta.init();
    const calls = [];
    w.ctx.Account = { available: true, state: { signedIn: o.signedIn !== false }, on() { return this; },
      leagues: async (p, x) => { calls.push({ p, body: x && x.body }); const a = answers[p]; return typeof a === 'function' ? a(x) : a || { ok: false, code: 'offline', status: 0 }; },
      leaguesProbe: async () => { calls.push({ p: 'probe' }); const a = answers.probe; return typeof a === 'function' ? a() : a || { ok: false, code: 'offline', status: 0 }; } };
    return { w, L: w.G('Leagues'), calls };
  };
  const P_ON = { ok: true, leagues: 'on' };

  // 3. a /health that fails is asked again (1, 5, 15 minutes and when the page is seen again); leagues-off is not
  let up = false;
  const r = mk({ probe: () => (up ? P_ON : { ok: false, code: 'offline', status: 0 }), me: meOf('2026-12-14') });
  await r.L.probe();
  check('a failed /health: nothing shows, and a retry is planned', r.L.status === 'off' && r.L._state.fails === 1 && r.L.visible() === false);
  up = true; r.L._reprobe(); await new Promise(res => setImmediate(res)); await new Promise(res => setImmediate(res));
  check('the retry that reaches the service turns leagues on', r.L.status === 'on' && r.calls.filter(c => c.p === 'probe').length === 2, r.L.status);
  const off = mk({ probe: { ok: true, leagues: 'off' } });
  await off.L.probe(); off.L._reprobe(); await new Promise(res => setImmediate(res));
  check('leagues-off is never asked again this session', off.calls.filter(c => c.p === 'probe').length === 1 && off.L._state.fails === 0);
  if (r.L._state.retry) clearTimeout(r.L._state.retry);

  // 6. the week: the later of the server's and the device's
  const wk = mk({ probe: P_ON, me: meOf('2026-12-14') });
  await wk.L.probe();
  check('the server\'s week is used while it is current', wk.L._curWeek(clock.now) === '2026-12-14');
  check('a session left open over Monday moves to the device\'s new week', wk.L._curWeek(MON0 + 7 * DAY + 60e3) === '2026-12-21');
  wk.L._state.wk = '2026-12-21';
  check('a server already in the next week wins over a device still in the last', wk.L._curWeek(clock.now) === '2026-12-21');
  const before = wk.calls.filter(c => c.p === 'me').length;
  wk.L._onSeen(); wk.L._onSeen();
  check('coming back into view reads the league again, once a minute at most', wk.calls.filter(c => c.p === 'me').length === before + 1);

  // 5. last week's chests outside a league; 7. the help a chest needs, from the server
  const grace = { week: '2026-12-07', endsAt: clock.now + HOUR, completed: 4, helped: true, chests: [{ tier: 1, tasks: 4, hours: 1, reached: true, claimed: false }] };
  const gv = wk.L._view({ league: null, rejoinAt: clock.now + 5 * HOUR, grace, week: { id: '2026-12-14' } });
  check('in no league: last week\'s chests show with Claim', /Last week's chests/.test(gv) && /data-lg="claimlast:1"/.test(gv) && /The league you helped/.test(gv));
  wk.L._state.me = { ok: true, league: null, grace, week: { id: '2026-12-14' }, you: { done: {} } };
  check('in no league: the menu says a chest is ready', /Chest ready/.test(wk.L.menuMeta()));
  const short = meOf('2026-12-14'); short.league.helped = false; short.league.helpNeed = 7; wk.L._state.me = short;
  const sv = wk.L._view(short);
  check('a chest open without enough help: "7 more points to share", no Claim, and the rule in one line', /7 more points to share/.test(sv) && !/data-lg="claim:1"/.test(sv) && /10 points, or 1/.test(sv));
  check('...and no "Chest ready" in the menu', !/Chest ready/.test(wk.L.menuMeta()));
  short.league.helped = true; short.league.helpNeed = 0;
  check('with enough help: Claim', /data-lg="claim:1"/.test(wk.L._view(short)) && /Chest ready/.test(wk.L.menuMeta()));

  // 12. one new system a session for a grown save (meta.js newsTurn)
  const st = makeStorage(), ck = { now: MON0 };
  const g0 = makeWorld({ storage: st, clock: ck }); g0.Meta.init();
  for (const id in g0.Meta.profile.sectors) g0.Meta.profile.sectors[id].level = 5;
  delete g0.Meta.profile.news; g0.Meta.save();
  const g1 = makeWorld({ storage: st, clock: ck }); g1.Meta.init();
  const turns = M => ['resort', 'leagues', 'colonies', 'packs'].map(k => M.newsTurn(k) ? 1 : 0).join('');
  check('a save at level 5 from before 1221, first session: the Resort only', g1.Meta.profile.news.vet === true && turns(g1.Meta) === '1000', turns(g1.Meta));
  ck.now += 10 * MIN; g1.Meta.save();
  const g2 = makeWorld({ storage: st, clock: ck }); g2.Meta.init();
  check('a quick reload is the same session', turns(g2.Meta) === '1000' && g2.Meta.profile.news.n === 1);
  ck.now += HOUR; g2.Meta.save();
  const g3 = makeWorld({ storage: st, clock: ck }); g3.Meta.init();
  check('its second session: leagues (and quiet packs no longer quiet), not yet the colonies dot', turns(g3.Meta) === '1101', turns(g3.Meta));
  ck.now += HOUR; g3.Meta.save();
  const g4 = makeWorld({ storage: st, clock: ck }); g4.Meta.init();
  check('its third session: the colonies dot too', turns(g4.Meta) === '1111');
  const n0 = makeWorld({ clock: ck }); n0.Meta.init();
  check('a new save is never held back', n0.Meta.profile.news.vet === false && turns(n0.Meta) === '1111');
  const s4 = makeStorage(), c4 = { now: MON0 }, h0 = makeWorld({ storage: s4, clock: c4 }); h0.Meta.init();
  for (const id in h0.Meta.profile.sectors) h0.Meta.profile.sectors[id].level = 4;
  delete h0.Meta.profile.news; h0.Meta.save();
  const h1 = makeWorld({ storage: s4, clock: c4 }); h1.Meta.init(); c4.now += HOUR; h1.Meta.save();
  const h2 = makeWorld({ storage: s4, clock: c4 }); h2.Meta.init();
  check('a save at level 4 (leagues not yet open to it): the colonies dot in its second session', h2.Meta.profile.news.n === 2 && h2.Meta.newsTurn('colonies') === true);
  const lw = mk({ probe: P_ON, me: meOf('2026-12-14') }, { storage: st });
  // a grown save in its first 1221 session: leagues on and unlocked, but no New mark yet
  const gl = makeWorld({ storage: st, clock: ck, extra: [LEAGUES_SRC] }); gl.Meta.init(); gl.Meta.profile.news = { v: 1, n: 1, at: ck.now, lvl: 5, vet: true };
  gl.ctx.Account = lw.w.ctx.Account; const GL = gl.G('Leagues'); await GL.probe();
  check('leagues in a grown save\'s first 1221 session: the row, but no New mark or dot', GL.visible() === true && GL.isNew() === false && !/New/.test(GL.menuMeta()));
  gl.Meta.profile.news.n = 2;
  check('...and in its second: the New mark', GL.isNew() === true && /New/.test(GL.menuMeta()));

  // 8 and 10. the resort: a clock set back and forward brings no fresh bank; a save without its part gets it on the first tick
  if (TOURISM_SRC) {
    const T0 = Date.UTC(2026, 11, 15, 9, 0, 0), tc = { now: T0 };
    const B = makeWorld({ clock: tc, extra: TOURISM_SRC }); B.Meta.init();
    const T = B.G('Tourism'), P = () => B.Meta.profile;
    delete P().tourism;
    for (const id in P().sectors) P().sectors[id].level = 4;
    T.tick(tc.now);
    check('a save without the resort\'s part gets its defaults on the first tick', P().tourism && P().tourism.v === 1);
    P().tourism.list = {}; T.attractions.slice(0, 3).forEach((a, i) => { P().tourism.list[a.id] = { lvl: [2, 1, 1][i], up: null, readyAt: null, totalMs: 0 }; });
    P().tourism.happy = 0.5; P().tourism.ref = 400; P().tourism.at = tc.now; P().tourism.nextAt = tc.now + 30 * MIN; P().tourism.bank = 0;
    T.settle(tc.now + 2 * HOUR); const bank = P().tourism.bank, at = P().tourism.at;
    check('two hours of liners fill part of the bank', bank > 0 && at === tc.now + 2 * HOUR, bank);
    P().tourism.bank = 0;                                                // collected
    T.settle(tc.now - 3 * DAY);                                          // the clock set back three days
    check('a clock set back: nothing comes in, and the latest moment counted stays', P().tourism.bank === 0 && P().tourism.at === at);
    T.settle(tc.now + 2 * HOUR + 60e3);                                  // and forward again
    check('...and set forward again: no fresh bank of liners', P().tourism.bank === 0, P().tourism.bank);
    T.settle(tc.now + 3 * HOUR);
    check('liners come again once real time is past it', P().tourism.bank > 0);
  }

  // 13. colony income: at most 27% from six colonies; the resort's fees leave the colony bonus out
  if (COLONY_SRC) {
    const W = makeWorld({ extra: COLONY_SRC, seed: 11 }); W.Meta.init();
    const C = W.G('Colonies'), p = W.Meta.profile, ck2 = W.clock;
    const put = ids => { p.colonies.list = ids.map((id, i) => ({ site: id, status: 'settled', lvl: 3, at: ck2.now, foundedAt: ck2.now + i, suppliedUntil: ck2.now + 48 * HOUR, eventAt: ck2.now + 40 * HOUR })); W.Meta._fixup(p, ck2.now); };
    const lands = C.sites;
    put(lands.slice(0, 3).map(l => l.id));
    check('three first-area colonies at level 3: +18%, as v1', near(C.rateBonus(), 1.18, 1e-9), C.rateBonus());
    put([...lands.slice(0, 3).map(l => l.id), ...lands.slice(0, 3).map(l => C.areasOf(l.id)[1].id)]);
    check('three more in areas 2: +27% in all (1% a level there)', near(C.rateBonus(), 1.27, 1e-9), C.rateBonus());
    put(lands.slice(0, 6).map(l => l.id));
    check('six first-area colonies (eight regions open): still +27%, the best three count at 2%', near(C.rateBonus(), 1.27, 1e-9), C.rateBonus());
    const v = C.view();
    check('the panel shows each colony\'s own share', v.colonies.filter(x => x.bonusPer === C.rules.bonusPerLevel).length === 3 && v.colonies.filter(x => x.bonusPer === C.rules.bonusPerLevelMore).length === 3);
    check('the cap is about 24 to 27%', 3 * 3 * C.rules.bonusPerLevel + 3 * 3 * C.rules.bonusPerLevelMore <= 0.27 + 1e-9);
    if (TOURISM_SRC) {
      const R2 = makeWorld({ extra: COLONY_SRC.concat(TOURISM_SRC), seed: 11 }); R2.Meta.init();
      const C2 = R2.G('Colonies'), T2 = R2.G('Tourism'), q = R2.Meta.profile;
      for (const id in q.sectors) q.sectors[id].level = 4;
      q.colonies.list = C2.sites.slice(0, 3).map((l, i) => ({ site: l.id, status: 'settled', lvl: 3, at: R2.clock.now, foundedAt: R2.clock.now + i, suppliedUntil: R2.clock.now + 48 * HOUR, eventAt: R2.clock.now + 40 * HOUR }));
      R2.Meta._fixup(q, R2.clock.now); q.tourism.ref = 0; q.tourism.home = 'station';   // today's resort, open at level 4
      T2.tick(R2.clock.now += 20e3);
      const want = R2.Sim.totals().rate * R2.Meta._rateBonus() / C2.rateBonus();
      check('the resort\'s fee base leaves the colony bonus out', C2.rateBonus() > 1.1 && near(q.tourism.ref, Math.round(want * 100) / 100, 0.02), { ref: q.tourism.ref, want, col: C2.rateBonus() });
    }
  }
}

// ============================================================ the unlock ladder (LADDER.md; js/ladder.js)
// ladder.js loads as an extra file here only: every other section runs without it, as the economy always has.
const LADDER_SRC = (() => { const f = path.join(ROOT, 'ladder.js'); return fs.existsSync(f) ? { f: 'ladder.js', code: fs.readFileSync(f, 'utf8') } : null; })();
function testLadder() {
  sec('Ladder 1. One new system a session, nothing new in a first session (js/ladder.js, LADDER.md)');
  if (!LADDER_SRC) { console.log('  (no ladder.js here: skipped)'); return; }
  const MIN = 60e3;
  const extra = [LIVEOPS_SRC].concat(PUZZLE_SRC || [], COLONY_SRC || [], [LADDER_SRC]);
  const W = makeWorld({ seed: 91, start: MON, extra }), M = W.Meta; M.init();
  const Lad = W.G('Ladder'), LO = W.G('LiveOps'), Pz = PUZZLE_SRC ? W.G('Puzzle') : null, Co = COLONY_SRC ? W.G('Colonies') : null;
  const p = () => M.profile;
  const at = W.G('Ladder.STEPS').map(e => Object.keys(e.at).map(k => k + ':' + e.at[k]).join(','));
  check('every step names one rank, level or sector count, and no two entries share a step', W.G('Ladder.STEPS').every(e => Object.keys(e.at).length === 1) && new Set(at).size === at.length, at);
  check('the ladder keeps the owner\'s steps: colonies need level 3, the resort the eighth sector (1223), leagues level 5', JSON.stringify(W.G('Ladder.STEPS').filter(e => ['colonies', 'resort', 'leagues'].includes(e.id)).map(e => (e.also && e.also.level) || e.at.level || 's' + e.at.sectors)) === '[3,"s8",5]');
  check('specialties: three sectors, after colonies, new since 1221', (() => { const e = W.G('Ladder.STEPS').find(x => x.id === 'specialties'); return !!e && e.at.sectors === 3 && (e.needs || []).includes('colonies') && e.since > 1221; })());
  const lvl = n => { W.Sim.state.level = n; for (const id in p().sectors) p().sectors[id].level = Math.max(p().sectors[id].level || 1, n); };
  const rank = n => { p().rank.level = n; p().rank.xp = W.RANKS[n - 1].xp; };
  const session = () => { W.clock.now += Lad.GAP_MS + MIN; return Lad.tick(W.clock.now); };
  const tick = () => { W.clock.now += MIN; return Lad.tick(W.clock.now); };
  // a new player: rank 2 and level 2 in the first session
  check('a town founded now starts in its first session with nothing shown', Lad.firstSession() && Object.keys(p().ladder.shown).length === 0 && p().ladder.n === 1);
  rank(2); lvl(2); LO._reset(); LO.tick(W.clock.now);
  const r0 = tick();
  check('first session: rank 2 reached, but no reveal and the calendar stays shut', r0 === null && !LO.unlocked() && LO.claimable() === 0 && Lad.due('events'), { r0, due: Lad.due('events') });
  // the second session: one reveal, the calendar opens
  const r1 = session(); LO._reset(); LO.tick(W.clock.now);
  check('second session: exactly one new system, Events, and the calendar opens', r1 === 'events' && LO.unlocked() && !!LO.today() && !Lad.firstSession(), r1);
  check('Events carries a "new" dot on Missions until Missions is opened', Lad.dot('missions') === true && (Lad.seen('events'), Lad.dot('missions') === false));
  rank(5); LO._reset(); LO.tick(W.clock.now);
  const r2 = tick();
  check('a rank-up later in the same session shows nothing more (one a session)', r2 === null && !Lad.ok('season') && !(Pz && Pz.unlocked()) && Lad.due('season'), r2);
  check('the season track stays out of the claim count until it is shown', (() => { const L = p().liveops; if (!L || !L.month) return false; const pts = L.month.pts; L.month.pts = 0; const c0 = LO.claimable(); L.month.pts = 5000; const c1 = LO.claimable(); L.month.pts = pts; return c0 === c1 && !Lad.ok('season'); })());
  const r3 = session();
  check('the next session shows the next due system in ladder order (the season track)', r3 === 'season' && Lad.ok('season') && !Lad.ok('puzzle'), r3);
  const r4 = session();
  check('and the one after that the picture of the week', !PUZZLE_SRC || (r4 === 'puzzle' && Pz.unlocked()), r4);
  // colonies: a second region and level 3, on their own step
  if (Co && Co.on) {
    lvl(3); if (!p().unlocked.includes('sable')) p().unlocked.push('sable');
    check('colonies are due (level 3, two regions) but wait for a new session', Lad.due('colonies') && !Co.unlocked() && tick() === null);
    const r5 = session();
    check('the next session shows colonies, and colonies open', r5 === 'colonies' && Co.unlocked(), r5);
  }
  // a visit that opens on the welcome-back screen shows nothing new
  rank(8); M._welcome = { gift: 1, claimed: false };
  const r6 = session();
  check('a session that opened with the welcome-back screen shows nothing new', r6 === null && !Lad.ok('sprint') && Lad.due('sprint'), r6);
  M._welcome = null;
  const r7a = session();
  check('the following session shows the next one: rank 7 brings second colony areas where colonies are open, else sprint races', Co && Co.on ? r7a === 'area2' : r7a === 'sprint', r7a);
  const r7 = Co && Co.on ? session() : r7a;
  check('then sprint races (rank 8)', r7 === 'sprint' && !!LO.sprint(), r7);
  rank(10);
  const r9 = session();
  check('rank 9 brings third colony areas (depth, not a new system)', !(Co && Co.on) || (r9 === 'area3' && Lad.ok('area3')), r9);
  if (Co && Co.on && Co.areasOf) {
    const land = Co.sites[0], a2 = Co.areasOf(land.id)[1], a3 = Co.areasOf(land.id)[2];
    const W4 = makeWorld({ seed: 94, start: MON, extra }); W4.Meta.init(); const C4 = W4.G('Colonies');
    check('before the ladder shows them, second and third areas stay closed (no teaser)', !!a2 && C4.areaOpen(a2).ok === false && C4.areaOpen(a2).held === true && (!a3 || C4.areaOpen(a3).held === true));
  }
  // the save keeps the ladder
  M.save();
  const W2 = makeWorld({ seed: 92, storage: W.storage, clock: W.clock, extra }); W2.Meta.init();
  check('the ladder is kept in the save', !!W2.Meta.profile.ladder && W2.Meta.profile.ladder.shown.events > 0 && W2.Meta.profile.ladder.shown.sprint > 0 && W2.G('Ladder').ok('season'));

  sec('Ladder 2. A save from before the ladder keeps what it could see');
  const W3 = makeWorld({ seed: 93, start: MON, extra }); W3.Meta.init();
  const p3 = W3.Meta.profile; delete p3.ladder; p3.createdAt = MON - 30 * 86400e3; p3.rank.level = 6; p3.rank.xp = W3.RANKS[5].xp;
  for (const id in p3.sectors) p3.sectors[id].level = 5; W3.Sim.state.level = 5;
  const L3 = W3.G('Ladder');
  const st = L3.state(p3, MON);
  check('an older save is not in a first session', st.n >= 2 && !L3.firstSession());
  check('it keeps Events, the season track and the picture of the week quietly (no "new" dots)', L3.ok('events') && L3.ok('season') && (!PUZZLE_SRC || L3.ok('puzzle')) && Object.keys(st.fresh).length === 0);
  check('a 1221 save that reached level 5 keeps the Resort and leagues (it could see them under 1221)', !!st.shown.resort && !!st.shown.leagues);
  check('nothing was revealed for it at its first load', st.rev === 0 && L3.quietSession());

  sec('Ladder 3. The ladder paces new towns only: 1221 saves keep what 1221 let them see (review blocker 1)');
  const DAYMS = 86400e3, ALL = W3.G('Ladder.STEPS').map(e => e.id);
  // an old save at a given rank, level and region count, migrated at its first load under the ladder
  const oldSave = (seed, rank, level, regions, more) => {
    const Wx = makeWorld({ seed, start: MON, extra }); Wx.Meta.init();
    const px = Wx.Meta.profile; delete px.ladder; px.createdAt = MON - 40 * DAYMS;
    px.rank.level = rank; px.rank.xp = Wx.RANKS[rank - 1].xp;
    for (const id in px.sectors) px.sectors[id].level = level; Wx.Sim.state.level = level;
    const order = Wx.G('typeof SECTOR_ORDER !== "undefined" ? SECTOR_ORDER : []') || [];
    for (const id of order) { if (px.unlocked.length >= regions) break; if (!px.unlocked.includes(id)) px.unlocked.push(id); }
    if (more) more(px);
    const Lx = Wx.G('Ladder'), sx = Lx.state(px, MON);
    return { Wx, Lx, sx, shown: ALL.filter(id => sx.shown[id]) };
  };
  const want = ids => ALL.filter(id => ids.includes(id));
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const R2 = oldSave(301, 2, 2, 1);
  check('a 1221 save at rank 2 keeps Events, the season track and pass, the picture, sprints, Look inside and the Collection', same(R2.shown, want(['events', 'interiors', 'collection', 'season', 'puzzle', 'sprint'])), R2.shown);
  const R3 = oldSave(302, 3, 2, 1);
  check('a 1221 save at rank 3 keeps the same (nothing it could see is held back)', same(R3.shown, want(['events', 'interiors', 'collection', 'season', 'puzzle', 'sprint'])), R3.shown);
  const R6 = oldSave(303, 6, 3, 2);
  check('a 1221 save at rank 6, level 3, two regions also keeps battles, the medal shop, revenge, colonies and their areas', same(R6.shown, want(['events', 'interiors', 'collection', 'battles', 'season', 'puzzle', 'colonies', 'medals', 'area2', 'sprint', 'area3', 'revenge'])), R6.shown);
  const R9 = oldSave(304, 9, 3, 3);
  check('a 1221 save at rank 9 keeps the same, and not the Resort (level 4) or leagues (level 5) it never reached', same(R9.shown, R6.shown) && !R9.sx.shown.resort && !R9.sx.shown.leagues, R9.shown);
  const L5 = oldSave(305, 10, 5, 3);
  const OLD = ALL.filter(id => !W3.G('Ladder.STEPS').find(e => e.id === id).since);   // systems 1221 had (specialties are new: a card later, as for anyone)
  check('a 1221 save at level 5 keeps every system 1221 had, the Resort and leagues included', same(L5.shown, OLD), L5.shown);
  for (const [name, o] of [['rank 2', R2], ['rank 3', R3], ['rank 6', R6], ['rank 9', R9], ['level 5', L5]]) {
    const got = []; for (let i = 0; i < 4; i++) { o.Wx.clock.now += o.Lx.GAP_MS + MIN; const x = o.Lx.tick(o.Wx.clock.now); if (x) got.push(x); }
    check(`the ${name} save: no card or dot for what it had, not a first session, and only steps it had not reached come later`, Object.keys(o.sx.fresh).length === 0 && !o.Lx.firstSession() && got.every(id => !o.shown.includes(id)), got);
  }
  const ok6 = R6.Wx.G('LiveOps');
  check('the migrated save\'s own gates open at once (the calendar at rank 6)', !ok6 || !ok6.on || (ok6._reset && (ok6._reset(), ok6.tick(R6.Wx.clock.now), ok6.unlocked())));
  const EV = oldSave(306, 1, 1, 1, px => { px.entitlements.owned.pass_2026_12 = true; px.entitlements.owned.pack_test = true; px.tourism = { v: 1, told: 1, list: {} }; px.leagueIntro = { seen: 1 }; });
  check('evidence in the save keeps a system whatever the rank: a pass (Events, season), a pack (Collection), a resort, a league', ['events', 'season', 'collection', 'resort', 'leagues'].every(id => EV.sx.shown[id]), EV.shown);

  sec('Ladder 4. Packs, the welcome-back hold, the clock (review items 3, 5 and later items)');
  const W5 = makeWorld({ seed: 95, start: MON, extra }); W5.Meta.init();
  const M5 = W5.Meta, L5x = W5.G('Ladder'), p5 = () => M5.profile;
  const tick5 = () => { W5.clock.now += MIN; return L5x.tick(W5.clock.now); };
  const session5 = () => { W5.clock.now += L5x.GAP_MS + MIN; return L5x.tick(W5.clock.now); };
  tick5();
  p5().entitlements.owned.pack_test = true;
  const rp = tick5();
  check('owning a pack shows the Collection quietly in a new town\'s first session: no card, no dot, not the session\'s reveal', rp === null && L5x.ok('collection') && !p5().ladder.fresh.collection && p5().ladder.rev === 0 && L5x.firstSession(), { rp, l: p5().ladder });
  p5().rank.level = 2; p5().rank.xp = W5.RANKS[1].xp;
  const re = session5();
  check('the next session still shows its one new system (Events)', re === 'events', re);
  p5().rank.level = 4; p5().rank.xp = W5.RANKS[3].xp;
  M5._welcome = { gift: 1, claimed: false };
  const h1 = session5(), h2 = tick5();
  check('a waiting welcome-back gift holds the session\'s reveal', h1 === null && h2 === null && Lad5Due(), { h1, h2 });
  function Lad5Due() { return L5x.due('season') && !L5x.ok('season'); }
  M5._welcome.claimed = true;
  const h3 = tick5();
  check('taking the gift releases the hold in the same session: the season track shows', h3 === 'season', h3);
  const h4 = session5();
  check('the same welcome (taken) never holds again', p5().ladder.hold !== p5().ladder.n, { h4, l: p5().ladder });
  M5._welcome = null;
  check('since(): the time from the last reveal, for a notice held back by it', L5x.since() >= 0 && L5x.since() < L5x.GAP_MS + 5 * MIN);
  const n0 = p5().ladder.n; p5().ladder.at = W5.clock.now + 5 * DAYMS;
  tick5();
  check('a device clock that was ahead and came back starts a new session (the count does not freeze)', p5().ladder.n === n0 + 1 && p5().ladder.at <= W5.clock.now, { n0, n: p5().ladder.n });
}

// ------------------------------------------------------------ levels 4 to 10 (LEVELS.md, release 1224)
// The files release 1223 shipped, from git, to act as a tab that was never refreshed or a second device on the old release.
const OLD_1223 = '60d728a:waystation/play/js';
function sources1223() {
  const cp = require('child_process');
  return FILES.map(f => ({ f, code: cp.execFileSync('git', ['show', `${OLD_1223}/${f}`], { cwd: __dirname, maxBuffer: 64e6 }).toString('utf8') }));
}
function testGrades() {
  sec('Levels 4 to 10: data, prices, times, income, the core rule');
  const MON = Date.UTC(2026, 11, 21, 9, 0, 0), extra = LADDER_SRC ? [LADDER_SRC] : [];
  const make = o => { const W = makeWorld(Object.assign({ start: MON, extra }, o)); W.Meta.init(); return W; };
  // a grown home town: level 5, rank 10, rich, the ladder's steps shown, a few buildings at level 3
  const grown = o => {
    const W = make(o), s = W.Sim.state, spots = {};
    s.credits = 1e9; s.level = 5; W.Meta.profile.rank.level = 10; W.Meta.profile.rank.xp = W.RANKS[9].xp;
    for (const id of ['dock', 'warehouse', 'solar', 'fuel']) spots[id] = W.placeNear(id);
    W.advance(HOUR); s.level = 5; s.credits = 1e9;
    for (const k in s.cells) s.cells[k].lvl = 3;
    if (W.G("typeof Ladder !== 'undefined'")) W.G('Ladder')._showAll();
    W.Sim.touch(); W.spots = spots; W.core = s.hub; W.Meta.save();
    return W;
  };
  const cell = (W, p) => W.Sim.cellMeta(p.r, p.c), G = makeWorld().G('GRADES'), T = makeWorld().TIMERS;
  check('ten levels, seven steps in every list, and every step pays more, costs more and takes at least as long as the one before', G.max === 10 && [G.rate, G.cost, G.coreCost, G.coreHours, G.coreNeeds, G.hours[1], G.hours[2], G.hours[3], G.hours[4]].every(a => a.length === 7) && G.rate[0] > T.RATE_MUL[2] && [G.rate, G.cost, G.coreCost].every(a => a.every((v, i) => !i || v > a[i - 1])) && [G.coreHours, G.hours[1], G.hours[2], G.hours[3], G.hours[4]].every(a => a.every((v, i) => v <= 24 && (!i || v >= a[i - 1]))));
  const N = make({ extra: [] }); const nd = N.placeNear('dock'); cell(N, nd).lvl = 3; N.Sim.touch();
  check('without the ladder level 3 is the top, as before', N.Meta.upgrade(nd.r, nd.c).next === null && !N.Meta.upgradeModule(nd.r, nd.c).ok);
  const H = make(); const hd = H.placeNear('dock'); H.Sim.state.level = 4; cell(H, hd).lvl = 3; H.Sim.touch();
  check('before the ladder shows them, level 3 is the top', H.Meta.upgrade(hd.r, hd.c).next === null && H.Meta.gradesOpen() === false);
  check('a building that already has a level above 3 (another device) keeps its next step even then', (() => { cell(H, hd).hi = 4; const n = H.Meta.upgrade(hd.r, hd.c); delete cell(H, hd).hi; return n.lvl === 4 && n.next && n.next.lvl === 5; })());

  const W = grown(), M = W.Meta, S = W.Sim, s = S.state, d = W.spots.dock, hub = W.core, def = W.MODULES.dock;
  const u3 = M.upgrade(d.r, d.c);
  check('at level 3 the next step is shown, waiting for the core, with its price, time and income', u3.lvl === 3 && u3.next && u3.next.lvl === 4 && u3.next.coreFirst && !!u3.next.locked && u3.next.cost === Math.round(S.costOf('dock', s) * 9 / 50) * 50 && u3.next.ms === 0.5 * HOUR && near(u3.next.rate / M.hopper(d.r, d.c).rate, 2.9 / 2.4, 1e-9), u3);
  const c0 = s.credits; check('and it cannot be started, nor is anything charged', M.upgradeModule(d.r, d.c).ok === false && s.credits === c0 && !cell(W, d).up);
  s.level = 3; check('the core needs station level 4 for levels 4 to 6', /level 4/.test(M.upgrade(hub.r, hub.c).next.locked) && !M.upgradeModule(hub.r, hub.c).ok); s.level = 5;
  const T0 = JSON.stringify(Object.assign({}, S.totals(), { rate: 0 })), rate0 = S.totals().rate, lvlOf0 = S.levelOf(d.r, d.c);
  const up = M.upgradeModule(hub.r, hub.c), hc = cell(W, hub);
  check('the core starts: 120,000 at home, 12 hours; it is stored as lvl 3, up 3, upHi 4', up.ok && up.cost === 120000 && up.totalMs === 12 * HOUR && hc.lvl === 3 && hc.up === 3 && hc.upHi === 4 && hc.hi === undefined, { up, hc });
  check('while it runs the level is still 3, it still earns, and what it is becoming is said', S.gradeOf(hub.r, hub.c) === 3 && M.build(hub.r, hub.c).toLvl === 4 && S.active(hub.r, hub.c) && M.upgrade(hub.r, hub.c).upgrading);
  const ups0 = M.profile.stats.upgrades; W.record('upgrade'); W.advance(12 * HOUR + 1000);
  check('it finishes at level 4, once: hi 4, no leftovers, one upgrade counted, the event says 4', hc.lvl === 3 && hc.hi === 4 && hc.up === undefined && hc.upHi === undefined && S.gradeOf(hub.r, hub.c) === 4 && M.profile.stats.upgrades === ups0 + 1 && W.count('upgrade') === 1 && W.last('upgrade').lvl === 4, hc);
  const dn = M.upgrade(d.r, d.c).next;
  check('a building may now reach the core\'s level and not pass it', !dn.locked && M.upgradeModule(d.r, d.c).ok && (W.advance(HOUR), S.gradeOf(d.r, d.c) === 4) && M.upgrade(d.r, d.c).next.coreFirst === true);
  const setHi = (p, h) => { cell(W, p).hi = h; S.touch(); };
  const rates = [4, 5, 6, 7, 8, 9, 10].map(h => { setHi(d, h); return M.hopper(d.r, d.c).rate; });
  check('each level raises the income by the table', rates.every((v, i) => near(v / (def.rate * M._rateBonus()), G.rate[i] / 1, 1e-6)), rates);
  setHi(d, 10); setHi(hub, 10);
  const T1 = JSON.stringify(Object.assign({}, S.totals(), { rate: 0 }));
  check('income is all they change: power, beds, storage, fuel, docks and jobs are level 3\'s', T1 === T0 && S.totals().rate > rate0 && S.levelOf(d.r, d.c) === lvlOf0 && lvlOf0 === 3);
  check('level 10 is the top: no next step, no upgrade', M.upgrade(d.r, d.c).lvl === 10 && M.upgrade(d.r, d.c).next === null && !M.upgradeModule(d.r, d.c).ok && M.upgrade(hub.r, hub.c).next === null);
  setHi(hub, 9); M.profile.rank.level = 9; M.profile.rank.xp = W.RANKS[8].xp; check('the core\'s level 10 asks for commander rank 10', /10$/.test(M.upgrade(hub.r, hub.c).next.locked)); M.profile.rank.level = 10; M.profile.rank.xp = W.RANKS[9].xp;
  const cap3 = (cell(W, d).hi = undefined, M.upgrade(d.r, d.c), M._cap(def, 3)), cap10 = M._cap(def, 10);
  check('the bank holds the same minutes of a bigger income', near(cap10 / cap3, 6 / 2.4, 0.01) && T.CAP_MINUTES.length === 3, { cap3, cap10 });
  check('a level this release does not know is read as 10, a broken one as 3, and neither is written over', (() => { const c = cell(W, d), r = []; for (const v of [14, 'x', 2, null, -1]) { c.hi = v; r.push(S.gradeOf(d.r, d.c)); } c.hi = 14; M.profile.lastSeenAt = W.clock.now; const p = JSON.parse(M.export()); return r.join() === '10,3,3,3,3' && p.sectors.home.cells[`${d.r},${d.c}`].hi === 14; })());
  cell(W, d).hi = 4;
  // the whole town a step: hours of its own income, on the shipped prices and rates (not the spec numbers the rows above use)
  const LV = makeWorld({ tuning: FILE_DEFAULT }), LG = LV.G('GRADES');
  const tiers = Object.keys(LV.MODULES).filter(id => id !== 'hub' && LV.MODULES[id].upgrade && LV.MODULES[id].rate > 0);
  const hoursOf = i => { let cost = LG.coreCost[i], inc = LV.MODULES.hub.rate * (i ? LG.rate[i - 1] : 2.4); for (const id of tiers) { cost += LV.MODULES[id].cost * LG.cost[i]; inc += LV.MODULES[id].rate * (i ? LG.rate[i - 1] : 2.4); } return cost / inc / 60; };
  const hrs = G.rate.map((_, i) => hoursOf(i)); console.log('  one of each building, hours of full-bank income a step (shipped preset): ' + hrs.map(h => h.toFixed(1)).join(' / ') + ', in all ' + hrs.reduce((a, h) => a + h, 0).toFixed(0));
  check('every step costs more hours of income than the one before', hrs.every((h, i) => !i || h > hrs[i - 1]), hrs);

  sec('Levels 4 to 10: nobody loses a level (a save round trip, a second device, a tab on release 1223, selling, an upgrade running)');
  let old = null; try { old = sources1223(); } catch (e) { old = null; }
  check('release 1223\'s files are at hand (git show)', !!old && !/const GRADES/.test(old[1].code)); if (!old) return;
  const key = p => `${p.r},${p.c}`;
  // a town with a level 7 dock, a level 10 core and a depot on its way from 5 to 6
  const town = storage => { const X = grown({ storage }), cs = X.Sim.state.cells; cs[key(X.core)].hi = 10; cs[key(X.spots.dock)].hi = 7; cs[key(X.spots.warehouse)].hi = 5; X.Sim.touch(); const r = X.Meta.upgradeModule(X.spots.warehouse.r, X.spots.warehouse.c); if (!r.ok) throw new Error(r.why); X.Meta.save(); X.ms = r.totalMs; return X; };
  const g = (X, p) => X.Sim.gradeOf(p.r, p.c);
  const st1 = makeStorage(), A = town(st1), P = A.spots, code = A.Meta.export();
  const B = makeWorld({ storage: st1, clock: { now: A.clock.now }, extra }); B.Meta.init();
  check('a save and a load keep every level and the running upgrade', g(B, A.core) === 10 && g(B, P.dock) === 7 && g(B, P.warehouse) === 5 && B.Meta.build(P.warehouse.r, P.warehouse.c).toLvl === 6);
  const C = make({ storage: makeStorage(), clock: { now: A.clock.now } }); const imp = C.Meta.import(code);
  check('a second device that takes the save from the cloud has them too, and its upgrade ends at 6', imp.ok && g(C, A.core) === 10 && g(C, P.dock) === 7 && (C.advance(A.ms + 1000), g(C, P.warehouse) === 6 && !('upHi' in C.Sim.cellMeta(P.warehouse.r, P.warehouse.c))));

  // the old tab: loads, plays, saves, twice over; the new release reads what it wrote
  const through1223 = (json, play) => {
    const O = makeWorld({ sources: old, clock: { now: A.clock.now }, storage: makeStorage() }); O.Meta.init();
    const r = O.Meta.import(json); if (!r.ok) throw new Error('1223 refused the save: ' + r.why);
    if (play) play(O); O.Meta.save(); O.Meta.load(); O.Meta.save();
    const W2 = make({ clock: { now: O.clock.now }, storage: makeStorage() }); const r2 = W2.Meta.import(O.Meta.export()); if (!r2.ok) throw new Error(r2.why);
    W2.O = O; return W2;
  };
  const R1 = through1223(code, O => { check('release 1223 shows and pays level 3, and does not break', O.Sim.levelOf(P.dock.r, P.dock.c) === 3 && O.Meta.upgrade(P.dock.r, P.dock.c).lvl === 3 && O.Meta.upgrade(P.dock.r, P.dock.c).next === null && O.Sim.totals().rate > 0 && O.Sim.active(P.warehouse.r, P.warehouse.c)); O.run(20); });
  check('after a 1223 tab has saved the town over, every level is back, the running upgrade included', g(R1, A.core) === 10 && g(R1, P.dock) === 7 && g(R1, P.warehouse) === 5 && R1.Meta.build(P.warehouse.r, P.warehouse.c).toLvl === 6);
  R1.advance(A.ms + 1000); check('and that upgrade still ends at 6', g(R1, P.warehouse) === 6);
  let upsOld = 0;
  const R2 = through1223(code, O => { O.advance(A.ms + 1000); upsOld = O.Meta.profile.stats.upgrades; const c = O.Sim.cellMeta(P.warehouse.r, P.warehouse.c); check('an upgrade that ends in the 1223 tab: level 3 there, the level paid for left in the cell', c.lvl === 3 && !c.up && c.upHi === 6 && c.hi === 5, c); });
  R2.Meta.tick(R2.clock.now + 1);
  check('the new release then gives level 6, once, counting no second upgrade', g(R2, P.warehouse) === 6 && !('upHi' in R2.Sim.cellMeta(P.warehouse.r, P.warehouse.c)) && R2.Meta.profile.stats.upgrades === upsOld, R2.Sim.cellMeta(P.warehouse.r, P.warehouse.c));
  const R3 = through1223(code, O => { O.Meta.grantAM && O.Meta.grantAM(5000); O.Meta.profile.am = 5000; const f = O.Meta.skip || O.Meta.skipBuild; const r = f.call(O.Meta, P.warehouse.r, P.warehouse.c); if (r === false || (r && r.ok === false)) throw new Error('skip refused ' + JSON.stringify(r)); });
  R3.Meta.tick(R3.clock.now + 1); check('the same when the 1223 tab skipped the wait with Aether', g(R3, P.warehouse) === 6);

  // an upgrade from 3 to 4 (no hi yet) that the old tab finishes
  const E = grown(); E.Sim.state.cells[key(E.core)].hi = 4; E.Sim.touch(); const eu = E.Meta.upgradeModule(E.spots.solar.r, E.spots.solar.c);
  const R4 = through1223(E.Meta.export(), O => O.advance(eu.totalMs + 1000)); R4.Meta.tick(R4.clock.now + 1);
  check('a first step past 3 that ends in the 1223 tab is level 4 here', eu.ok && g(R4, E.spots.solar) === 4);

  // selling: the cell goes with everything in it, in either release; there is no move or undo for a building in this game
  const D = town(makeStorage()), sp = D.spots.dock, sellable = ['dock', 'solar', 'fuel', 'warehouse'].map(id => D.spots[id]).find(p => D.Sim.canDemolish(p.r, p.c).ok);
  const id0 = D.Sim.state.grid[sellable.r][sellable.c].id; D.Sim.state.cells[key(sellable)].hi = 8; D.Sim.touch();
  check('selling a level 8 building clears its cell; a new one there starts at level 1', D.Sim.demolish(sellable.r, sellable.c) && !D.Sim.state.cells[key(sellable)] && D.Sim.place(id0, sellable.r, sellable.c) && g(D, sellable) === 1 && !('hi' in D.Sim.cellMeta(sellable.r, sellable.c)), sp);
  check('the others keep theirs', g(D, D.core) === 10);
  const F2 = town(makeStorage()), sw = F2.spots.warehouse; let sold = null;
  if (F2.Sim.canDemolish(sw.r, sw.c).ok) { F2.Sim.demolish(sw.r, sw.c); F2.Sim.place('warehouse', sw.r, sw.c); F2.advance(12 * HOUR); sold = g(F2, sw); } else sold = 1;
  check('selling in the middle of an upgrade leaves nothing behind for the next building', sold === 1, sold);
  const both = grown(); both.Sim.state.cells[key(both.spots.dock)].hi = 9; both.Sim.state.cells[key(both.spots.dock)].upHi = 6; both.Meta.tick(both.clock.now += 1);
  check('a leftover lower than the level it has never takes a level away', g(both, both.spots.dock) === 9);
  check('the bank pays the higher level while the game is away (offline)', (() => { const X = grown(), c = X.Sim.state.cells[key(X.spots.dock)]; c.bank = 0; X.advance(HOUR); const b3 = c.bank; c.bank = 0; c.hi = 10; X.Sim.touch(); X.advance(HOUR); return near(c.bank / b3, 2.5, 0.02); })());

  if (BATTLE_SRC) {
    sec('Levels 4 to 10: battles read level 3, so every replay and every rival stays as it was');
    const BW = grown({ extra: extra.concat(BATTLE_SRC.filter(x => !/fort/.test(x.f))) }), Bt = BW.G('Battle'), bcs = BW.Sim.state.cells;
    const base = () => { Bt._S.ver++; Bt._S.cache = {}; return JSON.stringify(Bt.defBase()); }, b3 = base();
    for (const k in bcs) { bcs[k].hi = 10; } bcs[key(BW.spots.dock)].hi = 5; Object.assign(bcs[key(BW.spots.dock)], { up: 3, upHi: 6 }); BW.Sim.touch();
    const b10 = base();
    check('the town a rival meets is the same, byte for byte, at level 3 and at level 10 everywhere (one upgrade running)', b3.length > 100 && b3 === b10, { b3: b3.length, b10: b10.length });
  }

  sec('Levels 4 to 10: the task that asks for a build, and the ladder');
  const K = grown(); check('a town at level 3 everywhere can still level up once the core can', K.Meta.canLevel() === true);
  for (const k in K.Sim.state.cells) K.Sim.state.cells[k].hi = 10; K.Sim.touch(); check('a town at level 10 everywhere cannot', K.Meta.canLevel() === false);
  if (LADDER_SRC) {
    const L = make(), Lad = L.G('Ladder'), ses = () => { L.clock.now += Lad.GAP_MS + MIN; return Lad.tick(L.clock.now); };
    L.Sim.state.level = 3; for (let i = 0; i < 12; i++) ses();
    check('nothing about them below station level 4', !Lad.ok('grades'));
    L.Sim.state.level = 4; const got = []; for (let i = 0; i < 6; i++) got.push(ses());
    check('one card at station level 4, once', got.filter(x => x === 'grades').length === 1 && Lad.ok('grades') && L.Meta.gradesOpen(), got);
  }
}

// OFFERS.md 7: the Specials' countdown (ui/panels.js clockOf) moves every second, however far off the end is
function testSpecialsClock() {
  sec('Specials: the countdown is seen running');
  const src = fs.readFileSync(path.join(ROOT, 'ui', 'panels.js'), 'utf8'), line = src.split('\n').find(l => l.startsWith('const clockOf = '));
  const clockOf = vm.runInNewContext(line + ';clockOf');
  check('under two days: h:mm:ss', clockOf(DAY - 1000) === '23:59:59' && clockOf(65e3) === '0:01:05' && clockOf(-5) === '0:00:00', clockOf(DAY - 1000));
  check('two days and up: days, then hh:mm:ss', clockOf(5 * DAY + 3 * HOUR + 12 * MIN + 41e3) === '5d 03:12:41' && clockOf(2 * DAY) === '2d 00:00:00', clockOf(5 * DAY + 3 * HOUR + 12 * MIN + 41e3));
  check('a second later it reads something else, all week', [7, 5, 3, 2, 1, 0.5].every(d => clockOf(d * DAY) !== clockOf(d * DAY - 1000)));
  const ends = src.match(/Ends in'\}(?:<\/span>)? \$\{countdown\(o\.endsAt[^)]*\)/g) || [];
  check('both kinds of Special in the Store use it', ends.length === 2 && ends.every(x => x.endsWith("'clock')")), ends);
}

// The names on a map (ui/panels.js placeLabels): inside the map, off the other places, and left alone where there is room
function testMapLabels() {
  sec('Maps: every name stays inside');
  const src = fs.readFileSync(path.join(ROOT, 'ui', 'panels.js'), 'utf8').replace(/\r\n/g, '\n'), at = src.indexOf('function placeLabels(');
  const place = vm.runInNewContext(src.slice(at, src.indexOf('\n}\n', at) + 2) + ';placeLabels');
  const item = (x, y, bw, bh = 40) => ({ x, y, r: 24, bw, bh, bt: y + 27 }), W = 340, H = 360;
  const inside = (its, o) => o.every((p, i) => p.left >= 0 && p.left + p.bw <= W && p.top >= 0 && p.top + p.bh <= H);
  const clear = (its, o) => o.every((p, i) => its.every((q, k) => k === i || Math.hypot(q.x - Math.max(p.left, Math.min(q.x, p.left + p.bw)), q.y - Math.max(p.top, Math.min(q.y, p.top + p.bh))) >= q.r));
  const room = [item(170, 100, 84)], a = place(W, H, room);
  check('a name with room is centred under its place, as before', a[0].left === 128 && a[0].top === 127 && !a[0].up, a);
  const edge = [item(320, 100, 84), item(15, 200, 84)], b = place(W, H, edge);
  check('a long name at either side slides in', inside(edge, b) && !b[0].up && !b[1].up, b);
  const foot = [item(170, 330, 84)], c = place(W, H, foot);
  check('a name with no room under its place goes over it', inside(foot, c) && c[0].up, c);
  const near = [item(300, 100, 84), item(300, 160, 84)], tight = [{ ...item(60, 80, 84), one: { bw: 90, bh: 23 } }, item(75, 156, 84)], d = place(W, H, near);
  check('a name keeps off the next place', inside(near, d) && clear(near, d), d);
  const e = place(W, H, tight); check('a name in a narrow gap goes onto one line', inside(tight, e) && clear(tight, e) && e[0].one, e);
  const two = [item(150, 100, 84), item(190, 100, 84)], g = place(W, H, two), apart = (p, q) => p.left + p.bw <= q.left || q.left + q.bw <= p.left || p.top + p.bh <= q.top || q.top + q.bh <= p.top;
  check('two names that would lie on each other are parted', two[0].x + 42 > two[1].x - 42 && apart(g[0], g[1]) && inside(two, g), g);
  // QA 23 Dec: two names 3 px apart read as one line (Egypt's outposts, Greece's Map)
  const gap = (p, q) => Math.max(q.left - p.left - p.bw, p.left - q.left - q.bw), tall = (p, q) => Math.max(q.top - p.top - p.bh, p.top - q.top - q.bh);
  const row = [item(100, 100, 84, 14), item(187, 100, 84, 14)], r = place(W, H, row);
  check('two names 3 px apart side by side are set apart', row[1].x - row[0].x - 84 === 3 && (gap(r[0], r[1]) >= 6 || tall(r[0], r[1]) >= 2) && inside(row, r) && clear(row, r), r);
  // 24 Dec: on a 320 px phone the Map's picture is drawn smaller than its units, so the gap is asked for in pixels
  const px = 1.5, small = [item(100, 100, 84, 14), item(190, 100, 84, 14)], s = place(W, H, small, 1, px), bw = gap(s[0], s[1]) / px, th = tall(s[0], s[1]) / px;
  check('on a map drawn smaller than its units the gap is still 6 px beside or 2 px below on the screen', bw >= 6 || th >= 2, { bw, th, s });
  check('a map with no names gives an empty list', Array.isArray(place(W, H, [])) && place(W, H, []).length === 0);
  const slim = [item(35, 100, 84)], n = place(70, H, slim);
  check('a map narrower than a name shows the name from its start', n.length === 1 && n[0].left === 3 && n[0].bw === 84 && Number.isFinite(n[0].top), n);
  const high = [{ x: 170, y: 50, r: 24, bw: 60, bh: 36, bt: -4, one: { bw: 110, bh: 18, bt: 14 } }], u = place(W, H, high);
  check('a two-line name with no room over its place goes onto one line there, its foot by the place', u[0].one && !u[0].up && u[0].top === 14 && u[0].bh === 18, u);
  const off = [item(300, 100, 100, 20), { ...item(385, 95, 100, 20), r: 20, bt: 57, far: 18 }], v = place(400, 270, off);
  check('a name that may stand farther from its place does so to keep off the next one', clear(off, v) && v[1].top < 57 && v[1].left + 100 <= 400 && place(400, 270, [off[1]])[0].top === 57, v);
  check('the same map gives the same names\' places every time', JSON.stringify(place(W, H, near)) === JSON.stringify(d));
}

// A tab that comes while its panel is open waits for a finger that is down (ui/panels.js Hands), but not for ever: a press
// whose end was never heard counts for 10 s, for the redraw and for the Colonies tab alike
function testHands() {
  sec('A press that never ended does not hold the panel');
  const src = fs.readFileSync(path.join(ROOT, 'ui', 'panels.js'), 'utf8').replace(/\r\n/g, '\n'), line = src.split('\n').find(l => l.startsWith('const Hands = '));
  const Hands = vm.runInNewContext(line.replace(/\/\/.*$/, '') + ';Hands', { Date });
  const none = Hands.held(); Hands.down = {}; Hands.at = Date.now(); const now = Hands.held(); Hands.at = Date.now() - 10001; const old = Hands.held();
  check('held: no press no, a press now yes, one from over 10 s ago no', none === false && now === true && old === false, { none, now, old });
  check('nothing in the panels reads a press without its age', !src.split('\n').some(l => /Hands\.down/.test(l) && !/Hands\.held\(\)|Hands\.down = |e\.pointerType === 'mouse'/.test(l)));
}

// Voyages and colonies: each world draws its own two icons (ui/format.js WORLD_ICONS), Port Solace keeps the rocket and the planet
function testWorldIcons() {
  sec('Icons: a boat or a wagon in the worlds, a rocket in Port Solace');
  const src = fs.readFileSync(path.join(ROOT, 'ui', 'format.js'), 'utf8').replace(/\r\n/g, '\n'), from = src.indexOf('const UI_ICONS = '), to = src.indexOf('if (typeof ICONS', from), worlds = ['greece', 'rome', 'china', 'egypt', 'maya', 'oldwest', 'norse'];
  const look = id => { const u = vm.runInNewContext(src.slice(from, to) + ';UI_ICONS', id ? { GAME_INFO: { id } } : {}); return [u.expeditions.d, u.planet.d]; };
  const ps = look(''), all = worlds.flatMap(look);
  check('Port Solace keeps its rocket and its ringed planet', ps[0].startsWith('M12 2.5c3 2.5') && ps[1].startsWith('M18 12a6 6'), ps);
  check('the seven worlds have fourteen icons of their own, none of them Port Solace\'s', new Set(all).size === 14 && !all.some(d => ps.includes(d)) && all.every(d => /^M[-\d.\sA-Za-z]+$/.test(d)));
}

(async function main() {
  console.log(`Port Solace v2 sim-test  (${FILES.join(', ')})`);
  const tests = [testNewProfileAndTutorial, testHoppers, testOffline, testExpeditions, testMissions, testDaily, testWords, testRanks, testSectors, testExportImportAndReset, testMigration, testV1Sim, testStore, testConvoyAndMisc, testShippedPreset, testPlots, testAchievements, testLiveries, testMigrateScript, testImportPage, testGifts, testTreasuryStore, testRecovery, testBattleModes, testFort, testRivalNames];
  tests.push(testColonies, testColonyDay, testColonyReview);
  tests.push(testPuzzle, testPuzzleCap, testColoniesV2);   // realms-1218: js/puzzle.js, colonies v2
  tests.push(testLiveOpsCalendar, testLiveOpsDays, testLiveOpsWeeks, testLiveOpsSeason, testLiveOpsCaps, testSeasonPass, testMedalShop, testPacks, testLiveOpsSprint);   // js/liveops.js
  tests.push(testLeagues, testLeaguesReview);   // js/leagues.js (LEAGUES.md)
  tests.push(testReview1221);
  tests.push(testLadder);   // the unlock ladder (LADDER.md): js/ladder.js   // release 1221 review fixes
  tests.push(testTourism);   // the resort (RESORT.md): js/tourism.js
  tests.push(testOnlyHere, testSpecialty, testAurelia);   // the sector specialties and the resort at Aurelia Gate (SPECIALTY.md): js/specialty.js, js/tourism.js
  tests.push(testColoniesV3);   // colonies-v3: lands, areas, specialties (COLONIES-V3.md)
  tests.push(testSpecialsClock, testMapLabels, testHands, testWorldIcons);
  tests.push(testGrades);   // building levels 4 to 10 (LEVELS.md)
  for (const t of tests) {
    try { await t(); } catch (e) { results.fail++; results.failures.push(`${t.name}: threw ${e && e.stack}`); console.log(`  THREW ${e && e.stack}`); }
  }
  economyTable();
  if (!QUICK) {
    const runs = TUNING_ARG ? [[TUNING_ARG, 'custom tuning']] : [[FILE_DEFAULT, 'shipped preset'], [SPEC, 'DESIGN2 spec numbers, for comparison']];
    if (ARGS.includes('--no-compare')) runs.length = 1;
    try { liveOpsPacing(21); } catch (e) { results.fail++; results.failures.push(`liveOpsPacing: threw ${e && e.stack}`); console.log(`  THREW ${e && e.stack}`); }
    for (const [tuning, label] of runs) { try { pacingBot(DAYS, tuning, label); } catch (e) { results.fail++; results.failures.push(`pacingBot: threw ${e && e.stack}`); console.log(`  THREW ${e && e.stack}`); } }
  }
  console.log(`\n${results.pass} passed, ${results.fail} failed`);
  if (results.fail) { for (const f of results.failures) console.log(`  - ${f}`); process.exit(1); }
  process.exit(0);
})();
