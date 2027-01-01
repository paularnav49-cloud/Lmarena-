# Batch 14 — Golden Hour graphics and world realism overhaul

**Version:** `1.0.0-beta.8` · **Base:** Batch 13 (`1.0.0-beta.7`, `main` @ `af8dfc6`) · **Scope:** the
existing **View Island** landscape environment, upgraded in place.

HabitIsland → My Island → **View Island** → the same `island-viewer` route → the same `startGame3d`
scene. No new tab, no second 3D screen, no new Activity, no replacement app. Habit tracking,
completions, rewards, shop, inventory, placement/removal/reposition, island unlocking, backup and
settings keep working exactly as before.

Everything below was produced, compiled and tested in this workspace. Where a technique cannot be
verified without a GPU/device, it says so instead of claiming a result (see §12).

---

## 1. Permanent golden hour (spec section 2)

`src/features/daylight.ts` now describes **one fixed moment of light** with no time input at all:

| Item | Value | Note |
| --- | --- | --- |
| Sun direction | `(-0.62, 0.42, 0.66)`, normalised | ≈ 24° above the horizon, low and warm |
| Sun distance | 70 m | long, soft shadow projection |
| Sun colour / intensity | `0xffd7a3` / `3.05` | golden-yellow, not orange |
| Rim light | `0xffe6bd` @ `0.55` from `(0.58, 0.34, -0.74)` | golden edges on foliage and the character, no shadow map |
| Sky / horizon | `0x93c9ee` / `0xf6e3c4` | light blue with a cream-gold horizon |
| Hemi / ambient | `0.92` (`0xdcecff` / `0x6a6244`) / `0xfff1dc` @ `0.14` | warm highlights, cooler shadows |
| Exposure | `1.06` | balanced, no clipping |
| Fog | `0xd9dfe2`, 80 → 300 m | aerial depth only, no weather |

`createEnvironment()` builds the PMREM environment from a warmer gradient whose horizon now lerps to
the golden-cream band, so metal, water and the character shell pick up real golden reflections.

`createDaylight()` takes **no date and no time**: calling it twice returns an identical rig (asserted
in `tests/batch13-daylight.test.ts`). There is no sunset transition, no moving sun, no afternoon
cycle, no night, and no rain/snow/storm code path anywhere in the app. The stale
`data-weather="sunshine"` marker and the 11 leftover weather/night CSS rules (`[data-weather="fog"]`,
`[data-phase="night"]`, …) were removed.

## 2. HDR-style rendering (spec section 3)

Honest wording: this is an **HDR-style pipeline** (ACES filmic tone mapping + sRGB output + PBR
lighting + PMREM environment + soft shadows), **not** hardware HDR. The Android webview is not put
into an HDR display mode, and the renderer is not asked for `HDR` framebuffers.

- ACES filmic tone mapping, exposure `1.06`, `outputColorSpace = SRGBColorSpace`.
- `PCFSoftShadowMap`, one 512/1024/2048 shadow map by tier, `rim.castShadow = false`.
- Directional + hemisphere + ambient trilight tuned for warm highlights / cool shadows.
- AO-equivalent: the terrain is vertex-coloured with darkened gullies, thin dark rims under props and
  a **contact shadow disc** under the character (`opacity 0.34`, follows the ground, never the model).
- Roughness variation per material class (soil `0.95`, wood `0.78`, leaves `0.74`, stone `0.8`,
  water `0.07`), bump/normal detail on the character shell (`bumpMap` grain) and on water
  (`normalMap` grain, `normalScale 0.3`).
- Anti-aliasing on medium/high (`antialias: true`), off on low with a higher pixel ratio instead.
- No bloom pass, no `EffectComposer`, no CSS `filter`/`sepia`/`saturate` on the 3D viewer — the golden
  hour is real light, not a filter (asserted in `tests/batch14-integration.test.ts`).

## 3. Real-world scale (spec section 4)

`src/features/scale.ts` is the single source of truth, in metres. Each category has **its own band**;
the island group is never multiplied as a whole (asserted).

| Category | Band | In the scene |
| --- | --- | --- |
| Player | 1.80 tall · 0.55 shoulders · 0.35 depth · 0.70 arm · 0.90 leg | `player.ts` (`PLAYER_SPEC`) |
| Starter house | peak 5.5 · 7 wide · 6 deep · walls 3.4 · door 2.15 × 0.95 · windows 1.15 × 1.3 · 0.9 plinth | built in `game3d.ts` from `HOUSE` |
| House : player | **3.06×** | `HOUSE_TO_PLAYER`, asserted 2.9–3.2 |
| Trees | small 3–4 · medium 5–7 · large 8–12 | `treeHeight(size, seed)` |
| Grass | 0.10–0.40 | tuft geometry (`vegetation.ts`) |
| Bushes | 0.6–1.5 | `BUSH_BAND` |
| Rocks | 0.3–2 | `ROCK_BAND` |
| Bridge | 3.5 wide · railing 1.1 · plank 0.42 | `BRIDGE`, plank deck in `game3d.ts` |
| Farm plot | 1.5–2 m wide (1.7 m bed) | `PLOT` |

