// Port Solace's pack cards drawn from the station itself, until the photographed ones exist (release 1223).
//   node waystation/tools/pack-cards.js [--packs frost,ocean] [--port 8946] [--sheet <out.jpg>]
// For every pack in play/js/packs-data.js: a 480x320 card of a level 3 station module dyed in the pack by the very code
// the game runs (Packs.paint, Port Solace's ranges), in deep space (a sector's nebula and stars, tinted by the pack),
// lit by its trim colour and its light (wash), with the pack's particles (engine/dress.js KINDS) drifting over it.
// Writes play/assets/art/packs/<id>/station.webp; then run buildtheages tools/ps-packs.mjs <this checkout> to list
// them. A photographed card (bta-trees/specialties/PACK-ART.md) takes a pack's place over its station.webp by itself.
// Needs puppeteer-core (npm install in waystation/tools) and Chrome. Its own little server; nothing else is touched.
const puppeteer = require('puppeteer-core'), fs = require('fs'), path = require('path'), http = require('http');
const argv = process.argv.slice(2), flag = k => { const i = argv.indexOf('--' + k); return i < 0 ? null : argv[i + 1]; };
const ROOT = path.resolve(__dirname, '..'), PLAY = path.join(ROOT, 'play');
const PORT = +(flag('port') || 8946), ONLY = flag('packs') ? flag('packs').split(',') : null, SHEET = flag('sheet');
const CHROME = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe'].find(f => fs.existsSync(f));

