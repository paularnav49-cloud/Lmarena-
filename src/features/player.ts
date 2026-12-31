import * as THREE from 'three';
import type { Quality } from './quality';
import { texture } from './textures';

// Batch 13 sections 6 and 7: the player is a rounded cyan humanoid built from primitives, posed by a
// small procedural animation state machine. No imported rig, no sprite, no textures.

export const PLAYER_SPEC = {
  height: 1.8,
  shoulderWidth: 0.55,
  bodyDepth: 0.35,
  headHeight: 0.25,
  headWidth: 0.24,
  headDepth: 0.22,
  armLength: 0.7,
  legLength: 0.9,
  hipHeight: 0.9,
  shoulderHeight: 1.44,
  neckHeight: 0.05,
  headCenter: 1.675,
  color: 0x1e9bf5,
  /** Collision radius used by movement, placement previews and interaction reach. */
  radius: 0.3
} as const;

const SEGMENTS: Record<Quality, { radial: number; capsule: number }> = {
  low: { radial: 10, capsule: 6 },
  medium: { radial: 16, capsule: 10 },
  high: { radial: 24, capsule: 14 }
};

export interface PlayerRig {
  root: THREE.Group;
  tilt: THREE.Group;
  body: THREE.Group;
  torso: THREE.Mesh;
  head: THREE.Mesh;
  neck: THREE.Mesh;
  armL: THREE.Group;
  armR: THREE.Group;
  elbowL: THREE.Group;
  elbowR: THREE.Group;
  legL: THREE.Group;
  legR: THREE.Group;
  kneeL: THREE.Group;
  kneeR: THREE.Group;
  material: THREE.MeshPhysicalMaterial;
  geometries: THREE.BufferGeometry[];
  dispose(): void;
}

/**
 * Height budget: foot sole 0.00 → hip 0.90 (0.90 legs) → shoulder 1.44 → head base 1.55 → head top
 * 1.80 (0.25 head). Arms hang 0.70 from the shoulder, so the fingertips reach 0.74.
 */
