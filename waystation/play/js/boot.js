// ============================================================
// boot.js: the first script of the page (after game.js and migrate.js). Two jobs, both about the first seconds.
// Classic script; exposes the `Boot` global.
//
// 1. The opening screen (#boot in index.html, styled in css/style.css "boot"): the key art, the game's name and one
//    gold bar, on screen from the first paint until the title is whole (scripts in, the sign-in looked up, the world's
//    pictures loaded). The title then fades in complete: no dead form, no picture popping in, no jump when the account
//    line arrives. Boot.progress(pct) moves the bar (hud.js titleLoading), Boot.done() fades the screen out (hud.js when
//    the title is ready, main.js when the sign-in gate goes up or the game could not start). It also goes by itself
//    after 25 s, whatever happened.
//
// 2. A player sent here signed in by the hub (?sso=1) with no sign-in stored in this world: the quiet look for that
//    sign-in (account.js trySilent: /health on the accounts host, then /authorize?prompt=none) starts HERE, before the
//    engine's scripts have even loaded, instead of after them. The page used to boot the whole game, leave for the
//    accounts host and boot the whole game a second time. window.__ssoEarly is a promise account.js waits on: true
//    when the browser is leaving, false when this look found nothing (account.js then does not look again).
//    Same rules as account.js: only a game on the one login, never in a frame, never for an automated browser, only
//    with query parameters a quiet attempt may carry, and only when the accounts host answers and knows this game.
// ============================================================
'use strict';

