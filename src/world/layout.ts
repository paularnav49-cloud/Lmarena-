import type { BridgeDefinition, IslandDefinition, PortalDefinition, Vec3 } from './types';

// One shared coordinate system for all six islands, bridges and portals.
// Units are adapted from the specification to the existing lightweight 2.5D engine.
export const PLAYER_HEIGHT = 1.8;
export const OCEAN_LEVEL = 0;
export const CAPSULE_RADIUS = 0.35;

export const WORLD_ISLANDS: IslandDefinition[] = [
  {
    id: 'starter', name: 'Starter Island', price: 0, theme: 'green',
    terrain: './assets/islands/starter.svg',
    description: 'Your first quiet green home.',
    purpose: 'Home base, farmland, garden and plaza.',
    center: { x: 0, y: 2.0, z: 0 }, radius: 50, groundY: 2.0,
    spawn: { x: 0, y: 2.0, z: -10 }, entrance: { x: 48, y: 2.0, z: 0 }, exit: { x: 48, y: 2.0, z: 0 },
    placementBounds: { minX: -40, maxX: 40, minZ: -40, maxZ: 40 }
  },
  {
    id: 'forest', name: 'Forest Island', price: 500, theme: 'forest',
    terrain: './assets/islands/forest.svg',
    description: 'Mossy groves and deep woodland shade.',
    purpose: 'Harvest wood from trees and stone from deposits.',
    center: { x: 130, y: 2.5, z: 20 }, radius: 50, groundY: 2.5,
    spawn: { x: 95, y: 2.5, z: 20 }, entrance: { x: 82, y: 2.5, z: 20 }, exit: { x: 178, y: 2.5, z: 20 },
    placementBounds: { minX: 90, maxX: 170, minZ: -20, maxZ: 60 }
  },
  {
    id: 'desert', name: 'Desert Island', price: 1200, theme: 'desert',
    terrain: './assets/islands/desert.svg',
    description: 'Warm dunes, sandstone and desert blooms.',
    purpose: 'Marketplace, themed decorations and resource exchanges.',
    center: { x: 255, y: 2.0, z: -10 }, radius: 50, groundY: 2.0,
    spawn: { x: 220, y: 2.0, z: -10 }, entrance: { x: 207, y: 2.0, z: -10 }, exit: { x: 303, y: 2.0, z: -10 },
    placementBounds: { minX: 215, maxX: 295, minZ: -50, maxZ: 30 }
  },
  {
    id: 'snow', name: 'Snow Island', price: 2500, theme: 'snow',
    terrain: './assets/islands/snow.svg',
    description: 'Snowy ridges beneath a clear winter sky.',
    purpose: 'Ice fishing, excavation and expeditions.',
    center: { x: 380, y: 4.0, z: 20 }, radius: 50, groundY: 4.0,
    spawn: { x: 345, y: 4.0, z: 20 }, entrance: { x: 332, y: 4.0, z: 20 }, exit: { x: 428, y: 4.0, z: 20 },
    placementBounds: { minX: 340, maxX: 420, minZ: -20, maxZ: 60 }
  },
  {
    id: 'volcanic', name: 'Volcanic Island', price: 5000, theme: 'volcanic',
    terrain: './assets/islands/volcanic.svg',
    description: 'Dark basalt, ember light and cooled lava.',
    purpose: 'Forge, crafting recipes and upgrade stations.',
    center: { x: 510, y: 3.0, z: 0 }, radius: 50, groundY: 3.0,
    spawn: { x: 475, y: 3.0, z: 0 }, entrance: { x: 462, y: 3.0, z: 0 }, exit: { x: 558, y: 3.0, z: 0 },
    placementBounds: { minX: 470, maxX: 550, minZ: -40, maxZ: 40 }
  },
  {
    id: 'crystal', name: 'Crystal Island', price: 10000, theme: 'crystal',
    terrain: './assets/islands/crystal.svg',
    description: 'Glowing crystal gardens for a long-term goal.',
    purpose: 'Crystal harvesting, transformation and fast travel hub.',
    center: { x: 640, y: 3.5, z: 25 }, radius: 50, groundY: 3.5,
    spawn: { x: 605, y: 3.5, z: 25 }, entrance: { x: 592, y: 3.5, z: 25 }, exit: { x: 640, y: 3.5, z: 25 },
    placementBounds: { minX: 600, maxX: 680, minZ: -15, maxZ: 65 }
  }
];

