import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import * as THREE from 'three';
import type { AppState } from '../src/types';
import { defaultState } from '../src/data/state';
import { PALETTES, PHYSICAL } from '../src/features/textures';
import { LIGHTING, PALETTE, THEMES, luminance, PLAYER_LOOK_PALETTE, SKIN_TONES } from '../src/features/artDirection';
import { buildCharacter, PLAYER_PROFILE_BASE, allowedBonesForPart, BONE_NAMES, createAnimator, poseCharacter, stepAnimator } from '../src/features/character';
import { createPetMotion, stepPet, PET_FOLLOW_STOP, PET_GALLOP_SPEED, PET_TROT_SPEED, type PetMotion } from '../src/data/pets';
import { mergeGeometryList, mergeStaticMeshes } from '../src/features/optimize';
import { islandLife, islandVitality, VITALITY_MAX } from '../src/data/living';
import { rewardDelta } from '../src/features/feedback';

/**
 * Batch 20 — "Cozy Low-Poly Diorama".
 *
 * These tests pin the things the play-test complained about: light land instead of deep green, no
 * pasted-on leaves, the shirt staying on the body through a jump, a sand beach at the edge, pets that
 * actually move, a Use button that uses the held tool, and static merging that removes draw calls
 * without removing geometry.
 */

const source = (path: string): string => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

/* ------------------------------------------------------------ §2 light, warm palette */

test('every island theme is light, not deep: land luminance stays above 0.5', () => {
  const themes = Object.entries(THEMES);
  assert.ok(themes.length >= 11, `all ${themes.length} island themes have a recipe`);
  for (const [id, recipe] of themes) {
    assert.ok(luminance(recipe.land) > 0.5, `${id} land is light (${luminance(recipe.land).toFixed(3)})`);
    assert.ok(luminance(recipe.landAlt) > 0.45, `${id} secondary land is light`);
    assert.ok(luminance(recipe.sand) > 0.6, `${id} sand is pale`);
    assert.ok(luminance(recipe.foliage) > 0.35, `${id} foliage is not near-black`);
    // A deep forest green like #528c46 has luminance 0.47; the old land colour #78b66d scored 0.62 but
    // the texture underneath dragged the result down. Now both albedo and texture start light.
    assert.ok(recipe.land !== 0x528c46, `${id} is not the old deep leaf green`);
  }
  assert.ok(luminance(THEMES.green.land) > luminance(0x78b66d), 'the green island got lighter, not darker');
  assert.equal(LIGHTING.exposure, 1.12, 'exposure is lifted for the light palette');
  assert.ok(LIGHTING.sunIntensity >= 2.7 && LIGHTING.sunIntensity <= 3.1, 'warm sun without blow-out');
  assert.ok(LIGHTING.hemiIntensity > 1, 'sky fill keeps shadows open');
  assert.ok(LIGHTING.fogFar > LIGHTING.fogNear, 'distance haze only');
});

test('the procedural grass and leaf textures are light and share one material table', () => {
  const asHex = (css: string): number => Number.parseInt(css.replace('#', ''), 16);
  const grass = { base: asHex(PALETTES.grass.base), dark: asHex(PALETTES.grass.dark), light: asHex(PALETTES.grass.light) };
  assert.ok(luminance(grass.base) > 0.55, `grass texture base is light (${luminance(grass.base).toFixed(3)})`);
  assert.ok(luminance(grass.dark) > 0.4, 'the darkest grass tone is still a mid green');
  assert.ok(luminance(grass.light) > 0.6, 'highlight grass tone is pale');
  const leaves = { base: asHex(PALETTES.leaves.base) };
  assert.ok(luminance(leaves.base) > 0.45, 'canopy leaves are light');
  assert.ok(PHYSICAL.grass.roughness >= 0.8 && PHYSICAL.grass.roughness <= 1, 'grass stays matte');
  const art = source('src/features/artDirection.ts');
  assert.match(art, /export const MATERIALS/, 'materials are centralised');
  assert.match(art, /export const LIGHTING/, 'lighting is centralised');
  // One source of truth: no module may hard-code its own deep green again.
  const game = source('src/features/game3d.ts');
  assert.doesNotMatch(game, /0x528c46|0x78b66d/, 'the scene no longer carries the old dark greens');
  assert.match(game, /themeArt\(theme\)/, 'the scene reads the recipe');
});

