# HabitIsland Batch 4 — actual verification

These are results from this workspace, not claims about a GitHub-hosted run or a physical Android device.

## Passed

- `npm ci --no-audit --no-fund`: passed with Node 22.24.0; the lockfile is reproducible.
- `npm test`: **72/72 TypeScript tests passed** — 43 retained Batch 1–3 tests plus 29 explicitly numbered Batch 4 tests. The numbered tests cover active limit/duplicates/length/edit/restore, future one-time dates, calendar navigation/alignment/leap years/timezones/DST, catalogue/prices/ownership/history, atomic purchases and guards, island placement/move/remove/depth/restart, rewards/levels/history/navigation and v3 migration.
- `npm run test:extraction`: **8/8 Python tests passed**. Covers root/wrapper extraction, traversal and Git metadata rejection, duplicate paths, missing build bootstrap, preserving differing workflows, unrelated files and executable Gradle wrapper.
- `npm run build`: TypeScript check, Vite production build and PWA generation passed; **34 offline assets** were precached (the 16 baseline assets plus 18 local island/catalogue SVGs).
- `npm audit --audit-level=high`: **0 vulnerabilities** reported.
- `actionlint .github/workflows/*.yml`: clean. Both YAMLs also parsed successfully with PyYAML.
- Baseline browser smoke (`npm run test:browser`, Playwright Chromium): passed for onboarding; validation; daily/weekday/weekly creation; Today vs All Habits; emoji/custom category; edit/archive/restore/delete; completion/undo/deduplication; XP/coins/daily bonus/levels; reward journal; history/backdating; settings/backup/reset cancel; Batch 1 migration; blocked storage warning; restart/offline reload; all six screens at 320/360/390/768/1024 px (30 route checks); no page errors or external runtime requests.
- Batch 4 browser smoke (`npm run test:browser:batch4`, Playwright Chromium): passed for 20-active limit/archive/restore, duplicate/edit/length errors, far-future calendar month/year navigation and today/past states, one-time exact scheduling/completion/history, shop prices/insufficient/rapid-tap/ownership/history, island place/move/remove/rename/restart, offline catalogue/terrain assets and 10 responsive island/shop checks. No page errors were observed.

## Requested tests 1–29

| # | Executed coverage |
|---|---|
| 1 | Exactly 20 active habits; archived entries do not count |
| 2 | 21st active habit rejected without mutation |
| 3 | Archive frees a slot and preserves history/rewards |
| 4 | Restore rechecks limit and is a no-op when full |
| 5 | Trimmed/case-insensitive active-name uniqueness on creation |
| 6 | Edit rejects another active name; own name allowed |
| 7 | Empty/one-character errors; two-character success |
| 8 | Restore name conflict blocked until rename |
| 9 | One-time dates valid and strictly future when newly selected |
| 10 | One-time exact-date scheduling; never recurs |
| 11 | Future completion rejected; exact date completes once; undo/history |
| 12 | Calendar month/year boundaries, leap years and far-future dates |
| 13 | Monday-first alignment and today/selected/past/future states |
| 14 | Local timezone and DST boundary stability |
| 15 | Catalogue types, stable IDs, artwork, descriptions and prices |
| 16 | Atomic coins/inventory/purchase/ledger update |
| 17 | Insufficient funds and invalid item IDs are no-ops |
| 18 | Unique ownership protection, including restart |
| 19 | Repeatable copies plus rapid/duplicate request guards |
| 20 | Purchase history/ownership persistence and mirror repair |
| 21 | Shop balance, ownership, prices and functional controls |
| 22 | Starter art, isometric coordinates and depth ordering |
| 23 | Placement coordinates without XP/coin awards |
| 24 | Move preserves instance ID/ownership; no rewards |
| 25 | Remove returns inventory; no refund/reward |
| 26 | Invalid/reserved/occupied/unowned placement rejection |
| 27 | Rename/layout/inventory restart and level/coins/owned UI |
| 28 | XP/levels/daily bonus/completion/history and six-route navigation |
| 29 | Batch 3 migration preserves data and catalogue references safely |

## Android and package verification

