import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Pilot, randomPilot, nearestNode, DIRS, LANE, nodePos, groundY } from './city.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// --- Personnages humains construits en géométrie (teints, cheveux, habits variés) ---
const SKINS = [0xf3c9a6, 0xe6b088, 0xd49a6a, 0xa8703f, 0x7a4a24, 0xf7d7bb];
const HAIRS = [0x241a12, 0x3d2817, 0x120f0d, 0x5c3a1e, 0x9a9a9a, 0xc9a05a, 0x6b3b2a, 0x8a1f1f];
const PANTS = [0x2a2f45, 0x34343c, 0x45392a, 0x1f3a4a, 0x4a2f3a, 0x3a4a2f, 0x55504a];
const SHOES = [0x15151a, 0x2a2018, 0x3a3a40, 0xeeeeee];
let charSeed = 1;
const prng = s => () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;

// Construit un humain articulé dans `group`. Renvoie les pivots de jambes et de bras pour l'animation.
function buildHuman(group, { skin, hair, shirt, pants, shoes }) {
  const mat = (c, extra) => { const m = new THREE.MeshStandardMaterial({ color: c, roughness: 0.82, ...extra }); return m; };
  const Sk = mat(skin), Sh = mat(shirt, { roughness: 0.78 }), Pa = mat(pants), Ha = mat(hair, { roughness: 0.95 }), Bo = mat(shoes, { roughness: 0.6 }), Ey = mat(0x16161f);
  const box = (w, h, d, m, x, y, z) => { const me = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); me.position.set(x, y, z); me.castShadow = me.receiveShadow = true; group.add(me); return me; };
  box(0.64, 0.52, 0.36, Sh, 0, 1.29, 0);                 // torse
  box(0.3, 0.14, 0.18, Sh, 0, 1.52, 0);                  // épaules/col
  box(0.52, 0.24, 0.32, Pa, 0, 0.99, 0);                 // bassin
  box(0.17, 0.12, 0.17, Sk, 0, 1.63, 0);                 // cou
  box(0.3, 0.34, 0.3, Sk, 0, 1.84, 0);                   // tête
  box(0.33, 0.16, 0.33, Ha, 0, 1.99, 0);                 // cheveux (dessus)
  box(0.33, 0.26, 0.12, Ha, 0, 1.86, -0.12);             // cheveux (arrière)
  for (const ex of [-0.07, 0.07]) box(0.05, 0.06, 0.05, Ey, ex, 1.85, 0.155); // yeux (face +z)
  const limb = (px, py) => { const g = new THREE.Group(); g.position.set(px, py, 0); group.add(g); return g; };
  const legs = [-0.16, 0.16].map(x => {
    const g = limb(x, 0.92);
    const th = new THREE.Mesh(new THREE.BoxGeometry(0.23, 0.9, 0.25), Pa); th.position.y = -0.45; th.castShadow = true; g.add(th);
    const sh = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.13, 0.33), Bo); sh.position.set(0, -0.92, 0.05); sh.castShadow = true; g.add(sh);
    return g;
  });
  const arms = [-0.41, 0.41].map(x => {
    const g = limb(x, 1.5);
    const up = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.5, 0.19), Sh); up.position.y = -0.25; up.castShadow = true; g.add(up);
    const fo = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.44, 0.16), Sk); fo.position.y = -0.67; fo.castShadow = true; g.add(fo);
    return g;
  });
  return { legs, arms };
}

function part(group, w, h, d, color, x, y, z, extra = {}) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color, flatShading: true, ...extra }));
  m.position.set(x, y, z); m.castShadow = true; group.add(m);
  return m;
}

// Repousse un cercle hors des rectangles du décor ; renvoie true en cas de contact
// colliders : tableau de rectangles ou grille spatiale (méthode near)
export function collide(position, radius, colliders) {
  let hit = false;
  const list = colliders.near ? colliders.near(position.x, position.z) : colliders;
  for (const c of list) {
    const dx = position.x - clamp(position.x, c.minX, c.maxX);
    const dz = position.z - clamp(position.z, c.minZ, c.maxZ);
    const d = Math.hypot(dx, dz);
    if (d > 0 && d < radius) {
      position.x += dx / d * (radius - d); position.z += dz / d * (radius - d); hit = true;
    }
  }
  return hit;
}

