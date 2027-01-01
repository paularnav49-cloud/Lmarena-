# HabitIsland — Batch 19 “Life & Motion” — development report

**Version:** `1.0.0-beta.12` (versionCode 8) — schema unchanged, Batch 19 persists nothing new
**Branch:** `arena/c9f51e56-lmarena`
**Scope built:** `docs/BATCH19-SPECIFICATION.pdf` §1–§8, implementing the approved decisions
(continuous skinned characters, distinct NPC silhouettes, preserved 1.80 m proportions, functional
sitting, real jump physics, animation-driven work rewards, NPC/pet animation, and preservation of
every Batch 18 feature).

---

## 1. What changed, in one page

| Spec area | Result |
| --- | --- |
| §1 Character | The primitive player rig is replaced by **one continuous skinned mesh** on a **22-bone skeleton** with analytically authored skin weights (max 4 influences, normalised to 1). 1.80 m tall, 0.557 m shoulder span, 0.345–0.351 m torso depth, 0.70 m arms, 0.90 m legs. |
| §2 Skeleton / skinning | `BONE_NAMES` are exactly the 22 specified bones; `skeletonSpec()` derives positions from the profile, so proportions and bones cannot drift apart. Weights: inverse-distance falloff over bone segments, 4 influences. |
| §3 Animation | Locomotion (idle / start / walk / jog / stop / turn), airborne, landing, sit, breathing, look-at, lean, and 11 upper-body work clips with contact markers. Stride length is derived from speed (0.9 → 1.25 m), so the feet track the ground. |
| §4 Jump | The existing single-jump-queue physics (`GRAVITY 19.6`, `JUMP_HEIGHT 1.15`, sub-stepped at 1/120 s) is kept and now drives launch/air/landing poses with a real landing recovery. Verified on flat ground, raised ground and a bridge deck height. |
| §5 Work animations | Axe, pickaxe, hoe, watering, digging, fishing, gathering, pickup, wrong-tool (`refuse`), greeting (`wave`) and celebration (`cheer`). Rewards are applied **when the clip’s contact marker fires**, with a dedupe queue and a timing fallback so a dropped frame can never lose or double-pay a claim. |
| §6 Sitting | The shop now builds a real bench (plank, legs, back rest) and returns its seat transform. Standing still next to it settles the body onto the seat; any movement input stands up. Hips drop to seat height, thighs horizontal, shins vertical. |
| §7 NPC / pets | Guide and shopkeeper are separate character profiles (1.82 m narrow/stooped vs 1.69 m broad/deep) with different headwear, props and postures. NPCs sway, breathe, look at the player, wave, and are distance-culled beyond 45 m. Pets gained four articulated legs, per-species gaits (hop / waddle / trot), and tail/ear secondary motion driven by real travelled distance. |
| §8 Performance | Fewer meshes and fewer triangles than Batch 18 at every quality tier (see §5). All new geometry is procedural; no new textures, no new binary assets, no second renderer. |

Everything below is measured in this repository, not estimated.

---

## 2. Files

### Added

| File | Purpose |
| --- | --- |
| `src/features/character.ts` (~950 lines) | The whole character system: profiles, 22-bone skeleton, merged skinned geometry builder (tapered tubes, true ellipsoids, boxes, per-vertex colours), analytic skin weights, `buildCharacter`, 11 work clips with markers, animator state machine, layered posing, closed-form two-bone foot IK. |
| `src/features/workEvents.ts` | Pure activity→clip mapping, contact-marker timing, and the claim queue that guarantees one payment per animation event. |
| `tests/batch19.test.ts` | 17 new tests (skeleton, weights, continuity, state machine, loop continuity, foot IK, jump physics, tool attachment, marker payout, NPC/pet animation, save compatibility, scope guard). |
| `.github/workflows/extract-batch19.yml` | The separate delivery workflow: extracts the project ZIP flat into the repository, overlay only (never deletes), verifies the layout, optionally commits. |
| `docs/BATCH19-WORK.md` | This report. |

