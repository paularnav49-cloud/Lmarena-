# Batch 9 — Gameplay Fixes, Island Viewer, Weather & Developer Testing

## Included
- Dedicated portrait Island Viewer route with viewer-scoped navigation and interaction state.
- Island scene time/weather controls and visual effects, plus pet placement support.
- Settings now includes a 1,000,000 coin boost switch that sets the local balance to exactly 1,000,000; the separate arbitrary-balance editor remains intended for testing builds only.
- Progress labels now distinguish habit level from island upgrade level.

## Build and test status
- `npm run build`: passed after the current Batch 9 changes.
- `npm test`: 95 passed, 1 failed (96 total). Remaining failure: a renderer test expects `island-zoom-in` in the standard Island renderer. Zoom controls are intentionally viewer-only under the Batch 9 requirement; the test expectation has not yet been revised or supplemented with a dedicated viewer test.
- Android runtime checks and release/debug gating have not been completed. Do not treat this batch as fully acceptance-tested.

## Manual verification checklist
- [ ] Island tab preview stays centered; gestures on it do not pan or zoom; vertical page scroll still works.
- [ ] View Island opens the immersive portrait viewer; pan, pinch, zoom buttons, and reset work only there.
- [ ] Back control and Android system Back return to Island while retaining selection, island/world state, and scroll location.
- [ ] Pet can be selected from inventory, previewed, confirmed/cancelled, repositioned, and removed; invalid/occupied/out-of-bounds positions are rejected; positions survive restart and island changes.
- [ ] Sunrise, afternoon, sunset, and night scenes are visually distinct; auto/manual mode persists and updates both contexts immediately.
- [ ] Sunshine, rain, snow, leaves, and fog/mist are visible and track the scene through pan/zoom.
- [ ] Debug/testing build coin editor validates input, sets exact balance, persists, and affects purchases; verify it is absent from a release build.
- [ ] Island unlocks/backups, habits/XP, inventory, achievements, and reminders remain functional.

## Packaging note
The project ZIP includes the existing workflow files unchanged. No separate YAML workflow file is provided.
