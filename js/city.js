// Plan de la ville : données + relief, re-générés à chaque partie (generateCity).
// La grille de routes (8 x 8) reste fixe pour la navigation ; ce qui change : le terrain, les
// emplacements des braquages, des planques, de l'hélico, et la silhouette des quartiers.
export const P = 120;           // distance entre deux routes
export const N = 8;             // nombre de pâtés par côté
export const ROAD_HALF = 10;    // demi-largeur d'une route
export const ORIGIN = -(N * P) / 2;
export const SIZE = N * P;
export const BOUNDS = { minX: -545, maxX: 545, minZ: -545, maxZ: 545 };
export const SEA_X = 500;        // au-delà vers l'est : la mer
export const COMMISSION = 0.25;

export const roadLine = i => ORIGIN + i * P;
export const blockCenter = (bx, bz) => [ORIGIN + P * (bx + 0.5), ORIGIN + P * (bz + 0.5)];

export const DISTRICTS = {
  centre: { name: 'Centre-ville', color: '#7c6ccf' },
  plage:  { name: 'Plage',        color: '#ff7eb6' },
  usine:  { name: 'Zone industrielle', color: '#7d8597' },
  marina: { name: 'Marina',       color: '#2ec4c9' },
};
export const districtOf = (x, z) => (x < 0 ? (z < 0 ? 'centre' : 'usine') : (z < 0 ? 'plage' : 'marina'));

// ---------- Données re-générées (liaisons vivantes : les autres modules voient les nouvelles valeurs) ----------
export let SITES = [], SAFEHOUSES = [], SECOURS = [], EXTRACTIONS = [], RESERVED = [], SHOPS = [], START = { car: [0, 0], yaw: 0 };
export let SEED = 1;

const SHOP_DEFS = [
  { id: 'armory', name: 'Armurerie', kind: 'armory', color: '#ff5c5c' },
  { id: 'garage', name: 'Garage', kind: 'garage', color: '#5cff9e' },
  { id: 'dealer', name: 'Concession', kind: 'dealer', color: '#5cc8ff' },
  { id: 'wear', name: 'Boutique', kind: 'wear', color: '#ffd05c' },
];

// ---------- Relief ----------
// Un petit jeu de sinusoïdes déphasées + un affaissement vers la mer à l'est.
// L'amplitude reste modérée (~±11 m) pour que les voitures grimpent sans à-coups.
let ph = [0, 1, 2, 3, 4], seaLevel = 0.3;
export function baseHeight(x, z) {
  let h = 7.0 * Math.sin(x * 0.0115 + ph[0]) * Math.cos(z * 0.0099 + ph[1])
        + 4.5 * Math.sin((x + z) * 0.0082 + ph[2])
        + 3.0 * Math.cos(z * 0.0160 + ph[3])
        + 3.2 * Math.sin(x * 0.0205 + ph[4]);
  h += 10.5; // la terre domine le niveau de la mer (0)
  if (x > 360) h *= Math.max(0, 1 - (x - 360) / (SEA_X - 300)); // descente vers la côte est
  return Math.max(seaLevel, h);
}

// Zones de jeu aplanies (commerces, planques, hélico, quai, départ) : l'altitude se fond vers une valeur plate.
let pads = [];
export function groundY(x, z) {
  const base = baseHeight(x, z);
  let y = base, w = 0;
  for (const p of pads) {
    const d = Math.hypot(x - p.x, z - p.z);
    if (d > p.r + p.fade) continue;
    const t = d <= p.r ? 1 : (1 - (d - p.r) / p.fade); // smoothstep
    const s = t * t * (3 - 2 * t);
    if (s > w) { w = s; y = base + (p.h - base) * s; } // le plus fort gagne (zones imbriquées)
  }
  return y;
}
// Pente locale (pour incliner les voitures) : renvoie dérivées d/dx, d/dz
export function slopeAt(x, z) {
  const e = 2.5;
  return { gx: (groundY(x + e, z) - groundY(x - e, z)) / (2 * e), gz: (groundY(x, z + e) - groundY(x, z - e)) / (2 * e) };
}

// ---------- Générateur pseudo-aléatoire ----------
const rngFrom = seed => () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;

