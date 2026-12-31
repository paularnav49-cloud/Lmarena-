// Batch 14 section 8: jump physics. Pure integration so it can be tested without a renderer, and
// sub-stepped so a long frame cannot tunnel through the ground.

export const GRAVITY = 19.6; // m/s^2, inside the 18-22 target band
export const JUMP_HEIGHT = 1.15; // m, inside the 1.0-1.3 target band
export const JUMP_VELOCITY = Math.sqrt(2 * GRAVITY * JUMP_HEIGHT);
/** Longest single integration step; longer frames are split. */
const MAX_STEP = 1 / 120;

export interface JumpState {
  /** Height above the ground plane of the surface under the player, in metres. */
  height: number;
  velocity: number;
  airborne: boolean;
  /** Seconds since take-off, used by the animation. */
  airTime: number;
}

export function createJump(): JumpState {
  return { height: 0, velocity: 0, airborne: false, airTime: 0 };
}

/** Take-off. Refused while airborne, which is what makes infinite jumping impossible. */
export function tryJump(state: JumpState): JumpState {
  if (state.airborne || state.height > 1e-4) return state;
  return { height: 0, velocity: JUMP_VELOCITY, airborne: true, airTime: 0 };
}

/**
 * Advance the jump. Height is measured from the surface under the player, so it is always >= 0 and
 * lands exactly on 0: the character can never sink into the terrain, even on a long frame.
 */
export function stepJump(state: JumpState, dt: number): JumpState {
  if (!Number.isFinite(dt) || dt <= 0) return state;
  let height = Number.isFinite(state.height) ? state.height : 0;
  let velocity = Number.isFinite(state.velocity) ? state.velocity : 0;
  let airborne = state.airborne;
  let airTime = airborne ? state.airTime : 0;

  let remaining = Math.min(dt, 0.25);
  while (remaining > 0) {
    const step = Math.min(MAX_STEP, remaining);
    remaining -= step;
    if (!airborne) {
      height = 0;
      velocity = 0;
      break;
    }
    velocity -= GRAVITY * step;
    height += velocity * step;
    airTime += step;
    if (height <= 0) {
      height = 0;
      velocity = 0;
      airborne = false;
      airTime = 0;
      break;
    }
  }

  return { height, velocity, airborne, airTime };
}

/** World Y for the character: the surface it stands on plus its jump height. */
export function worldHeight(state: JumpState, groundY: number): number {
  return groundY + Math.max(0, state.height);
}

/** Peak of the current jump, handy for tests and for the HUD hint. */
export function apexHeight(state: JumpState): number {
  return state.height + (state.velocity > 0 ? (state.velocity * state.velocity) / (2 * GRAVITY) : 0);
}

/* ------------------------------------------------------------------ Batch 15 §10: input path */

/** How long a jump press stays queued while the character is still falling. */
export const JUMP_BUFFER_MS = 120;
/** How long after leaving the ground a jump is still accepted (late press on a ledge). */
export const COYOTE_MS = 80;

export interface JumpInput {
  /** Timestamp of the most recent unconsumed press, -Infinity when the buffer is empty. */
  requestedAt: number;
  /** Timestamp of the last frame the player was standing on something. */
  lastGroundedAt: number;
}

export function createJumpInput(now = 0): JumpInput {
  return { requestedAt: -Infinity, lastGroundedAt: now };
}

/** Queue a press. Repeated presses refresh the buffer instead of stacking jumps. */
export function requestJumpInput(input: JumpInput, now: number): JumpInput {
  return { ...input, requestedAt: now };
}

/**
 * The single writer that turns a queued press into a jump. It is the only place a jump can start,
 * which is what stops the button, the keyboard and the pointer from each launching their own jump.
 */
export function consumeJump(input: JumpInput, jump: JumpState, now: number, grounded: boolean): { jump: JumpState; input: JumpInput; jumped: boolean } {
  const idle: JumpInput = grounded ? { ...input, lastGroundedAt: now } : input;
  if (!Number.isFinite(idle.requestedAt)) return { jump, input: idle, jumped: false };
  const age = now - idle.requestedAt;
  if (age > JUMP_BUFFER_MS) return { jump, input: { ...idle, requestedAt: -Infinity }, jumped: false };
  const canJump = grounded || now - idle.lastGroundedAt <= COYOTE_MS;
  if (!canJump) return { jump, input: idle, jumped: false };
  const next = tryJump(jump);
  if (next === jump) return { jump, input: { ...idle, requestedAt: -Infinity }, jumped: false };
  return { jump: next, input: { ...idle, requestedAt: -Infinity }, jumped: true };
}
