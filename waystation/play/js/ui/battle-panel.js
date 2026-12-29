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
// Exports (global): BattlePanel { installHud(ui), cellClick(d), open(tab), badge(), buildShelf(), buildJump(), buildClick(e), place(id) }
// ============================================================
'use strict';

const BattlePanel = (() => {
  if (typeof Battle === 'undefined' || !Battle.on) return { installHud() { }, cellClick() { return false; }, open() { }, badge() { return { n: 0, cls: '' }; }, buildShelf() { return ''; }, buildJump() { return ''; }, buildClick() { return false; }, place() { } };
  const BC = BattleCore, R = BC.rules, W = Battle.word, MIDDOT = GLYPH.mid;
  // A player's emblem (emblem.js) beside a name in the league and on the rival card. The service sends no account ids
  // to other players, so a rival's emblem is Emblem.forPlayer worked out from the station name it shows (the same on every
  // device); the player's own rows show their own choice. Nothing when emblem.js is not loaded.
  const emb = (key, size, own) => {
    if (typeof Emblem === 'undefined') return '';
    const e = own && M.ui && typeof M.ui.emblem === 'function' ? M.ui.emblem() : Emblem.forPlayer(String(key || ''));
    return e ? `<span class="bt-emb">${Emblem.svg(e, size)}</span>` : '';
  };
  const M = { tab: 'attack', placing: null, sel: null, moving: false, busy: false, board: null, boardAsked: 0, thumbs: new Map(), ui: null, proposal: null, pick: false, last: null, whyNot: null, shown: null };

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
  // what to send it for, and what stops it: read off its row in BattleCore.ROLES (who it goes for, its reach, health, pace)
  const BEST_USE = {
    line: 'filling out any assault. Send plenty of them together.',
    ranged: 'shooting down turrets and guards from behind a barrier or a shield.',
    shield: 'going in first, so the turrets fire at it and not at the rest of the crew.',
    raider: 'grabbing stores fast.',
    breaker: 'opening a gap for the rest of the crew.',
    cavalry: 'jumping the barriers to reach the big guns behind them.',
    siege: 'knocking out modules that stand close together.',
    healer: 'keeping your shields and heroes standing in a long fight.',
    hero1: 'leading the main assault, with the rest of the crew close by.',
    hero2: 'hitting from behind your front line. Use the ability where modules stand close together.',
  };
  const WEAK = {
    line: 'big guns, which hit a whole group at once.',
    ranged: 'turrets and anyone who gets close. It has little health.',
    shield: 'jobs that need speed. It moves and hits slowly.',
    raider: 'turrets, it ignores them.',
    breaker: 'everything but barriers. Its other blows are light.',
    cavalry: 'several turrets at once. It takes a lot of camp space, so losing one hurts.',
    siege: 'guards. It cannot hit people, so keep others near it.',
    healer: 'being alone. It cannot fight at all.',
    hero1: 'many turrets firing at once.',
    hero2: 'being caught at the front. It has less health than your other hero.',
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
  // ---------------------------------------------------------------- see it in action: one tiny scripted scene a role
  // Played on the info sheet by BattleView's demo mode through the real core, so what is shown is what the rules do.
  // s: what stands [id, row, col]; d: who is sent in [tick, role, row, col] (cells of the little fort; below 0 is the
  // field outside it); a: the tick the hero uses the ability; loop: ticks before it starts again. Rows run down to the
  // left of the picture and columns down to the right, so a march from high row, low col to low row, high col crosses
  // it from left to right. tools/troop-demo-check.mjs plays every scene at every level and proves its event happens.
  /*demos*/
  const DEMOS = {
    line: { loop: 120, s: [['guard', 1, 4], ['hub', 0, 6]], d: [[2, 'line', 4, 1], [3, 'line', 5, 2], [4, 'line', 3, 0], [5, 'line', 5, 1], [6, 'line', 4, 0], [7, 'line', 6, 2], [8, 'line', 5, 0], [9, 'line', 6, 1], [10, 'line', 3, -1], [11, 'line', 6, 3], [12, 'line', 6, 0], [13, 'line', 4, -1]] },
    ranged: { loop: 110, s: [['tower', 1, 5], ['wall', 1, 3], ['wall', 2, 3], ['wall', 3, 3], ['wall', 3, 4], ['wall', 3, 5], ['hub', 0, 6]], d: [[2, 'ranged', 4, 1], [3, 'ranged', 5, 2], [4, 'ranged', 3, 1], [5, 'ranged', 5, 3], [6, 'ranged', 2, 1], [7, 'ranged', 5, 1], [8, 'ranged', 6, 3], [9, 'ranged', 4, 0], [10, 'ranged', 6, 2], [11, 'ranged', 3, 0], [12, 'ranged', 5, 4], [13, 'ranged', 2, 0]] },
    shield: { loop: 110, s: [['tower', 1, 4], ['hub', 0, 6]], d: [[2, 'shield', 3, 2], [22, 'line', 5, 1], [23, 'line', 4, 0], [24, 'line', 6, 2], [25, 'line', 5, 0], [26, 'line', 3, -1], [27, 'line', 6, 1]] },
    raider: { loop: 90, s: [['warehouse', 0, 5], ['tower', 2, 3], ['hub', 0, 7]], d: [[2, 'raider', 5, 0], [4, 'raider', 6, 1], [6, 'raider', 5, 1], [8, 'raider', 6, 0], [10, 'raider', 4, 0], [12, 'raider', 7, 1]] },
    breaker: { loop: 120, s: [['wall', 0, 1], ['wall', 1, 1], ['wall', 1, 2], ['wall', 2, 2], ['wall', 2, 3], ['wall', 3, 3], ['wall', 3, 4], ['wall', 4, 4], ['wall', 4, 5], ['warehouse', 1, 4], ['hub', 0, 5]], d: [[2, 'breaker', 5, 1], [5, 'breaker', 4, 0], [30, 'line', 4, 1], [32, 'line', 5, 2], [34, 'line', 5, 1], [36, 'line', 4, 0]] },
    cavalry: { loop: 90, s: [['artillery', 2, 4], ['wall', 1, 3], ['wall', 2, 3], ['wall', 3, 3], ['wall', 3, 4], ['wall', 3, 5], ['wall', 2, 5], ['wall', 1, 5], ['wall', 1, 4], ['hub', 0, 6]], d: [[2, 'cavalry', 6, 0], [6, 'cavalry', 7, 1]] },
    siege: { loop: 100, s: [['warehouse', 1, 4], ['warehouse', 1, 5], ['warehouse', 0, 4], ['hub', 0, 6]], d: [[2, 'siege', 4, 2], [4, 'siege', 3, 1], [6, 'siege', 5, 2], [8, 'siege', 4, 1]] },
    healer: { loop: 115, s: [['tower', 1, 4], ['tower', 0, 3], ['hub', 0, 5]], d: [[2, 'shield', 3, 2], [4, 'healer', 4, 0], [6, 'healer', 5, 1]] },
    hero1: { loop: 110, a: 34, s: [['tower', 1, 4], ['warehouse', 0, 4], ['hub', 0, 6]], d: [[2, 'hero1', 4, 1], [4, 'line', 5, 0], [6, 'line', 6, 1], [8, 'line', 5, 1], [10, 'line', 4, 0]] },
    hero2: { loop: 100, a: 30, s: [['tower', 1, 4], ['warehouse', 0, 4], ['warehouse', 1, 5], ['hub', 0, 6]], d: [[2, 'hero2', 4, 1], [6, 'line', 5, 1], [8, 'line', 4, 0]] },
  };
  // a scene as BattleView.open and BattleCore take it; lvl: the level everyone in it has; ability: a hero's own
  function demoFor(id, lvl, ability) {
    const D = DEMOS[id], B = ['hub', 'habitat', 'warehouse', 'security'], at = n => Math.round((n + 3.5) * 1000), units = {}, levels = {}, heroes = [], commands = [];
    for (const [t, role, r, c] of D.d) {
      if (role === 'hero1' || role === 'hero2') heroes.push(role); else units[role] = (units[role] || 0) + 1;
      levels[role] = lvl; commands.push({ t, kind: 'drop', role, x: at(c), y: at(r) });
    }
    if (D.a) commands.push({ t: D.a, kind: 'ability', hero: id });
    commands.sort((a, b) => a.t - b.t);
    const piece = s => ({ id: s[0], r: s[1], c: s[2], lvl: 1 });
    return { base: { fort: 1, rows: 7, cols: 8, level: 12, buildings: D.s.filter(s => B.includes(s[0])).map(piece), def: D.s.filter(s => !B.includes(s[0])).map(piece) },
      army: { units, levels, heroes, abilities: ability && heroes.length ? { [id]: ability } : {} }, seed: 1230, commands, loop: D.loop };
  }
  /*end demos*/
  // "Tap a troop to see it in action." is shown until the first of these sheets has been opened, then never again
  const SEEN_KEY = 'bt.action-seen';
  const actionSeen = () => { try { return localStorage.getItem(SEEN_KEY) === '1'; } catch (e) { return true; } };
  const setActionSeen = () => { try { localStorage.setItem(SEEN_KEY, '1'); } catch (e) { /* no storage: the hint is not shown either */ } };
  const PLAY_BADGE = '<i class="bt-play" aria-hidden="true"><svg viewBox="0 0 24 24" width="12" height="12"><path d="M7 4.500v15l12.500-7.500z" fill="currentColor"/></svg></i>';
  // The scene that is playing: one at a time. The sheet's new content replaces the old without a word to its owner
  // (Overlays.sheet), so it is closed by hand before every such change as well as when the sheet closes.
  let demoView = null, demoTurn = 0;
  const closeDemo = () => { demoTurn++; const v = demoView; demoView = null; if (v) { try { v.close(); } catch (e) { /* already gone */ } } };
  function playDemo(id) {
    closeDemo();
    const turn = demoTurn, stage = $('#sheet .bt-stage'), still = typeof Motion !== 'undefined' && Motion && typeof Motion.reduced === 'function' ? Motion.reduced() : false;
    if (!stage || still || !DEMOS[id] || Battle.fighting) return;
    const on = () => turn === demoTurn && stage.isConnected;
    // the sheet settles first, then the view's script and its pictures come in behind the portrait
    setTimeout(() => {
      if (!on()) return;
      Battle.loadView().then(V => {
        if (!on() || Battle.fighting) return;
        const v = V.open(Object.assign(demoFor(id, Battle.unitLevel(id), Battle.HERO_IDS.includes(id) ? Battle.hero(id).ability : ''), {
          mode: 'demo', host: stage, world: typeof Battle.worldFor === 'function' ? Battle.worldFor() : BATTLE,
          onReady: () => { if (on()) stage.classList.add('playing'); }, onFail: () => { stage.classList.remove('playing'); if (turn === demoTurn) demoView = null; } }));
        if (v && v !== true) demoView = v;
      }).catch(() => { /* the portrait stays */ });
    }, 280);
  }
  const speedWord = v => (v >= 170 ? 'Very fast' : v >= 120 ? 'Fast' : v >= 90 ? 'Steady' : 'Slow');
  const rangeWord = v => (v <= 500 ? 'Hand to hand' : `${(v / 1000).toFixed(1).replace('.0', '')} cells`);
  const WHY = {
    space: 'The camp is full', money: 'Not enough credits', medals: `Not enough ${W('medals', 'Medals').toLowerCase()}`, town: 'The station must grow first', max: 'Already at the top level',
    count: 'No more of these at this station level', building: 'A module stands there', piece: 'A defence already stands there', plot: 'That space is not yours yet', off: 'Not there',
    empty: 'Train an army first', army: 'This army cannot launch', expired: 'That station has moved on. Find another.', gone: 'That raid can no longer be answered', offline: 'The service could not be reached. Try again in a moment.', view: 'The battle could not be opened. Try again.', fighting: 'A battle is under way',
    'ranked-used': `Today's ranked battles are all fought. ${W('raidMode', 'Raid')}s are unlimited`,
  };
  const why = r => WHY[r && r.why] || 'That cannot be done';
  const toast = (msg, kind, o) => (M.ui ? M.ui.toast(msg, kind || '', Object.assign({ chip: W('battle', 'Battle') }, o)) : null);

  // ---------------------------------------------------------------- the panel
  function panel(host, ctx) {
    M.ui = ctx.ui;
    const TABS = [['attack', W('attack', 'Attack')], ['army', W('army', 'Army')], ['defences', hasFort() ? Fort.word() : W('defences', 'Defences')], ['league', W('league', 'League')], ['log', W('log', 'Log')]];
    const F = frame(host, { id: 'battle', title: W('battles', 'Battles'), sub: '', tabs: TABS.map(([id, label]) => ({ id, label })), tab: M.tab }, ctx), sig = {};
    host.classList.add('bt-panel');
    if (!host._btShield) { host._btShield = true; host.addEventListener('click', shielded, true); }   // section 17: see cellClick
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
      const md = esc(W('medals', 'Medals').toLowerCase()), pays = s.medals ? `extra ${md} each win: +${s.medals}` : s.next ? `${s.next.at - s.n} more for extra ${md}` : '';
      return `<div class="bt-streak">${glyph('streak', 14)}<b class="num">${s.n}</b><span>wins in a row${pays ? ` ${MIDDOT} ${pays}` : ''}</span></div>`;
    };
    // the first battle: three plain steps until one has been fought
    const stepsCard = () => {
      const f = Battle.firstSteps(); if (!f) return '';
      const step = (n, done, now, text) => `<li class="${done ? 'done' : now ? 'now' : ''}"><i>${done ? icon('check', 12) : n}</i><span>${text}</span></li>`;
      return `<ol class="bt-steps" aria-label="Your first battle">` +
        step(1, f.army, !f.army, f.army ? 'Your army is in camp' : f.training ? 'Your army is training' : `<button type="button" class="linkish" data-tabgo="army">${esc(W('train', 'Train'))} an army</button>`) +
        step(2, f.match, f.army && !f.match, 'Find a rival and look the station over') +
        step(3, false, f.army && f.match, 'Attack: tap the glowing deck at the station’s edge to send your fleet in') + `</ol>`;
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

    // ---------------------------------------------------------- raid or ranked (BATTLES.md section 26)
    // Two big buttons over the rival: a raid (as many as you like, no trophies, the other town loses nothing) or a ranked
    // battle (trophies, a few a day). One plain line says what the chosen one means and what is left of it today.
    const modeName = md => (md === 'raid' ? W('raidMode', 'Raid') : W('rankedMode', 'Ranked'));
    const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
    const modeBar = () => {
      const md = Battle.mode(), rk = Battle.ranked(), rd = Battle.raidLeft(), tr = esc(String(W('trophies', 'Trophies')).toLowerCase());
      const seg = (id, sub) => `<button type="button" class="bt-mode-btn${md === id ? ' on' : ''}" data-mode="${id}" aria-pressed="${md === id}"${Battle.fighting ? ' disabled' : ''}>${glyph(id === 'raid' ? 'scout' : 'battle', 16)}<span><b>${esc(modeName(id))}</b><small>${sub}</small></span></button>`;
      const line = md === 'raid'
        ? `<b>${esc(modeName('raid'))}:</b> as many as you like. No ${tr} won or lost, and the other side loses nothing. ${rd.full ? `Full spoils for ${plural(rd.full, 'more win')} today.` : rd.half ? `Half spoils for ${plural(rd.half, 'more win')} today.` : 'No more spoils today: practice only.'}`
        : rk.left ? `<b>${esc(modeName('ranked'))}:</b> ${tr} won and lost. ${rk.left} of ${rk.allowance} left today. Rivals are matched by ${tr} and ${esc(place())} level, never by what anyone bought.`
          : `<b>${esc(modeName('ranked'))}: all ${rk.allowance} fought today.</b> More in <span class="bt-nw">${countdown(rk.resetsAt)}</span>. ${esc(modeName('raid'))}s are unlimited.`;
      return `<div class="bt-mode" role="group" aria-label="Battle mode">${seg('raid', `No ${tr} at stake`)}${seg('ranked', rk.left ? `${rk.left} of ${rk.allowance} left today` : 'None left today')}</div>` +
        `<p class="bt-note bt-mode-note${md === 'ranked' && !rk.left ? ' warn' : ''}"><span>${line}</span></p>`;
    };

    // ---------------------------------------------------------- Attack
    // Whose base it is, said plainly (BATTLES.md section 22): a practice fort the game built for this rank, or another
    // player's. And, until the first battle has been fought, one plain line on what to do.
    const place = () => (typeof Fort !== 'undefined' && Fort.on ? Fort.word().toLowerCase() : N.town);
    const rivalKind = m => (m.practice ? `Practice ${esc(place())}` : m.base && m.base.fort ? `Another player\u2019s ${esc(place())}` : `Another player\u2019s ${N.town}`);
    const rivalWhy = m => {
      const raid = m.mode === 'raid', lg = BC.league(m.opponent.trophies), P = Battle.PRACTICE, left = m.practice && !raid ? Battle.practiceLeft() : null;
      const who = raid ? (m.practice ? `<b>Practice</b> ${esc(place())}, built by the game at your ${esc(place())} level because no other player's is free to ${esc(String(modeName('raid')).toLowerCase())} just now.`
          : `<b>Another player\u2019s</b> ${m.base && m.base.fort ? esc(place()) : N.town}, at a level near your own. A ${esc(String(modeName('raid')).toLowerCase())} changes nothing for them: no ${esc(String(W('trophies', 'Trophies')).toLowerCase())} move and nothing of theirs is taken.`)
        : m.practice ? `<b>Practice</b> ${esc(place())}, built by the game for your rank (${esc(lg.name)}, ${Fmt.n(m.opponent.trophies)} ${esc(W('trophies', 'Trophies').toLowerCase())}) because no other player of your rank is free to attack just now.${left && left.full ? ` Full spoils for ${left.full} more win${left.full === 1 ? '' : 's'} today.` : left && left.half ? ` Half spoils for ${left.half} more win${left.half === 1 ? '' : 's'} today.` : left ? ' Trophies only for the rest of today.' : ''}`
        : `<b>Another player\u2019s</b> ${m.base && m.base.fort ? esc(place()) : N.town}: they built it themselves (${esc(lg.name)}, ${Fmt.n(m.opponent.trophies)} ${esc(W('trophies', 'Trophies').toLowerCase())}). Nothing they have is taken: you win ${esc(W('trophies', 'Trophies').toLowerCase())} and spoils from the game.`;
      const first = Battle.firstSteps() ? `<p class="bt-note bt-coach1">${icon('info', 14)}<span>Your first battle: look it over, then press ${esc(W('attack', 'Attack'))}. Tap the glowing ${esc(W('ground', 'ground'))} at its edge to send your ${esc(String(W('units', 'soldiers')).toLowerCase())} in; they fight on their own. Destroy half of it, or its ${esc(m.base && m.base.fort && typeof Fort !== 'undefined' ? Fort.nameOf('keep').toLowerCase() : 'centre')}, for a star.</span></p>` : '';
      return `<p class="bt-note bt-who${m.practice || raid ? ' practice' : ''}">${glyph(m.practice ? 'scout' : 'battle', 14)}<span>${who}</span></p>` + first;
    };
    const campLine = () => {
      const used = Battle.armySpace(), cap = Battle.armyCap(), q = Battle.queuedSpace();
      return `<div class="bt-camp"><div class="bt-camp-top"><span class="tile-lbl">${esc(W('camp', 'Camp'))}</span><span class="num">${used}${q ? ` <small>+${q}</small>` : ''} / ${cap}</span></div>` +
        `<div class="bt-bar two"><i style="width:${Math.min(100, used / cap * 100).toFixed(1)}%"></i><b style="width:${Math.min(100, q / cap * 100).toFixed(1)}%"></b></div></div>`;
    };
    const renderAttack = () => {
      const m = Battle.match, can = Battle.canAttack(), shield = Battle.shieldUntil, pend = Battle.pending;
      let h = crest() + defendEntry();                        // the way to the defences, on the first view (section 17)
      if (pend) h += `<p class="bt-note warn">${icon('warn', 14)}<span>${pend === 1 ? 'A result is' : `${pend} results are`} still to reach the service. ${pend === 1 ? 'It is' : 'They are'} kept and sent again.</span></p>`;
      if (shield) h += `<p class="bt-note">${glyph('shield', 14)}<span>${esc(W('truce', 'Shield'))}: nobody can attack this station for ${countdown(shield)}. A ${esc(String(modeName('ranked')).toLowerCase())} attack ends it; a ${esc(String(modeName('raid')).toLowerCase())} does not.</span></p>`;
      h += stepsCard() + modeBar();
      if (!m) {
        const md = Battle.mode(), used = md === 'ranked' && !Battle.ranked().left;
        h += `<div class="bt-seek"><div class="bt-seek-art">${glyph(md === 'raid' ? 'scout' : 'battle', 44)}</div><div class="bt-seek-title">${esc(W('findRival', 'Find a Rival'))}</div>` +
          `<p class="bt-seek-text">${md === 'raid' ? `A ${esc(place())} near your own level, for a ${esc(String(modeName('raid')).toLowerCase())}: nothing is at stake on either side.` : used ? `All of today’s ${esc(String(modeName('ranked')).toLowerCase())} slots are used. A ${esc(String(modeName('raid')).toLowerCase())} puts nothing at stake and pays spoils as usual.` : `A station near your own ${esc(W('trophies', 'Trophies').toLowerCase())}.`} Look it over, then send your army in. Nothing in your own station is ever at risk.</p>` +
          (used ? `<button type="button" class="btn big primary bt-wide" data-mode="raid">${glyph('scout', 16)}<span>${esc(modeName('raid'))} instead</span></button></div>`
            : `<button type="button" class="btn big primary bt-wide" data-act="find"${M.busy ? ' disabled' : ''}>${glyph('find', 16)}<span>${esc(W('findRival', 'Find a Rival'))}</span></button></div>`);
      } else {
        const o = m.opponent, lg = BC.league(o.trophies);
        h += `<div class="bt-rival"><div class="bt-thumb" data-thumb="${esc(m.id)}"></div>` +
          `<div class="bt-rival-head">${badge(lg, 40)}<div class="bt-rival-main"><span class="bt-rival-kind micro">${rivalKind(m)} ${MIDDOT} ${esc(modeName(m.mode))}</span><div class="bt-rival-name">${emb(o.name, 22)}${esc(o.name)}</div>${m.revenge ? `<span class="bt-rev-mark">${glyph('revenge', 12)}Revenge</span>` : ''}<div class="bt-rival-sub micro">${esc(o.league || lg.name)} ${MIDDOT} ${esc(W('townCentre', 'Station'))} level ${m.base.level}</div></div>${Battle.canReport({ kind: 'rival' }) ? flag('rival') : ''}${troph(o.trophies)}</div>` +
          rivalWhy(m) +
          `<div class="bt-pays"><div class="bt-pays-row head"><span class="tile-lbl">${esc(W('victory', 'Victory'))} pays</span></div>` +
          m.loot.map((l, i) => `<div class="bt-pays-row">${stars(i + 1, 14)}<span class="bt-pays-loot">${m.mode === 'raid' ? '' : troph(l.trophies != null ? l.trophies : m.win, true)}${coin(l.money)}${medal(l.medals)}</span></div>`).join('') +
          `<div class="bt-pays-row foot"><span class="tile-lbl">${esc(W('defeat', 'Defeat'))}</span>${m.mode === 'raid' ? '<span class="micro">Nothing lost</span>' : troph(m.lose, true)}</div></div>` + scoutCard(m) +
          `<div class="bt-actions"><button type="button" class="btn big" data-act="next"${M.busy ? ' disabled' : ''}><span>${esc(W('next', 'Next'))}</span>${coin(Battle.nextFee())}</button>` +
          (can.ok || can.why !== 'empty' ? `<button type="button" class="btn big primary bt-go" data-act="attack"${M.busy || Battle.fighting ? ' disabled' : ''}>${glyph('battle', 18)}<span>${esc(W('attack', 'Attack'))}</span></button>` : `<button type="button" class="btn big primary bt-go bt-train-first" data-tabgo="army"><span>${esc(W('train', 'Train'))} an army</span></button>`) + `</div>` +
          (can.ok ? '' : `<p class="bt-note warn">${icon('warn', 14)}<span>${can.why === 'empty' ? 'You have no ' + esc(String(W('units', 'troops')).toLowerCase()) + ' yet. Train an army in the ' + esc(W('army', 'Army')) + ' tab, then come back to attack this station.' : esc(why(can))}</span></p>`) + `</div>`;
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
      if (!actionSeen()) h += `<p class="bt-note bt-see">${icon('info', 14)}<span>Tap a troop to see it in action.</span></p>`;
      h += `<div class="bt-units">`;
      for (const role of Battle.ROLE_IDS) {
        const d = unitDef(role), Rr = BC.ROLES[role], n = Battle.units[role] || 0, lvl = Battle.unitLevel(role), can = Battle.canTrain(role, 1), cost = Battle.unitCost(role);
        h += `<div class="bt-unit" data-role="${role}"><button type="button" class="bt-unit-top" data-info="${role}" aria-label="See ${esc(d.name)} in action">${portrait(role, 64)}${PLAY_BADGE}${n ? `<b class="bt-count num">${GLYPH.times}${n}</b>` : ''}${lvlPill(lvl, R.maxUnitLevel)}</button>` +
          `<div class="bt-unit-name">${esc(d.name)}</div><div class="bt-unit-meta micro">${Rr.space} space ${MIDDOT} ${Fmt.ms(Rr.trainSec * 1000)}</div>` +
          `<button type="button" class="btn bt-train${can.ok ? ' primary' : ''}" data-train="${role}"${can.ok ? '' : ' aria-disabled="true"'} title="${esc(can.ok ? W('train', 'Train') : why(can))}"><span>${esc(W('train', 'Train'))}</span>${coin(cost)}</button></div>`;
      }
      h += `</div>` + shelf(W('heroes', 'Heroes'), null);
      for (const id of Battle.HERO_IDS) {
        const x = Battle.hero(id), d = unitDef(id), up = Battle.upgradeInfo(id);
        h += `<div class="bt-hero${x.open ? '' : ' locked'}" data-hero="${id}"><button type="button" class="bt-unit-top" data-info="${id}" aria-label="See ${esc(d.name)} in action">${portrait(id, 72)}${PLAY_BADGE}${x.open ? lvlPill(x.lvl, R.maxUnitLevel) : ''}</button>` +
          `<div class="bt-hero-main"><div class="bt-unit-name">${esc(d.name)}</div><div class="bt-hero-title micro">${esc(d.title || '')}</div>` +
          `<div class="bt-hero-ab"><b>${esc(d.abilityName || Fmt.cap(x.ability))}</b> ${esc(ABILITY_TEXT[x.ability] || '')}</div>` +
          (x.open
            ? `<div class="bt-hero-state">${x.ready ? `<span class="chip good" data-shape="up">Ready</span>` : `<span class="chip warn" data-shape="sq">Resting ${MIDDOT} ${countdown(x.restUntil)}</span>`}` +
              (up.max ? `<span class="chip">Top level</span>` : up.locked ? `<span class="micro">Level ${up.next} at station level ${up.locked}</span>` : `<button type="button" class="btn small" data-up="${id}"><span>Level ${up.next}</span>${coin(up.money)}${medal(up.medals)}</button>`) + `</div>`
            : `<div class="bt-hero-state"><span class="chip" data-shape="sq">${icon('lock', 12)} Joins at station level ${x.from}</span></div>`) + `</div></div>`;
      }
      paint(F.body, h, sig, 'army');
    };
    // every level's health and damage (or healing), the one it has marked and the ones the station's level still holds back dimmed
    const levelStrip = (id, lvl) => {
      const Rr = BC.ROLES[id], cap = R.unitLevelCap[Battle.townLevel() - 1], heal = !!Rr.heal, all = Rr.hp.slice(0, R.maxUnitLevel);
      const cls = n => (n === lvl ? ' class="now" aria-current="true"' : n > cap ? ' class="shut"' : '');
      const line = (name, list) => `<tr><th scope="row">${name}</th>${list.map((v, k) => `<td${cls(k + 1)}>${Fmt.n(v)}</td>`).join('')}</tr>`;
      return `<table class="bt-levels num"><thead><tr><th scope="row">Level</th>${all.map((v, k) => `<th scope="col"${cls(k + 1)}>${k + 1}</th>`).join('')}</tr></thead><tbody>` +
        line('Health', all) + line(heal ? 'Heals' : 'Damage', (heal ? Rr.heal : Rr.dmg).slice(0, all.length)) + `</tbody></table>` +
        `<p class="bt-levels-note">Each level adds health and ${heal ? 'healing' : 'damage'}. Speed and reach stay the same.</p>`;
    };
    // a unit's or a hero's own sheet: it in action, what it does and is for, its numbers, its levels, and where it comes from in history
    const infoSheet = id => {
      closeDemo();
      const hero = Battle.HERO_IDS.includes(id), d = unitDef(id), Rr = BC.ROLES[id], lvl = Battle.unitLevel(id), up = Battle.upgradeInfo(id), i = lvl - 1;
      const row = (a, b) => `<span>${a}</span><span class="num">${b}</span>`;
      const next = k => (!up.max && !up.locked && Rr[k][i + 1] !== Rr[k][i] ? ` <small class="c-good">${GLYPH.arrow || '>'} ${Fmt.n(Rr[k][i + 1])}</small>` : '');
      const html = `<div class="bt-info"><div class="sheet-kicker">${esc(hero ? W('heroes', 'Heroes') : W('units', 'Units'))}</div><h2 class="sheet-title">${esc(d.name)} ${lvlPill(lvl, R.maxUnitLevel)}</h2>` +
        `<div class="bt-stage" data-demo="${id}" role="img" aria-label="${esc(d.name)} in action">${portrait(id, 112)}</div>` +
        `<p class="bt-use"><b>What it does:</b> ${esc(ROLE_TEXT[id] || '')}</p><p class="bt-use good"><b>Best for:</b> ${esc(BEST_USE[id] || '')}</p><p class="bt-use bad"><b>Weak against:</b> ${esc(WEAK[id] || '')}</p>` +
        (hero ? `<p class="bt-use"><b>${esc(d.abilityName || '')}:</b> ${esc(ABILITY_TEXT[Battle.hero(id).ability] || '')}</p>` : '') +
        `<div class="kv tight bt-stats">${row('Health', Fmt.n(Rr.hp[i]) + next('hp'))}${Rr.heal ? row('Heals', Fmt.n(Rr.heal[i]) + next('heal')) : row('Damage', Fmt.n(Rr.dmg[i]) + next('dmg'))}${row('Reach', rangeWord(Rr.range))}${row('Pace', speedWord(Rr.speed))}` +
        (hero ? '' : `${row('Space in camp', Rr.space)}${row('Trains in', Fmt.ms(Rr.trainSec * 1000))}`) + `</div>` + levelStrip(id, lvl) +
        (up.max ? `<p class="bt-note">Top level reached.</p>` : up.locked ? `<p class="bt-note">${icon('lock', 14)}<span>Level ${up.next} opens at station level ${up.locked}.</span></p>`
          : `<div class="bt-up"><span class="tile-lbl">Level ${up.next}</span><span class="bt-up-cost">${coin(up.money)}${medal(up.medals)}</span><button type="button" class="btn primary" data-sheet-up="${id}"><span>Level up</span></button></div>`) +
        learn(d) + `</div>`;
      Overlays.sheet({ id: 'battle-info', hue: 'rose', html, actions: [{ id: 'close', label: 'Close', ghost: true }], onClose: closeDemo });
      playDemo(id);
      if (!actionSeen()) { setActionSeen(); render(); }
      const box = $('#sheet .bt-info'); if (box) box.addEventListener('click', e => { const b = e.target.closest('[data-sheet-up]'); if (!b) return; const r = Battle.upgradeUnit(b.dataset.sheetUp); if (r.ok) { ctx.sound.click(); toast(`${unitDef(id).name} is now level ${r.lvl}`, 'good'); infoSheet(id); render(); } else toast(why(r), 'warn'); });
    };
    // "Learn more": the history note and where it comes from
    const learn = d => (d.note ? `<details class="bt-learn"><summary>Learn more</summary><p>${esc(d.note)}</p>${/^https?:\/\//.test(d.source || '') ? `<a class="linkish" href="${esc(d.source)}" target="_blank" rel="noopener noreferrer">Source: ${esc(new URL(d.source).hostname.replace(/^www\./, ''))}</a>` : ''}</details>` : '');

    // ---------------------------------------------------------- Defences (BATTLES.md section 17: building them, guided)
    // From the top: what is going on now (a proposed layout, the piece picked, the piece being placed, or the first
    // placement's three steps), the defence at a glance, then every piece with its Place button. One button leads.
    const renderDefences = () => { if (hasFort()) { paint(F.body, fortTab(), sig, 'def'); return; } renderTownDefences(); };
    const renderTownDefences = () => {
      const counts = Battle.defCounts(), here = Battle.levelOf(), s = ctx.state(), away = Battle.baseSector() !== s.sector;
      const guide = Battle.defGuide(), gl = Battle.defGlance(), sel = M.sel && Battle.pieceAt(M.sel.r, M.sel.c);
      let h = '';
      // a short fade when what leads the tab changes (style.css asks prefers-reduced-motion)
      const kind = M.proposal ? 'prop' : sel ? 'piece' : M.placing ? 'place' : M.pick ? 'pick' : guide ? 'guide' : '';
      if (kind !== M.kind || sig.__last !== 'def') { M.kind = kind; F.body.dataset.btdNew = '1'; clearTimeout(M.kindT); M.kindT = setTimeout(() => { delete F.body.dataset.btdNew; }, 320); }
      if (here < 2) h += `<div class="btd-empty">${glyph('shield', 34)}<b>${esc(W('defences', 'Defences'))} open at ${N.town} level 2</b><p>This ${N.town} is level ${here}. Keep building: the level rises as the ${N.town} grows.</p><button type="button" class="btn primary" data-act="go-build">${icon('build', 14)}<span>Open Build</span></button></div>`;
      else {
        if (away) h += `<p class="bt-note">${icon('info', 14)}<span>Rivals meet your largest ${N.town}. What you place here guards this one when it has grown to level ${R.battleFrom}.</span></p>`;
        if (M.proposal) h += `<div class="btd-prop">${proposalHtml()}</div>`;
        else if (sel) h += pieceCard(sel);
        else if (M.placing) h += `<div class="bt-mode"><span class="bt-mode-ic">${defPortrait(M.placing, 1, 40)}</span><div class="bt-mode-main"><b>${esc(defDef(M.placing).name)}</b><span class="micro">${M.ui.phone ? 'Tap' : 'Click'} a lit cell in the ${N.town}. ${Math.max(0, Battle.defLimit(M.placing) - counts[M.placing])} left. ${esc(reachLine(M.placing))}</span></div><button type="button" class="btn" data-act="done"><span>Done</span></button></div>`;
        else if (M.pick) h += `<div class="bt-mode"><span class="bt-mode-ic">${glyph('shield', 26)}</span><div class="bt-mode-main"><b>${M.ui.phone ? 'Tap' : 'Click'} a piece in the ${N.town}</b><span class="micro">A card opens to upgrade, move or remove it.</span></div><button type="button" class="btn" data-act="done"><span>Done</span></button></div>`;
        else if (guide) h += guideCard(guide);
        if (!M.proposal) h += glanceCard(gl, !guide && !sel && !M.placing && !M.pick);
      }
      h += shelf(W('defences', 'Defences'), `${gl.placed} / ${gl.allowed} placed`) + `<div class="bt-defs">`;
      for (const id of Battle.DEF_IDS) {
        const d = defDef(id), n = counts[id], lim = Battle.defLimit(id), cost = Battle.defCost(id, 1), left = lim - n, on = M.placing === id, poor = left > 0 && s.credits < cost;
        const from = lim === 0 ? Math.max(2, R.defCount[id].findIndex(x => x > 0) + 1) : 0;
        h += `<div class="bt-def${on ? ' on' : ''}${lim ? '' : ' locked'}" data-def="${id}"><button type="button" class="bt-unit-top" data-definfo="${id}" aria-label="${esc(d.name)}: more">${defPortrait(id, Math.min(3, Battle.defLevelCap()), 60)}</button>` +
          `<div class="bt-def-main"><div class="bt-unit-name">${esc(d.name)} <span class="bt-def-count num${left <= 0 ? ' full' : ''}">${n} / ${lim}</span></div><div class="bt-def-text micro">${esc(DEF_TEXT[id])}</div>` +
          (lim && left <= 0 ? `<div class="btd-why micro">All ${lim} placed. More at a higher ${N.town} level.</div>` : poor ? `<div class="btd-why micro">Need ${Fmt.n(cost - s.credits)} more.</div>` : '') + `</div>` +
          (lim ? `<button type="button" class="btn${on ? ' active' : ''} bt-place" data-place="${id}"${left > 0 && !poor ? '' : ` aria-disabled="true" data-why="${left > 0 ? 'money' : 'count'}"`}><span>${on ? 'Placing' : 'Place'}</span>${coin(cost)}</button>` : `<span class="chip" data-shape="sq">${icon('lock', 12)} ${N.Town} level ${from}</span>`) + `</div>`;
      }
      h += `</div>`;
      paint(F.body, h, sig, 'def');
    };
    // the first placement, three steps: a tower, some wall, then a tap on a piece. One button, and a way out.
    const guideCard = g => {
      const tower = esc(defDef('tower').name), wall = esc(defDef('wall').name);
      const step = (n, done, text) => `<li class="${done ? 'done' : g.step === n ? 'now' : ''}"><i>${done ? icon('check', 12) : n}</i><span>${text}</span></li>`;
      const go = g.step === 1 ? `Place the first ${tower}` : g.step === 2 ? `Place ${wall}` : `Show my ${N.town}`;
      return `<div class="btd-guide"><div class="btd-guide-top"><span class="tile-lbl">Your first defences ${MIDDOT} step ${g.step} of 3</span><button type="button" class="linkish" data-act="guide-skip">Skip</button></div>` +
        `<ol class="bt-steps" aria-label="Your first defences">` +
        step(1, g.tower, `<b>${tower}</b>: place one. It shoots raiders from far off.`) +
        step(2, g.tower && g.wallsDone, `<b>${wall}</b>: place ${g.walls} to block the way${g.step === 2 ? ` <span class="num">(${g.wallsHave} / ${g.walls})</span>` : ''}.`) +
        step(3, false, `${M.ui.phone ? 'Tap' : 'Click'} a piece in the ${N.town} to upgrade, move or remove it.`) + `</ol>` +
        `<button type="button" class="btn big primary bt-wide" data-act="guide-go"><span>${go}</span></button></div>`;
    };
    // the piece picked in the town: what it is and does, and Upgrade, Move, Remove
    const pieceCard = d => `<div class="bt-piece btd-piece">${pieceHtml(d, false)}</div>`;
    const defSheet = id => {
      closeDemo();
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
        `<div class="tile" data-why="Battles won, out of all you started"><span class="tile-lbl">Attacks won</span><span class="tile-val num c-good">${Fmt.n(st.wins)} <small>/ ${Fmt.n(st.wins + st.losses)}</small></span></div>` +
        `<div class="tile" data-why="The most ${esc(String(W('trophies', 'Trophies')).toLowerCase())} you ever held"><span class="tile-lbl">Best</span><span class="tile-val num c-amber">${Fmt.n(st.best)}</span></div>` +
        `<div class="tile" data-why="Raids that won nothing from you, out of all raids"><span class="tile-lbl">Raids held off</span><span class="tile-val num">${Fmt.n(st.defWins)} <small>/ ${Fmt.n(st.defWins + st.defLosses)}</small></span></div>` +
        `<div class="tile" data-why="Battles won one after another, up to now"><span class="tile-lbl">Wins in a row</span><span class="tile-val num">${Fmt.n(Battle.streak().n)}</span></div>` +
        `<div class="tile" data-why="Your best run of wins"><span class="tile-lbl">Longest run</span><span class="tile-val num c-amber">${Fmt.n(Battle.streak().best)}</span></div></div>`;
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
      h += shelf('Leagues', null) + `<div class="bt-ladder">${R.leagues.map(L => `<div class="bt-rung${L.id === lg.id ? ' here' : Battle.state.best >= L.floor ? ' seen' : ''}" data-why="${esc(L.name)}: from ${Fmt.n(L.floor)} ${esc(String(W('trophies', 'Trophies')).toLowerCase())}. Win ranked battles to climb">${badge({ id: L.id, name: L.name, tier: 0 }, 30)}<span class="bt-rung-name">${esc(L.name)}</span><span class="num micro">${Fmt.n(L.floor)}</span></div>`).join('')}</div>`;
      // Where no account can be had (the App Store app has no sign-in yet, account.js) the rivals are the game's own:
      // no leaderboard and no word of signing in.
      const canSign = typeof Account !== 'undefined' && Account && Account.available && !(typeof Gate !== 'undefined' && Gate && typeof Gate.required === 'function' && Gate.required());   // sign-in already required: no card asking for it (QA 1209)
      if (signed || canSign) h += shelf(W('leaderboard', 'Leaderboard'), null);
      if (!signed) {
        if (canSign) h += `<div class="bt-invite">${glyph('trophy', 28)}<div class="bt-def-main"><div class="bt-unit-name">Meet real rivals</div><div class="bt-def-text micro">Sign in to carry these ${esc(W('trophies', 'Trophies').toLowerCase())} to your account, face other players' stations and take a place on the ${esc(W('leaderboard', 'Leaderboard'))}.</div></div>` +
          `<button type="button" class="btn big primary" data-act="signin"><span>Sign in</span></button></div>`;
      } else if (!M.board) h += `<p class="idle">Reading the ${esc(W('leaderboard', 'Leaderboard').toLowerCase())}</p>`;
      else {
        const B = M.board, mine = i => !!B.me && B.me.place === i + 1, flags = B.top.some((x, i) => x.real && !mine(i));
        h += `<ol class="bt-board">${B.top.slice(0, 100).map((x, i) => `<li class="${mine(i) ? 'me' : ''}"><span class="bt-rank num">${i + 1}</span>${emb(x.name, 24, mine(i))}<span class="bt-board-name">${esc(x.name)}</span><span class="micro">${esc(x.league)}</span>${troph(x.trophies)}${!flags ? '' : x.real && !mine(i) ? flag('board', i) : flagGap}</li>`).join('')}</ol>` +
          (B.me && B.me.place > B.top.length ? `<div class="bt-board-me"><span class="bt-rank num">${Fmt.n(B.me.place)}</span>${emb('', 24, true)}<span class="bt-board-name">Your station</span>${troph(B.me.trophies)}</div>` : '') +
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
          `<div class="bt-def-main"><div class="bt-unit-name">${esc(e.name || '')}${fresh ? ' <span class="bt-new">New</span>' : ''}</div><div class="bt-log-sub micro">${def ? 'Raided your station' : e.mode === 'raid' ? `${esc(modeName('raid'))}, no ${esc(String(W('trophies', 'Trophies')).toLowerCase())}` : 'You attacked'} ${MIDDOT} ${esc(Fmt.ago ? Fmt.ago(Date.now() - e.at) : ago(e.at))}</div>` +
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
      if ((b = t('[data-place]'))) { const id = b.dataset.place; if (b.getAttribute('aria-disabled')) { toast(why({ why: b.dataset.why || 'count' }), 'warn'); return; } if (M.placing === id) startPlacing(null); else if (!tryPlacing(id)) return; ctx.sound.click(); syncMode(); render(); return; }
      if ((b = t('[data-claim]'))) { claim(b.dataset.claim, b); return; }
      if ((b = t('[data-report]'))) { askReport(b.dataset.report, b.dataset.id); return; }
      if ((b = t('[data-revenge]'))) { askRevenge(b.dataset.revenge); return; }
      if ((b = t('[data-replay]'))) { const entry = Battle.log().find(x => x.id === b.dataset.replay); if (entry) Battle.watch(entry).then(r => { if (!r.ok) toast(r.why === 'gone' ? 'That replay is no longer kept' : why(r), 'warn'); }); return; }
      if ((b = t('[data-mode]'))) { if (Battle.setMode(b.dataset.mode)) { ctx.sound.click(); sig.attack = ''; render(); } return; }
      if ((b = t('[data-act]'))) act(b.dataset.act, b);
    });
    const act = (a, btn) => {
      if (a === 'fort-open' || a === 'fort-test') { openFort(a === 'fort-test' ? { test: true } : {}); return; }
      if (a === 'fort-skip') { Fort.guideSkip(); render(); return; }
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
  // (BATTLES.md section 17.) The words of this game for the place itself: a station and its modules; its sides are named as they lie on the screen.
  const N = { town: 'station', Town: 'Station', building: 'module', land: 'plot space', claim: 'Expand the plot' };
  const SIDE = { ne: 'upper right', se: 'lower right', sw: 'lower left', nw: 'upper left' };
  const editing = () => !!M.ui && M.ui.panel === 'battle' && M.tab === 'defences' && !!M.render;
  const busyEdit = () => !!(M.placing || M.sel || M.proposal || M.pick);
  function endEdit() { M.placing = null; M.sel = null; M.moving = false; M.proposal = null; M.pick = false; M.last = null; M.whyNot = null; }
  function syncMode(off) {
    const on = !off && editing();
    if (typeof BattleTown !== 'undefined') {
      BattleTown.setMode(on ? { id: M.placing, sel: M.sel, moving: M.moving } : null);
      const want = on && M.proposal ? M.proposal.layout : null;
      if (BattleTown.setProposal && want !== (M.shown || null)) { M.shown = want; BattleTown.setProposal(want); }
    }
    document.body.toggleAttribute('data-bt-edit', on && busyEdit());
    syncRing();
    strip();
  }
  // the reach of the piece picked, or of the one being placed (where the pointer is, or where the last one went);
  // while placing, the pieces of that kind that already stand show theirs faintly, so a gap can be seen
  function syncRing(h) {
    if (typeof BattleTown === 'undefined' || !BattleTown.setRing) return;
    if (!editing() || M.proposal) { BattleTown.setRing(null); return; }
    const sel = M.sel && Battle.pieceAt(M.sel.r, M.sel.c), last = !h && !sel && M.last && Battle.pieceAt(M.last.r, M.last.c) && Battle.defReach(M.last.id) ? M.last : null;
    const id = last ? last.id : M.placing || (sel && sel.id), Rr = id ? Battle.defReach(id) : null;
    if (!Rr) { BattleTown.setRing(null); return; }
    const at = h || last || (sel && !M.placing ? M.sel : null);
    const also = M.placing === id ? Battle.pieces().filter(d => d.id === id && !(at && d.r === at.r && d.c === at.c)).map(d => ({ r: d.r, c: d.c, max: Rr.max })) : [];
    BattleTown.setRing({ r: at ? at.r : -1, c: at ? at.c : -1, max: at ? Rr.max : 0, min: Rr.min, ok: h ? h.ok !== false : true, also });
  }
  const cells = v => String(Math.round(v * 10) / 10);
  function reachLine(id) {
    const Rr = Battle.defReach(id); if (!Rr) return '';
    return Rr.kind === 'shot' ? `The ring shows its reach: ${cells(Rr.max)} cells${Rr.min ? `, and nothing nearer than ${cells(Rr.min)}` : ''}.` : Rr.kind === 'sight' ? `The ring shows how far it sees: ${cells(Rr.max)} cells.` : `The ring shows how near someone must come.`;
  }
  const plusCoin = n => coin(n).replace('<b class="num">', '<b class="num">+');
  // a short word on the cell that was refused, in the strip for a moment (the toast says it too)
  function say(text) { toast(text, 'warn'); M.whyNot = { text, until: Date.now() + 2600 }; setTimeout(() => { if (M.whyNot && M.whyNot.until <= Date.now()) { M.whyNot = null; strip(); } }, 2700); }
  // a town that has filled its land has nowhere for a piece: say so before anything else
  function tryPlacing(id) {
    if (id && !Battle.defRoom()) { toast(`No free ${N.land} is left for a defence. ${N.claim} first.`, 'warn', { ms: 7000 }); Sound.error(); return false; }
    startPlacing(id); return true;
  }
  function startPlacing(id) {
    M.placing = id || null; M.sel = null; M.moving = false; M.proposal = null; M.pick = false; M.last = null;
    if (M.ui && M.ui.phone) M.ui.setPeek(!!M.placing);
  }
  // ---------------------------------------------------------------- the fort (BATTLES.md section 21; fort.js, ui/fort-editor.js)
  const hasFort = () => typeof Fort !== 'undefined' && !!Fort && !!Fort.on;
  function openFort(o) {
    const ui = M.ui;
    Fort.open(o || {}).then(r => { if (!r.ok) toast(r.why === 'fighting' ? 'Finish the battle first' : r.why === 'locked' ? `${W('battles', 'Battles')} open at town level ${R.battleFrom}` : 'The ' + Fort.word().toLowerCase() + ' could not be opened. Try again in a moment.', 'warn'); });
    if (ui && ui.phone && ui.panel === 'battle') ui.setPeek && ui.setPeek(false);
  }
  const fortWords = s => (s.none ? `No ${Fort.nameOf('keep').toLowerCase()} yet` : s.word === 'strong' ? 'Strong' : s.word === 'fair' ? 'Fair' : 'Weak');
  function fortMeter(s) {
    return `<span class="btf-meter" data-w="${s.none ? 'none' : s.word}"><span class="btf-meter-bar"><i style="width:${s.none ? 0 : Math.max(4, s.score)}%"></i></span><b class="num">${s.none ? '\u2013' : s.score}</b><span>${fortWords(s)}${s.ready || s.none ? '' : '\u2026'}</span></span>`;
  }
  // the first view: the way into the fort, with its strength; the steps of the first setup while they are open
  function defendEntry() {
    if (!hasFort()) return townEntry();
    const s = Fort.strength(), g = Fort.guide(), fw = Fort.word();
    const line = s.none ? `Raiders meet your ${esc(fw.toLowerCase())}, never your ${N.town}. Raise its ${esc(Fort.nameOf('keep').toLowerCase())} to begin.` : g && !g.done ? `Step ${Math.min(3, g.step)} of 3: ${g.step === 2 ? `close a ring of ${esc(Fort.nameOf('wall').toLowerCase())}` : g.step === 3 ? `place a ${esc(Fort.nameOf('tower').toLowerCase())}` : 'raise the ' + esc(Fort.nameOf('keep').toLowerCase())}. A shield and an hour of income when it is done.` : s.word === 'weak' ? `A raider of your level wins ${s.stars} star${s.stars === 1 ? '' : 's'}. Strengthen it.` : `Raiders of your level win ${s.stars} star${s.stars === 1 ? '' : 's'} at most.`;
    return `<button type="button" class="btd-entry btf-entry${s.none || s.word === 'weak' ? ' none' : ''}" data-act="fort-open"><span class="btd-entry-ic">${glyph('shield', 24)}</span>` +
      `<span class="btd-entry-main"><b>Your ${esc(fw)}</b>${fortMeter(s)}<span>${line}</span></span><span class="btd-entry-n"><i>Open</i></span></button>`;
  }
  // the Fort tab: the fort at a glance, the test attack's last word, and the way in
  function fortTab() {
    const s = Fort.strength(), g = Fort.guide(), c = Fort.counts(), fw = esc(Fort.word()), T = Fort.lastTest, sp = Fort.armySpace();
    let h = `<div class="btf-card"><div class="btf-head"><span class="btd-entry-ic">${glyph('shield', 26)}</span><div><b>Your ${fw}</b><span class="micro">Level ${Fort.level()} \u00b7 ${Fort.side()} \u00d7 ${Fort.side()}${sp ? ` \u00b7 +${sp} army room` : ''}</span></div></div>` +
      `<p class="btf-lead">Raiders attack your ${fw.toLowerCase()}, never your ${N.town}. Nothing is ever taken: a raid you hold off wins you ${esc(W('trophies', 'Trophies').toLowerCase())}${Fort.FORT_PAY.heldMedals ? `, and the first each day ${Fort.FORT_PAY.heldMedals} ${esc(W('medals', 'Medals').toLowerCase())}` : ''}.</p>` +
      `<div class="btf-strength"><span class="tile-lbl">Strength</span>${fortMeter(s)}<span class="micro">${s.none ? 'Raise the ' + esc(Fort.nameOf('keep').toLowerCase()) + ' first.' : `A raider of your level wins ${s.stars} star${s.stars === 1 ? '' : 's'} and ${s.pct}% at most.`}</span></div>`;
    if (g && !g.done) {
      const st = (n, done, text) => `<li class="${done ? 'done' : g.step === n ? 'now' : ''}"><i>${done ? icon('check', 12) : n}</i><span>${text}</span></li>`;
      h += `<div class="btd-guide"><div class="btd-guide-top"><span class="tile-lbl">Build your ${fw.toLowerCase()} \u00b7 step ${Math.min(3, g.step)} of 3</span><button type="button" class="linkish" data-act="fort-skip">Skip</button></div>` +
        `<ol class="bt-steps">${st(1, g.keep, `Raise the <b>${esc(Fort.nameOf('keep'))}</b>`)}${st(2, g.closed, `Close a ring of <b>${esc(Fort.nameOf('wall'))}</b> round it`)}${st(3, g.tower, `Place a <b>${esc(Fort.nameOf('tower'))}</b>`)}</ol>` +
        `<p class="btd-fine micro">When it is done: a shield for ${Fort.FORT_PAY.setupShieldHours} hours and an hour of income.</p></div>`;
    }
    h += `<div class="btf-acts"><button type="button" class="btn big primary bt-wide" data-act="fort-open">${glyph('shield', 16)}<span>Open your ${fw.toLowerCase()}</span></button>` +
      `<button type="button" class="btn big bt-wide" data-act="fort-test"${s.none ? ' aria-disabled="true"' : ''}><span>Test attack</span></button></div>`;
    h += shelf('What stands', '') + `<div class="btd-kinds btf-kinds">` + ['keep', 'barracks', 'wall', 'tower', 'artillery', 'guard', 'trap', 'watch', 'store', 'gate'].map(id => { const lim = Fort.limit(id); return `<span class="btd-kind${!lim ? ' locked' : c[id] >= lim ? ' full' : !c[id] ? ' none' : ''}" data-why="${esc(lim ? `${Fort.nameOf(id)}: ${c[id]} of ${lim} placed. Tap Open your ${Fort.word().toLowerCase()} to place them` : `${Fort.nameOf(id)}: comes at a higher level`)}"><b class="num">${c[id]}/${lim}</b><small>${esc(Fort.nameOf(id))}</small></span>`; }).join('') + `</div>`;
    if (Fort.spare.length) h += `<p class="bt-note">${icon('info', 14)}<span>${Fort.spare.length} piece${Fort.spare.length === 1 ? '' : 's'} from your ${N.town} wait to be placed in your ${fw.toLowerCase()}, for nothing.</span></p>`;
    if (T && T.runs) h += `<p class="btd-fine micro">Last test attack: ${T.runs.map(r => `${r.stars} star${r.stars === 1 ? '' : 's'} ${r.pct}%`).join(', ')}.</p>`;
    return h;
  }
  // (a game without fort.js: the town's own pieces, as before)
  function townEntry() {
    const gl = Battle.defGlance(), none = !gl.placed, line = !gl.allowed ? `${esc(W('defences', 'Defences'))} open at ${N.town} level 2.` : none ? `Walls and towers fight off raids while you are away. None stand yet.` : weakLine(gl)[1];
    return `<button type="button" class="btd-entry${none ? ' none' : ''}" data-tabgo="defences"><span class="btd-entry-ic">${glyph('shield', 24)}</span>` +
      `<span class="btd-entry-main"><b>Defend your ${N.town}</b><span>${line}</span></span>` +
      `<span class="btd-entry-n"><b class="num">${gl.placed}<small> / ${gl.allowed}</small></b><i>${none ? 'Build' : 'Placed'}</i></span></button>`;
  }
  // the piece picked: its picture, name and level, what it does, then Upgrade (the price, or why not), Move, Remove
  function pieceHtml(d, small) {
    const def = defDef(d.id), up = Battle.defUpgradeInfo(M.sel.r, M.sel.c), D = BC.DEFENCES[d.id], i = d.lvl - 1, s = Sim.state;
    const facts = [D.hp ? `Health ${Fmt.n(D.hp[i])}` : '', D.dmg ? `Damage ${Fmt.n(D.dmg[i])}` : '', D.range ? `Reach ${rangeWord(D.range)}` : '', D.n ? `${D.n[i]} defenders` : ''].filter(Boolean).join(` ${MIDDOT} `);
    const poor = !up.max && !up.locked && s.credits < up.money;
    const upBit = up.max ? `<span class="btd-cant">${icon('check', 12)} Top level</span>`
      : up.locked ? `<span class="btd-cant">${icon('lock', 12)} Level ${up.next} at ${N.town} level ${up.locked}</span>`
      : `<button type="button" class="btn${poor ? '' : ' primary'}" data-act="up-def"${poor ? ' aria-disabled="true"' : ''}><span>Upgrade</span>${coin(up.money)}</button>`;
    return `<div class="btd-piece-top">${defPortrait(d.id, d.lvl, small ? 44 : 64)}<div class="bt-def-main"><div class="bt-unit-name">${esc(def.name)} ${lvlPill(d.lvl, R.maxDefLevel)}</div>` +
      `<div class="bt-def-text micro">${M.moving ? `${M.ui && M.ui.phone ? 'Tap' : 'Click'} a lit cell to move it there. Moving is free.` : esc(DEF_TEXT[d.id])}</div>${small ? '' : `<div class="bt-def-text micro">${esc(facts)}</div>`}` +
      (poor ? `<div class="btd-why micro">Level ${up.next} needs ${Fmt.n(up.money - s.credits)} more.</div>` : '') + `</div>` +
      `<button type="button" class="btn ghost btd-x" data-act="done" aria-label="Done">${icon('close', 14)}</button></div>` +
      `<div class="btd-piece-acts">${upBit}<button type="button" class="btn${M.moving ? ' active' : ''}" data-act="move-def"><span>${M.moving ? 'Moving' : 'Move'}</span></button>` +
      `<button type="button" class="btn danger" data-act="remove-def"><span>Remove</span>${plusCoin(Battle.defRefund(d))}</button></div>`;
  }
  // "Your defence at a glance": each kind placed and allowed, and the side an attacker would choose
  function weakLine(gl) {
    const tower = esc(defDef('tower').name.toLowerCase()), side = SIDE[gl.weakest] || '';
    if (!gl.room && gl.placed < gl.allowed && gl.state !== 'good') return ['warn', `${gl.state === 'none' ? `Nothing defends this ${N.town} yet` : `The ${side} side is out of reach`}, and no free ${N.land} is left. ${N.claim} first.`];
    if (gl.state === 'none') return ['warn', `Nothing defends this ${N.town} yet. Place a ${tower} first, or let Auto-arrange lay out what you can afford.`];
    if (gl.state === 'open') return ['warn', gl.kinds.some(k => (k.id === 'tower' || k.id === 'artillery') && k.n) ? `The ${side} side has no ${tower} in reach.` : `Nothing here can shoot. Add a ${tower}.`];
    if (gl.state === 'part') return ['warn', `Part of the ${side} side is out of reach of every ${tower}.`];
    return ['good', `Every side is in reach of a ${tower}.${gl.placed >= gl.allowed ? '' : gl.room ? ` You may still place ${gl.allowed - gl.placed} more.` : ` No free ${N.land} is left for more.`}`];
  }
  function glanceCard(gl, lead) {
    const [tone, line] = weakLine(gl), more = gl.state !== 'good' || (gl.room > 0 && gl.kinds.some(k => k.id !== 'wall' && k.n < k.limit));   // something Auto-arrange would add
    return `<div class="btd-glance"><div class="btd-glance-top"><span class="tile-lbl">Your defence at a glance</span><span class="num">${gl.placed} / ${gl.allowed}</span></div>` +
      `<div class="btd-kinds">${gl.kinds.map(k => `<span class="btd-kind${!k.limit ? ' locked' : k.n >= k.limit ? ' full' : !k.n ? ' none' : ''}" title="${esc(defDef(k.id).name)}">${defPortrait(k.id, 1, 32)}<b class="num">${k.n}/${k.limit}</b><small>${esc(defDef(k.id).name)}</small></span>`).join('')}</div>` +
      `<p class="btd-weak ${tone}">${tone === 'good' ? icon('check', 14) : icon('warn', 14)}<span>${line}</span></p>` +
      `<button type="button" class="btn big${lead && more ? ' primary' : ''} bt-wide" data-act="arrange">${glyph('shield', 16)}<span>Auto-arrange</span></button>` +
      `<p class="btd-fine micro">Shows a layout on the ${N.town} first. Nothing is spent until you accept.</p></div>`;
  }
  // a proposed layout: what it adds and moves, what it costs, Accept or Cancel; or why there is nothing to change
  function proposalHtml() {
    const p = M.proposal;
    if (p.same) {
      const gl = Battle.defGlance(), cheap = Math.min.apply(null, gl.kinds.filter(k => k.n < k.limit).map(k => Battle.defCost(k.id, 1)));
      const whyNot = gl.placed < gl.allowed && !gl.room ? `No free ${N.land} is left for another piece. ${N.claim}, or upgrade the pieces that stand.` : gl.placed >= gl.allowed ? `Every piece this ${N.town} level allows already stands where it would be put. Upgrade your pieces to make them stronger.` : Sim.state.credits < cheap ? `Your pieces already stand where they would be put, and the purse does not reach another: the cheapest costs ${Fmt.n(cheap)}.` : `Your pieces already stand where they would be put. Auto-arrange lays one line of ${esc(defDef('wall').name.toLowerCase())} round the ${N.town} and no more: place the rest yourself wherever you want them.`;
      return `<div class="btd-prop-main"><b>Nothing to change</b><span class="micro">${whyNot}</span></div><div class="btd-prop-acts"><button type="button" class="btn primary" data-act="arrange-no"><span>OK</span></button></div>`;
    }
    return `<div class="btd-prop-main"><b>Proposed layout</b><span class="micro">${p.adds ? `<i class="btd-key new"></i>${p.adds} new` : ''}${p.adds && p.moves ? ` ${MIDDOT} ` : ''}${p.moves ? `<i class="btd-key moved"></i>${p.moves} moved, free` : ''}${p.cost > Sim.state.credits ? ` ${MIDDOT} not enough money for all` : ''}</span></div>` +
      `<div class="btd-prop-acts"><button type="button" class="btn primary" data-act="arrange-yes"><span>Accept</span>${p.cost ? coin(p.cost) : ''}</button><button type="button" class="btn" data-act="arrange-no"><span>Cancel</span></button></div>`;
  }
  // the first placement moves on by itself: after the tower the wall is in hand, after the wall a piece is to be tapped
  function guideAdvance(g0) {
    const g = Battle.defGuide(); if (!g0 || !g) return;
    if (g.step === 3 && M.sel && Battle.pieceAt(M.sel.r, M.sel.c)) { Battle.defGuideDone(false); toast(`Your ${N.town} is defended. Auto-arrange can place the rest for you.`, 'good', { ms: 7000 }); return; }
    if (g.step === g0.step) return;
    if (g.step === 2) { M.placing = Sim.state.credits >= Battle.defCost('wall', 1) ? 'wall' : null; }
    else if (g.step === 3) { M.placing = null; M.sel = null; M.pick = true; }
  }
  function defAct(a) {
    const s = M.sel, ui = M.ui, phone = !!ui && ui.phone;
    if (a === 'done') { endEdit(); if (phone) ui.setPeek(false); }
    else if (a === 'go-build') { if (ui) ui.openPanel('build'); return; }
    else if (a === 'guide-skip') { Battle.defGuideDone(true); }
    else if (a === 'guide-go') {
      const g = Battle.defGuide(); if (!g) return;
      if (g.step === 3) { endEdit(); M.pick = true; if (phone) ui.setPeek(true); }
      else { const id = g.step === 1 ? 'tower' : 'wall', can = Battle.defCounts()[id] < Battle.defLimit(id) && Sim.state.credits >= Battle.defCost(id, 1); if (!can) { toast(why({ why: 'money' }), 'warn'); return; } if (!tryPlacing(id)) return; Sound.click(); }
    }
    else if (a === 'arrange') { const p = Battle.defArrange(); if (!p) return; endEdit(); M.proposal = p; Sound.click(); if (phone) ui.setPeek(!p.same); }
    else if (a === 'arrange-no') { endEdit(); if (phone) ui.setPeek(false); }
    else if (a === 'arrange-yes') {
      const p = M.proposal; if (!p) return;
      const r = Battle.applyArrange(p);
      if (!r.ok) { const q = Battle.defArrange(); M.proposal = q; toast(`The ${N.town} has changed. Here is a new layout.`, 'warn'); }
      else {
        Sound.click(); endEdit(); if (phone) ui.setPeek(false);
        toast([r.placed ? `${r.placed} placed` : '', r.moved ? `${r.moved} moved` : '', r.short ? `${r.short} left out: not enough money` : ''].filter(Boolean).join(` ${MIDDOT} `) || 'Nothing changed', r.short ? 'warn' : 'good');
        const g = Battle.defGuide(); if (g && g.step === 3) Battle.defGuideDone(false);       // the layout is in: the first placement is over
      }
    }
    else if (!s) return;
    else if (a === 'up-def') { const r = Battle.upgradeDef(s.r, s.c); if (r.ok) { Sound.click(); EngineAdapter.fx('pulse', s.r, s.c, 'ivory'); } else toast(r.why === 'money' && r.need ? `Need ${Fmt.n(r.need)} more` : why(r), 'warn'); }
    else if (a === 'move-def') M.moving = !M.moving;
    else if (a === 'remove-def') { const r = Battle.removeDef(s.r, s.c); if (r.ok) { Sound.click(); M.sel = null; M.moving = false; if (phone) ui.setPeek(false); } }
    syncMode(); if (M.render) M.render();
  }
  // hud.js hands every tap on a cell here first. True when the tap was about a defence piece.
  function cellClick(d) {
    if (!d || !Battle.unlocked() || typeof BattleTown === 'undefined') return false;
    const took = cellTap(d);
    if (took) M.shield = Date.now() + 450;      // the click that follows a touch must not press what has just appeared under the finger
    return took;
  }
  const shielded = e => { if (Date.now() < (M.shield || 0)) { e.stopPropagation(); e.preventDefault(); return true; } return false; };
  function cellTap(d) {
    const cell = BattleTown.cellAtScreen(d.x, d.y), ui = M.ui, g0 = Battle.defGuide();
    if (!editing()) {
      if (!cell || !ui || EngineAdapter.placing() || !Battle.pieceAt(cell.r, cell.c)) return false;
      const s = Sim.state; if (s.grid[d.r] && s.grid[d.r][d.c]) return false;        // a building's picture was tapped: that is a tap on the building
      M.tab = 'defences'; endEdit(); M.sel = cell;
      if (ui.panel === 'battle' && M.setTab) M.setTab('defences'); else ui.openPanel('battle');
      M.sel = cell;
      if (ui.phone) ui.setPeek(true);                                                // the town stays in view; the card sits above the sheet's handle
      guideAdvance(g0);
      syncMode(); if (M.render) M.render();
      return true;
    }
    if (M.proposal) return true;                                                     // a proposal waits for Accept or Cancel
    if (!cell) return true;
    const piece = Battle.pieceAt(cell.r, cell.c);
    M.whyNot = null;
    if (M.moving && M.sel) {
      const r = Battle.moveDef(M.sel.r, M.sel.c, cell.r, cell.c);
      if (r.ok) { M.sel = cell; M.moving = false; Sound.click(); } else { say(why(r)); Sound.error(); }
    } else if (piece) { M.sel = cell; M.placing = null; M.moving = false; M.pick = false; Sound.click(); }
    else if (M.placing) {
      const id = M.placing, r = Battle.placeDef(id, cell.r, cell.c);
      if (r.ok) { Sound.click(); EngineAdapter.fx('pulse', cell.r, cell.c, 'ivory'); M.last = { r: cell.r, c: cell.c, id }; if (Battle.defCounts()[id] >= Battle.defLimit(id) || Sim.state.credits < Battle.defCost(id, 1)) M.placing = null; }
      else { say(r.why === 'money' && r.need ? `Need ${Fmt.n(r.need)} more` : why(r)); Sound.error(); if (r.why === 'count' || r.why === 'money') M.placing = null; }
    } else if (!M.pick) M.sel = null;
    guideAdvance(g0);
    if (!busyEdit() && ui && ui.phone) ui.setPeek(false);
    if (typeof BattleTown !== 'undefined' && BattleTown.setHover) BattleTown.setHover(null);   // the cell under the pointer has just changed: the next move draws it afresh
    syncMode(); if (M.render) M.render();
    return true;
  }
  // phones: the sheet drops to its handle while the town is being tapped, so what is going on and the way out sit in
  // a card above it: the piece being placed, the piece picked (Upgrade, Move, Remove), or a proposed layout
  function strip() {
    const el = $('#bt-strip'); if (!el) return;
    const on = editing() && busyEdit() && !!M.ui && M.ui.phone;
    if (!on) { if (!el.hidden) el.hidden = true; return; }
    const sel = M.sel && Battle.pieceAt(M.sel.r, M.sel.c), g = Battle.defGuide(), tag = g ? `<span class="btd-step">Step ${g.step} of 3</span>` : '';
    let h, kind;
    if (M.proposal) { kind = 'prop'; h = proposalHtml(); }
    else if (sel) { kind = 'piece'; h = pieceHtml(sel, true); }
    else if (M.placing) {
      const id = M.placing, left = Math.max(0, Battle.defLimit(id) - Battle.defCounts()[id]), no = M.whyNot && M.whyNot.until > Date.now() ? M.whyNot.text : '';
      kind = 'place';
      h = `<span class="btd-strip-pic">${defPortrait(id, 1, 40)}</span><span class="btd-strip-main">${tag}<span class="bt-strip-name">${esc(defDef(id).name)} <small>${left} left</small></span>` +
        `<span class="bt-strip-hint${no ? ' no' : ''}">${no ? esc(no) : `Tap a lit cell ${MIDDOT} ${Fmt.n(Battle.defCost(id, 1))} each`}</span></span><button type="button" class="btn" data-act="done"><span>Done</span></button>`;
    } else {
      kind = 'place';
      h = `<span class="btd-strip-main">${tag}<span class="bt-strip-name">Tap one of your pieces</span><span class="bt-strip-hint">A card opens to upgrade, move or remove it</span></span><button type="button" class="btn" data-act="done"><span>Done</span></button>`;
    }
    const fresh = el.hidden || el.dataset.kind !== kind;
    if (el._h !== h) { el._h = h; el.innerHTML = h; el.dataset.kind = kind; }
    el.hidden = false;
    if (fresh) { el.classList.remove('in'); void el.offsetWidth; el.classList.add('in'); }   // a short rise when it appears or changes kind
  }
  // The Build menu's own shelf of defences (ui/panels.js asks, /*bt:build*/): the picture, the price, a line on what
  // each does, how many may stand at this town level, or from which level it opens. A tap goes to placing it.
  function lockLevel(id) { const first = R.defCount[id].findIndex(x => x > 0) + 1; return !Battle.unlocked() ? Math.max(R.battleFrom, first) : Battle.defLimit(id) < 1 ? Math.max(2, first) : 0; }
  function buildShelf() {
    if (hasFort()) {
      const open = Battle.unlocked(), c = Fort.counts(), fw = Fort.word();
      let h = shelf(W('defences', 'Defences'), open ? `in your ${esc(fw.toLowerCase())}` : `${GLYPH.sq} Locked ${MIDDOT} ${N.town} level ${R.battleFrom}`, { cls: 'tier-head btd-shelf' + (open ? '' : ' locked'), tagCls: open ? '' : 'warn' });
      h += `<p class="btd-build-lead">Defences stand in your ${esc(fw.toLowerCase())}, apart from the ${N.town}: raiders attack it, never the ${N.town} itself. Nothing is ever taken from you.</p>`;
      h += `<button type="button" class="btn big primary bt-wide btf-open" data-bfort="1"${open ? '' : ' aria-disabled="true"'}>${glyph('shield', 16)}<span>Open your ${esc(fw.toLowerCase())}</span></button>`;
      for (const id of Battle.DEF_IDS) {
        const d = defDef(id), lim = open ? Fort.limit(id) : R.defCount[id][R.battleFrom - 1], n = open ? c[id] : 0, lock = !open || lim < 1 ? Math.max(R.battleFrom, R.defCount[id].findIndex(x => x > 0) + 1) : 0, cost = Battle.defCost(id, 1);
        h += `<div class="card bcard btd-bcard${lock ? ' locked' : ''}" data-bdef="${id}" title="${esc(DEF_TEXT[id])}" role="button" tabindex="0"><i class="spine"></i>${defPortrait(id, 1, 64)}` +
          `<div class="card-main"><div class="name">${esc(d.name)}${lock ? '' : ` <span class="tag">${n} / ${lim}</span>`}</div>` +
          `<div class="card-meta">${lock ? `<span class="m lock">${icon('lock', 12)}${N.Town} level ${lock}</span>` : `<span class="m">Built in your ${esc(fw.toLowerCase())}</span>`}</div>` +
          `<div class="desc">${esc(DEF_TEXT[id])}</div></div><div class="card-side"><div class="cost">${Fmt.n(cost)}</div></div></div>`;
      }
      return h;
    }
    const open = Battle.unlocked(), counts = Battle.defCounts(), s = Sim.state, gl = Battle.defGlance();
    let h = shelf(W('defences', 'Defences'), open ? `${gl.placed} / ${gl.allowed} placed` : `${GLYPH.sq} Locked ${MIDDOT} ${N.town} level ${R.battleFrom}`, { cls: 'tier-head btd-shelf' + (open ? '' : ' locked'), tagCls: open ? '' : 'warn' });
    h += `<p class="btd-build-lead">Guard the ${N.town} against raids by other players. Nothing is ever taken from you: a raid that fails wins you ${esc(W('trophies', 'Trophies').toLowerCase())}.</p>`;
    for (const id of Battle.DEF_IDS) {
      const d = defDef(id), lock = lockLevel(id), lim = lock ? R.defCount[id][Math.max(lock, R.battleFrom) - 1] : Battle.defLimit(id), n = counts[id], cost = Battle.defCost(id, 1), full = !lock && n >= lim, poor = !lock && !full && s.credits < cost;
      h += `<div class="card bcard btd-bcard${lock ? ' locked' : poor ? ' poor' : ''}" data-bdef="${id}" title="${esc(DEF_TEXT[id])}" role="button" tabindex="0"><i class="spine"></i>${defPortrait(id, 1, 64)}` +
        `<div class="card-main"><div class="name">${esc(d.name)}${lock ? '' : ` <span class="tag">${n} / ${lim}</span>`}</div>` +
        `<div class="card-meta">${lock ? `<span class="m lock">${icon('lock', 12)}${N.Town} level ${lock} ${MIDDOT} up to ${lim}</span>` : `<span class="m">${full ? 'All placed' : `${lim - n} more may stand`}</span>`}</div>` +
        `<div class="desc">${esc(DEF_TEXT[id])}</div></div>` +
        `<div class="card-side"><div class="cost">${Fmt.n(cost)}</div>${poor ? `<div class="need">Need ${Fmt.n(cost - s.credits)}</div>` : ''}</div></div>`;
    }
    return h;
  }
  // at the top of the Build menu, once battles are open: the way down to that shelf, with how many stand
  function buildJump() {
    if (!Battle.unlocked()) return '';
    if (hasFort()) { const s = Fort.strength(); return `<button type="button" class="btd-jump${s.none || s.word === 'weak' ? ' none' : ''}" data-bfort="1">${glyph('shield', 18)}<span><b>Your ${esc(Fort.word().toLowerCase())}</b> ${esc(fortWords(s))}${s.none ? '' : ` ${s.score}`}</span><i>Open</i></button>`; }
    const gl = Battle.defGlance();
    return `<button type="button" class="btd-jump${gl.placed ? '' : ' none'}" data-bjump="1">${glyph('shield', 18)}<span><b>${esc(W('defences', 'Defences'))}</b> ${gl.placed} / ${gl.allowed} placed</span><i>Show</i></button>`;
  }
  function buildClick(e) {
    if (hasFort()) {
      const go = e.target.closest('[data-bfort]'), card = e.target.closest('.btd-bcard[data-bdef]');
      if (!go && !card) return false;
      if (!Battle.unlocked()) { Sound.error(); M.ui.toast(`${W('battles', 'Battles')} open at ${N.town} level ${R.battleFrom}`, 'warn', { chip: W('defences', 'Defences') }); return true; }
      if (EngineAdapter.placing()) M.ui.place(null);
      const id = card ? card.dataset.bdef : null;
      if (id && Fort.limit(id) < 1) { Sound.error(); M.ui.toast(`${defDef(id).name} opens at a higher ${N.town} level`, 'warn', { chip: W('defences', 'Defences') }); return true; }
      Sound.click(); openFort(id && Fort.counts()[id] < Fort.limit(id) ? { pick: id } : {});
      return true;
    }
    const jump = e.target.closest('[data-bjump]');
    if (jump) { const to = jump.parentNode.querySelector('.btd-shelf'), calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches; if (to) to.scrollIntoView({ block: 'start', behavior: calm ? 'auto' : 'smooth' }); Sound.click(); return true; }
    const card = e.target.closest('.btd-bcard[data-bdef]'); if (!card || !M.ui) return false;
    const id = card.dataset.bdef, lock = lockLevel(id), name = defDef(id).name;
    if (lock) { Sound.error(); M.ui.toast(`${name} opens at ${N.town} level ${lock}. Keep building: the level rises as the ${N.town} grows.`, 'warn', { chip: W('defences', 'Defences') }); return true; }
    if (Battle.defCounts()[id] >= Battle.defLimit(id)) { M.ui.toast(`${why({ why: 'count' })}. Tap one in the ${N.town} to upgrade it.`, 'warn', { chip: W('defences', 'Defences') }); placeFromBuild(null); return true; }
    if (Sim.state.credits < Battle.defCost(id, 1)) { Sound.error(); M.ui.toast(`${name}: need ${Fmt.n(Battle.defCost(id, 1) - Sim.state.credits)} more`, 'warn', { chip: W('defences', 'Defences') }); return true; }
    if (!Battle.defRoom()) { tryPlacing(id); return true; }
    Sound.click(); placeFromBuild(id);
    return true;
  }
  // open the Defences tab with a piece in hand (or none: the tab itself)
  function placeFromBuild(id) {
    const ui = M.ui; if (!ui) return;
    if (EngineAdapter.placing()) ui.place(null);
    M.tab = 'defences';
    if (ui.panel === 'battle' && M.setTab) M.setTab('defences'); else ui.openPanel('battle');
    if (M.setTab && M.tab !== 'defences') M.setTab('defences');
    startPlacing(id);
    syncMode(); if (M.render) M.render();
  }

  // ---------------------------------------------------------------- the HUD: the rail button, More, the key, results and promotions
  function hudBadge() { if (!Battle.unlocked()) return { n: 0, cls: '' }; const n = Battle.rewards().length + Battle.unseen(); if (!n && hasFort() && Fort.weak()) return { n: '!', cls: 'rose' }; return { n: n || 0, cls: 'amber' }; }
  function syncFab(on) {
    if (!hasFort()) return;
    let b = $('#fort-fab');
    if (!b) { document.body.insertAdjacentHTML('beforeend', `<button type="button" id="fort-fab" class="glass" hidden aria-label="Your ${esc(Fort.word().toLowerCase())}">${glyph('shield', 22)}<span class="fort-fab-lbl">${esc(Fort.word())}</span><span class="fort-fab-dot" hidden></span></button>`); b = $('#fort-fab'); b.addEventListener('click', () => { Sound.click(); openFort({}); }); }
    const weak = on && Fort.weak(), hide = !on || (M.ui && M.ui.panel && M.ui.phone);
    if (b.hidden !== !!hide) b.hidden = !!hide;
    const dot = b.querySelector('.fort-fab-dot'); if (dot.hidden !== !weak) dot.hidden = !weak;
    b.classList.toggle('weak', !!weak);
  }
  function syncUnlock(ui) {
    const on = Battle.unlocked();
    syncFab(on);
    if (document.body.hasAttribute('data-battle') !== on) document.body.toggleAttribute('data-battle', on);
    // UX-1219: Battle has its own button on the phone's dock from its unlock (style.css), the same place in all eight games, so it is
    // no longer a row under More
    const i = MORE_PANELS.indexOf('battle'); if (i >= 0) MORE_PANELS.splice(i, 1);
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
    $('#bt-strip').addEventListener('click', e => { if (shielded(e)) return; const b = e.target.closest('[data-act]'); if (b) defAct(b.dataset.act); });
    // a mouse over the town while a piece is being placed or moved: its ghost on the cell under the pointer
    const world = $('#world');
    if (world && typeof BattleTown !== 'undefined' && BattleTown.setHover) {
      world.addEventListener('pointermove', e => {
        if (e.pointerType !== 'mouse' || !editing() || !(M.placing || (M.moving && M.sel))) { BattleTown.setHover(null); return; }
        const r = world.getBoundingClientRect(), cell = BattleTown.cellAtScreen(e.clientX - r.left, e.clientY - r.top);
        if (!cell) { BattleTown.setHover(null); return; }
        const d = M.placing ? { id: M.placing, lvl: 1 } : Battle.pieceAt(M.sel.r, M.sel.c);
        if (!d) { BattleTown.setHover(null); return; }
        const ok = M.placing ? Battle.canPlaceDef(M.placing, cell.r, cell.c).ok : Battle.canStandDef(cell.r, cell.c);
        BattleTown.setHover({ r: cell.r, c: cell.c, id: d.id, lvl: d.lvl, ok });
        syncRing({ r: cell.r, c: cell.c, ok });                  // its reach goes with it
      });
      world.addEventListener('pointerleave', () => { BattleTown.setHover(null); syncRing(); });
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
      else if (d.kind === 'raided' && ui.started && hasFort()) { const e = d.entry, fw = Fort.word(); ui.toast(e.stars ? `Your ${fw.toLowerCase()} fell to ${e.name}: ${e.delta} ${W('trophies', 'Trophies').toLowerCase()}. Nothing was taken. Strengthen it.` : `Your ${fw.toLowerCase()} held against ${e.name}: +${e.delta} ${W('trophies', 'Trophies').toLowerCase()}${e.heldMedals ? `, +${e.heldMedals} ${W('medals', 'Medals').toLowerCase()} (the first held raid today)` : ''}`, e.stars ? 'warn' : 'good', { chip: W('battle', 'Battle'), ms: 9000, action: { label: e.stars ? 'Strengthen' : fw, fn: () => openFort({}) } }); }
      else if (d.kind === 'raided' && ui.started) { const e = d.entry; ui.toast(e.stars ? `${e.name} raided your station: ${e.delta} ${W('trophies', 'Trophies').toLowerCase()}. Nothing was taken.` : `Your defences held against ${e.name}: +${e.delta} ${W('trophies', 'Trophies').toLowerCase()}`, e.stars ? 'warn' : 'good', { chip: W('battle', 'Battle'), ms: 8000, action: { label: W('replay', 'Replay'), fn: () => Battle.watch(e) } }); }
      else if (d.kind === 'fort' && d.what === 'reward' && ui.started && !(window.FortEditor && FortEditor.state && FortEditor.state.view)) ui.toast(`Your ${Fort.word().toLowerCase()} is built: a shield for ${d.shieldHours} hours${d.money ? ` and ${Fmt.n(d.money)}` : ', and a reward on its way'}`, 'gold', { chip: W('battle', 'Battle'), ms: 8000 });
      else if (d.kind === 'away' && ui.started && ui.panel !== 'battle') {
        const T = W('trophies', 'Trophies').toLowerCase(), sign = d.delta > 0 ? '+' : d.delta < 0 ? GLYPH.minus : '';
        const pl = hasFort() ? Fort.word().toLowerCase() : 'station';
        const what = d.n === 1 ? (d.lost ? `Your ${pl} fell to a raid while you were away` : `Your ${pl} held off a raid while you were away`) : `${d.n} raids on your ${pl} while you were away: ${d.held} held off`;
        ui.toast(`${what}. ${sign}${Fmt.n(Math.abs(d.delta))} ${T}. Nothing was taken.${d.lost && hasFort() ? ' Strengthen it.' : d.revenge ? ' You can take revenge.' : ''}`, d.lost ? 'warn' : 'good', { chip: W('battle', 'Battle'), ms: 10000, action: d.lost && hasFort() ? { label: 'Strengthen', fn: () => openFort({}) } : { label: W('log', 'Log'), fn: () => BattlePanel.open('log') } });
      }
      else if (d.kind === 'trained' && ui.started && !Battle.queue.length && ui.panel !== 'battle') ui.toast(`Your ${W('army', 'Army').toLowerCase()} is trained and waiting`, 'good', { chip: W('battle', 'Battle'), action: { label: 'Open', fn: () => ui.openPanel('battle') } });
      else if (d.kind === 'spoils' && ui.started) ui.toast(`${W('loot', 'Loot')} from your battle has arrived`, 'good', { chip: W('battle', 'Battle') });
      syncUnlock(ui);
      if (ui.panel === 'battle' && M.render) M.render();
    });
    Sim.on('levelup', () => syncUnlock(ui));
    Sim.on('sector', () => { endEdit(); syncUnlock(ui); syncMode(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && (busyEdit() || M.moving) && editing() && !Overlays.anyOpen()) { e.stopPropagation(); defAct('done'); } }, true);
    syncUnlock(ui);
    setInterval(() => syncUnlock(ui), 3000);
  }

  // the panel joins the registry here, before hud.js reads it for the rail and the key letters
  const key = (typeof GAME_INFO !== 'undefined' && GAME_INFO && GAME_INFO.keys && GAME_INFO.keys.battle) || 'X';
  const at = PANEL_DEFS.findIndex(p => p.id === 'store');
  PANEL_DEFS.splice(at < 0 ? PANEL_DEFS.length : at, 0, { id: 'battle', label: W('battle', 'Battle'), icon: 'battle', key, hue: 'rose', battle: true });
  Panels.battle = panel;
  if (typeof ICONS !== 'undefined' && ICONS && !ICONS.battle) ICONS.battle = { d: G.battle };

  return { installHud, cellClick, badge: hudBadge, open(tab) { if (!M.ui) return; if (tab) M.tab = tab; M.ui.openPanel('battle'); if (tab && M.setTab) M.setTab(tab); }, buildShelf, buildJump, buildClick, place: placeFromBuild, get state() { return M; } };
})();
