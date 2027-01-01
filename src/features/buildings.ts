import * as THREE from 'three';
import type { IslandPlan, WorkAreaKind } from '../data/islandplan';
import { buildPlayer, createMotion, posePlayer, stepMotion, type Motion, type PlayerRig } from './player';
import { PLAYER_PROFILE_BASE, type CharacterProfile } from './character';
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

export interface Seat {
  x: number;
  z: number;
  /** Yaw the sitter faces. */
  yaw: number;
  /** Seat height, i.e. where the hips rest. */
  height: number;
}

export interface ShopBuilding {
  group: THREE.Group;
  /** Local position of the keeper, so the caller can animate and aim them. */
  keeperSpot: THREE.Vector3;
  /** Counter height, used to place the keeper's hands and the shop sign. */
  counterHeight: number;
  /** Batch 19 §6: a bench beside the shop front the player can actually sit on. */
  bench: Seat;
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
  // Batch 23 §7: the awning used to hang right in front of the sign and cut the name in half. The
  // board now hangs from the awning's own bar, in front of it, so it reads from the approach path.
  const sign = new THREE.Mesh(new THREE.BoxGeometry(signWidth, 0.7, 0.09), signMaterial);
  sign.position.set(0, plinth + wallHeight - 0.62, halfD + 1.12);
  sign.castShadow = true;
  group.add(sign);
  for (const sx of [-1, 1]) {
    const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.34, 5), materials.props.iron);
    chain.position.set(sx * signWidth * 0.4, plinth + wallHeight - 0.22, halfD + 1.12);
    group.add(chain);
  }
  addBox(group, signWidth + 0.16, 0.08, 0.14, plinth + wallHeight - 0.05, materials.timber, 0, halfD + 1.12);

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

  // Batch 19 §6: a bench to the side of the shop front. It faces the counter, so a seated player keeps
  // the shop in view. The seat is a real object (plank, two legs, a back rest), not a marker.
  const benchX = -(halfW + 0.75);
  const benchY = 0.46;
  const seatPlank = addBox(group, 1.5, 0.09, 0.46, benchY, materials.timber, benchX, halfD + 0.15);
  seatPlank.receiveShadow = true;
  for (const sx of [-0.55, 0.55]) {
    addBox(group, 0.1, benchY, 0.38, benchY / 2, materials.timber, benchX + sx, halfD + 0.15);
    addBox(group, 0.09, 0.52, 0.09, benchY + 0.2, materials.timber, benchX + sx, halfD - 0.02);
  }
  addBox(group, 1.5, 0.09, 0.1, benchY + 0.44, materials.timber, benchX, halfD - 0.02);

  // Batch 21 §7: market detail that reads from six metres away — a striped valance on the awning, a
  // chimney, flowering window boxes on both side walls, a hanging corner sign, and crates + a barrel
  // stacked by the bench. All of it merges into the same static shop mesh.
  const valanceY = plinth + wallHeight - 0.42;
  for (let panel = 0; panel < 7; panel += 1) {
    const stripe = new THREE.Mesh(new THREE.BoxGeometry((width - 0.5) / 7, 0.24, 0.05), panel % 2 ? materials.cloth : materials.timber);
    stripe.position.set(-(width - 0.5) / 2 + (width - 0.5) / 14 + panel * ((width - 0.5) / 7), valanceY, halfD + 0.82);
    stripe.rotation.x = -0.22;
    stripe.castShadow = true;
    group.add(stripe);
  }
  addBox(group, 0.46, 1.1, 0.46, ridge + 0.2, materials.stone, halfW - 1.1, -halfD + 1.2);
  addBox(group, 0.62, 0.12, 0.62, ridge + 0.78, materials.stone, halfW - 1.1, -halfD + 1.2);
  const planterMat = materials.props.wood;
  const bloomMat = new THREE.MeshStandardMaterial({ color: 0xe98fa6, roughness: 0.7 });
  const bloomMat2 = new THREE.MeshStandardMaterial({ color: 0xf2c657, roughness: 0.7 });
  for (const sx of [-1, 1]) {
    const wallX = sx * (halfW + 0.09);
    addBox(group, 0.2, 0.18, 1.15, plinth + 1.05, planterMat, wallX, -0.2);
    for (let bloom = 0; bloom < 4; bloom += 1) {
      const flower = new THREE.Mesh(new THREE.IcosahedronGeometry(0.09, 0), bloom % 2 ? bloomMat : bloomMat2);
      flower.position.set(wallX + sx * 0.05, plinth + 1.22, -0.62 + bloom * 0.28);
      flower.castShadow = true;
      group.add(flower);
    }
    // A shuttered window above each planter, so the side walls are not blank timber.
    addBox(group, 0.1, 0.62, 0.78, plinth + 1.86, materials.glass, wallX + sx * 0.02, -0.2);
    for (const oz of [-0.62, 0.22]) addBox(group, 0.12, 0.66, 0.16, plinth + 1.86, materials.timber, wallX + sx * 0.04, oz);
  }
  // Hanging corner sign on a wrought-iron bracket.
  addBox(group, 0.06, 0.06, 1.0, plinth + wallHeight - 0.16, materials.props.iron, halfW - 0.08, halfD + 0.42);
  addBox(group, 0.03, 0.34, 0.03, plinth + wallHeight - 0.34, materials.props.iron, halfW - 0.08, halfD + 0.88);
  const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.5, 0.62), materials.timber);
  bracket.position.set(halfW - 0.08, plinth + wallHeight - 0.62, halfD + 0.88);
  bracket.castShadow = true;
  group.add(bracket);
  // Crates and a barrel by the bench end.
  for (let crate = 0; crate < 2; crate += 1) {
    addBox(group, 0.52, 0.4, 0.52, 0.2 + crate * 0.42, materials.timber, benchX - 1.35, halfD + 0.35 + crate * 0.12);
  }
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.29, 0.62, 12), materials.timber);
  barrel.position.set(benchX - 1.35, 0.31, halfD - 0.35);
  barrel.castShadow = true;
  group.add(barrel);
  for (const bandY of [0.16, 0.46]) {
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.285, 0.285, 0.05, 12), materials.props.iron);
    band.position.set(benchX - 1.35, bandY, halfD - 0.35);
    group.add(band);
  }

  // Batch 23 §7: a real plank floor. Without one the player saw the terrain (and, with the sea behind
  // it, the floor read as water). Warm interior panels keep the keeper from disappearing into shadow.
  const plankWidth = 0.44;
  const plankCount = Math.ceil((width - 0.3) / plankWidth);
  for (let index = 0; index < plankCount; index += 1) {
    const plank = new THREE.Mesh(new THREE.BoxGeometry(plankWidth - 0.03, 0.06, depth - 0.3), materials.timber);
    plank.position.set(-halfW + 0.22 + index * plankWidth + plankWidth / 2, plinth + 0.03, 0);
    plank.receiveShadow = true;
    group.add(plank);
  }
  addBox(group, width - 0.2, 0.1, 0.12, plinth + 0.09, materials.timber, 0, halfD - 0.24);
  // Two warm wall lamps behind the counter plus a lit shelf strip.
  for (const sx of [-1, 1]) {
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.22, 0.1), materials.glow);
    lamp.position.set(sx * (halfW - 0.6), plinth + 2.05, -halfD + 0.22);
    group.add(lamp);
  }
  addBox(group, width - 1.1, 0.05, 0.08, plinth + 1.62, materials.glow, 0, -halfD + 0.6);
  // Bigger goods on the counter: at the old 0.2 m scale they were unidentifiable.
  for (let i = 0; i < 2; i += 1) {
    const prop = buildMerchandise(merchandise[(i + 1) % merchandise.length], seed + i + 61, propSet);
    prop.position.set(-1.2 + i * 2.35, counterHeight + 0.07, halfD - 0.52);
    prop.scale.setScalar(1.45);
    group.add(prop);
  }

  group.position.set(plan.shop.x, 0, plan.shop.z);
  group.rotation.y = plan.shop.yaw;
  const keeperSpot = new THREE.Vector3(0, plinth, -halfD + 1.15);
  // The bench is authored in shop space, so rotate its world position by the shop yaw.
  const localSeatX = benchX;
  const localSeatZ = halfD + 0.15;
  const cos = Math.cos(plan.shop.yaw);
  const sin = Math.sin(plan.shop.yaw);
  const bench: Seat = {
    x: plan.shop.x + localSeatX * cos + localSeatZ * sin,
    z: plan.shop.z - localSeatX * sin + localSeatZ * cos,
    // Face the counter: the bench looks toward +Z in shop space, which is the shop's own yaw.
    yaw: plan.shop.yaw,
    height: benchY + 0.045
  };
  return { group, keeperSpot, counterHeight: counterHeight + plinth, bench };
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
  kind: 'guide' | 'keeper';
  /** Seconds until this NPC may greet the player again. */
  greetCooldown: number;
  /**
   * Batch 19 §7: distance based update. NPCs far from the player are skipped entirely; near ones
   * breathe, sway, look at the player and greet them with a wave.
   */
  step(dt: number, playerX: number, playerZ: number, seconds: number): void;
  dispose(): void;
}

