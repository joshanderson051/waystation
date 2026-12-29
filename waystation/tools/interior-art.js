// Adds the module interiors (the "Look inside" cutaways) to the game: the deck pictures, the people who walk them and
// the data the viewer reads.
//   node tools/interior-art.js <folder holding interiors.json> [--prune]
// The folder is what Build the Ages writes for Port Solace (masters/portsolace-interiors/web):
//   interiors.json                      { buildings: { <module id>: { name, decks: [ { src: "<id>/deck-N", crop, far, near, ... cast } ] } },
//                                         crew: { <person id>: rig } }
//   <module id>/deck-N.webp             the deck's picture, and deck-N-768.webp, the 768 wide copy phones load
//   crew/<person id>/<part>.webp        one picture for each part the person's rig names
//   crew/<person id>/front.webp, quarter.webp   the person from the front and at three-quarters, when the rig says
//                                       "front": true (and "quarter": true): the puppet turns through them
//   crew/<person id>/person.glb         the person as a real three-dimensional figure, when the rig says "model": true
//                                       (in interiors.json or in the person's own crew/<person id>/rig.json)
// This copies the pictures to play/assets/art/interiors/<module id>/ and play/assets/art/crew/<person id>/ and writes
// play/js/interiors-data.js (window.INTERIORS), which play/js/ui/interiors.js loads the first time a module is selected.
// Nothing is copied unless the whole set passes its checks. Run it again whenever the folder gains modules or people:
// a file that has not changed is left alone, and the data file is written whole each time. A picture the set no longer
// names stays where it is and is listed; --prune deletes those.
// People with a model are drawn as real figures (play/js/ui/interior-3d.js); everybody else, and anybody whose rig
// names a model that is not in the folder, stays the jointed puppet. When at least one model goes out, so does
// tools/interior-3d/actions.glb (the standing, talking and waving every figure shares; Build the Ages'
// art/interiors/actions.glb) as play/assets/art/crew/actions.glb. A model or the shared file that the set no longer
// uses is deleted without --prune: they are megabytes nobody would be shown.
'use strict';
const fs = require('fs'), path = require('path');
const args = process.argv.slice(2), SRC = args.find(a => !a.startsWith('--')), PRUNE = args.includes('--prune');
const PLAY = path.join(__dirname, '..', 'play'), ART = path.join(PLAY, 'assets', 'art'), OUT = path.join(PLAY, 'js', 'interiors-data.js');
const SMALL = 768;
if (!SRC || !fs.existsSync(path.join(SRC, 'interiors.json'))) { console.error('usage: node tools/interior-art.js <folder with interiors.json> [--prune]'); process.exit(2); }
const data = JSON.parse(fs.readFileSync(path.join(SRC, 'interiors.json'), 'utf8'));
const problems = [], bad = s => problems.push(s);
const isNum = v => typeof v === 'number' && Number.isFinite(v), isPair = v => Array.isArray(v) && v.length === 2 && v.every(isNum);
const safe = s => typeof s === 'string' && /^[a-z0-9][a-z0-9_-]*(\/[a-z0-9][a-z0-9_-]*)*$/i.test(s);

