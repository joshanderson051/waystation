// ============================================================
// BUILD THE AGES — ui/liveops-panel.js: the calendar's face (LIVEOPS-1215.md). The rules and the state are liveops.js.
// One more tab in the Missions panel, "Events": today's theme with its three tasks and its chest, this week's event with
// its five milestones, and the season track. The rail's Missions badge counts what is waiting; Next up and the phone's
// menu carry one row. Nothing opens by itself and nothing here sells: no pop-up, no price, no offer.
//
// Strings are plain English in Port Solace's words and go through a world's lexicon at build time, like panels.js.
// Loads after hud.js; panels.js and hud.js call it only when it is there (`typeof LiveOpsPanel`).
//
// Exports (global): LiveOpsPanel { tabs(), render(F, ctx, sig), click(e, ctx, again), badge(), nextUp(items, now), menuRow(row) }
// ============================================================
'use strict';

const LiveOpsPanel = (() => {
  const on = () => typeof LiveOps !== 'undefined' && !!LiveOps && LiveOps.on === true;
  if (!on()) return { tabs() { return []; }, render() { }, click() { return false; }, badge() { return 0; }, nextUp() { }, menuRow() { return ''; } };
  const MIDDOT = GLYPH.mid;
  const S = { allSteps: false };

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
  const packName = () => { try { return LiveOps.packFor ? LiveOps.packFor() : null; } catch (e) { return null; } };
  const meter = (v, goal, hue) => `<div class="mission-prog"><span class="meter ${hue || 'amber'}" style="--p:${(Math.min(1, goal ? v / goal : 0) * 100).toFixed(1)}%"></span><span class="num">${Fmt.n(Math.min(v, goal))} / ${Fmt.n(goal)}</span></div>`;
  const claimBtn = (attr, label) => `<button type="button" class="btn big primary" ${attr}>${icon('collect', 16)}<span>${label || 'Claim'}</span></button>`;

  // ---------------------------------------------------------------- the tab
  function render(F, ctx, sig) {
    style();
    if (!LiveOps.unlocked()) {
      F.setSub('Opens at rank ' + LiveOps.UNLOCK_RANK);
      const h = shelf('Events', null, { first: true }) + `<p class="idle">At rank ${LiveOps.UNLOCK_RANK} Events open: a themed day with three small tasks, a weekly event with five milestones, and a season track of thirty steps. All of it pays in what you already earn, and nothing is for sale.</p>`;
      paint(F.body, h, sig, 'lo'); return;
    }
    const d = LiveOps.today(), w = LiveOps.week(), s = LiveOps.season();
    if (!d || !w || !s) { paint(F.body, `<p class="idle">Events are starting.</p>`, sig, 'lo'); return; }
    const waiting = LiveOps.claimable();
    F.setSub(`${esc(d.name)} ${MIDDOT} ${esc(w.name)}${waiting ? ` ${MIDDOT} <span class="c-amber">${waiting} to claim</span>` : ''}`);
    let h = '';
    if (waiting > 1) h += `<div class="lo-all"><button type="button" class="btn primary" data-lo-all>${icon('collect', 16)}<span>Claim all (${waiting})</span></button></div>`;
    // today
    const tipLine = d.tip ? `<div class="lo-s">${d.tip.pct ? `Paid so far: <b>${Fmt.n(d.tips)}</b> credits` : `Paid so far: <b>${Fmt.n(d.tips)} of ${Fmt.n(d.tip.max)}</b>`}</div>` : '';
    h += shelf('Today', `ends in ${countdown(d.endsAt)}`, { first: !(waiting > 1), hue: `var(--${d.hue})` });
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
    h += race();
    // this week
    h += shelf(w.name, `ends in ${countdown(w.endsAt)}`, { hue: `var(--${w.hue})`, attrs: ' data-lo-week' });
    h += `<div class="lo-head" style="--hue:var(--${w.hue})"><span class="lo-ic">${icon(w.icon, 24)}</span><div><div class="lo-t">${Fmt.n(w.points)} points</div><div class="lo-s">${esc(w.blurb)} Each task done today adds ${w.perTask}.</div></div></div>`;
    h += `<div class="lo-track" style="--hue:var(--${w.hue})"><i style="--p:${(Math.min(1, w.points / Math.max(1, w.goal)) * 100).toFixed(1)}%"></i>` +
      w.milestones.map(m => `<b class="${m.reached ? 'on' : ''}" style="left:${(m.at / w.goal * 100).toFixed(1)}%"><span class="num">${Fmt.n(m.at)}</span></b>`).join('') + `</div>`;
    for (const m of w.milestones) {
      h += `<div class="lo-row${m.reached && !m.claimed ? ' ready' : m.claimed ? ' done' : ''}"><span class="lo-n num">${Fmt.n(m.at)}</span><span class="lo-r">${chips(m.reward)}</span>` +
        (m.claimed ? icon('check', 16) : m.reached ? claimBtn(`data-lo-ms="${m.i}"`) : `<span class="lo-lock">${icon('lock', 14)}</span>`) + `</div>`;
    }
    // the season track
    h += shelf(`${s.name} ${MIDDOT} ${s.month}`, `ends in ${countdown(s.endsAt)}`, { hue: 'var(--ice)', attrs: ' data-lo-season' });
    const into = s.points - s.step * s.stepPts;
    h += `<div class="lo-head" style="--hue:var(--ice)"><span class="lo-ic">${icon('missions', 24)}</span><div><div class="lo-t">Step ${s.step} of ${s.total}</div><div class="lo-s">${Fmt.n(s.points)} points${s.step < s.total ? ` ${MIDDOT} ${Fmt.n(s.stepPts - into)} to the next step` : ` ${MIDDOT} every step reached`}. The track ends with the ${esc(typeof Battle !== 'undefined' && Battle && Battle.on && typeof Battle.word === 'function' ? Battle.word('season', 'Season').toLowerCase() : 'season')}.</div></div></div>`;
    h += meter(s.step < s.total ? into : s.stepPts, s.stepPts, 'ice');
    const ready = s.steps.filter(x => x.reached && !x.claimed), next = s.steps.filter(x => !x.reached).slice(0, 4);
    const list = S.allSteps ? s.steps : ready.concat(next);
    for (const x of list) {
      h += `<div class="lo-row${x.reached && !x.claimed ? ' ready' : x.claimed ? ' done' : ''}"><span class="lo-n">Step ${x.s}</span><span class="lo-r">${chips(x.reward)}</span>` +
        (x.claimed ? icon('check', 16) : x.reached ? claimBtn(`data-lo-step="${x.s}"`) : `<span class="lo-lock num">${Fmt.n(x.at)}</span>`) + `</div>`;
    }
    h += `<button type="button" class="btn ghost lo-more" data-lo-more>${S.allSteps ? 'Show fewer steps' : `Show all ${s.total} steps`}</button>`;
    // PAID LANE (liveops.js PAID_LANE): nothing is drawn while it is null, on purpose. No price, no product, no locked row.
    if (s.paidLane) h += '';
    h += `<p class="lo-fine">Season points: ${s.sources.task} for each task, ${s.sources.chest} for the chest, ${s.sources.milestone} for each milestone, ${s.sources.build} for each build (up to ${s.daily.build} a day)${s.battles ? `, ${s.sources.win} for each battle won (up to ${s.daily.win} a day)` : ''}; up to ${s.daily.all} a day from the day's play. ` +
      `Every reward has a limit per day, week and month, and anything you earned and did not claim is paid when its day, week or month ends. Days, weeks and months follow UTC, so they are the same on every device.</p>`;
    paint(F.body, h, sig, 'lo');
    tickTimers(F.body);
  }

  // ---------------------------------------------------------------- the sprint race: two hours, five computer towns, prizes by place
  function race() {
    const s = LiveOps.sprint && LiveOps.sprint(); if (!s) return '';
    const r = s.run, live = r && !r.done, served = LiveOps.IS_PS ? 'vessels served' : 'ships served';   // whole phrases: the lexicon leaves a lone word alone
    let h = shelf('Sprint race', live ? `ends in ${countdown(r.endsAt)}` : `${s.left} of ${s.perDay} left today`, { hue: 'var(--rose)', attrs: ' data-lo-race' });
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
    h += `<p class="lo-fine">Prizes by place, in what you already earn; up to ${s.perDay} races a UTC day and at most ${s.caps.min} minutes of income, ${s.caps.am} Antimatter and ${s.caps.medals} ${esc(medalWord(s.caps.medals))} from races a day. Finishing a race also adds to this week's event.</p>`;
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
    const msg = `${what}: ${parts.length ? parts.join(', ') : 'claimed'}${got.capped ? ' (limit reached for now)' : ''}`;
    ui.toast(msg, got.capped ? 'warn' : 'gold', { icon: 'calendar', ms: 3600 });
    if (typeof ctx.sound !== 'undefined' && ctx.sound && typeof ctx.sound.click === 'function') ctx.sound.click();
  }
  function click(e, ctx, again) {
    const b = e.target.closest('button'); if (!b) return false;
    let got = null, what = '';
    if (b.hasAttribute('data-lo-all')) { got = LiveOps.claimAll(); what = 'Events'; if (!got.n) got = null; }
    else if (b.dataset.loTask != null) { got = LiveOps.claimTask(+b.dataset.loTask); what = 'Task'; }
    else if (b.hasAttribute('data-lo-chest')) { got = LiveOps.claimChest(); what = 'All three done'; }
    else if (b.dataset.loMs != null) { got = LiveOps.claimMilestone(+b.dataset.loMs); what = 'Milestone'; }
    else if (b.dataset.loStep != null) { got = LiveOps.claimStep(+b.dataset.loStep); what = `Step ${b.dataset.loStep}`; }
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
  const badge = () => { try { return LiveOps.unlocked() ? LiveOps.claimable() : 0; } catch (e) { return 0; } };
  function nextUp(items, now) {
    if (!LiveOps.unlocked()) return;
    const n = badge(), d = LiveOps.today(); if (!d) return;
    if (n) items.push({ at: now, icon: 'calendar', label: `Events ${MIDDOT} ${n} to claim`, go: 'events', hue: 'amber', ready: true });
    else { const left = d.tasks.filter(t => !t.done).length; if (left) items.push({ at: d.endsAt, icon: d.icon, label: `${d.name} ${MIDDOT} ${3 - left} of 3`, go: 'events', hue: d.hue === 'gold' ? 'amber' : d.hue }); }
  }
  function menuRow(row) {
    if (!LiveOps.unlocked()) return '';
    const d = LiveOps.today(), n = badge(); if (!d) return '';
    return row('events', d.icon, esc(d.name), n ? `<span class="chip amber" data-shape="up">${n} to claim</span>` : `${d.tasks.filter(t => t.claimed).length} of 3`);
  }

  return { tabs: () => [{ id: 'events', label: 'Events', icon: 'calendar' }], render, click, badge, nextUp, menuRow };
})();
