// Port Solace's battle loop (modelled on Build the Ages tools/battle-loop.mjs): the whole battle loop in the real game,
// signed out, with the real fight screen: the Battle panel -> Launch -> the fight (js/ui/battle-view.js, fetched by
// js/battle.js as a player's browser fetches it) -> the outcome card -> trophies, salvage and the log -> a replay from
// the Log. Photographs every stage and checks each step. Headless Chrome through puppeteer-core; every outside host
// (the account, store and push Workers) is mapped to nothing, so the game is signed out and plays local rivals.
//   start the server:  MSYS_NO_PATHCONV=1 node waystation/serve.js --port 8971 --base waystation
//   run:               node tools/battle-loop.js [--base http://localhost:8971/waystation/] [--view desktop,390x844,360x560]
//                      [--out <folder>] [--level 4]
// Screenshots (JPEG) go to --out (default play/dev/shots/battle), named <view>-<name>.jpg. Exits 1 when a check fails.
// The fight is played through the view's own drop / fire (what a tap calls) and, for the first units, by real taps on
// the canvas; BattleView.debug.speed runs the quiet stretches faster than life. Effects are caught by freezing the
// view's clock a moment after the core's event (view.paused), photographing, and letting it run on.
// Keep the GPU on (no --disable-gpu): without it the play page never goes network-idle.
'use strict';
const puppeteer = require('puppeteer-core');
const fs = require('fs'), path = require('path');

const argv = process.argv.slice(2), flags = {};
for (let i = 0; i < argv.length; i++) if (argv[i].startsWith('--')) { const k = argv[i].slice(2), v = argv[i + 1]; if (v === undefined || v.startsWith('--')) flags[k] = true; else { flags[k] = v; i++; } }
const BASE = String(flags.base || 'http://localhost:8971/waystation/').replace(/\/?$/, '/');
const OUT = path.resolve(flags.out || path.join(__dirname, '..', 'play', 'dev', 'shots', 'battle')), LEVEL = Number(flags.level) || 4;
const views = String(flags.view || 'desktop,390x844,360x560').split(',');
const CHROME = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome'].find(p => fs.existsSync(p));
fs.mkdirSync(OUT, { recursive: true });
const world = 'portsolace';
const game = { id: world, base: new URL(BASE).origin, play: BASE + 'play/' };

