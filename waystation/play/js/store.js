// ============================================================
// PORT SOLACE — store: catalog, providers (sandbox | stripe), purchase, claim, restore
// DESIGN2.md section 7 (7.1 catalog, 7.2 client, 7.4 server contract).
// Classic script; exposes the `Store` global (0.2). No framework, no bundler.
//
// Modes (7.2):
//   sandbox  default. Purchases are free and local: a confirm, 600ms of simulated
//            latency, then the grant. Nothing leaves the browser.
//   stripe   POST {apiBase}/checkout then redirect to Stripe Checkout; on return,
//            Store.resume() claims the session once through GET {apiBase}/claim.
//
// Integration (what the other engineers wire up):
//   H  sets Store.ui.confirm({sku, title, priceLabel, testMode}) -> Promise<bool>
//      and listens to Sim 'purchase' {sku, granted, mode, grantId} (0.6).
//   S  provides STORE_CATALOG (7.1) and Meta.addAM / addCredits / totalRate /
//      unlockAllSectors / grantEntitlement / hasEntitlement / profile.playerId.
//   main calls Store.flush() after Meta.init (applies grants queued while Meta was
//      absent, reconciles the player id) and Store.resume() once on load.
//
// The Treasury and the Specials (TREASURY.md sections 2, 3 and 6):
//   Store.offers()  GET {apiBase}/offers?game&playerId&level&region: the specials this player may buy now. Fetched only
//                   where a store Worker answers this build: stripe mode, or sandbox mode with its own apiBase (a staging
//                   build). A sandbox forced over a live page (localStorage, local testing) has none: {ok:false, why:'no-backend'}.
//   purchase(sku, {offer})  a special sells at its sku's price and brings its own content {gold, hours, items}.
//   Where a purchase goes (settle): signed in, POST {account}/treasury/deposit (sandbox mode: with `sandbox`); the HUD then
//                   gets Sim 'purchase' {treasury:true, deposited} and asks whether to bring it here. Any failure, or signed
//                   out: applied to this world exactly as before, so a paid purchase is never lost. A deposited grant is
//                   recorded in the profile (sku 'treasury'), so a later restore never applies it here as well.
//   Store.treasury() / Store.withdraw(gold, hours)  the account's balances and Bring here (a gift that presence delivers).
//   hours become money at max(hours * 60 * Meta.totalRate(), hours * 5000 * Sim.priceMul()) (Store.hoursToMoney).
//
// The season pass (PASS-1218.md, workers/shared/season.js): two skus outside the Store's catalog, season_pass and
// season_pass_plus, bought from the Events tab (ui/liveops-panel.js). Store.pass() asks GET {apiBase}/pass for this season:
// whether this city has it and whether each product is for sale here (the web: the store's Stripe account has its price; a
// store app: the app's own product is approved, as for every other product; 'off': never). What a pass brings is its season's
// keepsakes, pass_YYYY_MM (and passplus_YYYY_MM for the bundle), named by the store, never by this page's clock; they go to
// the Treasury like any keepsake and are also granted here at once, so the lane opens without waiting for /presence.
// ============================================================
'use strict';

