import * as THREE from 'three';
import type { Quality } from './quality';

/**
 * Batch 18: the material pipeline.
 *
 * Every surface is described by one seamless height field, and the map set is derived from it:
 *   height -> albedo (with baked AO), tangent-space normal, roughness, metalness, emissive.
 *
 * The generator is deterministic (seeded, no Math.random), periodic in both axes (lattice noise wraps
 * at its period, so tiles never seam) and cached per (kind, size). A canvas is painted at a working
 * resolution and upscaled with smoothing for the larger tiers, which keeps first-use cost bounded
 * (~65k samples per material at medium) instead of looping over every output pixel at 1024².
 *
 * There are no image files and no network access: this is the offline bake, executed in the client.
 * `scripts/bake_materials.mjs` runs the same generator headlessly to dump PNGs for inspection, so the
 * shipped look can be reviewed outside the app without shipping megabytes of textures in the APK.
 */

export type TextureKind =
  | 'grass' | 'grass-dry' | 'soil' | 'furrow' | 'bark' | 'leaves' | 'plaster' | 'roof'
  | 'wood' | 'wood-plank' | 'rock' | 'sand' | 'snow' | 'ice' | 'crystal' | 'lava' | 'grain'
  | 'iron' | 'steel' | 'leather' | 'fabric' | 'fur' | 'shell' | 'scales' | 'terrain'
  | 'pebble' | 'water' | 'detail';

/** Deterministic PRNG so a given seed always produces the same texture (and tests can rely on it). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function textureSeeds(): Record<TextureKind, number> {
  return {
    grass: 1201, 'grass-dry': 1202, soil: 1301, furrow: 1302, bark: 1401, leaves: 1501,
    plaster: 1601, roof: 1701, wood: 1801, 'wood-plank': 1802, rock: 1901, sand: 2001,
    snow: 2101, ice: 2201, crystal: 2301, lava: 2401, grain: 2501,
    iron: 2601, steel: 2602, leather: 2701, fabric: 2801, fur: 2901, shell: 3001,
    scales: 3002, terrain: 3101, pebble: 3201, water: 3301, detail: 3401
  };
}

interface Palette { base: string; dark: string; light: string; accent: string }

export const PALETTES: Record<TextureKind, Palette> = {
  grass: { base: '#5f8f3f', dark: '#3f6628', light: '#8fb85a', accent: '#c8a94e' },
  'grass-dry': { base: '#8a934e', dark: '#6a7137', light: '#bfbb72', accent: '#d8bf72' },
  soil: { base: '#6b4a30', dark: '#4a3120', light: '#8d6542', accent: '#6d6f63' },
  furrow: { base: '#63432c', dark: '#40291b', light: '#8a613e', accent: '#7c7f70' },
  bark: { base: '#6f4b31', dark: '#3d2717', light: '#9a6c46', accent: '#c39a68' },
  leaves: { base: '#41763a', dark: '#2b5427', light: '#6b9c4a', accent: '#c9b45a' },
  plaster: { base: '#e6d6b8', dark: '#c3ad8a', light: '#f6ecd6', accent: '#b08e63' },
  roof: { base: '#b3583f', dark: '#83392a', light: '#d47b58', accent: '#6d2f22' },
  wood: { base: '#95704a', dark: '#6a4b2f', light: '#bd946a', accent: '#4f351f' },
  'wood-plank': { base: '#9a744c', dark: '#6d4d31', light: '#c19a6f', accent: '#523823' },
  rock: { base: '#8b8d86', dark: '#5f625c', light: '#b4b6ac', accent: '#77694f' },
  sand: { base: '#ddc393', dark: '#bfa273', light: '#efdcb4', accent: '#a68a5f' },
  snow: { base: '#e8f1f6', dark: '#c3d4de', light: '#ffffff', accent: '#a9c3d2' },
  ice: { base: '#cfe8f4', dark: '#9dc4d8', light: '#eefaff', accent: '#7fb0c9' },
  crystal: { base: '#a993ee', dark: '#7b64c4', light: '#d9cdff', accent: '#63d3e0' },
  lava: { base: '#3a2d2a', dark: '#201816', light: '#5d4a44', accent: '#ff6a2a' },
  grain: { base: '#808080', dark: '#6a6a6a', light: '#969696', accent: '#7c7c7c' },
  iron: { base: '#63696f', dark: '#43484d', light: '#8a9198', accent: '#a8b0b8' },
  steel: { base: '#aab2b9', dark: '#7d858c', light: '#ccd3d8', accent: '#eef3f6' },
  leather: { base: '#7a5334', dark: '#54371f', light: '#a2744b', accent: '#3d2617' },
  fabric: { base: '#c2ab84', dark: '#9c8867', light: '#ded0ae', accent: '#7d6a4d' },
  fur: { base: '#b98a5c', dark: '#8a6240', light: '#dbb389', accent: '#6b4a30' },
  shell: { base: '#8f9a6a', dark: '#68714b', light: '#b6be92', accent: '#4f5637' },
  scales: { base: '#8a7fbf', dark: '#675e93', light: '#b0a6e0', accent: '#4d4570' },
  terrain: { base: '#7f8f5c', dark: '#5f7045', light: '#a3b07a', accent: '#b3a06a' },
  pebble: { base: '#9a9a92', dark: '#74746d', light: '#c0c0b6', accent: '#6d6353' },
  water: { base: '#6a9fb5', dark: '#4c7d94', light: '#9cc6d6', accent: '#e6f4f8' },
  // Bright and low-contrast: the detail map multiplies per-vertex biome colour, so it must add
  // grain without shading the island. Nothing darker than ~0.78 here.
  detail: { base: '#f2f2ec', dark: '#d2d2c8', light: '#ffffff', accent: '#e4e4da' }
};

/** Base roughness / metalness per material family. */
export const PHYSICAL: Record<TextureKind, { roughness: number; metalness: number; normal: number }> = {
  grass: { roughness: 0.9, metalness: 0.0, normal: 1.1 },
  'grass-dry': { roughness: 0.94, metalness: 0.0, normal: 1.0 },
  soil: { roughness: 0.95, metalness: 0.0, normal: 1.6 },
  furrow: { roughness: 0.95, metalness: 0.0, normal: 1.7 },
  bark: { roughness: 0.88, metalness: 0.0, normal: 2.3 },
  leaves: { roughness: 0.75, metalness: 0.0, normal: 1.5 },
  plaster: { roughness: 0.92, metalness: 0.0, normal: 0.6 },
  roof: { roughness: 0.82, metalness: 0.0, normal: 1.4 },
  wood: { roughness: 0.72, metalness: 0.0, normal: 1.2 },
  'wood-plank': { roughness: 0.75, metalness: 0.0, normal: 1.2 },
  rock: { roughness: 0.84, metalness: 0.02, normal: 2.4 },
  sand: { roughness: 0.9, metalness: 0.0, normal: 0.8 },
  snow: { roughness: 0.62, metalness: 0.0, normal: 0.5 },
  ice: { roughness: 0.18, metalness: 0.02, normal: 1.2 },
  crystal: { roughness: 0.14, metalness: 0.05, normal: 1.9 },
  lava: { roughness: 0.7, metalness: 0.0, normal: 1.4 },
  grain: { roughness: 0.5, metalness: 0.2, normal: 0.5 },
  iron: { roughness: 0.46, metalness: 0.82, normal: 1.1 },
  steel: { roughness: 0.3, metalness: 0.9, normal: 0.8 },
  leather: { roughness: 0.72, metalness: 0.0, normal: 1.5 },
  fabric: { roughness: 0.96, metalness: 0.0, normal: 0.9 },
  fur: { roughness: 0.86, metalness: 0.0, normal: 1.7 },
  shell: { roughness: 0.44, metalness: 0.05, normal: 1.6 },
  scales: { roughness: 0.4, metalness: 0.25, normal: 1.9 },
  terrain: { roughness: 0.9, metalness: 0.0, normal: 1.1 },
  pebble: { roughness: 0.8, metalness: 0.02, normal: 1.8 },
  water: { roughness: 0.15, metalness: 0.0, normal: 1.0 },
  detail: { roughness: 0.9, metalness: 0.0, normal: 1.3 }
};