// ---- the harness (what Build the Ages keeps in tools/qa-lib.mjs, cut down to what this check uses)
const sleep = ms => new Promise(r => setTimeout(r, ms));
const BLOCKED = ['buildtheages.com', 'portsolace.com', 'stripe.com', 'workers.dev', 'github.io'];
function launch() {
  if (!CHROME) throw new Error('no Chrome found');
  const rules = BLOCKED.flatMap(h => [`MAP *.${h} ~NOTFOUND`, `MAP ${h} ~NOTFOUND`]).join(', ');
  return puppeteer.launch({ executablePath: CHROME, headless: true, protocolTimeout: 600000,
    args: ['--hide-scrollbars', '--enable-gpu', '--ignore-gpu-blocklist', '--use-gl=angle', '--use-angle=d3d11', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required', `--host-resolver-rules=${rules}`] });
}
async function openPage(browser, game, o = {}) {
  const page = await browser.newPage();
  await page.setViewport(o.viewport);
  page.setDefaultTimeout(60000);
  const errs = [];
  const blocked = u => { try { const h = new URL(u).hostname; return BLOCKED.some(b => h === b || h.endsWith('.' + b)); } catch (e) { return false; } };
  page.on('pageerror', e => errs.push('PAGEERROR ' + String(e && (e.stack || e.message) || e).split('\n').slice(0, 4).join(' | ').slice(0, 600)));
  page.on('console', m => { const u = m.location() && m.location().url; if (m.type() === 'error' && !blocked(u || '') && !/ERR_NAME_NOT_RESOLVED/.test(m.text())) errs.push('CONSOLE ' + m.text().slice(0, 300) + (u ? ' @ ' + u : '')); });
  page.on('requestfailed', r => { const t = r.failure() ? r.failure().errorText : ''; if (t !== 'net::ERR_ABORTED' && !blocked(r.url())) errs.push('REQFAIL ' + t + ' ' + r.url()); });
  page.on('response', r => { if (r.status() >= 400 && !blocked(r.url())) errs.push('HTTP ' + r.status() + ' ' + r.url()); });
  page.on('dialog', d => { errs.push(`DIALOG ${d.type()}: ${d.message().slice(0, 120)}`); d.dismiss().catch(() => {}); });
  const cdp = await page.createCDPSession();
  await cdp.send('Storage.clearDataForOrigin', { origin: game.base, storageTypes: 'local_storage,session_storage,indexeddb,service_workers,cache_storage' }).catch(() => {});
  await page.evaluateOnNewDocument(() => { try { localStorage.setItem('portsolace.store', JSON.stringify({ mode: 'sandbox' })); localStorage.setItem('bta.flags', JSON.stringify({ requireSignIn: { app: false, web: false }, push: false })); /* the sign-in gate and the notification card (js/gate.js) are off for this walk: gate.js reads this override on localhost only; the gate itself is walked by tools/signin-push-check.mjs in the buildtheages repository */ } catch (e) { /* blocked storage */ } });
  return { page, errs };
}
const waitFor = (page, fn, opts = {}, ...a) => page.waitForFunction(fn, { polling: 100, timeout: 45000, ...opts }, ...a);
const settle = (page, ms) => page.evaluate(ms => new Promise(res => setTimeout(res, ms)), ms);
const clearOverlays = page => page.evaluate(() => {
  if (typeof Overlays === 'undefined') return;
  for (let i = 0; i < 10 && Overlays.anyOpen(); i++) {
    if (Overlays._sheet) { if (Overlays._sheet.dismissible === false) { const b = document.querySelector('#sheet .sheet-actions button'); if (b) b.click(); else Overlays.closeSheet(); } else Overlays.closeSheet(); }
    else if (Overlays._modal) { const k = Overlays._modal.kind; if (k === 'event' || k === 'alert') { const b = document.querySelector('#modal-actions button'); if (b) b.click(); else Overlays.closeModal(); } else Overlays.closeModal(); }
  }
});
async function startGame(page, game) {
  await page.goto(game.play, { waitUntil: 'load', timeout: 90000 });
  await waitFor(page, () => document.body.getAttribute('data-screen') === 'title' && typeof Engine !== 'undefined' && Engine.ready && typeof UI !== 'undefined' && UI.titleReady !== false
    && (() => { const a = document.getElementById('btn-commission'), b = document.getElementById('btn-resume'); return (a && !a.disabled && a.offsetParent) || (b && b.offsetParent); })(), { timeout: 90000 });
  await sleep(400);
  const resume = await page.evaluate(() => { const b = document.getElementById('btn-resume'); return !!(b && b.offsetParent); });
  await page.$eval(resume ? '#btn-resume' : '#btn-commission', b => b.click());
  await waitFor(page, () => document.body.getAttribute('data-screen') !== 'title' && typeof UI !== 'undefined' && UI.started, { timeout: 30000 });
  await settle(page, 500);
  await waitFor(page, () => typeof Tutorial === 'undefined' || Tutorial.active || Tutorial.done || !!Sim.totals().counts.dock || Sim.state.stats.shipsServed > 0, { timeout: 6000 }).catch(() => {});
  await page.evaluate(() => { if (typeof Tutorial !== 'undefined') { if (Tutorial.active) Tutorial.skip(); else if (!Tutorial.done) Tutorial.markDone(); } });
  await settle(page, 900);
  await clearOverlays(page);
  await page.evaluate(() => { if (Engine.placing) UI.place(null); UI.closePanel(); });
  await settle(page, 200);
}
const viewport = v => { if (v === 'desktop') return { width: 1440, height: 900, deviceScaleFactor: 1 }; const [w, h] = v.split('x').map(Number); return { width: w, height: h, deviceScaleFactor: 2, isMobile: true, hasTouch: true }; };
let failed = 0;

// ---- functions that run in the page
function growTown(level) {
  const s = Sim.state; s.credits = 5e7; s.rep = Math.max(s.rep, 5); Meta._syncWallet();
  const finish = () => { for (const k in s.cells) { const c = s.cells[k]; c.readyAt = null; delete c.totalMs; delete c.startedAt; delete c.up; } Sim.recomputeLevel(); };
  for (let n = 0; n < 200 && Battle.levelOf() < level; n++) {
    const ids = Object.keys(MODULES).filter(id => id !== 'hub' && Sim.tierUnlocked(MODULES[id].tier));
    let done = false;
    for (let i = 0; i < ids.length && !done; i++) { const id = ids[(n + i) % ids.length]; for (let r = s.plot.r0; r <= s.plot.r1 && !done; r++) for (let c = s.plot.c0; c <= s.plot.c1 && !done; c++) if (Sim.canPlace(id, r, c).ok) done = Sim.place(id, r, c); }
    if (!done) { const ring = s.plot.ring; s.plot = Sim.plotAt(s, ring + 1); if (s.plot.ring === ring) break; Sim.emit('plot', { state: 'done', ring: s.plot.ring, bounds: s.plot, sector: s.sector }); }
    finish();
  }
  finish(); Meta.tick(); Sim.emit('change');
  return { level: s.level, base: Battle.levelOf(), unlocked: Battle.unlocked(), buildings: Sim.cells().length };
}
function fullArmy() {
  const b = Meta.profile.battle, L = Battle.townLevel(), cap = BattleCore.rules.unitLevelCap[L - 1], want = L >= 4 ? { shield: 2, healer: 1, cavalry: 1, breaker: 2, line: 12, ranged: 12, raider: 3 } : { shield: 2, healer: 1, breaker: 2, line: 9, ranged: 9 };
  b.army = {}; let left = Battle.armyCap();
  for (const k of Object.keys(want)) { const sp = BattleCore.ROLES[k].space, n = Math.min(want[k], Math.floor(left / sp)); if (n > 0) { b.army[k] = n; left -= n * sp; } }
  b.levels = {}; for (const k of Object.keys(BattleCore.ROLES)) b.levels[k] = cap;
  b.rest = {}; b.queue = []; b.medals = Math.max(b.medals, 40);
  Sim.state.credits = Math.max(Sim.state.credits, 5e6); Meta._syncWallet();
  Sim.emit('battle', { kind: 'army' });
  return { army: b.army, cap, space: Battle.armySpace(), of: Battle.armyCap(), heroes: Battle.army().heroes };
}
function placePieces() {
  const s = Sim.state, out = {};
  const free = []; for (let r = s.plot.r0; r <= s.plot.r1; r++) for (let c = s.plot.c0; c <= s.plot.c1; c++) if (Battle.canPlaceDef('wall', r, c).ok) free.push([r, c]);
  const h = s.hub; free.sort((a, b) => (Math.abs(a[0] - h.r) + Math.abs(a[1] - h.c)) - (Math.abs(b[0] - h.r) + Math.abs(b[1] - h.c)));
  let i = 0;
  for (const [id, n] of [['tower', 2], ['artillery', 1], ['guard', 1], ['trap', 1], ['wall', 3]]) { out[id] = 0; for (let k = 0; k < n && i < free.length; k++, i++) if (Battle.placeDef(id, free[i][0], free[i][1]).ok) out[id]++; }
  const p = Battle.pieces().find(d => d.id === 'tower'); if (p) Battle.upgradeDef(p.r, p.c);
  return out;
}
// the view's own clock stops `ms` of battle time after the next event of this kind (so its effect is on the screen)
function armFreeze(kind, ms, pred) {
  const v = BattleView.view; v.__hit = null;
  if (!v.__play) { v.__play = v.play; v.play = function (ev) { v.__play.call(v, ev); const w = v.__want; if (w && !v.__hit) for (const e of ev) if (e.e === w.kind && (!w.pred || w.pred(e))) { v.__hit = { e, at: v.vt + w.ms }; break; } }; const loop = () => { if (v.dead) return; requestAnimationFrame(loop); if (v.__hit && !v.__hit.done && v.vt >= v.__hit.at) { v.__hit.done = true; v.paused = true; } }; requestAnimationFrame(loop); }
  v.__want = { kind, ms, pred: pred ? new Function('e', 'return ' + pred) : null };
}

(async () => {
const browser = await launch();
for (const view of views) {
  const ses = await openPage(browser, game, { viewport: viewport(view) }), page = ses.page, ev = page.evaluate.bind(page), phone = view !== 'desktop';
  const problems = [], notes = [];
  const check = (name, ok, detail) => { if (!ok) problems.push(`${name}${detail !== undefined ? ' -> ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : ''}`); else notes.push(name); return ok; };
  const snap = async name => { const f = path.join(OUT, `${view}-${name}.jpg`); await page.screenshot({ path: f, type: 'jpeg', quality: 88 }); console.log('  ' + f.replace(/\\/g, '/')); };
  const click = async sel => { const c = await page.$eval(sel, el => { if (el.closest('.sheet-box, .panel-body, .modal-body')) el.scrollIntoView({ block: 'center', inline: 'nearest' }); const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }); await settle(page, 150); const d = await page.$eval(sel, el => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }); if (phone) await page.touchscreen.tap(d.x, d.y); else await page.mouse.click(d.x, d.y); return c; };
  const tab = async t => { await click(`#panel .ptab[data-tab="${t}"]`); await settle(page, 450); };
  const speed = n => ev(n => { BattleView.debug.speed = n; }, n);
  const viewReady = () => waitFor(page, () => window.BattleView && BattleView.view && BattleView.view.ready, { timeout: 40000 });
  // a screen point for a fixed-point place on the field
  const screenOf = (x, y) => ev((x, y) => { const v = BattleView.view, w = v.toWorld(x, y), r = v.el.stage.getBoundingClientRect(); return { x: (w.x - v.cam.x) * v.cam.z + v.cx + r.left, y: (w.y - v.cam.y) * v.cam.z + v.cy + r.top, top: v.inTop + r.top, bottom: r.bottom - v.inBottom, w: innerWidth }; }, x, y);
  const frozen = async (kind, ms, pred, wait = 60000) => { await ev(armFreeze, kind, ms, pred || null); return waitFor(page, () => BattleView.view && (BattleView.view.paused || BattleView.view.battle.over), { timeout: wait }).then(() => ev(() => !!BattleView.view.paused), () => false); };
  const resume = () => ev(() => { const v = BattleView.view; if (v) { v.__want = null; v.__hit = null; v.paused = false; } });
  console.log(`${world} ${view}`);
  try {
    await startGame(page, game);
    const town = await ev(growTown, LEVEL);
    check(`the town reaches battle level ${LEVEL}`, town.unlocked && town.base >= Math.min(LEVEL, 3), town);
    await settle(page, 2600); await clearOverlays(page);
    await ev(() => { for (const b of document.querySelectorAll('#toasts .toast-close')) b.click(); Engine.camera.focusCell(Sim.state.hub.r, Sim.state.hub.c, { zoom: 1.1, ms: 0 }); });
    const army = await ev(fullArmy), pieces = await ev(placePieces);
    check('defence pieces go down on the town', pieces.tower >= 1 && pieces.wall >= 1, pieces);
    await settle(page, 1800);
    await ev(() => { const p = Battle.pieces()[0]; if (p) Engine.camera.focusCell(p.r, p.c, { zoom: 1.5, ms: 0 }); });
    await settle(page, 4200); await clearOverlays(page); await settle(page, 300); await snap('town-pieces');
    const art = await ev(() => ({ group: !!(ARTPACK.groups && ARTPACK.groups.battle), town: [...Array(1)].map(() => { let n = 0, a = 0; for (const d of Battle.pieces()) { n++; if (BattleTown.artUrl(d.id, d.lvl)) a++; } return { n, a }; })[0] }));
    // the panel
    await settle(page, 3200); await clearOverlays(page); await ev(() => { for (const b of document.querySelectorAll('#toasts .toast-close')) b.click(); }); await settle(page, 400);
    if (phone) { await click('.rail-btn[data-more]'); await page.waitForSelector('#sheet.open [data-go="battle"]', { visible: true, timeout: 4000 }).catch(() => {}); await settle(page, 350); if (await page.$('#sheet.open [data-go="battle"]')) await click('#sheet.open [data-go="battle"]'); }
    else await click('.rail-btn[data-panel="battle"]');
    await settle(page, 600);
    if (!check('the Battle panel opens', await ev(() => UI.panel === 'battle'))) throw new Error('no panel');
    await tab('army'); await snap('panel-army');
    const cards = await ev(() => ({ units: document.querySelectorAll('#panel .bt-unit .bt-portrait').length, art: document.querySelectorAll('#panel .bt-unit .bt-portrait.art img, #panel .bt-hero .bt-portrait.art img').length, loaded: [...document.querySelectorAll('#panel .bt-portrait.art img')].filter(i => { const r = i.getBoundingClientRect(), b = (i.closest('.panel-body') || document.documentElement).getBoundingClientRect(); return r.bottom > Math.max(0, b.top) && r.top < Math.min(innerHeight, b.bottom) - 8; }).every(i => i.complete && i.naturalWidth > 0) }));
    if (art.group) check('Army tab: every unit and hero card shows the world\'s own picture', cards.art >= 10 && cards.loaded, cards); else check('Army tab: drawn marks stand in (no battle pictures in this world)', cards.art === 0 && cards.units === 8, cards);
    await ev(() => { const h = document.querySelector('#panel .bt-hero'); if (h) h.scrollIntoView({ block: 'center' }); }); await settle(page, 300); await snap('panel-heroes');
    await tab('defences'); await snap('panel-defences');
    const defs = await ev(() => ({ n: document.querySelectorAll('#panel .bt-def .bt-portrait').length, art: document.querySelectorAll('#panel .bt-def .bt-portrait.art img').length, wraps: [...document.querySelectorAll('#panel .bt-def-count')].filter(e => e.getClientRects().length > 1 || e.offsetHeight > 26).length }));
    check('Defences tab: five cards' + (art.group ? ', each with its picture' : ''), defs.n === 5 && (!art.group || defs.art === 5), defs);
    check('Defences tab: no count wraps onto a second line', defs.wraps === 0, defs);
    if (!phone) {
      // a mouse over the town while a piece is being placed: its ghost stands on the cell under the pointer
      await click('#panel [data-place="wall"]'); await settle(page, 500);
      await ev(() => { const s = Sim.state; for (let r = s.plot.r0; r <= s.plot.r1; r++) for (let c = s.plot.c0; c <= s.plot.c1; c++) if (Battle.canPlaceDef('wall', r, c).ok) { Engine.camera.focusCell(r, c, { zoom: 1.3, ms: 0 }); return; } }); await settle(page, 600);
      const spot = await ev(() => { const s = Sim.state, hr = document.getElementById('world').getBoundingClientRect(); for (let r = s.plot.r0; r <= s.plot.r1; r++) for (let c = s.plot.c0; c <= s.plot.c1; c++) { if (!Battle.canPlaceDef('wall', r, c).ok) continue; const p = Engine.cellToScreen(r, c), x = hr.left + p.x, y = hr.top + p.y; if (x < 560 || y < 80 || x > innerWidth - 40 || y > innerHeight - 80) continue; const e = document.elementFromPoint(x, y); if (e && e.tagName === 'CANVAS') return { x, y, r, c }; } return null; });
      if (check('a free cell of the town is on the screen for the ghost', !!spot)) {
        await page.mouse.move(spot.x - 20, spot.y - 10); await page.mouse.move(spot.x, spot.y, { steps: 4 }); await settle(page, 400);
        const ghost = await ev(() => BattleTown.hover);
        check('placing on a desktop: the ghost of the piece follows the pointer onto the cell', typeof ghost === 'string' && ghost.startsWith(`${spot.r},${spot.c},wall`) && ghost.endsWith(',1'), ghost);
        await snap('placing-ghost');
      }
      await ev(() => { const d = document.querySelector('#panel [data-act="done"]'); if (d) d.click(); }); await settle(page, 300);
      check('the ghost goes when placing ends', await ev(() => BattleTown.hover === ''));
    }
    await tab('league'); await snap('panel-league');
    const badges = await ev(() => ({ n: document.querySelectorAll('#panel .bt-badge').length, art: document.querySelectorAll('#panel .bt-badge .bt-badge-art').length }));
    check('League tab: badges' + (art.group ? ' are the world\'s pictures' : ' are drawn'), badges.n >= 9 && (art.group ? badges.art === badges.n : badges.art === 0), badges);

    // ---- a fight to win
    await tab('attack');
    let won = null, lost = null;
    for (let attempt = 0; attempt < 5 && !(won && lost); attempt++) {
      const wantLoss = !!won || attempt === 4 && !lost;
      await ev(fullArmy); await settle(page, 300);
      await click(await page.$('#panel [data-act="find"]') ? '#panel [data-act="find"]' : '#panel [data-act="next"]');
      await waitFor(page, () => !!Battle.match && !BattlePanel.state.busy, { timeout: 8000 });
      await settle(page, 700);
      if (!won && !attempt) { await snap('panel-rival'); check('the rival is shown with a picture of its town', await ev(() => !!document.querySelector('#panel .bt-thumb canvas'))); }
      const was = await ev(() => ({ trophies: Battle.trophies, credits: Sim.state.credits, medals: Battle.medals, log: Battle.log().length, space: Battle.armySpace() }));
      await click('#panel [data-act="attack"]');
      await viewReady();
      await ev(() => { const v = BattleView.view; if (v && v.coachStep) v.coachDone(); });   // the first battle's steps are pvp-look-check's business; here they would lie over the way in on a small screen
      const real = await ev(() => ({ standin: !!BattleView.standin, sheet: document.body.getAttribute('data-sheet'), canvas: !!document.querySelector('#sheet .bv canvas'), phase: BattleView.view.battle.phase, units: Object.keys(BattleView.view.tex.unit).filter(k => BattleView.view.tex.unit[k].real).length }));
      check('March opens the real fight screen in the game\'s own sheet', !real.standin && real.sheet === 'battle' && real.canvas, real);
      await settle(page, 1200);
      if (!won && !wantLoss) {
        await snap('fight-start');
        const frame = await ev(() => { const v = BattleView.view, b = v.battle, r = v.el.stage.getBoundingClientRect(); let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (const s of b.S) { if (s.kind === 4) continue; const w = v.toWorld(s.x, s.y), sx = (w.x - v.cam.x) * v.cam.z + v.cx, sy = (w.y - v.cam.y) * v.cam.z + v.cy; x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy); } return { x0: Math.round(x0), x1: Math.round(x1), y0: Math.round(y0), y1: Math.round(y1), w: Math.round(r.width), h: Math.round(r.height), top: Math.round(v.inTop), bottom: Math.round(r.height - v.inBottom), z: +v.cam.z.toFixed(2), cell: Math.round(66 * v.cam.z) }; });
        check('the whole rival town is on the screen at the start, between the bars', frame.x0 >= 4 && frame.x1 <= frame.w - 4 && frame.y0 >= frame.top - 4 && frame.y1 <= frame.bottom + 4, frame);
        check('the town is drawn large enough to read (a cell at least 24 px wide)', frame.cell >= 24, frame);
        console.log('    framing ' + JSON.stringify(frame));
      }
      // where to send them in: the scripted plan's own way in
      const plan = await ev(() => { const v = BattleView.view, o = v.o; return Battle.autoCommands(o.base, o.army, o.seed, o.townLevel); });
      const first = plan.find(c => c.kind === 'drop');
      if (wantLoss) {
        // one soldier against a town: the army is spent, no star, a defeat
        await ev(c => BattleView.view.drop('line', c.x, c.y), first);
        await speed(20);
        await waitFor(page, () => BattleView.view && BattleView.view.resultShown, { timeout: 120000 });
        await speed(1); await settle(page, 2600);
        const out = await ev(() => ({ title: document.querySelector('.bv-res-title').textContent, win: document.querySelector('.bv-res').dataset.win, rows: [...document.querySelectorAll('.bv-res-row')].map(r => r.dataset.k + ':' + r.querySelector('b').textContent), last: Battle.lastResult }));
        await snap('defeat');
        check('a lost fight shows the defeat card with the trophies it cost', out.win === '0' && out.rows.some(r => /^trophies:/.test(r)) && out.last && out.last.stars === 0, out);
        lost = out;
      } else {
        // the first units by real taps on the canvas, the rest through the same call a tap makes
        const drops = plan.filter(c => c.kind === 'drop'); let tapped = 0;
        const trap = await ev(() => { const t = BattleView.view.battle.S.find(s => s.kind === 4 && s.alive); return t ? { x: t.x, y: t.y } : null; });
        let p0 = await screenOf(first.x, first.y);
        // the fight starts close on the town: when the scripted way in lies beyond the screen's edge, pan to it as a player would
        if (p0.x < 16 || p0.x > p0.w - 16 || p0.y < p0.top + 8 || p0.y > p0.bottom - 8) { await ev((x, y) => { const v = BattleView.view, w = v.toWorld(x, y); v.cam.x = (v.cam.x + w.x) / 2; v.cam.y = (v.cam.y + w.y) / 2; v.clampCam(); }, first.x, first.y); await settle(page, 200); p0 = await screenOf(first.x, first.y); }
        const open = await ev(p => { const e = document.elementFromPoint(p.x, p.y); return !!e && !!e.closest('.bv-stage'); }, p0);
        check('the way in the scripted attack takes is on the screen and not under a button or a card', p0.x > 4 && p0.x < p0.w - 4 && open, p0);
        if (trap) { const sprung = await ev(t => { const v = BattleView.view, b = v.battle, pts = []; for (let dx = -2000; dx <= 2000; dx += 250) for (let dy = -2000; dy <= 2000; dy += 250) if (BattleCore.canDrop(b, t.x + dx, t.y + dy)) pts.push([dx * dx + dy * dy, t.x + dx, t.y + dy]); pts.sort((a, c) => a[0] - c[0]); return pts.length ? v.drop('line', pts[0][1], pts[0][2]) : false; }, trap); if (sprung) { const ok = await frozen('trap', 210, null, 20000); if (ok) { await snap('fight-trap'); const seen = await ev(() => ({ parts: BattleView.view.parts.length, shown: BattleView.view.S.some(v => v.kind === 4 && !v.alive && v.sp.visible) })); check('a trap springs where a soldier steps and is seen (the pit, a ring, dust)', seen.shown && seen.parts > 6, seen); } else notes.push('(the trap did not spring)'); await resume(); } else notes.push('(no drop beside the trap)'); }
        if (open) for (let i = 0; i < 3; i++) { const n0 = await ev(() => BattleView.view.commands.length); if (phone) await page.touchscreen.tap(p0.x + i * 5, p0.y + i * 3); else await page.mouse.click(p0.x + i * 5, p0.y + i * 3); await settle(page, 160); if (await ev(() => BattleView.view.commands.length) > n0) tapped++; }
        check('a tap on the field sends a unit in', tapped >= 1, { tapped, p0 });
        if (!phone) { await page.mouse.move(p0.x + 30, p0.y + 16); await settle(page, 200); }
        // the rest, a few a tick, heroes and the healer among them
        await ev(drops => { const v = BattleView.view; let i = 0; const order = ['shield', 'hero1', 'breaker', 'line', 'cavalry', 'ranged', 'hero2', 'healer', 'siege', 'raider']; drops.sort((a, c) => order.indexOf(a.role) - order.indexOf(c.role)); const go = () => { if (v.dead || v.battle.over) return; let n = 0; while (i < drops.length && n < 2) { const c = drops[i++]; if (v.left(c.role) > 0) { v.drop(c.role, c.x, c.y); n++; } } if (i < drops.length) setTimeout(go, 130); else v.__sent = true; }; go(); }, drops);
        await waitFor(page, () => BattleView.view.__sent, { timeout: 30000 });
        await settle(page, 700); await snap('fight-deploy');
        // the healer at work
        await speed(3);
        if (await ev(() => (BattleView.view.o.army.units.healer || 0) > 0)) { const ok = await frozen('heal', 260, null, 45000); if (ok) { await snap('fight-heal'); check('the healer\'s work is drawn (a green ring and crosses on the healed)', await ev(() => BattleView.view.parts.length > 0)); } else notes.push('(no heal happened in this fight)'); await resume(); }
        // the hero's ability
        await speed(1);
        const heroes = await ev(() => BattleView.view.order.filter(r => BattleView.view.battle.heroes[r]));
        for (const h of heroes.slice(0, 1)) {
          const alive = await ev(h => { const H = BattleView.view.battle.heroes[h]; return H.u >= 0 && BattleView.view.battle.U[H.u].alive && !H.fired; }, h);
          if (!alive) { notes.push(`(${h} was down before his ability)`); continue; }
          await ev(armFreeze, 'ability', 330, null);
          await click(`.bv-unit[data-role="${h}"]`);
          const ok = await waitFor(page, () => BattleView.view.paused, { timeout: 8000 }).then(() => true, () => false);
          if (ok) { await snap('fight-ability'); const seen = await ev(() => ({ banner: document.querySelector('.bv-banner').textContent, on: document.querySelector('.bv-banner').classList.contains('on'), parts: BattleView.view.parts.length, used: document.querySelector('.bv-unit.bv-hero').dataset.state })); check('a hero\'s ability is fired from his card and is seen (banner, rings, sparks)', seen.on && seen.parts > 10, seen); }
          else check('a hero\'s ability fires from his card', false);
          await resume();
        }
        await speed(4); await sleep(2500); await speed(1); await settle(page, 300); await snap('fight-mid');
        await speed(25);
        await waitFor(page, () => BattleView.view && BattleView.view.resultShown, { timeout: 180000 });
        await speed(1); await settle(page, 2800);
        const out = await ev(() => ({ title: document.querySelector('.bv-res-title').textContent, win: document.querySelector('.bv-res').dataset.win, stars: document.querySelectorAll('.bv-res-stars i.on').length, rows: [...document.querySelectorAll('.bv-res-row')].map(r => r.dataset.k + ':' + r.querySelector('b').textContent), last: Battle.lastResult, refused: BattleCore.replay({ base: BattleView.view.o.base, army: BattleView.view.o.army, seed: BattleView.view.o.seed, commands: BattleView.view.commands, townLevel: BattleView.view.o.townLevel }).refused }));
        if (out.win === '1') {
          await snap('victory'); won = out;
          check('a won fight shows the victory card with stars, trophies, loot and medals', out.stars === out.last.stars && ['trophies', 'money', 'medals'].every(k => out.rows.some(r => r.startsWith(k + ':'))), out);
          check('every command the screen recorded is one the core accepts again', out.refused === 0, out.refused);
        } else { notes.push('(a full army lost this one: another rival)'); if (!lost) { await snap('defeat'); lost = out; } }
      }
      const fit = await ev(() => { const c = document.querySelector('.bv-res'), r = c.getBoundingClientRect(), b = c.querySelector('[data-bv="home"]').getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right), w: innerWidth, h: innerHeight, btn: Math.round(b.bottom), btnH: Math.round(b.height), scroll: c.scrollHeight > c.clientHeight + 1 }; });
      check('the outcome card and its button are wholly on the screen', fit.top >= 0 && fit.left >= 0 && fit.right <= fit.w && fit.btn <= fit.h && fit.btnH >= 40, fit);
      await click('.bv-res [data-bv="home"]');
      await waitFor(page, () => !BattleView.view && !Battle.fighting && document.body.getAttribute('data-sheet') !== 'battle', { timeout: 8000 });
      await settle(page, 900);
      const now = await ev(() => ({ trophies: Battle.trophies, credits: Sim.state.credits, medals: Battle.medals, log: Battle.log().length, space: Battle.armySpace(), last: Battle.lastResult, ticker: EngineStage.app.ticker.started, panel: UI.panel }));
      check('back in the town: the fight is in the log, the units sent are gone, the town runs again', now.log === was.log + 1 && now.space < was.space && now.ticker && now.panel === 'battle', { was, now });
      if (now.last.stars >= 1) check('a win pays trophies, money and medals into the save', now.trophies === was.trophies + now.last.delta && now.last.delta > 0 && now.credits > was.credits && now.medals > was.medals, { was, now });
      else check('a defeat costs trophies (never below zero) and pays nothing', now.trophies === Math.max(0, was.trophies + now.last.delta) && !now.last.loot.money, { was, now });
      await clearOverlays(page); await ev(() => { for (const b of document.querySelectorAll('#toasts .toast-close')) b.click(); });
    }
    check('a victory and a defeat were both played', !!won && !!lost, { won: !!won, lost: !!lost });
    await settle(page, 3000); await clearOverlays(page);
    // ---- the log and a replay
    await tab('league'); await snap('panel-league-after');
    await tab('log'); await snap('panel-log');
    const rows = await ev(() => document.querySelectorAll('#panel .bt-log [data-replay]').length);
    check('the log lists the fights with a replay each', rows >= 2, rows);
    await ev(() => { const all = [...document.querySelectorAll('#panel .bt-log')]; const win = all.find(e => e.classList.contains('good') && e.querySelector('[data-replay]')); (win || all[0]).querySelector('[data-replay]').setAttribute('data-pick', '1'); });
    await click('#panel [data-replay][data-pick]');
    await viewReady();
    await ev(() => { const s = document.querySelector('.bv-speed[data-n="4"]'); if (s) s.click(); });
    await waitFor(page, () => { const b = BattleView.view.battle; return b.over || (b.start >= 0 && b.t - b.start > 150); }, { timeout: 60000 });
    await snap('replay');
    const rp = await ev(() => ({ mode: BattleView.view.mode, controls: !!document.querySelector('.bv-replay'), units: BattleView.view.battle.U.length, bar: !!document.querySelector('.bv-bar') }));
    check('Replay opens the same screen in replay mode with its controls and the units of the fight', rp.mode === 'replay' && rp.controls && rp.units > 0 && !rp.bar, rp);
    await ev(() => { BattleView.view.speed = 4; BattleView.debug.speed = 1; });
    await ev(() => { const v = BattleView.view; v.speed = 40; });
    await waitFor(page, () => BattleView.view.resultShown, { timeout: 120000 });
    const same = await ev(() => { const v = BattleView.view, r = BattleCore.result(v.battle), e = Battle.log().find(x => x.replay && x.replay.seed === v.o.seed); return { stars: r.stars, pct: r.pct, log: e && { stars: e.stars, pct: e.pct } }; });
    check('the replay ends as the fight did', same.log && same.stars === same.log.stars && same.pct === same.log.pct, same);
    await settle(page, 1200); await snap('replay-end');
    await click('.bv-res [data-bv="home"]');
    await waitFor(page, () => !BattleView.view, { timeout: 8000 });
    await settle(page, 500);
    const kept = await ev(() => { const a = { t: Battle.trophies, l: Battle.log().length, m: Battle.medals }; Meta.save(); const ok = Meta.load(); return { ok, same: a.t === Battle.trophies && a.l === Battle.log().length && a.m === Battle.medals }; });
    check('saved and loaded: trophies, medals and the log come back', kept.ok && kept.same, kept);
  } catch (e) { problems.push('threw: ' + (e && e.message)); try { await snap('failed'); } catch (x) { /* no page */ } }
  const errs = ses.errs.filter(x => !/favicon/.test(x));
  if (errs.length) problems.push(...[...new Set(errs)].slice(0, 10).map(x => 'page: ' + x));
  console.log(`  ${notes.length} checks ok${problems.length ? ', ' + problems.length + ' FAILED' : ''}`);
  for (const n of notes) if (n.startsWith('(')) console.log('    note ' + n);
  for (const p of problems) console.log('    FAIL ' + p);
  if (problems.length) failed++;
  await page.close();
}
await browser.close();
console.log(failed ? `battle-loop ${world}: ${failed} of ${views.length} views failed` : `battle-loop ${world}: the loop holds on ${views.join(', ')}`);
process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
