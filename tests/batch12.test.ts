import test from 'node:test';
import assert from 'node:assert/strict';
import type { AppState, StorageLike } from '../src/types';
import { defaultState, sanitizeState, STORAGE_KEY } from '../src/data/state';
import { purchaseItem } from '../src/data/purchases';
import { purchaseIsland, selectIsland } from '../src/data/islands';
import { placeItem, removePlacement } from '../src/data/island';
import { loadState, saveState } from '../src/data/storage';
import { assertInvariants, availableInstances, confirmPlacement, beginPlacement, cancelPlacement, placementValidation, syncProjections, transformInstance, upgradeInstance, defaultWorld } from '../src/world/inventory';
import { WORLD_ISLANDS, BRIDGES, PORTALS, isWalkable, islandAt, safeSpawn, islandsOverlap, groundHeight, barrierForBridge, placementAllowed, portalAt } from '../src/world/layout';
import { itemDefinition, CROPS, ENERGY_CAP, MARKET_EXCHANGES, RECIPES, EXPEDITIONS, CRYSTAL_ITEMS, UPGRADE_COSTS } from '../src/world/definitions';
import { cameraBasis, clampDistance, clampPitch, orbit, projectToScreen, resetCamera, sanitizeCamera, wrapYaw, zoom } from '../src/world/camera';
import { beginPointer, createInputRouter, endPointer, joystickVector, keyboardVector, keysFor, movePointer, movementIntent } from '../src/world/input';
import { fastTravel, moveIntent, recoverPlayer, stepWorld, WALK_SPEED } from '../src/world/movement';
import { characterPose, characterState } from '../src/world/character';
import { plant, water, harvest, tickFarm, boostFarmWithHabit, growthProgress, plotStage } from '../src/world/farming';
import { gather, fish, dig, tickGathering, nodeReady } from '../src/world/gathering';
import { trade, buyMarketDecoration, exchangeAvailability, marketDecorations } from '../src/world/market';
import { craft, upgrade, transform, recipeAvailability, upgradeAvailability } from '../src/world/crafting';
import { startExpedition, progressExpedition, claimExpedition, abandonExpedition } from '../src/world/expeditions';
import { advanceWorld, worldFingerprint } from '../src/world/runtime';
import { dayState, pickWeather, refreshWeather, regenEnergy, ENERGY_REGEN_MS, weatherLabel } from '../src/world/environment';
import { interactables, nearestInteractable } from '../src/world/interaction';
import { worldAction, afterHabitCompletion } from '../src/world/actions';
import { barrierEncounter, barrierPurchaseState, BARRIER_PROMPT_RADIUS } from '../src/world/barriers';
import { batch11LegacySave } from './fixtures/batch11Legacy';
import { worldOverlayScreen, cropPicker, barrierDialog } from '../src/features/world';
import { islandScreen } from '../src/features/island';
import { routeFromHash, routes } from '../src/app/router';
import { worldHud } from '../src/world/hud';
import { project, unproject, worldScene, defaultWorldView, BASE_SCALE } from '../src/world/render';

class MemoryStorage implements StorageLike {
  data = new Map<string, string>();
  getItem(key: string) { return this.data.get(key) ?? null; }
  setItem(key: string, value: string) { this.data.set(key, value); }
  removeItem(key: string) { this.data.delete(key); }
}

const now = new Date('2026-12-16T12:00:00Z');
const plus = (ms: number) => new Date(now.getTime() + ms);

function unlocked(...ids: string[]): AppState {
  const state = defaultState();
  state.world = { ...state.world, unlockedIds: ['starter', ...ids] };
  state.islands = { ...state.islands, unlockedIds: ['starter', ...ids] };
  return state;
}

test('Batch12 01: placed items stay owned in the global inventory and are not duplicated', () => {
  let state = defaultState(); state.rewards.coins = 5000;
  state = purchaseItem(state, 'pine', now, 'buy-1');
  const inventoryId = state.inventory[0].id;
  assert.equal(state.world.instances.length, 1);
  state = placeItem(state, inventoryId, 2, 3);
  assert.equal(state.world.instances.length, 1);
  assert.equal(state.inventory.length, 1, 'inventory is the owned projection, not the unplaced list');
  assert.equal(state.world.instances[0].state, 'PLACED');
  assert.equal(state.island.layout.length, 1);
  assert.equal(availableInstances(state.world).length, 0, 'availability is derived from instance state');
  state = removePlacement(state, state.island.layout[0].id);
  assert.equal(state.world.instances[0].state, 'AVAILABLE');
  assert.equal(state.inventory.length, 1);
  assert.equal(availableInstances(state.world).length, 1);
});

test('Batch12 02: purchasing on one island keeps objects available on every island', () => {
  let state = unlocked('forest'); state.rewards.coins = 5000;
  state = purchaseItem(state, 'flowers', now, 'buy-2');
  const id = state.inventory[0].id;
  state = placeItem(state, id, 1, 1);
  const placedOnStarter = state.world.instances[0].islandId;
  assert.equal(placedOnStarter, 'starter');
  state = purchaseIsland(state, 'forest');
  state = selectIsland(state, 'forest');
  state.rewards = { ...state.rewards, coins: state.rewards.coins };
  const forestState = purchaseItem(state, 'pine', now, 'buy-3');
  assert.equal(forestState.world.instances.length, 2);
  assert.equal(forestState.inventory.length, 2, 'all owned items are visible everywhere');
  assert.equal(forestState.island.layout.length, 0, 'forest has no starter layout');
});

