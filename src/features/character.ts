import * as THREE from 'three';
import type { Quality } from './quality';

/**
 * Batch 19 §1–§7 — the character system.
 *
 * One skinned mesh, one 22-bone skeleton, one animator. The body is generated as a set of tapered
 * tubes and joint spheres in bind space, merged into a single indexed BufferGeometry with per-vertex
 * colours (skin / shirt / trousers / boots / belt), then weighted by distance to the bone segments and
 * normalised to exactly 1.0 with at most four influences. Because neighbouring segments overlap at the
 * joints and share their weights, no pose can open a seam — the old "stack of capsules" problem is gone
 * geometrically, not covered up with extra spheres.
 *
 * Everything here is deterministic and dependency-free, so the whole rig can be built and animated in
 * jsdom for the tests.
 */

/* ------------------------------------------------------------------ profiles */

export interface CharacterProfile {
  /** Total height in metres, sole to crown. */
  height: number;
  shoulderWidth: number;
  bodyDepth: number;
  /** Shoulder to fingertip. */
  armLength: number;
  /** Hip to sole. */
  legLength: number;
  /** Girth multiplier for limbs and torso. */
  build: number;
  /** Extra width around the waist, used for the rounder guide. */
  waist: number;
  /** Forward stoop of the upper spine in radians (keeper leans over the counter). */
  stoop: number;
  /** Scale of the head, independent of body height. */
  headScale: number;
  quality: Quality;
  colours: {
    skin: number;
    shirt: number;
    trousers: number;
    boots: number;
    belt: number;
    cloth: number;
  };
}

export const PLAYER_PROFILE_BASE = {
  height: 1.8,
  shoulderWidth: 0.55,
  bodyDepth: 0.35,
  armLength: 0.7,
  legLength: 0.9,
  build: 1,
  waist: 0,
  stoop: 0,
  headScale: 1,
  colours: {
    skin: 0x8a5a3c,
    shirt: 0x1e9bf5,
    trousers: 0x25415e,
    boots: 0x3b2f26,
    belt: 0x6b4a30,
    cloth: 0xc9b48a
  }
} as const;

/* ------------------------------------------------------------------ skeleton */

export interface BoneDef {
  name: string;
  parent: string | null;
  /** Offset from the parent joint, in metres. */
  position: [number, number, number];
}

export const BONE_NAMES = [
  'root', 'pelvis', 'spine1', 'spine2', 'neck', 'head',
  'clavicleL', 'upperArmL', 'lowerArmL', 'handL',
  'clavicleR', 'upperArmR', 'lowerArmR', 'handR',
  'thighL', 'shinL', 'footL',
  'thighR', 'shinR', 'footR',
  'bag', 'scarf'
] as const;

export type BoneName = (typeof BONE_NAMES)[number];

export interface SkeletonMetrics {
  hipHeight: number;
  shoulderHeight: number;
  neckHeight: number;
  headBase: number;
  headCentre: number;
  /** Skull diameter; the crown is exactly profile.height above the soles. */
  headHeight: number;
  thigh: number;
  shin: number;
  ankle: number;
  upperArm: number;
  lowerArm: number;
  hand: number;
  clavicle: number;
  shoulderX: number;
  hipX: number;
}

export function metricsFor(profile: CharacterProfile): SkeletonMetrics {
  const hipHeight = profile.legLength;
  const thigh = profile.legLength * 0.5;
  const shin = profile.legLength * 0.4667;
  const ankle = Math.max(0.02, profile.legLength - thigh - shin);
  const upperArm = profile.armLength * 0.4571;
  const lowerArm = profile.armLength * 0.4;
  const hand = profile.armLength - upperArm - lowerArm;
  const shoulderHeight = hipHeight + profile.height * 0.3;
  // Batch 22 §2: the head was 0.24 m on a 1.80 m body (7.5 heads tall) — a miniature adult. The neck
  // now takes 1.2 % of the body per segment instead of 3.3 %, which hands 0.31 m to the head (5.8 heads
  // tall) while the crown stays exactly at the profile height.
  const neckHeight = shoulderHeight + profile.height * 0.012;
  const headBase = neckHeight + profile.height * 0.012;
  const headHeight = Math.max(profile.height * 0.12, profile.height - headBase) * profile.headScale;
  return {
    hipHeight,
    shoulderHeight,
    neckHeight,
    headBase,
    headCentre: profile.height - headHeight * 0.5,
    headHeight,
    thigh,
    shin,
    ankle,
    upperArm,
    lowerArm,
    hand,
    clavicle: profile.shoulderWidth * 0.18,
    // The shoulder joint sits inboard by the upper arm radius, so shoulder tip to shoulder tip plus the
    // two arms measures exactly the authored shoulder width.
    // Thicker arms, so the joint moves inboard by the new upper-arm radius; the arm span stays 0.55 m.
    shoulderX: profile.shoulderWidth / 2 - 0.078 * profile.build,
    hipX: profile.legLength * 0.117
  };
}

export function skeletonSpec(profile: CharacterProfile): BoneDef[] {
  const m = metricsFor(profile);
  const armX = m.shoulderX;
  const hipX = m.hipX;
  return [
    { name: 'root', parent: null, position: [0, 0, 0] },
    { name: 'pelvis', parent: 'root', position: [0, m.hipHeight, 0] },
    { name: 'spine1', parent: 'pelvis', position: [0, m.hipHeight * 0.133, 0] },
    { name: 'spine2', parent: 'spine1', position: [0, m.hipHeight * 0.155, 0] },
    // Positions are parent-relative: spine1 and spine2 already lift the chest by 1.288 hip heights.
    { name: 'neck', parent: 'spine2', position: [0, m.shoulderHeight - m.hipHeight * 1.288, 0] },
    { name: 'head', parent: 'neck', position: [0, m.headBase - m.shoulderHeight, 0] },
    { name: 'clavicleL', parent: 'spine2', position: [m.clavicle, m.shoulderHeight - m.hipHeight * 1.288, 0] },
    { name: 'upperArmL', parent: 'clavicleL', position: [armX - m.clavicle, -0.01, 0] },
    { name: 'lowerArmL', parent: 'upperArmL', position: [0, -m.upperArm, 0] },
    { name: 'handL', parent: 'lowerArmL', position: [0, -m.lowerArm, 0] },
    { name: 'clavicleR', parent: 'spine2', position: [-m.clavicle, m.shoulderHeight - m.hipHeight * 1.288, 0] },
    { name: 'upperArmR', parent: 'clavicleR', position: [-(armX - m.clavicle), -0.01, 0] },
    { name: 'lowerArmR', parent: 'upperArmR', position: [0, -m.upperArm, 0] },
    { name: 'handR', parent: 'lowerArmR', position: [0, -m.lowerArm, 0] },
    { name: 'thighL', parent: 'pelvis', position: [hipX, 0, 0] },
    { name: 'shinL', parent: 'thighL', position: [0, -m.thigh, 0] },
    { name: 'footL', parent: 'shinL', position: [0, -m.shin, 0] },
    { name: 'thighR', parent: 'pelvis', position: [-hipX, 0, 0] },
    { name: 'shinR', parent: 'thighR', position: [0, -m.thigh, 0] },
    { name: 'footR', parent: 'shinR', position: [0, -m.shin, 0] },
    { name: 'bag', parent: 'spine1', position: [m.shoulderX * 0.55, 0.02, profile.bodyDepth * 0.36] },
    { name: 'scarf', parent: 'neck', position: [0, 0.02, -profile.bodyDepth * 0.3] }
  ];
}

/* ------------------------------------------------------------------ geometry builder */

class Builder {
  positions: number[] = [];
  normals: number[] = [];
  colours: number[] = [];
  indices: number[] = [];
  /** Batch 20 §4: the body part each vertex belongs to, so skinning can be restricted per region. */
  parts: string[] = [];
  private part = 'torso';

  /** Every vertex pushed after this call is tagged with `name` (see BONE_PART_ALLOW). */
  setPart(name: string): void {
    this.part = name;
  }

