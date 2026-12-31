import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PITCH, DISTANCE_DEFAULT, DISTANCE_MAX, DISTANCE_MIN, OCCLUSION_MIN_DISTANCE, PITCH_MAX, PITCH_MIN,
  PITCH_PER_PIXEL, PIVOT_HEIGHT, YAW_PER_PIXEL, applyLook, cameraOffset, clampDistance, clampOccluded, clampPitch,
  easeToward, smoothingFor, wrapYaw, yawDelta
} from '../src/features/camera';

/* --------------------------------------------------- section 4: camera and pointer root cause */

test('vertical drag is never discarded: swipes change pitch and horizontal swipes change yaw', () => {
  const still = { yaw: 0, pitch: 0 };

  const up = applyLook(still, 0, -80);
  assert.ok(up.pitch < 0, 'swipe up lowers the camera so the view points at the sky');
  assert.ok(Math.abs(up.pitch + 80 * PITCH_PER_PIXEL) < 1e-9, 'the full vertical delta is applied');
  assert.equal(up.yaw, 0, 'a vertical swipe must not turn the camera');

  const down = applyLook(still, 0, 80);
  assert.ok(down.pitch > 0, 'swipe down raises the camera and looks at the ground');
  assert.equal(down.yaw, 0);

  const right = applyLook(still, 80, 0);
  assert.ok(right.yaw < 0, 'swipe right turns the view right');
  assert.equal(right.pitch, 0, 'a horizontal swipe must not tilt the camera');

  const left = applyLook(still, -80, 0);
  assert.ok(left.yaw > 0);
  assert.equal(left.pitch, 0);
});

test('the eight-swipe sign table is consistent in both directions', () => {
  const start = { yaw: 0.4, pitch: 0.1 };
  const cases: { dx: number; dy: number; yawSign: number; pitchSign: number }[] = [
    { dx: 0, dy: -1, yawSign: 0, pitchSign: -1 },
    { dx: 0, dy: 1, yawSign: 0, pitchSign: 1 },
    { dx: 1, dy: 0, yawSign: -1, pitchSign: 0 },
    { dx: -1, dy: 0, yawSign: 1, pitchSign: 0 },
    { dx: 1, dy: -1, yawSign: -1, pitchSign: -1 },
    { dx: 1, dy: 1, yawSign: -1, pitchSign: 1 },
    { dx: -1, dy: -1, yawSign: 1, pitchSign: -1 },
    { dx: -1, dy: 1, yawSign: 1, pitchSign: 1 }
  ];
  for (const swipe of cases) {
    const next = applyLook(start, swipe.dx * 60, swipe.dy * 60);
    const yawMove = yawDelta(start.yaw, next.yaw);
    const pitchMove = next.pitch - start.pitch;
    if (swipe.yawSign === 0) assert.equal(Math.abs(yawMove) < 1e-9, true, `yaw untouched for ${JSON.stringify(swipe)}`);
    else assert.equal(Math.sign(yawMove), swipe.yawSign, `yaw sign for ${JSON.stringify(swipe)}`);
    if (swipe.pitchSign === 0) assert.equal(Math.abs(pitchMove) < 1e-9, true, `pitch untouched for ${JSON.stringify(swipe)}`);
    else assert.equal(Math.sign(pitchMove), swipe.pitchSign, `pitch sign for ${JSON.stringify(swipe)}`);
  }
});

test('a diagonal drag applies each axis exactly once', () => {
  const start = { yaw: 0.2, pitch: -0.1 };
  const together = applyLook(start, 40, -30);
  const sequential = applyLook(applyLook(start, 40, 0), 0, -30);
  assert.ok(Math.abs(together.yaw - sequential.yaw) < 1e-12);
  assert.ok(Math.abs(together.pitch - sequential.pitch) < 1e-12);
  assert.ok(Math.abs(together.pitch - (-0.1 - 30 * PITCH_PER_PIXEL)) < 1e-12);
  assert.ok(Math.abs(yawDelta(start.yaw, together.yaw) + 40 * YAW_PER_PIXEL) < 1e-12);
});

test('pitch clamps at about 65 degrees and can never be dragged past it', () => {
  assert.ok(PITCH_MIN < 0 && PITCH_MAX > 0);
  assert.ok(Math.abs(PITCH_MIN * 180 / Math.PI + 64.7) < 0.5, 'roughly -65 degrees');
  assert.ok(Math.abs(PITCH_MAX * 180 / Math.PI - 64.7) < 0.5, 'roughly +65 degrees');

  let up = { yaw: 0, pitch: 0 };
  for (let i = 0; i < 100; i += 1) up = applyLook(up, 0, -60);
  assert.equal(up.pitch, PITCH_MIN);

  let down = { yaw: 0, pitch: 0 };
  for (let i = 0; i < 100; i += 1) down = applyLook(down, 0, 60);
  assert.equal(down.pitch, PITCH_MAX);

  assert.equal(clampPitch(4), PITCH_MAX);
  assert.equal(clampPitch(-4), PITCH_MIN);
  assert.equal(clampPitch(Number.NaN), 0);
});