export function buildPlayer(quality: Quality = 'medium'): PlayerRig {
  const segments = SEGMENTS[quality] ?? SEGMENTS.medium;
  const geometries: THREE.BufferGeometry[] = [];
  const material = new THREE.MeshPhysicalMaterial({
    color: PLAYER_SPEC.color,
    roughness: 0.52,
    metalness: 0.02,
    // Reduced gloss: a soft satin highlight instead of a plastic mannequin.
    clearcoat: 0.22,
    clearcoatRoughness: 0.42,
    envMapIntensity: 0.9,
    bumpMap: texture('grain', 128, 4) ?? null,
    bumpScale: 0.0045
  });
  geometries.push(
    new THREE.CapsuleGeometry(0.175, 0.25, segments.capsule, segments.radial),
    new THREE.SphereGeometry(0.081, segments.radial, segments.radial - 2),
    new THREE.CapsuleGeometry(0.062, 0.196, segments.capsule, segments.radial),
    new THREE.CapsuleGeometry(0.054, 0.192, segments.capsule, segments.radial),
    new THREE.CapsuleGeometry(0.088, 0.274, segments.capsule, segments.radial),
    new THREE.CapsuleGeometry(0.068, 0.254, segments.capsule, segments.radial),
    new THREE.SphereGeometry(0.12, segments.radial * 2, segments.radial),
    new THREE.SphereGeometry(0.062, segments.radial, segments.radial - 2),
    new THREE.CylinderGeometry(0.052, 0.06, 0.12, segments.radial),
    new THREE.CapsuleGeometry(0.085, 0.0, 3, segments.radial),
    new THREE.SphereGeometry(0.04, segments.radial, segments.radial - 2)
  );
  const [torsoGeo, jointGeo, upperArmGeo, forearmGeo, thighGeo, shinGeo, headGeo, handGeo, neckGeo, footGeo, knuckleGeo] = geometries;

  const mesh = (geometry: THREE.BufferGeometry): THREE.Mesh => {
    const part = new THREE.Mesh(geometry, material);
    part.castShadow = true;
    part.receiveShadow = true;
    return part;
  };

  const root = new THREE.Group();
  root.name = 'player';
  const tilt = new THREE.Group();
  tilt.name = 'player-tilt';
  root.add(tilt);
  const body = new THREE.Group();
  body.name = 'player-body';
  tilt.add(body);

  // Torso: 0.35 m deep, 0.55 m across the shoulders, from the hips to the shoulder line.
  const torso = mesh(torsoGeo);
  torso.scale.set(PLAYER_SPEC.shoulderWidth / 0.35, 1, 1);
  torso.position.y = PLAYER_SPEC.hipHeight + 0.3;
  body.add(torso);

  const neck = mesh(neckGeo);
  neck.position.y = PLAYER_SPEC.shoulderHeight + 0.06;
  body.add(neck);

  const head = mesh(headGeo);
  head.scale.set(PLAYER_SPEC.headWidth / 0.24, PLAYER_SPEC.headHeight / 0.24, PLAYER_SPEC.headDepth / 0.24);
  head.position.y = PLAYER_SPEC.headCenter;
  body.add(head);

  const shoulderX = PLAYER_SPEC.shoulderWidth / 2 - 0.075;
  const joint = (radius: number): THREE.Mesh => { const cap = mesh(jointGeo); cap.scale.setScalar(radius / 0.081); return cap; };
  const arm = (sign: 1 | -1): { shoulder: THREE.Group; elbow: THREE.Group } => {
    const shoulder = new THREE.Group();
    shoulder.position.set(sign * shoulderX, PLAYER_SPEC.shoulderHeight, 0);
    body.add(shoulder);
    shoulder.add(joint(0.075));
    const upper = mesh(upperArmGeo);
    upper.position.y = -0.16;
    shoulder.add(upper);
    const elbow = new THREE.Group();
    elbow.position.y = -0.32;
    shoulder.add(elbow);
    const forearm = mesh(forearmGeo);
    forearm.position.y = -0.15;
    elbow.add(forearm);
    const wrist = joint(0.05);
    wrist.position.y = -0.28;
    elbow.add(wrist);
    const hand = mesh(handGeo);
    hand.scale.set(0.66, 1.0, 0.48);
    hand.position.y = -0.29;
    elbow.add(hand);
    const thumb = mesh(knuckleGeo);
    thumb.position.set(sign * 0.045, -0.27, 0.03);
    elbow.add(thumb);
    return { shoulder, elbow };
  };
  const left = arm(1);
  const right = arm(-1);

  const leg = (sign: 1 | -1): { hip: THREE.Group; knee: THREE.Group } => {
    const hip = new THREE.Group();
    hip.position.set(sign * 0.105, PLAYER_SPEC.hipHeight, 0);
    body.add(hip);
    hip.add(joint(0.082));
    const thigh = mesh(thighGeo);
    thigh.position.y = -0.225;
    hip.add(thigh);
    const knee = new THREE.Group();
    knee.position.y = -0.45;
    hip.add(knee);
    const shin = mesh(shinGeo);
    shin.position.y = -0.195;
    knee.add(shin);
    const foot = mesh(footGeo);
    foot.scale.set(1.0, 0.5, 1.8);
    foot.position.set(0, -0.405, 0.055);
    knee.add(foot);
    const ankle = joint(0.058);
    ankle.position.set(0, -0.375, 0);
    knee.add(ankle);
    const toe = mesh(knuckleGeo);
    toe.scale.set(0.85, 0.55, 1.15);
    toe.position.set(0, -0.418, 0.2);
    knee.add(toe);
    return { hip, knee };
  };
  const legLeft = leg(1);
  const legRight = leg(-1);

  root.traverse(object => {
    if (object instanceof THREE.Mesh) {
      object.frustumCulled = true;
      object.castShadow = true;
      object.receiveShadow = true;
    }
  });

  return {
    root,
    tilt,
    body,
    torso,
    head,
    neck,
    armL: left.shoulder,
    armR: right.shoulder,
    elbowL: left.elbow,
    elbowR: right.elbow,
    legL: legLeft.hip,
    legR: legRight.hip,
    kneeL: legLeft.knee,
    kneeR: legRight.knee,
    material,
    geometries,
    dispose() {
      geometries.forEach(geometry => geometry.dispose());
      material.dispose();
    }
  };
}

