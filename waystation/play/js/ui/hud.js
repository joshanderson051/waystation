// ============================================================
// PORT SOLACE v2 — ui/hud.js
// Engineer H. Source of truth: DESIGN2.md 0.4 (the UI facade, verbatim),
// 0.6 (bus events), 0.7 (body attributes), 2.4 (layout), 2.6 (motion),
// 5.1 (keys), 5.4 (title ids), 8 (accessibility); DESIGN.md 12.2 (hint table).
//
// Builds the status bar, command rail, panel host, notices and context bar
// into the shells index.html provides; binds Sim / Meta / Engine / Store;
// exposes `UI`. Every call into Meta, Engine and Store goes through the
// three adapters in section 0 so the integrator can alias names in one place.
//
// Exports (globals): UI, MetaAdapter, EngineAdapter, StoreAdapter
// ============================================================
'use strict';

// ------------------------------------------------------------
// 0. Adapters. Each call is guarded: a missing global or method returns a
//    harmless fallback and never throws into the HUD.
// ------------------------------------------------------------
const has = (obj, fn) => typeof obj !== 'undefined' && obj && typeof obj[fn] === 'function';
const call = (obj, fn, args, dflt) => { try { return has(obj, fn) ? obj[fn].apply(obj, args) : dflt; } catch (e) { console.warn(`[hud] ${fn} failed`, e); return dflt; } };
const S = () => (typeof Sim !== 'undefined' && Sim.state) ? Sim.state : null;

// Meta (0.5, section 4). The only place that spells Meta method names.
const MetaAdapter = {
  _settings: {},
  present() { return typeof Meta !== 'undefined' && !!Meta; },
  profile() { return (typeof Meta !== 'undefined' && Meta && Meta.profile) || null; },
  settings() { const p = this.profile(); if (p) { p.settings = p.settings || {}; return p.settings; } return this._settings; },
  saveSettings() { call(Meta, 'save', [], undefined); },
  // read model
  hopper(r, c) { return call(Meta, 'hopper', [r, c], null); },
  build(r, c) { return call(Meta, 'build', [r, c], null); },
  upgrade(r, c) { return call(Meta, 'upgrade', [r, c], null); },
  am() { if (typeof Meta !== 'undefined' && Meta && Meta.am != null) return Number(typeof Meta.am === 'function' ? Meta.am() : Meta.am) || 0; const p = this.profile(); return p ? Number(p.am) || 0 : 0; },
  rank() { const r = (typeof Meta !== 'undefined' && Meta && Meta.rank) ? (typeof Meta.rank === 'function' ? Meta.rank() : Meta.rank) : null; return r || { level: 1, title: 'Ensign', xp: 0, next: 300, pct: 0 }; },
  sectors() { return call(Meta, 'sectors', [], []) || []; },
  onlyHere(id) { return call(Meta, 'onlyHere', [id], null); },
  expeditions() { return call(Meta, 'expeditions', [], []) || []; },
  missions() { return call(Meta, 'missions', [], []) || []; },
  daily() { return call(Meta, 'daily', [], null); },
  collection() { return call(Meta, 'collection', [], { ships: [], species: [], artifacts: [] }) || { ships: [], species: [], artifacts: [] }; },
  charts(sectorId) { if (has(Meta, 'charts')) return Number(Meta.charts(sectorId)) || 0; const p = this.profile(); return p && p.charts ? Number(p.charts[sectorId]) || 0 : 0; },
  slots() {
    if (has(Meta, 'expeditionSlots')) {
      const v = Meta.expeditionSlots();
      if (v && typeof v === 'object') return v;                       // already {used, max}
      /*col:slots*/ const col = typeof Colonies !== 'undefined' && Colonies.on ? Colonies.busySlots() : 0;   // a founding voyage holds a slot (colonies.js)
      return { used: this.expeditions().filter(x => x.status === 'out').length + col, max: Number(v) || 0 };   // Meta returns the slot count
    }
    const s = S(); const T = s && typeof Sim !== 'undefined' ? Sim.totals() : null; const max = T ? Math.min(3, 1 + (T.counts.comms ? 1 : 0) + (T.counts.shipyard ? 1 : 0)) : 1; return { used: this.expeditions().filter(x => x.status === 'out').length, max }; },
  activeSector() { const s = S(); return (s && s.sector) || (this.profile() && this.profile().activeSector) || 'home'; },
  sectorDef(id) { if (typeof SECTORS === 'undefined' || !SECTORS) return { id, name: id }; return Array.isArray(SECTORS) ? SECTORS.find(x => x.id === id) : Object.assign({ id }, SECTORS[id] || { name: id }); },
  readyCells() { const s = S(); if (!s || !has(Sim, 'cells')) return []; const out = []; for (const { r, c } of Sim.cells()) { const h = this.hopper(r, c); if (h && h.ready) out.push({ r, c, bank: h.bank }); } return out; },
  bankedTotal() { const s = S(); if (!s || !has(Sim, 'cells')) return 0; let t = 0; for (const { r, c } of Sim.cells()) { const h = this.hopper(r, c); if (h) t += Math.floor(h.bank || 0); } return t; },
  buildingCells() { const s = S(); if (!s || !has(Sim, 'cells')) return []; const out = []; for (const { r, c, m } of Sim.cells()) { const b = this.build(r, c); if (b && b.building) out.push({ r, c, id: m.id, remainingMs: b.remainingMs, totalMs: b.totalMs, skipAM: b.skipAM }); } return out; },
  canCollectAll() { if (typeof Meta !== 'undefined' && Meta && Meta.canCollectAll != null) return typeof Meta.canCollectAll === 'function' ? !!Meta.canCollectAll() : !!Meta.canCollectAll; return this.rank().level >= 3; },
  // A1.2 territory: Meta.plot() -> { ring, rings, r0, c0, r1, c1, cells, next: { ring, cost, ms, cells, affordable } | null, clearing: { ring, endsAt, remainingMs, totalMs, skipAM } | null }
  // before S lands, the whole grid is the plot (flagged `whole` so the HUD hides expansion)
  plot() {
    if (has(Meta, 'plot')) { const p = Meta.plot(); if (p) return p; }
    const s = S(); if (!s || !s.grid || !s.grid.length) return null;
    const rows = s.grid.length, cols = s.grid[0].length;
    return { ring: 0, rings: 0, r0: 0, c0: 0, r1: rows - 1, c1: cols - 1, cells: rows * cols, next: null, clearing: null, whole: true };
  },
  inPlot(r, c) { if (has(Sim, 'inPlot')) return !!Sim.inPlot(r, c); const p = this.plot(); return !p || (r >= p.r0 && r <= p.r1 && c >= p.c0 && c <= p.c1); },
  expandPlot() { return call(Meta, 'expandPlot', [], { ok: false, why: 'Territory needs the station link (Meta)' }); },
  skipPlot() { return call(Meta, 'skipPlot', [], { ok: false, why: 'Territory needs the station link (Meta)' }); },
  // A1.3 achievements: Meta.achievements() -> [{ id, title, desc, icon, fam, tier, progress, goal, nextAM, claimable, done }]
  achievements() { return call(Meta, 'achievements', [], []) || []; },
  claimAchievement(id) { return call(Meta, 'claimAchievement', [id], null); },
  achievementBadge() { if (has(Meta, 'achievementBadge')) return Number(Meta.achievementBadge()) || 0; return this.achievements().filter(a => a.claimable).length; },
  // A5 liveries: Meta.liveries() -> [{ id, name, desc, sector, strip, seam, rim, hubCore, owned, active, source }], Meta.livery() -> the active definition
  liveries() {
    const l = call(Meta, 'liveries', [], null); if (Array.isArray(l) && l.length) return l;
    const L = (typeof LIVERIES !== 'undefined' && Array.isArray(LIVERIES) && LIVERIES.length) ? LIVERIES : [{ id: 'default', name: 'Standard', strip: 'family', seam: '#8FD3E8', rim: '#F3E9D6', hubCore: '#F3E9D6' }];
    return L.map(d => Object.assign({}, d, { owned: d.id === 'default', active: d.id === 'default', source: d.id === 'default' ? 'default' : d.sector ? 'sector' : 'store' }));
  },
  livery() { const d = call(Meta, 'livery', [], null); if (d && d.id) return d; const L = this.liveries(); return L.find(x => x.active) || L[0]; },
  liveryTokens() { if (has(Meta, 'liveryTokens')) return Number(Meta.liveryTokens()) || 0; const p = this.profile(); return p && p.entitlements && p.entitlements.tokens ? Number(p.entitlements.tokens.livery) || 0 : 0; },
  setLivery(id) { return call(Meta, 'setLivery', [id], { ok: false, why: 'Liveries need the station link (Meta)' }); },
  redeemLiveryToken(id) { return call(Meta, 'redeemLiveryToken', [id], { ok: false, why: 'Liveries need the station link (Meta)' }); },
  // mutators
  collect(r, c) { return call(Meta, 'collect', [r, c], 0); },
  collectAll() { return call(Meta, 'collectAll', [], 0); },
  skipBuild(r, c) { return call(Meta, 'skipBuild', [r, c], false); },
  upgradeModule(r, c) { return call(Meta, 'upgradeModule', [r, c], false); },
  launchExpedition(id) { return call(Meta, 'launchExpedition', [id], false); },
  // expedition ids are numbers in Meta but arrive as strings from data attributes
  expId(id) { const n = Number(id); return id !== '' && id != null && Number.isFinite(n) ? n : id; },
  claimExpedition(id) { return call(Meta, 'claimExpedition', [this.expId(id)], null); },
  skipExpedition(id) { return call(Meta, 'skipExpedition', [this.expId(id)], false); },
  claimMission(id) { return call(Meta, 'claimMission', [id], null); },
  claimDaily() { return call(Meta, 'claimDaily', [], null); },
  repairStreak() { return call(Meta, 'repairStreak', [], false); },
  unlockSector(id, withAM) { return call(Meta, 'unlockSector', [id, { withAM: !!withAM }], false); },
  switchSector(id) { return call(Meta, 'switchSector', [id], null); },
  spendAM(n, reason) { return call(Meta, 'spendAM', [n, reason], false); },
  exportSave() { return call(Meta, 'export', [], ''); },
  importSave(json) { return call(Meta, 'import', [json], false); },
  scrapStation() { if (has(Meta, 'newStationHere')) { Meta.newStationHere(); return true; } if (has(Sim, 'reset')) { Sim.reset(); return true; } return false; },
  resetProfile() { if (has(Meta, 'resetProfile')) return Meta.resetProfile(); try { localStorage.removeItem('portsolace.profile.v2'); localStorage.removeItem('portsolace-save-v1'); } catch (e) { /* ignore */ } location.reload(); return true; },
};

// Engine (0.3)
const EngineAdapter = {
  present() { return typeof Engine !== 'undefined' && !!Engine; },
  placing() { return this.present() ? Engine.placing || null : null; },
  setPlacing(id) { if (this.present()) Engine.placing = id || null; },
  selected() { return this.present() ? Engine.selected || null : null; },
  setSelected(cell) { if (this.present()) Engine.selected = cell || null; },
  hover() { return this.present() ? Engine.hover || null : null; },
  on(evt, fn) { call(Engine, 'on', [evt, fn], undefined); },
  cellToScreen(r, c) { return call(Engine, 'cellToScreen', [r, c], null); },
  setPaused(b) { call(Engine, 'setPaused', [!!b], undefined); },
  setSector(def, state) { call(Engine, 'setSector', [def, state], undefined); },
  // body[data-perf] is the override the engine reads (0.7, stage.js readBody); removing it returns to automatic tiers
  setPerf(tier) { if (tier === 'auto' || tier == null) document.body.removeAttribute('data-perf'); else document.body.setAttribute('data-perf', String(Math.max(0, Math.min(2, Number(tier) | 0)))); },
  perf() { if (!this.present() || !Engine.perf) return null; const p = typeof Engine.perf === 'function' ? Engine.perf() : Engine.perf; return p && p.fps != null ? p : null; },
  camera() { return this.present() && Engine.camera ? Engine.camera : null; },
  focusCell(r, c, o) { const cam = this.camera(); if (cam && typeof cam.focusCell === 'function') cam.focusCell(r, c, o || { zoom: 1.6, ms: 600 }); },
  avoid(rect) { const cam = this.camera(); if (cam && typeof cam.avoid === 'function') cam.avoid(rect); },
  fx(name, ...args) { if (!this.present() || !Engine.fx || typeof Engine.fx[name] !== 'function') return null; try { return Engine.fx[name](...args); } catch (e) { return null; } },
  // A6.2 texture preload: Engine.loading -> { done, total, pct } (a plain object or a getter/function); null when the engine has none
  loading() {
    if (!this.present() || Engine.loading == null) return null;
    let o; try { o = typeof Engine.loading === 'function' ? Engine.loading() : Engine.loading; } catch (e) { return null; }
    if (!o || typeof o !== 'object') return null;
    const total = Number(o.total) || 0, done = Number(o.done) || 0;
    let pct = total > 0 ? done / total * 100 : (o.pct != null ? Number(o.pct) : 100);
    if (total <= 0 && pct > 0 && pct <= 1) pct *= 100;
    return { done, total, pct: Number.isFinite(pct) ? Math.max(0, Math.min(100, pct)) : 100 };
  },
};

// Store (7.2)
const StoreAdapter = {
  present() { return typeof Store !== 'undefined' && !!Store; },
  mode() { return this.present() && Store.mode ? Store.mode : 'sandbox'; },
  off() { return this.mode() === 'off'; },                   // inside a store app: nothing is for sale
  catalog() { const c = call(Store, 'catalog', [], null); if (Array.isArray(c)) return c; if (typeof STORE_CATALOG !== 'undefined' && Array.isArray(STORE_CATALOG)) return STORE_CATALOG; return []; },
  purchase(sku, opts) { const p = call(Store, 'purchase', [sku, opts || {}], null); return p && typeof p.then === 'function' ? p : Promise.resolve(p || { ok: false, why: 'Store unavailable' }); },
  restore(email) { const p = call(Store, 'restore', [email], null); return p && typeof p.then === 'function' ? p : Promise.resolve(p || { ok: false, why: 'Store unavailable' }); },
  // TREASURY.md: the Specials and the Treasury (store.js talks to the Workers; every call resolves, never rejects)
  _p(fn, args, dflt) { const p = call(Store, fn, args, null); return p && typeof p.then === 'function' ? p.catch(() => dflt) : Promise.resolve(p || dflt); },
  offersOn() { return !!call(Store, 'offersOn', [], false); },
  offers(force) { return this._p('offers', [{ force: !!force }], { ok: false, why: 'no-backend', offers: [] }); },
  canDeposit() { return !!call(Store, 'canDeposit', [], false); },
  treasury() { return this._p('treasury', [], { ok: false, why: 'unavailable' }); },
  withdraw(gold, hours) { return this._p('withdraw', [gold, hours], { ok: false, why: 'unavailable' }); },
  offer() { return this.catalog().some(i => i.offer || i.featured); },
};

// Account (A2.1): email and password cloud saves. Absent client -> every call resolves { ok:false, why }.
const AccountAdapter = {
  OFF: 'Cloud saves are not connected yet',
  present() { return typeof Account !== 'undefined' && !!Account; },
  available() { return this.present() && Account.available !== false && this.state().available !== false; },
  state() { const s = this.present() && Account.state; return s || { available: false, signedIn: false, user: null, syncing: false, dirty: false, lastSyncAt: 0, lastError: null, cloud: null }; },
  on(evt, fn) { call(Account, 'on', [evt, fn], undefined); },
  _p(fn, args) {
    if (!this.present() || typeof Account[fn] !== 'function') return Promise.resolve({ ok: false, why: this.OFF });
    let r; try { r = Account[fn].apply(Account, args); } catch (e) { return Promise.resolve({ ok: false, why: (e && e.message) || 'Something went wrong' }); }
    return r && typeof r.then === 'function' ? r.catch(e => ({ ok: false, why: (e && e.message) || 'Something went wrong' })) : Promise.resolve(r || { ok: false, why: this.OFF });
  },
  signup(email, password) { return this._p('signup', [email, password]); },
  login(email, password) { return this._p('login', [email, password]); },
  logout() { return this._p('logout', []); },
  recover(email, phrase, newPassword) { return this._p('recover', [email, phrase, newPassword]); },
  forgot(email) { return this._p('forgot', [email]); },
  reset(token, newPassword) { return this._p('reset', [token, newPassword]); },
  resetToken() { const t = this.present() && Account.resetToken; return typeof t === 'string' && t ? t : null; },   // from ?reset=<token> in the email link
  clearResetToken() { call(Account, 'clearResetToken', [], undefined); },
  deleteAccount(password) { return this._p('deleteAccount', [password]); },
  newPhrase(password) { return this._p('newPhrase', [password]); },   // Settings: a new recovery phrase (POST /recovery/new)
  // Sign in with Apple, in the App Store app only (account.js BTANative)
  appleAvailable() { return this.present() && !!Account.appleAvailable; },
  signInWithApple(password, pending) { return this._p('signInWithApple', [password, pending]); },
  deleteAccountWithApple() { return this._p('deleteAccountWithApple', []); },
  syncNow() { return this._p('syncNow', []); },
  // Account.ui.choose({ local, cloud }) -> Promise<'local'|'cloud'> is the HUD's chooser sheet
  setChooser(fn) { if (!this.present()) return; Account.ui = Account.ui || {}; Account.ui.choose = fn; },
};

