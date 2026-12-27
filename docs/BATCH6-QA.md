# HabitIsland beta QA · 1.0.0-beta.2

## Change in this beta update

Added Android local notifications through the Capacitor Local Notifications plugin. The opt-in switch requests Android notification permission only when enabled. Settings reminders schedule daily habits daily, weekday habits on their selected weekdays, flexible weekly targets with one Monday planning prompt, and one-time habits only on their selected date. A global reminder time is used. Schedules are local, synchronized from local app state, canceled when reminders are disabled, and recreated after app relaunch/reboot by the plugin. No network or remote service is involved. Added the plugin's merged platform permissions needed for posting and reboot schedule restoration; no broad storage/location/contact permission was added.

Updated beta to version name `1.0.0-beta.2`, code `4`. Package remains `com.habitisland.app`; schema remains v4. No purchases/history UI, cloud, analytics, ads, accounts or backend were added.

## Verified before notification update

- Core TypeScript tests **75/75**, extraction tests **8/8**.
- Vite production/PWA build, 34 offline assets; npm audit 0 vulnerabilities.
- Browser baseline/Batch 4/Batch 5 suites passed for onboarding, habits, scheduling, reward deduplication, shop/island, offline reload, responsive routes, theme persistence and JSON backup restore.
- Beta 1.0.0-beta.1 Android Gradle assembleDebug succeeded; package/version/signature/embedded JS were verified.

## Batch 6 beta.2 verification status

The notification plugin was installed at Capacitor 7-compatible version 7.0.7. The Android manifest merges notification/runtime permission declarations from the plugin; UI prompts only on explicit enable. Automated schedule construction tests and a fresh Android build must pass before publishing beta.2. A physical Android notification interaction test is not available in this environment.

## Still needs physical-device verification

Fresh install, upgrade from beta.1 (debug signing key continuity is not promised), Android 13+ permission prompt/grant/denial, daily/weekday/weekly/one-time delivery, turning off and canceling pending reminders, reboot restoration, battery optimization/Do Not Disturb behavior, Save As picker, Android navigation, TalkBack, visual contrast and long-duration performance. GitHub-hosted workflow execution is also not performed locally.

## Readiness

Beta candidate after automated build and domain tests; do not treat notification UX/delivery as device-certified until the listed physical-device checks are complete. Debug APK only. Play distribution requires your own secure release signing key; none is in the repository.
