# HabitIsland — Batch 4 summary

## Delivered

- Complete project ZIP: `HabitIsland-Batch4.zip` (not a delta).
- Standalone extraction workflow: `extract-project.yml` → upload as `.github/workflows/extract-project.yml`.
- APK workflow: `build-apk.yml` → upload as `.github/workflows/build-apk.yml` (also inside the ZIP).
- Android GitHub web UI instructions: `docs/ANDROID-GITHUB-GUIDE.md`.
- Architecture/migration and actual verification: `docs/ARCHITECTURE.md`, `docs/TESTING.md`.
- Local debug APK is supplied separately when built; see `docs/TESTING.md` for actual verification and signing fingerprint.

## Features

- 20 active-habit limit; archive frees a slot; restore rechecks limit and active-name conflicts. Creation/editing names are trimmed and case-insensitive unique, with empty/one-character errors.
- Future one-time calendar dates, strictly scheduled/completeable on the exact date; daily, selected weekdays and weekly targets remain.
- Polished calendar with month/year navigation, Monday-first alignment, today/selected/past/future states, leap years and far-future years (no short cap).
- 14 local-artwork catalogue items with stable IDs, descriptions, prices, ownership and repeatable/unique flags. Purchases atomically update coins, inventory and purchase history; insufficient/unique/rapid-tap protection.
- Interactive isometric island: starter art, owned layers, depth ordering, 8×8 grid, place/move/remove, inventory preservation, persisted coordinates and rename-safe layout.
- Island shows current level, coins and owned items. Placement/movement/removal award nothing.
- Schema 4 migration preserves Batch 1/2/3 habits/history/XP/coins/levels, including Batch 3 atomic snapshots; no reset or backend.
- Existing six-screen navigation, branding, Android ID, onboarding, settings, history, rewards and offline behavior remain.

## Tests

- 29 explicitly numbered Batch 4 TypeScript tests plus 43 retained baseline tests: **72/72 passed**.
- 8 Python extraction tests passed.
- Baseline browser smoke passed (30 responsive route checks); Batch 4 browser smoke passed (calendar/limits/purchases/island/offline plus 10 responsive checks).
- `npm audit --audit-level=high`: 0 vulnerabilities; workflow YAML lint/parse passed.
- Android/package verification results are recorded in `docs/TESTING.md`; no physical Android device or GitHub-hosted run is claimed.

## Android upload (short)

1. Upload `HabitIsland-Batch4.zip` unchanged at repository root.
2. Upload `extract-project.yml` as `.github/workflows/extract-project.yml` and `build-apk.yml` as `.github/workflows/build-apk.yml` on `main` (replace older copies if present).
3. Actions → **Extract HabitIsland project** → **Run workflow** → leave `zip_path` as `HabitIsland-Batch4.zip`.
4. Actions → **Build Android APK** → **Run workflow** on `main`.
5. Download **HabitIsland-APK** from Artifacts (30 days), unzip on Android and install `app-debug.apk`.

## Scope boundaries

- No Batch 5, backend, paid API, secret keys, real-money purchases, cloud sync, reminders or backup import/restore.
- Debug signing keys can differ between runners; the supplied Batch 3 APK differed from Batch 2. Do not uninstall if you need to preserve local data; uninstalling removes it and the existing backup is copy-only.
