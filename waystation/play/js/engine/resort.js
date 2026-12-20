// ============================================================
// BUILD THE AGES — engine/resort.js: the Resort wing on the map (RESORT.md). The same file runs in the seven worlds
// (a leisure quarter beside the town) and, copied by hand, in Port Solace (a wing docked off the station).
//
// The wing is not part of the town's grid and never takes a cell from it: it stands just past the next ring of the plot
// (one cell of the unclaimed space is left for that ring's clearing; the bridge crosses it), east of the core, so it
// moves out as the plot grows and is never built over. Six deck cells, drawn in the ground layer like the town's deck
// in TOURISM.look's colours: a landing where the bridge arrives, with a sign (the place's name and its stars), and the
// five attractions around it, each standing as the picture of the building it is made from (TOURISM.attractions[].art,
// the level 2 or 3 picture when the pack has one), sized like a building of that level. An attraction being built
// stands faint and breathes; one not yet built is an empty pad. A liner's arrival lights the landing for a moment.
// A tap anywhere on the wing opens the panel (engine/input.js emits 'resort-click'; ui/tourism.js opens it).
// Reads Tourism.wing() and Sim.state; never writes them. Nothing shows before the resort opens.
// Classic script: exports the global `EngineResort`.
// ============================================================
'use strict';

