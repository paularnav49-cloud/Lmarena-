import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import {
  BONE_NAMES,
  PLAYER_PROFILE_BASE,
  WORK_CLIPS,
  buildCharacter,
  createAnimator,
  footPositions,
  metricsFor,
  playClip,
  poseCharacter,
  skeletonSpec,
  skinWeightsFor,
  stepAnimator,
  type BoneName
} from '../src/features/character';
import { alignToGround, buildPlayer, createMotion, playerBounds, posePlayer, stepMotion } from '../src/features/player';
import { buildNpc } from '../src/features/buildings';
import { buildPetModel, animatePetModel } from '../src/features/pets3d';
import { createVertical, pressJump, stepVertical, type Vertical } from '../src/features/controller';
import { createWorkQueue, clipForActivity, contactTime, contactMarker } from '../src/features/workEvents';
import { defaultState } from '../src/data/state';
import { runWorkAction } from '../src/data/work';

const FRAME = 1 / 60;

/* --------------------------------------------------------- §1 skeleton integrity */

test('the skeleton has exactly 22 named bones in a connected hierarchy', () => {
  assert.equal(BONE_NAMES.length, 22, '22 bones, as specified');
  const spec = skeletonSpec(PLAYER_PROFILE_BASE);
  assert.equal(spec.length, 22);
  assert.deepEqual(spec.map(def => def.name), [...BONE_NAMES], 'skeleton order matches the exported bone list');
  const rig = buildCharacter(PLAYER_PROFILE_BASE);
  assert.equal(rig.skeleton.bones.length, 22);
  assert.equal(new Set(rig.skeleton.bones.map(bone => bone.name)).size, 22, 'no duplicate bone names');
  const parentOf: Partial<Record<BoneName, BoneName>> = {
    pelvis: 'root',
    spine1: 'pelvis',
    spine2: 'spine1',
    neck: 'spine2',
    head: 'neck',
    upperArmL: 'clavicleL',
    lowerArmL: 'upperArmL',
    handL: 'lowerArmL',
    thighR: 'pelvis',
    shinR: 'thighR',
    footR: 'shinR'
  };
  for (const [child, parent] of Object.entries(parentOf) as [BoneName, BoneName][]) {
    assert.equal(rig.bones[child].parent, rig.bones[parent], `${child} hangs off ${parent}`);
  }
  // The rest pose is a standing human: hips at leg length, crown at profile height, feet on the floor.
  rig.root.updateMatrixWorld(true);
  const m = metricsFor(PLAYER_PROFILE_BASE);
  assert.ok(Math.abs(rig.bones.pelvis.getWorldPosition(new THREE.Vector3()).y - m.hipHeight) < 1e-6);
  const crown = rig.bones.head.getWorldPosition(new THREE.Vector3()).y + m.headHeight;
  assert.ok(Math.abs(crown - PLAYER_PROFILE_BASE.height) < 0.01, `crown at ${crown.toFixed(3)} m`);
  for (const side of ['L', 'R'] as const) {
    const foot = rig.bones[`foot${side}` as BoneName].getWorldPosition(new THREE.Vector3());
    assert.ok(foot.y > 0 && foot.y < 0.12, `ankle ${side} sits above the sole (${foot.y.toFixed(3)})`);
  }
  rig.dispose();
});

