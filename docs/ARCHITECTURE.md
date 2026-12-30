# Architecture — Batch 8 Beta

## Principles

- Extend the existing TypeScript/Vite/Capacitor project; no framework replacement, backend or paid API.
- Feature folders own screen markup; shared components own icons, UI primitives, dialogs and the calendar; data modules own pure state logic and validation.
- Six hash routes remain: `#home`, `#island`, `#habits`, `#shop`, `#progress`, `#settings`. Navigation works in a static host and Capacitor without server rewrites.
- Android wraps bundled web assets, not a remote URL. App ID remains `com.habitisland.app`; Batch 8 beta version code/name are 6/1.0.0-beta.4. Installation update requires the same signing certificate.

## Directory map

```text
.github/workflows/build-apk.yml        Free-runner APK build, checks and artifact upload
.github/workflows/extract-project.yml  Safe ZIP overlay; manually bootstrapped workflow
android/                              Existing Capacitor Android project and pinned Gradle wrapper
public/assets/decorations/            40 local catalogue sprites, including 26 Batch 7 additions
public/assets/islands/                 Six distinct original isometric terrain SVG scenes
public/assets/island*.svg              Original home art plus starter terrain/layers
src/app/                              Store and hash router
src/components/                       Icons, UI helpers, accessible dialog/toast and calendar
src/data/                             State, storage, schedules, rewards, dates, IDs, shop, purchases and island grid
src/features/                         Home, Island, Habits, Shop, Progress, Settings, onboarding and rewards
src/styles/main.css                   Existing design tokens plus Batch 2/3/4 controls
scripts/                              PWA, artwork generation, safe extraction and complete ZIP packaging
tests/                                TypeScript domain/storage/routing, Python extraction, baseline and Batch 4 browser tests
```

## Data model

Primary compatibility key: `habitisland:data:v1`, schema version `5`:

- `profile`: name, onboarding flag, timestamp and stable `startedDate`.
- `island`: compatibility mirror of the active island's editable name and `layout: IslandPlacement[]`.
- `islands`: `{ unlockedIds, activeId, layouts, names }`; layout maps use the permanent island IDs `starter`, `forest`, `desert`, `snow`, `volcanic`, `crystal`. Each layout is sanitized against inventory and the 8×8 isometric grid. Starter is always unlocked.
- `preferences`: gentle/reduced motion, theme and local reminder settings.
- `habits`: stable ID, title, icon/emoji, category/custom category, description, difficulty, schedule, creation timestamp/date, active/archived status and optional archive timestamp.
- `rewards`: configurable economy, totals, XP history, signed coin ledger and active daily-bonus IDs. `nonLedgerSpend` stores the aggregate island-unlock spend only so coin balance can be rebuilt from the pre-existing coin ledger without creating island transaction or purchase-history records.
- `inventory`: one entry per owned instance `{ id, itemId, purchasedAt }`. Repeatable items can have multiple instances; unique items can have one.
- Existing decoration `purchases` retain their prior schema/behavior; island unlocks add no entries to that list or to the coin transaction ledger.
- `island.layout`: `{ id, inventoryId, itemId, x, y, placedAt, movedAt? }` for the current world's active compatibility mirror. Every placement references owned inventory; remove deletes only the current world's placement.
- The primary compatibility mirror does not contain the completion array.

History compatibility key: `habitisland:history:v1`, envelope `{ version: 1, completions: [...] }`:

- Deterministic completion ID `habitId:YYYY-MM-DD`; the pair is unique. Original title/icon/category/difficulty and actual XP are retained. Archive/restore preserves history; explicit deletion removes only that habit’s completion records and retains reward audit.

Authoritative atomic key: `habitisland:atomic:v1`, envelope `{ version: 1, revision, state }`:

- One `setItem` commits all state, including coins, inventory, purchases and layout. Mirrors are repaired from the snapshot on restart. Save failures attempt rollback; the Store warns and retains best-effort in-memory state.
- v1/v2/v3/v4 raw data is backed up when possible. Batch 3 atomic snapshots and Batch 6 schema-v4 backups migrate to schema 5 without losing rewards/history/inventory. Old single-island layout maps to Starter. Unknown future schema versions are not silently treated as current; invalid or unowned layouts are discarded by validation.
- A valid positive legacy coin total without a ledger is preserved with an `opening-balance` transaction. It does not invent retroactive habit rewards.