export type MotionState = 'idle' | 'starting' | 'walking' | 'running' | 'stopping';

export interface Motion {
  state: MotionState;
  /** Stride phase in radians. */
  phase: number;
  /** 0..1 blend between the idle pose and the moving pose. */
  blend: number;
  speed: number;
  /** Seconds of animation time, used for the idle breathing cycle. */
  time: number;
  /** Smoothed lateral lean from turning, -1..1. */
  lean: number;
  /** True while the jump physics has the character off the ground. */
  airborne: boolean;
  /** Smoothed 0..1 blend into the airborne pose. */
  airBlend: number;
  /** 1 on touchdown, decaying to 0: drives the landing squash. */
  landing: number;
}

export function createMotion(): Motion {
  return { state: 'idle', phase: 0, blend: 0, speed: 0, time: 0, lean: 0, airborne: false, airBlend: 0, landing: 0 };
}

function ease(current: number, target: number, rate: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-rate * Math.max(0, Math.min(dt, 0.1))));
}

export interface MotionInput {
  moving: boolean;
  magnitude: number;
  speed: number;
  /** Smoothed yaw rate in radians per second, used for the turn lean. */
  turnRate?: number;
  /** Jump physics state: true while the character is in the air. */
  airborne?: boolean;
}

/**
 * Advances the animation state. Starting and stopping are real blend states, so releasing the stick
 * settles the character instead of freezing a mid-stride pose.
 */
export function stepMotion(motion: Motion, dt: number, input: MotionInput): Motion {
  if (!Number.isFinite(dt) || dt <= 0) return motion;
  const step = Math.max(0, Math.min(dt, 0.1));
  motion.time += step;
  const target = input.moving ? Math.max(0.35, Math.min(1, input.magnitude)) : 0;
  motion.blend = ease(motion.blend, target, input.moving ? 9 : 11, step);
  motion.speed = input.moving ? Math.max(0, input.speed) : 0;

  if (motion.blend < 0.02 && !input.moving) motion.blend = 0;
  if (motion.blend > 0.98 && input.moving) motion.blend = 1;

  if (input.moving) {
    const stride = 0.9 + motion.speed * 0.26;
    motion.phase += (step * motion.speed * Math.PI * 2) / Math.max(0.4, stride);
  } else if (motion.blend === 0) {
    // Settle the feet: pull the phase to the nearest contact pose without spinning the legs.
    const contact = Math.round(motion.phase / Math.PI) * Math.PI;
    motion.phase = ease(motion.phase, contact, 8, step);
  }

  if (!input.moving) motion.state = motion.blend > 0.05 ? 'stopping' : 'idle';
  else if (motion.blend < 0.5) motion.state = 'starting';
  else motion.state = motion.speed > 2.9 ? 'running' : 'walking';

  motion.lean = ease(motion.lean, Math.max(-1, Math.min(1, (input.turnRate ?? 0) * 0.28)), 8, step);

  // Take-off and landing: the air pose blends in quickly, the landing squash decays over ~0.25 s.
  if (input.airborne !== undefined) {
    if (input.airborne && !motion.airborne) motion.landing = 0;
    if (!input.airborne && motion.airborne) motion.landing = 1;
    motion.airborne = input.airborne;
  }
  motion.airBlend = ease(motion.airBlend, motion.airborne ? 1 : 0, motion.airborne ? 14 : 10, step);
  motion.landing = Math.max(0, motion.landing - step * 4);
  return motion;
}

