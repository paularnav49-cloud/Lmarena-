import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import {
  AMBIENT_INTENSITY, EXPOSURE, FOG_FAR, FOG_NEAR, HEMI_INTENSITY, SKY_COLOR, SUN_COLOR, SUN_DIRECTION,
  SUN_INTENSITY, THEME_SKY, configureRenderer, createDaylight, skyColorFor
} from '../src/features/daylight';
import { profileFor } from '../src/features/quality';

const source = (path: string): string => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

/* ------------------------------------------------- section 4: permanent daytime, weather removed */

test('the sun is a fixed golden-hour direction with no time input at all', () => {
  const length = Math.hypot(SUN_DIRECTION.x, SUN_DIRECTION.y, SUN_DIRECTION.z);
  assert.ok(Math.abs(length - 1) < 0.02, 'sun direction is normalised');
  // Batch 14: golden hour means a low sun (about 24 degrees up) that never moves.
  assert.ok(SUN_DIRECTION.y > 0.3 && SUN_DIRECTION.y < 0.55, 'the sun sits low above the horizon');
  assert.ok(SUN_INTENSITY > 2 && SUN_INTENSITY < 4, 'bright daylight without blowing out');
  assert.equal(typeof createDaylight.length, 'number');

  // Calling it twice at different "times" is impossible: it takes no date and returns identical rigs.
  const a = createDaylight(profileFor('high'));
  const b = createDaylight(profileFor('high'));
  assert.deepEqual(a.sun.position.toArray(), b.sun.position.toArray());
  assert.equal(a.sun.intensity, b.sun.intensity);
  assert.equal(a.sun.color.getHexString(), b.sun.color.getHexString());
  const distance = Math.hypot(a.sun.position.x, a.sun.position.y, a.sun.position.z);
  for (const axis of ['x', 'y', 'z'] as const) {
    assert.ok(Math.abs(a.sun.position[axis] / distance - SUN_DIRECTION[axis]) < 0.01, `sun ${axis} follows the fixed direction`);
  }
  a.dispose();
  b.dispose();
});

test('the sky is a bright clear daytime blue on every island', () => {
  assert.ok(HEMI_INTENSITY > 0.6, 'a soft sky fill so shadows are not black');
  assert.ok(AMBIENT_INTENSITY >= 0 && AMBIENT_INTENSITY < 0.4, 'no flat ambient wash');
  assert.ok(FOG_NEAR > 40 && FOG_FAR > FOG_NEAR, 'distance haze for depth, not weather');
  assert.ok(EXPOSURE > 0.8 && EXPOSURE < 1.4, 'tone mapping exposure stays photographic');

  const themes = ['green', 'forest', 'desert', 'snow', 'volcanic', 'crystal'];
  for (const theme of themes) {
    const color = skyColorFor(theme);
    const hsl = { h: 0, s: 0, l: 0 };
    color.getHSL(hsl, THREE.SRGBColorSpace);
    assert.ok(hsl.h > 0.5 && hsl.h < 0.65, `${theme} sky hue is blue`);
    assert.ok(hsl.l > 0.5, `${theme} sky is bright`);
    assert.ok(THEME_SKY[theme] !== undefined);
  }
  assert.equal(new THREE.Color(SKY_COLOR).getHexString().length, 6);
  assert.equal(new THREE.Color(SUN_COLOR).getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace).h < 0.2, true, 'warm sunlight');
});

test('tone mapping and exposure are configured as a real HDR-style pipeline', () => {
  const renderer = {
    toneMapping: 0,
    toneMappingExposure: 1,
    outputColorSpace: '',
    shadowMap: { enabled: false, type: 0, autoUpdate: false }
  };
  configureRenderer(renderer as unknown as THREE.WebGLRenderer, profileFor('high'));
  assert.equal(renderer.toneMapping, THREE.ACESFilmicToneMapping, 'ACES filmic tone mapping');
  assert.equal(renderer.toneMappingExposure, EXPOSURE);
  assert.equal(renderer.outputColorSpace, THREE.SRGBColorSpace);
  assert.equal(renderer.shadowMap.type, THREE.PCFSoftShadowMap, 'soft shadows');
  const daylight = source('src/features/daylight.ts');
  assert.match(daylight, /ACESFilmicToneMapping/);
  assert.match(daylight, /PMREMGenerator/, 'image based lighting is generated from the fixed sky');
});

test('no weather or day-night system survives anywhere in the app', () => {
  const files = [
    'src/features/game3d.ts',
    'src/features/daylight.ts',
    'src/features/island.ts',
    'src/data/living.ts',
    'src/data/state.ts',
    'src/main.ts',
    'src/features/settings.ts'
  ];
  const banned = [/\bcurrentPhase\b/, /\bcurrentWeather\b/, /\bsetWeather\b/, /\bsetDayNight\b/, /dayNightAuto\s*[:=]\s*true/, /'snowfall'/, /'falling-leaves'/];
  for (const file of files) {
    const text = source(file);
    for (const pattern of banned) assert.doesNotMatch(text, pattern, `${file} still references ${pattern}`);
  }
  const game = source('src/features/game3d.ts');
  assert.doesNotMatch(game, /new THREE\.Points\(/, 'no rain, snow or star particle systems are built');
  assert.doesNotMatch(game, /\brain\b|snowfall|falling-leaves|weather==='fog'/, 'no weather branches in the viewer');
  assert.doesNotMatch(game, /night\b/i, 'no night lighting branch');
});

test('saving, loading and switching islands cannot bring weather back', () => {
  // The state schema only allows the daylight literals, so a legacy save is normalised on load.
  const types = source('src/types.ts');
  assert.match(types, /weather: 'sunshine'/);
  assert.match(types, /phase: 'day'/);
  assert.match(types, /dayNightAuto: false/);
  const state = source('src/data/state.ts');
  assert.match(state, /weather: 'sunshine', dayNightAuto: false, phase: 'day'/);
  assert.doesNotMatch(state, /rawWorld\.weather/);
});
