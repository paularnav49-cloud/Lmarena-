# Batch 8 manual testing checklist

## Migration and data safety
- Upgrade an existing Batch 7 install and verify habits, completed dates, XP, coins, reminders, themes, islands, layouts and inventory remain intact.
- Export a JSON backup from v5 and restore it into v6. Verify new fields default safely: no pets, level 1 on unlocked islands, automatic weather/day-night and unclaimed achievements/missions.
- Export a v6 backup containing pets, upgrades, weather, claims and mission progress; restore it and verify every field. Try a malformed backup and cancel confirmation; existing data must not change.

## World and island upgrades
- Visit all six islands. Confirm locked prices show, unlocked levels and decoration counts show, and switching keeps separate decor and pets.
- Buy levels 2–5 on a test balance. Check each coin cost is charged once, duplicate/max-level requests do nothing, capacity rises, and island layout still saves after restart.
- Set weather to Automatic and confirm biome conditions; manually select each weather option available on Starter, Forest, Desert and Snow. Verify preferences persist.
- Toggle automatic day/night off, choose Morning, Afternoon, Sunset and Night, then turn it back on. Inspect gradients, stars and legibility. Repeat in reduced-motion mode.

## Pets
- Buy each companion at its configured price; insufficient funds must do nothing. Retry a duplicate adoption and verify no duplicate charge.
- Place and remove each owned companion. Switch islands and verify placement is independent. Confirm pets remain within the island scene after resize/zoom and there is no feeding/care prompt.
- Test maximum companion capacity at upgrade levels 1–5 and device restart persistence.

## Achievements and missions
- Trigger 10/50/100 completion, 7/30 day streak, 3/all island, 5,000 coins, legendary decor and 3 pets milestones with test data.
- Claim each eligible reward once, retry it, restart and verify it cannot be claimed twice. Confirm not-yet-earned rewards cannot be claimed.
- Complete each mission type (habits, XP/coins, place decor), claim the reward once and restart. Advance device local date and verify three new optional missions appear without subtracting anything or penalizing yesterday's misses.

## Device performance and offline
- Install the signed APK on an actual Android device and perform touch, pan/zoom and navigation checks with airplane mode enabled.
- On a mid-range phone, leave each weather/day-night scene open for 10–15 minutes; inspect frame smoothness, memory and battery. Verify reduced-motion disables animations and backgrounding the app stops costly work.
- Verify app launch, data and visuals work offline. Validate save/restore through Android's file picker.

Physical Android checks have not been run in this workspace; record device model/Android version and actual results before claiming those checks pass.
