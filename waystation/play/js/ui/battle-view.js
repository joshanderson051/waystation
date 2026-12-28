// ============================================================
// BUILD THE AGES — ui/battle-view.js
// The fight screen (BATTLES.md sections 1, 5, 7 and "Fight screen as built"): the full-screen scene a player watches
// and plays a raid in, and the replay viewer. Never loaded with the page: ui/battle-panel.js fetches it the first
// time a fight or a replay opens, the way ui/interiors.js fetches ui/interior-view.js. A game with no battles
// (Port Solace's own build) never asks for it.
//
//   BattleView.open({ base, army, seed, world, opponent: { name, trophies, league }, mode: 'fight' | 'replay',
//                     commands, onEnd(result, commands) [, townLevel, region, speed, onClose()] })  -> true | false
//   BattleView.showOutcome({ trophies, trophiesNow, loot: { money, medals }, moneyText, league, promoted, note })
//   BattleView.close()
//   BattleView.open({ mode: 'edit', base, world, onTap(cell, hit), onReady(view), onClose })   the fort editor's scene
//     (BATTLES.md section 21; ui/fort-editor.js): the player's own fort drawn as a raider will see it, the same ground,
//     pictures and walls, with no battle running. view.setBase(base), view.setMarks(m), view.cellAt(x, y),
//     view.screenOfCell(r, c); the editor's own bars go in view.el.edit (the bottom) and view.el.editTop.
//
// What is shown is what the core computed. The view owns no rule: it gives the player's taps to BattleCore.command at
// the tick the battle stands at and keeps every command the core accepted (the server replays exactly those), calls
// BattleCore.step on a fixed 100 ms tick from an accumulator, and draws between ticks from battle.U and the tick's
// events. Arrows in flight, lunges, dust and health bars are decoration laid over that state and never feed back.
//
// Its own PIXI.Application in its own canvas (PIXI is on the page for the town), so the town's engine is untouched;
// the town's frame loop is stopped while the fight covers it. The world's ground and building pictures are the art
// pack's; units and defence pieces are the pack's group `battle` when a world has it, and stand-ins drawn here until
// then (townsfolk sheets in the team colour with each role's gear, defence pieces built from blocks).
//
// Classic script; exports the global BattleView.
// ============================================================
'use strict';

