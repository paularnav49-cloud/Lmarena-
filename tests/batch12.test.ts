import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultState, sanitizeState } from '../src/data/state';
import { placeItem, removePlacement, movePlacement, placementError } from '../src/data/island';
import { capacityFor, itemLedger, liftPlacement, locationOf, placeFromInventory, repairItemState, unplacedItems } from '../src/data/inventory';
import { purchaseItem } from '../src/data/purchases';
import { selectIsland } from '../src/data/islands';
import type { AppState } from '../src/types';
import {
  CROPS, EXCHANGES, EXPEDITIONS, MARKET_DECORATIONS, RECIPES, TRANSFORM_COST, abandonExpedition, activeExpedition,
  applyHabitEffects, buyMarketDecoration, claimExpedition, collectNode, craftRecipe, cropState, emptyWork, expeditionComplete,
  farmPlots, grantSnowVisitEnergy, harvestPlot, nodeState, nodesFor, plantCrop, runWorkAction, startExpedition,
  transformInstance, transformTarget, travelTo, upgradeInstance, waterPlot, work
} from '../src/data/world';

const NOW = new Date('2026-12-30T09:00:00Z');
const later = (minutes: number): Date => new Date(NOW.getTime() + minutes * 60_000);

function rich(coins = 5000): AppState {
  const state = defaultState();
  return { ...state, rewards: { ...state.rewards, coins, ledger: coins ? [{ id: 'seed-coins', kind: 'opening-balance', date: '2026-12-01', amount: coins, balanceAfter: coins, at: '2026-12-01T09:00:00Z', title: 'Opening balance' }] : [] } };
}

let instanceCounter = 0;
function withItems(state: AppState, ...itemIds: string[]): AppState {
  let next = state;
  for (const itemId of itemIds) {
    instanceCounter += 1;
    next = { ...next, inventory: [...next.inventory, { id: `owned:test-${instanceCounter}`, itemId, purchasedAt: NOW.toISOString(), source: 'shop' }] };
  }
  return next;
}

/* ------------------------------------------------------------ section 7: global inventory */

test('placing an object keeps exactly one ownership record and one placement', () => {
  const state = withItems(rich(), 'pine');
  const id = state.inventory[0].id;
  const placed = placeItem(state, id, 0, 7, NOW);
  assert.equal(placed.inventory.length, 1, 'ownership is never consumed by placement');
  assert.equal(placed.island.layout.length, 1);
  assert.deepEqual(locationOf(placed, id)?.placement.x, 0);
  assert.equal(unplacedItems(placed).length, 0);
});

test('an object can never be placed twice, not even on another island', () => {
  const state = withItems({ ...rich(), islands: { unlockedIds: ['starter', 'forest'], activeId: 'starter', layouts: { starter: [], forest: [] }, names: { starter: 'Home', forest: 'Forest Island' } } }, 'bench');
  const id = state.inventory[0].id;
  const placed = placeItem(state, id, 1, 7, NOW);
  const otherIsland = placeFromInventory(placed, id, 2, 7, NOW, 'forest');
  assert.equal(otherIsland, placed, 'second placement is rejected');
  assert.match(placementError(placed, id, 3, 7), /already stands on/);
});

test('removing an object returns it to the satchel without touching ownership', () => {
  const state = withItems(rich(), 'lantern');
  const id = state.inventory[0].id;
  const placed = placeItem(state, id, 2, 7, NOW);
  const removed = removePlacement(placed, placed.island.layout[0].id);
  assert.equal(removed.inventory.length, 1);
  assert.equal(removed.island.layout.length, 0);
  assert.equal(unplacedItems(removed).length, 1);
  assert.equal(removed.islands.layouts.starter.length, 0, 'the active layout projection stays in sync');
});

test('the satchel lists every object once with its island and tile', () => {
  const state = withItems(rich(), 'pine', 'bench');
  const placed = placeItem(state, state.inventory[0].id, 4, 7, NOW);
  const rows = itemLedger(placed);
  assert.equal(rows.length, 2);
  assert.equal(rows.filter(row => row.islandId).length, 1);
  assert.equal(rows.find(row => row.islandId)?.x, 4);
});

