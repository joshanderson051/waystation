// ============================================================
// BUILD THE AGES — engine/battle-town.js: the defence pieces standing in the town (BATTLES.md sections 2 and 7).
// A piece stands on its cell among the buildings: a sprite in world.minis sorted by the same depth, its picture from
// the art pack's group `battle` (`<piece>@<level>`, the level below when that one is missing), and a drawn stand-in for
// each piece and level until the pictures exist. The pieces are read from the save (Battle.pieces()) and followed by
// signature, so they come back after a region switch, a load, an import or a cloud pull without being told.
// Also: the cells a piece may go on while one is being placed, and the pieces on a thumbnail (Engine.thumbnail asks
// thumbPieces / thumbDraw; a rival's base passes its own list as state.battleDef and never shows a trap).
//
// Also (BATTLES.md section 17): the reach of a piece drawn as a ring on the ground (setRing), and a proposed layout
// shown as see-through pieces before the player accepts it (setProposal).
//
// Loaded only in a world built with battles on. Exports (global): BattleTown
// ============================================================
'use strict';

const BattleTown = (() => {
  const ST = EngineStage, ISO = ST.ISO, CELL = ST.CELL;
  const K = { wall: 1.02, tower: 0.95, artillery: 0.94, trap: 0.9, guard: 0.95 };   // how much of the cell's width each piece takes
  const S = { recs: new Map(), walls: new Map(), sig: null, timer: 0, mode: null, overlay: null, tex: new Map(), canv: new Map(), ring: null, ringKey: '', prop: null, propSprites: [] };
  const team = () => (typeof BATTLE !== 'undefined' && BATTLE && /^#[0-9a-f]{6}$/i.test(BATTLE.teamColour || '') ? BATTLE.teamColour : '#C8102E');
  const depthZ = (r, c) => Math.round((r + c + 1) * 100);

  // ---------------------------------------------------------------- the stand-ins (js/battle-pieces.js draws them, the same in the fight)
  const BAKE = 3;
  function standPiece(id, lvl, mask) {
    const k = `${id}@${lvl}@${mask | 0}@${team()}`; let d = S.canv.get(k);
    if (!d) { d = BattlePieces.draw(id, Math.max(1, Math.min(3, lvl | 0 || 1)), team(), mask | 0, BAKE); S.canv.set(k, d); }
    return d;
  }
  function standTexture(id, lvl, mask) {
    const d = standPiece(id, lvl, mask); let t = S.tex.get(d.cv);
    if (!t) { t = PIXI.Texture.from(d.cv); S.tex.set(d.cv, t); }
    return t;
  }
  // a piece's picture as a data address, for the panel's cards (the pack's own picture when it has one)
  const cards = new Map();
  function cardUrl(id, lvl) {
    const n = Math.max(1, Math.min(3, lvl | 0 || 1)), wl = id === 'wall' && !!BattlePieces.wallCard, set = wl ? wallSet(n) : null, k = `${id}@${n}@${team()}${wl ? '@' + set.n : ''}`; let u = cards.get(k);
    if (u == null) { try { u = (wl ? BattlePieces.wallCard({ tex: set.tex, img: set.img, lvl: n, look: set.look, colour: team(), scale: BAKE }, 160) : BattlePieces.card(id, n, team(), 160)).toDataURL(); } catch (e) { u = ''; } if (u) cards.set(k, u); }
    return u;
  }
  // which neighbouring cells also hold wall (1 the row above, 2 the column after, 4 the row below, 8 the column before)
  function wallMask(d, at) { return d.id !== 'wall' ? 0 : (at(d.r - 1, d.c) ? 1 : 0) | (at(d.r, d.c + 1) ? 2 : 0) | (at(d.r + 1, d.c) ? 4 : 0) | (at(d.r, d.c - 1) ? 8 : 0); }
  // Walls know their neighbours, and a GATE is found (BATTLES.md 20): an open cell with wall on both sides of it in one
  // line and none across. `open(r, c)` says whether a cell is free ground; without it no gate is looked for. A gate
  // comes back in the list as { id: 'gate', r, c, axis, lvl } and each wall beside it carries `gate` (the mask's bits).
  function withMasks(list, open) {
    const walls = new Map(list.filter(d => d.id === 'wall').map(d => [d.r + ',' + d.c, d])), taken = new Set(list.map(d => d.r + ',' + d.c)), at = (r, c) => walls.has(r + ',' + c);
    const gates = new Map();
    if (open) for (const d of walls.values()) for (const [dr, dc, axis] of [[0, 1, 'x'], [1, 0, 'y']]) {
      const r = d.r + dr, c = d.c + dc, o = walls.get((d.r + 2 * dr) + ',' + (d.c + 2 * dc)); if (!o || taken.has(r + ',' + c) || gates.has(r + ',' + c) || !open(r, c)) continue;
      if (axis === 'x' ? (at(r - 1, c) || at(r + 1, c)) : (at(r, c - 1) || at(r, c + 1))) continue;
      gates.set(r + ',' + c, { id: 'gate', r, c, axis, lvl: Math.min(d.lvl, o.lvl), mask: 0 });
    }
    const gAt = (d, r, c) => { const q = gates.get(r + ',' + c); return !!q && (q.axis === 'x' ? r === d.r : c === d.c); };
    return list.map(d => Object.assign({}, d, { mask: wallMask(d, at), gate: d.id !== 'wall' ? 0 : (gAt(d, d.r - 1, d.c) ? 1 : 0) | (gAt(d, d.r, d.c + 1) ? 2 : 0) | (gAt(d, d.r + 1, d.c) ? 4 : 0) | (gAt(d, d.r, d.c - 1) ? 8 : 0) })).concat([...gates.values()]);
  }
  const openIn = s => (r, c) => !!s && !!s.grid && r >= 0 && r < s.grid.length && c >= 0 && c < s.grid[r].length && !s.grid[r][c] && (!s.plot || (r >= s.plot.r0 && r <= s.plot.r1 && c >= s.plot.c0 && c <= s.plot.c1));
  // The wall textures (art pack group battle, wt_<level>_<kind>) that have loaded, and how many: a wall is drawn again
  // when another arrives. One set for every level, the world's own (BATTLES.md 25: BattlePieces.kit, BATTLE.walls).
  const hasArt = id => { try { return typeof ARTPACK !== 'undefined' && !!ARTPACK.groups.battle && ARTPACK.groups.battle.ids.includes(id); } catch (e) { return false; } };
  let KIT = null;
  const wallKit = () => KIT || (KIT = BattlePieces.kit ? BattlePieces.kit(typeof BATTLE !== 'undefined' ? BATTLE : null, hasArt) : { look: null, ids: {}, img: null });
  function wallSet(lvl) {
    const K = wallKit(), tex = {}; let n = 0, img = null;
    for (const [kind, id] of Object.entries(K.ids)) {
      const u = ST.assets.url('battle', id, 256); if (!u) continue;
      const t = ST.assets.texture(u); if (!t) { ST.assets.load(u); continue; }
      try { tex[kind] = t.source.resource; n++; } catch (e) { /* built instead */ }
    }
    if (K.img && !K.ids.face) {                                 // the wall picture's material, only while there is no face texture
      const u = ST.assets.url('battle', K.img, 256), t = u ? ST.assets.texture(u) : null; if (u && !t) ST.assets.load(u);
      try { if (t) { img = t.source.resource; n += 10; } } catch (e) { img = null; }
    }
    void lvl;
    return { tex, img, n, look: K.look };
  }
  // one cell of wall, or one half of a gate, as BattlePieces builds it: { cv, tex, geom, n }
  function wallCell(d, part) {
    const set = wallSet(d.lvl), key = (part ? 'gate:' + d.axis + ':' + part : 'wall:' + (d.mask | 0) + ':' + (d.gate | 0)) + ':' + d.lvl + ':' + set.n + ':' + team(); let w = S.walls.get(key);
    if (!w) {
      const o = { tex: set.tex, img: set.img, lvl: d.lvl, look: set.look, colour: team(), scale: BAKE }, p = part ? BattlePieces.gate(Object.assign(o, { axis: d.axis, part })) : BattlePieces.wall(Object.assign(o, { mask: d.mask | 0, gate: d.gate | 0 }));
      w = { cv: p.cv, tex: null, geom: { k: ISO.HW / (BattlePieces.HW * BAKE), ax: p.ax, ay: p.ay }, n: set.n, dy: p.dy || 0 }; S.walls.set(key, w);
    }
    return w;
  }
  const wallTex = w => w.tex || (w.tex = PIXI.Texture.from(w.cv));

  function artUrl(id, lvl) {
    for (let n = lvl; n >= 1; n--) { const u = ST.assets.url('battle', `${id}@${n}`, 512); if (u) return u; }
    return null;
  }
  const standGeomOf = (id, lvl, mask) => { const d = standPiece(id, lvl, mask); return { k: ISO.HW / (BattlePieces.HW * BAKE), ax: d.ax, ay: d.ay }; };
  function artGeom(tex, id) {
    try { if (typeof EngineWorld !== 'undefined' && typeof EngineWorld.standGeom === 'function') { const g = EngineWorld.standGeom(tex, id, 1); if (g) return { k: g.k * (K[id] / 0.86), ax: g.ax, ay: g.ay }; } } catch (e) { /* the fallback below */ }
    return { k: K[id] * 2 * ISO.HW / Math.max(1, tex.width), ax: 0.5, ay: 0.8 };
  }

  // ---------------------------------------------------------------- the pieces in the town
  function place(rec) {
    const p = ISO.centre(rec.r, rec.c), g = rec.geom;
    rec.sp.anchor.set(g.ax, g.ay); rec.sp.scale.set(g.k); rec.sp.position.set(p.x, p.y); rec.sp.zIndex = depthZ(rec.r, rec.c);
  }
  function makeWall(d) {                                     // a wall cell, or a gate (two pictures: the post behind, the post in front)
    const rec = { r: d.r, c: d.c, id: d.id, lvl: d.lvl, mask: d.mask | 0, gate: d.gate | 0, axis: d.axis, art: true, n: -1, sp: new PIXI.Sprite(), sp2: d.id === 'gate' ? new PIXI.Sprite() : null, destroy() { this.sp.destroy(); if (this.sp2) this.sp2.destroy(); } };
    for (const sp of [rec.sp, rec.sp2]) if (sp) { sp.eventMode = 'none'; ST.layers.world.minis.addChild(sp); }
    dressWall(rec);
    return rec;
  }
  function dressWall(rec) {
    const p = ISO.centre(rec.r, rec.c);
    const put = (sp, w, dz) => { sp.texture = wallTex(w); sp.anchor.set(w.geom.ax, w.geom.ay); sp.scale.set(w.geom.k); sp.position.set(p.x, p.y); sp.zIndex = depthZ(rec.r, rec.c) + dz; };
    if (rec.id === 'gate') { const a = wallCell(rec, 'far'), b = wallCell(rec, 'near'); put(rec.sp, a, -40); put(rec.sp2, b, 40); rec.n = a.n; }
    else { const w = wallCell(rec); put(rec.sp, w, 0); rec.n = w.n; }
  }
  function make(d) {
    if ((d.id === 'wall' || d.id === 'gate') && typeof BattlePieces.wall === 'function') return makeWall(d);
    const sp = new PIXI.Sprite(standTexture(d.id, d.lvl, d.mask)); sp.eventMode = 'none';
    const rec = { r: d.r, c: d.c, id: d.id, lvl: d.lvl, mask: d.mask | 0, sp, geom: standGeomOf(d.id, d.lvl, d.mask), url: artUrl(d.id, d.lvl), art: false };
    if (rec.url) ST.assets.load(rec.url);
    place(rec);
    ST.layers.world.minis.addChild(sp);
    return rec;
  }
  function sync() {
    if (!ST.layers || typeof Battle === 'undefined' || !Battle.on || typeof Meta === 'undefined' || !Meta.profile) return;
    const list = withMasks(Battle.pieces(), openIn(typeof Sim !== 'undefined' ? Sim.state : null)), sig = Meta.profile.activeSector + '|' + list.map(d => `${d.r},${d.c},${d.id},${d.lvl}`).sort().join(';');
    if (sig !== S.sig) {
      S.sig = sig;
      const keep = new Map();
      for (const d of list) {
        const k = `${d.r},${d.c}`, old = S.recs.get(k);
        if (old && old.id === d.id && old.lvl === d.lvl && old.mask === (d.mask | 0) && (old.gate | 0) === (d.gate | 0) && old.axis === d.axis) { keep.set(k, old); S.recs.delete(k); } else keep.set(k, make(d));
      }
      for (const rec of S.recs.values()) { if (rec.destroy) rec.destroy(); else rec.sp.destroy(); }
      S.recs = keep;
      drawOverlay();
    }
    for (const rec of S.recs.values()) {                         // a picture that has arrived takes the stand-in's place
      if (rec.id === 'wall' || rec.id === 'gate') { if (rec.n !== wallSet(rec.lvl).n) dressWall(rec); continue; }   // a wall is built here (BATTLES.md 20): again when a texture arrives
      if (rec.art || !rec.url) continue;
      const tex = ST.assets.texture(rec.url); if (!tex) continue;
      rec.art = true;
      rec.sp.texture = tex; rec.geom = artGeom(tex, rec.id); place(rec);
    }
  }

  // ---------------------------------------------------------------- placing: the cells a piece may go on, and the piece picked
  // mode: null | { id (the piece being placed, or null), sel: {r, c} | null }
  function setMode(m) { S.mode = m || null; if (!S.mode || !(S.mode.id || S.mode.moving)) setHover(null); if (!S.mode) { S.ring = null; S.ringKey = ''; } drawOverlay(); }
  function drawOverlay() {
    if (!ST.layers) return;
    if (!S.overlay) { S.overlay = new PIXI.Graphics(); S.overlay.eventMode = 'none'; ST.layers.overlayGroundInner.addChild(S.overlay); }
    const g = S.overlay; g.clear();
    const m = S.mode, s = typeof Sim !== 'undefined' ? Sim.state : null;
    // a proposed layout: the pieces that would move stand faint where they are now
    const going = new Set(m && S.prop ? S.prop.filter(d => d.state === 'moved').map(d => d.from.r + ',' + d.from.c) : []);
    for (const [k, rec] of S.recs) { const a = going.has(k) ? 0.22 : 1; if (rec.sp.alpha !== a) rec.sp.alpha = a; if (rec.sp2 && rec.sp2.alpha !== a) rec.sp2.alpha = a; }
    for (const sp of S.propSprites) sp.visible = !!m;
    if (!m || !s) return;
    if (S.prop) { drawProposal(g); return; }
    if (m.id || m.moving) {
      const P = s.plot || { r0: 0, c0: 0, r1: s.grid.length - 1, c1: s.grid[0].length - 1 };
      let n = 0;
      for (let r = P.r0; r <= P.r1; r++) for (let c = P.c0; c <= P.c1; c++) { if (s.grid[r][c] || Battle.pieceAt(r, c)) continue; g.roundRect(c * CELL + 3, r * CELL + 3, CELL - 6, CELL - 6, 6); n++; }
      if (n) g.fill({ color: 0xA6C95E, alpha: 0.22 }).stroke({ width: 1.5, color: 0xFFE3A0, alpha: 0.75 });
    }
    for (const rec of S.recs.values()) if (rec.id !== 'gate') g.roundRect(rec.c * CELL + 5, rec.r * CELL + 5, CELL - 10, CELL - 10, 5);
    if (S.recs.size) g.stroke({ width: 1.2, color: 0xF5EAD0, alpha: 0.4 });
    if (m.sel) g.roundRect(m.sel.c * CELL + 2, m.sel.r * CELL + 2, CELL - 4, CELL - 4, 6).fill({ color: 0xE8B84A, alpha: 0.3 }).stroke({ width: 2.5, color: 0xFFE3A0, alpha: 1 });
    drawRing(g);
  }
  // ---------------------------------------------------------------- reach: a ring on the ground (BATTLES.md section 17)
  // ring: null | { r, c, max, min, ok, also: [{ r, c, max }] } in cells from the middle of the cell. `also` are the
  // pieces of the same kind that already stand, drawn faint, so a gap between them can be seen. The layer is the flat
  // grid, slanted by the stage, so a circle here lies on the ground as it should.
  function setRing(ring) {
    const k = ring ? `${ring.r},${ring.c},${ring.max},${ring.min || 0},${ring.ok === false ? 0 : 1},${(ring.also || []).map(o => o.r + '.' + o.c).join('/')}` : '';
    if (k === S.ringKey) return;
    S.ringKey = k; S.ring = ring || null; drawOverlay();
  }
  function drawRing(g) {
    const R = S.ring; if (!R) return;
    for (const o of R.also || []) g.circle((o.c + 0.5) * CELL, (o.r + 0.5) * CELL, o.max * CELL).fill({ color: 0xFFE3A0, alpha: 0.05 }).stroke({ width: 1.5, color: 0xFFE3A0, alpha: 0.28 });
    if (!R.max) return;
    const x = (R.c + 0.5) * CELL, y = (R.r + 0.5) * CELL, hue = R.ok === false ? 0xFF6A5A : 0xFFE3A0;
    g.circle(x, y, R.max * CELL).fill({ color: hue, alpha: 0.1 }).stroke({ width: 3, color: hue, alpha: 0.9 });
    if (R.min) g.circle(x, y, R.min * CELL).fill({ color: 0x1A0F0A, alpha: 0.3 }).stroke({ width: 2, color: 0xFF8A6A, alpha: 0.85 });   // nearer than this it cannot hit
  }
  // ---------------------------------------------------------------- a proposed layout, before it is accepted
  // list: null | [{ id, lvl, r, c, state: 'same'|'moved'|'new', from? }]. Shown only while a mode is set.
  function setProposal(list) {
    for (const sp of S.propSprites) if (!sp.destroyed) sp.destroy();
    S.propSprites = []; S.prop = list && list.length ? list : null;
    if (S.prop && ST.layers) {
      for (const d of withMasks(S.prop)) {
        if (d.state === 'same') continue;
        const url = artUrl(d.id, d.lvl), art = url ? ST.assets.texture(url) : null; if (url && !art) ST.assets.load(url);
        const g = art ? artGeom(art, d.id) : standGeomOf(d.id, d.lvl, d.mask), p = ISO.centre(d.r, d.c), sp = new PIXI.Sprite(art || standTexture(d.id, d.lvl, d.mask));
        sp.eventMode = 'none'; sp.anchor.set(g.ax, g.ay); sp.scale.set(g.k); sp.position.set(p.x, p.y); sp.zIndex = depthZ(d.r, d.c) + 1; sp.alpha = 0.78; sp.visible = !!S.mode;
        ST.layers.world.minis.addChild(sp); S.propSprites.push(sp);
      }
    }
    drawOverlay();
  }
  function drawProposal(g) {
    let n = 0;
    for (const d of S.prop) if (d.state === 'new') { g.roundRect(d.c * CELL + 3, d.r * CELL + 3, CELL - 6, CELL - 6, 6); n++; }
    if (n) g.fill({ color: 0xA6C95E, alpha: 0.3 }).stroke({ width: 2, color: 0xD8F08A, alpha: 0.95 });
    n = 0;
    for (const d of S.prop) if (d.state === 'moved') { g.roundRect(d.c * CELL + 3, d.r * CELL + 3, CELL - 6, CELL - 6, 6); n++; }
    if (n) g.fill({ color: 0x6FC3E8, alpha: 0.26 }).stroke({ width: 2, color: 0xBFE9FF, alpha: 0.95 });
    n = 0;
    for (const d of S.prop) if (d.state === 'moved') { g.moveTo((d.from.c + 0.5) * CELL, (d.from.r + 0.5) * CELL).lineTo((d.c + 0.5) * CELL, (d.r + 0.5) * CELL); n++; }
    if (n) g.stroke({ width: 1.5, color: 0xBFE9FF, alpha: 0.55 });
    n = 0;
    for (const d of S.prop) if (d.state === 'same') { g.roundRect(d.c * CELL + 5, d.r * CELL + 5, CELL - 10, CELL - 10, 5); n++; }
    if (n) g.stroke({ width: 1.2, color: 0xF5EAD0, alpha: 0.5 });
  }
  // where the middle of a cell is on the screen (for a note beside it, and for the checks' taps)
  function screenOfCell(r, c) { const p = ISO.centre(r, c); return EngineCamera.worldToScreen(p.x, p.y); }
  // A pointer over the town while a piece is being placed or moved: the piece itself, see-through, on the cell under
  // the pointer (red where it may not stand). h: null | { r, c, id, lvl, ok }
  function setHover(h) {
    const k = h ? `${h.r},${h.c},${h.id},${h.lvl},${h.ok ? 1 : 0}` : '';
    if (k === S.hoverKey && (!h || (S.ghost && !S.ghost.destroyed))) return;
    S.hoverKey = k;
    if (!h || !ST.layers) { if (S.ghost && !S.ghost.destroyed) S.ghost.visible = false; return; }
    if (!S.ghost || S.ghost.destroyed) { S.ghost = new PIXI.Sprite(); S.ghost.eventMode = 'none'; ST.layers.world.minis.addChild(S.ghost); }
    const url = artUrl(h.id, h.lvl), art = url ? ST.assets.texture(url) : null; if (url && !art) ST.assets.load(url);
    const g = art ? artGeom(art, h.id) : standGeomOf(h.id, h.lvl, 0), p = ISO.centre(h.r, h.c), sp = S.ghost;
    sp.texture = art || standTexture(h.id, h.lvl, 0); sp.anchor.set(g.ax, g.ay); sp.scale.set(g.k); sp.position.set(p.x, p.y); sp.zIndex = depthZ(h.r, h.c) + 1;
    sp.alpha = h.ok ? 0.72 : 0.5; sp.tint = h.ok ? 0xFFFFFF : 0xFF6A5A; sp.visible = true;
  }
  // the ground cell under a screen point (a building's picture rising over the cell behind it does not take the tap)
  function cellAtScreen(x, y) {
    const s = typeof Sim !== 'undefined' ? Sim.state : null; if (!s) return null;
    const w = EngineCamera.screenToWorld(x, y), q = ISO.toGrid(w.x, w.y), c = Math.floor(q.gx), r = Math.floor(q.gy);
    return r >= 0 && r < s.grid.length && c >= 0 && c < s.grid[0].length ? { r, c } : null;
  }

  // ---------------------------------------------------------------- thumbnails (EngineWorld.thumbnail)
  function thumbPieces(state) {
    if (!state) return [];
    if (Array.isArray(state.battleDef)) return withMasks(state.battleDef.filter(d => d && d.id !== 'trap'), openIn(state));
    if (typeof Battle === 'undefined' || !Battle.on || !state.sector) return [];
    return withMasks(Battle.pieces(state.sector).filter(d => state.grid[d.r] && d.c < state.grid[d.r].length && !state.grid[d.r][d.c]), openIn(state));
  }
  function thumbDraw(g, d, ctr, sc) {
    if ((d.id === 'wall' || d.id === 'gate') && typeof BattlePieces.wall === 'function') {   // walls join on a thumbnail as they do in the town
      try { for (const part of d.id === 'gate' ? ['far', 'near'] : [null]) { const w = wallCell(d, part), cw = w.cv.width * w.geom.k * sc, ch = w.cv.height * w.geom.k * sc; g.drawImage(w.cv, ctr.x - w.geom.ax * cw, ctr.y - w.geom.ay * ch, cw, ch); } return; } catch (e) { if (d.id === 'gate') return; }
    }
    const url = artUrl(d.id, d.lvl), tex = url ? ST.assets.texture(url) : null;
    try {
      if (tex && tex.source && tex.source.resource) { const q = artGeom(tex, d.id), w = tex.width * q.k * sc, h = tex.height * q.k * sc; g.drawImage(tex.source.resource, ctr.x - q.ax * w, ctr.y - q.ay * h, w, h); return; }
    } catch (e) { /* the stand-in */ }
    const st = standPiece(d.id, d.lvl, d.mask), q = standGeomOf(d.id, d.lvl, d.mask), w = st.cv.width * q.k * sc, h = st.cv.height * q.k * sc;
    g.drawImage(st.cv, ctr.x - q.ax * w, ctr.y - q.ay * h, w, h);
  }

  function init() {
    if (S.timer) return;
    S.timer = setInterval(sync, 400);
    if (typeof Sim !== 'undefined' && Sim && typeof Sim.on === 'function') { Sim.on('battle', d => { if (d && d.kind === 'def') { sync(); drawOverlay(); } }); Sim.on('sector', () => { S.sig = null; sync(); }); Sim.on('built', drawOverlay); Sim.on('plot', drawOverlay); }
    sync();
  }
  if (typeof window !== 'undefined') { if (document.readyState === 'complete') setTimeout(init, 0); else window.addEventListener('load', () => setTimeout(init, 0)); }

  return { init, sync, setMode, setHover, setRing, setProposal, screenOfCell, get ring() { return S.ring; }, get proposal() { return S.prop; }, get hover() { return S.ghost && !S.ghost.destroyed && S.ghost.visible ? S.hoverKey : ''; }, get mode() { return S.mode; }, cellAtScreen, thumbPieces, thumbDraw, cardUrl, artUrl, get count() { let n = 0; for (const r of S.recs.values()) if (r.id !== 'gate') n++; return n; }, get gates() { let n = 0; for (const r of S.recs.values()) if (r.id === 'gate') n++; return n; } };
})();
