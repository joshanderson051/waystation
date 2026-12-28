// ============================================================
// BUILD THE AGES — engine/specialty.js: a sector's specialty works on the map (SPECIALTY.md). engine/resort.js's wing,
// generalised and mirrored: the resort stands east of the core, the works stand west of it, just past the next ring of the
// plot (one cell of unclaimed space left for that ring's clearing; the walk crosses it), so they move out as the plot grows
// and are never built over. Six deck cells: a landing with a sign (the specialty's name) and the five parts, each standing
// as the picture of the building it is drawn from (SPECIALTY.sectors[id].parts[].art; the level 2 or 3 picture when there
// is one), sized like a building of its level. A part being built stands faint and breathes; one not yet built is an
// empty pad. In good order (tended) the deck lights glow green; a bank worth collecting pulses the landing.
// A mine (kind 'mine') shows haulers towing rocks in to the works and sparks at the part marked drill.
// Reads Specialty.works() and Sim.state; never writes them. Nothing shows before the specialty is open.
// A tap anywhere on the works emits 'specialty-click' (engine/input.js) with the sector, and the part's id when
// the tap is on a building (pick()); ui/specialty.js opens the panel, at that part's card.
// Classic script: exports the global `EngineSpecialty`.
// ============================================================
'use strict';

const EngineSpecialty = (() => {
  const ST = EngineStage, CELL = ST.CELL;
  const LANDING = [0, 0], SLOTS = [[-1, 0], [1, 0], [0, -1], [-1, -1], [1, -1]];
  const depthZ = d => Math.round(d * 100);
  const GROUND = typeof GAME_THEME !== 'undefined' && GAME_THEME && !!GAME_THEME.ground;   // carts keep to the ground, tugs drift in an arc
  const S = { on: false, deck: null, side: null, glow: null, sign: null, recs: [], key: '', anchor: null, cells: new Set(), bridge: null, look: null, sector: '',
    fx: null, haulers: [], sparks: [], lastCheck: 0, kind: '', drillAt: null, good: false, full: false };
  const worksOf = () => { try { return typeof Specialty !== 'undefined' && Specialty.on ? Specialty.works() : null; } catch (e) { return null; } };
  const color = (v, d) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? parseInt(v.slice(1), 16) : d);
  const resortLook = () => { try { return typeof TOURISM !== 'undefined' && TOURISM && TOURISM.look ? TOURISM.look : {}; } catch (e) { return {}; } };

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
    S.fx = new PIXI.Graphics(); S.fx.eventMode = 'none'; S.fx.zIndex = 1e6;
    ST.layers.world.minis.addChild(S.fx);
  }

  // the landing two cells west of the plot's edge, on the core's row
  function anchorOf(s) {
    const p = s && s.plot; if (!s || !s.hub) return null;
    const c0 = p ? p.c0 : 0;
    return { r: s.hub.r, c: c0 - 2, bridge: { r: s.hub.r, c: c0 - 1 }, edge: { r: s.hub.r, c: c0 } };
  }
  const artUrl = (art, lvl) => { for (let n = lvl; n > 1; n--) { const u = ST.assets.url('modules', `${art}@${n}`, 512); if (u) return { url: u, lvl: n }; } return { url: ST.assets.url('modules', art, 512), lvl: 1 }; };

  function clear() {
    for (const r of S.recs) r.sp.destroy();
    S.recs = []; S.cells.clear(); S.bridge = null; S.anchor = null; S.drillAt = null;
    if (S.deck) { S.deck.clear(); S.deck.visible = false; }
    if (S.sign) { S.sign.destroy({ children: true }); S.sign = null; }
    if (S.side) { S.side.clear(); S.side.visible = false; }
    if (S.glow) S.glow.alpha = 0;
    if (S.fx) S.fx.clear();
    for (const sp of S.tugs || []) sp.destroy();
    S.haulers = []; S.sparks = []; S.tugs = [];
  }
  // the haulers' photograph (pack id spec_ore_tug, a tug with its rock), once the pack has it; nothing until then, a drawn one looks like a stray blob
  let tugUrl = null;   // asked for once; read every frame
  function tugTex() {
    if (!tugUrl) { const ids = ST.assets.ids('modules'); if (!ids || !ids.includes('spec_ore_tug')) return null; tugUrl = ST.assets.url('modules', 'spec_ore_tug', 256); ST.assets.load(tugUrl); }
    return ST.assets.texture(tugUrl);
  }
  // the hauler at work (tools/blender/haul-walk.py, tug-tow.py): 24 frames, 6 by 4, on one sheet; ARTPACK.motion.haul is
  // { stride: photograph px (of 512) covered by one walk cycle of 8 frames } on the ground, { ms: a frame } in space
  const HAUL = (typeof ARTPACK !== 'undefined' && ARTPACK.motion && ARTPACK.motion.haul) || null;
  let walkUrl = null, walk = null;
  function walkFrames() {
    if (walk || !HAUL) return walk;
    if (!walkUrl) { walkUrl = ARTPACK.base + 'motion/hauler.webp'; ST.assets.soon(walkUrl); }
    const t = ST.assets.texture(walkUrl); if (!t) return null;
    const w = t.width / 6, h = t.height / 4; walk = [];
    for (let i = 0; i < 24; i++) walk.push(new PIXI.Texture({ source: t.source, frame: new PIXI.Rectangle((i % 6) * w, Math.floor(i / 6) * h, w, h) }));
    return walk;
  }
  function tugSprite(i) {
    if (!S.tugs) S.tugs = [];
    if (!S.tugs[i]) { const sp = new PIXI.Sprite(); sp.anchor.set(0.5); sp.eventMode = 'none'; sp.zIndex = S.fx.zIndex; S.fx.parent.addChild(sp); S.tugs[i] = sp; }
    return S.tugs[i];
  }

  function rebuild(w, s) {
    clear();
    const a = anchorOf(s); if (!a) return;
    S.anchor = a; S.sector = w.sector; S.kind = w.kind; S.good = w.good; S.full = w.full;
    const L = S.look = Object.assign({}, resortLook(), w.look || {});
    const deck = color(L.deck, 0x141922), panel = color(L.panel, 0x1D232D), rim = color(L.rim, 0x3A4458), side = color(L.side, 0x0E1117), walk = color(L.bridge, panel);
    const g = S.deck; g.visible = true;
    const all = [LANDING].concat(SLOTS), cells = new Set(all.map(([dr, dc]) => `${a.r + dr},${a.c + dc}`)), has = (r, c) => cells.has(`${r},${c}`);
    for (const k of cells) S.cells.add(k);
    // the walk: from the nearest module on the core's row (westward) to the landing
    const occ = (r, c) => !!(s.grid[r] && s.grid[r][c]);
    let from = a.edge.c; for (let c = a.c + 1; c < (s.grid[0] ? s.grid[0].length : 0); c++) if (occ(a.r, c)) { from = c; break; }
    const x0 = (a.c + 1) * CELL - 2, x1 = from * CELL + 2, bw = CELL * 0.36, y0 = (a.r + 0.5) * CELL - bw / 2;
    if (x1 > x0) {
      g.rect(x0, y0, x1 - x0, bw).fill({ color: deck, alpha: 0.95 });
      g.rect(x0 + 2, y0 + 3, x1 - x0 - 4, bw - 6).fill({ color: walk, alpha: 0.95 });
      for (let x = x0 + CELL / 2; x < x1 - 4; x += CELL / 2) g.moveTo(x, y0 + 3).lineTo(x, y0 + bw - 3);
      g.stroke({ width: 1, color: side, alpha: 0.6 });
      g.moveTo(x0, y0).lineTo(x1, y0).moveTo(x0, y0 + bw).lineTo(x1, y0 + bw).stroke({ width: 1.4, color: rim, alpha: 0.8 });
    }
    S.bridge = a.bridge;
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
    // the landing's ring of deck lights: warm, or green while the works are in good order
    const lx = (a.c + 0.5) * CELL, ly = (a.r + 0.5) * CELL, lamp = w.good ? 0x7EE2A8 : color(L.glow, 0xFFD9A0);
    g.circle(lx, ly, CELL * 0.3).stroke({ width: 1.5, color: rim, alpha: 0.9 });
    for (let k = 0; k < 8; k++) { const t = k * Math.PI / 4; g.circle(lx + Math.cos(t) * CELL * 0.3, ly + Math.sin(t) * CELL * 0.3, 1.6); }
    g.fill({ color: lamp, alpha: 0.6 });
    // the slab under the deck
    const sg = S.side; sg.clear();
    const I = ST.ISO, T = 6, edges = [];
    const face = (p, q, col) => { sg.poly([p.x, p.y, q.x, q.y, q.x, q.y + T, p.x, p.y + T]).fill({ color: col, alpha: 0.95 }); edges.push([p, q]); };
    const dark = 0x000000 | Math.round((side >> 16) * 0.7) << 16 | Math.round(((side >> 8) & 255) * 0.7) << 8 | Math.round((side & 255) * 0.7);
    for (const k of cells) {
      const [r, c] = k.split(',').map(Number);
      if (!has(r + 1, c)) face(I.toWorld(c, r + 1), I.toWorld(c + 1, r + 1), side);
      if (!has(r, c + 1)) face(I.toWorld(c + 1, r), I.toWorld(c + 1, r + 1), dark);
    }
    for (const [p, q] of edges) sg.moveTo(p.x, p.y + 0.5).lineTo(q.x, q.y + 0.5);
    sg.stroke({ width: 1, color: rim, alpha: 0.5 });
    sg.visible = true;
    // the parts: pictures, or empty pads
    w.slots.forEach((sl, i) => {
      const [dr, dc] = SLOTS[i] || SLOTS[0], r = a.r + dr, c = a.c + dc;
      if (sl.drill || (!S.drillAt && i === 0)) S.drillAt = { r, c };
      if (sl.lvl < 1 && !sl.building) {
        const x = c * CELL + 9, y = r * CELL + 9, ww = CELL - 18;
        g.roundRect(x, y, ww, ww, 3).fill({ color: deck, alpha: 0.55 }).stroke({ width: 1, color: rim, alpha: 0.45 });
        for (const [bx, by] of [[x + 4, y + 4], [x + ww - 4, y + 4], [x + 4, y + ww - 4], [x + ww - 4, y + ww - 4]]) g.circle(bx, by, 1.2);
        g.fill({ color: rim, alpha: 0.7 });
        return;
      }
      const art = artUrl(sl.art, Math.max(1, sl.lvl || 1));
      const sp = new PIXI.Sprite(); sp.eventMode = 'none'; sp.visible = false; sp.zIndex = depthZ(r + c + 1);
      ST.layers.world.minis.addChild(sp);
      S.recs.push({ id: sl.id, sp, r, c, art: sl.art, lvl: Math.max(1, sl.lvl || 1), url: art.url, building: sl.building, ready: false, geom: null, box: null, drill: !!sl.drill || i === 0 });
      if (art.url) ST.assets.load(art.url);
    });
    S.recs.sort((p, q) => (p.r + p.c) - (q.r + q.c));   // painter's order, for recAt
    // the sign over the landing
    const font = { fontFamily: '"Barlow Condensed", "Cinzel", Georgia, sans-serif', fontSize: 14, fontWeight: '700', letterSpacing: 0.5 };
    const name = new PIXI.Text({ text: w.name, style: Object.assign({ fill: color(L.label, 0xEDE3CF) }, font), resolution: 3 });
    const wTot = name.width, h = name.height;
    name.position.set(-wTot / 2, -h);
    const pill = new PIXI.Graphics().roundRect(-wTot / 2 - 7, -h - 2, wTot + 14, h + 4, 4).fill({ color: 0x04050A, alpha: 0.74 });
    S.sign = new PIXI.Container(); S.sign.eventMode = 'none'; S.sign.addChild(pill, name);
    const p = ST.ISO.centre(a.r, a.c);
    // under the deck's front corner, so it covers none of the buildings
    const front = [...S.cells].map(k => k.split(',').map(Number)).reduce((m, x) => (x[0] + x[1] > m[0] + m[1] ? x : m)), fp = ST.ISO.centre(front[0], front[1]);
    S.sign.position.set(fp.x, fp.y + ST.ISO.HH * 1.25 + h); S.sign.zIndex = 1e6 - 1;   // over cliffs and scenery, so the name always reads
    ST.layers.world.minis.addChild(S.sign);
    S.glow.texture = ST.glowTexture(w.good ? '#7EE2A8' : (L.glow || '#FFD9A0'), 32);
    S.glow.position.set(p.x, p.y); S.glow.scale.set(CELL * 1.4 / 64);
    // a mine's haulers: three in a loop, spaced along the way in
    if (w.kind === 'mine' && w.levels > 0) for (let k = 0; k < 3; k++) S.haulers.push({ t0: k / 3 });
  }

  function place(rec) {
    const tex = rec.url ? ST.assets.texture(rec.url) : null; if (!tex) return;
    const geom = typeof EngineWorld !== 'undefined' && EngineWorld.standGeom ? EngineWorld.standGeom(tex, rec.art, rec.lvl) : null; if (!geom) return;
    const p = ST.ISO.centre(rec.r, rec.c);
    rec.sp.texture = tex; rec.sp.anchor.set(geom.ax, geom.ay); rec.sp.scale.set(geom.k); rec.sp.position.set(p.x, p.y);
    rec.sp.visible = true; rec.ready = true; rec.geom = geom;
    const ox = p.x - geom.ax * geom.w, oy = p.y - geom.ay * geom.h, b = geom.b;
    rec.box = { x0: ox + b.x0 * geom.k, y0: oy + b.y0 * geom.k, x1: ox + b.x1 * geom.k, y1: oy + b.y1 * geom.k };
  }

  // the moving things: haulers (a tug and its rock, or a cart and its load) and drill sparks, drawn each frame in one Graphics
  function drawFx(t) {
    const g = S.fx; g.clear();
    for (const sp of S.tugs || []) sp.visible = false;
    if (!S.anchor || S.kind !== 'mine' || !S.haulers.length) return;
    if (ST.reduced || ST.tier === 0) return;                   // reduced motion or the lowest tier: the works stand still
    const I = ST.ISO, a = S.anchor;
    const tug = tugTex(), work = tug ? walkFrames() : null, feet = GROUND ? work : null, size = GROUND ? 34 : 44;
    const dest = I.centre(a.r, a.c - 1), start = feet ? I.centre(a.r, a.c - 6) : I.centre(a.r - 3, a.c - 6);   // a walker goes the way it faces
    if (tug) for (let n = 0; n < S.haulers.length; n++) {
      const h = S.haulers[n];
      const k = ((t / (feet ? 24000 : 14000)) + h.t0) % 1, e = k < 0.85 ? k / 0.85 : 1, fade = k < 0.08 ? k / 0.08 : k > 0.85 ? Math.max(0, 1 - (k - 0.85) / 0.15) : 1;
      const x = start.x + (dest.x - start.x) * e, y = start.y + (dest.y - start.y) * e + Math.sin(e * Math.PI) * (GROUND ? 0 : -18);
      const sp = tugSprite(n); const pic = feet ? feet[Math.floor((x - start.x) / (size * HAUL.stride / 512) * 8) % 24] : work ? work[Math.floor(t / HAUL.ms + n * 7) % 24] : tug;   // the feet keep pace with the ground
      sp.texture = pic; sp.scale.set(size / pic.width); sp.position.set(x, y); sp.alpha = fade; sp.visible = true;
    }
    // sparks at the drill: short bright dots, a few at a time, on a fixed rhythm (no Math.random)
    const d = S.drillAt; if (!d) return;
    const p = I.centre(d.r, d.c);
    for (let k = 0; k < 6; k++) {
      const ph = ((t / 900) + k * 0.37) % 1, ang = -Math.PI / 2 + Math.sin(k * 2.3) * 1.1, r = 4 + ph * 14;
      g.circle(p.x + Math.cos(ang) * r, p.y - 10 + Math.sin(ang) * r + ph * ph * 10, 1.3 * (1 - ph) + 0.3).fill({ color: 0xFFC46D, alpha: 0.9 * (1 - ph) });
    }
  }

  function update() {
    if (!S.on) return;
    const t = performance.now(), s = typeof Sim !== 'undefined' ? Sim.state : null;
    if (t - S.lastCheck > 500 || !s) {
      S.lastCheck = t;
      const w = s ? worksOf() : null;
      const p = s && s.plot, key = w && s ? JSON.stringify([w.sector, w.slots.map(x => [x.lvl, x.building]), w.good, w.levels > 0, s.hub, p ? [p.r0, p.c0, p.r1, p.c1] : 0, w.name, s.hub && s.grid[s.hub.r] ? s.grid[s.hub.r].map(x => (x ? 1 : 0)).join('') : '']) : '';
      if (key !== S.key) { const was = !!S.anchor; S.key = key; if (w) rebuild(w, s); else clear(); if (was !== !!S.anchor && typeof EngineWorld !== 'undefined') EngineWorld.rebuild(); }
      if (w) S.full = w.full;
    }
    if (!S.anchor) return;
    for (const rec of S.recs) {
      if (!rec.ready) place(rec);
      if (rec.ready) { rec.sp.alpha = rec.building ? 0.45 + 0.2 * Math.sin(t / 420) : 1; if (typeof EngineMotion !== 'undefined') EngineMotion.follow(rec.sp, rec.url); }
    }
    S.glow.alpha = S.full ? 0.25 + 0.25 * (0.5 + 0.5 * Math.sin(t / 600)) : S.good ? 0.3 : 0.15;
    drawFx(t);
  }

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
  function frame(st, s) {
    const w = st && s ? worksOf() : null, a = w ? anchorOf(s) : null; if (!a) return st;
    const I = ST.ISO; let { x0, y0, x1, y1 } = st;
    for (const [dr, dc] of [LANDING].concat(SLOTS)) { const p = I.centre(a.r + dr, a.c + dc); x0 = Math.min(x0, p.x - I.HW); x1 = Math.max(x1, p.x + I.HW); y0 = Math.min(y0, p.y - I.HH * 2.8); y1 = Math.max(y1, p.y + I.HH); }
    return { x0, y0, x1, y1 };
  }
  function centre() { return S.anchor ? ST.ISO.centre(S.anchor.r, S.anchor.c - 0.5) : null; }

  return { init, update, hit, pick, padAt, frame, centre, get shown() { return !!S.anchor; }, get sector() { return S.sector; } };
})();
