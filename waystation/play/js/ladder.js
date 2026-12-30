// ============================================================
// BUILD THE AGES — js/ladder.js: the unlock ladder (LADDER.md). One new system at a time, nothing new in a first session.
// The same file serves the seven worlds (platform/play/js) and Port Solace (waystation/play/js). Wording is Port Solace's;
// each world's build rewrites it through its lexicon (tools/build-game.mjs), like panels.js.
//
// Every later system (Events, the Collection, battles, colonies, the Resort, leagues...) keeps its own rule for
// when it may open: a commander rank, a station level, a second sector. The ladder adds, for the player:
//   1. nothing new in a player's first session: a system whose rule is met then waits for the next session;
//   2. at most one new system in a session: the next one waits for a later session, and arrives at its level-up or rank-up
//      (or when the session starts, if it became due while the player was away);
//   3. a system not yet shown has no button, row, tab, notice or locked teaser: each system's own gate asks Ladder.ok(id).
// STEPS is the reveal order. Each entry has a step of its own (a rank, a station level or a sector count) that no other entry
// has, so two systems are never due at the same level-up: tools/ladder-check.mjs proves that from this file and from the
// running game, in all eight games.
// A system introduces itself either with its own card or notice (own: true: battles, colonies, the Resort, leagues) or with
// the ladder's one short card; either way its way in carries a "new" dot until it is first opened.
// The ladder paces NEW towns only. A save from before the ladder keeps everything release 1221 let it see, by 1221's own
// rules and by what the save holds (a pass, a pack, a resort, a league), shown quietly at its first load: no card, no dot.
// Owning any pack shows the Collection quietly whatever the rank (a pack bought or won must be findable).
// Look inside is not a step: it is part of the base game (BASE below), open from the first building of a first session, with
// no card, and it never takes a session's one reveal.
// Nothing here touches the economy: a held system simply has not opened yet (economy tests run without this file).
//
// Save: profile.ladder = { v, n (sessions counted), at (last time the game was on screen), shown {id: ms}, fresh {id: 1},
//       rev (the session that showed something), revAt (ms), hold (the session held while a welcome-back gift waits),
//       old (1: migrated from a save older than the ladder) }
// A session: the town on screen after GAP_MS without the player's touch (away, or the page idle); the clock going back
// past the last stamp (a device clock that was ahead) starts one too, so the count never freezes.
// Exports (global): Ladder { on, STEPS, BASE, GAP_MS, ok(id), due(id), next(), firstSession(), quietSession(), lastShown(), recent(ms), since(), rules1221(p, w),
//                            tick(now), seen(id), dot(panel), list(), install(ui), step(entry) }
// ============================================================
'use strict';

