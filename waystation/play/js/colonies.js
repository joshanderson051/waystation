// ============================================================
// BUILD THE AGES — colonies.js: Colonies v1 (bta-trees/IDEAS-1215.md section 3, "Version 1"). The same file runs in the
// seven worlds and, copied by hand, in Port Solace.
//
// A colony is a few numbers in the save (profile.colonies), not a ninth region and not a second map. The home town founds
// one at a site (COLONIES.sites in the world's data2.js): it pays money and goods, sends settlers from its residents on a
// founding voyage that takes a voyage slot, and the colony then grows through three levels on timers (4, 12 and 24 hours,
// skippable like builds). A colony pays a steady tribute of money and one good of its region into a bank capped at
// 8 hours, collected by a tap; every colony level adds 2% to the home town's income (Meta._rateBonus; since 1221 1% in areas 2 and 3 and past three colonies) and the colony
// sends a named ship into the home harbour now and then. A supply voyage every 48 hours keeps it thriving; unsupplied
// it is quiet and pays half. It is never raided, never destroyed and never lost. Now and then it asks for a decision
// (a storm, envoys, a bad harvest, a windfall): every answer is a cost or a gain, none takes the colony away.
//
// Version 2 (branch realms-1218, IDEAS-1215 section 3 "Version 2", no new art): the last two sites (or any marked
// held: true) are winning sites, richer (heldMul) and held by a generated garrison; beating that practice fort with the
// army in camp claims the site (claim() replays the fight with the battle core; no trophies move). A colony at level 3
// adds a storehouse at home (storageMul, read by sim.js totals). Colony Week counts a won site as a colony founded.
//
// Version 3 (branch colonies-v3, COLONIES-V3.md): areas. Every site is now a land (a planet in Port Solace, a province
// or a coast in a world) with up to three areas; the v1 site is area 1 and keeps every rule and number it had. Area 2
// opens when area 1 reaches level 2, area 3 when area 2 does (COLONIES.sites[i].areas in data2.js). Each area has a
// specialty: farm or mine (tribute and a good, as v1), research (tribute and a shorter build time at home, buildMul) or
// haven (tribute and more homes at home, homesMul). Up to six colonies (slotExtra). The Colonies tab is a map of the
// lands (ui/colonies.js); a land, its areas and a colony's card open from there. A save from v1 or v2 loads untouched:
// its colonies are each land's area 1. Rolling back to v2 drops colonies in areas 2 and 3 (their ids are new).
//
// The world's wording lives in COLONIES.words, the sites and their history in COLONIES.sites, the decisions' text in
// COLONIES.events. A world without COLONIES runs exactly as before: Colonies.on is false and every hook is a no-op.
//
// Time: Meta.now() (the wall clock), as build timers use, so everything goes on while the game is closed. No Math.random
// here: a seeded test run (sim-test's pacing bot) must not change course because this file exists. The only draw from
// it is Sim.spawnShip, and only for a player who has a thriving colony.
//
// Exports (global): Colonies
// ============================================================
'use strict';

