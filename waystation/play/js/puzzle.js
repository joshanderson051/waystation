// ============================================================
// BUILD THE AGES — puzzle.js: the landmark puzzle event (IDEAS-1215 idea 9; branch realms-1218). The same file runs in
// the seven worlds and, copied by hand, in Port Solace.
//
// Each UTC week (Monday 00:00 to Monday 00:00, the week of liveops.js and workers/shared/weekly.js) has one picture: a
// landmark of the world's own (a great building's level 3 photograph, standing in one of its region pictures; in Port
// Solace a station module over a sector), cut by code into 12 covered pieces (ui/puzzle.js draws the cut). Pieces come
// from ordinary play, never from waiting: a day can give one piece for each of four kinds of play, three pieces at most
// (DAY_CAP), so the picture takes at least four days of a week:
//   - collect: income collected today worth 20 minutes of the town's income, or a colony tribute taken;
//   - voyage:  an expedition brought home, or a colony founded or supplied;
//   - battle:  a battle won (only where battles are open);
//   - mission: a mission claimed, or the daily reward.
// The whole picture pays a prize (PRIZE: two hours of income and 3 Antimatter, the Antimatter within the calendar's monthly
// cap, liveops.js CAP_AM_MONTH_ALL) once per week; a finished picture whose
// prize was not claimed is paid when its week ends. An unfinished picture goes with its week. Nothing opens by itself:
// the Missions panel's Events tab shows it, the rail badge counts a prize waiting, and a piece gets a short toast.
//
// Clock-safe by design:
//   - pieces come from the lifetime counters the save already keeps (profile.stats, profile.battle), measured against
//     the day's own starting point, so time passing gives nothing;
//   - day and week keys only move forward: a clock set back keeps the stored day and week, and nothing counts until the
//     clock is past them again (a clock moved ahead and back again locks the event until real time catches up);
//   - every piece also needs PLAY_MS of play time since the last one, counted from the game's own ticks with at most
//     5 seconds a tick, so moving the clock on adds no play time. A day hopped to by hand still needs real play.
//   - the prize is paid once per week key.
// No Math.random: the picture and the order its pieces uncover come from the week and the player id.
//
// Hooks: Meta._fixup calls Puzzle.fixup(p, now); Meta.tick calls Puzzle.tick(now). Exports (global): Puzzle
// ============================================================
'use strict';

