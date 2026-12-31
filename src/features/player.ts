import * as THREE from 'three';
import type { Quality } from './quality';
import {
  PLAYER_PROFILE_BASE,
  applyFootIK,
  buildCharacter,
  createAnimator,
  playClip,
  poseCharacter,
  stepAnimator,
  type Animator,
  type CharacterProfile,
  type CharacterRig,
  type WorkClipName
} from './character';

/**
 * Batch 19 §1–§3 — the player.
 *
 * The old rig (separate meshes per limb, rotated at joint groups) is replaced by the skinned character
 * in `character.ts`: one mesh, one 22-bone skeleton, analytic weights. This module keeps the public
 * surface the rest of the game already uses — `PLAYER_SPEC`, `PlayerRig`, `buildPlayer`, `Motion`,
 * `stepMotion`, `posePlayer`, `alignToGround`, `playerBounds` — so the camera, controller, NPCs, work
 * hooks and every existing call site keep working unchanged.
 */

export const PLAYER_SPEC = {
  height: PLAYER_PROFILE_BASE.height,
  shoulderWidth: PLAYER_PROFILE_BASE.shoulderWidth,
  bodyDepth: PLAYER_PROFILE_BASE.bodyDepth,
  headHeight: 0.25,
  headWidth: 0.24,
  headDepth: 0.22,
  armLength: PLAYER_PROFILE_BASE.armLength,
  legLength: PLAYER_PROFILE_BASE.legLength,
  hipHeight: PLAYER_PROFILE_BASE.legLength,
  shoulderHeight: 1.44,
  neckHeight: 0.05,
  headCenter: 1.675,
  color: PLAYER_PROFILE_BASE.colours.shirt,
  radius: 0.3
} as const;

export interface PlayerRig {
  root: THREE.Group;
  /** Slope-alignment group between the root and the body. */
  tilt: THREE.Group;
  body: THREE.Group;
  torso: THREE.Object3D;
  head: THREE.Object3D;
  handL: THREE.Object3D;
  handR: THREE.Object3D;
  material: THREE.MeshPhysicalMaterial;
  geometries: THREE.BufferGeometry[];
  /** The skinned character underneath (skeleton, bones, mesh). */
  character: CharacterRig;
  animator: Animator;
  profile: CharacterProfile;
  /** Start a one-shot work clip (chop, mine, wave, …). Safe to call repeatedly. */
  playClip(name: WorkClipName): void;
  /** Point the head/neck at a world position, or clear with null. */
  lookAt(target: THREE.Vector3 | null): void;
  /** Terrain height sampler used by the foot IK. */
  setGroundSampler(sampler: ((x: number, z: number) => number) | undefined): void;
  dispose(): void;
}

export function buildPlayer(quality: Quality = 'medium', override?: CharacterProfile): PlayerRig {
  const profile: CharacterProfile = { ...(override ?? PLAYER_PROFILE_BASE), quality, colours: { ...(override ?? PLAYER_PROFILE_BASE).colours } };
  const character = buildCharacter(profile);
  const animator = createAnimator();

  const root = new THREE.Group();
  root.name = 'player';
  const tilt = new THREE.Group();
  tilt.name = 'player-tilt';
  root.add(tilt);
  tilt.add(character.body);
  character.root = root;

  // Hand anchors keep the old local rotation so equipped tools sit in the palm exactly as before.
  const anchor = (bone: THREE.Object3D, side: 'left' | 'right'): THREE.Object3D => {
    const group = new THREE.Group();
    group.name = `hand-${side}`;
    group.position.set(0, 0, 0.02);
    group.rotation.set(Math.PI / 2.35, 0, side === 'right' ? -0.12 : 0.12);
    bone.add(group);
    return group;
  };
  const handL = anchor(character.bones.handL, 'left');
  const handR = anchor(character.bones.handR, 'right');

  // A scarf tip bone with a little cloth on it, so the silhouette breaks when the body turns.
  const scarfTip = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.045, 0.12, 3, 8),
    new THREE.MeshStandardMaterial({ color: profile.colours.cloth, roughness: 0.95 })
  );
  scarfTip.position.set(0, -0.07, 0);
  scarfTip.castShadow = true;
  character.bones.scarf.add(scarfTip);

  const rig: PlayerRig = {
    root,
    tilt,
    body: character.body,
    torso: character.torso,
    head: character.head,
    handL,
    handR,
    material: character.material,
    geometries: [...character.geometries, scarfTip.geometry],
    character,
    animator,
    profile,
    playClip(name: WorkClipName) {
      playClip(animator, name);
    },
    lookAt(target: THREE.Vector3 | null) {
      if (!target) {
        animator.look.strength = 0;
        return;
      }
      const local = root.worldToLocal(target.clone());
      const yaw = Math.atan2(local.x, local.z);
      const flat = Math.hypot(local.x, local.z);
      animator.look.yaw = Math.max(-1.1, Math.min(1.1, yaw));
      animator.look.pitch = Math.max(-0.4, Math.min(0.4, -Math.atan2(local.y - 1.5, Math.max(0.2, flat))));
      animator.look.strength = flat < 6 ? 0.9 : 0.35;
    },
    setGroundSampler(sampler) {
      character.groundSampler = sampler;
    },
    dispose() {
      scarfTip.geometry.dispose();
      (scarfTip.material as THREE.Material).dispose();
      character.dispose();
    }
  };
  return rig;
}

