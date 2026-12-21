// The integrated journey: the real game (play/index.html) in the system Chrome or Edge through puppeteer-core, a fresh
// profile from the title screen to a dressed station, with zero console errors as the gate. Steps: commission -> skip the
// tour -> place a Docking Bay by clicking the world -> open every panel -> the Collection: try on, buy and apply a theme
// pack (the modules dyed), then take it off -> a day-7 daily reward (livery token) -> spend the
// token in Settings > Livery -> buy the Sector Liveries and the Founder's Charter in the sandbox store -> apply a livery and
// check the engine rebaked -> reload -> the resume card names the livery and the station comes back dressed.
//   start the server:  MSYS_NO_PATHCONV=1 node waystation/serve.js --port 8792 --base waystation
//   run:               node tools/journey.js [baseUrl] [outDir]
//     baseUrl default http://localhost:8792/waystation/     outDir default play/dev/shots (journey-*.png)
// The store is forced into sandbox mode through localStorage['portsolace.store'] (store.js honours it), so nothing reaches Stripe.
const puppeteer = require('puppeteer-core');
const fs = require('fs'), path = require('path');
const [, , BASE = 'http://localhost:8792/waystation/', OUT = path.join(__dirname, '..', 'play', 'dev', 'shots')] = process.argv;
const CHROME = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find(p => fs.existsSync(p));
const PAGE = BASE + 'play/';
const W = 1440, H = 900;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const steps = [];
function step(name, ok, detail) { steps.push({ name, ok: !!ok, detail }); console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail !== undefined ? '  -> ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : ''}`); }

(async () => {
  if (!CHROME) { console.error('No Chrome or Edge found'); process.exit(1); }
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await puppeteer.launch({
    executablePath: CHROME, headless: true,
    args: ['--hide-scrollbars', '--force-device-scale-factor=1', '--enable-gpu', '--ignore-gpu-blocklist', '--use-gl=angle', '--use-angle=d3d11', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'],
  });
  const page = await browser.newPage();
  await page.setViewport({ width: W, height: H, deviceScaleFactor: 1 });
  const errs = [];
  page.on('pageerror', e => errs.push('PAGEERROR ' + e.message));
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.type().toUpperCase() + ' ' + m.text()); });
  page.on('requestfailed', r => errs.push('REQFAIL ' + r.url() + ' ' + (r.failure() ? r.failure().errorText : '')));
  page.on('response', r => { if (r.status() >= 400) errs.push('HTTP ' + r.status() + ' ' + r.url()); });
  const shot = async name => { const file = path.join(OUT, 'journey-' + name + '.png'); await page.screenshot({ path: file, clip: { x: 0, y: 0, width: W, height: H } }); console.log('shot', path.relative(process.cwd(), file)); };
  const ev = (fn, ...args) => page.evaluate(fn, ...args);
  const settle = ms => page.evaluate(ms => new Promise(res => { const t0 = performance.now(); const f = () => (performance.now() - t0 >= ms ? res() : requestAnimationFrame(f)); requestAnimationFrame(f); }), ms);
  const clear = async () => { await ev(() => { if (typeof Overlays !== 'undefined' && Overlays.anyOpen()) Overlays.escModal(); }); await settle(200); };

  // 1. a fresh profile, sandbox store
  // the first load of this tab wipes the profile before any script runs (boot would save a fresh one otherwise); the reload in step 8 keeps it
  await page.evaluateOnNewDocument(() => { if (!sessionStorage.getItem('journey')) { localStorage.clear(); localStorage.setItem('portsolace.store', JSON.stringify({ mode: 'sandbox' })); localStorage.setItem('bta.flags', JSON.stringify({ requireSignIn: { app: false, web: false }, push: false })); /* the sign-in gate and the notification card (js/gate.js) are off for this walk: gate.js reads this override on localhost only; the gate itself is walked by tools/signin-push-check.mjs in the buildtheages repository */ sessionStorage.setItem('journey', '1'); } });
  await page.goto(PAGE, { waitUntil: 'networkidle0' });
  await page.waitForFunction(() => document.body.getAttribute('data-screen') === 'title' && typeof Engine !== 'undefined' && Engine.ready, { timeout: 30000 });
  await ev(() => document.fonts.ready);
  step('title screen for a new profile (name form)', await ev(() => !document.getElementById('title-form').hidden && document.getElementById('title-resume').hidden));
  step('store runs in sandbox for the journey', (await ev(() => Store.mode)) === 'sandbox');
  await page.$eval('#btn-commission', b => b.click());
  await page.waitForFunction(() => document.body.getAttribute('data-screen') !== 'title' && UI.started, { timeout: 15000 });
  await settle(1200);
  await ev(() => { if (typeof Tutorial !== 'undefined' && Tutorial.active) Tutorial.skip(); });
  await settle(400); await clear(); await clear();
  step('commissioned, tour skipped, hub on the grid', await ev(() => Sim.state && Sim.state.grid[Sim.state.hub.r][Sim.state.hub.c].id === 'hub' && !(typeof Tutorial !== 'undefined' && Tutorial.active)));

  // 2. place a Docking Bay by clicking the world
  const cell = await ev(() => { const s = Sim.state, h = s.hub; for (const [r, c] of [[h.r, h.c + 1], [h.r, h.c - 1], [h.r + 1, h.c], [h.r - 1, h.c]]) if (Sim.canPlace('dock', r, c).ok) return { r, c }; return null; });
  step('a cell next to the hub takes a dock', !!cell, cell);
  if (cell) {
    await ev(() => UI.place('dock'));
    await settle(300);
    const pt = await ev((r, c) => Engine.cellToScreen(r, c), cell.r, cell.c);
    await page.mouse.move(pt.x, pt.y); await settle(120);
    await page.mouse.click(pt.x, pt.y);
    await settle(600);
    step('dock placed by a world click (instant tutorial build)', await ev((r, c) => { const m = Sim.state.grid[r][c]; return !!m && m.id === 'dock'; }, cell.r, cell.c));
    await ev(() => UI.place(null));
  }

  // 3. every panel opens
  for (const id of ['build', 'station', 'market', 'fleet', 'expeditions', 'map', 'missions', 'registry', 'store', 'settings']) {
    await ev(id => UI.openPanel(id), id);
    await settle(350);
    step(`panel ${id}`, await ev(id => UI.panel === id && !!document.querySelector('#panel .panel-body'), id));
  }
  await ev(() => UI.closePanel()); await settle(300);

  // 3b. the Collection (theme packs): every pack listed with its card, a pack tried on (nothing saved), bought with this
  // game's Antimatter, put on the whole station, the module pictures dyed; then taken off again for the livery steps
  await page.waitForFunction(() => typeof Packs !== 'undefined' && PANEL_DEFS.some(p => p.id === 'collection'), { timeout: 20000 }).catch(() => {});   // loaded after the title (main.js loadPacks)
  // the unlock ladder (LADDER.md): a new player's first session has no Collection (no button, no More row, no opening it)
  step('first session: the Collection is not shown yet (the unlock ladder)', await ev(() => typeof Ladder === 'undefined' || (Ladder.firstSession() && !Ladder.ok('collection') && !document.body.hasAttribute('data-collection') && (UI.openPanel('collection'), UI.panel !== 'collection'))));
  await ev(() => { if (typeof Ladder !== 'undefined') Ladder._showAll(); });   // then as a grown station, to check the panel
  await ev(() => UI.openPanel('collection')); await settle(450);
  const col = await ev(() => ({ panel: UI.panel, cards: document.querySelectorAll('#panel .pk-card').length, pics: document.querySelectorAll('#panel .pk-card img.pk-pic').length, packs: PACKS.length }));
  step('Collection opens with every pack and its card picture', col.panel === 'collection' && col.cards === col.packs && col.pics === col.packs && col.packs === 27, col);
  await page.$eval('#panel .pk-card[data-pack="ocean"]', b => { b.scrollIntoView({ block: 'center' }); b.click(); }); await settle(500);
  step('a pack tried on: the station shows it, nothing is saved', await ev(() => Packs.trying && Packs.trying.id === 'ocean' && Meta.profile.settings.pack === '' && !Packs.owned('ocean')));
  await ev(() => Meta.addAM(200, 'journey')); await settle(300);
  const am0 = await ev(() => Meta.profile.am);
  await page.$eval('#panel .pk-bar [data-pk="buy"]', b => b.click()); await settle(500);
  const bought = await ev(() => ({ owned: Packs.owned('ocean'), am: Meta.profile.am, sync: Meta.profile.entitlements.packSync.map(x => x.id + ':' + x.pay) }));
  step('bought for 120 Antimatter in the Collection, owned, queued for the account', bought.owned && am0 - bought.am === 120 && bought.sync.includes('ocean:world'), { spent: am0 - bought.am, sync: bought.sync });
  await page.$eval('#panel .pk-bar [data-pk="all"]', b => b.click()); await settle(400);
  step('applied to the whole station and saved', await ev(() => Meta.profile.settings.pack === 'ocean' && Packs.town() === 'ocean'));
  await ev(() => UI.closePanel()); await settle(2500);
  step('the module pictures are dyed in the pack', await ev(() => EngineDress.debug().bakes > 0 && EngineDress.debug().scene === 'ocean|' + (Sim.state.sector || 'home')), await ev(() => EngineDress.debug()));
  await shot('collection-ocean');
  step('no money offer for a pack in the Specials (Port Solace sells packs for Antimatter only)', await ev(() => typeof PACK_SALE !== 'undefined' && PACK_SALE === false && Packs.offers([{ id: 'pack_ocean', content: { items: ['pack_ocean'] } }, { id: 'packs_colours', content: { items: ['pack_rose'] } }, { id: 'weekly_x', content: { items: [] } }]).map(o => o.id).join() === 'weekly_x'));
  await ev(() => Packs.applyTown('')); await settle(300);

  // 4. the standard livery: engine default; Settings shows only what is owned (UX 1219), the rest is in the Store
  await ev(() => UI.openPanel('settings')); await settle(400);
  const shelf0 = await ev(() => ({ cards: document.querySelectorAll('.livery-card').length, owned: document.querySelectorAll('.livery-card.owned').length, active: (document.querySelector('.livery-card.active') || {}).dataset?.livery, engine: Engine.livery.id, tag: (document.querySelector('#livery-shelf .shelf-tag') || {}).textContent }));
  step('Settings > Livery: Standard alone, owned and active, engine on default', shelf0.cards === 1 && shelf0.owned === 1 && shelf0.active === 'default' && shelf0.engine === 'default' && shelf0.tag === 'Standard', shelf0);
  await shot('livery-settings-locked');
  // the liveries for sale sit in the Store: the shelf's Store button opens it, nothing changes
  const sb = await page.$('#panel .ux-livery-row [data-act="store"]');
  if (sb) { await sb.click(); await settle(500); }
  const lk = await ev(() => ({ engine: Engine.livery.id, panel: UI.panel }));
  step('the Store button beside the owned liveries opens the Store and leaves the livery alone', !!sb && lk.engine === 'default' && lk.panel === 'store', lk);
  await ev(() => UI.openPanel('settings')); await settle(400);

  // 5. a day-7 daily reward grants a livery token; spend it on Keth Meridian through the confirm
  await ev(() => { Meta.profile.daily = { streak: 6, lastClaimAt: Date.now() - 86400e3, lastClaimKey: null }; });
  const r7 = await ev(() => { const r = Meta.claimDaily(); return r && { day: r.day, token: r.token, tokens: Meta.liveryTokens() }; });
  step('day 7 reward grants a livery token', r7 && r7.token === 'livery' && r7.tokens === 1, r7);
  await settle(2200); await clear(); await clear();
  await ev(() => UI.refresh()); await settle(300);
  step('the shelf now offers Token chips on the sector liveries', await ev(() => document.querySelectorAll('.livery-card .chip.ivory').length === 6));
  await shot('livery-settings-token');
  await page.$eval('.livery-card[data-livery="keth"]', b => b.click()); await settle(400);
  step('a confirm asks to spend the token', await ev(() => document.body.getAttribute('data-modal') != null && /livery token/i.test(document.getElementById('modal-title').textContent)));
  await shot('livery-token-confirm');
  await page.$$eval('#modal-actions button', bs => { const b = bs.find(x => /spend/i.test(x.textContent)); if (b) b.click(); });
  await settle(700);
  const tok = await ev(() => ({ owned: Meta.ownsLivery('keth'), source: Meta.liveries().find(l => l.id === 'keth').source, tokens: Meta.liveryTokens(), engine: Engine.livery.id, setting: Meta.profile.settings.livery }));
  step('token spent: Keth Meridian owned (source token), applied, engine rebaked', tok.owned && tok.source === 'token' && tok.tokens === 0 && tok.engine === 'keth' && tok.setting === 'keth', tok);
  await ev(() => UI.closePanel()); await settle(600);
  await ev(() => Engine.camera.focusCell(Sim.state.hub.r, Sim.state.hub.c, { zoom: 2, ms: 0 })); await settle(900);
  await shot('livery-keth-world');

  // 6. the store sells the set and the Founder's Charter again (sandbox confirm -> grant -> celebration)
  await ev(() => UI.openPanel('store')); await settle(500);
  const rows = await ev(() => ({ liveries: !!document.querySelector('.sku button[data-sku="liveries"]'), founder: !!document.querySelector('.sku button[data-sku="founder"]'), soon: document.querySelectorAll('.sku.soon, .chip:not(.good)').length && [...document.querySelectorAll('#panel .chip')].some(c => /coming soon/i.test(c.textContent)) }));
  step('store: Sector Liveries and Founder rows carry Buy buttons, no "Coming soon"', rows.liveries && rows.founder && !rows.soon, rows);
  await page.$eval('#panel .panel-body', el => { el.scrollTop = el.scrollHeight; }); await settle(200);
  await shot('store-cosmetics');
  for (const sku of ['liveries', 'founder']) {
    await page.$eval(`.sku button[data-sku="${sku}"]`, b => b.click()); await settle(500);
    step(`${sku}: sandbox confirm`, await ev(() => document.body.getAttribute('data-modal') != null));
    await page.$$eval('#modal-actions button', bs => { const b = bs.find(x => /buy/i.test(x.textContent)); if (b) b.click(); });
    await settle(1500);
    step(`${sku}: owned after the sandbox purchase`, await ev(s => Meta.hasEntitlement(s), sku));
  }
  await settle(2500); await clear(); await clear();
  await ev(() => UI.openPanel('store')); await settle(400);
  step('store rows read Owned with a Choose link', await ev(() => document.querySelectorAll('.sku.owned [data-act="liveries"]').length === 2));
  await page.$eval('#panel .panel-body', el => { el.scrollTop = el.scrollHeight; }); await settle(200);
  await shot('store-cosmetics-owned');

  // 7. Settings > Livery: everything owned; apply Founder's Ivory, check the engine and the Station overview
  await page.$eval('.sku.owned [data-act="liveries"]', b => b.click()); await settle(700);
  const shelf1 = await ev(() => ({ panel: UI.panel, owned: document.querySelectorAll('.livery-card.owned').length, sable: Meta.liveries().find(l => l.id === 'sable').source }));
  step('Choose opens Settings on the Livery shelf with all 8 owned', shelf1.panel === 'settings' && shelf1.owned === 8 && shelf1.sable === 'store', shelf1);
  await page.$eval('.livery-card[data-livery="founder"]', b => b.click()); await settle(600);
  const fd = await ev(() => ({ engine: Engine.livery.id, active: (document.querySelector('.livery-card.active') || {}).dataset?.livery, tag: (document.querySelector('#livery-shelf .shelf-tag') || {}).textContent, saved: JSON.parse(localStorage.getItem('portsolace.profile.v2')).settings.livery }));
  step("Founder's Ivory applied: engine, card, shelf tag and the saved profile agree", fd.engine === 'founder' && fd.active === 'founder' && fd.tag === "Founder's Ivory" && fd.saved === 'founder', fd);
  await shot('livery-settings-founder');
  await ev(() => UI.openPanel('station')); await settle(500);
  step('Station overview names the livery', await ev(() => /Founder's Ivory/.test(document.querySelector('#panel .panel-body').textContent)));
  await shot('livery-station-overview');
  await ev(() => UI.closePanel()); await settle(400);
  await ev(() => Engine.camera.focusCell(Sim.state.hub.r, Sim.state.hub.c, { zoom: 2, ms: 0 })); await settle(900);
  await shot('livery-founder-world');
  // a bake-cache round trip: switching back and forth must not take frames' worth of time
  const rt = await ev(() => { const t0 = performance.now(); Meta.setLivery('keth'); Meta.setLivery('founder'); return +(performance.now() - t0).toFixed(1); });
  step('two livery switches through Meta.setLivery take under 50 ms (bake keys, no per-frame tint)', rt < 50, rt + ' ms');

  // 8. reload: the resume card names the livery and the station comes back dressed
  await page.goto(PAGE, { waitUntil: 'networkidle0' });
  await page.waitForFunction(() => document.body.getAttribute('data-screen') === 'title' && typeof Engine !== 'undefined' && Engine.ready, { timeout: 30000 });
  await ev(() => document.fonts.ready); await settle(1200);
  const rc = await ev(() => ({ resume: !document.getElementById('title-resume').hidden, text: document.getElementById('resume-meta').textContent, engine: Engine.livery.id }));
  step("resume card shows \"Founder's Ivory livery\" and the engine boots dressed", rc.resume && /Founder's Ivory livery/.test(rc.text) && rc.engine === 'founder', rc);
  await shot('livery-title-resume');
  await page.$eval('#btn-resume', b => b.click());
  await page.waitForFunction(() => document.body.getAttribute('data-screen') !== 'title' && UI.started, { timeout: 15000 });
  await settle(1500); await clear(); await clear();
  step('resumed with the livery intact', await ev(() => Engine.livery.id === 'founder' && Meta.livery().id === 'founder'));

  // 9. the status bar late in the game: a top rank title, a million credits and a 28-letter station name must not push
  // a readout into the rank block at any desktop width (hud.js fitStatusBar folds the bar by what it holds)
  await ev(() => { Meta._addXP(2000000, 'journey'); Sim.state.rep = 5; Sim.state.credits = 1e6; Meta.profile.am = 1000; Meta._syncWallet(); Sim.state.name = 'W' + 'w'.repeat(27); Sim.emit('change'); Sim.emit('am', { delta: 1, total: 1000 }); UI.refresh(); });
  await settle(1800); await clear(); await clear();
  const crowded = [];
  for (const w of [1920, 1600, 1537, 1440, 1391, 1367, 1331, 1281, 1241, 1200, 1181]) {
    await page.setViewport({ width: w, height: 900 }); await settle(400);
    const hit = await ev(() => {
      const sb = document.getElementById('statusbar'), seen = e => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden';
      const parts = [...sb.querySelectorAll('.sb-hub, .sb-left, .ro, .rank, .sb-right > button, #speed')].filter(seen);
      for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) {
        const a = parts[i].getBoundingClientRect(), b = parts[j].getBoundingClientRect(), over = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        if (over > 2) return `${parts[i].id || parts[i].className} and ${parts[j].id || parts[j].className} overlap by ${Math.round(over)} px`;
      }
      return parts[parts.length - 1].getBoundingClientRect().right > innerWidth + 1 ? 'the bar runs past the right edge' : '';
    });
    if (hit) crowded.push(`${w} px: ${hit}`);
    if (w === 1440) await shot('late-bar');
  }
  step('status bar: no readout runs into another late in the game (11 widths)', !crowded.length, crowded.join('; '));

  await browser.close();
  const failed = steps.filter(s => !s.ok);
  console.log(`\n${steps.length - failed.length} of ${steps.length} steps ok`);
  console.log('errs', errs.length ? '\n' + [...new Set(errs)].join('\n') : 'none');
  process.exit(failed.length || errs.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
