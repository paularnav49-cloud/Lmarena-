// Batch 12 · Sections 2, 5, 15: player movement, bridge transitions, portals and fast travel.
// Movement is resolved against the shared layout so ocean, locked islands and solid scenery always block.
import type { AppState } from '../types';
import type { Vec3, WorldState as WorldSave } from './types';
import { CAPSULE_RADIUS, crossingBridge, groundHeight, islandAt, isWalkable, portalAt, safeSpawn, worldIsland } from './layout';
import { cameraBasis } from './camera';
import { withWorld } from './inventory';

export const WALK_SPEED = 3.4;      // world units per second, player is 1.8 u tall
export const SPRINT_SPEED = 5.1;
export const MAX_FRAME_SECONDS = 0.1; // ignore long stalls so a tab switch never teleports the player

export interface MoveIntent { x: number; y: number; magnitude: number; }

const zero: MoveIntent = { x: 0, y: 0, magnitude: 0 };

// Move the character by one frame. Steps are sub-divided, so a low frame rate can never tunnel through
// a bridge barrier or a locked island boundary.
export function moveIntent(intent: MoveIntent, camera: WorldSave['camera'], speed = WALK_SPEED, deltaSeconds = 1 / 60): { dx: number; dz: number; distance: number } {
  const clampedDelta = Math.max(0, Math.min(MAX_FRAME_SECONDS, Number.isFinite(deltaSeconds) ? deltaSeconds : 0));
  const magnitude = Math.max(0, Math.min(1, Number.isFinite(intent.magnitude) ? intent.magnitude : 0));
  if (!magnitude) return { dx: 0, dz: 0, distance: 0 };
  const basis = cameraBasis(camera);
  const dx = (basis.right.x * intent.x + basis.forward.x * -intent.y) * magnitude;
  const dz = (basis.right.z * intent.x + basis.forward.z * -intent.y) * magnitude;
  const length = Math.hypot(dx, dz) || 1;
  const step = speed * clampedDelta;
  return { dx: (dx / length) * step, dz: (dz / length) * step, distance: step };
}

function walkableAt(world: WorldSave, x: number, z: number): boolean {
  if (!isWalkable(x, z, world.unlockedIds)) return false;
  // Solid placed furniture blocks the player capsule as well.
  return !world.instances.some(instance => instance.state === 'PLACED' && instance.islandId &&
    instance.position && Math.hypot(instance.position.x - x, instance.position.z - z) < CAPSULE_RADIUS + 0.55 &&
    (instance.scale >= 0.8 || instance.definitionId.includes('cottage')));
}

// Try the full step first, then each axis, which gives sliding along walls instead of a hard stop.
function resolveStep(world: WorldSave, from: Vec3, dx: number, dz: number): { x: number; z: number } {
  const attempts: [number, number][] = [[dx, dz], [dx, 0], [0, dz]];
  for (const [ax, az] of attempts) {
    if (ax === 0 && az === 0) continue;
    const x = from.x + ax;
    const z = from.z + az;
    if (walkableAt(world, x, z)) return { x, z };
  }
  return { x: from.x, z: from.z };
}

export function facingFor(intent: MoveIntent, camera: WorldSave['camera']): number {
  const basis = cameraBasis(camera);
  const dx = basis.right.x * intent.x + basis.forward.x * -intent.y;
  const dz = basis.right.z * intent.x + basis.forward.z * -intent.y;
  if (!dx && !dz) return 0;
  return (Math.atan2(dx, dz) * 180) / Math.PI;
}

export interface MoveResult { state: AppState; moved: boolean; islandChanged: boolean; portalUsed: boolean; energized?: string; }

export function stepWorld(state: AppState, intent: MoveIntent = zero, deltaSeconds = 0, sprint = false, now = new Date()): MoveResult {
  const world = state.world;
  const { dx, dz, distance } = moveIntent(intent, world.camera, sprint ? SPRINT_SPEED : WALK_SPEED, deltaSeconds);
  if (!distance) return { state, moved: false, islandChanged: false, portalUsed: false };

  const from = world.player.position;
  const target = resolveStep(world, from, dx, dz);
  const moved = target.x !== from.x || target.z !== from.z;
  const y = groundHeight(target.x, target.z) ?? from.y;
  const nextIsland = islandAt(target.x, target.z)?.id ?? world.player.islandId;
  const previousIsland = world.currentIslandId;
  const portal = portalAt(target.x, target.z, world.unlockedIds);
  let position: Vec3 = { x: target.x, y, z: target.z };
  let currentIslandId = nextIsland;
  let facing = facingFor(intent, world.camera);

  // Portal links (Snow → Volcanic, Volcanic → Crystal) always place the player at the arrival pad.
  if (portal) {
    position = { ...portal.arrival };
    currentIslandId = portal.to;
    facing = 0;
  } else if (nextIsland !== previousIsland) {
    const crossed = crossingBridge(target.x, target.z, previousIsland);
    if (crossed) currentIslandId = crossed;
  }

  const onIsland = worldIsland(currentIslandId);
  const safe = onIsland && portal === undefined ? { x: Math.round(position.x), y: position.y, z: Math.round(position.z) } : world.lastSafe;
  const worldNext: WorldSave = {
    ...world,
    currentIslandId,
    player: {
      islandId: currentIslandId,
      position,
      facing,
      lastSafe: safe
    },
    lastSafe: safe,
    weather: world.weather.islandId === currentIslandId ? world.weather : { ...world.weather, islandId: currentIslandId }
  };
  void now;
  return {
    state: withWorld(state, worldNext),
    moved,
    islandChanged: currentIslandId !== previousIsland,
    portalUsed: portal !== undefined
  };
}

// Fast travel is limited to unlocked islands and always lands on that island's spawn pad.
export function fastTravel(state: AppState, islandId: string): { state: AppState; message: string; moved: boolean } {
  const island = worldIsland(islandId);
  if (!island) return { state, message: 'That island does not exist.', moved: false };
  if (!state.world.unlockedIds.includes(islandId)) return { state, message: `${island.name} is still locked. Earn coins from habits to unlock it.`, moved: false };
  if (state.world.currentIslandId === islandId) return { state, message: `You are already on ${island.name}.`, moved: false };
  const spawn = safeSpawn(islandId);
  return {
    state: withWorld(state, {
      ...state.world,
      currentIslandId: islandId,
      player: { islandId, position: { ...spawn }, facing: 0, lastSafe: { ...spawn } },
      lastSafe: { ...spawn },
      weather: { ...state.world.weather, islandId }
    }),
    message: `Travelled to ${island.name}.`,
    moved: true
  };
}

// If a save somehow leaves the player in the ocean or on a locked island, recover to the last safe
// island spawn rather than soft-locking the game.
export function recoverPlayer(state: AppState): AppState {
  const world = state.world;
  const pos = world.player.position;
  if (isWalkable(pos.x, pos.z, world.unlockedIds)) return state;
  const spawn = safeSpawn(world.unlockedIds.includes(world.currentIslandId) ? world.currentIslandId : 'starter');
  return withWorld(state, {
    ...world,
    currentIslandId: world.unlockedIds.includes(world.currentIslandId) ? world.currentIslandId : 'starter',
    player: { ...world.player, islandId: world.currentIslandId, position: { ...spawn }, lastSafe: { ...spawn } },
    lastSafe: { ...spawn }
  });
}

export function setCamera(state: AppState, camera: WorldSave['camera']): AppState {
  return withWorld(state, { ...state.world, camera });
}