test('yaw is unlimited but always wrapped by the shortest arc', () => {
  let look = { yaw: 0, pitch: 0 };
  for (let i = 0; i < 200; i += 1) look = applyLook(look, 120, 0);
  assert.ok(look.yaw >= -Math.PI && look.yaw <= Math.PI, 'yaw stays inside one turn');

  assert.ok(Math.abs(wrapYaw(Math.PI * 2 + 0.25) - 0.25) < 1e-12);
  assert.ok(Math.abs(wrapYaw(-Math.PI * 2 - 0.25) + 0.25) < 1e-12);

  const across = yawDelta(3.0, -3.0);
  assert.ok(Math.abs(across) < 2 * Math.PI, 'the shortest arc is used');
  assert.ok(across > 0, 'wrapping the short way round the seam');
  assert.ok(Math.abs(yawDelta(-3.0, 3.0) + across) < 1e-12);

  assert.equal(wrapYaw(Number.NaN), 0, 'a bad value cannot poison the rig');
});

test('smoothing is frame independent', () => {
  const target = 1;
  let at30 = 0;
  for (let i = 0; i < 30; i += 1) at30 = easeToward(at30, target, 1 / 30);
  let at60 = 0;
  for (let i = 0; i < 60; i += 1) at60 = easeToward(at60, target, 1 / 60);
  let at120 = 0;
  for (let i = 0; i < 120; i += 1) at120 = easeToward(at120, target, 1 / 120);

  assert.ok(Math.abs(at30 - at60) < 0.01, `30fps ${at30} matches 60fps ${at60}`);
  assert.ok(Math.abs(at60 - at120) < 0.01, `60fps ${at60} matches 120fps ${at120}`);
  assert.ok(at60 > 0 && at60 < 1, 'it eases instead of snapping');

  assert.equal(smoothingFor(0), 0);
  assert.equal(smoothingFor(-0.016), 0);
  assert.equal(smoothingFor(Number.NaN), 0);
  assert.ok(smoothingFor(1 / 60) > 0 && smoothingFor(1 / 60) < 1);
  assert.ok(smoothingFor(1 / 30) > smoothingFor(1 / 60), 'a longer frame moves further');
});

test('look input never moves the player: camera and movement are separate', () => {
  const look = applyLook({ yaw: 1, pitch: 0.3 }, 25, -35);
  assert.notEqual(look.yaw, 1);
  assert.notEqual(look.pitch, 0.3);
  // The movement vector is produced elsewhere from the stick; a look delta has no position field at all.
  assert.deepEqual(Object.keys(look).sort(), ['pitch', 'yaw']);
});

test('distance limits protect the near plane and the world edge', () => {
  assert.ok(DISTANCE_MIN > OCCLUSION_MIN_DISTANCE * 0.5);
  assert.equal(clampDistance(0), DISTANCE_MIN);
  assert.equal(clampDistance(999), DISTANCE_MAX);
  assert.equal(clampDistance(DISTANCE_DEFAULT), DISTANCE_DEFAULT);
  assert.equal(clampOccluded(0), OCCLUSION_MIN_DISTANCE, 'occlusion pulls in, but not into the player');
  assert.equal(clampDistance(Number.NaN), DISTANCE_DEFAULT);
});

test('the rig puts the camera behind and above the pivot', () => {
  const offset = cameraOffset(0, 0, DISTANCE_DEFAULT);
  assert.ok(offset.z < 0, 'camera sits behind a player facing +z');
  assert.ok(Math.abs(offset.y - PIVOT_HEIGHT) < 1e-9);
  assert.ok(Math.abs(Math.hypot(offset.x, offset.z) - DISTANCE_DEFAULT) < 1e-9);

  const turned = cameraOffset(Math.PI / 2, 0, DISTANCE_DEFAULT);
  assert.ok(turned.x < 0 && Math.abs(turned.z) < 1e-9, 'yaw turns the rig around the player');

  const high = cameraOffset(0, PITCH_MAX, DISTANCE_DEFAULT);
  assert.ok(high.y > PIVOT_HEIGHT, 'positive pitch raises the camera');
  const low = cameraOffset(0, PITCH_MIN, DISTANCE_DEFAULT);
  assert.ok(low.y < PIVOT_HEIGHT, 'negative pitch lowers it so the sky is visible');
  assert.ok(DEFAULT_PITCH < 0 && DEFAULT_PITCH > -0.5, 'the default framing is a shallow downward look along the rig');
});