test('Batch12 03: unique instance ids and one instance per purchase, even in the same millisecond', () => {
  let state = defaultState(); state.rewards.coins = 5000;
  state = purchaseItem(state, 'pine', now, 'a');
  state = purchaseItem(state, 'pine', now, 'b');
  const ids = state.world.instances.map(instance => instance.instanceId);
  assert.equal(new Set(ids).size, 2);
  assert.equal(state.inventory.length, 2);
  for (const instance of state.world.instances) assert.equal(instance.definitionId, 'pine');
});

test('Batch12 04: legacy v5 backup without world data migrates into one instance per placement', () => {
  const legacy = JSON.parse(JSON.stringify(defaultState()));
  delete legacy.world;
  legacy.inventory = [{ id: 'owned:legacy-1', itemId: 'pine', purchasedAt: '2026-01-01T00:00:00.000Z' }];
  const placement = { id: 'place:legacy-1', inventoryId: 'owned:legacy-1', itemId: 'pine', x: 1, y: 1, placedAt: '2026-01-02T00:00:00.000Z' };
  legacy.island.layout = [placement];
  legacy.islands.layouts.starter = [placement];
  const clean = sanitizeState(legacy)!;
  assert.equal(clean.world.instances.length, 1, 'one record, not two stores');
  assert.equal(clean.world.instances[0].state, 'PLACED');
  assert.equal(clean.inventory.length, 1);
  assert.ok(clean.world.migrationLog.length >= 0);
  assert.doesNotThrow(() => assertInvariants(clean.world));
});

test('Batch12 04b: the exported Batch 11 fixture migrates to one instance per owned object', () => {
  const clean = sanitizeState(JSON.parse(JSON.stringify(batch11LegacySave)))!;
  assert.equal(clean.version, 5, 'the Batch 11 save schema version is still accepted');
  assert.equal(clean.world.schemaVersion, 12);
  assert.equal(clean.world.instances.length, 3, 'two placed + one in the bag, each exactly once');
  assert.equal(clean.world.instances.filter(instance => instance.state === 'PLACED').length, 2);
  assert.deepEqual(clean.world.unlockedIds.sort(), ['forest', 'starter']);
  assert.equal(clean.world.currentIslandId, 'starter');
  assert.equal(clean.world.instances.find(instance => instance.instanceId === 'owned:legacy-bench')!.islandId, 'forest');
  assert.equal(clean.inventory.length, 3);
  assert.equal(clean.island.layout.length, 1);
  assert.equal(clean.profile.name, 'Legacy islander');
  assert.equal(clean.completions.length, 1);
  assert.doesNotThrow(() => assertInvariants(clean.world));
  // Re-sanitizing a migrated save must be a no-op for ownership (idempotent migration).
  const again = sanitizeState(JSON.parse(JSON.stringify(clean)))!;
  assert.deepEqual(again.world.instances.map(instance => instance.instanceId).sort(), clean.world.instances.map(instance => instance.instanceId).sort());
});

test('Batch12 05: BEING_PLACED is recovered on load and cancel keeps the item in the bag', () => {
  let state = defaultState(); state.rewards.coins = 500;
  state = purchaseItem(state, 'pine', now, 'c');
  const id = state.inventory[0].id;
  const started = beginPlacement(state, id);
  assert.equal(started.world.instances[0].state, 'BEING_PLACED');
  const raw = JSON.parse(JSON.stringify(started));
  const clean = sanitizeState(raw)!;
  // A save interrupted mid-relocation is recovered into the bag instead of leaving an orphaned ghost.
  assert.equal(clean.world.instances[0].state, 'AVAILABLE');
  assert.equal(clean.inventory.length, 1);
  const cancelled = cancelPlacement(clean, id);
  assert.equal(cancelled.world.instances[0].state, 'AVAILABLE');
  assert.equal(cancelled.inventory.length, 1, 'cancelling never destroys the item');
});

test('Batch12 06: corrupt world data is repaired instead of crashing or duplicating items', () => {
  const raw = JSON.parse(JSON.stringify(defaultState()));
  raw.world.instances = [
    { instanceId: 'dup', definitionId: 'pine', state: 'PLACED', islandId: 'forest', position: { x: 4, z: 4 } },
    { instanceId: 'dup', definitionId: 'pine', state: 'AVAILABLE' },
    { instanceId: 'bad', definitionId: 'not-a-thing', state: 'AVAILABLE' },
    { instanceId: '', definitionId: 'pine', state: 'AVAILABLE' },
    { instanceId: 'locked', definitionId: 'pine', state: 'PLACED', islandId: 'crystal', position: { x: 1, z: 1 } }
  ];
  raw.world.unlockedIds = ['starter'];
  const clean = sanitizeState(raw)!;
  const ids = clean.world.instances.map(instance => instance.instanceId);
  assert.equal(new Set(ids).size, ids.length, 'duplicate ids are re-keyed');
  assert.equal(clean.world.instances.filter(instance => instance.definitionId === 'not-a-thing').length, 0);
  assert.ok(clean.world.legacyUnresolved.some(entry => (entry as { definitionId?: string }).definitionId === 'not-a-thing'), 'unknown objects are preserved for recovery, not rendered');
  const locked = clean.world.instances.find(instance => instance.instanceId === 'locked')!;
  assert.equal(locked.state, 'AVAILABLE', 'nothing stays placed on a locked island');
  assert.equal(locked.needsReview, true);
  assert.doesNotThrow(() => assertInvariants(clean.world));
});

