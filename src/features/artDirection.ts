import * as THREE from 'three';

/**
 * Batch 20 §2 — the single source of truth for HabitIsland's art direction.
 *
 * "Cozy Low-Poly Diorama": soft shapes, readable silhouettes, a light and harmonious palette, warm
 * golden-hour light, soft shading and gentle variation. Every module that draws something reads its
 * colours, roughness and atmosphere from here instead of hard-coding hex values, so the look can be
 * tuned in one file and cannot drift between the terrain, the foliage, the buildings and the characters.
 *
 * Nothing in this module imports game state or the renderer: it is pure data plus small colour helpers,
 * which keeps it usable from the data layer (cosmetics), the scene, and unit tests.
 */

/* ------------------------------------------------------------------ colour helpers */

export type Hex = number;

const clamp01 = (value: number): number => Math.max(0, Math.min(1, value));

/** CSS hex string, for canvas palettes in textures.ts / vegetation.ts. */
export const css = (hex: Hex): string => `#${hex.toString(16).padStart(6, '0')}`;

/** Mix two colours in sRGB space (t = 0 → a, 1 → b). */
export function mix(a: Hex, b: Hex, t: number): Hex {
  const k = clamp01(t);
  const ar = (a >> 16) & 0xff, ag = (a >> 8) & 0xff, ab = a & 0xff;
  const br = (b >> 16) & 0xff, bg = (b >> 8) & 0xff, bb = b & 0xff;
  const r = Math.round(ar + (br - ar) * k);
  const g = Math.round(ag + (bg - ag) * k);
  const bl = Math.round(ab + (bb - ab) * k);
  return (r << 16) | (g << 8) | bl;
}

/** Lighten (positive) or darken (negative) a colour by a fraction of the remaining range. */
export const shade = (hex: Hex, amount: number): Hex => (amount >= 0 ? mix(hex, 0xffffff, amount) : mix(hex, 0x000000, -amount));

/** Deterministic per-instance variation, so repeated props are never identical copies. */
export function vary(hex: Hex, seed: number, amount = 0.06): Hex {
  const wobble = Math.sin(seed * 12.9898) * 43758.5453;
  const unit = wobble - Math.floor(wobble);
  return shade(hex, (unit - 0.5) * 2 * amount);
}

