import * as THREE from 'three';
import type { SkillSlot } from '../types';
import { materialMaps, surfaceMaterial } from './textures';

/**
 * Batch 17 section 5: real geometry for tools and shelf merchandise. These are the same shapes the
 * inventory icons describe, built once per material set and reused for every instance: an axe is a
 * haft, a wedge blade and a binding; a fishing rod is a tapered pole, a reel and a line.
 *
 * Everything is procedural and offline. No paid assets, no external services.
 */

export interface PropMaterials {
  wood: THREE.MeshStandardMaterial;
  metal: THREE.MeshStandardMaterial;
  iron: THREE.MeshStandardMaterial;
  stone: THREE.MeshStandardMaterial;
  crystal: THREE.MeshPhysicalMaterial;
  cloth: THREE.MeshStandardMaterial;
  leather: THREE.MeshStandardMaterial;
  ceramic: THREE.MeshStandardMaterial;
  glass: THREE.MeshPhysicalMaterial;
  gold: THREE.MeshStandardMaterial;
}

let cached: { size: number; materials: PropMaterials } | undefined;

/** Shared prop materials, keyed by texture tier so a quality change rebuilds them at the new size. */
export function propMaterials(texSize: number): PropMaterials {
  if (cached && cached.size === texSize) return cached.materials;
  // Batch 18 §7: the tool palette now carries real map sets instead of flat colours. Wood grain runs
  // along the handle (the cylinder's V axis), steel shows forged wear, leather and cloth get weave.
  const crystal = new THREE.MeshPhysicalMaterial({ color: 0xa98ef0, roughness: 0.16, metalness: 0.04, clearcoat: 0.9, clearcoatRoughness: 0.08, envMapIntensity: 1.6, transparent: true, opacity: 0.92 });
  const crystalMaps = materialMaps('crystal', texSize, 1);
  if (crystalMaps) {
    crystal.normalMap = crystalMaps.normal;
    crystal.normalScale.set(0.5, 0.5);
    if (crystalMaps.emissive) crystal.emissiveMap = crystalMaps.emissive;
    crystal.emissive = new THREE.Color(0x4a2f8a);
    crystal.emissiveIntensity = 0.55;
  }
  const materials: PropMaterials = {
    wood: surfaceMaterial({ kind: 'wood', color: 0x9a7248, roughness: 0.76, metalness: 0.02, repeat: 2, size: texSize, bump: 0.035 }),
    metal: surfaceMaterial({ kind: 'steel', color: 0xbfc4c9, roughness: 0.34, metalness: 0.78, repeat: 1, size: texSize, bump: 0.02 }),
    iron: surfaceMaterial({ kind: 'iron', color: 0x5f666d, roughness: 0.5, metalness: 0.68, repeat: 1, size: texSize, bump: 0.03 }),
    stone: surfaceMaterial({ kind: 'rock', color: 0x9fa094, roughness: 0.85, repeat: 2, size: texSize, bump: 0.045 }),
    crystal,
    cloth: surfaceMaterial({ kind: 'fabric', color: 0xc9b48a, roughness: 0.95, repeat: 3, size: texSize, bump: 0.02 }),
    leather: surfaceMaterial({ kind: 'leather', color: 0x6b4a30, roughness: 0.8, repeat: 2, size: texSize, bump: 0.03 }),
    ceramic: surfaceMaterial({ kind: 'plaster', color: 0xc98a63, roughness: 0.6, repeat: 2, size: texSize, bump: 0.02 }),
    glass: new THREE.MeshPhysicalMaterial({ color: 0xbfe3ef, roughness: 0.1, metalness: 0.02, transparent: true, opacity: 0.55, envMapIntensity: 1.4 }),
    gold: surfaceMaterial({ kind: 'steel', color: 0xd9b25c, roughness: 0.26, metalness: 0.82, repeat: 1, size: texSize, bump: 0.02 })
  };
  cached = { size: texSize, materials };
  return materials;
}