// the width and height a WebP file states in its header
function webpSize(file) {
  const fd = fs.openSync(file, 'r'), b = Buffer.alloc(32); fs.readSync(fd, b, 0, 32, 0); fs.closeSync(fd);
  if (b.toString('latin1', 0, 4) !== 'RIFF' || b.toString('latin1', 8, 12) !== 'WEBP') return null;
  const kind = b.toString('latin1', 12, 16);
  if (kind === 'VP8 ') return { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
  if (kind === 'VP8L') { const n = b.readUInt32LE(21); return { w: (n & 0x3fff) + 1, h: ((n >>> 14) & 0x3fff) + 1 }; }
  if (kind === 'VP8X') return { w: b.readUIntLE(24, 3) + 1, h: b.readUIntLE(27, 3) + 1 };
  return null;
}

// the modules this game has, as the art pack lists them (the list tools/level-art.js checks against)
const pack = (() => {
  try {
    const src = fs.readFileSync(path.join(PLAY, 'js', 'artpack.js'), 'utf8'), NL = src.includes('\r\n') ? '\r\n' : '\n';
    const a = src.indexOf('const ARTPACK = '), b = src.indexOf(';' + NL + 'ARTPACK.url', a);
    return new Set(JSON.parse(src.slice(a + 16, b)).groups.modules.ids.filter(id => !id.includes('@')));
  } catch (e) { return null; }
})();
if (!pack) bad('play/js/artpack.js no longer has the shape the module list is read from');

const buildings = data.buildings && typeof data.buildings === 'object' ? data.buildings : {}, crew = data.crew && typeof data.crew === 'object' ? data.crew : {};
if (!Object.keys(buildings).length) bad('interiors.json names no buildings');
const copies = [];   // [from, to (under play/assets/art)]
const notes = [];
let width = 0, deckCount = 0;
for (const [id, b] of Object.entries(buildings)) {
  const at = `building ${id}`;
  if (!safe(id) || id.includes('/')) { bad(`${at}: not a usable id`); continue; }
  if (pack && !pack.has(id)) bad(`${at}: this game has no such module`);
  if (!b || typeof b.name !== 'string' || !b.name) bad(`${at}: no name`);
  const decks = b && Array.isArray(b.decks) ? b.decks : [];
  if (decks.length < 1 || decks.length > 3) bad(`${at}: ${decks.length} decks (a module has one for each of its levels, three at most)`);
  decks.forEach((d, i) => {
    const dk = `${at} deck ${i + 1}`;
    if (!d || typeof d !== 'object') return bad(`${dk}: not a deck`);
    for (const k of ['far', 'near', 'hFar', 'hNear', 'signY']) if (!isNum(d[k])) bad(`${dk}: ${k} is not a number`);
    for (const k of ['crop', 'hatch']) if (!isPair(d[k])) bad(`${dk}: ${k} is not a pair of numbers`);
    if (typeof d.name !== 'string' || !d.name) bad(`${dk}: no name`);
    // the player buys levels, so a deck is named by its level, as the worlds' floors are ("Level 2 · Banking hall"),
    // matching the sheet's "Level 3 adds: ..." line
    else d.name = d.name.replace(/^\s*deck\s*(\d+)/i, 'Level $1');
    // a post (where somebody who works here stands; ui/interior-view.js readPost) is checked as Build the Ages' build checks it
    for (const c of Array.isArray(d.cast) ? d.cast : []) {
      const p = c && c.post; if (p === undefined) continue; const pk = `${dk} ${c.who} post`;
      if (!p || typeof p !== 'object' || !isNum(p.x) || !isNum(p.z) || p.z < -1.5 || p.z > 1) bad(`${pk}: needs x and z (z from -1.5 to 1)`);
      else if (!(['out', 'in', 'left', 'right'].includes(p.face) || isNum(p.face)) || !['serve', 'work', 'stand', 'sit', 'kneel'].includes(p.act)) bad(`${pk}: face ${p.face} / act ${p.act}`);
      else if (p.hide !== undefined && !(isNum(p.hide) && p.hide < d.far + (d.near - d.far) * p.z - 20)) bad(`${pk}: hide ${p.hide} is not above the feet`);
    }
    if (!Array.isArray(d.rooms) || !d.rooms.length || !d.rooms.every(r => Array.isArray(r) && isNum(r[0]) && typeof r[1] === 'string')) bad(`${dk}: rooms must be [x, name] pairs`);
    if (!Array.isArray(d.cast) || !d.cast.length) bad(`${dk}: nobody is cast on it`);
    for (const c of Array.isArray(d.cast) ? d.cast : []) if (!c || !crew[c.who]) bad(`${dk}: cast names ${c && c.who}, who is not in crew`);
    if (!safe(d.src)) return bad(`${dk}: src ${JSON.stringify(d.src)} is not a usable path`);
    for (const [suffix, want] of [['', 0], [`-${SMALL}`, SMALL]]) {
      const from = path.join(SRC, `${d.src}${suffix}.webp`);
      if (!fs.existsSync(from)) { bad(`${dk}: missing ${from}`); continue; }
      const size = webpSize(from);
      if (!size) { bad(`${dk}: ${from} is not a WebP picture`); continue; }
      if (want && size.w !== want) bad(`${dk}: ${from} is ${size.w} wide, not ${want}`);
      if (!want) { if (!width) width = size.w; else if (size.w !== width) bad(`${dk}: ${from} is ${size.w} wide, the others ${width}`); if (isPair(d.crop) && (d.crop[0] < 0 || d.crop[1] > size.h || d.crop[0] >= d.crop[1])) bad(`${dk}: crop ${d.crop} does not fit a picture ${size.h} high`); }
      copies.push([from, path.join('interiors', `${d.src}${suffix}.webp`)]);
    }
    deckCount++;
  });
}
for (const [id, rig] of Object.entries(crew)) {
  const at = `person ${id}`;
  if (!safe(id) || id.includes('/')) { bad(`${at}: not a usable id`); continue; }
  const parts = rig && rig.parts && typeof rig.parts === 'object' ? Object.keys(rig.parts) : [];
  if (!parts.length) { bad(`${at}: the rig names no parts`); continue; }
  for (const part of parts) {
    if (!safe(part) || part.includes('/')) { bad(`${at}: part ${JSON.stringify(part)} is not a usable name`); continue; }
    const from = path.join(SRC, 'crew', id, `${part}.webp`);
    if (!fs.existsSync(from)) bad(`${at}: missing ${from}`); else if (!webpSize(from)) bad(`${at}: ${from} is not a WebP picture`); else copies.push([from, path.join('crew', id, `${part}.webp`)]);
  }
  // What the rig may also name, as Build the Ages' build-game.mjs takes it: the picture from the front, the three-quarter
  // one (only with a front to turn to) and the model. One that is named and not in the folder goes out of the data, so
  // the game never asks for it. The person's own rig.json may say it too (the tools that make these write it there).
  let own = {}; try { own = JSON.parse(fs.readFileSync(path.join(SRC, 'crew', id, 'rig.json'), 'utf8')) || {}; } catch (e) { own = {}; }
  const out = Object.assign({}, rig), has = (k, name, pic) => {
    if (!(rig[k] || own[k])) { delete out[k]; return false; }
    const from = path.join(SRC, 'crew', id, name);
    if (fs.existsSync(from) && (!pic || webpSize(from))) { out[k] = true; copies.push([from, path.join('crew', id, name)]); return true; }
    delete out[k]; notes.push(`${id}: the rig names ${name}, which is not in the folder: left out`); return false;
  };
  const front = has('front', 'front.webp', true);
  if (front) has('quarter', 'quarter.webp', true); else delete out.quarter;
  has('model', 'person.glb', false);
  crew[id] = out;
}
// the standing, talking and waving every real figure shares
const models = Object.keys(crew).filter(id => crew[id] && crew[id].model);
if (models.length) {
  const from = path.join(__dirname, 'interior-3d', 'actions.glb');
  if (fs.existsSync(from)) copies.push([from, path.join('crew', 'actions.glb')]); else bad(`${models.length} people have a model and ${from} is missing`);
}
if (problems.length) { console.error(`not copied: ${problems.length} problem${problems.length === 1 ? '' : 's'} in ${SRC}`); for (const p of problems) console.error('  ' + p); process.exit(1); }

// copy what is new or changed
let copied = 0, same = 0, bytes = 0, deckBytes = 0, modelBytes = 0;
const wanted = new Set();
for (const [from, rel] of copies) {
  const to = path.join(ART, rel), buf = fs.readFileSync(from);
  wanted.add(path.resolve(to)); bytes += buf.length; if (rel.startsWith('interiors')) deckBytes += buf.length; if (rel.endsWith('.glb')) modelBytes += buf.length;
  if (fs.existsSync(to) && fs.statSync(to).size === buf.length && fs.readFileSync(to).equals(buf)) { same++; continue; }
  fs.mkdirSync(path.dirname(to), { recursive: true }); fs.writeFileSync(to, buf); copied++;
}
// what an earlier set left behind
const stray = [];
const walk = dir => { if (!fs.existsSync(dir)) return; for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p); else if (!wanted.has(path.resolve(p))) stray.push(p); } };
walk(path.join(ART, 'interiors')); walk(path.join(ART, 'crew'));
const drop = p => { fs.unlinkSync(p); let d = path.dirname(p); while (d.startsWith(ART + path.sep) && !fs.readdirSync(d).length) { fs.rmdirSync(d); d = path.dirname(d); } };
// a model nobody is shown any more goes at once; a picture waits for --prune
const gone = stray.filter(p => p.toLowerCase().endsWith('.glb'));
for (const p of gone) { drop(p); stray.splice(stray.indexOf(p), 1); }
if (PRUNE) for (const p of stray) drop(p);

