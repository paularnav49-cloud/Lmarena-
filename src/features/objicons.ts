import * as THREE from 'three';
import { buildToolModel, propMaterials } from './toolmodels';
import { buildPetModel } from './pets3d';
import { decorMaterials } from './decor';
import type { SkillSlot } from '../types';

/**
 * Batch 18 §8: inventory icons rendered from the real 3D objects.
 *
 * One offscreen WebGLRenderer draws each object once at 128 px into a data URL, then the result is
 * cached in memory and (best effort) in localStorage under a versioned key. Nothing is re-rendered per
 * frame, nothing is rendered during play, and if WebGL is missing — tests, SSR, very old devices — every
 * function returns '' and the caller falls back to the existing emoji. The icons therefore can never
 * break a screen, they only improve it.
 *
 * Decoration icons stay on the hand-drawn SVGs in `assets/decorations`: those are already object-specific
 * artwork, and the Bag only ever shows owned decorations, so there is nothing generic to replace there.
 */

const VERSION = 'b18.1';
const SIZE = 128;
const STORE_PREFIX = `hi.objicon.${VERSION}.`;
const memory = new Map<string, string>();
let renderer: THREE.WebGLRenderer | undefined;
let camera: THREE.PerspectiveCamera | undefined;
let scene: THREE.Scene | undefined;
let failed = false;

function ensureScene(): boolean {
  if (failed) return false;
  if (renderer && scene && camera) return true;
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    failed = true;
    return false;
  }
  try {
    const canvas = document.createElement('canvas');
    canvas.width = SIZE;
    canvas.height = SIZE;
    const probe = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true });
    probe.setPixelRatio(1);
    probe.setSize(SIZE, SIZE, false);
    probe.outputColorSpace = THREE.SRGBColorSpace;
    probe.toneMapping = THREE.ACESFilmicToneMapping;
    probe.toneMappingExposure = 1.15;
    probe.shadowMap.enabled = false;
    renderer = probe;
    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(30, 1, 0.05, 60);
    // A soft studio: key from the upper right, cool rim behind, sky/ground bounce for the shaded side.
    const key = new THREE.DirectionalLight(0xfff1dc, 2.6);
    key.position.set(2.4, 3.2, 2.6);
    const rim = new THREE.DirectionalLight(0xbfd9ff, 1.1);
    rim.position.set(-2.6, 1.4, -2.2);
    const fill = new THREE.HemisphereLight(0xffffff, 0x6b6458, 1.15);
    scene.add(key, rim, fill);
    return true;
  } catch {
    failed = true;
    renderer = undefined;
    scene = undefined;
    camera = undefined;
    return false;
  }
}

function readStore(key: string): string | undefined {
  try {
    return window.localStorage.getItem(STORE_PREFIX + key) ?? undefined;
  } catch {
    return undefined;
  }
}

function writeStore(key: string, value: string): void {
  try {
    const prefix = STORE_PREFIX;
    let stored = 0;
    for (let i = 0; i < window.localStorage.length; i += 1) {
      if (window.localStorage.key(i)?.startsWith(prefix)) stored += 1;
    }
    // The cap keeps a very old session from filling the 5 MB quota with thumbnails.
    if (stored > 180) return;
    window.localStorage.setItem(prefix + key, value);
  } catch {
    /* quota or private mode: memory cache still works */
  }
}

function frame(object: THREE.Object3D): void {
  if (!camera || !scene) return;
  const box = new THREE.Box3().setFromObject(object);
  const size = new THREE.Vector3();
  const centre = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(centre);
  const radius = Math.max(0.12, size.length() * 0.5);
  const distance = radius / Math.sin(THREE.MathUtils.degToRad(camera.fov * 0.5)) * 1.06;
  const direction = new THREE.Vector3(0.62, 0.52, 1).normalize();
  camera.position.copy(centre).addScaledVector(direction, distance);
  camera.near = Math.max(0.02, distance - radius * 3);
  camera.far = distance + radius * 6;
  camera.updateProjectionMatrix();
  camera.lookAt(centre);
}

