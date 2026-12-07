// ============================================================
// PORT SOLACE v2 — ui/battle-panel.js (Port Solace's copy of Build the Ages platform/play/js/ui/battle-panel.js): the Battle panel (BATTLES.md sections 1 and 7).
// Five tabs: Attack (find a rival town, see it, what a win pays, another for a fee, attack), Army (train, levels,
// heroes), Defences (place, move, upgrade and remove the town's defence pieces on the town itself), League (trophies,
// the league and the way to the next, the season, rewards to claim, the leaderboard) and Log (attacks and defences,
// each with its replay). The state and every rule are in battle.js; the fight itself is ui/battle-view.js.
//
// Wording: a world's own words come from BATTLE.words (games/<id>/content/battle.js) with plain defaults; the other
// strings are plain English in Port Solace's vocabulary and pass through the world's lexicon at build time, like
// panels.js. Loads after panels.js and before hud.js, only in a world built with battles on.
//
// Port Solace has no lexicon: this copy's plain strings were rewritten once in its own words (a station and its modules,
// not a town and its buildings). Other changes, marked /*ps*/: sign-in opens the game's own account sheet, and the
// rival's thumbnail stands on the sector's nebula.
// Exports (global): BattlePanel { installHud(ui), cellClick(d), open(tab), badge() }
// ============================================================
'use strict';