const Store = (() => {
  // ---------------------------------------------------------- constants
  // 'off': the game runs inside a store app (appShell below) that has no billing of its own here (the App Store app before
  // 1.1.0, or a store app whose billing did not answer): it sells nothing, no checkout, no specials, no restore by email.
  // 'native': the store app's own billing (Apple, Google Play, Microsoft), which Apple 3.1.1, Google's payments policy and
  // Microsoft 10.8.1 require for a game's digital goods. Products: ../../workers/shared/products.js (bta.<sku>,
  // bta.offer.<id>). The store Worker checks the store's proof (/claim/native) and writes the usual grant, so the Treasury,
  // the Specials and the signed-out grant work as after a Stripe checkout.
  const MODES = new Set(['sandbox', 'stripe', 'off', 'native']);
  const SHELLS = new Set(['android', 'windows', 'ios']);   // ?app=<shell> on the store app's start URL
  const NON_CONSUMABLE = new Set(['pass', 'cosmetic']);      // bought once, owned forever
  const SIM_EVENTS = new Set(['purchase']);                  // 0.6: only `purchase` crosses to the Sim bus
  const LEDGER_CAP = 300;                                    // local grant history length
  const SECTOR_LIVERIES = ['sable', 'kessler', 'thessaly', 'marrow', 'oros', 'keth'];

  const KEYS = {
    config:   'portsolace.store',            // JSON override of the <meta> config (local testing)
    pending:  'portsolace.store.pending',    // grants waiting for Meta: [{grantId, sku, mode, at}]
    grants:   'portsolace.store.grants',     // local ledger when Meta is absent: [{grantId, sku, mode, at}]
    inflight: 'portsolace.store.inflight',   // the checkout we left the page for: {sku, sessionId, at, unclaimed}
    playerId: 'portsolace.playerId',         // uuid used until Meta.profile.playerId exists
  };

  const DEFAULTS = { mode: 'sandbox', apiBase: '', successPath: '', latencyMs: 600 };
  // TREASURY.md: what one purchase or one gift may carry, and the ids an offer or a keepsake may have
  const MAX_GOLD = 100000, MAX_HOURS = 10000, MAX_ITEMS = 10;
  const ITEM_RE = /^[a-z][a-z0-9_]{0,39}$/, OFFER_RE = /^[A-Za-z0-9_-]{1,40}$/;
  const OFFERS_FRESH_MS = 30e3;                              // the panel asks every minute; a second ask within this answers from memory
  // the season pass (workers/shared/season.js PASS_CATALOG): bought from the Events tab, not listed in the Store
  const PASS_ENTRIES = [
    { sku: 'season_pass', kind: 'season', title: 'Season Pass', desc: "This season's premium lane on the season track, in every game on your account.", amount: 0, grant: {}, priceCents: 499, priceLabel: '$4.99', badge: null, steps: 0 },
    { sku: 'season_pass_plus', kind: 'season', title: 'Season Pass + 10 steps', desc: "This season's premium lane and ten steps of the track at once, in every game on your account.", amount: 0, grant: {}, priceCents: 999, priceLabel: '$9.99', badge: null, steps: 10 },
  ];
  const PASS_ITEM_RE = /^pass(plus)?_(\d{4})_(0[1-9]|1[0-2])$/;
  const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const isPassEntry = e => !!e && e.kind === 'season';
  const seasonNow = () => new Date(Date.now()).toISOString().slice(0, 7);
  // what a pass brings for a season: the same keepsakes the store names (workers/shared/season.js passContent)
  const passContent = (sku, season) => ({ gold: 0, hours: 0, items: [`pass_${season.replace('-', '_')}`].concat(sku === 'season_pass_plus' ? [`passplus_${season.replace('-', '_')}`] : []) });
  // a pass keepsake as an entry, so gifts and the history name it ("Season Pass, December 2026")
  function passItemEntry(id) {
    const m = PASS_ITEM_RE.exec(String(id || '')); if (!m) return null;
    const when = `${MONTH_NAMES[Number(m[3]) - 1]} ${m[2]}`;
    return { sku: id, kind: 'keepsake', title: m[1] ? `Season Pass steps, ${when}` : `Season Pass, ${when}`, desc: '', amount: 0, grant: {}, priceCents: 0, priceLabel: '', badge: null };
  }

  // ---------------------------------------------------------- 7.1 catalog (inline copy; used when STORE_CATALOG is absent)
  const FALLBACK_CATALOG = [
    { sku: 'am_50',  kind: 'am', title: '50 Antimatter',  desc: 'A pocketful of Antimatter. Skip a build, call an expedition home.',
      amount: 50,  grant: { am: 50 },  priceCents: 199 },
    { sku: 'am_140', kind: 'am', title: '140 Antimatter', desc: '140 Antimatter, 12% more than buying small.',
      amount: 140, grant: { am: 140 }, priceCents: 499, badge: 'Popular' },
    { sku: 'am_320', kind: 'am', title: '320 Antimatter', desc: '320 Antimatter, 28% more than buying small.',
      amount: 320, grant: { am: 320 }, priceCents: 999 },
    { sku: 'am_900', kind: 'am', title: '900 Antimatter', desc: '900 Antimatter, 80% more than buying small.',
      amount: 900, grant: { am: 900 }, priceCents: 2499, badge: 'Best value' },
    { sku: 'credits_s', kind: 'credits', title: 'Relief Convoy', desc: 'Two hours of your whole station\'s income, delivered now (at least 10,000 credits).',
      amount: 2, grant: { credits: { hours: 2, min: 10000 } }, priceCents: 199 },
    { sku: 'credits_l', kind: 'credits', title: 'Trade Fleet', desc: 'Eight hours of your whole station\'s income, delivered now (at least 40,000 credits).',
      amount: 8, grant: { credits: { hours: 8, min: 40000 } }, priceCents: 599 },
    { sku: 'sector_pass', kind: 'pass', title: 'Sector Pass', desc: 'Every sector unlocked for this profile. No charts, no waiting.',
      amount: 0, grant: { unlockAll: true, entitlement: 'sector_pass' }, priceCents: 999 },
    { sku: 'founder', kind: 'cosmetic', title: 'Founder\'s Charter', desc: 'The Founder\'s livery (ivory and amber station strip), the title "Founder" and 100 Antimatter.',
      amount: 100, grant: { am: 100, entitlement: 'founder', payload: { livery: 'founder', title: 'Founder' } }, priceCents: 499 },
    { sku: 'liveries', kind: 'cosmetic', title: 'Sector Liveries', desc: 'The six sector liveries for your station.',
      amount: 0, grant: { entitlement: 'liveries', payload: { liveries: SECTOR_LIVERIES } }, priceCents: 299 },
  ];
  const FALLBACK_BY_SKU = Object.fromEntries(FALLBACK_CATALOG.map(e => [e.sku, e]));

  // ---------------------------------------------------------- state
  const config = { ...DEFAULTS };
  const listeners = {};
  const warnings = [];
  let catalogCache = null;
  let catalogSource = null;      // 'data2' | 'fallback'
  let busy = false;
  let offersMemo = { at: 0, key: '', list: null };   // the last answer of GET /offers

  class StoreError extends Error {
    constructor(code, message, status) { super(message); this.code = code; this.status = status || 0; }
  }

  // ---------------------------------------------------------- environment helpers (every browser global is optional)
  const hasDoc = () => typeof document !== 'undefined' && !!document;
  const hasLoc = () => typeof location !== 'undefined' && !!location;
  const warn = msg => { if (!warnings.includes(msg)) warnings.push(msg); };
  const delay = ms => new Promise(res => setTimeout(res, ms));
  const enc = v => encodeURIComponent(String(v));

  // The store apps open play/?app=android (Google Play) or ?app=windows (Microsoft Store); a Trusted Web Activity also
  // arrives with the referrer android-app://<our app's id> (any other android-app:// is a link tapped in some other app,
  // such as Facebook, and opened in the browser: a web visit). The answer is kept for this visit in sessionStorage (a store app's
  // reloads keep it; a browser tab on the same device never picks it up) and the parameter leaves the address bar.
  // Two signals need no parameter: the App Store app's user agent carries BuildTheAgesApp/<version> (so a page iOS
  // reloads after ending it for memory still knows), and the Microsoft Store app is an installed web app on Windows
  // (display-mode standalone; Edge may later reset its start address to the manifest's plain "/"). A copy of the site
  // installed from Chrome or Edge on Windows counts as the Windows app too, and so sells nothing.
  let shellMemo;
  function appShell() {
    if (shellMemo !== undefined) return shellMemo;
    let shell = '';
    try {
      const p = hasLoc() && typeof location.search === 'string' ? new URLSearchParams(location.search).get('app') : null;
      const ref = typeof document !== 'undefined' && document && typeof document.referrer === 'string' ? document.referrer : '';
      const ua = typeof navigator !== 'undefined' && navigator && typeof navigator.userAgent === 'string' ? navigator.userAgent : '';
      const standalone = typeof matchMedia === 'function' && matchMedia('(display-mode: standalone)').matches;
      const ss = typeof sessionStorage !== 'undefined' ? sessionStorage : null;
      if (p && SHELLS.has(p.toLowerCase())) shell = p.toLowerCase();
      else if (/BuildTheAgesApp\//.test(ua)) shell = 'ios';
      else if (/^android-app:\/\/com\.primesignalmarketing\.buildtheages(\/|$)/.test(ref)) shell = 'android';
      else if (ref.startsWith('app-info://') || (standalone && /Windows/.test(ua))) shell = 'windows';
      else if (ss) { const v = ss.getItem('portsolace.app'); if (v && SHELLS.has(v)) shell = v; }
      if (shell && ss) ss.setItem('portsolace.app', shell);
    } catch (e) { /* no storage or a malformed address: a plain browser visit */ }
    shellMemo = shell;
    if (appParamInUrl()) stripQuery(['app']);
    return shell;
  }
  // ---------------------------------------------------------- the store apps' own billing ('native' mode)
  // One shape for every store: {store, products(ids) -> {id: priceLabel}, buy(productId, accountToken) -> proof,
  // finish(proof), pending() -> [proof]}. A proof is {store, productId, transaction | purchaseToken, ref}.
  const DG_GOOGLE = 'https://play.google.com/billing', DG_MICROSOFT = 'https://store.microsoft.com/billing';
  let nativeMemo, nativePrices = {}, nativeDead = false;
  function nativeStore() {
    if (nativeMemo !== undefined) return nativeMemo;
    nativeMemo = null;
    const shell = appShell(), w = typeof window !== 'undefined' ? window : null;
    try {
      if (shell === 'ios' && w && w.BTANative && w.BTANative.store === true && typeof w.BTANative.storeBuy === 'function') nativeMemo = appleStore(w.BTANative);
      else if ((shell === 'android' || shell === 'windows') && w && typeof w.getDigitalGoodsService === 'function' && typeof w.PaymentRequest === 'function') nativeMemo = digitalGoodsStore(shell === 'android' ? 'google' : 'microsoft', shell === 'android' ? DG_GOOGLE : DG_MICROSOFT);
    } catch (e) { nativeMemo = null; }
    return nativeMemo;
  }
  function appleStore(b) {
    return {
      store: 'apple',
      async products(ids) { const l = await b.storeProducts(ids); const out = {}; (Array.isArray(l) ? l : []).forEach(p => { if (p && typeof p.id === 'string' && typeof p.price === 'string') out[p.id] = p.price; }); return out; },
      async buy(productId, token) { const r = await b.storeBuy(productId, token); return { store: 'apple', productId: r.productId || productId, transaction: r.transaction, ref: String(r.transactionId || '') }; },
      async finish(proof) { if (proof && proof.ref) await b.storeFinish(proof.ref); },
      async pending() { const l = await b.storePending(); return (Array.isArray(l) ? l : []).map(r => ({ store: 'apple', productId: r.productId, transaction: r.transaction, ref: String(r.transactionId || '') })); },
      // Restore Purchases: Apple syncs with the App Store, then lists what this Apple ID owns for good (non-consumables)
      async restore() { if (typeof b.storeRestore !== 'function') return []; const l = await b.storeRestore(); return (Array.isArray(l) ? l : []).map(r => ({ store: 'apple', productId: r.productId, transaction: r.transaction, ref: String(r.transactionId || '') })); },
    };
  }
  // Google Play (the Trusted Web Activity's Play Billing) and the Microsoft Store (an installed PWA), through the Digital
  // Goods API and the Payment Request API.
  function digitalGoodsStore(store, method) {
    let service = null;
    const svc = async () => service || (service = await window.getDigitalGoodsService(method));
    const label = p => { try { return new Intl.NumberFormat(undefined, { style: 'currency', currency: p.currency }).format(Number(p.value)); } catch (e) { return `${p.value} ${p.currency}`; } };
    return {
      store,
      async products(ids) { const l = await (await svc()).getDetails(ids); const out = {}; (l || []).forEach(d => { if (d && d.itemId && d.price) out[d.itemId] = label(d.price); }); return out; },
      async buy(productId) {
        await svc();
        const req = new PaymentRequest([{ supportedMethods: method, data: { sku: productId } }], { total: { label: 'Total', amount: { currency: 'USD', value: '0' } } });
        let res;
        try { res = await req.show(); }
        catch (e) { const err = new StoreError(e && e.name === 'AbortError' ? 'cancelled' : 'native-failed', e && e.name === 'AbortError' ? 'The purchase was cancelled.' : 'The store could not complete the purchase.'); throw err; }
        const token = res.details && (res.details.purchaseToken || res.details.token);
        try { await res.complete('success'); } catch (e) { /* the sheet is already closed */ }
        return { store, productId, purchaseToken: token, ref: token };
      },
      // Google: the store Worker consumes after the grant. Microsoft: consumed here, once the grant is safe.
      async finish(proof) { if (store === 'microsoft' && proof && proof.ref) { try { await (await svc()).consume(proof.ref); } catch (e) { /* tried again from pending() */ } } },
      async restore() { return this.pending(); },
      async pending() { const l = await (await svc()).listPurchases(); return (l || []).map(p => ({ store, productId: p.itemId, purchaseToken: p.purchaseToken, ref: p.purchaseToken })); },
    };
  }
  // Apple's appAccountToken (and Google's account id): the same UUID the store Worker makes (workers/shared/products.js).
  async function accountToken() {
    const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`bta:${gameId()}:${playerId()}`))).slice(0, 16);
    bytes[6] = (bytes[6] & 0x0f) | 0x50; bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const h = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
  }
  const withStorePrice = e => { const p = config.mode === 'native' && e && nativePrices[`bta.${e.sku}`]; if (p) e.priceLabel = p; return e; };
  const productIdOf = (sku, offerId) => (offerId ? `bta.offer.${offerId}` : `bta.${sku}`);
  const productOf = id => { const m = /^bta\.(offer\.)?([a-z0-9_]{2,40})$/.exec(String(id || '')); return m ? (m[1] ? { offer: m[2] } : { sku: m[2] }) : null; };
  // The store's own prices, shown instead of the catalog's dollars. A product the store does not list cannot be bought.
  async function loadNativePrices(extraIds = []) {
    const n = nativeStore();
    if (!n || nativeDead) return nativePrices;
    const ids = [...new Set([...entries().map(e => productIdOf(e.sku)), ...extraIds])];
    try { nativePrices = { ...nativePrices, ...(await n.products(ids)) }; emit('config', { ...config }); }
    catch (e) { nativeDead = true; warn('The store app\'s billing did not answer; nothing is for sale here.'); configure({}); }
    return nativePrices;
  }

  function appParamInUrl() { try { return hasLoc() && typeof location.search === 'string' && new URLSearchParams(location.search).has('app'); } catch (e) { return false; } }

  function storage() {
    try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch (e) { return null; }
  }
  function readRaw(key) {
    const s = storage(); if (!s) return null;
    try { return s.getItem(key); } catch (e) { return null; }
  }
  function writeRaw(key, value) {
    const s = storage(); if (!s) return false;
    try { if (value === null) s.removeItem(key); else s.setItem(key, value); return true; } catch (e) { return false; }
  }
  function readJson(key, fallback) {
    const raw = readRaw(key); if (raw === null || raw === '') return fallback;
    try { const v = JSON.parse(raw); return v === null ? fallback : v; } catch (e) { return fallback; }
  }
  function writeJson(key, value) { return writeRaw(key, value === null ? null : JSON.stringify(value)); }

  function uuid() {
    const c = typeof crypto !== 'undefined' ? crypto : null;
    if (c && typeof c.randomUUID === 'function') { try { return c.randomUUID(); } catch (e) { /* insecure context */ } }
    const b = new Uint8Array(16);
    if (c && typeof c.getRandomValues === 'function') c.getRandomValues(b);
    else for (let i = 0; i < 16; i++) b[i] = (Math.random() * 256) | 0;
    b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
    const h = Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
  }

  // ---------------------------------------------------------- events: Store bus + the Sim bus (0.6)
  function emit(evt, data) {
    (listeners[evt] || []).slice().forEach(fn => {
      try { fn(data); }
      catch (err) { setTimeout(() => { throw err; }, 0); }   // surface listener bugs without breaking the purchase
    });
    if (SIM_EVENTS.has(evt) && typeof Sim !== 'undefined' && Sim && typeof Sim.emit === 'function') Sim.emit(evt, data);
  }
  function on(evt, fn) { if (typeof fn === 'function') (listeners[evt] ||= []).push(fn); return api; }
  function off(evt, fn) { const l = listeners[evt]; if (l) { const i = l.indexOf(fn); if (i >= 0) l.splice(i, 1); } return api; }

  // ---------------------------------------------------------- 7.1 catalog normalisation
  function sourceCatalog() { return (typeof STORE_CATALOG !== 'undefined' && STORE_CATALOG) ? STORE_CATALOG : null; }

  function parseCents(raw, fb) {
    if (Number.isFinite(raw.priceCents)) return Math.round(raw.priceCents);
    if (Number.isFinite(raw.cents)) return Math.round(raw.cents);
    const p = raw.price ?? raw.usd ?? raw.priceUsd;
    if (typeof p === 'string') { const digits = p.replace(/[^0-9.]/g, ''); if (digits) return Math.round(parseFloat(digits) * 100); }
    if (Number.isFinite(p)) return (Number.isInteger(p) && p >= 50) ? p : Math.round(p * 100);   // 199 = cents, 1.99 = dollars
    return fb ? fb.priceCents : 0;
  }
  const priceLabelFor = cents => '$' + (Math.max(0, cents) / 100).toFixed(2);

  // Accepts the grant in whatever shape S ships it; returns {am?, credits?{hours,min,fixed?}, unlockAll?, entitlement?, payload?}.
  function normaliseGrant(g, fb, kind, amount, sku) {
    if (g && typeof g === 'object') {
      const out = {};
      const am = g.am ?? g.antimatter;
      if (Number.isFinite(am) && am > 0) out.am = Math.round(am);
      const cr = g.credits ?? (Number.isFinite(g.hours) ? { hours: g.hours, min: g.min ?? g.floor } : undefined);
      if (cr && typeof cr === 'object') out.credits = { hours: Number(cr.hours) || 0, min: Number(cr.min ?? cr.floor) || 0 };
      else if (Number.isFinite(cr) && cr > 0) out.credits = { hours: 0, min: 0, fixed: Math.round(cr) };
      if (g.unlockAll || g.allSectors || g.sectors === 'all') out.unlockAll = true;
      const ent = g.entitlement ?? g.cosmetic ?? g.unlock;
      if (typeof ent === 'string' && ent) out.entitlement = ent;
      else if (ent === true || (out.unlockAll && !out.entitlement)) out.entitlement = sku;
      const { am: _a, antimatter: _b, credits: _c, hours: _d, min: _e, floor: _f, unlockAll: _g, allSectors: _h, sectors: _i, entitlement: _j, cosmetic: _k, unlock: _l, payload: explicit, ...rest } = g;
      const payload = { ...(explicit && typeof explicit === 'object' ? explicit : {}), ...rest };   // extra keys travel to Meta.grantEntitlement
      if (Object.keys(payload).length) out.payload = payload;
      if (Object.keys(out).length) return out;
    }
    if (fb) return JSON.parse(JSON.stringify(fb.grant));
    switch (kind) {                                          // unknown sku: infer from kind
      case 'am': return { am: Math.max(0, Math.round(amount || 0)) };
      case 'credits': return { credits: { hours: Number(amount) || 0, min: 0 } };
      case 'pass': return { unlockAll: true, entitlement: sku };
      default: return { entitlement: sku };
    }
  }

  function normaliseEntry(raw, key) {
    if (!raw || typeof raw !== 'object') return null;
    const sku = String(raw.sku || raw.id || key || '').trim();
    if (!sku) return null;
    const fb = FALLBACK_BY_SKU[sku] || null;
    const kind = String(raw.kind || raw.type || (fb && fb.kind) || 'cosmetic').toLowerCase();
    const amount = Number(raw.amount ?? raw.am ?? raw.hours ?? (fb ? fb.amount : 0)) || 0;
    const priceCents = parseCents(raw, fb);
    return {
      sku, kind,
      title: String(raw.title || raw.name || (fb && fb.title) || sku),
      desc: String(raw.desc || raw.description || (typeof raw.grants === 'string' ? raw.grants : '') || (fb && fb.desc) || ''),
      amount,
      grant: normaliseGrant(raw.grant ?? raw.grants ?? raw.effect, fb, kind, amount, sku),
      priceCents,
      priceLabel: String(raw.priceLabel || raw.label || priceLabelFor(priceCents)),
      badge: raw.badge ?? raw.tag ?? (fb ? fb.badge : null) ?? null,
    };
  }

  function buildCatalog() {
    const src = sourceCatalog();
    const raws = !src ? [] : Array.isArray(src) ? src.map(r => [null, r]) : Object.entries(src);
    const entries = raws.map(([key, raw]) => normaliseEntry(raw, key)).filter(Boolean);
    if (entries.length) { catalogSource = 'data2'; return entries; }
    catalogSource = 'fallback';
    return FALLBACK_CATALOG.map(e => normaliseEntry(e, e.sku));
  }
  function entries() {
    if (!catalogCache || (catalogSource === 'fallback' && sourceCatalog())) catalogCache = buildCatalog();
    return catalogCache;
  }
  const findEntry = sku => entries().find(e => e.sku === sku) || PASS_ENTRIES.find(e => e.sku === sku) || passItemEntry(sku) || null;
  const cloneEntry = e => ({ ...e, grant: JSON.parse(JSON.stringify(e.grant)), owned: NON_CONSUMABLE.has(e.kind) ? owned(e.sku) : false });

  // ---------------------------------------------------------- Meta bridge (0.5 / 4.4)
  // Meta counts as ready once it has a profile and the grant functions; before that, grants queue (flush applies them).
  function meta() {
    if (typeof Meta === 'undefined' || !Meta || !Meta.profile) return null;
    return typeof Meta.addAM === 'function' ? Meta : null;
  }

  function historyHas(grantId) {
    const m = (typeof Meta !== 'undefined' && Meta && Meta.profile) ? Meta : null;
    const hist = m && m.profile.entitlements && m.profile.entitlements.history;
    return Array.isArray(hist) && hist.some(h => h === grantId || (h && (h.grantId === grantId || h.id === grantId)));
  }
  /*qa:H4queue*/ const asList = v => (Array.isArray(v) ? v : []);   // a damaged key reads as empty, never as a throw at the start
  const ledger = () => asList(readJson(KEYS.grants, [])).filter(g => g && g.grantId);
  const pendingQueue = () => asList(readJson(KEYS.pending, [])).filter(g => g && g.grantId);
  function isRecorded(grantId) {
    return historyHas(grantId) || ledger().some(g => g.grantId === grantId) || pendingQueue().some(g => g.grantId === grantId);
  }
  function rememberGrant(record) {
    const list = ledger().filter(g => g.grantId !== record.grantId);
    list.push(record);
    writeJson(KEYS.grants, list.slice(-LEDGER_CAP));
  }

  // 7.1 credits packs: hours of total station rate with a floor. Meta.totalRate() is credits per real minute (0.5).
  function creditsFor(m, c) {
    if (c.fixed) return c.fixed;
    const rate = typeof m.totalRate === 'function' ? Number(m.totalRate()) || 0 : 0;
    return Math.max(c.min || 0, Math.round((c.hours || 0) * 60 * rate));
  }

  // Applies one grant through Meta and records it in profile.entitlements.history via grantEntitlement({grantId}).
  function grantViaMeta(m, entry, grantId, mode) {
    const g = entry.grant, reason = `store:${entry.sku}`, out = {};
    if (g.am > 0) { m.addAM(g.am, reason); out.am = g.am; }
    if (g.credits && typeof m.addCredits === 'function') { const n = creditsFor(m, g.credits); m.addCredits(n, reason); out.credits = n; }
    if (g.unlockAll) { if (typeof m.unlockAllSectors === 'function') m.unlockAllSectors(reason); out.unlockAll = true; }
    if (g.entitlement) out.entitlement = g.entitlement;
    if (typeof m.grantEntitlement === 'function') {
      m.grantEntitlement(entry.sku, { grantId, mode, at: Date.now(), sku: entry.sku, kind: entry.kind, granted: { ...out }, ...(g.payload || {}) });
    }
    rememberGrant({ grantId, sku: entry.sku, mode, at: Date.now() });
    return out;
  }

  // ---------------------------------------------------------- TREASURY.md section 2: content {gold, hours, items}
  // hours of income -> this world's money: the city's income for that long, with a floor that rises with the region
  function hoursToMoney(hours, m) {
    const h = Math.max(0, Number(hours) || 0); if (!h) return 0;
    const M = m || ((typeof Meta !== 'undefined' && Meta) ? Meta : null);
    const rate = M && typeof M.totalRate === 'function' ? Number(M.totalRate()) || 0 : 0;
    let mul = 1;
    try { if (typeof Sim !== 'undefined' && Sim && typeof Sim.priceMul === 'function') mul = Number(Sim.priceMul()) || 1; } catch (e) { mul = 1; }
    return Math.round(Math.max(h * 60 * rate, h * 5000 * mul));
  }
  function cleanContent(c) {
    const o = c && typeof c === 'object' ? c : {};
    const raw = Array.isArray(o.items) ? o.items : typeof o.items === 'string' ? o.items.split(/[\s,]+/) : [];
    return {
      gold: Math.min(MAX_GOLD, Math.max(0, Math.floor(Number(o.gold) || 0))),
      hours: Math.min(MAX_HOURS, Math.max(0, Math.round((Number(o.hours) || 0) * 10) / 10)),
      items: [...new Set(raw.filter(i => typeof i === 'string' && ITEM_RE.test(i)))].slice(0, MAX_ITEMS),
    };
  }
  const hasContent = c => !!c && (c.gold > 0 || c.hours > 0 || c.items.length > 0);
  // what a regular sku puts in the Treasury (the table in section 2): its Antimatter as gold, a credits pack's hours, a keeper as an item
  function contentOf(entry) {
    const g = entry.grant || {};
    return cleanContent({ gold: g.am || 0, hours: g.credits && !g.credits.fixed ? g.credits.hours : 0, items: NON_CONSUMABLE.has(entry.kind) ? [entry.sku] : [] });
  }

  // Keepsakes (sector_pass, founder, liveries) arriving in this world: what their skus grant today, without the sku's
  // Antimatter (that travels as gold). Each is recorded under its own sku, so hasEntitlement and the livery shelf see it.
  // Shared with gifts.js. Returns the items newly granted here.
  function grantItems(m, items, baseId, mode) {
    const done = [];
    for (const item of cleanContent({ items }).items) {
      if (typeof m.hasEntitlement === 'function' && m.hasEntitlement(item)) continue;
      const e = findEntry(item), g = (e && e.grant) || {};
      if ((g.unlockAll || item === 'sector_pass') && typeof m.unlockAllSectors === 'function') m.unlockAllSectors(`keepsake:${item}`);
      if (typeof m.grantEntitlement === 'function') {
        m.grantEntitlement(item, { grantId: `${baseId}:${item}`, mode: mode || 'keepsake', at: Date.now(), sku: item, kind: e ? e.kind : 'keepsake', keepsake: true, granted: { item }, ...(g.payload || {}) });
      }
      done.push(item);
    }
    return done;
  }

  // A special applied to this world (signed out, or the Treasury unreachable): its content, not its sku's grant.
  function contentViaMeta(m, entry, grantId, mode, content, offerId) {
    const reason = offerId ? `store:offer:${offerId}` : `store:${entry.sku}`, out = {};
    if (content.gold > 0) { m.addAM(content.gold, reason); out.am = content.gold; }
    if (content.hours > 0 && typeof m.addCredits === 'function') { const n = hoursToMoney(content.hours, m); m.addCredits(n, reason); out.credits = n; out.hours = content.hours; }
    if (content.items.length) { const got = grantItems(m, content.items, grantId, mode); if (got.length) out.items = got; }
    if (typeof m.grantEntitlement === 'function') {
      m.grantEntitlement(entry.sku, { grantId, mode, at: Date.now(), sku: entry.sku, kind: entry.kind, granted: { ...out }, ...(offerId ? { offer: offerId } : {}) });
    }
    rememberGrant({ grantId, sku: entry.sku, mode, at: Date.now(), ...(offerId ? { offer: offerId } : {}) });
    return out;
  }
  function applyContent(entry, grantId, mode, content, offerId) {
    if (isRecorded(grantId)) return { granted: false, duplicate: true };
    const m = meta();
    if (!m) {
      const queue = pendingQueue();
      queue.push({ grantId, sku: entry.sku, mode, at: Date.now(), content, ...(offerId ? { offer: offerId } : {}) });
      writeJson(KEYS.pending, queue);
      return { granted: { ...(content.gold ? { am: content.gold } : {}), ...(content.hours ? { hours: content.hours } : {}) }, pending: true };
    }
    return { granted: contentViaMeta(m, entry, grantId, mode, content, offerId) };
  }

  // The summary a queued grant will produce once Meta exists (credits are unknown until then).
  function previewGrant(entry) {
    const g = entry.grant, out = {};
    if (g.am > 0) out.am = g.am;
    if (g.credits) out.credits = g.credits.fixed || g.credits.min || 0;
    if (g.unlockAll) out.unlockAll = true;
    if (g.entitlement) out.entitlement = g.entitlement;
    return out;
  }

  // 7.2 Store.grant: idempotent by grantId. Returns {granted, pending?, duplicate?}.
  function applyGrant(entry, grantId, mode) {
    if (isRecorded(grantId)) return { granted: false, duplicate: true };
    // a season pass grants only its season's keepsakes: with no content known it is not applied, and its id is not recorded,
    // so the next claim or restore (which names the content) still brings it
    if (isPassEntry(entry)) return { granted: false, unknown: true };
    const m = meta();
    if (!m) {
      const queue = pendingQueue();
      queue.push({ grantId, sku: entry.sku, mode, at: Date.now() });
      writeJson(KEYS.pending, queue);
      return { granted: previewGrant(entry), pending: true };
    }
    return { granted: grantViaMeta(m, entry, grantId, mode) };
  }

  // Called by the integrator after Meta.init: applies queued grants and reconciles the player id into the profile.
  function flush() {
    const m = meta(); if (!m) return [];
    reconcilePlayerId(m);
    const applied = [], keep = [];
    for (const item of pendingQueue()) {
      const entry = findEntry(item.sku);
      if (!entry) { warn(`Dropped a queued grant for unknown sku "${item.sku}".`); continue; }
      if (historyHas(item.grantId) || ledger().some(g => g.grantId === item.grantId)) continue;
      if (isPassEntry(entry) && !(item.content && hasContent(cleanContent(item.content)))) continue;   // never an empty pass (applyGrant)
      const granted = item.content
        ? contentViaMeta(m, entry, item.grantId, item.mode || 'sandbox', cleanContent(item.content), item.offer || null)
        : grantViaMeta(m, entry, item.grantId, item.mode || 'sandbox');
      applied.push({ sku: entry.sku, granted, grantId: item.grantId, mode: item.mode || 'sandbox', flushed: true, ...(item.offer ? { offer: item.offer } : {}) });
    }
    writeJson(KEYS.pending, keep);
    if (applied.length) emit('flush', { applied });
    return applied;
  }

  // ---------------------------------------------------------- player id
  function reconcilePlayerId(m) {
    const local = readRaw(KEYS.playerId);
    if (m.profile.playerId) { if (local !== m.profile.playerId) writeRaw(KEYS.playerId, String(m.profile.playerId)); return; }
    const id = local || uuid();
    m.profile.playerId = id;
    if (!local) writeRaw(KEYS.playerId, id);
  }
  function playerId() {
    const m = meta();
    if (m && m.profile.playerId) return String(m.profile.playerId);
    let id = readRaw(KEYS.playerId);
    if (!id) { id = uuid(); writeRaw(KEYS.playerId, id); }
    return id;
  }

  // ---------------------------------------------------------- ownership / entitlements
  function entitlements() {
    const m = (typeof Meta !== 'undefined' && Meta && Meta.profile) ? Meta : null;
    const hist = m && m.profile.entitlements && m.profile.entitlements.history;
    const source = Array.isArray(hist) ? hist : ledger();
    return source.map(h => {
      if (typeof h === 'string') return { grantId: h, sku: null, at: null, mode: null };
      if (!h || typeof h !== 'object') return null;
      return { grantId: h.grantId || h.id || null, sku: h.sku || null, at: h.at || null, mode: h.mode || null, ...(h.bought ? { bought: h.bought } : {}) };
    }).filter(Boolean);
  }
  // a keeper bought into the Treasury counts as owned at once (its keepsake gift follows within a check-in)
  function owned(sku) {
    const m = meta();
    if (m && typeof m.hasEntitlement === 'function' && m.hasEntitlement(sku)) return true;
    return entitlements().some(e => e.sku === sku || e.bought === sku) || pendingQueue().some(p => p.sku === sku);
  }

  // ---------------------------------------------------------- configuration (7.2)
  function readTagConfig() {
    if (!hasDoc() || typeof document.querySelector !== 'function') return {};
    const tag = document.querySelector('meta[name="portsolace-store"]');
    const content = tag && (typeof tag.getAttribute === 'function' ? tag.getAttribute('content') : tag.content);
    if (!content) return {};
    try { const v = JSON.parse(content); return v && typeof v === 'object' ? v : {}; }
    catch (e) { warn('The portsolace-store meta tag is not valid JSON; using sandbox.'); return {}; }
  }
  function readLocalOverride() {
    const v = readJson(KEYS.config, null);
    return v && typeof v === 'object' ? v : {};
  }
  function markBody() { if (hasDoc() && document.body && document.body.dataset) document.body.dataset.store = config.mode; }

  function configure(opts = {}) {
    const next = { ...config };
    const apply = o => {
      // ownApi: the apiBase came with the mode (or after it), so a sandbox has a store Worker of its own (a staging build).
      // A sandbox forced over a live page's config keeps the live apiBase for nothing: no specials from it.
      if (o.mode !== undefined) { next.mode = String(o.mode).toLowerCase(); next.ownApi = o.apiBase !== undefined; }
      else if (o.apiBase !== undefined) next.ownApi = true;
      if (o.apiBase !== undefined) next.apiBase = String(o.apiBase || '').trim().replace(/\/+$/, '');
      if (o.successPath !== undefined) next.successPath = String(o.successPath || '');
      if (o.latencyMs !== undefined) next.latencyMs = Math.max(0, Number(o.latencyMs) || 0);
    };
    apply(opts || {});
    apply(readLocalOverride());          // localStorage['portsolace.store'] always wins: local testing against another origin
    if (!MODES.has(next.mode)) { warn(`Unknown store mode "${next.mode}"; using sandbox.`); next.mode = 'sandbox'; }
    if (next.mode === 'stripe' && !/^https?:\/\/\S+$/.test(next.apiBase)) { warn('Stripe mode needs an http(s) apiBase; using sandbox.'); next.mode = 'sandbox'; }
    // a store app sells through its own billing, or nothing, whatever the page or a local override says
    if (appShell()) next.mode = nativeStore() && !nativeDead ? 'native' : 'off';
    Object.assign(config, next);
    markBody();
    emit('config', { ...config });
    return api;
  }
  function boot() { configure({ ...DEFAULTS, ...readTagConfig() }); }

  // ---------------------------------------------------------- backend calls (7.4 contract)
  // o.auth: send the signed-in account (the season pass routes only: the store checks the pass account-wide)
  async function callApi(path, { method = 'GET', body, auth = false } = {}) {
    if (!config.apiBase) throw new StoreError('no-backend', 'No store backend is configured.');
    const headers = {};
    if (body) headers['content-type'] = 'application/json';
    if (auth) { try { const a = account(), h = a && typeof a.storeAuth === 'function' ? a.storeAuth() : null; if (h) headers.authorization = h; } catch (e) { /* signed out */ } }
    let res;
    try {
      res = await fetch(config.apiBase + path, {
        method, mode: 'cors', credentials: 'omit',
        headers: Object.keys(headers).length ? headers : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch (err) { throw new StoreError('network', 'Could not reach the store backend.'); }
    let data = null;
    try { data = await res.json(); } catch (e) { data = null; }
    if (!res.ok) throw new StoreError((data && data.error) || `http-${res.status}`, (data && data.message) || `The store backend answered ${res.status}.`, res.status);
    return data || {};
  }

  // ---------------------------------------------------------- the Specials (TREASURY.md sections 3 and 4)
  function gameId() {
    try { if (typeof GAME_INFO !== 'undefined' && GAME_INFO && typeof GAME_INFO.id === 'string' && GAME_INFO.id) return GAME_INFO.id; } catch (e) { /* Port Solace */ }
    return 'portsolace';
  }
  // the city level, region index and player rank the game reports with /offers and with a special's checkout
  function standing() {
    let level = 1, region = 0, rank = 1;
    try {
      if (typeof Sim !== 'undefined' && Sim && Sim.state) {
        level = Math.max(1, Math.floor(Number(Sim.state.level) || 1));
        if (typeof Sim.regionIndex === 'function') region = Math.max(0, Math.floor(Number(Sim.regionIndex()) || 0));
      }
    } catch (e) { /* defaults */ }
    try { if (typeof Meta !== 'undefined' && Meta && Meta.profile && Meta.rank) rank = Math.max(1, Math.floor(Number(Meta.rank.level) || 1)); } catch (e) { /* rank 1 */ }
    return { level, region, rank };
  }
  const offersOn = () => config.mode !== 'off' && !!config.apiBase && (config.mode === 'stripe' || config.mode === 'native' || !!config.ownApi);
  // {id, title, blurb, badge, sku, priceCents, priceLabel, content, endsAt, kind, hours}; an offer for a sku this build does not
  // sell is dropped. kind: 'timed' (a one-time offer, OFFERS.md 6), 'weekly' (this week's special) or 'special'
  function normaliseOffer(raw) {
    if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !OFFER_RE.test(raw.id)) return null;
    const entry = findEntry(String(raw.sku || ''));
    if (!entry || NON_CONSUMABLE.has(entry.kind)) return null;
    const content = cleanContent(raw.content);
    if (!hasContent(content)) return null;
    const text = (v, n) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');
    const cents = Number.isFinite(Number(raw.priceCents)) && Number(raw.priceCents) > 0 ? Math.round(Number(raw.priceCents)) : entry.priceCents;
    const ends = Number(raw.endsAt);
    return {
      id: raw.id, sku: entry.sku, title: text(raw.title, 60) || entry.title, blurb: text(raw.blurb, 160), badge: text(raw.badge, 30) || null,
      priceCents: cents, priceLabel: (config.mode === 'native' && nativePrices[productIdOf(entry.sku, raw.id)]) || text(raw.priceLabel, 16) || priceLabelFor(cents), content, endsAt: Number.isFinite(ends) && ends > 0 ? ends : null,
      kind: raw.kind === 'timed' || raw.kind === 'weekly' ? raw.kind : 'special', hours: Number(raw.hours) > 0 ? Math.round(Number(raw.hours)) : null,
    };
  }
  async function offers(o = {}) {
    await readyPromise;
    if (!offersOn()) return { ok: false, why: 'no-backend', offers: [] };
    const { level, region, rank } = standing(), pid = playerId(), key = `${gameId()}|${pid}|${level}|${region}|${rank}`;
    const live = l => l.filter(x => !x.endsAt || x.endsAt > Date.now());
    if (!o.force && offersMemo.list && offersMemo.key === key && Date.now() - offersMemo.at < OFFERS_FRESH_MS) return { ok: true, offers: live(offersMemo.list), ready: offersMemo.ready || [], cached: true };
    try {
      const data = await callApi(`/offers?game=${enc(gameId())}&playerId=${enc(pid)}&level=${level}&region=${region}&rank=${rank}`);
      if (!Array.isArray(data.offers)) throw new StoreError('bad-offers', 'The store backend did not list any offers.');
      if (config.mode === 'native') {                        // the store's prices; a Special the store does not sell is not shown
        const ids = [...data.offers, ...(Array.isArray(data.ready) ? data.ready : [])].filter(x => x && typeof x.id === 'string').map(x => productIdOf(x.sku, x.id));
        await loadNativePrices(ids);
        data.offers = data.offers.filter(x => x && nativePrices[productIdOf(x.sku, x.id)]);
        if (Array.isArray(data.ready)) data.ready = data.ready.filter(x => x && nativePrices[productIdOf(x.sku, x.id)]);
      }
      offersMemo = { at: Date.now(), key, list: data.offers.map(normaliseOffer).filter(Boolean).slice(0, 40), ready: (Array.isArray(data.ready) ? data.ready : []).map(normaliseOffer).filter(x => x && x.kind === 'timed').slice(0, 8) };   /*pk*/ // the pack offers are many; Packs.offers (hud.js) shows a few of them
      return { ok: true, offers: live(offersMemo.list), ready: offersMemo.ready };
    } catch (err) {
      return { ok: false, why: err.code || 'network', offers: [] };
    }
  }
  // A one-time offer from offers().ready is shown for the first time: the store starts its 24 hours (once; asking again answers
  // the same end). {ok, offer (with endsAt)} or {ok: false, why}: 'offer-running' while another one-time offer runs.
  async function startOffer(id) {
    await readyPromise;
    if (!offersOn()) return { ok: false, why: 'no-backend' };
    const { level, region, rank } = standing();
    try {
      // release 1220: a linked city's offer clock starts only for its own account (the store checks the sign-in)
      const data = await callApi('/offers/start', { method: 'POST', body: { game: gameId(), playerId: playerId(), offer: String(id || ''), level, region, rank }, auth: true });
      offersMemo = { at: 0, key: '', list: null };   // the Store lists it from now on
      const offer = normaliseOffer(data && data.offer);
      return offer && offer.endsAt ? { ok: true, offer, started: !!data.started } : { ok: false, why: 'bad-offer' };
    } catch (err) {
      return { ok: false, why: err.code || 'network' };
    }
  }

  // ---------------------------------------------------------- the season pass (PASS-1218.md)
  // {ok, season, endsAt, saleEndsAt, owned, reason, products:[{sku, productId, title, steps, priceLabel, forSale}]}, or
  // {ok: false, why}. A build with no store Worker behind it (local sandbox) answers from this page: everything for sale, free.
  let passMemo = { at: 0, key: '', data: null };
  async function pass(o = {}) {
    await readyPromise;
    if (config.mode === 'off') return { ok: false, why: 'store-off', products: [] };
    const pid = playerId(), key = `${gameId()}|${pid}|${config.mode}|${signedIn() ? 1 : 0}`;   // a sign-in asks again: the pass is account-wide
    if (!o.force && passMemo.data && passMemo.key === key && Date.now() - passMemo.at < OFFERS_FRESH_MS) return { ...passMemo.data, cached: true };
    let data;
    if (offersOn()) {
      try { data = await callApi(`/pass?game=${enc(gameId())}&playerId=${enc(pid)}`, { auth: true }); }
      catch (err) { return { ok: false, why: err.code || 'network', products: [] }; }
      if (!data || typeof data.season !== 'string' || !Array.isArray(data.products)) return { ok: false, why: 'bad-answer', products: [] };
    } else {
      const s = seasonNow(), y = Number(s.slice(0, 4)), mo = Number(s.slice(5, 7)), end = Date.UTC(y, mo, 1);
      data = { season: s, endsAt: end, saleEndsAt: end - 3600e3, owned: false, reason: null, products: PASS_ENTRIES.map(x => ({ sku: x.sku, productId: productIdOf(x.sku), title: x.title, steps: x.steps, priceLabel: x.priceLabel, forSale: true })) };
    }
    if (config.mode === 'native') await loadNativePrices(PASS_ENTRIES.map(x => productIdOf(x.sku)));
    const products = PASS_ENTRIES.map(x => {
      const p = data.products.find(y => y && y.sku === x.sku) || {}, id = productIdOf(x.sku);
      // the web sells what the store's Stripe account prices; a store app only a product its store has approved; a sandbox anything
      const forSale = config.mode === 'native' ? !!nativePrices[id] : config.mode === 'sandbox' ? true : !!p.forSale;
      return { sku: x.sku, productId: id, title: x.title, steps: x.steps, priceLabel: (config.mode === 'native' && nativePrices[id]) || (typeof p.priceLabel === 'string' ? p.priceLabel.slice(0, 16) : x.priceLabel), forSale };
    });
    const m = meta(), here = !!(m && m.hasEntitlement(`pass_${String(data.season).replace('-', '_')}`));
    const out = { ok: true, season: data.season, endsAt: Number(data.endsAt) || null, saleEndsAt: Number(data.saleEndsAt) || null, owned: !!data.owned || here, accountOwned: !!data.accountOwned, reason: typeof data.reason === 'string' ? data.reason : null, products };
    passMemo = { at: Date.now(), key, data: out };
    return out;
  }

  // ---------------------------------------------------------- the Treasury (TREASURY.md sections 5 and 6), through Account
  function account() { return typeof Account !== 'undefined' && Account ? Account : null; }
  function signedIn() {
    const a = account();
    try { return !!(a && a.available && a.state && a.state.signedIn && typeof a.deposit === 'function'); } catch (e) { return false; }
  }
  // {gold, hours, items, log} -> the same, cleaned; hours with one decimal
  function cleanTreasury(t) {
    const c = cleanContent(t), o = t && typeof t === 'object' ? t : {};
    return { gold: c.gold, hours: c.hours, items: c.items, log: Array.isArray(o.log) ? o.log.slice(0, 20) : [] };
  }
  async function treasury() {
    if (!signedIn()) return { ok: false, why: 'signed-out' };
    let r = null;
    try { r = await account().treasury(); } catch (e) { r = null; }
    if (!r || !r.ok) return { ok: false, why: (r && (r.code || r.why)) || 'error' };
    return { ok: true, treasury: cleanTreasury(r) };
  }
  // Presence ties this player id to the account (the deposit checks it: 403 not-your-player), so one check-in comes first: the
  // one running, or a new one; a refusal for that reason gets one more check-in and one more try. 404 no-grant (the webhook
  // has not landed yet) is tried again after its retryAfter, twice at most. Anything else is a failure: the caller applies here.
  const presence = again => (typeof Gifts !== 'undefined' && Gifts && typeof Gifts.checkNow === 'function' ? Gifts.checkNow(again ? { again: true } : undefined).catch(() => null) : Promise.resolve(null));
  async function deposit(body) {
    if (!signedIn()) return { ok: false, why: 'signed-out' };
    await presence(false);
    let r = null, linked = false, waits = 0;
    for (let tries = 0; tries < 4; tries++) {
      try { r = await account().deposit({ game: gameId(), playerId: playerId(), ...body }); } catch (e) { r = null; }
      const code = r && !r.ok ? r.code : null;
      if (code === 'not-your-player' && !linked) { linked = true; await presence(true); continue; }
      if (code === 'no-grant' && waits < 2) { waits++; await delay(Math.min(10, Math.max(1, Number(r.retryAfter) || 5)) * 1000); continue; }
      break;
    }
    if (!r || !r.ok) return { ok: false, why: (r && (r.code || r.why)) || 'error' };
    return { ok: true, duplicate: !!r.duplicate, deposited: r.deposited ? cleanContent(r.deposited) : null, treasury: r.treasury ? cleanTreasury(r.treasury) : null };
  }
  // Bring here: whole gold and hours with one decimal (2.5), no more than the balance. The gift it creates arrives through
  // presence. One requestId per attempt, sent again on a retry after a lost answer, so a retry never withdraws twice.
  async function withdraw(gold, hours) {
    const g = Math.min(MAX_GOLD, Math.max(0, Math.floor(Number(gold) || 0))), h = Math.min(MAX_HOURS, Math.max(0, Math.round((Number(hours) || 0) * 10) / 10));
    if (!g && !h) return { ok: false, why: 'nothing' };
    if (!signedIn() || typeof account().withdraw !== 'function') return { ok: false, why: 'signed-out' };
    const body = { game: gameId(), playerId: playerId(), gold: g, hours: h, requestId: `wd-${uuid()}` };
    let r = null;
    for (let tries = 0; tries < 2; tries++) {
      try { r = await account().withdraw(body); } catch (e) { r = null; }
      if (r && r.ok) break;
      const code = r ? r.code : 'offline';
      if (code === 'not-your-player' && tries === 0) { await presence(true); continue; }
      if (code !== 'offline' && !(r && r.status >= 500)) break;   // only a lost answer is worth the same request again
    }
    if (!r || !r.ok) return { ok: false, why: (r && (r.code || r.why)) || 'error' };
    if (typeof Gifts !== 'undefined' && Gifts) {
      if (typeof Gifts.expect === 'function' && r.giftId) Gifts.expect(String(r.giftId));
      if (typeof Gifts.checkNow === 'function') Gifts.checkNow({ again: true }).catch(() => {});
    }
    return { ok: true, giftId: r.giftId || null, gold: g, hours: h, treasury: r.treasury ? cleanTreasury(r.treasury) : null };
  }
  function recordDeposit(grantId, entry, offerId) {
    const m = meta();
    if (m && typeof m.grantEntitlement === 'function') m.grantEntitlement('treasury', { grantId, mode: 'treasury', at: Date.now(), bought: entry.sku, ...(offerId ? { offer: offerId } : {}) });
    rememberGrant({ grantId, sku: entry.sku, mode: 'treasury', at: Date.now(), ...(offerId ? { offer: offerId } : {}) });
  }

  // A deposit refused for good (the purchase is not this player's, not a Treasury purchase, a sandbox one on live, refunded):
  // anything else (offline, the account Worker busy, the grant not there yet, a sign-in to renew) may get through later.
  const DEPOSIT_FINAL = new Set(['grant-mismatch', 'no-content', 'bad-session', 'sandbox-off', 'bad-sandbox', 'unknown-sku', 'offer-unavailable', 'refunded']);
  const WAITING_MSG = 'Your Season Pass is paid and safe. It goes to your account as soon as your Treasury can be reached; the game tries again when it next opens.';
  // Where a purchase goes. Signed in: the Treasury, then the HUD asks whether to bring it here. Not signed in, or the deposit
  // did not succeed: this world, exactly as before (a special brings its content, a regular sku its grant).
  // o = { offer: {id, title} | null, content (a special's, from the claim or the offer), sandbox: true for a sandbox grant }
  async function settle(entry, grantId, mode, o = {}) {
    const offer = o.offer || null, offerId = offer ? offer.id : null;
    const pass = isPassEntry(entry);
    const content = o.content ? cleanContent(o.content) : offer && offer.content ? cleanContent(offer.content) : pass ? passContent(entry.sku, seasonNow()) : null;
    const base = { sku: entry.sku, mode, grantId, ...(offerId ? { offer: offerId, title: offer.title || entry.title } : {}), ...(pass ? { pass: true, title: entry.title } : {}) };
    if (isRecorded(grantId)) return { ...base, granted: false, duplicate: true };
    if (signedIn()) {
      const d = await deposit(o.sandbox ? { sandbox: { sku: entry.sku, ...(offerId ? { offer: offerId } : {}), id: grantId } } : { sessionId: grantId });
      if (d.ok) {
        recordDeposit(grantId, entry, offerId);
        const deposited = d.deposited && hasContent(d.deposited) ? d.deposited : (content || contentOf(entry));
        // a season pass: its keepsakes here at once too (the gift that /presence brings later then says nothing)
        const m = meta(), here = pass && m ? grantItems(m, deposited.items || [], grantId, 'treasury') : [];
        return { ...base, granted: false, treasury: true, deposited, balance: d.treasury, duplicate: d.duplicate, ...(pass ? { items: here, alreadyOwned: d.alreadyOwned || [] } : {}) };
      }
      // A season pass is the account's, never this city's alone (the account could then buy it again in another game): a
      // deposit that did not get through is tried again (the claim stays in flight; resume() and a store app's pending()
      // come back to it), and a refunded one brings nothing. Other refusals of the deposit fall back to this world as before.
      if (pass && !o.sandbox && d.why === 'refunded') return { ...base, granted: false, refunded: true };
      if (pass && !o.sandbox && !DEPOSIT_FINAL.has(d.why)) return { ...base, granted: false, waiting: true, why: d.why || 'error' };
    }
    const r = content && hasContent(content) && (offerId || pass) ? applyContent(entry, grantId, mode, content, offerId) : applyGrant(entry, grantId, mode);
    return { ...base, granted: r.granted, pending: !!r.pending, ...(r.duplicate ? { duplicate: true } : {}) };
  }

  // ---------------------------------------------------------- purchase (7.2)
  async function confirmPurchase(entry, offer) {
    const req = offer
      ? { sku: entry.sku, title: offer.title, desc: offer.blurb, priceLabel: offer.priceLabel, testMode: true, offer: offer.id, content: { ...offer.content, items: offer.content.items.slice() } }
      : { sku: entry.sku, title: entry.title, desc: entry.desc, priceLabel: entry.priceLabel, testMode: true };
    const hook = api.ui && typeof api.ui.confirm === 'function' ? api.ui.confirm : null;
    try {
      if (hook) return !!(await hook(req));
      if (typeof window !== 'undefined' && window && typeof window.confirm === 'function') {
        return !!window.confirm(`TEST MODE · nothing is charged.\n\nBuy ${req.title} for ${req.priceLabel}?`);
      }
      return true;                                           // headless harness: no UI to ask
    } catch (e) { return false; }
  }

  async function sandboxPurchase(entry, offer) {
    const ok = await confirmPurchase(entry, offer);
    if (!ok) {
      const payload = { sku: entry.sku, granted: false, mode: 'sandbox', cancelled: true, ...(offer ? { offer: offer.id } : {}) };
      emit('purchase', payload);
      return { ok: false, ...payload };
    }
    await delay(config.latencyMs);
    const grantId = `sandbox-${uuid()}`;
    // signed in on staging: the sandbox grant goes into the Treasury too (the live account Worker refuses it: applied here)
    const payload = await settle(entry, grantId, 'sandbox', { offer, sandbox: true });
    emit('purchase', payload);
    return { ok: true, ...payload };
  }

  function returnUrl() {
    const path = config.successPath || location.pathname || '/';
    return location.origin + (path.startsWith('/') ? path : '/' + path);
  }

  async function stripePurchase(entry, offer) {
    if (!hasLoc()) return fail(entry.sku, 'stripe', 'no-window', 'Stripe checkout needs a browser window.');
    try {
      const body = { sku: entry.sku, playerId: playerId(), returnUrl: returnUrl() };
      const ad = adIds(); if (ad) body.ad = ad;              // an ad visitor's Meta ids, for the server's Purchase event (adtrack.js)
      if (offer) Object.assign(body, { offer: offer.id }, standing());   // the store checks the offer's rules against level, region and rank
      const session = await callApi('/checkout', { method: 'POST', body, auth: isPassEntry(entry) });
      if (!session || typeof session.url !== 'string' || !/^https:\/\//.test(session.url)) throw new StoreError('bad-session', 'The store backend did not return a checkout link.');
      writeJson(KEYS.inflight, { sku: entry.sku, sessionId: session.id || null, at: Date.now(), unclaimed: false, ...(offer ? { offer: { id: offer.id, title: offer.title, content: offer.content } } : {}) });
      emit('redirect', { sku: entry.sku, url: session.url, sessionId: session.id || null });
      location.assign(session.url);
      return { ok: true, sku: entry.sku, granted: false, mode: 'stripe', redirect: true, sessionId: session.id || null };
    } catch (err) {
      if (offer && err.code === 'offer-unavailable') { offersMemo = { at: 0, key: '', list: null }; return fail(entry.sku, 'stripe', err.code, 'That special is no longer available.'); }
      return fail(entry.sku, 'stripe', err.code || 'network', err.message);
    }
  }

  // ---------------------------------------------------------- the store app's billing: buy, claim, finish
  async function nativePurchase(entry, offer) {
    const n = nativeStore();
    const productId = productIdOf(entry.sku, offer ? offer.id : null);
    if (!nativePrices[productId]) await loadNativePrices(offer || isPassEntry(entry) ? [productId] : []);
    if (!nativePrices[productId]) return fail(entry.sku, 'native', 'not-for-sale', 'This is not for sale in this version of the app yet.');
    // a Special: the store Worker checks its rules now (a one-time offer's 24 hours, this week's specials), because the store
    // charges before the Worker sees the purchase
    if (offer) {
      try { await callApi('/offers/check', { method: 'POST', body: { game: gameId(), playerId: playerId(), offer: offer.id, ...standing() } }); }
      catch (err) {
        if (err.code === 'offer-unavailable') { offersMemo = { at: 0, key: '', list: null }; return fail(entry.sku, 'native', err.code, err.message || 'That special is no longer available.'); }
        return fail(entry.sku, 'native', err.code || 'network', 'The store could not be reached. Nothing was charged; try again in a moment.');
      }
    }
    // a season pass: the same before the sheet (bought already this season, or the season ends within the hour)
    if (isPassEntry(entry)) {
      try { await callApi('/pass/check', { method: 'POST', auth: true, body: { game: gameId(), playerId: playerId(), sku: entry.sku } }); }
      catch (err) {
        passMemo = { at: 0, key: '', data: null };
        if (err.code === 'pass-unavailable' || err.code === 'already-owned') return fail(entry.sku, 'native', err.code, err.message || 'The season pass is not available now.');
        return fail(entry.sku, 'native', err.code || 'network', 'The store could not be reached. Nothing was charged; try again in a moment.');
      }
    }
    let proof;
    try { proof = await n.buy(productId, await accountToken()); }
    catch (err) {
      const cancelled = err && (err.code === 'canceled' || err.code === 'cancelled');
      // 'pending': the store took the request but someone else must approve it (Apple's Ask to Buy); it arrives through pending() once approved
      const waiting = err && err.code === 'pending';
      const payload = { sku: entry.sku, granted: false, mode: 'native', ...(cancelled ? { cancelled: true } : waiting ? { error: 'awaiting-approval', message: 'This purchase is waiting for approval. It arrives here as soon as it is approved.' } : { error: (err && err.code) || 'native-failed', message: (err && err.message) || 'The store could not complete the purchase.' }), ...(offer ? { offer: offer.id } : {}) };
      emit('purchase', payload);
      return { ok: false, ...payload };
    }
    if (!proof || (!proof.transaction && !proof.purchaseToken)) return fail(entry.sku, 'native', 'native-failed', 'The store did not confirm the purchase.');
    return claimNative(proof, entry, offer);
  }
  // A paid purchase becomes the usual grant. The store's transaction is finished only once the grant is on file and settled
  // here; until then the store keeps offering it (pending()), and resume() claims it again.
  async function claimNative(proof, entry, offer) {
    const known = { sku: entry ? entry.sku : null, native: { store: proof.store, productId: proof.productId, ref: proof.ref }, at: Date.now(), unclaimed: true, ...(offer ? { offer: { id: offer.id, title: offer.title, content: offer.content } } : {}) };
    writeJson(KEYS.inflight, known);
    try {
      let data;
      if (proof.store === 'microsoft') {
        // The Microsoft Store gives a web page no proof a server can check (its purchase token names the product, not the
        // purchase). Its purchases go into this city alone, as a signed-out purchase does, and never into a Treasury.
        const p = productOf(proof.productId), o = p && p.offer ? offerByIdLocal(p.offer) : null;
        data = { sku: o ? o.sku : p && p.sku, offer: o ? o.id : null, content: o ? o.content : null, grantId: `ms_${uuid()}`, local: true };
      } else {
        data = await callApi('/claim/native', { method: 'POST', body: { store: proof.store, game: gameId(), playerId: playerId(), productId: proof.productId, ...(proof.transaction ? { transaction: proof.transaction } : { purchaseToken: proof.purchaseToken }) } });
      }
      if (!data || typeof data.sku !== 'string') throw new StoreError('bad-answer', 'The store has not confirmed the purchase yet.', 200);
      const e = findEntry(data.sku);
      if (!e) throw new StoreError('unknown-sku', `The backend granted an unknown item "${data.sku}".`, 200);
      const offerId = typeof data.offer === 'string' && OFFER_RE.test(data.offer) ? data.offer : null;
      const off = offerId ? { id: offerId, title: offer && offer.id === offerId && offer.title ? offer.title : e.title } : null;
      const content = offerId ? (data.content && typeof data.content === 'object' ? data.content : offer && offer.id === offerId ? offer.content : null) : isPassEntry(e) && data.content && typeof data.content === 'object' ? data.content : null;
      const payload = data.local ? { ...(content && hasContent(content) && offerId ? applyContent(e, data.grantId, 'native', content, offerId) : applyGrant(e, data.grantId, 'native')), sku: e.sku, mode: 'native', grantId: data.grantId, ...(off ? { offer: off.id, title: off.title } : {}) }
        : await settle(e, data.grantId, 'native', { offer: off, content });
      if (payload.waiting) {   // a season pass whose deposit has not got through: the store keeps offering it (pending()) until it has
        writeJson(KEYS.inflight, known);
        const wait = { ...payload, error: 'treasury-waiting', message: WAITING_MSG };
        emit('purchase', wait);
        return { ok: false, ...wait };
      }
      try { await nativeStore().finish(proof); } catch (err) { /* finished again from pending() next time */ }
      clearInflight();
      emit('purchase', payload);
      return { ok: true, ...payload };
    } catch (err) {
      const transient = err.code === 'network' || err.status === 429 || err.status >= 500 || err.code === 'bad-answer' || /^http-/.test(err.code || '');
      if (!transient) clearInflight();
      const payload = { sku: known.sku, granted: false, mode: 'native', error: err.code || 'network', message: transient ? 'Your purchase is safe. The store has not confirmed it yet; it will arrive the next time the game opens.' : err.message };
      emit('purchase', payload);
      return { ok: false, ...payload };
    }
  }
  function offerByIdLocal(id) { const m = offersMemo.list && offersMemo.list.find(o => o.id === id); return m || null; }
  async function nativeRestore() {
    const n = nativeStore();
    if (!n || nativeDead) return;
    let list = [];
    try { list = await n.restore(); } catch (e) { return; }
    for (const proof of list) {
      if (!proof || !proof.productId || (!proof.transaction && !proof.purchaseToken)) continue;
      const p = productOf(proof.productId);
      const o = p && p.offer ? offerByIdLocal(p.offer) : null;
      const entry = p && p.sku ? findEntry(p.sku) : o ? findEntry(o.sku) : null;
      if (entry) await claimNative(proof, entry, o);   // another city's purchase is refused by the Worker and changes nothing
    }
  }
  // Purchases the store still holds unfinished (a claim that did not get through, an app closed mid-purchase): claim them.
  async function resumeNative() {
    const n = nativeStore();
    if (!n || nativeDead) return { handled: false };
    let list = [];
    try { list = await n.pending(); } catch (e) { return { handled: false }; }
    let last = { handled: false };
    for (const proof of list) {
      if (!proof || !proof.productId || (!proof.transaction && !proof.purchaseToken)) continue;
      const p = productOf(proof.productId);
      const o = p && p.offer ? offerByIdLocal(p.offer) : null;
      const entry = p && p.sku ? findEntry(p.sku) : o ? findEntry(o.sku) : null;
      last = { handled: true, ...(await claimNative(proof, entry, o)) };
    }
    return last;
  }

  function fail(sku, mode, code, message) {
    const payload = { sku, granted: false, mode, error: code, message };
    emit('purchase', payload);
    return { ok: false, ...payload };
  }

  // opts.offer: a special from Store.offers() (it sells at its sku's price and brings its own content)
  async function purchase(sku, opts = {}) {
    await readyPromise;
    if (config.mode === 'off') return { ok: false, sku, granted: false, error: 'store-off', message: 'Purchases are not available in this version of the game.' };
    const offer = opts && opts.offer ? normaliseOffer(opts.offer) : null;
    if (opts && opts.offer && !offer) return { ok: false, sku, granted: false, error: 'unknown-offer', message: 'That special is no longer available.' };
    if (offer && offer.endsAt && offer.endsAt <= Date.now()) return { ok: false, sku, granted: false, offer: offer.id, error: 'offer-unavailable', message: 'That special has ended.' };
    const entry = findEntry(offer ? offer.sku : sku);
    if (!entry) return { ok: false, sku, granted: false, error: 'unknown-sku', message: `Unknown item "${sku}".` };
    if (NON_CONSUMABLE.has(entry.kind) && owned(entry.sku)) return { ok: false, sku, granted: false, error: 'already-owned', message: `${entry.title} is already yours.` };
    if (busy) return { ok: false, sku, granted: false, error: 'busy', message: 'Another purchase is in progress.' };
    busy = true;
    if (isPassEntry(entry)) passMemo = { at: 0, key: '', data: null };
    try { return config.mode === 'native' ? await nativePurchase(entry, offer) : config.mode === 'stripe' ? await stripePurchase(entry, offer) : await sandboxPurchase(entry, offer); }
    finally { busy = false; }
  }

  // ---------------------------------------------------------- resume after Stripe (7.2): ?purchase=success&session_id=… | ?purchase=cancel
  function currentQuery() {
    if (!hasLoc() || typeof location.search !== 'string') return {};
    const p = new URLSearchParams(location.search);
    return { purchase: p.get('purchase'), sessionId: p.get('session_id') };
  }
  function stripQuery(keys) {
    if (!hasLoc() || typeof history === 'undefined' || !history || typeof history.replaceState !== 'function') return;
    try {
      const u = new URL(location.href);
      keys.forEach(k => u.searchParams.delete(k));
      history.replaceState(history.state ?? null, '', u.pathname + u.search + u.hash);
    } catch (e) { /* malformed location: leave the URL alone */ }
  }
  const inflight = () => readJson(KEYS.inflight, null);
  const clearInflight = () => writeJson(KEYS.inflight, null);

  // ---------------------------------------------------------- Meta ad measurement (adtrack.js; nothing unless the player came from an ad)
  function adIds() {
    try { const a = typeof window !== 'undefined' && window.AdTrack; if (!a || !a.active) return null; const i = a.ids(); return i && (i.fbc || i.fbp) ? i : null; } catch (e) { return null; }
  }
  function adPurchase(sessionId, sku, data) {
    try {
      const a = typeof window !== 'undefined' && window.AdTrack;
      if (!a || !a.active || !data || typeof data.value !== 'number' || typeof data.currency !== 'string') return;
      // the store Worker sends the same event (purchase.<session>) from the claim; Meta keeps one
      a.track('Purchase', { value: data.value, currency: data.currency, content_ids: [sku], content_type: 'product' }, { eventId: `purchase.${sessionId}`, relay: false });
    } catch (e) { /* measurement never gets in the way */ }
  }

  async function claimSession(sessionId, extra) {
    const known = inflight() || {};
    if (isRecorded(sessionId)) { clearInflight(); return { handled: true, ok: true, duplicate: true, sku: known.sku || null, grantId: sessionId, ...extra }; }
    try {
      const data = await callApi(`/claim?session_id=${enc(sessionId)}&playerId=${enc(playerId())}`);
      /*qa:M4answer*/ // a 200 that names no item is not an answer (a Wi-Fi sign-in page, a cut-off body): keep the session and ask again
      if (!data || typeof data !== 'object' || typeof data.sku !== 'string') throw new StoreError('bad-answer', 'The store has not confirmed the purchase yet.', 200);
      const entry = findEntry(data.sku);
      if (!entry) throw new StoreError('unknown-sku', `The backend granted an unknown item "${data.sku}".`, 200);
      // a special: the claim names it and says what it brings; the offer we left the page with fills any gap
      const was = known.offer && typeof known.offer === 'object' ? known.offer : null;
      const offerId = typeof data.offer === 'string' && OFFER_RE.test(data.offer) ? data.offer : was ? was.id : null;
      const offer = offerId ? { id: offerId, title: was && was.id === offerId && was.title ? was.title : entry.title } : null;
      const content = offerId ? (data.content && typeof data.content === 'object' ? data.content : was && was.id === offerId ? was.content : null) : isPassEntry(entry) && data.content && typeof data.content === 'object' ? data.content : null;
      // a reload during the deposit claims again (claim, deposit and the local grant are each idempotent by session)
      writeJson(KEYS.inflight, { ...known, sku: entry.sku, sessionId, unclaimed: true, at: known.at || Date.now() });
      const payload = await settle(entry, sessionId, 'stripe', { offer, content });
      if (payload.waiting) {   // a season pass whose deposit has not got through: claimed again on the next resume()
        adPurchase(sessionId, entry.sku, data);
        const wait = { ...payload, error: 'treasury-waiting', message: WAITING_MSG };
        emit('purchase', wait);
        return { handled: true, ok: false, ...wait, ...extra };
      }
      clearInflight();
      adPurchase(sessionId, entry.sku, data);
      emit('purchase', payload);
      return { handled: true, ok: true, ...payload, ...extra };
    } catch (err) {
      const transient = err.code === 'network' || err.status === 429 || err.status >= 500 || err.code === 'bad-answer' || /^http-/.test(err.code || '');   /*qa:M4keep*/ // a refusal that is not in the store's own words (a firewall, a proxy) is not a verdict: ask again
      if (transient) writeJson(KEYS.inflight, { ...known, sessionId, unclaimed: true, at: known.at || Date.now() });   // retried on the next resume()
      else clearInflight();
      /*qa:M4say*/ // someone who has just paid must hear that nothing is lost
      const payload = { sku: known.sku || null, granted: false, mode: 'stripe', grantId: sessionId, error: err.code || 'network', message: transient ? 'Your purchase is safe. The store has not confirmed it yet; it will arrive the next time the game opens.' : err.message };
      emit('purchase', payload);
      return { handled: true, ok: false, ...payload, ...extra };
    }
  }

  async function resume() {
    await readyPromise;
    flush();
    const q = currentQuery();
    if (q.purchase) stripQuery(['purchase', 'session_id']);
    if (q.purchase === 'cancel') {
      const known = inflight() || {};
      clearInflight();
      const payload = { sku: known.sku || null, granted: false, mode: config.mode, cancelled: true };
      emit('purchase', payload);
      return { handled: true, ok: false, ...payload };
    }
    if (q.purchase === 'success' && q.sessionId) return claimSession(q.sessionId, { fromQuery: true });
    const stale = inflight();
    if (stale && stale.unclaimed && stale.sessionId && config.mode === 'stripe') return claimSession(stale.sessionId, { retry: true });
    if (config.mode === 'native') { loadNativePrices(); return resumeNative(); }
    return { handled: false };
  }

  // ---------------------------------------------------------- restore (7.2): with an email → /restore, without → /entitlements
  async function restore(email) {
    await readyPromise;
    flush();
    const applied = [];
    if (config.mode === 'off') return { ok: true, mode: 'off', applied, message: 'Purchases are not available in this version of the game.' };
    if (config.mode !== 'stripe' && config.mode !== 'native') return { ok: true, mode: config.mode, applied, message: 'Test mode: purchases live in this browser only.' };
    // a store app: the store's own restore first (unfinished purchases and, on Apple, what this Apple ID owns for good), each
    // claimed for this city; then this city's grants on the store Worker, as on the web
    if (config.mode === 'native') await nativeRestore();
    try {
      const pid = enc(playerId());
      const clean = email ? String(email).trim().toLowerCase() : '';
      // release 1220: signed in, the request carries the account (a city linked to an account lists its purchases to it alone)
      const data = await callApi(clean ? `/restore?email=${enc(clean)}&playerId=${pid}` : `/entitlements?playerId=${pid}`, { auth: true });
      // Signed in, a grant this profile has not recorded goes to the Treasury, never to this world: /entitlements and /restore
      // also list grants already deposited (from another device, or before this browser's record), and the deposit is
      // idempotent by session, so a duplicate answer says "already there" and nothing is applied here. A deposit that fails
      // leaves the grant listed for the next restore; it is not applied here either, so a deposited grant never lands twice.
      const toTreasury = signedIn(), deposited = [];
      let waiting = 0;
      for (const g of Array.isArray(data.grants) ? data.grants : []) {
        if (!g || !g.grantId || isRecorded(g.grantId)) continue;
        const entry = findEntry(g.sku); if (!entry) continue;
        if (toTreasury) {
          const d = await deposit({ sessionId: g.grantId });
          if (!d.ok) { waiting++; continue; }
          const offerId = typeof g.offer === 'string' && OFFER_RE.test(g.offer) ? g.offer : null;
          recordDeposit(g.grantId, entry, offerId);
          const payload = { sku: entry.sku, granted: false, treasury: true, restored: true, duplicate: d.duplicate, mode: 'stripe', grantId: g.grantId,
            deposited: d.deposited && hasContent(d.deposited) ? d.deposited : g.content ? cleanContent(g.content) : contentOf(entry), balance: d.treasury, ...(offerId ? { offer: offerId } : {}) };
          deposited.push(payload);
          emit('purchase', payload);
          continue;
        }
        // a special restores with its own content when the store lists it; restore stays in this world, as before
        const offerId = typeof g.offer === 'string' && OFFER_RE.test(g.offer) ? g.offer : null, content = (offerId || isPassEntry(entry)) && g.content ? cleanContent(g.content) : null;
        if (isPassEntry(entry) && !(content && hasContent(content))) { waiting++; continue; }   // an older store that names no content: not applied empty
        const { granted, pending } = content && hasContent(content) && (offerId || isPassEntry(entry)) ? applyContent(entry, g.grantId, 'stripe', content, offerId) : applyGrant(entry, g.grantId, 'stripe');
        const payload = { sku: entry.sku, granted, mode: 'stripe', grantId: g.grantId, pending: !!pending, restored: true, ...(offerId ? { offer: offerId } : {}) };
        applied.push(payload);
        emit('purchase', payload);
      }
      return { ok: true, mode: 'stripe', applied, deposited, waiting, found: Array.isArray(data.grants) ? data.grants.length : 0, otherProfile: data.otherProfile || 0 };
    } catch (err) {
      return { ok: false, mode: 'stripe', applied, error: err.code || 'network', message: err.message };
    }
  }

  // ---------------------------------------------------------- public API (7.2)
  const api = {
    ui: { confirm: null },                                   // H sets Store.ui.confirm(req) -> Promise<bool>
    configure,
    // in a store app, the store's own price (native mode) instead of the catalog's dollars
    catalog: () => entries().map(e => withStorePrice(cloneEntry(e))),
    item: sku => { const e = findEntry(sku); return e ? withStorePrice(cloneEntry(e)) : null; },
    purchase,
    resume,
    restore,
    grant(sku, opts = {}) {                                  // manual/integrator grant; idempotent by grantId
      const entry = findEntry(sku);
      if (!entry) return { ok: false, sku, granted: false, error: 'unknown-sku' };
      const grantId = opts.grantId || `manual-${uuid()}`;
      const { granted, pending, duplicate } = applyGrant(entry, grantId, opts.mode || config.mode);
      return { ok: !duplicate, sku, granted, grantId, pending: !!pending, duplicate: !!duplicate };
    },
    flush,
    entitlements,
    owned,
    playerId,
    // TREASURY.md: the Specials, the Treasury and the conversions the panel and gifts.js share
    offers,
    startOffer,
    offersOn,
    pass,
    passContent,
    treasury,
    withdraw,
    canDeposit: () => signedIn(),
    hoursToMoney,
    contentOf: sku => { const e = findEntry(sku); return e ? contentOf(e) : null; },
    grantItems,
    gameId,
    pending: () => pendingQueue(),
    on, off,
    get mode() { return config.mode; },
    get shell() { return appShell(); },
    get nativeStore() { const n = nativeStore(); return n && !nativeDead ? n.store : null; },   // 'apple' | 'google' | 'microsoft' in native mode
    nativePrice: sku => nativePrices[productIdOf(sku)] || null,                       // 'android' | 'windows' | 'ios' inside a store app, else ''
    get config() { return { ...config }; },
    get catalogSource() { entries(); return catalogSource; },
    get warnings() { return warnings.slice(); },
    get busy() { return busy; },
    ready: null,
  };

  // Boot now (the <meta> lives in <head>, so it is readable from any body script); re-read once the DOM is complete.
  const readyPromise = new Promise(resolve => {
    boot();
    if (hasDoc() && document.readyState === 'loading' && typeof document.addEventListener === 'function') {
      document.addEventListener('DOMContentLoaded', () => { boot(); resolve(api); }, { once: true });
    } else resolve(api);
  });
  api.ready = readyPromise;
  return api;
})();