export const BRIDGES: BridgeDefinition[] = [
  { id: 'B1', from: 'starter', to: 'forest', start: { x: 46, y: 2.0, z: 0 }, end: { x: 84, y: 2.5, z: 20 }, width: 5.0, kind: 'bridge' },
  { id: 'B2', from: 'forest', to: 'desert', start: { x: 176, y: 2.5, z: 20 }, end: { x: 209, y: 2.0, z: -10 }, width: 5.0, kind: 'bridge' },
  { id: 'B3', from: 'desert', to: 'snow', start: { x: 301, y: 2.0, z: -10 }, end: { x: 334, y: 4.0, z: 20 }, width: 5.0, kind: 'bridge' }
];

export const PORTALS: PortalDefinition[] = [
  { id: 'P1', from: 'snow', to: 'volcanic', position: { x: 420, y: 4.0, z: 20 }, arrival: { x: 472, y: 3.0, z: 0 }, triggerRadius: 1.2 },
  { id: 'P2', from: 'volcanic', to: 'crystal', position: { x: 550, y: 3.0, z: 0 }, arrival: { x: 600, y: 3.5, z: 25 }, triggerRadius: 1.2 }
];

export const WORLD_BY_ID = new Map(WORLD_ISLANDS.map(island => [island.id, island]));
export const worldIsland = (id: string): IslandDefinition | undefined => WORLD_BY_ID.get(id);

export interface Zone {
  id: string;
  islandId: string;
  kind: 'station' | 'path' | 'spawn' | 'water' | 'lava' | 'structure' | 'farm' | 'portal';
  x: number;
  z: number;
  radius: number;
  label: string;
}

// Fixed scenery and stations; placement, walking and line-of-sight use these.
export const WORLD_ZONES: Zone[] = [
  // Starter: home, farmland, garden, plaza, paths
  { id: 'home', islandId: 'starter', kind: 'structure', x: -12, z: -16, radius: 6, label: 'Homeside cottage' },
  { id: 'plaza', islandId: 'starter', kind: 'path', x: 0, z: -10, radius: 5, label: 'Village plaza' },
  { id: 'farm', islandId: 'starter', kind: 'farm', x: -16, z: 8, radius: 9, label: 'Fenced farmland' },
  { id: 'garden', islandId: 'starter', kind: 'structure', x: 14, z: -18, radius: 6, label: 'Flower garden' },
  { id: 'starter-path', islandId: 'starter', kind: 'path', x: 18, z: 0, radius: 4, label: 'East path' },
  // Forest
  { id: 'forest-pond', islandId: 'forest', kind: 'water', x: 140, z: 38, radius: 9, label: 'Woodland pond' },
  { id: 'forest-trail', islandId: 'forest', kind: 'path', x: 130, z: 20, radius: 5, label: 'Forest trail' },
  // Desert
  { id: 'oasis', islandId: 'desert', kind: 'water', x: 268, z: 10, radius: 8, label: 'Desert oasis' },
  { id: 'market', islandId: 'desert', kind: 'station', x: 250, z: -10, radius: 6, label: 'Marketplace' },
  { id: 'trading-post', islandId: 'desert', kind: 'station', x: 266, z: -22, radius: 4.5, label: 'Trading post' },
  // Snow
  { id: 'frozen-lake', islandId: 'snow', kind: 'path', x: 392, z: 34, radius: 13, label: 'Frozen lake' },
  { id: 'village', islandId: 'snow', kind: 'structure', x: 360, z: 6, radius: 6, label: 'Snowy village' },
  { id: 'ice-cave', islandId: 'snow', kind: 'station', x: 408, z: 6, radius: 4.5, label: 'Ice cave entrance' },
  { id: 'expedition-camp', islandId: 'snow', kind: 'station', x: 366, z: 36, radius: 4.5, label: 'Expedition camp' },
  // Volcanic
  { id: 'lava', islandId: 'volcanic', kind: 'lava', x: 526, z: -20, radius: 11, label: 'Lava basin' },
  { id: 'forge', islandId: 'volcanic', kind: 'station', x: 500, z: 0, radius: 5, label: 'Volcanic forge' },
  { id: 'upgrade-station', islandId: 'volcanic', kind: 'station', x: 516, z: 16, radius: 4.5, label: 'Upgrade station' },
  // Crystal
  { id: 'crystal-forge', islandId: 'crystal', kind: 'station', x: 640, z: 25, radius: 5.5, label: 'Crystal forge' },
  { id: 'portal-hub', islandId: 'crystal', kind: 'portal', x: 650, z: 40, radius: 5, label: 'Portal hub' }
];

