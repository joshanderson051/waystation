/* Interior view: a cutaway of a building's decks, one photograph a deck, with jointed cut-out people who walk it.
   Nothing here is drawn from frames: every person is a puppet of seven photographed parts (tools/interior-cut.mjs)
   posed from joint angles on every screen refresh, so the motion is as smooth as the display. Feet are planted: the
   body is carried over whichever foot bears the weight, so nobody slides.
     const view = await InteriorView.open(canvas, config, { level: 2 });
     view.setLevel(3); view.setLabels(true); view.fit(); view.destroy();
   No dependencies. */
(function (root) {
  'use strict';
  const RAD = Math.PI / 180, TAU = Math.PI * 2;
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v, lerp = (a, b, t) => a + (b - a) * t;
  const rnd = (a, b) => a + Math.random() * (b - a), pick = a => a[(Math.random() * a.length) | 0];
  const rot = (x, y, a) => { const c = Math.cos(a), s = Math.sin(a); return [x * c - y * s, x * s + y * c]; };

  // A joint's angle through one stride, as a smooth closed curve through measured points of a human walk.
  function curve(keys) {
    const N = 64, s = new Float64Array(N);
    for (let i = 0; i < N; i++) { const u = i / N; let k = 0; while (k < keys.length - 2 && keys[k + 1][0] <= u) k++; const a = keys[k], b = keys[k + 1]; s[i] = lerp(a[1], b[1], (u - a[0]) / ((b[0] - a[0]) || 1)); }
    for (let pass = 0; pass < 3; pass++) { const t = Float64Array.from(s); for (let i = 0; i < N; i++) s[i] = (t[(i + N - 1) % N] + 2 * t[i] + t[(i + 1) % N]) / 4; }
    return u => { u -= Math.floor(u); const x = u * N, i = Math.floor(x) % N, f = x - Math.floor(x), p0 = s[(i + N - 1) % N], p1 = s[i], p2 = s[(i + 1) % N], p3 = s[(i + 2) % N]; return 0.5 * (2 * p1 + (p2 - p0) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f * f + (3 * p1 - p0 - 3 * p2 + p3) * f * f * f); };
  }
  // degrees; the stride starts as this leg's heel meets the floor. hip: thigh forward of the body; knee: bend; ankle: toes up
  const HIP = curve([[0, 24], [0.1, 20], [0.3, 4], [0.5, -13], [0.6, -9], [0.73, 10], [0.86, 25], [1, 24]]);
  const KNEE = curve([[0, 4], [0.12, 15], [0.3, 6], [0.45, 9], [0.6, 34], [0.72, 58], [0.86, 28], [0.96, 5], [1, 4]]);
  const ANKLE = curve([[0, 2], [0.08, -5], [0.3, 5], [0.47, 9], [0.62, -17], [0.75, -4], [0.9, 2], [1, 2]]);

  const LIMBS = ['upper', 'fore', 'thigh', 'shank', 'foot'];

  class Puppet {
    constructor(rig, images) {
      this.rig = rig; this.P = rig.parts; this.robe = !!rig.robe; this.k = Object.assign({ head: 1, torso: 1, upper: 1, fore: 1, thigh: 1, shank: 1, foot: 1, skirt: 1 }, rig.k || {});
      this.mips = {}; this.dark = {};
      for (const name of Object.keys(this.P)) {
        this.mips[name] = Puppet.chain(images[name]);
        if (LIMBS.includes(name)) this.dark[name] = Puppet.chain(Puppet.shade(images[name]));
      }
      const J = n => this.P[n].joints, d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (this.robe) {
        // a garment to the ankle: the legs are not pictured. They are worked out all the same (hip a little below the
        // waist, thigh and shank of equal length) so the feet step and plant as anyone's, and the skirt follows them.
        const sl = (J('skirt').hem[1] - J('skirt').waist[1]) * this.k.skirt, fh = (this.P.foot.h - J('foot').ankle[1]) * this.k.foot;
        this.drop = sl * 0.16; const leg = sl * 1.03 - this.drop - fh;
        this.len = { thigh: leg / 2, shank: leg / 2, foot: fh };
        this.height = sl * 1.03 + (J('torso').hip[1] - J('torso').neck[1]) * this.k.torso + J('head').neck[1] * this.k.head;
      } else {
        this.len = { thigh: d(J('thigh').hip, J('thigh').knee) * this.k.thigh, shank: d(J('shank').knee, J('shank').ankle) * this.k.shank, foot: (this.P.foot.h - J('foot').ankle[1]) * this.k.foot };
        this.height = this.len.thigh + this.len.shank + this.len.foot + (J('torso').hip[1] - J('torso').neck[1]) * this.k.torso + J('head').neck[1] * this.k.head;
      }
    }
    // the picture at full, half and quarter size, so a small figure is drawn from a small picture and does not shimmer
    static chain(img) {
      const out = [img]; let w = img.width, h = img.height, src = img;
      for (let i = 0; i < 2; i++) { w = Math.max(1, w >> 1); h = Math.max(1, h >> 1); const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, w, h); out.push(c); src = c; }
      return out;
    }
    // the far arm and leg stand in the body's shade
    static shade(img) {
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const x = c.getContext('2d');
      x.drawImage(img, 0, 0); x.globalCompositeOperation = 'source-atop'; x.fillStyle = 'rgba(12,16,34,0.36)'; x.fillRect(0, 0, c.width, c.height); return c;
    }
    // Where every part goes for a pose. Figure space: the hip joint at 0,0, y down, the person facing +x, rig pixels.
    solve(q) {
      if (this.robe) return this.solveRobe(q);
      const P = this.P, k = this.k, out = { parts: [], contacts: [] };
      const T = P.torso.joints, lean = q.lean * RAD, ty = k.torso * (1 + (q.breath || 0));
      const at = (j, a) => rot((j[0] - T.hip[0]) * k.torso, (j[1] - T.hip[1]) * ty, a);
      const neck = at(T.neck, lean), sh = at(T.shoulder, lean);
      const leg = (hip, knee, ankle, far) => {
        const Th = P.thigh.joints, Sh = P.shank.joints, Ft = P.foot.joints, a1 = -hip * RAD, a2 = -(hip - knee) * RAD, a3 = -(hip - knee + ankle) * RAD;
        const kn = rot((Th.knee[0] - Th.hip[0]) * k.thigh, (Th.knee[1] - Th.hip[1]) * k.thigh, a1);
        const an0 = rot((Sh.ankle[0] - Sh.knee[0]) * k.shank, (Sh.ankle[1] - Sh.knee[1]) * k.shank, a2), an = [kn[0] + an0[0], kn[1] + an0[1]];
        for (const pt of [Ft.heel, Ft.toe]) { const c = rot((pt[0] - Ft.ankle[0]) * k.foot, (pt[1] - Ft.ankle[1]) * k.foot, a3); out.contacts.push([an[0] + c[0], an[1] + c[1]]); }
        out.parts.push(['foot', far, an[0], an[1], a3, Ft.ankle], ['shank', far, kn[0], kn[1], a2, Sh.knee], ['thigh', far, 0, 0, a1, Th.hip]);
      };
      const arm = (s, e, far) => {
        const U = P.upper.joints, F = P.fore.joints, a1 = -s * RAD, a2 = -(s + e) * RAD;
        const el0 = rot((U.elbow[0] - U.shoulder[0]) * k.upper, (U.elbow[1] - U.shoulder[1]) * k.upper, a1), el = [sh[0] + el0[0], sh[1] + el0[1]];
        out.parts.push(['fore', far, el[0], el[1], a2, F.elbow], ['upper', far, sh[0], sh[1], a1, U.shoulder]);
      };
      arm(q.shF, q.elF, true);
      leg(q.hipF, q.kneeF, q.ankF, true);
      leg(q.hipN, q.kneeN, q.ankN, false);
      out.parts.push(['head', false, neck[0], neck[1], (q.lean * 0.35 + q.head) * RAD, P.head.joints.neck]);
      out.parts.push(['torso', false, 0, 0, lean, T.hip, ty / k.torso]);
      arm(q.shN, q.elN, false);
      return out;
    }
    solveRobe(q) {
      const P = this.P, k = this.k, out = { parts: [], contacts: [] }, T = P.torso.joints, Ft = P.foot.joints, L = this.len, lean = q.lean * RAD, ty = k.torso * (1 + (q.breath || 0)), wy = -this.drop, feet = [];
      const at = (j, a) => { const v = rot((j[0] - T.hip[0]) * k.torso, (j[1] - T.hip[1]) * ty, a); return [v[0], v[1] + wy]; };
      const neck = at(T.neck, lean), sh = at(T.shoulder, lean);
      const leg = (hip, knee, ankle, far) => {
        const a1 = -hip * RAD, a2 = -(hip - knee) * RAD, a3 = -(hip - knee + ankle) * RAD * 0.6, kn = rot(0, L.thigh, a1), an0 = rot(0, L.shank, a2), an = [kn[0] + an0[0], kn[1] + an0[1]];
        for (const pt of [Ft.heel, Ft.toe]) { const c = rot((pt[0] - Ft.ankle[0]) * k.foot, (pt[1] - Ft.ankle[1]) * k.foot, a3); out.contacts.push([an[0] + c[0], an[1] + c[1]]); }
        feet.push(an); out.parts.push(['foot', far, an[0], an[1], a3, Ft.ankle]);
      };
      const arm = (s, e, far) => {
        const U = P.upper.joints, F = P.fore.joints, a1 = -s * RAD, a2 = -(s + e) * RAD;
        const el0 = rot((U.elbow[0] - U.shoulder[0]) * k.upper, (U.elbow[1] - U.shoulder[1]) * k.upper, a1), el = [sh[0] + el0[0], sh[1] + el0[1]];
        out.parts.push(['fore', far, el[0], el[1], a2, F.elbow], ['upper', far, sh[0], sh[1], a1, U.shoulder]);
      };
      arm(q.shF, q.elF, true);
      leg(q.hipF, q.kneeF, q.ankF, true);
      leg(q.hipN, q.kneeN, q.ankN, false);
      // the skirt hangs from the waist; its hem goes with the feet and opens with the step
      const gap = Math.abs(feet[0][0] - feet[1][0]);
      out.parts.push(['skirt', false, 0, wy, lean * 0.3, P.skirt.joints.waist, null, { shift: (feet[0][0] + feet[1][0]) / 2 * 0.75, spread: 1 + 0.55 * gap / (P.skirt.w * k.skirt) }]);
      out.parts.push(['head', false, neck[0], neck[1], (q.lean * 0.35 + q.head) * RAD, P.head.joints.neck]);
      out.parts.push(['torso', false, 0, wy, lean, T.hip, ty / k.torso]);
      arm(q.shN, q.elN, false);
      return out;
    }
    // sc: screen pixels per rig pixel, to choose the picture size
    draw(ctx, sol, sc) {
      const m = sc >= 0.5 ? 0 : sc >= 0.25 ? 1 : 2, f = 1 / (1 << m);
      for (const p of sol.parts) {
        const name = p[0], img = (p[1] ? this.dark : this.mips)[name][m], kk = this.k[name], j = p[5];
        ctx.save(); ctx.translate(p[2], p[3]); ctx.rotate(p[4]);
        if (p[6]) ctx.scale(1, p[6]);
        if (p[7]) {   // bent: drawn in bands, each a little further along and a little wider toward the hem
          const W = img.width / f * kk, H = img.height / f * kk, n = Math.max(16, Math.min(120, Math.round(H * sc / 2))), sh = img.height / n;   // bands two screen pixels high: no steps show
          for (let i = 0; i < n; i++) { const e = Math.pow((i + 0.5) / n, 1.7), ws = 1 + (p[7].spread - 1) * e; ctx.drawImage(img, 0, i * sh, img.width, Math.min(sh + 1, img.height - i * sh), -j[0] * kk * ws + p[7].shift * e, -j[1] * kk + i * H / n, W * ws, H / n + 0.7); }
        } else
        ctx.drawImage(img, -j[0] * kk, -j[1] * kk, img.width / f * kk, img.height / f * kk);
        ctx.restore();
      }
    }
  }

  // People are drawn a little under their measured height (they are not what the picture is about), and a turn
  // takes this long.
  const SMALL = 0.93, TURN = 0.24, FRONT = 0.2, ROUND = 0.3;   // FRONT: side to front, or front to side, with a picture from the front; ROUND: the same with the three-quarter picture between them

  // A post: where somebody who works on a floor stands to do it, from the set's data (a cast member's "post"):
  //   { x, z, face, act, hide, roam }
  //   x     across the floor, in the floor picture's pixels
  //   z     how deep: 0 the walk's back edge (far), 1 its front edge (near); below 0 is inside a room, behind the walk
  //   face  'out' (to the viewer: behind a counter), 'in' (back to the viewer: at a bench against the wall), 'left',
  //         'right', or a turn in degrees (0 to the viewer, 90 to the right, 180 away)
  //   act   'serve' (a counter), 'work' (a bench, a stove, an anvil), 'stand' (a guard, a priest at an altar),
  //         'sit' or 'kneel' (only behind something that hides the legs: the body is drawn lower)
  //   hide  the row of the floor picture where the counter or bench in front of the post has its top: nothing of the
  //         person is drawn below it, so they stand behind it. Somebody behind a counter never walks off.
  //   roam  the chance, after each spell of work, of a short errand along the walk and back (default 0.08; 0 behind a counter)
  // At the post the person keeps to small motions of the work in hand; anyone without a post wanders as before.
  const FACE = { out: 0, in: 180, left: -90, right: 90 }, SINK = { sit: 0.3, kneel: 0.32 };
  const GEST = { serve: ['work', 'work', 'talk', 'face', null], work: ['work', 'work', 'work', null], stand: [null, null, 'look', 'face'], sit: ['work', 'work', null], kneel: ['work', 'work', null] };
  function readPost(p) {
    if (!p || typeof p !== 'object' || !Number.isFinite(p.x)) return null;
    const deg = typeof p.face === 'number' ? p.face : FACE[p.face] !== undefined ? FACE[p.face] : 0, hide = Number.isFinite(p.hide) ? p.hide : null;
    const act = GEST[p.act] ? p.act : 'work', z = Number.isFinite(p.z) ? p.z : 0;
    return { x: p.x, z, deg, yaw: deg * RAD, side: Math.sin(deg * RAD) < -0.01 ? -1 : Math.sin(deg * RAD) > 0.01 ? 1 : 0, act, hide, sink: hide !== null ? SINK[act] || 0 : 0, roam: hide !== null || z < 0 ? 0 : Number.isFinite(p.roam) ? clamp(p.roam, 0, 1) : 0.08 };
  }

  // Would somebody stopping at x stand in front of a post on this floor (and hide who works there)?
  const blocks = (d, x) => !!d.posts && d.posts.some(px => Math.abs(px - x) < 120);

  // One person on a deck's walkway.
  class Person {
    constructor(puppet, deck, o) {
      Object.assign(this, { puppet, deck, role: o.role || '', x: o.x, z: o.z, zT: o.z, dir: o.dir || 1, face: o.dir || 1, w: 0, phase: Math.random(), cycle: 1.1, pace: (o.pace || 1) * rnd(1.02, 1.2), stride: (o.stride || 1) * rnd(0.9, 1.02), seed: Math.random() * 100, state: 'idle', timer: rnd(0.3, 2.2), g: null, gw: 0, alpha: 1, cool: 0, bubble: 0, prev: null, lift: 0, tall: (o.tall || 1) * SMALL, turn: 0, fr: 0 });
      const P = this.post = readPost(o.post);
      if (P) { this.x = P.x; this.z = this.zT = P.z; this.settle(); this.timer = rnd(1, P.roam ? 12 : 6); }
    }
    get ground() { return lerp(this.deck.far, this.deck.near, this.z); }
    get h() { return lerp(this.deck.hFar, this.deck.hNear, this.z) * this.tall; }
    // how far the body is drawn below its feet' row: sitting or kneeling behind a counter
    get sink() { return this.post && this.hold ? this.post.sink * this.h : 0; }
    // the row below which nothing of this person is drawn (a counter in front of them), in the stack's own rows; null: whole
    get cut() { return this.post && this.post.hide !== null ? this.deck.y + this.post.hide : null; }
    go(x, leaving, z) { this.tx = x; this.leaving = !!leaving; this.hold = false; this.dir = x >= this.x ? 1 : -1; this.zT = z !== undefined ? z : leaving ? rnd(0.05, 0.3) : rnd(0.28, 1); this.state = 'walk'; this.g = null; this.cycle = this.pace * pick([1, 1, 1, 0.86, 1.08]); }
    rest(t, g) { this.state = 'idle'; this.timer = t; this.g = g || null; }
    choose() {
      if (this.post) return this.duty();
      const d = this.deck, r = Math.random();
      if (r < 0.2) this.go(pick(d.hatch), true);
      else { let x, n = 0; do { x = pick(d.stops) + rnd(-34, 34); } while ((Math.abs(x - this.x) < 110 || (n < 20 && blocks(d, x))) && ++n < 40); this.go(x); }
    }
    // Somebody with a post: back to it if away, now and then a short errand along the walk, otherwise at the work.
    duty() {
      const P = this.post, d = this.deck;
      if (Math.abs(this.x - P.x) > 8) return this.go(P.x, false, P.z);
      if (P.roam && Math.random() < P.roam) {
        const lo = d.hatch[0] + 90, hi = d.hatch[1] - 90; let x = P.x, n = 0;
        do { x = clamp(P.x + (Math.random() < 0.5 ? -1 : 1) * rnd(90, 150), lo, hi); } while (Math.abs(x - P.x) < 90 && ++n < 12);
        if (Math.abs(x - P.x) >= 90) return this.go(x, false, clamp(P.z + rnd(-0.05, 0.25), 0.04, 1));
      }
      this.settle();
    }
    // at the post, turned to the work, for a spell
    settle() {
      const P = this.post; this.hold = true;
      if (P.side) this.dir = P.side; else if (P.deg % 360 === 0 || P.deg === 180) this.dir = P.x < (this.deck.hatch[0] + this.deck.hatch[1]) / 2 ? 1 : -1;
      this.rest(rnd(6, 14), pick(GEST[P.act]));
      if (this.g === 'face' && P.side) this.g = 'work';   // a side post is worked side on
    }
    // where a walk ends: at the post, or at the end of an errand (a moment there, then back)
    arrived() { if (Math.abs(this.tx - this.post.x) <= 8) this.settle(); else this.rest(rnd(1, 2.2), pick(['look', null, null])); }
    pose(t) {
      const w = this.w, u = this.phase, v = (u + 0.5) % 1, A = this.stride * (this.puppet.robe ? 0.8 : 1), s = this.seed, i = 1 - w;
      const q = {
        hipN: HIP(u) * A * w + 3 * i, kneeN: KNEE(u) * w + 3 * i, ankN: ANKLE(u) * w,
        hipF: HIP(v) * A * w - 3 * i, kneeF: KNEE(v) * w + 2 * i, ankF: ANKLE(v) * w,
        lean: 2.4 * w + 0.9 * w * Math.sin(2 * TAU * u + 0.6) + i * 0.7 * Math.sin(t * 0.7 + s), head: 0,
        breath: 0.007 * Math.sin(t * 1.65 + s),
      };
      q.shN = (0.62 * HIP(v) - 4) * A * w + i * (2 + 1.4 * Math.sin(t * 0.9 + s)); q.elN = (12 + 0.75 * Math.max(0, q.shN + 8)) * w + 9 * i;
      q.shF = (0.62 * HIP(u) - 4) * A * w + i * (1 - 1.2 * Math.sin(t * 0.8 + s)); q.elF = (12 + 0.75 * Math.max(0, q.shF + 8)) * w + 8 * i;
      q.head = -0.5 * (q.lean - 2.4 * w) + i * 2.2 * Math.sin(t * 0.43 + s * 2);
      const g = this.gw;
      if (g > 0.001) {
        if (this.g === 'wrist') { q.shN = lerp(q.shN, 30, g); q.elN = lerp(q.elN, 102, g); q.head += 13 * g; }
        else if (this.g === 'wave') { q.shN = lerp(q.shN, 152, g); q.elN = lerp(q.elN, 28 + 24 * Math.sin(t * 15), g); q.head -= 3 * g; }
        else if (this.g === 'talk') { q.shN = lerp(q.shN, 8 + 5 * Math.sin(t * 2.1 + s), g); q.elN = lerp(q.elN, 52 + 15 * Math.sin(t * 3.3 + s) + 6 * Math.sin(t * 5.1), g); q.shF = lerp(q.shF, 4, 0.5 * g); q.elF = lerp(q.elF, 30 + 9 * Math.sin(t * 2.6 + s), 0.6 * g); q.head += (3 * Math.sin(t * 1.7 + s) + 1.5 * Math.sin(t * 4.3)) * g; }
        else if (this.g === 'look') { q.head -= 8 * g; q.lean -= 1.2 * g; q.shF = lerp(q.shF, 14, 0.5 * g); q.elF = lerp(q.elF, 30, 0.5 * g); }
        // hands at the work before them: both forearms out over a counter or a bench, busy, the head bent to it
        else if (this.g === 'work') { const a = Math.sin(t * 2.3 + s), b = Math.sin(t * 3.1 + s * 1.7); q.shN = lerp(q.shN, 34 + 7 * a, g); q.elN = lerp(q.elN, 64 + 14 * b, g); q.shF = lerp(q.shF, 28 - 6 * b, g); q.elF = lerp(q.elF, 70 + 10 * a, g); q.head += (9 + 2 * Math.sin(t * 0.9 + s)) * g; q.lean += 3 * g; }
      }
      return q;
    }
    step(dt, t, still) {
      this.cool = Math.max(0, this.cool - dt); this.bubble = Math.max(0, this.bubble - dt);
      if (this.state === 'away') { this.timer -= dt; if (this.timer <= 0) { this.x = pick(this.deck.hatch); this.z = rnd(0.05, 0.3); this.alpha = 0; this.prev = null; let x; do { x = pick(this.deck.stops); } while (Math.abs(x - this.x) < 200); this.go(x); this.face = this.dir; this.turn = 0; this.fr = 0; } return; }
      let want = 0;
      if (this.state === 'walk' && !still) {
        want = this.turn || this.fr > 0.02 || this.face !== this.dir ? 0 : 1;   // nobody sets off before they have turned
        if ((this.tx - this.x) * this.dir <= 4) { if (this.leaving) { this.state = 'away'; this.timer = rnd(2.5, 7); this.alpha = 0; return; } if (this.post) this.arrived(); else this.rest(rnd(2.2, 5.5), pick(this.puppet.quarter ? ['wrist', 'look', 'face', 'three', 'three', 'three', null, 'face'] : this.puppet.front ? ['wrist', 'look', 'face', 'face', null, 'face'] : ['wrist', 'look', 'look', null, 'wrist'])); want = 0; }
      } else if (this.state === 'idle') { this.timer -= dt; if (this.timer <= 0 && !still) this.choose(); }
      if (this.post && this.hold && this.state === 'idle') { this.z += clamp(this.post.z - this.z, -0.12 * dt, 0.12 * dt); if (this.w < 0.1) this.x += clamp(this.post.x - this.x, -24 * dt, 24 * dt); }   // the last of the way back to the post (a stop runs on a step or two)
      this.w += (want - this.w) * (1 - Math.exp(-dt / 0.16));
      this.gw += ((this.state === 'idle' && this.g && this.w < 0.25 ? 1 : 0) - this.gw) * (1 - Math.exp(-dt / 0.22));
      // Turning round. A flat picture spun about its middle goes thin as paper, so nobody is spun: the figure
      // facing the new way comes up over the one facing the old way, which then goes, and the body is a touch
      // broader in between, as a person seen from the front is. With Reduced motion the figure simply faces the new way.
      // A person who has a picture from the front turns through it, as a body does: side, front, the other side. The
      // same picture is how they stand when they stop to face the room ('face').
      // With a three-quarter picture as well the body is seen coming round in steps, each one a whole solid figure:
      // side, three-quarter, front, three-quarter the other way, side. fr is how far round the person is (0 side,
      // 0.5 three-quarter, 1 front); stopping, they may stand at the three-quarter ('three').
      if (this.puppet.front) {
        const Q = this.puppet.quarter, T = Q ? ROUND : FRONT, stood = this.state === 'idle' && this.w < 0.15 && this.timer > T;
        const to = this.face !== this.dir ? 1 : stood && this.g === 'face' ? 1 : stood && Q && this.g === 'three' ? 0.5 : 0;
        this.fr = still ? to : this.fr + clamp(to - this.fr, -dt / T, dt / T);
        if (this.face !== this.dir && this.fr >= 1) this.face = this.dir;
      } else if (this.face !== this.dir) { this.turn = still ? 1 : this.turn + dt / TURN; if (this.turn >= 1) { this.face = this.dir; this.turn = 0; } }
      if (this.w > 0.03) this.phase = (this.phase + dt * (0.3 + 0.7 * this.w) / this.cycle) % 1;
      this.z += clamp(this.zT - this.z, -0.22 * dt, 0.22 * dt) * (this.w > 0.3 ? 1 : 0);
      const k = this.h / this.puppet.height, sol = this.sol = this.puppet.solve(this.pose(t)), c = sol.contacts;
      // The floor carries the body through whatever touches it: heel or toe of either foot, each weighted by how
      // firmly it is down, so the weight passes from foot to foot without a jolt. The body moves by exactly what the
      // planted points moved back, which is why no foot slides.
      let low = c[0][1]; for (let n = 1; n < 4; n++) low = Math.max(low, c[n][1]);
      let sw = 0, sx = 0, sy = 0; const E = 7;
      for (let n = 0; n < 4; n++) { const g = Math.max(0, 1 - (low - c[n][1]) / E), wt = g * g; if (!wt) continue; sw += wt; sy += wt * c[n][1]; if (this.prev) sx += wt * (c[n][0] - this.prev[n][0]); }
      if (this.prev && this.w > 0.02 && dt > 0) { const v = -sx / sw * k / dt; this.v = this.v === undefined ? v : this.v + (v - this.v) * (1 - Math.exp(-dt / 0.035)); this.x += this.dir * this.v * dt; } else this.v = undefined;
      this.prev = c; const lift = lerp(sy / sw, low, 0.5); this.lift = this.lift ? this.lift + (lift - this.lift) * (1 - Math.exp(-dt / 0.03)) : lift;
      // through a hatch: fade over the last steps
      const d = this.deck, edge = Math.min(Math.abs(this.x - d.hatch[0]), Math.abs(this.x - d.hatch[1]));
      this.alpha += (((this.leaving || this.z < 0.27) && edge < 60 ? clamp(edge / 60, 0, 1) : 1) - this.alpha) * (1 - Math.exp(-dt / 0.12));
    }
    draw(ctx, zoom) {
      if (this.state === 'away' || !this.sol || this.alpha < 0.01) return;
      const k = this.h / this.puppet.height, cut = this.cut, gy = this.deck.y + this.ground + this.sink, u = this.turn, e = u * u * (3 - 2 * u), wide = 1 + 0.07 * Math.sin(Math.PI * e);
      ctx.save();
      ctx.globalAlpha = this.alpha;
      // behind a counter: nothing below its top, and no shadow or reflection on a floor that cannot be seen
      if (cut !== null) { ctx.beginPath(); ctx.rect(this.x - this.h, this.deck.top, this.h * 2, cut - this.deck.top); ctx.clip(); }
      else {
        const sh = ctx.createRadialGradient(this.x, gy, 0, this.x, gy, this.h * 0.2); sh.addColorStop(0, 'rgba(6,10,20,0.42)'); sh.addColorStop(1, 'rgba(6,10,20,0)');
        ctx.save(); ctx.translate(this.x, gy); ctx.scale(1, 0.22); ctx.translate(-this.x, -gy); ctx.fillStyle = sh; ctx.beginPath(); ctx.arc(this.x, gy, this.h * 0.2, 0, TAU); ctx.fill(); ctx.restore();
      }
      const one = (flip, fx, a) => { if (a < 0.004) return; ctx.save(); ctx.globalAlpha = a; ctx.translate(this.x, gy); if (flip) ctx.scale(1, -0.8); ctx.translate(0, -this.lift * k); ctx.scale(fx * wide * k, k); this.puppet.draw(ctx, this.sol, k * zoom); ctx.restore(); };
      const fr = this.fr, fe = fr * fr * (3 - 2 * fr), F = this.puppet.front;
      const whole = (img, fx) => (flip, a) => { if (a < 0.004) return; const h = this.h, w = h * img.width / img.height; ctx.save(); ctx.globalAlpha = a; ctx.translate(this.x, gy); if (flip) ctx.scale(1, -0.8); ctx.scale(fx, 1); ctx.drawImage(img, -w / 2, -h, w, h); ctx.restore(); };
      const front = F && whole(F, 1), Q = this.puppet.quarter, side = (flip, a) => one(flip, this.face, a);
      const body = (flip, a) => {
        if (fr > 0 && Q) {
          // each figure is held whole; the change from one to the next is short, and the one coming is laid solid
          // over the one going before that one leaves, so the room is never seen through a body
          const far = fr >= 0.5, v = clamp(((far ? fr - 0.5 : fr) * 2 - 0.3) / 0.4, 0, 1), b = v * v * (3 - 2 * v), q = whole(Q, this.face);
          (far ? q : side)(flip, a * Math.min(1, 2 - 2 * b)); return (far ? front : q)(flip, a * Math.min(1, 2 * b));
        }
        if (fr > 0) { one(flip, this.face, a * Math.min(1, 2 - 2 * fe)); return front(flip, a * Math.min(1, 2 * fe)); }
        if (!u) return one(flip, this.face, a); one(flip, this.face, a * Math.min(1, 2 - 2 * e)); one(flip, -this.face, a * Math.min(1, 2 * e));
      };
      if (this.deck.gloss && cut === null) body(true, this.alpha * this.deck.gloss);
      body(false, this.alpha);
      ctx.restore();
    }
    hit(wx, wy) { const gy = this.deck.y + this.ground + this.sink, cut = this.cut; return this.state !== 'away' && Math.abs(wx - this.x) < this.h * 0.2 && wy < (cut === null ? gy : Math.min(gy, cut)) + 6 && wy > gy - this.h * 1.04; }
  }

  // A person drawn as a real three-dimensional figure (js/ui/interior-3d.js) instead of a puppet. The walkway, the
  // errands, the greetings and the fading at the doors are the puppet's; the body is a model that walks, stands, talks
  // and waves, and that turns as a body does: yaw 0 faces the viewer, a quarter turn either way faces along the walk.
  const QUARTER = Math.PI / 2, SWING = 5.4;   // SWING: how fast a person turns, radians a second
  // The work a real figure does at a post (a clip of the shared set, interior-3d.js): by the post's act, and for 'work'
  // and 'serve' by what the person is called. Without the clip the busy hands of the talking clip stand in.
  const JOBS = [[/smith|forge|iron|bronze|metal|shipwright|carpenter|cooper|mason|foundry|wheelwright|armou?r|weapon|farrier|joiner|boat ?builder|welder|rivet/i, 'hammer'],
    [/cook|baker|brew|chef|kitchen|gruel|confection|tamale|soup|stew/i, 'stir_pot'], [/sweep|clean|janitor|custodian|groom|stable ?hand|orderly/i, 'sweep'],
    [/garden|farm|plant|herb|gather|grower|harvest|hydropon|botan|vine/i, 'kneel_work'],
    [/technic|operator|navigat|analyst|scientist|research|therap|controller|comms|signal|monitor|dispatch|engineer|medic|nurse|doctor|surgeon|physician|pilot|astronom/i, 'work_console']];
  function jobFor(act, role) {
    if (act === 'sit') return 'sit_write';
    if (act === 'kneel') return 'kneel_work';
    if (act === 'serve') return /cook|baker|gruel|tamale|soup|stew|cookshop/i.test(role) ? 'stir_pot' : 'serve_counter';
    if (act !== 'work') return null;
    for (const [re, job] of JOBS) if (re.test(role || '')) return job;
    return 'work_bench';
  }
  class Person3D extends Person {
    constructor(actor, deck, o) { super({ height: 1.7, front: null, robe: false }, deck, o); this.actor = actor; this.yaw = this.post ? this.aim() : this.dir * 1.05; this.amp = o.robe ? 0.6 : 0.92; this.job = this.post ? jobFor(this.post.act, this.role) : null; }   // amp: how much of the clip's long stride; a long garment takes shorter steps
    // a sitting or kneeling clip lowers the body itself: the drop a standing body is given at such a post gives way to it
    get sink() { const s = super.sink; return this.job === 'sit_write' || this.job === 'kneel_work' ? s * (1 - (this.jw || 0)) : s; }
    aim() {
      if (this.state === 'walk') return this.dir * QUARTER;
      const g = this.g;
      // at a post: turned to the work (a greeting still turns them to the viewer); half round goes the short way
      if (this.hold && g !== 'wave') { const P = this.post, y = g === 'face' && !P.side ? 0 : P.yaw; return Math.abs(y) > 3 && (this.yaw || 0) < 0 ? y - TAU : y; }
      return g === 'face' || g === 'wave' ? this.dir * 0.12 : g === 'three' ? this.dir * 0.7 : g === 'talk' ? this.dir * 1.3 : this.dir * 1.05;
    }
    step(dt, t, still) {
      this.cool = Math.max(0, this.cool - dt); this.bubble = Math.max(0, this.bubble - dt);
      if (this.state === 'away') { this.timer -= dt; if (this.timer <= 0) { this.x = pick(this.deck.hatch); this.z = rnd(0.05, 0.3); this.alpha = 0; let x; do { x = pick(this.deck.stops); } while (Math.abs(x - this.x) < 200); this.go(x); this.yaw = this.dir * QUARTER; } return; }
      const to = this.aim(); let want = 0;
      if (this.state === 'walk' && !still) {
        want = Math.abs(to - this.yaw) < 0.5 ? 1 : 0;   // nobody sets off before they have turned
        if ((this.tx - this.x) * this.dir <= 4) { if (this.leaving) { this.state = 'away'; this.timer = rnd(2.5, 7); this.alpha = 0; return; } if (this.post) this.arrived(); else this.rest(rnd(2.6, 6), pick(['face', 'three', 'three', null, null, 'face'])); want = 0; }
      } else if (this.state === 'idle') { this.timer -= dt; if (this.timer <= 0 && !still) this.choose(); }
      if (this.post && this.hold && this.state === 'idle') { this.z += clamp(this.post.z - this.z, -0.12 * dt, 0.12 * dt); if (this.w < 0.1) this.x += clamp(this.post.x - this.x, -24 * dt, 24 * dt); }   // the last of the way back to the post (a stop runs on a step or two)
      this.w += (want - this.w) * (1 - Math.exp(-dt / 0.2));
      this.gw += ((this.state === 'idle' && this.g && this.w < 0.25 ? 1 : 0) - this.gw) * (1 - Math.exp(-dt / 0.25));
      this.yaw = still ? to : this.yaw + clamp(to - this.yaw, -SWING * dt, SWING * dt);
      const a = this.actor, period = a.period / this.cycle;
      if (this.w > 0.02) { const adv = dt * (0.35 + 0.65 * this.w) / period; this.phase = (this.phase + adv) % 1; this.x += this.dir * adv * a.stride * (this.h / 1.7) * this.amp * Math.min(1, this.w * 1.6); }
      this.z += clamp(this.zT - this.z, -0.22 * dt, 0.22 * dt) * (this.w > 0.3 ? 1 : 0);
      const d = this.deck, edge = Math.min(Math.abs(this.x - d.hatch[0]), Math.abs(this.x - d.hatch[1]));
      this.alpha += (((this.leaving || this.z < 0.27) && edge < 60 ? clamp(edge / 60, 0, 1) : 1) - this.alpha) * (1 - Math.exp(-dt / 0.12));
      // hands at the work: the post's work clip (or, without one, the talking clip's busy hands, held a little lower)
      const job = this.g === 'work' && this.hold && a.can && a.can(this.job) ? this.job : null;
      this.jw = job ? this.gw : 0;
      a.pose({ walk: clamp(this.w, 0, 1) * this.amp, talk: this.g === 'talk' ? this.gw : this.g === 'work' && !job ? 0.7 * this.gw : 0, wave: this.g === 'wave' ? this.gw : 0, job, jobW: job ? this.gw : 0, phase: this.phase, dt: still ? 0 : dt });
    }
    // the shadow on the floor is drawn here, on the flat canvas under the figures; the figure itself is placed for the stage
    draw(ctx) {
      const gone = this.state === 'away' || this.alpha < 0.01, gy = this.deck.y + this.ground + this.sink, cut = this.cut;
      this.actor.place(this.x, gy, -400 + this.z * 600 + this.deck.top * 0, this.h, this.yaw, gone ? 0 : this.alpha, cut);
      if (gone || cut !== null) return;   // behind a counter: no shadow on a floor that cannot be seen
      const r = this.h * 0.24, sh = ctx.createRadialGradient(this.x, gy, 0, this.x, gy, r); sh.addColorStop(0, 'rgba(6,10,20,0.5)'); sh.addColorStop(0.6, 'rgba(6,10,20,0.2)'); sh.addColorStop(1, 'rgba(6,10,20,0)');
      ctx.save(); ctx.globalAlpha = this.alpha; ctx.translate(this.x, gy); ctx.scale(1, 0.2); ctx.translate(-this.x, -gy); ctx.fillStyle = sh; ctx.beginPath(); ctx.arc(this.x, gy, r, 0, TAU); ctx.fill(); ctx.restore();
    }
  }

  const METAL = { bronze: ['#c98a4b', '#3a2413'], silver: ['#cfd8e3', '#27303b'], gold: ['#f2c14e', '#3b2a08'] };

  class InteriorView {
    static async open(canvas, cfg, o = {}) {
      const base = cfg.base || '', img = src => new Promise((res, rej) => { const i = new Image(); i.decoding = 'async'; i.onload = () => res(i); i.onerror = () => rej(new Error('missing ' + src)); i.src = base + src; });
      const decks = await Promise.all(cfg.decks.map(async d => Object.assign({}, d, { img: await img(d.src) })));
      const puppets = {};
      // The people as real figures, where the set has their models and this browser can draw them. The rooms open at
      // once: the drawing code, the shared clips and each person's model arrive afterwards and the person walks in
      // when theirs is here (a floor's worth of models is several megabytes, a long wait on a phone's connection).
      // Anything that fails (no WebGL, a file that does not arrive) leaves that person, or everybody, as the puppet.
      const real = cfg.lib3d && o.flat !== true, later = [];
      const puppet = async (id, c) => {
        const rig = c.rig || await (await fetch(base + c.path + 'rig.json')).json(), images = {};
        await Promise.all(Object.keys(rig.parts).map(async n => { images[n] = await img(c.path + n + '.webp'); }));
        const pu = new Puppet(rig, images);
        if (rig.front) try { pu.front = await img(c.path + 'front.webp'); } catch (e) { pu.front = null; }
        if (rig.quarter && pu.front) try { pu.quarter = await img(c.path + 'quarter.webp'); } catch (e) { pu.quarter = null; }   // three-quarter: only with a front to turn to   // without it the person turns the plain way
        puppets[id] = pu;
      };
      await Promise.all(Object.entries(cfg.crew).map(([id, c]) => real && c.rig && c.rig.model ? later.push(id) : puppet(id, c)));
      const view = new InteriorView(canvas, cfg, decks, puppets, Object.assign({}, o, { later }));
      view.ready = later.length ? view.arrive(later, base, puppet) : Promise.resolve();
      return view;
    }
    constructor(canvas, cfg, decks, puppets, o) {
      Object.assign(this, { canvas, cfg, all: decks, puppets, stage: null, later: new Set(o.later || []), pending: (o.later || []).length, ctx: canvas.getContext('2d'), labels: o.labels !== false, onFps: o.onFps, onLevel: o.onLevel, cam: { x: 0, y: 0, z: 1 }, t: 0, fps: 60, people: [], reduced: !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches) });
      // o.font: the labels' typeface (the host page's own). o.text: the smallest a label may be on screen, in CSS pixels;
      // one that would be smaller is left out until the view is close enough (0: every label always, as before)
      this.font = o.font || '"Saira Condensed", "Arial Narrow", system-ui, sans-serif'; this.text = +o.text || 0;
      this.pointers = new Map();
      this.bind();
      this.setLevel(o.level || 1);
      this.last = performance.now();
      const loop = now => { if (this.dead) return; this.raf = requestAnimationFrame(loop); const dt = Math.min(0.05, (now - this.last) / 1000); this.last = now; if (dt > 0) { this.fps = lerp(this.fps, 1 / dt, 0.06); this.frame(dt); } };
      this.raf = requestAnimationFrame(loop);
    }
    destroy() { this.dead = true; cancelAnimationFrame(this.raf); for (const p of this.people) if (p.actor) p.actor.dispose(); if (this.stage) { this.stage.dispose(); this.stage = null; } this.ro && this.ro.disconnect(); for (const [e, f, tgt] of this.listeners) (tgt || this.canvas).removeEventListener(e, f); }
    setLabels(on) { this.labels = !!on; }
    // One person onto a floor: the real figure if theirs is here, else their puppet; nobody yet while theirs is on its way.
    spawn(deck, c, late) {
      const real = this.stage && this.stage.has(c.who); if (!real && this.later.has(c.who)) return null;
      const pu = real ? null : this.puppets[c.who] || Object.values(this.puppets)[0]; if (!real && !pu) return null;
      let x = rnd(160, this.cfg.width - 160); for (let n = 0; n < 12 && blocks(deck, x); n++) x = rnd(160, this.cfg.width - 160);   // nobody starts in front of a post
      const p = new (real ? Person3D : Person)(real ? this.stage.actor(c.who) : pu, deck, { robe: !!((this.cfg.crew[c.who] || {}).rig || {}).robe, role: c.role, x, z: rnd(0.3, 1), dir: Math.random() < 0.5 ? -1 : 1, tall: c.tall, pace: c.pace, stride: c.stride, post: c.post });
      if (late) p.alpha = 0;
      deck.people.push(p); this.people.push(p); return p;
    }
    // The real figures, fetched after the rooms are open: the people of the floors on show first, two files at a time.
    async arrive(ids, base, puppet) {
      const cfg = this.cfg; let stage = null;
      try {
        if (!root.Interior3D) await new Promise((res, rej) => { const s = document.createElement('script'); s.src = cfg.lib3d; s.onload = res; s.onerror = () => rej(new Error('no ' + cfg.lib3d)); document.head.appendChild(s); });
        stage = root.Interior3D.create(); if (stage && cfg.actions) await stage.loadActions(base + cfg.actions);
      } catch (e) { if (stage) stage.dispose(); stage = null; }
      if (this.dead) { if (stage) stage.dispose(); return; }
      this.stage = stage;
      const seen = this.all.slice(0, this.level).reverse().concat(this.all.slice(this.level)).flatMap(d => d.cast.map(c => c.who)), queue = ids.slice().sort((a, b) => seen.indexOf(a) - seen.indexOf(b));
      const one = async () => {
        for (;;) {
          const id = queue.shift(); if (!id || this.dead) return;
          try { if (!this.stage) throw new Error('flat'); await this.stage.loadPerson(id, base + cfg.crew[id].path + 'person.glb'); }
          catch (e) { try { await puppet(id, cfg.crew[id]); } catch (e2) { /* nobody for this person */ } }
          if (this.dead) return;
          this.later.delete(id); this.pending--;
          for (const deck of this.decks) for (const c of deck.cast) if (c.who === id) this.spawn(deck, c, true);
        }
      };
      await Promise.all([one(), one()]);
    }
    setLevel(n) {
      this.level = clamp(n | 0, 1, this.all.length);
      const W = this.cfg.width; let y = 0; for (const p of this.people) if (p.actor) p.actor.dispose(); this.decks = []; this.people = [];
      for (let i = this.level - 1; i >= 0; i--) {
        const d = this.all[i], hgt = d.crop[1] - d.crop[0];
        const deck = Object.assign({}, d, { y: y - d.crop[0], top: y, h: hgt, stops: d.rooms.map(r => r[0]), posts: d.cast.map(c => readPost(c.post)).filter(Boolean).map(p => p.x), people: [] });
        for (const c of d.cast) this.spawn(deck, c);
        this.decks.push(deck); y += hgt;
      }
      this.W = W; this.H = y; this.resize(); this.fit();
      this.onLevel && this.onLevel(this.level);
    }
    resize() {
      const c = this.canvas, r = c.getBoundingClientRect(), dpr = Math.min(root.devicePixelRatio || 1, 2);
      this.cw = Math.max(1, r.width); this.ch = Math.max(1, r.height); this.dpr = dpr;
      const w = Math.round(this.cw * dpr), h = Math.round(this.ch * dpr); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
      // a deck picture may be narrower than the deck (the 768 wide copy for phones): the closest view enlarges it no more than a whole one
      this.zMin = Math.min(this.cw / this.W, this.ch / this.H); this.zMax = Math.max(this.zMin * 1.01, 1.4 * Math.min(1, (this.all[0].img.naturalWidth || this.W) / this.W));
    }
    fit() { this.cam.z = this.zMin; this.clampCam(); }
    clampCam() {
      const c = this.cam; c.z = clamp(c.z, this.zMin, this.zMax);
      const vw = this.cw / c.z, vh = this.ch / c.z;
      c.x = vw >= this.W ? (this.W - vw) / 2 : clamp(c.x, 0, this.W - vw);
      c.y = vh >= this.H ? (this.H - vh) / 2 : clamp(c.y, 0, this.H - vh);
    }
    zoomAt(px, py, f) { const c = this.cam, wx = c.x + px / c.z, wy = c.y + py / c.z; c.z = clamp(c.z * f, this.zMin, this.zMax); c.x = wx - px / c.z; c.y = wy - py / c.z; this.clampCam(); }
    bind() {
      const cv = this.canvas, L = this.listeners = [], on = (e, f, tgt, opt) => { (tgt || cv).addEventListener(e, f, opt); L.push([e, f, tgt]); };
      const pos = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
      on('pointerdown', e => { cv.setPointerCapture(e.pointerId); const p = pos(e); this.pointers.set(e.pointerId, { x: p[0], y: p[1], sx: p[0], sy: p[1], t: performance.now() }); });
      on('pointermove', e => {
        const q = this.pointers.get(e.pointerId); if (!q) return; const p = pos(e), c = this.cam;
        if (this.pointers.size === 1) { c.x -= (p[0] - q.x) / c.z; c.y -= (p[1] - q.y) / c.z; this.clampCam(); }
        else if (this.pointers.size === 2) { const o = [...this.pointers.entries()].find(([id]) => id !== e.pointerId)[1], d0 = Math.hypot(q.x - o.x, q.y - o.y), d1 = Math.hypot(p[0] - o.x, p[1] - o.y); if (d0 > 4) this.zoomAt((p[0] + o.x) / 2, (p[1] + o.y) / 2, d1 / d0); }
        q.x = p[0]; q.y = p[1];
      });
      const up = e => {
        const q = this.pointers.get(e.pointerId); if (!q) return; this.pointers.delete(e.pointerId);
        if (Math.hypot(q.x - q.sx, q.y - q.sy) < 7 && performance.now() - q.t < 450) this.tap(q.x, q.y);
      };
      on('pointerup', up); on('pointercancel', e => this.pointers.delete(e.pointerId));
      on('wheel', e => { e.preventDefault(); const p = pos(e); this.zoomAt(p[0], p[1], Math.exp(-e.deltaY * 0.0016)); }, null, { passive: false });
      on('dblclick', e => { const p = pos(e); if (this.cam.z > this.zMin * 1.6) this.fit(); else this.zoomAt(p[0], p[1], 2.4); });
      if (root.ResizeObserver) { this.ro = new ResizeObserver(() => { const keep = this.cam.z <= this.zMin * 1.001; this.resize(); if (keep) this.fit(); else this.clampCam(); }); this.ro.observe(cv); }
    }
    tap(px, py) {
      const wx = this.cam.x + px / this.cam.z, wy = this.cam.y + py / this.cam.z;
      const hit = this.people.filter(p => p.hit(wx, wy)).sort((a, b) => b.z - a.z)[0];
      if (hit) { hit.rest(2.8, 'wave'); hit.w *= 0.5; hit.bubble = 3; }
    }
    frame(dt) {
      this.t += dt; const t = this.t;
      for (const d of this.decks) {
        for (const p of d.people) p.step(dt, t, this.reduced);
        // two who meet on the walkway may stop for a word
        for (let i = 0; i < d.people.length; i++) for (let j = i + 1; j < d.people.length; j++) {
          const a = d.people[i], b = d.people[j];
          if (a.state !== 'walk' || b.state !== 'walk' || a.cool || b.cool || a.leaving || b.leaving || a.dir === b.dir) continue;
          const gap = (b.x - a.x) * a.dir;
          if (gap > 0 && gap < (a.h + b.h) * 0.24 && Math.abs(a.z - b.z) < 0.4) { a.cool = b.cool = 14; if (Math.random() < 0.6) { const n = rnd(2.8, 4.6); a.rest(n, 'talk'); b.rest(n + rnd(0.2, 0.7), 'talk'); } }
        }
      }
      this.onFps && this.onFps(this.fps);
      this.render();
    }
    render() {
      const x = this.ctx, c = this.cam, s = c.z * this.dpr;
      x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, this.canvas.width, this.canvas.height);
      x.setTransform(s, 0, 0, s, -c.x * s, -c.y * s); x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high';
      const v0 = c.y, v1 = c.y + this.ch / c.z;
      for (const d of this.decks) {
        if (d.top + d.h < v0 || d.top > v1) continue;
        const ps = (d.img.naturalWidth || this.W) / this.W;   // picture pixels per deck pixel: 1, or 0.5 for the 768 wide copy
        x.drawImage(d.img, 0, d.crop[0] * ps, this.W * ps, d.h * ps, 0, d.top, this.W, d.h);
        x.save(); x.beginPath(); x.rect(0, d.top, this.W, d.h); x.clip();
        for (const p of d.people.slice().sort((a, b) => a.z - b.z)) p.draw(x, s);
        x.restore();
      }
      // the real figures: one picture of them all, laid over the floors and under the names
      if (this.stage) { x.save(); x.setTransform(1, 0, 0, 1, 0, 0); x.drawImage(this.stage.render(this.cw, this.ch, this.dpr, c), 0, 0, this.canvas.width, this.canvas.height); x.restore(); }
      if (this.labels) for (const d of this.decks) if (!(d.top + d.h < v0 || d.top > v1)) this.signs(x, d, c.z);
      for (const p of this.people) if (p.bubble > 0 && p.state !== 'away') this.say(x, p, c.z);
    }
    // keep: the plate is held inside what the canvas shows (a greeting is never cut by the edge)
    plate(x, text, cx, cy, size, fg, bg, edge, keep) {
      x.font = `600 ${size}px ${this.font}`; x.textBaseline = 'middle'; x.textAlign = 'center';
      const w = x.measureText(text).width + size * 1.3, h = size * 1.75, r = h * 0.28;
      if (keep) { const c = this.cam, g = 4 / c.z, x0 = c.x + w / 2 + g, x1 = c.x + this.cw / c.z - w / 2 - g; if (x1 >= x0) cx = clamp(cx, x0, x1); cy = Math.max(cy, c.y + h / 2 + g); }
      x.beginPath(); x.roundRect(cx - w / 2, cy - h / 2, w, h, r); x.fillStyle = bg; x.fill(); if (edge) { x.lineWidth = Math.max(1, size * 0.07); x.strokeStyle = edge; x.stroke(); }
      x.fillStyle = fg; x.fillText(text, cx, cy + size * 0.04);
    }
    signs(x, d, zoom) {
      const lo = this.text, m = METAL[d.tone] || METAL.silver, size = clamp(Math.max(11, lo) / zoom, 13, 30);
      if (size * zoom >= (lo ? lo - 0.01 : 7.5)) for (const r of d.rooms) if (r[1]) this.plate(x, r[1].toUpperCase(), r[0], d.y + d.signY, size, '#e9eef5', 'rgba(14,19,29,0.82)', 'rgba(255,255,255,0.14)');
      const ts = clamp(Math.max(12, lo) / zoom, 15, 34); if (ts * zoom < lo - 0.01) return; x.save(); x.textAlign = 'left';
      x.font = `700 ${ts}px ${this.font}`; const text = d.name.toUpperCase(), w = x.measureText(text).width + ts * 1.5, h = ts * 1.8, px = clamp(this.cam.x + 10 / zoom, 14, Math.max(14, this.W - w - 14)), py = d.top + d.h - h - 10;   // the floor's name stays in sight while the view is moved sideways
      x.beginPath(); x.roundRect(px, py, w, h, h * 0.25); x.fillStyle = m[1]; x.fill(); x.lineWidth = Math.max(1.2, ts * 0.09); x.strokeStyle = m[0]; x.stroke();
      x.fillStyle = m[0]; x.textBaseline = 'middle'; x.fillText(text, px + ts * 0.75, py + h / 2 + ts * 0.04); x.restore();
    }
    say(x, p, zoom) {
      const size = this.text ? Math.max(14, Math.max(12, this.text) / zoom) : clamp(12 / zoom, 14, 30), a = clamp(p.bubble / 0.35, 0, 1);   // a greeting is read at any distance
      x.save(); x.globalAlpha = a; this.plate(x, p.role, p.x, p.deck.y + p.ground + p.sink - p.h * 1.12, size, '#10151f', 'rgba(244,247,251,0.96)', null, true); x.restore();
    }
  }
  InteriorView.Puppet = Puppet; InteriorView.Person = Person; InteriorView.Person3D = Person3D; InteriorView.curves = { HIP, KNEE, ANKLE };
  root.InteriorView = InteriorView;
})(typeof window !== 'undefined' ? window : globalThis);
