// ============================================================
// BUILD THE AGES — engine/dress.js: how a theme pack looks in the world (packs.js holds what is owned and worn)
//
//   Buildings   EngineDress.texture(url, base, packId) is a building picture dyed in a pack (Packs.paint), made once
//               and kept. The dyeing is plain canvas work of 10 to 60 ms a picture, so it is done off the frame's
//               budget: one picture a frame, the building showing what it had until its own is ready. A drawn
//               building then costs exactly what it did (one sprite, one texture); nothing is filtered per frame.
//               Pictures no building has shown for a while are let go when there are many (fewer on a phone, where
//               they are also made at three quarters of the size).
//   The scene   the pack on the whole town (Packs.scene) also tints the ground, the beach and the water (sea.js reads
//               groundTint and, where the pack has its own painted ground, groundPiece), lays an even light over the
//               view (post.js relight), sets things drifting over the town (petals, bubbles, embers, snow ...; in space stardust, comet ice ...) and
//               flies its pennants over the larger buildings. With its pictures in (PACKS[i].art, tools/pack-art.mjs)
//               its decorations stand on free ground beside the town.
//
// Reads Packs, Sim.state and the world's boxes; writes nothing that is saved. Classic script: exports `EngineDress`.
//
// Port Solace (this copy, marked /*ps*/): a station stands in space, so a pack dyes its modules, lays its light over the
// view (a wash of its own on the screen layer: this engine has no EnginePost.relight) and sets its particles drifting
// (in the camera's fx layer: there is no atmos layer). The worlds' ground, decorations and pennants are a town's on land
// and are not drawn here. Otherwise the same file as platform/play/js/engine/dress.js: port edits both ways.
// ============================================================
'use strict';

