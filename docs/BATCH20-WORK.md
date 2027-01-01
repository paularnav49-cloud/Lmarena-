# HabitIsland — Batch 20: Complete World Art & Experience Upgrade

**Version:** `1.0.0-beta.13` (versionCode 9) — schema unchanged (v7), no save migration, no data deleted
**Branch:** `arena/c9f51e56-lmarena`
**Art direction:** "Cozy Low-Poly Diorama" — soft shapes, readable silhouettes, a light warm palette,
golden-hour sun, matte materials, gentle variation, no night and no weather.

This batch exists to answer six specific things found in play-testing, plus the quality work that those
six things needed underneath. Every item below names the file that now owns the behaviour, so nothing
here depends on "it looks better now" as evidence.

---

## 1. The six play-test complaints

### 1.1 "The character is not good, and when he jumps his shirt goes up"

**Cause (measured, not guessed).** The body is one continuous skinned surface and the old weight solver
used pure inverse-distance-to-bone with no per-region restriction. Because the torso is wider than the
shoulder joints, the *shirt hem* was physically closest to the hand bones:

| bone | dominant hem vertices (before) |
| --- | --- |
| `handR` | 66 |
| `handL` | 62 |
| `lowerArmL` | 45 |
| `lowerArmR` | 45 |
| `spine2` | 41 |

So the air pose (arms at −1.1 rad) dragged the hem up. Measured lift was **0.232 m in the air** and
±0.11–0.22 m while walking.

**Fix.** `src/features/character.ts` now tags every vertex with the body part it was built for
(`Builder.setPart`), and `BONE_PART_ALLOW` restricts the bones each region may use:

```ts
torso: ['pelvis', 'spine1', 'spine2', 'neck', 'clavicleL', 'clavicleR']
armL:  ['clavicleL', 'upperArmL', 'lowerArmL', 'handL', 'spine2']
legL:  ['pelvis', 'thighL', 'shinL', 'footL']
```

A torso vertex can no longer see a hand bone at all, so no pose can lift the shirt. The silhouette was
also rebuilt: narrower chest ellipse (1.5 → 1.28 girth scale), a shirt collar, a sleeve cuff, a fringe
under the hair cap, a proper forearm and palm, and knee/ankle shaping. The fixed proportions
(1.80 m tall, 0.55 shoulder, 0.35 waist, 0.70 leg, 0.90 arm) are untouched.

**Measured after** (`node --import tsx scripts/measure_character.mjs`):

| pose | hem lift before | hem lift after |
| --- | --- | --- |
| airborne | 0.232 m | **0.013 m** |
| walking | 0.110 m | **0.011 m** |
| running | 0.140 m | **0.013 m** |
| sitting | — | 0.008 m |

The script exits non-zero if any pose exceeds 0.05 m, so this cannot quietly regress.

### 1.2 "Leaves everywhere look glued on"

`src/features/vegetation.ts` → `canopyCardGeometry()` was rebuilt. Instead of three big crossed
billboards per canopy blob, each blob now gets **4–6 tangent leaf patches** that sit *on* the crown
surface (0.78 blob radii out), use a tangent basis built from the blob's normal, droop slightly
downward, and wrap a little around the sphere. Every patch vertex is provably within 1.6 blob radii of
its crown (asserted in `tests/batch20.test.ts` and again in `tests/batch18.test.ts`).

The leaf atlas was repainted in light greens and the card material now takes the theme's foliage colour
instead of pure white, so patches and canopy cores read as one mass rather than "green squares on a
ball". The solid core is still there (it carries the shadow and stops the crown looking hollow), just
at 0.66 radii.

### 1.3 "Grass is deep green — make every land light"

There is now exactly one place that decides colour: **`src/features/artDirection.ts`** (new).

- `PALETTE` — sky, sun, fog, sand, water, stone, timber, plaster, roof, gold.
- `THEMES` — 11 island recipes (`land`, `landAlt`, `dry`, `rock`, `sand`, `wetSand`, `foliage`,
  `foliageDeep`, `trunk`, `path`, `flower`, `water`, `fog`, `sky`). Green island land is
  `0xa9d78a` (luminance 0.63) instead of `0x78b66d` (0.62 but paired with a dark texture).