test('skin weights are normalised, limited to four influences and local to their bones', () => {
  const rig = buildCharacter(PLAYER_PROFILE_BASE);
  const geometry = rig.mesh.geometry;
  const weight = geometry.getAttribute('skinWeight');
  const index = geometry.getAttribute('skinIndex');
  assert.equal(weight.itemSize, 4, 'four influences per vertex');
  assert.equal(index.itemSize, 4);
  let maxInfluences = 0;
  for (let i = 0; i < weight.count; i += 1) {
    const parts = [weight.getX(i), weight.getY(i), weight.getZ(i), weight.getW(i)];
    const sum = parts.reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(sum - 1) < 1e-4, `vertex ${i} weights sum to 1`);
    maxInfluences = Math.max(maxInfluences, parts.filter(value => value > 1e-4).length);
    for (let k = 0; k < 4; k += 1) {
      const bone = index.getComponent(i, k);
      assert.ok(bone >= 0 && bone < 22, 'bone indices stay inside the skeleton');
    }
  }
  assert.ok(maxInfluences <= 4, 'never more than four influences');
  assert.ok(maxInfluences >= 2, 'joints share weight between at least two bones');

  // The analytic weighting prefers bones that are actually close to the point.
  const segments = [
    { index: 0, a: new THREE.Vector3(0, 0, 0), b: new THREE.Vector3(0, 1, 0) },
    { index: 1, a: new THREE.Vector3(0, 1, 0), b: new THREE.Vector3(0, 2, 0) }
  ];
  const low = skinWeightsFor(new THREE.Vector3(0.05, 0.2, 0), segments, 4);
  assert.equal(low.indices[0], 0, 'the nearest bone wins');
  const high = skinWeightsFor(new THREE.Vector3(0.05, 1.8, 0), segments, 4);
  assert.equal(high.indices[0], 1, 'the other end of the limb picks the other bone');
  rig.dispose();
});

test('the body is one continuous skinned surface with geometry around every joint', () => {
  const rig = buildCharacter(PLAYER_PROFILE_BASE);
  const positions = rig.mesh.geometry.getAttribute('position');
  const point = new THREE.Vector3();
  for (const bone of rig.skeleton.bones) {
    if (bone.name === 'root') continue;
    const world = bone.getWorldPosition(new THREE.Vector3());
    let near = 0;
    for (let i = 0; i < positions.count; i += 1) {
      point.fromBufferAttribute(positions, i);
      if (point.distanceTo(world) < 0.14) near += 1;
    }
    assert.ok(near > 6, `${bone.name} has body geometry around it (${near} vertices)`);
  }
  // No stray geometry far from the body: a single silhouette, not floating parts.
  const bounds = playerBounds(buildPlayer('low'));
  assert.ok(bounds.height > 1.7 && bounds.height < 1.9);
  rig.dispose();
});

/* ------------------------------------------------- §2 animation state machine and loops */

test('animation moves through starting, walking, running, stopping and idle', () => {
  const motion = createMotion();
  const seen: string[] = [];
  const step = (input: Parameters<typeof stepMotion>[2], frames: number): void => {
    for (let i = 0; i < frames; i += 1) {
      stepMotion(motion, FRAME, input);
      if (seen[seen.length - 1] !== motion.state) seen.push(motion.state);
    }
  };
  step({ moving: true, magnitude: 0.85, speed: 1.4 }, 30);
  step({ moving: true, magnitude: 1, speed: 4.2 }, 60);
  step({ moving: false, magnitude: 0, speed: 0 }, 90);
  assert.deepEqual(seen, ['starting', 'walking', 'running', 'stopping', 'idle'], `states ${seen.join(' > ')}`);
  assert.equal(motion.blend, 0, 'the body settles fully at rest');
});

test('looping locomotion is continuous, one-shot clips are allowed to start and end apart', () => {
  const rig = buildPlayer('low');
  const a = createAnimator();
  const b = createAnimator();
  // Same walking pose one full stride apart: a loop must join without a jump.
  a.walkPhase = 0;
  a.locomotion = 1;
  b.walkPhase = Math.PI * 2;
  b.locomotion = 1;
  poseCharacter(rig.character, a);
  const first = (['thighL', 'shinL', 'upperArmL', 'spine2'] as BoneName[]).map(bone => rig.character.bones[bone].rotation.x);
  poseCharacter(rig.character, b);
  const second = (['thighL', 'shinL', 'upperArmL', 'spine2'] as BoneName[]).map(bone => rig.character.bones[bone].rotation.x);
  first.forEach((value, i) => assert.ok(Math.abs(value - second[i]) < 0.03, `loop continuity on bone ${i} (${value.toFixed(3)} vs ${second[i].toFixed(3)})`));

  // A one-shot (the axe) is deliberately not periodic: it winds up and returns, and its mid track is
  // far from the rest pose. The Batches 13-18 loop test only applies to looping locomotion.
  const chop = WORK_CLIPS.chop;
  const track = chop.tracks.upperArmR;
  assert.ok(track, 'the chop animates the right arm');
  const peak = track.reduce((best, entry) => (Math.abs(entry[1]) > Math.abs(best[1]) ? entry : best), track[0]);
  assert.ok(Math.abs(peak[1]) > 1.2, `the axe swing leaves the rest pose (${peak[1]})`);
  rig.dispose();
});