  private pushRing(points: THREE.Vector3[], normals: THREE.Vector3[], colour: THREE.Color): number[] {
    const base = this.positions.length / 3;
    for (let i = 0; i < points.length; i += 1) {
      const point = points[i];
      const normal = normals[i];
      this.positions.push(point.x, point.y, point.z);
      this.normals.push(normal.x, normal.y, normal.z);
      this.colours.push(colour.r, colour.g, colour.b);
      this.parts.push(this.part);
    }
    return Array.from({ length: points.length }, (_, index) => base + index);
  }

  /** A tapered tube from `from` to `to`, elliptical in cross-section. */
  tube(from: THREE.Vector3, to: THREE.Vector3, r0: number, r1: number, radial: number, rings: number, colour: THREE.Color, scaleX = 1, scaleZ = 1): void {
    const axis = new THREE.Vector3().subVectors(to, from);
    const length = axis.length();
    if (length < 1e-5) return;
    axis.normalize();
    const reference = Math.abs(axis.y) > 0.92 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0);
    const side = new THREE.Vector3().crossVectors(reference, axis).normalize();
    const up = new THREE.Vector3().crossVectors(axis, side).normalize();
    const rows: number[][] = [];
    for (let row = 0; row <= rings; row += 1) {
      const t = row / rings;
      const centre = new THREE.Vector3().lerpVectors(from, to, t);
      const radius = r0 + (r1 - r0) * t;
      const points: THREE.Vector3[] = [];
      const normals: THREE.Vector3[] = [];
      for (let i = 0; i < radial; i += 1) {
        const angle = (i / radial) * Math.PI * 2;
        const dir = new THREE.Vector3().addScaledVector(side, Math.cos(angle) * scaleX).addScaledVector(up, Math.sin(angle) * scaleZ);
        points.push(centre.clone().addScaledVector(dir, radius));
        normals.push(dir.clone().normalize());
      }
      rows.push(this.pushRing(points, normals, colour));
    }
    for (let row = 0; row < rings; row += 1) {
      for (let i = 0; i < radial; i += 1) {
        const a = rows[row][i];
        const b = rows[row][(i + 1) % radial];
        const c = rows[row + 1][i];
        const d = rows[row + 1][(i + 1) % radial];
        this.indices.push(a, b, c, b, d, c);
      }
    }
    // Caps, so limbs never look hollow when a pose exposes the end.
    const cap = (ring: number[], at: THREE.Vector3, normal: THREE.Vector3): void => {
      const centreIndex = this.positions.length / 3;
      this.positions.push(at.x, at.y, at.z);
      this.normals.push(normal.x, normal.y, normal.z);
      this.colours.push(colour.r, colour.g, colour.b);
      this.parts.push(this.part);
      for (let i = 0; i < radial; i += 1) this.indices.push(centreIndex, ring[i], ring[(i + 1) % radial]);
    };
    cap(rows[0], from.clone(), axis.clone().negate());
    cap(rows[rings], to.clone(), axis.clone());
  }

  /**
   * A true ellipsoid: the point sits at `radius * scale` on each axis, and the normal is the ellipsoid
   * gradient (normalised unit-sphere direction divided by the scale). Torso and skull shapes depend on
   * this, so the scales are geometric, not cosmetic.
   */
  sphere(centre: THREE.Vector3, radius: number, colour: THREE.Color, widthSegments = 12, heightSegments = 8, scaleX = 1, scaleY = 1, scaleZ = 1): void {
    const rows: number[][] = [];
    for (let y = 0; y <= heightSegments; y += 1) {
      const v = y / heightSegments;
      const phi = v * Math.PI;
      const points: THREE.Vector3[] = [];
      const normals: THREE.Vector3[] = [];
      for (let x = 0; x < widthSegments; x += 1) {
        const u = x / widthSegments;
        const theta = u * Math.PI * 2;
        const unit = new THREE.Vector3(Math.sin(phi) * Math.cos(theta), Math.cos(phi), Math.sin(phi) * Math.sin(theta));
        const point = new THREE.Vector3(centre.x + unit.x * radius * scaleX, centre.y + unit.y * radius * scaleY, centre.z + unit.z * radius * scaleZ);
        const normal = new THREE.Vector3(unit.x / scaleX, unit.y / scaleY, unit.z / scaleZ).normalize();
        points.push(point);
        normals.push(normal);
      }
      rows.push(this.pushRing(points, normals, colour));
    }
    for (let y = 0; y < heightSegments; y += 1) {
      for (let x = 0; x < widthSegments; x += 1) {
        const a = rows[y][x];
        const b = rows[y][(x + 1) % widthSegments];
        const c = rows[y + 1][x];
        const d = rows[y + 1][(x + 1) % widthSegments];
        this.indices.push(a, c, b, b, c, d);
      }
    }
  }

  box(centre: THREE.Vector3, size: THREE.Vector3, colour: THREE.Color): void {
    const hx = size.x / 2; const hy = size.y / 2; const hz = size.z / 2;
    const corners: [number, number, number][] = [
      [-hx, -hy, -hz], [hx, -hy, -hz], [hx, hy, -hz], [-hx, hy, -hz],
      [-hx, -hy, hz], [hx, -hy, hz], [hx, hy, hz], [-hx, hy, hz]
    ];
    const faces: [number, number, number, [number, number, number]][] = [
      [0, 1, 2, [0, 0, -1]], [0, 2, 3, [0, 0, -1]],
      [5, 4, 7, [0, 0, 1]], [5, 7, 6, [0, 0, 1]],
      [4, 0, 3, [-1, 0, 0]], [4, 3, 7, [-1, 0, 0]],
      [1, 5, 6, [1, 0, 0]], [1, 6, 2, [1, 0, 0]],
      [3, 2, 6, [0, 1, 0]], [3, 6, 7, [0, 1, 0]],
      [4, 5, 1, [0, -1, 0]], [4, 1, 0, [0, -1, 0]]
    ];
    for (const [a, b, c, normal] of faces) {
      for (const index of [a, b, c]) {
        const corner = corners[index];
        this.positions.push(centre.x + corner[0], centre.y + corner[1], centre.z + corner[2]);
        this.normals.push(normal[0], normal[1], normal[2]);
        this.colours.push(colour.r, colour.g, colour.b);
        this.parts.push(this.part);
      }
      const base = this.positions.length / 3;
      this.indices.push(base - 3, base - 2, base - 1);
    }
  }

  build(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(this.normals, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.colours, 3));
    geometry.setIndex(this.indices);
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    return geometry;
  }
}

const v = (x: number, y: number, z = 0): THREE.Vector3 => new THREE.Vector3(x, y, z);