/** Kinds that emit light of their own. */
export const EMISSIVE_KINDS = new Set<TextureKind>(['lava', 'crystal']);

// Batch 15 §12: deeper source textures per tier, each with a hard memory ceiling.
export const TEXTURE_SIZE: Record<Quality, number> = { low: 256, medium: 512, high: 1024 };
export const TEXTURE_BUDGET_MB: Record<Quality, number> = { low: 48, medium: 96, high: 160 };
const MIP_FACTOR = 1.34;
export const textureMemoryMb = (size: number, count: number): number => (size * size * 4 * MIP_FACTOR * Math.max(0, count)) / (1024 * 1024);
/** Largest tier size that keeps `count` cached surfaces inside the tier's ceiling. */
export function budgetedTextureSize(quality: Quality, count: number): number {
  let size = TEXTURE_SIZE[quality];
  while (size > 128 && textureMemoryMb(size, count + 1) > TEXTURE_BUDGET_MB[quality]) size /= 2;
  return size;
}

/* ------------------------------------------------------------------ seamless noise */

const hashCell = (x: number, y: number, seed: number): number => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

/** Value noise with a hard period: lattice coordinates wrap, so the field tiles exactly. */
function noise2(x: number, y: number, period: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const wrap = (value: number): number => ((value % period) + period) % period;
  const x0 = wrap(xi);
  const x1 = wrap(xi + 1);
  const y0 = wrap(yi);
  const y1 = wrap(yi + 1);
  const a = hashCell(x0, y0, seed);
  const b = hashCell(x1, y0, seed);
  const c = hashCell(x0, y1, seed);
  const d = hashCell(x1, y1, seed);
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}