const EngineDress = (() => {
  const U = EngineUtil, ST = EngineStage, TAU = Math.PI * 2;
  /*ps*/ const PHONE = ST.PHONE != null ? ST.PHONE : (() => { try { return matchMedia('(pointer: coarse)').matches || Math.min(screen.width, screen.height) < 600; } catch (e) { return false; } })();
  const STATION = true;   /*ps*/ // no ground, decorations or pennants (see above)
  const on = () => typeof Packs !== 'undefined' && Packs.on();
  const BAKE_SCALE = PHONE ? 0.75 : 1, KEEP = PHONE ? 30 : 64, IDLE_MS = 6000;
  const S = { cache: new Map(), queue: [], sceneKey: null, parts: [], partKind: null, flags: [], flagKey: '', flagTex: new Map(), decor: [], decorKey: '', t: 0, sweepAt: 0, bakes: 0, bakeMs: 0 };

  // ---------------------------------------------------------------- dyed building pictures
  const keyOf = (url, pack) => pack + '|' + url;
  const artKey = url => { const m = /([^/]+)\.webp/.exec(decodeURIComponent(url || '')); return m ? m[1] : ''; };
  function texture(url, base, packId) {
    const key = keyOf(url, packId), e = S.cache.get(key);
    if (e) { e.at = U.nowMs(); return e.tex; }
    if (!S.queue.some(q => q.key === key)) S.queue.push({ key, url, base, packId });
    return null;
  }
  function touch(url, packId) { const e = S.cache.get(keyOf(url, packId)); if (e) e.at = U.nowMs(); }
  function bakeOne() {
    const job = S.queue.shift(); if (!job) return;
    const t0 = U.nowMs();
    let tex = null;
    try {
      const src = job.base && job.base.source && job.base.source.resource;
      const cv = src ? Packs.paint(src, job.packId, null, artKey(job.url), BAKE_SCALE) : null;
      if (cv) { tex = ST.textureFromCanvas(cv); tex.source.scaleMode = 'linear'; tex.source.autoGenerateMipmaps = true; }
    } catch (e) { tex = null; }
    // a picture that cannot be read (or a pack that is gone) stays as it is: the plain picture stands in for good
    S.cache.set(job.key, { tex: tex || job.base, own: !!tex, at: U.nowMs() });
    S.bakes++; S.bakeMs += U.nowMs() - t0;
  }
  function sweep(now) {
    if (S.cache.size <= KEEP) return;
    const old = [...S.cache].filter(([, e]) => now - e.at > IDLE_MS).sort((a, b) => a[1].at - b[1].at);
    for (const [key, e] of old) {
      if (S.cache.size <= KEEP) break;
      S.cache.delete(key); if (e.own) ST.destroyTexture(e.tex);
    }
  }

  // ---------------------------------------------------------------- the scene: ground, light
  const scene = () => (on() ? Packs.scene() : null);
  const sectorId = () => (typeof Sim !== 'undefined' && Sim && Sim.state && Sim.state.sector) || 'home';
  function groundTint() { const p = scene(); return p && p.ground ? p.ground : null; }
  // the pack's own painted ground, once its pictures are in: { url, cells } for 'land' and 'water'
  function groundPiece(k) {
    const p = scene(), g = p && p.art && p.art.ground && p.art.ground[k]; if (!g) return null;
    const url = PACK_ART_BASE + ((PHONE && g.small) || g.url);
    if (!ST.assets.texture(url)) { ST.assets.load(url); return null; }
    return { url, cells: g.cells };
  }
  function applyScene() {
    const p = scene();
    if (!STATION && typeof EngineSpace !== 'undefined' && EngineSpace.rebuild) EngineSpace.rebuild();
    if (typeof EnginePost !== 'undefined' && EnginePost.relight && typeof GAME_THEME !== 'undefined') {
      const rg = GAME_THEME.regions && GAME_THEME.regions[sectorId()], base = (rg && rg.light) || null;
      if (p && p.wash) EnginePost.relight(Object.assign({}, base || {}, { wash: p.wash }), sectorId() + '|' + p.id);
      else EnginePost.relight(base, sectorId());
    } else washTo(p && p.wash);   /*ps*/
    buildParticles(p);
  }
  /*ps*/ // The pack's even light: one white sprite over the screen in the wash's colour, at its alpha (a draw a frame, no filter).
  let wash = null;
  function washTo(w) {
    if (!w) { if (wash) wash.visible = false; return; }
    if (!wash) { wash = new PIXI.Sprite(PIXI.Texture.WHITE); wash.eventMode = 'none'; ST.layers.fxScreen.addChild(wash); }
    wash.tint = (w[0] << 16) | (w[1] << 8) | w[2]; wash.alpha = w[3]; wash.visible = true;
  }
  function updateWash() { if (wash && wash.visible) { wash.position.set(0, 0); wash.width = ST.w; wash.height = ST.h; } }

  // ---------------------------------------------------------------- what drifts over the town
  // n: how many on a computer (half on a phone); r: size in screen px; fall, wind, sway as the weather's (sea.js);
  // spin: turns as it falls; pulse: glows and fades; add: drawn as light; sx, sy: stretched along and across;
  // align: turned to the way it travels on screen (a streak)
  const KINDS = {
    petals:    { n: 44, r: 5, fall: 0.03, wind: 0.012, sway: 0.004, spin: 1.6, colors: ['#FFC4D6', '#FF9EBB', '#FFE1EA'], shape: 'petal' },
    leaves:    { n: 34, r: 5.5, fall: 0.034, wind: 0.016, sway: 0.005, spin: 2.2, colors: ['#D98A2B', '#B5651D', '#E8B84A', '#8A9A3A'], shape: 'petal' },
    confetti:  { n: 50, r: 4, fall: 0.045, wind: 0.006, sway: 0.006, spin: 5, colors: ['#FF5A6E', '#FFD23F', '#4FC3F7', '#7EDC8A', '#C77DFF'], shape: 'chip' },
    bubbles:   { n: 30, r: 6, fall: -0.022, wind: 0.003, sway: 0.003, colors: ['#DDF6FF'], shape: 'ring' },
    embers:    { n: 40, r: 2.6, fall: -0.03, wind: 0.008, sway: 0.004, pulse: 3, add: true, colors: ['#FFB04A', '#FF7A2A'], shape: 'glow' },
    snow:      { n: 90, r: 2.6, fall: 0.036, wind: 0.006, sway: 0.0016, colors: ['#FFFFFF'], shape: 'soft' },
    sparkle:   { n: 34, r: 5, fall: 0.002, wind: 0.001, sway: 0.0006, pulse: 2.2, add: true, colors: ['#FFF6C8', '#FFFFFF'], shape: 'star' },
    fireflies: { n: 30, r: 3.2, fall: -0.002, wind: 0.003, sway: 0.006, pulse: 1.3, add: true, colors: ['#E8FF8A', '#FFE9A0'], shape: 'glow' },
    rain:      { n: 110, r: 9, fall: 0.5, wind: 0.09, sway: 0, colors: ['#D6E4F2'], shape: 'streak', a: [0.25, 0.5] },
    motes:     { n: 40, r: 2, fall: 0.002, wind: 0.004, sway: 0.0016, pulse: 0.8, add: true, colors: ['#FFE2A0'], shape: 'glow' },
    // space (Port Solace's packs, buildtheages tools/ps-packs.mjs): nothing falls there; things drift, stream and glint
    stardust:  { n: 56, r: 1.9, fall: 0.003, wind: 0.005, sway: 0.001, pulse: 1.7, add: true, colors: ['#FFFFFF', '#CFE4FF', '#FFE9C2'], shape: 'glow' },
    comet_ice: { n: 30, r: 4.4, fall: 0.006, wind: 0.013, sway: 0.002, spin: 0.9, add: true, colors: ['#E6F7FF', '#A8DEFF', '#FFFFFF'], shape: 'crystal', a: [0.55, 0.95] },
    ion:       { n: 36, r: 2.6, fall: -0.006, wind: 0.01, sway: 0.008, pulse: 4.5, add: true, colors: ['#7FF6FF', '#4FB8FF', '#D6F6FF'], shape: 'spark' },
    meteors:   { n: 8, r: 9, fall: 0.15, wind: 0.11, sway: 0, pulse: 0.9, align: true, sx: 3.2, add: true, colors: ['#FFE6B8', '#FFFFFF'], shape: 'meteor', a: [0.55, 0.95] },
    solar_wind: { n: 34, r: 8, fall: 0.012, wind: 0.11, sway: 0, align: true, sx: 3, sy: 0.6, add: true, colors: ['#FFE2A8', '#FFC870'], shape: 'dash', a: [0.16, 0.42] },
    nebula:    { n: 14, r: 26, fall: 0.002, wind: 0.003, sway: 0.0012, pulse: 0.5, add: true, colors: ['#B07CFF', '#FF7EC8', '#6FD8FF'], shape: 'soft', a: [0.1, 0.24] },
    aurora:    { n: 9, r: 26, fall: 0, wind: 0.004, sway: 0.003, pulse: 0.7, sy: 3, add: true, colors: ['#4CFFB4', '#7FE0FF', '#B48CFF'], shape: 'ribbon', a: [0.14, 0.3] },
    plasma:    { n: 22, r: 6, fall: -0.012, wind: 0.004, sway: 0.004, pulse: 1.4, add: true, colors: ['#FF8AE2', '#8AD8FF', '#C9A0FF'], shape: 'orb' },
  };
  function partTexture(shape, color) {
    return ST.bake('dress|' + shape + '|' + color, 32, 32, g => {
      g.fillStyle = color; g.strokeStyle = color;
      if (shape === 'petal') { g.beginPath(); g.ellipse(16, 16, 14, 7, 0.5, 0, TAU); g.fill(); g.globalAlpha = 0.35; g.fillStyle = '#FFFFFF'; g.beginPath(); g.ellipse(13, 13, 7, 3, 0.5, 0, TAU); g.fill(); }
      else if (shape === 'chip') { g.fillRect(5, 10, 22, 12); }
      else if (shape === 'ring') { g.lineWidth = 2.4; g.globalAlpha = 0.85; g.beginPath(); g.arc(16, 16, 12, 0, TAU); g.stroke(); g.globalAlpha = 0.9; g.fillStyle = '#FFFFFF'; g.beginPath(); g.arc(11, 11, 2.6, 0, TAU); g.fill(); }
      else if (shape === 'streak') { g.lineWidth = 2; g.lineCap = 'round'; g.beginPath(); g.moveTo(12, 2); g.lineTo(20, 30); g.stroke(); }
      else if (shape === 'crystal') {   // a six-pointed glint of ice
        const gr = g.createRadialGradient(16, 16, 0, 16, 16, 10); gr.addColorStop(0, U.rgba(color, 0.9)); gr.addColorStop(1, U.rgba(color, 0));
        g.fillStyle = gr; g.fillRect(0, 0, 32, 32); g.lineCap = 'round';
        for (let i = 0; i < 3; i++) { const a = i * Math.PI / 3, dx = Math.cos(a) * 14, dy = Math.sin(a) * 14; g.lineWidth = 2; g.beginPath(); g.moveTo(16 - dx, 16 - dy); g.lineTo(16 + dx, 16 + dy); g.stroke(); }
      } else if (shape === 'spark' || shape === 'orb') {   // a hot point with a halo; an orb is a glowing shell
        const gr = g.createRadialGradient(16, 16, 0, 16, 16, 16);
        if (shape === 'spark') { gr.addColorStop(0, '#FFFFFF'); gr.addColorStop(0.18, U.rgba(color, 1)); gr.addColorStop(0.45, U.rgba(color, 0.35)); gr.addColorStop(1, U.rgba(color, 0)); }
        else { gr.addColorStop(0, U.rgba(color, 0.12)); gr.addColorStop(0.62, U.rgba(color, 0.35)); gr.addColorStop(0.8, U.rgba(color, 0.95)); gr.addColorStop(1, U.rgba(color, 0)); }
        g.fillStyle = gr; g.fillRect(0, 0, 32, 32);
        if (shape === 'orb') { g.globalAlpha = 0.8; g.fillStyle = '#FFFFFF'; g.beginPath(); g.arc(11, 11, 2.4, 0, TAU); g.fill(); }
      } else if (shape === 'meteor' || shape === 'dash') {   // along +x: a fading tail and, for a meteor, a bright head
        const gr = g.createLinearGradient(0, 0, 32, 0); gr.addColorStop(0, U.rgba(color, 0)); gr.addColorStop(shape === 'meteor' ? 0.85 : 0.5, U.rgba(color, 0.9)); gr.addColorStop(1, U.rgba(color, shape === 'meteor' ? 1 : 0));
        g.fillStyle = gr; g.fillRect(0, 14.5, 32, 3);
        if (shape === 'meteor') { const hd = g.createRadialGradient(28, 16, 0, 28, 16, 4); hd.addColorStop(0, '#FFFFFF'); hd.addColorStop(1, U.rgba(color, 0)); g.fillStyle = hd; g.fillRect(24, 12, 8, 8); }
      } else if (shape === 'ribbon') {   // a soft upright band of light, stretched tall (sy)
        const gx = g.createLinearGradient(0, 0, 32, 0); gx.addColorStop(0, U.rgba(color, 0)); gx.addColorStop(0.5, U.rgba(color, 0.85)); gx.addColorStop(1, U.rgba(color, 0));
        g.fillStyle = gx; g.fillRect(0, 0, 32, 32);
        g.globalCompositeOperation = 'destination-in';
        const gy = g.createLinearGradient(0, 0, 0, 32); gy.addColorStop(0, 'rgba(0,0,0,0)'); gy.addColorStop(0.3, 'rgba(0,0,0,1)'); gy.addColorStop(0.75, 'rgba(0,0,0,0.8)'); gy.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = gy; g.fillRect(0, 0, 32, 32); g.globalCompositeOperation = 'source-over';
      }
      else if (shape === 'star') {
        const gr = g.createRadialGradient(16, 16, 0, 16, 16, 16); gr.addColorStop(0, U.rgba(color, 1)); gr.addColorStop(0.3, U.rgba(color, 0.5)); gr.addColorStop(1, U.rgba(color, 0));
        g.fillStyle = gr; g.fillRect(0, 0, 32, 32);
        g.fillStyle = color; g.beginPath(); g.moveTo(16, 0); g.lineTo(18, 14); g.lineTo(32, 16); g.lineTo(18, 18); g.lineTo(16, 32); g.lineTo(14, 18); g.lineTo(0, 16); g.lineTo(14, 14); g.closePath(); g.fill();
      } else {
        const gr = g.createRadialGradient(16, 16, 0, 16, 16, 16);
        gr.addColorStop(0, U.rgba(color, 1)); gr.addColorStop(shape === 'glow' ? 0.28 : 0.45, U.rgba(color, shape === 'glow' ? 0.7 : 0.9)); gr.addColorStop(1, U.rgba(color, 0));
        g.fillStyle = gr; g.fillRect(0, 0, 32, 32);
      }
    }).texture;
  }
  // Their places are not the game's random numbers: a seeded test run must not change course because a pack is worn.
  let seed = 0x9E3779B9;
  const rnd = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return ((seed >>> 0) % 100000) / 100000; };
  function buildParticles(p) {
    for (const q of S.parts) { try { q.sp.destroy(); } catch (e) { /* gone */ } }
    S.parts = []; S.partKind = null;
    const K = p && KINDS[p.particles]; if (!K) return;
    const n = Math.round(K.n * (PHONE ? 0.5 : 1));
    for (let i = 0; i < n; i++) {
      const sp = new PIXI.Sprite(partTexture(K.shape, K.colors[i % K.colors.length])); sp.eventMode = 'none'; sp.anchor.set(0.5);
      if (K.add) sp.blendMode = 'add';
      const a = K.a || (K.add ? [0.45, 0.95] : [0.7, 1]);
      (ST.layers.atmos || ST.layers.fx).addChild(sp);   /*ps*/ // Port Solace: no atmos layer
      S.parts.push({ sp, u: rnd(), v: rnd(), z: 0.6 + rnd() * 0.8, ph: rnd() * TAU, a: a[0] + rnd() * (a[1] - a[0]) });
    }
    S.partKind = p.particles;
  }
  function updateParticles(dt) {
    if (!S.parts.length) return;
    const K = KINDS[S.partKind], cam = ST.layers.cam, k = cam.scale.x || 1, t = S.t;
    const x0 = -cam.position.x / k, y0 = -cam.position.y / k, w = ST.w / k, h = ST.h / k;
    const hide = ST.reduced || ST.tier === 0, sx = K.sx || 1, sy = K.sy || 1;
    const turn = K.align ? Math.atan2(K.fall * (h + 80 / k), K.wind * (w + 80 / k)) : 0;   // a streak points the way it goes
    for (const p of S.parts) {
      p.sp.visible = !hide; if (hide) continue;
      p.u += (K.wind * p.z + Math.sin(t * 0.8 + p.ph) * K.sway) * dt * 6;
      p.v += K.fall * p.z * dt * 6;
      p.u -= Math.floor(p.u); p.v -= Math.floor(p.v);
      p.sp.position.set(x0 + p.u * (w + 80 / k) - 40 / k, y0 + p.v * (h + 80 / k) - 40 / k);
      const sc = K.r * p.z / 16 / k;
      if (K.spin) { p.sp.rotation = t * K.spin * (p.z - 0.2) + p.ph; p.sp.scale.set(sc, sc * (0.45 + 0.55 * Math.abs(Math.sin(t * K.spin * 0.7 + p.ph)))); }
      else { p.sp.scale.set(sc * sx, sc * sy); if (K.align) p.sp.rotation = turn; }
      p.sp.alpha = K.pulse ? p.a * (0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * K.pulse + p.ph * 3))) : p.a;
    }
  }

  // ---------------------------------------------------------------- pennants
  // A pole with a two-colour pennant over the town hall and every building at its second level or above, in the colours
  // of the pack that building wears. Four baked frames a pack, stepped: no drawing while the game runs.
  const FRAMES = 4, FW = 40, FH = 44;
  function flagFrames(p) {
    let fr = S.flagTex.get(p.id); if (fr) return fr;
    const [c0, c1] = p.pennant || ['#C22A1E', '#F2C230'];
    const rec = ST.bake('dress|flag|' + p.id, FW * FRAMES, FH, g => {
      for (let i = 0; i < FRAMES; i++) {
        const x = i * FW + 6, ph = i / FRAMES * TAU;
        g.fillStyle = '#5A4630'; g.fillRect(x - 1.5, 4, 3, FH - 4);
        g.fillStyle = '#E8C66A'; g.beginPath(); g.arc(x, 4, 3, 0, TAU); g.fill();
        const wave = d => Math.sin(ph + d * 3.2) * 2.6 * d;
        for (const [col, y0, y1] of [[c0, 7, 16], [c1, 16, 22]]) {
          g.fillStyle = col; g.beginPath(); g.moveTo(x + 1.5, y0);
          for (let s = 0; s <= 8; s++) { const d = s / 8; g.lineTo(x + 1.5 + d * 30, y0 + wave(d) + d * (14.5 - y0) * 0.9); }
          for (let s = 8; s >= 0; s--) { const d = s / 8; g.lineTo(x + 1.5 + d * 30, y1 + wave(d) - d * (y1 - 14.5) * 0.9); }
          g.closePath(); g.fill();
        }
        g.strokeStyle = 'rgba(40,28,16,.45)'; g.lineWidth = 1; g.beginPath(); g.moveTo(x + 1.5, 7);
        for (let s = 0; s <= 8; s++) { const d = s / 8; g.lineTo(x + 1.5 + d * 30, 7 + wave(d) + d * 7.5 * 0.9); }
        for (let s = 8; s >= 0; s--) { const d = s / 8; g.lineTo(x + 1.5 + d * 30, 22 + wave(d) - d * 7.5 * 0.9); }
        g.closePath(); g.stroke();
      }
    });
    fr = []; for (let i = 0; i < FRAMES; i++) fr.push(new PIXI.Texture({ source: rec.texture.source, frame: new PIXI.Rectangle(i * FW, 0, FW, FH) }));
    S.flagTex.set(p.id, fr); return fr;
  }
  function syncFlags() {
    const s = typeof Sim !== 'undefined' && Sim ? Sim.state : null;
    const want = [];
    if (s && on() && typeof EngineWorld !== 'undefined') {
      for (const c of Sim.cells()) {
        if (Sim.isBuilding(c.r, c.c)) continue;
        const lvl = Sim.levelOf(c.r, c.c), id = Packs.of(c.r, c.c);
        if (!id || (c.m.id !== 'hub' && lvl < 2)) continue;
        want.push({ r: c.r, c: c.c, id, lvl });
      }
    }
    const key = want.map(w => w.r + ',' + w.c + ',' + w.id + ',' + w.lvl).join('|') + '#' + (s ? s.sector : '');
    if (key === S.flagKey) return;
    S.flagKey = key;
    for (const f of S.flags) { try { f.sp.destroy(); } catch (e) { /* gone */ } }
    S.flags = [];
    for (const w of want) {
      const p = Packs.byId(w.id); if (!p) continue;
      const sp = new PIXI.Sprite(flagFrames(p)[0]); sp.eventMode = 'none'; sp.anchor.set(6 / FW, 1);
      sp.zIndex = Math.round((w.r + w.c + 1) * 100) + 3;
      ST.layers.world.minis.addChild(sp);
      S.flags.push({ sp, r: w.r, c: w.c, p, ph: (w.r * 7 + w.c * 13) % FRAMES });
    }
  }
  function updateFlags() {
    if (!S.flags.length) return;
    const step = ST.reduced ? 0 : Math.floor(S.t * 6);
    for (const f of S.flags) {
      const b = EngineWorld.cellBounds(f.r, f.c);
      const k = Math.max(0.5, b.width / 150);
      f.sp.position.set(b.x + b.width * 0.5, b.y + b.height * 0.1);
      f.sp.scale.set(k);
      f.sp.texture = flagFrames(f.p)[(step + f.ph) % FRAMES];
    }
  }

  // ---------------------------------------------------------------- decorations (the pack's own pictures)
  // On free ground next to the town, by a fixed pattern of the cells, at most a dozen (eight on a phone). A cell that
  // gets built on loses its piece.
  function syncDecor() {
    const p = scene(), s = typeof Sim !== 'undefined' && Sim ? Sim.state : null, list = (p && p.art && p.art.decor) || [];
    const spots = [];
    if (s && list.length && typeof EngineWorld !== 'undefined') {
      const R = s.grid.length, C = s.grid[0].length, dry = typeof EngineSpace !== 'undefined' && EngineSpace.isDry ? EngineSpace.isDry : null;
      for (let r = 0; r < R && spots.length < 60; r++) for (let c = 0; c < C; c++) {
        if (s.grid[r][c] || (dry && !dry(r, s))) continue;
        let near = 0; for (const [a, b] of [[r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]]) if (s.grid[a] && s.grid[a][b]) near++;
        if (near !== 1 || ((r * 31 + c * 17) % 3) !== 0) continue;
        spots.push({ r, c });
      }
    }
    const max = PHONE ? 8 : 12, pick = spots.slice(0, max);
    const key = (p ? p.id : '') + '#' + pick.map(x => x.r + ',' + x.c).join('|');
    if (key === S.decorKey) return;
    S.decorKey = key;
    for (const d of S.decor) { try { d.sp.destroy(); } catch (e) { /* gone */ } }
    S.decor = [];
    pick.forEach((x, i) => {
      const d = list[(x.r * 5 + x.c * 3 + i) % list.length], url = PACK_ART_BASE + d.url;
      ST.assets.load(url);
      const sp = new PIXI.Sprite(); sp.eventMode = 'none'; sp.anchor.set(0.5, 0.92); sp.visible = false;
      sp.zIndex = Math.round((x.r + x.c + 1) * 100);
      ST.layers.world.minis.addChild(sp);
      S.decor.push({ sp, url, r: x.r, c: x.c, w: d.cells || 0.42, ready: false });
    });
  }
  function updateDecor() {
    for (const d of S.decor) {
      if (d.ready) continue;
      const tex = ST.assets.texture(d.url); if (!tex) continue;
      const p = EngineWorld.cellCentre(d.r, d.c);
      d.sp.texture = tex; d.sp.scale.set(d.w * 2 * ST.ISO.HW / tex.width); d.sp.position.set(p.x, p.y + ST.ISO.HH * 0.25); d.sp.visible = true; d.ready = true;
    }
  }

  // ---------------------------------------------------------------- frame
  function update(dt) {
    if (!on()) return;
    Packs.start();                                                   // once there is a profile: rewards owed, packs to tell the account of
    S.t += dt;
    const now = U.nowMs();
    // dyeing: one picture a frame, a second when the first was quick
    if (S.queue.length) { const t0 = now; bakeOne(); if (S.queue.length && U.nowMs() - t0 < 6) bakeOne(); }
    if (now > S.sweepAt) { S.sweepAt = now + 2000; sweep(now); }
    const p = scene(), key = (p ? p.id : '') + '|' + sectorId();
    if (key !== S.sceneKey) { S.sceneKey = key; applyScene(); }
    if (!STATION && (ST.frame & 15) === 0) { syncFlags(); syncDecor(); }   /*ps*/
    updateParticles(dt); updateFlags(); updateDecor(); updateWash();
  }
  function init() { /* everything is built when a pack first asks for it */ }

  return {
    init, update, texture, touch, groundTint, groundPiece,
    // for the tools: what has been dyed and what it cost
    debug() { return { cached: S.cache.size, waiting: S.queue.length, bakes: S.bakes, bakeMs: +S.bakeMs.toFixed(1), parts: S.parts.length, kind: S.partKind, flags: S.flags.length, decor: S.decor.length, scene: S.sceneKey }; },
  };
})();
