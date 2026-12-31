# HabitIsland — Batch 8 beta · 1.0.0-beta.4

HabitIsland continues the existing TypeScript + Vite + Capacitor Android project (`com.habitisland.app`). This update builds on the six-island Batch 7 release and adds offline companions, local dynamic weather, day/night ambience, per-island upgrades, achievements and daily missions. Existing habit tracking, rewards, reminders, stats, shop and backups remain intact. No account, backend, analytics, ads, paid APIs or real-money purchases.

## Batch 8 project and workflows

- Complete project ZIP: `HabitIsland-Batch8.zip`.
- Standalone extraction workflow YAML: `extract-project.yml`; project copy at `.github/workflows/extract-project.yml`.
- APK build workflow in the project ZIP: `.github/workflows/build-apk.yml`.
- App identity: `com.habitisland.app`, version `1.0.0-beta.4`, version code 6, min Android 23, SDK 35.
- Android signing: the build workflow uses the persistent keystore secret (or a still-available generator workflow artifact run ID during manual dispatch) and checks the resulting certificate fingerprint. Protect your keystore; never commit it.

Upload the complete ZIP to repository root, install the standalone extraction YAML under `.github/workflows/extract-project.yml`, run **Extract HabitIsland project**, then run **Build signed HabitIsland APK**. Add signing material as repository Actions secrets for repeat builds; a downloaded one-time generator artifact is only a short-lived fallback. Download the APK from the build run's Artifact section.

## Batch 8 features

- Seven companions: Dog, Cat, Rabbit, Fox, Panda, Turtle and Baby dragon, priced from 200 to 8,000 earned coins. Purchase, inventory and per-island placement persist locally; companions idle gently, may be placed/removed and require no care.
- Local automatic or manual biome-appropriate sunshine, rain, fog, snowfall and falling leaves; automatic or manual morning, afternoon, sunset and night with sky tint and stars.
- Five upgrade levels on each island with centralized prices, extra decoration capacity and increasingly enhanced visual effects.
- Claimable one-time achievements for completion milestones, streaks, island unlocks, coin balance, legendary decor and companions.
- Three optional daily missions derived from check-ins, earned rewards and decoration placements. Local-calendar rollover is non-punitive; missed missions do not remove progress or rewards.
- v6 data migration and JSON backup support for all new features, while preserving supported v1–v5 backups.

## Existing functionality retained

Six islands and the Batch 7 decor catalogue, habit creation/edit/archive/restore/delete, daily/weekday/weekly/one-time schedules, opt-in local reminders, XP/coins/levels/daily bonus, theme preferences, statistics/history, local/offline assets, local JSON export and validated restore. No new purchase history or transaction log was added for pets/upgrades.

## Checks

Automated tests run in this workspace: unit tests (`npm test`), Batch 8 browser interaction tests, and production build (`npm run build`). The complete Batch 4/5/7 browser regression suites and extraction suite are recorded separately and must be rerun on this delivered revision. Device-only Android checks are not claimed as passed; see `docs/BATCH8-TESTING.md`.

```sh
npm ci
npm test
npm run test:browser:batch8
npm run build
npm run android:build
```

Prices are centralized in `src/data/living.ts`, with island purchase prices in `src/data/islands.ts` and shop prices in `src/data/shop.ts`. All new ambient effects use local SVG/CSS with reduced-motion support.

## Manual checklist

See `docs/BATCH8-TESTING.md` for migration, backup, island, pet, weather, upgrade, achievement, mission, offline and mid-range device checks.

Batch 15 (economy split, work state machine, XP tools, island professions, world/UI polish) is documented in [`docs/BATCH15-WORK.md`](docs/BATCH15-WORK.md), including the file list, the real test/build results and the device checks that are still pending.