/** Octave sum. Every octave doubles the lattice period, so the whole field still tiles. */
function fbm(u: number, v: number, period: number, octaves: number, seed: number, gain = 0.5): number {
  let amplitude = 1;
  let total = 0;
  let norm = 0;
  let frequency = 1;
  for (let octave = 0; octave < octaves; octave += 1) {
    total += noise2(u * period * frequency, v * period * frequency, period * frequency, seed + octave * 101) * amplitude;
    norm += amplitude;
    amplitude *= gain;
    frequency *= 2;
  }
  return total / norm;
}

/** Ridged noise: good for cracks, bark fissures and faceted crystal. */
function ridged(u: number, v: number, period: number, octaves: number, seed: number): number {
  const n = fbm(u, v, period, octaves, seed, 0.55);
  return 1 - Math.abs(n * 2 - 1);
}

/** Cheap cellular pattern: distance to the nearest of jittered cell centres, wrapped. */
function cells(u: number, v: number, count: number, seed: number): { edge: number; id: number } {
  const cx = Math.floor(u * count);
  const cy = Math.floor(v * count);
  let best = 1e9;
  let id = 0;
  for (let oy = -1; oy <= 1; oy += 1) {
    for (let ox = -1; ox <= 1; ox += 1) {
      const gx = cx + ox;
      const gy = cy + oy;
      const wx = ((gx % count) + count) % count;
      const wy = ((gy % count) + count) % count;
      const jx = hashCell(wx, wy, seed);
      const jy = hashCell(wx, wy, seed + 7);
      const px = (gx + jx) / count;
      const py = (gy + jy) / count;
      const dx = u - px;
      const dy = v - py;
      const distance = Math.hypot(dx, dy);
      if (distance < best) { best = distance; id = hashCell(wx, wy, seed + 13); }
    }
  }
  return { edge: Math.min(1, best * count), id };
}

/* ------------------------------------------------------------------ height fields */

const smoothstep = (edge0: number, edge1: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
};