function render(key: string, build: () => THREE.Object3D): string {
  const cached = memory.get(key);
  if (cached) return cached;
  const stored = readStore(key);
  if (stored) {
    memory.set(key, stored);
    return stored;
  }
  if (!ensureScene() || !renderer || !scene || !camera) return '';
  let object: THREE.Object3D | undefined;
  try {
    object = build();
    // Sit the object on the floor of its own bounding box so tall tools and flat stones both frame well.
    const box = new THREE.Box3().setFromObject(object);
    object.position.y -= box.min.y;
    scene.add(object);
    frame(object);
    renderer.render(scene, camera);
    const url = renderer.domElement.toDataURL('image/png');
    memory.set(key, url);
    writeStore(key, url);
    return url;
  } catch {
    return '';
  } finally {
    if (object) {
      scene.remove(object);
      object.traverse(child => {
        if (child instanceof THREE.Mesh) child.geometry.dispose();
      });
    }
  }
}

export function toolIcon(slot: SkillSlot, tier: 0 | 1 | 2): string {
  return render(`tool:${slot}:${tier}`, () => {
    const materials = propMaterials(256);
    const model = buildToolModel(slot, tier, materials);
    // A slight lean reads better as a 128 px thumbnail than a perfectly vertical shaft.
    model.rotation.z = -0.18;
    return model;
  });
}

export function petIcon(id: string): string {
  return render(`pet:${id}`, () => buildPetModel(id, 128));
}

type Kind = 'timber' | 'stone' | 'crystal' | 'wheat' | 'carrot' | 'pumpkin' | 'fish' | 'plank' | 'branch' | 'berry' | 'ore' | 'sandstone' | 'ice' | 'ingot' | 'shard' | 'seeds' | 'basket' | 'tonic';

const RESOURCE_KIND: Record<string, Kind> = {
  wood: 'timber', stone: 'stone', crystal: 'crystal', wheat: 'wheat', carrot: 'carrot', pumpkin: 'pumpkin', fish: 'fish',
  plank: 'plank', branch: 'branch', berry: 'berry', ore: 'ore', sandstone: 'sandstone', ice: 'ice', ingot: 'ingot', shard: 'shard'
};

