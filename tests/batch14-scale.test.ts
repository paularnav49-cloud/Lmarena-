import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  BRIDGE, BRIDGE_WALK_HALF_WIDTH, BUSH_BAND, GRASS_BAND, HOUSE, HOUSE_TO_PLAYER, PLOT, PLAYER_SCALE, ROCK_BAND,
  TREE_BANDS, clampToBand, collisionRadius, decorationScale, sceneryTreeSize, treeHeight, unit
} from '../src/features/scale';

const source = (path: string): string => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const game = (): string => source('src/features/game3d.ts');

/* -------------------------------------------------------------- section 4: metres, not multipliers */

test('the player is 1.80 m tall with 0.55 m shoulders and 0.35 m depth', () => {
  assert.equal(PLAYER_SCALE.height, 1.8);
  assert.equal(PLAYER_SCALE.shoulderWidth, 0.55);
  assert.equal(PLAYER_SCALE.bodyDepth, 0.35);
  assert.equal(PLAYER_SCALE.armLength, 0.7);
  assert.equal(PLAYER_SCALE.legLength, 0.9);
  assert.equal(PLAYER_SCALE.radius, 0.3);
});

test('the starter house peaks at 5.5 m, is 7 m wide and 6 m deep, and stands about three players tall', () => {
  assert.equal(HOUSE.height, 5.5);
  assert.equal(HOUSE.width, 7);
  assert.equal(HOUSE.depth, 6);
  assert.equal(HOUSE.doorWidth, 0.95);
  assert.equal(HOUSE.doorHeight, 2.15);
  assert.ok(HOUSE_TO_PLAYER > 2.9 && HOUSE_TO_PLAYER < 3.2, `house is ${HOUSE_TO_PLAYER.toFixed(2)} player heights`);
  // The door must be walk-through sized next to a 1.8 m character.
  assert.ok(HOUSE.doorHeight > PLAYER_SCALE.height * 1.15 && HOUSE.doorHeight < PLAYER_SCALE.height * 1.25);
  assert.ok(HOUSE.wallHeight < HOUSE.height && HOUSE.foundationHeight > 0);
});

test('every category has its own band from the spec, with no blanket multiplier', () => {
  assert.deepEqual(TREE_BANDS.small, { min: 3, max: 4 });
  assert.deepEqual(TREE_BANDS.medium, { min: 5, max: 7 });
  assert.deepEqual(TREE_BANDS.large, { min: 8, max: 12 });
  assert.equal(GRASS_BAND.min, 0.1);
  assert.equal(GRASS_BAND.max, 0.4);
  assert.equal(BUSH_BAND.min, 0.6);
  assert.equal(BUSH_BAND.max, 1.5);
  assert.equal(ROCK_BAND.min, 0.3);
  assert.equal(ROCK_BAND.max, 2);
  assert.equal(BRIDGE.width, 3.5);
  assert.equal(BRIDGE.railingHeight, 1.1);
  assert.ok(PLOT.diameter >= PLOT.min && PLOT.diameter <= PLOT.max);

  // Sample sizes land inside their own band and never inside a neighbouring band by accident.
  for (const size of ['small', 'medium', 'large'] as const) {
    for (let seed = 0; seed < 40; seed += 1) {
      const height = treeHeight(size, seed);
      assert.ok(height >= TREE_BANDS[size].min && height <= TREE_BANDS[size].max, `${size} tree ${height} out of band`);
    }
  }
  assert.ok(treeHeight('small', 3) < treeHeight('medium', 3));
  assert.ok(treeHeight('medium', 3) < treeHeight('large', 3));
  assert.ok(clampToBand(99, GRASS_BAND) === GRASS_BAND.max);
  assert.ok(clampToBand(-4, GRASS_BAND) === GRASS_BAND.min);
});

test('collision radii grow with size and stay inside a believable footprint', () => {
  const small = collisionRadius('tree', 3);
  const large = collisionRadius('tree', 12);
  assert.ok(small < large);
  assert.ok(small > 0.1);
  for (const category of ['tree', 'bush', 'rock', 'building', 'prop'] as const) {
    assert.ok(collisionRadius(category, 2) > 0);
  }
  assert.ok(collisionRadius('bush', 1) < collisionRadius('building', 5));
});

test('decorations scale per category and the bridge keeps a walkable half-width', () => {
  assert.ok(decorationScale('tree', 24, 1) > 0);
  assert.ok(decorationScale('rock', 24, 1) < decorationScale('tree', 24, 1), 'rocks stay smaller than trees');
  assert.ok(decorationScale('tree', 24, 2) >= decorationScale('tree', 24, 1));
  assert.equal(sceneryTreeSize(0, 'forest') !== undefined, true);
  assert.ok(BRIDGE_WALK_HALF_WIDTH > 1.2 && BRIDGE_WALK_HALF_WIDTH < BRIDGE.width / 2);
  const u = unit(12.5);
  assert.ok(u >= 0 && u < 1);
  assert.equal(unit(12.5), u, 'the unit noise is deterministic');
});

/* ------------------------------------------------- the scene actually uses the metre constants */

test('the viewer builds the house, trees, grass and plots from the shared scale module', () => {
  const text = game();
  assert.match(text, /from '\.\/scale'/, 'game3d imports the scale module');
  assert.match(text, /HOUSE\.wallHeight/, 'wall height comes from HOUSE');
  assert.match(text, /HOUSE\.width[\s\S]{0,300}HOUSE\.depth/, 'the footprint is 7 x 6 m');
  assert.match(text, /HOUSE\.doorWidth[\s\S]*?HOUSE\.doorHeight/, 'the door uses HOUSE.doorWidth / doorHeight');
  assert.match(text, /treeHeight\(size,/, 'per-tree heights come from the band helper');
  assert.match(text, /collisionRadius\('bush'|collisionRadius\('tree'|collisionRadius\('rock'/, 'solids use the metre radii');
  assert.match(text, /PLOT\.diameter/, 'farm plots use the plot diameter');
  assert.match(text, /BRIDGE\.railingHeight/, 'bridge railings use the 1.1 m band');
  // No blanket scaling of the whole world group: the island group is never scaled.
  assert.doesNotMatch(text, /island\.scale\.set\(/, 'the world is not multiplied as a whole');
});

test('the player collision radius is 0.3 m and the model follows the proportions', () => {
  // Batch 19: the authored proportions live in the character profile and the player rig derives its
  // PLAYER_SPEC from them, so there is exactly one source of truth.
  const character = source('src/features/character.ts');
  assert.match(character, /height:\s*1\.8\b/);
  assert.match(character, /shoulderWidth:\s*0\.55/);
  assert.match(character, /bodyDepth:\s*0\.35/);
  assert.match(character, /armLength:\s*0\.7\b/);
  assert.match(character, /legLength:\s*0\.9\b/);
  assert.match(source('src/features/player.ts'), /PLAYER_SPEC/);
  assert.match(source('src/features/controls.ts'), /PLAYER_RADIUS\s*=\s*0\.3/);
});