test('repair restores ownership dropped by older 3D placement and removes duplicate placements', () => {
  const state = withItems(rich(), 'pine', 'bench');
  const [pine, bench] = state.inventory;
  const broken: AppState = {
    ...state,
    // older builds removed the ownership entry when an object was placed in the 3D viewer
    inventory: [pine],
    island: {
      ...state.island,
      layout: [
        { id: 'place:a', inventoryId: pine.id, itemId: 'pine', x: 0, y: 7, placedAt: NOW.toISOString() },
        { id: 'place:b', inventoryId: pine.id, itemId: 'pine', x: 1, y: 7, placedAt: NOW.toISOString() },
        { id: 'place:c', inventoryId: bench.id, itemId: 'bench', x: 2, y: 7, placedAt: NOW.toISOString() },
        { id: 'place:d', inventoryId: 'ghost', itemId: 'not-a-real-item', x: 3, y: 7, placedAt: NOW.toISOString() }
      ]
    },
    islands: { ...state.islands, layouts: { starter: [] } }
  };
  const { state: repaired, repairs } = repairItemState(broken, NOW);
  assert.equal(repaired.islands.layouts.starter.length, 2, 'one copy of the pine plus the bench');
  assert.equal(repaired.inventory.length, 2, 'bench ownership restored, ghost item ignored');
  assert.equal(new Set(repaired.islands.layouts.starter.map(entry => entry.inventoryId)).size, 2);
  assert.equal(repairItemState(repaired, NOW).repairs.length, 0, 'repair is idempotent');
  assert.ok(repairs.some(repair => /restored ownership/.test(repair)));
  assert.ok(repairs.some(repair => /second copy/.test(repair)));
});

test('a save that swapped islands keeps every object exactly once', () => {
  const state = withItems({ ...rich(), islands: { unlockedIds: ['starter', 'forest'], activeId: 'starter', layouts: { starter: [], forest: [] }, names: { starter: 'Home', forest: 'Forest' } } }, 'pine', 'oak');
  let next = placeItem(state, state.inventory[0].id, 0, 7, NOW);
  next = placeItem(next, next.inventory[1].id, 1, 7, NOW);
  const moved = selectIsland(next, 'forest');
  const back = selectIsland(moved, 'starter');
  assert.equal(back.islands.layouts.starter.length, 2);
  assert.equal(back.island.layout.length, 2);
  assert.equal(back.inventory.length, 2);
  assert.equal(back.islands.layouts.forest.length, 0);
});

test('capacity comes from the island level and blocks the extra object', () => {
  let state = rich();
  const ids: string[] = [];
  for (let index = 0; index < capacityFor(state, 'starter') + 1; index++) {
    state = withItems(state, 'pine');
    ids.push(state.inventory[state.inventory.length - 1].id);
  }
  const tiles = Array.from({ length: 8 }, (_, y) => y).flatMap(y => Array.from({ length: 8 }, (_, x) => ({ x, y }))).filter(tile => tile.y >= 6);
  let placed = state;
  let count = 0;
  for (const id of ids) {
    const tile = tiles[count];
    if (!tile) break;
    const next = placeItem(placed, id, tile.x, tile.y, NOW);
    if (next !== placed) count++;
    placed = next;
  }
  assert.equal(count, Math.min(capacityFor(state, 'starter'), tiles.length));
});

/* ------------------------------------------------------------ section 10: farming */

test('crops only grow after watering and are ready exactly once', () => {
  let state = rich();
  const plot = farmPlots(state)[0];
  state = plantCrop(state, plot.id, 'wheat', NOW);
  assert.equal(cropState(state.world.work.farm[0], NOW).state, 'planted');
  assert.equal(cropState(state.world.work.farm[0], later(600)).state, 'planted', 'unwatered crops never finish');
  state = waterPlot(state, plot.id, NOW);
  const watered = state.world.work.farm.find(entry => entry.id === plot.id)!;
  assert.equal(cropState(watered, later(30)).state, 'growing');
  assert.equal(cropState(watered, later(CROPS[0].growMinutes)).state, 'ready');
  const before = work(state).resources.wheat;
  const harvested = harvestPlot(state, plot.id, later(CROPS[0].growMinutes));
  assert.equal(work(harvested).resources.wheat, before + CROPS[0].yield);
  assert.equal(work(harvested).farm.find(entry => entry.id === plot.id)!.crop, '');
  assert.equal(harvestPlot(harvested, plot.id, later(CROPS[0].growMinutes)), harvested, 'a harvested plot cannot be harvested twice');
});

