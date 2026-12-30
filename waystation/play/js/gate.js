// ============================================================
// PORT SOLACE — Gate: the sign-in gate and the "offers and news" notification question
// Classic script; exposes the `Gate` global. Loads after account.js and before main.js. The hub loads the same file
// (tools/build-hub.mjs copies it) and drives it through Gate.show / Gate.ask with its own sign-in.
//
// Both parts are switched on by the build, in <meta name="bta-flags">:
//   {"requireSignIn": {"app": true, "web": true}, "push": true}
//   requireSignIn.app  the store apps (Store.shell 'ios', 'android' or 'windows'); .web: a browser.
//   push               the question after sign-in and the "Special offers and news" switch in Settings.
// Without the tag (the default: deploy/live.json says nothing) this file does nothing at all.
// localStorage['bta.flags'] (the same JSON) overrides the tag for local testing: only on a page served from localhost
// (the checks in tools/), never on a live or staging address.
//
// The gate (Gate.start, called by main.js once the title is up)
//   A full-screen welcome over the title while the player is not signed in. It never shows where no account can be
//   made (Account.available false). A stored sign-in counts as signed in, so an offline start still opens the game.
//   Sign in with Apple comes first inside the App Store app (Account.appleAvailable); then "Create a free account" and
//   "Sign in", which are the game's existing sign-in (UI.openPortal: the accounts page for a game on one login, the
//   in-page form otherwise). A guest's station is untouched: the first sign-in uploads it and pays the usual bonus.
//   The gate comes back if the player signs out or the account is deleted.
//
// The question (once per account and browser; UX plan 1219 item 2, release 1232)
//   Not before play: the card waits for the first long timer the player starts (a clearing or a build of 10 minutes or
//   more: there is then something to be called back for, so this one may come in the first session), a later visit (a new
//   session at least 30 minutes after the last one, once the town has been on screen for a while) or a rank-up, whichever
//   comes first, and never over the title, the tour or another pop-up. Our own card leads with the player's own benefit: "Know when your builds are ready"
//   (Notify's finished-timer notices) plus the weekly specials notice. The App Store app's bridge carries only the
//   specials (no timers there), so its card still says only that. Inside the App Store app there is no card and no Settings switch until the
//   app's bridge says it can notify (BTANative.push, from 1.2.0): nothing dead is shown to an older build.
//   Only "Allow" reaches the system prompt (Notify.enable in a browser, BTANative.requestPush in the App Store app);
//   "Not now" closes it and play goes on either way. Allow stores the opt-in with its time and the player's time zone
//   on the account (Account.pushRegister -> POST /push/register); Settings can switch it off or on again.
// ============================================================
'use strict';

