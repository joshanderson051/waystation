// ============================================================
// BUILD THE AGES — engine/motion.js: what moves on a building. Flags wave, beacons burn, windmills and water wheels turn,
// water glints, a dish follows its star. Each was cut out of the building's own photograph and moved in Blender
// (tools/blender/motion-parts.py, packed by tools/motion-pack.mjs); the data is ARTPACK.motion.parts, by picture id
// (`comms`, `comms@2`, `spec_windmills`):
//   { n frames, ms a frame, still: the photograph with the moving part lifted out takes its place, whole: the part is a
//     dyed surface, so a building in a theme pack keeps its plain picture, p: [[x, y, w, h, frame w, frame h, columns, top]] }
// follow(sprite, artUrl, packId) is called every frame for a building's sprite, after it was placed. Until both pictures are
// in, the building stands as it always did. Nothing is fetched on the lowest tier or with reduced motion, and what is already
// there then holds still. So does a building that is going up or has no power. Loaded after the title (main.js), so a first visit never waits for it.
// The same file runs in the seven worlds and in Port Solace. Classic script: exports the global `EngineMotion`.
// ============================================================
'use strict';

const EngineMotion = (() => {
  const ST = EngineStage, DATA = (typeof ARTPACK !== 'undefined' && ARTPACK.motion) || {}, PARTS = DATA.parts || {};
  const BASE = (typeof ARTPACK !== 'undefined' && ARTPACK.base || '') + 'motion/';
  const S = { on: false, hosts: new Map(), sheets: new Map(), frame: 0 };
  const calm = () => ST.reduced || ST.tier === 0;
  const idOf = url => { const m = /([^/]+)\.webp/.exec(decodeURIComponent(url || '')); return m && PARTS[m[1]] ? m[1] : ''; };
  const fileOf = (id, still) => BASE + (still ? 'still/' : '') + id.replace('@', '%40') + '.webp';

  // a sheet's frames, cut once: frames[part][i]
  function framesOf(id, def) {
    let f = S.sheets.get(id); if (f) return f;
    const t = ST.assets.texture(fileOf(id)); if (!t) return null;
    f = def.p.map(([, , , , w, h, c, top]) => Array.from({ length: def.n }, (_, i) => new PIXI.Texture({ source: t.source, frame: new PIXI.Rectangle((i % c) * w + 1, top + Math.floor(i / c) * h + 1, w - 2, h - 2) })));
    S.sheets.set(id, f); return f;
  }
  function drop(h) { for (const sp of h.sps) sp.destroy(); h.sps = []; h.live = false; }

  function follow(host, url, packId) {
    let h = S.hosts.get(host);
    if (h && h.url === url && !h.id) { h.seen = S.frame; return; }
    if (!h) { h = { url: null, id: '', sps: [], live: false, seen: 0, base: null, shown: null, asked: false, phase: 0 }; S.hosts.set(host, h); h.phase = S.hosts.size * 7; }
    h.seen = S.frame;
    if (h.url !== url) { drop(h); h.url = url; h.id = idOf(url); h.asked = false; h.pack = null; if (!h.id) return; }
    const def = PARTS[h.id], pack = packId || '';
    // going up, or without power: it is drawn see-through, so it stands still and whole
    if (!host.visible || host.alpha < 0.99 || (pack && def.whole)) { if (h.live) { drop(h); if (h.base && host.texture === h.shown) host.texture = h.base; } return; }
    if (!h.live) {
      if (calm()) return;
      if (!h.asked) { h.asked = true; ST.assets.load(fileOf(h.id)); if (def.still) ST.assets.load(fileOf(h.id, true)); }
    }
    // the building without its moving part (dyed like the building, where it wears a pack)
    const orig = ST.assets.texture(url); if (!orig) return;
    let bare = null;
    if (def.still) {
      const plain = ST.assets.texture(fileOf(h.id, true)); if (!plain) return;
      if (host.texture !== h.shown || h.pack !== pack) {
        bare = pack && typeof EngineDress !== 'undefined' ? EngineDress.texture(fileOf(h.id, true), plain, pack) : plain;
      } else { bare = h.shown; if (pack && typeof EngineDress !== 'undefined') EngineDress.touch(fileOf(h.id, true), pack); }
    }
    const fr = framesOf(h.id, def); if (!fr) return;
    if (def.still) {
      if (!bare) { for (const sp of h.sps) sp.visible = false; return; }
      if (host.texture !== bare) {
        if (host.texture !== h.shown) h.base = host.texture;
        if (typeof EngineWorld !== 'undefined' && EngineWorld.sameBox) EngineWorld.sameBox(bare, h.base);   // same place, same size
        host.texture = bare; h.shown = bare; h.pack = pack;
      }
    }
    if (!h.live) {
      h.sps = fr.map(() => { const sp = new PIXI.Sprite(); sp.eventMode = 'none'; host.parent.addChild(sp); return sp; });
      h.live = true;
    }
    const k = host.scale.x * host.texture.width / 512, x0 = host.position.x - host.anchor.x * 512 * k, y0 = host.position.y - host.anchor.y * 512 * k;
    const i = calm() ? 0 : (Math.floor(performance.now() / def.ms) + h.phase) % def.n;
    h.at = i;
    for (let n = 0; n < fr.length; n++) {
      const sp = h.sps[n], p = def.p[n], z = host.zIndex + 1; if (!sp) continue;
      if (sp.texture !== fr[n][i]) sp.texture = fr[n][i];
      sp.scale.set(k * p[2] / (p[4] - 2), k * p[3] / (p[5] - 2)); sp.position.set(x0 + p[0] * k, y0 + p[1] * k);
      sp.alpha = host.alpha; sp.tint = host.tint; sp.visible = true; if (sp.zIndex !== z) sp.zIndex = z;
    }
  }
  // a building that is gone, or that nobody drew this frame, takes its moving parts with it
  function sweep() {
    for (const [host, h] of S.hosts) if (host.destroyed || h.seen < S.frame) { drop(h); S.hosts.delete(host); }
    S.frame++;
  }
  function init() { if (S.on) return; S.on = true; ST.onFrame(sweep); }
  init();

  return { follow, has: id => !!PARTS[id],
    debug() { return { hosts: S.hosts.size, live: [...S.hosts.values()].filter(h => h.live).map(h => h.id), frames: [...S.hosts.values()].filter(h => h.live).map(h => h.at), sheets: S.sheets.size, sprites: [...S.hosts.values()].reduce((a, h) => a + h.sps.length, 0) }; } };
})();
