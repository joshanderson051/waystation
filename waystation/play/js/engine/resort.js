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
// A tap anywhere on the wing opens the panel (engine/input.js emits 'resort-click'; ui/tourism.js opens it); a tap on one
// of its buildings names it ({ id }, from pick()), and the panel opens at that building's card.
// Reads Tourism.wing() and Sim.state; never writes them. Nothing shows before the resort opens.
// Specialties (1223): two more pads for heritage attractions (a resort built before the venues were named keeps them).
// Where the data asks for it (TOURISM.look.tourStar, Port Solace's Aurelia Gate) and a tour venue stands (attraction
// tour: true), domed tour ships cross the sky past the sector's star, behind the station: one with every liner and a
// quiet one now and then. Drawn by the engine until the tour-ship picture comes (SPECIALTY-ART.md).
// Classic script: exports the global `EngineResort`.
// ============================================================
'use strict';

const EngineResort = (() => {
  const ST = EngineStage, CELL = ST.CELL;
  // deck cells around the landing (dr, dc): the landing, then the five attraction slots in TOURISM.attractions order
  const LANDING = [0, 0], SLOTS = [[-1, 0], [1, 0], [0, 1], [-1, 1], [1, 1], [0, 2], [1, 2]];
  const depthZ = d => Math.round(d * 100);
  const S = { on: false, deck: null, glow: null, sign: null, recs: [], key: '', anchor: null, cells: new Set(), bridge: null, liners: -1, pulseT0: 0, lastCheck: 0, look: null, tour: null, tours: [], tourOn: false, nextTour: 0 };
  const wingOf = () => { try { return typeof Tourism !== 'undefined' && Tourism.on ? Tourism.wing() : null; } catch (e) { return null; } };
  const color = (v, d) => (ST && typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? parseInt(v.slice(1), 16) : d);

  function init() {
    if (S.on || !ST.layers) return;
    S.on = true;
    S.deck = new PIXI.Graphics(); S.deck.eventMode = 'none'; S.deck.visible = false;
    ST.layers.world.groundTop.addChild(S.deck);
    S.ring = new PIXI.Graphics(); S.ring.eventMode = 'none';   // the hover ring, over the deck (engine/world.js draws it)
    ST.layers.world.groundTop.addChild(S.ring);
    S.side = new PIXI.Graphics(); S.side.eventMode = 'none'; S.side.visible = false;
    ST.layers.world.truss.addChild(S.side);
    S.glow = ST.sprite(ST.glowTexture('#FFD9A0', 32), { blend: 'add', alpha: 0 });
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
    if (S.sign) { S.sign.destroy({ children: true }); S.sign = null; }
    if (S.side) { S.side.clear(); S.side.visible = false; }
    S.walk = null;
    if (S.glow) S.glow.alpha = 0;
  }

  function rebuild(w, s) {
    clear();
    const a = anchorOf(s); if (!a) return;
    S.anchor = a; S.look = w.look || {};
    // the station's own plating (engine/world.js drawPads): a dark base, a lighter inset panel per cell, dark seams, a
    // lit outer rim and a slab dropping on the two camera-facing sides, so the wing reads as part of the same platform
    const L = S.look, deck = color(L.deck, 0x141922), panel = color(L.panel, 0x1D232D), rim = color(L.rim, 0x3A4458), side = color(L.side, 0x0E1117), walk = color(L.bridge, panel);
    const g = S.deck; g.visible = true;
    const all = [LANDING].concat(SLOTS.slice(0, Math.max(5, w.slots.length))), cells = new Set(all.map(([dr, dc]) => `${a.r + dr},${a.c + dc}`)), has = (r, c) => cells.has(`${r},${c}`);
    for (const k of cells) S.cells.add(k);
    // the bridge: a covered walk from the nearest module on the core's row to the landing, in the same plating
    const occ = (r, c) => !!(s.grid[r] && s.grid[r][c]);
    let from = a.edge.c; for (let c = a.c - 1; c >= 0; c--) if (occ(a.r, c)) { from = c; break; }
    const x0 = (from + 1) * CELL - 2, x1 = a.c * CELL + 2, bw = CELL * 0.36, y0 = (a.r + 0.5) * CELL - bw / 2;
    g.rect(x0, y0, x1 - x0, bw).fill({ color: deck, alpha: 0.95 });
    g.rect(x0 + 2, y0 + 3, x1 - x0 - 4, bw - 6).fill({ color: walk, alpha: 0.95 });
    for (let x = x0 + CELL / 2; x < x1 - 4; x += CELL / 2) g.moveTo(x, y0 + 3).lineTo(x, y0 + bw - 3);
    g.stroke({ width: 1, color: side, alpha: 0.6 });
    g.moveTo(x0, y0).lineTo(x1, y0).moveTo(x0, y0 + bw).lineTo(x1, y0 + bw).stroke({ width: 1.4, color: rim, alpha: 0.8 });
    S.bridge = a.bridge; S.walk = { r: a.r, c0: from + 1, c1: a.c - 1 };
    // the deck: the landing and the five pads
    for (const k of cells) { const [r, c] = k.split(',').map(Number); g.rect(c * CELL, r * CELL, CELL, CELL); }
    g.fill({ color: deck, alpha: 0.95 });
    for (const k of cells) { const [r, c] = k.split(',').map(Number); g.roundRect(c * CELL + 3, r * CELL + 3, CELL - 6, CELL - 6, 4); }
    g.fill({ color: panel, alpha: 0.95 });
    for (const k of cells) {
      const [r, c] = k.split(',').map(Number), x = c * CELL, y = r * CELL;
      if (has(r, c + 1)) g.moveTo(x + CELL, y + 4).lineTo(x + CELL, y + CELL - 4);
      if (has(r + 1, c)) g.moveTo(x + 4, y + CELL).lineTo(x + CELL - 4, y + CELL);
    }
    g.stroke({ width: 1.2, color: side, alpha: 0.7 });
    for (const k of cells) {
      const [r, c] = k.split(',').map(Number), x = c * CELL, y = r * CELL;
      if (!has(r - 1, c)) g.moveTo(x, y).lineTo(x + CELL, y);
      if (!has(r + 1, c)) g.moveTo(x, y + CELL).lineTo(x + CELL, y + CELL);
      if (!has(r, c - 1)) g.moveTo(x, y).lineTo(x, y + CELL);
      if (!has(r, c + 1)) g.moveTo(x + CELL, y).lineTo(x + CELL, y + CELL);
    }
    g.stroke({ width: 1.6, color: rim, alpha: 0.8 });
    // the landing: a quiet ring of deck lights
    const lx = (a.c + 0.5) * CELL, ly = (a.r + 0.5) * CELL;
    g.circle(lx, ly, CELL * 0.3).stroke({ width: 1.5, color: rim, alpha: 0.9 });
    for (let k = 0; k < 8; k++) { const t = k * Math.PI / 4; g.circle(lx + Math.cos(t) * CELL * 0.3, ly + Math.sin(t) * CELL * 0.3, 1.6); }
    g.fill({ color: color(L.glow, 0xFFD9A0), alpha: 0.55 });
    // the slab under the deck and the walk (world coordinates, under the renders)
    const sg = S.side; sg.clear();
    const I = ST.ISO, T = 6, edges = [];
    const face = (p, q, col) => { sg.poly([p.x, p.y, q.x, q.y, q.x, q.y + T, p.x, p.y + T]).fill({ color: col, alpha: 0.95 }); edges.push([p, q]); };
    for (const k of cells) {
      const [r, c] = k.split(',').map(Number);
      if (!has(r + 1, c)) face(I.toWorld(c, r + 1), I.toWorld(c + 1, r + 1), side);
      if (!has(r, c + 1)) face(I.toWorld(c + 1, r), I.toWorld(c + 1, r + 1), 0x000000 | Math.round((side >> 16) * 0.7) << 16 | Math.round(((side >> 8) & 255) * 0.7) << 8 | Math.round((side & 255) * 0.7));
    }
    face(I.toWorld(x0 / CELL, (y0 + bw) / CELL), I.toWorld(x1 / CELL, (y0 + bw) / CELL), side);
    for (const [p, q] of edges) sg.moveTo(p.x, p.y + 0.5).lineTo(q.x, q.y + 0.5);
    sg.stroke({ width: 1, color: rim, alpha: 0.5 });
    sg.visible = true;
    // empty pads: a recessed plate with four bolts, waiting for an attraction
    w.slots.forEach((sl, i) => {
      const [dr, dc] = SLOTS[i] || SLOTS[0], r = a.r + dr, c = a.c + dc;
      if (sl.lvl < 1 && !sl.building) {
        const x = c * CELL + 9, y = r * CELL + 9, w = CELL - 18;
        g.roundRect(x, y, w, w, 3).fill({ color: deck, alpha: 0.55 }).stroke({ width: 1, color: rim, alpha: 0.45 });
        for (const [bx, by] of [[x + 4, y + 4], [x + w - 4, y + 4], [x + 4, y + w - 4], [x + w - 4, y + w - 4]]) g.circle(bx, by, 1.2);
        g.fill({ color: rim, alpha: 0.7 });
        return;
      }
      const art = artUrl(sl.art, Math.max(1, sl.lvl || 1));
      const sp = new PIXI.Sprite(); sp.eventMode = 'none'; sp.visible = false; sp.zIndex = depthZ(r + c + 1);
      ST.layers.world.minis.addChild(sp);
      S.recs.push({ id: sl.id, sp, r, c, art: sl.art, lvl: Math.max(1, sl.lvl || 1), url: art.url, building: sl.building, ready: false, geom: null, box: null });
      if (art.url) ST.assets.load(art.url);
    });
    S.recs.sort((p, q) => (p.r + p.c) - (q.r + q.c));   // painter's order, for recAt
    // the sign over the landing: the place's name and its stars
    const stars = Math.max(0, Math.min(5, w.stars | 0));
    // plain Texts, not the engine's bitmap font, which has no star glyphs: the name in the label colour, the stars warm,
    // on the dark pill the station's own labels use
    const font = { fontFamily: '"Barlow Condensed", "Cinzel", Georgia, sans-serif', fontSize: 14, fontWeight: '700', letterSpacing: 0.5 };
    const name = new PIXI.Text({ text: w.title, style: Object.assign({ fill: color(L.label, 0xEDE3CF) }, font), resolution: 3 });
    const st = new PIXI.Text({ text: '★'.repeat(stars) + '☆'.repeat(5 - stars), style: Object.assign({ fill: color(L.accent, 0xF2C46D) }, font, { letterSpacing: 1 }), resolution: 3 });
    const gap = 6, wTot = name.width + gap + st.width, h = Math.max(name.height, st.height);
    name.position.set(-wTot / 2, -h); st.position.set(-wTot / 2 + name.width + gap, -h);
    const pill = new PIXI.Graphics().roundRect(-wTot / 2 - 7, -h - 2, wTot + 14, h + 4, 4).fill({ color: 0x04050A, alpha: 0.74 });
    S.sign = new PIXI.Container(); S.sign.eventMode = 'none'; S.sign.addChild(pill, name, st);
    const p = ST.ISO.centre(a.r, a.c);
    // under the deck's front corner, so it covers none of the buildings
    const front = [...S.cells].map(k => k.split(',').map(Number)).reduce((m, x) => (x[0] + x[1] > m[0] + m[1] ? x : m)), fp = ST.ISO.centre(front[0], front[1]);
    S.sign.position.set(fp.x, fp.y + ST.ISO.HH * 1.25 + h); S.sign.zIndex = 1e6 - 1;   // over cliffs and scenery, so the name always reads
    ST.layers.world.minis.addChild(S.sign);
    S.glow.texture = ST.glowTexture(S.look.glow || '#FFD9A0', 32);
    S.glow.position.set(p.x, p.y); S.glow.scale.set(CELL * 1.4 / 64);
  }

  // a picture that has arrived stands on its pad like a building of its level (EngineWorld.standGeom)
  function place(rec) {
    const tex = rec.url ? ST.assets.texture(rec.url) : null; if (!tex) return;
    const geom = typeof EngineWorld !== 'undefined' && EngineWorld.standGeom ? EngineWorld.standGeom(tex, rec.art, rec.lvl) : null; if (!geom) return;
    const p = ST.ISO.centre(rec.r, rec.c);
    rec.sp.texture = tex; rec.sp.anchor.set(geom.ax, geom.ay); rec.sp.scale.set(geom.k); rec.sp.position.set(p.x, p.y);
    rec.sp.visible = true; rec.ready = true; rec.geom = geom;
    const ox = p.x - geom.ax * geom.w, oy = p.y - geom.ay * geom.h, b = geom.b;
    rec.box = { x0: ox + b.x0 * geom.k, y0: oy + b.y0 * geom.k, x1: ox + b.x1 * geom.k, y1: oy + b.y1 * geom.k };
  }

  function update() {
    if (!S.on) return;
    const t = performance.now(), s = typeof Sim !== 'undefined' ? Sim.state : null;
    if (t - S.lastCheck > 500 || !s) {
      S.lastCheck = t;
      const w = s ? wingOf() : null;
      const p = s && s.plot, key = w && s ? JSON.stringify([w.slots.map(x => [x.lvl, x.building]), w.stars, s.hub, p ? [p.r0, p.c0, p.r1, p.c1] : 0, s.sector || '', w.title, s.hub && s.grid[s.hub.r] ? s.grid[s.hub.r].map(x => (x ? 1 : 0)).join('') : '']) : '';
      if (key !== S.key) { const was = !!S.anchor; S.key = key; if (w) rebuild(w, s); else clear(); if (was !== !!S.anchor && typeof EngineWorld !== 'undefined') EngineWorld.rebuild(); }
      if (w) { if (S.liners >= 0 && w.liners > S.liners) { S.pulseT0 = t; if (S.tourOn) launchTour(t); } S.liners = w.liners; }
      S.tourOn = !!(w && w.tour && w.look && w.look.tourStar);
    }
    if (S.tour || S.tourOn) drawTours(t);
    if (!S.anchor) return;
    for (const rec of S.recs) {
      if (!rec.ready) place(rec);
      if (rec.ready) { rec.sp.alpha = rec.building ? 0.45 + 0.2 * Math.sin(t / 420) : 1; if (typeof EngineMotion !== 'undefined') EngineMotion.follow(rec.sp, rec.url); }
    }
    // a liner's arrival: the landing glows for two seconds
    const k = S.pulseT0 ? Math.max(0, 1 - (t - S.pulseT0) / 2000) : 0;
    S.glow.alpha = 0.18 + 0.5 * k;
  }

  // ---------------------------------------------------------------- domed tour ships past the star (Port Solace's Aurelia Gate)
  // In the sky layer behind the station, placed against the star where the space backdrop put it (EngineSpace.planetSpot),
  // so they pass it at any screen size. Each ship: a hull, a glass dome with people in it, a warm engine glow.
  function tourLayer() {
    if (S.tour || !ST.layers || !ST.layers.space || !ST.layers.space.mid) return S.tour;
    S.tour = new PIXI.Graphics(); S.tour.eventMode = 'none';
    ST.layers.space.mid.root.addChild(S.tour);
    return S.tour;
  }
  // the tour ships' photographs (pack ids spec_tour_ship, spec_tour_ship_b), once the pack has them; the drawing until then
  const TOUR_PICS = ['spec_tour_ship', 'spec_tour_ship_b'];
  const tourUrl = {};   // asked for once each; read every frame
  function tourTex(i) {
    const id = TOUR_PICS[i % TOUR_PICS.length];
    if (!tourUrl[id]) { const ids = ST.assets.ids('modules'); if (!ids || !ids.includes(id)) return null; tourUrl[id] = ST.assets.url('modules', id, 256); ST.assets.load(tourUrl[id]); }
    return ST.assets.texture(tourUrl[id]);
  }
  function tourSprite(i) {
    const list = S.tourSprites || (S.tourSprites = []);
    if (!list[i]) { const sp = new PIXI.Sprite(); sp.anchor.set(0.5); sp.eventMode = 'none'; sp.visible = false; S.tour.parent.addChild(sp); list[i] = sp; }
    return list[i];
  }
  function launchTour(t) { S.tours.push({ t0: t, dur: 16000 + (S.tours.length % 3) * 2500, lane: S.tours.length % 3 }); if (S.tours.length > 4) S.tours.shift(); }
  function drawTours(t) {
    const g = tourLayer(); if (!g) return;
    g.clear();
    for (const sp of S.tourSprites || []) sp.visible = false;
    const spot = typeof EngineSpace !== 'undefined' && EngineSpace.planetSpot ? EngineSpace.planetSpot() : null;
    if (!S.tourOn || !spot || ST.reduced || ST.tier === 0) { g.visible = false; return; }   // none under reduced motion or the lowest tier
    g.visible = true;
    if (t >= S.nextTour) { launchTour(t); S.nextTour = t + 21000; }
    const L = S.look || {}, star = g.parent.toLocal({ x: spot.x, y: spot.y }), k = Math.hypot(g.parent.worldTransform.a, g.parent.worldTransform.b) || 1;
    const R = Math.max(18, spot.r / k), dome = color(L.tourDome, 0xCFE8FF), hull = color(L.tourHull, 0xE9EDF5), glow = color(L.tourStar, 0xC084FF);
    S.tours = S.tours.filter(x => t - x.t0 < x.dur);
    for (let n = 0; n < S.tours.length; n++) {
      const x = S.tours[n];
      const e = (t - x.t0) / x.dur, off = [0.6, 1.25, 1.9][x.lane];
      // a gentle arc from lower left to upper right, passing under and beside the star
      const ax = star.x - R * 7, ay = star.y + R * (1.6 + off), bx = star.x + R * 7, by = star.y + R * (0.2 + off * 0.5);
      const px = ax + (bx - ax) * e, py = ay + (by - ay) * e - Math.sin(e * Math.PI) * R * 0.8, fade = Math.min(1, e / 0.08, (1 - e) / 0.08);
      const sz = (8 + x.lane * 1.5) / k * 1.2;
      const tex = tourTex(x.lane);
      if (tex) { const sp = tourSprite(n); sp.texture = tex; sp.scale.set(sz * 11.5 / tex.width); sp.position.set(px, py); sp.rotation = -0.1; sp.alpha = fade; sp.visible = true; continue; }
      g.ellipse(px - sz * 1.9, py + sz * 0.2, sz * 0.9, sz * 0.32).fill({ color: 0xFFC46D, alpha: 0.35 * fade });          // engine glow
      g.ellipse(px, py + sz * 0.25, sz * 1.6, sz * 0.42).fill({ color: hull, alpha: 0.95 * fade });                            // hull
      g.ellipse(px, py + sz * 0.25, sz * 1.6, sz * 0.42).stroke({ width: 0.8 / k, color: glow, alpha: 0.6 * fade });
      g.arc(px, py + sz * 0.1, sz * 0.95, Math.PI, 0).closePath().fill({ color: dome, alpha: 0.42 * fade });                    // glass dome
      g.arc(px, py + sz * 0.1, sz * 0.95, Math.PI, 0).stroke({ width: 0.9 / k, color: 0xFFFFFF, alpha: 0.75 * fade });
      for (let i = 0; i < 4; i++) g.circle(px - sz * 0.55 + i * sz * 0.37, py - sz * 0.12, sz * 0.12).fill({ color: [0xF2C46D, 0xE0607E, 0x7EE2A8, 0x9CC8FF][i], alpha: 0.95 * fade });   // people under the glass
      g.circle(px + sz * 1.45, py + sz * 0.25, sz * 0.12).fill({ color: glow, alpha: fade });                                  // a violet nav light
    }
  }

  // a world point on the wing (its deck, its bridge or one of its pictures)
  function hit(x, y) {
    if (!S.anchor) return false;
    for (const rec of S.recs) { const b = rec.box; if (b && x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1) return true; }
    const g = ST.ISO.toGrid(x, y), r = Math.floor(g.gy), c = Math.floor(g.gx);
    return S.cells.has(`${r},${c}`) || (!!S.bridge && r === S.bridge.r && c === S.bridge.c);
  }
  // the building under a world point, front to back: its picture first (by the alpha mask, as the town's own buildings),
  // then the pad it stands on. Nothing for the landing, the walk and the empty pads: those are hit()'s.
  function recAt(x, y) {
    if (!S.anchor) return null;
    for (let i = S.recs.length - 1; i >= 0; i--) { const rec = S.recs[i]; if (rec.geom && EngineWorld.onPicture(rec.geom, rec.r, rec.c, x, y)) return rec; }
    const g = ST.ISO.toGrid(x, y), r = Math.floor(g.gy), c = Math.floor(g.gx);
    return S.recs.find(rec => rec.r === r && rec.c === c) || null;
  }
  function pick(x, y) { const rec = recAt(x, y); return rec ? rec.id : null; }
  function padAt(x, y) { const rec = recAt(x, y); return rec ? { r: rec.r, c: rec.c, g: S.ring } : null; }   // for EngineWorld.padHover
  // the camera's box: the station's and, once the resort is open, the wing's (engine/world.js passes it to the camera)
  function frame(st, s) {
    const w = st && s ? wingOf() : null, a = w ? anchorOf(s) : null; if (!a) return st;
    const I = ST.ISO; let { x0, y0, x1, y1 } = st;
    for (const [dr, dc] of [LANDING].concat(SLOTS)) { const p = I.centre(a.r + dr, a.c + dc); x0 = Math.min(x0, p.x - I.HW); x1 = Math.max(x1, p.x + I.HW); y0 = Math.min(y0, p.y - I.HH * 2.8); y1 = Math.max(y1, p.y + I.HH); }
    return { x0, y0, x1, y1 };
  }
  // where the landing is on the map (world px), for a camera that should show it
  function centre() { return S.anchor ? ST.ISO.centre(S.anchor.r, S.anchor.c + 0.5) : null; }

  return { init, update, hit, pick, padAt, frame, centre, get shown() { return !!S.anchor; } };
})();