// Sépare deux véhicules (2 cercles chacun) ; renvoie la violence du choc
export function bumpCars(a, b) {
  const ends = car => [-1.15, 1.15].map(o => ({
    x: car.position.x + Math.sin(car.group.rotation.y) * o,
    z: car.position.z + Math.cos(car.group.rotation.y) * o,
  }));
  let depth = 0, nx = 0, nz = 0;
  for (const p of ends(a)) for (const q of ends(b)) {
    const dx = q.x - p.x, dz = q.z - p.z, d = Math.hypot(dx, dz);
    if (d > 0 && 2.6 - d > depth) { depth = 2.6 - d; nx = dx / d; nz = dz / d; }
  }
  if (!depth) return 0;
  // La poussée doit toujours éloigner les centres
  if (nx * (b.position.x - a.position.x) + nz * (b.position.z - a.position.z) < 0) { nx = -nx; nz = -nz; }
  a.position.x -= nx * depth / 2; a.position.z -= nz * depth / 2;
  b.position.x += nx * depth / 2; b.position.z += nz * depth / 2;
  const force = Math.abs(a.speed - b.speed * Math.cos(a.group.rotation.y - b.group.rotation.y));
  a.speed *= 0.92;
  return force;
}

class Entity {
  constructor(scene) { this.scene = scene; this.group = new THREE.Group(); scene.add(this.group); }
  get position() { return this.group.position; }
  remove() {
    this.group.traverse(o => { o.geometry?.dispose(); if (!o.material?.userData.shared) o.material?.dispose(); });
    this.scene.remove(this.group);
  }
}

class Character extends Entity {
  // kind : 'soldier' (uniforme de garde) ou autre (civil) ; shirt : couleur du haut
  constructor(scene, shirt, kind = 'civ', tint = shirt) {
    super(scene);
    this.cycle = 0;
    const rnd = prng(charSeed++ * 2654435761 >>> 0 || 1), pick = a => a[(rnd() * a.length) | 0];
    const opts = kind === 'soldier'
      ? { skin: pick(SKINS), hair: pick(HAIRS), shirt: 0x2c3550, pants: 0x20242e, shoes: 0x14141a }
      : { skin: pick(SKINS), hair: pick(HAIRS), shirt, pants: pick(PANTS), shoes: pick(SHOES) };
    const built = buildHuman(this.group, opts);
    this.legs = built.legs; this.arms = built.arms;
  }
  walk(dx, dz, speed, dt, colliders) {
    const length = Math.hypot(dx, dz);
    if (length > 0.05) {
      const scale = speed * dt / Math.max(1, length);
      this.position.x += dx * scale; this.position.z += dz * scale;
      this.group.rotation.y = Math.atan2(dx, dz);
      this.cycle += dt * speed * 1.7;
    }
    const swing = length > 0.05 ? Math.sin(this.cycle) * Math.min(1, speed / 7) : 0;
    if (this.legs) { this.legs[0].rotation.x = swing * 0.8; this.legs[1].rotation.x = -swing * 0.8; }
    if (this.arms) { this.arms[0].rotation.x = -swing * 0.65; this.arms[1].rotation.x = swing * 0.65; }
    collide(this.position, 0.6, colliders);
    this.position.y = groundY(this.position.x, this.position.z); // suit le relief
  }
}

const COATS = [0xff6fb5, 0x5ad1d1, 0xf5c65a, 0xb08cff, 0xf2f2f2, 0x7fb7ff, 0xff9a5a];

// Piéton qui fait des allers-retours sur le trottoir et s'enfuit quand une voiture klaxonne
export class Pedestrian extends Character {
  constructor(scene, a, b, index) {
    super(scene, COATS[index % COATS.length], 'civ', COATS[index % COATS.length]);
    this.path = [a, b]; this.target = 1; this.panic = 0; this.knocked = 0; this.from = new THREE.Vector3(); this.shove = new THREE.Vector3();
    this.position.set(a[0], 0, a[1]);
    this.group.traverse(o => { if (o.isMesh) o.castShadow = false; }); // piétons sans ombre portée (perf)
  }
  // Réutilise le piéton sur un autre bout de trottoir
  place(a, b) {
    this.path = [a, b]; this.target = 1; this.panic = 0; this.knocked = 0;
    this.group.rotation.x = 0; this.position.set(a[0], 0, a[1]);
  }
  scare(from) {
    if (this.position.distanceTo(from) < 20) { this.panic = 2.5; this.from.copy(from); }
  }
  // Reçoit un coup de poing : projeté au sol puis se relève et s'enfuit
  hitBy(from) {
    this.knocked = 1.5; this.from.copy(from);
    const dx = this.position.x - from.x, dz = this.position.z - from.z, d = Math.hypot(dx, dz) || 1;
    this.shove.set(dx / d, 0, dz / d);
  }
  update(dt, colliders) {
    if (this.knocked > 0) {
      this.knocked -= dt;
      this.position.addScaledVector(this.shove, 7 * dt); this.shove.multiplyScalar(Math.max(0, 1 - 4 * dt));
      this.group.rotation.x += (-1.35 - this.group.rotation.x) * Math.min(1, dt * 12); // bascule au sol
      collide(this.position, 0.6, colliders);
      if (this.knocked <= 0) { this.group.rotation.x = 0; this.panic = 2.6; } // se relève et détale
      return;
    }
    this.panic = Math.max(0, this.panic - dt);
    const [ax, az] = this.path[0], [bx, bz] = this.path[1];
    let goal = this.path[this.target];
    if (this.panic) { // fuit vers l'extrémité la plus éloignée de la voiture
      const far = Math.hypot(ax - this.from.x, az - this.from.z) > Math.hypot(bx - this.from.x, bz - this.from.z) ? 0 : 1;
      goal = this.path[far]; this.target = far;
    }
    const dx = goal[0] - this.position.x, dz = goal[1] - this.position.z, d = Math.hypot(dx, dz);
    if (d < 0.6) { if (!this.panic) this.target = 1 - this.target; this.walk(0, 0, 3, dt, colliders); return; }
    this.walk(dx / d, dz / d, this.panic ? 9 : 3, dt, colliders);
  }
}

