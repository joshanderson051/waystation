// Phone layout audit: drives the real game by touch at each phone size and audits the title, the first tour step, the
// world, the menu and More sheets, every panel with its tabs and the four quality of life advice sheets: no sideways
// scroll, tap targets of at least 44 px
// (measured by hit-testing outward from the centre, so widened hit areas count), nothing off screen, no text cut off.
// tools/phone-touch.js checks what the touches do; this checks that every screen fits.
//   start the server:  MSYS_NO_PATHCONV=1 node waystation/serve.js --port 8791 --base waystation
//   run:               node tools/phone-panels.js [baseUrl] [outDir] [WxH,WxH,...]
//     baseUrl default http://localhost:8791/waystation/   outDir default play/dev/shots
//     sizes default 320x568,360x560,360x640,375x667,375x812,430x932,568x320,667x375,812x375
//   PP_LIST=1 prints the name of every screen audited (to compare two branches' counts)
// Exits 1 when any size has a problem. A localhost page cannot reach the live account service (/presence): that console
// error is left out.
const puppeteer = require('puppeteer-core');
const fs = require('fs'), path = require('path');
const [, , BASE = 'http://localhost:8791/waystation/', OUT = path.join(__dirname, '..', 'play', 'dev', 'shots'), SIZES = '320x568,360x560,360x640,375x667,375x812,430x932,568x320,667x375,812x375'] = process.argv;
const CHROME = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find(p => fs.existsSync(p));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const MIN_TAP = 44;
fs.mkdirSync(OUT, { recursive: true });