const EngineResort = (() => {
  const ST = EngineStage, CELL = ST.CELL;
  // deck cells around the landing (dr, dc): the landing, then the five attraction slots in TOURISM.attractions order
  const LANDING = [0, 0], SLOTS = [[-1, 0], [1, 0], [0, 1], [-1, 1], [1, 1]];
  const depthZ = d => Math.round(d * 100);
  const S = { on: false, deck: null, glow: null, sign: null, recs: [], key: '', anchor: null, cells: new Set(), bridge: null, liners: -1, pulseT0: 0, lastCheck: 0, look: null };
  const wingOf = () => { try { return typeof Tourism !== 'undefined' && Tourism.on ? Tourism.wing() : null; } catch (e) { return null; } };
  const color = (v, d) => (ST && typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? parseInt(v.slice(1), 16) : d);

  function init() {
    if (S.on || !ST.layers) return;
    S.on = true;
    S.deck = new PIXI.Graphics(); S.deck.eventMode = 'none'; S.deck.visible = false;
    ST.layers.world.groundTop.addChild(S.deck);
    S.glow = ST.sprite(ST.glowTexture('#FFB8CF', 32), { blend: 'add', alpha: 0 });
    ST.layers.world.emissive.addChild(S.glow);
  }

  // where the wing stands: the landing two cells east of the plot's edge, on the core's row
  function anchorOf(s) {
    const p = s && s.plot; if (!s || !s.hub) return null;
    const c1 = p ? p.c1 : (s.grid[0] ? s.grid[0].length - 1 : 0);
    return { r: s.hub.r, c: c1 + 2, bridge: { r: s.hub.r, c: c1 + 1 }, edge: { r: s.hub.r, c: c1 } };
  }
  const artUrl = (art, lvl) => { for (let n = lvl; n > 1; n--) { const u = ST.assets.url('modules', `${art}@${n}`, 512); if (u) return { url: u, lvl: n }; } return { url: ST.assets.url('modules', art, 512), lvl: 1 }; };

  function clear() {
    for (const r of S.recs) r.sp.destroy();
    S.recs = []; S.cells.clear(); S.bridge = null; S.anchor = null;
    if (S.deck) { S.deck.clear(); S.deck.visible = false; }
    if (S.sign) { S.sign.destroy(); S.sign = null; }
    if (S.glow) S.glow.alpha = 0;
  }

  function rebuild(w, s) {
    clear();
    const a = anchorOf(s); if (!a) return;
    S.anchor = a; S.look = w.look || {};
    const deck = color(S.look.deck, 0x2B2236), rim = color(S.look.rim, 0xFF9DBB), bridge = color(S.look.bridge, 0x8FD3E8);
    const g = S.deck; g.visible = true;
    const cellRect = (r, c, inset, fill, alpha, line) => {
      const x = c * CELL + inset, y = r * CELL + inset, sz = CELL - inset * 2;
      g.rect(x, y, sz, sz).fill({ color: fill, alpha });
      if (line) g.rect(x, y, sz, sz).stroke({ width: 2, color: line, alpha: 0.85 });
    };
    // the bridge: a narrow walk from the plot's edge across the free ring to the landing
    const bx = a.bridge.c * CELL - CELL * 0.1, by = a.bridge.r * CELL + CELL * 0.34;
    g.rect(bx, by, CELL * 1.2, CELL * 0.32).fill({ color: bridge, alpha: 0.9 });
    g.rect(bx, by, CELL * 1.2, CELL * 0.32).stroke({ width: 1.5, color: rim, alpha: 0.7 });
    S.bridge = a.bridge;
    // the deck: the landing and the five pads
    const all = [LANDING].concat(SLOTS);
    for (const [dr, dc] of all) { const r = a.r + dr, c = a.c + dc; S.cells.add(`${r},${c}`); cellRect(r, c, 0, deck, 0.92, null); }
    for (const [dr, dc] of all) cellRect(a.r + dr, a.c + dc, CELL * 0.06, deck, 0, rim);
    // the landing's light ring
    g.circle((a.c + 0.5) * CELL, (a.r + 0.5) * CELL, CELL * 0.3).stroke({ width: 3, color: rim, alpha: 0.9 });
    // empty pads: a small plus where an attraction will stand (drawn on the diagonals: the projection turns it upright)
    w.slots.forEach((sl, i) => {
      const [dr, dc] = SLOTS[i] || SLOTS[0], r = a.r + dr, c = a.c + dc;
      if (sl.lvl < 1 && !sl.building) {
        const cx = (c + 0.5) * CELL, cy = (r + 0.5) * CELL, k = CELL * 0.12;
        g.moveTo(cx - k, cy - k).lineTo(cx + k, cy + k).moveTo(cx + k, cy - k).lineTo(cx - k, cy + k).stroke({ width: 2, color: rim, alpha: 0.55 });
        return;
      }
      const art = artUrl(sl.art, Math.max(1, sl.lvl || 1));
      const sp = new PIXI.Sprite(); sp.eventMode = 'none'; sp.visible = false; sp.zIndex = depthZ(r + c + 1);
      ST.layers.world.minis.addChild(sp);
      S.recs.push({ sp, r, c, art: sl.art, lvl: Math.max(1, sl.lvl || 1), url: art.url, building: sl.building, ready: false, box: null });
      if (art.url) ST.assets.load(art.url);
    });
    // the sign over the landing: the place's name and its stars
    const stars = Math.max(0, Math.min(5, w.stars | 0));
    // a plain Text, not the engine's bitmap font, which has no star glyphs
    S.sign = new PIXI.Text({ text: `${w.title}  ${'★'.repeat(stars)}${'☆'.repeat(5 - stars)}`,
      style: { fontFamily: '"Barlow Condensed", "Cinzel", Georgia, sans-serif', fontSize: 14, fontWeight: '700', fill: color(S.look.rim, 0xFF9DBB), stroke: { color: 0x0B0E13, width: 4 }, letterSpacing: 0.5 }, resolution: 3 });
    S.sign.anchor.set(0.5, 1); S.sign.eventMode = 'none';
    const p = ST.ISO.centre(a.r, a.c);
    S.sign.position.set(p.x, p.y - ST.ISO.HH * 0.6); S.sign.zIndex = depthZ(a.r + a.c + 1) + 50;
    ST.layers.world.minis.addChild(S.sign);
    S.glow.texture = ST.glowTexture(S.look.glow || '#FFB8CF', 32);
    S.glow.position.set(p.x, p.y); S.glow.scale.set(CELL * 1.4 / 64);
  }

  // a picture that has arrived stands on its pad like a building of its level (EngineWorld.standGeom)
  function place(rec) {
    const tex = rec.url ? ST.assets.texture(rec.url) : null; if (!tex) return;
    const geom = typeof EngineWorld !== 'undefined' && EngineWorld.standGeom ? EngineWorld.standGeom(tex, rec.art, rec.lvl) : null; if (!geom) return;
    const p = ST.ISO.centre(rec.r, rec.c);
    rec.sp.texture = tex; rec.sp.anchor.set(geom.ax, geom.ay); rec.sp.scale.set(geom.k); rec.sp.position.set(p.x, p.y);
    rec.sp.visible = true; rec.ready = true;
    const ox = p.x - geom.ax * geom.w, oy = p.y - geom.ay * geom.h, b = geom.b;
    rec.box = { x0: ox + b.x0 * geom.k, y0: oy + b.y0 * geom.k, x1: ox + b.x1 * geom.k, y1: oy + b.y1 * geom.k };
  }

  function update() {
    if (!S.on) return;
    const t = performance.now(), s = typeof Sim !== 'undefined' ? Sim.state : null;
    if (t - S.lastCheck > 500 || !s) {
      S.lastCheck = t;
      const w = s ? wingOf() : null;
      const p = s && s.plot, key = w && s ? JSON.stringify([w.slots.map(x => [x.lvl, x.building]), w.stars, s.hub, p ? [p.r0, p.c0, p.r1, p.c1] : 0, s.sector || '', w.title]) : '';
      if (key !== S.key) { const was = !!S.anchor; S.key = key; if (w) rebuild(w, s); else clear(); if (was !== !!S.anchor && typeof EngineWorld !== 'undefined') EngineWorld.rebuild(); }
      if (w) { if (S.liners >= 0 && w.liners > S.liners) S.pulseT0 = t; S.liners = w.liners; }
    }
    if (!S.anchor) return;
    for (const rec of S.recs) {
      if (!rec.ready) place(rec);
      if (rec.ready) rec.sp.alpha = rec.building ? 0.45 + 0.2 * Math.sin(t / 420) : 1;
    }
    // a liner's arrival: the landing glows for two seconds
    const k = S.pulseT0 ? Math.max(0, 1 - (t - S.pulseT0) / 2000) : 0;
    S.glow.alpha = 0.18 + 0.5 * k;
  }

  // a world point on the wing (its deck, its bridge or one of its pictures)
  function hit(x, y) {
    if (!S.anchor) return false;
    for (const rec of S.recs) { const b = rec.box; if (b && x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1) return true; }
    const g = ST.ISO.toGrid(x, y), r = Math.floor(g.gy), c = Math.floor(g.gx);
    return S.cells.has(`${r},${c}`) || (!!S.bridge && r === S.bridge.r && c === S.bridge.c);
  }
  // the camera's box: the station's and, once the resort is open, the wing's (engine/world.js passes it to the camera)
  function frame(st, s) {
    const w = st && s ? wingOf() : null, a = w ? anchorOf(s) : null; if (!a) return st;
    const I = ST.ISO; let { x0, y0, x1, y1 } = st;
    for (const [dr, dc] of [LANDING].concat(SLOTS)) { const p = I.centre(a.r + dr, a.c + dc); x0 = Math.min(x0, p.x - I.HW); x1 = Math.max(x1, p.x + I.HW); y0 = Math.min(y0, p.y - I.HH * 2.8); y1 = Math.max(y1, p.y + I.HH); }
    return { x0, y0, x1, y1 };
  }
  // where the landing is on the map (world px), for a camera that should show it
  function centre() { return S.anchor ? ST.ISO.centre(S.anchor.r, S.anchor.c + 0.5) : null; }

  return { init, update, hit, frame, centre, get shown() { return !!S.anchor; } };
})();
