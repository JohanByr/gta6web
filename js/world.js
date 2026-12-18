import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Car, CAR_STYLES } from './entities.js';
import {
  P, N, ORIGIN, SIZE, ROAD_HALF, BOUNDS, SEA_X, SITES, SAFEHOUSES, SECOURS, SHOPS, RESERVED,
  blockCenter, districtOf, roadLine, groundY,
} from './city.js';

export { ROAD_HALF };

const WEATHERS = {
  sunset: { terrain: 0x3a3640, sky: 0xff8fb4, top: 0x35266f, ground: 0xb9a9b0, paving: 0xf0e2dc, road: 0x8e8a9c, sea: 0x18a3b8, sun: 0xffb27a, power: 2.7, ambient: 0.85, glow: 0.35, windows: 0.2, rough: 0.9, bloom: 0.32, sunDir: [0.45, 0.12, -0.88], sunPos: [-46, 30, 26], disc: [0xffd35a, 0xff3f8e, 1] },
  night:  { terrain: 0x201e29, sky: 0x2a1759, top: 0x03041a, ground: 0x3a3d4c, paving: 0x6d7088, road: 0x62667a, sea: 0x0d2244, sun: 0x8fa0ff, power: 0.5, ambient: 0.5, glow: 1.8, windows: 1.1, rough: 0.6, bloom: 0.85, sunDir: [-0.4, 0.2, -0.9], sunPos: [-30, 45, 20], disc: [0xe4eaff, 0x8a6bff, 0.9] },
  rain:   { terrain: 0x2f2f39, sky: 0x8a8fb0, top: 0x3d4759, ground: 0x55585f, paving: 0x8d9099, road: 0x50545f, sea: 0x2a5066, sun: 0xc4d0e4, power: 0.9, ambient: 0.9, glow: 1, windows: 0.7, rough: 0.4, bloom: 0.5, sunDir: [0, 0.3, -1], sunPos: [-30, 45, 20], disc: [0xffffff, 0xffffff, 0], wet: true },
};
export { WEATHERS };

// Chaque quartier a sa silhouette : hauteur, largeur des immeubles et palette de façades
const DISTRICT_STYLE = {
  centre: { h: [16, 46], w: [18, 26], colors: ['#bfe9e4', '#d9d2f3', '#8fd3d6', '#f2efe6'], signs: 0.55, plaza: 0.1, tier: true, awning: true },
  plage:  { h: [6, 14],  w: [20, 28], colors: ['#f6d3df', '#f7e0bd', '#bfe9e4', '#f2efe6'], signs: 0.7, plaza: 0.22, tier: false, awning: true },
  usine:  { h: [7, 12],  w: [26, 30], colors: ['#b9bcc8', '#a9aebb', '#c9856b', '#8d8f99'], signs: 0.25, plaza: 0.12, tier: false, awning: false },
  marina: { h: [5, 10],  w: [20, 26], colors: ['#f2efe6', '#8fd3d6', '#f7e0bd', '#d9d2f3'], signs: 0.6, plaza: 0.25, tier: false, awning: true },
};
const NEONS = [0xff3d9a, 0x29e7e0, 0xffd23f];
const AWNINGS = [0xff4d8d, 0x29c7c0, 0xf2c14e, 0xf5f1e8];
const SIGNS = ['PALM CAFÉ', 'MOTEL SUNSET', 'TACOS', 'ARCADE', 'DISCO', 'PIZZA', 'SURF SHOP', 'BAR 24H', 'SPA', 'LAUNDRY', 'GELATO', 'VINYL'];

const seeded = seed => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

// ---------- Textures dessinées dans un canvas ----------
function texture(draw, size = 256) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  draw(canvas.getContext('2d'));
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

// Façade (color) et carte des fenêtres allumées (light) : une tuile = 8 m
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

const grain = () => texture(c => {
  c.fillStyle = '#999'; c.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 9000; i++) {
    const v = 170 + Math.random() * 35;
    c.fillStyle = `rgb(${v},${v},${v})`; c.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
  }
});

const paving = () => texture(c => {
  c.fillStyle = '#c9c3b8'; c.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    const v = 188 + Math.random() * 18;
    c.fillStyle = `rgb(${v},${v - 4},${v - 10})`; c.fillRect(i * 64 + 2, j * 64 + 2, 60, 60);
  }
});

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

const signTexture = (text, color) => texture(c => {
  const hex = '#' + color.toString(16).padStart(6, '0');
  c.fillStyle = '#120d26'; c.fillRect(0, 0, 256, 256);
  c.strokeStyle = hex; c.lineWidth = 8; c.shadowColor = hex; c.shadowBlur = 16; c.strokeRect(12, 80, 232, 96);
  c.fillStyle = '#fff'; c.font = 'bold 34px "Trebuchet MS", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText(text, 128, 130, 210);
});

const padTexture = () => texture(c => {
  c.fillStyle = '#5b5f6e'; c.fillRect(0, 0, 256, 256);
  c.strokeStyle = '#ffd23f'; c.lineWidth = 10; c.beginPath(); c.arc(128, 128, 110, 0, Math.PI * 2); c.stroke();
  c.fillStyle = '#ffd23f'; c.font = 'bold 150px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('H', 128, 138);
});

// Les UV d'une boîte suivent ses dimensions : le motif garde la même taille quelle que soit la boîte (1 tuile = 8 m)
function tileUV(geometry, w, h, d, tile = 8) {
  const uv = geometry.attributes.uv;
  const sizes = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]]; // +x -x +y -y +z -z
  for (let i = 0; i < uv.count; i++) {
    const [u, v] = sizes[Math.floor(i / 4)];
    uv.setXY(i, uv.getX(i) * u / tile, uv.getY(i) * v / tile);
  }
  return geometry;
}

