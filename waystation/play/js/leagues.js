// ============================================================
// BUILD THE AGES — leagues.js: leagues of towns, the game's side (LEAGUES.md). The server side is the account Worker's
// src/leagues.js, which answers 404 leagues-off until its LEAGUES variable is "on".
//
// 1. Counting. The save keeps `profile.league = {v, week, base}`: the week (its Monday, UTC, the server's week id) and the
//    lifetime counters as they stood when this game first saw that week. This week's running total of a kind is the
//    counter now minus its base, so a reload, an offline catch-up or a cloud save brought back counts nothing twice, and
//    an old save simply starts counting from the moment it is first loaded. Battles are never counted here (the server
//    counts its own). A league record from a newer game (v above ours) is left exactly as it is and nothing is sent.
// 2. Reporting: POST /leagues/report at most once a minute, only signed in, in a league and when a total changed.
// 3. The panel: one row in the status-bar menu (hud.js openMenu), shown only once the service has said leagues are on.
//    While the service answers leagues-off the player sees nothing and nothing is asked again this session (one cheap GET,
//    a few seconds after the game is ready). A /health that fails is asked again 1, 5 and 15 minutes later, and whenever
//    the page comes back into view (1221 review).
// 4. Pacing (1221): leagues are a late system. Nothing shows and nothing is asked until the best station level reaches
//    UNLOCK_LEVEL (colonies open at 3, the resort at 4). Then one short card says so (never in the first session) and the
//    menu row carries a "New" mark, with a dot on the menu button, until the league sheet is first opened
//    (profile.leagueIntro = {at, card, seen}). A save already grown when 1221 arrived is told in its second session, after
//    the Resort's card (Meta.newsTurn('leagues')).
// 5. The week (1221 review): the later of the server's week and the device's, so a long session crosses Monday on time;
//    the league is read again when the page comes back into view (at most once a minute).
//
// Wording is plain English in Port Solace's vocabulary and passes through each world's lexicon at build time, like
// panels.js. Everything the server sends is escaped before it is shown.
//
// Exports (global): Leagues { weekOf, weekStart, counts(now), visible(), menuMeta(), open(ui), start(), ... }
// ============================================================
'use strict';

