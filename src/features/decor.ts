import * as THREE from 'three';
import { surfaceMaterial } from './textures';

/**
 * Batch 18 §7–§8: one builder for every placeable object.
 *
 * The in-world placement and the inventory icon now come from the same function, so a "bench" in the
 * Bag is literally the mesh you place on the island. Materials come from one shared palette (wood,
 * leaves, stone, gold, ceramic, water, glow), which keeps the draw-call and material count flat while
 * giving each object readable surfaces: grain on the planks, facets on the stone, a lit window.
 */

export interface DecorMaterials {
  wood: THREE.MeshStandardMaterial;
  leaves: THREE.MeshStandardMaterial;
  stone: THREE.MeshStandardMaterial;
  gold: THREE.MeshStandardMaterial;
  ceramic: THREE.MeshStandardMaterial;
  glass: THREE.MeshPhysicalMaterial;
  glow: THREE.MeshStandardMaterial;
  cloth: THREE.MeshStandardMaterial;
}

export interface DecorPaletteOptions {
  size?: number;
  color?: number;
}

let cached: { key: string; materials: DecorMaterials } | undefined;

export function decorMaterials(size = 256, accent = 0x639454): DecorMaterials {
  const key = `${size}-${accent}`;
  if (cached && cached.key === key) return cached.materials;
  const materials: DecorMaterials = {
    wood: surfaceMaterial({ kind: 'wood-plank', color: 0xa9814f, roughness: 0.76, repeat: 2, size, bump: 0.03 }),
    leaves: surfaceMaterial({ kind: 'leaves', color: 0x639454, roughness: 0.8, repeat: 1, size, bump: 0.03 }),
    stone: surfaceMaterial({ kind: 'rock', color: 0xa3a49a, roughness: 0.86, repeat: 2, size, bump: 0.04 }),
    gold: surfaceMaterial({ kind: 'steel', color: 0xd9b25c, roughness: 0.32, metalness: 0.85, repeat: 1, size, bump: 0.02 }),
    ceramic: surfaceMaterial({ kind: 'plaster', color: 0xc98a63, roughness: 0.62, repeat: 2, size, bump: 0.02 }),
    glass: new THREE.MeshPhysicalMaterial({ color: 0xbfe3ef, roughness: 0.1, metalness: 0.02, transparent: true, opacity: 0.55, envMapIntensity: 1.4 }),
    glow: new THREE.MeshStandardMaterial({ color: 0xffc36b, emissive: new THREE.Color(0xff9b3c), emissiveIntensity: 1.1, roughness: 0.5 }),
    cloth: surfaceMaterial({ kind: 'fabric', color: 0xc9b48a, roughness: 0.95, repeat: 2, size, bump: 0.02 })
  };
  // The accent tint belongs to the item, not the palette: clone only the leaf material so the shared
  // wood/stone/glow textures are still reused.
  materials.leaves = materials.leaves.clone();
  materials.leaves.color.setHex(accent);
  cached = { key, materials };
  return materials;
}

const box = (w: number, h: number, d: number, material: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  mesh.position.set(x, y, z);
  return mesh;
};

/**
 * The object's local origin is its base, facing +Z, scaled so a 72-unit artwork maps to ~1 m.
 */