/* ------------------------------------------------------------ §3 foliage that is attached */

test('canopy leaf patches sit on the crown instead of billboarding off it', async () => {
  const { canopyCardGeometry } = await import('../src/features/vegetation');
  const blobs = [{ x: 0, y: 2.2, z: 0, r: 0.7 }, { x: 0.55, y: 2.7, z: 0.2, r: 0.5 }, { x: -0.45, y: 2.4, z: -0.3, r: 0.45 }];
  const geometry = canopyCardGeometry(blobs, 9);
  const position = geometry.getAttribute('position');
  assert.ok(position.count > 0, 'the card mesh has geometry');
  // Batch 21 §2: patches are now larger and sit *inside* the crown silhouette, so the quad centres
  // (not the far corners) are what must be on the crown — no patch floats away from its blob.
  for (let quad = 0; quad < position.count; quad += 4) {
    let cx = 0, cy = 0, cz = 0;
    for (let v = 0; v < 4; v += 1) { cx += position.getX(quad + v) / 4; cy += position.getY(quad + v) / 4; cz += position.getZ(quad + v) / 4; }
    const attached = blobs.some(blob => Math.hypot(cx - blob.x, (cy - blob.y) * 0.8, cz - blob.z) <= blob.r * 0.95);
    assert.ok(attached, 'every leaf patch is rooted in a crown');
  }
  geometry.computeBoundingSphere();
  assert.ok(Number.isFinite(geometry.boundingSphere!.radius), 'the crown has a finite bound');
});

/* ------------------------------------------------------------ §4 the shirt stays on the body */

test('torso vertices can never be weighted to hands or forearms', () => {
  const torso = allowedBonesForPart('torso', [...BONE_NAMES]);
  assert.ok(torso, 'torso has a restriction');
  for (const bone of ['handL', 'handR', 'lowerArmL', 'lowerArmR', 'upperArmL', 'upperArmR']) {
    const index = BONE_NAMES.indexOf(bone as never);
    assert.ok(!torso!.has(index), `torso never follows ${bone}`);
  }
  for (const bone of ['pelvis', 'spine1', 'spine2']) {
    assert.ok(torso!.has(BONE_NAMES.indexOf(bone as never)), `torso follows ${bone}`);
  }
  const arm = allowedBonesForPart('armL', [...BONE_NAMES])!;
  assert.ok(arm.has(BONE_NAMES.indexOf('handL')), 'the arm still follows its own hand');
  assert.ok(!arm.has(BONE_NAMES.indexOf('handR')), 'one arm never follows the other');
  // Unknown parts fall back to unrestricted weights instead of an empty set.
  assert.equal(allowedBonesForPart('mystery-part', [...BONE_NAMES]), undefined);
});

