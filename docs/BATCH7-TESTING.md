# Batch 7 — Island Expansion, Economy & 2.5D Graphics

## Automated checks executed in the project workspace

- `npm test`: **90/90 passing** (75 existing/core checks, six reminder checks, and nine new Batch 7 tests).
- `npm run build`: passed TypeScript check, Vite production build and PWA cache generation (67 offline assets in the current build).
- Batch 7 unit coverage includes the six island names/prices; insufficient funds; duplicate unlock prevention; per-island layout and names; collision/bounds rejection; v4-to-v5 migration; world/backup round trip; aggregate island coin spend without island purchase records; rarity/price catalog; theme rendering and zoom-control markup.
- The JavaScript and SVG rendering use existing lightweight Vite/Capacitor and SVG assets; no 3D engine, paid asset or runtime network dependency was added.

## Not verified in this workspace

No physical mid-range Android phone, Android emulator performance profiling, Android touch gesture run or notification device check was available. The Batch 7 Android APK workflow is included in the project, but a Batch 7 GitHub Actions run has not been executed here. Do not interpret unit markup/geometry tests as device certification.

## Manual checklist — island purchasing

1. Start with a local v4 HabitIsland install/backup. Confirm habits, schedules, history, XP, coins, inventory, reminders, theme and stats remain present after installing the update; export and validate a backup first.
2. On Island, verify Starter is free and initially active. With fewer than 500 coins try Forest and confirm the clear shortfall message does not change balance or unlock state.
3. With at least 500 coins choose Forest, inspect the confirmation and cancel; verify nothing changes. Confirm unlock and verify one 500-coin deduction. Tap unlock again—there must be no second charge.
4. Repeat unlock price checks for Desert (1,200), Snow (2,500), Volcanic (5,000) and Crystal (10,000). With sufficient rewards, confirm each unlock exactly once.
5. Buy/place different items on Starter and Forest. Switch repeatedly and restart the app; confirm each layout and custom name remains independent. Locked islands must not be selectable.
6. Export a v5 JSON backup containing unlocked worlds and multiple layouts; restore only after reading the replacement confirmation. Re-import a genuine v4 backup and confirm it safely migrates, with its old layout on Starter. Corrupt/unsupported backup must leave all current data untouched.

## Manual checklist — shop/economy

1. Filter by category and Common/Rare/Epic/Legendary. Preview item artwork/name/rarity/price. Verify 26 additions render without missing artwork.
2. Try an unaffordable item; balance and inventory must not change. Confirm an affordable purchase and test unique-item duplicate blocking and repeatable copies.
3. Check starter items remain low-cost; look for 15,000-coin Sky Castle. Complete habits and confirm existing XP/coin award rules remain unchanged; placing/moving/removing scenery gives no reward. Verify no island purchase history screen or island transaction-log entries appear.
4. Confirm legacy shop inventory/ownership and placed objects still render after upgrade; validate old restore backup retains catalogue IDs.

## Manual checklist — island gestures, visuals and performance

1. On each of six worlds inspect distinct ground color, terrain and built-in scene details. Verify starter-only cottage scenery does not overlay the other themed landscapes.
2. Place a decoration on an empty cell; verify preview/grid, snapped tile placement, no overlap on occupied/reserved cells and readable labels. Move/remove and confirm inventory ownership is unchanged.
3. On a touch screen pinch to zoom, drag the background to pan, use zoom buttons and mouse-wheel on browser. Confirm object drag still selects/moves objects, tapping a tile still places, and reset view restores the default.
4. Check animated water at low brightness and with reduced motion enabled. Confirm animation is subtle and stops under reduced-motion preferences.
5. On a mid-range Android device use the scene for several minutes, scroll long inventories and rotate/reopen the app. Watch for dropped frames, excessive heat, battery drain, memory growth, touch misfires, cropped scenery and layout overflow.
6. Repeat existing core checks: habit creation/edit/archive/restore/completion/undo, reminders enable/disable, progress/history, themes, offline relaunch and validated JSON restore. Physical Android verification is still required.
