# Batch 12 on the beta.4 base

This release rebuilds Batch 12 **on the app that actually ships**. The APK was never built from the
repository source: `.github/workflows/build-all.yml` deliberately unzipped `HabitIsland-Batch11.zip`
and built that project, so every repository change was ignored on device. The zip (version
`1.0.0-beta.4`) was a newer app than the repository (`1.0.0-beta.3`): real three.js island viewer,
pets, living weather, native `GameOrientationPlugin`.

## What changed

1. **The beta.4 app is now the repository source.** `src/`, `tests/`, `public/`, `scripts/`,
   `android/` (including `GameOrientationPlugin`, `DebugBuildInfoPlugin`, `BackupSaverPlugin`),
   `docs/`, `index.html`, `vite.config.ts`, `tsconfig.json`, `capacitor.config.ts`,
   `package.json` and `package-lock.json` come from beta.4. `three@0.180` is the new dependency.
2. **`HabitIsland-Batch11.zip` is deleted.** With no zip in the tree the workflow takes its
   "No zip found" branch and builds the checkout.
3. **No `.yml`/`.yaml` file was created or edited.** Two workflow files arrived inside the zip and
   were discarded, so the repository workflows are byte-identical to before.

## Batch 12 features implemented

| Spec section | Delivered |
| --- | --- |
| 7. Global inventory root cause | `src/data/inventory.ts` — one ownership list, one placement per object across all islands, satchel with location, idempotent `repairItemState` that restores ownership older 3D builds dropped and removes second copies |
| 10. Starter farming | Six plots, wheat/carrot/pumpkin, plant → water → grow → harvest, four visible stages, timestamp growth, no early or double harvest, habit boost once per habit per day |
| 11. Forest gathering | 8 resource trees and 5 stone deposits with markers, yield feedback, 4 h regeneration and single credit per collection |
| 12. Desert market | One-way exchanges (5 wheat → 2 timber, 4 carrots → 2 stone, 2 pumpkins → 3 timber, 3 fish → 4 stone) and four coin-priced decorations, all through the reward ledger |
| 13. Snow fishing, digging, expeditions | 3 holes (30 min), 4 dig sites (8 h, deterministic treasure roll), expedition board with energy, objectives, progress, claim once and abandon |
| 14. Volcanic crafting and upgrades | Three forge recipes, upgrade station with coins + resources, levels 1–3, identity and placement preserved, visible growth in 2D and 3D |
| 15. Crystal island | 6 deposits (8 h), crystal forge with four objects, one-way transformation that keeps instance id/owner/position, fast travel to unlocked islands only |
| 16. Interaction system | One `runWorkAction` dispatcher; every refused action returns a reason and never half-applies |
| 17. Day/night and weather | Kept beta.4's cycle and weather, now matched to each island and reused by the viewer |
| 18. Landscape HUD | Resource strip in the landscape viewer, joystick/look/bag/help/exit layout preserved, safe-area insets respected |
| 19. Economy | Coins move only through the reward ledger (`kind: 'world'`, sanitised and titled); resources are clamped on load |

## Where the systems live

Batch 12 is implemented **inside the existing View Island environment**, not beside it. The Island
tab keeps its original "View Island" button; tapping it opens the same `island-viewer` route and the
same `startGame3d` landscape scene. Inside that scene the player now gets:

- a **Work drawer** in the landscape HUD (`Work` button) holding farming, gathering, market,
  expeditions, the forge, crystals, the satchel and fast travel;
- a **proximity prompt**: walking up to a plot or node offers Water / Harvest / Collect and performs
  it in-world;
- **double-tap** on a plot or resource node acting on it directly (placements keep their existing
  double-tap menu);
- an in-game **resource strip**, **toasts** for every action and the existing exit / bag / help /
  camera-reset controls, all respecting safe-area insets.

The landscape viewer keeps its orientation lock, immersive mode, floating joystick, orbit camera,
double-tap interaction and per-island saved player position, and now also draws the farmland,
crops by stage, resource nodes (including depleted states) and upgraded objects. There is no second
gameplay surface: the 2D island tab no longer mirrors the farm or the market, and no tab, route or
Activity was added.

## Known gaps (reported, not hidden)

- **Section 2 (one connected ocean world with bridges between islands)** is not rebuilt. Travel
  between islands uses the Fast travel hub and the existing island selection; each island is still
  its own scene rather than one continuous landmass. This is the largest remaining piece of the
  spec and needs the renderer work that the 2D-era repository never had.
- **Sections 3–6** (barrier walls with proximity purchase dialogs, camera root-cause rewrite,
  joystick rewrite, blue stickman animation) are the beta.4 implementations, unchanged. They were
  not re-implemented because the shipped app already has them and no defect was reproducible here.
- **R23-04 and R23-05 are omitted.**
- Browser smoke scripts (`npm run test:browser:*`) need a real Chromium and cannot run in this
  environment; `npm test`, `tsc --noEmit` and `npm run build` are green instead.

## Verification

```
npx tsc --noEmit   # clean
npm test           # 124 tests, 124 pass (96 inherited from beta.4, 28 new in tests/batch12.test.ts)
npm run build      # vite build + PWA, 68 offline assets
```
