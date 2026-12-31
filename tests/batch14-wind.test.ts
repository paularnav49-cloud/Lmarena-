import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { WIND_PRESETS, applyWind, tickWind, windClock } from '../src/features/wind';

const source = (path: string): string => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

/* ------------------------------------------------------------- section 6: gentle, procedural wind */

test('wind is one shared clock with no weather system attached to it', () => {
  tickWind(0);
  assert.equal(windClock.value, 0);
  tickWind(3.5);
  assert.ok(Math.abs(windClock.value - 3.5) < 1e-6);
  tickWind(Number.NaN as unknown as number);
  assert.ok(Number.isFinite(windClock.value), 'a broken timestamp cannot corrupt the clock');
  const text = source('src/features/wind.ts');
  assert.doesNotMatch(text, /setWeather|currentWeather|weatherMode|season|storm|gust/i, 'wind is not a weather system');
});

test('applyWind patches the vertex stage and is applied once per material', () => {
  const material = new THREE.MeshStandardMaterial({ color: 0x528c46 });
  const wind = applyWind(material, WIND_PRESETS.leaf);
  assert.equal(wind, material);
  assert.ok(material.userData.wind, 'the material records its wind settings');
  assert.match(material.onBeforeCompile.toString(), /begin_vertex|shader/, 'the shader is patched at compile time');
  assert.equal(typeof material.customProgramCacheKey, 'function');
  const key = material.customProgramCacheKey();
  assert.equal(typeof key, 'string');
  assert.ok(key.includes('wind'), 'the cache key separates wind variants from plain materials');

  // Applying twice must not stack a second vertex displacement.
  const before = material.customProgramCacheKey();
  applyWind(material, WIND_PRESETS.grass);
  assert.equal(material.customProgramCacheKey(), before, 're-applying keeps a single patch');
  assert.equal((material.userData.wind as { strength: number }).strength, WIND_PRESETS.leaf.strength);
});

test('the presets are gentle: small amplitudes and slow speeds', () => {
  for (const preset of [WIND_PRESETS.grass, WIND_PRESETS.leaf, WIND_PRESETS.bush]) {
    assert.ok(preset.strength > 0 && preset.strength < 0.4, 'leaf displacement stays subtle');
    assert.ok(preset.speed > 0 && preset.speed < 4, 'no fast thrashing');
    assert.ok(Number.isFinite(preset.base));
  }
  assert.ok(WIND_PRESETS.grass.strength > WIND_PRESETS.leaf.strength, 'grass moves more than thick canopies');
});

test('the shader moves the vertex up the mesh but leaves the trunk anchored', () => {
  const text = source('src/features/wind.ts');
  assert.match(text, /begin_vertex/);
  assert.match(text, /transformed\./);
  assert.match(text, /transformed/, 'three.js vertex hook is used');
  // Only the upper part of the geometry may move, so trunks stay planted.
  assert.match(text, /position\.y|heightFactor|anchor|0\.0/, 'displacement is weighted by height');
});

/* --------------------------------------------------------- the scene really animates its foliage */

test('grass, leaves and bushes all use a wind material, and the clock ticks once per frame', () => {
  const text = source('src/features/game3d.ts');
  assert.match(text, /applyWind\(/);
  assert.match(text, /WIND_PRESETS\.grass/);
  assert.match(text, /WIND_PRESETS\.leaf/);
  assert.match(text, /tickWind\(now\/1000\)/);
  assert.equal((text.match(/tickWind\(/g) ?? []).length, 1, 'the clock is advanced exactly once');
  assert.doesNotMatch(text, /new THREE\.Points\(/, 'no particle weather is reintroduced');
  assert.doesNotMatch(text, /snowfall|\brain\b|falling-leaves/, 'no precipitation systems');
});