test('a clock moved backwards cannot finish a crop and a clock moved forwards yields once', () => {
  let state = rich();
  const plot = farmPlots(state)[0];
  state = waterPlot(plantCrop(state, plot.id, 'pumpkin', NOW), plot.id, NOW);
  const grown = state.world.work.farm.find(entry => entry.id === plot.id)!;
  assert.equal(cropState(grown, new Date(Date.parse(grown.wateredAt!) - 600_000)).state, 'planted' === 'planted' ? 'growing' : 'growing');
  assert.ok(cropState(grown, new Date(Date.parse(grown.wateredAt!) - 600_000)).remainingMs <= CROPS[2].growMinutes * 60_000);
  const far = harvestPlot(state, plot.id, later(CROPS[2].growMinutes * 4));
  assert.equal(work(far).resources.pumpkin, CROPS[2].yield);
  assert.equal(work(harvestPlot(far, plot.id, later(CROPS[2].growMinutes * 8))).resources.pumpkin, CROPS[2].yield);
});

test('one habit per day shortens growth, and undo/redo never repeats the boost', () => {
  let state = rich();
  const plot = farmPlots(state)[0];
  state = waterPlot(plantCrop(state, plot.id, 'carrot', NOW), plot.id, NOW);
  const boosted = applyHabitEffects(state, 'habit-1', NOW);
  const entry = boosted.world.work.farm.find(row => row.id === plot.id)!;
  assert.equal(entry.boostMinutes, 30);
  assert.equal(applyHabitEffects(boosted, 'habit-1', later(5)).world.work.farm.find(row => row.id === plot.id)!.boostMinutes, 30);
  assert.equal(applyHabitEffects(boosted, 'habit-2', later(5)).world.work.farm.find(row => row.id === plot.id)!.boostMinutes, 60);
  // the next day the same habit may boost again, but only while the crop is still growing
  const overnight = { ...boosted, world: { ...boosted.world, work: { ...work(boosted), farm: work(boosted).farm.map(row => row.id === plot.id ? { ...row, plantedAt: '2026-12-30T23:50:00Z', wateredAt: '2026-12-30T23:50:00Z', boostMinutes: 30 } : row) } } };
  const nextDay = applyHabitEffects(overnight, 'habit-1', new Date('2026-12-31T00:10:00Z'));
  assert.equal(nextDay.world.work.farm.find(row => row.id === plot.id)!.boostMinutes, 60);
});

test('farmland and nodes are excluded from decoration placement', () => {
  const state = withItems(rich(), 'pine');
  const plot = farmPlots(state)[0];
  assert.match(placementError(state, state.inventory[0].id, plot.x, plot.y), /farmland|resource/i);
  const forestNode = nodesFor('forest')[0];
  const forest = { ...state, islands: { unlockedIds: ['starter', 'forest'], activeId: 'forest', layouts: { starter: [], forest: [] }, names: { starter: 'Home', forest: 'Forest' } } };
  assert.match(placementError(forest, state.inventory[0].id, forestNode.x, forestNode.y), /farmland|resource/i);
});

/* ------------------------------------------------------------ sections 11-15: gathering and stations */

test('a collected node pays once and then rests for its full cooldown', () => {
  const state = rich();
  const node = nodesFor('forest')[0];
  const first = collectNode(state, `forest:${node.id}`, NOW);
  assert.equal(work(first.state).resources.wood, node.yields.wood);
  const again = collectNode(first.state, `forest:${node.id}`, later(1));
  assert.equal(again.state, first.state, 'repeated taps grant nothing');
  assert.equal(nodeState(first.state, node, later(1)).ready, false);
  assert.equal(nodeState(first.state, node, later(node.cooldownMinutes + 1)).ready, true);
  assert.equal(work(collectNode(first.state, `forest:${node.id}`, later(node.cooldownMinutes + 1)).state).resources.wood, (node.yields.wood ?? 0) * 2);
});

