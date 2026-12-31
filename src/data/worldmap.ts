import type { AppState } from '../types';
import { ISLANDS } from './islands';

// Batch 12 section 2: one connected world. The six existing islands keep their ids, names, prices and
// order, but they now live at fixed coordinates in a shared ocean with walkable bridges between
// ordinary neighbours. All geometry here is expressed in coordinates relative to the island the
// player is currently standing on, so the player controller keeps a local frame.

// Batch 17 section 1: every island is 2.7x its old walkable area (radius 11.8 -> 19.5 m), with the
// world spacing widened in the same proportion so the bridges keep their 10-11 m decks and the
// islands never merge into one landmass. All geometry reads these constants; nothing re-hardcodes them.
export const ISLAND_RADIUS = 20.0;
export const WALK_RADIUS = 19.5;
export const BRIDGE_SHORE = 19.3;
/** Radius of the sand/rock ring that meets the water. */
export const COAST_RADIUS = 20.35;
export const COAST_SKIRT_RADIUS = 21.1;
export const WORLD_SPACING = 51;
export const OCEAN_Y = 0;
export const BRIDGE_DECK_Y = 0.55;
export const BRIDGE_WIDTH = 3.5;
export const BARRIER_INSET = 1.6;

export interface IslandSpot {
  id: string;
  name: string;
  center: { x: number; z: number };
  theme: string;
  neighbors: string[];
}

/** Fixed world layout: a hub island with four neighbours and a sixth island past the snow. */
export const WORLD_ISLANDS: IslandSpot[] = [
  { id: 'starter', name: 'Starter Island', center: { x: 0, z: 0 }, theme: 'green', neighbors: ['forest', 'desert', 'snow', 'volcanic'] },
  { id: 'forest', name: 'Forest Island', center: { x: 0, z: -WORLD_SPACING }, theme: 'forest', neighbors: ['starter'] },
  { id: 'desert', name: 'Desert Island', center: { x: WORLD_SPACING, z: 0 }, theme: 'desert', neighbors: ['starter'] },
  { id: 'snow', name: 'Snow Island', center: { x: 0, z: WORLD_SPACING }, theme: 'snow', neighbors: ['starter', 'crystal'] },
  { id: 'volcanic', name: 'Volcanic Island', center: { x: -WORLD_SPACING, z: 0 }, theme: 'volcanic', neighbors: ['starter'] },
  { id: 'crystal', name: 'Crystal Island', center: { x: 0, z: WORLD_SPACING * 2 }, theme: 'crystal', neighbors: ['snow'] }
];

export const worldIsland = (id: string): IslandSpot | undefined => WORLD_ISLANDS.find(island => island.id === id);
export const isUnlocked = (state: AppState, id: string): boolean => state.islands.unlockedIds.includes(id);

/** The island's centre expressed in the frame of `activeId`. */
export function relativeCenter(activeId: string, id: string): { x: number; z: number } {
  const active = worldIsland(activeId) ?? WORLD_ISLANDS[0];
  const other = worldIsland(id) ?? WORLD_ISLANDS[0];
  return { x: other.center.x - active.center.x, z: other.center.z - active.center.z };
}

export const islandDefinitions = (): { id: string; name: string; price: number; theme: string; description: string }[] =>
  ISLANDS.map(island => ({ id: island.id, name: island.name, price: island.price, theme: island.theme, description: island.description }));

export interface Bridge {
  from: string;
  to: string;
  /** Start of the deck near the active island, in active-local coordinates. */
  ax: number;
  az: number;
  /** End of the deck at the neighbour's coast. */
  bx: number;
  bz: number;
  /** Deck length between the two coasts (not the distance between island centres). */
  length: number;
  width: number;
  deckY: number;
  locked: boolean;
}