// Which module wears each pack, and the sector whose sky stands behind it (a module that suits the pack's name).
const LOOK = {
  turquoise: ['dock', 'home'], ocean: ['habitat', 'thessaly'], rose: ['plaza', 'aurelia'], emerald: ['comms', 'keth'],
  harvest: ['hydro', 'home'], desert_sun: ['solar', 'aurelia'], royal_purple: ['bank', 'sable'], sunset: ['cantina', 'marrow'],
  cherry_blossom: ['rec', 'aurelia'], midnight: ['observatory', 'sable'], coral_reef: ['menagerie', 'thessaly'], jade: ['school', 'keth'],
  candy: ['market', 'oros'], festival: ['plaza', 'kessler'], forge: ['refinery', 'marrow'], lapis: ['customs', 'sable'],
  harvest_moon: ['quarters', 'oros'], gold_leaf: ['hub', 'aurelia'], frost: ['fuel', 'thessaly'], obsidian: ['reactor', 'kessler'],
  storm: ['security', 'kessler'], laurel: ['clinic', 'home'], lantern_night: ['cantina', 'oros'], winter_solstice: ['gate', 'home'],
  imperial: ['hub', 'marrow'], aurora: ['observatory', 'keth'], champion: ['shipyard', 'kessler'],
};

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.webp': 'image/webp' };
const srv = http.createServer((q, r) => {
  const p = decodeURIComponent(q.url.split('?')[0]);
  if (p === '/') { r.writeHead(200, { 'content-type': 'text/html' }); return r.end('<!doctype html><meta charset="utf-8"><body style="margin:0;background:#000"><script src="/js/packs-data.js"></script><script src="/js/packs.js"></script>'); }
  const f = path.join(PLAY, p);
  if (!f.startsWith(PLAY) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' }); fs.createReadStream(f).pipe(r);
}).listen(PORT);

// Drawn in the page: one card. Kept to plain canvas work so it reads like the game's own drawing.
function drawCard(pack, mod, sky, seedN) {
  const W = 480, H = 320, TAU = Math.PI * 2;
  let seed = seedN >>> 0 || 1;
  const rnd = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return ((seed >>> 0) % 100000) / 100000; };
  const rgb = hex => { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  const rgba = (hex, a) => { const [r, g, b] = rgb(hex); return `rgba(${r},${g},${b},${a})`; };
  const load = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error(src)); i.src = src; });
  return (async () => {
    const [img, neb] = await Promise.all([load(`/assets/art/modules/512/${mod}@3.webp`), load(`/assets/art/nebula/960/${sky}.webp`)]);
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d');
    // deep space, the sector's nebula, the pack's colour through it
    g.fillStyle = '#04060E'; g.fillRect(0, 0, W, H);
    const s = Math.max(W / neb.width, H / neb.height) * 1.25, nw = neb.width * s, nh = neb.height * s;
    g.globalAlpha = 0.8; g.drawImage(neb, (W - nw) * (0.3 + rnd() * 0.4), (H - nh) * (0.3 + rnd() * 0.4), nw, nh); g.globalAlpha = 1;
    g.globalCompositeOperation = 'color'; g.fillStyle = rgba(pack.roof, 0.42); g.fillRect(0, 0, W, H);
    g.globalCompositeOperation = 'multiply'; g.fillStyle = 'rgba(70,78,110,1)'; g.fillRect(0, 0, W, H);
    g.globalCompositeOperation = 'source-over';
    for (let i = 0; i < 150; i++) {   // stars
      const x = rnd() * W, y = rnd() * H, r = rnd() < 0.08 ? 1.3 : 0.6, a = 0.35 + rnd() * 0.6;
      g.fillStyle = `rgba(${rnd() < 0.3 ? '255,236,210' : '220,232,255'},${a})`; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
    }
    // the module, dyed by the game's own code, on a glow of its trim
    const dyed = Packs.paint(img, pack.id, null, mod + '@3') || img;
    const d = document.createElement('canvas'); d.width = dyed.width; d.height = dyed.height; const dg = d.getContext('2d'); dg.drawImage(dyed, 0, 0);
    const px = dg.getImageData(0, 0, d.width, d.height).data;
    let x0 = d.width, y0 = d.height, x1 = 0, y1 = 0;
    for (let y = 0; y < d.height; y += 2) for (let x = 0; x < d.width; x += 2) if (px[(y * d.width + x) * 4 + 3] > 24) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    const bw = Math.max(1, x1 - x0), bh = Math.max(1, y1 - y0), k = Math.min(400 / bw, 268 / bh), mw = bw * k, mh = bh * k;
    const mx = (W - mw) / 2, my = (H - mh) / 2 + 12;
    const glow = g.createRadialGradient(W / 2, my + mh * 0.62, 0, W / 2, my + mh * 0.62, mw * 0.62);
    glow.addColorStop(0, rgba(pack.trim, 0.5)); glow.addColorStop(0.5, rgba(pack.trim, 0.14)); glow.addColorStop(1, rgba(pack.trim, 0));
    g.globalCompositeOperation = 'lighter'; g.fillStyle = glow; g.fillRect(0, 0, W, H); g.globalCompositeOperation = 'source-over';
    g.save(); g.shadowColor = rgba(pack.trim, 0.55); g.shadowBlur = 22; g.drawImage(d, x0, y0, bw, bh, mx, my, mw, mh); g.restore();
    // the pack's light over all of it
    if (pack.wash) { g.fillStyle = `rgba(${pack.wash[0]},${pack.wash[1]},${pack.wash[2]},${Math.min(0.2, pack.wash[3] * 1.8)})`; g.fillRect(0, 0, W, H); }
    // what drifts past (engine/dress.js KINDS, drawn larger for a card)
    const P = {
      stardust: { n: 46, c: ['#FFFFFF', '#CFE4FF', '#FFE9C2'] }, comet_ice: { n: 22, c: ['#E6F7FF', '#A8DEFF', '#FFFFFF'] },
      ion: { n: 30, c: ['#7FF6FF', '#4FB8FF', '#D6F6FF'] }, meteors: { n: 6, c: ['#FFE6B8', '#FFFFFF'] },
      solar_wind: { n: 26, c: ['#FFE2A8', '#FFC870'] }, nebula: { n: 9, c: ['#B07CFF', '#FF7EC8', '#6FD8FF'] },
      aurora: { n: 7, c: ['#4CFFB4', '#7FE0FF', '#B48CFF'] }, plasma: { n: 16, c: ['#FF8AE2', '#8AD8FF', '#C9A0FF'] },
      sparkle: { n: 22, c: ['#FFF6C8', '#FFFFFF'] }, embers: { n: 30, c: ['#FFB04A', '#FF7A2A'] },
    }[pack.particles];
    g.globalCompositeOperation = 'lighter';
    for (let i = 0; P && i < P.n; i++) {
      const c = P.c[i % P.c.length], x = rnd() * W, y = rnd() * H, z = 0.6 + rnd() * 0.8;
      const blob = (r, a, core) => { const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, rgba(c, a)); gr.addColorStop(core, rgba(c, a * 0.6)); gr.addColorStop(1, rgba(c, 0)); g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2); };
      switch (pack.particles) {
        case 'stardust': blob(3.2 * z, 0.95, 0.3); break;
        case 'embers': blob(3.4 * z, 0.9, 0.3); break;
        case 'ion': blob(4.5 * z, 1, 0.18); g.fillStyle = 'rgba(255,255,255,.9)'; g.fillRect(x - 0.7, y - 0.7, 1.4, 1.4); break;
        case 'nebula': blob(48 * z, 0.16, 0.45); break;
        case 'plasma': {
          const r = 8 * z, gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, rgba(c, 0.1)); gr.addColorStop(0.62, rgba(c, 0.3)); gr.addColorStop(0.82, rgba(c, 0.9)); gr.addColorStop(1, rgba(c, 0));
          g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2); g.fillStyle = 'rgba(255,255,255,.7)'; g.beginPath(); g.arc(x - r * 0.3, y - r * 0.3, r * 0.14, 0, TAU); g.fill(); break;
        }
        case 'comet_ice': case 'sparkle': {
          const r = (pack.particles === 'sparkle' ? 7 : 6) * z, rot = rnd() * TAU, arms = pack.particles === 'sparkle' ? 2 : 3;
          blob(r * 0.7, 0.8, 0.3); g.strokeStyle = rgba(c, 0.95); g.lineWidth = 1.3; g.lineCap = 'round';
          for (let a = 0; a < arms; a++) { const t = rot + a * Math.PI / arms, dx = Math.cos(t) * r, dy = Math.sin(t) * r; g.beginPath(); g.moveTo(x - dx, y - dy); g.lineTo(x + dx, y + dy); g.stroke(); }
          break;
        }
        case 'meteors': case 'solar_wind': {
          const len = (pack.particles === 'meteors' ? 70 : 46) * z, t = pack.particles === 'meteors' ? 0.72 : 0.12, ex = x + Math.cos(t) * len, ey = y + Math.sin(t) * len;
          const gr = g.createLinearGradient(x, y, ex, ey); gr.addColorStop(0, rgba(c, 0)); gr.addColorStop(1, rgba(c, pack.particles === 'meteors' ? 0.95 : 0.4));
          g.strokeStyle = gr; g.lineWidth = pack.particles === 'meteors' ? 2 : 1.2; g.lineCap = 'round'; g.beginPath(); g.moveTo(x, y); g.lineTo(ex, ey); g.stroke();
          if (pack.particles === 'meteors') { const hd = g.createRadialGradient(ex, ey, 0, ex, ey, 5); hd.addColorStop(0, 'rgba(255,255,255,1)'); hd.addColorStop(1, rgba(c, 0)); g.fillStyle = hd; g.fillRect(ex - 5, ey - 5, 10, 10); }
          break;
        }
        case 'aurora': {
          const w = 30 * z, h = 150 * z, gx = g.createLinearGradient(x - w, 0, x + w, 0); gx.addColorStop(0, rgba(c, 0)); gx.addColorStop(0.5, rgba(c, 0.26)); gx.addColorStop(1, rgba(c, 0));
          g.save(); g.translate(x, y); g.transform(1, 0, -0.25, 1, 0, 0); g.translate(-x, -y); g.fillStyle = gx; g.fillRect(x - w, y - h / 2, w * 2, h); g.restore(); break;
        }
      }
    }
    g.globalCompositeOperation = 'source-over';
    // a lens's edge: darker corners, a breath of light from the top
    const v = g.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, W * 0.68); v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,0.6)');
    g.fillStyle = v; g.fillRect(0, 0, W, H);
    const top = g.createLinearGradient(0, 0, 0, H * 0.4); top.addColorStop(0, 'rgba(255,255,255,0.06)'); top.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = top; g.fillRect(0, 0, W, H * 0.4);
    return cv.toDataURL('image/webp', 0.86);
  })();
}