// the data file: one building and one person to a line, so a new module reads as one added line
const line = (k, v) => `    ${JSON.stringify(k)}: ${JSON.stringify(v)}`;
const sorted = o => Object.keys(o).sort().map(k => line(k, o[k])).join(',\n');
// the insides made of borrowed floors ("rooms") are written by Build the Ages' tools/interior-borrow.mjs: kept as they are
const lent = fs.existsSync(OUT) ? /,\n  "rooms": \{\n[\s\S]*?\n  \}(?=\n\};)/.exec(fs.readFileSync(OUT, 'utf8').replace(/\r\n/g, '\n')) : null;
const js = '// Written by tools/interior-art.js from interiors.json (Build the Ages, masters/portsolace-interiors/web). Not edited by\n' +
  '// hand: run the tool again. Loaded by ui/interiors.js the first time a module is selected, not with the page.\n' +
  `window.INTERIORS = {\n  "width": ${width},\n  "small": ${SMALL},\n  "buildings": {\n${sorted(buildings)}\n  },\n  "crew": {\n${sorted(crew)}\n  }${lent ? lent[0] : ''}\n};\n`;
const wrote = !fs.existsSync(OUT) || fs.readFileSync(OUT, 'utf8') !== js;
if (wrote) fs.writeFileSync(OUT, js);

