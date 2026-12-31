// Batch 13 section 5: camera-relative movement.
//
// The joystick reports screen space: x grows to the right, y grows downwards. The camera looks at the
// player from behind, so its horizontal forward vector is F = (sin yaw, cos yaw) and its horizontal
// right vector is R = (-cos yaw, sin yaw) for the position camera = player - F * distance.
//
// Everything below is pure maths so the eight directions can be tested at any camera angle.

export interface Stick { x: number; y: number }
export interface Basis { forward: Stick; right: Stick }
export interface Movement {
  /** World velocity direction, unit length when moving. */
  x: number;
  z: number;
  /** Metres per second, already scaled by stick deflection. */
  speed: number;
  /** 0..1 stick deflection. */
  magnitude: number;
  moving: boolean;
  running: boolean;
  /** Facing angle for the character, matching Math.atan2(dx, dz). */
  facing: number;
}

export const STICK_DEAD_ZONE = 0.12;
export const WALK_SPEED = 1.9;
export const RUN_SPEED = 4.1;
export const RUN_THRESHOLD = 0.78;
/** Player collision radius derived from the 0.55 m shoulder width. */
export const PLAYER_RADIUS = 0.3;
/** Centre of the character used for placement previews and interaction reach. */
export const PLAYER_PLACEMENT_REACH = 1.4;

export function clampStick(x: number, y: number): Stick {
  const sx = Number.isFinite(x) ? Math.max(-1, Math.min(1, x)) : 0;
  const sy = Number.isFinite(y) ? Math.max(-1, Math.min(1, y)) : 0;
  return { x: sx, y: sy };
}

export function cameraBasis(yaw: number): Basis {
  const angle = Number.isFinite(yaw) ? yaw : 0;
  const sin = Math.sin(angle);
  const cos = Math.cos(angle);
  return { forward: { x: sin, y: cos }, right: { x: -cos, y: sin } };
}

/** Stick deflection to ground speed. Diagonal deflection is normalised, so all eight directions match. */
export function speedFor(magnitude: number): number {
  const m = Math.max(0, Math.min(1, magnitude));
  if (m <= 0) return 0;
  return m * (WALK_SPEED + (RUN_SPEED - WALK_SPEED) * smoothstep(0.55, 0.98, m));
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = Math.max(0, Math.min(1, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Joystick → world direction.
 * Right on the stick moves the character to the camera's right, up moves it away from the camera.
 */
export function movementVector(stickX: number, stickY: number, camYaw: number): Movement {
  const stick = clampStick(stickX, stickY);
  const raw = Math.hypot(stick.x, stick.y);
  if (raw <= STICK_DEAD_ZONE) {
    return { x: 0, z: 0, speed: 0, magnitude: 0, moving: false, running: false, facing: 0 };
  }
  const magnitude = Math.min(1, raw);
  const nx = stick.x / raw;
  const ny = stick.y / raw;
  const basis = cameraBasis(camYaw);
  // Screen right is +x; screen up is -y and means "away from the camera".
  const forwardAmount = -ny;
  const rightAmount = nx;
  const dx = basis.right.x * rightAmount + basis.forward.x * forwardAmount;
  const dz = basis.right.y * rightAmount + basis.forward.y * forwardAmount;
  const length = Math.hypot(dx, dz) || 1;
  const speed = speedFor(magnitude);
  return {
    x: dx / length,
    z: dz / length,
    speed,
    magnitude,
    moving: speed > 0.01,
    running: speed > (WALK_SPEED + RUN_SPEED) / 2,
    facing: Math.atan2(dx / length, dz / length)
  };
}

/** Shortest-arc turning with frame independent easing. */
export function turnToward(current: number, target: number, dt: number, rate = 12): number {
  const delta = wrapAngle(target - current);
  if (!Number.isFinite(delta)) return current;
  const blend = 1 - Math.exp(-rate * Math.max(0, Math.min(dt, 0.1)));
  return wrapAngle(current + delta * blend);
}

export function wrapAngle(angle: number): number {
  if (!Number.isFinite(angle)) return 0;
  const twoPi = Math.PI * 2;
  let value = angle % twoPi;
  if (value <= -Math.PI) value += twoPi;
  if (value > Math.PI) value -= twoPi;
  return value;
}

/** Screen height occupied by a 1.8 m character at a given camera distance and vertical field of view. */
export function playerScreenFraction(distance: number, fovDeg: number, height = 1.8): number {
  const fov = (fovDeg * Math.PI) / 180;
  const visible = 2 * Math.max(0.001, distance) * Math.tan(fov / 2);
  return height / visible;
}