export class PlayerController extends Character {
  constructor(scene, color = 0xff3d9a) { super(scene, color, 'mannequin', color); this.swing = 0; }
  punch() { this.swing = 0.3; }
  // Renvoie true si le joueur court (source de bruit)
  update(dt, axis, run, colliders) {
    this.walk(axis.x, -axis.y, run ? 11 : 6, dt, colliders);
    // Buste penché vers l'avant le temps du coup de poing
    this.swing = Math.max(0, this.swing - dt);
    this.group.rotation.x += ((this.swing > 0 ? -0.55 : 0) - this.group.rotation.x) * Math.min(1, dt * 16);
    return run && Math.hypot(axis.x, axis.y) > 0.2;
  }
}

export const ORDERS = { follow: 'suit', wait: 'attend à la voiture', loot: 'prend le butin' };

export class PartnerAI extends Character {
  constructor(scene) { super(scene, 0x29e7e0, 'mannequin', 0x29e7e0); this.order = 'follow'; this.atVault = false; }
  nextOrder() {
    const list = Object.keys(ORDERS);
    this.order = list[(list.indexOf(this.order) + 1) % list.length];
  }
  // ctx : { vault, car, room } du commerce visé (room peut être null en dehors d'un braquage)
  update(dt, player, ctx, colliders) {
    const { room } = ctx;
    let [x, z] = this.order === 'loot' && ctx.vault ? ctx.vault : this.order === 'wait' ? ctx.car : [player.position.x, player.position.z];
    // Passe par la porte quand la cible est de l'autre côté des murs
    const inside = (px, pz) => !!room && px > room.minX && px < room.maxX && pz > room.minZ && pz < room.maxZ;
    const here = inside(this.position.x, this.position.z);
    let stop = 3;
    if (room && here !== inside(x, z)) {
      const aligned = Math.abs(this.position.z - room.doorZ) < 1.2 && Math.abs(this.position.x - room.maxX) < 3;
      x = room.maxX + (aligned === here ? 2 : -2); z = room.doorZ; stop = 0.3;
    }
    const dx = x - this.position.x, dz = z - this.position.z, d = Math.hypot(dx, dz);
    const moving = d > stop;
    this.walk(moving ? dx / d : 0, moving ? dz / d : 0, 8, dt, colliders);
    this.atVault = this.order === 'loot' && !!ctx.vault && d < 4;
  }
}

// Le segment a → b est-il dégagé ?
export function sees(a, b, colliders) {
  const steps = Math.max(8, Math.min(40, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 3)));
  for (let i = 1; i < steps; i++) {
    const x = a.x + (b.x - a.x) * i / steps, z = a.z + (b.z - a.z) * i / steps;
    const list = colliders.near ? colliders.near(x, z) : colliders;
    if (list.some(c => x > c.minX && x < c.maxX && z > c.minZ && z < c.maxZ)) return false;
  }
  return true;
}

const RANGE = 10, HALF = 0.6; // portée et demi-angle du cône de vision

