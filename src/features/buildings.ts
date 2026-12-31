import * as THREE from 'three';
import type { IslandPlan, WorkAreaKind } from '../data/islandplan';
import { buildPlayer, createMotion, type Motion, type PlayerRig } from './player';
import type { Quality } from './quality';
import { buildMerchandise, buildToolModel, merchandiseFor, type PropMaterials } from './toolmodels';

/**
 * Batch 17 section 2-3 and 9: reusable physical building blocks. One shop shell, one work area and one
 * NPC builder serve all six islands; only the theme palette, the sign text and the shelf stock change.
 * Everything is procedural geometry with the existing procedural textures, so the whole world still
 * builds offline and from one set of materials.
 */

export interface BuildingMaterials {
  plaster: THREE.MeshStandardMaterial;
  timber: THREE.MeshStandardMaterial;
  roof: THREE.MeshStandardMaterial;
  stone: THREE.MeshStandardMaterial;
  cloth: THREE.MeshStandardMaterial;
  glass: THREE.MeshPhysicalMaterial;
  glow: THREE.MeshStandardMaterial;
  props: PropMaterials;
}

export interface ThemePalette {
  plaster: number;
  timber: number;
  roof: number;
  cloth: number;
  stone: number;
  clothAccent: number;
}

export const THEME_PALETTES: Record<string, ThemePalette> = {
  green: { plaster: 0xf0e3c6, timber: 0x8a5f38, roof: 0xc0654b, cloth: 0xd8b45c, stone: 0xb3ab98, clothAccent: 0x8ba35a },
  forest: { plaster: 0xd9c9a6, timber: 0x6d4a2c, roof: 0x5e7a3f, cloth: 0xa8b46a, stone: 0x8d9184, clothAccent: 0x3f6b3a },
  desert: { plaster: 0xe8d3a6, timber: 0xa97c46, roof: 0xc98a4a, cloth: 0xd98b4a, stone: 0xd0b183, clothAccent: 0x8d5d33 },
  snow: { plaster: 0xdbe7ee, timber: 0x6f5b48, roof: 0x8faab8, cloth: 0x7fa3b8, stone: 0xbcc9d1, clothAccent: 0x4d6f86 },
  volcanic: { plaster: 0x6e5c55, timber: 0x4a3630, roof: 0x59322b, cloth: 0xc4573a, stone: 0x50463f, clothAccent: 0x8d3f2a },
  crystal: { plaster: 0xe4dcf5, timber: 0x6a5f8a, roof: 0x7b62b8, cloth: 0xa98ef0, stone: 0x9c94b5, clothAccent: 0x5b47a0 }
};

export function paletteFor(theme: string): ThemePalette {
  return THEME_PALETTES[theme] ?? THEME_PALETTES.green;
}

/** Theme-specific sign lettering. Canvas is optional so tests and very old webviews still run. */
function signTexture(text: string, palette: ThemePalette): THREE.Texture | undefined {
  if (typeof document === 'undefined') return undefined;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;
    const timber = `#${new THREE.Color(palette.timber).getHexString()}`;
    const cloth = `#${new THREE.Color(palette.cloth).getHexString()}`;
    ctx.fillStyle = timber;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = cloth;
    ctx.lineWidth = 10;
    ctx.strokeRect(8, 8, canvas.width - 16, canvas.height - 16);
    ctx.fillStyle = '#f5e7c8';
    ctx.font = 'bold 54px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text.slice(0, 20), canvas.width / 2, canvas.height / 2 + 2);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.needsUpdate = true;
    return texture;
  } catch {
    return undefined;
  }
}

const addBox = (group: THREE.Group, width: number, height: number, depth: number, y: number, material: THREE.Material, x = 0, z = 0): THREE.Mesh => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);
  return mesh;
};

export interface ShopBuilding {
  group: THREE.Group;
  /** Local position of the keeper, so the caller can animate and aim them. */
  keeperSpot: THREE.Vector3;
  /** Counter height, used to place the keeper's hands and the shop sign. */
  counterHeight: number;
}

/**
 * An open-front shop: three walls, a counter the keeper stands behind, shelves of merchandise, an
 * awning and a painted sign. The open front means the player never has to path through a door, which
 * keeps collision simple on a phone.
 */
