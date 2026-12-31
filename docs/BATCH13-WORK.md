# Batch 13 — HDR graphics, new player, movement and permanent daytime

**Version:** `1.0.0-beta.7` · **Base:** the Batch 12 app already in `main` · **Scope:** the existing
View Island landscape environment, upgraded in place.

`HabitIsland` → My Island → **View Island** → the same `island-viewer` route → the same
`startGame3d` scene. No new tab, no second 3D screen, no new Activity, no replacement app. Habit
tracking, rewards, shop, inventory, island unlocking, backup/restore, profile and settings are
untouched apart from the deliberate removal of the weather and day-night controls.

---

## 1. Priority 1 — the joystick no longer steers like a car

**Root cause (found, not guessed).** The old loop built the world direction with

```
vx =  stickX*cos(yaw) - stickY*sin(yaw)
vz = -stickX*sin(yaw) - stickY*cos(yaw)
```

For the camera rig in this project the horizontal basis is

```
forward F = ( sin yaw,  cos yaw )      right R = (-cos yaw,  sin yaw )
```

so the correct combination is `v = R*stickX + F*(-stickY)`. The old code produced **`-R*stickX +
F*(-stickY)`**: the forward/back axis was correct while the lateral axis was inverted. Pushing the
stick right moved the character to the camera's **left** at every yaw — exactly the "reversed
steering" that was reported. There was also no per-frame facing smoothing and the diagonal was
hand-normalised with a stale `len`.

**Fix.** `src/features/controls.ts` now owns the maths:

- `cameraBasis(yaw)` returns `F` and `R`, **verified against the real three.js camera matrix**
  (`setFromMatrixColumn(matrixWorld, 0)`) at 0°, 90°, 180°, 270° and two arbitrary angles.
- `movementVector(stickX, stickY, camYaw)` builds `R*right + F*forward`, normalises the direction,
  applies a dead zone (`0.12`) and an analog speed curve, and returns the facing angle.
- Movement is camera-relative by construction: rotating the camera rotates the movement with it, so
  the controls can never invert again.
- `turnToward()` rotates the character with shortest-arc exponential smoothing (no snapping).
- Releasing the stick returns speed `0` and direction `(0,0)`; inside the dead zone the character
  does not drift.

**Proof in the test suite** (`tests/batch13-controls.test.ts`, 11 tests): all eight directions at six
camera angles, a three.js camera-matrix comparison, equal speed in every direction, analog speed
monotonicity, stop-on-release, diagonal normalisation, shortest-arc turning and the screen framing
check. `right → right`, `left → left`, `up → forward`, `down → backward`, diagonals correct.

---

## 2. Priority 2 — the new character

`src/features/player.ts` builds a rounded cyan humanoid from capsules, spheres and a cylinder, all
sharing **one** `MeshPhysicalMaterial` (clearcoat highlight, `roughness 0.32`, `metalness 0.02`,
`envMapIntensity 1.15`). No sprite, no imported rig, no textures.

| Requirement | Value | How it is guaranteed |
| --- | --- | --- |
| Total height | 1.80 m | `playerBounds()` measures **1.7975 m** with soles at y ≈ 0.0025 |
| Shoulder width | 0.55 m | torso scaled to 0.55 across; measured width 0.55 |
| Body depth | 0.35 m | torso capsule radius 0.175 in Z |
| Head height / width | 0.25 / 0.24 m | head sphere scaled to exactly those extents (0.22 deep) |
| Arm length | 0.70 m | 0.32 upper + 0.30 forearm + 0.08 hand from the 1.44 m shoulder |
| Leg length | 0.90 m | hip at 0.90 → knee 0.45 → ankle 0.06 → sole 0.00 |
| Colour | bright cyan-blue `#1E9BF5` | asserted from the rendered material through colour management |
| Ground contact | never floats or sinks | `alignToGround()` writes the terrain height every frame; slope tilt clamped to ±0.35 rad |

