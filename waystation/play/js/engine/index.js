// ============================================================
// PORT SOLACE v2 — engine/index.js (Engineer E)
// The Engine facade (DESIGN2.md 0.3): init, setSector, setPaused, resize,
// placing / selected / hover, camera, cellAt / cellToScreen, events,
// fx, thumbnail, perf. Wires the engine modules into one frame loop and
// subscribes to the Sim bus (0.6). The engine never mutates Sim or Meta.
//
// Additions beyond 0.3 (marked): Engine.emit (used by fx for
// 'fx-arrive'), Engine.perf.setTier(t|null) (harness / settings
// override), Engine.ready, the 'fx-arrive' event, the A1.2
// 'plot-click' {r, c, ring} event for unclaimed cells, Engine.livery
// (A5: the active livery definition; the engine rebakes on the Sim bus
// event `livery {id}`), and for A6 Engine.loading, Engine.art,
// Engine.cellBounds and the 'loading' event when the preload completes.
// Classic script: exports the global `Engine`.
// ============================================================
'use strict';

const Engine = (() => {
  const U = EngineUtil, ST = EngineStage, CAM = EngineCamera;
  const listeners = new Map();
  const S = { ready: false, sector: null, initPromise: null };

  // ---------------------------------------------------------------- events
  function on(evt, fn) { if (!listeners.has(evt)) listeners.set(evt, []); listeners.get(evt).push(fn); }
  function off(evt, fn) { const l = listeners.get(evt); if (!l) return; const i = l.indexOf(fn); if (i >= 0) l.splice(i, 1); }
  function emit(evt, data) {
    const l = listeners.get(evt); if (!l) return;
    for (const fn of l.slice()) { try { fn(data); } catch (e) { ST.reportError('event ' + evt, e); } }
  }

  // ---------------------------------------------------------------- init
  async function init(hostEl) {
    if (S.initPromise) return S.initPromise;
    S.initPromise = (async () => {
      await ST.init(hostEl);
      CAM.init();
      EngineSpace.init();
      EngineWorld.init();
      EngineTraffic.init();
      EngineFX.init();
      EnginePost.init();
      EngineInput.init(emit);
      // frame order: camera -> space -> world -> traffic -> fx -> post -> input (hover uses the final camera)
      ST.onFrame(dt => CAM.update(dt));
      ST.onFrame(dt => EngineSpace.update(dt));
      ST.onFrame(dt => EngineWorld.update(dt));
      // the resort wing (engine/resort.js, RESORT.md) arrives after the title is up (main.js), so it is looked for each frame   /*rs:wing*/
      let resortUp = false;
      ST.onFrame(dt => { if (typeof EngineResort === 'undefined') return; if (!resortUp) { resortUp = true; EngineResort.init(); } EngineResort.update(dt); });
      let specialtyUp = false;   // the sector specialties' works (engine/specialty.js, loaded after the title like the resort)
      ST.onFrame(dt => { if (typeof EngineSpecialty === 'undefined') return; if (!specialtyUp) { specialtyUp = true; EngineSpecialty.init(); } EngineSpecialty.update(dt); });
      ST.onFrame(dt => EngineTraffic.update(dt));
      // theme packs: engine/dress.js arrives after the title is up (main.js loadPacks), so it is looked for each frame
      let dressUp = false;
      ST.onFrame(dt => { if (typeof EngineDress === 'undefined') return; if (!dressUp) { dressUp = true; EngineDress.init(); } EngineDress.update(dt); });
      ST.onFrame(dt => EngineFX.update(dt));
      ST.onFrame(dt => EnginePost.update(dt));
      ST.onFrame(dt => EngineInput.update(dt));
      CAM.onChange(ev => emit('camera', ev));
      subscribeSim();
      const s = (typeof Sim !== 'undefined' && Sim) ? Sim.state : null;
      setSector((s && s.sector) || 'home', s);
      preloadArt();
      S.ready = true;
    })();
    return S.initPromise;
  }

  // A6: preload of the renders the first screen needs; progress is Engine.loading, and the title's Commission button
  // waits for it. That is the picture of every module that stands in any of the player's sectors and, once a station
  // has more than its hub (or a ship in port), the people sheets: a new station shows one module and nobody yet. The
  // sector's painted sky counts too (space.js asks for it through `preload`). Everything else follows in the background
  // as soon as those are in (ST.assets.later): the other modules, and the gangway picture, which no layer draws here
  // (the gangway is the corridor tube). A layer that needs a picture sooner asks for it itself. Ships load lazily per
  // class on first spawn (traffic.js). Not awaited: the procedural bake draws until each texture arrives.
  function preloadArt() {
    const A = ST.assets;
    if (!A.active) return;
    const standing = new Set(), states = [];
    const now = (typeof Sim !== 'undefined' && Sim && Sim.state) || null;
    if (now) states.push(now);
    try { const p = typeof Meta !== 'undefined' && Meta && Meta.profile; if (p && p.sectors) for (const k in p.sectors) if (p.sectors[k] && p.sectors[k] !== now) states.push(p.sectors[k]); } catch (e) { /* the active station is enough */ }
    let ships = 0, known = !!now;
    for (const st of states) {
      if (!st || !Array.isArray(st.grid)) { known = false; continue; }
      for (const row of st.grid) for (const cell of row || []) if (cell && cell.id) standing.add(cell.id);
      ships += (st.ships || []).length;
    }
    const fresh = known && standing.size <= 1 && ships === 0;   // a station that has only its hub and no ship yet
    const first = [], rest = [];
    for (const id of (A.ids('modules') || [])) if (!id.includes('@') && !id.startsWith('spec_')) (!known || standing.has(id) ? first : rest).push(A.url('modules', id, 512));   /*lv:preload*/ // level, specialty and resort pictures load when a building needs them
    const people = [];
    for (const id of ['crew', 'officer', 'dockworker', 'passenger_a', 'passenger_b', 'security', 'trader_alien']) { const sh = A.sheet(id); if (sh) people.push(sh.url); }
    (fresh ? rest : first).push(...people);
    rest.push(A.url('props', 'gangway', 256));
    A.preload(first).then(() => emit('loading', A.loading));
    A.later(rest);
  }

  function subscribeSim() {
    if (typeof Sim === 'undefined' || !Sim || typeof Sim.on !== 'function') return;
    Sim.on('change', () => EngineWorld.rebuild());
    Sim.on('built', d => EngineWorld.onBuilt(d));
    Sim.on('demolished', d => EngineWorld.onDemolished(d));
    Sim.on('dock', ship => EngineTraffic.onDock(ship));
    Sim.on('depart', ship => EngineTraffic.onDepart(ship));
    Sim.on('spawn', ship => EngineTraffic.onSpawn(ship));
    Sim.on('levelup', () => EngineFX.facade.levelUp());
    Sim.on('collect', d => { if (d && d.r != null) EngineFX.facade.pulse(d.r, d.c, U.pal('amber')); });
    Sim.on('build-done', d => EngineWorld.onBuildDone(d));
    Sim.on('upgrade', d => EngineWorld.onUpgrade(d));
    Sim.on('hopper', d => EngineWorld.onHopper(d));
    Sim.on('plot', d => EngineWorld.onPlot(d));            // A1.2: {state:'start'|'done'|'skip', ring, bounds}
    Sim.on('sector', d => { if (d && d.state === 'switched') { const s = Sim.state; setSector((s && s.sector) || d.id || 'home', s); } });
    Sim.on('livery', d => EngineWorld.setLivery(d && d.id));   // A5: Meta.setLivery (or the harness) changed the livery: rebake strips, seams, hub
  }

  // ---------------------------------------------------------------- facade
  // sectorDef: a SECTORS entry or its id; state: that sector's station state (Sim.state shape).
  function setSector(sectorDef, state) {
    S.sector = sectorDef;
    EngineWorld.rebuild();
    EngineSpace.setTheme(sectorDef || (state && state.sector) || 'home');
    CAM.snapFit();
    EngineSpace.setStation();
    EngineFX.clear();
  }
  function setPaused(b) { ST.paused = !!b; }
  function resize() { ST.resize(); }
  function cellAt(sx, sy) { const w = CAM.screenToWorld(sx, sy); return EngineWorld.cellAt(w.x, w.y); }
  function cellToScreen(r, c) { const p = EngineWorld.cellCentre(r, c); return CAM.worldToScreen(p.x, p.y); }
  // addition (A6): the screen rect of what a cell shows (the render's box, 1.22 cells wide and rising into the
  // cell above, or the cell itself before the pack is in), for DOM tooltips that should clear the miniature
  function cellBounds(r, c) {
    const b = EngineWorld.cellBounds(r, c), a = CAM.worldToScreen(b.x, b.y), z = CAM.zoom;
    return { x: a.x, y: a.y, width: b.width * z, height: b.height * z };
  }
  function thumbnail(state, w, h) { return EngineWorld.thumbnail(state, w, h); }

  const perf = {
    get fps() { return Math.round(ST.fps); },
    get tier() { return ST.tier; },
    setTier(t) { ST.setTier(t); },                      // addition: explicit override, null = automatic
    get frameMs() { return +ST.frameMs.toFixed(2); },  // addition: CPU ms per frame (updates + render submission)
    get bloom() { return EnginePost.bloomActive; },
    get particles() { return EngineFX.count; },
  };

  return {
    init, setSector, setPaused, resize,
    get placing() { return EngineWorld.placing; },
    set placing(v) { EngineWorld.placing = v; },          // body[data-placing] stays with UI/main (0.7)
    get selected() { return EngineWorld.selected; },
    set selected(v) { EngineWorld.selected = v; },
    get hover() { return EngineWorld.hover; },
    get camera() { return CAM.facade; },
    cellAt, cellToScreen, cellBounds,
    on, off, emit,                                        // emit is an addition (fx uses it for 'fx-arrive' and 'loading')
    get fx() { return EngineFX.facade; },
    thumbnail,
    perf,
    get loading() { return ST.assets.loading; },         // A6: {done, total, pct} of the init preload (100 without the pack)
    get art() { return { active: ST.assets.active, ready: EngineWorld.artReady }; },   // addition (A6)
    get ready() { return S.ready; },                      // addition
    get sector() { return S.sector; },                    // addition
    get livery() { return EngineWorld.livery; },          // addition (A5): the active livery definition
  };
})();
