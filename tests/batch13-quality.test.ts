import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  QUALITY_ORDER, QUALITY_PROFILES, QUALITY_STORAGE_KEY, isQuality, loadQuality, nextQuality, profileFor, saveQuality, type Quality
} from '../src/features/quality';

const source = (path: string): string => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

function memory(initial: Record<string, string> = {}): { getItem(key: string): string | null; setItem(key: string, value: string): void; data: Record<string, string> } {
  const data = { ...initial };
  return {
    data,
    getItem: (key: string) => (key in data ? data[key] : null),
    setItem: (key: string, value: string) => {
      data[key] = value;
    }
  };
}

/* --------------------------------------------- sections 10 and 11: performance and graphics tiers */

test('three graphics tiers exist and only change rendering detail', () => {
  assert.deepEqual(QUALITY_ORDER, ['low', 'medium', 'high']);
  for (const quality of QUALITY_ORDER) {
    const profile = QUALITY_PROFILES[quality];
    assert.ok(profile.pixelRatioCap >= 1 && profile.pixelRatioCap <= 1.6, `${quality} pixel ratio is sane`);
    assert.ok([512, 1024, 2048].includes(profile.shadowMapSize));
    assert.ok([30, 60].includes(profile.targetFps));
    assert.ok(profile.grassTufts > 0 && profile.grassTufts <= 240);
    // Nothing in a graphics tier may describe a time of day or a weather state.
    const keys = Object.keys(profile).map(key => key.toLowerCase());
    for (const banned of ['weather', 'night', 'rain', 'snowfall', 'phase', 'hour', 'clock']) {
      assert.equal(keys.some(key => key.split(/[^a-z]/).includes(banned)), false, `${quality} profile has no ${banned}`);
    }
  }
  // Monotonic quality: high is never cheaper than medium, medium never cheaper than low.
  for (let i = 1; i < QUALITY_ORDER.length; i += 1) {
    const previous = QUALITY_PROFILES[QUALITY_ORDER[i - 1]];
    const current = QUALITY_PROFILES[QUALITY_ORDER[i]];
    assert.ok(current.pixelRatioCap >= previous.pixelRatioCap);
    assert.ok(current.shadowMapSize >= previous.shadowMapSize);
    assert.ok(current.grassTufts >= previous.grassTufts);
    assert.ok(current.terrainRings >= previous.terrainRings);
  }
});

test('quality is stored per device, defaults to medium and survives invalid data', () => {
  const storage = memory();
  assert.equal(loadQuality(storage), 'medium', 'a fresh install gets the balanced tier');
  saveQuality('high', storage);
  assert.equal(storage.data[QUALITY_STORAGE_KEY], 'high');
  assert.equal(loadQuality(storage), 'high', 'the choice persists across sessions');

  saveQuality('ultra' as Quality, storage);
  assert.equal(loadQuality(storage), 'high', 'an unknown tier is ignored, never crashes');

  const broken = memory({ [QUALITY_STORAGE_KEY]: '{"not":"a tier"}' });
  assert.equal(loadQuality(broken), 'medium');

  const throwing = {
    getItem: () => {
      throw new Error('blocked');
    },
    setItem: () => {
      throw new Error('blocked');
    }
  };
  assert.equal(loadQuality(throwing), 'medium', 'blocked storage falls back safely');
  saveQuality('low', throwing);
  assert.equal(isQuality('low'), true);
  assert.equal(isQuality(42), false);
});

test('the tier cycles low to medium to high and back', () => {
  assert.equal(nextQuality('low'), 'medium');
  assert.equal(nextQuality('medium'), 'high');
  assert.equal(nextQuality('high'), 'low');
});

test('every tier keeps the new character, permanent daylight and correct controls', () => {
  const game = source('src/features/game3d.ts');
  assert.match(game, /buildPlayer\(quality\)/, 'the redesigned player is used on every tier');
  assert.match(game, /createDaylight\(profile\)/, 'daylight is not optional');
  assert.match(game, /movementVector\(/, 'the camera-relative movement is not optional');
  assert.doesNotMatch(game, /if\(quality==='(low|medium|high)'\)[^\n]*weather/);

  for (const quality of QUALITY_ORDER) {
    const profile = profileFor(quality);
    assert.ok(profile.pixelRatioCap > 0);
    // Low drops anti-aliasing and the environment map rather than dropping gameplay features.
    if (quality === 'low') {
      assert.equal(profile.antialias, false);
      assert.equal(profile.environment, false);
    } else {
      assert.equal(profile.antialias, true);
      assert.equal(profile.environment, true);
    }
  }
});

test('performance guards exist: adaptive resolution, culling and disposal', () => {
  const game = source('src/features/game3d.ts');
  assert.match(game, /renderer\.setPixelRatio\(/, 'pixel ratio is capped');
  assert.match(game, /pixelScale/, 'adaptive resolution is implemented');
  assert.match(game, /slowFrames>90/, 'a sustained slow frame budget lowers resolution');
  assert.match(game, /rig\.dispose\(\)/, 'the character geometry is disposed on exit');
  assert.match(game, /environment\?\.dispose\(\)/, 'the environment map is disposed on exit');
  assert.match(game, /InstancedMesh/, 'vegetation is instanced into one draw call');
  // The character is one skinned mesh with one shared material, so it cannot explode the draw call
  // count. Batch 19 moved the material into the character module; the player rig re-exports it.
  const character = source('src/features/character.ts');
  assert.equal((character.match(/new THREE\.MeshPhysicalMaterial/g) ?? []).length, 1);
  assert.match(character, /new THREE\.SkinnedMesh\(/, 'the body is one skinned mesh');
  assert.match(source('src/features/player.ts'), /character\.dispose\(\)/, 'the player disposes the character');
});
