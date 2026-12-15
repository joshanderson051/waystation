// ============================================================
// BUILD THE AGES — battle-pieces.js: the drawn stand-ins for the defence pieces (BATTLES.md "Fight screen as built").
// A world whose battle pictures are not in its art pack yet shows these instead, and shows the same ones everywhere:
// in the town (engine/battle-town.js), on thumbnails, on the Defences cards and in the fight (ui/battle-view.js).
// One painter, plain 2D canvas, no other file needed, so the fight screen's dev page can load it alone.
//
//   BattlePieces.draw(id, lvl, colour, mask, scale) -> { cv, ax, ay }
//     id      wall | tower | artillery | trap | guard
//     lvl     1 timber, 2 stone, 3 dressed stone with a band in `colour`
//     colour  the owner's colour (#rrggbb): flags, shields, the band
//     mask    walls only: which neighbouring cells also hold wall (1 the row above, 2 the column after, 4 the row
//             below, 8 the column before), so lengths of wall join into one rampart
//     scale   canvas px per world px (a cell is a diamond 66 by 50 world px)
//   The anchor (ax, ay) is the centre of the piece's cell, as a fraction of the canvas.
//   BattlePieces.card(id, lvl, colour, size) -> a square canvas with the piece filling it, for cards.
//
// Loaded only in a world built with battles on. Exports (global): BattlePieces
// ============================================================
'use strict';

