// Batch 13 sections 10 and 11: one place that decides how much rendering the device is asked for.

export type Quality = 'low' | 'medium' | 'high';

export interface QualityProfile {
  label: string;
  /** devicePixelRatio ceiling. */
  pixelRatioCap: number;
  antialias: boolean;
  shadowMapSize: number;
  shadowRadius: number;
  /** Procedural image based lighting from the fixed sky. */
  environment: boolean;
  /** Terrain rings/sectors for the active island. */
  terrainRings: number;
  terrainSectors: number;
  grassTufts: number;
  /** Rocks and foliage gain a subdivision level on high. */
  foliageDetail: 0 | 1 | 2;
  /** Frame budget guide shown in the HUD/tests: 60 on high, 30 on low. */
  targetFps: 30 | 60;
}

export const QUALITY_STORAGE_KEY = 'habitisland-graphics';

export const QUALITY_PROFILES: Record<Quality, QualityProfile> = {
  low: { label: 'Low', pixelRatioCap: 1, antialias: false, shadowMapSize: 512, shadowRadius: 1, environment: false, terrainRings: 16, terrainSectors: 48, grassTufts: 80, foliageDetail: 0, targetFps: 30 },
  medium: { label: 'Medium', pixelRatioCap: 1.35, antialias: true, shadowMapSize: 1024, shadowRadius: 2, environment: true, terrainRings: 22, terrainSectors: 64, grassTufts: 140, foliageDetail: 1, targetFps: 60 },
  high: { label: 'High', pixelRatioCap: 1.6, antialias: true, shadowMapSize: 2048, shadowRadius: 2.5, environment: true, terrainRings: 32, terrainSectors: 88, grassTufts: 220, foliageDetail: 2, targetFps: 60 }
};

export const QUALITY_ORDER: Quality[] = ['low', 'medium', 'high'];

export function isQuality(value: unknown): value is Quality {
  return value === 'low' || value === 'medium' || value === 'high';
}

export function profileFor(quality: Quality): QualityProfile {
  return QUALITY_PROFILES[quality] ?? QUALITY_PROFILES.medium;
}

type Reader = { getItem(key: string): string | null };
type Writer = { setItem(key: string, value: string): void };

function safeStorage(): (Reader & Writer) | undefined {
  try {
    if (typeof localStorage === 'undefined') return undefined;
    return localStorage;
  } catch {
    return undefined;
  }
}

/** Device-local by design: graphics quality is a property of the phone, not of the saved island. */
export function loadQuality(storage: (Reader & Writer) | undefined = safeStorage()): Quality {
  try {
    const stored = storage?.getItem(QUALITY_STORAGE_KEY);
    return isQuality(stored) ? stored : 'medium';
  } catch {
    return 'medium';
  }
}

export function saveQuality(quality: Quality, storage: (Reader & Writer) | undefined = safeStorage()): void {
  if (!isQuality(quality)) return;
  try {
    storage?.setItem(QUALITY_STORAGE_KEY, quality);
  } catch {
    /* a full or blocked storage must never break the game */
  }
}

export function nextQuality(quality: Quality): Quality {
  const index = QUALITY_ORDER.indexOf(quality);
  return QUALITY_ORDER[(index + 1) % QUALITY_ORDER.length] ?? 'medium';
}
