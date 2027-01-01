# Batch 23 — the art pass

**Version `1.0.0-beta.16` · versionCode 12.** Batch 22 fixed the things that stopped you playing; this
batch goes back to the recording and fixes what the island *looks* like. Every change is listed with the
symptom it answers, so you can check each one against your own footage.

The rule I kept from your brief: nothing here changes how the game plays. Same controls, same work loop,
same save data. Claude's "do not change" list (blue shirt, chunky brown pet, red roof, cream walls,
wooden bridges, long tree shadows, purple crystals, island ground colours, big Use/Jump buttons) was
treated as guidance and left alone — the pet is still brown and chunky, it just has a shape you can name
now.

---

## 1. Paths — soft, curved, feathered

**Symptom:** the path looked like a painted stripe; one dead-straight radial band of dirt ran from the
middle of the island to the sea.

- Deleted the baked radial dirt wedge entirely. The ground shader now only tints a path area with a
  slight dither (`0.24–0.34` of the dirt colour, noised by `sin(a·31 + r·17)`), so there is no hard edge
  for the eye to catch.
- Paths are three stacked bezier ribbons: `scale 1.34 / 1.1 / 0.86`, opacity `0.22 / 0.5 / 0.95`. Each
  ribbon bows, tapers and wobbles per vertex, sits at `surface + 0.028 ± 0.006`, and uses
  `polygonOffsetFactor -2` so it never z-fights the ground. The result is a soft shoulder fading into the
  grass and a solid centre.
- Scattered pebbles (`irregularRockGeometry`, merged into one mesh) line the edges so the path looks
  walked on rather than drawn.

## 2. Beaches — grass → sand → wet sand → foam on a coast that is not a circle

**Symptom:** the beach was a ring of even width, and the waterline was a perfect circle.

- The grass/sand line now breathes: `shoreWidth = 2.2 + 1.1 sin(4.1a + 0.6) + 0.55 sin(9.3a + 1.9)`.
- Beach mesh: 11 rings. `beachOuterAt(a) = COAST_RADIUS·(1 + 0.05 sin 3.3a + 0.025 sin 7.7a)`,
  `beachInnerAt(a) = WALK_RADIUS·(0.815 + 0.038 sin 5.3a + 0.02 sin 11.1a)`. Each vertex is placed on its
  own radius, so the wet-sand band is wider in some bays than others.
- The wet line is animated (`+0.06 sin(6.1a + 3.4t)`), plus an extra wash ripple, so the sand darkens and
  lightens where the water just left it.
- A separate `coast-foam` ring (72 segments, `foamTexture(256)` tiled 14 × 1, opacity 0.62) sits at
  y −0.03 along `outerAt(a) − 0.35 … outerAt(a) + 1.15 + 0.35 sin 9.1a` and drifts every frame
  (`offset.x += t·0.013`, `offset.y = sin(t/1.5)·0.05`). The shoreline lace therefore moves and has gaps
  instead of ringing the island like a rope.

## 3. Trees — a different crown on every island

**Symptom:** the same round broadleaf tree on all five islands; thin trunks.

- `TreeStyle = 'broadleaf' | 'conifer' | 'palm' | 'scorched' | 'crystal'`, dispatched by `buildTree(...)`
  and merged into a single mesh per tree.
  - **Conifer** — four tiers, snow caps, root flares.
  - **Palm** — leaning six-segment trunk, seven fronds, coconuts.
  - **Scorched** — charred snag with ember tips.
  - **Crystal** — faceted octahedron shards.
- Map: snow → conifer; desert → palm unless every 4th; volcanic → scorched; crystal → crystal unless
  every 5th; green → conifer every 5th. Trunk radius factor raised `0.024 → 0.026`, so trunks taper from a
  thicker base.

## 4. Distant islands — real silhouettes

**Symptom:** the islands on the horizon were pale blobs.

- Each background island is a vertex-coloured cap, 18 rings × 52 sectors, with
  `coastRadius(a) = R(1 + 0.07 sin(3a+φ) + 0.035 sin(7a+1.7φ) + 0.02 sin 13a)` and hills from
  `terrainHeight` scaled by up to 1.45. A sand band and a darker rim sit at the waterline, with a cylinder
  base and skirt below.
- Ten trees each (every third a conifer), six coastal rocks, and a landmark house (cream body, red pyramid
  roof) — or the gold torus if the island is still locked.

## 5. Farm — raised beds with ridges and furrows

**Symptom:** the plots read as flat squares of dirt with floating dots.

- Each bed is a square frame (`2.04 × bedRadius`) with four ridges at `z = −0.72R + i·0.48R`, sunken
  furrows between them, and timber edging (`trimMat`).
- Crops are redistributed onto the ridges (`x = ±0.34R`, `count = ripe ? 8 : stage + 2`), so seedlings
  stand in rows instead of dotting the middle.

## 6. Hazards — a rim around every hole

**Symptom:** the lava seams and the ice holes looked like holes punched through the ground, with nothing
tying them to the surface.

