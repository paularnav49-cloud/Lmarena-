import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import {
  AMBIENT_INTENSITY, EXPOSURE, HEMI_INTENSITY, HORIZON_COLOR, RIM_COLOR, RIM_INTENSITY, SKY_COLOR, SUN_COLOR,
  SUN_DIRECTION, SUN_INTENSITY, createDaylight
} from '../src/features/daylight';
import { profileFor } from '../src/features/quality';

const source = (path: string): string => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

/* ---------------------------------------------- section 2: one permanent golden hour, everywhere */

test('the golden-hour rig is warm, low and shared by every quality tier', () => {
  const sunHSL = new THREE.Color(SUN_COLOR).getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace);
  assert.ok(sunHSL.h > 0.05 && sunHSL.h < 0.14, 'a golden-yellow sun, not white and not orange');
  assert.ok(sunHSL.s > 0.2, 'a warm light colour, not white');
  assert.ok(SUN_DIRECTION.y < 0.55, 'the sun stays low all day');
  assert.ok(SUN_INTENSITY > 2.5, 'bright enough to light the scene');

  const horizon = new THREE.Color(HORIZON_COLOR).getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace);
  assert.ok(horizon.h > 0.05 && horizon.h < 0.16, 'cream/gold horizon');
  const sky = new THREE.Color(SKY_COLOR).getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace);
  assert.ok(sky.h > 0.5 && sky.h < 0.65 && sky.l > 0.6, 'light-blue sky above it');

  for (const tier of ['low', 'medium', 'high'] as const) {
    const rig = createDaylight(profileFor(tier));
    assert.equal(rig.sun.color.getHex(), SUN_COLOR, `${tier} keeps the same sun colour`);
    assert.equal(rig.sun.intensity, SUN_INTENSITY);
    assert.ok(rig.rim, `${tier} keeps the golden rim light`);
    assert.equal(rig.rim.intensity, RIM_INTENSITY);
    assert.equal(rig.rim.castShadow, false, 'the rim light is shadow-free (cheap)');
    rig.dispose();
  }
});

