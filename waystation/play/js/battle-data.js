// ============================================================
// PORT SOLACE v2 — battle-data.js: the battle content (BATTLES.md sections 2, 3, 7, 8), Port Solace's counterpart of a
// Build the Ages world's games/<id>/content/battle.js, in the same shape. Names, looks, lore and words only: every number
// lives in the battle core (js/battle-core.js). `look` is for the art queue (one image prompt per unit, hero and defence
// level: bright, saturated, high-contrast stylised sci-fi, the team colour on armour panels; never a copy of any existing
// game's characters); `note` is the player's "Learn more".
//
// Port Solace extras (read by this game's copies of the battle code, ignored by the core):
//   style   'space': the drawn stand-ins in js/battle-pieces.js are metal barriers, turrets and mines, not timber and stone
//   field   the fight screen's ground: station deck plating over the battle map, open space and the sector's nebula
//           beyond it (ui/battle-view.js reads world.field; js/battle.js adds `backdrop`, the active sector's nebula)
//
// Exports (global): BATTLE
// ============================================================
'use strict';

const BATTLE = {
  style: 'space',
  projectile: 'laser',   // cyan laser bolts from troops and turrets (ui/battle-view.js)
  teamColour: '#FF7A1A',            // the player's own: hot orange, the colour of Port Solace's hazard paint
  rivalColour: '#2FB4FF',           // the defenders': electric blue
  walls: { set: 2, space: true, crown: 'tex', top: true, rubble: true },   // one wall material at every level (BATTLES.md 25): hull plating of set 2 with an energy barrier on top; js/battle-pieces.js look()
  field: {
    background: '#04060C',          // open space round the station (behind the nebula)
    deck: '#9DB0C4',                // the deck plates under the battle map: bright, so the troops stand out
    deckLight: '#B8C8D8',           // the lighter panels among them
    plates: true,                   // panels, bolts and guide lights painted by ui/battle-view.js (paintGround)
    seam: '#5F7186',                // the seams between plates
    edge: '#4A5868',                // the slab's side where the deck ends
    light: '#5FD3FF',               // guide lights along the deck's edge
    shade: '#02040A',               // the dark laid over the space beyond the deck
  },
  units: {
    line: {
      name: 'Deck Marine', plural: 'Deck Marines',
      look: 'A station deck marine in a sleek armoured combat suit: rounded matte-grey under-armour with bold chest, shoulder and shin plates painted in the team colour, a full helmet with a wide glowing cyan visor and a small antenna, magnetic boots with chunky soles, a utility belt with two grenades. He holds a compact bullpup carbine with a short glowing energy cell and a red laser sight, braced at the shoulder. Bright, saturated, high-contrast stylised sci-fi, bold readable silhouette, clean shapes, strong rim light.',
      note: 'Deck marines guard a station\'s corridors and docking rings. Their boots lock to the deck so they keep their footing when the gravity plating flickers.',
    },
    ranged: {
      name: 'Marksman', plural: 'Marksmen',
      look: 'A station marksman in light scout armour: slim plates in the team colour on the shoulders and forearms over a dark flexible bodysuit, a hooded cape of grey thermal cloth, a helmet with a single tall targeting lens glowing amber. She carries a very long rail rifle almost twice her height, with twin parallel rails, coils glowing electric blue along the barrel, a folding bipod and a long scope. Bright, saturated, high-contrast stylised sci-fi, bold readable silhouette, clean shapes, strong rim light.',
      note: 'A rail rifle throws a metal slug along two magnetic rails faster than sound. Station marksmen use them to pick off turrets from the far end of a hangar.',
    },
    shield: {
      name: 'Bulwark', plural: 'Bulwarks',
      look: 'A huge heavy exosuit trooper, twice the bulk of a man: thick slab armour plates in the team colour with black hazard chevrons, hydraulic pistons at the knees and elbows, a small round helmet sunk between massive shoulders with a narrow glowing visor slit. On his left arm a tall rectangular riot tower shield of battered steel, reaching from his boots to his chin, with a narrow armoured-glass viewport and the team colour on its rim; a stubby shock baton in his right fist. Bright, saturated, high-contrast stylised sci-fi, bold readable silhouette, clean shapes, strong rim light.',
      note: 'Bulwark suits were built for loading reactor cores. Fitted with a tower shield, one can walk through turret fire that would stop a squad.',
    },
    raider: {
      name: 'Dart Drone', plural: 'Dart Drones',
      look: 'A small fast hover drone, NOT a person: a sleek arrowhead-shaped hull the size of a dog, plated in the team colour with white racing stripes, a single round glowing cyan sensor eye in the nose, two tiny stub wings each carrying a short twin-barrelled blaster, and a ring of four small downward thrusters glowing hot orange underneath with a faint heat shimmer. It floats a hand\'s width above the deck, tilted forward as if darting. Bright, saturated, high-contrast stylised sci-fi, bold readable silhouette, clean shapes, strong rim light.',
      note: 'Dart drones are cheap, fast and expendable. They skim past the defences and strafe the modules a station lives on.',
    },
    breaker: {
      name: 'Breacher', plural: 'Breachers',
      look: 'A station breaching engineer in a rugged work suit: padded orange-grey coveralls with armour plates in the team colour on chest and knees, a welder\'s helmet with a dark flip-up face plate and a glowing green visor strip, a heavy backpack of gas tanks connected by a thick hose. In both hands a large plasma cutter with a white-hot violet flame jet at its nozzle; three round magnetic breaching charges with blinking red lights clipped to his belt. Bright, saturated, high-contrast stylised sci-fi, bold readable silhouette, clean shapes, strong rim light.',
      note: 'Breachers cut through bulkheads for a living. A plasma cutter and a few shaped charges open a blast barrier faster than any gun.',
    },
    cavalry: {
      name: 'Skimmer', plural: 'Skimmers',
      look: 'A one-seat hover bike with its rider: a long low armoured bike body in the team colour with no wheels, two glowing cyan repulsor pads underneath, a big glowing exhaust at the rear, a small windscreen and a nose-mounted twin cannon. The rider leans forward low over the handlebars in light armour with team-colour shoulder plates and a rounded helmet with a dark visor, a long scarf of grey cloth streaming behind. Floating a hand\'s width above the deck, angled as if banking hard. Bright, saturated, high-contrast stylised sci-fi, bold readable silhouette, clean shapes, strong rim light.',
      note: 'Skimmers ride on repulsor pads, so blast barriers on the deck are no obstacle. Their pilots go straight for a station\'s heavy guns.',
    },
    siege: {
      name: 'Gunship', plural: 'Gunships',
      look: 'A small hovering gunship, NOT a person: a chunky wedge-shaped hull the size of a van, plated in the team colour with white panel lines and a dark cockpit canopy, two angled ducted fans at the sides glowing hot orange, and under its belly a boxy six-tube mortar pod with one tube smoking. Landing struts folded up, warning lights blinking at the wingtips, hovering a little above the deck. Bright, saturated, high-contrast stylised sci-fi, bold readable silhouette, clean shapes, strong rim light.',
      note: 'A gunship lobs mortar shells over walls from far outside a turret\'s reach. It cannot aim at people, only at what is built.',
    },
    healer: {
      name: 'Medic', plural: 'Medics',
      look: 'A station field medic in a light white-and-grey armoured suit with a cross symbol and bands in the team colour on both shoulders, a clear bubble helmet with a soft green interior light, a slim backpack with a glowing green fluid tank. A small round medi-gun drone floats beside her shoulder, shining a green healing beam forward; she holds a handheld scanner in one hand. No weapons. Bright, saturated, high-contrast stylised sci-fi, bold readable silhouette, clean shapes, strong rim light.',
      note: 'Medics keep a strike force on its feet. Their drones spray a mist of medical nanites that seals wounds in seconds.',
    },
  },
  heroes: {
    hero1: {
      name: 'Commander', title: 'Leader of the strike force', ability: 'charge', abilityName: 'Boarding Charge',
      look: 'A station commander in ornate officer\'s armour: polished dark gunmetal plates with gold trim and broad shoulder plates in the team colour, a long dark command coat over the armour, a short cape, no helmet, a confident weathered face with a short grey beard and a glowing cyan earpiece. In his right hand an energy blade, a straight sword whose edge glows white-hot orange; in his left a heavy sidearm pistol. Badges of rank on the chest. Bright, saturated, high-contrast stylised sci-fi, bold readable silhouette, clean shapes, strong rim light, heroic stance.',
      note: 'A commander leads from the front. When the Boarding Charge sounds, the commander cuts through anything in the way.',
    },
    hero2: {
      name: 'Ace', title: 'Interceptor pilot', ability: 'volley', abilityName: 'Strafing Run',
      look: 'A hero interceptor ship, NOT a person: a sleek forward-swept fighter the size of a small car, its hull in the team colour with white racing stripes and a gold ace emblem on the nose, a bubble cockpit with a helmeted pilot visible inside, two long wing cannons with glowing blue muzzles, twin engines blazing hot orange, hovering low and banking. Bright, saturated, high-contrast stylised sci-fi, bold readable silhouette, clean shapes, strong rim light.',
      note: 'Every station boasts of its ace. On a Strafing Run the ace sweeps low over the rival station and rakes its defences with cannon fire.',
    },
  },
  defences: {
    wall: {
      name: 'Blast Barrier',
      look: [
        'One straight section of a station blast barrier, level 1: a row of chunky grey steel crash panels bolted to the deck, waist high, with yellow-and-black hazard stripes along the top edge and small round rivets, a little scuffed.',
        'One straight section of a station blast barrier, level 2: thick armoured slabs of blue-grey alloy, a man\'s height, with angled tops, a narrow glowing cyan light strip along the face and reinforced corner posts.',
        'One straight section of a station blast barrier, level 3: a tall wall of heavy dark armour plate with a shimmering pale blue energy screen along its top, glowing seams, and a broad band painted in the team colour across its face.',
      ],
      note: 'Blast barriers were made to contain explosions in the cargo bays. Bolted in rows, they make a wall an attacker has to cut through or walk round.',
    },
    tower: {
      name: 'Pulse Turret',
      look: [
        'A station pulse turret, level 1: a squat steel pedestal on the deck carrying a small rounded gun head with one short pulse cannon, a red targeting lens and a flashing amber light, cables running down the side.',
        'A station pulse turret, level 2: a taller armoured pedestal with a wider rotating dome and two pulse cannons side by side, glowing blue charge coils around the barrels and a small radar dish on top.',
        'A station pulse turret, level 3: a tall armoured tower with a heavy rotating gun head carrying a long-barrelled pulse cannon crackling with blue energy, armour fins, a sensor array, and plates painted in the team colour.',
      ],
      note: 'Pulse turrets fire a single heavy bolt of charged plasma. Slow to recharge, but one hit stops a Bulwark in its tracks.',
    },
    artillery: {
      name: 'Railgun Battery',
      look: [
        'A station railgun battery, level 1: a low steel platform on the deck with one long twin-rail gun on a swivel mount, angled up, a stack of slug canisters beside it and a blinking warning beacon.',
        'A station railgun battery, level 2: a raised armoured emplacement with a longer twin-rail gun, glowing blue coils along the rails, an ammunition feed belt and heat vents puffing steam.',
        'A station railgun battery, level 3: a massive armoured emplacement with two long railguns side by side crackling with blue lightning, a radar mast, thick cooling pipes and armour plates painted in the team colour.',
      ],
      note: 'A railgun battery lobs its slugs high over the deck so they burst among a crowd of attackers. Too clumsy to hit anything right beside it.',
    },
    trap: {
      name: 'Proximity Mine',
      look: 'A station proximity mine half sunk into the deck plating: a flat round steel disc the size of a dinner plate with a ring of small red lights, one blinking, three short sensor prongs and hazard markings, a second mine shown armed and slightly raised.',
      note: 'Proximity mines lie flush with the deck plates and only show themselves when something steps close.',
    },
    guard: {
      name: 'Security Post',
      look: 'A station security post: a compact armoured prefab cabin with a sliding blast door, a narrow armoured window glowing blue, a rotating red-and-blue alarm light on the roof, a rack of riot shields with their faces in the team colour beside the door, and a small holo-sign reading SECURITY.',
      note: 'Every station keeps a security post or two. When the alarm sounds, its troopers pour out to meet the boarders.',
    },
  },
  rivals: {
    towns: ['Halcyon Ring', 'Meridian Spire', 'Corvid Station', 'Tethys Anchorage', 'Vesper Hold', 'Nadir Deep', 'Orison Gate', 'Kestrel Point',
      'Lumen Platform', 'Asterion Dock', 'Cinder Reach', 'Helix Station', 'Ironwake Haven', 'Saffron Ring', 'Talos Outpost', 'Quill Station',
      'Brightwater Hub', 'Obol Exchange', 'Sable Lantern', 'Tamsin\'s Rest', 'Paragon Yard', 'Rook Station', 'Cassiel Ring', 'Driftmark',
      'Ember Spindle', 'Farhaven', 'Gallows Point', 'Harrow Deep', 'Icarus Terminal', 'Juniper Station', 'Kepler Landing', 'Lodestar Hold',
      'Magellan Ring', 'Northwatch', 'Osprey Platform', 'Perihelion', 'Quarry Nine', 'Redline Dock', 'Sentinel Ring', 'Thule Station',
      'Umbra Anchorage', 'Valiant Spire', 'Wayfarer Hub', 'Xanthe Port', 'Yarrow Station', 'Zenith Ring', 'Aphelion Yard', 'Borealis Dock',
      'Cobalt Haven', 'Dawnspire', 'Eclipse Station', 'Fulcrum Point', 'Granite Ring', 'Hollow Moon', 'Ion Harbour', 'Jasper Station',
      'Keystone Ring', 'Lattice Deep', 'Mooring Seven', 'Nova Gate', 'Oriel Station', 'Pallas Dock'],
    leaders: ['Commander Ines Varga', 'Captain Teodor Hale', 'Station Master Rhea Okafor', 'Captain Malik Danso', 'Commander Yuki Arden', 'Overseer Petra Lind',
      'Captain Soren Vos', 'Commander Ada Kaufmann', 'Station Master Iker Solano', 'Captain Noor Haddad', 'Commander Levi Strand', 'Captain Mira Castell',
      'Overseer Tomas Reyes', 'Commander Zara Quinn', 'Captain Elias Brandt', 'Station Master Juno Achebe', 'Captain Felix Moreau', 'Commander Hana Sato',
      'Overseer Bram Holt', 'Captain Talia Ferro', 'Commander Oskar Nyberg', 'Captain Priya Raman', 'Station Master Dario Lenz', 'Commander Ilse Varn',
      'Captain Rafe Okoro', 'Overseer Selma Kade', 'Commander Anton Marek', 'Captain Lina Bakker', 'Station Master Cyrus Vale', 'Commander Esme Dray',
      'Captain Ondine Pryce', 'Commander Tobin Eskola', 'Station Master Nils Abara', 'Captain Renzo Palmgren', 'Overseer Marit Oduya', 'Commander Leila Torvund',
      'Captain Sunniva Cole', 'Overseer Hollis Tane', 'Commander Paz Winther', 'Station Master Edda Mirza', 'Captain Kofi Brennick', 'Commander Joss Ekwall',
      'Overseer Corin Mbeya', 'Captain Anouk Delmar'],
  },
  // the outpost (BATTLES.md section 21; js/fort.js): the battle base apart from the station. Names only; its buildings wear
  // these module pictures (the keep is the hub, the barracks a habitat, the storehouse a warehouse, the watch post security)
  fort: {
    names: { fort: 'Outpost', keep: 'Command Core', barracks: 'Barracks Ring', store: 'Supply Depot', watch: 'Sentry Post', gate: 'Airlock' },
    pictures: {},
  },
  words: {
    marching: 'Launching at', rivalThe: 'the rival station', tooClose: 'Too close to the station. Send them in outside the red line', place: 'station', ground: 'deck', building: 'module',
    battle: 'Battle', battles: 'Battles', attack: 'Launch', findRival: 'Scan for a Rival', raidMode: 'Sortie', rankedMode: 'Ranked sortie', next: 'Next Station',
    scout: 'Scan', deploy: 'Deploy', surrender: 'Retreat',
    army: 'Strike Force', units: 'Troops', heroes: 'Officers', train: 'Muster', camp: 'Hangar',
    defences: 'Defences', townCentre: 'Command Hub',
    trophies: 'Trophies', medals: 'Medals', league: 'League', season: 'Season', leaderboard: 'Fleet Rankings',
    rival: 'Rival Station', victory: 'Victory', defeat: 'Defeat', stars: 'Stars', loot: 'Salvage',
    truce: 'Shield', log: 'Comms Log', replay: 'Replay', rewards: 'Rewards',
  },
};
if (typeof window !== 'undefined') window.BATTLE = BATTLE;
