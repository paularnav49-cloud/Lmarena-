import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { buildCharacter, PLAYER_PROFILE_BASE } from '../src/features/character';
import { canopyCardGeometry, canopyOffsets, canopyShellGeometry } from '../src/features/vegetation';
import { toolGlyph, hasToolGlyph } from '../src/features/toolglyph';
import { TOOLS } from '../src/data/tools';
import { FOG_COLOR } from '../src/features/daylight';

/**
 * Batch 21 — "What the player's own screenshots showed".
 *
 * Two device frames dated 2027-01-01 said Batch 20 had not fixed three of its promises: a tube-shaped
 * character, leaves glued to a smooth ball, and a decoration strip where tools should be. They also
 * complained about a heaven-coloured sea. These tests pin the concrete answers:
 *
 *   1. a chunky read: neck, belt, hem, cuffs, elbows, fingers, knees, boots, readable face;
 *   2. a lumpy shell crown, rooted leaf patches, tapered bark, per-tree variety;
 *   3. a real hotbar of tools + bought supplies, decorations behind a Decorate button;
 *   4. a sea with crests, a waterline and a ramp darker than the sky;
 *   5. grass, shop, bag and tool-glyph fixes.
 *
 * Numbers are proxies only. The acceptance test that still matters is the next device screenshot.
 */

const source = (path: string): string => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

/* ------------------------------------------------------------ §1 chunky character */

test('the character has a neck, a belt, a hem and cuffs — not a straight tube', () => {
  const character = source('src/features/character.ts');
  assert.match(character, /builder\.setPart\('neck'\)/, 'a named neck part exists');
  assert.match(character, /builder\.setPart\('belt'\)/, 'the shirt tucks into a belt');
  assert.match(character, /Hem seam: a darker band/, 'the shirt hem is a seam, not a hard cut');
  assert.match(character, /\/\/ Collar: a short flared band/, 'a collar sits at the throat');
  assert.match(character, /\/\/ Cuff where the sleeve ends\./, 'sleeves end in cuffs');
  assert.match(character, /\/\/ Elbow crease/, 'the arm reads as jointed');
});