// ---------- Collisions : grille spatiale ----------
// Chaque rectangle est rangé dans toutes les cases qu'il touche (agrandi de 4 m, plus que le rayon d'un véhicule),
// ce qui permet de ne tester que les quelques obstacles autour d'une position.
const NO_COLLIDER = [];
export class ColliderGrid {
  constructor(cell = 40) { this.cell = cell; this.cells = new Map(); }
  clear() { this.cells.clear(); }
  key(i, j) { return i * 4096 + j; }
  push(c) {
    const s = this.cell, pad = 4;
    for (let i = Math.floor((c.minX - pad) / s); i <= Math.floor((c.maxX + pad) / s); i++) {
      for (let j = Math.floor((c.minZ - pad) / s); j <= Math.floor((c.maxZ + pad) / s); j++) {
        const k = this.key(i, j);
        if (!this.cells.has(k)) this.cells.set(k, []);
        this.cells.get(k).push(c);
      }
    }
  }
  near(x, z) { return this.cells.get(this.key(Math.floor(x / this.cell), Math.floor(z / this.cell))) ?? NO_COLLIDER; }
}

// ---------- Le monde ----------
const CHUNK = 2 * P; // la ville est découpée en 4 x 4 zones de 240 m, affichées selon la distance
const chunkIndex = v => Math.max(0, Math.min(3, Math.floor((v - ORIGIN) / CHUNK)));

export class World {
  constructor(scene) {
    this.scene = scene; this.root = new THREE.Group(); scene.add(this.root);
    this.colliders = new ColliderGrid();
    this.chunks = new Map(); this.pending = []; this.palms = []; this.parked = []; this.roofs = [];
    this.cache = new Map(); this.signs = new Map(); this.styles = new Map();
    this.rain = null; this.built = null; this.shadows = true; this.detail = true;
    this.sites = []; this.marks = new Map(); this.shops = []; this.targetId = null;
  }

  clear() {
    this.root.traverse(o => {
      o.geometry?.dispose();
      for (const m of [o.material].flat()) {
        if (!m || m.userData.shared) continue;
        m.map?.dispose(); m.emissiveMap?.dispose(); m.dispose();
      }
    });
    this.root.clear(); this.colliders.clear();
    this.chunks.clear(); this.pending = []; this.palms = []; this.parked = []; this.roofs = [];
    this.cache = new Map(); this.signs = new Map(); this.styles = new Map();
    this.rain = null; this.sites = []; this.marks = new Map(); this.shops = []; this.built = null;
  }

  // La ville déjà construite est réutilisée si la météo ne change pas
  load(weather) {
    if (this.built === weather) { this.reset(); return; }
    this.clear(); this.build(weather); this.built = weather;
  }

  reset() {
    for (const site of this.sites) { site.looted = false; site.gem.visible = true; site.beacon.visible = true; }
    for (const id of this.marks.keys()) this.setBurned(id, false);
    this.setTarget(null);
  }

  // ----- fabrication d'objets (accumulés puis fusionnés par zone et par matériau dans flush) -----
  material(color, extra = {}) {
    const cacheable = Object.values(extra).every(v => typeof v !== 'object');
    const key = cacheable && color + JSON.stringify(extra);
    if (key && this.cache.has(key)) return this.cache.get(key);
    const material = new THREE.MeshStandardMaterial({ color, flatShading: true, ...extra });
    if (key) this.cache.set(key, material);
    return material;
  }
  shared(name, make) {
    if (!this.cache.has(name)) this.cache.set(name, make());
    return this.cache.get(name);
  }
  // live: true garde l'objet séparé (il bouge ou se cache pendant la partie)
  mesh(geometry, color, x, y, z, extra = {}) {
    const { live, ...props } = extra;
    const m = new THREE.Mesh(geometry, live ? new THREE.MeshStandardMaterial({ color, flatShading: true, ...props }) : this.material(color, props));
    m.position.set(x, y, z); m.castShadow = m.receiveShadow = true;
    if (live) this.live.add(m); else this.pending.push(m);
    return m;
  }
  box(w, h, d, color, x, y, z, extra) { return this.mesh(new THREE.BoxGeometry(w, h, d), color, x, y, z, extra); }
  put(geometry, material, x, y, z, shadow = true) {
    const m = new THREE.Mesh(geometry, material);
    m.position.set(x, y, z); m.castShadow = shadow; m.receiveShadow = true;
    this.pending.push(m);
    return m;
  }
  addCollider(c) { this.colliders.push(c); }
  solid(w, h, d, color, x, z, extra) {
    this.box(w, h, d, color, x, h / 2, z, extra);
    this.addCollider({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2 });
  }

  chunk(x, z) {
    const key = chunkIndex(x) + chunkIndex(z) * 4;
    if (!this.chunks.has(key)) {
      const group = new THREE.Group();
      group.userData.center = new THREE.Vector3(ORIGIN + (chunkIndex(x) + 0.5) * CHUNK, 0, ORIGIN + (chunkIndex(z) + 0.5) * CHUNK);
      this.root.add(group); this.chunks.set(key, group);
    }
    return this.chunks.get(key);
  }

  flush() {
    const groups = new Map(); // zone -> matériau -> meshes
    for (const m of this.pending) {
      const zone = this.chunk(m.position.x, m.position.z);
      if (!groups.has(zone)) groups.set(zone, new Map());
      const byMaterial = groups.get(zone);
      if (!byMaterial.has(m.material)) byMaterial.set(m.material, []);
      byMaterial.get(m.material).push(m);
    }
    for (const [zone, byMaterial] of groups) {
      for (const [material, meshes] of byMaterial) {
        const geometries = meshes.map(m => {
          m.updateMatrix();
          const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
          g.applyMatrix4(m.matrix);
          return g;
        });
        for (const m of meshes) m.geometry.dispose();
        const merged = new THREE.Mesh(mergeGeometries(geometries), material);
        merged.castShadow = meshes[0].castShadow; merged.receiveShadow = true;
        merged.matrixAutoUpdate = false;
        zone.add(merged);
      }
    }
    this.pending = [];
  }

