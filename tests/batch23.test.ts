/**
 * Batch 23 — the art pass.
 *
 * The visual work came from a phone gameplay recording, so these tests pin the *structure* of each
 * fix, not the final pixels: a face that is actually in front of the skull, a pet whose paws touch
 * the ground, a coast that is not a circle, a shop sign that clears the awning, clouds with an edge.
 * The acceptance test that still matters is the next device recording.
 *
 *   1. paths: feathered layers + pebbles, no baked radial stripe;
 *   2. beach: an irregular coast with a wet line and a drifting foam fringe;
 *   3. trees: island-specific crowns;
 *   4. background islands with a coast, hills, trees and a landmark;
 *   5. farm beds: ridges and sunken furrows;
 *   6. lava and ice: a rim around every hazard;
 *   7. shop: hung sign, plank floor, lit keeper, readable goods;
 *   8. face: features stand proud of the head;
 *   9. pets: species ears, eye whites, paws on the ground;
 *  10. drawers: tabs wrap, header sticks;
 *  11. sky: clouds with edges;
 *  12. sea: foam with gaps, restrained glints;
 *  13. personal space for the guide and keeper;
 *  14. flowers, hotbar size, version.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = (path: string): string => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

/* ------------------------------------------------------------ §1 paths */

test('paths are feathered ribbons with pebbles, not a baked radial stripe', () => {
  const game = source('src/features/game3d.ts');
  assert.match(game, /pathBase/i, 'paths take their colour from the island');
  assert.match(game, /scale:\s*1\.34/, 'an outer feathered layer');
  assert.match(game, /scale:\s*1\.1/, 'a middle layer');
  assert.match(game, /polygonOffsetFactor:\s*-2/, 'paths do not z-fight the ground');
  assert.match(game, /pebble/i, 'pebbles along the edges');
  assert.doesNotMatch(game, /pathAngle\(a\)\s*&&[^;]*dirt\.lerp/, 'no square-on dirt band is baked in');
});

/* ------------------------------------------------------------ §2 beach */

test('the coast is irregular, with a wet line and a drifting foam fringe', () => {
  const game = source('src/features/game3d.ts');
  assert.match(game, /beachOuterAt/, 'the outer beach radius varies with the angle');
  assert.match(game, /beachInnerAt/, 'the inner beach radius breathes too');
  assert.match(game, /0\.815/, 'the beach starts inside the walking radius');
  assert.match(game, /beachRings|rings:\s*11|const rings=11/i, 'enough rings to shade the wet sand');
  assert.match(game, /coast-foam/, 'a foam ring follows the coast');
  assert.match(game, /foamMap\.offset\.x/, 'the foam drifts');
  assert.match(game, /shoreWidth/, 'the grass-to-sand line wobbles');
});

/* ------------------------------------------------------------ §3 trees */

test('trees carry an island-specific crown', () => {
  const game = source('src/features/game3d.ts');
  for (const builder of ['buildConifer', 'buildPalm', 'buildScorched', 'buildCrystalTree']) {
    assert.match(game, new RegExp(`function ${builder}`), `${builder} exists`);
  }
  assert.match(game, /type TreeStyle|TreeStyle\s*=/, 'a tree style type exists');
  assert.match(game, /style:\s*TreeStyle|style\s*=\s*'broadleaf'/, 'buildTree takes a style');
  assert.match(game, /theme==='snow'\?'conifer'/, 'snow islands get conifers');
  assert.match(game, /palm/, 'desert islands get palms');
});

/* ------------------------------------------------------------ §4 background */

test('distant islands have a real silhouette', () => {
  const game = source('src/features/game3d.ts');
  assert.match(game, /coastRadius/, 'the background coast is not a circle');
  assert.match(game, /hillHeight/, 'background islands have hills');
  assert.match(game, /const sectors=52|sectors\s*=\s*52/, 'enough sectors to keep the coast readable');
  assert.match(game, /landmark/i, 'each island has a landmark building');
  assert.match(game, /TorusGeometry/, 'a locked island still shows its gold torus');
});

/* ------------------------------------------------------------ §5 farm */

test('farm beds have ridges and sunken furrows', () => {
  const game = source('src/features/game3d.ts');
  assert.match(game, /bedFrame/, 'a square raised bed frame');
  assert.match(game, /furrow/i, 'sunken furrows between the ridges');
  assert.match(game, /ridge/i, 'the crops sit on ridges');
  assert.match(game, /trimMat/, 'timber edging around the bed');
});

/* ------------------------------------------------------------ §6 hazards */

test('every hazard is rimmed so it cannot be mistaken for a hole in the ground', () => {
  const game = source('src/features/game3d.ts');
  assert.match(game, /charMat|charred/i, 'lava has a charred rim');
  assert.match(game, /emissive/, 'the lava core still glows');
  assert.match(game, /shaft/i, 'the ice hole has a shaded shaft');
  assert.match(game, /snow rim|snowRim/i, 'the ice hole is ringed with snow');
});

/* ------------------------------------------------------------ §7 shop */

