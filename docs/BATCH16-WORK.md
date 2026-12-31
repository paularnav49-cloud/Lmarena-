# Batch 16 — HDR golden ocean, humanoid rebuild and jump repair

**Version:** `1.0.0-beta.9` (schema unchanged, `7`) · **Base:** Batch 15 tip `7b84a84` · **Branch:** `arena/c9f51e56-lmarena`
**Scope:** the existing **View Island** landscape viewer, upgraded in place. No new tab, no second
renderer, no additional game screen. Every gameplay system (economy, workstations, island shops,
inventory, unlocking, saves, joystick, camera) is untouched.

Automated verification in this workspace: `npx tsc --noEmit` clean, `npm test` **278 pass / 0 fail**,
`npm run build` OK (68 offline assets). Anything that needs a real GPU (bloom strength, touch latency,
frame time, APK install) is listed honestly in §9 and was **not** claimed as verified.

---

## 1. What shipped

| Spec | What actually changed | Files |
| --- | --- | --- |
| §A lighting | Fixed golden-hour rig kept as the only light source (no time input, no weather). Scene fog retuned to warm cream `0xe6ddcb` at `FOG_NEAR … 340`, camera far `240 → 900` so the sky dome and horizon are not clipped. Tone mapping/exposure stay in `configureRenderer` (ACES filmic). | `game3d.ts`, `daylight.ts` (unchanged as source of truth) |
| §A sky | New procedural sky rig: canvas-baked dome gradient (deep blue `#1d5fb8` zenith → `#7db6e6` mid → warm cream `#f2e2c6` horizon), baked sun + halo computed from `SUN_DIRECTION`, deterministic cloud banks (34/24/14 by tier), additive sun sprite (≈5°, not an oversized white disc), atmospheric haze band, slow cloud drift (`0.0009 rad/s`). | `sky.ts` (new) |
| §A ocean | Replaced the CPU-displaced flat plane with one `ShaderMaterial` ocean (620 m × 620 m, 64/112/160 segments by tier): 4 analytic wave trains with normals, depth-colour ramp (`#63d6c6` shallows → `#1e7fa8` mid → `#0d3f6b` deep), Fresnel sky mix, golden sun glitter with hash sparkle, shoreline foam ring computed from island centre/radius, warm horizon haze, manual ACES + gamma so the shader is self-contained. | `ocean.ts` (new) |
| §A grass | Kept clustered tufts (4/6/7 blades), per-blade tint variation, denser near the player, GPU wind; roots sit on sampled terrain height. | `vegetation.ts`, `game3d.ts` |
| §A surfaces | Added cached procedural **bump maps** (albedo canvas reinterpreted as height, `NoColorSpace`) and applied them to bark `0.05`, wood `0.035`, roof `0.04`, rock `0.045`, plaster `0.015`, soil `0.03`, leaves `0.012`, plus the island land mesh `0.02`. Texture budget re-checked per tier. | `textures.ts`, `game3d.ts` |
| §A trees | Root flare at the trunk base; 2–4 real branch cylinders grown from inside the trunk into the canopy clusters, aimed with `setFromUnitVectors`, so trunk and foliage are connected geometry. | `game3d.ts` |
| §B humanoid | Rebuilt body from merged limb meshes: torso+pelvis+neck+chest in one, head+crown+brow+nose+ears in one, each arm as upper (shoulder ball + segment + elbow ball) and forearm (elbow joint + hand + thumb + finger ridge), each leg as thigh (hip ball + knee ball) and shin (knee joint + boot + toe). Joint spheres overlap both neighbours, so no pose can open a gap. 1.80 m / 0.55 m / 0.35 m, soles at 0, satin cyan `#1e9bf5` (roughness 0.60, clearcoat 0.12, sheen 0.35, grain bump). | `player.ts` |
| §C jump | New `controller.ts` owns the whole vertical path: one queued press → one take-off, gravity integration, height, landing. `stepVertical` is the only writer of the player's Y; `grounded` comes from physics, never from input. Sentinel fixed from `0` to `-Infinity` so a press at timestamp 0 is not swallowed. | `controller.ts` (new), `jump.ts`, `game3d.ts` |
| §C touch path | The `.game-look` camera-drag layer covered the Jump button on short landscape viewports; controls are now stacked above it (`z-index: 8`), the drag band stops at `bottom: 26%`, and the button gets `touch-action: manipulation` plus a pressed state. Binding handles both `pointerdown` and `click`, collapsing a synthesised double event within 90 ms. | `main.css`, `game3d.ts`, `controller.ts` |
| §D perf | Tier scaling for sky (dome 512/1024/2048, cloud count, sprite sizes), ocean (64/112/160 segments, low-tier wave amplitude 0.75) and the existing shadow map 512/1024/2048. Bump maps are cached per kind/size, not per object; ocean is a single draw call. | `sky.ts`, `ocean.ts`, `quality.ts` |
| §E tests | 16 new controller/jump/sky/ocean/humanoid/material assertions; four legacy tests updated to the new contracts (merged limbs, controller API, consumed-press sentinel). | `tests/batch16.test.ts`, `batch13-player`, `batch14-integration`, `batch14-jump`, `batch15` |

