import * as THREE from 'three';
import { createRig, play } from './models.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function part(group, w, h, d, color, x, y, z, extra = {}) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color, flatShading: true, ...extra }));
  m.position.set(x, y, z); m.castShadow = true; group.add(m);
  return m;
}

// Repousse un cercle hors des rectangles du décor ; renvoie true en cas de contact
export function collide(position, radius, colliders) {
  let hit = false;
  for (const c of colliders) {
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
    this.group.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); });
    this.scene.remove(this.group);
  }
}

class Character extends Entity {
  // kind : 'mannequin' ou 'soldier' ; tint : couleur de la tenue (null = couleurs d'origine)
  constructor(scene, shirt, kind = 'mannequin', tint = shirt) {
    super(scene);
    this.cycle = 0; this.legs = [];
    this.rig = createRig(kind, tint);
    if (this.rig) { this.group.add(this.rig.object); return; }
    part(this.group, 0.9, 1, 0.5, shirt, 0, 1.3, 0);
    part(this.group, 0.6, 0.6, 0.6, 0xc98f6b, 0, 2.15, 0);
    this.legs = [-0.23, 0.23].map(x => part(this.group, 0.32, 0.8, 0.4, 0x2a2350, x, 0.4, 0));
  }
  walk(dx, dz, speed, dt, colliders) {
    const length = Math.hypot(dx, dz);
    if (length > 0.05) {
      const scale = speed * dt / Math.max(1, length);
      this.position.x += dx * scale; this.position.z += dz * scale;
      this.group.rotation.y = Math.atan2(dx, dz);
      this.cycle += dt * speed * 1.6;
    }
    this.legs.forEach((leg, i) => { leg.rotation.x = length > 0.05 ? Math.sin(this.cycle + i * Math.PI) * 0.6 : 0; });
    if (this.rig) {
      play(this.rig, length < 0.05 ? 'idle' : speed > 8 ? 'run' : 'walk');
      this.rig.mixer.update(dt);
    }
    collide(this.position, 0.6, colliders);
  }
}

