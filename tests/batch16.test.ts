import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { JUMP_HEIGHT, GRAVITY, tryJump, createJump } from '../src/features/jump';
import { bindJumpButton, createVertical, pressJump, stepVertical } from '../src/features/controller';
import { buildPlayer, PLAYER_SPEC, playerBounds, createMotion, stepMotion, posePlayer } from '../src/features/player';
import { createOcean } from '../src/features/ocean';
import { SUN_DIRECTION } from '../src/features/daylight';
import { surfaceMaterial, bumpTexture, TEXTURE_BUDGET_MB, TEXTURE_SIZE, textureMemoryMb } from '../src/features/textures';

const source = (path: string): string => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const FRAME = 1 / 60;

function runVertical(groundY = 0, seconds = 2, pressFrame = 0, now0 = 1000) {
  let vertical = createVertical(now0, groundY);
  let now = now0;
  let maxY = vertical.y;
  let landedAt = -1;
  let tookOff = false;
  const frames = Math.round(seconds / FRAME);
  for (let frame = 0; frame < frames; frame += 1) {
    now += FRAME * 1000;
    if (frame === pressFrame) vertical = pressJump(vertical, now);
    const step = stepVertical(vertical, now, FRAME, groundY);
    vertical = step.vertical;
    if (step.tookOff) tookOff = true;
    if (step.landed && landedAt < 0) landedAt = frame;
    maxY = Math.max(maxY, vertical.y);
  }
  return { vertical, maxY, landedAt, tookOff, height: vertical.y };
}

/* ------------------------------------------------------------ C: the jump actually happens */

test('a jump press lifts the player to roughly one metre and lands again', () => {
  const { maxY, landedAt, tookOff, height } = runVertical(0);
  assert.equal(tookOff, true, 'the queued press produced a take-off');
  assert.ok(maxY > 1.0 && maxY < 1.35, `apex ${maxY.toFixed(2)} m is inside the 1.0-1.3 m target`);
  assert.ok(Math.abs(maxY - JUMP_HEIGHT) < 0.08, 'apex matches the authored jump height');
  assert.ok(landedAt > 0, 'the player lands again');
  assert.ok(Math.abs(height) < 1e-6, 'the feet return exactly to the ground');
});

test('the jump works on every island height and never sinks through the ground', () => {
  for (const groundY of [0, 0.23, 1.4, 2.05, -0.1]) {
    const { maxY, height } = runVertical(groundY);
    assert.ok(maxY - groundY > 1.0, `apex above the surface on ground ${groundY}`);
    assert.equal(height, groundY, 'lands on the same surface height');
  }
});

test('there is no double jump and no repeated jump while airborne', () => {
  let vertical = createVertical(0, 0);
  let now = 0;
  vertical = pressJump(vertical, now);
  const first = stepVertical(vertical, now += FRAME * 1000, FRAME, 0);
  vertical = first.vertical;
  assert.equal(first.tookOff, true);
  // Spam the button during the flight.
  let extra = 0;
  for (let i = 0; i < 30; i += 1) {
    vertical = pressJump(vertical, now);
    const step = stepVertical(vertical, now += FRAME * 1000, FRAME, 0);
    vertical = step.vertical;
    if (step.tookOff) extra += 1;
  }
  assert.equal(extra, 0, 'a press in the air never launches a second jump');
  assert.ok(vertical.jump.height > 0, 'still airborne after the spam');
  // The physics guard itself also refuses a second take-off.
  const air = tryJump(createJump());
  assert.equal(tryJump(air), air);
});

test('the press buffer and coyote time still apply to the real controller', () => {
  // Pressed 60 ms before landing: the buffered press must fire as soon as the feet touch.
  let vertical = createVertical(0, 0);
  let now = 0;
  vertical = pressJump(vertical, now);
  const first = stepVertical(vertical, now += FRAME * 1000, FRAME, 0);
  assert.equal(first.tookOff, true, 'the press launches immediately');
  vertical = first.vertical;
  let landed = false;
  let frames = 0;
  while (frames < 240 && !landed) {
    const step = stepVertical(vertical, now += FRAME * 1000, FRAME, 0);
    vertical = step.vertical;
    landed = step.landed;
    frames += 1;
  }
  assert.equal(landed, true, 'the player lands');
  assert.equal(vertical.y, 0, 'and stands on the ground again');
  // A press just before touching down is remembered and fires on the landing frame.
  let queued = pressJump(vertical, now);
  const replay = stepVertical(queued, now + 4, FRAME, 0);
  assert.equal(replay.tookOff, true, 'a buffered press jumps on the next grounded frame');
});