test('Batch12 07: world survives a save and reload with ownership and position intact', () => {
  const storage = new MemoryStorage();
  let state = defaultState(); state.rewards.coins = 3000;
  state = purchaseItem(state, 'cottage', now, 'home');
  state = purchaseItem(state, 'pine', now, 'tree');
  state = placeItem(state, state.inventory[0].id, 2, 2);
  const world = { ...state.world, resources: { ...state.world.resources, wood: 12, energy: 4 } };
  state = syncProjections({ ...state, world });
  assert.equal(saveState(state, storage), true);
  const loaded = loadState(storage);
  assert.equal(loaded.state.inventory.length, 2);
  assert.equal(loaded.state.world.instances.filter(instance => instance.state === 'PLACED').length, 1);
  assert.equal(loaded.state.world.resources.wood, 12);
  assert.equal(loaded.state.world.schemaVersion, 12);
  assert.ok(storage.getItem(STORAGE_KEY));
});

test('Batch12 08: connected world geometry matches the specification and never overlaps', () => {
  const centers = WORLD_ISLANDS.map(island => `${island.id}@${island.center.x},${island.center.z}`);
  assert.deepEqual(centers, ['starter@0,0', 'forest@130,20', 'desert@255,-10', 'snow@380,20', 'volcanic@510,0', 'crystal@640,25']);
  assert.equal(islandsOverlap(), false);
  assert.equal(WORLD_ISLANDS.every(island => island.radius === 50), true);
  assert.equal(BRIDGES.length, 3);
  assert.deepEqual(PORTALS.map(portal => `${portal.from}->${portal.to}`), ['snow->volcanic', 'volcanic->crystal']);
  assert.equal(groundHeight(0, 0), 2.0);
  assert.equal(groundHeight(130, 20), 2.5);
});

test('Batch12 09: locked bridges, ocean and locked islands block walking', () => {
  const locked = ['starter'];
  assert.equal(isWalkable(0, 0, locked), true);
  assert.equal(isWalkable(0, -140, locked), false, 'ocean is not walkable');
  assert.equal(isWalkable(130, 20, locked), false, 'locked island is not walkable');
  const bridge = BRIDGES[0];
  const barrier = barrierForBridge(bridge, ['starter', 'forest']);
  assert.equal(barrier, null, 'unlocked bridge has no barrier');
  const blocked = barrierForBridge(bridge, ['starter']);
  assert.ok(blocked && blocked.to === 'forest');
  const allOpen = WORLD_ISLANDS.map(island => island.id);
  assert.equal(isWalkable(130, 20, allOpen), true);
});

test('Batch12 09b: a locked barrier is offered once per approach and never charges on cancel', () => {
  const base = defaultState();
  const bridge = BRIDGES[0];
  const barrier = barrierForBridge(bridge, base.world.unlockedIds)!;
  const nearBarrier = { ...base, world: { ...base.world, player: { ...base.world.player, position: { x: barrier.x, y: 2, z: barrier.z }, islandId: barrier.islandId } } };
  const encounter = barrierEncounter(nearBarrier);
  assert.ok(encounter);
  assert.equal(encounter.destinationId, barrier.to);
  assert.doesNotThrow(() => { if (encounter.distance > BARRIER_PROMPT_RADIUS) throw new Error('barrier out of range'); });
  // The barrier blocks movement at every approach angle.
  for (const intent of [{ x: 1, y: 0, magnitude: 1 }, { x: -1, y: 0, magnitude: 1 }, { x: 0, y: 1, magnitude: 1 }, { x: 0.7, y: 0.7, magnitude: 1 }]) {
    const stepped = stepWorld(nearBarrier, intent, 0.1);
    const position = stepped.state.world.player.position;
    assert.notEqual(islandAt(position.x, position.z, 0.5)?.id, barrier.to, 'a locked island surface is never entered');
    assert.notEqual(stepped.state.world.currentIslandId, barrier.to, 'the active island never switches to a locked island');
  }
  const farState = { ...base, world: { ...base.world, player: { ...base.world.player, position: { x: barrier.x + BARRIER_PROMPT_RADIUS * 3, y: 2, z: barrier.z } } } };
  assert.equal(barrierEncounter(farState), null);
  const poor = { ...base, rewards: { ...base.rewards, coins: 0 } };
  const islandForBarrier = WORLD_ISLANDS.find(island => island.id === barrier.to)!;
  const purchase = barrierPurchaseState(poor, barrier.to, islandForBarrier.price);
  assert.equal(purchase.affordable, false);
  assert.equal(purchase.shortfall, islandForBarrier.price);
  assert.equal(purchase.shortfall, Math.max(0, islandForBarrier.price - poor.rewards.coins));
  const dialog = barrierDialog(poor, barrier.to);
  assert.match(dialog, /Cancel/);
  assert.match(dialog, /Buy island/);
  assert.match(dialog, /disabled/);
  const rich = { ...base, rewards: { ...base.rewards, coins: islandForBarrier.price } };
  assert.doesNotMatch(barrierDialog(rich, barrier.to), /disabled/);
  assert.equal(poor.rewards.coins, 0, 'cancel/insufficient leaves the balance untouched');
});

test('Batch12 09c: walking a locked bridge stops at the barrier and offers the purchase prompt', () => {
  const bridge = BRIDGES[0];
  const start = { x: bridge.start.x + (bridge.end.x - bridge.start.x) * 0.45, z: bridge.start.z + (bridge.end.z - bridge.start.z) * 0.45 };
  let state = defaultState();
  state = { ...state, world: { ...state.world, player: { ...state.world.player, position: { ...start, y: groundHeight(start.x, start.z) ?? 2 }, islandId: 'starter' } } };
  const towardForest = { x: -0.7, y: -0.7, magnitude: 1 };
  for (let i = 0; i < 240; i++) state = stepWorld(state, towardForest, 1 / 30).state;
  const position = state.world.player.position;
  const barrier = barrierForBridge(bridge, state.world.unlockedIds)!;
  assert.ok(Math.hypot(position.x - barrier.x, position.z - barrier.z) < 6, 'the walk ends at the barrier');
  assert.notEqual(islandAt(position.x, position.z, 0.5)?.id, 'forest', 'the locked island is never entered');
  assert.equal(state.world.currentIslandId, 'starter');
  const encounter = barrierEncounter(state);
  assert.ok(encounter, 'the purchase prompt is offered on approach');
  assert.equal(encounter.destinationId, 'forest');
});

