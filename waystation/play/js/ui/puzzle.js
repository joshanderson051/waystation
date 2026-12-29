// ============================================================
// BUILD THE AGES — ui/puzzle.js: the picture of the week (the landmark puzzle; rules and state in puzzle.js). A section
// of the Missions panel's Events tab (ui/liveops-panel.js asks for it), the rail badge's share (a prize waiting), a
// Next up row and a short toast when a piece comes. Nothing opens by itself and nothing here sells.
//
// The cut: two existing photographs, stacked (the region picture behind, the landmark's level 3 picture in front), and a
// 4 x 3 grid of covers over them; a piece won takes its cover away. No new art, no canvas, no extra download beyond the
// two pictures the game already ships.
//
// Strings are plain English in Port Solace's words and go through a world's lexicon at build time, like panels.js.
// Exports (global): PuzzlePanel { html(), click(e, ctx, again), badge(), nextUp(items, now), summary() }
// ============================================================
'use strict';

const PuzzlePanel = (() => {
  const on = () => typeof Puzzle !== 'undefined' && !!Puzzle && Puzzle.on === true;
  if (!on()) return { html() { return ''; }, click() { return false; }, badge() { return 0; }, nextUp() { }, summary() { return null; } };
  const MIDDOT = typeof GLYPH !== 'undefined' ? GLYPH.mid : '·';
  const bw = (k, d) => (typeof Battle !== 'undefined' && Battle && Battle.on && typeof Battle.word === 'function' ? Battle.word(k, d) : d);
  const LABEL = {
    collect: 'Collect income or a colony tribute',
    voyage: 'Bring home an expedition, or found or supply a colony',
    battle: () => `Win a ${bw('battle', 'Battle').toLowerCase()}`,
    mission: 'Claim a mission or the daily reward',
  };
  const label = k => (typeof LABEL[k] === 'function' ? LABEL[k]() : LABEL[k]);

  function style() {
    if (document.getElementById('pz-style')) return;
    const el = document.createElement('style'); el.id = 'pz-style';
    el.textContent = [
      '.pz-box{position:relative;width:100%;max-width:440px;margin:6px auto 10px;aspect-ratio:4/3;border-radius:10px;overflow:hidden;background:#0b0d12;box-shadow:0 0 0 1px rgba(255,255,255,.12),0 6px 18px rgba(0,0,0,.4)}',
      '.pz-box img{position:absolute;display:block;pointer-events:none;user-select:none}',
      '.pz-bg{inset:0;width:100%;height:100%;object-fit:cover}',
      '.pz-fg{left:12%;right:12%;bottom:2%;width:76%;height:88%;object-fit:contain;object-position:50% 100%;filter:drop-shadow(0 8px 10px rgba(0,0,0,.45))}',
      '.pz-grid{position:absolute;inset:0;display:grid;grid-template-columns:repeat(4,1fr);grid-template-rows:repeat(3,1fr)}',
      '.pz-cell{position:relative;display:grid;place-items:center;font:600 13px/1 var(--font-cond,inherit);color:rgba(255,255,255,.7);background:linear-gradient(135deg,#232733,#14171e);box-shadow:inset 0 0 0 1px rgba(255,255,255,.09),inset 0 -2px 0 rgba(0,0,0,.35);transition:opacity .5s ease,transform .5s ease}',
      '.pz-cell.open{opacity:0;transform:scale(.92)}',
      '.pz-cell.new{animation:pz-pop .9s ease}',
      '@keyframes pz-pop{0%{opacity:1;transform:scale(1)}40%{opacity:1;transform:scale(1.06);box-shadow:inset 0 0 0 2px var(--amber)}100%{opacity:0;transform:scale(.92)}}',
      '.pz-box.done .pz-grid{display:none}',
      '.pz-cap{position:absolute;left:0;right:0;bottom:0;padding:16px 10px 6px;font:600 13px/1.25 var(--font-cond,inherit);color:#fff;background:linear-gradient(transparent,rgba(0,0,0,.72));text-shadow:0 1px 2px #000}',
      '.pz-src{display:flex;align-items:center;gap:8px;min-height:44px;width:100%;padding:4px 8px;margin:2px 0;font:inherit;font-size:13px;line-height:1.3;text-align:left;color:inherit;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.1);border-radius:8px;cursor:pointer}',
      '.pz-src:active{background:rgba(255,255,255,.1)}','.pz-cell{cursor:pointer}',
      '.pz-src .ic{flex:0 0 auto}',
      '.pz-src.given{opacity:.62}',
      '.pz-src .pz-st{margin-left:auto;font-size:12px;opacity:.85;white-space:nowrap}',
      '@media (prefers-reduced-motion: reduce){.pz-cell{transition:none}.pz-cell.new{animation:none}}',
    ].join('\n');
    document.head.appendChild(el);
  }
  const url = (group, id, size) => { try { return typeof Art !== 'undefined' && Art && typeof Art.url === 'function' ? Art.url(group, id, size) || '' : ''; } catch (e) { return ''; } };
  let seen = -1;                                         // the pieces open when last drawn: a new one plays its uncover

  function html() {
    if (!on() || !Puzzle.unlocked()) return '';
    style();
    const v = Puzzle.view(); if (!v) return '';
    const fresh = new Set(seen >= 0 && v.got > seen ? v.opened.slice(seen) : []);   // opened since the last drawing: they play their uncover
    const fg = url('modules', v.pic.lvl === 3 ? `${v.pic.mod}@3` : v.pic.mod, 512), bg = url('sectors', v.pic.region, 512);
    const title = `${esc(v.pic.name)}${v.pic.place ? ` ${MIDDOT} ${esc(v.pic.place)}` : ''}`;
    let h = shelf('Picture of the week', `ends in ${countdown(v.endsAt)}`, { first: true, hue: 'var(--amber)', attrs: ' data-pz' });
    h += `<div class="lo-head" style="--hue:var(--amber)"><span class="lo-ic">${icon('award', 24)}</span><div><div class="lo-t">${v.got} of ${v.total} pieces</div>` +
      `<div class="lo-s">Pieces come from ordinary play: up to ${v.today.cap} a day, one for each kind below. Finish the picture for <b>${Fmt.n(v.prize.credits)} credits</b> and <b>${v.prize.am} AM</b>.</div></div></div>`;
    const done = v.got >= v.total;
    h += `<div class="pz-box${done ? ' done' : ''}" role="img" aria-label="${esc(v.pic.name)}: ${v.got} of ${v.total} pieces uncovered">` +
      (bg ? `<img class="pz-bg" alt="" src="${esc(bg)}" decoding="async">` : '') + (fg ? `<img class="pz-fg" alt="" src="${esc(fg)}" decoding="async">` : '') +
      `<div class="pz-grid">${v.pieces.map(p => `<i class="pz-cell${p.open ? ' open' : ''}${fresh.has(p.i) ? ' new' : ''}" data-pz-i="${p.i}">${p.open ? '' : p.i + 1}</i>`).join('')}</div>` +
      (done ? `<div class="pz-cap">${title}</div>` : '') + `</div>`;
    if (!done) {
      h += `<p class="lo-fine">Today: ${v.today.n} of ${v.today.cap} pieces${v.waiting ? ` ${MIDDOT} the next piece comes after a few more minutes of play` : ''}.</p>`;
      for (const s of v.sources) h += `<button type="button" class="pz-src${s.given ? ' given' : ''}" data-pz-go="${s.id}">${icon(s.given ? 'check' : s.id === 'battle' ? 'award' : s.id === 'voyage' ? 'expeditions' : s.id === 'mission' ? 'missions' : 'collect', 14)}<span>${esc(label(s.id))}</span><span class="pz-st">${s.given ? 'piece won today' : v.today.n >= v.today.cap ? 'tomorrow' : 'Go'}</span></button>`;
    }
    const pr = v.prize;
    h += `<div class="lo-row${pr.ready ? ' ready' : pr.claimed ? ' done' : ''}" data-pz-prize><span class="lo-n">Whole picture</span><span class="lo-r">${Overlays.rewardChips({ credits: pr.credits, am: pr.am }, 'sm')}</span>` +
      (pr.claimed ? icon('check', 16) : pr.ready ? `<button type="button" class="btn big primary" data-pz-claim>${icon('collect', 16)}<span>Claim</span></button>` : `<span class="lo-lock num">${v.got} / ${v.total}</span>`) + `</div>`;
    h += `<p class="lo-fine">A new picture every Monday (UTC). An unfinished picture goes with its week; a finished one whose prize was not claimed is paid when the week ends.</p>`;
    seen = v.got;
    return h;
  }

  function click(e, ctx, again) {
    // release 1231: everything on this screen that looks like a button answers a tap (a tester took the pieces, the prize and the
    // four ways to win a piece for buttons that did nothing)
    const src = e.target.closest('[data-pz-go]');
    if (src) { const k = src.dataset.pzGo; if (ctx.sound && typeof ctx.sound.click === 'function') ctx.sound.click();
      if (k === 'battle') ctx.ui.openPanel('battle'); else if (k === 'voyage') ctx.ui.openPanel('expeditions'); else if (k === 'mission') { if (ctx.ui._inst && ctx.ui._inst.setTab) ctx.ui._inst.setTab('missions'); else ctx.ui.openPanel('missions'); }
      else { ctx.ui.closePanel(); ctx.ui.toast('Collect income from your buildings to win this piece', 'info', { icon: 'collect', chip: 'Events', ms: 3600 }); }
      return true; }
    if (e.target.closest('.pz-cell, .pz-box')) { const v = Puzzle.view(); if (v && v.got < v.total) ctx.ui.toast(v.today.n >= v.today.cap ? 'Today\u2019s pieces are all won. More tomorrow.' : 'Pieces are won by playing: pick one of the ways below', 'info', { icon: 'award', chip: 'Events', ms: 3600 }); return true; }
    if (!e.target.closest('button') && e.target.closest('[data-pz-prize]') && e.target.closest('[data-pz-prize]').querySelector('.lo-lock')) { const v = Puzzle.view(); if (v) ctx.ui.toast(`The prize is paid when all ${v.total} pieces are found: ${v.got} so far`, 'info', { icon: 'award', chip: 'Events', ms: 3600 }); return true; }
    const b = e.target.closest('button'); if (!b || !b.hasAttribute('data-pz-claim')) return false;
    const got = Puzzle.claim();
    if (!got) { ctx.ui.toast('Nothing to claim there yet', 'warn'); return true; }
    try { Overlays.fly(b, ctx.ui.anchor('credits'), { n: 8, icon: 'credits', onHit: () => ctx.ui.anchorHit('credits') }); Overlays.fly(b, ctx.ui.anchor('am'), { n: 6, icon: 'am', hue: 'am', onHit: () => ctx.ui.anchorHit('am') }); } catch (x) { /* no anchors on this layout */ }
    ctx.ui.toast(`Picture of the week: ${Fmt.n(got.credits)} credits${got.am ? `, ${got.am} AM` : ''}`, 'gold', { icon: 'award', ms: 3600 });
    if (ctx.sound && typeof ctx.sound.click === 'function') ctx.sound.click();
    again();
    try { ctx.ui.refresh(); } catch (x) { /* the next tick */ }
    return true;
  }

  const badge = () => { try { return Puzzle.claimable(); } catch (e) { return 0; } };
  // the Events summary's card (UX 1219): one line of status, and whether the prize waits
  function summary() {
    if (!on() || !Puzzle.unlocked()) return null;
    const v = Puzzle.view(); if (!v) return null;
    const pr = v.prize;
    return { line: pr.ready ? 'Every piece found: the prize waits' : pr.claimed ? 'Finished this week' : `${v.got} of ${v.total} pieces ${MIDDOT} ${v.today.n} of ${v.today.cap} today`, ready: !!pr.ready };
  }
  function nextUp(items, now) {
    if (!Puzzle.unlocked()) return;
    if (badge()) items.push({ at: now, icon: 'award', label: `Picture of the week ${MIDDOT} claim`, go: 'events', hue: 'amber', ready: true });
  }

  // a piece won: one short toast (never a pop-up), with a way to look
  const ready = () => typeof UI !== 'undefined' && UI.started && !(typeof Tutorial !== 'undefined' && Tutorial && Tutorial.active);
  if (typeof Sim !== 'undefined') Sim.on('puzzle', d => {
    if (!d || !ready()) return;
    if (d.kind === 'piece') UI.toast(d.n >= d.of ? 'Picture of the week: all pieces found. Claim the prize in Events.' : `Picture of the week: piece ${d.n} of ${d.of}`, 'gold', { icon: 'award', chip: 'Events', ms: 4200, action: { label: 'Show', fn: () => { try { UI.nextUpGo('events'); if (typeof LiveOpsPanel !== 'undefined' && LiveOpsPanel.show) LiveOpsPanel.show('puzzle'); } catch (e) { /* the panel is the game's own */ } } } });
  });

  return { html, click, badge, nextUp, summary };
})();