export class Guard extends Character {
  constructor(scene, from, to) {
    super(scene, 0x2f3b55, 'soldier'); // uniforme de sécurité
    part(this.group, 0.34, 0.14, 0.34, 0x11182b, 0, 2.0, 0); // casquette
    part(this.group, 0.66, 0.2, 0.34, 0x14182a, 0, 1.29, 0); // gilet pare-balles
    this.path = [from, to]; this.target = 1; this.pause = 0; this.seeing = false;
    this.position.set(from[0], 0, from[1]);
    this.cone = new THREE.Mesh(new THREE.CircleGeometry(RANGE, 20, -Math.PI / 2 - HALF, HALF * 2),
      new THREE.MeshBasicMaterial({ color: 0xffe066, transparent: true, opacity: 0.22, depthWrite: false }));
    this.cone.rotation.x = -Math.PI / 2; this.cone.position.y = 0.16;
    this.group.add(this.cone);
  }
  update(dt, player, alerted, colliders) {
    const dx = player.position.x - this.position.x, dz = player.position.z - this.position.z;
    const d = Math.hypot(dx, dz), angle = Math.atan2(dx, dz) - this.group.rotation.y;
    this.seeing = d < RANGE && Math.abs(Math.atan2(Math.sin(angle), Math.cos(angle))) < HALF
      && sees(this.position, player.position, colliders);
    this.cone.material.color.set(this.seeing || alerted ? 0xff3344 : 0xffe066);
    if (this.seeing || alerted) {
      this.walk(dx / d, dz / d, alerted ? 5 : 2, dt, colliders);
    } else {
      const [tx, tz] = this.path[this.target];
      const px = tx - this.position.x, pz = tz - this.position.z, left = Math.hypot(px, pz);
      this.pause = Math.max(0, this.pause - dt);
      if (left < 0.5) { this.target = 1 - this.target; this.pause = 1.5; }
      this.walk(this.pause ? 0 : px / left, this.pause ? 0 : pz / left, 3, dt, colliders);
    }
    return d < 1.5;
  }
}

// Silhouette latérale (x = avant/arrière, y = hauteur) extrudée sur la largeur, avec chanfrein arrondi
function extrude(shape, depth, bevel, segments = 4) {
  const geometry = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: segments, curveSegments: 10 });
  geometry.translate(0, 0, -depth / 2);
  geometry.rotateY(-Math.PI / 2); // l'avant (x+) devient l'axe z+
  return geometry;
}

const GLASS = new THREE.MeshPhysicalMaterial({ color: 0x0b1322, metalness: 0.9, roughness: 0.06 });
const TIRE = new THREE.MeshStandardMaterial({ color: 0x101014, roughness: 0.9 });
const RIM = new THREE.MeshStandardMaterial({ color: 0xcfd3dc, metalness: 1, roughness: 0.25 });
const BLACK = new THREE.MeshStandardMaterial({ color: 0x0a0a0e, roughness: 0.8 });
for (const m of [GLASS, TIRE, RIM, BLACK]) m.userData.shared = true; // ne pas libérer avec le décor

// Regroupe les pièces d'une voiture par matériau : une carrosserie = 7 appels de rendu au lieu de 16
function mergeParts(group) {
  const byMaterial = new Map();
  for (const child of [...group.children]) {
    if (!child.isMesh) continue;
    child.updateMatrix();
    const geometry = child.geometry.index ? child.geometry.toNonIndexed() : child.geometry.clone();
    geometry.applyMatrix4(child.matrix); child.geometry.dispose(); group.remove(child);
    if (!byMaterial.has(child.material)) byMaterial.set(child.material, []);
    byMaterial.get(child.material).push(geometry);
  }
  for (const [material, geometries] of byMaterial) {
    const mesh = new THREE.Mesh(mergeGeometries(geometries), material);
    mesh.castShadow = true; group.add(mesh);
  }
}

function solid(group, geometry, material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(x, y, z); m.castShadow = true; group.add(m);
  return m;
}

// half : demi-longueur ; top : hauteur du capot ; cab : [arrière bas, haut, avant haut, avant bas] (x, y) de l'habitacle
const STYLES = {
  sedan:  { half: 2.15, top: 1.14, cab: [-1.35, 1.1, -0.85, 1.72, 0.45, 1.72, 1.05, 1.1], width: 1.55, wheel: 0.44 },
  sports: { half: 2.15, top: 0.98, cab: [-1.05, 0.95, -0.45, 1.46, 0.35, 1.46, 1.0, 0.95], width: 1.6, wheel: 0.42, spoiler: true },
  suv:    { half: 2.25, top: 1.36, cab: [-1.95, 1.3, -1.8, 2.05, 0.65, 2.05, 1.2, 1.3], width: 1.65, wheel: 0.52 },
  van:    { half: 2.35, top: 1.4, cab: [-2.25, 1.35, -2.25, 2.4, 0.95, 2.4, 1.5, 1.35], width: 1.7, wheel: 0.5, panel: true },
};
export const CAR_STYLES = Object.keys(STYLES);

