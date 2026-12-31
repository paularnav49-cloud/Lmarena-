import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  PLAYER_SPEC, alignToGround, buildPlayer, createMotion, playerBounds, posePlayer, stepMotion
} from '../src/features/player';

const FRAME = 1 / 60;
const settle = (motion: ReturnType<typeof createMotion>, seconds: number): void => {
  for (let t = 0; t < seconds; t += FRAME) stepMotion(motion, FRAME, { moving: false, magnitude: 0, speed: 0 });
};

/* --------------------------------------- section 6: dimensions, colour, ground contact, material */

test('the character measures exactly 1.80 m tall with the specified proportions', () => {
  const rig = buildPlayer('medium');
  const bounds = playerBounds(rig);
  assert.ok(Math.abs(bounds.height - 1.8) < 0.01, `height ${bounds.height}`);
  assert.ok(Math.abs(bounds.width - 0.55) < 0.025, `shoulder width ${bounds.width}`);
  assert.ok(Math.abs(bounds.minY) < 0.01, `soles touch y=0 (min ${bounds.minY})`);
  assert.ok(Math.abs(bounds.maxY - 1.8) < 0.01, 'head top is the highest point');
  assert.ok(Math.abs(bounds.depth - PLAYER_SPEC.bodyDepth) < 0.02, `body depth ${bounds.depth}`);

  // The skeleton is derived from the authored proportions, not eyeballed.
  const metrics = rig.character.metrics;
  assert.ok(Math.abs(metrics.hipHeight - PLAYER_SPEC.legLength) < 1e-9);
  assert.ok(Math.abs(metrics.thigh + metrics.shin + metrics.ankle - PLAYER_SPEC.legLength) < 1e-9, 'leg segments sum to the leg length');
  assert.ok(Math.abs(metrics.upperArm + metrics.lowerArm + metrics.hand - PLAYER_SPEC.armLength) < 1e-9, 'arm segments sum to the arm length');
  assert.ok(Math.abs(metrics.headCentre + metrics.headHeight / 2 - PLAYER_SPEC.height) < 0.01, 'the crown is the top of the body');
  assert.ok(Math.abs(PLAYER_SPEC.armLength - 0.7) < 1e-9);
  assert.ok(Math.abs(PLAYER_SPEC.legLength - PLAYER_SPEC.hipHeight) < 1e-9);
  assert.ok(Math.abs(PLAYER_SPEC.bodyDepth - 0.35) < 1e-9);
  rig.dispose();
});

test('the body carries the bright cyan-blue shirt in its vertex colours, not a flat sprite', () => {
  const rig = buildPlayer('high');
  // Batch 19 skins the body as one mesh, so the outfit lives in per-vertex colours and the material is
  // a white physical surface that multiplies them.
  assert.equal(rig.material.vertexColors, true, 'vertex colours drive the outfit');
  assert.equal(rig.material.color.getHexString(), 'ffffff', 'the material does not tint the palette');
  const colours = rig.character.mesh.geometry.getAttribute('color');
  assert.ok(colours, 'the merged body carries a colour attribute');
  const shirt = new THREE.Color(0x1e9bf5);
  let shirtVerts = 0;
  for (let i = 0; i < colours.count; i += 1) {
    if (Math.abs(colours.getX(i) - shirt.r) < 0.02 && Math.abs(colours.getY(i) - shirt.g) < 0.02 && Math.abs(colours.getZ(i) - shirt.b) < 0.02) shirtVerts += 1;
  }
  assert.ok(shirtVerts > 100, `the cyan-blue shirt is present on the body (${shirtVerts} vertices)`);
  // Batch 14/19 surface: satin, not gloss.
  assert.ok(rig.material.roughness >= 0.6 && rig.material.roughness <= 0.8, 'satin surface, reduced gloss');
  assert.equal(rig.material.metalness <= 0.1, true, 'dielectric, like the reference');
  let meshes = 0;
  rig.character.body.traverse(object => {
    if (object instanceof THREE.Mesh) {
      meshes += 1;
      assert.equal(object.castShadow, true, 'the body casts a shadow');
    }
  });
  assert.ok(meshes >= 1, 'a skinned humanoid exists');
  assert.equal(rig.character.mesh.isSkinnedMesh, true, 'the body is skinned, not a stack of primitives');
  rig.dispose();
});