export function buildShop(plan: IslandPlan, materials: BuildingMaterials, quality: Quality, seed = 1): ShopBuilding {
  const group = new THREE.Group();
  const palette = paletteFor(plan.theme);
  const width = 5.6;
  const depth = 4.2;
  const wallHeight = 3.0;
  const plinth = 0.28;
  const halfW = width / 2;
  const halfD = depth / 2;

  addBox(group, width + 0.5, plinth, depth + 0.4, plinth / 2, materials.stone);
  // Back wall and two side walls; open front.
  addBox(group, width, wallHeight, 0.22, plinth + wallHeight / 2, materials.timber, 0, -halfD + 0.11);
  for (const side of [-1, 1]) addBox(group, 0.22, wallHeight, depth, plinth + wallHeight / 2, materials.timber, side * (halfW - 0.11), 0);
  // Corner posts and a front lintel.
  for (const sx of [-1, 1]) addBox(group, 0.2, wallHeight, 0.2, plinth + wallHeight / 2, materials.timber, sx * (halfW - 0.1), halfD - 0.1);
  addBox(group, width, 0.22, 0.22, plinth + wallHeight - 0.11, materials.timber, 0, halfD - 0.1);

  // Roof: two slopes with a ridge, overhanging the counter.
  const ridge = wallHeight + 1.15;
  const slopeRun = halfD + 0.9;
  const slopeRise = ridge - (plinth + wallHeight);
  const slopeLength = Math.hypot(slopeRun, slopeRise);
  const slopeAngle = Math.atan2(slopeRise, slopeRun);
  for (const side of [-1, 1]) {
    const slope = new THREE.Mesh(new THREE.BoxGeometry(width + 1.2, 0.14, slopeLength), materials.roof);
    slope.position.set(0, (plinth + wallHeight + ridge) / 2, side * (slopeRun / 2));
    slope.rotation.x = side * slopeAngle;
    slope.castShadow = true;
    slope.receiveShadow = true;
    group.add(slope);
  }
  addBox(group, width + 1.3, 0.12, 0.26, ridge, materials.roof);

  // Awning over the open front.
  const awning = new THREE.Mesh(new THREE.BoxGeometry(width - 0.4, 0.06, 1.5), materials.cloth);
  awning.position.set(0, plinth + wallHeight - 0.32, halfD + 0.55);
  awning.rotation.x = -0.22;
  awning.castShadow = true;
  group.add(awning);
  for (const sx of [-1, 1]) addBox(group, 0.08, wallHeight - 0.4, 0.08, plinth + (wallHeight - 0.4) / 2, materials.timber, sx * (halfW - 0.45), halfD + 1.15);

  // Counter and its two end supports.
  const counterHeight = plinth + 0.95;
  addBox(group, width - 0.7, 0.1, 0.62, counterHeight, materials.timber, 0, halfD - 0.55);
  for (const sx of [-1, 1]) addBox(group, 0.12, 0.95, 0.5, plinth + 0.48, materials.timber, sx * (halfW - 0.6), halfD - 0.55);

  // Back shelves with real merchandise.
  const merchandise = merchandiseFor(plan.theme);
  const propSet = materials.props;
  for (let shelf = 0; shelf < 2; shelf += 1) {
    const shelfY = plinth + 1.05 + shelf * 0.78;
    addBox(group, width - 0.8, 0.07, 0.42, shelfY, materials.timber, 0, -halfD + 0.42);
    addBox(group, width - 0.8, 0.07, 0.06, shelfY + 0.03, materials.timber, 0, -halfD + 0.62);
    const count = quality === 'low' ? 3 : quality === 'medium' ? 4 : 5;
    for (let slot = 0; slot < count; slot += 1) {
      const kind = merchandise[(slot + shelf * 2 + seed) % merchandise.length];
      const prop = buildMerchandise(kind, seed + slot + shelf * 3, propSet);
      prop.position.set(-halfW + 1.0 + slot * ((width - 2.0) / Math.max(1, count - 1)), shelfY + 0.04, -halfD + 0.44);
      group.add(prop);
    }
  }
  // A couple of items on the counter itself.
  for (let i = 0; i < 2; i += 1) {
    const prop = buildMerchandise(merchandise[(i + 3) % merchandise.length], seed + i + 41, propSet);
    prop.position.set(-1.1 + i * 2.1, counterHeight + 0.05, halfD - 0.55);
    group.add(prop);
  }

  // Signboard above the counter, facing the approach.
  const signWidth = 3.0;
  const signTextureMap = signTexture(plan.shop.sign, palette);
  const signMaterial = signTextureMap
    ? new THREE.MeshStandardMaterial({ map: signTextureMap, roughness: 0.72 })
    : new THREE.MeshStandardMaterial({ color: palette.timber, roughness: 0.72 });
  const sign = new THREE.Mesh(new THREE.BoxGeometry(signWidth, 0.66, 0.08), signMaterial);
  sign.position.set(0, plinth + wallHeight - 0.05, halfD + 0.02);
  sign.castShadow = true;
  group.add(sign);
  addBox(group, signWidth + 0.16, 0.08, 0.14, plinth + wallHeight + 0.3, materials.timber, 0, halfD + 0.02);

  // Warm lanterns flanking the counter.
  for (const sx of [-1, 1]) {
    const lantern = new THREE.Group();
    lantern.add(new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.18, 0.12), materials.glow));
    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.1, 4), materials.timber);
    cap.position.y = 0.14;
    lantern.add(cap);
    lantern.position.set(sx * (halfW - 0.55), plinth + wallHeight - 0.5, halfD - 0.05);
    group.add(lantern);
  }

  group.position.set(plan.shop.x, 0, plan.shop.z);
  group.rotation.y = plan.shop.yaw;
  const keeperSpot = new THREE.Vector3(0, plinth, -halfD + 1.15);
  return { group, keeperSpot, counterHeight: counterHeight + plinth };
}

