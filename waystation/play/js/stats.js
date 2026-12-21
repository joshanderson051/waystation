// ============================================================
// BUILD THE AGES — anonymous usage counts for the owner (STATS.md; the account Worker's POST /stats, src/usage.js)
// The same file in the seven worlds and Port Solace. What leaves the browser, at most once every few minutes and once
// when the page is hidden: the UTC day, a daily key, the days since this browser first played, the town's best level,
// how often each panel was opened, which systems first appeared and which town levels were first reached. No name,
// email, account, device id or address. The daily key is SHA-256(a random id kept in this browser | the game | the day):
// it changes every day, so the server can count a player once a day and see day-1 and day-7 returns, and nothing more.
// Off with Do Not Track or Global Privacy Control, when the player turns it off in Settings, offline, inside a test
// harness without an account address, and in browsers without crypto.subtle. Never blocks play: every step is guarded
// and nothing waits on the network.
// ============================================================
const Stats = (() => {
  'use strict';
  const SEND_MS = 5 * 60e3;            // at most one batch in five minutes while playing
  const FIRST_MS = 60e3;               // the first batch after a minute of play (the day's player count)
  const ID_KEY = 'bta.stats.id', FIRST_KEY = 'bta.stats.first', LV_KEY = 'bta.stats.levels';
  const PANELS = new Set(['build', 'station', 'market', 'fleet', 'expeditions', 'map', 'missions', 'registry', 'store', 'settings', 'eras',
    'workers', 'roads', 'battle', 'collection', 'resort', 'colonies', 'events', 'leagues', 'puzzle', 'pass', 'medals', 'achievements',
    'daily', 'account', 'interiors', 'fort', 'offers', 'more']);
  const SYSTEMS = new Set(['events', 'interiors', 'collection', 'battles', 'season', 'puzzle', 'colonies', 'medals', 'sprint', 'resort', 'leagues',
    'push', 'welcome', 'offers', 'account']);
  const G = {
    Meta: () => (typeof Meta !== 'undefined' ? Meta : null), Sim: () => (typeof Sim !== 'undefined' ? Sim : null),
    UI: () => (typeof UI !== 'undefined' ? UI : null), Account: () => (typeof Account !== 'undefined' ? Account : null),
    Ladder: () => (typeof Ladder !== 'undefined' ? Ladder : null), Info: () => (typeof GAME_INFO !== 'undefined' && GAME_INFO && GAME_INFO.id ? GAME_INFO : null),
  };
  const g = n => { try { return G[n]() || null; } catch (e) { return null; } };
  const store = () => { try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch (e) { return null; } };
  const dayOf = t => new Date(t).toISOString().slice(0, 10);
  const now = () => Date.now();

  let pend = null;                     // {day, panels:{}, unlocks:Set, levels:Set}
  let lastSent = 0, startedAt = 0, wrapped = false, timer = null, sentDay = '';

  // ---------------------------------------------------------------- may this browser count at all?
  function privacyOff() {
    try {
      const n = typeof navigator !== 'undefined' ? navigator : {};
      if (n.globalPrivacyControl === true) return true;
      const dnt = n.doNotTrack || (typeof window !== 'undefined' && window.doNotTrack) || n.msDoNotTrack;
      return dnt === '1' || dnt === 'yes';
    } catch (e) { return true; }
  }
  function settingOff() { try { const M = g('Meta'); return !!(M && M.profile && M.profile.settings && M.profile.settings.noStats); } catch (e) { return false; } }
  function base() { try { const A = g('Account'); const b = A && A.config && A.config.apiBase; return /^https:\/\/\S+$/.test(b || '') ? b : ''; } catch (e) { return ''; } }
  function on() {
    if (privacyOff() || settingOff() || !base()) return false;
    if (typeof crypto === 'undefined' || !crypto.subtle || typeof TextEncoder === 'undefined') return false;
    return !(typeof navigator !== 'undefined' && navigator.onLine === false);
  }

  // ---------------------------------------------------------------- the browser's own random id and first day (never sent)
  function install() {
    const s = store(); if (!s) return null;
    let id = s.getItem(ID_KEY), first = s.getItem(FIRST_KEY);
    if (!id || !/^[0-9a-f]{32}$/.test(id)) {
      const b = new Uint8Array(16); crypto.getRandomValues(b);
      id = Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
      first = dayOf(now());
      try { s.setItem(ID_KEY, id); s.setItem(FIRST_KEY, first); } catch (e) { return null; }
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(first || '')) { first = dayOf(now()); try { s.setItem(FIRST_KEY, first); } catch (e) { /* kept for this page */ } }
    return { id, first };
  }
  async function keyFor(id, game, day) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${id}|${game}|${day}`));
    return Array.from(new Uint8Array(buf), x => x.toString(16).padStart(2, '0')).join('');
  }
  function gameId() { const I = g('Info'); return I ? String(I.id) : 'portsolace'; }

  // ---------------------------------------------------------------- counting (in memory until the next batch)
  function bucket() {
    const d = dayOf(now());
    if (pend && pend.day !== d) { flush(true); }   // yesterday's counts go out under yesterday's day
    if (!pend) pend = { day: d, panels: {}, unlocks: new Set(), levels: new Set(), n: 0 };
    return pend;
  }
  function panel(id) {
    if (!PANELS.has(id) || !on()) return;
    const b = bucket(); b.panels[id] = Math.min(200, (b.panels[id] || 0) + 1); b.n++;
  }
  function unlock(id) {
    if (!SYSTEMS.has(id) || !on()) return;
    const b = bucket(); b.unlocks.add(id); b.n++;
  }
  function bestLevel() {
    try { const M = g('Meta'); if (M && typeof M.bestLevel === 'function') return Math.max(1, Math.min(30, M.bestLevel() | 0)); } catch (e) { /* below */ }
    try { const S = g('Sim'); return Math.max(1, Math.min(30, (S && S.state && S.state.level) | 0)); } catch (e) { return 1; }
  }
  // town levels first reached in this browser (each counted once, the day it is reached)
  function levelCheck() {
    if (!on()) return;
    const s = store(); if (!s) return;
    let seen = []; try { seen = JSON.parse(s.getItem(LV_KEY) || '[]'); } catch (e) { seen = []; }
    if (!Array.isArray(seen)) seen = [];
    const top = bestLevel(), b = bucket();
    for (let l = 1; l <= top; l++) if (!seen.includes(l)) { b.levels.add(l); seen.push(l); b.n++; }
    try { s.setItem(LV_KEY, JSON.stringify(seen.slice(0, 30))); } catch (e) { /* counted again next time */ }
  }

  // ---------------------------------------------------------------- sending
  async function flush(beacon) {
    const b = pend;
    if (!b || !on()) return false;
    const inst = install(); if (!inst) return false;
    const today = dayOf(now());
    if (b.day !== today && b.day !== dayOf(now() - 86400e3)) { pend = null; return false; }   // older than yesterday: dropped
    if (!b.n && sentDay === b.day) return false;    // nothing new, and today's player is already counted
    pend = null;
    let k; try { k = await keyFor(inst.id, gameId(), b.day); } catch (e) { return false; }
    const age = Math.max(0, Math.min(400, Math.round((Date.parse(b.day) - Date.parse(inst.first)) / 86400e3)));
    const body = { v: 1, day: b.day, k, age, level: bestLevel() };
    const pk = Object.keys(b.panels).slice(0, 40); if (pk.length) { body.panels = {}; for (const id of pk) body.panels[id] = b.panels[id]; }
    if (b.unlocks.size) body.unlocks = Array.from(b.unlocks).slice(0, 32);
    if (b.levels.size) body.levels = Array.from(b.levels).slice(0, 30);
    const I = g('Info'), url = `${base()}/stats${I ? `?game=${encodeURIComponent(I.id)}` : ''}`;
    const text = JSON.stringify(body);
    lastSent = now(); sentDay = b.day;
    try {
      if (beacon && typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
        return navigator.sendBeacon(url, new Blob([text], { type: 'text/plain' }));
      }
      if (typeof fetch === 'function') {
        fetch(url, { method: 'POST', body: text, headers: { 'content-type': 'text/plain' }, mode: 'cors', credentials: 'omit', keepalive: true }).catch(() => {});
        return true;
      }
    } catch (e) { /* the counts are lost: play goes on */ }
    return false;
  }
  // a hidden page sends with sendBeacon; the hash is worked out ahead, so the beacon leaves before the page goes away
  let readyKey = null;
  async function prime() {
    try { const inst = install(); if (!inst) return; const d = dayOf(now()); if (!readyKey || readyKey.day !== d) readyKey = { day: d, k: await keyFor(inst.id, gameId(), d) }; } catch (e) { readyKey = null; }
  }
  function beaconNow() {
    const b = pend;
    if (!b || !on() || !readyKey || readyKey.day !== b.day) { flush(true); return; }
    if (!b.n && sentDay === b.day) return;
    const inst = install(); if (!inst) return;
    pend = null;
    const age = Math.max(0, Math.min(400, Math.round((Date.parse(b.day) - Date.parse(inst.first)) / 86400e3)));
    const body = { v: 1, day: b.day, k: readyKey.k, age, level: bestLevel() };
    const pk = Object.keys(b.panels).slice(0, 40); if (pk.length) { body.panels = {}; for (const id of pk) body.panels[id] = b.panels[id]; }
    if (b.unlocks.size) body.unlocks = Array.from(b.unlocks).slice(0, 32);
    if (b.levels.size) body.levels = Array.from(b.levels).slice(0, 30);
    const I = g('Info'), url = `${base()}/stats${I ? `?game=${encodeURIComponent(I.id)}` : ''}`;
    lastSent = now(); sentDay = b.day;
    try { if (typeof navigator.sendBeacon === 'function') navigator.sendBeacon(url, new Blob([JSON.stringify(body)], { type: 'text/plain' })); } catch (e) { /* lost */ }
  }

  // ---------------------------------------------------------------- hooks into the game
  function hook() {
    if (wrapped) return;
    const ui = g('UI'); if (!ui || typeof ui.openPanel !== 'function' || !ui.ctx) return;
    wrapped = true;
    const open = ui.openPanel;
    ui.openPanel = function (id) { const r = open.apply(this, arguments); try { if (typeof id === 'string') panel(id); } catch (e) { /* counting never disturbs play */ } return r; };
    const L = g('Ladder'); if (L && typeof L.onReveal === 'function') L.onReveal(id => { try { unlock(typeof id === 'string' ? id : id && id.id); } catch (x) { /* never */ } });
    const S = g('Sim'); if (S && typeof S.on === 'function') S.on('levelup', () => { try { levelCheck(); } catch (e) { /* never */ } });
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') beaconNow(); else prime(); });
    if (typeof window !== 'undefined') window.addEventListener('pagehide', () => beaconNow());
  }
  function tick() {
    try {
      if (!on()) return;
      hook(); if (!wrapped) return;
      const t = now();
      if (!startedAt) { startedAt = t; prime(); levelCheck(); return; }
      bucket();
      if (t - startedAt < FIRST_MS) return;
      if (!lastSent || t - lastSent >= SEND_MS || sentDay !== pend.day) { flush(false); prime(); }
    } catch (e) { /* never in the way */ }
  }
  if (typeof setInterval === 'function' && typeof document !== 'undefined') {
    // the panel hook goes in as soon as the HUD is up, so the first panels of a visit are counted too
    const early = setInterval(() => { try { if (on()) hook(); if (wrapped) clearInterval(early); } catch (e) { clearInterval(early); } }, 1000);
    timer = setInterval(() => { const ui = g('UI'); if (ui && ui.ctx && document.visibilityState !== 'hidden' && (document.body.getAttribute('data-screen') || 'game') === 'game') tick(); }, 15e3);
  }
  return { on, panel, unlock, flush, tick, _pending: () => pend, _key: keyFor, privacyOff, SEND_MS };
})();