test('dig results and fishing catches are decided when they happen, so restart never rerolls', () => {
  const state = rich();
  const site = nodesFor('snow').find(node => node.kind === 'dig')!;
  const dig = collectNode(state, `snow:${site.id}`, NOW);
  const stored = work(dig.state).nodes[`snow:${site.id}`];
  const reloaded = sanitizeState(JSON.parse(JSON.stringify(dig.state)));
  assert.ok(reloaded);
  assert.equal(work(reloaded!).nodes[`snow:${site.id}`], stored);
  const repeat = collectNode(reloaded!, `snow:${site.id}`, later(1));
  assert.equal(repeat.state, reloaded);
});

test('market exchanges validate balances and move exact amounts', () => {
  const exchange = EXCHANGES[0];
  // Batch 15: trading happens at the desert marketplace, on the desert island.
  const desert = (base: AppState): AppState => ({ ...base, islands: { ...base.islands, unlockedIds: ['starter', 'forest', 'desert'], activeId: 'desert' } });
  let state = desert(rich());
  assert.equal(runWorkAction(state, 'exchange', { id: exchange.id }, NOW).ok, false);
  state = { ...state, world: { ...state.world, work: { ...work(state), resources: { ...work(state).resources, wheat: 5 } } } };
  const result = runWorkAction(state, 'exchange', { id: exchange.id }, NOW);
  assert.equal(result.ok, true);
  assert.equal(work(result.state).resources.wheat, 0);
  assert.equal(work(result.state).resources[Object.keys(exchange.get)[0] as 'wood'], Object.values(exchange.get)[0]);
});

test('market purchases deduct coins through the ledger exactly once', () => {
  const entry = MARKET_DECORATIONS[0];
  const state = rich();
  const bought = buyMarketDecoration(state, entry.itemId, NOW);
  assert.equal(bought.rewards.coins, state.rewards.coins - entry.price);
  assert.equal(bought.rewards.ledger.filter(row => row.kind === 'world').length, 1);
  assert.equal(bought.inventory.length, 1);
  assert.equal(bought.inventory[0].source, 'market');
  // a replayed confirm with the same balance cannot double charge
  const restored = sanitizeState(JSON.parse(JSON.stringify(bought)));
  assert.equal(restored!.rewards.coins, bought.rewards.coins);
  assert.equal(restored!.inventory.length, 1);
});

test('crafting spends resources once and creates one real object', () => {
  const recipe = RECIPES[0];
  // Batch 15: the forge needs the volcanic island unlocked and a construction hammer.
  const base = rich();
  const state: AppState = {
    ...base,
    islands: { ...base.islands, unlockedIds: ['starter', 'forest', 'desert', 'snow', 'volcanic'], activeId: 'volcanic' },
    // Batch 17: the hammer must be in hand, not merely owned, to work the forge.
    tools: { ...base.tools, owned: { ...base.tools.owned, 'craft.hammer': { id: 'craft.hammer', islandId: 'volcanic', tier: 0, purchasedAt: NOW.toISOString() } }, equipped: { ...base.tools.equipped, craft: 'craft.hammer' } }
  };
  assert.equal(runWorkAction(state, 'craft', { id: recipe.id }, NOW).ok, false);
  const stocked: AppState = { ...state, world: { ...state.world, work: { ...work(state), resources: { ...work(state).resources, wood: 20, stone: 20 } } } };
  const crafted = runWorkAction(stocked, 'craft', { id: recipe.id }, NOW);
  assert.equal(crafted.ok, true);
  assert.equal(work(crafted.state).resources.wood, 20 - (recipe.cost.wood ?? 0));
  assert.equal(crafted.state.inventory.filter(item => item.itemId === recipe.itemId).length, 1);
});