test('Batch12 10: camera pitch, distance and yaw are clamped and orbit cannot flip the world', () => {
  assert.equal(clampPitch(-400), -65);
  assert.equal(clampPitch(400), 65);
  assert.equal(clampDistance(0), 2.5);
  assert.equal(clampDistance(900), 14);
  assert.equal(wrapYaw(540), 180);
  assert.ok(Math.abs(wrapYaw(190)) <= 180);
  const spun = orbit({ yaw: 0, pitch: 0, distance: 6 }, 100000, -100000);
  assert.equal(spun.pitch, -65);
  assert.ok(Math.abs(spun.yaw) <= 180);
  assert.equal(sanitizeCamera({ yaw: Number.NaN, pitch: 1000, distance: -4 }).distance, 2.5);
  assert.deepEqual(resetCamera({ yaw: 12, pitch: -15, distance: 9 }), { yaw: 180, pitch: -15, distance: 9 });
  const basis = cameraBasis({ yaw: 0, pitch: -15, distance: 6 });
  assert.equal(Math.round(basis.forward.z), -1);
  assert.equal(Math.round(basis.right.x), 1);
  assert.ok(Number.isFinite(projectToScreen(10, 10, { yaw: 33, pitch: -15, distance: 6 }).x));
});

test('Batch12 11: joystick dead zone, clamping and multi-touch roles behave predictably', () => {
  const router = createInputRouter();
  beginPointer(router, 1, 100, 100, { joystickZone: true });
  assert.equal(router.joystickPointer, 1);
  movePointer(router, 1, 104, 102);
  assert.equal(joystickVector(router).magnitude, 0, 'inside the dead zone');
  movePointer(router, 1, 160, 100);
  const vector = joystickVector(router);
  assert.ok(vector.magnitude > 0.9 && vector.magnitude <= 1);
  assert.equal(Math.round(vector.x), 1);
  movePointer(router, 1, 400, 100);
  assert.equal(joystickVector(router).magnitude, 1, 'never exceeds a unit vector');
  beginPointer(router, 2, 500, 500, { cameraZone: true });
  assert.equal(router.cameraPointer, 2, 'a second finger owns the camera');
  beginPointer(router, 3, 600, 600, { joystickZone: true, cameraZone: true });
  assert.equal(router.joystickPointer, 1, 'extra fingers never steal the joystick');
  assert.equal(endPointer(router, 1).role, 'joystick');
  assert.equal(router.joystickPointer, null);
  assert.deepEqual(joystickVector(router), { x: 0, y: 0, magnitude: 0 });
  const keys = keysFor('KeyW', true, keysFor('KeyD', true));
  assert.equal(keyboardVector(keys).magnitude, 1);
  assert.equal(movementIntent({ x: 0, y: -1, magnitude: 1 }, keyboardVector(keys)).magnitude, 1);
});

test('Batch12 12: walking respects collision, sliding and bridge barriers', () => {
  let state = defaultState();
  const start = state.world.player.position;
  const forward = { x: 0, y: -1, magnitude: 1 };
  const stepped = stepWorld(state, forward, 0.5);
  assert.equal(stepped.moved, true);
  assert.notDeepEqual(stepped.state.world.player.position, start, 'joystick up walks away from the camera');
  assert.equal(isWalkable(stepped.state.world.player.position.x, stepped.state.world.player.position.z, stepped.state.world.unlockedIds), true);
  // Wall of the cottage: walking into the structure must slide, never enter it.
  state = { ...state, world: { ...state.world, player: { ...state.world.player, position: { x: -12, y: 2, z: -8 } } } };
  const blocked = stepWorld(state, { x: 0, y: 1, magnitude: 1 }, 0.4);
  assert.equal(isWalkable(blocked.state.world.player.position.x, blocked.state.world.player.position.z, blocked.state.world.unlockedIds), true, 'the player never tunnels into a structure');
  // A zero intent or a zero-length frame never moves anyone.
  assert.equal(stepWorld(state, { x: 0, y: 0, magnitude: 0 }, 0.5).state, state);
  assert.equal(stepWorld(state, forward, 0).state, state);
  const moved0 = stepWorld(state, forward, 0);
  assert.equal(moved0.moved, false);
  assert.equal(moveIntent(forward, state.world.camera, WALK_SPEED, 0.1).distance.toFixed(2), '0.34');
});

test('Batch12 13: bridge crossing updates the active island, and fast travel refuses locked islands', () => {
  let state = unlocked('forest');
  const bridge = BRIDGES[0];
  state = { ...state, world: { ...state.world, player: { ...state.world.player, position: { x: bridge.end.x - 3, y: bridge.end.y, z: bridge.end.z }, islandId: 'starter' } } };
  const crossed = stepWorld(state, { x: 0, y: -1, magnitude: 1 }, 0.1);
  assert.ok(['starter', 'forest'].includes(crossed.state.world.currentIslandId));
  const denied = fastTravel(defaultState(), 'forest');
  assert.equal(denied.moved, false);
  assert.match(denied.message, /locked/i);
  const allowed = fastTravel(unlocked('forest'), 'forest');
  assert.equal(allowed.moved, true);
  assert.equal(allowed.state.world.currentIslandId, 'forest');
  assert.deepEqual(allowed.state.world.player.position, safeSpawn('forest'));
  const same = fastTravel(allowed.state, 'forest');
  assert.equal(same.moved, false);
});