- `MATERIALS` — roughness/metalness/env tokens. `LIGHTING` — sun `0xffe3b0` ×2.9, hemisphere ×1.08,
  ambient 0.18, exposure 1.12, fog 85→330 m.
- `SKIN_TONES`, `HAIR_COLOURS`, `CLOTH_COLOURS`, `PLAYER_LOOK_PALETTE`, `UI` tokens.

`src/features/textures.ts` palettes were rebuilt through the same tokens (grass `#93c76a` base,
`#6fa848` dark, `#c4e18d` light; leaves `#86bd68`; sand `#f2e2b8`), the land's vertex blend now lerps
between the recipe's light pigments with gentler weights (macro 0.42 instead of 0.55, AO floor 0.87
instead of 0.80, overall multiplier 0.97+slope·0.07 instead of 0.92+slope·0.12), and the background
islands' rim darkening dropped from ×0.70 to ×0.88. `daylight.ts` reads `LIGHTING`/`THEMES` so lighting
and sky cannot drift away from the palette.

Test guard: every theme's land luminance must stay above 0.5, and `game3d.ts` may not contain the old
`0x528c46`/`0x78b66d` literals again.

### 1.4 "Basic tools are not in the inventory, and I want a button that uses the equipped tool"

The starter kit (`hoe.basic`, `can.basic`) was already granted and already listed in the bag — but the
only affordance was Equip/Unequip, so nothing ever *happened*. Now:

- `src/features/gamework.ts` gained `useEquippedTool()` and `toolSlotForTarget()`: the button finds the
  nearest actionable object in reach, works out which slot it needs (`can` for watering, `sickle` for
  harvest, `axe` for trees/branches, `pickaxe` for deposits/veins, `shovel` for digging/sandstone,
  `rod` for ice holes, `basket` for berries, `extractor` for crystal), and runs **the same interaction a
  tap runs**. Rewards still come from the single claim path, so the button can never double-pay.
- If the slot is empty it says exactly which tool is missing: *"Equip the Basic Axe first."* — instead of
  doing nothing.
- The HUD has a permanent **Use** button (`data-game-action="use-tool"`, `.game-use` in `main.css`) next
  to Jump; the bag and tools panels show **Use** on every equipped tool.
- The reward floats a chip over the HUD and gives a short haptic tick (`src/features/feedback.ts`), and
  the chip becomes a fade rather than a rise when the player prefers reduced motion.

### 1.5 "Add sand to the edge of the island"

`src/features/game3d.ts` now builds a dedicated **beach ring**: an annulus from 0.84·`WALK_RADIUS` out to
`COAST_RADIUS`, five rings deep, following the terrain surface, with dry sand inland blending into wet
sand and a darker waterline edge, a gentle wash slope, a little ripple, plus 14 shells and pebbles
scattered along the grass line. It is a named mesh (`beach-ring`) so the test can find it.

### 1.6 "Pets just creep from here and there"

**Cause.** Old tuning: follow starts at 6.5 m, walk 1.15 m/s, trot 2.9 m/s — both slower than the player,
so a pet was permanently behind, and the wander radius was only 3.4 m.

**Fix** (`src/data/pets.ts`):
- Gait ladder: amble 1.6, trot 3.6, **gallop 5.4 m/s** when more than 7 m behind.
- Follow starts at 3.2 m, stops at 1.5 m — it settles beside you instead of walking into your legs.
- Turn rate limited to 6.5 rad/s, and a pet moving more than ~69° off its heading slows to 35 % while it
  pivots, so it banks into corners instead of snapping.
- Wander radius 4.6 m with proper rest pauses.
- `pets3d.ts` amplitude now scales with real speed, with an extra bounce and stride length once it is
  galloping, so paws match the ground at every gait.

Measured: a pet 14 m behind covers **>2.4 m in the first second** and settles **≤1.9 m** from the player
(`tests/batch20.test.ts`).

---

## 2. Supporting work in the same batch

### 2.1 Draw calls: 538 → 211 (low tier), same triangles

New `src/features/optimize.ts`:

- `mergeStaticMeshes(root)` bakes every static mesh that shares a material (and shadow flags, vertex-colour
  and index status) into one geometry, applying each mesh's transform relative to the root.
- Skinned meshes, instanced meshes, morph targets, points/lines/sprites and anything flagged
  `userData.keepSeparate` are never merged.
- `mergeGeometryList()` concatenates normalised non-indexed geometries.

Applied to: each tree (bark/cores), each scenery bush and rock, each farm plot, each resource node,
each station, each placement, the shop, the work area, background islands, and a final `decorBatch`
pass that merges every bridge plank/rail/post/ramp and every background island together.

Measured with `npm run measure:scene`:

| tier | meshes before | meshes after | triangles before | triangles after |
| --- | --- | --- | --- | --- |
| low | 538 | **211** | 43,142 | 44,478 |
| medium | 558 | **228** | 71,178 | 73,000 |
| high | 566 | **232** | 107,752 | 109,958 |

Triangles went *up* slightly because the beach ring, flowers, butterflies and shrubs were added in the
same batch; not a single triangle was removed by merging. Gates remain separate groups because they are
removed one at a time when an island unlocks.

### 2.2 Habit → island progression (persisted, non-punitive)

`src/data/living.ts`:

```ts
islandVitality(state)  // 0…6, derived from sqrt(lifetime completions)
islandLife(state)      // flowers, butterflies, shrubs, arch
```

- 0 completions: plain island. Then wildflowers (4 + 4·level), butterflies (from level 2), extra
  shoreline shrubs (from level 3), and a blossom arch at level 6.
- Because the level is derived from the **lifetime** completion list — a monotonic counter — a missed day
  cannot take scenery away, and nothing new is written to the save, so old saves simply show the growth
  they have already earned. No duplicate rewards are granted anywhere: the scenery is free decoration,
  not a payout.
- Flowers render as one `InstancedMesh` with per-instance colours; shrubs are merged clumps; butterflies
  are two pivoting wing planes drifting on slow Lissajous paths, updated in the existing frame loop.

### 2.3 Camera and framing

50° vertical FOV (`CAMERA_FOV`) instead of 58°, so the diorama does not stretch at the edges on a
landscape phone. Camera damping, collision pull-in and edge clamping were already in place and are
unchanged.

### 2.4 Post-processing: deliberately not added

An `EffectComposer`/bloom pass would cost a full-screen render target on mid-range Android hardware and
would break the existing "no bloom pass" guard in `tests/batch14-integration.test.ts`. The batch instead
lifts the image where it is cheap: ACES tone mapping at exposure 1.12, a warmer sun, a stronger
hemisphere fill, lighter albedo and the baked AO/vertex blend. This is a deliberate trade-off, not an
oversight (see §6).

---

## 3. Files added

| file | purpose |
| --- | --- |
| `src/features/artDirection.ts` | single source of truth: palette, 11 theme recipes, materials, lighting, skin/hair/cloth palettes, UI tokens, colour helpers |
| `src/features/optimize.ts` | static mesh merging (`mergeStaticMeshes`, `mergeGeometryList`, `countMeshes`) |
| `src/features/feedback.ts` | reward chips, optional haptics, `rewardDelta` |
| `tests/batch20.test.ts` | 15 tests covering every complaint above |
| `scripts/measure_character.mjs` | hem-lift harness (fails above 5 cm) |
| `docs/BATCH20-WORK.md` | this report |
| `.github/workflows/extract-batch20.yml` | flat overlay of `HabitIsland-Batch20.zip` |

Modified: `character.ts`, `vegetation.ts`, `textures.ts`, `game3d.ts`, `daylight.ts`, `pets3d.ts`,
`src/data/pets.ts`, `src/data/living.ts`, `gamework.ts`, `work.ts`, `island.ts`, `settings.ts`,
`main.css`, `package.json`, `android/app/build.gradle`, plus test expectation updates in
`batch13-daylight`, `batch14-integration`, `batch14-textures`, `batch16`, `batch18`, `scene-smoke`.

---

## 4. Verification actually run (this machine, this batch)