export interface WorkArea { group: THREE.Group; }

/**
 * The island's work area. Each theme builds a different silhouette around the same contract: a flat
 * base, a working surface and the tools of the profession leaning where the guide can point at them.
 */
export function buildWorkArea(plan: IslandPlan, materials: BuildingMaterials, quality: Quality): WorkArea {
  const group = new THREE.Group();
  const props = materials.props;
  const detail = quality === 'low' ? 0 : 1;
  const addTool = (slot: Parameters<typeof buildToolModel>[0], x: number, y: number, z: number, rotation = 0): void => {
    const tool = buildToolModel(slot, 1, props);
    tool.position.set(x, y, z);
    tool.rotation.z = rotation;
    group.add(tool);
  };

  const kind: WorkAreaKind = plan.work.kind;
  if (kind === 'farm') {
    for (let row = 0; row < 2; row += 1) {
      const bed = addBox(group, 3.4, 0.12, 0.9, 0.06, materials.stone, 0, row * 1.1 - 0.55);
      bed.receiveShadow = true;
      addBox(group, 3.2, 0.08, 0.7, 0.13, props.leather, 0, row * 1.1 - 0.55);
    }
    addTool('hoe', -1.6, 0.12, 0.9, 0.18);
    addTool('can', 1.5, 0.12, 0.95, -0.1);
    addBox(group, 0.5, 0.5, 0.5, 0.25, props.wood, 1.9, -1.1);
    addBox(group, 0.55, 0.06, 0.55, 0.52, props.wood, 1.9, -1.1);
  } else if (kind === 'grove') {
    const stump = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.48, 0.5, 10), props.wood);
    stump.position.set(0, 0.25, 0);
    stump.castShadow = true;
    group.add(stump);
    addBox(group, 0.52, 0.04, 0.06, 0.53, props.iron, 0, 0.02);
    addTool('axe', 0.2, 0.5, 0.1, 0.35);
    for (let i = 0; i < 4; i += 1) {
      const log = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 1.0, 7), props.wood);
      log.rotation.z = Math.PI / 2;
      log.position.set(-1.5 + (i % 2) * 0.3, 0.14 + Math.floor(i / 2) * 0.28, 1.0 + (i % 2) * 0.32);
      log.castShadow = true;
      group.add(log);
    }
    addBox(group, 0.8, 0.6, 0.6, 0.3, props.wood, 1.6, -1.2);
  } else if (kind === 'quarry') {
    const cart = new THREE.Group();
    cart.add(addBox(cart, 1.1, 0.5, 0.7, 0.42, props.iron));
    for (const sx of [-0.38, 0.38]) for (const sz of [-1, 1]) {
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.08, 9), props.iron);
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(sx, 0.18, sz * 0.32);
      cart.add(wheel);
    }
    cart.position.set(-0.6, 0, 0.4);
    group.add(cart);
    for (let i = 0; i < 5; i += 1) {
      const rock = new THREE.Mesh(new THREE.IcosahedronGeometry(0.16 + (i % 3) * 0.05, detail), props.stone);
      rock.position.set(0.9 + (i % 3) * 0.28, 0.14 + Math.floor(i / 3) * 0.2, -0.6 + (i % 2) * 0.3);
      rock.castShadow = true;
      group.add(rock);
    }
    addTool('pickaxe', -1.8, 0.1, -0.7, 0.3);
    addTool('shovel', -1.4, 0.1, -0.9, 0.15);
  } else if (kind === 'ice') {
    addBox(group, 1.6, 0.9, 1.2, 0.45, props.wood, 0, 0);
    addBox(group, 1.7, 0.08, 1.3, 0.92, materials.roof, 0, 0);
    for (let i = 0; i < 4; i += 1) {
      const block = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.3, 0.4), props.glass);
      block.position.set(-1.5 + (i % 2) * 0.5, 0.16 + Math.floor(i / 2) * 0.3, 0.8 + (i % 2) * 0.1);
      group.add(block);
    }
    addTool('rod', 1.3, 0.1, 0.4, -0.2);
    addTool('drill', 1.6, 0.1, -0.3, 0.2);
    const hole = new THREE.Mesh(new THREE.CircleGeometry(0.55, 16), new THREE.MeshStandardMaterial({ color: 0x274a5c, roughness: 0.4, metalness: 0.1 }));
    hole.rotation.x = -Math.PI / 2;
    hole.position.set(1.9, 0.03, 1.2);
    group.add(hole);
  } else if (kind === 'forge') {
    const hearth = addBox(group, 1.5, 0.9, 1.1, 0.45, materials.stone, -0.9, -0.4);
    hearth.castShadow = true;
    const fire = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.16, 0.6), materials.glow);
    fire.position.set(-0.9, 0.92, -0.4);
    group.add(fire);
    const anvil = new THREE.Group();
    anvil.add(addBox(anvil, 0.5, 0.32, 0.24, 0.52, props.iron));
    anvil.add(addBox(anvil, 0.24, 0.28, 0.22, 0.22, props.iron));
    anvil.position.set(0.9, 0, 0.3);
    group.add(anvil);
    addTool('tongs', 0.3, 0.1, 0.9, 0.2);
    addTool('hammer', -0.4, 0.1, 1.0, 0.35);
    addTool('craft', 1.5, 0.1, 0.8, -0.15);
    for (let i = 0; i < 3; i += 1) {
      const ingot = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.06, 0.1), props.gold);
      ingot.position.set(1.3 + (i % 2) * 0.26, 0.04 + Math.floor(i / 2) * 0.08, -0.8);
      group.add(ingot);
    }
  } else {
    // Altar: a raised dais, four crystal pylons and a slowly-glowing core.
    const dais = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.7, 0.3, 16), materials.stone);
    dais.position.y = 0.15;
    dais.receiveShadow = true;
    group.add(dais);
    for (let i = 0; i < 4; i += 1) {
      const angle = (i / 4) * Math.PI * 2 + 0.4;
      const pylon = new THREE.Mesh(new THREE.OctahedronGeometry(0.22, 0), props.crystal);
      pylon.position.set(Math.cos(angle) * 1.15, 0.55, Math.sin(angle) * 1.15);
      pylon.scale.y = 1.8;
      pylon.castShadow = true;
      group.add(pylon);
    }
    const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.26, 1), materials.glow);
    core.position.y = 0.95;
    group.add(core);
    addTool('transform', -1.9, 0.1, 0.9, 0.1);
    addTool('extractor', 1.9, 0.1, 0.9, -0.1);
  }

  group.position.set(plan.work.x, 0, plan.work.z);
  group.rotation.y = plan.work.yaw;
  return { group };
}