function paintBody(profile: CharacterProfile, quality: Quality): { geometry: THREE.BufferGeometry; metrics: SkeletonMetrics } {
  const m = metricsFor(profile);
  const builder = new Builder();
  const c = profile.colours;
  const skin = new THREE.Color(c.skin);
  const shirt = new THREE.Color(c.shirt);
  const trousers = new THREE.Color(c.trousers);
  const boots = new THREE.Color(c.boots);
  const belt = new THREE.Color(c.belt);
  const cloth = new THREE.Color(c.cloth);

  const radial = quality === 'high' ? 18 : quality === 'medium' ? 14 : 10;
  const ringCount = quality === 'high' ? 6 : quality === 'medium' ? 4 : 3;
  const girth = profile.build;
  const hipX = m.hipX;
  const torsoBottom = m.hipHeight;
  const torsoTop = m.shoulderHeight;
  const depth = profile.bodyDepth;

  // Batch 21 §1: chunky, stylised, hand-authored body.
  //
  // The previous body was a set of tapered tubes: a shirt with no seam, hands that were blobs and a
  // head with a flat cap. This one is built like a toy figure — a wide head with a real face, a short
  // thick neck, a barrel chest that narrows at the waist, chunky limbs with cuffs and seams, hands with
  // fingers and boots with soles. The skeleton, joint heights and the 1.80 m / 0.55 m envelope are
  // unchanged; the character reads as chunky because of head width, limb thickness and seam shading.
  const headR = m.headHeight * 0.5;
  const hairColour = new THREE.Color(c.cloth).multiplyScalar(0.62).lerp(new THREE.Color(0x3a2a20), 0.4);
  const skinShadow = new THREE.Color(c.skin).multiplyScalar(0.86);
  const shirtShadow = new THREE.Color(c.shirt).multiplyScalar(0.84);
  const trouserShadow = new THREE.Color(c.trousers).multiplyScalar(0.84);
  const bootShadow = new THREE.Color(c.boots).multiplyScalar(0.74);
  const depthScale = depth / 0.35;

  // Hips: wide enough to sit under a chunky chest, with a belt groove above it.
  builder.setPart('hips');
  builder.tube(v(0, torsoBottom - 0.075, 0), v(0, torsoBottom + 0.10, 0), 0.168 * girth, 0.174 * girth, radial, ringCount, trousers, 1.24, depthScale);
  builder.setPart('belt');
  builder.tube(v(0, torsoBottom + 0.10, 0), v(0, torsoBottom + 0.148, 0), 0.178 * girth, 0.170 * girth, radial, 1, belt, 1.22, depthScale);

  // Torso: a barrel chest over a narrower waist, then a shoulder yoke that caps the top.
  builder.setPart('torso');
  builder.tube(v(0, torsoBottom + 0.148, 0), v(0, torsoTop - 0.20, 0), 0.152 * girth, 0.168 * girth, radial, ringCount + 2, shirt, 1.24, depthScale * 1.02);
  builder.tube(v(0, torsoTop - 0.20, 0), v(0, torsoTop - 0.03, 0), 0.168 * girth, 0.158 * girth, radial, 2, shirt, 1.26, depthScale * 1.04);
  builder.sphere(v(0, torsoTop - 0.035, 0), 0.168 * girth, shirt, radial, Math.max(8, ringCount + 1), 1.34, 0.62, depthScale * 1.04);
  // Batch 22 §2: a soft yoke across both shoulders and up to the collar. This is what removes the
  // "cylinder shoulders with separate arms" read — the arm caps now emerge from one rounded mass.
  builder.tube(v(-m.shoulderX * 0.92, torsoTop - 0.02, 0), v(m.shoulderX * 0.92, torsoTop - 0.02, 0), 0.086 * girth, 0.086 * girth, radial, 2, shirt, 1.0, depthScale * 0.96);
  builder.sphere(v(0, torsoTop + 0.005, 0), 0.104 * girth, shirt, radial, Math.max(8, ringCount), 1.18, 0.78, depthScale);
  // Hem seam: a darker band where the shirt ends over the trousers.
  builder.tube(v(0, torsoBottom + 0.140, 0), v(0, torsoBottom + 0.176, 0), 0.156 * girth, 0.156 * girth, radial, 1, shirtShadow, 1.24, depthScale * 1.02);
  // Collar: a short flared band at the throat.
  builder.tube(v(0, torsoTop - 0.01, 0), v(0, torsoTop + 0.052, 0), 0.106 * girth, 0.086 * girth, radial, 2, shirtShadow, 1.24, 1.14);
  // Chest pocket with a flap, so the chest is not a blank surface.
  builder.box(v(0.082, torsoTop - 0.30, 0.128 * depthScale), v(0.086, 0.10, 0.014), shirtShadow);
  builder.box(v(0.082, torsoTop - 0.247, 0.132 * depthScale), v(0.092, 0.026, 0.016), new THREE.Color(c.shirt).multiplyScalar(0.72));

  // Arms: sleeve, cuff, bare forearm, palm with four fingers and a thumb.
  for (const side of [1, -1] as const) {
    builder.setPart(side > 0 ? 'armL' : 'armR');
    const sx = side * m.shoulderX;
    const shoulderY = torsoTop - 0.015;
    builder.sphere(v(sx, shoulderY, 0), 0.078 * girth, shirt, radial, Math.max(8, ringCount), 1.0, 1.0, depthScale);
    builder.tube(v(sx, shoulderY - 0.005, 0), v(sx, shoulderY - m.upperArm * 0.90, 0), 0.076 * girth, 0.066 * girth, radial, ringCount, shirt);
    // Cuff where the sleeve ends.
    builder.tube(v(sx, shoulderY - m.upperArm * 0.90, 0), v(sx, shoulderY - m.upperArm * 0.98, 0), 0.067 * girth, 0.065 * girth, radial, 1, shirtShadow);
    const elbowY = shoulderY - m.upperArm;
    const wristY = elbowY - m.lowerArm;
    builder.tube(v(sx, shoulderY - m.upperArm * 0.96, 0), v(sx, wristY + 0.02, 0), 0.062 * girth, 0.052 * girth, radial, ringCount, skin);
    // Elbow crease, so the arm reads as jointed even when straight.
    builder.sphere(v(sx, elbowY, 0), 0.058 * girth, skinShadow, radial, Math.max(6, ringCount), 1.0, 0.9, 1.0);
    // Wrist and palm.
    builder.sphere(v(sx, wristY, 0), 0.052 * girth, skin, radial, Math.max(6, ringCount));
    // Batch 22 §2: a big mitten palm, so the hands read as hands from three metres instead of as beads.
    builder.box(v(sx, wristY - 0.056, 0.004), v(0.108 * girth, 0.094, 0.076), skin);
    builder.sphere(v(sx, wristY - 0.056, 0.004), 0.054 * girth, skin, radial, Math.max(6, ringCount), 1.04, 0.96, 1.0);
    // Four fingers.
    for (let finger = 0; finger < 4; finger += 1) {
      const fx = sx + (finger - 1.5) * 0.0245 * girth;
      builder.box(v(fx, wristY - 0.112, 0.012), v(0.0205, 0.042, 0.056), skinShadow);
    }
    // Thumb, angled off the palm.
    builder.box(v(sx - side * 0.058 * girth, wristY - 0.062, 0.034), v(0.026, 0.054, 0.036), skin);
  }

  // Legs: thick thigh, knee, calf, trouser cuff and a chunky boot with a sole.
  for (const side of [1, -1] as const) {
    builder.setPart(side > 0 ? 'legL' : 'legR');
    const hx = side * hipX;
    builder.tube(v(hx, torsoBottom + 0.03, 0), v(hx, torsoBottom - m.thigh, 0), 0.126 * girth, 0.102 * girth, radial, ringCount, trousers);
    builder.sphere(v(hx, torsoBottom - m.thigh, 0), 0.104 * girth, trouserShadow, radial, Math.max(6, ringCount), 1.0, 0.92, 1.0);
    builder.tube(v(hx, torsoBottom - m.thigh, 0), v(hx, m.ankle + 0.055, 0), 0.098 * girth, 0.074 * girth, radial, ringCount, trousers);
    builder.tube(v(hx, m.ankle + 0.055, 0), v(hx, m.ankle + 0.085, 0), 0.078 * girth, 0.076 * girth, radial, 1, trouserShadow);
    builder.sphere(v(hx, m.ankle + 0.05, 0), 0.060 * girth, boots, radial, Math.max(6, ringCount));
    // Boot: sole at y = 0 exactly, upper above it, toe cap in front.
    builder.box(v(hx, 0.082, 0.022), v(0.166, 0.146, 0.268), boots);
    builder.box(v(hx, 0.028, 0.030), v(0.176, 0.056, 0.300), bootShadow);
    builder.box(v(hx, 0.112, 0.142), v(0.152, 0.064, 0.080), boots);
  }

  // Neck: short and thick, so the head sits on the body instead of floating.
  builder.setPart('neck');
  builder.tube(v(0, torsoTop + 0.01, 0), v(0, m.headBase + 0.03, 0), 0.092 * girth, 0.082 * girth, radial, 2, skin);

  // Head: wide skull, cheeks, jaw, nose, mouth, eyes with brows, ears.
  builder.setPart('head');
  builder.sphere(v(0, m.headCentre, 0), headR, skin, radial + 6, Math.max(10, ringCount * 2), 1.20, 1.0, 1.04);
  // Cheeks and jaw: the wide, soft lower face that makes the head read as chunky.
  builder.sphere(v(0, m.headCentre - headR * 0.20, headR * 0.34), headR * 0.80, skin, radial, Math.max(8, ringCount + 1), 1.06, 0.78, 0.92);
  builder.sphere(v(0, m.headCentre - headR * 0.52, headR * 0.10), headR * 0.62, skinShadow, radial, Math.max(6, ringCount), 1.02, 0.68, 0.94);
  // Batch 23 §5: the face used to sit *inside* the head sphere — the eye whites, iris, pupil, brows
  // and mouth were all behind the skin surface, so the character read as a blank ball. Every feature
  // now sits on or proud of the skull, with a dark lash bar and a lit catchlight so it reads at 3 m.
  builder.box(v(0, m.headCentre - headR * 0.02, headR * 1.04), v(headR * 0.22, headR * 0.26, headR * 0.22), skin);
  const eyeY = m.headCentre + headR * 0.10;
  const eyeZ = headR * 1.00;
  for (const side of [1, -1] as const) {
    // Eye socket shadow keeps the white from merging with the skin.
    builder.sphere(v(side * headR * 0.38, eyeY, eyeZ - headR * 0.10), headR * 0.25, new THREE.Color(0xe2cdb9), 10, 8, 1.0, 1.1, 0.30);
    // Eye white, iris, pupil. Each is stepped forward so all three are visible from the front.
    builder.sphere(v(side * headR * 0.38, eyeY, eyeZ), headR * 0.215, new THREE.Color(0xfbf7ee), 10, 8, 1.0, 1.18, 0.46);
    builder.sphere(v(side * headR * 0.40, eyeY - headR * 0.01, eyeZ + headR * 0.08), headR * 0.118, new THREE.Color(0x2a5a86), 8, 6, 1.0, 1.0, 0.62);
    builder.sphere(v(side * headR * 0.41, eyeY - headR * 0.01, eyeZ + headR * 0.13), headR * 0.058, new THREE.Color(0x0b0e12), 6, 5, 1.0, 1.0, 0.55);
    builder.sphere(v(side * headR * 0.44, eyeY + headR * 0.045, eyeZ + headR * 0.16), headR * 0.026, new THREE.Color(0xffffff), 6, 5, 1.0, 1.0, 0.5);
    // Upper lash line: a thin dark bar across the top of the eye gives it a defined edge.
    builder.box(v(side * headR * 0.38, eyeY + headR * 0.13, eyeZ + headR * 0.02), v(headR * 0.30, headR * 0.038, headR * 0.10), new THREE.Color(0x2a2320));
    // Brow bar. Lifted so it does not sit on the lash line.
    builder.box(v(side * headR * 0.38, eyeY + headR * 0.28, eyeZ - headR * 0.02), v(headR * 0.32, headR * 0.062, headR * 0.12), hairColour);
    // Ear.
    builder.sphere(v(side * headR * 0.92, m.headCentre - headR * 0.04, 0), headR * 0.20, skin, 8, 6, 0.52, 1.0, 0.82);
  }
  // Mouth line. A soft open smile with a darker inner strip, sitting proud of the chin.
  builder.box(v(0, m.headCentre - headR * 0.36, headR * 0.99), v(headR * 0.30, headR * 0.075, headR * 0.08), new THREE.Color(0x7a433a));
  builder.box(v(0, m.headCentre - headR * 0.36, headR * 1.02), v(headR * 0.20, headR * 0.030, headR * 0.05), new THREE.Color(0xf0a9a0));

  // Hair: a wide cap hugging the skull, a fringe over the brow and a soft tuft on top.
  builder.sphere(v(0, m.headCentre + headR * 0.24, -headR * 0.05), headR * 1.01, hairColour, radial + 2, Math.max(8, ringCount * 2), 1.14, 0.70, 1.03);
  builder.box(v(0, m.headCentre + headR * 0.44, headR * 0.58), v(headR * 1.24, headR * 0.20, headR * 0.34), hairColour);
  builder.sphere(v(0, m.headCentre + headR * 0.58, -headR * 0.12), headR * 0.56, hairColour, radial, Math.max(6, ringCount), 1.05, 0.46, 0.98);
  for (const side of [1, -1] as const) {
    builder.box(v(side * headR * 0.86, m.headCentre + headR * 0.02, headR * 0.10), v(headR * 0.20, headR * 0.42, headR * 0.30), hairColour);
  }

  // Scarf / collar cloth at the throat (NPCs wear it as a coat collar).
  builder.setPart('scarf');
  builder.tube(v(0, m.headBase - 0.03, -0.02), v(0, m.headBase + 0.05, 0.02), 0.084 * girth, 0.076 * girth, radial, 1, cloth, 1.14, 1.0);

  const geometry = builder.build();
  geometry.userData.parts = builder.parts.slice();
  return { geometry, metrics: m };
}

