// Batch 12 · Section 4: camera root-cause fix.
// The camera is data, never a source of truth for the player transform. Yaw is unlimited but always
// applied wrapped, pitch is clamped so the ground never flips, and distance is clamped to a safe orbit.
import type { CameraState } from './types';

export const CAMERA_LIMITS = {
  minPitch: -65,
  maxPitch: 65,
  minDistance: 2.5,
  maxDistance: 14,
  minYawRate: 0.18,
  maxYawRate: 320
} as const;

export const DEFAULT_CAMERA: CameraState = { yaw: 180, pitch: -15, distance: 6 };

export function wrapYaw(degrees: number): number {
  if (!Number.isFinite(degrees)) return DEFAULT_CAMERA.yaw;
  const wrapped = ((degrees + 180) % 360 + 360) % 360 - 180;
  return wrapped === -180 ? 180 : wrapped;
}

export function clampPitch(degrees: number): number {
  if (!Number.isFinite(degrees)) return DEFAULT_CAMERA.pitch;
  return Math.max(CAMERA_LIMITS.minPitch, Math.min(CAMERA_LIMITS.maxPitch, degrees));
}

export function clampDistance(distance: number): number {
  if (!Number.isFinite(distance)) return DEFAULT_CAMERA.distance;
  return Math.max(CAMERA_LIMITS.minDistance, Math.min(CAMERA_LIMITS.maxDistance, distance));
}

export function sanitizeCamera(value: unknown): CameraState {
  const raw = (value ?? {}) as Partial<CameraState>;
  return {
    yaw: wrapYaw(typeof raw.yaw === 'number' ? raw.yaw : DEFAULT_CAMERA.yaw),
    pitch: clampPitch(typeof raw.pitch === 'number' ? raw.pitch : DEFAULT_CAMERA.pitch),
    distance: clampDistance(typeof raw.distance === 'number' ? raw.distance : DEFAULT_CAMERA.distance)
  };
}

// Orbit deltas arrive from a drag or a pinch and are clamped per frame so a single huge pointer jump
// (pen, multi-touch, browser gesture) can never spin the camera or flip the horizon.
export function orbit(camera: CameraState, deltaYaw: number, deltaPitch: number): CameraState {
  const yawStep = Math.max(-CAMERA_LIMITS.maxYawRate, Math.min(CAMERA_LIMITS.maxYawRate, Number.isFinite(deltaYaw) ? deltaYaw : 0));
  const pitchStep = Math.max(-CAMERA_LIMITS.maxYawRate, Math.min(CAMERA_LIMITS.maxYawRate, Number.isFinite(deltaPitch) ? deltaPitch : 0));
  return {
    yaw: wrapYaw(camera.yaw + yawStep),
    pitch: clampPitch(camera.pitch + pitchStep),
    distance: camera.distance
  };
}

export function zoom(camera: CameraState, factor: number): CameraState {
  const safe = Number.isFinite(factor) && factor > 0 ? factor : 1;
  return { ...camera, distance: clampDistance(camera.distance * safe) };
}

export function resetCamera(camera: CameraState): CameraState {
  return { ...DEFAULT_CAMERA, distance: camera.distance };
}

// Direction the camera looks at, and the matching right-hand strafe axis. Joystick input is expressed
// in this basis so "up" always means "away from the camera" no matter how far yaw has been rotated.
export function cameraBasis(camera: CameraState): { forward: { x: number; z: number }; right: { x: number; z: number } } {
  const rad = (wrapYaw(camera.yaw) * Math.PI) / 180;
  return {
    forward: { x: -Math.sin(rad), z: -Math.cos(rad) },
    right: { x: Math.cos(rad), z: -Math.sin(rad) }
  };
}

// Screen-space orbit projection used by the adapted isometric renderer.
export function projectToScreen(x: number, z: number, camera: CameraState, scale = 1): { x: number; y: number; depth: number } {
  const rad = (wrapYaw(camera.yaw) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const rx = x * cos - z * sin;
  const rz = x * sin + z * cos;
  const tilt = Math.max(0.25, Math.cos((clampPitch(camera.pitch) * Math.PI) / 180));
  return { x: rx * scale, y: rz * scale * tilt, depth: rz };
}
