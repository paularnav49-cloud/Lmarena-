import * as THREE from 'three';
import type { Quality } from './quality';

// Batch 14 section 5: every surface texture is generated procedurally on the device at load time.
// No image files, no network, no paid assets. Textures are cached per (kind, size) so the whole
// island shares a handful of GPU textures and a handful of draw calls.

export type TextureKind =
  | 'grass' | 'grass-dry' | 'soil' | 'furrow' | 'bark' | 'leaves' | 'plaster' | 'roof'
  | 'wood' | 'rock' | 'sand' | 'snow' | 'ice' | 'crystal' | 'lava' | 'grain';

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
    plaster: 1601, roof: 1701, wood: 1801, rock: 1901, sand: 2001, snow: 2101,
    ice: 2201, crystal: 2301, lava: 2401, grain: 2501
  };
}

interface Palette { base: string; dark: string; light: string; accent: string }

const PALETTES: Record<TextureKind, Palette> = {
  grass: { base: '#5f8f3f', dark: '#436b2c', light: '#8fb85a', accent: '#c8a94e' },
  'grass-dry': { base: '#8a934e', dark: '#6a7137', light: '#bfbb72', accent: '#d8bf72' },
  soil: { base: '#6b4a30', dark: '#4a3120', light: '#8d6542', accent: '#6d6f63' },
  furrow: { base: '#63432c', dark: '#40291b', light: '#8a613e', accent: '#7c7f70' },
  bark: { base: '#6f4b31', dark: '#42291a', light: '#9a6c46', accent: '#c39a68' },
  leaves: { base: '#41763a', dark: '#2b5427', light: '#6b9c4a', accent: '#c9b45a' },
  plaster: { base: '#e6d6b8', dark: '#c3ad8a', light: '#f6ecd6', accent: '#b08e63' },
  roof: { base: '#b3583f', dark: '#83392a', light: '#d47b58', accent: '#6d2f22' },
  wood: { base: '#95704a', dark: '#6a4b2f', light: '#bd946a', accent: '#4f351f' },
  rock: { base: '#8b8d86', dark: '#5f625c', light: '#b4b6ac', accent: '#77694f' },
  sand: { base: '#ddc393', dark: '#bfa273', light: '#efdcb4', accent: '#a68a5f' },
  snow: { base: '#e8f1f6', dark: '#c3d4de', light: '#ffffff', accent: '#a9c3d2' },
  ice: { base: '#cfe8f4', dark: '#9dc4d8', light: '#eefaff', accent: '#7fb0c9' },
  crystal: { base: '#a993ee', dark: '#7b64c4', light: '#d9cdff', accent: '#63d3e0' },
  lava: { base: '#3a2d2a', dark: '#201816', light: '#5d4a44', accent: '#ff6a2a' },
  grain: { base: '#808080', dark: '#6a6a6a', light: '#969696', accent: '#7c7c7c' }
};

// Batch 15 §12: deeper source textures per tier, each with a hard memory ceiling. The generator
// writes a single albedo map per surface, so the estimate is size² × 4 bytes × mipmap headroom.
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

