# Batch 10 — 3D gameplay foundation

## Implemented
- Replaced the dedicated Island Viewer display with an offline Three.js WebGL scene, perspective camera, layered/elevated terrain, lighting, theme palette, and procedural blue stick figure.
- Virtual analog joystick, behind-player follow camera with right-side swipe rotation, island-radius bounds, simple idle/walk limb movement, and per-island local player-position persistence.
- Game landscape orientation is requested through a small Capacitor Android plugin; exit requests portrait orientation.
- Existing owned unplaced inventory entries are shown in a horizontal in-game strip. Select and place controls consume one matching inventory entry after placement succeeds; cancel preserves it.
- Double-click interaction menu has Resume, Place in another place, and Remove. Relocation/removal restore the placement's exact inventory ID where available, without refunds.
- Rain/snow/leaves point effects and weather/time scene palette synchronization use existing local world preferences.
- Three.js and type declarations added; package name remains com.habitisland.app.

## Testing performed
- `npm run build`: passed (TypeScript and Vite/PWA build). The resulting main JS chunk is about 651 kB minified (176.6 kB gzip), a performance warning for low-end devices.
- `npm test`: 96/96 passed. The stale prior-batch assertion was corrected to verify that zoom stays out of the normal Island tab and the View Island entry remains present.
- `npm run test:extraction`: 8/8 passed.
- `bash android/gradlew assembleDebug`: attempted but could not compile because the sandbox's Java 21 installation lacks `javac` (`JAVA_COMPILER`). APK compilation is unverified here.
- No Android device or browser gameplay session is available in this check; touch feel, orientation behavior on hardware, FPS, clipping, and gameplay interactions require device QA.

## Known limitations / QA needed
- This is a lightweight WebGL 3D foundation, not a production-tested full 3D game. Current object geometry is procedural approximations rather than each original decoration model; starter scenery/pets are not yet represented as matching 3D assets.
- Placement uses an approximate adjacent tile based on the player heading, not raycast ground aiming or a live ghost mesh. Interaction is proximity-based on a double-click event rather than precise object picking, and only works for entries captured when the scene was created.
- Rain/snow/leaves particles are lightweight static point clouds (not animated yet); fog/time variation is scene-level. Existing world settings are sampled when game mode opens, not live-bound while the game is already open.
- No actual Android screenshot/device regression verification was possible. App behavior outside the game is preserved by retaining prior routes and state; full regression checklist is not verified.
- WebGL may be unavailable on some devices; the viewer reports a fallback error rather than providing a 3D alternative.
