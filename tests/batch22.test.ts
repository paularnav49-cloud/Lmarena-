import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { defaultState, sanitizeState } from '../src/data/state';
import { heldTool, holdTool, equipTool, equippedTool, unequipTool } from '../src/data/tools';
import { inventoryTools } from '../src/data/inventoryview';
import { buildCharacter, metricsFor, PLAYER_PROFILE_BASE } from '../src/features/character';

/**
 * Batch 22 — the P0 pass from the two video briefs.
 *
 * The player's recording found a bug no test had: tapping the Watering Can left the hoe in the fist,
 * both hotbar slots looked selected, and the bag called two tools "Equipped". It also confirmed the
 * sea had no horizon, island travel blanked the screen, prompts sat over the character, and the body
 * read as a miniature adult.
 *
 * These tests pin the fixes, not the look. The look still needs the next device frame.
 */

const source = (path: string): string => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

/* ------------------------------------------------------------ §1 held tool */

test('a fresh save starts with one tool in hand and a way to change it', () => {
  const state = defaultState();
  assert.equal(heldTool(state)?.id, 'hoe.basic', 'the hoe starts in the hand');
  const watering = holdTool(state, 'can.basic');
  assert.equal(heldTool(watering)?.id, 'can.basic', 'holding the can takes the hoe out of the hand');
  assert.equal(equippedTool(watering, 'can')?.id, 'can.basic', 'the can is equipped in its own slot too');
  assert.equal(watering.tools.held, 'can.basic', 'the held field is persisted in state');
});

test('holding never mutates the old state and ignores unowned tools', () => {
  const state = defaultState();
  const next = holdTool(state, 'can.basic');
  assert.notEqual(next, state);
  assert.equal(heldTool(state)?.id, 'hoe.basic', 'the previous state is untouched');
  assert.equal(holdTool(state, 'axe.advanced'), state, 'an unowned tool cannot be held');
});

test('equipping keeps the hand in sync, unequipping does not orphan it', () => {
  const state = defaultState();
  const equipped = equipTool(state, 'can.basic');
  assert.equal(equipped.tools.held, 'can.basic', 'equip also puts it in the hand');
  const dropped = unequipTool(equipped, 'can');
  assert.equal(dropped.tools.equipped.can, undefined);
  // The held pointer falls back to a tool the player still owns.
  assert.equal(heldTool(dropped)?.id, 'can.basic', 'held still points at an owned tool');
});

test('a save keeps a valid held tool and drops a stale one', () => {
  const state = defaultState();
  const raw = JSON.parse(JSON.stringify(state));
  raw.tools.held = 'can.basic';
  const restored = sanitizeState(raw);
  assert.equal(restored?.tools.held, 'can.basic', 'the held tool survives a save round-trip');

  const stale = JSON.parse(JSON.stringify(state));
  stale.tools.held = 'axe.advanced';
  const repaired = sanitizeState(stale);
  assert.ok(repaired);
  assert.equal(heldTool(repaired!)?.id, 'hoe.basic', 'an unowned held tool is replaced by a real one');
});

test('exactly one tool is Held in the bag, the rest are Carried', () => {
  const state = defaultState();
  const rows = inventoryTools(state);
  const held = rows.filter(row => row.held);
  assert.equal(held.length, 1, `one held tool (got ${held.length})`);
  assert.equal(held[0].id, 'hoe.basic');
  assert.equal(rows.find(row => row.id === 'can.basic')?.held, false);
  const after = inventoryTools(holdTool(state, 'can.basic'));
  assert.equal(after[0].id, 'can.basic', 'the held tool sorts to the top of the bag');
});