**Animation states** (`stepMotion` + `posePlayer`): `idle` (breathing, micro arm sway, no marching in
place), `starting` (blend ramps in over ~0.1 s), `walking` (opposed limb swing, knee bend, forward
lean, foot-planted torso bob), `running` (faster stride, bigger swing, more lean), `stopping` (blend
decays, feet settle to the nearest contact pose), plus a turn lean driven by yaw rate. Phase advances
from real speed, so cadence never looks like skating, and animation is frozen the moment the stick is
released after the settle. Long frames and `NaN` timestamps are clamped.

---

## 3. Priority 3 — permanent daytime, weather removed

**Deleted, not hidden:**

- `currentPhase`, `currentWeather`, `setWeather`, `setDayNight`, the weather choice table and the
  weather/day-night half of the Living world panel (`src/data/living.ts`).
- The 2D island weather overlay (rain, snow, leaves, fog, stars, window glow) in
  `src/features/island.ts`; replaced with a static daylight glow.
- The 3D particle systems: rain, snowfall, falling leaves, night stars, storm clouds, and the
  weather-driven fog/sky/sun branches in `src/features/game3d.ts`.
- The Settings controls `data-setting="weather"`, `dayNightAuto`, `phase` and their handlers.
- 21 dead CSS rules and 9 orphaned keyframes (`rain-fall`, `snow-fall`, `fog-drift`, `star-glow`, …).

**Made impossible to reintroduce:** the save schema now types the world as
`weather: 'sunshine'; dayNightAuto: false; phase: 'day'`, and `sanitizeState()` **discards** whatever
an older save contained, so a backup taken in a rainy night still loads as a clear day. A test asserts
that a legacy `{weather:'rain', dayNightAuto:true, phase:'night'}` save loads as daylight.
`src/features/daylight.ts` takes no clock and no date argument at all.

Island materials that legitimately describe the terrain — snow, ice, sand, lava glow — are untouched.

---

## 4. Priority 4 — HDR-style rendering

Honest description: **HDR-style tone-mapped rendering with image-based lighting, not a floating-point
render target with a post-processing bloom chain.** WebGL2 in three.js renders into an 8-bit drawing
buffer here; what makes it look like HDR is the light rig, the ACES tone curve and an HDR
environment probe, not extra brightness.

| Upgrade | Implementation |
| --- | --- |
| Tone mapping / exposure | `ACESFilmicToneMapping`, exposure `1.02`, `SRGBColorSpace` output (`configureRenderer`) |
| Sunlight | fixed `DirectionalLight`, colour `#FFF2DD`, intensity `2.9`, fixed direction `(-0.46, 0.78, 0.43)` |
| Ambient / sky fill | `HemisphereLight` `1.05` (sky `#BFE3FF`, ground `#55663F`) + `AmbientLight` `0.12` |
| Shadows | PCF soft shadows, `radius` 1–2.5, `normalBias 0.02`, map 512 / 1024 / 2048 by tier; the shadow camera follows the player so bridges cast shadows too |
| Image based lighting | `PMREMGenerator.fromScene()` over a procedural gradient sky with a sun disc — gives water, ice and crystal real reflections |
| Anti-aliasing | MSAA on Medium/High (`antialias:true`), off on Low |
| Water | `metalness 0.28`, `roughness 0.11`, `envMapIntensity 1.35`, sun glints, animated swell |
| Terrain | higher-resolution vertex-coloured landform, per-vertex sun/slope grading, baked ambient occlusion term, worn dirt paths on Starter |
| Materials | bark/stone/leaf now have roughness, small metalness and env intensity instead of matte flats |
| Colour grading | natural palette, sky/horizon/fog tuned per island; no bloom, no neon, no oversaturation |
| Post effects | intentionally none — a bloom pass is the fastest way to burn a mid-range phone battery |

---

## 5. Priority 5 — camera and animation

- Pivot raised to **1.5 m**, default distance **6.6 m**, FOV **58°** → the character occupies about
  **24 %** of the screen height (spec 18–25 %), asserted by `playerScreenFraction()`.
- Horizontal drag orbits 360°, vertical drag looks up/down, both from one delta with shortest-arc yaw
  wrap and pitch clamped to ±65° (Batch 12 code, kept and re-tested).
- Camera collision: ground/terrain clearance plus an occlusion ray against placed objects; the camera
  never enters the island or a bridge deck.