const STORE_NAMES = {
  centre: ['Banque Centrale', 'Hôtel de la Monnaie', 'Bourse de Palmera', 'Trust & Co'],
  plage:  ['Bijouterie Azur', 'Casino du Front de Mer', 'Boutique Dorée', 'Villa du Collectionneur'],
  usine:  ['Entrepôt 7', 'Dépôt de Fret', 'Usine d’Orfèvrerie', 'Hangar Blindé'],
  marina: ['Coffre du Yacht-Club', 'Comptoir de la Marina', 'Galerie du Port', 'Dépôt Import-Export'],
};
const SAFE_NAMES = ['Garage', 'Hangar', 'Planque', 'Entrepôt', 'Box', 'Atelier', 'Dépôt', 'Loft'];
const LOOT = { centre: 12000, plage: 8000, usine: 10000, marina: 16000 };
const GUARDS = { centre: 2, plage: 1, usine: 2, marina: 3 };
// Un type de braquage est tiré par commerce (voir ui/main pour la mécanique)
export const HEIST_KINDS = ['lockpick', 'smash', 'hack', 'holdup', 'van'];

const blocksOf = district => {
  const out = [];
  for (let bx = 0; bx < N; bx++) for (let bz = 0; bz < N; bz++) {
    const [cx, cz] = blockCenter(bx, bz);
    if (districtOf(cx, cz) === district) out.push([bx, bz]);
  }
  return out;
};

function makeStore(id, name, bx, bz, district, kind, rnd) {
  const [cx, cz] = blockCenter(bx, bz);
  const room = { minX: cx + 8, maxX: cx + 46, minZ: cz - 13, maxZ: cz + 13, doorZ: cz + 6 };
  return {
    id, name, district, kind, loot: LOOT[district], guardCount: GUARDS[district],
    room, vault: [cx + 28, cz - 9.5], pos: [cx + 27, cz],
    patrols: [
      [[cx + 16, cz + 1], [cx + 40, cz + 1]],
      [[cx + 14, cz + 10], [cx + 14, cz - 6]],
      [[cx + 42, cz - 7], [cx + 42, cz + 10]],
    ],
  };
}

// Re-génère toute la carte. Appelé au lancement de chaque partie.
export function generateCity(seed = (Math.random() * 1e9) | 0) {
  SEED = seed;
  const rnd = rngFrom(seed + 1), pick = arr => arr[(rnd() * arr.length) | 0];
  ph = ph.map((_, i) => rnd() * Math.PI * 2 + i);

  const used = new Set();
  const take = list => { for (let i = 0; i < 40; i++) { const b = pick(list); const k = b[0] + ',' + b[1]; if (!used.has(k)) { used.add(k); return b; } } return pick(list); };

  // Un braquage par quartier, mécanique tirée au hasard (le premier reste 'lockpick' pour le tutoriel)
  const kinds = [...HEIST_KINDS];
  SITES = ['centre', 'plage', 'usine', 'marina'].map((district, i) => {
    const [bx, bz] = take(blocksOf(district));
    const kind = i === 0 ? 'lockpick' : kinds[1 + ((rnd() * (kinds.length - 1)) | 0)];
    return makeStore('site' + i, pick(STORE_NAMES[district]), bx, bz, district, kind, rnd);
  });

  // 5 planques dans des coins de pâtés libres
  const corners = [[-32, -32], [32, 32], [32, -32], [-32, 32]];
  SAFEHOUSES = Array.from({ length: 5 }, (_, i) => {
    const [bx, bz] = take([].concat(...['centre', 'plage', 'usine', 'marina'].map(blocksOf)));
    const [cx, cz] = blockCenter(bx, bz), [ox, oz] = pick(corners);
    return { id: 'safe' + i, name: pick(SAFE_NAMES) + ' ' + (i + 1), kind: 'safe', pos: [cx + ox, cz + oz], r: 8 };
  });

  // Hélico sur un pâté libre, bateau sur la côte est
  const [hbx, hbz] = take([].concat(...['centre', 'plage', 'usine'].map(blocksOf)));
  SECOURS = [
    { id: 'heli', name: 'Hélicoptère', kind: 'heli', pos: blockCenter(hbx, hbz), r: 11 },
    { id: 'boat', name: 'Bateau rapide', kind: 'boat', pos: [SEA_X + 16, -200 + rnd() * 400], r: 10 },
  ];
  EXTRACTIONS = [...SAFEHOUSES, ...SECOURS];
  START = { car: SAFEHOUSES[0].pos, yaw: Math.PI / 2 };

  // Magasins où dépenser l'argent, dans des coins de pâtés libres
  const allBlocks = [].concat(...['centre', 'plage', 'usine', 'marina'].map(blocksOf));
  SHOPS = SHOP_DEFS.map(def => {
    const [bx, bz] = take(allBlocks), [cx, cz] = blockCenter(bx, bz);
    return { ...def, pos: [cx + 30, cz - 30], r: 7 };
  });

  RESERVED = [
    ...SITES.map(s => [(s.room.minX + s.room.maxX) / 2, (s.room.minZ + s.room.maxZ) / 2, 22, 18]),
    ...SAFEHOUSES.map(s => [s.pos[0], s.pos[1], 16, 16]),
    ...SHOPS.map(s => [s.pos[0], s.pos[1], 12, 12]),
    [SECOURS[0].pos[0], SECOURS[0].pos[1], 26, 26],
  ];

  // Aplanissement des zones de jeu (hauteur = terrain brut au centre, sans les pads)
  pads = [];
  const flatten = (x, z, r, fade) => pads.push({ x, z, r, fade, h: baseHeight(x, z) });
  for (const s of SITES) flatten((s.room.minX + s.room.maxX) / 2, (s.room.minZ + s.room.maxZ) / 2, 30, 26);
  for (const s of SAFEHOUSES) flatten(s.pos[0], s.pos[1], 15, 20);
  for (const s of SHOPS) flatten(s.pos[0], s.pos[1], 12, 16);
  flatten(SECOURS[0].pos[0], SECOURS[0].pos[1], 22, 24);
  flatten(SECOURS[1].pos[0], SECOURS[1].pos[1], 30, 20);
  flatten(START.car[0], START.car[1], 20, 26);
  return { SITES, SAFEHOUSES, SECOURS, SEED };
}