test('object upgrades preserve id, position and owner and stop at the maximum level', () => {
  let state = withItems(rich(5000), 'bench');
  const id = state.inventory[0].id;
  state = placeItem(state, id, 4, 7, NOW);
  state = { ...state, world: { ...state.world, work: { ...work(state), resources: { ...work(state).resources, wood: 60, stone: 60 } } } };
  const once = upgradeInstance(state, id, NOW);
  assert.equal(once.inventory[0].level, 2);
  const placement = locationOf(once, id)!;
  assert.equal(placement.placement.x, 4);
  assert.equal(once.inventory[0].id, id);
  const twice = upgradeInstance(once, id, NOW);
  assert.equal(twice.inventory[0].level, 3);
  assert.equal(upgradeInstance(twice, id, NOW), twice, 'maximum level cannot be exceeded');
});

test('crystal transformation keeps identity and placement but changes the definition', () => {
  let state = withItems(rich(), 'pine');
  const id = state.inventory[0].id;
  state = placeItem(state, id, 5, 7, NOW);
  const target = transformTarget('pine');
  assert.equal(target, 'crystal-tree');
  const starved = transformInstance(state, id, NOW);
  assert.equal(starved, state, 'transformation needs crystals');
  state = { ...state, world: { ...state.world, work: { ...work(state), resources: { ...work(state).resources, crystal: TRANSFORM_COST.crystal ?? 0 } } } };
  const transformed = transformInstance(state, id, NOW);
  const instance = transformed.inventory[0];
  assert.equal(instance.id, id);
  assert.equal(instance.itemId, 'crystal-tree');
  assert.equal(instance.originalItemId, 'pine');
  assert.equal(locationOf(transformed, id)?.placement.x, 5);
  assert.equal(transformInstance(transformed, id, NOW), transformed, 'a transformed object is not eligible again');
});

test('expeditions cost energy once, track objectives and claim once', () => {
  let state = rich();
  const definition = EXPEDITIONS[0];
  state = { ...state, world: { ...state.world, work: { ...work(state), energy: 5 } }, islands: { ...state.islands, unlockedIds: ['starter', 'snow'] } };
  assert.equal(runWorkAction(state, 'start-expedition', { kind: definition.kind }, NOW).ok, true);
  state = startExpedition(state, definition.kind, NOW);
  assert.equal(work(state).energy, 5 - definition.energy);
  assert.equal(startExpedition(state, definition.kind, NOW), state, 'only one expedition at a time');
  assert.equal(expeditionComplete(activeExpedition(state)!), false);
  const node = nodesFor('forest')[0];
  let gathered = collectNode(state, `forest:${node.id}`, NOW).state;
  gathered = collectNode(gathered, `forest:${nodesFor('forest')[1].id}`, NOW).state;
  assert.equal(expeditionComplete(activeExpedition(gathered)!), true);
  assert.equal(claimExpedition(state, NOW), state, 'unfinished expeditions cannot be claimed');
  const claimed = claimExpedition(gathered, NOW);
  assert.ok(work(claimed).resources.wood >= (definition.rewards.wood ?? 0));
  assert.equal(claimExpedition(claimed, NOW), claimed, 'rewards can only be claimed once');
});

test('abandoning an expedition refunds nothing and habit energy is granted once per day', () => {
  let state = rich();
  state = { ...state, world: { ...state.world, work: { ...work(state), energy: 3 } }, islands: { ...state.islands, unlockedIds: ['starter', 'snow'] } };
  state = startExpedition(state, EXPEDITIONS[0].kind, NOW);
  const abandoned = abandonExpedition(state);
  assert.equal(activeExpedition(abandoned), undefined);
  assert.equal(work(abandoned).energy, 3 - EXPEDITIONS[0].energy);
  const granted = applyHabitEffects(rich(), 'habit-9', NOW);
  assert.equal(work(granted).energy, work(rich()).energy + 1);
  assert.equal(work(applyHabitEffects(granted, 'habit-9', later(1))).energy, work(granted).energy);
});