- **Lava:** charred torus rim, a basin disc, and a glowing core circle with an emissive material.
- **Ice:** a snow torus rim, a dark shaft cylinder, and the ice disc recessed at y = −0.26.

## 7. Shop — readable from the approach

**Symptom:** the awning cut the sign in half, the floor was a flat slab, the keeper was a silhouette, and
the merchandise was unrecognisable.

- The board is now `0.7` tall, hung at `z = halfD + 1.12` on two 0.34 m chains from a hanging bar — in
  front of the awning, not behind it.
- Plank floor: 0.44 m planks across the full width with a skirting box.
- Two warm wall lamps plus a lit shelf strip, so the keeper is lit rather than backlit.
- Two merchandise props at 1.45× on the counter.

## 8. The face — it was inside the head

**Symptom:** the character had no readable face at 3 m. This was a real bug, not just a size problem.

- Measured it: the skull is a sphere with z-scale 1.04, but the eye whites, iris, pupil, brows and mouth
  were all placed at `z = 0.84–0.99 × headR` — **behind the skin surface**. From the front you were
  looking at a blank ball.
- Fixed: eyes to `z = 1.00`, iris `+0.08`, pupil `+0.13`, catchlight `+0.16`, lash bar and brow proud of
  the skin, nose at `1.04`, mouth at `0.99` with a lit inner strip. Added a warm socket shadow so the
  white does not merge into the skin.
- Result: white sclera, blue iris, dark pupil, catchlight, lash line, brow, nose, smiling mouth — all in
  front of the skull.

## 9. Companion — one animal, not "dog or bear?"

**Symptom:** the brown pet was a blob; the legs hovered.

- Ears are species-shaped: **floppy** (dropped ellipsoids) for the dog/wolf/fox family, **round** for
  bear/panda, **pointed** for cat and dragon, **tall** for rabbit.
- Dog-family snouts are longer and lower; bears get a wider, shorter muzzle.
- Eye whites behind each pupil, plus a light chest bib in the belly colour, so the dark eyes and the muzzle
  separate from the coat.
- A paw (flattened sphere, belly colour) is parented to each leg at its foot, so the paw lands with the
  stride and the animal visibly stands on the ground instead of hovering above it.

## 10. Drawers — tabs no longer clipped

- `.game-work__tabs` wraps (`flex-wrap: wrap`), tabs are 12 px with 38 px tap height, the drawer header is
  `position: sticky` while the body scrolls, and body copy is 13 px with 1.45 line height.

## 11. Sky — clouds with an edge

- Four large clouds per sprite instead of nine faint smudges. Each cloud gets a blue-grey shaded
  underside first (an elliptical gradient), then three bright puffs on top with a tighter alpha ramp, so
  the silhouette has an edge. Layer opacity raised to 1.

## 12. Sea — restraint

- Whitecaps now break up: the crest term is multiplied by a noise mask (0.35–1.0), so foam appears in
  patches instead of outlining every crest.
- The shoreline lace uses the full noise range (`smoothstep(0.30, 0.86, …)`), giving gaps.
- Sun glints reduced from `0.35 + 0.95·sparkle` to `0.22 + 0.62·sparkle`. The sea still sparkles; it
  just no longer looks like static.

## 13. Personal space

- The guide is a body: a 0.78 m collision radius, so you stop an arm's length away instead of walking
  through them. The shop keeper gets 0.5 m behind the counter.

## 14. Flowers and the hotbar

- Flowers: clusters collected beside every path, around the shop and around the house. Stems and petals
  are instanced, the head colour comes from a per-island palette (green: pink/cream/gold; snow:
  ice-white/pale blue; desert: orange/yellow/rust; volcanic: ember/red/amber; crystal: lilac/aqua/pink),
  so each island shows two or three colours. Petals are large enough to identify at 3 m.
- Hotbar: glyphs 22 → 28 px inline, icon 24 → 28 px CSS, glyph boxes 30 px, slots 76–104 px wide, and the
  bar moved from 10 px to 6 px off the bottom, so the art is bigger and the character's feet stay clear.

---

## Verification

| Check | Result |
| --- | --- |
| `npx tsc --noEmit` | clean |
| `npm run build` | clean (PWA, 68 offline assets) |
| `node --import tsx --test tests/*.test.ts` | **406 pass / 0 fail** |
| `tests/batch23.test.ts` | 16 new tests, one per numbered section above |
| Version | `1.0.0-beta.16` / versionCode 12 |

`tests/batch21.test.ts` was updated in one place: its hotbar assertion pinned the glyph size at 22 px,
which this batch deliberately raised to 28 px.

## What to look at on the next recording

1. **Tools** — tap Watering Can, step back 3 m: is the can in hand and the icon bright?
2. **Travel** — mid-load: is the destination card upright and readable?
3. **Player** — 3 m behind, slightly above: can you see the eyes and mouth?
4. **Sea** — bridge midpoint: five or more crest rows and a sharp horizon.
5. **HUD** — player, prompt and resources all visible beside the guide.
6. **New in this batch** — the path's soft edges, the wet-sand band, the coast foam gaps, the pet's paws,
   the path-side flowers.
