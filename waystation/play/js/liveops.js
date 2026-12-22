// ============================================================
// BUILD THE AGES — liveops.js: the live-ops calendar (IDEAS-1215 ideas 4, 2 and 3; LIVEOPS-1215.md)
// Three layers, all driven by the calendar on the device in UTC, the way the weekly specials (workers/shared/weekly.js)
// and the battle season (battle.js) pick their week and month, so every device and every time zone agree:
//   - the themed day: each weekday a theme (Build, Trade, Expedition, Battle, Colony, Festival, Harvest) with a small
//     bonus on that kind of play and three tasks; a task done also moves the weekly event and the season track;
//   - the weekly event: one of a few templates, chosen by the week, with a points track, five milestones and a countdown
//     to Monday 00:00 UTC;
//   - the season track: one free reward road of 30 steps per UTC month, ending with the battle season, and beside it the
//     season pass's premium lane (PAID_LANE, PASS-1218.md), open to an account that bought this month's pass;
//   - the medal shop: four items a week for battle medals (PASS-1218.md);
//   - the sprint race (IDEAS-1215 idea 12, BATTLES.md section 26's companion): two hours to serve N ships against five
//     computer towns, labelled as such, whose pace is fixed by the race's seed; prizes by place, capped per UTC day.
//
// Fair by design: nothing here opens by itself (the Missions panel's Events tab, the rail badge and a Next up row show
// it); every reward is capped per day, week and month (CAPS) and every source of points per day, so a big town and a
// small one meet the same milestones and a long session cannot outrun the days; the state lives in the profile
// (profile.liveops), so it travels with the cloud save to every device. Rewards are existing currencies only: minutes of
// the town's income as money, Antimatter, goods crates, battle medals and the theme packs a player earns anyway (a pack
// whose `earn` the account already takes on the game's word); no Worker change. A clock set back never opens a period
// again: a key only moves forward. A clock set forward by hand can open days early, as the daily reward can (no server).
//
// Progress is counted from lifetime counters the save already keeps (profile.stats, profile.battle): each period keeps
// the counters it started from and progress is the difference, so nothing new has to be recorded as play happens.
//
// Colonies (branch `colonies`) are optional: the Colony day and Colony week switch on only when a global `Colonies` with
// `on !== false` exists and reports the player has colonies open (`unlocked()`, else `count() > 0`). Their counters come
// from `Colonies.liveStats()` -> { founded, supplied, collects } when it exists, else profile.stats.coloniesFounded,
// colonySupplies and colonyCollects. Without colonies the day falls back to another theme and the week skips Colony week.
//
// Port Solace runs this same file: its own names are picked when GAME_INFO is absent (Port Solace has none); every other
// string is written in Port Solace's words and goes through a world's lexicon at build time (tools/build-game.mjs).
//
// Hooks: Meta._fixup calls LiveOps.fixup(p, now); Meta.tick calls LiveOps.tick(now). Exports (global): LiveOps
// ============================================================
'use strict';