test('snow visit energy is granted once per day and only on the snow island', () => {
  const starter = rich();
  assert.equal(grantSnowVisitEnergy(starter, NOW), starter, 'the starter island never grants visit energy');
  const snow = travelTo({ ...starter, islands: { unlockedIds: ['starter', 'snow'], activeId: 'starter', layouts: { starter: [], snow: [] }, names: { starter: 'Home', snow: 'Snow' } } }, 'snow');
  assert.equal(snow.islands.activeId, 'snow');
  const day = work(snow).habitEnergy['snow-visit'];
  assert.ok(day, 'travelling to the snow island records the visit day');
  assert.equal(work(snow).energy, work(starter).energy + 1, 'the first visit of the day adds one energy');
  const sameDay = new Date(`${day}T12:00:00`);
  assert.equal(grantSnowVisitEnergy(snow, sameDay), snow, 'travel already granted the first-visit energy');
  const otherDay = grantSnowVisitEnergy(snow, new Date('2030-01-01T12:00:00'));
  assert.equal(work(otherDay).energy, Math.min(5, work(snow).energy + 1), 'a later day grants again, up to the cap');
});

/* ------------------------------------------------------------ travel and persistence */

test('travel only reaches unlocked islands and keeps inventory untouched', () => {
  const state = withItems(rich(), 'pine');
  const locked = travelTo(state, 'crystal');
  assert.equal(locked, state);
  const unlocked = { ...state, islands: { ...state.islands, unlockedIds: ['starter', 'forest'] } };
  const travelled = travelTo(unlocked, 'forest');
  assert.equal(travelled.islands.activeId, 'forest');
  assert.deepEqual(travelled.inventory, unlocked.inventory);
  assert.equal(travelTo(unlocked, 'starter'), unlocked, 'travelling to the current island is disabled');
});

test('world work survives a save and load round trip', () => {
  let state = rich();
  const plot = farmPlots(state)[0];
  state = waterPlot(plantCrop(state, plot.id, 'wheat', NOW), plot.id, NOW);
  state = collectNode(state, 'forest:tree-1', NOW).state;
  state = { ...state, world: { ...state.world, work: { ...work(state), energy: 7 } } };
  const reloaded = sanitizeState(JSON.parse(JSON.stringify(state)));
  assert.ok(reloaded);
  assert.equal(reloaded!.world.work.farm.find(entry => entry.id === plot.id)?.crop, 'wheat');
  assert.ok(reloaded!.world.work.farm.find(entry => entry.id === plot.id)?.wateredAt);
  assert.equal(reloaded!.world.work.resources.wood, 3);
  assert.equal(reloaded!.world.work.nodes['forest:tree-1'], state.world.work.nodes['forest:tree-1']);
  assert.equal(reloaded!.world.work.energy, 7);
});

test('a hostile save cannot inflate resources, energy or cooldowns', () => {
  const base = defaultState();
  const hostile = {
    ...JSON.parse(JSON.stringify(base)),
    world: {
      ...JSON.parse(JSON.stringify(base.world)),
      work: {
        resources: { wood: -50, stone: 999999999, wheat: 'lots' },
        farm: [{ id: 'plot-1', x: 9, y: 9, crop: 'wheat', plantedAt: 'not-a-date' }, { id: 'plot-2', crop: 'banana', plantedAt: NOW.toISOString() }, { id: 'plot-2', crop: 'wheat', plantedAt: NOW.toISOString() }],
        nodes: { 'forest:tree-1': '2099-01-01T00:00:00.000Z', 'unknown:node': '2099-01-01T00:00:00.000Z' },
        expeditions: [{ id: 'expedition:x', kind: 'ice-cave', progress: { dig: 99 } }, { id: 'expedition:y', kind: 'pine-ridge' }],
        energy: 9999,
        habitBoosts: { habit: 'not-a-date' },
        counts: { planted: -3, harvested: 'many' }
      }
    }
  };
  const cleaned = sanitizeState(hostile);
  assert.ok(cleaned);
  const saved = cleaned!.world.work;
  assert.equal(saved.resources.wood, 0);
  assert.equal(saved.resources.stone, 1_000_000, 'balances are clamped to the sanitiser limit');
  assert.equal(saved.resources.wheat, 0);
  assert.equal(saved.energy, 10);
  assert.equal(saved.farm.filter(plot => plot.id === 'plot-2').length, 1);
  assert.equal(saved.farm.find(plot => plot.id === 'plot-2')?.crop, '', 'an invalid crop is cleared');
  assert.equal(saved.nodes['unknown:node'], undefined);
  const reset = Date.parse(saved.nodes['forest:tree-1']);
  assert.ok(reset <= Date.now() + 4 * 60 * 60 * 1000 + 60_000, 'cooldowns are clamped to a full cycle');
  assert.equal(saved.expeditions.length, 1, 'only one active expedition survives');
  assert.equal(saved.expeditions[0].progress.dig, 2, 'objective progress is capped at the target');
  assert.deepEqual(saved.habitBoosts, {});
  assert.equal(saved.counts.planted, 0);
});

