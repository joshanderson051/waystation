// ============================================================
// PORT SOLACE v2 — ui/interiors.js
// "Look inside": the cutaway of a module's interior in a sheet, one photographed deck for each level the module has
// reached, with the people who work there walking it. Opened from the Station panel's selected module (panels.js).
//
// Two files do the work and neither loads with the page:
//   js/interiors-data.js     window.INTERIORS { width, small, buildings: { <module id>: { name, decks } }, crew: { <id>: rig } },
//                            written by tools/interior-art.js. Fetched the first time a module is selected (has()).
//   js/ui/interior-view.js   window.InteriorView, the animation: a plain 2D canvas with its own frame loop. Fetched the
//                            first time a sheet opens. Its pictures never pass through the engine's texture cache.
// A third is asked for by the viewer itself, and only when a person on show has a model ("model": true in their rig):
//   js/ui/interior-3d.js     window.Interior3D, the people as real three-dimensional figures (three.js). Build the Ages'
//                            built file, copied unchanged (its source is there: tools/interior-3d). Each such person's
//                            crew/<person id>/person.glb and the shared crew/actions.glb arrive after the rooms have
//                            opened. Anyone without a model, and everyone where WebGL is missing, is the jointed puppet.
// Everything here is read from the data file: a module gets its button the day the tool is run with its pictures.
//
// Exports (global): Interiors { has(moduleId), open(moduleId, level, name, then), roomOf(a), button(a, level), clicked(event), close(), view }
// ============================================================
'use strict';

