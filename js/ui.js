import { UPGRADES, MAX_LEVEL } from './state.js';
import { ORDERS } from './entities.js';

const $ = id => document.getElementById(id);
const money = n => '$' + n.toLocaleString('fr-FR');
const CAPTIONS = {
  S: 'Ni vu ni connu. La police cherche encore ses clés 🔑',
  A: 'Propre. Juste un rétro en moins 😎',
  B: 'On a connu plus discret… 🚨',
  C: 'Toute la ville a filmé. Coucou maman 📱',
};

export class UI {
  // actions : { play, resume, quit, next, replay, radio }
  constructor(state, actions) {
    this.state = state; this.pick = null; this.screen = 'menu';
    this.ctx = $('minimap').getContext('2d');
    const bind = (id, fn) => { $(id).onclick = e => { e.currentTarget.blur(); fn(); }; };
    bind('play', () => { state.weather = $('weather').value; actions.play(); });
    bind('resume', actions.resume);
    bind('quit', actions.quit);
    bind('next', actions.next);
    bind('replay', actions.replay);
    bind('radio', actions.radio);
    bind('to-shop', () => this.shop());
    bind('fullscreen', () => {
      if (document.fullscreenElement) document.exitFullscreen();
      else document.documentElement.requestFullscreen().catch(() => {});
    });
    this.show('menu');
  }

  // name : 'menu' | 'pause' | 'shop' | 'result' | null (en jeu)
  show(name) {
    this.screen = name;
    for (const id of ['menu', 'pause', 'shop', 'result']) $(id).classList.toggle('hidden', id !== name);
    $('hud').classList.toggle('hidden', name !== null && name !== 'pause');
    $('total').textContent = money(this.state.save.money);
  }

  // Menus à la manette ou aux flèches ; A / E valide
  navigate(input) {
    if (!this.screen) return;
    const items = [...$(this.screen).querySelectorAll('button, select')].filter(el => !el.disabled);
    const step = input.pressed('down') || input.pressed('right') ? 1 : input.pressed('up') || input.pressed('left') ? -1 : 0;
    let index = items.indexOf(document.activeElement);
    if (step) items[(Math.max(index, step > 0 ? -1 : 0) + step + items.length) % items.length]?.focus();
    if (!input.pressed('interact')) return;
    const el = document.activeElement;
    if (el?.tagName === 'SELECT') el.selectedIndex = (el.selectedIndex + 1) % el.options.length;
    else if (index >= 0) el.click();
  }

  hud(order) {
    const { save, stars, noise, hp } = this.state;
    $('money').textContent = money(save.money);
    $('stars').textContent = '★'.repeat(stars) + '☆'.repeat(5 - stars);
    $('partner').textContent = 'Partenaire : ' + ORDERS[order];
    $('noise').value = noise; $('hp').value = hp;
  }

  // data : { player, partner, loot, safehouse: {x,z} ou null, police: [{x,z}] }
  radar(data, time) {
    const c = this.ctx, { player } = data;
    c.clearRect(0, 0, 180, 180);
    const dot = (point, color, size = 5) => {
      if (!point) return;
      let dx = (point.x - player.x) * 1.1, dz = (point.z - player.z) * 1.1;
      const d = Math.hypot(dx, dz);
      if (d > 80) { dx *= 80 / d; dz *= 80 / d; } // hors champ : collé au bord
      c.fillStyle = color; c.beginPath(); c.arc(90 + dx, 90 + dz, size, 0, Math.PI * 2); c.fill();
    };
    dot(data.safehouse, '#3ee68a', 8);
    dot(data.loot, '#ffd23f');
    dot(data.partner, '#3a8bff');
    for (const p of data.police) dot(p, Math.floor(time * 6) % 2 ? '#ff2040' : '#2060ff');
    for (const g of data.guards ?? []) dot(g, '#ff8c2a', 4);
    dot(player, '#ffffff', 6);
  }

  startPick() {
    const width = 16 + this.state.save.upgrades.stealth * 3;
    this.pick = { width, start: 10 + Math.random() * (80 - width), t: 0, value: 0, pins: 0 };
    $('lockpick').classList.remove('hidden');
    this.drawPick();
  }
  drawPick() {
    const { start, width, value } = this.pick;
    Object.assign($('zone').style, { left: start + '%', width: width + '%' });
    $('cursor').style.left = value + '%';
  }
  updatePick(dt) {
    if (!this.pick) return;
    this.pick.t += dt * (70 + this.pick.pins * 20 - this.state.save.upgrades.stealth * 6);
    this.pick.value = Math.abs((this.pick.t % 200) - 100);
    this.drawPick();
  }
  // Renvoie 'hit', 'miss' ou 'open' (3 goupilles réussies)
  pressPick() {
    const p = this.pick;
    if (p.value < p.start || p.value > p.start + p.width) return 'miss';
    if (++p.pins >= 3) { this.stopPick(); return 'open'; }
    p.start = 10 + Math.random() * (80 - p.width);
    return 'hit';
  }
  stopPick() { this.pick = null; $('lockpick').classList.add('hidden'); }

  result({ rank, gain, damage, time, place }) {
    $('post').innerHTML = `
      <p><b>@duo_palmera</b> · ${place}</p>
      <h2>Rang ${rank}</h2>
      <p>${CAPTIONS[rank]}</p>
      <p>💰 ${money(gain)} · 💥 ${damage} de dégâts · ⏱️ ${time} s</p>
      <p>❤️ ${(gain * 3).toLocaleString('fr-FR')} · 💬 ${damage * 12 + 41} · #PalmeraGetaway</p>`;
    this.show('result');
  }
  fail(reason) {
    $('post').innerHTML = `<p><b>@palmera_police</b></p><h2>Coup raté</h2><p>${reason}</p>`;
    this.show('result');
  }

  shop() {
    const { save } = this.state;
    $('items').replaceChildren(...Object.entries(UPGRADES).map(([id, { label }]) => {
      const level = save.upgrades[id], button = document.createElement('button');
      const full = level >= MAX_LEVEL;
      button.textContent = `${label} ${level}/${MAX_LEVEL} : ${full ? 'maximum' : money(this.state.price(id))}`;
      button.disabled = full || save.money < this.state.price(id);
      button.onclick = () => { if (this.state.buy(id)) this.shop(); };
      return button;
    }));
    this.show('shop');
  }
}
