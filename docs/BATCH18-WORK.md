# Batch 18 — High-Quality Materials & Environment

**Version:** `1.0.0-beta.11` (schema unchanged — Batch 18 persists nothing new) · **Branch:** `arena/c9f51e56-lmarena`
**Scope:** materials, textures, foliage, water, props, pet surfaces and inventory icons. The same **View
Island** scene, upgraded in place: no new tab, no second renderer, no gameplay/controls/camera/layout/shop
changes, no removed project file, no skinned humanoid or pet skeleton work, no post-processing stack, no
audio, no weather or day/night system.

Automated verification in this workspace:

| Check | Result |
| --- | --- |
| `npx tsc --noEmit` | clean |
| `npm test` | **326 pass / 0 fail** (312 inherited + 14 new in `tests/batch18.test.ts`) |
| `npm run build` | OK — 68 offline assets, cache `habitisland-3754584524cf`, bundle 816.49 kB (228.39 kB gzip) |
| `npm run measure:scene` | builds the real scene at all three tiers (§8) |
| `npm run bake:materials` | 28 families × up to 6 maps baked offline (§9) |
| CI run `build-apk.yml` | **success** — tests + web build + signed APK on the runner (run 52980656118) |

FPS, GPU memory, sharpness at distance, moiré, alpha-foliage edges and real device texture upload are
**not** claimed as verified here; §10 lists exactly what still needs a phone.

---

## 1. The material pipeline

`src/features/textures.ts` was rewritten as a **bake-one-height-field, derive-every-map** pipeline. For each
surface family there is a single periodic height field (`heightAt(kind, u, v, seed)`), sampled once at a
working resolution, and every other map is derived from that one field:

| Map | How it is derived | Notes |
| --- | --- | --- |
| albedo | palette blend driven by height + a blurred-field AO term | stays near-neutral so `material.color` can tint shared maps |
| **normal** | **Sobel over the wrapped height field**, tangent-space RGB, `z > 0` | never the height map, never a bump/height texture |
| roughness | base roughness ± height curvature | monotone, linear space |
| metalness | base metalness ± height (metals only) | only allocated when the family is metal |
| emissive | thresholded height, family-specific tint | lava + crystal only |
| height | the field itself | diagnostic / displacement only, **never bound as `normalMap`** |

All noise is lattice-periodic (`noise2` wraps at integer lattice points), so every map tiles seamlessly with
`RepeatWrapping`. Seeds come from `textureSeeds()`, so a family's look is deterministic across sessions.

Working resolutions (all with mipmaps): albedo = tier size, normal = ½, roughness/height/metalness = ¼,
emissive = ½. A **budget guard** caps albedo at 512 px for every family except the six the camera gets close
to (`detail`, `bark`, `leaves`, `rock`, `sand`, `snow`), which keep the tier size. This is what makes the
high tier affordable (§8).

`surfaceMaterial({kind, color, roughness, metalness, repeat, size, bump, emissive, ...})` is the single
entry point used by the scene, tools, decorations and pets. It binds `map`, `normalMap` (+`normalScale`
from `bump`), `roughnessMap`, `metalnessMap` and `emissiveMap`, shares map sets through `materialMaps()` and
falls back to **flat colour with no canvas at all** when `document` is missing (tests/SSR) or a canvas call
throws.

One pre-existing defect was found and fixed on the way: the island lake material bound an **sRGB albedo as
its normal map** (`texture('grain',128,8)`). It now binds `normalTexture('water',128,8)`.

## 2. Ground and biomes

The land is one `MeshStandardMaterial` (`kind:'detail'`, neutral, repeat 9–12) with vertex colours blended
per vertex from five pigments: base grass, dry growth, rock (slope-driven), shore sand (distance-to-water
driven) and the path overlay. Two octaves of large-scale variation keep the island from reading as a single
hue, and the old baked-AO term is retained. The detail map is deliberately bright (≥ ~0.78) and low
contrast, because it multiplies the vertex colour: it adds grain, it does not shade the island.

Pebbles/stones are a fourth instanced mesh (20 / 44 / 72 by tier), half of them gathered along the beach,
skipping saved placements.

## 3. Grass

