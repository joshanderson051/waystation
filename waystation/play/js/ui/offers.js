// ============================================================
// PORT SOLACE — what an offer looks like, what it is worth, and when one is pointed out (OFFERS.md)
// Classic script after ui/hud.js; exposes OfferArt, OfferValue and OfferPop. The same file serves Port Solace and every
// Build the Ages world: wording is Port Solace's, each world's build rewrites it (its lexicon).
//
//   OfferArt   a picture per offer made from this world's own art, on the player's device: a pile of the premium
//              currency or of coins whose size follows the amount (more in the offer, more in the picture), both piles
//              for an offer with both, and for theme packs the packs' own card pictures side by side. Nothing is
//              downloaded that the game does not already have, so there is no picture set that could be half there.
//   OfferValue what one dollar buys in an offer against the smallest regular bundle, worked out from the amounts and
//              the price on the card and nothing else. A keepsake (a theme pack, a livery) has no such figure.
//   OfferPop   one small notice, at a level-up or a new age, that names one offer and opens the Store on it. It never
//              sells by itself, never blocks the game, and keeps the rules in OfferPop.RULES. When the store has a
//              one-time offer ready for this player (reaching a level or a region, OFFERS.md section 6), the notice is
//              that offer instead: a card in front of the town with its real 24-hour countdown, which the store starts
//              when the card first shows and enforces. Weekly specials new this week come before older offers.
//              Fair play (FEEL-1215): no notice in a player's first session, at most one in 8 hours, none during a battle
//              or for half an hour after a lost one, and none in a visit that opened with the welcome-back screen.
// ============================================================
'use strict';

const OfferValue = (() => {
  const cat = () => { try { return typeof Store !== 'undefined' && Store && typeof Store.catalog === 'function' ? Store.catalog() : []; } catch (e) { return []; } };
  const goldOf = i => (i && i.grant && i.grant.am) || (i && i.kind === 'am' ? i.amount : 0) || 0;
  const hoursOf = i => (i && i.grant && i.grant.credits && i.grant.credits.hours) || 0;
  // the smallest regular bundle of each kind: what one dollar buys there is the yardstick
  function base() {
    const c = cat(), cheapest = list => list.filter(i => i.priceCents > 0).sort((a, b) => a.priceCents - b.priceCents)[0] || null;
    const g = cheapest(c.filter(i => i.kind === 'am' && goldOf(i) > 0)), h = cheapest(c.filter(i => i.kind === 'credits' && hoursOf(i) > 0));
    return { gold: g ? goldOf(g) / (g.priceCents / 100) : 0, hours: h ? hoursOf(h) / (h.priceCents / 100) : 0, goldSku: g, hoursSku: h };
  }
  // how many times the smallest bundle's amount per dollar (1 = the same); null where nothing can be compared
  function ratio(content, priceCents) {
    const b = base(), c = content || {}, dollars = (Number(priceCents) || 0) / 100;
    if (!(dollars > 0)) return null;
    let worth = 0;
    if (c.gold > 0) { if (!b.gold) return null; worth += c.gold / b.gold; }
    if (c.hours > 0) { if (!b.hours) return null; worth += c.hours / b.hours; }
    if (!worth || (Array.isArray(c.items) && c.items.length)) return null;
    return worth / dollars;
  }
  // "+43%" up to double, "2.5×" from there; '' for the yardstick itself
  function label(r) {
    if (r == null || r < 1.045) return '';
    return r < 1.995 ? `+${Math.round((r - 1) * 100)}%` : `${(Math.round(r * 10) / 10).toFixed(1).replace(/\.0$/, '')}×`;
  }
  // the sentence a screen reader hears and the card's small print says
  function sentence(r) {
    const l = label(r); if (!l) return '';
    // a store app sells in the buyer's own currency (store.js mode 'native'): "for your money", not "for each dollar"
    const per = typeof Store !== 'undefined' && Store && Store.mode === 'native' ? 'for your money' : 'for each dollar';
    return r < 1.995 ? `${l.slice(1)} more ${per} than the smallest bundle` : `${l.slice(0, -1)} times as much ${per} as the smallest bundle`;
  }
  const perDollar = (amount, priceCents) => (priceCents > 0 ? amount / (priceCents / 100) : 0);
  // of a list of {content, priceCents}, the index that gives the most for a dollar (-1: nothing comparable, or a tie of one)
  function best(list) {
    let at = -1, top = 1.045, n = 0;
    list.forEach((o, i) => { const r = ratio(o.content, o.priceCents); if (r != null) { n++; if (r > top) { top = r; at = i; } } });
    return n > 1 ? at : -1;
  }
  return { base, ratio, label, sentence, perDollar, best, goldOf, hoursOf };
})();