export function bridgeBetween(activeId: string, otherId: string): Bridge | undefined {
  const active = worldIsland(activeId);
  const other = worldIsland(otherId);
  if (!active || !other) return undefined;
  if (!active.neighbors.includes(otherId) && !other.neighbors.includes(activeId)) return undefined;
  const center = relativeCenter(activeId, otherId);
  const length = Math.hypot(center.x, center.z) || 1;
  const ux = center.x / length;
  const uz = center.z / length;
  return {
    from: activeId,
    to: otherId,
    ax: ux * BRIDGE_SHORE,
    az: uz * BRIDGE_SHORE,
    bx: center.x - ux * BRIDGE_SHORE,
    bz: center.z - uz * BRIDGE_SHORE,
    length: Math.max(1, length - BRIDGE_SHORE * 2),
    width: BRIDGE_WIDTH,
    deckY: BRIDGE_DECK_Y,
    locked: true
  };
}

/** Every bridge leaving the active island, with its lock state resolved from the save. */
export function bridgesFrom(state: AppState, activeId = state.islands.activeId): Bridge[] {
  const island = worldIsland(activeId);
  if (!island) return [];
  return island.neighbors.map(id => {
    const bridge = bridgeBetween(activeId, id);
    if (!bridge) return undefined;
    return { ...bridge, locked: !isUnlocked(state, id) };
  }).filter((bridge): bridge is Bridge => Boolean(bridge));
}

export interface BridgePoint { bridge: Bridge; t: number; offset: number; distance: number; }

export function bridgePoint(bridge: Bridge, x: number, z: number): BridgePoint | undefined {
  const dx = bridge.bx - bridge.ax;
  const dz = bridge.bz - bridge.az;
  const lengthSq = dx * dx + dz * dz;
  if (!lengthSq) return undefined;
  const t = ((x - bridge.ax) * dx + (z - bridge.az) * dz) / lengthSq;
  if (t < -0.05 || t > 1.05) return undefined;
  const px = bridge.ax + dx * t;
  const pz = bridge.az + dz * t;
  const offset = Math.hypot(x - px, z - pz);
  if (offset > bridge.width / 2) return undefined;
  return { bridge, t, offset, distance: Math.hypot(x - px, z - pz) };
}

/** Terrain height of any island, identical to the renderer's landform. */
export function terrainHeight(radius: number, angle: number): number {
  const r = Math.min(ISLAND_RADIUS, Math.max(0, radius));
  const t = r / WALK_RADIUS;
  return 0.23 + 0.88 * Math.pow(Math.max(0, 1 - t), 1.45) + 0.16 * Math.sin(t * 16 + Math.sin(angle * 2) * 0.6) * Math.pow(t, 1.2);
}

/** Slope of the terrain along +Z at a point, used by the character's ground alignment. */
export function terrainSlope(x: number, z: number): { x: number; z: number } {
  const h = 0.25;
  const a0 = Math.atan2(z, x);
  return {
    x: terrainHeight(Math.hypot(x + h, z), Math.atan2(z, x + h)) - terrainHeight(Math.hypot(x - h, z), Math.atan2(z, x - h)),
    z: terrainHeight(Math.hypot(x, z + h), a0) - terrainHeight(Math.hypot(x, z - h), a0)
  };
}

export type GroundKind = 'island' | 'bridge' | 'ocean';

export interface Ground {
  kind: GroundKind;
  y: number;
  islandId?: string;
  walkable: boolean;
  /** Why a walkable-looking surface is blocked: ocean water or a locked island. */
  blocked?: 'ocean' | 'locked';
  bridge?: Bridge;
  /** Progress along a bridge, 0 at the active coast and 1 at the neighbour coast. */
  t?: number;
  /** Distance from the active island's centre. */
  radius: number;
  angle: number;
}

/**
 * What is under a point of the world. The player may stand on an island disc, or on a bridge deck.
 * Ocean water is never walkable, and a bridge that ends at a locked island stops at its barrier.
 */