- `npm run android:sync`: passed; Capacitor copied the current 34 web assets into Android.
- `./gradlew assembleDebug --no-daemon --max-workers=2 -Dorg.gradle.jvmargs="-Xmx768m -XX:ActiveProcessorCount=2 -Dfile.encoding=UTF-8"`: **BUILD SUCCESSFUL**. First build: 85 actionable tasks, 85 executed. Final incremental build: 85 actionable tasks, 24 executed and 61 up-to-date.
- `aapt dump badging`: package `com.habitisland.app`, version code `2`, version name `1.0.1`, min SDK `23`, target/compile `35`.
- `apksigner verify --min-sdk-version 23 --print-certs`: exit 0; signature verified. AndroidX/Gradle metadata warnings were non-fatal.
- APK ZIP integrity: passed; **all 34 `dist` files were byte-identical** to APK `assets/public/` entries.
- Local APK size: **4,327,500 bytes**. SHA-256: `2b6e7c928e41fb4fc03c46d9b0b24ac083d1077a0b7d48ddfcc1835d6894f36c`.
- Local Batch 4 signing certificate SHA-256: `9cf550973ff931123460c363d8cf4fc6e611de35ada8750f36df27f8603fe49e`. This is a newly generated local debug key and **differs** from Batch 3 `ef5458b7f20d9865c8fc8fe25c19f05d1ccadba9f3adb60054d7b6269aa28deb` and Batch 2 `0c57778c790a63e8df48a35ce80fd4be61f2a2788ebc624a6207d4dc0356c687`. Android may reject an in-place update from those debug builds; do not uninstall if preserving data matters. No signing key is included in the project ZIP.
- Complete ZIP: **148 files**, integrity passed; all 122 Batch 3 paths retained plus 26 new paths. The Gradle wrapper remains executable (`0755`). Dependencies, generated outputs and signing keys are excluded.
- Git extraction simulation: **146 project files extracted at repository root**; the two identical bootstrap workflows were preserved. Existing README/gitignore/license conflicts and unrelated files were retained; no nested project folder was created. Both workflow copies were byte-identical to the supplied standalone files.
- No physical Android device or GitHub-hosted workflow run was claimed.

## Scope and limitations

- No physical Android device installation, WebView/safe-area verification or GitHub-hosted workflow run was performed.
- Android lint was not run; it is not required by the APK workflow. The build/package/signature/asset checks are separate.
- Debug APKs are not Play Store releases. GitHub runners can generate different debug signing keys; the local Batch 3 key differed from Batch 2. Do not uninstall if preserving data matters; uninstalling removes local data and the existing backup is copy-only.
- No backend, cloud sync, reminders/notifications, backup import/restore, real-money purchases or Batch 5.
- The island uses an 8×8 grid with seven reserved starter tiles; it is not a free-form canvas and has no camera pan/zoom or multiplayer.
- Weekly scheduling/backdating uses the current schedule; existing records stay unchanged. Legacy Batch 1/2 completions migrate with 0 XP when no reward audit exists.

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
npm run test:browser:batch4
```

Android (Java 21 and Android SDK 35/Build Tools 35.0.0): `npm run android:build`.

Complete ZIP: `npm run package` (default `HabitIsland-Batch4.zip`). The package excludes dependencies and generated outputs but includes all source, artwork, tests, native configuration and workflows.

## Batch 5 supplemental verification

- TypeScript/core test suite: 75/75 passed.
- Python safe extraction suite: 8/8 passed.
- Chromium baseline suite passed, including offline reload and 30 responsive route checks.
- Chromium Batch 4 suite passed, including island/shop/calendar workflows and offline assets.
- Chromium Batch 5 suite passed: theme persistence, reminder preference/time persistence, corrupted JSON rejection, cancellation preserving existing data, and confirmed valid restore.
- `npm run build` passed and generated 34 offline PWA assets.
- Android Gradle debug APK build and signing/package verification passed; no physical Android-device test or GitHub-hosted workflow run was performed.


## Batch 6 beta QA (current)

See [BATCH6-QA.md](BATCH6-QA.md) for the complete audit scope, implemented fixes, limitations and device-only checks. The beta target is version `1.0.0-beta.3` / code `4`; package ID remains `com.habitisland.app`.