const LiveOps = (() => {
  const DAY = 86400e3, WEEK = 7 * DAY;
  const IS_PS = typeof GAME_INFO === 'undefined';
  const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
  const num = v => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : 0; };
  const int = (v, lo, hi, d) => { const n = Math.floor(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
  const now = () => (typeof Meta !== 'undefined' && Meta && typeof Meta.now === 'function' ? Meta.now() : Date.now());
  const fmt = n => Math.round(n).toLocaleString('en-US');

  // ---------------------------------------------------------------- the calendar (UTC, as weekly.js and battle.js)
  const dayStart = t => Math.floor(t / DAY) * DAY;
  const dayKey = t => new Date(dayStart(t)).toISOString().slice(0, 10);
  const weekday = t => (new Date(dayStart(t)).getUTCDay() + 6) % 7;                       // Monday 0 ... Sunday 6
  const weekStart = t => dayStart(t) - weekday(t) * DAY;
  const weekKey = t => new Date(weekStart(t)).toISOString().slice(0, 10);                  // its Monday, as weekly.js weekKey
  const weekNo = t => Math.floor((weekStart(t) + 3 * DAY) / WEEK);                        // whole weeks since the Monday before 1970-01-01
  const monthKey = t => new Date(t).toISOString().slice(0, 7);                             // as battle.js seasonKey
  const monthEnd = t => { const d = new Date(t); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1); };
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

  // ---------------------------------------------------------------- tuning: every number a player meets
  const UNLOCK_RANK = 2;                       // the calendar opens with the first promotion, after the tour
  // The unlock ladder (ladder.js, LADDER.md): the calendar, then later its season track, sprint races and the medal shop, each
  // only once the ladder has shown it (never in a first session, one new thing a session). Without ladder.js: as before.
  const ladderOk = id => typeof Ladder === 'undefined' || !Ladder || !Ladder.on || Ladder.ok(id);
  const TASK_EVENT_PTS = 5;                    // a themed-day task claimed adds this to the week's event points
  const STEP_PTS = 35, STEPS = 30;             // the season track: 30 steps of 35 points (a player who plays every day ends it in the month's last week)
  const PTS = { task: 10, chest: 10, milestone: 15, build: 2, win: 3 };   // season points per source
  const PTS_DAY = { build: 20, win: 30, all: 100 };                       // what a day can give from builds, from wins, and in all (milestones aside)
  // Caps per period (income in minutes of the town's income, the rest in units). Above everything the calendar plans to
  // give in that period, so they only ever bind on bonuses and on a clock moved by hand.
  const CAPS = { day: { min: 100, am: 1, medals: 6, goods: 12 }, week: { min: 150, am: 8, medals: 0, goods: 10 }, month: { min: 1200, am: 25, medals: 40, goods: 60 } };
  const CAP_AM_MONTH_ALL = 60;                 // Antimatter from the whole calendar in one UTC month, whatever it came from
  // The sprint race: two hours, three starts a UTC day, a goal by town level; only ships served while the game runs count
  // (across a gap of more than `gap` between two ticks, as in a throttled background tab, a closed game or a clock moved on,
  // the ships count in proportion: gap / the time between the ticks, so a clock jumped an hour adds next to nothing; a clock
  // set back counts nothing until it passes the last moment seen). Its prizes have their own daily ledger (CAPS.sprint)
  // and their Antimatter still counts towards CAP_AM_MONTH_ALL.
  const SPRINT = { ms: 2 * 3600e3, perDay: 3, gap: 60e3, rivals: 5, base: 60, per: 15, minStart: 1 };
  CAPS.sprint = { min: 60, am: 1, medals: 4, goods: 0 };
  const SPRINT_PRIZES = [                       // by place, 1st to 6th; a town that served nothing wins nothing
    { min: 30, am: 1, medals: 2, pts: 10 }, { min: 20, medals: 2, pts: 8 }, { min: 15, medals: 1, pts: 6 },
    { min: 10, pts: 4 }, { min: 5, pts: 2 }, { min: 5, pts: 2 },
  ];
  const SPRINT_PACE = [0.35, 0.55, 0.8, 1.1, 1.5];   // when each computer town would reach the goal, in race lengths (jittered by the seed)
  const RIVAL_NAMES = IS_PS ? ['Kepler Ring', 'Vega Dock', 'Orion Yard', 'Lyra Point', 'Cygnus Hold', 'Altair Reach', 'Rigel Moor', 'Draco Spire']
    : ['Northwind', 'Silverbrook', 'Redcliff', 'Ashford', 'Stonemere', 'Brightwater', 'Eastmarch', 'Greyhaven'];

  // ---------------------------------------------------------------- colonies and battles: present or not
  const colonies = () => { try { return typeof Colonies !== 'undefined' && Colonies && Colonies.on !== false ? Colonies : null; } catch (e) { return null; } };
  function coloniesOpen() {
    const C = colonies(); if (!C) return false;
    try { if (typeof C.unlocked === 'function') return !!C.unlocked(); if (typeof C.count === 'function') return C.count() > 0; } catch (e) { return false; }
    const p = profile(), list = p && p.colonies;
    // colonies.js keeps { v, list: [...], told, stats }: count the list, not the block's own keys (release 1215)
    return Array.isArray(list) ? list.length > 0 : isObj(list) && (Array.isArray(list.list) ? list.list.length > 0 : Object.keys(isObj(list.list) ? list.list : list).length > 0);
  }
  function colonyStats(p) {
    const C = colonies();
    if (C && typeof C.liveStats === 'function') { try { const s = C.liveStats() || {}; return { founded: num(s.founded), supplied: num(s.supplied), collects: num(s.collects) }; } catch (e) { /* fall through */ } }
    const S = (p && p.stats) || {};
    return { founded: num(S.coloniesFounded), supplied: num(S.colonySupplies), collects: num(S.colonyCollects) };
  }
  const battles = () => typeof Battle !== 'undefined' && !!Battle && Battle.on === true;
  const battlesOpen = () => { try { return battles() && (typeof Battle.unlocked !== 'function' || !!Battle.unlocked()); } catch (e) { return false; } };
  const bw = (k, d) => (battles() && typeof Battle.word === 'function' ? Battle.word(k, d) : d);
  const packsOn = () => { try { return typeof Packs !== 'undefined' && !!Packs && typeof Packs.on === 'function' && Packs.on(); } catch (e) { return false; } };

  // ---------------------------------------------------------------- the counters every task, event and point is measured in
  const profile = () => (typeof Meta !== 'undefined' && Meta && Meta.profile) || null;
  function counters(p) {
    const S = (p && p.stats) || {}, b = (p && p.battle) || {}, col = colonyStats(p);
    return {
      built: num(S.buildsDone), upgrades: num(S.upgrades), served: num(S.servedTotal), banked: Math.floor(num(S.collectedCredits)),
      launched: num(S.expeditionsLaunched), returned: num(S.expeditionsClaimed), discoveries: num(S.discoveries), dailies: num(S.dailyClaims),
      wins: num(b.wins), fights: num(b.wins) + num(b.losses),
      colFounded: col.founded, colSupplied: col.supplied, colCollects: col.collects,
    };
  }
  const COUNTER_KEYS = Object.keys(counters({}));
  const delta = (c, base, k) => Math.max(0, (c[k] || 0) - ((base && base[k]) || 0));
  const townLevel = () => { try { return Math.max(1, Math.min(5, (Sim.state && Sim.state.level) || 1)); } catch (e) { return 1; } };

  // ---------------------------------------------------------------- the themed days
  // A task: what it counts (`key`, a counter; `stars`, today's battle stars), its goal (`goal`, plus `per` for each town
  // level above 1; or `min`, that many minutes of the town's income as money, fixed when the day begins), what it says
  // and where its Go button leads. Every task pays TASK_REWARD (Festival double) and all three the CHEST.
  // A bonus (`tip`): `every` units of `key` pay `min` minutes of income or `medals`, at most `max` times a day; or `pct`
  // per cent of the income collected, at most `max` minutes of income a day.
  const T = (key, goal, text, go, per) => ({ key, goal, per: per || 0, text, go });
  const TM = (key, min, text, go) => ({ key, min, text, go });
  const THEMES = {
    build: { name: 'Build day', icon: 'build', hue: 'amber', bonus: 'Every build or upgrade finished today pays 3 minutes of income (up to 10).',
      tip: { key: 'built', every: 1, min: 3, max: 10 },
      tasks: [T('built', 1, 'Finish {n} build or upgrade', 'panel:build'), TM('banked', 30, 'Collect {n} credits of income', 'panel:station'), T('served', 30, 'Serve {n} ships', 'panel:fleet', 5)] },
    trade: { name: 'Trade day', icon: 'market', hue: 'amber', bonus: 'Every 20 ships served today pays 2 minutes of income (up to 10 times).',
      tip: { key: 'served', every: 20, min: 2, max: 10 },
      tasks: [T('served', 40, 'Serve {n} ships', 'panel:fleet', 10), TM('banked', 30, 'Collect {n} credits of income', 'panel:station'), T('returned', 1, 'Bring home {n} expedition', 'panel:expeditions')] },
    expedition: { name: 'Expedition day', icon: 'expeditions', hue: 'ice', bonus: 'Every expedition brought home today pays 10 minutes of income (up to 3).',
      tip: { key: 'returned', every: 1, min: 10, max: 3 },
      tasks: [T('launched', 2, 'Launch {n} expeditions', 'panel:expeditions'), T('returned', 2, 'Bring home {n} expeditions', 'panel:expeditions'), T('served', 30, 'Serve {n} ships', 'panel:fleet', 5)] },
    battle: { name: 'Battle day', icon: 'award', hue: 'rose', bonus: 'Every battle won today pays 1 extra medal (up to 5).', needs: 'battles',
      tip: { key: 'wins', every: 1, medals: 1, max: 5 },
      tasks: [T('fights', 3, 'Fight {n} battles', 'panel:battle'), T('wins', 2, 'Win {n} battles', 'panel:battle'), T('stars', 5, 'Earn {n} stars in battle', 'panel:battle')] },
    colony: { name: 'Colony day', icon: 'map', hue: 'sage', bonus: 'Every colony tribute collected today pays 5 minutes of income (up to 5).', needs: 'colonies',
      tip: { key: 'colCollects', every: 1, min: 5, max: 5 },
      tasks: [T('colCollects', 2, 'Collect colony tribute {n} times', 'panel:expeditions'), T('colSupplied', 1, 'Send {n} supply run to a colony', 'panel:expeditions'), T('served', 30, 'Serve {n} ships', 'panel:fleet', 5)] },
    festival: { name: 'Festival day', icon: 'award', hue: 'gold', bonus: "Today's tasks pay double income.", double: true,
      tasks: [T('served', 40, 'Serve {n} ships', 'panel:fleet', 10), T('built', 1, 'Finish {n} build or upgrade', 'panel:build'), TM('banked', 45, 'Collect {n} credits of income', 'panel:station')] },
    harvest: { name: 'Harvest day', icon: 'collect', hue: 'sage', bonus: 'Income you collect today pays 5% more (up to 30 minutes of income).',
      tip: { key: 'banked', pct: 5, max: 30 },
      tasks: [TM('banked', 60, 'Collect {n} credits of income', 'panel:station'), T('dailies', 1, 'Claim the daily reward', 'daily'), T('returned', 1, 'Bring home {n} expedition', 'panel:expeditions')] },
  };
  // Monday to Sunday; a day whose theme needs what this town has not got takes its fallback
  const WEEK_PLAN = ['build', 'trade', 'expedition', 'battle', 'colony', 'festival', 'harvest'];
  const FALLBACK = { battle: 'trade', colony: 'build' };
  const TASK_REWARD = { min: 10, pts: PTS.task };
  const CHEST = { am: 1, goods: 6, pts: PTS.chest };
  const needsMet = def => !def.needs || (def.needs === 'battles' ? battlesOpen() : def.needs === 'colonies' ? coloniesOpen() : false);
  function themeFor(t) { let id = WEEK_PLAN[weekday(t)]; if (!needsMet(THEMES[id])) id = FALLBACK[id] || 'trade'; return id; }
  // A task nobody could do today is swapped for SPARE when the day begins: a town with nothing left to build or upgrade
  // anywhere is not asked for a build. The day keeps which slots were swapped (day.swap).
  const SPARE = T('launched', 1, 'Launch {n} expedition', 'panel:expeditions');
  function canBuild() {
    try {
      const p = profile();
      for (const id in p.sectors) {
        const st = p.sectors[id];
        if (Meta.canLevel(st)) return true;   /*gr:task*/ // anything below level 3, or a level above it that is open
        for (let r = 0; r < st.grid.length; r++) for (let c = 0; c < st.grid[r].length; c++) if (!st.grid[r][c] && Sim.inPlot(r, c, st)) return true;
      }
      const pl = typeof Meta.plot === 'function' ? Meta.plot() : null;
      return !!(pl && pl.next);
    } catch (e) { return true; }
  }
  const possible = task => task.key !== 'built' || canBuild();
  const taskOf = (D, i) => (D.swap && D.swap[i] ? SPARE : THEMES[D.theme].tasks[i]);
  const goalOf = (task, L) => (task.min ? Math.max(50, Math.round(money(task.min) / 50) * 50) : Math.max(1, Math.round(task.goal + task.per * (L - 1))));

  // ---------------------------------------------------------------- the weekly events (templates)
  // A template: its names, where its points come from (`src`: a counter, points for each unit or one point for `every`
  // units, and the most one day can give, so a big town and a small one meet the same milestones and the days count
  // more than one long session), the five milestones and a needs check. Every daily task claimed adds TASK_EVENT_PTS.
  // The five rewards are the same for every template (MILESTONE_REWARDS).
  const S = (key, pts, cap, every) => ({ key, pts: pts || 1, cap, every: every || 1 });
  const AT = [60, 160, 300, 450, 600];
  const TEMPLATES = [
    { id: 'fair', name: IS_PS ? 'Convoy Week' : 'Trade Fair', icon: 'market', hue: 'amber', at: AT,
      blurb: 'Serve ships all week: every ship served is a point, up to 80 a day.',
      src: [S('served', 1, 80)] },
    { id: 'builders', name: IS_PS ? 'Shipyard Week' : "Builders' Week", icon: 'build', hue: 'amber', at: AT,
      blurb: 'Build and upgrade all week: a finished build is 8 points (up to 40 a day), an upgrade 4 more (up to 16), and every 3 ships served a point (up to 30).',
      src: [S('built', 8, 40), S('upgrades', 4, 16), S('served', 1, 30, 3)] },
    { id: 'explorers', name: IS_PS ? 'Survey Week' : "Explorers' Week", icon: 'expeditions', hue: 'ice', at: AT,
      blurb: 'Send expeditions all week: each one out or home is 10 points (up to 20 a day each), a discovery 5 (up to 10), and every 3 ships served a point (up to 30).',
      src: [S('launched', 10, 20), S('returned', 10, 20), S('discoveries', 5, 10), S('served', 1, 30, 3)] },
    { id: 'colonists', name: 'Colony Week', icon: 'map', hue: 'sage', at: AT, needs: 'colonies',
      blurb: 'Found, supply and collect from colonies all week: a new colony is 30 points, a supply run 12, a tribute 6, and every 3 ships served a point (up to 30 a day).',
      src: [S('colFounded', 30, 30), S('colSupplied', 12, 24), S('colCollects', 6, 36), S('served', 1, 30, 3)] },
  ];
  const MILESTONE_REWARDS = [
    { min: 30, pts: PTS.milestone },
    { goods: 10, pts: PTS.milestone },
    { am: 3, pts: PTS.milestone },
    { min: 90, pts: PTS.milestone },
    { pack: true, am: 5, pts: PTS.milestone },               // a theme pack the player can earn anyway; else 5 Antimatter
  ];
  function templateFor(t) {
    const list = TEMPLATES.filter(x => needsMet(x));
    return list[((weekNo(t) % list.length) + list.length) % list.length];
  }
  const tplById = id => TEMPLATES.find(x => x.id === id) || null;
  // the event points a day has given so far: each source held to its daily share
  const dayEventPts = (tpl, c, base) => tpl.src.reduce((a, s) => a + Math.min(s.cap, Math.floor(delta(c, base, s.key) / s.every) * s.pts), 0);

  // ---------------------------------------------------------------- the season track (free lane)
  // Step s (1..30): every fifth step Antimatter, the last a theme pack (else Antimatter); the rest income, goods or medals.
  const STEP_AM = { 5: 2, 10: 3, 15: 3, 20: 4, 25: 5 };
  function stepReward(s) {
    if (s === STEPS) return { pack: true, am: 6 };
    if (STEP_AM[s]) return { am: STEP_AM[s] };
    const r = s % 5;
    if (r === 2) return { goods: 8 };
    if (r === 4) return battles() ? { medals: 3 } : { min: 30 };
    return { min: 20 + s };
  }
  // ---------------------------------------------------------------- the PAID LANE: the season pass (PASS-1218.md)
  // A second lane beside the free one, step for step, for a player whose account holds this month's pass: the keepsake
  // pass_YYYY_MM, which only the store Worker gives (a server-checked Stripe, Apple or Google purchase; never a flag in
  // the save). Bought mid-season, every step already reached opens at once. Cosmetics and time-savers only: two season
  // Liveries, the season's theme pack (Antimatter where there are no packs or it is owned), hours of income, Muster drives
  // (Battle.rush: the training queue moves on, nothing more) and a little Antimatter, 120 in all, less than the pass's
  // price buys in the Store. Nothing here adds a unit, a level or a stat. The bundle (passplus_YYYY_MM) also moves the
  // track on by PASS_PLUS_STEPS steps, once per month.
  const PASS_PACKS = ['cherry_blossom', 'midnight', 'coral_reef', 'jade', 'candy', 'royal_purple'];   // = workers/shared/season.js PASS_PACKS
  const PASS_PLUS_STEPS = 10, DRIVE_MS = 2 * 3600e3, PASS_PACK_AM = 30;
  const PASS_AM = { 6: 15, 12: 20, 18: 25, 24: 30 };
  const PASS_LIVERY_STEPS = [5, 15], PASS_DRIVE_STEPS = [3, 9, 21, 27], PASS_LONG_STEPS = [10, 20, 25];
  // extra Liveries (Meta._liveryDefs appends them; listed once owned): two per season from the pass, four from the medal shop
  const LV = (id, extra, name, desc, strip, seam, rim, hubCore) => ({ id, extra, name, desc, strip, seam, rim, hubCore });
  const LIVERIES = [
    LV('pass_aurora', 'pass', 'Aurora Crest', 'Green and violet light over pale silver.', '#7FE3B0', '#C9A8FF', '#E6F1FF', '#D8FFEC'),
    LV('pass_ember', 'pass', 'Ember Crown', 'Coal red with a bright gold rim.', '#E0563A', '#FFB347', '#FFD27A', '#FFE2B0'),
    LV('pass_deep', 'pass', 'Deep Tide', 'Ink blue and sea foam.', '#2F6FB8', '#8FE0E0', '#CFEFF5', '#E2FBFF'),
    LV('pass_night', 'pass', 'Nightfall', 'Midnight plates and silver lamps.', '#3A3F6B', '#B8C4FF', '#D7DCF2', '#F0F3FF'),
    LV('pass_verdant', 'pass', 'Verdant Crest', 'Spring green and warm cream.', '#5DBB63', '#E8F5A8', '#F3EED6', '#F6FFD8'),
    LV('pass_royal', 'pass', 'Royal Gold', 'Purple panels and a gold crown.', '#7A4FC2', '#FFD36A', '#FFE7A3', '#FFF1C8'),
    LV('medal_valor', 'medals', 'Valor Red', 'Battle red and white.', '#C8323A', '#FFE0E0', '#F4E9E9', '#FFF0F0'),
    LV('medal_laurel', 'medals', 'Iron Laurel', 'Dark iron and laurel green.', '#4E5A52', '#9FD18A', '#C9D6C4', '#E6F5DE'),
    LV('medal_steel', 'medals', 'Steel Blue', 'Cold steel and a blue seam.', '#7D8DA6', '#8CC8FF', '#D5DFEE', '#EAF3FF'),
    LV('medal_bronze', 'medals', 'Bronze Honour', 'Burnished bronze and amber.', '#A8743A', '#FFC98A', '#E9CDA8', '#FFE6C4'),
  ];
  const PASS_LIVERIES = LIVERIES.filter(l => l.extra === 'pass'), MEDAL_LIVERIES = LIVERIES.filter(l => l.extra === 'medals');
  const monthIndex = key => +key.slice(0, 4) * 12 + (+key.slice(5, 7) - 1);
  const passItem = (key, plus) => `${plus ? 'passplus' : 'pass'}_${key.replace('-', '_')}`;   // = workers/shared/season.js passItem
  const seasonPack = key => PASS_PACKS[monthIndex(key) % PASS_PACKS.length];
  const passLiveryFor = (key, s) => PASS_LIVERIES[(monthIndex(key) * 2 + PASS_LIVERY_STEPS.indexOf(s)) % PASS_LIVERIES.length];
  const ent = id => { try { return typeof Meta !== 'undefined' && Meta && typeof Meta.hasEntitlement === 'function' && !!Meta.hasEntitlement(id); } catch (e) { return false; } };
  const hasPass = key => !!key && ent(passItem(key));
  const DRIVE = () => (IS_PS ? 'Muster drive' : 'Recruit drive');
  function passReward(s, key) {
    if (s === STEPS) return { passPack: true, am: PASS_PACK_AM };
    if (PASS_AM[s]) return { am: PASS_AM[s] };
    if (PASS_LIVERY_STEPS.includes(s)) return { livery: passLiveryFor(key, s).id };
    if (PASS_DRIVE_STEPS.includes(s)) return battles() ? { drives: 1 } : { min: 120 };
    return { min: PASS_LONG_STEPS.includes(s) ? 120 : 60 };
  }
  const PAID_LANE = { skus: ['season_pass', 'season_pass_plus'], plusSteps: PASS_PLUS_STEPS, packs: PASS_PACKS, am: Object.values(PASS_AM).reduce((a, b) => a + b, 0) + PASS_PACK_AM };
  // a Livery for good in this city (the pass's or the medal shop's); false when it was already there
  function giveLivery(id, how) {
    const p = profile(), E = p && p.entitlements; if (!E || !LIVERIES.some(l => l.id === id)) return false;
    if (!Array.isArray(E.liveries)) E.liveries = [];
    if (E.liveries.includes(id)) return false;
    E.liveries.push(id);
    if (Array.isArray(E.history)) E.history.push({ sku: 'livery_' + how, kind: how, livery: id, at: now() });
    return true;
  }
  // The pass's rewards are paid outside the calendar's caps (they are bought, and fixed: PAID_LANE.am Antimatter at most);
  // their own ledger (month.ppaid) says what was paid.
  function payPass(reward, label) {
    const p = profile(), L = p && p.liveops, M = L && L.month; if (!M) return null;
    const led = M.ppaid, out = { credits: 0, am: 0, goods: 0, medals: 0, pack: null, livery: null, drives: 0, capped: false };
    let wantAM = reward.am || 0;
    if (reward.passPack) {
      const id = seasonPack(M.key);
      // /*ps*/ Port Solace's pass was sold with this step paying its Antimatter (PASS_PACK_AM) while it had no packs. It keeps
      // paying exactly that, packs or not, so a pass already bought gives what it was sold with (boss, 2026-12-18).
      if (packsOn() && !IS_PS) { try { const pk = Packs.byId(id); if (pk && !Packs.owned(id) && Packs.grantPass(id, true)) { out.pack = pk.name || id; wantAM = 0; } } catch (e) { /* the Antimatter instead */ } }
    }
    if (reward.livery) { const d = LIVERIES.find(l => l.id === reward.livery); if (d && giveLivery(d.id, 'pass')) out.livery = d.name; else wantAM = 5; }   // already had it: a little Antimatter instead
    if (reward.drives) { L.drives = Math.min(99, (L.drives | 0) + reward.drives); out.drives = reward.drives; led.drives += reward.drives; }
    if (reward.min) { out.credits = money(reward.min); led.min += reward.min; Meta.addCredits(out.credits, 'season pass'); }
    if (wantAM) { out.am = wantAM; led.am += wantAM; Meta.addAM(wantAM, label || 'season pass'); }
    return out;
  }
  // the bundle's steps: once per month, straight onto the track (outside the day's share of points)
  function applyPlus() {
    const L = profile() && profile().liveops, M = L && L.month; if (!M || M.plus || !ent(passItem(M.key, true))) return false;
    M.plus = 1; M.pts = Math.min(STEPS * STEP_PTS, M.pts + PASS_PLUS_STEPS * STEP_PTS);
    return true;
  }
  // a drive spent: the training queue moves on by DRIVE_MS (Battle.rush); nothing when nothing is training
  function useDrive() {
    const L = profile() && profile().liveops; if (!L || !(L.drives > 0)) return { ok: false, why: `No ${DRIVE()} left` };
    if (!battles() || typeof Battle.rush !== 'function') return { ok: false, why: 'Battles are not open' };
    let left = 0; try { left = Battle.trainingLeft(); } catch (e) { left = 0; }
    if (!(left > 0)) return { ok: false, why: 'Nothing is training now' };
    const saved = Battle.rush(DRIVE_MS); if (!(saved > 0)) return { ok: false, why: 'Nothing is training now' };
    L.drives--;
    done(false);
    return { ok: true, saved, left: L.drives };
  }

  // ---------------------------------------------------------------- the MEDAL SHOP: four items a week, for medals
  // For players who never pay: what battles earn (Battle.medals) buys a theme pack to try for three days, a Livery for good,
  // hours of income and a Muster drive. The items turn over with the UTC week (weekNo); each can be bought once a week. Its
  // week key only moves forward, as the calendar's do: a clock set back keeps the shop shut until it catches up, so a week
  // never opens twice. A game without theme packs tries a Livery for three days instead (Port Solace before it had packs).
  const TRIAL_MS = 3 * DAY;
  const SHOP_PRICE = { trial: 15, livery: 60, drive: 12 };   // income: 6 + 6 per hour
  const INCOME_HOURS = [2, 3, 4];
  const shopOpen = () => battlesOpen() && typeof Battle.addMedals === 'function' && unlocked() && ladderOk('medals');
  function trialCandidates() {
    if (packsOn()) { try { return Packs.list().filter(x => !Packs.owned(x.id)).map(x => ({ kind: 'pack', id: x.id, name: x.name })); } catch (e) { return []; } }
    const lv = baseLiveries();
    return lv.filter(l => l.sector && !(typeof Meta !== 'undefined' && Meta.ownsLivery && Meta.ownsLivery(l.id))).map(l => ({ kind: 'livery', id: l.id, name: l.name }));
  }
  function baseLiveries() { try { return typeof Meta !== 'undefined' && Meta && typeof Meta._liveryDefs === 'function' ? Meta._liveryDefs().filter(d => !d.extra) : []; } catch (e) { return []; } }
  function shopItems(t) {
    const n = weekNo(t), out = [];
    const tc = trialCandidates(), tr = tc.length ? tc[n % tc.length] : null;
    out.push(tr ? { slot: 0, kind: 'trial', what: tr.kind, id: tr.id, name: tr.kind === 'pack' ? `${tr.name} pack, 3 days` : `Livery: ${tr.name}, 3 days`, price: SHOP_PRICE.trial }
      : { slot: 0, kind: 'trial', what: packsOn() ? 'pack' : 'livery', id: null, name: packsOn() ? 'Pack trial' : 'Livery trial', price: SHOP_PRICE.trial, none: true });
    const lv = MEDAL_LIVERIES[n % MEDAL_LIVERIES.length];
    out.push({ slot: 1, kind: 'livery', id: lv.id, name: `Livery: ${lv.name}`, price: SHOP_PRICE.livery, owned: !!(profile() && profile().entitlements && Array.isArray(profile().entitlements.liveries) && profile().entitlements.liveries.includes(lv.id)) });
    const h = INCOME_HOURS[n % INCOME_HOURS.length];
    out.push({ slot: 2, kind: 'income', hours: h, name: `${h} hours of income`, price: 6 + 6 * h });
    out.push({ slot: 3, kind: 'drive', name: DRIVE(), price: SHOP_PRICE.drive });
    return out;
  }
  // the shop's week: a later week starts afresh; an earlier one (the clock set back) is shut
  function shopWeek(t) {
    const L = profile() && profile().liveops; if (!L) return null;
    const wk = weekKey(t);
    if (!L.shop || wk > L.shop.key) L.shop = { key: wk, bought: [0, 0, 0, 0] };
    return wk === L.shop.key ? L.shop : null;
  }
  function trialPack() { const L = profile() && profile().liveops, T = L && L.trial, t = now(); return T && T.what === 'pack' && T.from <= t && t < T.until ? T.id : ''; }
  function trialLivery() { const L = profile() && profile().liveops, T = L && L.trial, t = now(); return T && T.what === 'livery' && T.from <= t && t < T.until ? T.id : ''; }
  function medalShop() {
    const t = now(), S = shopOpen() ? shopWeek(t) : null;
    let medals = 0; try { medals = battles() ? Math.floor(Number(Battle.medals) || 0) : 0; } catch (e) { medals = 0; }
    const L = profile() && profile().liveops, T = L && L.trial;
    const items = shopItems(t).map((x, i) => Object.assign(x, { bought: !!(S && S.bought[i]), afford: medals >= x.price }));
    return { open: !!S, shut: shopOpen() && !S, key: weekKey(t), endsAt: weekStart(t) + WEEK, medals, word: bw('medals', 'Medals'), items, drives: (L && L.drives) | 0, driveName: DRIVE(),
      trial: T && T.until > t && T.from <= t ? { what: T.what, id: T.id, until: T.until } : null };
  }
  function buyShop(slot) {
    const t = now(), S = shopOpen() ? shopWeek(t) : null; if (!S) return { ok: false, why: 'The shop is shut' };
    const item = shopItems(t)[slot], L = profile().liveops; if (!item) return { ok: false, why: 'Unknown item' };
    if (S.bought[slot]) return { ok: false, why: 'Bought this week already' };
    if (item.none) return { ok: false, why: 'Nothing to try this week' };
    if (item.kind === 'livery' && item.owned) return { ok: false, why: 'Already yours' };
    const have = Math.floor(Number(Battle.medals) || 0); if (have < item.price) return { ok: false, why: `Needs ${item.price} ${bw('medals', 'medals').toLowerCase()}` };
    Battle.addMedals(-item.price, 'medal shop');
    if (Math.floor(Number(Battle.medals) || 0) !== have - item.price) return { ok: false, why: 'The medals could not be spent' };
    S.bought[slot] = 1;
    const out = { ok: true, item: item.name, credits: 0, drives: 0 };
    if (item.kind === 'trial') {
      L.trial = { what: item.what, id: item.id, from: t, until: t + TRIAL_MS };
      try { if (item.what === 'pack' && typeof Packs.applyTown === 'function') Packs.applyTown(item.id); else if (item.what === 'livery') Meta.setLivery(item.id); } catch (e) { /* wear it from the collection */ }
    } else if (item.kind === 'livery') { giveLivery(item.id, 'medals'); try { Meta.setLivery(item.id); } catch (e) { /* the Liveries shelf */ } }
    else if (item.kind === 'income') { out.credits = money(item.hours * 60); Meta.addCredits(out.credits, 'medal shop'); }
    else if (item.kind === 'drive') { L.drives = Math.min(99, (L.drives | 0) + 1); out.drives = 1; }
    done(false);
    return out;
  }

  // ---------------------------------------------------------------- the save (profile.liveops), defaults only
  const fresh = () => ({ v: 1, day: null, week: null, month: null, sprint: null });
  const ledger = () => ({ min: 0, am: 0, medals: 0, goods: 0 });
  const cleanPassLedger = l => { const o = { min: 0, am: 0, drives: 0 }; if (isObj(l)) for (const k in o) o[k] = num(l[k]); return o; };
  const cleanLedger = l => { const o = ledger(); if (isObj(l)) for (const k in o) o[k] = num(l[k]); return o; };
  const cleanBase = b => { const o = {}; for (const k of COUNTER_KEYS) o[k] = isObj(b) ? num(b[k]) : 0; return o; };
  const bools = (a, n) => { const o = []; for (let i = 0; i < n; i++) o.push(Array.isArray(a) && a[i] ? 1 : 0); return o; };
  const isKey = (s, re) => typeof s === 'string' && re.test(s);
  // Called from Meta._fixup on every load, import and cloud pull. A period that does not read cleanly is dropped and begins
  // again at the next tick; one that does is cleaned so nothing below has to doubt it.
  function fixup(p) {
    const L = isObj(p.liveops) ? p.liveops : (p.liveops = fresh());
    L.v = 1;
    const d = L.day;
    if (!isObj(d) || !isKey(d.key, /^\d{4}-\d{2}-\d{2}$/) || !THEMES[d.theme]) L.day = null;
    else {
      d.base = cleanBase(d.base); d.swap = bools(d.swap, 3); d.goals = [0, 1, 2].map(i => { const t = taskOf(d, i); return int(Array.isArray(d.goals) ? d.goals[i] : 0, 1, 1e12, t.min ? 50 : goalOf(t, 1)); });
      d.prog = d.goals.map((g, i) => int(Array.isArray(d.prog) ? d.prog[i] : 0, 0, g, 0)); d.claimed = bools(d.claimed, 3);
      d.chest = d.chest ? 1 : 0; d.tips = int(d.tips, 0, 1e12, 0); d.ev = int(d.ev, 0, 1e6, 0);
      d.act = isObj(d.act) ? { build: int(d.act.build, 0, PTS_DAY.build, 0), win: int(d.act.win, 0, PTS_DAY.win, 0) } : { build: 0, win: 0 };
      d.pts = int(d.pts, 0, PTS_DAY.all, 0); d.paid = cleanLedger(d.paid);
    }
    const w = L.week;
    if (!isObj(w) || !isKey(w.key, /^\d{4}-\d{2}-\d{2}$/) || !tplById(w.tpl)) L.week = null;
    else {
      w.banked = int(w.banked, 0, 1e6, 0); w.extra = int(w.extra, 0, 1e6, 0);
      w.prog = int(w.prog, 0, 1e6, 0); w.claimed = bools(w.claimed, 5); w.paid = cleanLedger(w.paid);
    }
    const m = L.month;
    if (!isObj(m) || !isKey(m.key, /^\d{4}-\d{2}$/)) L.month = null;
    else {
      m.pts = int(m.pts, 0, STEPS * STEP_PTS, 0); m.claimed = bools(m.claimed, STEPS); m.paid = cleanLedger(m.paid); m.amAll = int(m.amAll, 0, 1e6, 0);
      m.prem = bools(m.prem, STEPS); m.plus = m.plus ? 1 : 0; m.ppaid = cleanPassLedger(m.ppaid);
    }
    const s = L.shop;
    if (!isObj(s) || !isKey(s.key, /^\d{4}-\d{2}-\d{2}$/)) delete L.shop; else s.bought = bools(s.bought, 4);
    const tr = L.trial;
    if (!isObj(tr) || (tr.what !== 'pack' && tr.what !== 'livery') || typeof tr.id !== 'string' || !(num(tr.from) > 0) || !(num(tr.until) > num(tr.from)) || num(tr.until) - num(tr.from) > TRIAL_MS) delete L.trial;
    L.drives = int(L.drives, 0, 99, 0);
    const sp = L.sprint;
    if (!isObj(sp) || !isKey(sp.key, /^\d{4}-\d{2}-\d{2}$/)) L.sprint = null;
    else {
      sp.starts = int(sp.starts, 0, SPRINT.perDay, 0); sp.paid = cleanLedger(sp.paid);
      const r = sp.run;
      if (!isObj(r) || !(num(r.start) > 0)) sp.run = null;
      else {
        r.start = num(r.start); r.end = r.start + SPRINT.ms; r.seed = int(r.seed, 0, 4294967295, 1); r.goal = int(r.goal, 1, 1e6, SPRINT.base);
        r.prog = int(r.prog, 0, r.goal, 0); r.seen = num(r.seen); r.last = Math.min(r.end, Math.max(r.start, num(r.last)));
        r.done = r.done ? 1 : 0; r.at = r.done ? Math.min(r.end, Math.max(r.start, num(r.at))) : 0; r.place = r.done ? int(r.place, 1, SPRINT.rivals + 1, SPRINT.rivals + 1) : 0;
        r.claimed = r.claimed ? 1 : 0;
      }
    }
    return L;
  }

  // ---------------------------------------------------------------- paying a reward, within the caps
  function hoursToMoney(hours) {
    if (!(hours > 0)) return 0;
    if (typeof Store !== 'undefined' && Store && typeof Store.hoursToMoney === 'function') return Store.hoursToMoney(hours);
    let mul = 1; try { if (typeof Sim !== 'undefined' && typeof Sim.priceMul === 'function') mul = Number(Sim.priceMul()) || 1; } catch (e) { mul = 1; }
    return Math.round(Math.max(hours * 60 * (Number(Meta.totalRate()) || 0), hours * 5000 * mul));
  }
  const money = min => (min > 0 ? Math.max(1, hoursToMoney(min / 60)) : 0);
  const pickPack = () => {
    if (!packsOn()) return null;
    try { return Packs.list().find(x => x.source === 'reward' && x.earn && !Packs.owned(x.id)) || null; } catch (e) { return null; }
  };
  // `scope` is the period the reward belongs to ('day', 'week', 'month'): its caps and its ledger. Returns what was paid.
  // reward: { min (minutes of income), cr (money, counted against the minutes at today's rate), am, goods, medals, pack, pts, double }
  function pay(reward, scope, label) {
    const p = profile(), L = p && p.liveops; if (!p || !L) return null;
    const per = scope === 'day' ? L.day : scope === 'week' ? L.week : scope === 'sprint' ? L.sprint : L.month, cap = CAPS[scope], led = per.paid, M = L.month;
    const room = k => Math.max(0, (cap[k] || 0) - (led[k] || 0));
    const out = { credits: 0, am: 0, goods: 0, medals: 0, pack: null, capped: false };
    let wantAM = reward.am || 0;
    if (reward.pack) { const pk = pickPack(); if (pk) { try { if (Packs.grant(pk.id, label || 'the calendar', true)) { out.pack = pk.name || pk.id; wantAM = 0; } } catch (e) { /* the Antimatter instead */ } } }
    if (reward.min) {
      let min = reward.min * (reward.double ? 2 : 1); const r = Math.min(min, room('min')); if (r < min) out.capped = true; min = r;
      if (min > 0) { out.credits = money(min); led.min += min; Meta.addCredits(out.credits, 'calendar'); }
    }
    if (reward.cr) {
      const perMin = Math.max(1, money(1)), r = Math.min(reward.cr, Math.floor(room('min') * perMin)); if (r < reward.cr) out.capped = true;
      if (r > 0) { out.credits += r; led.min += r / perMin; Meta.addCredits(r, 'calendar'); }
    }
    if (wantAM) {
      const allRoom = M ? Math.max(0, CAP_AM_MONTH_ALL - M.amAll) : 0, a = Math.min(wantAM, room('am'), allRoom);
      if (a < wantAM) out.capped = true;
      if (a > 0) { out.am = a; led.am += a; if (M) M.amAll += a; Meta.addAM(a, 'calendar'); }
    }
    if (reward.goods) {
      const g = Math.min(reward.goods, room('goods')); if (g < reward.goods) out.capped = true;
      if (g > 0 && Sim.state && typeof Meta._crate === 'function') { const crate = Meta._crate(g); led.goods += g; out.goods = g; out.crate = crate; if (typeof Meta._syncWallet === 'function') Meta._syncWallet(); }
    }
    if (reward.medals) {
      if (battles() && typeof Battle.addMedals === 'function') {
        const m = Math.min(reward.medals, room('medals')); if (m < reward.medals) out.capped = true;
        if (m > 0) { Battle.addMedals(m); led.medals += m; out.medals = m; }
      } else { const min = Math.min(10 * reward.medals, room('min')); if (min > 0) { const c = money(min); led.min += min; out.credits += c; Meta.addCredits(c, 'calendar'); } }
    }
    if (reward.pts) addPts(reward.pts, scope === 'week' ? 'week' : 'day');
    return out;
  }
  // Season points: what the day gives is held to PTS_DAY.all; milestone points (scope 'week') are not, being few.
  function addPts(n, scope) {
    const L = profile().liveops, M = L.month, D = L.day; if (!M || !(n > 0)) return 0;
    let a = n;
    if (scope !== 'week' && D) { a = Math.max(0, Math.min(a, PTS_DAY.all - D.pts)); D.pts += a; }
    a = Math.max(0, Math.min(a, STEPS * STEP_PTS - M.pts));
    M.pts += a;
    return a;
  }
  const say = (msg, cls) => { try { if (Sim.state) Sim.log(msg, cls || 'good'); } catch (e) { /* no log */ } };
  const emit = data => { try { Sim.emit('liveops', data || {}); } catch (e) { /* no listeners */ } };

  // ---------------------------------------------------------------- periods: begin, settle (pay what was earned and left), roll
  function newDay(t, c) {
    const theme = themeFor(t), def = THEMES[theme], L = townLevel(), base = cleanBase(c), p = profile();
    if (p && p.daily && num(p.daily.lastClaimAt) >= dayStart(t) && base.dailies > 0) base.dailies--;   // a daily reward claimed earlier this UTC day counts for today
    const swap = def.tasks.map(x => (possible(x) ? 0 : 1)), D = { theme, swap };
    return { key: dayKey(t), theme, swap, base, goals: [0, 1, 2].map(i => goalOf(taskOf(D, i), L)), prog: [0, 0, 0], claimed: [0, 0, 0], chest: 0, tips: 0, ev: 0, act: { build: 0, win: 0 }, pts: 0, paid: ledger() };
  }
  function newWeek(t) { return { key: weekKey(t), tpl: templateFor(t).id, banked: 0, extra: 0, prog: 0, claimed: [0, 0, 0, 0, 0], paid: ledger() }; }
  function newMonth(t) { return { key: monthKey(t), pts: 0, claimed: bools(null, STEPS), paid: ledger(), amAll: 0, prem: bools(null, STEPS), plus: 0, ppaid: cleanPassLedger(null) }; }
  // what was done and not claimed when a period ends is paid then, quietly (one line in the log), never lost
  function settleDay() {
    const L = profile().liveops, D = L.day; if (!D) return 0;
    let n = 0;
    D.goals.forEach((g, i) => { if (!D.claimed[i] && D.prog[i] >= g) { claimTask(i, true); n++; } });
    if (!D.chest && D.claimed.every(Boolean)) { claimChest(true); n++; }
    if (L.week && D.key >= L.week.key) { L.week.banked += D.ev; D.ev = 0; L.week.prog = L.week.banked + L.week.extra; }   // the day's event points stay in its week
    return n;
  }
  function settleWeek() { const W = profile().liveops.week; if (!W) return 0; let n = 0; milestones().forEach((m, i) => { if (m.reached && !m.claimed) { claimMilestone(i, true); n++; } }); return n; }
  function settleMonth() {
    const M = profile().liveops.month; if (!M) return 0; let n = 0;
    for (let s = 1; s <= STEPS; s++) if (!M.claimed[s - 1] && M.pts >= s * STEP_PTS) { claimStep(s, true); n++; }
    if (hasPass(M.key)) for (let s = 1; s <= STEPS; s++) if (!M.prem[s - 1] && M.pts >= s * STEP_PTS) { claimPass(s, true); n++; }
    return n;
  }
  // Keys only move forward: a clock set back keeps the period it has (nothing opens twice).
  function roll(t, c) {
    const L = profile().liveops, dk = dayKey(t), wk = weekKey(t), mk = monthKey(t);
    let settled = 0, changed = false;
    if (L.day && dk > L.day.key) { settled += settleDay(); L.day = null; }
    if (L.week && wk > L.week.key) { settled += settleWeek(); L.week = null; }
    if (L.month && mk > L.month.key) { settled += settleMonth(); L.month = null; }
    if (L.sprint && dk > L.sprint.key) { settled += settleSprint(); L.sprint.key = dk; L.sprint.starts = 0; L.sprint.paid = ledger(); changed = true; }   // a race under way runs on
    if (!L.month) { L.month = newMonth(t); changed = true; }
    if (!L.week) { L.week = newWeek(t); changed = true; }
    if (!L.day) { L.day = newDay(t, c); changed = true; }
    if (settled) say(`Events: ${settled} reward${settled === 1 ? '' : 's'} you had earned and not claimed ${settled === 1 ? 'was' : 'were'} paid.`);
    return changed || settled > 0;
  }

  // ---------------------------------------------------------------- progress, bonuses and points from play
  function unlocked() { const p = profile(); return !!p && ((p.rank && p.rank.level) || 1) >= UNLOCK_RANK && ladderOk('events'); }
  function measure(D, c, i) {
    const task = taskOf(D, i);
    if (task.key === 'stars') { try { return battles() && typeof Battle.daily === 'function' ? num(Battle.daily().stars) : 0; } catch (e) { return 0; } }   // battle.js counts the UTC day's stars itself
    return delta(c, D.base, task.key);
  }
  function tipDue(def, D, c) {
    const tp = def.tip, d = delta(c, D.base, tp.key);
    if (tp.pct) return Math.min(Math.floor(d * tp.pct / 100), money(tp.max));        // money owed so far today
    return Math.min(tp.max, Math.floor(d / tp.every));                               // times owed so far today
  }
  function evaluate(t) {
    const p = profile(); if (!p || !p.liveops || typeof Sim === 'undefined' || !Sim.state || !unlocked()) return false;
    const c = counters(p);
    let changed = roll(t, c);
    if (sprintStep(t, c)) changed = true;
    const L = p.liveops, D = L.day, W = L.week, def = THEMES[D.theme];
    if (dayKey(t) !== D.key) return changed;                         // the clock is behind the stored day: nothing counts until it catches up
    if (applyPlus()) changed = true;                                  // the bundle's steps, once this month
    D.goals.forEach((g, i) => { const v = Math.min(g, measure(D, c, i)); if (v > D.prog[i]) { D.prog[i] = v; changed = true; } });
    // the day's bonus, as the play happens
    if (def.tip) {
      const due = tipDue(def, D, c);
      if (due > D.tips) {
        const n = due - D.tips; D.tips = due;
        const got = pay(def.tip.pct ? { cr: n } : def.tip.medals ? { medals: n * def.tip.medals } : { min: n * def.tip.min }, 'day', def.name);
        if (got && got.credits >= 1) say(`${def.name} bonus: +${fmt(got.credits)} credits.`);
        else if (got && got.medals) say(`${def.name} bonus: +${got.medals} ${bw('medals', 'medals').toLowerCase()}.`);
        changed = true;
      }
    }
    // season points from builds and wins, held to their daily share
    const b = Math.min(PTS_DAY.build, delta(c, D.base, 'built') * PTS.build), w = Math.min(PTS_DAY.win, delta(c, D.base, 'wins') * PTS.win);
    if (b > D.act.build) { addPts(b - D.act.build, 'day'); D.act.build = b; changed = true; }
    if (w > D.act.win) { addPts(w - D.act.win, 'day'); D.act.win = w; changed = true; }
    // the week's event points from today's play
    if (W.key <= D.key) {
      const ev = dayEventPts(tplById(W.tpl), c, D.base);
      if (ev > D.ev) { D.ev = ev; changed = true; }
      const v = W.banked + D.ev + W.extra; if (v !== W.prog) { W.prog = v; changed = true; }
    }
    return changed;
  }
  let lastEval = 0, lastClaimable = -1;
  function tick(t) {
    t = t || now();
    if (t - lastEval < 2000 && t >= lastEval) return;
    lastEval = t;
    if (evaluate(t)) { if (typeof Meta._dirty === 'function') Meta._dirty(); }
    const n = claimable(); if (n !== lastClaimable) { lastClaimable = n; emit({ claimable: n }); }
  }

  // ---------------------------------------------------------------- claims (the Events tab's buttons; settle* at a period's end)
  function claimTask(i, quiet) {
    const L = profile() && profile().liveops, D = L && L.day; if (!D || !unlocked()) return null;
    if (D.claimed[i] || !(D.prog[i] >= D.goals[i])) return null;
    D.claimed[i] = 1;
    const def = THEMES[D.theme], got = pay(Object.assign({}, TASK_REWARD, def.double ? { double: true } : {}), 'day', def.name);
    if (L.week) { L.week.extra += TASK_EVENT_PTS; L.week.prog += TASK_EVENT_PTS; }
    done(quiet);
    return got;
  }
  function claimChest(quiet) {
    const L = profile() && profile().liveops, D = L && L.day; if (!D || D.chest || !D.claimed.every(Boolean)) return null;
    D.chest = 1;
    const got = pay(CHEST, 'day', THEMES[D.theme].name);
    done(quiet);
    return got;
  }
  function milestones() {
    const L = profile() && profile().liveops, W = L && L.week; if (!W) return [];
    return tplById(W.tpl).at.map((at, i) => ({ i, at, reward: MILESTONE_REWARDS[i], reached: W.prog >= at, claimed: !!W.claimed[i] }));
  }
  function claimMilestone(i, quiet) {
    const L = profile() && profile().liveops, W = L && L.week, m = milestones()[i]; if (!W || !m || !m.reached || m.claimed) return null;
    W.claimed[i] = 1;
    const got = pay(m.reward, 'week', tplById(W.tpl).name);
    done(quiet);
    return got;
  }
  function claimStep(s, quiet) {
    const L = profile() && profile().liveops, M = L && L.month; if (!M || s < 1 || s > STEPS || M.claimed[s - 1] || M.pts < s * STEP_PTS) return null;
    M.claimed[s - 1] = 1;
    const got = pay(stepReward(s), 'month', IS_PS ? 'the Commission Track' : 'the season track');
    done(quiet);
    return got;
  }
  // the premium lane's step s: only with this month's pass (a keepsake from the store Worker), once
  function claimPass(s, quiet) {
    const L = profile() && profile().liveops, M = L && L.month; if (!M || s < 1 || s > STEPS || M.prem[s - 1] || M.pts < s * STEP_PTS || !hasPass(M.key)) return null;
    M.prem[s - 1] = 1;
    const got = payPass(passReward(s, M.key), 'season pass');
    done(quiet);
    return got;
  }
  // every reward waiting, in one press
  function claimAll() {
    const out = { credits: 0, am: 0, goods: 0, medals: 0, packs: [], n: 0, capped: false };
    const add = g => { if (!g) return; out.n++; out.credits += g.credits || 0; out.am += g.am || 0; out.goods += g.goods || 0; out.medals += g.medals || 0; if (g.pack) out.packs.push(g.pack); if (g.livery) (out.liveries = out.liveries || []).push(g.livery); if (g.drives) out.drives = (out.drives || 0) + g.drives; if (g.capped) out.capped = true; };
    const L = profile() && profile().liveops; if (!L) return out;
    const D = L.day;
    if (D) { D.goals.forEach((g, i) => { if (!D.claimed[i] && D.prog[i] >= g) add(claimTask(i, true)); }); if (!D.chest && D.claimed.every(Boolean)) add(claimChest(true)); }
    milestones().forEach((m, i) => { if (m.reached && !m.claimed) add(claimMilestone(i, true)); });
    const M = L.month;
    if (M && ladderOk('season')) for (let s = 1; s <= STEPS; s++) if (!M.claimed[s - 1] && M.pts >= s * STEP_PTS) add(claimStep(s, true));
    if (M && ladderOk('season') && hasPass(M.key)) for (let s = 1; s <= STEPS; s++) if (!M.prem[s - 1] && M.pts >= s * STEP_PTS) add(claimPass(s, true));
    if (sprintReady()) add(claimSprint(true));
    if (out.n) done(false);
    return out;
  }
  function done(quiet) {
    if (typeof Meta._dirty === 'function') Meta._dirty();
    if (!quiet) { try { Meta.save(); } catch (e) { /* the autosave will */ } lastClaimable = -1; emit({ claimed: true }); }
  }

  // ---------------------------------------------------------------- the sprint race
  // A seeded race: the seed comes from the UTC day and the start's number, never Math.random (the pacing bot's seeds stay put).
  const hash = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
  const lcg = seed => { let a = seed >>> 0 || 1; return () => { a = (Math.imul(a, 1664525) + 1013904223) >>> 0; return a / 4294967296; }; };
  const sprintGoal = lvl => SPRINT.base + SPRINT.per * (Math.max(1, Math.min(5, lvl)) - 1);
  // the five computer towns: a name and the moment each reaches the goal (some never do within the two hours)
  function rivalsOf(r) {
    const rnd = lcg(r.seed), names = RIVAL_NAMES.slice();
    for (let i = names.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); const x = names[i]; names[i] = names[j]; names[j] = x; }
    return SPRINT_PACE.map((f, i) => { const k = f + (rnd() - 0.5) * 0.16; return { name: names[i], finishAt: r.start + Math.round(k * SPRINT.ms) }; });
  }
  const rivalProg = (r, x, t) => Math.max(0, Math.min(r.goal, Math.floor(r.goal * (Math.min(t, r.end) - r.start) / Math.max(1, x.finishAt - r.start))));
  // where the player stands at the finish (or at the end): every town that finished first, or got further, is ahead
  function placeOf(r, at) {
    const reached = r.prog >= r.goal;
    return 1 + rivalsOf(r).filter(x => (reached ? x.finishAt < at : x.finishAt <= r.end || rivalProg(r, x, r.end) > r.prog)).length;
  }
  const sprintRow = t => { const L = profile().liveops; if (!L.sprint) L.sprint = { key: dayKey(t), starts: 0, paid: ledger(), run: null }; return L.sprint; };
  // Each tick: the ships served since the last tick count for the part of the time between the two ticks that lies inside the
  // race, and at most `gap` of it: in full when the ticks are close together, in proportion across a longer gap (a throttled
  // background tab ticks about once a minute), next to nothing across a clock moved on by hours.
  const sprintCredit = (d, from, to, end) => {
    if (!(d > 0) || from >= end) return 0;
    const span = to - from; if (span <= 0) return d;
    return Math.min(d, Math.round(d * Math.min(SPRINT.gap, Math.min(to, end) - from) / span));
  };
  function sprintStep(t, c) {
    const L = profile().liveops, s = L.sprint, r = s && s.run; if (!r || r.done) return false;
    const served = c.served, d = Math.max(0, served - r.seen);
    r.seen = served;
    if (t < r.last) return d > 0;                                     // the clock went back: nothing counts until it passes the last moment seen
    const got = sprintCredit(d, r.last, t, r.end);
    let changed = d > 0;
    if (got > 0 && r.prog < r.goal) { r.prog = Math.min(r.goal, r.prog + got); changed = true; }
    if (r.prog >= r.goal) { r.done = 1; r.at = Math.min(t, r.end); r.place = placeOf(r, r.at); finished(r); return true; }
    if (t >= r.end) { r.done = 1; r.at = r.end; r.place = placeOf(r, r.end); finished(r); return true; }   // a jump past the end settles with what was counted
    if (t > r.last) { r.last = t; changed = true; }
    return changed;
  }
  function finished(r) {
    const W = profile().liveops.week;
    if (r.prog >= r.goal && W) { W.extra += TASK_EVENT_PTS; W.prog += TASK_EVENT_PTS; }   // a race run to the end moves the week's event too
    say(r.prog >= r.goal ? `Sprint race: you finished ${ordinal(r.place)}.` : `Sprint race over: ${ordinal(r.place)} with ${fmt(r.prog)} of ${fmt(r.goal)}.`);
    lastClaimable = -1;
  }
  const ordinal = n => n + (n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th');
  const prizeOf = r => (r && r.done && r.prog > 0 ? SPRINT_PRIZES[Math.max(1, Math.min(SPRINT_PRIZES.length, r.place)) - 1] : null);
  function sprintReady() { const L = profile() && profile().liveops, r = L && L.sprint && L.sprint.run; return !!(r && r.done && !r.claimed && prizeOf(r) && unlocked() && ladderOk('sprint')); }
  function claimSprint(quiet) {
    const L = profile() && profile().liveops, s = L && L.sprint, r = s && s.run; if (!r || !r.done || r.claimed) return null;
    r.claimed = 1;
    const pz = prizeOf(r); if (!pz) { done(quiet); return null; }
    const got = pay(pz, 'sprint', 'the sprint race');
    done(quiet);
    return got;
  }
  // a prize left unclaimed is paid when the day ends or the next race starts, never lost
  function settleSprint() { return sprintReady() && claimSprint(true) ? 1 : 0; }
  function canSprint(t) {
    t = t || now();
    const L = profile() && profile().liveops; if (!L || !unlocked() || !ladderOk('sprint')) return { ok: false, why: 'locked' };
    const s = L.sprint, r = s && s.run;
    if (r && !r.done) return { ok: false, why: 'running' };
    if (s && s.key === dayKey(t) && s.starts >= SPRINT.perDay) return { ok: false, why: 'used' };
    if (s && dayKey(t) < s.key) return { ok: false, why: 'clock' };     // the clock is behind the stored day
    return { ok: true };
  }
  function startSprint() {
    const t = now(), ok = canSprint(t); if (!ok.ok) return ok;
    const p = profile(); if (!p.liveops.day) evaluate(t);
    let s = sprintRow(t);
    if (s.key !== dayKey(t)) { settleSprint(); s.key = dayKey(t); s.starts = 0; s.paid = ledger(); }
    else settleSprint();
    s.starts++;
    s.run = { start: t, end: t + SPRINT.ms, seed: hash(`${s.key}#${s.starts}#${(p.playerId || '')}`) || 1, goal: sprintGoal(townLevel()), prog: 0, seen: counters(p).served, last: t, done: 0, at: 0, place: 0, claimed: 0 };
    lastEval = 0; done(false);
    return { ok: true, goal: s.run.goal, endsAt: s.run.end };
  }
  // the Events tab's race card
  function sprint() {
    const L = profile() && profile().liveops; if (!L || !ladderOk('sprint')) return null;
    const t = now(), s = L.sprint, r = s && s.run, key = dayKey(t), used = s && s.key === key ? s.starts : 0;
    const out = { perDay: SPRINT.perDay, left: Math.max(0, SPRINT.perDay - used), hours: SPRINT.ms / 3600e3, goal: sprintGoal(townLevel()), prizes: SPRINT_PRIZES, caps: CAPS.sprint,
      paid: s ? Object.assign({}, s.paid) : ledger(), resetsAt: dayStart(t) + DAY, can: canSprint(t), run: null };
    if (r) {
      const at = r.done ? r.at : Math.max(r.start, Math.min(t, r.end));
      const field = rivalsOf(r).map(x => ({ name: x.name, computer: true, prog: rivalProg(r, x, at), done: x.finishAt <= at }));
      field.push({ name: 'You', you: true, prog: r.prog, done: r.prog >= r.goal });
      field.sort((a, b) => b.prog - a.prog || (a.you ? -1 : b.you ? 1 : 0));
      out.run = { start: r.start, endsAt: r.end, goal: r.goal, prog: r.prog, done: !!r.done, place: r.place, placeText: r.place ? ordinal(r.place) : '', claimed: !!r.claimed,
        prize: prizeOf(r), ready: sprintReady(), field, finishedAt: r.at };
    }
    return out;
  }

  // ---------------------------------------------------------------- read model (the Events tab, the HUD, tests)
  function claimable() {
    const L = profile() && profile().liveops; if (!L || !L.day || !unlocked()) return 0;
    const D = L.day, M = L.month; let n = 0;
    D.goals.forEach((g, i) => { if (!D.claimed[i] && D.prog[i] >= g) n++; });
    if (!D.chest && D.claimed.every(Boolean)) n++;
    n += milestones().filter(m => m.reached && !m.claimed).length;
    if (M && ladderOk('season')) for (let s = 1; s <= STEPS; s++) if (!M.claimed[s - 1] && M.pts >= s * STEP_PTS) n++;
    if (M && ladderOk('season') && hasPass(M.key)) for (let s = 1; s <= STEPS; s++) if (!M.prem[s - 1] && M.pts >= s * STEP_PTS) n++;
    if (sprintReady()) n++;
    return n;
  }
  const fill = (text, n) => { const t = text.replace('{n}', fmt(n)); return n === 1 ? t.replace(/(^|\s)1 ([A-Za-z]+)s(?=\s|$)/, '$11 $2') : t; };   // '1 ships' reads '1 ship', in any world's word
  function today() {
    const L = profile() && profile().liveops, D = L && L.day; if (!D) return null;
    const def = THEMES[D.theme], medal = bw('medals', 'medals').toLowerCase().replace(/s$/, '');
    const tasks = [0, 1, 2].map(i => taskOf(D, i)).map((x, i) => ({ i, key: x.key, text: fill(x.text.replace('battles', bw('battles', 'battles').toLowerCase()), D.goals[i]), goal: D.goals[i], progress: D.prog[i], done: D.prog[i] >= D.goals[i], claimed: !!D.claimed[i], go: x.go,
      reward: { min: TASK_REWARD.min * (def.double ? 2 : 1), pts: TASK_REWARD.pts } }));
    return { key: D.key, theme: D.theme, name: def.name, icon: def.icon, hue: def.hue, bonus: def.bonus.replace(/\bmedal\b/, medal), tasks,
      chest: { reward: CHEST, ready: !D.chest && D.claimed.every(Boolean), claimed: !!D.chest }, tips: D.tips, tip: def.tip || null,
      endsAt: Date.parse(D.key + 'T00:00:00Z') + DAY, paid: Object.assign({}, D.paid), caps: CAPS.day, pts: D.pts, ptsCap: PTS_DAY.all, perTask: TASK_EVENT_PTS };
  }
  function week() {
    const L = profile() && profile().liveops, W = L && L.week; if (!W) return null;
    const tpl = tplById(W.tpl), ms = milestones();
    return { key: W.key, id: tpl.id, name: tpl.name, blurb: tpl.blurb, icon: tpl.icon, hue: tpl.hue, points: W.prog, extra: W.extra, perTask: TASK_EVENT_PTS, milestones: ms, goal: ms.length ? ms[ms.length - 1].at : 0,
      endsAt: Date.parse(W.key + 'T00:00:00Z') + WEEK, paid: Object.assign({}, W.paid), caps: CAPS.week };
  }
  function season() {
    const L = profile() && profile().liveops, M = L && L.month; if (!M) return null;
    const step = Math.min(STEPS, Math.floor(M.pts / STEP_PTS));
    const owned = hasPass(M.key);
    const steps = []; for (let s = 1; s <= STEPS; s++) steps.push({ s, at: s * STEP_PTS, reward: stepReward(s), reached: M.pts >= s * STEP_PTS, claimed: !!M.claimed[s - 1], pass: passReward(s, M.key), passClaimed: !!M.prem[s - 1] });
    let endsAt = monthEnd(Date.parse(M.key + '-01T00:00:00Z'));
    try { if (battles() && typeof Battle.seasonEnd === 'function') { const e = Battle.seasonEnd(); if (e > now() && monthKey(e - 1) === M.key) endsAt = e; } } catch (e) { /* the month's end */ }
    return { key: M.key, name: IS_PS ? 'Commission Track' : 'Season track', month: MONTHS[+M.key.slice(5, 7) - 1] || '', points: M.pts, step, steps, stepPts: STEP_PTS, total: STEPS, endsAt,
      sources: PTS, daily: PTS_DAY, paid: Object.assign({}, M.paid), caps: CAPS.month, amAll: M.amAll, amAllCap: CAP_AM_MONTH_ALL, battles: battles(), paidLane: PAID_LANE,
      pass: { owned, plus: !!M.plus, plusOwned: ent(passItem(M.key, true)), item: passItem(M.key), pack: seasonPack(M.key), packName: passPackName(M.key), liveries: PASS_LIVERY_STEPS.map(s => passLiveryFor(M.key, s).name), paid: Object.assign({}, M.ppaid), drives: (L.drives | 0), driveName: DRIVE() } };
  }
  function passPackName(key) {
    if (!packsOn() || IS_PS) return null;   /*ps*/ // the pass's last step stays its Antimatter in Port Solace (payPass)
    try { const p = Packs.byId(seasonPack(key)); return p && !Packs.owned(p.id) ? p.name : null; } catch (e) { return null; }
  }

  // Antimatter paid from outside the calendar's own rewards (the picture of the week, puzzle.js): counted in the month's
  // CAP_AM_MONTH_ALL as the sprint's is. Pays what the cap leaves (0 to n) and returns it.
  function takeAM(n, reason) {
    const want = Math.max(0, Math.floor(Number(n) || 0)); if (!want) return 0;
    const p = profile(), L = p && p.liveops, t = now();
    if (L && L.month && monthKey(t) > L.month.key) roll(t, counters(p));   // a new month first, so its cap is the one used
    const M = L && L.month ? L.month : null;                            // a clock set back keeps the month it has (keys only move forward)
    const a = M ? Math.min(want, Math.max(0, CAP_AM_MONTH_ALL - M.amAll)) : want;
    if (a > 0) { if (M) M.amAll += a; Meta.addAM(a, reason || 'calendar'); }
    return a;
  }

  return {
    on: true, IS_PS, fixup, tick, evaluate, unlocked, UNLOCK_RANK, takeAM,
    today, week, season, claimable, claimTask, claimChest, claimMilestone, claimStep, claimAll, money,
    claimPass, useDrive, medalShop, buyShop, trialPack, trialLivery, LIVERIES, hasPass: () => { const M = profile() && profile().liveops && profile().liveops.month; return !!M && hasPass(M.key); },
    sprint, startSprint, claimSprint, canSprint, SPRINT, SPRINT_PRIZES, rivalsOf,
    packFor: () => { const x = pickPack(); return x ? x.name : null; },   // the pack a pack reward would give now, by name (else its Antimatter)
    // tests and tools
    THEMES, TEMPLATES, WEEK_PLAN, CAPS, CAP_AM_MONTH_ALL, PTS, PTS_DAY, STEPS, STEP_PTS, MILESTONE_REWARDS, PAID_LANE,
    stepReward, passReward, passItem, seasonPack, shopItems, PASS_PACKS, PASS_PLUS_STEPS, DRIVE_MS, TRIAL_MS, themeFor, templateFor, counters, coloniesOpen, battlesOpen,
    keys: t => ({ day: dayKey(t), week: weekKey(t), month: monthKey(t), weekday: weekday(t), weekNo: weekNo(t), monthEnd: monthEnd(t), weekEnd: weekStart(t) + WEEK, dayEnd: dayStart(t) + DAY }),
    _reset() { lastEval = 0; lastClaimable = -1; },
  };
})();
