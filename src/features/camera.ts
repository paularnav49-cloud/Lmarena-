// Batch 12 section 4: camera maths, kept pure so the sign conventions and clamps can be tested
// without a renderer. Angles are radians; screen deltas are CSS pixels (one finger delta per event).

/** Vertical limits: about -65 deg (camera low, looking up at the sky) to +65 deg (camera high, looking down). */
export const PITCH_MIN = -1.13;
export const PITCH_MAX = 1.13;

/** 0.25 deg of yaw and 0.20 deg of pitch per CSS pixel, as specified. */
export const YAW_PER_PIXEL = (0.25 * Math.PI) / 180;
export const PITCH_PER_PIXEL = (0.2 * Math.PI) / 180;

export const DISTANCE_DEFAULT = 6;
export const DISTANCE_MIN = 1.6;
export const DISTANCE_MAX = 8;
/** Spec minimum clearance for the occlusion probe. */
export const OCCLUSION_MIN_DISTANCE = 1.2;
export const PIVOT_HEIGHT = 1.5;
export const SMOOTHING_RATE = 18;

export interface Look { yaw: number; pitch: number }

/** Wrap any yaw into (-pi, pi] so a full turn cannot accumulate unbounded. */
export function wrapYaw(yaw: number): number {
  if (!Number.isFinite(yaw)) return 0;
  const twoPi = Math.PI * 2;
  let value = yaw % twoPi;
  if (value <= -Math.PI) value += twoPi;
  if (value > Math.PI) value -= twoPi;
  return value;
}

export function clampPitch(pitch: number): number {
  if (!Number.isFinite(pitch)) return 0;
  return Math.min(PITCH_MAX, Math.max(PITCH_MIN, pitch));
}

export function clampDistance(distance: number): number {
  if (!Number.isFinite(distance)) return DISTANCE_DEFAULT;
  return Math.min(DISTANCE_MAX, Math.max(DISTANCE_MIN, distance));
}

/** Occlusion may pull the camera closer than the player's zoom floor, but never inside the player. */
export function clampOccluded(distance: number): number {
  if (!Number.isFinite(distance)) return OCCLUSION_MIN_DISTANCE;
  return Math.min(DISTANCE_MAX, Math.max(OCCLUSION_MIN_DISTANCE, distance));
}

/**
 * One drag delta moves the camera. Both axes come from the same delta, so a diagonal drag turns and
 * tilts at once without applying either twice.
 *
 * Screen y grows downwards. A swipe up (dy < 0) lowers the camera behind the player, which points the
 * view at the sky; a swipe down raises it and looks at the ground. A swipe right turns the view right.
 */
export function applyLook(look: Look, dx: number, dy: number): Look {
  const safeX = Number.isFinite(dx) ? dx : 0;
  const safeY = Number.isFinite(dy) ? dy : 0;
  return {
    yaw: wrapYaw(look.yaw - safeX * YAW_PER_PIXEL),
    pitch: clampPitch(look.pitch + safeY * PITCH_PER_PIXEL)
  };
}

/** Frame independent smoothing factor: the same drag feels identical at 30, 60 or 120 fps. */
export function smoothingFor(dt: number, rate = SMOOTHING_RATE): number {
  if (!Number.isFinite(dt) || dt <= 0) return 0;
  return 1 - Math.exp(-rate * Math.min(dt, 0.1));
}

/** Ease the current value toward its target without overshoot. */
export function easeToward(current: number, target: number, dt: number, rate = SMOOTHING_RATE): number {
  return current + (target - current) * smoothingFor(dt, rate);
}

/** Shortest arc between two yaws, in (-pi, pi]. */
export function yawDelta(from: number, to: number): number {
  return wrapYaw(to - from);
}

/** Camera position behind the player for a yaw/pitch/distance rig. */
export function cameraOffset(yaw: number, pitch: number, distance: number): { x: number; y: number; z: number } {
  const distanceNow = Math.min(DISTANCE_MAX, Math.max(OCCLUSION_MIN_DISTANCE, distance));
  return {
    x: -Math.sin(yaw) * Math.cos(pitch) * distanceNow,
    y: Math.sin(pitch) * distanceNow + PIVOT_HEIGHT,
    z: -Math.cos(yaw) * Math.cos(pitch) * distanceNow
  };
}

/** Default rig: 15 degrees below the horizon so the player sees the island, not the ocean. */
export const DEFAULT_PITCH = (-15 * Math.PI) / 180;