const Gate = (() => {
  const KEYS = { flags: 'bta.flags', asked: 'bta.push.asked', offers: 'bta.push.offers', visits: 'bta.push.visits', session: 'bta.push.visit' };
  const INK = '#1C1914', GOLD = '#EFC96F';
  const TEMPLE = '<svg viewBox="0 0 32 32" width="56" height="56" aria-hidden="true"><path d="M4 26h24M7 26V13m6 13V13m6 13V13m6 13V13M4 13h24L16 5z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/></svg>';
  const BELL = '<svg viewBox="0 0 24 24" width="30" height="30" aria-hidden="true"><path d="M6 17V11a6 6 0 1 1 12 0v6l1.6 1.6H4.4zM10 20.5a2 2 0 0 0 4 0" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"/></svg>';
  const CSS = `
.bta-gate,.bta-ask{position:fixed;inset:0;box-sizing:border-box;display:flex;justify-content:center;overflow:auto;-webkit-overflow-scrolling:touch;
  padding:calc(16px + env(safe-area-inset-top,0px)) calc(16px + env(safe-area-inset-right,0px)) calc(16px + env(safe-area-inset-bottom,0px)) calc(16px + env(safe-area-inset-left,0px));
  color:#F3E9D6;font:400 16px/1.45 var(--font-body,Spectral),Georgia,'Times New Roman',serif;-webkit-text-size-adjust:100%;text-align:center}
.bta-gate{z-index:44;align-items:center;background:linear-gradient(180deg,rgba(28,25,20,.42),rgba(28,25,20,.86) 42%,rgba(28,25,20,.97) 70%,${INK});-webkit-backdrop-filter:blur(3px);backdrop-filter:blur(3px)}
.bta-gate[data-solid]{background:${INK} var(--bta-gate-art,none) center / cover no-repeat}
.bta-gate[data-solid]::before{content:'';position:fixed;inset:0;background:linear-gradient(180deg,rgba(28,25,20,.42),rgba(28,25,20,.86) 42%,rgba(28,25,20,.97) 70%,${INK})}
.bta-ask{z-index:49;align-items:flex-end;background:rgba(12,10,8,.55)}
@media (min-width:560px){.bta-ask{align-items:center}}
.bta-gate *,.bta-ask *{box-sizing:border-box}
.bta-gate:focus,.bta-ask:focus{outline:none}
.bta-box{position:relative;width:100%;max-width:400px;margin:auto 0}
.bta-ask .bta-box{margin:0;padding:22px 18px 16px;border:1px solid rgba(239,201,111,.38);border-radius:16px;background:${INK};box-shadow:0 18px 60px rgba(0,0,0,.6)}
.bta-mark{color:${GOLD};line-height:0;margin-bottom:10px}
.bta-eyebrow{margin:0 0 4px;font:600 12px/1.3 var(--font-cond,Cinzel),Georgia,serif;letter-spacing:.16em;text-transform:uppercase;color:${GOLD}}
.bta-title{margin:0 0 10px;font:600 26px/1.18 var(--font-display,var(--font-cond,Cinzel)),Georgia,serif;letter-spacing:.04em;color:#FFF6E2;overflow-wrap:anywhere;text-shadow:0 2px 14px rgba(0,0,0,.7)}
.bta-ask .bta-title{font-size:21px}
.bta-lede{margin:0 auto 18px;max-width:34ch;font-size:16px;color:#E9DEC8}
.bta-kept{margin:0 auto 18px;padding:10px 12px;max-width:36ch;border:1px solid rgba(239,201,111,.45);border-radius:10px;background:rgba(239,201,111,.10);font-size:15px;color:#FFF1CF}
.bta-btn{display:flex;align-items:center;justify-content:center;gap:9px;width:100%;min-height:52px;margin:0 0 10px;padding:12px 16px;border:1px solid transparent;border-radius:12px;
  font:600 17px/1.2 var(--font-body,Spectral),Georgia,serif;letter-spacing:.01em;cursor:pointer;transition:transform .09s ease-out,filter .12s ease-out,background-color .12s ease-out;-webkit-appearance:none;appearance:none;touch-action:manipulation;-webkit-tap-highlight-color:transparent}
.bta-btn.gold{background:${GOLD};color:${INK};box-shadow:0 2px 0 #9C7B2E,0 10px 24px rgba(0,0,0,.35)}
.bta-btn.line{background:rgba(255,255,255,.04);color:#FFF6E2;border-color:rgba(239,201,111,.6)}
.bta-btn.apple{background:#fff;color:#000;font-family:-apple-system,BlinkMacSystemFont,'Helvetica Neue',sans-serif;font-weight:600}
.bta-btn.apple .g{font-size:20px;line-height:1;margin-top:-3px}
.bta-btn.quiet{min-height:48px;background:none;color:#E9DEC8;border-color:transparent;font-weight:500}
.bta-btn:focus-visible{outline:3px solid #FFF6E2;outline-offset:2px}
.bta-btn:disabled{opacity:.6;cursor:progress}
.bta-btn:active{transform:translateY(1px) scale(.985);filter:brightness(1.08)}
.bta-btn.line:active{background:rgba(239,201,111,.14)}
@media (prefers-reduced-motion:reduce){.bta-btn{transition:none}}
.bta-why{margin:8px auto 4px;padding:0;list-style:none;max-width:36ch;font-size:14px;color:#CFC3AB}
.bta-why li{margin:2px 0}
.bta-msg{min-height:20px;margin:2px 0 6px;font-size:14px;color:#FFD9A0}
.bta-legal{display:flex;flex-wrap:wrap;justify-content:center;gap:0 6px;margin:6px 0 0;font-size:13px}
.bta-legal a{display:inline-flex;align-items:center;min-height:44px;padding:0 8px;color:#CFC3AB;text-decoration:underline;text-underline-offset:3px}
@media (max-height:560px){.bta-mark svg{width:40px;height:40px}.bta-title{font-size:22px}.bta-lede{margin-bottom:12px}.bta-why{display:none}}
@media (prefers-reduced-motion:no-preference){.bta-gate .bta-box,.bta-ask .bta-box{animation:bta-in .28s ease-out both}}
@keyframes bta-in{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}
`;

  // ---------------------------------------------------------- small helpers
  const hasDoc = () => typeof document !== 'undefined' && !!document && !!document.body;
  const store = () => { try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch (e) { return null; } };
  const readJson = (k, dflt) => { try { const s = store(); const v = s && s.getItem(k); return v ? JSON.parse(v) : dflt; } catch (e) { return dflt; } };
  const writeJson = (k, v) => { try { const s = store(); if (!s) return; if (v == null) s.removeItem(k); else s.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode */ } };
  const acct = () => (typeof Account !== 'undefined' && Account ? Account : null);
  const notify = () => (typeof Notify !== 'undefined' && Notify && typeof Notify.state === 'function' ? Notify : null);
  const ui = () => (typeof UI !== 'undefined' && UI ? UI : null);
  const game = () => (typeof GAME_INFO !== 'undefined' && GAME_INFO && GAME_INFO.id ? GAME_INFO : null);
  const native = () => { try { return typeof window !== 'undefined' && window.BTANative && typeof window.BTANative === 'object' ? window.BTANative : null; } catch (e) { return null; } };
  const zone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) { return ''; } };

  // the test override is read only on a local development host, so no player's browser can switch the gate off with it
  const localHost = () => { try { const h = String(location.hostname || ''); return h === 'localhost' || h === '127.0.0.1' || h === '[::1]' || h.endsWith('.localhost'); } catch (e) { return false; } };
  function flags() {
    let f = {};
    try {
      const tag = hasDoc() && document.querySelector('meta[name="bta-flags"]');
      if (tag && tag.content) f = JSON.parse(tag.content) || {};
    } catch (e) { f = {}; }
    const over = localHost() ? readJson(KEYS.flags, null) : null;
    if (over && typeof over === 'object') f = { ...f, ...over };
    return f;
  }
  function shell() {
    if (typeof Store !== 'undefined' && Store && typeof Store.shell === 'string') return Store.shell;
    try { return document.documentElement.getAttribute('data-app') || ''; } catch (e) { return ''; }
  }
  function required() {
    const r = flags().requireSignIn;
    if (!r) return false;
    if (r === true) return true;
    return !!(shell() ? r.app : r.web);
  }
  const pushOn = () => flags().push === true;

  let styled = false;
  function style() {
    if (styled || !hasDoc()) return;
    styled = true;
    const s = document.createElement('style');
    s.setAttribute('data-bta-gate', ''); s.textContent = CSS;
    document.head.appendChild(s);
  }
  function el(html) { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; }
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const above = () => hasDoc() && (document.body.hasAttribute('data-modal') || document.body.hasAttribute('data-sheet'));   // the sign-in form or another pop-up is open over us

  // Keys stay inside whichever of our two layers is open, unless a pop-up is open above it (the sign-in form).
  let keysBound = false;
  function bindKeys() {
    if (keysBound || typeof window === 'undefined') return;
    keysBound = true;
    window.addEventListener('keydown', e => {
      const layer = askEl || gateEl;
      if (!layer || above()) return;
      if (e.key === 'Escape' && askEl) { e.preventDefault(); e.stopPropagation(); answer('later'); return; }
      e.stopPropagation();                                   // the game under the gate hears nothing
      if (e.key !== 'Tab') return;
      const list = [...layer.querySelectorAll('button, a[href]')].filter(n => !n.disabled && n.offsetParent !== null);
      if (!list.length) return;
      const at = list.indexOf(document.activeElement), last = list.length - 1;
      e.preventDefault();
      list[e.shiftKey ? (at <= 0 ? last : at - 1) : (at < 0 || at === last ? 0 : at + 1)].focus();
    }, true);
  }

  // ---------------------------------------------------------- the gate
  // show({brand, eyebrow, hasSave, apple, onApple, onCreate, onSignIn, links:{privacy, terms, support}, art, solid, zIndex})
  let gateEl = null;
  function show(o = {}) {
    if (!hasDoc()) return null;
    style(); bindKeys();
    hide();
    const links = o.links || {};
    const legal = [['privacy', 'Privacy'], ['terms', 'Terms'], ['support', 'Support']].filter(([k]) => links[k])
      .map(([k, label]) => `<a href="${esc(links[k])}" target="_blank" rel="noopener">${label}</a>`).join('');
    gateEl = el(`<div class="bta-gate" id="bta-gate" tabindex="-1" role="dialog" aria-modal="true" aria-labelledby="bta-gate-title"${o.solid ? ' data-solid' : ''}>
      <div class="bta-box">
        ${o.mark === false ? '' : `<div class="bta-mark">${TEMPLE}</div>`}
        <p class="bta-eyebrow">${esc(o.eyebrow || 'Welcome')}</p>
        <h1 class="bta-title" id="bta-gate-title">${esc(o.brand || 'Port Solace')}</h1>
        ${o.hasSave
          ? `<p class="bta-kept" data-kept>${esc(o.kept || 'Your station is kept. Sign in and it is attached to your account, safe on every device.')}</p>`
          : `<p class="bta-lede">${esc(o.lede || 'Sign in to play. Your account keeps what you build and opens it on any device.')}</p>`}
        ${o.apple ? `<button type="button" class="bta-btn apple" data-act="apple" aria-label="Sign in with Apple"><span class="g" aria-hidden="true"></span><span>Sign in with Apple</span></button>` : ''}
        <button type="button" class="bta-btn gold" data-act="create">${o.apple ? 'Continue with email' : 'Create a free account'}</button>
        <button type="button" class="bta-btn line" data-act="signin">${o.apple ? 'I have an account: sign in' : 'Sign in'}</button>
        <p class="bta-msg" role="status" aria-live="polite"></p>
        <ul class="bta-why"><li>One account and one cloud save, on every device</li><li>Battles against other players</li><li>Free to play</li></ul>
        ${legal ? `<p class="bta-legal">${legal}</p>` : ''}
      </div></div>`);
    if (o.zIndex) gateEl.style.zIndex = String(o.zIndex);
    if (o.solid && o.art) gateEl.style.setProperty('--bta-gate-art', `url("${String(o.art).replace(/"/g, '%22')}")`);
    const acts = { apple: o.onApple, create: o.onCreate, signin: o.onSignIn };
    gateEl.addEventListener('click', e => {
      const b = e.target.closest && e.target.closest('[data-act]');
      if (!b || typeof acts[b.dataset.act] !== 'function') return;
      say('');
      try { acts[b.dataset.act](); } catch (err) { say('That did not work. Try again.'); }
    });
    document.body.appendChild(gateEl);
    document.documentElement.setAttribute('data-gate', '');
    // the keyboard starts inside the gate, on the layer itself: no button wears a focus ring before a key is pressed
    try { gateEl.focus({ preventScroll: true }); } catch (e) { /* focus is a nicety */ }
    return gateEl;
  }
  function say(text) { const m = gateEl && gateEl.querySelector('.bta-msg'); if (m) m.textContent = text || ''; }
  function hide() {
    if (gateEl) { gateEl.remove(); gateEl = null; }
    if (hasDoc()) document.documentElement.removeAttribute('data-gate');
  }

  // ---------------------------------------------------------- the question
  // ask({title, body, onAllow}) -> Promise<'allow' | 'later'>. onAllow runs inside the click (the system prompt needs the gesture).
  // Only its two buttons (and Escape) answer it. A tap beside the card is one meant for the map, and so is any tap in the card's
  // first moment (ASK_DEAF): the question is asked once, so neither may count as a "Not now".
  let askEl = null, askDone = null;
  const ASK_DEAF = 800;
  function ask(o = {}) {
    if (!hasDoc()) return Promise.resolve('later');
    if (askEl) return Promise.resolve('later');
    style(); bindKeys();
    askEl = el(`<div class="bta-ask" id="bta-ask" tabindex="-1" role="dialog" aria-modal="true" aria-labelledby="bta-ask-title">
      <div class="bta-box">
        <div class="bta-mark">${BELL}</div>
        <h2 class="bta-title" id="bta-ask-title">${esc(o.title || askWords().title)}</h2>
        <p class="bta-lede" data-ask-body>${esc(o.body || askWords().body)}</p>
        <button type="button" class="bta-btn gold" data-ask="allow">Allow</button>
        <button type="button" class="bta-btn quiet" data-ask="later">Not now</button>
      </div></div>`);
    if (o.zIndex) askEl.style.zIndex = String(o.zIndex);
    const shownAt = Date.now();
    askEl.addEventListener('click', e => {
      const b = e.target.closest && e.target.closest('[data-ask]'), since = Date.now() - shownAt;
      if (since >= 0 && since < ASK_DEAF) return;
      if (b) { if (b.dataset.ask === 'allow' && typeof o.onAllow === 'function') { try { o.onAllow(); } catch (err) { /* the answer still counts */ } } answer(b.dataset.ask); }
    });
    document.body.appendChild(askEl);
    try { askEl.focus({ preventScroll: true }); } catch (e) { /* a nicety */ }
    return new Promise(done => { askDone = done; });
  }
  function answer(a) {
    if (askEl) { askEl.remove(); askEl = null; }
    const d = askDone; askDone = null;
    if (d) d(a);
  }

  // ---------------------------------------------------------- "offers and news": the opt-in, kept on the account
  // What this browser last knew: {uid, on, at}. The account Worker holds the truth (push_prefs).
  const offersLocal = () => { const a = acct(), u = a && a.state.user, o = readJson(KEYS.offers, null); return o && u && o.uid === u.id ? o : null; };
  const offersOn = () => { const o = offersLocal(); return !!(o && o.on); };
  function setOffersLocal(on) { const a = acct(), u = a && a.state.user; if (u) writeJson(KEYS.offers, { uid: u.id, on: !!on, at: Date.now() }); }
  const nativePush = () => { const n = native(); return n && n.push === true && typeof n.requestPush === 'function' ? n : null; };
  // The App Store app before 1.2.0 has no push bridge, and its web view has no Web Push: it is never asked, and Settings shows no switch.
  const appWithoutPush = () => shell() === 'ios' && !nativePush();
  function permission() { try { return typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'; } catch (e) { return 'unsupported'; } }
  // Can this device be asked at all? The App Store app through its bridge; a browser when notify.js can subscribe.
  function canPush() {
    if (nativePush()) return true;
    if (appWithoutPush()) return false;
    const n = notify(); if (!n) return false;
    const s = n.state();
    return !!(s.supported && s.configured && typeof n.subscription === 'function');
  }
  async function registerDevice(offers) {
    const a = acct(); if (!a || typeof a.pushRegister !== 'function') return { ok: false };
    const base = { tz: zone(), ...(typeof offers === 'boolean' ? { offers } : {}) };
    const np = nativePush();
    if (np) {
      let r = null;
      try { r = typeof offers === 'boolean' && offers ? await np.requestPush() : await np.pushStatus(); } catch (e) { r = null; }
      const granted = r && (r.granted === true || r.status === 'authorized' || r.status === 'provisional' || r.status === 'ephemeral');
      if (!granted) return { ok: false, blocked: !!(r && (r.granted === false || r.status === 'denied')) };
      if (!r.token) return a.pushPrefs({ offers: !!offers, tz: base.tz });       // the token follows (bta-native-push-token)
      return a.pushRegister({ kind: 'apns', token: r.token, env: r.env === 'sandbox' ? 'sandbox' : 'production', ...base });
    }
    const n = notify(); if (!n) return { ok: false };
    let sub = null;
    try { sub = await n.subscription(); } catch (e) { sub = null; }
    if (!sub) return { ok: false, blocked: permission() === 'denied' };
    return a.pushRegister({ kind: 'web', subscription: sub, ...base });
  }
  // The yes, from our card's Allow or from the Settings switch: runs inside the click.
  async function allowOffers() {
    const n = notify();
    if (!nativePush() && n) {
      // the system prompt, and the browser's subscription; it also turns on "Notify me when something finishes"
      if (permission() !== 'granted' || !n.state().wanted) { const ok = await n.enable(); if (!ok && permission() !== 'granted') return { ok: false, blocked: permission() === 'denied' }; }
    }
    const r = await registerDevice(true);
    if (r && r.ok) setOffersLocal(true);
    emit();
    return r || { ok: false };
  }
  async function stopOffers() {
    const a = acct(); if (!a || typeof a.pushPrefs !== 'function') return { ok: false };
    const r = await a.pushPrefs({ offers: false, tz: zone() });
    if (r && r.ok) setOffersLocal(false);
    emit();
    return r;
  }
  // At a signed-in start: learn the account's choice (it may have been made on another device) and, when it is yes and
  // this device may notify, refresh this device's registration. Never prompts.
  let synced = '';
  async function syncOffers() {
    const a = acct(); if (!a || !pushOn() || !a.state.signedIn || !a.state.user || typeof a.pushPrefs !== 'function') return;
    if (synced === a.state.user.id) return;
    synced = a.state.user.id;
    const p = await a.pushPrefs();
    if (!p || !p.ok) { synced = ''; return; }
    setOffersLocal(!!p.offers);
    if (p.offersAt != null) writeJson(KEYS.asked, { ...(readJson(KEYS.asked, {}) || {}), [a.state.user.id]: p.offersAt });   // answered somewhere already: no card here
    if (p.offers && canPush() && (nativePush() || permission() === 'granted')) registerDevice().catch(() => {});
    emit();
  }
  const listeners = [];
  function emit() { for (const fn of listeners.slice()) { try { fn(); } catch (e) { /* a listener's own trouble */ } } }
  function offersState() {
    const a = acct(), signedIn = !!(a && a.state.signedIn);
    const perm = nativePush() ? 'native' : permission();
    return { enabled: pushOn() && !appWithoutPush(), signedIn, supported: canPush(), on: signedIn && offersOn(), blocked: perm === 'denied', permission: perm };
  }

  // The card's words: the player's own benefit first. A browser gets Notify's finished-timer notices with the yes; the App
  // Store app's bridge carries only the weekly specials, so its card says only that.
  function askWords() {
    if (nativePush()) return { title: "Don't miss this week's specials", body: "Get this week's special offers. You can turn this off in Settings." };
    const ps = !game();
    return {
      title: 'Know when your builds are ready',
      body: ps ? 'A note when a module is finished or an expedition is back, and this week\'s specials. Turn either off in Settings.'
        : 'A note when a building is finished or an expedition is back, and this week\'s specials. Turn either off in Settings.',
    };
  }

  // Visits, counted per account in this browser: a new session (this tab's sessionStorage has no mark) at least VISIT_GAP
  // after the last one counted. The first visit is for playing; the card may come from the second.
  const VISIT_GAP = 30 * 60e3, SETTLE_MS = 45e3, RANK_MS = 4000, TIMER_MS = 2500, LONG_MS = 10 * 60e3, LEFT_MS = 5 * 60e3;
  function visitCount(uid) {
    const all = readJson(KEYS.visits, {}) || {}, v = all[uid] && typeof all[uid] === 'object' ? all[uid] : { n: 0, at: 0 };
    let mark = null;
    try { mark = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(KEYS.session) : null; } catch (e) { mark = null; }
    if (mark === String(uid)) return v.n || 0;
    const now = Date.now();
    if (!v.n || now - (v.at || 0) >= VISIT_GAP) v.n = (v.n || 0) + 1;
    v.at = now;
    writeJson(KEYS.visits, { ...all, [uid]: v });
    try { if (typeof sessionStorage !== 'undefined') sessionStorage.setItem(KEYS.session, String(uid)); } catch (e) { /* counted by time alone */ }
    return v.n;
  }
  const wait = ms => new Promise(r => setTimeout(r, ms));
  // The town is on screen and nothing else holds the player: the title is gone (UI.started), no tour, no pop-up, no gate.
  function playing() {
    const u = ui();
    if (!u || !u.started || above() || gateEl || askEl || document.querySelector('.offer-pop.moment')) return false;   // nor over a one-time offer
    try { if (typeof Tutorial !== 'undefined' && Tutorial && Tutorial.active) return false; } catch (e) { /* no tour here */ }
    try { if (typeof document !== 'undefined' && document.hidden) return false; } catch (e) { /* no document */ }
    return true;
  }
  async function untilPlaying(limitMs, ok = playing) {
    for (let t = 0; t < limitMs; t += 1000) { if (ok()) return true; await wait(1000); }
    return ok();
  }
  // release 1232: for the card after a timer starts, the map must be free as well: no panel, no building in hand, no
  // celebration, no fight, no offer and no tip, so the tap meant for them never lands on the card
  function idle() {
    if (!playing()) return false;
    const b = document.body;
    return !b.hasAttribute('data-panel') && !b.hasAttribute('data-placing') && !document.querySelector('.bv, .cele-band, .offer-pop, #tour-tip');
  }
  // and the timer must still be running with some minutes to go: after "Clear now" there is nothing to be told about
  function timerLeft() {
    try {
      const pl = MetaAdapter.plot(), cl = pl && pl.clearing;
      return !!(cl && cl.endsAt - Date.now() >= LEFT_MS) || MetaAdapter.buildingCells().some(b => b.remainingMs >= LEFT_MS);
    } catch (e) { return false; }
  }

  // The unlock ladder (ladder.js, LADDER.md): the card never comes in a player's first session (the first rank-up there waits),
  // nor in a session in which the ladder has shown something new, so a session brings at most one new thing to answer.
  // The card after the first long timer is the one exception: a notice about what the player just started, not a new system.
  // It may come in the first session, but still not in one in which the ladder has shown something.
  const ladderFree = () => { try { return typeof Ladder === 'undefined' || !Ladder || !Ladder.on || Ladder.quietSession(); } catch (e) { return true; } };
  const ladderQuiet = () => { try { return typeof Ladder === 'undefined' || !Ladder || !Ladder.on || (!Ladder.firstSession() && Ladder.quietSession()); } catch (e) { return true; } };
  // The card, once per account in this browser, when the device can be asked and has not refused already.
  // reason: 'visit' (a signed-in start; only from the second visit), 'rank' (the first rank-up, any visit) or 'timer' (the first
  // long timer, any visit; not in the App Store app, whose card is about the specials alone).
  let asking = false;
  async function maybeAsk(reason = 'visit') {
    const a = acct();
    if (asking || !pushOn() || !a || !a.state.signedIn || !a.state.user) return;
    const timer = reason === 'timer', quiet = () => (timer ? ladderFree() : ladderQuiet()), ready = timer ? idle : playing;
    if (timer && nativePush()) return;
    asking = true;
    try {
      await syncOffers();
      const uid = a.state.user.id, asked = readJson(KEYS.asked, {}) || {};
      if (asked[uid] || offersOn() || !canPush() || permission() === 'denied') return;
      if (reason === 'visit' && visitCount(uid) < 2) return;              // the first visit is for playing
      if (!quiet()) return;                                              // the ladder: not in a first session, nor beside something new
      // into the town first: after the title, the tour and any pop-up; then a while of play (or the rank-up banner's moment)
      if (!(await untilPlaying(timer ? 5 * 60e3 : 15 * 60e3, ready))) return;
      await wait(timer ? TIMER_MS : reason === 'rank' ? RANK_MS : SETTLE_MS);
      if (!(await untilPlaying(5 * 60e3, ready)) || !a.state.signedIn) return;
      if ((readJson(KEYS.asked, {}) || {})[uid] || offersOn() || !quiet()) return;
      if (timer && !timerLeft()) return;                                 // not asked, so the next long timer may
      const got = await ask({ onAllow: () => { allowOffers().then(r => { const u = ui(); if (u && typeof u.toast === 'function') u.toast(r && r.ok ? 'Notifications are on. Settings switches them off.' : r && r.blocked ? 'Notifications are blocked for this site. Settings has the switch when you change your mind.' : 'Notifications could not be switched on just now. Settings has the switch.', r && r.ok ? 'good' : 'warn'); }); } });
      writeJson(KEYS.asked, { ...(readJson(KEYS.asked, {}) || {}), [uid]: Date.now() });
      // a no is kept on the account too, so the other games do not ask again; Settings has the switch
      if (got !== 'allow' && typeof a.pushPrefs === 'function') a.pushPrefs({ offers: false, tz: zone() }).then(r => { if (r && r.ok) setOffersLocal(false); });
    } finally { asking = false; }
  }

  // ---------------------------------------------------------- the game's side (main.js calls Gate.start once the title is up)
  function isFresh(p) {
    const st = (p && p.stats) || {};
    const sectors = p && p.sectors && typeof p.sectors === 'object' ? Object.keys(p.sectors).length : 0;
    return !(st.buildsPlaced > 0 || st.servedTotal > 0 || st.collects > 0 || st.missionsClaimed > 0 || sectors > 1);
  }
  const signedIn = () => { const a = acct(); return !!(a && (a.state.signedIn || (a.session && a.session.hasToken))); };
  function hub() { const g = game(); return g && g.hub ? String(g.hub).replace(/\/+$/, '') : ''; }
  function gameLinks() {
    const h = hub();
    if (h) return { privacy: `${h}/privacy`, terms: `${h}/terms`, support: `${h}/support` };
    return { privacy: '../privacy.html', terms: '../terms.html', support: '../support.html' };
  }
  function openPortal(tab, start) {
    const a = acct(), u = ui();
    // a game on one login: the accounts page, opened where the button says (start: 'signup' or 'apple')
    if (game() && a && typeof a.signIn === 'function' && a.signIn(start ? { start } : undefined)) { say('Opening the sign-in page…'); return; }
    if (u && typeof u.openPortal === 'function') u.openPortal(tab);
    else say('Sign-in could not open. Reload the page and try again.');
  }
  // the world's key art (the title's own picture), for the gate to stand on
  function gateArt() {
    try {
      const a = typeof Art !== 'undefined' && Art && typeof Art.keyart === 'function' ? Art.keyart(typeof innerWidth === 'number' && innerWidth < 1100) : null;
      return a ? new URL(a, document.baseURI).href : '';
    } catch (e) { return ''; }
  }
  function showGameGate() {
    if (gateEl) return;
    const a = acct(), m = typeof Meta !== 'undefined' && Meta && Meta.profile ? Meta.profile : null;
    const bonus = ui() && ui().ACCOUNT_BONUS ? ui().ACCOUNT_BONUS : 0;
    show({
      brand: game() ? game().title || 'Port Solace' : 'Port Solace',
      solid: !!gateArt(), art: gateArt(),
      mark: !!game(),
      // what the game is, in one plain line before "Create a free account" (UX plan 1219, quick win)
      lede: game() ? 'A free city builder set in real history. Sign in to play: your account keeps your city on every device.'
        : 'A free space-station builder. Sign in to play: your account keeps your station on every device.',
      hasSave: !!(m && !isFresh(m)),
      kept: `Your station is kept. Sign in and it is attached to your account${bonus ? `, with ${bonus} Antimatter as a thank-you` : ''}.`,
      apple: !!(a && a.appleAvailable),
      onApple: () => openPortal('login', 'apple'),
      onCreate: () => openPortal('signup', a && a.appleAvailable ? '' : 'signup'),
      onSignIn: () => openPortal('login', ''),
      links: gameLinks(),
    });
  }
  function check() {
    const a = acct(); if (!a) return;
    if (required() && a.available && !signedIn()) { showGameGate(); return; }
    hide();
    if (a.state.signedIn) maybeAsk('visit');
  }
  // The first sign-in's thank-you (UI.payAccountBonus) is paid when the HUD hears the sign-in. One made on the accounts page
  // happens before the HUD exists, so with the gate on it is paid as the game starts (the HUD pays it once per save).
  function payBonusAtStart() {
    let n = 0;
    const t = setInterval(() => {
      const a = acct(), u = ui();
      if (++n > 900 || !a) { clearInterval(t); return; }
      if (!u || !u.started || !a.state.signedIn || above() || askEl) return;
      clearInterval(t);
      try { if (typeof u.payAccountBonus === 'function') u.payAccountBonus(); } catch (e) { /* the next sync pays it */ }
    }, 1000);
  }
  let started = false;
  function start() {
    if (started) return; started = true;
    const a = acct(); if (!a || typeof a.on !== 'function') return;
    if (!required() && !pushOn()) return;
    if (required()) payBonusAtStart();
    a.on('signed-in', () => setTimeout(check, 0));
    a.on('signed-out', () => { synced = ''; setTimeout(check, 0); });
    a.on('state', () => { if (gateEl && signedIn()) check(); });
    // the first rank-up may bring the card on any visit (meta.js emits 'rank' through Sim)
    if (pushOn() && typeof Sim !== 'undefined' && Sim && typeof Sim.on === 'function') Sim.on('rank', () => { const b = acct(); if (b && b.state.signedIn) maybeAsk('rank'); });
    // so may the first long timer: a ring being cleared, a build or an upgrade (meta.js emits both with totalMs)
    if (pushOn() && typeof Sim !== 'undefined' && Sim && typeof Sim.on === 'function') {
      const long = d => { const b = acct(); if (d && d.totalMs >= LONG_MS && b && b.state.signedIn) maybeAsk('timer'); };
      Sim.on('plot', d => { if (d && d.state === 'start') long(d); });
      Sim.on('build-start', long);
    }
    // the App Store app hands over (or renews) its device token after the page has loaded
    if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('bta-native-push-token', () => { if (pushOn() && offersOn()) registerDevice().catch(() => {}); });
    check();
  }

  return {
    start, check, show, hide, ask, say,
    required, pushOn, flags,
    get open() { return !!gateEl; },
    get asking() { return !!askEl; },
    offers: { state: offersState, allow: allowOffers, stop: stopOffers, on: fn => { if (typeof fn === 'function') listeners.push(fn); } },
    offersOn,
  };
})();
