import * as THREE from 'three';
import type { Quality } from './quality';
import { texture } from './textures';

// Batch 16 section B: the character is a connected humanoid, not a stack of capsules.
//
// Every limb is built from two merged meshes (upper segment + joint, lower segment + end), and each
// joint sphere is sized so it overlaps both neighbouring segments. Because the overlap is geometric
// and authored once, no pose can open a gap: elbows, knees, shoulders and hips stay sealed while the
// rig animates.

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

const SEGMENTS: Record<Quality, { radial: number; capsule: number; sphere: number }> = {
  low: { radial: 10, capsule: 5, sphere: 10 },
  medium: { radial: 16, capsule: 9, sphere: 14 },
  high: { radial: 24, capsule: 12, sphere: 20 }
};

export interface PlayerRig {
  root: THREE.Group;
  tilt: THREE.Group;
  body: THREE.Group;
  torso: THREE.Mesh;
  head: THREE.Mesh;
  armL: THREE.Group;
  armR: THREE.Group;
  elbowL: THREE.Group;
  elbowR: THREE.Group;
  /** Empty anchors at the end of each forearm, where an equipped tool is held. */
  handL: THREE.Group;
  handR: THREE.Group;
  legL: THREE.Group;
  legR: THREE.Group;
  kneeL: THREE.Group;
  kneeR: THREE.Group;
  material: THREE.MeshPhysicalMaterial;
  geometries: THREE.BufferGeometry[];
  dispose(): void;
}

/** Merge a list of {geometry, matrix} pairs into one non-indexed BufferGeometry. */
function mergeParts(parts: { geometry: THREE.BufferGeometry; matrix: THREE.Matrix4 }[]): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const scratch = new THREE.Vector3();
  const normalMatrix = new THREE.Matrix3();
  for (const part of parts) {
    const geometry = part.geometry.index ? part.geometry.toNonIndexed() : part.geometry.clone();
    geometry.applyMatrix4(part.matrix);
    normalMatrix.getNormalMatrix(part.matrix);
    const position = geometry.attributes.position as THREE.BufferAttribute;
    const normal = geometry.attributes.normal as THREE.BufferAttribute | undefined;
    const uv = geometry.attributes.uv as THREE.BufferAttribute | undefined;
    for (let i = 0; i < position.count; i += 1) {
      positions.push(position.getX(i), position.getY(i), position.getZ(i));
      if (normal) {
        scratch.set(normal.getX(i), normal.getY(i), normal.getZ(i)).applyMatrix3(normalMatrix).normalize();
        normals.push(scratch.x, scratch.y, scratch.z);
      } else {
        normals.push(0, 1, 0);
      }
      if (uv) uvs.push(uv.getX(i), uv.getY(i));
      else uvs.push(0, 0);
    }
    geometry.dispose();
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  merged.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}

const offset = (x: number, y: number, z = 0): THREE.Matrix4 => new THREE.Matrix4().makeTranslation(x, y, z);
const scaled = (x: number, y: number, z: number, translate?: THREE.Matrix4): THREE.Matrix4 => {
  const matrix = new THREE.Matrix4().makeScale(x, y, z);
  return translate ? translate.multiply(matrix) : matrix;
};

/**
 * Height budget: soles 0.00 → hip 0.90 (0.90 legs) → shoulder 1.44 → head base 1.55 → head top 1.80.
 * Arms hang 0.70 from the shoulder, so the fingertips reach 0.74.
 */

/**
 * Batch 17 §4: a tool hangs from the hand, not from the body. The anchor is an empty group at the end
 * of the forearm, so swapping tools only swaps one child and never rebuilds the character.
 */