const mb = n => (n / 1048576).toFixed(2) + ' MB', nB = Object.keys(buildings).length, nC = Object.keys(crew).length;
console.log(`interiors: ${nB} module${nB === 1 ? '' : 's'} (${deckCount} decks, ${mb(deckBytes)}; ${mb(deckBytes / nB)} a module) and ${nC} people (${mb(bytes - deckBytes)})`);
console.log(`  ${copies.length} files, ${mb(bytes)}: ${copied} copied, ${same} already there`);
console.log(models.length ? `  real figures: ${models.length} of ${nC} people (${models.join(', ')}), ${mb(modelBytes)} with the shared actions.glb; the others are puppets` : '  real figures: none (no person has a model yet): everybody is a puppet, and no model file is in the game');
for (const n of notes) console.log('  ' + n);
if (gone.length) { console.log(`  ${gone.length} model file${gone.length === 1 ? '' : 's'} no longer used, deleted:`); for (const p of gone) console.log('    ' + path.relative(PLAY, p)); }
console.log(`  play/js/interiors-data.js ${wrote ? 'written' : 'unchanged'} (${(Buffer.byteLength(js) / 1024).toFixed(1)} KB): ${Object.keys(buildings).sort().join(', ')}`);
if (stray.length) { console.log(`  ${stray.length} file${stray.length === 1 ? '' : 's'} the set no longer names ${PRUNE ? 'deleted' : 'left in place (run with --prune to delete)'}:`); for (const p of stray.slice(0, 20)) console.log('    ' + path.relative(PLAY, p)); }
