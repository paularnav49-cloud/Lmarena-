import * as THREE from 'three';
import type { Quality } from './quality';
import { SUN_DIRECTION } from './daylight';

// Batch 16 section A2: blue sky, layered clouds and a visible golden sun.
// Everything is generated on the device from a canvas: no downloads, no HDR files, no paid assets.
// The sky is decoration only. It never drives lighting, which stays fixed in `daylight.ts`.

export interface SkyRig {
  group: THREE.Group;
  /** Slow cloud drift. Called once per frame with elapsed seconds. */
  update(elapsed: number): void;
  dispose(): void;
}

const CLOUD_LAYERS: Record<Quality, number> = { low: 1, medium: 2, high: 3 };
const DOME_SIZE: Record<Quality, number> = { low: 512, medium: 1024, high: 2048 };

/** Kept inside the camera's far plane (900 m) with plenty of room for the ocean to meet it. */
const DOME_RADIUS = 600;
const SUN_DISTANCE = 500;

const smoothstep = (edge0: number, edge1: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
};

/** Soft round cloud puff, drawn with three stacked radial gradients so it has shaded depth. */
function puff(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number, warmth: number): void {
  const shade = ctx.createRadialGradient(x - radius * 0.25, y - radius * 0.35, radius * 0.1, x, y, radius);
  shade.addColorStop(0, `rgba(255,252,244,${0.92 - warmth * 0.1})`);
  shade.addColorStop(0.45, `rgba(246,243,238,${0.72 - warmth * 0.1})`);
  shade.addColorStop(0.78, `rgba(214,216,222,${0.42 - warmth * 0.06})`);
  shade.addColorStop(1, 'rgba(198,206,216,0)');
  ctx.fillStyle = shade;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
  // Sun-facing underside picks up a little gold.
  const rim = ctx.createRadialGradient(x + radius * 0.2, y + radius * 0.45, radius * 0.05, x + radius * 0.2, y + radius * 0.45, radius * 0.8);
  rim.addColorStop(0, `rgba(255,214,150,${0.16 + warmth * 0.1})`);
  rim.addColorStop(1, 'rgba(255,214,150,0)');
  ctx.fillStyle = rim;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
}

/**
 * A full sky texture: deep blue zenith, lighter horizon, warm cream band and a baked sun with a soft
 * halo. Sun screen position is derived from the same SUN_DIRECTION the light uses.
 */