export class PlayerController extends Character {
  constructor(scene) { super(scene, 0xff3d9a, 'mannequin', 0xff3d9a); }
  // Renvoie true si le joueur court (source de bruit)
  update(dt, axis, run, colliders) {
    this.walk(axis.x, -axis.y, run ? 11 : 6, dt, colliders);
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
  update(dt, player, map, colliders, room) {
    let [x, z] = this.order === 'loot' ? map.vault : this.order === 'wait' ? map.car : [player.position.x, player.position.z];
    // Passe par la porte quand la cible est de l'autre côté des murs
    const inside = (px, pz) => px > room.minX && px < room.maxX && pz > room.minZ && pz < room.maxZ;
    const here = inside(this.position.x, this.position.z);
    let stop = 3;
    if (here !== inside(x, z)) {
      const aligned = Math.abs(this.position.z - room.doorZ) < 1.2 && Math.abs(this.position.x - room.maxX) < 3;
      x = room.maxX + (aligned === here ? 2 : -2); z = room.doorZ; stop = 0.3;
    }
    const dx = x - this.position.x, dz = z - this.position.z, d = Math.hypot(dx, dz);
    const moving = d > stop;
    this.walk(moving ? dx / d : 0, moving ? dz / d : 0, 8, dt, colliders);
    this.atVault = this.order === 'loot' && d < 4;
  }
}

// Le segment a → b est-il dégagé ?
function sees(a, b, colliders) {
  for (let i = 1; i < 20; i++) {
    const x = a.x + (b.x - a.x) * i / 20, z = a.z + (b.z - a.z) * i / 20;
    if (colliders.some(c => x > c.minX && x < c.maxX && z > c.minZ && z < c.maxZ)) return false;
  }
  return true;
}

const RANGE = 10, HALF = 0.6; // portée et demi-angle du cône de vision

export class Guard extends Character {
  constructor(scene, from, to) {
    super(scene, 0x2f3b55, 'soldier', null); // tenue d'origine
    if (!this.rig) part(this.group, 0.7, 0.2, 0.7, 0x11182b, 0, 2.55, 0);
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

function solid(group, geometry, material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(x, y, z); m.castShadow = true; group.add(m);
  return m;
}

export class Car extends Entity {
  constructor(scene, color) {
    super(scene);
    const paint = new THREE.MeshPhysicalMaterial({ color, metalness: 0.5, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.1 });

    const body = new THREE.Shape();
    body.moveTo(-2.15, 0.4); body.lineTo(-2.15, 0.95);
    body.quadraticCurveTo(-2.15, 1.12, -1.85, 1.14); body.lineTo(1.25, 1.14);
    body.quadraticCurveTo(2.0, 1.1, 2.15, 0.82); body.lineTo(2.15, 0.4); body.closePath();
    solid(this.group, extrude(body, 1.55, 0.2), paint);

    const cabin = new THREE.Shape();
    cabin.moveTo(-1.35, 1.1); cabin.lineTo(-0.85, 1.72); cabin.lineTo(0.45, 1.72); cabin.lineTo(1.05, 1.1); cabin.closePath();
    solid(this.group, extrude(cabin, 1.4, 0.08, 2), GLASS);
    solid(this.group, new THREE.BoxGeometry(1.5, 0.1, 1.25), paint, 0, 1.82, -0.2); // toit

    solid(this.group, new THREE.BoxGeometry(1.9, 0.3, 4.2), BLACK, 0, 0.45, 0); // dessous
    const tire = new THREE.CylinderGeometry(0.44, 0.44, 0.34, 20).rotateZ(Math.PI / 2);
    const rim = new THREE.CylinderGeometry(0.27, 0.27, 0.36, 12).rotateZ(Math.PI / 2);
    for (const x of [-0.98, 0.98]) for (const z of [-1.35, 1.4]) {
      solid(this.group, tire, TIRE, x, 0.44, z); solid(this.group, rim, RIM, x, 0.44, z);
    }
    const lamp = (z, c, intensity) => {
      for (const x of [-0.62, 0.62]) solid(this.group, new THREE.BoxGeometry(0.42, 0.16, 0.12), new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: intensity }), x, 0.88, z);
    };
    lamp(2.38, 0xfff3c4, 2); lamp(-2.38, 0xff2438, 1.4);
    this.speed = 0;
  }
  move(dt) {
    this.position.x += Math.sin(this.group.rotation.y) * this.speed * dt;
    this.position.z += Math.cos(this.group.rotation.y) * this.speed * dt;
  }
}

export class PlayerCar extends Car {
  constructor(scene) { super(scene, 0xff3d9a); this.group.rotation.y = Math.PI; }
  // Renvoie la force du choc contre le décor (0 = aucun)
  update(dt, axis, drifting, engineLevel, colliders) {
    const max = 30 + engineLevel * 3;
    this.speed += axis.y * (18 + engineLevel * 2) * dt;
    this.speed = clamp(this.speed * (1 - (axis.y ? 0.1 : 1.2) * dt), -10, max);
    const grip = clamp(this.speed / 10, -1, 1);
    this.group.rotation.y -= axis.x * grip * (drifting ? 2.8 : 1.7) * dt;
    this.move(dt);
    if (!collide(this.position, 1.7, colliders)) return 0;
    const force = Math.abs(this.speed);
    this.speed *= -0.25;
    return force;
  }
}

export class TrafficCar extends Car {
  constructor(scene, path, index) {
    super(scene, [0xffd29a, 0x8fe3d9, 0xc3a6ff, 0xfff1dc][index % 4]);
    this.path = path; this.lane = index % 2 ? 4 : -4; this.panic = 0;
    this.target = 1 + index % (path.length - 1);
    const [a, b] = [path[this.target - 1], path[this.target]];
    this.position.set((a[0] + b[0]) / 2 + this.lane, 0, (a[1] + b[1]) / 2);
    this.speed = 9;
  }
  honked(from) { if (this.position.distanceTo(from) < 22) this.panic = 2; }
  update(dt) {
    this.panic = Math.max(0, this.panic - dt);
    const [tx, tz] = this.path[this.target];
    const offset = this.panic ? Math.sign(this.lane) * 9 : this.lane;
    const dx = tx + offset - this.position.x, dz = tz - this.position.z;
    if (Math.hypot(dx, dz) < 8) {
      this.target = (this.target + 1) % this.path.length;
      if (this.target === 0) { this.position.set(this.path[0][0] + this.lane, 0, this.path[0][1]); this.target = 1; }
    }
    this.group.rotation.y = Math.atan2(dx, dz);
    this.speed = this.panic ? 15 : 9;
    this.move(dt);
  }
}

export class PoliceCar extends Car {
  constructor(scene) {
    super(scene, 0x1a1d33);
    this.bulbs = [0xff2040, 0x2060ff].map((color, i) => {
      const x = i ? 0.38 : -0.38;
      const bulb = part(this.group, 0.7, 0.22, 0.4, color, x, 2.0, -0.2, { emissive: color });
      const light = new THREE.PointLight(color, 0, 28, 1.5);
      light.position.set(x, 2.8, -0.2); this.group.add(light);
      return { bulb, light };
    });
    // Portières blanches et barre de toit
    for (const x of [-1.05, 1.05]) part(this.group, 0.06, 0.42, 1.7, 0xf4f4f6, x, 0.82, 0);
    part(this.group, 1.5, 0.08, 0.2, 0x111118, 0, 1.92, -0.2);
    this.stun = 0; this.push = new THREE.Vector3();
  }
  // Coup de portière : propulse la voiture loin de l'attaquant
  ram(from) {
    this.push.copy(this.position).sub(from).setY(0).setLength(22);
    this.stun = 1.5; this.speed = 0;
  }
  update(dt, time, target, colliders) {
    this.bulbs.forEach(({ bulb, light }, i) => {
      const on = Math.floor(time * 6) % 2 === i;
      light.intensity = on ? 60 : 0; bulb.material.emissiveIntensity = on ? 2 : 0.15;
    });
    this.stun = Math.max(0, this.stun - dt);
    this.position.addScaledVector(this.push, dt);
    this.push.multiplyScalar(Math.max(0, 1 - 3 * dt));
    if (!this.stun) {
      const wanted = Math.atan2(target.x - this.position.x, target.z - this.position.z);
      const turn = Math.atan2(Math.sin(wanted - this.group.rotation.y), Math.cos(wanted - this.group.rotation.y));
      this.group.rotation.y += clamp(turn, -2 * dt, 2 * dt);
      this.speed = Math.min(this.max ?? 29, this.speed + 12 * dt);
      // À pied : la patrouille s'arrête à ta hauteur au lieu de te traverser
      if (this.max < 20 && this.position.distanceTo(target) < 2.8) this.speed = 0;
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
      return false;
    });
  }
  clear() { this.items.forEach(i => this.scene.remove(i.mesh)); this.items = []; }
}