/* ------------------------------------------------------------------ skin weights */

interface Segment { index: number; a: THREE.Vector3; b: THREE.Vector3 }

function boneSegments(spec: BoneDef[]): Segment[] {
  const world = new Map<string, THREE.Vector3>();
  const segments: Segment[] = [];
  for (const def of spec) {
    const parent = def.parent ? world.get(def.parent)!.clone() : new THREE.Vector3();
    const position = parent.clone().add(new THREE.Vector3(...def.position));
    world.set(def.name, position);
    if (def.parent) {
      const from = world.get(def.parent)!.clone();
      segments.push({ index: spec.findIndex(entry => entry.name === def.name), a: from, b: position });
    }
  }
  return segments;
}

const distanceToSegment = (point: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3): number => {
  const ab = new THREE.Vector3().subVectors(b, a);
  const lengthSq = ab.lengthSq();
  if (lengthSq < 1e-9) return point.distanceTo(a);
  const t = Math.max(0, Math.min(1, new THREE.Vector3().subVectors(point, a).dot(ab) / lengthSq));
  return point.distanceTo(a.clone().addScaledVector(ab, t));
};

/**
 * Batch 20 §4 — which bones a body part may be weighted to.
 *
 * Distance alone cannot separate a wide torso from arms that hang beside it (the old solver gave the
 * shirt hem 6× more hand weight than spine weight, so the hem lifted 23 cm in a jump). Restricting each
 * region to its own chain is what makes the shirt stay on the body.
 */
const BONE_PART_ALLOW: Record<string, string[]> = {
  torso: ['pelvis', 'spine1', 'spine2', 'neck', 'clavicleL', 'clavicleR'],
  hips: ['pelvis', 'spine1', 'thighL', 'thighR'],
  belt: ['pelvis', 'spine1'],
  neck: ['neck', 'head', 'spine2'],
  head: ['head', 'neck'],
  armL: ['clavicleL', 'upperArmL', 'lowerArmL', 'handL', 'spine2'],
  armR: ['clavicleR', 'upperArmR', 'lowerArmR', 'handR', 'spine2'],
  legL: ['pelvis', 'thighL', 'shinL', 'footL'],
  legR: ['pelvis', 'thighR', 'shinR', 'footR'],
  scarf: ['scarf', 'neck'],
  bag: ['bag', 'spine1']
};

/** Bone indices a part is allowed to use, or undefined when the part has no restriction. */
export function allowedBonesForPart(part: string, boneNames: string[]): Set<number> | undefined {
  const allowed = BONE_PART_ALLOW[part];
  if (!allowed) return undefined;
  const set = new Set<number>();
  boneNames.forEach((name, index) => { if (allowed.includes(name)) set.add(index); });
  return set.size ? set : undefined;
}

