import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  PLAYER_RADIUS, RUN_SPEED, STICK_DEAD_ZONE, WALK_SPEED, cameraBasis, clampStick, movementVector,
  playerScreenFraction, speedFor, turnToward, wrapAngle
} from '../src/features/controls';

/* ------------------------------------------------- section 5: joystick direction, eight directions */

const dot = (ax: number, az: number, bx: number, bz: number): number => ax * bx + az * bz;
const CAMERA_ANGLES = [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2, Math.PI / 3, -2.2];

/** Screen-space intent: right is +x, forward is "up" (-y) on the stick. */
const SWIPES: { name: string; x: number; y: number; right: number; forward: number }[] = [
  { name: 'right', x: 1, y: 0, right: 1, forward: 0 },
  { name: 'left', x: -1, y: 0, right: -1, forward: 0 },
  { name: 'up', x: 0, y: -1, right: 0, forward: 1 },
  { name: 'down', x: 0, y: 1, right: 0, forward: -1 },
  { name: 'up-right', x: 1, y: -1, right: 1, forward: 1 },
  { name: 'up-left', x: -1, y: -1, right: -1, forward: 1 },
  { name: 'down-right', x: 1, y: 1, right: 1, forward: -1 },
  { name: 'down-left', x: -1, y: 1, right: -1, forward: -1 }
];

test('joystick right moves right, left moves left, up moves forward, down moves backward', () => {
  for (const swipe of SWIPES) {
    const move = movementVector(swipe.x, swipe.y, 0);
    const basis = cameraBasis(0);
    const toRight = dot(move.x, move.z, basis.right.x, basis.right.y);
    const toForward = dot(move.x, move.z, basis.forward.x, basis.forward.y);
    assert.equal(Math.abs(move.x) + Math.abs(move.z) > 0, true);
    assert.ok(Math.abs(Math.hypot(move.x, move.z) - 1) < 1e-9, `${swipe.name} is a unit vector`);
    if (swipe.right !== 0) assert.equal(Math.sign(toRight), swipe.right, `${swipe.name} lateral axis must not be reversed`);
    else assert.ok(Math.abs(toRight) < 1e-9, `${swipe.name} has no lateral component`);
    if (swipe.forward !== 0) assert.equal(Math.sign(toForward), swipe.forward, `${swipe.name} forward axis`);
    else assert.ok(Math.abs(toForward) < 1e-9, `${swipe.name} has no forward component`);
  }
});

test('the lateral axis stays correct at 0, 90, 180 and 270 degrees of camera rotation', () => {
  for (const yaw of CAMERA_ANGLES) {
    const basis = cameraBasis(yaw);
    for (const swipe of SWIPES) {
      const move = movementVector(swipe.x, swipe.y, yaw);
      const toRight = dot(move.x, move.z, basis.right.x, basis.right.y);
      const toForward = dot(move.x, move.z, basis.forward.x, basis.forward.y);
      if (swipe.right !== 0) assert.equal(Math.sign(toRight), swipe.right, `yaw ${yaw.toFixed(2)} ${swipe.name} lateral`);
      if (swipe.forward !== 0) assert.equal(Math.sign(toForward), swipe.forward, `yaw ${yaw.toFixed(2)} ${swipe.name} forward`);
    }
  }
});

test('the movement basis matches the real three.js camera matrix', () => {
  for (const yaw of CAMERA_ANGLES) {
    const camera = new THREE.PerspectiveCamera(58, 1, 0.1, 200);
    const distance = 6.6;
    camera.position.set(-Math.sin(yaw) * distance, 2.2, -Math.cos(yaw) * distance);
    camera.lookAt(0, 1.5, 0);
    camera.updateMatrixWorld(true);
    const threeRight = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0).setY(0).normalize();
    const threeForward = new THREE.Vector3(0, 1.5, 0).sub(camera.position).setY(0).normalize();
    const basis = cameraBasis(yaw);
    assert.ok(Math.abs(threeRight.x - basis.right.x) < 1e-6 && Math.abs(threeRight.z - basis.right.y) < 1e-6, `right vector at yaw ${yaw}`);
    assert.ok(Math.abs(threeForward.x - basis.forward.x) < 1e-6 && Math.abs(threeForward.z - basis.forward.y) < 1e-6, `forward vector at yaw ${yaw}`);
    // Pushing the stick right must land on the same side of the screen the engine calls right.
    const move = movementVector(1, 0, yaw);
    assert.ok(move.x * threeRight.x + move.z * threeRight.z > 0.999, 'joystick right is screen right');
  }
});