test('the shop sign is hung in front of the awning, the floor is planked and the keeper is lit', () => {
  const buildings = source('src/features/buildings.ts');
  assert.match(buildings, /chain/i, 'the sign hangs on chains');
  assert.match(buildings, /signWidth \+ 0\.16/, 'a hanging bar sits above the board');
  assert.match(buildings, /plank/i, 'the floor is planked');
  assert.match(buildings, /lamp/i, 'warm wall lamps light the shop');
  assert.match(buildings, /1\.45/, 'merchandise is scaled up so it is identifiable');
});

/* ------------------------------------------------------------ §8 face */

test('the face sits proud of the skull instead of inside it', () => {
  const character = source('src/features/character.ts');
  assert.match(character, /const eyeZ = headR \* 1\.00/, 'the eyes are brought to the skin surface');
  assert.match(character, /eyeZ \+ headR \* 0\.13/, 'the pupil is stepped forward');
  assert.match(character, /lash/i, 'a lash line defines the top of the eye');
  assert.match(character, /0xfbf7ee/, 'the eye white is a bright white');
  assert.match(character, /catchlight/i, 'a catchlight makes the eye wet');
  assert.match(character, /1\.20, 1\.0, 1\.04\)/, 'the head is still chunky');
});

/* ------------------------------------------------------------ §9 pets */

test('a pet reads as one species: shapely ears, eye whites and paws on the ground', () => {
  const pets = source('src/features/pets3d.ts');
  assert.match(pets, /earStyle/, 'ears take a shape from the species');
  assert.match(pets, /'floppy'/, 'dogs get floppy ears');
  assert.match(pets, /'round'/, 'bears get round ears');
  assert.match(pets, /'tall'/, 'rabbits get tall ears');
  assert.match(pets, /const paw = sphere/, 'paws are added at the foot');
  assert.match(pets, /paw\.position\.y = -0\.245/, 'the paw sits on the ground');
  assert.match(pets, /materials\.belly/, 'a light belly and bib contrast with the coat');
});

/* ------------------------------------------------------------ §10 drawers */

test('drawer tabs wrap instead of clipping and the header stays put', () => {
  const css = source('src/styles/main.css');
  assert.match(css, /\.game-work__tabs\{flex-wrap:wrap/, 'tabs wrap');
  assert.match(css, /\.game-work__head\{position:sticky/, 'the header sticks');
  assert.match(css, /\.game-work__body\{font-size:13px/, 'the body text is readable');
});

/* ------------------------------------------------------------ §11 sky */

test('clouds have an edge and a shaded underside', () => {
  const sky = source('src/features/sky.ts');
  assert.match(sky, /shade\.addColorStop/, 'a base shadow gives the cloud a silhouette');
  assert.match(sky, /const clouds = 4/, 'four big clouds instead of nine smudges');
});

/* ------------------------------------------------------------ §12 sea */

test('shore foam breaks up and the glints stay restrained', () => {
  const ocean = source('src/features/ocean.ts');
  assert.match(ocean, /0\.35 \+ 0\.65 \* smoothstep/, 'whitecaps have gaps');
  assert.match(ocean, /spec \* \(0\.22 \+ 0\.62 \* sparkle\)/, 'the sun glint is toned down');
});

/* ------------------------------------------------------------ §13 space */

test('the guide and the keeper take up space', () => {
  const game = source('src/features/game3d.ts');
  assert.match(game, /solids\.push\(\{x:plan\.guide\.x,z:plan\.guide\.z,r:\.78\}\)/, 'the guide has a body radius');
  assert.match(game, /keeperSpot\.x,z:keeperSpot\.z,r:\.5/, 'the keeper has a body radius');
});

/* ------------------------------------------------------------ §14 flowers, hotbar, version */

test('flowers grow beside paths and buildings', () => {
  const game = source('src/features/game3d.ts');
  assert.match(game, /flowerSpots/, 'flower spots are collected along paths');
  assert.match(game, /flowerPalettes/, 'each island has its own flower colours');
  assert.match(game, /petalGeometry/, 'the petals are their own geometry');
  assert.match(game, /headMesh\.setColorAt/, 'flower heads are tinted per island');
});

test('hotbar art is larger and the bar sits lower', () => {
  const css = source('src/styles/main.css');
  const game = source('src/features/game3d.ts');
  assert.match(css, /\.game-slot__icon\{font-size:28px\}/, 'bigger glyph art');
  assert.match(css, /\.game-hotbar\{bottom:max\(6px/, 'the bar sits lower');
  assert.match(game, /toolGlyph\(definition\.slot, 28\)/, 'the drawn glyphs are bigger too');
});

test('this batch is version 1.0.0-beta.16 / versionCode 12', () => {
  const pkg = JSON.parse(source('package.json')) as { version: string };
  assert.equal(pkg.version, '1.0.0-beta.16');
  assert.match(source('android/app/build.gradle'), /versionCode 12/);
  assert.match(source('android/app/build.gradle'), /versionName '1\.0\.0-beta\.16'/);
  assert.match(source('src/features/settings.ts'), /Version 1\.0\.0-beta\.16/);
});
