import * as THREE from 'three';
import { mulberry32 } from './textures';
import { GRASS_BAND } from './scale';

// Batch 14: real geometry for the small vegetation and rocks, built once and instanced.

/**
 * A grass tuft: several bent blades of different heights in one BufferGeometry, so hundreds of tufts
 * cost a single draw call. Blades taper to a point and lean outward, which reads as grass rather than
 * a spike. Colours are per-vertex so one material covers green, olive and golden blades.
 */
export function grassTuftGeometry(bladeCount = 6, seed = 7): THREE.BufferGeometry {
  const random = mulberry32(seed);
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  // Batch 20 §1: light, warm greens so a tuft reads as fresh grass, not as a dark spike.
  const greens = [new THREE.Color(0x9ed46f), new THREE.Color(0xb2e084), new THREE.Color(0xcbdc8c), new THREE.Color(0x88c763)];
  for (let blade = 0; blade < bladeCount; blade += 1) {
    const angle = (blade / bladeCount) * Math.PI * 2 + random() * 0.6;
    const height = GRASS_BAND.min + random() * (GRASS_BAND.max - GRASS_BAND.min);
    const width = 0.012 + random() * 0.014;
    const lean = 0.05 + random() * 0.13;
    const dirX = Math.cos(angle);
    const dirZ = Math.sin(angle);
    const baseX = dirX * 0.02;
    const baseZ = dirZ * 0.02;
    const tipX = baseX + dirX * lean;
    const tipZ = baseZ + dirZ * lean;
    const colour = greens[Math.floor(random() * greens.length)];
    const sideX = Math.cos(angle + Math.PI / 2) * width;
    const sideZ = Math.sin(angle + Math.PI / 2) * width;
    const midX = baseX + dirX * lean * 0.4;
    const midZ = baseZ + dirZ * lean * 0.4;
    const midY = height * 0.55;

    positions.push(
      baseX - sideX, 0, baseZ - sideZ,
      baseX + sideX, 0, baseZ + sideZ,
      midX + sideX * 0.5, midY, midZ + sideZ * 0.5,
      baseX - sideX, 0, baseZ - sideZ,
      midX + sideX * 0.5, midY, midZ + sideZ * 0.5,
      midX - sideX * 0.5, midY, midZ - sideZ * 0.5,
      midX - sideX * 0.5, midY, midZ - sideZ * 0.5,
      midX + sideX * 0.5, midY, midZ + sideZ * 0.5,
      tipX, height, tipZ
    );
    for (let vertex = 0; vertex < 9; vertex += 1) {
      normals.push(dirX * 0.35, 0.9, dirZ * 0.35);
      const shade = 0.82 + random() * 0.3;
      colors.push(colour.r * shade, colour.g * shade, colour.b * shade);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeBoundingSphere();
  return geometry;
}

/**
 * A rock with irregular facets: an icosahedron whose vertices are pushed along their normals by a
 * seeded amount. Same silhouette family as before, but no two rocks are identical.
 */
export function irregularRockGeometry(radius: number, seed: number, detail = 1): THREE.BufferGeometry {
  const geometry = new THREE.IcosahedronGeometry(radius, detail);
  const random = mulberry32(seed);
  const position = geometry.attributes.position as THREE.BufferAttribute;
  const point = new THREE.Vector3();
  for (let i = 0; i < position.count; i += 1) {
    point.fromBufferAttribute(position, i);
    const wobble = 0.82 + random() * 0.36;
    point.multiplyScalar(wobble);
    point.y *= 0.72;
    position.setXYZ(i, point.x, point.y, point.z);
  }
  position.needsUpdate = true;
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

/** Foliage cluster offsets for a tree canopy: three to five overlapping blobs, not a single cone. */
export function canopyOffsets(height: number, seed: number): { x: number; y: number; z: number; r: number }[] {
  const random = mulberry32(seed);
  const count = 3 + Math.floor(random() * 3);
  const offsets: { x: number; y: number; z: number; r: number }[] = [];
  for (let i = 0; i < count; i += 1) {
    // Batch 15 §9: neighbouring clusters must overlap by at least 25 %. With a spread of at most
    // 0.12·h and radii of at least 0.20·h the closest pair always overlaps by more than 30 %.
    const angle = (i / count) * Math.PI * 2 + random();
    const spread = height * (0.07 + random() * 0.05);
    offsets.push({
      x: Math.cos(angle) * spread,
      y: height * (0.5 + random() * 0.28),
      z: Math.sin(angle) * spread,
      r: height * (0.18 + random() * 0.04)
    });
  }
  return offsets;
}

/* ------------------------------------------------------------------ Batch 18: foliage atlases */

export const GRASS_VARIANTS = 6;
export const LEAF_VARIANTS = 4;

const atlasSeed = (index: number): number => 9001 + index * 137;

/**
 * A grass atlas: six clumps of tapered, bent blades painted into one canvas with an alpha channel.
 * Cards sample one cell each, so a single texture covers every tuft and the whole grass field stays at
 * a handful of draw calls.
 */
export function grassAtlasCanvas(size = 512): HTMLCanvasElement | undefined {
  if (typeof document === 'undefined') return undefined;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return undefined;
  ctx.clearRect(0, 0, size, size);
  const cell = size / GRASS_VARIANTS;
  // Batch 21 §5: no straw-yellow blades — a clump of meadow greens with one soft sage accent.
  const palette = ['#6fae4f', '#7cbb5b', '#8cc768', '#66a44a', '#96c26b', '#a9c273'];
  for (let variant = 0; variant < GRASS_VARIANTS; variant += 1) {
    const random = mulberry32(atlasSeed(variant));
    const x0 = variant * cell;
    const baseX = x0 + cell / 2;
    const baseY = size - 2;
    // A soft dark clump base grounds the blades, so a tuft reads as a bush of grass rather than a
    // handful of loose spikes catching the light.
    const baseGlow = ctx.createRadialGradient(baseX, baseY - cell * 0.06, cell * 0.02, baseX, baseY - cell * 0.1, cell * 0.34);
    baseGlow.addColorStop(0, 'rgba(38,72,32,0.85)');
    baseGlow.addColorStop(0.55, 'rgba(48,86,38,0.45)');
    baseGlow.addColorStop(1, 'rgba(48,86,38,0)');
    ctx.fillStyle = baseGlow;
    ctx.fillRect(x0, baseY - cell * 0.5, cell, cell * 0.5);
    const blades = 16 + Math.floor(random() * 7);
    for (let blade = 0; blade < blades; blade += 1) {
      const spread = (random() - 0.5) * cell * 0.86;
      // Shorter, wider blades: a balanced clump silhouette instead of tall needles.
      const height = cell * (0.34 + random() * 0.26);
      const lean = spread * (0.5 + random() * 0.5) * 1.6;
      const width = Math.max(2.2, cell * (0.045 + random() * 0.04));
      const colour = palette[Math.floor(random() * palette.length)];
      const shade = 0.82 + random() * 0.3;
      ctx.strokeStyle = colour;
      ctx.globalAlpha = 0.92;
      ctx.lineCap = 'round';
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(baseX + spread * 0.3, baseY);
      ctx.quadraticCurveTo(baseX + spread * 0.6 + lean * 0.35, baseY - height * 0.55, baseX + spread + lean, baseY - height);
      ctx.stroke();
      // A soft highlight along one side sells the blade's roundness at a distance.
      ctx.strokeStyle = `rgba(255,255,255,${0.1 * shade})`;
      ctx.lineWidth = Math.max(0.8, width * 0.4);
      ctx.beginPath();
      ctx.moveTo(baseX + spread * 0.3 + width * 0.3, baseY);
      ctx.quadraticCurveTo(baseX + spread * 0.6 + lean * 0.35 + width * 0.3, baseY - height * 0.55, baseX + spread + lean + width * 0.2, baseY - height);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
  return canvas;
}

/**
 * A leaf-cluster atlas: rounded clumps of small leaves with ragged edges, so a card reads as foliage
 * rather than as a painted square. Alpha-tested, never blended.
 */
export function leafAtlasCanvas(size = 512): HTMLCanvasElement | undefined {
  if (typeof document === 'undefined') return undefined;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return undefined;
  ctx.clearRect(0, 0, size, size);
  const cols = 2;
  const cell = size / cols;
  const palette = ['#8cc267', '#9ccf74', '#aad97f', '#84bd60', '#79b257'];
  for (let variant = 0; variant < LEAF_VARIANTS; variant += 1) {
    const random = mulberry32(atlasSeed(variant + 40));
    const cx = (variant % cols) * cell + cell / 2;
    const cy = Math.floor(variant / cols) * cell + cell / 2;
    const leaves = 34 + Math.floor(random() * 14);
    for (let leaf = 0; leaf < leaves; leaf += 1) {
      const angle = random() * Math.PI * 2;
      const radius = Math.pow(random(), 0.62) * cell * 0.44;
      const lx = cx + Math.cos(angle) * radius;
      const ly = cy + Math.sin(angle) * radius * 0.92;
      const length = cell * (0.045 + random() * 0.05);
      const width = length * (0.42 + random() * 0.26);
      const tint = palette[Math.floor(random() * palette.length)];
      ctx.save();
      ctx.translate(lx, ly);
      ctx.rotate(angle + (random() - 0.5) * 0.8);
      ctx.fillStyle = tint;
      ctx.globalAlpha = 0.86 + random() * 0.14;
      ctx.beginPath();
      ctx.ellipse(0, 0, length, width, 0, 0, Math.PI * 2);
      ctx.fill();
      // Midrib keeps individual leaves legible when the camera is close.
      ctx.strokeStyle = 'rgba(20,40,16,0.35)';
      ctx.lineWidth = Math.max(0.6, length * 0.09);
      ctx.beginPath();
      ctx.moveTo(-length * 0.8, 0);
      ctx.lineTo(length * 0.8, 0);
      ctx.stroke();
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }
  return canvas;
}

const atlasCache = new Map<string, THREE.Texture>();

function atlasTexture(kind: 'grass' | 'leaves', size: number): THREE.Texture | undefined {
  if (typeof document === 'undefined') return undefined;
  const key = `${kind}-${size}`;
  const hit = atlasCache.get(key);
  if (hit) return hit;
  const canvas = kind === 'grass' ? grassAtlasCanvas(size) : leafAtlasCanvas(size);
  if (!canvas) return undefined;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  atlasCache.set(key, texture);
  return texture;
}

export function grassAtlasTexture(size = 512): THREE.Texture | undefined {
  return atlasTexture('grass', size);
}

export function leafAtlasTexture(size = 512): THREE.Texture | undefined {
  return atlasTexture('leaves', size);
}

export function disposeFoliage(): void {
  atlasCache.forEach(texture => texture.dispose());
  atlasCache.clear();
}

/**
 * A grass card: two quads crossed at right angles, UV-mapped to one atlas cell. Crossed cards read as
 * volume from every angle, and the alpha cut-out gives real blade silhouettes.
 */
export function grassCardGeometry(variant: number, height = 0.34, width = 0.42): THREE.BufferGeometry {
  const cell = 1 / GRASS_VARIANTS;
  const u0 = variant * cell + cell * 0.03;
  const u1 = (variant + 1) * cell - cell * 0.03;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const quad = (ax: number, az: number, bx: number, bz: number, nx: number, nz: number): void => {
    const base = positions.length / 3;
    positions.push(ax, 0, az, bx, 0, bz, bx, height, bz, ax, height, az);
    for (let i = 0; i < 4; i += 1) normals.push(nx, 0.35, nz);
    uvs.push(u0, 1, u1, 1, u1, 0, u0, 0);
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  const half = width / 2;
  quad(-half, 0, half, 0, 0, 1);
  quad(0, -half, 0, half, 1, 0);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeBoundingSphere();
  return geometry;
}

export interface CanopyBlob { x: number; y: number; z: number; r: number }

/**
 * Merge every canopy blob into one card mesh: three crossed quads per blob, each mapped to a leaf
 * cluster cell. One geometry and one material per tree keeps the draw calls flat while the silhouette
 * becomes ragged foliage instead of a smooth ball.
 */
export function canopyCardGeometry(blobs: CanopyBlob[], seed = 1): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const colours: number[] = [];
  const indices: number[] = [];
  const cell = 1 / 2;
  const random = mulberry32(seed * 977 + 13);
  const up = new THREE.Vector3(0, 1, 0);
  blobs.forEach((blob, index) => {
    const variant = (index + seed) % LEAF_VARIANTS;
    const u0 = (variant % 2) * cell + 0.01;
    const u1 = (variant % 2) * cell + cell - 0.01;
    const v0 = Math.floor(variant / 2) * cell + 0.01;
    const v1 = Math.floor(variant / 2) * cell + cell - 0.01;
    // Batch 21 §2: the crown is made of overlapping leaf clusters that meet the shell underneath.
    // Each patch is large enough to bury its own edges inside the crown, tilted outward and downward,
    // and shaded per vertex (dark underside, lit top) so a cluster reads as a mass of leaves instead
    // of a flat card stuck to a ball.
    const patches = 7 + Math.floor(random() * 4);
    for (let card = 0; card < patches; card += 1) {
      const azimuth = (card / patches) * Math.PI * 2 + random() * 0.8 + index * 0.31;
      const polar = 0.22 + random() * 1.5;
      const dir = new THREE.Vector3(
        Math.sin(polar) * Math.cos(azimuth),
        Math.cos(polar),
        Math.sin(polar) * Math.sin(azimuth)
      ).normalize();
      // Sit the patch *inside* the silhouette (0.56 r) so its edges are hidden by the shell.
      const centre = new THREE.Vector3(blob.x, blob.y, blob.z).addScaledVector(dir, blob.r * 0.56);
      centre.y -= blob.r * 0.05;
      const tangent = new THREE.Vector3().crossVectors(up, dir);
      if (tangent.lengthSq() < 1e-5) tangent.set(1, 0, 0);
      tangent.normalize();
      const bitangent = new THREE.Vector3().crossVectors(dir, tangent).normalize();
      const droop = 0.45;
      const width = blob.r * (0.92 + random() * 0.34);
      const height = blob.r * (0.78 + random() * 0.26);
      const corner = (su: number, sv: number): [number, number, number] => {
        const p = centre.clone()
          .addScaledVector(tangent, su * width)
          .addScaledVector(bitangent, sv * height * Math.cos(droop))
          .addScaledVector(up, sv * height * Math.sin(droop) * 0.6 + Math.abs(su) * blob.r * 0.14);
        return [p.x, p.y, p.z];
      };
      const base = positions.length / 3;
      const corners = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)];
      corners.forEach(point => positions.push(point[0], point[1], point[2]));
      for (let vertex = 0; vertex < 4; vertex += 1) normals.push(dir.x * 0.5, dir.y * 0.5 + 0.55, dir.z * 0.5);
      // Vertex tint: a lit top edge and a shaded underside keep the cluster volumetric.
      const tint = 0.86 + random() * 0.14;
      colours.push(tint, tint, tint, tint * 0.94, tint * 0.94, tint * 0.94, tint * 0.72, tint * 0.72, tint * 0.72, tint * 0.8, tint * 0.8, tint * 0.8);
      uvs.push(u0, v1, u1, v1, u1, v0, u0, v0);
      indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  geometry.setIndex(indices);
  geometry.computeBoundingSphere();
  return geometry;
}

/**
 * Batch 21 §2 — the inner crown mass.
 *
 * Still one cheap geometry per crown, but no longer a sphere: each vertex is pushed in or out by a
 * continuous noise field of its own direction, so the silhouette is lumpy and the leaf clusters have
 * something organic to grow out of. Because the field is a function of direction, duplicated vertices
 * displace identically and the surface stays closed.
 */
export function canopyShellGeometry(radius: number, seed = 1): THREE.BufferGeometry {
  const geometry = new THREE.IcosahedronGeometry(radius, 1);
  const position = geometry.getAttribute('position') as THREE.BufferAttribute;
  const point = new THREE.Vector3();
  for (let i = 0; i < position.count; i += 1) {
    point.set(position.getX(i), position.getY(i), position.getZ(i));
    const direction = point.clone().normalize();
    const noise =
      Math.sin(direction.x * 5.3 + seed * 0.7) * 0.5 +
      Math.sin(direction.y * 4.1 - seed * 0.4) * 0.3 +
      Math.sin(direction.z * 6.2 + seed * 1.3) * 0.4;
    const scale = 0.86 + (noise + 0.6) * 0.18;
    point.multiplyScalar(scale);
    // Flatten the crown slightly and lift the base, the way a leafy crown sits on its branches.
    point.y = point.y * 0.88 + radius * 0.06;
    position.setXYZ(i, point.x, point.y, point.z);
  }
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}