const BattlePanel = (() => {
  if (typeof Battle === 'undefined' || !Battle.on) return { installHud() { }, cellClick() { return false; }, open() { }, badge() { return { n: 0, cls: '' }; } };
  const BC = BattleCore, R = BC.rules, W = Battle.word, MIDDOT = GLYPH.mid;
  const M = { tab: 'attack', placing: null, sel: null, moving: false, busy: false, board: null, boardAsked: 0, thumbs: new Map(), ui: null };

  // ---------------------------------------------------------------- pictures: the pack's when it has them, a drawn mark until then
  const G = {
    battle: 'M5 19 15.5 8.5M14 5l5-1-1 5-3.5 3.5L11 9zM4 20l2-2M7.5 19.5l-3-3M19 19 8.5 8.5M10 5 5 4l1 5 3.5 3.5L13 9zM20 20l-2-2M16.5 19.5l3-3',
    trophy: 'M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8 20h8M9.5 17h5',
    medal: 'M8.5 3 12 9l3.5-6M12 9a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11zM12 12.2l.9 1.9 2 .3-1.5 1.4.4 2-1.8-1-1.8 1 .4-2-1.5-1.4 2-.3z',
    shield: 'M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z',
    line: 'M5.5 18.5 17 7l1.5-3.5L15 5 3.5 16.5zM4.5 14.5l5 5M3 21l2.5-2.5',
    ranged: 'M6 3c7 2 12 7 14 15M6 3l14 15M3 21 17 7M17 7h-4.5M17 7v4.5',
    raider: 'M13.5 2.5 5.5 13h5.5l-1.5 8.5L18.5 10H13z',
    breaker: 'M3 15.5 13.5 9l2 3.2L5 18.7zM14 6.5l5.5 8M16 5l5 7.5M6 19l-1 2M11 16l1 3',
    cavalry: 'M7 21v-7l-2.5-3L10 4l1.5 3 5.5 2 1.5 5-3 1.5-2.5-3L11 14v7M12.5 8.5h.01',
    siege: 'M3 20h18M6.5 20l5.5-10 5.5 10M12 10 5.5 4.5M4.2 5.2a1.6 1.6 0 1 0 0-3.2 1.6 1.6 0 0 0 0 3.2zM9 15h6',
    healer: 'M10 4h4v6h6v4h-6v6h-4v-6H4v-4h6z',
    hero1: 'M4 18.5h16M4.5 18.5 3.5 8l5 4L12 5l3.5 7 5-4-1 10.5M8 21.5h8',
    hero2: 'M6 21.5V3M6 4h12.5l-3 4 3 4H6M3.5 21.5h5',
    wall: 'M3 9h18v10H3zM3 14h18M8 9v5M14 9v5M11 14v5M17 14v5M3 9V6h3v3M9 9V6h3v3M15 9V6h3v3',
    tower: 'M8 21V9h8v12M6.5 9h11L16 4H8zM11 21v-4h2v4M11 12h2',
    artillery: 'M3 20h18M7 20l3-7M17 20l-3-7M5 14l14-6M19 8l-2-1M8.5 9.5a1.8 1.8 0 1 0 0-3.6 1.8 1.8 0 0 0 0 3.6z',
    trap: 'M4 17c2-1 3 1 5 0s3 1 5 0 3 1 6 0M7 13V7M12 12V5M17 13V8M5.5 8.5 7 7l1.5 1.5M10.5 6.5 12 5l1.5 1.5M15.5 9.5 17 8l1.5 1.5',
    guard: 'M4 20V11l8-6 8 6v9zM10 20v-5h4v5M4 11h16',
    replay: 'M4 12a8 8 0 1 1 2.6 5.9M4 12V7M4 12h5M10.5 9v6l5-3z',
    find: 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM15.5 15.5 21 21',
    flag: 'M6 21V4M6 4.500h11.500l-2.500 3.750 2.500 3.750H6',
    revenge: 'M4 8h11a5 5 0 0 1 0 10H9M4 8l4-4M4 8l4 4M12.5 15 9 18l3.5 3',
    streak: 'M12 3c1 3.500 5 5.500 5 10a5 5 0 0 1-10 0c0-2 1-3.500 2-4.500.300 1.500 1 2.500 2 3 0-3 .500-5.500 1-8.500z',
    scout: 'M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12zM12 9.200a2.800 2.800 0 1 0 0 5.600 2.800 2.800 0 0 0 0-5.600z',
  };
  // "Report this name": a quiet flag beside a town name another player typed (Battle marks such a name `real`), and
  // beside no other: not a town the game named, not the player's own line. Signed out, and in the App Store app, no
  // name is real, so there is no flag. `gap` keeps a list's columns in line on the rows that have none.
  const REPORT = 'Report this name';
  const flag = (kind, id) => `<button type="button" class="bt-flag" data-report="${kind}" data-id="${esc(String(id == null ? '' : id))}" aria-label="${REPORT}" title="${REPORT}">${glyph('flag', 16)}</button>`;
  const flagGap = '<span class="bt-flag gap" aria-hidden="true"></span>';
  const glyph = (id, size = 20, cls = '') => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" class="ic${cls ? ' ' + cls : ''}" aria-hidden="true"><path d="${G[id] || G.shield}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  const STAR = 'M12 2.8l2.75 5.75 6.3.85-4.6 4.4 1.15 6.25L12 17.05 6.4 20.05l1.15-6.25-4.6-4.4 6.3-.85z';
  const stars = (n, size = 16) => `<span class="bt-stars" role="img" aria-label="${n} of 3 ${esc(W('stars', 'Stars'))}">${[1, 2, 3].map(i => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" class="${i <= n ? 'on' : ''}" aria-hidden="true"><path d="${STAR}"/></svg>`).join('')}</span>`;
  const LEAGUE_HUE = { bronze: '#C07A3E', silver: '#C3CAD2', gold: '#EDBE4C', crystal: '#7FD9EC', master: '#B892F0', champion: '#EE7260', titan: '#6B97F2', legend: '#F6E7A6' };
  const ROMAN = ['', 'I', 'II', 'III'];
  // a league's badge: the pack's picture, else a drawn shield in the league's metal with its tier
  function badge(lg, size = 56) {
    const img = Art.img('battle', 'league_' + lg.id, size, { alt: lg.name, cls: 'bt-badge-art' });
    if (img) return `<span class="bt-badge" style="--lg:${LEAGUE_HUE[lg.id] || '#C07A3E'};--s:${size}px">${img}${lg.tier ? `<b class="bt-tier">${ROMAN[lg.tier] || ''}</b>` : ''}</span>`;
    return `<span class="bt-badge drawn" style="--lg:${LEAGUE_HUE[lg.id] || '#C07A3E'};--s:${size}px"><svg viewBox="0 0 48 52" width="${size}" height="${Math.round(size * 52 / 48)}" aria-hidden="true">` +
      `<path class="b0" d="M24 2 44 9v15c0 12.5-8.2 21.5-20 26C12.200 45.500 4 36.500 4 24V9z"/><path class="b1" d="M24 6.500 40 12v12c0 10.200-6.500 17.600-16 21.600z"/><path class="b2" d="M24 6.500 8 12v12c0 10.200 6.500 17.600 16 21.600z"/>` +
      `<path class="b3" d="${STAR}" transform="translate(12 10.500)"/></svg>${lg.tier ? `<b class="bt-tier">${ROMAN[lg.tier] || ''}</b>` : ''}</span>`;
  }
  const leagueOf = id => { const L = R.leagues.find(l => l.id === id) || R.leagues[0]; return { id: L.id, name: L.name, floor: L.floor, tier: 0 }; };
  const unitDef = id => (BATTLE.units && BATTLE.units[id]) || (BATTLE.heroes && BATTLE.heroes[id]) || { name: id };
  const defDef = id => (BATTLE.defences && BATTLE.defences[id]) || { name: id };
  const portrait = (id, size = 56) => `<span class="bt-portrait${Art.has('battle', id) ? ' art' : ''}" style="--s:${size}px">${Art.img('battle', id, size, { alt: unitDef(id).name, fallback: glyph(id, Math.round(size * 0.5)) })}</span>`;
  function defPortrait(id, lvl, size = 56) {
    let pid = null; for (let n = lvl || 1; n >= 1 && !pid; n--) if (Art.has('battle', `${id}@${n}`)) pid = `${id}@${n}`;
    const stand = !pid && typeof BattleTown !== 'undefined' ? BattleTown.cardUrl(id, lvl || 1) : '';
    return `<span class="bt-portrait def${pid ? ' art' : ''}" style="--s:${size}px">${pid ? Art.img('battle', pid, size, { alt: defDef(id).name }) : stand ? `<img src="${stand}" width="${size}" height="${size}" alt="${esc(defDef(id).name)}" draggable="false">` : glyph(id, Math.round(size * 0.5))}</span>`;
  }
  const coin = n => `<span class="bt-cost cr">${Art.img('icons', 'credits', 14, { alt: '', fallback: icon('credits', 14) })}<b class="num">${Fmt.n(n)}</b></span>`;
  const medal = n => `<span class="bt-cost md" title="${esc(W('medals', 'Medals'))}">${glyph('medal', 14)}<b class="num">${Fmt.n(n)}</b></span>`;
  const gem = n => `<span class="bt-cost am">${Art.img('icons', 'antimatter', 14, { alt: '', fallback: icon('am', 14) })}<b class="num">${Fmt.n(n)}</b></span>`;
  const troph = (n, signed) => `<span class="bt-cost tr${signed && n < 0 ? ' neg' : ''}" title="${esc(W('trophies', 'Trophies'))}">${glyph('trophy', 14)}<b class="num">${signed ? (n > 0 ? '+' : n < 0 ? GLYPH.minus : '') + Fmt.n(Math.abs(n)) : Fmt.n(n)}</b></span>`;
  const lvlPill = (lvl, max) => `<span class="bt-lvl${lvl >= max ? ' max' : ''}">Lv ${lvl}</span>`;

  // ---------------------------------------------------------------- what each role and piece does, in plain words
  const ROLE_TEXT = {
    line: 'A sturdy trooper. Attacks whatever is nearest.',
    ranged: 'Strikes from a distance. Fragile: keep it behind the others.',
    shield: 'Slow and very hard to bring down. Advances on the defences and takes their fire.',
    raider: 'Fast and light. Makes for ordinary modules and brings them down three times as quickly.',
    breaker: 'Goes straight for walls and breaks them ten times faster than anyone else.',
    cavalry: 'Fast and strong. Passes walls and falls on the defences.',
    siege: 'A slow gunship with a long reach. Its shells damage every module near where they land. It cannot hit people.',
    healer: 'Does not fight. Heals the worst hurt nearby, and those beside them.',
    hero1: 'A leader who fights in the front rank. Never used up: rests after a battle.',
    hero2: 'A leader who strikes from far off. Never used up: rests after a battle.',
  };
  const ABILITY_TEXT = {
    rally: 'Friends within 4 cells hit half again as hard and move faster, for 8 seconds.',
    ward: 'Friends within 4 cells take less than half the damage, for 8 seconds.',
    charge: 'For 6 seconds this leader hits three times as hard and moves twice as fast.',
    volley: 'Strikes the six nearest modules within 6 cells, all at once.',
    fire: 'Damages everything within 2.5 cells of the target, walls too.',
  };
  const DEF_TEXT = {
    wall: 'Blocks the way. Cheap and very sturdy.',
    tower: 'Shoots one attacker at a time, from far off.',
    artillery: 'Slow, heavy shots that hurt everyone near where they land. Cannot hit what stands close.',
    trap: 'Hidden until someone steps near, then springs once.',
    guard: 'Lets out defenders when attackers come near.',
  };
  const speedWord = v => (v >= 170 ? 'Very fast' : v >= 120 ? 'Fast' : v >= 90 ? 'Steady' : 'Slow');
  const rangeWord = v => (v <= 500 ? 'Hand to hand' : `${(v / 1000).toFixed(1).replace('.0', '')} cells`);
  const WHY = {
    space: 'The camp is full', money: 'Not enough credits', medals: `Not enough ${W('medals', 'Medals').toLowerCase()}`, town: 'The station must grow first', max: 'Already at the top level',
    count: 'No more of these at this station level', building: 'A module stands there', piece: 'A defence already stands there', plot: 'That space is not yours yet', off: 'Not there',
    empty: 'Train an army first', army: 'This army cannot launch', expired: 'That station has moved on. Find another.', gone: 'That raid can no longer be answered', offline: 'The service could not be reached. Try again in a moment.', view: 'The battle could not be opened. Try again.', fighting: 'A battle is under way',
  };
  const why = r => WHY[r && r.why] || 'That cannot be done';
  const toast = (msg, kind, o) => (M.ui ? M.ui.toast(msg, kind || '', Object.assign({ chip: W('battle', 'Battle') }, o)) : null);

  // ---------------------------------------------------------------- the panel
  function panel(host, ctx) {
    M.ui = ctx.ui;
    const TABS = [['attack', W('attack', 'Attack')], ['army', W('army', 'Army')], ['defences', W('defences', 'Defences')], ['league', W('league', 'League')], ['log', W('log', 'Log')]];
    const F = frame(host, { id: 'battle', title: W('battles', 'Battles'), sub: '', tabs: TABS.map(([id, label]) => ({ id, label })), tab: M.tab }, ctx), sig = {};
    host.classList.add('bt-panel');
    const setTab = id => { if (M.tab === 'log' && id !== 'log') Battle.seenLog(); M.tab = TABS.some(t => t[0] === id) ? id : 'attack'; if (M.tab !== 'defences') endEdit(); F.setTab(M.tab); F.body.scrollTop = 0; render(); syncMode(); if (M.tab === 'league') askBoard(); };

    const head = () => {
      const lg = Battle.league(), n = Battle.rewards().length;
      F.setSub(`${esc(lg.name)} ${MIDDOT} ${Fmt.n(Battle.trophies)} ${esc(W('trophies', 'Trophies').toLowerCase())} ${MIDDOT} ${Fmt.n(Battle.medals)} ${esc(W('medals', 'Medals').toLowerCase())}${n ? ` ${MIDDOT} <span class="c-amber">${n} to claim</span>` : ''}`);
      const tb = F.tabs && F.tabs.querySelector('[data-tab="league"]');
      const mark = (tb, n) => { if (!tb) return; let b = tb.querySelector('.ptab-badge'); if (n && !b) { b = document.createElement('span'); b.className = 'ptab-badge'; tb.appendChild(b); } if (b) { b.textContent = n || ''; b.hidden = !n; } };
      mark(tb, n); mark(F.tabs && F.tabs.querySelector('[data-tab="log"]'), M.tab === 'log' ? 0 : Battle.unseen());
    };
    // the crest: league, trophies and the way to the next step
    const crest = () => {
      const lg = Battle.league(), t = Battle.trophies, span = lg.next ? lg.next - lg.floor : 1, p = lg.next ? Math.max(0, Math.min(1, (t - lg.floor) / span)) : 1;
      return `<div class="bt-crest">${badge(lg, 60)}<div class="bt-crest-main"><div class="bt-crest-name">${esc(lg.name)}</div>` +
        `<div class="bt-crest-row">${troph(t)}${medal(Battle.medals)}</div>` +
        `<div class="bt-bar"><i style="width:${(p * 100).toFixed(1)}%"></i></div><div class="bt-crest-next micro">${lg.next ? `${Fmt.n(lg.next - t)} to the next step` : 'The highest league'}</div>${streakLine()}</div></div>`;
    };
    // wins in a row: said from the second on, with what the run pays now or how far the next step is
    const streakLine = () => {
      const s = Battle.streak(); if (s.n < 2) return '';
      const pays = s.medals ? `each win pays ${s.medals} more ${esc(W('medals', 'Medals').toLowerCase())}` : s.next ? `${s.next.at - s.n} more for extra ${esc(W('medals', 'Medals').toLowerCase())}` : '';
      return `<div class="bt-streak">${glyph('streak', 14)}<b class="num">${s.n}</b><span>wins in a row${pays ? ` ${MIDDOT} ${pays}` : ''}</span></div>`;
    };
    // the first battle: three plain steps until one has been fought
    const stepsCard = () => {
      const f = Battle.firstSteps(); if (!f) return '';
      const step = (n, done, now, text) => `<li class="${done ? 'done' : now ? 'now' : ''}"><i>${done ? icon('check', 12) : n}</i><span>${text}</span></li>`;
      return `<ol class="bt-steps" aria-label="Your first battle">` +
        step(1, f.army, !f.army, f.army ? 'Your army is in camp' : f.training ? 'Your army is training' : `<button type="button" class="linkish" data-tabgo="army">${esc(W('train', 'Train'))} an army</button>`) +
        step(2, f.match, f.army && !f.match, 'Find a rival and look the station over') +
        step(3, false, f.army && f.match, 'Attack: tap outside the red line to send your army in') + `</ol>`;
    };
    // the scout's report on the rival on the card: what defends the station and what a plain attack would come to
    const ODDS = { easy: ['An easy target', 'good'], good: ['A good chance', 'good'], even: ['An even fight', 'warn'], hard: ['A hard fight', 'bad'], veryhard: ['Very hard', 'bad'] };
    const scoutCard = m => {
      const s = Battle.scout();
      if (!s) return `<div class="bt-scout wait">${glyph('scout', 16)}<span class="micro">The scouts are looking the station over</span></div>`;
      const defs = Battle.DEF_IDS.filter(id => s.defs[id]).map(id => `<span class="bt-scout-def" title="${esc(defDef(id).name)}">${glyph(id, 14)}<b class="num">${s.defs[id]}</b></span>`).join('');
      const o = ODDS[s.odds];
      return `<div class="bt-scout"><div class="bt-scout-top">${glyph('scout', 16)}<span class="tile-lbl">Scouts' report</span>${o ? `<span class="chip ${o[1]}">${o[0]}</span>` : ''}</div>` +
        `<div class="bt-scout-row"><span class="micro">${esc(W('defences', 'Defences'))}</span><span class="bt-scout-defs">${defs || '<span class="micro">None in sight</span>'}</span></div>` +
        (s.est ? `<div class="bt-scout-row"><span class="micro">A plain attack with this army</span><span class="bt-scout-est">${stars(s.est.stars, 14)}<b class="num">${s.est.pct}%</b></span></div>` : '') + `</div>`;
    };

    // ---------------------------------------------------------- Attack
    const campLine = () => {
      const used = Battle.armySpace(), cap = Battle.armyCap(), q = Battle.queuedSpace();
      return `<div class="bt-camp"><div class="bt-camp-top"><span class="tile-lbl">${esc(W('camp', 'Camp'))}</span><span class="num">${used}${q ? ` <small>+${q}</small>` : ''} / ${cap}</span></div>` +
        `<div class="bt-bar two"><i style="width:${Math.min(100, used / cap * 100).toFixed(1)}%"></i><b style="width:${Math.min(100, q / cap * 100).toFixed(1)}%"></b></div></div>`;
    };
    const renderAttack = () => {
      const m = Battle.match, can = Battle.canAttack(), shield = Battle.shieldUntil, pend = Battle.pending;
      let h = crest();
      if (pend) h += `<p class="bt-note warn">${icon('warn', 14)}<span>${pend === 1 ? 'A result is' : `${pend} results are`} still to reach the service. ${pend === 1 ? 'It is' : 'They are'} kept and sent again.</span></p>`;
      if (shield) h += `<p class="bt-note">${glyph('shield', 14)}<span>${esc(W('truce', 'Shield'))}: nobody can attack this station for ${countdown(shield)}. Attacking ends it.</span></p>`;
      h += stepsCard();
      if (!m) {
        h += `<div class="bt-seek"><div class="bt-seek-art">${glyph('battle', 44)}</div><div class="bt-seek-title">${esc(W('findRival', 'Find a Rival'))}</div>` +
          `<p class="bt-seek-text">A station near your own ${esc(W('trophies', 'Trophies').toLowerCase())}. Look it over, then send your army in. Nothing in your own station is ever at risk.</p>` +
          `<button type="button" class="btn big primary bt-wide" data-act="find"${M.busy ? ' disabled' : ''}>${glyph('find', 16)}<span>${esc(W('findRival', 'Find a Rival'))}</span></button></div>`;
      } else {
        const o = m.opponent, lg = BC.league(o.trophies);
        h += `<div class="bt-rival"><div class="bt-thumb" data-thumb="${esc(m.id)}"></div>` +
          `<div class="bt-rival-head">${badge(lg, 40)}<div class="bt-rival-main"><div class="bt-rival-name">${esc(o.name)}</div>${m.revenge ? `<span class="bt-rev-mark">${glyph('revenge', 12)}Revenge</span>` : ''}<div class="bt-rival-sub micro">${esc(o.league || lg.name)} ${MIDDOT} ${esc(W('townCentre', 'Station'))} level ${m.base.level}</div></div>${Battle.canReport({ kind: 'rival' }) ? flag('rival') : ''}${troph(o.trophies)}</div>` +
          `<div class="bt-pays"><div class="bt-pays-row head"><span class="tile-lbl">${esc(W('victory', 'Victory'))} pays</span></div>` +
          m.loot.map((l, i) => `<div class="bt-pays-row">${stars(i + 1, 14)}<span class="bt-pays-loot">${troph(l.trophies != null ? l.trophies : m.win, true)}${coin(l.money)}${medal(l.medals)}</span></div>`).join('') +
          `<div class="bt-pays-row foot"><span class="tile-lbl">${esc(W('defeat', 'Defeat'))}</span>${troph(m.lose, true)}</div></div>` + scoutCard(m) +
          `<div class="bt-actions"><button type="button" class="btn big" data-act="next"${M.busy ? ' disabled' : ''}><span>${esc(W('next', 'Next'))}</span>${coin(Battle.nextFee())}</button>` +
          `<button type="button" class="btn big primary bt-go" data-act="attack"${M.busy || Battle.fighting ? ' disabled' : ''}>${glyph('battle', 18)}<span>${esc(W('attack', 'Attack'))}</span></button></div>` +
          (can.ok ? '' : `<p class="bt-note warn">${icon('warn', 14)}<span>${esc(why(can))}${can.why === 'empty' ? `. <button type="button" class="linkish" data-tabgo="army">${esc(W('train', 'Train'))}</button>` : ''}</span></p>`) + `</div>`;
      }
      h += shelf(W('army', 'Army'), null) + campLine() + armyStrip();
      paint(F.body, h, sig, 'attack');
      thumb();
    };
    const armyStrip = () => {
      const u = Battle.units, ids = Battle.ROLE_IDS.filter(r => u[r] > 0), heroes = Battle.HERO_IDS.map(Battle.hero).filter(x => x.open);
      if (!ids.length && !heroes.length) return `<p class="idle">No one in camp yet. <button type="button" class="linkish" data-tabgo="army">${esc(W('train', 'Train'))} ${esc(W('units', 'Units').toLowerCase())}</button></p>`;
      return `<div class="bt-strip-army">${ids.map(r => `<span class="bt-chip" title="${esc(unitDef(r).name)}">${portrait(r, 34)}<b class="num">${GLYPH.times}${u[r]}</b></span>`).join('')}` +
        heroes.map(x => `<span class="bt-chip hero${x.ready ? '' : ' rest'}" title="${esc(unitDef(x.id).name)}">${portrait(x.id, 34)}<b>${x.ready ? 'Ready' : 'Resting'}</b></span>`).join('') + `</div>`;
    };
    // the rival's town, drawn by the engine's own thumbnail (pieces among the buildings, traps never shown)
    // It stands on the world's painted ground, lit in the middle and darker toward the edges, not on a flat colour;
    // the picture is asked for once and the thumbnail is drawn again when it arrives.
    const thumbGround = () => {
      const WA = typeof WORLDART !== 'undefined' && WORLDART ? WORLDART : null, land = WA && WA.ground && WA.ground.land;
      /*ps*/ // Port Solace: no painted land; the station hangs in front of its sector's nebula, cut to fill the box
      if (!land && BATTLE.field) {
        if (!M.ground) { const im = new Image(); M.ground = { im, ok: false }; let url = null; try { url = EngineStage.assets.url('nebula', Meta.profile.activeSector, 960) || EngineStage.assets.url('nebula', 'home', 960); } catch (e) { url = null; } im.onload = () => { M.ground.ok = true; M.thumbs.clear(); const box = F.body.querySelector('.bt-thumb[data-thumb]'); if (box) { box.textContent = ''; thumb(); } }; if (url) im.src = url; }
        return (g, w, h) => {
          g.fillStyle = BATTLE.field.background || '#04060C'; g.fillRect(0, 0, w, h);
          if (M.ground.ok) { const im = M.ground.im, k = Math.max(w / im.naturalWidth, h / im.naturalHeight); g.globalAlpha = 0.9; g.drawImage(im, (w - im.naturalWidth * k) / 2, (h - im.naturalHeight * k) / 2, im.naturalWidth * k, im.naturalHeight * k); g.globalAlpha = 1; }
          const lit = g.createRadialGradient(w / 2, h * 0.52, h * 0.1, w / 2, h * 0.52, Math.max(w, h) * 0.75); lit.addColorStop(0, 'rgba(120,200,255,.12)'); lit.addColorStop(0.5, 'rgba(0,0,0,0)'); lit.addColorStop(1, 'rgba(2,4,10,.6)');
          g.fillStyle = lit; g.fillRect(0, 0, w, h);
        };
      }
      if (land && !M.ground) { const im = new Image(); M.ground = { im, ok: false }; im.onload = () => { M.ground.ok = true; M.thumbs.clear(); const box = F.body.querySelector('.bt-thumb[data-thumb]'); if (box) { box.textContent = ''; thumb(); } }; im.src = WA.base + land.url; }
      return (g, w, h) => {
        if (M.ground && M.ground.ok) { const n = Math.max(120, Math.round(w * 0.6)); const p = g.createPattern(M.ground.im, 'repeat'); if (p) { const k = n / M.ground.im.naturalWidth; p.setTransform(new DOMMatrix([k, k * 0.38, -k, k * 0.38, w / 2, -h * 0.2])); g.fillStyle = p; g.fillRect(0, 0, w, h); } }
        const lit = g.createRadialGradient(w / 2, h * 0.52, h * 0.1, w / 2, h * 0.52, Math.max(w, h) * 0.75); lit.addColorStop(0, 'rgba(255,244,200,.2)'); lit.addColorStop(0.5, 'rgba(0,0,0,0)'); lit.addColorStop(1, 'rgba(8,16,6,.6)');
        g.fillStyle = lit; g.fillRect(0, 0, w, h);
      };
    };
    const thumb = () => {
      const box = F.body.querySelector('.bt-thumb[data-thumb]'), m = Battle.match; if (!box || !m || box.firstChild) return;
      let cv = M.thumbs.get(m.id);
      if (!cv) {
        try {
          const grid = []; for (let r = 0; r < m.base.rows; r++) grid.push(new Array(m.base.cols).fill(null));
          for (const b of m.base.buildings) grid[b.r][b.c] = { id: b.id };
          const w = Math.max(240, Math.min(520, box.clientWidth || 320)), hgt = Math.round(w * 0.56);
          cv = Engine.thumbnail({ grid, battleDef: m.base.def, ground: thumbGround() }, w, hgt);
          cv.style.width = '100%'; cv.style.height = 'auto';
        } catch (e) { cv = null; }
        M.thumbs.clear(); if (cv) M.thumbs.set(m.id, cv);
      }
      if (cv) box.appendChild(cv);
    };

    // ---------------------------------------------------------- Army
    const renderArmy = () => {
      const q = Battle.queue, town = Battle.townLevel();
      let h = campLine();
      if (q.length) {
        const first = q[0], left = Battle.trainingLeft(), groups = [];
        for (const x of q) { const g = groups[groups.length - 1]; if (g && g.role === x.role) g.n++; else groups.push({ role: x.role, n: 1 }); }
        h += `<div class="bt-queue"><div class="bt-queue-now">${ring(0, 44, 'var(--amber)', portrait(first.role, 30), { until: first.readyAt, total: first.ms })}<div class="bt-queue-main"><span class="tile-lbl">Training ${MIDDOT} ${q.length} to come</span><span class="bt-queue-time num">${countdown(q[q.length - 1].readyAt)}</span></div>` +
          `<button type="button" class="btn am" data-act="finish" title="Finish now">${icon('skip', 14)}<span>Finish</span>${gem(Meta.skipCost(left))}</button></div>` +
          `<div class="bt-queue-list">${groups.slice(0, 12).map((g, i) => `<span class="bt-chip${i ? '' : ' now'}" title="${esc(unitDef(g.role).name)}">${portrait(g.role, 28)}<b class="num">${GLYPH.times}${g.n}</b></span>`).join('')}` +
          `<button type="button" class="btn small ghost" data-act="cancel" title="Take the last one out of the line, for its price back">${icon('close', 12)}<span>Undo last</span></button></div></div>`;
      }
      h += shelf(W('units', 'Units'), esc(`up to level ${R.unitLevelCap[town - 1]} at station level ${town}`));
      h += `<div class="bt-units">`;
      for (const role of Battle.ROLE_IDS) {
        const d = unitDef(role), Rr = BC.ROLES[role], n = Battle.units[role] || 0, lvl = Battle.unitLevel(role), can = Battle.canTrain(role, 1), cost = Battle.unitCost(role);
        h += `<div class="bt-unit" data-role="${role}"><button type="button" class="bt-unit-top" data-info="${role}" aria-label="${esc(d.name)}: more">${portrait(role, 64)}${n ? `<b class="bt-count num">${GLYPH.times}${n}</b>` : ''}${lvlPill(lvl, R.maxUnitLevel)}</button>` +
          `<div class="bt-unit-name">${esc(d.name)}</div><div class="bt-unit-meta micro">${Rr.space} space ${MIDDOT} ${Fmt.ms(Rr.trainSec * 1000)}</div>` +
          `<button type="button" class="btn bt-train${can.ok ? ' primary' : ''}" data-train="${role}"${can.ok ? '' : ' aria-disabled="true"'} title="${esc(can.ok ? W('train', 'Train') : why(can))}"><span>${esc(W('train', 'Train'))}</span>${coin(cost)}</button></div>`;
      }
      h += `</div>` + shelf(W('heroes', 'Heroes'), null);
      for (const id of Battle.HERO_IDS) {
        const x = Battle.hero(id), d = unitDef(id), up = Battle.upgradeInfo(id);
        h += `<div class="bt-hero${x.open ? '' : ' locked'}" data-hero="${id}"><button type="button" class="bt-unit-top" data-info="${id}" aria-label="${esc(d.name)}: more">${portrait(id, 72)}${x.open ? lvlPill(x.lvl, R.maxUnitLevel) : ''}</button>` +
          `<div class="bt-hero-main"><div class="bt-unit-name">${esc(d.name)}</div><div class="bt-hero-title micro">${esc(d.title || '')}</div>` +
          `<div class="bt-hero-ab"><b>${esc(d.abilityName || Fmt.cap(x.ability))}</b> ${esc(ABILITY_TEXT[x.ability] || '')}</div>` +
          (x.open
            ? `<div class="bt-hero-state">${x.ready ? `<span class="chip good" data-shape="up">Ready</span>` : `<span class="chip warn" data-shape="sq">Resting ${MIDDOT} ${countdown(x.restUntil)}</span>`}` +
              (up.max ? `<span class="chip">Top level</span>` : up.locked ? `<span class="micro">Level ${up.next} at station level ${up.locked}</span>` : `<button type="button" class="btn small" data-up="${id}"><span>Level ${up.next}</span>${coin(up.money)}${medal(up.medals)}</button>`) + `</div>`
            : `<div class="bt-hero-state"><span class="chip" data-shape="sq">${icon('lock', 12)} Joins at station level ${x.from}</span></div>`) + `</div></div>`;
      }
      paint(F.body, h, sig, 'army');
    };
    // a unit's or a hero's own sheet: what it does, its numbers, its level, and where it comes from in history
    const infoSheet = id => {
      const hero = Battle.HERO_IDS.includes(id), d = unitDef(id), Rr = BC.ROLES[id], lvl = Battle.unitLevel(id), up = Battle.upgradeInfo(id), i = lvl - 1;
      const row = (a, b) => `<span>${a}</span><span class="num">${b}</span>`;
      const next = k => (!up.max && !up.locked && Rr[k][i + 1] !== Rr[k][i] ? ` <small class="c-good">${GLYPH.arrow || '>'} ${Fmt.n(Rr[k][i + 1])}</small>` : '');
      const html = `<div class="bt-info"><div class="sheet-kicker">${esc(hero ? W('heroes', 'Heroes') : W('units', 'Units'))}</div><h2 class="sheet-title">${esc(d.name)} ${lvlPill(lvl, R.maxUnitLevel)}</h2>` +
        `<div class="bt-info-top">${portrait(id, 112)}<div><p class="bt-info-role">${esc(ROLE_TEXT[id] || '')}</p>${hero ? `<p class="bt-info-ab"><b>${esc(d.abilityName || '')}</b> ${esc(ABILITY_TEXT[Battle.hero(id).ability] || '')}</p>` : ''}</div></div>` +
        `<div class="kv tight bt-stats">${row('Health', Fmt.n(Rr.hp[i]) + next('hp'))}${Rr.heal ? row('Heals', Fmt.n(Rr.heal[i]) + next('heal')) : row('Damage', Fmt.n(Rr.dmg[i]) + next('dmg'))}${row('Reach', rangeWord(Rr.range))}${row('Pace', speedWord(Rr.speed))}` +
        (hero ? '' : `${row('Space in camp', Rr.space)}${row('Trains in', Fmt.ms(Rr.trainSec * 1000))}`) + `</div>` +
        (up.max ? `<p class="bt-note">Top level reached.</p>` : up.locked ? `<p class="bt-note">${icon('lock', 14)}<span>Level ${up.next} opens at station level ${up.locked}.</span></p>`
          : `<div class="bt-up"><span class="tile-lbl">Level ${up.next}</span><span class="bt-up-cost">${coin(up.money)}${medal(up.medals)}</span><button type="button" class="btn primary" data-sheet-up="${id}"><span>Level up</span></button></div>`) +
        learn(d) + `</div>`;
      Overlays.sheet({ id: 'battle-info', hue: 'rose', html, actions: [{ id: 'close', label: 'Close', ghost: true }] });
      const box = $('#sheet .bt-info'); if (box) box.addEventListener('click', e => { const b = e.target.closest('[data-sheet-up]'); if (!b) return; const r = Battle.upgradeUnit(b.dataset.sheetUp); if (r.ok) { ctx.sound.click(); toast(`${unitDef(id).name} is now level ${r.lvl}`, 'good'); infoSheet(id); render(); } else toast(why(r), 'warn'); });
    };
    // "Learn more": the history note and where it comes from
    const learn = d => (d.note ? `<details class="bt-learn"><summary>Learn more</summary><p>${esc(d.note)}</p>${/^https?:\/\//.test(d.source || '') ? `<a class="linkish" href="${esc(d.source)}" target="_blank" rel="noopener noreferrer">Source: ${esc(new URL(d.source).hostname.replace(/^www\./, ''))}</a>` : ''}</details>` : '');

    // ---------------------------------------------------------- Defences
    const renderDefences = () => {
      const counts = Battle.defCounts(), here = Battle.levelOf(), s = ctx.state(), away = Battle.baseSector() !== s.sector;
      let h = '';
      if (here < 2) h += `<p class="bt-note">${icon('info', 14)}<span>Defences open at station level 2. This station is level ${here}.</span></p>`;
      else if (away) h += `<p class="bt-note">${icon('info', 14)}<span>Rivals meet your largest station. What you place here guards this one when it has grown to level ${R.battleFrom}.</span></p>`;
      const sel = M.sel && Battle.pieceAt(M.sel.r, M.sel.c);
      if (sel) h += pieceCard(sel);
      else if (M.placing) h += `<div class="bt-mode"><span class="bt-mode-ic">${defPortrait(M.placing, 1, 40)}</span><div class="bt-mode-main"><b>${esc(defDef(M.placing).name)}</b><span class="micro">Tap a lit cell in the station. ${Math.max(0, Battle.defLimit(M.placing) - counts[M.placing])} left.</span></div><button type="button" class="btn" data-act="done"><span>Done</span></button></div>`;
      else h += `<p class="bt-hint micro">Pick a piece, then tap an open cell of your plot. Tap a piece that stands in the station to move, raise or remove it.</p>`;
      h += `<div class="bt-defs">`;
      for (const id of Battle.DEF_IDS) {
        const d = defDef(id), n = counts[id], lim = Battle.defLimit(id), cost = Battle.defCost(id, 1), left = lim - n, on = M.placing === id;
        const from = left <= 0 && lim === 0 ? R.defCount[id].findIndex(x => x > 0) + 1 : 0;
        h += `<div class="bt-def${on ? ' on' : ''}${lim ? '' : ' locked'}" data-def="${id}"><button type="button" class="bt-unit-top" data-definfo="${id}" aria-label="${esc(d.name)}: more">${defPortrait(id, Math.min(3, Battle.defLevelCap()), 60)}</button>` +
          `<div class="bt-def-main"><div class="bt-unit-name">${esc(d.name)} <span class="bt-def-count num${left <= 0 ? ' full' : ''}">${n} / ${lim}</span></div><div class="bt-def-text micro">${esc(DEF_TEXT[id])}</div></div>` +
          (lim ? `<button type="button" class="btn${on ? ' active' : left > 0 ? ' primary' : ''} bt-place" data-place="${id}"${left > 0 ? '' : ' aria-disabled="true"'}><span>${on ? 'Placing' : 'Place'}</span>${coin(cost)}</button>` : `<span class="chip" data-shape="sq">${icon('lock', 12)} Station level ${from}</span>`) + `</div>`;
      }
      h += `</div>`;
      paint(F.body, h, sig, 'def');
    };
    const pieceCard = d => {
      const def = defDef(d.id), up = Battle.defUpgradeInfo(M.sel.r, M.sel.c), D = BC.DEFENCES[d.id], i = d.lvl - 1;
      const facts = [D.hp ? `Health ${Fmt.n(D.hp[i])}` : '', D.dmg ? `Damage ${Fmt.n(D.dmg[i])}` : '', D.range ? `Reach ${rangeWord(D.range)}` : '', D.n ? `${D.n[i]} defenders` : ''].filter(Boolean).join(` ${MIDDOT} `);
      return `<div class="bt-piece"><div class="bt-piece-top">${defPortrait(d.id, d.lvl, 64)}<div class="bt-def-main"><div class="bt-unit-name">${esc(def.name)} ${lvlPill(d.lvl, R.maxDefLevel)}</div><div class="bt-def-text micro">${esc(facts)}</div>` +
        `<div class="bt-def-text micro">${M.moving ? 'Tap a lit cell to move it there.' : esc(DEF_TEXT[d.id])}</div></div></div>` +
        `<div class="bt-actions three">${up.max ? `<span class="chip">Top level</span>` : up.locked ? `<span class="chip" data-shape="sq">${icon('lock', 12)} Level ${up.next} at station level ${up.locked}</span>` : `<button type="button" class="btn primary" data-act="up-def"><span>Level ${up.next}</span>${coin(up.money)}</button>`}` +
        `<button type="button" class="btn${M.moving ? ' active' : ''}" data-act="move-def"><span>${M.moving ? 'Moving' : 'Move'}</span></button>` +
        `<button type="button" class="btn danger" data-act="remove-def"><span>Remove</span>${coin(Battle.defRefund(d))}</button>` +
        `<button type="button" class="btn ghost" data-act="done"><span>Done</span></button></div></div>`;
    };
    const defSheet = id => {
      const d = defDef(id), D = BC.DEFENCES[id], row = (a, b) => `<span>${a}</span><span class="num">${b}</span>`, lv = k => D[k].map(v => Fmt.n(v)).join(' / ');
      const html = `<div class="bt-info"><div class="sheet-kicker">${esc(W('defences', 'Defences'))}</div><h2 class="sheet-title">${esc(d.name)}</h2>` +
        `<div class="bt-info-top">${defPortrait(id, Math.min(3, Battle.defLevelCap()), 112)}<div><p class="bt-info-role">${esc(DEF_TEXT[id])}</p></div></div>` +
        `<div class="kv tight bt-stats">${row('Levels', '1 / 2 / 3')}${D.hp ? row('Health', lv('hp')) : ''}${D.dmg ? row('Damage', lv('dmg')) : ''}${D.range ? row('Reach', rangeWord(D.range)) : ''}${D.n ? row('Defenders', D.n.join(' / ')) : ''}${row('At this station level', `${Battle.defLimit(id)} at most`)}</div>${learn(d)}</div>`;
      Overlays.sheet({ id: 'battle-info', hue: 'rose', html, actions: [{ id: 'close', label: 'Close', ghost: true }] });
    };

    // ---------------------------------------------------------- League
    const renderLeague = () => {
      const st = Battle.state, lg = Battle.league(), D = Battle.daily(), rw = Battle.rewards(), signed = Battle.signedIn();
      let h = crest();
      h += `<div class="tiles bt-tiles"><div class="tile"><span class="tile-lbl">${esc(W('season', 'Season'))} ends in</span><span class="tile-val num">${countdown(Battle.seasonEnd())}</span></div>` +
        `<div class="tile"><span class="tile-lbl">Attacks won</span><span class="tile-val num c-good">${Fmt.n(st.wins)} <small>/ ${Fmt.n(st.wins + st.losses)}</small></span></div>` +
        `<div class="tile"><span class="tile-lbl">Best</span><span class="tile-val num c-amber">${Fmt.n(st.best)}</span></div>` +
        `<div class="tile"><span class="tile-lbl">Raids held off</span><span class="tile-val num">${Fmt.n(st.defWins)} <small>/ ${Fmt.n(st.defWins + st.defLosses)}</small></span></div>` +
        `<div class="tile"><span class="tile-lbl">Wins in a row</span><span class="tile-val num">${Fmt.n(Battle.streak().n)}</span></div>` +
        `<div class="tile"><span class="tile-lbl">Longest run</span><span class="tile-val num c-amber">${Fmt.n(Battle.streak().best)}</span></div></div>`;
      h += `<div class="bt-daily"><div class="bt-daily-main"><span class="tile-lbl">Today's ${esc(W('stars', 'Stars').toLowerCase())}</span><div class="bt-daily-stars">${[1, 2, 3, 4, 5].map(i => `<svg viewBox="0 0 24 24" width="18" height="18" class="${i <= D.stars ? 'on' : ''}" aria-hidden="true"><path d="${STAR}"/></svg>`).join('')}</div></div>` +
        `<span class="bt-daily-pay${D.bonus ? ' done' : ''}">${D.bonus ? icon('check', 14) : ''}${gem(D.am)}</span><span class="bt-daily-pay${D.chest ? ' done' : ''}" title="The first three-star win of the day">${D.chest ? icon('check', 14) : stars(3, 10)}${medal(D.chestMedals)}</span></div>`;
      if (rw.length) {
        h += shelf(W('rewards', 'Rewards'), `<span class="c-amber">${rw.length} to claim</span>`);
        for (const r of rw) {
          const L = leagueOf(r.league);
          h += `<div class="bt-reward">${badge(L, 40)}<div class="bt-def-main"><div class="bt-unit-name">${r.kind === 'season' ? `${esc(W('season', 'Season'))} ${esc(r.season || '')}` : `${esc(L.name)} reached`}</div><div class="bt-reward-pay">${r.am ? gem(r.am) : ''}${r.medals ? medal(r.medals) : ''}${r.pack ? `<span class="micro">and a theme pack, when packs arrive</span>` : ''}</div></div>` +
            `<button type="button" class="btn big primary" data-claim="${esc(r.id)}">${icon('collect', 16)}<span>Claim</span></button></div>`;
        }
      }
      h += shelf('Leagues', null) + `<div class="bt-ladder">${R.leagues.map(L => `<div class="bt-rung${L.id === lg.id ? ' here' : Battle.state.best >= L.floor ? ' seen' : ''}">${badge({ id: L.id, name: L.name, tier: 0 }, 30)}<span class="bt-rung-name">${esc(L.name)}</span><span class="num micro">${Fmt.n(L.floor)}</span></div>`).join('')}</div>`;
      // Where no account can be had (the App Store app has no sign-in yet, account.js) the rivals are the game's own:
      // no leaderboard and no word of signing in.
      const canSign = typeof Account !== 'undefined' && Account && Account.available;
      if (signed || canSign) h += shelf(W('leaderboard', 'Leaderboard'), null);
      if (!signed) {
        if (canSign) h += `<div class="bt-invite">${glyph('trophy', 28)}<div class="bt-def-main"><div class="bt-unit-name">Meet real rivals</div><div class="bt-def-text micro">Sign in to carry these ${esc(W('trophies', 'Trophies').toLowerCase())} to your account, face other players' stations and take a place on the ${esc(W('leaderboard', 'Leaderboard'))}.</div></div>` +
          `<button type="button" class="btn big primary" data-act="signin"><span>Sign in</span></button></div>`;
      } else if (!M.board) h += `<p class="idle">Reading the ${esc(W('leaderboard', 'Leaderboard').toLowerCase())}</p>`;
      else {
        const B = M.board, mine = i => !!B.me && B.me.place === i + 1, flags = B.top.some((x, i) => x.real && !mine(i));
        h += `<ol class="bt-board">${B.top.slice(0, 100).map((x, i) => `<li class="${mine(i) ? 'me' : ''}"><span class="bt-rank num">${i + 1}</span><span class="bt-board-name">${esc(x.name)}</span><span class="micro">${esc(x.league)}</span>${troph(x.trophies)}${!flags ? '' : x.real && !mine(i) ? flag('board', i) : flagGap}</li>`).join('')}</ol>` +
          (B.me && B.me.place > B.top.length ? `<div class="bt-board-me"><span class="bt-rank num">${Fmt.n(B.me.place)}</span><span class="bt-board-name">Your station</span>${troph(B.me.trophies)}</div>` : '') +
          (B.top.length ? '' : `<p class="idle">Nobody is on the list yet. Win a battle and be the first.</p>`);
      }
      paint(F.body, h, sig, 'league');
    };
    const askBoard = () => { if (!Battle.signedIn() || Date.now() - M.boardAsked < 30e3) return; M.boardAsked = Date.now(); Battle.refresh(); Battle.leaderboard().then(b => { if (b) { M.board = b; if (M.tab === 'league') render(); } }); };

    // ---------------------------------------------------------- Log
    const renderLog = () => {
      const list = Battle.log();
      let h = '';
      if (!list.length) h += `<div class="bt-seek"><div class="bt-seek-art">${glyph('replay', 40)}</div><p class="bt-seek-text">Every attack you make and every raid on your station is written here, with a replay to watch.</p></div>`;
      for (const e of list) {
        const def = e.kind === 'defence', good = def ? e.stars === 0 : e.stars > 0, flagged = !!e.real && Battle.canReport({ kind: 'log', id: e.id });
        const fresh = def && Battle.isNew(e.id), rev = def && Battle.canRevenge(e), play = !!(e.replay || e.server != null);
        h += `<div class="bt-log ${good ? 'good' : 'bad'}${flagged ? ' flagged' : ''}${rev && play ? ' two' : ''}"><i class="spine"></i><span class="bt-log-ic">${glyph(def ? 'shield' : 'battle', 20)}</span>` +
          `<div class="bt-def-main"><div class="bt-unit-name">${esc(e.name || '')}${fresh ? ' <span class="bt-new">New</span>' : ''}</div><div class="bt-log-sub micro">${def ? 'Raided your station' : 'You attacked'} ${MIDDOT} ${esc(Fmt.ago ? Fmt.ago(Date.now() - e.at) : ago(e.at))}</div>` +
          `<div class="bt-log-row">${stars(e.stars, 14)}<span class="num micro">${e.pct}%</span>${troph(e.delta || 0, true)}${e.loot && e.loot.money ? coin(e.loot.money) : ''}${e.loot && e.loot.medals ? medal(e.loot.medals) : ''}</div></div>` +
          (rev && play ? '<div class="bt-log-acts">' : '') +
          (rev ? `<button type="button" class="btn primary bt-rev" data-revenge="${esc(e.id)}"${M.busy ? ' disabled' : ''}>${glyph('revenge', 14)}<span>Revenge</span></button>` : '') +
          (play ? `<button type="button" class="btn" data-replay="${esc(e.id)}">${glyph('replay', 14)}<span>${esc(W('replay', 'Replay'))}</span></button>` : '') +
          (rev && play ? '</div>' : '') +
          (flagged ? flag('log', e.id) : '') + `</div>`;
      }
      paint(F.body, h, sig, 'log');
    };
    const ago = at => { const m = Math.max(0, Math.round((Date.now() - at) / 60000)); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };

    const render = () => {
      head();
      if (M.tab === 'army') renderArmy(); else if (M.tab === 'defences') renderDefences(); else if (M.tab === 'league') renderLeague(); else if (M.tab === 'log') renderLog(); else renderAttack();
      tickTimers(F.body);
      strip();
    };

    // ---------------------------------------------------------- what the buttons do
    const busy = async fn => { if (M.busy) return; M.busy = true; render(); try { await fn(); } finally { M.busy = false; sig.attack = ''; render(); } };
    if (F.tabs) F.tabs.addEventListener('click', e => { const b = e.target.closest('.ptab'); if (b) { setTab(b.dataset.tab); ctx.sound.click(); } });
    F.body.addEventListener('click', e => {
      const t = sel => e.target.closest(sel);
      let b;
      if ((b = t('[data-tabgo]'))) { setTab(b.dataset.tabgo); return; }
      if ((b = t('[data-info]'))) { infoSheet(b.dataset.info); return; }
      if ((b = t('[data-definfo]'))) { defSheet(b.dataset.definfo); return; }
      if ((b = t('[data-train]'))) { const r = Battle.train(b.dataset.train, e.shiftKey ? 5 : 1); if (r.ok) ctx.sound.click(); else { toast(why(r), 'warn'); ctx.sound.error(); } render(); return; }
      if ((b = t('[data-up]'))) { const r = Battle.upgradeUnit(b.dataset.up); if (r.ok) { ctx.sound.click(); toast(`${unitDef(b.dataset.up).name} is now level ${r.lvl}`, 'good'); } else toast(why(r), 'warn'); render(); return; }
      if ((b = t('[data-place]'))) { const id = b.dataset.place; if (b.getAttribute('aria-disabled')) { toast(why({ why: 'count' }), 'warn'); return; } M.placing = M.placing === id ? null : id; M.sel = null; M.moving = false; ctx.sound.click(); syncMode(); if (M.placing && ctx.ui.phone) ctx.ui.setPeek(true); render(); return; }
      if ((b = t('[data-claim]'))) { claim(b.dataset.claim, b); return; }
      if ((b = t('[data-report]'))) { askReport(b.dataset.report, b.dataset.id); return; }
      if ((b = t('[data-revenge]'))) { askRevenge(b.dataset.revenge); return; }
      if ((b = t('[data-replay]'))) { const entry = Battle.log().find(x => x.id === b.dataset.replay); if (entry) Battle.watch(entry).then(r => { if (!r.ok) toast(r.why === 'gone' ? 'That replay is no longer kept' : why(r), 'warn'); }); return; }
      if ((b = t('[data-act]'))) act(b.dataset.act, b);
    });
    const act = (a, btn) => {
      if (a === 'find' || a === 'next') busy(async () => { const r = await Battle.find({ next: a === 'next' }); if (!r.ok) toast(why(r), 'warn'); else ctx.sound.click(); });
      else if (a === 'attack') { const c = Battle.canAttack(); if (!c.ok) { toast(why(c), 'warn'); if (c.why === 'expired') act('find'); return; } Battle.attack().then(r => { if (!r.ok) toast(why(r), 'warn'); }); }
      else if (a === 'finish') { const r = Battle.finishTraining(); if (!r.ok) toast(r.why === 'am' ? 'Not enough Antimatter' : why(r), 'warn'); else ctx.sound.click(); render(); }
      else if (a === 'cancel') { const r = Battle.cancelTraining(Battle.queue.length - 1); if (r.ok) ctx.sound.click(); render(); }
      else if (a === 'signin') { if (typeof Account !== 'undefined' && Account && typeof Account.signIn === 'function') Account.signIn(); else if (M.ui && typeof M.ui.openPortal === 'function') M.ui.openPortal('login'); }   /*ps*/ // Port Solace: the account sheet
      else defAct(a);
    };
    // One tap on the flag, one short question, and the name is gone for this player; the service keeps the report for
    // us to look at. The other player is never told.
    const askReport = (kind, id) => {
      const what = kind === 'board' ? { kind, i: Number(id) } : kind === 'log' ? { kind, id } : { kind: 'rival' }, name = Battle.reportName(what);
      if (name == null) return;
      Overlays.confirm(`${REPORT}?`, `<b>${esc(name)}</b> will be sent to us to look at, and you will not be shown this player's station name again. The other player is not told.`, null, { yes: 'Report', tag: W('battle', 'Battle') }).then(yes => {
        if (!yes) return;
        Battle.report(what).then(r => {
          if (r.ok) toast('Reported. You will not be shown that name again.', 'good');
          else if (r.why === 'gone') toast('That name is no longer shown to anyone.', '');
          else toast(r.why === 'limit' ? 'You have sent many reports today. Try again tomorrow.' : 'The report could not be sent. Try again in a moment.', 'warn');
          M.boardAsked = 0;                                       // the leaderboard is read again: the same player's line there follows
          if (M.tab === 'league') askBoard();
          sig.attack = ''; render();
        });
      });
    };
    // Revenge: the raider's station is put on the Attack tab like any rival (look it over, then attack; Next gives it up)
    const askRevenge = id => {
      const entry = Battle.log().find(x => x.id === id); if (!entry) return;
      busy(async () => {
        const r = await Battle.revenge(entry);
        if (r.ok) { ctx.sound.click(); setTab('attack'); return; }
        toast(r.why === 'shielded' ? `That station is under a shield${r.until > Date.now() ? ` for another ${Fmt.ms(r.until - Date.now())}` : ''}. Try again later.` : why(r), 'warn');
      });
    };
    const claim = (id, btn) => {
      Battle.claim(id).then(r => {
        if (!r.ok) { toast('That reward could not be claimed just now', 'warn'); return; }
        const L = leagueOf(r.league);
        ctx.ui.celebrate('battle-reward', { kicker: W('rewards', 'Rewards'), title: L.name, sub: r.reward.medals ? `${Fmt.n(r.reward.medals)} ${W('medals', 'Medals').toLowerCase()}` : '', reward: r.reward.am ? { am: r.reward.am } : null, hue: 'am' });
        if (r.reward.am && !r.viaGift) Overlays.fly(btn, ctx.ui.anchor('am'), { n: 6, icon: 'am', hue: 'am', onHit: () => ctx.ui.anchorHit('am') });
        render();
      });
    };

    render();
    syncMode();
    if (M.tab === 'league') askBoard();
    if (Battle.signedIn()) Battle.refresh();
    M.render = render; M.setTab = setTab;
    return { update: render, destroy() { const log = M.tab === 'log'; M.render = null; M.setTab = null; endEdit(); syncMode(true); if (log) Battle.seenLog(); }, setTab };
  }

  // ---------------------------------------------------------------- defences on the town: the mode, the taps, the strip
  const editing = () => !!M.ui && M.ui.panel === 'battle' && M.tab === 'defences' && !!M.render;
  function endEdit() { M.placing = null; M.sel = null; M.moving = false; }
  function syncMode(off) {
    const on = !off && editing();
    if (typeof BattleTown !== 'undefined') BattleTown.setMode(on ? { id: M.placing, sel: M.sel, moving: M.moving } : null);
    document.body.toggleAttribute('data-bt-edit', on && !!(M.placing || M.sel));
    strip();
  }
  function defAct(a) {
    const s = M.sel;
    if (a === 'done') { const peek = M.ui && M.ui.phone; endEdit(); if (peek) M.ui.setPeek(false); }
    else if (!s) return;
    else if (a === 'up-def') { const r = Battle.upgradeDef(s.r, s.c); if (r.ok) { Sound.click(); EngineAdapter.fx('pulse', s.r, s.c, 'ivory'); } else toast(why(r), 'warn'); }
    else if (a === 'move-def') M.moving = !M.moving;
    else if (a === 'remove-def') { const r = Battle.removeDef(s.r, s.c); if (r.ok) { Sound.click(); M.sel = null; M.moving = false; } }
    syncMode(); if (M.render) M.render();
  }
  // hud.js hands every tap on a cell here first. True when the tap was about a defence piece.
  function cellClick(d) {
    if (!d || !Battle.unlocked() || typeof BattleTown === 'undefined') return false;
    const cell = BattleTown.cellAtScreen(d.x, d.y), ui = M.ui;
    if (!editing()) {
      if (!cell || !ui || EngineAdapter.placing() || !Battle.pieceAt(cell.r, cell.c)) return false;
      const s = Sim.state; if (s.grid[d.r] && s.grid[d.r][d.c]) return false;        // a building's picture was tapped: that is a tap on the building
      M.tab = 'defences'; M.sel = cell; M.placing = null; M.moving = false;
      if (ui.panel === 'battle' && M.setTab) M.setTab('defences'); else ui.openPanel('battle');
      syncMode(); if (M.render) M.render();
      return true;
    }
    if (!cell) return true;
    const piece = Battle.pieceAt(cell.r, cell.c);
    if (M.moving && M.sel) {
      const r = Battle.moveDef(M.sel.r, M.sel.c, cell.r, cell.c);
      if (r.ok) { M.sel = cell; M.moving = false; Sound.click(); } else { toast(why(r), 'warn'); Sound.error(); }
    } else if (piece) { M.sel = cell; M.placing = null; M.moving = false; Sound.click(); }
    else if (M.placing) {
      const id = M.placing, r = Battle.placeDef(id, cell.r, cell.c);
      if (r.ok) { Sound.click(); EngineAdapter.fx('pulse', cell.r, cell.c, 'ivory'); if (Battle.defCounts()[id] >= Battle.defLimit(id) || Sim.state.credits < Battle.defCost(id, 1)) M.placing = null; }
      else { toast(why(r), 'warn'); Sound.error(); if (r.why === 'count' || r.why === 'money') M.placing = null; }
    } else M.sel = null;
    if (!M.placing && !M.sel && ui && ui.phone) ui.setPeek(false);
    if (typeof BattleTown !== 'undefined' && BattleTown.setHover) BattleTown.setHover(null);   // the cell under the pointer has just changed: the next move draws it afresh
    syncMode(); if (M.render) M.render();
    return true;
  }
  // phones: the sheet drops to its handle while the town is being tapped, so what is going on and the way out sit in
  // a strip above it
  function strip() {
    const el = $('#bt-strip'); if (!el) return;
    const on = editing() && !!(M.placing || M.sel) && !!M.ui && M.ui.phone;
    if (!on) { if (!el.hidden) el.hidden = true; return; }
    const sel = M.sel && Battle.pieceAt(M.sel.r, M.sel.c);
    let h;
    if (sel) {
      const up = Battle.defUpgradeInfo(M.sel.r, M.sel.c);
      h = `<span class="bt-strip-name">${esc(defDef(sel.id).name)} ${lvlPill(sel.lvl, R.maxDefLevel)}</span>` +
        (up.max || up.locked ? '' : `<button type="button" class="btn primary" data-act="up-def"><span>Lv ${up.next}</span>${coin(up.money)}</button>`) +
        `<button type="button" class="btn${M.moving ? ' active' : ''}" data-act="move-def"><span>Move</span></button><button type="button" class="btn danger" data-act="remove-def"><span>Remove</span></button><button type="button" class="btn ghost" data-act="done"><span>Done</span></button>`;
    } else {
      const left = Math.max(0, Battle.defLimit(M.placing) - Battle.defCounts()[M.placing]);
      h = `<span class="bt-strip-name">${esc(defDef(M.placing).name)} <small>${left} left</small></span><span class="bt-strip-hint">Tap a lit cell</span>${coin(Battle.defCost(M.placing, 1))}<button type="button" class="btn" data-act="done"><span>Done</span></button>`;
    }
    if (el._h !== h) { el._h = h; el.innerHTML = h; }
    el.hidden = false;
  }

  // ---------------------------------------------------------------- the HUD: the rail button, More, the key, results and promotions
  function hudBadge() { if (!Battle.unlocked()) return { n: 0, cls: '' }; const n = Battle.rewards().length + Battle.unseen(); return { n: n || 0, cls: 'amber' }; }
  function syncUnlock(ui) {
    const on = Battle.unlocked();
    if (document.body.hasAttribute('data-battle') !== on) document.body.toggleAttribute('data-battle', on);
    const i = MORE_PANELS.indexOf('battle');
    if (on && i < 0) MORE_PANELS.unshift('battle'); else if (!on && i >= 0) MORE_PANELS.splice(i, 1);
    const b = $('.rail-btn[data-panel="battle"] .rail-badge'), v = hudBadge();
    if (b) { const txt = v.n ? String(v.n) : ''; b.className = 'rail-badge' + (v.cls ? ' ' + v.cls : ''); if (b.textContent !== txt) b.textContent = txt; b.hidden = !v.n; }
  }
  function onResult(ui, d) {
    if (d.cancelled) return;
    if (d.refused) { ui.toast(`The battle with ${d.name} could not be counted. Your army is back in camp.`, 'warn', { chip: W('battle', 'Battle'), ms: 8000 }); return; }
    if (d.waiting) { ui.toast('The result will be sent as soon as the service can be reached. Nothing is lost.', 'warn', { chip: W('battle', 'Battle'), ms: 7000 }); return; }
    const won = d.stars >= 1, T = W('trophies', 'Trophies').toLowerCase();
    const said = typeof window.BattleView === 'object' && !!window.BattleView && typeof window.BattleView.showOutcome === 'function';   // the fight screen's own result card has said it
    if (said) { if (won && d.loot.money && !d.viaGift) ui.anchorHit('credits'); }
    else if (won) {
      const extra = [d.loot.medals ? `${Fmt.n(d.loot.medals + (d.chest || 0))} ${W('medals', 'Medals').toLowerCase()}` : '', d.starBonus ? `star bonus` : ''].filter(Boolean).join(` ${MIDDOT} `);
      ui.celebrate('battle', { kicker: `${W('victory', 'Victory')} ${MIDDOT} ${d.name}`, title: `${'★'.repeat(d.stars)}${'☆'.repeat(3 - d.stars)}  +${d.delta} ${T}`, sub: extra, reward: { credits: d.loot.money || 0, am: d.starBonus || 0 }, hue: 'amber' });
      if (d.loot.money && !d.viaGift) { const from = $('#panel') || $('#rail'); Overlays.fly(from, ui.anchor('credits'), { n: 8, icon: 'credits', hue: 'amber', onHit: () => ui.anchorHit('credits') }); }
    } else ui.toast(`${W('defeat', 'Defeat')} at ${d.name}: ${d.delta} ${T}`, 'bad', { chip: W('battle', 'Battle'), ms: 6000 });
    if (d.promoted) ui.celebrate('battle-league', { kicker: W('league', 'League'), title: d.league.name, sub: d.reached && d.reached.length ? 'A reward is waiting in the League tab' : '', hue: 'am' });
  }
  function installHud(ui) {
    M.ui = ui;
    const def = PANEL_DEFS.find(p => p.id === 'battle');
    if (def && def.key) KEY_PANEL[def.key.toLowerCase()] = 'battle';
    document.body.insertAdjacentHTML('beforeend', '<div id="bt-strip" class="glass" hidden></div>');
    $('#bt-strip').addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b) defAct(b.dataset.act); });
    // a mouse over the town while a piece is being placed or moved: its ghost on the cell under the pointer
    const world = $('#world');
    if (world && typeof BattleTown !== 'undefined' && BattleTown.setHover) {
      world.addEventListener('pointermove', e => {
        if (e.pointerType !== 'mouse' || !editing() || !(M.placing || (M.moving && M.sel))) { BattleTown.setHover(null); return; }
        const r = world.getBoundingClientRect(), cell = BattleTown.cellAtScreen(e.clientX - r.left, e.clientY - r.top);
        if (!cell) { BattleTown.setHover(null); return; }
        const d = M.placing ? { id: M.placing, lvl: 1 } : Battle.pieceAt(M.sel.r, M.sel.c);
        if (!d) { BattleTown.setHover(null); return; }
        BattleTown.setHover({ r: cell.r, c: cell.c, id: d.id, lvl: d.lvl, ok: M.placing ? Battle.canPlaceDef(M.placing, cell.r, cell.c).ok : Battle.canStandDef(cell.r, cell.c) });
      });
      world.addEventListener('pointerleave', () => BattleTown.setHover(null));
    }
    const badgeFor = ui.badgeFor;
    ui.badgeFor = function (id) { return id === 'battle' ? hudBadge() : badgeFor.call(this, id); };
    const keysOf = Overlays.keys;
    Overlays.keys = function () { keysOf.call(this); const g = $('#sheet .key-grid'); if (g && def && def.key && Battle.unlocked()) g.insertAdjacentHTML('beforeend', `<div class="key-row"><kbd>${esc(def.key)}</kbd><span>${esc(def.label)}</span></div>`); };
    const openPanel = ui.openPanel;
    ui.openPanel = function (id) { if (id === 'battle' && !Battle.unlocked()) return; return openPanel.call(this, id); };
    Sim.on('battle', d => {
      if (!d) return;
      if (d.kind === 'unlocked' && ui.started) { syncUnlock(ui); ui.toast(`${W('battles', 'Battles')} are open: raise an army and raid a rival station`, 'gold', { chip: W('battle', 'Battle'), ms: 9000, action: { label: 'Open', fn: () => ui.openPanel('battle') } }); const b = $('.rail-btn[data-panel="battle"]'); if (b) b.classList.add('pulse'); }
      else if (d.kind === 'result') onResult(ui, d);
      else if (d.kind === 'raided' && ui.started) { const e = d.entry; ui.toast(e.stars ? `${e.name} raided your station: ${e.delta} ${W('trophies', 'Trophies').toLowerCase()}. Nothing was taken.` : `Your defences held against ${e.name}: +${e.delta} ${W('trophies', 'Trophies').toLowerCase()}`, e.stars ? 'warn' : 'good', { chip: W('battle', 'Battle'), ms: 8000, action: { label: W('replay', 'Replay'), fn: () => Battle.watch(e) } }); }
      else if (d.kind === 'away' && ui.started && ui.panel !== 'battle') {
        const T = W('trophies', 'Trophies').toLowerCase(), sign = d.delta > 0 ? '+' : d.delta < 0 ? GLYPH.minus : '';
        const what = d.n === 1 ? (d.lost ? 'Your station was raided while you were away' : 'Your defences held off a raid while you were away') : `${d.n} raids on your station while you were away: ${d.held} held off`;
        ui.toast(`${what}. ${sign}${Fmt.n(Math.abs(d.delta))} ${T}. Nothing was taken.${d.revenge ? ' You can take revenge.' : ''}`, d.lost ? 'warn' : 'good', { chip: W('battle', 'Battle'), ms: 10000, action: { label: W('log', 'Log'), fn: () => BattlePanel.open('log') } });
      }
      else if (d.kind === 'trained' && ui.started && !Battle.queue.length && ui.panel !== 'battle') ui.toast(`Your ${W('army', 'Army').toLowerCase()} is trained and waiting`, 'good', { chip: W('battle', 'Battle'), action: { label: 'Open', fn: () => ui.openPanel('battle') } });
      else if (d.kind === 'spoils' && ui.started) ui.toast(`${W('loot', 'Loot')} from your battle has arrived`, 'good', { chip: W('battle', 'Battle') });
      syncUnlock(ui);
      if (ui.panel === 'battle' && M.render) M.render();
    });
    Sim.on('levelup', () => syncUnlock(ui));
    Sim.on('sector', () => { endEdit(); syncUnlock(ui); syncMode(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && (M.placing || M.sel || M.moving) && editing() && !Overlays.anyOpen()) { e.stopPropagation(); defAct('done'); } }, true);
    syncUnlock(ui);
    setInterval(() => syncUnlock(ui), 3000);
  }

  // the panel joins the registry here, before hud.js reads it for the rail and the key letters
  const key = (typeof GAME_INFO !== 'undefined' && GAME_INFO && GAME_INFO.keys && GAME_INFO.keys.battle) || 'X';
  const at = PANEL_DEFS.findIndex(p => p.id === 'store');
  PANEL_DEFS.splice(at < 0 ? PANEL_DEFS.length : at, 0, { id: 'battle', label: W('battle', 'Battle'), icon: 'battle', key, hue: 'rose', battle: true });
  Panels.battle = panel;
  if (typeof ICONS !== 'undefined' && ICONS && !ICONS.battle) ICONS.battle = { d: G.battle };

  return { installHud, cellClick, badge: hudBadge, open(tab) { if (!M.ui) return; if (tab) M.tab = tab; M.ui.openPanel('battle'); if (tab && M.setTab) M.setTab(tab); }, get state() { return M; } };
})();