// Contrats bonus : un contrat est tiré au hasard pour certains commerces à chaque partie
export const CONTRACTS = [
  { id: 'silent', label: 'Silencieux : bruit sous 60', bonus: 0.5, test: s => s.maxNoise < 60 },
  { id: 'rush', label: 'Éclair : fini en moins de 3 min', bonus: 0.4, test: s => s.heistTime < 180 },
  { id: 'clean', label: 'Sans casse : moins de 15 de dégâts', bonus: 0.3, test: s => s.damage < 15 },
];

// ---- Navigation sur la grille de routes (circulation et police) ----
export const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]]; // nord, est, sud, ouest
export const LANE = 4.5;
export const nodePos = (ix, iz) => [ORIGIN + ix * P, ORIGIN + iz * P];
const inBounds = (ix, iz) => ix >= 0 && iz >= 0 && ix <= N && iz <= N;
export const nearestNode = (x, z) => [
  Math.max(0, Math.min(N, Math.round((x - ORIGIN) / P))),
  Math.max(0, Math.min(N, Math.round((z - ORIGIN) / P))),
];
export function lanePoint(ix, iz, d, lane = LANE) {
  const [x, z] = nodePos(ix, iz), r = DIRS[(d + 1) % 4];
  return [x + r[0] * lane, z + r[1] * lane];
}
export class Pilot {
  constructor(ix, iz, d) { this.ix = ix; this.iz = iz; this.d = d; }
  target(lane = LANE) { return lanePoint(this.ix, this.iz, this.d, lane); }
  options() {
    const back = (this.d + 2) % 4;
    const list = [0, 1, 2, 3].filter(k => k !== back && inBounds(this.ix + DIRS[k][0], this.iz + DIRS[k][1]));
    return list.length ? list : [back];
  }
  advance(pick) {
    const d = pick(this.options(), this);
    this.d = d; this.ix += DIRS[d][0]; this.iz += DIRS[d][1];
  }
}
export function randomPilot() {
  for (;;) {
    const ix = Math.floor(Math.random() * (N + 1)), iz = Math.floor(Math.random() * (N + 1)), d = Math.floor(Math.random() * 4);
    if (inBounds(ix + DIRS[d][0], iz + DIRS[d][1])) return new Pilot(ix, iz, d);
  }
}
export function pilotNear(x, z, minDist, maxDist) {
  for (let tries = 0; tries < 60; tries++) {
    const pilot = randomPilot(), [px, pz] = pilot.target(), d = Math.hypot(px - x, pz - z);
    if (d >= minDist && d <= maxDist) return pilot;
  }
  return randomPilot();
}
export function randomSidewalk() {
  const horizontal = Math.random() < 0.5, side = Math.random() < 0.5 ? -1 : 1;
  const line = Math.floor(Math.random() * (N + 1)), seg = Math.floor(Math.random() * N);
  const along0 = ORIGIN + seg * P + ROAD_HALF + 6, along1 = ORIGIN + (seg + 1) * P - ROAD_HALF - 6;
  const across = ORIGIN + line * P + side * (ROAD_HALF + 1.5);
  const t0 = Math.random() * 0.5, t1 = t0 + 0.25 + Math.random() * 0.25;
  const at = t => along0 + (along1 - along0) * Math.min(1, t);
  return horizontal ? { a: [at(t0), across], b: [at(t1), across] } : { a: [across, at(t0)], b: [across, at(t1)] };
}

generateCity(1); // valeurs par défaut au chargement du module