export function distance2D(ax: number, az: number, bx: number, bz: number): number {
  return Math.hypot(ax - bx, az - bz);
}

export function insideIsland(island: IslandDefinition, x: number, z: number, margin = 1): boolean {
  return distance2D(x, z, island.center.x, island.center.z) <= island.radius - margin;
}

export function islandAt(x: number, z: number, margin = 1): IslandDefinition | undefined {
  return WORLD_ISLANDS.find(island => insideIsland(island, x, z, margin));
}

export function bridgeProjection(bridge: BridgeDefinition, x: number, z: number): { t: number; lateral: number; distance: number } {
  const dx = bridge.end.x - bridge.start.x;
  const dz = bridge.end.z - bridge.start.z;
  const len2 = dx * dx + dz * dz;
  const t = len2 ? Math.max(0, Math.min(1, ((x - bridge.start.x) * dx + (z - bridge.start.z) * dz) / len2)) : 0;
  const px = bridge.start.x + dx * t;
  const pz = bridge.start.z + dz * t;
  return { t, lateral: distance2D(x, z, px, pz), distance: Math.sqrt(len2) };
}

export function bridgeAt(x: number, z: number): BridgeDefinition | undefined {
  return BRIDGES.find(bridge => {
    const p = bridgeProjection(bridge, x, z);
    return p.t > 0 && p.t < 1 && p.lateral <= bridge.width / 2 - CAPSULE_RADIUS;
  });
}

export function groundHeight(x: number, z: number): number | null {
  const island = islandAt(x, z, 0.5);
  if (island) return island.groundY;
  const bridge = bridgeAt(x, z);
  if (bridge) {
    const t = bridgeProjection(bridge, x, z).t;
    return bridge.start.y + (bridge.end.y - bridge.start.y) * t + 0.15;
  }
  return null;
}

// Solid scenery and hazards block movement and placement.
export function blockingZone(x: number, z: number, islandId: string): Zone | undefined {
  return WORLD_ZONES.find(zone => zone.islandId === islandId &&
    (zone.kind === 'water' || zone.kind === 'lava' || zone.kind === 'structure' || zone.kind === 'station') &&
    distance2D(x, z, zone.x, zone.z) < zone.radius + CAPSULE_RADIUS);
}

// A bridge is walkable from the unlocked side up to (never past) its locked barrier, so the player can
// always reach the purchase prompt but can never stand on a destination they have not bought.
export function bridgeWalkable(bridge: BridgeDefinition, x: number, z: number, unlockedIds: string[]): boolean {
  const fromOpen = unlockedIds.includes(bridge.from);
  const toOpen = unlockedIds.includes(bridge.to);
  if (!fromOpen && !toOpen) return false;
  if (fromOpen && toOpen) return true;
  const { t } = bridgeProjection(bridge, x, z);
  const length = Math.max(1, distance2D(bridge.start.x, bridge.start.z, bridge.end.x, bridge.end.z));
  if (fromOpen) return t <= Math.max(0.82, 1 - 4 / length) + 0.001;
  return t >= Math.min(0.18, 4 / length) - 0.001;
}

export function isWalkable(x: number, z: number, unlockedIds: string[]): boolean {
  const island = islandAt(x, z, 1);
  if (island) {
    if (!unlockedIds.includes(island.id)) return false;
    return !blockingZone(x, z, island.id);
  }
  const bridge = bridgeAt(x, z);
  if (!bridge) return false; // ocean is never walkable
  return bridgeWalkable(bridge, x, z, unlockedIds);
}