/** Up to four influences, 1 / d^4 falloff, normalised to exactly 1. Exported for the weight tests. */
export function skinWeightsFor(
  point: THREE.Vector3,
  segments: Segment[],
  maxInfluences = 4,
  allowed?: Set<number>
): { indices: number[]; weights: number[] } {
  const candidates = allowed ? segments.filter(segment => allowed.has(segment.index)) : segments;
  const pool = candidates.length ? candidates : segments;
  const scored = pool
    .map(segment => ({ index: segment.index, distance: distanceToSegment(point, segment.a, segment.b) }))
    .sort((a, b) => a.distance - b.distance)
    .slice(0, maxInfluences);
  const raw = scored.map(entry => 1 / Math.pow(entry.distance + 0.02, 4));
  const total = raw.reduce((sum, value) => sum + value, 0) || 1;
  return {
    indices: scored.map(entry => entry.index),
    weights: raw.map(value => value / total)
  };
}

/* ------------------------------------------------------------------ rig */

export interface CharacterRig {
  root: THREE.Group;
  body: THREE.Group;
  mesh: THREE.SkinnedMesh;
  skeleton: THREE.Skeleton;
  bones: Record<string, THREE.Bone>;
  torso: THREE.Object3D;
  head: THREE.Object3D;
  handL: THREE.Object3D;
  handR: THREE.Object3D;
  profile: CharacterProfile;
  metrics: SkeletonMetrics;
  material: THREE.MeshPhysicalMaterial;
  geometries: THREE.BufferGeometry[];
  /** Terrain sampler used by the foot IK, supplied by the scene. */
  groundSampler?: (x: number, z: number) => number;
  dispose(): void;
}

export function buildCharacter(profile: CharacterProfile): CharacterRig {
  const { geometry, metrics } = paintBody(profile, profile.quality);
  const spec = skeletonSpec(profile);
  const bones: Record<string, THREE.Bone> = {};
  const boneList: THREE.Bone[] = [];
  let rootBone: THREE.Bone | undefined;
  for (const def of spec) {
    const bone = new THREE.Bone();
    bone.name = def.name;
    bone.position.set(def.position[0], def.position[1], def.position[2]);
    if (def.parent) bones[def.parent].add(bone);
    else rootBone = bone;
    bones[def.name] = bone;
    boneList.push(bone);
  }
  // Skeleton bone order must match the indices written into skinIndex.
  const ordered = spec.map(def => bones[def.name]);
  const skeleton = new THREE.Skeleton(ordered);

  const segments = boneSegments(spec);
  const boneNames = spec.map(def => def.name);
  const parts = (geometry.userData.parts as string[] | undefined) ?? [];
  const allowedByPart = new Map<string, Set<number> | undefined>();
  const position = geometry.getAttribute('position') as THREE.BufferAttribute;
  const indices = new Uint16Array(position.count * 4);
  const weights = new Float32Array(position.count * 4);
  const point = new THREE.Vector3();
  for (let i = 0; i < position.count; i += 1) {
    point.set(position.getX(i), position.getY(i), position.getZ(i));
    const part = parts[i] ?? 'torso';
    if (!allowedByPart.has(part)) allowedByPart.set(part, allowedBonesForPart(part, boneNames));
    const allowed = allowedByPart.get(part);
    const { indices: boneIndices, weights: boneWeights } = skinWeightsFor(point, segments, 4, allowed);
    for (let slot = 0; slot < 4; slot += 1) {
      indices[i * 4 + slot] = boneIndices[slot] ?? 0;
      weights[i * 4 + slot] = boneWeights[slot] ?? 0;
    }
  }
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(indices, 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));

  const material = new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    color: 0xffffff,
    roughness: 0.72,
    metalness: 0.02,
    clearcoat: 0.06,
    clearcoatRoughness: 0.5,
    sheen: 0.25,
    sheenRoughness: 0.7,
    envMapIntensity: 0.9
  });

  const root = new THREE.Group();
  root.name = 'character';
  const body = new THREE.Group();
  body.name = 'character-body';
  root.add(body);
  const mesh = new THREE.SkinnedMesh(geometry, material);
  mesh.name = 'character-skin';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false; // the bounding sphere of a skinned mesh is the bind pose
  body.add(mesh);
  mesh.add(rootBone!);
  mesh.updateMatrixWorld(true);
  mesh.bind(skeleton);

  const rig: CharacterRig = {
    root,
    body,
    mesh,
    skeleton,
    bones,
    torso: bones.spine2,
    head: bones.head,
    handL: bones.handL,
    handR: bones.handR,
    profile,
    metrics,
    material,
    geometries: [geometry],
    dispose() {
      geometry.dispose();
      material.dispose();
      skeleton.dispose();
    }
  };
  return rig;
}

/* ------------------------------------------------------------------ animator */

export type WorkClipName = 'chop' | 'mine' | 'hoe' | 'water' | 'dig' | 'fish' | 'gather' | 'pickup' | 'refuse' | 'wave' | 'cheer';

export interface ClipMarker { at: number; name: 'impact' | 'gather' | 'release' | 'cast' | 'footstep' }

export interface Clip {
  name: WorkClipName;
  duration: number;
  upperBody: boolean;
  markers: ClipMarker[];
  /** Keyframes per bone: [normalised time, x, y, z] in radians. */
  tracks: Partial<Record<BoneName, [number, number, number, number][]>>;
}

const clip = (name: WorkClipName, duration: number, markers: ClipMarker[], tracks: Clip['tracks'], upperBody = true): Clip =>
  ({ name, duration, markers, tracks, upperBody });