(async () => {
  if (!CHROME) throw new Error('Chrome not found');
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--hide-scrollbars'] });
  const page = await browser.newPage(), errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'load' });
  const packs = await page.evaluate(() => PACKS.map(p => ({ id: p.id, roof: p.roof, trim: p.trim, wash: p.wash || null, particles: p.particles })));
  const out = [];
  for (const [i, p] of packs.entries()) {
    if (ONLY && !ONLY.includes(p.id)) continue;
    const [mod, sky] = LOOK[p.id] || ['hub', 'home'];
    const url = await page.evaluate(`(${drawCard})(${JSON.stringify(p)}, ${JSON.stringify(mod)}, ${JSON.stringify(sky)}, ${0x9E3779B9 ^ (i * 2654435761)})`);
    const dir = path.join(PLAY, 'assets', 'art', 'packs', p.id); fs.mkdirSync(dir, { recursive: true });
    const buf = Buffer.from(url.split(',')[1], 'base64'); fs.writeFileSync(path.join(dir, 'station.webp'), buf);
    out.push({ id: p.id, url }); console.log(`${p.id}: ${mod} in ${sky}, ${p.particles}, ${(buf.length / 1024).toFixed(0)} KB`);
  }
  if (SHEET) {   // every card on one sheet, to look at by eye
    const sheet = await page.evaluate(async (list) => {
      const cols = 4, W = 480, H = 320, cv = document.createElement('canvas'); cv.width = cols * W; cv.height = Math.ceil(list.length / cols) * (H + 24);
      const g = cv.getContext('2d'); g.fillStyle = '#111'; g.fillRect(0, 0, cv.width, cv.height); g.font = '16px sans-serif'; g.fillStyle = '#ddd';
      for (const [i, c] of list.entries()) {
        const im = new Image(); im.src = c.url; await im.decode();
        const x = (i % cols) * W, y = Math.floor(i / cols) * (H + 24);
        g.drawImage(im, x, y + 24); g.fillText(c.id, x + 6, y + 18);
      }
      return cv.toDataURL('image/jpeg', 0.85);
    }, out);
    fs.mkdirSync(path.dirname(path.resolve(SHEET)), { recursive: true });
    fs.writeFileSync(SHEET, Buffer.from(sheet.split(',')[1], 'base64'));
  }
  await browser.close(); srv.close();
  if (errs.length) { console.error(errs.join('\n')); process.exit(1); }
  console.log(`${out.length} cards written`);
})().catch(e => { console.error(String(e && e.stack || e).slice(0, 800)); try { srv.close(); } catch (x) { /* closed */ } process.exit(1); });