/**
 * Batch 19 §1 and §7: the guide and the shopkeeper are built from two different character profiles, so
 * their silhouettes differ before you see a single prop — the guide is tall, narrow shouldered and
 * slightly stooped with a long coat, the keeper is shorter, broad, deep chested and round waisted. Both
 * share the skeleton, the skinning and the animation code with the player; only proportions, colours
 * and hand props differ.
 */
const NPC_PROFILES: Record<'guide' | 'keeper', CharacterProfile> = {
  guide: {
    ...PLAYER_PROFILE_BASE,
    height: 1.82,
    shoulderWidth: 0.47,
    bodyDepth: 0.3,
    armLength: 0.72,
    legLength: 0.93,
    build: 0.84,
    waist: 1.08,
    stoop: 0.16,
    headScale: 0.96,
    quality: 'medium',
    colours: {
      skin: 0x9a6a48,
      shirt: 0x3f8f6d,
      trousers: 0x2e3d35,
      boots: 0x3a2c22,
      belt: 0x8a6a44,
      cloth: 0xd8c07a
    }
  },
  keeper: {
    ...PLAYER_PROFILE_BASE,
    height: 1.69,
    shoulderWidth: 0.64,
    bodyDepth: 0.43,
    armLength: 0.63,
    legLength: 0.82,
    build: 1.24,
    waist: 1.19,
    stoop: 0.03,
    headScale: 1.07,
    quality: 'medium',
    colours: {
      skin: 0x8a5a3c,
      shirt: 0xb4783f,
      trousers: 0x4a3626,
      boots: 0x2e2119,
      belt: 0x5d4a36,
      cloth: 0xc9a978
    }
  }
};