export const WORK_CLIPS: Record<WorkClipName, Clip> = {
  chop: clip('chop', 0.46, [{ at: 0.43, name: 'impact' }], {
    spine2: [[0, 0, 0, 0], [0.32, -0.22, 0.12, 0], [0.43, 0.34, 0, 0], [1, 0, 0, 0]],
    upperArmR: [[0, 0, 0, 0], [0.32, -2.3, 0.25, -0.25], [0.43, -0.35, 0, 0.15], [1, 0, 0, 0]],
    lowerArmR: [[0, -0.28, 0, 0], [0.32, -1.55, 0, 0], [0.43, -0.2, 0, 0], [1, -0.28, 0, 0]],
    upperArmL: [[0, 0, 0, 0], [0.32, -1.1, 0, 0.2], [0.43, -0.4, 0, 0], [1, 0, 0, 0]],
    lowerArmL: [[0, -0.3, 0, 0], [0.32, -1.2, 0, 0], [0.43, -0.35, 0, 0], [1, -0.3, 0, 0]],
    neck: [[0, 0, 0, 0], [0.32, -0.08, 0.1, 0], [0.43, 0.1, 0, 0], [1, 0, 0, 0]]
  }),
  mine: clip('mine', 0.52, [{ at: 0.46, name: 'impact' }], {
    spine2: [[0, 0, 0, 0], [0.35, -0.26, -0.1, 0], [0.46, 0.4, 0, 0], [1, 0, 0, 0]],
    upperArmR: [[0, 0, 0, 0], [0.35, -2.45, -0.2, -0.3], [0.46, -0.25, 0, 0.1], [1, 0, 0, 0]],
    lowerArmR: [[0, -0.3, 0, 0], [0.35, -1.7, 0, 0], [0.46, -0.15, 0, 0], [1, -0.3, 0, 0]],
    upperArmL: [[0, 0, 0, 0], [0.35, -1.2, 0, 0.25], [0.46, -0.35, 0, 0], [1, 0, 0, 0]],
    neck: [[0, 0, 0, 0], [0.35, -0.05, -0.08, 0], [0.46, 0.12, 0, 0], [1, 0, 0, 0]]
  }),
  hoe: clip('hoe', 0.62, [{ at: 0.48, name: 'impact' }], {
    spine2: [[0, 0, 0, 0], [0.4, -0.2, 0.1, 0], [0.5, 0.42, 0, 0], [1, 0, 0, 0]],
    upperArmR: [[0, 0, 0, 0], [0.4, -2.1, 0.3, -0.2], [0.5, -0.2, 0, 0.1], [1, 0, 0, 0]],
    lowerArmR: [[0, -0.3, 0, 0], [0.4, -1.4, 0, 0], [0.5, -0.25, 0, 0], [1, -0.3, 0, 0]],
    upperArmL: [[0, 0, 0, 0], [0.4, -1.4, 0, 0.2], [0.5, -0.5, 0, 0], [1, 0, 0, 0]],
    thighL: [[0, 0, 0, 0], [0.5, -0.25, 0, 0], [1, 0, 0, 0]],
    shinL: [[0, 0, 0, 0], [0.5, 0.35, 0, 0], [1, 0, 0, 0]]
  }),
  water: clip('water', 1.1, [{ at: 0.35, name: 'release' }], {
    spine2: [[0, 0, 0, 0], [0.3, 0.12, 0.05, 0], [0.85, 0.12, 0.05, 0], [1, 0, 0, 0]],
    upperArmR: [[0, 0, 0, 0], [0.3, -1.5, 0, 0.1], [0.85, -1.45, 0, 0.1], [1, 0, 0, 0]],
    lowerArmR: [[0, -0.3, 0, 0], [0.3, -0.9, 0, 0], [0.85, -0.95, 0, 0], [1, -0.3, 0, 0]],
    upperArmL: [[0, 0, 0, 0], [0.3, -0.7, 0, 0.1], [0.85, -0.7, 0, 0.1], [1, 0, 0, 0]],
    neck: [[0, 0, 0, 0], [0.3, 0.16, 0, 0], [0.85, 0.16, 0, 0], [1, 0, 0, 0]]
  }),
  dig: clip('dig', 0.7, [{ at: 0.54, name: 'impact' }], {
    spine2: [[0, 0, 0, 0], [0.45, 0.35, 0, 0], [0.54, 0.55, 0, 0], [1, 0, 0, 0]],
    upperArmR: [[0, 0, 0, 0], [0.45, -0.6, 0, 0.2], [0.54, -0.1, 0, 0.1], [1, 0, 0, 0]],
    lowerArmR: [[0, -0.3, 0, 0], [0.45, -0.5, 0, 0], [0.54, -0.2, 0, 0], [1, -0.3, 0, 0]],
    upperArmL: [[0, 0, 0, 0], [0.45, -0.5, 0, -0.2], [1, 0, 0, 0]],
    thighL: [[0, 0, 0, 0], [0.45, -0.35, 0, 0], [1, 0, 0, 0]],
    thighR: [[0, 0, 0, 0], [0.45, -0.3, 0, 0], [1, 0, 0, 0]],
    shinL: [[0, 0, 0, 0], [0.45, 0.5, 0, 0], [1, 0, 0, 0]],
    shinR: [[0, 0, 0, 0], [0.45, 0.45, 0, 0], [1, 0, 0, 0]]
  }),
  fish: clip('fish', 0.9, [{ at: 0.6, name: 'cast' }], {
    spine2: [[0, 0, 0, 0], [0.3, -0.18, -0.15, 0], [0.6, 0.15, 0, 0], [1, 0, 0, 0]],
    upperArmR: [[0, 0, 0, 0], [0.3, -2.4, 0.3, -0.3], [0.6, -0.9, 0, 0], [1, 0, 0, 0]],
    lowerArmR: [[0, -0.3, 0, 0], [0.3, -1.8, 0, 0], [0.6, -0.4, 0, 0], [1, -0.3, 0, 0]],
    upperArmL: [[0, 0, 0, 0], [0.3, -0.9, 0, 0.2], [0.6, -0.3, 0, 0], [1, 0, 0, 0]],
    neck: [[0, 0, 0, 0], [0.3, -0.05, -0.12, 0], [1, 0, 0, 0]]
  }),
  gather: clip('gather', 0.5, [{ at: 0.52, name: 'gather' }], {
    spine2: [[0, 0, 0, 0], [0.45, 0.5, 0, 0], [0.6, 0.3, 0, 0], [1, 0, 0, 0]],
    upperArmR: [[0, 0, 0, 0], [0.45, -0.55, 0, 0.15], [0.6, -0.3, 0, 0.1], [1, 0, 0, 0]],
    lowerArmR: [[0, -0.3, 0, 0], [0.45, -0.85, 0, 0], [1, -0.3, 0, 0]],
    thighL: [[0, 0, 0, 0], [0.45, -0.5, 0, 0], [1, 0, 0, 0]],
    thighR: [[0, 0, 0, 0], [0.45, -0.45, 0, 0], [1, 0, 0, 0]],
    shinL: [[0, 0, 0, 0], [0.45, 0.7, 0, 0], [1, 0, 0, 0]],
    shinR: [[0, 0, 0, 0], [0.45, 0.65, 0, 0], [1, 0, 0, 0]]
  }),
  pickup: clip('pickup', 0.45, [{ at: 0.55, name: 'gather' }], {
    spine2: [[0, 0, 0, 0], [0.5, 0.55, 0, 0], [1, 0, 0, 0]],
    upperArmR: [[0, 0, 0, 0], [0.5, -0.7, 0, 0.1], [1, 0, 0, 0]],
    lowerArmR: [[0, -0.3, 0, 0], [0.5, -0.9, 0, 0], [1, -0.3, 0, 0]]
  }),
  refuse: clip('refuse', 0.5, [], {
    spine2: [[0, 0, 0, 0], [0.25, -0.06, 0, 0.02], [0.6, 0, 0, 0], [1, 0, 0, 0]],
    upperArmR: [[0, 0, 0, 0], [0.25, -0.5, 0, -0.45], [0.6, -0.35, 0, -0.2], [1, 0, 0, 0]],
    lowerArmR: [[0, -0.3, 0, 0], [0.25, -1.1, 0, 0], [0.6, -0.5, 0, 0], [1, -0.3, 0, 0]],
    neck: [[0, 0, 0, 0], [0.25, 0, 0.18, 0], [0.6, 0, -0.18, 0], [1, 0, 0, 0]]
  }),
  wave: clip('wave', 1.1, [], {
    upperArmR: [[0, 0, 0, 0], [0.2, -2.6, 0, -0.5], [0.8, -2.55, 0, -0.45], [1, 0, 0, 0]],
    lowerArmR: [[0, -0.3, 0, 0], [0.35, -0.5, 0, 0], [0.5, -1.4, 0, 0], [0.65, -0.45, 0, 0], [0.85, -1.3, 0, 0], [1, -0.3, 0, 0]],
    neck: [[0, 0, 0, 0], [0.3, 0.12, 0, 0], [1, 0, 0, 0]]
  }),
  cheer: clip('cheer', 1.4, [], {
    upperArmR: [[0, 0, 0, 0], [0.2, -2.9, 0, -0.35], [0.75, -2.85, 0, -0.3], [1, 0, 0, 0]],
    upperArmL: [[0, 0, 0, 0], [0.2, -2.9, 0, 0.35], [0.75, -2.85, 0, 0.3], [1, 0, 0, 0]],
    lowerArmR: [[0, -0.3, 0, 0], [0.2, -0.35, 0, 0], [1, -0.3, 0, 0]],
    lowerArmL: [[0, -0.3, 0, 0], [0.2, -0.35, 0, 0], [1, -0.3, 0, 0]],
    spine2: [[0, 0, 0, 0], [0.2, -0.12, 0, 0], [0.5, 0.06, 0, 0], [1, 0, 0, 0]]
  })
};

export interface Animator {
  time: number;
  walkPhase: number;
  /** 0..1 idle-to-move blend. */
  locomotion: number;
  run: number;
  airborne: boolean;
  airBlend: number;
  landing: number;
  lean: number;
  /** Active work clip and its normalised playhead. */
  clip?: { name: WorkClipName; startedAt: number };
  clipTime: number;
  sitting: boolean;
  sitBlend: number;
  look: { yaw: number; pitch: number; strength: number };
  breathing: number;
  /** Emitted this update, in order. Consumed by the scene each frame. */
  events: { name: ClipMarker['name']; clip: WorkClipName }[];
}

export function createAnimator(): Animator {
  return {
    time: 0,
    walkPhase: 0,
    locomotion: 0,
    run: 0,
    airborne: false,
    airBlend: 0,
    landing: 0,
    lean: 0,
    clipTime: 0,
    sitting: false,
    sitBlend: 0,
    look: { yaw: 0, pitch: 0, strength: 0 },
    breathing: 0,
    events: []
  };
}