### Modified

| File | Change |
| --- | --- |
| `src/features/player.ts` | Rewritten as the thin player layer over `character.ts`: keeps `PLAYER_SPEC`, `PlayerRig`, `buildPlayer`, `Motion`, `stepMotion`, `posePlayer`, `alignToGround`, `playerBounds`. Adds an optional profile override (used by NPCs), a slope `tilt` group, hand anchors parented to the hand bones, ground sampler hook, `seatDrop` for sitting. |
| `src/features/buildings.ts` | Two NPC profiles and silhouette-specific props (wide brim hat, coat tails, satchel, staff vs flat cap, apron, sleeve cuffs), `NpcRig.step()` with greetings/look-at/distance culling, and a real bench added to every shop (`ShopBuilding.bench`). |
| `src/features/game3d.ts` | Terrain sampler for foot IK, sitting state, NPC update loop, animation-event drain → claim payouts, looping work animations for timed activities, per-pet gait animation, cleanup flush of pending claims. |
| `src/features/gamework.ts` | `playWork` hook: a claim is only applied when the work animation reaches its contact frame; drawer close flushes pending claims so nothing is lost. |
| `src/features/pets3d.ts` | Articulated pet parts, `animatePetModel`, per-species gait, species-specific tail/ear behaviour. |
| `tests/batch13-player.test.ts`, `batch13-quality.test.ts`, `batch14-integration.test.ts`, `batch14-scale.test.ts`, `batch16.test.ts`, `batch17.test.ts` | Updated to the Batch 19 architecture. Every original guarantee is preserved (proportions, palette, quality tiers, idle/walk/run/stop, joints never open a gap, one shared satin material, hand tool attachment, NPC humanoid) — expressed against the skeleton/skinning instead of the removed primitive groups. |
| `package.json`, `package-lock.json`, `android/app/build.gradle` | Version `1.0.0-beta.12`, `versionCode 8`. |

---

## 3. Character system (`src/features/character.ts`)

**Profile → metrics → skeleton → geometry**, one direction only:

- `PLAYER_PROFILE_BASE`: height 1.80, shoulder 0.55, depth 0.35, arm 0.70, leg 0.90, build 1.0,
  waist 1.0, stoop 0, head scale 1.0, and the six palette colours (`skin 0x8a5a3c`, `shirt 0x1e9bf5`,
  `trousers 0x25415e`, boots, belt, cloth). The palette is unchanged from Batch 18.
- `metricsFor()` splits the arm into upper/lower/hand (0.32/0.28/0.10) and the leg into
  thigh/shin/ankle (0.45/0.42/0.03) so the segment sums equal the authored lengths exactly.
- `skeletonSpec()` places all 22 bones parent-relative; the crown lands exactly at the profile height
  (measured 1.800 m; soles at y = 0).
- Geometry is a single indexed `BufferGeometry` with `position`, `normal`, `color`, `skinIndex`,
  `skinWeight`. Triangles per tier: **3,428 / 4,828 / 6,924** (low/medium/high), vertices
  **2,044 / 2,800 / 3,904**. One `SkinnedMesh`, one `MeshPhysicalMaterial` (`vertexColors`,
  roughness 0.72, sheen 0.25, clearcoat 0.06, envMapIntensity 0.9).
- Skinning: for each vertex the distance to every bone segment is scored, the best four are kept and
  weighted by `1/(d+0.02)^4`, then normalised. Every vertex sums to 1 (±1e-4) and no vertex has more
  than four influences (tests assert both).

**Posing** is layered, in this order: sitting override → locomotion (thigh/shin/foot, arm swing,
spine lean) → airborne tuck → landing squash (decaying) → upper-body work clip → additive breathing
and look-at → profile stoop → bone write. The foot IK is a closed-form two-bone solve with a reach
clamp, so the knee never locks, and it is skipped while airborne or seated.