Collision radii come from `collisionRadius(category, size)`, so the walkable world, the placement
test and the camera respect the bigger objects. Saved transforms are untouched: the player spawn,
placement mapping `posX = (p.x - 3.5) * 1.25` and the stored tile coordinates are unchanged, so
existing placed objects survive the upgrade.

The house moved to the north rim (`(0, -7.4)`, door facing the island centre) so a 7 × 6 m building
no longer overlaps the 8 × 8 placement grid; the pond moved to the south-east rim with a stony rim.
Both are covered by collision circles, and the house is a camera occluder (raycast pull-in).

## 4. Textures (spec section 5) — procedural, bundled, offline

`src/features/textures.ts` paints `CanvasTexture`s at runtime: grain, wood, bark, leaves, rock, roof
tiles, plaster, furrow, soil, grass, sand, snow, ice, crystal, lava. Seeds come from a deterministic
`mulberry32` stream per kind; nothing is fetched (`fetch`, `http`, `import()` are absent — asserted).
Resolution follows the quality tier: **128 px (low) / 256 (medium) / 512 (high)**, repeat wrapped.
`surfaceMaterial()` falls back to the flat colour when a canvas is unavailable, so gameplay never
depends on the texture path.

- Terrain: per-theme map (grass / sand / snow / rock / crystal) + existing vertex-coloured multi-green
  relief, so transitions stay organic instead of tiled.
- Trees: `bark` texture on the trunk, 3–5 overlapping icosahedron canopies from `canopyOffsets()`
  with per-tree offsets, sizes and a rotated silhouette — layered foliage with dark interiors and
  sun-facing highlights from the rim light.
- Grass: `grassTuftGeometry()` builds 4–7 bent, tapered blades per tuft with per-vertex green/olive/
  gold colours, anchored at y = 0. Two `InstancedMesh` rings (60 % near, 40 % far) at
  80/140/220 tufts per tier.
- House: plaster walls, tiled roof slopes with a ridge cap, fascia, gable ends, corner posts, framed
  windows with glass, a 2.15 × 0.95 door with frame and two stone steps, masonry plinth.
- Farm plots: 1.7 m bed with `furrow` soil texture, four furrows, a wood rim, ground level (the old
  floating disc is gone) and taller crops.
- Bridges: individual planks (0.5 m, visible gaps, tiny per-plank tilt), plank underbeam, 1.1 m rail
  with a mid rail and 9 posts per side.
- Rocks: `irregularRockGeometry()` — seeded vertex wobble so no two rocks match.
- Water: physical material with clearcoat, `normalMap` grain and the existing sine ripple; reflections
  of the golden sky come from the PMREM environment. Blue-green, not neon.

## 5. Wind (spec section 6)

`src/features/wind.ts` patches `#include <begin_vertex>` with a two-octave sine, weighted by
`max(0, transformed.y - uWindBase)` so **trunks and roots stay anchored** and only the upper geometry
moves. Phase is derived from the instance/world XZ, so every tree and tuft waves on its own and an
`InstancedMesh` needs no per-instance uniform. One shared `windClock` uniform is advanced **once per
frame** (`tickWind(now/1000)`), and `customProgramCacheKey` keeps the variants separate. Amplitudes
are 0.035–0.055 m: a breeze, not a gale. There are no seasons, gusts, particles or weather systems.

## 6. Character (spec section 7)

- Same cyan-blue (`0x1e9bf5`), same proportions (1.80 / 0.55 / 0.35 / 0.70 / 0.90), genuine 3D
  capsule/sphere rig — no sprite, no billboard.
- Batch 14 material: **satin**, not plastic — `roughness 0.52`, `clearcoat 0.22`,
  `clearcoatRoughness 0.35`, `envMapIntensity 0.9`, `metalness 0.02`, plus a subtle `grain` bump map
  (`bumpScale 0.0045`).
- New joint caps: deltoids, elbows, wrists, thumbs, hips, knees, ankles, toes — the silhouette reads
  as connected limbs rather than floating capsules.
- Motion: idle (breathing folded into `scale.y`, no body bob), walk, run, turn, and the new
  `airborne`/`airBlend` take-off pose and `landing` squash (1 → 0 at 4/s). Ground contact comes from
  `alignToGround()` on the terrain normal, so feet never sink or float.

## 7. Jump (spec section 8)