export interface NpcRig {
  group: THREE.Group;
  rig: PlayerRig;
  motion: Motion;
  /** Recolour the clothes without touching the player's shared material. */
  dispose(): void;
}

/**
 * A guide or a shopkeeper. It reuses the player's humanoid rig (so NPCs match the character exactly),
 * then adds a hat, an apron and a tinted outfit. It breathes through the same idle motion the player
 * uses, which costs no extra code and no extra state.
 */
export function buildNpc(kind: 'guide' | 'keeper', theme: string, quality: Quality, seed = 1): NpcRig {
  const palette = paletteFor(theme);
  const rig = buildPlayer(quality);
  rig.material.color.setHex(kind === 'guide' ? 0x3f8f6d : 0xb4783f);
  rig.material.roughness = 0.72;
  rig.material.clearcoat = 0.05;
  rig.material.sheen = 0.2;

  const clothes = kind === 'guide' ? palette.clothAccent : palette.timber;
  const apronMaterial = new THREE.MeshStandardMaterial({ color: clothes, roughness: 0.9 });
  const hatMaterial = new THREE.MeshStandardMaterial({ color: kind === 'guide' ? 0xd8c07a : 0x5d4a36, roughness: 0.85 });

  // Apron panel across the chest.
  const apron = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.5, 0.04), apronMaterial);
  apron.position.set(0, 1.18, -0.19);
  apron.castShadow = true;
  rig.body.add(apron);

  // A hat that reads from a distance: brim plus crown.
  const hat = new THREE.Group();
  const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.25, 0.025, 14), hatMaterial);
  const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.15, 0.14, 12), hatMaterial);
  crown.position.y = 0.08;
  hat.add(brim, crown);
  hat.position.set(0, 0.26, 0);
  hat.rotation.y = seed * 0.4;
  rig.head.add(hat);

  const group = new THREE.Group();
  group.add(rig.root);
  const motion = createMotion();
  return {
    group,
    rig,
    motion,
    dispose() {
      apronMaterial.dispose();
      hatMaterial.dispose();
      rig.dispose();
    }
  };
}