const Interiors = {
  DATA_SRC: 'js/interiors-data.js',
  VIEW_SRC: 'js/ui/interior-view.js',
  LIB3D_SRC: 'js/ui/interior-3d.js',   // the people as real figures (three.js); asked for only where a person has a model
  ART: 'assets/art/',          // decks under interiors/<module id>/, people under crew/<person id>/
  TEXT_PX: 12,                 // no label on the canvas is drawn smaller than this on screen
  view: null,                  // the running InteriorView; null while its pictures load and after the sheet closes
  _run: null,                  // the open sheet: { id, level, canvas, view, hug, box, low }
  _scripts: {},                // src -> Promise, so each file is asked for once
  _failedAt: 0,

  _script(src) {
    if (!this._scripts[src]) this._scripts[src] = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src; s.async = true;
      s.onload = () => resolve();
      s.onerror = () => { s.remove(); delete this._scripts[src]; reject(new Error('could not load ' + src)); };
      document.head.appendChild(s);
    });
    return this._scripts[src];
  },
  data() { return typeof window.INTERIORS === 'object' && window.INTERIORS && window.INTERIORS.buildings ? window.INTERIORS : null; },

  // Is there an interior to show for this module? The first question fetches the data file and answers no; the panel
  // is redrawn when the file is in, and the answer is then a lookup. A fetch that failed is tried again after half a minute.
  has(id) {
    const d = this.data();
    if (d) { const b = d.buildings[id] || (d.rooms && d.rooms[id]); return !!b && !!b.d || !!(b && Array.isArray(b.decks) && b.decks.length); }
    if (!this._scripts[this.DATA_SRC] && Date.now() - this._failedAt > 30000) {
      this._script(this.DATA_SRC).then(() => { if (typeof UI !== 'undefined' && UI && UI.started) UI.refresh(); if (typeof FortEditor !== 'undefined' && FortEditor.state.view) FortEditor.refresh(); }, () => { this._failedAt = Date.now(); });
    }
    return false;
  },

  // A resort venue or a specialty part { id, art, like, name }: its own room (spec_<id>) once the set has one, until then
  // the room of the module it is modelled on. '' when there is neither.
  roomOf(a) { return ['spec_' + a.id, a.like || a.art].find(id => this.has(id)) || ''; },
  // A room spec_<id> is made of floors of the world's other buildings (and any photographed for it), chosen for it and shown
  // under its own floor names, lines, signs and people (the data's "rooms": tools/interior-borrow.mjs in Build the Ages).
  _borrowed(D, id) {
    const R = D.rooms[id], turn = { s: 0, g: 0 };
    // the next in the list who is not on this floor yet; null when all of them are
    const next = (k, taken) => { const l = R[k], n = l.length; for (let i = 0; i < n; i++) { const p = l[(turn[k] + i) % n]; if (!taken.has(p[0])) { turn[k] += i + 1; taken.add(p[0]); return p; } } return null; };
    return { folk: R.g.concat(R.s).map(([who, role]) => ({ who, role })), decks: R.d.map((at, i) => {
      const [b, k] = at.split('/'), d = D.buildings[b].decks[k], signs = (R.r && R.r[i]) || [], taken = new Set();
      return Object.assign({}, d, { tone: ['bronze', 'silver', 'gold'][i], name: `Level ${i + 1} · ${R.n[i]}`, text: R.t[i], rooms: d.rooms.map(([x, n], j) => [x, signs[j] === '-' ? '' : signs[j] || n]),
        // who works at a post is staff, who walks about is a guest; with more posts than staff a guest walks about instead
        cast: d.cast.map(c => { const at = c.post && next('s', taken), p = at || next('g', taken); return p && Object.assign({ who: p[0], role: p[1] }, at ? { post: c.post } : null); }).filter(Boolean) });
    }) };
  },
  // Somebody always walks about: a floor whose people all keep to a post gets one more, out of the building's own. Above
  // level 3 the rooms stay and the place gets busier: one more for every two levels, two on a light view.
  _busier(b, shown, full, light) {
    const out = b.decks.slice(0, shown).map(d => Object.assign({}, d, { cast: (d.cast || []).slice() })), folk = b.folk || b.decks.flatMap(d => (d.cast || []).filter(Boolean));
    const add = d => { const free = folk.filter(a => !d.cast.some(b => b && b.who === a.who)), c = free.find(a => !a.post) || free[0]; if (c) d.cast.push({ who: c.who, role: c.role }); };
    for (const d of out) if (d.cast.length && d.cast.every(c => c && c.post)) add(d);
    for (let i = 0, n = Math.min(light ? 2 : 4, Math.ceil((full - 3) / 2)); i < n; i++) add(out[i % out.length]);
    return out;
  },
  // The Look inside button on such a building's card, once it stands (ui/tourism.js, ui/specialty.js); open() by clicked()
  button(a, lvl) {
    if (lvl < 1 || (typeof Ladder !== 'undefined' && Ladder.on && !Ladder.ok('interiors'))) return '';
    const id = this.roomOf(a);
    return id ? `<button type="button" class="btn" data-look="${esc(id)}" data-lvl="${lvl}" data-name="${esc(a.name)}">${icon('eye', 14)}<span>Look inside</span></button>` : '';
  },
  clicked(e) { const b = e.target.closest('button[data-look]'); if (!b) return false; this.open(b.dataset.look, +b.dataset.lvl, b.dataset.name); return true; },

  // "Deck 2 · Surgery" -> "Surgery"
  _what(deck) { return String((deck && deck.name) || '').replace(/^\s*(?:level|deck)\s*\d+\s*[·:.–—-]\s*/i, ''); },

  // Opens the sheet for a module at its level (1 to 3): level 1 shows deck 1, level 2 decks 1 and 2, level 3 all three.
  // `name` is the title when the room is borrowed or belongs to a venue (button above); otherwise the module's own name.
  // `then` is called once the sheet has closed (the fort editor, whose place the sheet takes, comes back then).
  open(id, level, name, then) {
    if (!this.has(id) || typeof Overlays === 'undefined') return false;
    const D = this.data(), b = D.rooms && D.rooms[id] ? this._borrowed(D, id) : D.buildings[id], max = b.decks.length;
    const full = Math.max(1, level | 0 || 1); level = Math.min(3, full);   // above level 3 (GRADES) the rooms are level 3's
    const shown = Math.min(level, max);
    const phone = typeof UI !== 'undefined' && !!UI && !!UI.phone;
    // the game's Effects tier (Settings, or the engine's own measure of this device): on Low the view is lighter too
    const low = typeof Engine !== 'undefined' && !!Engine && !!Engine.perf && Engine.perf.tier === 0;
    const small = phone || low || Math.min(window.innerWidth, window.innerHeight) < 600;
    const decks = this._busier(b, shown, full, small);
    name = name || (typeof MODULES !== 'undefined' && MODULES[id] && MODULES[id].name) || b.name || id;
    const W = D.width || 1536, H = decks[0].crop[1] - decks[0].crop[0];   // the stage: one deck high at every level (see frame below)

    const legend = decks.map(d => { const n = `<span class="iv-deck" data-tone="${esc(d.tone || 'silver')}">${esc(d.name)}</span>`; return d.text ? `<div class="iv-floor">${n}<span class="iv-line">${esc(d.text)}</span></div>` : n; }).join('');
    const next = b.decks[shown] && level < 3 ? `<p class="iv-next">Level ${level + 1} adds: ${esc(this._what(b.decks[shown]))}</p>` : '';
    const hint = phone
      ? (shown > 1 ? '<span><b>Drag</b> for every level</span>' : '<span><b>Drag</b> to move</span>') + '<span><b>Pinch</b> to zoom</span><span><b>Tap</b> a person</span>'
      : (shown > 1 ? '<span><b>Drag</b> for every level</span><span><b>Scroll</b> to zoom</span><span><b>Double-click</b> for the whole module</span>' : '<span><b>Drag</b> to move</span><span><b>Scroll</b> to zoom</span><span><b>Double-click</b> to jump in and back</span>') + '<span><b>Click a person</b> to greet them</span>';
    const html = `<div class="iv" data-module="${esc(id)}" data-level="${level}">` +
      `<div class="sheet-kicker">Interior</div>` +
      `<h2 class="sheet-title iv-title"><span>${esc(name)}</span>${typeof lvlTicks === 'function' ? lvlTicks(full) : ''}</h2>` +
      `<div class="iv-stage" style="aspect-ratio:${W} / ${H}"><canvas class="iv-canvas" role="img" aria-label="${esc(`Cutaway of the ${name}: people walking its ${shown === 1 ? 'deck' : shown + ' decks'}`)}"></canvas>` +
      `<div class="iv-wait" role="status">Opening the interior</div></div>` +
      `<div class="iv-decks">${legend}</div>${next}<p class="iv-hint">${hint}</p></div>`;

    this.close();   // one view at a time; a sheet that replaces this one is caught in the frame callback below
    const run = { id, level, canvas: null, view: null };
    Overlays.sheet({ id: 'interior', hue: 'ice', wide: true, html, actions: [{ id: 'close', label: 'Close', ghost: true }], onClose: () => { this._end(run); if (typeof then === 'function') then(); } });
    const box = document.querySelector('#sheet .sheet-box[data-sheet="interior"]'), canvas = box && box.querySelector('.iv-canvas');
    if (!canvas) return false;   // a notice that must be answered held the sheet back
    box.scrollTop = 0;
    run.canvas = canvas; this._run = run;

    const suffix = small ? `-${D.small || 768}` : '', crew = {};
    const cfg = {
      base: this.ART, width: W, crew, lib3d: this.LIB3D_SRC, actions: 'crew/actions.glb',
      decks: decks.map(d => Object.assign({}, d, { src: `interiors/${d.src}${suffix}.webp`, gloss: low ? 0 : d.gloss, cast: (d.cast || []).filter(c => c && D.crew[c.who]) })),
    };
    for (const d of cfg.decks) for (const c of d.cast) crew[c.who] = { path: `crew/${c.who}/`, rig: D.crew[c.who] };   // only the people this module casts
    const font = (getComputedStyle(document.documentElement).getPropertyValue('--font-cond') || '').trim() || '"Barlow Condensed", "Arial Narrow", sans-serif';
    const wait = box.querySelector('.iv-wait');
    // The view measures its canvas when it is made, and the sheet may still be arriving (it grows from 97% of its size):
    // once the sheet is still the view measures again.
    // The stage has one shape at every level: as wide as the sheet and as tall as one floor, so the sheet keeps its size
    // from level to level. Level 1 fills it exactly. Two or three floors whole would stand small between dark bands, so
    // the view opens at the stage's full width on the top floor (the newest), a drag shows the floors below it, and a
    // double-click or a pinch gives the whole stack. Where the stage is far lower than a floor (a phone held sideways, a
    // low window) it opens on the top floor's walk with the people on it, head to foot (band).
    const upper = decks[shown - 1], bandTop = Math.max(upper.crop[0], upper.far - upper.hFar * 1.08), band = { y: bandTop - upper.crop[0], h: upper.crop[1] - bandTop };   // down to the deck's lower edge, where its name plate is
    const frame = view => {
      view.resize(); view.fit();
      const z = view.cw / view.W;
      if (view.cam.z < z * 0.97) {   // the whole would not fill the stage's width
        const top = view.decks[0];   // the top floor, at the top of the stack
        view.cam.z = z; view.cam.x = 0;
        view.cam.y = view.ch / z >= top.h * 0.85 ? 0 : top.top + Math.max(0, Math.min(band.y, band.y + band.h - view.ch / z));
        view.clampCam();
      }
      run.framed = [view.cam.z, view.cam.x, view.cam.y];
    };
    // the window changed (a phone turned round): a view that showed its opening picture shows the new one, a view the
    // player had moved keeps its place
    run.hug = () => {
      const v = run.view, f = run.framed; if (!v || v.dead) return;
      const opening = !f || (Math.abs(v.cam.z - f[0]) < 1e-6 && Math.abs(v.cam.x - f[1]) < 0.5 && Math.abs(v.cam.y - f[2]) < 0.5);
      if (opening) frame(v); else { v.resize(); v.clampCam(); }
    };
    window.addEventListener('resize', run.hug); run.box = box;
    const still = Promise.all((typeof box.getAnimations === 'function' ? box.getAnimations() : []).map(a => a.finished.catch(() => { })));
    this._script(this.VIEW_SRC)
      .then(() => window.InteriorView.open(canvas, cfg, { level: shown, font, text: this.TEXT_PX, onFps: () => { if (!canvas.isConnected) this._end(run); } }))
      .then(view => {
        if (this._run !== run || !canvas.isConnected) { view.destroy(); return; }   // closed while the pictures loaded
        if (typeof Motion !== 'undefined' && Motion) view.reduced = Motion.reduced();   // the game's Motion setting wins over the system's
        frame(view);
        still.then(() => { if (run.view === view && !view.dead) frame(view); });
        run.view = this.view = view;
        if (wait) wait.remove();
      })
      .catch(() => { if (this._run === run && wait) wait.textContent = 'The interior could not be loaded. Close this and try again.'; });
    return true;
  },

  close() { if (this._run && typeof Overlays !== 'undefined' && document.body.getAttribute('data-sheet') === 'interior') Overlays.closeSheet(); else this._end(); },

  // Stops the view and lets go of everything it held: the frame loop, its listeners, the pictures, the canvas's pixels.
  _end(run) {
    const r = this._run;
    if (!r || (run && run !== r)) return;
    this._run = null; this.view = null;
    if (r.hug) { window.removeEventListener('resize', r.hug); r.hug = null; }
    if (r.box) { r.box.style.width = ''; r.box = null; }   // the sheet's box is shared: the next sheet gets its own width back
    const v = r.view;
    if (v) { v.destroy(); v.onFps = null; v.all = []; v.decks = []; v.people = []; v.puppets = {}; }
    if (r.canvas) { r.canvas.width = r.canvas.height = 0; r.canvas.remove(); }
  },
};
