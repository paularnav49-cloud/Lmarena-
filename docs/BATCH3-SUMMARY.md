# HabitIsland — Batch 3 summary

## Delivered

- Complete project ZIP: `HabitIsland-Batch3.zip` (not a delta).
- Standalone extraction workflow: `extract-project.yml` → upload as `.github/workflows/extract-project.yml`.
- APK workflow: `build-apk.yml` → upload as `.github/workflows/build-apk.yml` (also inside the ZIP).
- Locally built debug APK: `HabitIsland-Batch3-debug.apk` (package/signature verification described in `TESTING.md`).
- Android GitHub web UI instructions: `docs/ANDROID-GITHUB-GUIDE.md`.
- Architecture/migration and actual verification: `docs/ARCHITECTURE.md`, `docs/TESTING.md`.

## Features

- Strict Today scheduling, All Habits management and accessible Archived tab; weekly Monday–Sunday targets remain flexible and undoable.
- Easy 10 XP, Normal 20 XP, Challenging 30 XP; 5 coins per valid completion; 15-coin daily bonus once per local date when all scheduled habits are complete.
- Duplicate/invalid/unscheduled/archived/deleted completions cannot earn. Undo reverses original XP/coins and the date’s active bonus; re-completion can earn again.
- Level 1 start; configurable progressively harder thresholds (default 100, 250, 450, 700, …); multi-level changes and XP reversal retain history.
- Home shows level, total XP, next threshold, progress bar, coins, today progress and recent rewards. Reward journal is available on demand.
- Signed XP history and coin transaction ledger persist with an atomic snapshot plus Batch 1/2 compatibility mirrors. Existing data migrates without retroactive rewards or resets.
- Six-screen navigation, branding, Android ID/config, Batch 1/2 habit management, history, archive/restore, onboarding, island rename, shop previews, settings and offline behavior remain.

## Android upload (short)

1. Upload `HabitIsland-Batch3.zip` unchanged at repository root.
2. Upload `extract-project.yml` as `.github/workflows/extract-project.yml` and `build-apk.yml` as `.github/workflows/build-apk.yml` on `main`.
3. Actions → **Extract HabitIsland project** → **Run workflow** → leave `zip_path` as `HabitIsland-Batch3.zip`.
4. Actions → **Build Android APK** → **Run workflow** on `main`.
5. Download **HabitIsland-APK** from Artifacts (30 days), unzip on Android and install `app-debug.apk`.

## Scope boundaries

- No Batch 4, purchases, advanced island placement, backend, paid API, cloud sync or backup import/restore.
- Debug signing keys can differ between runners; the supplied Batch 3 APK differs from the prior Batch 2 artifact. Do not uninstall if you need to preserve local data; uninstalling removes it and the existing backup is copy-only.
- No physical Android device or GitHub-hosted workflow run is claimed. See `docs/TESTING.md` for executed checks and limitations.
