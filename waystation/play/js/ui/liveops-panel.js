// ============================================================
// BUILD THE AGES — ui/liveops-panel.js: the calendar's face (LIVEOPS-1215.md). The rules and the state are liveops.js.
// One more tab in the Missions panel, "Events": today's theme with its three tasks and its chest, this week's event with
// its five milestones, the season track with the season pass's premium lane beside it, and the medal shop. The rail's
// Missions badge counts what is waiting; Next up and the phone's menu carry one row. Nothing opens by itself: no pop-up.
// The one thing sold here is the season pass (PASS-1218.md), and only where Store.pass() says a product is for sale (a
// store app: only once its store has approved the product); otherwise the premium lane is not drawn at all.
//
// Strings are plain English in Port Solace's words and go through a world's lexicon at build time, like panels.js.
// Loads after hud.js; panels.js and hud.js call it only when it is there (`typeof LiveOpsPanel`).
//
// Exports (global): LiveOpsPanel { tabs(), render(F, ctx, sig), click(e, ctx, again), badge(), nextUp(items, now), menuRow(row), show(view) }
// ============================================================
'use strict';

const LiveOpsPanel = (() => {
  const on = () => typeof LiveOps !== 'undefined' && !!LiveOps && LiveOps.on === true;
  if (!on()) return { tabs() { return []; }, render() { }, click() { return false; }, badge() { return 0; }, nextUp() { }, menuRow() { return ''; }, show() { } };
  const MIDDOT = GLYPH.mid;
  const ladderOk = id => typeof Ladder === 'undefined' || !Ladder || !Ladder.on || Ladder.ok(id);   // the unlock ladder (ladder.js): the season track on its own step
  const S = { allSteps: false, pass: null, passAt: 0, passBusy: false, again: null, F: null, view: null, want: null, at: null, how: {}, inside: false };

  // ---------------------------------------------------------------- the look: a few rules of its own, added once (style.css untouched)
  function style() {
    if (document.getElementById('lo-style')) return;
    const el = document.createElement('style'); el.id = 'lo-style';
    el.textContent = [
      '.lo-head{display:flex;gap:12px;align-items:center;padding:12px 14px;margin:2px 0 8px;border-radius:10px;background:color-mix(in srgb,var(--hue,var(--amber)) 12%,rgba(0,0,0,.28));box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--hue,var(--amber)) 38%,transparent)}',
      '.lo-head .lo-ic{flex:0 0 44px;height:44px;display:grid;place-items:center;border-radius:50%;color:var(--hue,var(--amber));background:rgba(0,0,0,.32);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--hue,var(--amber)) 50%,transparent)}',
      '.lo-head .lo-t{font-weight:700;font-size:15px;line-height:1.25}',
      '.lo-head .lo-s{font-size:12px;line-height:1.4;opacity:.86;margin-top:2px}',
      '.lo-head .lo-s b{color:var(--hue,var(--amber))}',
      '.lo-track{position:relative;height:10px;margin:14px 6px 22px;border-radius:5px;background:rgba(255,255,255,.08);box-shadow:inset 0 0 0 1px rgba(255,255,255,.08)}',
      '.lo-track>i{position:absolute;left:0;top:0;bottom:0;width:var(--p);border-radius:5px;background:linear-gradient(90deg,color-mix(in srgb,var(--hue,var(--amber)) 70%,#000),var(--hue,var(--amber)))}',
      '.lo-track>b{position:absolute;top:50%;width:14px;height:14px;margin:-7px 0 0 -7px;border-radius:50%;background:#1b1d22;box-shadow:0 0 0 2px rgba(255,255,255,.25)}',
      '.lo-track>b.on{background:var(--hue,var(--amber));box-shadow:0 0 0 2px rgba(0,0,0,.55),0 0 8px var(--hue,var(--amber))}',
      '.lo-track>b>span{position:absolute;top:16px;left:50%;transform:translateX(-50%);font-size:12px;white-space:nowrap;opacity:.8}',
      '.lo-row{display:flex;align-items:center;gap:10px;min-height:48px;padding:6px 10px;margin:4px 0;border-radius:8px;background:rgba(0,0,0,.22);box-shadow:inset 0 0 0 1px rgba(255,255,255,.06)}',
      '.lo-row.ready{box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--amber) 70%,transparent);background:color-mix(in srgb,var(--amber) 10%,rgba(0,0,0,.22))}',
      '.lo-row.done{opacity:.62}',
      '.lo-row .lo-n{flex:0 0 auto;min-width:44px;font-size:12px;opacity:.8}',
      '.lo-row .lo-r{flex:1 1 auto;display:flex;flex-wrap:wrap;gap:4px;min-width:0}',
      '.lo-row .btn{flex:0 0 auto;min-height:44px}',
      '.lo-row .lo-lock{flex:0 0 auto;opacity:.5;font-size:12px}',
      '.lo-fine{font-size:12px;line-height:1.45;opacity:.78;margin:8px 2px 4px}',
      '.lo-more{display:block;width:100%;min-height:44px;margin:4px 0}',
      '.lo-all{display:flex;justify-content:flex-end;margin:6px 0 2px}',
      '.lo-prem{display:flex;flex-wrap:wrap;align-items:center;gap:4px;flex-basis:100%;margin-top:2px}',
      '.lo-tag{display:inline-flex;align-items:center;min-height:20px;padding:1px 7px;border-radius:9px;font-size:12px;font-weight:700;color:#1b1d22;background:var(--gold,#FFC46A)}',
      '.lo-tag.off{background:rgba(255,255,255,.16);color:inherit;font-weight:400}',
      '.lo-buy{display:flex;flex-direction:column;gap:6px;margin:6px 0 4px}',
      '.lo-buy .btn{min-height:44px;width:100%;justify-content:center}',
      '.lo-shop .lo-n{flex:1 1 auto;min-width:0;font-size:13px;opacity:1;line-height:1.3}',
      '.lo-shop .lo-n small{display:block;font-size:12px;opacity:.75}',
      '.lo-pts{display:inline-flex;align-items:center;gap:4px;padding:2px 7px;border-radius:9px;font-size:12px;background:rgba(255,255,255,.07);box-shadow:inset 0 0 0 1px rgba(255,255,255,.12)}',
      '.lo-race{display:grid;grid-template-columns:28px minmax(0,1fr) auto;align-items:center;gap:4px 8px;min-height:44px;padding:6px 10px;margin:4px 0;border-radius:8px;background:rgba(0,0,0,.22);box-shadow:inset 0 0 0 1px rgba(255,255,255,.06)}',
      '.lo-race.you{box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--amber) 70%,transparent);background:color-mix(in srgb,var(--amber) 10%,rgba(0,0,0,.22))}',
      '.lo-race .lo-pl{font-weight:700;font-size:13px;text-align:center}',
      '.lo-race .lo-nm{display:flex;flex-wrap:wrap;align-items:center;gap:4px 6px;min-width:0;font-size:13px;line-height:1.3}',
      '.lo-race .lo-nm b{overflow-wrap:anywhere}',
      '.lo-race .lo-cpu{font-size:12px;padding:1px 6px;border-radius:8px;background:rgba(255,255,255,.08);box-shadow:inset 0 0 0 1px rgba(255,255,255,.14);white-space:nowrap}',
      '.lo-race .lo-v{font-size:12px;white-space:nowrap}',
      '.lo-race .lo-bar{grid-column:2/4;height:6px;border-radius:3px;background:rgba(255,255,255,.08);overflow:hidden}',
      '.lo-race .lo-bar>i{display:block;height:100%;width:var(--p);background:var(--hue,var(--amber))}',
      '.lo-go{display:flex;justify-content:center;margin:6px 0}',
      '.lo-go .btn{min-height:44px}',
      // UX 1219: the summary's cards, the way back, "How it works"
      '.lo-cards{display:flex;flex-direction:column;gap:8px;margin:4px 0 10px}',
      '.lo-card{border-radius:10px;background:color-mix(in srgb,var(--hue,var(--amber)) 8%,rgba(0,0,0,.26));box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--hue,var(--amber)) 30%,transparent)}',
      '.lo-card.ready{box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--amber) 75%,transparent),0 0 12px color-mix(in srgb,var(--amber) 22%,transparent)}',
      '.lo-card-main{display:grid;grid-template-columns:44px minmax(0,1fr) auto;align-items:center;gap:12px;width:100%;min-height:68px;padding:10px 12px;border:0;background:none;color:inherit;font:inherit;text-align:left;cursor:pointer}',
      '.lo-card-main .lo-ic{width:44px;height:44px;display:grid;place-items:center;border-radius:50%;color:var(--hue,var(--amber));background:rgba(0,0,0,.32);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--hue,var(--amber)) 50%,transparent)}',
      '.lo-card-txt{display:flex;flex-direction:column;gap:3px;min-width:0}',
      '.lo-card-txt .lo-t{font-weight:700;font-size:15px;line-height:1.25}',
      '.lo-card-txt .lo-s{font-size:13px;line-height:1.35;opacity:.86}',
      '.lo-card-go{display:flex;align-items:center;gap:6px;color:var(--ink-3,#999)}',
      '.lo-card-more{display:flex;flex-wrap:wrap;gap:8px;padding:0 12px 10px}',
      '.lo-card-more .btn{flex:1 1 auto;min-height:44px;justify-content:center}',
      '.lo-back{min-height:44px;margin:0 0 4px}',
      '.lo-back .lo-flip{transform:rotate(180deg)}',
      '.lo-how-btn{display:inline-flex;align-items:center;gap:6px;min-height:44px;padding:0 4px;margin:2px 0;border:0;background:none;color:var(--ice,#8FD3E8);font:inherit;font-size:13px;cursor:pointer}',
      '.lo-how-btn:hover span{text-decoration:underline}',
    ].join('\n');
    document.head.appendChild(el);
  }

  // ---------------------------------------------------------------- reward chips
  const medalWord = n => { const w = (typeof Battle !== 'undefined' && Battle && Battle.on && typeof Battle.word === 'function' ? Battle.word('medals', 'Medals') : 'Medals').toLowerCase(); return n === 1 ? w.replace(/s$/, '') : w; };
  function chips(r, size) {
    if (!r) return '';
    const plain = {};
    if (r.min) plain.credits = LiveOps.money(r.min);
    if (r.am && !(r.pack && packName())) plain.am = r.am;
    if (r.goods) plain.goods = `${r.goods} units crate`;
    let h = Overlays.rewardChips(plain, size || 'sm');
    if (r.medals) h += `<span class="rchip rose ${size || 'sm'}">${icon('award', 14)}<span>${r.medals} ${esc(medalWord(r.medals))}</span></span>`;
    if (r.pack && packName()) h += `<span class="rchip rose ${size || 'sm'}">${icon('award', 14)}<span>Theme pack: ${esc(packName())}</span></span>`;
    if (r.pts) h += `<span class="lo-pts">+${r.pts} pts</span>`;
    return h;
  }
  // the premium lane's reward: its income, Antimatter, Livery, drive or the season's pack
  function passChips(r, s) {
    if (!r) return '';
    const plain = {}, P = s && s.pass;
    if (r.min) plain.credits = LiveOps.money(r.min);
    if (r.am && !(r.passPack && P && P.packName)) plain.am = r.am;
    let h = Overlays.rewardChips(plain, 'sm');
    if (r.passPack && P && P.packName) h += `<span class="rchip rose sm">${icon('award', 14)}<span>Theme pack: ${esc(P.packName)}</span></span>`;
    if (r.livery) { const d = (LiveOps.LIVERIES || []).find(l => l.id === r.livery); h += `<span class="rchip rose sm">${icon('ship', 14)}<span>Livery: ${esc(d ? d.name : r.livery)}</span></span>`; }
    if (r.drives) h += `<span class="rchip ice sm">${icon('clock', 14)}<span>${r.drives} ${esc(P ? P.driveName : 'drive')}</span></span>`;
    return h;
  }
  // the pass's offer, from the store (Store.pass); refreshed at most once a minute while the tab is open
  function loadPass() {
    if (S.passBusy || typeof Store === 'undefined' || !Store || typeof Store.pass !== 'function') return;
    if (S.passAt && Date.now() - S.passAt < 60e3) return;
    S.passBusy = true;
    Store.pass().then(r => { S.pass = r && r.ok ? r : null; }).catch(() => { S.pass = null; }).then(() => { S.passBusy = false; S.passAt = Date.now(); if (S.again) S.again(); });
  }
  const packName = () => { try { return LiveOps.packFor ? LiveOps.packFor() : null; } catch (e) { return null; } };
  const meter = (v, goal, hue) => `<div class="mission-prog"><span class="meter ${hue || 'amber'}" style="--p:${(Math.min(1, goal ? v / goal : 0) * 100).toFixed(1)}%"></span><span class="num">${Fmt.n(Math.min(v, goal))} / ${Fmt.n(goal)}</span></div>`;
  const claimBtn = (attr, label) => `<button type="button" class="btn big primary" ${attr}>${icon('collect', 16)}<span>${label || 'Claim'}</span></button>`;

  // ---------------------------------------------------------------- the tab
  // UX plan 1219 #8: the tab opens on a summary of five cards (today, this week, the season track, the race, the picture of
  // the week), each one line of status and a tap into its own page; the medal shop and the Season Pass are reached from the
  // season card, the pass below the free track. Rules sit behind "How it works". A page stays chosen while the panel is
  // open; a fresh opening starts on the summary (or on the page show() asked for).
  const VIEWS = ['today', 'week', 'season', 'race', 'puzzle', 'shop'];
  const howBtn = key => `<button type="button" class="lo-how-btn" data-lo-how="${key}" aria-expanded="${!!S.how[key]}">${icon('info', 14)}<span>${S.how[key] ? 'Hide how it works' : 'How it works'}</span></button>`;
  const how = (key, text) => howBtn(key) + (S.how[key] ? `<p class="lo-fine">${text}</p>` : '');
  function render(F, ctx, sig) {
    style();
    if (S.F !== F) { S.F = F; S.view = null; S.allSteps = false; S.how = {}; S.inside = false; }
    if (S.want) { S.view = VIEWS.includes(S.want) ? S.want : null; S.want = null; }
    S.again = () => { try { render(F, ctx, sig); } catch (e) { /* the panel closed */ } };
    if (!LiveOps.unlocked()) {
      F.setSub('Events open at rank ' + LiveOps.UNLOCK_RANK);
      const h = shelf('Events', null, { first: true }) + `<p class="idle">Events open at rank ${LiveOps.UNLOCK_RANK}: a daily theme with three small tasks, a weekly event and a monthly season track. They pay in what you already earn.</p>`;
      paint(F.body, h, sig, 'lo'); return;
    }
    const d = LiveOps.today(), w = LiveOps.week(), s = LiveOps.season();
    if (!d || !w || !s) { paint(F.body, `<p class="idle">Events are starting.</p>`, sig, 'lo'); return; }
    loadPass();
    const waiting = LiveOps.claimable();
    F.setSub(`${esc(d.name)} ${MIDDOT} ${esc(w.name)}${waiting ? ` ${MIDDOT} <span class="c-amber">${waiting} to claim</span>` : ''}`);
    let h = '';
    if (!S.view) h = summary(d, w, s, waiting);
    else {
      h = `<button type="button" class="btn ghost lo-back" data-lo-back>${icon('chevron-right', 14, 'lo-flip')}<span>All events</span></button>`;
      if (S.view === 'today') h += todayView(d);
      else if (S.view === 'week') h += weekView(w);
      else if (S.view === 'season') h += seasonView(s);
      else if (S.view === 'race') h += race();
      else if (S.view === 'puzzle') h += typeof PuzzlePanel !== 'undefined' ? PuzzlePanel.html() : '';   /*pz:events*/ // the picture of the week (ui/puzzle.js)
      else if (S.view === 'shop') h += shopShelf();
    }
    paint(F.body, h, sig, 'lo');
    tickTimers(F.body);
    if (S.at) { const at = S.at; S.at = null; requestAnimationFrame(() => { const el = F.body.querySelector(`[data-lo-${at}]`); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'start' }); }); }
  }
  // one card: a tap target over its icon, title and one line of status; a chip when something waits
  function card(view, ic, hue, title, line, ready, more) {
    return `<div class="lo-card${ready ? ' ready' : ''}" style="--hue:var(--${hue})"><button type="button" class="lo-card-main" data-lo-open="${view}"><span class="lo-ic">${icon(ic, 22)}</span>` +
      `<span class="lo-card-txt"><span class="lo-t">${title}</span><span class="lo-s">${line}</span></span>` +
      `<span class="lo-card-go">${ready ? `<span class="chip amber" data-shape="up">${ready}</span>` : ''}${icon('chevron-right', 14)}</span></button>${more || ''}</div>`;
  }
  function summary(d, w, s, waiting) {
    let h = '';
    if (waiting > 1) h += `<div class="lo-all"><button type="button" class="btn primary" data-lo-all>${icon('collect', 16)}<span>Claim all (${waiting})</span></button></div>`;
    h += `<div class="lo-cards">`;
    // today
    const tasksDone = d.tasks.filter(t => t.done).length, dReady = d.tasks.filter(t => t.done && !t.claimed).length + (d.chest.ready ? 1 : 0);
    h += card('today', d.icon, d.hue, `Today ${MIDDOT} ${esc(d.name)}`, `${tasksDone} of 3 tasks ${MIDDOT} ends in ${countdown(d.endsAt)}`, dReady);
    // this week
    const next = w.milestones.find(m => !m.reached), wReady = w.milestones.filter(m => m.reached && !m.claimed).length;
    h += card('week', w.icon, w.hue, `This week ${MIDDOT} ${esc(w.name)}`, `${Fmt.n(w.points)} points ${MIDDOT} ${next ? `next prize at ${Fmt.n(next.at)}` : 'every prize reached'}`, wReady);
    // the season track (free first), with the Season Pass and the medal shop reached from it
    const P = s.pass, offer = S.pass && S.pass.season === s.key ? S.pass : null, forSale = offer && !P.owned && !offer.owned && !offer.reason ? offer.products.filter(x => x.forSale) : [];
    const owned = P.owned || !!(offer && offer.owned), into = s.points - s.step * s.stepPts;
    const sReady = s.steps.filter(x => (x.reached && !x.claimed) || (P.owned && x.reached && !x.passClaimed)).length;
    let m; try { m = LiveOps.medalShop(); } catch (e) { m = null; }
    const more = (owned || forSale.length ? `<button type="button" class="btn ghost" data-lo-open="season" data-lo-to="pass">${icon('award', 14)}<span>Season Pass${owned ? ` ${MIDDOT} owned` : ''}</span></button>` : '') +
      (m && (m.open || m.shut) ? `<button type="button" class="btn ghost" data-lo-open="shop">${icon('award', 14)}<span>${esc(m.word)} shop</span></button>` : '');
    if (ladderOk('season')) h += card('season', 'missions', 'ice', `Season track ${MIDDOT} ${esc(s.month)}`, `Step ${s.step} of ${s.total}${s.step < s.total ? ` ${MIDDOT} ${Fmt.n(s.stepPts - into)} points to the next` : ''}`, sReady, more ? `<div class="lo-card-more">${more}</div>` : '');
    // the sprint race
    const sp = LiveOps.sprint && LiveOps.sprint();
    if (sp) {
      const r = sp.run, live = r && !r.done, you = r ? r.field.findIndex(x => x.you) + 1 : 0;
      const line = live ? `Place ${you} of ${r.field.length} ${MIDDOT} ends in ${countdown(r.endsAt)}` : r && r.ready ? `You came ${esc(r.placeText)}: the prize waits` : `${sp.left} of ${sp.perDay} races left today`;
      h += card('race', 'award', 'rose', 'Sprint race', line, r && r.ready ? 1 : 0);
    }
    // the picture of the week
    const pz = typeof PuzzlePanel !== 'undefined' && PuzzlePanel.summary ? PuzzlePanel.summary() : null;
    if (pz) h += card('puzzle', 'award', 'amber', 'Picture of the week', esc(pz.line), pz.ready ? 1 : 0);
    return h + `</div>`;
  }
  function todayView(d) {
    const tipLine = d.tip ? `<div class="lo-s">${d.tip.pct ? `Paid so far: <b>${Fmt.n(d.tips)}</b> credits` : `Paid so far: <b>${Fmt.n(d.tips)} of ${Fmt.n(d.tip.max)}</b>`}</div>` : '';
    let h = shelf('Today', `ends in ${countdown(d.endsAt)}`, { first: true, hue: `var(--${d.hue})` });
    h += `<div class="lo-head" style="--hue:var(--${d.hue})"><span class="lo-ic">${icon(d.icon, 24)}</span><div><div class="lo-t">${esc(d.name)}</div><div class="lo-s">${esc(d.bonus)}</div>${tipLine}</div></div>`;
    for (const t of d.tasks) {
      const state = t.claimed ? 'done' : t.done ? 'claimable' : '';
      h += `<div class="mission big ${state}" data-lo-t="${t.i}"><i class="spine"></i><div class="mission-main"><div class="mission-title">${t.claimed ? icon('check', 14) : ''}${esc(t.text)}</div>` +
        meter(t.progress, t.goal) + `<div class="mission-reward">${chips(t.reward)}<span class="lo-pts">+${d.perTask} event</span></div></div>` +
        (t.claimed ? `<span class="chip good" data-shape="up">Claimed</span>` : t.done ? claimBtn(`data-lo-task="${t.i}"`) : t.go ? `<button type="button" class="btn ghost" data-lo-go="${esc(t.go)}">Go</button>` : '') + `</div>`;
    }
    const ch = d.chest;
    h += `<div class="lo-row${ch.ready ? ' ready' : ch.claimed ? ' done' : ''}"><span class="lo-n">All three</span><span class="lo-r">${chips(ch.reward)}</span>` +
      (ch.ready ? claimBtn('data-lo-chest') : ch.claimed ? `<span class="chip good" data-shape="up">Claimed</span>` : `<span class="lo-lock">${d.tasks.filter(t => t.claimed).length} of 3</span>`) + `</div>`;
    return h + how('today', `A new theme every day at midnight UTC, with three tasks from ordinary play. Each task pays on its own, all three open the chest, and each task adds ${d.perTask} points to this week's event. Anything earned and not claimed is paid when the day ends.`);
  }
  function weekView(w) {
    let h = shelf(w.name, `ends in ${countdown(w.endsAt)}`, { first: true, hue: `var(--${w.hue})`, attrs: ' data-lo-week' });
    h += `<div class="lo-head" style="--hue:var(--${w.hue})"><span class="lo-ic">${icon(w.icon, 24)}</span><div><div class="lo-t">${Fmt.n(w.points)} points</div><div class="lo-s">${esc(w.blurb)}</div></div></div>`;
    h += `<div class="lo-track" style="--hue:var(--${w.hue})"><i style="--p:${(Math.min(1, w.points / Math.max(1, w.goal)) * 100).toFixed(1)}%"></i>` +
      w.milestones.map(m => `<b class="${m.reached ? 'on' : ''}" style="left:${(m.at / w.goal * 100).toFixed(1)}%"><span class="num">${Fmt.n(m.at)}</span></b>`).join('') + `</div>`;
    for (const m of w.milestones) {
      h += `<div class="lo-row${m.reached && !m.claimed ? ' ready' : m.claimed ? ' done' : ''}"><span class="lo-n num">${Fmt.n(m.at)}</span><span class="lo-r">${chips(m.reward)}</span>` +
        (m.claimed ? icon('check', 16) : m.reached ? claimBtn(`data-lo-ms="${m.i}"`) : `<span class="lo-lock">${icon('lock', 14)}</span>`) + `</div>`;
    }
    return h + how('week', `Each task done today adds ${w.perTask} points, and so does each race finished. The week starts on Monday (UTC); a prize reached and not claimed is paid when it ends.`);
  }
  function seasonView(s) {
    let h = shelf(`${s.name} ${MIDDOT} ${s.month}`, `ends in ${countdown(s.endsAt)}`, { first: true, hue: 'var(--ice)', attrs: ' data-lo-season' });
    const into = s.points - s.step * s.stepPts;
    h += `<div class="lo-head" style="--hue:var(--ice)"><span class="lo-ic">${icon('missions', 24)}</span><div><div class="lo-t">Step ${s.step} of ${s.total}</div><div class="lo-s">${Fmt.n(s.points)} points${s.step < s.total ? ` ${MIDDOT} ${Fmt.n(s.stepPts - into)} to the next step` : ` ${MIDDOT} every step reached`}</div></div></div>`;
    h += meter(s.step < s.total ? into : s.stepPts, s.stepPts, 'ice');
    // the free track first; the pass's chips ride on its rows for a holder, or where the store sells the pass
    const P = s.pass, offer = S.pass && S.pass.season === s.key ? S.pass : null, forSale = offer && !P.owned && !offer.owned && !offer.reason ? offer.products.filter(x => x.forSale) : [];
    const lane = P.owned || forSale.length > 0 || (offer && offer.owned);
    const passReady = x => P.owned && x.reached && !x.passClaimed;
    const ready = s.steps.filter(x => (x.reached && !x.claimed) || passReady(x)), next = s.steps.filter(x => !x.reached).slice(0, 4);
    const list = S.allSteps ? s.steps : ready.concat(next);
    for (const x of list) {
      const can = (x.reached && !x.claimed) || passReady(x), all = x.claimed && (!P.owned || x.passClaimed);
      const prem = lane ? `<span class="lo-prem"><span class="lo-tag${P.owned ? '' : ' off'}">Pass</span>${passChips(x.pass, s)}${P.owned && x.passClaimed ? icon('check', 14) : ''}</span>` : '';
      h += `<div class="lo-row${can ? ' ready' : all ? ' done' : ''}"><span class="lo-n">Step ${x.s}</span><span class="lo-r">${chips(x.reward)}${prem}</span>` +
        (can ? claimBtn(`data-lo-step="${x.s}"`) : all ? icon('check', 16) : x.claimed ? `<span class="lo-lock">${icon('lock', 14)}</span>` : `<span class="lo-lock num">${Fmt.n(x.at)}</span>`) + `</div>`;
    }
    h += `<button type="button" class="btn ghost lo-more" data-lo-more>${S.allSteps ? 'Show fewer steps' : `Show all ${s.total} steps`}</button>`;
    if (lane) h += passShelf(s, offer, forSale);
    let m; try { m = LiveOps.medalShop(); } catch (e) { m = null; }
    if (m && (m.open || m.shut)) h += `<div class="lo-go"><button type="button" class="btn" data-lo-open="shop">${icon('award', 16)}<span>${esc(m.word)} shop</span></button></div>`;
    const word = typeof Battle !== 'undefined' && Battle && Battle.on && typeof Battle.word === 'function' ? Battle.word('season', 'Season').toLowerCase() : 'season';
    return h + how('season', `Season points: ${s.sources.task} for each task, ${s.sources.chest} for the chest, ${s.sources.milestone} for each milestone, ${s.sources.build} for each build (up to ${s.daily.build} a day)${s.battles ? `, ${s.sources.win} for each battle won (up to ${s.daily.win} a day)` : ''}; up to ${s.daily.all} a day from the day's play. The track ends with the ${esc(word)}. ` +
      `Every reward has a limit per day, week and month, and anything you earned and did not claim is paid when its day, week or month ends. Days, weeks and months follow UTC, so they are the same on every device.`);
  }
  // the Season Pass shelf: what the lane holds, the buy buttons (only for sale products), a holder's drives
  function passShelf(s, offer, forSale) {
    const P = s.pass;
    const owned = P.owned || !!(offer && offer.owned);   // account-wide: bought in any game on this account
    let h = shelf('Season Pass', owned ? 'Owned' : '', { hue: 'var(--gold)', attrs: ' data-lo-pass' });
    const pack = P.packName ? ` the ${esc(P.packName)} theme pack,` : '';
    const holds = `A second reward on every step of this month's track: two Liveries (${P.liveries.map(esc).join(' and ')}),${pack} hours of income${s.battles ? `, ${esc(P.driveName)}s` : ''} and Antimatter. Cosmetics and time only: nothing for battles.`;
    // UX 1219: two lines, then "What's inside" for the whole list
    const inside = `<button type="button" class="lo-how-btn" data-lo-inside aria-expanded="${!!S.inside}">${icon('info', 14)}<span>${S.inside ? 'Hide what’s inside' : 'What’s inside'}</span></button>` +
      (S.inside ? `<p class="lo-fine">${holds}${P.owned ? '' : ' Steps you have already reached open at once. It opens the lane in every game on your account.'}</p>` : '');
    if (P.owned) {
      h += `<div class="lo-head" style="--hue:var(--gold)"><span class="lo-ic">${icon('award', 24)}</span><div><div class="lo-t">Season Pass ${MIDDOT} ${esc(s.month)}</div><div class="lo-s">A second reward on every step is yours this month.${P.plus ? ' Your 10 extra steps are on the track.' : ''}</div></div></div>` + inside;
    } else if (offer && offer.owned) {
      h += `<div class="lo-row lo-shop"><span class="lo-n">Season Pass ${MIDDOT} ${esc(s.month)}<small>Bought in another game on your account. The lane opens here within a minute or two.</small></span><span class="chip good" data-shape="up">Owned</span></div>`;
    } else {
      h += `<div class="lo-head" style="--hue:var(--gold)"><span class="lo-ic">${icon('award', 24)}</span><div><div class="lo-t">Season Pass ${MIDDOT} ${esc(s.month)}</div><div class="lo-s">A second reward on every step of this month’s track. Cosmetics and time only.</div></div></div>` + inside;
      h += `<div class="lo-buy">` + forSale.map(x => `<button type="button" class="btn ${x.steps ? '' : 'primary'}" data-lo-buy="${esc(x.sku)}">${icon('am', 16)}<span>${x.steps ? `Pass + ${x.steps} steps` : 'Season Pass'} ${MIDDOT} ${esc(x.priceLabel)}</span></button>`).join('') + `</div>`;
      h += `<p class="lo-fine">One payment for ${esc(s.month)} only; it does not renew.</p>`;
    }
    if (s.battles && P.drives > 0) {
      h += `<div class="lo-row lo-shop"><span class="lo-n">${esc(P.driveName)}s: ${P.drives}<small>Each takes 2 hours off the training queue</small></span><button type="button" class="btn" data-lo-drive>${icon('clock', 16)}<span>Use one</span></button></div>`;
    }
    return h;
  }
  // the medal shop: four items this week, one of each, for battle medals (liveops.js medalShop)
  function shopShelf() {
    let m; try { m = LiveOps.medalShop(); } catch (e) { m = null; }
    if (!m || (!m.open && !m.shut)) return '';
    let h = shelf(`${m.word} shop`, `new items in ${countdown(m.endsAt)}`, { first: true, hue: 'var(--rose)', attrs: ' data-lo-shop-shelf' });
    h += `<p class="lo-fine">You have <b>${Fmt.n(m.medals)} ${esc(medalWord(m.medals))}</b>. Four items a week, one of each; new ones every Monday (UTC).</p>`;
    if (m.shut) return h + `<p class="lo-fine">The shop opens again when this device's clock reaches this week.</p>`;
    for (const x of m.items) {
      const sub = x.kind === 'trial' ? (x.none ? 'Nothing left to try this week' : 'Wear it for three days') : x.kind === 'livery' ? (x.owned ? 'Already yours' : 'Yours for good') : x.kind === 'income' ? `${Fmt.n(LiveOps.money(x.hours * 60))} at your income now` : '2 hours off the training queue';
      const state = x.bought ? `<span class="chip good" data-shape="up">Bought</span>` : (x.none || x.owned) ? '' :
        `<button type="button" class="btn${x.afford ? ' primary' : ''}" data-lo-shop="${x.slot}"${x.afford ? '' : ' disabled'}>${icon('award', 16)}<span>${x.price}</span></button>`;
      h += `<div class="lo-row lo-shop${x.bought ? ' done' : ''}"><span class="lo-n">${esc(x.name)}<small>${esc(sub)}</small></span>${state}</div>`;
    }
    if (m.trial) h += `<p class="lo-fine">On trial until ${new Date(m.trial.until).toUTCString().slice(0, 22)} UTC.</p>`;
    return h;
  }

  // ---------------------------------------------------------------- the sprint race: two hours, five computer towns, prizes by place
  function race() {
    const s = LiveOps.sprint && LiveOps.sprint(); if (!s) return '';
    const r = s.run, live = r && !r.done, served = LiveOps.IS_PS ? 'vessels served' : 'ships served';   // whole phrases: the lexicon leaves a lone word alone
    let h = shelf('Sprint race', live ? `ends in ${countdown(r.endsAt)}` : `${s.left} of ${s.perDay} left today`, { first: true, hue: 'var(--rose)', attrs: ' data-lo-race' });
    const goal = r ? r.goal : s.goal;
    h += `<div class="lo-head" style="--hue:var(--rose)"><span class="lo-ic">${icon('award', 24)}</span><div><div class="lo-t">Race five rival stations to ${Fmt.n(goal)} ${served}</div>` +
      `<div class="lo-s">The rivals are <b>computer stations</b>, not players. You have ${s.hours} hours; only ${served} while the game is open count.</div></div></div>`;
    if (r) {
      if (r.done) h += `<p class="lo-fine"><b>${r.prog >= r.goal ? `You finished ${r.placeText}.` : `Time is up: you came ${r.placeText} with ${Fmt.n(r.prog)} of ${Fmt.n(r.goal)}.`}</b></p>`;
      r.field.forEach((x, i) => {
        h += `<div class="lo-race${x.you ? ' you' : ''}" style="--hue:var(--${x.you ? 'amber' : 'rose'})"><span class="lo-pl num">${i + 1}</span>` +
          `<span class="lo-nm"><b>${esc(x.name)}</b>${x.computer ? '<span class="lo-cpu">Computer station</span>' : ''}</span><span class="lo-v num">${x.done ? `${icon('check', 12)} ` : ''}${Fmt.n(x.prog)} / ${Fmt.n(r.goal)}</span>` +
          `<span class="lo-bar"><i style="--p:${(Math.min(1, x.prog / Math.max(1, r.goal)) * 100).toFixed(1)}%"></i></span></div>`;
      });
      if (r.done && r.prize && !r.claimed) h += `<div class="lo-row ready"><span class="lo-n">${esc(r.placeText)}</span><span class="lo-r">${chips(r.prize)}</span>${claimBtn('data-lo-race-claim')}</div>`;
      else if (r.done && r.claimed && r.prize) h += `<div class="lo-row done"><span class="lo-n">${esc(r.placeText)}</span><span class="lo-r">${chips(r.prize)}</span><span class="chip good" data-shape="up">Claimed</span></div>`;
    }
    if (!live) {
      if (s.can.ok) h += `<div class="lo-go"><button type="button" class="btn big primary" data-lo-race-start>${icon('award', 16)}<span>${r ? 'Race again' : 'Start a race'}</span></button></div>`;
      else if (s.can.why === 'used') h += `<p class="lo-fine">All ${s.perDay} races are run today. More in ${countdown(s.resetsAt)}.</p>`;
      if (!r) h += `<div class="lo-row"><span class="lo-n">1st</span><span class="lo-r">${chips(s.prizes[0])}</span></div><div class="lo-row"><span class="lo-n">2nd</span><span class="lo-r">${chips(s.prizes[1])}</span></div><div class="lo-row"><span class="lo-n">3rd</span><span class="lo-r">${chips(s.prizes[2])}</span></div>`;
    }
    h += how('race', `Prizes by place, in what you already earn; up to ${s.perDay} races a UTC day and at most ${s.caps.min} minutes of income, ${s.caps.am} Antimatter and ${s.caps.medals} ${esc(medalWord(s.caps.medals))} from races a day. Finishing a race also adds to this week's event.`);
    return h;
  }

  // ---------------------------------------------------------------- claims: the money and Antimatter fly to the bar, one short note
  function feedback(got, btn, ctx, what) {
    if (!got) { ctx.ui.toast('Nothing to claim there yet', 'warn'); return; }
    const ui = ctx.ui, from = btn || document.getElementById('panel');
    try {
      if (got.credits) Overlays.fly(from, ui.anchor('credits'), { n: 8, icon: 'credits', onHit: () => ui.anchorHit('credits') });
      if (got.am) Overlays.fly(from, ui.anchor('am'), { n: 6, icon: 'am', hue: 'am', onHit: () => ui.anchorHit('am') });
    } catch (e) { /* no anchors on this layout */ }
    const parts = [];
    if (got.credits) parts.push(`${Fmt.n(got.credits)} credits`);
    if (got.am) parts.push(`${Fmt.n(got.am)} AM`);
    if (got.goods) parts.push(`${got.goods} units of goods`);
    if (got.medals) parts.push(`${got.medals} ${medalWord(got.medals)}`);
    for (const p of got.packs || (got.pack ? [got.pack] : [])) parts.push(`the ${p} theme pack`);
    for (const l of got.liveries || (got.livery ? [got.livery] : [])) parts.push(`Livery ${l}`);
    if (got.drives) parts.push(`${got.drives} ${LiveOps.season() ? LiveOps.season().pass.driveName : 'drive'}${got.drives === 1 ? '' : 's'}`);
    const msg = `${what}: ${parts.length ? parts.join(', ') : 'claimed'}${got.capped ? ' (limit reached for now)' : ''}`;
    ui.toast(msg, got.capped ? 'warn' : 'gold', { icon: 'calendar', ms: 3600 });
    if (typeof ctx.sound !== 'undefined' && ctx.sound && typeof ctx.sound.click === 'function') ctx.sound.click();
  }
  // the free step and its pass reward, claimed by one button
  function mergeGot(a, b) {
    if (!a || !b) return a || b;
    return { credits: (a.credits || 0) + (b.credits || 0), am: (a.am || 0) + (b.am || 0), goods: a.goods || 0, medals: a.medals || 0, packs: [a.pack, b.pack].filter(Boolean), liveries: [b.livery].filter(Boolean), drives: b.drives || 0, capped: !!a.capped };
  }
  function click(e, ctx, again) {
    if (typeof PuzzlePanel !== 'undefined' && PuzzlePanel.click(e, ctx, again)) return true;   /*pz:click*/ // first: its pieces and prize answer a tap too (1231)
    const b = e.target.closest('button'); if (!b) return false;
    let got = null, what = '';
    // the summary's cards and the pages' own links (UX 1219)
    if (b.dataset.loOpen) {
      S.view = b.dataset.loOpen; S.allSteps = false; S.at = b.dataset.loTo || null; if (ctx.sound) ctx.sound.click(); again();
      const body = document.querySelector('#panel .panel-body'); if (body && !S.at) body.scrollTop = 0; return true;
    }
    if (b.hasAttribute('data-lo-back')) { S.view = null; if (ctx.sound) ctx.sound.click(); again(); const body = document.querySelector('#panel .panel-body'); if (body) body.scrollTop = 0; return true; }
    if (b.dataset.loHow) { S.how[b.dataset.loHow] = !S.how[b.dataset.loHow]; if (ctx.sound) ctx.sound.click(); again(); return true; }
    if (b.hasAttribute('data-lo-inside')) { S.inside = !S.inside; if (ctx.sound) ctx.sound.click(); again(); return true; }
    if (b.hasAttribute('data-lo-all')) { got = LiveOps.claimAll(); what = 'Events'; if (!got.n) got = null; }
    else if (b.dataset.loTask != null) { got = LiveOps.claimTask(+b.dataset.loTask); what = 'Task'; }
    else if (b.hasAttribute('data-lo-chest')) { got = LiveOps.claimChest(); what = 'All three done'; }
    else if (b.dataset.loMs != null) { got = LiveOps.claimMilestone(+b.dataset.loMs); what = 'Milestone'; }
    else if (b.dataset.loStep != null) { got = mergeGot(LiveOps.claimStep(+b.dataset.loStep), LiveOps.claimPass ? LiveOps.claimPass(+b.dataset.loStep) : null); what = `Step ${b.dataset.loStep}`; }
    else if (b.dataset.loBuy) {
      if (b.disabled || typeof Store === 'undefined') return true;
      b.disabled = true; if (ctx.sound) ctx.sound.click();
      Store.purchase(b.dataset.loBuy).then(r => { S.passAt = 0; if (r && !r.ok && r.error && !r.cancelled && r.error !== 'busy' && !r.redirect) ctx.ui.toast(r.message || 'The purchase did not go through', 'warn'); }).catch(() => { }).then(() => { b.disabled = false; again(); });
      return true;
    }
    else if (b.hasAttribute('data-lo-drive')) {
      const r = LiveOps.useDrive();
      ctx.ui.toast(r.ok ? `Training moved on by ${Math.round(r.saved / 60000)} minutes` : r.why, r.ok ? 'gold' : 'warn', { icon: 'clock', ms: 3200 });
      again(); try { ctx.ui.refresh(); } catch (x) { /* the next tick */ } return true;
    }
    else if (b.dataset.loShop != null) {
      const r = LiveOps.buyShop(+b.dataset.loShop);
      if (r.ok && r.credits) { try { Overlays.fly(b, ctx.ui.anchor('credits'), { n: 8, icon: 'credits', onHit: () => ctx.ui.anchorHit('credits') }); } catch (x) { /* no anchors */ } }
      ctx.ui.toast(r.ok ? `Bought: ${r.item}` : r.why, r.ok ? 'gold' : 'warn', { icon: 'award', ms: 3200 });
      again(); try { ctx.ui.refresh(); } catch (x) { /* the next tick */ } return true;
    }
    else if (b.hasAttribute('data-lo-race-claim')) { got = LiveOps.claimSprint(); what = 'Sprint race'; }
    else if (b.hasAttribute('data-lo-race-start')) {
      const r = LiveOps.startSprint();
      if (r.ok) { if (ctx.sound) ctx.sound.click(); ctx.ui.toast(`Race on: ${Fmt.n(r.goal)} ${LiveOps.IS_PS ? 'vessels served' : 'ships served'} in two hours`, 'gold', { icon: 'calendar', ms: 3600 }); }
      else ctx.ui.toast(r.why === 'used' ? 'All of today\u2019s races are run' : r.why === 'running' ? 'A race is already under way' : 'Races are not open yet', 'warn');
      again(); try { ctx.ui.refresh(); } catch (x) { /* the next tick */ } return true;
    }
    else if (b.hasAttribute('data-lo-more')) { S.allSteps = !S.allSteps; if (ctx.sound) ctx.sound.click(); again(); return true; }
    else if (b.dataset.loGo) { if (ctx.sound) ctx.sound.click(); ctx.ui.nextUpGo(b.dataset.loGo); return true; }
    else return false;
    if (got && what) { try { LiveOps.claimable(); } catch (x) { /* read model */ } }
    feedback(got, b, ctx, what);
    again();
    try { ctx.ui.refresh(); } catch (x) { /* the next tick */ }
    return true;
  }

  // ---------------------------------------------------------------- the HUD: the rail badge, a Next up row, the phone menu's row
  const badge = () => { try { return LiveOps.unlocked() ? LiveOps.claimable() + (typeof PuzzlePanel !== 'undefined' ? PuzzlePanel.badge() : 0) : 0; } catch (e) { return 0; } };   /*pz:badge*/
  function nextUp(items, now) {
    if (!LiveOps.unlocked()) return;
    if (typeof PuzzlePanel !== 'undefined') PuzzlePanel.nextUp(items, now);   /*pz:nextup*/
    const n = LiveOps.claimable(), d = LiveOps.today(); if (!d) return;
    if (n) items.push({ at: now, icon: 'calendar', label: `Events ${MIDDOT} ${n} to claim`, go: 'events', hue: 'amber', ready: true });
    else { const left = d.tasks.filter(t => !t.done).length; if (left) items.push({ at: d.endsAt, icon: d.icon, label: `${d.name} ${MIDDOT} ${3 - left} of 3`, go: 'events', hue: d.hue === 'gold' ? 'amber' : d.hue }); }
  }
  function menuRow(row) {
    if (!LiveOps.unlocked()) return '';
    const d = LiveOps.today(), n = badge(); if (!d) return '';
    return row('events', d.icon, esc(d.name), n ? `<span class="chip amber" data-shape="up">${n} to claim</span>` : `${d.tasks.filter(t => t.claimed).length} of 3`);
  }

  // show(view): open one page of the tab (today, week, season, race, puzzle, shop) now if the tab is drawn, else at its next drawing
  function show(view) { S.want = view || 'summary'; if (S.again) S.again(); }   // no view: back to the summary
  // the unlock ladder (ladder.js): no Events tab at all until the calendar is open (no locked teaser)
  return { tabs: () => (LiveOps.unlocked() ? [{ id: 'events', label: 'Events', icon: 'calendar' }] : []), render, click, badge, nextUp, menuRow, show };
})();