function heightAt(kind: TextureKind, u: number, v: number, seed: number): number {
  switch (kind) {
    case 'wood':
    case 'wood-plank': {
      // Grain runs along V so a cylinder's UVs put it along a tool handle.
      const warp = fbm(u, v, 4, 3, seed) * 0.35;
      const rings = Math.sin(((kind === 'wood-plank' ? v * 9 : u * 22) + warp * 9) * Math.PI * 2) * 0.5 + 0.5;
      const fibre = fbm(u * 6, v * 0.6, 32, 3, seed + 3);
      const plank = kind === 'wood-plank' ? smoothstep(0.02, 0.08, Math.abs(((v * 3) % 1) - 0.5)) : 1;
      return (0.55 * rings + 0.3 * fibre + 0.15 * plank) * 0.75 + 0.2;
    }
    case 'bark': {
      const ridges = ridged(u * 1.0, v * 0.28, 6, 4, seed);
      const fibres = fbm(u * 4, v * 1.2, 24, 3, seed + 9);
      const cracks = 1 - smoothstep(0.0, 0.16, Math.abs(fbm(u, v, 5, 3, seed + 21) - 0.5));
      return Math.min(1, ridges * 0.65 + fibres * 0.25 + cracks * 0.35);
    }
    case 'leaves': {
      const clusters = cells(u, v, 7, seed);
      const lumps = fbm(u, v, 8, 4, seed + 5);
      const fine = fbm(u * 8, v * 8, 40, 2, seed + 11);
      return Math.min(1, smoothstep(0.0, 0.55, 1 - clusters.edge) * 0.55 + lumps * 0.3 + fine * 0.15);
    }
    case 'grass':
    case 'grass-dry': {
      const blades = ridged(u * 2, v * 6, 26, 3, seed);
      const clumps = fbm(u, v, 6, 3, seed + 2);
      return 0.45 * blades + 0.35 * clumps + 0.2 * fbm(u * 10, v * 10, 48, 2, seed + 4);
    }
    case 'soil':
    case 'furrow': {
      const lumps = fbm(u, v, 6, 4, seed);
      const stones = ridged(u, v, 14, 2, seed + 6);
      const furrow = kind === 'furrow' ? Math.sin(v * Math.PI * 8) * 0.5 + 0.5 : 0.5;
      return 0.5 * lumps + 0.3 * stones + 0.2 * furrow;
    }
    case 'sand':
    case 'pebble': {
      const ripples = Math.sin((u * 14 + fbm(u, v, 5, 2, seed) * 2.5) * Math.PI * 2) * 0.5 + 0.5;
      const grit = fbm(u * 14, v * 14, 60, 2, seed + 3);
      const pebbles = kind === 'pebble' ? smoothstep(0.55, 0.95, cells(u, v, 9, seed).edge > 0.5 ? 0 : 1 - cells(u, v, 9, seed).edge) : 0;
      return Math.min(1, 0.35 * ripples + 0.45 * grit + (kind === 'pebble' ? 0.45 * pebbles : 0));
    }
    case 'rock': {
      const big = fbm(u, v, 4, 5, seed);
      const cracks = 1 - smoothstep(0.0, 0.1, Math.abs(fbm(u, v, 7, 3, seed + 17) - 0.5));
      return Math.min(1, big * 0.7 + ridged(u, v, 9, 3, seed + 5) * 0.2 + cracks * 0.25);
    }
    case 'plaster': {
      const trowel = fbm(u, v, 10, 3, seed + 2);
      return 0.55 + trowel * 0.3 + fbm(u * 6, v * 6, 40, 2, seed) * 0.15;
    }
    case 'roof': {
      const courses = ((v * 7) % 1);
      const slope = 1 - Math.abs(courses - 0.5) * 2;
      const tiles = ((u * 11) % 1);
      const joint = smoothstep(0.0, 0.08, Math.min(tiles, 1 - tiles));
      return Math.min(1, 0.45 + slope * 0.3 + joint * 0.25 + fbm(u, v, 20, 2, seed) * 0.12);
    }
    case 'snow': {
      return 0.62 + fbm(u, v, 3, 4, seed) * 0.3 + fbm(u * 4, v * 4, 18, 2, seed + 8) * 0.08;
    }
    case 'ice': {
      const cracks = 1 - smoothstep(0.0, 0.08, Math.abs(ridged(u, v, 4, 3, seed) - 0.5));
      return 0.55 + fbm(u, v, 5, 3, seed + 2) * 0.25 + cracks * 0.2;
    }
    case 'crystal': {
      const facet = cells(u, v, 5, seed);
      const bevel = smoothstep(0.0, 0.35, facet.edge);
      return 0.35 + bevel * 0.45 + facet.id * 0.2;
    }
    case 'lava': {
      const crust = fbm(u, v, 5, 4, seed);
      const cracks = 1 - smoothstep(0.0, 0.09, Math.abs(fbm(u, v, 6, 3, seed + 4) - 0.5));
      return Math.min(1, crust * 0.6 + cracks * 0.6);
    }
    case 'iron': {
      const pits = ridged(u, v, 18, 3, seed);
      return 0.5 + pits * 0.28 + fbm(u * 3, v * 3, 30, 2, seed + 3) * 0.12;
    }
    case 'steel': {
      const brushed = fbm(u * 1.0, v * 30, 40, 2, seed);
      return 0.62 + brushed * 0.18 + fbm(u, v, 10, 2, seed + 9) * 0.08;
    }
    case 'grain': {
      return 0.5 + fbm(u, v, 12, 3, seed) * 0.4;
    }
    case 'leather': {
      const grain = cells(u, v, 11, seed);
      return 0.45 + (1 - grain.edge) * 0.35 + fbm(u, v, 20, 2, seed + 2) * 0.12;
    }
    case 'fabric': {
      const weave = Math.sin(u * Math.PI * 22) * Math.sin(v * Math.PI * 22) * 0.5 + 0.5;
      return 0.5 + weave * 0.3 + fbm(u, v, 16, 2, seed) * 0.12;
    }
    case 'fur': {
      const strands = fbm(u * 18, v * 2.5, 44, 3, seed);
      return 0.4 + strands * 0.45 + fbm(u, v, 5, 3, seed + 5) * 0.15;
    }
    case 'shell': {
      const growth = Math.sin((v * 12 + fbm(u, v, 4, 2, seed) * 2) * Math.PI * 2) * 0.5 + 0.5;
      const plates = smoothstep(0.2, 0.5, cells(u, v, 6, seed + 3).edge);
      return 0.35 + growth * 0.35 + plates * 0.25;
    }
    case 'scales': {
      const grid = Math.sin(u * Math.PI * 18) * Math.sin(v * Math.PI * 18);
      return 0.45 + (grid * 0.5 + 0.5) * 0.4 + fbm(u, v, 12, 2, seed) * 0.1;
    }
    case 'terrain': {
      const macro = fbm(u, v, 4, 4, seed);
      const micro = fbm(u * 8, v * 8, 32, 3, seed + 3);
      const stones = ridged(u, v, 16, 2, seed + 11);
      return 0.45 * macro + 0.35 * micro + 0.2 * stones;
    }
    case 'water': {
      // Interfering wave trains, periodic in both axes: reads as chop, not as scrolling noise.
      const a = Math.sin((u * 3 + v * 1.5) * Math.PI * 2) * 0.5 + 0.5;
      const b = Math.sin((u * -2 + v * 4) * Math.PI * 2) * 0.5 + 0.5;
      const c = Math.sin((u * 5 + v * -3) * Math.PI * 2 + 1.7) * 0.5 + 0.5;
      return (a * 0.4 + b * 0.35 + c * 0.25) * 0.7 + fbm(u, v, 8, 3, seed) * 0.3;
    }
    case 'detail': {
      // Neutral ground grain: fine octaves for the camera, soft clumps for distance, a few stones.
      const grain = fbm(u * 9, v * 9, 44, 3, seed + 2);
      const clumps = fbm(u, v, 5, 3, seed + 6);
      const stoneCells = cells(u * 1.7, v * 1.7, 11, seed + 13);
      const stones = smoothstep(0.76, 0.96, 1 - stoneCells.edge) * 0.55;
      return Math.min(1, 0.46 * grain + 0.38 * clumps + 0.16 * stones);
    }
    default:
      return fbm(u, v, 8, 3, seed);
  }
}