---

## 2. Jump: the full path, and why it now actually jumps

```
pointerdown / click on [data-game-action="jump"]
      │  (bindJumpButton: 90 ms dedupe)
      ▼
pressJump(vertical, now)            // only queues a timestamp
      ▼
stepVertical(vertical, now, dt, groundY)   // once per frame, inside the render loop
      ├─ consumeJump(...)  buffer 120 ms, coyote 80 ms, refuses while airborne
      ├─ stepJump(...)     gravity integration, apex clamp
      └─ y = worldHeight(jump, groundY)   // physics + the surface under the player
      ▼
playerY → rig alignment, contact shadow, camera target
```

`groundY` is resampled every frame from the island height field, so the same code path works on every
island and on slopes. The old inline input queue in the loop is gone; `game3d.ts` no longer computes
vertical motion itself.

Measured by the automated tests (60 Hz integration, `tests/batch16.test.ts`):

| Check | Result |
| --- | --- |
| Apex from a tap | 1.12 m (target 1.0–1.3 m) |
| Landing | feet return to exactly `groundY` |
| Double jump | refused while airborne (30 spam presses produce 0 extra take-offs) |
| Frame-rate independence | 60 Hz vs 120 Hz apex within 0.06 m |
| Press buffer | a press queued 4 ms before landing fires on the landing frame |
| Ground heights 0 / 0.23 / 1.4 / 2.05 / −0.1 | all take off and land on that surface |
| Button binding | `pointerdown` + `click` collapse into one press; unbind removes both listeners |

## 3. Humanoid rebuild

```
soles 0.00 ─ hip 0.90 ─ shoulder 1.44 ─ neck 1.55 ─ head top 1.80
shoulder X ±0.20 (0.55/2 − 0.075)   elbow −0.32   knee −0.45   arm 0.70   leg 0.90
```

* Continuous torso/pelvis, neck merged into the torso mesh (the old empty placeholder mesh is gone).
* Every joint is a sphere that overlaps both adjacent segments; the test suite checks bounding-box
  intersection for shoulder, elbow, hip, knee and neck, including after an airborne pose.
* Hands have palm, thumb and finger ridge; feet are boots with a toe box.
* One shared `MeshPhysicalMaterial` (`#1e9bf5`, roughness 0.60, clearcoat 0.12, sheen 0.35, grain bump)
  for the whole body: satin, sun-catching, no chrome, no plastic gloss.
* Mesh count 10 (versus ~30 loose primitives before): fewer draw calls, not a simpler silhouette.

## 4. Sky and ocean constants

| | Value |
| --- | --- |
| Sky dome | radius 600 m, sphere 48×32 (24×16 on low), inside the 900 m far plane |
| Sun | sprite at 500 m along `SUN_DIRECTION`, scale 45 (≈5°), additive halo |
| Clouds | shells at r 220–340, y 95–159, drift 0.0009 rad/s, deterministic seed 1337 |
| Ocean | plane 620 m², `OCEAN_Y − 0.24`, 4 wave wavelengths 46 / 27 / 15 / 8.5 m |
| Ocean colours | shallow `#63d6c6`, mid `#1e7fa8`, deep `#0d3f6b`, foam `#f3f6f2`, sun `#ffd9a0` |
| Shore foam | ring from per-island `(x, z, r)` uniforms, 12 island slots, 3.4–6.5 m band |

