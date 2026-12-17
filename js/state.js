import { SITES, CONTRACTS, COMMISSION } from './city.js';

const KEY = 'sunset-heist-save';

export const UPGRADES = {
  engine: { label: 'Moteur', base: 1500 },
  armor:  { label: 'Blindage', base: 1200 },
  stealth:{ label: 'Discrétion et crochetage', base: 1000 },
};
export const MAX_LEVEL = 5;

// Armes : poings toujours dispos ; les autres s'achètent à l'armurerie
export const WEAPONS = {
  fist:   { name: 'Poings',   melee: true,  dmg: 14, range: 2.7, rate: 0.32, noise: 10, price: 0 },
  bat:    { name: 'Batte',    melee: true,  dmg: 32, range: 3.1, rate: 0.42, noise: 15, price: 1500 },
  pistol: { name: 'Pistolet', melee: false, dmg: 34, range: 62, rate: 0.30, noise: 42, price: 6000 },
  rifle:  { name: 'Fusil',    melee: false, dmg: 24, range: 95, rate: 0.10, noise: 58, price: 18000 },
};
export const WEAPON_ORDER = ['fist', 'bat', 'pistol', 'rifle'];
// Voitures achetables chez le concessionnaire (style + couleur)
export const CARS_FOR_SALE = [
  { id: 'sedan', name: 'Berline Palma', style: 'sedan', color: 0x3a6ea5, price: 4000 },
  { id: 'suv', name: '4x4 Dune', style: 'suv', color: 0x2f3b2f, price: 9000 },
  { id: 'van', name: 'Fourgon Rapido', style: 'van', color: 0xf0f0f0, price: 7000 },
  { id: 'gt', name: 'GT Néon', style: 'sports', color: 0xffd23f, price: 24000 },
];
export const OUTFITS = [
  { id: 'pink', name: 'Rose néon', color: 0xff3d9a, price: 0 },
  { id: 'cyan', name: 'Cyan', color: 0x29e7e0, price: 500 },
  { id: 'gold', name: 'Doré', color: 0xffd23f, price: 1500 },
  { id: 'noir', name: 'Noir', color: 0x2a2a34, price: 1000 },
  { id: 'blanc', name: 'Blanc', color: 0xf2f2f2, price: 800 },
];

function load() {
  const save = {
    money: 0, heists: 0, upgrades: { engine: 0, armor: 0, stealth: 0 },
    weapons: { bat: false, pistol: false, rifle: false }, cars: ['gt'], car: 'gt', outfits: ['pink'], outfit: 'pink',
  };
  try {
    const data = JSON.parse(localStorage.getItem(KEY)) ?? {};
    return { ...save, ...data, upgrades: { ...save.upgrades, ...data.upgrades }, weapons: { ...save.weapons, ...data.weapons } };
  } catch { return save; }
}

export class GameState {
  constructor() { this.save = load(); this.weather = 'sunset'; this.quality = 'auto'; this.reset(); }
  reset() {
    this.phase = 'menu'; // menu | heist | getaway | result
    this.noise = 0; this.maxNoise = 0; this.hp = 100; this.stars = 0;
    this.time = 0; this.heistStart = 0; this.damage = 0; this.hasLoot = false;
    this.target = null; this.burned = new Set(); this.waypoint = null;
    this.weapon = 'fist'; this.fireCd = 0;
    // Chaque partie : des commerces libres, et un contrat bonus tiré au sort pour la moitié d'entre eux
    this.sites = SITES.map(s => ({ ...s, looted: false, contract: Math.random() < 0.5 ? CONTRACTS[Math.floor(Math.random() * CONTRACTS.length)] : null }));
  }
  site(id) { return this.sites.find(s => s.id === id); }
  // Armes possédées (poings toujours)
  ownedWeapons() { return WEAPON_ORDER.filter(id => id === 'fist' || this.save.weapons[id]); }
  owns(id) { return id === 'fist' || !!this.save.weapons[id]; }
  selectWeapon(id) { if (this.owns(id)) this.weapon = id; }
  cycleWeapon(dir = 1) {
    const list = this.ownedWeapons(), i = list.indexOf(this.weapon);
    this.weapon = list[(i + dir + list.length) % list.length];
  }
  buyWeapon(id) {
    const w = WEAPONS[id];
    if (!w || this.save.weapons[id] || this.save.money < w.price) return false;
    this.save.money -= w.price; this.save.weapons[id] = true; this.persist(); return true;
  }
  buyCar(car) {
    if (this.save.cars.includes(car.id)) { this.save.car = car.id; this.persist(); return 'equip'; }
    if (this.save.money < car.price) return false;
    this.save.money -= car.price; this.save.cars.push(car.id); this.save.car = car.id; this.persist(); return true;
  }
  buyOutfit(o) {
    if (this.save.outfits.includes(o.id)) { this.save.outfit = o.id; this.persist(); return 'equip'; }
    if (this.save.money < o.price) return false;
    this.save.money -= o.price; this.save.outfits.push(o.id); this.save.outfit = o.id; this.persist(); return true;
  }
  persist() { try { localStorage.setItem(KEY, JSON.stringify(this.save)); } catch { /* stockage indisponible */ } }
  addNoise(v) {
    const factor = v > 0 ? 1 - this.save.upgrades.stealth * 0.1 : 1;
    this.noise = Math.min(100, Math.max(0, this.noise + v * factor));
    this.maxNoise = Math.max(this.maxNoise, this.noise);
    this.stars = Math.max(this.stars, Math.ceil(this.noise / 20));
  }
  hit(v) {
    const d = v * (1 - this.save.upgrades.armor * 0.12);
    this.hp = Math.max(0, this.hp - d); this.damage += d;
  }
  price(id) { return UPGRADES[id].base * (this.save.upgrades[id] + 1); }
  buy(id) {
    const cost = this.price(id);
    if (this.save.upgrades[id] >= MAX_LEVEL || this.save.money < cost) return false;
    this.save.money -= cost; this.save.upgrades[id]++; this.persist();
    return true;
  }
  // Début du braquage : on commence à compter le temps et le bruit
  startHeist(site) {
    this.target = site; this.heistStart = this.time; this.noise = 0; this.maxNoise = 0; this.damage = 0; this.stars = 0; this.hp = 100;
  }
  // kind : 'safe' (planque), 'heli' ou 'boat' (commission sur le butin)
  finishMission(kind = 'safe') {
    const site = this.target, heistTime = this.time - this.heistStart;
    const score = 100 - this.damage * 0.6 - Math.max(0, heistTime - 90) * 0.4 - this.maxNoise * 0.2;
    const rank = score >= 85 ? 'S' : score >= 65 ? 'A' : score >= 45 ? 'B' : 'C';
    const rankBonus = { S: 1.5, A: 1.2, B: 1, C: 0.75 }[rank];
    const stats = { maxNoise: this.maxNoise, heistTime, damage: this.damage };
    const contract = site.contract?.test(stats) ? site.contract : null;
    const base = Math.round(site.loot * rankBonus);
    const bonus = contract ? Math.round(site.loot * contract.bonus) : 0;
    const commission = kind === 'safe' ? 0 : Math.round((base + bonus) * COMMISSION);
    const gain = base + bonus - commission;
    const result = {
      rank, gain, base, bonus, commission, kind, contract: contract?.label ?? null,
      damage: Math.round(this.damage), time: Math.round(heistTime), place: site.name,
    };
    this.save.money += gain; this.save.heists++; this.phase = 'result'; this.persist();
    return result;
  }
}