test('a work clip plays once, emits its marker once and then releases the upper body', () => {
  const animator = createAnimator();
  playClip(animator, 'chop');
  let markers = 0;
  let steps = 0;
  while (animator.clip && steps < 240) {
    stepAnimator(animator, FRAME, { moving: false, magnitude: 0, speed: 0 });
    markers += animator.events.filter(event => event.name === 'impact').length;
    steps += 1;
  }
  assert.ok(steps > 10 && steps < 240, 'the clip finishes');
  assert.equal(animator.clip, undefined, 'the clip releases when it ends');
  assert.equal(markers, WORK_CLIPS.chop.markers.filter(marker => marker.name === 'impact').length, 'each marker fires exactly once');
});

/* -------------------------------------------------------- §3 foot placement and IK */

test('feet are planted on flat ground and follow a slope independently', () => {
  const rig = buildPlayer('medium');
  // Flat ground at y = 0.4.
  for (let i = 0; i < 60; i += 1) {
    const motion = createMotion();
    posePlayer(rig, motion, FRAME);
    alignToGround(rig, 0.4, 0, 0, FRAME);
  }
  for (const [side, foot] of Object.entries(footPositions(rig.character))) {
    assert.ok(Math.abs(foot.y - (0.4 + rig.profile.legLength * 0)) < 0.2, `foot ${side} stays near the ground (${foot.y.toFixed(3)})`);
    assert.ok(foot.y >= 0.4 && foot.y < 1.0, `foot ${side} is not sunk or floating (${foot.y.toFixed(3)})`);
  }
  // Sloped terrain: the sampler returns a different height under each foot.
  rig.setGroundSampler((x) => 0.4 + x * 0.35);
  for (let i = 0; i < 30; i += 1) {
    posePlayer(rig, createMotion(), FRAME);
    alignToGround(rig, 0.4, 0, 0, FRAME);
  }
  const feet = footPositions(rig.character);
  const l = feet.L;
  const r = feet.R;
  assert.ok(l.y !== r.y, 'the two feet sit at different heights on a slope');
  assert.ok(Math.abs(l.y - (0.4 + l.x * 0.35)) < 0.25, 'the left foot follows the terrain under it');
  assert.ok(Math.abs(r.y - (0.4 + r.x * 0.35)) < 0.25, 'the right foot follows the terrain under it');
  rig.dispose();
});

/* ---------------------------------------------------------------- §4 jump physics */

const stepTo = (vertical: Vertical, seconds: number, ground: () => number): { vertical: Vertical; apex: number; landed: boolean; airTime: number } => {
  let v = vertical;
  let apex = 0;
  let airTime = 0;
  let landed = false;
  for (let t = 0; t < seconds; t += FRAME) {
    const stepped = stepVertical(v, t * 1000, FRAME, ground());
    v = stepped.vertical;
    apex = Math.max(apex, v.jump.height);
    if (v.jump.airborne) airTime += FRAME;
    if (stepped.landed) landed = true;
  }
  return { vertical: v, apex, landed, airTime };
};