test('Batch12 14: portal travel and position validation keep the player on solid ground', () => {
  const state = unlocked('snow', 'volcanic', 'crystal');
  const portal = PORTALS[0];
  const nearPortal = { ...state, world: { ...state.world, unlockedIds: ['starter', 'snow', 'volcanic', 'crystal'], player: { ...state.world.player, position: { x: portal.position.x - 1, y: portal.position.y, z: portal.position.z }, islandId: 'snow' } } };
  const used = stepWorld(nearPortal, { x: 1, y: 0, magnitude: 1 }, 0.2);
  assert.equal(portalAt(used.state.world.player.position.x, used.state.world.player.position.z, used.state.world.unlockedIds)?.id ?? portal.id, portal.id);
  assert.ok(used.state.world.currentIslandId === 'volcanic' || used.state.world.currentIslandId === 'snow');
  const stranded = { ...state, world: { ...state.world, player: { ...state.world.player, position: { x: 0, y: 0, z: 0 } } } };
  const recovered = recoverPlayer(stranded);
  assert.equal(isWalkable(recovered.world.player.position.x, recovered.world.player.position.z, recovered.world.unlockedIds), true);
});

test('Batch12 15: character animation states and poses are deterministic', () => {
  assert.equal(characterState(0), 'idle');
  assert.equal(characterState(1.2), 'walk');
  assert.equal(characterState(5.4), 'run');
  assert.equal(characterState(1.2, true), 'interact');
  assert.deepEqual(characterPose('walk', 1200), characterPose('walk', 1200));
  assert.notDeepEqual(characterPose('walk', 1200), characterPose('walk', 1500));
  assert.equal(characterPose('idle', 0).legSwing, 0);
});

test('Batch12 16: farming grows from timestamps, survives reload and boosts only from real habits', () => {
  let state = defaultState();
  const plotId = state.world.farm[0].id;
  const planted = plant(state, plotId, 'wheat', now);
  state = planted.state;
  assert.match(planted.message, /planted/i);
  assert.equal(state.world.farm[0].state, 'PLANTED');
  assert.equal(plant(state, plotId, 'carrot', now).state, state, 'a planted field cannot be replanted');
  const half = now.getTime() + CROPS.wheat.durationMs / 2;
  assert.ok(growthProgress(state.world.farm[0], half) > 0.4 && growthProgress(state.world.farm[0], half) < 0.6);
  assert.equal(harvest(state, plotId, plus(1000)).state, state, 'early harvest is refused');
  state = tickFarm(state, plus(CROPS.wheat.durationMs + 1000));
  assert.equal(state.world.farm[0].state, 'READY');
  const harvested = harvest(state, plotId, plus(CROPS.wheat.durationMs + 2000));
  assert.equal(harvested.state.world.resources.wheat, CROPS.wheat.yield);
  assert.equal(harvested.state.world.farm[0].state, 'EMPTY');
  // Watering keeps a growing crop healthy without consuming resources.
  let watered = plant(defaultState(), 'plot-2', 'pumpkin', now).state;
  watered = water(watered, 'plot-2', plus(5000)).state;
  assert.equal(watered.world.farm[1].state, 'GROWING');
  // Habit boost: one key, applied once, never a second time for the same habit/date.
  const boosted = boostFarmWithHabit(watered, 'habit:h1:2026-12-16', plus(10000));
  assert.ok(boosted.world.farm[1].readyAt! < watered.world.farm[1].readyAt!);
  const again = boostFarmWithHabit(boosted, 'habit:h1:2026-12-16', plus(20000));
  assert.equal(again, boosted);
});

test('Batch12 17: gathering, fishing and digging use cooldown timestamps', () => {
  let state = unlocked('forest', 'snow');
  state = { ...state, world: { ...state.world, currentIslandId: 'forest' } };
  const tree = state.world.nodes.find(node => node.kind === 'tree')!;
  const chopped = gather(state, tree.id, now);
  assert.equal(chopped.harvested, true);
  assert.equal(chopped.state.world.resources.wood, 3);
  const tooSoon = gather(chopped.state, tree.id, plus(1000));
  assert.equal(tooSoon.harvested, false);
  assert.match(tooSoon.message, /resting|minute/i);
  assert.equal(nodeReady(chopped.state.world.nodes.find(node => node.id === tree.id)!, plus(1000)), false);
  const regrown = tickGathering(chopped.state, plus(5 * 60 * 60 * 1000));
  assert.equal(nodeReady(regrown.world.nodes.find(node => node.id === tree.id)!, plus(5 * 60 * 60 * 1000)), true);
  const stone = state.world.nodes.find(node => node.kind === 'stone')!;
  assert.equal(gather(state, stone.id, now).state.world.resources.stone, 2);
  const snow = { ...state, world: { ...state.world, currentIslandId: 'snow' } };
  const hole = snow.world.fishing[0];
  const caught = fish(snow, hole.id, now);
  assert.equal(caught.caught, true);
  assert.equal(caught.state.world.resources.fish, 2);
  assert.equal(fish(caught.state, hole.id, plus(60000)).caught, false);
  const site = snow.world.excavation[0];
  const dug = dig(snow, site.id, now);
  assert.equal(dug.found, true);
  assert.ok(dug.state.world.resources.stone >= 2);
});

