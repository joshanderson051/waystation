// ============================================================
// BUILD THE AGES — tourism.js: the Resort (Port Solace) and the leisure quarters of the seven worlds (RESORT.md). The
// same file runs in the seven worlds and, copied by hand, in Port Solace.
//
// The owner asked for "a resort off of the existing space station for tourism". It opens at town level 4 (colonies and
// battles open at 3; one new system a level). Five attractions, each built and levelled 1 to 3 like a building (money
// and goods, a timer skippable with Antimatter, one build at a time). Liners bring guests every 30 minutes; their fees
// go into a tourism bank that holds 8 hours, collected by a tap. A 1 to 5 star rating comes from how many different
// attractions stand, their levels and the town's happiness (Sim.amenity's quality of life); more stars, more guests.
// A short guest review comes with each liner (fixed text, picked from the liner's number, never Math.random). Every
// weekend (Friday to Sunday, UTC, the calendar liveops.js uses) is Tourist season: half as many guests again.
//
// Fees follow the town: a guest pays a share of the town's bank income (Sim.totals().rate times Meta._rateBonus without
// the colonies' part, the largest seen, so a move to a young region never cuts them), about 12% of it at 3 stars and 20% at 5. The fees are
// never part of that rate, so tourism does not compound. The map shows the resort (engine/resort.js reads wing()).
//
// The world's wording and its five attractions live in TOURISM (data2.js). A world without TOURISM runs exactly as
// before: Tourism.on is false and every hook is a no-op. Time: Meta.now(), as build timers use, so liners keep coming
// while the game is closed. No Math.random here: a seeded test run must not change course because this file exists.
//
// Specialties (SPECIALTY.md, 1223): the resort is the specialty of the eighth sector (TOURISM.rules.home, 'aurelia'). A town
// founded now builds it only there, once it owns that sector (and the ladder has shown it); a save that already had today's
// resort (built, told, or at level 4 under 1221's rules) keeps it beside the station, earning as before, until it owns that
// sector and moves it (move(): free, instant, everything kept). Up to five venues; an attraction marked heritage (a resort
// built before the venues were named) stands and earns for whoever built it and is not offered to anyone else. A venue
// with needLevel opens at that level of the home sector's station (an attraction already built is never locked again; a
// resort still beside the station keeps 1221's rule and builds it without the wait);
// one marked double counts twice toward the levels the stars ask for.
//
// Exports (global): Tourism
// ============================================================
'use strict';

