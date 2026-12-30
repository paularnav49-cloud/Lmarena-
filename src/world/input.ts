// Batch 12 · Section 5: joystick, multi-touch routing and keyboard fallback.
// Pure helpers so the control layer can be unit tested without a DOM; controls.ts performs the binding.

export type PointerRole = 'joystick' | 'camera' | 'ignore';

export interface PointerSample { id: number; x: number; y: number; role: PointerRole; startX: number; startY: number; }

export interface InputRouter {
  pointers: Map<number, PointerSample>;
  joystickPointer: number | null;
  cameraPointer: number | null;
  joystickOrigin: { x: number; y: number };
  joystickPosition: { x: number; y: number };
  moved: boolean;
  pinchDistance: number;
}

export const JOYSTICK_RADIUS = 62;
export const JOYSTICK_DEAD_ZONE = 0.14;
export const TAP_SLOP = 10;

export function createInputRouter(): InputRouter {
  return {
    pointers: new Map(),
    joystickPointer: null,
    cameraPointer: null,
    joystickOrigin: { x: 0, y: 0 },
    joystickPosition: { x: 0, y: 0 },
    moved: false,
    pinchDistance: 0
  };
}

export interface BeginPointerOptions { joystickZone?: boolean; cameraZone?: boolean; }

// Exclusive assignment: the first finger that lands in the joystick zone owns movement, another finger
// on the scene owns the camera, and any extra finger is ignored instead of fighting for control.
export function beginPointer(router: InputRouter, id: number, x: number, y: number, options: BeginPointerOptions = {}): InputRouter {
  const role: PointerRole = options.joystickZone && router.joystickPointer === null
    ? 'joystick'
    : options.cameraZone && router.cameraPointer === null
      ? 'camera'
      : 'ignore';
  router.pointers.set(id, { id, x, y, startX: x, startY: y, role });
  if (role === 'joystick') {
    router.joystickPointer = id;
    router.joystickOrigin = { x, y };
    router.joystickPosition = { x, y };
  }
  if (role === 'camera') router.cameraPointer = id;
  router.pinchDistance = measurePinch(router);
  router.moved = false;
  return router;
}

function cameraPointers(router: InputRouter): PointerSample[] {
  return [...router.pointers.values()].filter(pointer => pointer.role === 'camera');
}

function measurePinch(router: InputRouter): number {
  const points = cameraPointers(router);
  return points.length >= 2 ? Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y) : 0;
}

export function movePointer(router: InputRouter, id: number, x: number, y: number): { dx: number; dy: number; pinchDelta: number } {
  const pointer = router.pointers.get(id);
  if (!pointer) return { dx: 0, dy: 0, pinchDelta: 0 };
  const dx = x - pointer.x;
  const dy = y - pointer.y;
  pointer.x = x;
  pointer.y = y;
  if (Math.hypot(x - pointer.startX, y - pointer.startY) > TAP_SLOP) router.moved = true;
  if (pointer.role === 'joystick') router.joystickPosition = { x, y };
  const previousPinch = router.pinchDistance;
  router.pinchDistance = measurePinch(router);
  return {
    dx: pointer.role === 'camera' ? dx : 0,
    dy: pointer.role === 'camera' ? dy : 0,
    pinchDelta: previousPinch > 0 && router.pinchDistance > 0 ? router.pinchDistance - previousPinch : 0
  };
}

export function endPointer(router: InputRouter, id: number): { wasTap: boolean; role: PointerRole } {
  const pointer = router.pointers.get(id);
  if (!pointer) return { wasTap: false, role: 'ignore' };
  router.pointers.delete(id);
  if (router.joystickPointer === id) {
    router.joystickPointer = null;
    router.joystickOrigin = { x: 0, y: 0 };
    router.joystickPosition = { x: 0, y: 0 };
  }
  if (router.cameraPointer === id) router.cameraPointer = null;
  router.pinchDistance = measurePinch(router);
  const wasTap = !router.moved && Math.hypot(pointer.x - pointer.startX, pointer.y - pointer.startY) <= TAP_SLOP;
  return { wasTap, role: pointer.role };
}

export interface JoystickVector { x: number; y: number; magnitude: number; }

// Normalised joystick vector with a dead zone and a hard unit clamp: diagonal movement is never faster
// than straight movement and tiny thumb jitter never leaks into the player controller.
export function joystickVector(router: InputRouter, radius = JOYSTICK_RADIUS, deadZone = JOYSTICK_DEAD_ZONE): JoystickVector {
  if (router.joystickPointer === null) return { x: 0, y: 0, magnitude: 0 };
  const dx = router.joystickPosition.x - router.joystickOrigin.x;
  const dy = router.joystickPosition.y - router.joystickOrigin.y;
  const distance = Math.hypot(dx, dy);
  if (!Number.isFinite(distance) || distance === 0) return { x: 0, y: 0, magnitude: 0 };
  const magnitude = Math.min(1, distance / radius);
  if (magnitude <= deadZone) return { x: 0, y: 0, magnitude: 0 };
  const scaled = (magnitude - deadZone) / (1 - deadZone);
  return { x: dx / distance, y: dy / distance, magnitude: Math.min(1, Math.max(0, scaled)) };
}

export interface KeyboardInput { forward: boolean; back: boolean; left: boolean; right: boolean; }

export const emptyKeyboard = (): KeyboardInput => ({ forward: false, back: false, left: false, right: false });

export function keyboardVector(keys: KeyboardInput): JoystickVector {
  const x = Number(keys.right) - Number(keys.left);
  const y = Number(keys.back) - Number(keys.forward);
  const magnitude = Math.hypot(x, y);
  if (!magnitude) return { x: 0, y: 0, magnitude: 0 };
  return { x: x / magnitude, y: y / magnitude, magnitude: 1 };
}

export function keysFor(code: string, pressed: boolean, keys: KeyboardInput = emptyKeyboard()): KeyboardInput {
  switch (code) {
    case 'KeyW': case 'ArrowUp': return { ...keys, forward: pressed };
    case 'KeyS': case 'ArrowDown': return { ...keys, back: pressed };
    case 'KeyA': case 'ArrowLeft': return { ...keys, left: pressed };
    case 'KeyD': case 'ArrowRight': return { ...keys, right: pressed };
    default: return keys;
  }
}

// Merge sources: joystick wins while active, keyboard is the fallback (desktop / accessibility).
export function movementIntent(joystick: JoystickVector, keys: JoystickVector): JoystickVector {
  return joystick.magnitude > 0 ? joystick : keys;
}