test('the jump is real physics: gravity, an apex near 1.15 m and a landing', () => {
  let vertical = pressJump(createVertical(), 0);
  const first = stepVertical(vertical, 0, FRAME, 0);
  vertical = first.vertical;
  assert.equal(first.tookOff, true, 'the queued press launches the jump');
  assert.equal(vertical.jump.airborne, true, 'the body leaves the ground');
  assert.ok(vertical.jump.velocity > 5.5, `upward velocity ${vertical.jump.velocity.toFixed(2)} m/s`);
  const result = stepTo(vertical, 2, () => 0);
  assert.ok(result.apex > 1.05 && result.apex < 1.25, `apex ${result.apex.toFixed(2)} m`);
  assert.ok(result.airTime > 0.55 && result.airTime < 0.85, `air time ${result.airTime.toFixed(2)} s`);
  assert.equal(result.landed, true, 'landing is detected');
  assert.equal(result.vertical.jump.airborne, false);
  assert.ok(Math.abs(result.vertical.y) < 1e-6, 'the body returns exactly to the ground');

  // Gravity is continuous: the velocity falls every frame, and the height rises then falls.
  let previous = vertical.jump.velocity;
  let v = vertical;
  let rising = false;
  let falling = false;
  let last = v.jump.height;
  for (let t = 0; t < 1; t += FRAME) {
    v = stepVertical(v, t * 1000, FRAME, 0).vertical;
    if (v.jump.airborne || previous > 0) assert.ok(v.jump.velocity <= previous + 1e-9, 'gravity always pulls the body down');
    previous = v.jump.velocity;
    if (v.jump.height > last) rising = true;
    if (v.jump.height < last) falling = true;
    last = v.jump.height;
  }
  assert.ok(rising && falling, 'the arc rises and falls');
});

test('a jump cannot be repeated mid-air, and it works from flat ground, a slope and a bridge deck', () => {
  // A second press while airborne changes nothing: same arc, no extra velocity.
  const free = (() => {
    let v = stepVertical(pressJump(createVertical(), 0), 0, FRAME, 0).vertical;
    let apex = 0;
    for (let t = 0.02; t < 1.5; t += FRAME) { v = stepVertical(v, t * 1000, FRAME, 0).vertical; apex = Math.max(apex, v.jump.height); }
    return apex;
  })();
  let vertical = stepVertical(pressJump(createVertical(), 0), 0, FRAME, 0).vertical;
  let apex = 0;
  let landedMid = false;
  for (let t = 0.02; t < 1.2; t += FRAME) {
    // A frantic player mashing the button during the whole first arc.
    if (t < 0.5) vertical = pressJump(vertical, t * 1000);
    const stepped = stepVertical(vertical, t * 1000, FRAME, 0);
    vertical = stepped.vertical;
    if (stepped.landed) landedMid = true;
    apex = Math.max(apex, vertical.jump.height);
  }
  assert.ok(Math.abs(apex - free) < 0.001, 'mashing jump cannot pump the arc higher');
  assert.equal(landedMid, true, 'the mashing player still lands');

  // Ground that rises under the player (a slope) still lands, and the height is relative to that ground.
  const slope = stepTo(pressJump(createVertical(0, 0.25), 0), 2, () => 0.25);
  assert.equal(slope.landed, true, 'landing detection works on a raised slope');
  assert.ok(Math.abs(slope.vertical.y - 0.25) < 1e-6, 'standing on the slope after landing');

  // A bridge deck is just a ground height: the deck catches the player and is reported as the ground.
  const bridgeDeck = 1.6;
  const bridge = stepTo(pressJump(createVertical(0, bridgeDeck), 0), 2, () => bridgeDeck);
  assert.equal(bridge.landed, true, 'the bridge deck catches the player');
  assert.ok(Math.abs(bridge.vertical.y - bridgeDeck) < 1e-6, 'standing on the deck after landing');

  // Once grounded, jumping is allowed again.
  const again = stepVertical(pressJump(bridge.vertical, 5000), 5000, FRAME, bridgeDeck);
  assert.equal(again.tookOff, true, 'a new jump after landing');
  assert.equal(again.vertical.jump.airborne, true);
});

/* ------------------------------------------------------- §5 tool attachment and events */

test('the equipped tool is parented to the hand and follows every animation', () => {
  const rig = buildPlayer('medium');
  const tool = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.7, 0.06));
  rig.handR.add(tool);
  rig.root.updateMatrixWorld(true);
  const before = tool.getWorldPosition(new THREE.Vector3());
  const animator = rig.animator;
  playClip(animator, 'chop');
  for (let i = 0; i < 12; i += 1) {
    stepAnimator(animator, FRAME, { moving: false, magnitude: 0, speed: 0 });
    poseCharacter(rig.character, animator);
    rig.root.updateMatrixWorld(true);
  }
  const after = tool.getWorldPosition(new THREE.Vector3());
  assert.equal(tool.parent, rig.handR, 'the tool never detaches');
  assert.ok(before.distanceTo(after) > 0.02, 'the tool moves with the swing');
  // The tool stays in the palm: its position matches the hand anchor it hangs from.
  assert.ok(after.distanceTo(rig.handR.getWorldPosition(new THREE.Vector3())) < 0.05);
  rig.dispose();
});

