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

  // ---------------------------------------------------------------- walls as textured geometry (BATTLES.md 20)
  // BattlePieces.wall({ tex, img, box, lvl, mask, gate, colour, scale, state, base }) -> { cv, ax, ay, h }
  // One cell of a wall, built here as geometry and clothed in the world's wall TEXTURES (art pack group `battle`, ids
  // wt_<level>_<kind>; tools/walltex-briefs.mjs): the long faces from `face`, tiled along the run by the cell's own
  // coordinates (the texture repeats a whole number of times in a cell, so courses and joints carry on across cells);
  // the walk from `top`; the battlement or the stake tips cut from `crown` along both edges of the walk; a post from
  // `post` where a line ends, turns or meets another; `rubble` when it has fallen. Whatever is missing is made from
  // what there is: without `face`, the material of the world's wall picture (`img`, `box`), and without that the
  // level's plain colours; without `crown`, built merlons (stakes at level 1). So a world is right at every stage of
  // its pictures arriving.
  //   mask   which neighbouring cells hold wall: 1 the row above (north, -y), 2 the column after (east, +x), 4 the row
  //          below (south, +y), 8 the column before (west, -x). gate: the same bits for a neighbouring GATE cell (an
  //          open cell between two ends of a line): the wall runs on to that edge too.
  //   state  'ok' | 'crack' (cracks, merlons missing) | 'half' (broken down to half its height) | 'ruin' (a stump and
  //          its rubble, so the line still reads). 'hurt' is read as 'half'.
  // One sun for the whole scene, upper left: the face to the lower left is lit, the face to the lower right is in
  // shade, and the shadow falls along +x (to the lower right) with a length that follows the height. Shadow and the
  // dark at the foot stop exactly at a cell edge the wall runs through, so along a run they are one strip.
  // BattlePieces.gate({ tex, img, box, lvl, axis, part, colour, scale }) -> the same: the gateway in the open cell,
  // axis 'x' | 'y' (the line it stands in), part 'far' (the post behind) | 'near' (the post in front and the lintel).
  const TRUE = HW * Math.SQRT2, UP = Math.sqrt(1 - RATIO * RATIO);   // a cell's edge in px before the camera; what a px of height keeps
  const WALL_T = [0.13, 0.16, 0.19], WALL_H = [19, 25, 31], WALL_PER = [0.5, 1, 1], EPS = 0.02;
  const mats = new WeakMap(), plainMat = new Map();
  function avgOf(c) {
    try { const k = document.createElement('canvas'); k.width = k.height = 4; const x = k.getContext('2d', { willReadFrequently: true }); x.drawImage(c, 0, 0, 4, 4); const d = x.getImageData(0, 0, 4, 4).data; let r = 0, g = 0, b = 0, n = 0; for (let i = 0; i < d.length; i += 4) { if (d[i + 3] < 128) continue; r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; } return n ? hex(r / n, g / n, b / n) : '#8A8172'; } catch (e) { return '#8A8172'; }
  }
  const sizeOf = c => ({ w: c.naturalWidth || c.width, h: c.naturalHeight || c.height });
  // the face made from the world's wall picture (its heart, mirrored into a tile, courses or timber gaps drawn over)
  function madeFace(img, box, lvl) {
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
    if (!ok) { g.clearRect(0, 0, n, n); g.fillStyle = MAT[lvl - 1].left; g.fillRect(0, 0, n, n); }
    g.lineWidth = 1.5; g.strokeStyle = 'rgba(24,14,4,.24)'; g.beginPath();
    if (lvl === 1) for (let x = 0; x <= n; x += n / 8) { g.moveTo(x, 0); g.lineTo(x, n); }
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
  function wallSet(o, lvl) {
    const t = o.tex || {};
    let face = matOf(t.face);
    if (!face) { const key = o.img || lvl; let c = (o.img ? mats.get(o.img) : plainMat.get(key)); if (!c) { c = matOf(madeFace(o.img, o.box, lvl)); c.made = true; if (o.img) mats.set(o.img, c); else plainMat.set(key, c); } face = c; }
    return { face, top: matOf(t.top) || topFrom(face), crown: matOf(t.crown, 'crown'), post: matOf(t.post) || face, rubble: matOf(t.rubble), made: !!face.made };
  }
  function rng(seed) { let st = (seed >>> 0) || 7; return () => { st ^= st << 13; st >>>= 0; st ^= st >>> 17; st ^= st << 5; st >>>= 0; return st / 4294967296; }; }

  // the painter: boxes in grid units from the cell's centre, z in world px, drawn back to front
  function WallPaint(w, h, ox, oy, s, lvl, set, state, colour) {
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const g = cv.getContext('2d'), Hf = WALL_H[lvl - 1], per = WALL_PER[lvl - 1];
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
    const R = rng(lvl * 7919 + 13);
    const api = {
      cv, g, P, poly, quad,
      // one upright side of a box. side 'L' is the plane y = y1 (to the lower left, lit), 'R' the plane x = x1 (to the
      // lower right, in shade). mode: 'tile' (the wall's face), 'post' (the post picture, whole), 'core' (broken stone)
      side(b, side, mode, m) {
        const L = side === 'L', a0 = L ? b.x0 : b.y0, a1 = L ? b.x1 : b.y1, at = L ? (a, z) => P(a, b.y1, z) : (a, z) => P(b.x1, a, z);
        const pts = [at(a0, b.z1), at(a1, b.z1), at(a1, b.z0), at(a0, b.z0)];
        g.save(); poly(g, pts); g.clip();
        g.fillStyle = m.avg; g.fillRect(0, 0, w, h);
        if (mode === 'post') { const A = L ? a0 : a1, Bq = L ? a1 : a0; quad(m.c, 0, 0, m.w, m.h, at(A, b.z1), at(Bq, b.z1), at(A, b.z0)); }
        else {
          // the picture's full height is the wall's full height: a lower wall shows its lower rows, a merlon the top rows
          const full = b.full || Hf, v1 = b.z0 >= full ? Math.min(1, (b.z1 - b.z0) / full) : 1 - b.z0 / full, v0 = b.z0 >= full ? 0 : Math.max(0, 1 - b.z1 / full);
          strip(m, m.c, at, a0, a1, L ? uX : uY, b.z0, b.z1, v0, v1);
        }
        if (mode === 'core') { g.fillStyle = 'rgba(30,20,10,.34)'; g.fillRect(0, 0, w, h); }
        if (m.lift) { g.fillStyle = 'rgba(255,236,200,' + m.lift.toFixed(3) + ')'; g.fillRect(0, 0, w, h); }
        if (!L) { g.fillStyle = 'rgba(16,10,4,' + (0.34 - m.lift * 0.4).toFixed(3) + ')'; g.fillRect(0, 0, w, h); } else { g.fillStyle = 'rgba(255,238,200,.07)'; g.fillRect(0, 0, w, h); }
        if (b.band) {                                        // the owner's colour, a band under the battlements
          g.fillStyle = L ? colour : darken(colour, 0.32); poly(g, [at(a0, b.z1 - 4.6), at(a1, b.z1 - 4.6), at(a1, b.z1 - 7.6), at(a0, b.z1 - 7.6)]); g.fill();
          g.strokeStyle = 'rgba(20,12,4,.35)'; g.lineWidth = Math.max(1, 0.3 * s); g.stroke();
        }
        if (b.z0 === 0) {                                    // the dark where it meets the ground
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
        g.beginPath(); g.moveTo(...pts[L ? 1 : 0]); g.lineTo(...pts[L ? 2 : 3]); g.strokeStyle = 'rgba(12,7,2,.22)'; g.lineWidth = Math.max(1, 0.35 * s); g.stroke();   // the corner between lit and shaded
      },
      // the top of a box: the walk along the run (axis 'x' | 'y'), or a post's own top
      lid(b, m, mode) {
        const tp = [P(b.x0, b.y0, b.z1), P(b.x1, b.y0, b.z1), P(b.x1, b.y1, b.z1), P(b.x0, b.y1, b.z1)];
        g.save(); poly(g, tp); g.clip(); g.fillStyle = m.avg; g.fillRect(0, 0, w, h);
        if (b.axis === 'y') { const th = (b.x1 - b.x0) / per, v0 = Math.max(0, 0.5 - th / 2), v1 = Math.min(1, 0.5 + th / 2); strip(m, m.c, (a, z) => P(z, a, b.z1), b.y0, b.y1, uY, b.x0, b.x1, v0, v1); }
        else if (b.axis === 'x') { const th = (b.y1 - b.y0) / per, v0 = Math.max(0, 0.5 - th / 2), v1 = Math.min(1, 0.5 + th / 2); strip(m, m.c, (a, z) => P(a, z, b.z1), b.x0, b.x1, uX, b.y1, b.y0, v0, v1); }
        else { const k = Math.min(1, (b.x1 - b.x0) / per), q = (1 - k) / 2; quad(m.c, q * m.w, q * m.h, k * m.w, k * m.h, tp[0], tp[1], tp[3]); }
        if (mode === 'core') { g.fillStyle = 'rgba(26,16,8,.42)'; g.fillRect(0, 0, w, h); } else { g.fillStyle = 'rgba(255,246,222,' + (0.1 + (m.lift || 0)).toFixed(3) + ')'; g.fillRect(0, 0, w, h); }
        g.restore();
        if (mode !== 'core') {
          poly(g, tp); g.lineWidth = Math.max(1, 0.35 * s); g.strokeStyle = 'rgba(20,12,4,.3)'; g.stroke();
          g.beginPath(); g.moveTo(...tp[0]); g.lineTo(...tp[3]); g.moveTo(...tp[0]); g.lineTo(...tp[1]); g.strokeStyle = 'rgba(255,246,220,.3)'; g.stroke();   // the edges that catch the sun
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
    };
    return api;
  }
  // the crown's height on the screen, from the picture's own proportions
  const crownH = (m, lvl) => clamp((m.y1 - m.y0) / m.w * WALL_PER[lvl - 1] * TRUE * UP * 1.8, 4, 9.5);   // a little taller than life: it has to read at a phone's size

  // shadow and the dark at the foot, for a set of boxes; `open` = the sides (mask bits) the wall runs out through
  function wallGround(pt, boxes, open, base, lvl) {
    const { g, P, poly, cv } = pt, w = cv.width, h = cv.height, q = 5, lw = Math.ceil(w / q), lh = Math.ceil(h / q);
    const lim = { x0: open & 8 ? -0.5 : -3, x1: open & 2 ? 0.5 : 3, y0: open & 1 ? -0.5 : -3, y1: open & 4 ? 0.5 : 3 };
    const ext = b => ({ x0: b.x0 <= -0.5 ? -0.9 : b.x0, x1: b.x1 >= 0.5 ? 0.9 : b.x1, y0: b.y0 <= -0.5 ? -0.9 : b.y0, y1: b.y1 >= 0.5 ? 0.9 : b.y1 });
    const soft = (draw, alpha) => {                          // drawn small and scaled up: a blur that every browser has
      const c = document.createElement('canvas'); c.width = lw; c.height = lh; const x = c.getContext('2d'); x.scale(1 / q, 1 / q); draw(x);
      g.save(); poly(g, [P(lim.x0, lim.y0, 0), P(lim.x1, lim.y0, 0), P(lim.x1, lim.y1, 0), P(lim.x0, lim.y1, 0)]); g.clip();
      g.globalAlpha = alpha; g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.drawImage(c, 0, 0, lw, lh, 0, 0, lw * q, lh * q); g.restore();
    };
    soft(x => { x.fillStyle = '#0C0802'; for (const b of boxes) { if (b.z0 > 0) continue; const e = ext(b), d = 0.017 * b.z1 + 0.03; poly(x, [P(e.x0, e.y0, 0), P(e.x1 + d, e.y0, 0), P(e.x1 + d, e.y1, 0), P(e.x0, e.y1, 0)]); x.fill(); } }, 0.36);
    soft(x => { x.fillStyle = base || '#1E150A'; for (const b of boxes) { if (b.z0 > 0) continue; const e = ext(b), k = 0.05; poly(x, [P(e.x0 - k, e.y0 - k, 0), P(e.x1 + k, e.y0 - k, 0), P(e.x1 + k, e.y1 + k, 0), P(e.x0 - k, e.y1 + k, 0)]); x.fill(); } }, 0.55);
    void lvl;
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
  function drawBoxes(pt, boxes, set, lvl, state, s) {
    const T = WALL_T[lvl - 1], ch = set.crown ? crownH(set.crown, lvl) : 0, crowned = !!set.crown && (state === 'ok' || state === 'crack');
    boxes.sort((a, b) => ((a.x0 + a.x1 + a.y0 + a.y1) - (b.x0 + b.x1 + b.y0 + b.y1)) || (a.z0 - b.z0));
    const R = rng(lvl * 31 + boxes.length * 977 + (state === 'crack' ? 5 : 1));
    const gapsFor = (a0, a1) => { if (state !== 'crack') return null; const out = []; for (let a = a0 + 0.06 + R() * 0.2; a < a1 - 0.1; a += 0.22 + R() * 0.3) out.push([a, a + 0.07 + R() * 0.06]); return out; };
    for (const b of boxes) {
      const post = b.kind === 'post', core = b.kind === 'core', mer = b.kind === 'mer', m = post ? set.post : set.face, mode = post && set.post !== set.face ? 'post' : core ? 'core' : 'tile';
      const run = crowned && b.kind === 'run', gaps = run ? gapsFor(b.axis === 'x' ? b.x0 : b.y0, b.axis === 'x' ? b.x1 : b.y1) : null;
      if (run) { if (b.axis === 'x') pt.crown(set.crown, 'L', b.y0, b.x0, b.x1, b.z1, ch, true, gaps); else pt.crown(set.crown, 'R', b.x0, b.y0, b.y1, b.z1, ch, true, gaps); }   // the far edge's crown, behind the walk
      if (crowned && post) { pt.crown(set.crown, 'L', b.y0, b.x0, b.x1, b.z1, ch, true); pt.crown(set.crown, 'R', b.x0, b.y0, b.y1, b.z1, ch, true); }
      pt.side(b, 'L', mode, m); pt.side(b, 'R', mode, m);
      pt.lid(b, core ? set.face : mer ? set.face : set.top, core ? 'core' : '');
      if (run) { if (b.axis === 'x') pt.crown(set.crown, 'L', b.y1, b.x0, b.x1, b.z1, ch, false, gaps); else pt.crown(set.crown, 'R', b.x1, b.y0, b.y1, b.z1, ch, true, gaps); }
      if (crowned && post) { pt.crown(set.crown, 'L', b.y1, b.x0, b.x1, b.z1, ch, false); pt.crown(set.crown, 'R', b.x1, b.y0, b.y1, b.z1, ch, true); }
      if (b.flag) wallFlag(pt, s, 0, 0, b.z1 + (crowned ? ch * 0.5 : 0), b.flag, 6.5);
    }
    void T;
  }
  function wall(o) {
    const lvl = clamp(o.lvl | 0 || 1, 1, 3), mask = (o.mask | 0) & 15, arms = (mask | (o.gate | 0)) & 15, s = o.scale || 3, colour = /^#[0-9a-f]{6}$/i.test(o.colour || '') ? o.colour : '#C8102E';
    const state = o.state === 'hurt' ? 'half' : o.state || 'ok';
    const w = Math.ceil((2 * HW + 46) * s), h = Math.ceil(104 * s), ox = (HW + 8) * s, oy = h - (HH + 17) * s;
    const set = wallSet(o, lvl), pt = WallPaint(w, h, ox, oy, s, lvl, set, state, colour);
    const T = WALL_T[lvl - 1], H0 = WALL_H[lvl - 1], E = 0.5 + EPS, straight = arms === 5 || arms === 10;
    const R = rng(arms * 2654435761 + lvl * 97 + (state === 'half' ? 11 : state === 'ruin' ? 23 : 3));
    const Hw = state === 'ruin' ? 3.4 : state === 'half' ? H0 * 0.52 : H0, whole = state === 'ok' || state === 'crack';
    const boxes = [], built = whole && !set.crown;
    // a length of wall along an axis from a to b; broken walls come in uneven pieces
    const run = (axis, a, b) => {
      const mk = (p, q, z, kind) => boxes.push(axis === 'x' ? { x0: p, x1: q, y0: -T, y1: T, z0: 0, z1: z, kind, axis, full: H0, cracks: state === 'crack', band: lvl === 3 && whole } : { x0: -T, x1: T, y0: p, y1: q, z0: 0, z1: z, kind, axis, full: H0, cracks: state === 'crack', band: lvl === 3 && whole });
      if (state === 'half') { const n = Math.max(1, Math.round((b - a) / 0.17)); for (let i = 0; i < n; i++) mk(a + (b - a) * i / n, a + (b - a) * (i + 1) / n, H0 * (0.36 + 0.3 * R()), 'core'); }
      else mk(a, b, Hw, state === 'ruin' ? 'core' : 'run');
      if (built) {                                           // no crown picture: merlons along both edges (a row of stakes at level 1)
        const step = lvl === 1 ? 0.1 : 0.2, hw = lvl === 1 ? 0.027 : 0.055, up = lvl === 1 ? 5.5 : 4.2, th = lvl === 1 ? T * 0.5 : 0.045;
        for (let k = Math.ceil((a + 0.5) / step - 0.25) * step - 0.5 + step / 2; k + hw <= b + 1e-6; k += step) {
          if (k - hw < a - 1e-6 || (state === 'crack' && R() < 0.3)) continue;
          for (const e of lvl === 1 ? [0] : [-T + th, T - th]) boxes.push(axis === 'x' ? { x0: k - hw, x1: k + hw, y0: e - th, y1: e + th, z0: Hw, z1: Hw + up, kind: 'mer', full: H0 } : { x0: e - th, x1: e + th, y0: k - hw, y1: k + hw, z0: Hw, z1: Hw + up, kind: 'mer', full: H0 });
        }
      }
    };
    let ph = Hw;
    if (straight) run(arms === 10 ? 'x' : 'y', -E, E);
    else {
      const bits = (arms & 1) + (arms >> 1 & 1) + (arms >> 2 & 1) + (arms >> 3 & 1), post = state !== 'ruin';
      const pt2 = post ? T + 0.055 : T;
      if (arms & 1) run('y', -E, -pt2); if (arms & 8) run('x', -E, -pt2); if (arms & 2) run('x', pt2, E); if (arms & 4) run('y', pt2, E);
      if (!arms) { run('x', -0.36, -pt2); run('x', pt2, 0.36); }
      ph = !post ? Hw : state === 'half' ? H0 * 0.7 : H0 + (bits <= 1 ? 7 : 5);
      boxes.push({ x0: -pt2, x1: pt2, y0: -pt2, y1: pt2, z0: 0, z1: ph, kind: post ? (state === 'half' ? 'core' : 'post') : 'core', full: post && state !== 'half' ? ph : H0, cracks: state === 'crack', band: lvl === 3 && whole, flag: whole && lvl >= 2 && bits <= 2 ? colour : null });
    }
    wallGround(pt, boxes.filter(b => b.kind !== 'mer'), arms, o.base, lvl);
    drawBoxes(pt, boxes, set, lvl, state, s);
    if (state === 'ruin' || state === 'half') {              // what fell: the rubble picture along the line, or broken stone
      const g = pt.g, spots = [[0, 0]]; const k = state === 'ruin' ? 1 : 0.6;
      if (arms & 1) spots.push([0, -0.32]); if (arms & 8) spots.push([-0.32, 0]); if (arms & 2) spots.push([0.32, 0]); if (arms & 4) spots.push([0, 0.32]); if (!arms) spots.push([-0.25, 0], [0.25, 0]);
      spots.sort((a, b) => (a[0] + a[1]) - (b[0] + b[1]));
      for (const [x, y] of spots) {
        const q = pt.P(x + (state === 'half' ? 0.1 : 0), y + (state === 'half' ? 0.1 : 0), 0);
        if (set.rubble) {
          const m = set.rubble, dw = 2 * HW * s * 0.44 * (state === 'ruin' ? 1 : 0.62) * (0.9 + R() * 0.25), dh = dw * m.h / m.w, flip = R() < 0.5;
          if (!m.dim) { const dk = document.createElement('canvas'); dk.width = m.w; dk.height = m.h; const x = dk.getContext('2d'); x.drawImage(m.c, 0, 0); x.globalCompositeOperation = 'source-atop'; x.fillStyle = 'rgba(30,20,10,.22)'; x.fillRect(0, 0, m.w, m.h); m.dim = dk; }   // out of the studio's light, into the scene's
          g.fillStyle = 'rgba(12,8,2,.3)'; g.beginPath(); g.ellipse(q[0] + dw * 0.06, q[1] + dh * 0.1, dw * 0.5, dw * 0.2, 0, 0, TAU); g.fill();
          g.save(); g.translate(q[0], q[1] + dh * 0.16); if (flip) g.scale(-1, 1); g.drawImage(m.dim, -dw / 2, -dh * 0.62, dw, dh); g.restore();
        } else {
          for (let i = 0; i < (state === 'ruin' ? 6 : 3); i++) { const px = q[0] + (R() - 0.5) * 15 * s, py = q[1] + (R() - 0.5) * 8 * s - 2.2 * s * k, rr = (1.5 + R() * 2.3) * s; g.fillStyle = 'rgba(14,8,2,.32)'; g.beginPath(); g.ellipse(px + 0.6 * s, py + 0.6 * s, rr, rr * 0.6, 0, 0, TAU); g.fill(); g.fillStyle = mix(set.face.avg, R() < 0.5 ? '#ffffff' : '#000000', 0.1 + R() * 0.2); g.beginPath(); g.ellipse(px, py - 0.8 * s, rr, rr * 0.62, R() * 3, 0, TAU); g.fill(); }
        }
      }
    }
    return { cv: pt.cv, ax: ox / w, ay: oy / h, h: ph + (whole ? 4 : 0) };
  }
  function gate(o) {
    const lvl = clamp(o.lvl | 0 || 1, 1, 3), s = o.scale || 3, colour = /^#[0-9a-f]{6}$/i.test(o.colour || '') ? o.colour : '#C8102E', ax = o.axis === 'y' ? 'y' : 'x', near = o.part !== 'far';
    const w = Math.ceil((2 * HW + 46) * s), h = Math.ceil(104 * s), ox = (HW + 8) * s, oy = h - (HH + 17) * s;
    const set = wallSet(o, lvl), pt = WallPaint(w, h, ox, oy, s, lvl, set, 'ok', colour);
    const T = WALL_T[lvl - 1], H0 = WALL_H[lvl - 1], p = T + 0.05, c = 0.5 - p + EPS, ph = H0 + 8, k = near ? 1 : -1;
    const boxes = [ax === 'x' ? { x0: k * c - p, x1: k * c + p, y0: -p, y1: p, z0: 0, z1: ph, kind: 'post', full: ph, band: lvl === 3, flag: near ? colour : null } : { x0: -p, x1: p, y0: k * c - p, y1: k * c + p, z0: 0, z1: ph, kind: 'post', full: ph, band: lvl === 3, flag: near ? colour : null }];
    wallGround(pt, boxes, 0, o.base, lvl);
    if (near) {                                              // the lintel, from post to post over the way through
      const t = T * 0.62, z0 = Math.max(H0 - 1, 20), z1 = z0 + 4.5;
      boxes.push(ax === 'x' ? { x0: -c, x1: c, y0: -t, y1: t, z0, z1, kind: 'run', axis: 'x', full: H0 } : { x0: -t, x1: t, y0: -c, y1: c, z0, z1, kind: 'run', axis: 'y', full: H0 });
    }
    const flagged = boxes[0].flag; boxes[0].flag = null;
    drawBoxes(pt, boxes, Object.assign({}, set, near ? {} : { crown: set.crown }), lvl, 'ok', s);
    if (flagged) { const b = boxes.find(q => q.kind === 'post'); wallFlag(pt, s, (b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, b.z1 + 2, flagged, 7); }
    return { cv: pt.cv, ax: ox / w, ay: oy / h, h: ph, dy: k * c * (ax === 'x' ? 1 : 1) * HH };
  }

  return { draw, card, gateCard, wall, gate, HW, RATIO };
})();
if (typeof window !== 'undefined') window.BattlePieces = BattlePieces;
