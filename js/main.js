import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GameState, WEAPONS, CARS_FOR_SALE, OUTFITS } from './state.js';
import { InputManager } from './input.js';
import { AudioEngine } from './audio.js';
import { World } from './world.js';
import { UI } from './ui.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { loadModels } from './models.js';
import { START, SITES, SAFEHOUSES, SECOURS, EXTRACTIONS, ROAD_HALF, generateCity, groundY, pilotNear, randomSidewalk, randomPilot } from './city.js';
import { PlayerController, PartnerAI, PlayerCar, TrafficCar, PoliceCar, Guard, Pedestrian, Effects, bumpCars, sees } from './entities.js';

const renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('game'), antialias: true });
let maxRatio = Math.min(devicePixelRatio, 1.5), ratio = maxRatio;
renderer.setPixelRatio(ratio);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
const scene = new THREE.Scene();
// Reflets sur les carrosseries, les vitres et la route
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment()).texture;
renderer.toneMappingExposure = 0.9;
const camera = new THREE.PerspectiveCamera(55, 1, 0.5, 600);
// Rendu en flottant 16 bits avec anticrénelage, puis halo lumineux sur les néons et les fenêtres
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
// Occlusion ambiante : ombres de contact qui ancrent les objets au sol (gros gain contre l'effet « plat »)
const ao = new GTAOPass(scene, camera, 1, 1);
ao.output = GTAOPass.OUTPUT.Default;
ao.updateGtaoMaterial({ radius: 3.5, distanceExponent: 1, thickness: 1.2, scale: 1.1, samples: 10, distanceFallOff: 1, screenSpaceRadius: false });
ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 4, radiusExponent: 1, rings: 2, samples: 8 });
const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.28, 0.5, 0.95); // seuil plus haut : seuls les néons/fenêtres brillent
// Étalonnage cinéma : contraste, séparation chaud/froid, aberration chromatique, vignettage, grain, flou de vitesse
const grade = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, time: { value: 0 }, blur: { value: 0 }, vignette: { value: 0.4 }, strength: { value: 1 }, contrast: { value: 1.14 }, aberr: { value: 1 } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float time, blur, vignette, strength, contrast, aberr; varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec2 c = vUv - 0.5; float r = length(c);
      // Aberration chromatique légère vers les bords (lentille)
      float a = aberr * (0.0015 + r * r * 0.004);
      vec3 col = vec3(texture2D(tDiffuse, vUv - c * a).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv + c * a).b);
      if (blur > 0.001) {
        vec3 acc = col;
        for (int i = 1; i < 7; i++) acc += texture2D(tDiffuse, vUv - c * blur * float(i) * 0.012 * smoothstep(0.1, 0.6, r) * 6.0).rgb;
        col = acc / 7.0;
      }
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      // Séparation chaud/froid (teal dans les ombres, ambre dans les hautes lumières)
      col = mix(col, col * vec3(0.82, 0.9, 1.18), (1.0 - smoothstep(0.0, 0.55, l)) * strength);
      col = mix(col, col * vec3(1.16, 1.0, 0.88), smoothstep(0.4, 1.3, l) * strength);
      col = mix(vec3(l), col, 1.0 + 0.28 * strength);               // saturation
      col = (col - 0.5) * contrast + 0.5;                           // contraste (anti-rendu plat)
      col = max(col, 0.0);
      col *= 1.0 - vignette * smoothstep(0.25, 0.98, r * 1.42);
      col += (hash(vUv * vec2(1920.0, 1080.0) + time) - 0.5) * 0.024;
      gl_FragColor = vec4(col, 1.0);
    }`,
});
composer.addPass(new RenderPass(scene, camera)); composer.addPass(ao); composer.addPass(bloom); composer.addPass(grade); composer.addPass(new OutputPass());
const resize = () => {
  renderer.setSize(innerWidth, innerHeight, false);
  composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
};
addEventListener('resize', resize); resize();

const state = new GameState(), input = new InputManager(), audio = new AudioEngine();
const world = new World(scene), effects = new Effects(scene);
const ui = new UI(state, {
  play: start, next: start, replay: start,
  resume: () => { paused = false; ui.show(null); },
  quit: () => { paused = false; state.phase = 'menu'; ui.stopPick(); ui.show('menu'); },
  radio: () => { document.getElementById('radio').textContent = audio.toggleRadio() ? 'Couper la radio' : 'Radio Palm Wave'; },
  waypoint: id => { state.waypoint = id; world.setTarget(id); paused = false; ui.show(null); },
});

// Deux gyrophares partagés, créés une fois : ajouter ou retirer une lumière à la volée forcerait toutes les matières à se recompiler (saccade)
const sirens = [0xff2040, 0x2060ff].map(color => { const l = new THREE.PointLight(color, 0, 28, 1.5); scene.add(l); return l; });

let player, partner, car, heroCar, loose = [], traffic = [], police = [], guards = [], pedestrians = [];
let camYaw = Math.PI, fov = 58, camUserYaw = 0, camPitch = 0;
// Caméra libre : glisser la souris (ou stick droit) fait pivoter/incliner la vue
{
  const canvas = document.getElementById('game');
  let dragging = false, lastX = 0, lastY = 0;
  const cl = (v, a, b) => Math.max(a, Math.min(b, v));
  canvas.addEventListener('mousedown', e => { if (e.button === 0) { dragging = true; lastX = e.clientX; lastY = e.clientY; } });
  addEventListener('mouseup', () => { dragging = false; });
  addEventListener('mousemove', e => {
    if (!dragging) return;
    camUserYaw -= (e.clientX - lastX) * 0.006; camPitch = cl(camPitch - (e.clientY - lastY) * 0.06, -3, 11);
    lastX = e.clientX; lastY = e.clientY;
  });
}
let alarm = null, grab = 0, lost = 0, extract = 0; // secondes avant la police, temps de contact, temps sans être vu, temps d'attente à l'extraction
let paused = false, driving = false, shake = 0, cooldown = 0, crewTime = 0, time = 0, message = '', messageTime = 0;
let hitStop = 0, lastHp = 100, dmgFlash = 0, whiteFlash = 0;
const dmgEl = document.getElementById('damage'), flashEl = document.getElementById('flash');
const hint = text => { document.getElementById('keys').textContent = text; };
const say = text => { message = text; messageTime = 4; };
const playing = () => state.phase === 'heist' || state.phase === 'getaway';
const dist = (a, [x, z]) => Math.hypot(a.x - x, a.z - z);
const inRoom = (p, room, pad = 0) => p.x > room.minX - pad && p.x < room.maxX + pad && p.z > room.minZ - pad && p.z < room.maxZ + pad;

// Qualité : 'low' sans halo ni ombres ni post-traitement ; 'auto' ajuste la résolution selon les images par seconde
function applyQuality() {
  const q = state.quality;
  maxRatio = q === 'low' ? 1 : Math.min(devicePixelRatio, 1.5);
  ratio = q === 'low' ? 0.85 : maxRatio;
  bloom.enabled = q !== 'low';
  ao.enabled = q === 'high';                           // occlusion ambiante : seulement en qualité Haute (coûteuse)
  world.cullDist = q === 'low' ? 320 : 400;          // zones chargées autour du joueur
  world.setShadows(q !== 'low', q === 'high' ? 2048 : 1536);
  renderer.setPixelRatio(ratio); resize();
}

function start() {
  audio.init();
  generateCity();          // nouvelle carte (relief + emplacements) à chaque partie
  state.reset(); state.phase = 'heist';
  [player, partner, ...loose, ...traffic, ...police, ...guards, ...pedestrians].forEach(e => e?.remove());
  effects.clear(); ui.stopPick();
  world.built = null;      // force la reconstruction de la ville (la carte a changé)
  world.detail = state.quality !== 'low';  // détail géométrique (corniches, toits) coupé en Basse
  world.load(state.weather);
  applyQuality();
  bloom.strength = world.params.bloom;
  grade.uniforms.vignette.value = state.weather === 'night' ? 0.55 : 0.4;
  const [sx, sz] = START.car, lowQ = state.quality === 'low', gy = groundY(sx, sz);
  const carDef = CARS_FOR_SALE.find(c => c.id === state.save.car) ?? CARS_FOR_SALE[3];
  const outfit = OUTFITS.find(o => o.id === state.save.outfit) ?? OUTFITS[0];
  player = new PlayerController(scene, outfit.color); partner = new PartnerAI(scene); car = heroCar = new PlayerCar(scene, carDef.style, carDef.color);
  loose = [car]; // voitures conduisibles libres (de départ + volées)
  car.position.set(sx, gy, sz); car.group.rotation.y = START.yaw; car.settle();
  player.position.set(sx - 1, gy, sz - 4.5); partner.position.set(sx - 3, gy, sz - 6.5);
  traffic = Array.from({ length: lowQ ? 9 : 14 }, (_, i) => new TrafficCar(scene, pilotNear(sx, sz, 60, 320), i));
  pedestrians = Array.from({ length: lowQ ? 8 : 14 }, (_, i) => {
    const s = sidewalkNear(sx, sz, 5, 160) ?? randomSidewalk();
    return new Pedestrian(scene, s.a, s.b, i);
  });
  // Un garde de plus dans les commerces les mieux gardés ; ils ne bougent que si le joueur est à proximité
  guards = state.sites.flatMap(site => site.patrols.slice(0, site.guardCount).map(([a, b]) => {
    const g = new Guard(scene, a, b); g.siteId = site.id; g.group.visible = false; return g;
  }));
  police = []; alarm = null; grab = lost = extract = 0; paused = false; driving = false; shake = cooldown = crewTime = 0;
  camYaw = START.yaw; camera.position.set(sx - 12, 6, sz - 4.5);
  say('Ville ouverte : M ouvre la carte, choisis un braquage');
  ui.show(null);
}

// Trottoir tiré au hasard à une certaine distance d'un point
function sidewalkNear(x, z, min, max) {
  for (let i = 0; i < 90; i++) {
    const s = randomSidewalk(), d = Math.hypot(s.a[0] - x, s.a[1] - z);
    if (d >= min && d <= max) return s;
  }
  return null;
}

function fail(reason) {
  state.phase = 'result'; ui.stopPick(); ui.fail(reason);
}

function takeLoot(site) {
  site.looted = true; world.markLooted(site.id);
  state.hasLoot = true; state.target = site; state.phase = 'getaway';
  state.addNoise(15); state.stars = Math.max(state.stars, 2); audio.cash();
  if (alarm === null) alarm = 2;
  say('Butin pris ! Fuis vers une planque ou une extraction');
}

function impact(position, damage) {
  state.hit(damage); effects.sparks(position); audio.crash();
  shake = Math.min(1.2, 0.5 + damage * 0.06); cooldown = 0.6;
  hitStop = Math.min(0.09, 0.03 + damage * 0.004); // bref figé d'image : donne du poids au choc
  input.rumble(Math.min(1, 0.4 + damage * 0.05), 180);
}

function spawnPolice() {
  const eye = driving ? car.position : player.position;
  const cop = new PoliceCar(scene);
  cop.spawn(pilotNear(eye.x, eye.z, 90, 170));
  police.push(cop);
}

// Voiture la plus proche où monter (libre, de la circulation ou garée)
function enterableCar(reach = 4.5) {
  let best = null, bd = reach;
  for (const v of [...loose, ...traffic, ...world.parked]) {
    const d = v.position.distanceTo(player.position);
    if (d < bd) { best = v; bd = d; }
  }
  return best;
}

// Monte dans une voiture : on la détache de l'IA / du décor et on en prend le contrôle
function enterCar(v) {
  const ti = traffic.indexOf(v);
  if (ti >= 0) { traffic.splice(ti, 1); traffic.push(new TrafficCar(scene, pilotNear(v.position.x, v.position.z, 150, 250), Math.floor(Math.random() * 8))); }
  const pi = world.parked.indexOf(v);
  if (pi >= 0) { world.parked.splice(pi, 1); scene.add(v.group); } // sort de sa zone, suit désormais le joueur
  if (!loose.includes(v)) loose.push(v);
  car = v; driving = true; player.group.visible = partner.group.visible = false;
  if (v !== heroCar) say('Voiture volée !');
}

function exitCar() {
  driving = false; player.group.visible = partner.group.visible = true;
  player.position.copy(car.position).x -= 3;
  partner.position.copy(car.position).x += 3;
}

// Utilise l'arme courante (poings/batte en mêlée, pistolet/fusil au tir)
function useWeapon() {
  const w = WEAPONS[state.weapon];
  if (state.fireCd > 0) return;
  state.fireCd = w.rate;
  if (w.melee) melee(w); else shoot(w);
}

// Mêlée : projette au sol les piétons devant toi, casse les vitrines du braquage "casse"
function melee(w) {
  player.punch(); shake = 0.22; audio.swing();
  const fx = Math.sin(player.group.rotation.y), fz = Math.cos(player.group.rotation.y);
  let hit = false;
  for (const p of pedestrians) {
    const dx = p.position.x - player.position.x, dz = p.position.z - player.position.z, d = Math.hypot(dx, dz);
    if (d < w.range && (dx * fx + dz * fz) / (d || 1) > 0.1) { p.hitBy(player.position); effects.sparks(p.position); hit = true; }
  }
  smashNearbyCases();
  if (hit) { pedestrians.forEach(p => p.scare(player.position)); audio.crash(); state.addNoise(w.noise); input.rumble(0.3, 90); }
}

// Tir : rayon depuis le joueur dans l'axe de la caméra, touche police / gardes / piétons
function shoot(w) {
  const aim = camYaw, dirx = Math.sin(aim), dirz = Math.cos(aim);
  player.group.rotation.y = aim;
  const origin = player.position, muzzle = new THREE.Vector3(origin.x + dirx * 1.2, origin.y + 1.3, origin.z + dirz * 1.2);
  let best = null, bestT = w.range;
  const consider = (obj, radius, type) => {
    const ox = obj.position.x - origin.x, oz = obj.position.z - origin.z, t = ox * dirx + oz * dirz;
    if (t < 0.5 || t > bestT) return;
    if (Math.abs(ox * dirz - oz * dirx) > radius) return; // écart latéral au rayon
    if (sees(origin, obj.position, world.colliders)) { best = { obj, type }; bestT = t; }
  };
  for (const c of police) if (!c.dead) consider(c, 2.4, 'police');
  for (const g of guards) if (g.group.visible) consider(g, 1.3, 'guard');
  for (const p of pedestrians) if (p.group.visible && p.knocked <= 0) consider(p, 1.0, 'ped');
  const end = best ? new THREE.Vector3(best.obj.position.x, origin.y + 1.1, best.obj.position.z)
    : new THREE.Vector3(origin.x + dirx * bestT, muzzle.y, origin.z + dirz * bestT);
  effects.tracer(muzzle, end); audio.shot(); shake = 0.2; whiteFlash = 0.12; input.rumble(0.35, 90);
  state.addNoise(w.noise); state.stars = Math.max(state.stars, 3);
  if (alarm === null) alarm = 2;
  if (!best) return;
  effects.sparks(end);
  if (best.type === 'police') { if (best.obj.damage(w.dmg)) { effects.smoke(best.obj.position); audio.crash(); say('Voiture de police hors service !'); } }
  else if (best.type === 'ped') best.obj.hitBy(origin);
  else if (best.type === 'guard') { const i = guards.indexOf(best.obj); if (i >= 0) { best.obj.remove(); guards.splice(i, 1); } }
}

// Casse des vitrines à portée (utile au braquage "casse")
function smashNearbyCases() {
  const sw = activeSite() && world.sites.find(s => s.id === activeSite().id);
  if (!sw?.cases) return;
  for (const glass of sw.cases) {
    if (!glass.visible) continue;
    if (Math.hypot(glass.position.x - player.position.x, glass.position.z - player.position.z) < 3.2) {
      glass.visible = false; effects.sparks(glass.position); state.addNoise(8);
    }
  }
}
const casesLeft = site => { const sw = world.sites.find(s => s.id === site.id); return sw?.cases.filter(g => g.visible).length ?? 0; };

// Commerce non pillé le plus proche du joueur (dans 70 m)
function activeSite() {
  let best = null, bestDist = 70;
  for (const s of state.sites) {
    if (s.looted) continue;
    const d = Math.hypot(player.position.x - s.pos[0], player.position.z - s.pos[1]);
    if (d < bestDist) { best = s; bestDist = d; }
  }
  return best;
}

const HEIST_LABEL = { lockpick: 'Crochetage', hack: 'Piratage', smash: 'Casse de vitrines', holdup: 'Braquage à main armée', van: 'Fourgon blindé' };

function updateOnFoot(dt) {
  const running = player.update(dt, input.axis, input.held.run, world.colliders);
  state.addNoise((running ? 9 : -1.5) * dt);
  // Changer d'arme
  if (input.pressed('weapon')) state.cycleWeapon();
  for (const [k, id] of [['w1', 'fist'], ['w2', 'bat'], ['w3', 'pistol'], ['w4', 'rifle']]) if (input.pressed(k)) state.selectWeapon(id);
  const site = activeSite();
  if (site && !state.hasLoot && state.target !== site && inRoom(player.position, site.room, 4)) state.startHeist(site);
  for (const guard of guards) {
    const near = Math.hypot(guard.position.x - player.position.x, guard.position.z - player.position.z) < 80;
    guard.group.visible = near;
    if (!near) continue;
    const caught = guard.update(dt, player, alarm !== null, world.colliders);
    if (guard.seeing) state.addNoise(35 * dt);
    if (caught) return fail('Un garde t’a attrapé. Évite les cônes jaunes.');
  }
  const nearVault = site && Math.hypot(player.position.x - site.vault[0], player.position.z - site.vault[1]) < 6;
  const enter = enterableCar();
  const kind = site?.kind ?? 'lockpick';
  let heistHint = '';

  if (site && !state.hasLoot && state.target === site) {
    if (kind === 'lockpick' || kind === 'hack') {
      const need = kind === 'hack' ? 4 : 3;
      if (ui.pick) {
        if (!nearVault) ui.stopPick();
        else if (input.pressed('drift')) {
          const outcome = ui.pressPick();
          audio.beep(outcome !== 'miss');
          if (outcome === 'miss') state.addNoise(kind === 'hack' ? 10 : 20);
          if (outcome === 'open') takeLoot(site);
        }
        heistHint = kind === 'hack' ? 'Espace quand le curseur est dans la zone (piratage)' : 'Espace pour bloquer la goupille';
      } else if (nearVault) { heistHint = `E : ${HEIST_LABEL[kind]}`; if (input.pressed('interact')) ui.startPick(need, kind === 'hack' ? 'Espace : valider la séquence' : 'Espace pour bloquer la goupille'); }
      // Le partenaire peut forcer lentement (crochetage/piratage) si tu l'envoies au coffre
      if (partner.atVault) { crewTime += dt; state.addNoise(5 * dt); if (crewTime > 14) { crewTime = 0; ui.stopPick(); takeLoot(site); } }
    } else if (kind === 'smash') {
      heistHint = `Espace : fracasse les vitrines (${casesLeft(site)} restantes)`;
      if (casesLeft(site) === 0) takeLoot(site);
    } else if (kind === 'van') {
      heistHint = `Espace : défonce le fourgon (${Math.max(0, 6 - (site.vanHits ?? 0))} coups)`;
      if ((site.vanHits ?? 0) >= 6) takeLoot(site);
    } else if (kind === 'holdup') {
      if (nearVault) {
        if (WEAPONS[state.weapon].melee) heistHint = 'Équipe un pistolet/fusil (G) pour menacer';
        else { site.hold = (site.hold ?? 0) + dt; state.addNoise(26 * dt); state.stars = Math.max(state.stars, 2); heistHint = `Menace la caisse… ${Math.min(100, Math.round((site.hold / 4.5) * 100))} %`; if (site.hold > 4.5) takeLoot(site); }
      } else heistHint = 'Va au comptoir, arme au poing';
    }
  }

  // Magasins : entrer avec E
  const shop = nearShop();
  if (shop && !nearVault && input.pressed('interact')) { openShop(shop); return; }

  // Interactions générales
  if (!ui.pick && !shop && input.pressed('interact') && !(nearVault && (kind === 'lockpick' || kind === 'hack'))) partner.nextOrder();
  if (input.pressed('drift') && !ui.pick) { heistMelee(); useWeapon(); } // Espace : arme (et casse/fourgon si braquage)
  if (enter && input.pressed('car')) enterCar(enter);

  hint(heistHint || (shop ? `E : entrer — ${shop.name}`
    : enter ? `F voler cette voiture · Espace : ${WEAPONS[state.weapon].name}`
    : state.hasLoot ? 'Butin pris ! Trouve une voiture (F) et file' : `Espace : ${WEAPONS[state.weapon].name} · G arme · F voiture · M carte`));
}

function nearShop() {
  return world.shops.find(s => Math.hypot(player.position.x - s.pos[0], player.position.z - s.pos[1]) < s.r);
}
function openShop(shop) { paused = true; ui.shop(shop.kind, true); }

// Dégâts de mêlée spécifiques au braquage en cours (casse de vitrines, fourgon)
function heistMelee() {
  const site = activeSite();
  if (!site || state.hasLoot || state.target !== site || !WEAPONS[state.weapon].melee) return;
  if (site.kind === 'van' && Math.hypot(player.position.x - site.vault[0], player.position.z - site.vault[1]) < 4.5) {
    site.vanHits = (site.vanHits ?? 0) + 1; effects.sparks(new THREE.Vector3(site.vault[0], groundY(site.vault[0], site.vault[1]) + 1.5, site.vault[1]));
    audio.crash(); state.addNoise(12); shake = 0.3;
  }
}

// Extractions : planque (gratuite, mais grillée si la police te suit) ou secours (hélico / bateau, 25 % de commission)
function checkExtraction(dt) {
  if (!state.hasLoot) { extract = 0; return false; }
  let holding = false;
  for (const e of EXTRACTIONS) {
    if (state.burned.has(e.id) || dist(car.position, e.pos) > e.r) continue;
    if (e.kind === 'safe') {
      if (police.some(p => p.position.distanceTo(car.position) < 40)) {
        state.burned.add(e.id); world.setBurned(e.id); say(`${e.name} grillée : la police t’a suivi !`); audio.crash();
      } else { audio.cash(); ui.result(state.finishMission('safe')); return true; }
    } else {
      holding = true; extract += dt;
      hint(`${e.name} : reste immobile ${Math.max(0, 1.5 - extract).toFixed(1)} s`);
      if (Math.abs(car.speed) > 4) extract = 0;
      else if (extract > 1.5) { audio.cash(); ui.result(state.finishMission(e.kind)); return true; }
    }
  }
  if (!holding) extract = 0;
  return false;
}

function updateDriving(dt) {
  const drifting = input.held.drift;
  const force = car.drive(dt, input.axis, drifting, state.save.upgrades.engine, world.colliders);
  if (force > 6 && !cooldown) impact(car.position, force * 0.4);
  if (drifting && Math.abs(car.speed) > 10 && input.axis.x) effects.skid(car);
  if (drifting && Math.abs(car.speed) > 17 && Math.random() < 0.3) effects.smoke(car.position); // fumée de pneus
  if (input.pressed('horn')) { audio.horn(); traffic.forEach(t => t.honked(car.position)); pedestrians.forEach(p => p.scare(car.position)); }
  if (Math.abs(car.speed) > 14) pedestrians.forEach(p => { if (p.position.distanceTo(car.position) < 7) p.scare(car.position); });
  if (input.pressed('drift')) {
    police.filter(p => p.position.distanceTo(car.position) < 7).forEach(p => { p.ram(car.position); effects.sparks(p.position); audio.crash(); shake = 0.6; });
  }
  for (const t of traffic) {
    const bump = bumpCars(car, t);
    if (bump > 8 && !cooldown) impact(t.position, bump * 0.2);
  }
  // On bouscule aussi les voitures garées et les autres voitures volées proches
  for (const v of [...world.parked, ...loose]) {
    if (v === car || v.position.distanceTo(car.position) > 14) continue;
    const bump = bumpCars(car, v);
    if (bump > 8 && !cooldown) impact(v.position, bump * 0.2);
  }
  if (checkExtraction(dt)) return;
  if (input.pressed('car') && Math.abs(car.speed) < 2) exitCar();
  if (!extract) hint(state.hasLoot ? 'Fuis ! Planque verte (surveillée) ou hélico / bateau (−25 %) · M carte' : 'ZQSD conduire · Espace drift · H klaxon · M carte · F descendre');
}

// Recycle la circulation et les piétons qui sont loin du joueur pour que la ville paraisse toujours vivante autour de lui
function recycle(eye) {
  for (const t of traffic) {
    if (t.position.distanceTo(eye) > 260) t.respawn(pilotNear(eye.x, eye.z, 140, 250), 5);
  }
  const ped = pedestrians.find(p => p.position.distanceTo(eye) > 150);
  if (ped) { const s = sidewalkNear(eye.x, eye.z, 60, 140); if (s) ped.place(s.a, s.b); }
  // Les voitures volées abandonnées loin du joueur disparaissent (on garde toujours celle de départ et l'actuelle)
  for (let i = loose.length - 1; i >= 0; i--) {
    const v = loose[i];
    if (v !== car && v !== heroCar && v.position.distanceTo(eye) > 320) { v.remove(); loose.splice(i, 1); }
  }
}

function update(dt) {
  time += dt; state.time += dt; cooldown = Math.max(0, cooldown - dt); messageTime = Math.max(0, messageTime - dt);
  state.fireCd = Math.max(0, state.fireCd - dt);
  if (driving) updateDriving(dt); else updateOnFoot(dt);
  if (!playing()) return;
  const site = activeSite();
  partner.update(dt, player, { vault: site && inRoom(player.position, site.room, 30) ? site.vault : null, car: [car.position.x, car.position.z], room: site?.room ?? null }, world.colliders);
  const eye = driving ? car.position : player.position;
  const others = [car, ...traffic];
  for (const t of traffic) t.update(dt, others);
  for (const p of pedestrians) { // inutile d'animer ce qui est hors de vue
    p.group.visible = p.position.distanceTo(eye) < 100;
    if (p.group.visible) p.update(dt, world.colliders);
  }
  recycle(eye);

  if (alarm === null && state.noise >= 100) alarm = 2;
  if (alarm > 0) {
    alarm = Math.max(0, alarm - dt);
    if (!driving) hint(`🚨 Alerte ! Police dans ${Math.ceil(alarm)} s`);
  }
  const wanted = Math.max(1, state.stars);
  const activeCops = police.filter(c => !c.dead).length;
  // Plus d'étoiles = plus de voitures (jusqu'à 8) et plus rapides
  if (alarm === 0 && activeCops < Math.min(2 + wanted, 8)) spawnPolice();
  const target = eye;
  let nearest = Infinity;
  for (const cop of police) {
    cop.max = driving ? 30 + wanted : 9 + wanted * 0.5; // à pied, tu peux la distancer en courant
    cop.update(dt, time, target, world.colliders);
    if (cop.dead) { cop.deadT = (cop.deadT ?? 0) + dt; if (Math.random() < dt * 2.5) effects.smoke(cop.position); continue; }
    const d = cop.position.distanceTo(target);
    nearest = Math.min(nearest, d);
    if (driving) { const bump = bumpCars(cop, car); if (bump > 6 && !cooldown) impact(car.position, bump * 0.25); }
    // Riposte au flingue à partir de 3 étoiles
    if (wanted >= 3 && d < 46 && cop.fireCd <= 0 && sees(cop.position, target, world.colliders)) {
      cop.fireCd = 1.0 + Math.random() * 0.9;
      effects.tracer(new THREE.Vector3(cop.position.x, cop.position.y + 1.4, cop.position.z), new THREE.Vector3(target.x, target.y + 1.1, target.z));
      audio.shot();
      if (Math.random() < 0.55) { state.hit(5 + wanted); shake = 0.3; } // certains tirs portent (réduit par le blindage)
    }
  }
  // Les épaves immobiles disparaissent au bout d'un moment
  for (let i = police.length - 1; i >= 0; i--) { const c = police[i]; if (c.dead && (c.deadT ?? 0) > 9) { c.remove(); police.splice(i, 1); } }
  // Police semée : aucun flic actif à moins de 120 m pendant 8 secondes (tu peux aussi les neutraliser)
  const aliveNear = police.some(c => !c.dead && c.position.distanceTo(target) < 120);
  if (police.length && !aliveNear) lost += dt; else lost = 0;
  if (lost > 8) {
    police.forEach(p => p.remove()); police = []; lost = 0; alarm = null;
    state.stars = 0; state.noise = 0; say('Police semée !');
  }
  // Gyrophares : les deux lumières partagées suivent les voitures de police les plus proches
  const close = [...police].sort((a, b) => a.position.distanceTo(eye) - b.position.distanceTo(eye));
  sirens.forEach((light, i) => {
    const cop = close[i] ?? close[0];
    if (!cop) { light.intensity = 0; return; }
    light.position.set(cop.position.x, 2.8, cop.position.z);
    light.intensity = cop.phase === i ? 60 : 0;
  });
  grab = !driving && nearest < 3 ? grab + dt : 0;
  if (grab > 1.2) return fail('Arrêté sur le trottoir. La discrétion, ça s’apprend.');
  if (state.hp <= 0) return fail(driving ? 'Ta voiture a explosé au milieu du boulevard.' : 'Tu es tombé sous les balles.');
  audio.setSiren(nearest);
}

// Repère de la carte (commerces, planques, extractions) sous forme de points {id, x, z, ...}
function mapData() {
  const p = driving ? car.position : player.position;
  const wp = state.waypoint && [...state.sites, ...EXTRACTIONS].find(e => e.id === state.waypoint);
  return {
    player: { x: p.x, z: p.z },
    sites: state.sites.map(s => ({ ...s, x: s.pos[0], z: s.pos[1] })),
    safehouses: SAFEHOUSES.map(h => ({ ...h, x: h.pos[0], z: h.pos[1], burned: state.burned.has(h.id) })),
    secours: SECOURS.map(h => ({ ...h, x: h.pos[0], z: h.pos[1] })),
    shops: world.shops.map(s => ({ ...s, x: s.pos[0], z: s.pos[1] })),
    police: police.map(c => ({ x: c.position.x, z: c.position.z })),
    guards: [],
    partner: driving ? null : partner.position,
    waypoint: wp ? { id: wp.id, x: wp.pos[0], z: wp.pos[1] } : null,
  };
}

function objective(eye) {
  if (messageTime > 0) return message;
  if (state.hasLoot) {
    const best = EXTRACTIONS.filter(e => !state.burned.has(e.id)).map(e => ({ e, d: dist(eye, e.pos) })).sort((a, b) => a.d - b.d)[0];
    return `Butin : ${state.target.name}. Extraction la plus proche : ${best.e.name} (${Math.round(best.d)} m)`;
  }
  const wp = state.waypoint && [...state.sites, ...EXTRACTIONS].find(e => e.id === state.waypoint);
  if (wp) return `Objectif : ${wp.name} · ${Math.round(dist(eye, wp.pos))} m`;
  return 'Ville ouverte : M = carte et contrats';
}

const clock = new THREE.Clock(), goal = new THREE.Vector3(), look = new THREE.Vector3(0, 0, -10), lookGoal = new THREE.Vector3();
let frames = 0, frameTime = 0;
renderer.setAnimationLoop(() => {
  const real = Math.min(clock.getDelta(), 0.05);
  // Hit-stop : le temps du jeu ralentit un court instant sur les gros chocs (du poids à l'impact)
  hitStop = Math.max(0, hitStop - real);
  const dt = hitStop > 0 ? real * 0.12 : real;
  input.update();
  ui.navigate(input);
  if (playing()) {
    const onMap = ui.screen === 'mapview', onShop = ui.screen === 'shop';
    if (input.pressed('map')) {
      if (onMap) { paused = false; ui.show(null); } else if (!paused) { paused = true; ui.openMap(mapData()); }
    } else if (input.pressed('pause')) {
      if (onMap || onShop) { paused = false; ui.show(null); } else { paused = !paused; ui.show(paused ? 'pause' : null); }
    }
  }
  if (playing() && !paused) update(dt);
  const active = playing() && !paused;
  audio.setEngine(car?.speed ?? 0, active && driving);
  if (!active) audio.setSiren(Infinity);
  if (!player) return;

  // Résolution dynamique : on baisse la définition quand ça rame, on la remonte quand il y a de la marge
  if (active && state.quality === 'auto') {
    frames++; frameTime += dt;
    if (frameTime > 1.5) {
      const fps = frames / frameTime; frames = 0; frameTime = 0;
      const next = fps < 42 ? Math.max(0.6, ratio - 0.15) : fps > 58 ? Math.min(maxRatio, ratio + 0.1) : ratio;
      if (Math.abs(next - ratio) > 0.01) { ratio = next; renderer.setPixelRatio(ratio); resize(); }
    }
  }

  const focus = driving ? car.position : player.position;
  if (active) {
    effects.update(dt); world.update(dt, time, focus); ui.updatePick(dt);
    // Caméra libre : stick droit de la manette en plus de la souris
    camUserYaw -= (input.look?.x ?? 0) * 2.2 * dt; camPitch = Math.max(-3, Math.min(11, camPitch - (input.look?.y ?? 0) * 8 * dt));
    // En conduite, la vue se recentre doucement derrière la voiture
    if (driving && Math.abs(car.speed) > 6) { camUserYaw *= Math.exp(-1.6 * dt); camPitch *= Math.exp(-1.2 * dt); }
    const wantYaw = driving ? car.group.rotation.y : Math.PI;
    camYaw += Math.atan2(Math.sin(wantYaw - camYaw), Math.cos(wantYaw - camYaw)) * (1 - Math.exp(-(driving ? 3.2 : 4) * dt));
    const eff = camYaw + camUserYaw, fwd = Math.abs(car.speed);
    const back = driving ? 12.5 + fwd * 0.14 : 10.5, height = (driving ? 5.6 + fwd * 0.03 : 7.4) + camPitch, ahead = driving ? 10 : 7;
    goal.set(focus.x - Math.sin(eff) * back, focus.y + height, focus.z - Math.cos(eff) * back);
    camera.position.lerp(goal, 1 - Math.exp(-(driving ? 9 : 7) * dt));
    look.lerp(lookGoal.set(focus.x + Math.sin(eff) * ahead, focus.y + (driving ? 1.2 : 1.5), focus.z + Math.cos(eff) * ahead), 1 - Math.exp(-10 * dt));
    camera.lookAt(look);
    const wantFov = driving ? 58 + Math.min(fwd, 36) * 0.5 : 56;
    fov += (wantFov - fov) * (1 - Math.exp(-4 * dt));
    if (Math.abs(camera.fov - fov) > 0.05) { camera.fov = fov; camera.updateProjectionMatrix(); }
    // Flou de vitesse réduit (démarre plus tard, plafonne plus bas)
    grade.uniforms.blur.value += ((driving ? Math.max(0, fwd - 30) / 70 : 0) - grade.uniforms.blur.value) * (1 - Math.exp(-5 * dt));
    document.getElementById('speedo').classList.toggle('hidden', !driving);
    document.getElementById('kmh').textContent = Math.round(fwd * 4);
    shake = Math.max(0, shake - real * 3);
    const amp = shake * 0.9;
    camera.position.x += (Math.random() - 0.5) * amp; camera.position.y += (Math.random() - 0.5) * amp * 0.7;
    // Flash rouge quand on encaisse ; pulsation quand la santé est basse
    if (state.hp < lastHp - 0.3) dmgFlash = Math.min(1, dmgFlash + 0.2 + (lastHp - state.hp) * 0.05);
    lastHp = state.hp;
    if (state.hp < 30) dmgFlash = Math.max(dmgFlash, 0.1 + 0.07 * (0.5 + 0.5 * Math.sin(time * 7)));
    ui.hud(partner.order, WEAPONS[state.weapon].name);
    document.getElementById('objective').textContent = objective(focus);
    const data = mapData();
    ui.radar({ ...data, player: focus, guards: driving ? [] : guards.filter(g => g.group.visible).map(g => g.position), police: police.map(p => p.position) }, time, camYaw);
  }
  // Superpositions d'impact (toujours décrémentées, même en pause)
  dmgFlash = Math.max(0, dmgFlash - real * 2.2); whiteFlash = Math.max(0, whiteFlash - real * 4.5);
  if (!active) { dmgFlash = 0; }
  dmgEl.style.opacity = dmgFlash; flashEl.style.opacity = whiteFlash;
  grade.uniforms.time.value = performance.now() % 1000;
  if (state.quality === 'low') renderer.render(scene, camera); else composer.render();
});

// Le bouton Jouer attend la fin du chargement des modèles 3D
const playButton = document.getElementById('play');
playButton.disabled = true; playButton.textContent = 'Chargement…';
loadModels().finally(() => { playButton.disabled = false; playButton.textContent = 'Jouer'; });

// Accès de débogage : ouvrir la page avec #debug
if (location.hash === '#debug') {
  window.__dbg = { spawnPolice, state, input, world, scene, camera, renderer, start, takeLoot, enterCar, enterableCar, useWeapon, shoot, melee, ui, nearShop,
    get player() { return player; }, get car() { return car; }, get partner() { return partner; }, get loose() { return loose; },
    get guards() { return guards; }, get pedestrians() { return pedestrians; }, get police() { return police; }, get traffic() { return traffic; },
    get camYaw() { return camYaw; }, set camYaw(v) { camYaw = v; },
    drive(on) { driving = on; player.group.visible = partner.group.visible = !on; } };
}