`vegetation.ts` paints a **6-clump grass atlas** (512 px, tapered bent blades with a highlight edge, one
row, 3 % gutters) and `grassCardGeometry(variant)` emits two crossed quads that sample exactly one cell.
The field is three `InstancedMesh`es (one per variant), so the whole grass carpet is **3 draw items** plus
the pebbles, and each instance carries its own tint (`instanceColor`) for dry/fresh variation. The existing
`applyWind` shader is preserved unchanged, so the GPU wind, LOD bands and near/far fields still work.

`alphaTest: 0.42`, `transparent: false`, `side: DoubleSide`, mipmaps on. Cards replace 7-blade tufts at
medium/high; **low keeps the old tuft geometry** (no atlas, no alpha test) so the cheapest tier stays cheap.

## 4. Trees

`buildTree` keeps the canopy-first trunk logic, but the solid icosahedron blobs shrink to 66 % and are
surrounded by **alpha-tested leaf cards** (`canopyCardGeometry`: three crossed cards per blob, UVs drawn
from a 4-cluster leaf atlas, 2×2 grid). The core still casts the shadow and prevents a hollow crown; the
cards break the spherical silhouette. Cards and grass share the wind shader; the leaf material is created
once and shared by every tree.

## 5. Water

The ocean shader (still one `ShaderMaterial`, still four analytic wave trains) gained:

- **two scrolling samples of a seamless chop normal map** at different scales (0.032 and 0.086) drifting in
  opposite directions, added to the analytic normal — this is what stops the pattern reading as scrolling
  cloth;
- **non-uniform foam**: a noise field drives both the band width and the lace (`1 - smoothstep(0.1, 2.6 + noise*2.4, d)`),
  plus a soft wash outside the band and whitecaps on the crests;
- **shallow-water caustics**: interference of the two noise samples, faded out by 10 m depth;
- specular exponent varying with the foam noise instead of a constant 120.

`createCaustics()` (new `src/features/caustics.ts`) adds a five-row ring that follows the real terrain from
4.5 m inland to just past the coast, shaded by two scrolled samples of the shared foam noise. It is
additive, `depthWrite: false`, one draw call, faded at both edges so it never looks like a decal.

When the textures are unavailable (no canvas), the shader receives 1×1 fallback `DataTexture`s (flat normal,
mid foam), so it can never sample an unbound sampler.

## 6. Props, tools and pets

- `toolmodels.propMaterials()` now binds real map sets: `wood` (grain along V → along the handle), `steel`,
  `iron`, `rock`, `fabric`, `leather`, `plaster`, plus a physical `crystal` with normal + emissive maps.
- `decor.ts` is new and holds **one builder for every placeable object** (`buildDecorModel`) plus a shared
  palette (wood, leaves, stone, gold, ceramic, glass, glow, cloth). `game3d` and the Bag icon use the same
  function, so the icon is literally the object.
- `pets3d.ts` is new: per-species materials (`fur`/`shell`/`scales` map sets, lit belly, muzzle, nose,
  glossy eyes with catchlight, inner ears, turtle shell, dragon horns/fins + subtle glow). Proportions and
  the roaming motion state machine are unchanged — no skeleton, no skinning, no fur shells.

## 7. Inventory icons

`objicons.ts` renders each real 3D model **once** into a 128 px transparent PNG with an offscreen
`WebGLRenderer` (key light + cool rim + hemisphere fill, ACES tonemapping), frames it from its bounding box,
and caches the data URL in memory and in `localStorage` (versioned prefix, 180-entry cap, silent on quota).
Tools, pets, resources and consumables use it; decorations keep their hand-drawn SVGs. If WebGL is missing
the module returns `''` and the existing emoji glyph is shown — icons can improve a screen, never break one.
Nothing renders per frame and nothing renders during play.

## 8. Measured before / after

Method: `npm run measure:scene` builds the **real** scene via `startGame3d` in jsdom with an injected
renderer that never touches WebGL, then walks the scene graph. "Before" numbers come from the same probe run
against `git HEAD` in a detached worktree. `textureMbRaw` is a raw RGBA+mip estimate over the textures
actually attached to materials, and includes the PMREM environment map (1024 px at medium, 2048 px at high);
`libraryMb` is the texture library's own accounting.