export class Car extends Entity {
  constructor(scene, color, style = 'sedan') {
    super(scene);
    const st = STYLES[style], h = st.half, k = h / 2.15;
    const paint = new THREE.MeshPhysicalMaterial({ color, metalness: 0.5, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.1 });

    const body = new THREE.Shape();
    body.moveTo(-h, 0.4); body.lineTo(-h, st.top - 0.19);
    body.quadraticCurveTo(-h, st.top - 0.02, -h + 0.3, st.top); body.lineTo(h - 0.9, st.top);
    body.quadraticCurveTo(h - 0.15, st.top - 0.04, h, st.top - 0.32); body.lineTo(h, 0.4); body.closePath();
    solid(this.group, extrude(body, st.width, 0.2), paint);

    const [bx, by, btx, bty, ftx, fty, fx, fy] = st.cab;
    const cabin = new THREE.Shape();
    cabin.moveTo(bx, by); cabin.lineTo(btx, bty); cabin.lineTo(ftx, fty); cabin.lineTo(fx, fy); cabin.closePath();
    const cabinWidth = st.width - 0.15;
    solid(this.group, extrude(cabin, cabinWidth, 0.08, 2), st.panel ? paint : GLASS);
    if (st.panel) { // fourgon : tôle pleine, vitres seulement à l'avant
      const slope = Math.atan2(fty - fy, fx - ftx);
      const glass = solid(this.group, new THREE.BoxGeometry(cabinWidth - 0.1, 0.75, 0.06), GLASS, 0, (fty + fy) / 2 + 0.05, (ftx + fx) / 2 + 0.02);
      glass.rotation.x = -(Math.PI / 2 - slope) + 0.05;
      for (const x of [-1, 1]) solid(this.group, new THREE.BoxGeometry(0.05, 0.6, 1.0), GLASS, x * (cabinWidth / 2 + 0.07), fty - 0.45, ftx - 0.3);
    }
    solid(this.group, new THREE.BoxGeometry(cabinWidth - 0.05, 0.1, ftx - btx + 0.2), paint, 0, Math.max(bty, fty) + 0.08, (btx + ftx) / 2); // toit
    if (st.spoiler) {
      solid(this.group, new THREE.BoxGeometry(1.5, 0.07, 0.4), paint, 0, st.top + 0.38, -h + 0.25);
      for (const x of [-0.55, 0.55]) solid(this.group, new THREE.BoxGeometry(0.06, 0.3, 0.2), paint, x, st.top + 0.2, -h + 0.25);
    }

    solid(this.group, new THREE.BoxGeometry(st.width + 0.3, 0.3, h * 1.95), BLACK, 0, 0.4, 0); // dessous
    solid(this.group, new THREE.BoxGeometry(st.width + 0.14, 0.22, h * 1.5), BLACK, 0, 0.46, 0); // bas de caisse
    const wheelX = st.width / 2 + 0.16, wz = [-1.35 * k, 1.4 * k];
    const tire = new THREE.CylinderGeometry(st.wheel, st.wheel, 0.32, 22).rotateZ(Math.PI / 2);
    const rim = new THREE.CylinderGeometry(st.wheel * 0.62, st.wheel * 0.62, 0.34, 7).rotateZ(Math.PI / 2); // jante à branches
    const hub = new THREE.CylinderGeometry(st.wheel * 0.22, st.wheel * 0.22, 0.36, 10).rotateZ(Math.PI / 2);
    const arch = new THREE.TorusGeometry(st.wheel + 0.14, 0.11, 5, 12, Math.PI).rotateY(Math.PI / 2); // aile sombre
    for (const x of [-wheelX, wheelX]) for (const z of wz) {
      solid(this.group, tire, TIRE, x, st.wheel, z);
      solid(this.group, rim, RIM, x, st.wheel, z);
      solid(this.group, hub, RIM, x, st.wheel, z);
      solid(this.group, arch, BLACK, x - Math.sign(x) * 0.04, st.wheel, z); // passage de roue
    }
    // Calandre + prise d'air avant
    solid(this.group, new THREE.BoxGeometry(st.width * 0.72, 0.26, 0.08), BLACK, 0, 0.72, h + 0.04);
    solid(this.group, new THREE.BoxGeometry(st.width * 0.5, 0.12, 0.06), RIM, 0, 0.95, h + 0.05);
    const lamp = (z, c, intensity, w2 = 0.46, h2 = 0.17) => {
      const material = new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: intensity });
      for (const x of [-0.6, 0.6]) solid(this.group, new THREE.BoxGeometry(w2, h2, 0.1), material, x, st.top - 0.24, z);
    };
    lamp(h + 0.21, 0xfff3c4, 2); lamp(-h - 0.21, 0xff2438, 1.4, 0.5, 0.14);
    // Pare-chocs, jonc chromé bas de vitres, rétroviseurs, poignées de porte
    for (const z of [h + 0.02, -h - 0.02]) solid(this.group, new THREE.BoxGeometry(st.width + 0.08, 0.26, 0.26), BLACK, 0, 0.52, z);
    for (const sx of [-1, 1]) {
      solid(this.group, new THREE.BoxGeometry(0.04, 0.07, h * 1.3), RIM, sx * (st.width / 2 + 0.07), st.top - 0.02, 0.1); // jonc chromé sous les vitres
      solid(this.group, new THREE.BoxGeometry(0.26, 0.14, 0.1), BLACK, sx * (st.width / 2 + 0.22), Math.max(1, st.top - 0.18), (st.cab[6]) * 0.5); // rétroviseur
      solid(this.group, new THREE.BoxGeometry(0.03, 0.05, 0.22), RIM, sx * (st.width / 2 + 0.05), st.top - 0.42, 0.2); // poignée
    }
    mergeParts(this.group);
    this.group.rotation.order = 'YXZ'; // lacet (y), tangage (x), roulis (z) : la voiture épouse la route
    this.speed = 0; this.pitch = 0; this.roll = 0;
    this.axle = st.half * 0.64; this.track = st.width / 2 + 0.2; // empattement et voie (positions des roues)
  }
  move(dt) {
    this.position.x += Math.sin(this.group.rotation.y) * this.speed * dt;
    this.position.z += Math.cos(this.group.rotation.y) * this.speed * dt;
    this.settle();
  }
  // Pose la voiture sur la route : les quatre roues touchent le sol (hauteur + tangage + roulis)
  settle() {
    const x = this.position.x, z = this.position.z, yaw = this.group.rotation.y;
    const fx = Math.sin(yaw), fz = Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
    const L = this.axle, W = this.track;
    const yF = groundY(x + fx * L, z + fz * L), yR = groundY(x - fx * L, z - fz * L); // avant / arrière
    const yL = groundY(x - rx * W, z - rz * W), yRi = groundY(x + rx * W, z + rz * W); // gauche / droite
    this.position.y = (yF + yR) * 0.5 + 0.02;
    const tPitch = clamp(Math.atan2(yR - yF, L * 2), -0.55, 0.55); // avant plus haut → nez vers le haut
    const tRoll = clamp(Math.atan2(yRi - yL, W * 2), -0.4, 0.4);
    this.pitch += (tPitch - this.pitch) * 0.3; this.roll += (tRoll - this.roll) * 0.3;
    this.group.rotation.x = this.pitch; this.group.rotation.z = this.roll;
  }
  // Conduite par le joueur (n'importe quelle voiture volée). Renvoie la force du choc contre le décor (0 = aucun)
  // Vitesse de pointe ~45 u = 180 km/h au compteur (×4)
  drive(dt, axis, drifting, engineLevel, colliders) {
    const max = 44 + engineLevel * 0.2;
    this.speed += axis.y * (24 + engineLevel * 2) * dt;
    this.speed = clamp(this.speed * (1 - (axis.y ? 0.08 : 1.2) * dt), -14, max);
    const grip = clamp(this.speed / 10, -1, 1);
    this.group.rotation.y -= axis.x * grip * (drifting ? 2.8 : 1.6) * dt;
    this.move(dt);
    if (!collide(this.position, 1.7, colliders)) return 0;
    const force = Math.abs(this.speed);
    this.speed *= -0.25;
    return force;
  }
}