/* ------------------------------------------------------------------ motion */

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
  /** Seated on a bench or a dock. */
  sitting: boolean;
}

export function createMotion(): Motion {
  return { state: 'idle', phase: 0, blend: 0, speed: 0, time: 0, lean: 0, airborne: false, airBlend: 0, landing: 0, sitting: false };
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
  sitting?: boolean;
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
    const contact = Math.round(motion.phase / Math.PI) * Math.PI;
    motion.phase = ease(motion.phase, contact, 8, step);
  }

  if (!input.moving) motion.state = motion.blend > 0.05 ? 'stopping' : 'idle';
  else if (motion.blend < 0.5) motion.state = 'starting';
  else motion.state = motion.speed > 2.9 ? 'running' : 'walking';

  motion.lean = ease(motion.lean, Math.max(-1, Math.min(1, (input.turnRate ?? 0) * 0.28)), 8, step);

  if (input.airborne !== undefined) {
    if (input.airborne && !motion.airborne) motion.landing = 0;
    if (!input.airborne && motion.airborne) motion.landing = 1;
    motion.airborne = input.airborne;
  }
  if (input.sitting !== undefined) motion.sitting = input.sitting;
  motion.airBlend = ease(motion.airBlend, motion.airborne ? 1 : 0, motion.airborne ? 14 : 10, step);
  motion.landing = Math.max(0, motion.landing - step * 4);
  return motion;
}

/** Drives the skinned animator from the motion state. Called once per frame. */
export function posePlayer(rig: PlayerRig, motion: Motion, dt: number): void {
  stepAnimator(rig.animator, dt, {
    moving: motion.blend > 0.02 && !motion.sitting,
    magnitude: motion.blend,
    speed: motion.speed,
    turnRate: motion.lean / 0.28,
    airborne: motion.airborne,
    sitting: motion.sitting
  });
  poseCharacter(rig.character, rig.animator);
  // Keep the legacy motion fields readable, so tests and HUD code that inspect them still work.
  motion.phase = rig.animator.walkPhase;
  motion.airBlend = rig.animator.airBlend;
}

/**
 * Terrain slope alignment plus the foot IK pass that keeps the soles on the ground.
 * `seatDrop` lowers the whole rig when sitting on a bench, so the hips rest on the seat plank.
 */
export function alignToGround(rig: PlayerRig, groundY: number, pitch: number, roll: number, dt: number, seatDrop = 0): void {
  rig.root.position.y = groundY + seatDrop;
  const blend = 1 - Math.exp(-9 * Math.max(0, Math.min(dt, 0.1)));
  rig.tilt.rotation.x += (Math.max(-0.35, Math.min(0.35, pitch)) - rig.tilt.rotation.x) * blend;
  rig.tilt.rotation.z += (Math.max(-0.35, Math.min(0.35, roll)) - rig.tilt.rotation.z) * blend;
  rig.root.updateMatrixWorld(true);
  // Foot IK is meaningless while seated (or airborne); the pose owns the legs then.
  applyFootIK(rig.character, rig.animator, groundY + seatDrop);
}

/** Bounding box of the built model, used by tests and by collision checks. */
export function playerBounds(rig: PlayerRig): { width: number; height: number; depth: number; minY: number; maxY: number } {
  const geometry = rig.character.geometries[0];
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const box = (geometry.boundingBox ?? new THREE.Box3()).clone();
  box.min.y += rig.root.position.y;
  box.max.y += rig.root.position.y;
  const size = box.getSize(new THREE.Vector3());
  return { width: size.x, height: size.y, depth: size.z, minY: box.min.y, maxY: box.max.y };
}
