# Batch 22 — The P0 pass from the video briefs

Source: two visual QA briefs written from a 3-minute gameplay recording (Evergreen, Desert, Snow,
Crystal, Volcanic). This batch fixes only the **P0** tier, plus the two cheap P1s that belong to the
same code (grass on the wrong ground, camera occlusion). Everything else — paths, coasts, trees,
shop interior, flowers, pets, farm rows, drawer tabs — is queued for Batch 23.

Version: **1.0.0-beta.15** · versionCode 11 · project ZIP `HabitIsland-Batch22.zip`.

---

## 1. Tool switching (the bug the recording found)

**Symptom:** tapping Watering Can left the hoe in the fist; both hotbar slots looked selected; both
tools said "Equipped" in the bag; pressing Use said "Walk up to a plot…".

**Cause:** the hand model ignored what the player tapped. It picked a tool from a fixed slot priority
list (`axe → pickaxe → rod → hoe → hammer → can …`). Equipping the can in the can slot changed
nothing, because the hoe was still higher in that list. The bag's "Equipped" meant "this tool has a
slot entry", which is true for every tool you own a slot for.

**Fix:**
- New `tools.held` field (`src/types.ts`) with `heldTool()` / `holdTool()` (`src/data/tools.ts`).
  Exactly one tool is in the hand; `holdTool` also equips it in its slot so its effects still apply.
- `equipTool` writes `held` too, and saves are sanitised: a held tool you no longer own is replaced.
- The hand model (`refreshHeldTool`) reads `heldTool`. The old priority list is gone.
- The hotbar paints **one** bright slot — the held tool. Tapping a supply clears the tool selection;
  tapping a tool clears the supply selection.
- The bag shows `Held` / `Carried` and offers **Hold** on every other tool, **Use** only on the held
  one.
- **Use** reads the held tool; if the job needs a different slot, the game takes that tool in hand
  visibly and says so, instead of swinging whatever was first in the list.

## 2. Character: a chunky toy, not a miniature adult

`src/features/character.ts`

- Head height **0.24 m → 0.317 m** (7.5 heads tall → **5.7**). The neck now takes 1.2 % of body height
  per segment instead of 3.3 %; the crown still lands exactly at 1.800 m.
- Skull widened (1.20 × depth), and the head sits almost directly on a **shoulder yoke**: a soft shirt
  tube across both shoulders plus a rounded neck base, so the arm caps emerge from one mass instead of
  cylinders with a pale lump between them.
- Thicker thighs (0.126), knees (0.104), calves (0.098), upper arms (0.076), forearms (0.062).
- **Mitten hands:** a 0.108 × 0.094 × 0.076 rounded palm block, four short broad fingers, a large thumb.
- **Chunky boots:** 0.166 wide upper, 0.176 × 0.300 sole, bigger toe cap.
- Envelope unchanged and re-measured: **0.550 × 1.800 × 0.355 m**, soles at y = 0.

## 3. Sea, horizon and sky

`src/features/ocean.ts`, `src/features/sky.ts`

- **Root cause of "sea and sky merge":** the sea was a 620 m square, so it stopped ~310 m from the
  player while the sky dome continued to 600 m. Past the edge you were looking at the dome's pale
  underside — off-white "sea".
- The ocean is now a **radial ring mesh** out to 596 m (inside the 600 m dome), dense near the island
  and coarse at the horizon, with correct upward winding.
- Below the waterline the dome is **sea-coloured** (`#8fb2be → #3b7286 → #123c50`), so no pale band
  can leak past the outer ring.
- Distance haze cools to `#7fa6b4` at 50 %, so the far sea stays clearly darker than the sky's
  `#c8dee6` horizon band — a readable waterline.
- Swells raised (amplitude 1.3) and crests now carry their own light band, so rows of crests read
  without the sun glint.

## 4. HUD and travel

- **Island travel card**: `.game-loading` names the destination ("Sailing to …") in a landscape card
  and is shown before every rebuild; it survives the restart teardown (`islandLoadingPending`) and
  clears 120 ms after the new island's first frame. This removes the sideways layout and the blank
  navy screen between islands.
- **Full-bleed viewport**: `body.is-game-mode` removes the page padding that left a cream strip down
  the left edge, and sizes the game with `100dvw × 100dvh`.
- **Title** now sits on a backed plate; **resource counts** are 14 px bold; **zero-count chips are not
  rendered** (energy is always shown).
- **Proximity prompt** moved from bottom-centre (over the character) to the top-left under the quality
  chip, clear of the hotbar, title and resources. Tutorial sits below it at +96 px.

## 5. Camera occlusion

`src/features/game3d.ts`

- Trees are camera occluders now (they were not), joining the shop, work area and house.
- The spring arm shortens **and lifts** over an obstacle instead of jamming into the player's back;
  if the camera still ends closer than 1.5 m, the body is hidden for that frame rather than filling
  the screen with a shoulder.

## 6. Grass on the right ground

- Per-theme coverage: green 100 %, crystal 60 %, snow 28 %, desert/volcanic 4 % — no more green
  crossed cards on lava rock or sand.
- Snow tufts get a frost tint, volcanic tufts a dry tint.

---

## Verification

- `node --import tsx --test tests/*.test.ts` → **390 pass / 0 fail** (16 new in `tests/batch22.test.ts`).
- `npx tsc --noEmit` clean; `npm run build` clean (PWA, 68 offline assets).
- Character re-measured: `0.550 × 1.800 × 0.355 m`, crown 1.800, head 0.317 (5.7 heads).

## Queued for Batch 23 (not in this build)

Paths as soft curves · irregular coasts with grass/sand/wet-sand/foam · tree silhouettes and
island-specific foliage · shop sign visible past the awning, lit keeper, plank floor, larger goods ·
farm rows with furrows · ice-hole and lava-patch rims · flowers beside paths and buildings · pet
species read (muzzle, belly, eyes, ears, tail) and paws on the ground · drawer tabs and header
layout · distant island silhouettes · cloud edges, foam gaps and restrained sun glints · guide
personal space · foot sliding and stutter.

## What only the next recording can confirm

The acceptance shots from the brief: can in hand with one bright slot after tapping Watering Can;
an upright destination card mid-travel; a 5.7-head chunky body from 3 m behind; a sharp horizon with
at least five crest rows from a bridge; the player, prompt and resources all unobstructed beside the
guide.
