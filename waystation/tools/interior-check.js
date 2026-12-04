// "Look inside" in the real game (play/index.html) through puppeteer-core and the system Chrome, on a desktop window and
// on a phone: a fresh profile, a module with an interior placed next to the hub, then for each of its three levels the
// button, the sheet, the canvas (not blank, people drawn and walking), the pictures asked for, the text sizes, a greeting,
// the ways to close it and that closing frees the view; then the frame rate, Reduced motion, the Low effects tier, a
// module with no interior, and zero console errors or failed requests as the gate (a localhost page cannot reach the
// live account service: its /presence error is left out, as in tools/phone-panels.js).
//   start the server:  MSYS_NO_PATHCONV=1 node waystation/serve.js --port 8981 --base waystation
//   run:               node tools/interior-check.js [baseUrl] [outDir] [module id] [views]
//     baseUrl default http://localhost:8981/waystation/   outDir default play/dev/shots   module default clinic
//     views default desktop,phone (1360x820 and 390x780)
// A person who has a model ("model": true in the data) is a real three-dimensional figure: the sheet is waited for
// until every model has arrived (view.pending 0), and such a person counts as drawn when their figure is on the stage.
// On the phone a tap is sent through the browser's debugging port, and with other checks running beside this one that
// road is slow at times. A finger going down and coming up sent as two messages, one after the other's answer, can
// reach the page half a second or more apart (about one tap in 14 with three checks running): then it is no tap, the
// view greets nobody and Chrome makes no click. Now and then a tap is lost whole (about one in 450). So a tap here is
// sent as one piece, down and up stamped 60 ms apart, and the page counts the presses and the lifts it is given; a tap
// it did not get whole is said so in the log and sent again, twice at most. A tap that did arrive and did nothing
// still fails its step. Someone to greet is waited for (now and then nobody stands clear of the others).
// Exits 1 when a step fails or the page logs an error.
const puppeteer = require('puppeteer-core');
const fs = require('fs'), path = require('path');
const [, , BASE = 'http://localhost:8981/waystation/', OUT = path.join(__dirname, '..', 'play', 'dev', 'shots'), MOD = 'clinic', VIEWS = 'desktop,phone'] = process.argv;
const CHROME = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find(p => fs.existsSync(p));
const PAGE = BASE + 'play/';
const ALL = { desktop: { name: 'desktop', w: 1360, h: 820, dpr: 1, mobile: false, minText: 12 }, phone: { name: 'phone', w: 390, h: 780, dpr: 2, mobile: true, minText: 11 } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
let failed = 0;
const report = {};

async function run(browser, V) {
  const steps = [], errs = [], reqs = [];
  const step = (name, ok, detail) => { steps.push({ name, ok: !!ok }); if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} [${V.name}] ${name}${detail !== undefined ? '  -> ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : ''}`); };
  const ctx = await browser.createBrowserContext(), page = await ctx.newPage();   // its own storage: one tab owns the save
  await page.setViewport({ width: V.w, height: V.h, deviceScaleFactor: V.dpr, isMobile: V.mobile, hasTouch: V.mobile });
  page.on('pageerror', e => errs.push('PAGEERROR ' + e.message));
  // the real figures are drawn with WebGL, and headless Chrome's own remarks about reading a WebGL canvas back are not the game's
  page.on('console', m => { if (m.type() === 'error' || (m.type() === 'warning' && !/GPU stall|WebGL|GroupMarkerNotSet/i.test(m.text()))) errs.push(m.type().toUpperCase() + ' ' + m.text()); });
  page.on('requestfailed', r => errs.push('REQFAIL ' + r.url() + ' ' + (r.failure() ? r.failure().errorText : '')));
  page.on('response', r => { if (r.status() >= 400) errs.push('HTTP ' + r.status() + ' ' + r.url()); });
  page.on('request', r => reqs.push(r.url().replace(PAGE, '')));
  const asked = re => reqs.filter(u => re.test(u));
  const shot = async name => { const file = path.join(OUT, `${V.name}-${name}.png`); await page.screenshot({ path: file }); return file; };
  const ev = (fn, ...args) => page.evaluate(fn, ...args);
  const settle = ms => page.evaluate(ms => new Promise(res => { const t0 = performance.now(); const f = () => (performance.now() - t0 >= ms ? res() : requestAnimationFrame(f)); requestAnimationFrame(f); }), ms);
  // a tap that follows another touch at once gets no click from Chrome (nobody taps that fast): leave a moment between them
  // tap(): one tap, and whether the page was given it (see the note on lost taps at the top)
  const tap = async (x, y) => {
    const seen = await ev(() => [window.__presses, window.__lifts]), t = Date.now() / 1000;
    await Promise.all([cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: Math.round(x), y: Math.round(y) }], timestamp: t }), cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [], timestamp: t + 0.06 })]);
    await settle(60);
    const now = await ev(() => [window.__presses, window.__lifts]), got = now[0] > seen[0] && now[1] > seen[1];
    if (!got) console.log(`     [${V.name}] a tap at ${Math.round(x)},${Math.round(y)} did not reach the page whole (presses ${now[0] - seen[0]}, lifts ${now[1] - seen[1]})`);
    return got;
  };
  const at = async (x, y) => { if (!V.mobile) return page.mouse.click(x, y); for (let n = 0; n < 3; n++) { await sleep(400); if (await tap(x, y)) return; } };
  const press = async sel => { const c = await page.$eval(sel, el => { el.scrollIntoView({ block: 'nearest' }); const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }); await at(c.x, c.y); };
  const clear = async () => { await ev(() => { if (typeof Overlays !== 'undefined' && Overlays.anyOpen()) Overlays.escModal(); }); await settle(200); };
  const cdp = await page.createCDPSession();
  const listeners = async expr => { const { result } = await cdp.send('Runtime.evaluate', { expression: expr }); const { listeners } = await cdp.send('DOMDebugger.getEventListeners', { objectId: result.objectId }); return listeners.length; };

  // ---- 1. a fresh profile, into the game
  await page.evaluateOnNewDocument(() => { window.__presses = window.__lifts = 0; window.addEventListener('pointerdown', () => { window.__presses++; }, { capture: true, passive: true }); window.addEventListener('pointerup', () => { window.__lifts++; }, { capture: true, passive: true }); });
  await page.evaluateOnNewDocument(() => { if (!sessionStorage.getItem('ivcheck')) { localStorage.clear(); localStorage.setItem('portsolace.store', JSON.stringify({ mode: 'sandbox' })); sessionStorage.setItem('ivcheck', '1'); } });
  await page.goto(PAGE, { waitUntil: 'networkidle0' });
  await page.waitForFunction(() => document.body.getAttribute('data-screen') === 'title' && typeof Engine !== 'undefined' && Engine.ready && !document.getElementById('btn-commission').disabled, { timeout: 40000 });
  await ev(() => document.fonts.ready);
  await press('#btn-commission');
  await page.waitForFunction(() => document.body.getAttribute('data-screen') !== 'title' && UI.started, { timeout: 15000 });
  await page.waitForSelector('#tour .tour-callout', { visible: true, timeout: 8000 }).catch(() => {});
  await settle(600);
  await ev(() => { if (typeof Tutorial !== 'undefined' && Tutorial.active) Tutorial.skip(); });
  await settle(900); await clear(); await clear();
  step('in the game with the tour put away, the phone layout as expected', (await ev(() => UI.phone)) === V.mobile && !(await ev(() => typeof Tutorial !== 'undefined' && Tutorial.active)));
  step('start-up asks for neither the data file, the viewer nor a picture', asked(/interiors-data|interior-view|art\/(interiors|crew)\//).length === 0 && asked(/ui\/interiors\.js/).length === 1, asked(/interior/));

  // select a cell the way a player does: a click (or a tap) on the station
  const select = async cell => {
    if (V.mobile) { await ev(() => UI.closePanel()); await settle(350); }
    await ev((r, c) => Engine.camera.focusCell(r, c, { zoom: 1.5, ms: 0 }), cell.r, cell.c); await settle(500);
    const p = await ev((r, c) => Engine.cellToScreen(r, c), cell.r, cell.c);
    await at(p.x, p.y); await settle(700);
    return ev((r, c) => { const s = Engine.selected; return UI.panel === 'station' && !!s && s.r === r && s.c === c; }, cell.r, cell.c);
  };
  const baseWin = { w: 0, d: 0 };

  // ---- 2. the first module selected (the hub) fetches the data file and nothing else
  const hub = await ev(() => ({ r: Sim.state.hub.r, c: Sim.state.hub.c }));
  step('the hub is selected by a press on the station', await select(hub));
  await page.waitForFunction(() => !!Interiors.data(), { timeout: 8000 }).catch(() => {});
  step('selecting a module fetched the data file, not the viewer or a picture', asked(/interiors-data\.js/).length === 1 && asked(/interior-view|art\/(interiors|crew)\//).length === 0, asked(/interior/));

  // ---- 3. the module beside the hub, and beside that a module with no interior (while any module is still without one)
  const cells = await ev(id => {
    const s = Sim.state, h = s.hub, out = { hub: { r: h.r, c: h.c }, name: MODULES[id] && MODULES[id].name, hubHas: Interiors.has('hub') };
    s.level = Math.max(s.level, 5); s.credits = 5e6;
    const done = (r, c) => { const cell = Sim.cellMeta(r, c); if (cell && cell.readyAt != null) { cell.readyAt = Meta.now() - 1; Meta._settleBuilds(s, Meta.now()); } };
    const bare = Object.keys(MODULES).find(k => k !== 'hub' && k !== id && !Interiors.has(k));
    for (const [what, key] of [[id, 'mod'], [bare, 'other']]) for (const [r, c] of [[h.r, h.c + 1], [h.r, h.c - 1], [h.r + 1, h.c], [h.r - 1, h.c]]) if (what && !out[key] && Sim.canPlace(what, r, c).ok && Sim.place(what, r, c)) { done(r, c); out[key] = { r, c }; }
    if (bare) out.otherName = MODULES[bare].name;
    return out;
  }, MOD);
  step(`a ${cells.name || MOD} stands beside the hub${cells.otherName ? `, and a ${cells.otherName} (no interior)` : ''}`, cells.mod && (!cells.otherName || cells.other), cells);
  await settle(600); await clear();
  const setLevel = async n => { await ev((r, c, n) => { Sim.cellMeta(r, c).lvl = n; Sim.emit('change'); UI.refresh(); }, cells.mod.r, cells.mod.c, n); await settle(300); };
  const bare = [];
  if (!cells.hubHas) bare.push(['Core Hub', cells.hub]);
  if (cells.other) bare.push([cells.otherName, cells.other]);
  if (!bare.length) console.log(`     [${V.name}] every module has an interior now: no module without the button to check`);
  for (const [what, cell] of bare) {
    await select(cell);
    const none = await ev(() => ({ btn: document.querySelectorAll('#panel [data-act="interior"], #panel .mod-look').length, hero: !!document.querySelector('#panel .mod-hero'), has: Interiors.has(Engine.selected && Sim.state.grid[Engine.selected.r][Engine.selected.c].id) }));
    step(`${what}: no interior, no button, the panel as it was`, none.btn === 0 && none.hero && none.has === false, none);
  }
  if (bare.length) await shot('no-interior');

  // ---- 4. the module itself: the button under the picture
  step(`the ${cells.name} is selected by a press on the station`, await select(cells.mod));
  await page.waitForSelector('#panel [data-act="interior"]', { visible: true, timeout: 8000 }).catch(() => {});
  const btn = await ev(() => { const b = document.querySelector('#panel [data-act="interior"]'); if (!b) return null; const r = b.getBoundingClientRect(), hero = document.querySelector('#panel .mod-hero').getBoundingClientRect(), cs = getComputedStyle(b); return { text: b.textContent.trim(), w: Math.round(r.width), h: Math.round(r.height), underHero: r.top >= hero.bottom - 1, font: parseFloat(cs.fontSize), cls: b.className, lvl: b.dataset.lvl }; });
  step('the Look inside button sits under the picture, in the panel\'s button style', btn && btn.text === 'Look inside' && btn.underHero && btn.cls === 'btn' && btn.font >= V.minText && (!V.mobile || btn.h >= 44), btn);
  await shot('panel');
  baseWin.w = await listeners('window'); baseWin.d = await listeners('document');

  // ---- 5. each level: the sheet, the canvas, the people
  const open = async () => { await press('#panel [data-act="interior"]'); await page.waitForFunction(() => Interiors.view && Interiors.view.t > 0.3 && !(Interiors.view.pending > 0), { timeout: 30000 }); };   // the rooms open first, the people's models arrive after
  const closed = () => ev(() => ({ sheet: document.body.getAttribute('data-sheet'), open: document.getElementById('sheet').classList.contains('open'), view: Interiors.view === null, run: Interiors._run === null, canvas: document.querySelectorAll('.iv-canvas').length }));
  const isClosed = c => c.sheet === null && !c.open && c.view && c.run && c.canvas === 0;
  // what the canvas shows, read from a small copy of it
  const look = () => ev(() => {
    const v = Interiors.view, N = 48, c = document.createElement('canvas'); c.width = c.height = N;
    const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(v.canvas, 0, 0, N, N);
    const d = g.getImageData(0, 0, N, N).data, seen = new Set(); let opaque = 0;
    for (let o = 0; o < d.length; o += 4) { if (d[o + 3] > 200) opaque++; seen.add((d[o] >> 4) << 8 | (d[o + 1] >> 4) << 4 | d[o + 2] >> 4); }
    return { opaque: +(opaque / (N * N)).toFixed(2), colours: seen.size, px: Array.from(d), people: v.people.map(p => ({ x: p.x, state: p.state, drawn: p.state !== 'away' && (p.actor ? p.actor.group.visible : !!p.sol) && p.alpha > 0.01, real: !!p.actor })) };
  });
  const data = await ev(id => { const b = Interiors.data().buildings[id]; return { small: Interiors.data().small, decks: b.decks.map(d => ({ src: d.src, name: d.name, cast: d.cast.map(c => c.who) })) }; }, MOD);
  let old = null;
  for (const n of [1, 2, 3]) {
    await setLevel(n);
    const k = Math.min(n, data.decks.length);   // a module may have fewer than three decks
    const before = reqs.length;
    await open();
    await settle(900);
    const info = await ev(() => {
      const v = Interiors.view, box = document.querySelector('#sheet .sheet-box'), iv = box.querySelector('.iv'), st = iv.querySelector('.iv-stage').getBoundingClientRect(), br = box.getBoundingClientRect();
      const texts = [...box.querySelectorAll('*')].filter(e => e.offsetParent !== null && [...e.childNodes].some(t => t.nodeType === 3 && t.textContent.trim())).map(e => ({ t: e.textContent.trim().slice(0, 28), px: parseFloat(getComputedStyle(e).fontSize) }));
      const small = texts.reduce((a, b) => (b.px < a.px ? b : a), { px: 99 });
      return {
        sheet: box.dataset.sheet, wide: box.classList.contains('wide'), title: iv.querySelector('.iv-title > span').textContent, lvl: (iv.querySelector('.iv-title .lvl') || {}).className,
        decks: v.decks.length, legend: [...iv.querySelectorAll('.iv-deck')].map(e => e.textContent), next: (iv.querySelector('.iv-next') || {}).textContent || '', hint: iv.querySelector('.iv-hint').textContent,
        stage: [Math.round(st.width), Math.round(st.height)], box: [Math.round(br.width), Math.round(br.height)], boxTop: Math.round(br.top), win: [innerWidth, innerHeight],
        canvas: [v.canvas.width, v.canvas.height], zoom: +v.cam.z.toFixed(3), people: v.people.length, reduced: v.reduced, text: v.text, font: v.font, picture: v.all[0].img.naturalWidth,
        sharp: (() => { const r = v.canvas.getBoundingClientRect(), d = Math.min(devicePixelRatio, 2); return Math.abs(v.canvas.width - r.width * d) <= 1 && Math.abs(v.canvas.height - r.height * d) <= 1 && Math.abs(v.cam.z - (Math.min(r.width / v.W, r.height / v.H) >= 0.97 * r.width / v.W ? Math.min(r.width / v.W, r.height / v.H) : r.width / v.W)) < 0.002; })(),   // the whole stack, or (two or three floors that would stand small) the top floor at the stage's full width
        smallest: small, pageWide: document.documentElement.scrollWidth, boxScrollW: box.scrollWidth - box.clientWidth, boxScrollH: box.scrollHeight - box.clientHeight,
        off: [...iv.querySelectorAll('*')].filter(e => { const r = e.getBoundingClientRect(); return r.width && (r.left < -1 || r.right > innerWidth + 1); }).length,
        focus: (document.activeElement && document.activeElement.textContent || '').trim(),
      };
    });
    step(`level ${n}: a wide sheet titled ${cells.name} with the level ${n} badge`, info.sheet === 'interior' && info.wide && info.title === cells.name && info.lvl === `lvl t${n}`, { title: info.title, lvl: info.lvl, box: info.box, stage: info.stage, zoom: info.zoom });
    step(`level ${n}: ${k} deck${k === 1 ? '' : 's'} shown, named in the line under the canvas`, info.decks === k && info.legend.length === k && info.legend.every((t, i) => t === data.decks[i].name), info.legend);
    const want = n < 3 && data.decks[k] ? `Level ${n + 1} adds: ${data.decks[k].name.replace(/^Deck \d+ · /, '')}` : '';
    step(`level ${n}: ${want ? 'the next level as one quiet line' : 'no next-level line at the top level'}`, info.next === want, info.next || '(none)');
    const pics = reqs.slice(before).filter(u => /art\/interiors\//.test(u)), suffix = V.mobile ? `-${data.small}` : '';
    const wantPics = data.decks.slice(0, k).map(d => `assets/art/interiors/${d.src}${suffix}.webp`), cast = new Set(data.decks.slice(0, k).flatMap(d => d.cast));
    const crewAsked = new Set(reqs.filter(u => /art\/crew\//.test(u)).map(u => u.split('/')[3]).filter(w => w !== 'actions.glb'));   // actions.glb: the standing and talking every real figure shares
    step(`level ${n}: asks for ${V.mobile ? 'the 768 wide' : 'the full'} pictures of its own decks only, and the people cast on them`, wantPics.every(u => reqs.includes(u)) && pics.every(u => wantPics.includes(u)) && info.picture === (V.mobile ? data.small : 1536) && [...crewAsked].every(w => cast.has(w)) && [...cast].every(w => crewAsked.has(w)), { pics, crew: [...crewAsked] });
    const a = await look(); await settle(2000); const b = await look();
    let moved = a.people.filter((p, i) => Math.abs(p.x - b.people[i].x) > 2).length, waited = 2;
    if (!moved) { await settle(4000); const c = await look(); moved = a.people.filter((p, i) => Math.abs(p.x - c.people[i].x) > 2).length; waited = 6; }
    const changed = a.px.reduce((k, v, i) => k + (v !== b.px[i] ? 1 : 0), 0);
    step(`level ${n}: the canvas is drawn (not blank), one canvas pixel to a screen pixel, the whole stack in view or the top floor at full width`, a.opaque > 0.25 && a.colours > 40 && info.sharp, { opaque: a.opaque, colours: a.colours, canvas: info.canvas, zoom: info.zoom });
    step(`level ${n}: people are on the decks, drawn and walking`, a.people.length > 0 && a.people.length === data.decks.slice(0, k).reduce((t, d) => t + d.cast.length, 0) && (a.people.some(p => p.drawn) || b.people.some(p => p.drawn)) && moved > 0 && changed > 0, { people: a.people.length, drawn: Math.max(a.people.filter(p => p.drawn).length, b.people.filter(p => p.drawn).length), real: a.people.filter(p => p.real).length, moved, overSeconds: waited, pixelsChanged: changed });
    step(`level ${n}: text at least ${V.minText} px, labels on the canvas never under ${info.text} px`, info.smallest.px >= V.minText && info.text >= 12 && /Barlow Condensed/.test(info.font), info.smallest);
    step(`level ${n}: the sheet fits the window, nothing runs off the side`, info.pageWide <= info.win[0] + 1 && info.boxScrollW <= 1 && info.off === 0 && info.boxTop >= 0 && info.box[1] <= info.win[1], { win: info.win, box: info.box, boxTop: info.boxTop, scrollX: info.boxScrollW, scrollY: info.boxScrollH, off: info.off });
    await shot(`level-${n}`);
    report[`${V.name} level ${n}`] = { sheet: info.box, canvas: info.stage, zoom: info.zoom, people: a.people.length };

    if (n === 3) {
      // ---- 6. the frame rate over five seconds, all three decks open
      const fps = await ev(async () => {
        const v = Interiors.view, seen = []; let frames = 0, on = true; const t0 = performance.now();
        const f = () => { if (!on) return; frames++; requestAnimationFrame(f); }; requestAnimationFrame(f);
        await new Promise(r => { const iv = setInterval(() => seen.push(v.fps), 250); setTimeout(() => { clearInterval(iv); r(); }, 5000); });
        on = false; const s = (performance.now() - t0) / 1000;
        return { viewFpsAvg: +(seen.reduce((a, b) => a + b, 0) / seen.length).toFixed(1), viewFpsMin: +Math.min(...seen).toFixed(1), framesPerSecond: +(frames / s).toFixed(1), world: Engine.perf.fps, tier: Engine.perf.tier };
      });
      step('frame rate over five seconds with the interior open', fps.viewFpsAvg >= 30, fps);
      report[`${V.name} fps`] = fps;

      // ---- 6b. the people who work here keep to their posts: over 30 seconds those with a post are within a few
      //          pixels of it (across and in depth) at least 80% of the time taken together, each one at least 40% of it
      //          (a short errand along the walk is allowed), and one behind a counter all of the time, cut at its top
      const kept = await ev(async () => {
        const v = Interiors.view, posted = v.people.filter(p => p.post), n = {}, near = {}, cut = {};
        const at = p => { const d = p.deck, P = p.post, gy = d.far + (d.near - d.far) * P.z; return Math.abs(p.x - P.x) <= 6 && Math.abs(p.ground - gy) <= 6; };
        for (let i = 0; i < 120; i++) {
          posted.forEach((p, k) => { n[k] = (n[k] || 0) + 1; if (p.state !== 'away' && at(p)) near[k] = (near[k] || 0) + 1; if (p.post.hide !== null) cut[k] = (cut[k] || 0) + (p.cut === p.deck.y + p.post.hide ? 1 : 0); });
          await new Promise(r => setTimeout(r, 250));
        }
        return { posted: posted.length, all: v.people.length, each: posted.map((p, k) => ({ role: p.role, share: +((near[k] || 0) / n[k]).toFixed(2), counter: p.post.hide !== null, cut: p.post.hide !== null ? (cut[k] || 0) / n[k] : null })) };
      });
      const want = await ev(id => Interiors.data().buildings[id].decks.slice(0, 3).reduce((t, d) => t + d.cast.filter(c => c.post).length, 0), MOD);
      const poor = kept.each.filter(e => e.share < (e.counter ? 1 : 0.4) || (e.counter && e.cut !== 1)), mean = kept.each.length ? kept.each.reduce((t, e) => t + e.share, 0) / kept.each.length : 1;
      step(`level 3: the ${kept.posted} people with a post keep within 6 px of it (80% of the time together, each 40% of it; behind a counter always, cut at its top)`, kept.posted === want && poor.length === 0 && mean >= 0.8, poor.length ? poor : { posted: kept.posted, of: kept.all, mean: +mean.toFixed(2), least: Math.min(1, ...kept.each.map(e => e.share)) });
      report[`${V.name} posts`] = { posted: kept.posted, of: kept.all };

      // ---- 7. a greeting: press a person, the role shows
      const pick = () => ev(() => {
        const v = Interiors.view, r = v.canvas.getBoundingClientRect();
        // someone standing still with nobody in front of them (the nearest person to a press is the one greeted)
        const alone = p => p.deck.people.every(q => q === p || q.state === 'away' || Math.abs(q.x - p.x) > (p.h + q.h) * 0.25);
        const p = v.people.filter(p => p.state !== 'away' && p.alpha > 0.95 && p.x > 120 && p.x < v.W - 120 && alone(p) && (y => y - p.h * 0.95 > v.cam.y && y < v.cam.y + v.ch / v.cam.z - 6)(p.deck.y + p.ground)).sort((a, b) => a.w - b.w)[0]; if (!p) return null;
        return { role: p.role, x: r.left + (p.x - v.cam.x) * v.cam.z, y: r.top + (p.deck.y + p.ground + (p.sink || 0) - p.h * 0.72 - v.cam.y) * v.cam.z };
      });
      // now and then (about one look in 150) nobody stands clear of the others at that instant: look again for up to ten seconds
      const someone = async () => { for (let n = 0; n < 40; n++) { const w = await pick(); if (w) return w; await sleep(250); } return null; };
      let who = await someone();
      if (who && !V.mobile) await page.mouse.click(who.x, who.y);
      else for (let n = 0; who && n < 3 && !(await tap(who.x, who.y)); n++) { await sleep(400); who = await someone(); }   // a lost tap: whoever stands alone now
      await settle(500);
      const hi = await ev(() => { const v = Interiors.view, p = v.people.find(p => p.bubble > 0); return p ? { role: p.role, bubble: +p.bubble.toFixed(2), gesture: p.g, labelPx: +(Math.max(14, 12 / v.cam.z) * v.cam.z).toFixed(1) } : null; });
      step('a press on a person greets them: the role label shows', who && hi && hi.role === who.role && hi.bubble > 0 && hi.gesture === 'wave' && hi.labelPx >= 11.9, hi || who);
      const g = await shot('greet');
      if (who) await page.screenshot({ path: g.replace('.png', '-close.png'), clip: { x: Math.max(0, who.x - 150), y: Math.max(0, who.y - 130), width: Math.min(300, V.w), height: 220 } });

      // ---- 8. moving about: zoom and drag stay in the sheet (the station behind does not move)
      const cam0 = await ev(() => ({ z: Interiors.view.cam.z, x: Interiors.view.cam.x, y: Interiors.view.cam.y, world: Engine.camera.zoom }));
      const mid = await ev(() => { const r = Interiors.view.canvas.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height * 0.3 }; });
      if (V.mobile) {
        const t1 = await page.touchscreen.touchStart(mid.x - 30, mid.y), t2 = await page.touchscreen.touchStart(mid.x + 30, mid.y);
        for (let i = 1; i <= 8; i++) { await t1.move(mid.x - 30 - i * 9, mid.y); await t2.move(mid.x + 30 + i * 9, mid.y); }
        await t1.end(); await t2.end();
      } else { await page.mouse.move(mid.x, mid.y); await page.mouse.wheel({ deltaY: -600 }); }
      await settle(300);
      const cam1 = await ev(() => ({ z: Interiors.view.cam.z, x: Interiors.view.cam.x, y: Interiors.view.cam.y, world: Engine.camera.zoom }));
      step(`${V.mobile ? 'a pinch' : 'the wheel'} zooms the cutaway, not the station`, cam1.z > cam0.z * 1.3 && cam1.world === cam0.world, { from: +cam0.z.toFixed(3), to: +cam1.z.toFixed(3) });
      await settle(300); await shot('zoomed');
      if (V.mobile) { const t = await page.touchscreen.touchStart(mid.x, mid.y); for (let i = 1; i <= 6; i++) await t.move(mid.x + i * 12, mid.y + i * 10); await t.end(); }
      else { await page.mouse.move(mid.x, mid.y); await page.mouse.down(); await page.mouse.move(mid.x + 80, mid.y + 60, { steps: 6 }); await page.mouse.up(); }
      await settle(200);
      const cam2 = await ev(() => ({ x: Interiors.view.cam.x, y: Interiors.view.cam.y, open: document.body.getAttribute('data-sheet') }));
      step('a drag moves the view and leaves the sheet open', (cam2.x !== cam1.x || cam2.y !== cam1.y) && cam2.open === 'interior', { dx: Math.round(cam2.x - cam1.x), dy: Math.round(cam2.y - cam1.y) });
      await ev(() => Interiors.view.fit());
    }

    // ---- 9. closing frees the view; each level closes a different way
    old = await page.evaluateHandle(() => Interiors.view);
    const how = n === 3 ? 'the Close button' : n === 2 ? (V.mobile ? 'the X' : 'Esc') : 'a press outside the sheet';
    if (n === 3) await press('#sheet [data-sheet-act="close"]');
    else if (n === 2) { if (V.mobile) await press('#sheet .sheet-close'); else await page.keyboard.press('Escape'); }
    else { const p = await ev(() => { const r = document.querySelector('#sheet .sheet-box').getBoundingClientRect(); return r.top > 30 ? { x: innerWidth / 2, y: r.top / 2 } : { x: Math.max(6, r.left / 2), y: innerHeight / 2 }; }); await at(p.x, p.y); }
    await settle(400);
    const c = await closed(), t1 = await old.evaluate(v => ({ dead: v.dead === true, t: v.t, held: v.all.length + v.decks.length + v.people.length + Object.keys(v.puppets).length }));
    await settle(400);
    const t2 = await old.evaluate(v => v.t);
    step(`level ${n}: ${how} closes it; the view is destroyed, its loop stopped, its pictures let go`, isClosed(c) && t1.dead && t2 === t1.t && t1.held === 0, Object.assign({}, c, t1));
    step(`level ${n}: the panel is still on the ${cells.name}`, await ev(() => UI.panel === 'station' && !!document.querySelector('#panel [data-act="interior"]')));
  }
  step('no listener is left on the window or the document', (await listeners('window')) === baseWin.w && (await listeners('document')) === baseWin.d, { window: baseWin.w, document: baseWin.d });

  // ---- 10. a second open works; another sheet taking its place stops it too
  await open(); await settle(600);
  const again = await ev(() => ({ t: Interiors.view.t, people: Interiors.view.people.length, dead: !!Interiors.view.dead }));
  const fresh = await page.evaluateHandle(() => Interiors.view);
  step('a second open runs a new view', again.t > 0.3 && again.people > 0 && !again.dead && !(await page.evaluate((a, b) => a === b, old, fresh)), again);
  await ev(() => Overlays.keys()); await settle(500);
  step('another sheet taking its place destroys the view', await fresh.evaluate(v => v.dead === true) && await ev(() => Interiors.view === null && document.body.getAttribute('data-sheet') === 'keys'));
  await ev(() => Overlays.closeSheet()); await settle(300);
  // closed before its pictures arrive
  const raced = await ev(async (id) => {
    const made = [], real = InteriorView.open; InteriorView.open = async (...a) => { const v = await real.apply(InteriorView, a); made.push(v); return v; };
    Interiors.open(id, 3); Overlays.closeSheet();
    await new Promise(r => setTimeout(r, 2500)); InteriorView.open = real;
    return { made: made.length, dead: made.every(v => v.dead === true), view: Interiors.view === null, canvas: document.querySelectorAll('.iv-canvas').length };
  }, MOD);
  step('closed while the pictures load: the late view is destroyed at once', raced.made === 1 && raced.dead && raced.view && raced.canvas === 0, raced);

  // ---- 11. the game's Motion and Effects settings
  await ev(() => Motion.setOverride('reduced')); await open(); await settle(400);
  const r0 = await look(); await settle(2500); const r1 = await look();
  step('Reduced motion: the people stand where they are', (await ev(() => Interiors.view.reduced)) === true && r0.people.every((p, i) => Math.abs(p.x - r1.people[i].x) < 0.5) && r0.opaque > 0.25, { people: r0.people.length });
  await ev(() => { Overlays.closeSheet(); Motion.setOverride('auto'); }); await settle(300);
  const b4 = reqs.length;
  await ev(() => document.body.setAttribute('data-perf', '0')); await settle(300); await open(); await settle(300);
  const lowPics = reqs.slice(b4).filter(u => /art\/interiors\//.test(u));
  const low = await ev(() => ({ tier: Engine.perf.tier, picture: Interiors.view.all[0].img.naturalWidth, gloss: Interiors.view.all.map(d => d.gloss) }));
  step('Effects tier Low: the 768 wide pictures, no floor reflections', low.tier === 0 && low.picture === data.small && low.gloss.every(g => g === 0) && (V.mobile || lowPics.every(u => u.includes(`-${data.small}.webp`))), low);
  await ev(() => { Overlays.closeSheet(); document.body.removeAttribute('data-perf'); }); await settle(300);
  step('closed at the end, nothing left running', isClosed(await closed()));

  // a localhost page cannot reach the live account service (/presence is refused by CORS): those three lines are not the game's
  const noise = [...new Set(errs)].filter(e => !/account\.portsolace\.com\/presence/.test(e) && e !== 'ERROR Failed to load resource: net::ERR_FAILED');
  step('no console errors, no failed requests', noise.length === 0, noise.length ? '\n      ' + noise.join('\n      ') : 'none');
  await ctx.close();
  return steps;
}

(async () => {
  if (!CHROME) { console.error('No Chrome or Edge found'); process.exit(1); }
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--hide-scrollbars', '--enable-gpu', '--ignore-gpu-blocklist', '--use-gl=angle', '--use-angle=d3d11', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
  let total = 0;
  for (const name of VIEWS.split(',')) { const V = ALL[name]; if (!V) continue; try { total += (await run(browser, V)).length; } catch (e) { failed++; console.log(`FAIL [${name}] stopped: ${(e.stack || e.message).split('\n').slice(0, 3).join(' | ')}`); } }
  await browser.close();
  console.log(`\n${total - failed} of ${total} steps ok`);
  console.log(JSON.stringify(report, null, 1));
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
