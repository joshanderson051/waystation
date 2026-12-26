// ============================================================
// BUILD THE AGES — packs.js: theme packs (collectible looks for a town)
// A pack dyes the roofs and the painted trim of every building picture, and brings its own ground and water tint,
// drifting particles and pennants. The data is PACKS (packs-data.js, written by tools/build-game.mjs from
// workers/shared/packs.js, the one list the Workers read too). A world says which of its colours are roof and which
// are trim in GAME_THEME.packs (games/<id>/game.json, "theme.packs"); without both PACKS and that entry the feature is
// off and nothing here runs, so an old build is exactly as it was.
// Port Solace (this copy): no GAME_THEME, so its own colours are STATION_RANGES below, marked /*ps*/; PACKS come from
// buildtheages tools/ps-packs.mjs. Otherwise the same file as the worlds' platform/play/js/packs.js: port edits both ways.
//
// Saved with the profile (meta.js _newProfile / _fixup): entitlements.packs (ids owned in this world's save; an
// account's packs arrive as keepsake gifts `pack_<id>`), settings.pack (the look on the whole town, '' for none) and
// cells[r,c].pack on a single building ('' or absent: the town's look; 'none': bare, whatever the town wears).
//
// Packs.paint(image, packId, ranges) is the recolour itself: plain canvas work, no PIXI, so tools/pack-proof.cjs
// runs the very same code. Classic script: exports the global `Packs`.
// ============================================================
'use strict';

