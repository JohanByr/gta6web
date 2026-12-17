import { SITES, CONTRACTS, COMMISSION } from './city.js';

const KEY = 'sunset-heist-save';

export const UPGRADES = {
  engine: { label: 'Moteur', base: 1500 },
  armor:  { label: 'Blindage', base: 1200 },
  stealth:{ label: 'Discrétion et crochetage', base: 1000 },
};
export const MAX_LEVEL = 5;

function load() {
  const save = { money: 0, heists: 0, upgrades: { engine: 0, armor: 0, stealth: 0 } };
  try {
    const data = JSON.parse(localStorage.getItem(KEY)) ?? {};
    return { ...save, ...data, upgrades: { ...save.upgrades, ...data.upgrades } };
  } catch { return save; }
}

export class GameState {
  constructor() { this.save = load(); this.weather = 'sunset'; this.quality = 'auto'; this.reset(); }
  reset() {
    this.phase = 'menu'; // menu | heist | getaway | result
    this.noise = 0; this.maxNoise = 0; this.hp = 100; this.stars = 0;
    this.time = 0; this.heistStart = 0; this.damage = 0; this.hasLoot = false;
    this.target = null; this.burned = new Set(); this.waypoint = null;
    // Chaque partie : des commerces libres, et un contrat bonus tiré au sort pour la moitié d'entre eux
    this.sites = SITES.map(s => ({ ...s, looted: false, contract: Math.random() < 0.5 ? CONTRACTS[Math.floor(Math.random() * CONTRACTS.length)] : null }));
  }
  site(id) { return this.sites.find(s => s.id === id); }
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
