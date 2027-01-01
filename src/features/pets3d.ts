import * as THREE from 'three';
import { materialMaps } from './textures';

/**
 * Batch 18 §9: pet models with species-appropriate surfaces.
 *
 * Still the same silhouette family and the same motion rig from Batch 17 (no skeletons, no skinning,
 * no fur shells — those belong to the character batch). What changes is the material work: fur, shell
 * and scale map sets, a lit belly, a muzzle, a nose, glossy eyes, inner ears, and species accents
 * (turtle shell plate, dragon horns and glow). Every material is cached per texture tier and shared
 * across all pets, so seven companions add a handful of materials, not seven sets.
 */

export interface PetMaterials {
  fur: THREE.MeshStandardMaterial;
  belly: THREE.MeshStandardMaterial;
  muzzle: THREE.MeshStandardMaterial;
  dark: THREE.MeshStandardMaterial;
  eye: THREE.MeshStandardMaterial;
  inner: THREE.MeshStandardMaterial;
  shell?: THREE.MeshStandardMaterial;
  scales?: THREE.MeshStandardMaterial;
  glow?: THREE.MeshStandardMaterial;
}

const SPECIES: Record<string, { fur: number; belly: number; inner: number; accents: 'none' | 'shell' | 'scales' | 'glow' }> = {
  dog: { fur: 0xb97843, belly: 0xe6cba8, inner: 0xc98d7c, accents: 'none' },
  cat: { fur: 0x8f8d96, belly: 0xe4e1d8, inner: 0xd39a9a, accents: 'none' },
  rabbit: { fur: 0xe2ddd4, belly: 0xfff7ee, inner: 0xe0a9ae, accents: 'none' },
  fox: { fur: 0xc87537, belly: 0xf2e3cf, inner: 0xc98d7c, accents: 'none' },
  panda: { fur: 0xf1f0e9, belly: 0xffffff, inner: 0xd8c6c0, accents: 'none' },
  turtle: { fur: 0x648c59, belly: 0xd6cfa5, inner: 0x9fb98c, accents: 'shell' },
  'baby-dragon': { fur: 0x8a6cd0, belly: 0xd9cdf4, inner: 0xb9a3ef, accents: 'glow' }
};

const cache = new Map<number, Map<string, PetMaterials>>();
const materialCache = new Map<string, THREE.Material>();

const standard = (kind: Parameters<typeof materialMaps>[0], colour: number, size: number, roughness: number, metalness = 0): THREE.MeshStandardMaterial => {
  const key = `${kind}-${colour}-${size}-${roughness}-${metalness}`;
  const hit = materialCache.get(key);
  if (hit) return hit as THREE.MeshStandardMaterial;
  const maps = materialMaps(kind, size, 1);
  const material = new THREE.MeshStandardMaterial({ color: colour, roughness, metalness });
  if (maps) {
    material.map = maps.albedo;
    material.normalMap = maps.normal;
    material.normalScale.set(0.9, 0.9);
    material.roughnessMap = maps.roughness;
    if (maps.metalness && metalness > 0.01) material.metalnessMap = maps.metalness;
  }
  materialCache.set(key, material);
  return material;
};

export function petMaterials(id: string, texSize: number): PetMaterials {
  const species = SPECIES[id] ?? SPECIES.dog;
  const byId = cache.get(texSize) ?? new Map<string, PetMaterials>();
  const hit = byId.get(id);
  if (hit) return hit;
  const materials: PetMaterials = {
    fur: standard('fur', species.fur, texSize, 0.88),
    belly: standard('fur', species.belly, texSize, 0.92),
    muzzle: standard('fur', 0xf0e4d4, texSize, 0.85),
    dark: standard('leather', 0x3d2b21, texSize, 0.8),
    eye: new THREE.MeshStandardMaterial({ color: 0x14181c, roughness: 0.12, metalness: 0.05, envMapIntensity: 1.4 }),
    inner: standard('fur', species.inner, texSize, 0.9)
  };
  if (species.accents === 'shell') materials.shell = standard('shell', 0x7c8a5c, texSize, 0.5, 0.05);
  if (species.accents === 'glow') {
    const maps = materialMaps('scales', texSize, 1);
    const glow = new THREE.MeshStandardMaterial({ color: 0x9d7fe6, roughness: 0.42, metalness: 0.28, emissive: new THREE.Color(0x5b3fa0), emissiveIntensity: 0.35 });
    if (maps) {
      glow.map = maps.albedo;
      glow.normalMap = maps.normal;
      glow.roughnessMap = maps.roughness;
    }
    materials.scales = glow;
  }
  byId.set(id, materials);
  cache.set(texSize, byId);
  return materials;
}

const sphere = (radius: number, material: THREE.Material, widthSegments = 14, heightSegments = 10): THREE.Mesh => {
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, widthSegments, heightSegments), material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
};

/**
 * One pet, standing on y = 0 facing +Z. Same proportions as the Batch 17 model so the roaming motion,
 * the placement preview and the collision radius still line up.
 */
