import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';

// Modèles animés (voir CREDITS.md). Pour en changer, remplace le fichier ou l'entrée ici :
// le rig doit contenir des animations nommées idle, walk et run (insensible à la casse).
const SOURCES = { mannequin: 'assets/models/Xbot.glb', mannequinLite: 'assets/models/Xbot_lite.glb', soldier: 'assets/models/Soldier.glb' };
const HEIGHT = 2.1; // taille à l'écran, un peu exagérée pour rester lisible en vue de dessus
const loaded = {};

export async function loadModels() {
  const loader = new GLTFLoader();
  await Promise.all(Object.entries(SOURCES).map(async ([key, url]) => {
    try { loaded[key] = await loader.loadAsync(url); }
    catch (error) { console.warn('Modèle indisponible, repli sur la version simple :', url, error); }
  }));
}

// Renvoie null si le modèle n'a pas pu être chargé : l'appelant dessine alors des blocs
export function createRig(kind, tint) {
  const gltf = loaded[kind];
  if (!gltf) return null;
  const object = clone(gltf.scene);
  object.traverse(o => {
    if (!o.isMesh) return;
    o.castShadow = true; o.frustumCulled = false; // les maillages animés sortent de leur boîte
    o.material = o.material.clone();
    if (tint == null) return;
    // Mannequin : surface teintée, articulations sombres
    if (/joint/i.test(o.material.name)) o.material.color.set(0x1d1a33);
    else { o.material.color.set(tint); o.material.metalness = 0.15; o.material.roughness = 0.45; }
  });
  // Mesure de la taille réelle (pose de repos) : Box3.setFromObject se trompe sur certains rigs animés
  object.updateMatrixWorld(true);
  const box = new THREE.Box3();
  object.traverse(o => {
    if (!o.isMesh) return;
    if (o.isSkinnedMesh) { o.skeleton.update(); o.computeBoundingBox(); box.union(o.boundingBox.clone().applyMatrix4(o.matrixWorld)); }
    else box.expandByObject(o);
  });
  const scale = HEIGHT / (box.max.y - box.min.y);
  object.scale.setScalar(scale);
  object.position.y = -box.min.y * scale;

  const mixer = new THREE.AnimationMixer(object), actions = {};
  for (const clip of gltf.animations) actions[clip.name.toLowerCase()] = mixer.clipAction(clip);
  const rig = { object, mixer, actions, current: null };
  play(rig, 'idle');
  return rig;
}

// Fondu enchaîné entre deux animations
export function play(rig, name) {
  const next = rig.actions[name];
  if (!next || rig.current === name) return;
  next.reset().fadeIn(0.2).play();
  rig.actions[rig.current]?.fadeOut(0.2);
  rig.current = name;
}