const BattlePieces = (() => {
  const TAU = Math.PI * 2, HW = 33, RATIO = 0.76, HH = HW * RATIO;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  function rgb(hex) { const h = String(hex || '#888').replace('#', ''); const n = parseInt(h.length === 3 ? h.replace(/./g, '$&$&') : h.slice(0, 6), 16) || 0; return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
  const hex = (r, g, b) => '#' + [r, g, b].map(v => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');
  function mix(a, b, t) { const p = rgb(a), q = rgb(b); return hex(p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t); }
  const lighten = (c, t) => mix(c, '#ffffff', t), darken = (c, t) => mix(c, '#000000', t);
  const EDGE = 'rgba(45,28,12,.55)';

  // One painter for everything built from blocks: grid units are cells from the piece's own centre, z is world px up.
  function Blocks(g, ox, oy, s, edge) {   /*ps*/ // edge: the outline colour (Port Solace's space set draws a cold one)
    const P = (x, y, z) => [ox + (x - y) * HW * s, oy + (x + y) * HH * s - (z || 0) * s];
    const face = (pts, fill, line) => { g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.closePath(); g.fillStyle = fill; g.fill(); if (line !== false) { g.lineWidth = Math.max(1, 0.5 * s); g.strokeStyle = line || edge || EDGE; g.lineJoin = 'round'; g.stroke(); } };
    const api = {
      P, face,
      // a box on the footprint [x0,x1] x [y0,y1] from z0 up to z1; m = { top, left, right } (left faces +y, right faces +x)
      box(x0, y0, x1, y1, z0, z1, m, lines) {
        face([P(x0, y1, z0), P(x1, y1, z0), P(x1, y1, z1), P(x0, y1, z1)], m.left);
        face([P(x1, y0, z0), P(x1, y1, z0), P(x1, y1, z1), P(x1, y0, z1)], m.right);
        face([P(x0, y0, z1), P(x1, y0, z1), P(x1, y1, z1), P(x0, y1, z1)], m.top);
        if (lines) {                                         // courses of stone, or the joints between planks
          g.save(); g.lineWidth = Math.max(1, 0.35 * s); g.strokeStyle = m.joint || 'rgba(45,28,12,.2)';
          const n = Math.max(1, Math.round((z1 - z0) / lines));
          for (let i = 1; i < n; i++) { const z = z0 + (z1 - z0) * i / n; const a = P(x0, y1, z), b = P(x1, y1, z), c = P(x1, y0, z); g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.lineTo(c[0], c[1]); g.stroke(); }
          g.restore();
        }
        return api;
      },
      // a four-sided roof to a point over the same footprint
      spire(x0, y0, x1, y1, z0, z1, m) { const a = P((x0 + x1) / 2, (y0 + y1) / 2, z1); face([P(x0, y1, z0), P(x1, y1, z0), a], m.left); face([P(x1, y0, z0), P(x1, y1, z0), a], m.right); return api; },
      // a pitched roof with its ridge along x
      gable(x0, y0, x1, y1, z0, z1, m) { const ym = (y0 + y1) / 2; face([P(x0, y1, z0), P(x1, y1, z0), P(x1, ym, z1), P(x0, ym, z1)], m.left); face([P(x1, y0, z0), P(x1, y1, z0), P(x1, ym, z1)], m.right); return api; },
      pole(x, y, z0, z1, colour, w) { const a = P(x, y, z0), b = P(x, y, z1); g.lineCap = 'round'; g.strokeStyle = 'rgba(45,28,12,.75)'; g.lineWidth = (w || 1.6) * s + s * 0.8; g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke(); g.strokeStyle = colour; g.lineWidth = (w || 1.6) * s; g.stroke(); return api; },
      flag(x, y, z, colour, len) { const a = P(x, y, z), l = (len || 9) * s; g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(a[0] + l, a[1] + l * 0.28); g.lineTo(a[0] + l * 0.15, a[1] + l * 0.62); g.lineTo(a[0], a[1] + l * 0.6); g.closePath(); g.fillStyle = colour; g.fill(); g.lineWidth = Math.max(1, 0.5 * s); g.strokeStyle = 'rgba(45,28,12,.7)'; g.stroke(); return api; },
      beam(a, b, colour, w) { const p = P(a[0], a[1], a[2]), q = P(b[0], b[1], b[2]); g.lineCap = 'round'; g.strokeStyle = 'rgba(45,28,12,.8)'; g.lineWidth = w * s + s; g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(q[0], q[1]); g.stroke(); g.strokeStyle = colour; g.lineWidth = w * s; g.stroke(); return api; },
      ball(x, y, z, r, colour) { const p = P(x, y, z); const gr = g.createRadialGradient(p[0] - r * s * 0.3, p[1] - r * s * 0.35, r * s * 0.1, p[0], p[1], r * s); gr.addColorStop(0, lighten(colour, 0.45)); gr.addColorStop(1, darken(colour, 0.25)); g.beginPath(); g.arc(p[0], p[1], r * s, 0, TAU); g.fillStyle = gr; g.fill(); g.lineWidth = Math.max(1, 0.5 * s); g.strokeStyle = 'rgba(45,28,12,.7)'; g.stroke(); return api; },
      // a soft shadow on the ground under a footprint of this half size
      ground(r, a) { const p = P(0.04, 0.04, 0); g.save(); g.translate(p[0], p[1]); g.scale(1, RATIO); const gr = g.createRadialGradient(0, 0, 0, 0, 0, r * 1.5 * HW * s); gr.addColorStop(0, `rgba(24,16,6,${a || 0.34})`); gr.addColorStop(0.6, `rgba(24,16,6,${(a || 0.34) * 0.6})`); gr.addColorStop(1, 'rgba(24,16,6,0)'); g.fillStyle = gr; g.beginPath(); g.arc(0, 0, r * 1.5 * HW * s, 0, TAU); g.fill(); g.restore(); return api; },
    };
    return api;
  }
  const MAT = [   // by level: timber, stone, dressed stone
    { top: '#D9B078', left: '#B98A50', right: '#8F6534', joint: 'rgba(70,40,12,.26)' },
    { top: '#D6CEBB', left: '#B6AB94', right: '#8C816B', joint: 'rgba(60,50,35,.24)' },
    { top: '#ECE3CE', left: '#D0C4A8', right: '#A2967C', joint: 'rgba(70,60,40,.2)' },
  ];
  const ROOF = { top: '#D9683E', left: '#C4532F', right: '#9C3D22' }, THATCH = { top: '#C9A85A', left: '#B08E44', right: '#8A6C30' }, TIMBER = { top: '#B98850', left: '#9A6C3A', right: '#7A5128', joint: 'rgba(60,34,10,.3)' }, IRON = '#4A4E57';
  const tone = (m, k) => ({ top: k < 0 ? darken(m.top, -k) : lighten(m.top, k), left: k < 0 ? darken(m.left, -k) : lighten(m.left, k), right: k < 0 ? darken(m.right, -k) : lighten(m.right, k), joint: m.joint });

  // ---------------------------------------------------------------- Port Solace: the space set (BATTLE.style 'space')
  // The same five pieces as station hardware, each on a deck plate of its own (a piece stands on an open cell of the plot,
  // which has no deck under it): a blast barrier of steel panels (hazard stripes, then a light strip, then dark armour
  // with an energy screen and a band in `colour`), a pulse turret, a railgun battery, a proximity mine and a security
  // post. The switch is this one function; everything else in the file is shared with Build the Ages.
  const SPACE_EDGE = 'rgba(8,14,24,.62)';
  const SMAT = [   // by level: bare steel, blue-grey alloy, dark armour
    { top: '#AEB8C4', left: '#8793A2', right: '#5F6A79', joint: 'rgba(10,18,30,.24)' },
    { top: '#8EA3BE', left: '#6A809E', right: '#4A5D78', joint: 'rgba(10,18,30,.26)' },
    { top: '#5E6878', left: '#454E5C', right: '#2E3540', joint: 'rgba(120,200,255,.22)' },
  ];
  const PAD = { top: '#3E4A5A', left: '#2A333F', right: '#1C232C', joint: 'rgba(120,150,190,.25)' };
  const GLOW = '#5FE3FF', HAZ = '#FFC23A', RED = '#FF4A3D', BLUE = '#3FA8FF';
  const isSpace = () => typeof BATTLE !== 'undefined' && !!BATTLE && BATTLE.style === 'space';
  function drawSpace(id, lvl, colour, mask, scale) {
    const s = scale || 3, w = Math.ceil(2 * HW * s + 8 * s), h = Math.ceil(130 * s), cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const g = cv.getContext('2d'), ox = w / 2, oy = h - HH * s - 4 * s, B = Blocks(g, ox, oy, s, SPACE_EDGE), m = SMAT[lvl - 1], Z = 3;
    const band = (x0, y0, x1, y1, za, zb, c) => { B.face([B.P(x0, y1, za), B.P(x1, y1, za), B.P(x1, y1, zb), B.P(x0, y1, zb)], c, false); B.face([B.P(x1, y0, za), B.P(x1, y1, za), B.P(x1, y1, zb), B.P(x1, y0, zb)], darken(c, 0.25), false); };
    const light = (x, y, z, c, r) => { const p = B.P(x, y, z), rr = (r || 1.6) * s; const gr = g.createRadialGradient(p[0], p[1], 0, p[0], p[1], rr * 3); gr.addColorStop(0, c); gr.addColorStop(0.35, c); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.globalAlpha = 0.55; g.fillStyle = gr; g.beginPath(); g.arc(p[0], p[1], rr * 3, 0, TAU); g.fill(); g.globalAlpha = 1; g.fillStyle = lighten(c, 0.5); g.beginPath(); g.arc(p[0], p[1], rr * 0.75, 0, TAU); g.fill(); };
    const antenna = (x, y, z0, z1) => { B.pole(x, y, z0, z1, '#8D99A8', 0.9); light(x, y, z1, colour, 1.4); };
    // the deck plate the piece stands on (a trap lies flush with it and is drawn without one)
    if (id !== 'trap') {
      const q = 0.47; B.box(-q, -q, q, q, 0, Z, PAD);
      g.save(); g.lineWidth = Math.max(1, 0.4 * s); g.strokeStyle = 'rgba(150,180,220,.22)';
      for (const k of [-0.16, 0.16]) { const a = B.P(k, -q, Z), b = B.P(k, q, Z), c = B.P(-q, k, Z), d = B.P(q, k, Z); g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.moveTo(c[0], c[1]); g.lineTo(d[0], d[1]); g.stroke(); }
      g.restore();
      if (id !== 'wall') for (const [x, y] of [[-q + 0.05, q - 0.05], [q - 0.05, q - 0.05], [q - 0.05, -q + 0.05]]) light(x, y, Z, GLOW, 0.7);
    }
    if (id === 'wall') {
      // steel panels along each arm toward a neighbour; a post where the barrier ends, turns or stands alone
      const z = Z + [10, 14, 18][lvl - 1], t = 0.13;
      const arm = (dx, dy) => {
        const x0 = dx < 0 ? -0.5 : dx > 0 ? 0 : -t, x1 = dx < 0 ? 0 : dx > 0 ? 0.5 : t, y0 = dy < 0 ? -0.5 : dy > 0 ? 0 : -t, y1 = dy < 0 ? 0 : dy > 0 ? 0.5 : t;
        B.box(x0, y0, x1, y1, Z, z, m, 5);
        if (lvl === 1) band(x0, y0, x1, y1, z - 3.2, z - 1.2, HAZ);
        if (lvl === 2) band(x0, y0, x1, y1, z - 6, z - 5, GLOW);
        if (lvl === 3) { band(x0, y0, x1, y1, z - 8, z - 5, colour); B.box(x0, y0, x1, y1, z, z + 1.2, { top: lighten(GLOW, 0.4), left: GLOW, right: darken(GLOW, 0.2) }); }
      };
      const n = (mask & 1 ? 1 : 0) + (mask & 2 ? 1 : 0) + (mask & 4 ? 1 : 0) + (mask & 8 ? 1 : 0), straight = mask === 5 || mask === 10;
      if (mask & 1) arm(0, -1); if (mask & 8) arm(-1, 0);
      if (!straight) {
        const p = 0.17, zz = z + 3;
        if (n === 0) { B.box(-0.38, -t, 0.38, t, Z, z, m, 5); if (lvl === 1) band(-0.38, -t, 0.38, t, z - 3.2, z - 1.2, HAZ); if (lvl === 2) band(-0.38, -t, 0.38, t, z - 6, z - 5, GLOW); if (lvl === 3) band(-0.38, -t, 0.38, t, z - 8, z - 5, colour); }
        B.box(-p, -p, p, p, Z, zz, tone(m, 0.06), 5);
        if (lvl === 1) band(-p, -p, p, p, zz - 3.2, zz - 1.2, HAZ); else band(-p, -p, p, p, zz - 5, zz - 3, lvl === 3 ? colour : GLOW);
        light(0, 0, zz + 0.5, lvl === 1 ? HAZ : GLOW, 1.1);
      }
      if (mask & 2) arm(1, 0); if (mask & 4) arm(0, 1);
    } else if (id === 'tower') {
      // a pulse turret: an armoured pedestal, a gun head, one barrel (two at level 2, one long one at level 3)
      const z = Z + [12, 18, 28][lvl - 1], a = 0.18, hd = 0.25;
      B.ground(0.3, 0.3);
      B.box(-a - 0.06, -a - 0.06, a + 0.06, a + 0.06, Z, Z + 4, tone(m, -0.08), 0);
      B.box(-a, -a, a, a, Z + 4, z, m, 5);
      if (lvl === 3) band(-a, -a, a, a, z - 10, z - 6, colour); else band(-a, -a, a, a, z - 4, z - 2.6, lvl === 1 ? HAZ : GLOW);
      B.box(-hd, -hd, hd, hd, z, z + 8, tone(m, 0.1), 0);
      B.box(-hd + 0.05, -hd + 0.05, hd - 0.05, hd - 0.05, z + 8, z + 11, tone(m, 0.18), 0);
      const len = lvl === 3 ? 0.78 : 0.56, zb = z + 5.5, barrels = lvl === 2 ? [-0.07, 0.07] : [0];
      for (const d of barrels) { B.beam([hd - 0.02, d, zb], [hd + len, d, zb + 6], '#3A424E', lvl === 3 ? 3.4 : 2.4); light(hd + len, d, zb + 6, GLOW, lvl === 3 ? 1.6 : 1.2); }
      light(-0.02, hd, z + 5, RED, 1.2);
      if (lvl >= 2) antenna(-0.12, -0.12, z + 11, z + 22);
      if (lvl === 3) B.box(-hd, hd - 0.05, hd, hd, z + 1, z + 7, { top: colour, left: colour, right: darken(colour, 0.25) });
    } else if (id === 'artillery') {
      // a railgun battery: a raised platform, a swivel mount and long twin rails angled up (two guns at level 3)
      const z = Z + 3 + lvl * 2.5, a = 0.38;
      B.ground(0.4, 0.3);
      B.box(-a, -a, a, a, Z, z, m, 3.5);
      if (lvl === 3) band(-a, -a, a, a, Z + 1, Z + 3, colour); else band(-a, -a, a, a, z - 2, z - 1, lvl === 1 ? HAZ : GLOW);
      const guns = lvl === 3 ? [-0.17, 0.17] : [0];
      for (const y of guns) {
        B.box(-0.12, y - 0.1, 0.1, y + 0.1, z, z + 6, tone(m, 0.12));
        for (const d of [-0.05, 0.05]) B.beam([-0.22, y + d, z + 4], [0.42, y + d, z + 26 + lvl * 2], '#4A5260', 2.2);
        for (const k of [0.2, 0.45, 0.7]) { const x = -0.22 + 0.64 * k, zz = z + 4 + (22 + lvl * 2) * k; light(x, y, zz, BLUE, 0.9); }
        light(0.42, y, z + 26 + lvl * 2, GLOW, 1.3);
      }
      light(-a + 0.06, a - 0.06, z + 1, HAZ, 1.3);
      if (lvl >= 2) antenna(-a + 0.06, -a + 0.06, z, z + 18);
    } else if (id === 'guard') {
      // a security post: an armoured cabin with a blast door, a lit window, riot shields and an alarm light on the roof
      const a = 0.3, z = Z + 15 + lvl * 2, wall = lvl === 1 ? { top: '#C9D1DB', left: '#A9B3C0', right: '#7E8896', joint: 'rgba(10,18,30,.2)' } : m;
      B.ground(0.36, 0.3);
      B.box(-a, -a, a, a, Z, z, wall, 5);
      B.face([B.P(-0.1, a, Z), B.P(0.1, a, Z), B.P(0.1, a, z * 0.72), B.P(-0.1, a, z * 0.72)], '#262C35');
      B.face([B.P(-0.1, a, z * 0.72 - 1.5), B.P(0.1, a, z * 0.72 - 1.5), B.P(0.1, a, z * 0.72 - 0.5), B.P(-0.1, a, z * 0.72 - 0.5)], GLOW, false);
      B.face([B.P(a, -0.2, z * 0.5), B.P(a, 0.05, z * 0.5), B.P(a, 0.05, z * 0.78), B.P(a, -0.2, z * 0.78)], '#7FD8FF');
      for (const y of [0.13, 0.22]) { const q = B.P(a, y, z * 0.42); g.beginPath(); g.ellipse(q[0], q[1], 2.2 * s, 3.6 * s, 0, 0, TAU); g.fillStyle = colour; g.fill(); g.lineWidth = 0.6 * s; g.strokeStyle = '#E8EEF5'; g.stroke(); }
      band(-a, -a, a, a, z - 3, z - 1.6, lvl === 3 ? colour : HAZ);
      B.box(-a - 0.04, -a - 0.04, a + 0.04, a + 0.04, z, z + 2.2, tone(wall, 0.12), 0);
      light(-0.07, -0.07, z + 4, RED, 1.5); light(0.07, 0.07, z + 4, BLUE, 1.5);
      if (lvl >= 2) antenna(-a + 0.05, a - 0.05, z + 2, z + 16);
    } else if (id === 'trap') {
      // a proximity mine flush with the deck (in a fight it is only seen once sprung)
      const p = B.P(0, 0, 0);
      g.save(); g.translate(p[0], p[1]); g.scale(1, RATIO);
      g.beginPath(); g.arc(0, 0, 17 * s, 0, TAU); g.fillStyle = '#2C333D'; g.fill(); g.lineWidth = 2 * s; g.strokeStyle = HAZ; g.setLineDash([4 * s, 3 * s]); g.stroke(); g.setLineDash([]);
      g.beginPath(); g.arc(0, 0, 11 * s, 0, TAU); g.fillStyle = '#56606E'; g.fill();
      for (let i = 0; i < 8; i++) { const an = i / 8 * TAU; g.beginPath(); g.arc(Math.cos(an) * 14 * s, Math.sin(an) * 14 * s, 1.4 * s, 0, TAU); g.fillStyle = i % 2 ? RED : '#7A1A14'; g.fill(); }
      g.restore();
      B.box(-0.08, -0.08, 0.08, 0.08, 0, 4, { top: '#8D99A8', left: '#6A7584', right: '#4A5360' });
      light(0, 0, 4.5, RED, 1.4);
    }
    return { cv, ax: ox / w, ay: oy / h };
  }

  function draw(id, lvl, colour, mask, scale) {
    lvl = clamp(lvl | 0 || 1, 1, 3); mask = mask | 0; colour = /^#[0-9a-f]{6}$/i.test(colour || '') ? colour : '#C8102E';
    if (isSpace()) return drawSpace(id, lvl, colour, mask, scale);   /*ps*/ // Port Solace's station hardware
    const s = scale || 3, w = Math.ceil(2 * HW * s + 8 * s), h = Math.ceil(130 * s), cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const g = cv.getContext('2d'), ox = w / 2, oy = h - HH * s - 4 * s, B = Blocks(g, ox, oy, s), m = MAT[lvl - 1];
    // a painted band in the owner's colour round a box (its two faces that are seen)
    const band = (x0, y0, x1, y1, za, zb) => { B.face([B.P(x0, y1, za), B.P(x1, y1, za), B.P(x1, y1, zb), B.P(x0, y1, zb)], colour, false); B.face([B.P(x1, y0, za), B.P(x1, y1, za), B.P(x1, y1, zb), B.P(x1, y0, zb)], darken(colour, 0.22), false); };
    if (id === 'wall') {
      if (lvl === 1) {
        // A palisade: a close row of sharpened stakes along each arm, lashed with one rail, so a line of cells reads
        // as one fence. Alone, it is a short length of fence across the cell.
        const st = [], arm = (dx, dy) => { for (const k of [0.125, 0.25, 0.375, 0.5]) st.push([dx * k, dy * k]); };
        st.push([0, 0]);
        if (!mask) { arm(1, 0); arm(-1, 0); st.forEach(p => { p[0] *= 0.72; }); }
        if (mask & 1) arm(0, -1); if (mask & 4) arm(0, 1); if (mask & 8) arm(-1, 0); if (mask & 2) arm(1, 0);
        st.sort((a, b) => (a[0] + a[1]) - (b[0] + b[1]));
        B.ground(0.3, 0.22);
        st.forEach(([x, y], i) => {
          const top = 15 + ((i * 7 + Math.round((x + y) * 8) + 16) % 3), a = B.P(x, y, 0), b = B.P(x, y, top), r = 2.5 * s;
          g.beginPath(); g.moveTo(a[0] - r, a[1]); g.lineTo(a[0] - r, b[1]); g.lineTo(a[0], b[1] - 4.5 * s); g.lineTo(a[0] + r, b[1]); g.lineTo(a[0] + r, a[1]); g.quadraticCurveTo(a[0], a[1] + 2 * s, a[0] - r, a[1]); g.closePath();
          const gr = g.createLinearGradient(a[0] - r, 0, a[0] + r, 0); gr.addColorStop(0, '#CFA066'); gr.addColorStop(0.5, '#B07C42'); gr.addColorStop(1, '#855A2C');
          g.fillStyle = gr; g.fill(); g.lineWidth = 0.5 * s; g.strokeStyle = 'rgba(45,28,12,.7)'; g.stroke();
          g.fillStyle = 'rgba(70,42,16,.5)'; g.fillRect(a[0] - r, a[1] - 9.5 * s, 2 * r, 1.3 * s);   // the lashing
        });
      } else {
        // A curtain wall: a slim length of masonry through the cell toward each neighbour, a walk along its top with
        // small merlons on the outer edge, and a low square post only where the wall ends or turns.
        const z = lvl === 2 ? 12 : 15, t = 0.115, cap = tone(m, 0.07), dark = tone(m, -0.05);
        const arm = (dx, dy) => {
          const x0 = dx < 0 ? -0.5 : dx > 0 ? 0 : -t, x1 = dx < 0 ? 0 : dx > 0 ? 0.5 : t, y0 = dy < 0 ? -0.5 : dy > 0 ? 0 : -t, y1 = dy < 0 ? 0 : dy > 0 ? 0.5 : t;
          B.box(x0, y0, x1, y1, 0, z, m, 4.2);
          if (lvl === 3) band(x0, y0, x1, y1, z - 5.2, z - 3.2);
          // merlons along the edge that faces the viewer
          for (const k of [0.07, 0.24, 0.41]) { const u = k + 0.0; if (dx) { const a = dx < 0 ? -u - 0.1 : u; B.box(a, y1 - 0.07, a + 0.1, y1, z, z + 2.6, cap); } else { const a = dy < 0 ? -u - 0.1 : u; B.box(x1 - 0.07, a, x1, a + 0.1, z, z + 2.6, cap); } }
        };
        const n = (mask & 1 ? 1 : 0) + (mask & 2 ? 1 : 0) + (mask & 4 ? 1 : 0) + (mask & 8 ? 1 : 0), straight = mask === 5 || mask === 10;
        B.ground(0.3, 0.2);
        if (mask & 1) arm(0, -1); if (mask & 8) arm(-1, 0);
        if (!straight) {                                      // an end, a corner, a junction, or a length standing alone
          const p = n === 0 ? 0.2 : 0.17, zz = z + 3.5;
          if (n === 0) { B.box(-0.36, -t, 0.36, t, 0, z, m, 4.2); if (lvl === 3) band(-0.36, -t, 0.36, t, z - 5.2, z - 3.2); }
          B.box(-p, -p, p, p, 0, zz, tone(m, 0.03), 4.2);
          if (lvl === 3) band(-p, -p, p, p, zz - 5.6, zz - 3.4);
          const q = 0.075; B.box(-p, -p, -p + q, -p + q, zz, zz + 2.6, cap).box(p - q, -p, p, -p + q, zz, zz + 2.6, cap).box(-p, p - q, -p + q, p, zz, zz + 2.6, cap).box(p - q, p - q, p, p, zz, zz + 2.6, cap);
        }
        if (mask & 2) arm(1, 0); if (mask & 4) arm(0, 1);
        void dark;
      }
    } else if (id === 'tower') {
      B.ground(0.3, 0.36);
      if (lvl === 1) {
        // a timber watchtower: four legs braced crosswise, a boarded platform with a rail, a thatched cap
        const a = 0.2, z = 38, wood = '#A87A44', darkw = '#7E5628';
        B.pole(-a, -a, 0, z, darkw, 2.2).pole(a, -a, 0, z, darkw, 2.2);
        B.beam([-a, -a, 4], [a, -a, 20], darkw, 1.3).beam([a, -a, 4], [-a, -a, 20], darkw, 1.3);
        B.beam([-a, a, 3], [a, a, 19], wood, 1.5).beam([a, a, 3], [-a, a, 19], wood, 1.5).beam([a, -a, 3], [a, a, 19], wood, 1.5).beam([a, a, 3], [a, -a, 19], wood, 1.5);
        B.beam([-a, a, 22], [a, a, 22], wood, 1.6).beam([a, -a, 22], [a, a, 22], wood, 1.6);
        B.pole(-a, a, 0, z, wood, 2.4).pole(a, a, 0, z, wood, 2.4);
        const b = 0.29; B.box(-b, -b, b, b, z - 2, z + 2.5, tone(TIMBER, 0.1), 0);
        B.box(-b, -b, b, -b + 0.04, z + 2.5, z + 9, tone(TIMBER, -0.08)).box(-b, -b, -b + 0.04, b, z + 2.5, z + 9, tone(TIMBER, -0.08));
        for (const [x, y] of [[-b + 0.02, b - 0.02], [b - 0.02, b - 0.02], [b - 0.02, -b + 0.02]]) B.pole(x, y, z + 2, z + 17, wood, 1.6);
        B.box(-b, b - 0.04, b, b, z + 2.5, z + 8.5, tone(TIMBER, 0.14), 2.2).box(b - 0.04, -b, b, b, z + 2.5, z + 8.5, tone(TIMBER, 0.02), 2.2);
        B.spire(-b - 0.05, -b - 0.05, b + 0.05, b + 0.05, z + 16, z + 31, THATCH);
        B.pole(0, 0, z + 29, z + 41, '#6B4A2A', 1.1).flag(0, 0, z + 41, colour, 9);
      } else {
        // a stone tower: a plinth, the shaft with arrow slits, a jutting fighting top with merlons (and a roof at level 3)
        const z = lvl === 2 ? 42 : 50, a = 0.21, b = 0.27, top = tone(m, 0.05), c = tone(m, 0.09), k = 0.09;
        B.box(-a - 0.045, -a - 0.045, a + 0.045, a + 0.045, 0, 6, tone(m, -0.1), 3);
        B.box(-a, -a, a, a, 6, z, m, 4.4);
        if (lvl === 3) band(-a, -a, a, a, z - 11, z - 7.5);
        for (const zz of [z * 0.36, z * 0.62]) for (const q of [B.P(0, a, zz), B.P(a, 0, zz)]) { g.fillStyle = 'rgba(30,20,10,.82)'; g.beginPath(); g.roundRect(q[0] - 0.9 * s, q[1] - 3 * s, 1.8 * s, 5.4 * s, 0.9 * s); g.fill(); }
        B.box(-b, -b, b, b, z, z + 4.5, top, 0);
        B.box(-b, -b, -b + k, -b + k, z + 4.5, z + 8.5, c).box(-0.045, -b, 0.045, -b + k, z + 4.5, z + 8.5, c).box(b - k, -b, b, -b + k, z + 4.5, z + 8.5, c).box(-b, -0.045, -b + k, 0.045, z + 4.5, z + 8.5, c);
        if (lvl === 3) B.spire(-b + 0.05, -b + 0.05, b - 0.05, b - 0.05, z + 6, z + 24, ROOF);
        B.box(b - k, -0.045, b, 0.045, z + 4.5, z + 8.5, c).box(-b, b - k, -b + k, b, z + 4.5, z + 8.5, c).box(-0.045, b - k, 0.045, b, z + 4.5, z + 8.5, c).box(b - k, b - k, b, b, z + 4.5, z + 8.5, c);
        const f = lvl === 3 ? z + 23 : z + 5;
        B.pole(0, 0, f, f + 14, '#6B4A2A', 1.1).flag(0, 0, f + 14, colour, 9.5);
      }
    } else if (id === 'artillery') {
      // a throwing engine on a low platform: timber at level 1, a stone emplacement after
      const z = 3 + lvl * 2.5, a = 0.36, wood = '#B07C42';
      B.ground(0.4, 0.3);
      B.box(-a, -a, a, a, 0, z, lvl === 1 ? TIMBER : m, 3.2);
      if (lvl === 3) band(-a, -a, a, a, 1.4, 3.6);
      if (lvl > 1) { const c = tone(m, 0.07), q = 0.1; B.box(-a, -a, -a + q, -a + q, z, z + 3.4, c).box(a - q, -a, a, -a + q, z, z + 3.4, c).box(-a, a - q, -a + q, a, z, z + 3.4, c); }
      B.beam([-0.22, -0.13, z + 1], [0.24, -0.13, z + 1], wood, 3).beam([-0.22, 0.17, z + 1], [0.24, 0.17, z + 1], wood, 3);              // the sledge
      B.beam([0.03, -0.13, z + 1], [0.03, 0.02, z + 20], wood, 3.2).beam([0.24, -0.13, z + 1], [0.03, -0.13, z + 13], '#8A5C2E', 2.1);    // the far upright and its brace
      B.beam([0.2, 0.02, z + 8], [-0.31, 0.02, z + 33 + lvl * 2], '#C99254', 3.6);                                                      // the throwing arm, drawn back
      B.beam([0.03, 0.17, z + 1], [0.03, 0.02, z + 20], wood, 3.2).beam([0.24, 0.17, z + 1], [0.03, 0.17, z + 13], '#8A5C2E', 2.1);
      B.box(0.14, -0.05, 0.27, 0.09, z + 2, z + 9, { top: '#767B86', left: IRON, right: '#33363D' });                                    // the counterweight
      B.ball(-0.31, 0.02, z + 36 + lvl * 2, 4.2, '#A39E92');
      if (lvl > 1) B.box(a - 0.1, a - 0.1, a, a, z, z + 3.4, tone(m, 0.07));
      B.pole(0.3, -0.3, z, z + 20, '#6B4A2A', 1.1).flag(0.3, -0.3, z + 20, colour, 8.5);
    } else if (id === 'guard') {
      // a guard house: a low hall with a door, two shields on its wall and a pitched roof
      const a = 0.31, z = 15 + lvl * 2, wall = lvl === 1 ? { top: '#F1E5CC', left: '#E2CEA4', right: '#BFA778', joint: 'rgba(90,60,30,.18)' } : m;
      B.ground(0.36, 0.34);
      B.box(-a, -a, a, a, 0, z, wall, 5);
      B.face([B.P(-0.08, a, 0), B.P(0.1, a, 0), B.P(0.1, a, z * 0.7), B.P(-0.08, a, z * 0.7)], '#4A2E18');
      for (const y of [-0.13, 0.13]) { const q = B.P(a, y, z * 0.55); g.beginPath(); g.ellipse(q[0], q[1], 2.7 * s, 3.9 * s, 0, 0, TAU); g.fillStyle = colour; g.fill(); g.lineWidth = 0.8 * s; g.strokeStyle = '#F6F1E1'; g.stroke(); g.lineWidth = 0.45 * s; g.strokeStyle = 'rgba(45,28,12,.7)'; g.beginPath(); g.ellipse(q[0], q[1], 3.3 * s, 4.5 * s, 0, 0, TAU); g.stroke(); }
      B.gable(-a - 0.05, -a - 0.05, a + 0.05, a + 0.05, z - 1, z + 14, lvl === 1 ? THATCH : ROOF);
      B.pole(-a, a, z - 2, z + 20, '#6B4A2A', 1.1).flag(-a, a, z + 20, colour, 9);
    } else if (id === 'trap') {
      // a pit of stakes (in a fight it is only seen once sprung)
      const p = B.P(0, 0, 0);
      g.save(); g.translate(p[0], p[1]); g.scale(1, RATIO);
      g.beginPath(); g.arc(0, 0, 19 * s, 0, TAU); g.fillStyle = '#3B2A1A'; g.fill(); g.lineWidth = 2.2 * s; g.strokeStyle = '#6E5234'; g.stroke();
      g.beginPath(); g.arc(0, 1.6 * s, 13.5 * s, 0, TAU); g.fillStyle = '#1E140B'; g.fill(); g.restore();
      for (const [x, y] of [[-0.14, -0.05], [0.02, -0.14], [0.13, 0.02], [-0.03, 0.1], [0.0, -0.02]]) { const q = B.P(x, y, 0); g.beginPath(); g.moveTo(q[0] - 2 * s, q[1]); g.lineTo(q[0], q[1] - 11 * s); g.lineTo(q[0] + 2 * s, q[1]); g.closePath(); g.fillStyle = '#D9C59A'; g.fill(); g.lineWidth = 0.5 * s; g.strokeStyle = 'rgba(45,28,12,.8)'; g.stroke(); }
    }
    return { cv, ax: ox / w, ay: oy / h };
  }

  // the piece alone on a square canvas, for a card (a wall is shown as a short run, the way it stands in a town)
  const cards = new Map();
  function card(id, lvl, colour, size) {
    const key = [id, lvl, colour, size].join('|'); let out = cards.get(key);
    if (out) return out;
    out = crop(draw(id, lvl, colour, id === 'wall' ? 10 : 0, 3).cv, size);
    cards.set(key, out);
    return out;
  }
  // a gate's card: the gateway as the fort stands it (the far post, then the near post with the lintel), cropped the same
  function gateCard(o, size) {
    const a = gate(Object.assign({}, o, { axis: 'x', part: 'far' })), b = gate(Object.assign({}, o, { axis: 'x', part: 'near' }));
    const cv = document.createElement('canvas'); cv.width = a.cv.width; cv.height = a.cv.height;
    const g = cv.getContext('2d'); g.drawImage(a.cv, 0, 0); g.drawImage(b.cv, 0, 0);
    return crop(cv, size);
  }
  // a picture trimmed to what is drawn on it and set in the middle of a square canvas
  function crop(cv, size) {
    const d = { cv }, g0 = d.cv.getContext('2d', { willReadFrequently: true }), W = d.cv.width, H = d.cv.height; let out;
    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    try { const px = g0.getImageData(0, 0, W, H).data; for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) if (px[(y * W + x) * 4 + 3] > 40) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } } catch (e) { x1 = -1; }
    if (x1 < 0) { x0 = 0; y0 = 0; x1 = W; y1 = H; }
    const n = size || 160, bw = x1 - x0 + 4, bh = y1 - y0 + 4, k = Math.min(n * 0.88 / bw, n * 0.88 / bh);
    out = document.createElement('canvas'); out.width = n; out.height = n;
    const g = out.getContext('2d'); g.imageSmoothingQuality = 'high';
    g.drawImage(d.cv, x0 - 2, y0 - 2, bw, bh, (n - bw * k) / 2, (n - bh * k) / 2 + n * 0.02, bw * k, bh * k);
    return out;
  }

  // ---------------------------------------------------------------- walls as textured geometry (BATTLES.md 20, 25)
  // BattlePieces.wall({ tex, img, box, lvl, mask, gate, colour, scale, state, base, look }) -> { cv, ax, ay, h }
  // One cell of a wall, built here as geometry and clothed in the world's wall TEXTURES (art pack group `battle`, ids
  // wt_<level>_<kind>; tools/walltex-briefs.mjs).
  // Round four (BATTLES.md 25, the owner: "I don't like how those walls look"): a world's walls are ONE material at every
  // level and one height, so a run of mixed levels is one rampart with one top line. The material is the set the world
  // names in its battle data (`BATTLE.walls`, read by BattlePieces.look and .kit): `face` along the runs, `post` on the
  // posts, `top` on the walk, `crown` (stake tips, a hazard strip) or built merlons along both edges, `rubble` when it
  // falls (else broken blocks of the face's own stone). A level shows in trim, never in a change of stuff:
  //   level 1  the wall, its coping (a lip that overhangs both faces) and its crown
  //   level 2  and a heavier plinth course at the foot (iron straps across a timber wall)
  //   level 3  and a band in the owner's colour under the coping, and pennants on the posts
  // Port Solace (look.space): hull plating, an emitter strip along the coping and a sheet of energy barrier above it.
  //   mask   which neighbouring cells hold wall: 1 the row above (north, -y), 2 the column after (east, +x), 4 the row
  //          below (south, +y), 8 the column before (west, -x). gate: the same bits for a neighbouring GATE cell (an
  //          open cell between two ends of a line): the wall runs on to that edge too, with no post.
  //   state  'ok' | 'crack' (cracks down the faces, merlons and the coping chipped, a few stones at the foot) | 'half'
  //          (broken down to about half its height in uneven pieces, the core showing, rubble both sides) | 'ruin' (a
  //          knee-high stump and its heap along the line, so a fallen line still reads). 'hurt' is read as 'half'.
  // One sun for the whole scene, the town's (engine/town.js at mid-morning): upper left, so the face to the lower left is
  // lit, the face to the lower right is in shade, tops are lightest and the shadow falls to the lower right, 0.75 px
  // along the screen for each px of height at 32 degrees below the level. Shadow and the dark at the foot stop exactly
  // at a cell edge the wall runs through, so along a run they are one strip.
  // BattlePieces.gate({ ..., axis, part }) -> the same: the gateway in the open cell, axis 'x' | 'y' (the line it stands
  // in), part 'far' (the post behind) | 'near' (the post in front and the lintel); the posts are the wall's own posts.
  const TRUE = HW * Math.SQRT2, UP = Math.sqrt(1 - RATIO * RATIO);   // a cell's edge in px before the camera; what a px of height keeps
  const WALL_PER = [0.5, 1, 1], EPS = 0.02;
  // the shadow of one px of height, in cells along x and y (engine/town.js: 0.75 px at 32 degrees, on the screen)
  const SUN = (() => { const kx = Math.cos(32 * Math.PI / 180) * 0.75, ky = Math.sin(32 * Math.PI / 180) * 0.75 * RATIO, a = kx / HW, b = ky / HH; return { x: (a + b) / 2, y: (b - a) / 2 }; })();
  // A world's wall look, from its battle data: { set, crown, top, rubble, timber, space, h, t }. `set` is the level of
  // the pictures used at every level; `top`, `rubble` say the level 1 walk and rubble pictures are of the same stuff.
  function look(world) {
    const w = (world && world.walls) || {}, space = !!w.space || !!(world && world.style === 'space');
    return { set: clamp(w.set | 0 || 2, 1, 3), crown: w.crown || (w.timber || space ? 'tex' : 'merlon'), top: !!w.top, rubble: !!w.rubble, timber: !!w.timber, space, h: clamp(+w.h || 25, 16, 34), t: clamp(+w.t || 0.16, 0.1, 0.22) };
  }
  // which art pack pictures that look needs: { look, ids: { face, post, top, crown, rubble }, img } (`has(id)` says what the pack holds)
  function kit(world, has) {
    const L = look(world), ids = {}; let img = null;
    for (const k of ['face', 'post']) for (let n = L.set; n >= 1 && !ids[k]; n--) if (has('wt_' + n + '_' + k)) ids[k] = 'wt_' + n + '_' + k;
    if (L.top && has('wt_1_top')) ids.top = 'wt_1_top';
    if (L.crown === 'tex' && has('wt_1_crown')) ids.crown = 'wt_1_crown';
    if (L.rubble && has('wt_1_rubble')) ids.rubble = 'wt_1_rubble';
    for (let n = L.set; n >= 1 && !img; n--) if (has('wall@' + n)) img = 'wall@' + n;
    return { look: L, ids, img };
  }
  const mats = new WeakMap(), plainMat = new Map();
  function avgOf(c) {
    try { const k = document.createElement('canvas'); k.width = k.height = 4; const x = k.getContext('2d', { willReadFrequently: true }); x.drawImage(c, 0, 0, 4, 4); const d = x.getImageData(0, 0, 4, 4).data; let r = 0, g = 0, b = 0, n = 0; for (let i = 0; i < d.length; i += 4) { if (d[i + 3] < 128) continue; r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; } return n ? hex(r / n, g / n, b / n) : '#8A8172'; } catch (e) { return '#8A8172'; }
  }
  const sizeOf = c => ({ w: c.naturalWidth || c.width, h: c.naturalHeight || c.height });
  // the face made from the world's wall picture (its heart, mirrored into a tile, courses or timber gaps drawn over)
  function madeFace(img, box, L) {
    const n = 128, c = document.createElement('canvas'); c.width = c.height = n; const g = c.getContext('2d');
    let ok = false;
    if (img) {
      try {
        const W = img.naturalWidth || img.width, H = img.naturalHeight || img.height, b = box || { x0: 0, y0: 0, x1: W, y1: H }, bw = b.x1 - b.x0, bh = b.y1 - b.y0;
        const sx = b.x0 + bw * 0.34, sy = b.y0 + bh * 0.42, sw = bw * 0.3, sh = bh * 0.3;
        for (const [fx, fy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) { g.save(); g.translate(fx < 0 ? n : 0, fy < 0 ? n : 0); g.scale(fx, fy); g.drawImage(img, sx, sy, sw, sh, 0, 0, n / 2, n / 2); g.restore(); }
        const t = document.createElement('canvas'); t.width = t.height = 8; const x = t.getContext('2d', { willReadFrequently: true }); x.drawImage(c, 0, 0, 8, 8); const d = x.getImageData(0, 0, 8, 8).data; let k = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 200) k++;
        ok = k > 40;
      } catch (e) { ok = false; }
    }
    if (!ok) { g.clearRect(0, 0, n, n); g.fillStyle = L.space ? '#5C6878' : L.timber ? MAT[0].left : MAT[1].left; g.fillRect(0, 0, n, n); }
    g.lineWidth = 1.5; g.strokeStyle = 'rgba(24,14,4,.24)'; g.beginPath();
    if (L.timber) for (let x = 0; x <= n; x += n / 8) { g.moveTo(x, 0); g.lineTo(x, n); }
    else { const st = n / 6; for (let y = 0, row = 0; y <= n; y += st, row++) { g.moveTo(0, y); g.lineTo(n, y); for (let x = (row % 2) * st; x <= n; x += st * 2) { g.moveTo(x, y); g.lineTo(x, y + st); } } }
    g.stroke();
    return c;
  }
  // what the painter needs to know about one picture, worked out once
  function matOf(c, kind) {
    if (!c) return null;
    let m = mats.get(c); if (m) return m;
    const z = sizeOf(c); m = { c, w: z.w, h: z.h, avg: avgOf(c) };
    { const q = rgb(m.avg); m.lum = q[0] * 0.3 + q[1] * 0.59 + q[2] * 0.11; m.lift = clamp((120 - m.lum) / 120 * 0.3, 0, 0.26); }   // a dark material (tarred oak, armour plate) is lifted a little, or its detail is lost at a phone's size
    if (kind === 'crown') {
      // the outline: from the first row with anything in it down to the first row that is solid from edge to edge (and a little more: a coping is more than its tips)
      try {
        const n = 128, k = document.createElement('canvas'); k.width = k.height = n; const x = k.getContext('2d', { willReadFrequently: true }); x.drawImage(c, 0, 0, n, n);
        const d = x.getImageData(0, 0, n, n).data; let top = -1, base = -1;
        for (let y = 0; y < n; y++) { let a = 0; for (let px = 0; px < n; px++) if (d[(y * n + px) * 4 + 3] > 128) a++; if (top < 0 && a > n * 0.04) top = y; if (top >= 0 && a >= n * 0.97) { base = y; break; } }
        if (top < 2 || base < 0) m = null;                // (a flat top is an outline too)
        else {
          m.y0 = Math.max(0, (top - 1) / n) * z.h; m.y1 = Math.min(1, Math.max((base + 3) / n, top / n + 0.24)) * z.h;   // the outline and a hand of what carries it
          const dk = document.createElement('canvas'); dk.width = z.w; dk.height = z.h; const q = dk.getContext('2d'); q.drawImage(c, 0, 0); q.globalCompositeOperation = 'source-atop'; q.fillStyle = 'rgba(14,8,2,.36)'; q.fillRect(0, 0, z.w, z.h); m.dark = dk;
        }
      } catch (e) { m = null; }
    }
    if (m) mats.set(c, m);
    return m;
  }
  function topFrom(face) {                                   // a walk for a world with no `top` picture: the face, paler
    if (face.top) return face.top;
    const n = 64, c = document.createElement('canvas'); c.width = c.height = n; const g = c.getContext('2d');
    g.drawImage(face.c, 0, 0, face.w, face.h * 0.5, 0, 0, n, n); g.fillStyle = 'rgba(255,248,228,.3)'; g.fillRect(0, 0, n, n);
    return (face.top = matOf(c));
  }
  function wallSet(o, L) {
    const t = o.tex || {};
    let face = matOf(t.face);
    if (!face) { const key = o.img || (L.space ? 's' : L.timber ? 't' : 'm'); let c = (o.img ? mats.get(o.img) : plainMat.get(key)); if (!c) { c = matOf(madeFace(o.img, o.box, L)); c.made = true; if (o.img) mats.set(o.img, c); else plainMat.set(key, c); } face = c; }
    return { face, top: matOf(t.top) || topFrom(face), crown: L.crown === 'tex' ? matOf(t.crown, 'crown') : null, post: matOf(t.post) || face, rubble: matOf(t.rubble), made: !!face.made };
  }
  function rng(seed) { let st = (seed >>> 0) || 7; return () => { st ^= st << 13; st >>>= 0; st ^= st >>> 17; st ^= st << 5; st >>>= 0; return st / 4294967296; }; }

  // the painter: boxes in grid units from the cell's centre, z in world px, drawn back to front
  function WallPaint(w, h, ox, oy, s, L, set, state, colour) {
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const g = cv.getContext('2d'), Hf = L.h, per = WALL_PER[L.set - 1];
    const P = (x, y, z) => [ox + (x - y) * HW * s, oy + (x + y) * HH * s - (z || 0) * s];
    const poly = (c, pts) => { c.beginPath(); pts.forEach((p, i) => (i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1]))); c.closePath(); };
    // a picture's rectangle onto a parallelogram: p0 its top left, pu its top right, pv its bottom left
    const quad = (img, sx, sy, sw, sh, p0, pu, pv) => {
      if (sw <= 0 || sh <= 0) return;
      g.save(); g.transform((pu[0] - p0[0]) / sw, (pu[1] - p0[1]) / sw, (pv[0] - p0[0]) / sh, (pv[1] - p0[1]) / sh, p0[0], p0[1]);
      g.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh); g.restore();
    };
    // A strip of a tiling picture along one side: `at(a, z)` gives the screen point, a runs a0..a1, u(a) is the place
    // along the run in tiles. v0..v1: the rows of the picture (fractions) between zhi and zlo.
    const strip = (m, img, at, a0, a1, u, zlo, zhi, v0, v1) => {
      let ua = u(a0), ub = u(a1), aa = a0, ab = a1; if (ua > ub) { const t = ua; ua = ub; ub = t; aa = a1; ab = a0; }
      const span = ub - ua; if (span <= 1e-6) return;
      for (let k = Math.floor(ua + 1e-6); k < ub - 1e-6; k++) {
        const s0 = Math.max(ua, k), s1 = Math.min(ub, k + 1), e = 0.004;
        const A = aa + (s0 - ua) / span * (ab - aa), B = aa + (s1 - ua) / span * (ab - aa), dA = (ab - aa) * e / span;
        quad(img, (s0 - k) * m.w, v0 * m.h, (s1 - s0) * m.w, (v1 - v0) * m.h, at(A - dA, zhi), at(B + dA, zhi), at(A - dA, zlo));
      }
    };
    const uX = a => (a + 0.5) / per, uY = a => (0.5 - a) / per;
    const R = rng(L.set * 7919 + 13);
    const api = {
      cv, g, P, poly, quad,
      // one upright side of a box. side 'L' is the plane y = y1 (to the lower left, lit), 'R' the plane x = x1 (to the
      // lower right, in shade). mode: 'tile' (the wall's face), 'post' (the post picture, whole), 'core' (broken stone),
      // 'trim' (a coping or plinth: the face's own stuff, a shade lighter or darker)
      side(b, side, mode, m) {
        const Ls = side === 'L', a0 = Ls ? b.x0 : b.y0, a1 = Ls ? b.x1 : b.y1, at = Ls ? (a, z) => P(a, b.y1, z) : (a, z) => P(b.x1, a, z);
        const pts = [at(a0, b.z1), at(a1, b.z1), at(a1, b.z0), at(a0, b.z0)];
        g.save(); poly(g, pts); g.clip();
        g.fillStyle = m.avg; g.fillRect(0, 0, w, h);
        if (mode === 'post') { const A = Ls ? a0 : a1, Bq = Ls ? a1 : a0; quad(m.c, 0, 0, m.w, m.h, at(A, b.z1), at(Bq, b.z1), at(A, b.z0)); }
        else {
          // the picture's full height is the wall's full height: a lower wall shows its lower rows, a merlon the top rows
          const full = b.full || Hf, v1 = b.z0 >= full ? Math.min(1, (b.z1 - b.z0) / full) : 1 - b.z0 / full, v0 = b.z0 >= full ? 0 : Math.max(0, 1 - b.z1 / full);
          strip(m, m.c, at, a0, a1, Ls ? uX : uY, b.z0, b.z1, v0, v1);
        }
        if (mode === 'core') { g.fillStyle = 'rgba(30,20,10,.24)'; g.fillRect(0, 0, w, h); }
        if (mode === 'trim') { g.fillStyle = b.kind === 'plinth' ? 'rgba(24,16,8,.26)' : 'rgba(255,246,226,.16)'; g.fillRect(0, 0, w, h); }
        if (m.lift) { g.fillStyle = 'rgba(255,236,200,' + m.lift.toFixed(3) + ')'; g.fillRect(0, 0, w, h); }
        if (!Ls) { g.fillStyle = 'rgba(16,10,4,' + (0.34 - m.lift * 0.4).toFixed(3) + ')'; g.fillRect(0, 0, w, h); } else { g.fillStyle = 'rgba(255,238,200,.07)'; g.fillRect(0, 0, w, h); }
        if (b.band) {                                        // the owner's colour, a band under the coping
          g.fillStyle = Ls ? colour : darken(colour, 0.32); poly(g, [at(a0, b.z1 - 2.2), at(a1, b.z1 - 2.2), at(a1, b.z1 - 5.2), at(a0, b.z1 - 5.2)]); g.fill();
          g.strokeStyle = 'rgba(20,12,4,.35)'; g.lineWidth = Math.max(1, 0.3 * s); g.stroke();
        }
        if (b.straps) for (const zz of [b.z0 + (b.z1 - b.z0) * 0.24, b.z0 + (b.z1 - b.z0) * 0.7]) {   // iron straps across a timber wall
          poly(g, [at(a0, zz + 1.1), at(a1, zz + 1.1), at(a1, zz - 1.1), at(a0, zz - 1.1)]); g.fillStyle = Ls ? '#3E3A36' : '#24211F'; g.fill();
          g.beginPath(); g.moveTo(...at(a0, zz + 1.1)); g.lineTo(...at(a1, zz + 1.1)); g.strokeStyle = 'rgba(255,240,215,.22)'; g.lineWidth = Math.max(1, 0.3 * s); g.stroke();
        }
        if (b.z0 <= 0.01 && b.kind !== 'cope') {               // the dark where it meets the ground
          const y1 = Math.max(pts[2][1], pts[3][1]), y0 = Math.min(pts[2][1], pts[3][1]) - 6.5 * s, gr = g.createLinearGradient(0, y0, 0, y1);
          gr.addColorStop(0, 'rgba(10,6,0,0)'); gr.addColorStop(1, 'rgba(10,6,0,.42)'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
        }
        if (b.cracks && mode !== 'post' ? Math.abs(a1 - a0) > 0.2 : b.cracks) {   // cracks from the top down
          const n = Math.abs(a1 - a0) > 0.6 ? 2 : 1; g.lineJoin = 'round'; g.lineCap = 'round';
          for (let i = 0; i < n; i++) {
            let a = a0 + (a1 - a0) * (0.18 + 0.64 * R()), z = b.z1; const pth = [at(a, z)], len = (b.z1 - b.z0) * (0.45 + 0.4 * R());
            while (b.z1 - z < len) { z -= 2 + 3 * R(); a += (R() - 0.5) * 0.07; pth.push(at(a, Math.max(b.z0, z))); }
            g.beginPath(); pth.forEach((p, j) => (j ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])));
            g.strokeStyle = 'rgba(12,7,2,.7)'; g.lineWidth = Math.max(1, 0.62 * s); g.stroke();
            g.beginPath(); pth.forEach((p, j) => (j ? g.lineTo(p[0] + 0.5 * s, p[1]) : g.moveTo(p[0] + 0.5 * s, p[1]))); g.strokeStyle = 'rgba(255,240,210,.2)'; g.lineWidth = Math.max(1, 0.3 * s); g.stroke();
          }
        }
        g.restore();
        g.beginPath(); g.moveTo(...pts[Ls ? 1 : 0]); g.lineTo(...pts[Ls ? 2 : 3]); g.strokeStyle = 'rgba(12,7,2,.22)'; g.lineWidth = Math.max(1, 0.35 * s); g.stroke();   // the corner between lit and shaded
        if (mode === 'trim' && b.kind === 'cope') {          // the lip's underside: a line of shadow where it overhangs the face
          g.beginPath(); g.moveTo(...pts[3]); g.lineTo(...pts[2]); g.strokeStyle = 'rgba(10,6,2,.5)'; g.lineWidth = Math.max(1, 0.7 * s); g.stroke();
        }
      },
      // the top of a box: the walk along the run (axis 'x' | 'y'), or a post's own top
      lid(b, m, mode) {
        const tp = [P(b.x0, b.y0, b.z1), P(b.x1, b.y0, b.z1), P(b.x1, b.y1, b.z1), P(b.x0, b.y1, b.z1)];
        g.save(); poly(g, tp); g.clip(); g.fillStyle = m.avg; g.fillRect(0, 0, w, h);
        if (b.axis === 'y') { const th = (b.x1 - b.x0) / per, v0 = Math.max(0, 0.5 - th / 2), v1 = Math.min(1, 0.5 + th / 2); strip(m, m.c, (a, z) => P(z, a, b.z1), b.y0, b.y1, uY, b.x0, b.x1, v0, v1); }
        else if (b.axis === 'x') { const th = (b.y1 - b.y0) / per, v0 = Math.max(0, 0.5 - th / 2), v1 = Math.min(1, 0.5 + th / 2); strip(m, m.c, (a, z) => P(a, z, b.z1), b.x0, b.x1, uX, b.y1, b.y0, v0, v1); }
        else { const k = Math.min(1, (b.x1 - b.x0) / per), q = (1 - k) / 2; quad(m.c, q * m.w, q * m.h, k * m.w, k * m.h, tp[0], tp[1], tp[3]); }
        if (mode === 'core') { g.fillStyle = 'rgba(26,16,8,.3)'; g.fillRect(0, 0, w, h); } else { g.fillStyle = 'rgba(255,246,222,' + (0.14 + (m.lift || 0)).toFixed(3) + ')'; g.fillRect(0, 0, w, h); }
        g.restore();
        if (mode !== 'core') {
          poly(g, tp); g.lineWidth = Math.max(1, 0.35 * s); g.strokeStyle = 'rgba(20,12,4,.3)'; g.stroke();
          g.beginPath(); g.moveTo(...tp[0]); g.lineTo(...tp[3]); g.moveTo(...tp[0]); g.lineTo(...tp[1]); g.strokeStyle = 'rgba(255,246,220,.3)'; g.stroke();   // the edges that catch the sun
          g.beginPath(); g.moveTo(...tp[3]); g.lineTo(...tp[2]); g.lineTo(...tp[1]); g.strokeStyle = 'rgba(255,250,236,.42)'; g.lineWidth = Math.max(1, 0.5 * s); g.stroke();   // the lip's front edges, lit
        }
      },
      // the crown along one edge of a box's top: plane 'L' (y = yy) or 'R' (x = xx), from a0 to a1; gaps where merlons fell
      crown(m, plane, fixed, a0, a1, z, ch, dark, gaps) {
        const at = plane === 'L' ? (a, zz) => P(a, fixed, zz) : (a, zz) => P(fixed, a, zz);
        g.save();
        if (gaps && gaps.length) { g.beginPath(); let a = Math.min(a0, a1); const end = Math.max(a0, a1); for (const [ga, gb] of gaps.concat([[end, end]])) { if (ga > a) { const q = [at(a, z + ch + 2), at(ga, z + ch + 2), at(ga, z - 1), at(a, z - 1)]; g.moveTo(...q[0]); g.lineTo(...q[1]); g.lineTo(...q[2]); g.lineTo(...q[3]); g.closePath(); } a = Math.max(a, gb); } g.clip(); }
        strip(m, dark ? m.dark : m.c, at, a0, a1, plane === 'L' ? uX : uY, z, z + ch, m.y0 / m.h, m.y1 / m.h);
        g.restore();
      },
      // Port Solace's energy barrier: a sheet of light standing on the emitter along the coping's middle, a0..a1 on axis
      barrier(axis, a0, a1, z, hgt, alpha) {
        const at = axis === 'x' ? (a, zz) => P(a, 0, zz) : (a, zz) => P(0, a, zz), p = [at(a0, z + hgt), at(a1, z + hgt), at(a1, z), at(a0, z)];
        const top = Math.min(p[0][1], p[1][1]), bot = Math.max(p[2][1], p[3][1]), gr = g.createLinearGradient(0, bot, 0, top);
        gr.addColorStop(0, `rgba(120,240,255,${(alpha * 0.9).toFixed(3)})`); gr.addColorStop(0.5, `rgba(92,232,255,${(alpha * 0.4).toFixed(3)})`); gr.addColorStop(1, 'rgba(92,232,255,0)');
        g.save(); poly(g, p); g.fillStyle = gr; g.fill();
        g.globalAlpha = alpha * 0.5; g.strokeStyle = '#BFF8FF'; g.lineWidth = Math.max(1, 0.35 * s);
        for (let k = 1; k < 4; k++) { const zz = z + hgt * k / 4.5; g.beginPath(); g.moveTo(...at(a0, zz)); g.lineTo(...at(a1, zz)); g.stroke(); }   // its scan lines
        g.restore();
        g.beginPath(); g.moveTo(...at(a0, z + 0.4)); g.lineTo(...at(a1, z + 0.4)); g.strokeStyle = '#DFFCFF'; g.lineWidth = Math.max(1.2, 0.9 * s); g.stroke();   // the emitter
        g.strokeStyle = 'rgba(92,232,255,.45)'; g.lineWidth = Math.max(2, 2.4 * s); g.stroke();
      },
    };
    return api;
  }
  // the crown's height on the screen, from the picture's own proportions
  const crownH = (m, L) => clamp((m.y1 - m.y0) / m.w * WALL_PER[L.set - 1] * TRUE * UP * 1.8, 4, 9.5);   // a little taller than life: it has to read at a phone's size

  // shadow and the dark at the foot, for a set of boxes; `open` = the sides (mask bits) the wall runs out through
  function wallGround(pt, boxes, open, base) {
    const { g, P, poly, cv } = pt, w = cv.width, h = cv.height, q = 5, lw = Math.ceil(w / q), lh = Math.ceil(h / q);
    const lim = { x0: open & 8 ? -0.5 : -3, x1: open & 2 ? 0.5 : 3, y0: open & 1 ? -0.5 : -3, y1: open & 4 ? 0.5 : 3 };
    const ext = b => ({ x0: b.x0 <= -0.5 ? -0.9 : b.x0, x1: b.x1 >= 0.5 ? 0.9 : b.x1, y0: b.y0 <= -0.5 ? -0.9 : b.y0, y1: b.y1 >= 0.5 ? 0.9 : b.y1 });
    const soft = (draw, alpha) => {                          // drawn small and scaled up: a blur that every browser has
      const c = document.createElement('canvas'); c.width = lw; c.height = lh; const x = c.getContext('2d'); x.scale(1 / q, 1 / q); draw(x);
      g.save(); poly(g, [P(lim.x0, lim.y0, 0), P(lim.x1, lim.y0, 0), P(lim.x1, lim.y1, 0), P(lim.x0, lim.y1, 0)]); g.clip();
      g.globalAlpha = alpha; g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.drawImage(c, 0, 0, lw, lh, 0, 0, lw * q, lh * q); g.restore();
    };
    // the footprint swept away from the sun by the height (the box, the box moved, and the band between them)
    soft(x => { x.fillStyle = '#0C0802'; for (const b of boxes) { if (b.kind === 'cope' || b.kind === 'mer') continue; const e = ext(b), dx = SUN.x * b.z1, dy = SUN.y * b.z1; poly(x, [P(e.x0, e.y0, 0), P(e.x1, e.y0, 0), P(e.x1 + dx, e.y0 + dy, 0), P(e.x1 + dx, e.y1 + dy, 0), P(e.x0 + dx, e.y1 + dy, 0), P(e.x0, e.y1, 0)]); x.fill(); poly(x, [P(e.x0, e.y0, 0), P(e.x1, e.y0, 0), P(e.x1, e.y1, 0), P(e.x0, e.y1, 0)]); x.fill(); } }, 0.36);
    soft(x => { x.fillStyle = base || '#1E150A'; for (const b of boxes) { if (b.kind === 'cope' || b.kind === 'mer') continue; const e = ext(b), k = 0.05; poly(x, [P(e.x0 - k, e.y0 - k, 0), P(e.x1 + k, e.y0 - k, 0), P(e.x1 + k, e.y1 + k, 0), P(e.x0 - k, e.y1 + k, 0)]); x.fill(); } }, 0.55);
  }
  // a small banner in the owner's colour on a post
  function wallFlag(pt, s, x, y, z, colour, len) {
    const { g, P } = pt, a = P(x, y, z), b = P(x, y, z + len * 1.5);
    g.lineCap = 'round'; g.strokeStyle = 'rgba(30,18,6,.85)'; g.lineWidth = 1.1 * s; g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke();
    g.strokeStyle = '#7A5A34'; g.lineWidth = 0.6 * s; g.stroke();
    const l = len * s; g.beginPath(); g.moveTo(b[0], b[1]); g.lineTo(b[0] + l, b[1] + l * 0.26); g.lineTo(b[0] + l * 0.2, b[1] + l * 0.56); g.lineTo(b[0], b[1] + l * 0.62); g.closePath();
    g.fillStyle = colour; g.fill(); g.lineWidth = Math.max(1, 0.35 * s); g.strokeStyle = 'rgba(30,18,6,.7)'; g.stroke();
    g.beginPath(); g.moveTo(b[0], b[1] + l * 0.3); g.lineTo(b[0] + l * 0.6, b[1] + l * 0.42); g.strokeStyle = 'rgba(255,255,255,.25)'; g.stroke();
  }
  // fallen stone: small blocks of the wall's own stuff, lit by the same sun, round (cx, cy) within `spread` cells
  function chunks(pt, set, cx, cy, sx, sy, n, R, s) {
    const { g, P, poly } = pt, base = set.face.avg, list = [];
    for (let i = 0; i < n; i++) { const a = 0.025 + R() * 0.04, b = 0.02 + R() * 0.035; list.push({ x: cx + (R() - 0.5) * 2 * sx, y: cy + (R() - 0.5) * 2 * sy, a, b, hgt: 1.2 + R() * 2.6, t: R() * 0.24 - 0.12 }); }
    list.sort((p, q) => (p.x + p.y) - (q.x + q.y));
    for (const c of list) {
      const x0 = c.x - c.a, x1 = c.x + c.a, y0 = c.y - c.b, y1 = c.y + c.b, z = c.hgt, m = c.t < 0 ? darken(base, -c.t) : lighten(base, c.t);
      g.fillStyle = 'rgba(12,8,2,.32)'; poly(g, [P(x0, y0, 0), P(x1 + 0.02, y0, 0), P(x1 + 0.03, y1 + 0.01, 0), P(x0 + 0.01, y1 + 0.01, 0)]); g.fill();
      poly(g, [P(x0, y1, 0), P(x1, y1, 0), P(x1, y1, z), P(x0, y1, z)]); g.fillStyle = m; g.fill();
      poly(g, [P(x1, y0, 0), P(x1, y1, 0), P(x1, y1, z), P(x1, y0, z)]); g.fillStyle = darken(m, 0.34); g.fill();
      poly(g, [P(x0, y0, z), P(x1, y0, z), P(x1, y1, z), P(x0, y1, z)]); g.fillStyle = lighten(m, 0.16); g.fill();
      g.lineWidth = Math.max(1, 0.3 * s); g.strokeStyle = 'rgba(30,20,8,.35)'; g.stroke();
    }
  }
  // the heap of what fell, along the line: the rubble picture where the world has one of its own stuff, else blocks
  function heap(pt, set, spots, state, R, s) {
    const g = pt.g;
    for (const [x, y, ax] of spots) {
      if (set.rubble) {
        const q = pt.P(x, y, 0), m = set.rubble, dw = 2 * HW * s * 0.44 * (state === 'ruin' ? 1 : 0.6) * (0.9 + R() * 0.25), dh = dw * m.h / m.w, flip = R() < 0.5;
        if (!m.dim) { const dk = document.createElement('canvas'); dk.width = m.w; dk.height = m.h; const x2 = dk.getContext('2d'); x2.drawImage(m.c, 0, 0); x2.globalCompositeOperation = 'source-atop'; x2.fillStyle = 'rgba(30,20,10,.22)'; x2.fillRect(0, 0, m.w, m.h); m.dim = dk; }   // out of the studio's light, into the scene's
        g.fillStyle = 'rgba(12,8,2,.3)'; g.beginPath(); g.ellipse(q[0] + dw * 0.06, q[1] + dh * 0.1, dw * 0.5, dw * 0.2, 0, 0, TAU); g.fill();
        g.save(); g.translate(q[0], q[1] + dh * 0.16); if (flip) g.scale(-1, 1); g.drawImage(m.dim, -dw / 2, -dh * 0.62, dw, dh); g.restore();
      } else {
        const big = state === 'ruin';
        chunks(pt, set, x, y, ax === 'x' ? 0.2 : 0.09, ax === 'y' ? 0.2 : 0.09, big ? 9 : 5, R, s);
      }
    }
  }
  // the boxes, back to front: each group (a run, a post) in its own order, the groups by depth
  function drawGroups(pt, groups, set, L, state, s) {
    const crowned = state === 'ok' || state === 'crack', ch = set.crown ? crownH(set.crown, L) : 0;
    groups.sort((a, b) => a.d - b.d);
    const R = rng(L.set * 31 + groups.length * 977 + (state === 'crack' ? 5 : 1));
    const gapsFor = (a0, a1) => { if (state !== 'crack') return null; const out = []; for (let a = a0 + 0.06 + R() * 0.2; a < a1 - 0.1; a += 0.22 + R() * 0.3) out.push([a, a + 0.07 + R() * 0.06]); return out; };
    for (const gr of groups) for (const b of gr.boxes) {
      if (b.kind === 'crown') {                              // a crown picture along one edge (far edges darker, behind the walk)
        if (!set.crown || !crowned) continue;
        const gaps = b.gaps ? gapsFor(b.a0, b.a1) : null;
        pt.crown(set.crown, b.plane, b.fixed, b.a0, b.a1, b.z, ch, b.dark, gaps); continue;
      }
      if (b.kind === 'barrier') { pt.barrier(b.axis, b.a0, b.a1, b.z, b.hgt, b.alpha); continue; }
      if (b.kind === 'flag') { wallFlag(pt, s, b.x, b.y, b.z, b.colour, 6.5); continue; }
      if (b.kind === 'light') { const p = pt.P(b.x, b.y, b.z), gg = pt.g, r = 2.6 * s, gd = gg.createRadialGradient(p[0], p[1], 0, p[0], p[1], r * 2.4); gd.addColorStop(0, 'rgba(223,252,255,1)'); gd.addColorStop(0.35, 'rgba(92,232,255,.7)'); gd.addColorStop(1, 'rgba(92,232,255,0)'); gg.fillStyle = gd; gg.beginPath(); gg.arc(p[0], p[1], r * 2.4, 0, TAU); gg.fill(); continue; }
      const post = b.kind === 'post', core = b.kind === 'core', trim = b.kind === 'cope' || b.kind === 'plinth';
      const m = post ? set.post : set.face, mode = post && set.post !== set.face ? 'post' : core ? 'core' : trim ? 'trim' : 'tile';
      pt.side(b, 'L', mode, m); pt.side(b, 'R', mode, m);
      pt.lid(b, core ? set.face : b.kind === 'mer' ? set.face : set.top, core ? 'core' : '');
    }
  }
  // merlons along both edges of a coping from a to b on an axis, placed by the cell's own coordinates so they carry on
  // across cells (a row of stakes for a timber world with no crown picture)
  function merlons(L, axis, a, b, edge, z, R, crack) {
    const out = [], step = L.timber ? 0.1 : 0.2, hw = L.timber ? 0.027 : 0.052, up = L.timber ? 5.5 : 4.4, th = L.timber ? 0.035 : 0.045;
    for (let k = Math.ceil((a + 0.5) / step - 0.25) * step - 0.5 + step / 2; k + hw <= b + 1e-6; k += step) {
      if (k - hw < a - 1e-6 || (crack && R() < 0.3)) continue;
      out.push(axis === 'x' ? { x0: k - hw, x1: k + hw, y0: edge - th, y1: edge + th, z0: z, z1: z + up, kind: 'mer', full: z + up } : { x0: edge - th, x1: edge + th, y0: k - hw, y1: k + hw, z0: z, z1: z + up, kind: 'mer', full: z + up });
    }
    return out;
  }
  const PL = 5, COPE = 2.4;                                  // the plinth's height and the coping's, in px
  // a length of whole wall along an axis from a to b: plinth, wall, band, coping, crown (and the barrier)
  function runGroup(L, set, lvl, axis, a, b, H, state, R, crack) {
    const T = L.t, boxes = [], X = (p, q, t, z0, z1, kind, extra) => Object.assign(axis === 'x' ? { x0: p, x1: q, y0: -t, y1: t } : { x0: -t, x1: t, y0: p, y1: q }, { z0, z1, kind, axis, full: H }, extra || {});
    const pl = lvl >= 2 && !L.timber ? PL : 0, ct = T + 0.024;
    if (pl) boxes.push(X(a, b, T + 0.03, 0, pl, 'plinth'));
    boxes.push(X(a, b, T, pl, H, 'run', { cracks: crack, band: lvl >= 3, straps: lvl >= 2 && L.timber }));
    boxes.push(X(a, b, ct, H, H + COPE, 'cope'));
    const z = H + COPE, far = -ct + 0.01, near = ct - 0.01;
    const crownAt = (fixed, dark) => ({ kind: 'crown', plane: axis === 'x' ? 'L' : 'R', fixed, a0: a, a1: b, z, dark, gaps: true });
    if (L.crown === 'tex' && set.crown) boxes.push(crownAt(axis === 'x' ? -ct : -ct, true));
    else if (L.crown !== 'none') boxes.push(...merlons(L, axis, a, b, far + 0.035, z, R, crack));
    if (L.space && state === 'ok') boxes.push({ kind: 'barrier', axis, a0: a, a1: b, z, hgt: 5 + lvl * 2.5, alpha: 0.32 + lvl * 0.08 });
    if (L.crown === 'tex' && set.crown) boxes.push(crownAt(axis === 'x' ? ct : ct, axis !== 'x'));
    else if (L.crown !== 'none') boxes.push(...merlons(L, axis, a, b, near - 0.035, z, R, crack));
    const m = (a + b) / 2; return { d: axis === 'x' ? m : m, boxes };
  }
  // a post where a line ends, turns or meets another: wider, a little taller, the post picture on each side, a cap
  function postGroup(L, set, lvl, H, state, colour, flag, crack) {
    const T = L.t, p = T + 0.055, ph = H + 5, boxes = [], pl = lvl >= 2 && !L.timber ? PL : 0;
    if (pl) boxes.push({ x0: -p - 0.03, x1: p + 0.03, y0: -p - 0.03, y1: p + 0.03, z0: 0, z1: pl, kind: 'plinth', full: ph });
    boxes.push({ x0: -p, x1: p, y0: -p, y1: p, z0: pl, z1: ph, kind: 'post', full: ph, cracks: crack, band: lvl >= 3, straps: lvl >= 2 && L.timber });
    const c = p + 0.028; boxes.push({ x0: -c, x1: c, y0: -c, y1: c, z0: ph, z1: ph + COPE, kind: 'cope', full: ph });
    const z = ph + COPE;
    if (L.crown === 'tex' && set.crown) { boxes.push({ kind: 'crown', plane: 'L', fixed: -c, a0: -c, a1: c, z, dark: true }, { kind: 'crown', plane: 'R', fixed: -c, a0: -c, a1: c, z, dark: true }); }
    else if (L.crown !== 'none') { const q = 0.07, u = L.timber ? 5.5 : 4.4; for (const [x, y] of [[-c, -c], [c - q, -c], [-c, c - q], [c - q, c - q]]) boxes.push({ x0: x, x1: x + q, y0: y, y1: y + q, z0: z, z1: z + u, kind: 'mer', full: z + u }); }
    if (L.space) boxes.push({ kind: 'light', x: 0, y: 0, z: z + 1 });
    if (L.crown === 'tex' && set.crown) boxes.push({ kind: 'crown', plane: 'L', fixed: c, a0: -c, a1: c, z, dark: false }, { kind: 'crown', plane: 'R', fixed: c, a0: -c, a1: c, z, dark: true });
    if (flag && (lvl >= 3 || (lvl >= 2 && !L.space))) boxes.push({ kind: 'flag', x: 0, y: 0, z: z + (set.crown ? 2 : 0), colour });
    void state;
    return { d: 0, boxes, h: z };
  }
  // what is left of a run or a post: pieces of uneven height showing the core, or a knee-high stump
  function brokenGroup(L, lvl, axis, a, b, H, state, R, wide) {
    const T = wide || L.t, boxes = [], pl = lvl >= 2 && !L.timber ? PL : 0;
    const X = (p, q, z0, z1, kind) => (axis === 'x' ? { x0: p, x1: q, y0: -T, y1: T, z0, z1, kind, axis, full: H } : axis === 'y' ? { x0: -T, x1: T, y0: p, y1: q, z0, z1, kind, axis, full: H } : { x0: p, x1: q, y0: p, y1: q, z0, z1, kind, full: H });
    if (pl) boxes.push(Object.assign(X(a, b, 0, pl, 'plinth'), axis === 'x' ? { y0: -T - 0.03, y1: T + 0.03 } : axis === 'y' ? { x0: -T - 0.03, x1: T + 0.03 } : { x0: a - 0.03, x1: b + 0.03, y0: a - 0.03, y1: b + 0.03 }));
    const n = axis ? Math.max(1, Math.round((b - a) / 0.15)) : 1;
    for (let i = 0; i < n; i++) {
      const lo = state === 'ruin' ? 2.5 + R() * 4 : H * (0.34 + 0.32 * R());
      const p = a + (b - a) * i / n, q = a + (b - a) * (i + 1) / n;
      boxes.push(axis ? X(p, q, pl, Math.max(pl + 1.5, lo), 'core') : X(a, b, pl, Math.max(pl + 1.5, lo), 'core'));
    }
    return { d: axis ? (a + b) / 2 : 0, boxes };
  }
  function wall(o) {
    const lvl = clamp(o.lvl | 0 || 1, 1, 3), mask = (o.mask | 0) & 15, arms = (mask | (o.gate | 0)) & 15, s = o.scale || 3, colour = /^#[0-9a-f]{6}$/i.test(o.colour || '') ? o.colour : '#C8102E';
    const state = o.state === 'hurt' ? 'half' : o.state || 'ok', L = o.look || look(null);
    const w = Math.ceil((2 * HW + 46) * s), h = Math.ceil(104 * s), ox = (HW + 8) * s, oy = h - (HH + 17) * s;
    const set = wallSet(o, L), pt = WallPaint(w, h, ox, oy, s, L, set, state, colour);
    const T = L.t, H = L.h, E = 0.5 + EPS, straight = arms === 5 || arms === 10, whole = state === 'ok' || state === 'crack', crack = state === 'crack';
    const R = rng(arms * 2654435761 + lvl * 97 + (state === 'half' ? 11 : state === 'ruin' ? 23 : 3));
    const groups = [], spans = [];
    const bits = (arms & 1) + (arms >> 1 & 1) + (arms >> 2 & 1) + (arms >> 3 & 1), pq = T + 0.055;
    if (straight) spans.push([arms === 10 ? 'x' : 'y', -E, E]);
    else {
      if (arms & 1) spans.push(['y', -E, -pq]); if (arms & 8) spans.push(['x', -E, -pq]); if (arms & 2) spans.push(['x', pq, E]); if (arms & 4) spans.push(['y', pq, E]);
      if (!arms) { spans.push(['x', -0.38, -pq]); spans.push(['x', pq, 0.38]); }
    }
    for (const [ax, a, b] of spans) {
      const gr = whole ? runGroup(L, set, lvl, ax, a, b, H, state, R, crack) : brokenGroup(L, lvl, ax, a, b, H, state, R);
      gr.d = (a + b) / 2; groups.push(gr);
    }
    let top = H + COPE;
    if (!straight) {
      const gr = whole ? postGroup(L, set, lvl, H, state, colour, bits <= 2, crack) : brokenGroup(L, lvl, null, -pq, pq, H + 5, state, R);
      if (gr.h) top = gr.h; groups.push(gr);
    }
    const flat = []; for (const gr of groups) for (const b of gr.boxes) if (b.x0 != null) flat.push(b);
    wallGround(pt, flat, arms, o.base);
    // what fell: a few stones once it cracks, a heap when it is broken (the part behind the wall is drawn before it)
    const back = [], front = [];
    if (state === 'half' || state === 'ruin') {
      const off = state === 'half' ? T + 0.1 : 0;
      for (const [ax, a, b] of spans) { const m = (a + b) / 2; front.push(ax === 'x' ? [m, off, 'x'] : [off, m, 'y']); if (state === 'half') back.push(ax === 'x' ? [m, -T - 0.1, 'x'] : [-T - 0.1, m, 'y']); }
      if (!straight) front.push([off * 0.7 + (state === 'half' ? 0.06 : 0), off * 0.7 + (state === 'half' ? 0.06 : 0), null]);
      for (const l of [back, front]) l.sort((p, q) => (p[0] + p[1]) - (q[0] + q[1]));
    }
    if (back.length) heap(pt, set, back, state, R, s);
    drawGroups(pt, groups, set, L, state, s);
    if (front.length) heap(pt, set, front, state, R, s);
    if (crack) chunks(pt, set, straight ? (arms === 5 ? T + 0.09 : 0.1) : pq + 0.07, straight ? (arms === 10 ? T + 0.09 : 0.1) : pq + 0.07, 0.12, 0.05, 3, R, s);
    return { cv: pt.cv, ax: ox / w, ay: oy / h, h: whole ? top + 4 : state === 'half' ? H * 0.6 : 6 };
  }
  function gate(o) {
    const lvl = clamp(o.lvl | 0 || 1, 1, 3), s = o.scale || 3, colour = /^#[0-9a-f]{6}$/i.test(o.colour || '') ? o.colour : '#C8102E', ax = o.axis === 'y' ? 'y' : 'x', near = o.part !== 'far', L = o.look || look(null);
    const w = Math.ceil((2 * HW + 46) * s), h = Math.ceil(104 * s), ox = (HW + 8) * s, oy = h - (HH + 17) * s;
    const set = wallSet(o, L), pt = WallPaint(w, h, ox, oy, s, L, set, 'ok', colour);
    const T = L.t, H = L.h, p = T + 0.055, c = 0.5 - p + EPS, k = near ? 1 : -1, R = rng(lvl * 131 + (near ? 7 : 3));
    // the post: the wall's own post, moved to its side of the way through
    const post = postGroup(L, set, lvl, H, 'ok', colour, near, false), dx = ax === 'x' ? k * c : 0, dy = ax === 'y' ? k * c : 0;
    for (const b of post.boxes) { if (b.x0 != null) { b.x0 += dx; b.x1 += dx; b.y0 += dy; b.y1 += dy; } else if (b.kind === 'crown') { if (b.plane === 'L') { b.fixed += dy; b.a0 += dx; b.a1 += dx; } else { b.fixed += dx; b.a0 += dy; b.a1 += dy; } } else { b.x += dx; b.y += dy; } }
    post.d = k * c;
    wallGround(pt, post.boxes.filter(b => b.x0 != null), 0, o.base);
    const groups = [post];
    if (near) {                                              // the lintel, from post to post over the way through, coped and crowned like the wall
      const lin = runGroup(L, set, lvl, ax, -c + p, c - p, H, 'ok', R, false);
      lin.boxes = lin.boxes.filter(b => b.kind !== 'plinth'); for (const b of lin.boxes) if (b.kind === 'run') { b.z0 = H - 7; b.band = lvl >= 3; b.straps = false; }
      lin.d = 0; groups.push(lin);
    }
    drawGroups(pt, groups, set, L, 'ok', s);
    return { cv: pt.cv, ax: ox / w, ay: oy / h, h: post.h, dy: k * c * HH };
  }

  // a length of wall for a card: three cells of a straight run in the world's look, cropped (BATTLES.md 25)
  function wallCard(o, size) {
    const a = wall(Object.assign({}, o, { mask: 10, gate: 0, state: 'ok' })), k = a.cv.width, dx = 2 * HW * (o.scale || 3) * 0.5, dy = 2 * HH * (o.scale || 3) * 0.5;
    const cv = document.createElement('canvas'); cv.width = k + 2 * dx; cv.height = a.cv.height + 2 * dy; const g = cv.getContext('2d');
    g.drawImage(a.cv, 0, 0); g.drawImage(a.cv, dx, dy); g.drawImage(a.cv, 2 * dx, 2 * dy);
    return crop(cv, size);
  }

  return { draw, card, gateCard, wallCard, wall, gate, look, kit, HW, RATIO };
})();
if (typeof window !== 'undefined') window.BattlePieces = BattlePieces;
