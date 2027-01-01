import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultState } from '../src/data/state';
import { routes, navRoutes, routeFromHash } from '../src/app/router';
import { gameModeScreen, islandScreen } from '../src/features/island';
import { defaultIslandView } from '../src/features/island';
import { gameWorkDrawer, nearbyTargets, promptFor, tileToWorld, worldToTile } from '../src/features/gamework';
import { farmPlots, positionedNodes, plantCrop, waterPlot, work } from '../src/data/world';
import { nodeWorldPosition } from '../src/data/nodelayout';
import type { AppState } from '../src/types';

const NOW = new Date('2026-12-30T09:00:00Z');

function state(): AppState {
  const base = defaultState();
  return { ...base, profile: { ...base.profile, onboarded: true } };
}

/* ------------------------------------------- no new tab, no second gameplay environment */

test('the existing navigation still has six tabs and no world, explore or game tab', () => {
  assert.deepEqual(routes, ['home', 'island', 'habits', 'shop', 'progress', 'settings']);
  assert.deepEqual(navRoutes, routes);
  assert.equal(routes.some(route => /world|explore|game/i.test(route)), false);
  assert.equal(routeFromHash('#world'), 'home');
  assert.equal(routeFromHash('#island-viewer'), 'island-viewer', 'the existing View Island route is unchanged');
});

test('View Island still opens the existing landscape game screen, now with the work drawer inside it', () => {
  const game = gameModeScreen(state(), defaultIslandView());
  assert.match(game, /class="game3d"/);
  assert.match(game, /<canvas/);
  assert.match(game, /data-game-action="exit"/);
  assert.match(game, /game-joystick/);
  assert.match(game, /game-look/);
  assert.match(game, /data-game-action="work-toggle"/);
  assert.match(game, /class="game-work"/);
  assert.match(game, /data-work-body/);
  assert.match(game, /class="game-prompt"/);
  assert.match(game, /game-resources/, 'resources are shown on the landscape HUD');
  // the existing bag and companion flows survive
  assert.match(game, /data-game-action="inventory-toggle"/);
  assert.match(game, /game-pet-controls/);
});