const Tourism = (() => {
  const D = typeof TOURISM !== 'undefined' && TOURISM && Array.isArray(TOURISM.attractions) && TOURISM.attractions.length ? TOURISM : null;
  const off = { on: false, fixup() { }, tick() { }, timers() { return []; }, badge() { return 0; }, unlocked() { return false; }, wing() { return null; }, tell() { return false; }, canMove() { return false; }, askMove() { return false; }, home() { return ''; } };
  if (!D) return off;

  const MIN = 60e3, HOUR = 3600e3, DAY = 86400e3;
  // The rules, the same in every game unless a world's TOURISM.rules says otherwise.
  const R = Object.assign({
    unlockLevel: 4,              // the best town level reached (colonies and battles open at 3)
    linerMinutes: 30,            // a liner calls this often
    bankHours: 8,                // the tourism bank holds this many hours of fees
    buildMinutes: [30, 240, 720],// level 1, 2 and 3 of an attraction
    costMul: 3,                  // level 1 costs this many times the building it looks like (its `like`)
    levelCostMul: [2, 5],        // level 2 and 3: this many times the level 1 cost (as buildings)
    goodsMul: [1, 2, 4],         // its goods at level 1, 2 and 3
    shares: [0, 0.06, 0.12, 0.2, 0.28, 0.35],   // fees as a share of the town's bank income, by stars (1223: up from 3/7/12/16/20%)
    guests: [0, 8, 14, 20, 26, 32],             // guests a liner brings, by stars
    seasonMul: 1.5,              // Tourist season: guests and fees
    seasonDays: [4, 5, 6],       // Friday, Saturday and Sunday (Monday 0, UTC)
    minRef: 60,                  // the least town income (money a minute) fees are reckoned from
    // a star for each step met, in order: different attractions, their levels together, happiness (0 to 1)
    stars: [{ n: 1, lv: 1, happy: 0 }, { n: 2, lv: 2, happy: 0 }, { n: 3, lv: 4, happy: 0.4 }, { n: 4, lv: 8, happy: 0.55 }, { n: 5, lv: 13, happy: 0.7 }],
    reviews: 6,                  // the reviews the panel keeps
    home: 'aurelia',             // the sector the resort belongs to (1223); a game without that sector keeps it beside the station
  }, D.rules || {});
  if (typeof SECTORS === 'undefined' || !SECTORS || !SECTORS[R.home]) R.home = '';
  const W = Object.assign({
    title: 'Resort', place: 'resort', guests: 'guests', guest: 'guest', liner: 'Liner', liners: 'liners',
    bank: 'Guest fees', season: 'Tourist season', seasonText: 'Every weekend: half as many guests again.',
    openTitle: 'The Resort is open', openText: 'Build attractions on the new wing. Liners bring guests, and guests pay.',
    levelLine: 'The Resort opens: tap the new wing.',
    arrived: '{liner} arrived: {n} {guests}', bankFull: 'The Resort: guest fees are full', built: '{name} is ready',
    empty: 'Build an attraction and liners start to come.',
    moveTitle: 'Move the {title} to {place}', moveText: 'Free and instant. Every attraction, level, star, review and the fees in the bank come with it.',
    moveYes: 'Move it', buildThere: 'Built only at {place}', heritage: 'Heritage',
  }, D.words || {});
  // the venues (at most five) and the heritage attractions (at most two) a resort built before the venues were named keeps
  const isAttr = a => a && typeof a.id === 'string' && typeof a.name === 'string';
  const ATTR = D.attractions.filter(a => isAttr(a) && !a.heritage).slice(0, 5).concat(D.attractions.filter(a => isAttr(a) && a.heritage).slice(0, 2))
    .map(a => (a.id === 'casino' && typeof W.casino === 'string' && W.casino ? Object.assign({}, a, { name: W.casino }) : a))
    .map(a => { const id = 'spec_' + a.id, g = typeof ARTPACK !== 'undefined' && ARTPACK && ARTPACK.groups && ARTPACK.groups.modules; return !a.heritage && g && Array.isArray(g.ids) && g.ids.includes(id) ? Object.assign({}, a, { like: a.like || a.art, art: id }) : a; });   // a venue's own photograph; `like` keeps its price   // the casino's sign is one word in data (words.casino)
  const BY = {}; for (const a of ATTR) BY[a.id] = a;
  const REVIEWS = (Array.isArray(D.reviews) ? D.reviews : []).filter(r => r && typeof r.text === 'string');

  const now = () => Meta.now();
  const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
  const num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  const fill = (t, o) => String(t || '').replace(/\{(\w+)\}/g, (m, k) => (o[k] != null ? o[k] : m));
  const hash = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
  const emit = (kind, data) => Sim.emit('tourism', Object.assign({ kind }, data || {}));
  const P = () => (Meta.profile && Meta.profile.tourism) || null;
  const Fmt0 = n => (typeof Fmt !== 'undefined' && Fmt.n ? Fmt.n(n) : String(Math.round(n)));

  // ---------------------------------------------------------------- the save (profile.tourism), defaults only
  const fresh = () => ({ v: 1, told: 0, seen: 0, list: {}, bank: 0, at: 0, nextAt: 0, liners: 0, ref: 0, happy: 0, reviews: [], stats: { built: 0, levels: 0, liners: 0, guests: 0, collected: 0, collects: 0 } });
  const bestOf = p => { let L = 1; if (p && isObj(p.sectors)) for (const id in p.sectors) L = Math.max(L, num(p.sectors[id] && p.sectors[id].level, 1)); return L; };
  // the mirror (1223 review): every venue also stands under keep, the same object, so a stale 1221 tab (whose fixup deletes
  // venues it does not know and leaves keep alone) or a rollback never destroys one: the next load here takes it back
  function mirror(T) { if (T && isObj(T.list) && isObj(T.keep)) for (const id in T.list) T.keep[id] = T.list[id]; }
  // Called from Meta._fixup on every load, import and cloud pull. A save from before the resort gets the defaults; what is
  // there is cleaned so nothing below doubts it. Nothing else in the profile changes.
  function fixup(p, t) {
    t = t || Date.now();
    const F = fresh(), T = isObj(p.tourism) ? p.tourism : (p.tourism = F);
    if (T.v !== 1) T.v = 1;
    for (const k of ['told', 'seen', 'bank', 'at', 'nextAt', 'ref']) T[k] = Math.max(0, num(T[k]));
    T.liners = Math.max(0, Math.floor(num(T.liners)));
    T.happy = Math.max(0, Math.min(1, num(T.happy)));
    if (!isObj(T.stats)) T.stats = F.stats;
    for (const k in F.stats) T.stats[k] = Math.max(0, Math.floor(num(T.stats[k])));
    if (!isObj(T.list)) T.list = {};
    // T.keep: venues this copy of the game does not know (a newer release's, or a save from one), kept exactly as they were
    // and never counted here, so an older tab or a rollback never destroys them; a copy that knows one takes it back
    // (1223: and every venue this copy knows is mirrored there, mirror() below, for the 1221 tabs that know no keep)
    if (!isObj(T.keep)) T.keep = {};
    for (const id of Object.keys(T.keep)) {
      const x = T.keep[id];
      if (!isObj(x)) { delete T.keep[id]; continue; }
      if (BY[id]) { if (!isObj(T.list[id])) T.list[id] = x; delete T.keep[id]; }
    }
    for (const id of Object.keys(T.list)) {
      const x = T.list[id];
      if (!isObj(x)) { delete T.list[id]; continue; }
      if (!BY[id]) { T.keep[id] = x; delete T.list[id]; continue; }
      x.lvl = Math.max(0, Math.min(3, Math.floor(num(x.lvl))));
      x.up = x.up == null ? null : Math.max(1, Math.min(3, Math.floor(num(x.up, x.lvl + 1))));
      if (x.up != null && x.up <= x.lvl) x.up = null;
      x.readyAt = x.up == null ? null : num(x.readyAt, t);
      x.totalMs = x.up == null ? 0 : Math.max(0, num(x.totalMs));
      if (x.lvl === 0 && x.up == null) { delete T.list[id]; delete T.keep[id]; }   // a build that lost its timer and never stood: nothing was there
    }
    if (!Array.isArray(T.reviews)) T.reviews = [];
    T.reviews = T.reviews.filter(r => isObj(r) && Number.isInteger(r.i) && r.i >= 0 && r.i < REVIEWS.length).slice(0, R.reviews)
      .map(r => ({ i: r.i, at: Math.max(0, num(r.at)), stars: Math.max(1, Math.min(5, Math.floor(num(r.stars, 1)))), n: Math.max(0, Math.floor(num(r.n))) }));
    if (T.bank > 0 && T.ref <= 0) T.bank = 0;
    // where the resort stands (1223): 'station' (beside the station, in every sector: today's resort, kept where it is) or the
    // home sector. Decided once: a save with any resort evidence (built, told, or level 4 under 1221's rules) keeps it beside
    // the station until it moves; every other town builds it in the home sector.
    if (T.home !== 'station' && T.home !== R.home) T.home = !R.home || Object.keys(T.list).length > 0 || T.told > 0 || bestOf(p) >= R.unlockLevel ? 'station' : R.home;
    // decided with what stands: attractions standing (built by a 1221 or 1222 tab beside the station) while the town does
    // not own the home sector keep the resort beside the station, where they were built and earn
    const standing = Object.keys(T.list).some(id => T.list[id].lvl >= 1 || T.list[id].up != null);
    if (R.home && T.home === R.home && standing && !(Array.isArray(p.unlocked) && p.unlocked.includes(R.home))) T.home = 'station';
    for (const k of ['moved', 'asked']) T[k] = Math.max(0, num(T[k]));
    mirror(T);
  }

  // ---------------------------------------------------------------- reading the rules
  // the unlock ladder (ladder.js, LADDER.md): the resort comes on its own step (the eighth sector), one new system a session
  // a resort beside the station (today's) opens at level 4; one in the home sector once the town owns that sector
  const ladderOk = () => typeof Ladder === 'undefined' || !Ladder || !Ladder.on || Ladder.ok('resort');
  const owns = id => { const p = Meta.profile; return !!p && Array.isArray(p.unlocked) && p.unlocked.includes(id); };
  const homeOf = () => { const T = P(); return T && T.home === R.home && R.home ? R.home : 'station'; };
  function open() { const p = Meta.profile; if (!p) return false; const h = homeOf(); return (h === 'station' ? Meta.bestLevel() >= R.unlockLevel : owns(h)) && ladderOk(); }
  // the player is where the resort is: anywhere for one beside the station, in the home sector otherwise
  const here = () => { const h = homeOf(); return h === 'station' || !!(Sim.state && Sim.state.sector === h); };
  const placeName = () => { const h = homeOf(), d = h !== 'station' ? SECTORS[h] : (R.home ? SECTORS[R.home] : null); return d ? d.name : ''; };
  // the station level a venue's needLevel is measured at: the home sector's (the best level for a resort beside the station)
  const homeLevel = () => { const p = Meta.profile, h = homeOf(); if (!p) return 1; return h === 'station' ? Meta.bestLevel() : num(p.sectors && p.sectors[h] && p.sectors[h].level, 1); };
  // the move to the home sector: offered to a resort beside the station once the town owns that sector
  function canMove() { const T = P(); return !!T && !!R.home && T.home === 'station' && owns(R.home) && open(); }
  const levelOf = id => { const T = P(), x = T && T.list[id]; return x ? x.lvl : 0; };
  const costBase = a => { const like = typeof MODULES !== 'undefined' && MODULES[a.like || a.art]; return num(a.cost, like ? like.cost * R.costMul : 3000); };
  const costOf = (a, toLvl) => Math.round(costBase(a) * (toLvl <= 1 ? 1 : R.levelCostMul[Math.min(1, toLvl - 2)]) / 50) * 50;
  const goodsOf = (a, toLvl) => { const out = {}, g = isObj(a.goods) ? a.goods : { alloy: 20 }, k = R.goodsMul[Math.max(1, Math.min(3, toLvl)) - 1]; for (const id in g) out[id] = Math.round(num(g[id]) * k); return out; };
  const buildMs = toLvl => Math.round(R.buildMinutes[Math.max(1, Math.min(3, toLvl)) - 1] * MIN);
  const weekday = t => (new Date(Math.floor(t / DAY) * DAY).getUTCDay() + 6) % 7;   // Monday 0 ... Sunday 6 (UTC, as liveops.js)
  const season = (t = now()) => R.seasonDays.includes(weekday(t));
  // the next moment the season starts or ends
  function seasonEdge(t = now()) { const on = season(t); let d = Math.floor(t / DAY) * DAY + DAY; for (let i = 0; i < 8 && season(d) === on; i++) d += DAY; return d; }

  // what makes the stars: different attractions standing, their levels together, happiness
  function counts() {
    const T = P(); let n = 0, lv = 0;
    if (T) for (const id in T.list) { const x = T.list[id]; if (x.lvl >= 1) { n++; lv += x.lvl * (BY[id] && BY[id].double ? 2 : 1); } }
    return { n, lv };
  }
  function starsOf(c, happy) { let s = 0; for (const st of R.stars) { if (c.n >= st.n && c.lv >= st.lv && happy >= st.happy) s++; else break; } return s; }
  function stars() { const T = P(); return T ? starsOf(counts(), T.happy) : 0; }
  // what the next star wants, as parts the panel can show
  function nextStar() {
    const T = P(); if (!T) return null;
    const c = counts(), s = starsOf(c, T.happy), st = R.stars[s]; if (!st) return null;
    return { stars: s + 1, n: st.n, lv: st.lv, happy: st.happy, have: { n: c.n, lv: c.lv, happy: T.happy } };
  }
  const ref = () => Math.max(R.minRef, num((P() || {}).ref));
  const mulAt = t => (season(t) ? R.seasonMul : 1);
  const payOf = (s, t) => Math.round(ref() * R.linerMinutes * R.shares[Math.max(0, Math.min(5, s))] * mulAt(t));
  const guestsOf = (s, t) => Math.round(R.guests[Math.max(0, Math.min(5, s))] * mulAt(t));
  const capOf = s => Math.round(ref() * 60 * R.bankHours * R.shares[Math.max(0, Math.min(5, s))]);   // 8 hours of fees (the season fills it sooner)

  // ---------------------------------------------------------------- the clock: builds, liners
  // A liner every linerMinutes from the first attraction on; its guests pay into the bank, up to the cap. Offline the
  // liners that came are counted (at most a full bank's worth); the stars are today's, as the town is today.
  function settle(t) {
    const T = P(); if (!T) return;
    for (const id in T.list) {
      const x = T.list[id];
      if (x.readyAt != null && x.totalMs > 0 && x.readyAt - t > x.totalMs + 1000) x.readyAt = t + x.totalMs;
      if (x.up != null && x.readyAt != null && x.readyAt <= t) {
        const was = x.lvl; x.lvl = x.up; x.up = null; x.readyAt = null; x.totalMs = 0;
        if (was === 0) T.stats.built++; else T.stats.levels++;
        Meta._dirty(); emit('built', { id, lvl: x.lvl, name: BY[id].name });
      }
    }
    const s = stars(), gap = R.linerMinutes * MIN;
    // the clock went back: nothing comes in until it is past the latest moment already counted (T.at never moves back), so
    // a clock set back and then forward again brings no fresh bank of liners (1221 review); builds above still finish
    if (t < T.at) return;
    if (s < 1) { T.nextAt = 0; T.at = t; return; }
    if (!T.nextAt || T.nextAt - t > gap + 1000) T.nextAt = t + gap;
    if (T.nextAt > t) return;
    const cap = capOf(s), most = Math.ceil(R.bankHours * 60 / R.linerMinutes) + 1;
    let n = 0, guests = 0, paid = 0, last = 0;
    while (T.nextAt <= t && n < most) {
      const at = T.nextAt, g = guestsOf(s, at), pay = payOf(s, at);
      if (T.bank < cap) { const add = Math.min(pay, cap - T.bank); T.bank += add; paid += add; }
      T.liners++; T.stats.liners++; T.stats.guests += g; guests += g; n++; last = at;
      T.nextAt += gap;
    }
    if (T.nextAt <= t) T.nextAt = t + gap;               // a long time away: the rest of the liners found the bank full
    T.at = t;
    // one review for the last liner (the newest first; fixed text, picked from the liner's number)
    if (REVIEWS.length) {
      const fit = REVIEWS.map((r, i) => i).filter(i => num(REVIEWS[i].stars, 1) <= s && num(REVIEWS[i].stars, 1) >= s - 1);   // the stars of the day, or one below
      const pool = fit.length ? fit : REVIEWS.map((r, i) => i);
      const i = pool[hash(`review:${T.liners}`) % pool.length];
      T.reviews.unshift({ i, at: last, stars: s, n: guests });
      T.reviews.length = Math.min(T.reviews.length, R.reviews);
    }
    Meta._dirty();
    emit('liner', { n, guests, paid, at: last, away: t - last > 5 * MIN });
  }

  let lastTick = 0, lastRef = 0;
  function tick(t) {
    // a save that came in without the resort's part (a new save, or one pulled from the cloud, before this file had loaded)
    // gets its defaults here, in its first session (1221 review)
    if (!P() && Meta.profile && !Meta.newer) { try { fixup(Meta.profile, t); } catch (e) { return; } }
    const T = P(); if (!T) return;
    if (t - lastTick < 1000 && t >= lastTick) return;
    lastTick = t;
    if (!open()) return;
    // what fees and stars are reckoned from, read while the game runs (every 10 s): the town's bank income, the largest
    // seen, and its quality of life now
    if (Sim.state && (t - lastRef > 10e3 || t < lastRef || !T.ref)) {
      lastRef = t;
      try {
        // the colonies' income bonus is left out (1221 review): fees on top of it would compound the two late systems
        const col = typeof Colonies !== 'undefined' && Colonies && Colonies.on && typeof Colonies.rateBonus === 'function' ? Math.max(1, num(Colonies.rateBonus(), 1)) : 1;
        const TT = Sim.totals(), rate = num(TT.rate) * (typeof Meta._rateBonus === 'function' ? num(Meta._rateBonus(), 1) : 1) / col;
        if (rate > T.ref) T.ref = Math.round(rate * 100) / 100;
        if (typeof Sim.amenity === 'function') T.happy = Math.round(Math.max(0, Math.min(1, num(Sim.amenity(TT).score))) * 1000) / 1000;
      } catch (e) { /* a town that cannot be read now: the last reading stands */ }
    }
    if (!T.told) { T.told = t; Meta._dirty(); emit('open', {}); }
    settle(t);
  }
  // the level card says the resort is open (ui/tourism.js) instead of a card of its own: true the one time it may
  function tell() { const T = P(); if (!T || T.told || !open()) return false; T.told = now(); Meta._dirty(); return true; }

  // ---------------------------------------------------------------- what the town pays with (as colonies.js)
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

  // ---------------------------------------------------------------- the read model (ui/tourism.js reads only this)
  function busy() { const T = P(); if (!T) return null; for (const id in T.list) if (T.list[id].up != null) return id; return null; }
  function canBuild(id) {
    const a = BY[id], T = P(), s = Sim.state;
    if (!a || !T || !s) return { ok: false, why: 'Unknown attraction' };
    if (!open()) return { ok: false, why: `Opens at station level ${R.unlockLevel}` };
    const lvl = levelOf(id); if (lvl >= 3) return { ok: false, why: 'Top level' };
    if (lvl < 1 && a.heritage && !(T.list[id] && T.list[id].up != null)) return { ok: false, why: 'Not offered' };
    if (lvl < 1 && num(a.needLevel) > 1 && homeOf() !== 'station' && homeLevel() < a.needLevel) return { ok: false, why: `Opens at station level ${a.needLevel}`, need: a.needLevel };
    if (!here()) return { ok: false, why: fill(W.buildThere, { place: placeName() }), there: true };
    const b = busy(); if (b) return { ok: false, why: b === id ? 'Building now' : `Builders busy: ${BY[b].name}` };
    const to = lvl + 1, bill = goodsBill(goodsOf(a, to)), total = costOf(a, to) + bill.money;
    if (s.credits < total) return { ok: false, why: `Needs ${Fmt0(total)} credits`, cost: total, bill };
    return { ok: true, cost: total, bill, to };
  }
  function view() {
    const T = P(), t = now(), s = stars(), c = counts();
    const out = { open: open(), need: R.unlockLevel, words: W, rules: R, stars: s, next: nextStar(), count: c, season: season(t), seasonEdge: seasonEdge(t),
      bank: T ? Math.floor(T.bank) : 0, cap: capOf(Math.max(1, s)), full: s >= 1 && T && T.bank >= capOf(s) - 0.5,
      nextAt: T && s >= 1 ? T.nextAt : 0, guests: guestsOf(s, t), pay: payOf(s, t), perHour: Math.round(payOf(s, t) * 60 / R.linerMinutes), happy: T ? T.happy : 0,
      liners: T ? T.liners : 0, totalGuests: T ? T.stats.guests : 0, busy: busy(), attractions: [], reviews: [],
      home: homeOf(), here: here(), place: placeName(), canMove: canMove() };
    for (const a of ATTR) {
      const x = T && T.list[a.id], lvl = x ? x.lvl : 0, up = x && x.up != null ? x.up : null, to = lvl < 3 && up == null ? lvl + 1 : null;
      if (a.heritage && lvl < 1 && up == null) continue;   // heritage: only for whoever built it
      out.attractions.push({ id: a.id, a, lvl, up, readyAt: x && x.readyAt, totalMs: x ? x.totalMs : 0,
        skipAM: x && x.readyAt != null && x.readyAt > t ? Meta.skipCost(x.readyAt - t) : 0,
        next: to ? { lvl: to, cost: costOf(a, to), goods: goodsBill(goodsOf(a, to)), ms: buildMs(to) } : null, can: to ? canBuild(a.id) : { ok: false },
        heritage: !!a.heritage, need: lvl < 1 && num(a.needLevel) > 1 && homeOf() !== 'station' ? a.needLevel : 0 });
    }
    if (T) for (const r of T.reviews) { const rv = REVIEWS[r.i]; if (rv) out.reviews.push({ text: rv.text, by: rv.by || '', stars: r.stars, at: r.at, n: r.n }); }
    return out;
  }

  // ---------------------------------------------------------------- actions (each returns { ok, why })
  function build(id) {
    const chk = canBuild(id); if (!chk.ok) return chk;
    const s = Sim.state, T = P(), a = BY[id], t = now();
    s.credits -= chk.cost; Sim.earn(-chk.cost, 'resort'); Meta._syncWallet();
    for (const g of chk.bill.goods) s.stock[g.good] -= g.have;
    settle(t);                                            // the liners so far at the stars there were
    const x = T.list[id] || (T.list[id] = { lvl: 0, up: null, readyAt: null, totalMs: 0 }); mirror(T);
    x.up = chk.to; x.totalMs = buildMs(chk.to); x.readyAt = t + x.totalMs;
    Meta._dirty(); emit('building', { id, lvl: chk.to }); Sim.emit('change'); Meta.save();
    return { ok: true, cost: chk.cost, ms: x.totalMs };
  }
  function skip(id) {
    const T = P(), x = T && T.list[id]; if (!x || x.up == null) return { ok: false, why: 'Nothing to skip' };
    const t = now(); lastTick = 0; settle(t);
    if (x.up == null) { Sim.emit('change'); return { ok: false, why: 'Nothing to skip' }; }
    const cost = Meta.skipCost(x.readyAt - t);
    if (!Meta.spendAM(cost, 'skip resort')) return { ok: false, cost, why: 'Not enough Antimatter' };
    if (Meta.profile.stats) Meta.profile.stats.skips = (Meta.profile.stats.skips | 0) + 1;
    x.readyAt = t; settle(t);
    Sim.emit('change'); Meta.save();
    return { ok: true, cost };
  }
  function collect() {
    const T = P(); if (!T || !Sim.state) return { ok: false, why: 'Nothing to collect' };
    settle(now());
    const money = Math.floor(T.bank); if (money < 1) return { ok: false, why: 'No fees yet' };
    T.bank -= money;
    Sim.state.credits += money; Sim.earn(money, 'resort'); Meta._syncWallet();
    T.stats.collected += money; T.stats.collects++;
    Meta._dirty(); emit('collected', { money }); Sim.emit('change');
    return { ok: true, money };
  }
  // the first open of the panel clears the "new" dot
  function seen() { const T = P(); if (T && !T.seen) { T.seen = now(); Meta._dirty(); } }
  // move today's resort to the home sector: free, instant, the same save (levels, bank, stars, reviews carry)
  function move() {
    if (!canMove()) return { ok: false, why: 'Nothing to move' };
    const T = P(), t = now(); settle(t);
    T.home = R.home; T.moved = t; T.asked = T.asked || t;
    Meta._dirty(); emit('moved', { home: R.home }); Sim.emit('change'); Meta.save();
    return { ok: true, home: R.home };
  }
  // the one card that offers the move: true the one time it may show
  function askMove() { const T = P(); if (!T || T.asked || !canMove()) return false; T.asked = now(); Meta._dirty(); return true; }

  // ---------------------------------------------------------------- hooks the rest of the game calls
  // notify.js: under kinds the push Worker already knows (no Worker change)
  function timers() {
    const T = P(); if (!T || !open()) return [];
    const out = [], t = now(), s = stars();
    for (const id in T.list) { const x = T.list[id]; if (x.up != null && x.readyAt > t) out.push({ id: `resort:${id}`, kind: 'upgrade', title: fill(W.built, { name: BY[id].name }), dueAt: x.readyAt }); }
    if (s >= 1) {
      const cap = capOf(s), pay = payOf(s, t);
      if (T.bank < cap && pay > 0 && T.nextAt) out.push({ id: 'resort:bank', kind: 'expedition', title: W.bankFull, dueAt: T.nextAt + Math.max(0, Math.ceil((cap - T.bank) / pay) - 1) * R.linerMinutes * MIN });
    }
    return out;
  }
  // a dot until the first open, then a count: fees worth collecting (half the bank) and an attraction ready to start
  function badge() {
    const T = P(); if (!T || !open()) return 0;
    if (!T.seen) return true;
    const s = stars(); return s >= 1 && T.bank >= capOf(s) * 0.5 ? 1 : 0;
  }
  // engine/resort.js: what stands on the wing (only once open)
  function wing() {
    const T = P(); if (!T || !open() || !here()) return null;
    const show = ATTR.filter(a => !a.heritage || (T.list[a.id] && (T.list[a.id].lvl >= 1 || T.list[a.id].up != null)));
    return { slots: show.map(a => { const x = T.list[a.id]; return { id: a.id, art: a.art, lvl: x ? x.lvl : 0, building: !!(x && x.up != null), name: a.name }; }),
      stars: stars(), look: D.look || {}, liners: T.liners, full: badge() === 1, title: W.title, home: homeOf(), tour: ATTR.some(a => a.tour && T.list[a.id] && T.list[a.id].lvl >= 1) };
  }
  const liveStats = () => { const T = P(), st = (T && T.stats) || {}; return { built: st.built | 0, liners: st.liners | 0, collects: st.collects | 0 }; };

  Sim.on('tourism', () => Meta._dirty());
  return { on: true, rules: R, words: W, attractions: ATTR, unlocked: open, open, fixup, tick, settle, tell, seen, view, stars, nextStar, season, canBuild, build, skip, collect, timers, badge, wing, liveStats,
    home: homeOf, here, canMove, move, askMove,
    // for the checks (sim-test): the fee and guests at a star count now
    payOf: s => payOf(s, now()), guestsOf: s => guestsOf(s, now()), capOf };
})();
// Loaded after the title (main.js): Meta read the save without this file, so the resort's part of it is put in order now.
if (typeof Tourism !== 'undefined' && Tourism.on && typeof Meta !== 'undefined' && Meta && Meta.profile && !Meta.newer) { try { Tourism.fixup(Meta.profile, Date.now()); } catch (e) { /* the next tick does it */ } }