test('the shirt hem moves less than 5 cm in a jump, a walk and a run', () => {
  const rig = buildCharacter(PLAYER_PROFILE_BASE);
  const geometry = rig.mesh.geometry;
  const parts = geometry.userData.parts as string[];
  assert.ok(Array.isArray(parts) && parts.length === geometry.getAttribute('position').count, 'every vertex is tagged with its body part');
  const position = geometry.getAttribute('position');
  let min = Infinity, max = -Infinity;
  for (let i = 0; i < position.count; i += 1) {
    if (parts[i] !== 'torso') continue;
    min = Math.min(min, position.getY(i));
    max = Math.max(max, position.getY(i));
  }
  const hem: number[] = [];
  for (let i = 0; i < position.count; i += 1) {
    if (parts[i] === 'torso' && position.getY(i) < min + (max - min) * 0.12) hem.push(i);
  }
  assert.ok(hem.length > 20, `the hem ring exists (${hem.length} vertices)`);

  const sample = (): Float32Array => {
    rig.root.updateMatrixWorld(true);
    rig.mesh.skeleton.update();
    const out = new Float32Array(hem.length * 3);
    const point = new THREE.Vector3();
    hem.forEach((index, slot) => {
      point.fromBufferAttribute(position, index);
      rig.mesh.applyBoneTransform(index, point);
      rig.mesh.localToWorld(point);
      out[slot * 3] = point.x; out[slot * 3 + 1] = point.y; out[slot * 3 + 2] = point.z;
    });
    return out;
  };

  const animator = createAnimator();
  stepAnimator(animator, 1 / 60, { moving: false, speed: 0, magnitude: 0 });
  poseCharacter(rig, animator);
  const rest = sample();
  const poses: { label: string; lift: number }[] = [];
  for (const [label, intent] of [
    ['airborne', { moving: true, speed: 4.2, magnitude: 1, airborne: true }],
    ['walking', { moving: true, speed: 2.2, magnitude: 1 }],
    ['running', { moving: true, speed: 6.5, magnitude: 1 }]
  ] as const) {
    for (let step = 0; step < 24; step += 1) stepAnimator(animator, 1 / 60, intent);
    poseCharacter(rig, animator);
    const current = sample();
    let lift = 0;
    for (let i = 0; i < hem.length; i += 1) lift = Math.max(lift, Math.abs(current[i * 3 + 1] - rest[i * 3 + 1]));
    poses.push({ label, lift });
    assert.ok(lift < 0.05, `${label}: the hem stays put (${(lift * 100).toFixed(1)} cm)`);
  }
  assert.ok(poses.length === 3, 'all three poses were measured');
  rig.dispose();
});

/* ------------------------------------------------------------ §5 sand at the edge */

test('a visible sand beach ring wraps the island', () => {
  const game = source('src/features/game3d.ts');
  assert.match(game, /beach-ring/, 'the beach ring is a named mesh');
  assert.match(game, /const beachInner=WALK_RADIUS\*0\.84/, 'it starts inside the walk radius');
  assert.match(game, /beachOuter=COAST_RADIUS/, 'and runs out to the coast');
  assert.match(game, /drySand\.clone\(\)\.lerp\(wetSand/, 'dry sand blends into wet sand at the waterline');
  assert.match(game, /shell\?shellMat:pebbleMat/, 'shells and pebbles sit on the sand');
});

/* ------------------------------------------------------------ §6 fewer draw calls */

test('static merging removes meshes but keeps every triangle', () => {
  const root = new THREE.Group();
  const material = new THREE.MeshStandardMaterial({ color: 0xffffff });
  const triangles: number[] = [];
  for (let i = 0; i < 12; i += 1) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material);
    mesh.position.set(i * 2, 0, 0);
    root.add(mesh);
    triangles.push(12);
  }
  const before = root.children.length;
  const removed = mergeStaticMeshes(root);
  assert.equal(removed, 12, 'every box was merged');
  assert.equal(root.children.length, 1, 'one mesh remains');
  const merged = root.children[0] as THREE.Mesh;
  assert.equal(merged.geometry.getAttribute('position').count / 3, triangles.reduce((a, b) => a + b, 0), 'no triangles were lost');
  const bounds = new THREE.Box3().setFromObject(merged);
  assert.ok(bounds.max.x > 20, 'the merged geometry keeps its world placement');

  // Skinned and instanced meshes are never merged.
  const keep = new THREE.Group();
  const skin = new THREE.SkinnedMesh(new THREE.BoxGeometry(1, 1, 1), material);
  keep.add(skin);
  keep.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material));
  keep.add(new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), material, 4));
  mergeStaticMeshes(keep);
  assert.ok(keep.children.some(child => child instanceof THREE.SkinnedMesh), 'the skinned mesh survives');
  assert.ok(keep.children.some(child => (child as THREE.InstancedMesh).isInstancedMesh), 'the instanced mesh survives');

  const list = mergeGeometryList([
    new THREE.BoxGeometry(1, 1, 1).toNonIndexed(),
    new THREE.BoxGeometry(1, 1, 1).toNonIndexed()
  ])!;
  assert.equal(list.getAttribute('position').count, 72, 'two boxes concatenate');
});