function buildKind(kind: Kind): THREE.Object3D {
  const materials = decorMaterials(256, 0x639454);
  const prop = propMaterials(256);
  const group = new THREE.Group();
  const add = (geometry: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    group.add(mesh);
    return mesh;
  };
  switch (kind) {
    case 'timber':
      for (let i = 0; i < 3; i += 1) {
        const log = add(new THREE.CylinderGeometry(0.09, 0.1, 0.66, 9), prop.wood, (i - 1) * 0.17, 0.1 + (i % 2) * 0.13, 0);
        log.rotation.z = Math.PI / 2;
      }
      break;
    case 'plank':
      for (let i = 0; i < 3; i += 1) add(new THREE.BoxGeometry(0.7, 0.07, 0.26), prop.wood, 0, 0.04 + i * 0.08, 0).rotation.y = i * 0.12;
      break;
    case 'stone':
      add(new THREE.IcosahedronGeometry(0.3, 1), prop.stone, 0, 0.26, 0).scale.set(1, 0.82, 0.94);
      add(new THREE.IcosahedronGeometry(0.14, 0), prop.stone, 0.26, 0.11, 0.1);
      break;
    case 'sandstone':
      add(new THREE.BoxGeometry(0.52, 0.34, 0.44), materials.stone, 0, 0.17, 0).rotation.y = 0.3;
      add(new THREE.BoxGeometry(0.3, 0.2, 0.28), materials.stone, 0.08, 0.44, 0.03).rotation.y = -0.4;
      break;
    case 'ore':
      add(new THREE.IcosahedronGeometry(0.28, 0), materials.stone, 0, 0.24, 0);
      for (let i = 0; i < 4; i += 1) add(new THREE.OctahedronGeometry(0.08, 0), prop.metal, Math.cos(i * 1.6) * 0.2, 0.26 + i * 0.04, Math.sin(i * 1.6) * 0.2);
      break;
    case 'ingot':
      add(new THREE.BoxGeometry(0.5, 0.16, 0.26), prop.gold, 0, 0.08, 0).rotation.y = 0.1;
      add(new THREE.BoxGeometry(0.44, 0.15, 0.24), prop.gold, 0.02, 0.23, 0.02).rotation.y = -0.16;
      break;
    case 'crystal':
      for (let i = 0; i < 3; i += 1) {
        const shard = add(new THREE.OctahedronGeometry(0.16 - i * 0.03, 0), prop.crystal, (i - 1) * 0.16, 0.2 + i * 0.04, 0);
        shard.scale.set(0.8, 1.6, 0.8);
      }
      break;
    case 'shard':
      add(new THREE.OctahedronGeometry(0.22, 0), prop.crystal, 0, 0.26, 0).scale.set(0.7, 1.5, 0.7);
      break;
    case 'ice':
      add(new THREE.BoxGeometry(0.34, 0.36, 0.3), materials.glass, 0, 0.2, 0).rotation.y = 0.4;
      add(new THREE.BoxGeometry(0.2, 0.22, 0.18), materials.glass, 0.16, 0.34, -0.04).rotation.y = -0.3;
      break;
    case 'wheat':
      for (let i = 0; i < 4; i += 1) {
        const stalk = add(new THREE.CylinderGeometry(0.014, 0.018, 0.62, 5), materials.leaves, (i - 1.5) * 0.06, 0.32, 0);
        stalk.rotation.z = (i - 1.5) * 0.08;
        add(new THREE.ConeGeometry(0.055, 0.2, 6), prop.gold, (i - 1.5) * 0.09, 0.6, 0);
      }
      break;
    case 'carrot':
      add(new THREE.ConeGeometry(0.1, 0.44, 8), prop.ceramic, 0, 0.24, 0).rotation.x = Math.PI;
      for (let i = 0; i < 3; i += 1) {
        const leaf = add(new THREE.ConeGeometry(0.05, 0.26, 5), materials.leaves, (i - 1) * 0.07, 0.56, 0);
        leaf.rotation.z = (i - 1) * 0.4;
      }
      break;
    case 'pumpkin':
      add(new THREE.SphereGeometry(0.28, 14, 10), materials.gold, 0, 0.26, 0).scale.set(1, 0.8, 1);
      add(new THREE.CylinderGeometry(0.04, 0.05, 0.14, 6), materials.wood, 0, 0.5, 0);
      break;
    case 'berry':
      for (let i = 0; i < 5; i += 1) add(new THREE.IcosahedronGeometry(0.08, 1), prop.leather, Math.cos(i * 1.7) * 0.16, 0.14 + (i % 2) * 0.12, Math.sin(i * 1.7) * 0.16);
      break;
    case 'branch':
      for (let i = 0; i < 3; i += 1) {
        const stick = add(new THREE.CylinderGeometry(0.022, 0.03, 0.6, 5), prop.wood, (i - 1) * 0.1, 0.2, 0);
        stick.rotation.z = Math.PI / 2.6 + (i - 1) * 0.2;
      }
      break;
    case 'fish':
      add(new THREE.SphereGeometry(0.22, 12, 8), materials.glass, 0, 0.24, 0).scale.set(1.5, 0.7, 0.55);
      add(new THREE.ConeGeometry(0.14, 0.2, 4), materials.glass, 0.34, 0.24, 0).rotation.z = -Math.PI / 2;
      break;
    case 'seeds':
      add(new THREE.BoxGeometry(0.34, 0.42, 0.12), materials.cloth, 0, 0.22, 0);
      add(new THREE.IcosahedronGeometry(0.07, 0), prop.gold, 0.06, 0.36, 0.08);
      break;
    case 'basket':
      add(new THREE.CylinderGeometry(0.26, 0.2, 0.28, 12), materials.wood, 0, 0.16, 0);
      add(new THREE.TorusGeometry(0.26, 0.025, 6, 14, Math.PI), materials.wood, 0, 0.3, 0);
      break;
    case 'tonic':
      add(new THREE.CylinderGeometry(0.1, 0.12, 0.34, 10), materials.glass, 0, 0.19, 0);
      add(new THREE.CylinderGeometry(0.045, 0.05, 0.12, 8), materials.wood, 0, 0.4, 0);
      break;
    default:
      add(new THREE.IcosahedronGeometry(0.24, 1), prop.stone, 0, 0.2, 0);
  }
  return group;
}

export function resourceIcon(id: string): string {
  const kind = RESOURCE_KIND[id];
  if (!kind) return '';
  return render(`resource:${kind}`, () => buildKind(kind));
}

export function consumableIcon(id: string): string {
  if (id.startsWith('seed-')) return render('consumable:seeds', () => buildKind('seeds'));
  if (id === 'basket-charge') return render('consumable:basket', () => buildKind('basket'));
  if (id === 'tonic' || id === 'energy-tonic') return render('consumable:tonic', () => buildKind('tonic'));
  return '';
}

/** Diagnostics for the smoke tests: how many thumbnails are cached right now. */
export function objectIconCount(): number {
  return memory.size;
}

export function disposeObjectIcons(): void {
  if (renderer) renderer.dispose();
  renderer = undefined;
  scene = undefined;
  camera = undefined;
  memory.clear();
  failed = false;
}