test('quality tiers change detail but never the measurements', () => {
  const low = buildPlayer('low');
  const high = buildPlayer('high');
  const a = playerBounds(low);
  const b = playerBounds(high);
  assert.ok(Math.abs(a.height - b.height) < 0.01);
  assert.ok(Math.abs(a.width - b.width) < 0.01);
  const lowVerts = (low.character.mesh.geometry.getAttribute('position') as THREE.BufferAttribute).count;
  const highVerts = (high.character.mesh.geometry.getAttribute('position') as THREE.BufferAttribute).count;
  assert.ok(highVerts > lowVerts, 'high quality has denser geometry');
  low.dispose();
  high.dispose();
});

/* --------------------------------------------------- section 7: idle / walk / run / turn / stop */

test('idle keeps the character still and breathing, never marching in place', () => {
  const rig = buildPlayer('low');
  const motion = createMotion();
  assert.equal(motion.state, 'idle');
  for (let i = 0; i < 120; i += 1) {
    stepMotion(motion, FRAME, { moving: false, magnitude: 0, speed: 0 });
    posePlayer(rig, motion, FRAME);
  }
  assert.equal(motion.state, 'idle');
  assert.equal(motion.blend, 0);
  const bones = rig.character.bones;
  assert.ok(Math.abs(bones.thighL.rotation.x) < 0.05, 'legs rest');
  assert.ok(Math.abs(bones.thighR.rotation.x) < 0.05, 'legs rest');
  assert.ok(Math.abs(bones.upperArmL.rotation.x) < 0.12, 'arms only sway a little');
  rig.dispose();
});

test('walking swings limbs in opposition with bent knees and a forward lean', () => {
  const rig = buildPlayer('low');
  const motion = createMotion();
  for (let i = 0; i < 45; i += 1) {
    stepMotion(motion, FRAME, { moving: true, magnitude: 0.7, speed: 1.5 });
    posePlayer(rig, motion, FRAME);
  }
  assert.equal(motion.state === 'walking' || motion.state === 'starting', true);
  const bones = rig.character.bones;
  assert.ok(Math.abs(bones.thighL.rotation.x) > 0.05, 'legs swing while walking');
  assert.ok(Math.sign(bones.thighL.rotation.x) === -Math.sign(bones.thighR.rotation.x) || Math.abs(bones.thighL.rotation.x) < 1e-6, 'legs alternate');
  assert.ok(Math.abs(bones.upperArmL.rotation.x) > 0.02, 'arms swing');
  assert.ok(bones.shinL.rotation.x > 0 || bones.shinR.rotation.x > 0, 'knees bend');
  assert.ok(bones.spine2.rotation.x > 0.01, 'slight forward lean');
  rig.dispose();
});

test('running uses a faster stride and a stronger lean than walking', () => {
  const walk = createMotion();
  const run = createMotion();
  for (let i = 0; i < 40; i += 1) stepMotion(walk, FRAME, { moving: true, magnitude: 0.6, speed: 1.6 });
  for (let i = 0; i < 40; i += 1) stepMotion(run, FRAME, { moving: true, magnitude: 1, speed: 4.1 });
  assert.equal(run.state, 'running');
  assert.ok(run.phase > walk.phase, 'the running stride cycles faster');
  const rigA = buildPlayer('low');
  const rigB = buildPlayer('low');
  posePlayer(rigA, walk, FRAME);
  posePlayer(rigB, run, FRAME);
  assert.ok(Math.abs(rigB.character.bones.thighL.rotation.x) > Math.abs(rigA.character.bones.thighL.rotation.x), 'bigger stride when running');
  assert.ok(rigB.character.bones.spine2.rotation.x > rigA.character.bones.spine2.rotation.x, 'more lean when running');
  rigA.dispose();
  rigB.dispose();
});

