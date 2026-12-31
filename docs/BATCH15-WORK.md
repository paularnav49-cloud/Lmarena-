# Batch 15 — Economy split, work state machine, tools, shops and world polish

**Version:** `1.0.0-beta.8` (unchanged app version; schema `7`) · **Base:** Batch 14 (`main` @ `b11b096`, branch tip `f32d789`) · **Scope:** the existing **View Island** landscape environment, upgraded in place.

Everything below is implemented, compiled and tested in this workspace. Items that need a real
Android device (touch latency, GPU frame time, APK install) are listed honestly in §12 as pending.

---

## 1. What this batch changes, in one table

| Spec section | What shipped | Where |
| --- | --- | --- |
| §2 economy split | Coins / available XP / lifetime XP / resources; level follows lifetime XP | `src/data/economy.ts`, `rewards.ts`, `types.ts` |
| §3 unlock prices | 0 / 500 / 1,200 / 2,500 / 5,000 / 10,000 coins, charged once | `src/data/islands.ts` (unchanged, re-verified) |
| §4 work machine | 7 states, begin → wait → claim, claim ledger, cooldowns, daily caps, energy | `src/data/work.ts` |
| §5 professions + stations | 6 professions, 14 stations with world positions, 22 activities | `src/data/activities.ts`, `features/game3d.ts` |
| §6 farm leak | plots are island-scoped (`farmPlots(state, islandId)`); non-starter islands return `[]` | `src/data/world.ts` |
| §7 two shops | Tools tab priced in XP only; items/seeds/coin shop; own/insufficient/duplicate rules | `src/data/tools.ts`, `features/work.ts` |
| §8 rewards + energy | XP table, energy cap 10 / start 3, +1 per habit per day, +1 per 20 min | `src/data/work.ts`, `world.ts` |
| §9 trees | canopy-first rebuild, 25 % trunk penetration, ≥25 % cluster overlap, one group | `features/game3d.ts`, `vegetation.ts` |
| §10 jump | 120 ms input buffer, 80 ms coyote time, single writer in the loop | `features/jump.ts`, `game3d.ts` |
| §11 humanoid | 1.80 / 0.55 / 0.35 m proportions, roughness 0.60, clearcoat 0.12 | `features/player.ts` |
| §12 textures | 256 / 512 / 1,024 tiers, 48 / 96 / 160 MB ceilings, flat-colour fallback | `features/textures.ts` |
| §13 lighting | frozen golden hour (no time input, no weather) | `features/daylight.ts` |
| §14 vegetation | wind sway clamped so a canopy can never detach from its trunk | `features/wind.ts` |
| §15 persistence | schema v7, lossless v1–v6 migration, never wipes progress | `src/data/state.ts` |
| §16 UI | directory cards, two-tab shop, tools tab, single safe-area inset, 46vh/420px sheet | `features/work.ts`, `styles/main.css` |
| §18 tests | 22 new tests, 262 total, all green | `tests/batch15.test.ts` |
| §19 performance | texture budget helper, geometry caps, existing quality profiles | `features/textures.ts`, `quality.ts` |
| §20 delivery | this file, ZIP, existing APK/extraction workflows | `docs/`, `scripts/package_project.py` |

## 2. Economy: two XP counters (§2, §15)

```ts
rewards.xpAvailable   // spendable, falls when a tool is bought
rewards.xpLifetime    // monotonic, drives the level, never falls
rewards.xp            // legacy mirror = xpAvailable, kept for one release
invariant: 0 <= xpAvailable <= xpLifetime
```

* Habit completions award **both** counters (`awardCompletion`), and undo subtracts from
  `xpAvailable` only, so undoing a completion can never demote the player.
* `level = levelProgress(xpLifetime)`.
* `checkEconomy` / `repairEconomy` enforce the invariant on load instead of throwing the save away;
  the higher of the two numbers wins when a partially migrated save disagrees.
* **v6 → v7 migration:** a legacy `rewards.xp` is grandfathered into both counters. Habits,
  completions, coins, inventory, placements, pets, unlocks and history are not rewritten.
* Coin purchases and XP purchases never share a ledger: tools are bought with XP only, items with
  coins only, and selling pays coins while granting **0 XP**.

