import { UPGRADES, MAX_LEVEL, WEAPONS, WEAPON_ORDER, CARS_FOR_SALE, OUTFITS } from './state.js';
import { ORDERS } from './entities.js';
import { N, P, ORIGIN, ROAD_HALF, DISTRICTS, SAFEHOUSES, SECOURS, roadLine } from './city.js';

const $ = id => document.getElementById(id);
const money = n => '$' + n.toLocaleString('fr-FR');
const CAPTIONS = {
  S: 'Ni vu ni connu. La police cherche encore ses clés 🔑',
  A: 'Propre. Juste un rétro en moins 😎',
  B: 'On a connu plus discret… 🚨',
  C: 'Toute la ville a filmé. Coucou maman 📱',
};

export class UI {
  // actions : { play, resume, quit, next, replay, radio, waypoint }
  constructor(state, actions) {
    this.state = state; this.actions = actions; this.pick = null; this.screen = 'menu';
    this.ctx = $('minimap').getContext('2d');
    const bind = (id, fn) => { $(id).onclick = e => { e.currentTarget.blur(); fn(); }; };
    bind('play', () => {
      state.weather = $('weather').value; state.quality = $('quality').value;
      $('play').textContent = 'Génération de la ville…'; $('play').disabled = true;
      setTimeout(() => { actions.play(); $('play').textContent = 'Jouer'; $('play').disabled = false; }, 60);
    });
    bind('close-map', actions.resume);
    bind('resume', actions.resume);
    bind('quit', actions.quit);
    bind('next', () => (this.shopInWorld ? actions.resume() : actions.next()));
    bind('replay', actions.replay);
    bind('radio', actions.radio);
    bind('to-shop', () => { this.shopInWorld = false; this.shop('garage'); });
    bind('fullscreen', () => {
      if (document.fullscreenElement) document.exitFullscreen();
      else document.documentElement.requestFullscreen().catch(() => {});
    });
    this.show('menu');
  }