test('releasing the stick settles the animation instead of freezing mid-stride', () => {
  const rig = buildPlayer('low');
  const motion = createMotion();
  for (let i = 0; i < 30; i += 1) stepMotion(motion, FRAME, { moving: true, magnitude: 1, speed: 4.1 });
  assert.equal(motion.blend > 0.5, true);
  stepMotion(motion, FRAME, { moving: false, magnitude: 0, speed: 0 });
  assert.equal(motion.state, 'stopping', 'a distinct stopping state exists');
  settle(motion, 0.6);
  posePlayer(rig, motion, FRAME);
  assert.equal(motion.state, 'idle');
  assert.equal(motion.blend, 0);
  assert.ok(Math.abs(rig.character.bones.thighL.rotation.x) < 0.05, 'legs return to rest');
  assert.ok(Math.abs(rig.character.bones.upperArmL.rotation.x) < 0.12, 'arms return to rest');
  assert.equal(motion.speed, 0, 'no residual speed means no foot sliding');
  rig.dispose();
});

test('starting is a blend state, not a snap', () => {
  const motion = createMotion();
  stepMotion(motion, FRAME, { moving: true, magnitude: 1, speed: 4.1 });
  assert.equal(motion.state, 'starting');
  assert.ok(motion.blend > 0 && motion.blend < 0.5, `blend ramps in (${motion.blend.toFixed(2)})`);
  for (let i = 0; i < 10; i += 1) stepMotion(motion, FRAME, { moving: true, magnitude: 1, speed: 4.1 });
  assert.notEqual(motion.state, 'starting');
});

test('turning eases the lean instead of snapping the body', () => {
  const motion = createMotion();
  stepMotion(motion, FRAME, { moving: true, magnitude: 1, speed: 2, turnRate: 6 });
  assert.ok(Math.abs(motion.lean) > 0 && Math.abs(motion.lean) < 1, 'lean ramps with the turn');
  const before = motion.lean;
  stepMotion(motion, FRAME, { moving: true, magnitude: 1, speed: 2, turnRate: 0 });
  assert.ok(Math.abs(motion.lean) < Math.abs(before), 'lean relaxes when turning stops');
  stepMotion(motion, FRAME, { moving: true, magnitude: 1, speed: 2, turnRate: -6 });
  assert.ok(motion.lean < 0, 'lean follows the other direction');
});

test('the character sits exactly on the ground and tilts within limits on slopes', () => {
  const rig = buildPlayer('low');
  for (let i = 0; i < 60; i += 1) alignToGround(rig, 0.73, 0.2, -0.15, FRAME);
  assert.ok(Math.abs(rig.root.position.y - 0.73) < 1e-9, 'feet rest on the terrain height');
  assert.ok(Math.abs(rig.tilt.rotation.x - 0.2) < 0.02, 'pitch follows the slope');
  assert.ok(Math.abs(rig.tilt.rotation.z + 0.15) < 0.02, 'roll follows the slope');
  for (let i = 0; i < 120; i += 1) alignToGround(rig, 0.4, 9, -9, FRAME);
  assert.ok(rig.tilt.rotation.x <= 0.35 + 1e-6, 'extreme slopes are clamped');
  assert.ok(rig.tilt.rotation.z >= -0.35 - 1e-6, 'extreme slopes are clamped');
  rig.dispose();
});

test('animation never runs away when frames are long', () => {
  const motion = createMotion();
  stepMotion(motion, 5, { moving: true, magnitude: 1, speed: 4.1 });
  assert.ok(Number.isFinite(motion.phase));
  assert.ok(motion.blend <= 1);
  stepMotion(motion, Number.NaN, { moving: true, magnitude: 1, speed: 4.1 });
  assert.ok(Number.isFinite(motion.phase), 'a broken timestamp cannot corrupt the pose');
});
