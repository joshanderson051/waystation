/* engine/folk.js: the people who come off the ships, as photographs of their models (Build the Ages' tools/town-3d,
   the same models as Look inside). window.TOWN3D (js/town3d-data.js, written by tools/town3d-art.js) gives a sheet
   per person: a row for each of sixteen headings, the stride across it and one standing picture at its end, taken
   under the map's own lens. This is the part of Build the Ages' engine/town.js that its dock crews use (figure, pose,
   yawOf, frameOf, turn, pace); Port Solace has no streets to walk, so nothing else of it comes along.
   Without TOWN3D, or for a part nobody is cast in (an alien trader, the loader), traffic.js keeps the painted sheets. */
'use strict';
const EngineFolk = (() => {
  const ST = EngineStage, CELL = ST.CELL, ISO = ST.ISO;
  const T3 = typeof TOWN3D !== 'undefined' ? TOWN3D : null;
  const FIG = T3 && T3.grid && T3.people && Object.keys(T3.people).length ? T3.grid : null;
  // a phone takes the lighter sheets (three quarters of the size)
  const PHONE = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 760;
  const K = FIG && PHONE && FIG.small ? FIG.small : 1;
  const FW = FIG ? Math.round(FIG.cell[0] * K) : 0, FH = FIG ? Math.round(FIG.cell[1] * K) : 0;
  const H = 0.4;                                                    // a person's height in cells, as the painted crews
  const UNIT = FIG ? H * CELL / (1.7 * Math.cos(FIG.tilt * Math.PI / 180)) : 0;   // world px to a model unit (a body is 1.7 tall)
  const TURN = 6.5, PACE = 0.32 * CELL;                             // radians a second in a turn; a walking pace
  const STEP = FIG ? Math.PI * 2 / FIG.dirs : 1;
  const asked = new Set();
  const ART = () => (typeof ARTPACK !== 'undefined' && ARTPACK.base) || 'assets/art/';   // where the art pack is (a dev page sets ../)
  // Who plays a part: one of the people cast for it (TOWN3D.roles), the same one for the same seed; null when nobody is.
  function figure(role, seed) {
    if (!FIG) return null;
    const cast = ((T3.roles || {})[role] || []).filter(id => T3.people[id]);
    if (!cast.length) return null;
    const id = cast[Math.floor((seed == null ? Math.random() : seed) * cast.length) % cast.length];
    const url = ART() + 'town/people/' + id + (K !== 1 ? '-s' : '') + '.webp';
    if (!asked.has(url)) { asked.add(url); ST.assets.soon(url); }   // soon: not ahead of the title's pictures
    return { model: id, url, stride: (T3.people[id].stride || 0.9) * 1.7 * UNIT };   // world px of ground to one whole stride
  }
  // The heading of a step across the screen as the model's yaw: 0 comes down the screen, a quarter turn goes right.
  const yawOf = (dx, dy) => Math.atan2(dx, dy / ISO.RATIO);
  // A person's picture on a sprite (false while the sheet is still coming): yaw picks the row, col a frame of the
  // stride or -1 for standing.
  function pose(sp, info, yaw, col) {
    const row = ((Math.round(yaw / STEP) % FIG.dirs) + FIG.dirs) % FIG.dirs;
    const tex = ST.assets.frame(info.url, (col < 0 ? FIG.walk : col) * FW, row * FH, FW, FH);
    if (!tex) return false;
    sp.texture = tex; sp.anchor.set(0.5, FIG.foot); sp.scale.set(UNIT * FIG.span / FW);
    return true;
  }
  const frameOf = (gone, info) => Math.floor((gone / info.stride) % 1 * FIG.walk);
  return { figure, pose, yawOf, frameOf, get models() { return !!FIG; }, turn: TURN, pace: PACE, height: H };
})();