// ------------------------------------------------------------
// 1. Constants
// ------------------------------------------------------------
const MID2 = GLYPH.mid;
const KEY_PANEL = { b: 'build', s: 'station', m: 'market', f: 'fleet', e: 'expeditions', g: 'map', j: 'missions', r: 'registry' };
const regOf = name => (typeof registryOf === 'function') ? registryOf(name) : 'PS-0000';
// A4 phone layout: the same query as style.css section 30b. CSS folds the bridge; the HUD keys the
// behaviour that CSS cannot express off it (sheet peek and drag, the dock's More sheet, the menu).
const PHONE_MQ = '(max-width: 760px), ((pointer: coarse) and (max-width: 1023px))';
const MORE_PANELS = ['market', 'fleet', 'expeditions', 'registry', 'store', 'settings'];
// M3 (the Port Solace move): the bridge page on the old address reads that origin's waystation… storage and sends it
// back to play/import.html in the URL fragment. Offered only where the game now lives (and on local test hosts).
const MOVE_BRIDGE = 'https://joshanderson051.github.io/move/';
const MOVE_HOSTS = ['portsolace.com', 'www.portsolace.com', 'localhost', '127.0.0.1'];
// Build the Ages: the hub's address when this game is one of its worlds, for the way back to every game (top bar, title
// screen, menu, Settings). Port Solace gets <meta name="bta-hub"> only where space.buildtheages.com serves it (the bta-space
// Worker adds it); a Build the Ages game carries it in GAME_INFO.hub. Everywhere else, portsolace.com included, it is the
// hub's public address: Port Solace is one Build the Ages world like the others. (account.js reads the tag on its own, so the
// sign-in hand-off still runs only where the tag is.)
const HUB_HOME = 'https://buildtheages.com/';
const HUB_URL = (() => {
  try {
    const m = document.querySelector('meta[name="bta-hub"]');
    const v = String((typeof GAME_INFO !== 'undefined' && GAME_INFO && GAME_INFO.hub) || (m && m.getAttribute('content')) || HUB_HOME);
    return /^https:\/\/[^\s"'<>`]+$/.test(v) ? v : HUB_HOME;
  } catch (e) { return HUB_HOME; }
})();
// The way back to the hub, keeping a store app's ?app=<shell> (store.js): sessionStorage belongs to one address, so the
// hub only learns it is inside a store app from the link. Read when a link is drawn (store.js loads after this file).
const hubHref = () => {
  try {
    const shell = typeof Store !== 'undefined' && Store ? Store.shell : '';
    if (!shell) return HUB_URL;
    const u = new URL(HUB_URL); u.searchParams.set('app', shell); return u.href;
  } catch (e) { return HUB_URL; }
};
// the hub's temple mark, as the hub draws it
const hubMark = (size = 18) => `<svg class="ic hub-mark" viewBox="0 0 32 32" width="${size}" height="${size}" aria-hidden="true"><path d="M4 26h24M7 26V13m6 13V13m6 13V13m6 13V13M4 13h24L16 5z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
// achievement tiers arrive as 1..3 or as a word (TIER_WORDS comes from panels.js)
const tierName = t => typeof t === 'string' ? t.toLowerCase() : (t >= 1 && t <= 3 ? TIER_WORDS[t - 1] : '');

// ------------------------------------------------------------
// 2. UI
// ------------------------------------------------------------
const UI = {
  panel: null,            // open panel id | null (facade)
  _inst: null,            // { update, destroy } of the open panel
  started: false,
  _focusShip: { id: null, until: 0 },
  _cond: null, _alert: { kind: null, until: 0 },
  _pendingOffline: null,
  _bootTimer: 0,
  _tipTimer: 0,
  sig: {},
  ctx: null,
  _phoneMq: null, _peek: false,   // A4
  get phone() { return !!(this._phoneMq && this._phoneMq.matches); },

  // ---------------------------------------------------------- init (0.4)
  init() {
    const body = document.body;
    Motion.init();
    const st = MetaAdapter.settings();
    if (st.motion) Motion.setOverride(st.motion);
    Sound.bind(st, () => MetaAdapter.saveSettings());
    Overlays.init({ sound: Sound });
    body.setAttribute('data-store', StoreAdapter.mode());
    // A store app (store.js appShell) sells nothing, so the Store panel leaves the rail and the More sheet;
    // style.css hides the other ways in (the Antimatter +, Sector Pass, Restore purchases) under body[data-store="off"]
    if (StoreAdapter.off()) for (const list of [PANEL_DEFS, MORE_PANELS]) { const i = list.findIndex(p => (p && p.id) === 'store' || p === 'store'); if (i >= 0) list.splice(i, 1); }
    // UX-1219: Collection (theme packs, ui/collection.js) is a row under the phone's More; Battle takes the dock place
    if (PANEL_DEFS.some(p => p.id === 'collection') && !MORE_PANELS.includes('collection')) MORE_PANELS.push('collection');
    if (st.perf != null && st.perf !== 'auto') EngineAdapter.setPerf(st.perf);
    // 7.2: the store asks the HUD to confirm a purchase; sandbox copy says so plainly
    if (StoreAdapter.present() && Store.ui) {
      Store.ui.confirm = req => Overlays.confirm(
        `Buy ${req.title}?`,
        `${esc(req.desc || '')}${req.content ? `<p class="offer-line">${esc(Fmt.cap(shopContentLine(req.content)))}</p>` : ''}` +
        (StoreAdapter.canDeposit() ? `<p class="fine">${icon('cloud', 12)}<span>It goes into your Treasury, shared by every game on your account.</span></p>` : '') +
        `<div class="price-line"><span>Price</span><b class="num">${esc(req.priceLabel || '')}</b></div>` +
        (req.testMode || StoreAdapter.mode() !== 'stripe' ? `<p class="test-note">${GLYPH.sq} Test mode. Nothing is charged.</p>` : `<p class="fine">You will be taken to a secure checkout page.</p>`),
        null, { kind: 'store', yes: req.testMode || StoreAdapter.mode() !== 'stripe' ? `Buy ${MID2} test` : `Buy ${MID2} ${req.priceLabel || ''}`, am: true, tag: `Store ${MID2} ${StoreAdapter.mode() === 'stripe' ? 'Checkout' : 'Sandbox'}` });
    }

    this.buildStatusBar();
    this.buildRail();
    this.buildContextBar();
    this.buildNotices();
    this.buildTitleHub();
    if (typeof BattlePanel !== 'undefined') BattlePanel.installHud(this);   /*bt:hud*/
    // A4 phone: the layout query drives the sheet peek, More and the menu (CSS reads the same query)
    try {
      this._phoneMq = matchMedia(PHONE_MQ);
      const sync = () => this.onPhoneChange();
      if (this._phoneMq.addEventListener) this._phoneMq.addEventListener('change', sync); else if (this._phoneMq.addListener) this._phoneMq.addListener(sync);
    } catch (e) { this._phoneMq = null; }
    this.onPhoneChange();
    this.bindSheetDrag();
    // title screen and any static markup: <span class="ic-slot" data-icon="..."> gets its SVG
    for (const el of $$('.ic-slot[data-icon]')) if (!el.firstChild) el.innerHTML = icon(el.dataset.icon, 14);
    this.ctx = {
      ui: this, meta: MetaAdapter, engine: EngineAdapter, store: StoreAdapter, account: AccountAdapter, sound: Sound, state: S,
    };

    // first gesture starts audio (section 9)
    const gesture = () => { Sound.init(); window.removeEventListener('pointerdown', gesture); window.removeEventListener('keydown', gesture); };
    window.addEventListener('pointerdown', gesture); window.addEventListener('keydown', gesture);

    // interaction sounds and tooltips, delegated once
    document.addEventListener('mouseover', e => {
      const t = e.target.closest && e.target.closest('.btn, .rail-btn, .card, .ptab, .seg > button, .am-tile, .node, .ship-row, .sil-card');
      if (t && !t.disabled && !t._hov) { t._hov = true; Sound.hover(); t.addEventListener('mouseleave', () => { t._hov = false; }, { once: true }); }
      const tip = e.target.closest && e.target.closest('[data-tip]');
      clearTimeout(this._tipTimer);
      if (tip) { this._tipTimer = setTimeout(() => Overlays.tooltipFor(tip, `<div class="tt-body">${esc(tip.dataset.tip)}</div>`, tip.dataset.tipHue || 'var(--ivory)'), 350); tip.addEventListener('mouseleave', () => { clearTimeout(this._tipTimer); Overlays.hideTooltip(); }, { once: true }); }
    });
    document.addEventListener('click', e => {
      const t = e.target.closest && e.target.closest('.btn, .rail-btn, .ptab, .seg > button, .am-tile');
      if (t && !t.disabled && !t.closest('#modal') && !t.closest('#sheet')) Sound.click();
    });

    // rail, status bar, context bar handlers
    $('#rail').addEventListener('click', e => {
      if (e.target.closest('.rail-btn[data-more]')) { this.openMore(); return; }
      if (e.target.closest('.rail-btn[data-colonies]')) { if (typeof ColonyPanel !== 'undefined') ColonyPanel.show(); return; }   /*col:rail*/
      const b = e.target.closest('.rail-btn[data-panel]'); if (!b) return;
      // A4: on a phone the active dock button lifts a peeking sheet before it closes anything
      if (this.phone && this.panel === b.dataset.panel && this._peek) { this.setPeek(false); return; }
      this.openPanel(this.panel === b.dataset.panel ? null : b.dataset.panel);
    });
    const menuBtn = $('#sb-menu'); if (menuBtn) menuBtn.addEventListener('click', () => this.openMenu());
    $('#sb-sector').addEventListener('click', () => this.openPanel('map'));
    $('#btn-am-plus').addEventListener('click', e => { e.stopPropagation(); this.openPanel('store'); });
    $('#btn-daily').addEventListener('click', () => this.openDaily());
    // 2026-12-08: reputation explains itself; residents open the shortage or the recruit drive
    for (const [sel, fn] of [['#ro-rep', () => this.repSheet()], ['#ro-people', () => { const c = has(Sim, 'condition') ? Sim.condition() : null; if (c && (c.cause || c.recovering)) this.crisisSheet(); else this.recruitSheet(); }]]) {
      const el = $(sel); if (!el) continue;
      el.setAttribute('role', 'button'); el.tabIndex = 0; el.classList.add('ro-click');
      el.addEventListener('click', fn); el.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(); } });
    }
    // A2.1: cloud glyph, the title band's account lozenge, the portal's own buttons (its modal has no action row)
    const cloudBtn = $('#btn-cloud'); if (cloudBtn) cloudBtn.addEventListener('click', () => this.openAccountSettings());
    document.addEventListener('click', e => {
      const t = e.target.closest && e.target.closest('[data-account]'); if (!t) return;
      const act = t.dataset.account;
      if (act === 'signin') this.openPortal('login'); else if (act === 'notyou') this.accountSignOut(); else if (act === 'settings') this.openAccountSettings();
      else if (act === 'move') this.moveStation();
    });
    $('#modal').addEventListener('click', e => { const b = e.target.closest('[data-portal]'); if (b) { e.preventDefault(); this.portalAction(b.dataset.portal, b); } });
    $('#modal').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.closest && e.target.closest('.portal') && e.target.tagName !== 'TEXTAREA') { e.preventDefault(); this.portalAction('submit'); } });
    AccountAdapter.setChooser(req => this.chooseSave(req));
    // TREASURY.md: a Treasury withdrawal or a keepsake from presence shows as a reward card or a notice, not the gift box
    if (typeof Gifts !== 'undefined' && Gifts && Gifts.ui) Gifts.ui.arrived = g => this.giftArrived(g);
    const move = $('#title-move'); if (move) move.hidden = !this.canMoveStation();   // M3 on the title (Settings has its own row)
    // arrived through the link in a "Forgot your password?" email: the portal opens on "Set a new password" over the title
    if (AccountAdapter.resetToken()) requestAnimationFrame(() => this.openPortal('reset'));
    if (typeof Tutorial !== 'undefined' && Tutorial) Tutorial.onEnd = () => this.onTourEnd();
    $('#speed').addEventListener('click', e => { const b = e.target.closest('button[data-speed]'); if (b) this.setSpeed(+b.dataset.speed); });
    const bell = $('#btn-notices'); if (bell) bell.addEventListener('click', () => { body.toggleAttribute('data-notices'); });
    $('#btn-keys').addEventListener('click', () => Overlays.keys());
    $('#ctx-actions').addEventListener('click', e => { const b = e.target.closest('button[data-act]'); if (b && !b.disabled) this.ctxAction(b.dataset.act); });
    $('#nextup').addEventListener('click', e => { const r = e.target.closest('.nu-row[data-go]'); if (r) this.nextUpGo(r.dataset.go, r); });
    window.addEventListener('keydown', e => this.onKey(e));
    window.addEventListener('keyup', e => this.onKeyUp(e));   /*qa:M5bind*/
    window.addEventListener('resize', () => { this.placeAvoid(); });

    // Sim bus (0.6)
    if (typeof Sim !== 'undefined' && has(Sim, 'on')) {
      Sim.on('change', () => this.refresh());
      Sim.on('toast', d => d && this.toast(d.msg, d.cls));
      Sim.on('event', () => { if (this.started) this.showEvent(); });
      Sim.on('levelup', d => this.onLevelUp(typeof d === 'object' && d ? d.level : d));
      Sim.on('collect', d => this.onCollect(d));
      Sim.on('hopper', () => this.refreshContext());
      Sim.on('build-start', () => this.refresh());   /*core:startNote*/ // UX-1219: no notice; the timer plate over the scaffold says it
      Sim.on('build-done', d => this.onBuildDone(d));
      Sim.on('upgrade', d => { if (d && d.id === 'hub' && (d.lvl === 4 || d.lvl === 7 || d.lvl === 10) && S() && S().sector === d.sector) this.celebrate('grade', { kicker: MODULES.hub.name, title: gradeName(d.lvl), sub: `Every module here can now reach level ${d.lvl}` });   /*gr:card*/ // a grade's first building in a town is its core: one card a grade
        else if (d && S() && S().grid[d.r] && S().grid[d.r][d.c]) this.toast(`${MODULES[S().grid[d.r][d.c].id].name} is now level ${d.lvl}`, 'good', { icon: 'upgrade', chip: 'Upgrade', ambient: true }); this.refresh(); });
      Sim.on('am', d => { const el = $('#v-am'); if (el && d && d.delta) Counter.lit(el, d.delta > 0 ? 'up' : 'down'); this.refreshTop(); });
      Sim.on('rank', d => this.celebrate('rank', d || {}));
      Sim.on('mission', d => this.onMission(d));
      Sim.on('daily', d => { if (d && d.claimed) this.celebrate('daily', d); this.refreshTop(); });
      Sim.on('expedition', d => this.onExpedition(d));
      Sim.on('sector', d => { if (d && d.state === 'unlocked') this.celebrate('unlock', d); if (d && d.state === 'switched') { body.setAttribute('data-sector', d.id); } this.refresh(); });
      Sim.on('discover', d => this.onDiscover(d));
      Sim.on('purchase', d => this.onPurchase(d));
      Sim.on('offline', d => { if (this.started) this.showAway(d); else this._pendingOffline = d; });
      /*qa:H2*/ // the start's own offline pass ran before this listener existed: take what it kept
      if (typeof Meta !== 'undefined' && Meta && Meta._offlineEvent) { if (!this._pendingOffline) this._pendingOffline = Meta._offlineEvent; Meta._offlineEvent = null; }
      Sim.on('standdown', () => this.showStoodDown());
      /*qa:stood2*/ // another tab may have taken the save while this one was still starting, before anyone listened
      if (typeof Meta !== 'undefined' && Meta && Meta.stoodDown) setTimeout(() => this.showStoodDown(), 0);
      else if (typeof Meta !== 'undefined' && Meta && Meta.newer) setTimeout(() => this.showNewer(), 0);
      /*qa:L3*/ // the device refused the save (storage full or blocked): say so, or the station is simply gone at the next visit
      Sim.on('savefail', () => { /*qa:L3b*/ if (this.started) this.saveFailNotice(); });   // before the start, start() says it (the first save runs before the HUD exists)
      /*qa:L9*/ // a sign-in that failed while the game was still starting (account.js finishHandoff) was reported before anyone listened
      if (typeof Account !== 'undefined' && Account && typeof Account.takeHandoffError === 'function') { const hf = Account.takeHandoffError(); if (hf) this._handoffErr = hf; }   /*qa:L9b*/ // said when the game starts (start())
      Sim.on('plot', d => this.onPlot(d));
      Sim.on('achievement', d => this.onAchievement(d));
      Sim.on('account', d => this.onAccount(d));
      Sim.on('livery', () => this.refresh());                 // A5: the Settings shelf, the Station overview and the store rows follow
    }
    // Engine events (0.3)
    EngineAdapter.on('cell-click', d => this.onCellClick(d));
    EngineAdapter.on('bank-click', d => d && this.collect(d.r, d.c));
    EngineAdapter.on('scaffold-click', d => d && this.select(d.r, d.c));
    EngineAdapter.on('ship-click', d => d && d.ship && this.onShipClick(d.ship));
    EngineAdapter.on('empty-click', () => { if (!EngineAdapter.placing()) this.deselect(); });
    EngineAdapter.on('context', () => { if (EngineAdapter.placing()) this.place(null); else this.deselect(); });
    EngineAdapter.on('cell-hover', d => this.onCellHover(d));
    EngineAdapter.on('plot-click', d => d && this.plotConfirm(d.ring));
    EngineAdapter.on('planet-click', () => { if (typeof ColonyPanel !== 'undefined') ColonyPanel.show(); });   /*col:planet*/ // Port Solace: the planet behind the station
    EngineAdapter.on('ship-hover', d => this.onShipHover(d));
    EngineAdapter.on('camera', () => { if (this._hoverTip) this.onCellHover(this._hoverTip); });

    this.refreshTop();
    this.refreshAccount();
    this.initTitleArt();
  },

  // ---------------------------------------------------------- A6.3 title: key art backdrop and the texture loading line
  // Engine.loading -> { done, total, pct }; the Commission button enables when the module textures are in.
  // No engine or no preload: the line stays hidden and the button is live at once.
  titleReady: true,
  initTitleArt() {
    const t = $('#title'), ka = Art.keyart(window.innerWidth < 1100);
    // absolute: a url() that arrives through var() is resolved against the stylesheet that consumes it, not the document
    if (t && ka) { let abs = ka; try { abs = new URL(ka, document.baseURI).href; } catch (e) { /* keep the relative path */ } t.style.setProperty('--keyart', `url("${abs}")`); }
    // Enter in the name field reaches main.js's commission() directly: hold it while the textures load
    window.addEventListener('keydown', e => { if (e.key === 'Enter' && !this.titleReady && e.target && e.target.id === 'title-name') { e.preventDefault(); e.stopPropagation(); } }, true);
    this.titleLoading();
  },
  titleLoading() {
    clearTimeout(this._loadTimer);
    const line = $('#title-loading'), txt = $('#title-loading-text'), btn = $('#btn-commission');
    const L = EngineAdapter.loading();
    if (!this._loadT0) this._loadT0 = performance.now();
    // a preload that never completes (a texture 404, a stalled network) must not hold the Commission button hostage: 20 s and the button is live
    const ready = !L || L.pct >= 100 || performance.now() - this._loadT0 > 20000;
    if (line) line.hidden = ready;
    if (txt && L && !ready) { const s2 = `Lighting the station ${MID2} ${Math.round(L.pct)}%`; if (txt.textContent !== s2) txt.textContent = s2; }
    if (btn) { btn.disabled = !ready; if (ready) btn.removeAttribute('title'); else btn.title = 'Lighting the station'; }
    this.titleReady = ready;
    // the opening screen (boot.js) follows the same numbers and goes when the title is whole
    if (typeof Boot !== 'undefined' && Boot) { if (L) Boot.progress(L.pct); if (ready) Boot.done(); }
    if (!ready) this._loadTimer = setTimeout(() => this.titleLoading(), 50);   // speed-1210: the button goes live within 50 ms of the last picture (was 150)
  },

  // ---------------------------------------------------------- DOM builders (2.4)
  buildStatusBar() {
    const el = $('#statusbar'); if (!el) return;
    el.innerHTML =
      (HUB_URL ? `<a class="sb-hub" id="sb-hub" href="${esc(hubHref())}" data-tip="Back to Build the Ages to play another game. Your progress is saved." aria-label="All games: back to Build the Ages">${hubMark(18)}<span class="sb-hub-lbl">All games</span></a>` : '') +
      `<div class="sb-left"><span class="wordmark" aria-label="Port Solace">Port Solace</span>` +
      `<button type="button" id="sb-sector" class="sb-sector" title="Open the galaxy map (G)"><span class="sb-sector-name" id="sb-sector-name">—</span><span class="sb-station micro" id="sb-station">—</span></button></div>` +
      `<div class="sb-center">` +
      `<div class="ro credits" id="ro-credits" role="group" aria-label="Credits" data-tip="Credits · shared across every sector"><span class="ro-ic">${Art.img('icons', 'credits', 22, { alt: '', eager: true, fallback: icon('credits', 20) })}</span><div class="ro-main"><div class="ro-top"><span class="ro-lbl">Credits</span><span class="ro-sub" id="v-income-wrap"><i class="tri up" id="v-income-tri"></i><span class="num" id="v-income">+0</span><small>/day</small></span></div><span class="ro-val hero" id="v-credits">0</span></div></div>` +
      `<div class="ro am" id="ro-am" role="group" aria-label="Antimatter" data-tip="Antimatter · the premium currency: skips, early returns, early unlocks" data-tip-hue="var(--am)"><span class="ro-ic">${Art.img('icons', 'antimatter', 22, { alt: '', eager: true, fallback: icon('am', 20) })}</span><div class="ro-main"><div class="ro-top"><span class="ro-lbl">Antimatter</span></div><span class="ro-val big" id="v-am">0</span></div><button type="button" class="plus" id="btn-am-plus" title="Get Antimatter" aria-label="Open the store">${icon('new', 14)}</button></div>` +
      `<div class="ro power" id="ro-power" data-tip="Power used / produced" data-tip-hue="var(--ice)"><span class="ro-ic">${icon('power', 20)}</span><div class="ro-main"><div class="ro-top"><span class="ro-lbl">Power</span><span class="ro-sub" id="power-pips"></span></div><span class="ro-val" id="v-power">0 / 0</span></div></div>` +
      `<div class="ro people" id="ro-people" data-tip="Residents / homes · visitors aboard" data-tip-hue="var(--sage)"><span class="ro-ic">${icon('people', 20)}</span><div class="ro-main"><div class="ro-top"><span class="ro-lbl">Residents</span><span class="ro-sub num" id="v-visitors">0 aboard</span></div><span class="ro-val" id="v-residents">0 / 0</span></div></div>` +
      `<div class="ro rep" id="ro-rep" data-tip="Reputation out of 5"><span class="ro-ic">${icon('rep', 20)}</span><div class="ro-main"><div class="ro-top"><span class="ro-lbl">Reputation</span><span class="ro-sub" id="rep-pips">${'<i class="pip"><b></b></i>'.repeat(5)}</span></div><span class="ro-val" id="v-rep">0.0</span></div></div>` +
      `</div>` +
      `<div class="sb-right">` +
      `<div class="rank" id="ro-rank" data-tip="Commander rank · XP from banks, ships, missions and expeditions"><span class="rank-ring">${'<svg viewBox="0 0 40 40" width="40" height="40" aria-hidden="true"><circle class="ring-track" cx="20" cy="20" r="17"/><circle class="ring-arc" id="rank-arc" cx="20" cy="20" r="17" stroke-dasharray="106.81" stroke-dashoffset="106.81"/></svg>'}<img id="rank-badge" class="rank-badge" hidden width="30" height="30" alt="" decoding="async" draggable="false"><span class="rank-level num" id="v-rank-level">1</span></span><div class="rank-main"><span class="ro-lbl" id="v-rank-lbl">Rank 1</span><span class="rank-title" id="v-rank-title">Ensign</span></div></div>` +
      `<button type="button" class="sb-btn cloud" id="btn-cloud" data-state="off" hidden title="Cloud save" aria-label="Cloud save">${icon('cloud', 20)}<i class="dot" hidden></i></button>` +
      `<button type="button" class="sb-btn" id="btn-daily" title="Daily reward" aria-label="Daily reward">${icon('calendar', 20)}<i class="dot" hidden></i></button>` +
      `<div id="speed" class="seg" role="group" aria-label="Game speed"><button type="button" data-speed="0" title="Pause (Space)" aria-label="Pause">${icon('pause', 14)}</button><button type="button" data-speed="1" class="on" title="Run (1)">1${GLYPH.times}</button></div>` +
      `<button type="button" class="sb-btn narrow-only" id="btn-notices" title="Notices" aria-label="Toggle notices">${icon('bell', 20)}<i class="dot" hidden></i></button>` +
      // A4 phone: the menu holds what the compact bar hides (readouts, daily reward, pause, cloud save, Next up)
      `<button type="button" class="sb-btn phone-only" id="sb-menu" title="Menu" aria-label="Bridge menu" aria-haspopup="dialog">${icon('menu', 20)}<i class="dot" hidden></i></button>` +
      `</div>`;
    // fold by content as well as by width: see fitStatusBar()
    if (typeof ResizeObserver !== 'undefined') {
      let queued = false;
      const watch = new ResizeObserver(() => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; this.fitStatusBar(); }); });
      // the readouts too: a balance that grows widens its readout but not the bar, and the bar alone never told us
      for (const part of [el, ...el.querySelectorAll('.sb-left, .sb-center, .sb-right, .sb-center > .ro')]) watch.observe(part);
    }
  },
  // The width steps in style.css are sized for an early game: a top rank title, a long town name or large balances need
  // more room than they leave, and the readouts ran into the rank block. So the bar also folds by what it holds: while
  // the readouts do not fit, one more of the classes fit-1 to fit-7 goes on (rules at the end of style.css). It starts
  // from none every time, so the bar unfolds again when there is room. Widths are offsetWidth on purpose: a readout's
  // "hit" animation scales it, and a scaled box must not read as too wide.
  fitStatusBar() {
    const sb = $('#statusbar'), c = sb && sb.querySelector('.sb-center'); if (!c) return;
    const set = k => { for (let i = 1; i <= 7; i++) sb.classList.toggle('fit-' + i, i <= k); };
    const fits = () => { let w = 0; for (const part of c.children) w += part.offsetWidth; return w <= c.clientWidth + 3; };
    let n = 0; set(0);
    while (n < 7 && !fits()) set(++n);
  },
  buildRail() {
    const el = $('#rail'); if (!el) return;
    // Colonies v3: a rail button of its own after Expeditions (desktop only; shown once colonies open, refreshBadges)
    const colT = typeof Colonies !== 'undefined' && Colonies.on ? (Colonies.words.title || 'Colonies') : '';
    const colBtn = colT ? `<button type="button" class="rail-btn col-rail" data-colonies="1" data-tip="${esc(colT)}" aria-label="${esc(colT)}" aria-pressed="false"><i class="spine"></i><span class="rail-ic">${icon('planet', 22)}</span><span class="rail-lbl">${esc(colT)}</span><span class="rail-badge" hidden></span></button>` : '';   /*col:rail*/
    el.innerHTML = PANEL_DEFS.map(p =>
      `<button type="button" class="rail-btn${p.pinned ? ' pinned' : ''}" data-panel="${p.id}" data-tip="${esc(p.label)}${p.key ? ` ${MID2} ${p.key}` : ''}" aria-label="${esc(p.label)}" aria-pressed="false"><i class="spine"></i><span class="rail-ic">${icon(p.icon, 22)}</span><span class="rail-lbl">${esc(p.label)}</span><span class="rail-badge" hidden></span></button>` + (p.id === 'expeditions' ? colBtn : '')).join('') +
      // A4 phone: the dock shows Build, Station, Map and Missions; More opens the rest as a sheet
      `<button type="button" class="rail-btn phone-only" data-more="1" aria-label="More panels" aria-pressed="false" aria-haspopup="dialog"><i class="spine"></i><span class="rail-ic">${icon('more', 22)}</span><span class="rail-lbl">More</span><span class="rail-badge" hidden></span></button>`;
    // 27 Dec: the Store stands on Settings at the rail's foot (style.css reads --pin-h); Settings' height follows the kit and the window
    try { const s = el.querySelector('.rail-btn.pinned'); if (s && typeof ResizeObserver !== 'undefined') new ResizeObserver(() => el.style.setProperty('--pin-h', s.offsetHeight + 'px')).observe(s); } catch (e) {}
  },
  buildContextBar() {
    const el = $('#contextbar'); if (!el) return;
    el.innerHTML = `<div class="hint" id="hint"></div><div class="ctx-actions" id="ctx-actions"></div><div class="ctx-right"><span class="micro" id="perf-tag" hidden></span><button type="button" class="btn icon ghost" id="btn-keys" title="Keys (?)" aria-label="Keyboard reference">${icon('keys', 16)}</button></div>`;
  },
  // the title band's way back to every game, above the wordmark (only with HUB_URL)
  buildTitleHub() {
    const mark = $('.title-band .wordmark'); if (!HUB_URL || !mark || $('.title-hub')) return;
    mark.insertAdjacentHTML('beforebegin', `<a class="title-hub" href="${esc(hubHref())}">${hubMark(16)}<span>All games</span><span class="title-hub-at">Build the Ages</span></a>`);
  },
  buildNotices() {
    const n = $('#notices'); if (!n) return;
    if (!$('#toasts')) n.insertAdjacentHTML('afterbegin', '<div id="toasts" aria-live="polite"></div>');
    if (!$('#crisis')) n.insertAdjacentHTML('afterbegin', '<div id="crisis" class="glass cut-sm" role="status" hidden></div>');   // the shortage banner (refreshCrisis)
    // On a phone a notice that arrives with a panel open sits just above the dock; the sheet then ends above it
    // (--notice-h, read by the stylesheet) so the notice never lies on a Collect button, a card or an offer.
    const t = $('#toasts');
    if (t && typeof ResizeObserver !== 'undefined' && !this._noticeRO) {
      const root = document.documentElement;
      const fit = () => { const h = t.childElementCount ? Math.ceil(t.getBoundingClientRect().height) : 0; root.style.setProperty('--notice-h', h ? `${h + 8}px` : '0px'); document.body.toggleAttribute('data-notice', !!h); };
      this._noticeRO = new ResizeObserver(fit); this._noticeRO.observe(t);
      new MutationObserver(fit).observe(t, { childList: true });
    }
    if (!$('#nextup')) n.insertAdjacentHTML('beforeend', '<div id="nextup" class="glass"><i class="spine"></i><div class="nu-head"><span class="nu-title">Next up</span></div><div class="nu-rows"></div></div>');
    if (!$('#goal')) {
      const at = $('#toasts'); if (at) at.insertAdjacentHTML('beforebegin', '<div id="goal" class="glass cut-sm" role="status" hidden></div>');
      const g = $('#goal'); if (g) g.addEventListener('click', e => { if (e.target.closest('[data-goal-go]')) this.goalGo(); });
    }
  },

  // ---------------------------------------------------------- UX-1219: the Next goal chip
  // For a new player's first ten goals (the missions, in their own order) one line under the status bar says what to do
  // next, and Go opens the place to do it: the building to place, the bank to tap, the panel that holds it. A goal whose
  // reward is waiting says so and Claim takes it. After ten goals it goes on as "Next step" (release 1232): the next mission,
  // then what the next station level asks, then the first row of Next up. A goal that is a running timer shows the time left;
  // with a long timer running and nothing else to do, one quiet line says when to come back and for what (awayLine). While
  // an achievement or an upgrade still waits, the strip names that instead, with Go (meanwhile).
  GOALS: 10,
  goal() {
    const g = this.goalStep(); if (!g) return null;
    const w = g.act ? '' : this.awayLine(), m = g.timer && !w ? this.meanwhile() : null;
    if (w && g.timer) { g.line = w; g.wait = ''; } else if (m) { g.wait = m.line; g.go = m.go; } else g.wait = w;
    return g;
  },
  // what the player can do while the goal is a running timer: claim an achievement, else the first upgrade the treasury can pay for
  meanwhile() {
    if (MetaAdapter.achievementBadge()) return { line: 'Meanwhile: an achievement is ready to claim', go: 'achievements' };
    const at = this.upgradable() ? this._upCell : null, m = at && S().grid[at.r] && S().grid[at.r][at.c], d = m && MODULES[m.id];
    return d ? { line: `Meanwhile: ${d.name} can be upgraded`, go: `nu:cell:${at.r},${at.c}` } : null;
  },
  goalStep() {
    const all = MetaAdapter.missions(); if (!all.length) return null;
    const claimed = all.filter(m => m.claimed).length;
    const ready = all.find(x => x.claimable), open = ready ? [ready] : all.filter(x => x.active && !x.done); if (!open.length) return this.levelStep();
    if (claimed < this.GOALS || open.length === 1) return this.goalFor(open[0], claimed);
    // past the first ten several are open at once: one the player can act on now, else a running timer, else one that only counts
    const list = open.map(m => this.goalFor(m, claimed));
    return list.find(g => g.act) || list.find(g => g.timer) || list[0];
  },
  goalFor(m, claimed) {
    // the first sentence (no lookbehind: Safari before 16.4 refuses a regex lookbehind when it reads the file, and the HUD never loads)
    const text = String(m.desc || m.title || ''), first = text.match(/^.*?\.(?=\s)/), line = first ? first[0] : text;
    let go = null, mod = null;
    if (m.claimable) go = 'claim';
    else if (m.type === 'build' || m.type === 'level') { mod = this.goalModule(m.desc); go = mod ? 'build:' + mod : 'panel:build'; }
    else if (m.type === 'residents' || m.type === 'amenity') { mod = this._bestFor(m.type === 'residents' ? 'homes' : 'fun')[0] || null; go = mod ? 'build:' + mod : 'panel:build'; }
    else if (m.type === 'collect') go = 'bank';
    else if (m.type === 'serve') go = 'panel:fleet';
    else if (m.type === 'trade') go = 'panel:market';
    else if (m.type === 'plot') go = 'plot';
    else if (m.type === 'event') go = S() && S().pending ? 'event' : null;
    else if (m.type === 'expedition' || m.type === 'chart' || m.type === 'discover') go = 'panel:expeditions';
    else if (m.type === 'sector') go = 'panel:map';
    else go = 'panel:missions';
    const n = claimed < this.GOALS ? claimed + 1 : 0;
    // the goal is a timer already running: the time left, not the instruction the player has followed
    const pl = m.type === 'plot' && !m.claimable ? MetaAdapter.plot() : null, out = go === 'panel:expeditions' ? MetaAdapter.expeditions() : [];
    let run = '';
    if (pl && pl.clearing) run = `Ring ${pl.clearing.ring} ready in ${this.inTime(this.clearingLeft(pl.clearing))}`;
    else if (out.length && out.every(x => x.status === 'out')) run = `Expedition back in ${this.inTime(Math.min(...out.map(x => x.endsAt)) - Date.now())}`;
    if (run) return { id: m.id, n, line: run, progress: '', go: null, timer: true };
    // act: there is something to do for it now (a building, ring or region the player can pay for, a bank to tap, an expedition
    // to send); otherwise it is a wait
    const act = m.claimable || (mod ? !!S() && S().credits >= Sim.costOf(mod) : go === 'bank' ? MetaAdapter.readyCells().length > 0 : go === 'plot' ? !!(pl && pl.next && pl.next.affordable)
      : go === 'panel:map' ? MetaAdapter.sectors().some(x => x.status === 'unlockable') : go === 'panel:expeditions' || go === 'event');
    return { id: m.id, n, line: m.claimable ? `${m.title}: reward ready` : line, progress: !m.claimable && m.goal > 1 ? `${Fmt.n(m.progress)} / ${Fmt.n(m.goal)}` : '', go, claim: !!m.claimable, act };
  },
  // no mission to follow: what the next level asks, else the first row of Next up (its daily row has a notice of its own)
  levelStep() {
    const s = S(), th = s && typeof LEVEL_THRESHOLDS !== 'undefined' && Array.isArray(LEVEL_THRESHOLDS) ? LEVEL_THRESHOLDS.find(t => t.level === s.level + 1) : null;
    if (th) {
      const n = Sim.totals().modules, more = n < th.modules;
      return { id: 'level', n: 0, line: `Level ${th.level} at ${th.modules} modules and ${Number(th.rep).toFixed(1)} reputation`, progress: more ? `${Fmt.n(n)} / ${Fmt.n(th.modules)}` : '', go: more ? 'panel:build' : 'nu:rep' };
    }
    const i = (this._nextUp || []).find(x => x.go !== 'daily' && !x.alert);
    return i ? { id: 'nu', n: 0, line: i.ready ? i.label : `${i.label} in ${this.inTime(i.at - Date.now())}`, progress: '', go: 'nu:' + i.go, act: !!i.ready } : null;
  },
  clearingLeft(cl) { return cl.remainingMs != null ? cl.remainingMs : Math.max(0, (cl.endsAt || 0) - Date.now()); },
  inTime(ms) { return ms < 60e3 ? 'under a minute' : Fmt.dur(Math.ceil(ms / 60e3) * 60e3); },   // whole minutes, so the line changes once a minute
  // "Back in 15 min: your clearing is done": the soonest timer with five minutes or more to go, when nothing else waits for a
  // tap (no transmission, reward, returned expedition, full bank or upgrade the player can pay for). '' otherwise.
  AWAY_MS: 5 * 60e3,
  awayLine() {
    const now = Date.now(), pl = MetaAdapter.plot(), ex = MetaAdapter.expeditions(), list = [];
    if (pl && pl.clearing) list.push([this.clearingLeft(pl.clearing), 'your new ring is clear']);
    for (const b of MetaAdapter.buildingCells()) { const nm = MODULES[b.id] ? MODULES[b.id].name : 'module', c = Sim.cellMeta(b.r, b.c); list.push([b.remainingMs, c && c.up ? `${nm} upgraded` : `${nm} ready`]); }
    for (const x of ex) if (x.status === 'out') list.push([x.endsAt - now, 'your expedition is back']);
    const t = list.filter(x => x[0] >= this.AWAY_MS).sort((a, b) => a[0] - b[0])[0]; if (!t) return '';
    if ((S() && S().pending) || ex.some(x => x.status === 'ready') || MetaAdapter.missions().some(x => x.claimable) || MetaAdapter.achievementBadge() || MetaAdapter.readyCells().length || this.upgradable()) return '';
    return `Back in ${this.inTime(t[0])}: ${t[1]}`;
  },
  // the building a goal names ("Build a Horreum."): the longest module name in its words
  goalModule(desc) {
    const low = String(desc || '').toLowerCase(); let best = null;
    for (const id of Object.keys(MODULES)) { const nm = MODULES[id].name; if (id !== 'hub' && nm && low.includes(nm.toLowerCase()) && (!best || nm.length > MODULES[best].name.length)) best = id; }
    return best;
  },
  refreshGoal() {
    const el = $('#goal'); if (!el) return;
    const g = this.started && !this.touring() ? this.goal() : null;
    const sig = g ? [g.id, g.line, g.progress, g.go, g.wait].join('|') : '';
    if (el._sig !== sig) {
      el._sig = sig; this._goal = g;
      el.setAttribute('aria-live', g && (g.timer || g.wait) ? 'off' : 'polite');   // a countdown is not read out every minute
      el.innerHTML = g ? `<i class="spine"></i><span class="goal-ic">${icon(g.claim ? 'award' : g.timer ? 'clock' : 'missions', 18)}</span><span class="goal-main"><span class="goal-k">${g.n ? `Next goal ${MID2} ${g.n} of ${this.GOALS}` : 'Next step'}</span><span class="goal-t">${esc(g.line)}${g.progress ? ` <span class="goal-p num">${esc(g.progress)}</span>` : ''}</span>${g.wait ? `<span class="goal-w">${esc(g.wait)}</span>` : ''}</span>` +
        (g.go ? `<button type="button" class="btn${g.claim ? ' primary' : ''} goal-go" data-goal-go="1">${g.claim ? 'Claim' : 'Go'}</button>` : '') : '';
      el.hidden = !g;
      document.body.toggleAttribute('data-goal', !!g);
    }
  },
  goalGo() {
    const g = this._goal; if (!g || !g.go) return;
    Sound.click();
    // the reward is claimed here, by the Missions button's own path (the reward flies, the celebration shows)
    if (g.go === 'claim') { this.claimMission(g.id, $('#goal .goal-go')); this.refreshGoal(); return; }
    if (g.go.startsWith('build:')) return this.buildFix(g.go.slice(6));
    if (g.go === 'bank') { const best = MetaAdapter.readyCells().sort((a, b) => b.bank - a.bank)[0] || (S() && S().hub); if (best) this.focusCell(best.r, best.c); return; }
    if (g.go === 'plot') return this.plotConfirm();
    if (g.go === 'event') return this.showEvent();
    if (g.go === 'achievements') { this.openPanel('missions'); if (this._inst && this._inst.setTab) this._inst.setTab('achievements'); return; }
    if (g.go.startsWith('nu:')) return this.nextUpGo(g.go.slice(3));
    if (g.go.startsWith('panel:')) return this.openPanel(g.go.slice(6));
  },

  // ---------------------------------------------------------- start / tick / refresh (0.4)
  start() {
    this.started = true;
    setTimeout(() => { if (this.guestCardDue()) this.accountCard(); }, 12000);
    this.sig = {};
    document.body.removeAttribute('data-screen');
    // the profile exists now: persisted settings replace the pre-profile defaults bound in init
    const st = MetaAdapter.settings();
    Sound.bind(st, () => MetaAdapter.saveSettings());
    Motion.setOverride(st.motion || 'auto');
    EngineAdapter.setPerf(st.perf == null ? 'auto' : st.perf);
    const s = S();
    if (s) document.body.setAttribute('data-sector', s.sector || 'home');
    // 11.1 boot: once per session, 600ms, skipped under reduced motion
    if (!Motion.reduced()) {
      Counter.boot = true; document.body.setAttribute('data-boot', '');
      clearTimeout(this._bootTimer);
      this._bootTimer = setTimeout(() => { document.body.removeAttribute('data-boot'); Counter.boot = false; }, 700);
    }
    this.setSpeed(s && s.speed != null ? s.speed : 1);
    this.refresh();
    // tutorial pointer: the Build button pulses until the first dock is placed (4.7)
    const T = s && has(Sim, 'totals') ? Sim.totals() : null;
    const fresh = T && !T.counts.dock && s.stats && s.stats.shipsServed === 0;
    const rb = $('.rail-btn[data-panel="build"]'); if (rb) rb.classList.toggle('pulse', !!fresh);
    if (s && s.pending) this.showEvent();
    if (this._pendingOffline) { const d = this._pendingOffline; this._pendingOffline = null; setTimeout(() => this.showAway(d), 500); }
    /*qa:startNotes*/ // what the start found out before there was a HUD to say it
    /*qa:newer*/ if (typeof Meta !== 'undefined' && Meta && Meta.stoodDown) this.showStoodDown();
    else if (typeof Meta !== 'undefined' && Meta && Meta.newer) this.showNewer();
    /*qa:startNotes2*/ // each has a chip of its own, so a later notice does not take its place, and stays long enough to read
    if (typeof Meta !== 'undefined' && Meta) {
      /*qa:secondTry*/ /*qa:startNotes3*/ // (the second try has been made by now: main.js, straight after the start)
      if (Meta.recovered) { Meta.recovered = false; const kept = !Meta._keepStored; setTimeout(() => this.toast(kept ? 'Your saved station could not be read, so a new one was started. A copy of the old save is kept on this device.' : 'Your saved station could not be read. It is still stored, and nothing is saved over it until this device has room for a copy.', 'warn', { chip: 'Save data', ms: 12000 }), 1200); }
      else if (Meta.cloudInstead) { Meta.cloudInstead = false; setTimeout(() => this.toast('The save on this device could not be read, so your cloud save was loaded. A copy of the old one is kept on this device.', 'warn', { chip: 'Save data', ms: 12000 }), 1200); }
      if (Meta.asideAsk) { const a = Meta.asideAsk; Meta.asideAsk = null; const ask = () => { if (Overlays.anyOpen() || (typeof Tutorial !== 'undefined' && Tutorial && Tutorial.active)) { setTimeout(ask, 1500); return; } this.askAside(a); }; setTimeout(ask, 1800); }
      else if (Meta.mended) { Meta.mended = false; setTimeout(() => this.toast('Part of your save could not be read and was set back to how a new station starts. A copy of the save as it was is kept on this device.', 'warn', { chip: 'Save data', ms: 12000 }), 1200); }
      if (Meta._saveFailed) setTimeout(() => this.saveFailNotice(), 700);
    }
    if (this._handoffErr) { this._handoffErr = null; setTimeout(() => this.toast('The sign-in could not be completed, so you are not signed in. Please try again.', 'warn', { icon: 'cloud', chip: 'Account', ms: 9000 }), 500); }   /*qa:sooner*/
    else {
      // a cloud save that failed while the game was starting was reported before anyone listened
      const a = AccountAdapter.state();
      if (a && a.signedIn && (a.lastError || a.offline) && !this._acctLastErr && !this._acctOffline) {
        this._acctOffline = !!a.offline; this._acctLastErr = a.lastError || null;
        /*qa:cloudWords*/ const words = a.lastError === 'bad-cloud-save' ? 'Your cloud save could not be read on this device, so it is left as it is. You are playing the station saved here.' : 'Cloud save is not working right now. You are playing on this device; it will sync when the service answers.';
        setTimeout(() => this.toast(words, 'warn', { icon: 'cloud', chip: 'Account', ms: 9000 }), 900);   /*qa:sooner2*/
      }
    }
    // A2.2: a fresh station (no dock, no ships served) that never finished or skipped the tour gets it first;
    // the daily sheet and any celebration wait until the tour ends
    const tour = !!fresh && typeof Tutorial !== 'undefined' && Tutorial && !Tutorial.done;
    if (tour) this.startTour(); else this.scheduleDaily(900);
    try { if (typeof Tutorial !== 'undefined' && Tutorial && Tutorial.tips) Tutorial.tips(); } catch (e) { /* no tips */ }   // FEEL-1215: the rest of a short first tour, later
    /*qa:tourBack*/ // The tour starts by itself only where nothing is built yet. Someone whose page reloaded part-way through (or whose
    // phone closed the app) comes back to a station with a dock and no tour: offer it once, then leave them be.
    if (!tour && typeof Tutorial !== 'undefined' && Tutorial && !Tutorial.done) {
      const set = MetaAdapter.settings();
      if (set && !set.tourOffered) {
        set.tourOffered = true; MetaAdapter.saveSettings();
        setTimeout(() => { if (!Tutorial.active && !Tutorial.done && !Overlays.anyOpen()) this.toast('New here, or want a refresher? The tour takes two minutes.', 'info', { chip: 'Tour', ms: 15000, action: { label: 'Show me', fn: () => this.replayTour() } }); }, 2600);
      } else Tutorial.markDone();
    }
  },
  startTour() {
    let tries = 0;
    const go = () => { if (Overlays.anyOpen() && tries++ < 60) { setTimeout(go, 500); return; } if (!Tutorial.start()) this.scheduleDaily(300); };
    setTimeout(go, 1000);
  },
  // the daily reward waits on its button (and the Next up card); a quiet notice says it is there, nothing opens by itself.
  // Release 1232: the notice stays until the reward is claimed or the notice is closed (its x: not again that day). A newer
  // notice shows over it; one that pushed it out hands the place back. After its first seconds it rests: an open panel or a
  // building in hand then hides it (style.css), so it never keeps a sheet short.
  scheduleDaily(ms) { setTimeout(() => { this._dailyOn = true; this.keepDaily(); }, ms); },
  keepDaily() {
    if (!this._dailyOn) return;
    const d = MetaAdapter.daily(), day = new Date().toDateString(), t = this._dailyToast, up = !!(t && t.isConnected);
    if (!d || !d.claimable || this._dailyOff === day) { if (up) Overlays._removeToast(t); this._dailyToast = null; return; }
    const box = $('#toasts');
    if (up || this.touring() || Overlays.anyOpen() || !box || box.childElementCount) return;
    if (this._dailyToast && (this.panel || document.body.hasAttribute('data-placing'))) return;   // back once the map is free
    const el = this._dailyToast = this.toast('Your daily reward is ready', 'gold', { icon: 'calendar', chip: 'Daily', ms: 864e5, action: { label: 'Claim', fn: () => this.openDaily() } });
    if (!el) return;
    el.classList.add('stay'); setTimeout(() => el.classList.add('rest'), 6000);
    const x = el.querySelector('.toast-close'); if (x) x.addEventListener('click', () => { this._dailyOff = day; });
  },
  onTourEnd() { Overlays.flushCelebrations(); this.scheduleDaily(600); this.refresh(); this._findsKick(4000); this._calmKick(); },
  replayTour() { if (typeof Tutorial === 'undefined' || !Tutorial) return; this.closePanel(); setTimeout(() => Tutorial.start({ replay: true }), 220); },
  tick() {
    if (!S()) return;
    this.refreshTop();
    this.refreshNextUp();
    this.refreshContext();
    this.refreshBadges();
    this.refreshMenu();
    this.refreshCollect();
    this.refreshGoal();
    this.keepDaily();
    if (this._inst) this._inst.update();
    const tag = $('#perf-tag');
    if (tag && !tag.hidden) { const p = EngineAdapter.perf(); const s2 = p ? `${Math.round(p.fps)} fps ${MID2} T${p.tier != null ? p.tier : 2}` : 'perf —'; if (tag.textContent !== s2) tag.textContent = s2; }
  },
  refresh() {
    if (!S()) return;
    this.refreshTop();
    this.refreshContext();
    this.refreshBadges();
    this.refreshNextUp();
    this.refreshCollect();
    this.refreshGoal();
    if (this._inst) this._inst.update();
  },

  // Collect all on the map: shows while any bank is ready, with what it holds; one press (or Q) empties every bank
  refreshCollect() {
    const b = $('#collect-fab'); if (!b) return;
    if (!b._wired) { b._wired = true; b.addEventListener('click', () => this.collectAll(b)); }
    const ready = MetaAdapter.readyCells().length, total = ready ? MetaAdapter.bankedTotal() : 0;
    const show = ready > 0 && total > 0 && !(typeof Tutorial !== 'undefined' && Tutorial && Tutorial.active);
    if (b.hidden === show) b.hidden = !show;
    if (document.body.hasAttribute('data-collect') !== show) document.body.toggleAttribute('data-collect', show);   // UX-1219: the fort button folds to its shield beside it (style.css)
    if (!show) return;
    const key = ready + '|' + total;
    if (b._key === key) return;
    b._key = key;
    b.innerHTML = `${icon('collect', 18)}<span class="cf-lbl">Collect all</span><span class="cf-amt num">${Fmt.n(total)}</span><kbd class="cf-key">Q</kbd>`;
    b.title = `Collect from ${ready} building${ready === 1 ? '' : 's'} (Q)`;
  },

  // ---------------------------------------------------------- status bar (2.4)
  refreshTop() {
    const s = S(); if (!s) return;
    const T = Sim.totals();
    const setText = (sel, v) => { const el = $(sel); if (el && el.textContent !== v) el.textContent = v; };
    setText('#sb-sector-name', MetaAdapter.sectorDef(s.sector || 'home').name || 'Home');
    setText('#sb-station', `${s.name} ${MID2} ${regOf(s.name)}`);
    const cr = $('#v-credits'); if (cr) { cr.classList.toggle('bad', s.credits < 0); Counter.set(cr, s.credits, v => v < 0 ? `${GLYPH.down} ${Fmt.short(Math.abs(v))}` : Fmt.short(v)); }   /*qa:shortCr*/
    const y = s.income ? s.income.yesterday : 0;
    const tri = $('#v-income-tri'); if (tri) tri.className = 'tri ' + (y >= 0 ? 'up c-good' : 'down c-bad');
    Counter.set($('#v-income'), y, v => (v >= 0 ? '+' : GLYPH.minus) + Fmt.short(Math.abs(v)), { quiet: true });   /*qa:shortIn*/
    Counter.set($('#v-am'), MetaAdapter.am(), Fmt.short);   /*qa:shortAm*/
    const over = T.used > T.produced, pw = $('#v-power');
    if (pw) { pw.className = 'ro-val ' + (over ? 'c-bad' : T.flare ? 'c-warn' : 'c-ice'); const prod = T.produced, pre = over ? `${GLYPH.down} ` : T.flare ? `${GLYPH.sq} ` : ''; Counter.set(pw, T.used, v => `${pre}${Fmt.n(v)} / ${Fmt.n(prod)}`, { quiet: true }); }
    const pp = $('#power-pips'); if (pp) { const h = this.powerPips(T.used, T.produced); if (pp._h !== h) { pp._h = h; pp.innerHTML = h; } }
    const homes = T.homes; Counter.set($('#v-residents'), s.residents, v => `${Fmt.n(v)} / ${Fmt.n(homes)}`, { quiet: true });
    Counter.set($('#v-visitors'), T.visitors, v => `${Fmt.n(v)} aboard`, { quiet: true });
    Counter.set($('#v-rep'), s.rep, v => v.toFixed(1), { quiet: true });
    const rp = $('#rep-pips'); if (rp) { const pips = rp.children; for (let i = 0; i < pips.length; i++) { const f = Math.max(0, Math.min(1, s.rep - i)); const inner = pips[i].firstElementChild; const hh = Math.round(f * 100) + '%'; if (inner && inner.style.height !== hh) inner.style.height = hh; pips[i].classList.toggle('full', f >= .999); } }
    const rk = MetaAdapter.rank();
    setText('#v-rank-level', String(rk.level));
    setText('#v-rank-lbl', `Rank ${rk.level}`);
    setText('#v-rank-title', rk.title || '');
    // A6.3: the rank badge sits inside the arc; the level figure stays as the fallback when the pack is absent
    const badge = $('#rank-badge');
    if (badge) {
      const url = Art.url('badges', Art.rankId(rk.level), 30);
      if (url) { if (badge.dataset.level !== String(rk.level)) { badge.dataset.level = String(rk.level); badge.src = url; badge.alt = `Rank ${rk.level} badge`; } badge.hidden = false; badge.parentElement.classList.add('has-badge'); }
      else { badge.hidden = true; badge.parentElement.classList.remove('has-badge'); }
    }
    const arc = $('#rank-arc'); if (arc) { const c = 106.81, off = (c * (1 - Math.max(0, Math.min(1, rk.pct || 0)))).toFixed(2); if (arc.getAttribute('stroke-dashoffset') !== off) arc.setAttribute('stroke-dashoffset', off); }
    const rankEl = $('#ro-rank');
    if (rankEl) {
      const nxDef = typeof RANKS !== 'undefined' && Array.isArray(RANKS) ? RANKS.find(x => x.level === rk.level + 1) : null;
      const nextTitle = rk.nextTitle || (nxDef && nxDef.title) || '', grantText = rk.nextGrant || (nxDef && nxDef.grantText) || '';
      rankEl.dataset.tip = `Rank ${rk.level} ${MID2} ${rk.title || ''} ${MID2} ${Fmt.n(rk.xp || 0)}${rk.next ? ` / ${Fmt.n(rk.next)}` : ''} XP` + (nextTitle ? ` ${MID2} Next: ${nextTitle}${grantText ? ` (grants ${grantText.toLowerCase()})` : ''}` : ` ${MID2} Top rank`);
    }
    const daily = MetaAdapter.daily(); const dot = $('#btn-daily .dot'); if (dot) dot.hidden = !(daily && daily.claimable);
    const lvl = String(s.level); if (document.body.getAttribute('data-level') !== lvl) document.body.setAttribute('data-level', lvl);
    this.refreshCondition(s, T);
    this.refreshCrisis(s);
    this.refreshAccount();
  },
  // A2.1: the cloud glyph after the rank ring and the title band's account lozenge
  refreshAccount() {
    const st = AccountAdapter.state(), avail = AccountAdapter.available(), offline = !!(st.offline || this._acctOffline);
    const btn = $('#btn-cloud');
    if (btn) {
      let state = 'off', tip = '';
      const last = st.lastSyncAt ? ` ${MID2} last synced ${Fmt.ago(Date.now() - st.lastSyncAt)} ago` : '';
      if (!avail) state = 'off';
      else if (!st.signedIn) { state = 'signed-out'; tip = this.signInRequired() ? 'Not signed in · sign in to save this station to your account.' : 'Guest · this station is saved on this device only. Sign in to keep it.'; }   // UX-1219: sign-in is required in every game, so no guest wording there
      else if (st.syncing) { state = 'syncing'; tip = 'Cloud save · syncing…'; }
      else if (st.lastError) { state = 'error'; tip = `Cloud save · error (${st.lastError}), it retries on its own${last}`; }   /*qa:cloudTip*/
      else if (offline) { state = 'offline'; tip = `Cloud save · offline, retrying${last}`; }
      else if (st.dirty) { state = 'dirty'; tip = `Cloud save · changes waiting to sync${last}`; }
      else { state = 'synced'; tip = st.lastSyncAt ? `Cloud save · synced ${Fmt.ago(Date.now() - st.lastSyncAt)} ago` : 'Cloud save · synced'; }
      btn.hidden = state === 'off';
      if (btn.dataset.state !== state) btn.dataset.state = state;
      if (btn.dataset.tip !== tip) btn.dataset.tip = tip;
      const dot = btn.querySelector('.dot'); if (dot) dot.hidden = !(state === 'signed-out' || state === 'syncing' || state === 'error' || state === 'offline' || state === 'dirty');
    }
    const ta = $('#title-account');
    if (ta) {
      let h;
      if (avail && st.signedIn && st.user) {
        const c = st.cloud && st.cloud.summary;
        h = `<div class="title-signed"><span class="title-signed-main">${this.emblemSvg(30) || icon('cloud', 14)}<span class="title-signed-who"><span class="title-signed-lbl">Signed in</span><span class="title-signed-mail">${esc(st.user.email)}</span></span></span>` +
          `<span class="micro title-signed-save"${c && (c.level || 1) > 1 ? '' : ' hidden'}>${c ? `Cloud save ${MID2} ${esc(c.name || 'station')} ${MID2} ${Fmt.day(c.day || 1)} ${MID2} L${c.level || 1} ${MID2} ${Fmt.n(c.credits || 0)} cr` : 'No cloud save yet'}${/*qa:M7*/ (u => (Number.isFinite(u) ? ` ${MID2} ${Fmt.ago(Date.now() - u)} ago` : ''))(st.cloud && st.cloud.updatedAt ? (typeof st.cloud.updatedAt === 'number' ? st.cloud.updatedAt : Date.parse(st.cloud.updatedAt)) : NaN)}</span>` +
          `<button type="button" class="linkish" data-account="notyou">Not you?</button></div>`;
      } else if (!avail) h = '';   // no cloud on this build: the Settings shelf explains, the title band stays quiet
      else h = `<button type="button" class="btn ghost" data-account="signin">${icon('cloud', 14)}<span>Sign in or create an account</span></button>`;
      if (ta._h !== h) { ta._h = h; ta.innerHTML = h; }
    }
  },
  // ---------------------------------------------------------- the player's emblem (emblem.js)
  // Theirs is the newest of this browser's choice and the one the save carries; with neither, the account's default.
  emblem() {
    if (typeof Emblem === 'undefined') return null;
    const st = AccountAdapter.state(), set = MetaAdapter.settings() || {};
    return Emblem.of(st && st.user ? st.user.id : '', set.emblem);
  },
  emblemSvg(size) { const e = this.emblem(); return e ? Emblem.svg(e, size) : ''; },
  setEmblem(v) {
    if (typeof Emblem === 'undefined') return;
    const st = AccountAdapter.state(), rec = Emblem.set(st && st.user ? st.user.id : '', v);
    if (!rec) return;
    const set = MetaAdapter.settings(); if (set) { set.emblem = { id: rec.id, bg: rec.bg, at: rec.at }; MetaAdapter.saveSettings(); }   // the save carries it to the player's other devices
    if (typeof Sim !== 'undefined' && Sim && typeof Sim.emit === 'function') Sim.emit('change');
    this._acctSig = null; this.refreshAccount();
    if (this.panel === 'settings' && typeof this.refresh === 'function') this.refresh();
  },
  openEmblem() {
    if (typeof Emblem === 'undefined' || typeof Overlays === 'undefined') return;
    Overlays.sheet({ id: 'emblem', hue: 'amber', html: '<div class="sheet-kicker">Account</div><h2 class="sheet-title">Your emblem</h2><div class="em-host" id="em-host"></div>', actions: [{ id: 'done', label: 'Done', primary: true }] });
    const host = document.getElementById('em-host');
    if (host) Emblem.picker(host, this.emblem(), v => this.setEmblem(v));
  },
  // ---------------------------------------------------------- a guest's station lives on one device: say so, and reward the fix
  // The first sign-in on a save adds ACCOUNT_BONUS Antimatter, once: the mark is part of the save, so a cloud save carries it.
  // A guest is asked at quiet moments only: a notice a few seconds after a level is reached, and a card on a later day's
  // visit (at most once in twenty hours, six times in all). The cloud glyph keeps its dot until they sign in.
  ACCOUNT_BONUS: 30,
  // QA 2026-12-09: where sign-in is required (Gate.required(), live since release 1208) nobody plays as a guest, so no nudge
  // says "saved on this device only" or asks to "Save it" (a signed-in player whose accounts host was slow to answer saw them)
  signInRequired() { try { return typeof Gate !== 'undefined' && !!Gate && typeof Gate.required === 'function' && Gate.required(); } catch (e) { return false; } },
  isGuest() { return !this.signInRequired() && AccountAdapter.available() && !AccountAdapter.state().signedIn; },
  payAccountBonus() {
    const m = typeof Meta !== 'undefined' ? Meta : null;
    if (!m || !m.profile || typeof m.addAM !== 'function' || !AccountAdapter.state().signedIn) return false;
    const E = m.profile.entitlements || (m.profile.entitlements = {});
    if (E.accountBonus) return false;
    E.accountBonus = Date.now();
    m.addAM(this.ACCOUNT_BONUS, 'account');
    if (typeof m.save === 'function') m.save();
    this.toast(`Thank you for signing in: ${this.ACCOUNT_BONUS} Antimatter added, and this station is saved to your account.`, 'gold', { icon: 'cloud', chip: 'Account' });
    try { if (typeof OfferPop !== 'undefined') OfferPop.afterAccount(); } catch (e) { /* no offers file */ }   // OFFERS.md 7: the starter offer, under the notice's rules
    return true;
  },
  _nudgeLog() { try { return JSON.parse(localStorage.getItem('portsolace.accountNudge') || '{}') || {}; } catch (e) { return {}; } },
  _nudgeMark() { try { const l = this._nudgeLog(); localStorage.setItem('portsolace.accountNudge', JSON.stringify({ n: (l.n | 0) + 1, at: Date.now() })); } catch (e) { /* a private window: it asks again next visit */ } },
  // the card: what a guest stands to lose, what an account gives, and the two ways on
  accountCard() {
    if (!this.isGuest()) return;
    this._nudgeMark();
    Overlays.modal({ kind: 'confirm', icon: 'cloud', tag: 'Cloud save', title: 'Keep this station safe',
      html: `Right now this station is saved on this device only. ${IN_STORE_APP() ? 'Deleting the app, or changing phone,' : 'Clearing the browser\'s data, or changing phone or computer,'} loses it.<br><br>A free account keeps it safe, opens it on any device, and adds <b>${this.ACCOUNT_BONUS} Antimatter</b> as a thank-you.`,
      actions: [{ label: 'Create a free account', primary: true, icon: 'cloud', fn: () => this.openPortal('login') }, { label: 'Not now', ghost: true }] });
  },
  guestCardDue() {
    if (!this.started || !this.isGuest() || Overlays.anyOpen() || (typeof Tutorial !== 'undefined' && Tutorial.active)) return false;
    const p = typeof Meta !== 'undefined' && Meta ? Meta.profile : null, l = this._nudgeLog(), GAP = 20 * 3600e3, now = Date.now();
    return !!p && now - (p.createdAt || now) > GAP && (l.n | 0) < 6 && now - (l.at || 0) > GAP;
  },
  // A gauge of demand against supply (owner, 2026-11-09: the block pips, hatched red when over, read as stray letters):
  // the fill is the share of supply in use, amber from 85%, and the whole track red and pulsing when demand outruns it.
  powerPips(used, produced) {
    if (Math.max(produced, used) <= 0) return '';
    const over = used > produced, k = produced > 0 ? Math.min(1, used / produced) : 1;
    const cls = over ? ' over' : k >= 0.85 ? ' tight' : '';
    return `<i class="gauge${cls}"><b style="width:${Math.round(k * 1000) / 10}%"></b></i>`;
  },
  // 5.10 → v2 condition strip under the status bar
  refreshCondition(s, T) {
    let kind = null, text = '';
    if (this._alert.kind && performance.now() < this._alert.until) { kind = 'alert'; text = `Condition ${MID2} ${this._alert.kind === 'pirates' ? 'Pirate raid' : 'Hold fever'}`; }
    else if (T.flare) { const n = Math.max(1, Math.ceil(s.fx.flareUntil - s.day)); kind = 'flare'; text = `Condition ${MID2} Solar flare ${MID2} Solar arrays dark ${n} day${n === 1 ? '' : 's'}`; }
    else if (s.fx && s.day < s.fx.festivalUntil) { const n = Math.max(1, s.fx.festivalUntil - s.day); kind = 'festival'; text = `Festival ${MID2} Visitor spending ${GLYPH.times}2 ${MID2} ${n} day${n === 1 ? '' : 's'}`; }
    else if (typeof Meta !== 'undefined' && Meta && Meta._saveFailed) { kind = 'flare'; text = `Not saving ${MID2} this device is refusing the save`; }   /*qa:L3cond*/ // until a save goes through again (meta.js save)
    const el = $('#condition'); if (el && text && el.textContent !== text) el.textContent = text;
    if (kind !== this._cond) { this._cond = kind; if (kind) document.body.setAttribute('data-condition', kind); else document.body.removeAttribute('data-condition'); }
  },
  raiseAlert(kind) { this._alert = { kind, until: performance.now() + 6000 }; this.refreshTop(); },

  // ---------------------------------------------------------- the shortage banner and recruiting (2026-12-08)
  // When a shortage costs people (or keeps them away while homes stand empty) a banner under the status bar names it,
  // says what it does and carries the fix: Build opens the right building to place; when the treasury cannot pay for it,
  // the Port Authority's relief. Once the cause is fixed it says Recovering and offers a recruit drive.
  CAUSE_ICON: { power: 'power', food: 'cantina', fun: 'rec', health: 'clinic', beds: 'quarters' },
  recruitLabels() {
    const k = typeof KIT !== 'undefined' && KIT && KIT.labels && KIT.labels.recruit;
    const R = Object.assign({ verb: 'Recruit crew', noun: 'crew', one: 'crew member', call: 'A call for new crew goes out on the commercial channels.' }, k || {});
    R.short = R.short || R.verb;   // buttons and the phone menu: a long verb has a short form
    return R;
  },
  causeTitle(c) {
    if (c.cause === 'health') return `No ${MODULES.clinic ? MODULES.clinic.name : 'clinic'}`;
    const w = c.words || ''; return w ? w[0].toUpperCase() + w.slice(1) : 'Quality of life is low';
  },
  refreshCrisis(s) {
    const el = $('#crisis'); if (!el || !has(Sim, 'condition')) return;
    const tour = typeof Tutorial !== 'undefined' && Tutorial && Tutorial.active;
    const c = tour || !this.started ? null : Sim.condition(s);
    let kind = null, h = '', key = '';
    if (c && c.cause && this._crisisHide !== `cause:${c.cause}`) {
      kind = c.leaving ? 'bad' : 'warn';
      const pct = Fmt.pct ? Fmt.pct(c.qol) : `${Math.round(c.qol * 100)}%`;
      const line = c.leaving ? `People are leaving${c.lost ? `: ${Fmt.n(c.lost)} gone this week` : ''}`
        : c.away ? `${Fmt.n(c.away)} who left wait to come home` : `No one moves in under 55% quality of life (now ${pct})`;
      const fix = c.fix, poor = fix && s.credits < fix.cost;
      let btn = '';
      if (fix && poor && c.relief && c.relief.ok) btn = `<button type="button" class="btn primary" data-crisis="relief">${icon('credits', 14)}<span>Relief +${Fmt.short ? Fmt.short(c.relief.amount) : Fmt.n(c.relief.amount)}</span></button>`;
      else if (fix) btn = `<button type="button" class="btn${poor ? '' : ' primary'}" data-crisis="build" data-id="${esc(fix.id)}">${icon('build', 14)}<span>Build ${esc(fix.name)}</span></button>`;
      h = `<i class="spine"></i><span class="cr-ic">${icon(this.CAUSE_ICON[c.cause] || 'people', 20)}</span>` +
        `<button type="button" class="cr-main" data-crisis="why"><span class="cr-title">${esc(this.causeTitle(c))}</span><span class="cr-line">${esc(line)}</span></button>` + btn +
        `<button type="button" class="cr-x" data-crisis="hide" aria-label="Hide until it changes" title="Hide until it changes">${icon('close', 14)}</button>`;
      key = `cause:${c.cause}`;
    } else if (c && c.recovering && this._crisisHide !== 'recovering') {
      kind = 'good';
      const R = this.recruitLabels(), r = c.recruit;
      h = `<i class="spine"></i><span class="cr-ic">${icon('people', 20)}</span>` +
        `<button type="button" class="cr-main" data-crisis="why"><span class="cr-title">Recovering</span><span class="cr-line">${esc(`${Fmt.n(c.away)} who left are coming home ${MID2} ${Fmt.n(c.residents)} of ${Fmt.n(c.homes)} homes filled`)}</span></button>` +
        (r && r.why !== 'nobody' && r.why !== 'full' ? `<button type="button" class="btn${r.ok ? ' primary' : ''}" data-crisis="recruit">${icon('people', 14)}<span>${esc(R.short)}</span></button>` : '') +
        `<button type="button" class="cr-x" data-crisis="hide" aria-label="Hide until it changes" title="Hide until it changes">${icon('close', 14)}</button>`;
      key = 'recovering';
    }
    if (!el._wired) {
      el._wired = true;
      el.addEventListener('click', e => {
        const b = e.target.closest('[data-crisis]'); if (!b) return;
        const act = b.dataset.crisis;
        if (act === 'hide') { this._crisisHide = this._crisisKey; this.refreshTop(); }
        else if (act === 'build') this.buildFix(b.dataset.id);
        else if (act === 'relief') this.askRelief();
        else if (act === 'recruit') this.recruitSheet();
        else this.crisisSheet();
      });
    }
    this._crisisKey = key;
    if (this._crisisHide && this._crisisHide !== key && !(c && (c.cause || c.recovering))) this._crisisHide = null;   // the next one shows again
    if (el._h !== h) { el._h = h; el.innerHTML = h; }
    if (el.hidden === !!kind) el.hidden = !kind;
    if (kind !== this._crisis) {
      this._crisis = kind;
      if (kind) document.body.setAttribute('data-crisis', kind); else document.body.removeAttribute('data-crisis');
      requestAnimationFrame(() => { document.documentElement.style.setProperty('--crisis-h', `${kind ? Math.ceil(el.getBoundingClientRect().height) + 8 : 0}px`); this.frameWorldBand && this.frameWorldBand(); });
    }
  },
  buildFix(id) {
    if (!id || !MODULES[id]) return;
    Overlays.closeSheet && Overlays.closeSheet();
    if ($('#modal.open') && Overlays.closeModal) Overlays.closeModal();
    this.openPanel('build'); this.place(id);
    setTimeout(() => { const card = document.querySelector(`#panel .card[data-mod="${id}"]`); if (card) { card.scrollIntoView({ block: 'center' }); card.classList.add('qol-flash'); setTimeout(() => card.classList.remove('qol-flash'), 2600); } }, 280);
  },
  askRelief() {
    const r = Sim.relief();
    if (r.ok) { this.toast(`Relief: +${Fmt.n(r.amount)} credits toward ${Fmt.aOrAn(MODULES[r.id].name)}`, 'good', { icon: 'credits', action: { label: 'Build', fn: () => this.buildFix(r.id) } }); Sound.click(); }
    else { this.toast(r.why, 'warn'); Sound.error(); }
    this.refresh();
  },
  // what is wrong, what it does, what to do, and what happens once it is fixed
  crisisSheet() {
    const s = S(); if (!s || typeof Overlays === 'undefined') return;
    const c = Sim.condition(s); if (!c) return;
    const R = this.recruitLabels(), T = c.T, pct = v => `${Math.round(v * 100)}%`, fix = c.fix;
    let html = `<div class="lock-why"><p>Quality of life is <b>${pct(c.qol)}</b>. Under 35% people leave; above 55% they move in while homes are free. ${Fmt.n(c.residents)} people live in ${Fmt.n(c.homes)} homes.</p>`;
    if (c.cause === 'power') html += `<p>Your modules use <b>${Fmt.n(Math.round(T.used))} power</b> and you make <b>${Fmt.n(Math.round(T.produced))}</b>. That holds quality of life to ${pct(T.efficiency)} of what it would be, and costs 0.6 reputation.</p>`;
    else if (c.cause) html += `<p>It is ${esc(c.words)}: that reading stands at ${pct(c.A[c.cause] || 0)} and costs the most quality of life.</p>`;
    if (fix) html += `<p class="fine">${fix.n > 1 ? `About ${Fmt.n(fix.n)} of these close the gap:` : 'This closes the gap:'}</p><ol class="kit-steps"><li><b>${esc(fix.name)}</b> ${MID2} ${Fmt.n(fix.cost)} credits${fix.n > 1 ? ` each` : ''}</li></ol>`;
    if (c.relief && c.relief.ok) html += `<p class="fine">You are short of credits for it: the Port Authority offers ${Fmt.n(c.relief.amount)} credits of relief, once every ${Fmt.n(c.relief.every)} days.</p>`;
    else if (c.relief && c.relief.wait && fix && s.credits < fix.cost) html += `<p class="fine">Relief again in ${Fmt.n(Math.ceil(c.relief.wait))} days.</p>`;
    if (c.cause || c.away) html += `<p class="fine">Once it is fixed, the people who left come home quickly, about a quarter of them each day, and reputation climbs back faster than it fell. A fifth of the homes' people never leave.</p>`;
    if (c.recruit && c.recruit.why !== 'nobody') html += `<p class="fine">${esc(R.verb)} brings up to ${Fmt.n(c.recruit.cap)} ${esc(R.noun)} into empty homes${c.cause ? `, but they leave again while the station is ${esc(c.words)}: fix that first` : ''}.</p>`;
    html += '</div>';
    const actions = [];
    if (fix && c.relief && c.relief.ok) actions.push({ label: `Relief +${Fmt.n(c.relief.amount)}`, primary: true, fn: () => this.askRelief() });
    if (fix) actions.push({ label: `Build ${Fmt.aOrAn(fix.name)}`, primary: !actions.length, fn: () => this.buildFix(fix.id) });
    if (c.recruit && c.recruit.why !== 'nobody' && !c.cause) actions.push({ label: R.short, primary: !actions.length, fn: () => setTimeout(() => this.recruitSheet(), 60) });
    actions.push({ label: 'Close', ghost: true });
    Overlays.modal({ kind: 'confirm', icon: c.cause ? (this.CAUSE_ICON[c.cause] || 'people') : 'people', tag: c.cause ? 'Shortage' : 'Recovering', title: c.cause ? `${this.causeTitle(c)}${c.leaving ? ': people are leaving' : ''}` : 'Recovering: people are coming home', html, actions });
  },
  // the core's recruit drive: what it brings, what it costs, when it can run again
  recruitSheet() {
    const s = S(); if (!s || typeof Overlays === 'undefined' || !has(Sim, 'recruitInfo')) return;
    const R = this.recruitLabels(), r = Sim.recruitInfo(s), c = Sim.condition(s);
    const days = v => `${Fmt.n(Math.max(1, Math.ceil(v)))} day${Math.ceil(v) === 1 ? '' : 's'}`;
    const WHY = { nobody: 'Nobody settles in this sector: its modules are worked by hired hands.', busy: `The last ${R.noun} are still arriving.`, cooldown: `Ready again in ${days(r.wait)}.`,
      full: 'Every home is taken: build homes first.', money: `Needs ${Fmt.n(r.cost - s.credits)} more credits.` };
    const full = r.why === 'full';   // QA 2026-12-09: with every home taken the sheet said "Up to 18 ... move in" and "Cost 0"
    let html = `<div class="lock-why"><p>${esc(R.call)} ${full ? `New ${esc(R.noun)}` : `Up to <b>${Fmt.n(r.n || r.cap)} ${esc(R.noun)}</b>`} move into empty homes: a third today, the rest over the next two days. They come for the promise and stay if the station is good to live in.</p>`;
    html += `<ol class="kit-steps">${full ? '' : `<li>Cost <b>${Fmt.n(r.cost)} credits</b>${r.heat ? ` (a drive soon after the last costs more)` : ''}</li>`}<li>The next drive ${days(r.cooldown)} after this one</li><li>${Fmt.n(r.free)} empty ${r.free === 1 ? 'home' : 'homes'} now</li></ol>`;
    if (c && c.cause) html += `<p class="fine warn">The station is ${esc(c.words)}. New ${esc(R.noun)} leave again unless that is fixed: fix it first.</p>`;
    if (r.why) html += `<p class="fine">${esc(WHY[r.why] || '')}</p>`;
    html += '</div>';
    const actions = [];
    if (r.ok) actions.push({ label: `${R.short} ${MID2} ${Fmt.n(r.cost)}`, primary: true, fn: () => this.doRecruit() });
    if (c && c.cause && c.fix) actions.push({ label: `Build ${Fmt.aOrAn(c.fix.name)}`, primary: !actions.length, fn: () => this.buildFix(c.fix.id) });
    if (r.why === 'full') { const hid = Object.keys(MODULES).find(id => MODULES[id].homes > 0 && id !== 'hub' && Sim.tierUnlocked(MODULES[id].tier)); if (hid) actions.push({ label: `Build ${Fmt.aOrAn(MODULES[hid].name)}`, fn: () => this.buildFix(hid) }); }
    actions.push({ label: 'Close', ghost: true });
    Overlays.modal({ kind: 'confirm', icon: 'people', tag: MODULES.hub ? MODULES.hub.name : 'Core', title: R.verb, html, actions });
  },
  doRecruit() {
    const r = Sim.recruit(), R = this.recruitLabels();
    if (r.ok) { this.toast(`${Fmt.n(r.now)} ${r.now === 1 ? R.one : R.noun} ${r.now === 1 ? 'arrives' : 'arrive'}${r.n > r.now ? `, ${Fmt.n(r.n - r.now)} more on the way` : ''}`, 'good', { icon: 'people', chip: R.verb }); Sound.click(); }
    else { this.toast(r.why === 'money' ? 'Not enough credits' : r.why === 'cooldown' ? 'Not ready yet' : r.why === 'full' ? 'Every home is taken' : 'Not now', 'warn'); Sound.error(); }
    this.refresh();
  },
  // the reputation readout explained: what it drifts toward and why
  repSheet() {
    const s = S(); if (!s || typeof Overlays === 'undefined' || !has(Sim, 'repTarget')) return;
    const T = Sim.totals(), A = Sim.amenity(T), t = Sim.repTarget(s, T, A), c = Sim.condition(s);
    const sign = v => `${v >= 0 ? '+' : GLYPH.minus}${Math.abs(v).toFixed(1)}`;
    const trend = c && c.recovering ? 'Recovering: it climbs back faster while people come home.' : t.target > s.rep + 0.05 ? `Rising toward ${t.target.toFixed(1)}.` : t.target < s.rep - 0.05 ? `Falling toward ${t.target.toFixed(1)}.` : 'Steady.';
    let html = `<div class="lock-why"><p>Reputation is <b>${s.rep.toFixed(1)} of 5</b>. ${esc(trend)} Each day it moves part of the way toward what the station earns:</p><div class="qol-facts">` +
      t.parts.map(([, label, v]) => `<div class="qol-fact"><span>${esc(label)}</span><span class="num ${v < 0 ? 'c-bad' : ''}">${sign(v)}</span></div>`).join('') +
      `<div class="qol-fact"><span><b>Earned now</b></span><span class="num"><b>${t.target.toFixed(1)}</b></span></div></div>` +
      `<p class="fine">Higher reputation brings more ships and opens station levels. Quality of life counts most: fix a shortage first.</p></div>`;
    const actions = [];
    if (c && c.cause) actions.push({ label: 'What is wrong', primary: true, fn: () => setTimeout(() => this.crisisSheet(), 60) });
    actions.push({ label: 'Close', ghost: true });
    Overlays.modal({ kind: 'confirm', icon: 'rep', tag: 'Reputation', title: `Reputation ${s.rep.toFixed(1)}`, html, actions });
  },

  // UX-1219: how many buildings have an upgrade that is open and paid for by what is in the treasury now (a second's cache:
  // the rail badge asks every tick). Steps above level 3 are left out, or a finished town would call for dozens at once. The
  // map's level pins follow the same rule in engine/world.js.
  upgradable() {
    const now = performance.now(); if (this._upAt && now - this._upAt < 1000) return this._upN;
    this._upAt = now; let n = 0; const s = S();
    if (s && has(Sim, 'cells') && !this.touring()) for (const { r, c } of Sim.cells()) { const u = MetaAdapter.upgrade(r, c); if (u && u.next && u.next.lvl <= 3 && !u.next.locked && !u.upgrading && !u.building && s.credits >= u.next.cost && !n++) this._upCell = { r, c }; }
    return (this._upN = n);
  },
  // ---------------------------------------------------------- rail badges (2.4)
  // { n: count | true (dot) | 0, cls } for a rail button; 'more' carries the first badge of the panels under it (A4)
  badgeFor(id) {
    switch (id) {
      case 'missions': return { n: MetaAdapter.missions().filter(m => m.claimable).length + MetaAdapter.achievementBadge() + (typeof LiveOpsPanel !== 'undefined' ? LiveOpsPanel.badge() : 0), cls: 'amber' };   /*lo:badge*/
      case 'expeditions': return { n: MetaAdapter.expeditions().filter(x => x.status === 'ready').length + (typeof Colonies !== 'undefined' && Colonies.on ? Colonies.badge() : 0) || (typeof Colonies !== 'undefined' && Colonies.on && Colonies.isNew && Colonies.isNew() ? '•' : 0), cls: 'ice' };   /*col:badge*/ // v3: a "new" dot
      // OFFERS.md 7: the number of specials with a real end running now (a one-time offer, this week's), else the old dot
      case 'store': { let n = 0; try { n = typeof OfferPop !== 'undefined' && OfferPop.running ? OfferPop.running().length : 0; } catch (e) { n = 0; } return { n: n || (StoreAdapter.offer() ? true : 0), cls: 'am' }; }
      case 'station': { const ready = MetaAdapter.readyCells().length; return { n: ready > 0 && MetaAdapter.canCollectAll() ? ready : 0, cls: 'amber' }; }
      case 'build': return { n: this.upgradable() ? true : 0, cls: 'amber' };   // UX-1219: an upgrade the treasury can pay for now
      case 'more': { for (const p of MORE_PANELS) { const b = this.badgeFor(p); if (b.n) return b; } return { n: 0, cls: '' }; }
      default: return { n: 0, cls: '' };
    }
  },
  refreshBadges() {
    const set = (b, { n, cls }) => { if (!b) return; const txt = n === true ? '' : String(n); b.className = 'rail-badge' + (cls ? ' ' + cls : '') + (n === true ? ' dot' : ''); if (b.textContent !== txt) b.textContent = txt; b.hidden = !n; };
    for (const id of ['missions', 'expeditions', 'store', 'station', 'build']) set($(`.rail-btn[data-panel="${id}"] .rail-badge`), this.badgeFor(id));
    set($('.rail-btn[data-more] .rail-badge'), this.badgeFor('more'));
    const cr = $('.rail-btn[data-colonies]');   /*col:rail*/
    if (cr) { const op = typeof ColonyPanel !== 'undefined' && ColonyPanel.entry ? ColonyPanel.entry() : null; cr.classList.toggle('on', !!op); cr.style.display = op && !this.phone ? '' : 'none';   // never in the phone dock, whether or not the colony CSS has loaded
      if (op) set(cr.querySelector('.rail-badge'), { n: op.n, cls: 'ice' }); }
    // A4: the menu button carries a dot when the daily reward is ready, the cloud glyph wants attention or leagues are new
    const md = $('#sb-menu .dot');
    if (md) { const d = MetaAdapter.daily(), cd = $('#btn-cloud .dot'), cb = $('#btn-cloud'); md.hidden = !((d && d.claimable) || (cb && !cb.hidden && cd && !cd.hidden) || (typeof Leagues !== 'undefined' && Leagues.isNew && Leagues.isNew())); }   // leagues: a dot until the league sheet is first opened
  },

  // ---------------------------------------------------------- Next up (2.4)
  refreshNextUp() {
    const host = $('#nextup'); if (!host) return;
    const now = Date.now(), items = [];
    for (const b of MetaAdapter.buildingCells()) items.push({ at: now + b.remainingMs, icon: 'build', label: `${MODULES[b.id] ? MODULES[b.id].name : b.id} online`, go: `cell:${b.r},${b.c}`, hue: 'ice' });
    for (const x of MetaAdapter.expeditions()) {
      if (x.status === 'out') items.push({ at: x.endsAt, icon: 'expeditions', label: `Expedition ${MID2} ${MetaAdapter.sectorDef(x.sector).name || x.sector}`, go: 'panel:expeditions', hue: 'ice' });
      else if (x.status === 'ready') items.push({ at: now, icon: 'expeditions', label: `Debrief ${MID2} ${MetaAdapter.sectorDef(x.sector).name || x.sector}`, go: 'panel:expeditions', hue: 'good', ready: true });
    }
    const d = MetaAdapter.daily();
    if (d) items.push(d.claimable ? { at: now, icon: 'calendar', label: 'Daily reward ready', go: 'daily', hue: 'amber', ready: true } : { at: now + Fmt.toMidnight(now), icon: 'calendar', label: 'Daily reward', go: 'daily', hue: 'amber' });
    const pl = MetaAdapter.plot();
    if (pl && pl.clearing) items.push({ at: pl.clearing.endsAt || now + (pl.clearing.remainingMs || 0), icon: 'territory', label: `Ring ${pl.clearing.ring} cleared`, go: 'plot', hue: 'ice' });
    if (typeof LiveOpsPanel !== 'undefined') LiveOpsPanel.nextUp(items, now);   /*lo:nextup*/ // the calendar: one row
    for (const x of this.shortages()) items.push(x);   // a shortage that leaves buildings dark or idle comes first
    items.sort((a, b) => a.at - b.at);
    this._nextUp = items;
    const top = items.slice(0, 3);
    const sig = top.map(i => i.go + i.label + (i.ready ? 'R' : '') + (i.alert ? 'A' : '')).join('|');
    const rows = host.querySelector('.nu-rows');
    if (this.sig.nextup !== sig) {
      this.sig.nextup = sig;
      rows.innerHTML = top.map(i => `<button type="button" class="nu-row${i.ready ? ' ready' : ''}${i.alert ? ' alert' : ''}" data-go="${esc(i.go)}" style="--hue:var(--${i.hue})"><span class="nu-ic">${icon(i.icon, 16)}</span><span class="nu-lbl">${esc(i.label)}</span>${i.alert ? '<span class="nu-time num">Fix</span>' : `<span class="nu-time num" data-until="${Math.round(i.at)}">${i.ready ? 'now' : Fmt.ms(i.at - now)}</span>`}</button>`).join('');
      host.hidden = !top.length;
    }
    for (const el of rows.querySelectorAll('.nu-time[data-until]')) { const left = +el.dataset.until - now; const s2 = left <= 500 ? 'now' : Fmt.ms(left); if (el.textContent !== s2) el.textContent = s2; }
  },
  // ---------------------------------------------------------- shortages: why buildings are dark or idle, and what fixes it
  // Short of power (a world's water): every building that draws on it goes dark and earns less (engine/world.js
  // 'powered'). Short of workers (a world with workers): the buildings at the bottom of the Workers list stand idle.
  // Each shows as the first row of Next up; the row opens a sheet that says what is short, by how much, and what to build.
  shortages() {
    const s = S(); if (!s) return [];
    const T = Sim.totals(), out = [], at = Date.now() - 864e5;
    if (T.used > T.produced) {
      const dark = Sim.cells().filter(x => MODULES[x.m.id] && MODULES[x.m.id].power < 0).length;
      out.push({ at, icon: 'power', label: `${Fmt.n(dark)} modules dark ${MID2} short of power`, go: 'short:power', hue: 'bad', alert: true });
    }
    if (typeof Kit !== 'undefined' && Kit.on && Kit.workforce) {
      const W = Kit.workforce(s);
      if (W.short > 0) out.push({ at: at + 1, icon: 'people', label: `${Fmt.n(W.short)} jobs unfilled ${MID2} short of workers`, go: 'short:workers', hue: 'amber', alert: true });
    }
    return out;
  },
  // the modules that give the most of a thing and can be built now, best first
  _bestFor(key) {
    const lock = id => typeof Kit !== 'undefined' && Kit.on && Kit.moduleLock ? Kit.moduleLock(id) : null;
    return MODULE_ORDER.filter(id => id !== 'hub' && MODULES[id] && MODULES[id][key] > 0 && Sim.tierUnlocked(MODULES[id].tier) && !lock(id)).sort((a, b) => MODULES[b][key] - MODULES[a][key]);
  },
  shortageSheet(kind) {
    const s = S(); if (!s || typeof Overlays === 'undefined') return;
    const T = Sim.totals(), build = id => () => { this.openPanel('build'); this.place(id); };
    const row = (id, what) => `<li><b>${esc(MODULES[id].name)}</b> ${MID2} ${what} ${MID2} ${Fmt.n(Sim.costOf(id))} credits</li>`;
    if (kind === 'power') {
      const gens = this._bestFor('power'), g = gens[0], gap = Math.max(1, Math.ceil(T.used - T.produced));
      let html = `<div class="lock-why"><p>Your modules use <b>${Fmt.n(Math.round(T.used))} power</b> and you make <b>${Fmt.n(Math.round(T.produced))}</b>. Every module that draws power goes dark and earns less until you make at least as much as you use.</p>`;
      if (gens.length) html += `<p class="fine">Build one of these:</p><ol class="kit-steps">${gens.slice(0, 2).map(id => row(id, `+${MODULES[id].power} power`)).join('')}</ol>` +
        `<p class="fine">About ${Fmt.n(Math.ceil(gap / MODULES[g].power))} more ${esc(MODULES[g].name)} would cover the gap of ${Fmt.n(gap)}. Upgrading one raises its output too, and scrapping a module you do not need lowers what you use.</p>`;
      else html += `<p class="fine">Upgrade the power modules you have, or scrap a module you do not need.</p>`;
      Overlays.modal({ kind: 'confirm', icon: 'power', tag: 'Shortage', title: 'Short of power: modules are dark', html: html + '</div>',
        actions: (g ? [{ label: `Build ${Fmt.aOrAn(MODULES[g].name)}`, primary: true, fn: build(g) }] : []).concat([{ label: 'Close', ghost: true }]) });
    } else if (kind === 'workers' && typeof Kit !== 'undefined' && Kit.on) {
      const W = Kit.workforce(s), homes = this._bestFor('homes'), h = homes[0];
      let html = `<div class="lock-why"><p>Your buildings offer <b>${Fmt.n(W.jobs)} jobs</b> and <b>${Fmt.n(W.citizens)}</b> people live here to fill them. The buildings at the bottom of the Workers list stand idle until there are enough hands.</p>`;
      const cw = has(Sim, 'condition') ? Sim.condition(s) : null, q = cw ? cw.qol : 1;
      if (q <= 0.55) html += `<p class="fine warn">No one moves in while quality of life is under 55% (it is ${Math.round(q * 100)}%)${cw && cw.cause ? `: the station is ${esc(cw.words)}. Fix that first, then build homes or ${esc(this.recruitLabels().verb.toLowerCase())}` : ''}.</p>`;
      else if (homes.length) html += `<p class="fine">More homes bring more people (they move in over the next days):</p><ol class="kit-steps">${homes.slice(0, 2).map(id => row(id, `${MODULES[id].homes} homes`)).join('')}</ol>`;
      html += `<p class="fine">In Workers you choose which buildings are staffed first.</p></div>`;
      const cfix = cw && cw.cause && cw.fix;
      Overlays.modal({ kind: 'confirm', icon: 'people', tag: 'Shortage', title: 'Short of workers: buildings stand idle', html,
        actions: (cfix ? [{ label: `Build ${Fmt.aOrAn(cfix.name)}`, primary: true, fn: () => this.buildFix(cfix.id) }] : h ? [{ label: `Build ${Fmt.aOrAn(MODULES[h].name)}`, primary: true, fn: build(h) }] : []).concat([{ label: 'Open Workers', fn: () => this.openPanel('workers') }, { label: 'Close', ghost: true }]) });
    }
  },
  nextUpGo(go) {
    if (go.startsWith('short:')) return this.shortageSheet(go.slice(6));
    if (go === 'recruit') return this.recruitSheet();
    if (go === 'crisis') return this.crisisSheet();
    if (go === 'rep') return this.repSheet();
    if (go === 'daily') return this.openDaily();
    if (go === 'events') { this.openPanel('missions'); if (this._inst && this._inst.setTab) this._inst.setTab('events'); return; }   /*lo:go*/
    if (go === 'plot') return this.plotConfirm();
    if (go.startsWith('panel:')) return this.openPanel(go.slice(6));
    const m = /^cell:(\d+),(\d+)$/.exec(go); if (m) { this.focusCell(+m[1], +m[2]); this.select(+m[1], +m[2]); }
  },

  // ---------------------------------------------------------- context bar: hint table (12.2 extended) + quick actions
  refreshContext() {
    const s = S(); if (!s) return;
    const T = Sim.totals(), hint = $('#hint'), acts = $('#ctx-actions');
    const text = this.hintFor(s, T);
    if (hint && hint.textContent !== text) hint.textContent = text;
    const sel = EngineAdapter.selected(), m = sel && s.grid[sel.r] && s.grid[sel.r][sel.c];
    let h = '';
    if (m && !EngineAdapter.placing()) {
      const hp = MetaAdapter.hopper(sel.r, sel.c), bd = MetaAdapter.build(sel.r, sel.c), up = MetaAdapter.upgrade(sel.r, sel.c);
      h += `<span class="ctx-name">${esc(MODULES[m.id].name)}${up && !(bd && bd.building && !bd.upgrade) ? lvlTicks(up.lvl) : ''} <span class="micro">${Fmt.grid(sel.r, sel.c)}</span></span>`;   /*lv:bar*/
      if (hp && hp.bank >= 1) h += `<button type="button" class="btn primary" data-act="collect" title="Collect ${Fmt.n(hp.bank)} credits">${icon('collect', 14)}<span>Collect ${Fmt.n(Math.floor(hp.bank))}</span></button>`;
      if (bd && bd.building) h += `<button type="button" class="btn am" data-act="skip" title="Skip the build">${icon('skip', 14)}<span>Skip ${MID2} ${bd.skipAM} AM</span></button>`;
      else if (up && up.next) h += `<button type="button" class="btn" data-act="upgrade"${!up.next.coreFirst && (s.credits < up.next.cost || up.next.locked) ? ' disabled' : ''} title="${up.next.locked ? esc(up.next.locked) : !up.next.coreFirst && s.credits < up.next.cost ? `Need ${Fmt.n(up.next.cost - s.credits)} more credits to upgrade` : `Upgrade for ${Fmt.n(up.next.cost)}`}">`/*core:bar*/ + `${icon('upgrade', 14)}<span>Upgrade</span></button>`;
      h += `<button type="button" class="btn ghost" data-act="focus" title="Focus the camera">${icon('focus', 14)}<span>Focus</span></button>`;
      if (m.id !== 'hub') h += `<button type="button" class="btn ghost danger" data-act="scrap" title="Scrap">${icon('scrap', 14)}<span>Scrap</span></button>`;
      else if (has(Sim, 'recruitInfo')) { const r = Sim.recruitInfo(); if (r && r.why !== 'nobody') h += `<button type="button" class="btn${r.ok ? ' primary' : ''}" data-act="recruit" title="${esc(this.recruitLabels().verb)}">${icon('people', 14)}<span>${esc(this.recruitLabels().short)}</span></button>`; }
    } else if (EngineAdapter.placing()) {
      h += `<button type="button" class="btn ghost" data-act="cancel">${icon('close', 14)}<span>Stop placing</span></button>`;
    }
    if (acts && acts._h !== h) { acts._h = h; acts.innerHTML = h; }
  },
  ctxAction(act) {
    const sel = EngineAdapter.selected();
    if (act === 'cancel') return this.place(null);
    if (!sel) return;
    if (act === 'collect') this.collect(sel.r, sel.c);
    else if (act === 'skip') this.skipBuild(sel.r, sel.c);
    else if (act === 'upgrade') this.upgrade(sel.r, sel.c);
    else if (act === 'focus') this.focusCell(sel.r, sel.c);
    else if (act === 'scrap') this.demolish(sel.r, sel.c);
    else if (act === 'recruit') this.recruitSheet();
  },
  reasonSentence(why, id) {
    const d = MODULES[id], s = S();
    if (why === 'Occupied') return 'Occupied: that cell already holds a module.';
    const m = /^Needs station level (\d+)/.exec(why || '');
    if (m) return `Locked: ${d.name} needs station level ${m[1]}.`;
    if (why === 'Not enough credits') return `Need ${Fmt.n(Sim.costOf(d.id || id, s) - s.credits)} more credits for ${Fmt.aOrAn(d.name)}.`;
    if (why === 'Must touch the station') return 'Not adjacent: modules must touch the station.';
    if (why === 'plot') return 'Unclaimed space: clear this ring before building here.';
    return why || '';
  },
  hintFor(s, T) {
    if (s.pending) return 'Incoming transmission. Read it to continue.';
    const pl = EngineAdapter.placing();
    if (pl && MODULES[pl]) {
      const hv = EngineAdapter.hover();
      if (hv && has(Sim, 'canPlace')) { const chk = Sim.canPlace(pl, hv.r, hv.c); if (!chk.ok) return this.reasonSentence(chk.why, pl); }
      return this.phone ? `Placing ${MODULES[pl].name}: tap a bracketed cell.` : `Placing ${MODULES[pl].name}: click a bracketed cell. Right-click or Esc to stop.`;
    }
    const hov = EngineAdapter.hover();
    if (hov && !MetaAdapter.inPlot(hov.r, hov.c)) return 'Unclaimed space: click it to clear the next ring.';
    const sel = EngineAdapter.selected(), m = sel && s.grid[sel.r] && s.grid[sel.r][sel.c];
    if (m) {
      const bd = MetaAdapter.build(sel.r, sel.c);
      if (bd && bd.building) return `${MODULES[m.id].name} is under construction: ${Fmt.ms(bd.remainingMs)} left. Skip it for ${bd.skipAM} AM.`;
      const hp = MetaAdapter.hopper(sel.r, sel.c);
      if (hp && hp.ready) return `${MODULES[m.id].name} has ${Fmt.n(Math.floor(hp.bank))} credits banked. Collect them here or tap the coin on the station.`;
      return m.id === 'hub' ? 'The Core Hub cannot be removed, and it can be upgraded: more power, beds, storage and food.' /*core:hint*/ : 'Collect, upgrade or scrap it from the actions here. Esc deselects.';
    }
    if (MetaAdapter.expeditions().some(x => x.status === 'ready')) return 'An expedition is back. Debrief it in Expeditions (E) to open the loot.';
    if (MetaAdapter.missions().some(x => x.claimable)) return 'A mission reward is waiting. Claim it in Missions (J).';
    if (T.efficiency < 1) { const fx = has(Sim, 'fixFor') ? Sim.fixFor('power', T, s) : null; return fx ? `Power shortage: ${Fmt.n(T.produced)} made, ${Fmt.n(T.used)} used. ${fx.n > 1 ? `About ${fx.n} more ${fx.name}` : `One ${fx.name}`} would cover it.` : 'Power shortage: modules run slower. Build a Solar Array or a Fusion Reactor.'; }
    for (const { r, c, m: mm } of Sim.cells()) if (mm.id === 'dock' && !Sim.dockUsable(r, c)) return `Berth at ${Fmt.grid(r, c)} is blocked: it has no empty side. Ships cannot pull up to it.`;
    const ready = MetaAdapter.readyCells();
    if (ready.length) return `${ready.length} hopper${ready.length === 1 ? ' is' : 's are'} ready: tap the coin above a module to collect. Shift-click collects every bank nearby.`;
    if (MetaAdapter.achievementBadge()) return 'An achievement is ready to claim in Missions (J).';
    const plt = MetaAdapter.plot();
    if (plt && plt.clearing) { const cl = plt.clearing, left = cl.remainingMs != null ? cl.remainingMs : Math.max(0, (cl.endsAt || 0) - Date.now()); return `Ring ${cl.ring} is being cleared: ${Fmt.ms(left)} left. Skip it for ${cl.skipAM != null ? cl.skipAM : Math.max(1, Math.ceil(left / 480000))} AM in the Station panel.`; }
    if (s.recentAway > 1.5) return 'Ships are diverting. Build another Docking Bay.';
    if (T.flare) return 'Solar flare: solar arrays are dark. Reactors are immune.';
    if (s.stats && s.stats.shipsServed === 0) {
      const sh = s.ships.find(x => x.state === 'approach' && x.dock);
      if (sh) { const co = (COMPANIES || []).find(c => c.id === sh.company), pl2 = co ? PLANETS[co.home] : null; return `${SHIP_CLASSES[sh.cls].name} from ${pl2 ? pl2.name : 'afar'} on approach. It will dock, trade and refuel.`; }
    }
    if (s.stats && s.stats.shipsServed < 5 && s.ships.some(x => x.state === 'queue')) return 'A ship is holding in orbit. Build another Docking Bay.';
    if (this.upgradable()) return `An upgrade is ready: ${this.phone ? 'tap' : 'click'} a module whose shield pulses, then Upgrade.`;   // UX-1219 (the Build badge)
    const bld = MetaAdapter.buildingCells();
    if (bld.length) { const b = bld.sort((a, c) => a.remainingMs - c.remainingMs)[0]; return `${MODULES[b.id] ? MODULES[b.id].name : 'A module'} comes online in ${Fmt.ms(b.remainingMs)}. Hoppers keep filling while you wait.`; }
    return 'Pick a module in Build (B), then click a bracketed cell. Click a module to inspect it.';
  },

  // ---------------------------------------------------------- panels (0.4)
  openPanel(id) {
    if (id == null) return this.closePanel();
    if (!Panels[id] || (id === 'store' && StoreAdapter.off())) return;
    const host = $('#panel'), wrap = $('#panel-host');
    if (!host) return;
    if (this.panel === id) { if (this._inst) this._inst.update(); this.setPeek(false); return; }
    if (this._inst) { this._inst.destroy(); this._inst = null; }
    this.setPeek(false);
    /*qa:L8open*/ // someone who opened the panel from the keyboard gets their place back when it closes (closePanel)
    if (!this.panel) { const a = document.activeElement; this._panelFrom = a && a !== document.body && !host.contains(a) && typeof Hands !== 'undefined' && Hands.keys ? a : null; }
    this.panel = id;
    host.dataset.panel = id;
    document.body.setAttribute('data-panel', id);
    for (const b of $$('.rail-btn[data-panel]')) { const on = b.dataset.panel === id; b.classList.toggle('active', on); b.setAttribute('aria-pressed', String(on)); if (on) b.classList.remove('pulse'); }
    this.syncDock();
    wrap.hidden = false;
    host.classList.remove('open', 'closing'); void host.offsetWidth; host.classList.add('open');
    this._inst = Panels[id](host, this.ctx);
    Sound.open();
    this.placeAvoid();
    const first = host.querySelector('.panel-body');
    if (first && !first.contains(document.activeElement) && document.activeElement && document.activeElement.closest && document.activeElement.closest('#rail')) first.focus({ preventScroll: true });
  },
  closePanel() {
    const host = $('#panel'), wrap = $('#panel-host');
    if (!this.panel) return;
    const wasPanel = this.panel;   /*qa:L8id*/
    if (this._inst) { this._inst.destroy(); this._inst = null; }
    this.setPeek(false);
    this.panel = null;
    document.body.removeAttribute('data-panel');
    for (const b of $$('.rail-btn')) { b.classList.remove('active'); b.setAttribute('aria-pressed', 'false'); }
    if (host) { host.classList.remove('open'); host.classList.add('closing'); setTimeout(() => { if (!this.panel) { host.classList.remove('closing'); wrap.hidden = true; host.innerHTML = ''; host.removeAttribute('data-panel'); } }, Motion.reduced() ? 0 : 180); }
    Sound.close();
    EngineAdapter.avoid(null);
    /*qa:L8close*/ /*qa:L8back*/ const from = this._panelFrom; this._panelFrom = null;
    if (typeof Hands !== 'undefined' && Hands.keys && (!document.activeElement || document.activeElement === document.body || (host && host.contains(document.activeElement)))) {
      // back to where the panel was opened from; failing that its button on the rail, so the next Tab does not start from the top of the page
      const ok = n => n && document.contains(n) && n.offsetParent !== null && !n.disabled;
      const to = ok(from) ? from : [$(`.rail-btn[data-panel="${wasPanel}"]`), $('#rail .rail-btn'), $('#sb-menu')].find(ok);
      if (to) to.focus({ preventScroll: true });
    }
  },
  // the camera keeps the station clear of the panel (2.4 / 3.2); a phone sheet covers the world instead of sharing it
  placeAvoid() {
    const host = $('#panel');
    if (!this.panel || !host || this.phone) { EngineAdapter.avoid(null); return; }
    const r = host.getBoundingClientRect();
    EngineAdapter.avoid({ x: r.left, y: r.top, w: r.width, h: r.height });
  },

  // ---------------------------------------------------------- selection and placing (0.4)
  select(r, c) {
    const s = S(); if (!s || !s.grid[r] || !s.grid[r][c]) return;
    EngineAdapter.setPlacing(null); document.body.removeAttribute('data-placing');
    EngineAdapter.setSelected({ r, c });
    EngineAdapter.fx('pulse', r, c, 'ivory');
    if (this.panel !== 'station') this.openPanel('station'); else this.setPeek(false);
    this.refresh();
  },
  deselect() { if (EngineAdapter.selected()) { EngineAdapter.setSelected(null); this.refresh(); } },
  // UX-1219: a gentle word before a purchase that would leave the station with nothing coming in: no income a day, and what
  // is left (with every bank emptied) buys no module at all. At most once in ten minutes; never during the tour.
  strands(id) {
    const s = S(); if (!s || !MODULES[id] || this.touring() || !has(Sim, 'costOf')) return null;
    const after = s.credits - Sim.costOf(id), y = s.income ? s.income.yesterday : 0;
    if (after < 0 || y > 0) return null;
    const open = MODULE_ORDER.filter(x => x !== 'hub' && MODULES[x] && Sim.tierUnlocked(MODULES[x].tier)).map(x => Sim.costOf(x));
    if (!open.length || after + MetaAdapter.bankedTotal() >= Math.min(...open)) return null;
    return { after, y };
  },
  place(id, sure) {
    if (id && !MODULES[id]) return;
    if (id && !sure) {
      const w = this.strands(id);
      if (w && Date.now() - (this._strandAt || 0) > 600e3) {
        this._strandAt = Date.now();
        this.confirm('Money will run low', `This leaves <b>${Fmt.n(w.after)} credits</b>, and the station ${w.y < 0 ? `loses <b>${Fmt.n(-w.y)}</b>` : 'earns nothing'} a day. What waits to be collected still grows, slowly. ${MODULES.dock ? `${Fmt.cap(Fmt.aOrAn(MODULES.dock.name))} or homes bring` : 'Homes bring'} money in every day.`,
          () => this.place(id, true), { yes: 'Build anyway', no: 'Not now', tag: 'Credits' });
        return;
      }
    }
    EngineAdapter.setPlacing(id || null);
    if (id) {
      EngineAdapter.setSelected(null); document.body.setAttribute('data-placing', id);
      const s = S(); if (s && s.credits < Sim.costOf(id)) this.toast(`Need ${Fmt.n(Sim.costOf(id) - s.credits)} more credits for ${Fmt.aOrAn(MODULES[id].name)}`, 'warn');
      this.setPeek(true);   // A4: the sheet drops to its handle so the bracketed cells can be tapped
    }
    else document.body.removeAttribute('data-placing');
    this.refresh();
  },

  // ---------------------------------------------------------- A4 phone: layout query, sheet peek and drag, More, the menu
  onPhoneChange() {
    const on = this.phone;
    document.body.toggleAttribute('data-phone', on);
    if (!on) this.setPeek(false);
    this.syncDock();
    this.placeAvoid();
    if (S()) this.refreshBadges();
  },
  // a peeking sheet shows only its handle and head above the dock so the world underneath can be tapped
  setPeek(on) {
    on = !!on && this.phone && !!this.panel;
    if (this._peek === on) return;
    this._peek = on;
    const host = $('#panel-host'); if (host) host.toggleAttribute('data-peek', on);
    document.body.toggleAttribute('data-peek', on);
    if (on) requestAnimationFrame(() => this.frameWorldBand());
  },
  // A4: with the sheet peeking (placing), glide the camera so the station sits in the free band of world between the
  // status bar (and condition strip) and the placing strip / peek; in landscape that band is only ~180 px tall
  frameWorldBand() {
    const cam = EngineAdapter.camera(), s = S();
    if (!this.phone || !this._peek || !cam || !s || !has(Sim, 'cells')) return;
    const sb = $('#statusbar'), cond = $('#condition'), strip = $('#contextbar'), host = $('#world');
    const hr = host ? host.getBoundingClientRect() : { left: 0, top: 0 };
    let top = sb ? sb.getBoundingClientRect().bottom : 0;
    if (cond && document.body.hasAttribute('data-condition')) top = Math.max(top, cond.getBoundingClientRect().bottom);
    let bottom = innerHeight - (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--dock-h')) || 58) - (parseFloat(getComputedStyle($('#panel-host') || document.body).getPropertyValue('--peek-h')) || 74);
    if (strip && getComputedStyle(strip).display !== 'none') bottom = Math.min(bottom, strip.getBoundingClientRect().top);
    if (bottom - top < 60) return;
    let y0 = Infinity, y1 = -Infinity;
    for (const { r, c } of Sim.cells()) { const p = EngineAdapter.cellToScreen(r, c); if (p) { y0 = Math.min(y0, hr.top + p.y); y1 = Math.max(y1, hr.top + p.y); } }
    if (!Number.isFinite(y0)) return;
    const dy = (y0 + y1) / 2 - (top + bottom) / 2;          // screen px the station centre sits below the band's centre
    if (Math.abs(dy) < 12) return;
    const z = cam.zoom || 1, from = cam.y, to = from + dy / z, ms = Motion.reduced() ? 0 : 320, t0 = performance.now();
    cancelAnimationFrame(this._bandRaf);
    const step = now => {
      const k = ms ? Math.min(1, (now - t0) / ms) : 1, e = 1 - Math.pow(1 - k, 3);
      cam.y = from + (to - from) * e;
      if (k < 1 && this._peek) this._bandRaf = requestAnimationFrame(step);
    };
    this._bandRaf = requestAnimationFrame(step);
  },
  syncDock() {
    const more = $('.rail-btn[data-more]'); if (!more) return;
    const on = !!this.panel && MORE_PANELS.includes(this.panel);
    more.classList.toggle('active', on); more.setAttribute('aria-pressed', String(on));
  },
  // drag the sheet by its head: down from full peeks it, down from peek closes it, up lifts it; a tap on a peeking head lifts it
  bindSheetDrag() {
    const host = $('#panel-host'), panel = $('#panel'); if (!host || !panel) return;
    let drag = null;
    const peekH = () => { const v = parseFloat(getComputedStyle(host).getPropertyValue('--peek-h')); return Number.isFinite(v) ? v : 74; };
    panel.addEventListener('pointerdown', e => {
      if (!this.phone || !this.panel || (e.pointerType === 'mouse' && e.button !== 0)) return;
      if (!e.target.closest('.panel-head') || e.target.closest('button, a, input, select, textarea')) return;
      const H = host.getBoundingClientRect().height;
      drag = { id: e.pointerId, y0: e.clientY, base: this._peek ? H - peekH() : 0, H, moved: false, lastY: e.clientY, lastT: performance.now(), v: 0 };
      try { panel.setPointerCapture(e.pointerId); } catch (err) { /* capture unsupported */ }
    });
    panel.addEventListener('pointermove', e => {
      if (!drag || e.pointerId !== drag.id) return;
      const dy = e.clientY - drag.y0, now = performance.now();
      if (!drag.moved && Math.abs(dy) > 4) { drag.moved = true; host.classList.add('dragging'); }
      const dt = Math.max(1, now - drag.lastT); drag.v = (e.clientY - drag.lastY) / dt; drag.lastY = e.clientY; drag.lastT = now;
      if (drag.moved) host.style.transform = `translateY(${Math.max(0, Math.min(drag.H, drag.base + dy))}px)`;
    });
    const end = e => {
      if (!drag || e.pointerId !== drag.id) return;
      const d = drag; drag = null;
      host.classList.remove('dragging'); host.style.transform = '';
      if (!d.moved) { if (this._peek) this.setPeek(false); return; }
      const dy = e.clientY - d.y0, fling = Math.abs(d.v) > 0.6;
      if (this._peek) { if ((fling && d.v > 0) || dy > 28) this.closePanel(); else if ((fling && d.v < 0) || dy < -40) this.setPeek(false); }
      else if ((fling && d.v > 0) || dy > 110) this.setPeek(true);
    };
    panel.addEventListener('pointerup', end);
    panel.addEventListener('pointercancel', end);
  },
  // the dock's More button: the panels without a dock button, as a sheet of rows
  openMore() {
    // Colonies v3: once colonies open, a row of their own at the top that opens straight to the map   /*col:more*/
    const ce = typeof ColonyPanel !== 'undefined' && ColonyPanel.entry ? ColonyPanel.entry() : null;
    const colRow = ce ? `<button type="button" class="more-row" data-colonies="1" style="--hue:var(--ice)"><span class="more-ic">${icon('planet', 22)}</span><span class="more-lbl">${esc(ce.label)}</span>${ce.n ? `<span class="rail-badge ice${ce.n === true ? ' dot' : ''}">${ce.n === true ? '' : ce.n}</span>` : ''}<span class="more-chev">${icon('chevron-right', 16)}</span></button>` : '';
    const panelRow = p => {
      const b = this.badgeFor(p.id), badge = b.n ? `<span class="rail-badge ${b.cls}${b.n === true ? ' dot' : ''}">${b.n === true ? '' : b.n}</span>` : '';
      return `<button type="button" class="more-row${this.panel === p.id ? ' active' : ''}" data-go="${p.id}" style="--hue:var(--${p.hue})"><span class="more-ic">${icon(p.icon, 22)}</span><span class="more-lbl">${esc(p.label)}</span>${badge}<span class="more-chev">${icon('chevron-right', 16)}</span></button>`;
    };
    // 1221 review: the three late systems together at the top: Colonies, the Resort (once open), then League (once leagues
    // are on; its row in the status-bar menu stays too), with a dot until the league sheet is first opened   /*lg:more*/
    const lgOn = typeof Leagues !== 'undefined' && Leagues.visible && Leagues.visible();
    const lgRow = lgOn ? `<button type="button" class="more-row" data-league="1" style="--hue:var(--amber)"><span class="more-ic">${icon('people', 22)}</span><span class="more-lbl">League</span>${Leagues.isNew && Leagues.isNew() ? '<span class="rail-badge amber dot"></span>' : ''}<span class="more-chev">${icon('chevron-right', 16)}</span></button>` : '';
    const more = PANEL_DEFS.filter(p => MORE_PANELS.includes(p.id));
    const isOpen = p => !(typeof p.locked === 'function' && p.locked());   // a panel the unlock ladder holds back (ladder.js) has no row yet
    const rows = colRow + more.filter(p => p.id === 'resort' && isOpen(p)).map(panelRow).join('') + lgRow + more.filter(p => p.id !== 'resort' && isOpen(p)).map(panelRow).join('');
    Overlays.sheet({ id: 'more', hue: 'amber', html: `<div class="sheet-kicker">Bridge</div><h2 class="sheet-title">More</h2><div class="more-grid">${rows}</div>`, actions: [] });
    const grid = $('#sheet .more-grid');
    if (grid) grid.addEventListener('click', e => { if (e.target.closest('[data-colonies]')) { Overlays.closeSheet(); if (typeof ColonyPanel !== 'undefined') ColonyPanel.show(); return; } if (e.target.closest('[data-league]')) { Overlays.closeSheet(); if (typeof Leagues !== 'undefined') Leagues.open(this); return; } const b = e.target.closest('[data-go]'); if (!b) return; Overlays.closeSheet(); this.openPanel(b.dataset.go); });
  },
  // the status-bar menu: station and sector, the readouts the compact bar hides, daily reward, pause, cloud save, the manual, Next up
  openMenu() {
    const s = S(); if (!s) return;
    const rk = MetaAdapter.rank(), daily = MetaAdapter.daily(), cloud = $('#btn-cloud');
    const sectorName = MetaAdapter.sectorDef(s.sector || 'home').name || 'Home';
    const row = (go, ic, label, meta) => `<button type="button" class="menu-row" data-go="${esc(go)}"><span class="menu-ic">${icon(ic, 18)}</span><span class="menu-lbl">${label}</span>${meta ? `<span class="menu-meta">${meta}</span>` : ''}<span class="menu-chev">${icon('chevron-right', 14)}</span></button>`;
    let h = `<div class="menu-wrap"><div class="sheet-kicker">${esc(sectorName)} ${MID2} ${Fmt.day(s.day)}</div><h2 class="sheet-title">${esc(s.name)}</h2>` +
      `<p class="sheet-lead">${esc(regOf(s.name))} ${MID2} L${s.level} ${esc(TIER_NAMES[s.level] || 'Galactic Hub')} ${MID2} Rank ${rk.level} ${esc(rk.title || '')}</p>`;
    h += `<div class="menu-ro">` +
      `<div class="tile" data-why="What is needed, and what you make. When the first is higher, everything runs slower: build more of what makes it"><span class="tile-lbl">Power</span><span class="tile-val num" data-m="power"></span></div>` +
      `<div class="tile" data-why="People living here, and room in the homes. Build homes and they move in by themselves"><span class="tile-lbl">Residents</span><span class="tile-val num c-sage" data-m="people"></span></div>` +
      `<div class="tile" data-why="What visitors think of the place, out of 5. The line further down this list shows what moves it"><span class="tile-lbl">Reputation</span><span class="tile-val num c-amber" data-m="rep"></span></div>` +
      `<div class="tile" data-why="Rent and visitors less upkeep, for one day. What you collect by hand comes on top"><span class="tile-lbl">Income</span><span class="tile-val num" data-m="income"></span></div></div>`;
    // UX-1219: a reading that is wrong says why in one line, and Fix mends it; the same rows (and wording) as the town panel
    if (typeof Panels !== 'undefined' && Panels._townCauses && Panels._causesHtml) h += Panels._causesHtml(Panels._townCauses(s));
    h += `<div class="menu-rows">`;
    h += row('daily', 'calendar', 'Daily reward', daily ? (daily.claimable ? '<span class="chip amber" data-shape="up">Ready</span>' : 'Claimed today') : '');
    if (typeof LiveOpsPanel !== 'undefined') h += LiveOpsPanel.menuRow(row);   /*lo:menu*/
    if (typeof Leagues !== 'undefined' && Leagues.visible()) h += row('league', 'people', 'League', Leagues.menuMeta());   /*lg:menu*/ // leagues of towns (leagues.js): only once the service says they are on
    h += row('pause', s.speed ? 'pause' : 'play', s.speed ? 'Pause the station' : 'Resume the station', s.speed ? '' : '<span class="chip warn" data-shape="sq">Paused</span>');
    if (cloud && !cloud.hidden) { const CLOUD_WORD = { 'signed-out': this.signInRequired() ? 'Sign in' : `Sign up +${this.ACCOUNT_BONUS}`, synced: 'Saved to your account', dirty: 'Pending', syncing: 'Syncing', offline: 'Offline', error: 'Error' }; h += row('cloud', 'cloud', 'Cloud save', esc(CLOUD_WORD[cloud.dataset.state] || '')); }
    if (has(Sim, 'recruitInfo')) { const r = Sim.recruitInfo(); if (r && r.why !== 'nobody') h += row('recruit', 'people', esc(this.recruitLabels().short), r.ok ? `<span class="chip good" data-shape="up">Ready</span>` : r.why === 'cooldown' ? `${Fmt.n(Math.ceil(r.wait))} d` : r.why === 'full' ? 'Homes full' : ''); }
    h += row('rep', 'rep', 'Reputation', `${(Number(s.rep) || 0).toFixed(1)} / 5`);
    h += row('panel:map', 'map', 'Galaxy map', esc(sectorName));
    // The manual describes signing in and the Store, and the App Store app has neither yet (store.js shell 'ios'): no way to it there.
    if (!(typeof Store !== 'undefined' && Store && Store.shell === 'ios')) h += `<a class="menu-row" href="../manual/" target="_blank" rel="noopener"><span class="menu-ic">${icon('registry', 18)}</span><span class="menu-lbl">Manual</span><span class="menu-chev">${icon('chevron-right', 14)}</span></a>`;
    if (HUB_URL) h += `<a class="menu-row menu-hub" href="${esc(hubHref())}"><span class="menu-ic">${hubMark(18)}</span><span class="menu-lbl">All games</span><span class="menu-meta">Build the Ages</span><span class="menu-chev">${icon('chevron-right', 14)}</span></a>`;
    h += `</div>`;
    const nu = $('#nextup .nu-rows');
    if (nu && nu.children.length) h += `<div class="shelf" style="--hue:var(--ice)"><span class="shelf-label">Next up</span></div><div class="nu-rows menu-nu">${nu.innerHTML}</div>`;
    h += `</div>`;
    Overlays.sheet({ id: 'menu', hue: 'amber', html: h, actions: [] });
    this.refreshMenu();
    const wrap = $('#sheet .menu-wrap');
    if (wrap) wrap.addEventListener('click', e => {
      const fx = e.target.closest('[data-act="fix"]');
      if (fx) { Overlays.closeSheet(); Panels._causeGo(fx.dataset.fix, this.ctx); return; }
      const r = e.target.closest('[data-go]'); if (!r) return;
      const go = r.dataset.go;
      Overlays.closeSheet();
      if (go === 'pause') this.togglePause(); else if (go === 'cloud') this.openAccountSettings(); else if (go === 'league' && typeof Leagues !== 'undefined') Leagues.open(this); else this.nextUpGo(go);
    });
  },
  // the menu's readouts and countdowns follow the status bar while it is open (called from tick)
  refreshMenu() {
    const wrap = $('#sheet.open .menu-wrap'); if (!wrap) return;
    const s = S(); if (!s) return;
    const T = Sim.totals(), y = s.income ? s.income.yesterday : 0, over = T.used > T.produced;
    const set = (key, html, cls) => { const el = wrap.querySelector(`[data-m="${key}"]`); if (!el) return; if (el._h !== html) { el._h = html; el.innerHTML = html; } if (cls && el.className !== cls) el.className = cls; };
    set('power', `${over ? GLYPH.down + ' ' : T.flare ? GLYPH.sq + ' ' : ''}${Fmt.n(T.used)} <small>/ ${Fmt.n(T.produced)}</small>`, `tile-val num ${over ? 'c-bad' : T.flare ? 'c-warn' : 'c-ice'}`);
    set('people', `${Fmt.n(s.residents)} <small>/ ${Fmt.n(T.homes)} homes</small>`);
    set('rep', `${(Number(s.rep) || 0).toFixed(1)} <small>/ 5</small>`);
    set('income', `${Fmt.signed(y)} <small>/ day</small>`, `tile-val num ${y >= 0 ? 'c-good' : 'c-bad'}`);
    const now = Date.now();
    for (const el of wrap.querySelectorAll('.nu-time[data-until]')) { const left = +el.dataset.until - now; const s2 = left <= 500 ? 'now' : Fmt.ms(left); if (el.textContent !== s2) el.textContent = s2; }
  },
  onCellClick(d) {
    const s = S(); if (!s || !d) return;
    if (typeof BattlePanel !== 'undefined' && BattlePanel.cellClick(d)) return;   /*bt:click*/ // placing or picking a defence piece
    const pl = EngineAdapter.placing();
    if (pl) {
      const chk = has(Sim, 'canPlace') ? Sim.canPlace(pl, d.r, d.c) : { ok: true };
      if (!chk.ok) { this.toast(this.reasonSentence(chk.why, pl), 'warn'); Sound.error(); return; }
      if (Sim.place(pl, d.r, d.c)) { Sound.click(); if (s.credits < Sim.costOf(pl)) this.place(null); else this.refresh(); }
      return;
    }
    if (d.occupied || (s.grid[d.r] && s.grid[d.r][d.c])) this.select(d.r, d.c); else this.deselect();
  },
  onShipClick(ship) { this._focusShip = { id: ship.id, until: performance.now() + 4000 }; if (this.panel !== 'fleet') this.openPanel('fleet'); else if (this._inst) this._inst.update(); },
  focusedShip() { return performance.now() < this._focusShip.until ? this._focusShip.id : null; },
  focusShip(id) {
    const s = S(); const sh = s && s.ships.find(x => x.id === id); if (!sh) return;
    this._focusShip = { id, until: performance.now() + 4000 };
    const r = Math.max(0, Math.round(sh.y - 0.5)), c = Math.max(0, Math.round(sh.x - 0.5));
    EngineAdapter.focusCell(r, c, { zoom: 1.4, ms: 600 });
    if (this._inst) this._inst.update();
  },
  focusCell(r, c) { EngineAdapter.focusCell(r, c, { zoom: 1.6, ms: 600 }); EngineAdapter.fx('pulse', r, c, 'ivory'); },

  // ---------------------------------------------------------- hover tooltips (6.7 → anchored with cellToScreen)
  _hoverTip: null,
  onCellHover(d) {
    const s = S();
    if (!d || !s || EngineAdapter.placing() || !s.grid[d.r] || !s.grid[d.r][d.c]) { this._hoverTip = null; Overlays.hideTooltip(); return; }
    this._hoverTip = d;
    const m = s.grid[d.r][d.c], def = MODULES[m.id], p = EngineAdapter.cellToScreen(d.r, d.c);
    const hp = MetaAdapter.hopper(d.r, d.c), bd = MetaAdapter.build(d.r, d.c);
    let foot = `Grid ${Fmt.grid(d.r, d.c)} ${MID2} PWR ${def.power > 0 ? '+' : GLYPH.minus}${Math.abs(def.power)}`;
    if (def.docks && m.id !== 'hub') foot += Sim.dockUsable(d.r, d.c) ? ` ${MID2} Berth clear` : ` ${MID2} <span class="bad">${GLYPH.down} Berth blocked</span>`;
    /*lv:tip*/ const tipLvl = bd && bd.building && !bd.upgrade ? 0 : ((MetaAdapter.upgrade(d.r, d.c) || {}).lvl || 1);
    let body = `<div class="tt-title">${esc(def.name)}${tipLvl ? lvlTicks(tipLvl) : ''}</div><p class="tt-body">${esc(def.desc)}</p>`;
    if (bd && bd.building) body += `<p class="tt-body ice">${GLYPH.sq} Under construction ${MID2} ${Fmt.ms(bd.remainingMs)}</p>`;
    else if (hp) body += `<p class="tt-body ${hp.ready ? 'good' : ''}">${hp.ready ? GLYPH.up : GLYPH.sq} Banked ${Fmt.n(Math.floor(hp.bank))} / ${Fmt.n(hp.cap)} ${MID2} +${Fmt.n(hp.rate)}/min</p>`;
    body += `<div class="tt-foot">${foot}</div>`;
    const host = $('#world'), hr = host ? host.getBoundingClientRect() : { left: 0, top: 0 };
    const x = p ? hr.left + p.x : (d.x || 0), y = p ? hr.top + p.y : (d.y || 0);
    Overlays.tooltipAt(x + 10, y + 10, body, famHue(m.id), `cell:${d.r},${d.c}`);
  },
  onShipHover(d) {
    if (!d || !d.ship) { if (this._hoverTip && this._hoverTip.ship) { this._hoverTip = null; Overlays.hideTooltip(); } return; }
    const sh = d.ship, co = coDef(sh.company), cls = SHIP_CLASSES[sh.cls];
    const held = Object.values(sh.cargo || {}).reduce((a, q) => a + Math.max(0, q), 0);
    const state = sh.state === 'docked' ? `Docked ${MID2} leaves in ${Math.max(0, sh.dockedUntil - Sim.now()).toFixed(1)} d` : sh.state === 'queue' ? `${GLYPH.sq} Holding ${Math.max(0, Sim.now() - sh.waitStart).toFixed(1)} d for a berth` : sh.state === 'approach' ? 'On approach' : 'Departing';
    const goodIc = g => `<span style="color:${kindHue(GOODS[g].kind)}" title="${esc(GOODS[g].name)}">${icon(g, 14)}</span>`;
    const hold = Object.entries(sh.cargo || {}).filter(([, q]) => q > 0);
    let h = `<div class="tt-title">${esc(co ? co.name : sh.company)}</div><p class="tt-body">${cls.name} ${MID2} ${esc(sh.captain)} ${MID2} crew ${sh.crew}</p><p class="tt-body${sh.state === 'queue' ? ' warn' : ''}">${state}</p>`;
    if (hold.length) h += `<div class="tt-row"><span class="lbl">Hold</span>${hold.map(([g, q]) => goodIc(g) + `<span class="num">${q}</span>`).join('')}</div>`;
    if (sh.wants && sh.wants.length) h += `<div class="tt-row"><span class="lbl">Wants</span>${sh.wants.map(goodIc).join('')}</div>`;
    h += `<div class="tt-foot">${esc(cls.name)} ${MID2} Hold ${held}/${cls.cargo}</div>`;
    this._hoverTip = { ship: true };
    Overlays.tooltipAt(d.x || 0, d.y || 0, h, coHue(sh.company), 'ship:' + sh.id);
  },

  // ---------------------------------------------------------- speed (0.4)
  // A1.1: the game runs at one speed; 0 pauses, anything else is 1
  setSpeed(sp) {
    const s = S(); if (!s) return;
    sp = sp > 0 ? 1 : 0;
    s.speed = sp;
    for (const b of $$('#speed button')) { const on = +b.dataset.speed === sp; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }
    EngineAdapter.setPaused(sp === 0);
    document.body.toggleAttribute('data-paused', sp === 0);
  },
  togglePause() { const s = S(); if (s) this.setSpeed(s.speed ? 0 : 1); },

  // ---------------------------------------------------------- keyboard (5.1)
  /*qa:M5up*/ onKeyUp(e) { if (e.code === 'Space' && this._eatSpace) { this._eatSpace = false; e.preventDefault(); } },
  onKey(e) {
    if (document.body.getAttribute('data-screen') === 'title') return;
    const tag = e.target && e.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (e.target && e.target.isContentEditable)) { if (e.key === 'Escape') e.target.blur(); return; }
    if (Overlays.anyOpen()) { if (e.key === 'Escape') Overlays.escModal(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey || !S()) return;
    const k = e.key.toLowerCase();
    if (e.key === 'Escape') { if (EngineAdapter.placing()) this.place(null); else if (EngineAdapter.selected()) this.deselect(); else if (this.panel) this.closePanel(); }
    else if (e.code === 'Space') { /*qa:M5*/ /*qa:M5b*/ // Space is the pause key, except for someone moving through the controls with Tab: there it presses the
      // control it is on, and only that. After a mouse click the focus is still on the button clicked: Space pauses, and
      // the key's release must not press that button a second time (onKeyUp).
      const ctl = e.target && e.target.closest ? e.target.closest('button, a[href], summary, [role="button"], [role="tab"], [role="switch"]') : null;
      if (ctl && typeof Hands !== 'undefined' && Hands.keys) return;
      if (ctl) this._eatSpace = true;
      e.preventDefault(); this.togglePause(); }
    else if (e.key === '1') this.setSpeed(1);
    else if (e.key === '?') Overlays.keys();
    else if (k === 'q') { const b = $('#collect-fab'); if (b && !b.hidden) this.collectAll(b); }   // Q: every game's panels leave it free
    else if (KEY_PANEL[k]) this.openPanel(this.panel === KEY_PANEL[k] ? null : KEY_PANEL[k]);
  },

  // ---------------------------------------------------------- transmissions (6.8)
  showEvent() {
    const s = S(), ev = s && s.pending; if (!ev) return;
    const alert = ev.id === 'pirates' || ev.id === 'outbreak';
    const srcCo = ev.id === 'contract' && ev.data && ev.data.company ? coDef(ev.data.company) : null;
    const after = () => { if (alert) this.raiseAlert(ev.id); this.refresh(); };
    const actions = ev.choice
      ? [{ label: ev.yes, primary: true, fn: () => { Sim.resolveEvent(true); after(); } }, { label: ev.no, ghost: true, fn: () => { Sim.resolveEvent(false); after(); } }]
      : [{ label: 'Acknowledge', primary: true, fn: () => { Sim.resolveEvent(true); after(); } }];
    if (alert) Sound.alert();
    // news with nothing to decide takes effect at once and passes as a notice, instead of a box the player must dismiss
    if (!ev.choice) {
      Sim.resolveEvent(true); after();
      this.toast(`${ev.title}: ${ev.text}`, alert ? 'bad' : 'gold', { icon: alert ? 'warn' : 'bell', chip: srcCo ? srcCo.name : 'News', ms: 7000, ambient: true });
      return;
    }
    Overlays.modal({ kind: alert ? 'alert' : 'event', tag: `Transmission ${MID2} ${Fmt.day(s.day)} ${MID2} ${srcCo ? srcCo.name : 'Sector comms'}`, title: ev.title, html: esc(ev.text), actions, dismissible: false });
  },
  modalOpen() { return Overlays.anyOpen(); },
  escModal() { Overlays.escModal(); },
  confirm(title, html, fn, o) { return Overlays.confirm(title, html, fn, o); },
  // UX-1219, calm notices: one nobody needs to act on (o.ambient: a registry find, an achievement, an upgrade finished, news)
  // waits while the tour runs, and in the first ten minutes of a new save comes at most once a minute. The rest queue (the
  // latest words per chip) and come one at a time; one older than five minutes is dropped. Missions, the daily reward,
  // errors and whatever a tap caused are never held.
  CALM: { ms: 10 * 60e3, gap: 60e3, stale: 5 * 60e3 },
  _calmLast: 0, _calmQ: [], _calmT: 0,
  touring() { return typeof Tutorial !== 'undefined' && !!Tutorial && !!Tutorial.active; },
  calmNow() { const p = MetaAdapter.profile(); return !!p && Date.now() - (p.createdAt || 0) < this.CALM.ms; },
  _calmHold(msg, kind, o) {
    const now = Date.now();
    if (!this.touring() && !this._calmQ.length && (!this.calmNow() || now - this._calmLast >= this.CALM.gap)) { this._calmLast = now; return false; }
    const chip = o.chip || '';
    this._calmQ = this._calmQ.filter(q => !chip || q.chip !== chip);
    this._calmQ.push({ msg, kind, o, chip, at: now });
    this._calmKick();
    return true;
  },
  _calmKick() {
    clearTimeout(this._calmT); this._calmT = 0;
    if (!this._calmQ.length) return;
    const wait = this.touring() ? 3000 : this.calmNow() ? Math.max(800, this._calmLast + this.CALM.gap - Date.now()) : 800;
    this._calmT = setTimeout(() => {
      this._calmT = 0;
      this._calmQ = this._calmQ.filter(q => Date.now() - q.at < this.CALM.stale);
      if (this.touring()) { this._calmKick(); return; }
      const q = this._calmQ.shift();
      if (q) { this._calmLast = Date.now(); Overlays.toast(q.msg, q.kind, q.o); }
      this._calmKick();
    }, wait);
  },
  toast(msg, kind, o) {
    o = o || {};
    if (o.ambient && this._calmHold(msg, kind, o)) return null;
    // A6.3 trade notices: when a good is named and nothing else claims the icon, its render rides on the toast
    if (!o.img && !o.icon && typeof GOODS !== 'undefined' && typeof GOOD_IDS !== 'undefined' && typeof msg === 'string' && /sold|bought|paid|cargo|crate|broker|lost|delivered/i.test(msg)) {
      const low = msg.toLowerCase();
      for (const g of GOOD_IDS) { const nm = GOODS[g] && GOODS[g].name; if (nm && low.includes(nm.toLowerCase())) { o.img = Art.url('goods', g, 40); break; } }
    }
    // OFFERS.md 7: short of the premium currency for something the player tapped: the toast offers the Store, and once a
    // visit the offer notice names an offer that brings some (OfferPop.short keeps its rules)
    if (!o.action && typeof msg === 'string' && msg.indexOf('Not enough') === 0 && msg.includes('Antimatter') && StoreAdapter.offersOn() && !StoreAdapter.off()) {
      o.action = { label: 'Get Antimatter', fn: () => { this.openPanel('store'); try { OfferPop.point('am-tiles'); } catch (e) { /* no offers file */ } } };
      setTimeout(() => { try { if (typeof OfferPop !== 'undefined') OfferPop.short(); } catch (e) { /* no offers file */ } }, 1200);
    }
    return Overlays.toast(msg, kind, o);
  },
  anchor(name) { return $(name === 'credits' ? '#ro-credits .ro-val' : name === 'am' ? '#v-am' : name === 'rank' ? '#ro-rank' : '#ro-credits'); },
  // a glyph landed on an anchor: 1.0 → 1.08 → 1.0 over 260ms, later hits a short pulse (2.6)
  anchorHit(name) {
    const chip = $(name === 'am' ? '#ro-am' : name === 'rank' ? '#ro-rank' : '#ro-credits'); if (!chip) return;
    const first = !chip.classList.contains('hit');
    chip.classList.remove('hit', 'hit2'); void chip.offsetWidth; chip.classList.add(first ? 'hit' : 'hit2');
    clearTimeout(chip._hitT); chip._hitT = setTimeout(() => chip.classList.remove('hit', 'hit2'), first ? 260 : 120);
    if (name === 'am') Counter.lit($('#v-am'), 'up'); else if (name === 'credits') Counter.lit($('#v-credits'), 'up');
  },

  // ---------------------------------------------------------- celebrations (2.6)
  celebrate(kind, data = {}) {
    const d = Object.assign({}, data);
    const fxLevel = () => EngineAdapter.fx('levelUp');
    let spec;
    switch (kind) {
      // A6.3: each band carries its picture (rank and tier badges, the sector card, the achievement badge, the pack's icons)
      case 'rank': { const lv = d.level || MetaAdapter.rank().level; spec = { kicker: 'Commander promoted', title: `Rank ${lv} ${MID2} ${d.title || MetaAdapter.rank().title}`, reward: d.reward || { am: 10 * (d.level || 1) }, hue: 'amber', fx: fxLevel, img: Art.url('badges', Art.rankId(lv), 96), imgAlt: `Rank ${lv} badge` }; break; }
      case 'level': spec = { kicker: 'Station threshold', title: `Level ${d.level} ${MID2} ${TIER_NAMES[d.level] || 'Galactic Hub'}`, sub: (typeof ResortPanel !== 'undefined' && ResortPanel.levelSub(d.level)) || 'New modules unlocked', /*rs:level*/ hue: 'amber', fx: fxLevel, img: Art.url('badges', Art.tierId(d.level), 96), imgAlt: `Level ${d.level} badge` }; break;
      case 'unlock': spec = { kicker: 'Route charted', title: `Sector unlocked ${MID2} ${MetaAdapter.sectorDef(d.id).name || d.id}`, hue: 'ice', fx: fxLevel, img: Art.url('sectors', d.id, 96), imgCls: 'round', imgAlt: MetaAdapter.sectorDef(d.id).name || '' }; break;
      case 'mission': spec = { kicker: 'Mission complete', title: d.title || 'Mission complete', reward: d.reward, hue: 'amber' }; break;
      case 'expedition': spec = { kicker: 'Expedition returned', title: MetaAdapter.sectorDef(d.sector).name || d.title || 'Debrief', reward: d.loot || d.reward, hue: 'ice', img: Art.url('sectors', d.sector, 96), imgCls: 'round', imgAlt: MetaAdapter.sectorDef(d.sector).name || '' }; break;
      case 'purchase': { const amG = (d.granted && d.granted.am) || (d.reward && d.reward.am); spec = { kicker: 'Added to your station', title: d.title || (d.granted && d.granted.am ? `+${Fmt.n(d.granted.am)} Antimatter` : d.name || 'Purchase complete'), reward: d.granted || d.reward, hue: 'am', img: amG ? Art.url('icons', 'antimatter', 96) : null, imgAlt: 'Antimatter' }; break; }
      case 'daily': spec = { kicker: `Day ${(d.dayIndex != null ? d.dayIndex + 1 : d.streak) || 1} of your streak`, title: 'Daily reward', reward: d.reward, hue: 'amber', img: Art.url('icons', d.reward && d.reward.am ? 'antimatter' : d.reward && d.reward.goods ? 'cargo' : 'credits', 96) }; break;
      case 'achievement': { const tier = tierName(d.tier); spec = { kicker: 'Achievement', title: d.title || 'Achievement', reward: Object.assign({}, d.am ? { am: d.am } : {}, tier ? { tier } : {}), hue: 'amber', img: Art.url('badges', Art.achId(tier || 'bronze'), 96), imgAlt: tier ? `${Fmt.cap(tier)} badge` : 'Badge' }; break; }
      case 'plot': spec = { kicker: 'Territory expanded', title: `Ring ${d.ring} cleared`, sub: d.cells ? `${Fmt.n(d.cells)} new cells to build on` : 'New cells to build on', hue: 'ice', fx: fxLevel }; break;
      default: spec = { kicker: d.kicker || '', title: d.title || kind, reward: d.reward, hue: d.hue || 'amber' };
    }
    if (d.kicker) spec.kicker = d.kicker; if (d.titleOverride) spec.title = d.titleOverride; if (d.sub) spec.sub = d.sub;
    Overlays.celebrate(kind, spec);
  },

  // ---------------------------------------------------------- A1.2 territory and A1.3 achievements
  // Engine 'plot-click' {r, c, ring} and the Territory block's Expand both land here
  plotConfirm(ring) {
    const p = MetaAdapter.plot(); if (!p) return;
    if (p.whole) { this.toast('Territory expansion needs the station link (Meta)', 'warn', { chip: 'Territory' }); return; }
    const cl = p.clearing;
    if (cl) {
      const left = cl.remainingMs != null ? cl.remainingMs : Math.max(0, (cl.endsAt || 0) - Date.now());
      const am = cl.skipAM != null ? cl.skipAM : Math.max(1, Math.ceil(left / 480000));
      Overlays.modal({ kind: 'confirm', icon: 'territory', tag: `Territory ${MID2} ring ${cl.ring} of ${Math.max(1, p.rings - 1)}`, title: `Clearing ring ${cl.ring}`,
        html: `Crews are clearing the next ring of cells. <b>${Fmt.ms(left)}</b> left.`,
        actions: [{ label: `Skip ${MID2} ${am} AM`, am: true, icon: 'skip', fn: () => this.skipPlot() }, { label: 'Close', ghost: true }] });
      return;
    }
    const nx = p.next;
    if (!nx) { this.toast('The whole sector is yours already', 'info', { chip: 'Territory', icon: 'territory' }); return; }
    const am = nx.skipAM != null ? nx.skipAM : Math.max(1, Math.ceil(nx.ms / 480000));
    const s = S(), short = s && s.credits < nx.cost ? nx.cost - s.credits : 0;
    const cannot = !!short || nx.affordable === false;
    Overlays.modal({ kind: 'confirm', icon: 'territory', tag: `Territory ${MID2} ring ${nx.ring} of ${Math.max(1, p.rings - 1)}`, title: `Clear ring ${nx.ring}`,
      html: `<div class="plot-spec"><span>${icon('territory', 14)}${Fmt.n(nx.cells)} cells</span><span>${icon('credits', 14)}${Fmt.n(nx.cost)} cr</span><span>${icon('clock', 14)}${Fmt.dur(nx.ms)}</span></div>` +
        `<p>Crews clear the debris and the plot grows by one ring. Hoppers and ships carry on meanwhile.</p>` +
        (ring && ring !== nx.ring ? `<p class="fine">Rings are cleared one at a time: ring ${nx.ring} comes first.</p>` : '') +
        (cannot ? `<p class="test-note">${GLYPH.sq} ${short ? `Need ${Fmt.n(short)} more credits.` : 'Not affordable yet.'}</p>` : ''),
      actions: [
        { label: 'Clear', primary: true, icon: 'territory', disabled: cannot, why: short ? `Need ${Fmt.n(short)} more credits` : 'Not affordable yet', fn: () => this.expandPlot(false) },
        { label: `Clear now ${MID2} ${am} AM`, am: true, icon: 'skip', fn: () => this.expandPlot(true) },
        { label: 'Cancel', ghost: true },
      ] });
  },
  expandPlot(now) {
    const res = MetaAdapter.expandPlot();
    const ok = res === true || (res && typeof res === 'object' && res.ok !== false && !res.why);
    if (!ok) { this.toast((res && res.why) || 'The ring could not be cleared', 'warn', { chip: 'Territory', icon: 'territory' }); Sound.error(); this.refresh(); return; }
    Sound.click();
    if (now) this.skipPlot();
    this.refresh();
  },
  skipPlot() {
    const res = MetaAdapter.skipPlot();
    const ok = res === true || (res && typeof res === 'object' && res.ok !== false && !res.why);
    if (!ok) { this.toast((res && res.why) || 'Not enough Antimatter to clear it now', 'bad', { chip: 'Territory', icon: 'territory' }); Sound.error(); }
    this.refresh();
  },
  // Sim 'plot' {state: 'start'|'done'|'skip', ring, bounds, cells?}
  onPlot(d) {
    if (!d) return;
    const p = MetaAdapter.plot();
    if (d.state === 'start') {
      const cl = p && p.clearing, left = cl ? (cl.remainingMs != null ? cl.remainingMs : Math.max(0, (cl.endsAt || 0) - Date.now())) : 0;
      this.toast(`Clearing ring ${d.ring}${left ? ` ${MID2} ready in ${Fmt.dur(left)}` : ''}`, 'info', { chip: 'Territory', icon: 'territory' });
    } else if ((d.state === 'done' || d.state === 'skip') && this._plotDoneRing !== d.ring) {
      this._plotDoneRing = d.ring;
      const cells = d.cells != null ? d.cells : (p && this._plotCells ? Math.max(0, p.cells - this._plotCells) : 0);
      Sound.built();   // UX-1219: the card below says it; no notice as well
      this.celebrate('plot', { ring: d.ring, cells });
    }
    if (p) this._plotCells = p.cells;
    this.refresh();
  },
  // Sim 'achievement' {id, tier, state: 'complete'|'claimed'}
  onAchievement(d) {
    if (!d) return;
    if (d.state === 'complete') {
      const a = MetaAdapter.achievements().find(x => x.id === d.id);
      this.toast(`Achievement unlocked: ${a ? a.title : d.id}${tierName(d.tier) ? ` ${MID2} ${tierName(d.tier)}` : ''}`, 'gold', { icon: 'award', chip: 'Achievement', ambient: true, action: { label: 'Claim', fn: () => this.openAchievements() } });
    }
    this.refreshBadges(); if (this.panel === 'missions' && this._inst) this._inst.update();
  },
  openAchievements() { this.openPanel('missions'); if (this._inst && this._inst.setTab) this._inst.setTab('achievements'); },
  claimAchievement(id, btn) {
    const a = MetaAdapter.achievements().find(x => x.id === id);
    const res = MetaAdapter.claimAchievement(id);
    if (!res) { this.toast('Claiming needs the station link (Meta)', 'warn'); return; }
    const am = res.am != null ? res.am : (a && a.nextAM) || 0, tier = res.tier != null ? res.tier : (a ? (a.tier || 0) + 1 : 1);
    if (am) Overlays.fly(btn || $('#panel'), this.anchor('am'), { n: Math.min(12, Math.max(5, Math.round(am / 4))), icon: 'am', hue: 'am', onHit: () => this.anchorHit('am') });
    this.celebrate('achievement', { title: a ? a.title : 'Achievement', tier, am });
    this.refresh();
  },

  // ---------------------------------------------------------- bus reactions (0.6)
  onCollect(d) {
    if (!d) return;
    const target = this.anchor('credits');
    const p = EngineAdapter.fx('collect', d.r, d.c, d.amount, target);
    Sound.collect(d.amount);
    const done = () => { this.anchorHit('credits'); this.refreshTop(); };
    if (p && typeof p.then === 'function') p.then(done, done);
    else {
      const pt = EngineAdapter.cellToScreen(d.r, d.c), host = $('#world'), hr = host ? host.getBoundingClientRect() : { left: 0, top: 0 };
      Overlays.fly(pt ? { x: hr.left + pt.x, y: hr.top + pt.y } : $('#rail'), target, { n: Math.max(8, Math.min(14, Math.round((d.amount || 0) / 50))), icon: 'credits', onHit: () => this.anchorHit('credits') }).then(done);
    }
    this.refresh();
  },
  onBuildDone(d) {
    if (!d) return;
    Sound.built();   // UX-1219: no notice; the building standing up and the sound say it
    this.refresh();
  },
  onLevelUp(level) {
    document.body.setAttribute('data-level', String(level));
    this.celebrate('level', { level });
    this._findsKick(9000);   // UX-1219: registry finds held until level 3 come once its card has gone
    // release 1219: once a session (two level-ups in a row gave it twice), and in the words of a game that asks for sign-in
    if (this.isGuest() && !this._guestNudged) setTimeout(() => { if (this._guestNudged || !this.isGuest() || Overlays.anyOpen()) return; this._guestNudged = true; this.toast(this.signInRequired() ? 'Not signed in: sign in and this station is kept in your account.' : 'This station is saved on this device only. A free account keeps it safe.', 'info', { icon: 'cloud', chip: 'Account', action: { label: this.signInRequired() ? 'Sign in' : 'Save it', fn: () => this.accountCard() } }); }, 9000);
    this.refresh();
  },
  onMission(d) {
    if (!d) return;
    if (d.state === 'complete') { const m = MetaAdapter.missions().find(x => x.id === d.id); this.toast(`Mission complete: ${m ? m.title : d.id}`, 'gold', { icon: 'missions', chip: 'Mission', action: { label: 'Claim', fn: () => this.openPanel('missions') } }); }
    this.refreshBadges(); if (this.panel === 'missions' && this._inst) this._inst.update();
  },
  onExpedition(d) {
    if (!d) return;
    if (d.state === 'ready') this.toast(`Expedition back from ${MetaAdapter.sectorDef(d.sector || '').name || 'the lanes'}`, 'info', { icon: 'expeditions', chip: 'Expedition', action: { label: 'Debrief', fn: () => this.openPanel('expeditions') } });
    this.refreshBadges(); this.refreshNextUp(); if (this.panel === 'expeditions' && this._inst) this._inst.update();
  },
  // UX-1219: registry finds come as one notice. They wait while the tour runs and until the station reaches level 3, then
  // every find since says itself in one line ("3 new in the registry: X and 2 more"); later finds gather for a few seconds.
  _finds: [], _findT: 0,
  onDiscover(d) {
    if (!d) return;
    if (d.first !== false) this._finds.push(d);
    this.refreshBadges();
    this._findsKick(4000);
  },
  findsOpen() { const s = S(); return !this.touring() && !!s && s.level >= ((typeof Sim !== 'undefined' && Sim.CALM_LEVEL) || 3); },
  _findsKick(ms) { clearTimeout(this._findT); if (this._finds.length && this.findsOpen()) this._findT = setTimeout(() => this.flushFinds(), ms); },
  flushFinds() {
    if (!this._finds.length || !this.findsOpen()) return;
    const col = MetaAdapter.collection(), list = this._finds.splice(0);
    const named = list.map(d => {
      const grp = col[d.kind] ? d.kind : col[d.kind + 's'] ? d.kind + 's' : d.kind, it = (col[grp] || []).find(x => x.id === d.id);
      return { id: d.id, grp, name: it ? it.name : d.id };
    });
    const last = named[named.length - 1], n = named.length;
    this.toast(n === 1 ? `New in the registry: ${last.name}` : `${n} new in the registry: ${last.name} and ${n - 1} more`, 'gold',
      { icon: 'registry', img: Art.url(last.grp, last.id, 40), chip: 'Registry', ms: 7000, ambient: true, action: { label: 'View', fn: () => this.openPanel('registry') } });   // A6.3: the newest find's own render rides on the toast
  },
  // Store bus payload (7.2): { sku, granted, mode, grantId, pending, cancelled, error, message, restored }
  onPurchase(d) {
    if (!d) return;
    const item = StoreAdapter.catalog().find(i => i.sku === d.sku) || {};
    if (d.cancelled) { if (d.sku) this.toast('Purchase cancelled', 'info', { chip: 'Store' }); return; }
    if (d.error === 'awaiting-approval') { this.toast(d.message, 'info', { chip: 'Store', ms: 7000 }); return; }   // Ask to Buy: not a failure
    if (d.error) { this.toast(d.message || `Purchase failed (${d.error})`, 'bad', { chip: 'Store' }); Sound.error(); if (d.error === 'offer-unavailable') this.shopRefresh({ force: true }); return; }
    if (d.treasury && d.restored) { if (d.balance) { this.shop().treasury.data = d.balance; this.shop().treasury.why = null; } this.refresh(); return; }   // restore() says how many
    if (d.treasury) { this.treasurySheet(d); this.refresh(); return; }   // signed in: it went into the Treasury
    if (d.pending && !d.granted) { this.toast(`${item.title || 'Purchase'} recorded. It is applied when your profile loads.`, 'info', { chip: 'Store' }); return; }
    if (!d.granted) return;
    if (d.pass) {   // the season pass (PASS-1218.md): its keepsakes are in; the premium lane opens in Events
      if (d.restored) { this.toast(`Restored: ${d.title || 'Season Pass'}`, 'good', { chip: 'Store' }); this.refresh(); return; }
      this.celebrate('purchase', { sku: d.sku, title: d.title || 'Season Pass', reward: { label: 'The premium lane is open in Missions, Events' } });
      this.refresh();
      return;
    }
    if (d.offer) {   // a special applied to this world: its own content and title
      const g = d.granted, reward = {};
      if (g.am) reward.am = g.am; if (g.credits) reward.credits = g.credits; if (g.items && g.items.length) reward.items = g.items.map(shopItemName);
      if (d.restored) { this.toast(`Restored: ${d.title || item.title || d.sku}`, 'good', { chip: 'Store' }); this.refresh(); return; }
      this.celebrate('purchase', { sku: d.sku, title: d.title || item.title, reward });
      const from = $('#panel') || $('#rail');
      if (g.am) Overlays.fly(from, this.anchor('am'), { n: Math.min(14, Math.max(6, Math.round(g.am / 40))), icon: 'am', hue: 'am', onHit: () => this.anchorHit('am') });
      if (g.credits) Overlays.fly(from, this.anchor('credits'), { n: 10, icon: 'credits', onHit: () => this.anchorHit('credits') });
      this.refresh();
      return;
    }
    const grant = item.grant || {};
    const am = typeof d.granted === 'object' && d.granted.am ? d.granted.am : grant.am;
    const credits = typeof d.granted === 'object' && d.granted.credits ? d.granted.credits : (grant.credits && grant.credits.fixed) || 0;
    if (d.restored) { this.toast(`Restored: ${item.title || d.sku}`, 'good', { chip: 'Store' }); this.refresh(); return; }
    const reward = {}; if (am) reward.am = am; if (credits) reward.credits = credits; if (grant.unlockAll) reward.label = 'Every sector unlocked'; if (grant.payload && grant.payload.title) reward.title = grant.payload.title;
    this.celebrate('purchase', { sku: d.sku, title: am && !grant.entitlement ? `+${Fmt.n(am)} Antimatter` : item.title, reward });
    if (grant.payload && (grant.payload.livery || grant.payload.liveries) && Date.now() - (this._liveryToastAt || 0) > 10000) {   // A5: one pointer per burst of cosmetic purchases
      this._liveryToastAt = Date.now();
      setTimeout(() => this.toast('Choose your livery in Settings', 'good', { chip: 'Livery', icon: 'ship', ms: 9000, action: { label: 'Choose', fn: () => this.openLiveries() } }), 1800);
    }
    const from = $('#panel') || $('#rail');
    if (am) Overlays.fly(from, this.anchor('am'), { n: Math.min(14, Math.max(6, Math.round(am / 40))), icon: 'am', hue: 'am', onHit: () => this.anchorHit('am') });
    if (credits || (grant.credits && grant.credits.hours)) Overlays.fly(from, this.anchor('credits'), { n: 10, icon: 'credits', onHit: () => this.anchorHit('credits') });
    this.refresh();
  },
  /*qa:L3fn*/ saveFailNotice() {
    /*qa:L3fn2*/ const signedIn = !!AccountAdapter.state().signedIn, canSignIn = !signedIn && AccountAdapter.available() && !this.signInRequired();
    this.toast(signedIn ? 'This device would not store the save. Your cloud save still holds your station.' : 'This device would not store the save. Free some space or allow site data for this page, or what you build will not be here next time.', 'bad',
      { chip: 'Saving', ms: 12000, action: canSignIn ? { label: 'Save it', fn: () => this.accountCard() } : undefined });
  },
  /*qa:H1modal*/ // another tab or window opened this game after this one: it owns the save now, and this one has stopped saving (meta.js)
  /*qa:newerFn*/ // an old copy of the game met a save from a newer one (meta.js init): nothing is written, the save is safe
  showNewer() {
    if (Overlays._modal && Overlays._modal.lock) return;
    try { this.setSpeed(0); } catch (e) { /* the title is still up: nothing runs yet */ }
    Overlays.modal({ kind: 'alert', icon: 'info', tag: 'Save', title: 'This copy of the game is out of date', dismissible: false, lock: true,
      html: 'Your station was saved by a newer version of the game. It has not been touched, and nothing done here will be kept. Reload to get the current version.',
      actions: [{ label: 'Reload', primary: true, fn: () => location.reload() }] });
  },
  /*qa:noHudTry*/ // A copy of a save that was set aside can be read again and something has been built since (meta.js retryAside)
  askAside(a) {
    /*qa:askSafe*/ // the focused answer changes nothing (Space and Enter press it); the station that is replaced is kept (meta.js)
    Overlays.modal({ kind: 'confirm', icon: 'info', tag: 'Save data', title: 'An earlier station can be opened again',
      html: `A save on this device that could not be read before can be read now: <b>${esc(a.name || 'your station')}</b>, ${Fmt.day(a.day || 1)}, level ${a.level || 1}.<br><br>Opening it replaces the station you are playing now.`,
      actions: [
        { label: 'Not now', primary: true },
        { label: 'Open the earlier station', fn: () => { const ok = Meta.restoreAside(); this.refresh(); this.toast(ok ? 'The earlier station is open.' : 'It could not be opened after all. Nothing was changed.', ok ? 'good' : 'warn', { chip: 'Save data', ms: 9000 }); } },
        { label: 'Keep this one', ghost: true, fn: () => Meta.forgetAside() },
      ] });
  },
  showStoodDown() {
    /*qa:stood3*/ if (Overlays._modal && Overlays._modal.lock) return;
    try { this.setSpeed(0); } catch (e) { /* the title is still up: nothing runs yet */ }
    Overlays.modal({ kind: 'alert', icon: 'info', tag: 'Save', title: IN_STORE_APP() ? 'Open somewhere else' : 'Open in another tab', dismissible: false, lock: true,
      html: IN_STORE_APP() ? 'This station is now open somewhere else on this device, and that one holds the save. Nothing more done here will be kept.' : 'This station is now open in another tab or window, and that one holds the save. Nothing more done here will be kept.',
      actions: [{ label: 'Play here instead', primary: true, fn: () => location.reload() }] });
  },
  showAway(d) {
    if (!d) return;
    const banked = d.banked != null ? d.banked : d.credits;
    // FEEL-1215: back after three days or more: the same report as a welcome back, with what waits and a small gift; no
    // offer notice in this visit (OfferPop.hush)
    const w = d.welcome && !d.welcome.claimed ? d.welcome : null;
    if (w) {
      // release 1215: the row says what waits in the banks; four days away often finds them full since the day the player
      // left, so what accrued in the absence alone can read 0 (Take the gift collects them)
      let inBanks = banked; try { inBanks = Math.max(banked || 0, MetaAdapter.bankedTotal()); } catch (e) { /* no town */ }
      try { if (typeof OfferPop !== 'undefined' && OfferPop.hush) OfferPop.hush(); } catch (e) { /* no offers file */ }
      let missions = 0, daily = false; try { missions = MetaAdapter.missions().filter(m => m.claimable).length; const dd = MetaAdapter.daily(); daily = !!(dd && dd.claimable); } catch (e) { /* no profile */ }
      const take = () => { const g = typeof Meta !== 'undefined' && Meta.claimWelcome ? Meta.claimWelcome() : 0; if (g) { try { Overlays.fly($('#sheet .sheet-box') || document.body, this.anchor('credits'), { n: 8, icon: 'credits', hue: 'amber' }); } catch (e) { /* no flight */ } this.toast(`Welcome back: +${Fmt.n(g)} cr`, 'good', { icon: 'credits' }); } if (inBanks && MetaAdapter.canCollectAll()) this.collectAll(); this.refresh(); };
      Overlays.away(Object.assign({}, d, { banked: inBanks }), { welcome: { gift: w.gift, missions, daily }, onTake: take, onClose: () => { if (w && !w.claimed) take(); } });
      return;
    }
    Overlays.away(Object.assign({}, d, { banked }), { onCollect: banked && MetaAdapter.canCollectAll() ? () => this.collectAll() : null });
  },
  openDaily() {
    const d = MetaAdapter.daily();
    if (!d) { this.toast('Daily rewards need a profile', 'warn'); return; }
    Overlays.daily(d, {
      onClaim: () => { const rw = MetaAdapter.claimDaily(); if (rw) { this.celebrate('daily', Object.assign({ reward: rw }, MetaAdapter.daily() || {})); Overlays.fly($(this.phone || !($('#btn-daily') && $('#btn-daily').offsetParent) ? '#sb-menu' : '#btn-daily'), this.anchor(rw.am ? 'am' : 'credits'), { n: 8, icon: rw.am ? 'am' : 'credits', hue: rw.am ? 'am' : 'amber', onHit: () => this.anchorHit(rw.am ? 'am' : 'credits') }); } this.refresh(); },
      onRepair: () => { /*qa:M3repair*/ const r = MetaAdapter.repairStreak(); if (r && r.ok !== false) this.toast('Streak repaired', 'good'); else { this.toast((r && r.why) || 'Not enough Antimatter', 'bad'); Sound.error(); } this.refresh(); },
    });
  },

  // ---------------------------------------------------------- A2.1 accounts: portal, recovery phrase, chooser, settings verbs
  // tabs: login | signup | recover; views without a tab of their own: forgot (ask for a reset email), sent (its
  // confirmation) and reset (the ?reset= link from that email: choose a new password)
  openPortal(tab) {
    this._portalTab = tab || 'login'; this._portalBusy = false;
    if (this._portalTab === 'reset') this._resetToken = AccountAdapter.resetToken();
    Overlays.modal({ kind: 'confirm', icon: 'cloud', tag: `Cloud save ${MID2} ${AccountAdapter.available() ? 'account' : 'not connected'}`, title: this.portalTitle(), html: '', extra: this.portalHtml(), actions: [], dismissible: true });
    const first = $('#modal .portal input'); if (first) first.focus();
  },
  portalTitle() { return this._portalTab === 'reset' ? 'Set a new password' : this._portalTab === 'forgot' || this._portalTab === 'sent' ? 'Forgot your password?' : 'Your account'; },
  portalHtml() {
    const tab = this._portalTab, avail = AccountAdapter.available(), active = tab === 'forgot' || tab === 'sent' ? 'login' : tab;
    const tabs = tab === 'reset' ? '' : `<div class="panel-tabs portal-tabs" role="tablist">${[['login', 'Sign in'], ['signup', 'Create account'], ['recover', 'Recover']].map(([id, l]) => `<button type="button" class="ptab${id === active ? ' active' : ''}" data-portal="tab:${id}" role="tab" aria-selected="${id === active}">${l}</button>`).join('')}</div>`;
    if (!avail) return `<div class="portal" data-tab="${tab}">${tabs}<p class="portal-off">${icon('cloud', 16)}<span>Cloud saves are not connected on this build yet. Your profile is saved ${IN_STORE_APP() ? 'on this device' : 'in this browser'}; export it from Settings ${GLYPH.arrow} Save data to move it.</span></p></div>`;
    const pw = (label, hint) => `<label class="pfield"><span class="label">${label}</span><span class="pinput"><input type="password" id="pf-pass" class="input" minlength="10" autocomplete="${tab === 'login' ? 'current-password' : 'new-password'}" spellcheck="false"><button type="button" class="btn icon ghost peek" data-portal="peek" title="Show password" aria-label="Show password">${icon('eye', 16)}</button></span>${hint ? `<span class="phint">${hint}</span>` : ''}</label>`;
    const email = `<label class="pfield"><span class="label">Email</span><input type="email" id="pf-email" class="input" autocomplete="email" spellcheck="false" placeholder="you@example.com"></label>`;
    const submit = (icn, label) => `<button type="button" class="btn big primary psubmit" data-portal="submit">${icon(icn, 16)}<span>${label}</span></button>`;
    const back = `<button type="button" class="linkish" data-portal="tab:login">Back to sign in</button>`;
    let form;
    // In the App Store app: Sign in with Apple first (both tabs), then the email form. "link": Apple's email already has an
    // account, so its password links it once (account.js signInWithApple).
    const apple = (tab === 'login' || tab === 'signup') && AccountAdapter.appleAvailable()
      ? `<button type="button" class="btn big apple-signin" data-portal="apple" aria-label="Sign in with Apple"><span class="apple-glyph" aria-hidden="true">\uF8FF</span><span>${tab === 'signup' ? 'Continue with Apple' : 'Sign in with Apple'}</span></button><p class="portal-or"><span>or with your email</span></p>` : '';
    if (tab === 'link') form = `<p class="phint">You already have an account with <b>${esc(this._applePending ? this._applePending.email : '')}</b>. Enter its password once to link it to your Apple ID. After that, Sign in with Apple is enough.</p>` + pw('Password') + `<div class="pfoot">${back}${submit('cloud', 'Link and sign in')}</div>`;
    else if (tab === 'login') form = apple + email + pw('Password') + `<div class="pfoot"><button type="button" class="linkish" data-portal="tab:forgot">Forgot your password?</button>${submit('cloud', 'Sign in')}</div>`;
    else if (tab === 'signup') form = apple + email + pw('Password', 'At least 10 characters. If you forget it, your email can reset it, and you can make a recovery phrase later in Settings.') + submit('cloud', 'Create account') + this.portalLegal();
    else if (tab === 'forgot') form = `<p class="phint">Enter the email address of your account and we send a link to choose a new password. It is good for 30 minutes. A recovery phrase, if you made one, is the other way back in.</p>` + email + `<div class="pfoot">${back}${submit('cloud', 'Send reset link')}</div>`;
    else if (tab === 'sent') form = `<p class="portal-note">${icon('cloud', 16)}<span>If that address has an account, a link is on its way. Open it within 30 minutes; check the spam folder if nothing arrives.</span></p><div class="pfoot">${back}</div>`;
    else if (tab === 'reset') form = `<p class="phint">Choose a new password for your account. Every other signed-in device is signed out, and you get a new recovery phrase.</p>` + pw('New password', 'At least 10 characters.') + `<div class="pfoot">${back}${submit('reroll', 'Set password')}</div>`;
    else form = email + `<label class="pfield"><span class="label">Recovery phrase</span><textarea id="pf-phrase" class="input io phrase-in" rows="2" autocomplete="off" spellcheck="false" placeholder="the ten words you were given at sign-up"></textarea></label>` + pw('New password', 'At least 10 characters. A new recovery phrase replaces the old one.') + submit('reroll', 'Recover');
    return `<div class="portal" data-tab="${tab}">${tabs}<div class="pform">${form}<div class="perr" id="pf-err" role="alert" hidden></div></div></div>`;
  },
  // Build the Ages: the terms under "Create account", in the words of the accounts page (buildtheages workers/account/src/handoff-page.js).
  // They live on the hub and open in a new tab, so a half-filled form is not lost. HUB_URL is always set here (the hub's
  // public address on portsolace.com), so the line shows wherever the sheet does.
  portalLegal() {
    if (!HUB_URL) return '';
    const at = p => esc((HUB_URL.endsWith('/') ? HUB_URL : HUB_URL + '/') + p);
    return `<p class="plegal">By creating an account you agree to the <a href="${at('terms')}" target="_blank" rel="noopener">Terms</a>. The <a href="${at('privacy')}" target="_blank" rel="noopener">Privacy page</a> says what we store.</p>`;
  },
  portalAction(act, btn) {
    if (act.startsWith('tab:')) {
      if (this._portalBusy) return;
      this._portalTab = act.slice(4);
      const t = $('#modal-title'); if (t) t.textContent = this.portalTitle();
      const x = $('#modal-extra'); if (x) { x.innerHTML = this.portalHtml(); const f = x.querySelector('input'); if (f) f.focus(); }
      return;
    }
    if (act === 'peek') { const inp = btn.closest('.pinput').querySelector('input'); const show = inp.type === 'password'; inp.type = show ? 'text' : 'password'; btn.innerHTML = icon(show ? 'eye-off' : 'eye', 16); btn.title = show ? 'Hide password' : 'Show password'; inp.focus(); return; }
    if (act === 'submit') this.portalSubmit();
    if (act === 'apple') this.portalApple();
  },
  // Sign in with Apple from the portal (the App Store app). pass: the account's password, on the link view.
  async portalApple(pass) {
    if (this._portalBusy) return;
    this.portalError('');
    this.portalBusy(true);
    const pending = pass ? this._applePending && this._applePending.proof : null;
    const res = await AccountAdapter.signInWithApple(pass || '', pending);
    if (!$('#modal .portal')) return;
    this.portalBusy(false);
    if (res && res.linkNeeded) {
      this._applePending = { email: res.email || (this._applePending && this._applePending.email) || '', proof: res.pending };
      if (this._portalTab !== 'link') { this.portalAction('tab:link'); return; }
      this.portalError((res && res.why) || 'That password is not right for this account.', 'pf-pass'); Sound.error(); return;
    }
    if (!res || !res.ok) { if (!(res && res.code === 'canceled')) { this.portalError((res && res.why) || 'Sign in with Apple did not finish. Try again.'); Sound.error(); } return; }
    this._applePending = null;
    Overlays.closeModal();
    Sound.built();
    this.toast(res.created ? 'Account created with your Apple ID. Your profile now syncs to the cloud save.' : 'Signed in with Apple', 'good', { icon: 'cloud', chip: 'Account' });
    this.refresh();
  },
  // next = { act, label }: an optional way forward rendered after the message (a data-portal action)
  portalError(msg, fieldId, next) {
    const err = $('#pf-err');
    if (err) { err.innerHTML = msg ? esc(msg) + (next ? ` <button type="button" class="linkish" data-portal="${esc(next.act)}">${esc(next.label)}</button>` : '') : ''; err.hidden = !msg; }
    for (const el of $$('#modal .portal .input')) el.removeAttribute('aria-invalid');
    const f = fieldId && $('#' + fieldId); if (f) { f.setAttribute('aria-invalid', 'true'); f.focus(); }
    // the message stands under the button: on a small phone, or with the keyboard up, it was below the edge of the sheet
    if (msg && err && typeof err.scrollIntoView === 'function') err.scrollIntoView({ block: 'nearest' });
  },
  portalBusy(on) {
    this._portalBusy = on;
    const b = $('#modal .psubmit'); if (b) { b.classList.toggle('busy', on); b.disabled = on; }
    for (const el of $$('#modal .portal .input, #modal .portal .ptab, #modal .portal .peek')) el.disabled = on;
  },
  async portalSubmit() {
    if (this._portalBusy || !AccountAdapter.available()) return;
    const tab = this._portalTab, email = (($('#pf-email') || {}).value || '').trim(), pass = ($('#pf-pass') || {}).value || '', phrase = (($('#pf-phrase') || {}).value || '').trim();
    if (tab === 'sent') return this.portalAction('tab:login');
    if (tab === 'link') { if (pass.length < 1) return this.portalError('Enter the password of that account.', 'pf-pass'); return this.portalApple(pass); }
    this.portalError('');
    if (tab !== 'reset' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return this.portalError('Enter the email address for your account.', 'pf-email');
    if (tab === 'recover' && phrase.split(/\s+/).length < 10) return this.portalError('The recovery phrase is ten words.', 'pf-phrase');
    if (tab !== 'forgot' && pass.length < 10) return this.portalError(tab === 'login' ? 'Passwords are at least 10 characters.' : 'Choose a password of at least 10 characters.', 'pf-pass');
    this.portalBusy(true);
    const res = tab === 'login' ? await AccountAdapter.login(email, pass)
      : tab === 'signup' ? await AccountAdapter.signup(email, pass)
      : tab === 'forgot' ? await AccountAdapter.forgot(email)
      : tab === 'reset' ? await AccountAdapter.reset(this._resetToken, pass)
      : await AccountAdapter.recover(email, phrase, pass);
    if (!$('#modal .portal')) return;   // the player closed the portal while the request ran
    this.portalBusy(false);
    if (!res || !res.ok) {
      const why = (res && res.why) || 'That did not work. Try again.';
      // a dead reset link (expired, used, or revoked by a newer one) offers a fresh email right there
      if (tab === 'reset' && res && res.code === 'bad-token') { AccountAdapter.clearResetToken(); this.portalError(why, null, { act: 'tab:forgot', label: 'Send a new link' }); }
      else this.portalError(why, tab === 'login' ? 'pf-pass' : tab === 'forgot' ? 'pf-email' : null);
      Sound.error(); return;
    }
    if (tab === 'forgot') { this.portalAction('tab:sent'); return; }   // the same confirmation whether or not the address has an account
    Overlays.closeModal();
    Sound.built();
    if (tab === 'reset') this.toast('Password changed. Other devices are signed out.', 'good', { icon: 'cloud', chip: 'Account' });
    if (res.recovery) this.showRecovery(res.recovery, tab === 'recover' || tab === 'reset');
    this.refresh();
  },
  // the recovery phrase is shown once; the sheet closes only after the player confirms they saved it
  showRecovery(phrase, renewed) {
    const words = Array.isArray(phrase) ? phrase.join(' ') : String(phrase || '');
    Overlays.sheet({
      id: 'recovery', hue: 'amber', dismissible: false,
      html: `<div class="sheet-kicker">${renewed ? 'New recovery phrase' : 'Account created'}</div><h2 class="sheet-title">Save your recovery phrase</h2>` +
        `<p class="sheet-lead">These ten words are the only way back into your account without the password. They are shown once: write them down or keep them in a password manager.</p>` +
        `<div class="phrase-box"><pre class="phrase" id="recovery-phrase">${esc(words)}</pre><button type="button" class="btn" data-account="copy">${icon('copy', 14)}<span>Copy</span></button></div>` +
        `<label class="gate"><input type="checkbox" id="recovery-gate"><span>I have saved my recovery phrase</span></label>`,
      actions: [{ id: 'done', label: 'Done', primary: true, disabled: true, why: 'Save the phrase, then tick the box above', fn: () => { this.toast(renewed ? 'Recovery phrase saved. The old one no longer works.' : 'Welcome aboard. Your profile now syncs to the cloud save.', 'good', { icon: 'cloud', chip: 'Account' }); } }],
    });
    const box = $('#sheet .sheet-box'), gate = box.querySelector('#recovery-gate'), done = box.querySelector('[data-sheet-act="done"]');
    gate.addEventListener('change', () => { done.disabled = !gate.checked; });
    box.querySelector('[data-account="copy"]').addEventListener('click', e => {
      e.stopPropagation(); const b = e.currentTarget, ok = () => { b.innerHTML = `${icon('check', 14)}<span>Copied</span>`; };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(words).then(ok, () => this.selectPhrase()); else { this.selectPhrase(); ok(); }
    });
  },
  selectPhrase() { const pre = $('#recovery-phrase'); if (!pre) return; const r = document.createRange(); r.selectNodeContents(pre); const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r); },
  // Account.ui.choose hook: both saves moved since they last matched; the player picks the one that wins
  chooseSave(req) {
    return new Promise(resolve => {
      const card = (key, title, icn, d) => {
        const s = (d && d.summary) || {}, when = d && (d.savedAt || d.updatedAt);
        return `<button type="button" class="save-card" data-save="${key}"><span class="save-head">${icon(icn, 18)}<span>${title}</span></span><span class="save-name">${esc(s.name || 'Station')}</span>` +
          `<span class="kv tight"><span>Day</span><span class="num">${Fmt.n(s.day || 1)}</span><span>Level</span><span class="num">${s.level || 1}</span><span>Credits</span><span class="num amber">${Fmt.n(s.credits || 0)}</span><span>Antimatter</span><span class="num c-am">${Fmt.n(s.am || 0)}</span><span>Sectors</span><span class="num">${s.sectors != null ? Fmt.n(s.sectors) : 1}</span>${s.rank ? `<span>Rank</span><span class="num">${esc(String(s.rank.level || s.rank))}</span>` : ''}</span>` +
          `<span class="save-when micro">${when ? `${Fmt.ago(Date.now() - when)} ago ${MID2} ${new Date(when).toLocaleString()}` : 'time unknown'}</span>` +
          `<span class="btn${key === 'cloud' ? ' primary' : ''} save-pick">${key === 'cloud' ? 'Use the cloud save' : IN_STORE_APP() ? 'Keep this device\u2019s' : 'Keep this browser\u2019s'}</span></button>`;
      };
      let settled = false;
      const finish = v => { if (settled) return; settled = true; resolve(v); };
      Overlays.sheet({
        id: 'chooser', hue: 'ice', wide: true, dismissible: false,
        html: `<div class="sheet-kicker">Cloud save</div><h2 class="sheet-title">Two saves have moved on</h2><p class="sheet-lead">${IN_STORE_APP() ? 'This device' : 'This browser'} and your cloud save both changed since they last matched. Keep one; the other is replaced.</p>` +
          `<div class="save-cards">${card('local', IN_STORE_APP() ? 'This device' : 'This browser', 'station', req && req.local)}${card('cloud', 'Cloud save', 'cloud', req && req.cloud)}</div>`,
        actions: [], onClose: () => finish('cloud'),
      });
      $('#sheet .save-cards').addEventListener('click', e => { const c = e.target.closest('.save-card'); if (!c) return; const pick = c.dataset.save; finish(pick); Overlays.closeSheet(); });
    });
  },
  // M3: "Bring your station from the old address" (title and Settings); top-level navigation to the bridge
  canMoveStation() { try { return MOVE_HOSTS.includes(location.hostname); } catch (e) { return false; } },
  moveStationUrl() { return MOVE_BRIDGE + '?to=' + encodeURIComponent(new URL('import.html', location.href).href); },
  moveStation() {
    if (!this.canMoveStation()) return;
    MetaAdapter.saveSettings();          // saves the profile before the page goes
    location.assign(this.moveStationUrl());
  },
  openAccountSettings() { this.openPanel('settings'); setTimeout(() => { const el = $('#acct-shelf'); if (el) el.scrollIntoView({ block: 'start', behavior: Motion.reduced() ? 'auto' : 'smooth' }); }, 60); },
  accountSync(btn) {
    if (btn) btn.classList.add('busy');
    AccountAdapter.syncNow().then(res => { if (btn) btn.classList.remove('busy'); if (res && res.ok) this.toast('Cloud save up to date', 'good', { icon: 'cloud', chip: 'Account' }); else this.toast((res && res.why) || 'Sync failed', 'warn', { icon: 'cloud', chip: 'Account' }); this.refresh(); });
  },
  accountSignOut() {
    this.confirm('Sign out?', IN_STORE_APP() ? 'Your profile stays on this device and keeps playing here. Sign in again any time to sync.' : 'Your profile stays in this browser and keeps playing locally. Sign in again any time to sync.', () => { AccountAdapter.logout().then(() => this.refresh()); }, { yes: 'Sign out', tag: 'Cloud save' });
  },
  // Settings: a new recovery phrase after the password; it replaces any older phrase (POST /recovery/new)
  accountPhrase() {
    Overlays.modal({ kind: 'confirm', icon: 'lock', tag: `Account ${MID2} recovery phrase`, title: 'Make a recovery phrase',
      html: 'Ten words that open your account if you lose both your password and your email. Any older phrase stops working.',
      extra: '<input type="password" id="acct-phrase-pass" class="input" autocomplete="current-password" placeholder="Password" aria-label="Password">',
      actions: [{ label: 'Show my phrase', primary: true, fn: () => {
        const pw = ($('#acct-phrase-pass') || {}).value || '';
        AccountAdapter.newPhrase(pw).then(res => {
          if (res && res.ok) this.showRecovery(res.recovery, true);
          else { this.toast((res && res.why) || 'No phrase was made', 'bad', { chip: 'Account' }); Sound.error(); }
          this.refresh();
        });
      } }, { label: 'Cancel', ghost: true }] });
  },
  accountDelete() {
    // In the App Store app an account made with Sign in with Apple has no password: Apple confirms it is the player instead
    const apple = AccountAdapter.appleAvailable();
    const done = res => { if (res && res.ok) this.toast('Account deleted. This device keeps its local profile.', 'info', { icon: 'cloud', chip: 'Account' }); else if (!(res && res.code === 'canceled')) { this.toast((res && res.why) || 'The account was not deleted', 'bad', { chip: 'Account' }); Sound.error(); } this.refresh(); };
    this.confirm('Delete your account?', IN_STORE_APP() ? 'The cloud save and the account are erased. The profile on this device stays until you reset it.' : 'The cloud save and the account are erased. The profile in this browser stays until you reset it.', () => {
      Overlays.modal({ kind: 'confirm', icon: 'bad', tag: `Cloud save ${MID2} delete`, title: 'Confirm with your password', html: apple ? 'This cannot be undone. Signed in with Apple and never set a password? Choose Confirm with Apple instead.' : 'This cannot be undone.', extra: '<input type="password" id="acct-del-pass" class="input" autocomplete="current-password" placeholder="Password" aria-label="Password">',
        actions: [{ label: 'Delete account', danger: true, fn: () => { const pw = ($('#acct-del-pass') || {}).value || ''; AccountAdapter.deleteAccount(pw).then(done); } },
          ...(apple ? [{ label: 'Confirm with Apple instead', fn: () => { AccountAdapter.deleteAccountWithApple().then(done); } }] : []), { label: 'Cancel', ghost: true }] });
    }, { yes: 'Continue', danger: true, tag: 'Cloud save' });
  },
  // Sim bus 'account' {state:'signed-in'|'signed-out'|'synced'|'conflict'|'error'|'offline', email?, why?, message?}
  onAccount(d) {
    if (!d) return;
    const st = d.state;
    if (st === 'signed-in' || st === 'synced') setTimeout(() => this.payAccountBonus(), 1500);
    if (st === 'signed-in') { this._acctOffline = false; this._acctLastErr = null; this.toast(`Signed in as ${d.email || (AccountAdapter.state().user || {}).email || 'your account'}`, 'good', { icon: 'cloud', chip: 'Account' }); }
    else if (st === 'signed-out') { this._acctOffline = false; this.toast(d.why ? `Signed out: ${d.why}` : (IN_STORE_APP() ? 'Signed out. Your profile stays on this device.' : 'Signed out. Your profile stays in this browser.'), d.why ? 'warn' : 'info', { icon: 'cloud', chip: 'Account' }); }
    else if (st === 'synced') { if (this._acctOffline) this.toast('Back online. Cloud save up to date.', 'good', { icon: 'cloud', chip: 'Account' }); this._acctOffline = false; this._acctLastErr = null; }
    else if (st === 'conflict') this.toast('Both saves changed: choose which one to keep.', 'warn', { icon: 'cloud', chip: 'Account' });
    else if (st === 'error') { const msg = d.message || d.why || 'Cloud save error'; if (this._acctLastErr !== msg) { this._acctLastErr = msg; this.toast(msg, 'warn', { icon: 'cloud', chip: 'Account' }); } }
    else if (st === 'offline') { if (!this._acctOffline) this.toast('Cloud save offline. Playing locally; sync retries on its own.', 'warn', { icon: 'cloud', chip: 'Account' }); this._acctOffline = true; }
    this.refreshAccount();
    if (this.panel === 'settings' && this._inst) this._inst.update();
  },

  // ---------------------------------------------------------- panel verbs (called by panels.js through ctx.ui)
  collect(r, c) {
    const hp = MetaAdapter.hopper(r, c);
    if (!hp || hp.bank < 1) { this.toast('Nothing banked here yet', 'warn'); return; }
    const got = MetaAdapter.collect(r, c);
    if (got === false || got == null) this.toast('Collecting needs the station link (Meta)', 'warn');
  },
  collectAll(btn) {
    const total = MetaAdapter.collectAll();
    if (total && total > 0) {
      Overlays.fly(btn || $('#panel') || $('#rail'), this.anchor('credits'), { n: 12, icon: 'credits', onHit: () => this.anchorHit('credits') });
      Sound.collect(total);
      this.toast(`Collected ${Fmt.n(total)} credits from every hopper`, 'good', { chip: 'Bank', icon: 'collect' });
    }
    this.refresh();
  },
  skipBuild(r, c) {
    const bd = MetaAdapter.build(r, c); if (!bd || !bd.building) return;
    const name = S() && S().grid[r][c] ? MODULES[S().grid[r][c].id].name : 'the build';
    this.confirm('Skip the wait?', `Finish <b>${esc(name)}</b> now for <b class="c-am">${bd.skipAM} AM</b>. You have ${Fmt.n(MetaAdapter.am())} AM.`, () => {
      /*qa:M3skip*/ const res = MetaAdapter.skipBuild(r, c); if (!res || res.ok === false) { this.toast((res && res.why) || 'Not enough Antimatter', 'bad'); Sound.error(); }
      this.refresh();
    }, { kind: 'store', yes: `Skip ${MID2} ${bd.skipAM} AM`, am: true, tag: 'Antimatter' });
  },
  // the core of this station, selected with its sheet open: what "Upgrade the Core Hub first" and the ladder's card show
  goCore() { const s = S(), h = s && s.hub; if (!h) return; this.select(h.r, h.c); this.focusCell(h.r, h.c); const b = $('#panel [data-act="upgrade"]'); if (b) b.scrollIntoView({ block: 'center' }); },
  upgrade(r, c) {
    const up = MetaAdapter.upgrade(r, c); if (!up || !up.next) return;
    if (up.next.coreFirst) { this.goCore(); return; }   /*gr:core*/
    /*core:verb*/ if (up.next.locked) { this.toast(up.next.locked, 'warn', { icon: 'upgrade', chip: 'Upgrade' }); Sound.error(); return; }
    const s = S(); if (s && s.credits < up.next.cost) { this.toast(`Need ${Fmt.n(up.next.cost - s.credits)} more credits`, 'warn'); return; }
    // upgradeModule answers { ok, why }: a refusal is an object too, so it is read, not taken as true
    const res = MetaAdapter.upgradeModule(r, c);
    if (res && res.ok !== false) { const nm = S() && S().grid[r][c] && MODULES[S().grid[r][c].id] ? MODULES[S().grid[r][c].id].name : 'The building'; this.toast(`${nm} upgrading to level ${up.lvl + 1} ${MID2} ${Fmt.dur(res.totalMs || 0)}`, 'good', { icon: 'upgrade', chip: 'Upgrade' }); Sound.click(); }   /*core:verbNote*/
    else { this.toast((res && res.why) || 'The upgrade could not start', 'warn', { icon: 'upgrade', chip: 'Upgrade' }); Sound.error(); }
    this.refresh();
  },
  demolish(r, c) {
    const s = S(); const m = s && s.grid[r] && s.grid[r][c]; if (!m) return;
    const hp = MetaAdapter.hopper(r, c), d = MODULES[m.id];
    this.confirm(`Scrap ${d.name}?`, `Scrapping returns <b>${Fmt.n(Math.round(Sim.costOf(m.id) * 0.5))}</b> credits.${hp && hp.bank >= 1 ? ` The <b>${Fmt.n(Math.floor(hp.bank))}</b> credits banked in its hopper are lost.` : ''}${Sim.gradeOf(r, c) > 3 ? ` Its <b>level ${Sim.gradeOf(r, c)}</b> goes with it: a new one starts at level 1.` : ''}`, () => {   /*gr:scrap*/
      if (Sim.demolish(r, c)) { this.deselect(); Sound.close(); }
    }, { yes: 'Scrap it', danger: true, tag: 'Confirm' });
  },
  rename(name) {
    const s = S(); if (!s) return;
    const n = /*qa:L5*/ typeof Meta !== 'undefined' && Meta && Meta.cleanName ? Meta.cleanName(name) : String(name || '').trim().slice(0, 28); if (!n) { this.toast('Type a name first', 'warn', { chip: 'Station' }); return; } if (n === s.name) { this.toast('That is already the name. Type a new one, then tap Rename', 'info', { chip: 'Station' }); const i = $('#station-name-input'); if (i) { i.focus(); i.select(); } return; }   /*why*/
    s.name = n; if (has(Sim, 'emit')) Sim.emit('change'); call(Sim, 'save', [], undefined);
    this.toast(`Registry updated: ${n} ${MID2} ${regOf(n)}`, 'good', { chip: 'Station' });
  },
  lendDialog(companyId) {
    const s = S(); const co = s && s.companies[companyId], c = coDef(companyId); if (!co || !c) return;
    const rate = Math.round((0.25 - co.trust / 100 * 0.1) * 100), max = Math.max(0, Math.floor(s.credits));
    Overlays.modal({
      kind: 'lend', tag: `Loan desk ${MID2} ${Fmt.day(s.day)} ${MID2} ${c.name}`, title: `Lend to ${c.name}`,
      html: `Trust <span class="num">${co.trust}/100</span> sets the rate at <b>${rate}%</b>, repaid over 10 days. Lower trust means a higher rate but a real chance of default. You have <span class="num">${Fmt.n(max)}</span> credits.`,
      extra: `<input type="number" id="lend-amt" class="input" min="500" step="100" max="${max}" value="${Math.min(max, 2000)}" aria-label="Loan amount">`,
      actions: [{ label: 'Lend', primary: true, fn: () => { const inp = $('#lend-amt'); Sim.lend(companyId, inp ? +inp.value : 0); } }, { label: 'Cancel', ghost: true }],
    });
  },
  travel(id) {
    const def = MetaAdapter.sectorDef(id);
    Sound.warp();
    const p = EngineAdapter.fx('warp');
    document.body.setAttribute('data-warp', '');
    const go = () => {
      // Meta refuses locked or unknown sectors; a success emits sector 'switched', which the engine
      // follows with its own setSector (no second rebuild here)
      const res = MetaAdapter.switchSector(id);
      const ok = res === true || (res && typeof res === 'object' && res.ok !== false && !res.why);
      document.body.removeAttribute('data-warp');
      if (!ok) { this.toast((res && res.why) || `${def.name || id} is not open yet`, 'warn'); Sound.error(); this.refresh(); return; }
      document.body.setAttribute('data-sector', id);
      this.toast(`Arrived at ${def.name || id}`, 'info', { icon: 'planet', chip: 'Sector' });
      this.refresh();
      if (this.panel === 'map' && this._inst && this._inst.pick) this._inst.pick(id);
    };
    if (p && typeof p.then === 'function') p.then(go, go); else setTimeout(go, Motion.reduced() ? 0 : 450);
  },
  unlock(id, withAM) {
    const def = MetaAdapter.sectorDef(id), amCost = def.unlock && (def.unlock.am || def.unlock.AM);
    const doIt = () => {
      const res = MetaAdapter.unlockSector(id, withAM);
      const ok = res === true || (res && res.ok !== false);
      if (!ok) { this.toast((res && res.why) || 'That route is not open yet', 'warn'); Sound.error(); }
      this.refresh();
    };
    if (withAM) this.confirm(`Unlock ${def.name}?`, `Open the route now for <b class="c-am">${amCost} AM</b>. You have ${Fmt.n(MetaAdapter.am())} AM.`, doIt, { kind: 'store', yes: `Unlock ${MID2} ${amCost} AM`, am: true, tag: 'Antimatter' });
    else this.confirm(`Unlock ${def.name}?`, `${esc(def.flavour || def.flavor || 'A new station, a new world, the same wallet.')}${def.unlock && def.unlock.credits ? `<br><br>Costs <b>${Fmt.n(def.unlock.credits)}</b> credits.` : ''}`, doIt, { yes: 'Unlock', tag: 'Galaxy' });
  },
  launch(sectorId) {
    const res = MetaAdapter.launchExpedition(sectorId);
    const ok = res === true || (res && res.ok !== false);
    if (ok) { Sound.open(); this.toast(`Expedition launched to ${MetaAdapter.sectorDef(sectorId).name || sectorId}`, 'info', { icon: 'expeditions', chip: 'Expedition' }); }
    else { this.toast((res && res.why) || 'The expedition could not launch', 'warn'); Sound.error(); }
    this.refresh();
  },
  debrief(id, btn) {
    const x = MetaAdapter.expeditions().find(e => String(e.id) === String(id));
    const loot = MetaAdapter.claimExpedition(id);
    if (!loot) { this.toast('Debrief needs the station link (Meta)', 'warn'); return; }
    this.celebrate('expedition', { sector: x ? x.sector : '', loot });
    if (loot.credits) Overlays.fly(btn || $('#panel'), this.anchor('credits'), { n: 8, icon: 'credits', onHit: () => this.anchorHit('credits') });
    if (loot.am) Overlays.fly(btn || $('#panel'), this.anchor('am'), { n: 6, icon: 'am', hue: 'am', onHit: () => this.anchorHit('am') });
    this.refresh();
  },
  instantReturn(id) {
    const x = MetaAdapter.expeditions().find(e => String(e.id) === String(id)); if (!x) { this.toast('That expedition is already home', 'info'); this.refresh(); return; }   // 1231: a save numbers its expeditions, the button carries text: the two never matched and the tap did nothing
    const am = Math.max(1, Math.ceil(Math.max(0, x.endsAt - Date.now()) / 60000 / 8));
    this.confirm('Bring them home now?', `Instant return from <b>${esc(MetaAdapter.sectorDef(x.sector).name || x.sector)}</b> for <b class="c-am">${am} AM</b>. The loot is the same.`, () => {
      /*qa:M3return*/ const res = MetaAdapter.skipExpedition(id); if (!res || res.ok === false) { this.toast((res && res.why) || 'Not enough Antimatter', 'bad'); Sound.error(); }
      this.refresh();
    }, { kind: 'store', yes: `Return ${MID2} ${am} AM`, am: true, tag: 'Antimatter' });
  },
  claimMission(id, btn) {
    const m = MetaAdapter.missions().find(x => x.id === id);
    const res = MetaAdapter.claimMission(id);
    if (res === false || res == null) { this.toast('Claiming needs the station link (Meta)', 'warn'); return; }
    const reward = (res && typeof res === 'object' && (res.credits || res.am || res.xp)) ? res : (m && m.reward) || {};
    const from = btn || $('#panel');
    if (reward.credits) Overlays.fly(from, this.anchor('credits'), { n: 8, icon: 'credits', onHit: () => this.anchorHit('credits') });
    if (reward.am) Overlays.fly(from, this.anchor('am'), { n: 6, icon: 'am', hue: 'am', onHit: () => this.anchorHit('am') });
    if (reward.xp) Overlays.fly(from, this.anchor('rank'), { n: 4, icon: 'xp', hue: 'ice', onHit: () => this.anchorHit('rank') });
    this.celebrate('mission', { title: m ? m.title : 'Mission complete', reward });
    this.refresh();
  },
  // Store.purchase never rejects: { ok, granted, pending, cancelled, redirect, error, message }.
  // Outcomes toast / celebrate through the bus `purchase` event (onPurchase); only the redirect is handled here.
  purchase(sku, btn) {
    const item = StoreAdapter.catalog().find(i => i.sku === sku);
    if (!item || item.owned) return;
    btn && btn.classList.add('busy');
    StoreAdapter.purchase(sku).then(res => {
      btn && btn.classList.remove('busy');
      if (res && res.redirect) this.toast('Redirecting to checkout…', 'info', { chip: 'Store', ms: 8000 });
      else if (res && !res.ok && !res.cancelled && res.error && !StoreAdapter.present()) this.toast(res.message || res.error, 'bad', { chip: 'Store' });
      this.refresh();
    }).catch(() => { btn && btn.classList.remove('busy'); this.toast('The store did not answer', 'bad'); });
  },

  // ---------------------------------------------------------- TREASURY.md: the Specials and the Treasury (Store panel data)
  // offers {on, list, why}: on = this build has a store Worker to ask; treasury {data, why}: signed in only
  shop() { return this._shop || (this._shop = { offers: { on: false, list: null, why: null, busy: false }, treasury: { data: null, why: null, busy: false } }); },
  // asks the store Worker for the Specials and the account for the Treasury; the Store panel redraws when either answers
  shopRefresh(o = {}) {
    const sh = this.shop(), redraw = () => { if (this.panel === 'store' && this._inst) this._inst.update(); };
    sh.offers.on = StoreAdapter.offersOn();
    if (sh.offers.on && !sh.offers.busy) {
      sh.offers.busy = true;
      StoreAdapter.offers(!!o.force).then(r => {
        sh.offers.busy = false;
        // Theme packs (ids pack_* and packs_*): Packs.offers keeps the ones this build may sell and the player can still use
        // (packs.js); without packs.js the shop leaves them all out, as it did before a station could wear one.
        if (r && r.ok) { sh.offers.list = (typeof Packs !== 'undefined' && Packs.offers ? Packs.offers(r.offers || []) : (r.offers || []).filter(x => !/^packs?_/.test(x.id))); sh.offers.why = null; }   /*pk*/ else { sh.offers.why = (r && r.why) || 'error'; if (r && r.why === 'no-backend') sh.offers.on = false; }
        redraw();
      });
    }
    if (!AccountAdapter.state().signedIn || !StoreAdapter.canDeposit()) { sh.treasury.data = null; sh.treasury.why = null; }
    else if (!sh.treasury.busy) {
      sh.treasury.busy = true;
      StoreAdapter.treasury().then(r => {
        sh.treasury.busy = false;
        if (r && r.ok) { sh.treasury.data = r.treasury; sh.treasury.why = null; } else sh.treasury.why = (r && r.why) || 'error';
        redraw();
      });
    }
  },
  purchaseOffer(id, btn) {
    const offer = (this.shop().offers.list || []).find(x => x.id === id); if (!offer) return;
    btn && btn.classList.add('busy');
    StoreAdapter.purchase(offer.sku, { offer }).then(res => {
      btn && btn.classList.remove('busy');
      if (res && res.redirect) this.toast('Redirecting to checkout…', 'info', { chip: 'Store', ms: 8000 });
      else if (res && !res.ok && res.error && !res.mode) { this.toast(res.message || 'That special is not available', 'warn', { chip: 'Store' }); this.shopRefresh({ force: true }); }   // refused before any checkout
      this.refresh();
    }).catch(() => { btn && btn.classList.remove('busy'); this.toast('The store did not answer', 'bad'); });
  },
  // After a purchase went into the Treasury (Sim 'purchase' {treasury, deposited, balance}): bring it into this city now?
  // Bring it here is the default; keepsakes need no answer, they reach every game on their own.
  treasurySheet(d, tries = 0) {
    const c = d.deposited || { gold: 0, hours: 0, items: [] }, s = S(), where = (s && s.name) || 'your station', sh = this.shop();
    if (d.balance) { sh.treasury.data = d.balance; sh.treasury.why = null; }
    // back from checkout the title is still up, and the away report may be open: the sheet waits its turn (it never replaces one)
    if ((!this.started || Overlays.anyOpen() || (typeof Tutorial !== 'undefined' && Tutorial && Tutorial.active)) && tries < 200) { setTimeout(() => this.treasurySheet(d, tries + 1), 600); return; }
    const item = StoreAdapter.catalog().find(i => i.sku === d.sku) || {}, bring = c.gold > 0 || c.hours > 0, what = shopContentLine(c);
    const html = `<div class="sheet-kicker">Treasury ${MID2} ${esc(d.title || item.title || 'Purchase')}</div>` +
      `<h2 class="sheet-title">${bring ? `Bring it into ${esc(where)} now?` : 'In your Treasury'}</h2>` +
      `<p class="sheet-lead">Your purchase is in your Treasury, shared by every game on your account.</p>` +
      (what ? `<p class="tre-what">${esc(Fmt.cap(what))}</p>` : '') +
      (c.items && c.items.length ? `<p class="fine">${icon('award', 12)}<span>Keepsakes reach every game on their own, this one included.</span></p>` : '');
    const actions = bring
      ? [{ id: 'bring', label: 'Bring it here', primary: true, icon: 'collect', fn: () => { this.treasuryBring(c.gold, c.hours); } }, { id: 'keep', label: 'Keep it in the Treasury', ghost: true }]
      : [{ id: 'ok', label: 'Close', primary: true }];
    Overlays.sheet({ id: 'treasury', hue: 'am', html, actions });
    if (c.items && c.items.length && typeof Gifts !== 'undefined' && Gifts && typeof Gifts.checkNow === 'function') Gifts.checkNow({ again: true }).catch(() => {});   // the keepsake for this world
    if (this.panel === 'store' && this._inst) this._inst.update();
  },
  // Bring here: whole Antimatter and hours (one decimal) from the Treasury; the gift arrives through presence (giftArrived)
  treasuryBring(gold, hours, btn) {
    if (this._bringing) return;
    this._bringing = true; btn && btn.classList.add('busy');
    StoreAdapter.withdraw(gold, hours).then(r => {
      this._bringing = false; btn && btn.classList.remove('busy');
      const sh = this.shop();
      if (r && r.ok) { if (r.treasury) { sh.treasury.data = r.treasury; sh.treasury.why = null; } }
      else if (r && r.why === 'nothing') this.toast('Choose how much to bring here first', 'warn', { chip: 'Treasury' });
      else { this.toast(r && r.why === 'insufficient' ? 'The Treasury holds less than that now' : 'The Treasury did not answer. Nothing left it; try again in a moment.', 'warn', { chip: 'Treasury' }); this.shopRefresh(); }
      if (this.panel === 'store' && this._inst) this._inst.update();
    });
  },
  // Gifts.ui.arrived: {kind: 'treasury'|'keepsake', asked, credits, am, hours, items, names}. The player's own Bring here is a
  // reward card; anything that came on its own (after a reload, a keepsake bought in another game) is a notice.
  giftArrived(g) {
    const s = S(), where = (s && s.name) || 'your station';
    if (g.kind === 'treasury') {
      const reward = {}; if (g.credits) reward.credits = g.credits; if (g.am) reward.am = g.am; if (g.names && g.names.length) reward.items = g.names;
      if (g.asked) {
        this.celebrate('purchase', { kicker: 'From your Treasury', title: `Brought into ${where}`, reward });
        const from = $('#panel') || $('#rail');
        if (g.am) Overlays.fly(from, this.anchor('am'), { n: Math.min(14, Math.max(6, Math.round(g.am / 40))), icon: 'am', hue: 'am', onHit: () => this.anchorHit('am') });
        if (g.credits) Overlays.fly(from, this.anchor('credits'), { n: 10, icon: 'credits', onHit: () => this.anchorHit('credits') });
      } else {
        const parts = [g.credits ? `+${Fmt.n(g.credits)} credits` : '', g.am ? `+${Fmt.n(g.am)} Antimatter` : ''].filter(Boolean).join(', ');
        this.toast(`From your Treasury: ${parts || 'delivered'}`, 'good', { chip: 'Treasury', icon: 'collect' });
      }
    } else {
      const names = (g.names || []).join(', '), dress = (g.items || []).some(i => i === 'founder' || i === 'liveries');
      this.toast(`${names}: yours in ${where} too`, 'good', { chip: 'Treasury', icon: 'award', ms: 7000, ...(dress ? { action: { label: 'Choose', fn: () => this.openLiveries() } } : {}) });
    }
    this.refresh();
    if (this.panel === 'store') this.shopRefresh();
    return true;
  },
  // Store.restore(email?) -> { ok, mode, applied: [...], found, message, error }
  restore(email) {
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { this.toast('That does not look like an email address', 'warn'); return; }
    StoreAdapter.restore(email || undefined).then(res => {
      if (!res) return;
      const n = Array.isArray(res.applied) ? res.applied.length : 0, t = Array.isArray(res.deposited) ? res.deposited.filter(x => !x.duplicate).length : 0;
      if (!res.ok) this.toast(res.message || 'Restore failed', 'bad', { chip: 'Store' });
      else if (t) { this.toast(`Restored ${Fmt.plural(t, 'purchase')} to your Treasury`, 'good', { chip: 'Store' }); if (this.panel === 'store') this.shopRefresh(); }
      else if (res.waiting) this.toast('The Treasury did not answer. Your purchases are safe; restore again in a moment.', 'warn', { chip: 'Store' });
      else if (n) this.toast(`Restored ${Fmt.plural(n, 'purchase')}`, 'good', { chip: 'Store' });
      else this.toast(res.message || (res.found ? 'Everything is already applied' : 'Nothing to restore'), 'info', { chip: 'Store' });
      this.refresh();
    });
  },
  // A5 liveries: a swatch card click applies an owned livery, spends a livery token on a sector livery, or points at the Store
  chooseLivery(id) {
    const L = MetaAdapter.liveries().find(l => l.id === id); if (!L) return;
    if (L.owned) {
      const r = MetaAdapter.setLivery(id);
      if (r && r.ok) { if (r.changed) this.toast(`${L.name} livery applied`, 'good', { chip: 'Livery', icon: 'ship' }); }
      else { this.toast((r && r.why) || 'That livery is not yours yet', 'warn', { chip: 'Livery' }); Sound.error(); }
      this.refresh(); return;
    }
    const tokens = MetaAdapter.liveryTokens();
    if (L.id !== 'founder' && tokens > 0) {
      this.confirm(`Spend a livery token on ${L.name}?`, `You hold ${Fmt.plural(tokens, 'livery token')}. ${esc(L.name)} becomes yours for good and goes on the station now.`, () => {
        const r = MetaAdapter.redeemLiveryToken(id);
        if (r && r.ok) { MetaAdapter.setLivery(id); this.toast(`${L.name} livery is yours${r.left ? ` ${MID2} ${Fmt.plural(r.left, 'token')} left` : ''}`, 'good', { chip: 'Livery', icon: 'ship' }); }
        else { this.toast((r && r.why) || 'The token could not be spent', 'warn', { chip: 'Livery' }); Sound.error(); }
        this.refresh();
      }, { yes: 'Spend the token' });
      return;
    }
    if (StoreAdapter.off()) { this.toast(L.id === 'founder' ? "The Founder's Charter livery is not available in this version" : 'A sector livery is yours for a livery token, earned on day 7 of your streak', 'info', { chip: 'Livery', icon: 'ship', ms: 7000 }); return; }
    this.toast(L.id === 'founder' ? "The Founder's Charter is sold in the Store" : 'The six sector liveries are a set in the Store, or one for a livery token on day 7 of your streak', 'info', { chip: 'Livery', icon: 'ship', ms: 7000, action: { label: 'Store', fn: () => this.openPanel('store') } });
  },
  openLiveries() {
    this.openPanel('settings');
    requestAnimationFrame(() => { const el = $('#livery-shelf'); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'start', behavior: document.body.getAttribute('data-motion') === 'reduced' ? 'auto' : 'smooth' }); });
  },
  setSetting(key, value) {
    const st = MetaAdapter.settings();
    if (key === 'perf') value = value === 'auto' ? 'auto' : Number(value);
    st[key] = value;
    if (key === 'motion') Motion.setOverride(value);
    else if (key === 'perf') EngineAdapter.setPerf(value);
    else if (key === 'perfTag') { const t = $('#perf-tag'); if (t) t.hidden = !value; }
    MetaAdapter.saveSettings();
  },
  scrapStation() {
    this.confirm('Scrap this station?', 'A fresh Core Hub takes its place in this sector. Your rank, Antimatter, registry and other sectors stay.', () => {
      this.confirm('Really scrap it?', 'Every module here is gone for good.', () => {
        if (MetaAdapter.scrapStation()) { EngineAdapter.setSelected(null); EngineAdapter.setPlacing(null); const s = S(); EngineAdapter.setSector(MetaAdapter.sectorDef(MetaAdapter.activeSector()), s); this.resetProgress(); this.toast('New station commissioned', 'good'); this.refresh(); }
      }, { yes: 'Scrap everything', danger: true });
    }, { yes: 'Continue', danger: true });
  },
  resetProfile() {
    this.confirm('Reset the whole profile?', IN_STORE_APP() ? 'Every sector, your rank, Antimatter and the registry are erased from this device.' : 'Every sector, your rank, Antimatter and the registry are erased from this browser.', () => {
      this.confirm('Last chance', StoreAdapter.off() ? 'This cannot be undone.' : 'This cannot be undone. Purchases can be restored from the Store later.', () => MetaAdapter.resetProfile(), { yes: 'Erase everything', danger: true });
    }, { yes: 'Continue', danger: true });
  },

  // ---------------------------------------------------------- new station (0.4)
  resetProgress() {
    this.sig = {};
    const rb = $('.rail-btn[data-panel="build"]'); if (rb) rb.classList.add('pulse');
    this._alert = { kind: null, until: 0 };
    if (this._inst) this._inst.update();
  },

  // ---------------------------------------------------------- title screen helpers (5.4; main.js owns the flow)
  // data = { name, day, level, credits, am, banked, rank: { level, title }, sector, thumb: HTMLCanvasElement|null, livery?: name }
  setTitleResume(data) {
    const meta = $('#resume-meta'), rank = $('#resume-rank'), name = $('#resume-name'), thumb = $('#title-thumb');
    const livery = data.livery || (MetaAdapter.livery() || {}).name || '';                       // A5: the active livery name
    if (rank) rank.textContent = data.rank ? `Commander ${MID2} Rank ${data.rank.level} ${data.rank.title}` : 'Commander';
    const badge = $('#resume-badge');   // A6.3: the rank badge on the resume card
    if (badge) { const url = data.rank ? Art.url('badges', Art.rankId(data.rank.level), 44) : null; if (url) { badge.src = url; badge.alt = `Rank ${data.rank.level} badge`; badge.hidden = false; } else badge.hidden = true; }
    if (name) name.textContent = data.name || '';
    if (meta) meta.innerHTML = `<span>${esc(MetaAdapter.sectorDef(data.sector || 'home').name || 'Home')}</span><span>${Fmt.day(data.day || 1)}</span><span>L${data.level || 1} ${esc(TIER_NAMES[data.level || 1] || '')}</span><span class="c-amber-hi">${Fmt.n(data.credits || 0)} cr</span><span class="c-am">${Fmt.n(data.am || 0)} AM</span>${data.banked ? `<span class="c-good">${Fmt.n(data.banked)} cr waiting</span>` : ''}${livery ? `<span class="c-rose resume-livery">${esc(livery)} livery</span>` : ''}`;
    if (thumb && data.thumb) { thumb.width = data.thumb.width; thumb.height = data.thumb.height; thumb.getContext('2d').drawImage(data.thumb, 0, 0); }
  },
};
