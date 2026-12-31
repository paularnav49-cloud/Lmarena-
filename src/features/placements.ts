import type { Bridge } from '../data/worldmap';

/**
 * Batch 14 fix: the starter house and pond are the only large hand-placed obstacles on an island, and
 * they must never sit on a bridge mouth. The bridge approaches are the only way off an island, so a
 * building that overlaps one silently traps the player. Everything about their placement lives here,
 * in metres, so the renderer and the tests use the same numbers.
 */

export interface Obstacle {
  x: number;
  z: number;
  r: number;
}

/** Free space kept around every bridge mouth, beyond the deck half-width (3.5 m deck -> 3.55 m disc). */
export const APPROACH_CLEARANCE = 1.8;

/** The 7 x 6 m starter house, parked in the north-west quadrant, away from all four bridges. */
export const STARTER_HOUSE = {
  x: -6.9,
  z: -6.9,
  /** Collision radius of each footprint circle. */
  radius: 2.15,
  /** Footprint circles in the house's local frame (x along the width, z along the depth). */
  colliders: [
    [0, 0],
    [-2.2, -1.8],
    [2.2, -1.8],
    [-2.2, 1.8],
    [2.2, 1.8]
  ] as [number, number][]
} as const;

/** Pond on the south-east rim, also clear of both neighbouring bridges. */
export const STARTER_POND = { x: 6.4, z: 5.6, radius: 1.6 } as const;

/** The house looks at the middle of the island so the door faces the play area. */
export const starterHouseYaw = (): number => Math.atan2(-STARTER_HOUSE.x, -STARTER_HOUSE.z);

/** Collision circles for the house (rotated into world space) plus the pond. */
export function starterObstacles(): Obstacle[] {
  const yaw = starterHouseYaw();
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  const obstacles: Obstacle[] = STARTER_HOUSE.colliders.map(([ox, oz]) => ({
    x: STARTER_HOUSE.x + ox * cos + oz * sin,
    z: STARTER_HOUSE.z - ox * sin + oz * cos,
    r: STARTER_HOUSE.radius
  }));
  obstacles.push({ x: STARTER_POND.x, z: STARTER_POND.z, r: STARTER_POND.radius });
  return obstacles;
}

/** Radius of the keep-clear disc around a bridge mouth. */
export const approachRadius = (bridge: Bridge): number => bridge.width / 2 + APPROACH_CLEARANCE;

/** True when a circle of `extra` radius at (x, z) would intrude on any bridge mouth. */
export function inApproachZone(x: number, z: number, bridges: Bridge[], extra = 0): boolean {
  return bridges.some(bridge => Math.hypot(x - bridge.ax, z - bridge.az) < approachRadius(bridge) + extra);
}

/** Drop anything that would block a bridge mouth (a safety net for decoration placed later). */
export function pruneApproachObstacles<T extends Obstacle>(solids: T[], bridges: Bridge[]): T[] {
  return solids.filter(solid => !inApproachZone(solid.x, solid.z, bridges, solid.r));
}

/** Would a body of `radius` at (x, z) collide with one of these obstacle circles? */
export function blockedByObstacles(solids: Obstacle[], x: number, z: number, radius: number): boolean {
  return solids.some(solid => Math.hypot(x - solid.x, z - solid.z) < solid.r + radius);
}
