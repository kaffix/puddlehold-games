// The three lands of the draft ("Drei Lande", 13.11.2026 "Land II/III"): each its own map with
// its own mounts, carts, gangs, watch and coup. The next land opens once the points goal of the
// last one is reached and its coup is done; the Fuhrhof by the market takes you there and back.
// Pure data, no imports: world.js, sim.js, gangs.js and main.js read the active land from here.

export const LANDS = [
  {
    id: 'mumpitz',
    props: 'props', // the prop sheet of this land (assets/v6/<props>.webp)
    guard: 'landsknecht', farmer: 'peasant', crier: 'vill5',
    folk: ['vill1', 'vill2', 'vill3', 'vill4', 'vill5', 'vill6'],
    animals: ['goose', 'goose', 'chicken', 'chicken', 'pig'],
    gangs: [
      { id: 'mill', turf: [4, 7], horse: 'white' }, // Müllerzunft: mills and the wild wood
      { id: 'mud', turf: [6], horse: 'black' }, // Schlammbauern: Matschauen
      { id: 'raft', turf: [5, 3], horse: 'dun' }, // Flößer: the landing and the race track
    ],
    keep: 1, // the quarter that cannot be taken (castle hill)
    stable: ['horse', 'horse', 'horse', 'horse', 'horse', 'horse', 'horse', 'horse', 'pony', 'pony', 'donkey', 'donkey', 'draft', 'draft'],
    carts: ['coach', 'oxcart', 'hay', 'post', 'vogt'],
    boat: 'raft',
    rider: 'farmer', // sheet of the riders on the roads
    goal: 3000, // thaler earned in this land to open the next one
  },
  {
    id: 'sultanat',
    props: 'props_sultan',
    guard: 'wesir', farmer: 'dattel', crier: 'basar1',
    folk: ['basar1', 'basar2', 'basar3', 'basar1', 'basar2', 'basar3'],
    animals: ['chicken', 'chicken', 'goose'],
    gangs: [
      { id: 'carpet', turf: [3, 7], horse: 'white' }, // Teppichhändler: the gardens and the rock valley
      { id: 'spice', turf: [5], horse: 'black' }, // Gewürzschmuggler: the harbour
      { id: 'camel', turf: [6, 4], horse: 'dun' }, // Kameltreiber: the dune road and the oasis
    ],
    keep: 1, // the palace quarter
    stable: ['horse', 'horse', 'horse', 'horse', 'camel', 'camel', 'camel', 'camel', 'camel', 'donkey', 'donkey'],
    carts: ['camcart', 'elephant'],
    boat: 'dhow',
    rider: 'camelf',
    tiles: { cobble: 'paving', lush: 'oasis', darkstone: 'redrock' }, // ground textures of this land (scripts/tint-tiles.py)
    goal: 5000,
  },
  {
    id: 'shogunat',
    props: 'props_shogun',
    guard: 'samurai', farmer: 'reisbauer', crier: 'machi1',
    folk: ['machi1', 'machi1', 'machi2', 'machi3', 'machi1', 'machi2'],
    animals: ['chicken', 'chicken', 'goose', 'pig'],
    gangs: [
      { id: 'rice', turf: [3, 4], horse: 'white' }, // Reisschieber: the paddies and the bamboo forest
      { id: 'fish', turf: [5, 7], horse: 'black' }, // Fischergilde: the harbour and the fishing village
      { id: 'ronin', turf: [6], horse: 'dun' }, // Herrenlose: the mountain pass
    ],
    keep: 1, // the castle quarter
    stable: ['horse', 'horse', 'horse', 'horse', 'horse', 'horse', 'horse', 'horse', 'pony', 'pony', 'donkey', 'draft'],
    carts: ['rickshaw', 'gissha'],
    boat: 'sampan',
    rider: 'wanderer',
    goal: 8000,
  },
];

let current = 0;
export const land = () => LANDS[current];
export const landNo = () => current;
export function setLand(i) { current = Math.max(0, Math.min(LANDS.length - 1, i | 0)); return LANDS[current]; }