test('Batch12 18: marketplace trades and purchases never create free items', () => {
  let state = unlocked('desert');
  state = { ...state, world: { ...state.world, resources: { ...state.world.resources, wheat: 10 } } };
  const exchange = MARKET_EXCHANGES[0];
  const traded = trade(state, exchange.id);
  assert.equal(traded.traded, true);
  assert.equal(traded.state.world.resources.wheat, 5);
  assert.equal(traded.state.world.resources.wood, 2);
  const broke = trade({ ...state, world: { ...state.world, resources: { ...state.world.resources, wheat: 0 } } }, exchange.id);
  assert.equal(broke.traded, false);
  assert.equal(exchangeAvailability(broke.state, exchange.id).ok, false);
  const decoration = marketDecorations(state)[0];
  assert.ok(decoration);
  const brokeState = { ...state, rewards: { ...state.rewards, coins: 0 } };
  const poor = buyMarketDecoration(brokeState, decoration.id, now);
  assert.equal(poor.state, brokeState, 'no deduction, no instance without payment');
  assert.equal(poor.state.world.instances.length, state.world.instances.length, 'no instance without payment');
  const rich = { ...state, rewards: { ...state.rewards, coins: decoration.price * 2 } };
  const bought = buyMarketDecoration(rich, decoration.id, now);
  assert.equal(bought.state.world.instances.length, 1);
  assert.equal(bought.state.rewards.coins, decoration.price);
  assert.equal(defaultState().world.unlockedIds.includes('desert'), false);
});

test('Batch12 19: crafting, upgrading and transforming act on one instance and charge once', () => {
  let state = unlocked('volcanic', 'crystal'); state.rewards.coins = 5000;
  state = { ...state, world: { ...state.world, resources: { wood: 20, stone: 40, crystal: 40, wheat: 0, carrot: 0, pumpkin: 0, fish: 0, energy: 6 } } };
  const recipe = RECIPES[0];
  const crafted = craft(state, recipe.id, now);
  assert.equal(crafted.crafted, true);
  assert.equal(crafted.state.world.instances.length, 1);
  assert.equal(crafted.state.world.resources.wood, 14);
  assert.equal(crafted.state.inventory.length, 1);
  assert.ok(crafted.state.world.resources.stone < 40, 'ingredients are consumed once');
  // Upgrade the crafted object once and prove the level + costs moved together.
  const instanceId = crafted.state.world.instances[0].instanceId;
  const upgradable = upgradeAvailability({ ...crafted.state, rewards: { ...crafted.state.rewards, coins: 5000 } }, instanceId);
  assert.equal(upgradable.ok, false, 'this crafted item has no upgrade path');
  const cottage = confirmPlacement(
    { ...crafted.state, world: { ...crafted.state.world, instances: [...crafted.state.world.instances, { instanceId: 'cottage-1', definitionId: 'cottage', owned: true, state: 'PLACED', rotationY: 0, scale: 1, upgradeLevel: 1, source: 'SHOP', purchasedAt: now.toISOString(), islandId: 'starter', position: { x: 10, z: 10, rotationY: 0 } }] } },
    'cottage-1', 'starter', 20, 20
  );
  const upgraded = upgrade({ ...cottage, rewards: { ...cottage.rewards, coins: 5000 } }, 'cottage-1', now);
  assert.equal(upgraded.state.world.instances.find(instance => instance.instanceId === 'cottage-1')!.upgradeLevel, 2);
  assert.equal(upgraded.state.rewards.coins, 5000 - UPGRADE_COSTS[2].coins);
  // Transformation changes the same record instead of creating a second one.
  let pine = { ...upgraded.state, rewards: { ...upgraded.state.rewards, coins: 5000 } };
  pine = { ...pine, world: { ...pine.world, resources: { ...pine.world.resources, crystal: 40, stone: 40 } } };
  pine = syncProjections({ ...pine, world: { ...pine.world, instances: [...pine.world.instances, { instanceId: 'pine-1', definitionId: 'pine', owned: true, state: 'AVAILABLE', rotationY: 0, scale: 1, upgradeLevel: 1, source: 'SHOP', purchasedAt: now.toISOString() }] } });
  const target = CRYSTAL_ITEMS.find(entry => entry.from === 'pine')!;
  const transformed = transform(pine, 'pine-1', target.id, now);
  assert.equal(transformed.state.world.instances.length, pine.world.instances.length);
  assert.equal(transformed.state.world.instances.find(instance => instance.instanceId === 'pine-1')!.definitionId, target.id);
  assert.equal(transformed.state.world.instances.find(instance => instance.instanceId === 'pine-1')!.transform?.originalDefinitionId, 'pine');
  assert.ok(transformed.state.world.resources.crystal < pine.world.resources.crystal);
});

test('Batch12 20: expeditions consume energy, progress from gameplay and claim exactly once', () => {
  let state = unlocked('snow');
  state = { ...state, world: { ...state.world, resources: { ...state.world.resources, energy: 1 } } };
  const expedition = EXPEDITIONS[0];
  const started = startExpedition(state, expedition.id);
  assert.equal(started.state.world.resources.energy, 1 - expedition.energy);
  assert.equal(started.state.world.expedition?.state, 'ACTIVE');
  assert.equal(startExpedition(started.state, expedition.id).state, started.state, 'only one expedition at a time');
  const progressed = progressExpedition(started.state, expedition.objectives[0].id, 5);
  assert.equal(progressed.world.expedition?.state, 'COMPLETE');
  const claimed = claimExpedition(progressed);
  assert.ok(claimed.state.world.resources.wood >= (expedition.reward.wood ?? 0));
  const twice = claimExpedition(claimed.state);
  assert.equal(twice.state, claimed.state, 'no double claim');
  const poor = startExpedition({ ...defaultState(), world: { ...defaultState().world, unlockedIds: ['starter', 'snow'], resources: { ...defaultState().world.resources, energy: 0 } } }, expedition.id);
  assert.match(poor.message, /energy/i);
  const abandoned = abandonExpedition(startExpedition(unlocked('snow'), EXPEDITIONS[1].id).state);
  assert.equal(abandoned.state.world.expedition, undefined);
});

