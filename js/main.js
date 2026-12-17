import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GameState, MAPS } from './state.js';
import { InputManager } from './input.js';
import { AudioEngine } from './audio.js';
import { World } from './world.js';
import { UI } from './ui.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { loadModels } from './models.js';
import { PlayerController, PartnerAI, PlayerCar, TrafficCar, PoliceCar, Guard, Effects, bumpCars } from './entities.js';

const renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('game'), antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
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
const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.3, 0.6, 0.9);
composer.addPass(new RenderPass(scene, camera)); composer.addPass(bloom); composer.addPass(new OutputPass());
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
});

let player, partner, car, traffic = [], police = [], guards = [];
let alarm = null, grab = 0; // secondes avant la police, temps de contact
let paused = false, driving = false, shake = 0, cooldown = 0, crewTime = 0, time = 0;
const hint = text => { document.getElementById('keys').textContent = text; };
const playing = () => state.phase === 'heist' || state.phase === 'getaway';

function start() {
  audio.init(); state.reset(); state.phase = 'heist';
  [player, partner, car, ...traffic, ...police, ...guards].forEach(e => e?.remove());
  effects.clear(); ui.stopPick();
  const map = state.map;
  world.load(map, state.weather);
  bloom.strength = world.params.bloom;
  player = new PlayerController(scene); partner = new PartnerAI(scene); car = new PlayerCar(scene);
  player.position.set(map.car[0] - 4, 0, map.car[1]);
  partner.position.set(map.car[0] - 6, 0, map.car[1] + 2);
  car.position.set(map.car[0], 0, map.car[1]);
  const path = [map.car, ...map.route.slice(1)];
  car.group.rotation.y = Math.atan2(path[1][0] - path[0][0], path[1][1] - path[0][1]);
  traffic = Array.from({ length: 10 }, (_, i) => {
    const t = new TrafficCar(scene, path, i);
    const a = path[t.target - 1], b = path[t.target], k = 0.3 + Math.random() * 0.65;
    t.position.set(a[0] + (b[0] - a[0]) * k + t.lane, 0, a[1] + (b[1] - a[1]) * k);
    return t;
  });
  const [vx, vz] = map.vault;
  guards = [ // un garde de plus à chaque quartier
    [[vx - 8, vz + 5], [vx + 8, vz + 5]],
    [[vx - 9, vz + 13], [vx - 9, vz + 2]],
    [[vx + 15, vz], [vx + 15, vz + 16]],
  ].slice(0, 1 + MAPS.indexOf(map)).map(([a, b]) => new Guard(scene, a, b));
  police = []; alarm = null; grab = 0; paused = false; driving = false; shake = cooldown = crewTime = 0;
  camera.position.set(map.car[0], 22, map.car[1] + 18);
  ui.show(null);
}

function fail(reason) {
  state.phase = 'result'; ui.stopPick(); ui.fail(reason);
}

function takeLoot() {
  state.hasLoot = true; world.loot.visible = false;
  state.addNoise(15); audio.cash();
}

function impact(position, damage) {
  state.hit(damage); effects.sparks(position); audio.crash(); shake = 0.8; cooldown = 0.6;
}

function spawnPolice() {
  const cop = new PoliceCar(scene);
  const from = driving ? car : player, angle = car.group.rotation.y + (Math.random() - 0.5);
  cop.position.set(from.position.x - Math.sin(angle) * 55, 0, from.position.z - Math.cos(angle) * 55);
  police.push(cop);
}

function updateOnFoot(dt) {
  const map = state.map;
  const running = player.update(dt, input.axis, input.held.run, world.colliders);
  state.addNoise((running ? 9 : -1.5) * dt);
  for (const guard of guards) {
    const caught = guard.update(dt, player, alarm !== null, world.colliders);
    if (guard.seeing) state.addNoise(35 * dt);
    if (caught) return fail('Un garde t’a attrapé. Évite les cônes jaunes.');
  }
  const nearVault = !state.hasLoot && Math.hypot(player.position.x - map.vault[0], player.position.z - map.vault[1]) < 5;
  const nearCar = player.position.distanceTo(car.position) < 5;
  if (ui.pick) {
    if (!nearVault) ui.stopPick();
    else if (input.pressed('drift')) {
      const outcome = ui.pressPick();
      audio.beep(outcome !== 'miss');
      if (outcome === 'miss') state.addNoise(20);
      if (outcome === 'open') takeLoot();
    }
  } else if (input.pressed('interact')) {
    if (nearVault) ui.startPick(); else partner.nextOrder();
  }
  // Sans ton aide, le partenaire force le coffre lentement et bruyamment
  if (!state.hasLoot && partner.atVault) {
    crewTime += dt; state.addNoise(5 * dt);
    if (crewTime > 12) { ui.stopPick(); takeLoot(); }
  }
  if (nearCar && state.hasLoot && input.pressed('car')) {
    if (partner.position.distanceTo(car.position) < 14) {
      driving = true; partner.group.visible = player.group.visible = false;
      state.phase = 'getaway'; if (!police.length) alarm = 2; state.stars = Math.max(state.stars, 2);
    } else partner.order = 'follow';
  }
  hint(nearVault ? 'E forcer le coffre · Espace bloquer la goupille'
    : !state.hasLoot ? 'Entre par la porte et évite les cônes de vision · E ordre au partenaire'
    : nearCar ? 'F monter en voiture (attends ton partenaire)' : 'Butin pris ! Retourne à la voiture');
}

