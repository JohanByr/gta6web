import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const ROAD_HALF = 10;

const WEATHERS = {
  sunset: { sky: 0xf5a6a0, top: 0x4b3a8f, ground: 0xaaaaa6, paving: 0xe9e3d8, road: 0x8a8c96, sea: 0x1f8fa6, sun: 0xffd2a8, power: 2.4, ambient: 0.8, glow: 0.3, windows: 0.15, rough: 0.9, bloom: 0.28, sunDir: [0.5, 0.13, -0.85] },
  night:  { sky: 0x1a1740, top: 0x03041a, ground: 0x3a3d4c, paving: 0x6d7088, road: 0x62667a, sea: 0x0d2244, sun: 0x8fa0ff, power: 0.5, ambient: 0.5, glow: 1.8, windows: 1.1, rough: 0.6, bloom: 0.85, sunDir: [-0.4, 0.2, -0.9] },
  rain:   { sky: 0x7d8a9e, top: 0x3d4759, ground: 0x55585f, paving: 0x8d9099, road: 0x50545f, sea: 0x2a5066, sun: 0xc4d0e4, power: 0.9, ambient: 0.9, glow: 1, windows: 0.7, rough: 0.4, bloom: 0.5, sunDir: [0, 0.3, -1] },
};
const FACADES = ['#e8ded0', '#c9856b', '#9fb8c4', '#d9c3a0', '#8d8f99', '#b7d0c2'];
const NEONS = [0xff3d9a, 0x29e7e0, 0xffd23f];

// Générateur pseudo-aléatoire : un quartier garde la même disposition d'une partie à l'autre
const seeded = seed => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

function distToSegment(x, z, [ax, az], [bx, bz]) {
  const dx = bx - ax, dz = bz - az;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(x - ax - dx * t, z - az - dz * t);
}

// Textures dessinées dans un canvas : une tuile = 8 m x 8 m
function texture(draw) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  draw(canvas.getContext('2d'));
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

// Façade (color) et carte des fenêtres allumées (light)
function facade(wall) {
  const lit = Array.from({ length: 9 }, () => Math.random() < 0.45);
  const windows = (c, paint) => lit.forEach((on, i) => paint(c, 18 + (i % 3) * 85, 16 + Math.floor(i / 3) * 85, on));
  return {
    color: texture(c => {
      c.fillStyle = wall; c.fillRect(0, 0, 256, 256);
      c.fillStyle = '#0003'; for (let y = 0; y < 256; y += 85) c.fillRect(0, y, 256, 6);
      windows(c, (_, x, y) => {
        c.fillStyle = '#f4f1ea'; c.fillRect(x - 4, y - 4, 58, 60);
        const glass = c.createLinearGradient(x, y, x + 50, y + 52);
        glass.addColorStop(0, '#7fa6c4'); glass.addColorStop(1, '#1f2d45');
        c.fillStyle = glass; c.fillRect(x, y, 50, 52);
        c.fillStyle = '#f4f1ea'; c.fillRect(x + 23, y, 4, 52);
      });
    }),
    light: texture(c => {
      c.fillStyle = '#000'; c.fillRect(0, 0, 256, 256);
      windows(c, (_, x, y, on) => { if (on) { c.fillStyle = '#ffcf7a'; c.fillRect(x, y, 50, 52); } });
    }),
  };
}

// Grain pour l'asphalte et le béton
const grain = repeat => {
  const t = texture(c => {
    c.fillStyle = '#999'; c.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 9000; i++) {
      const v = 170 + Math.random() * 35;
      c.fillStyle = `rgb(${v},${v},${v})`; c.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
    }
  });
  t.repeat.set(...repeat);
  return t;
};

// Dallage urbain : joints tous les 4 m, légères variations de teinte
const paving = () => texture(c => {
  c.fillStyle = '#c9c3b8'; c.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    const v = 188 + Math.random() * 18;
    c.fillStyle = `rgb(${v},${v - 4},${v - 10})`; c.fillRect(i * 64 + 2, j * 64 + 2, 60, 60);
  }
});