const Ladder = (() => {
  const GAP_MS = 30 * 60e3;                    // a new session: a start (or a return to the tab) this long after the last one
  // the other files' globals are classic-script consts (not properties of window), so each is read by its own name
  /* global LiveOps, Packs, Battle, Puzzle, Colonies, Tourism, Specialty, Leagues, Meta, Sim, UI, Tutorial, Overlays */
  const REF = {
    LiveOps: () => (typeof LiveOps !== 'undefined' ? LiveOps : null),
    Packs: () => (typeof Packs !== 'undefined' ? Packs : null), Battle: () => (typeof Battle !== 'undefined' ? Battle : null),
    Puzzle: () => (typeof Puzzle !== 'undefined' ? Puzzle : null), Colonies: () => (typeof Colonies !== 'undefined' ? Colonies : null),
    Tourism: () => (typeof Tourism !== 'undefined' ? Tourism : null), Leagues: () => (typeof Leagues !== 'undefined' ? Leagues : null),
    Specialty: () => (typeof Specialty !== 'undefined' ? Specialty : null),
    Meta: () => (typeof Meta !== 'undefined' ? Meta : null), Sim: () => (typeof Sim !== 'undefined' ? Sim : null),
    UI: () => (typeof UI !== 'undefined' ? UI : null), Tutorial: () => (typeof Tutorial !== 'undefined' ? Tutorial : null),
    Overlays: () => (typeof Overlays !== 'undefined' ? Overlays : null),
  };
  const g = name => { try { return REF[name]() || null; } catch (e) { return null; } };
  const has = name => !!g(name);
  const fnOn = o => !!(o && (typeof o.on === 'function' ? o.on() : o.on === true));
  const colOn = () => { const C = g('Colonies'); return fnOn(C) && typeof C.areasOf === 'function'; };
  const colW = (k, d) => { try { const C = g('Colonies'), W = C && C.words; return (W && typeof W[k] === 'string' && W[k]) || d; } catch (e) { return d; } };
  const medalWord = () => { try { const B = g('Battle'); return B && typeof B.word === 'function' ? B.word('medals', 'Medals') : 'Medals'; } catch (e) { return 'Medals'; } };

  // The base game: ok() is always true for these, in a new town as in an old one. They have no step, card, dot or reveal.
  const BASE = ['interiors'];                  // Look inside (ui/interiors.js)
  // The reveal order (ranks 2 to 10 and station levels 3 to 5 each bring one thing). at: the step (exactly one of rank, level, sectors), unique in this list. also: a further rule of the
  // system's own (colonies need station level 3 as well). needs: entries that must have been shown first. panel: where its
  // "new" dot sits until that panel is opened. has(): this game has the system at all.
  const STEPS = [
    { id: 'events', at: { rank: 2 }, panel: 'missions', has: () => fnOn(g('LiveOps')),
      title: 'Events', sub: 'A daily theme with three small tasks, and a weekly event. In Missions, under Events.' },
    { id: 'collection', at: { rank: 3 }, panel: 'collection', has: () => { const P = g('Packs'); try { return !!(P && (typeof P.on === 'function' ? P.on() : P.on)); } catch (e) { return false; } },
      title: 'The Collection', sub: 'Theme packs that dress your station. Find it under More.' },
    { id: 'battles', at: { level: 3 }, panel: 'battle', own: true, has: () => { const B = g('Battle'); return !!(B && B.on === true); } },
    { id: 'season', at: { rank: 4 }, needs: ['events'], panel: 'missions', has: () => fnOn(g('LiveOps')),
      title: 'Season track', sub: 'A month of steps paid in what you already earn. In Missions, under Events.' },
    { id: 'puzzle', at: { rank: 5 }, needs: ['events'], panel: 'missions', has: () => fnOn(g('Puzzle')),
      title: 'Picture of the week', sub: 'Twelve pieces uncovered by playing. In Missions, under Events.' },
    { id: 'colonies', at: { sectors: 2 }, also: { level: 3 }, own: true, has: () => fnOn(g('Colonies')) },
    // specialties (SPECIALTY.md, 1223): three sectors owned, after colonies; the system's one card here, then each sector's
    // specialty arrives as depth (specialty.js: one a quiet session, a log line and a dot). since: new after 1221, so a 1221
    // save meets it like a new town does (one card in a later session), not quietly
    { id: 'specialties', at: { sectors: 3 }, needs: ['colonies'], since: 1223, panel: 'specialty', has: () => fnOn(g('Specialty')),
      title: 'Specialties', sub: 'Every sector you own has works of its own. Build them, tend them once a day for +25%, collect. Under More.' },
    // building levels 4 to 10 (LEVELS.md, 1224): one card with a button to the core, which every other building waits for
    { id: 'grades', at: { level: 4 }, since: 1224, has: () => typeof GRADES !== 'undefined',
      title: 'Star grade', sub: 'Modules can now go past level 3, up to level 10, and earn more each time. Start with the Core Hub.',
      go: { label: 'Show me', fn: () => { const U = g('UI'); if (U && typeof U.goCore === 'function') U.goCore(); } } },
    { id: 'medals', at: { rank: 6 }, needs: ['events', 'battles'], panel: 'missions', has: () => fnOn(g('LiveOps')) && !!(g('Battle') && g('Battle').on === true),
      title: () => `${medalWord()} shop`, sub: () => `Spend ${medalWord().toLowerCase()} won in battles. In Missions, under Events.` },
    // ranks 7, 9 and 10: depth inside systems already shown, so the late game keeps something new without a new system
    { id: 'area2', at: { rank: 7 }, needs: ['colonies'], panel: 'expeditions', has: () => colOn(),
      title: () => `${colW('title', 'Colonies')}: second ${colW('areas', 'areas').toLowerCase()}`, sub: () => `Each ${colW('land', 'land').toLowerCase()} holds more ${colW('areas', 'areas').toLowerCase()}. A new one is found when the one before it reaches level 2. In Expeditions.` },
    { id: 'sprint', at: { rank: 8 }, needs: ['events'], panel: 'missions', has: () => { const L = g('LiveOps'); return fnOn(L) && typeof L.sprint === 'function'; },
      title: 'Sprint races', sub: 'Short races against rival stations, a few a day. In Missions, under Events.' },
    { id: 'area3', at: { rank: 9 }, needs: ['area2'], panel: 'expeditions', has: () => colOn(),
      title: () => `${colW('title', 'Colonies')}: third ${colW('areas', 'areas').toLowerCase()}`, sub: () => `A third ${colW('area', 'area').toLowerCase()} in each ${colW('land', 'land').toLowerCase()}: it speeds your building or houses more people at home. Found when the second reaches level 2.` },
    { id: 'revenge', at: { rank: 10 }, needs: ['battles'], panel: 'battle', has: () => { const B = g('Battle'); return !!(B && B.on === true && typeof B.canRevenge === 'function'); },
      title: 'Revenge', sub: 'A rival who raids your station can be paid back: Revenge in the battle log.' },
    // the resort (1223): the eighth sector's specialty, so it comes with that sector; a 1221 save keeps it at level 4 (rules1221)
    { id: 'resort', at: { sectors: 8 }, own: true, has: () => fnOn(g('Tourism')) },
    { id: 'leagues', at: { level: 5 }, own: true, has: () => has('Leagues') },
  ];
  const BY = {}; for (const e of STEPS) BY[e.id] = e;

  const now = () => Date.now();
  const meta = () => g('Meta');
  const profile = () => { const M = meta(); return M && M.profile ? M.profile : null; };
  const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
  // where the player stands: best commander rank, best station level, sectors open
  function where(p) {
    const M = meta(); let level = 1;
    try { level = M && typeof M.bestLevel === 'function' ? M.bestLevel() : 1; } catch (e) { level = 1; }
    return { rank: (p && p.rank && p.rank.level) || 1, level, sectors: p && Array.isArray(p.unlocked) ? p.unlocked.length : 1 };
  }
  const meets = (rule, w) => !rule || Object.keys(rule).every(k => (w[k] || 0) >= rule[k]);
  const avail = e => { try { return !!e.has(); } catch (x) { return false; } };
  // what the save itself says, read without the other files (Port Solace loads packs.js, tourism.js and leagues.js late)
  const owns = (p, re) => { try { const o = p && p.entitlements && p.entitlements.owned; return isObj(o) && Object.keys(o).some(k => o[k] && re.test(k)); } catch (e) { return false; } };
  const packsOwned = p => owns(p, /^pack_/);
  // Release 1221's rules (all eight games), for a save from before the ladder: what it could already see, plus evidence.
  function rules1221(p, w) {
    const S = {}, battles = w.level >= 3 || !!(isObj(p.battle) && p.battle.seen), colonies = w.level >= 3 && w.sectors >= 2;
    S.interiors = S.collection = 1;                                   // Look inside and the Collection were always there
    if (w.rank >= 2) S.events = S.season = S.puzzle = S.sprint = 1;  // the calendar, the season track and pass, the picture, sprints
    if (battles) { S.battles = S.revenge = 1; if (w.rank >= 2) S.medals = 1; }
    if (colonies) S.colonies = S.area2 = S.area3 = 1;                // colony areas came with colonies
    if (w.level >= 4) S.resort = 1;
    if (w.level >= 5) S.leagues = 1;
    if (owns(p, /^pass(plus)?_/)) S.events = S.season = 1;           // evidence in the save
    const T = p.tourism; if (isObj(T) && ((isObj(T.list) && Object.keys(T.list).length > 0) || Number(T.told) > 0)) S.resort = 1;
    const LI = p.leagueIntro; if ((isObj(LI) && (LI.seen || LI.card || LI.at)) || (isObj(p.league) && p.league.joined)) S.leagues = 1;
    return S;
  }

  // the save's ladder, made at its first load: a town founded just now starts with nothing shown; an older save keeps
  // everything release 1221 let it see (rules1221), whether or not that file has loaded yet
  function state(p, t) {
    p = p || profile(); if (!p) return null;
    if (isObj(p.ladder) && p.ladder.v === 1 && isObj(p.ladder.shown)) { if (!isObj(p.ladder.fresh)) p.ladder.fresh = {}; return p.ladder; }   // a damaged save keeps what it was shown
    t = t || now();
    const fresh = !(Number(p.createdAt) > 0) || t - Number(p.createdAt) < 15 * 60e3;
    const L = { v: 1, n: fresh ? 1 : 2, at: t, shown: {}, fresh: {}, rev: 0, revAt: 0, hold: 0 };
    if (!fresh) { L.old = 1; const S = rules1221(p, where(p)); for (const id in S) if (BY[id] || BASE.includes(id)) L.shown[id] = t; }
    if (packsOwned(p)) L.shown.collection = L.shown.collection || t;
    p.ladder = L;
    return L;
  }
  const dirty = () => { try { const M = meta(); if (M && typeof M._dirty === 'function') M._dirty(); } catch (e) { /* saved with the next change */ } };

  // ---------------------------------------------------------------- the questions every gate asks
  // ok(id): may this system show? true for the base game (BASE), for anything the ladder does not know, and when there is no save yet
  function ok(id) { const e = BY[id]; if (!e || BASE.includes(id)) return true; const L = state(); return !L || !!L.shown[id]; }
  // due(id): its own rule is met and what it needs has been shown (whether or not it has been shown itself)
  function due(id) { const e = BY[id], p = profile(); if (!e || !p) return false; const L = state(p), w = where(p); return avail(e) && meets(e.at, w) && meets(e.also, w) && (e.needs || []).every(n => !!L.shown[n] || !BY[n] || !avail(BY[n])); }
  function next() { const L = state(); if (!L) return null; const e = STEPS.find(x => !L.shown[x.id] && due(x.id)); return e ? e.id : null; }
  function firstSession() { const L = state(); return !!L && L.n <= 1; }
  function quietSession() { const L = state(); return !L || L.rev !== L.n; }
  // lastShown(): the system the ladder showed in this session, or null
  function lastShown() { const L = state(); if (!L || L.rev !== L.n) return null; for (const id in L.shown) if (L.shown[id] === L.revAt) return id; return null; }
  function recent(ms) { const L = state(); return !!L && L.revAt > 0 && now() - L.revAt < ms; }
  // since(): ms since this save's last reveal (Infinity when none), so a notice held back by one can come after the quiet time
  function since() { const L = state(); return L && L.revAt > 0 ? Math.max(0, now() - L.revAt) : Infinity; }

  // ---------------------------------------------------------------- sessions and the one reveal of a session
  let lastTick = 0, lastTouch = now();     // the player's last touch, key or return to the tab (memory only)
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    const touch = () => { lastTouch = now(); };
    for (const ev of ['pointerdown', 'keydown', 'touchstart', 'wheel']) document.addEventListener(ev, touch, { passive: true, capture: true });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState !== 'hidden') touch(); });
  }
  function visible() { try { return typeof document === 'undefined' || document.visibilityState !== 'hidden'; } catch (e) { return true; } }
  // the moment is the player's: the town is on screen, no title, tour, pop-up or welcome-back screen in front of it
  function clear() {
    if (typeof document === 'undefined') return true;            // the economy tests: no screen to wait for
    try {
      const U = g('UI'); if (!U || !U.started) return false;
      const T = g('Tutorial'); if (T && T.active) return false;
      const O = g('Overlays'); if (O && O.anyOpen()) return false;
      const scr = document.body.getAttribute('data-screen'); if (scr && scr !== 'game') return false;
      if (document.querySelector('.bv')) return false;           // a fight or a replay
      if (document.body.hasAttribute('data-placing')) return false;   // a building in hand: the tap meant for the map must not land on a card
    } catch (e) { return false; }
    return true;
  }
  function tick(t) {
    t = t || now();
    const p = profile(); if (!p) return null;
    const L = state(p, t);
    // a pack owned shows the Collection quietly, whatever the rank and the session (no card, not the session's reveal)
    if (!L.shown.collection && packsOwned(p)) { L.shown.collection = t; dirty(); }
    sync();                                                        // a replaced profile (a cloud pull) marks the page again
    // the economy tests have no page: each tick is the player's own moment
    const active = typeof document === 'undefined' || t - lastTouch < GAP_MS;
    if (Number(L.at) > t + 60e3) { L.at = 0; lastTick = 0; }       // the device clock was ahead and came back: a new session
    if (visible() && active) {
      if (!(t - (Number(L.at) || 0) < GAP_MS)) { L.n = Math.max(1, Math.floor(Number(L.n) || 1)) + 1; dirty(); }
      if (t - lastTick > 20e3 || t < lastTick) { L.at = t; lastTick = t; }
    }
    // a welcome-back gift waiting: hold this session's reveal until it is taken, once per welcome
    const M = meta(), w = M && M._welcome;
    if (w && !w.claimed && !w.held) { w.held = 1; L.hold = L.n; dirty(); }
    else if (L.hold === L.n && (!w || w.claimed)) { L.hold = 0; dirty(); }
    if (L.n <= 1 || L.rev === L.n || L.hold === L.n || !visible() || !active) return null;
    const id = next(); if (!id || !clear()) return null;
    return reveal(id, t);
  }
  const listeners = [];
  function reveal(id, t) {
    const L = state(), e = BY[id]; if (!L || !e) return null;
    L.shown[id] = t || now(); L.rev = L.n; L.revAt = L.shown[id];
    if ((e.panel || !e.own) && !e.go) L.fresh[id] = 1;                   // a card with a button has already led there: no dot
    dirty();
    try { const S = g('Sim'); if (S && typeof S.emit === 'function') S.emit('ladder', { id }); } catch (x) { /* nobody listening */ }
    for (const fn of listeners) { try { fn(id); } catch (x) { /* one listener's trouble */ } }
    if (!e.own) card(e);
    sync();
    return id;
  }
  const txt = v => (typeof v === 'function' ? v() : v) || '';
  function card(e) {
    const O = g('Overlays'); if (!O || typeof O.celebrate !== 'function') return;
    // go: a card with one button that shows where the new thing is (a band that fades by itself cannot be pressed)
    if (e.go && typeof O.modal === 'function') { try { O.modal({ kind: 'confirm', icon: 'upgrade', tag: 'Something new', title: txt(e.title), html: txt(e.sub), actions: [{ label: e.go.label, primary: true, fn: e.go.fn }, { label: 'Later', ghost: true }] }); return; } catch (x) { /* the band below */ } }
    try { O.celebrate('ladder', { kicker: 'Something new', title: txt(e.title), sub: txt(e.sub), hue: 'ice' }); } catch (x) { /* a card is decoration */ }
  }

  // ---------------------------------------------------------------- the "new" dot: until the system's panel is first opened
  function seen(id) { const L = state(); if (L && L.fresh[id]) { delete L.fresh[id]; dirty(); sync(); } }
  function dot(panel) { const L = state(); if (!L) return false; for (const id in L.fresh) { const e = BY[id]; if (e && e.panel === panel && L.shown[id]) return true; } return false; }

  // ---------------------------------------------------------------- the screen: marks the body, the badge and the guard
  function sync() {
    if (typeof document === 'undefined' || !document.body) return;
    const on = ok('collection');
    if (document.body.hasAttribute('data-collection') !== on) document.body.toggleAttribute('data-collection', on);
  }
  let installed = false;
  function install(ui) {
    if (installed || !ui) return; installed = true;
    const badgeFor = ui.badgeFor;
    if (typeof badgeFor === 'function') ui.badgeFor = function (id) { const b = badgeFor.call(this, id) || { n: 0, cls: '' }; return !b.n && dot(id) ? { n: true, cls: 'amber' } : b; };
    const openPanel = ui.openPanel;
    if (typeof openPanel === 'function') ui.openPanel = function (id) {
      const defs = typeof PANEL_DEFS !== 'undefined' ? PANEL_DEFS : [], d = defs.find(x => x && x.id === id);
      if (d && typeof d.locked === 'function') { try { if (d.locked()) return; } catch (x) { /* open as before */ } }
      for (const e of STEPS) if (e.panel === id) seen(e.id);
      return openPanel.apply(this, arguments);
    };
    sync();
  }
  if (typeof window !== 'undefined' && typeof setInterval === 'function') {
    setInterval(() => { try { const U = g('UI'); if (U && U.started) { install(U); const r = tick(); if (r && typeof U.refreshBadges === 'function') U.refreshBadges(); } } catch (e) { /* the next tick */ } }, 2000);
  }

  // ---------------------------------------------------------------- the ladder as data (tools/ladder-check.mjs, LADDER.md)
  const step = e => { const k = Object.keys(e.at)[0]; return { axis: k, n: e.at[k], label: (k === 'rank' ? 'rank ' : k === 'level' ? 'station level ' : '') + e.at[k] + (k === 'sectors' ? ' sectors' : '') }; };
  function list() {
    const L = state(), p = profile();
    return STEPS.map((e, i) => ({ order: i + 1, id: e.id, step: step(e), also: e.also || null, needs: e.needs || [], own: !!e.own, panel: e.panel || '', has: avail(e), since: e.since || 0,
      title: txt(e.title), due: p ? due(e.id) : false, shown: !!(L && L.shown[e.id]) }));
  }
  // _showAll(): every system this game has counts as shown, quietly (no card, no dot): for test tools that check panels of a
  // grown town (tools/release-gate.mjs, waystation/tools/journey.js and phone-panels.js), never called by the game
  function _showAll() { const L = state(); if (!L) return; const t = now(); for (const e of STEPS) if (avail(e) && !L.shown[e.id]) L.shown[e.id] = t; L.n = Math.max(2, L.n); dirty(); sync(); }
  function onReveal(fn) { if (typeof fn === 'function') listeners.push(fn); }

  return { on: true, STEPS, BASE, GAP_MS, ok, due, next, firstSession, quietSession, lastShown, recent, since, rules1221, tick, seen, dot, list, install, step, state, onReveal, sync, _showAll };
})();