const Leagues = (() => {
  const V = 1, DAY_MS = 86400e3, WEEK_MS = 7 * DAY_MS, MIN_MS = 60e3;
  const KINDS = ['build', 'collect', 'voyage', 'colony'];   // what the game reports; 'battle' is the server's own
  const PROBE_DELAY_MS = 6000, TICK_MS = 20e3, REPORT_EVERY_MS = 61e3, OFF_KEY = 'bta.leagues.off', OFF_KEEP_MS = 6 * 3600e3;
  const UNLOCK_LEVEL = 5, GATE_POLL_MS = 5000, SESSION_T0 = Date.now();
  const RETRY_MS = [60e3, 5 * 60e3, 15 * 60e3], SEEN_REFRESH_MS = 60e3;
  const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
  const int = v => (Number.isFinite(+v) && +v > 0 ? Math.floor(+v) : 0);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ---------------------------------------------------------------- weeks: the same arithmetic as the server's weekStart/weekOf
  function weekStart(now) { const day = Math.floor(now / DAY_MS) * DAY_MS; return day - ((new Date(day).getUTCDay() + 6) % 7) * DAY_MS; }
  const weekOf = now => new Date(weekStart(now)).toISOString().slice(0, 10);

  // ---------------------------------------------------------------- counting
  const meta = () => (typeof Meta !== 'undefined' && Meta && Meta.profile ? Meta : null);
  function lifetime(p) {
    const S = isObj(p.stats) ? p.stats : {};
    let colony = int(S.colonyCollects);
    try { if (typeof Colonies !== 'undefined' && Colonies && Colonies.on && typeof Colonies.liveStats === 'function') colony = int((Colonies.liveStats() || {}).collects); } catch (e) { /* the profile's own counter */ }
    return { build: int(S.buildsDone) + int(S.upgrades), collect: int(S.collects), voyage: int(S.expeditionsLaunched), colony };
  }
  // The save's league record for this week, made or rolled over as needed. null: no profile, a newer save, or a record
  // from a newer game (both are left untouched).
  function record(now) {
    const M = meta(); if (!M || M.newer) return null;
    const p = M.profile;
    if (p.league !== undefined && !isObj(p.league)) return null;              // not ours to understand: leave it alone
    if (isObj(p.league) && typeof p.league.v === 'number' && p.league.v > V) return null;
    const week = curWeek(now), life = lifetime(p), w = wins(p);
    let r = p.league;
    if (!isObj(r)) { r = p.league = { v: V, week, base: life, wins: w }; return r; }
    if (typeof r.v !== 'number') r.v = V;
    // Another week than this one, in either direction, starts again from the counters as they are now: a week in the
    // future (a device clock that was once ahead) is dropped without counting what was done since as one week.
    if (typeof r.week !== 'string' || r.week !== week || !isObj(r.base)) { r.week = week; r.base = life; r.wins = w; delete r.sent; return r; }
    // a base that is not a number counts from now (never the whole lifetime as one week); a counter that went down (a save
    // from another device brought back) starts again from where it is now
    for (const k of KINDS) if (typeof r.base[k] !== 'number' || !Number.isFinite(r.base[k]) || r.base[k] < 0 || r.base[k] > life[k]) r.base[k] = life[k];
    if (typeof r.wins !== 'number' || !Number.isFinite(r.wins) || r.wins > w) r.wins = w;
    return r;
  }
  // The week: the later of the server's (from /leagues/me or a week-changed answer) and the device's clock. A week id is
  // its Monday as YYYY-MM-DD, so the later one is the larger string. A session left open over Monday 00:00 UTC moves on
  // with the device's clock, without waiting for the server to say so (1221 review).
  const WEEK_RE = /^\d{4}-\d{2}-\d{2}$/;
  function curWeek(now) { const dev = weekOf(now); return L.wk && WEEK_RE.test(L.wk) && L.wk > dev ? L.wk : dev; }
  // battle wins: never sent (the server counts its own from its battle log), but a new win is a reason to report
  function wins(p) { const b = p && isObj(p.battle) ? p.battle : null; return b ? int(b.wins) : 0; }
  // -> {week, counts:{build, collect, voyage, colony}} this week's running totals, or null
  function counts(now) {
    const r = record(now); if (!r) return null;
    const life = lifetime(meta().profile), out = {};
    for (const k of KINDS) out[k] = Math.max(0, life[k] - int(r.base[k]));
    return { week: r.week, counts: out };
  }

  // ---------------------------------------------------------------- pacing: hidden until the station is grown
  // the unlock ladder (ladder.js, LADDER.md): leagues come on their own step (level 5), never with another new system
  function unlocked() { const M = meta(); try { return !!(M && typeof M.bestLevel === 'function' && M.bestLevel() >= UNLOCK_LEVEL) && (typeof Ladder === 'undefined' || !Ladder || !Ladder.on || Ladder.ok('leagues')); } catch (e) { return false; } }
  // a save made in this page's session is a first session: no card then (the dot and the row are enough)
  const firstSession = () => { if (typeof Ladder !== 'undefined' && Ladder && Ladder.on && Ladder.firstSession()) return true; const M = meta(); return !!(M && M.profile && Number(M.profile.createdAt) >= SESSION_T0 - 60e3); };
  function introRec() {
    const M = meta(); if (!M || M.newer) return null;
    const p = M.profile; if (p.leagueIntro !== undefined && !isObj(p.leagueIntro)) return null;
    return isObj(p.leagueIntro) ? p.leagueIntro : (p.leagueIntro = {});
  }
  const dirty = () => { const M = meta(); if (M && typeof M._dirty === 'function') try { M._dirty(); } catch (e) { /* saved next time */ } };
  const badges = () => { try { if (typeof UI !== 'undefined' && UI && typeof UI.refreshBadges === 'function') UI.refreshBadges(); } catch (e) { /* drawn next tick */ } };
  // Once leagues are visible: note the moment, and (outside the first session) show the one short card.
  function intro() {
    if (!visible()) return;
    const r = introRec(); if (!r) return;
    const t = nowMs();
    if (!r.at) { r.at = t; dirty(); }
    if (!r.card && !r.seen && !firstSession() && newsTurn()) card();
    badges();
  }
  // a save already grown when 1221 arrived hears of leagues in its second session, after the Resort (meta.js NEWS_LADDER)
  const newsTurn = () => { const M = meta(); try { return !M || typeof M.newsTurn !== 'function' || M.newsTurn('leagues'); } catch (e) { return true; } };
  const uiReady = () => typeof UI !== 'undefined' && UI && UI.started && !(typeof Tutorial !== 'undefined' && Tutorial && Tutorial.active);
  function card(tries = 0) {
    if (typeof UI === 'undefined' || !UI || typeof UI.toast !== 'function') return;     // no game screen (a test): no card
    if (!uiReady()) { if (tries < 120) setTimeout(() => card(tries + 1), 1000); return; }
    const r = introRec(); if (!r || r.card || r.seen || !newsTurn()) return;
    r.card = nowMs(); dirty();
    try { UI.toast('Leagues are open: team up with other stations for a weekly board and shared chests.', 'info', { icon: 'people', chip: 'League', ms: 12000, action: { label: 'Open', fn: () => open(UI) } }); } catch (e) { /* the row and dot still say it */ }
  }
  const isNew = () => { if (!visible() || !newsTurn()) return false; const r = introRec(); return !!r && !r.seen; };

  // ---------------------------------------------------------------- the service
  // busy: a player's own action is on its way (its buttons wait); reporting: a background report is (it blocks nothing)
  const L = { status: 'unknown', me: null, list: null, err: null, busy: false, reporting: false, nextAt: 0, timer: null, asked: false, note: null, ui: null, open: false, confirm: false, wk: null, flash: null, sigFlash: null, fails: 0, retry: null, seenAt: 0 };
  const acct = () => (typeof Account !== 'undefined' && Account && typeof Account.leagues === 'function' ? Account : null);
  const signedIn = () => { const A = acct(); try { return !!(A && A.state && A.state.signedIn); } catch (e) { return false; } };
  const nowMs = () => Date.now();
  const ss = () => { try { return typeof sessionStorage !== 'undefined' ? sessionStorage : null; } catch (e) { return null; } };
  function setOff(remember) {
    L.status = 'off'; L.me = null; stopTimer();
    if (remember) { const s = ss(); try { if (s) s.setItem(OFF_KEY, String(nowMs())); } catch (e) { /* storage blocked */ } }
  }
  const isOff = r => !!r && (r.code === 'leagues-off' || (r.status === 404 && r.error === 'leagues-off'));
  async function net(path, o) { const A = acct(); if (!A) return { ok: false, code: 'unavailable' }; try { return await A.leagues(path, o); } catch (e) { return { ok: false, code: 'offline' }; } }

  // Asked once a session, a few seconds after the game is ready: GET /health (no sign-in, so a plain GET with no preflight,
  // and a 200 either way, so nothing lands in the console) says leagues: 'on' | 'off'. A service from before leagues says
  // neither: off. Off is remembered for the browser session; a service that cannot be reached is simply not asked again.
  async function probe() {
    if (L.asked) return; L.asked = true;
    const A = acct(); if (!A || !A.available) { setOff(false); return; }
    const s = ss(); try { const t = s && +s.getItem(OFF_KEY); if (t && nowMs() - t < OFF_KEEP_MS) { setOff(false); return; } } catch (e) { /* ask */ }
    let r; try { r = await A.leaguesProbe(); } catch (e) { r = { ok: false, code: 'offline' }; }
    if (!r || !r.ok) { setOff(false); again(); return; }                 // unreachable or odd: nothing shows; asked again later
    if (r.leagues !== 'on') { setOff(true); return; }
    L.status = 'on'; L.fails = 0;
    intro();
    if (signedIn()) {
      const m = await net('me');
      if (isOff(m)) { setOff(true); return; }
      if (m && m.ok) { L.me = m; afterMe(); } else L.err = (m && m.code) || 'offline';
    }
    record(nowMs());                                                      // this week's counting starts now (only once leagues are on)
  }
  // A /health that failed is asked again after 1, 5 and 15 minutes (then only when the page comes back into view).
  function again() {
    const wait = RETRY_MS[L.fails]; L.fails++;
    if (L.retry) { clearTimeout(L.retry); L.retry = null; }
    if (wait != null && typeof setTimeout === 'function') L.retry = setTimeout(() => { L.retry = null; reprobe(); }, wait);
  }
  // only after a failed probe (never after leagues-off, which is remembered for the session)
  function reprobe() {
    if (L.status === 'on' || !L.asked || !L.fails) return;
    const s = ss(); try { const t = s && +s.getItem(OFF_KEY); if (t && nowMs() - t < OFF_KEEP_MS) return; } catch (e) { /* ask */ }
    L.asked = false; L.status = 'unknown';
    probe().then(() => { if (L.open) render(); badges(); });
  }
  // The page came back into view: a failed probe is asked again, and an open league read again (at most once a minute),
  // so a session left open over Monday shows the new week's board.
  function onSeen() {
    if (L.status !== 'on') { if (unlocked()) reprobe(); return; }
    const t = nowMs(); if (t - L.seenAt < SEEN_REFRESH_MS) return; L.seenAt = t;
    record(t);
    if (signedIn()) refresh();
  }
  async function refresh() {
    if (L.status !== 'on' || !signedIn()) return;
    const r = await net('me');
    if (isOff(r)) { setOff(true); render(); return; }
    if (r && r.ok) { L.me = r; L.err = null; afterMe(); } else L.err = (r && r.code) || 'offline';
    render();
  }
  function afterMe() {
    const w = L.me && isObj(L.me.week) ? L.me.week.id : null;
    if (typeof w === 'string' && WEEK_RE.test(w)) { L.wk = w; record(nowMs()); }
    if (L.me && L.me.league) startTimer(); else stopTimer();
  }
  // The server's rule for a chest (1221 review): enough of the account's own help to this league this week (league.helped,
  // league.helpNeed: the points still missing). A service from before says neither: one point anywhere this week, as then.
  function helped() {
    const g = L.me && isObj(L.me.league) ? L.me.league : null;
    if (g && typeof g.helped === 'boolean') return g.helped;
    const d = L.me && isObj(L.me.you) && isObj(L.me.you.done) ? L.me.you.done : {}; return Object.keys(d).some(k => int(d[k]) > 0);
  }
  const helpNeed = () => { const g = L.me && isObj(L.me.league) ? L.me.league : null; return g && typeof g.helpNeed === 'number' ? int(g.helpNeed) : 0; };
  // A new account on this page (or none) starts with nothing from the last one.
  function resetAccount() { L.me = null; L.nextAt = 0; L.note = null; L.list = null; L.err = null; L.flash = null; L.sigFlash = null; L.confirm = false; L.wk = null; stopTimer(); }
  function startTimer() { if (!L.timer && typeof setInterval === 'function') L.timer = setInterval(() => { report(); }, TICK_MS); }
  function stopTimer() { if (L.timer) { clearInterval(L.timer); L.timer = null; } }

  // One report when signed in, in a league, the last was over a minute ago, and the week's totals changed or a battle was
  // won since the last report (the server counts this week's wins as the attacker from its own log, inside /report).
  async function report(force) {
    if (L.status !== 'on' || !L.me || !L.me.league || !signedIn() || L.reporting) return null;
    const now = nowMs(); if (!force && now < L.nextAt) return null;
    const c = counts(now), M = meta(); if (!c || !M) return null;
    const r = M.profile.league, w = wins(M.profile), sent = isObj(r.sent) && r.sent.week === c.week ? r.sent.counts : null;
    const won = w > int(r.wins);
    if (!won && sent && KINDS.every(k => int(sent[k]) === c.counts[k])) return null;
    if (!won && !KINDS.some(k => c.counts[k] > 0)) return null;          // nothing done yet this week
    L.reporting = true; L.nextAt = now + REPORT_EVERY_MS;
    const res = await net('report', { method: 'POST', body: { playerId: M.profile.playerId, week: c.week, counts: c.counts } });
    L.reporting = false;
    if (res && res.ok) {
      r.sent = { week: c.week, counts: c.counts }; r.wins = w; L.note = null;
      if (L.me && isObj(res.done)) L.me.you = Object.assign({}, isObj(L.me.you) ? L.me.you : {}, { done: res.done });
      if (typeof Meta._dirty === 'function') try { Meta._dirty(); } catch (e) { /* saved next time */ }
      if (L.open) refresh();
      return res;
    }
    if (isOff(res)) { setOff(true); render(); return res; }
    const code = res && res.code, t = nowMs();
    if (code === 'week-changed') {                                        // the server's week wins: count afresh from it
      if (typeof res.week === 'string' && WEEK_RE.test(res.week)) { L.wk = res.week; record(t); }
      L.nextAt = t + 10 * MIN_MS; L.note = null; refresh();
    }
    else if (code === 'too-new') { const at = int(res.readyAt); L.nextAt = Math.max(t + 10 * MIN_MS, at); L.note = { kind: 'too-new', at }; }
    else if (code === 'city-too-small') { L.nextAt = t + 30 * MIN_MS; L.note = { kind: 'small', need: int(res.need) || 3 }; }
    else if (code === 'no-league') { L.me.league = null; stopTimer(); }
    else if (res && res.status === 429) L.nextAt = t + Math.max(REPORT_EVERY_MS, int(res.retryAfter) * 1000);
    else L.nextAt = t + 5 * MIN_MS;                                       // offline or another failure: quietly later
    render();
    return res;
  }

  function start() {
    if (typeof window === 'undefined' || L.started) return; L.started = true;
    // nothing is asked before the station reaches UNLOCK_LEVEL; a cheap look at the save every few seconds until then
    const gate = () => { if (unlocked()) probe().then(() => { if (L.open) render(); }); else setTimeout(gate, GATE_POLL_MS); };
    const go = () => setTimeout(gate, PROBE_DELAY_MS);
    if (document.readyState === 'complete') go(); else window.addEventListener('load', go, { once: true });
    const A = acct();
    if (A && typeof A.on === 'function') { L.was = signedIn(); A.on('state', onAccount); }
    if (typeof document.addEventListener === 'function') document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') report(); else onSeen(); });
  }

  // Signed in or out (or another account): nothing of the last account's league, waits or notes is kept.
  function onAccount() {
    const now = signedIn(); if (now === L.was) return; L.was = now;
    resetAccount();
    if (now && L.status === 'on') refresh();
    if (L.open) render();
  }

  // ---------------------------------------------------------------- words
  const bw = (k, d) => { try { return typeof Battle !== 'undefined' && Battle && Battle.on && typeof Battle.word === 'function' ? Battle.word(k, d) : d; } catch (e) { return d; } };
  const TASK = {
    build: n => `Finish ${n} builds or upgrades`,
    collect: n => `Collect income ${n} times`,
    voyage: n => `Launch ${n} expeditions`,
    colony: n => `Collect colony tribute ${n} times`,
    battle: n => `Win ${n} ${String(bw('battles', 'battles')).toLowerCase()} as the attacker`,
  };
  const SIGNAL = {
    'hello': 'Hello!', 'thanks': 'Thank you!', 'well-done': 'Well done!', 'on-my-way': 'On my way',
    'need-build': 'Let us build', 'need-collect': 'Let us collect', 'need-voyage': 'Send expeditions', 'need-colony': 'Visit the colonies',
    'need-battle': 'Win some battles', 'chest-ready': 'A chest is ready', 'good-night': 'Good night',
  };
  const ERR = {
    'league-full': 'That league has just filled up. Pick another one.',
    'no-such-league': 'That league has closed. Pick another one.',
    'rejoin-wait': 'You left a league a short while ago, so you need to wait before joining another.',
    'already-in-league': 'You are already in a league.',
    'chest-closed': 'That chest is not open yet.',
    'not-helped': 'Help your league a little more this week first, then claim.',
    'city-claimed': 'This station has already opened that chest this week.',
    'week-changed': 'A new week has started. Here is the new board.',
    'not-your-player': 'Open the game signed in once more, then try again.',
    'bad-signal': 'That signal could not be sent.',
  };
  const errText = r => (r && ERR[r.code]) || (r && r.status === 429 ? 'Please wait a few seconds and try again.' : r && (r.code === 'offline' || r.status === 0) ? 'You seem to be offline. Try again when you are connected.' : 'Something went wrong. Please try again.');
  function left(ms) {
    ms = Math.max(0, ms); const d = Math.floor(ms / DAY_MS), h = Math.floor((ms % DAY_MS) / 3600e3), m = Math.max(1, Math.ceil((ms % 3600e3) / MIN_MS));
    return d ? `${d} d ${h} h` : h ? `${h} h ${Math.floor((ms % 3600e3) / MIN_MS)} min` : `${m} min`;
  }

  // ---------------------------------------------------------------- the 12 emblems: simple shapes on a coloured disc (no new art)
  const EMB = [
    ['#e0a43a', 'M12 5l2.1 4.3 4.7.7-3.4 3.3.8 4.7L12 15.8 7.8 18l.8-4.7-3.4-3.3 4.7-.7z'],                          // star
    ['#3a9be0', 'M4 14c2-2 4-2 6 0s4 2 6 0 3-1.5 4-1M4 10c2-2 4-2 6 0s4 2 6 0 3-1.5 4-1'],                         // waves
    ['#5bb36a', 'M4 18l5-9 3 5 2-3 6 7z'],                                                                               // mountains
    ['#c0504d', 'M8 19V9h8v10zM7 9l1-3h2v2h1V6h2v2h1V6h2l1 3M11 19v-3h2v3'],                                               // tower
    ['#8e6bd1', 'M12 4a8 8 0 1 0 6 13A6.5 6.5 0 0 1 12 4z'],                                                             // moon
    ['#e07a3a', 'M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10zM12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4'],   // sun
    ['#2fa59a', 'M12 4c4 3 6 7 0 16C6 11 8 7 12 4zM12 8v12'],                                                           // leaf
    ['#d1a23a', 'M5 17h14l-1-8-4 3-2-5-2 5-4-3z'],                                                                       // crown
    ['#4d6fc0', 'M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z'],                                                         // shield
    ['#b35b8e', 'M12 4v13M6 13c0 4 3 5 6 5s6-1 6-5M9 7h6M12 4a1.5 1.5 0 1 0 0 .1'],                                       // anchor
    ['#6b9e3a', 'M5 18h14M7 18l5-13 5 13M12 5v13M8.5 12h7'],                                                             // sail
    ['#9a7b55', 'M12 5a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 5v4M12 15v4M5 12h4M15 12h4'],  // wheel
  ];
  function emblem(i, size) {
    const e = EMB[((int(i) % EMB.length) + EMB.length) % EMB.length], s = size || 40;
    return `<svg class="lg-emb" width="${s}" height="${s}" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11.5" fill="${e[0]}"/><path d="${e[1]}" fill="none" stroke="#fff" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  }

  // ---------------------------------------------------------------- the panel (a sheet opened from the status-bar menu)
  function style() {
    if (document.getElementById('lg-style')) return;
    const el = document.createElement('style'); el.id = 'lg-style';
    el.textContent = [
      '.lg-wrap{font-size:13px;line-height:1.4}',
      '.lg-wrap .btn{min-height:44px}',
      '.lg-head{display:flex;gap:12px;align-items:center;margin:2px 0 8px}',
      '.lg-head .lg-t{font-weight:700;font-size:17px;line-height:1.2}',
      '.lg-head .lg-s{font-size:12px;opacity:.8}',
      '.lg-lead{margin:4px 0 10px;font-size:13px;opacity:.9}',
      '.lg-big{display:flex;width:100%;justify-content:center;min-height:48px;margin:6px 0 10px}',
      '.lg-h{font-size:12px;letter-spacing:.06em;text-transform:uppercase;opacity:.75;margin:12px 2px 4px}',
      '.lg-row{display:flex;align-items:center;gap:10px;min-height:44px;padding:4px 8px;margin:3px 0;border-radius:8px;background:rgba(0,0,0,.22)}',
      '.lg-row .lg-x{flex:1 1 auto;min-width:0}',
      '.lg-row .lg-x small{display:block;font-size:12px;opacity:.75}',
      '.lg-row .lg-n{flex:0 0 auto;font-size:12px;opacity:.85;font-variant-numeric:tabular-nums}',
      '.lg-row.me{box-shadow:inset 0 0 0 1px var(--amber,#e0a43a)}',
      '.lg-task{padding:6px 8px;margin:3px 0;border-radius:8px;background:rgba(0,0,0,.22);font-size:12px}',
      '.lg-task.done{box-shadow:inset 0 0 0 1px rgba(91,179,106,.55)}',
      '.lg-task.done .lg-bar>i{background:var(--sage,#5bb36a)}',
      '.lg-ok{display:inline-flex;align-items:center;gap:4px;font-weight:700;opacity:1;color:var(--sage,#7fd08c)}',
      '.lg-ok svg{flex:0 0 auto}',
      '.lg-grace{margin:4px 2px 6px;font-size:12px;opacity:.85}',
      '.lg-task .lg-tl{display:flex;justify-content:space-between;gap:8px}',
      '.lg-bar{height:6px;border-radius:3px;margin-top:4px;background:rgba(255,255,255,.1);overflow:hidden}',
      '.lg-bar>i{display:block;height:100%;width:var(--p);background:var(--amber,#e0a43a)}',
      '.lg-chests{display:grid;grid-template-columns:repeat(3,1fr);gap:6px}',
      '.lg-chest{display:flex;flex-direction:column;align-items:center;gap:4px;padding:8px 4px;border-radius:8px;background:rgba(0,0,0,.22);text-align:center;font-size:12px}',
      '.lg-chest.ready{box-shadow:inset 0 0 0 1px var(--amber,#e0a43a)}',
      '.lg-chest .btn{width:100%;padding:0 4px}',
      '.lg-sigs{display:grid;grid-template-columns:repeat(2,1fr);gap:6px}',
      '.lg-sigs .btn{font-size:12px;padding:0 6px;justify-content:center}',
      '.lg-feed{font-size:12px;opacity:.9;margin:6px 2px}',
      '.lg-feed div{padding:2px 0}',
      '.lg-fine{font-size:12px;opacity:.78;margin:8px 2px}',
      '.lg-msg{font-size:13px;padding:8px 10px;border-radius:8px;background:rgba(0,0,0,.28);margin:6px 0}',
      '.lg-leave{display:flex;width:100%;justify-content:center;margin:14px 0 4px}',
      '.lg-confirm{margin-top:14px}',
      '.lg-yn{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:10px}',
      '.lg-yn .btn{justify-content:center}',
      '.lg-emb{flex:0 0 auto;display:block}',
      '.lg-sigmsg{margin-top:8px}',
      '@media (min-width:700px){.lg-sigs{grid-template-columns:repeat(3,1fr)}}',
    ].join('\n');
    document.head.appendChild(el);
  }
  const wrap = () => (typeof document !== 'undefined' ? document.querySelector('#sheet .lg-wrap') : null);
  const btn = (act, label, cls, extra) => `<button type="button" class="btn ${cls || ''}" data-lg="${esc(act)}"${extra || ''}>${esc(label)}</button>`;

  function viewSignedOut() {
    return `<p class="lg-lead">A league is a team of up to 20 players who share a weekly board of tasks and open chests together.</p>` +
      `<p class="lg-msg">Sign in to find a league.</p>${btn('signin', 'Sign in', 'primary lg-big')}`;
  }
  function viewError() { return `<p class="lg-msg">${esc(L.err === 'offline' ? 'You seem to be offline. Your league will be here when you are connected.' : 'The league could not be loaded just now.')}</p>${btn('retry', 'Try again', 'primary lg-big')}`; }
  function viewFind(me) {
    const wait = int(me.rejoinAt) > nowMs() ? int(me.rejoinAt) - nowMs() : 0;
    let h = viewGrace(me) + `<p class="lg-lead">A league is a team of up to 20 players who share a weekly board of tasks and open chests together.</p>`;
    if (wait) h += `<p class="lg-msg">You can join another league in ${esc(left(wait))}.</p>`;
    h += btn('find', 'Find a league', 'primary lg-big', wait || L.busy ? ` disabled data-why="${wait ? `You can join another league in ${esc(left(wait))}` : 'One moment'}"` : '');
    h += `<div class="lg-h">Or choose one</div>`;
    if (L.list === null) h += `<p class="lg-fine">Looking for leagues with room…</p>`;
    else if (L.list === 'error') h += `<p class="lg-fine">The list of leagues could not be loaded.</p>${btn('list', 'Try again', '')}`;
    else if (!L.list.length) h += `<p class="lg-fine">No league has room right now. Find a league starts a new one for you.</p>`;
    else h += L.list.map(l => `<div class="lg-row">${emblem(l.emblem, 32)}<div class="lg-x">${esc(l.name)}<small>${int(l.size)} of ${int(l.max) || 20} players ${GLYPH_MID} ${int(l.completed)} of 12 tasks done</small></div>${btn('join:' + l.id, 'Join', '', wait || L.busy ? ` disabled data-why="${wait ? `You can join another league in ${esc(left(wait))}` : 'One moment'}"` : '')}</div>`).join('');
    return h;
  }
  const GLYPH_MID = '·';
  const TICK = '<svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  // last week's chests, claimable for the first day of a new week (the server's CLAIM_GRACE_MS). me.grace is there whether or
  // not the player is in a league now (it left or moved on Monday); a service from before sends only league.grace.
  const graceOpen = me => { const gr = me && isObj(me.grace) ? me.grace : me && isObj(me.league) && isObj(me.league.grace) ? me.league.grace : null; return gr && int(gr.endsAt) > nowMs() && Array.isArray(gr.chests) ? gr : null; };
  const graceReady = me => { const gr = graceOpen(me); return !!gr && !!gr.helped && gr.chests.some(c => isObj(c) && c.reached && !c.claimed); };
  function chestBox(c, can, act) {
    const hrs = int(c.hours), what = `${hrs} ${hrs === 1 ? 'hour' : 'hours'} of income`;
    return `<div class="lg-chest${can ? ' ready' : ''}"><b>Chest ${int(c.tier)}</b><span>${esc(what)}</span>${act}</div>`;
  }
  function viewGrace(me) {
    const gr = graceOpen(me); if (!gr) return '';
    const list = gr.chests.filter(c => isObj(c) && c.reached); if (!list.length || list.every(c => c.claimed)) return '';
    let h = `<div class="lg-h">Last week's chests</div><p class="lg-grace">${me && me.league ? 'Your league' : 'The league you helped'} reached these before the week ended. Claim them within ${esc(left(int(gr.endsAt) - nowMs()))}.</p><div class="lg-chests">`;
    h += list.map(c => {
      const can = !c.claimed && gr.helped;
      const act = c.claimed ? `<span class="lg-ok">${TICK} Claimed</span>` : can ? btn('claimlast:' + int(c.tier), 'Claim', 'primary', L.busy ? ' disabled' : '') : `<span>You did not help last week</span>`;
      return chestBox(c, can, act);
    }).join('');
    return h + '</div>';
  }
  function viewLeague(me) {
    const g = me.league, wk = isObj(me.week) ? me.week : {}, ends = int(wk.endsAt), help = helped();
    let h = `<div class="lg-head">${emblem(g.emblem, 48)}<div><div class="lg-t">${esc(g.name)}</div><div class="lg-s">${int(g.size)} of ${int(g.max) || 20} players ${GLYPH_MID} ${int(g.completed)} of 12 tasks done${ends ? ` ${GLYPH_MID} week ends in ${esc(left(ends - nowMs()))}` : ''}</div></div></div>`;
    if (L.note && L.note.kind === 'too-new') h += `<p class="lg-msg">Your help starts counting once your account is a day old${L.note.at > nowMs() ? ` (in ${esc(left(L.note.at - nowMs()))})` : ''}.</p>`;
    if (L.note && L.note.kind === 'small') h += `<p class="lg-msg">Your help starts counting once your station reaches level ${int(L.note.need)}.</p>`;
    h += viewGrace(me);
    h += `<div class="lg-h">Chests</div><div class="lg-chests">` + (Array.isArray(g.chests) ? g.chests : []).filter(isObj).map(c => {
      const can = c.reached && !c.claimed && help;          // the server's rule: enough help to this league this week
      const need = helpNeed();
      const act = c.claimed ? `<span class="lg-ok">${TICK} Claimed</span>` : can ? btn('claim:' + int(c.tier), 'Claim', 'primary', L.busy ? ' disabled' : '') : c.reached ? `<span>${need ? `${need} more ${need === 1 ? 'point' : 'points'} to share` : 'Help first'}</span>` : `<span>${int(c.tasks)} tasks</span>`;
      return chestBox(c, can, act);
    }).join('') + `</div>`;
    if (!help) h += `<p class="lg-fine">Chests are shared by players who help this league this week: 10 points, or 1 if you were in the league before the week began.</p>`;
    h += `<div class="lg-h">This week's tasks</div>` + (Array.isArray(g.board) ? g.board : []).filter(isObj).map(t => {
      const tg = Math.max(1, int(t.target)), d = Math.min(tg, int(t.done)), f = TASK[t.kind] || (n => `${n} tasks`);
      const fin = d >= tg;
      return `<div class="lg-task${fin ? ' done' : ''}"><div class="lg-tl"><span>${esc(f(tg))}</span>${fin ? `<span class="lg-n lg-ok">${TICK} Done</span>` : `<span class="lg-n">${d} / ${tg}</span>`}</div><div class="lg-bar"><i style="--p:${Math.round(d / tg * 100)}%"></i></div></div>`;
    }).join('') + `<p class="lg-fine">Targets follow how many players help this week, so a small league can open every chest.</p>`;
    h += `<div class="lg-h">Signals</div><div class="lg-sigs">` + Object.keys(SIGNAL).map(k => btn('signal:' + k, SIGNAL[k], 'ghost', L.busy ? ' disabled' : '')).join('') + `</div>`;
    if (L.sigFlash) h += `<p class="lg-msg lg-sigmsg" role="status">${esc(L.sigFlash)}</p>`;   // beside the buttons, where a phone is looking
    const members = (Array.isArray(g.members) ? g.members : []).filter(isObj), bySeat = new Map(members.map(m => [int(m.seat), m]));
    const who = seat => { const m = bySeat.get(int(seat)); return m ? (m.you ? 'You' : m.name ? String(m.name) : 'A station') : 'A former player'; };
    const sigs = (Array.isArray(g.signals) ? g.signals : []).filter(s => isObj(s) && SIGNAL[s.signal]).slice(0, 6);
    if (sigs.length) h += `<div class="lg-feed">${sigs.map(s => `<div><b>${esc(who(s.seat))}</b>: ${esc(SIGNAL[s.signal])}</div>`).join('')}</div>`;
    h += `<div class="lg-h">Players</div>` + members.map(m => `<div class="lg-row${m.you ? ' me' : ''}"><div class="lg-x">${esc(m.you ? 'You' : m.name || 'A station')}</div><span class="lg-n">${int(m.points)} points</span></div>`).join('');
    if (L.confirm) h += `<div class="lg-msg lg-confirm" role="alertdialog"><b>Leave ${esc(g.name)}?</b><br>The help you gave this week stays with the league. You will need to wait 12 hours before you can join another league.<div class="lg-yn">${btn('leave-no', 'Stay', 'ghost')}${btn('leave-yes', 'Leave', 'danger')}</div></div>`;
    else h += btn('leave', 'Leave this league', 'ghost lg-leave');
    return h;
  }
  function render() {
    const w = wrap(); if (!w) { L.open = false; return; }
    let h;
    if (L.status !== 'on') h = `<p class="lg-msg">Leagues are not open just now.</p>`;
    else if (!signedIn()) h = viewSignedOut();
    else if (!L.me && L.err) h = viewError();
    else if (!L.me) h = `<p class="lg-fine">Loading your league…</p>`;
    else h = L.me.league ? viewLeague(L.me) : viewFind(L.me);
    if (L.flash) h = `<p class="lg-msg" role="status">${esc(L.flash)}</p>` + h;
    if (w._h === h) return;
    // the redraw keeps the keyboard where it was: the same button, if it is still there
    const fa = typeof document !== 'undefined' && document.activeElement && w.contains(document.activeElement) && document.activeElement.dataset ? document.activeElement.dataset.lg : null;
    w._h = h; w.innerHTML = h;
    const back = L.focus || fa; L.focus = null;
    if (back) { const el = [...w.querySelectorAll('[data-lg]')].find(x => x.dataset.lg === back); if (el && typeof el.focus === 'function') el.focus({ preventScroll: true }); }
  }
  async function loadList() {
    const r = await net('open'); L.list = r && r.ok && Array.isArray(r.leagues) ? r.leagues.filter(isObj).slice(0, 10) : 'error';
    render();
  }
  async function act(a) {
    if (L.busy) return;
    const M = meta(), pid = M && M.profile.playerId;
    if (a === 'signin') { if (typeof Overlays !== 'undefined') Overlays.closeSheet(); if (L.ui && typeof L.ui.openAccountSettings === 'function') L.ui.openAccountSettings(); return; }
    if (a === 'retry') { L.err = null; render(); await refresh(); if (L.me && !L.me.league) { L.list = null; render(); loadList(); } return; }
    if (a === 'list') { L.list = null; render(); loadList(); return; }
    // Leave asks first, inside the panel (a confirmation box would open behind the sheet), and says what it costs
    if (a === 'leave') { L.confirm = true; L.focus = 'leave-no'; render(); const c = document.querySelector('#sheet .lg-confirm'); if (c && c.scrollIntoView) c.scrollIntoView({ block: 'nearest' }); return; }   // Stay takes the focus
    if (a === 'leave-no') { L.confirm = false; L.focus = 'leave'; render(); return; }
    if (a === 'leave-yes') { L.confirm = false; return run('leave', {}); }
    if (a === 'find') return run('join', { playerId: pid });
    const [k, v] = a.split(':');
    if (k === 'join') return run('join', { playerId: pid, league: v });
    if (k === 'claim') return run('claim', { playerId: pid, week: L.me && L.me.week && L.me.week.id, tier: int(v) });
    if (k === 'claimlast') { const gr = L.me && graceOpen(L.me); if (gr) return run('claim', { playerId: pid, week: gr.week, tier: int(v) }); return; }
    if (k === 'signal') return run('signal', { signal: v });
  }
  async function run(path, body) {
    L.busy = true; L.flash = null; L.sigFlash = null; render();
    const r = await net(path, { method: 'POST', body });
    L.busy = false;
    if (isOff(r)) { setOff(true); render(); return; }
    if (r && r.ok) {
      if (path === 'claim') L.flash = r.duplicate ? 'You have already claimed this chest.' : `Chest opened: ${int(r.hours)} ${int(r.hours) === 1 ? 'hour' : 'hours'} of income is on its way as a gift.`;
      else if (path === 'join') { L.flash = 'Welcome to your league!'; setTimeout(() => report(true), 1500); }
      else if (path === 'leave') { L.flash = 'You have left the league.'; L.list = null; }
    } else if (path === 'signal') L.sigFlash = errText(r);
    else {
      L.flash = errText(r);
      if (r && (r.code === 'no-such-league' || r.code === 'league-full')) L.list = null;
    }
    await refresh();
    if (L.me && !L.me.league && L.list === null) loadList();
  }
  function open(ui) {
    if (L.status !== 'on' || typeof Overlays === 'undefined') return;
    L.ui = ui || L.ui; L.flash = null; L.sigFlash = null; L.confirm = false; style();
    const ir = introRec(); if (ir && !ir.seen) { ir.seen = nowMs(); dirty(); badges(); }   // the "New" mark and dot clear on the first open
    Overlays.sheet({ id: 'league', hue: 'amber', html: `<div class="sheet-kicker">Together</div><h2 class="sheet-title">League</h2><div class="lg-wrap"></div>`, actions: [], onClose: () => { L.open = false; } });
    L.open = true;
    const w = wrap();
    if (w) w.addEventListener('click', e => { const b = e.target.closest('[data-lg]'); if (b && !b.disabled) act(b.dataset.lg); });
    render();
    if (signedIn()) refresh().then(() => { if (L.me && !L.me.league) loadList(); });
  }
  // the menu row's right-hand words: the league's name, or a chest waiting
  function menuMeta() {
    if (isNew()) return '<span class="chip amber" data-shape="up">New</span>';
    const g = L.me && L.me.league;
    if (!signedIn() || !L.me) return '';
    const ready = graceReady(L.me) || (!!g && helped() && (Array.isArray(g.chests) ? g.chests : []).some(c => isObj(c) && c.reached && !c.claimed));
    return ready ? '<span class="chip amber" data-shape="up">Chest ready</span>' : g ? esc(g.name) : '';
  }
  const visible = () => L.status === 'on' && unlocked();

  if (typeof window !== 'undefined' && typeof document !== 'undefined') start();
  return {
    V, KINDS, UNLOCK_LEVEL, weekOf, weekStart, counts, record, report, probe, refresh, open, menuMeta, visible, isNew, unlocked, emblem,
    get status() { return L.status; }, get me() { return L.me; },
    _state: L, _onAccount: onAccount, _helped: helped, _curWeek: curWeek, _onSeen: onSeen, _reprobe: reprobe,
    _view: me => (me && me.league ? viewLeague(me) : viewFind(me || {})),   // the panel's markup, for the tests
  };
})();