function updateDriving(dt) {
  const drifting = input.held.drift;
  const force = car.update(dt, input.axis, drifting, state.save.upgrades.engine, world.colliders);
  if (force > 6 && !cooldown) impact(car.position, force * 0.4);
  if (drifting && Math.abs(car.speed) > 10 && input.axis.x) effects.skid(car);
  if (input.pressed('horn')) { audio.horn(); traffic.forEach(t => t.honked(car.position)); }
  if (input.pressed('drift')) {
    police.filter(p => p.position.distanceTo(car.position) < 7).forEach(p => { p.ram(car.position); effects.sparks(p.position); audio.crash(); shake = 0.6; });
  }
  for (const t of traffic) {
    const bump = bumpCars(car, t);
    if (bump > 8 && !cooldown) impact(t.position, bump * 0.2);
  }
  const [x, z] = state.map.safehouse;
  if (Math.hypot(car.position.x - x, car.position.z - z) < 8) {
    audio.cash(); ui.result(state.finishMission()); return;
  }
  if (input.pressed('car') && Math.abs(car.speed) < 2) {
    driving = false; player.group.visible = partner.group.visible = true;
    player.position.copy(car.position).x -= 3;
    partner.position.copy(car.position).x += 3;
  }
  hint('ZQSD conduire · Espace drift / coup de portière · H klaxon · Planque : zone verte');
}

function update(dt) {
  time += dt; state.time += dt; cooldown = Math.max(0, cooldown - dt);
  if (driving) updateDriving(dt); else updateOnFoot(dt);
  if (!playing()) return;
  partner.update(dt, player, state.map, world.colliders, world.room);
  traffic.forEach(t => t.update(dt));

  if (alarm === null && (state.noise >= 100 || state.phase === 'getaway')) alarm = 2;
  if (alarm > 0) {
    alarm = Math.max(0, alarm - dt);
    if (!driving) hint(`🚨 Alerte ! Police dans ${Math.ceil(alarm)} s · prends le butin et file à la voiture`);
  }
  if (alarm === 0 && police.length < Math.max(1, state.stars)) spawnPolice();
  const target = driving ? car.position : player.position;
  let nearest = Infinity;
  for (const cop of police) {
    cop.max = driving ? 29 : 9; // à pied, tu peux la distancer en courant
    cop.update(dt, time, target, world.colliders);
    const d = cop.position.distanceTo(target);
    nearest = Math.min(nearest, d);
    if (d > 90) cop.position.lerp(target, 0.6); // une patrouille semée revient dans la course
    if (driving) {
      const bump = bumpCars(cop, car);
      if (bump > 6 && !cooldown) impact(car.position, bump * 0.25);
    }
  }
  grab = !driving && nearest < 3 ? grab + dt : 0;
  if (grab > 1.2) return fail('Arrêté sur le trottoir. La discrétion, ça s’apprend.');
  if (state.hp <= 0) return fail('Ta voiture a rendu l’âme au milieu du boulevard.');
  audio.setSiren(nearest);
}

const clock = new THREE.Clock(), goal = new THREE.Vector3();
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.05);
  input.update();
  ui.navigate(input);
  if (input.pressed('pause') && playing()) { paused = !paused; ui.show(paused ? 'pause' : null); }
  if (playing() && !paused) update(dt);
  const active = playing() && !paused;
  audio.setEngine(car?.speed ?? 0, active && driving);
  if (!active) audio.setSiren(Infinity);
  if (!player) return;

  const focus = driving ? car.position : player.position;
  if (active) {
    effects.update(dt); world.update(dt, time, focus); ui.updatePick(dt);
    goal.set(focus.x, driving ? 28 : 22, focus.z + (driving ? 22 : 18));
    camera.position.lerp(goal, 1 - Math.exp(-6 * dt));
    camera.lookAt(camera.position.x, 0, camera.position.z - (driving ? 28 : 20));
    shake = Math.max(0, shake - dt * 3);
    camera.position.x += (Math.random() - 0.5) * shake;
    ui.hud(partner.order);
    ui.radar({
      player: focus, partner: driving ? null : partner.position,
      loot: state.hasLoot ? null : world.loot.position,
      safehouse: world.safe.position, police: police.map(p => p.position), guards: driving ? [] : guards.map(g => g.position),
    }, time);
  }
  composer.render();
});

// Le bouton Jouer attend la fin du chargement des modèles 3D
const playButton = document.getElementById('play');
playButton.disabled = true; playButton.textContent = 'Chargement…';
loadModels().finally(() => { playButton.disabled = false; playButton.textContent = 'Jouer'; });

// Accès de débogage : ouvrir la page avec #debug
if (location.hash === '#debug') {
  window.__dbg = { spawnPolice, state, input, world, scene, camera, renderer, start,
    get player() { return player; }, get car() { return car; }, get partner() { return partner; },
    get guards() { return guards; }, get police() { return police; }, get traffic() { return traffic; },
    drive(on) { driving = on; player.group.visible = partner.group.visible = !on; if (on) state.phase = 'getaway'; } };
}