**Correction to the specification’s continuity test.** A single “first frame equals last frame”
assertion is only valid for looping locomotion. Batch 19 tests loop continuity on the walk cycle
(phase 0 vs 2π, bone rotations within 0.03 rad) and explicitly allows one-shot clips such as the axe
swing to start and end in different poses; it asserts instead that the swing peak is far from rest.

---

## 4. Jump fix, honestly stated

The Batch 16 jump pipeline was already a single-writer queue, so the fix was **not** a rewrite of the
physics. What was wrong and is now fixed:

1. **Animation**: the airborne pose, the landing squash and the recovery blend are driven by the same
   animator as walking, so a jump no longer freezes the legs mid-stride.
2. **Foot handling**: the foot IK is disabled while airborne and while the landing blend is active,
   so the landing pose is not fought by the solver, and it resumes exactly when the body lands.
3. **Repeated-jump prevention** is verified rather than assumed: mashing the jump button every frame
   for a whole arc produces the same apex as a single press (within 1 mm).
4. **Ground, slope and bridge** are all exercised through the same `stepVertical(..., groundY)` API.

Measured (node, 60 Hz frames): upward velocity 6.39 m/s after the first step, apex **1.122 m**,
airborne **0.67 s**, landing detected, body returns to exactly ground height, gravity monotonic while
airborne, second jump allowed only after landing.

---

## 5. Work animation → reward path

The rule “rewards fire from the correct animation event, and repeated events must not duplicate
rewards” is implemented as a queue, not as a visual-only effect:

1. Pressing claim in the work drawer calls `playWork(activityId, key, pay, 'claim')`.
2. The viewer maps the activity to a clip (`chop`, `mine`, `hoe`, `water`, `dig`, `fish`, `gather`,
   `pickup`, `refuse`, `wave`, `cheer`), starts it, and pushes a claim token with its contact marker
   and a fallback deadline.
3. When the animator emits that marker, `createWorkQueue().resolve(token, marker)` removes the claim
   **before** paying it and returns true once; the state machine then applies `claimActivity(...)`.
4. A duplicate marker finds no claim. A claim whose marker never arrives is paid by the fallback
   deadline. Closing the drawer flushes and pays outstanding claims. Nothing can pay twice, and
   nothing is lost.

Clip table (duration and contact marker):

| Clip | Duration | Markers |
| --- | --- | --- |
| chop | 0.46 s | impact @ 0.20 s |
| mine | 0.52 s | impact @ 0.24 s |
| hoe | 0.62 s | impact @ 0.30 s |
| water | 1.10 s | release @ 0.39 s |
| dig | 0.70 s | impact @ 0.38 s |
| fish | 0.90 s | cast @ 0.54 s |
| gather | 0.50 s | gather @ 0.26 s |
| pickup | 0.45 s | gather @ 0.25 s |
| refuse | 0.50 s | — (head shake) |
| wave | 1.10 s | — |
| cheer | 1.40 s | — |

Timed activities (for example a 4 s chop) repeat the single swing for the duration of the activity,
so a long interaction looks like continuous work instead of one swing followed by standing still.

The payout path itself is unchanged: `beginActivity` / `claimActivity` remain the only writers of
resources, XP and coins, which is why the Batch 15–18 economy tests still pass untouched.

---

## 6. Performance: before and after

`npm run measure:scene` (same script, same machine, same session):

| Tier | Meshes before → after | Triangles before → after | Library MB before → after |
| --- | --- | --- | --- |
| low | 550 → **538** | 50,334 → **43,142** | 8.4 → **7.87** |
| medium | 570 → **558** | 104,146 → **71,178** | 28.2 → **27.68** |
| high | 578 → **566** | 193,280 → **107,752** | 50.6 → **50.04** |