// Barrier sits on the locked side of each bridge; prevents crossing even at high speed.
export function barrierForBridge(bridge: BridgeDefinition, unlockedIds: string[]): { x: number; z: number; islandId: string; to: string } | null {
  if (unlockedIds.includes(bridge.from) && !unlockedIds.includes(bridge.to)) {
    const p = bridgeProjection(bridge, bridge.end.x, bridge.end.z);
    const t = Math.max(0.82, 1 - 4 / p.distance);
    return { x: bridge.start.x + (bridge.end.x - bridge.start.x) * t, z: bridge.start.z + (bridge.end.z - bridge.start.z) * t, islandId: bridge.from, to: bridge.to };
  }
  if (unlockedIds.includes(bridge.to) && !unlockedIds.includes(bridge.from)) {
    const p = bridgeProjection(bridge, bridge.end.x, bridge.end.z);
    const t = Math.min(0.18, 4 / p.distance);
    return { x: bridge.start.x + (bridge.end.x - bridge.start.x) * t, z: bridge.start.z + (bridge.end.z - bridge.start.z) * t, islandId: bridge.to, to: bridge.from };
  }
  return null;
}

export function portalAt(x: number, z: number, unlockedIds: string[]): PortalDefinition | undefined {
  return PORTALS.find(portal =>
    distance2D(x, z, portal.position.x, portal.position.z) <= portal.triggerRadius &&
    unlockedIds.includes(portal.from) && unlockedIds.includes(portal.to));
}

export function crossingBridge(x: number, z: number, fromIslandId: string): string | null {
  for (const bridge of BRIDGES) {
    const p = bridgeProjection(bridge, x, z);
    if (p.t > 0 && p.t < 1 && p.lateral <= bridge.width / 2) {
      if (bridge.from === fromIslandId && p.t >= 0.5) return bridge.to;
      if (bridge.to === fromIslandId && p.t <= 0.5) return bridge.from;
    }
  }
  return null;
}

export function safeSpawn(islandId: string): Vec3 {
  const island = worldIsland(islandId) ?? WORLD_ISLANDS[0];
  return { ...island.spawn };
}

export function validatePosition(pos: Vec3, unlockedIds: string[], fallbackIslandId = 'starter'): Vec3 {
  if (Number.isFinite(pos.x) && Number.isFinite(pos.z) && isWalkable(pos.x, pos.z, unlockedIds)) {
    const y = groundHeight(pos.x, pos.z);
    if (y !== null) return { x: pos.x, y, z: pos.z };
  }
  return safeSpawn(unlockedIds.includes(fallbackIslandId) ? fallbackIslandId : 'starter');
}

// Placement zones: island interior minus spawn, paths, fixed structures, stations, water, lava, farms and bridge entrances.
export function placementAllowed(islandId: string, x: number, z: number, unlockedIds: string[]): boolean {
  const island = worldIsland(islandId);
  if (!island || !unlockedIds.includes(islandId)) return false;
  const b = island.placementBounds;
  if (x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) return false;
  if (!insideIsland(island, x, z, 6)) return false;
  if (distance2D(x, z, island.spawn.x, island.spawn.z) < 5) return false;
  if (WORLD_ZONES.some(zone => zone.islandId === islandId && distance2D(x, z, zone.x, zone.z) < zone.radius + 2)) return false;
  if (BRIDGES.some(bridge => (bridge.from === islandId || bridge.to === islandId) &&
    bridgeProjection(bridge, x, z).lateral < bridge.width / 2 + 3 &&
    bridgeProjection(bridge, x, z).distance < 100)) return false;
  if (PORTALS.some(portal => (portal.from === islandId || portal.to === islandId) &&
    distance2D(x, z, portal.position.x, portal.position.z) < 6 ||
    (portal.to === islandId && distance2D(x, z, portal.arrival.x, portal.arrival.z) < 6))) return false;
  return true;
}

// Deterministic island overlap check used by tests.
export function islandsOverlap(): boolean {
  for (let i = 0; i < WORLD_ISLANDS.length; i++) {
    for (let j = i + 1; j < WORLD_ISLANDS.length; j++) {
      const a = WORLD_ISLANDS[i], b = WORLD_ISLANDS[j];
      if (distance2D(a.center.x, a.center.z, b.center.x, b.center.z) < a.radius + b.radius + 10) return true;
    }
  }
  return false;
}