`src/features/jump.ts`: `GRAVITY 19.6 m/s²`, `JUMP_HEIGHT 1.15 m`, `JUMP_VELOCITY = √(2gh) ≈ 6.72`,
sub-stepped at 1/120 s, height clamped at ≥ 0 (never inside the terrain), `tryJump()` refuses while
airborne → **one jump per tap, no mid-air repeat**. Flight time ≈ 0.69 s. The HUD gets one round,
semi-transparent Jump button (▲) in the lower-right, clear of the hint, inventory and camera strip,
with a 56 px variant on short landscape screens.

## 8. HUD fix (spec section 9)

The graphics indicator was in normal flow with no position rule, so it rendered on top of Exit.
`.game-quality` now has its own absolute slot **below** Exit (`top: calc(max(12px, safe-top) + 44px)`,
same 14 px left edge) and `.game-jump` owns the lower-right. `tests/batch14-hud.test.ts` checks the
CSS boxes and simulates 800×360, 915×412, 740×360 and 1280×800 landscape screens to prove the jump
button clears the centred inventory and stays inside the short rows.

## 9. Islands (spec section 10)

One rig, one golden hour, six terrains: Starter (warm grass, soil, house, trees, pond), Forest (dense
canopy, bark, light through the gaps), Desert (sand texture, dunes, sparse props), Snow (snow texture,
ice sheets, warm reflections, **no snowfall**), Volcanic (dark rough rock, static emissive lava seams
with `toneMapped:false` and no light sources), Crystal (reflective shards, `clearcoat 0.85`).

## 10. Performance (spec section 11)

Atlas-style cached textures per tier, `InstancedMesh` grass, shared materials (`sharedWood`,
`barkMat`, `sharedLeaf`, `sharedStone`, `trimMat`, `roofMat`, `plasterMat`, `soilMat`, `sharedWater`),
one shadow-casting light, `rim.castShadow = false`, frustum culling by default, camera raycast limited
to placements + one house group, adaptive `pixelScale` 1 → 0.7 after 90 slow frames, and no timers,
particles or per-frame allocations in the wind path. All tiers keep the golden hour, the character,
the controls, the jump and every mechanic.

## 11. Regression (spec section 12)

`npm test` → **240 tests, 240 pass** (43 new in Batch 14). `tsc --noEmit` clean. `npm run build` →
68 PWA assets. The full app still has one `startGame3d` mount point, one Island tab, habit state in
`AppState`, and the daylight schema (`weather: 'sunshine'`, `phase: 'day'`, `dayNightAuto: false`).

## 12. Limitations and device-only checks

Cannot be verified in this sandbox (no GPU, no Chromium, no Android device):

- How the golden-hour grade *looks* on a real screen (colour taste, exposure on OLED vs LCD).
- Frame rate and battery on an ~8 GB mid-range phone; only the structural guards are proven.
- Touch feel of the jump button and joystick, and whether the 64 px circle is comfortable on a
  specific phone.
- Camera occlusion feel around the house at every yaw.
- Android build success (Gradle runs in CI, not here) — see the workflow inside the ZIP.
- Canvas texture appearance on old webviews (the fallback path is tested; the painted result is not).

Nothing above is claimed as verified.

## 15. Bridge access fix (reported after the first Batch 14 build)

**Symptom.** You could not walk to another island: the character stopped dead at the coast instead of
stepping onto the planks.

**Cause 1 — the shoreline ring won over the deck (this predates Batch 14).** `groundAt()` tested the
active island first: anything inside `ISLAND_RADIUS` (12.1 m) was "island", with `walkable` only up to
`WALK_RADIUS` (11.8 m). The deck starts at `BRIDGE_SHORE` (11.6 m), i.e. *inside* that ring, so the
0.55 m strip between 11.8 m and 12.15 m was unwalkable and the bridge branch was never reached: the
player hit an invisible wall ~0.35 m short of the planks, on every island, in every direction.

Fixed in `src/data/worldmap.ts`: `groundAt()` now returns the walkable island disc up to
`WALK_RADIUS`, then tests the bridge decks, and only then reports the unwalkable coastal ring. The
locked-barrier behaviour is unchanged.

**Cause 2 — the new house stood across the north bridge.** The 7 × 6 m starter house had been placed
at `(0, -7.4)`, and its five collision circles (r 2.15) covered the whole north corridor, sealing the
only route to the forest island. Moving it alone was not enough: a single later decoration could do
the same thing, so the rule is now structural.

- `src/features/placements.ts` owns the house and pond positions, their rotated collision circles, a
  keep-clear disc around every bridge mouth (`deck half-width + 1.8 m`) and the pruning helper.