function handAnchor(elbow: THREE.Group, side: 'left' | 'right'): THREE.Group {
  const anchor = new THREE.Group();
  anchor.name = `hand-${side}`;
  anchor.position.set(0, -0.31, 0.015);
  anchor.rotation.set(Math.PI / 2.35, 0, side === 'right' ? -0.12 : 0.12);
  elbow.add(anchor);
  return anchor;
}
export function buildPlayer(quality: Quality = 'medium'): PlayerRig {
  const segments = SEGMENTS[quality] ?? SEGMENTS.medium;
  const geometries: THREE.BufferGeometry[] = [];
  const material = new THREE.MeshPhysicalMaterial({
    color: PLAYER_SPEC.color,
    roughness: 0.6,
    metalness: 0.02,
    // Satin, not plastic: a soft sheen and a low clearcoat read as moulded resin in sunlight.
    clearcoat: 0.12,
    clearcoatRoughness: 0.45,
    sheen: 0.35,
    sheenRoughness: 0.6,
    sheenColor: new THREE.Color(0xbfe6ff),
    envMapIntensity: 0.95,
    bumpMap: texture('grain', 256, 6) ?? null,
    bumpScale: 0.006
  });

  const mesh = (geometry: THREE.BufferGeometry, name: string): THREE.Mesh => {
    const part = new THREE.Mesh(geometry, material);
    part.name = name;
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

  /* ---------------------------------------------------------------- torso, pelvis, neck */
  // The neck is merged into the torso mesh (no separate cap that could float), so the rig no longer
  // carries an empty placeholder mesh.
  // Authored around the torso's own pivot at y = 1.20, so `posePlayer` can keep scaling it.
  const torsoParts: { geometry: THREE.BufferGeometry; matrix: THREE.Matrix4 }[] = [
    // Chest: 0.55 m across the shoulders, 0.35 m deep, hips to shoulder line.
    { geometry: new THREE.CapsuleGeometry(0.175, 0.25, segments.capsule, segments.radial), matrix: scaled(PLAYER_SPEC.shoulderWidth / 0.35, 1, 1) },
    // Upper chest broadens the silhouette into real shoulders.
    { geometry: new THREE.SphereGeometry(0.15, segments.radial * 2, segments.sphere), matrix: scaled(1.35, 0.85, 1.05, offset(0, 0.19)) },
    // Pelvis: continuous with the chest, overlapping the hip joints.
    { geometry: new THREE.SphereGeometry(0.15, segments.radial * 2, segments.sphere), matrix: scaled(1.3, 0.78, 1.0, offset(0, -0.26)) },
    // Neck stump, sealed into the chest and into the head.
    { geometry: new THREE.CylinderGeometry(0.055, 0.062, 0.16, segments.radial), matrix: offset(0, 0.3) }
  ];
  const torsoGeo = mergeParts(torsoParts);
  torsoParts.forEach(part => part.geometry.dispose());
  geometries.push(torsoGeo);
  const torso = mesh(torsoGeo, 'player-torso');
  torso.position.y = PLAYER_SPEC.hipHeight + 0.3;
  body.add(torso);

  /* ---------------------------------------------------------------- head */
  const headParts: { geometry: THREE.BufferGeometry; matrix: THREE.Matrix4 }[] = [
    { geometry: new THREE.SphereGeometry(0.12, segments.radial * 2, segments.sphere), matrix: scaled(PLAYER_SPEC.headWidth / 0.24, PLAYER_SPEC.headHeight / 0.24, PLAYER_SPEC.headDepth / 0.24) },
    // Crown / hair cap, flattened so the top stays exactly at 1.80 m.
    { geometry: new THREE.SphereGeometry(0.085, segments.radial, segments.sphere - 4), matrix: scaled(1, 0.55, 1, offset(0, 0.075)) },
    // Brow ridge and nose: a readable face from the third-person camera.
    { geometry: new THREE.SphereGeometry(0.055, segments.radial, segments.sphere - 6), matrix: scaled(1.25, 0.5, 0.8, offset(0, 0.035, 0.085)) },
    { geometry: new THREE.SphereGeometry(0.028, segments.radial, segments.sphere - 8), matrix: scaled(0.9, 1.1, 1.4, offset(0, -0.012, 0.115)) },
    // Ears.
    { geometry: new THREE.SphereGeometry(0.03, segments.radial, segments.sphere - 8), matrix: scaled(0.6, 1.1, 0.8, offset(0.1, -0.005, -0.01)) },
    { geometry: new THREE.SphereGeometry(0.03, segments.radial, segments.sphere - 8), matrix: scaled(0.6, 1.1, 0.8, offset(-0.1, -0.005, -0.01)) }
  ];
  const headGeo = mergeParts(headParts);
  headParts.forEach(part => part.geometry.dispose());
  geometries.push(headGeo);
  const head = mesh(headGeo, 'player-head');
  head.position.y = PLAYER_SPEC.headCenter;
  body.add(head);


  /* ---------------------------------------------------------------- arms */
  const shoulderX = PLAYER_SPEC.shoulderWidth / 2 - 0.075;
  const arm = (sign: 1 | -1): { shoulder: THREE.Group; elbow: THREE.Group } => {
    const shoulder = new THREE.Group();
    shoulder.name = sign > 0 ? 'player-shoulder-l' : 'player-shoulder-r';
    shoulder.position.set(sign * shoulderX, PLAYER_SPEC.shoulderHeight, 0);
    body.add(shoulder);

    // Upper segment: shoulder ball + upper arm, overlapping the torso and the elbow.
    const upperParts: { geometry: THREE.BufferGeometry; matrix: THREE.Matrix4 }[] = [
      { geometry: new THREE.SphereGeometry(0.075, segments.radial, segments.sphere - 2), matrix: new THREE.Matrix4() },
      { geometry: new THREE.CapsuleGeometry(0.062, 0.196, segments.capsule, segments.radial), matrix: offset(0, -0.16) },
      // Deltoid blend so the arm meets the chest without a seam.
      { geometry: new THREE.SphereGeometry(0.068, segments.radial, segments.sphere - 4), matrix: scaled(1.05, 1.25, 1.05, offset(0, -0.06)) }
    ];
    const upperGeo = mergeParts(upperParts);
    upperParts.forEach(part => part.geometry.dispose());
    geometries.push(upperGeo);
    shoulder.add(mesh(upperGeo, 'player-upper-arm'));

    const elbow = new THREE.Group();
    elbow.name = sign > 0 ? 'player-elbow-l' : 'player-elbow-r';
    elbow.position.y = -0.32;
    shoulder.add(elbow);

    // Lower segment: elbow ball + forearm + wrist + hand + thumb, all one mesh.
    const lowerParts: { geometry: THREE.BufferGeometry; matrix: THREE.Matrix4 }[] = [
      { geometry: new THREE.SphereGeometry(0.062, segments.radial, segments.sphere - 2), matrix: new THREE.Matrix4() },
      { geometry: new THREE.CapsuleGeometry(0.054, 0.192, segments.capsule, segments.radial), matrix: offset(0, -0.15) },
      { geometry: new THREE.SphereGeometry(0.05, segments.radial, segments.sphere - 4), matrix: offset(0, -0.285) },
      // Palm: flattened, wider than the wrist.
      { geometry: new THREE.SphereGeometry(0.055, segments.radial, segments.sphere - 4), matrix: scaled(0.92, 1.25, 0.55, offset(0, -0.335)) },
      // Thumb and finger ridge give the hand a readable silhouette.
      { geometry: new THREE.CapsuleGeometry(0.018, 0.05, 3, segments.radial - 2), matrix: scaled(1, 1, 1, offset(sign * 0.045, -0.33, 0.028)) },
      { geometry: new THREE.CapsuleGeometry(0.022, 0.055, 3, segments.radial - 2), matrix: scaled(0.9, 1, 1.1, offset(0, -0.385, 0.012)) }
    ];
    const lowerGeo = mergeParts(lowerParts);
    lowerParts.forEach(part => part.geometry.dispose());
    geometries.push(lowerGeo);
    elbow.add(mesh(lowerGeo, 'player-forearm'));
    return { shoulder, elbow };
  };
  const left = arm(1);
  const right = arm(-1);

  /* ---------------------------------------------------------------- legs */
  const leg = (sign: 1 | -1): { hip: THREE.Group; knee: THREE.Group } => {
    const hip = new THREE.Group();
    hip.name = sign > 0 ? 'player-hip-l' : 'player-hip-r';
    hip.position.set(sign * 0.105, PLAYER_SPEC.hipHeight, 0);
    body.add(hip);

    // Upper leg: hip ball + thigh, overlapping the pelvis above and the knee below.
    const upperParts: { geometry: THREE.BufferGeometry; matrix: THREE.Matrix4 }[] = [
      { geometry: new THREE.SphereGeometry(0.086, segments.radial, segments.sphere - 2), matrix: new THREE.Matrix4() },
      { geometry: new THREE.CapsuleGeometry(0.088, 0.274, segments.capsule, segments.radial), matrix: offset(0, -0.225) },
      { geometry: new THREE.SphereGeometry(0.09, segments.radial, segments.sphere - 4), matrix: scaled(1.02, 1.1, 1.02, offset(0, -0.05)) }
    ];
    const upperGeo = mergeParts(upperParts);
    upperParts.forEach(part => part.geometry.dispose());
    geometries.push(upperGeo);
    hip.add(mesh(upperGeo, 'player-thigh'));

    const knee = new THREE.Group();
    knee.name = sign > 0 ? 'player-knee-l' : 'player-knee-r';
    knee.position.y = -0.45;
    hip.add(knee);

    // Lower leg: knee ball + shin + ankle + foot + toe. The sole lands exactly on y = 0.
    const lowerParts: { geometry: THREE.BufferGeometry; matrix: THREE.Matrix4 }[] = [
      { geometry: new THREE.SphereGeometry(0.072, segments.radial, segments.sphere - 2), matrix: new THREE.Matrix4() },
      { geometry: new THREE.CapsuleGeometry(0.068, 0.254, segments.capsule, segments.radial), matrix: offset(0, -0.195) },
      { geometry: new THREE.SphereGeometry(0.062, segments.radial, segments.sphere - 4), matrix: offset(0, -0.355) },
      // Boot: 0.26 m long, 0.11 m wide, flat sole.
      { geometry: new THREE.BoxGeometry(0.11, 0.07, 0.24), matrix: scaled(1, 1, 1, offset(0, -0.415, 0.045)) },
      { geometry: new THREE.SphereGeometry(0.05, segments.radial, segments.sphere - 4), matrix: scaled(1.05, 0.9, 1.2, offset(0, -0.405, 0.16)) }
    ];
    const lowerGeo = mergeParts(lowerParts);
    lowerParts.forEach(part => part.geometry.dispose());
    geometries.push(lowerGeo);
    knee.add(mesh(lowerGeo, 'player-shin'));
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
    armL: left.shoulder,
    armR: right.shoulder,
    elbowL: left.elbow,
    elbowR: right.elbow,
    handL: handAnchor(left.elbow, 'left'),
    handR: handAnchor(right.elbow, 'right'),
    legL: legLeft.hip,
    legR: legRight.hip,
    kneeL: legLeft.knee,
    kneeR: legRight.knee,
    material,
    geometries,
    dispose() {
      geometries.forEach(geometry => geometry.dispose());
      material.bumpMap?.dispose();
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