export interface PetParts {
  legs: { mesh: THREE.Mesh; back: number; side: number }[];
  ears: THREE.Mesh[];
  tail?: THREE.Mesh;
  head?: THREE.Mesh;
  body?: THREE.Mesh;
  /** Species locomotion: rabbits hop, turtles waddle, the rest trot. */
  gait: 'hop' | 'waddle' | 'trot';
  clock: number;
  stride: number;
}

export function buildPetModel(id: string, texSize = 256): THREE.Group {
  const materials = petMaterials(id, texSize);
  const group = new THREE.Group();
  group.name = `pet-${id}`;
  group.userData.petId = id;

  const parts: PetParts = { legs: [], ears: [], gait: id === 'rabbit' ? 'hop' : id === 'turtle' ? 'waddle' : 'trot', clock: 0, stride: 0 };
  const body = sphere(0.29, materials.fur);
  body.scale.set(1, 0.8, 1.3);
  body.position.y = 0.37;
  group.add(body);

  // Lit belly patch: a slightly smaller sphere pushed forward and down, so the underside reads warm.
  const belly = sphere(0.24, materials.belly, 12, 9);
  belly.scale.set(0.86, 0.62, 1.05);
  belly.position.set(0, 0.3, 0.07);
  group.add(belly);

  // A light chest bib lifts the head off the body, which is what made dark features disappear.
  const bib = sphere(0.15, materials.belly, 12, 9);
  bib.scale.set(0.9, 0.85, 0.5);
  bib.position.set(0, 0.5, 0.29);
  group.add(bib);

  const head = sphere(0.22, materials.fur);
  head.position.set(0, 0.63, 0.28);
  group.add(head);
  parts.head = head;
  parts.body = body;

  const muzzle = sphere(0.11, materials.muzzle, 10, 8);
  const longSnout = id === 'dog' || id === 'wolf' || id === 'fox';
  muzzle.scale.set(longSnout ? 0.9 : 1.05, longSnout ? 0.72 : 0.85, longSnout ? 1.5 : 1.05);
  muzzle.position.set(0, longSnout ? 0.585 : 0.57, longSnout ? 0.5 : 0.44);
  group.add(muzzle);

  const nose = sphere(0.035, materials.dark, 8, 6);
  nose.position.set(0, 0.6, 0.53);
  group.add(nose);

  // Batch 23 §11: species read. Eyes get white sclera around a big dark pupil, and the ears take a
  // shape from the species — floppy for a dog, round for a bear, pointed for a cat, tall for a rabbit.
  // A brown companion should never be "dog or bear, unclear".
  const earStyle: 'floppy' | 'round' | 'pointed' | 'tall' =
    id === 'rabbit' ? 'tall' : id === 'cat' ? 'pointed' : id === 'bear' || id === 'panda' ? 'round' : id === 'baby-dragon' ? 'pointed' : 'floppy';
  for (const side of [-1, 1]) {
    const sclera = sphere(0.055, materials.belly, 10, 8);
    sclera.scale.set(1, 1.1, 0.6);
    sclera.position.set(side * 0.095, 0.69, 0.43);
    group.add(sclera);
    const eye = sphere(0.036, materials.eye, 10, 8);
    eye.position.set(side * 0.095, 0.688, 0.46);
    group.add(eye);
    // A tiny catchlight makes the eye read as wet without any extra lighting.
    const catchlight = sphere(0.012, materials.belly, 6, 4);
    catchlight.position.set(side * 0.108, 0.702, 0.478);
    group.add(catchlight);

    let ear: THREE.Mesh;
    if (earStyle === 'round') {
      ear = sphere(0.085, materials.fur, 10, 8);
      ear.scale.set(1, 0.9, 0.55);
      ear.position.set(side * 0.15, 0.86, 0.26);
    } else if (earStyle === 'floppy') {
      ear = sphere(0.075, materials.fur, 10, 8);
      ear.scale.set(0.7, 1.35, 0.4);
      ear.position.set(side * 0.19, 0.72, 0.25);
      ear.rotation.z = side * 0.42;
    } else {
      ear = new THREE.Mesh(new THREE.ConeGeometry(earStyle === 'tall' ? 0.075 : 0.062, earStyle === 'tall' ? 0.34 : 0.18, 7), materials.fur);
      ear.position.set(side * 0.14, earStyle === 'tall' ? 0.9 : 0.88, 0.27);
    }
    ear.castShadow = true;
    group.add(ear);
    parts.ears.push(ear);
    if (earStyle !== 'floppy') {
      const inner = new THREE.Mesh(new THREE.ConeGeometry(earStyle === 'tall' ? 0.045 : 0.032, earStyle === 'tall' ? 0.24 : 0.1, 6), materials.inner);
      inner.position.set(side * 0.14, earStyle === 'tall' ? 0.89 : 0.875, earStyle === 'round' ? 0.33 : 0.3);
      group.add(inner);
    }

    for (const back of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.07, 0.24, 8), materials.fur);
      leg.position.set(side * 0.17, 0.13, back * 0.22);
      leg.castShadow = true;
      // The pivot is the hip, so a rotation swings the whole leg instead of spinning it in place.
      leg.geometry.translate(0, -0.12, 0);
      leg.position.y = 0.24;
      group.add(leg);
      // Batch 23 §11: a paw at the bottom of each leg, so the animal visibly stands on the ground and
      // the paw swings with the stride instead of hovering under it.
      const paw = sphere(0.068, materials.belly, 9, 7);
      paw.scale.set(1, 0.7, 1.15);
      paw.position.y = -0.245;
      leg.add(paw);
      parts.legs.push({ mesh: leg, back, side });
    }
  }

  const tail = sphere(0.09, materials.dark, 10, 8);
  tail.position.set(0, 0.42, -0.36);
  group.add(tail);
  parts.tail = tail;

  if (id === 'turtle' && materials.shell) {
    const shell = sphere(0.3, materials.shell, 16, 12);
    shell.scale.set(1.05, 0.62, 1.25);
    shell.position.set(0, 0.45, -0.02);
    group.add(shell);
  }
  if (id === 'baby-dragon' && materials.scales) {
    for (const side of [-1, 1]) {
      const horn = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.16, 6), materials.scales);
      horn.position.set(side * 0.1, 0.84, 0.26);
      horn.rotation.z = side * 0.35;
      group.add(horn);
    }
    for (let spike = 0; spike < 3; spike += 1) {
      const fin = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.12, 5), materials.scales);
      fin.position.set(0, 0.55 - spike * 0.02, -0.1 - spike * 0.12);
      fin.rotation.x = -0.5;
      group.add(fin);
    }
  }

  group.userData.petParts = parts;
  return group;
}