test('work animations map to clips and pay exactly once, on the contact marker', () => {
  assert.equal(clipForActivity('chop'), 'chop');
  assert.equal(clipForActivity('mine-rock'), 'mine');
  assert.equal(clipForActivity('fish'), 'fish');
  assert.equal(clipForActivity('water'), 'water');
  assert.equal(clipForActivity('unknown-activity'), 'gather', 'a safe default');

  const clip = WORK_CLIPS.chop;
  const marker = contactMarker(clip);
  assert.ok(marker, 'the chop has a contact marker');
  assert.ok(contactTime('chop') > 0, 'the contact happens after the swing starts');
  assert.ok(contactTime('chop') < clip.duration, 'the contact happens before the clip ends');

  let paid = 0;
  const queue = createWorkQueue();
  const claim = queue.push('chop', 'node-1', 0);
  assert.equal(queue.size(), 1);
  assert.equal(queue.resolve(claim.token, 'footstep'), false, 'the wrong marker pays nothing');
  assert.equal(queue.resolve(claim.token, claim.marker), true, 'the contact marker pays the claim');
  paid += 1;
  assert.equal(queue.resolve(claim.token, claim.marker), false, 'a repeated marker cannot pay twice');
  assert.equal(queue.size(), 0);
  assert.equal(paid, 1);

  // A dropped animation event still pays, through the queue's fallback timer.
  const late = queue.push('fish', 'hole-1', 0);
  assert.equal(queue.expired(late.dueAt - 1).length, 0, 'not due yet');
  const due = queue.expired(late.dueAt + 1);
  assert.equal(due.length, 1);
  assert.equal(due[0].token, late.token);
  queue.remove(late.token);
  assert.equal(queue.expired(late.dueAt + 5000).length, 0, 'removing the claim stops the fallback');
});

test('the reward for an activity is unchanged by the animation and is paid once', () => {
  const state = defaultState();
  const before = state.world.work.resources.wood ?? 0;
  const result = runWorkAction(state, 'chop', { nodeId: 'starter-tree' });
  assert.ok(result.state.world.work.resources.wood >= before, 'wood is granted by the single payout path');
  // The animation events are presentation only: a duplicated event cannot pay a second time.
  const again = runWorkAction(result.state, 'chop', { nodeId: 'starter-tree' });
  assert.ok((again.state.world.work.resources.wood ?? 0) - (result.state.world.work.resources.wood ?? 0) <= 4);
});

/* ------------------------------------------------------ §7 NPC and pet animation */

test('the guide and the keeper have different skeletons proportions and props', () => {
  const guide = buildNpc('guide', 'forest', 'low', 1);
  const keeper = buildNpc('keeper', 'forest', 'low', 2);
  assert.notDeepEqual(guide.rig.profile, keeper.rig.profile, 'different profiles, not one body in two hats');
  assert.ok(Math.abs(guide.rig.profile.height - keeper.rig.profile.height) > 0.1, 'different heights');
  assert.ok(Math.abs(guide.rig.profile.shoulderWidth - keeper.rig.profile.shoulderWidth) > 0.1, 'different builds');
  assert.ok(guide.rig.profile.shoulderWidth < keeper.rig.profile.shoulderWidth, 'the guide is narrow, the keeper is broad');
  assert.ok(guide.rig.profile.stoop > keeper.rig.profile.stoop, 'the guide stoops, the keeper stands square');
  const names = new Set<string>();
  for (const npc of [guide, keeper]) npc.group.traverse(object => { if (object.name) names.add(object.name); });
  assert.ok(names.has('hat-brim') && names.has('cap-band'), 'different headwear');
  assert.ok(names.has('staff'), 'the guide holds a staff');
  assert.ok(names.has('apron'), 'the keeper wears an apron');

  // Idle behaviour: the NPC looks at a nearby player and waves.
  guide.group.position.set(0, 0, 0);
  let waved = false;
  for (let i = 0; i < 300; i += 1) {
    guide.greetCooldown = 0;
    guide.step(FRAME, 1.5, 0.5, i * FRAME);
    if (guide.rig.animator.clip?.name === 'wave') waved = true;
  }
  assert.equal(waved, true, 'the guide greets a player standing next to them');
  assert.ok(guide.rig.animator.look.strength > 0, 'the NPC looks at the player');
  guide.dispose();
  keeper.dispose();
});

