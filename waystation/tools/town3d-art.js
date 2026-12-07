// Adds the map's people and ships photographed from 3D models (Build the Ages' tools/town-3d) to the game.
//   node tools/town3d-art.js <folder holding town.json> [--prune]
// The folder is what Build the Ages writes for Port Solace (masters/portsolace-town/web):
//   town.json                 { grid, people: { <id>: { stride } }, roles: { <part>: [ids] }, ships: { grid, of: { <ship id>: <sheet> } } }
//   people/<id>.webp, -s.webp  sixteen headings of a person's walk and stand (the -s sheet is the lighter one a phone takes)
//   ships/<sheet>.webp, -s.webp  thirty-two headings of a ship
// Copies them to play/assets/art/town/{people,ships}/ and writes play/js/town3d-data.js (window.TOWN3D), which
// engine/folk.js (the dock crews) and engine/traffic.js (the ships) read. Only what town.json names is copied; a sheet
// it no longer names is listed, and --prune deletes it. Without the data file the game keeps its painted crews and ships.
'use strict';
const fs = require('fs'), path = require('path');
const args = process.argv.slice(2), SRC = args.find(a => !a.startsWith('--')), PRUNE = args.includes('--prune');
const PLAY = path.join(__dirname, '..', 'play'), OUT = path.join(PLAY, 'assets', 'art', 'town'), DATA = path.join(PLAY, 'js', 'town3d-data.js');
if (!SRC || !fs.existsSync(path.join(SRC, 'town.json'))) { console.error('usage: node tools/town3d-art.js <folder with town.json> [--prune]'); process.exit(2); }
const t = JSON.parse(fs.readFileSync(path.join(SRC, 'town.json'), 'utf8')), want = new Set(), problems = [];
const people = {}; for (const [id, p] of Object.entries(t.people || {})) if (fs.existsSync(path.join(SRC, 'people', id + '.webp'))) { people[id] = p; want.add('people/' + id); } else problems.push(`person ${id}: no sheet`);
const roles = {}; for (const [r, ids] of Object.entries(t.roles || {})) { const l = ids.filter(id => people[id]); if (l.length) roles[r] = l; }
const of = {}; if (t.ships) for (const [ship, sheet] of Object.entries(t.ships.of || {})) if (fs.existsSync(path.join(SRC, 'ships', sheet + '.webp'))) { of[ship] = sheet; want.add('ships/' + sheet); } else problems.push(`ship ${ship}: no sheet ${sheet}`);
if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
let copied = 0, same = 0, bytes = 0;
for (const w of want) for (const suf of ['', '-s']) {
  const from = path.join(SRC, w + suf + '.webp'), to = path.join(OUT, w + suf + '.webp'); bytes += fs.statSync(from).size;
  fs.mkdirSync(path.dirname(to), { recursive: true });
  if (fs.existsSync(to) && fs.readFileSync(to).equals(fs.readFileSync(from))) { same++; continue; }
  fs.copyFileSync(from, to); copied++;
}
const extra = [];
for (const g of ['people', 'ships']) { const d = path.join(OUT, g); if (fs.existsSync(d)) for (const f of fs.readdirSync(d)) if (!want.has(g + '/' + f.replace(/(-s)?\.webp$/, ''))) extra.push(path.join(d, f)); }
if (PRUNE) for (const f of extra) fs.unlinkSync(f); else if (extra.length) console.log('not named any more (--prune deletes):\n  ' + extra.join('\n  '));
const data = { grid: Object.keys(people).length ? t.grid : null, people, roles, ships: Object.keys(of).length ? { grid: t.ships.grid, of } : null };
fs.writeFileSync(DATA, '// written by tools/town3d-art.js from Build the Ages\' masters/portsolace-town/web: do not edit\nwindow.TOWN3D = ' + JSON.stringify(data) + ';\n');
console.log(`town3d: ${Object.keys(people).length} people, ${Object.keys(of).length} ships on ${new Set(Object.values(of)).size} sheets; ${copied} copied, ${same} already there, ${(bytes / 1048576).toFixed(2)} MB in all`);