/**
 * Batch 19 §7: species-specific locomotion. Legs swing in a gait pattern, the body bobs with the
 * stride, the head counter-bobs and the tail and ears carry secondary motion. `speed` comes from the
 * actual world movement of the pet, so the stride tempo matches the distance travelled and the paws
 * do not slide.
 */
export function animatePetModel(group: THREE.Group, dt: number, speed: number, airborne = 0): void {
  const parts = group.userData.petParts as PetParts | undefined;
  if (!parts) return;
  parts.clock += dt;
  const moving = speed > 0.05;
  // Stride frequency is proportional to speed: no constant-tempo march while gliding along.
  parts.stride += moving ? speed * dt * 4.2 : 0;
  const phase = parts.stride;
  // Batch 20 §8: the swing follows the actual speed, so an amble is small and a gallop is big. A
  // galloping animal also bounces twice per stride and stretches its body slightly forward.
  const swing = moving ? Math.min(1, speed / 2.4) : 0;
  const gallop = Math.min(1, Math.max(0, (speed - 2.4) / 2.6));
  const bob = Math.sin(phase * 2) * (0.018 + gallop * 0.03) * swing + Math.abs(airborne) * 0.05;
  if (parts.body) parts.body.position.y = 0.37 + bob;
  if (parts.head) {
    parts.head.position.y = 0.63 + bob * 0.7;
    parts.head.rotation.x = Math.sin(phase * 2 + 0.6) * 0.05 * swing + Math.sin(parts.clock * 0.9) * 0.02;
  }
  for (const leg of parts.legs) {
    const offset = leg.back * Math.PI + (leg.side > 0 ? 0 : Math.PI);
    if (parts.gait === 'hop') {
      // Both hind legs push together; front legs reach together. A rabbit never trots.
      const hop = Math.sin(phase * 2);
      leg.mesh.rotation.x = (leg.back > 0 ? hop : -hop * 0.6) * 0.5 * swing;
    } else if (parts.gait === 'waddle') {
      leg.mesh.rotation.x = Math.sin(phase + offset) * 0.24 * swing;
      leg.mesh.rotation.z = Math.sin(phase + offset) * 0.06 * swing * Math.sign(leg.side);
    } else {
      leg.mesh.rotation.x = Math.sin(phase + offset) * (0.55 + gallop * 0.35) * swing;
    }
    leg.mesh.rotation.z *= 0.9;
  }
  if (parts.tail) {
    parts.tail.position.y = 0.42 + Math.sin(phase * 2 - 0.5) * 0.012 * swing;
    // Dogs and foxes wag fast, cats swish slowly, dragons lash.
    const rate = parts.gait === 'waddle' ? 1.2 : 4.2;
    parts.tail.rotation.y = Math.sin(parts.clock * rate) * (0.28 + swing * 0.22);
    parts.tail.rotation.x = -0.15 + Math.sin(parts.clock * rate * 0.6) * 0.12;
  }
  for (let i = 0; i < parts.ears.length; i += 1) {
    const ear = parts.ears[i];
    ear.rotation.z = (i === 0 ? -1 : 1) * (0.04 + Math.sin(parts.clock * 1.7 + i) * 0.05) + Math.sin(phase * 2) * 0.05 * swing;
  }
}

export function disposePetMaterials(): void {
  materialCache.forEach(material => material.dispose());
  materialCache.clear();
  cache.clear();
}