export class PlayerCar extends Car {
  constructor(scene, style = 'sports', color = 0xff3d9a) {
    super(scene, color, style); this.group.rotation.y = Math.PI;
    // Lueur néon sous la caisse
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d'), grad = g.createRadialGradient(64, 64, 4, 64, 64, 64);
    grad.addColorStop(0, '#ffffff'); grad.addColorStop(1, '#000000'); g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 6.4), new THREE.MeshBasicMaterial({
      map: new THREE.CanvasTexture(c), color: 0xff2f9a, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false }));
    glow.rotation.x = -Math.PI / 2; glow.position.y = 0.06; this.group.add(glow);
  }
}

const COLORS = [0xffd29a, 0x8fe3d9, 0xc3a6ff, 0xfff1dc, 0x4fa3ff, 0xffe14d, 0xf4f4f6, 0x3ee68a];
const yawOf = d => Math.atan2(DIRS[d][0], DIRS[d][1]);
const turnTo = (car, wanted, rate, dt) => {
  const turn = Math.atan2(Math.sin(wanted - car.group.rotation.y), Math.cos(wanted - car.group.rotation.y));
  car.group.rotation.y += clamp(turn, -rate * dt, rate * dt);
};

// Voiture de la circulation : roule dans la voie de droite et tourne au hasard aux carrefours
export class TrafficCar extends Car {
  constructor(scene, pilot = randomPilot(), index = 0) {
    super(scene, COLORS[index % 8], CAR_STYLES[(index * 3 + Math.floor(index / 4)) % 4]);
    this.index = index; this.panic = 0; this.respawn(pilot);
  }
  // Replace la voiture sur la route : pilot = prochain carrefour visé
  respawn(pilot, back = 20 + Math.random() * 60) {
    this.pilot = pilot; this.panic = 0; this.speed = 8;
    const [tx, tz] = pilot.target(), [dx, dz] = DIRS[pilot.d];
    this.position.set(tx - dx * back, 0, tz - dz * back);
    this.group.rotation.y = yawOf(pilot.d);
  }
  honked(from) { if (this.position.distanceTo(from) < 22) this.panic = 2; }
  // others : voitures à éviter (le joueur, les autres véhicules)
  update(dt, others = []) {
    this.panic = Math.max(0, this.panic - dt);
    let [tx, tz] = this.pilot.target(this.panic ? LANE + 4 : LANE);
    if (Math.hypot(tx - this.position.x, tz - this.position.z) < 9) {
      // Tout droit une fois sur deux, sinon virage au hasard
      this.pilot.advance((options, p) => (options.includes(p.d) && Math.random() < 0.55 ? p.d : options[Math.floor(Math.random() * options.length)]));
      [tx, tz] = this.pilot.target();
    }
    turnTo(this, Math.atan2(tx - this.position.x, tz - this.position.z), 2.4, dt);
    // Freine si un véhicule est juste devant
    const fx = Math.sin(this.group.rotation.y), fz = Math.cos(this.group.rotation.y);
    let blocked = false;
    for (const o of others) {
      if (o === this) continue;
      const dx = o.position.x - this.position.x, dz = o.position.z - this.position.z, d = Math.hypot(dx, dz);
      if (d < 9 && (dx * fx + dz * fz) / (d || 1) > 0.8) { blocked = true; break; }
    }
    const goal = blocked ? 0 : this.panic ? 15 : 9;
    this.speed += clamp(goal - this.speed, -20 * dt, 8 * dt);
    this.move(dt);
  }
}