const box = (w: number, h: number, d: number, material: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  mesh.position.set(x, y, z);
  return mesh;
};
const cylinder = (rt: number, rb: number, h: number, material: THREE.Material, segments = 8): THREE.Mesh =>
  new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, segments), material);

/**
 * One held tool, in local space with the handle running up the +Y axis and the working end at the top,
 * so the same transform works for every hand.
 */
export function buildToolModel(slot: SkillSlot, tier: 0 | 1 | 2, materials: PropMaterials): THREE.Group {
  const group = new THREE.Group();
  group.name = `tool-${slot}`;
  const metal = tier >= 2 ? materials.gold : tier === 1 ? materials.metal : materials.iron;
  const haft = (length: number, radius = 0.026): THREE.Mesh => {
    const mesh = cylinder(radius * 0.82, radius, length, materials.wood, 7);
    mesh.position.y = length / 2;
    return mesh;
  };

  switch (slot) {
    case 'axe': {
      group.add(haft(0.78));
      const blade = box(0.19, 0.22, 0.045, metal, 0.09, 0.7, 0);
      blade.rotation.z = -0.18;
      const edge = box(0.055, 0.2, 0.05, materials.metal, 0.185, 0.7, 0);
      edge.rotation.z = -0.18;
      group.add(blade, edge, box(0.05, 0.1, 0.06, materials.leather, 0, 0.42, 0));
      break;
    }
    case 'pickaxe': {
      group.add(haft(0.8));
      const head = box(0.5, 0.06, 0.06, metal, 0, 0.78, 0);
      head.rotation.z = 0.05;
      const spikeL = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.22, 5), metal);
      spikeL.position.set(-0.27, 0.78, 0);
      spikeL.rotation.z = Math.PI / 2;
      const spikeR = spikeL.clone();
      spikeR.position.x = 0.27;
      spikeR.rotation.z = -Math.PI / 2;
      group.add(head, spikeL, spikeR);
      break;
    }
    case 'shovel': {
      group.add(haft(0.72));
      const blade = box(0.2, 0.26, 0.035, metal, 0, 0.12, 0);
      blade.rotation.x = 0.08;
      const lip = box(0.2, 0.04, 0.05, materials.metal, 0, 0.02, 0.01);
      const grip = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.014, 5, 10), materials.leather);
      grip.position.y = 0.74;
      group.add(blade, lip, grip);
      break;
    }
    case 'hoe': {
      group.add(haft(0.74));
      group.add(box(0.06, 0.06, 0.22, metal, 0, 0.72, 0.08));
      group.add(box(0.17, 0.03, 0.09, materials.metal, 0, 0.7, 0.19));
      break;
    }
    case 'sickle': {
      group.add(haft(0.26));
      const arc = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.02, 5, 12, Math.PI * 1.15), metal);
      arc.position.set(0.03, 0.3, 0);
      arc.rotation.z = Math.PI * 0.15;
      group.add(arc);
      break;
    }
    case 'hammer': {
      group.add(haft(0.36));
      group.add(box(0.2, 0.11, 0.11, metal, 0, 0.4, 0));
      group.add(box(0.05, 0.13, 0.13, materials.metal, 0.11, 0.4, 0));
      break;
    }
    case 'can': {
      const body = cylinder(0.13, 0.15, 0.24, materials.metal, 12);
      body.position.y = 0.14;
      const spout = cylinder(0.02, 0.035, 0.3, materials.metal, 6);
      spout.position.set(0.17, 0.22, 0);
      spout.rotation.z = -0.9;
      const rose = cylinder(0.05, 0.03, 0.05, materials.metal, 8);
      rose.position.set(0.3, 0.32, 0);
      rose.rotation.z = -0.9;
      const handle = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.018, 5, 10, Math.PI), materials.leather);
      handle.position.set(-0.02, 0.28, 0);
      group.add(body, spout, rose, handle);
      break;
    }
    case 'basket': {
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.11, 0.2, 10, 1, true), materials.leather);
      body.position.y = 0.12;
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.018, 5, 12), materials.wood);
      rim.rotation.x = Math.PI / 2;
      rim.position.y = 0.22;
      const handle = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.016, 5, 10, Math.PI), materials.wood);
      handle.position.y = 0.23;
      group.add(body, rim, handle);
      break;
    }
    case 'rod': {
      const pole = cylinder(0.008, 0.02, 0.92, materials.wood, 6);
      pole.position.y = 0.46;
      const reel = cylinder(0.05, 0.05, 0.05, materials.metal, 10);
      reel.position.set(0.06, 0.2, 0);
      reel.rotation.z = Math.PI / 2;
      const line = new THREE.Mesh(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0.01, 0.9, 0), new THREE.Vector3(0.01, 0.3, 0.12)]), new THREE.LineBasicMaterial({ color: 0xe8e2d2 }));
      group.add(pole, reel, line, box(0.04, 0.04, 0.04, materials.gold, 0.06, 0.28, 0));
      break;
    }
    case 'drill': {
      group.add(haft(0.4, 0.03));
      const bit = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.26, 7), metal);
      bit.position.y = -0.14;
      bit.rotation.x = Math.PI;
      const collar = cylinder(0.06, 0.06, 0.05, materials.metal, 8);
      group.add(bit, collar);
      break;
    }
    case 'tongs': {
      for (const side of [-1, 1]) {
        const arm = box(0.03, 0.42, 0.03, metal, side * 0.035, 0.21, 0);
        arm.rotation.z = side * 0.08;
        const jaw = box(0.04, 0.12, 0.05, materials.metal, side * 0.055, 0.44, 0.01);
        jaw.rotation.z = -side * 0.2;
        group.add(arm, jaw);
      }
      break;
    }
    case 'extractor': {
      group.add(haft(0.5, 0.024));
      const head = new THREE.Mesh(new THREE.OctahedronGeometry(0.12, 0), materials.crystal);
      head.position.y = 0.56;
      head.rotation.y = 0.4;
      group.add(head, box(0.1, 0.02, 0.1, materials.gold, 0, 0.5, 0));
      break;
    }
    case 'transform': {
      group.add(haft(0.42, 0.022));
      const orb = new THREE.Mesh(new THREE.IcosahedronGeometry(0.1, 1), materials.crystal);
      orb.position.y = 0.48;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.012, 4, 16), materials.gold);
      ring.position.y = 0.48;
      ring.rotation.x = Math.PI / 2.4;
      group.add(orb, ring);
      break;
    }
    case 'craft': {
      group.add(haft(0.3));
      group.add(box(0.17, 0.12, 0.1, metal, 0, 0.33, 0));
      break;
    }
    case 'toolkit': {
      const caseMesh = box(0.34, 0.14, 0.2, materials.leather, 0, 0.1, 0);
      const lid = box(0.34, 0.04, 0.2, materials.wood, 0, 0.19, 0);
      const latch = box(0.05, 0.04, 0.03, materials.gold, 0, 0.2, 0.1);
      group.add(caseMesh, lid, latch);
      break;
    }
    default: {
      group.add(haft(0.4));
      break;
    }
  }
  group.traverse(object => {
    if (object instanceof THREE.Mesh) {
      object.castShadow = true;
      object.receiveShadow = true;
    }
  });
  return group;
}

