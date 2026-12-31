import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  GRAVITY, JUMP_HEIGHT, JUMP_VELOCITY, apexHeight, createJump, stepJump, tryJump, worldHeight
} from '../src/features/jump';
import { PLAYER_SCALE } from '../src/features/scale';

const source = (path: string): string => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

/* ------------------------------------------------- section 8: one jump per tap, real gravity */

test('gravity and jump height sit inside the requested bands', () => {
  assert.ok(GRAVITY >= 18 && GRAVITY <= 22, `gravity ${GRAVITY} m/s^2`);
  assert.ok(JUMP_HEIGHT >= 1 && JUMP_HEIGHT <= 1.3, `jump height ${JUMP_HEIGHT} m`);
  const expected = Math.sqrt(2 * GRAVITY * JUMP_HEIGHT);
  assert.ok(Math.abs(JUMP_VELOCITY - expected) < 1e-9);
  // A 1.15 m jump is about 64 % of the 1.8 m character: readable, not a moon jump.
  assert.ok(JUMP_HEIGHT / PLAYER_SCALE.height > 0.55 && JUMP_HEIGHT / PLAYER_SCALE.height < 0.75);
});

test('a jump rises, peaks near the configured height and lands back on the ground', () => {
  let state = tryJump(createJump());
  assert.equal(state.airborne, true);
  let peak = 0;
  let frames = 0;
  while (state.airborne && frames < 600) {
    state = stepJump(state, 1 / 60);
    peak = Math.max(peak, state.height);
    frames += 1;
  }
  assert.equal(state.airborne, false, 'the jump always ends');
  assert.equal(state.height, 0, 'landing is exactly on the surface');
  assert.ok(Math.abs(peak - JUMP_HEIGHT) < 0.03, `apex ${peak.toFixed(3)} m`);
  // Flight time for 1.15 m at 19.6 m/s^2 is a bit over half a second: snappy, not floaty.
  assert.ok(frames / 60 > 0.4 && frames / 60 < 0.8, `air time ${(frames / 60).toFixed(2)} s`);
});

test('a second tap in mid-air does nothing: no infinite jumping', () => {
  let state = tryJump(createJump());
  state = stepJump(state, 1 / 60);
  const height = state.height;
  const velocity = state.velocity;
  const again = tryJump(state);
  assert.equal(again.height, height);
  assert.equal(again.velocity, velocity);
  assert.equal(again.airborne, true);
  // Even repeated tapping on the frame after landing cannot stack height.
  let landed = state;
  while (landed.airborne) landed = stepJump(landed, 1 / 60);
  const next = tryJump(landed);
  assert.equal(next.airborne, true);
  assert.equal(next.height, 0);
});

test('height never goes below the ground, even on a very long frame', () => {
  let state = tryJump(createJump());
  // Simulate a 2 s stall (tab switch / GC): one call only advances a bounded slice, never a teleport
  // through the ground, and the height stays >= 0 at every step on the way down.
  state = stepJump(state, 2);
  assert.ok(state.height >= 0, 'a long frame cannot push the character under the surface');
  assert.ok(state.airborne, 'a long frame does not skip the whole jump');
  let guard = 0;
  while (state.airborne && guard < 40) {
    state = stepJump(state, 2);
    assert.ok(state.height >= 0);
    guard += 1;
  }
  assert.equal(state.airborne, false);
  assert.equal(worldHeight(state, 3.2), 3.2);
  // While airborne the world height is ground + height, never inside the terrain.
  const airborne = { height: 0.4, velocity: 1, airborne: true, airTime: 0.1 };
  assert.equal(worldHeight(airborne, 5), 5.4);
  assert.equal(worldHeight({ ...airborne, height: -3 }, 5), 5);
  assert.ok(apexHeight(airborne) > 0.4);
});

test('the game loop wires the jump to one button, ground tracking and the animation', () => {
  const game = source('src/features/game3d.ts');
  // Batch 16 §C: the vertical controller owns the whole path (buffer, coyote, gravity, height), and
  // the button only queues a press. The loop is still the single writer of the player height.
  assert.match(game, /from '\.\/controller'/);
  assert.match(game, /const stepped=stepVertical\(vertical,performance\.now\(\),dt,groundY\)/, 'the loop advances the controller once per frame');
  assert.match(game, /vertical=stepped\.vertical/, 'the controller result is written back');
  assert.match(game, /bindJumpButton\(jumpButton/, 'the on-screen button is bound directly');
  assert.match(game, /airborne:\s*jumpState\.airborne/, 'the animation knows it is in the air');
  const controller = source('src/features/controller.ts');
  assert.match(controller, /consumeJump/, 'the controller consumes the queued press');
  assert.match(controller, /stepJump/, 'gravity is integrated by the controller');
  assert.match(controller, /worldHeight/, 'the feet height comes from physics plus the ground');
  assert.doesNotMatch(game, /verticalVelocity/, 'the old free-fall integrator is gone');
  const hud = source('src/features/island.ts');
  assert.match(hud, /class="game-jump" data-game-action="jump"/, 'the HUD exposes one Jump button');
  assert.equal((hud.match(/data-game-action="jump"/g) ?? []).length, 1, 'exactly one jump control exists');
});