const Colonies = (() => {
  const D = typeof COLONIES !== 'undefined' && COLONIES && Array.isArray(COLONIES.sites) && COLONIES.sites.length ? COLONIES : null;
  const off = { on: false, fixup() { }, tick() { }, rateBonus() { return 1; }, busySlots() { return 0; }, timers() { return []; }, badge() { return 0; }, buildMul() { return 1; }, homesMul() { return 1; }, isNew() { return false; }, markSeen() { } };
  if (!D) return off;

  const MIN = 60e3, HOUR = 3600e3;
  // The rules, the same in every game unless a world's COLONIES.rules says otherwise.
  const R = Object.assign({
    unlockLevel: 3,          // the best town level the realm has reached ...
    unlockRegions: 2,        // ... and how many regions are open (home included)
    slotLevels: [3, 4, 5],   // one colony at town level 3, a second at 4, a third at the top level (5)
    foundMinutes: 120,       // the founding voyage
    levelHours: [4, 12, 24], // settling (to level 1), then to level 2 and to level 3
    bankHours: 8,            // the tribute bank holds this many hours
    supplyHours: 48,         // a supply voyage keeps a colony thriving this long
    supplyMinutes: 30,       // the supply voyage itself (it takes no voyage slot)
    quietMul: 0.5,           // an unsupplied colony pays this share
    bonusPerLevel: 0.02,     // each colony level adds this to the home town's income (a land's first area) ...
    bonusPerLevelMore: 0.01, // ... a colony in a land's area 2 or 3, or past the bonusFull best first-area ones, adds this
    bonusFull: 3,            // at most this many colonies count at bonusPerLevel (v1's three): six at level 3 add 27%, not 36%
    settlers: 20,            // residents who leave on the founding voyage
    foundCost: 50,           // money to found: this many times the region's voyage cost
    levelCostMul: [2, 5],    // to level 2 and to level 3: this many times the founding cost (like buildings)
    tributeDiv: 20,          // money per minute at level 1: the region's voyage cost divided by this
    goodsPerHour: 6,         // the colony's good per hour at level 1
    foundGoods: { grain: 30, alloy: 15 },   // shipped with the settlers; what the town lacks is bought at market price
    supplyGoods: { grain: 10 },
    supplyCost: 2,           // and money: this many times the region's voyage cost
    shipEveryMinutes: 120,   // a thriving colony's ship calls at the home harbour this often while the game is open
    eventHours: [24, 48],    // a decision comes every day or two
    // Colonies v2 (realms-1218, IDEAS-1215 section 3 "Version 2"): winning sites and the storehouse
    heldCount: 2,            // the last this many sites (or those marked held: true) are held by a garrison: no founding by money
    heldMul: 1.5,            // a site won from its garrison pays this much more tribute and goods
    garrisonOver: [40, 120], // the garrison's trophies over the player's own, for the first and the second held site
    garrisonMin: [60, 140],  // ... and never fewer than these
    storePerTop: 0.15,       // each colony at level 3 adds this share to the storage of the home towns
    // Colonies v3 (colonies-v3): areas, specialties, six colonies
    storeMax: 4,             // at most this many storehouses count (six would add 90% storage)
    slotExtra: [{ level: 5, regions: 4 }, { level: 5, regions: 6 }, { level: 5, regions: 8 }],   // slots 4 to 6: the top level and more regions open
    areaOpensAt: 2,          // the next area of a land opens when the area before reaches this level
    researchPerLevel: 0.02,  // each level of a research colony takes this share off build and upgrade times at home ...
    researchMax: 0.10,       // ... up to this
    havenPerLevel: 0.03,     // each level of a haven adds this share to the homes of the home towns ...
    havenMax: 0.15,          // ... up to this
  }, D.rules || {});
  const RATE_MUL = (typeof TIMERS !== 'undefined' && TIMERS.RATE_MUL) || [1, 1.6, 2.4];
  const W = Object.assign({
    title: 'Colonies', one: 'colony', many: 'colonies', found: 'Found', settlers: 'settlers', tribute: 'Tribute',
    voyage: 'Founding voyage', supply: 'Send supplies', supplyVoyage: 'Supplies on the way', thriving: 'Thriving', quiet: 'Quiet',
    settling: 'Settling', vesselFrom: 'Supply tender from', site: 'Site', sites: 'Sites',
    lockedText: 'Grow the home station and open a second sector to found colonies.',
    openTitle: 'Colonies are open', openText: 'Found a colony from the Expeditions panel. It pays tribute and raises the income of the home station.',
    arrived: 'The settlers have landed', quietText: 'No supplies for two days: it pays half until supplies arrive.', hitText: 'Half pay for a day after your answer.',
    bankFull: '{name}: the tribute bank is full', supplyDue: '{name} needs supplies', levelDone: '{name} reaches level {n}', landed: 'Settlers landed at {name}',
    held: 'Held by a garrison', garrison: 'Garrison', take: 'Attack the garrison', taken: '{name} is yours', kept: 'The garrison held {name}',
    richer: 'Richer site', storehouse: 'Storehouse at home', battlesFirst: 'Opens when battles open',
    // v3: the map, lands and areas
    map: 'Star map', land: 'Planet', lands: 'Planets', area: 'Area', areas: 'Areas', yours: 'Your colonies',
    newArea: 'New area found on {land}: {area}', moreLands: 'More planets appear as you open sectors.', moreAreas: 'Grow {name} to level 2 to find a new area.',
    specs: { farm: 'Farm', mine: 'Mine', research: 'Research', haven: 'Haven', trade: 'Trade' },
  }, D.words || {});
  W.specs = Object.assign({ farm: 'Farm', mine: 'Mine', research: 'Research', haven: 'Haven', trade: 'Trade' }, (D.words && D.words.specs) || {});
  const SITES = D.sites.filter(s => s && typeof s.id === 'string' && typeof s.name === 'string' && typeof SECTORS !== 'undefined' && SECTORS[s.region]);
  const SITE = {}; for (const s of SITES) SITE[s.id] = s;
  // v3: the areas of each land. Area 1 is the site itself; areas 2 and 3 come from site.areas and share its region.
  const SPECS = ['farm', 'mine', 'research', 'haven', 'trade'];
  const LAND = {}, IDX = {}, AREAS = {}, ALL = [];
  for (const s of SITES) {
    const list = [s]; LAND[s.id] = s; IDX[s.id] = 0;
    for (const a of Array.isArray(s.areas) ? s.areas : []) {
      if (list.length >= 3 || !a || typeof a.id !== 'string' || typeof a.name !== 'string' || SITE[a.id] || LAND[a.id]) continue;
      const area = Object.assign({}, a, { region: s.region });
      list.push(area); LAND[a.id] = s; IDX[a.id] = list.length - 1;
    }
    AREAS[s.id] = list;
    for (const a of list) ALL.push(a);
  }
  for (const a of ALL) SITE[a.id] = a;
  const landName = s => String(s.land || s.name);
  // a land's place on the map: "x y" in data2.js (a string: the content check allows only strings to differ between games), 0 to 1
  const mapAt = m => { const v = Array.isArray(m) ? m : typeof m === 'string' ? m.trim().split(/\s+/).map(Number) : null; return v && v.length === 2 && v.every(n => Number.isFinite(n) && n >= 0 && n <= 1) ? v : null; };
  // the winning sites: richer, held by a generated garrison; beating that practice fort claims the site (no trophies move)
  const HELD = {}; SITES.forEach((s, i) => { if (s.held === true || (s.held == null && i >= SITES.length - R.heldCount)) HELD[s.id] = Object.keys(HELD).length; });
  const heldMul = x => (HELD[x.site || x.id] != null ? R.heldMul : 1);
  const KINDS = ['storm', 'envoys', 'harvest', 'windfall'];
  // what each answer does; the words are the world's (COLONIES.events). Minutes are minutes of the colony's full tribute.
  const EFFECT = {
    storm: { yes: { pay: 60 }, no: { quiet: 24 } },
    envoys: { yes: { goods: 10, bank: 120 }, no: {} },
    harvest: { yes: { goods: 15, thrive: 24 }, no: { quiet: 24 } },
    windfall: { yes: { money: 90 }, no: { good: 30 } },
  };

  const now = () => Meta.now();
  const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
  const num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  const fill = (t, o) => String(t || '').replace(/\{(\w+)\}/g, (m, k) => (o[k] != null ? o[k] : m));
  const hash = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
  const emit = (kind, data) => Sim.emit('colony', Object.assign({ kind }, data || {}));
  const P = () => (Meta.profile && Meta.profile.colonies) || null;

  // ---------------------------------------------------------------- the save (profile.colonies), defaults only
  const fresh = () => ({ v: 1, list: [], told: 0, stats: { founded: 0, collected: 0, goods: 0, supplied: 0, decisions: 0, levels: 0, collects: 0, taken: 0, attacks: 0 } });
  // Called from Meta._fixup on every load, import and cloud pull. A save from before colonies gets the defaults; what is
  // there is cleaned so nothing below doubts it. profile.v stays 2. A colony is never dropped for want of a slot.
  function fixup(p, t) {
    t = t || Date.now();
    const F = fresh(), c = isObj(p.colonies) ? p.colonies : (p.colonies = F);
    if (c.v !== 1) c.v = 1;
    if (!Array.isArray(c.list)) c.list = [];
    if (!isObj(c.stats)) c.stats = F.stats;
    for (const k in F.stats) c.stats[k] = Math.max(0, Math.floor(num(c.stats[k])));
    c.told = Math.max(0, num(c.told));
    // v3: the "new" dot. fresh is when something new appeared (colonies opening, a new area), seen when the tab was last
    // open. A save from before v3 that has colonies open gets one dot for the new map.
    if (c.fresh == null) c.fresh = c.told || 0;
    c.fresh = Math.max(0, num(c.fresh)); c.seen = Math.max(0, num(c.seen));
    const seen = new Set();
    c.list = c.list.filter(x => isObj(x) && SITE[x.site] && !seen.has(x.site) && seen.add(x.site)).slice(0, 24);
    for (const x of c.list) {
      x.region = SITE[x.site].region;
      if (!['voyage', 'settled'].includes(x.status)) x.status = 'settled';
      x.lvl = Math.max(0, Math.min(3, Math.floor(num(x.lvl))));
      x.up = x.up == null ? null : Math.max(1, Math.min(3, Math.floor(num(x.up, x.lvl + 1))));
      if (x.up != null && x.up <= x.lvl) x.up = null;
      for (const k of ['foundedAt', 'arriveAt', 'at', 'suppliedUntil', 'shipAt', 'eventAt']) x[k] = num(x[k], t);
      x.quietUntil = Math.max(0, num(x.quietUntil));     // half pay after a no to a storm or a harvest
      for (const k of ['bank', 'goods']) x[k] = Math.max(0, num(x[k]));
      x.readyAt = x.readyAt == null ? null : num(x.readyAt, t);
      x.totalMs = Math.max(0, num(x.totalMs));
      x.supplyAt = Math.max(0, num(x.supplyAt));
      x.events = Math.max(0, Math.floor(num(x.events)));
      if (x.won != null) x.won = Math.max(0, num(x.won));   // won from its garrison (v2): a stamp only, the site's own rules decide its pay
      if (x.event != null && !(isObj(x.event) && KINDS.includes(x.event.kind))) x.event = null;
      if (x.status === 'settled' && x.lvl === 0 && x.up == null) { x.up = 1; x.readyAt = t; x.totalMs = 0; }   // a colony that lost its timer finishes settling
      if (x.shipAt < t + 10 * MIN) x.shipAt = t + 10 * MIN;   // no burst of ships straight after a load
    }
  }

  // ---------------------------------------------------------------- reading the rules
  const regionDef = x => SECTORS[(SITE[x.site || x.id] || x).region];
  const voyageCost = def => (typeof Meta.expeditionCost === 'function' ? Meta.expeditionCost(def) : 400 * (1 + 0.5 * (def.index || 0)));
  const foundCost = site => Math.round(voyageCost(SECTORS[site.region]) * R.foundCost / 50) * 50;
  const levelCost = (site, toLvl) => Math.round(foundCost(site) * R.levelCostMul[Math.max(0, Math.min(1, toLvl - 2))] / 50) * 50;
  const fullRate = x => voyageCost(regionDef(x)) / R.tributeDiv * RATE_MUL[Math.max(1, Math.min(3, x.lvl)) - 1] * heldMul(x);   // money per minute
  const goodsRate = x => (makesGoods(SITE[x.site || x.id] || x) ? R.goodsPerHour / 60 * RATE_MUL[Math.max(1, Math.min(3, x.lvl)) - 1] * heldMul(x) : 0);   // units per minute (none from a research colony or a haven)
  const goodOf = site => { const def = SECTORS[site.region], gs = (def && def.lootGoods) || ['grain']; return site.good && typeof GOODS !== 'undefined' && GOODS[site.good] ? site.good : gs[Math.abs(site.goodIndex | 0) % gs.length]; };
  const FOOD = ['grain', 'fruit', 'livestock', 'water', 'spice'], ORE = ['ore', 'alloy', 'crystals'];
  // an area's specialty: the data's, else farm or mine from its good, else trade (area 1 keeps the v1 rules whatever it is)
  const specOf = site => { if (SPECS.includes(site.spec)) return site.spec; const g = goodOf(site); return FOOD.includes(g) ? 'farm' : ORE.includes(g) ? 'mine' : 'trade'; };
  const makesGoods = site => { const k = specOf(site); return k !== 'research' && k !== 'haven'; };
  const capOf = x => ({ money: Math.round(fullRate(x) * R.bankHours * 60), goods: Math.round(goodsRate(x) * R.bankHours * 60) });
  const thriving = (x, t = now()) => t < x.suppliedUntil && t >= (x.quietUntil || 0);
  const levelMs = toLvl => Math.round(R.levelHours[Math.max(1, Math.min(3, toLvl)) - 1] * HOUR);
  const QUIET_MAX = Math.max(0, ...Object.values(EFFECT).map(e => Math.max(num(e.yes.quiet), num(e.no.quiet)))) * HOUR;   // the longest half-pay day
  const COUNTS = 0.1;      // a collect counts for the live-ops Colony day and Colony Week when it takes at least this share of the bank

  function realm() {
    const p = Meta.profile; if (!p) return { level: 1, regions: 1 };
    return { level: Meta.bestLevel(), regions: (p.unlocked || []).length };
  }
  // the unlock ladder (ladder.js, LADDER.md): colonies come on their own step (the second region, the town at level 3)
  function open() { const r = realm(); return r.level >= R.unlockLevel && r.regions >= R.unlockRegions && (typeof Ladder === 'undefined' || !Ladder || !Ladder.on || Ladder.ok('colonies')); }
  const MAX_SLOTS = R.slotLevels.length + R.slotExtra.length;
  function slots() { if (!open()) return 0; const r = realm(); return R.slotLevels.filter(l => r.level >= l).length + R.slotExtra.filter(e => r.level >= e.level && r.regions >= e.regions).length; }
  // what the next slot wants, in words
  function slotWhy(n) {
    if (n >= MAX_SLOTS) return `All ${MAX_SLOTS} ${W.many} founded`;
    if (n < R.slotLevels.length) return `Reach station level ${R.slotLevels[n]} for another`;
    const e = R.slotExtra[n - R.slotLevels.length], r = realm();
    return r.level < e.level ? `Reach station level ${e.level} for another` : `Open ${e.regions} sectors for another`;
  }
  function siteOpen(site, i) {
    const p = Meta.profile; if (!p) return { ok: false, why: '' };
    if (site.own || site.opens === 'region') return p.unlocked.includes(site.region) ? { ok: true } : { ok: false, why: `Open ${SECTORS[site.region].name} first` };
    const need = Math.max(R.unlockRegions, i);          // the first three sites come with colonies; each later one wants one more open region
    return p.unlocked.length >= need ? { ok: true } : { ok: false, why: `Needs ${need} sectors open` };
  }
  // v3: an area is open when its land's first site is (area 1), or when the area before it has a colony at level 2
  // the unlock ladder (ladder.js, LADDER.md): second areas come at rank 7, third areas at rank 9 (depth for the late game)
  const areaShown = k => typeof Ladder === 'undefined' || !Ladder || !Ladder.on || (k >= 2 ? Ladder.ok('area3') : Ladder.ok('area2'));
  function areaOpen(site) {
    const k = IDX[site.id] || 0, land = LAND[site.id] || site;
    if (!k) return siteOpen(land, SITES.indexOf(land));
    if (!areaShown(k)) return { ok: false, why: '', held: true };
    const prev = AREAS[land.id][k - 1], c = P(), x = c && c.list.find(y => y.site === prev.id);
    return x && x.status === 'settled' && x.lvl >= R.areaOpensAt ? { ok: true } : { ok: false, why: fill(W.moreAreas, { name: prev.name }) };
  }

  // ---------------------------------------------------------------- the clock: accrue, settle timers
  // Tribute from x.at to t: full while thriving, quietMul after; capped at the bank's size. Never backwards: up to x.at is
  // paid already (a clock that went back is met in settle(), which brings x.at back to now first).
  function accrue(x, t) {
    if (!(t > x.at)) return;
    if (x.status !== 'settled' || x.lvl < 1) { x.at = t; return; }
    const from = x.at, cap = capOf(x);
    // full pay only while supplied and past any half-pay day from a decision
    const fullFrom = Math.max(from, x.quietUntil || 0), fullTo = Math.min(t, x.suppliedUntil);
    const minFull = Math.max(0, fullTo - fullFrom) / MIN, minQuiet = (t - from) / MIN - minFull;
    const k = minFull + minQuiet * R.quietMul;
    if (x.bank < cap.money) x.bank = Math.min(cap.money, x.bank + fullRate(x) * k);
    if (x.goods < cap.goods) x.goods = Math.min(cap.goods, x.goods + goodsRate(x) * k);
    x.at = t;
  }
  function settle(t) {
    const c = P(); if (!c) return;
    for (const x of c.list) {
      // the clock went back: no timer runs longer than its whole length
      if (x.status === 'voyage' && x.arriveAt - t > R.foundMinutes * MIN + 1000) x.arriveAt = t + R.foundMinutes * MIN;
      if (x.readyAt != null && x.totalMs > 0 && x.readyAt - t > x.totalMs + 1000) x.readyAt = t + x.totalMs;
      if (x.supplyAt && x.supplyAt - t > R.supplyMinutes * MIN + 1000) x.supplyAt = t + R.supplyMinutes * MIN;
      // and what a decision taken with the clock far ahead left behind: supplies (48 h, a harvest's day on top, at most
      // twice the supply time), the half-pay day, the next decision and the next ship
      if (x.suppliedUntil - t > 2 * R.supplyHours * HOUR + 1000) x.suppliedUntil = t + 2 * R.supplyHours * HOUR;
      if ((x.quietUntil || 0) - t > QUIET_MAX + 1000) x.quietUntil = t + QUIET_MAX;
      if (x.eventAt - t > R.eventHours[1] * HOUR + 1000) x.eventAt = t + R.eventHours[1] * HOUR;
      if (x.shipAt - t > R.shipEveryMinutes * MIN + 1000) x.shipAt = t + R.shipEveryMinutes * MIN;
      if (x.at > t) x.at = t;
      if (x.status === 'voyage' && x.arriveAt <= t) {
        x.status = 'settled'; x.lvl = 0; x.up = 1; x.at = x.arriveAt;
        x.totalMs = levelMs(1); x.readyAt = x.arriveAt + x.totalMs; x.suppliedUntil = x.arriveAt + R.supplyHours * HOUR;
        x.eventAt = x.arriveAt + R.eventHours[0] * HOUR + (hash(x.site) % Math.max(1, (R.eventHours[1] - R.eventHours[0]))) * HOUR;
        Meta._dirty();
        emit('arrived', { site: x.site, at: x.arriveAt });
      }
      if (x.status !== 'settled') continue;
      // the timers that ran out, in the order they ran out (a level first on a tie), so each stretch of tribute is paid at
      // the level and the supply it really had
      for (;;) {
        const lv = x.readyAt != null && x.readyAt <= t ? x.readyAt : Infinity, sp = x.supplyAt && x.supplyAt <= t ? x.supplyAt : Infinity;
        if (lv === Infinity && sp === Infinity) break;
        if (lv <= sp) {
          accrue(x, x.readyAt);                              // the old level up to the moment the new one starts
          const was = x.lvl; x.lvl = x.up || x.lvl + 1; x.up = null; x.readyAt = null; x.totalMs = 0;
          if (x.lvl > was) c.stats.levels++;
          Meta._dirty();
          emit('level', { site: x.site, lvl: x.lvl });
          // v3: a new area of the land, once, as one line in the log (no popup) and the "new" dot on the tab
          if (was < R.areaOpensAt && x.lvl >= R.areaOpensAt) {
            const land = LAND[x.site], nx = land && AREAS[land.id][(IDX[x.site] || 0) + 1];
            if (nx && !c.list.some(y => y.site === nx.id) && areaShown((IDX[x.site] || 0) + 1)) {
              c.fresh = Math.max(c.fresh || 0, t);
              if (Sim.state) Sim.log(fill(W.newArea, { land: landName(land), area: nx.name }), 'good');
              emit('area', { site: nx.id, land: land.id });
            }
          }
        } else {
          accrue(x, x.supplyAt);
          x.suppliedUntil = Math.max(x.suppliedUntil, x.supplyAt) + R.supplyHours * HOUR; x.supplyAt = 0;
          Meta._dirty();
          emit('supplied', { site: x.site });
        }
      }
      accrue(x, t);
      if (!x.event && x.lvl >= 1 && t >= x.eventAt) {
        const n = x.events + 1;
        x.event = { kind: KINDS[(hash(`${x.site}:${n}`) + n) % KINDS.length], n, at: t };
        Meta._dirty();
        emit('event', { site: x.site, event: x.event.kind });
      }
    }
  }
  // the named ships: while the game is open, a thriving colony's ship calls at the active town now and then
  function ships(t) {
    const c = P(); if (!c || !Sim.state || typeof Sim.spawnShip !== 'function') return;
    for (const x of c.list) {
      if (x.status !== 'settled' || x.lvl < 1 || !thriving(x, t) || t < x.shipAt) continue;
      x.shipAt = t + R.shipEveryMinutes * MIN;
      try {
        const ship = Sim.spawnShip();
        if (ship) { ship.captain = `${W.vesselFrom} ${SITE[x.site].name}`; ship.colony = x.site; }
      } catch (e) { /* a town that cannot take a ship now: the next call comes on time */ }
    }
  }

  let lastTick = 0;
  function tick(t) {
    const c = P(); if (!c) return;
    if (t - lastTick < 1000 && t >= lastTick) return;
    lastTick = t;
    if (!c.told && open()) {                                // once, the moment colonies open: the game says so (ui/colonies.js)
      c.told = t; c.fresh = Math.max(c.fresh || 0, t); Meta._dirty();
      if (Sim.state) Sim.log(W.openText, 'good');
      emit('open', {});
    }
    settle(t);
    ships(t);
  }

  // ---------------------------------------------------------------- what the town pays with
  // Goods come from the active town's stock; what it lacks is bought at market price. -> { goods: [{good, qty, have}], money }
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
  function payBill(bill) { const s = Sim.state; for (const g of bill.goods) s.stock[g.good] -= g.have; }
  function spend(n, why) {
    const s = Sim.state; if (!s) return false;
    n = Math.round(n); if (n <= 0) return true;
    if (s.credits < n) return false;
    s.credits -= n; Sim.earn(-n, why); Meta._syncWallet(); return true;
  }

  // ---------------------------------------------------------------- the read model (ui/colonies.js reads only this)
  function view() {
    const c = P(), t = now(), r = realm(), n = slots();
    const list = c ? c.list : [];
    const out = { open: open(), realm: r, need: { level: R.unlockLevel, regions: R.unlockRegions }, slots: n, used: list.length, bonus: rateBonus() - 1, words: W, rules: R, colonies: [], sites: [] };
    const rates = bonusRates();
    for (const x of list) {
      const site = SITE[x.site], cap = capOf(x), up = x.lvl >= 1 && x.lvl < 3 && x.up == null ? x.lvl + 1 : null;
      out.colonies.push({
        id: x.site, site, def: SECTORS[site.region], status: x.status, lvl: x.lvl, up: x.up, good: goodOf(site),
        arriveAt: x.arriveAt, readyAt: x.readyAt, totalMs: x.status === 'voyage' ? R.foundMinutes * MIN : x.totalMs,
        bank: Math.floor(x.bank), goods: Math.floor(x.goods), cap, full: x.lvl >= 1 && x.bank >= cap.money - 0.5,
        rate: x.lvl >= 1 ? fullRate(x) * (thriving(x, t) ? 1 : R.quietMul) : 0, thriving: thriving(x, t), suppliedUntil: x.suppliedUntil, hitUntil: t < (x.quietUntil || 0) && t < x.suppliedUntil ? x.quietUntil : 0,
        supplyAt: x.supplyAt, canSupply: canSupply(x, t), supplyBill: supplyBill(x),
        next: up ? { lvl: up, cost: levelCost(site, up), ms: levelMs(up) } : null,
        skipAM: skipAM(x, t), event: x.event ? Object.assign({ kind: x.event.kind }, (D.events || {})[x.event.kind] || {}) : null,
        held: HELD[x.site] != null, won: !!x.won, store: x.status === 'settled' && x.lvl >= 3 ? R.storePerTop : 0,
        land: LAND[x.site].id, landName: landName(LAND[x.site]), idx: IDX[x.site] || 0, spec: specOf(site), makesGoods: makesGoods(site), perk: perkOf(x),
        bonusPer: rates.get(x.site) || (IDX[x.site] ? R.bonusPerLevelMore : R.bonusPerLevel),   // what each level adds at home now
      });
    }
    const have = new Set(list.map(x => x.site)), bill = goodsBill(R.foundGoods), memo = new Map();
    out.slotWhy = list.length >= n ? slotWhy(list.length) : '';
    const siteView = (site, chk) => memo.get(site.id) || memo.set(site.id, { id: site.id, site, def: SECTORS[site.region], good: goodOf(site), open: chk.ok, why: chk.why, cost: foundCost(site), bill, settlers: R.settlers, ms: R.foundMinutes * MIN, can: canFound(site.id),
      held: HELD[site.id] != null, take: HELD[site.id] != null ? canTake(site.id) : null, garrison: HELD[site.id] != null ? garrisonInfo(site.id) : null,
      land: (LAND[site.id] || site).id, idx: IDX[site.id] || 0, spec: specOf(site), makesGoods: makesGoods(site) }).get(site.id);
    // v1's list: every land's first site not yet founded, then (v3) the open areas 2 and 3
    SITES.forEach((site, i) => { if (!have.has(site.id)) out.sites.push(siteView(site, siteOpen(site, i))); });
    for (const a of ALL) if (IDX[a.id] && !have.has(a.id)) { const chk = areaOpen(a); if (chk.ok) out.sites.push(siteView(a, chk)); }
    // v3: the lands for the map. A land shows once the player can act on it (its first site open) or holds a colony
    // there; an area shows once it is open or founded. What is still hidden is only counted.
    out.lands = []; out.hidden = 0;
    SITES.forEach((land, i) => {
      const areas = [], mine = AREAS[land.id].filter(a => have.has(a.id));
      let hidden = 0;
      for (const a of AREAS[land.id]) {
        const col = have.has(a.id) ? out.colonies.find(y => y.id === a.id) : null;
        if (col) { areas.push({ id: a.id, site: a, idx: IDX[a.id], spec: specOf(a), colony: col }); continue; }
        const chk = IDX[a.id] ? areaOpen(a) : siteOpen(a, i);
        if (chk.ok) areas.push(Object.assign({}, siteView(a, chk), { colony: null })); else hidden++;
      }
      const visible = mine.length > 0 || (areas.length > 0);
      if (!visible) { out.hidden++; return; }
      const cols = areas.filter(a => a.colony).map(a => a.colony);
      out.lands.push({ id: land.id, site: land, name: landName(land), region: land.region, def: SECTORS[land.region], map: mapAt(land.map), index: i,
        areas, hidden, total: AREAS[land.id].length, colonies: cols.length, attention: cols.filter(wants).length });
    });
    out.isNew = isNew();
    return out;
  }
  // what a colony gives the home towns beyond tribute: research (build time) or a haven (homes)
  function perkOf(x) {
    const k = specOf(SITE[x.site]), lv = x.status === 'settled' ? x.lvl : 0;
    if (k === 'research') return { kind: k, build: R.researchPerLevel * lv, next: R.researchPerLevel };
    if (k === 'haven') return { kind: k, homes: R.havenPerLevel * lv, next: R.havenPerLevel };
    return { kind: k };
  }
  // what the site card says of a garrison: its level and trophies (the fort is made once per trophies and town level)
  const gCache = new Map();
  function garrisonInfo(id) {
    const Bt = B(); if (!Bt) return null;
    let key = ''; try { key = `${id}|${Math.floor(num(Bt.trophies))}|${Bt.townLevel()}`; } catch (e) { return null; }
    if (!gCache.has(key)) { const g = garrison(id); gCache.set(key, g ? { level: g.level, trophies: g.trophies, league: BattleCore.league(g.trophies).name } : null); if (gCache.size > 32) gCache.delete(gCache.keys().next().value); }
    return gCache.get(key);
  }
  const skipAM = (x, t) => {
    const end = x.status === 'voyage' ? x.arriveAt : x.readyAt != null ? x.readyAt : null;
    return end == null || end <= t ? 0 : Meta.skipCost(end - t);   // a timer that has run out costs nothing: settle() finishes it
  };
  const canSupply = (x, t) => x.status === 'settled' && !x.supplyAt && x.suppliedUntil - t < R.supplyHours * HOUR / 2;
  const supplyBill = x => { const b = goodsBill(R.supplyGoods); b.money += Math.round(voyageCost(regionDef(x)) * R.supplyCost); return b; };

  // ---------------------------------------------------------------- actions (each returns { ok, why })
  // what founding and taking a site both need: the site open, a colony slot, a voyage slot and the settlers
  function canSettle(id) {
    const site = SITE[id], c = P(), s = Sim.state;
    if (!site || !c || !s) return { ok: false, why: 'Unknown site' };
    if (!open()) return { ok: false, why: W.lockedText };
    if (c.list.some(x => x.site === id)) return { ok: false, why: 'Already founded' };
    const chk = areaOpen(site); if (!chk.ok) return chk;
    if (c.list.length >= slots()) return { ok: false, why: slotWhy(c.list.length) };
    const T = Sim.totals(), free = (typeof Meta.expeditionSlots === 'function' ? Meta.expeditionSlots(T) : 1) - Meta._openExpeditions().length - busySlots();
    if (free <= 0) return { ok: false, why: 'No free expedition slot' };
    if ((s.residents || 0) < R.settlers) return { ok: false, why: `Needs ${R.settlers} residents here` };
    return { ok: true };
  }
  function canFound(id) {
    const chk = canSettle(id); if (!chk.ok) return chk;
    const site = SITE[id], s = Sim.state;
    if (HELD[id] != null) return { ok: false, why: W.held, held: true };
    const bill = goodsBill(R.foundGoods), total = foundCost(site) + bill.money;
    if (s.credits < total) return { ok: false, why: `Needs ${Fmt0(total)} credits` };
    return { ok: true, cost: total, bill };
  }
  const Fmt0 = n => (typeof Fmt !== 'undefined' && Fmt.n ? Fmt.n(n) : String(Math.round(n)));

  function found(id) {
    const chk = canFound(id); if (!chk.ok) return chk;
    if (!spend(chk.cost, 'colonies')) return { ok: false, why: 'Not enough credits' };
    payBill(chk.bill);
    settleAt(id);
    return { ok: true, cost: chk.cost };
  }
  // the settlers leave for a site (founded for money, or won from its garrison)
  function settleAt(id, won) {
    const c = P(), s = Sim.state, t = now(), site = SITE[id];
    s.residents = Math.max(0, (s.residents || 0) - R.settlers);
    c.list.push(Object.assign({ site: id, region: site.region, status: 'voyage', foundedAt: t, arriveAt: t + R.foundMinutes * MIN, lvl: 0, up: null, readyAt: null, totalMs: 0,
      bank: 0, goods: 0, at: t, suppliedUntil: t, supplyAt: 0, shipAt: t + R.shipEveryMinutes * MIN, eventAt: t + 48 * HOUR, event: null, events: 0 }, won ? { won: t } : {}));
    c.stats.founded++;
    if (won) c.stats.taken++;
    Sim.log(`${W.voyage}: ${R.settlers} ${W.settlers} leave for ${site.name}.`, '');
    Meta._dirty(); emit('founded', { site: id, won: !!won }); Sim.emit('change'); Meta.save();
  }

  // ---------------------------------------------------------------- the winning sites: a garrison to beat (Colonies v2)
  // The garrison is a practice fort (BattleCore.generateFort, BATTLES.md section 22) made for this world, a little above
  // the player's trophies, and the same fort until it is beaten (its seed is the site and the player). Beating it
  // (a star or more) claims the site: the settlers leave as for a founding, with no money and no goods to pay. The fight
  // is the game's own: no trophies, no spoils and no league move, and the units sent in are spent as in any battle.
  // claim() believes no result it is told: it replays the commands with the battle core and counts only that.
  const B = () => (typeof Battle !== 'undefined' && Battle && Battle.on === true && typeof BattleCore !== 'undefined' ? Battle : null);
  const gameId = () => (typeof GAME_INFO !== 'undefined' && GAME_INFO && GAME_INFO.id) || 'game';
  function garrison(id) {
    const k = HELD[id], Bt = B(); if (k == null || !Bt) return null;
    const p = Meta.profile, mine = Math.max(0, Math.floor(num(Bt.trophies)));
    const trophies = Math.max(R.garrisonMin[Math.min(k, R.garrisonMin.length - 1)], mine + R.garrisonOver[Math.min(k, R.garrisonOver.length - 1)]);
    const seed = hash(`garrison:${id}:${(p && p.playerId) || ''}`) || 1;
    let base = null; try { base = BattleCore.normalizeBase(BattleCore.generateFort({ world: gameId(), trophies, seed })); } catch (e) { return null; }
    let townLevel = 1, extraSpace = 0; try { townLevel = Bt.townLevel(); extraSpace = typeof Bt.fortSpace === 'function' ? Bt.fortSpace() : 0; } catch (e) { /* the defaults */ }
    return { site: id, base, seed, trophies, level: base.level, townLevel, extraSpace, name: SITE[id].name };
  }
  function canTake(id) {
    if (HELD[id] == null) return { ok: false, why: 'Not held' };
    const chk = canSettle(id); if (!chk.ok) return chk;
    const Bt = B(); if (!Bt) return { ok: false, why: W.battlesFirst };
    try { if (typeof Bt.unlocked === 'function' && !Bt.unlocked()) return { ok: false, why: W.battlesFirst }; } catch (e) { return { ok: false, why: W.battlesFirst }; }
    if (Bt.fighting) return { ok: false, why: 'A battle is on' };
    return { ok: true };
  }
  // proof: { army, commands } as the fight took them. -> { ok, stars, pct, won }
  function claim(id, proof) {
    const chk = canTake(id); if (!chk.ok) return chk;
    const g = garrison(id); if (!g || !isObj(proof)) return { ok: false, why: 'No garrison' };
    let res = null;
    try { res = BattleCore.replay({ base: g.base, army: proof.army, seed: g.seed, commands: Array.isArray(proof.commands) ? proof.commands : [], townLevel: g.townLevel, extraSpace: g.extraSpace }); } catch (e) { res = null; }
    if (!res) return { ok: false, why: 'The battle could not be counted' };
    const c = P(); c.stats.attacks++;
    if (!(res.stars >= 1)) { Meta._dirty(); emit('garrison', { site: id, won: false }); return { ok: true, won: false, stars: res.stars, pct: res.pct }; }
    settleAt(id, true);
    emit('garrison', { site: id, won: true });
    return { ok: true, won: true, stars: res.stars, pct: res.pct };
  }
  // the fight itself, through battle.js (ui: the Colonies tab's button)
  function attack(id, again) {
    const chk = canTake(id); if (!chk.ok) return Promise.resolve(chk);
    const g = garrison(id), Bt = B(); if (!g || typeof Bt.fightLocal !== 'function') return Promise.resolve({ ok: false, why: W.battlesFirst });
    const site = SITE[id];
    return Bt.fightLocal({ base: g.base, seed: g.seed, opponent: { name: g.name, trophies: g.trophies, league: BattleCore.league(g.trophies).name, practice: true },
      again, againLabel: W.title,
      onResult(r) { const out = claim(id, { army: r.army, commands: r.commands }); return { note: out.won ? fill(W.taken, { name: site.name }) : fill(W.kept, { name: site.name }) }; } });
  }
  // each colony at level 3 adds to the storage of the home towns (sim.js totals)
  function storageMul() { const c = P(); if (!c) return 1; let n = 0; for (const x of c.list) if (x.status === 'settled' && x.lvl >= 3) n++; return 1 + R.storePerTop * Math.min(n, R.storeMax); }
  // v3: research colonies shorten build and upgrade times at home (meta.js buildMul), havens add homes (sim.js totals)
  const specLevels = k => { const c = P(); let lv = 0; if (c) for (const x of c.list) if (x.status === 'settled' && x.lvl >= 1 && specOf(SITE[x.site]) === k) lv += x.lvl; return lv; };
  function buildMul() { return 1 - Math.min(R.researchMax, R.researchPerLevel * specLevels('research')); }
  function homesMul() { return 1 + Math.min(R.havenMax, R.havenPerLevel * specLevels('haven')); }
  // the "new" dot on the Colonies tab: something new since the tab was last open
  // (a save already grown when 1221 arrived sees it in its turn, after the Resort and leagues: Meta.newsTurn, 1221 review)
  const newsTurn = () => { try { return typeof Meta.newsTurn !== 'function' || Meta.newsTurn('colonies'); } catch (e) { return true; } };
  function isNew() { const c = P(); return !!c && open() && (c.fresh || 0) > (c.seen || 0) && newsTurn(); }
  function markSeen() { const c = P(); if (!c || !isNew()) return; c.seen = now(); Meta._dirty(); }

  function collect(id) {
    const c = P(), x = c && c.list.find(y => y.site === id); if (!x || !Sim.state) return { ok: false, why: 'Nothing to collect' };
    accrue(x, now());
    const money = Math.floor(x.bank), qty = Math.floor(x.goods), good = goodOf(SITE[id]), cap = capOf(x);
    if (money < 1 && qty < 1) return { ok: false, why: 'The bank is empty' };
    x.bank -= money; x.goods -= qty;
    let brokered = 0;
    if (qty > 0) brokered = Meta._stow([{ good, qty }]);
    if (money > 0) { Sim.state.credits += money; Sim.earn(money, 'colonies'); }
    Meta._syncWallet();
    c.stats.collected += money; c.stats.goods += qty;
    // collects: the live-ops Colony day and Colony Week count a tribute taken, but only one worth taking (a tenth of the bank)
    if (money >= cap.money * COUNTS) c.stats.collects = (c.stats.collects | 0) + 1;
    Meta._dirty(); emit('collected', { site: id, money, qty, good }); Sim.emit('change');
    return { ok: true, money, qty, good, brokered };
  }
  function collectAll() {
    const c = P(); if (!c) return { ok: false, money: 0, qty: 0 };
    let money = 0, qty = 0;
    for (const x of c.list) { const r = collect(x.site); if (r.ok) { money += r.money; qty += r.qty; } }
    return { ok: money > 0 || qty > 0, money, qty };
  }

  function upgrade(id) {
    const c = P(), x = c && c.list.find(y => y.site === id), s = Sim.state;
    if (!x || !s) return { ok: false, why: 'Unknown colony' };
    if (x.status !== 'settled' || x.lvl < 1) return { ok: false, why: 'Still settling' };
    if (x.up != null) return { ok: false, why: 'Already growing' };
    if (x.lvl >= 3) return { ok: false, why: 'Already at level 3' };
    const to = x.lvl + 1, cost = levelCost(SITE[id], to);
    if (s.credits < cost) return { ok: false, why: `Needs ${Fmt0(cost)} credits` };
    accrue(x, now());
    spend(cost, 'colonies');
    const t = now(); x.up = to; x.totalMs = levelMs(to); x.readyAt = t + x.totalMs;
    Meta._dirty(); emit('growing', { site: id, lvl: to }); Sim.emit('change'); Meta.save();
    return { ok: true, cost, ms: x.totalMs };
  }

  function skip(id) {
    const c = P(), x = c && c.list.find(y => y.site === id); if (!x) return { ok: false, why: 'Unknown colony' };
    const t = now();
    lastTick = 0; settle(t);                               // a timer that has run out finishes here, for nothing
    const cost = skipAM(x, t);
    if (!cost) { Sim.emit('change'); return { ok: false, why: 'Nothing to skip' }; }
    if (!Meta.spendAM(cost, 'skip colony')) return { ok: false, cost, why: 'Not enough Antimatter' };
    Meta.profile.stats.skips++;
    if (x.status === 'voyage') x.arriveAt = t; else x.readyAt = t;
    lastTick = 0; settle(t);
    Sim.emit('change'); Meta.save();
    return { ok: true, cost };
  }

  function supply(id) {
    const c = P(), x = c && c.list.find(y => y.site === id), s = Sim.state, t = now();
    if (!x || !s) return { ok: false, why: 'Unknown colony' };
    if (x.supplyAt) return { ok: false, why: W.supplyVoyage };
    if (!canSupply(x, t)) return { ok: false, why: `${W.thriving} for now` };
    const bill = supplyBill(x);
    if (s.credits < bill.money) return { ok: false, why: `Needs ${Fmt0(bill.money)} credits` };
    spend(bill.money, 'colonies'); payBill(bill);
    accrue(x, t);
    x.supplyAt = t + R.supplyMinutes * MIN;
    c.stats.supplied++;
    Meta._dirty(); emit('supply', { site: id }); Sim.emit('change'); Meta.save();
    return { ok: true, cost: bill.money, at: x.supplyAt };
  }

  // a decision: yes or no. Nothing here takes the colony away.
  function decide(id, yes) {
    const c = P(), x = c && c.list.find(y => y.site === id), s = Sim.state, t = now();
    if (!x || !x.event || !s) return { ok: false, why: 'Nothing to decide' };
    const E = EFFECT[x.event.kind][yes ? 'yes' : 'no'], full = fullRate(x), out = { ok: true, kind: x.event.kind, yes: !!yes, money: 0, qty: 0, paid: 0 };
    accrue(x, t);
    if (E.pay) { const cost = Math.round(full * E.pay); if (s.credits < cost) return { ok: false, why: `Needs ${Fmt0(cost)} credits` }; spend(cost, 'colonies'); out.paid = cost; }
    if (E.goods) { const bill = goodsBill({ grain: E.goods }); if (s.credits < bill.money) return { ok: false, why: `Needs ${Fmt0(bill.money)} credits` }; spend(bill.money, 'colonies'); payBill(bill); out.paid += bill.money; }
    if (E.bank) x.bank += Math.round(full * E.bank);
    if (E.thrive) x.suppliedUntil = Math.max(x.suppliedUntil, t) + E.thrive * HOUR;
    if (E.quiet) x.quietUntil = Math.max(x.quietUntil || 0, t + E.quiet * HOUR);
    if (E.money) { out.money = Math.round(full * E.money); s.credits += out.money; Sim.earn(out.money, 'colonies'); }
    if (E.good) { out.qty = E.good; Meta._stow([{ good: goodOf(SITE[id]), qty: E.good }]); }
    Meta._syncWallet();
    x.events++; x.event = null;
    x.eventAt = t + (R.eventHours[0] + (hash(`${x.site}#${x.events}`) % Math.max(1, R.eventHours[1] - R.eventHours[0]))) * HOUR;
    c.stats.decisions++;
    Meta._dirty(); emit('decided', { site: id, yes: !!yes }); Sim.emit('change'); Meta.save();
    return out;
  }

  // ---------------------------------------------------------------- hooks the rest of the game calls
  // 1221 review: v1's three colonies gave at most 18%; six at the full 2% a level would give 36%, too steep a late-game jump.
  // Now a land's first area pays 2% a level for the best bonusFull (3) such colonies, and every other colony (areas 2 and
  // 3, a fourth first-area one) 1% a level: at most 3 x 3 x 2% + 3 x 3 x 1% = 27%.
  function bonusRates() {
    const c = P(), out = new Map(); if (!c) return out;
    const settled = c.list.filter(x => x.status === 'settled');
    const firsts = settled.filter(x => !IDX[x.site]).sort((a, b) => (b.lvl - a.lvl) || (num(a.foundedAt) - num(b.foundedAt)));
    for (const x of settled) out.set(x.site, R.bonusPerLevelMore);
    firsts.slice(0, R.bonusFull).forEach(x => out.set(x.site, R.bonusPerLevel));
    return out;
  }
  function rateBonus() {
    const c = P(); if (!c) return 1;
    const per = bonusRates(); let b = 0;
    for (const x of c.list) if (x.status === 'settled') b += (per.get(x.site) || 0) * x.lvl;
    return 1 + b;
  }
  function busySlots() { const c = P(); return c ? c.list.filter(x => x.status === 'voyage').length : 0; }
  // notify.js: the colonies' timers in the push list, under kinds the push Worker already knows (no Worker change)
  function timers() {
    const c = P(); if (!c) return [];
    const out = [], t = now();
    for (const x of c.list) {
      const name = SITE[x.site].name;
      if (x.status === 'voyage') { out.push({ id: `colony:${x.site}:voyage`, kind: 'expedition', title: fill(W.landed, { name }), dueAt: x.arriveAt }); continue; }
      if (x.readyAt != null) out.push({ id: `colony:${x.site}:level`, kind: 'upgrade', title: fill(W.levelDone, { name, n: x.up || x.lvl + 1 }), dueAt: x.readyAt });
      if (x.supplyAt) out.push({ id: `colony:${x.site}:supply`, kind: 'expedition', title: fill(W.supplyDue, { name }), dueAt: Math.max(x.suppliedUntil, x.supplyAt) + R.supplyHours * HOUR });
      else if (x.suppliedUntil > t) out.push({ id: `colony:${x.site}:supply`, kind: 'expedition', title: fill(W.supplyDue, { name }), dueAt: x.suppliedUntil });
      if (x.lvl >= 1) {
        const cap = capOf(x), left = cap.money - x.bank, rate = fullRate(x) * (thriving(x, t) ? 1 : R.quietMul);
        if (left > 0 && rate > 0) out.push({ id: `colony:${x.site}:bank`, kind: 'expedition', title: fill(W.bankFull, { name }), dueAt: t + Math.ceil(left / rate) * MIN });
      }
    }
    return out;
  }
  // how many colonies want a tap: a full bank, a decision, supplies due, a level ready to start
  function wants(x, t = now()) {
    x = x.site && typeof x.site === 'object' ? P().list.find(y => y.site === x.id) : x;
    if (!x || x.status !== 'settled') return false;
    const cap = capOf(x);
    return !!(x.event || (x.lvl >= 1 && x.bank >= cap.money * 0.5) || canSupply(x, t) && !thriving(x, t));
  }
  function badge() {
    const c = P(); if (!c) return 0;
    const t = now(); let n = 0;
    for (const x of c.list) if (wants(x, t)) n++;
    return n;
  }
  function site(id) { return SITE[id] || null; }
  function land(id) { return LAND[id] || null; }

  Sim.on('colony', () => Meta._dirty());
  // for the live-ops calendar (liveops.js, release 1215): open, how many colonies, and its three lifetime counters
  const count = () => { const c = P(); return c ? c.list.length : 0; };
  const liveStats = () => { const c = P(), st = (c && c.stats) || {}; return { founded: st.founded | 0, supplied: st.supplied | 0, collects: st.collects | 0 }; };
  return { on: true, rules: R, words: W, sites: SITES, unlocked: open, count, liveStats, fixup, tick, settle, view, open, slots, canFound, found, collect, collectAll, upgrade, skip, supply, decide, rateBonus, busySlots, timers, badge, site, goodOf,
    // v2 (realms-1218): the winning sites and the storehouse
    held: id => HELD[id] != null, garrison, canTake, claim, attack, storageMul,
    // v3 (colonies-v3): lands and areas, specialties, the "new" dot
    areas: ALL, land, landName, areasOf: id => (AREAS[id] || []).slice(), specOf, areaOpen, buildMul, homesMul, isNew, markSeen, maxSlots: MAX_SLOTS };
})();
