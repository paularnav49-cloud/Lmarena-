# Batch 21 — What the screenshots said

This batch starts from two real device frames dated 2027-01-01
(`Screenshot_20270101-112256_HabitIsland.png`, `...112251...`). Batch 20 passed all of its own
numeric tests and still looked wrong in those frames, so the rule for this batch was: change the
thing the eye actually sees, not the number a test happens to measure.

Version: **1.0.0-beta.14** · versionCode 10 · project ZIP `HabitIsland-Batch21.zip`.

---

## 1. The character is a chunky toy figure, not a set of tubes

`src/features/character.ts` — the body is hand-authored again:

* **Neck**: a short tapered skin column that joins the head to the shoulder yoke, so the head sits on
  the body instead of hovering.
* **Torso**: wide hips, a belt band, a barrel chest that narrows at the waist, a shoulder yoke sphere
  that rounds the square shoulders, a dark hem seam, a flared collar and a chest pocket with a flap.
* **Arms**: shoulder cap → sleeve → cuff ring → bare forearm → elbow crease → wrist → palm box →
  four finger boxes → angled thumb.
* **Legs**: thick thigh → knee sphere → tapered calf → trouser cuff → ankle → boot with a sole plate
  and a toe cap.
* **Head**: a wide skull (1.16 × width), cheeks, a soft jaw, a nose, eye white + iris + pupil, brow
  bars, ears, a mouth line, and a three-piece hair cap so the cream lid is gone.

The 22-bone skeleton, the joint heights and the **1.80 m / 0.55 m / 0.35 m−0.62 m** envelope are
unchanged: measured **0.552 × 1.800 × 0.354 m**, feet at y = 0.

## 2. Leaves grow out of a lumpy crown instead of being glued to a ball

`src/features/vegetation.ts`

* New `canopyShellGeometry(radius, seed)`: an icosahedron whose vertices are displaced by a
  direction-noise field (three summed sines of the normalised direction), so the crown is ragged from
  every angle and still a closed surface. Flattened slightly and lifted so it sits on the trunk.
* `canopyCardGeometry` now lays 7–10 large overlapping tilted leaf patches per blob, centred at
  0.56 r inside the silhouette, each with top-lit / under-shaded vertex colours.

`src/features/game3d.ts`

* The smooth `IcosahedronGeometry(blob.r * 0.66)` **core is gone** — that sphere was the "glued
  leaves" culprit. Trees now build one noise shell per blob plus the leaf patches.
* Trunk tapers `trunkR*1.12 → trunkR*0.5`, with **three** angled root flares and branches that enter
  the crown; the trunk reaches 30 % into the canopy.
* Bark is desaturated toward grey-brown, the shared leaf tone is a blend of the theme's two greens,
  and the card material uses its vertex shading.
* Every tree gets its own scale (0.88–1.16), lean and rotation.

## 3. The bottom strip is a hotbar — decorations moved behind Decorate

`src/features/island.ts`, `src/features/game3d.ts`, `src/styles/main.css`

* New `.game-hotbar` sits centred at the bottom: one slot per **owned tool** (equipped first, then by
  tier) plus every **bought consumable** with its count. Tools render as vector glyphs, supplies as
  their icon.
* Tapping a tool slot equips it and puts it in the player's hand; tapping a supply selects it.
* **Use** follows the selection: a selected seed walks into the farm plot flow on the nearest plot, a
  selected tool runs the existing claim/tool-use path, so hoes swing and reward chips appear exactly
  as before.
* The old decoration strip now lives in `.game-decorations`, hidden until the **Decorate** button is
  tapped (top-right, under Work on phones). The Bag button opens the bag only.
* The hotbar re-renders on every state mutation, so buying a tool or a seed appears immediately.

## 4. The sea is water again, not heaven

`src/features/ocean.ts`, `src/features/sky.ts`, `src/features/daylight.ts`, `src/features/game3d.ts`

* Amplitude and wavelengths retuned to 34 m / 21 m / 12 m / 6.5 m swells at 0.26 / 0.17 / 0.095 /
  0.05 m — crests now fall inside a phone-sized view of the shore, and there are always several.
* Deeper ramp: `#49bfc0` shallows → `#1a7091` shelf → `#0b3556` deep. Fresnel contribution cut from
  0.55 to 0.30 and glitter halved, so grazing views keep the water colour.
* Distance fades into a cool `#9fbdc8` haze at 55 % instead of 85 % of a cream horizon: the waterline
  stays visible.
* Sky dome: colder zenith, explicit cool horizon band at v ≈ 0.5.
* Scene fog colour is now the cool `#c6d9dd`; warm cream fog was the single biggest "heaven" cause.

## 5. Small things from the same frames

* **Terrain ring band** (`game3d.ts`): beach now has 9 rings, wetness ramps smoothly and is dithered
  per vertex, so there is no pale hoop around the island.
* **Grass** (`vegetation.ts`, `game3d.ts`): meadow-green palette with no straw yellow, a soft dark
  clump base, 16–22 shorter/wider blades instead of 9–13 needles, wider cards and a green instance
  tint.
* **Shop** (`buildings.ts`): striped awning valance, chimney, flowering window boxes and shuttered
  windows on both side walls, a bracketed hanging corner sign, crates and a banded barrel by the bench.
* **Bag drawer** (`styles/main.css`): `.bag-row` / `.bag-row__copy` / `.bag-icon` had **no layout at
  all**; rows are now icon / copy / actions grids, names wrap instead of clipping, and the drawer
  gains bottom padding so the last row is not hidden behind the hotbar.
* **Tool glyphs** (`src/features/toolglyph.ts`): every tool slot now has a hand-drawn inline SVG.
  The old emoji fallback showed empty tofu boxes for the shovel and pickaxe on the player's phone.

---

## Verification

* `node --import tsx --test tests/*.test.ts` → **374 pass / 0 fail** (16 new in `tests/batch21.test.ts`).
* `npx tsc --noEmit` → clean.
* `npm run build` → clean; PWA service worker regenerated.
* Character bounds: `0.552 × 1.800 × 0.354 m`, minY 0.

## What only the next screenshot can confirm

Numeric tests cannot see whether the crown reads as leaves at five metres, whether the sea shows three
crests from the shoreline camera, or whether the hotbar feels right under a thumb. Those are the
acceptance checks for this batch, and they need a device frame.
