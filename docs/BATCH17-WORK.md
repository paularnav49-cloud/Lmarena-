# Batch 17 — Living Islands & Functional Gameplay

**Version:** `1.0.0-beta.10` (schema `7`, unchanged — Batch 17 adds no persisted fields, it only adds
tolerant sanitising for older saves) · **Branch:** `arena/c9f51e56-lmarena` · **Base:** Batch 16 tip `ad49076`
**Scope:** the same **View Island** landscape sandbox, grown in place. No new tab, no second renderer, no
second game screen, no changed package name, no new build config, no removed project file.

Automated verification in this workspace:
`npx tsc --noEmit` **clean** · `npm test` **312 pass / 0 fail** (278 inherited + 34 new) · `npm run build`
**OK**, 68 offline assets. The new `tests/scene-smoke.test.ts` builds the **whole 3D scene** in jsdom with an
injected renderer, so a startup crash now fails the suite instead of reaching a phone (§6). GPU-only behaviour (frame time on a real Android device, texture sharpness,
shadow softness, touch feel, APK install) is listed in §7 and was **not** claimed as verified.

---

## 1. What shipped

| Spec | What actually changed | Files |
| --- | --- | --- |
| §1 islands 2–3× | `ISLAND_RADIUS 11.8 → 20.0`, `WALK_RADIUS 19.5`, `BRIDGE_SHORE 19.3`, `COAST_RADIUS 20.35`, `COAST_SKIRT_RADIUS 21.1`, `WORLD_SPACING 51`. Walkable area is **2.73×** the old disc (asserted). Terrain, slope, barrier, bridge landing and spawn all derive from the constants, so collision, camera, joystick, barriers and ocean shoreline follow automatically. The land mesh, grass/skirt rings, shoreline and the renderer's `surface()`/`surfaceAtPoint()` were re-derived from the same numbers, so nothing uses the old 11.8 m formula. | `worldmap.ts`, `game3d.ts`, `ocean.ts` (radius input) |
| §1 paths & scenery | `islandPaths()` builds ribbon meshes from the island centre to the shop, the guide and every bridge mouth (width tapers 1.6 → 1.1 m, follows the height field). Scenery now fills two deterministic rings (9.4 m, 14.0 m, 28 candidates) and keeps the middle open. | `islandplan.ts`, `game3d.ts` |
| §2 physical shops | New `islandplan.ts` gives every island a **shop, guide, work area and path set**. `buildShop()` builds an open-front themed stall: plinth, three walls, corner posts, two-slope roof with ridge, awning, counter with supports, two shelves of real merchandise plus two counter items, a painted canvas signboard and two lanterns. `buildNpc('keeper')` stands behind the counter. Six themed shops with six different stock lists (Starter General Store, Forest Woodworker's, Desert Trading Post, Snow Winter Supply, Volcanic Forge Shop, Crystal Merchant). The prompt/raycast key `shop:<island>` opens the **existing** shop sheet on its `shop` tab — the shop code was converted, not replaced. | `islandplan.ts` (new), `buildings.ts` (new), `toolmodels.ts` (new), `game3d.ts`, `gamework.ts` |
| §3 work areas + guides | `buildWorkArea()` gives each island a profession landmark (farm rows, grove with stumps/logs, quarry with ore rocks, ice hole + sled, forge, altar). `buildNpc('guide')` is a full humanoid built from the shared player rig (hat + apron + head), idling via the existing motion rig. The guide panel explains the work, names the required tool, lists the island's activities and sells gathered resources. Keys `guide:<island>` / `workarea:<island>`. Activities are the **existing** real ones (start → duration → claim at the object, energy, cooldowns), never instant resource buttons. | `buildings.ts`, `islandplan.ts`, `work.ts`, `trade.ts`, `gamework.ts` |
| §4 inventory | Six-tab drawer `directory · guide · shop · tools · bag · travel`. Bag categories **Tools / Resources / Items / Pets**, quantities stacked, icons + names + counts. Owned-but-not-equipped tools are shown as such; equip/unequip toggles per slot. The HUD **Bag** button
  now opens this tab directly (it used to only collapse the legacy 2D item strip). The equipped tool is attached to `rig.handR` and rebuilt only when the equipped set changes. Consumables (seeds, basket charge, energy tonic) decrement on use and come from the same stock the shop sells. Purchases, work gains and guide sales all write through the same guarded functions, so there is no path that grants an item invisibly. | `inventoryview.ts` (new), `tools.ts`, `work.ts`, `trade.ts`, `gamework.ts`, `player.ts` (`handL`/`handR`) |
| §5 textures | `toolmodels.ts` builds procedural, texture-mapped props: wood grain, iron, steel, stone, crystal (transmission + shine), basket weave, cloth, rope, glow. Every tool slot gets a distinct silhouette (axe head + haft, pick head, rod + reel + line, hoe blade, hammer, watering can + spout, sickle, shovel, drill, basket, tongs, extractor, transformer, crafting tools). Merchandise props per theme. All assets generated locally from canvas, no API, no paid asset. | `toolmodels.ts` (new), `textures.ts` (reused) |
| §6 living pets | `pets.ts` motion state machine: idle → wander within 3.4 m → follow at a trot when farther than 6.5 m, stop at 2.2 m, deterministic per-pet phase, blocked targets re-planned instead of pushing into walls, `clampToIsland` keeps every pet inside the walkable disc. The renderer stores one `PetMotion` per placed pet and steps it every frame against island walkability **and** the solid list, so pets never enter the shop, the house or the sea. Owned pets, coin prices and placements are untouched; no pet history screen was added. | `pets.ts` (new), `game3d.ts` |
| §7 item flow | `buyFromShop` (catalogue + island stock check), `purchaseTool` (XP, guarded by `tools.purchases`), `buySeeds` (coins), `beginActivity`/`claimActivity` (equipped-tool gate, energy, cooldown, single claim), `sellToGuide` (amount validation, `SALE_CAP 25`, coins paid, `min(40, coins/6)` XP, ledger id `sale:<id>`). Failed transactions return the *same* state object, so nothing can be half-applied. | `trade.ts` (new), `work.ts`, `purchases.ts`, `tools.ts` |
| §8 preserved | Habits/scheduling, XP/levels/coins, unlocking, daily bonus, movement/camera/jump, humanoid player, fixed golden-hour lighting, ocean, clouds, save format, offline behaviour: all inherited tests still pass unmodified in intent. No flat screen filter, no weather, no day/night, no second viewer. | — |
| §9 quality | Reusable builders (`buildShop`, `buildWorkArea`, `buildNpc`, `buildToolModel`, `nodeLayout`) drive all six islands — the six shops are data, not six code paths. Node placement is one cached golden-angle layout (O(n²) once per island, not per frame). Shop meshes share per-island materials; prop materials are shared across models. Prompts update at 5 Hz instead of every frame. No backend, no paid API, no account, package name and Gradle/Capacitor config untouched. | `nodelayout.ts` (new), `buildings.ts`, `game3d.ts` |
| §10 tests | `tests/batch17.test.ts` — 32 logic tests; `tests/scene-smoke.test.ts` — 2 scene tests that build the real scene in jsdom (shop, guide, work area, paths, NPC heights, held tool, rendered frames, stop, renderer-failure message). Four inherited tests were updated to new, intended contracts (equipped-tool gating, bag label, drawer tab names, flood-fill window). | `tests/batch17.test.ts`, `tests/scene-smoke.test.ts`, `jsdom` dev dependency |

---

## 2. Files

**New**
- `src/data/islandplan.ts` — per-island shop/guide/work plans, stock, interactables, paths, guide summary.
- `src/data/layout.ts` — shared ring/slot geometry used by plans (no import cycles).
- `src/data/nodelayout.ts` — world-space node layout, cached per island + bridge shape.
- `src/data/trade.ts` — shop purchase, seed purchase, consumable use, guide sales.
- `src/data/pets.ts` — pet motion state machine.
- `src/data/inventoryview.ts` — bag categories/rows, consumables catalogue.
- `src/features/buildings.ts` — palettes, sign texture, shop, work area, NPC builders.
- `src/features/toolmodels.ts` — procedural tool + merchandise models, shared prop materials.
- `tests/batch17.test.ts` — 32 tests.
- `docs/BATCH17-WORK.md` — this file.

**Modified**
- `src/data/worldmap.ts` — island/world constants, terrain, barriers, spawn, walkable radius.
- `src/data/tools.ts` — equip/unequip, equipped-tool gate, starter-tool guarantee, purchases.
- `src/data/work.ts` — equipped-tool requirement, claim radius, tool hints, station keys.
- `src/data/activities.ts` — station slots derived from the layout.
- `src/data/purchases.ts` — catalogue-based item purchase with guard window.
- `src/features/game3d.ts` — new world scale, `surfaceAtPoint`, shop/guide/work area/NPC/paths, held
  tool, pet motion, node positions, prompt refresh, cleanup.
- `src/features/gamework.ts` — new drawer tabs, shop/guide/bag panels, `shop:`/`guide:`/`workarea:`
  routing, sell/equip/buy actions, guide distance gate, node positions.
- `src/features/work.ts` — tools/shop/satchel/guide/travel panels, resource HUD.
- `src/features/player.ts` — `handL`/`handR` anchors.
- `src/features/island.ts` — in-world help text for shops, guides and the bag.
- `src/features/settings.ts`, `package.json` — version `1.0.0-beta.10`.
- `tests/batch12-inworld.test.ts`, `tests/batch12.test.ts`, `tests/batch14-bridge-access.test.ts`,
  `tests/batch15.test.ts` — four assertions brought in line with the new contracts.

**Unchanged on purpose:** `state.ts` schema, `build-all.yml`, `build-apk.yml`, Capacitor/Gradle config,
package name, existing assets and docs from previous batches.

---

## 3. World constants

| Constant | Value |
| --- | --- |
| `ISLAND_RADIUS` / `WALK_RADIUS` | 20.0 / 19.5 m |
| `BRIDGE_SHORE` / `BRIDGE_DECK_Y` / `BRIDGE_WIDTH` | 19.3 / 0.55 / 3.5 m |
| `COAST_RADIUS` / `COAST_SKIRT_RADIUS` | 20.35 / 21.1 m |
| `WORLD_SPACING` | 51 m |
| Island centres (starter-relative) | starter (0,0) · forest (0,−51) · desert (51,0) · snow (0,51) · volcanic (−51,0) · crystal (0,102) |
| Shop / guide / work spot | r 14.2 SE · r 13.6 SW · r 11.9 SW+0.35 |
| Walkable area vs Batch 16 | **2.73×** |

---

## 4. Gameplay flow

1. **Free start** — `hoe.basic` and `can.basic` are owned and equipped on a brand-new save; both are in
   the bag and the hoe is in the player's hand.
2. **Shop** — walk to the sign, prompt `Talk to <keeper>` → drawer opens on **Shop**: tools cost XP,
   items/seeds cost coins, stock is per island. Buying equips a tool of a new slot and adds items to
   the bag immediately.
3. **Guide** — walk to the humanoid by the work area: the guide explains the work, names the tool,
   lists the activities and **sells** gathered resources (coins + small XP, capped at 25 units).
4. **Work** — pick an activity in the directory, walk to the matching object, perform it; the work
   needs the *equipped* tool, takes time, consumes energy, yields resources into the bag and cools down.
5. **Bag** — Tools (equip/unequip), Resources (quantities), Items (decorations + consumables), Pets.

---

## 5. Automated tests executed

`npx tsc --noEmit` → clean. `npm test` → **312 pass, 0 fail**.

New (`tests/batch17.test.ts`, 32):

1. area ratio 2–3.2×, continuous coast, land above the water line
2. walkable disc covers the new island; the sea starts at the shore; bridges land on the coast
3. renderer reads the shared constants, no hard-coded radius, `surfaceAtPoint` used
4. paths connect centre→shop/guide/bridge mouths, stay on land, walkable width
5. six themed shops, six names, four+ stock each, all placed on walkable ground clear of bridges
6. shop building geometry: ≥25 meshes, counter height, keeper behind the counter
7. six distinct work-area kinds, each with props
8. keeper and guide are full humanoids (≥10 meshes, >1.7 m tall)
9. proximity prompt offers `shop:` and `guide:`; interactables are `shop/guide/workarea`
10. guide summary explains work + tools; sales pay coins and XP, keep the remainder, respect the cap
11. a failed sale returns the same state (no silent loss)
12. free starter tools owned, equipped and listed in the bag
13. purchased item appears immediately; repeatable stock can be re-bought
14. an item the island does not stock cannot be bought
15. equip/unequip never deletes a tool, one tool per slot
16. resources stack and survive a save round-trip
17. bag categories: tools / resources / items / pets
18. the equipped tool hangs off `handR` with real geometry
19. every tool slot has a procedural model with ≥2 parts (shared materials)
20. pet wanders near the player and closes the distance when left behind
21. pet never enters a building footprint or leaves the walkable disc
22. pets cost coins, are owned once, placed on a free tile
23. end-to-end: buy axe → equip → chop → claim wood/XP → sell to guide → node cools down
24. work refuses an owned-but-shelved tool and explains the equip step
25. island switching keeps tools, resources and item counts; six distinct plans
26. nodes spread over the new island, no stacking, some beyond 9 m; renderer and prompt agree
27. nodes never overlap the shop, guide or work area
28. habit/economy invariants, one renderer, one 3D viewer, fixed daylight
29. new modules contain no network calls
30. shop signs and greetings are real text
31. a v6 save upgrades to v7, keeps resources/island/inventory and gains the free tools
32. renderer wiring: shop, keeper, guide, work area, hand tool, pet stepping, node layout
33. **scene smoke**: the real scene builds in jsdom — >300 meshes, `shop:/guide:/workarea:starter` present,
    ≥6 path ribbons, keeper and guide >1.6 m, the hoe is in the hand, every mesh has a finite position,
    scale and bounding sphere (no silently invisible geometry), the player stands on the surface, frames
    are rendered, `stop()` stops the loop
34. **renderer failure**: a throw during renderer creation shows `3D graphics are unavailable` instead of
    a blank screen

Updated inherited tests (intended contract changes, not weakened assertions):

- `batch12.test.ts` — the forge needs the hammer **equipped**, not merely owned.
- `batch12-inworld.test.ts` — bag panel label; drawer tabs are `data-panel="satchel"/"travel"`; node
  prompts use the world-space layout.
- `batch14-bridge-access.test.ts` — the flood-fill window derives from the targets (the world is
  larger); the "blocked bridge" case now parks a building on the mouth instead of the old −7.4 m house.
- `batch15.test.ts` — fishing needs the rod equipped; drawer tab labels.

`npm run build` → OK, 68 offline assets. No warnings beyond the pre-existing 500 kB chunk notice.

---

## 6. Defects found and fixed during this batch

- **Pets did not actually follow.** `stepPet` set `mode = 'follow'` but left the target at the pet's own
  position, so a left-behind pet trotted in place. The follow target is now the player's position each
  tick; the test simulates 15 s of a player 12 m away and asserts the gap closes.
- **The proximity prompt never updated.** `workApiRef.player(x, z)` was never called from the frame loop,
  so "walk up to the shop" could not appear. It now refreshes at 5 Hz.
- **Nodes would cluster in the middle.** The old 8×8 decoration tile grid only spans 8.75 m; resource
  nodes now use a cached world-space golden-angle layout that avoids bridge mouths, the shop, the guide,
  the work area and each other.
- **Shop stations drew a floating sign inside the new building.** The station loop now skips `shop`
  stations on the active island (the building is the shop), while other islands keep their station prop.
- **The game opened to an empty navy screen (reported from a device).** `refreshHeldTool()` was called one
  line *above* `let gameState = state`, so it read `gameState` in its temporal dead zone, threw a
  `ReferenceError` during scene setup and aborted `startGame3d` before the first frame - the HUD mounted,
  the canvas stayed empty, and no error surfaced because the renderer had already been created
  successfully. The call now runs after the state exists, and `tests/scene-smoke.test.ts` reproduces the
  old ordering as a failing test: with the early call restored, both scene tests fail with the same
  `ReferenceError`. The native letterbox band beside a display cutout is also painted in the game's navy
  now (`html:has(body.island-viewer-open)` + `body.island-viewer-open`) so no cream strip can show through.

---

## 7. Limitations and what was **not** verified

- **No GPU in this sandbox.** Frame time, shadow quality, texture crispness, tone mapping and touch feel
  were not measured. Scene *construction* is now executed headlessly (jsdom + injected renderer), which
  proves the scene builds and frames are issued, but nothing here rasterises a pixel: the visual result is
  still device-only.
- **Inventory icons are still emoji glyphs**, not rendered thumbnails of the 3D props. The 3D models are
  procedural and match the tool/item they represent, but the bag does not render them to a canvas.
  Making the icons literal renders of the meshes is the natural next step if that matters.
- **NPC animation is idle-only** (breathing/sway from the shared motion rig). Keepers and guides do not
  walk or turn to face the player while idling beyond their placed yaw.
- **Pets do not path around obstacles**: they stop and re-plan when blocked. In a corner they can pause
  for up to ~0.4 s before picking a new target.
- **No new persisted fields**, so there is no new migration step; the v1–v7 upgrade path is exercised by
  a test that strips the Batch 17-era `tools.equipped`/`tools.purchases` keys from a save.
- **APK install/signing** was not performed here. The workflow artifact still uses the repository's
  existing signing configuration; treat the keystore as the source of truth and keep a backup before
  installing over an existing app if you care about its data.

---

## 8. Manual device checklist (not automated)

1. Open **View Island** on a phone in landscape: the island should look roughly three times wider than
   before, with a visible shop, guide and work area, and no visible seam where the old shore was.
2. Walk to the shop: the prompt appears from a few metres away; tapping it opens **Shop** with that
   island's keeper name and stock.
3. Buy a tool you can afford in XP: it appears in the bag, equips, and a model appears in the hand.
4. Walk to the guide: the guide panel names the work and the tool; sell a few resources and confirm the
   coins and XP change once (double-tap must not double-sell).
5. Perform one activity start-to-finish at its object: energy drops, the prompt shows progress, the
   claim adds resources once, and the node shows a cooldown.
6. Adopt a pet, place it, walk away: it should follow; walk through the shop and confirm it stops at the
   wall instead of entering.
7. Cross a bridge both ways and rotate the camera: no clipping, no camera popping at the new shore.
8. Kill and relaunch the app: inventory, equipped tool, resources, pets and island progress are intact.
