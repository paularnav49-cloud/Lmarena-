# HabitIsland public beta · 1.0.0-beta.3

Thank you for helping test HabitIsland. Habits and reminder schedules stay on device; the app has no accounts, cloud sync, ads, analytics or backend.

## Install

1. Download `HabitIsland-Beta-1.0.0-beta.3-APK` from the GitHub Actions run and unzip it.
2. Open `app-debug.apk` on Android. If asked, allow installs from the file manager/browser used, install, and turn that allowance off afterward if preferred.
3. Batch 1–6 debug signing keys may differ. If Android refuses an in-place update, export a JSON backup from the old install first; then uninstall, install beta and restore. Uninstalling or clearing app storage without a backup can erase local progress.

## First launch and suggested checks

Complete or skip onboarding and explore Home, Island, Habits, Shop, Progress and Settings. Try daily, weekday, weekly-target and one-time schedules; complete and undo; verify rewards happen once; buy/place/move/remove an item; change theme; restart offline; and inspect progress and history. Batch 7 adds Forest/Desert/Snow/Volcanic/Crystal islands with separate layouts, plus 26 new rarity-filtered decorations. Use [the Batch 7 checklist](BATCH7-TESTING.md) for unlock prices, backup migration, collision, pan/zoom and device performance checks.

## Reminders and permission

In **Settings → Reminders**, turn **Habit reminders** on. Android asks for notification permission at that moment—not before. Allow it, choose the reminder time, and leave at least one active scheduled habit. Daily and selected-weekday habits repeat on their configured days; flexible weekly-target habits get a Monday prompt; a one-time habit prompts only on its scheduled date. Turn the switch off to cancel pending reminders. Android notification settings can also revoke permission.

Reminders are local notifications, not alarms guaranteed to fire at the exact minute. Battery optimization, Do Not Disturb, notification channels and device policy can delay or suppress them. Android may display reminders only while notification permission is allowed.

## Backup and restore

In **Settings → Your data → Copy a backup · export or restore JSON**, tap **Download JSON backup**. Android opens the system Save As picker; choose Downloads or another location and confirm. To restore, choose the JSON, validate it, read the replacement warning and confirm only if you intend to replace local state. Restore does not merge. No backup is uploaded.

## Report a bug

Open **Issues → New issue** in the GitHub repository. Include beta version, Android version/device model, steps, expected/observed behavior, whether it repeats after restart, and whether notification permission was allowed. Do not attach backups with personal habit names unless you have removed private data.

## Known limitations

- Notifications are best-effort local scheduled reminders; exact delivery timing is not guaranteed, and battery/Do Not Disturb settings can interfere. Weekly-target reminders use Monday as a weekly planning nudge because those habits have no selected weekdays.
- No accounts, cloud sync or recovery. Clearing app data, uninstalling or resetting the device may erase progress; export backups regularly.
- Debug APK, not Play Store release. Proper release signing requires a developer-owned key stored outside the repository; no signing credentials are included.
- Physical-device testing is required for permission prompts, delivery timing, reboot behavior, and Save As picker UX across Android versions.