const Puzzle = (() => {
  const DAY = 86400e3, WEEK = 7 * DAY, MIN = 60e3;
  const PIECES = 12, COLS = 4, ROWS = 3;
  const DAY_CAP = 3;                       // pieces a UTC day can give
  const PLAY_MS = 3 * MIN;                 // play time a piece needs since the last one
  const PLAY_BANK = DAY_CAP * PLAY_MS;     // play time kept for later pieces, at most
  const TICK_MAX = 5000;                   // what one tick can add to play time (a clock moved on adds no more)
  const UNLOCK_RANK = 2;                   // with the Events tab (liveops.js UNLOCK_RANK)
  const COLLECT_MIN = 20;                  // income collected today, in minutes of the town's income, for a collect piece
  const PRIZE = { min: 120, am: 3 };       // the finished picture: two hours of income and 3 Antimatter
  const SOURCES = ['collect', 'voyage', 'battle', 'mission'];
  // the buildings that make the best landmarks, in the order the weeks take them (a world uses those it has pictures of)
  const LANDMARKS = ['gate', 'observatory', 'plaza', 'bank', 'shipyard', 'school', 'menagerie', 'customs', 'comms', 'reactor', 'refinery', 'market', 'hub', 'cantina', 'clinic', 'rec'];

  const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
  const num = v => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : 0; };
  const int = (v, lo, hi, d) => { const n = Math.floor(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
  const now = () => (typeof Meta !== 'undefined' && Meta && typeof Meta.now === 'function' ? Meta.now() : Date.now());
  const hash = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
  const profile = () => (typeof Meta !== 'undefined' && Meta && Meta.profile) || null;
  const emit = d => { try { Sim.emit('puzzle', d || {}); } catch (e) { /* no listeners */ } };
  const say = (msg, cls) => { try { if (Sim.state) Sim.log(msg, cls || 'good'); } catch (e) { /* no log */ } };

  // ---------------------------------------------------------------- the calendar (UTC, as liveops.js)
  const dayStart = t => Math.floor(t / DAY) * DAY;
  const dayKey = t => new Date(dayStart(t)).toISOString().slice(0, 10);
  const weekday = t => (new Date(dayStart(t)).getUTCDay() + 6) % 7;
  const weekStart = t => dayStart(t) - weekday(t) * DAY;
  const weekKey = t => new Date(weekStart(t)).toISOString().slice(0, 10);
  const weekNo = t => Math.floor((weekStart(t) + 3 * DAY) / WEEK);
  const isKey = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);

  // ---------------------------------------------------------------- what the play has done (lifetime counters)
  const colStats = () => { try { if (typeof Colonies !== 'undefined' && Colonies && Colonies.on && typeof Colonies.liveStats === 'function') return Colonies.liveStats() || {}; } catch (e) { /* none */ } return {}; };
  function counters(p) {
    const S = (p && p.stats) || {}, b = (p && p.battle) || {}, col = colStats();
    return { collected: Math.floor(num(S.collectedCredits)), colCollects: num(col.collects), returned: num(S.expeditionsClaimed), colFounded: num(col.founded), colSupplied: num(col.supplied),
      wins: num(b.wins), missions: num(S.missionsClaimed), dailies: num(S.dailyClaims) };
  }
  const KEYS = Object.keys(counters({}));
  const cleanBase = b => { const o = {}; for (const k of KEYS) o[k] = isObj(b) ? num(b[k]) : 0; return o; };
  const d = (c, base, k) => Math.max(0, (c[k] || 0) - ((base && base[k]) || 0));
  const battlesOpen = () => { try { return typeof Battle !== 'undefined' && Battle && Battle.on === true && (typeof Battle.unlocked !== 'function' || !!Battle.unlocked()); } catch (e) { return false; } };
  // each source: has today's play earned it?
  const MET = {
    collect: (c, D) => d(c, D.base, 'collected') >= D.goal || d(c, D.base, 'colCollects') >= 1,
    voyage: (c, D) => d(c, D.base, 'returned') + d(c, D.base, 'colFounded') + d(c, D.base, 'colSupplied') >= 1,
    battle: (c, D) => battlesOpen() && d(c, D.base, 'wins') >= 1,
    mission: (c, D) => d(c, D.base, 'missions') + d(c, D.base, 'dailies') >= 1,
  };

  // ---------------------------------------------------------------- money: minutes of the town's income (as liveops.js)
  function hoursToMoney(hours) {
    if (!(hours > 0)) return 0;
    if (typeof Store !== 'undefined' && Store && typeof Store.hoursToMoney === 'function') return Store.hoursToMoney(hours);
    let mul = 1; try { if (typeof Sim !== 'undefined' && typeof Sim.priceMul === 'function') mul = Number(Sim.priceMul()) || 1; } catch (e) { mul = 1; }
    return Math.round(Math.max(hours * 60 * (Number(Meta.totalRate()) || 0), hours * 5000 * mul));
  }
  const money = min => (min > 0 ? Math.max(1, hoursToMoney(min / 60)) : 0);

  // ---------------------------------------------------------------- the picture of a week
  const gameId = () => (typeof GAME_INFO !== 'undefined' && GAME_INFO && GAME_INFO.id) || 'portsolace';
  const artHas = (group, id) => { try { return typeof Art === 'undefined' || !Art || typeof Art.has !== 'function' ? true : !!Art.has(group, id); } catch (e) { return true; } };
  function picFor(t) {
    const wn = weekNo(t), salt = hash(gameId()) % 97;
    const mods = typeof MODULES !== 'undefined' ? LANDMARKS.filter(id => MODULES[id]) : [];
    const shot = mods.filter(id => artHas('modules', `${id}@3`)), list = shot.length ? shot : mods;
    const regions = typeof SECTORS !== 'undefined' ? Object.keys(SECTORS).filter(id => artHas('sectors', id)) : [];
    const mod = list.length ? list[(wn + salt) % list.length] : 'hub';
    const region = regions.length ? regions[(wn * 3 + salt) % regions.length] : 'home';
    return { mod, lvl: shot.includes(mod) ? 3 : 1, region };
  }
  // the order the pieces uncover: a shuffle seeded by the week and the player (the same on every device)
  function orderFor(key, p) {
    let st = hash(`puzzle:${key}:${(p && p.playerId) || ''}`) || 1;
    const r = () => { st ^= st << 13; st >>>= 0; st ^= st >>> 17; st ^= st << 5; st >>>= 0; return st; };
    const a = Array.from({ length: PIECES }, (_, i) => i);
    for (let i = PIECES - 1; i > 0; i--) { const j = r() % (i + 1); const x = a[i]; a[i] = a[j]; a[j] = x; }
    return a;
  }

  // ---------------------------------------------------------------- the save (profile.puzzle), defaults only
  const fresh = () => ({ v: 1, week: null, pic: null, order: null, got: 0, prize: 0, day: null, play: 0, done: 0 });
  // Called from Meta._fixup on every load, import and cloud pull. A week or a day that does not read cleanly is dropped
  // and begins again at the next tick (from that tick's counters: nothing is lost that was not yet a piece).
  function fixup(p) {
    const Z = isObj(p.puzzle) ? p.puzzle : (p.puzzle = fresh());
    Z.v = 1;
    Z.done = int(Z.done, 0, 1e6, 0);
    Z.play = int(Z.play, 0, PLAY_BANK, 0);
    const okOrder = Array.isArray(Z.order) && Z.order.length === PIECES && new Set(Z.order.map(n => int(n, 0, PIECES - 1, -1))).size === PIECES && Z.order.every(n => Number.isInteger(n) && n >= 0 && n < PIECES);
    if (!isKey(Z.week) || !okOrder || !isObj(Z.pic) || typeof Z.pic.mod !== 'string' || typeof Z.pic.region !== 'string') { Z.week = null; Z.pic = null; Z.order = null; Z.got = 0; Z.prize = 0; }
    else { Z.got = int(Z.got, 0, PIECES, 0); Z.prize = Z.prize && Z.got >= PIECES ? 1 : 0; Z.pic.lvl = Z.pic.lvl === 3 ? 3 : 1; }
    const D = Z.day;
    if (!isObj(D) || !isKey(D.key)) Z.day = null;
    else {
      D.base = cleanBase(D.base); D.goal = int(D.goal, 1, 1e15, 1); D.n = int(D.n, 0, DAY_CAP, 0);
      const src = {}; for (const k of SOURCES) src[k] = isObj(D.src) && D.src[k] ? 1 : 0; D.src = src;
    }
    return Z;
  }

  // ---------------------------------------------------------------- periods (keys only move forward)
  // the unlock ladder (ladder.js, LADDER.md): the picture of the week comes on its own step, after Events
  function unlocked() { const p = profile(); return !!p && ((p.rank && p.rank.level) || 1) >= UNLOCK_RANK && (typeof Ladder === 'undefined' || !Ladder || !Ladder.on || Ladder.ok('puzzle')); }
  function newDay(t, c) { return { key: dayKey(t), base: cleanBase(c), goal: Math.max(50, Math.round(money(COLLECT_MIN) / 50) * 50), n: 0, src: { collect: 0, voyage: 0, battle: 0, mission: 0 } }; }
  // -> 'behind' when the clock is before the stored day or week (nothing counts), else whether anything changed
  function roll(t, c) {
    const p = profile(), Z = p.puzzle, wk = weekKey(t), dk = dayKey(t);
    if ((Z.week && wk < Z.week) || (Z.day && dk < Z.day.key)) return 'behind';
    let changed = false;
    if (!Z.week || wk > Z.week) {
      if (Z.week && Z.got >= PIECES && !Z.prize) { const g = pay(); if (g) say(`Picture of the week: the prize you had earned was paid (${fmt(g.credits)} credits, ${g.am} Antimatter).`); }
      Z.week = wk; Z.pic = picFor(t); Z.order = orderFor(wk, p); Z.got = 0; Z.prize = 0; changed = true;
      emit({ kind: 'week', week: wk });
    }
    if (!Z.day || dk > Z.day.key) { Z.day = newDay(t, c); changed = true; }
    return changed;
  }
  const fmt = n => Math.round(n).toLocaleString('en-US');

  // ---------------------------------------------------------------- pieces from play
  function evaluate(t) {
    const p = profile(); if (!p || !p.puzzle || typeof Sim === 'undefined' || !Sim.state || !unlocked()) return false;
    const c = counters(p), r = roll(t, c);
    if (r === 'behind') return false;
    const Z = p.puzzle, D = Z.day;
    let changed = !!r;
    for (const k of SOURCES) {
      if (Z.got >= PIECES || D.n >= DAY_CAP) break;
      if (D.src[k] || !MET[k](c, D)) continue;
      if (Z.play < PLAY_MS) break;                         // earned: it drops once the play time is there
      Z.play -= PLAY_MS; D.src[k] = 1; D.n++; Z.got++; changed = true;
      const piece = Z.order[Z.got - 1];
      emit({ kind: 'piece', source: k, piece, n: Z.got, of: PIECES });
      if (Z.got >= PIECES) emit({ kind: 'done', week: Z.week });
    }
    return changed;
  }
  let lastT = 0, lastEval = 0;
  function tick(t) {
    t = t || now();
    const p = profile(), Z = p && p.puzzle; if (!Z) return;
    // play time: the game's own ticks, at most TICK_MAX each (never from a clock that jumped)
    if (lastT && t > lastT && Z.play < PLAY_BANK) Z.play = Math.min(PLAY_BANK, Z.play + Math.min(TICK_MAX, t - lastT));
    lastT = t;
    if (t - lastEval < 2000 && t >= lastEval) return;
    lastEval = t;
    if (evaluate(t) && typeof Meta._dirty === 'function') Meta._dirty();
  }

  // ---------------------------------------------------------------- the prize
  function pay() {
    const p = profile(), Z = p && p.puzzle; if (!Z || Z.got < PIECES || Z.prize) return null;
    Z.prize = 1; Z.done++;
    const credits = money(PRIZE.min);
    if (credits > 0) Meta.addCredits(credits, 'puzzle');
    // its Antimatter counts in the calendar's monthly cap (liveops.js CAP_AM_MONTH_ALL), as the sprint race's does
    const am = !PRIZE.am ? 0 : typeof LiveOps !== 'undefined' && LiveOps && typeof LiveOps.takeAM === 'function' ? LiveOps.takeAM(PRIZE.am, 'puzzle') : (Meta.addAM(PRIZE.am, 'puzzle'), PRIZE.am);
    if (typeof Meta._dirty === 'function') Meta._dirty();
    return { credits, am };
  }
  function claim() {
    if (!unlocked()) return null;
    const got = pay(); if (!got) return null;
    try { Meta.save(); } catch (e) { /* the autosave will */ }
    emit({ kind: 'prize' });
    return got;
  }
  const claimable = () => { const Z = profile() && profile().puzzle; return Z && unlocked() && Z.week && Z.got >= PIECES && !Z.prize ? 1 : 0; };

  // ---------------------------------------------------------------- read model (ui/puzzle.js, tests)
  function view() {
    const p = profile(), Z = p && p.puzzle; if (!Z || !unlocked() || !Z.week) return null;
    const open = new Set(Z.order.slice(0, Z.got)), D = Z.day, c = counters(p), t = now();
    const mod = typeof MODULES !== 'undefined' && MODULES[Z.pic.mod] ? MODULES[Z.pic.mod] : null, reg = typeof SECTORS !== 'undefined' && SECTORS[Z.pic.region] ? SECTORS[Z.pic.region] : null;
    const sources = SOURCES.filter(k => k !== 'battle' || battlesOpen()).map(k => ({ id: k, given: !!(D && D.key === dayKey(t) && D.src[k]), ready: !!(D && D.key === dayKey(t) && !D.src[k] && MET[k](c, D)) }));
    return {
      week: Z.week, endsAt: Date.parse(Z.week + 'T00:00:00Z') + WEEK, behind: weekKey(t) < Z.week || (D && dayKey(t) < D.key),
      pic: { mod: Z.pic.mod, lvl: Z.pic.lvl, region: Z.pic.region, name: mod ? mod.name : Z.pic.mod, place: reg ? reg.name : '' },
      cols: COLS, rows: ROWS, total: PIECES, got: Z.got, opened: Z.order.slice(0, Z.got), pieces: Array.from({ length: PIECES }, (_, i) => ({ i, open: open.has(i) })),
      today: { n: D && D.key === dayKey(t) ? D.n : 0, cap: DAY_CAP, goal: D ? D.goal : 0 }, sources,
      waiting: sources.some(s => s.ready) && Z.play < PLAY_MS && Z.got < PIECES && D && D.n < DAY_CAP,
      prize: { min: PRIZE.min, am: PRIZE.am, credits: money(PRIZE.min), ready: Z.got >= PIECES && !Z.prize, claimed: !!Z.prize }, done: Z.done,
    };
  }

  return {
    on: true, fixup, tick, evaluate, unlocked, view, claim, claimable, money,
    PIECES, COLS, ROWS, DAY_CAP, PLAY_MS, PLAY_BANK, TICK_MAX, PRIZE, SOURCES, UNLOCK_RANK, COLLECT_MIN,
    picFor, orderFor, counters, keys: t => ({ day: dayKey(t), week: weekKey(t), weekNo: weekNo(t) }),
    _reset() { lastT = 0; lastEval = 0; },
  };
})();
