// Tiny static server for local play. No dependencies.
//   node serve.js                            -> http://localhost:8787/          (landing)  /play/ (game)
//   node serve.js --port 8788 --base /waystation
//       serves the same folder under a path prefix, the way a GitHub Pages project site does,
//       so relative links can be checked before deploying.
// Directories resolve to their index.html; missing files get 404.html.
const http = require('http'), fs = require('fs'), path = require('path');
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const root = __dirname;
const port = Number(opt('--port', process.env.PORT || 8787));
let base = String(opt('--base', process.env.BASE || '/')).replace(/^\/+|\/+$/g, '');
base = base ? `/${base}/` : '/';
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8', '.md': 'text/markdown; charset=utf-8',
};
// The Bridge admin's passphrase hash is not in the published page (security release 1220). Served locally, the game page gets
// the tag from the Build the Ages checkout beside this repository (its platform/play/index.html), when there is one.
const ADMIN_TAG = (() => {
  try {
    const src = fs.readFileSync(path.join(root, '..', '..', 'buildtheages', 'platform', 'play', 'index.html'), 'utf8');
    const m = src.match(/<meta name="portsolace-admin" content="sha256:[0-9a-f]{64}">/);
    return m ? m[0] : '';
  } catch (e) { return ''; }
})();
const PLAY_PAGE = path.join(root, 'play', 'index.html');
function send(res, status, file) {
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('not found'); }
    if (ADMIN_TAG && file === PLAY_PAGE && !/name="portsolace-admin"/.test(String(data))) data = Buffer.from(String(data).replace('</head>', `${ADMIN_TAG}\n</head>`));
    // The pages' Content-Security-Policy names only the real Workers; served here, a Worker on this machine is allowed too, so
    // 'portsolace.account.config' can point the game at a local account Worker. The published pages are unchanged.
    if (file.endsWith('.html')) data = Buffer.from(String(data).replace(/(<meta http-equiv="Content-Security-Policy" content="[^"]*?connect-src )/i, '$1http://localhost:* http://127.0.0.1:* '));
    res.writeHead(status, { 'Content-Type': types[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(data);
  });
}
http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (base !== '/') {
    if (p === base.slice(0, -1)) { res.writeHead(302, { Location: base }); return res.end(); }
    if (!p.startsWith(base)) return send(res, 404, path.join(root, '404.html'));
    p = '/' + p.slice(base.length);
  }
  let file = path.normalize(path.join(root, p));
  if (!file.startsWith(root)) { res.writeHead(403); return res.end(); }
  fs.stat(file, (err, st) => {
    if (!err && st.isDirectory()) {
      if (!p.endsWith('/')) { res.writeHead(302, { Location: base.slice(0, -1) + p + '/' }); return res.end(); }
      file = path.join(file, 'index.html');
    }
    fs.access(file, e => e ? send(res, 404, path.join(root, '404.html')) : send(res, 200, file));
  });
}).listen(port, () => console.log(`Port Solace running at http://localhost:${port}${base}`));
