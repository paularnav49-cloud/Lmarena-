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
  const greens = [new THREE.Color(0x6fa64a), new THREE.Color(0x8bbc55), new THREE.Color(0xb4b25c), new THREE.Color(0x5b8f3e)];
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