function auditScreen(minTap, scope) {
  const W = innerWidth, H = innerHeight, out = { overflow: 0, small: [], off: [], cut: [] };
  const name = el => { const id = el.id ? `#${el.id}` : '', cls = typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : '', act = el.dataset && (el.dataset.act || el.dataset.go || el.dataset.tab || el.dataset.sku || el.dataset.panel) || ''; return `${el.tagName.toLowerCase()}${id}${cls}${act ? `[${act}]` : ''}`; };
  const shown = el => { const r = el.getBoundingClientRect(); if (!r.width || !r.height) return false; for (let e = el; e; e = e.parentElement) { const c = getComputedStyle(e); if (c.display === 'none' || c.visibility === 'hidden' || +c.opacity === 0 || c.pointerEvents === 'none' && e === el) return false; } return true; };
  if (document.documentElement.scrollWidth > W + 1) out.overflow = document.documentElement.scrollWidth;
  const hit = (el, x, y) => { if (x < 0 || y < 0 || x >= W || y >= H) return false; const e = document.elementFromPoint(x, y); return !!e && (e === el || el.contains(e) || (e.closest('label') && e.closest('label').contains(el))); };
  const reach = (el, cx, cy, dx, dy) => { let n = 0; while (n < 40 && hit(el, cx + dx * (n + 1), cy + dy * (n + 1))) n++; return n; };
  const seen = new Set();
  for (const el of document.querySelectorAll(`${scope || ''} button, ${scope || ''} a[href], ${scope || ''} input:not([type=hidden]), ${scope || ''} select, ${scope || ''} textarea, ${scope || ''} [role="button"], ${scope || ''} [role="tab"], ${scope || ''} [tabindex="0"]`)) {
    if (!minTap) break;
    if (el.disabled || !shown(el)) continue;
    if (el.closest('.panel-body, .sheet-box, .modal-body, .sheet-body')) el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    const r = el.getBoundingClientRect();
    if (r.right < 0 || r.bottom < 0 || r.left > W || r.top > H || !hit(el, r.left + r.width / 2, r.top + r.height / 2)) {
      if (r.left < -1 || r.right > W + 1) out.off.push(`${name(el)} x ${Math.round(r.left)}..${Math.round(r.right)}`);
      continue;
    }
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const w = reach(el, cx, cy, -1, 0) + reach(el, cx, cy, 1, 0) + 1, h = reach(el, cx, cy, 0, -1) + reach(el, cx, cy, 0, 1) + 1;
    if (Math.min(w, h) < minTap - 1) { const k = `${name(el)} ${w}x${h} "${(el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 24)}"`; if (!seen.has(k)) { seen.add(k); out.small.push(k); } }
  }
  for (const root of document.querySelectorAll(scope || '#statusbar, #rail, #contextbar, #panel, #sheet.open, #modal, #title, #tour')) {
    if (!shown(root)) continue;
    for (const el of [root, ...root.querySelectorAll('*')]) {
      if (!shown(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.left < -1 || r.right > W + 1) { if (!el.closest('[data-scroll-x], .panel-tabs') && !el.closest('svg')) out.off.push(`${name(el)} x ${Math.round(r.left)}..${Math.round(r.right)}`); continue; }
      if (el.childElementCount || !el.textContent.trim()) continue;
      const c = getComputedStyle(el);
      if (c.textOverflow === 'ellipsis' && minTap === 0 && el.closest('[title]')) continue;
      if (c.overflowX !== 'visible' && el.scrollWidth > el.clientWidth + 1) out.cut.push(`${name(el)} "${el.textContent.trim().slice(0, 40)}"`);
    }
  }
  for (const id of ['statusbar', 'rail']) { const e = document.getElementById(id); if (e && shown(e)) { const r = e.getBoundingClientRect(); if (r.bottom > H + 1 || r.top < -1) out.off.push(`#${id} y ${Math.round(r.top)}..${Math.round(r.bottom)}`); } }
  out.off = [...new Set(out.off)].slice(0, 20); out.cut = [...new Set(out.cut)].slice(0, 20);
  return out;
}

(async () => {
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--hide-scrollbars', '--enable-gpu', '--ignore-gpu-blocklist', '--use-gl=angle', '--use-angle=d3d11', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
  let total = 0;
  for (const size of SIZES.split(',')) {
    const [W, H] = size.split('x').map(Number);
    const ctx = await browser.createBrowserContext(), page = await ctx.newPage();
    await page.setViewport({ width: W, height: H, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await page.evaluateOnNewDocument(() => { try { localStorage.setItem('bta.flags', JSON.stringify({ requireSignIn: { app: false, web: false }, push: false })); } catch (e) { /* blocked storage */ } });   /* the sign-in gate and the notification card (js/gate.js) are off for this walk: gate.js reads this override on localhost only; the gate itself is walked by tools/signin-push-check.mjs in the buildtheages repository */
    const errs = [], problems = [], names = []; let audits = 0;
    page.on('pageerror', e => errs.push('page error: ' + e.message.slice(0, 160)));
    page.on('console', m => { if (m.type() === 'error' && !/presence|CORS|ERR_FAILED/.test(m.text())) errs.push('console: ' + m.text().slice(0, 160)); });
    const shot = async name => page.screenshot({ path: path.join(OUT, `panels-${size}-${name}.png`) });
    const audit = async (where, scope) => {
      await page.evaluate(() => { const t = document.getElementById('toasts'); if (t) t.style.visibility = 'hidden'; });
      const a = await page.evaluate(auditScreen, MIN_TAP, scope || ''); audits++; names.push(where);
      await page.evaluate(() => { const t = document.getElementById('toasts'); if (t) t.style.visibility = ''; });
      if (a.overflow) problems.push(`${where}: horizontal overflow, ${a.overflow} px wide`);
      for (const s of a.small) problems.push(`${where}: small target ${s}`);
      for (const s of a.off) problems.push(`${where}: off screen ${s}`);
      for (const s of a.cut) problems.push(`${where}: cut off ${s}`);
    };
    const tap = async sel => { const c = await page.$eval(sel, el => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }); await page.touchscreen.tap(c.x, c.y); };
    try {
      await page.goto(BASE + 'play/', { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('#btn-commission', { visible: true, timeout: 30000 });
      await page.waitForFunction(() => typeof Engine !== 'undefined' && Engine.ready === true, { timeout: 30000, polling: 100 });
      await page.evaluate(() => document.fonts.ready); await sleep(800);
      if (!await page.evaluate(() => UI.phone)) problems.push('the phone layout is not active');
      await shot('title'); await audit('title');
      await tap('#btn-commission');
      await page.waitForFunction(() => !document.body.hasAttribute('data-screen') && UI.started, { timeout: 8000, polling: 100 });
      await page.waitForSelector('#tour .tour-callout', { visible: true, timeout: 8000 }).catch(() => {});
      await sleep(600); await shot('tour-1'); await audit('tour step 1', '#tour');
      await page.evaluate(() => { if (typeof Tutorial !== 'undefined' && Tutorial.active) Tutorial.skip(); });
      await sleep(900);
      await page.evaluate(() => { if (typeof Overlays !== 'undefined') { Overlays.closeSheet && Overlays.closeSheet(); Overlays.closeModal && Overlays.closeModal(); } });
      await sleep(400); await shot('world'); await audit('world');
      for (const [name, sel] of [['menu', '#sb-menu'], ['more', '.rail-btn[data-more]']]) {
        if (!await page.$(sel)) { problems.push(`${name}: no ${sel}`); continue; }
        await tap(sel);
        await page.waitForSelector('#sheet.open', { visible: true, timeout: 4000 }).catch(() => problems.push(`${name}: the sheet did not open by tap`));
        await sleep(450); await shot(name); await audit(name);
        await page.evaluate(() => { Overlays.closeSheet && Overlays.closeSheet(); }); await sleep(350);
      }
      // the Battle panel opens from station level 3; a fresh station is opened to it here (as a player who has seen it) so its
      // tabs are audited too
      // 1222's ladder took away the locked teaser tabs (Events before rank 2, Colonies before level 3 with two sectors), which
      // is why 1222 audited two screens fewer (34 -> 32; 1223's specialty panel made it 33): the station is given rank 2,
      // level 3 and a second sector here so the Events and Colonies tabs are audited again
      await page.evaluate(() => { const p = Meta.profile; p.rank.level = Math.max(2, p.rank.level || 1); p.sectors[p.activeSector].level = Math.max(3, p.sectors[p.activeSector].level || 1); if (!p.sectors.sable && typeof Sim.makeState === 'function') { p.sectors.sable = Sim.makeState('sable'); if (!p.unlocked.includes('sable')) p.unlocked.push('sable'); } if (p.colonies) p.colonies.told = p.colonies.told || Date.now(); });   // as a player who has met colonies: no opening card over the panels
      await page.evaluate(() => { if (typeof Battle !== 'undefined' && Battle.on && !Battle.unlocked() && Meta.profile.battle) Meta.profile.battle.seen = true; if (typeof Ladder !== 'undefined' && Ladder._showAll) Ladder._showAll(); });   // and every system the unlock ladder holds back (LADDER.md)
      // theme packs come after the title is up (main.js loadPacks): their Collection joins the panels when they are in
      await page.waitForFunction(() => PANEL_DEFS.some(p => p.id === 'collection') && PANEL_DEFS.some(p => p.id === 'resort'), { timeout: 20000, polling: 100 }).catch(() => problems.push('the Collection (theme packs) or the Resort did not load'));
      const defs = await page.evaluate(() => PANEL_DEFS.map(p => p.id));
      for (const id of defs) {
        // the Resort (RESORT.md) shows nothing before station level 4: it is audited as a level 4 station that has seen it
        // (1223: a resort beside the station, as a save from 1221 keeps it; a new town's opens with Aurelia Gate)
        if (id === 'resort') await page.evaluate(() => { const p = Meta.profile, T = p.tourism; if (!T || Tourism.unlocked()) return; T.home = 'station'; T.told = T.seen = Date.now(); p.sectors[p.activeSector].level = Math.max(4, p.sectors[p.activeSector].level || 1); Tourism.tick(Date.now()); ResortPanel.sync(); });
        // the specialties (SPECIALTY.md) show one sector's works after the ladder's step: audited with the home sector's known
        if (id === 'specialty') await page.evaluate(() => { const S = Meta.profile.specialty; if (!S || Specialty.anyOpen()) return; S.known.home = Date.now(); SpecialtyPanel.sync(); });
        await page.evaluate(id => UI.openPanel(id), id); await sleep(450);
        if (!await page.evaluate(id => UI.panel === id, id)) { problems.push(`panel ${id}: did not open`); continue; }
        await page.evaluate(() => UI.setPeek && UI.setPeek(false)); await sleep(250);
        await shot(`panel-${id}`); await audit(`panel ${id}`);
        if (id === 'station') {
          // the four quality of life readings open their advice sheets by tap, and each sheet passes the same audit
          for (const key of ['food', 'beds', 'fun', 'health']) {
            const sel = `#panel button.qol-row[data-qol="${key}"]`;
            if (!await page.$(sel)) { problems.push(`panel station: no advice button for ${key}`); continue; }
            await page.$eval(sel, el => el.scrollIntoView({ block: 'center' })); await sleep(200);
            await tap(sel);
            const open = await page.waitForSelector('#sheet.open .sheet-box[data-sheet="qol"]', { visible: true, timeout: 3000 }).then(() => true, () => false);
            if (!open) { problems.push(`advice ${key}: the sheet did not open by tap`); continue; }
            await sleep(350);
            if (key === 'food') await shot('advice-food');
            await audit(`advice ${key}`, '#sheet.open');
            await page.evaluate(() => { Overlays.closeSheet && Overlays.closeSheet(); }); await sleep(300);
          }
        }
        if (id === 'collection') {
          // theme packs: a pack tried on drops the sheet to its strip (name, buy, Back), Back shows the bar with the buy
          // button, and an owned pack's bar has Apply to all and Apply to this module; each passes the same audit
          const sel = '#panel .pk-card.locked[data-pack]';
          if (!await page.$(sel)) problems.push('collection: no pack to try on');
          else {
            await page.evaluate(() => Meta.addAM(1000, 'phone-panels'));
            // a pack sold for Antimatter, so the bar has a buy button (a reward or event pack says how it is come by instead), and
            // a dear one (220 and up), so its first tap only asks
            const [pid, other] = await page.evaluate(sel => { const dear = [...document.querySelectorAll(sel)].filter(e => { const p = Packs.byId(e.dataset.pack); return p.source === 'store' && p.gold >= 220; }); if (dear.length < 2) throw new Error('collection: no two dear packs to buy'); dear[0].scrollIntoView({ block: 'center' }); return dear.slice(0, 2).map(e => e.dataset.pack); }, sel); await sleep(200);
            const BUY = '#panel .pk-bar [data-pk="buy"]', am0 = await page.evaluate(() => Meta.profile.am);
            // nothing spent yet, and the buttons and the screen reader's line all ask (or none does)
            const asks = async (want, when) => { const s = await page.evaluate(id => ({ own: Packs.owned(id), am: Meta.profile.am, on: [...document.querySelectorAll('#panel [data-pk="buy"]')].filter(b => b.closest('.pk-bar') || !b.closest('[hidden]')).map(b => b.classList.contains('asking') && /^Tap again/.test(b.textContent) && !!b.querySelector('svg')), said: document.querySelector('#panel .pk-say').textContent }), pid);
              if (s.own || s.am !== am0 || !s.on.length || s.on.some(x => x !== want) || /^Tap again/.test(s.said) !== want) problems.push(`collection: ${when}: ${JSON.stringify(s)}, wanted ${want ? 'asking' : 'not asking'} and nothing spent`); };
            await tap(`#panel .pk-card[data-pack="${pid}"]`); await sleep(500);
            const strip = await page.$eval('#panel .pk-strip', el => !el.hidden && getComputedStyle(el).display !== 'none').catch(() => false);
            if (!strip) problems.push('collection: the try-on strip did not show');
            else {
              const fit = await page.$eval('#panel .pk-strip-name', el => [el, ...el.children].every(e => e.scrollWidth <= e.clientWidth + 1 || getComputedStyle(e).textOverflow === 'ellipsis'));
              if (!fit) problems.push('collection strip: the name or its line is cut off');
              await shot('collection-strip'); await audit('collection try-on strip', '#panel');
              await tap('#panel .pk-strip [data-pk="buy"]'); await sleep(500);
              await asks(true, 'one tap on the strip'); await shot('collection-strip-asking'); await audit('collection try-on strip, asking', '#panel');
              await tap('#panel .pk-strip [data-pk="back"]'); await sleep(400);
              await asks(false, 'Back after one tap');
            }
            await page.$eval('#panel .pk-bar', el => el.scrollIntoView({ block: 'nearest' })).catch(() => {}); await sleep(200);
            if (!await page.$('#panel .pk-bar [data-pk="buy"]')) problems.push('collection: no buy button in the bar');
            await shot('collection-buy'); await audit('collection buy bar');
            const choose = async id => { await page.$eval(`#panel .pk-card[data-pack="${id}"]`, b => b.click()); await sleep(400); await page.evaluate(() => { const b = document.querySelector('#panel .pk-strip:not([hidden]) [data-pk="back"]'); if (b) b.click(); }); await sleep(300); };
            await page.$eval(BUY, b => b.click()); await sleep(500); await asks(true, 'one tap in the bar');
            await page.$eval('#panel .pk-bar', el => el.scrollIntoView({ block: 'nearest' })); await shot('collection-buy-asking'); await audit('collection buy bar, asking');
            await page.$eval(`#panel .pk-card[data-pack="${other}"]`, b => b.click()); await sleep(400); await asks(false, 'another card after one tap');
            await choose(pid); await asks(false, 'the first card again');
            // Enter held down (the browser repeats the key and the click) asks and never buys; a new press buys, once
            await page.focus(BUY); await page.keyboard.down('Enter'); for (let i = 0; i < 8; i++) { await sleep(100); await page.keyboard.down('Enter'); }
            await page.keyboard.up('Enter'); await sleep(200); await asks(true, 'Enter held down');
            await page.keyboard.press('Enter'); await sleep(500);
            const paid = await page.evaluate(id => ({ own: Packs.owned(id), spent: Meta.profile.am, price: Packs.byId(id).gold }), pid);
            if (!paid.own || am0 - paid.spent !== paid.price) problems.push(`collection: the second press did not buy once (${JSON.stringify({ ...paid, before: am0 })})`);
            if (!await page.$('#panel .pk-bar [data-pk="all"]')) problems.push('collection: no Apply to all after buying');
            await page.evaluate(() => UI.setPeek && UI.setPeek(false)); await sleep(250);
            await shot('collection-apply'); await audit('collection apply bar');
            await page.evaluate(() => { if (typeof Packs !== 'undefined') Packs.preview(null); });
          }
        }
        const tabs = await page.$$eval('#panel .ptab', els => els.map(e => e.dataset.tab));
        for (const t of tabs.slice(1)) { await page.$eval(`#panel .ptab[data-tab="${t}"]`, b => b.click()); await sleep(280); await audit(`panel ${id} tab ${t}`); }
      }
      await page.evaluate(() => UI.closePanel()); await sleep(300);

      // 1223: the specialties with every sector owned (seven sector tabs and the resort's), a works with output and the
      // free tend (Collect the one primary button, Tend beside it), the resort's "Built only at" panel away from its
      // sector, and the seven-pad wing of a resort from before 1223 (five venues and its two heritage attractions)
      const secs = await page.evaluate(() => {
        if (typeof Specialty === 'undefined' || !Specialty.on) return [];
        const p = Meta.profile, S = p.specialty, t = Date.now();
        if (p.tourism) p.tourism.asked = p.tourism.asked || t;   // the move card has been offered (it would cover these screens)
        for (const sid of Specialty.sectors) { if (!p.unlocked.includes(sid)) p.unlocked.push(sid); if (!Specialty.specs[sid].resort) S.known[sid] = S.known[sid] || t; }
        const sid = p.activeSector, sp = Specialty.specs[sid];
        if (sp && !sp.resort) {
          const X = S.list[sid] || (S.list[sid] = { parts: {}, bank: 0, goods: {}, at: t, tendAt: 0, stats: { built: 0, levels: 0, collected: 0, collects: 0, tends: 0 } });
          X.parts[sp.parts[0].id] = { lvl: 2, up: null, readyAt: null, totalMs: 0 }; X.parts[sp.parts[1].id] = { lvl: 1, up: null, readyAt: null, totalMs: 0 };
          S.ref = Math.max(S.ref || 0, 600); X.tendAt = 0; X.bank = 900; X.at = t;
        }
        SpecialtyPanel.sync();
        return Specialty.list().filter(x => !x.resort).map(x => x.sector);
      });
      if (secs.length < 7) problems.push(`specialty: ${secs.length} sector tabs, not 7`);
      if (secs.length) {
        await page.evaluate(() => UI.openPanel('specialty')); await sleep(450);
        await page.evaluate(() => UI.setPeek && UI.setPeek(false)); await sleep(250);
        const acts = await page.evaluate(() => ({ collect: !!document.querySelector('#panel .sp-top [data-sp-act="collect"]'), tend: !!document.querySelector('#panel .sp-top [data-sp-act="tend"]'), primary: document.querySelectorAll('#panel .sp-top .btn.primary').length, tabs: document.querySelectorAll('#panel .sp-tab').length }));
        if (!acts.collect || !acts.tend) problems.push(`specialty: Collect ${acts.collect} and Tend ${acts.tend} should both show`);
        if (acts.primary !== 1) problems.push(`specialty: ${acts.primary} primary buttons at the top, not one (Collect)`);
        if (acts.tabs < 8) problems.push(`specialty: ${acts.tabs} tabs, not the seven sectors and the resort`);
        await shot('specialty-collect-tend'); await audit('specialty Collect and Tend');
        for (const sid of secs) {
          const sel = `#panel .sp-tab[data-sp-sec="${sid}"]`;
          if (!await page.$(sel)) { problems.push(`specialty: no tab for ${sid}`); continue; }
          await page.$eval(sel, b => b.click()); await sleep(300);
          if (sid === secs[secs.length - 1]) await shot('specialty-tab-last');
          await audit(`specialty tab ${sid}`);
        }
        await page.evaluate(() => UI.closePanel()); await sleep(300);
      }
      const away = await page.evaluate(() => {
        if (typeof Tourism === 'undefined' || !Tourism.on || !Tourism.rules.home) return null;
        const T = Meta.profile.tourism; T.home = Tourism.rules.home; T.told = T.seen = Date.now(); ResortPanel.sync();
        return Tourism.here() ? 'here' : 'away';
      });
      if (away === 'away') {
        await page.evaluate(() => UI.openPanel('resort')); await sleep(450);
        await page.evaluate(() => UI.setPeek && UI.setPeek(false)); await sleep(250);
        if (!await page.evaluate(() => /Built only at/.test(document.querySelector('#panel') ? document.querySelector('#panel').textContent : ''))) problems.push('resort: no "Built only at" line away from its sector');
        await shot('resort-built-only-at'); await audit('resort Built only at');
        await page.evaluate(() => UI.closePanel()); await sleep(300);
      } else if (away) problems.push(`resort: expected to be away from its sector, was ${away}`);
      const pads = await page.evaluate(() => {
        if (typeof Tourism === 'undefined' || !Tourism.on) return -1;
        const T = Meta.profile.tourism; T.home = 'station'; T.list = {};
        for (const a of Tourism.attractions) T.list[a.id] = { lvl: a.heritage ? 1 : 2, up: null, readyAt: null, totalMs: 0 };
        Tourism.tick(Date.now()); ResortPanel.sync();
        const w = Tourism.wing(); return w ? w.slots.length : 0;
      });
      if (pads >= 0) {
        if (pads !== 7) problems.push(`resort wing: ${pads} pads, not 7 (five venues and two heritage)`);
        await page.waitForFunction(() => typeof EngineResort !== 'undefined' && EngineResort.shown, { timeout: 5000, polling: 100 }).catch(() => problems.push('resort wing: not on the map'));
        await page.evaluate(() => { const c = typeof EngineResort !== 'undefined' && EngineResort.centre(); if (c) { EngineCamera.facade.zoom = 1.15; EngineCamera.facade.x = c.x - 40; EngineCamera.facade.y = c.y - 10; } if (typeof Overlays !== 'undefined' && Overlays.closeModal) Overlays.closeModal(); }); await sleep(900);
        await shot('resort-wing-seven'); await audit('world with the seven-pad resort wing');
      }
    } catch (e) { problems.push('stopped: ' + (e.stack || e.message).split('\n').slice(0, 2).join(' | ')); }
    const all = [...new Set([...problems, ...errs])]; total += all.length;
    console.log(`[${all.length ? 'FAIL' : 'PASS'}] Port Solace ${size}: ${audits} screens audited, ${all.length} problems`);
    if (process.env.PP_LIST) console.log('    screens: ' + names.join(' | '));
    for (const p of all.slice(0, 60)) console.log('    ' + p);
    await ctx.close();
  }
  await browser.close();
  process.exit(total ? 1 : 0);
})();