const Boot = (() => {
  const doc = typeof document !== 'undefined' ? document : null;
  const el = () => (doc ? doc.getElementById('boot') : null);
  let pct = 0, shown = 0, gone = false, timer = 0, t0 = Date.now(), leaving = false;
  // The key art fades in once it is loaded and goes if it fails. Release 1220: here, not in onload/onerror on the tag,
  // which the Content-Security-Policy refuses. The picture may have finished before this script runs.
  (function art() {
    const img = doc && doc.getElementById('boot-art');
    if (!img) return;
    const loaded = () => img.classList.add('in'), failed = () => img.remove();
    if (img.complete) { if (img.naturalWidth) loaded(); else failed(); return; }
    img.addEventListener('load', loaded, { once: true });
    img.addEventListener('error', failed, { once: true });
  })();

  function paint() {
    const fill = doc && doc.getElementById('boot-fill');
    if (fill) fill.style.transform = `scaleX(${Math.max(0.03, Math.min(1, shown / 100))})`;
  }
  // The bar never stands still and never goes back: while scripts load it creeps toward 40, then follows the pictures.
  function tick() {
    if (gone) return;
    const creep = Math.min(40, (Date.now() - t0) / 150);              // 40% after six seconds of script loading
    const want = Math.max(creep, pct);
    shown += (want - shown) * 0.25;
    paint();
  }
  function progress(p) { if (Number.isFinite(p)) pct = Math.max(pct, 40 + Math.max(0, Math.min(100, p)) * 0.6); }
  function done() {
    if (gone || leaving) return;
    gone = true; clearInterval(timer);
    shown = 100; paint();
    const b = el();
    if (doc && doc.documentElement) doc.documentElement.removeAttribute('data-boot');
    if (doc && doc.documentElement) doc.documentElement.removeAttribute('data-opening');   // the title under it may be seen now (style.css)
    if (!b) return;
    b.classList.add('out');
    setTimeout(() => { b.hidden = true; }, 520);
  }
  if (doc) {
    // speed-1210: the title lays itself out under this screen (the account line, the hub link, the old-address link arrive
    // as the scripts run); it is kept out of sight meanwhile so those moves are not counted as layout shifts (style.css)
    try { doc.documentElement.setAttribute('data-opening', ''); } catch (e) { /* no document */ }
    timer = setInterval(tick, 80);
    setTimeout(done, 25000);
    // the name is lettered in the game's own face: shown once that face is in (or after a moment, in whatever is there)
    const lettered = () => { try { doc.documentElement.setAttribute('data-fonts', ''); } catch (e) { /* no document */ } };
    try { if (doc.fonts && doc.fonts.ready) doc.fonts.ready.then(lettered, lettered); } catch (e) { /* older browser */ }
    setTimeout(lettered, 1400);
  }

  // ---------------------------------------------------------- 2. the hub's sign-in, looked up at once
  const QUIET_OK = /^(app|sso|em|ref|gclid|fbclid|msclkid|utm_[a-z]+)$/;
  function early() {
    try {
      if (typeof window === 'undefined' || !doc || typeof GAME_INFO === 'undefined' || !GAME_INFO || !GAME_INFO.id) return null;
      const q = new URLSearchParams(location.search || '');
      if (q.get('sso') !== '1' || q.has('code') || q.has('error') || q.has('reset')) return null;
      for (const k of q.keys()) if (!QUIET_OK.test(k)) return null;
      if (window.top && window.top !== window) return null;
      if (navigator.webdriver || navigator.onLine === false) return null;
      if (typeof crypto === 'undefined' || typeof fetch !== 'function') return null;
      const ls = localStorage, ss = sessionStorage;
      try { const s = JSON.parse(ls.getItem('portsolace.account') || 'null'); if (s && typeof s.token === 'string' && s.token) return null; } catch (e) { /* unreadable: as if none */ }
      // the App Store app without the sign-in bridge has no accounts (account.js configure)
      const ios = /BuildTheAgesApp\//.test(navigator.userAgent || '') || q.get('app') === 'ios' || ss.getItem('bta.app') === 'ios';
      if (ios && !(window.BTANative && window.BTANative.accounts === true)) return null;
      let base = '';
      try { const tag = doc.querySelector('meta[name="portsolace-account"]'); base = (JSON.parse((tag && tag.getAttribute('content')) || '{}') || {}).apiBase || ''; } catch (e) { base = ''; }
      try { const o = JSON.parse(ls.getItem('portsolace.account.config') || 'null'); if (o && typeof o === 'object' && o.apiBase !== undefined) base = o.apiBase; } catch (e) { /* no override */ }
      base = String(base || '').trim().replace(/\/+$/, '');
      if (!/^https?:\/\/\S+$/.test(base)) return null;
      const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
      const giveUp = ctrl ? setTimeout(() => ctrl.abort(), 6000) : 0;
      return fetch(`${base}/health`, { mode: 'cors', credentials: 'omit', signal: ctrl ? ctrl.signal : undefined })
        .then(r => (r.ok ? r.json() : null))
        .then(h => {
          clearTimeout(giveUp);
          if (!h || !Array.isArray(h.games) || !h.games.includes(GAME_INFO.id)) return false;
          const nonce = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
          ss.setItem('portsolace.account.state', nonce); ss.setItem('portsolace.account.silent', '1');
          if (ss.getItem('portsolace.account.state') !== nonce) return false;
          const back = new URL(location.href);
          for (const k of ['code', 'state', 'error', 'reset', 'sso']) back.searchParams.delete(k);
          back.hash = '';
          leaving = true;                                   // the opening screen stays up: the next thing seen is this page again, signed in
          location.replace(`${base}/authorize?game=${encodeURIComponent(GAME_INFO.id)}&return=${encodeURIComponent(back.href)}&state=${nonce}&prompt=none`);
          // if the browser has not left after a while the game carries on (account.js stops the navigation the same way)
          setTimeout(() => { leaving = false; }, 8000);
          return true;
        })
        .catch(() => { clearTimeout(giveUp); return false; });
    } catch (e) { return null; }
  }
  const p = early();
  if (p && typeof window !== 'undefined') window.__ssoEarly = p;

  return { progress, done, get gone() { return gone; }, get leaving() { return leaving; } };
})();
