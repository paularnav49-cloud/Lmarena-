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
export function buildPetModel(id: string, texSize = 256): THREE.Group {
  const materials = petMaterials(id, texSize);
  const group = new THREE.Group();
  group.name = `pet-${id}`;
  group.userData.petId = id;

  const body = sphere(0.29, materials.fur);
  body.scale.set(1, 0.8, 1.3);
  body.position.y = 0.37;
  group.add(body);

  // Lit belly patch: a slightly smaller sphere pushed forward and down, so the underside reads warm.
  const belly = sphere(0.24, materials.belly, 12, 9);
  belly.scale.set(0.86, 0.62, 1.05);
  belly.position.set(0, 0.3, 0.07);
  group.add(belly);

  const head = sphere(0.22, materials.fur);
  head.position.set(0, 0.63, 0.28);
  group.add(head);

  const muzzle = sphere(0.11, materials.muzzle, 10, 8);
  muzzle.scale.set(1, 0.8, 1.15);
  muzzle.position.set(0, 0.57, 0.44);
  group.add(muzzle);

  const nose = sphere(0.035, materials.dark, 8, 6);
  nose.position.set(0, 0.6, 0.53);
  group.add(nose);

  for (const side of [-1, 1]) {
    const eye = sphere(0.042, materials.eye, 10, 8);
    eye.position.set(side * 0.095, 0.69, 0.44);
    group.add(eye);
    // A tiny catchlight makes the eye read as wet without any extra lighting.
    const catchlight = sphere(0.014, materials.belly, 6, 4);
    catchlight.position.set(side * 0.11, 0.705, 0.47);
    group.add(catchlight);

    const ear = new THREE.Mesh(new THREE.ConeGeometry(id === 'rabbit' ? 0.075 : 0.065, id === 'rabbit' ? 0.34 : 0.16, 7), materials.fur);
    ear.position.set(side * 0.14, id === 'rabbit' ? 0.9 : 0.88, 0.27);
    ear.castShadow = true;
    group.add(ear);
    const inner = new THREE.Mesh(new THREE.ConeGeometry(id === 'rabbit' ? 0.045 : 0.035, id === 'rabbit' ? 0.24 : 0.1, 6), materials.inner);
    inner.position.set(side * 0.14, id === 'rabbit' ? 0.89 : 0.875, 0.3);
    group.add(inner);

    for (const back of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.07, 0.24, 8), materials.fur);
      leg.position.set(side * 0.17, 0.13, back * 0.22);
      leg.castShadow = true;
      group.add(leg);
    }
  }

  const tail = sphere(0.09, materials.dark, 10, 8);
  tail.position.set(0, 0.42, -0.36);
  group.add(tail);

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

  return group;
}

export function disposePetMaterials(): void {
  materialCache.forEach(material => material.dispose());
  materialCache.clear();
  cache.clear();
}