function paint(kind: TextureKind, size: number, seed: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  const random = mulberry32(seed);
  const palette = PALETTES[kind];
  const wrap = (x: number, y: number, radius: number, draw: (px: number, py: number) => void): void => {
    // Drawing each mark up to four times keeps the texture seamless when it tiles.
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        const px = x + ox;
        const py = y + oy;
        if (px < -radius || px > size + radius || py < -radius || py > size + radius) continue;
        draw(px, py);
      }
    }
  };

  ctx.fillStyle = palette.base;
  ctx.fillRect(0, 0, size, size);

  // Broad tonal blotches give the surface depth before the fine detail is added.
  for (let i = 0; i < 90; i += 1) {
    const x = random() * size;
    const y = random() * size;
    const r = size * (0.03 + random() * 0.12);
    const colour = random() > 0.5 ? palette.light : palette.dark;
    const alpha = 0.05 + random() * 0.12;
    wrap(x, y, r, (px, py) => {
      const gradient = ctx.createRadialGradient(px, py, 0, px, py, r);
      gradient.addColorStop(0, colour);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    });
  }

  if (kind === 'grass' || kind === 'grass-dry') {
    const strokes = size * 6;
    for (let i = 0; i < strokes; i += 1) {
      const x = random() * size;
      const y = random() * size;
      const len = size * (0.012 + random() * 0.03);
      const lean = (random() - 0.5) * size * 0.012;
      ctx.strokeStyle = random() > 0.86 ? palette.accent : random() > 0.45 ? palette.light : palette.dark;
      ctx.globalAlpha = 0.35 + random() * 0.5;
      ctx.lineWidth = Math.max(1, size / 220);
      wrap(x, y, len, (px, py) => {
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px + lean, py - len);
        ctx.stroke();
      });
    }
    // Small dirt patches break up the green without turning it into noise.
    for (let i = 0; i < 14; i += 1) {
      const x = random() * size;
      const y = random() * size;
      const r = size * (0.015 + random() * 0.035);
      wrap(x, y, r, (px, py) => {
        ctx.globalAlpha = 0.35;
        ctx.fillStyle = '#6b5a3b';
        ctx.beginPath();
        ctx.ellipse(px, py, r, r * 0.7, random() * Math.PI, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      });
    }
  } else if (kind === 'soil' || kind === 'furrow') {
    for (let i = 0; i < 260; i += 1) {
      const x = random() * size;
      const y = random() * size;
      const r = size * (0.004 + random() * 0.012);
      wrap(x, y, r, (px, py) => {
        ctx.globalAlpha = 0.5;
        ctx.fillStyle = random() > 0.7 ? palette.accent : random() > 0.4 ? palette.dark : palette.light;
        ctx.beginPath();
        ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      });
    }
    if (kind === 'furrow') {
      for (let row = 0; row < 6; row += 1) {
        const y = (row + 0.5) * (size / 6);
        ctx.strokeStyle = palette.dark;
        ctx.globalAlpha = 0.5;
        ctx.lineWidth = size * 0.02;
        ctx.beginPath();
        for (let x = 0; x <= size; x += size / 32) {
          const wobble = Math.sin((x / size) * Math.PI * 4 + row) * size * 0.006;
          if (x === 0) ctx.moveTo(x, y + wobble);
          else ctx.lineTo(x, y + wobble);
        }
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
    }
  } else if (kind === 'bark') {
    for (let i = 0; i < size * 1.2; i += 1) {
      const x = random() * size;
      const y = random() * size;
      const h = size * (0.08 + random() * 0.3);
      ctx.strokeStyle = random() > 0.6 ? palette.light : palette.dark;
      ctx.globalAlpha = 0.3 + random() * 0.4;
      ctx.lineWidth = Math.max(1, size / 300);
      wrap(x, y, h, (px, py) => {
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px + (random() - 0.5) * 3, py - h);
        ctx.stroke();
      });
    }
  } else if (kind === 'leaves') {
    for (let i = 0; i < 420; i += 1) {
      const x = random() * size;
      const y = random() * size;
      const r = size * (0.008 + random() * 0.02);
      wrap(x, y, r, (px, py) => {
        ctx.globalAlpha = 0.35 + random() * 0.35;
        ctx.fillStyle = random() > 0.82 ? palette.accent : random() > 0.5 ? palette.light : palette.dark;
        ctx.beginPath();
        ctx.ellipse(px, py, r, r * 0.55, random() * Math.PI, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      });
    }
  } else if (kind === 'roof') {
    const rows = 8;
    const tileW = size / 8;
    const tileH = size / rows;
    for (let row = 0; row < rows; row += 1) {
      for (let col = 0; col < 8; col += 1) {
        const x = col * tileW + (row % 2 ? tileW / 2 : 0);
        const y = row * tileH;
        ctx.fillStyle = random() > 0.5 ? palette.base : palette.light;
        ctx.globalAlpha = 0.9;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + tileW, y);
        ctx.lineTo(x + tileW, y + tileH * 0.86);
        ctx.quadraticCurveTo(x + tileW / 2, y + tileH * 1.06, x, y + tileH * 0.86);
        ctx.closePath();
        ctx.fill();
        ctx.globalAlpha = 0.35;
        ctx.strokeStyle = palette.dark;
        ctx.lineWidth = Math.max(1, size / 260);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
    }
  } else if (kind === 'wood') {
    for (let plank = 0; plank < 5; plank += 1) {
      const y = plank * (size / 5);
      ctx.fillStyle = plank % 2 ? palette.light : palette.base;
      ctx.globalAlpha = 0.5;
      ctx.fillRect(0, y, size, size / 5 - Math.max(1, size / 120));
      ctx.globalAlpha = 1;
    }
    for (let i = 0; i < size * 0.9; i += 1) {
      const x = random() * size;
      const y = random() * size;
      const w = size * (0.05 + random() * 0.25);
      ctx.strokeStyle = palette.dark;
      ctx.globalAlpha = 0.12 + random() * 0.2;
      ctx.lineWidth = Math.max(1, size / 380);
      wrap(x, y, w, (px, py) => {
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.bezierCurveTo(px + w * 0.3, py - 2, px + w * 0.7, py + 2, px + w, py);
        ctx.stroke();
      });
    }
  } else if (kind === 'plaster') {
    for (let i = 0; i < 420; i += 1) {
      const x = random() * size;
      const y = random() * size;
      const r = size * (0.004 + random() * 0.01);
      wrap(x, y, r, (px, py) => {
        ctx.globalAlpha = 0.25;
        ctx.fillStyle = random() > 0.5 ? palette.dark : palette.light;
        ctx.beginPath();
        ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      });
    }
    for (let i = 0; i < 8; i += 1) {
      let x = random() * size;
      let y = random() * size;
      ctx.strokeStyle = palette.dark;
      ctx.globalAlpha = 0.22;
      ctx.lineWidth = Math.max(1, size / 400);
      ctx.beginPath();
      ctx.moveTo(x, y);
      for (let step = 0; step < 6; step += 1) {
        x += (random() - 0.5) * size * 0.08;
        y += size * 0.03;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  } else if (kind === 'rock') {
    for (let i = 0; i < 260; i += 1) {
      const x = random() * size;
      const y = random() * size;
      const r = size * (0.01 + random() * 0.05);
      wrap(x, y, r, (px, py) => {
        ctx.globalAlpha = 0.2 + random() * 0.25;
        ctx.fillStyle = random() > 0.5 ? palette.dark : palette.light;
        ctx.beginPath();
        ctx.ellipse(px, py, r, r * (0.5 + random() * 0.5), random() * Math.PI, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      });
    }
    for (let i = 0; i < 10; i += 1) {
      const x = random() * size;
      const y = random() * size;
      ctx.strokeStyle = palette.dark;
      ctx.globalAlpha = 0.45;
      ctx.lineWidth = Math.max(1, size / 340);
      wrap(x, y, size * 0.2, (px, py) => {
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px + (random() - 0.5) * size * 0.18, py + (random() - 0.5) * size * 0.18);
        ctx.stroke();
      });
      ctx.globalAlpha = 1;
    }
  } else if (kind === 'sand') {
    for (let i = 0; i < 1400; i += 1) {
      const x = random() * size;
      const y = random() * size;
      ctx.globalAlpha = 0.18 + random() * 0.3;
      ctx.fillStyle = random() > 0.5 ? palette.light : palette.dark;
      ctx.fillRect(x, y, Math.max(1, size / 420), Math.max(1, size / 420));
      ctx.globalAlpha = 1;
    }
    for (let band = 0; band < 9; band += 1) {
      const y = (band + 0.5) * (size / 9);
      ctx.strokeStyle = palette.accent;
      ctx.globalAlpha = 0.16;
      ctx.lineWidth = size * 0.012;
      ctx.beginPath();
      for (let x = 0; x <= size; x += size / 24) {
        const wobble = Math.sin((x / size) * Math.PI * 6 + band) * size * 0.012;
        if (x === 0) ctx.moveTo(x, y + wobble);
        else ctx.lineTo(x, y + wobble);
      }
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  } else if (kind === 'snow' || kind === 'ice') {
    for (let i = 0; i < 700; i += 1) {
      const x = random() * size;
      const y = random() * size;
      const r = size * (0.002 + random() * 0.006);
      ctx.globalAlpha = 0.3 + random() * 0.5;
      ctx.fillStyle = random() > 0.5 ? palette.accent : palette.light;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    if (kind === 'ice') {
      for (let i = 0; i < 7; i += 1) {
        let x = random() * size;
        let y = random() * size;
        ctx.strokeStyle = palette.accent;
        ctx.globalAlpha = 0.4;
        ctx.lineWidth = Math.max(1, size / 380);
        ctx.beginPath();
        ctx.moveTo(x, y);
        for (let step = 0; step < 5; step += 1) {
          x += (random() - 0.5) * size * 0.14;
          y += (random() - 0.5) * size * 0.14;
          ctx.lineTo(x, y);
        }
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
    }
  } else if (kind === 'crystal') {
    for (let i = 0; i < 40; i += 1) {
      const x = random() * size;
      const y = random() * size;
      const w = size * (0.04 + random() * 0.1);
      const h = size * (0.08 + random() * 0.2);
      ctx.globalAlpha = 0.25;
      ctx.fillStyle = random() > 0.5 ? palette.light : palette.accent;
      ctx.beginPath();
      ctx.moveTo(x, y - h);
      ctx.lineTo(x + w / 2, y);
      ctx.lineTo(x, y + h * 0.5);
      ctx.lineTo(x - w / 2, y);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  } else if (kind === 'lava') {
    for (let i = 0; i < 26; i += 1) {
      let x = random() * size;
      let y = random() * size;
      ctx.strokeStyle = palette.accent;
      ctx.globalAlpha = 0.65;
      ctx.lineWidth = Math.max(1, size * (0.004 + random() * 0.012));
      wrap(x, y, size * 0.2, (px, py) => {
        ctx.beginPath();
        ctx.moveTo(px, py);
        let cx = px;
        let cy = py;
        for (let step = 0; step < 4; step += 1) {
          cx += (random() - 0.5) * size * 0.12;
          cy += (random() - 0.5) * size * 0.12;
          ctx.lineTo(cx, cy);
        }
        ctx.stroke();
      });
      ctx.globalAlpha = 1;
    }
  }

  return canvas;
}

const cache = new Map<string, THREE.Texture>();

/** A tileable CanvasTexture for the given surface, cached per kind and size. */
export function texture(kind: TextureKind, size = 256, repeat = 1): THREE.Texture | undefined {
  if (typeof document === 'undefined') return undefined;
  const key = `${kind}-${size}-${repeat}`;
  const hit = cache.get(key);
  if (hit) return hit;
  try {
    const canvas = paint(kind, size, textureSeeds()[kind]);
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeat, repeat);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    tex.needsUpdate = true;
    cache.set(key, tex);
    return tex;
  } catch {
    return undefined;
  }
}

/** Bump maps: the same procedural painting, reinterpreted as height, cached separately. */
const bumpCache = new Map<string, THREE.Texture>();

export function bumpTexture(kind: TextureKind, size = 256, repeat = 1): THREE.Texture | undefined {
  if (typeof document === 'undefined') return undefined;
  const key = `${kind}-${size}-${repeat}`;
  const hit = bumpCache.get(key);
  if (hit) return hit;
  try {
    const canvas = paint(kind, size, textureSeeds()[kind]);
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeat, repeat);
    // Height data must not be colour-managed.
    tex.colorSpace = THREE.NoColorSpace;
    tex.anisotropy = 2;
    tex.needsUpdate = true;
    bumpCache.set(key, tex);
    return tex;
  } catch {
    return undefined;
  }
}

/**
 * A textured standard material. When canvas is unavailable (tests, very old webviews) it simply
 * falls back to the flat colour, so gameplay never depends on the texture path.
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
  /** Height-style shading strength. 0 disables the extra texture lookup. */
  bump?: number;
}): THREE.MeshStandardMaterial {
  const map = texture(options.kind, options.size ?? 256, options.repeat ?? 1);
  const material = new THREE.MeshStandardMaterial({
    color: options.color,
    roughness: options.roughness ?? 0.85,
    metalness: options.metalness ?? 0.02,
    map: map ?? null,
    emissive: options.emissive ?? 0x000000,
    emissiveIntensity: options.emissiveIntensity ?? 0,
    transparent: options.transparent ?? false,
    opacity: options.opacity ?? 1,
    envMapIntensity: options.envMapIntensity ?? 0.9
  });
  // The map darkens the colour; lifting the base colour keeps the intended palette.
  if (map) material.color.multiplyScalar(1.18);
  if (options.bump) {
    material.bumpMap = bumpTexture(options.kind, options.size ?? 256, options.repeat ?? 1) ?? null;
    material.bumpScale = options.bump;
  }
  return material;
}

export function disposeTextures(): void {
  cache.forEach(tex => tex.dispose());
  cache.clear();
  bumpCache.forEach(tex => tex.dispose());
  bumpCache.clear();
}

export function textureCacheSize(): number {
  return cache.size;
}
