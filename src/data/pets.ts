import { WALK_RADIUS } from './worldmap';

/**
 * Batch 17 section 6: pets are living companions. Their motion is a tiny deterministic state machine
 * (idle -> wander -> follow) that is evaluated once per frame and never touches the save: ownership and
 * the chosen spot stay in `state.pets`, so a restart puts every companion back where the player left it
 * and then lets it roam again.
 *
 * `canStand` is supplied by the caller (island walkability + building/prop colliders), which keeps the
 * "no walking through buildings, no falling off the island" rule testable without a renderer.
 */

/**
 * Batch 20 §8 — the companion moves like an animal, not like a drifting prop.
 *
 * The old tuning started following 6.5 m behind at a 1.15 m/s walk and only ever trotted at 2.9 m/s,
 * which is slower than the player, so a pet was permanently creeping after you. The new speeds are
 * gait-based: an amble while wandering, a trot to keep up, and a real gallop when it has fallen behind.
 * The pet also stops short of you instead of walking into your legs, and it turns with a finite turn
 * rate, so it banks into corners instead of snapping.
 */
export const PET_FOLLOW_START = 3.2;
export const PET_FOLLOW_STOP = 1.5;
export const PET_WANDER_RADIUS = 4.6;
export const PET_WALK_SPEED = 1.6;
export const PET_TROT_SPEED = 3.6;
export const PET_GALLOP_SPEED = 5.4;
/** Radians per second the body may rotate; limits the snap when the target flips. */
export const PET_TURN_RATE = 6.5;
export const PET_SEPARATION = 0.9;
export const PET_SAFE_MARGIN = 1.4;

export type PetMode = 'idle' | 'wander' | 'follow';

export interface PetMotion {
  x: number;
  z: number;
  /** Facing in radians (atan2 of the movement direction). */
  heading: number;
  targetX: number;
  targetZ: number;
  mode: PetMode;
  /** Radians per second of the idle bob phase; each pet gets its own offset. */
  phase: number;
  /** ms timestamp until which the pet keeps its current idle/wander decision. */
  waitUntil: number;
  /** Last mode change, used by the subtle hop when a pet starts following. */
  hop: number;
}

export interface PetPoint { x: number; z: number; }

const hash = (seed: number): number => {
  const value = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return value - Math.floor(value);
};

export function createPetMotion(x = 0, z = 0, seed = 1, now = 0): PetMotion {
  return {
    x,
    z,
    heading: hash(seed) * Math.PI * 2,
    targetX: x,
    targetZ: z,
    mode: 'idle',
    phase: hash(seed + 7) * Math.PI * 2,
    waitUntil: now + 600 + hash(seed + 3) * 1800,
    hop: 0
  };
}

/** Keeps a point on the walkable disc with a margin, then lets the caller veto it. */
export function clampToIsland(x: number, z: number, margin = PET_SAFE_MARGIN): PetPoint {
  const limit = Math.max(1, WALK_RADIUS - margin);
  const distance = Math.hypot(x, z);
  if (distance <= limit || distance === 0) return { x, z };
  return { x: (x / distance) * limit, z: (z / distance) * limit };
}

export type StandCheck = (x: number, z: number) => boolean;

/** A random spot near the player, rejected if it is off the island or inside a building. */
export function pickWanderTarget(motion: PetMotion, player: PetPoint, now: number, canStand: StandCheck, seed = 1): PetPoint {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const angle = hash(seed + attempt * 13 + now * 0.0007) * Math.PI * 2;
    const radius = 1.2 + hash(seed + attempt * 7 + 41) * (PET_WANDER_RADIUS - 1.2);
    const candidate = clampToIsland(player.x + Math.cos(angle) * radius, player.z + Math.sin(angle) * radius);
    if (canStand(candidate.x, candidate.z)) return candidate;
  }
  return { x: motion.x, z: motion.z };
}

/**
 * Advance one pet for `dt` seconds.
 *
 *  * Far from the player -> follow until close again, at a trot.
 *  * Close -> wander a couple of metres, pause, wander again.
 *  * A blocked target never traps the pet: it stops, waits, and picks another spot next tick.
 */