test('rotating the camera rotates the movement but never inverts it', () => {
  for (const yaw of CAMERA_ANGLES) {
    // The same world direction is reached by turning the stick with the camera.
    const before = movementVector(1, 0, 0);
    const after = movementVector(1, 0, yaw);
    const angleBefore = Math.atan2(before.x, before.z);
    const angleAfter = Math.atan2(after.x, after.z);
    assert.ok(Math.abs(wrapAngle(angleAfter - (angleBefore + yaw))) < 1e-9, 'right stays right relative to the view');
    assert.ok(Math.abs(before.speed - after.speed) < 1e-9, 'camera angle never changes speed');
  }
});

test('all eight directions travel at the same speed for the same deflection', () => {
  for (const yaw of CAMERA_ANGLES) {
    for (const deflection of [0.35, 0.6, 0.85, 1]) {
      // A stick pushed equally far in different directions has the same vector length.
      const speeds = Array.from({ length: 16 }, (_, i) => {
        const angle = (i / 16) * Math.PI * 2;
        return movementVector(Math.cos(angle) * deflection, Math.sin(angle) * deflection, yaw).speed;
      });
      const first = speeds[0];
      for (const speed of speeds) assert.ok(Math.abs(speed - first) < 1e-9, `yaw ${yaw} deflection ${deflection}: no direction is faster`);
      assert.ok(first > 0);
    }
  }
  // A diagonal corner push is longer than an axis push, which is the analog behaviour we want.
  assert.ok(movementVector(1, -1, 0).speed >= movementVector(1, 0, 0).speed);
});

test('deflection scales speed from a stop to a run without a stall', () => {
  assert.equal(speedFor(0), 0);
  assert.ok(speedFor(0.2) < WALK_SPEED);
  assert.ok(Math.abs(speedFor(1) - RUN_SPEED) < 1e-9);
  let previous = 0;
  for (let m = 0.05; m <= 1.0001; m += 0.05) {
    const speed = speedFor(m);
    assert.ok(speed >= previous - 1e-9, 'speed is monotonic in deflection');
    previous = speed;
  }
});

test('releasing the stick stops the player exactly', () => {
  for (const yaw of CAMERA_ANGLES) {
    const idle = movementVector(0, 0, yaw);
    assert.equal(idle.moving, false);
    assert.equal(idle.speed, 0);
    assert.equal(idle.x, 0);
    assert.equal(idle.z, 0);
    const insideDeadZone = movementVector(STICK_DEAD_ZONE * 0.8, STICK_DEAD_ZONE * 0.5, yaw);
    assert.equal(insideDeadZone.moving, false, 'a resting thumb never drifts');
  }
});

test('diagonal deflection is normalised and keeps equal magnitude', () => {
  const straight = movementVector(1, 0, 0);
  const diagonal = movementVector(1, -1, 0);
  assert.ok(Math.abs(Math.hypot(diagonal.x, diagonal.z) - 1) < 1e-9);
  assert.equal(diagonal.moving, true);
  assert.equal(diagonal.running, straight.running === true ? true : diagonal.running);
  assert.ok(diagonal.speed >= straight.speed * 0.99);
});

test('stick input is clamped and non-finite values cannot poison the controller', () => {
  assert.deepEqual(clampStick(4, -9), { x: 1, y: -1 });
  assert.deepEqual(clampStick(Number.NaN, Number.POSITIVE_INFINITY), { x: 0, y: 0 });
  const move = movementVector(Number.NaN, 2, Number.NaN);
  assert.equal(Number.isFinite(move.x) && Number.isFinite(move.z), true);
});

test('turning takes the shortest arc and settles', () => {
  assert.ok(Math.abs(wrapAngle(Math.PI * 3) - Math.PI) < 1e-9 || Math.abs(wrapAngle(Math.PI * 3) + Math.PI) < 1e-9);
  let yaw = 3.0;
  let previousDistance = Math.abs(wrapAngle(-3.0 - yaw));
  for (let i = 0; i < 40; i += 1) {
    yaw = turnToward(yaw, -3.0, 1 / 60, 12);
    const distance = Math.abs(wrapAngle(-3.0 - yaw));
    assert.ok(distance <= previousDistance + 1e-9, 'turning is monotonic toward the target');
    previousDistance = distance;
  }
  assert.ok(previousDistance < 0.01, 'the character settles on the movement direction');
  assert.equal(turnToward(0.5, 0.5, 1 / 60), 0.5);
});

test('the default camera frames the character at 18-25% of the screen height', () => {
  for (const distance of [6.6, 6.9, 7.2]) {
    for (const fov of [58, 60]) {
      const fraction = playerScreenFraction(distance, fov);
      assert.ok(fraction >= 0.18 && fraction <= 0.25, `distance ${distance} fov ${fov} gives ${(fraction * 100).toFixed(1)}%`);
    }
  }
  assert.equal(PLAYER_RADIUS, 0.3);
  assert.ok(playerScreenFraction(6.6, 58) > playerScreenFraction(8, 58), 'walking the camera back shows more world');
});