/* ------------------------------------------------------------------ map painting */

type MapKind = 'albedo' | 'normal' | 'roughness' | 'metalness' | 'emissive' | 'height';

interface Maps {
  albedo: HTMLCanvasElement;
  normal: HTMLCanvasElement;
  roughness: HTMLCanvasElement;
  metalness?: HTMLCanvasElement;
  emissive?: HTMLCanvasElement;
  height: HTMLCanvasElement;
}

const canvasOf = (size: number): HTMLCanvasElement => {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  return canvas;
};

const BLUR_RADIUS = 2;

/** One material's maps, painted from a single height field. */
/** A wrapped, normalised height field for one material at working resolution. Exported for tests. */
export interface HeightField { size: number; data: Float32Array }

export function heightField(kind: TextureKind, size = 256): HeightField {
  const seed = textureSeeds()[kind];
  const n = Math.min(512, Math.max(128, Math.round(size / 2)));
  const data = new Float32Array(n * n);
  for (let y = 0; y < n; y += 1) {
    for (let x = 0; x < n; x += 1) {
      data[y * n + x] = Math.max(0, Math.min(1, heightAt(kind, x / n, y / n, seed)));
    }
  }
  return { size: n, data };
}

/**
 * The unit tangent-space normal at one texel, from a Sobel filter over the wrapped height field.
 * The z component is always positive, which is what makes this a legal tangent-space normal map and
 * not an accidentally-encoded height map (the failure mode this batch explicitly forbids).
 */
export function normalSample(field: HeightField, x: number, y: number, kind: TextureKind): [number, number, number] {
  const n = field.size;
  const at = (dx: number, dy: number): number => field.data[(((y + dy) % n + n) % n) * n + (((x + dx) % n + n) % n)];
  const dx = (at(1, -1) + 2 * at(1, 0) + at(1, 1)) - (at(-1, -1) + 2 * at(-1, 0) + at(-1, 1));
  const dy = (at(-1, 1) + 2 * at(0, 1) + at(1, 1)) - (at(-1, -1) + 2 * at(0, -1) + at(1, -1));
  const nx = -dx * PHYSICAL[kind].normal;
  const ny = -dy * PHYSICAL[kind].normal;
  const length = Math.hypot(nx, ny, 1) || 1;
  return [nx / length, ny / length, 1 / length];
}

/**
 * The pure pixel stage: every map for one material, as raw RGBA byte arrays, with no canvas involved.
 *
 * Keeping this free of DOM calls is what makes the offline bake (`scripts/bake_materials.mjs`) run the
 * *same* code as the runtime, and what lets the tests inspect real normal-map bytes in jsdom. The only
 * thing paintMaps() adds is rasterisation and mip-friendly upscaling.
 */
export interface MaterialPixels {
  size: number;
  albedo: Uint8ClampedArray;
  normal: Uint8ClampedArray;
  roughness: Uint8ClampedArray;
  height: Uint8ClampedArray;
  metalness?: Uint8ClampedArray;
  emissive?: Uint8ClampedArray;
}