| Tier | | meshes | instanced | alpha-tested mats | unique materials | unique textures | library MB | raw texture MB | triangles |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| low | before | 549 | 2 | 0 | 82 | 15 | — | 6.8 | 49,294 |
| low | **after** | 550 | 2 | 0 | 84 | 47 | 8.4 / 48 budget | 9.7 | 50,334 |
| medium | before | 556 | 2 | 0 | 82 | 14 | — | 21.5 | 104,014 |
| medium | **after** | 570 | 4 | 14 | 85 | 49 | 28.2 / 96 budget | 33.0 | 104,146 |
| high | before | 564 | 2 | 0 | 82 | 14 | — | 77.8 | 194,048 |
| high | **after** | 578 | 4 | 14 | 85 | 49 | 50.6 / 160 budget | 71.4 | 193,280 |

Honest reading of these numbers:

- **Textures per surface went from 1 to 3–5** (the whole point of the batch), so the texture count rises at
  every tier while the *library* stays inside its tier budget. At high tier the raw total is **lower** than
  before (77.8 → 71.4 MB) because the new normals/roughness are quarter-resolution and non-hero albedo is
  capped at 512 — a single 1024 albedo per family was worse than a full map set at mixed sizes.
- **14 alpha-tested materials** at medium/high = 3 grass variants + 11 canopy card meshes; they did not exist
  before. Low tier intentionally stays at 0 (tuft fallback).
- **Instanced meshes 2 → 4** (three grass variants + pebbles), so the grass carpet is still three draw items.
- Triangles are essentially flat (+1,040 low, +132 medium, −768 high) because two card quads per tuft
  replaced 7 blade clusters and canopy cards were added.
- **Draw calls were not measured.** The probe counts objects, not GPU submissions, and shadow passes multiply
  them on device. No atlas draw-call win is claimed.

## 9. Offline bake

```
npm run bake:materials                       # 256 px, all 28 families
npm run bake:materials -- --tiers 256,512,1024 --out build/materials
npm run bake:materials -- --kind bark,rock   # one or two families
```

`scripts/bake_materials.mjs` imports the runtime `paintPixels()` (the pure pixel stage that `paintMaps()`
rasterises) and writes `albedo/normal/roughness/metalness/emissive/height.png` per family plus a
`manifest.json`. The PNG writer is ~60 lines of `node:zlib` + CRC, so the bake needs no native canvas and no
image dependency, and it cannot drift from what ships. Output goes to `artifacts/materials/` (git-ignored,
excluded from the delivered archive).

## 10. Device-only verification

Not measured here, and asserted nowhere: **frame rate** on real hardware at each tier; **real GPU texture
memory** (the figures above are estimates); **sharpness and moiré** of ground/swatch maps at distance;
**alpha-foliage edges** (mip cutout, halos, sorting artefacts) especially on the grass horizon; **normal-map
strength** as it reads under the fixed golden-hour rig; **ocean** foam and caustic visibility from the normal
camera distance; **icon legibility** at 34 px on a small phone; **APK install** and touch feel. These need a
phone (§11). `alphaTest` is a hard cutout: it avoids sorting cost but can shimmer at grazing angles on low
mip levels — a candidate for alpha-to-coverage once it can be checked on a device.

## 11. Release notes

- **Version** `1.0.0-beta.11`, `versionCode 7`, `versionName '1.0.0-beta.11'`.
- **APK:** GitHub Actions run **52980656118**, artifact **`HabitIsland-signed-debug-APK`** (id 18335608622,
  4,231,516 bytes, built 2026-12-31T14:22Z). Download it from the run page; the sandbox cannot fetch
  Actions artifacts (blob storage returns EOF), which is a download-path limitation, not a build failure.