const OfferArt = (() => {
  const W = 360, H = 270, ICON = { gold: 'antimatter', coins: 'credits' };
  const urls = {}, icons = {}, asked = {}, listeners = [];
  let tell = 0;
  // how many pieces a pile holds: it grows with the amount, steeply at first, so 50 and 140 already look different
  const count = (kind, amount) => Math.max(1, Math.min(16, Math.round(kind === 'gold' ? Math.sqrt(Math.max(0, amount)) / 2.4 : Math.sqrt(Math.max(0, amount)) * 2.2)));
  // a heap seen from the front: the widest row at the bottom (first), each row above one shorter
  function rows(n) { let b = 1; while (b * (b + 1) / 2 < n) b++; const out = []; for (let k = b, left = n; k > 0 && left > 0; k--) { const c = Math.min(k, left); out.push(c); left -= c; } return out; }
  function draw(kind, n) {
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d'), img = icons[kind], box = img._box, r = rows(n), b = r[0], DX = 0.56, DY = kind === 'gold' ? 0.36 : 0.30;
    const s = Math.min(150 - 4 * n, (W - 24) / (1 + DX * (b - 1)), (H - 30) / (1 + DY * (r.length - 1)));
    const pileW = s * (1 + DX * (b - 1)), pileH = s * (1 + DY * (r.length - 1)), baseY = H - 12 - (H - 30 - pileH) * 0.3;
    if (n >= 8) {   // the larger piles shine
      const glow = g.createRadialGradient(W / 2, baseY - pileH * 0.55, 8, W / 2, baseY - pileH * 0.55, pileW * 0.62);
      glow.addColorStop(0, kind === 'gold' ? 'rgba(206,150,255,.42)' : 'rgba(255,214,120,.38)'); glow.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = glow; g.fillRect(0, 0, W, H);
    }
    const shade = g.createRadialGradient(W / 2, baseY - s * 0.07, 2, W / 2, baseY - s * 0.07, pileW * 0.56);
    shade.addColorStop(0, 'rgba(0,0,0,.55)'); shade.addColorStop(1, 'rgba(0,0,0,0)');
    g.save(); g.translate(W / 2, baseY - s * 0.07); g.scale(1, 0.2); g.translate(-W / 2, -(baseY - s * 0.07)); g.fillStyle = shade; g.fillRect(0, baseY - s * 0.07 - pileW, W, pileW * 2); g.restore();
    for (let i = r.length - 1; i >= 0; i--) {   // the rows behind first
      const k = r[i], sz = s * (1 - 0.05 * i), rowW = sz * (1 + DX * (k - 1)), y = baseY - sz - i * s * DY;
      try { g.filter = i ? `brightness(${(1 - 0.08 * i).toFixed(2)})` : 'none'; } catch (e) { /* no canvas filters: every row as bright */ }
      for (let j = 0; j < k; j++) {
        const nudge = (((i * 7 + j * 13 + n) % 5) - 2) * s * 0.012;
        g.drawImage(img, box.x, box.y, box.w, box.h, (W - rowW) / 2 + j * sz * DX + nudge + (sz - sz * box.w / box.m) / 2, y + nudge * 0.6 + (sz - sz * box.h / box.m), sz * box.w / box.m, sz * box.h / box.m);
      }
    }
    try { g.filter = 'none'; } catch (e) { /* as above */ }
    if (n >= 8) {   // a few glints over the heap, always in the same places
      const star = (x, y, q) => { g.save(); g.translate(x, y); g.fillStyle = 'rgba(255,250,225,.95)'; g.beginPath(); for (let a = 0; a < 8; a++) { const rad = a % 2 ? q * 0.22 : q, t = a * Math.PI / 4; g.lineTo(Math.cos(t) * rad, Math.sin(t) * rad); } g.closePath(); g.fill(); g.restore(); };
      const top = baseY - pileH, pts = [[0.2, 0.3, 9], [0.78, 0.18, 7], [0.55, 0.02, 10], [0.9, 0.55, 6], [0.08, 0.66, 6]];
      pts.slice(0, n >= 12 ? 5 : 3).forEach(([fx, fy, q]) => star((W - pileW) / 2 + fx * pileW, top + fy * pileH, q));
    }
    return c;
  }
  // the part of an icon that is drawn on (its file has clear space around it): {x, y, w, h, m: the longer side}
  function inked(im) {
    const w = im.naturalWidth, h = im.naturalHeight, whole = { x: 0, y: 0, w, h, m: Math.max(w, h) };
    try {
      const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.drawImage(im, 0, 0);
      const d = g.getImageData(0, 0, w, h).data; let x0 = w, y0 = h, x1 = -1, y1 = -1;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 40) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      if (x1 < x0) return whole;
      return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1, m: Math.max(x1 - x0 + 1, y1 - y0 + 1) };
    } catch (e) { return whole; }
  }
  function loadIcon(kind) {
    if (icons[kind]) return Promise.resolve(icons[kind]);
    return new Promise((res, rej) => {
      const url = typeof Art !== 'undefined' && Art.url ? Art.url('icons', ICON[kind], 128) : null; if (!url) return rej(new Error('no art'));
      const im = new Image(); im.decoding = 'async'; im.onload = () => { im._box = inked(im); icons[kind] = im; res(im); }; im.onerror = () => rej(new Error('no picture')); im.src = url;
    });
  }
  function make(kind, n) {
    const key = `${kind}${n}`; if (asked[key]) return; asked[key] = true;
    loadIcon(kind).then(() => new Promise(res => { const c = draw(kind, n); if (c.toBlob) c.toBlob(b => res(b ? URL.createObjectURL(b) : c.toDataURL()), 'image/webp', 0.92); else res(c.toDataURL()); }))
      .then(url => { urls[key] = url; clearTimeout(tell); tell = setTimeout(() => listeners.forEach(fn => { try { fn(); } catch (e) { /* a listener's own trouble */ } }), 60); })
      .catch(() => { /* no art pack: the single icon stays */ });
  }
  // the pile's picture, or null while it is being made (the caller shows the plain icon until onReady fires)
  function pile(kind, amount) { const n = count(kind, amount), key = `${kind}${n}`; if (!urls[key]) make(kind, n); return urls[key] || null; }
  const plain = (kind, px) => (typeof Art !== 'undefined' ? Art.img('icons', ICON[kind], px, { alt: '', fallback: icon(kind === 'gold' ? 'am' : 'credits', Math.round(px * 0.6)) }) : '');
  const pileImg = (kind, amount, cls) => { const u = pile(kind, amount); return u ? `<img class="pile ${cls}" src="${u}" alt="" draggable="false">` : `<span class="pile ${cls} plain">${plain(kind, 44)}</span>`; };
  const packOf = item => { const m = /^pack_(.+)$/.exec(String(item)); return m && typeof PACKS !== 'undefined' && Array.isArray(PACKS) ? PACKS.find(p => p.id === m[1]) || null : null; };
  const packCard = p => (p.art && p.art.card && typeof PACK_ART_BASE !== 'undefined'
    ? `<img class="pk" src="${esc(PACK_ART_BASE + p.art.card)}" alt="" loading="lazy" decoding="async" draggable="false">`
    : `<span class="pk swatch" style="background:linear-gradient(${esc(p.roof || '#888')} 0 46%, ${esc(p.trim || '#ccc')} 46% 54%, #E9E2D2 54%)"></span>`);
  // The picture for what an offer brings ({gold, hours, items}). Always markup; `data-pic` names what is shown, so a
  // check can count how many different pictures a store has.
  function html(content, o = {}) {
    const c = content || {}, packs = (Array.isArray(c.items) ? c.items : []).map(packOf).filter(Boolean), cls = o.cls || 'offer-pic';
    if (packs.length) {
      const decor = packs.length === 1 && packs[0].art && typeof PACK_ART_BASE !== 'undefined' ? (packs[0].art.decor || []).slice(0, 3) : [];
      return `<span class="${cls} packs n${Math.min(packs.length, 8)}" data-pic="packs:${esc(packs.map(p => p.id).join('+'))}">` +
        `<span class="pk-row">${packs.map(packCard).join('')}</span>` +
        decor.map((d, i) => `<img class="dk dk${i + 1}" src="${esc(PACK_ART_BASE + d.url)}" alt="" loading="lazy" decoding="async" draggable="false">`).join('') +
        (c.gold > 0 ? `<span class="pk-extra">${plain('gold', 16)}<span class="num">+${Fmt.n(c.gold)}</span></span>` : '') + `</span>`;
    }
    const g = c.gold > 0, h = c.hours > 0;
    if (g && h) return `<span class="${cls} both" data-pic="coins${count('coins', c.hours)}+gold${count('gold', c.gold)}">${pileImg('coins', c.hours, 'back')}${pileImg('gold', c.gold, 'front')}</span>`;
    if (g || h) { const kind = g ? 'gold' : 'coins', amount = g ? c.gold : c.hours; return `<span class="${cls} one" data-pic="${kind}${count(kind, amount)}">${pileImg(kind, amount, 'solo')}</span>`; }
    return `<span class="${cls} none" data-pic="none">${o.fallback || ''}</span>`;
  }
  return { html, pile, count, onReady(fn) { listeners.push(fn); } };
})();