export function paintPixels(kind: TextureKind, size: number): MaterialPixels {
  const field = heightField(kind, size);
  const n = field.size;
  const height = field.data;

  // Low-frequency copy stands in for the ambient occlusion term: concavities darken, ridges lift.
  const blurred = new Float32Array(n * n);
  for (let y = 0; y < n; y += 1) {
    for (let x = 0; x < n; x += 1) {
      let sum = 0;
      let count = 0;
      for (let oy = -BLUR_RADIUS; oy <= BLUR_RADIUS; oy += 1) {
        for (let ox = -BLUR_RADIUS; ox <= BLUR_RADIUS; ox += 1) {
          const sx = ((x + ox) % n + n) % n;
          const sy = ((y + oy) % n + n) % n;
          sum += height[sy * n + sx];
          count += 1;
        }
      }
      blurred[y * n + x] = sum / count;
    }
  }

  const palette = PALETTES[kind];
  const dark = new THREE.Color(palette.dark);
  const light = new THREE.Color(palette.light);
  const accent = new THREE.Color(palette.accent);
  const physical = PHYSICAL[kind];
  const emissiveKind = EMISSIVE_KINDS.has(kind);

  const albedo = new Uint8ClampedArray(n * n * 4);
  const normal = new Uint8ClampedArray(n * n * 4);
  const roughness = new Uint8ClampedArray(n * n * 4);
  const heightOut = new Uint8ClampedArray(n * n * 4);
  const metalness = physical.metalness > 0.01 ? new Uint8ClampedArray(n * n * 4) : undefined;
  const emissive = emissiveKind ? new Uint8ClampedArray(n * n * 4) : undefined;

  const colour = new THREE.Color();
  const accentMix = new THREE.Color();

  for (let y = 0; y < n; y += 1) {
    for (let x = 0; x < n; x += 1) {
      const index = y * n + x;
      const h = height[index];
      const ao = 1 - Math.max(0, blurred[index] - h) * 1.6 + Math.max(0, h - blurred[index]) * 0.35;
      // Albedo stays close to neutral so material.color can tint every instance of the shared map.
      colour.copy(dark).lerp(light, h * 0.85 + 0.1);
      accentMix.copy(accent).lerp(colour, 0.65);
      colour.lerp(accentMix, 0.18);
      const shade = Math.max(0.35, Math.min(1.18, 0.7 + h * 0.45)) * Math.max(0.55, Math.min(1.08, ao));
      const offset = index * 4;
      albedo[offset] = Math.round(Math.min(255, colour.r * shade * 235));
      albedo[offset + 1] = Math.round(Math.min(255, colour.g * shade * 235));
      albedo[offset + 2] = Math.round(Math.min(255, colour.b * shade * 235));
      albedo[offset + 3] = 255;

      // Sobel on the wrapped height field -> tangent-space normal (shared with normalSample()).
      const [nx, ny, nz] = normalSample(field, x, y, kind);
      normal[offset] = Math.round((nx * 0.5 + 0.5) * 255);
      normal[offset + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      normal[offset + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      normal[offset + 3] = 255;

      // Roughness: micro cavities are rougher, polished ridges are smoother.
      const rough = Math.max(0.05, Math.min(1, physical.roughness + (0.5 - h) * 0.22 - (blurred[index] - 0.5) * 0.1));
      const roughValue = Math.round(rough * 255);
      roughness[offset] = roughValue;
      roughness[offset + 1] = roughValue;
      roughness[offset + 2] = roughValue;
      roughness[offset + 3] = 255;

      if (metalness) {
        const metal = Math.max(0, Math.min(1, physical.metalness + (h - 0.5) * 0.25));
        const metalValue = Math.round(metal * 255);
        metalness[offset] = metalValue;
        metalness[offset + 1] = metalValue;
        metalness[offset + 2] = metalValue;
        metalness[offset + 3] = 255;
      }

      if (emissive) {
        const glow = emissiveKind ? Math.max(0, Math.min(1, smoothstep(0.55, 0.9, h) * 0.9 + (kind === 'lava' ? Math.max(0, 0.85 - h) * 0.6 : 0))) : 0;
        const level = Math.round(glow * 255);
        emissive[offset] = level;
        emissive[offset + 1] = Math.round(level * (kind === 'lava' ? 0.42 : 0.62));
        emissive[offset + 2] = Math.round(level * (kind === 'lava' ? 0.18 : 0.85));
        emissive[offset + 3] = 255;
      }

      const heightValue = Math.round(h * 255);
      heightOut[offset] = heightValue;
      heightOut[offset + 1] = heightValue;
      heightOut[offset + 2] = heightValue;
      heightOut[offset + 3] = 255;
    }
  }

  return { size: n, albedo, normal, roughness, height: heightOut, metalness, emissive };
}

function paintMaps(kind: TextureKind, size: number): Maps {
  const pixels = paintPixels(kind, size);
  const n = pixels.size;

  const surface = (data: Uint8ClampedArray, target: number): HTMLCanvasElement => {
    const small = canvasOf(n);
    const ctx = small.getContext('2d');
    if (ctx) {
      const image = ctx.createImageData(n, n);
      image.data.set(data);
      ctx.putImageData(image, 0, 0);
    }
    if (n === target) return small;
    const canvas = canvasOf(target);
    const upscaleContext = canvas.getContext('2d');
    if (upscaleContext) {
      upscaleContext.imageSmoothingEnabled = true;
      upscaleContext.imageSmoothingQuality = 'high';
      upscaleContext.drawImage(small, 0, 0, target, target);
    }
    return upscaleContext ? canvas : small;
  };

  const maps: Maps = {
    albedo: surface(pixels.albedo, size),
    normal: surface(pixels.normal, Math.max(128, Math.round(size / 2))),
    roughness: surface(pixels.roughness, Math.max(128, Math.round(size / 4))),
    height: surface(pixels.height, Math.max(64, Math.round(size / 4)))
  };
  if (pixels.metalness) maps.metalness = surface(pixels.metalness, Math.max(64, Math.round(size / 4)));
  if (pixels.emissive) maps.emissive = surface(pixels.emissive, Math.max(128, Math.round(size / 2)));
  return maps;
}

/* ------------------------------------------------------------------ texture caches */

interface MapSet {
  albedo: THREE.Texture;
  normal: THREE.Texture;
  roughness: THREE.Texture;
  metalness?: THREE.Texture;
  emissive?: THREE.Texture;
  height: THREE.Texture;
  /** Approximate VRAM for the whole set, mipmaps included. */
  memoryMb: number;
}

const mapCache = new Map<string, MapSet>();
const textureCache = new Map<string, THREE.Texture>();

const configure = (texture: THREE.Texture, repeat: number, colour: boolean): THREE.Texture => {
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeat, repeat);
  texture.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
};

/** The complete map set for a material, cached per kind and pixel size. */
/**
 * Batch 18 budget guard: only the surfaces the camera gets close to keep a 1024 px albedo on the high
 * tier. Everything else stops at 512, which is indistinguishable at arm's length and saves most of the
 * texture memory the high tier would otherwise spend (measured in the batch report).
 */
const FULL_RES_KINDS = new Set<TextureKind>(['detail', 'bark', 'leaves', 'rock', 'sand', 'snow']);
const MAX_ALBEDO = 512;

export function materialMaps(kind: TextureKind, size = 256, repeat = 1): MapSet | undefined {
  if (typeof document === 'undefined') return undefined;
  if (!FULL_RES_KINDS.has(kind)) size = Math.min(size, MAX_ALBEDO);
  const pixelKey = `${kind}-${size}`;
  let set = mapCache.get(pixelKey);
  if (!set) {
    try {
      const maps = paintMaps(kind, size);
      const toTexture = (canvas: HTMLCanvasElement, colour: boolean): THREE.Texture => {
        const texture = new THREE.CanvasTexture(canvas);
        configure(texture, 1, colour);
        return texture;
      };
      const albedo = toTexture(maps.albedo, true);
      const normal = toTexture(maps.normal, false);
      const roughness = toTexture(maps.roughness, false);
      const metalness = maps.metalness ? toTexture(maps.metalness, false) : undefined;
      const emissive = maps.emissive ? toTexture(maps.emissive, true) : undefined;
      const height = toTexture(maps.height, false);
      const memoryMb =
        textureMemoryMb(maps.albedo.width, 1) +
        textureMemoryMb(maps.normal.width, 1) +
        textureMemoryMb(maps.roughness.width, 1) +
        (metalness ? textureMemoryMb(maps.metalness!.width, 1) : 0) +
        (emissive ? textureMemoryMb(maps.emissive!.width, 1) : 0) +
        textureMemoryMb(maps.height.width, 1);
      set = { albedo, normal, roughness, metalness, emissive, height, memoryMb };
      mapCache.set(pixelKey, set);
    } catch {
      return undefined;
    }
  }
  // repeat lives on the texture object; a repeated variant shares the painted pixels but is cheap to
  // create because the canvas is already in the cache.
  const repeatKey = `${pixelKey}-${repeat}`;
  const hit = textureCache.get(repeatKey);
  if (hit) {
    return mapCache.get(`${kind}-${size}-set-${repeat}`) as MapSet | undefined;
  }
  if (repeat === 1) {
    mapCache.set(`${kind}-${size}-set-${repeat}`, set);
    textureCache.set(repeatKey, set.albedo);
    return set;
  }
  const clone = (texture: THREE.Texture): THREE.Texture => {
    const copy = texture.clone();
    copy.needsUpdate = true;
    configure(copy, repeat, texture.colorSpace === THREE.SRGBColorSpace);
    return copy;
  };
  const repeated: MapSet = {
    albedo: clone(set.albedo),
    normal: clone(set.normal),
    roughness: clone(set.roughness),
    metalness: set.metalness ? clone(set.metalness) : undefined,
    emissive: set.emissive ? clone(set.emissive) : undefined,
    height: clone(set.height),
    memoryMb: set.memoryMb
  };
  mapCache.set(`${kind}-${size}-set-${repeat}`, repeated);
  textureCache.set(repeatKey, repeated.albedo);
  return repeated;
}

/** A tileable albedo CanvasTexture for the given surface, cached per kind, size and repeat. */
export function texture(kind: TextureKind, size = 256, repeat = 1): THREE.Texture | undefined {
  const set = materialMaps(kind, size, repeat);
  return set?.albedo;
}

/** Height map, kept for callers that want displacement or their own shading. */
export function bumpTexture(kind: TextureKind, size = 256, repeat = 1): THREE.Texture | undefined {
  return materialMaps(kind, size, repeat)?.height;
}

export function normalTexture(kind: TextureKind, size = 256, repeat = 1): THREE.Texture | undefined {
  return materialMaps(kind, size, repeat)?.normal;
}

export function roughnessTexture(kind: TextureKind, size = 256, repeat = 1): THREE.Texture | undefined {
  return materialMaps(kind, size, repeat)?.roughness;
}

export function metalnessTexture(kind: TextureKind, size = 256, repeat = 1): THREE.Texture | undefined {
  return materialMaps(kind, size, repeat)?.metalness;
}

export function emissiveTexture(kind: TextureKind, size = 256, repeat = 1): THREE.Texture | undefined {
  return materialMaps(kind, size, repeat)?.emissive;
}

/**
 * A seamless greyscale noise texture (foam, caustics, wind masks). Periodic fBm, no colour management.
 * 256 px is plenty: it is sampled at two scales and scrolled, so resolution buys nothing but memory.
 */
export function foamTexture(size = 256): THREE.Texture | undefined {
  if (typeof document === 'undefined') return undefined;
  const key = `foam-${size}`;
  const hit = mapCache.get(key);
  if (hit) return hit.height;
  const canvas = canvasOf(size);
  const ctx = canvas.getContext('2d');
  if (!ctx) return undefined;
  const image = ctx.createImageData(size, size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const v = y / size;
      const value = fbm(u, v, 4, 5, 7717, 0.55) * 0.7 + ridged(u, v, 7, 3, 8803) * 0.3;
      const level = Math.round(Math.min(1, Math.max(0, value)) * 255);
      const offset = (y * size + x) * 4;
      image.data[offset] = level;
      image.data[offset + 1] = level;
      image.data[offset + 2] = level;
      image.data[offset + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  configure(texture, 1, false);
  mapCache.set(key, { albedo: texture, normal: texture, roughness: texture, height: texture, memoryMb: textureMemoryMb(size, 1) });
  return texture;
}

/** The ocean's detail normals: one seamless chop map, sampled twice at different scales. */
export function waterNormalTexture(size = 256): THREE.Texture | undefined {
  return materialMaps('water', size, 1)?.normal;
}

/**
 * A textured standard material driven by the full map set. When canvas is unavailable (tests, very
 * old webviews) it falls back to the flat colour, so gameplay never depends on the texture path.
 */
export function surfaceMaterial(options: {
  kind: TextureKind;
  color: number;
  roughness?: number;
  metalness?: number;
  repeat?: number;
  size?: number;
  emissive?: number;
  emissiveIntensity?: number;
  transparent?: boolean;
  opacity?: number;
  envMapIntensity?: number;
  /** Kept for compatibility: drives normalScale instead of the old bumpScale. */
  bump?: number;
  normalScale?: number;
}): THREE.MeshStandardMaterial {
  const size = options.size ?? 256;
  const repeat = options.repeat ?? 1;
  const maps = materialMaps(options.kind, size, repeat);
  const physical = PHYSICAL[options.kind];
  const material = new THREE.MeshStandardMaterial({
    color: options.color,
    roughness: options.roughness ?? physical.roughness,
    metalness: options.metalness ?? physical.metalness,
    emissive: options.emissive ?? 0x000000,
    emissiveIntensity: options.emissiveIntensity ?? 0,
    transparent: options.transparent ?? false,
    opacity: options.opacity ?? 1,
    envMapIntensity: options.envMapIntensity ?? 0.9
  });
  if (!maps) return material;
  material.map = maps.albedo;
  material.normalMap = maps.normal;
  const strength = options.normalScale ?? Math.min(2.5, (options.bump ?? 0.03) * 26 + 0.7);
  material.normalScale.set(strength, strength);
  material.roughnessMap = maps.roughness;
  if (maps.metalness && material.metalness > 0.01) material.metalnessMap = maps.metalness;
  if (maps.emissive) {
    material.emissiveMap = maps.emissive;
    material.emissiveIntensity = options.emissiveIntensity ?? 1.1;
    if (!options.emissive) material.emissive.set(options.kind === 'lava' ? 0xff6a2a : 0x8f7bd8);
  }
  return material;
}

export function disposeTextures(): void {
  const disposed = new Set<THREE.Texture>();
  mapCache.forEach(set => {
    for (const texture of [set.albedo, set.normal, set.roughness, set.metalness, set.emissive, set.height]) {
      if (texture && !disposed.has(texture)) {
        texture.dispose();
        disposed.add(texture);
      }
    }
  });
  mapCache.clear();
  textureCache.clear();
}

export function textureCacheSize(): number {
  return textureCache.size;
}

/** Diagnostics used by the tests and the performance report. */
export function textureStats(): { materials: number; textures: number; memoryMb: number; sizes: Record<number, number> } {
  const unique = new Set<string>();
  const sizes: Record<number, number> = {};
  let memory = 0;
  const seen = new Set<MapSet>();
  mapCache.forEach((set, key) => {
    if (key.includes('-set-') || seen.has(set)) return;
    seen.add(set);
    for (const texture of [set.albedo, set.normal, set.roughness, set.metalness, set.emissive, set.height]) {
      if (!texture || unique.has(texture.uuid)) continue;
      unique.add(texture.uuid);
      const width = (texture.image as HTMLCanvasElement | undefined)?.width ?? 0;
      sizes[width] = (sizes[width] ?? 0) + 1;
    }
    memory += set.memoryMb;
  });
  return { materials: seen.size, textures: unique.size, memoryMb: memory, sizes };
}

export type { MapKind };
