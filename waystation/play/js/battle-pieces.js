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
    const d = draw(id, lvl, colour, id === 'wall' ? 10 : 0, 3), g0 = d.cv.getContext('2d', { willReadFrequently: true }), W = d.cv.width, H = d.cv.height;
    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    try { const px = g0.getImageData(0, 0, W, H).data; for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) if (px[(y * W + x) * 4 + 3] > 40) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } } catch (e) { x1 = -1; }
    if (x1 < 0) { x0 = 0; y0 = 0; x1 = W; y1 = H; }
    const n = size || 160, bw = x1 - x0 + 4, bh = y1 - y0 + 4, k = Math.min(n * 0.88 / bw, n * 0.88 / bh);
    out = document.createElement('canvas'); out.width = n; out.height = n;
    const g = out.getContext('2d'); g.imageSmoothingQuality = 'high';
    g.drawImage(d.cv, x0 - 2, y0 - 2, bw, bh, (n - bw * k) / 2, (n - bh * k) / 2 + n * 0.02, bw * k, bh * k);
    cards.set(key, out);
    return out;
  }

  // ---------------------------------------------------------------- walls that join (BATTLES.md 19)
  // BattlePieces.wall({ img, box, lvl, mask, colour, scale, state, base }) -> { cv, ax, ay, h }
  // One cell of a wall as lit boxes: a core, an arm to each neighbouring wall cell (mask bits 1 north, 2 east, 4 south,
  // 8 west: the cell above, to the right, below, to the left on the grid) reaching the cell's edge so two cells meet
  // with no seam, a taller post where a line ends or turns, battlements from level 2, a band in the owner's colour at
  // level 3. Its faces carry the material of `img` (the world's own wall picture; `box` is its opaque part, in px),
  // lit from the upper left like every picture of the town; without a picture, the level's stone or timber colours.
  // state: 'ok' | 'hurt' (lower, battlements gone) | 'ruin' (a low line of rubble, so the line still reads).
  // The shadow on the ground (to the lower right) and a skirt of trodden earth are in the same picture.
  const wallMat = new Map();
  function material(img, box, lvl) {
    if (!img) return null;
    let m = wallMat.get(img); if (m) return m;
    try {
      const W = img.naturalWidth || img.width, H = img.naturalHeight || img.height, b = box || { x0: 0, y0: 0, x1: W, y1: H };
      const bw = b.x1 - b.x0, bh = b.y1 - b.y0, n = 64, c = document.createElement('canvas'); c.width = c.height = n;
      const g = c.getContext('2d', { willReadFrequently: true });
      // the heart of the picture, where it is all wall: taken four times mirrored so the tile repeats without an edge
      const sx = b.x0 + bw * 0.34, sy = b.y0 + bh * 0.42, sw = bw * 0.3, sh = bh * 0.3;
      for (const [fx, fy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) { g.save(); g.translate(fx < 0 ? n : 0, fy < 0 ? n : 0); g.scale(fx, fy); g.drawImage(img, sx, sy, sw, sh, 0, 0, n / 2, n / 2); g.restore(); }
      const d = g.getImageData(0, 0, n, n).data; let r = 0, gg = 0, bl = 0, k = 0;
      for (let i = 0; i < d.length; i += 4) { if (d[i + 3] < 200) continue; r += d[i]; gg += d[i + 1]; bl += d[i + 2]; k++; }
      if (k < n * n * 0.5) { m = null; } else m = { tile: c, avg: hex(r / k, gg / k, bl / k) };
    } catch (e) { m = null; }
    wallMat.set(img, m);
    return m;
  }
  function wall(o) {
    const lvl = clamp(o.lvl | 0 || 1, 1, 3), mask = o.mask | 0, s = o.scale || 3, state = o.state || 'ok', colour = /^#[0-9a-f]{6}$/i.test(o.colour || '') ? o.colour : '#C8102E';
    const w = Math.ceil(2 * HW * s + 30 * s), h = Math.ceil(96 * s), cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const g = cv.getContext('2d'), ox = w / 2 - 4 * s, oy = h - HH * s - 12 * s;
    const mat = material(o.img, o.box, lvl), plain = MAT[lvl - 1], body = mat ? mat.avg : plain.left, pat = mat ? g.createPattern(mat.tile, 'repeat') : null;
    const P = (x, y, z) => [ox + (x - y) * HW * s, oy + (x + y) * HH * s - z * s];
    const T = lvl === 1 ? 0.13 : lvl === 2 ? 0.16 : 0.19, bits = (mask & 1) + (mask >> 1 & 1) + (mask >> 2 & 1) + (mask >> 3 & 1);
    const straight = mask === 5 || mask === 10, H0 = [19, 25, 31][lvl - 1], Hw = state === 'ruin' ? 4.5 : state === 'hurt' ? H0 * 0.72 : H0;
    const boxes = [], add = (x0, y0, x1, y1, z1, kind) => boxes.push({ x0, y0, x1, y1, z0: kind === 'm' ? Hw : 0, z1, kind: kind || 'w' });
    if (mask & 1) add(-T, -0.5, T, -T, Hw); if (mask & 8) add(-0.5, -T, -T, T, Hw); if (mask & 2) add(T, -T, 0.5, T, Hw); if (mask & 4) add(-T, T, T, 0.5, Hw);
    if (!mask) { add(-0.34, -T, -T, T, Hw); add(T, -T, 0.34, T, Hw); }
    // the core: a post where the line ends or turns (taller, a little wider), plain wall where it runs straight through
    const post = !straight && state !== 'ruin', pt = post ? T * 1.28 : T, ph = post ? Hw + (state === 'hurt' ? 2 : bits <= 1 ? 7 : 5) : Hw;
    add(-pt, -pt, pt, pt, ph, post ? 'p' : 'w');
    if (state === 'ok') {                                   // battlements along the arms from level 2; at level 1 a row of stakes
      const hw = lvl === 1 ? 0.026 : 0.05, th = lvl === 1 ? T * 0.55 : T, up = lvl === 1 ? 5.5 : 4.2;
      const mer = (x, y, along) => boxes.push({ x0: x - (along ? hw : th), x1: x + (along ? hw : th), y0: y - (along ? th : hw), y1: y + (along ? th : hw), z0: Hw, z1: Hw + up, kind: 'm' });
      if (lvl === 1 && !mask) for (const k of [0.1, 0.2, 0.3]) { mer(-k, 0, true); mer(k, 0, true); }
      if (lvl === 1) mer(0, 0, true);
      for (const k of lvl === 1 ? [0.1, 0.2, 0.3, 0.4, 0.5] : [0.27, 0.43]) { if (mask & 1) mer(0, -k, false); if (mask & 4) mer(0, k, false); if (mask & 8) mer(-k, 0, true); if (mask & 2) mer(k, 0, true); }
    }
    boxes.sort((a, b) => ((a.x0 + a.x1 + a.y0 + a.y1) - (b.x0 + b.x1 + b.y0 + b.y1)) || (a.z0 - b.z0));
    const poly = pts => { g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.closePath(); };
    // the ground it stands in: the shadow it throws to the lower right, then a skirt of trodden earth round its foot
    g.save(); g.filter = `blur(${1.6 * s}px)`; g.fillStyle = 'rgba(12,8,2,.34)';
    for (const b of boxes) { if (b.kind === 'm') continue; const d = 0.012 * b.z1 + 0.05; poly([P(b.x0, b.y0, 0), P(b.x1 + d, b.y0, 0), P(b.x1 + d, b.y1 + d * 0.35, 0), P(b.x0, b.y1 + d * 0.35, 0)]); g.fill(); }
    g.restore();
    g.save(); g.filter = `blur(${0.9 * s}px)`; g.globalAlpha = 0.6; g.fillStyle = o.base || mix(body, '#5A4630', 0.6);
    for (const b of boxes) { if (b.kind === 'm') continue; const e = 0.055; poly([P(b.x0 - e, b.y0 - e, 0), P(b.x1 + e, b.y0 - e, 0), P(b.x1 + e, b.y1 + e, 0), P(b.x0 - e, b.y1 + e, 0)]); g.fill(); }
    g.restore();
    const face = (pts, skew, shade, lit, foot) => {
      g.save(); poly(pts); g.clip();
      if (pat) { g.save(); g.transform(1, skew * RATIO, 0, 1, 0, 0); g.scale(s * 0.42, s * 0.42); g.fillStyle = pat; g.fillRect(-w * 3, -h * 3, w * 9, h * 9); g.restore(); } else { g.fillStyle = body; g.fillRect(0, 0, w, h); }
      if (state === 'ruin') { g.fillStyle = 'rgba(40,30,20,.3)'; g.fillRect(0, 0, w, h); }
      else {                                                 // courses of stone, or the gaps between upright timbers
        g.save(); g.transform(1, skew * RATIO, 0, 1, 0, 0); g.lineWidth = Math.max(1, 0.4 * s);
        const step = (lvl === 1 ? 3.4 : 5.2) * s; g.beginPath();
        if (lvl === 1) for (let x = -w; x < w * 2; x += step) { g.moveTo(x, -h); g.lineTo(x, h * 2); }
        else { for (let y = -h; y < h * 2; y += step) { g.moveTo(-w, y); g.lineTo(w * 2, y); } }
        g.strokeStyle = 'rgba(24,14,4,.2)'; g.stroke();
        if (lvl > 1) { g.beginPath(); let row = 0; for (let y = -h; y < h * 2; y += step, row++) for (let x = -w + (row % 2) * step; x < w * 2; x += step * 2) { g.moveTo(x, y); g.lineTo(x, y + step); } g.strokeStyle = 'rgba(24,14,4,.13)'; g.stroke(); }
        g.restore();
      }
      if (shade) { g.fillStyle = `rgba(18,10,2,${shade})`; g.fillRect(0, 0, w, h); }
      if (lit) { g.fillStyle = `rgba(255,240,205,${lit})`; g.fillRect(0, 0, w, h); }
      if (foot) { const y1 = Math.max(pts[2][1], pts[3][1]), gr = g.createLinearGradient(0, y1 - 7 * s, 0, y1); gr.addColorStop(0, 'rgba(10,6,0,0)'); gr.addColorStop(1, 'rgba(10,6,0,.38)'); g.fillStyle = gr; g.fillRect(0, 0, w, h); }
      g.restore();
    };
    for (const b of boxes) {
      const m = b.kind === 'm', top = lighten(body, state === 'ruin' ? 0.02 : 0.2);
      face([P(b.x0, b.y1, b.z1), P(b.x1, b.y1, b.z1), P(b.x1, b.y1, b.z0), P(b.x0, b.y1, b.z0)], 1, 0.06, 0.1, !m);        // the face to the lower left, in the light
      face([P(b.x1, b.y1, b.z1), P(b.x1, b.y0, b.z1), P(b.x1, b.y0, b.z0), P(b.x1, b.y1, b.z0)], -1, 0.36, 0, !m);         // the face to the lower right, in shade
      if (lvl === 3 && !m && state === 'ok' && b.z1 > 20) {                                                                   // the owner's colour, a band under the battlements
        const za = b.z1 - 8, zb = b.z1 - 5;
        g.fillStyle = colour; poly([P(b.x0, b.y1, zb), P(b.x1, b.y1, zb), P(b.x1, b.y1, za), P(b.x0, b.y1, za)]); g.fill();
        g.fillStyle = darken(colour, 0.3); poly([P(b.x1, b.y1, zb), P(b.x1, b.y0, zb), P(b.x1, b.y0, za), P(b.x1, b.y1, za)]); g.fill();
      }
      const tp = [P(b.x0, b.y0, b.z1), P(b.x1, b.y0, b.z1), P(b.x1, b.y1, b.z1), P(b.x0, b.y1, b.z1)];
      g.save(); poly(tp); g.clip(); g.fillStyle = top; g.fillRect(0, 0, w, h);
      if (pat) { g.globalAlpha = 0.3; g.save(); g.scale(s * 0.42, s * 0.42); g.fillStyle = pat; g.fillRect(0, 0, w * 3, h * 3); g.restore(); g.globalAlpha = 1; }
      g.restore();
      poly(tp); g.lineWidth = Math.max(1, 0.45 * s); g.strokeStyle = 'rgba(20,12,4,.32)'; g.stroke();
      g.beginPath(); g.moveTo(...tp[0]); g.lineTo(...tp[3]); g.strokeStyle = 'rgba(255,246,220,.4)'; g.stroke();                   // the edge that catches the sun
      if (state === 'ruin') {                                // broken stone on the stump
        let st = (mask * 2654435761 + lvl * 97 + Math.round((b.x0 + b.y0) * 100)) >>> 0 || 3; const rnd = () => { st ^= st << 13; st >>>= 0; st ^= st >>> 17; st ^= st << 5; st >>>= 0; return st / 4294967296; };
        for (let i = 0; i < 5; i++) { const x = b.x0 + (b.x1 - b.x0) * rnd(), y = b.y0 + (b.y1 - b.y0) * rnd(), q = P(x, y, b.z1), rr = (1.6 + rnd() * 2.2) * s; g.fillStyle = 'rgba(14,8,2,.32)'; g.beginPath(); g.ellipse(q[0] + 0.6 * s, q[1] + 0.5 * s, rr, rr * 0.6, 0, 0, TAU); g.fill(); g.fillStyle = mix(body, rnd() < 0.5 ? '#ffffff' : '#000000', 0.12 + rnd() * 0.18); g.beginPath(); g.ellipse(q[0], q[1] - 0.8 * s, rr, rr * 0.62, rnd() * 3, 0, TAU); g.fill(); }
      }
    }
    return { cv, ax: ox / w, ay: oy / h, h: ph };
  }

  return { draw, card, wall, HW, RATIO };
})();
if (typeof window !== 'undefined') window.BattlePieces = BattlePieces;