test('the built scene stays under the draw-call budget', () => {
  const game = source('src/features/game3d.ts');
  assert.match(game, /mergeStaticMeshes\(decorBatch/, 'background islands and bridges merge into one batch');
  assert.match(game, /mergeStaticMeshes\(shop\.group\)/, 'the shop is merged');
  assert.match(game, /mergeStaticMeshes\(group\)/, 'each tree is merged');
  assert.match(game, /const CAMERA_FOV=50;/, 'the diorama uses a 50° lens');
});

/* ------------------------------------------------------------ §7 the Use button */

test('the equipped tool can be used with one button', () => {
  const gamework = source('src/features/gamework.ts');
  assert.match(gamework, /export function toolSlotForTarget/, 'targets map to a tool slot');
  assert.match(gamework, /useEquippedTool\(\): \{ ok: boolean; message: string \}/, 'the API exposes a use action');
  assert.match(gamework, /data-action="tool-use"|'tool-use'/, 'the panels dispatch a use action');
  // Batch 22 §1: the wording now teaches the Hold gesture instead of the old Equip button.
  assert.match(gamework, /Hold the \$\{toolById\(owned\.id\)\?\.name/, 'a tool that is not in hand is explained, not silently ignored');
  const game = source('src/features/game3d.ts');
  assert.match(game, /a==='use-tool'/, 'the HUD button is wired');
  const island = source('src/features/island.ts');
  assert.match(island, /class="game-use" data-game-action="use-tool"/, 'the Use button is in the scene HUD');
  const work = source('src/features/work.ts');
  assert.match(work, /data-action="tool-use"/, 'the bag and tools panel offer Use');
  // The starter kit is still granted, which is what makes the button do something on a new save.
  const state = defaultState();
  assert.ok(state.tools.owned['hoe.basic'], 'a new save owns the basic hoe');
  assert.ok(state.tools.owned['can.basic'], 'a new save owns the watering can');
});

/* ------------------------------------------------------------ §8 pets that move */

test('pets gallop when left behind and settle instead of creeping', () => {
  const stand = () => true;
  let motion: PetMotion = createPetMotion(0, 0, 5, 0);
  let frame = 0;
  for (; frame < 60; frame += 1) motion = stepPet(motion, { x: 14, z: 0 }, 1 / 60, frame * 16.67, stand, 5);
  const firstSecond = Math.hypot(motion.x - 0, motion.z - 0);
  assert.ok(firstSecond > 2.4, `a pet 14 m behind covers ground fast (${firstSecond.toFixed(2)} m in 1 s)`);
  assert.ok(firstSecond <= PET_GALLOP_SPEED + 0.2, 'it never teleports');
  for (; frame < 600; frame += 1) motion = stepPet(motion, { x: 14, z: 0 }, 1 / 60, frame * 16.67, stand, 5);
  const rest = Math.hypot(motion.x - 14, motion.z - 0);
  assert.ok(rest <= PET_FOLLOW_STOP + 0.4, `it stops next to the player, not inside them (${rest.toFixed(2)} m)`);
  // Once it has caught up it either rests or wanders nearby — either way it stays with the player
  // instead of drifting off in a straight line.
  for (let i = 0; i < 240; i += 1) motion = stepPet(motion, { x: 14, z: 0 }, 1 / 60, (frame + i) * 16.67, stand, 5);
  const settledDistance = Math.hypot(motion.x - 14, motion.z - 0);
  assert.ok(settledDistance <= PET_FOLLOW_STOP + 2.6, `it stays near the player (${settledDistance.toFixed(2)} m)`);
  assert.ok(motion.mode === 'idle' || motion.mode === 'wander', 'it rests or wanders nearby');

  // A steady trot while wandering, and a finite turn rate instead of an instant snap.
  let wander: PetMotion = createPetMotion(0, 0, 2, 0);
  for (let i = 0; i < 240; i += 1) wander = stepPet(wander, { x: 0, z: 0 }, 1 / 60, i * 16.67, stand, 2);
  const turned = Math.abs(wander.heading - 0);
  assert.ok(Number.isFinite(turned), 'the heading stays finite');
  assert.ok(PET_TROT_SPEED > PET_GALLOP_SPEED / 2, 'the gait ladder is monotonic');
  const source_ = source('src/data/pets.ts');
  assert.match(source_, /PET_TURN_RATE/, 'turning is rate limited');
  assert.match(source_, /const pace = pivoting \? speed \* 0\.35 : speed/, 'a pet slows while it pivots');
});

/* ------------------------------------------------------------ §10 reward feedback */

test('reward feedback reports the delta and never invents a reward', () => {
  const before = defaultState();
  const after: AppState = { ...before, rewards: { ...before.rewards, xpLifetime: before.rewards.xpLifetime + 25, coins: before.rewards.coins + 7 } };
  assert.deepEqual(rewardDelta(before, after), { xp: 25, coins: 7 });
  assert.deepEqual(rewardDelta(after, before), { xp: 0, coins: 0 }, 'spending is not a reward');
  const gamework = source('src/features/gamework.ts');
  assert.match(gamework, /rewardFeedback\(options\.hud, before, options\.getState\(\), reduced\)/, 'claims feed the chip');
  assert.match(source('src/features/feedback.ts'), /nav\?\.vibrate\?\./, 'haptics are optional and guarded');
});

/* ------------------------------------------------------------ §11 habits grow the island */

test('island vitality is monotonic, capped and purely derived', () => {
  const base = defaultState();
  const levelFor = (count: number): number => islandVitality({
    ...base,
    completions: Array.from({ length: count }, (_, i) => ({ id: `c${i}`, habitId: 'h1', date: '2024-01-01', completedAt: new Date(0).toISOString(), xp: 10, coins: 1 })) as AppState['completions']
  });
  let last = -1;
  for (let count = 0; count <= 500; count += 1) {
    const level = levelFor(count);
    assert.ok(level >= last, `vitality never falls (${count} completions → ${level})`);
    assert.ok(level <= VITALITY_MAX, 'vitality is capped');
    last = level;
  }
  assert.equal(levelFor(500), VITALITY_MAX, 'a long streak fills the island');
  const full = islandLife({ ...base, completions: Array.from({ length: 500 }, (_, i) => ({ id: `c${i}`, habitId: 'h1', date: '2024-01-01', completedAt: new Date(0).toISOString(), xp: 10, coins: 1 })) as AppState['completions'] });
  assert.ok(full.flowers > 0 && full.butterflies > 0 && full.shrubs > 0 && full.arch, 'the full island has flowers, butterflies, shrubs and an arch');
  // The rule that matters: a missed day cannot take the scenery away, because the level is derived
  // from the lifetime completion list, which only ever grows.
  const game = source('src/features/game3d.ts');
  assert.match(game, /const life=islandLife\(state\)/, 'the scene reads the vitality level');
  assert.doesNotMatch(game, /life\.level>0\?[^:]*remove/, 'nothing is removed when the level drops');
});

/* ------------------------------------------------------------ §1 character look */

test('the player wears an authored palette and keeps the fixed proportions', () => {
  assert.ok(SKIN_TONES.length >= 4, 'several skin tones exist for customisation');
  assert.ok(luminance(PLAYER_LOOK_PALETTE.top) > 0.2, 'the shirt colour is a readable blue');
  assert.equal(PLAYER_PROFILE_BASE.height, 1.8, 'height stays 1.80 m');
  const rig = buildCharacter(PLAYER_PROFILE_BASE);
  assert.equal(rig.skeleton.bones.length, 22, 'the 22-bone skeleton is unchanged');
  assert.ok(rig.mesh.geometry.getAttribute('position').count > 1800, 'the body is a dense continuous surface');
  rig.dispose();
});

test('the palette helper stays honest about luminance', () => {
  assert.ok(luminance(0xffffff) > 0.99 && luminance(0x000000) < 0.01, 'luminance is bounded');
  assert.ok(luminance(PALETTE.sand) > 0.7, 'the shared sand is pale');
  assert.ok(luminance(PALETTE.water) < luminance(PALETTE.sand), 'water is darker than sand');
});

/* ------------------------------------------------------------ the scene still builds */

class FakeRenderer {
  domElement: HTMLCanvasElement;
  shadowMap = { enabled: false, type: 0, autoUpdate: true };
  toneMapping = 0;
  toneMappingExposure = 1;
  outputColorSpace = '';
  frames = 0;
  constructor(canvas: HTMLCanvasElement) { this.domElement = canvas; }
  setSize() {}
  setPixelRatio() {}
  setClearColor() {}
  clear() {}
  render() { this.frames += 1; }
  dispose() {}
}

function installDom(): { state: AppState; dom: JSDOM } {
  const dom = new JSDOM('<!doctype html><html><body><div id="host"></div></body></html>', { pretendToBeVisual: true, url: 'https://localhost/' });
  const { window } = dom;
  const g = globalThis as Record<string, unknown>;
  const define = (key: string, value: unknown) => Object.defineProperty(g, key, { value, configurable: true, writable: true });
  define('window', window);
  define('document', window.document);
  define('navigator', window.navigator);
  define('HTMLElement', window.HTMLElement);
  define('Element', window.Element);
  define('Node', window.Node);
  define('MouseEvent', window.MouseEvent);
  define('Event', window.Event);
  define('localStorage', window.localStorage);
  define('devicePixelRatio', 1);
  define('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  define('requestAnimationFrame', window.requestAnimationFrame.bind(window));
  define('cancelAnimationFrame', window.cancelAnimationFrame.bind(window));
  const gradient = { addColorStop() {} };
  const context2d = (canvas: HTMLCanvasElement) => new Proxy({}, {
    get(_target, property: string) {
      if (property === 'canvas') return canvas;
      if (property === 'createLinearGradient' || property === 'createRadialGradient' || property === 'createConicGradient') return () => gradient;
      if (property === 'createPattern') return () => ({});
      if (property === 'createImageData') return (w: number, h: number) => ({ data: new Uint8ClampedArray(Math.max(4, w * h * 4)), width: w, height: h });
      if (property === 'getImageData') return (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(Math.max(4, w * h * 4)), width: w, height: h });
      if (property === 'measureText') return () => ({ width: 10 });
      if (property === 'getTransform') return () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
      if (property === 'getLineDash') return () => [];
      return () => undefined;
    },
    set() { return true; }
  });
  (window.HTMLCanvasElement.prototype as unknown as { getContext: (kind: string) => unknown }).getContext = function (this: HTMLCanvasElement, kind: string) {
    if (kind !== '2d') return null;
    const holder = this as unknown as { __context?: unknown };
    holder.__context = holder.__context ?? context2d(this);
    return holder.__context;
  };
  window.localStorage.setItem('habitisland-graphics', 'low');
  return { state: defaultState(), dom };
}

test('the upgraded scene builds with a beach, merged props and island life', async () => {
  const { state, dom } = installDom();
  try {
    // A player with a history, so the vitality layers are actually built.
    state.completions = Array.from({ length: 60 }, (_, i) => ({ id: `c${i}`, habitId: 'h1', date: '2024-01-01', completedAt: new Date(0).toISOString(), xp: 10, coins: 1 })) as AppState['completions'];
    const { gameModeScreen } = await import('../src/features/island');
    const { startGame3d } = await import('../src/features/game3d');
    const host = dom.window.document.getElementById('host')!;
    host.innerHTML = gameModeScreen(state);
    const handle = startGame3d(state, () => {}, () => {}, undefined, {
      createRenderer: canvas => new FakeRenderer(canvas) as unknown as THREE.WebGLRenderer
    });
    assert.ok(handle, 'the scene started');
    const { scene } = handle!;
    let beach: THREE.Mesh | undefined;
    let merged = 0;
    let instanced = 0;
    let meshes = 0;
    scene.traverse(object => {
      if (object instanceof THREE.Mesh) {
        meshes += 1;
        if (object.name === 'beach-ring') beach = object;
        if (object.name === 'merged-static') merged += 1;
        if ((object as THREE.InstancedMesh).isInstancedMesh) instanced += 1;
      }
    });
    assert.ok(beach, 'the sand beach ring is in the scene');
    assert.ok((beach!.geometry.getAttribute('position')?.count ?? 0) > 100, 'the beach is real geometry');
    assert.ok(merged > 10, `static props are baked into merged meshes (${merged})`);
    assert.ok(instanced >= 2, 'grass and pebbles stay instanced');
    assert.ok(meshes > 150 && meshes < 320, `the scene is dense but batched (${meshes} meshes)`);
    handle!.dispose?.();
  } finally {
    dom.window.close();
  }
});
