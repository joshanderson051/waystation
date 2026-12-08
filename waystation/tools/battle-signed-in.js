// Port Solace's signed-in battle, end to end against a LOCAL account Worker (never staging, never live). Modelled on
// Build the Ages tools/battle-signed-in.mjs:
//   base upload -> match (a real rival's station) -> start -> the fight in the real screen -> result (the server's own
//   replay must agree with the game's) -> the spoils gift through /presence -> leaderboard -> replay from the server,
// and the defender's side of it (log, shield, replay; a third account is refused the replay), then the defender deletes
// the account and its station's name leaves the attacker's save.
//
// The battle routes live in Build the Ages' account Worker (workers/account there). Before running (all local; the state
// lives wherever --persist-to points, outside every repository; use a fresh folder each run: the check that the rival
// is the defender wants no other station in the database):
//   cd <buildtheages checkout>/workers/account
//   CI=true node node_modules/wrangler/bin/wrangler.js d1 migrations apply portsolace --local --persist-to <dir>
//   node node_modules/wrangler/bin/wrangler.js dev --config wrangler.toml --local --port 8965 --inspector-port 8966 \
//        --persist-to <dir> --var ALLOWED_ORIGIN:http://localhost:8964 --var PEPPER:local-test-pepper-only
//   (from the waystation checkout)  MSYS_NO_PATHCONV=1 node waystation/serve.js --port 8964 --base waystation
// Then: node tools/battle-signed-in.js [--api http://localhost:8965] [--base http://localhost:8964/waystation/] [--out <folder>]
// The accounts are throwaway ones in that local KV (a random address at example.test each run; the password is never
// printed). The page is pointed at the Worker through localStorage 'portsolace.account.config', account.js's own switch
// for local testing; nothing shipped changes. Every outside host stays mapped to nothing, as in battle-loop.js.
// Keep the GPU on (no --disable-gpu): without it the play page never goes network-idle.
'use strict';
const puppeteer = require('puppeteer-core');
const fs = require('fs'), path = require('path'), crypto = require('crypto');

const argv = process.argv.slice(2), flags = {};
for (let i = 0; i < argv.length; i++) if (argv[i].startsWith('--')) { const k = argv[i].slice(2), v = argv[i + 1]; if (v === undefined || v.startsWith('--')) flags[k] = true; else { flags[k] = v; i++; } }
const BASE = String(flags.base || 'http://localhost:8964/waystation/').replace(/\/?$/, '/');
const API = String(flags.api || 'http://localhost:8965').replace(/\/+$/, ''), ORIGIN = new URL(BASE).origin;
if (!/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(API)) { console.error('battle-signed-in talks to a local Worker only (http://localhost:<port>)'); process.exit(2); }
const OUT = path.resolve(flags.out || path.join(__dirname, '..', 'play', 'dev', 'shots', 'battle'));
const CHROME = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome'].find(p => fs.existsSync(p));
fs.mkdirSync(OUT, { recursive: true });
const world = 'portsolace';
const game = { id: world, base: ORIGIN, play: BASE + 'play/' };
require(path.join(__dirname, '..', 'play', 'js', 'battle-core.js'));
const Core = globalThis.BattleCore;