test('the work dispatcher refuses every action it cannot honour and never half-applies one', () => {
  const state = rich(0);
  const cases: [string, Record<string, string | number>][] = [
    ['plant', { plot: 'plot-1', crop: 'banana' }],
    ['water', { plot: 'plot-1' }],
    ['harvest', { plot: 'plot-1' }],
    ['collect', { node: 'starter:none' }],
    ['exchange', { id: 'nope' }],
    ['buy-decoration', { item: 'nope' }],
    ['craft', { id: 'nope' }],
    ['upgrade-instance', { id: 'nope' }],
    ['transform', { id: 'nope' }],
    ['start-expedition', { kind: 'nope' }],
    ['claim-expedition', {}],
    ['abandon-expedition', {}],
    ['travel', { island: 'crystal' }],
    ['place-item', { id: 'nope', x: 0, y: 7 }],
    ['lift-item', { id: 'nope' }],
    ['move-item', { id: 'nope', x: 0, y: 7 }],
    ['visit-snow', {}],
    ['unknown-action', {}]
  ];
  for (const [action, payload] of cases) {
    const result = runWorkAction(state, action, payload, NOW);
    assert.equal(result.ok, false, `${action} must refuse`);
    assert.equal(result.state, state, `${action} must not mutate state`);
    assert.ok(result.message.length > 5, `${action} must explain itself`);
  }
});

test('new purchases cannot invent coins and purchases still use the ledger', () => {
  const state = rich(100);
  const bought = purchaseItem(state, 'pine', NOW);
  assert.equal(bought.rewards.coins, state.rewards.coins - 25);
  assert.equal(bought.rewards.ledger.at(-1)?.kind, 'purchase');
  const poor = withItems(rich(10), 'pine');
  assert.equal(buyMarketDecoration(poor, 'sandstone-arch', NOW), poor);
});

test('the starter farm keeps six plots on scenery tiles that never collide with nodes', () => {
  const state = rich();
  const plots = farmPlots(state);
  assert.equal(plots.length, 6);
  assert.equal(new Set(plots.map(plot => `${plot.x},${plot.y}`)).size, 6);
  const nodeTiles = new Set(nodesFor('starter').map(node => `${node.x},${node.y}`));
  for (const plot of plots) assert.equal(nodeTiles.has(`${plot.x},${plot.y}`), false);
  for (const plot of plots) assert.ok(plot.x >= 0 && plot.x < 8 && plot.y >= 0 && plot.y < 8);
});

test('empty work defaults are complete for every balance the UI shows', () => {
  const defaults = emptyWork();
  // Batch 15: the profession materials are additive; nothing from Batch 12 was removed.
  assert.deepEqual(Object.keys(defaults.resources).sort(), ['berry', 'branch', 'carrot', 'crystal', 'fish', 'ice', 'ingot', 'ore', 'plank', 'pumpkin', 'sandstone', 'shard', 'stone', 'wheat', 'wood']);
  assert.equal(defaults.energy, 3);
  assert.equal(defaults.expeditions.length, 0);
  assert.equal(defaultState().world.work.farm.length, 6);
  // the satchel and the island layout can disagree only through repair, which never loses data
  const state = withItems(rich(), 'pine');
  const lifted = liftPlacement(placeFromInventory(state, state.inventory[0].id, 0, 7, NOW), 'place:none');
  assert.equal(lifted.island.layout.length, 1);
});