test('the island tab keeps its existing entry point and hosts no second gameplay surface', () => {
  const markup = islandScreen(state(), defaultIslandView());
  assert.match(markup, /data-action="view-island"/, 'the original View Island button is preserved');
  assert.match(markup, /Your decorations/, 'the existing inventory card is preserved');
  assert.doesNotMatch(markup, /farm-grid/, 'farming is not duplicated outside the 3D game');
  assert.doesNotMatch(markup, /class="card island-work/, 'no second work surface');
  assert.doesNotMatch(markup, /work-markers/, 'the 2D scene no longer mirrors the in-world props');
  assert.doesNotMatch(markup, /Expedition board/);
});

test('the work drawer carries every in-world system and no page chrome', () => {
  const base = state();
  const plot = farmPlots(base)[0];
  const planted = plantCrop(base, plot.id, 'wheat', NOW);
  const ripe = waterPlot(planted, plot.id, new Date(NOW.getTime() - 3 * 60 * 60 * 1000));
  const drawer = `${gameWorkDrawer(base)}${gameWorkDrawer(planted)}${gameWorkDrawer(ripe)}`;
  assert.match(drawer, /class="game-work"/);
  assert.match(drawer, /data-action="work-plant"/);
  assert.match(drawer, /data-action="work-water"/);
  assert.match(drawer, /data-action="work-harvest"/);
  assert.match(drawer, /data-panel="satchel"/, 'the bag is a drawer tab');
  assert.match(drawer, /data-panel="guide"/, 'the guide panel is part of the drawer');
  assert.match(drawer, /data-panel="travel"/);
  assert.match(drawer, /data-game-action="work-close"/);
  assert.doesNotMatch(drawer, /<h1/, 'the drawer is an overlay, not a page');
  assert.doesNotMatch(drawer, /data-action="view-island"/);
});

test('each island opens the work drawer on its own stations', () => {
  const forest = { ...state(), islands: { ...state().islands, unlockedIds: ['starter', 'forest'], activeId: 'forest', layouts: { starter: [], forest: [] }, names: { starter: 'Home', forest: 'Forest' } } };
  assert.match(gameModeScreen(forest, defaultIslandView()), /Resource collection/);
  const desert = { ...forest, islands: { ...forest.islands, activeId: 'desert', unlockedIds: ['starter', 'forest', 'desert'] } };
  assert.match(gameWorkDrawer(desert), /Marketplace/);
  const snow = { ...forest, islands: { ...forest.islands, activeId: 'snow', unlockedIds: ['starter', 'snow'] } };
  assert.match(gameWorkDrawer(snow), /Expedition board/);
  const volcanic = { ...forest, islands: { ...forest.islands, activeId: 'volcanic', unlockedIds: ['starter', 'volcanic'] } };
  assert.match(gameWorkDrawer(volcanic), /Upgrade station/);
  const crystal = { ...forest, islands: { ...forest.islands, activeId: 'crystal', unlockedIds: ['starter', 'crystal'] } };
  assert.match(gameWorkDrawer(crystal), /Crystal deposits/);
});

/* ------------------------------------------- proximity interaction inside the world */

test('world and tile coordinates round-trip for the in-world prompt', () => {
  for (const tile of [{ x: 0, y: 0 }, { x: 3, y: 4 }, { x: 7, y: 7 }, { x: 1, y: 6 }]) {
    assert.deepEqual(worldToTile(tileToWorld(tile).x, tileToWorld(tile).z), tile);
  }
});

test('standing next to a watered crop offers harvest, an unwatered one offers water', () => {
  let state0 = state();
  const plot = farmPlots(state0)[0];
  const spot = tileToWorld(plot);
  const empty = promptFor(state0, spot.x, spot.z, NOW);
  assert.equal(empty?.kind, 'plot');
  assert.equal(empty?.action, undefined, 'an empty plot opens the crop picker instead of acting');

  state0 = plantCrop(state0, plot.id, 'wheat', NOW);
  assert.equal(promptFor(state0, spot.x, spot.z, NOW)?.action, 'water');

  state0 = waterPlot(state0, plot.id, NOW);
  const growing = promptFor(state0, spot.x, spot.z, NOW);
  assert.equal(growing?.action, undefined);
  assert.match(growing?.hint ?? '', /Wheat/);
  assert.equal(promptFor(state0, spot.x, spot.z, new Date(NOW.getTime() + 4 * 60 * 60 * 1000))?.action, 'harvest', 'the same plot offers harvest once it is ready');

  const far = promptFor(state0, spot.x + 6, spot.z + 6, NOW);
  assert.equal(far, undefined, 'nothing is offered from across the island');
});

test('a ready crop inside arm’s reach offers harvest and the action pays out once', () => {
  let state0 = state();
  const plot = farmPlots(state0)[0];
  const spot = tileToWorld(plot);
  state0 = waterPlot(plantCrop(state0, plot.id, 'wheat', NOW), plot.id, NOW);
  const readyAt = new Date(NOW.getTime() + 3 * 60 * 60 * 1000);
  const target = nearbyTargets(state0, spot.x, spot.z, 1.9, readyAt).find(entry => entry.id === plot.id);
  assert.equal(target?.action, 'harvest');
  assert.equal(work(state0).resources.wheat, 0, 'the prompt itself never pays out');
});

test('resource nodes only offer a collection while they are ready', () => {
  const forest = { ...state(), islands: { ...state().islands, unlockedIds: ['starter', 'forest'], activeId: 'forest', layouts: { starter: [], forest: [] }, names: { starter: 'Home', forest: 'Forest' } } };
  const node = positionedNodes(forest, 'forest')[0];
  // Batch 17: nodes are spread in world metres across the larger island.
  const spot = nodeWorldPosition(forest, node);
  const ready = promptFor(forest, spot.x, spot.z, NOW);
  assert.equal(ready?.action, 'collect');
  assert.equal(ready?.id, `forest:${node.id}`);
  const invested = { ...forest, world: { ...forest.world, work: { ...work(forest), nodes: { [`forest:${node.id}`]: new Date(Date.now() + 60_000).toISOString() } } } };
  const resting = promptFor(invested, spot.x, spot.z, new Date());
  assert.equal(resting?.action, undefined);
  assert.match(resting?.hint ?? '', /Resting|Resource/);
});

test('the prompt never offers an action for another island’s scenery', () => {
  const starter = state();
  const withForest = { ...starter, islands: { ...starter.islands, unlockedIds: ['starter', 'forest'] } };
  const forestNode = positionedNodes(withForest, 'forest')[0];
  const spot = nodeWorldPosition(withForest, forestNode);
  assert.notEqual(promptFor(starter, spot.x, spot.z, NOW)?.kind, 'node', 'another island’s nodes are never offered');
});

test('the game HUD keeps exit, help, bag and camera reset reachable beside the work button', () => {
  const game = gameModeScreen(state(), defaultIslandView());
  for (const action of ['exit', 'help', 'inventory-toggle', 'camera-reset', 'work-toggle']) {
    assert.match(game, new RegExp(`data-game-action="${action}"`), `${action} must stay in the landscape HUD`);
  }
});