/** Perceived brightness (0..1) of a hex colour, used by the palette tests. */
export function luminance(hex: Hex): number {
  const r = ((hex >> 16) & 0xff) / 255;
  const g = ((hex >> 8) & 0xff) / 255;
  const b = (hex & 0xff) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export const toColour = (hex: Hex): THREE.Color => new THREE.Color(hex);

/* ------------------------------------------------------------------ palette */

export const PALETTE = {
  /** Sky and atmosphere: warm golden-hour daylight, never night, never weather. */
  sky: 0x9fd4f0,
  skyZenith: 0x7fc0e8,
  horizon: 0xf7e6c8,
  cloud: 0xfff7ea,
  sun: 0xffe3b0,
  fog: 0xf2e7d2,
  /** Shared structure colours. */
  plaster: 0xf6ecd8,
  plasterShadow: 0xe6d8bd,
  timber: 0xa87c4c,
  timberDark: 0x7d5a37,
  roof: 0xd0765a,
  roofDark: 0xb05f46,
  stone: 0xb9b6a6,
  stoneDark: 0x999688,
  metal: 0x9aa3a8,
  gold: 0xf2c66a,
  water: 0x4fb2c9,
  waterDeep: 0x2f8ba6,
  foam: 0xf6fffd,
  sand: 0xf0dfb4,
  sandWet: 0xd8c9a2,
  sandDark: 0xcbb488
} as const;

export interface ThemeArt {
  /** Main walkable ground colour. */
  land: Hex;
  /** Secondary ground used for macro variation (slightly cooler / darker). */
  landAlt: Hex;
  /** Dry growth patches. */
  dry: Hex;
  /** Rock / steep-slope tint. */
  rock: Hex;
  /** Beach ring at the shoreline. */
  sand: Hex;
  /** Wet sand just above the waterline. */
  wetSand: Hex;
  /** Canopy and bush foliage. */
  foliage: Hex;
  foliageDeep: Hex;
  /** Trunks and roots. */
  trunk: Hex;
  /** Worn footpaths. */
  path: Hex;
  /** Small flower accents scattered by the habit garden. */
  flower: Hex;
  flowerAlt: Hex;
  /** Water tint for the ocean shader near this island. */
  water: Hex;
  waterShallow: Hex;
  /** Fog and sky tint for this island. */
  fog: Hex;
  sky: Hex;
}

/**
 * Light, warm recipes: the land reads as fresh green/sand, never as deep forest. Saturation is kept
 * moderate on purpose — the tone mapper and the golden sun add the warmth, the albedo stays bright.
 */
export const THEMES: Record<string, ThemeArt> = {
  green: {
    land: 0xa9d78a, landAlt: 0x93c878, dry: 0xd6cf8f, rock: 0xb9bda9,
    sand: 0xf2e2b8, wetSand: 0xdccdA4, foliage: 0x8fc46a, foliageDeep: 0x6ea554, trunk: 0xb08a5e,
    path: 0xd9c49a, flower: 0xffd9e6, flowerAlt: 0xfff0b8,
    water: 0x59c0d6, waterShallow: 0x9fe3e6, fog: 0xf4ead6, sky: 0x9fd4f0
  },
  forest: {
    land: 0x9ccb84, landAlt: 0x86ba72, dry: 0xc9c98c, rock: 0xaeb6a4,
    sand: 0xecd9ae, wetSand: 0xd3c39c, foliage: 0x87bd68, foliageDeep: 0x649a4f, trunk: 0xa3825c,
    path: 0xd2bd95, flower: 0xffe1ee, flowerAlt: 0xf8f2b0,
    water: 0x53bacf, waterShallow: 0x95dcdd, fog: 0xefe9d7, sky: 0x9ccfec
  },
  desert: {
    land: 0xe7cf9c, landAlt: 0xd9bf88, dry: 0xf0e0b2, rock: 0xd0b58c,
    sand: 0xf6e5bc, wetSand: 0xe0cda6, foliage: 0xbcc87e, foliageDeep: 0x9aa963, trunk: 0xb99a6a,
    path: 0xe4cda0, flower: 0xffe9c2, flowerAlt: 0xffd5a2,
    water: 0x63c6d8, waterShallow: 0xa9e6e4, fog: 0xf6ecd8, sky: 0xa8d6ee
  },
  snow: {
    land: 0xe6eff4, landAlt: 0xd6e3ea, dry: 0xf2f8fb, rock: 0xc2ced6,
    sand: 0xe9ecea, wetSand: 0xd2d9d8, foliage: 0xb9d6cf, foliageDeep: 0x94bdba, trunk: 0x9a8c7c,
    path: 0xdfe7ea, flower: 0xe8f6ff, flowerAlt: 0xd6ecff,
    water: 0x6dc6da, waterShallow: 0xb2e8ee, fog: 0xeef4f6, sky: 0xb4dcf2
  },
  volcanic: {
    land: 0xa8988c, landAlt: 0x958678, dry: 0xc0ab94, rock: 0x8d8078,
    sand: 0xd9c3a4, wetSand: 0xbfa98d, foliage: 0x9bb07a, foliageDeep: 0x7a8f5e, trunk: 0x9a7d60,
    path: 0xc2ab8e, flower: 0xffc9a2, flowerAlt: 0xffdcc2,
    water: 0x5cb6c4, waterShallow: 0x9ad6d4, fog: 0xece0d2, sky: 0xa7cbe0
  },
  crystal: {
    land: 0xc9bfe4, landAlt: 0xb6abd6, dry: 0xded6f2, rock: 0xa79cc6,
    sand: 0xe8e2f2, wetSand: 0xd2c8e4, foliage: 0xb7a6dd, foliageDeep: 0x9585c4, trunk: 0xa792b8,
    path: 0xd6cde6, flower: 0xffd9ff, flowerAlt: 0xd7f0ff,
    water: 0x74bfdc, waterShallow: 0xb6e3f2, fog: 0xf0ecf6, sky: 0xaed4ee
  },
  blue: {
    land: 0xa8cfa8, landAlt: 0x93bc95, dry: 0xd4d7a2, rock: 0xadb8b0,
    sand: 0xf0e2bb, wetSand: 0xd8caa6, foliage: 0x8cc27e, foliageDeep: 0x6ba365, trunk: 0xac8a62,
    path: 0xd6c49f, flower: 0xe6f2ff, flowerAlt: 0xfff3c4,
    water: 0x55bcd6, waterShallow: 0x9de2e9, fog: 0xf2ead8, sky: 0x9fd4f0
  },
  orange: {
    land: 0xe4c79a, landAlt: 0xd3b487, dry: 0xf0d9ac, rock: 0xc4ac8c,
    sand: 0xf6e4bb, wetSand: 0xdfcaa5, foliage: 0xb6c47e, foliageDeep: 0x92a462, trunk: 0xb1906a,
    path: 0xdcbf96, flower: 0xffd9b0, flowerAlt: 0xffeccb,
    water: 0x5ec2d4, waterShallow: 0xa3e2e2, fog: 0xf5ead6, sky: 0xa5d4ee
  },
  white: {
    land: 0xdde8ea, landAlt: 0xccdade, dry: 0xeff5f6, rock: 0xb9c4c8,
    sand: 0xf2e8cf, wetSand: 0xdad0b8, foliage: 0xb9d2b4, foliageDeep: 0x95b394, trunk: 0xa79a86,
    path: 0xdfd9c4, flower: 0xf2f8ff, flowerAlt: 0xfff2d2,
    water: 0x68c4d8, waterShallow: 0xaee6ea, fog: 0xeff4f4, sky: 0xadd8ef
  },
  red: {
    land: 0xd9b39a, landAlt: 0xc8a086, dry: 0xe8cbae, rock: 0xb99a84,
    sand: 0xf0dcb8, wetSand: 0xd8c3a0, foliage: 0xb3bd7e, foliageDeep: 0x8f9b60, trunk: 0xa8825f,
    path: 0xd8b795, flower: 0xffd0b8, flowerAlt: 0xffe8c8,
    water: 0x5cb8cc, waterShallow: 0x9fdde2, fog: 0xf3e6d7, sky: 0xa6cfe8
  },
  purple: {
    land: 0xc7b6d8, landAlt: 0xb5a3c8, dry: 0xdccfe6, rock: 0xa99bb8,
    sand: 0xecdfe8, wetSand: 0xd6c8d6, foliage: 0xaea2d0, foliageDeep: 0x8d81b8, trunk: 0xa08bb0,
    path: 0xd4c6dc, flower: 0xffd9f2, flowerAlt: 0xe6e0ff,
    water: 0x6fbad6, waterShallow: 0xb0e0ee, fog: 0xf1ecf4, sky: 0xaed2ec
  }
};

export const themeArt = (id: string | undefined): ThemeArt =>
  THEMES[id ?? 'green'] ?? THEMES.green;

/** Colour of the grass cards and tufts, per theme. */
export const grassColour = (id: string | undefined): Hex => themeArt(id).foliage;

/* ------------------------------------------------------------------ materials */

export const MATERIALS = {
  /** Satin, never chrome: the whole game stays matte and cosy. */
  roughness: {
    land: 0.95,
    foliage: 0.82,
    bark: 0.88,
    wood: 0.78,
    stone: 0.86,
    plaster: 0.92,
    cloth: 0.95,
    skin: 0.72,
    hair: 0.78,
    leather: 0.84,
    metal: 0.42,
    water: 0.08,
    glass: 0.16
  },
  metalness: { cloth: 0, wood: 0.02, stone: 0.03, metal: 0.72, water: 0.06 },
  envMapIntensity: { land: 0.5, foliage: 0.55, props: 0.7, character: 0.85, water: 1.5 },
  /** Soft shadow bias tokens shared by the sun. */
  shadow: { bias: -0.0004, normalBias: 0.02, radius: 2.4 }
} as const;

/* ------------------------------------------------------------------ lighting and atmosphere */

export const LIGHTING = {
  sunColour: PALETTE.sun,
  sunIntensity: 2.9,
  /** Normalised golden-hour direction (low sun, warm side light, shadows toward the camera). */
  sunDirection: { x: -0.6104, y: 0.4529, z: 0.6498 },
  hemiSky: 0xe4f2ff,
  hemiGround: 0x8f9a70,
  hemiIntensity: 1.08,
  ambientColour: 0xfff4e2,
  ambientIntensity: 0.18,
  exposure: 1.12,
  fogNear: 85,
  fogFar: 330
} as const;

/* ------------------------------------------------------------------ characters */

export interface LookPalette {
  skin: Hex;
  hair: Hex;
  top: Hex;
  bottom: Hex;
  shoes: Hex;
  hat: Hex;
  bag: Hex;
  scarf: Hex;
  belt: Hex;
}

/** Skin tones: warm and varied, all readable against the light land. */
export const SKIN_TONES: Hex[] = [0x8a5a3c, 0xa9714a, 0xc08a5e, 0x6f4630, 0xe0b089, 0x9a6a48];
export const HAIR_COLOURS: Hex[] = [0x3a2a20, 0x6b4a2f, 0x9a6b3c, 0xc9a25a, 0x2b2b33, 0x7a3f2c, 0xd9d2c4];
export const CLOTH_COLOURS: Hex[] = [0x1e9bf5, 0x5fbf8f, 0xf2a65a, 0xe8778a, 0x8f7fe0, 0xf2d06b, 0x6fc7d8, 0xd8e4ea];
export const BOTTOM_COLOURS: Hex[] = [0x25415e, 0x3f5a46, 0x6b5642, 0x4a4f6b, 0x8a6b4a, 0x3d3f47];
export const SHOE_COLOURS: Hex[] = [0x3b2f26, 0xf2f0e6, 0x8a5a3c, 0x2f3a46];
export const HAT_COLOURS: Hex[] = [0xd8c07a, 0x4b3826, 0xe8e2d0, 0x7aa3c4];
export const BAG_COLOURS: Hex[] = [0xa8714a, 0x7d5a37, 0x5f6b57, 0xb89a6a];

/** One authored outfit palette for the player; the customiser swaps individual entries. */
export const PLAYER_LOOK_PALETTE: LookPalette = {
  skin: SKIN_TONES[0],
  hair: HAIR_COLOURS[0],
  top: 0x1e9bf5,
  bottom: 0x25415e,
  shoes: SHOE_COLOURS[0],
  hat: HAT_COLOURS[0],
  bag: BAG_COLOURS[0],
  scarf: 0xf2d06b,
  belt: 0x6b4a30
};

/* ------------------------------------------------------------------ UI tokens */

/** HUD colours, so the interface matches the world it sits on. */
export const UI = {
  panel: 'rgba(24, 34, 28, 0.72)',
  panelSolid: '#22322a',
  ink: '#f6f2e6',
  accent: '#8fd977',
  accentStrong: '#5fc46a',
  gold: '#f4cf7a',
  shadow: '0 10px 30px rgba(12, 20, 16, 0.35)',
  radius: '18px'
} as const;