const BattleView = (() => {
  const TAU = Math.PI * 2;
  // QA 1218: a rival's name with a long word steps down on a phone so the word stays whole (style.css .bv-name[data-long])
  const nameFit = s => { const n = Math.max(0, ...String(s).split(/\s+/).map(w => w.length)); return n >= 9 ? ' data-long="2"' : n >= 8 ? ' data-long' : ''; };
  const HW = 33, RATIO = 0.76, HH = HW * RATIO;             // engine/stage.js: ISO_HW, ISO_RATIO (a cell is a diamond 2 HW by 2 HH)
  const TICK = 100, FX = 1000;                               // ms a tick; fixed-point units a cell (BattleCore.rules.CELL)
  const MAX_STEPS = 24;                                      // ticks drawn with their events in one frame; more than that is caught up silently
  const SHADE_A = 0.4;                                       // every contact shadow in the scene
  const HOLD_MS = 230, HOLD_EVERY = 115, TAP_SLOP = 9;       // a held finger starts dropping after this long, then this often; a tap may wander this far
  const BAKE = 3;                                            // stand-in pictures are drawn at this many texture px per world px
  const PX_M = 26, UNIT_K = 0.84;                                           // world px a metre, for units photographed from models (a man of 1.75 m: 54 px)
  const ATK_MS = 560, FALL_MS = 900;                         // how long a modelled unit's attack and fall play
  const BIG3D = { breaker: 1, siege: 1, cavalry: 1 };        // modelled units drawn large: a phone takes their full sheet, not the lighter one (they blurred)

  const clamp = (v, a, b) => v < a ? a : v > b ? b : v, lerp = (a, b, t) => a + (b - a) * t;
  const ease = t => 1 - (1 - t) * (1 - t) * (1 - t), rand = (a, b) => a + Math.random() * (b - a);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
  const glob = { get pack() { return typeof ARTPACK !== 'undefined' && ARTPACK && typeof ARTPACK.url === 'function' ? ARTPACK : null; },
    get worldArt() { return typeof WORLDART !== 'undefined' && WORLDART ? WORLDART : null; },
    get regionArt() { return typeof REGIONART !== 'undefined' && REGIONART ? REGIONART : null; },
    get theme() { return typeof GAME_THEME !== 'undefined' && GAME_THEME ? GAME_THEME : {}; },
    get overlays() { return typeof Overlays !== 'undefined' && Overlays && typeof Overlays.sheet === 'function' && document.getElementById('sheet') ? Overlays : null; },
    get sound() { return typeof Sound !== 'undefined' && Sound && typeof Sound._ok === 'function' ? Sound : null; },
    get reduced() { try { return typeof Motion !== 'undefined' && Motion && typeof Motion.reduced === 'function' ? !!Motion.reduced() : matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; } },
    get townTicker() { try { return typeof EngineStage !== 'undefined' && EngineStage && EngineStage.app && EngineStage.app.ticker ? EngineStage.app.ticker : null; } catch (e) { return null; } },
    get lowTier() { try { return typeof Engine !== 'undefined' && !!Engine && !!Engine.perf && Engine.perf.tier === 0; } catch (e) { return false; } },
  };

  // ---------------------------------------------------------------- colour
  function rgb(hex) { const h = String(hex || '#888').replace('#', ''); const n = parseInt(h.length === 3 ? h.replace(/./g, '$&$&') : h.slice(0, 6), 16) || 0; return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
  const hex = (r, g, b) => '#' + [r, g, b].map(v => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');
  const toInt = c => { const p = rgb(c); return (p[0] << 16) | (p[1] << 8) | p[2]; };
  function mix(a, b, t) { const p = rgb(a), q = rgb(b); return hex(lerp(p[0], q[0], t), lerp(p[1], q[1], t), lerp(p[2], q[2], t)); }
  const lighten = (c, t) => mix(c, '#ffffff', t), darken = (c, t) => mix(c, '#000000', t);
  function hueOf(c) { const [r, g, b] = rgb(c).map(v => v / 255), mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; if (!d) return 0; const h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; return (h * 60 + 360) % 360; }
  // The defenders' colour: the same in every fight of a world, and never close to the attackers' own.
  function rivalOf(team) { const h = hueOf(team); return h > 180 && h < 280 ? '#F29A1F' : '#2D6BE4'; }

  // ---------------------------------------------------------------- drawing stand-ins (2D canvas, baked once a fight)
  function canvas(w, h) { const c = document.createElement('canvas'); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h)); return c; }
  // Brighter and cleaner than the photographs they come from: saturation and a lift, by hand (Safari has no ctx.filter).
  function brighten(cv, sat, lift, con) {
    con = con || 1;
    try {
      const g = cv.getContext('2d', { willReadFrequently: true }), im = g.getImageData(0, 0, cv.width, cv.height), d = im.data;
      for (let i = 0; i < d.length; i += 4) {
        if (!d[i + 3]) continue;
        const r = d[i], gr = d[i + 1], b = d[i + 2], l = 0.3 * r + 0.59 * gr + 0.11 * b;
        const C = v => (v - 128) * con + 128; d[i] = clamp(C((l + (r - l) * sat) * lift), 0, 255); d[i + 1] = clamp(C((l + (gr - l) * sat) * lift), 0, 255); d[i + 2] = clamp(C((l + (b - l) * sat) * lift), 0, 255);
      }
      g.putImageData(im, 0, 0);
    } catch (e) { /* a picture from another origin cannot be read: it stays as it is */ }
    return cv;
  }

  // One painter for everything built from blocks: grid units are cells from the piece's own centre, z is world px up.
  function Blocks(g, ox, oy, s) {
    const P = (x, y, z) => [ox + (x - y) * HW * s, oy + (x + y) * HH * s - (z || 0) * s];
    const face = (pts, fill, line) => { g.beginPath(); pts.forEach((p, i) => i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])); g.closePath(); g.fillStyle = fill; g.fill(); if (line !== false) { g.lineWidth = Math.max(1, 0.55 * s); g.strokeStyle = line || 'rgba(45,28,12,.6)'; g.lineJoin = 'round'; g.stroke(); } };
    const api = {
      P, face,
      // a box on the footprint [x0,x1] x [y0,y1] from z0 up to z1; m = { top, left, right } (left faces +y, right faces +x)
      box(x0, y0, x1, y1, z0, z1, m, lines) {
        face([P(x0, y1, z0), P(x1, y1, z0), P(x1, y1, z1), P(x0, y1, z1)], m.left);
        face([P(x1, y0, z0), P(x1, y1, z0), P(x1, y1, z1), P(x1, y0, z1)], m.right);
        face([P(x0, y0, z1), P(x1, y0, z1), P(x1, y1, z1), P(x0, y1, z1)], m.top);
        if (lines) {                                         // courses of stone, or the joints between planks
          g.save(); g.lineWidth = Math.max(1, 0.4 * s); g.strokeStyle = m.joint || 'rgba(45,28,12,.22)';
          const n = Math.max(1, Math.round((z1 - z0) / lines));
          for (let i = 1; i < n; i++) { const z = z0 + (z1 - z0) * i / n; let a = P(x0, y1, z), b = P(x1, y1, z); g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); a = P(x1, y0, z); g.moveTo(b[0], b[1]); g.lineTo(a[0], a[1]); g.stroke(); }
          g.restore();
        }
        return api;
      },
      // a four-sided roof to a point over the same footprint
      spire(x0, y0, x1, y1, z0, z1, m) {
        const a = P((x0 + x1) / 2, (y0 + y1) / 2, z1);
        face([P(x0, y1, z0), P(x1, y1, z0), a], m.left); face([P(x1, y0, z0), P(x1, y1, z0), a], m.right);
        return api;
      },
      // a pitched roof with its ridge along x
      gable(x0, y0, x1, y1, z0, z1, m) {
        const ym = (y0 + y1) / 2;
        face([P(x0, y1, z0), P(x1, y1, z0), P(x1, ym, z1), P(x0, ym, z1)], m.left);
        face([P(x1, y0, z0), P(x1, y1, z0), P(x1, ym, z1)], m.right);
        return api;
      },
      pole(x, y, z0, z1, colour, w) { const a = P(x, y, z0), b = P(x, y, z1); g.lineCap = 'round'; g.strokeStyle = 'rgba(45,28,12,.75)'; g.lineWidth = (w || 1.6) * s + s * 0.8; g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke(); g.strokeStyle = colour; g.lineWidth = (w || 1.6) * s; g.stroke(); return api; },
      flag(x, y, z, colour, len) { const a = P(x, y, z), l = (len || 9) * s; g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(a[0] + l, a[1] + l * 0.28); g.lineTo(a[0] + l * 0.15, a[1] + l * 0.62); g.lineTo(a[0], a[1] + l * 0.6); g.closePath(); g.fillStyle = colour; g.fill(); g.lineWidth = Math.max(1, 0.5 * s); g.strokeStyle = 'rgba(45,28,12,.7)'; g.stroke(); return api; },
      beam(a, b, colour, w) { const p = P(a[0], a[1], a[2]), q = P(b[0], b[1], b[2]); g.lineCap = 'round'; g.strokeStyle = 'rgba(45,28,12,.8)'; g.lineWidth = w * s + s; g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(q[0], q[1]); g.stroke(); g.strokeStyle = colour; g.lineWidth = w * s; g.stroke(); return api; },
      ball(x, y, z, r, colour) { const p = P(x, y, z); const gr = g.createRadialGradient(p[0] - r * s * 0.3, p[1] - r * s * 0.35, r * s * 0.1, p[0], p[1], r * s); gr.addColorStop(0, lighten(colour, 0.45)); gr.addColorStop(1, darken(colour, 0.25)); g.beginPath(); g.arc(p[0], p[1], r * s, 0, TAU); g.fillStyle = gr; g.fill(); g.lineWidth = Math.max(1, 0.5 * s); g.strokeStyle = 'rgba(45,28,12,.7)'; g.stroke(); return api; },
    };
    return api;
  }
  const MAT = [   // by defence level: timber, stone, dressed stone
    { top: '#DDB274', left: '#BC8A4C', right: '#93652F', joint: 'rgba(70,40,12,.28)', cap: '#8A5A2C' },
    { top: '#DDD3BC', left: '#BDB096', right: '#8E826A', joint: 'rgba(60,50,35,.3)', cap: '#8E8878' },
    { top: '#EFE6CF', left: '#D3C6A8', right: '#A3967A', joint: 'rgba(70,60,40,.26)', cap: '#A39A82' },
  ];
  const ROOF = { top: '#D9683E', left: '#C4532F', right: '#9C3D22' }, TIMBER = { top: '#B98850', left: '#9A6C3A', right: '#7A5128' }, IRON = '#4A4E57';
  const tone = (m, k) => ({ top: k < 0 ? darken(m.top, -k) : lighten(m.top, k), left: k < 0 ? darken(m.left, -k) : lighten(m.left, k), right: k < 0 ? darken(m.right, -k) : lighten(m.right, k), joint: m.joint });

  // A defence piece without a picture of its own: the one painter every screen shares (js/battle-pieces.js), so a
  // world with no battle art shows the same walls in its town, on its cards and here.
  const drawPiece = (id, lvl, rival, mask) => BattlePieces.draw(id, lvl, rival, mask, BAKE);
  // A building whose picture did not arrive: a plain house in its tier's colour, so the town is still whole.
  function drawHouse(tier, lvl) {
    const s = BAKE, w = 2 * HW * s + 8 * s, h = 130 * s, cv = canvas(w, h), g = cv.getContext('2d'), ox = w / 2, oy = h - HH * s - 4 * s, B = Blocks(g, ox, oy, s);
    const wall = [MAT[2], { top: '#F1E6CF', left: '#E3CFA6', right: '#BFA77A' }, { top: '#F1E0D0', left: '#E2BFA2', right: '#BD9474' }, { top: '#E6ECF2', left: '#C9D3DE', right: '#A2AEBC' }, { top: '#F4EBD0', left: '#E6D39A', right: '#C0A965' }][tier] || MAT[1];
    const a = tier === 0 ? 0.44 : 0.38, z = (tier === 0 ? 30 : 18 + tier * 3) + lvl * 5;
    B.box(-a, -a, a, a, 0, z, wall, 8);
    g.fillStyle = 'rgba(40,26,14,.8)'; const d = [B.P(-0.07, a, 0), B.P(0.09, a, 0), B.P(0.09, a, z * 0.5), B.P(-0.07, a, z * 0.5)]; B.face(d, '#4A2F1A');
    if (tier === 0) B.spire(-a - 0.04, -a - 0.04, a + 0.04, a + 0.04, z, z + 26, ROOF).pole(0, 0, z + 24, z + 40, '#6B4A2A', 1.4).flag(0, 0, z + 40, '#F4C542', 11);
    else B.gable(-a - 0.04, -a - 0.04, a + 0.04, a + 0.04, z, z + 15, ROOF);
    return { cv, ax: ox / w, ay: oy / h };
  }
  // The battlefield's own ground (world.ground in the world's battle content): painted here, tileable, bright and clean,
  // with soft patches of colour and a sprinkle of small things, so the figures stand out the way they do in the best
  // mobile strategy games. { base, light, dark, specks: [colours], tufts: true|false, plates: true (a station deck) }.
  function paintGround(G, n) {
    const c = canvas(n, n), g = c.getContext('2d');
    let st = 0x9E3779B9; const r = () => { st ^= st << 13; st >>>= 0; st ^= st >>> 17; st ^= st << 5; st >>>= 0; return st / 4294967296; };
    const wrap = (fn) => { for (const dx of [-n, 0, n]) for (const dy of [-n, 0, n]) fn(dx, dy); };   // everything near an edge is drawn again on the far side
    g.fillStyle = G.base; g.fillRect(0, 0, n, n);
    if (G.plates) {
      const P = n / 4;
      for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
        const k = r(); g.fillStyle = k < 0.33 ? G.light : k < 0.66 ? G.base : mix(G.base, G.dark, 0.35); g.fillRect(x * P + 2, y * P + 2, P - 4, P - 4);
        const gr = g.createLinearGradient(x * P, y * P, x * P + P, y * P + P); gr.addColorStop(0, 'rgba(255,255,255,.18)'); gr.addColorStop(1, 'rgba(0,0,0,.08)'); g.fillStyle = gr; g.fillRect(x * P + 2, y * P + 2, P - 4, P - 4);
        g.fillStyle = G.dark; for (const [bx, by] of [[10, 10], [P - 10, 10], [10, P - 10], [P - 10, P - 10]]) { g.beginPath(); g.arc(x * P + bx, y * P + by, 2.6, 0, TAU); g.fill(); }
        if (r() < 0.05) { g.save(); g.beginPath(); g.rect(x * P + 2, y * P + P - 16, P - 4, 12); g.clip(); for (let i = -2; i < P / 10 + 2; i++) { g.fillStyle = i % 2 ? '#F2C230' : '#2A2D33'; g.beginPath(); g.moveTo(x * P + i * 10, y * P + P - 4); g.lineTo(x * P + i * 10 + 10, y * P + P - 16); g.lineTo(x * P + i * 10 + 20, y * P + P - 16); g.lineTo(x * P + i * 10 + 10, y * P + P - 4); g.fill(); } g.restore(); }
      }
      g.strokeStyle = G.dark; g.lineWidth = 3; for (let i = 0; i <= 4; i++) { g.beginPath(); g.moveTo(i * P, 0); g.lineTo(i * P, n); g.moveTo(0, i * P); g.lineTo(n, i * P); g.stroke(); }
      for (let i = 0; i < 10; i++) { const x = Math.floor(r() * 4) * P, y = Math.floor(r() * 4) * P + P * (0.2 + r() * 0.6); g.fillStyle = 'rgba(92,224,255,.95)'; g.fillRect(x - 2, y - 5, 4, 10); g.fillStyle = 'rgba(92,224,255,.25)'; g.fillRect(x - 5, y - 9, 10, 18); }
      return c;
    }
    // soft patches, large: lighter and darker blobs, each drawn on all sides so the tile meets itself
    for (let i = 0; i < 26; i++) {
      const x = r() * n, y = r() * n, rad = n * (0.08 + r() * 0.16), col = r() < 0.55 ? G.light : G.dark, a = 0.45 + r() * 0.35;
      wrap((dx, dy) => { const gr = g.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, rad); const [R, Gg, B] = rgb(col); gr.addColorStop(0, `rgba(${R},${Gg},${B},${a})`); gr.addColorStop(1, `rgba(${R},${Gg},${B},0)`); g.fillStyle = gr; g.beginPath(); g.arc(x + dx, y + dy, rad, 0, TAU); g.fill(); });
    }
    // tufts: little fans of blades, lighter on top
    if (G.tufts !== false) for (let i = 0; i < n * 0.55; i++) {
      const x = r() * n, y = r() * n, s = 3 + r() * 4, dark = mix(G.dark, '#000000', 0.12), lite = mix(G.light, '#ffffff', 0.25);
      wrap((dx, dy) => { if (x + dx < -12 || x + dx > n + 12 || y + dy < -12 || y + dy > n + 12) return; g.lineCap = 'round'; for (let b = -2; b <= 2; b++) { g.strokeStyle = b % 2 ? dark : lite; g.lineWidth = 1.6; g.beginPath(); g.moveTo(x + dx + b * 0.8, y + dy); g.lineTo(x + dx + b * s * 0.45, y + dy - s * (1 - Math.abs(b) * 0.15)); g.stroke(); } });
    }
    // specks: flowers, pebbles, petals; few
    const sp = G.specks || [];
    for (let i = 0; i < n * 0.06 && sp.length; i++) {
      const x = r() * n, y = r() * n, col = sp[Math.floor(r() * sp.length)], s = 1.3 + r() * 1.3;
      wrap((dx, dy) => { if (x + dx < -6 || x + dx > n + 6 || y + dy < -6 || y + dy > n + 6) return; g.fillStyle = 'rgba(0,0,0,.18)'; g.beginPath(); g.ellipse(x + dx + 0.8, y + dy + 1.2, s, s * 0.7, 0, 0, TAU); g.fill(); g.fillStyle = col; g.beginPath(); g.arc(x + dx, y + dy, s, 0, TAU); g.fill(); g.fillStyle = 'rgba(255,255,255,.55)'; g.beginPath(); g.arc(x + dx - s * 0.35, y + dy - s * 0.35, s * 0.35, 0, TAU); g.fill(); });
    }
    return c;
  }
  // a station's wreckage: plates of hull metal, a few still glowing
  const METAL_A = { top: '#C9D3DE', left: '#8E9BAA', right: '#6F7B89' }, METAL_B = { top: '#9AA6B4', left: '#6A7584', right: '#535D6A' }, METAL_HOT = { top: '#FFB25A', left: '#E2742A', right: '#B5531C' };
  function drawRubble(seed, big, metal) {
    const s = 2, w = 2 * HW * s, h = 2 * HH * s + 20 * s, cv = canvas(w, h), g = cv.getContext('2d'), ox = w / 2, oy = h - HH * s;
    let st = seed * 7919 + 13; const r = () => { st = (st * 1103515245 + 12345) & 0x7fffffff; return st / 0x7fffffff; };
    g.save(); g.translate(ox, oy); g.scale(1, RATIO);
    const gr = g.createRadialGradient(0, 0, 4 * s, 0, 0, HW * s * 0.95); gr.addColorStop(0, 'rgba(60,44,28,.5)'); gr.addColorStop(0.6, 'rgba(70,52,32,.28)'); gr.addColorStop(1, 'rgba(70,52,32,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(0, 0, HW * s, 0, TAU); g.fill(); g.restore();
    const B = Blocks(g, ox, oy, s), n = big ? 30 : 20;
    const stones = []; for (let i = 0; i < n; i++) stones.push([(r() - 0.5) * 0.74, (r() - 0.5) * 0.74, 0.025 + r() * r() * 0.075, 1 + r() * r() * (big ? 7 : 5), r()]);
    stones.sort((a, b) => (a[0] + a[1]) - (b[0] + b[1]));
    for (const [x, y, k, z, c] of stones) { const m = metal ? (c < 0.5 ? METAL_A : c < 0.85 ? METAL_B : METAL_HOT) : c < 0.35 ? MAT[1] : c < 0.6 ? TIMBER : c < 0.8 ? ROOF : MAT[2]; B.box(x - k, y - k * (0.6 + c * 0.6), x + k, y + k * (0.6 + c * 0.6), 0, z, tone(m, -0.04 - c * 0.1)); }
    if (!metal) for (let i = 0; i < (big ? 5 : 3); i++) { const a = B.P((r() - 0.5) * 0.6, (r() - 0.5) * 0.6, 2), d = (r() - 0.5) * 2; g.lineCap = 'round'; g.strokeStyle = 'rgba(40,24,10,.85)'; g.lineWidth = 3.4 * s; g.beginPath(); g.moveTo(a[0] - 9 * s, a[1] - d * 3 * s); g.lineTo(a[0] + 9 * s, a[1] + d * 3 * s); g.stroke(); g.strokeStyle = '#7A5630'; g.lineWidth = 2.2 * s; g.stroke(); }   // a few fallen beams
    return { cv, ax: 0.5, ay: oy / h };
  }

  // The small pictures every effect is made of, on one sheet so they draw in one batch.
  const FX_CELLS = { puff: [0, 0, 64, 64], glow: [64, 0, 64, 64], ring: [128, 0, 128, 128], shade: [0, 64, 64, 32], tring: [64, 64, 64, 32], spark: [0, 96, 16, 16], chunk: [16, 96, 12, 12], arrow: [32, 96, 28, 8],
    stone: [0, 112, 16, 16], plus: [16, 112, 16, 16], star: [32, 104, 24, 24], bolt: [64, 96, 28, 8], white: [96, 96, 8, 8], crack: [0, 128, 96, 96], leaf: [100, 110, 10, 10], aura: [128, 128, 96, 48], cross: [96, 128, 28, 28],
    flame: [128, 176, 32, 48], pill: [160, 176, 32, 12], pillbg: [160, 192, 32, 16], disc: [192, 176, 64, 32], ember: [160, 212, 12, 12],
    streak: [176, 244, 64, 8], flag: [224, 208, 28, 34], scorch: [96, 228, 64, 28] };
  function drawFxSheet() {
    const cv = canvas(256, 256), g = cv.getContext('2d');
    const radial = (x, y, r, stops) => { const gr = g.createRadialGradient(x, y, 0, x, y, r); stops.forEach(([o, c]) => gr.addColorStop(o, c)); g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); };
    radial(32, 32, 31, [[0, 'rgba(255,255,255,.95)'], [0.45, 'rgba(255,255,255,.6)'], [0.8, 'rgba(255,255,255,.16)'], [1, 'rgba(255,255,255,0)']]);                       // puff
    radial(96, 32, 31, [[0, 'rgba(255,255,255,.82)'], [0.3, 'rgba(255,255,255,.42)'], [0.62, 'rgba(255,255,255,.1)'], [1, 'rgba(255,255,255,0)']]);   // (softer at the heart since BATTLES.md 23: tinted light, never a white blot)                      // glow
    g.save(); g.translate(192, 64); g.lineWidth = 7; g.strokeStyle = 'rgba(255,255,255,.95)'; g.beginPath(); g.arc(0, 0, 56, 0, TAU); g.stroke(); g.lineWidth = 14; g.strokeStyle = 'rgba(255,255,255,.18)'; g.stroke(); g.restore();   // ring
    g.save(); g.translate(32, 80); g.scale(1, 0.5); radial(0, 0, 31, [[0, 'rgba(10,22,12,.9)'], [0.55, 'rgba(10,22,12,.5)'], [1, 'rgba(10,22,12,0)']]); g.restore();           // shade
    g.save(); g.translate(96, 80); g.scale(1, 0.5); g.lineWidth = 5; g.strokeStyle = '#fff'; g.beginPath(); g.arc(0, 0, 26, 0, TAU); g.stroke(); g.globalAlpha = 0.28; g.fillStyle = '#fff'; g.fill(); g.restore();   // tring
    radial(8, 104, 7.5, [[0, '#fff'], [0.5, 'rgba(255,255,255,.9)'], [1, 'rgba(255,255,255,0)']]);                                                                      // spark
    g.fillStyle = '#fff'; g.beginPath(); g.moveTo(17, 99); g.lineTo(25, 97); g.lineTo(27, 105); g.lineTo(20, 107); g.closePath(); g.fill();                              // chunk
    g.fillStyle = '#5A3A1C'; g.fillRect(33, 99.2, 21, 1.8); g.fillStyle = '#E9EDF2'; g.beginPath(); g.moveTo(59, 100); g.lineTo(52, 97); g.lineTo(52, 103); g.closePath(); g.fill();   // arrow
    g.fillStyle = '#F4F1E6'; g.beginPath(); g.moveTo(33, 100); g.lineTo(38, 97.2); g.lineTo(40, 100); g.lineTo(38, 102.8); g.closePath(); g.fill();
    { const gr = g.createRadialGradient(6, 117, 1, 8, 120, 7.5); gr.addColorStop(0, '#E8E4DA'); gr.addColorStop(1, '#6F6A60'); g.fillStyle = gr; g.beginPath(); g.arc(8, 120, 7, 0, TAU); g.fill(); g.lineWidth = 1; g.strokeStyle = 'rgba(40,30,20,.8)'; g.stroke(); }   // stone
    g.fillStyle = '#fff'; g.fillRect(22, 114, 4, 12); g.fillRect(18, 118, 12, 4);                                                                                         // plus
    g.save(); g.translate(44, 116); g.fillStyle = '#fff'; g.beginPath(); for (let i = 0; i < 8; i++) { const a = i * TAU / 8, r = i % 2 ? 2.6 : 11; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); } g.closePath(); g.fill(); g.restore();   // star
    g.fillStyle = '#3B3F47'; g.fillRect(65, 98.6, 22, 2.8); g.fillStyle = '#F2F4F7'; g.beginPath(); g.moveTo(92, 100); g.lineTo(84, 96.5); g.lineTo(84, 103.5); g.closePath(); g.fill();   // bolt
    g.fillStyle = '#fff'; g.fillRect(96, 96, 8, 8);                                                                                                                       // white
    g.save(); g.translate(48, 176); g.lineCap = 'round'; g.lineJoin = 'round';                                                                                           // crack
    const crack = (pts, w) => { g.beginPath(); pts.forEach((p, i) => i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])); g.strokeStyle = 'rgba(20,12,6,.9)'; g.lineWidth = w; g.stroke(); g.strokeStyle = 'rgba(255,240,210,.35)'; g.lineWidth = w * 0.3; g.translate(0.8, 0.8); g.stroke(); g.translate(-0.8, -0.8); };
    crack([[-6, -40], [2, -24], [-8, -10], [4, 4], [-4, 20], [6, 38]], 3.2); crack([[2, -24], [20, -30], [32, -22]], 2.4); crack([[-8, -10], [-26, -4], [-36, 6]], 2.4); crack([[4, 4], [22, 12], [30, 26]], 2.2); crack([[-4, 20], [-20, 30]], 2);
    g.restore();
    g.fillStyle = '#fff'; g.beginPath(); g.ellipse(105, 115, 4.5, 2.4, 0.6, 0, TAU); g.fill();                                                                             // leaf
    g.save(); g.translate(176, 152); g.scale(1, 0.5); radial(0, 0, 46, [[0, 'rgba(255,255,255,0)'], [0.55, 'rgba(255,255,255,.1)'], [0.82, 'rgba(255,255,255,.75)'], [1, 'rgba(255,255,255,0)']]); g.restore();   // aura
    g.save(); g.translate(110, 142); g.lineCap = 'round'; g.strokeStyle = '#fff'; g.lineWidth = 5; g.beginPath(); g.moveTo(-9, -9); g.lineTo(9, 9); g.moveTo(9, -9); g.lineTo(-9, 9); g.stroke(); g.restore();   // cross
    // flame: a teardrop, white at the heart (tinted orange and yellow, drawn additive)
    g.save(); g.translate(144, 218); { const gr = g.createRadialGradient(0, -6, 1, 0, -10, 22); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.45, 'rgba(255,255,255,.75)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.beginPath(); g.moveTo(0, -40); g.bezierCurveTo(9, -22, 15, -8, 12, 2); g.bezierCurveTo(8, 9, -8, 9, -12, 2); g.bezierCurveTo(-15, -8, -9, -22, 0, -40); g.fill(); } g.restore();
    // pill: a health bar's fill, rounded with a light top; pillbg: its dark case
    const pill = (x, y, w, h, fill) => { g.beginPath(); g.roundRect(x, y, w, h, h / 2); g.fillStyle = fill; g.fill(); };
    pill(161, 177, 30, 10, '#fff'); g.globalAlpha = 0.35; pill(163, 178, 26, 3.5, '#fff'); g.globalAlpha = 1;
    pill(160, 192, 32, 16, 'rgba(18,12,8,.92)'); g.lineWidth = 1.5; g.strokeStyle = 'rgba(255,255,255,.55)'; g.beginPath(); g.roundRect(160.75, 192.75, 30.5, 14.5, 7.25); g.stroke();
    // disc: the ground under a unit of the army, soft in the middle with a bright rim
    g.save(); g.translate(224, 192); g.scale(1, 0.5); { const gr = g.createRadialGradient(0, 0, 0, 0, 0, 30); gr.addColorStop(0, 'rgba(255,255,255,.28)'); gr.addColorStop(0.72, 'rgba(255,255,255,.22)'); gr.addColorStop(0.86, 'rgba(255,255,255,.95)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.beginPath(); g.arc(0, 0, 30, 0, TAU); g.fill(); } g.restore();
    radial(166, 218, 5.5, [[0, '#fff'], [0.4, 'rgba(255,255,255,.85)'], [1, 'rgba(255,255,255,0)']]);                                                                   // ember
    // streak: the light a shot leaves behind it, faint at its tail and bright at its head (BATTLES.md 24)
    { const gr = g.createLinearGradient(176, 0, 240, 0); gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.75, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(255,255,255,1)'); g.fillStyle = gr; g.beginPath(); g.moveTo(176, 248); g.quadraticCurveTo(208, 245.4, 238, 245.2); g.arc(238, 248, 2.8, -Math.PI / 2, Math.PI / 2); g.quadraticCurveTo(208, 250.6, 176, 248); g.fill(); }
    // flag: a pennant on its pole, white (tinted the army's colour where it lands)
    g.save(); g.translate(226, 208); g.fillStyle = 'rgba(40,24,10,.9)'; g.fillRect(1, 1, 3, 33); g.fillStyle = '#fff'; g.beginPath(); g.moveTo(4, 2); g.lineTo(26, 8); g.lineTo(18, 13); g.lineTo(26, 19); g.lineTo(4, 22); g.closePath(); g.fill(); g.fillStyle = 'rgba(0,0,0,.18)'; g.beginPath(); g.moveTo(4, 14); g.lineTo(22, 16); g.lineTo(26, 19); g.lineTo(4, 22); g.closePath(); g.fill(); g.fillStyle = '#FFE27A'; g.beginPath(); g.arc(2.5, 1.5, 2.2, 0, TAU); g.fill(); g.restore();
    // scorch: burnt ground, ragged, dark at its heart (drawn flat on the ground under what burned)
    g.save(); g.translate(128, 242); g.scale(1, 0.5); for (let i = 0; i < 9; i++) { const a = i * TAU / 9, d = 5 + (i * 37 % 5); radial(Math.cos(a) * d, Math.sin(a) * d, 9 + (i * 13 % 5), [[0, 'rgba(255,255,255,.55)'], [1, 'rgba(255,255,255,0)']]); } radial(0, 0, 18, [[0, 'rgba(255,255,255,.95)'], [0.6, 'rgba(255,255,255,.5)'], [1, 'rgba(255,255,255,0)']]); g.restore();
    return cv;
  }

  // ---------------------------------------------------------------- stand-in units
  // Until a world has its battle pictures, each role is one of the townsfolk's own walking sheets with the role's
  // gear drawn on, a band of the team colour and a dark edge so it reads at 15 px; riders and engines are drawn here.
  // Every stand-in sheet has the townsfolk's layout (8 columns; rows front, back, left, right, idle).
  const STAND = {
    line:    { from: ['security', 'crew'], h: 38, gear: 'shield spear' },
    ranged:  { from: ['crew', 'dockworker'], h: 36, gear: 'bow' },
    shield:  { from: ['security', 'officer'], h: 46, gear: 'tower' },
    raider:  { from: ['dockworker', 'crew'], h: 34, gear: 'sack' },
    breaker: { from: ['dockworker', 'crew'], h: 38, gear: 'mallet' },
    cavalry: { from: ['officer', 'security'], h: 54, gear: 'horse', cell: [88, 104, 98] },
    siege:   { from: [], h: 50, gear: 'engine', cell: [92, 88, 80] },
    healer:  { from: ['passenger_b', 'passenger_a'], h: 38, gear: 'staff', pale: true },
    hero1:   { from: ['officer', 'security'], h: 54, gear: 'banner shield', hero: true, cell: [72, 104, 98] },
    hero2:   { from: ['trader_alien', 'officer'], h: 52, gear: 'bow', hero: true, cell: [72, 104, 98] },
    guard:   { from: ['security', 'officer'], h: 38, gear: 'shield spear', rival: true },
  };
  const ROW_DIR = [1, -1, -1, 1, 1];                          // which way the gear hand is, by row (front, back, left, right, idle)
  function drawGear(g, what, row, i, cx, by, col, behind) {
    const d = ROW_DIR[row], dark = 'rgba(40,24,10,.9)', back = row === 1;
    const line = (x0, y0, x1, y1, c, w) => { g.lineCap = 'round'; g.strokeStyle = dark; g.lineWidth = w + 1.6; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); g.strokeStyle = c; g.lineWidth = w; g.stroke(); };
    const has = k => what.indexOf(k) >= 0;
    if (behind) {
      if (has('spear')) { line(cx - d * 13, by - 6, cx - d * 15, by - 70, '#9A6C3A', 1.8); g.fillStyle = '#E3E7EC'; g.beginPath(); g.moveTo(cx - d * 15, by - 78); g.lineTo(cx - d * 12, by - 68); g.lineTo(cx - d * 18, by - 68); g.closePath(); g.fill(); g.lineWidth = 0.8; g.strokeStyle = dark; g.stroke(); }
      if (has('banner')) { line(cx - d * 8, by - 30, cx - d * 9, by - 94, '#7A5128', 2); g.fillStyle = col; g.beginPath(); g.moveTo(cx - d * 9, by - 93); g.lineTo(cx - d * 9 + d * 18, by - 89 + Math.sin(i * 0.8) * 1.5); g.lineTo(cx - d * 9 + d * 15, by - 82); g.lineTo(cx - d * 9 + d * 18, by - 76 + Math.sin(i * 0.8 + 1) * 1.5); g.lineTo(cx - d * 9, by - 78); g.closePath(); g.fill(); g.lineWidth = 1; g.strokeStyle = dark; g.stroke(); g.fillStyle = '#F4C542'; g.beginPath(); g.arc(cx - d * 9, by - 95, 2.6, 0, TAU); g.fill(); g.stroke(); }
      if (has('sack') && !back) { g.fillStyle = '#C9A76A'; g.beginPath(); g.ellipse(cx - d * 9, by - 46, 8, 10, 0, 0, TAU); g.fill(); g.lineWidth = 1.2; g.strokeStyle = dark; g.stroke(); }
      if (back) drawGear(g, what, 4, i, cx, by, col, false);  // seen from behind, what the hands hold is on the far side
      return;
    }
    if (back) { if (has('sack')) { g.fillStyle = '#C9A76A'; g.beginPath(); g.ellipse(cx + 2, by - 44, 9, 11, 0, 0, TAU); g.fill(); g.lineWidth = 1.2; g.strokeStyle = dark; g.stroke(); } return; }
    if (has('shield')) { const x = cx + d * (row >= 2 && row <= 3 ? 3 : 9), y = by - 33; g.beginPath(); g.arc(x, y, 9.5, 0, TAU); g.fillStyle = col; g.fill(); g.lineWidth = 2.2; g.strokeStyle = '#F6F1E1'; g.stroke(); g.lineWidth = 1; g.strokeStyle = dark; g.beginPath(); g.arc(x, y, 10.6, 0, TAU); g.stroke(); g.beginPath(); g.arc(x, y, 2.8, 0, TAU); g.fillStyle = '#F4C542'; g.fill(); g.stroke(); }
    if (has('tower')) { const x = cx + d * (row >= 2 && row <= 3 ? 2 : 6) - 9, y = by - 50; g.beginPath(); g.roundRect(x, y, 18, 30, 4); g.fillStyle = col; g.fill(); g.lineWidth = 2.2; g.strokeStyle = '#F4C542'; g.stroke(); g.lineWidth = 1; g.strokeStyle = dark; g.beginPath(); g.roundRect(x - 1.2, y - 1.2, 20.4, 32.4, 5); g.stroke(); g.beginPath(); g.arc(x + 9, y + 15, 3.2, 0, TAU); g.fillStyle = '#F6F1E1'; g.fill(); g.stroke(); }
    if (has('bow')) { const x = cx + d * 12, y = by - 36; g.lineCap = 'round'; g.strokeStyle = dark; g.lineWidth = 4; g.beginPath(); g.arc(x - d * 9, y, 15, d > 0 ? -1.05 : Math.PI - 1.05, d > 0 ? 1.05 : Math.PI + 1.05); g.stroke(); g.strokeStyle = '#B5793A'; g.lineWidth = 2.2; g.stroke(); g.strokeStyle = '#F6F1E1'; g.lineWidth = 0.9; g.beginPath(); g.moveTo(x - d * 1.5, y - 13); g.lineTo(x - d * 1.5, y + 13); g.stroke(); }
    if (has('mallet')) { line(cx + d * 11, by - 26, cx + d * 13, by - 72, '#9A6C3A', 2.4); g.fillStyle = '#5A5E68'; g.beginPath(); g.roundRect(cx + d * 13 - 9, by - 81, 18, 11, 2); g.fill(); g.lineWidth = 1.2; g.strokeStyle = dark; g.stroke(); }
    if (has('staff')) { line(cx + d * 12, by - 6, cx + d * 13, by - 72, '#C9A26A', 1.8); const x = cx + d * 13, y = by - 76; const gr = g.createRadialGradient(x, y, 0, x, y, 9); gr.addColorStop(0, 'rgba(210,255,200,1)'); gr.addColorStop(0.4, 'rgba(110,235,120,.9)'); gr.addColorStop(1, 'rgba(110,235,120,0)'); g.fillStyle = gr; g.beginPath(); g.arc(x, y, 9, 0, TAU); g.fill(); g.fillStyle = '#EFFFE9'; g.beginPath(); g.arc(x, y, 2.6, 0, TAU); g.fill(); }
  }
  function drawHorse(g, row, i, cx, by, col) {
    const dark = 'rgba(40,24,10,.9)', coat = '#9A6236', shade = '#7A4A26', ph = i / 8 * TAU, side = row === 2 || row === 3, d = row === 2 ? -1 : 1;
    g.lineCap = 'round'; g.lineJoin = 'round';
    const leg = (x, sw, far) => { const x1 = x + Math.sin(sw) * 6, y1 = by - 1 - Math.max(0, Math.cos(sw)) * 3; g.strokeStyle = dark; g.lineWidth = 6; g.beginPath(); g.moveTo(x, by - 22); g.lineTo(x1, y1); g.stroke(); g.strokeStyle = far ? shade : coat; g.lineWidth = 4; g.stroke(); };
    if (side) {
      leg(cx - d * 13, ph + Math.PI, true); leg(cx + d * 13, ph, true);
      g.strokeStyle = dark; g.lineWidth = 5; g.beginPath(); g.moveTo(cx - d * 21, by - 30); g.quadraticCurveTo(cx - d * 30, by - 26, cx - d * 28, by - 12); g.stroke(); g.strokeStyle = '#3C2412'; g.lineWidth = 3; g.stroke();   // tail
      g.beginPath(); g.ellipse(cx, by - 27, 22, 10.5, 0, 0, TAU); g.fillStyle = coat; g.fill(); g.lineWidth = 1.4; g.strokeStyle = dark; g.stroke();
      g.beginPath(); g.moveTo(cx + d * 13, by - 33); g.lineTo(cx + d * 24, by - 52); g.lineTo(cx + d * 31, by - 47); g.lineTo(cx + d * 22, by - 24); g.closePath(); g.fill(); g.stroke();   // neck
      g.beginPath(); g.ellipse(cx + d * 30, by - 49, 8.5, 5, d * 0.5, 0, TAU); g.fill(); g.stroke();                                                                      // head
      g.beginPath(); g.moveTo(cx + d * 25, by - 54); g.lineTo(cx + d * 24, by - 60); g.lineTo(cx + d * 28, by - 55); g.closePath(); g.fill(); g.stroke();
      g.fillStyle = '#20140A'; g.beginPath(); g.arc(cx + d * 32, by - 50, 1.3, 0, TAU); g.fill();
      g.strokeStyle = '#3C2412'; g.lineWidth = 3; g.beginPath(); g.moveTo(cx + d * 15, by - 36); g.lineTo(cx + d * 24, by - 53); g.stroke();                                // mane
      g.fillStyle = col; g.beginPath(); g.roundRect(cx - 9, by - 39, 18, 13, 3); g.fill(); g.lineWidth = 1.2; g.strokeStyle = '#F4C542'; g.stroke();                       // saddle cloth
      leg(cx - d * 10, ph, false); leg(cx + d * 16, ph + Math.PI, false);
    } else {
      const front = row !== 1;
      leg(cx - 7, ph, false); leg(cx + 7, ph + Math.PI, false);
      g.beginPath(); g.ellipse(cx, by - 28, 11.5, 13, 0, 0, TAU); g.fillStyle = coat; g.fill(); g.lineWidth = 1.4; g.strokeStyle = dark; g.stroke();
      if (front) { g.beginPath(); g.ellipse(cx, by - 38, 6.5, 10, 0, 0, TAU); g.fill(); g.stroke(); g.fillStyle = '#20140A'; g.beginPath(); g.arc(cx - 3, by - 41, 1.2, 0, TAU); g.arc(cx + 3, by - 41, 1.2, 0, TAU); g.fill(); g.fillStyle = coat; g.beginPath(); g.moveTo(cx - 5, by - 46); g.lineTo(cx - 6, by - 52); g.lineTo(cx - 2, by - 47); g.moveTo(cx + 5, by - 46); g.lineTo(cx + 6, by - 52); g.lineTo(cx + 2, by - 47); g.fill(); g.stroke(); }
      else { g.strokeStyle = dark; g.lineWidth = 5; g.beginPath(); g.moveTo(cx, by - 30); g.lineTo(cx + Math.sin(ph) * 2, by - 12); g.stroke(); g.strokeStyle = '#3C2412'; g.lineWidth = 3; g.stroke(); }
      g.fillStyle = col; g.beginPath(); g.roundRect(cx - 11, by - 38, 22, 8, 3); g.fill(); g.lineWidth = 1.2; g.strokeStyle = '#F4C542'; g.stroke();
    }
  }
  function drawEngine(g, row, i, cx, by, col) {
    const dark = 'rgba(40,24,10,.9)', wood = '#B07A40', d = row === 2 || row === 1 ? -1 : 1, ph = i / 8 * TAU;
    const line = (x0, y0, x1, y1, c, w) => { g.lineCap = 'round'; g.strokeStyle = dark; g.lineWidth = w + 2; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); g.strokeStyle = c; g.lineWidth = w; g.stroke(); };
    const wheel = (x, y, r) => { g.beginPath(); g.arc(x, y, r, 0, TAU); g.fillStyle = '#8A5C2E'; g.fill(); g.lineWidth = 2.6; g.strokeStyle = dark; g.stroke(); g.lineWidth = 1.3; g.strokeStyle = '#D9B078'; for (let k = 0; k < 4; k++) { const a = ph + k * Math.PI / 4; g.beginPath(); g.moveTo(x - Math.cos(a) * (r - 2), y - Math.sin(a) * (r - 2)); g.lineTo(x + Math.cos(a) * (r - 2), y + Math.sin(a) * (r - 2)); g.stroke(); } g.beginPath(); g.arc(x, y, 2.2, 0, TAU); g.fillStyle = '#4A4E57'; g.fill(); };
    wheel(cx - d * 16 + 6, by - 15, 9); wheel(cx + d * 16 + 6, by - 15, 9);
    line(cx - 26, by - 14, cx + 26, by - 14, wood, 5);
    line(cx - d * 4, by - 16, cx + d * 4, by - 46, wood, 4); line(cx + d * 16, by - 16, cx + d * 4, by - 46, wood, 4);
    line(cx + d * 22, by - 30, cx - d * 26, by - 60, '#C99254', 4.4);                                                                                                     // the arm
    g.fillStyle = '#5A5E68'; g.beginPath(); g.roundRect(cx + d * 22 - 7, by - 34, 14, 12, 2); g.fill(); g.lineWidth = 1.2; g.strokeStyle = dark; g.stroke();
    { const x = cx - d * 27, y = by - 63; const gr = g.createRadialGradient(x - 2, y - 2, 1, x, y, 7); gr.addColorStop(0, '#E8E4DA'); gr.addColorStop(1, '#77726A'); g.fillStyle = gr; g.beginPath(); g.arc(x, y, 6.5, 0, TAU); g.fill(); g.stroke(); }
    wheel(cx - d * 16 - 2, by - 9, 10); wheel(cx + d * 16 - 2, by - 9, 10);
    line(cx + d * 4, by - 46, cx + d * 4, by - 66, '#7A5128', 1.6); g.fillStyle = col; g.beginPath(); g.moveTo(cx + d * 4, by - 66); g.lineTo(cx + d * 4 - d * 13, by - 62); g.lineTo(cx + d * 4, by - 57); g.closePath(); g.fill(); g.lineWidth = 1; g.strokeStyle = dark; g.stroke();
  }
  // A figure of plain shapes for a world with no townsfolk sheet to borrow (or one that did not load).
  function drawPawn(g, row, i, cx, by, col) {
    const dark = 'rgba(40,24,10,.9)', ph = i / 8 * TAU, sw = row === 4 ? 0 : Math.sin(ph) * 5;
    g.lineCap = 'round'; g.strokeStyle = dark; g.lineWidth = 7; g.beginPath(); g.moveTo(cx - 4, by - 22); g.lineTo(cx - 4 + sw, by - 2); g.moveTo(cx + 4, by - 22); g.lineTo(cx + 4 - sw, by - 2); g.stroke(); g.strokeStyle = '#8A6A4A'; g.lineWidth = 4.6; g.stroke();
    g.beginPath(); g.roundRect(cx - 10, by - 48, 20, 28, 7); g.fillStyle = col; g.fill(); g.lineWidth = 1.5; g.strokeStyle = dark; g.stroke();
    g.beginPath(); g.arc(cx, by - 56, 9, 0, TAU); g.fillStyle = '#E8B98A'; g.fill(); g.stroke();
    g.beginPath(); g.arc(cx, by - 58, 9.4, Math.PI, TAU); g.fillStyle = '#8E949E'; g.fill(); g.stroke();
  }
  // -> { cv, cols, cell: { w, h }, baseline, figure (px from foot to crown), rows }
  function drawStandIn(role, img, info, team, rival) {
    const R = STAND[role], [cw, ch, base] = R.cell || [68, 86, 80], cols = 8, cv = canvas(cw * cols, ch * 5), out = cv.getContext('2d');
    const col = R.rival ? rival : team, tmp = canvas(cw, ch), t = tmp.getContext('2d'), sil = canvas(cw, ch), sg = sil.getContext('2d'), band = canvas(cw, ch), bg = band.getContext('2d');
    const src = img && info ? { w: info.cell.w, h: info.cell.h, base: info.baseline || info.cell.h } : null, edge = R.hero ? '#FFD23F' : '#2A1808';
    for (let row = 0; row < 5; row++) for (let i = 0; i < (row === 4 ? 4 : 8); i++) {
      t.clearRect(0, 0, cw, ch);
      const cx = cw / 2, by = base, rider = R.gear === 'horse', lift = rider ? (row === 2 || row === 3 ? 20 : 24) + Math.abs(Math.sin(i / 8 * TAU)) * 1.5 : 0;
      if (R.gear === 'engine') drawEngine(t, row, i, cx, by, col);
      else {
        if (rider) drawHorse(t, row, i, cx, by, col);
        drawGear(t, R.gear, row, i, cx, by - lift, col, true);
        if (src) {
          const sx = i * src.w, sy = row * src.h, keep = rider ? Math.round(src.base * 0.66) : src.h;   // a rider's legs are the horse's
          t.drawImage(img, sx, sy, src.w, keep, cx - src.w / 2, by - lift - src.base, src.w, keep);
          // the tunic in the team colour: hue and saturation from the colour, light and shade from the photograph
          bg.clearRect(0, 0, cw, ch); bg.globalCompositeOperation = 'source-over'; bg.fillStyle = R.pale ? '#F4F7FA' : col; bg.fillRect(0, by - lift - src.base * 0.72, cw, src.base * 0.34);
          bg.globalCompositeOperation = 'destination-in'; bg.drawImage(tmp, 0, 0);
          t.globalCompositeOperation = R.pale ? 'luminosity' : 'color'; t.globalAlpha = R.pale ? 0.5 : 0.52; t.drawImage(band, 0, 0); t.globalAlpha = 1; t.globalCompositeOperation = 'source-over';
        } else drawPawn(t, row, i, cx, by - lift, col);
        drawGear(t, R.gear, row, i, cx, by - lift, col, false);
      }
      // a dark edge all round (gold for a hero), so the figure stands off the grass at any size
      sg.clearRect(0, 0, cw, ch); sg.globalCompositeOperation = 'source-over'; sg.drawImage(tmp, 0, 0); sg.globalCompositeOperation = 'source-in'; sg.fillStyle = edge; sg.fillRect(0, 0, cw, ch);
      const x = i * cw, y = row * ch;
      out.save(); out.beginPath(); out.rect(x, y, cw, ch); out.clip();
      for (const [dx, dy] of [[1.2, 0], [-1.2, 0], [0, 1.2], [0, -1.2], [0.9, 0.9], [-0.9, 0.9], [0.9, -0.9], [-0.9, -0.9]]) out.drawImage(sil, x + dx, y + dy);
      out.drawImage(tmp, x, y); out.restore();
    }
    brighten(cv, 1.22, 1.08);
    return { cv, cols, cell: { w: cw, h: ch }, baseline: base, figure: R.gear === 'engine' ? 62 : R.gear === 'horse' ? 86 : R.hero ? 70 : 66, standin: true };
  }

  // ---------------------------------------------------------------- interface pieces
  const SVG = {
    star: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 1.8l3.1 6.6 7.1.9-5.2 5 1.3 7.1L12 17.9l-6.3 3.5 1.3-7.1-5.2-5 7.1-.9z"/></svg>',
    trophy: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3h10v2h3v3a4 4 0 0 1-4 4h-.4A5 5 0 0 1 13 14.9V18h3v3H8v-3h3v-3.1A5 5 0 0 1 8.4 12H8a4 4 0 0 1-4-4V5h3zm0 4H6v1a2 2 0 0 0 1 1.7zm10 0v2.7A2 2 0 0 0 18 8V7z"/></svg>',
    flag: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 2h2v1h11l-2.5 4L18 11H7v11H5z"/></svg>',
    play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4l13 8-13 8z"/></svg>',
    pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4h4v16H6zm8 0h4v16h-4z"/></svg>',
    close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5.3 3.9L12 10.6l6.7-6.7 1.4 1.4L13.4 12l6.7 6.7-1.4 1.4L12 13.4l-6.7 6.7-1.4-1.4L10.6 12 3.9 5.3z"/></svg>',
    again: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4a8 8 0 1 1-7.7 10h2.1A6 6 0 1 0 8 7.5L10.5 10H4V3.5l2.6 2.6A8 8 0 0 1 12 4z"/></svg>',
    medal: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 2h4l1 3 1-3h4l-3 7.3a6.5 6.5 0 1 1-4 0zm5 9a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9z"/></svg>',
    coin: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zm0 3.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11z"/></svg>',
    key: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h3v3H4zm5 .5h11v2H9zM4 10.5h3v3H4zm5 .5h11v2H9zM4 16h3v3H4zm5 .5h11v2H9z"/></svg>',
    centre: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 2h2v3.1A7 7 0 0 1 18.9 11H22v2h-3.1A7 7 0 0 1 13 18.9V22h-2v-3.1A7 7 0 0 1 5.1 13H2v-2h3.1A7 7 0 0 1 11 5.1zm1 5a5 5 0 1 0 0 10 5 5 0 0 0 0-10zm0 3a2 2 0 1 1 0 4 2 2 0 0 1 0-4z"/></svg>',
    eye: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5c5 0 8.5 3.6 10 7-1.5 3.4-5 7-10 7S3.500 15.400 2 12c1.500-3.400 5-7 10-7zm0 2.500a4.500 4.500 0 1 0 0 9 4.500 4.500 0 0 0 0-9zm0 2a2.500 2.500 0 1 1 0 5 2.500 2.500 0 0 1 0-5z"/></svg>',
    tick: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9.500 16.200 5.300 12l-1.800 1.800 6 6L21 8.300l-1.800-1.800z"/></svg>',
  };
  const MARK = {
    hub: 'M3 18h18v2.500H3zM3 7l4.500 4L12 4l4.500 7L21 7l-1.500 9h-15z', tower: 'M6 3h2.500v2H11V3h2v2h2.500V3H18v5l-1.500 1.500V19H19v2H5v-2h2.500V9.500L6 8zm5 9v4h2v-4z',
    artillery: 'M3 17a3.500 3.500 0 1 0 7 0 3.500 3.500 0 0 0-7 0zm8.500-1.500 9-9 1.500 1.500-7.500 9zM12 19h9v2h-9zM5 9l5-5 2 2-5 5z', guard: 'M12 2c5 0 8 3.500 8 8v3h-3.500v-2H13v10h-2V11H7.500v2H4v-3c0-4.500 3-8 8-8zM7 15h3v6H7zm7 0h3v6h-3z',
    wall: 'M3 6h4v2h3V6h4v2h3V6h4v13H3zm2 6v5h5v-5zm7 0v5h7v-5z', security: 'M12 2l8 3v6c0 5-3.400 9-8 11-4.600-2-8-6-8-11V5zm0 4.500L8 8v3.500c0 2.600 1.600 4.900 4 6.200 2.400-1.300 4-3.600 4-6.200V8z',
  };
  function drawMark(kind, plate, ink) {
    const n = 96, cv = canvas(n, n), g = cv.getContext('2d');
    g.fillStyle = 'rgba(0,0,0,.35)'; g.beginPath(); g.arc(n / 2, n / 2 + 4, 40, 0, 7); g.fill();
    g.fillStyle = plate; g.beginPath(); g.arc(n / 2, n / 2, 40, 0, 7); g.fill();
    g.lineWidth = 6; g.strokeStyle = '#FFFFFF'; g.stroke();
    const gr = g.createLinearGradient(0, 8, 0, 60); gr.addColorStop(0, 'rgba(255,255,255,.38)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.beginPath(); g.arc(n / 2, n / 2, 37, 0, 7); g.fill();
    g.save(); g.translate(n / 2 - 27, n / 2 - 27); g.scale(2.25, 2.25); g.fillStyle = ink; g.fill(new Path2D(MARK[kind] || MARK.tower), 'evenodd'); g.restore();
    return cv;
  }
  // one mark a role, for the corner of its card (a sword, a bow, a wall of shields, ...)
  const EMBLEM = {
    line: 'M5 19l2-2 9-11 3-1-1 3-11 9zM5 14l5 5', ranged: 'M6 3c8 2 12 8 12 18M6 3l12 18M4 12h13l-3-3m3 3l-3 3', shield: 'M12 2l8 3v6c0 5-3.4 9-8 11-4.6-2-8-6-8-11V5z',
    raider: 'M4 20l5-12 4 4zM13 4l7 7-3 3-7-7z', breaker: 'M4 20L14 10M11 5l8 8 2-2-8-8z', cavalry: 'M5 20v-8l4-6 5-2 1 3 4 3-2 3-4-1-1 8',
    siege: 'M3 20a3 3 0 1 0 6 0 3 3 0 1 0-6 0zm12 0a3 3 0 1 0 6 0 3 3 0 1 0-6 0zM4 16h16M12 16L6 4', healer: 'M10 3h4v7h7v4h-7v7h-4v-7H3v-4h7z',
    hero1: 'M3 18l2-11 4.5 5L12 5l2.5 7L19 7l2 11z', hero2: 'M3 18l2-11 4.5 5L12 5l2.5 7L19 7l2 11z',
  };
  const emblem = role => `<svg class="bv-emblem" viewBox="0 0 24 24" aria-hidden="true"><path d="${EMBLEM[role] || EMBLEM.line}"/></svg>`;
  const mmss = ticks => { const s = Math.max(0, Math.ceil(ticks / 10)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  const number = n => { try { return Math.round(n).toLocaleString('en-US'); } catch (e) { return String(Math.round(n)); } };

  // ---------------------------------------------------------------- sound (ui/sound.js: short synthesized cues on its sfx bus, under its own settings)
  const lastCue = {};
  let quiet = false;         // a demo is drawing: nothing it does makes a sound
  function cue(name, k) {
    const S = glob.sound; if (!S || quiet) return;
    let ok = false; try { ok = S._ok(); } catch (e) { ok = false; }
    if (!ok) return;
    const now = performance.now(), gap = { hit: 70, arrow: 60, thud: 50, bolt: 80, drop: 40, heal: 220, die: 90, crumble: 90 }[name] || 0;
    if (gap && now - (lastCue[name] || 0) < gap) return;
    lastCue[name] = now;
    try {
      const t = S._now(), T = (type, f0, at, dur, o) => S._tone(type, f0, t + at, dur, o), N = (at, dur, o) => S._noise(t + at, dur, o);
      switch (name) {
        case 'drop': T('sine', 190 + (k || 0) * 22, 0, 0.09, { f1: 90, gain: 0.16, a: 0.002 }); N(0, 0.07, { f0: 900, f1: 300, gain: 0.05 }); break;
        case 'deny': T('square', 150, 0, 0.09, { f1: 110, gain: 0.07 }); break;
        case 'hit': N(0, 0.05, { f0: 2400 + Math.random() * 1200, f1: 900, gain: 0.05, q: 2 }); break;
        case 'thud': N(0, 0.09, { f0: 500, f1: 140, gain: 0.09 }); T('sine', 120, 0, 0.08, { f1: 60, gain: 0.1 }); break;
        case 'arrow': N(0, 0.07, { f0: 3200, f1: 5200, gain: 0.03, q: 3 }); break;
        case 'bolt': N(0, 0.06, { f0: 1500, f1: 3600, gain: 0.045, q: 2 }); T('triangle', 320, 0, 0.05, { f1: 160, gain: 0.05 }); break;
        case 'sling': N(0, 0.22, { f0: 300, f1: 1400, gain: 0.07 }); T('sine', 90, 0, 0.16, { f1: 55, gain: 0.12 }); break;
        case 'boom': N(0, 0.3, { f0: 700, f1: 90, gain: 0.16 }); T('sine', 85, 0, 0.28, { f1: 38, gain: 0.22 }); break;
        case 'crumble': N(0, 0.42 + (k || 0) * 0.25, { f0: 900, f1: 110, gain: 0.12 + (k || 0) * 0.06 }); T('sine', 70, 0.02, 0.3, { f1: 34, gain: 0.16 + (k || 0) * 0.08 }); break;
        case 'die': N(0, 0.12, { f0: 1200, f1: 300, gain: 0.04 }); break;
        case 'heal': T('sine', 880, 0, 0.16, { f1: 1320, gain: 0.05 }); break;
        case 'trap': T('square', 520, 0, 0.04, { f1: 180, gain: 0.1 }); N(0.02, 0.14, { f0: 3000, f1: 500, gain: 0.1, q: 2 }); break;
        case 'horn': T('sawtooth', 147, 0, 0.5, { f1: 196, gain: 0.09, a: 0.05, r: 0.2, filter: { f0: 500, f1: 1400 } }); T('sawtooth', 220, 0.05, 0.45, { f1: 294, gain: 0.06, a: 0.05, r: 0.2, filter: { f0: 600, f1: 1600 } }); break;
        case 'ability': T('sawtooth', 196, 0, 0.36, { f1: 392, gain: 0.1, a: 0.02, r: 0.16, filter: { f0: 700, f1: 2400 } }); T('sine', 784, 0.12, 0.3, { f1: 1568, gain: 0.07 }); N(0, 0.3, { f0: 400, f1: 3000, gain: 0.05 }); break;
        case 'star': { const f = [660, 784, 988][clamp((k || 1) - 1, 0, 2)]; T('triangle', f, 0, 0.22, { gain: 0.16, r: 0.14 }); T('sine', f * 2, 0.03, 0.3, { gain: 0.09, r: 0.2 }); T('sine', f * 3, 0.06, 0.34, { gain: 0.04, r: 0.24 }); break; }
        case 'tick': T('sine', 1040, 0, 0.04, { gain: 0.06 }); break;
        case 'win': [523, 659, 784, 1047].forEach((f, i) => T('triangle', f, i * 0.11, 0.3, { gain: 0.13, r: 0.18 })); break;
        case 'lose': [392, 349, 294].forEach((f, i) => T('triangle', f, i * 0.16, 0.34, { gain: 0.1, r: 0.2 })); break;
        case 'ui': T('sine', 880, 0, 0.05, { f1: 1240, gain: 0.1 }); break;
      }
    } catch (e) { /* a sound that cannot play is no reason to stop a battle */ }
  }

  // ---------------------------------------------------------------- the fort editor's scene (BATTLES.md section 21)
  // A base as the core would lay it out, without a battle: the editor may show a fort that has no keep yet, which the
  // core would refuse. The same fields the view reads from a battle (S, W, H, nodrop ...), and nothing that ticks.
  const FORT_KIND = { hub: 'keep', habitat: 'barracks', warehouse: 'store', security: 'watch' };
  function sceneOf(B, base) {
    const rows = base.rows, cols = base.cols, BR = B.rules.BORDER, W = cols + 2 * BR, H = rows + 2 * BR, S = [];
    const KIND = { wall: 1, tower: 2, artillery: 3, trap: 4, guard: 5 };
    const add = (id, kind, r, c, lvl) => {
      const hp = kind === 0 ? B.buildingHp(id, Math.max(1, Math.min(3, lvl))) : kind === 4 ? 1 : ((B.DEFENCES[id] && B.DEFENCES[id].hp && B.DEFENCES[id].hp[lvl - 1]) || 1);
      S.push({ i: S.length, id, kind, r, c, lvl, x: (c + BR) * 1000 + 500, y: (r + BR) * 1000 + 500, hp, max: hp, alive: true, counts: kind !== 1 && kind !== 4, def: kind === 2 || kind === 3 || kind === 5 || id === 'security' || (id === 'hub' && lvl >= 2) });
    };
    for (const b of base.buildings || []) if (B.BUILDINGS[b.id] != null) add(b.id, 0, b.r, b.c, b.lvl || 1);
    for (const d of base.def || []) if (KIND[d.id]) add(d.id, KIND[d.id], d.r, d.c, d.lvl || 1);
    return { v: B.VERSION, rows, cols, W, H, S, U: [], cell: new Array(W * H).fill(0), nodrop: new Array(W * H).fill(0), pool: {}, heroes: {}, levels: {}, used: {},
      t: 0, start: -1, phase: 'edit', over: false, total: Math.max(1, S.filter(s => s.counts).length), down: 0, stars: 0, level: base.level || 1, rng: 0x51ED5EED, fort: 1 };
  }

  // ---------------------------------------------------------------- the view
  let current = null;        // the one open view
  let demo = null;           // the one troop demo (mode 'demo'), in its own box on another sheet; never `current`, and shut before a real view opens

  class View {
    constructor(o) {
      this.o = o; this.B = globalThis.BattleCore; this.world = o.world || {}; this.words = this.world.words || {};
      this.mode = o.mode === 'replay' ? 'replay' : o.mode === 'edit' ? 'edit' : o.mode === 'demo' ? 'demo' : 'fight';
      this.isFort = !!(o.base && o.base.fort) && this.mode !== 'demo';   // (a demo's little base is a fort to the core only, so its walls stand; it is drawn on ordinary ground)
      this.look = this.world.style === 'space' || this.world.field ? 'space' : 'old';   // the premium look (BATTLES.md 23): holographic plates for a station, carved and gilded for the ancient worlds
      this.team = this.world.teamColour || '#D8342C'; this.rival = this.world.rivalColour || rivalOf(this.team); this.teamInt = toInt(this.team);
      this.given = this.mode === 'replay' || this.mode === 'demo' ? (Array.isArray(o.commands) ? o.commands.slice() : []) : null;
      this.commands = [];                                    // every command the core accepted, in order: what the server replays
      this.speed = this.mode === 'replay' ? clamp(Number(o.speed) || 1, 1, 4) : 1;
      this.phone = matchMedia('(max-width: 760px), ((pointer: coarse) and (max-width: 1023px))').matches;
      this.reduced = glob.reduced;
      this.q = glob.lowTier || this.reduced ? 0.45 : this.phone ? 0.7 : 1;   // how much decoration: particles and the picture's sharpness
      if (this.mode === 'demo') { this.q = Math.min(this.q, this.phone ? 0.5 : 0.7); this.loops = 0; this.demoMs = 0; this.seen = true; }
      this.dead = false; this.ready = false; this.ended = false; this.paused = false; this.lost = false;
      this.acc = 0; this.vt = 0; this.last = 0; this.fps = 60; this.frameMs = 16; this.slow = 0;
      this.S = []; this.U = []; this.parts = []; this.shots = []; this.timers = []; this.pool = []; this.barPool = [];
      this.cam = { x: 0, y: 0, z: 1, min: 0.3, max: 3, start: 1 }; this.shakeAmp = 0; this.punch = 0;
      this.ptr = new Map(); this.sel = null; this.zoneFlash = 0; this.listeners = [];
      this.tex = { fx: {}, piece: new Map(), unit: {}, geom: new Map(), own: [] };
      this.outcome = null; this.resultShown = false; this.endCalled = false;
      // the look (BATTLES.md 18): defenders stand on red, the army on its own colour (on blue where that colour is itself red)
      { const h = hueOf(this.team), red = h < 28 || h > 332; this.mineInt = red ? 0x3DA5FF : this.teamInt; this.theirsInt = 0xFF3B30; this.mineCss = red ? '#3DA5FF' : this.team; }
      this.rimMine = toInt(mix('#FFF4D6', this.mineCss, 0.3)); this.rimTheirs = toInt(mix('#FFF4D6', '#FF3B30', 0.3));   // the sunlit edge of a flat unit (BATTLES.md 24)
      this.chip = null; this.follow = false; this.nums = []; this.coachStep = 0; this.gradeInt = 0xFFFFFF; this.groundCss = null;
      this.place = this.isFort ? this.fortWord().toLowerCase() : this.word('place', 'town'); this.groundW = this.word('ground', 'ground');
      let cs = ((o.seed >>> 0) ^ 0x9E3779B9) >>> 0 || 5; this.crand = () => { cs ^= cs << 13; cs >>>= 0; cs ^= cs >>> 17; cs ^= cs << 5; cs >>>= 0; return cs / 4294967296; };   // decoration's own random numbers
      this.newBattle();
      this.buildDom();
    }
    newBattle() {
      const o = this.o, c = { base: o.base, army: o.army, seed: o.seed };
      if (this.mode === 'edit') { this.battle = sceneOf(this.B, o.base); this.ci = 0; this.commands = []; this.ended = false; this.acc = 0; this.shownStars = 0; this.shownPct = -1; this.clockText = ''; this.firstDrop = false; return; }
      if (o.townLevel != null) c.townLevel = o.townLevel;
      if (o.extraSpace) c.extraSpace = o.extraSpace;
      this.battle = this.B.create(c);
      this.ci = 0; this.commands = []; this.ended = false; this.acc = 0;
      this.shownStars = 0; this.shownPct = -1; this.clockText = ''; this.firstDrop = false;
    }
    word(k, d) { const w = this.words[k]; return typeof w === 'string' && w ? w : d; }
    // a fort's words (BATTLES.md section 21): the world's own names for the fort and its buildings
    fortName(kind) { const F = globalThis.Fort; if (F && F.on && typeof F.nameOf === 'function') return F.nameOf(kind); const n = this.world.fort && this.world.fort.names; return (n && n[kind]) || { keep: 'Keep', barracks: 'Barracks', store: 'Storehouse', watch: 'Watch Post', fort: 'Fort' }[kind] || kind; }
    fortWord() { return this.fortName('fort'); }
    unitName(role, plural) { const u = (this.world.units && this.world.units[role]) || (this.world.heroes && this.world.heroes[role]); return (u && ((plural && u.plural) || u.name)) || role; }

    // ------------------------------------------------------------ the page
    buildDom() {
      if (this.mode === 'edit') return this.buildEditDom();
      if (this.mode === 'demo') return this.buildDemoDom();
      const o = this.o, op = o.opponent || {}, W = this.words, replay = this.mode === 'replay';
      const stars = `<span class="bv-stars" aria-hidden="true">${[0, 1, 2].map(() => `<i>${SVG.star}</i>`).join('')}</span>`;
      const sub = [op.trophies != null ? `<span class="bv-tr">${SVG.trophy}<b class="num">${number(op.trophies)}</b></span>` : '', op.league ? `<span>${esc(op.league)}</span>` : ''].filter(Boolean).join('');
      const html = `<div class="bv" data-mode="${this.mode}" data-phase="load" data-look="${this.look}" style="--bv-team:${esc(this.team)};--bv-rival:${esc(this.rival)}">` +
        `<div class="bv-stage"><canvas class="bv-canvas" role="img" aria-label="${esc((W.battle || 'Battle') + ': ' + (op.name || W.rival || 'Rival Town'))}"></canvas></div>` +
        `<div class="bv-top">` +
          `<div class="bv-rival"><span class="bv-kicker">${esc(replay ? (W.replay || 'Replay') : (W.rival || 'Rival Town'))}</span><span class="bv-name"${nameFit(op.name || W.rival || '')}>${esc(op.name || W.rival || 'Rival Town')}</span>${sub ? `<span class="bv-sub">${sub}</span>` : ''}</div>` +
          `<div class="bv-clock" role="timer"><span class="bv-clock-label"></span><span class="bv-clock-time num">0:30</span></div>` +
          `<div class="bv-score">${stars}<span class="bv-pct num" aria-live="off">0%</span></div>` +
          (replay ? `<button type="button" class="bv-btn bv-x" data-bv="close" aria-label="Close">${SVG.close}</button>`
            : `<button type="button" class="bv-btn bv-end" data-bv="end">${SVG.flag}<span>${esc(W.surrender || 'End Battle')}</span></button>`) +
        `</div>` +
        `<div class="bv-goals" role="list" aria-label="${esc(W.stars || 'Stars')}">${[['half', '50% destroyed'], ['hub', this.isFort ? this.fortName('keep') : W.townCentre || 'Town centre'], ['all', 'Everything']].map(g => `<span class="bv-goal" role="listitem" data-g="${g[0]}">${SVG.star}<b>${esc(g[1])}</b></span>`).join('')}</div>` +
        (replay ? '' : `<div class="bv-brief" role="status"><b>${esc(op.practice ? 'This is a practice ' + this.place + ', built by the game for your rank.' : op.real || this.isFort ? 'This is another player’s ' + this.place + '.' : 'This is a rival ' + this.word('place', 'town') + ', built like yours.')}</b><span>Destroy ${esc(this.word('building', 'building'))}s to earn ${esc(String(W.stars || 'stars').toLowerCase())}. Tap any ${esc(this.word('building', 'building'))} to see what it is.</span><span class="bv-brief-how">Pick a card, then tap the glowing ${esc(this.word('ground', 'ground'))} to send ${esc(String(W.units || 'units').toLowerCase())} in.</span></div>`) +
        `<div class="bv-tools">${replay ? '' : `<button type="button" class="bv-btn bv-tool" data-bv="help" aria-label="How to attack">?</button>`}<button type="button" class="bv-btn bv-tool" data-bv="legend" aria-label="What the marks mean" aria-pressed="false">${SVG.key}</button><button type="button" class="bv-btn bv-tool" data-bv="centre" aria-label="Back to the town">${SVG.centre}</button><button type="button" class="bv-btn bv-tool" data-bv="follow" aria-label="Follow the fight" aria-pressed="false">${SVG.eye}</button>${replay ? '' : '<button type="button" class="bv-btn bv-tool bv-ff" data-bv="ff" aria-label="Battle speed 1x" aria-pressed="false" hidden>1x</button>'}</div>` +
        `<div class="bv-legend" hidden></div><div class="bv-chip" hidden></div><div class="bv-coach" hidden></div>` +
        `<div class="bv-hint" role="status"></div><div class="bv-banner" aria-hidden="true"></div>` +
        (replay
          ? `<div class="bv-replay"><button type="button" class="bv-btn bv-round" data-bv="pause" aria-label="Pause">${SVG.pause}</button>` +
            `<div class="bv-speeds" role="group" aria-label="Speed">${[1, 2, 4].map(n => `<button type="button" class="bv-btn bv-speed" data-bv="speed" data-n="${n}" aria-pressed="${n === this.speed}">${n}x</button>`).join('')}</div>` +
            `<div class="bv-track" aria-hidden="true"><i></i></div><button type="button" class="bv-btn bv-round" data-bv="again" aria-label="Watch again">${SVG.again}</button></div>`
          : `<div class="bv-bar" role="toolbar" aria-label="${esc(W.army || 'Army')}"></div>`) +
        `<div class="bv-confirm" hidden><div class="bv-card"><p class="bv-q"></p><div class="bv-row"><button type="button" class="bv-btn bv-ghost" data-bv="stay">Keep Fighting</button><button type="button" class="bv-btn bv-danger" data-bv="quit"></button></div></div></div>` +
        `<div class="bv-result" hidden></div>` +
        `<div class="bv-veil" role="status"><span>${esc(replay ? 'Opening the replay' : this.word('marching', 'Marching to') + ' ' + (op.name || this.word('rivalThe', 'the rival town')))}</span></div>` +
        `</div>`;
      const O = glob.overlays;
      this.sheet = false;
      if (O) {
        O.sheet({ id: 'battle', hue: 'amber', wide: true, dismissible: false, html, onClose: () => { this.sheet = false; this.shutdown(); } });
        const box = document.querySelector('#sheet .sheet-box[data-sheet="battle"]');
        this.root = box && box.querySelector('.bv');
        this.sheet = !!this.root;
      }
      if (!this.root && !(O && O._modal && O._modal.lock)) {   // no overlay layer on this page (the dev page): a layer of its own
        const host = document.createElement('div'); host.className = 'bv-host'; host.innerHTML = html; document.body.appendChild(host);
        this.host = host; this.root = host.firstChild;
      }
      if (!this.root) return;
      const $ = s => this.root.querySelector(s);
      this.el = { stage: $('.bv-stage'), canvas: $('.bv-canvas'), clock: $('.bv-clock-time'), clockLabel: $('.bv-clock-label'), pct: $('.bv-pct'), stars: [...this.root.querySelectorAll('.bv-top .bv-stars i')],
        hint: $('.bv-hint'), banner: $('.bv-banner'), goals: [...this.root.querySelectorAll('.bv-goal')], brief: $('.bv-brief'), tools: $('.bv-tools'), legend: $('.bv-legend'), chipEl: $('.bv-chip'), coach: $('.bv-coach'), bar: $('.bv-bar'), replay: $('.bv-replay'), ff: $('.bv-ff'), confirm: $('.bv-confirm'), result: $('.bv-result'), veil: $('.bv-veil'), top: $('.bv-top'), track: $('.bv-track i') };
      this.on(this.root, 'click', e => this.onClick(e));
      this.on(document, 'keydown', e => this.onKey(e), true);
      this.on(document, 'visibilitychange', () => this.onVisibility());
      this.on(window, 'resize', () => this.resize());
      this.on(window, 'orientationchange', () => setTimeout(() => this.resize(), 120));
      try { this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(this.el.stage); } catch (e) { this.ro = null; }
      this.bindPointer();
    }
    on(target, type, fn, opt) { target.addEventListener(type, fn, opt); this.listeners.push([target, type, fn, opt]); }
    // The fort editor's page: the canvas, a top bar (whose fort, and the way out), the round tools, and two empty places
    // the editor fills (ui/fort-editor.js): editTop under the top bar, edit at the bottom.
    buildEditDom() {
      const o = this.o, title = o.title || this.fortWord(), sub = o.subtitle || '';
      const html = `<div class="bv" data-mode="edit" data-phase="load" data-look="${this.look}" style="--bv-team:${esc(this.team)};--bv-rival:${esc(this.rival)}">` +
        `<div class="bv-stage"><canvas class="bv-canvas" role="img" aria-label="${esc(title)}"></canvas></div>` +
        `<div class="bv-top"><div class="bv-rival"><span class="bv-kicker">${esc(o.kicker || 'Your battle base')}</span><span class="bv-name">${esc(title)}</span>${sub ? `<span class="bv-sub">${esc(sub)}</span>` : ''}</div>` +
        `<button type="button" class="bv-btn bv-x" data-bv="close" aria-label="Close">${SVG.close}</button></div>` +
        `<div class="bv-edit-top"></div>` +
        `<div class="bv-tools"><button type="button" class="bv-btn bv-tool" data-bv="centre" aria-label="Show the whole ${esc(this.fortWord().toLowerCase())}">${SVG.centre}</button></div>` +
        `<div class="bv-chip" hidden></div><div class="bv-hint" role="status"></div>` +
        `<div class="bv-edit" role="toolbar" aria-label="${esc('Build your ' + this.fortWord().toLowerCase())}"></div>` +
        `<div class="bv-veil" role="status"><span>${esc('Opening your ' + this.fortWord().toLowerCase())}</span></div></div>`;
      const O = glob.overlays;
      this.sheet = false;
      if (O) {
        O.sheet({ id: 'battle', hue: 'amber', wide: true, dismissible: false, html, onClose: () => { this.sheet = false; this.shutdown(); } });
        const box = document.querySelector('#sheet .sheet-box[data-sheet="battle"]');
        this.root = box && box.querySelector('.bv');
        this.sheet = !!this.root;
      }
      if (!this.root && !(O && O._modal && O._modal.lock)) { const host = document.createElement('div'); host.className = 'bv-host'; host.innerHTML = html; document.body.appendChild(host); this.host = host; this.root = host.firstChild; }
      if (!this.root) return;
      const $ = s => this.root.querySelector(s);
      this.el = { stage: $('.bv-stage'), canvas: $('.bv-canvas'), top: $('.bv-top'), tools: $('.bv-tools'), chipEl: $('.bv-chip'), hint: $('.bv-hint'), edit: $('.bv-edit'), editTop: $('.bv-edit-top'), veil: $('.bv-veil'), stars: [], goals: [] };
      this.on(this.root, 'click', e => this.onClick(e));
      this.on(document, 'keydown', e => this.onKey(e), true);
      this.on(window, 'resize', () => this.resize());
      this.on(window, 'orientationchange', () => setTimeout(() => this.resize(), 120));
      try { this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(this.el.stage); } catch (e) { this.ro = null; }
      this.bindPointer();
    }
    // A troop demo's page: a canvas in the box it was given (o.host), and nothing else. No sheet, no buttons, no input.
    buildDemoDom() {
      const root = document.createElement('div'); root.className = 'bv-demo'; root.dataset.phase = 'load'; root.dataset.loops = '0';
      root.innerHTML = '<div class="bv-demo-stage"><canvas class="bv-demo-canvas" aria-hidden="true"></canvas></div>';
      this.o.host.appendChild(root); this.root = root; this.sheet = false;
      this.el = { stage: root.firstChild, canvas: root.querySelector('canvas'), stars: [], goals: [] };
      this.on(document, 'visibilitychange', () => { this.last = performance.now(); });
      try { this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(this.el.stage); } catch (e) { this.ro = null; }
      try { this.io = new IntersectionObserver(es => { this.seen = es[es.length - 1].isIntersecting; }); this.io.observe(this.el.stage); } catch (e) { this.io = null; }   // scrolled out of sight: it waits
    }
    // the stage's box; a demo's is its layout size, since the sheet it sits on may still be sliding or scaling in
    stageRect() {
      const st = this.el.stage; if (this.mode !== 'demo') return st.getBoundingClientRect();
      const w = st.clientWidth, h = st.clientHeight; return { left: 0, top: 0, right: w, bottom: h, width: w, height: h };
    }
    // ---- the editor's seam: a new base drawn in place (a new grid size builds the scene again), marks on the ground
    setBase(base) {
      if (this.dead || this.mode !== 'edit') return false;
      const was = this.battle, same = !!was && base.rows === was.rows && base.cols === was.cols;
      this.o.base = base;
      if (!this.app || !this.ready) { this.newBattle(); return true; }
      if (!same) { this.regrid(); return true; }
      this.newBattle(); this.buildStructures(); this.loadBuildings(); this.drawMarks();
      return true;
    }
    // A new size of grid: the scene's layers are emptied and laid again in the same renderer (the pictures already
    // loaded stay loaded), and the camera is framed afresh.
    regrid() {
      try {
        for (const v of this.S) this.dropStructure(v);
        for (const q of this.gates || []) this.dropGate(q);
        this.S = []; this.gates = []; this.editMarks = null; this.hideChip();
        for (const k of Object.keys(this.L)) { if (k === 'world') continue; for (const c of this.L[k].removeChildren()) { try { c.destroy({ children: true }); } catch (e) { /* already gone */ } } }
        this.newBattle(); this.buildGround(); this.buildStructures(); this.measure(); this.fit(true);
        Promise.all([this.loadGround(), this.loadBuildings(), this.loadDecor()]).catch(() => {});
        this.drawMarks();
      } catch (e) { this.fail(e); }
    }
    // m: { cells: [{ r, c, kind: 'ok'|'no'|'new'|'moved'|'gate' }], sel: { r, c }, ring: { r, c, max, min }, grid: true }
    setMarks(m) { this.marksWant = m || null; this.drawMarks(); }
    drawMarks() {
      if (!this.isoMarks || this.dead) return;
      if (this.editMarks) { this.editMarks.destroy(); this.editMarks = null; }
      const m = this.marksWant, b = this.battle; if (!b) return;
      const U = this.U64, BR = this.B.rules.BORDER, g = new PIXI.Graphics(), cell = (r, c) => [(c + BR) * U, (r + BR) * U];
      // the fort's own land: a faint grid, its edge a little brighter
      for (let i = 0; i <= b.cols; i++) g.moveTo((i + BR) * U, BR * U).lineTo((i + BR) * U, (b.rows + BR) * U);
      for (let j = 0; j <= b.rows; j++) g.moveTo(BR * U, (j + BR) * U).lineTo((b.cols + BR) * U, (j + BR) * U);
      g.stroke({ width: 2, color: 0xFFFFFF, alpha: 0.16 });
      g.rect(BR * U, BR * U, b.cols * U, b.rows * U).stroke({ width: 5, color: 0xFFE3A0, alpha: 0.55 });
      if (m) {
        const fills = { ok: [0xA6E05E, 0.26, 0xFFF3C0, 0.85], no: [0xFF5A4A, 0.22, 0xFFB0A0, 0.7], new: [0x7CDC6A, 0.36, 0xD8F08A, 0.95], moved: [0x6FC3E8, 0.32, 0xBFE9FF, 0.95], gate: [0xFFE3A0, 0.12, 0xFFE3A0, 0.9] };
        for (const kind of Object.keys(fills)) {
          const list = (m.cells || []).filter(q => q.kind === kind); if (!list.length) continue;
          for (const q of list) { const [x, y] = cell(q.r, q.c); g.roundRect(x + 6, y + 6, U - 12, U - 12, 8); }
          const f = fills[kind]; g.fill({ color: f[0], alpha: f[1] }).stroke({ width: kind === 'gate' ? 4 : 3, color: f[2], alpha: f[3] });
        }
        if (m.sel) { const [x, y] = cell(m.sel.r, m.sel.c); g.roundRect(x + 3, y + 3, U - 6, U - 6, 9).fill({ color: 0xE8B84A, alpha: 0.32 }).stroke({ width: 6, color: 0xFFE3A0, alpha: 1 }); }
        const R = m.ring;
        if (R && R.max) {
          const x = (R.c + BR + 0.5) * U, y = (R.r + BR + 0.5) * U;
          g.circle(x, y, R.max * U).fill({ color: 0xFFE3A0, alpha: 0.1 }).circle(x, y, R.max * U).stroke({ width: 5, color: 0xFFE3A0, alpha: 0.9 });
          if (R.min) g.circle(x, y, R.min * U).fill({ color: 0x1A0F0A, alpha: 0.3 }).circle(x, y, R.min * U).stroke({ width: 4, color: 0xFF8A6A, alpha: 0.85 });
        }
      }
      this.isoMarks.addChild(g); this.editMarks = g;
    }
    // the fort cell under a point of the canvas (a tall picture over the cell behind it takes the tap for its own cell)
    cellAt(sx, sy) {
      const b = this.battle; if (!b || !this.ready) return null;
      const hit = this.structureAt(sx, sy), BR = this.B.rules.BORDER;
      if (hit) { const s = b.S[hit.i]; return { r: s.r, c: s.c, hit: true }; }
      const w = this.screenToWorld(sx, sy), f = this.toFixed(w.x, w.y), c = Math.floor(f.x / FX) - BR, r = Math.floor(f.y / FX) - BR;
      return r >= 0 && c >= 0 && r < b.rows && c < b.cols ? { r, c, hit: false } : null;
    }
    screenOfCell(r, c) { const BR = this.B.rules.BORDER, p = this.toWorld((c + BR + 0.5) * FX, (r + BR + 0.5) * FX), cam = this.cam; return { x: (p.x - cam.x) * cam.z + this.cx, y: (p.y - cam.y) * cam.z + this.cy }; }

    // ------------------------------------------------------------ the renderer
    async initPixi() {
      const cv = this.el.canvas, r = this.stageRect(), dpr = window.devicePixelRatio || 1;
      this.res = Math.min(dpr, this.q < 0.6 || this.mode === 'demo' ? 1.5 : 2);
      const app = new PIXI.Application();
      await app.init({ canvas: cv, width: Math.max(2, r.width), height: Math.max(2, r.height), resolution: this.res, autoDensity: true, background: this.world.field ? toInt(this.world.field.background) : 0x29521f, antialias: !this.phone,
        preference: 'webgl', powerPreference: 'high-performance', autoStart: false, sharedTicker: false });
      try { app.ticker.stop(); } catch (e) { /* never started */ }
      if (this.dead) { try { app.destroy({ removeView: false }, { children: true, context: true }); } catch (e) { /* half made */ } return; }   // closed while the renderer was starting
      this.app = app; this.vw = r.width; this.vh = r.height;
      const C = () => new PIXI.Container(), L = this.L = {};
      L.world = C(); app.stage.addChild(L.world);
      for (const k of ['ground', 'tint', 'scar', 'zone', 'decor', 'decal', 'marks', 'shade', 'sorted', 'over', 'badges', 'bars']) { L[k] = C(); L.world.addChild(L[k]); }
      L.sorted.sortableChildren = true;
      app.stage.eventMode = 'none';
      if (!this._ctx) {
        this._ctx = true;
        this.on(cv, 'webglcontextlost', e => { e.preventDefault(); this.lost = true; this.lostAt = performance.now(); if (this.mode === 'demo') this.fail(new Error('the drawing surface was lost')); });
        this.on(cv, 'webglcontextrestored', () => { this.lost = false; });
      }
    }
    own(cvs) { const t = PIXI.Texture.from(cvs); t.source.autoGenerateMipmaps = true; t.source.scaleMode = 'linear'; this.tex.own.push(t); return t; }
    sub(t, x, y, w, h) { const s = new PIXI.Texture({ source: t.source, frame: new PIXI.Rectangle(x, y, w, h) }); this.tex.own.push(s); return s; }
    load(url) {
      if (!url) return Promise.resolve(null);
      return PIXI.Assets.load(url).then(t => { if (t && t.source) { t.source.autoGenerateMipmaps = true; t.source.scaleMode = 'linear'; } return t || null; }, () => null);
    }
    packUrl(group, id, size) { const P = glob.pack; if (!P) return null; try { const u = P.url(group, id, size); return u && String(id).includes('@') ? u.replace('@', '%40') : u; } catch (e) { return null; } }
    hasBattleArt(id) { const P = glob.pack; return !!(P && P.groups && P.groups.battle && Array.isArray(P.groups.battle.ids) && P.groups.battle.ids.includes(id)); }

    // The opaque box of a picture (texture px), measured once: buildings stand on their footprint as in engine/world.js.
    box(tex) {
      const src = tex.source; let b = this.tex.geom.get(src);
      if (b) return b;
      const W = tex.width, H = tex.height;
      b = { x0: 0, y0: 0, x1: W, y1: H, w: W, h: H, W, H };
      try {
        const N = 96, c = canvas(N, N), g = c.getContext('2d', { willReadFrequently: true });
        g.drawImage(src.resource, 0, 0, N, N);
        const d = g.getImageData(0, 0, N, N).data; let x0 = N, y0 = N, x1 = -1, y1 = -1;
        for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (d[(y * N + x) * 4 + 3] >= 96) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
        if (x1 >= 0) { b = { x0: x0 / N * W, y0: y0 / N * H, x1: (x1 + 1) / N * W, y1: (y1 + 1) / N * H, W, H }; b.w = b.x1 - b.x0; b.h = b.y1 - b.y0; }
      } catch (e) { /* not readable: the whole frame stands in */ }
      this.tex.geom.set(src, b);
      return b;
    }
    // world px a texture px, and the anchor that puts the footprint's centre on the cell's centre
    stand(tex, width) { const b = this.box(tex), k = width / Math.max(1, b.w); return { tex, k, ax: (b.x0 + b.w / 2) / b.W, ay: (b.y1 - b.w * RATIO / 2) / b.H, top: (b.y1 - b.w * RATIO / 2 - b.y0) * k }; }

    // ------------------------------------------------------------ coordinates
    toWorld(fx, fy) { const gx = fx / FX, gy = fy / FX; return { x: (gx - gy) * HW, y: (gx + gy) * HH }; }
    toFixed(wx, wy) { return { x: Math.round((wx / HW + wy / HH) / 2 * FX), y: Math.round((wy / HH - wx / HW) / 2 * FX) }; }
    screenToWorld(sx, sy) { const c = this.cam; return { x: (sx - this.cx) / c.z + c.x, y: (sy - this.cy) / c.z + c.y }; }

    // ------------------------------------------------------------ the scene
    async start() {
      if (!this.root) return;
      try {
        await this.prepareScene();
        if (this.dead) return;
      } catch (e) { this.fail(e); return; }
      if (this.mode === 'demo') { this.startDemo(); return; }
      if (this.mode !== 'edit') this.buildBar(); else { this.measure(); this.fit(true); }
      this.ready = true;
      if (this.mode === 'fight' && !this.reduced) this.beginIntro();
      this.root.dataset.phase = this.battle.phase;
      if (this.el.veil) { this.el.veil.classList.add('bv-out'); setTimeout(() => { if (this.el && this.el.veil) this.el.veil.remove(); }, 420); }
      if (!this.reduced) { this.root.classList.add('bv-enter'); setTimeout(() => { if (this.root) this.root.classList.remove('bv-enter'); }, 900); }   // the field settles in as the veil lifts
      this.town = glob.townTicker; if (this.town && this.town.started) { try { this.town.stop(); } catch (e) { this.town = null; } } else this.town = null;   // the town is covered: its frames are saved for the fight
      if (this.mode === 'fight') { cue('horn'); this.startCoach(false); }
      if (this.mode === 'edit') { this.drawMarks(); if (typeof this.o.onReady === 'function') { try { this.o.onReady(this); } catch (e) { try { console.warn('[battle-view] onReady', e); } catch (x) { /* no console */ } } } }
      else this.buildLegend();
      this.last = performance.now();
      const loop = now => { if (this.dead) return; this.raf = requestAnimationFrame(loop); this.frame(now); };
      this.raf = requestAnimationFrame(loop);
    }
    // A demo plays its script over and over until it is closed. On a phone it draws thirty times a second at most: the town
    // is still running behind the sheet. A demo whose sheet has gone without telling anyone lets itself go.
    startDemo() {
      if (!this.root.isConnected) { this.shutdown(); return; }
      this.measure(); this.fit(true); this.ready = true; this.root.dataset.phase = 'play';
      this.L.badges.visible = false;                         // the signs over the defences belong to a real fight
      const least = this.phone || glob.lowTier ? 30 : 0;
      this.last = performance.now();
      const loop = now => {
        if (this.dead) return;
        if (!this.root.isConnected) { this.shutdown(); return; }
        this.raf = requestAnimationFrame(loop);
        if (!this.seen) { this.last = now; return; }
        if (now - this.last >= least) this.demoFrame(now);
      };
      this.demoFrame(this.last + 1);
      if (this.dead) return;
      this.raf = requestAnimationFrame(loop);
      if (typeof this.o.onReady === 'function') { try { this.o.onReady(this); } catch (e) { /* the caller's own */ } }
    }
    demoFrame(now) {
      let dt = now - this.last; this.last = now; if (!(dt > 0)) dt = 0; if (dt > 400) dt = 50;
      const len = (Number(this.o.loop) || 100) * TICK;
      quiet = true;
      try {
        this.demoMs += dt;
        if (this.demoMs >= len) { this.demoMs = 0; this.loops++; this.root.dataset.loops = this.loops; this.restart(); }
        this.root.classList.toggle('bv-demo-cut', this.demoMs > len - 280);   // a short dip between one showing and the next
        this.advance(dt, false); this.draw(Math.min(dt, 100));
      } catch (e) { this.fail(e); }
      finally { quiet = false; }
    }
    beginIntro() {
      const c = this.cam; if (!c) return;
      this.intro = { t0: performance.now(), dur: 1350, z1: c.z, x1: c.x, y1: c.y, z0: c.z * 0.62, x0: c.x + 2.4 * HW, y0: c.y - 4.5 * HH };
      c.z = this.intro.z0; c.x = this.intro.x0; c.y = this.intro.y0;
      this.root.classList.add('bv-intro');
    }
    endIntro(snap) {
      const I = this.intro; if (!I) return;
      if (snap) { this.cam.z = I.z1; this.cam.x = I.x1; this.cam.y = I.y1; }
      this.intro = null; this.clampCam(); if (this.root) this.root.classList.remove('bv-intro');
    }
    // a card sent in: its banner drops onto the ground where it lands, in a puff of dust (BATTLES.md 24)
    deployFx(x, y) {
      if (this.vt - (this.flagAt || -1e9) < 380 || !this.tex.fx.flag) return;
      this.flagAt = this.vt;
      this.part('flag', x + 4, y, 92, 0, 0, -320, 1600, { tint: this.mineInt, g: 980, s0: 0.95, s1: 0.95, a0: 1, a1: 0 });
      this.after(160, () => { this.dust(x, y, 6, 0.8, this.look === 'space' ? 0xBFE6FF : 0xEADCB8, 1.1); this.ring(x, y, 30, 0xFFFFFF, 360, { a0: 0.75, from: 0.3 }); });
    }
    // "Try again" on the screen that says the field could not be drawn (QA 1209: it happened when the phone ran short
    // of memory): everything drawn is let go and the field is made again on a fresh canvas, the battle as it stands.
    async retry() {
      if (this.retrying || this.dead || !this.el) return;
      this.retrying = true; this.broken = false;
      if (this.el.veil) this.el.veil.innerHTML = `<span>Drawing the field again</span>`;
      try {
        const old = this.el.canvas, cv = document.createElement('canvas'); cv.className = old.className; cv.setAttribute('role', 'img'); cv.setAttribute('aria-label', old.getAttribute('aria-label') || '');
        cancelAnimationFrame(this.raf); this.freeScene(); old.replaceWith(cv); this.el.canvas = cv; this._ctx = false;
        if (!this.ready) { this.retrying = false; await this.start(); return; }
        await this.prepareScene(); if (this.dead) return;
        this.syncAll(); this.lost = false;
        if (this.el.veil) { this.el.veil.classList.add('bv-out'); setTimeout(() => { if (this.el && this.el.veil && !this.broken) this.el.veil.remove(); }, 420); }
        this.last = performance.now(); const loop = now => { if (this.dead) return; this.raf = requestAnimationFrame(loop); this.frame(now); }; this.raf = requestAnimationFrame(loop);
      } catch (e) { this.fail(e); }
      this.retrying = false;
    }
    fail(e) {
      if (this.dead) return;
      try { console.warn('[battle-view]', e); } catch (x) { /* no console */ }
      if (this.mode === 'demo') { this.shutdown(); if (typeof this.o.onFail === 'function') { try { this.o.onFail(); } catch (x) { /* the caller's own */ } } return; }   // the still picture under it stays
      if (this.el && this.el.veil) { this.el.veil.classList.remove('bv-out'); this.el.veil.innerHTML = `<span>The battlefield could not be drawn.</span><span class="bv-row"><button type="button" class="bv-btn bv-primary" data-bv="retry">Try again</button><button type="button" class="bv-btn bv-ghost" data-bv="close">Close</button></span>`; if (!this.el.veil.isConnected) this.root.appendChild(this.el.veil); }
      this.broken = true;
    }

    buildGround() {
      const b = this.battle, L = this.L, U = 64, M = 18, W = b.W, H = b.H, th = glob.theme.ground || {};
      this.M = M;
      const iso = new PIXI.Container(); iso.setFromMatrix(new PIXI.Matrix(HW / U, HH / U, -HW / U, HH / U, 0, 0));
      L.ground.addChild(iso); this.iso = iso; this.U64 = U;
      // until the painted ground is in (or if it never comes): the theme's own green, in one flat field
      // world.field (Port Solace): station deck plates under the map only, open space beyond (BATTLE.field in its battle-data.js)
      const F = this.world.field || null;
      const flat = F ? new PIXI.Graphics().rect(0, 0, W * U, H * U).fill({ color: toInt(F.glass || '#0A1320'), alpha: 0.42 }) : new PIXI.Graphics().rect(-M * U, -M * U, (W + 2 * M) * U, (H + 2 * M) * U).fill({ color: toInt(lighten(th.fertile || '#7DAA46', 0.12)) });
      iso.addChild(flat);
      if (F && F.plates && F.bright) {                     // (a bright plated deck, when a world asks for one) a station's deck: bright panels, one to a cell, with seams, bolts and guide lights
        const n = 256, tex = this.own(paintGround({ plates: true, base: F.deck, light: F.deckLight || lighten(F.deck, 0.12), dark: F.seam }, n)); tex.source.addressMode = 'repeat';
        const ts = new PIXI.TilingSprite({ texture: tex, width: W * U, height: H * U }); ts.tileScale.set(4 * U / n); iso.addChild(ts);
      }
      const P = (x, y) => [(x - y) * HW, (x + y) * HH], quad = (g, x0, y0, x1, y1) => g.poly([...P(x0, y0), ...P(x1, y0), ...P(x1, y1), ...P(x0, y1)]);
      const t = new PIXI.Graphics();
      // the land beyond the field lies in shade, so the field itself is the brightest thing on the screen
      // a town on its land, as on the town screen: no board, no painted border (a station keeps its deck's edge)
      if (F) {
        const nd = (x, y) => x >= 0 && y >= 0 && x < W && y < H && !!b.nodrop[y * W + x], pad = toInt(F.pad || '#161C26'), panel = toInt(F.panel || '#222A36'), rim = toInt(F.light || '#8FD8FF');
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (nd(x, y)) quad(t, x, y, x + 1, y + 1).fill({ color: pad, alpha: 0.97 });
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (nd(x, y)) quad(t, x + 0.06, y + 0.06, x + 0.94, y + 0.94).fill({ color: panel, alpha: 0.9 });
        // hull plating (BATTLES.md 23): each plate bevelled, its upper edges lit by the scene's one sun and its lower ones
        // in shade, a brushed sheen across it and four bolts; every third plate a vent grille
        { const lit = new PIXI.Graphics(), dk = new PIXI.Graphics(), bolts = new PIXI.Graphics(), sheen = new PIXI.Graphics(), vent = new PIXI.Graphics();
          for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
            if (!nd(x, y)) continue;
            lit.moveTo(...P(x + 0.07, y + 0.93)).lineTo(...P(x + 0.07, y + 0.07)).lineTo(...P(x + 0.93, y + 0.07));
            dk.moveTo(...P(x + 0.93, y + 0.07)).lineTo(...P(x + 0.93, y + 0.93)).lineTo(...P(x + 0.07, y + 0.93));
            quad(sheen, x + 0.07, y + 0.07, x + 0.93, y + 0.42);
            for (const [i, j] of [[0.16, 0.16], [0.84, 0.16], [0.16, 0.84], [0.84, 0.84]]) bolts.circle(...P(x + i, y + j), 1.15);
            if ((x * 7 + y * 3) % 5 === 0) for (let k = 0; k < 4; k++) vent.moveTo(...P(x + 0.3, y + 0.34 + k * 0.1)).lineTo(...P(x + 0.7, y + 0.34 + k * 0.1));
          }
          sheen.fill({ color: 0xBFD9F2, alpha: 0.05 }); lit.stroke({ width: 1.3, color: 0xD6ECFF, alpha: 0.3 }); dk.stroke({ width: 1.6, color: 0x000000, alpha: 0.5 });
          bolts.fill({ color: 0xA9BCD0, alpha: 0.45 }); vent.stroke({ width: 1.6, color: 0x02060C, alpha: 0.55 });
          this._deck = [sheen, vent, lit, dk, bolts]; }
        // the outpost's energy shield: its edge glows and breathes (draw())
        { const sh = new PIXI.Graphics();
          for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { if (!nd(x, y)) continue; for (const [a, c, d, e, f] of [[!nd(x, y - 1), x, y, x + 1, y], [!nd(x, y + 1), x, y + 1, x + 1, y + 1], [!nd(x - 1, y), x, y, x, y + 1], [!nd(x + 1, y), x + 1, y, x + 1, y + 1]]) if (a) sh.moveTo(...P(c, d)).lineTo(...P(e, f)); }
          sh.stroke({ width: 7, color: rim, alpha: 0.35, cap: 'round', join: 'round' }); sh.blendMode = 'add'; this.shieldRim = sh; this._deck.push(sh); }
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { if (!nd(x, y)) continue; for (const [a, c, d, e, f] of [[!nd(x, y - 1), x, y, x + 1, y], [!nd(x, y + 1), x, y + 1, x + 1, y + 1], [!nd(x - 1, y), x, y, x, y + 1], [!nd(x + 1, y), x + 1, y, x + 1, y + 1]]) if (a) t.moveTo(...P(c, d)).lineTo(...P(e, f)); }
        t.stroke({ width: 1.6, color: rim, alpha: 0.6 });
        quad(t, 0, 0, W, H).stroke({ width: 1.5, color: rim, alpha: 0.35 });
      }
      if (F) {   // the deck's seams, the slab's two sides where the deck ends and guide lights along its edge
        for (let i = 0; i <= W; i++) t.moveTo(...P(i, 0)).lineTo(...P(i, H)); for (let j = 0; j <= H; j++) t.moveTo(...P(0, j)).lineTo(...P(W, j)); t.stroke({ width: 1, color: toInt(F.light || '#8FD8FF'), alpha: 0.1 });
        for (let i = 0; i < W; i++) t.circle(...P(i + 0.5, H), 2.2).circle(...P(i + 0.5, 0), 2.2); for (let j = 0; j < H; j++) t.circle(...P(0, j + 0.5), 2.2).circle(...P(W, j + 0.5), 2.2); t.fill({ color: toInt(F.light), alpha: 0.55 });
      }
      L.tint.addChild(t); if (this._deck) { L.tint.addChild(...this._deck); this._deck = null; }
      // where no one may be dropped: red when a tap lands there, and its edge always in sight while units are left
      const fill = new PIXI.Graphics(), line = new PIXI.Graphics(), under = new PIXI.Graphics(), no = (x, y) => x >= 0 && y >= 0 && x < W && y < H && !!b.nodrop[y * W + x];
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        if (!no(x, y)) continue;
        quad(fill, x, y, x + 1, y + 1).fill({ color: 0xFF3B30, alpha: 1 });
        for (const [a, c, d, e, f] of [[!no(x, y - 1), x, y, x + 1, y], [!no(x, y + 1), x, y + 1, x + 1, y + 1], [!no(x - 1, y), x, y, x, y + 1], [!no(x + 1, y), x + 1, y, x + 1, y + 1]]) if (a) { line.moveTo(...P(c, d)).lineTo(...P(e, f)); under.moveTo(...P(c, d)).lineTo(...P(e, f)); }
      }
      under.stroke({ width: 5, color: 0xB01208, alpha: 0.4, cap: 'round' }); line.stroke({ width: 1.8, color: 0xFFD0C8, alpha: 1, cap: 'round' }); line.addChildAt(under, 0);
      // the way in: the ground just outside that line, lit in the army's colour (the rules are the core's; this only shows them)
      const band = new PIXI.Graphics(), edge = new PIXI.Graphics(), near = (x, y, d) => { for (let j = -d; j <= d; j++) for (let i = -d; i <= d; i++) if (no(x + i, y + j)) return true; return false; };
      const BW = 2, lit = (x, y) => x >= 0 && y >= 0 && x < W && y < H && !no(x, y) && near(x, y, BW);
      // strongest beside the line, fading outward over two cells; its inner edge is a bright line in the same colour
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        if (!lit(x, y)) continue;
        quad(band, x, y, x + 1, y + 1).fill({ color: 0xFFFFFF, alpha: near(x, y, 1) ? 1 : 0.5 });
        for (const [a, c, d, e, f] of [[no(x, y - 1), x, y, x + 1, y], [no(x, y + 1), x, y + 1, x + 1, y + 1], [no(x - 1, y), x, y, x, y + 1], [no(x + 1, y), x + 1, y, x + 1, y + 1]]) if (a) edge.moveTo(...P(c, d)).lineTo(...P(e, f));
      }
      band.tint = toInt(lighten(this.mineCss, 0.62)); edge.stroke({ width: 3, color: 0xFFFFFF, alpha: 1, cap: 'round' }); edge.tint = toInt(lighten(this.mineCss, 0.45));
      band.alpha = 0; edge.alpha = 0;
      fill.alpha = 0; line.alpha = this.mode === 'fight' ? 0.85 : 0;
      L.zone.addChild(band, edge, fill, line); this.zone = { fill, line, band, edge };
      // rings and reach circles lie on the ground: one container in the ground's own projection
      const im = new PIXI.Container(); im.setFromMatrix(new PIXI.Matrix(HW / U, HH / U, -HW / U, HH / U, 0, 0)); L.marks.addChild(im); this.isoMarks = im;
    }
    async loadGround() {
      const WA = glob.worldArt, RA = glob.regionArt, reg = this.o.region && RA && RA.regions && RA.regions[this.o.region];
      let url = null, cells = 7;
      if (this.world.field && !reg && !(WA && WA.ground && WA.ground.land)) {   // Port Solace: the sector's painted nebula behind the station, dimmed
        const t = this.world.field.backdrop ? await this.load(this.world.field.backdrop) : null; if (!t || this.dead) return;
        const b = this.battle, c = this.toWorld(b.W * 500, b.H * 500), sp = new PIXI.Sprite(t), span = (b.W + b.H + 2 * this.M) * HW;
        sp.anchor.set(0.5); sp.position.set(c.x, c.y); sp.scale.set(span / Math.max(1, Math.min(t.width, t.height))); sp.alpha = 0.85;
        this.L.ground.addChildAt(sp, 0); return;
      }
      const own = this.world.ground, photo = (reg && reg.ground && reg.ground.land) || (WA && WA.ground && WA.ground.land);
      if (own && own.base && !photo) {                              // the world's own battle ground, painted here (no download)
        const n = this.phone ? 384 : 512, c = paintGround(own, n), tex = this.own(c); tex.source.addressMode = 'repeat';
        // in screen space (not on the diamond), so blades stand upright: a tile is `cells` cells wide on the screen
        const b = this.battle, M = this.M, x0 = -(b.H + M) * HW, x1 = (b.W + M) * HW, y0 = -2 * M * HH, y1 = (b.W + b.H + 2 * M) * HH;
        const ts = new PIXI.TilingSprite({ texture: tex, width: x1 - x0, height: y1 - y0 }); ts.position.set(x0, y0); ts.tileScale.set((own.cells || 4) * 2 * HW / n);
        this.L.ground.addChildAt(ts, Math.min(1, this.L.ground.children.length));
        return;
      }
      if (reg && reg.ground && reg.ground.land) { url = RA.base + ((this.phone && reg.ground.land.small) || reg.ground.land.url); cells = reg.ground.land.cells || 7; }
      else if (WA && WA.ground && WA.ground.land) { url = WA.base + WA.ground.land.url; cells = WA.ground.land.cells || 7; }
      const t = await this.load(url);
      if (!t || this.dead) return;
      // the painted ground, lifted: a fight is played in full daylight whatever the hour in the town
      const n = Math.min(1024, t.width), c = canvas(n, n), g = c.getContext('2d');
      let tex = t;
      try { const h = canvas(n / 2, n / 2); h.getContext('2d').drawImage(t.source.resource, 0, 0, n / 2, n / 2); g.imageSmoothingQuality = 'high'; g.drawImage(t.source.resource, 0, 0, n, n); brighten(c, 1.1, 1.05, 1.03); tex = this.own(c); this.readGround(c); } catch (e) { tex = t; }
      tex.source.addressMode = 'repeat';
      const b = this.battle, U = this.U64, M = this.M, ts = new PIXI.TilingSprite({ texture: tex, width: (b.W + 2 * M) * U, height: (b.H + 2 * M) * U });
      ts.position.set(-M * U, -M * U); ts.tileScale.set(cells * U / tex.width);
      this.iso.addChild(ts);
      await this.loadYard(WA, RA, reg);
    }
    // the ground's average colour: the tint for battle pictures (a quarter of the way to it) and the earth at a wall's foot
    readGround(c) {
      try {
        const s = canvas(8, 8), g = s.getContext('2d', { willReadFrequently: true }); g.drawImage(c, 0, 0, 8, 8);
        const d = g.getImageData(0, 0, 8, 8).data; let r = 0, gg = 0, b = 0; for (let i = 0; i < d.length; i += 4) { r += d[i]; gg += d[i + 1]; b += d[i + 2]; }
        r /= 64; gg /= 64; b /= 64; const mx = Math.max(r, gg, b, 1);
        this.groundCss = hex(r, gg, b); this.gradeInt = toInt(mix('#ffffff', hex(r / mx * 255, gg / mx * 255, b / mx * 255), 0.2));
        for (const q of this.S) if (q.kind === 1 && q.sp && q.alive) { this.tex.piece.forEach((v, k) => { if (k[0] === 'w') this.tex.piece.delete(k); }); break; }
        for (const q of this.S) if (q.kind === 1 && q.sp && q.alive) this.dress(q);
      } catch (e) { /* the pictures stay as they were photographed */ }
    }
    // Trodden ground under the town: the world's own second ground tile (packed earth, sand, paving) laid where the
    // town stands and a cell round it, fading out into the land, so buildings and walls stand on a prepared place.
    async loadYard(WA, RA, reg) {
      const G = (reg && reg.ground) || (WA && WA.ground) || {}, pick = G.sand || G.land2, base = reg && reg.ground && (reg.ground.sand || reg.ground.land2) ? RA.base : WA ? WA.base : '';
      const t = pick ? await this.load(base + ((this.phone && pick.small) || pick.url)) : null;
      if (this.dead || !this.iso) return;
      try {
        const b = this.battle, W = b.W, H = b.H, px = 20, c = canvas(W * px, H * px), g = c.getContext('2d'), m = canvas(W * px, H * px), mg = m.getContext('2d');
        mg.filter = 'blur(' + Math.round(px * 0.55) + 'px)'; mg.fillStyle = '#fff';
        if (this.mode === 'edit' || this.isFort) { const BR = this.B.rules.BORDER; mg.fillRect((BR - 0.3) * px, (BR - 0.3) * px, (b.cols + 0.6) * px, (b.rows + 0.6) * px); }   // a fort stands on its own prepared square
        else for (const s of b.S) { if (s.kind === 4) continue; const x = Math.floor(s.x / FX), y = Math.floor(s.y / FX); mg.fillRect((x - 0.55) * px, (y - 0.55) * px, px * 2.1, px * 2.1); }
        if (t) { const k = (pick.cells || 4) * px / t.width, p = g.createPattern(t.source.resource, 'repeat'); p.setTransform(new DOMMatrix([k, 0, 0, k, 0, 0])); g.fillStyle = p; g.fillRect(0, 0, c.width, c.height); brighten(c, 1.05, 1.03, 1.02); }
        else { g.fillStyle = this.groundCss ? mix(this.groundCss, '#8A6B45', 0.45) : '#8A6B45'; g.fillRect(0, 0, c.width, c.height); }
        g.globalCompositeOperation = 'destination-in'; g.drawImage(m, 0, 0); g.globalCompositeOperation = 'source-over';
        const sp = new PIXI.Sprite(this.own(c)); sp.scale.set(this.U64 / px); sp.alpha = t ? 0.7 : 0.5; this.iso.addChild(sp);
      } catch (e) { /* the town stands on the land as it is */ }
    }
    async loadDecor() {
      const P = glob.pack, ids = P && P.groups && P.groups.decor && P.groups.decor.ids;
      if (!ids || !ids.length || this.q < 0.5 || this.mode === 'demo') return;
      const size = P.groups.decor.sizes[0], tex = await Promise.all(ids.map(id => this.load(this.packUrl('decor', id, size))));
      if (this.dead) return;
      const b = this.battle, got = tex.filter(Boolean); if (!got.length) return;
      let st = (b.rng ^ 0x5bd1e995) >>> 0 || 7; const r = () => { st ^= st << 13; st >>>= 0; st ^= st >>> 17; st ^= st << 5; st >>>= 0; return st / 4294967296; };
      const spots = [], n = this.phone ? 30 : 54;
      for (let i = 0; i < n * 4 && spots.length < n; i++) {
        const side = Math.floor(r() * 4), along = r(), out = 1.6 + r() * r() * 6;
        const x = side < 2 ? along * (b.W + 6) - 3 : side === 2 ? -out : b.W + out, y = side < 2 ? (side === 0 ? -out : b.H + out) : along * (b.H + 6) - 3;
        if (spots.some(s => Math.abs(s.x - x) + Math.abs(s.y - y) < 1.5)) continue;
        spots.push({ x, y, t: got[Math.floor(r() * got.length)], k: 0.8 + r() * 0.5 });
      }
      spots.sort((a, c) => (a.x + a.y) - (c.x + c.y));
      const layer = new PIXI.Container();
      for (const s of spots) {
        const g = this.stand(s.t, 1.25 * HW * s.k), sp = new PIXI.Sprite(s.t), sh = new PIXI.Sprite(this.tex.fx.shade), p = { x: (s.x - s.y) * HW, y: (s.x + s.y) * HH };
        sh.anchor.set(0.5); sh.position.set(p.x, p.y); sh.scale.set(HW * s.k * 1.5 / 64, HW * s.k * 0.8 / 32); sh.alpha = 0.4;
        sp.anchor.set(g.ax, Math.min(0.97, g.ay + 0.04)); sp.scale.set(g.k); sp.position.set(p.x, p.y); sp.tint = 0xC8D6C0;
        layer.addChild(sh, sp);
      }
      this.L.decor.addChild(layer);
    }

    // A structure's view. Everything it shows comes from battle.S[i]; `hp` and `alive` are what has been SHOWN so far
    // (an arrow still in the air has already counted in the core).
    buildStructures() {
      const b = this.battle, L = this.L, fx = this.tex.fx;
      for (const v of this.S) this.dropStructure(v);
      for (const q of this.gates || []) this.dropGate(q);
      this.S = []; this.gates = [];
      this.wallAt = new Map();
      for (const s of b.S) if (s.kind === 1) this.wallAt.set(s.r * 100 + s.c, s.i);
      this.findGates();
      for (const s of b.S) {
        const p = this.toWorld(s.x, s.y), v = { i: s.i, id: s.id, kind: s.kind, lvl: s.lvl, x: p.x, y: p.y, hp: s.hp, max: s.max, alive: s.alive, top: 40, k: 1, sx: 1, shake: 0, flash: 0, fire: 0, bar: null, barAt: -1e9, crack: null, smokeAt: 0, fall: -1, sp: null, shade: null, big: s.id === 'hub' };
        v.sp = new PIXI.Sprite(); v.sp.zIndex = Math.round(p.y * 10); v.sp.position.set(p.x, p.y);
        if (s.kind !== 4) { v.shade = new PIXI.Sprite(fx.shade); v.shade.anchor.set(0.5); v.shade.position.set(p.x + 6, p.y + 4.5); v.shade.scale.set(1.3, 1.25); v.shade.alpha = SHADE_A; v.shade.visible = s.kind !== 1; L.shade.addChild(v.shade); }   // a wall's shadow is in its own picture
        L.sorted.addChild(v.sp);
        this.S.push(v);
        this.dress(v);
        const mk = this.mode === 'edit' ? null : s.id === 'hub' ? 'hub' : s.kind === 2 ? 'tower' : s.kind === 3 ? 'artillery' : s.kind === 5 ? 'guard' : s.id === 'security' ? 'security' : null;
        if (mk) {
          v.mk = mk;
          v.mark = new PIXI.Sprite(fx.disc); v.mark.anchor.set(0.5); v.mark.position.set(p.x, p.y); v.mark.scale.set(mk === 'hub' ? 0.8 : 0.6); v.mark.tint = mk === 'hub' ? 0xFFC93D : this.theirsInt; v.mark.alpha = 0.42; L.marks.addChild(v.mark);
          v.badge = new PIXI.Sprite(this.markTex(mk)); v.badge.anchor.set(0.5, 1); L.badges.addChild(v.badge);
          if (!s.alive) { v.mark.visible = false; v.badge.visible = false; }
        }
        if (!s.alive) { v.alive = false; v.sp.visible = false; if (v.shade) v.shade.visible = false; if (s.kind !== 4 && s.max > 1) this.rubble(v, true); else if (s.kind === 4) this.trapDecal(v); }
        else if (s.kind === 4 && this.mode !== 'edit') v.sp.visible = false;         // a trap is not seen until it springs (its owner sees it in the editor)
      }
      this.buildGates();
    }
    // A gate (BATTLES.md 20): an open cell with wall on both sides of it in one line and none across. Nothing of the
    // battle changes: the cell is open ground in the core, as it was; the view stands a gateway in it (the post
    // behind and the post in front with the lintel are two pictures, so a unit walking through is sorted between them).
    findGates() {
      const b = this.battle, occ = new Set(); this.gateAt = new Map(); this.gateList = [];
      for (const s of b.S) if (s.r != null) occ.add(s.r * 100 + s.c);
      const W = (r, c) => { const i = this.wallAt.get(r * 100 + c); return i == null ? null : b.S[i]; };
      for (const s of b.S) {
        if (s.kind !== 1) continue;
        for (const [dr, dc, axis] of [[0, 1, 'x'], [1, 0, 'y']]) {
          const r = s.r + dr, c = s.c + dc, o = W(s.r + 2 * dr, s.c + 2 * dc); if (!o || occ.has(r * 100 + c) || this.gateAt.has(r * 100 + c)) continue;
          if (axis === 'x' ? (W(r - 1, c) || W(r + 1, c)) : (W(r, c - 1) || W(r, c + 1))) continue;
          const q = { r, c, axis, a: s.i, b: o.i, lvl: Math.min(s.lvl, o.lvl), far: null, near: null, gone: false }; this.gateAt.set(r * 100 + c, q); this.gateList.push(q);
        }
      }
    }
    buildGates() {
      for (const q of this.gateList || []) {
        const A = this.S[q.a], B = this.S[q.b]; if (!A || !B) continue;
        q.x = (A.x + B.x) / 2; q.y = (A.y + B.y) / 2; q.gone = !(A.alive && B.alive);
        for (const part of ['far', 'near']) { const sp = new PIXI.Sprite(); sp.visible = !q.gone; this.L.sorted.addChild(sp); q[part] = sp; }
        this.dressGate(q); this.gates.push(q);
      }
    }
    dressGate(q) {
      for (const part of ['far', 'near']) {
        const sp = q[part]; if (!sp) continue;
        const key = 'g' + q.lvl + ':' + q.axis + ':' + part + ':' + (this.wallVer | 0); let p = this.tex.piece.get(key);
        if (!p) { const d = BattlePieces.gate(Object.assign(this.wallArgs(q.lvl), { axis: q.axis, part })); p = { tex: this.own(d.cv), ax: d.ax, ay: d.ay, k: 1 / BAKE, dy: d.dy }; this.tex.piece.set(key, p); }
        sp.texture = p.tex; sp.anchor.set(p.ax, p.ay); sp.scale.set(p.k); sp.position.set(q.x, q.y); sp.zIndex = Math.round((q.y + p.dy) * 10);
      }
    }
    dropGate(q) { for (const k of ['far', 'near']) if (q[k]) { q[k].destroy(); q[k] = null; } }
    // what BattlePieces.wall and .gate are given for a level: the wall textures that have loaded, the world's wall picture
    wallKit() { if (!this.wallKitMemo) this.wallKitMemo = BattlePieces.kit ? BattlePieces.kit(this.world, id => this.hasBattleArt(id)) : { look: null, ids: {}, img: null }; return this.wallKitMemo; }
    wallArgs(lvl) {
      const img = this.wallImg && this.wallImg.all, T = this.wallTex, tex = {};
      let src = null, box = null; try { if (img) { src = img.source.resource; box = this.box(img); } } catch (e) { src = null; }
      if (T) for (const k of Object.keys(T)) { try { if (T[k]) tex[k] = T[k].source.resource; } catch (e) { /* built instead */ } }
      return { tex, img: src, box, lvl, look: this.wallKit().look, colour: this.mode === 'edit' || this.o.own ? this.team : this.rival /* your own fort (editor, a defence, a test attack) in your colour */, scale: BAKE, base: this.world.field ? (this.world.field.pad || '#10151D') : this.groundCss ? darken(this.groundCss, 0.25) : null };
    }
    wallGate(v) { const s = this.battle.S[v.i], G = this.gateAt, at = (r, c) => !!G && G.has(r * 100 + c) && !(G.get(r * 100 + c).axis === 'x' ? r !== s.r : c !== s.c); return (at(s.r - 1, s.c) ? 1 : 0) | (at(s.r, s.c + 1) ? 2 : 0) | (at(s.r + 1, s.c) ? 4 : 0) | (at(s.r, s.c - 1) ? 8 : 0); }
    dropStructure(v) { for (const k of ['sp', 'shade', 'crack', 'rub', 'scorch', 'mark', 'badge', 'aim']) if (v[k]) { v[k].destroy(); v[k] = null; } if (v.bar) this.freeBar(v); }
    markTex(kind) { const m = this.tex.mark || (this.tex.mark = {}); if (!m[kind]) m[kind] = this.own(drawMark(kind, kind === 'hub' ? '#F2B01E' : '#E0322B', kind === 'hub' ? '#4A2C00' : '#FFFFFF')); return m[kind]; }
    wallMask(v) { const s = this.battle.S[v.i], at = (r, c) => this.wallAt.get(r * 100 + c) != null; return (at(s.r - 1, s.c) ? 1 : 0) | (at(s.r, s.c + 1) ? 2 : 0) | (at(s.r + 1, s.c) ? 4 : 0) | (at(s.r, s.c - 1) ? 8 : 0); }
    // a wall cell's picture: BattlePieces.wall, textured geometry from the world's wall textures (BATTLES.md 20), from
    // its wall picture until they are in. state: ok | crack | half | ruin.
    wallPiece(v, state) {
      const s = this.battle.S[v.i], mask = this.wallMask(v), gate = this.wallGate(v), key = 'w' + s.lvl + ':' + mask + ':' + gate + ':' + state + ':' + (this.wallVer | 0);
      let p = this.tex.piece.get(key);
      if (!p) {
        const d = BattlePieces.wall(Object.assign(this.wallArgs(s.lvl), { mask, gate, state })), t = this.own(d.cv);
        p = { tex: t, ax: d.ax, ay: d.ay, k: 1 / BAKE, top: d.h }; this.tex.piece.set(key, p);
      }
      return p;
    }
    // A wall picture has arrived: every wall, fallen wall and gate is drawn again, and the pictures made before it are
    // let go (they are a quarter of a megabyte each on the graphics card).
    wallsAgain() {
      this.wallVer = (this.wallVer | 0) + 1;
      for (const q of this.S) { if (q.kind !== 1) continue; if (q.sp && (q.alive || q.fall >= 0)) this.dress(q); if (!q.alive && q.rub) { q.rub.destroy(); q.rub = null; this.rubble(q, true); } }
      for (const q of this.gates || []) if (!q.gone) this.dressGate(q);
      const tail = ':' + this.wallVer;
      for (const [key, p] of this.tex.piece) { if (!/^[wg][123]:/.test(key) || key.endsWith(tail)) continue; this.tex.piece.delete(key); const i = this.tex.own.indexOf(p.tex); if (i >= 0) this.tex.own.splice(i, 1); try { p.tex.destroy(true); } catch (e) { /* already gone */ } }
    }
    piece(id, lvl, mask) {
      const key = id + '@' + lvl + ':' + mask; let p = this.tex.piece.get(key);
      if (!p) { const d = drawPiece(id, lvl, this.rival, mask); const t = this.own(d.cv); p = { tex: t, ax: d.ax, ay: d.ay, k: 1 / BAKE, top: (d.ay * d.cv.height - this.box(t).y0) / BAKE }; this.tex.piece.set(key, p); }
      return p;
    }
    // Gives a structure its picture: the real one when it is in, the stand-in until then (or for good).
    dress(v) {
      const s = this.battle.S[v.i]; let g = null;
      if (s.kind === 1) g = this.wallPiece(v, v.wst || 'ok');
      else if (v.art) g = v.art;
      else if (s.kind === 0) { const d = this.houseTex || (this.houseTex = {}), key = this.B.BUILDINGS[s.id] + ':' + s.lvl; if (!d[key]) { const h = drawHouse(this.B.BUILDINGS[s.id], s.lvl); const t = this.own(h.cv); d[key] = { tex: t, ax: h.ax, ay: h.ay, k: 1 / BAKE, top: (h.ay * h.cv.height - this.box(t).y0) / BAKE }; } g = d[key]; }
      else g = this.piece(s.id, s.lvl, s.kind === 1 ? this.wallMask(v) : 0);
      v.sp.texture = g.tex; v.sp.anchor.set(g.ax, g.ay); v.k = g.k; v.top = g.top; v.sp.scale.set(g.k);
    }
    async loadBuildings() {
      const b = this.battle, P = glob.pack; if (!P) return;
      const size = this.q >= 0.6 && (window.devicePixelRatio || 1) * this.cam.start * 2 * HW * 1.6 > 200 ? 512 : 256, jobs = [];
      for (const v of this.S) {
        const s = b.S[v.i]; let url = null, width = 0;
        if (s.kind === 0) {
          const F = this.world.fort, pic = (this.isFort && F && F.pictures && F.pictures[s.id]) || s.id;
          for (let n = s.lvl; n > 1 && !url; n--) url = this.packUrl('modules', pic + '@' + n, size);
          url = url || this.packUrl('modules', pic, size);
          // engine/world.js: 0.86 of the cell's width at level 1, 0.95 at level 2, a little over the whole cell at level 3; the hub starts larger
          const k0 = s.id === 'hub' ? 0.95 : 0.86, t = s.lvl >= 3 ? 1 : s.lvl === 2 ? 0.5 : 0; width = k0 * 2 * HW * (1 + (1.04 / k0 - 1) * t);
        } else {
          for (let n = s.lvl; n >= 1 && !url; n--) if (this.hasBattleArt(s.id + '@' + n)) url = this.packUrl('battle', s.id + '@' + n, 256);
          width = 2 * HW * ({ wall: 1.02, tower: 0.7, artillery: 0.84, trap: 0.72, guard: 0.88 }[s.id] || 0.86);   // beside the houses: a tower a storey or two taller, not a keep
        }
        if (!url) continue;
        if (s.kind === 1) {
          // one set of wall pictures for every level (BATTLES.md 25): the world's own, named in its battle data
          if (!this.wallTex) {
            const K = this.wallKit(), W = this.wallImg = {}, X = this.wallTex = {};
            if (K.img && !K.ids.face) jobs.push(this.load(this.packUrl('battle', K.img, 256)).then(t => { if (!t || this.dead) return; W.all = t; this.wallsAgain(); }));
            for (const [kind, id] of Object.entries(K.ids)) jobs.push(this.load(this.packUrl('battle', id, 256)).then(t => { if (!t || this.dead) return; X[kind] = t; this.wallsAgain(); }));
          }
          v.real = true; continue;
        }
        const memo = this.artMemo || (this.artMemo = new Map()), mk = url + '|' + width;
        if (memo.has(mk)) { v.art = memo.get(mk); v.real = true; if (v.alive || v.fall >= 0) this.dress(v); continue; }   // the editor draws the same pictures again after every change
        jobs.push(this.load(url).then(t => { if (!t || this.dead || !v.sp) return; v.art = this.stand(s.kind ? this.soften(t, url) : t, width); memo.set(mk, v.art); v.real = true; if (v.alive || v.fall >= 0) this.dress(v); }));
      }
      // optional pictures of what is left when something falls (ART-REQUESTS.md): x_ruin_<piece>, x_rubble_small, x_rubble_large
      this.extra = this.extra || {};
      for (const [name, w] of [['ruin_wall', 1.02], ['ruin_tower', 0.9], ['ruin_artillery', 0.95], ['ruin_guard', 0.95], ['rubble_small', 0.92], ['rubble_large', 1.05]]) {
        if (!this.hasBattleArt('x_' + name)) continue;
        jobs.push(this.load(this.packUrl('battle', 'x_' + name, 256)).then(t => { if (t && !this.dead) this.extra[name] = this.stand(t, 2 * HW * w); }));
      }
      await Promise.all(jobs);
    }

    // A cut-out's edge, taken in by a pixel and feathered: no bright rim against the ground (once a picture).
    soften(t, key) {
      const C = this.softTex || (this.softTex = new Map()); if (C.has(key)) return C.get(key);
      let out = t;
      try {
        const w = t.width, h = t.height, c = canvas(w, h), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(t.source.resource, 0, 0, w, h);
        const im = g.getImageData(0, 0, w, h), d = im.data, a = new Uint8ClampedArray(w * h);
        for (let i = 0; i < w * h; i++) a[i] = d[i * 4 + 3];
        for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x, m = Math.min(a[i], a[i - 1], a[i + 1], a[i - w], a[i + w]); d[i * 4 + 3] = (m * 3 + a[i]) >> 2; }
        g.putImageData(im, 0, 0); out = this.own(c);
      } catch (e) { out = t; }
      C.set(key, out); return out;
    }
    // The units' pictures: the world's battle sheets (art pack sheets battle_<role>, with their attack rows) when it
    // has them, else a stand-in made from a townsfolk sheet. Either way: tex.unit[role] = { frames, px per world px, ... }.
    async loadUnits() {
      const P = glob.pack, b = this.battle, roles = Object.keys(STAND), jobs = [];
      const atlas = (role, tex, d, k, h) => {
        const frames = {}, rows = d.animations || { front: { row: 0, frames: 8 }, back: { row: 1, frames: 8 }, left: { row: 2, frames: 8 }, right: { row: 3, frames: 8 }, idle: { row: 4, frames: 4 } };
        for (const name of Object.keys(rows)) { frames[name] = []; for (let i = 0; i < rows[name].frames; i++) frames[name].push(this.sub(tex, i * d.cell.w * k, rows[name].row * d.cell.h * k, d.cell.w * k, d.cell.h * k)); }
        const figure = (d.figure || (d.baseline || d.cell.h) - 4) * k;
        this.tex.unit[role] = { frames, scale: h / figure, ay: (d.baseline || d.cell.h) / d.cell.h, h, attack: !!frames.attackRight, real: !d.standin, sil: this.q >= 0.45 ? silhouette(tex, frames) : null };
      };
      // the sheet's figures in plain white, frame for frame: the rim of light and the flash when hit (BATTLES.md 24)
      const silhouette = (tex, frames) => {
        try {
          const src = tex.source.resource, c = canvas(src.width, src.height), g = c.getContext('2d');
          g.drawImage(src, 0, 0); g.globalCompositeOperation = 'source-in'; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
          const st = this.own(c), m = new Map();
          for (const name of Object.keys(frames)) for (const f of frames[name]) m.set(f, this.sub(st, f.frame.x, f.frame.y, f.frame.width, f.frame.height));
          return m;
        } catch (e) { return null; }
      };
      const people = {};
      const person = id => { if (!(id in people)) { const s = P && P.sheets && P.sheets[id] && P.sheets[id].kind === 'person' ? P.sheet(id) : null; people[id] = s ? this.load(s.url).then(t => (t ? { t, s } : null)) : Promise.resolve(null); } return people[id]; };
      const B3 = P && P.battle3d && P.battle3d.units ? P.battle3d : null;
      // The sharper set (BATTLES.md 24) is a quarter of a graphics card's memory a role at full size, so only the roles
      // this battle can show are fetched (its army, its heroes, the guards' line); another role comes when it is first seen.
      const need = this.needRoles();
      for (const role of roles) {
        if (this.mode === 'demo' && !need.has(role)) continue;   // a demo fetches only who is in it
        const own = role === 'guard' && P && P.sheets && P.sheets.battle_guard, R = STAND[role], real = own || (P && P.sheets && P.sheets['battle_' + (role === 'guard' ? 'line' : role)]);
        const m3 = B3 && B3.units[role === 'guard' ? 'line' : role];
        if (m3 && !own && B3.grid && B3.grid.hd) { if (need.has(role)) jobs.push(this.loadHd(role)); continue; }
        jobs.push((async () => {
          if (m3 && !own) {                                   // photographed from a model: nine headings of walk, attack, fall
            const small = (this.phone || this.mode === 'demo') && !(this.vw > 700) && !BIG3D[role], g = B3.grid, k = small ? g.small : 1;   // phones take the lighter sheet (three quarters of the size); a desktop the full one
            const t = await this.load(P.base + B3.dir + (role === 'guard' ? 'line' : role) + (small ? '-s' : '') + '.webp');
            if (t && !this.dead) {
              const cell = m3.cell || g.cell, cw = Math.round(cell[0] * k), ch = Math.round(cell[1] * k), cols = m3.idle + 1, rows = [];
              for (let d = 0; d < g.dirs; d++) { const row = []; for (let c = 0; c < cols; c++) row.push(this.sub(t, c * cw, d * ch, cw, ch)); rows.push(row); }
              const scale = m3.span * PX_M * (this.phone ? 1.15 : 1) / cw, h = m3.h * k * scale;
              this.tex.unit[role] = { d3: m3, rows, scale, ay: g.foot, h, attack: true, real: true, tint: role === 'guard' ? toInt(mix('#ffffff', this.rival, 0.55)) : 0xFFFFFF };
              if (role !== 'guard' && this.mode !== 'demo') { const c = await this.load(P.base + B3.dir + role + '-card.webp'); if (c && this.tex.unit[role]) { this.tex.unit[role].cardTex = c; this.refreshCard(role); } }
              return;
            }
          }
          if (real) {
            const two = real.file2x && (window.devicePixelRatio || 1) > 1.3 && !this.phone, t = await this.load(P.base + (two ? real.file2x : real.file));
            if (this.dead) return;
            if (t) { atlas(role, t, real, two ? 2 : 1, real.big ? R.h * 1.08 : R.h); this.tex.unit[role].tint = role === 'guard' && !own ? toInt(mix('#ffffff', this.rival, 0.4)) : 0xFFFFFF; return; }
          }
          let got = null;
          for (const id of R.from) { got = await person(id); if (got) break; }
          if (this.dead) return;
          let img = null; try { img = got && got.t.source.resource; } catch (e) { img = null; }
          const d = drawStandIn(role, img, got && got.s, this.team, this.rival);
          atlas(role, this.own(d.cv), d, 1, R.h); this.tex.unit[role].card = d;
        })());
      }
      await Promise.all(jobs);
      for (const u of this.U) u.atlas = this.tex.unit[u.role] || u.atlas;
    }
    needRoles() {
      const b = this.battle, need = new Set();
      if (!b || this.mode === 'edit') return need;
      for (const r of Object.keys(b.pool || {})) if (b.pool[r] > 0) need.add(r);
      for (const h of Object.keys(b.heroes || {})) if (b.heroes[h] && b.heroes[h].has) need.add(h);
      for (const u of b.U || []) need.add(u.role);
      if ((b.S || []).some(s => s.kind === 5)) need.add('guard');
      return need;
    }
    // One role of the sharper set: its pages (the phone's at half the size) and where each frame sits on them; each
    // frame is a texture with its trim, so it stands in its whole cell exactly as an untrimmed frame would.
    loadHd(role) {
      const L = this.hdLoads || (this.hdLoads = {}); if (L[role]) return L[role];
      const P = glob.pack, B3 = P.battle3d, name = role === 'guard' ? 'line' : role;
      return (L[role] = (async () => {
        const A = await this.hdAtlas(role, this.phone || this.mode === 'demo');    // a phone, upright or on its side, starts on the half-size pages (and a demo's small stage never needs more)
        if (!A || this.dead) return;
        this.tex.unit[role] = A;
        for (const u of this.U) if (u && !u.gone && u.role === role) u.atlas = A;
        if (role !== 'guard' && this.mode !== 'demo') { const c = await this.load(P.base + B3.dir + name + '-card.webp'); if (c && this.tex.unit[role]) { this.tex.unit[role].cardTex = c; this.refreshCard(role); } }
      })());
    }
    async hdAtlas(role, small) {
      const P = glob.pack, B3 = P.battle3d, g = B3.grid, name = role === 'guard' ? 'line' : role, m3 = B3.units[name], k = small ? g.small || 0.5 : 1;
      if (!m3) return null;                               // a role with no modelled set (a flat unit seen before its sheet came) has no sharper pages
      const maps = this.hdMaps || (this.hdMaps = {});
      if (!maps[name]) maps[name] = fetch(P.base + B3.dir + name + '.json').then(r => r.json()).catch(() => null);
      const urls = (m3.pages || [[0, 0]]).map((p, i) => P.base + B3.dir + name + (small ? '-s' : '-') + i + '.webp');
      const [map, pages] = await Promise.all([maps[name], Promise.all(urls.map(u => this.load(u)))]);
      if (this.dead || !map || pages.some(t => !t)) return null;
      const cell = m3.cell, cw = Math.round(cell[0] * k), ch = Math.round(cell[1] * k), cols = m3.idle + 1, rows = [], own = [];
      for (let d = 0; d < g.dirs; d++) {
        const row = [];
        for (let c = 0; c < cols; c++) {
          const f = map.frames[d * cols + c], src = pages[f[0]].source;
          const t = new PIXI.Texture({ source: src, frame: new PIXI.Rectangle(f[1] * k, f[2] * k, f[3] * k, f[4] * k), orig: new PIXI.Rectangle(0, 0, cw, ch), trim: new PIXI.Rectangle(f[5] * k, f[6] * k, f[3] * k, f[4] * k) });
          own.push(t); row.push(t);
        }
        rows.push(row);
      }
      this.tex.own.push(...own);
      const scale = m3.span * PX_M * (this.phone ? 1.15 : 1) / cw, h = m3.h * k * scale;
      return { d3: m3, hd: true, small, urls, own, rows, scale, ay: g.foot, h, attack: true, real: true, tint: role === 'guard' ? toInt(mix('#ffffff', this.rival, 0.55)) : 0xFFFFFF };
    }
    // A phone holds the half-size pages; zoomed in close (half again past the start), the two roles that fill most of
    // the screen take their full pages, and give them back when the camera has been out again a while: sharp where it
    // is looked at, while what the graphics card holds stays near the phone's budget (BATTLES.md 24).
    sharpen() {
      if (!this.phone || !this.hdLoads || this.mode === 'edit' || this.mode === 'demo' || this.q < 0.5) return;
      const now = performance.now(); if (now - (this.sharpAt || 0) < 450) return; this.sharpAt = now;
      const c = this.cam, close = c.z >= c.start * 1.55, up = this.sharp || (this.sharp = {});
      if (close) {
        this.wideAt = 0;
        const x0 = c.x - this.cx / c.z, x1 = c.x + this.cx / c.z, y0 = c.y - this.cy / c.z, y1 = c.y + (this.vh - this.cy) / c.z, n = {};
        for (const v of this.U) if (v && !v.gone && v.wx > x0 && v.wx < x1 && v.wy > y0 && v.wy < y1 + 40) n[v.role] = (n[v.role] || 0) + (BIG3D[v.role] ? 3 : 1);
        const want = Object.keys(n).sort((a, b) => n[b] - n[a]).slice(0, 2);
        for (const role of want) {
          if (up[role] || !this.tex.unit[role] || !this.tex.unit[role].hd || !this.tex.unit[role].small) continue;
          up[role] = 'loading';
          this.hdAtlas(role, false).then(A => {
            if (!A || this.dead || up[role] !== 'loading') { if (A) this.dropAtlas(A); return; }
            const was = this.tex.unit[role]; A.cardTex = was.cardTex; A.back = was; up[role] = A; this.tex.unit[role] = A;
            for (const u of this.U) if (u && !u.gone && u.role === role) u.atlas = A;
          });
        }
      } else if (Object.keys(up).length) {
        if (!this.wideAt) this.wideAt = now;
        else if (now - this.wideAt > 2500) {
          for (const role of Object.keys(up)) {
            const A = up[role]; delete up[role];
            if (A === 'loading' || !A.back) continue;
            this.tex.unit[role] = A.back; A.back.cardTex = A.cardTex;
            for (const u of this.U) if (u && !u.gone && u.role === role) u.atlas = A.back;
            this.dropAtlas(A);
          }
        }
      }
    }
    dropAtlas(A) {
      for (const t of A.own) { const i = this.tex.own.indexOf(t); if (i >= 0) this.tex.own.splice(i, 1); try { t.destroy(false); } catch (e) { /* gone */ } }
      for (const u of A.urls) { try { PIXI.Assets.unload(u); } catch (e) { /* still in use elsewhere */ } }
    }

    // ------------------------------------------------------------ units
    unitView(u) {
      const L = this.L, fx = this.tex.fx, h = (u.i * 2654435761) >>> 0, an = (h % 628) / 100, rr = 0.07 + ((h >>> 10) % 100) / 100 * 0.27, dx = Math.cos(an) * rr, dy = Math.sin(an) * rr;
      const hero = u.role === 'hero1' || u.role === 'hero2';
      const v = { i: u.i, role: u.role, team: u.team, hero, px: u.x, py: u.y, x: u.x, y: u.y, ox: (dx - dy) * HW, oy: (dx + dy) * HH, wx: 0, wy: 0, row: 'front', dir: 1, dist: 0, lastX: null, lastY: 0,
        hp: u.hp, max: u.max, alive: true, dying: -1, born: this.vt, atk: -1e9, lunge: -1e9, lx: 0, ly: 0, hurt: -1e9, bar: null, still: 0, atlas: this.tex.unit[u.role] || null, sp: new PIXI.Sprite(), shade: new PIXI.Sprite(fx.shade), ring: new PIXI.Sprite(fx.disc), aura: null };
      v.shade.anchor.set(0.5); v.ring.anchor.set(0.5); v.ring.tint = u.team === 0 ? this.mineInt : this.theirsInt;
      L.shade.addChild(v.shade, v.ring); L.sorted.addChild(v.sp);
      if (hero || u.role === 'healer') { v.aura = new PIXI.Sprite(hero ? fx.aura : fx.glow); v.aura.anchor.set(0.5); v.aura.tint = hero ? 0xFFD23F : 0x7CFF8A; v.aura.blendMode = 'add'; L.shade.addChild(v.aura); }
      this.U[u.i] = v;
      return v;
    }
    freeUnit(v) { for (const k of ['sp', 'shade', 'ring', 'aura', 'rim', 'fl']) if (v[k]) { v[k].destroy(); v[k] = null; } if (v.bar) this.freeBar(v); v.gone = true; }
    // what every unit is doing now, between the last tick and this one
    drawUnits(a, dt) {
      const b = this.battle, vt = this.vt;
      for (let i = 0; i < this.U.length; i++) {
        const v = this.U[i]; if (!v || v.gone) continue;
        const A = v.atlas || (v.atlas = this.tex.unit[v.role]); if (!A) { v.sp.visible = false; if (this.hdLoads && !this.hdLoads[v.role]) this.loadHd(v.role); continue; }
        const u = b.U[i], w = this.toWorld(lerp(v.px, v.x, a), lerp(v.py, v.y, a)), wx = w.x + v.ox, wy = w.y + v.oy, h = A.h;
        if (v.lastX == null) { v.lastX = wx; v.lastY = wy; }
        const mx = wx - v.lastX, my = wy - v.lastY, step = Math.hypot(mx, my), moving = step > 0.02 && v.dying < 0;
        v.lastX = wx; v.lastY = wy; v.wx = wx; v.wy = wy;
        if (moving) { v.dist += step; v.still = 0; v.row = Math.abs(mx) >= Math.abs(my) ? (mx >= 0 ? 'right' : 'left') : (my >= 0 ? 'front' : 'back'); v.dir = mx >= 0 ? 1 : -1; } else v.still += dt;
        let tex, rot = 0, ox = 0, oy = 0, sc = A.d3 ? A.scale : A.scale * UNIT_K, flip = false, alpha = 1;
        const at = vt - v.atk, stride = h * 0.95;
        if (A.d3) {                                           // a modelled unit: its heading from where it goes or strikes
          const m = A.d3;
          if (moving) v.yaw = Math.atan2(mx, my / RATIO);
          let yaw = v.yaw || 0, col = m.idle;
          if (v.dying >= 0) {
            const p = (vt - v.dying) / FALL_MS; if (p >= 1) { this.freeUnit(v); continue; }
            if (m.fall) col = m.fall[0] + Math.min(m.fall[1] - 1, Math.floor(p * 1.5 * m.fall[1]));
            alpha = p < 0.72 ? 1 : 1 - (p - 0.72) / 0.28;
          } else if (m.attack && at >= 0 && at < ATK_MS) {
            if (v.lx || v.ly) { yaw = Math.atan2(v.lx, v.ly / RATIO); v.yaw = yaw; }
            col = m.attack[0] + Math.min(m.attack[1] - 1, Math.floor(at / ATK_MS * m.attack[1]));
          } else if (moving || v.still < 140) col = m.walk[0] + Math.floor(v.dist / Math.max(8, m.stride * PX_M) * m.walk[1]) % m.walk[1];
          const d16 = ((Math.round(yaw / (Math.PI / 8)) % 16) + 16) % 16;
          flip = d16 > 8; tex = A.rows[flip ? 16 - d16 : d16][col];
        }
        else if (A.attack && at >= 0 && at < 440) tex = (v.dir >= 0 ? A.frames.attackRight : A.frames.attackLeft)[Math.min(3, Math.floor(at / 110))];
        else if (moving || v.still < 140 || (u && u.tgt >= 0)) { const f = A.frames[v.row] || A.frames.front; tex = f[moving || v.still < 140 ? Math.floor(v.dist / stride * 8) % f.length : 0]; }
        else { const f = A.frames.idle || A.frames.front; tex = f[Math.floor(vt / 250 + i) % f.length]; }
        if (moving && !A.d3) { oy -= Math.abs(Math.sin(v.dist / stride * TAU)) * h * 0.04; rot = v.dir * 0.055; }
        if (moving && this.look !== 'space' && v.dist - (v.stepD || 0) > 11 && this.q >= 0.45) { v.stepD = v.dist; this.scar('shade', wx + rand(-2.5, 2.5), wy + rand(-1.5, 1.5), 0.3 + rand(0, 0.12), 0.2, 0x3A2812, 0.075, 0, 0, 't'); }   // the ground is trodden where the army walks
        if (A.d3) { /* the sheet itself walks, strikes and falls */ }
        else if (!A.attack && at >= 0 && at < 260) { const p = at / 260, s = Math.sin(p * Math.PI); if (u && u.rng >= 1500) rot = -v.dir * 0.2 * (p < 0.5 ? s : -s * 0.5); else { ox += v.lx * s * h * 0.26; oy += v.ly * s * h * 0.26; rot = v.dir * 0.16 * s; } }
        else if (A.attack && at >= 110 && at < 330 && u && u.rng < 1500) { const s = Math.sin((at - 110) / 220 * Math.PI); ox += v.lx * s * h * 0.16; oy += v.ly * s * h * 0.16; }
        const born = vt - v.born; if (born < 200) { const p = born / 200; oy -= (1 - p) * (1 - p) * 22; sc *= 0.6 + 0.4 * ease(p) + Math.sin(p * Math.PI) * 0.12; }
        const hurt = vt - v.hurt, healed = vt - (v.healed == null ? -1e9 : v.healed); v.sp.tint = hurt >= 0 && hurt < 110 ? 0xFF8A80 : healed >= 0 && healed < 180 ? 0xB4FFBC : (A.tint && A.tint !== 0xFFFFFF ? A.tint : this.gradeInt);
        if (v.dying >= 0 && !A.d3) {                          // no blood: the figure tips over and is gone in a puff
          const p = (vt - v.dying) / 420; if (p >= 1) { this.freeUnit(v); continue; }
          rot = v.dir * 1.45 * ease(p); alpha = 1 - p * p; oy += p * 3;
        }
        // a flat picture breathes when it stands, gives at the knee with each step and leans into its blow (BATTLES.md 24)
        let kx = 1, ky = 1;
        if (!A.d3 && v.dying < 0) {
          if (at >= 0 && at < 440) { const p = at / 440; ky = p < 0.3 ? 1 - 0.07 * p / 0.3 : 1 - 0.07 + 0.12 * Math.sin((p - 0.3) / 0.7 * Math.PI) + 0.07 * (p - 0.3) / 0.7; kx = 2 - ky; }
          else if (moving) { const c = 1 - Math.abs(Math.sin(v.dist / stride * TAU)); kx = 1 + 0.035 * c; ky = 1 - 0.055 * c; }
          else { const br = Math.sin(vt / 430 + i * 1.7); ky = 1 + 0.022 * br; kx = 1 - 0.011 * br; }
        }
        const sp = v.sp; sp.visible = true; sp.texture = tex; sp.anchor.set(0.5, A.ay); sp.scale.set((flip ? -sc : sc) * kx, sc * ky); sp.rotation = rot; sp.alpha = alpha; sp.position.set(wx + ox, wy + oy); sp.zIndex = Math.round(wy * 10) + 2;
        const k = h / 38;
        // and it is lit: a rim of the sun's light on its upper left edge, warmed by its side's colour, and a white flash when it is hit
        const st = A.sil && A.sil.get(tex);
        if (st) {
          if (!v.rim) { v.rim = new PIXI.Sprite(); this.L.sorted.addChild(v.rim); }
          const r = v.rim; r.visible = true; r.texture = st; r.anchor.set(0.5, A.ay); r.scale.set(sp.scale.x * 1.015, sp.scale.y * 1.015); r.rotation = rot; r.alpha = alpha * 0.92; r.tint = v.team === 0 ? this.rimMine : this.rimTheirs; r.position.set(sp.x - 1.05 * k, sp.y - 0.95 * k); r.zIndex = sp.zIndex - 1;
          const fl = hurt >= 0 && hurt < 160 ? 1 - hurt / 160 : 0;
          if (fl > 0) { if (!v.fl) { v.fl = new PIXI.Sprite(); this.L.sorted.addChild(v.fl); } const f = v.fl; f.visible = true; f.texture = st; f.anchor.set(0.5, A.ay); f.scale.set(sp.scale.x, sp.scale.y); f.rotation = rot; f.alpha = alpha * 0.8 * fl; f.tint = 0xFFFFFF; f.position.set(sp.x, sp.y); f.zIndex = sp.zIndex + 1; }
          else if (v.fl) v.fl.visible = false;
          if (fl > 0) sp.tint = this.gradeInt;
        } v.shade.position.set(wx + 2.5 * k, wy + 1.9 * k); v.shade.scale.set(0.55 * k, 0.5 * k); v.shade.alpha = (A.hd ? 0.14 : SHADE_A) * alpha;   // the sharper set has its own sun shadow
        const boosted = u && (u.rally > b.t || u.ward > b.t || u.charge > b.t), pulse = boosted ? 1 + 0.12 * Math.sin(vt / 90) : 1;
        v.ring.position.set(wx, wy); v.ring.scale.set(0.42 * k * pulse * (boosted ? 1.35 : 1)); v.ring.alpha = (boosted ? 1 : 0.85) * alpha;
        if (v.team === 0) v.ring.tint = u && u.ward > b.t ? 0x5CC8FF : u && (u.rally > b.t || u.charge > b.t) ? 0xFFC83D : this.mineInt;
        if (u && v.team === 0 && u.alive && u.tgt >= 0 && this.S[u.tgt]) this.S[u.tgt].aimed = vt;
        if (v.aura) { const p = 0.5 + 0.5 * Math.sin(vt / 320 + i); v.aura.position.set(wx, v.hero ? wy : wy - h * 0.5); v.aura.scale.set(v.hero ? 0.62 + p * 0.06 : 0.75 + p * 0.2); v.aura.alpha = (v.hero ? 0.75 : 0.3 + p * 0.2) * alpha; }
        if (u && u.charge > b.t && moving && this.budget()) this.part('spark', wx + rand(-3, 3), wy, h * 0.4, -mx * 8, -my * 8, rand(10, 40), 320, { tint: 0xFFB13D, add: true, s0: 0.9, s1: 0.2 });
        if (v.bar) this.placeBar(v, wx, wy - h - 6, v.hero ? 30 : 18, v.hp / v.max, v.team === 0 ? 0x57E36B : 0xFF6B4A, alpha);
      }
    }

    // ------------------------------------------------------------ health bars (only on what has been hurt)
    showBar(v) { if (v.bar) return; const b = this.barPool.pop() || { bg: new PIXI.Sprite(this.tex.fx.pillbg), fg: new PIXI.Sprite(this.tex.fx.pill) }; b.bg.tint = 0xFFFFFF; b.bg.anchor.set(0, 0.5); b.fg.anchor.set(0, 0.5); this.L.bars.addChild(b.bg, b.fg); v.bar = b; }
    freeBar(v) { const b = v.bar; if (!b) return; v.bar = null; b.bg.removeFromParent(); b.fg.removeFromParent(); if (this.barPool.length < 80) this.barPool.push(b); else { b.bg.destroy(); b.fg.destroy(); } }
    placeBar(v, x, y, w, f, colour, alpha) {
      const b = v.bar, z = clamp(1 / this.cam.z, 0.6, 1.3), W = w * 1.25 * z, H = 4.2 * z; f = clamp(f, 0, 1);
      b.bg.position.set(x - W / 2 - 1.6 * z, y); b.bg.scale.set((W + 3.2 * z) / 32, (H + 3.2 * z) / 16); b.bg.alpha = 0.95 * alpha;
      b.fg.position.set(x - W / 2, y); b.fg.scale.set(Math.max(0.01, W * f) / 32 * 1.0667, H / 12 * 1.2); b.fg.tint = colour; b.fg.alpha = alpha;
    }

    // ------------------------------------------------------------ particles and things in flight
    budget() { return this.parts.length < 340 * this.q; }
    part(name, x, y, z, vx, vy, vz, life, o) {
      o = o || {};
      const sp = this.pool.pop() || new PIXI.Sprite(); sp.texture = this.tex.fx[name]; sp.anchor.set(0.5); sp.tint = o.tint == null ? 0xFFFFFF : o.tint; sp.blendMode = o.add ? 'add' : 'normal'; sp.rotation = o.rot || 0; sp.visible = true;
      (o.ground ? this.L.decal : this.L.over).addChild(sp);
      const p = { sp, x, y, z, vx, vy, vz, g: o.g || 0, t0: this.vt + (o.delay || 0), life, s0: o.s0 == null ? 1 : o.s0, s1: o.s1 == null ? 1 : o.s1, a0: o.a0 == null ? 1 : o.a0, a1: o.a1 == null ? 0 : o.a1, vr: o.vr || 0, flat: o.flat || 0, drag: o.drag || 0 };
      sp.alpha = 0; this.parts.push(p);
      return p;
    }
    dust(x, y, n, size, tint, up) {
      n = Math.max(1, Math.round(n * this.q));
      for (let i = 0; i < n && this.budget(); i++) { const a = rand(0, TAU), v = rand(8, 38) * size; this.part('puff', x + Math.cos(a) * 4 * size, y + Math.sin(a) * 3 * size, rand(0, 6) * size, Math.cos(a) * v, Math.sin(a) * v * RATIO, rand(6, 26) * (up || 1), rand(480, 900), { tint: tint || 0xE8D9B4, s0: 0.12 * size, s1: 0.4 * size, a0: 0.6, drag: 2.4, delay: rand(0, 90) }); }
    }
    chips(x, y, z, n, tints, power) {
      n = Math.max(1, Math.round(n * this.q));
      for (let i = 0; i < n && this.budget(); i++) { const a = rand(0, TAU), v = rand(20, 70) * (power || 1); this.part('chunk', x, y, z + rand(0, 8), Math.cos(a) * v, Math.sin(a) * v * RATIO, rand(60, 150) * (power || 1), rand(520, 880), { tint: tints[i % tints.length], g: 420, s0: rand(0.5, 1.1), s1: 0.5, a0: 1, a1: 0.2, vr: rand(-9, 9), rot: rand(0, TAU) }); }
    }
    ring(x, y, r, tint, dur, o) { o = o || {}; const k = r / 56; return this.part('ring', x, y, 0, 0, 0, 0, dur, { tint, ground: !o.over, add: !!o.add, s0: k * (o.from == null ? 0.15 : o.from), s1: k, a0: o.a0 == null ? 0.95 : o.a0, flat: RATIO, delay: o.delay || 0 }); }
    glow(x, y, z, size, tint, dur, a) { size = this.lightCap(size * 32) / 32; return this.part('glow', x, y, z, 0, 0, 0, dur, { tint, add: true, s0: size * 0.6, s1: size, a0: Math.min(0.72, a == null ? 0.9 : a) }); }
    // Light is capped on the screen (release 1210): no glow or burst is ever wider than about a quarter of the phone's
    // short side, however close the camera is, so a hit never whites out the field. R and the result are world px.
    lightCap(R) { const cap = Math.min(this.vw || 390, this.vh || 844) * (this.phone ? 0.12 : 0.1) / Math.max(0.05, this.cam.z); return Math.max(2, Math.min(R, cap)); }
    // How many bursts lit this spot in the last fifth of a second: light on top of light is what turned into white blots
    lit(x, y, r) {
      const L = this.lights || (this.lights = []), vt = this.vt; let n = 0;
      for (let i = L.length - 1; i >= 0; i--) { const q = L[i]; if (vt - q.t > 200 || vt < q.t) { L[i] = L[L.length - 1]; L.pop(); continue; } if (Math.hypot(q.x - x, q.y - y) < (r + q.r) * 0.8) n++; }
      if (L.length < 40) L.push({ x, y, r, t: vt });
      return n;
    }
    // One explosion, the same everywhere (release 1210): a tight hot core and a short orange body, tongues of flame, sparks,
    // debris, a quick shock ring and dark smoke, all gone within a second; sized to what was hit (R, world px) and capped on
    // screen. A second or third burst on the same spot adds flame and smoke but no more light. Port Solace: ice blue light.
    explode(x, y, z, R, o) {
      o = o || {}; R = this.lightCap(R);
      const space = this.look === 'space', q = this.q, k = R / 32, crowd = this.lit(x, y, R);
      if (crowd < 2) {
        this.part('glow', x, y, z, 0, 0, 0, 130, { tint: space ? 0x8CEBFF : 0xFFE7B0, add: true, s0: k * 0.3, s1: k * 0.45, a0: crowd ? 0.35 : space ? 0.55 : 0.68 });
        this.part('glow', x, y, z, 0, 0, 0, 240, { tint: space ? 0x2FB8FF : 0xFF6A14, add: true, s0: k * 0.45, s1: k * 0.85, a0: crowd ? 0.22 : 0.42 });
      }
      const nf = crowd < 3 ? Math.max(2, Math.round((o.flames || 5) * q)) : 1;
      for (let i = 0; i < nf && this.budget(); i++) { const a = rand(0, TAU), d = rand(0.1, 0.45) * R; this.part('flame', x + Math.cos(a) * d, y + Math.sin(a) * d * RATIO, z + rand(0, 0.3) * R, Math.cos(a) * R * 0.9, Math.sin(a) * R * 0.45 * RATIO, rand(0.9, 1.7) * R, rand(200, 320), { tint: space ? [0x2FB8FF, 0x8CF2FF, 0xFF9A3D][i % 3] : [0xFF4A10, 0xFF7E1A, 0xFFB43A][i % 3], add: true, s0: k * rand(0.32, 0.46), s1: k * 0.1, a0: 0.8, a1: 0, drag: 3 }); }
      const ns = Math.round((o.sparks == null ? 6 : o.sparks) * q);
      for (let i = 0; i < ns && this.budget(); i++) { const a = rand(0, TAU), v = rand(1.6, 3.2) * R; this.part('spark', x, y, z, Math.cos(a) * v, Math.sin(a) * v * RATIO, rand(0.8, 2.2) * R, rand(260, 380), { tint: space ? 0xBFF6FF : 0xFFC860, add: true, s0: 0.8, s1: 0.15, g: 300, drag: 1.4 }); }
      if (o.chunks !== 0) this.chips(x, y, z, o.chunks || 4, space ? [0x5E6A7A, 0x3C4654, 0xFF8A3D] : [0x5A4636, 0x8A6A48, 0x3A2E24], clamp(R / 28, 0.6, 1.4));
      if (o.ring !== false) this.ring(x, y, R * 1.2, space ? 0x8CF2FF : 0xFFD6A0, 240, { from: 0.25, a0: 0.5, add: true });
      const nm = Math.max(1, Math.round((o.smoke == null ? 3 : o.smoke) * q));
      for (let i = 0; i < nm && this.budget(); i++) this.part('puff', x + rand(-0.3, 0.3) * R, y + rand(-0.2, 0.2) * R * RATIO, z + rand(0, 0.2) * R, rand(-6, 6), rand(-3, 3), rand(14, 26), rand(620, 900), { tint: space ? 0x2A3038 : [0x3A3430, 0x4A423A, 0x2E2A26][i % 3], s0: k * 0.22, s1: k * 0.7, a0: 0.42, drag: 1.2, delay: 60 + i * 50 });
    }
    // The ground remembers the fight (BATTLES.md 24): trodden earth where the army walked, burnt patches where shot
    // landed and pieces fell, stones thrown about, arrows left standing. Still pictures on the ground, a few hundred at
    // most (the oldest goes first), all from the one effects sheet: one batch, nothing to compute a frame.
    scar(name, x, y, sx, sy, tint, alpha, rot, grow, kind) {
      if (!this.L || !this.L.scar || this.mode === 'edit') return null;
      const P = this.scars || (this.scars = { t: [], b: [] }), S = kind === 't' ? P.t : P.b;   // trodden ground and the rest are kept apart: feet never wipe out a burn
      const max = (this.q < 0.5 ? 70 : this.phone ? 120 : 180) * (kind === 't' ? 1.2 : 1);
      let sp; if (S.length >= max) { sp = S.shift(); } else { sp = new PIXI.Sprite(); this.L.scar.addChild(sp); }
      sp.texture = this.tex.fx[name]; sp.anchor.set(0.5); sp.position.set(x, y); sp.scale.set(sx, sy); sp.tint = tint; sp.rotation = rot || 0; sp.alpha = alpha; sp.visible = true;
      if (grow) { sp.alpha = 0; this.scarIn = this.scarIn || []; this.scarIn.push({ sp, a: alpha, t0: this.vt, dur: grow }); }
      S.push(sp); return sp;
    }
    growScars() { const G = this.scarIn; if (!G || !G.length) return; for (let i = G.length - 1; i >= 0; i--) { const g = G[i], p = clamp((this.vt - g.t0) / g.dur, 0, 1); g.sp.alpha = g.a * p; if (p >= 1) { G[i] = G[G.length - 1]; G.pop(); } } }
    burn(x, y, r, a) { const space = this.look === 'space'; this.scar('scorch', x, y, r / 32, r / 32, space ? 0x0A0E14 : 0x1C1208, (a || 0.55) * (space ? 0.8 : 1), this.crand() * TAU * 0.1, 260); }
    strew(x, y, r, n, tints) { n = Math.max(1, Math.round(n * this.q)); for (let i = 0; i < n; i++) { const a = this.crand() * TAU, d = Math.sqrt(this.crand()) * r; this.scar('chunk', x + Math.cos(a) * d, y + Math.sin(a) * d * RATIO, 0.45 + this.crand() * 0.55, 0.4 + this.crand() * 0.45, tints[i % tints.length], 0.95, this.crand() * TAU); } }
    drawParts(dt) {
      const vt = this.vt, P = this.parts, s = dt / 1000;
      for (let i = P.length - 1; i >= 0; i--) {
        const p = P[i], age = vt - p.t0;
        if (age < 0) continue;
        const t = age / p.life;
        if (t >= 1) { p.sp.visible = false; p.sp.removeFromParent(); if (this.pool.length < 260) this.pool.push(p.sp); else p.sp.destroy(); P[i] = P[P.length - 1]; P.pop(); continue; }
        if (p.drag) { const d = Math.max(0, 1 - p.drag * s); p.vx *= d; p.vy *= d; }
        p.x += p.vx * s; p.y += p.vy * s; p.vz -= p.g * s; p.z += p.vz * s; if (p.z < 0 && p.g) { p.z = 0; p.vz = -p.vz * 0.3; p.vx *= 0.5; p.vy *= 0.5; }
        const sc = lerp(p.s0, p.s1, ease(t)), sp = p.sp;
        sp.position.set(p.x, p.y - p.z); sp.scale.set(sc, p.flat ? sc * p.flat : sc); sp.alpha = lerp(p.a0, p.a1, t * t); if (p.vr) sp.rotation += p.vr * s;
      }
    }
    // something thrown from a to b (world px, z up), landing `dur` ms of battle time from now
    shoot(name, a, b, dur, arc, o) {
      o = o || {};
      const sp = this.pool.pop() || new PIXI.Sprite(); sp.texture = this.tex.fx[name]; sp.anchor.set(0.5); sp.tint = o.tint == null ? 0xFFFFFF : o.tint; sp.blendMode = o.add ? 'add' : 'normal'; sp.alpha = 1; sp.rotation = 0; sp.visible = true; sp.scale.set(o.scale || 1);
      this.L.over.addChild(sp);
      let sh = null; if (o.shadow) { sh = this.pool.pop() || new PIXI.Sprite(); sh.texture = this.tex.fx.shade; sh.anchor.set(0.5); sh.tint = 0xFFFFFF; sh.blendMode = 'normal'; sh.rotation = 0; sh.visible = true; sh.alpha = 0.45; sh.scale.set(0.22); this.L.decal.addChild(sh); }
      // a streak of light behind every arrow and bolt (BATTLES.md 24): it reads as speed, and shows where it came from
      let st = null; if (o.streak != null && this.q >= 0.45) { st = this.pool.pop() || new PIXI.Sprite(); st.texture = this.tex.fx.streak; st.anchor.set(1, 0.5); st.tint = o.streak; st.blendMode = o.add ? 'add' : 'normal'; st.rotation = 0; st.visible = false; st.alpha = o.add ? 0.85 : 0.6; st.scale.set(0.1); this.L.over.addChildAt(st, 0); }
      this.shots.push({ sp, sh, st, a, b, t0: this.vt, dur, arc, spin: o.spin || 0, land: o.land || null, trail: o.trail || 0, lx: null, ly: 0, sw: o.sw || 1 });
    }
    drawShots() {
      const vt = this.vt, S = this.shots;
      for (let i = S.length - 1; i >= 0; i--) {
        const s = S[i], t = (vt - s.t0) / s.dur;
        if (t >= 1) {
          for (const k of ['sp', 'sh', 'st']) if (s[k]) { s[k].visible = false; s[k].removeFromParent(); if (this.pool.length < 260) this.pool.push(s[k]); else s[k].destroy(); }
          S[i] = S[S.length - 1]; S.pop(); if (s.land) s.land(); continue;
        }
        const x = lerp(s.a.x, s.b.x, t), y = lerp(s.a.y, s.b.y, t), z = lerp(s.a.z, s.b.z, t) + 4 * s.arc * t * (1 - t);
        const vz = (s.b.z - s.a.z) + 4 * s.arc * (1 - 2 * t);
        s.sp.position.set(x, y - z);
        if (s.st) { const sx = x, sy = y - z; if (s.lx != null) { const dx = sx - s.lx, dy = sy - s.ly, d = Math.hypot(dx, dy); if (d > 0.3) { s.st.visible = true; s.st.position.set(sx, sy); s.st.rotation = Math.atan2(dy, dx); s.st.scale.set(clamp(d * 2.6, 8, 34) / 64, 0.55 * s.sw); } } s.lx = sx; s.ly = sy; }
        if (s.spin) s.sp.rotation += s.spin; else s.sp.rotation = Math.atan2((s.b.y - s.a.y) - vz, s.b.x - s.a.x);
        if (s.sh) { s.sh.position.set(x, y); s.sh.scale.set(0.2 + 0.1 * (1 - z / (s.arc + 1))); }
        if (s.trail && this.budget() && Math.random() < 0.6) this.part('puff', x, y, z, 0, 0, 0, 260, { tint: s.trail, s0: 0.1, s1: 0.03, a0: 0.5 });
      }
    }
    after(ms, fn) { if (ms <= 0) fn(); else this.timers.push({ at: this.vt + ms, fn }); }
    runTimers() { const T = this.timers, vt = this.vt; for (let i = 0; i < T.length; i++) if (T[i].at <= vt) { const f = T[i].fn; T[i] = T[T.length - 1]; T.pop(); i--; f(); } }
    shake(a) { if (this.mode === 'demo') a = Math.min(a, 1.5); if (!this.reduced) this.shakeAmp = Math.max(this.shakeAmp, a); }

    // ------------------------------------------------------------ the tick's events, turned into what is seen
    // The core's shots land at once; here an arrow takes a tick or two to arrive, and what it does (the bar, the
    // flash, the fall) is shown when it lands. Nothing here changes the battle.
    play(ev) {
      const b = this.battle, vt = this.vt, shotAt = new Map(), sAt = new Map(), uAt = new Map();
      let lastFall = 0;
      for (const e of ev) {
        switch (e.e) {
          case 'spawn': {
            const u = b.U[e.u], p = this.toWorld(e.x, e.y); if (!this.U[e.u]) this.unitView(u);
            if (e.team === 0) { this.dust(p.x, p.y, 3, 0.6); } else { this.dust(p.x, p.y, 4, 0.7, 0xD9D2C0); const g = this.S[e.s]; if (g) { g.fire = vt; } if (!this._guardCue || vt - this._guardCue > 500) { this._guardCue = vt; cue('horn'); } }
            break;
          }
          case 'move': { const v = this.U[e.u]; if (v && e.tx !== e.x) v.dir = (e.tx - e.x) - (e.ty - e.y) >= 0 ? 1 : -1; break; }
          case 'shot': {
            const from = this.toWorld(e.x, e.y), to = this.toWorld(e.tx, e.ty), d = Math.hypot(to.x - from.x, to.y - from.y) / (2 * HW);   // roughly cells
            let dur, key;
            if (e.k === 'u') {
              key = 'u' + e.id; const v = this.U[e.id], u = b.U[e.id], h = v && v.atlas ? v.atlas.h : 30;
              if (v) { const dx = to.x - from.x, dy = to.y - from.y, dd = Math.hypot(dx, dy) || 1; v.lx = dx / dd; v.ly = dy / dd; v.atk = vt; v.dir = to.x >= from.x ? 1 : -1; v.row = Math.abs(to.x - from.x) >= Math.abs(to.y - from.y) ? (to.x >= from.x ? 'right' : 'left') : (to.y >= from.y ? 'front' : 'back'); from.x += v.ox; from.y += v.oy; }
              if (e.splash) { dur = clamp(d * 55, 260, 420); cue('sling'); this.shoot('stone', { x: from.x, y: from.y, z: h * 0.9 }, { x: to.x, y: to.y, z: 6 }, dur, 34 + d * 7, { shadow: true, spin: 0.25, scale: 1.05, trail: 0xD9CBB0, land: () => this.blast(to.x, to.y, e.splash, false) }); }
              else if (this.world.projectile === 'bullet' || this.world.projectile === 'laser') { dur = clamp(d * 16, 50, 110); const laser = this.world.projectile === 'laser', col = laser ? 0x5CE8FF : 0xFFE7A0; cue('bolt'); this.glow(from.x, from.y, h * 0.65, 0.55, laser ? 0x8CF2FF : 0xFFD27A, 120, 1); this.shoot('bolt', { x: from.x, y: from.y, z: h * 0.65 }, { x: to.x + rand(-3, 3), y: to.y, z: rand(10, 20) }, dur, 2, { scale: 1.3, tint: col, add: true, trail: col, streak: col, sw: 1.3 }); }
              else { dur = clamp(d * 34, 90, 200); cue('arrow'); const hero = u && u.role === 'hero2', tx = to.x + rand(-4, 4), ty = to.y;
                // now and then an arrow is left standing in the ground short of what it struck
                const stick = this.q >= 0.6 && Math.random() < 0.22 ? () => { const k = rand(0.55, 0.85), ax = lerp(from.x, tx, k) + rand(-5, 5), ay = lerp(from.y, ty, k) + rand(-4, 4); this.scar('arrow', ax, ay - 2, 0.6, 0.6, 0xE8DCC8, 0.95, Math.atan2(ty - from.y, tx - from.x) + 0.9 * (tx >= from.x ? 1 : -1)); } : null;
                this.shoot('arrow', { x: from.x, y: from.y, z: h * 0.7 }, { x: tx, y: ty, z: rand(8, 22) }, dur, 6 + d * 4, { scale: hero ? 1.5 : 1.25, tint: hero ? 0xFFE9A0 : 0xFFFFFF, trail: hero ? 0xFFE9A0 : 0, streak: hero ? 0xFFE9A0 : 0xFFF6E0, land: stick }); }
            } else {
              key = 's' + e.id; const v = this.S[e.id]; if (v) { v.fire = vt; this.glow(v.x, v.y, v.top * 0.9, 0.55, 0xFFE2A0, 160, 0.9); }
              const z0 = v ? v.top * 0.9 : 30;
              if (e.splash) { dur = clamp(d * 50, 280, 440); cue('sling'); this.shoot('stone', { x: from.x, y: from.y, z: z0 }, { x: to.x, y: to.y, z: 2 }, dur, 40 + d * 8, { shadow: true, spin: 0.3, scale: 1.25, trail: 0xD9CBB0, land: () => this.blast(to.x, to.y, e.splash, true) }); }
              else { dur = clamp(d * 30, 80, 180); cue('bolt'); const laser = this.world.projectile === 'laser', bullet = this.world.projectile === 'bullet'; this.shoot('bolt', { x: from.x, y: from.y, z: z0 }, { x: to.x, y: to.y, z: 12 }, laser || bullet ? dur * 0.6 : dur, laser || bullet ? 2 : 3 + d * 2, { scale: 1.4, tint: laser ? 0x5CE8FF : bullet ? 0xFFE7A0 : 0xFFFFFF, add: laser || bullet, trail: laser ? 0x5CE8FF : 0xFFF2C4, streak: laser ? 0x5CE8FF : bullet ? 0xFFE7A0 : 0xFFF2C4, sw: 1.5 }); }
            }
            shotAt.set(key, dur);
            break;
          }
          case 'hit': {
            const key = e.by >= 0 ? 'u' + e.by : e.by <= -1000 ? 's' + (-1000 - e.by) : null, fly = key && shotAt.has(key) ? shotAt.get(key) : -1;
            const striker = e.by >= 0 ? this.U[e.by] : e.by > -1000 ? this.U[-1 - e.by] : null, melee = fly < 0 && striker && b.U[striker.i].rng < 1500;
            const wait = fly >= 0 ? fly : melee ? 70 : 0;
            if (e.k === 's') {
              const v = this.S[e.id]; if (!v) break;
              if (melee) this.lunge(striker, v.x, v.y);
              sAt.set(e.id, Math.max(sAt.get(e.id) || 0, wait));
              this.after(wait, () => this.hitStructure(v, e.hp, e.dmg, striker));
            } else {
              const v = this.U[e.id]; if (!v) break;
              if (melee) this.lunge(striker, v.wx, v.wy);
              uAt.set(e.id, Math.max(uAt.get(e.id) || 0, wait));
              this.after(wait, () => this.hitUnit(v, e.hp));
            }
            break;
          }
          case 'heal': {
            const v = this.U[e.u], h = this.U[e.by]; if (!v) break;
            v.hp = e.hp; if (v.hp >= v.max && v.bar) this.freeBar(v);
            v.healed = vt;
            if (this.budget()) for (let i = 0; i < 3; i++) this.part('plus', v.wx + rand(-9, 9), v.wy, rand(10, 26), 0, 0, rand(26, 44), 700, { tint: 0x8CFF98, add: i === 0, s0: 0.75, s1: 1.15, a0: 1, delay: i * 70 });
            // the healer's hand is seen: a green light leaves the healer for the one healed, and a ring opens where it lands
            if (h && !h.gone && (!h.beam || vt - h.beam > 300)) {
              h.beam = vt; h.atk = vt; const hh = h.atlas ? h.atlas.h : 34, tx = v.wx, ty = v.wy;
              this.glow(h.wx, h.wy, hh * 0.9, 1.1, 0x7CFF8A, 460, 0.85); this.ring(h.wx, h.wy, 16, 0x7CFF8A, 420, { a0: 0.8, add: true });
              if (h !== v) this.shoot('glow', { x: h.wx, y: h.wy, z: hh * 0.95 }, { x: tx, y: ty, z: 16 }, 240, 14, { tint: 0x7CFF8A, scale: 0.34, spin: 0.01, trail: 0x7CFF8A, add: true, land: () => { this.ring(tx, ty, 1.2 * 2 * HW * 0.72, 0x7CFF8A, 560, { a0: 0.85, add: true }); this.glow(tx, ty, 14, 1.0, 0x9CFFA8, 300, 0.8); } });
              else this.ring(tx, ty, 1.2 * 2 * HW * 0.72, 0x7CFF8A, 560, { a0: 0.85, add: true });
              cue('heal');
            }
            break;
          }
          case 'die': { const v = this.U[e.u]; if (v) this.after(uAt.get(e.u) || 0, () => this.killUnit(v)); break; }
          case 'destroy': { const v = this.S[e.s], w = sAt.get(e.s) || 0; lastFall = Math.max(lastFall, w); if (v) this.after(w, () => this.collapse(v)); break; }
          case 'trap': { const v = this.S[e.s], p = this.toWorld(e.x, e.y); this.springTrap(v, p, e.radius); break; }
          case 'ability': this.ability(e); break;
          case 'star': this.after(lastFall + 220, () => this.star(e.stars)); break;
        }
      }
    }
    lunge(v, x, y) { if (!v || v.gone) return; const dx = x - v.wx, dy = y - v.wy, d = Math.hypot(dx, dy) || 1; v.lx = dx / d; v.ly = dy / d; v.atk = this.vt; v.dir = dx >= 0 ? 1 : -1; v.row = Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 'right' : 'left') : (dy >= 0 ? 'front' : 'back'); }
    hitStructure(v, hp, dmg, striker) {
      if (dmg > 0 && this.q >= 0.5) { v.dAcc = (v.dAcc || 0) + dmg; if (this.vt - (v.dAt || -1e9) > 620) { this.number(v.x, v.y - v.top * 0.6, Math.round(v.dAcc)); v.dAcc = 0; v.dAt = this.vt; } }
      if (!v.alive) return;
      const vt = this.vt, heavy = dmg > v.max * 0.08;
      v.hp = Math.min(v.hp, hp); v.shake = vt; v.flash = vt; v.barAt = vt; v.heavy = heavy;
      if (v.kind !== 4) this.showBar(v);
      let px = v.x, py = v.y + 4; if (striker && !striker.gone) { const dx = striker.wx - v.x, dy = striker.wy - v.y, d = Math.hypot(dx, dy) || 1; px = v.x + dx / d * 14; py = v.y + dy / d * 10; }
      const space = this.look === 'space';
      // one spark a piece every 90 ms at most, warm and small (release 1210: a dozen pale sparks a second stacked into a white column)
      if (this.budget()) { if (vt - (v.sparkAt || -1e9) > 90) { v.sparkAt = vt; this.part('spark', px, py, v.top * rand(0.25, 0.6), rand(-24, 24), rand(-10, 10), rand(20, 60), 200, { tint: space ? 0x9CEEFF : 0xFFC468, add: true, s0: 0.95, s1: 0.2, a0: 0.85 }); } if (heavy || Math.random() < 0.35) this.chips(px, py, v.top * 0.4, heavy ? 4 : 1, space ? [0xB9C4D0, 0x6F7C8C, 0x8FE6FF] : [0xD8CDB4, 0xA8926C, 0xC26A44], 0.7); }
      // a station's pieces stand behind energy shields: a hit lights the shield's skin where it lands (BATTLES.md 23)
      if (space && v.kind !== 4 && vt - (v.shieldAt || -1e9) > 260 && this.budget()) {
        v.shieldAt = vt; const r = (v.big ? 1.25 : v.kind === 1 ? 0.62 : 0.9) * HW;
        this.ring(v.x, v.y, r, 0x5CE8FF, 320, { from: 0.82, a0: 0.75, add: true });
        this.glow(px, py, v.top * 0.45, v.big ? 1.1 : 0.75, 0x7FEFFF, 200, 0.7);
      } else if (!space && heavy && this.budget()) this.dust(px, py - 2, 1, 0.45, 0x9C8C70, 1.2);
      if (heavy) { this.dust(px, py, 1, 0.6, 0x8E7E64); cue('thud'); }   // (release 1210: darker and fewer: pale dust stacked into a white column) else cue('hit');
    }
    hitUnit(v, hp) {
      if (v.gone || !v.alive) return;
      v.hp = Math.min(v.hp, hp); v.hurt = this.vt; this.showBar(v);
      if (this.budget()) this.part('spark', v.wx + rand(-4, 4), v.wy, (v.atlas ? v.atlas.h : 30) * rand(0.4, 0.8), rand(-30, 30), 0, rand(20, 50), 200, { tint: 0xFFFFFF, add: true, s0: 1.1, s1: 0.3 });
      cue('hit');
    }
    killUnit(v) {
      if (v.gone || v.dying >= 0) return;
      v.alive = false; v.dying = this.vt; v.hp = 0; if (v.bar) this.freeBar(v);
      const tint = toInt(lighten(v.team === 0 ? this.team : this.rival, 0.35));
      this.dust(v.wx, v.wy, 4, 0.55, 0xF4F0E6, 1.6);
      if (this.look !== 'space') this.scar('shade', v.wx, v.wy, 0.5, 0.42, 0x2A1A0C, 0.3, 0, 300);   // where a man fell, the ground is scuffed
      if (this.budget()) for (let i = 0; i < 3; i++) this.part('spark', v.wx + rand(-5, 5), v.wy, rand(6, 18), rand(-8, 8), 0, rand(30, 60), 700, { tint, add: true, s0: 0.9, s1: 0.2, delay: i * 60 });
      if (v.hero) { this.ring(v.wx, v.wy, 60, 0xFFD23F, 600); this.shake(3); }
      cue('die');
    }
    collapse(v) {
      if (!v.alive) return;
      const vt = this.vt, s = this.battle.S[v.i], wall = v.kind === 1, size = v.big ? 1.9 : wall ? 0.6 : 1;
      v.alive = false; v.hp = 0; v.fall = vt; v.downAt = vt; if (v.bar) this.freeBar(v); if (v.crack) { v.crack.destroy(); v.crack = null; }
      this.dust(v.x, v.y, wall ? 4 : 7, size, 0xBCA987, 1.4);   // (release 1210: fewer and darker: pale dust on top of light read as a white blot)
      this.dust(v.x, v.y - v.top * 0.4, wall ? 1 : 3, size * 0.8, 0xA89A80, 2);
      this.chips(v.x, v.y, v.top * 0.5, wall ? 5 : 12, this.look === 'space' ? [0xB9C4D0, 0x6F7C8C, 0x3C4654, 0xFF9A3D] : wall ? [0xD8CDB4, 0xA8926C] : [0x8A7A62, 0xA2563A, 0x6E4E2C, 0xB8A888], size * 0.9 + 0.3);
      // its shield bursts: a thin ring of ice blue that opens and is gone (the light itself is the explosion's, capped)
      if (this.look === 'space' && !wall) this.ring(v.x, v.y, HW * 1.6 * size, 0x5CE8FF, 380, { from: 0.4, a0: 0.75, add: true });
      // the explosion (release 1210): a tight core, flame, sparks, a shock ring and smoke, sized to the piece and capped
      // on screen; a wall only crumbles. It used to be a pale glow plus up to 16 orange glows that summed to white.
      if (!wall) { this.explode(v.x, v.y, v.top * 0.4, HW * (v.big ? 1.5 : 1.05), { flames: v.big ? 10 : 7, sparks: v.big ? 10 : 6, chunks: 0, smoke: 0 });
        for (let i = 0; i < Math.round(5 * this.q); i++) this.part('puff', v.x + rand(-12, 12) * size, v.y, v.top * 0.5, rand(-6, 6), 0, rand(24, 44), rand(1100, 1600), { tint: 0x3A3632, s0: 0.3 * size, s1: 0.95 * size, a0: 0.5, drag: 0.5, delay: 120 + i * 90 }); }
      this.ring(v.x, v.y, HW * 1.3 * size, 0xFFF4D6, 360, { a0: 0.4 });
      // what it leaves on the ground: a burnt patch and its stones thrown about (BATTLES.md 24)
      if (!wall) this.burn(v.x, v.y + 2, HW * (v.big ? 1.7 : 1.15), 0.6);
      this.strew(v.x, v.y, HW * (v.big ? 1.6 : wall ? 0.8 : 1.15), v.big ? 14 : wall ? 4 : 8, this.look === 'space' ? [0xB9C4D0, 0x6F7C8C, 0x3C4654] : wall ? [0xC9BDA2, 0x9C8C6E, 0x7A6A50] : [0xC9BDA2, 0xB2643E, 0x8A6236, 0x6E5A44]);
      this.shake(v.big ? 11 : wall ? 1.2 : 4.5); if (v.big) this.punch = vt;
      cue('crumble', v.big ? 1 : wall ? 0 : 0.4);
      this.rubble(v, false);
      if (wall) for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) { const j = this.wallAt.get((s.r + dr) * 100 + s.c + dc), n = j != null && this.S[j]; if (n && n.alive && !n.real) this.dress(n); }   // the rampart's ends close up
      if (wall) for (const q of this.gates || []) if (!q.gone && (q.a === v.i || q.b === v.i)) { q.gone = true; for (const k of ['far', 'near']) if (q[k]) q[k].visible = false; this.dust(q.x, q.y, 5, 0.6, 0xD8CDB8, 1.4); }   // a gate does not stand without its wall
    }
    rubble(v, now) {
      if (v.rub) return;
      if (v.kind === 1) { const g = this.wallPiece(v, 'ruin'), sp = new PIXI.Sprite(g.tex); sp.anchor.set(g.ax, g.ay); sp.position.set(v.x, v.y); sp.scale.set(g.k); sp.tint = this.gradeInt; sp.zIndex = Math.round(v.y * 10) - 1; sp.alpha = 1; this.L.sorted.addChild(sp); v.rub = sp; v.rubAt = -1e9; return; }   // (BATTLES.md 25) the ruin is there at once: the wall crumbles onto it
      const ex = this.extra && (v.kind === 0 ? this.extra[v.big ? 'rubble_large' : 'rubble_small'] : this.extra['ruin_' + v.id]);
      if (ex) { const sp = new PIXI.Sprite(ex.tex); sp.anchor.set(ex.ax, ex.ay); sp.position.set(v.x, v.y); sp.scale.set(ex.k); sp.alpha = now ? 1 : 0; this.L.decal.addChild(sp); v.rub = sp; v.rubAt = now ? -1e9 : this.vt; return; }
      if (!v.scorch && this.tex.fx.shade) { const sc = new PIXI.Sprite(this.tex.fx.shade); sc.anchor.set(0.5); sc.position.set(v.x, v.y); sc.scale.set(v.big ? 2.3 : 1.7, v.big ? 2.2 : 1.6); sc.tint = 0x140C04; sc.alpha = 0.62; this.L.decal.addChild(sc); v.scorch = sc; }
      const big = v.big || v.kind === 0, key = (v.i % 3) + (big ? 3 : 0), R = this.rubTex || (this.rubTex = {});
      if (!R[key]) { const d = drawRubble(key + 1, big, this.world.style === 'space'); R[key] = { tex: this.own(d.cv), ax: d.ax, ay: d.ay }; }
      const sp = new PIXI.Sprite(R[key].tex); sp.anchor.set(R[key].ax, R[key].ay); sp.position.set(v.x, v.y); sp.scale.set((v.big ? 0.9 : v.kind === 1 ? 0.36 : 0.7)); sp.alpha = now ? 1 : 0;
      this.L.decal.addChild(sp); v.rub = sp; v.rubAt = now ? -1e9 : this.vt;
    }
    trapDecal(v) { const g = this.piece('trap', v.lvl, 0), sp = v.sp; sp.texture = v.art ? v.art.tex : g.tex; const a = v.art || g; sp.anchor.set(a.ax, a.ay); sp.scale.set(a.k); sp.visible = true; sp.alpha = 1; sp.zIndex = Math.round(v.y * 10) - 300; }
    springTrap(v, p, radius) {
      const r = radius / FX * 2 * HW * 0.72;
      if (v) { v.alive = false; this.trapDecal(v); v.shake = this.vt; }
      this.ring(p.x, p.y, r, 0xFFE08A, 380, { a0: 1 }); this.ring(p.x, p.y, r * 0.6, 0xFFFFFF, 300, { delay: 60 });
      this.dust(p.x, p.y, 5, 1, 0xB9A47E, 1.5); this.chips(p.x, p.y, 4, 6, [0xD9C59A, 0x8A6A3C, 0x6E5234], 1.1);
      this.explode(p.x, p.y, 8, Math.max(12, r * 0.45), { flames: 4, chunks: 0, ring: false }); this.shake(3.5); cue('trap');
    }
    blast(x, y, radius, onUnits) {
      const r = radius / FX * 2 * HW * 0.72;
      this.ring(x, y, r, this.look === 'space' ? 0x5CC8E8 : onUnits ? 0xFFD9A0 : 0xFFF4D6, 300, { a0: this.look === 'space' ? 0.4 : 0.55 });
      this.explode(x, y, 6, clamp(r * 0.5, 10, HW * 0.9), { flames: 4, sparks: 5, chunks: 4, ring: false, smoke: 2 });   // (release 1210: was a pale glow and a pale dust cloud)
      this.dust(x, y, 2, 0.8, 0xB9A47E, 1.5);
      this.burn(x, y, Math.max(14, r * 0.7), 0.42); this.strew(x, y, r * 0.6, 3, this.look === 'space' ? [0x6F7C8C, 0x3C4654] : [0x8A8478, 0x6E604C]);
      this.shake(2.2); cue('boom');
    }
    star(n) {
      if (n <= this.shownStars || this.mode === 'demo') return;
      const from = this.shownStars;
      this.shownStars = n; this.banner(`<span class="bv-bigstar">${SVG.star}</span><span class="bv-star-word">${esc(['', 'First', 'Second', 'Third'][n] || '')} ${esc(String(this.word('star', 'star')).toLowerCase())}!</span>`, 'star', 1300); cue('star', n);
      // the big star flies up into its place in the top bar, which lights as it lands (BATTLES.md 23)
      { const ban = this.el.banner, slot = this.el.stars[n - 1];
        if (ban && slot && !this.reduced) { const a = ban.getBoundingClientRect(), s = slot.getBoundingClientRect(); ban.style.setProperty('--fly-x', Math.round(s.left + s.width / 2 - (a.left + a.width / 2)) + 'px'); ban.style.setProperty('--fly-y', Math.round(s.top + s.height / 2 - (a.top + a.height / 2)) + 'px'); }
        for (let i = from; i < n; i++) { const st = this.el.stars[i]; if (!st) continue; if (this.reduced) st.classList.add('on'); else setTimeout(() => { if (!this.dead && st.isConnected) { st.classList.add('on'); st.classList.add('bv-landed'); } }, 900); } }
      if (n >= 3 && !this.reduced) {                         // the third star: a burst of gold over the field
        const x = this.cam.x, y = this.cam.y, m = Math.round(46 * this.q);
        this.glow(x, y, 40, 4, 0xFFD23F, 700, 0.7); for (let i = 0; i < 3; i++) this.ring(x, y, 160 + i * 70, 0xFFE27A, 760 + i * 120, { delay: i * 120, add: true, a0: 0.8, over: true });
        for (let i = 0; i < m; i++) { const ang = rand(0, TAU), sp = rand(120, 320); this.part('star', x, y, 40, Math.cos(ang) * sp, Math.sin(ang) * sp * RATIO, rand(80, 220), rand(900, 1400), { tint: [0xFFD23F, 0xFFFFFF, 0xFFB13D][i % 3], add: true, s0: rand(0.9, 1.5), s1: 0.3, vr: rand(-8, 8), g: 160, drag: 0.9 }); }
        this.shake(6);
      }
    }
    ability(e) {
      const p = this.toWorld(e.x, e.y), v = this.U[e.u], r = (e.radius || 2500) / FX * 2 * HW * 0.72, hero = (this.world.heroes && this.world.heroes[e.hero]) || {};
      const colour = { rally: 0xFFC83D, ward: 0x5CC8FF, charge: 0xFF8A3D, volley: 0xFFE9A0, fire: 0xFF6A2B }[e.ability] || 0xFFD23F;
      cue('ability'); this.shake(e.ability === 'fire' ? 8 : 4); this.punch = this.vt;
      this.banner(esc(hero.abilityName || e.ability), 'ability', 1300);
      this.root.style.setProperty('--bv-flash', '#' + colour.toString(16).padStart(6, '0')); this.root.classList.remove('bv-flash'); void this.root.offsetWidth; this.root.classList.add('bv-flash');
      const x = v ? v.wx : p.x, y = v ? v.wy : p.y;
      this.glow(x, y, 20, 2.4, colour, 520, 0.9);
      for (let i = 0; i < 3; i++) this.ring(x, y, e.ability === 'charge' ? 50 : r, colour, 620 + i * 90, { delay: i * 110, add: true, a0: 0.9 });
      const n = Math.round(22 * this.q); for (let i = 0; i < n; i++) { const a = i / n * TAU; this.part('star', x + Math.cos(a) * 10, y + Math.sin(a) * 8, 14, Math.cos(a) * 90, Math.sin(a) * 90 * RATIO, rand(30, 90), 760, { tint: colour, add: true, s0: 0.7, s1: 0.2, vr: 6, drag: 1.6 }); }
      if (e.ability === 'fire') {
        const u = this.battle.U[e.u], t = u && u.tgt >= 0 ? this.S[u.tgt] : null, fx = t ? t.x : x, fy = t ? t.y : y;
        this.ring(fx, fy, r, 0xFFB03D, 520, { add: true, a0: 0.7 });
        // (release 1210) a rain of small bursts across the ring, each capped, instead of 26 additive puffs that summed to white
        const m = Math.max(3, Math.round(6 * this.q)); for (let i = 0; i < m; i++) { const a = rand(0, TAU), d = rand(0, r * 0.75); this.after(i * 70 + rand(0, 40), () => this.explode(fx + Math.cos(a) * d, fy + Math.sin(a) * d * RATIO, 6, HW * 0.6, { flames: 4, sparks: 3, chunks: 2, smoke: 2 })); }
        this.dust(fx, fy, 5, 1.4, 0x6A5A4A, 2);
      }
    }

    // ------------------------------------------------------------ structures, frame by frame
    drawStructures() {
      const vt = this.vt, b = this.battle;
      for (const v of this.S) {
        const sp = v.sp; if (!sp) continue;
        if (v.rub && v.rubAt > -1e8) { const p = clamp((vt - v.rubAt - 120) / 320, 0, 1); v.rub.alpha = p; if (p >= 1) v.rubAt = -1e9; }
        if (v.badge) {
          const up = v.alive && v.fall < 0; v.badge.visible = v.mark.visible = up;
          if (up) { const z = this.cam.z, k = clamp(0.17 / z, 0.12, 0.34) * (v.mk === 'hub' ? 1.3 : 1); v.badge.scale.set(k); v.badge.position.set(v.x, v.y - v.top - (v.bar ? 12 : 5) - (v.mk === 'hub' && !this.reduced ? 2 + 2 * Math.sin(vt / 420) : 0)); }
        }
        { const on = v.alive && v.fall < 0 && vt - (v.aimed == null ? -1e9 : v.aimed) < 260;
          if (on && !v.aim) { v.aim = new PIXI.Graphics().ellipse(0, 0, HW * 0.8, HH * 0.8).stroke({ width: 3, color: 0xFFFFFF, alpha: 1 }); v.aim.tint = 0xFFE14A; v.aim.position.set(v.x, v.y); this.L.marks.addChild(v.aim); }
          if (v.aim) { v.aim.visible = on; if (on) { const p = this.reduced ? 0.5 : 0.5 + 0.5 * Math.sin(vt / 150); v.aim.alpha = 0.55 + 0.4 * p; v.aim.scale.set(1 + 0.07 * p); } } }
        if (v.fall >= 0) {                                    // down it comes: it sinks into its own dust
          const p = (vt - v.fall) / 520;
          if (p >= 1) { v.fall = -1; sp.visible = false; if (v.shade) v.shade.visible = false; continue; }
          const e = p * p; sp.visible = true; sp.scale.set(v.k * (1 + 0.06 * Math.sin(p * 20) * (1 - p)), v.k * (1 - (v.kind === 1 ? 0.9 : 0.72) * e)); sp.position.set(v.x + Math.sin(p * 46) * 2.2 * (1 - p), v.y + e * 4); sp.alpha = v.kind === 1 ? 1 : p < 0.55 ? 1 : 1 - (p - 0.55) / 0.45; sp.tint = 0xD8C8B0;
          if (v.shade) v.shade.alpha = SHADE_A * (1 - p);
          continue;
        }
        if (!v.alive) {                                       // what is left smoulders a while
          if (v.downAt && v.kind !== 1 && vt - v.downAt < 7000 && vt - (v.smokeAt || 0) > 340 && this.budget()) { v.smokeAt = vt; const k = 1 - (vt - v.downAt) / 7000; this.part('puff', v.x + rand(-10, 10), v.y, 4, rand(-4, 4), 0, rand(16, 30), 1600, { tint: 0x5A544C, s0: 0.2, s1: 0.7 * (0.5 + k), a0: 0.45 * k + 0.1, drag: 0.4 }); if (Math.random() < 0.4 * k) this.part('ember', v.x + rand(-10, 10), v.y, 6, rand(-10, 10), rand(-4, 4), rand(30, 60), 800, { tint: 0xFFA040, add: true, s0: 0.8, s1: 0.2 }); }
          continue;
        }
        if (v.kind === 1) { const st = v.hp <= v.max * 0.3 ? 'half' : v.hp <= v.max * 0.6 ? 'crack' : 'ok'; if (st !== (v.wst || 'ok')) { const worse = st !== 'ok'; v.wst = st; this.dress(v); if (worse && this.budget()) { this.dust(v.x, v.y, st === 'half' ? 3 : 1, 0.5, 0x9C8C70, 1.2); this.chips(v.x, v.y, v.top * 0.6, st === 'half' ? 4 : 2, this.look === 'space' ? [0xB9C4D0, 0x6F7C8C] : [0xD8CDB4, 0xA8926C], 0.6); } } }
        const sh = vt - v.shake, fi = vt - v.fire;
        let x = v.x, sx = 1, sy = 1;
        if (sh >= 0 && sh < 240) { const k = 1 - sh / 240; x += Math.sin(sh / 14) * (v.heavy ? 2.4 : 1.3) * k; sy -= 0.035 * k * (v.heavy ? 1.6 : 1); sx += 0.02 * k; }
        if (fi >= 0 && fi < 200) { const k = Math.sin(fi / 200 * Math.PI); sy += 0.07 * k; sx -= 0.03 * k; }
        sp.position.set(x, v.y); sp.scale.set(v.k * sx, v.k * sy);
        const f = v.hp / v.max, fl = vt - v.flash;
        sp.tint = fl >= 0 && fl < 90 ? 0xFFD9C8 : v.kind === 1 ? this.gradeInt : f < 0.3 ? 0xC9B6A6 : f < 0.6 ? 0xE6DACE : (v.kind ? this.gradeInt : 0xFFFFFF);
        if (f < 0.6 && v.kind !== 1 && v.kind !== 4) {
          if (!v.crack) { v.crack = new PIXI.Sprite(this.tex.fx.crack); v.crack.anchor.set(0.5); this.L.sorted.addChild(v.crack); }
          v.crack.position.set(x, v.y - v.top * 0.42); v.crack.zIndex = sp.zIndex + 1; v.crack.scale.set(Math.min(0.62, v.top / 96) * (v.big ? 1.3 : 1)); v.crack.alpha = f < 0.3 ? 0.95 : 0.55;
          if (f < 0.5 && vt - v.smokeAt > (f < 0.25 ? 120 : 220) && this.budget()) {
            v.smokeAt = vt; const w = (v.big ? 22 : 13), fx0 = x + rand(-w, w), fz = v.top * rand(0.45, 0.8);
            this.part('flame', fx0, v.y - 2, fz, rand(-3, 3), 0, rand(26, 46), rand(380, 560), { tint: [0xFF6A1A, 0xFFA024, 0xFFD040][Math.floor(rand(0, 3))], add: true, s0: rand(0.42, 0.62) * (v.big ? 1.3 : 1), s1: 0.15, a0: 1, a1: 0.1 });
            if (Math.random() < 0.5) this.part('ember', fx0, v.y - 2, fz + 6, rand(-14, 14), rand(-6, 6), rand(40, 80), 900, { tint: 0xFFB347, add: true, s0: 0.9, s1: 0.2, drag: 0.6 });
            if (Math.random() < 0.6) this.part('puff', fx0, v.y - 4, fz + 10, rand(-5, 5), 0, rand(22, 36), 1500, { tint: f < 0.25 ? 0x2E2A26 : 0x55504A, s0: 0.22, s1: 0.75, a0: 0.6, drag: 0.4 });
          }
        }
        if (v.bar) {
          const age = vt - v.barAt, alpha = age > 3600 ? Math.max(0, 1 - (age - 3600) / 500) : 1;
          if (alpha <= 0 && f >= 0.999) this.freeBar(v); else this.placeBar(v, v.x, v.y - v.top - 8, v.big ? 48 : v.kind === 1 ? 22 : 32, f, f > 0.5 ? 0xFFC93D : f > 0.25 ? 0xFF8A3D : 0xFF4B3A, Math.max(alpha, age > 3600 ? 0 : 1));
          if (v.bar && alpha <= 0) this.freeBar(v);
        }
      }
    }

    // After ticks that were not drawn (the tab was away): everything is put as the battle now stands.
    syncAll() {
      const b = this.battle;
      this.timers.length = 0;
      for (const s of this.shots) for (const k of ['sp', 'sh', 'st']) if (s[k]) { s[k].removeFromParent(); s[k].destroy(); }
      this.shots.length = 0;
      for (const v of this.S) {
        const s = b.S[v.i]; v.hp = s.hp;
        if (!s.alive && (v.alive || v.fall >= 0)) { v.alive = false; v.fall = -1; if (v.bar) this.freeBar(v); if (v.crack) { v.crack.destroy(); v.crack = null; } if (v.kind === 4) this.trapDecal(v); else { v.sp.visible = false; if (v.shade) v.shade.visible = false; this.rubble(v, true); } }
        else if (s.alive && s.hp < s.max && v.kind !== 4) { this.showBar(v); v.barAt = this.vt; }
      }
      for (const v of this.S) if (v.alive && v.kind === 1 && !v.real) this.dress(v);
      for (const u of b.U) {
        let v = this.U[u.i];
        if (!u.alive) { if (v && !v.gone) this.freeUnit(v); else if (!v) this.U[u.i] = { gone: true }; continue; }
        if (!v) v = this.unitView(u);
        v.px = v.x = u.x; v.py = v.y = u.y; v.lastX = null; v.hp = u.hp; if (u.hp < u.max) this.showBar(v);
      }
      for (let i = this.shownStars; i < b.stars; i++) if (this.el.stars[i]) this.el.stars[i].classList.add('on');
      this.shownStars = b.stars;
      this.refreshBar();
    }

    // ------------------------------------------------------------ the clock
    // The battle is counted in ticks, not in seconds on the wall: `acc` gathers real time and gives it out 100 ms at
    // a time. A fight goes on in real time while the tab is away (a timer keeps it going, and on return the missed
    // ticks are run at once, undrawn), so every battle ends; a replay simply waits for its watcher.
    frame(now) {
      let dt = now - this.last; this.last = now;
      if (!(dt > 0)) dt = 0;
      if (this.broken) return;
      if (dt < 250) { this.frameMs = lerp(this.frameMs, dt, 0.06); this.tune(); }
      if (this.hold && this.ptr.size === 1 && now >= this.hold.next) { const p = this.ptr.values().next().value; this.hold.next = now + HOLD_EVERY; this.tryDrop(p.x, p.y, this.hold.n++ > 0); }
      else if (!this.hold && this.gesture === 'tap' && this.ptr.size === 1 && now - this.downAt >= HOLD_MS && this.mode === 'fight' && !this.structureAt(this.ptr.values().next().value.x, this.ptr.values().next().value.y)) this.hold = { next: now, n: 0 };
      this.advance(dt, false);
      this.draw(Math.min(dt, 100));
    }
    speedNow() { return this.mode === 'replay' || this.mode === 'demo' ? this.speed : BattleViewDebug.speed > 1 ? BattleViewDebug.speed : this.speed; }
    // Fast forward in a fight (FEEL-1215): 1x, 2x, 4x. Only the view's clock runs faster: the core still steps one
    // 100 ms tick at a time and every command keeps the tick it was given at, so the server's replay is unchanged.
    showFf() { const f = this.el && this.el.ff; if (f && f.hidden && this.mode === 'fight') f.hidden = false; }
    setFf(n) { this.speed = n === 2 || n === 4 ? n : 1; const f = this.el && this.el.ff; if (f) { f.textContent = this.speed + 'x'; f.setAttribute('aria-pressed', String(this.speed > 1)); f.setAttribute('aria-label', 'Battle speed ' + this.speed + 'x'); } }
    advance(dt, undrawn) {
      const b = this.battle;
      if (!this.ready || this.paused || this.dead || this.mode === 'edit') return;
      let away = undrawn || dt > 400;
      if (this.mode === 'replay' && away) { dt = 50; away = false; }
      if (b.over) { this.acc = Math.min(TICK, this.acc + dt); if (!this.ended) this.finish(); return; }
      this.acc += dt * this.speedNow();
      let n = 0, skipped = false;
      while (this.acc >= TICK && !b.over) {
        if (this.given) this.feed();
        if (b.over) break;
        for (let i = 0; i < this.U.length; i++) { const v = this.U[i]; if (v && !v.gone) { v.px = v.x; v.py = v.y; } }
        const ev = this.B.step(b);
        this.acc -= TICK; n++;
        for (let i = 0; i < b.U.length; i++) { const u = b.U[i], v = this.U[i]; if (v) { if (!v.gone && u.alive) { v.x = u.x; v.y = u.y; } } else if (away || n > MAX_STEPS) { skipped = true; } }
        if (away || n > MAX_STEPS) skipped = true; else this.play(ev);
      }
      if (skipped) this.syncAll();
      if (b.over) { this.acc = Math.min(this.acc, TICK); this.finish(); }
    }
    // a replay's commands, each at its own tick (as BattleCore.replay gives them)
    feed() {
      const b = this.battle, G = this.given;
      while (this.ci < G.length && !b.over) {
        const c = G[this.ci]; if (c && typeof c === 'object' && Number.isInteger(c.t) && c.t > b.t) break;
        this.ci++;
        if (!this.B.command(b, c)) continue;
        this.commands.push(c);
        if (c.kind === 'drop') { const p = this.toWorld(c.x, c.y); this.ripple(p.x, p.y, true); this.deployFx(p.x, p.y); cue('drop'); if (!this.U[b.U.length - 1]) this.unitView(b.U[b.U.length - 1]); }
      }
    }
    tune() {                                                  // a device that cannot keep up gets fewer puffs, then a softer picture
      if (this.frameMs > 30) this.slow++; else this.slow = Math.max(0, this.slow - 2);
      if (this.slow < 150 || !this.app) return;
      this.slow = 0;
      if (this.q > 0.45) this.q = Math.max(0.4, this.q - 0.25);
      else if (this.res > 1) { this.res = Math.max(1, this.res - 0.5); try { this.app.renderer.resolution = this.res; this.app.renderer.resize(this.vw, this.vh); } catch (e) { /* stays as it was */ } }
    }

    draw(dt) {
      if (!this.app || !this.ready) return;
      if (this.lost) { if (performance.now() - this.lostAt > 2500 && !this.rebuilding) this.rebuild(); return; }
      const b = this.battle, sdt = this.paused ? 0 : dt * this.speedNow();
      this.vt += sdt;
      this.runTimers(); this.sharpen(); this.drawStructures(); this.drawUnits(clamp(this.acc / TICK, 0, 1), sdt); this.drawShots(); this.drawParts(sdt); this.growScars();
      // the camera: a little shake on big hits, a breath of zoom on the biggest
      const c = this.cam; let ox = 0, oy = 0, zp = 1;
      // the way in (BATTLES.md 24): the camera sweeps down from high over the far side onto the town, once, as the veil lifts
      if (this.intro) { const I = this.intro, p = clamp((performance.now() - I.t0) / I.dur, 0, 1), e = 1 - Math.pow(1 - p, 3); c.z = lerp(I.z0, I.z1, e); c.x = lerp(I.x0, I.x1, e); c.y = lerp(I.y0, I.y1, e); if (p >= 1) this.endIntro(); }
      if (this.shakeAmp > 0.05) { ox = rand(-1, 1) * this.shakeAmp; oy = rand(-1, 1) * this.shakeAmp; this.shakeAmp *= Math.pow(0.004, dt / 1000); } else this.shakeAmp = 0;
      const pu = this.vt - this.punch; if (pu >= 0 && pu < 300 && !this.reduced) zp = 1 + 0.02 * Math.sin(pu / 300 * Math.PI);
      this.L.world.scale.set(c.z * zp); this.L.world.position.set(this.cx - c.x * c.z * zp + ox, this.cy - c.y * c.z * zp + oy);
      const zf = this.vt - this.zoneFlash, left = this.mode === 'fight' && !b.over && this.anyLeft;
      this.zone.fill.alpha = zf >= 0 && zf < 900 ? 0.34 * (1 - zf / 900) : this.hold && left ? 0.12 : 0;
      this.zone.line.alpha = 0;                              // the lit band's own edge says where the army may stand
      { const wave = this.reduced ? 0.5 : 0.5 + 0.5 * Math.sin(this.vt / 380), want = !left ? 0 : b.start < 0 ? 0.3 + 0.16 * wave : this.hold || this.vt - (this.dropAt || -1e9) < 1500 ? 0.3 : 0.2;
        this.zone.band.alpha = lerp(this.zone.band.alpha, want, 0.12); this.zone.edge.alpha = lerp(this.zone.edge.alpha, left ? (b.start < 0 ? 0.6 + 0.4 * wave : 0.6) : 0, 0.12); }
      if (this.follow && b.start >= 0 && !b.over && !this.ptr.size) { let n = 0, fx = 0, fy = 0; for (const u of this.U) if (u && !u.gone && u.team === 0 && u.alive) { fx += u.wx; fy += u.wy; n++; } if (n) { c.x = lerp(c.x, fx / n, 0.05); c.y = lerp(c.y, fy / n - 14, 0.05); this.clampCam(); } }
      if (this.shieldRim && !this.shieldRim.destroyed) this.shieldRim.alpha = this.reduced ? 0.7 : 0.55 + 0.35 * Math.sin(this.vt / 520);
      this.drawNums(sdt); this.placeChip();
      this.hud();
      try { this.app.renderer.render(this.app.stage); } catch (e) { if (!this.lost) { this.lost = true; this.lostAt = performance.now() - 2000; } }
    }
    // The drawing surface was lost and did not come back by itself: a new canvas, and the scene again from the battle.
    async rebuild() {
      this.rebuilding = true;
      try {
        const old = this.el.canvas, cv = document.createElement('canvas'); cv.className = old.className; cv.setAttribute('role', 'img'); cv.setAttribute('aria-label', old.getAttribute('aria-label') || '');
        this.freeScene(); old.replaceWith(cv); this.el.canvas = cv; this._ctx = false;
        await this.prepareScene();
        if (this.dead) return;
        this.syncAll(); this.lost = false;
      } catch (e) { this.fail(e); }
      this.rebuilding = false;
    }
    freeScene() {
      this.S = []; this.U = []; this.parts = []; this.shots = []; this.timers = []; this.pool = []; this.barPool = []; this.nums = []; this.hubView = null; this.shieldRim = null; if (this.chip) { this.chip.ring = null; this.hideChip(); }
      try { if (this.app) this.app.destroy({ removeView: false }, { children: true, texture: false, textureSource: false, context: true }); } catch (e) { /* already gone */ }
      this.app = null;
      for (const t of this.tex.own.slice().reverse()) { try { t.destroy(t.source && t.frame && t.frame.width === t.source.width && t.frame.height === t.source.height); } catch (e) { /* shared source already freed */ } }
      this.tex = { fx: {}, piece: new Map(), unit: {}, geom: new Map(), own: [] }; this.houseTex = null; this.rubTex = null; this.wallImg = null; this.wallTex = null; this.wallKitMemo = null; this.gates = []; this.wallVer = 0; this.softTex = null; this.extra = null; this.artMemo = null; this.editMarks = null; this.hdLoads = null; this.hdMaps = null; this.sharp = null; this.scars = null; this.scarIn = null;
    }
    async prepareScene() {
      await this.initPixi();
      if (this.dead) return;
      const fx = this.own(drawFxSheet());
      for (const k of Object.keys(FX_CELLS)) { const c = FX_CELLS[k]; this.tex.fx[k] = this.sub(fx, c[0], c[1], c[2], c[3]); }
      this.buildGround(); this.buildStructures(); this.measure(); this.fit(!this.fitted); this.fitted = true;
      await Promise.race([Promise.all([this.loadGround(), this.loadBuildings(), this.mode === 'edit' ? null : this.loadUnits(), this.loadDecor()]), new Promise(r => setTimeout(r, 7000))]);   // a slow picture arrives when it arrives: the fight does not wait for it
    }

    // ------------------------------------------------------------ the camera
    measure() {
      if (this.mode === 'demo') { const q = this.rect = this.stageRect(); this.vw = Math.max(2, q.width); this.vh = Math.max(2, q.height); this.inTop = this.inBottom = 0; this.cx = this.vw / 2; this.cy = this.vh / 2; return; }
      const r = this.el.stage.getBoundingClientRect(), top = this.el.top ? Math.max(this.el.top.getBoundingClientRect().bottom, this.el.editTop && this.el.editTop.childElementCount ? this.el.editTop.getBoundingClientRect().bottom : 0) - r.top : 0, low = this.el.bar || this.el.replay || this.el.edit, bottom = low ? r.bottom - low.getBoundingClientRect().top : 0;
      this.vw = Math.max(2, r.width); this.vh = Math.max(2, r.height); this.rect = r;
      // the goals strip hangs under the top bar (under the End button where that sits on a second row); the town is framed below it
      const tb = this.el.top ? [...this.el.top.children].reduce((m, n) => Math.max(m, n.getBoundingClientRect().bottom), 0) - r.top : top, gh = this.el.goals && this.el.goals[0] ? 30 : 0;
      this.root.style.setProperty('--bv-goals-top', Math.round(clamp(tb + 4, 40, this.vh * 0.4)) + 'px');
      this.inTop = clamp(Math.max(top - 14, tb + 4 + gh), 0, this.vh * 0.42) + 4; this.inBottom = clamp(bottom, 0, this.vh * 0.45) + 4;
      this.root.style.setProperty('--bv-bottom', Math.round(this.inBottom) + 'px');
      this.cx = this.vw / 2; this.cy = this.inTop + (this.vh - this.inTop - this.inBottom) / 2;
      this.root.style.setProperty('--bv-top', Math.round(this.inTop) + 'px');
    }
    // Where the camera starts: the town and the ground no one may be dropped on (the red line) wholly between the two
    // bars, with room round it to send units in (that room may run a little under the bars, which are see-through).
    // A town too big for that at a size a finger can aim at starts at that size instead, centred, and is panned.
    fit(first) {
      if (this.mode === 'demo') { this.fitDemo(); return; }
      const b = this.battle, c = this.cam, aw = this.vw, ah = this.vh - this.inTop - this.inBottom;
      const mw = (b.W + b.H) * HW, mh = (b.W + b.H) * HH + 40, TALL = 46;
      // the town itself (what stands), and the ground no one may be sent onto round it
      let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
      // The fort's editor is framed on what stands in the fort, most of a cell round it, and never less than its
      // middle five cells, so the pieces fill the width; the whole grid stays in reach by panning and pinching.
      let grid = null;
      if (this.mode === 'edit') {
        const BR = this.B.rules.BORDER, g = { x0: 1e9, x1: -1e9, y0: 1e9, y1: -1e9 };
        for (const [gx, gy] of [[BR, BR], [BR + b.cols, BR], [BR, BR + b.rows], [BR + b.cols, BR + b.rows]]) { const px = (gx - gy) * HW, py = (gx + gy) * HH; g.x0 = Math.min(g.x0, px); g.x1 = Math.max(g.x1, px); g.y0 = Math.min(g.y0, py); g.y1 = Math.max(g.y1, py); }
        grid = g;
        const stand = b.S;                                   // walls included: they are the fort's edge
        const cells = stand.map(s => [s.x / FX, s.y / FX, 0.9]).concat([[BR + b.cols / 2, BR + b.rows / 2, 2.5]]);   // and never less than the middle five cells
        for (const [gx, gy, pad] of cells) for (const [dx, dy] of [[-pad, -pad], [pad, -pad], [-pad, pad], [pad, pad]]) { const px = (gx + dx - gy - dy) * HW, py = (gx + dx + gy + dy) * HH; x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py); }
        x0 = Math.max(x0, g.x0); x1 = Math.min(x1, g.x1); y0 = Math.max(y0, g.y0); y1 = Math.min(y1, g.y1);
      }
      else for (const s of b.S) { if (s.kind === 4) continue; const gx = s.x / FX, gy = s.y / FX, px = (gx - gy) * HW, py = (gx + gy) * HH; x0 = Math.min(x0, px - HW * 0.92); x1 = Math.max(x1, px + HW * 0.92); y0 = Math.min(y0, py - HH); y1 = Math.max(y1, py + HH); }
      if (x1 < x0) { x0 = 0; x1 = HW * 2; y0 = 0; y1 = HH * 2; }
      const tw = x1 - x0, th = y1 - y0 + TALL;
      this.townBox = grid ? { x0: grid.x0, x1: grid.x1, y0: grid.y0 - TALL, y1: grid.y1 } : { x0, x1, y0: y0 - TALL, y1 };
      // the town fills nine tenths of the width; the lit ground to send the army onto shows above, below and at the sides.
      // A wide screen is held by its height instead, with room for that ground.
      const short = this.vh < 480, byW = aw * 0.9 / tw, byH = ah / (th + (short ? 0.6 : this.vh < 640 ? 0.9 : 2.4) * HH);   // a phone on its side has little height: the town takes nearly all of it
      c.min = Math.min(aw / mw, ah / mh, Math.min(byW, byH) * 0.6) * 0.97;
      const keep = this.vh > this.vw ? aw * 0.7 / tw : 0;      // upright: the town never under seven tenths of the width
      // upright, the town never starts under about seven tenths of the width, even where a short screen's bars leave little height (it then runs a little under the see-through bars)
      // Under 640 px of height the floor gives way to the height (never below 0.45, a cell about 30 px): at seven tenths a
      // long walled town ran 16 px, and a tall narrow one 40 px, under the army bar at 360x560 (Egypt's and the Maya's gates).
      const floor = this.vh <= this.vw ? 0 : this.vh < 640 ? Math.max(Math.min(aw * 0.66 / tw, byH), 0.45) : aw * 0.72 / tw;
      c.start = clamp(Math.max(Math.min(byW, byH), floor), Math.max(c.min, 0.34), 2.2);
      if (keep) c.min = Math.max(c.min, Math.min(keep, c.start));
      c.max = clamp(Math.max(3.2, c.start * 3), 3.2, 5);
      if (first) { c.z = c.start; c.x = (x0 + x1) / 2; c.y = (y0 + y1) / 2 - TALL / 2; }
      c.z = clamp(c.z, c.min, c.max);
      this.clampCam();
    }
    // a demo is framed on everything in it: what stands, and every place a unit is sent in at
    fitDemo() {
      const b = this.battle, c = this.cam, B = { x0: 1e9, x1: -1e9, y0: 1e9, y1: -1e9 };
      const put = (x, y, up) => { const p = this.toWorld(x, y); B.x0 = Math.min(B.x0, p.x - HW * 0.8); B.x1 = Math.max(B.x1, p.x + HW * 0.8); B.y0 = Math.min(B.y0, p.y - up); B.y1 = Math.max(B.y1, p.y + HH * 0.7); };
      for (const s of b.S) put(s.x, s.y, s.id === 'hub' || s.kind === 2 ? 66 : 48);
      for (const d of this.given) if (d.kind === 'drop') put(d.x, d.y, 34);
      this.townBox = B;
      c.z = c.start = c.min = c.max = clamp(Math.min(this.vw / (B.x1 - B.x0), this.vh / (B.y1 - B.y0)) * 0.98, 0.2, 2);
      c.x = (B.x0 + B.x1) / 2; c.y = (B.y0 + B.y1) / 2;
    }
    // tools and the report: how much of the screen's width the town takes as the camera stands
    // share: the town's width over the screen's; fill: its height over the room between the bars (a short screen is held by that)
    townShare() { const t = this.townBox, c = this.cam; return t ? { share: +((t.x1 - t.x0) * c.z / this.vw).toFixed(3), fill: +((t.y1 - t.y0) * c.z / Math.max(1, this.vh - this.inTop - this.inBottom)).toFixed(3), cell: +(2 * HW * c.z).toFixed(1), zoom: +c.z.toFixed(3), max: +c.max.toFixed(2) } : null; }
    recentre() { this.endIntro(false); this.fit(true); this.setFollow(false); }
    setFollow(on) { this.follow = !!on; const b = this.root && this.root.querySelector('[data-bv="follow"]'); if (b) b.setAttribute('aria-pressed', String(this.follow)); }
    clampCam() { const b = this.battle, c = this.cam, t = this.townBox, r = 3.2 * HW; if (t) { c.x = clamp(c.x, t.x0 - r, t.x1 + r); c.y = clamp(c.y, t.y0 - r * RATIO, t.y1 + r * RATIO); } c.x = clamp(c.x, -b.H * HW, b.W * HW); c.y = clamp(c.y, 0, (b.W + b.H) * HH); }
    zoomAt(sx, sy, z) { const c = this.cam, w = this.screenToWorld(sx, sy); c.z = clamp(z, c.min, c.max); c.x = w.x - (sx - this.cx) / c.z; c.y = w.y - (sy - this.cy) / c.z; this.clampCam(); }
    resize() {
      if (this.dead || !this.app || !this.el) return;
      const r = this.stageRect(); if (r.width < 2 || r.height < 2) return;
      if (Math.abs(r.width - this.vw) < 0.5 && Math.abs(r.height - this.vh) < 0.5) { this.measure(); return; }
      this.endIntro(true);
      const rel = this.cam.z / this.cam.start;
      try { this.app.renderer.resize(r.width, r.height); } catch (e) { return; }
      this.measure(); this.fit(false); this.cam.z = clamp(this.cam.start * rel, this.cam.min, this.cam.max); this.clampCam();
      if (this.raf && this.ready) { const was = quiet; quiet = was || this.mode === 'demo'; try { this.draw(0); } finally { quiet = was; } }
    }

    // ------------------------------------------------------------ hands
    bindPointer() {
      const st = this.el.stage, at = e => { const r = this.rect || st.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
      this.on(st, 'pointerdown', e => {
        if (!this.ready || (e.pointerType === 'mouse' && e.button !== 0)) return;
        // a touch during the sweep: the town at once, and that touch only skips the sweep (release 1222: it used to drop a unit
        // where the finger landed on the camera after the jump, not where the player aimed, so the first tap often did nothing)
        const skip = !!this.intro; if (skip) this.endIntro(true);
        this.rect = st.getBoundingClientRect();
        const p = at(e); try { st.setPointerCapture(e.pointerId); } catch (x) { /* a synthetic pointer */ }
        this.ptr.set(e.pointerId, { x: p.x, y: p.y, sx: p.x, sy: p.y });
        this.hold = null;
        if (this.ptr.size === 1) { this.gesture = skip ? 'skip' : 'tap'; this.downAt = performance.now(); }
        else { this.gesture = 'pinch'; const [a, c] = [...this.ptr.values()]; this.pinch = { d: Math.hypot(a.x - c.x, a.y - c.y) || 1, z: this.cam.z, mx: (a.x + c.x) / 2, my: (a.y + c.y) / 2 }; }
        e.preventDefault();
      });
      this.on(st, 'pointermove', e => {
        const q = this.ptr.get(e.pointerId); if (!q) return;
        const p = at(e), dx = p.x - q.x, dy = p.y - q.y; q.x = p.x; q.y = p.y;
        if (this.ptr.size === 1) {
          if (this.gesture === 'tap' && !this.hold && Math.hypot(p.x - q.sx, p.y - q.sy) > TAP_SLOP) this.gesture = 'pan';
          if (this.gesture === 'pan') { if (this.follow) this.setFollow(false); this.cam.x -= dx / this.cam.z; this.cam.y -= dy / this.cam.z; this.clampCam(); }
        } else if (this.ptr.size === 2 && this.pinch) {
          const [a, c] = [...this.ptr.values()], d = Math.hypot(a.x - c.x, a.y - c.y) || 1, mx = (a.x + c.x) / 2, my = (a.y + c.y) / 2;
          this.cam.x -= (mx - this.pinch.mx) / this.cam.z; this.cam.y -= (my - this.pinch.my) / this.cam.z; this.pinch.mx = mx; this.pinch.my = my;
          this.zoomAt(mx, my, this.pinch.z * d / this.pinch.d);
        }
      });
      const up = e => {
        const q = this.ptr.get(e.pointerId); if (!q) return;
        this.ptr.delete(e.pointerId);
        if (this.gesture === 'tap' && !this.hold && e.type === 'pointerup' && this.mode === 'edit') { const cell = this.cellAt(q.x, q.y); if (typeof this.o.onTap === 'function') { try { this.o.onTap(cell, q); } catch (x) { try { console.warn('[battle-view] onTap', x); } catch (y) { /* no console */ } } } }
        else if (this.gesture === 'tap' && !this.hold && e.type === 'pointerup') { const hit = this.structureAt(q.x, q.y); if (hit) this.showChip(hit); else { this.hideChip(); this.tryDrop(q.x, q.y, false); } }
        this.hold = null; this.gesture = this.ptr.size ? 'rest' : null; this.pinch = null;
      };
      this.on(st, 'pointerup', up); this.on(st, 'pointercancel', up);
      this.on(st, 'wheel', e => { if (!this.ready) return; e.preventDefault(); const p = at(e); this.zoomAt(p.x, p.y, this.cam.z * Math.exp(-clamp(e.deltaY, -240, 240) * 0.0016)); }, { passive: false });
      this.on(st, 'contextmenu', e => e.preventDefault());
    }
    // The building or defence under a point of the screen, where nobody may be sent anyway (so a tap there is a question, not an order).
    structureAt(sx, sy) {
      if (!this.ready || this.confirming) return null;
      const w = this.screenToWorld(sx, sy), f = this.toFixed(w.x, w.y), b = this.battle;
      let best = null;
      for (const v of this.S) { if (!v.alive || v.fall >= 0 || v.kind === 4 || !v.sp || !v.sp.visible) continue; if (Math.abs(w.x - v.x) <= HW * 0.6 && w.y >= v.y - v.top - 3 && w.y <= v.y + HH * 0.75 && (!best || v.y > best.y)) best = v; }
      if (!best) return null;
      if (this.mode === 'fight' && !b.over && this.B.canDrop(b, f.x, f.y) && this.anyLeft) return null;   // open ground behind a tall building: that tap sends the army
      return best;
    }
    describe(v) {
      const s = this.battle.S[v.i], D = this.B.DEFENCES || {}, W = this.world, M = typeof MODULES !== 'undefined' && MODULES ? MODULES[s.id] : null, cells = n => (n / FX).toFixed(n % FX ? 1 : 0);
      let name, what, range = 0, min = 0;
      if (s.kind === 0 && this.isFort && FORT_KIND[s.id]) {
        name = this.fortName(FORT_KIND[s.id]);
        if (s.id === 'hub') { range = s.lvl >= 2 && D.hub ? D.hub.range : 0; what = 'The heart of the ' + this.place + '. Destroy it for a star.' + (range ? ' It shoots attackers that come near.' : ''); }
        else if (s.id === 'security') { range = D.security ? D.security.range : 0; what = 'Shoots attackers within its reach, one at a time.'; }
        else what = s.id === 'habitat' ? 'The barracks. Destroying it counts toward the stars.' : 'A storehouse. Destroying it counts toward the stars.';
      } else if (s.kind === 0) {
        name = s.id === 'hub' ? (this.words.townCentre || (M && M.name) || 'Town centre') : (M && M.name) || s.id;
        if (s.id === 'hub') { range = s.lvl >= 2 && D.hub ? D.hub.range : 0; what = 'The heart of the ' + this.place + '. Destroy it for a star.' + (range ? ' It shoots attackers that come near.' : ''); }
        else if (s.id === 'security') { range = D.security ? D.security.range : 0; what = 'Shoots attackers within its reach, one at a time.'; }
        else what = 'Does not fight back. Destroying it counts toward the stars.';
      } else {
        name = (W.defences && W.defences[s.id] && W.defences[s.id].name) || s.id;
        if (s.kind === 1) what = 'Blocks the way in. Wall breakers bring it down fast.';
        else if (s.kind === 2) { range = D.tower.range; what = 'Shoots one attacker at a time, and hits hard. Send many small units, or strike it first.'; }
        else if (s.kind === 3) { range = D.artillery.range; min = D.artillery.min || 0; what = 'Throws shot that hurts a whole group. It cannot hit anyone standing close to it.'; }
        else if (s.kind === 5) { range = D.guard.sight; what = 'Sends out ' + (D.guard.n[s.lvl - 1] || 3) + ' defenders when attackers come near.'; }
        else what = '';
      }
      return { name, lvl: s.lvl, what, range, min, reach: range ? cells(range) : '' };
    }
    showChip(v) {
      const el = this.el && this.el.chipEl; if (!el) return;
      const d = this.describe(v); this.hideChip();
      this.chip = { v, at: performance.now(), hp: -1 };
      el.innerHTML = '<b class="bv-chip-name">' + esc(d.name) + '</b><span class="bv-chip-lv">Level ' + d.lvl + '</span><span class="bv-chip-hp"><i></i></span><span class="bv-chip-hpn num"></span>' + (d.what ? '<span class="bv-chip-what">' + esc(d.what) + '</span>' : '') + (d.reach ? '<span class="bv-chip-reach">Reach: ' + d.reach + ' squares (the ring)</span>' : '');
      el.dataset.kind = v.mk || (v.kind === 1 ? 'wall' : 'building'); el.hidden = false;
      if (d.range && this.isoMarks) {
        const s = this.battle.S[v.i], U = this.U64, g = new PIXI.Graphics(), cx = s.x / FX * U, cy = s.y / FX * U, R = d.range / FX * U;
        g.circle(cx, cy, R).fill({ color: 0xFF3B30, alpha: 0.13 }).circle(cx, cy, R).stroke({ width: 5, color: 0xFFFFFF, alpha: 0.85 }).circle(cx, cy, R - 4).stroke({ width: 4, color: 0xFF3B30, alpha: 0.9 });
        if (d.min) g.circle(cx, cy, d.min / FX * U).fill({ color: 0x1B2A1B, alpha: 0.28 }).circle(cx, cy, d.min / FX * U).stroke({ width: 3, color: 0xFFFFFF, alpha: 0.6 });
        this.isoMarks.addChild(g); this.chip.ring = g;
      }
      cue('ui'); this.placeChip();
    }
    hideChip() { const c = this.chip; if (!c) return; if (c.ring) c.ring.destroy(); this.chip = null; if (this.el && this.el.chipEl) this.el.chipEl.hidden = true; }
    placeChip() {
      const c = this.chip; if (!c || !this.el) return;
      const v = c.v, el = this.el.chipEl;
      if (!v.alive || performance.now() - c.at > 6500) { this.hideChip(); return; }
      if (v.hp !== c.hp) { c.hp = v.hp; el.querySelector('.bv-chip-hp i').style.transform = 'scaleX(' + clamp(v.hp / v.max, 0, 1) + ')'; el.querySelector('.bv-chip-hpn').textContent = number(Math.max(0, Math.round(v.hp))) + ' / ' + number(v.max); }
      const z = this.cam.z, sx = (v.x - this.cam.x) * z + this.cx, sy = (v.y - v.top - 14 - this.cam.y) * z + this.cy, w = el.offsetWidth || 200, h = el.offsetHeight || 80;
      const x = clamp(sx - w / 2, 6, this.vw - w - 6), below = sy - h - 6 < this.inTop, y = below ? Math.min(this.vh - this.inBottom - h - 4, (v.y + HH - this.cam.y) * z + this.cy + 8) : sy - h - 6;
      el.style.transform = 'translate(' + Math.round(x) + 'px,' + Math.round(y) + 'px)';
    }
    // a small number over what was just hurt (drawn text, a handful at most, reused)
    number(x, y, n) {
      if (this.reduced || !this.L || n <= 0) return;
      const live = this.nums.filter(q => q.on).length; if (live >= (this.phone ? 5 : 9)) return;
      let q = this.nums.find(k => !k.on);
      if (!q) { let t; try { t = new PIXI.Text({ text: '', style: { fontFamily: 'Barlow Condensed, Arial Narrow, sans-serif', fontSize: 26, fontWeight: '700', fill: 0xFFF3D0, stroke: { color: 0x2B1B08, width: 5, join: 'round' } } }); } catch (e) { return; } t.anchor.set(0.5, 1); q = { t, on: false }; this.L.bars.addChild(t); this.nums.push(q); }
      q.t.text = '-' + n; q.on = true; q.x = x + (this.crand() - 0.5) * 14; q.y = y; q.age = 0; q.t.visible = true;
    }
    drawNums(dt) {
      for (const q of this.nums) { if (!q.on) continue; q.age += dt; const p = q.age / 760; if (p >= 1) { q.on = false; q.t.visible = false; continue; } const k = clamp(0.4 / this.cam.z, 0.24, 0.8); q.t.scale.set(k * (p < 0.15 ? 0.7 + 2 * p : 1)); q.t.position.set(q.x, q.y - 20 * ease(p)); q.t.alpha = p < 0.6 ? 0.92 : 0.92 * (1 - (p - 0.6) / 0.4); }
    }
    // ---- the first battle's three steps, shown until gone through once; "?" brings them back
    coachSeen() { try { return localStorage.getItem('bv.coach') === '1'; } catch (e) { return true; } }
    startCoach(force) {
      if (this.mode !== 'fight' || !this.el || !this.el.coach) return;
      if (!this.order || !this.order.length) return;
      if (!force && this.coachSeen()) return;                // the notice at the start says it in a line
      this.hint('', 0); this.coach(this.firstDrop ? 3 : 1);
    }
    coach(n) {
      const el = this.el && this.el.coach; if (!el) return;
      clearTimeout(this.coachT); this.coachStep = n; this.coachAt = performance.now();
      if (!n) { el.hidden = true; this.root.removeAttribute('data-coach'); return; }
      const units = String(this.word('units', 'units')).toLowerCase(), hero = this.order.some(r => this.battle.heroes[r]);
      const text = n === 1 ? ['Pick a card', 'Each card is one kind of ' + units + '. Tap the one to send first.'] : n === 2 ? ['Tap the glowing ' + this.groundW, 'Your ' + units + ' enter where you tap, at the edge of the ' + this.place + '. Hold to send many.'] : ['They fight on their own', hero ? 'Send the rest in where it helps. Tap your hero\'s card once he is in to fire his ability.' : 'Send the rest in where it helps. Tap a ' + this.word('building', 'building') + ' to see what it does.'];
      el.innerHTML = '<span class="bv-coach-n">' + n + ' of 3</span><b>' + esc(text[0]) + '</b><span class="bv-coach-t">' + esc(text[1]) + '</span><span class="bv-coach-row"><button type="button" class="bv-btn bv-ghost" data-bv="coach-skip">Skip</button>' + (n === 3 ? '<button type="button" class="bv-btn bv-primary" data-bv="coach-done">Got it</button>' : '') + '</span><i class="bv-coach-arrow" aria-hidden="true"></i>';
      el.dataset.step = n; el.hidden = false; this.root.dataset.coach = n;
      if (n === 3) this.coachT = setTimeout(() => this.coachDone(), 9000);
    }
    coachDone() { try { localStorage.setItem('bv.coach', '1'); } catch (e) { /* private mode: shown again next time */ } this.coach(0); }
    buildLegend() {
      const el = this.el && this.el.legend; if (!el) return;
      const dot = c => '<i class="bv-dot" style="background:' + c + '"></i>', pic = k => { try { return '<img alt="" src="' + drawMark(k, k === 'hub' ? '#F2B01E' : '#E0322B', k === 'hub' ? '#4A2C00' : '#FFFFFF').toDataURL() + '">'; } catch (e) { return dot('#E0322B'); } };
      const D = (this.world.defences) || {}, nm = (k, d) => (D[k] && D[k].name) || d, units = this.word('units', 'Units');
      el.innerHTML = '<b class="bv-legend-h">What the marks mean</b><ul>' +
        '<li>' + pic('hub') + '<span>' + esc(this.words.townCentre || 'Town centre') + ': one star</span></li>' +
        '<li>' + pic('tower') + '<span>' + esc(nm('tower', 'Tower')) + ': shoots one attacker</span></li>' +
        '<li>' + pic('artillery') + '<span>' + esc(nm('artillery', 'Artillery')) + ': hurts groups</span></li>' +
        '<li>' + pic('guard') + '<span>' + esc(nm('guard', 'Guard house')) + ': sends out defenders</span></li>' +
        '<li>' + dot(this.mineCss) + '<span>Your ' + esc(String(units).toLowerCase()) + ' and where they may enter</span></li>' +
        '<li>' + dot('#FF3B30') + '<span>Defenders and their reach</span></li>' +
        '<li>' + dot('#FFE14A') + '<span>Yellow outline: under attack now</span></li></ul>';
    }
    left(role) { const b = this.battle, H = b.heroes[role]; return H ? (H.has && H.u < 0 ? 1 : 0) : (b.pool[role] || 0); }
    get anyLeft() { return this.order ? this.order.some(r => this.left(r) > 0) : false; }
    ripple(x, y, ok) { const c = ok ? toInt(lighten(this.team, 0.35)) : 0xFF4B3A; this.ring(x, y, 26, c, 420, { a0: 1 }); this.ring(x, y, 40, 0xFFFFFF, 520, { delay: 70, a0: 0.7 }); if (!ok && this.budget()) this.part('cross', x, y, 6, 0, 0, 20, 520, { tint: 0xFF4B3A, s0: 0.8, s1: 1.1 }); }
    // A tap on the field. The core says yes or no; only a yes is kept.
    tryDrop(sx, sy, spread) {
      const b = this.battle;
      if (this.mode !== 'fight' || !this.ready || b.over || this.confirming) return false;
      let role = this.sel;
      if (!role || !this.left(role)) { role = this.order.find(r => this.left(r) > 0); if (!role) { this.hint('Everyone is on the field', 1500); return false; } this.select(role); }
      const w = this.screenToWorld(sx, sy); let f = this.toFixed(w.x, w.y);
      if (spread && !b.heroes[role]) { const j = { x: f.x + Math.round(rand(-300, 300)), y: f.y + Math.round(rand(-300, 300)) }; if (this.B.canDrop(b, j.x, j.y)) f = j; }
      return this.drop(role, f.x, f.y);
    }
    drop(role, x, y) {
      const b = this.battle, B = this.B, p = this.toWorld(x, y);
      if (this.mode !== 'fight' || b.over || this.commands.length >= B.rules.maxCommands - 3) return false;
      if (!B.canDrop(b, x, y)) { this.zoneFlash = this.vt; this.ripple(p.x, p.y, false); cue('deny'); this.hint('Too close to the ' + this.place + '. Tap the glowing ' + this.groundW + ' further out', 1800); return false; }
      const cmd = { t: b.t, kind: 'drop', role, x, y };
      if (!B.command(b, cmd)) return false;
      this.commands.push(cmd);
      const u = b.U[b.U.length - 1]; if (u && !this.U[u.i]) this.unitView(u);
      this.ripple(p.x, p.y, true); this.deployFx(p.x, p.y); cue('drop', this.order.indexOf(role)); this.dropAt = this.vt;
      if (this.coachStep === 1 || this.coachStep === 2) this.coach(3);
      if (!this.firstDrop) { this.firstDrop = true; this.hint('', 0); this.banner(esc(this.word('battle', 'Battle')) + '!', 'go', 900); this.showFf(); }
      this.refreshBar();
      return true;
    }
    fire(hero) {
      const b = this.battle, cmd = { t: b.t, kind: 'ability', hero };
      if (this.mode !== 'fight' || b.over || !this.B.command(b, cmd)) return false;
      this.commands.push(cmd); this.refreshBar();
      return true;
    }
    end() {
      const b = this.battle, cmd = { t: b.t, kind: 'end' };
      if (this.mode !== 'fight' || b.over || !this.B.command(b, cmd)) return false;
      this.commands.push(cmd);
      return true;
    }

    // ------------------------------------------------------------ the bars over the field
    buildBar() {
      const b = this.battle, B = this.B, bar = this.el.bar, ids = Object.keys(b.pool).filter(r => b.pool[r] > 0).concat(Object.keys(b.heroes).filter(h => b.heroes[h].has));
      this.order = ids;
      if (!bar) return;
      if (!ids.length) {                                    // nobody to send: say so, and where to get them
        bar.classList.add('bv-bar-empty');
        bar.innerHTML = '<div class="bv-noarmy"><b>You have no ' + esc(String(this.word('units', 'troops')).toLowerCase()) + ' yet</b><span>Train an army first. It takes a moment, and then this ' + esc(this.place) + ' is yours to attack.</span><button type="button" class="bv-btn bv-primary" data-bv="train">' + esc(this.word('train', 'Train') + ' an army') + '</button></div>';
        this.measure(); this.fit(!this.firstFit); this.firstFit = true; return;
      }
      bar.innerHTML = `<div class="bv-pick" aria-live="polite"></div><div class="bv-cards">` + ids.map((r, n) => {
        const hero = !!b.heroes[r], H = hero ? (this.world.heroes && this.world.heroes[r]) || {} : null;
        return `<button type="button" class="bv-unit${hero ? ' bv-hero' : ''}" data-bv="unit" data-role="${r}" aria-pressed="false" title="${esc(this.unitName(r))}" aria-label="${esc(this.unitName(r))}">` +
          `<span class="bv-pic"><canvas width="192" height="224"></canvas></span>${emblem(r)}<span class="bv-lv num" data-t="${(b.levels[r] || 1) <= 3 ? 1 : (b.levels[r] || 1) <= 6 ? 2 : (b.levels[r] || 1) <= 9 ? 3 : 4}">${b.levels[r] || 1}</span>` +
          (hero ? `<span class="bv-ab">${esc(H.abilityName || b.heroes[r].ability)}</span><span class="bv-hp"><i></i></span>` : `<span class="bv-n num"></span>`) + `<span class="bv-nm">${esc(this.unitName(r))}</span></button>`;
      }).join('') + `</div>`;
      for (const btn of bar.querySelectorAll('.bv-unit')) this.cardPicture(btn.querySelector('canvas'), btn.dataset.role);
      this.select(ids[0] || null); this.refreshBar();
      this.measure(); this.fit(!this.firstFit); this.firstFit = true;
    }
    cardPicture(cv, role) {
      const A = this.tex.unit[role], g = cv.getContext('2d'); if (!A) return;
      try {
        if (A.cardTex) { const img = A.cardTex.source.resource, k = Math.min(cv.width / img.width, cv.height / img.height) * 1.08; g.clearRect(0, 0, cv.width, cv.height); g.imageSmoothingQuality = 'high'; g.drawImage(img, (cv.width - img.width * k) / 2, cv.height - img.height * k, img.width * k, img.height * k); return; }
        if (!A.frames) return;
        const t = (A.frames.idle || A.frames.front)[0], f = t.frame, k = Math.min(cv.width / f.width, cv.height / f.height) * 1.12;
        g.imageSmoothingQuality = 'high'; g.drawImage(t.source.resource, f.x, f.y, f.width, f.height, (cv.width - f.width * k) / 2, cv.height - f.height * k + (1 - A.ay) * f.height * k - 2, f.width * k, f.height * k);
      } catch (e) { /* a card without its picture still has its mark and its number */ }
    }
    refreshCard(role) { const btn = this.el && this.el.bar && this.el.bar.querySelector(`.bv-unit[data-role="${role}"] canvas`); if (btn) this.cardPicture(btn, role); }
    select(role) {
      this.sel = role;
      if (!this.el.bar) return;
      for (const btn of this.el.bar.querySelectorAll('.bv-unit')) btn.setAttribute('aria-pressed', String(btn.dataset.role === role));
      const pick = this.el.bar.querySelector('.bv-pick'); if (pick && role) pick.innerHTML = `<b>${esc(this.unitName(role))}</b><span>Level ${this.battle.levels[role] || 1}</span>`;
    }
    refreshBar() {
      const b = this.battle, bar = this.el && this.el.bar; if (!bar || !this.order) return;
      for (const btn of bar.querySelectorAll('.bv-unit')) {
        const r = btn.dataset.role, H = b.heroes[r];
        if (H) {
          const u = H.u >= 0 ? b.U[H.u] : null, state = !u ? 'ready' : !u.alive ? 'down' : H.fired ? 'used' : 'ability';
          if (btn.dataset.state !== state) { btn.dataset.state = state; btn.disabled = state === 'down' || state === 'used'; if (state === 'ability') btn.setAttribute('aria-label', (this.world.heroes && this.world.heroes[r] && this.world.heroes[r].abilityName) || H.ability); }
        } else {
          const n = b.pool[r] || 0, t = btn.querySelector('.bv-n'); if (t.textContent !== 'x' + n) t.textContent = 'x' + n;
          btn.disabled = n <= 0; btn.dataset.state = n > 0 ? 'ready' : 'out';
        }
      }
      if (this.sel && !this.left(this.sel) && !(b.heroes[this.sel] && b.heroes[this.sel].u >= 0)) { const next = this.order.find(r => this.left(r) > 0); if (next) this.select(next); }
    }
    hud() {
      if (this.mode === 'edit' || this.mode === 'demo') return;
      const b = this.battle, el = this.el;
      let label, ticks;
      if (b.start < 0) { label = this.word('scout', 'Scout'); ticks = this.B.rules.SCOUT_TICKS - b.t; } else { label = b.over ? this.word('battle', 'Battle') : 'Time left'; ticks = this.B.rules.FIGHT_TICKS - (b.t - b.start); }
      const text = mmss(ticks);
      if (text !== this.clockText) {
        this.clockText = text; el.clock.textContent = text;
        const low = b.start >= 0 && ticks <= 300 && !b.over; el.clock.parentNode.classList.toggle('low', low);
        if (low && ticks <= 100 && ticks > 0 && this.mode === 'fight') cue('tick');
      }
      if (label !== this.clockLabel) { this.clockLabel = label; el.clockLabel.textContent = label; }
      if (this.phase !== b.phase) { if (this.phase === 'scout' && b.phase === 'fight' && !this.firstDrop && this.mode === 'fight') { this.banner(esc(this.word('battle', 'Battle')) + '!', 'go', 900); this.hint('', 0); } this.phase = b.phase; this.root.dataset.phase = b.phase; if (b.phase === 'fight') this.showFf(); }
      // the percent follows what has been seen to fall, not what the core already knows
      let down = 0; for (const v of this.S) if (!v.alive && v.fall < 0 && b.S[v.i].counts) down++; else if (v.fall >= 0 && b.S[v.i].counts) down++;
      const pct = b.over && this.resultShown ? Math.floor(b.down * 100 / b.total) : Math.floor(down * 100 / b.total);
      if (el.goals && el.goals.length) { const hub = this.hubView || (this.hubView = this.S.find(v => v.id === 'hub')), g = (pct >= 50 ? 1 : 0) | (hub && !hub.alive ? 2 : 0) | (pct >= 100 ? 4 : 0); if (g !== this.shownGoals) { this.shownGoals = g; el.goals.forEach((n, i) => n.classList.toggle('on', !!(g & (1 << i)))); } }
      if (pct !== this.shownPct) { this.shownPct = pct; el.pct.textContent = pct + '%'; el.pct.classList.remove('bump'); void el.pct.offsetWidth; el.pct.classList.add('bump'); }
      if (el.track) { const f = b.start < 0 ? 0 : clamp((b.t - b.start) / this.B.rules.FIGHT_TICKS, 0, 1); if (Math.abs(f - (this.trackF || 0)) > 0.002 || b.over) { this.trackF = f; el.track.style.transform = `scaleX(${b.over ? 1 : f})`; } }
      if (this.el.bar && this.vt - (this.heroAt || 0) > 200) {   // the heroes' cards: health, and how long an ability still holds
        this.heroAt = this.vt;
        for (const h of Object.keys(b.heroes)) { const H = b.heroes[h]; if (!H.has || H.u < 0) continue; const u = b.U[H.u], btn = this.el.bar.querySelector(`.bv-unit[data-role="${h}"]`); if (!btn) continue; const i = btn.querySelector('.bv-hp i'); if (i) i.style.transform = `scaleX(${clamp(u.hp / u.max, 0, 1)})`; const st = !u.alive ? 'down' : H.fired ? 'used' : 'ability'; if (btn.dataset.state !== st) this.refreshBar(); }
      }
    }
    hint(text, ms) { const h = this.el && this.el.hint; if (!h) return; clearTimeout(this.hintT); h.textContent = text || ''; h.classList.toggle('on', !!text); if (text && ms) this.hintT = setTimeout(() => h.classList.remove('on'), ms); }
    banner(html, kind, ms) { const n = this.el && this.el.banner; if (!n) return; clearTimeout(this.bannerT); n.innerHTML = html; n.dataset.kind = kind; n.classList.remove('on'); void n.offsetWidth; n.classList.add('on'); this.bannerT = setTimeout(() => n.classList.remove('on'), ms); }

    // ------------------------------------------------------------ buttons and keys
    onClick(e) {
      const btn = e.target.closest('[data-bv]'); if (!btn || btn.disabled) return;
      const b = this.battle;
      switch (btn.dataset.bv) {
        case 'unit': { const r = btn.dataset.role, H = b.heroes[r]; cue('ui'); if (H && H.u >= 0) { if (!this.fire(r)) this.hint('', 0); } else { this.select(r); if (this.coachStep === 1) this.coach(2); } break; }
        case 'help': cue('ui'); if (this.coachStep) this.coach(0); else this.startCoach(true); break;
        case 'coach-skip': case 'coach-done': if (performance.now() - (this.coachAt || 0) < 450) break; cue('ui'); this.coachDone(); break;   // a touch's own click must not press a button that has only just come up under the finger
        case 'legend': { cue('ui'); this.hideChip(); const on = this.el.legend.hidden; this.el.legend.hidden = !on; btn.setAttribute('aria-pressed', String(on)); break; }
        case 'centre': cue('ui'); this.recentre(); break;
        case 'follow': cue('ui'); this.setFollow(!this.follow); break;
        case 'ff': if (this.mode !== 'fight' || b.over) break; cue('ui'); this.setFf(this.speed === 1 ? 2 : this.speed === 2 ? 4 : 1); break;
        case 'train': { cue('ui'); this.close(); setTimeout(() => { try { if (typeof BattlePanel !== 'undefined') BattlePanel.open('army'); } catch (x) { /* the panel is the game's own */ } }, 80); break; }
        case 'replay': { cue('ui'); const o = this.o, cmds = this.commands.slice(); this.close(); setTimeout(() => open(Object.assign({}, o, { mode: 'replay', commands: cmds, onEnd: null, onClose: null, speed: 2 })), 120); break; }
        case 'attack': if (typeof this.o.again === 'function') { const again = this.o.again; cue('ui'); this.close(); setTimeout(() => { try { again(); } catch (x) { /* the caller's own */ } }, 80); break; }   /*col:again*/ // a fight the game set (a colony garrison) goes back where it came from
          { cue('ui'); this.close(); setTimeout(() => { try { if (typeof BattlePanel !== 'undefined') { BattlePanel.open('attack'); setTimeout(() => { const q = document.querySelector('#panel [data-act="find"], #panel [data-act="next"]'); if (q && typeof Battle !== 'undefined' && !Battle.match) q.click(); }, 260); } } catch (x) { /* the panel is the game's own */ } }, 80); break; }
        case 'end': if (b.over) break; cue('ui'); this.confirming = true; this.el.confirm.hidden = false; this.el.confirm.querySelector('.bv-q').textContent = b.start < 0 ? 'Leave without a fight?' : `End the battle now? You keep the ${String(this.word('stars', 'stars')).toLowerCase()} you have won.`; this.el.confirm.querySelector('[data-bv="quit"]').textContent = this.word('surrender', 'End Battle'); this.el.confirm.querySelector('[data-bv="stay"]').focus(); break;
        case 'stay': cue('ui'); this.confirming = false; this.el.confirm.hidden = true; break;
        case 'quit': this.confirming = false; this.el.confirm.hidden = true; this.end(); break;
        case 'pause': this.setPaused(!this.paused); break;
        case 'speed': this.speed = clamp(Number(btn.dataset.n) || 1, 1, 4); for (const x of this.root.querySelectorAll('.bv-speed')) x.setAttribute('aria-pressed', String(Number(x.dataset.n) === this.speed)); if (this.paused) this.setPaused(false); cue('ui'); break;
        case 'again': cue('ui'); this.restart(); break;
        case 'retry': cue('ui'); this.retry(); break;
        case 'close': case 'home': cue('ui'); this.close(); break;
      }
    }
    setPaused(p) { this.paused = !!p; const btn = this.root.querySelector('[data-bv="pause"]'); if (btn) { btn.innerHTML = this.paused ? SVG.play : SVG.pause; btn.setAttribute('aria-label', this.paused ? 'Play' : 'Pause'); } this.root.classList.toggle('bv-paused', this.paused); }
    onKey(e) {
      if (this.dead || e.defaultPrevented) return;
      const used = () => { e.preventDefault(); e.stopPropagation(); };
      if (e.key === 'Escape' && this.mode === 'edit') { used(); if (typeof this.o.onEscape === 'function' && this.o.onEscape() === true) return; this.close(); }
      else if (e.key === 'Escape') { used(); if (this.confirming) { this.confirming = false; this.el.confirm.hidden = true; } else if (this.mode === 'replay' || this.battle.over || this.broken) this.close(); else { const end = this.root.querySelector('[data-bv="end"]'); if (end) end.click(); } }
      else if (e.key === ' ' && this.mode === 'replay' && !/^(BUTTON|INPUT)$/.test(e.target.tagName || '')) { used(); this.setPaused(!this.paused); }
      else if (this.mode === 'fight' && /^[1-9]$/.test(e.key) && this.order && this.order[e.key - 1] && !e.ctrlKey && !e.metaKey && !e.altKey) { used(); const btn = this.el.bar.querySelector(`.bv-unit[data-role="${this.order[e.key - 1]}"]`); if (btn) btn.click(); }
    }
    onVisibility() {
      clearInterval(this.awayT); this.awayT = null;
      const run = () => { if (this.dead || !this.ready) return; const now = performance.now(), dt = now - this.last; this.last = now; this.advance(dt, true); };
      if (document.hidden) { this.hold = null; this.ptr.clear(); if (this.mode === 'fight' && !this.battle.over) this.awayT = setInterval(run, 500); }
      else if (this.mode === 'fight') run(); else this.last = performance.now();
    }

    // ------------------------------------------------------------ the end
    finish() {
      if (this.ended || this.mode === 'demo') return;         // (a demo that is won stands as it is until its loop comes round)
      this.ended = true; this.hold = null; this.confirming = false; if (this.el.confirm) this.el.confirm.hidden = true;
      this.hint('', 0); this.root.dataset.phase = 'over'; this.coach(0); this.hideChip();
      this.result = this.B.result(this.battle);
      this.callEnd();
      clearTimeout(this.resultT); this.resultT = setTimeout(() => this.showResult(), document.hidden ? 0 : 1400);
    }
    callEnd() {
      if (this.endCalled) return;
      this.endCalled = true;
      let back; try { back = typeof this.o.onEnd === 'function' ? this.o.onEnd(this.result || this.B.result(this.battle), this.commands.slice()) : undefined; } catch (e) { try { console.warn('[battle-view] onEnd', e); } catch (x) { /* no console */ } }
      this.waiting = this.mode === 'fight' && back != null && typeof back.then === 'function';
      if (back != null && this.mode === 'fight') Promise.resolve(back).then(o => { this.waiting = false; this.setOutcome(o && typeof o === 'object' ? o : {}); }, () => { this.waiting = false; this.setOutcome({ note: 'The result could not be sent. It will be sent again when you are back.' }); });
    }
    showResult() {
      if (this.dead || this.resultShown || !this.el) return;
      this.resultShown = true;
      const r = this.result, replay = this.mode === 'replay', win = r.stars >= 1, W = this.words;
      const title = replay ? (W.replay || 'Replay') : win ? (W.victory || 'Victory') : (W.defeat || 'Defeat');
      this.el.result.innerHTML = `<div class="bv-card bv-res" data-win="${win ? 1 : 0}" data-replay="${replay ? 1 : 0}"><div class="bv-res-rays" aria-hidden="true"></div>` +
        `<div class="bv-res-ribbon"><h2 class="bv-res-title" data-text="${esc(title)}">${esc(title)}</h2><i class="bv-res-shine" aria-hidden="true"></i></div>` +
        (this.reduced ? '' : `<div class="bv-res-sparks" aria-hidden="true">${Array.from({ length: 14 }, (_, i) => `<i style="--a:${Math.round(i * 360 / 14 + (Math.random() * 16 - 8))}deg;--d:${(70 + Math.random() * 90).toFixed(0)}px;--t:${(0.05 + Math.random() * 0.35).toFixed(2)}s"></i>`).join('')}</div>`) +
        (!replay && this.hasBattleArt(win ? 'x_emblem_victory' : 'x_emblem_defeat') ? `<img class="bv-res-emblem" alt="" src="${esc(this.packUrl('battle', win ? 'x_emblem_victory' : 'x_emblem_defeat', 256))}">` : '') +
        `<div class="bv-stars bv-res-stars" role="img" aria-label="${r.stars} of 3 ${esc(W.stars || 'Stars')}">${[0, 1, 2].map(() => `<i>${SVG.star}</i>`).join('')}</div>` +
        `<div class="bv-res-pct"><b class="num">0%</b><span>destroyed</span></div>` +
        `<ul class="bv-res-why">${[[r.pct >= 50, 'Half the ' + this.place + ' destroyed'], [!!r.hubDown, (W.townCentre || 'Town centre') + ' destroyed'], [r.pct >= 100, 'Everything destroyed']].map(g => `<li data-on="${g[0] ? 1 : 0}">${g[0] ? SVG.tick : SVG.close}<span>${esc(g[1])}</span></li>`).join('')}</ul>` +
        `<div class="bv-res-rows"></div><p class="bv-res-note"></p>` +
        `<div class="bv-row bv-res-acts">${replay ? `<button type="button" class="bv-btn bv-ghost" data-bv="again">${SVG.again}<span>${esc(W.replay || 'Watch Again')}</span></button>` : (this.commands.some(c => c.kind === 'drop') ? `<button type="button" class="bv-btn bv-ghost" data-bv="replay">${SVG.play}<span>Watch replay</span></button>` : '') + `<button type="button" class="bv-btn bv-ghost" data-bv="attack">${SVG.flag}<span>${esc(this.o.againLabel || 'Attack again')}</span></button>`}<button type="button" class="bv-btn bv-primary" data-bv="home">${replay ? 'Close' : 'Return Home'}</button></div></div>`;
      this.el.result.dataset.win = win && !replay ? '1' : '0';
      // a win rains confetti in the team's colour and gold (CSS only; none when motion is reduced)
      if (win && !replay && !this.reduced) {
        const cols = [this.team, '#FFD23F', '#FFFFFF', '#5CD6FF', '#7CFF8A', '#FF7AB6'], bits = [];
        for (let i = 0; i < 46; i++) bits.push(`<i style="left:${(Math.random() * 100).toFixed(1)}%;background:${cols[i % cols.length]};animation-delay:${(Math.random() * 1.4).toFixed(2)}s;animation-duration:${(2.2 + Math.random() * 1.8).toFixed(2)}s;--r:${Math.round(Math.random() * 720 - 360)}deg;--x:${Math.round(Math.random() * 120 - 60)}px"></i>`);
        this.el.result.insertAdjacentHTML('afterbegin', `<div class="bv-confetti" aria-hidden="true">${bits.join('')}</div>`);
      }
      this.el.result.hidden = false;
      const stars = [...this.el.result.querySelectorAll('.bv-res-stars i')], pct = this.el.result.querySelector('.bv-res-pct b');
      if (!replay) cue(win ? 'win' : 'lose');
      this.resT = [];
      for (let i = 0; i < r.stars; i++) this.resT.push(setTimeout(() => { if (stars[i].isConnected) { stars[i].classList.add('on'); cue('star', i + 1); } }, 520 + i * 420));
      const t0 = performance.now(), count = () => { if (this.dead || !pct.isConnected) return; const p = clamp((performance.now() - t0 - 300) / 900, 0, 1); pct.textContent = Math.round(r.pct * ease(p)) + '%'; if (p < 1) requestAnimationFrame(count); };
      count();
      this.paintOutcome();
      const home = this.el.result.querySelector('[data-bv="home"]'); if (home) home.focus({ preventScroll: true });
    }
    setOutcome(o) { this.outcome = Object.assign(this.outcome || {}, o || {}); this.paintOutcome(); }
    paintOutcome() {
      if (!this.resultShown || !this.el || this.mode === 'replay') return;
      const o = this.outcome, rows = this.el.result.querySelector('.bv-res-rows'), note = this.el.result.querySelector('.bv-res-note'); if (!rows) return;
      if (!o) { rows.innerHTML = this.waiting ? `<div class="bv-res-wait">Counting the ${esc(String(this.word('loot', 'spoils')).toLowerCase())}</div>` : ''; return; }
      const W = this.words, out = [], sign = n => (n > 0 ? '+' : n < 0 ? '−' : '') + number(Math.abs(n));
      if (typeof o.trophies === 'number') out.push(`<div class="bv-res-row" data-k="trophies" data-up="${o.trophies >= 0 ? 1 : 0}">${SVG.trophy}<span>${esc(W.trophies || 'Trophies')}</span><b class="num">${sign(o.trophies)}</b>${typeof o.trophiesNow === 'number' ? `<small class="num">now ${number(o.trophiesNow)}</small>` : ''}</div>`);
      const L = o.loot || {};
      if (o.moneyText || L.money > 0) out.push(`<div class="bv-res-row" data-k="money" data-up="1">${SVG.coin}<span>${esc(W.loot || 'Loot')}</span><b class="num">${esc(o.moneyText || '+' + number(L.money))}</b></div>`);
      if (L.medals > 0) out.push(`<div class="bv-res-row" data-k="medals" data-up="1">${SVG.medal}<span>${esc(W.medals || 'Medals')}</span><b class="num">+${number(L.medals)}</b>${o.streak >= 2 ? `<small class="num">${number(o.streak)} in a row</small>` : ''}</div>`);
      if (o.league) out.push(`<div class="bv-res-row" data-k="league" data-up="1">${SVG.flag}<span>${esc(W.league || 'League')}</span><b>${esc(o.league)}</b>${o.promoted ? '<small>Promoted</small>' : ''}</div>`);
      const was = rows.dataset.sig, sig = out.join('');
      rows.innerHTML = sig; rows.dataset.sig = sig;
      if (note) note.textContent = o.note || '';
      if (was !== sig) this.countUp(rows);
    }
    // the rewards count up from nothing, one row after another, and land on their own words exactly (a ping on each)
    countUp(rows) {
      if (this.reduced) return;
      [...rows.querySelectorAll('.bv-res-row b.num')].forEach((b, i) => {
        const text = b.textContent, m = /^([+−-]?)([\d,]+)$/.exec(text); if (!m) return;
        const n = Number(m[2].replace(/,/g, '')); if (!(n > 0)) return;
        const t0 = performance.now() + 350 + i * 260, dur = Math.min(1100, 500 + n * 2);
        b.textContent = m[1] + '0'; b.classList.add('bv-counting');
        const step = () => {
          if (this.dead || !b.isConnected) return;
          const p = clamp((performance.now() - t0) / dur, 0, 1);
          if (p >= 1) { b.textContent = text; b.classList.remove('bv-counting'); b.classList.add('bv-landed'); if (i < 3) cue('ui'); return; }
          b.textContent = m[1] + number(Math.round(n * ease(p))); requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      });
    }
    // a replay, or a demo, from the top
    restart() {
      if ((this.mode !== 'replay' && this.mode !== 'demo') || this.dead || !this.ready) return;
      clearTimeout(this.resultT); for (const t of this.resT || []) clearTimeout(t);
      if (this.el.result) { this.el.result.hidden = true; this.el.result.innerHTML = ''; } this.resultShown = false; this.result = null;
      for (const v of this.U) if (v && !v.gone) this.freeUnit(v);
      this.U = []; this.timers.length = 0;
      for (const p of this.parts) p.sp.destroy(); this.parts.length = 0;
      for (const s of this.shots) for (const k of ['sp', 'sh', 'st']) if (s[k]) s[k].destroy(); this.shots.length = 0;
      this.newBattle();
      for (const s of this.el.stars) s.classList.remove('on');
      for (const v of this.S) v.art0 = v.art;
      const arts = this.S.map(v => v.art);
      this.buildStructures();
      this.S.forEach((v, i) => { if (arts[i]) { v.art = arts[i]; v.real = true; this.dress(v); } });
      for (const c of this.L.decal.removeChildren()) c.destroy();
      for (const c of this.L.scar.removeChildren()) c.destroy(); this.scars = null; this.scarIn = [];
      this.phase = null; this.setPaused(false);
    }

    close() { if (this.sheet && glob.overlays && document.body.getAttribute('data-sheet') === 'battle') glob.overlays.closeSheet(); else this.shutdown(); }
    // Everything let go: called when the sheet closes (however it closes) and by close(). A fight that is still on is
    // ended first, with the stars as they stand, and reported: closing the screen is End Battle.
    shutdown() {
      if (this.dead) return;
      const b = this.battle;
      if (this.mode === 'fight' && b && !b.over) { const cmd = { t: b.t, kind: 'end' }; if (this.B.command(b, cmd)) this.commands.push(cmd); }
      if (b && this.mode !== 'edit' && this.mode !== 'demo') { this.result = this.B.result(b); this.callEnd(); }
      this.dead = true;
      cancelAnimationFrame(this.raf); clearInterval(this.awayT); clearTimeout(this.resultT); clearTimeout(this.hintT); clearTimeout(this.bannerT); clearTimeout(this.coachT); for (const t of this.resT || []) clearTimeout(t);
      for (const [t, type, fn, opt] of this.listeners) t.removeEventListener(type, fn, opt);
      this.listeners = []; if (this.ro) this.ro.disconnect(); if (this.io) this.io.disconnect();
      this.freeScene();
      if (this.town) { try { this.town.start(); } catch (e) { /* the town's own loop will say */ } this.town = null; }
      if (this.host) this.host.remove(); else if (this.root) this.root.remove();
      else if (this.sheet && glob.overlays && document.body.getAttribute('data-sheet') === 'battle') { this.sheet = false; glob.overlays.closeSheet(); }
      if (this.el && this.el.canvas) { this.el.canvas.width = this.el.canvas.height = 0; }
      this.el = null;
      if (current === this) current = null;
      if (demo === this) demo = null;
      if (typeof this.o.onClose === 'function') { try { this.o.onClose(this.result); } catch (e) { /* the caller's own */ } }
    }
  }

  // ---------------------------------------------------------------- the seam
  const BattleViewDebug = { speed: 1 };                      // tools only: a fight played faster than life, through the same code
  function open(o) {
    if (!o || typeof o !== 'object' || !globalThis.BattleCore || typeof PIXI === 'undefined' || typeof BattlePieces === 'undefined') return false;
    if (o.mode === 'demo') return openDemo(o);
    if (demo) demo.shutdown();                               // a real view never shares the screen with a demo
    if (current) current.close();
    let v;
    try { v = new View(o); } catch (e) { try { console.warn('[battle-view] open', e); } catch (x) { /* no console */ } return false; }
    if (!v.root) return false;                               // a notice that must be answered held the sheet back
    current = v;
    v.start();
    return true;
  }
  // A troop demo (BATTLES.md, the troop info sheet): o = { mode: 'demo', host, base, army, seed, commands, loop (ticks), world,
  // onReady(view), onFail() }. Gives back the view, whose close() lets everything go, or false when it may not or cannot
  // play: a real fight, replay or editor is open or about to open, or less motion was asked for. One demo at a time.
  function openDemo(o) {
    if (!o.host || !o.host.appendChild || current || glob.reduced) return false;
    if (typeof Battle !== 'undefined' && Battle && Battle.fighting) return false;
    if (demo) demo.shutdown();
    let v; try { v = new View(o); } catch (e) { try { console.warn('[battle-view] demo', e); } catch (x) { /* no console */ } return false; }
    demo = v; v.start();
    return v;
  }
  return {
    open,
    get demo() { return demo; },                             // the troop demo that is playing, for its owner and the tools
    close() { if (current) current.close(); },
    // What the battle paid, when the caller knows it (the server's answer). The same as returning it, or a promise of it, from onEnd.
    showOutcome(o) { if (current) current.setOutcome(o); },
    get view() { return current; },
    debug: BattleViewDebug,
  };
})();
if (typeof window !== 'undefined') window.BattleView = BattleView;