export function buildDecorModel(id: string, scale: number, materials: DecorMaterials): THREE.Group {
  const group = new THREE.Group();
  group.name = `decor-${id}`;
  const s = scale;

  if (/pine/i.test(id)) {
    group.add(box(0.16 * s, 0.5 * s, 0.16 * s, materials.wood, 0, 0.25 * s));
    for (let tier = 0; tier < 3; tier += 1) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry((0.55 - tier * 0.12) * s, 0.62 * s, 8), materials.leaves);
      cone.position.y = (0.6 + tier * 0.32) * s;
      group.add(cone);
    }
    return group;
  }
  if (/tree|maple|sakura|topiary|oak/i.test(id)) {
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.1 * s, 0.17 * s, 1.05 * s, 8), materials.wood);
    trunk.position.y = 0.52 * s;
    group.add(trunk);
    for (let blob = 0; blob < 4; blob += 1) {
      const angle = (blob / 4) * Math.PI * 2;
      const crown = new THREE.Mesh(new THREE.IcosahedronGeometry((0.42 + (blob % 2) * 0.08) * s, 1), materials.leaves);
      crown.position.set(Math.cos(angle) * 0.2 * s, (1.15 + (blob % 2) * 0.16) * s, Math.sin(angle) * 0.2 * s);
      group.add(crown);
    }
    return group;
  }
  if (/flower|rose|wildflower/i.test(id)) {
    for (let i = 0; i < 5; i += 1) {
      const px = ((i % 3) - 1) * 0.22 * s;
      const pz = (Math.floor(i / 3) - 0.4) * 0.25 * s;
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.02 * s, 0.028 * s, 0.46 * s, 5), materials.leaves);
      stem.position.set(px, 0.23 * s, pz);
      group.add(stem);
      const bloom = new THREE.Mesh(new THREE.IcosahedronGeometry(0.15 * s, 1), materials.gold);
      bloom.position.set(px, 0.5 * s, pz);
      group.add(bloom);
    }
    return group;
  }
  if (/bench|table|sign|fence|garden|plot|planter/i.test(id)) {
    const seat = box(0.9 * s, 0.09 * s, 0.3 * s, materials.wood, 0, 0.34 * s);
    group.add(seat);
    const back = box(0.9 * s, 0.26 * s, 0.07 * s, materials.wood, 0, 0.52 * s, -0.12 * s);
    group.add(back);
    for (const side of [-1, 1]) group.add(box(0.08 * s, 0.34 * s, 0.08 * s, materials.wood, side * 0.36 * s, 0.17 * s, 0));
    return group;
  }
  if (/lantern|lamp|torch|beacon/i.test(id)) {
    const post = box(0.09 * s, 0.9 * s, 0.09 * s, materials.wood, 0, 0.45 * s);
    group.add(post);
    const cage = box(0.24 * s, 0.3 * s, 0.24 * s, materials.gold, 0, 1.02 * s);
    group.add(cage);
    const light = box(0.16 * s, 0.2 * s, 0.16 * s, materials.glow, 0, 1.02 * s);
    group.add(light);
    return group;
  }
  if (/fountain|well|pond|birdbath|waterfall/i.test(id)) {
    const basin = new THREE.Mesh(new THREE.CylinderGeometry(0.44 * s, 0.5 * s, 0.26 * s, 18), materials.stone);
    basin.position.y = 0.13 * s;
    group.add(basin);
    const water = new THREE.Mesh(new THREE.CircleGeometry(0.38 * s, 18), materials.glass);
    water.rotation.x = -Math.PI / 2;
    water.position.y = 0.26 * s;
    group.add(water);
    const column = new THREE.Mesh(new THREE.CylinderGeometry(0.07 * s, 0.1 * s, 0.42 * s, 10), materials.stone);
    column.position.y = 0.45 * s;
    group.add(column);
    return group;
  }
  if (/arch|portal|gate|monument|obelisk|tower|palace|castle|temple/i.test(id)) {
    for (const side of [-1, 1]) {
      const pillar = box(0.18 * s, 1.1 * s, 0.18 * s, materials.stone, side * 0.32 * s, 0.55 * s);
      group.add(pillar);
    }
    group.add(box(0.82 * s, 0.16 * s, 0.2 * s, materials.stone, 0, 1.16 * s));
    if (/portal|monument|obelisk|tower/i.test(id)) {
      const shard = new THREE.Mesh(new THREE.OctahedronGeometry(0.16 * s, 0), materials.glow);
      shard.position.y = 1.36 * s;
      group.add(shard);
    }
    return group;
  }
  if (/house|cottage|pavilion|windmill|tent|awning|market/i.test(id)) {
    group.add(box(0.8 * s, 0.6 * s, 0.66 * s, materials.ceramic, 0, 0.3 * s));
    const roof = new THREE.Mesh(new THREE.ConeGeometry(0.62 * s, 0.42 * s, 4), materials.cloth);
    roof.rotation.y = Math.PI / 4;
    roof.position.y = 0.78 * s;
    group.add(roof);
    group.add(box(0.18 * s, 0.22 * s, 0.05 * s, materials.glow, 0, 0.36 * s, 0.34 * s));
    return group;
  }
  if (/bridge/i.test(id)) {
    for (let plank = 0; plank < 4; plank += 1) group.add(box(1.05 * s, 0.08 * s, 0.22 * s, materials.wood, 0, 0.3 * s, (plank - 1.5) * 0.24 * s));
    for (const side of [-1, 1]) group.add(box(0.07 * s, 0.42 * s, 0.07 * s, materials.wood, side * 0.5 * s, 0.2 * s));
    return group;
  }
  if (/rock|stone|statue/i.test(id)) {
    const rock = new THREE.Mesh(new THREE.IcosahedronGeometry(0.46 * s, 1), materials.stone);
    rock.scale.set(1, 0.78, 0.92);
    rock.position.y = 0.34 * s;
    group.add(rock);
    return group;
  }
  // Generic fallback: a shaped marker, never a bare sphere floating on the ground.
  const mound = new THREE.Mesh(new THREE.CylinderGeometry(0.3 * s, 0.4 * s, 0.34 * s, 12), materials.stone);
  mound.position.y = 0.17 * s;
  group.add(mound);
  const marker = new THREE.Mesh(new THREE.OctahedronGeometry(0.2 * s, 0), materials.gold);
  marker.position.y = 0.52 * s;
  group.add(marker);
  return group;
}

export function disposeDecorMaterials(): void {
  if (!cached) return;
  Object.values(cached.materials).forEach(material => material.dispose());
  cached = undefined;
}