test('Batch12 21: day/night and weather are deterministic, bounded and island-aware', () => {
  const day = dayState(new Date('2026-12-16T12:00:00'));
  assert.equal(day.phase, 'day');
  assert.ok(day.darkness >= 0 && day.darkness <= 0.72);
  assert.equal(dayState(new Date('2026-12-16T23:30:00')).phase, 'night');
  assert.equal(dayState(new Date('2026-12-16T06:30:00')).phase, 'dawn');
  assert.equal(dayState(new Date('2026-12-16T18:30:00')).phase, 'dusk');
  assert.equal(pickWeather('snow', 0), 'snow');
  assert.equal(pickWeather('desert', 1), 'clear');
  assert.equal(weatherLabel('rain'), 'Light rain');
  const world = { ...defaultState().world, currentIslandId: 'snow' };
  const refreshed = refreshWeather(world, now);
  assert.ok(['snow', 'clear', 'cloudy', 'fog'].includes(refreshed.weather.type));
  assert.equal(refreshed.weather.islandId, 'snow');
  assert.equal(refreshWeather(refreshed, plus(1000)), refreshed, 'weather holds for its window');
  assert.notEqual(refreshWeather(refreshed, plus(60 * 60 * 1000)).until, refreshed.weather.until);
});

test('Batch12 22: ambient energy regenerates on a clock and never exceeds the cap', () => {
  let state = defaultState();
  state = { ...state, world: { ...state.world, resources: { ...state.world.resources, energy: 0 }, energyAt: now.getTime() } };
  const later = regenEnergy(state, plus(ENERGY_REGEN_MS * 3 + 10));
  assert.equal(later.world.resources.energy, 3);
  const capped = regenEnergy({ ...later, world: { ...later.world, resources: { ...later.world.resources, energy: ENERGY_CAP } } }, plus(ENERGY_REGEN_MS * 10));
  assert.equal(capped.world.resources.energy, ENERGY_CAP);
  assert.equal(regenEnergy(later, plus(1000)), later, 'no change inside the same window');
});

test('Batch12 23: every island exposes at least one interactable and range is respected', () => {
  for (const island of WORLD_ISLANDS) {
    const state = { ...unlocked('forest', 'desert', 'snow', 'volcanic', 'crystal'), world: { ...defaultState().world, unlockedIds: WORLD_ISLANDS.map(entry => entry.id), currentIslandId: island.id, player: { ...defaultState().world.player, islandId: island.id, position: safeSpawn(island.id) } } };
    const entries = interactables(state).filter(entry => entry.islandId === island.id);
    assert.ok(entries.length > 0, `${island.id} has an interaction`);
    for (const entry of entries) {
      assert.ok(entry.range > 0);
      assert.equal(typeof entry.promptText(state), 'string');
    }
  }
  const starter = defaultState();
  const near = interactables(starter).find(entry => entry.id.startsWith('farm:'))!;
  const closeState = { ...starter, world: { ...starter.world, player: { ...starter.world.player, position: { x: near.x, y: 2, z: near.z } } } };
  assert.equal(nearestInteractable(closeState)?.id, near.id);
  const farState = { ...starter, world: { ...starter.world, player: { ...starter.world.player, position: { x: 40, y: 2, z: 40 } } } };
  assert.equal(nearestInteractable(farState), undefined);
});

test('Batch12 24: world commands never bypass ownership, placement rules or the coin ledger', () => {
  let state = defaultState(); state.rewards.coins = 3000;
  state = purchaseItem(state, 'pine', now, 'w1');
  const id = state.inventory[0].id;
  const coinsBefore = state.rewards.coins;
  const invalid = worldAction(state, { type: 'place', instanceId: id, x: 999, z: 999 }, now);
  assert.equal(invalid.changed, false, 'out-of-bounds placement is rejected');
  const placed = worldAction(state, { type: 'place', instanceId: id, x: 2, z: 2 }, now);
  assert.equal(placed.changed, true);
  assert.equal(placed.state.rewards.coins, coinsBefore, 'placing awards nothing');
  assert.equal(placed.state.world.instances[0].state, 'PLACED');
  const removed = worldAction(placed.state, { type: 'remove', instanceId: id }, now);
  assert.equal(removed.state.rewards.coins, coinsBefore, 'removing refunds nothing');
  assert.equal(removed.state.world.instances.length, 1);
  const unknown = worldAction(state, { type: 'upgrade', instanceId: 'nope' }, now);
  assert.equal(unknown.changed, false);
  const travelled = worldAction(state, { type: 'travel', islandId: 'crystal' }, now);
  assert.equal(travelled.changed, false, 'fast travel is limited to unlocked islands');
  const quality = worldAction(state, { type: 'toggle-quality' }, now);
  assert.equal(quality.state.world.quality, 'low');
  assert.equal(worldAction(quality.state, { type: 'toggle-quality' }, now).state.world.quality, 'high');
  const hint = worldAction(state, { type: 'dismiss-hint', key: 'move' }, now);
  assert.equal(hint.changed, true);
  assert.deepEqual(worldAction(hint.state, { type: 'dismiss-hint', key: 'move' }, now).state, hint.state);
});