const Packs = (() => {
  const list = () => (typeof PACKS !== 'undefined' && Array.isArray(PACKS) ? PACKS : []);
  /*ps*/ // A station's "roof" is its painted hull plate (light grey, little colour of its own) and its "trim" the gold foil
  // and amber paint on collars, struts and edges. Window light (bright and warm) and the dark machinery stay as they are.
  // Tuned by eye on proof sheets of the module pictures (every pack, levels 1 to 3); sTop and vTop keep the lit windows.
  const STATION_RANGES = {
    roof: [{ grey: [0.1, 0.2], v: [0.38, 0.58], vTop: [0.96, 1.0], ref: '#B4B8BE', keep: 0.2 }],
    trim: [{ h: [22, 48], f: 6, s: [0.35, 0.55], sTop: [0.74, 0.88], v: [0.25, 0.4], vTop: [0.78, 0.9], ref: '#B8862E' }],
  };
  const ranges = () => (typeof GAME_THEME !== 'undefined' && GAME_THEME && GAME_THEME.packs) || STATION_RANGES;
  const on = () => list().length > 0 && !!ranges();
  const byId = id => list().find(p => p.id === id) || null;
  const itemOf = id => 'pack_' + id;
  const idOfItem = item => (typeof item === 'string' && item.indexOf('pack_') === 0 ? item.slice(5) : null);

  // ---------------------------------------------------------------- colour
  const hexRgb = hex => { const n = parseInt(String(hex).replace('#', ''), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  // hue 0..360, saturation and value 0..1
  function hsv(r, g, b) {
    const mx = r > g ? (r > b ? r : b) : (g > b ? g : b), mn = r < g ? (r < b ? r : b) : (g < b ? g : b), c = mx - mn;
    let h = 0;
    if (c > 0) {
      if (mx === r) h = ((g - b) / c) % 6; else if (mx === g) h = (b - r) / c + 2; else h = (r - g) / c + 4;
      h *= 60; if (h < 0) h += 360;
    }
    return [h, mx ? c / mx : 0, mx / 255];
  }
  const smooth = (a, b, x) => { if (b <= a) return x >= a ? 1 : 0; const t = (x - a) / (b - a); return t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t); };
  // how far a hue is inside [lo, hi] (degrees, may wrap past 360), fading out over `f` degrees outside it
  function hueWeight(h, lo, hi, f) {
    let d;
    if (lo <= hi) d = h < lo ? lo - h : h > hi ? h - hi : 0;
    else d = (h >= lo || h <= hi) ? 0 : Math.min(lo - h, h - hi);
    if (d > 180) d = 360 - d;
    return d <= 0 ? 1 : d >= f ? 0 : 1 - d / f;
  }
  // A world's ranges, made ready: per role a list of { h: [lo, hi], f, s: [from, full], v: [from, full], vTop: [full, to], ref,
  // core: [lo, hi], dense: [from, full], rad } (see paintData), rich (how fast a paler pixel loses the dye: 0.55 keeps it,
  // 2 and more leaves pale plaster nearly white) and lift
  const READY = new WeakMap();
  function ready(world) {
    let r = READY.get(world); if (r) return r;
    r = [];
    for (const role of ['roof', 'trim']) for (const g of (world[role] || [])) {
      const ref = hsv(...hexRgb(g.ref || '#B5573A'));
      const hh = g.h || [0, 360];
      r.push({ role, grey: g.grey || null, lo: hh[0], hi: hh[1], f: g.f == null ? 8 : g.f, s0: g.s ? g.s[0] : 0.25, s1: g.s ? g.s[1] : 0.4,
        v0: g.v ? g.v[0] : 0.08, v1: g.v ? g.v[1] : 0.2, t0: g.vTop ? g.vTop[0] : 2, t1: g.vTop ? g.vTop[1] : 3, sTop: g.sTop || null, sRef: Math.max(0.05, ref[1]), vRef: Math.max(0.05, ref[2]), keep: g.keep || 0,
        rich: g.rich || 0.55, lift: g.lift || 0, tex: g.tex || null, walls: g.walls || 0, thin: g.thin || null,
        core: g.core || null, d0: g.dense ? g.dense[0] : 0.18, d1: g.dense ? g.dense[1] : 0.4, rad: g.rad || 3 });
    }
    READY.set(world, r);
    return r;
  }
  // A range is a hue range with enough colour in it, or (grey: [full, to]) anything with too little colour to have a
  // hue: slate, weathered shingle, grey tile. A grey range needs v and tex to mean a roof and not every stone.
  function weightOf(g, h, s, v) {
    let w;
    if (g.grey) { w = 1 - smooth(g.grey[0], g.grey[1], s); if (w && g.lo !== 0 && s > 0.06) w *= hueWeight(h, g.lo, g.hi, g.f); }
    else { w = hueWeight(h, g.lo, g.hi, g.f); if (w) w *= smooth(g.s0, g.s1, s); }
    if (!w) return 0;
    w *= smooth(g.v0, g.v1, v); if (!w) return 0;
    if (g.t0 < 2) w *= 1 - smooth(g.t0, g.t1, v);
    if (g.sTop) w *= 1 - smooth(g.sTop[0], g.sTop[1], s);
    return w;
  }
  const TARGET = new Map();
  function target(pack, role) {
    const key = pack.id + '|' + role; let t = TARGET.get(key); if (t) return t;
    const hex = pack[role]; if (!hex) { TARGET.set(key, t = { none: true }); return t; }
    const [h, s, v] = hsv(...hexRgb(hex));
    const sh = pack.shade && pack.shade[role] ? hsv(...hexRgb(pack.shade[role])) : null;
    t = { h, s, v, gloss: (pack.gloss && pack.gloss[role]) || 0, sh, spec: (pack.spec && pack.spec[role]) || 0 };
    TARGET.set(key, t); return t;
  }
  // hsv to rgb written into out[o..o+2]
  function put(out, o, h, s, v) {
    const c = v * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = v - c, k = Math.floor(h / 60) % 6;
    let r, g, b;
    if (k === 0) { r = c; g = x; b = 0; } else if (k === 1) { r = x; g = c; b = 0; } else if (k === 2) { r = 0; g = c; b = x; }
    else if (k === 3) { r = 0; g = x; b = c; } else if (k === 4) { r = x; g = 0; b = c; } else { r = c; g = 0; b = x; }
    out[o] = (r + m) * 255; out[o + 1] = (g + m) * 255; out[o + 2] = (b + m) * 255;
  }
  // The recolour. Each pixel that falls in one of the world's source ranges is re-dyed to the pack's colour for that
  // role: the pack gives the hue; the pixel keeps its own light and shade (its value relative to the range's reference
  // colour) and its own richness (its saturation relative to the reference), so tiles, grain and shadows stay and the
  // result reads as a dyed or painted material. Everything outside the ranges (stone, wood, skin, plants) is untouched.
  //
  // A range may name a core (the hues that are the material beyond doubt, say a roof tile's red) inside its wider
  // hue range (which also takes the tile's weathered, browner patches, and so overlaps timber and brick). A pixel of the
  // wider range is dyed only where the core is dense around it (within about a twentieth of the picture): the patches
  // on a roof are, a beam or a kiln is not.
  // Where a world's roofs and walls are one clay (Rome, the Old West's timber), colour cannot tell them apart but their
  // surface can: tiles, shingles and thatch are busy, a wall is plain. texture() is that busyness around each pixel (how
  // much the light changes from one pixel to the next, averaged over a small window), and a range with tex: [from, full, window]
  // dyes only where it is high (one window, the first such range's, serves a world).
  function texture(d, w, h, win) {
    const n = w * h, v = new Float32Array(n), g = new Float32Array(n), a = new Float32Array(n), rad = Math.max(2, Math.round(win * w / 512));
    for (let p = 0, i = 0; p < n; p++, i += 4) { const r = d[i], gg = d[i + 1], b = d[i + 2]; v[p] = d[i + 3] < 8 ? -1 : (r > gg ? (r > b ? r : b) : (gg > b ? gg : b)) / 255; }
    for (let y = 0, p = 0; y < h; y++) for (let x = 0; x < w; x++, p++) {
      const q = v[p]; if (q < 0) continue; a[p] = 1;
      let e = 0;
      if (x < w - 1 && v[p + 1] >= 0) e += Math.abs(v[p + 1] - q);
      if (y < h - 1 && v[p + w] >= 0) e += Math.abs(v[p + w] - q);
      g[p] = e;
    }
    const G2 = boxSum(g, w, h, rad), A2 = boxSum(a, w, h, rad);
    for (let p = 0; p < n; p++) G2[p] = A2[p] > 0 ? G2[p] / A2[p] : 0;
    return G2;
  }
  // a box sum each way: every pixel becomes the sum of the square of side 2 * rad + 1 around it
  function boxSum(src, w, h, rad) {
    const n = w * h;
    {
      const t = new Float32Array(n), out = new Float32Array(n);
      for (let y = 0; y < h; y++) { let s = 0; const o = y * w; for (let x = 0; x < Math.min(w, rad); x++) s += src[o + x]; for (let x = 0; x < w; x++) { if (x + rad < w) s += src[o + x + rad]; if (x - rad - 1 >= 0) s -= src[o + x - rad - 1]; t[o + x] = s; } }
      for (let x = 0; x < w; x++) { let s = 0; for (let y = 0; y < Math.min(h, rad); y++) s += t[y * w + x]; for (let y = 0; y < h; y++) { if (y + rad < h) s += t[(y + rad) * w + x]; if (y - rad - 1 >= 0) s -= t[(y - rad - 1) * w + x]; out[y * w + x] = s; } }
      return out;
    }
  }
  // Roofs sit above walls. Every picture is one building seen from the same raised corner, so its two walls are the
  // band that stands on the picture's lower outline, as tall as the building's outer corners: the leftmost and the
  // rightmost columns of the picture are those corners, seen edge on. wallBand() is, for each column, the row above which
  // a pixel is no longer wall (the outline's foot less the corner's height, a little taller toward the near corner by
  // the factor a world gives). A range with walls: k dyes nothing below it.
  function wallBand(d, w, h, k) {
    const top = new Int32Array(w).fill(-1), bot = new Int32Array(w).fill(-1);
    let x0 = -1, x1 = -1;
    for (let x = 0; x < w; x++) {
      let n = 0;
      for (let y = 0; y < h; y++) if (d[(y * w + x) * 4 + 3] >= 128) { if (top[x] < 0) top[x] = y; bot[x] = y; n++; }
      if (n >= 4) { if (x0 < 0) x0 = x; x1 = x; } else { top[x] = bot[x] = -1; }
    }
    if (x0 < 0 || x1 - x0 < w * 0.2) return null;
    // the corner's height: the column's own height a little way in, less what the outline gains over that distance
    const corner = (from, dir) => {
      const hs = [];
      for (let t = Math.round(w * 0.012); t <= Math.round(w * 0.05); t++) { const x = from + dir * t; if (x >= 0 && x < w && top[x] >= 0) hs.push(bot[x] - top[x] - t); }
      hs.sort((a, b) => a - b); return hs.length ? Math.max(4, hs[hs.length >> 1]) : 0;
    };
    const hl = corner(x0, 1), hr = corner(x1, -1), line = new Float32Array(w).fill(-1);
    for (let x = x0; x <= x1; x++) if (bot[x] >= 0) { const u = (x - x0) / (x1 - x0); line[x] = bot[x] - (hl + (hr - hl) * u) * k; }
    return line;
  }
  // A pack may give a role a shade colour: the material's own colour in shadow (gold goes to bronze, snow to blue),
  // where a plain darkening would look muddy. And a world may fence off parts of single pictures (theme.packs.except:
  // { "<picture id>": [[x0, y0, x1, y1], ...] } in fractions of the picture): a kiln of the roof's own clay, say.
  const TMP = [0, 0, 0], TMP2 = [0, 0, 0], GRID = 6;
  function paintData(d, w, h, pack, world, key, H) {
    const fences = ((world.except && key && world.except[key]) || []).map(b => [b[0] * w, b[1] * h, b[2] * w, b[3] * h]);
    const R = ready(world), n = w * h, wt = new Float32Array(n), which = new Uint8Array(n), anyGrey = R.some(g => g.grey);
    const gw = Math.ceil(w / GRID), gh = Math.ceil(h / GRID), dens = R.map(g => (g.core ? new Float32Array(gw * gh) : null)), cnt = new Float32Array(gw * gh);
    for (let y = 0, i = 0, p = 0; y < h; y++) {
      const gy = (y / GRID | 0) * gw;
      for (let x = 0; x < w; x++, i += 4, p++) {
        if (d[i + 3] < 8) continue;
        const gi = gy + (x / GRID | 0); cnt[gi]++;
        const r = d[i], g = d[i + 1], b = d[i + 2];
        const mx = r > g ? (r > b ? r : b) : (g > b ? g : b), mn = r < g ? (r < b ? r : b) : (g < b ? g : b);
        if (mx - mn < 14 && !anyGrey) continue;                      // grey: nothing to dye (unless the world's roofs are grey)
        const q = hsv(r, g, b);
        let best = 0, K = 0;
        for (let k = 0; k < R.length; k++) { const x2 = weightOf(R[k], q[0], q[1], q[2]); if (x2 > best) { best = x2; K = k; } }
        if (!best) continue;
        wt[p] = best; which[p] = K + 1;
        const G = R[K];
        if (G.core && best > 0.5 && hueWeight(q[0], G.core[0], G.core[1], 2) > 0.5) dens[K][gi]++;
      }
    }
    // Busy or plain is then settled by the neighbourhood, not pixel by pixel: of the pixels of this colour within about
    // a fortieth of the picture, what share is busy. A smooth patch on a roof goes with the roof, a busy speck on a wall
    // with the wall.
    // Trim is thin: a band, a shutter, a column, a cloth. A range with thin: [from, to, window] dyes a pixel fully where
    // its colour fills less than `from` of the solid picture around it and not at all above `to`: a whole wall painted
    // that colour is a wall, and stays.
    const tn = R.find(g => g.thin); let THIN = null;
    if (tn) {
      const mine = new Float32Array(n), solid = new Float32Array(n), rad = Math.max(4, Math.round((tn.thin[2] || 18) * w / 512));
      for (let p = 0; p < n; p++) { if (d[p * 4 + 3] >= 8) solid[p] = 1; const K = which[p]; if (K && R[K - 1].thin) mine[p] = wt[p]; }
      const A = boxSum(mine, w, h, rad), B = boxSum(solid, w, h, rad);
      for (let p = 0; p < n; p++) A[p] = B[p] > 0 ? A[p] / B[p] : 0;
      THIN = A;
    }
    const wr = R.find(g => g.walls), WALL = wr ? wallBand(d, w, h, (H && H.walls) || wr.walls) : null, wallFeather = Math.max(2, w / 90);
    const tx = R.find(g => g.tex); let E = null;
    if (tx) {
      const e = texture(d, w, h, tx.tex[2] || 4), busy = new Float32Array(n), mine = new Float32Array(n), rad = Math.max(3, Math.round((tx.tex[3] || 12) * w / 512));
      for (let p = 0; p < n; p++) { const K = which[p]; if (K && R[K - 1].tex) { mine[p] = wt[p]; busy[p] = wt[p] * smooth(tx.tex[0], tx.tex[1], e[p]); } }
      const B = boxSum(busy, w, h, rad), M = boxSum(mine, w, h, rad);
      for (let p = 0; p < n; p++) B[p] = M[p] > 0 ? B[p] / M[p] : 0;
      E = B;
    }
    // the core's density around each grid square: a box blur, three squares each way
    for (let k = 0; k < R.length; k++) {
      const D = dens[k]; if (!D) continue;
      const rad = R[k].rad, sum = new Float32Array(gw * gh), all = new Float32Array(gw * gh);
      for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
        let a = 0, c = 0;
        for (let xx = Math.max(0, x - rad); xx <= Math.min(gw - 1, x + rad); xx++) { a += D[y * gw + xx]; c += cnt[y * gw + xx]; }
        sum[y * gw + x] = a; all[y * gw + x] = c;
      }
      for (let x = 0; x < gw; x++) for (let y = 0; y < gh; y++) {
        let a = 0, c = 0;
        for (let yy = Math.max(0, y - rad); yy <= Math.min(gh - 1, y + rad); yy++) { a += sum[yy * gw + x]; c += all[yy * gw + x]; }
        D[y * gw + x] = c > 0 ? -a / c : 0;                          // kept negative until the pass is done (sum is still read)
      }
      for (let j = 0; j < D.length; j++) D[j] = -D[j];
    }
    for (let y = 0, i = 0, p = 0; y < h; y++) {
      const gy = (y / GRID | 0) * gw;
      for (let x = 0; x < w; x++, i += 4, p++) {
        // a hint's painted places first: whatever is there takes the colour, by its own light alone
        if (H && H.paint) {
          const role = H.paint.trim && H.paint.trim[p] > 24 ? 'trim' : H.paint.roof && H.paint.roof[p] > 24 ? 'roof' : null;
          if (role && d[i + 3] >= 8) {
            const T = target(pack, role);
            if (!T.none) {
              const r = d[i], g = d[i + 1], b = d[i + 2], v = (r > g ? (r > b ? r : b) : (g > b ? g : b)) / 255, m = H.paint[role][p] / 255;
              let f = v / 0.8; if (T.gloss) f = Math.pow(f, 1 + T.gloss);
              let nv = T.v * f; if (nv > 0.86) nv = 0.86 + 0.14 * (1 - Math.exp(-(nv - 0.86) / 0.14));
              put(TMP, 0, T.h, T.s * (f > 1.1 ? 1 - Math.min(0.3, (f - 1.1) * 0.5) : 1), nv);
              d[i] = r + (TMP[0] - r) * m; d[i + 1] = g + (TMP[1] - g) * m; d[i + 2] = b + (TMP[2] - b) * m;
              continue;
            }
          }
        }
        let wgt = wt[p]; if (!wgt) continue;
        if (H && H.roof && R[which[p] - 1].role === 'roof') { wgt *= H.roof[p] / 255; if (!wgt) continue; }
        if (fences.length) { let out = false; for (const b of fences) if (x >= b[0] && x < b[2] && y >= b[1] && y < b[3]) { out = true; break; } if (out) continue; }
        const K = which[p] - 1, G = R[K];
        if (dens[K]) { wgt *= smooth(G.d0, G.d1, dens[K][gy + (x / GRID | 0)]); if (!wgt) continue; }
        if (G.tex) { wgt *= smooth(0.42, 0.6, E[p]); if (!wgt) continue; }
        if (G.thin) { wgt *= 1 - smooth(G.thin[0], G.thin[1], THIN[p]); if (!wgt) continue; }
        if (G.walls && WALL && WALL[x] >= 0) { wgt *= 1 - smooth(WALL[x] - wallFeather, WALL[x] + wallFeather, y); if (!wgt) continue; }
        const T = target(pack, G.role); if (T.none) continue;
        const r = d[i], g = d[i + 1], b = d[i + 2], q = hsv(r, g, b), s = q[1], v = q[2];
        // shade: how light this pixel is next to the material's usual tone; richness likewise
        let f = v / G.vRef; if (T.gloss) f = Math.pow(f, 1 + T.gloss);
        let nv = T.v * f; if (nv > 0.82) nv = 0.82 + (1 - 0.82) * (1 - Math.exp(-(nv - 0.82) / (1 - 0.82)));
        const rel = G.grey ? 1 : s / G.sRef;                         // a grey material has no richness of its own to keep
        let ns = T.s * Math.pow(rel, G.rich); if (ns > 1) ns = 1;
        // lift: the paler a pixel is next to the material's own colour, the lighter it comes out (limewashed walls under a glazed roof)
        if (G.lift && rel < 1) nv += (1 - nv) * G.lift * (1 - rel);
        // a strong highlight loses a little colour, as glaze and metal do
        if (f > 1.15) ns *= 1 - Math.min(0.35, (f - 1.15) * 0.5);
        // spec: polished metal, glass and glazed stone throw the light back nearly white where the picture is brightest
        if (T.spec && f > 1) { const k = T.spec * smooth(1.0, 1.45, f); ns *= 1 - k * 0.85; nv += (1 - nv) * k; }
        put(TMP, 0, T.h, ns, nv);
        if (T.sh && f < 1) {
          const k = 1 - smooth(0.4, 1, f); let s2 = T.sh[1] * Math.pow(rel, G.rich); if (s2 > 1) s2 = 1;
          put(TMP2, 0, T.sh[0], s2, nv);                             // the shade gives hue and richness; the light stays the pixel's
          TMP[0] += (TMP2[0] - TMP[0]) * k; TMP[1] += (TMP2[1] - TMP[1]) * k; TMP[2] += (TMP2[2] - TMP[2]) * k;
        }
        wgt *= 1 - G.keep;
        d[i] = r + (TMP[0] - r) * wgt; d[i + 1] = g + (TMP[1] - g) * wgt; d[i + 2] = b + (TMP[2] - b) * wgt;
      }
    }
  }
  function canvasOf(image) {
    const w = image.naturalWidth || image.videoWidth || image.width, h = image.naturalHeight || image.videoHeight || image.height;
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const g = cv.getContext('2d', { willReadFrequently: true });
    g.drawImage(image, 0, 0, w, h);
    return { cv, g, w, h };
  }
  // image: anything drawImage takes. Returns a new canvas, or null when there is nothing to do or the picture cannot be read.
  // scale (0..1): a smaller picture, for a phone's memory (made after the dyeing, which reads the whole picture).
  // Hints (games/<id>/pack-hints.json, written by eye with tools/pack-mask-sheet.cjs; the build puts them in
  // GAME_THEME.packs.hints): for one picture, where its roof is when colour and texture cannot say. Polygons are lists
  // of x, y in hundredths of the picture.
  //   roof: [poly, ...]   the roof is dyed only inside these
  //   no: [poly, ...]     and never inside these (a wall of the roof's own brick)
  //   none: true          no roof is dyed at all: only the trim changes
  //   cut: [yLeft, yRight]   nothing is roof below the line from the left edge at yLeft to the right edge at yRight
  //   walls: k            this picture's wall band is k times its corners' height (a second storey set back: 1.6)
  //   paint: { trim: [poly, ...], roof: [poly, ...] }   whatever stands inside is painted in that colour, keeping its
  //                       light and shade: a plastered cornice, a door frame, a band on a wall
  function polyMask(polys, w, h, base) {
    const k = 4, mw = Math.ceil(w / k), mh = Math.ceil(h / k), c = document.createElement('canvas'); c.width = mw; c.height = mh;
    const x = c.getContext('2d', { willReadFrequently: true });
    x.fillStyle = base ? '#fff' : '#000'; x.fillRect(0, 0, mw, mh);
    const fill = (list, col) => { x.fillStyle = col; for (const p of list || []) { x.beginPath(); for (let i = 0; i < p.length; i += 2) { const px = p[i] / 100 * mw, py = p[i + 1] / 100 * mh; if (i) x.lineTo(px, py); else x.moveTo(px, py); } x.closePath(); x.fill(); } };
    return { x, fill, done() {
      // back up to the picture's size with smoothing: the quarter-size mask is its own feather
      const o = document.createElement('canvas'); o.width = w; o.height = h; const ox = o.getContext('2d', { willReadFrequently: true });
      ox.imageSmoothingEnabled = true; ox.imageSmoothingQuality = 'high'; ox.drawImage(c, 0, 0, w, h);
      const d = ox.getImageData(0, 0, w, h).data, m = new Uint8Array(w * h); for (let p = 0, i = 0; p < m.length; p++, i += 4) m[p] = d[i];
      return m;
    } };
  }
  // a picture's own hint, else its building's ("bank" serves bank, bank@2 and bank@3)
  const hintOf = (world, key) => (world.hints && key ? world.hints[key] || world.hints[String(key).replace(/@\d+$/, '')] || null : null);
  function hintMasks(hint, w, h) {
    if (!hint) return null;
    const out = { roof: null, paint: null, walls: hint.walls > 0 ? hint.walls : 0 };
    if (hint.none) out.roof = new Uint8Array(w * h);
    else if ((hint.roof && hint.roof.length) || (hint.no && hint.no.length) || hint.cut) {
      const m = polyMask(null, w, h, !(hint.roof && hint.roof.length)); m.fill(hint.roof, '#fff'); m.fill(hint.no, '#000');
      if (hint.cut) m.fill([[0, hint.cut[0], 100, hint.cut[1], 100, 100, 0, 100]], '#000');
      out.roof = m.done();
    }
    if (hint.paint) {
      out.paint = {};
      for (const role of ['roof', 'trim']) if (hint.paint[role] && hint.paint[role].length) { const m = polyMask(null, w, h, false); m.fill(hint.paint[role], '#fff'); m.fill(hint.paintNo, '#000'); out.paint[role] = m.done(); }
    }
    return out;
  }
  function paint(image, packId, world, key, scale) {
    const pack = typeof packId === 'string' ? byId(packId) : packId; world = world || ranges();
    if (!pack || !world || !image) return null;
    try {
      const { cv, g, w, h } = canvasOf(image), img = g.getImageData(0, 0, w, h);
      paintData(img.data, w, h, pack, world, key, hintMasks(hintOf(world, key), w, h));
      g.putImageData(img, 0, 0);
      if (!(scale > 0 && scale < 1)) return cv;
      const small = document.createElement('canvas'); small.width = Math.max(1, Math.round(w * scale)); small.height = Math.max(1, Math.round(h * scale));
      const sg = small.getContext('2d'); sg.imageSmoothingQuality = 'high'; sg.drawImage(cv, 0, 0, small.width, small.height);
      return small;
    } catch (e) { return null; }
  }
  // how much of a picture's opaque part each role takes (0..1), for tuning a world's ranges
  function measure(image, world) {
    world = world || ranges(); if (!world || !image) return null;
    const { g, w, h } = canvasOf(image), d = g.getImageData(0, 0, w, h).data, R = ready(world), out = { roof: 0, trim: 0 };
    let n = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 8) continue; n++;
      const q = hsv(d[i], d[i + 1], d[i + 2]); let best = 0, role = null;
      for (const G of R) { const x = weightOf(G, q[0], q[1], q[2]); if (x > best) { best = x; role = G.role; } }
      if (role) out[role] += best;
    }
    return { roof: +(out.roof / Math.max(1, n)).toFixed(3), trim: +(out.trim / Math.max(1, n)).toFixed(3) };
  }

  // ---------------------------------------------------------------- what the player owns and wears
  const meta = () => (typeof Meta !== 'undefined' && Meta && Meta.profile ? Meta : null);
  const emit = (evt, d) => { try { if (typeof Sim !== 'undefined' && Sim && typeof Sim.emit === 'function') Sim.emit(evt, d); } catch (e) { /* a listener's fault is not ours */ } };
  const owned = id => { const m = meta(); return !!(m && byId(id) && m.hasEntitlement(itemOf(id))); };
  // worn by right: owned, or on a medal shop trial that has not ended (liveops.js trialPack; PASS-1218.md). A trial is never owned.
  const trial = () => { try { return typeof LiveOps !== 'undefined' && LiveOps && typeof LiveOps.trialPack === 'function' ? LiveOps.trialPack() : ''; } catch (e) { return ''; } };
  const wearable = id => owned(id) || (!!id && trial() === id);
  const itemName = item => { const p = byId(idOfItem(item)); return p ? p.name + ' pack' : null; };
  // the look on the whole town: '' for none. A pack this save does not own (an imported save, say) counts as none.
  function town() { const m = meta(), id = m && m.profile.settings ? m.profile.settings.pack : ''; return id && wearable(id) ? id : ''; }
  // A look being tried before it is applied or bought: { id, cell: 'r,c' | null }. Nothing of it is saved.
  let trying = null;
  function preview(id, cell) {
    const next = id != null && (id === '' || byId(id)) ? { id, cell: cell || null } : null;
    if ((trying && next && trying.id === next.id && trying.cell === next.cell) || (!trying && !next)) return;
    trying = next; emit('pack', { preview: true });
  }
  // the pack a building shows: a look being tried, else its own, else the town's
  function of(r, c) {
    const key = r + ',' + c;
    if (trying && (!trying.cell || trying.cell === key)) return trying.id;
    const cell = (typeof Sim !== 'undefined' && Sim && Sim.cellMeta) ? Sim.cellMeta(r, c) : null, own = cell && cell.pack;
    if (own === 'none') return '';
    if (own && wearable(own)) return own;
    return town();
  }
  // the look of the ground, the water, the air and the pennants: a town-wide try, else the town's
  function scene() { return byId(trying && !trying.cell ? trying.id : town()); }
  function saved(what) { const m = meta(); if (m) { if (typeof m._dirty === 'function') m._dirty(); m.save(); } emit('pack', what); }
  // "Apply to all": the whole town wears it, and buildings dressed one by one go back to the town's look. '' takes it off.
  function applyTown(id) {
    const m = meta(); if (!m) return { ok: false, why: 'No station yet' };
    if (id && !byId(id)) return { ok: false, why: 'Unknown pack' };
    if (id && !wearable(id)) return { ok: false, why: 'You do not own this pack yet' };
    m.profile.settings.pack = id || '';
    for (const sid in m.profile.sectors) { const cells = m.profile.sectors[sid].cells || {}; for (const k in cells) if (cells[k] && cells[k].pack) delete cells[k].pack; }
    trying = null;
    saved({ town: id || '' });
    return { ok: true, id: id || '' };
  }
  // "Apply to this building": '' gives it back to the town's look, 'none' leaves it bare whatever the town wears.
  function applyCell(r, c, id) {
    const m = meta(), cell = m && typeof Sim !== 'undefined' && Sim.cellMeta ? Sim.cellMeta(r, c) : null;
    if (!cell) return { ok: false, why: 'Nothing is built there' };
    if (id && id !== 'none' && !byId(id)) return { ok: false, why: 'Unknown pack' };
    if (id && id !== 'none' && !wearable(id)) return { ok: false, why: 'You do not own this pack yet' };
    if (id) cell.pack = id; else delete cell.pack;
    trying = null;
    saved({ r, c, id: id || '' });
    return { ok: true, id: id || '' };
  }
  const cellPack = (r, c) => { const cell = (typeof Sim !== 'undefined' && Sim && Sim.cellMeta) ? Sim.cellMeta(r, c) : null; return (cell && cell.pack) || ''; };

  // ---------------------------------------------------------------- coming by a pack
  const account = () => (typeof Account !== 'undefined' && Account && Account.state && Account.state.signedIn && typeof Account.pack === 'function' ? Account : null);
  const gameId = () => (typeof GAME_INFO !== 'undefined' && GAME_INFO && GAME_INFO.id) || 'portsolace';   /*ps*/ // as store.js gameId
  // In this save: the keepsake's own entitlement (meta.js grantEntitlement), exactly what a keepsake gift from the
  // Treasury leaves, so a pack owned by the account and one won here are the same thing to every reader.
  function give(id, mode, extra) {
    const m = meta(); if (!m || !byId(id)) return false;
    if (owned(id)) return false;
    m.grantEntitlement(itemOf(id), Object.assign({ grantId: 'pack:' + id + ':' + Date.now().toString(36), mode, at: Date.now(), sku: itemOf(id), kind: 'pack', keepsake: true, granted: { item: itemOf(id) } }, extra || {}));
    return true;
  }
  // Told to the account, so the pack reaches every world (workers/account POST /treasury/pack). A signed-out player's
  // pack waits in entitlements.packSync and goes up at the next signed-in start; the account refuses what a game may not
  // give (a pack that is neither sold for gold nor a reward of play), and that one then stays in this world's save.
  let syncing = false;
  async function sync() {
    const m = meta(), acc = account(); if (!m || !acc || syncing) return;
    const E = m.profile.entitlements, q = Array.isArray(E.packSync) ? E.packSync : (E.packSync = []);
    if (!q.length) return;
    syncing = true;
    try {
      for (const job of q.slice()) {
        let r = null;
        try { r = await acc.pack({ game: gameId(), playerId: m.profile.playerId, pack: job.id, pay: job.pay }); } catch (e) { r = null; }
        const settled = r && (r.ok || ['unknown-pack', 'not-for-sale', 'not-a-reward', 'not-an-event', 'not-running', 'bad-pay', 'not-your-pass'].includes(r.code));
        if (!settled) break;                                         // the account did not answer: next time
        const i = E.packSync.findIndex(x => x.id === job.id); if (i >= 0) E.packSync.splice(i, 1);
        m.save();
      }
    } finally { syncing = false; }
  }
  function queueSync(id, pay) {
    const m = meta(); if (!m) return;
    const E = m.profile.entitlements; if (!Array.isArray(E.packSync)) E.packSync = [];
    if (!E.packSync.some(x => x.id === id)) E.packSync.push({ id, pay });
    m.save(); sync();
  }
  // Packs.grant(id, reason): a reward. Other systems call it (ranks and the daily streak here; the battle leagues and
  // the seasonal events when they exist). True when the pack is new to this save. Says so on screen unless quiet.
  function grant(id, reason, quiet) {
    const p = byId(id); if (!p || !meta()) return false;
    if (!give(id, 'reward', { reason: String(reason || 'reward').slice(0, 60) })) return false;
    queueSync(id, 'reward');
    emit('pack', { granted: id, reason: reason || '' });
    if (!quiet) emit('pack-won', { id, name: p.name, rarity: p.rarity, reason: reason || '' });
    return true;
  }
  // The season pass's pack (liveops.js, the premium lane's last step): the account gives it only for a season whose pass it
  // holds (POST /treasury/pack, pay 'pass'). True when the pack is new to this save.
  function grantPass(id, quiet) {
    const p = byId(id); if (!p || !meta()) return false;
    if (!give(id, 'pass', { reason: 'season pass' })) return false;
    queueSync(id, 'pass');
    emit('pack', { granted: id, reason: 'season pass' });
    if (!quiet) emit('pack-won', { id, name: p.name, rarity: p.rarity, reason: 'season pass' });
    return true;
  }
  // The Bridge Admin's "Unlock all packs": every pack into this save only, marked mode 'admin' in the history, never told
  // to the account (a test unlock must not reach the Treasury or the other worlds). Returns how many were new.
  function adminUnlockAll() {
    if (!meta()) return 0;
    let n = 0;
    for (const p of list()) if (give(p.id, 'admin', { reason: 'admin' })) n++;
    if (n) emit('pack', { granted: '*', reason: 'admin' });
    return n;
  }
  // A dear pack is asked about once: the first tap on its buy button only asks, a second tap on the same pack within a few
  // seconds buys. Quick taps are one tap: the one that buys comes after a pause (gap), counted from the tap before it and from
  // when the question was drawn (shown). ask(id) is true when the pack may be bought now; it spends nothing itself.
  const ASK = { from: 220, ms: 5000, gap: 350 };
  let asked = null;                                          // { id, at, last }: the pack asked about, when, and its last tap or drawing
  const dear = id => { const p = byId(id); return !!p && p.source === 'store' && p.gold >= ASK.from; };
  const asking = id => { if (asked && !(Date.now() - asked.at >= 0 && Date.now() - asked.at < ASK.ms)) asked = null; return !!asked && asked.id === id; };
  function ask(id) {
    if (!dear(id)) { asked = null; return true; }
    if (!asking(id)) { asked = { id, at: Date.now(), last: Date.now() }; return false; }
    const quiet = Date.now() - asked.last; asked.last = Date.now();
    if (quiet < ASK.gap) return false;
    asked = null; return true;
  }
  const shown = () => { if (asked) asked.last = Date.now(); };
  const unask = () => { asked = null; };
  // Bought with gold. from: 'world' (this world's own gold, the default) or 'treasury' (the account's, signed in).
  async function buy(id, from) {
    const p = byId(id), m = meta();
    if (!p || !m) return { ok: false, why: 'Unknown pack' };
    if (owned(id)) return { ok: true, owned: true };
    if (p.source !== 'store' || !(p.gold > 0)) return { ok: false, why: 'This pack is not sold' };
    if (from === 'treasury') {
      const acc = account(); if (!acc) return { ok: false, why: 'Sign in to pay from your Treasury' };
      let r = null;
      try { r = await acc.pack({ game: gameId(), playerId: m.profile.playerId, pack: id, pay: 'treasury' }); } catch (e) { r = null; }
      if (!r || !r.ok) return { ok: false, why: r && r.code === 'insufficient' ? 'Your Treasury does not hold that much' : 'The Treasury could not be reached. Nothing was spent.' };
      give(id, 'treasury', { gold: p.gold });
      emit('pack', { bought: id });
      return { ok: true, id, from: 'treasury', treasury: r.treasury || null };
    }
    if (!m.spendAM(p.gold, 'pack:' + id)) return { ok: false, why: 'Not enough Antimatter', short: p.gold - m.profile.am };
    give(id, 'gold', { gold: p.gold });
    queueSync(id, 'world');
    emit('pack', { bought: id });
    return { ok: true, id, from: 'world' };
  }
  // An event pack: free on its days (UTC, both included). Signed in, the account's clock decides and the pack is the
  // account's; signed out, this device's clock, and the pack is this save's until a sign-in tells the account.
  function eventOpen(id, now) {
    const p = byId(id), e = p && p.source === 'event' && p.event; if (!e) return false;
    const t = now == null ? Date.now() : now, from = Date.parse(e.from + 'T00:00:00Z'), to = Date.parse(e.to + 'T00:00:00Z') + 86400e3;
    return t >= from && t < to;
  }
  async function claimEvent(id) {
    const p = byId(id), m = meta();
    if (!p || !m) return { ok: false, why: 'Unknown pack' };
    if (owned(id)) return { ok: true, owned: true };
    if (p.source !== 'event') return { ok: false, why: 'This is not an event pack' };
    const acc = account();
    if (acc) {
      let r = null;
      try { r = await acc.pack({ game: gameId(), playerId: m.profile.playerId, pack: id, pay: 'event' }); } catch (e) { r = null; }
      if (r && r.ok) { give(id, 'event'); emit('pack', { granted: id }); return { ok: true, id }; }
      if (r && r.code === 'not-running') return { ok: false, why: 'This event is not running now' };
      if (r && r.code) return { ok: false, why: 'That did not go through' };
      // the account did not answer: this device's clock, and the account is told later
    }
    if (!eventOpen(id)) return { ok: false, why: 'This event is not running now' };
    give(id, 'event'); queueSync(id, 'event'); emit('pack', { granted: id });
    return { ok: true, id };
  }
  // Rewards of play (the pack's `earn`): a rank reached, a streak kept. Checked at the start (a town already past the
  // mark gets its pack quietly) and whenever a rank or a daily reward comes in.
  function checkRewards(quiet) {
    const m = meta(); if (!m || !on()) return;
    if (typeof Ladder !== 'undefined' && Ladder && Ladder.on && !Ladder.ok('collection')) quiet = true;   // the Collection not shown yet (ladder.js): the pack waits there quietly
    const rank = (m.profile.rank && m.profile.rank.level) || 1, streak = (m.profile.daily && m.profile.daily.streak) || 0;
    for (const p of list()) {
      const e = p.earn; if (!e || owned(p.id)) continue;
      if ((e.rank && rank >= e.rank) || (e.streak && streak >= e.streak)) grant(p.id, e.rank ? 'rank ' + e.rank : 'a ' + e.streak + '-day streak', quiet);
    }
  }
  // the Collection: every pack with what this player may do with it
  function collection() {
    const t = town();
    return list().map(p => ({ ...p, owned: owned(p.id), worn: t === p.id, ...(trial() === p.id && !owned(p.id) ? { trial: true } : {}) }));
  }
  // The Specials a store sent, as this build shows them: none of the pack offers unless this build sells packs for
  // money (PACK_SALE, off in a build for the public addresses); then the bundles that still hold something new, and
  // three single packs the player does not own yet, changing with the day.
  function offers(all) {
    const isPack = o => /^packs?_/.test(o.id), rest = all.filter(o => !isPack(o));
    if (!on() || typeof PACK_SALE === 'undefined' || !PACK_SALE) return rest;
    const fresh = o => ((o.content && o.content.items) || []).some(i => { const id = idOfItem(i); return id && byId(id) && !owned(id); });
    const mine = all.filter(o => isPack(o) && fresh(o)), singles = mine.filter(o => o.id.indexOf('pack_') === 0), day = Math.floor(Date.now() / 86400e3);
    const pick = singles.map((o, i) => [(i * 7 + day * 3) % Math.max(1, singles.length), o]).sort((a, b) => a[0] - b[0]).slice(0, 3).map(x => x[1]);
    return rest.concat(pick, mine.filter(o => o.id.indexOf('packs_') === 0));
  }
  let started = false;
  function start() {
    if (started || !on() || !meta() || typeof Sim === 'undefined' || !Sim || typeof Sim.on !== 'function') return;
    started = true;
    Sim.on('rank', () => checkRewards(false));
    Sim.on('daily', () => checkRewards(false));
    checkRewards(true);
    sync();
    try { if (typeof Account !== 'undefined' && Account && typeof Account.on === 'function') Account.on('state', () => sync()); } catch (e) { /* no account client */ }
  }

  return { on, list, byId, itemOf, idOfItem, itemName, ranges, paint, paintData, measure, hsv,
    owned, wearable, town, of, scene, preview, get trying() { return trying; }, applyTown, applyCell, cellPack, grant, grantPass, adminUnlockAll, buy, ask, asking, shown, unask, ASK, eventOpen, claimEvent, sync, checkRewards, collection, offers, start };
})();