const OfferPop = (() => {
  // The rules, in one place (OFFERS.md says them in words). Times in ms.
  const RULES = {
    minLevel: 3,                 // never before the city's third level: the first two are for learning the game
    minPlayMs: 5 * 60e3,         // nor in the first five minutes after the page opened
    perVisit: 1,                 // OFFERS.md 7: at most one notice in a visit (the page opened once) ...
    gapMs: 8 * 3600e3,           // ... and at most one in any eight hours, so reopening the game does not bring another (release 1215: the owner kept 8 h, OFFERS.md 7 and 8)
    afterLossMs: 30 * 60e3,      // FEEL-1215: nothing for this long after a lost battle (a won one may still bring its notice)
    quietAfter: 3,               // closed or left unanswered this many times in a row ...
    quietMs: 3 * 24 * 3600e3,    // ... and none for three days
    delayMs: 7000,               // it waits for the level-up's own celebration to pass
    showMs: 20000,               // then leaves by itself (a one-time offer's card stays until it is answered)
    sessionTries: 8,             // a one-time offer that became due while the game was closed: looked for this many times,
    sessionEveryMs: 2 * 60e3,    // this far apart, from minPlayMs on, whenever nothing is open
    awayMs: 20 * 3600e3,         // OFFERS.md 7: back after this long away, the visit's notice may name any offer (weekly first)
    retryMs: 5000,               // a moment that comes while a sheet or a panel is open (a battle's result) waits this long ...
    retries: 24,                 // ... this many times for the town to be clear again
    watchMs: 10 * 60e3,          // how often the Store button's count of running specials is brought up to date
  };
  const KEY = 'portsolace.offerpop', T0 = Date.now();
  let el = null, timer = 0, current = null, currentTrigger = '', ticker = 0, scrim = null, onKey = null, shownThisVisit = 0, visitShownAt = 0, shortThisVisit = false, live = [];
  const read = () => { try { const v = JSON.parse(localStorage.getItem(KEY) || '{}'); return v && typeof v === 'object' ? v : {}; } catch (e) { return {}; } };
  const write = v => { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch (e) { /* no storage: it is kept for this visit only */ } mem = v; };
  let mem = null;
  const state = () => mem || (mem = Object.assign({ last: 0, closed: 0, quietUntil: 0, off: false, seen: [], visit: 0 }, read()));
  // when this device last opened the game, read once before this visit is written down (OFFERS.md 7, back after a day)
  const AWAY = (() => { try { const s = state(), prev = Number(s.visit) || 0; s.visit = T0; write(s); return prev ? T0 - prev : 0; } catch (e) { return 0; } })();
  const storeOpen = () => { try { return typeof Store !== 'undefined' && Store && Store.mode !== 'off' && typeof Store.offersOn === 'function' ? Store.offersOn() : false; } catch (e) { return false; } };
  const level = () => { try { return Math.floor(Number(Sim.state.level) || 1); } catch (e) { return 1; } };
  // FEEL-1215: the visit in which this town was founded is its player's first session: no notice in it. A save brought
  // from the cloud keeps its own founding time, so a player on a new device is not new.
  const firstSession = () => { try { if (typeof Ladder !== 'undefined' && Ladder && Ladder.on && Ladder.firstSession()) return true; const p = Meta.profile; return !!(p && Number(p.createdAt) >= T0 - 60e3); } catch (e) { return false; } };
  // the unlock ladder (ladder.js): no notice for ten minutes after a new system has been shown, so a level-up brings one new thing
  const ladderNew = () => { try { return typeof Ladder !== 'undefined' && !!Ladder && Ladder.on && Ladder.recent(10 * 60e3); } catch (e) { return false; } };   // = QUIET_MS below
  let hushed = false;   // the welcome-back screen opened this visit (OfferPop.hush): it stays a visit without selling
  const busy = () => {
    try {
      if (typeof UI === 'undefined' || !UI.started) return 'not-started';
      if (typeof Tutorial !== 'undefined' && Tutorial && Tutorial.active) return 'tour';
      if (typeof Overlays !== 'undefined' && Overlays.anyOpen()) return 'something-open';
      if (UI.panel) return 'panel-open';
      if (document.body.getAttribute('data-screen') !== 'game' && document.body.getAttribute('data-screen')) return 'not-in-town';
      if (document.querySelector('.bv')) return 'something-open';   // FEEL-1215: a fight or a replay on screen, whatever holds it
    } catch (e) { return 'unknown'; }
    return null;
  };
  // why no notice may show now, or null when one may
  // 'short' is the player's own tap on something they could not pay for: it may come at any time in a visit (once), and
  // does not use up the visit's one notice; every other moment keeps every rule.
  function refuse(trigger) {
    const s = state(), now = Date.now(), asked = trigger === 'short';
    if (!storeOpen()) return 'no-store';                       // no store behind this build (or a store app without billing)
    if (s.off) return 'switched-off';
    // FEEL-1215 fair play. Tools that set _minPlayMs to 0 ("as if played a while") lift the first-session rule with it.
    if (api._minPlayMs > 0 && firstSession()) return 'first-session';
    if (s.lossAt && now - s.lossAt < RULES.afterLossMs && now >= s.lossAt) return 'after-a-loss';
    if (hushed && !asked) return 'welcome-back';
    if (!asked && api._minPlayMs > 0 && ladderNew()) return 'something-new';
    if (asked) { if (shortThisVisit) return 'one-a-visit'; }
    else {
      if (trigger === 'levelup' && level() < RULES.minLevel) return 'too-early';
      if (now - T0 < api._minPlayMs) return 'just-arrived';
      if (shownThisVisit >= RULES.perVisit && now - visitShownAt < RULES.gapMs) return 'one-a-visit';   // a visit longer than the gap counts as a new one
      if (s.last && now - s.last < RULES.gapMs) return 'one-a-day';
    }
    if (s.quietUntil && now < s.quietUntil) return 'quiet-week';
    return busy();
  }
  const BUSY = new Set(['something-open', 'panel-open', 'not-in-town', 'tour']);
  const isPack = o => /^packs?_/.test(o.id) || (o.content.items || []).length > 0;
  // what "shown before" remembers: a weekly special once for each week it runs (its end names the week), the rest once
  const seenId = o => (o.kind === 'weekly' && o.endsAt ? `${o.id}@${Math.round(o.endsAt / 864e5)}` : o.id);
  // the one offer to name: this week's specials not shown yet, else anything not shown yet, else the one that gives the
  // most for a dollar. A running one-time offer is not named again (its card was the notice). A new account is shown the
  // Founding Offer (its first purchase, double) when the store still lists it; a player short of the premium currency is
  // shown the offers that bring some.
  function pick(list, trigger) {
    const s = state(); let plain = list.filter(o => !isPack(o) && o.kind !== 'timed'); if (!plain.length) return null;
    if (trigger === 'account') { const w = plain.find(o => o.id === 'welcome'); if (w) return { offer: w, isNew: !s.seen.includes(seenId(w)) }; }
    if (trigger === 'short') { const g = plain.filter(o => (o.content.gold || 0) > 0); if (!g.length) return null; plain = g; }
    const fresh = plain.filter(o => !s.seen.includes(seenId(o))), weekly = fresh.filter(o => o.kind === 'weekly');
    const pool = weekly.length ? weekly : fresh.length ? fresh : plain, at = OfferValue.best(pool);
    return { offer: pool[at >= 0 ? at : 0], isNew: fresh.length > 0 };
  }
  function close(how) {
    clearTimeout(timer); clearInterval(ticker); ticker = 0;
    if (scrim) { const sc = scrim; scrim = null; sc.classList.add('out'); setTimeout(() => sc.remove(), 260); }
    if (onKey) { document.removeEventListener('keydown', onKey, true); onKey = null; }
    if (!el) return;
    const s = state();
    if (how === 'look') s.closed = 0;
    else if (currentTrigger === 'short') { /* the player asked: closing it says nothing about notices */ }
    else if (how === 'dismiss' || how === 'timeout') { s.closed = (s.closed || 0) + 1; if (s.closed >= RULES.quietAfter) { s.quietUntil = Date.now() + RULES.quietMs; s.closed = 0; } }
    write(s);
    const gone = el; el = null; current = null;
    gone.classList.add('out'); setTimeout(() => gone.remove(), 260);
  }
  // the countdown to an offer's real end ("23:59:41"), kept current while the notice is up
  // "23:59:41" to the second while under two days, so the card shows its time running; "3 d 4 h" beyond
  const clock = clockOf;   // ui/panels.js (loaded before this file): h:mm:ss under two days, then Fmt.ms
  const ends = until => `<span class="num cd" data-until="${Math.round(until)}">${esc(clock(until - Date.now()))}</span>`;
  function tick() {
    if (!el) return;
    for (const c of el.querySelectorAll('[data-until]')) { const left = +c.dataset.until - Date.now(); c.textContent = clock(left); if (left <= 0) { close('ended'); return; } }
  }
  const MID_DOT = () => (typeof MID !== 'undefined' ? MID : '·');
  // the notice's first words: why it came now (OFFERS.md 7)
  function kicker(offer, trigger, isNew) {
    const said = { short: 'Short of Antimatter?', account: 'For your new account' }[trigger];
    const why = said || (offer.kind === 'weekly' ? 'This week only' : null) || ({ age: 'A new age', battle: 'After the battle', return: 'Welcome back', account: 'For your new account', short: 'Short of Antimatter?' })[trigger] || `Level ${level()}`;
    return `${why} ${MID_DOT()} ${isNew ? 'new in the Store' : 'in the Store'}`;
  }
  function show(offer, isNew, trigger) {
    if (el) close('replace');
    const s = state(), sid = seenId(offer);
    if (trigger === 'short') shortThisVisit = true; else { s.last = Date.now(); shownThisVisit = Date.now() - visitShownAt < RULES.gapMs ? shownThisVisit + 1 : 1; visitShownAt = Date.now(); }
    if (!s.seen.includes(sid)) s.seen = [...s.seen, sid].slice(-60); write(s);
    current = offer; currentTrigger = trigger;
    const r = OfferValue.ratio(offer.content, offer.priceCents), val = OfferValue.label(r), moment = offer.kind === 'timed' && offer.endsAt;
    // the value in large letters (worked out from the amounts and the price, OfferValue): the first thing the eye meets
    const price = `<span class="pop-price"><span class="num">${esc(offer.priceLabel)}</span>${val ? `<span class="val-chip big" title="${esc(Fmt.cap(OfferValue.sentence(r)))}">${esc(val)} value</span>` : ''}</span>`;
    el = document.createElement('aside');
    el.setAttribute('role', moment ? 'dialog' : 'complementary'); el.setAttribute('aria-label', moment ? 'A one-time offer' : 'An offer in the Store');
    if (moment) {
      // A one-time offer: in front of the town, with the real end the store keeps. The game keeps running behind it.
      el.className = 'offer-pop moment glass';
      el.innerHTML = `<i class="spine"></i><span class="pop-kicker">One-time offer ${MID_DOT()} ${esc(why(trigger))}</span>` +
        `${OfferArt.html(offer.content, { cls: 'offer-pic pop-pic' })}` +
        `<div class="pop-main"><span class="pop-name">${esc(offer.title)}</span><span class="pop-what">${esc(Fmt.cap(shopContentLine(offer.content)))}</span>${price}</div>` +
        `<p class="pop-clock">${icon('clock', 14)}<span>Only for the next ${esc(String(offer.hours || 24))} hours, and only once. Ends in ${ends(offer.endsAt)}</span></p>` +
        `<div class="pop-acts"><button type="button" class="btn am pop-go" data-pop="look">See it in the Store</button><button type="button" class="btn ghost pop-later" data-pop="dismiss">Not now</button></div>` +
        `<button type="button" class="pop-x" data-pop="dismiss" aria-label="Close this offer">${icon('close', 16)}</button>` +
        `<button type="button" class="pop-off" data-pop="off">Do not show offers</button>`;
      scrim = document.createElement('div'); scrim.className = 'offer-scrim'; scrim.addEventListener('click', () => close('dismiss'));
      onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); close('dismiss'); } };
      document.addEventListener('keydown', onKey, true);
    } else {
      el.className = 'offer-pop glass';
      el.innerHTML = `<i class="spine"></i>${OfferArt.html(offer.content, { cls: 'offer-pic pop-pic' })}` +
        `<div class="pop-main"><span class="pop-kicker">${esc(kicker(offer, trigger, isNew))}</span>` +
        `<span class="pop-name">${esc(offer.title)}</span><span class="pop-what">${esc(Fmt.cap(shopContentLine(offer.content)))}</span>` +
        price + (offer.endsAt ? `<span class="pop-ends">${icon('clock', 12)}<span>Ends in ${ends(offer.endsAt)}</span></span>` : '') + `</div>` +
        `<div class="pop-acts"><button type="button" class="btn am pop-go" data-pop="look">See it</button><button type="button" class="pop-x" data-pop="dismiss" aria-label="Close this offer">${icon('close', 16)}</button></div>` +
        `<button type="button" class="pop-off" data-pop="off">Do not show offers</button>`;
    }
    el.addEventListener('click', e => {
      const b = e.target.closest('[data-pop]'); if (!b) return;
      const what = b.dataset.pop, id = offer.id;
      if (what === 'off') { setOff(true); close('off'); try { UI.toast('No more offer notices. Settings switches them back on.', 'info', { chip: 'Store' }); } catch (err) { /* no HUD */ } return; }
      close(what);
      if (what === 'look') { try { UI.openPanel('store'); api.point(id); } catch (err) { /* no HUD */ } }
    });
    const host = document.getElementById('hud') || document.body;
    if (scrim) host.appendChild(scrim);
    host.appendChild(el);
    if (offer.endsAt) ticker = setInterval(tick, 1000);
    if (!moment) timer = setTimeout(() => close('timeout'), RULES.showMs);
    else { try { el.querySelector('.pop-go').focus({ preventScroll: true }); } catch (e) { /* no focus */ } }
    return el;
  }
  // what the one-time offer is for, in a few words
  function why(trigger) {
    if (trigger === 'levelup') return `you reached level ${level()}`;
    if (trigger === 'region') return 'you reached a new sector';
    if (trigger === 'battle') return 'after your battle';
    if (trigger === 'return') return 'welcome back';
    if (trigger === 'rank') { let r = 0; try { r = Meta.rank.level; } catch (e) { /* no profile */ } return r ? `you reached rank ${r}` : 'you reached a new rank'; }
    return 'for how far you have come';
  }
  // The Store is open on a notice's offer: bring its card into view and light it for a moment.
  function point(id, tries = 0) {
    const card = id === 'am-tiles' ? document.querySelector('#panel .am-tiles') : [...document.querySelectorAll('#panel [data-offer]')].find(b => b.dataset.offer === id);
    if (!card) { if (tries < 20) setTimeout(() => point(id, tries + 1), 150); return; }
    const box = card.closest('.offer') || card;
    try { box.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) { box.scrollIntoView(); }
    box.classList.add('lit'); setTimeout(() => box.classList.remove('lit'), 2600);
  }
  // A natural moment has come (a level-up, a new age, a new rank, a new region, or a while into a visit). Answers {shown, why, offer}.
  // A one-time offer the store has ready comes first: the store starts its 24 hours as its card shows. A new rank, a new
  // region and the visit itself raise only a one-time offer; a level-up and a new age may name another offer when none is ready.
  async function consider(trigger) {
    let why = refuse(trigger);
    if (why === 'first-session' && trigger === 'account') { const s = state(); s.accountDue = true; write(s); }   // FEEL-1215: named in a later visit instead
    if (why) return { shown: false, why };
    let r; try { r = await Store.offers({ force: true }); } catch (e) { r = null; }
    if (!r || !r.ok) return { shown: false, why: 'store-silent' };
    why = refuse(trigger); if (why) return { shown: false, why };   // something opened while the store answered
    const ready = (r.ready || []).filter(o => o.kind === 'timed');
    if (ready.length && typeof Store.startOffer === 'function' && trigger !== 'short' && trigger !== 'account') {   // a one-time offer's clock starts at a moment of progress, not when the player is short or has just signed up
      let st; try { st = await Store.startOffer(ready[0].id); } catch (e) { st = null; }
      if (st && st.ok && st.offer) {
        why = refuse(trigger); if (why) return { shown: false, why, started: st.offer.id };   // something opened meanwhile: it runs, and the Store lists it
        show(st.offer, true, trigger);
        return { shown: true, offer: st.offer.id, isNew: true, timed: true, endsAt: st.offer.endsAt };
      }
    }
    if (trigger === 'region' || trigger === 'rank' || trigger === 'session') return { shown: false, why: 'nothing-to-show' };
    const p = pick(r.offers || [], trigger); if (!p || !p.offer) return { shown: false, why: 'nothing-to-show' };
    show(p.offer, p.isNew, trigger);
    return { shown: true, offer: p.offer.id, isNew: p.isNew };
  }
  // a moment that came while something was open (a battle's result sheet, a panel) waits for the town to be clear again
  // A moment refused because the unlock ladder just showed something new comes back once, when the quiet time is over.
  const QUIET_MS = 10 * 60e3;
  const quietLeft = () => { try { const t = typeof Ladder !== 'undefined' && Ladder && typeof Ladder.since === 'function' ? Ladder.since() : Infinity; return Math.max(0, QUIET_MS - t); } catch (e) { return 0; } };
  const later = (trigger, n = 0, wait) => setTimeout(() => {
    consider(trigger).then(res => {
      if (!res || res.shown) return;
      if (BUSY.has(res.why) && n < RULES.retries) later(trigger, n + 1);
      else if (res.why === 'something-new' && n < RULES.retries) later(trigger, RULES.retries, quietLeft() + 2000);   // once
    }, () => { /* the store's own trouble */ });
  }, wait != null ? wait : n ? RULES.retryMs : RULES.delayMs);
  // The player tapped something they cannot pay for in the premium currency: the toast that says so offers the Store, and
  // (once a visit) the notice names an offer that brings some. Answers what consider answers.
  function short() { return consider('short'); }
  // OFFERS.md 7: the running specials (a one-time offer's clock, this week's specials), counted on the Store button
  async function watch() {
    if (!storeOpen()) { live = []; return; }
    let r; try { r = await Store.offers(); } catch (e) { r = null; }
    live = r && r.ok ? (r.offers || []).filter(o => o.endsAt && (o.kind === 'timed' || o.kind === 'weekly') && o.endsAt > Date.now()) : [];
    try { if (typeof UI !== 'undefined' && UI.started && typeof UI.refreshBadges === 'function') UI.refreshBadges(); } catch (e) { /* no HUD */ }
  }
  // a one-time offer that became due while the game was closed: looked for a few times in a visit, when nothing is open
  let tries = 0;
  function visit() {
    if (tries++ >= RULES.sessionTries) return;
    // back after a day or more: this visit's notice may name any offer, this week's specials first (OFFERS.md 7)
    const due = !!state().accountDue;   // FEEL-1215: the first session held back the new account's offer
    consider(due ? 'account' : api._away >= RULES.awayMs ? 'return' : 'session').then(res => {
      if (due && (res.shown || res.why === 'nothing-to-show')) { const s = state(); delete s.accountDue; write(s); }
      if (res.shown || ['no-store', 'switched-off', 'one-a-day', 'quiet-week', 'nothing-to-show', 'store-silent', 'first-session', 'welcome-back'].includes(res.why)) return;
      setTimeout(visit, RULES.sessionEveryMs);
    }, () => { /* the store's own trouble */ });
  }
  function setOff(v) { const s = state(); s.off = !!v; write(s); if (v && el) close('off'); }
  // FEEL-1215: the welcome-back screen asks for a visit without notices (a notice already up goes)
  function hush() { hushed = true; if (el && currentTrigger !== 'short') close('replace'); }
  const api = { RULES, _minPlayMs: RULES.minPlayMs, consider, close, point, setOff, short, watch, hush, firstSession, afterAccount: () => later('account'), away: () => api._away, _away: AWAY, isOff: () => !!state().off, available: storeOpen, current: () => current,
    // the specials with a real end running now (the Store button's count)
    running: () => live.filter(o => o.endsAt > Date.now()),
    reset() { clearTimeout(timer); clearInterval(ticker); ticker = 0; if (el) { el.remove(); el = null; } if (scrim) { scrim.remove(); scrim = null; } if (onKey) { document.removeEventListener('keydown', onKey, true); onKey = null; } mem = null; tries = 0; shownThisVisit = 0; shortThisVisit = false; hushed = false; try { localStorage.removeItem(KEY); } catch (e) { /* no storage */ } } };
  try {
    if (typeof Sim !== 'undefined' && Sim && typeof Sim.on === 'function') {
      Sim.on('levelup', () => later('levelup'));
      Sim.on('kit-era', () => later('age'));
      Sim.on('rank', () => later('rank'));
      Sim.on('sector', e => { if (e && (e.state === 'unlocked' || e.state === 'switched')) later('region'); });   // the region the game reports is the one it is in
      // OFFERS.md 7: a battle won or lost (not one called off or still on its way); a save's first sign-in is told by the
      // HUD when it pays the account's thank-you (OfferPop.afterAccount)
      // FEEL-1215: only a won battle brings a notice; a lost one (no stars) starts a quiet half hour
      Sim.on('battle', e => {
        if (!e || e.kind !== 'result' || e.cancelled || e.refused) return;
        if (Number(e.stars) === 0) { const s = state(); s.lossAt = Date.now(); write(s); if (el && currentTrigger !== 'short') close('replace'); return; }
        if (!e.waiting && Number(e.stars) > 0) later('battle');
      });
      setTimeout(visit, RULES.minPlayMs + 10e3);
      setTimeout(() => { watch(); setInterval(watch, RULES.watchMs); }, 20e3);
      Sim.on('change', () => { if (el && busy()) close('replace'); });   // a panel or a sheet opened over it: it steps aside and counts as nothing
    }
  } catch (e) { /* a preview page without the game */ }
  return api;
})();

// the Store panel draws a plain icon until a pile's picture is made, then once more with the pictures
OfferArt.onReady(() => { try { if (typeof UI !== 'undefined' && UI.panel === 'store' && UI._inst) UI._inst.update(); } catch (e) { /* no HUD */ } });
