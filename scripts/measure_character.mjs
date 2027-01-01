import * as THREE from 'three';
import { buildCharacter, createAnimator, poseCharacter, stepAnimator, PLAYER_PROFILE_BASE } from '../src/features/character.ts';

const rig = buildCharacter(PLAYER_PROFILE_BASE);
const geometry = rig.mesh.geometry;
const parts = geometry.userData.parts ?? [];
const position = geometry.getAttribute('position');

// Hem vertices: the lowest ring of the torso (the shirt bottom that used to lift in the air).
let torsoMin = Infinity, torsoMax = -Infinity;
for (let i = 0; i < position.count; i += 1) {
  if (parts[i] !== 'torso') continue;
  torsoMin = Math.min(torsoMin, position.getY(i));
  torsoMax = Math.max(torsoMax, position.getY(i));
}
const hem = [];
for (let i = 0; i < position.count; i += 1) {
  if (parts[i] !== 'torso') continue;
  if (position.getY(i) < torsoMin + (torsoMax - torsoMin) * 0.12) hem.push(i);
}

const rest = new Float32Array(hem.length * 3);
const skinned = (index, target) => rig.mesh.applyBoneTransform(index, target);

const sample = (store) => {
  rig.root.updateMatrixWorld(true);
  rig.mesh.skeleton.update();
  const tmp = new THREE.Vector3();
  hem.forEach((index, slot) => {
    tmp.fromBufferAttribute(position, index);
    skinned(index, tmp);
    rig.mesh.localToWorld(tmp);
    store[slot * 3] = tmp.x; store[slot * 3 + 1] = tmp.y; store[slot * 3 + 2] = tmp.z;
  });
};

const animator = createAnimator();
const pose = (intent, steps = 30) => {
  for (let step = 0; step < steps; step += 1) stepAnimator(animator, 1 / 60, intent);
  poseCharacter(rig, animator);
};

pose({ moving: false, speed: 0, magnitude: 0 }, 1);
sample(rest);

const report = [];
const measure = (label, intent) => {
  const current = new Float32Array(hem.length * 3);
  pose(intent, 24);
  sample(current);
  let maxDy = 0, maxTotal = 0;
  for (let i = 0; i < hem.length; i += 1) {
    const dx = current[i * 3] - rest[i * 3];
    const dy = current[i * 3 + 1] - rest[i * 3 + 1];
    const dz = current[i * 3 + 2] - rest[i * 3 + 2];
    maxDy = Math.max(maxDy, Math.abs(dy));
    maxTotal = Math.max(maxTotal, Math.hypot(dx, dy, dz));
  }
  report.push({ pose: label, hemVertices: hem.length, maxHemLiftM: Number(maxDy.toFixed(3)), maxHemDisplacementM: Number(maxTotal.toFixed(3)) });
};

measure('airborne', { moving: true, speed: 4.2, magnitude: 1, airborne: true });
measure('walking', { moving: true, speed: 2.2, magnitude: 1 });
measure('running', { moving: true, speed: 6.5, magnitude: 1 });
measure('sitting', { moving: false, speed: 0, magnitude: 0, sitting: true });
measure('armsRaised', { moving: false, speed: 0, magnitude: 0 });

console.table(report);
const worst = Math.max(...report.map(entry => entry.maxHemLiftM));
console.log(`worst hem lift: ${worst.toFixed(3)} m`);
process.exit(worst > 0.05 ? 1 : 0);