- **Signing identity:** the release keystore secret (`ANDROID_KEYSTORE_BASE64`) arrived **empty** during this
  session while its password/alias secrets were present, so the workflow now falls back to the historical
  `DEBUG_KEYSTORE_BASE64` identity that `build-all.yml` has always used (release step "Prepare stable signing
  key", diagnostics step records lengths only, never values). Installing over a Batch 17 build keeps local
  saves **only if** that is the same certificate the phone already trusts — verify the fingerprint the
  workflow prints against the installed app; if it differs, one uninstall is required and local progress is
  lost. Setting a fresh `ANDROID_KEYSTORE_BASE64` (plus the matching password/alias secrets) restores the
  original path.
- **CI fix:** `android-actions/setup-android@v3` failed at its download step on four consecutive runs
  (2026-12-30) while `dl.google.com` stayed reachable. The release workflow now fetches the pinned
  `commandlinetools-linux-11076708_latest.zip` itself, installs `platform-tools`, `platforms;android-35`
  and `build-tools;35.0.0`, and exports `ANDROID_HOME` / `ANDROID_SDK_ROOT` for Gradle.

## 12. Files

**New**
- `src/features/caustics.ts` — additive shore-caustics ring.
- `src/features/decor.ts` — shared decoration builder + palette (used by the world and the icons).
- `src/features/pets3d.ts` — species pet models and cached pet materials.
- `src/features/objicons.ts` — offscreen 3D icon renderer, memory + localStorage cache, glyph fallback.
- `scripts/bake_materials.mjs` — offline material bake (PNG, no dependencies).
- `scripts/measure_scene.mjs` — reproducible scene measurement table.
- `tests/dom-harness.ts` — shared jsdom + headless renderer harness.
- `tests/batch18.test.ts` — 14 tests (§12).
- `docs/BATCH18-WORK.md` — this file.

**Modified**
- `src/features/textures.ts` — full rewrite: 28 families, one height field → six maps, `paintPixels`,
  `heightField`, `normalSample`, capped tiers, `foamTexture`, stats/disposal.
- `src/features/vegetation.ts` — grass/leaf atlases and textures, `grassCardGeometry`,
  `canopyCardGeometry`, `disposeFoliage`.
- `src/features/game3d.ts` — biome vertex blend + detail terrain material, atlas grass fields with
  per-instance tint, pebbles, canopy cards, species pets, ocean maps + caustics, shared decoration builder,
  foliage/pet/decor disposal, water normal fix.
- `src/features/ocean.ts` — chop normals, noise-driven foam, caustics term, fallback data textures.
- `src/features/toolmodels.ts` — textured tool palette, crystal normal/emissive.
- `src/features/work.ts` — rendered icons with glyph fallback.
- `tests/batch14-textures.test.ts`, `tests/batch14-integration.test.ts`, `tests/batch16.test.ts` — three
  assertions updated for the new API (detail terrain material, atlas grass, ocean signature). No test was
  deleted and no old behaviour was re-added just to satisfy a test.
- `package.json`, `package-lock.json`, `android/app/build.gradle` — version `1.0.0-beta.11`, versionCode 7.
- `.github/workflows/build-apk.yml` — direct SDK install, signing fallback, length-only diagnostics.
- `.gitignore`, `scripts/package_project.py` — keep bake output out of git and out of the archive.

## 13. Tests added (`tests/batch18.test.ts`)

1. Every surface family ships albedo/normal/roughness/height; colour vs linear spaces are correct.
2. Normals are tangent-space data: `z > 0`, unit length, x/y in range, and real variation between neighbours.
3. Height is never bound as a normal map; no material anywhere assigns `bumpMap`.
4. Tier sizes honoured; non-hero albedo capped at 512; normals at half resolution.
5. Per-material memory fits the tier ceiling, and the 1024 tier is not 4× the 512 tier.
6. Only lava and crystal carry emissive maps.
7. A canvas failure degrades to flat colour (no throw) and the cache recovers afterwards.
8. Cache identity by kind/size, repeat variants reuse pixels, disposal empties every cache and rebuilds.
9. Grass cells stay inside their atlas column with the full cell height; canopy cards span their blobs.
10. Ocean samples two normal scales, foam is noise-driven (the uniform ring is gone), caustics exist.
11. The caustics ring is additive, depth-write-free, finite, and its fade reaches the coast.
12. Icons return `''` without WebGL, fall back to glyphs, and are built from the real models.
13. No per-frame texture work: the scene module never calls `materialMaps`/`paintMaps` and allocates no
    materials in the animation loop.
14. The real scene builds at **low, medium and high** inside its texture budget, with no NaN geometry,
    alpha-tested foliage at medium/high, frames produced, and every cache released on close.

Pre-existing gameplay coverage (326 tests in total) still passes untouched: habits, economy, unlocking,
work/shop/guide/bag actions, pets, camera/controller, save format and the scene smoke test.