- The house moved to `(-6.9, -6.9)`, door facing the middle of the island, clear of all four mouths.
- The scene skips scenery inside those discs and then prunes the whole solids list, so nothing static
  can ever be parked on a bridge approach again.
- The walkable deck width is now the same **3.5 m** the planks are drawn with (`BRIDGE_WIDTH` matches
  `BRIDGE.width`), so you no longer fall off the visual edge of the bridge.

**Proof.** `tests/batch14-bridge-access.test.ts` (9 tests) floods a 0.25 m grid with the real
`walkableAt()` rules plus the real obstacle list and walks from the middle of the starter island to
**all four** bridge mouths, across an unlocked bridge onto the forest island, and back across after
the island hand-over. One test deliberately rebuilds the old `(0, -7.4)` house and asserts the north
bridge becomes unreachable — so the suite fails if this regresses.

## 13. Files

**Added**

```
src/features/textures.ts        procedural canvas atlas, seeds, surface materials, cache/dispose
src/features/wind.ts            shared wind clock, vertex sway patch, presets
src/features/scale.ts           metres, per-category bands, collision radii, bridge/plot constants
src/features/jump.ts            gravity, jump height, sub-stepped integrator, world height
src/features/vegetation.ts      grass tuft geometry, irregular rocks, canopy offsets
tests/batch14-scale.test.ts     7 tests — bands, house : player ratio, per-category collision
tests/batch14-textures.test.ts  6 tests — procedural/offline, tiers, fallbacks, tuft/rock geometry
tests/batch14-wind.test.ts      5 tests — clock, patch idempotence, presets, anchoring
tests/batch14-jump.test.ts      5 tests — gravity bands, apex, single jump, no clipping, wiring
tests/batch14-hud.test.ts       5 tests — quality slot, jump button, aspect ratios, no weather HUD
tests/batch14-integration.test.ts 6 tests — golden hour on all tiers/islands, single screen, satin rig
tests/batch14-bridge-access.test.ts 9 tests — deck width, mouth keep-clear, walk simulation to every bridge
src/features/placements.ts     house/pond constants, rotated collision circles, bridge-mouth keep-clear
docs/BATCH14-WORK.md            this document
```

**Modified**

```
src/features/game3d.ts     golden-hour materials and textures, 7x6x5.5 m house + steps/windows/roof,
                           tiled pond rim, metre-scaled trees/bushes/rocks, instanced grass, plank
                           bridges, ground-level furrowed plots, theme decor (lava, crystal), camera
                           occlusion, jump physics + action, wind clock, camera-relative movement kept
src/features/daylight.ts   low golden sun, rim light, warmer environment gradient, retuned sky/exposure
src/features/player.ts     satin shell + grain bump, joint caps, airborne/landing animation
src/features/island.ts     Jump button, weather marker removed
src/styles/main.css        quality pill slot, round jump button, weather/night rules removed
src/features/settings.ts   version 1.0.0-beta.8
tests/batch13-daylight.test.ts  golden-hour sun assertions, word-boundary rain check
tests/batch13-player.test.ts    satin roughness bounds
tests/batch8-browser.cjs        stale "night" expectation → "day"
package.json, package-lock.json version 1.0.0-beta.8
```

**Not modified:** habit data and tracking, completions, streaks, rewards, shop, purchases, backup and
restore, navigation, Android project files, any `.github/workflows` file already in this repository
(the delivery workflows ship in the ZIP only).

## 14. Build, test and delivery

```
npx tsc --noEmit      clean
npm test              240/240 pass  (~8 s)
npm run build         68 offline assets, dist/ written
zip                   248 files, 751 KB  (HabitIsland-Batch14.zip)
```

CI on the code in this ZIP: workflow run **52908735045** — **success**, all 11 steps green
(unzip/validate, Node 22, Java 21, Android SDK, signing key, `Build web app, APK and AAB`, SHA
fingerprints, artifact upload). Branch `arena/c9f51e56-lmarena`, commit `5d8a6e9` (later commits only touch this document), PR #7.
The first Batch 14 run (**52907836513**) built commit `0b5f584`, before the bridge-access fix below.

The ZIP contains the whole project (sources, native Android project, assets, tests, docs) plus
`.github/workflows/build-apk.yml`, which installs, builds, tests and uploads the debug APK as a run
artifact. The **separate** workflow that unzips the archive into a repository is delivered outside the
ZIP as `delivery/HabitIsland-Batch14-extract-project.yml` (manual dispatch, takes `archive_path`,
validates `capacitor.config.ts` / `package.json` / `src`, republishes the extracted tree as an
artifact). No workflow inside `.github/workflows` of this repository was created or edited for this
batch.

**Note on CI:** re-running an old workflow run rebuilds that old commit. Use the newest run, or
*Run workflow* on `main`, to get a build of this batch.