  // ----- construction -----
  build(weather) {
    const w = this.params = WEATHERS[weather], rand = seeded(2024);
    this.live = new THREE.Group(); this.root.add(this.live);
    this.scene.background = new THREE.Color(w.sky);
    this.scene.fog = new THREE.Fog(w.sky, 110, 330);

    this.sky = new THREE.Mesh(new THREE.SphereGeometry(450, 24, 16), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: {
        top: { value: new THREE.Color(w.top) }, horizon: { value: new THREE.Color(w.sky) },
        sunDir: { value: new THREE.Vector3(...w.sunDir).normalize() }, sunColor: { value: new THREE.Color(w.sun) },
        discTop: { value: new THREE.Color(w.disc[0]) }, discBottom: { value: new THREE.Color(w.disc[1]) }, discAmount: { value: w.disc[2] },
      },
      vertexShader: 'varying vec3 p; void main() { p = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform vec3 top, horizon, sunDir, sunColor, discTop, discBottom; uniform float discAmount; varying vec3 p;
        void main() {
          vec3 d = normalize(p);
          vec3 c = mix(horizon, top, pow(clamp(d.y, 0.0, 1.0), 0.5));
          float s = max(dot(d, sunDir), 0.0);
          c += sunColor * pow(s, 7.0) * 0.3;
          float ang = acos(clamp(dot(d, sunDir), -1.0, 1.0));
          float below = clamp((sunDir.y - d.y) / 0.09, 0.0, 1.0);
          float stripes = step(below * 0.55, fract(d.y * 95.0));
          float disc = (1.0 - smoothstep(0.085, 0.092, ang)) * mix(1.0, stripes, step(0.001, below));
          c = mix(c, mix(discTop, discBottom, clamp(below + (sunDir.y - d.y) * 3.0, 0.0, 1.0)), disc * discAmount * step(0.0, sunDir.z * d.z));
          gl_FragColor = vec4(c, 1.0);
        }`,
    }));
    this.sky.renderOrder = -1; this.sky.frustumCulled = false; this.root.add(this.sky);

    const hemi = new THREE.HemisphereLight(w.sky, w.ground, w.ambient);
    this.sun = new THREE.DirectionalLight(w.sun, w.power);
    this.sun.castShadow = this.shadows;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sunOffset = new THREE.Vector3(...w.sunPos);
    Object.assign(this.sun.shadow.camera, { left: -60, right: 60, top: 60, bottom: -60, far: 200 });
    this.root.add(hemi, this.sun, this.sun.target);

    this.buildTerrain(w);
    this.buildRoads(w, rand);
    this.buildBlocks(w, rand);
    SITES.forEach(site => this.buildStore(site, w));
    SAFEHOUSES.forEach(h => this.buildSafehouse(h));
    SHOPS.forEach(s => this.buildShop(s, w));
    this.buildHeliport();
    this.buildDock();
    this.buildBoundary();
    this.buildPalms(rand);
    this.flush();
    if (weather === 'rain') this.makeRain();
  }

  // Grand maillage du sol déformé par le relief (une seule surface, jamais masquée)
  buildTerrain(w) {
    const x0 = -560, x1 = SEA_X + 24, z0 = -560, z1 = 560;
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    const geo = new THREE.PlaneGeometry(x1 - x0, z1 - z0, Math.round((x1 - x0) / 8), Math.round((z1 - z0) / 8));
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) pos.setY(i, groundY(cx + pos.getX(i), cz + pos.getZ(i)) - 0.12);
    geo.computeVertexNormals();
    const gtex = grain(); gtex.repeat.set(260, 280);
    this.ground = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: w.terrain, map: gtex, roughness: 0.96 }));
    this.ground.position.set(cx, 0, cz); this.ground.receiveShadow = true; this.ground.matrixAutoUpdate = false; this.ground.updateMatrix();
    this.root.add(this.ground);
    const sea = new THREE.Mesh(new THREE.BoxGeometry(700, 2, 1400), new THREE.MeshStandardMaterial({ color: w.sea, roughness: 0.2, metalness: 0.3 }));
    sea.position.set(SEA_X + 350, -0.7, 0); this.root.add(sea);
  }

  // Ruban qui suit le terrain entre deux points (route, trottoir, marquage), local à son milieu pour se ranger dans une zone
  strip(ax, az, bx, bz, half, mat, up = 0.08, repeatAlong = 8) {
    const cx = (ax + bx) / 2, cz = (az + bz) / 2, dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz) || 1;
    const ux = dx / len, uz = dz / len, px = -uz, pz = ux, steps = Math.max(1, Math.round(len / 7));
    const P3 = [], UV = [], IDX = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps, wx = ax + dx * t, wz = az + dz * t;
      for (const s of [-1, 1]) {
        const vx = wx + px * half * s, vz = wz + pz * half * s;
        P3.push(vx - cx, groundY(vx, vz) + up, vz - cz); UV.push(s * 0.5 + 0.5, (t * len) / repeatAlong);
      }
    }
    for (let i = 0; i < steps; i++) { const a = i * 2; IDX.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P3, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2));
    g.setIndex(IDX); g.computeVertexNormals();
    this.put(g, mat, cx, 0, cz, false);
  }
  // Carrefour : petit carré qui suit le terrain
  patch(cx, cz, half, mat, up = 0.08) {
    const n = 3, P3 = [], UV = [], IDX = [];
    for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) {
      const vx = cx + (i / n - 0.5) * 2 * half, vz = cz + (j / n - 0.5) * 2 * half;
      P3.push(vx - cx, groundY(vx, vz) + up, vz - cz); UV.push(i / n, j / n);
    }
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const a = i * (n + 1) + j; IDX.push(a, a + 1, a + n + 1, a + 1, a + n + 2, a + n + 1); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P3, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2));
    g.setIndex(IDX); g.computeVertexNormals();
    this.put(g, mat, cx, 0, cz, false);
  }

  buildRoads(w, rand) {
    const hr = ROAD_HALF;
    // Bitume foncé (nettement plus sombre que trottoirs/sol) ; brillant et un peu métallique sous la pluie
    const asphalt = this.shared('asphalt', () => new THREE.MeshStandardMaterial({ color: w.wet ? 0x26262e : 0x2f2d37, map: grain(), roughness: w.wet ? 0.45 : 0.9, metalness: w.wet ? 0.3 : 0.05 }));
    const walk = this.shared('walk', () => new THREE.MeshStandardMaterial({ color: 0xb4b0a6, map: paving(), roughness: 0.9 }));
    const yellow = this.material(0xf0bb33, {});   // ligne centrale
    const white = this.material(0xe9ecee, {});    // lignes de bord, passages piétons
    const curbC = this.material(0xc7c2b6, {});     // bordure
    const glow = this.material(0xfff0c2, { emissive: 0xffd98a, emissiveIntensity: w.glow });
    const pole = this.material(0x34373f, {});
    const palmSpots = [];

    for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) {
      this.patch(roadLine(i), roadLine(j), hr, asphalt);
      if (i > 0 && i < N && j > 0 && j < N) this.crosswalks(roadLine(i), roadLine(j), hr, white); // passages piétons aux carrefours internes
    }
    for (const horizontal of [true, false]) {
      for (let line = 0; line <= N; line++) for (let k = 0; k < N; k++) {
        const a = ORIGIN + k * P + hr, b = ORIGIN + (k + 1) * P - hr, across = roadLine(line);
        const [ax, az, bx, bz] = horizontal ? [a, across, b, across] : [across, a, across, b];
        const px = horizontal ? 0 : 1, pz = horizontal ? 1 : 0; // perpendiculaire (décalage latéral)
        this.strip(ax, az, bx, bz, hr, asphalt);
        // ligne centrale jaune pointillée
        const len = b - a, steps = Math.round(len / 10);
        for (let t = 0; t < steps; t++) {
          const f = (t + 0.3) / steps, mx = ax + (bx - ax) * f, mz = az + (bz - az) * f, g = (t + 0.7) / steps;
          this.strip(mx, mz, ax + (bx - ax) * g, az + (bz - az) * g, 0.16, yellow, 0.14);
        }
        for (const side of [-1, 1]) {
          // ligne de bord blanche continue
          this.strip(ax + px * side * (hr - 0.7), az + pz * side * (hr - 0.7), bx + px * side * (hr - 0.7), bz + pz * side * (hr - 0.7), 0.13, white, 0.14);
          // bordure surélevée + trottoir
          this.strip(ax + px * side * (hr + 0.3), az + pz * side * (hr + 0.3), bx + px * side * (hr + 0.3), bz + pz * side * (hr + 0.3), 0.35, curbC, 0.26);
          const off = side * (hr + 2.6);
          this.strip(ax + px * off, az + pz * off, bx + px * off, bz + pz * off, 2.3, walk, 0.22); // trottoir
          for (const t of [-34, 0, 34]) {
            const f = 0.5 + t / len, lx = ax + (bx - ax) * f + px * off, lz = az + (bz - az) * f + pz * off;
            const gy = groundY(lx, lz);
            this.put(new THREE.BoxGeometry(0.22, 6, 0.22), pole, lx, gy + 3, lz);
            this.put(new THREE.BoxGeometry(horizontal ? 0.6 : 1.4, 0.3, horizontal ? 1.4 : 0.6), glow, horizontal ? lx : lx - side * 0.6, gy + 6, horizontal ? lz - side * 0.6 : lz, false);
          }
          for (const t of [-17, 17]) {
            const f = 0.5 + t / len;
            palmSpots.push(horizontal ? [ax + (bx - ax) * f, az + side * (hr + 4.2)] : [ax + side * (hr + 4.2), az + (bz - az) * f]);
          }
        }
        if (rand() < 0.22) {
          const side = rand() < 0.5 ? -1 : 1, f = 0.3 + rand() * 0.4, off = side * (hr - 1.9);
          const cx2 = horizontal ? ax + (bx - ax) * f : ax + off, cz2 = horizontal ? az + off : az + (bz - az) * f;
          if (Math.hypot(cx2 - SAFEHOUSES[0].pos[0], cz2 - SAFEHOUSES[0].pos[1]) > 30) this.parkCar(cx2, cz2, horizontal, side, rand);
        }
      }
    }
    for (const [x, z] of palmSpots) if (rand() < 0.8) this.palm(x, z, rand);
  }

  // Passages piétons (zébrures blanches) sur les quatre approches d'un carrefour
  crosswalks(cx, cz, hr, white) {
    for (const [ox, oz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const bx = cx + ox * (hr + 1.4), bz = cz + oz * (hr + 1.4); // juste en dehors du carrefour
      for (let s = -hr + 1.4; s <= hr - 1.4; s += 1.7) {
        if (ox) this.strip(bx - 1.3, bz + s, bx + 1.3, bz + s, 0.4, white, 0.16); // barres le long de x
        else this.strip(bx + s, bz - 1.3, bx + s, bz + 1.3, 0.4, white, 0.16);    // barres le long de z
      }
    }
  }

  parkCar(x, z, horizontal, side, rand) {
    const color = [0xff9fc8, 0x66d9d0, 0xffd166, 0xb69cff, 0xf4f4f6, 0x4f8cff, 0x2b2b3a][Math.floor(rand() * 7)];
    const car = new Car(this.scene, color, CAR_STYLES[Math.floor(rand() * CAR_STYLES.length)]);
    this.scene.remove(car.group); this.chunk(x, z).add(car.group);
    const angle = horizontal ? (side > 0 ? Math.PI / 2 : -Math.PI / 2) : (side > 0 ? Math.PI : 0);
    car.group.position.set(x, groundY(x, z), z); car.group.rotation.y = angle + (rand() - 0.5) * 0.06;
    car.speed = 0; car.chunk = this.chunk(x, z); car.settle();
    this.parked.push(car);
  }

  reserved(x, z, hw, hd) {
    return RESERVED.some(([rx, rz, rw, rd]) => Math.abs(x - rx) < hw + rw && Math.abs(z - rz) < hd + rd);
  }

  buildBlocks(w, rand) {
    for (let bx = 0; bx < N; bx++) for (let bz = 0; bz < N; bz++) {
      const [cx, cz] = blockCenter(bx, bz), district = districtOf(cx, cz), st = DISTRICT_STYLE[district];
      for (const ox of [-33, 0, 33]) for (const oz of [-33, 0, 33]) {
        const px = cx + ox + (rand() - 0.5) * 3, pz = cz + oz + (rand() - 0.5) * 3;
        const bw = st.w[0] + rand() * (st.w[1] - st.w[0]), bd = st.w[0] + rand() * (st.w[1] - st.w[0]);
        const color = st.colors[Math.floor(rand() * st.colors.length)];
        const h = st.h[0] + rand() * (st.h[1] - st.h[0]), neon = NEONS[Math.floor(rand() * NEONS.length)];
        const plaza = rand() < st.plaza, hasNeon = rand() < 0.4, hasSign = (ox || oz) && rand() < st.signs;
        const sign = SIGNS[Math.floor(rand() * SIGNS.length)];
        if (this.reserved(px, pz, bw / 2 + 1, bd / 2 + 1)) continue;
        const gy = groundY(px, pz);
        if (plaza) { this.palm(px - 4, pz, rand); this.palm(px + 5, pz + 4, rand); continue; }
        if (!this.styles.has(color)) this.styles.set(color, facade(color));
        this.building(bw, h, bd, px, gy, pz, this.styles.get(color), w.windows, rand, st);
        if (hasNeon) this.box(bw + 0.2, 0.35, bd + 0.2, neon, px, gy + h - 0.5, pz, { emissive: neon, emissiveIntensity: w.glow + 0.4 });
        if (hasSign) {
          const face = Math.abs(ox) >= Math.abs(oz) ? [Math.sign(ox), 0] : [0, Math.sign(oz)];
          this.sign(px, pz, bw, bd, face, sign, neon, w.glow, gy);
        }
        this.addCollider({ minX: px - bw / 2, maxX: px + bw / 2, minZ: pz - bd / 2, maxZ: pz + bd / 2 });
      }
    }
  }

  tier(w, h, d, x, y, z, style, glow) {
    const geometry = tileUV(new THREE.BoxGeometry(w, h, d), w, h, d);
    const sideMaterial = this.shared('side' + style.color.uuid + glow, () => {
      const m = new THREE.MeshStandardMaterial({ map: style.color, emissiveMap: style.light, emissive: 0xffffff, emissiveIntensity: glow, roughness: 0.75 });
      m.userData.shared = true; return m;
    });
    const roofMaterial = this.material(0x55545c, { roughness: 0.9 });
    // 6 faces d'une boîte : côtés (groupes 0, 1, 4, 5) et toit/dessous (2, 3) pour fusionner par matériau
    for (const [faces, material] of [[[0, 1, 4, 5], sideMaterial], [[2, 3], roofMaterial]]) {
      const g = geometry.clone(), index = [];
      for (const i of faces) {
        const { start, count } = geometry.groups[i];
        for (let k = start; k < start + count; k++) index.push(geometry.index.array[k]);
      }
      g.setIndex(index); g.clearGroups();
      this.put(g, material, x, y + h / 2, z);
    }
  }

  building(w, h, d, x, gy, z, style, glow, rand, st) {
    // Fondation sombre (comble le vide sur les pentes + socle béton, plus de bandeau clair)
    this.box(w + 0.5, 6, d + 0.5, 0x33333c, x, gy - 2.6, z, { roughness: 0.95 });
    this.box(w + 0.7, 0.9, d + 0.7, 0x26262d, x, gy + 0.3, z, { roughness: 0.9 }); // plinthe
    this.tier(w, h, d, x, gy, z, style, glow);
    // Relief de façade : corniches d'étage + pilastres d'angle (captent lumière et occlusion)
    if (this.detail) {
      const bands = Math.min(6, Math.floor(h / 7));
      for (let i = 1; i <= bands; i++) this.box(w + 0.3, 0.3, d + 0.3, 0xdfd9cf, x, gy + (h * i) / (bands + 1), z, { roughness: 0.8 });
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) this.box(0.55, h, 0.55, 0xcfc8bd, x + sx * (w / 2), gy + h / 2, z + sz * (d / 2), { roughness: 0.85 });
    }
    if (st.tier && h > 22) {
      const upper = 4 + rand() * 4;
      this.tier(w * 0.7, upper, d * 0.7, x, gy + h, z, style, glow);
      this.box(w * 0.7 + 0.5, 0.4, d * 0.7 + 0.5, 0xe9e4da, x, gy + h + upper + 0.1, z);
    }
    this.box(w + 0.6, 0.6, d + 0.6, 0xe9e4da, x, gy + h + 0.15, z); // corniche sommet
    // Toit détaillé : acrotère, réservoir d'eau, édicule, clim
    const roofY = gy + h + 0.3;
    if (this.detail) {
      for (const [ex, ez] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) this.box(ex ? 0.25 : w + 0.5, 0.9, ez ? 0.25 : d + 0.5, 0x9a94a0, x + ex * (w / 2 + 0.15), roofY + 0.45, z + ez * (d / 2 + 0.15), { roughness: 0.85 });
      this.mesh(new THREE.CylinderGeometry(1.1, 1.1, 1.9, 10), 0x6b655f, x - w * 0.22, roofY + 0.95, z + d * 0.2, { roughness: 0.9 });
      this.box(2.6, 1.8, 2.6, 0x7a7680, x + w * 0.2, roofY + 0.9, z - d * 0.2, { roughness: 0.85 });
      this.box(1.4, 0.8, 1.4, 0x8b8e96, x - w * 0.25, roofY + 0.4, z - d * 0.22, { roughness: 0.8 });
    } else {
      this.box(2.2, 1.2, 2.2, 0x8b8e96, x + w * 0.2, roofY + 0.6, z - d * 0.2);
    }
    this.box(w + 0.15, 3.4, d + 0.15, 0x2d4a6b, x, gy + 1.7, z, { metalness: 0.25, roughness: 0.35, emissive: 0xffb066, emissiveIntensity: 0.1 + glow * 0.28 }); // vitrine rez-de-chaussée
    if (st.awning) {
      const awning = AWNINGS[Math.floor(rand() * 4)];
      for (const side of [-1, 1]) {
        this.box(w + 0.3, 0.16, 1.2, awning, x, gy + 3.55, z + side * (d / 2 + 0.55)).rotation.x = side * -0.12;
        this.box(1.2, 0.16, d + 0.3, awning, x + side * (w / 2 + 0.55), gy + 3.55, z).rotation.z = side * 0.12;
      }
    }
  }

  sign(x, z, bw, bd, [sx, sz], text, color, glow, gy = 0) {
    const key = text + color, width = Math.min(sx ? bd : bw, 7) - 0.8;
    if (!this.signs.has(key)) {
      const tex = signTexture(text, color);
      this.signs.set(key, new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0.7 + glow, roughness: 0.6 }));
    }
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(width, 1.5), this.signs.get(key));
    plane.position.set(x + sx * (bw / 2 + 0.12), gy + 4.9, z + sz * (bd / 2 + 0.12));
    plane.rotation.y = Math.atan2(sx, sz);
    this.pending.push(plane);
  }

  // Commerce à braquer : bâtiment fermé avec toit (masqué quand on est à l'intérieur), porte à l'est
  buildStore(site, w) {
    const { minX, maxX, minZ, maxZ, doorZ } = site.room;
    const x = (minX + maxX) / 2, z = (minZ + maxZ) / 2, width = maxX - minX, depth = maxZ - minZ;
    const gy = groundY(x, z), H = 4.2;
    const tiles = texture(c => {
      for (let i = 0; i < 64; i++) {
        c.fillStyle = (i + Math.floor(i / 8)) % 2 ? '#e9e4da' : '#b9b2a8';
        c.fillRect((i % 8) * 32, Math.floor(i / 8) * 32, 32, 32);
      }
    });
    tiles.repeat.set(width / 12, depth / 12);
    const floor = new THREE.Mesh(new THREE.BoxGeometry(width, 0.12, depth), new THREE.MeshStandardMaterial({ map: tiles, roughness: 0.35 }));
    floor.position.set(x, gy + 0.04, z); floor.receiveShadow = true; this.live.add(floor);
    const wall = 0xd8cfc2;
    // Murs pleins sur les quatre côtés (porte : ouverture à l'est, à hauteur doorZ)
    this.boxAt(width + 0.6, H, 0.6, wall, x, gy + H / 2, minZ); this.col(x, minZ, width + 0.6, 0.6);
    this.boxAt(width + 0.6, H, 0.6, wall, x, gy + H / 2, maxZ); this.col(x, maxZ, width + 0.6, 0.6);
    this.boxAt(0.6, H, depth, wall, minX, gy + H / 2, z); this.col(minX, z, 0.6, depth);
    for (const [from, to] of [[minZ, doorZ - 2.5], [doorZ + 2.5, maxZ]]) { const d = to - from; this.boxAt(0.6, H, d, wall, maxX, gy + H / 2, (from + to) / 2); this.col(maxX, (from + to) / 2, 0.6, d); }
    this.boxAt(0.6, 1.1, 5, 0x9a94aa, maxX, gy + H - 0.55, doorZ); // linteau au-dessus de la porte
    // Enseigne et bandeau de façade
    this.sign(x, z, width, depth, [1, 0], 'OUVERT', 0xff3d9a, w?.glow ?? 0.6, gy);
    // Toit (objet vivant masqué quand on entre)
    const roof = new THREE.Mesh(new THREE.BoxGeometry(width + 0.8, 0.5, depth + 0.8), this.material(0x6a6676, { roughness: 0.9 }));
    roof.position.set(x, gy + H + 0.1, z); roof.castShadow = true; this.live.add(roof);
    this.roofs.push({ mesh: roof, room: site.room });
    // Comptoirs / présentoirs (servent au braquage "casse de vitrines")
    const cases = [];
    for (const [dx, dz, cw] of [[-6, 4, 5], [4, 5, 4], [-9, -3, 3], [9, -3, 3]]) {
      this.boxAt(cw, 1.5, 1.4, 0x6b4a34, x + dx, gy + 0.75, z + dz); this.col(x + dx, z + dz, cw, 1.4);
      const glass = this.mesh(new THREE.BoxGeometry(cw - 0.3, 0.5, 1.1), 0x9fd8ff, x + dx, gy + 1.75, z + dz, { transparent: true, opacity: 0.5, metalness: 0.6, roughness: 0.1, live: true });
      cases.push(glass);
    }
    const [vx, vz] = site.vault;
    this.boxAt(3, 3, 2, 0x8d93a8, vx, gy + 1.5, vz, { metalness: 0.8, roughness: 0.3 });
    this.col(vx, vz, 3, 2);
    const gem = this.mesh(new THREE.OctahedronGeometry(0.7), 0xffd23f, vx, gy + 2.3, vz, { emissive: 0xffd23f, emissiveIntensity: 0.8, live: true });
    const beacon = this.beacon(site.pos[0], site.pos[1], 0xffd23f);
    this.sites.push({ ...site, gy, gem, beacon, cases, looted: false });
  }

  // Boîte posée à une position absolue (y donné), + collider séparé si besoin
  boxAt(w, h, d, color, x, y, z, extra) { return this.box(w, h, d, color, x, y, z, extra); }
  col(x, z, w, d) { this.addCollider({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2 }); }

  // Colonne lumineuse visible de loin
  beacon(x, z, color, radius = 2.2) {
    const material = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, 110, 20, 1, true), material);
    mesh.position.set(x, 55, z); mesh.renderOrder = 2;
    this.live.add(mesh);
    return mesh;
  }

  buildSafehouse(h) {
    const [x, z] = h.pos, gy = groundY(x, z);
    this.put(new THREE.BoxGeometry(24, 0.08, 24), this.material(0x9a96a6, {}), x, gy + 0.04, z, false);
    const ring = new THREE.Mesh(new THREE.RingGeometry(h.r - 1.4, h.r, 40), new THREE.MeshBasicMaterial({ color: 0x3ee68a, transparent: true, opacity: 0.8, side: THREE.DoubleSide, fog: false }));
    ring.rotation.x = -Math.PI / 2; ring.position.set(x, gy + 0.15, z); this.live.add(ring);
    const beacon = this.beacon(x, z, 0x3ee68a, h.r * 0.45);
    this.marks.set(h.id, { beacon, ring, base: 0x3ee68a });
  }

  // Magasin : petit bâtiment éclairé avec enseigne + faisceau de couleur, où dépenser l'argent
  buildShop(shop, w) {
    const [x, z] = shop.pos, gy = groundY(x, z), col = new THREE.Color(shop.color).getHex();
    this.box(14, 6, 12, 0x2b2b38, x, gy + 3, z);                           // corps
    this.col(x, z, 14, 12);
    this.box(14.6, 0.6, 12.6, col, x, gy + 6.1, z, { emissive: col, emissiveIntensity: 1.4 });  // corniche néon
    this.box(14.4, 3.2, 12.4, 0x101018, x, gy + 1.7, z, { emissive: col, emissiveIntensity: 0.4, metalness: 0.4, roughness: 0.3 }); // vitrine
    this.box(3, 3, 0.4, 0x0a0a12, x, gy + 1.5, z + 6.1);                   // porte
    this.sign(x, z, 14, 12, [0, 1], shop.name.toUpperCase(), col, (w?.glow ?? 0.6) + 0.5, gy);
    const beacon = this.beacon(x, z, col, 2.4);
    beacon.material.opacity = 0.18;
    this.shops.push({ ...shop, beacon });
  }

  buildHeliport() {
    const { pos: [x, z], r } = SECOURS[0], gy = groundY(x, z);
    const pad = new THREE.Mesh(new THREE.BoxGeometry(36, 0.15, 36), new THREE.MeshStandardMaterial({ map: padTexture(), roughness: 0.8 }));
    pad.position.set(x, gy + 0.07, z); pad.receiveShadow = true; this.live.add(pad);
    const mat = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, flatShading: true, ...extra });
    const body = mat(0xff3d9a, { metalness: 0.4, roughness: 0.35 }), dark = mat(0x1b1b28), glass = mat(0x0b1322, { metalness: 0.9, roughness: 0.1 });
    const heli = new THREE.Group();
    const add = (geo, material, px, py, pz, group = heli) => { const m = new THREE.Mesh(geo, material); m.position.set(px, py, pz); m.castShadow = true; group.add(m); return m; };
    add(new THREE.SphereGeometry(1.6, 14, 10).scale(1, 0.9, 1.9), body, 0, 1.9, 0);
    add(new THREE.SphereGeometry(1.1, 12, 8).scale(1, 0.8, 1), glass, 0, 2.2, 2.0);
    add(new THREE.BoxGeometry(0.5, 0.6, 5.2), body, 0, 2.2, -4.3);
    add(new THREE.BoxGeometry(0.12, 1.5, 0.9), body, 0, 2.9, -6.6);
    for (const sx of [-1.15, 1.15]) {
      add(new THREE.BoxGeometry(0.16, 0.16, 4.6), dark, sx, 0.3, 0.3);
      for (const pz of [-0.8, 1.4]) add(new THREE.BoxGeometry(0.12, 1.1, 0.12), dark, sx * 0.95, 0.85, pz);
    }
    this.rotor = new THREE.Group(); this.rotor.position.set(0, 3.6, 0); heli.add(this.rotor);
    add(new THREE.BoxGeometry(0.4, 0.06, 11), dark, 0, 0, 0, this.rotor);
    add(new THREE.BoxGeometry(11, 0.06, 0.4), dark, 0, 0, 0, this.rotor);
    heli.position.set(x, gy + 0.15, z); heli.rotation.y = Math.PI / 5; this.live.add(heli);
    this.addCollider({ minX: x - 2, maxX: x + 2, minZ: z - 2, maxZ: z + 2 });
    this.marks.set('heli', { beacon: this.beacon(x, z, 0x29e7e0, r * 0.4), base: 0x29e7e0 });
  }

  buildDock() {
    const { pos: [x, z], r } = SECOURS[1];
    this.put(new THREE.BoxGeometry(64, 0.5, 18), this.material(0x8c6a4f, {}), x + 8, -0.1, z, false);
    for (let i = 0; i < 8; i++) for (const sz of [-8.5, 8.5]) this.box(0.5, 2.2, 0.5, 0x5b4636, x - 22 + i * 8, -0.9, z + sz);
    this.boat = new THREE.Group();
    const hull = new THREE.Shape();
    hull.moveTo(-3.6, 0); hull.lineTo(2.2, 0); hull.quadraticCurveTo(4.4, 0.1, 5.2, 0.9); hull.lineTo(-3.6, 0.9); hull.closePath();
    const hullGeo = new THREE.ExtrudeGeometry(hull, { depth: 2.2, bevelEnabled: true, bevelSize: 0.2, bevelThickness: 0.2, bevelSegments: 3 });
    hullGeo.translate(0, 0, -1.1);
    const paint = new THREE.MeshStandardMaterial({ color: 0xf4f4f6, metalness: 0.3, roughness: 0.3 });
    const add = (geo, material, px, py, pz) => { const m = new THREE.Mesh(geo, material); m.position.set(px, py, pz); m.castShadow = true; this.boat.add(m); return m; };
    add(hullGeo, paint, 0, 0, 0);
    add(new THREE.BoxGeometry(5.4, 0.12, 0.5), new THREE.MeshStandardMaterial({ color: 0xff3d9a, emissive: 0xff3d9a, emissiveIntensity: 0.8 }), 0.2, 0.75, 1.25);
    add(new THREE.BoxGeometry(2, 0.9, 1.7), new THREE.MeshPhysicalMaterial({ color: 0x0b1322, metalness: 0.9, roughness: 0.06 }), 0.3, 1.5, 0);
    add(new THREE.BoxGeometry(0.8, 0.5, 1.6), new THREE.MeshStandardMaterial({ color: 0x1b1b28 }), -3.4, 0.9, 0);
    this.boat.position.set(x + 14, 0.1, z + 9.4); this.boat.rotation.y = Math.PI / 2; this.live.add(this.boat);
    this.marks.set('boat', { beacon: this.beacon(x, z, 0x29e7e0, r * 0.4), base: 0x29e7e0 });
  }

  buildBoundary() {
    const { minX, maxX, minZ, maxZ } = BOUNDS, t = 6;
    for (const c of [
      { minX: minX - t, maxX: minX, minZ: minZ - t, maxZ: maxZ + t }, { minX: maxX, maxX: maxX + t, minZ: minZ - t, maxZ: maxZ + t },
      { minX, maxX, minZ: minZ - t, maxZ: minZ }, { minX, maxX, minZ: maxZ, maxZ: maxZ + t },
    ]) this.addCollider(c);
  }

  // ----- palmiers : un InstancedMesh (tronc) + un (feuillage) par zone -----
  palm(x, z, rand) {
    if (this.reserved(x, z, 1, 1)) return;
    this.palms.push({ x, z, y: groundY(x, z), yaw: rand() * Math.PI * 2, scale: 0.8 + rand() * 0.5 });
    this.addCollider({ minX: x - 0.4, maxX: x + 0.4, minZ: z - 0.4, maxZ: z + 0.4 });
  }

  buildPalms(rand) {
    if (!this.palms.length) return;
    const trunk = new THREE.CylinderGeometry(0.2, 0.36, 7, 8, 10).translate(0, 3.5, 0);
    const tp = trunk.attributes.position;
    for (let i = 0; i < tp.count; i++) { const t = tp.getY(i) / 7; tp.setX(i, tp.getX(i) + 0.9 * t * t); }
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
    const top = new THREE.Matrix4().makeTranslation(0.9, 7, 0), up = new THREE.Vector3(0, 1, 0);
    const byChunk = new Map();
    for (const palm of this.palms) {
      const zone = this.chunk(palm.x, palm.z);
      if (!byChunk.has(zone)) byChunk.set(zone, []);
      byChunk.get(zone).push(palm);
    }
    for (const [zone, list] of byChunk) {
      const trunks = new THREE.InstancedMesh(trunk, bark, list.length), crowns = new THREE.InstancedMesh(crown, leaf, list.length);
      list.forEach(({ x, y, z, yaw, scale }, i) => {
        const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(up, yaw), new THREE.Vector3(scale, scale, scale));
        trunks.setMatrixAt(i, m); crowns.setMatrixAt(i, m.clone().multiply(top));
      });
      for (const m of [trunks, crowns]) { m.castShadow = true; m.computeBoundingSphere(); zone.add(m); }
    }
  }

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

  // ----- état des repères -----
  setBurned(id, burned = true) {
    const mark = this.marks.get(id);
    if (!mark) return;
    const color = burned ? 0xff3355 : mark.base;
    mark.beacon.material.color.setHex(color); mark.ring?.material.color.setHex(color);
  }
  markLooted(id) {
    const site = this.sites.find(s => s.id === id);
    if (site) { site.looted = true; site.gem.visible = false; site.beacon.visible = false; }
  }
  setTarget(id) { this.targetId = id; }

  // focus : position suivie par la caméra
  update(dt, time, focus) {
    if (!this.sun) return;
    this.sky.position.copy(focus);
    this.sun.position.copy(focus).add(this.sunOffset);
    this.sun.target.position.copy(focus);
    const cull = this.cullDist ?? 420;
    for (const zone of this.chunks.values()) {
      const c = zone.userData.center;
      zone.visible = Math.hypot(c.x - focus.x, c.z - focus.z) < cull;
    }
    // Toit masqué quand on est dans le commerce (ou juste devant la porte), pour voir l'intérieur
    for (const { mesh, room } of this.roofs) {
      const inside = focus.x > room.minX - 4 && focus.x < room.maxX + 6 && focus.z > room.minZ - 4 && focus.z < room.maxZ + 4;
      mesh.visible = !inside;
    }
    for (const site of this.sites) {
      site.gem.rotation.y = time * 2;
      const lit = site.id === this.targetId;
      site.beacon.material.opacity = ((lit ? 0.38 : 0.2) + Math.sin(time * 3) * 0.04) * this.fade(site.beacon, focus);
      site.beacon.scale.set(lit ? 1.5 : 1, 1, lit ? 1.5 : 1);
    }
    for (const mark of this.marks.values()) mark.beacon.material.opacity = (0.2 + Math.sin(time * 3 + 1) * 0.05) * this.fade(mark.beacon, focus);
    if (this.rotor) this.rotor.rotation.y = time * 9;
    if (this.boat) this.boat.position.y = 0.1 + Math.sin(time * 1.6) * 0.08;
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

  // Le faisceau s'estompe quand on s'en approche pour ne pas voiler l'écran
  fade(beacon, focus) {
    const d = Math.hypot(beacon.position.x - focus.x, beacon.position.z - focus.z);
    return Math.max(0.06, Math.min(1, (d - 10) / 35));
  }

  setShadows(on, size = 2048) {
    this.shadows = on;
    if (!this.sun) return;
    this.sun.castShadow = on;
    if (on && this.sun.shadow.mapSize.x !== size) {
      this.sun.shadow.mapSize.set(size, size);
      this.sun.shadow.map?.dispose(); this.sun.shadow.map = null; // force la reconstruction
    }
  }
}