export type MerchandiseKind = 'pot' | 'crate' | 'bottle' | 'plant' | 'lantern' | 'gem' | 'cloth' | 'loaf' | 'bucket' | 'sign';

/**
 * A small, recognisable shelf object. Two or three primitives each, so a full shelf costs less than a
 * single character mesh.
 */
export function buildMerchandise(kind: MerchandiseKind, seed: number, materials: PropMaterials): THREE.Group {
  const group = new THREE.Group();
  const tilt = (Math.sin(seed * 1.7) * 0.12);
  switch (kind) {
    case 'pot': {
      const pot = cylinder(0.07, 0.05, 0.12, materials.ceramic, 9);
      pot.position.y = 0.06;
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.01, 4, 9), materials.ceramic);
      rim.rotation.x = Math.PI / 2;
      rim.position.y = 0.12;
      group.add(pot, rim);
      break;
    }
    case 'crate': {
      group.add(box(0.16, 0.12, 0.14, materials.wood, 0, 0.06, 0));
      group.add(box(0.16, 0.02, 0.02, materials.wood, 0, 0.12, 0.07));
      break;
    }
    case 'bottle': {
      const body = cylinder(0.035, 0.04, 0.1, materials.glass, 8);
      body.position.y = 0.07;
      const neck = cylinder(0.015, 0.02, 0.05, materials.glass, 6);
      neck.position.y = 0.145;
      const cork = cylinder(0.016, 0.016, 0.02, materials.leather, 5);
      cork.position.y = 0.18;
      group.add(body, neck, cork);
      break;
    }
    case 'plant': {
      const pot = cylinder(0.06, 0.045, 0.09, materials.ceramic, 8);
      pot.position.y = 0.045;
      const leaves = new THREE.Mesh(new THREE.IcosahedronGeometry(0.09, 0), materials.wood);
      leaves.position.y = 0.15;
      leaves.scale.set(1, 0.85, 1);
      group.add(pot, leaves);
      break;
    }
    case 'lantern': {
      group.add(box(0.08, 0.02, 0.08, materials.iron, 0, 0.01, 0));
      const shell = box(0.07, 0.1, 0.07, materials.glass, 0, 0.07, 0);
      const top = cylinder(0.005, 0.05, 0.04, materials.iron, 6);
      top.position.y = 0.14;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.024, 0.006, 4, 8), materials.iron);
      ring.position.y = 0.18;
      group.add(shell, top, ring);
      break;
    }
    case 'gem': {
      const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.08, 0), materials.crystal);
      gem.position.y = 0.08;
      gem.rotation.y = seed;
      group.add(gem, box(0.1, 0.02, 0.1, materials.iron, 0, 0.01, 0));
      break;
    }
    case 'cloth': {
      const roll = cylinder(0.06, 0.06, 0.22, materials.cloth, 9);
      roll.rotation.z = Math.PI / 2;
      roll.position.y = 0.06;
      group.add(roll);
      break;
    }
    case 'loaf': {
      const loaf = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 6), materials.ceramic);
      loaf.scale.set(1.4, 0.7, 0.9);
      loaf.position.y = 0.06;
      group.add(loaf);
      break;
    }
    case 'bucket': {
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.05, 0.14, 9, 1, true), materials.wood);
      body.position.y = 0.07;
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.068, 0.008, 4, 10), materials.iron);
      band.rotation.x = Math.PI / 2;
      band.position.y = 0.11;
      group.add(body, band);
      break;
    }
    default: {
      group.add(box(0.12, 0.14, 0.02, materials.wood, 0, 0.08, 0));
      break;
    }
  }
  group.rotation.y = tilt;
  group.traverse(object => {
    if (object instanceof THREE.Mesh) {
      object.castShadow = true;
      object.receiveShadow = true;
    }
  });
  return group;
}

/** Shelf line-up per island theme, so a forge does not sell flower pots. */
export function merchandiseFor(theme: string): MerchandiseKind[] {
  const byTheme: Record<string, MerchandiseKind[]> = {
    green: ['pot', 'crate', 'plant', 'loaf', 'bucket'],
    forest: ['crate', 'bucket', 'plant', 'cloth', 'sign'],
    desert: ['pot', 'cloth', 'bucket', 'gem', 'crate'],
    snow: ['bottle', 'cloth', 'lantern', 'crate', 'bucket'],
    volcanic: ['lantern', 'gem', 'bucket', 'crate', 'sign'],
    crystal: ['gem', 'lantern', 'bottle', 'pot', 'cloth']
  };
  return byTheme[theme] ?? byTheme.green;
}

/** Free the geometry of a generated prop; materials are shared and stay alive. */
export function disposeProp(root: THREE.Object3D): void {
  root.traverse(object => {
    if (object instanceof THREE.Mesh || object instanceof THREE.Line) {
      const geometry = (object as THREE.Mesh).geometry;
      if (geometry && !geometry.userData.shared) geometry.dispose();
    }
  });
}