// ---- the harness (as battle-loop.js)
const sleep = ms => new Promise(r => setTimeout(r, ms));
const BLOCKED = ['buildtheages.com', 'portsolace.com', 'stripe.com', 'workers.dev', 'github.io'];
const blocked = u => { try { const h = new URL(u).hostname; return BLOCKED.some(b => h === b || h.endsWith('.' + b)); } catch (e) { return false; } };
function launch() {
  if (!CHROME) throw new Error('no Chrome found');
  const rules = BLOCKED.flatMap(h => [`MAP *.${h} ~NOTFOUND`, `MAP ${h} ~NOTFOUND`]).join(', ');
  return puppeteer.launch({ executablePath: CHROME, headless: true, protocolTimeout: 600000,
    args: ['--hide-scrollbars', '--enable-gpu', '--ignore-gpu-blocklist', '--use-gl=angle', '--use-angle=d3d11', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required', `--host-resolver-rules=${rules}`] });
}
async function openPage(browser, seed) {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
  page.setDefaultTimeout(60000);
  const errs = [];
  page.on('pageerror', e => errs.push('PAGEERROR ' + String(e && (e.stack || e.message) || e).split('\n').slice(0, 4).join(' | ').slice(0, 600)));
  page.on('console', m => { const u = m.location() && m.location().url; if (m.type() === 'error' && !blocked(u || '') && !/ERR_NAME_NOT_RESOLVED/.test(m.text())) errs.push('CONSOLE ' + m.text().slice(0, 300) + (u ? ' @ ' + u : '')); });
  page.on('requestfailed', r => { const t = r.failure() ? r.failure().errorText : ''; if (t !== 'net::ERR_ABORTED' && !blocked(r.url())) errs.push('REQFAIL ' + t + ' ' + r.url()); });
  page.on('response', r => { if (r.status() >= 400 && !blocked(r.url())) errs.push('HTTP ' + r.status() + ' ' + r.url()); });
  page.on('dialog', d => { errs.push(`DIALOG ${d.type()}: ${d.message().slice(0, 120)}`); d.dismiss().catch(() => {}); });
  const cdp = await page.createCDPSession();
  await cdp.send('Storage.clearDataForOrigin', { origin: game.base, storageTypes: 'local_storage,session_storage,indexeddb,service_workers,cache_storage' }).catch(() => {});
  // the store in sandbox mode, the account at the local Worker (no hub hand-off), and the attacker's session, once
  await page.evaluateOnNewDocument(seed => { try { localStorage.setItem('portsolace.store', JSON.stringify({ mode: 'sandbox' })); localStorage.setItem('bta.flags', JSON.stringify({ requireSignIn: { app: false, web: false }, push: false })); /* the sign-in gate and the notification card (js/gate.js) are off for this walk: gate.js reads this override on localhost only; the gate itself is walked by tools/signin-push-check.mjs in the buildtheages repository */ for (const k in seed) if (k === 'portsolace.account.config' || localStorage.getItem(k) === null) localStorage.setItem(k, seed[k]); } catch (e) { /* blocked storage */ } }, seed);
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
async function startGame(page) {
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
  finish();
  // the pieces go down before the game's first look at its base, so the first upload already carries them
  let n = 0; for (let r = s.plot.r0; r <= s.plot.r1 && n < 3; r++) for (let c = s.plot.c0; c <= s.plot.c1 && n < 3; c++) if (Battle.placeDef(n ? 'wall' : 'tower', r, c).ok) n++;
  Meta.tick(); Sim.emit('change');
  return { level: s.level, base: Battle.levelOf(), unlocked: Battle.unlocked(), pieces: n };
}
function fullArmy() {
  const b = Meta.profile.battle, L = Battle.townLevel(), cap = BattleCore.rules.unitLevelCap[L - 1], want = { shield: 2, cavalry: 1, breaker: 2, line: 12, ranged: 12, raider: 3 };
  b.army = {}; let left = Battle.armyCap();
  for (const k of Object.keys(want)) { const sp = BattleCore.ROLES[k].space, n = Math.min(want[k], Math.floor(left / sp)); if (n > 0) { b.army[k] = n; left -= n * sp; } }
  b.levels = {}; for (const k of Object.keys(BattleCore.ROLES)) b.levels[k] = cap; b.rest = {}; b.queue = [];
  Sim.emit('battle', { kind: 'army' });
  return { army: b.army, level: L };
}

const problems = [], notes = [];
const check = (name, ok, detail) => { if (ok) { notes.push(name); console.log('  ok   ' + name); } else { problems.push(name); console.log('  FAIL ' + name + (detail !== undefined ? ' -> ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 700) : '')); } return ok; };
async function api(p, o = {}) {
  const res = await fetch(`${API}${p}${p.includes('?') ? '&' : '?'}game=${world}`, { method: o.method || (o.body ? 'POST' : 'GET'), headers: { Origin: ORIGIN, 'Content-Type': 'application/json', ...(o.token ? { Authorization: 'Bearer ' + o.token } : {}) }, body: o.body ? JSON.stringify(o.body) : undefined });
  let data = null; try { data = await res.json(); } catch (e) { data = null; }
  return { status: res.status, ...(data && typeof data === 'object' ? data : {}) };
}

(async () => {
const health = await api('/health').catch(() => null);
if (!health || health.battleCore !== Core.VERSION) { console.error(`no local account Worker with battle core ${Core.VERSION} at ${API} (see the head of this file)`); process.exit(1); }
if (!(health.allowedOrigins || []).includes(ORIGIN)) { console.error(`the local Worker does not allow ${ORIGIN} (start it with --var ALLOWED_ORIGIN:${ORIGIN})`); process.exit(1); }
console.log(`local Worker ${API}: battle core ${health.battleCore}, D1 ${health.d1}, origins ${JSON.stringify(health.allowedOrigins)}`);
const run = crypto.randomBytes(4).toString('hex'), secret = 'T-' + crypto.randomBytes(9).toString('base64url');   // throwaway, local only, never printed
const account = async tag => { const email = `battle-${tag}-${run}@example.test`, r = await api('/signup', { body: { email, password: secret } }); if (r.status !== 201) throw new Error('signup: ' + JSON.stringify(r)); return { email, token: r.token, id: r.user.id }; };
const presence = (a, playerId, level, name) => api('/presence', { token: a.token, body: { playerId, summary: { name, day: 30, level, rank: 3, credits: 50000, am: 10, sectors: 1 }, platform: 'web', version: 'test', accepts: ['hours', 'items', 'medals'] } });
const DEF_NAME = 'Probe Station Kappa';

// ---------------------------------------------------------------- the defender: a real station on the server, made through the API
const D = await account('def'), defPlayer = 'p_def_' + run + '0000';
const pr = await presence(D, defPlayer, 3, DEF_NAME);
check('the defender\'s station reports presence', pr.status === 200, pr);
const defBase = Core.generateBase({ world, trophies: 0, seed: 4242 });
const up = await api('/battle/base', { method: 'PUT', token: D.token, body: { playerId: defPlayer, name: DEF_NAME, base: defBase } });
check('PUT /battle/base stores a normalized base for the defender', up.status === 200 && up.ok && up.base && up.base.buildings.length === Core.normalizeBase(defBase).buildings.length, up);

// ---------------------------------------------------------------- the attacker: the game in a browser, signed in
const A = await account('att');
const browser = await launch();
const ses = await openPage(browser, { 'portsolace.account.config': JSON.stringify({ apiBase: API, authBase: '' }), 'portsolace.account': JSON.stringify({ token: A.token, email: A.email }) });
const page = ses.page, ev = page.evaluate.bind(page);
const snap = async name => { const f = path.join(OUT, `signed-in-${name}.jpg`); await page.screenshot({ path: f, type: 'jpeg', quality: 88 }); console.log('  ' + f.replace(/\\/g, '/')); };
const click = async sel => { await page.$eval(sel, el => { if (el.closest('.sheet-box, .panel-body, .modal-body')) el.scrollIntoView({ block: 'center', inline: 'nearest' }); }); await settle(page, 150); const d = await page.$eval(sel, el => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }); await page.mouse.click(d.x, d.y); };
const tab = async t => { await click(`#panel .ptab[data-tab="${t}"]`); await settle(page, 450); };
try {
  await startGame(page);
  await waitFor(page, () => Account.state.signedIn && Battle.signedIn(), { timeout: 20000 });
  check('the game is signed in to the local Worker', await ev(a => Account.state.signedIn && Account.config.apiBase === a, API));
  // everything the game says to the server and hears back, for the checks below
  await ev(() => { window.__net = []; for (const k of ['battleMe', 'battleBase', 'battleMatch', 'battleStart', 'battleResult', 'battleReplay', 'battleLeaderboard', 'battleClaim']) { const f = Account[k]; Account[k] = async function (a) { const r = await f.call(Account, a); window.__net.push({ k, a, r }); return r; }; } window.__events = []; Sim.on('battle', d => window.__events.push(d)); });
  const town = await ev(growTown, 4);
  check('the station reaches battle level 4 with three pieces placed', town.unlocked && town.base >= 4 && town.pieces === 3, town);
  await settle(page, 2500); await clearOverlays(page);
  // presence (the server learns the station and its level), then the base
  await ev(() => Gifts.checkNow({ again: true })); await settle(page, 1500);
  await waitFor(page, () => window.__net.some(x => x.k === 'battleBase'), { timeout: 15000 }).catch(() => {});
  const base = await ev(() => { const x = window.__net.filter(x => x.k === 'battleBase').pop(); return x && { ok: x.r.ok, level: x.r.townLevel, def: x.r.base && x.r.base.def.length, sent: Array.isArray(x.a.base.def) ? x.a.base.def.length : Object.keys(x.a.base.def).length, uploads: window.__net.filter(x => x.k === 'battleBase').length, name: x.a.name, status: x.r.status, error: x.r.error }; });
  check('base upload: the game sends its station with its pieces and the server stores it', base && base.ok && base.def === base.sent && base.def >= 3 && base.level >= 4, base);
  const me0 = await api('/battle/me', { token: A.token });
  check('GET /battle/me knows the base and starts at zero trophies', me0.status === 200 && me0.hasBase && me0.trophies === 0, me0);

  // the panel -> a match from the server
  await ev(fullArmy);
  await click('.rail-btn[data-panel="battle"]'); await settle(page, 600);
  await tab('attack');
  await click('#panel [data-act="find"]');
  await waitFor(page, () => !!Battle.match && !BattlePanel.state.busy, { timeout: 15000 });
  await settle(page, 700);
  const m = await ev(() => ({ server: Battle.match.server, id: Battle.match.matchId, name: Battle.match.opponent.name, trophies: Battle.match.opponent.trophies, win: Battle.match.win, loot: Battle.match.loot, buildings: Battle.match.base.buildings.length, thumb: !!document.querySelector('#panel .bt-thumb canvas'), net: window.__net.filter(x => x.k === 'battleMatch').pop().r }));
  check('match: the server offers a rival and the panel shows it', m.server && !!m.id && m.thumb && m.net.core === Core.VERSION, m);
  check('match: the rival is the real station another account uploaded', m.name === DEF_NAME && m.buildings === up.base.buildings.length, { name: m.name, buildings: m.buildings });
  check('match: what a win pays is shown from the server\'s numbers (hours turned into money)', Array.isArray(m.loot) && m.loot.length === 3 && m.loot.every(l => l.money > 0 && l.medals > 0 && l.trophies > 0), m.loot);
  await snap('rival');
  const was = await ev(() => ({ trophies: Battle.trophies, credits: Sim.state.credits, medals: Battle.medals, log: Battle.log().length }));

  // start, the fight, the result
  await click('#panel [data-act="attack"]');
  await waitFor(page, () => window.BattleView && BattleView.view && BattleView.view.ready, { timeout: 40000 });
  const st = await ev(() => window.__net.filter(x => x.k === 'battleStart').pop());
  check('start: POST /battle/start engages the match before the scout clock', st && st.r.ok && st.r.matchId === m.id && st.r.expiresAt > Date.now(), st && st.r);
  const open = await api('/battle/me', { token: A.token });
  check('start: the server holds the match as open', open.open && open.open.matchId === m.id, open.open);
  await ev(() => { const v = BattleView.view, plan = Battle.autoCommands(v.o.base, v.o.army, v.o.seed, v.o.townLevel).filter(c => c.kind === 'drop'); let i = 0; const go = () => { if (v.dead || v.battle.over) return; for (let n = 0; n < 3 && i < plan.length; n++) { const c = plan[i++]; v.drop(c.role, c.x, c.y); } if (i < plan.length) setTimeout(go, 120); else { v.__sent = true; BattleView.debug.speed = 25; } }; go(); });
  await waitFor(page, () => BattleView.view && BattleView.view.resultShown, { timeout: 180000 });
  await ev(() => { BattleView.debug.speed = 1; });
  await waitFor(page, () => window.__net.some(x => x.k === 'battleResult'), { timeout: 20000 });
  await waitFor(page, () => document.querySelectorAll('.bv-res-row').length > 0, { timeout: 20000 }).catch(() => {});
  await settle(page, 2200);
  const res = await ev(() => { const v = BattleView.view, x = window.__net.filter(x => x.k === 'battleResult').pop(), local = BattleCore.replay({ base: v.o.base, army: v.o.army, seed: v.o.seed, commands: v.commands, townLevel: v.o.townLevel });
    return { sent: { commands: x.a.commands.length, army: x.a.army }, server: x.r, local: { stars: local.stars, pct: local.pct, refused: local.refused, ended: local.ended }, card: { title: document.querySelector('.bv-res-title').textContent, rows: [...document.querySelectorAll('.bv-res-row')].map(r => r.dataset.k + ':' + r.querySelector('b').textContent), note: (document.querySelector('.bv-res-note') || {}).textContent }, pending: Battle.pending }; });
  await snap('result');
  check('result: the server took it (200) and its own replay agrees with the game\'s (stars and percent)', res.server.ok && res.server.stars === res.local.stars && res.server.pct === res.local.pct && res.local.refused === 0, { server: { ok: res.server.ok, stars: res.server.stars, pct: res.server.pct, status: res.server.status, error: res.server.error, refused: res.server.refused }, local: res.local });
  const inNode = Core.replay({ base: m.net.base, army: res.sent.army, seed: m.net.seed, commands: await ev(() => window.__net.filter(x => x.k === 'battleResult').pop().a.commands) });
  check('result: Node gives the same result from the same commands', inNode.stars === res.server.stars && inNode.pct === res.server.pct, { node: { stars: inNode.stars, pct: inNode.pct }, server: { stars: res.server.stars, pct: res.server.pct } });
  check('result: the outcome card shows the server\'s trophies' + (res.server.stars ? ', salvage and medals' : ''), res.card.rows.some(r => r.startsWith('trophies:')) && (!res.server.stars || (res.card.rows.some(r => r.startsWith('money:')) && res.card.rows.some(r => r.startsWith('medals:')))) && res.pending === 0, res.card);
  await click('.bv-res [data-bv="home"]');
  await waitFor(page, () => !BattleView.view && !Battle.fighting, { timeout: 8000 });
  // the spoils: a gift at /presence
  if (res.server.stars >= 1) {
    await waitFor(page, () => window.__events.some(d => d.kind === 'spoils'), { timeout: 30000 }).catch(() => {});
    const now = await ev(() => ({ trophies: Battle.trophies, credits: Sim.state.credits, medals: Battle.medals, spoils: window.__events.filter(d => d.kind === 'spoils'), modal: !!document.querySelector('#modal.open') }));
    check('spoils: the gift arrives through /presence and pays money and medals into the station, without the gift window', now.spoils.length === 1 && now.spoils[0].credits > 0 && now.spoils[0].medals === res.server.loot.medals && now.credits > was.credits && now.medals >= was.medals + res.server.loot.medals && !now.modal, { was, now, loot: res.server.loot });
    check('trophies in the game are the server\'s', now.trophies === res.server.trophies && res.server.delta > 0, { now: now.trophies, server: res.server.trophies });
    const again = await ev(async () => { const n = window.__events.filter(d => d.kind === 'spoils').length, c = Sim.state.credits; await Gifts.checkNow({ again: true }); await new Promise(r => setTimeout(r, 2500)); return { more: window.__events.filter(d => d.kind === 'spoils').length - n, credits: Sim.state.credits - c }; });
    check('spoils: the gift is acknowledged and not paid a second time', again.more === 0, again);
  } else notes.push('(the scripted attack lost: no spoils to check)');
  await settle(page, 2500); await clearOverlays(page); await ev(() => { for (const b of document.querySelectorAll('#toasts .toast-close')) b.click(); });
  // leaderboard
  await tab('league');
  await waitFor(page, () => !!document.querySelector('#panel .bt-board, #panel .bt-board-me'), { timeout: 15000 }).catch(() => {});
  await settle(page, 600);
  const lb = await ev(() => ({ rows: [...document.querySelectorAll('#panel .bt-board li')].map(li => li.textContent.trim().replace(/\s+/g, ' ')), me: !!document.querySelector('#panel .bt-board li.me'), net: (window.__net.filter(x => x.k === 'battleLeaderboard').pop() || {}).r }));
  await ev(() => { const b = document.querySelector('#panel .bt-board'); if (b) b.scrollIntoView({ block: 'center' }); }); await settle(page, 300); await snap('leaderboard');
  if (res.server.stars >= 1) check('leaderboard: this station is on the list with its trophies, marked as the player\'s own', lb.rows.length >= 1 && lb.me && lb.net && lb.net.me && lb.net.me.place === 1 && lb.net.me.trophies === res.server.trophies, lb);
  else check('leaderboard: the list is read', !!lb.net && lb.net.ok, lb);
  // the log, and a replay fetched from the server
  await ev(() => { for (const e of Meta.profile.battle.log) delete e.replay; });   // so the replay can only come from the server
  await tab('log'); await settle(page, 400);
  const log = await ev(() => Battle.log().map(e => ({ id: e.id, server: e.server, kind: e.kind, stars: e.stars, replay: !!e.replay })));
  check('log: the attack is listed from the server', log.length >= 1 && log[0].kind === 'attack' && log[0].stars === res.server.stars && log[0].server != null, log);
  await click('#panel [data-replay]');
  await waitFor(page, () => window.BattleView && BattleView.view && BattleView.view.ready && BattleView.view.mode === 'replay', { timeout: 30000 });
  const rp = await ev(() => window.__net.filter(x => x.k === 'battleReplay').pop());
  check('replay: GET /battle/replay gives the base, the army and the commands, and the screen plays them', rp && rp.r.ok && rp.r.commands.length === res.sent.commands && rp.r.core === Core.VERSION, rp && { ok: rp.r.ok, commands: rp.r.commands && rp.r.commands.length, error: rp.r.error });
  await ev(() => { BattleView.view.speed = 40; });
  await waitFor(page, () => BattleView.view.resultShown, { timeout: 120000 });
  const end = await ev(() => { const r = BattleCore.result(BattleView.view.battle); return { stars: r.stars, pct: r.pct }; });
  check('replay: it ends as the server said the fight ended', end.stars === res.server.stars && end.pct === res.server.pct, end);
  await snap('replay-end');
  await click('.bv-res [data-bv="home"]'); await waitFor(page, () => !BattleView.view, { timeout: 8000 });
  // the defender's side
  const dm = await api('/battle/me', { token: D.token });
  const dlog = (dm.log || []).find(e => e.role === 'defence');
  check('the defender sees the raid in its log' + (res.server.stars ? ', lost trophies or stayed at zero, and has a shield' : ''), !!dlog && dlog.stars === res.server.stars && (!res.server.stars || dm.shieldUntil > Date.now()), { log: dm.log, shield: dm.shieldUntil, trophies: dm.trophies });
  if (dlog) { const r = await api('/battle/replay?id=' + encodeURIComponent(dlog.id), { token: D.token }); check('the defender can fetch the replay of the raid on its station', r.status === 200 && Array.isArray(r.commands) && r.role === 'defence', { status: r.status, role: r.role }); }
  const other = await account('oth'); const peek = dlog ? await api('/battle/replay?id=' + encodeURIComponent(dlog.id), { token: other.token }) : { status: 404 };
  check('an account that was not in the battle cannot fetch its replay', peek.status === 404, peek.status);
  // ---- BATTLES.md section 15, signed in: the run of wins, a raid learnt of on the next look, revenge both ways
  const sk = await api('/battle/me', { token: A.token });
  if (res.server.stars >= 1) check('streak: the server counts the win, says so in the result, and the game shows the same run', !!sk.streak && sk.streak.n === 1 && !!res.server.streak && res.server.streak.n === 1 && (await ev(() => Battle.streak().n)) === 1, { me: sk.streak, result: res.server.streak });
  // an attack played from Node with the same core: everything in at once on the open ground nearest the centre
  const nodeFight = mt => {
    const L = mt.townLevel, cap = Core.rules.unitLevelCap[L - 1], space = Core.rules.armySpace[L - 1];
    const army = { units: { line: space - Math.floor(space / 3), ranged: Math.floor(space / 3) }, levels: { line: cap, ranged: cap }, heroes: [] };
    const bt = Core.create({ base: mt.base, army, seed: mt.seed, townLevel: L }), hub = mt.base.buildings.find(x => x.id === 'hub'), at = Core.cellToPos(hub.r, hub.c), pts = [];
    for (let y = 500; y < bt.H * 1000; y += 500) for (let x = 500; x < bt.W * 1000; x += 500) if (Core.canDrop(bt, x, y)) pts.push({ x, y, d: (x - at.x) ** 2 + (y - at.y) ** 2 });
    pts.sort((p, q) => p.d - q.d);
    const commands = []; let k = 0;
    for (const role of Object.keys(army.units)) for (let i = 0; i < army.units[role]; i++) { const p = pts[k++ % Math.min(pts.length, 12)], c = { t: 0, kind: 'drop', role, x: p.x, y: p.y }; if (Core.command(bt, c)) commands.push(c); }
    return { army, commands, node: Core.replay({ base: mt.base, army, seed: mt.seed, commands, townLevel: L }) };
  };
  const raidBy = async (who, playerId, mt) => { const fgt = nodeFight(mt), st = await api('/battle/start', { token: who.token, body: { playerId, matchId: mt.matchId } }), r = await api('/battle/result', { token: who.token, body: { matchId: mt.matchId, army: fgt.army, commands: fgt.commands, core: Core.VERSION } }); return { st, r, node: fgt.node }; };
  const looked = async () => { await ev(() => { window.__events.length = 0; return Battle.refresh(); }); await settle(page, 600); return ev(() => ({ away: Battle.away && { n: Battle.away.n, lost: Battle.away.lost, held: Battle.away.held, revenge: Battle.away.revenge }, unseen: Battle.unseen(), told: window.__events.filter(d => d.kind === 'away').length, badge: BattlePanel.badge().n, tabBadge: (document.querySelector('#panel .ptab[data-tab="log"] .ptab-badge') || {}).textContent || '', defs: Meta.profile.battle.defWins + Meta.profile.battle.defLosses })); };
  if (dlog && res.server.stars >= 1) {
    check('revenge: the defender\'s log marks the raid as one to answer', dlog.revenge === true, dlog);
    // a third account raids the game's station while the game is not looking (the first defender is under a shield, so the
    // server can only offer the game's)
    const R3 = await account('rdr'), r3Player = 'p_rdr_' + run + '0000', R3_NAME = 'Raider Reach';
    await presence(R3, r3Player, 3, R3_NAME);
    const up3 = await api('/battle/base', { method: 'PUT', token: R3.token, body: { playerId: r3Player, name: R3_NAME, base: Core.generateBase({ world, trophies: 0, seed: 777 }) } });
    const m3 = await api('/battle/match', { token: R3.token, body: { playerId: r3Player, skip: [] } });
    check('a third account is offered the game\'s own station', up3.status === 200 && m3.status === 200 && m3.opponent.name === base.name && m3.base.def.length === base.def, { status: m3.status, opp: m3.opponent });
    const f3 = await raidBy(R3, r3Player, m3), lost3 = f3.r.stars >= 1;
    check('its raid is counted, and the server\'s result is Node\'s', f3.st.status === 200 && f3.r.status === 200 && f3.r.stars === f3.node.stars && f3.r.pct === f3.node.pct, { start: f3.st.status, result: f3.r.status, error: f3.r.error || f3.st.error });
    await tab('attack'); await settle(page, 300);
    const away = await looked();
    check('away: the game learns of the raid on its next look, counts it and marks the Log tab', !!away.away && away.away.n === 1 && away.away.lost === (lost3 ? 1 : 0) && away.away.revenge === (lost3 ? 1 : 0) && away.unseen === 1 && away.told === 1 && away.badge >= 1 && away.tabBadge === '1' && away.defs === 1, away);
    await ev(() => Battle.refresh()); await settle(page, 400);
    check('away: it is told once, not at every look', (await ev(() => window.__events.filter(d => d.kind === 'away').length)) === 1);
    await tab('log'); await settle(page, 400);
    const line = await ev(() => { const e = Battle.log().find(x => x.kind === 'defence'); const b = e && document.querySelector(`#panel [data-revenge="${e.id}"]`), row = [...document.querySelectorAll('#panel .bt-log')].find(r => r.querySelector('.bt-new')); return e && { id: e.id, name: e.name, stars: e.stars, revenge: e.revenge, can: Battle.canRevenge(e), btn: !!b, isNew: !!row }; });
    check('away: the raid stands in the Log, marked New' + (lost3 ? ', with Revenge' : ', and a raid that was held off has no Revenge'), !!line && line.isNew && line.name === R3_NAME && line.btn === lost3 && line.can === lost3, line);
    await snap('log-raid');
    if (lost3 && line && line.btn) {
      // under the shield that raid left, nobody else may attack: the first defender's revenge has to wait
      const wait = await api('/battle/match', { token: D.token, body: { playerId: defPlayer, revenge: dlog.id } });
      check('revenge: a station under a shield cannot be attacked, in revenge either (409 revenge-shielded, with the hour it ends)', wait.status === 409 && wait.error === 'revenge-shielded' && wait.until > Date.now(), { status: wait.status, error: wait.error });
      await click(`#panel [data-revenge="${line.id}"]`);
      await waitFor(page, () => !!Battle.match && !!Battle.match.revenge && !BattlePanel.state.busy, { timeout: 15000 }).catch(() => {});
      await settle(page, 700);
      const mr = await ev(() => { const m = Battle.match, x = window.__net.filter(x => x.k === 'battleMatch').pop(); return m && { tab: BattlePanel.state.tab, server: m.server, revenge: !!m.revenge, name: m.opponent.name, mark: !!document.querySelector('#panel .bt-rev-mark'), sent: x && x.a.revenge, answered: x && x.r.revenge, buildings: m.base.buildings.length, id: m.matchId }; });
      check('revenge in the game: the button asks the server and the raider\'s station is on the Attack tab, marked', !!mr && mr.tab === 'attack' && mr.server && mr.revenge && mr.name === R3_NAME && mr.mark && mr.sent === line.id && mr.answered === true && mr.buildings === up3.base.buildings.length, mr);
      await snap('revenge');
      check('revenge in the game: looking is not taking', await ev(id => Battle.canRevenge(Battle.log().find(x => x.id === id)), line.id));
      // the game begins that fight and leaves it at once: the revenge is spent, the game's shield is down
      await ev(fullArmy);                                          // the first fight used the army up: an empty camp cannot begin one
      const spent = await ev(async id => { const m = Battle.match, army = Battle.army(); const s = await Battle.net.start(m.matchId); const r = await Battle.net.result(m.matchId, army, [{ t: 0, kind: 'end' }]); Battle._S.match = null; await Battle.refresh(); const e = Battle.log().find(x => x.id === id); return { start: s.ok, result: r.ok, stars: r.stars, can: Battle.canRevenge(e), shield: Battle.shieldUntil, streak: Battle.streak().n }; }, line.id);
      check('revenge in the game: once the fight has begun it is spent, the shield is down, and a lost fight ends the run of wins', spent.start && spent.result && spent.stars === 0 && !spent.can && spent.shield === 0 && spent.streak === 0, spent);
      const turn = await api('/battle/me', { token: R3.token });
      check('a revenge is the last word: the raider\'s log shows the answer with nothing to avenge', (turn.log || []).some(e => e.role === 'defence' && !e.revenge), turn.log);
    } else notes.push('(the third account\'s raid was held off: no Revenge button to press in the game)');
    // the first defender answers the first raid: the server offers the raider's own station, whatever the trophies between them
    const mine0 = await api('/battle/me', { token: A.token });
    const rv = await api('/battle/match', { token: D.token, body: { playerId: defPlayer, revenge: dlog.id } });
    check('revenge: the server offers the defender the raider\'s own station, pieces and all', rv.status === 200 && rv.revenge === true && !!rv.base && rv.base.def.length === base.def && rv.opponent.trophies === mine0.trophies && rv.opponent.name === base.name, { status: rv.status, error: rv.error, revenge: rv.revenge, opp: rv.opponent, def: rv.base && rv.base.def.length });
    if (rv.status === 200) {
      const f2 = await raidBy(D, defPlayer, rv);
      check('revenge: the fight is started and counted, and the server\'s result is Node\'s', f2.st.status === 200 && f2.r.status === 200 && f2.r.stars === f2.node.stars && f2.r.pct === f2.node.pct, { start: f2.st.status, result: f2.r.status, error: f2.r.error || f2.st.error });
      const twice = await api('/battle/match', { token: D.token, body: { playerId: defPlayer, revenge: dlog.id } });
      check('revenge: it is taken once (409 revenge-taken the second time, and the mark is gone)', twice.status === 409 && twice.error === 'revenge-taken' && !((await api('/battle/me', { token: D.token })).log || []).some(e => e.id === dlog.id && e.revenge), { status: twice.status, error: twice.error });
      await tab('attack'); await settle(page, 300);
      const again = await looked();
      await tab('log'); await settle(page, 400);
      const noBtn = await ev(() => { const e = Battle.log().filter(x => x.kind === 'defence')[0]; return e && { name: e.name, can: Battle.canRevenge(e), btn: !!document.querySelector(`#panel [data-revenge="${e.id}"]`) }; });
      check('a revenge is the last word: the game learns of that raid too, and it has no Revenge', !!again.away && again.away.n === 1 && again.away.revenge === 0 && again.told === 1 && !!noBtn && noBtn.name === DEF_NAME && !noBtn.can && !noBtn.btn, { again, noBtn });
    }
  }
  // The save's own copy of the attack follows the server (Battle.refresh): the rival's name while that account stands,
  // and one of Port Solace's own station names once the rival has deleted the account (the server clears the name).
  await ev(() => Battle.refresh());
  const mine = await ev(() => Meta.profile.battle.log.filter(e => e.server != null).map(e => ({ id: e.id, name: e.name })));
  check('the save keeps its copy of the attack, with the rival\'s name, after /battle/me has answered', mine.length === 1 && mine[0].name === DEF_NAME, mine);
  const gone = await api('/account', { method: 'DELETE', token: D.token, body: { password: secret } });
  check('the defender deletes the account', gone.status === 200, { status: gone.status, error: gone.error });
  await ev(() => Battle.refresh());
  const cleared = await ev(n => { Meta.save(); return { saved: Meta.profile.battle.log.filter(e => e.server != null).map(e => e.name), shown: Battle.log().filter(e => e.kind === 'attack').map(e => e.name), onDisk: localStorage.getItem('portsolace.profile.v2').includes(n), own: BATTLE.rivals.towns.slice() }; }, DEF_NAME);
  check('after that the deleted station\'s name is gone from the attacker\'s save: its copy carries one of Port Solace\'s own names', cleared.saved.length === 1 && cleared.own.includes(cleared.saved[0]) && cleared.shown.includes(cleared.saved[0]) && !cleared.onDisk, { saved: cleared.saved, shown: cleared.shown, onDisk: cleared.onDisk });
  const errs = ses.errs.filter(x => !/favicon/.test(x));
  check('no page errors in the signed-in run', errs.length === 0, errs.slice(0, 6));
} catch (e) { problems.push('threw: ' + (e && e.stack || e)); console.log('  THREW ' + (e && e.stack || e)); try { await snap('failed'); console.log(JSON.stringify(await ev(() => (window.__net || []).map(x => ({ k: x.k, ok: x.r && x.r.ok, status: x.r && x.r.status, error: x.r && x.r.error }))))); console.log(ses.errs.slice(0, 8).join('\n')); } catch (x) { /* no page */ } }
await browser.close();
console.log(problems.length ? `battle-signed-in ${world}: ${problems.length} FAILED of ${problems.length + notes.length}` : `battle-signed-in ${world}: ${notes.length} checks ok`);
process.exit(problems.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