export interface AnimatorIntent {
  moving: boolean;
  speed: number;
  magnitude: number;
  turnRate?: number;
  airborne?: boolean;
  sitting?: boolean;
  look?: { yaw: number; pitch: number; strength: number };
}

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const damp = (current: number, target: number, rate: number, dt: number): number => current + (target - current) * (1 - Math.exp(-rate * Math.max(0, Math.min(dt, 0.1))));

export function stepAnimator(animator: Animator, dt: number, intent: AnimatorIntent): Animator {
  if (!Number.isFinite(dt) || dt <= 0) return animator;
  const step = Math.min(dt, 0.1);
  animator.time += step;
  animator.events = [];

  animator.locomotion = damp(animator.locomotion, intent.moving ? clamp(intent.magnitude, 0.3, 1) : 0, intent.moving ? 9 : 11, step);
  if (animator.locomotion < 0.02 && !intent.moving) animator.locomotion = 0;
  if (animator.locomotion > 0.98 && intent.moving) animator.locomotion = 1;
  animator.run = damp(animator.run, intent.speed > 2.9 ? 1 : 0, 6, step);

  // Stride length is derived from the leg length so the feet travel at ground speed: 0.45 m of stride
  // per half cycle at walking pace, growing to 0.62 m at a jog.
  const stride = (0.9 + animator.run * 0.35) * 1.0;
  const speed = Math.max(0, intent.speed);
  if (intent.moving && speed > 0.01) animator.walkPhase += (step * speed * Math.PI * 2) / Math.max(0.35, stride);
  else animator.walkPhase = damp(animator.walkPhase, Math.round(animator.walkPhase / Math.PI) * Math.PI, 8, step);

  animator.lean = damp(animator.lean, clamp((intent.turnRate ?? 0) * 0.25, -1, 1), 8, step);
  if (intent.airborne !== undefined) {
    if (!intent.airborne && animator.airborne) animator.landing = 1;
    animator.airborne = intent.airborne;
  }
  animator.airBlend = damp(animator.airBlend, animator.airborne ? 1 : 0, animator.airborne ? 14 : 10, step);
  animator.landing = Math.max(0, animator.landing - step * 4);

  animator.sitBlend = damp(animator.sitBlend, intent.sitting ? 1 : 0, 7, step);
  animator.sitting = animator.sitBlend > 0.5;

  const look = intent.look ?? { yaw: 0, pitch: 0, strength: 0 };
  animator.look.yaw = damp(animator.look.yaw, clamp(look.yaw, -1.1, 1.1), 6, step);
  animator.look.pitch = damp(animator.look.pitch, clamp(look.pitch, -0.4, 0.4), 6, step);
  animator.look.strength = damp(animator.look.strength, clamp(look.strength, 0, 1), 6, step);

  // Breathing runs on its own clock so it survives every state change.
  animator.breathing = Math.sin(animator.time * 1.55);

  if (animator.clip) {
    const definition = WORK_CLIPS[animator.clip.name];
    const previous = animator.clipTime;
    animator.clipTime = (animator.time - animator.clip.startedAt) / definition.duration;
    for (const marker of definition.markers) {
      if (previous < marker.at && animator.clipTime >= marker.at) animator.events.push({ name: marker.name, clip: animator.clip.name });
    }
    if (animator.clipTime >= 1) {
      animator.clip = undefined;
      animator.clipTime = 0;
    }
  }
  return animator;
}

export function playClip(animator: Animator, name: WorkClipName): void {
  animator.clip = { name, startedAt: animator.time };
  animator.clipTime = 0;
}

/* ------------------------------------------------------------------ posing */

const poseAccumulator: Partial<Record<BoneName, [number, number, number]>> = {};

function accumulate(bone: BoneName, x: number, y: number, z: number, weight = 1): void {
  if (weight <= 0.0001) return;
  const current = poseAccumulator[bone] ?? [0, 0, 0];
  current[0] += x * weight;
  current[1] += y * weight;
  current[2] += z * weight;
  poseAccumulator[bone] = current;
}

function sampleTrack(track: [number, number, number, number][], t: number): [number, number, number] {
  if (t <= track[0][0]) return [track[0][1], track[0][2], track[0][3]];
  for (let i = 1; i < track.length; i += 1) {
    if (t <= track[i][0]) {
      const [t0, x0, y0, z0] = track[i - 1];
      const [t1, x1, y1, z1] = track[i];
      const span = Math.max(1e-5, t1 - t0);
      const k = clamp((t - t0) / span, 0, 1);
      const smooth = k * k * (3 - 2 * k);
      return [lerp(x0, x1, smooth), lerp(y0, y1, smooth), lerp(z0, z1, smooth)];
    }
  }
  const last = track[track.length - 1];
  return [last[1], last[2], last[3]];
}

/**
 * Applies the animator to the rig. Layers, in order: sitting override, locomotion, work clip (upper
 * body only), airborne blend, then additive breathing/look-at/lean, then foot IK in the scene.
 */