  // name : 'menu' | 'pause' | 'shop' | 'result' | null (en jeu)
  show(name) {
    this.screen = name;
    for (const id of ['menu', 'pause', 'shop', 'result', 'mapview']) $(id).classList.toggle('hidden', id !== name);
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

  hud(order, weaponName) {
    const { save, stars, noise, hp } = this.state;
    $('money').textContent = money(save.money);
    $('stars').textContent = '★'.repeat(stars) + '☆'.repeat(5 - stars);
    $('partner').textContent = 'Partenaire : ' + ORDERS[order];
    if (weaponName) $('weapon').textContent = '⟐ ' + weaponName;
    $('noise').value = noise; $('hp').value = hp;
  }

  // data : { player, partner, sites, safehouses, secours, police, guards, waypoint }
  // Mini-carte orientée : l'avant du joueur est toujours vers le haut, comme la caméra. ~0,62 px par mètre.
  radar(data, time, heading = Math.PI) {
    const c = this.ctx, { player } = data, S = 0.62, R = 84, M = 90, rot = heading + Math.PI;
    c.clearRect(0, 0, 180, 180);
    c.save();
    c.beginPath(); c.arc(M, M, 88, 0, Math.PI * 2); c.clip(); // tout reste dans le disque
    c.fillStyle = '#120b30'; c.fillRect(0, 0, 180, 180);
    c.save();
    c.translate(M, M); c.rotate(rot);
    // Routes de la grille (relatives au joueur), tournées avec la carte
    c.strokeStyle = '#514c73'; c.lineWidth = ROAD_HALF * 2 * S;
    c.lineCap = 'round'; c.beginPath();
    for (let i = 0; i <= N; i++) {
      const gx = (roadLine(i) - player.x) * S, gz = (roadLine(i) - player.z) * S;
      c.moveTo(gx, -260); c.lineTo(gx, 260); c.moveTo(-260, gz); c.lineTo(260, gz);
    }
    c.stroke();
    const blip = (point, color, size = 4.5, square = false) => {
      if (!point) return;
      let dx = (point.x - player.x) * S, dz = (point.z - player.z) * S;
      const d = Math.hypot(dx, dz);
      if (d > R) { dx *= R / d; dz *= R / d; } // hors champ : collé au bord
      c.fillStyle = color; c.beginPath();
      if (square) { c.save(); c.translate(dx, dz); c.rotate(-rot); c.fillRect(-size, -size, size * 2, size * 2); c.restore(); }
      else c.arc(dx, dz, size, 0, Math.PI * 2);
      c.fill();
    };
    for (const h of data.safehouses) blip(h, h.burned ? '#ff3355' : '#3ee68a', 4.5, true);
    for (const h of data.secours) blip(h, '#29e7e0', 4.5, true);
    for (const s of data.shops ?? []) blip(s, s.color, 4, true);
    for (const s of data.sites) if (!s.looted) blip(s, '#ffd23f', 4.5, true);
    if (data.waypoint) {
      blip(data.waypoint, '#ffffff', 5);
      let dx = (data.waypoint.x - player.x) * S, dz = (data.waypoint.z - player.z) * S; const d = Math.hypot(dx, dz);
      if (d > R) { dx *= R / d; dz *= R / d; }
      c.strokeStyle = '#ff3d9a'; c.lineWidth = 2; c.beginPath(); c.arc(dx, dz, 8, 0, Math.PI * 2); c.stroke();
    }
    blip(data.partner, '#3a8bff');
    for (const g of data.guards ?? []) blip(g, '#ff8c2a', 3.5);
    for (const p of data.police) blip(p, Math.floor(time * 6) % 2 ? '#ff2040' : '#2060ff', 5);
    c.restore();
    // Joueur : triangle fixe au centre, pointe vers le haut
    c.fillStyle = '#ffffff'; c.strokeStyle = '#ff2f9a'; c.lineWidth = 1.5;
    c.beginPath(); c.moveTo(M, M - 7); c.lineTo(M - 5, M + 5); c.lineTo(M + 5, M + 5); c.closePath(); c.fill(); c.stroke();
    c.restore();
    // Anneau + rose des vents (le N tourne avec la carte)
    c.strokeStyle = '#2bd9d2'; c.lineWidth = 3; c.beginPath(); c.arc(M, M, 87, 0, Math.PI * 2); c.stroke();
    c.save(); c.translate(M, M); c.rotate(rot);
    c.fillStyle = '#ff6fae'; c.font = 'bold 12px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText('N', 0, -76); c.restore();
  }

  // Carte de toute la ville + liste des cibles ; cliquer sur une cible pose un repère
  openMap(data) {
    const canvas = $('bigmap'), c = canvas.getContext('2d'), W = canvas.width, span = 1120, k = W / span, off = span / 2;
    const px = v => (v + off) * k;
    c.clearRect(0, 0, W, W);
    c.fillStyle = '#17123a'; c.fillRect(0, 0, W, W);
    const quarters = { centre: [-560, -560], plage: [0, -560], usine: [-560, 0], marina: [0, 0] };
    for (const [id, [x, z]] of Object.entries(quarters)) {
      c.fillStyle = DISTRICTS[id].color + '55'; c.fillRect(px(x), px(z), 560 * k, 560 * k);
      c.fillStyle = '#fff9'; c.font = 'bold 13px sans-serif'; c.fillText(DISTRICTS[id].name.toUpperCase(), px(x) + 10, px(z) + 22);
    }
    c.fillStyle = '#1a8fb3'; c.fillRect(px(515), 0, W - px(515), W); // mer
    c.strokeStyle = '#d8d3ee'; c.lineWidth = ROAD_HALF * 2 * k;
    c.beginPath();
    for (let i = 0; i <= N; i++) { const v = px(roadLine(i)); c.moveTo(v, px(ORIGIN)); c.lineTo(v, px(-ORIGIN)); c.moveTo(px(ORIGIN), v); c.lineTo(px(-ORIGIN), v); }
    c.stroke();
    const mark = (p, color, label, square = true) => {
      c.fillStyle = color; c.strokeStyle = '#000a'; c.lineWidth = 2; c.beginPath();
      if (square) c.rect(px(p.x) - 6, px(p.z) - 6, 12, 12); else c.arc(px(p.x), px(p.z), 6, 0, Math.PI * 2);
      c.fill(); c.stroke();
      if (label) { c.fillStyle = '#fff'; c.font = '11px sans-serif'; c.fillText(label, px(p.x) + 9, px(p.z) + 4); }
    };
    for (const h of data.safehouses) mark(h, h.burned ? '#ff3355' : '#3ee68a', h.name, false);
    for (const h of data.secours) mark(h, '#29e7e0', h.name, false);
    for (const s of data.shops ?? []) mark(s, s.color, s.name, true);
    for (const s of data.sites) mark(s, s.looted ? '#777' : '#ffd23f', s.name);
    if (data.waypoint) { c.strokeStyle = '#ff3d9a'; c.lineWidth = 3; c.beginPath(); c.arc(px(data.waypoint.x), px(data.waypoint.z), 13, 0, Math.PI * 2); c.stroke(); }
    for (const p of data.police) mark(p, '#ff2040', null, false);
    mark(data.player, '#fff', 'Toi', false);

    const items = [];
    const entry = (p, text) => {
      const b = document.createElement('button');
      b.textContent = text; b.onclick = () => this.actions.waypoint(p.id);
      if (data.waypoint?.id === p.id) b.classList.add('on');
      items.push(b);
    };
    for (const s of data.sites) entry(s, `${s.looted ? '✔' : '💰'} ${s.name} · ${money(s.loot)} · ${s.guardCount} garde${s.guardCount > 1 ? 's' : ''}${s.contract ? ' · Contrat : ' + s.contract.label + ` (+${Math.round(s.contract.bonus * 100)} %)` : ''}`);
    for (const h of data.safehouses) entry(h, `${h.burned ? '🔥' : '🏠'} ${h.name} · planque${h.burned ? ' grillée' : ''}`);
    for (const h of data.secours) entry(h, `${h.kind === 'heli' ? '🚁' : '🚤'} ${h.name} · extraction (commission 25 %)`);
    $('targets').replaceChildren(...items);
    this.show('mapview');
  }

  startPick(need = 3, label = 'Espace pour bloquer la goupille') {
    const width = 16 + this.state.save.upgrades.stealth * 3;
    this.pick = { width, start: 10 + Math.random() * (80 - width), t: 0, value: 0, pins: 0, need };
    $('lockpick').querySelector('p').textContent = label;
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
  // Renvoie 'hit', 'miss' ou 'open' (toutes les goupilles réussies)
  pressPick() {
    const p = this.pick;
    if (p.value < p.start || p.value > p.start + p.width) return 'miss';
    if (++p.pins >= p.need) { this.stopPick(); return 'open'; }
    p.start = 10 + Math.random() * (80 - p.width);
    return 'hit';
  }
  stopPick() { this.pick = null; $('lockpick').classList.add('hidden'); }

  result({ rank, gain, damage, time, place, base, bonus, commission, kind, contract }) {
    const extra = [
      bonus ? `<p>🎯 Contrat « ${contract} » : +${money(bonus)}</p>` : '',
      commission ? `<p>${kind === 'heli' ? '🚁 Hélicoptère' : '🚤 Bateau'} : commission −${money(commission)}</p>` : '',
    ].join('');
    $('post').innerHTML = `
      <p><b>@duo_palmera</b> · ${place}</p>
      <h2>Rang ${rank}</h2>
      <p>${CAPTIONS[rank]}</p>
      ${extra}
      <p>💰 ${money(gain)} · 💥 ${damage} de dégâts · ⏱️ ${time} s</p>
      <p>❤️ ${(gain * 3).toLocaleString('fr-FR')} · 💬 ${damage * 12 + 41} · #PalmeraGetaway</p>`;
    this.show('result');
  }
  fail(reason) {
    $('post').innerHTML = `<p><b>@palmera_police</b></p><h2>Coup raté</h2><p>${reason}</p>`;
    this.show('result');
  }

  // kind : 'garage' (améliorations), 'armory' (armes), 'dealer' (voitures), 'wear' (apparence)
  shop(kind = 'garage', inWorld = this.shopInWorld) {
    this.shopKind = kind; this.shopInWorld = inWorld;
    $('next').textContent = inWorld ? 'Fermer' : 'Retour en ville';
    const { save } = this.state, st = this.state;
    const btn = (text, disabled, onclick, on = false) => {
      const b = document.createElement('button'); b.textContent = text; b.disabled = disabled; b.onclick = onclick;
      if (on) b.classList.add('on'); return b;
    };
    let title = 'Garage — Améliorations', items = [];
    if (kind === 'garage') {
      items = Object.entries(UPGRADES).map(([id, { label }]) => {
        const level = save.upgrades[id], full = level >= MAX_LEVEL;
        return btn(`${label} ${level}/${MAX_LEVEL} — ${full ? 'maximum' : money(st.price(id))}`, full || save.money < st.price(id), () => { if (st.buy(id)) this.shop(kind); });
      });
    } else if (kind === 'armory') {
      title = 'Armurerie';
      items = WEAPON_ORDER.filter(id => id !== 'fist').map(id => {
        const w = WEAPONS[id], owned = save.weapons[id];
        return btn(`${w.name} — ${owned ? 'possédé' : money(w.price)}`, owned || save.money < w.price, () => { if (st.buyWeapon(id)) this.shop(kind); }, owned);
      });
    } else if (kind === 'dealer') {
      title = 'Concessionnaire';
      items = CARS_FOR_SALE.map(c => {
        const owned = save.cars.includes(c.id), equipped = save.car === c.id;
        return btn(`${c.name} — ${equipped ? 'équipée' : owned ? 'choisir' : money(c.price)}`, (!owned && save.money < c.price) || equipped, () => { if (st.buyCar(c)) this.shop(kind); }, equipped);
      });
    } else if (kind === 'wear') {
      title = 'Boutique — Apparence';
      items = OUTFITS.map(o => {
        const owned = save.outfits.includes(o.id), equipped = save.outfit === o.id;
        return btn(`${o.name} — ${equipped ? 'portée' : owned ? 'choisir' : money(o.price)}`, (!owned && save.money < o.price) || equipped, () => { if (st.buyOutfit(o)) this.shop(kind); }, equipped);
      });
    }
    $('shop-title').textContent = title;
    $('items').replaceChildren(...items);
    this.show('shop');
  }
}