export const NPC_ACCESSORY_NAMES = ['hat-brim', 'hat-crown', 'apron', 'strap', 'staff', 'cuff-l', 'cuff-r', 'cap-band'] as const;

/**
 * A guide or a shopkeeper. Built from the shared skinned character, then dressed with hand made props
 * that are parented to bones, so a hat stays on the head and a staff stays in the palm through every
 * animation.
 */
export function buildNpc(kind: 'guide' | 'keeper', theme: string, quality: Quality, seed = 1): NpcRig {
  const palette = paletteFor(theme);
  const profile = NPC_PROFILES[kind];
  const rig = buildPlayer(quality, profile);
  // Vertex colours carry the outfit; the material stays neutral so the skin is not tinted too.
  rig.material.color.setHex(0xffffff);
  rig.material.roughness = 0.74;
  rig.material.clearcoat = 0.04;
  rig.material.sheen = 0.24;

  const clothMaterial = new THREE.MeshStandardMaterial({ color: kind === 'guide' ? palette.clothAccent : palette.timber, roughness: 0.9 });
  const trimMaterial = new THREE.MeshStandardMaterial({ color: kind === 'guide' ? 0x6f5a34 : 0x3d2c1f, roughness: 0.85 });
  const hatMaterial = new THREE.MeshStandardMaterial({ color: kind === 'guide' ? 0xd8c07a : 0x4b3826, roughness: 0.86 });
  const staffMaterial = new THREE.MeshStandardMaterial({ color: 0x6b4c2f, roughness: 0.82 });

  const bones = rig.character.bones;
  const accessories: THREE.Mesh[] = [];

  if (kind === 'guide') {
    // Wide brimmed traveller's hat. Reads at silhouette distance.
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.31, 0.025, 18), hatMaterial);
    brim.name = 'hat-brim';
    brim.position.set(0, 0.19, 0);
    brim.rotation.z = 0.05;
    brim.castShadow = true;
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.17, 0.15, 14), hatMaterial);
    crown.name = 'hat-crown';
    crown.position.set(0, 0.27, 0);
    crown.castShadow = true;
    bones.head.add(brim, crown);
    accessories.push(brim, crown);

    // Long coat tails over the hips: a tapered skirt that hides the hip seam and changes the outline.
    const tails = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.34, 0.5, 12, 1, true), clothMaterial);
    tails.name = 'coat-tails';
    tails.position.set(0, 0.05, -0.02);
    tails.castShadow = true;
    bones.pelvis.add(tails);
    accessories.push(tails);

    // A satchel strap across the chest.
    const strap = new THREE.Mesh(new THREE.TorusGeometry(0.29, 0.025, 6, 16, Math.PI), trimMaterial);
    strap.name = 'strap';
    strap.rotation.set(Math.PI / 2, 0, 0.35);
    strap.position.set(0, 0.02, 0.01);
    bones.spine2.add(strap);
    accessories.push(strap);

    // A walking staff in the right hand; the hand bone carries it through every clip.
    const staff = new THREE.Group();
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.026, 1.25, 6), staffMaterial);
    shaft.position.y = -0.35;
    shaft.castShadow = true;
    const crook = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.022, 6, 12, Math.PI), staffMaterial);
    crook.position.set(0, 0.26, 0.0);
    crook.rotation.set(0, 0, 0);
    staff.add(shaft, crook);
    staff.name = 'staff';
    staff.rotation.set(0.12, 0, 0);
    rig.handR.add(staff);
    accessories.push(shaft, crook);
  } else {
    // Flat cap: a low crown with a short peak. Short and wide, the opposite read to the guide's brim.
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.155, 0.16, 0.1, 14), hatMaterial);
    band.name = 'cap-band';
    band.position.set(0, 0.23, 0);
    band.castShadow = true;
    const peak = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.02, 0.16), hatMaterial);
    peak.name = 'cap-peak';
    peak.position.set(0, 0.19, 0.14);
    peak.rotation.x = 0.12;
    bones.head.add(band, peak);
    accessories.push(band, peak);

    // Apron: a broad panel from the belt to the knees, plus the neck strap that holds it up.
    const apron = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.62, 0.03), clothMaterial);
    apron.name = 'apron';
    apron.position.set(0, -0.16, 0.22);
    bones.spine1.add(apron);
    const apronBib = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.3, 0.03), clothMaterial);
    apronBib.position.set(0, 0.24, 0.19);
    apronBib.rotation.x = -0.06;
    bones.spine2.add(apronBib);
    accessories.push(apron, apronBib);

    // Rolled sleeve cuffs make the forearms read as bare and busy.
    for (const [side, bone] of [['l', bones.lowerArmL], ['r', bones.lowerArmR]] as const) {
      const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.07, 0.07, 10), trimMaterial);
      cuff.name = `cuff-${side}`;
      cuff.position.y = -0.02;
      bone.add(cuff);
      accessories.push(cuff);
    }
  }

  const group = new THREE.Group();
  group.name = `${kind}-npc`;
  group.add(rig.root);
  const motion = createMotion();
  // A stable base yaw so an idle sway can be layered on top without accumulating drift.
  const baseYaw = seed * 0.35;
  group.rotation.y = baseYaw;

  return {
    group,
    rig,
    motion,
    kind,
    greetCooldown: 2 + (seed % 5),
    step(dt, playerX, playerZ, seconds) {
      const dx = playerX - group.position.x;
      const dz = playerZ - group.position.z;
      const distance = Math.hypot(dx, dz);
      // Distance based update: beyond 45 m only the physics-free idle matters, so skip the pose work.
      if (distance > 45) return;
      this.greetCooldown = Math.max(0, this.greetCooldown - dt);
      if (distance < 3.4 && this.greetCooldown === 0) {
        rig.playClip('wave');
        this.greetCooldown = 11;
      } else if (this.greetCooldown === 0 && distance < 9 && kind === 'keeper') {
        // The keeper wipes the counter when nobody is close: a small, readable secondary action.
        rig.playClip('water');
        this.greetCooldown = 17;
      }
      if (distance < 9) rig.lookAt(new THREE.Vector3(playerX, group.position.y + 1.5, playerZ));
      else rig.lookAt(null);
      // Idle sway: a slow weight shift and a small turn toward the player, never wandering off post.
      const sway = Math.sin(seconds * 0.7 + seed) * 0.05;
      group.rotation.y = baseYaw + sway + (distance < 4 ? Math.max(-0.5, Math.min(0.5, Math.atan2(dx, dz) - baseYaw)) * 0.45 : 0);
      stepMotion(motion, dt, { moving: false, magnitude: 0, speed: 0 });
      posePlayer(rig, motion, dt);
    },
    dispose() {
      clothMaterial.dispose();
      trimMaterial.dispose();
      hatMaterial.dispose();
      staffMaterial.dispose();
      for (const mesh of accessories) mesh.geometry.dispose();
      rig.dispose();
    }
  };
}