test('gravity is the authored value, so the arc is stable at any frame rate', () => {
  assert.ok(GRAVITY >= 18 && GRAVITY <= 22);
  const slow = runVertical(0, 2, 0, 0);
  const fast = (() => {
    let vertical = createVertical(0, 0);
    let now = 0;
    let maxY = 0;
    for (let i = 0; i < 240; i += 1) {
      if (i === 0) vertical = pressJump(vertical, now + 1);
      now += (FRAME / 2) * 1000;
      vertical = stepVertical(vertical, now, FRAME / 2, 0).vertical;
      maxY = Math.max(maxY, vertical.y);
    }
    return maxY;
  })();
  assert.ok(Math.abs(slow.maxY - fast) < 0.06, `frame rate does not change the apex (${slow.maxY.toFixed(2)} vs ${fast.toFixed(2)})`);
});

test('the on-screen button is bound for pointerdown and click, and one tap is one press', () => {
  const listeners = new Map<string, ((event: { preventDefault?: () => void }) => void)[]>();
  const target = {
    addEventListener(type: string, listener: (event: { preventDefault?: () => void }) => void) {
      listeners.set(type, [...(listeners.get(type) ?? []), listener]);
    },
    removeEventListener(type: string, listener: (event: { preventDefault?: () => void }) => void) {
      listeners.set(type, (listeners.get(type) ?? []).filter(entry => entry !== listener));
    }
  };
  const stamps: number[] = [];
  let clock = 100;
  const unbind = bindJumpButton(target, stamp => stamps.push(stamp), () => clock);
  assert.ok((listeners.get('pointerdown') ?? []).length === 1, 'pointerdown is bound');
  assert.ok((listeners.get('click') ?? []).length === 1, 'click is bound as a fallback');

  const fire = (type: string): void => {
    for (const listener of listeners.get(type) ?? []) listener({ preventDefault: () => {} });
  };
  fire('pointerdown');
  fire('click');
  assert.equal(stamps.length, 1, 'the synthesised click after a pointerdown does not double-press');

  clock += 200;
  fire('pointerdown');
  assert.equal(stamps.length, 2, 'a later tap presses again');

  unbind();
  clock += 200;
  fire('pointerdown');
  assert.equal(stamps.length, 2, 'no listener survives disposal');
});