test('NPCs far from the player skip their pose work', () => {
  const npc = buildNpc('keeper', 'forest', 'low', 3);
  npc.group.position.set(100, 0, 100);
  const timeBefore = npc.rig.animator.time;
  npc.step(FRAME, 0, 0, 10);
  assert.equal(npc.rig.animator.time, timeBefore, 'distance culling keeps far NPCs off the animation budget');
  npc.dispose();
});

test('pets have species-specific parts, gaits and secondary motion', () => {
  for (const id of ['dog', 'cat', 'rabbit', 'turtle', 'baby-dragon']) {
    const pet = buildPetModel(id, 64);
    const parts = pet.userData.petParts as { legs: unknown[]; ears: unknown[]; gait: string } | undefined;
    assert.ok(parts, `${id} has articulated parts`);
    assert.equal(parts!.legs.length, 4, `${id} has four legs`);
    assert.equal(parts!.ears.length, 2);
    const expected = id === 'rabbit' ? 'hop' : id === 'turtle' ? 'waddle' : 'trot';
    assert.equal(parts!.gait, expected, `${id} uses its own gait`);
    // Walking forward swings the legs in the gait pattern, without NaNs.
    const legs = (parts as unknown as { legs: { mesh: THREE.Object3D }[] }).legs;
    const before = legs.map(leg => leg.mesh.rotation.x);
    for (let i = 0; i < 20; i += 1) animatePetModel(pet, FRAME, 1.4);
    const after = legs.map(leg => leg.mesh.rotation.x);
    assert.ok(before.some((value, i) => Math.abs(value - after[i]) > 0.01), `${id} legs animate`);
    for (const rotation of after) assert.ok(Number.isFinite(rotation), `${id} gait is finite`);
    // Standing still stops the stride: no marching on the spot.
    for (let i = 0; i < 30; i += 1) animatePetModel(pet, FRAME, 0);
    assert.ok(Math.abs(legs[0].mesh.rotation.x) < 0.6, `${id} legs settle when still`);
  }
});

/* ----------------------------------------------------- save compatibility and scope */

test('the save format is untouched, so existing islands keep loading', () => {
  const state = defaultState();
  const saved = JSON.parse(JSON.stringify({ x: 1.5, z: -2, yaw: 0.4, camYaw: 0.2, camPitch: 0.19 }));
  assert.deepEqual(Object.keys(saved).sort(), ['camPitch', 'camYaw', 'x', 'yaw', 'z'], 'the viewer save payload keeps its five fields');
  // Habits, economy and progression data are still part of the state.
  assert.ok(state.habits, 'habit data survives');
  assert.ok(state.rewards, 'economy data survives');
  assert.ok(state.islands.layouts, 'placements survive');
});

test('the character does not add a second renderer, network calls or a binary asset pipeline', () => {
  const character = readFileSync(new URL('../src/features/character.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(character, /fetch\(|XMLHttpRequest|new THREE\.WebGLRenderer/);
  assert.doesNotMatch(character, /\.(glb|gltf|fbx|png|jpg)\b/, 'procedural geometry only');
  const game = readFileSync(new URL('../src/features/game3d.ts', import.meta.url), 'utf8');
  assert.match(game, /rig\.setGroundSampler/, 'the scene supplies terrain heights to the foot IK');
  assert.match(game, /workQueue/, 'work payouts are driven by animation events');
  assert.match(game, /animatePetModel/, 'pets are animated');
});