## 3. Work: one state machine (§4, §5, §8)

`src/data/work.ts` owns the lifecycle:

| State | Meaning |
| --- | --- |
| `LOCKED` | missing tool, wrong island, or another requirement is unmet (reason shown on the card) |
| `AVAILABLE` | can be started now |
| `NAVIGATING` | selected, player is not at the object yet |
| `IN_PROGRESS` | timed interaction running (energy already reserved, rewards not computed) |
| `READY_TO_CLAIM` | timer finished, one claim pays |
| `COMPLETED` | claimed; the bucket is in the ledger |
| `COOLDOWN` | the node/plot activity is resting, reason includes the remaining time |

Rules enforced in code:

* Selecting a card **never pays**. `beginActivity` validates tools, energy, daily cap, cooldown and
  the target, then stores `{activityId, targetKey, startedAt, endsAt}`.
* `claimActivity` is the **only** function that pays. It refuses: another activity's progress, a
  timer that has not finished, a cooldown, an unmet target, a repeated claim bucket
  (`activity|target|date`), and a claim within `CLAIM_GUARD_MS` of the previous one.
* A second interaction cannot start while one is running ("Finish or cancel the current activity
  first"), and cancel spends nothing.
* Claims survive a reload: `claims` (last 200), `cooldowns`, `daily` and `inProgress` are all
  sanitized and persisted, so a restart cannot duplicate a reward.
* Rapid taps on the same control collapse into one action in the DOM bridge (220 ms window).
* 22 activities across the six professions; 14 stations carry world positions so their props are
  built from the same table that the cards use.

## 4. Shops and tools (§7)

`src/data/tools.ts` holds the 25-tool catalogue. Per-island XP totals, asserted in tests:

| Island | XP |
| --- | --- |
| Starter | 1,250 |
| Forest | 1,900 |
| Desert | 3,050 |
| Snow | 4,750 |
| Volcanic | 6,600 |
| Crystal | 12,000 |
| **Total** | **29,550** |

* The free starter kit is the **Basic Hoe** and the **Watering Can**, so a brand-new player can sow
  and water without spending XP (no circular progression).
* Buying lowers `xpAvailable`, never `xpLifetime`; ownership, slot equip and "best tool wins" are
  deterministic; the same `requestId` can never charge twice; an owned tool cannot be bought again;
  insufficient XP or a locked island is refused with a readable reason.
* The shop UI has two tabs: **✦ Tools (XP)** and **◉ Items (coins)**. Seeds and decorations appear
  only in the coin tab, tools only in the XP tab.

## 5. Farm leak fixed without deleting anything (§6)

`farmPlots(state, islandId = state.islands.activeId)` returns the six starter plots only on
`FARM_ISLAND_ID` (`starter`); every other island returns `[]`. `hasFarm(id)` is exported for UI. No
user object, placement or plot is deleted — the plots simply stop being drawn and acted on where they
never belonged.

## 6. World: stations, new resource objects, trees (§5, §9)

* New node kinds render in the single `startGame3d` scene: **branch piles**, **berry bushes**,
  **mineral veins**, **sandstone blocks**, alongside trees, deposits, crystals, ice holes and dig
  sites.
* Stations are built as kiosks (post, coloured board, gold icon, stone base) from `STATIONS`; a
  double-tap opens the work directory. Stations are solids, so the player cannot walk through them.
* Trees are rebuilt **canopy-first**:
  `lowest = min(blob.y − 0.92·r)`, `canopyHeight = highest − lowest`,
  `trunkTop = lowest + 0.25·canopyHeight`, trunk sunk 0.05 m. Cluster radii are ≥0.18·h with a
  spread ≤0.12·h, so neighbouring clusters always overlap by ≥30 % (test asserts ≥25 % for five
  seeds). Trunk and canopy live in **one group**, so no part can drift away from the tree.
* Wind sway is clamped to a 1.6 m mask (≤0.08 m at the tips), under 2× the thinnest trunk radius.

## 7. Jump, character, textures, light, vegetation (§10–§14)

* **Jump (§10):** the button now only queues a press (`requestJumpInput`); the frame loop is the
  single writer (`consumeJump`) with a 120 ms buffer and 80 ms coyote time. Physics unchanged
  (gravity 19.6, height 1.15, 1/120 s sub-steps), so being airborne still refuses a second jump.
* **Humanoid (§11):** 1.80 m tall, 0.55 m shoulders, 0.35 m depth, 0.70 m arms, 0.90 m legs; shell
  roughness raised to 0.60 and clearcoat lowered to 0.12 for the cyan-blue look.
* **Textures (§12):** tiers 256 / 512 / 1,024 with ceilings 48 / 96 / 160 MB, `textureMemoryMb` and
  `budgetedTextureSize` helpers, flat-colour fallback when canvas is unavailable.
* **Lighting (§13):** unchanged from Batch 14 and re-verified — one fixed golden-hour rig, no time
  input, no weather branch anywhere.
* **Vegetation (§14):** the sway mask is clamped; grass and bushes use the same wind clock.

## 8. UI (§16)

* The work drawer is a **directory**: summary strip (available/lifetime XP, coins, energy), tabs for
  Work · Shop · Tools · Satchel · Travel, then cards grouped by station.
* Every card shows location, requirement (or the missing tool), energy, duration, daily usage, cost,
  rewards, and the reason it is unavailable.
* One solid primary action per card; claims are a separate, explicit button.
* Portrait phones get a bottom sheet capped at `min(46vh, 420px)` with its own safe-area padding;
  landscape keeps the right-hand panel. Touch targets stay ≥44 px.
* HUD copy distinguishes **coins** (islands, pets, furniture, items, materials, supplies) from **XP**
  (tools, equipment, upgrades) in the summary and in both shop tabs.

## 9. Files changed in Batch 15

```
A  src/data/activities.ts      stations, 22 activities, sell prices, sellable resources
A  src/data/economy.ts         dual XP counters, invariant check/repair
A  src/data/tools.ts           25-tool catalogue, purchases, equip, starter kit, daily sync
A  src/data/work.ts            7-state machine, readiness, begin/claim/cancel, energy regen,
                               expedition/travel helpers, legacy runWorkAction wrapper
M  src/data/rewards.ts         award/undo/sanitize for xpAvailable + xpLifetime
M  src/data/state.ts           SCHEMA_VERSION 7, sanitizeTools, work/consumables/energyAt,
                               v6 acceptance, repairEconomy on load, starter kit defaults
M  src/data/world.ts           island-scoped farmPlots/hasFarm, 8 new resources, 4 new node kinds,
                               grantResources/setNodeReset/bumpCount/advanceExpedition,
                               runWorkAction re-export
M  src/types.ts                v7 types: WorldWork.work, ToolRecord, WorkState, consumables
M  src/features/work.ts        directory cards, tools tab, two-tab shop, satchel, travel
M  src/features/gamework.ts    tabs, REACH 2.2, begin/claim bridge, tap guard, station interact
M  src/features/game3d.ts      new node meshes, station props, canopy-first buildTree
M  src/features/jump.ts        JUMP_BUFFER_MS / COYOTE_MS, JumpInput, consumeJump
M  src/features/player.ts      roughness 0.60, clearcoat 0.12
M  src/features/textures.ts    256/512/1024 tiers, budget helpers
M  src/features/vegetation.ts  tighter, larger canopy clusters (≥25 % overlap)
M  src/features/wind.ts        clamped sway mask
M  src/main.ts                 stale one-tap work path replaced by a pointer to the island
M  src/styles/main.css         work cards, tool grid, shop rows, pills, bottom sheet
A  tests/batch15.test.ts       22 new tests
M  tests/batch4|7|8-living|rewards|state|batch12|batch12-dom|batch14-jump|batch14-textures
                               schema, energy, resource-list, instant-action and tier expectations
A  HabitIsland-Batch15-Implementation-Spec.pdf   the canonical spec this batch implements
```

## 10. Verification (real, run in this workspace)

| Check | Result |
| --- | --- |
| `npx tsc --noEmit` | clean, 0 errors |
| `npm test` | **262 pass / 0 fail** (240 before Batch 15, 22 added) |
| `npm run build` | success, 68 PWA assets, same single 3D entry point |
| Schema migration | v1–v6 saves load; legacy `xp` grandfathered; no progress deleted |
| Duplicate protection | repeated claims, repeated purchases, restarts and rapid taps all covered by tests |
| Save size | sample state serializes well under the 512 KB budget |
| GitHub Actions | run **52919709368** on `e22a3b5`: success, artifact `HabitIsland-build` (6,620,750 B) |
| Project ZIP | 257 files, **990,752 B** (`delivery/HabitIsland-Batch15.zip`) |

### Test groups added (`tests/batch15.test.ts`)

1. v6→v7 lossless migration and starter-kit repair
2. available XP falls, lifetime XP + level never fall
3. economy repair keeps `0 ≤ available ≤ lifetime`
4. 25 tools, exact per-island XP totals, 29,550 catalogue total
5. duplicate / unaffordable / locked-island purchases refused
6. starter kit, equip and "best tool wins", one axe satisfies chop
7. seven states reachable, taps pay nothing, one claim pays once
8. claim timer, second interaction and cancel rules
9. tool gates, island gates, zero-energy tool-free activities
10. energy start/cap, passive regen, habit top-up
11. 14 stations, six islands, zero leaked farm plots
12. XP tools vs coin items/seeds separation in the drawer
13. canopy overlap ≥25 %, trunk penetration and sunk depth in the builder
14. texture tiers and memory ceilings
15. jump buffer / coyote / single-writer behaviour
16. 46vh/420px bottom sheet, safe-area and touch-target CSS
17. save size and persisted work fields
18. selling pays coins and 0 XP; every sellable resource has a price
19. expedition claim needs every objective; pays once
20. node cooldown persists across reload
21. in-progress work survives a restart and cannot be claimed twice
22. daily counters reset on a new day while cooldowns keep running

## 11. Performance notes (§19)

* Texture memory per tier is bounded by `TEXTURE_BUDGET_MB` and `budgetedTextureSize` downscales when
  the cache would exceed the ceiling.
* Station props and new node kinds reuse the existing shared materials (`sharedWood`, `sharedLeaf`,
  `sharedStone`, `gold`), so draw calls grow by props only, not by material.
* Tree rebuild keeps the same cluster count (3–5) and a single group per tree.
* Claims and cooldowns are computed from timestamps, so no per-frame work was added; the drawer only
  re-renders on interaction.
* Budgets from the spec (≤16.6 ms frame, ≤140 draw calls medium, ≤96 MB textures, ≤512 KB save,
  ≤12 ms save) are enforced where code can enforce them; actual frame time on a device is pending.

## 12. Pending device verification (not claimed as done)

These cannot be checked without a GPU/Android device, so they are deliberately listed as pending:

1. APK install and first launch on a real phone (landscape lock, immersive mode).
2. Frame time and draw-call count at medium/high quality on mid-range hardware.
3. Touch feel of the 2.2 m interaction radius, double-tap and the Jump button with the new buffer.
4. Visual confirmation of tree canopies, station props and the golden-hour lighting after the
   tree/texture changes.
5. Texture memory ceiling on a low-RAM device (the 1,024 tier is the risk).
6. Save/restore across a real force-stop and a process kill mid-interaction.
7. VoiceOver/TalkBack pass over the new cards and the bottom sheet.

## 13. Compatibility and migration warnings

* **Schema v7 is written on first save.** Older builds (v6 and earlier) will not understand the new
  `work` and `tools` blocks, so downgrading after this batch is not supported. Progress is never
  wiped by the upgrade itself.
* **APK signing:** Batch 14 introduced a release build with a persistent signing key. Installing a
  differently signed build over it requires uninstalling first, which **wipes local data** — export a
  backup before switching keys.
* No new tab, screen, renderer or engine was introduced. `startGame3d` is still the only 3D entry
  point and `new THREE.WebGLRenderer(` still appears exactly once.

## 14. How to verify locally

```bash
npm ci
npx tsc --noEmit
npm test                # 262 tests
npm run build           # PWA + web build
python3 scripts/package_project.py /tmp/HabitIsland-Batch15.zip
```

For the APK, run the existing **Build APK** workflow on the branch tip (not a re-run of an older
commit). The extraction workflow is generated from
`.github/workflows/extract-project.yml` as before.
