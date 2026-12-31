// Batch 14 section 4: one measurement system for the whole island. The player rig is already built in
// metres (1 unit = 1 m), so every environment category is expressed in metres here and converted only
// at the call site. Categories are scaled individually - never by one global multiplier.

export const METRE = 1;

export const PLAYER_SCALE = {
  height: 1.8,
  shoulderWidth: 0.55,
  bodyDepth: 0.35,
  armLength: 0.7,
  legLength: 0.9,
  radius: 0.3
} as const;

export const HOUSE = {
  /** Peak of the roof above the ground the house stands on. */
  height: 5.5,
  width: 7,
  depth: 6,
  doorHeight: 2.15,
  doorWidth: 0.95,
  wallHeight: 3.4,
  foundationHeight: 0.45,
  eaveOverhang: 0.55,
  windowWidth: 1.15,
  windowHeight: 1.3,
  stepDepth: 0.6
} as const;

/** The house must read as roughly three players tall. */
export const HOUSE_TO_PLAYER = HOUSE.height / PLAYER_SCALE.height;

export type TreeSize = 'small' | 'medium' | 'large';

export const TREE_BANDS: Record<TreeSize, { min: number; max: number }> = {
  small: { min: 3, max: 4 },
  medium: { min: 5, max: 7 },
  large: { min: 8, max: 12 }
};

export const GRASS_BAND = { min: 0.1, max: 0.4 } as const;
export const BUSH_BAND = { min: 0.6, max: 1.5 } as const;
export const ROCK_BAND = { min: 0.3, max: 2 } as const;
export const BRIDGE = { width: 3.5, railingHeight: 1.1, plankDepth: 0.42, deckThickness: 0.16 } as const;
export const PLOT = { min: 1.5, max: 2, diameter: 1.7, soilDepth: 0.12 } as const;

/** Deterministic pseudo-random in [0,1) from an integer seed. */
export function unit(seed: number): number {
  const x = Math.sin(seed * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}

export function treeHeight(size: TreeSize, seed: number): number {
  const band = TREE_BANDS[size];
  return Number((band.min + unit(seed) * (band.max - band.min)).toFixed(3));
}

/** Loop scenery alternates small/medium/large so a grove never looks cloned. */
export function sceneryTreeSize(index: number, theme: string): TreeSize {
  if (theme === 'forest') return index % 3 === 0 ? 'large' : index % 3 === 1 ? 'medium' : 'small';
  return index % 4 === 0 ? 'large' : index % 4 === 2 ? 'small' : 'medium';
}

export function clampToBand(value: number, band: { min: number; max: number }): number {
  return Math.min(band.max, Math.max(band.min, value));
}

/** Decorative items bought from the shop are scaled per category, not with one blanket number. */
export function decorationScale(category: 'tree' | 'bush' | 'rock' | 'building' | 'prop', artSize: number, level = 1): number {
  const base = artSize / 72;
  const levelBoost = 1 + 0.1 * (Math.max(1, Math.min(3, level)) - 1);
  switch (category) {
    case 'tree': return base * 2.1 * levelBoost;
    case 'building': return base * 2.4 * levelBoost;
    case 'rock': return base * 1.35 * levelBoost;
    case 'bush': return base * 1.15 * levelBoost;
    default: return base * 1.2 * levelBoost;
  }
}

export function collisionRadius(category: 'tree' | 'bush' | 'rock' | 'building' | 'prop', scale: number): number {
  switch (category) {
    case 'tree': return Math.max(0.32, 0.22 * scale);
    case 'building': return Math.max(0.6, 0.55 * scale);
    case 'rock': return Math.max(0.28, 0.42 * scale);
    case 'bush': return Math.max(0.18, 0.3 * scale);
    default: return Math.max(0.2, 0.34 * scale);
  }
}

/** Bridge deck y stays a deck-height above the water; the walkable half-width follows the railing. */
export const BRIDGE_WALK_HALF_WIDTH = BRIDGE.width / 2 - 0.25;