- Follow smoothing is frame-independent; the sun's shadow camera is re-centred on the player each
  frame.

## 6. Priority 6 — performance and compatibility

- Quality tiers Low/Medium/High (`src/features/quality.ts`, device-local storage + Settings row +
  a HUD button that cycles tiers): pixel-ratio cap 1.0 / 1.35 / 1.6, shadows 512 / 1024 / 2048,
  terrain 16×48 / 22×64 / 32×88, grass 80 / 140 / 220 tufts, environment map off on Low.
- Adaptive resolution: after ~1.5 s of frames slower than 38 fps the render scale steps down to 0.7
  and recovers slowly — the intended graceful fallback.
- One shared character material, instanced grass, reused tree/rock geometry, frustum culling left on,
  and full disposal on exit (character geometries + material, PMREM target, lights, renderer).
- Placement/inventory untouched: the same `placeFromInventory` / `liftPlacement` paths, the same
  global inventory and per-island layouts. Only the player's collision radius (0.30 m from the 0.55 m
  shoulders) and placement reach (1.4 m) changed to match the new body.

---

## 7. Verification

```
npx tsc --noEmit     clean
npm test             197 tests, 197 pass, 0 fail  (~6.2 s)
npm run build        tsc + vite build + PWA, 68 offline assets
```

New test files: `tests/batch13-controls.test.ts` (11), `tests/batch13-player.test.ts` (11),
`tests/batch13-daylight.test.ts` (5), `tests/batch13-quality.test.ts` (5),
`tests/batch13-integration.test.ts` (6). Updated: `tests/batch8-living.test.ts` (the weather test now
asserts permanent daylight). The other 159 tests from Batches 1–12 are unchanged and still green,
including inventory ownership, placement, island unlocking and persistence.

### Device-only checks that could not be verified here

1. Actual WebGL rendering (no GPU/Chromium in this build environment): shader compilation, shadow
   quality, PMREM reflections, material look on a real Adreno/Mali GPU.
2. Real frame rate and the adaptive-resolution trigger on a mid-range phone.
3. Touch feel of the joystick and camera (dead zone size, sensitivity) under a thumb.
4. The new character's silhouette on a physical screen, including the clearcoat highlight.
5. APK installation and the Android orientation/immersive plugins.

Everything above is logic-verified and build-verified; the five items are physical-device checks.

---

## 8. Modified and added files

**Added**

```
src/features/controls.ts          camera-relative movement, turning, framing maths
src/features/daylight.ts          fixed sun/sky rig, PMREM environment, renderer configuration
src/features/player.ts            1.80 m cyan character, procedural animation, ground alignment
src/features/quality.ts           Low/Medium/High profiles and device-local persistence
tests/batch13-controls.test.ts    joystick directions, camera matrix, framing
tests/batch13-player.test.ts      dimensions, material, animation states, ground contact
tests/batch13-daylight.test.ts    permanent daylight, no weather system anywhere
tests/batch13-quality.test.ts     graphics tiers, storage, performance guards
tests/batch13-integration.test.ts view-island entry, HUD, placement, inventory compatibility
docs/BATCH13-WORK.md              this document
```

**Modified**

```
src/features/game3d.ts     renderer/HDR setup, daylight rig, weather and night removal, new player,
                           movement integration, animation, camera pivot, materials, terrain, water,
                           island identity props, adaptive resolution, quality action, disposal
src/features/island.ts     weather overlay → static daylight, quality HUD button
src/features/settings.ts   graphics quality row, version string
src/main.ts                graphics setting handler; weather/day-night handlers removed
src/data/living.ts         weather/day-night API deleted, Living world panel simplified
src/data/state.ts          schema forces sunlight/day/daylight; legacy weather ignored
src/types.ts               world weather/phase/dayNightAuto narrowed to daylight literals
src/styles/main.css        dead weather/night rules and keyframes removed, day overlay + quality button
tests/batch8-living.test.ts weather test replaced with a permanent-daylight assertion
package.json, package-lock.json  version 1.0.0-beta.7
```

**Not modified:** habits, completions, rewards, shop, purchases, backup/restore, navigation, Android
project files, any `.github/workflows` file in the repository.
