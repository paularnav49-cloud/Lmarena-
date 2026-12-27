# HabitIsland Batch 5

Batch 5 extends the Batch 4 TypeScript/Vite/Capacitor Android project in place; application ID and local storage model remain compatible. It preserves all prior data, schedules, rewards, catalogue, inventory and island layout. There are no purchase-history screens, cloud services, analytics, ads, or new permissions.

## Implemented
- Progress dashboard sourced from normalized completion records; duplicate completions are prevented by existing storage sanitization and unique habit/date logic. Scheduled-day percentages exclude unscheduled days. One-time schedules use only their scheduled date; archived habits contribute retained completions; deleted habits follow the established deletion policy.
- Daily/weekly/monthly completion summaries, week bars, monthly completion calendar, current/best schedule-aware streak, habit totals, recent check-ins and empty states; level, XP and coins remain visible.
- Light/dark/system theme preference and reduced-motion setting; theme preference survives reload.
- Reminder opt-in preference and local preferred time. Actual background notification delivery is not implemented, so no Android notification permission is requested.
- JSON export containing complete state/settings. On Android, export opens the system Save As picker (choose Downloads or another folder) and writes the JSON through the Storage Access Framework. On web, it downloads through the browser. Import required a supported envelope and v4 state, sanitizes data, then asks before replacing current state. There is no merge or cloud upload.
- Existing atomic localStorage snapshots/mirror recovery remain authoritative. Existing application content is bundled for offline Android; web PWA caching remains in place.
- Shop purchase internals remain for ownership integrity, but UI purchase-history access has been removed.

## Storage and privacy
All app data stays on device. Clearing app/browser storage or resetting the device can erase it; users should export a backup regularly. Backup files may contain personal habit names and must be stored securely. JSON import is local only.

## Known limitations
- The app currently uses versioned browser localStorage in Capacitor's WebView, not a SQL database; atomic snapshots and rollback protect writes where WebView storage is available, but hardware/storage failures cannot be guaranteed away.
- Android scheduled notifications, per-habit reminder delivery and notification permission flow are not available; the setting stores a preferred time only.
- Restore supports compatible Batch 5 v4 backup files only; no data merge, legacy conversion from arbitrary JSON or server-based backup.
- A debug APK uses a debug signing key. Updating an older install signed with another key may require uninstalling it (which clears app-local data); export a backup first.