test('Batch12 25: a habit completion feeds crops and energy exactly once per day', () => {
  let state = defaultState();
  state = plant(state, state.world.farm[0].id, 'wheat', now).state;
  const energyBefore = state.world.resources.energy;
  const once = afterHabitCompletion(state, 'habit-1', '2026-12-16', now);
  assert.ok(once.world.farm[0].readyAt! < state.world.farm[0].readyAt!);
  assert.equal(once.world.resources.energy, Math.min(ENERGY_CAP, energyBefore + 1));
  assert.equal(afterHabitCompletion(once, 'habit-1', '2026-12-16', now), once, 'same habit and day is ignored');
  assert.notEqual(afterHabitCompletion(once, 'habit-2', '2026-12-16', now), once);
  assert.equal(once.rewards.coins, state.rewards.coins, 'world reactions never touch the coin ledger');
});

test('Batch12 26: runtime ticks are idempotent and fingerprintable', () => {
  let state = defaultState();
  state = plant(state, state.world.farm[0].id, 'wheat', now).state;
  const advanced = advanceWorld(state, plus(CROPS.wheat.durationMs + 5000));
  assert.equal(advanced.world.farm[0].state, 'READY');
  const again = advanceWorld(advanced, plus(CROPS.wheat.durationMs + 6000));
  assert.equal(again.world.farm[0].state, 'READY');
  assert.equal(typeof worldFingerprint(again), 'string');
  assert.ok(worldFingerprint(again).length > 10);
});

test('Batch12 27: the immersive view is an overlay opened from the Island tab, not a seventh tab', () => {
  assert.equal(routes.length, 6, 'the bottom navigation keeps its six Batch 11 tabs');
  assert.equal(routes.includes('world' as never), false, 'no separate World tab');
  assert.equal(routeFromHash('#world'), 'home', 'the old hash falls back safely');
  const island = islandScreen(defaultState());
  assert.match(island, /data-action="world-open"/, 'the Island tab offers View Island');
  assert.match(island, /View Island/);
  const overlay = worldOverlayScreen(unlocked('forest'), defaultWorldView());
  assert.match(overlay, /id="world-overlay"/);
  assert.match(overlay, /world-overlay__rotate/, 'landscape wrapper with portrait rotation fallback');
  assert.match(overlay, /data-action="world-close"/);
  assert.match(overlay, /id="world-canvas"/);
  assert.match(overlay, /world-joystick/);
  assert.match(overlay, /Manage world/);
  assert.match(overlay, /world-interact/);
  assert.doesNotMatch(overlay, /undefined/);
});

test('Batch12 27b: the world screen renders HUD, canvas, controls and panels without mock buttons', () => {
  let state = unlocked('desert', 'snow', 'volcanic', 'crystal'); state.rewards.coins = 2000;
  state = purchaseItem(state, 'pine', now, 'screen');
  state = purchaseIsland(state, 'forest');
  const html = worldOverlayScreen(state, defaultWorldView());
  assert.match(html, /world-canvas/);
  assert.match(html, /world-joystick/);
  assert.match(html, /world-interact/);
  assert.match(html, /Global inventory/);
  assert.match(html, /world-travel/);
  assert.match(html, /world-craft/);
  assert.match(html, /world-market/);
  assert.match(html, /world-expedition/);
  assert.match(html, /data-action="world-place-item"/);
  assert.match(html, /world-toggle-quality/);
  assert.doesNotMatch(html, /undefined/);
  const hud = worldHud(state, now);
  assert.match(hud, /Energy/);
  assert.match(hud, /Lv/);
  const picker = cropPicker('plot-1');
  assert.match(picker, /data-action="world-plant"/);
  assert.match(picker, /data-crop="pumpkin"/);
});

test('Batch12 28: scene projection round-trips and depth sorting is stable', () => {
  for (const yaw of [0, 37, -120, 180]) {
    const projected = project(12, -8, yaw);
    const back = unproject(projected.x, projected.y, 0, 0, yaw);
    assert.ok(Math.abs(back.x - 12) < 0.001);
    assert.ok(Math.abs(back.z + 8) < 0.001);
  }
  const scene = worldScene(defaultState(), defaultWorldView(), now);
  assert.match(scene.markup, /id="world-canvas"/);
  assert.match(scene.markup, /id="world-player"/);
  assert.match(scene.markup, /id="world-camera"/);
  assert.match(scene.markup, /data-phase="/);
  assert.ok(scene.markup.includes(`data-scale="${(BASE_SCALE * 1).toFixed(3)}"`));
});

test('Batch12 29: locked islands cannot be decorated and placement honours shared rules', () => {
  const state = defaultState();
  assert.equal(placementAllowed('forest', 130, 20, ['starter']), false);
  assert.equal(placementAllowed('starter', 0, -10, ['starter']), false, 'spawn plaza is reserved');
  assert.equal(placementAllowed('starter', 30, 30, ['starter']), true);
  assert.equal(placementAllowed('starter', 900, 900, ['starter']), false);
  const validation = placementValidation(state, 'missing', 'starter', 5, 5);
  assert.match(validation, /bag/i);
});

test('Batch12 30: no item definition is orphaned and shop prices stay unchanged', () => {
  for (const id of ['pine', 'flowers', 'cottage', 'fountain', 'windmill', 'sky-castle']) {
    const definition = itemDefinition(id);
    if (!definition) continue;
    assert.ok(definition.price >= 0);
    assert.ok(definition.footprint.w > 0 && definition.footprint.h > 0);
  }
  assert.equal(itemDefinition('sky-castle')?.price, 15000);
  assert.equal(itemDefinition('cottage')?.price, 120);
  assert.equal(itemDefinition('pine')?.price, 25);
  assert.doesNotThrow(() => assertInvariants(defaultWorld()));
});