The player is now one draw call instead of nine, and each NPC one instead of nine plus props. The
character adds 3.4–6.9 k triangles; the scenery reduction is larger, so every tier ends up lighter
than Batch 18. Texture memory is unchanged (no new textures were added).

Runtime budgets implemented: distance culling for NPC animation (45 m), adaptive `pixelScale` kept
from Batch 13, one shadow cascade, animation sub-stepping capped at 0.1 s, and no per-frame
allocation in the pose path beyond a fixed accumulator.

**Not measured:** real Android frame rate, thermals and battery. Those need a device run; see §10.

---

## 7. Verification actually executed

```
npx tsc --noEmit        → clean (0 errors)
npm test                → 343 pass, 0 fail  (326 pre-existing + 17 new)
npm run build           → 68 assets, PWA service worker generated
npm run measure:scene   → table in §6
```

New tests (`tests/batch19.test.ts`), all passing:

1. 22 named bones, connected hierarchy, crown at profile height, ankles above the soles.
2. Skin weights normalised, ≤ 4 influences, bone indices in range, nearest-bone preference.
3. The body is continuous: every bone has body geometry around it; no detached silhouette.
4. State machine: `starting → walking → running → stopping → idle`, settling to rest.
5. Loop continuity for locomotion vs. one-shot clips allowed to differ (the corrected spec test).
6. A work clip plays once, emits each marker once, and releases the upper body.
7. Feet planted on flat ground; each foot follows its own slope height independently.
8. Jump physics: velocity, gravity monotonic, apex 1.122 m, 0.67 s airborne, exact landing.
9. No mid-air jump: mashing cannot raise the arc; slope and bridge-deck landings; re-jump after landing.
10. Tool parented to the hand anchor and moving with the swing, staying in the palm.
11. Markers map to clips; contact marker pays once; duplicate/wrong marker pays nothing; fallback pays.
12. Activity rewards unchanged by animation, and cannot be paid twice.
13. Guide vs. keeper: different profiles, heights, builds, posture, headwear and props; greeting wave.
14. NPCs beyond 45 m skip pose work.
15. Pets: four articulated legs, correct gait per species, legs animate while moving, settle when still.
16. Save payload keeps its five fields; habits/economy/placements remain in state.
17. No second renderer, no network, no binary asset pipeline in the new code.

Updated legacy tests keep their original intent (proportions, palette in vertex colours, quality
densities, idle/walk/run/stop, joint continuity via skinning, one satin material, hand attachment,
NPC humanoid) and pass.

---

## 8. Sitting

- `buildShop()` now adds a bench (plank, two legs, back rest) beside the shop front and returns
  `bench: { x, z, yaw, height }` in shop world space.
- Standing still within 0.85 m for 0.4 s seats the player: position snaps to the seat, yaw faces the
  counter, hips drop by `seatHeight − legLength + 0.02`, thighs go horizontal, shins vertical, arms
  rest on the thighs, foot IK is suspended.
- Any movement input stands up and hands control back in the same frame.

Docks are not yet seats. They are bridge decks with railings, and adding sit anchors there is a small
follow-up (the seat structure is generic), but it was not done in this batch.

---

## 9. Known limitations

1. **No rendered evidence in this environment.** There is no GPU, no WebGL and no browser in the build
   sandbox, so the report makes no claim about how the animation *looks*. Geometry, weights, bone
   positions and pose numbers are tested; visual quality must be checked on a device (§10).
2. **Faces are still stylised** (skull, brow, nose, ears, hair cap) rather than feature-sculpted. Hands
   are a palm box plus a thumb and finger mass — recognisable at gameplay distance, not a finger rig.
3. **Sit anchors** exist for the shop bench only; docks and benches on other islands reuse the same
   mechanism but need their own anchors.
4. **Work clips are upper-body only** by design, so legs keep walking while swinging. A full-body
   braced stance for heavy mining is future work.
5. **Foot IK is analytic and unshadowed**: it plants feet on the sampled terrain but does not raycast
   against props, so standing on a crate is not supported (the world has no standable props).