export class PoliceCar extends Car {
  constructor(scene) {
    super(scene, 0x1a1d33);
    // Gyrophares : seules les ampoules s'allument, les vrais éclairages sont un petit lot de lumières partagées (voir main.js)
    this.bulbs = [0xff2040, 0x2060ff].map((color, i) => part(this.group, 0.7, 0.22, 0.4, color, i ? 0.38 : -0.38, 2.0, -0.2, { emissive: color }));
    for (const x of [-1.05, 1.05]) part(this.group, 0.06, 0.42, 1.7, 0xf4f4f6, x, 0.82, 0);
    part(this.group, 1.5, 0.08, 0.2, 0x111118, 0, 1.92, -0.2);
    this.stun = 0; this.push = new THREE.Vector3(); this.phase = 0; this.pilot = null;
    this.hp = 70; this.dead = false; this.fireCd = 1 + Math.random(); // temps avant le premier tir
  }
  // Encaisse des dégâts (balles, chocs) ; renvoie true quand la voiture vient d'être neutralisée
  damage(v) {
    if (this.dead) return false;
    this.hp -= v;
    if (this.hp <= 0) { this.dead = true; this.speed = 0; return true; }
    return false;
  }
  // Fait apparaître la voiture sur une route, loin du joueur
  spawn(pilot) {
    this.pilot = pilot;
    const [tx, tz] = pilot.target(0), [dx, dz] = DIRS[pilot.d];
    this.position.set(tx - dx * 30, 0, tz - dz * 30);
    this.group.rotation.y = yawOf(pilot.d); this.speed = 10;
  }
  // Coup de portière : propulse la voiture loin de l'attaquant
  ram(from) {
    this.push.copy(this.position).sub(from).setY(0).setLength(22);
    this.stun = 1.5; this.speed = 0;
  }
  update(dt, time, target, colliders) {
    this.fireCd = Math.max(0, this.fireCd - dt);
    if (this.dead) { // épave : ralentit et s'arrête, gyrophares éteints
      this.speed *= Math.max(0, 1 - 2 * dt); this.move(dt);
      this.bulbs.forEach(b => { b.material.emissiveIntensity = 0.05; });
      this.group.rotation.z += (0.12 - this.group.rotation.z) * dt; // légèrement de travers
      return;
    }
    this.phase = Math.floor(time * 6) % 2;
    this.bulbs.forEach((bulb, i) => { bulb.material.emissiveIntensity = this.phase === i ? 2 : 0.15; });
    this.stun = Math.max(0, this.stun - dt);
    this.position.addScaledVector(this.push, dt);
    this.push.multiplyScalar(Math.max(0, 1 - 3 * dt));
    if (!this.stun) {
      const dist = Math.hypot(target.x - this.position.x, target.z - this.position.z);
      let goal = target;
      // Loin ou derrière un immeuble : on suit les routes en choisissant à chaque carrefour la branche qui se rapproche du joueur
      if (dist > 55 || !sees(this.position, target, colliders)) {
        this.pilot ??= new Pilot(...nearestNode(this.position.x, this.position.z), 0);
        let [tx, tz] = this.pilot.target(0);
        if (Math.hypot(tx - this.position.x, tz - this.position.z) < 12) {
          this.pilot.advance(options => options.reduce((best, d) => {
            const ix = this.pilot.ix + DIRS[d][0], iz = this.pilot.iz + DIRS[d][1], [nx, nz] = nodePos(ix, iz);
            const score = Math.hypot(nx - target.x, nz - target.z);
            return !best || score < best.score ? { d, score } : best;
          }, null).d);
          [tx, tz] = this.pilot.target(0);
        }
        goal = { x: tx, z: tz };
      } else this.pilot = null;
      turnTo(this, Math.atan2(goal.x - this.position.x, goal.z - this.position.z), 2, dt);
      this.speed = Math.min(this.max ?? 29, this.speed + 12 * dt);
      // À pied : la patrouille s'arrête à ta hauteur au lieu de te traverser
      if (this.max < 20 && dist < 2.8) this.speed = 0;
      this.move(dt);
    }
    if (collide(this.position, 1.7, colliders)) this.speed *= 0.9;
  }
}