## 5. Files

**New**

* `src/features/controller.ts` — vertical controller, DOM jump binding.
* `src/features/sky.ts` — sky dome, sun, cloud layers.
* `src/features/ocean.ts` — shader ocean.
* `tests/batch16.test.ts` — 16 automated checks for this batch.
* `docs/BATCH16-WORK.md` — this document.

**Modified**

* `src/features/player.ts` — humanoid rebuilt from merged limb meshes; motion API preserved.
* `src/features/game3d.ts` — sky/ocean install, controller loop, warm fog, camera far 900, contact-shadow
  jump scaling, disposal of the new rigs, branch geometry, bump-mapped materials.
* `src/features/jump.ts` — empty-press sentinel `0 → -Infinity`.
* `src/features/textures.ts` — `bumpTexture`, `bump` option on `surfaceMaterial`, bump cache disposal.
* `src/styles/main.css` — jump-control stacking/hitbox fix, larger touch target, pressed state.
* `tests/batch13-player.test.ts`, `tests/batch14-integration.test.ts`, `tests/batch14-jump.test.ts`,
  `tests/batch15.test.ts` — assertions updated to the merged-limb / controller contracts.

**Unchanged on purpose:** economy, work table, shop logic, inventory, island unlocking, save schema,
joystick/look vectors, quality tier labels, ACES tone mapping configuration in `daylight.ts`.

## 6. Verification

| Check | Method | Result |
| --- | --- | --- |
| TypeScript | `npx tsc --noEmit` | clean |
| Automated tests | `npm test` | 278 pass, 0 fail |
| Production build | `npm run build` | OK, 68 assets, service worker emitted |
| Jump vertical movement + landing | automated integration test | pass (§2) |
| Jump button wiring | automated DOM-stub test + source assertions | pass |
| Jump button actually tappable | CSS/source assertion (stacking above the drag layer) | pass; real touch latency is device-only |
| Sky sun aligned to light | source + uniform test | pass |
| Ocean foam/Fresnel/glint/waves | shader-source + uniform test | pass |
| Tree connectivity/branches | source assertions + existing canopy tests | pass |
| Humanoid connectivity | bounding-box intersection tests in idle and airborne poses | pass |

## 7. Device-only checks (not performed here)

No GPU/Chromium is available in this sandbox, so the following are **unverified** and must be looked at
on the APK:

1. Visual: bloom strength, sun glitter intensity, foam band width, ocean horizon blend.
2. Sky dome seam and cloud layer opacity at the horizon.
3. Frame time on a mid-range Android at Low/Medium/High; shadow acne on slopes.
4. Touch: jump tap latency, jump while dragging the camera, jump at the screen edge.
5. Camera comfort during jump (target follows `playerY`, lerp-smoothed).

## 8. Honest limitations

* Tone mapping is ACES filmic in an 8-bit framebuffer — an “HDR-style” pipeline, **not** hardware HDR.
* The ocean shader applies its own ACES + sRGB encode, because `ShaderMaterial` does not receive the
  renderer's tone-mapping/colour-space chunks; it therefore will not double-correct with post effects.
* Low tier keeps the same identity (blue/teal water, warm sky, foam) with fewer segments, smaller dome
  textures and fewer clouds.
* Background islands are assumed to share the active island's shore radius (12.35 m) for the foam ring.
* Jump apex is measured analytically from the physics constants, not from a rendered capture.

## 9. How to test the APK

1. Download the `HabitIsland-build` artifact from the latest `build-all` run.
2. Install the debug APK. It is signed with the project debug key (same key as Batch 14/15); if you
   uninstall the old build first, local save data is lost — export or keep the app installed.
3. Open **View Island** (there is still exactly one 3D tab), tap Jump while standing and while walking,
   look for a ~1.1 m rise and a clean landing, then check the sky, sun, waves and foam.

## 10. Workflow YAML

`build-all.yml` inside the ZIP is the same workflow in `.github/workflows/build-all.yml` (install,
test, build, debug APK + web ZIP artifacts). The ZIP-extraction workflow ships separately as
`delivery/HabitIsland-Batch16-extract-project.yml` and is already installed in the repository at
`.github/workflows/extract-project.yml`.
