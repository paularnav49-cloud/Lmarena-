# HabitIsland Batch 3 — actual verification

These are results from this workspace, not claims about a GitHub-hosted run or a physical Android device.

## Passed

- `npm ci --no-audit --no-fund`: passed with Node 22.24.0; the lockfile is reproducible.
- `npm test`: **43/43 TypeScript tests passed** (23 retained Batch 1/2 tests plus 20 Batch 3 tests). Covers scheduling/Today vs All Habits, weekly Monday–Sunday capacity, difficulty XP, 5 coins, 15-coin daily bonus and deduplication, invalid/duplicate/archived/deleted completions, undo/re-completion, levels/thresholds/multi-level changes, configurable economy, signed ledger, deletion audit, atomic snapshot/mirrors/restart/failure rollback, Batch 1/2 migration, timezone-stable dates, UI reward markup and Store refresh.
- `npm run test:extraction`: **8/8 Python tests passed**. Covers root/wrapper extraction, traversal and Git metadata rejection, duplicate paths, missing build bootstrap, preserving differing build/extraction workflows, unrelated files and executable Gradle wrapper.
- `npm run build`: TypeScript check, Vite production build and PWA generation passed; 16 offline assets were precached.
- `npm audit --audit-level=high`: **0 vulnerabilities** reported.
- `actionlint .github/workflows/*.yml`: clean. Both YAMLs also parsed successfully with PyYAML.
- Browser smoke (`npm run test:browser`, Playwright Chromium): passed for onboarding; required-name validation; daily/weekday/weekly creation; Today vs All Habits and disabled unscheduled controls; emoji/custom category; edit schedule/category/difficulty; archive/restore; delete warning/cancel/confirm; completion/undo/deduplication; actual XP/coins; daily bonus grant/reversal/re-award; recent rewards and journal; level 3 multi-level UI and reversal/re-completion; history/backdating; settings/backup/reset cancel; Batch 1 migration; blocked-storage warning; reload persistence; offline reload; all six screens at 320/360/390/768/1024 px (30 route checks); no horizontal overflow, page errors or external runtime requests. Browser date was fixed to `2026-12-16` in `Asia/Kolkata` for deterministic schedule assertions; a separate reward scenario created a habit on `2026-12-01` and advanced to `2026-12-16` to test backdating and level changes.

## Android and package verification

- Android package ID remains `com.habitisland.app`; version code/name remain `1`/`1.0.0`; min SDK `23`, target/compile `35` are unchanged in source configuration.
- `npm run android:sync`: passed; Capacitor copied the current 16 web assets into Android.
- `./gradlew assembleDebug --no-daemon --max-workers=2 -Dorg.gradle.jvmargs="-Xmx768m -XX:ActiveProcessorCount=2 -Dfile.encoding=UTF-8"`: **BUILD SUCCESSFUL** (85 actionable tasks; 19 executed, 66 up-to-date on the final rerun). The initial offline attempt lacked `lint-gradle:31.7.2`; the online rerun resolved it and passed.
- `aapt dump badging`: `com.habitisland.app`, version code `1`, version name `1.0.0`, min SDK `23`, target/compile `35`.
- `apksigner verify --min-sdk-version 23`: exit 0; signature verified. AndroidX/Gradle metadata warnings were non-fatal.
- APK ZIP integrity: passed; **all 16 `dist` assets were byte-identical** to APK `assets/public/` entries.
- The Batch 3 APK signing certificate differs from the prior Batch 2 artifact. Android may reject an in-place update from that debug APK; do not uninstall if you need to preserve local data. The app’s data migration is implemented, but a signature mismatch is an Android installation constraint.
- Complete ZIP: **122 files**, integrity passed; all 118 Batch 2 paths retained plus 4 new Batch 3 paths. Both workflows are byte-identical to their standalone copies; Gradle wrapper remains executable; no dependencies/generated outputs/secrets are packaged.
- Git extraction simulation: 120 project files extracted at repository root, 119 staged; no workflow diff, no nested folder, existing README/gitignore/license and unrelated files preserved.
- APK size: 4,257,102 bytes. SHA-256: `f72c22b9275a6b3dea1da94da36a7d433b68cd04ac543e88831005a51b100dfa`.

## Acceptance coverage (15 requested behaviors)

1. Existing app/branding/navigation/Android ID preserved — source/config and browser six-route checks.
2. Today only scheduled; All Habits/Archived accessible — unit and browser checks.
3. Weekly Monday–Sunday target, cap, reset and undo visibility — unit and browser checks.
4. Easy/Normal/Challenging XP 10/20/30 — unit and browser checks.
5. Five coins per valid completion — unit and browser checks.
6. Fifteen-coin daily bonus, deduplicated by date — unit and browser checks.
7. Invalid/unscheduled/archived/deleted/duplicate completions earn nothing — unit checks plus browser disabled controls.
8. Undo reverses original XP/coins and daily bonus; re-completion earns again — unit and browser checks.
9. Actual XP snapshot and retained reward history — unit, browser journal and storage checks.
10. Signed coin ledger, every change and no negative balances — unit and sanitizer checks.
11. Level 1, configurable progressively harder thresholds, multi-level and reversal — unit and browser level 3 checks.
12. Home level/XP/coins/progress/recent rewards and immediate subtle feedback — browser and markup tests.
13. Persistence/restarts, atomic snapshot/mirrors, failure rollback and migration — unit, browser reload/offline and storage failure checks.
14. Local dates/timezones and backdating — unit timezone changes and browser fixed local date checks.
15. Full ZIP, standalone extraction YAML, APK workflow/artifact and Android upload instructions — workflow lint, extraction tests and package checks; final APK/package verification is recorded below.

## Scope and limitations

- No physical Android device installation, WebView/safe-area verification or GitHub-hosted workflow run was performed.
- Android lint was not run; it is not required by the APK workflow. The build/package/signature/asset checks are separate.
- The APK is a debug build, not a Play Store release. GitHub runners can generate different debug signing keys; the local Batch 3 key also differs from the prior Batch 2 artifact. Uninstalling an old debug APK removes local data. The existing backup feature is copy-only (no import/restore UI).
- No backend, cloud sync, reminders/notifications, purchases, advanced island placement or Batch 4. Shop remains preview-only.
- Weekly scheduling and backdating use the current schedule; existing completion records stay unchanged. Legacy Batch 1/2 records migrate with 0 XP; no retroactive rewards are invented.

## Reproduce

```sh
npm ci
npm test
npm run test:extraction
npm run build
npx playwright install chromium
npm run preview
# in another terminal
npm run test:browser
```

Android (Java 21 and Android SDK 35/Build Tools 35.0.0): `npm run android:build`.

Complete ZIP: `npm run package` (default `HabitIsland-Batch3.zip`). The package excludes dependencies and generated outputs but includes all source, assets, tests, native configuration and workflows.