// Palme : nervure centrale et folioles, découpée par la transparence
const frondTexture = () => texture(c => {
  c.clearRect(0, 0, 256, 256);
  c.strokeStyle = '#2b7a52'; c.lineWidth = 5; c.beginPath(); c.moveTo(128, 256); c.lineTo(128, 6); c.stroke();
  for (let y = 250; y > 14; y -= 13) {
    const reach = 120 * Math.sin(Math.min(1, (256 - y) / 90 + 0.18) * Math.PI * 0.5) * (0.35 + 0.65 * (y / 256));
    for (const side of [-1, 1]) {
      c.strokeStyle = y % 26 < 13 ? '#3aae70' : '#2f9462'; c.lineWidth = 9; c.lineCap = 'round';
      c.beginPath(); c.moveTo(128, y); c.lineTo(128 + side * reach, y - reach * 0.5); c.stroke();
    }
  }
});

export class World {
  constructor(scene) {
    this.scene = scene; this.root = new THREE.Group(); scene.add(this.root);
    this.colliders = []; this.rain = null;
  }

  clear() {
    this.root.traverse(o => {
      o.geometry?.dispose();
      for (const m of [o.material].flat()) {
        if (m?.map && !this.styles?.some(style => style.color === m.map)) m.map.dispose();
        m?.dispose();
      }
    });
    this.root.clear(); this.cache = new Map(); this.palms = []; this.colliders = []; this.rain = null;
  }

  // Les matériaux simples (sans texture) sont partagés entre objets de même couleur
  material(color, extra) {
    const cacheable = Object.values(extra).every(v => typeof v !== 'object');
    const key = cacheable && color + JSON.stringify(extra);
    this.cache ??= new Map();
    if (key && this.cache.has(key)) return this.cache.get(key);
    const material = new THREE.MeshStandardMaterial({ color, flatShading: true, ...extra });
    if (key) this.cache.set(key, material);
    return material;
  }

  mesh(geometry, color, x, y, z, extra = {}) {
    const m = new THREE.Mesh(geometry, this.material(color, extra));
    m.position.set(x, y, z); m.castShadow = m.receiveShadow = true;
    this.root.add(m);
    return m;
  }
  box(w, h, d, color, x, y, z, extra) { return this.mesh(new THREE.BoxGeometry(w, h, d), color, x, y, z, extra); }