/** Applies the pose. Called once per frame with the current motion state. */
export function posePlayer(rig: PlayerRig, motion: Motion, dt: number): void {
  const moving = motion.blend;
  const run = motion.state === 'running' ? 1 : 0;
  const swingAmplitude = moving * (0.58 + run * 0.26);
  const swing = Math.sin(motion.phase) * swingAmplitude;
  const idleSway = Math.sin(motion.time * 1.4) * 0.02;

  rig.legL.rotation.x = swing + idleSway * 0.2;
  rig.legR.rotation.x = -swing - idleSway * 0.2;
  const kneeBend = Math.max(0, Math.sin(motion.phase + 1.05)) * (0.55 + run * 0.5) * moving + 0.04 * moving;
  const kneeBendOpposite = Math.max(0, Math.sin(motion.phase + 1.05 + Math.PI)) * (0.55 + run * 0.5) * moving + 0.04 * moving;
  rig.kneeL.rotation.x = kneeBend;
  rig.kneeR.rotation.x = kneeBendOpposite;

  rig.armL.rotation.x = -swing * 0.92 + idleSway;
  rig.armR.rotation.x = swing * 0.92 - idleSway;
  rig.armL.rotation.z = 0.08 + moving * 0.02;
  rig.armR.rotation.z = -0.08 - moving * 0.02;
  const elbow = 0.2 + moving * (0.3 + run * 0.25);
  rig.elbowL.rotation.x = -elbow - Math.max(0, swing) * 0.25;
  rig.elbowR.rotation.x = -elbow - Math.max(0, -swing) * 0.25;

  rig.torso.rotation.x = moving * (0.055 + run * 0.05);
  rig.torso.rotation.z = -motion.lean * 0.12;
  rig.head.rotation.x = -moving * (0.04 + run * 0.03) + Math.sin(motion.time * 0.9) * 0.01 * (1 - moving);
  rig.head.rotation.z = motion.lean * 0.05;

  // Two footfalls per stride: only the torso rises and dips, so the soles stay on the ground.
  const air = motion.airBlend;
  if (air > 0.001) {
    const tuck = 0.55 * air;
    rig.legL.rotation.x = rig.legL.rotation.x * (1 - air) + tuck;
    rig.legR.rotation.x = rig.legR.rotation.x * (1 - air) + tuck * 0.75;
    rig.kneeL.rotation.x = rig.kneeL.rotation.x * (1 - air) + 1.05 * air;
    rig.kneeR.rotation.x = rig.kneeR.rotation.x * (1 - air) + 0.85 * air;
    rig.armL.rotation.x = rig.armL.rotation.x * (1 - air) + -2.25 * air;
    rig.armR.rotation.x = rig.armR.rotation.x * (1 - air) + -2.05 * air;
    rig.armL.rotation.z = 0.08 + 0.22 * air;
    rig.armR.rotation.z = -0.08 - 0.22 * air;
    rig.torso.rotation.x = rig.torso.rotation.x * (1 - air) + 0.1 * air;
  }
  const squash = motion.landing;
  rig.torso.scale.y = 1 - 0.06 * squash;
  rig.torso.scale.x = 1 + 0.03 * squash;
  rig.torso.scale.z = 1 + 0.03 * squash;
  // Idle breathing rides on top of the landing squash.
  rig.torso.scale.y *= 1 + Math.sin(motion.time * 1.55) * 0.006 * (1 - moving);
  const crouch = 0.35 * squash;
  rig.kneeL.rotation.x += crouch;
  rig.kneeR.rotation.x += crouch;
  const bob = (0.5 - 0.5 * Math.cos(motion.phase * 2)) * 0.018 * moving;
  rig.torso.position.y = PLAYER_SPEC.hipHeight + 0.3 + bob - 0.05 * squash;
  rig.body.position.y = 0;
  rig.body.rotation.z = 0;
  rig.body.rotation.x = 0;
  void dt;
}

/** Terrain slope alignment, clamped so the character cannot look like it is falling over. */
export function alignToGround(rig: PlayerRig, groundY: number, pitch: number, roll: number, dt: number): void {
  rig.root.position.y = groundY;
  const blend = 1 - Math.exp(-9 * Math.max(0, Math.min(dt, 0.1)));
  rig.tilt.rotation.x += (Math.max(-0.35, Math.min(0.35, pitch)) - rig.tilt.rotation.x) * blend;
  rig.tilt.rotation.z += (Math.max(-0.35, Math.min(0.35, roll)) - rig.tilt.rotation.z) * blend;
}

/** Bounding box of the built model, used by tests and by collision checks. */
export function playerBounds(rig: PlayerRig): { width: number; height: number; depth: number; minY: number; maxY: number } {
  rig.root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(rig.root);
  const size = box.getSize(new THREE.Vector3());
  return { width: size.x, height: size.y, depth: size.z, minY: box.min.y, maxY: box.max.y };
}