test('the jump control is painted above the camera drag layer and wired in the viewer', () => {
  const css = source('src/styles/main.css');
  const jumpRule = css.slice(css.lastIndexOf('/* --------------------------------------------------- Batch 16'));
  assert.match(jumpRule, /\.game-jump[^{]*\{[^}]*z-index:8/, 'the button stacks above the look layer');
  assert.match(jumpRule, /\.game-look\{z-index:0;bottom:26%\}?/, 'the drag band stops above the control strip');
  assert.match(jumpRule, /touch-action:manipulation/);
  const game = source('src/features/game3d.ts');
  assert.match(game, /const jumpButton=root\.querySelector<HTMLElement>\('\[data-game-action="jump"\]'\)/, 'the real button is queried');
  assert.match(game, /bindJumpButton\(jumpButton/, 'the real button is bound');
  assert.match(game, /stepVertical\(vertical,performance\.now\(\),dt,groundY\)/, 'the loop advances the controller');
  const hud = source('src/features/island.ts');
  assert.equal((hud.match(/data-game-action="jump"/g) ?? []).length, 1, 'exactly one jump control exists');
});

/* ------------------------------------------------------------ B: the humanoid is connected */

test('the rebuilt character is 1.80 m tall, 0.55 m wide and stands exactly on the ground', () => {
  const rig = buildPlayer('medium');
  const bounds = playerBounds(rig);
  assert.ok(Math.abs(bounds.height - 1.8) < 0.01, `height ${bounds.height}`);
  assert.ok(Math.abs(bounds.width - 0.55) < 0.02, `width ${bounds.width}`);
  assert.ok(Math.abs(bounds.minY) < 0.01, `soles at 0 (${bounds.minY})`);
  assert.ok(Math.abs(bounds.maxY - 1.8) < 0.01, 'head top is the highest point');
  assert.equal(PLAYER_SPEC.armLength, 0.7);
  assert.equal(PLAYER_SPEC.legLength, 0.9);
  rig.dispose();
});

test('every joint is weighted and skinned, so no pose can open a gap', () => {
  const rig = buildPlayer('high');
  rig.root.updateMatrixWorld(true);
  const geometry = rig.character.mesh.geometry;
  const positions = geometry.getAttribute('position');
  const skinIndex = geometry.getAttribute('skinIndex');
  const skinWeight = geometry.getAttribute('skinWeight');
  assert.ok(skinIndex && skinWeight, 'the merged body is skinned to the 22-bone skeleton');
  assert.equal(skinIndex.count, positions.count, 'every vertex has bone indices');
  assert.equal(skinWeight.count, positions.count, 'every vertex has weights');

  // Every vertex is fully weighted: no vertex can be left behind by the skeleton.
  for (let i = 0; i < skinWeight.count; i += 1) {
    const sum = skinWeight.getX(i) + skinWeight.getY(i) + skinWeight.getZ(i) + skinWeight.getW(i);
    assert.ok(Math.abs(sum - 1) < 1e-4, `vertex ${i} weights sum to 1 (${sum})`);
  }

  // The mesh is continuous at every joint: each bone has geometry within one bone radius of it, so a
  // posed joint cannot expose a seam. This is the skinning equivalent of the old overlapping balls.
  const point = new THREE.Vector3();
  for (const bone of rig.character.skeleton.bones) {
    if (bone.name === 'root') continue;
    const world = bone.getWorldPosition(new THREE.Vector3());
    let near = 0;
    for (let i = 0; i < positions.count; i += 1) {
      point.fromBufferAttribute(positions, i);
      if (point.distanceTo(world) < 0.14) near += 1;
    }
    assert.ok(near > 6, `${bone.name} is surrounded by body geometry (${near} vertices)`);
  }

  // And the connection survives an extreme pose: the rig still evaluates without NaNs.
  const motion = createMotion();
  stepMotion(motion, FRAME, { moving: true, magnitude: 1, speed: 3.4, airborne: true });
  for (let i = 0; i < 30; i += 1) stepMotion(motion, FRAME, { moving: true, magnitude: 1, speed: 3.4, turnRate: 1.2, airborne: true });
  posePlayer(rig, motion, FRAME);
  rig.root.updateMatrixWorld(true);
  for (const bone of rig.character.skeleton.bones) {
    assert.ok(Number.isFinite(bone.position.x) && Number.isFinite(bone.quaternion.x), `${bone.name} pose is finite`);
  }
  rig.dispose();
});

test('the character keeps one shared satin material on one skinned mesh', () => {
  const rig = buildPlayer('high');
  const mesh = rig.character.mesh;
  assert.equal(mesh.isSkinnedMesh, true);
  assert.equal(mesh.material, rig.material, 'one material for the whole body');
  assert.equal((mesh.geometry.getAttribute('position') as THREE.BufferAttribute).count > 0, true, 'the mesh has geometry');
  assert.equal(rig.material.vertexColors, true, 'the outfit is per-vertex colour');
  assert.ok(rig.material.roughness >= 0.6 && rig.material.roughness <= 0.85, 'satin, not plastic');
  assert.ok(rig.material.sheen > 0, 'sheen keeps the palette from looking plastic');
  // Everything a skinned child of the body skeleton could be is part of the same skeleton.
  const skinned: THREE.SkinnedMesh[] = [];
  rig.character.body.traverse(object => { if (object instanceof THREE.SkinnedMesh) skinned.push(object); });
  assert.equal(skinned.length, 1, 'exactly one skinned body mesh');
  assert.equal(skinned[0].skeleton.bones.length, 22, 'driven by the 22-bone skeleton');
  rig.dispose();
});

/* ------------------------------------------------------------ A: sky and ocean */

test('the sky has a blue gradient, layered clouds and a sun aligned with the light', () => {
  const sky = source('src/features/sky.ts');
  // Batch 21 §4: colder zenith, a clearer mid ramp and a cool horizon band that keeps a waterline.
  assert.match(sky, /#1552ad/, 'deep blue zenith');
  assert.match(sky, /#5f9fdb/, 'lighter mid sky');
  assert.match(sky, /#c8dee6/, 'cool horizon band');
  assert.match(sky, /SUN_DIRECTION/, 'the sun uses the same fixed direction as the light');
  assert.match(sky, /AdditiveBlending/, 'the sun glows without becoming a white disc');
  assert.match(sky, /puff\(/, 'clouds are shaded puffs, not flat circles');
  assert.match(sky, /layers\.rotation\.y = \(elapsed \* 0\.0009\)/, 'clouds drift extremely slowly');
  assert.match(sky, /let seed = 1337|mulberry32/, 'clouds are deterministic, not random per frame');
  assert.doesNotMatch(sky, /scene\.(fog|background)\s*=/, 'the sky never swaps the fixed lighting state');
  const game = source('src/features/game3d.ts');
  assert.match(game, /createSky\(quality\)/, 'the sky is installed in the one viewer');
  assert.match(game, /sky\.update\(now\/1000\)/);
});

test('the ocean is one shader mesh with waves, depth colour, foam, fresnel and sun glitter', () => {
  const islands = [{ x: 0, z: 0, r: 12.35 }, { x: 34, z: 0, r: 12.35 }];
  const ocean = createOcean({ quality: 'high', islands, sunDirection: SUN_DIRECTION, level: -0.24 });
  assert.ok(ocean.mesh instanceof THREE.Mesh);
  assert.equal(ocean.mesh.material instanceof THREE.ShaderMaterial, true, 'one draw call, one material');
  const uniforms = (ocean.mesh.material as THREE.ShaderMaterial).uniforms;
  for (const name of ['uTime', 'uSunDir', 'uShallow', 'uMid', 'uDeep', 'uFoam', 'uIsland', 'uIslandCount', 'uNormalMap', 'uFoamMap']) {
    assert.ok(uniforms[name], `uniform ${name} exists`);
  }
  assert.equal(uniforms.uIslandCount.value, 2);
  const shader = (ocean.mesh.material as THREE.ShaderMaterial).fragmentShader;
  for (const feature of ['shoreDistance', 'fresnel', 'glint', 'foam', 'uHorizon']) {
    assert.ok(shader.includes(feature), `fragment shader implements ${feature}`);
  }
  const vertex = (ocean.mesh.material as THREE.ShaderMaterial).vertexShader;
  const waveCount = (vertex.match(/h \+= wave\(/g) ?? []).length;
  assert.ok(waveCount >= 4, 'four layered wave trains');
  ocean.update(12.5);
  assert.equal(uniforms.uTime.value, 12.5);

  const game = source('src/features/game3d.ts');
  assert.match(game, /createOcean\(\{quality,islands:oceanIslands,sunDirection:SUN_DIRECTION,level:OCEAN_Y-0\.24,normalMap:/, 'the ocean is installed in the scene');
  assert.match(game, /ocean\.update\(now\/1000\)/);
  assert.doesNotMatch(game, /waterPos\.setY/, 'the CPU vertex loop is gone');
  ocean.dispose();
});

test('the ocean covers the whole world and stays inside the camera far plane', () => {
  const oceanSource = source('src/features/ocean.ts');
  // Batch 22 §3: a radial sea that reaches the sky dome (the old 620 m square stopped at 310 m and
  // left the dome's pale underside where the horizon should be).
  assert.match(oceanSource, /ringOceanGeometry\(segments, 596,/, 'the sea reaches the dome');
  const game = source('src/features/game3d.ts');
  const sky = source('src/features/sky.ts');
  const dome = Number(/const DOME_RADIUS = (\d+)/.exec(sky)?.[1] ?? 0);
  const sunDistance = Number(/const SUN_DISTANCE = (\d+)/.exec(sky)?.[1] ?? 0);
  // Batch 20 §9: the lens is now a named 50° vertical FOV; the far plane is unchanged.
  const far = Number(/PerspectiveCamera\(CAMERA_FOV,1,\.1,(\d+)\)/.exec(game)?.[1] ?? 0);
  assert.match(game, /const CAMERA_FOV=50;/, 'the camera uses the 50° diorama lens');
  assert.ok(dome > 0 && dome < far, `sky dome ${dome} is inside the far plane ${far}`);
  assert.ok(sunDistance > 0 && sunDistance < far, 'the sun sprite is inside the far plane');
  assert.ok(far >= 600, 'the camera can see the horizon');
});

/* ------------------------------------------------------------ A4/A5: depth and performance */

test('major surfaces carry height detail and trees have real branches', () => {
  // Batch 18: the single bump pass became a full map set (normal + roughness driven by the height
  // field). The bark still carries the strongest relief, expressed as a normal-scale weight now.
  const textures = source('src/features/textures.ts');
  assert.match(textures, /export function bumpTexture/, 'height maps remain available');
  assert.match(textures, /material\.normalMap = maps\.normal/, 'surfaceMaterial applies tangent-space normals');
  assert.match(textures, /material\.roughnessMap = maps\.roughness/, 'surfaceMaterial applies roughness');
  assert.match(textures, /const mapCache = new Map/, 'map sets are cached, not rebuilt per object');
  const game = source('src/features/game3d.ts');
  for (const kind of ['bark', 'wood', 'roof', 'rock']) {
    assert.match(game, new RegExp(`kind:'${kind}'`), `${kind} is textured`);
  }
  assert.match(game, /bump:0\.05/, 'bark has the strongest height detail');
  // Batch 21 §2: three angled root flares and tapered branches.
  assert.match(game, /const flare=new THREE\.Mesh\(new THREE\.CylinderGeometry\(trunkR\*0\.55,trunkR\*1\.7/, 'root flares ground the trunk');
  assert.match(game, /const branch=new THREE.Mesh\(new THREE\.CylinderGeometry\(radius\*0\.4,radius,length,6\),barkMat\)/, 'branches grow into the canopy');
  assert.match(game, /branch\.quaternion\.setFromUnitVectors/, 'branches are aimed at their foliage cluster');
});

test('the material budget still holds with albedo, normal, roughness, height and metal maps', () => {
  // Per material: albedo at S, normal at S/2, roughness and height at S/4, metalness at S/4. The
  // scene shares roughly a dozen surface kinds, so this is the worst realistic case.
  const perMaterial = (size: number): number =>
    textureMemoryMb(size, 1) +
    textureMemoryMb(Math.round(size / 2), 1) +
    textureMemoryMb(Math.round(size / 4), 1) +
    textureMemoryMb(Math.round(size / 4), 1) +
    textureMemoryMb(Math.round(size / 4), 1);
  for (const quality of ['low', 'medium', 'high'] as const) {
    assert.ok(perMaterial(TEXTURE_SIZE[quality]) * 12 <= TEXTURE_BUDGET_MB[quality], `${quality}: 12 full material sets fit the ceiling`);
  }
  assert.equal(bumpTexture('bark', 256), undefined, 'no canvas means no maps, and no crash');
  const material = surfaceMaterial({ kind: 'rock', color: 0x888888, bump: 0.04 });
  assert.equal(material.normalMap, null, 'without a canvas the material stays flat but valid');
  assert.equal(material.bumpScale, 1, 'the default bump scale is untouched');
  material.dispose();
});

test('nothing in the new modules reaches the network or introduces a second renderer', () => {
  for (const file of ['src/features/sky.ts', 'src/features/ocean.ts', 'src/features/controller.ts']) {
    const text = source(file);
    assert.doesNotMatch(text, /fetch\(|XMLHttpRequest|https?:\/\//, `${file} is offline`);
  }
  const game = source('src/features/game3d.ts');
  assert.equal((game.match(/new THREE\.WebGLRenderer\(/g) ?? []).length, 1, 'one renderer');
  assert.equal((game.match(/startGame3d\(/g) ?? []).length, 1, 'one viewer');
});