```
$ npx tsc --noEmit                     → clean
$ npm test                             → 358 tests, 358 pass, 0 fail   (was 343/343)
$ npm run measure:scene                → low 211 meshes / 44,478 tris
                                          medium 228 / 73,000
                                          high 232 / 109,958
$ node --import tsx scripts/measure_character.mjs
                                       → worst hem lift 0.013 m (was 0.232 m), exit 0
```

`tests/batch20.test.ts` pins, in order: theme luminance floors and the absence of the old dark greens;
light grass/leaf texture palettes; leaf patches attached to crowns; torso weights never touching hands;
hem lift under 5 cm in three poses; the beach ring's geometry and material blends; merging that removes
meshes without losing triangles and that leaves skinned/instanced meshes alone; the Use button wiring
and the granted starter kit; pet gallop/settle and turn-rate limiting; reward deltas that only ever
report gains; monotonic capped island vitality; and a full jsdom scene build with the beach, merged
props, instanced grass and the vitality layers.

---

## 5. What changed for existing players

- **No schema change** (still v7) and **no save migration**. `sanitizeState` was not touched.
- Nothing is removed from an existing save. Tools, inventory, placements, pets, upgrades and layouts are
  read exactly as before; the scene rebuilds them with the new art.
- The island's vitality is *derived*, so a player with 200 completions opens the app to a meadow they
  already earned, with no extra coins or XP paid for it.
- Quality tiers, the quality toggle, the pixel-ratio safety valve and the "cannot hold 38 fps" fallback
  are unchanged.

---

## 6. Honest limitations

1. **No GPU screenshots.** This sandbox has no Chromium and no WebGL, so no frame from this batch has
   been visually inspected by me. The numbers above are geometry counts, weight measurements, luminance
   maths and a jsdom scene build with a fake renderer. The first real visual check has to be the APK on a
   phone (or the live dev server on a GPU machine). Claims in this report are limited to what was
   measured.
2. **Draw calls are 211–232, not the 90–130 target.** Merging removed 60 %+ of the meshes, but the
   remaining count is dominated by per-theme materials on ten background islands, the active island's
   fifteen trees (three meshes each: bark, cores, cards) and ~thirty small node/station groups. Getting
   under 130 would mean sharing one material across themed islands (losing per-island colour identity) or
   merging the whole active island — which would break the runtime add/remove of placements, pets and
   gates. I stopped where it stayed safe.
3. **Pets still have no skeleton.** Legs are pivoting meshes with a speed-driven gait; the motion and
   gait are now correct, but a true four-bone leg IK rig for seven species was out of scope for this
   batch.
4. **The Use button works on the nearest actionable object within reach (2.4 m).** It does not target an
   object behind a wall or across the island; that is the same rule the tap interaction uses.
5. **No post-processing composer** (see §2.4). No motion blur, bloom, SSAO or colour grading pass.
6. **Style, not realism.** The face is still stylised (eyes, brow, nose, ears, fringe, hair cap) and the
   hands are a palm box plus a thumb; they are not sculpted anatomy.
7. **Some themes are quieter than others.** Snow, volcanic and desert get fewer vitality flowers because
   there are fewer clear grass patches; the counts are clamped per theme rather than forced.

---

## 7. Delivery steps

1. `HabitIsland-Batch20.zip` at the repository root (complete project, flat layout, no `node_modules`).
2. Workflow **"Extract HabitIsland Batch 20 project ZIP"** (`.github/workflows/extract-batch20.yml`,
   `workflow_dispatch` with `zip_path` defaulting to `HabitIsland-Batch20.zip`) overlays the ZIP flat onto
   the branch, verifies `package.json`, `src/features/artDirection.ts`, `src/features/optimize.ts`,
   `src/features/feedback.ts`, `tests/batch20.test.ts` and the APK workflow, then commits.
3. Workflow **"Build HabitIsland APK"** (inside the ZIP as `.github/workflows/build-apk.yml`) produced the
   debug APK: run [53095705962](https://github.com/paularnav49-cloud/Lmarena-/actions/runs/53095705962),
   **success**, artifact `HabitIsland-signed-debug-APK`, 4,248,683 bytes.