export function groundAt(state: AppState, x: number, z: number, activeId = state.islands.activeId): Ground {
  const radius = Math.hypot(x, z);
  const angle = Math.atan2(z, x);
  const local: Ground = { kind: 'ocean', y: OCEAN_Y, walkable: false, blocked: 'ocean', radius, angle };
  if (radius <= WALK_RADIUS) {
    return { kind: 'island', y: terrainHeight(radius, angle), islandId: activeId, walkable: true, radius, angle };
  }
  // Batch 14 fix: the deck starts at BRIDGE_SHORE, which is inside the shoreline ring. The ring is not
  // walkable, so the bridge has to be tested before the "coast but too far out" case - otherwise the
  // player stops ~0.35 m short of the planks and can never reach any neighbouring island.
  for (const bridge of bridgesFrom(state, activeId)) {
    const point = bridgePoint(bridge, x, z);
    if (!point || point.t > 1) continue;
    const limit = bridge.locked ? 1 - BARRIER_INSET / Math.max(bridge.length, 1) : 1;
    const walkable = point.t <= limit;
    return { kind: 'bridge', y: bridge.deckY, walkable, bridge, t: point.t, radius, angle, ...(walkable ? {} : { blocked: 'locked' as const, islandId: bridge.to }) };
  }
  if (radius <= ISLAND_RADIUS + 0.05) {
    return { kind: 'island', y: terrainHeight(radius, angle), islandId: activeId, walkable: false, radius, angle };
  }
  for (const id of worldIsland(activeId)?.neighbors ?? []) {
    const center = relativeCenter(activeId, id);
    const localX = x - center.x;
    const localZ = z - center.z;
    const r = Math.hypot(localX, localZ);
    if (r > ISLAND_RADIUS + 0.05) continue;
    const unlocked = isUnlocked(state, id);
    return {
      kind: 'island',
      y: terrainHeight(r, Math.atan2(localZ, localX)),
      islandId: id,
      walkable: unlocked && r <= WALK_RADIUS,
      ...(unlocked ? {} : { blocked: 'locked' as const }),
      radius: r,
      angle: Math.atan2(localZ, localX)
    };
  }
  return local;
}

/** Whether a candidate step is allowed. Ocean and locked ground refuse, so the player can never fall. */
export function walkableAt(state: AppState, x: number, z: number, activeId = state.islands.activeId): { ok: boolean; ground: Ground } {
  const ground = groundAt(state, x, z, activeId);
  return { ok: ground.walkable, ground };
}

/** The unlocked neighbour the player has stepped onto, if any (drives the island hand-over). */
export function enteredIsland(state: AppState, x: number, z: number, activeId = state.islands.activeId): string | undefined {
  const ground = groundAt(state, x, z, activeId);
  if (ground.kind !== 'island' || !ground.islandId || ground.islandId === activeId) return undefined;
  return ground.walkable ? ground.islandId : undefined;
}

/** A locked island the player is pressing against, used to raise the purchase dialog once. */
export function barrierAt(state: AppState, x: number, z: number, activeId = state.islands.activeId): string | undefined {
  for (const bridge of bridgesFrom(state, activeId)) {
    if (!bridge.locked) continue;
    const point = bridgePoint(bridge, x, z);
    if (!point) continue;
    if (point.t >= 1 - (BARRIER_INSET + 2.4) / Math.max(bridge.length, 1)) return bridge.to;
  }
  return undefined;
}

/** Spawn point for an island, clear of bridges and props. */
export function spawnPoint(islandId: string): { x: number; z: number } {
  const spot = worldIsland(islandId) ?? WORLD_ISLANDS[0];
  return { x: spot.center.x, z: spot.center.z };
}

/** Interior scenery for the background islands, in active-local coordinates. */
export function backgroundIslands(state: AppState, activeId = state.islands.activeId): { id: string; offset: { x: number; z: number }; theme: string; locked: boolean }[] {
  return WORLD_ISLANDS.filter(island => island.id !== activeId).map(island => ({
    id: island.id,
    offset: relativeCenter(activeId, island.id),
    theme: island.theme,
    locked: !isUnlocked(state, island.id)
  }));
}