export function skyTexture(quality: Quality): HTMLCanvasElement | undefined {
  if (typeof document === 'undefined') return undefined;
  const width = DOME_SIZE[quality];
  const height = width / 2;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return undefined;

  const gradient = ctx.createLinearGradient(0, 0, 0, height);
  // Batch 21 §4: a real vertical ramp with an explicit, slightly cool horizon band at v≈0.5 so the
  // sky and the sea meet on a readable waterline instead of blending into one cream wash.
  gradient.addColorStop(0, '#1552ad');
  gradient.addColorStop(0.22, '#2f78c9');
  gradient.addColorStop(0.38, '#5f9fdb');
  gradient.addColorStop(0.46, '#93c2e4');
  gradient.addColorStop(0.5, '#c8dee6');
  gradient.addColorStop(0.54, '#c2d9df');
  // Below the equator the dome is the sea, not a pale floor: anything the ocean ring does not cover
  // still reads as distant water instead of off-white haze (Batch 22 §3).
  gradient.addColorStop(0.56, '#8fb2be');
  gradient.addColorStop(0.66, '#3b7286');
  gradient.addColorStop(0.8, '#1c4d63');
  gradient.addColorStop(1, '#123c50');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);

  // Sun azimuth from the fixed light direction. The dome maps u=0.5 to +Z and u=0.25 to +X.
  const azimuth = Math.atan2(SUN_DIRECTION.x, SUN_DIRECTION.z);
  const u = ((0.5 - azimuth / (Math.PI * 2)) % 1 + 1) % 1;
  const elevation = Math.asin(Math.min(1, Math.max(-1, SUN_DIRECTION.y)));
  const v = 0.5 - elevation / Math.PI;
  const sunX = u * width;
  const sunY = v * height;
  const sunRadius = width * 0.016;

  // Warm horizon band concentrated around the sun.
  const warm = ctx.createRadialGradient(sunX, sunY, 0, sunX, sunY, width * 0.34);
  warm.addColorStop(0, 'rgba(255,232,192,0.85)');
  warm.addColorStop(0.28, 'rgba(255,214,160,0.42)');
  warm.addColorStop(0.62, 'rgba(255,200,150,0.16)');
  warm.addColorStop(1, 'rgba(255,200,150,0)');
  ctx.fillStyle = warm;
  ctx.fillRect(0, 0, width, height);

  // Halo then core: balanced, not an oversized white disc.
  const halo = ctx.createRadialGradient(sunX, sunY, sunRadius * 0.6, sunX, sunY, sunRadius * 9);
  halo.addColorStop(0, 'rgba(255,240,205,0.9)');
  halo.addColorStop(0.18, 'rgba(255,222,160,0.5)');
  halo.addColorStop(0.5, 'rgba(255,205,135,0.18)');
  halo.addColorStop(1, 'rgba(255,190,120,0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(sunX, sunY, sunRadius * 9, 0, Math.PI * 2);
  ctx.fill();
  const core = ctx.createRadialGradient(sunX, sunY, 0, sunX, sunY, sunRadius);
  core.addColorStop(0, '#fffdf2');
  core.addColorStop(0.55, '#ffeec2');
  core.addColorStop(1, 'rgba(255,222,150,0.55)');
  ctx.fillStyle = core;
  ctx.beginPath();
  ctx.arc(sunX, sunY, sunRadius, 0, Math.PI * 2);
  ctx.fill();

  // Cloud banks. Deterministic, so every launch looks the same.
  let seed = 1337;
  const random = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const banks = quality === 'low' ? 14 : quality === 'medium' ? 24 : 34;
  for (let bank = 0; bank < banks; bank += 1) {
    const bx = random() * width;
    const by = height * (0.16 + random() * 0.44);
    // Keep the sun readable: thin the clouds right next to it.
    const distance = Math.hypot(bx - sunX, by - sunY);
    if (distance < width * 0.1 && random() < 0.7) continue;
    const puffs = 4 + Math.floor(random() * 4);
    const base = width * (0.024 + random() * 0.026);
    const warmth = smoothstep(width * 0.34, 0, distance);
    for (let i = 0; i < puffs; i += 1) {
      const px = bx + (random() - 0.5) * base * 5.2;
      const py = by + (random() - 0.5) * base * 1.5;
      puff(ctx, px, py, base * (0.65 + random() * 0.9), warmth);
    }
  }

  // Atmospheric haze band so the sea and sky meet softly.
  const haze = ctx.createLinearGradient(0, height * 0.62, 0, height);
  haze.addColorStop(0, 'rgba(233,226,209,0)');
  haze.addColorStop(0.75, 'rgba(233,226,209,0.35)');
  haze.addColorStop(1, 'rgba(224,222,214,0.75)');
  ctx.fillStyle = haze;
  ctx.fillRect(0, height * 0.62, width, height * 0.38);
  return canvas;
}

/** A single soft cloud sprite used by the drifting layers. */
function cloudSpriteTexture(size: number): HTMLCanvasElement | undefined {
  if (typeof document === 'undefined') return undefined;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size / 2;
  const ctx = canvas.getContext('2d');
  if (!ctx) return undefined;
  let seed = 20260219;
  const random = (): number => {
    seed = (seed * 1103515245 + 12345) >>> 0;
    return seed / 4294967296;
  };
  // Batch 23 §9: four big, clearly edged clouds instead of nine faint smudges. Each cloud gets a
  // shaded blue underside first, then three bright puffs on top, so the silhouette has an edge.
  const clouds = 4;
  for (let i = 0; i < clouds; i += 1) {
    const cx = size * (0.16 + i * 0.22 + random() * 0.05);
    const cy = canvas.height * (0.34 + random() * 0.22);
    const base = size * (0.085 + random() * 0.035);
    const shade = ctx.createRadialGradient(cx, cy + base * 0.5, base * 0.2, cx, cy + base * 0.35, base * 1.5);
    shade.addColorStop(0, 'rgba(176,192,208,0.75)');
    shade.addColorStop(0.7, 'rgba(190,204,218,0.35)');
    shade.addColorStop(1, 'rgba(200,212,224,0)');
    ctx.fillStyle = shade;
    ctx.beginPath();
    ctx.ellipse(cx, cy + base * 0.42, base * 1.45, base * 0.62, 0, 0, Math.PI * 2);
    ctx.fill();
    puff(ctx, cx - base * 0.72, cy + base * 0.16, base * 0.82, 0.3);
    puff(ctx, cx + base * 0.62, cy + base * 0.2, base * 0.74, 0.3);
    puff(ctx, cx, cy - base * 0.2, base * 1.18, 0.22);
  }
  return canvas;
}

