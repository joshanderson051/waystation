// ============================================================
// BUILD THE AGES — ui/collection.js: the Collection panel (theme packs, packs.js)
// Every pack as a card: the ones this player owns first, then the ones still to collect, each saying how it is come
// by. Choosing a card tries it on the town at once (Packs.preview: nothing is saved); the bar under the head then
// offers what can be done with it: Apply to all, Apply to this building (the building selected in the world), buy it
// for gold (a pack of 220 and up asks for a second tap, Packs.ask), or how to earn it. Leaving the panel takes a look that was only being tried off again.
// Adds itself to the rail before the Store. Loaded after ui/panels.js; a build without packs does not carry this file.
// ============================================================
'use strict';

(() => {
  if (typeof Packs === 'undefined' || !Packs.on() || typeof Panels === 'undefined' || typeof PANEL_DEFS === 'undefined') return;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const RARITY = { common: 'Common', rare: 'Rare', epic: 'Epic', legendary: 'Legendary' };
  const ORDER = { legendary: 0, epic: 1, rare: 2, common: 3 };
  const at = PANEL_DEFS.findIndex(p => p.id === 'store');
  // locked: the unlock ladder (ladder.js, LADDER.md) shows the Collection on its own step; until then no button and no More row
  PANEL_DEFS.splice(at < 0 ? PANEL_DEFS.length : at, 0, { id: 'collection', label: 'Collection', icon: 'rep', key: '', hue: 'rose', locked: () => typeof Ladder !== 'undefined' && !!Ladder && Ladder.on && !Ladder.ok('collection') });
  // A page that loads this file after the HUD is built (Port Solace loads the packs once its title is up, main.js
  // loadPacks): the rail and the More sheet take the panel now, the open panel keeps its mark. Before the HUD, nothing to do.
  if (typeof UI !== 'undefined' && UI && UI.ctx && typeof UI.buildRail === 'function') {
    try {
      if (typeof MORE_PANELS !== 'undefined' && !MORE_PANELS.includes('collection')) MORE_PANELS.push('collection');
      UI.buildRail();
      for (const b of document.querySelectorAll('.rail-btn[data-panel]')) { const on = b.dataset.panel === UI.panel; b.classList.toggle('active', on); b.setAttribute('aria-pressed', String(on)); }
      if (typeof UI.refreshBadges === 'function') UI.refreshBadges();
    } catch (e) { /* the panel is still there from a module's "Change its look" */ }
  }

  const picture = p => (p.art && p.art.card ? `<img class="pk-pic" src="${esc(PACK_ART_BASE + p.art.card)}" alt="" loading="lazy" decoding="async">` : '');
  // without a card picture: the pack's own colours as a roof over a wall
  const swatch = p => `<span class="pk-sw" style="--roof:${esc(p.roof)};--trim:${esc(p.trim)}" aria-hidden="true"><i class="pk-roof"></i><i class="pk-wall"></i><i class="pk-door"></i></span>`;
  function card(p, chosen) {
    const state = p.worn ? '<span class="chip good" data-shape="up">On your station</span>' : p.owned ? '<span class="chip ink">Yours</span>'
      : p.source === 'store' ? `<span class="chip am">${icon('am', 12)}${Fmt.n(p.gold)}</span>` : p.source === 'event' && Packs.eventOpen(p.id) ? '<span class="chip good">Free now</span>' : `<span class="chip ivory">${p.source === 'event' ? 'Event' : 'Reward'}</span>`;
    return `<button type="button" class="pk-card r-${esc(p.rarity)}${p.owned ? ' owned' : ' locked'}${chosen ? ' chosen' : ''}" data-pack="${esc(p.id)}" aria-pressed="${chosen}" aria-label="${esc(p.name)}, ${RARITY[p.rarity]}${p.owned ? ', yours' : ''}">` +
      `${picture(p) || swatch(p)}<span class="pk-main"><span class="pk-name">${esc(p.name)}</span><span class="pk-rar">${RARITY[p.rarity]}${p.art && p.art.standin ? ' · stand-in pictures' : ''}</span></span>${state}</button>`;
  }

  // the buy button's words, in the bar and on the phone's strip; asked = its first tap was made and the second one buys
  const buyWords = (p, slim) => (Packs.asking(p.id)
    ? `<span class="pk-ask">${slim ? 'Tap again<br>to buy' : 'Tap again to buy for'} ${icon('am', 14)} ${Fmt.n(p.gold)}</span>`
    : `${icon('am', 14)}<span>${slim ? `Buy ${Fmt.n(p.gold)}` : `Buy for ${Fmt.n(p.gold)} AM`}</span>`);
  const buyLabel = p => `${Packs.asking(p.id) ? 'Tap again to buy' : 'Buy'} for ${Fmt.n(p.gold)} AM`;

  Panels.collection = (host, ctx) => {
    const F = frame(host, { id: 'collection', title: 'Collection', sub: '' }, ctx);
    // On a phone the sheet would cover the town it is dressing. While a pack is tried on, the sheet drops to a slim
    // strip (the bottom sheet's own peek, hud.js setPeek) that carries the pack's name, what can be done with it, and
    // Back, which lifts the sheet again.
    const strip = document.createElement('div'); strip.className = 'pk-strip'; strip.hidden = true;
    host.querySelector('.panel-head-main').appendChild(strip);
    // the same words for a screen reader when the button starts to ask (outside the list, which is drawn anew)
    const heard = document.createElement('span'); heard.className = 'pk-say'; heard.setAttribute('role', 'status');
    host.querySelector('.panel-head-main').appendChild(heard);
    const phone = () => !!(ctx.ui && ctx.ui.phone);
    function showStrip(p) {
      if (!p || !phone()) { hideStrip(); return; }
      const act = p.owned ? (p.worn ? '' : '<button type="button" class="btn primary" data-pk="all">Apply</button>')
        : p.source === 'store' ? (ctx.meta.am() >= p.gold ? `<button type="button" class="btn am${Packs.asking(p.id) ? ' asking' : ''}" data-pk="buy" aria-label="${buyLabel(p)}">${buyWords(p, true)}</button>`
          // short of it: the way to the Store, where the shop is open (never inside a store app: hud.js data-store="off")
          : document.body.getAttribute('data-store') !== 'off' ? `<button type="button" class="btn am" data-pk="store" aria-label="Get more in the Store">${icon('am', 14)}<span>Store</span></button>` : '')
        : p.source === 'event' && Packs.eventOpen(p.id) ? '<button type="button" class="btn primary" data-pk="claim">Claim</button>' : '';
      // the name and one short word under it (the strip itself says it is being tried on), each cut with an ellipsis if need be
      strip.innerHTML = `<span class="pk-strip-name"><b>${esc(p.name)}</b><small>${p.owned ? (p.worn ? 'Worn now' : 'Yours') : RARITY[p.rarity]}</small></span>${act}<button type="button" class="btn" data-pk="back">Back</button>`;
      strip.hidden = false; host.classList.add('pk-trying'); document.body.setAttribute('data-pk-try', '');
      ctx.ui.setPeek(true);
    }
    function hideStrip() {
      if (strip.hidden) return;
      strip.hidden = true; host.classList.remove('pk-trying'); document.body.removeAttribute('data-pk-try');
      if (ctx.ui && ctx.ui.setPeek) ctx.ui.setPeek(false);
    }
    let chosen = Packs.town() || null, busy = false, sig = '', askT = 0;
    // the buy buttons say what a tap does now; changed where they stand, so a keyboard's focus stays on them
    function paintBuy() {
      const p = chosen ? Packs.byId(chosen) : null; if (!p) return;
      for (const b of host.querySelectorAll('[data-pk="buy"]')) { b.classList.toggle('asking', Packs.asking(p.id)); b.setAttribute('aria-label', buyLabel(p)); b.innerHTML = buyWords(p, strip.contains(b)); }
      heard.textContent = Packs.asking(p.id) ? buyLabel(p) : '';
    }
    const unask = () => { clearTimeout(askT); Packs.unask(); heard.textContent = ''; };
    const selected = () => { const s = ctx.ui && typeof Engine !== 'undefined' ? Engine.selected : null; return s && Sim.cellMeta(s.r, s.c) ? s : null; };
    const selName = s => { const m = Sim.state.grid[s.r][s.c]; return (m && MODULES[m.id] && MODULES[m.id].name) || 'module'; };
    function bar(p) {
      if (!p) return `<div class="pk-bar"><p class="body">Choose a pack to try it on your station. Nothing changes until you apply it.</p></div>`;
      const sel = selected();
      let h = `<div class="pk-bar r-${esc(p.rarity)}"><div class="pk-bar-head"><span class="pk-bar-name">${esc(p.name)}</span><span class="chip ${p.rarity === 'common' ? 'ink' : p.rarity === 'rare' ? 'ice' : p.rarity === 'epic' ? 'rose' : 'am'}">${RARITY[p.rarity]}</span></div><p class="body">${esc(p.blurb)}</p>`;
      if (p.owned) {
        h += `<div class="actions pk-acts"><button type="button" class="btn primary" data-pk="all"${p.worn ? ' disabled data-why="Everything here wears this already"' : ''}>${p.worn ? 'On your whole station' : 'Apply to all'}</button>` +
          `<button type="button" class="btn" data-pk="one"${sel ? '' : ' disabled data-why="Close this panel, tap what you want to change on the map, then open the Collection again"'}>${sel ? `Apply to this ${esc(selName(sel))}` : 'Apply to this module'}</button></div>`;
        if (!sel) h += `<p class="fine">To dress one module, close this panel, select the module and open the Collection again.</p>`;
      } else if (p.source === 'store') {
        const have = ctx.meta.am(), short = have < p.gold;
        // Inside a store app the shop is shut (hud.js sets body[data-store="off"]), so there is no way to it from here;
        // and where no account can be had (the App Store app, account.js) nothing is said of one.
        const shop = document.body.getAttribute('data-store') !== 'off', canSign = typeof Account !== 'undefined' && Account && Account.available && !(typeof Store !== 'undefined' && Store && Store.shell === 'ios' && Store.mode !== 'native');   // an App Store app that sells nothing holds back keepsakes (gifts.js)
        h += `<div class="actions pk-acts"><button type="button" class="btn am${Packs.asking(p.id) ? ' asking' : ''}" data-pk="buy" aria-label="${buyLabel(p)}"${short || busy ? ` disabled data-why="${busy ? 'One moment' : `You need ${Fmt.n(p.gold - have)} more AM for this pack`}"` : ''}>${buyWords(p, false)}</button>` +
          (short && shop ? `<button type="button" class="btn" data-pk="store">Get Antimatter</button>` : '') + `</div>`;
        h += `<p class="fine">${short ? `You hold ${Fmt.n(have)} AM. ` : ''}Yours for good.${canSign ? ' Signed in, it reaches every game on your account.' : ''}</p>`;
      } else if (p.source === 'event' && Packs.eventOpen(p.id)) {
        h += `<div class="actions pk-acts"><button type="button" class="btn primary" data-pk="claim"${busy ? ' disabled data-why="One moment"' : ''}>Claim it free</button></div><p class="fine">${esc(p.how)}. Yours for good once claimed.</p>`;
      } else {
        h += `<p class="status">${icon('lock', 12)} ${esc(p.how || 'Not sold')}</p><p class="fine">${p.source === 'event' ? 'Given during the event. It cannot be bought.' : 'Earned by play. It cannot be bought.'}</p>`;
      }
      return h + `</div>`;
    }
    function render() {
      const list = Packs.collection().sort((a, b) => (ORDER[a.rarity] - ORDER[b.rarity]) || a.name.localeCompare(b.name));
      const mine = list.filter(p => p.owned), rest = list.filter(p => !p.owned), town = Packs.town(), cur = list.find(p => p.id === chosen) || null;
      F.setSub(`${mine.length} of ${list.length} packs ${MID} ${town ? `wearing ${esc(Packs.byId(town).name)}` : 'no pack on'}`);
      let h = bar(cur);
      if (town || Packs.trying) h += `<div class="actions pk-off"><button type="button" class="btn ghost" data-pk="off">${town ? 'Take the pack off the station' : 'Stop trying it on'}</button></div>`;
      if (mine.length) h += shelf('Yours', String(mine.length), { hue: 'var(--rose)' }) + `<div class="pk-grid">${mine.map(p => card(p, p.id === chosen)).join('')}</div>`;
      h += shelf('To collect', String(rest.length), { hue: 'var(--am)' }) + `<div class="pk-grid">${rest.map(p => card(p, p.id === chosen)).join('')}</div>`;
      const top = F.body.scrollTop;
      F.body.innerHTML = h; F.body.scrollTop = top;
    }
    const state = () => { const s = selected(); return [chosen, Packs.town(), Packs.collection().filter(p => p.owned).length, ctx.meta.am(), s ? s.r + ',' + s.c : '', busy, Packs.trying ? Packs.trying.id : ''].join('|'); };
    const say = (msg, cls) => ctx.ui.toast(msg, cls || 'good', { chip: 'Collection', icon: 'rep' });
    const onClick = async e => {
      const c = e.target.closest('[data-pack]');
      if (c) {
        unask(); chosen = c.dataset.pack; Packs.preview(chosen); sig = state(); render(); showStrip(Packs.collection().find(x => x.id === chosen));
        // the bar with the chosen pack's name and its buttons is at the top of the list: a card chosen further down
        // brings it back into sight (on a phone the strip carries them while the sheet is down)
        if (strip.hidden && F.body.scrollTop > 0) {
          const smooth = !(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
          try { F.body.scrollTo({ top: 0, behavior: smooth ? 'smooth' : 'auto' }); } catch (err) { F.body.scrollTop = 0; }
        }
        return;
      }
      const b = e.target.closest('[data-pk]'); if (!b || b.disabled) return;
      e.stopPropagation();
      const act = b.dataset.pk, p = Packs.byId(chosen);
      if (act !== 'buy') { unask(); paintBuy(); }
      if (act === 'back') { hideStrip(); F.body.scrollTop = 0; return; }
      if (act === 'off') { if (Packs.town()) Packs.applyTown(''); Packs.preview(null); chosen = null; say('The station looks as it did'); }
      else if (act === 'store') { ctx.ui.openPanel('store'); return; }
      else if (!p) return;
      else if (act === 'all') { const r = Packs.applyTown(p.id); say(r.ok ? `${p.name} is on your whole station` : r.why, r.ok ? 'good' : 'warn'); }
      else if (act === 'one') { const s = selected(); if (!s) return; const r = Packs.applyCell(s.r, s.c, p.id); say(r.ok ? `${p.name} is on this ${selName(s)}` : r.why, r.ok ? 'good' : 'warn'); }
      else if (act === 'claim') {
        busy = true; render();
        const r = await Packs.claimEvent(p.id);
        busy = false;
        if (r.ok) { say(`${p.name} is yours`, 'gold'); Packs.preview(p.id); } else say(r.why || 'That did not go through', 'warn');
      }
      else if (act === 'buy') {
        if (busy) return;
        if (!Packs.ask(p.id)) { clearTimeout(askT); askT = setTimeout(paintBuy, Packs.ASK.ms + 50); paintBuy(); Packs.shown(); requestAnimationFrame(() => Packs.shown()); return; }
        clearTimeout(askT); heard.textContent = '';
        busy = true; render();
        const r = await Packs.buy(p.id);
        busy = false;
        if (r.ok) { say(`${p.name} is yours`, 'gold'); Packs.preview(p.id); } else { say(r.why || 'That did not go through', 'warn'); if (typeof Sound !== 'undefined' && Sound.error) Sound.error(); }
      }
      sig = state(); render();
      if (!strip.hidden) showStrip(Packs.collection().find(x => x.id === chosen));
    };
    F.body.addEventListener('click', onClick); strip.addEventListener('click', onClick);
    // Enter held down clicks again and again: only a new press may be the second tap
    const onKey = e => { if (e.repeat && e.target.closest('[data-pk="buy"]')) e.preventDefault(); };
    F.body.addEventListener('keydown', onKey); strip.addEventListener('keydown', onKey);
    render(); sig = state();
    if (chosen) Packs.preview(null);
    return {
      update() { const s = state(); if (s !== sig) { sig = s; render(); } },
      destroy() { unask(); hideStrip(); Packs.preview(null); },
    };
  };

  // a pack won in play: said once, with the way to the Collection (quietly, the pack still given, in the first 1221 session
  // of a save that meets the Resort then: Meta.newsTurn('packs'), 1221 review)
  if (typeof Sim !== 'undefined' && Sim && typeof Sim.on === 'function') {
    Sim.on('pack-won', d => { try { if (typeof Meta !== 'undefined' && Meta && typeof Meta.newsTurn === 'function' && !Meta.newsTurn('packs')) return; if (typeof UI !== 'undefined' && UI.toast) UI.toast(`New pack: ${d.name}`, 'gold', { chip: 'Collection', icon: 'rep', ms: 9000, action: { label: 'See it', fn: () => UI.openPanel('collection') } }); } catch (e) { /* the interface is not up yet */ } });
  }
})();
