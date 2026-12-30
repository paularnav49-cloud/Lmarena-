# Batch 11 — 3D gameplay improvements

## Work completed
- Replaced stacked flat terrain discs with a radial, vertex-colored rolling land mesh over a natural island edge and visible sand shelf.
- Added an animated broad water mesh, deterministic biome perimeter props, instanced grass, and starter home/pond landmarks that avoid saved object clearances.
- Added themed per-item procedural geometry for trees, flowers, benches, water features, buildings, bridges and rocks/statues. Saved per-island object coordinates remain the source of placement transforms.
- Rebuilt the player as separate rounded head, narrow torso, articulated arms/forearms/hands, legs/knees/feet, plus a soft contact disk. Added idle/walk/run limb cycles and directional facing.
- Added terrain-height following, vertical gravity/ground clamp, invalid-position recovery, island-radius bounds and solid prop collision.
- Completed orbit camera yaw and pitch (up/down), behind-player movement-relative joystick, smooth follow, terrain and placed-object camera clipping checks, saved camera orientation, and reset-to-behind-player control.
- Added animated rain/snow particles, leaf-shaped instanced falling leaves, rain cloud clusters, night stars, fog distance, four more distinct time palettes and theme-specific island palettes.
- Redesigned landscape HUD with immersive system-bar plugin on Android, exit/reset/help/Bag controls, short auto-hiding help, bottom-center collapsible inventory, placement feedback, and interaction highlighting/menu.
- Lazy-loaded the 3D runtime so the main app bundle remains about 162 kB minified; Three.js game chunk is about 533 kB minified (~138 kB gzip).
- Kept existing local game state, per-island layout and item IDs; no online features or transaction changes.

## Automated testing actually performed
- `npm run build`: passed TypeScript, Vite production and PWA build. Build reports only the existing static/dynamic state import warning and the isolated game chunk >500 kB warning.
- `npm test`: 96/96 passed.
- `npm run test:extraction`: 8/8 passed.
- `HABITISLAND_URL=http://127.0.0.1:4175 npm run test:browser:batch11`: passed in headless Chromium with software WebGL. It checked WebGL startup, multi-sweep (>360°) yaw persistence, vertical drag/pitch persistence, joystick movement persistence, camera reset, shop item placement/removal from inventory, bag collapse, and exit route; no browser page errors were reported.
- Existing browser regression suites `batch4`, `batch5`, `batch7`, and `batch8` were also run and passed individually after updating stale checks for the new game viewer and labels.
- This Chromium test is a desktop browser simulation, not an Android device test. The native plugin methods are not exercised by it.
- `bash android/gradlew assembleDebug` was attempted earlier in this workspace but the available Java 21 runtime has no `javac` compiler. This environment cannot verify an APK build. GitHub Actions uses a full Temurin JDK and remains the APK build route.

## Manual APK/device verification still required
- Confirm orientation and Android immersive status/navigation bars on target OS versions, including cutouts/gesture navigation.
- Check actual low/mid-range FPS, GPU compatibility, shadows, scene clarity, 360° drag feel and vertical look limits.
- Verify hardware touch double-tap selection on placed objects, object menu actions and relocation inventory IDs.
- Verify per-island player/camera persistence across process death and existing backup restore.
- Verify every weather/time state visually on device and change automatic settings while gameplay is open.

## Known limitations and honest gaps
- Gravity is a lightweight vertical-velocity/terrain-height clamp, not a full rigid-body physics engine. Terrain uses a deterministic height function rather than collider meshes; small slopes are followed but there is no physics-engine contact solver.
- The scene uses procedural, low-poly interpretations rather than exact 3D versions of each 2D SVG. Existing pets are represented by lightweight low-poly forms; they are not detailed animated companion models.
- Clouds are represented for rain; there is no dedicated cloudy weather enum in the current app state. Existing weather options are honored; `sunshine`, `rain`, `fog`, `snowfall`, and `falling-leaves` are supported.
- Weather/time are sampled when the game opens; changes made elsewhere show on next entry, rather than being live editable within the landscape HUD.
- Player/camera persistence is local to the device's WebView storage and is not included in JSON backup contents. Existing backup schema/data is unchanged.
- FPS target and Android API compatibility cannot be certified without physical device testing. WebGL is required; no Canvas fallback is provided.

## Files changed
- `src/features/game3d.ts`
- `src/features/island.ts`
- `src/data/living.ts`
- `src/main.ts`
- `src/styles/main.css`
- `android/app/src/main/java/com/habitisland/app/GameOrientationPlugin.java`
- `android/app/src/main/java/com/habitisland/app/MainActivity.java`
- `package.json`, `package-lock.json`
- `tests/batch11-browser.cjs`
- `tests/batch7-browser.cjs`, `tests/batch8-browser.cjs`
- `.github/workflows/build-apk.yml`, `.github/workflows/extract-project.yml`

## Dependencies
- No new dependencies this batch. Existing Batch 10 additions retained: `three` and `@types/three`.