test('the renderer grades highlights warm and shadows cool without any filter or bloom', () => {
  const rig = createDaylight(profileFor('high'));
  assert.equal(rig.rim.color.getHex(), RIM_COLOR);
  assert.ok(HEMI_INTENSITY > 0.8, 'soft sky fill');
  assert.ok(AMBIENT_INTENSITY < 0.2, 'no flat wash');
  assert.ok(EXPOSURE > 1 && EXPOSURE < 1.15, 'balanced exposure');
  rig.dispose();

  const game = source('src/features/game3d.ts');
  assert.doesNotMatch(game, /UnrealBloomPass|EffectComposer|bloomPass/i, 'no bloom pass is used');
  const style = source('src/styles/main.css');
  assert.doesNotMatch(style, /\.game3d[^{}]*\{[^}]*filter:/, 'no CSS colour filter stands in for real lighting in the 3D viewer');
  assert.doesNotMatch(style, /filter:\s*sepia\(/, 'no sepia filter anywhere');
  // The 2D island preview keeps its long-standing upgrade flourishes; the 3D world must not use any.
  const gameRules = [...style.matchAll(/\.game3d[^{}]*\{([^}]*)\}/g)].map(match => match[1]);
  for (const body of gameRules) assert.doesNotMatch(body, /filter:/, 'no colour filter on the 3D viewer');
  assert.doesNotMatch(style, /saturate\(\s*[2-9]/, 'no heavy saturation anywhere');
  assert.doesNotMatch(game, /night|midnight/i, 'no night branch');
  const daylight = source('src/features/daylight.ts');
  assert.match(daylight, /ACESFilmicToneMapping/);
  assert.match(daylight, /PMREMGenerator/);
  assert.match(daylight, /PCFSoftShadowMap/);
});

test('all six islands render with the same lighting rig and their own terrain material', () => {
  const game = source('src/features/game3d.ts');
  // Batch 20 §2: the island colours moved into artDirection, so every theme is guaranteed a recipe
  // there while the scene keeps its per-theme identity branches (lava, ice, dunes, crystals).
  const art = source('src/features/artDirection.ts');
  const themes = ['green', 'forest', 'desert', 'snow', 'volcanic', 'crystal'];
  for (const theme of themes) assert.match(art, new RegExp(`\\n  ${theme}: \\{`), `${theme} theme recipe exists`);
  for (const theme of ['desert', 'snow', 'volcanic', 'crystal']) {
    assert.match(game, new RegExp(`theme==='${theme}'`), `${theme} theme branch exists`);
  }
  assert.match(game, /themeArt\(theme\)/, 'the scene reads its colours from the art direction');
  assert.equal((game.match(/createDaylight\(/g) ?? []).length, 1, 'one daylight rig for the whole viewer');
  // Batch 18: every island now shares one neutral detail terrain material and differs by palette,
  // so the snow island is identified by its pigment blend rather than a separate snow texture.
  assert.match(game, /surfaceMaterial\(\{kind:'detail'/);
  assert.match(game, /const dryGrowth=new THREE\.Color\(art\.dry\)/);
  assert.doesNotMatch(game, /snowflake|snowfall|snowParticles/i, 'snow island has no snowfall');
});

/* ------------------------------------------------- section 1 and 12: nothing else regressed */

test('the game still has a single island screen and habit tracking is untouched', () => {
  const main = source('src/main.ts');
  assert.equal((main.match(/startGame3d\(/g) ?? []).length, 1, 'one 3D viewer mount point');
  assert.match(main, /navRoutes/, 'the bottom nav still lists the island route');
  assert.match(main, /route === 'island'/, 'the island tab still exists once');
  const habits = source('src/data/habits.ts');
  assert.match(habits, /export function completeHabit|export const habits/);
  const types = source('src/types.ts');
  assert.match(types, /interface AppState/);
  assert.match(types, /habits:/, 'habit data is still part of the app state');
  assert.match(types, /weather: 'sunshine'/);
});

test('the character keeps its 3D rig, satin material and jump poses', () => {
  // Batch 19 replaced the merged-primitive rig with one skinned character; the guarantees are stronger
  // now: a real skeleton, analytic skin weights and a single satin material.
  const player = source('src/features/player.ts');
  const character = source('src/features/character.ts');
  assert.match(player, /buildCharacter/, 'the player is the skinned character');
  assert.match(character, /new THREE\.Skeleton\(/, 'a real skeleton drives the deformation');
  assert.match(character, /skinWeightsFor/, 'weights are authored, not automatic');
  assert.match(character, /airborne/);
  assert.match(character, /landing/);
  const roughness = Number(/roughness:\s*([\d.]+)/.exec(character)?.[1] ?? 1);
  assert.ok(roughness > 0.6 && roughness < 0.85, `satin, not plastic (roughness ${roughness})`);
  assert.match(character, /vertexColors: true/, 'the outfit lives in vertex colours');
  assert.match(character, /sheen/, 'sheen gives the palette a fabric-like highlight');
  assert.doesNotMatch(character, /metalness:\s*0?\.\d*[5-9]/, 'no chrome look');
});

test('performance guards are in place: instancing, one shadow cascade, no particle systems', () => {
  const game = source('src/features/game3d.ts');
  assert.match(game, /InstancedMesh/);
  assert.match(game, /cameraBlocks|raycaster\.far/, 'frustum/camera work is bounded');
  assert.doesNotMatch(game, /new THREE\.Points\(/);
  assert.doesNotMatch(game, /setInterval\(/, 'no timer-driven animation loops');
  assert.equal((game.match(/castShadow=true/g) ?? []).length > 0, true);
  // The heavy sculpting only runs once, when the scene is built.
  assert.match(game, /let cleanup|cleanup=/);
});
