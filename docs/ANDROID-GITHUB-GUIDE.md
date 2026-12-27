# GitHub from an Android phone — Batch 7

No Android Studio, terminal, paid API, API key or secret is needed. Use Chrome (or another browser) signed in to GitHub. A **public repository** is the simplest free route for standard GitHub-hosted runners; private repositories are subject to GitHub’s included usage/plan limits.

## 1. Create or open the repository

1. Open GitHub in Chrome and sign in.
2. For a new repository, tap **+ → New repository** (or open `github.com/new`). Name it `HabitIsland`, choose **Public**, and tick **Add a README file** so the default branch exists.
3. Create it. The instructions assume the default branch is `main`. If you already used Batch 1–3, reuse the same repository and preserve existing files.

## 2. Upload the complete Batch 7 ZIP (do not unzip it)

1. Download `HabitIsland-Batch7.zip` to your phone.
2. In the repository, open **Code → Add file → Upload files**. If controls are hidden in mobile view, use Chrome’s menu → **Desktop site**.
3. Select `HabitIsland-Batch7.zip` and commit it to `main`.
4. Leave it at the **repository root**, next to `README.md`. Do not upload a folder containing the ZIP, and do not rename it unless you also change the workflow input.

## 3. Upload both workflow files manually

GitHub’s default `GITHUB_TOKEN` can push ordinary files but cannot create/update `.github/workflows/*.yml`. The extraction workflow therefore preserves itself and the build workflow rather than attempting to overwrite them. Upload both supplied Batch 7 copies yourself; identical files are also inside the ZIP.

1. In **Code**, choose **Add file → Create new file**.
2. In the filename box type exactly `.github/workflows/extract-project.yml` (leading dot and slashes included). GitHub creates the folders.
3. Open the supplied `extract-project.yml` as text, copy its entire contents, paste into the editor and choose **Commit changes** to `main`.
4. Repeat with filename `.github/workflows/build-apk.yml` and the supplied `build-apk.yml` contents. Commit to `main`.
5. If those paths already exist from Batch 3, open each file, tap the pencil/edit icon, replace the entire contents with the Batch 7 copy and commit. The extractor deliberately does not overwrite differing workflow files.

If your phone cannot open a `.yml` file as text, open it in the Arena file viewer, use **Select all / Copy** if available, or use a free text editor. Do not change indentation or line endings.

## 4. Run extraction

1. Open **Actions**. Enable Actions if GitHub asks.
2. Select **Extract HabitIsland project** in the left list (on mobile it may be under a menu).
3. Tap **Run workflow**, select branch `main`, leave `zip_path` as `HabitIsland-Batch7.zip`, and tap the green **Run workflow** button.
4. Wait for a green check. The workflow validates the ZIP, strips a single wrapper folder if present, and overlays files at repository root. It preserves unrelated files, conflicting README/gitignore/license files, and both bootstrap workflow files; it never deletes repository files.
5. Refresh **Code**: `package.json`, `src/`, `public/`, `android/` and `.github/workflows/build-apk.yml` should be at root, not under `HabitIsland/`.

If the build workflow is missing, upload the separate `build-apk.yml` copy at the exact path above and rerun extraction. If branch protection blocks the bot push, use an unprotected `main` branch or allow the GitHub Actions bot to push; no PAT is required for an ordinary unprotected repository.

## 5. Build and download the APK

1. Open **Actions → Build Android APK → Run workflow**, select `main`, and run it manually. The extraction commit is made with GitHub’s token, which intentionally does not trigger another workflow.
2. Wait for the green check. The workflow installs locked public dependencies, runs TypeScript, extraction and mobile-browser regression tests, builds web assets, syncs Capacitor, assembles `./gradlew assembleDebug`, verifies package ID/signature and uploads an artifact.
3. Open the completed run, scroll to **Artifacts**, and tap **HabitIsland-Beta-1.0.0-beta.3-APK**. Use Desktop site if the link is hidden. GitHub downloads artifacts as a ZIP even when it contains one APK.
4. The artifact is retained for **30 days**. Rerun the workflow if it expires.

## 6. Install on Android

1. In your phone’s Files app, unzip the downloaded artifact ZIP.
2. Open `app-debug.apk` and choose **Install**. If Android asks, allow **Install unknown apps** for the browser/file manager used (you can turn it off again afterward).
3. Play Protect may warn that this is a debug APK not from Google Play. Only install the APK from your own repository/run. Do not disable Play Protect globally.
4. The beta APK is debug-signed and its key may not match an installed Batch 1–6 APK or a previous GitHub-run APK. If Android reports a signature mismatch, first export a JSON backup from the old install. Then uninstall, install the beta, and restore the JSON backup. Uninstalling without a backup removes local app data.
5. Open HabitIsland, complete or skip onboarding, add a habit and check it off. Turn on airplane mode and reopen; bundled native assets should still work.

## Troubleshooting

- **Workflow not visible:** confirm the YAML is at `.github/workflows/…` on `main`, not at repository root, and Actions is enabled. Refresh the Actions page.
- **ZIP not found:** check the exact filename `HabitIsland-Batch7.zip` and that it is at repository root. The workflow input is case-sensitive.
- **Build fails at `npm ci`:** confirm `package-lock.json` was extracted at root; rerun extraction if needed.
- **Build fails at Gradle:** the workflow installs Java 21, Android SDK 35 and Build Tools 35.0.0 plus 34.0.0 for AGP compatibility. Open the failed step log; do not add API keys or secrets.
- **No artifact:** the build must finish successfully; `if-no-files-found: error` intentionally fails if the APK is missing.
- **Offline browser/PWA:** first load must happen online over HTTPS; native APK assets are bundled and do not need a service worker.

## Updating from Batch 1–3

Upload the complete Batch 7 ZIP under its new filename and run extraction again. Manually replace both workflow files with the supplied Batch 7 copies if their contents differ. The extractor overlays project files but never deletes unrelated files. Existing README/gitignore/license conflicts are preserved with alternate names (`README-HabitIsland.md`, `docs/HabitIsland.gitignore`, `LICENSE-HabitIsland.txt`).

The app keeps its v5 local schema and migrates supported Batch 1–6 data automatically. See `BATCH7-TESTING.md` for island/shop tests and the physical-device manual checklist. If the prior APK was signed with a different debug key, Android installation continuity is separate from data migration; do not uninstall to try to force an update if preserving data matters.