test('the hand, the hotbar and the Use button all read the held tool', () => {
  const game = source('src/features/game3d.ts');
  assert.match(game, /const refreshHeldTool=\(\)=>\{const primary=heldToolOf\(gameState\)/, 'the hand model follows heldTool');
  assert.doesNotMatch(game, /const slotOrder=\['axe','pickaxe','rod','hoe'/, 'the old fixed priority list is gone');
  assert.match(game, /const heldId = heldToolOf\(gameState\)\?\.id;/, 'the hotbar highlights the held tool');
  assert.match(game, /hotbarPick = undefined;\n     if \(heldToolOf\(gameState\)\?\.id !== pick\.id\) mutate\(state => holdTool\(state, pick\.id\)\)/, 'tapping a tool slot holds it and clears supply selection');
  const gamework = source('src/features/gamework.ts');
  assert.match(gamework, /const held = heldTool\(state\);/, 'Use reads the held tool');
  assert.match(gamework, /options\.apply\(current => holdTool\(current, tool\.id\)\);/, 'Use puts the right tool in the hand before working');
  const work = source('src/features/work.ts');
  assert.match(work, /tool\.held \? 'Held' : 'Carried'/, 'the bag says Held / Carried, not Equipped twice');
  assert.match(work, /data-action="tool-use" data-id="\$\{tool\.id\}">Use</, 'Use only appears on the held tool');
});

/* ------------------------------------------------------------ §2 character */

test('the head is 5-6 heads tall instead of a miniature adult', () => {
  const m = metricsFor(PLAYER_PROFILE_BASE);
  const heads = PLAYER_PROFILE_BASE.height / m.headHeight;
  assert.ok(m.headHeight > 0.29, `head height ${m.headHeight.toFixed(3)} m`);
  assert.ok(heads < 6.4, `${heads.toFixed(2)} heads tall`);
  assert.ok(Math.abs(m.headCentre + m.headHeight / 2 - PLAYER_PROFILE_BASE.height) < 1e-6, 'the crown is the top of the body');
  assert.ok(m.headHeight / m.shoulderHeight > 0.2, 'the head is a big fraction of the body');
});

test('the chunky body keeps the pinned 1.80 m / 0.55 m / 0.35 m envelope', () => {
  const rig = buildCharacter(PLAYER_PROFILE_BASE);
  rig.root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(rig.root);
  const width = box.max.x - box.min.x;
  const height = box.max.y - box.min.y;
  const depth = box.max.z - box.min.z;
  assert.ok(Math.abs(width - 0.55) < 0.02, `arm span ${width.toFixed(3)} m`);
  assert.ok(Math.abs(height - 1.8) < 0.02, `height ${height.toFixed(3)} m`);
  assert.ok(Math.abs(depth - 0.35) < 0.02, `depth ${depth.toFixed(3)} m`);
  assert.ok(Math.abs(box.min.y) < 0.02, 'the boots stay on the ground');
});

test('shoulders are one rounded mass, hands are mittens and boots are chunky', () => {
  const character = source('src/features/character.ts');
  assert.match(character, /a soft yoke across both shoulders/, 'a yoke joins the arms to the torso');
  assert.match(character, /a big mitten palm/, 'the palm is a mitten');
  assert.match(character, /builder\.sphere\(v\(sx, wristY - 0\.056/, 'the palm is rounded, not a flat bead');
  assert.match(character, /0\.176, 0\.056, 0\.300/, 'the soles are wide and long');
  assert.match(character, /0\.126 \* girth/, 'thighs are sturdy');
  assert.match(character, /0\.098 \* girth/, 'calves are sturdy');
});

/* ------------------------------------------------------------ §3 sea and horizon */

test('the sea reaches the sky dome so the horizon is water, not pale haze', () => {
  const ocean = source('src/features/ocean.ts');
  assert.match(ocean, /function ringOceanGeometry\(/, 'the sea is built as radial rings');
  assert.match(ocean, /ringOceanGeometry\(segments, 596,/, 'the outer ring sits inside the 600 m dome');
  assert.doesNotMatch(ocean, /PlaneGeometry\(620, 620/, 'the old 310 m-radius square is gone');
  assert.match(ocean, /uHaze: \{ value: new THREE\.Color\(0x7fa6b4\) \}/, 'distance cools into deeper water');
  assert.match(ocean, /uAmplitude: \{ value: options\.quality === 'low' \? 0\.85 : 1\.3 \}/, 'swells are taller');
  // The sky's lower hemisphere is sea-coloured, so nothing pale shows past the outer ring.
  const sky = source('src/features/sky.ts');
  assert.match(sky, /gradient\.addColorStop\(0\.66, '#3b7286'\)/, 'the dome below the waterline is sea');
  assert.match(sky, /gradient\.addColorStop\(1, '#123c50'\)/, 'and it deepens toward the bottom');
});

/* ------------------------------------------------------------ §4 HUD + travel */

test('zero-count resources are hidden and the readouts are backed', () => {
  const island = source('src/features/island.ts');
  assert.match(island, /RESOURCES\.filter\(resource=>\(work\(state\)\.resources\[resource\.id\]\?\?0\)>0\)/, 'empty resource chips are not rendered');
  assert.match(island, /game-title__name/, 'the title has its own backed name element');
  const css = source('src/styles/main.css');
  assert.match(css, /\.game-title\{background:#0d1d31c2/, 'the title sits on a plate');
  assert.match(css, /\.game-resource b\{font-size:14px\}/, 'counts are larger');
});

test('the proximity prompt stays clear of the character and the hotbar', () => {
  const css = source('src/styles/main.css');
  assert.match(css, /\.game-prompt\{left:max\(12px,env\(safe-area-inset-left\)\);top:calc\(max\(12px,env\(safe-area-inset-top\)\) \+ 44px\);bottom:auto/, 'the prompt moved to the top-left');
});

test('island travel shows a landscape card naming the destination', () => {
  const game = source('src/features/game3d.ts');
  assert.match(game, /const showIslandLoading=\(id:string\)=>\{/, 'there is a loading card builder');
  assert.match(game, /Sailing to/, 'the card names the trip');
  assert.match(game, /showIslandLoading\(id\);\n   if\(restart\)restart\(\);/, 'the card is shown before the rebuild');
  assert.match(game, /if\(!islandReady\)\{islandReady=true;window\.setTimeout\(hideIslandLoading,120\)\}/, 'the card clears once the new island has drawn');
  assert.match(game, /let islandLoadingPending = false;/, 'a restart keeps the card instead of tearing it down');
  const css = source('src/styles/main.css');
  assert.match(css, /\.game-loading\{position:fixed;inset:0;z-index:400/, 'the card covers the whole screen');
});

test('the game viewport is full-bleed, with no page strip down the edge', () => {
  const game = source('src/features/game3d.ts');
  assert.match(game, /document\.body\.classList\.add\('is-game-mode'\)/, 'the page enters game mode');
  assert.match(game, /document\.body\.classList\.remove\('is-game-mode'\)/, 'and leaves it');
  const css = source('src/styles/main.css');
  assert.match(css, /body\.is-game-mode\{padding:0!important/, 'page padding cannot leak into the game');
  assert.match(css, /width:100dvw;height:100dvh/, 'the game fills the dynamic viewport');
});

/* ------------------------------------------------------------ §5 camera + grass */

test('trunks are occluders and the spring arm lifts over them', () => {
  const game = source('src/features/game3d.ts');
  assert.match(game, /if\(kind==='tree'\)cameraBlockers\.push\(prop\);/, 'trees block the camera ray');
  assert.match(game, /const hitDistance=Math\.max\(0\.9,cameraHit\.distance-0\.45\);/, 'the arm shortens to the obstacle');
  assert.match(game, /cp\.y\+=Math\.max\(0,2\.4-hitDistance\)\*0\.85;/, 'and lifts over it instead of jamming');
  assert.match(game, /rig\.body\.visible=finalDistance>1\.5;/, 'an extreme close-up hides the body');
});

test('grass only grows where plants belong', () => {
  const game = source('src/features/game3d.ts');
  assert.match(game, /const grassCoverage=theme==='green'\?1:theme==='crystal'\?0\.6:theme==='snow'\?0\.28:0\.04;/, 'coverage is per theme');
  assert.match(game, /if\(unit\(i\*9\.13\+3\)>grassCoverage\)continue;/, 'lava and sand get almost none');
  assert.match(game, /if\(theme==='snow'\)grassTint\.lerp/, 'snow tufts are frost-tinted');
});