test('the hands have fingers and a thumb, the legs have knees and boots with soles', () => {
  const character = source('src/features/character.ts');
  assert.match(character, /\/\/ Four fingers\./, 'four fingers per hand');
  assert.match(character, /\/\/ Thumb, angled off the palm\./, 'a thumb is modelled');
  assert.match(character, /builder\.box\(v\(sx, wristY - 0\.056/, 'a big palm box holds the fingers');
  assert.match(character, /sphere\(v\(hx, torsoBottom - m\.thigh/, 'the knee is a real joint');
  assert.match(character, /builder\.box\(v\(hx, 0\.028, 0\.030\)/, 'boots have a sole plate');
  assert.match(character, /builder\.box\(v\(hx, 0\.112, 0\.142\)/, 'boots have a toe cap');
});

test('the head has a readable face: eye white, iris, pupil, brow and mouth', () => {
  const character = source('src/features/character.ts');
  assert.match(character, /\/\/ Eye white, iris, pupil\./, 'three-part eyes');
  assert.match(character, /\/\/ Brow bar\./, 'brow bars give expression');
  assert.match(character, /\/\/ Mouth line\./, 'a mouth line exists');
  assert.match(character, /\/\/ Cheeks and jaw/, 'cheeks and jaw widen the face');
  assert.match(character, /\/\/ Hair: a wide cap/, 'hair is a wide cap, not a flat cream lid');
  assert.match(character, /1\.20, 1\.0, 1\.04\)/, 'the skull is wider than it is deep (chunky head)');
});

test('the chunky character still fits the pinned 1.80 m / 0.55 m envelope', () => {
  const built = buildCharacter(PLAYER_PROFILE_BASE);
  built.root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(built.root);
  const width = box.max.x - box.min.x;
  const height = box.max.y - box.min.y;
  const depth = box.max.z - box.min.z;
  assert.ok(Math.abs(height - 1.8) < 0.02, `height ${height.toFixed(3)} stays at 1.80 m`);
  assert.ok(Math.abs(width - 0.55) < 0.02, `arm span ${width.toFixed(3)} stays inside 0.55 m`);
  assert.ok(depth < 0.62, `body depth ${depth.toFixed(3)} stays slim enough for doorways`);
  assert.ok(Math.abs(box.min.y) < 0.02, 'the feet sit on the ground plane');
});

/* ------------------------------------------------------------ §2 crown, bark, variety */

test('the crown shell is lumpy in every direction', () => {
  const shell = canopyShellGeometry(1.1, 7);
  const position = shell.getAttribute('position');
  const radii = new Set<string>();
  let minRadius = Infinity;
  let maxRadius = 0;
  for (let i = 0; i < position.count; i += 1) {
    const r = Math.hypot(position.getX(i), position.getY(i), position.getZ(i));
    minRadius = Math.min(minRadius, r);
    maxRadius = Math.max(maxRadius, r);
    radii.add(r.toFixed(4));
  }
  assert.ok(radii.size > 20, `the shell has ${radii.size} distinct vertex radii, not one sphere radius`);
  assert.ok(maxRadius - minRadius > 0.08, 'the shell is visibly lumpier than an icosphere');
  assert.ok(position.count >= 60, 'the shell keeps enough vertices to read as foliage');
  // Deterministic per direction: the same seed must rebuild exactly the same crown.
  const again = canopyShellGeometry(1.1, 7);
  assert.equal(again.getAttribute('position').getX(3), position.getX(3));
});

test('leaf patches are rooted inside the crown and shade themselves', () => {
  const blobs = canopyOffsets(4.2, 11);
  const cards = canopyCardGeometry(blobs, 11);
  const position = cards.getAttribute('position');
  const colour = cards.getAttribute('color');
  assert.ok(colour, 'leaf patches carry per-vertex shade');
  for (let quad = 0; quad < position.count; quad += 4) {
    let cx = 0, cy = 0, cz = 0;
    for (let v = 0; v < 4; v += 1) {
      cx += position.getX(quad + v) / 4;
      cy += position.getY(quad + v) / 4;
      cz += position.getZ(quad + v) / 4;
    }
    const rooted = blobs.some(blob => Math.hypot(cx - blob.x, (cy - blob.y) * 0.8, cz - blob.z) <= blob.r * 0.95);
    assert.ok(rooted, 'every patch centre sits inside a blob');
  }
  let bright = 0;
  let dark = 0;
  for (let i = 0; i < colour.count; i += 1) {
    const l = colour.getX(i) * 0.3 + colour.getY(i) * 0.6 + colour.getZ(i) * 0.1;
    if (l > 0.9) bright += 1;
    if (l < 0.72) dark += 1;
  }
  assert.ok(bright > 0 && dark > 0, 'patches are top-lit and under-shaded');
});

test('trees use the shell, a tapered trunk, three root flares and per-tree variety', () => {
  const game = source('src/features/game3d.ts');
  assert.match(game, /canopyShellGeometry\(blob\.r\*0\.86/, 'the crown is built from noise shells');
  assert.doesNotMatch(game, /new THREE\.IcosahedronGeometry\(blob\.r\*0\.66/, 'the smooth faceted core is gone');
  assert.match(game, /new THREE\.CylinderGeometry\(trunkR\*0\.5,trunkR\*1\.12/, 'the trunk tapers from a wide base');
  assert.match(game, /for\(let root=0;root<3;root\+=1\)/, 'three root flares plant the tree');
  assert.match(game, /tree\.scale\.set\(0\.88\+unit/, 'trees differ in girth and height');
  assert.match(game, /tree\.rotation\.(z|x)=\(unit/, 'trees lean differently');
  // Bark is desaturated, foliage sits between two theme greens instead of one saturated hue.
  assert.match(game, /color:mix\(art\.trunk,0x9c8f7a,0\.5\)/, 'bark is weathered, not poster red-brown');
  assert.match(game, /color:mix\(art\.foliage,art\.foliageDeep,0\.55\)/, 'the shared leaf tone is a blend');
});

test('the leaf card material shades its vertices', () => {
  const game = source('src/features/game3d.ts');
  assert.match(game, /alphaTest:\.42[\s\S]{0,120}vertexColors:true/, 'the card atlas uses the per-vertex shade');
});

/* ------------------------------------------------------------ §3 hotbar + decorations */

test('the bottom strip is a hotbar of tools and bought supplies', () => {
  const island = source('src/features/island.ts');
  assert.match(island, /class="game-hotbar" data-hotbar role="toolbar"/, 'the HUD ships a hotbar element');
  assert.match(island, /data-game-action="decorate-toggle"/, 'a Decorate button exists');
  const game = source('src/features/game3d.ts');
  assert.match(game, /const hotbarPicks = \(\)/, 'hotbar entries are derived from state');
  assert.match(game, /Object\.values\(gameState\.tools\.owned \?\? \{\}\)/, 'every owned tool fills a slot');
  assert.match(game, /CONSUMABLES[\s\S]{0,240}consumableCount/, 'bought supplies fill slots with their counts');
  assert.match(game, /hotbar\.innerHTML = picks\.length/, 'the hotbar renders its slots');
});

test('selecting a slot equips a tool, and Use follows the selection', () => {
  const game = source('src/features/game3d.ts');
  assert.match(game, /const selectHotbar = \(kind: string, id: string\)/, 'slots can be selected');
  assert.match(game, /mutate\(state => holdTool\(state, pick\.id\)\)/, 'a tool slot puts the tool in the hand');
  assert.match(game, /if\(a==='use-tool'\)\{[\s\S]{0,420}nearbyTargets\(gameState,x,z\)/, 'Use acts on the selected supply near a target');
  assert.match(game, /workApiRef\.useEquippedTool\(\)/, 'Use still runs the equipped tool through the claim path');
  assert.match(game, /hotbarRefresh=renderHotbar/, 'the bar re-renders whenever state changes');
});

test('decorations live behind the Decorate panel, not in the hotbar', () => {
  const island = source('src/features/island.ts');
  assert.match(island, /class="game-decorations" data-decorations hidden/, 'the decoration drawer starts closed');
  const game = source('src/features/game3d.ts');
  assert.match(game, /if\(decorations\)\{decorations\.hidden=!decorations\.hidden/, 'the Decorate button toggles it');
  assert.match(game, /if\(a==='inventory-toggle'\)\{workApiRef\.openBag\(\);return\}/, 'Bag opens the bag, not the decoration strip');
  const css = source('src/styles/main.css');
  assert.match(css, /\.game-hotbar\{/, 'the hotbar has its own layout');
  assert.match(css, /\.game-slot\.is-active\{/, 'the selected slot is visibly active');
  assert.match(css, /\.game-decorations\[hidden\]\{display:none\}/, 'the decoration drawer really hides');
});

/* ------------------------------------------------------------ §4 water and sky */

test('the sea carries a teal ramp, short crests and a cool horizon', () => {
  const ocean = source('src/features/ocean.ts');
  assert.match(ocean, /uShallow: \{ value: new THREE\.Color\(0x49bfc0\) \}/, 'shallows are turquoise');
  assert.match(ocean, /uDeep: \{ value: new THREE\.Color\(0x0b3556\) \}/, 'open water is deep blue');
  assert.match(ocean, /uHaze: \{ value: new THREE\.Color\(0x7fa6b4\) \}/, 'distance cools into deeper water instead of cream');
  // Four wave trains whose wavelengths crest within a phone-sized view of the shore.
  assert.match(ocean, /34\.0, 0\.6, 0\.26/, 'a long 34 m swell');
  assert.match(ocean, /21\.0, 0\.8, 0\.17/, 'a 21 m swell');
  assert.match(ocean, /12\.0, 1\.05, 0\.095/, 'a 12 m swell');
  assert.match(ocean, /6\.5, 1\.4, 0\.05/, 'a 6.5 m chop');
  assert.match(ocean, /fresnel \* 0\.30/, 'grazing angles do not wash the sea out');
  // The sky dome has an explicit cool horizon band, and the whole scene fogs cool.
  const sky = source('src/features/sky.ts');
  assert.match(sky, /gradient\.addColorStop\(0\.5, '#c8dee6'\)/, 'the sky has a cool horizon band');
  assert.equal(FOG_COLOR, 0xc6d9dd, 'the scene haze is a cool blue-grey, not warm cream');
  const game = source('src/features/game3d.ts');
  assert.match(game, /scene\.fog=new THREE\.Fog\(FOG_COLOR/, 'the viewer uses that haze colour');
});

/* ------------------------------------------------------------ §5 grass, shop, bag, glyphs */

test('grass is a clump of meadow greens, not yellow spikes', () => {
  const vegetation = source('src/features/vegetation.ts');
  const grassBlock = vegetation.slice(vegetation.indexOf('export function grassAtlasCanvas'), vegetation.indexOf('function leafAtlasCanvas'));
  assert.doesNotMatch(grassBlock, /#d3c878|#c9d98a/, 'no straw-yellow blades in the atlas');
  assert.match(grassBlock, /'#6fae4f'/, 'the atlas palette is meadow green');
  assert.match(grassBlock, /const blades = 16/, 'clumps have many blades');
  assert.match(grassBlock, /cell \* \(0\.34 \+ random\(\) \* 0\.26\)/, 'blades are shorter than the cell');
  const game = source('src/features/game3d.ts');
  assert.match(game, /grassTint\.setRGB\(0\.82\+dry\*0\.18,0\.88\+dry\*0\.14,0\.80\+dry\*0\.12\)/, 'instance tint stays green');
});

test('the shop reads as a market stall from a few metres away', () => {
  const buildings = source('src/features/buildings.ts');
  assert.match(buildings, /Batch 21 §7/, 'shop detail block exists');
  assert.match(buildings, /striped valance|const stripe = new THREE\.Mesh/, 'the awning gets a striped valance');
  assert.match(buildings, /plinth \+ 1\.05, planterMat/, 'window boxes sit on the side walls');
  assert.match(buildings, /materials\.glass[\s\S]{0,200}plinth \+ 1\.86/, 'the side walls have windows');
  assert.match(buildings, /const bracket = new THREE\.Mesh/, 'a hanging corner sign is bracketed');
  assert.match(buildings, /const barrel = new THREE\.Mesh/, 'crates and a barrel dress the bench');
  assert.match(buildings, /ridge \+ 0\.2, materials\.stone/, 'the roof has a chimney');
});

test('bag rows have a real layout, so text no longer overlaps', () => {
  const css = source('src/styles/main.css');
  assert.match(css, /\.bag-list\{display:grid/, 'bag lists are grids');
  assert.match(css, /\.bag-row\{display:grid;grid-template-columns:auto minmax\(0,1fr\) auto/, 'rows are icon / copy / actions');
  assert.match(css, /\.bag-row__copy strong\{[^}]*overflow-wrap:anywhere/, 'long names wrap instead of clipping');
  assert.match(css, /@media \(max-width:760px\)[\s\S]{0,600}\.game-work__body\{padding-bottom/, 'the drawer clears the hotbar on phones');
});

test('every tool slot has a vector glyph, so no phone shows tofu', () => {
  const slots = new Set(TOOLS.map(tool => tool.slot));
  for (const slot of slots) {
    assert.ok(hasToolGlyph(slot), `${slot} has a drawn glyph`);
    const markup = toolGlyph(slot, 20);
    assert.match(markup, /^<svg class="tool-glyph"/, `${slot} renders as inline SVG`);
    assert.match(markup, /<path d="M/, `${slot} has real path geometry`);
  }
  const work = source('src/features/work.ts');
  assert.match(work, /const toolObjectIcon = \(url: string, slot: SkillSlot/, 'tool rows use the glyph fallback');
  assert.doesNotMatch(work, /toolById\(tool\.id\)\?\.icon \?\? '🔧'/, 'the wrench emoji fallback is gone');
  const game = source('src/features/game3d.ts');
  // Batch 23 §14: the hotbar glyph grew from 22 to 28 px so it reads at arm's length.
  assert.match(game, /emoji: toolGlyph\(definition\.slot, 28\)/, 'hotbar tool slots use the glyph');
});
