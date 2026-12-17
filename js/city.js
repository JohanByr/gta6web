// Plan de la ville : données pures (pas de 3D) partagées par le monde, la circulation, la police, la carte et l'état de jeu.
// Grille de 8 x 8 pâtés de maisons. Les routes sont des lignes x = ORIGIN + i * P et z = ORIGIN + j * P.
export const P = 120;           // distance entre deux routes
export const N = 8;             // nombre de pâtés par côté
export const ROAD_HALF = 10;    // demi-largeur d'une route
export const ORIGIN = -(N * P) / 2;
export const SIZE = N * P;
export const BOUNDS = { minX: -545, maxX: 545, minZ: -545, maxZ: 545 };

export const roadLine = i => ORIGIN + i * P;
export const blockCenter = (bx, bz) => [ORIGIN + P * (bx + 0.5), ORIGIN + P * (bz + 0.5)];

export const DISTRICTS = {
  centre: { name: 'Centre-ville', color: '#7c6ccf' },
  plage:  { name: 'Plage',        color: '#ff7eb6' },
  usine:  { name: 'Zone industrielle', color: '#7d8597' },
  marina: { name: 'Marina',       color: '#2ec4c9' },
};
export const districtOf = (x, z) => (x < 0 ? (z < 0 ? 'centre' : 'usine') : (z < 0 ? 'plage' : 'marina'));

// Commerces à braquer. Chaque local s'ouvre à l'est, côté trottoir ; le coffre est contre le mur nord.
function store(id, name, bx, bz, loot, guardCount) {
  const [cx, cz] = blockCenter(bx, bz);
  const room = { minX: cx + 10, maxX: cx + 44, minZ: cz - 12, maxZ: cz + 12, doorZ: cz + 6 };
  return {
    id, name, district: districtOf(cx, cz), loot, guardCount,
    room, vault: [cx + 27, cz - 9.5], pos: [cx + 27, cz],
    patrols: [
      [[cx + 16, cz + 1], [cx + 38, cz + 1]],
      [[cx + 14, cz + 9], [cx + 14, cz - 5]],
      [[cx + 41, cz - 6], [cx + 41, cz + 9]],
    ],
  };
}
export const SITES = [
  store('jewel', 'Bijouterie de la Plage', 5, 1, 8000, 1),
  store('bank', 'Banque du Centre', 1, 2, 12000, 2),
  store('depot', 'Entrepôt de la Zone industrielle', 2, 6, 10000, 2),
  store('marina', 'Dépôt de la Marina', 6, 5, 16000, 3),
];

// Planques (extraction gratuite) : un lot de 24 m dans un coin de pâté
const lot = (bx, bz, ox, oz) => { const [cx, cz] = blockCenter(bx, bz); return [cx + ox, cz + oz]; };
export const SAFEHOUSES = [
  { id: 'home', name: 'Garage du Centre', kind: 'safe', pos: lot(3, 3, -30, -30), r: 8 },
  { id: 'hangar', name: 'Hangar du Nord', kind: 'safe', pos: lot(3, 0, 30, 30), r: 8 },
  { id: 'motel', name: 'Motel Sunset', kind: 'safe', pos: lot(6, 2, 30, 30), r: 8 },
  { id: 'port', name: 'Parking du Port', kind: 'safe', pos: lot(4, 6, -30, 30), r: 8 },
  { id: 'atelier', name: 'Atelier de l’usine', kind: 'safe', pos: lot(1, 5, -30, -30), r: 8 },
];
// Extractions de secours : l'hélico et le bateau prennent 25 % du butin mais ne sont jamais grillés
export const COMMISSION = 0.25;
export const SECOURS = [
  { id: 'heli', name: 'Hélicoptère', kind: 'heli', pos: blockCenter(1, 3), r: 11 },
  { id: 'boat', name: 'Bateau rapide', kind: 'boat', pos: [516, 330], r: 10 },
];
export const EXTRACTIONS = [...SAFEHOUSES, ...SECOURS];

export const START = { car: SAFEHOUSES[0].pos, yaw: Math.PI / 2 };

// Zones où l'on ne construit pas d'immeuble : [x, z, demi-largeur, demi-profondeur]
export const RESERVED = [
  ...SITES.map(s => [(s.room.minX + s.room.maxX) / 2, (s.room.minZ + s.room.maxZ) / 2, 21, 17]),
  ...SAFEHOUSES.map(s => [s.pos[0], s.pos[1], 16, 16]),
  [SECOURS[0].pos[0], SECOURS[0].pos[1], 26, 26],
];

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
// Point de la voie de droite au carrefour (ix, iz) quand on roule dans la direction d
export function lanePoint(ix, iz, d, lane = LANE) {
  const [x, z] = nodePos(ix, iz), r = DIRS[(d + 1) % 4];
  return [x + r[0] * lane, z + r[1] * lane];
}

// Un pilote suit les routes de carrefour en carrefour ; pick(options) choisit la prochaine direction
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
// Pilote placé sur une route à une distance donnée d'un point (pour faire apparaître trafic et police hors de vue)
export function pilotNear(x, z, minDist, maxDist) {
  for (let tries = 0; tries < 60; tries++) {
    const pilot = randomPilot(), [px, pz] = pilot.target(), d = Math.hypot(px - x, pz - z);
    if (d >= minDist && d <= maxDist) return pilot;
  }
  return randomPilot();
}

// Trottoirs : segments entre deux carrefours, de chaque côté de la route
export function randomSidewalk() {
  const horizontal = Math.random() < 0.5, side = Math.random() < 0.5 ? -1 : 1;
  const line = Math.floor(Math.random() * (N + 1)), seg = Math.floor(Math.random() * N);
  const along0 = ORIGIN + seg * P + ROAD_HALF + 6, along1 = ORIGIN + (seg + 1) * P - ROAD_HALF - 6;
  const across = ORIGIN + line * P + side * (ROAD_HALF + 1.5);
  const t0 = Math.random() * 0.5, t1 = t0 + 0.25 + Math.random() * 0.25;
  const at = t => along0 + (along1 - along0) * Math.min(1, t);
  return horizontal ? { a: [at(t0), across], b: [at(t1), across] } : { a: [across, at(t0)], b: [across, at(t1)] };
}