export class Effects {
  constructor(scene) {
    this.scene = scene; this.items = [];
    this.sparkGeo = new THREE.BoxGeometry(0.15, 0.15, 0.15);
    this.skidGeo = new THREE.BoxGeometry(0.35, 0.02, 1.1);
    this.sparkMat = new THREE.MeshBasicMaterial({ color: 0xffc93c });
    this.skidMat = new THREE.MeshBasicMaterial({ color: 0x0b0914 });
    this.tracerMat = new THREE.MeshBasicMaterial({ color: 0xfff1a0, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
    this.flashMat = new THREE.MeshBasicMaterial({ color: 0xffd36b, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
    this.smokeMat = new THREE.MeshBasicMaterial({ color: 0x3a3a44, transparent: true, opacity: 0.6, depthWrite: false });
    this.flashGeo = new THREE.SphereGeometry(0.35, 6, 6);
    this.smokeGeo = new THREE.SphereGeometry(0.8, 6, 6);
  }
  // Traceur lumineux entre deux points (tir)
  tracer(from, to) {
    const d = new THREE.Vector3().subVectors(to, from), len = d.length() || 0.1;
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, len), this.tracerMat);
    mesh.position.copy(from).addScaledVector(d, 0.5); mesh.lookAt(to); mesh.userData.disposeGeo = true;
    this.scene.add(mesh); this.items.push({ mesh, life: 0.07 });
    this.add(this.flashGeo, this.flashMat.clone(), from, 0.06).userData.disposeMat = true; // éclair de bouche
  }
  smoke(position) {
    for (let i = 0; i < 3; i++) {
      const v = new THREE.Vector3((Math.random() - 0.5) * 2, 2 + Math.random() * 2, (Math.random() - 0.5) * 2);
      const m = this.add(this.smokeGeo, this.smokeMat.clone(), position, 1.2, v); m.position.y += 1; m.userData.disposeMat = true;
    }
  }
  add(geometry, material, position, life, velocity) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.copy(position); this.scene.add(mesh);
    this.items.push({ mesh, life, velocity });
    return mesh;
  }
  sparks(position) {
    for (let i = 0; i < 14; i++) {
      const v = new THREE.Vector3((Math.random() - 0.5) * 14, Math.random() * 8, (Math.random() - 0.5) * 14);
      this.add(this.sparkGeo, this.sparkMat, position, 0.5, v).position.y = 1;
    }
  }
  skid(car) {
    for (const side of [-1.1, 1.1]) {
      const p = car.group.localToWorld(new THREE.Vector3(side, 0.1, -1.4));
      this.add(this.skidGeo, this.skidMat, p, 5).rotation.y = car.group.rotation.y;
    }
  }
  update(dt) {
    this.items = this.items.filter(item => {
      item.life -= dt;
      if (item.velocity) { item.velocity.y -= 20 * dt; item.mesh.position.addScaledVector(item.velocity, dt); }
      if (item.life > 0) return true;
      this.scene.remove(item.mesh);
      if (item.mesh.userData.disposeGeo) item.mesh.geometry.dispose();
      if (item.mesh.userData.disposeMat) item.mesh.material.dispose();
      return false;
    });
  }
  clear() { this.items.forEach(i => this.scene.remove(i.mesh)); this.items = []; }
}