## Habit and calendar semantics

- Active limit: 20. New creation is blocked at the limit; editing an existing active habit is allowed. Archive frees a slot. Restore rechecks the limit and active-name conflicts. Legacy data above the limit is preserved, not truncated.
- Names are trimmed and internal whitespace is normalized; comparisons are case-insensitive. Archived names do not occupy active names, but restoring a conflicting archived name is blocked until renamed.
- Daily: active from creation date onward. Selected weekdays: Sunday = 0 through Saturday = 6. Weekly: flexible 1–7 times per Monday–Sunday week, with completion-day undo visibility.
- One-time canonical schedule: `{ type: 'once', date: 'YYYY-MM-DD' }`. The `one-time` spelling is accepted as input and normalized. New dates must be strictly future. The habit is scheduled/completeable only on that exact date; completion still rejects dates after the current local date. An unchanged existing one-time date may be retained when editing metadata after it passes.
- Calendar: Monday-first 42-cell grid, previous/next month, month select and unrestricted year jump (1–9999), today/selected/past/future states, leap-year-safe local arithmetic. No 30/90-day cap. `parseDate` uses local noon; saved strings are not reinterpreted through UTC.
- Today is strict. All Habits exposes every active habit, including unscheduled/future ones; Archived remains accessible. Existing Pending/Completed filters remain.

## Economy and purchases

- Baseline economy remains Easy 10, Normal 20, Challenging 30 XP; 5 coins per valid completion; 15 daily bonus once per date when all scheduled habits are complete. Levels use the existing configurable progressive thresholds (100, 250, 450, 700, …).
- Purchase state changes are pure and atomic: validate item, unique ownership, balance and request ID; debit coins; append signed `purchase` coin transaction; append inventory instance; append purchase history. No XP is awarded.
- Repeatable items can be bought again intentionally; a default 800 ms guard prevents rapid repeated calls without a request ID. UI taps are also guarded; explicit request IDs are idempotent. Unique items are blocked once owned.
- Coin reversals remain clamped at zero, as in Batch 3. Spending coins does not prevent undo; an undo can only reverse coins still available. Purchases are never refunded by placement/removal.

## Island rendering and interaction

- The original `public/assets/island.svg` remains for Home/onboarding. Six generated original local SVG landscapes use separate warm/cool/terrain palettes and theme accents; Starter-only cottage/tree sprites are not overlaid on those landscapes.
- `scripts/generate_expansion_art.py` creates the landscape and 26 additional small decoration sprites. All images are local SVG; no runtime APIs/3D engine. Starter/owned layers depth-sort by anchor, `y`, `x` and stable ID.
- Every island has an independent 8×8 placement map. Starter's seven cottage/pond tiles are reserved; occupied, reserved, out-of-bounds and unowned placements are rejected. Other landscapes receive their themed scenery from the terrain artwork.
- Unlock prices are configured in `src/data/islands.ts`; decoration prices and rarity live in `src/data/shop.ts`. Island spends are an aggregate counter, not island purchase records. Existing habit rewards remain unchanged.
- Tap Place then an empty tile; select placed art and Move/Remove. Desktop inventory drag/drop remains. Touch gestures support background pan and pinch zoom; reset/zoom controls and browser wheel zoom are provided. The moving SVG viewport stays lightweight; water shimmer respects reduced-motion preference.
- Placement/movement/removal change only the active layout; inventory and rewards are unchanged. Switching persists current layout/name before loading the target island.

## Offline and Android

Vite emits hashed JS/CSS and a local font. `scripts/build-pwa.mjs` hashes build files, generates a versioned service worker and precaches the shell/assets (the exact total follows the generated asset set; Batch 8 retains the local terrain/catalogue and adds ambient island states to the offline bundle). Native Android bundles `dist` through `npx cap sync android` and does not register the browser service worker.

Android configuration remains min SDK 23, compile/target 35, Java 21, Gradle 8.11.1 (SHA-256 pinned), AGP 8.7.2. The APK workflow builds `assembleDebug`, verifies package ID/signature and uploads `app-debug.apk`. No signing secrets are required or included.
