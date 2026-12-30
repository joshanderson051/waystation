// Ad measurement for Meta (Facebook and Instagram) ads: privacy page, "Meta". The same file runs on the hub
// (hub/adtrack.js), in the seven worlds and in Port Solace; keep the copies byte for byte.
//
// Nothing goes to Meta unless the visitor arrived from one of our Meta ads: the ad link carries Meta's click marker
// (?fbclid=...), which is kept in a first-party cookie _fbc on this site's own domain for 90 days. Only then is Meta's
// pixel loaded. It never runs inside the store apps (App Store, Google Play, Microsoft Store), and a browser that sends
// Global Privacy Control is left alone. Each event also goes to our account server (POST /meta/event), which passes it to
// Meta's Conversions API under the same event id; Purchase and CompleteRegistration are sent by the servers themselves
// (workers/shared/meta.js), so the page fires only its browser copy of those.
//
// For every visitor whose link carries utm words, ad or not, it also keeps which of our links brought them (campaign(): "facebook/bta_leads_us/BTA_01", from the link's utm words, or
// "facebook" for a click marker alone) in a first-party cookie bta_from for the same 90 days; account.js tells our own account
// server once, for the owner's count of players per ad. Nothing with Global Privacy Control. Inside a store app only a campaign
// the app itself put on the address counts (kept apart, bta_from_app), never the browser's.
(function () {
  'use strict';
  var PIXEL = '1885830296068106';                     // the Build the Ages dataset id from Events Manager; empty = measurement off
  var DAYS = 90;
  var w = window, d = document;
  var noop = { active: false, track: function () { return null; }, ids: function () { return null; }, carry: function (u) { return u; }, ready: function (cb) { if (cb) cb(); }, flush: function () {}, campaign: campaign };

  function host() { return String(location.hostname || '').toLowerCase(); }
  function baseDomain() {
    var h = host();
    if (/(^|\.)portsolace\.com$/.test(h)) return 'portsolace.com';
    if (/(^|\.)buildtheages\.com$/.test(h)) return 'buildtheages.com';
    return '';                        // localhost and previews: a host-only cookie
  }
  function relayBase() {
    var h = host();
    if (/(^|\.)portsolace\.com$/.test(h)) return 'https://account.portsolace.com';
    if (/-staging\.buildtheages\.com$/.test(h)) return 'https://accounts-staging.buildtheages.com';
    if (/(^|\.)buildtheages\.com$/.test(h)) return 'https://accounts.buildtheages.com';
    return '';
  }
  function inStoreApp() {
    try {
      var q = new URLSearchParams(location.search), app = (q.get('app') || '').toLowerCase();
      if (app === 'ios' || app === 'android' || app === 'windows') return true;
      if (/BuildTheAgesApp\//.test(navigator.userAgent || '')) return true;
      var ref = d.referrer || '';
      // only our own Play app: Chrome gives android-app://com.facebook.katana for a link tapped in the Facebook app
      if (/^android-app:\/\/com\.primesignalmarketing\.buildtheages(\/|$)/.test(ref) || ref.indexOf('app-info://') === 0) return true;
      // the store app's marker for this visit: store.js keeps it in a game, hub.js on the hub
      var ss = w.sessionStorage && (w.sessionStorage.getItem('portsolace.app') || w.sessionStorage.getItem('bta.app'));
      if (ss === 'ios' || ss === 'android' || ss === 'windows') return true;
      var standalone = w.matchMedia && w.matchMedia('(display-mode: standalone)').matches;
      if (standalone && /Windows/.test(navigator.userAgent || '')) return true;
    } catch (e) { return true; }      // unsure: stay off
    return false;
  }
  function cookie(name) {
    var m = ('; ' + (d.cookie || '')).split('; ' + name + '=');
    if (m.length < 2) return '';
    try { return decodeURIComponent(m[1].split(';')[0]); } catch (e) { return ''; }
  }
  function setCookie(name, value) {
    var dom = baseDomain();
    d.cookie = name + '=' + encodeURIComponent(value) + '; Max-Age=' + DAYS * 86400 + '; Path=/; SameSite=Lax' +
      (location.protocol === 'https:' ? '; Secure' : '') + (dom ? '; Domain=' + dom : '');
  }
  // the link's utm words as "source/campaign/content"; the server cleans it again (workers/account/src/portauthority.js)
  var UTM = ['utm_source', 'utm_campaign', 'utm_content'], from = '';
  function campaign() { return from; }
  function noteCampaign(q, app, clicked) {
    var name = app ? 'bta_from_app' : 'bta_from', old = cookie(name);
    var words = UTM.map(function (k) { return String(q.get(k) || '').replace(/[^\w .\-]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60).trim(); });
    if (words[0] || words[1] || words[2]) {
      from = [words[0] || (clicked ? 'facebook' : 'link'), words[1] || '-', words[2] || '-'].join('/').replace(/(\/-)+$/, '');
      if (from !== old) setCookie(name, from);
    } else from = old || (clicked && !app ? 'facebook' : '');
  }
  var FBC = /^fb\.[0-2]\.\d{10,14}\.[A-Za-z0-9_\-]{8,500}$/;
  var FBP = /^fb\.[0-2]\.\d{10,14}\.\d{5,25}$/;

  try {
    if (navigator.globalPrivacyControl === true) { w.AdTrack = noop; return; }
    var query = new URLSearchParams(location.search), app = inStoreApp();
    if (app) noteCampaign(query, true, false);
    if (!PIXEL || app) { if (!app) noteCampaign(query, false, false); w.AdTrack = noop; return; }
    var clickId = query.get('fbclid');
    if (clickId && /^[A-Za-z0-9_\-]{8,500}$/.test(clickId)) {
      var old = cookie('_fbc');
      if (!old || old.split('.').slice(3).join('.') !== clickId) setCookie('_fbc', 'fb.1.' + Date.now() + '.' + clickId);
    }
    noteCampaign(query, false, FBC.test(cookie('_fbc')));
    if (!FBC.test(cookie('_fbc'))) { w.AdTrack = noop; return; }   // not an ad visitor: Meta's code never loads
  } catch (e) { w.AdTrack = noop; return; }

  // Meta's standard loader (connect.facebook.net/en_US/fbevents.js), unchanged in what it does.
  /* eslint-disable */
  !function (f, b, e, v, n, t, s) { if (f.fbq) return; n = f.fbq = function () { n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments); };
    if (!f._fbq) f._fbq = n; n.push = n; n.loaded = !0; n.version = '2.0'; n.queue = []; t = b.createElement(e); t.async = !0; t.src = v;
    s = b.getElementsByTagName(e)[0]; s.parentNode.insertBefore(t, s); }(w, d, 'script', 'https://connect.facebook.net/en_US/fbevents.js');
  /* eslint-enable */
  var loaded = false, waiting = [];
  try {
    var tag = d.querySelector('script[src*="connect.facebook.net"]');
    if (tag) tag.addEventListener('load', function () { loaded = true; var l = waiting; waiting = []; l.forEach(function (cb) { try { cb(); } catch (e) {} }); });
  } catch (e) { /* ready() falls back to its timeout */ }
  w.fbq('set', 'autoConfig', false, PIXEL);   // no automatic button or page-data collection: only the events below
  w.fbq('init', PIXEL);

  function newId(name) {
    var r = '';
    try { var a = new Uint32Array(2); crypto.getRandomValues(a); r = a[0].toString(36) + a[1].toString(36); } catch (e) { r = Math.random().toString(36).slice(2); }
    return name.toLowerCase() + '.' + Date.now().toString(36) + '.' + r;
  }
  function ids() {
    var fbc = cookie('_fbc'), fbp = cookie('_fbp');
    return { fbc: FBC.test(fbc) ? fbc : null, fbp: FBP.test(fbp) ? fbp : null, url: String(location.href).split('#')[0].slice(0, 1000) };
  }
  function relay(name, id, params) {
    var base = relayBase();
    if (!base) return;
    var i = ids(), custom = {};
    if (params && typeof params.content_name === 'string') custom.content_name = params.content_name;
    if (params && typeof params.content_category === 'string') custom.content_category = params.content_category;
    var body = JSON.stringify({ event_name: name, event_id: id, event_source_url: i.url, fbc: i.fbc, fbp: i.fbp, custom_data: custom });
    try {
      if (navigator.sendBeacon && navigator.sendBeacon(base + '/meta/event', new Blob([body], { type: 'text/plain' }))) return;
    } catch (e) { /* fall through */ }
    try { fetch(base + '/meta/event', { method: 'POST', body: body, keepalive: true, mode: 'no-cors', headers: { 'content-type': 'text/plain' } }); } catch (e) { /* lost */ }
  }

  // track(name, params, { eventId, relay }) -> the event id. relay:false for the events a server sends itself.
  function track(name, params, opts) {
    opts = opts || {};
    var id = opts.eventId || newId(name);
    try { w.fbq('track', name, params || {}, { eventID: id }); } catch (e) { /* the pixel is optional */ }
    // the relay needs Meta's browser id (_fbp), which the pixel sets once its script has run
    if (opts.relay !== false) {
      var job = function () { var i = unsent.indexOf(job); if (i >= 0) { unsent.splice(i, 1); relay(name, id, params); } };
      unsent.push(job); ready(job, 1500);
    }
    return id;
  }
  // the server copies still waiting go now: the page is about to leave
  var unsent = [];
  function flush() { unsent.slice().forEach(function (job) { job(); }); }
  // cb once Meta's script has loaded (and set _fbp), or after ms at the latest
  function ready(cb, ms) {
    var done = false, go = function () { if (!done) { done = true; cb(); } };
    if (loaded) { setTimeout(go, 50); return; }
    waiting.push(function () { setTimeout(go, 50); });
    setTimeout(go, ms || 1500);
  }
  // A link to another of our sites on a different domain (portsolace.com) carries the click marker along.
  function carry(url) {
    try {
      var c = cookie('_fbc'), u = new URL(url, location.href);
      if (!FBC.test(c) || u.hostname === location.hostname) return url;
      var mine = baseDomain(), theirs = /(^|\.)portsolace\.com$/.test(u.hostname) ? 'portsolace.com' : /(^|\.)buildtheages\.com$/.test(u.hostname) ? 'buildtheages.com' : '';
      if (!theirs || theirs === mine) return url;
      u.searchParams.set('fbclid', c.split('.').slice(3).join('.'));
      from.split('/').forEach(function (v, i) { if (v && v !== '-') u.searchParams.set(UTM[i], v); });
      return u.href;
    } catch (e) { return url; }
  }

  w.AdTrack = { active: true, track: track, ids: ids, carry: carry, ready: ready, flush: flush, campaign: campaign };
  track('PageView');
})();
