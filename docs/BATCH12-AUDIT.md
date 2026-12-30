# Batch 12 pre-implementation audit

Every fact below was read from this repository (`1.0.0-beta.5`). Nothing here is assumed.

## 1. Existing View Island entry point

| Step | Real code |
| --- | --- |
| Button | `src/features/island.ts` — `islandScreen()` renders `.viewer-launch` with `data-action="view-island"` |
| Handler | `src/main.ts` — `case 'view-island'` → remembers scroll, sets `islandView.viewer = true`, `navigate('island-viewer')` |
| Route | `src/app/router.ts` — `'island-viewer'` is a non-navigation route (`allRoutes`), so the bottom nav still has exactly six entries |
| Screen | `src/main.ts` — `render()` uses `gameModeScreen(state, islandView)` whenever `route === 'island-viewer'` |
| Runtime | `src/main.ts` — dynamic `import('./features/game3d')` then `startGame3d(state, update, exit)`; `stopGame3d()` on leave |
| Exit | `data-game-action="exit"` → `exit()` → `stopGameMode(); navigate('island')` |

## 2. Landscape and immersive behaviour

`src/features/game3d.ts` registers the native plugin `GameOrientation` and, on start, calls
`setLandscape()`, `setImmersive({enabled:true})` and `screen.orientation.lock('landscape')`.
`stopGame3d()` reverses all three (`setImmersive(false)`, `setPortrait()`, unlock) and restores the
app. Native side: `android/app/src/main/java/com/habitisland/app/GameOrientationPlugin.java`.

## 3. Rendering architecture

One `THREE.WebGLRenderer` over the `<canvas>` inside `.game3d`, driven by a single
`requestAnimationFrame` loop. The island is a procedural radial vertex-coloured landform
(`surface(r, a)` height function), a coastline ring, an animated water plane, themed perimeter
scenery, procedural props per owned item (`addPlacement`), pets (`addPetModel`), and — since Batch
12 — farmland and resource-node props. Sky, fog and light are derived from
`currentPhase()`/`currentWeather()` in `src/data/living.ts`.

## 4. Player controller

A blue stickman group (torso, two arms, two legs) with `player.position` from `x`, `z`, walk-cycle
`sin` animation on limbs, gravity (`verticalVelocity`), ground snapping to `surface()`, a 10.2-unit
sea clamp and solid-prop collision (`solids` array of `{x, z, r}`).

## 5. Camera controller

Third-person orbit: `camYaw`, `camPitch` (clamped −0.65…0.92), `camDist` (4…9, wheel), pointer drag
on `.game-look` for yaw/pitch, camera position lerped toward an orbit target with a sea clamp, a
ground clamp and an occlusion raycast against placements. Position is saved per island in
`localStorage` under `habitisland-player-<islandId>`.

## 6. Inventory architecture

`state.inventory` is the single owned-object list. Batch 12 made `src/data/inventory.ts` the
repository: `capacityFor`, `islandLayout`, `locationOf`, `itemLedger`, `placeFromInventory`,
`movePlacementTo`, `liftPlacement`, `repairItemState`. Both the 3D viewer and the 2D island tab go
through it, so an object is owned once and stands once across all islands.

## 7. Placement architecture

3D: `placementGhost` preview follows the player, `data-game-action="place"` /
`"cancel-place"` / `"relocate"` / `"remove"`, double-tap raycast to select an object.
2D tab: `placeItem`, `movePlacement`, `removePlacement` in `src/data/island.ts` (thin wrappers over
the repository). Batch 12 farmland and node tiles are blocked in both paths.

## 8. Island data

`src/data/islands.ts` — `ISLANDS`: Starter 0, Forest 500, Desert 1 200, Snow 2 500, Volcanic 5 000,
Crystal 10 000, with `purchaseIsland`, `selectIsland`, `renameActiveIsland`, `syncIslandProgress`.
Ownership lives only in `state.islands.unlockedIds` (no second unlock flag was added).

## 9. Persistence

`src/data/storage.ts` writes the state to `localStorage` with an atomic mirror and history key;
`src/data/state.ts` (`SCHEMA_VERSION = 6`) normalises everything on load, now including the Batch 12
world work block, and then runs `repairItemState`. Backup/restore uses the same sanitiser.

## 10. Navigation

`src/app/router.ts` — `routes`/`navRoutes` are the six tabs (`home`, `island`, `habits`, `shop`,
`progress`, `settings`); achievements, missions and `island-viewer` are reachable but not tabs.
Batch 12 added **no** route and **no** tab.

## What was reused, modified and added

- **Reused unchanged**: navigation, home, habits, shop, progress, settings, achievements,
  missions, backup, pets, living weather, orientation plugin, scorer/reward ledger.
- **Modified**: `src/features/game3d.ts` (work props, work bridge, double-tap on plots/nodes,
  placement ownership), `src/features/island.ts` (HUD entry points; the island tab keeps only the
  original View Island button), `src/data/island.ts` (delegates to the repository),
  `src/data/state.ts` (sanitises world work), `src/data/rewards.ts` (world ledger kind),
  `src/data/pets`/`living.ts` untouched apart from rendering reuse.
- **Added**: `src/data/inventory.ts` (inventory repository + repair), `src/data/world.ts` (farming,
  gathering, market, fishing, excavation, expeditions, crafting, upgrades, transformation, travel),
  `src/data/catalogue.ts` (new objects beside the shop catalogue), `src/features/work.ts` (panel
  markup shared by the drawer), `src/features/gamework.ts` (in-world drawer, proximity prompt,
  toasts, action bridge), `tests/batch12.test.ts`, `tests/batch12-inworld.test.ts`.

No new Activity, Fragment, tab, route, second renderer or duplicate island screen exists.