  tier(w, h, d, x, y, z, style, glow) {
    const geometry = new THREE.BoxGeometry(w, h, d), uv = geometry.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (i < 8 ? d : w) / 8, uv.getY(i) * h / 8);
    const side = new THREE.MeshStandardMaterial({ map: style.color, emissiveMap: style.light, emissive: 0xffffff, emissiveIntensity: glow, roughness: 0.75 });
    const roof = this.material(0x55545c, { roughness: 0.9 });
    const m = new THREE.Mesh(geometry, [side, side, roof, roof, side, side]);
    m.position.set(x, y + h / 2, z); m.castShadow = m.receiveShadow = true;
    this.root.add(m);
  }

  building(w, h, d, x, z, style, glow, rand) {
    this.tier(w, h, d, x, 0, z, style, glow);
    let top = h;
    if (h > 15) { // étage en retrait sur les grands immeubles
      const upper = 4 + rand() * 3;
      this.tier(w * 0.7, upper, d * 0.7, x, h, z, style, glow);
      this.box(w * 0.7 + 0.5, 0.4, d * 0.7 + 0.5, 0xe9e4da, x, h + upper + 0.1, z);
      top = h + upper;
    }
    this.box(w + 0.5, 0.5, d + 0.5, 0xe9e4da, x, h + 0.1, z); // corniche
    this.box(2.2, 1.2, 2.2, 0x8b8e96, x + w * 0.2, top + 0.9, z - d * 0.2); // climatisation
    // Rez-de-chaussée : vitrine éclairée et auvents colorés
    this.mesh(new THREE.BoxGeometry(w + 0.15, 3.4, d + 0.15), 0x1c2b3d, x, 1.7, z,
      { metalness: 0.7, roughness: 0.15, emissive: 0xffb870, emissiveIntensity: glow * 0.3 });
    const awning = [0xff4d8d, 0x29c7c0, 0xf2c14e, 0xf5f1e8][Math.floor(rand() * 4)];
    for (const side of [-1, 1]) {
      this.box(w + 0.3, 0.16, 1.2, awning, x, 3.55, z + side * (d / 2 + 0.55)).rotation.x = side * -0.12;
      this.box(1.2, 0.16, d + 0.3, awning, x + side * (w / 2 + 0.55), 3.55, z).rotation.z = side * 0.12;
    }
  }

  load(map, weather) {
    this.clear();
    const w = WEATHERS[weather], rand = seeded(map.id.length * 7919);
    this.params = w;
    this.scene.background = new THREE.Color(w.sky);
    this.scene.fog = new THREE.Fog(w.sky, 90, 280);
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(450, 24, 16), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { top: { value: new THREE.Color(w.top) }, horizon: { value: new THREE.Color(w.sky) },
        sunDir: { value: new THREE.Vector3(...w.sunDir).normalize() }, sunColor: { value: new THREE.Color(w.sun) } },
      vertexShader: 'varying vec3 p; void main() { p = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform vec3 top, horizon, sunDir, sunColor; varying vec3 p;
        void main() {
          vec3 d = normalize(p);
          vec3 c = mix(horizon, top, pow(clamp(d.y, 0.0, 1.0), 0.5));
          float s = max(dot(d, sunDir), 0.0);
          c += sunColor * (pow(s, 90.0) * 1.2 + pow(s, 7.0) * 0.3);
          gl_FragColor = vec4(c, 1.0);
        }`,
    }));
    this.sky.renderOrder = -1; this.root.add(this.sky);

    const hemi = new THREE.HemisphereLight(w.sky, w.ground, w.ambient);
    this.sun = new THREE.DirectionalLight(w.sun, w.power);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    Object.assign(this.sun.shadow.camera, { left: -60, right: 60, top: 60, bottom: -60, far: 200 });
    this.root.add(hemi, this.sun, this.sun.target);

    this.styles ??= FACADES.map(facade);
    this.box(340, 1, 640, w.paving, 0, -0.55, -200, { map: Object.assign(paving(), { repeat: new THREE.Vector2(42, 80) }), roughness: 0.85 });
    this.box(200, 1, 640, w.sea, 270, -0.8, -200, { roughness: 0.2, metalness: 0.3 });

    const path = [map.car, ...map.route.slice(1)];
    const segments = path.slice(1).map((b, i) => [path[i], b]);
    segments.forEach(([[ax, az], [bx, bz]], i) => {
      const dx = bx - ax, dz = bz - az, length = Math.hypot(dx, dz), angle = Math.atan2(dx, dz);
      const y = i * 0.003; // évite le scintillement aux croisements
      this.box(ROAD_HALF * 2, 0.1, length + ROAD_HALF * 2, w.road, (ax + bx) / 2, y, (az + bz) / 2,
        { roughness: w.rough, metalness: 0.08, map: grain([3, length / 7]) }).rotation.y = angle;
      const nx = Math.cos(angle), nz = -Math.sin(angle);
      for (const side of [-1, 1]) {
        const off = side * (ROAD_HALF + 1.5);
        this.box(3, 0.06, length, 0xb9b5ad, (ax + bx) / 2 + nx * off, 0.01 + y, (az + bz) / 2 + nz * off).rotation.y = angle;
        for (let d = 12; d < length; d += 26) {
          const lx = ax + dx * d / length + nx * off, lz = az + dz * d / length + nz * off;
          if (!segments.every(([a, b]) => distToSegment(lx, lz, a, b) > ROAD_HALF + 1)) continue;
          this.box(0.25, 6, 0.25, 0x3c3f47, lx, 3, lz);
          this.box(1.4, 0.3, 0.6, 0xfff0c2, lx - nx * side * 0.6, 6, lz - nz * side * 0.6, { emissive: 0xffd98a, emissiveIntensity: w.glow });
        }
      }
      for (let d = 6; d < length; d += 10) {
        this.box(0.3, 0.02, 4, 0xfff1dc, ax + dx * d / length, 0.08, az + dz * d / length).rotation.y = angle;
      }
    });

    // Zones à laisser libres : route, coffre, et accès entre la voiture et le coffre
    const [vx, vz] = map.vault;
    const room = this.room = { minX: vx - 12, maxX: vx + 12, minZ: vz - 5, maxZ: vz + 17, doorZ: vz + 8 };
    const free = (x, z, margin) =>
      (x < room.minX - margin || x > room.maxX + margin || z < room.minZ - margin || z > room.maxZ + margin) &&
      segments.every(([a, b]) => distToSegment(x, z, a, b) > ROAD_HALF + margin) &&
      distToSegment(x, z, map.car, map.vault) > 8 + margin;

    for (let x = -130; x <= 130; x += 20) {
      for (let z = 40; z >= -460; z -= 20) {
        const bw = 8 + rand() * 6, bd = 8 + rand() * 6, h = 5 + rand() * 18;
        const px = x + (rand() - 0.5) * 4, pz = z + (rand() - 0.5) * 4;
        const style = this.styles[Math.floor(rand() * this.styles.length)];
        if (rand() < 0.2 || !free(px, pz, Math.hypot(bw, bd) / 2 + 3)) {
          if (rand() < 0.6 && free(x, z, 4)) this.palm(x, z, rand);
          continue;
        }
        this.building(bw, h, bd, px, pz, style, w.windows, rand);
        if (rand() < 0.3) { // enseigne néon
          const neon = NEONS[Math.floor(rand() * NEONS.length)];
          this.box(bw + 0.2, 0.5, bd + 0.2, neon, px, 3.6, pz, { emissive: neon, emissiveIntensity: w.glow });
        }
        this.colliders.push({ minX: px - bw / 2, maxX: px + bw / 2, minZ: pz - bd / 2, maxZ: pz + bd / 2 });
      }
    }

    this.buildPalms(rand);
    this.makeRoom(room);
    this.vault = this.box(3, 3, 2, 0x8d93a8, vx, 1.8, vz, { metalness: 0.8, roughness: 0.3 });
    this.colliders.push({ minX: vx - 1.5, maxX: vx + 1.5, minZ: vz - 1, maxZ: vz + 1 });
    this.loot = this.mesh(new THREE.OctahedronGeometry(0.7), 0xffd23f, vx, 4.4, vz, { emissive: 0xffd23f, emissiveIntensity: 0.8 });

    const [sx, sz] = map.safehouse;
    this.safe = this.mesh(new THREE.CylinderGeometry(8, 8, 5, 24, 1, true), 0x3ee68a, sx, 2.5, sz,
      { emissive: 0x3ee68a, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false });
    this.safe.castShadow = false;

    if (weather === 'rain') this.makeRain();
  }

  solid(w, h, d, color, x, z, extra) {
    this.box(w, h, d, color, x, h / 2, z, extra);
    this.colliders.push({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2 });
  }

  // Intérieur ouvert vu de dessus : murs bas, porte côté route (est)
  makeRoom({ minX, maxX, minZ, maxZ, doorZ }) {
    const x = (minX + maxX) / 2, z = (minZ + maxZ) / 2, width = maxX - minX, depth = maxZ - minZ;
    const tiles = texture(c => {
      for (let i = 0; i < 64; i++) {
        c.fillStyle = (i + Math.floor(i / 8)) % 2 ? '#e9e4da' : '#b9b2a8';
        c.fillRect((i % 8) * 32, Math.floor(i / 8) * 32, 32, 32);
      }
    });
    tiles.repeat.set(width / 12, depth / 12);
    this.box(width, 0.12, depth, 0xffffff, x, 0.04, z, { map: tiles, roughness: 0.35 });
    const wall = 0xd8cfc2;
    this.solid(width, 3, 0.6, wall, x, minZ);
    this.solid(width, 1.2, 0.6, wall, x, maxZ); // mur avant bas pour voir dedans
    this.solid(0.6, 2.6, depth, wall, minX, z);
    for (const [from, to] of [[minZ, doorZ - 2.5], [doorZ + 2.5, maxZ]]) {
      this.solid(0.6, 2.6, to - from, wall, maxX, (from + to) / 2);
    }
    // Comptoirs : ils bloquent la vue des gardes
    for (const [dx, dz, w] of [[-4, 9, 5], [5, 10, 4], [-7, 0, 3], [7, 0, 3]]) {
      const cz = minZ + 5 + dz;
      this.solid(w, 1.5, 1.4, 0x6b4a34, x + dx, cz);
      this.box(w - 0.3, 0.4, 1.1, 0x9fd8ff, x + dx, 1.7, cz, { transparent: true, opacity: 0.45, metalness: 0.6, roughness: 0.1 });
    }
  }

  palm(x, z, rand) {
    this.palms.push({ x, z, yaw: rand() * Math.PI * 2, scale: 0.8 + rand() * 0.5 });
    this.colliders.push({ minX: x - 0.4, maxX: x + 0.4, minZ: z - 0.4, maxZ: z + 0.4 });
  }

  // Tous les palmiers en deux InstancedMesh (tronc, feuillage) : 2 appels de rendu au total
  buildPalms(rand) {
    if (!this.palms.length) return;
    const trunk = new THREE.CylinderGeometry(0.2, 0.36, 7, 8, 10).translate(0, 3.5, 0);
    const tp = trunk.attributes.position;
    for (let i = 0; i < tp.count; i++) { const t = tp.getY(i) / 7; tp.setX(i, tp.getX(i) + 0.9 * t * t); } // tronc courbé
    trunk.computeVertexNormals();

    const fronds = [];
    for (let i = 0; i < 9; i++) {
      const g = new THREE.PlaneGeometry(1.7, 1, 1, 10), p = g.attributes.position;
      const length = 3.2 + rand() * 1.2, droop = 1.3 + rand() * 0.9;
      for (let k = 0; k < p.count; k++) {
        const u = p.getX(k), t = p.getY(k) + 0.5;
        p.setXYZ(k, t * length, 0.55 * Math.sin(t * 2.4) - droop * t * t, u * (0.55 + 0.45 * Math.sin(t * Math.PI)));
      }
      g.rotateY((i / 9) * Math.PI * 2 + rand() * 0.4); g.computeVertexNormals();
      fronds.push(g);
    }
    const crown = mergeGeometries(fronds);
    const leaf = new THREE.MeshStandardMaterial({ map: frondTexture(), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.7 });
    const bark = new THREE.MeshStandardMaterial({ color: 0x8c6a4f, roughness: 0.95 });
    const trunks = new THREE.InstancedMesh(trunk, bark, this.palms.length);
    const crowns = new THREE.InstancedMesh(crown, leaf, this.palms.length);
    const top = new THREE.Matrix4().makeTranslation(0.9, 7, 0);
    this.palms.forEach(({ x, z, yaw, scale }, i) => {
      const m = new THREE.Matrix4().compose(new THREE.Vector3(x, 0, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), new THREE.Vector3(scale, scale, scale));
      trunks.setMatrixAt(i, m); crowns.setMatrixAt(i, m.clone().multiply(top));
    });
    for (const m of [trunks, crowns]) { m.castShadow = true; m.frustumCulled = false; this.root.add(m); }
  }

  // Gouttes : petits traits verticaux (2 sommets par goutte)
  makeRain() {
    const points = new Float32Array(1800 * 6);
    for (let i = 0; i < points.length; i += 6) {
      const x = (Math.random() - 0.5) * 80, y = Math.random() * 30, z = (Math.random() - 0.5) * 80;
      points.set([x, y + 1.1, z, x, y, z], i);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(points, 3));
    this.rain = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color: 0xcfe2ff, transparent: true, opacity: 0.45 }));
    this.rain.frustumCulled = false;
    this.root.add(this.rain);
  }

  // focus : position suivie par la caméra ; dt et time en secondes
  update(dt, time, focus) {
    if (!this.sun) return;
    this.sky.position.copy(focus);
    this.sun.position.set(focus.x - 30, 45, focus.z + 20);
    this.sun.target.position.copy(focus);
    this.loot.rotation.y = time * 2;
    this.safe.scale.setScalar(1 + Math.sin(time * 3) * 0.05);
    if (!this.rain) return;
    this.rain.position.set(focus.x, 0, focus.z);
    const attr = this.rain.geometry.attributes.position;
    for (let i = 1; i < attr.array.length; i += 6) {
      const fall = dt * 38;
      attr.array[i] -= fall; attr.array[i + 3] -= fall;
      if (attr.array[i + 3] < 0) { attr.array[i] += 30; attr.array[i + 3] += 30; }
    }
    attr.needsUpdate = true;
  }
}