export function poseCharacter(rig: CharacterRig, animator: Animator): void {
  for (const name of BONE_NAMES) poseAccumulator[name] = [0, 0, 0];
  const move = animator.locomotion;
  const run = animator.run;
  const phase = animator.walkPhase;
  const swing = Math.sin(phase);
  const air = animator.airBlend;
  const sit = animator.sitBlend;

  // ---- locomotion (walk blended toward jog by `run`)
  const legAmplitude = (0.48 + run * 0.18) * move;
  accumulate('thighL', -swing * legAmplitude, 0, 0);
  accumulate('thighR', swing * legAmplitude, 0, 0);
  accumulate('shinL', Math.max(0, Math.sin(phase + 2.4)) * (0.85 + run * 0.5) * move, 0, 0);
  accumulate('shinR', Math.max(0, Math.sin(phase + 2.4 + Math.PI)) * (0.85 + run * 0.5) * move, 0, 0);
  accumulate('footL', -Math.sin(phase + 0.6) * 0.22 * move, 0, 0);
  accumulate('footR', -Math.sin(phase + 0.6 + Math.PI) * 0.22 * move, 0, 0);

  const armAmplitude = (0.42 + run * 0.2) * move;
  accumulate('upperArmL', swing * armAmplitude, 0, 0.07 + move * 0.02);
  accumulate('upperArmR', -swing * armAmplitude, 0, -0.07 - move * 0.02);
  accumulate('lowerArmL', -(0.22 + move * 0.3 + run * 0.25) - Math.max(0, -swing) * 0.2 * move, 0, 0);
  accumulate('lowerArmR', -(0.22 + move * 0.3 + run * 0.25) - Math.max(0, swing) * 0.2 * move, 0, 0);

  accumulate('spine1', move * 0.04, 0, 0);
  accumulate('spine2', move * (0.05 + run * 0.06), 0, -animator.lean * 0.1);
  accumulate('neck', -move * (0.04 + run * 0.04), 0, animator.lean * 0.05);

  // Idle: weight shift, breathing, and a little life in the arms.
  const idle = 1 - move;
  const idleSway = Math.sin(animator.time * 1.1) * idle;
  accumulate('pelvis', 0, 0, idleSway * 0.03);
  accumulate('spine1', 0, idleSway * 0.02, 0);
  accumulate('upperArmL', idle * (0.04 + Math.sin(animator.time * 1.2) * 0.02), 0, idle * 0.05);
  accumulate('upperArmR', idle * (0.04 + Math.sin(animator.time * 1.2 + 0.6) * 0.02), 0, -idle * 0.05);
  accumulate('thighL', 0, 0, idleSway * 0.01);
  accumulate('thighR', 0, 0, idleSway * 0.01);

  // ---- airborne: launch/air/land, replacing the leg work so the pose reads as a jump
  if (air > 0.001) {
    const tuck = 0.55 * air;
    accumulate('thighL', -tuck, 0, 0, air);
    accumulate('thighR', -tuck * 0.85, 0, 0, air);
    accumulate('shinL', 1.0 * air, 0, 0, air);
    accumulate('shinR', 0.85 * air, 0, 0, air);
    accumulate('upperArmL', -1.1 * air, 0, 0.25 * air, air);
    accumulate('upperArmR', -1.05 * air, 0, -0.25 * air, air);
    accumulate('spine2', 0.08 * air, 0, 0, air);
  }
  if (animator.landing > 0) {
    const squash = animator.landing;
    accumulate('thighL', -0.5 * squash, 0, 0, squash);
    accumulate('thighR', -0.5 * squash, 0, 0, squash);
    accumulate('shinL', 0.85 * squash, 0, 0, squash);
    accumulate('shinR', 0.85 * squash, 0, 0, squash);
    accumulate('spine2', 0.16 * squash, 0, 0, squash);
    accumulate('upperArmL', -0.3 * squash, 0, 0.1 * squash, squash);
    accumulate('upperArmR', -0.3 * squash, 0, -0.1 * squash, squash);
  }

  // ---- work clip, upper body by default (legs keep walking, which is what makes it look deliberate)
  if (animator.clip) {
    const definition = WORK_CLIPS[animator.clip.name];
    const t = clamp(animator.clipTime, 0, 1);
    for (const [bone, track] of Object.entries(definition.tracks) as [BoneName, [number, number, number, number][]][]) {
      if (!track || track.length === 0) continue;
      const [x, y, z] = sampleTrack(track, t);
      accumulate(bone, x, y, z, 1 - air * 0.6);
    }
  }

  // ---- sitting: hips settle onto the seat, thighs horizontal, shins vertical
  if (sit > 0.001) {
    accumulate('thighL', -1.35 * sit, 0, 0.12 * sit, sit);
    accumulate('thighR', -1.35 * sit, 0, -0.12 * sit, sit);
    accumulate('shinL', 1.3 * sit, 0, 0, sit);
    accumulate('shinR', 1.3 * sit, 0, 0, sit);
    accumulate('footL', 0.3 * sit, 0, 0, sit);
    accumulate('footR', 0.3 * sit, 0, 0, sit);
    accumulate('spine2', 0.06 * sit, 0, 0, sit);
    accumulate('upperArmL', -0.45 * sit, 0, 0.12 * sit, sit);
    accumulate('upperArmR', -0.45 * sit, 0, -0.12 * sit, sit);
    accumulate('lowerArmL', -0.5 * sit, 0, 0, sit);
    accumulate('lowerArmR', -0.5 * sit, 0, 0, sit);
  }

  // ---- additive breathing and look-at
  const breath = animator.breathing * (0.006 + 0.004 * (1 - move));
  accumulate('spine2', -breath * 0.6, 0, 0);
  accumulate('spine1', breath * 0.4, 0, 0);
  accumulate('neck', animator.look.pitch * 0.35 * animator.look.strength, animator.look.yaw * 0.45 * animator.look.strength, 0);
  accumulate('head', animator.look.pitch * 0.45 * animator.look.strength, animator.look.yaw * 0.55 * animator.look.strength, 0);

  // ---- write to bones
  for (const name of BONE_NAMES) {
    const bone = rig.bones[name];
    if (!bone) continue;
    const [x, y, z] = poseAccumulator[name] ?? [0, 0, 0];
    bone.rotation.set(x, y, z);
  }
  // Profile stoop is a permanent part of the body, not an animation: NPCs keep their posture.
  if (rig.profile.stoop) {
    rig.bones.spine1.rotation.x += rig.profile.stoop;
    rig.bones.spine2.rotation.x += rig.profile.stoop * 0.4;
    rig.bones.neck.rotation.x -= rig.profile.stoop * 0.9;
  }
  rig.root.updateMatrixWorld(true);
}

/* ------------------------------------------------------------------ foot IK */

const footOffsets: Record<'L' | 'R', THREE.Vector3> = {
  L: new THREE.Vector3(),
  R: new THREE.Vector3()
};

/**
 * Two-bone IK: the ankle is pulled to the terrain under it, then the knee is bent so the shin reaches.
 * Closed form, no solver iteration, skipped while airborne or sitting (the pose owns the legs then).
 */
export function applyFootIK(rig: CharacterRig, animator: Animator, centreY: number, failed = false): void {
  if (animator.airBlend > 0.5 || animator.sitBlend > 0.5) return;
  const m = rig.metrics;
  const root = rig.root;
  const up = new THREE.Vector3(0, 1, 0);
  const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(root.quaternion);
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(root.quaternion);

  for (const side of ['L', 'R'] as const) {
    const thigh = rig.bones[`thigh${side}`];
    const shin = rig.bones[`shin${side}`];
    const foot = rig.bones[`foot${side}`];
    if (!thigh || !shin || !foot) continue;
    const hipWorld = thigh.getWorldPosition(new THREE.Vector3());
    const ankleWorld = foot.getWorldPosition(new THREE.Vector3());
    const ankleHeight = m.ankle;
    // Where should the ankle be? Straight down from the hip, at the ground height under that point.
    const sampleX = ankleWorld.x;
    const sampleZ = ankleWorld.z;
    const ground = rig.groundSampler ? rig.groundSampler(sampleX, sampleZ) : centreY;
    const target = new THREE.Vector3(hipWorld.x, ground + ankleHeight, hipWorld.z);
    // Keep the target inside the leg's reach so the knee never locks or hyperextends.
    const toTarget = target.clone().sub(hipWorld);
    const distance = toTarget.length();
    const reach = m.thigh + m.shin - 0.004;
    if (failed || !Number.isFinite(distance) || distance < 1e-4) continue;
    if (distance > reach) toTarget.setLength(reach);
    const d = Math.min(reach, toTarget.length());
    const hipAngle = Math.acos(clamp((m.thigh * m.thigh + d * d - m.shin * m.shin) / (2 * m.thigh * d), -1, 1));
    const direction = toTarget.clone().normalize();
    // Bend the knee forward: rotate the thigh direction away from the target about the character's right.
    const axis = new THREE.Vector3().crossVectors(direction, forward).normalize();
    if (axis.lengthSq() < 1e-6) axis.copy(right).normalize();
    const thighDirection = direction.clone().applyAxisAngle(axis, hipAngle);
    const kneeWorld = hipWorld.clone().addScaledVector(thighDirection, m.thigh);
    const shinDirection = target.clone().sub(kneeWorld).normalize();

    // Convert world directions to the parent's local space and rotate the rest pose (-Y) onto them.
    const pelvisQuaternion = thigh.parent ? thigh.parent.getWorldQuaternion(new THREE.Quaternion()) : new THREE.Quaternion();
    const thighWorldQuaternion = new THREE.Quaternion().setFromUnitVectors(up.clone().negate(), thighDirection);
    thigh.quaternion.copy(pelvisQuaternion.invert().multiply(thighWorldQuaternion));
    thigh.updateMatrixWorld(true);
    const shinParentQuaternion = shin.parent ? shin.parent.getWorldQuaternion(new THREE.Quaternion()) : new THREE.Quaternion();
    const shinWorldQuaternion = new THREE.Quaternion().setFromUnitVectors(up.clone().negate(), shinDirection);
    shin.quaternion.copy(shinParentQuaternion.invert().multiply(shinWorldQuaternion));
    // Level the foot with the ground it stands on.
    const footParentQuaternion = foot.parent ? foot.parent.getWorldQuaternion(new THREE.Quaternion()) : new THREE.Quaternion();
    const footWorldQuaternion = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), forward.clone());
    foot.quaternion.copy(footParentQuaternion.invert().multiply(footWorldQuaternion));
    foot.updateMatrixWorld(true);
    footOffsets[side].set(sampleX, ground, sampleZ);
  }
  rig.root.updateMatrixWorld(true);
}

export function footPositions(rig: CharacterRig): { L: THREE.Vector3; R: THREE.Vector3 } {
  return {
    L: rig.bones.footL.getWorldPosition(new THREE.Vector3()),
    R: rig.bones.footR.getWorldPosition(new THREE.Vector3())
  };
}