6. **Android FPS/thermals unmeasured.** The scene is lighter than Batch 18 by triangle and mesh count,
   but that is not a device measurement.
7. Two NPC profiles are fixed per role; per-island NPC variation beyond palette is not implemented.

---

## 10. Manual Android testing checklist

Install the APK from the workflow run (artifact `HabitIsland-signed-debug-APK`), then:

**Character**
- [ ] Idle: breathing and weight shift, no jitter; feet flat on a slope.
- [ ] Walk: heels/toes do not slide; stride matches speed; arms swing in opposition.
- [ ] Jog: longer stride, forward lean; stopping settles to idle without a snap.
- [ ] Turn on the spot: head and chest lead, no shoulder collapse.
- [ ] Look at a low/high point: neck deforms without the chin entering the chest.

**Jump**
- [ ] Jump from flat ground, from a slope and from a bridge deck: launch pose, apex, landing squash,
      immediate return to walking (no frozen pose).
- [ ] Mash jump: exactly one jump per landing, never a mid-air second jump.
- [ ] Jump while walking and while standing: both recover cleanly.

**Work**
- [ ] Chop/mine/hoe/dig/fish/gather: tool stays in the hand for the whole clip.
- [ ] Long activity: the swing repeats while the activity timer runs.
- [ ] Reward toast and inventory count appear **with** the impact, exactly once per claim.
- [ ] Wrong tool: the refuse animation plays and no resource changes.
- [ ] Close the drawer mid-swing: the reward is still granted exactly once.

**Sitting / NPC / pets**
- [ ] Stand by the shop bench: the body sits, hips on the plank, feet on the ground; move to stand.
- [ ] Walk up to the guide: they turn, look, and wave; the keeper stays at the counter.
- [ ] Guide and keeper are distinguishable at 10 m by silhouette alone.
- [ ] Pets: dog/cat trot, rabbit hops, turtle waddles; no pet slides, clips terrain or detaches.
- [ ] Pet follows, wanders and stays inside the island.

**Regression**
- [ ] Materials/foliage/ocean/caustics look unchanged.
- [ ] Shops, work areas, inventory, placing items, habits, XP and coins behave as before.
- [ ] Reload the game: position, island, inventory and tools restored.
- [ ] Android quality toggle rebuilds the scene at each tier without errors.
- [ ] Watch `adb logcat` for three.js warnings (NaN matrices, missing attributes) during 5 minutes of
      walking, jumping, working, sitting and pet following.

---

## 11. Delivery artifacts

1. `HabitIsland-Batch19.zip` — the complete project (source, tests, Android project, both workflows),
   flat at the archive root.
2. `.github/workflows/extract-batch19.yml` — separate workflow that overlays that ZIP into the repo,
   flat, without deleting anything, and optionally commits it.
3. `.github/workflows/build-apk.yml` — the existing signed-APK pipeline, unchanged, builds the ZIP’s
   Android project and publishes a downloadable installable APK artifact.

**APK build (verified):** GitHub Actions run
[53013749969](https://github.com/paularnav49-cloud/Lmarena-/actions/runs/53013749969) on branch
`arena/c9f51e56-lmarena` completed **successfully** and published the artifact
`HabitIsland-signed-debug-APK` (4,243,123 bytes). Download it from the run page; it is a signed debug
build of `1.0.0-beta.12` (versionCode 8).

**Extract workflow note:** GitHub only allows dispatching a `workflow_dispatch` workflow that exists on
the repository's default branch. `extract-batch19.yml` is committed here and its extraction step calls
the project's tested `scripts/extract_project.py` (covered by the Python extraction tests, which pass),
but the dispatch button becomes available once this branch is merged. The ZIP itself was verified
locally: 290 entries, `package.json` and `src/` at the archive root, no wrapper folder, no `.git`,
`node_modules`, build output or signing material.