export function stepPet(motion: PetMotion, player: PetPoint, dt: number, now: number, canStand: StandCheck, seed = 1): PetMotion {
  const distanceToPlayer = Math.hypot(motion.x - player.x, motion.z - player.z);
  let { mode, targetX, targetZ, waitUntil } = motion;

  if (distanceToPlayer > PET_FOLLOW_START) {
    if (mode !== 'follow') {
      mode = 'follow';
      waitUntil = now;
    }
    // Batch 17 §6 fix: the follow target is the player, refreshed every tick, so a pet left behind
    // actually closes the distance instead of trotting on the spot.
    targetX = player.x;
    targetZ = player.z;
  } else if (mode === 'follow' && distanceToPlayer <= PET_FOLLOW_STOP) {
    mode = 'idle';
    targetX = motion.x;
    targetZ = motion.z;
    waitUntil = now + 500 + hash(seed + 11) * 1200;
  } else if (mode !== 'follow' && now >= waitUntil) {
    mode = 'wander';
    const next = pickWanderTarget(motion, player, now + hash(seed + 5) * 1000, canStand, seed);
    targetX = next.x;
    targetZ = next.z;
    waitUntil = now + 1600;
  }

  let x = motion.x;
  let z = motion.z;
  let hop = motion.hop;
  // Gait by distance: amble, trot, then a gallop when the pet is properly behind.
  const speed = mode === 'follow'
    ? (distanceToPlayer > 7 ? PET_GALLOP_SPEED : distanceToPlayer > 3.6 ? PET_TROT_SPEED : PET_WALK_SPEED * 1.4)
    : PET_WALK_SPEED;
  let goalDistance = Math.hypot(targetX - x, targetZ - z);

  // Turn rate: the heading eases toward the walk direction, and the pet slows down while it pivots.
  const desired = goalDistance > 0.001 ? Math.atan2(targetZ - z, targetX - x) : motion.heading;
  let delta = desired - motion.heading;
  while (delta > Math.PI) delta -= Math.PI * 2;
  while (delta < -Math.PI) delta += Math.PI * 2;
  const maxTurn = PET_TURN_RATE * Math.max(0, Math.min(0.05, dt));
  const turn = Math.max(-maxTurn, Math.min(maxTurn, delta));
  const heading = motion.heading + turn;
  const pivoting = Math.abs(delta) > 1.2;

  if (mode === 'follow' || (mode === 'wander' && goalDistance > 0.15)) {
    const pace = pivoting ? speed * 0.35 : speed;
    const stepLength = pace * Math.max(0, Math.min(0.05, dt));
    const ratio = goalDistance > 0 ? Math.min(1, stepLength / goalDistance) : 0;
    const nextX = x + (targetX - x) * ratio;
    const nextZ = z + (targetZ - z) * ratio;
    const clamped = clampToIsland(nextX, nextZ);
    if (canStand(clamped.x, clamped.z)) {
      if (motion.mode !== 'follow' && mode === 'follow') hop = now;
      x = clamped.x;
      z = clamped.z;
    } else {
      // Blocked: stop and re-plan next frame rather than pushing into a wall.
      targetX = x;
      targetZ = z;
      waitUntil = now + 400;
      if (mode === 'wander') mode = 'idle';
    }
  } else if (mode === 'wander' && goalDistance <= 0.15) {
    mode = 'idle';
    targetX = x;
    targetZ = z;
    waitUntil = now + 900 + hash(seed + 17) * 2200;
  }
  goalDistance = Math.hypot(targetX - x, targetZ - z);

  return {
    ...motion,
    x,
    z,
    heading,
    targetX,
    targetZ,
    mode,
    waitUntil,
    hop
  };
}

/** Distance a pet should keep from the player when it is not following. */
export function petIsClose(motion: PetMotion, player: PetPoint): boolean {
  return Math.hypot(motion.x - player.x, motion.z - player.z) <= PET_FOLLOW_STOP + 0.5;
}
