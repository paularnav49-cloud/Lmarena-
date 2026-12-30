# HabitIsland Batch 8 — Living World, Pets, Weather & Progression

## Implemented

- Kept the existing six-island map and now show each unlocked island's upgrade level and decoration count. Island upgrades 1–5 use centralized coin prices and provide increasing decoration capacity and visual effects.
- Added seven locally purchasable companions (Dog, Cat, Rabbit, Fox, Panda, Turtle, Baby dragon). Ownership and placement are per-device and companion placement is per-island. Pets idle with subtle movement; no feeding/care loop or purchase ledger entry exists.
- Added automatic or manual sunshine, rain, fog, snowfall and falling leaves; available conditions are limited by biome. Added automatic morning/afternoon/sunset/night phases and manual phase selection, sky tint and night stars.
- Added a dedicated Achievements screen with claimable one-time XP/coin milestones, plus three optional deterministic daily missions. Mission progress is derived from existing check-ins, reward events and island placement; claims roll over on local date with no missed-day penalty.
- Extended schema to v6. The sanitizer migrates v1–v5 states/backups and preserves habits, check-ins, XP, coins, inventory, reminders, islands and preferences while validating new pet/world/claim data.
- Kept visuals to small SVG/CSS effects, local assets and modest periodic UI refreshes; reduced-motion turns off ambient animation. No network services or runtime APIs were added.

## Verification actually run

- `npm run build`: passed; PWA bundle generated 67 offline assets. Vite reports the existing static/dynamic state-module chunking warning, but build succeeds.
- `npm test`: passed **96/96** unit tests, including 6 Batch 8 checks for companion purchase/placement, upgrades, weather/cycle preferences, claim-once achievements/missions and v5 migration.
- `npm run test:browser:batch8`: passed browser checks for six-island map, pet buy/place, weather and manual night, upgrade purchase, achievements/missions navigation and persistence.

- `npm run test:extraction`: passed **8/8** archive-safety tests.
- Batch 4, Batch 5 and Batch 7 browser regression suites: passed on the updated Batch 8 preview.

A physical Android APK build, device touch/performance, memory and battery evaluation remain unrun.
