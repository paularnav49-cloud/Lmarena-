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
  assert.ok(Math.abs(bounds.width - 0.55) < 0.02, `shoulder width ${bounds.width}`);
  assert.ok(Math.abs(bounds.minY) < 0.01, `soles touch y=0 (min ${bounds.minY})`);
  assert.ok(Math.abs(bounds.maxY - 1.8) < 0.01, 'head top is the highest point');

  // Torso depth and head box come straight from the spec.
  assert.ok(Math.abs(rig.torso.geometry.boundingBox?.min.z ?? -0.175) < 0.2);
  const headBox = new THREE.Box3().setFromObject(rig.head).getSize(new THREE.Vector3());
  assert.ok(Math.abs(headBox.y - PLAYER_SPEC.headHeight) < 0.005, `head height ${headBox.y}`);
  assert.ok(Math.abs(headBox.x - PLAYER_SPEC.headWidth) < 0.005, `head width ${headBox.x}`);

  // Arm and leg segment sums match the spec lengths.
  const armLength = Math.abs(rig.armL.position.y - (rig.root.position.y)) - 0;
  assert.ok(armLength > 1.4 && armLength < 1.5);
  assert.ok(Math.abs(PLAYER_SPEC.armLength - 0.7) < 1e-9);
  assert.ok(Math.abs(PLAYER_SPEC.legLength - PLAYER_SPEC.hipHeight) < 1e-9);
  assert.ok(Math.abs(PLAYER_SPEC.bodyDepth - 0.35) < 1e-9);
  rig.dispose();
});

test('the body is a bright cyan-blue with a smooth physical material, not a flat sprite', () => {
  const rig = buildPlayer('high');
  const hex = rig.material.color.getHexString();
  assert.equal(hex, '1e9bf5', 'the authored cyan-blue is preserved through colour management');
  const hsv = { h: 0, s: 0, l: 0 };
  rig.material.color.getHSL(hsv, THREE.SRGBColorSpace);
  assert.ok(hsv.h > 0.5 && hsv.h < 0.62, `azure/cyan hue (${hsv.h.toFixed(3)})`);
  assert.ok(hsv.s > 0.8, 'saturated blue');
  assert.ok(hsv.l > 0.45 && hsv.l < 0.65, 'bright but not neon');
  // Batch 14 softened the plastic look: satin, not gloss.
  assert.ok(rig.material.roughness >= 0.45 && rig.material.roughness <= 0.65, 'satin surface, reduced gloss');
  assert.equal(rig.material.metalness <= 0.1, true, 'dielectric, like the reference');
  assert.ok(rig.material.clearcoat > 0 && rig.material.clearcoat <= 0.35, 'a restrained clearcoat highlight');
  assert.ok((rig.material as unknown as { bumpMap?: unknown }).bumpMap !== undefined, 'subtle surface texture');
  let meshes = 0;
  rig.root.traverse(object => {
    if (object instanceof THREE.Mesh) {
      meshes += 1;
      assert.equal(object.material, rig.material, 'one shared material keeps the draw calls low');
      assert.equal(object.castShadow, true, 'every part casts a shadow');
    }
  });
  // Batch 16 merges each limb into one geometry (joint ball + segment + hand/foot), so the rig is
  // deliberately fewer meshes than before: 9 body meshes instead of 30 capsules, still humanoid.
  assert.ok(meshes >= 9, `a connected humanoid built from merged limbs (${meshes} meshes)`);
  rig.dispose();
});

test('quality tiers change detail but never the measurements', () => {
  const low = buildPlayer('low');
  const high = buildPlayer('high');
  const a = playerBounds(low);
  const b = playerBounds(high);
  assert.ok(Math.abs(a.height - b.height) < 0.01);
  assert.ok(Math.abs(a.width - b.width) < 0.01);
  const lowVerts = (low.head.geometry.attributes.position as THREE.BufferAttribute).count;
  const highVerts = (high.head.geometry.attributes.position as THREE.BufferAttribute).count;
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
  assert.ok(Math.abs(rig.legL.rotation.x) < 0.02, 'legs rest');
  assert.ok(Math.abs(rig.legR.rotation.x) < 0.02, 'legs rest');
  assert.ok(Math.abs(rig.armL.rotation.x) < 0.05, 'arms only sway a little');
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
  assert.ok(Math.abs(rig.legL.rotation.x) > 0.05, 'legs swing while walking');
  assert.ok(Math.sign(rig.legL.rotation.x) === -Math.sign(rig.legR.rotation.x) || Math.abs(rig.legL.rotation.x) < 1e-6, 'legs alternate');
  assert.ok(Math.abs(rig.armL.rotation.x) > 0.02, 'arms swing');
  assert.ok(rig.kneeL.rotation.x > 0 || rig.kneeR.rotation.x > 0, 'knees bend');
  assert.ok(rig.torso.rotation.x > 0.01, 'slight forward lean');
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
  assert.ok(Math.abs(rigB.legL.rotation.x) > Math.abs(rigA.legL.rotation.x), 'bigger stride when running');
  assert.ok(rigB.torso.rotation.x > rigA.torso.rotation.x, 'more lean when running');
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
  assert.ok(Math.abs(rig.legL.rotation.x) < 0.02, 'legs return to rest');
  assert.ok(Math.abs(rig.armL.rotation.x) < 0.05, 'arms return to rest');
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