/** A warm sun sprite with a wide halo. Additive, depth-tested off, so it never hides the island. */
function sunSpriteTexture(size: number): HTMLCanvasElement | undefined {
  if (typeof document === 'undefined') return undefined;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return undefined;
  const half = size / 2;
  const halo = ctx.createRadialGradient(half, half, 0, half, half, half);
  halo.addColorStop(0, 'rgba(255,252,236,1)');
  halo.addColorStop(0.06, 'rgba(255,244,208,0.95)');
  halo.addColorStop(0.16, 'rgba(255,222,160,0.55)');
  halo.addColorStop(0.42, 'rgba(255,205,135,0.18)');
  halo.addColorStop(1, 'rgba(255,190,120,0)');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, size, size);
  return canvas;
}

/**
 * Builds the sky: a textured dome, a layered cloud crown that drifts very slowly and a visible sun.
 * This is not a weather system: nothing here changes the lights, the fog or the gameplay state.
 */
export function createSky(quality: Quality): SkyRig {
  const group = new THREE.Group();
  group.name = 'sky';
  const disposables: { dispose(): void }[] = [];

  const domeTexture = skyTexture(quality);
  if (domeTexture) {
    const texture = new THREE.CanvasTexture(domeTexture);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = THREE.RepeatWrapping;
    texture.needsUpdate = true;
    disposables.push(texture);
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(DOME_RADIUS, quality === 'low' ? 24 : 48, quality === 'low' ? 16 : 32),
      new THREE.MeshBasicMaterial({ map: texture, side: THREE.BackSide, depthWrite: false, fog: false })
    );
    dome.name = 'sky-dome';
    dome.renderOrder = -20;
    dome.frustumCulled = false;
    group.add(dome);
  }

  const sunTexture = sunSpriteTexture(quality === 'low' ? 128 : 256);
  if (sunTexture) {
    const texture = new THREE.CanvasTexture(sunTexture);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.needsUpdate = true;
    disposables.push(texture);
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: texture,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
      fog: false
    }));
    sprite.name = 'sky-sun';
    // ~5 degrees across at 500 m keeps it a sun, not a searchlight.
    sprite.scale.setScalar(45);
    sprite.position.set(SUN_DIRECTION.x * SUN_DISTANCE, SUN_DIRECTION.y * SUN_DISTANCE, SUN_DIRECTION.z * SUN_DISTANCE);
    group.add(sprite);
  }

  const cloudTexture = cloudSpriteTexture(quality === 'low' ? 256 : 512);
  const layers = new THREE.Group();
  layers.name = 'sky-clouds';
  if (cloudTexture) {
    const texture = new THREE.CanvasTexture(cloudTexture);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.needsUpdate = true;
    disposables.push(texture);
    const material = new THREE.MeshBasicMaterial({
      map: texture,
      transparent: true,
      depthWrite: false,
      opacity: 1,
      fog: false,
      side: THREE.DoubleSide
    });
    const count = CLOUD_LAYERS[quality] * 4;
    for (let i = 0; i < count; i += 1) {
      const angle = (i / count) * Math.PI * 2 + (i % 3) * 0.21;
      const radius = 220 + (i % 4) * 40;
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(150 + (i % 3) * 45, 56 + (i % 2) * 18), material);
      plane.position.set(Math.cos(angle) * radius, 95 + (i % 5) * 16, Math.sin(angle) * radius);
      plane.lookAt(0, plane.position.y, 0);
      plane.renderOrder = -10;
      plane.frustumCulled = false;
      layers.add(plane);
    }
    group.add(layers);
    disposables.push(material);
  }

  return {
    group,
    update(elapsed: number): void {
      // 0.0009 rad/s: a cloud takes about two hours to cross the sky. Decorative, never weather.
      layers.rotation.y = (elapsed * 0.0009) % (Math.PI * 2);
    },
    dispose(): void {
      group.traverse(object => {
        if (object instanceof THREE.Mesh) object.geometry.dispose();
      });
      disposables.forEach(entry => entry.dispose());
    }
  };
}
