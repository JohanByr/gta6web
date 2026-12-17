const KEY = 'sunset-heist-save';

export const UPGRADES = {
  engine: { label: 'Moteur', base: 1500 },
  armor:  { label: 'Blindage', base: 1200 },
  stealth:{ label: 'Discrétion et crochetage', base: 1000 },
};
export const MAX_LEVEL = 5;

// Coordonnées [x, z] dans le plan du sol
export const MAPS = [
  { id: 'jewel', name: 'Bijouterie du Centre', loot: 8000, vault: [-30, -22], car: [8, 14], safehouse: [60, -320],
    route: [[8, 14], [0, -60], [0, -180], [60, -240], [60, -320]] },
  { id: 'bank', name: 'Banque de la Plage', loot: 12000, vault: [-36, -26], car: [-10, 16], safehouse: [-90, -360],
    route: [[-10, 16], [0, -80], [-90, -140], [-90, -360]] },
  { id: 'marina', name: 'Dépôt de la Marina', loot: 16000, vault: [-40, -24], car: [-16, 12], safehouse: [20, -420],
    route: [[-16, 12], [0, -70], [80, -150], [80, -300], [20, -420]] },
];

function load() {
  const save = { money: 0, mission: 0, upgrades: { engine: 0, armor: 0, stealth: 0 } };
  try {
    const data = JSON.parse(localStorage.getItem(KEY)) ?? {};
    return { ...save, ...data, upgrades: { ...save.upgrades, ...data.upgrades } };
  } catch { return save; }
}

export class GameState {
  constructor() { this.save = load(); this.weather = 'sunset'; this.reset(); }
  get map() { return MAPS[this.save.mission % MAPS.length]; }
  reset() {
    this.phase = 'menu'; // menu | heist | getaway | result
    this.noise = 0; this.hp = 100; this.stars = 0;
    this.time = 0; this.damage = 0; this.hasLoot = false;
  }
  persist() { try { localStorage.setItem(KEY, JSON.stringify(this.save)); } catch { /* stockage indisponible */ } }
  addNoise(v) {
    const factor = v > 0 ? 1 - this.save.upgrades.stealth * 0.1 : 1;
    this.noise = Math.min(100, Math.max(0, this.noise + v * factor));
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
  finishMission() {
    const score = 100 - this.damage * 0.6 - Math.max(0, this.time - 90) * 0.4 - this.noise * 0.2;
    const rank = score >= 85 ? 'S' : score >= 65 ? 'A' : score >= 45 ? 'B' : 'C';
    const bonus = { S: 1.5, A: 1.2, B: 1, C: 0.75 }[rank];
    const gain = Math.round(this.map.loot * bonus);
    const result = { rank, gain, damage: Math.round(this.damage), time: Math.round(this.time), place: this.map.name };
    this.save.money += gain; this.save.mission++; this.phase = 'result'; this.persist();
    return result;
  }
}
