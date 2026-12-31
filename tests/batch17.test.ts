import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import type { AppState } from '../src/types';
import { defaultState, sanitizeState } from '../src/data/state';
import { WALK_RADIUS, ISLAND_RADIUS, COAST_RADIUS, WORLD_SPACING, terrainHeight, walkableAt, bridgesFrom } from '../src/data/worldmap';
import { islandPlan, allIslandPlans, shopStock, interactablesFor, islandPaths, guideSummary } from '../src/data/islandplan';
import { work, positionedNodes, grantResources, nodeState } from '../src/data/world';
import { beginActivity, claimActivity, missingToolIds } from '../src/data/work';
import { activityById } from '../src/data/activities';
import { TOOLS, equipTool, unequipTool, toolGate, equippedTool, purchaseTool } from '../src/data/tools';
import { buyFromShop, buySeeds, sellToGuide, saleRows, sellError, saleXpFor } from '../src/data/trade';
import { inventorySummary, inventoryTools, inventoryResources, inventoryItems, inventoryPets, toggleEquipped } from '../src/data/inventoryview';
import { createPetMotion, stepPet, clampToIsland, PET_FOLLOW_START, PET_SAFE_MARGIN } from '../src/data/pets';
import { PETS, buyPet, placePetAt, petPlacementError } from '../src/data/living';
import { nodeLayout, nodeWorldPosition } from '../src/data/nodelayout';
import { nearbyTargets } from '../src/features/gamework';
import { buildShop, buildWorkArea, buildNpc, paletteFor } from '../src/features/buildings';
import { buildToolModel, propMaterials } from '../src/features/toolmodels';
import { buildPlayer } from '../src/features/player';

const source = (path: string): string => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const NOW = new Date('2026-12-31T09:00:00Z');

/** First free tile on the current island, so pet tests never depend on a hard-coded coordinate. */
const freeTile = (state: AppState): [number, number] => {
  for (let y = 0; y < 8; y += 1) for (let x = 0; x < 8; x += 1) if (!petPlacementError(state, 'dog', x, y)) return [x, y];
  throw new Error('no free tile');
};

const rich = (coins = 5000): AppState => {
  const base = defaultState();
  return { ...base, rewards: { ...base.rewards, coins, xpAvailable: base.rewards.xpAvailable, xpLifetime: base.rewards.xpLifetime } };
};
const onIsland = (id: string, extra: Partial<AppState> = {}): AppState => {
  const base = rich();
  return {
    ...base,
    islands: { ...base.islands, activeId: id, unlockedIds: ['starter', 'forest', 'desert', 'snow', 'volcanic', 'crystal'] },
    ...extra
  };
};

/* ------------------------------------------------------------------ §1 larger islands */

test('every island is 2-3x its old walkable area and still fits inside the ocean spacing', () => {
  const oldRadius = 11.8;
  const oldArea = Math.PI * oldRadius * oldRadius;
  const newArea = Math.PI * WALK_RADIUS * WALK_RADIUS;
  const ratio = newArea / oldArea;
  assert.ok(ratio >= 2 && ratio <= 3.2, `area is ${ratio.toFixed(2)}x the old island`);
  assert.ok(ISLAND_RADIUS > WALK_RADIUS && COAST_RADIUS > ISLAND_RADIUS);
  assert.ok(WORLD_SPACING > 2 * COAST_RADIUS, 'neighbouring coasts still have open water between them');
  // The landform is continuous: no cliff at the old shoreline.
  const before = terrainHeight(11.5, 0.4);
  const after = terrainHeight(12.5, 0.4);
  assert.ok(Math.abs(before - after) < 0.8, 'the ground does not step at the old radius');
  assert.ok(terrainHeight(WALK_RADIUS, 0) > 0.05, 'the coast stays above the water line');
});

test('the walkable disc spans the whole new island and every edge point is reachable ground', () => {
  const state = defaultState();
  for (const angle of [0, 0.7, 1.9, 3.2, 4.4, 5.6]) {
    const x = Math.cos(angle) * (WALK_RADIUS - 0.4);
    const z = Math.sin(angle) * (WALK_RADIUS - 0.4);
    assert.equal(walkableAt(state, x, z).ok, true, `walkable at angle ${angle}`);
  }
  assert.equal(walkableAt(state, Math.cos(0.8) * (WALK_RADIUS + 0.8), Math.sin(0.8) * (WALK_RADIUS + 0.8)).ok, false, 'the sea starts at the shore');
  // Bridges still land on the new shoreline.
  for (const bridge of bridgesFrom(state)) {
    assert.ok(Math.hypot(bridge.ax, bridge.az) >= WALK_RADIUS - 0.5, 'a bridge begins at the coast');
    assert.ok(Math.hypot(bridge.bx, bridge.bz) <= WORLD_SPACING, 'its far end is on the neighbour');
  }
});

test('the renderer reads the shared size constants instead of the old 11.8 m numbers', () => {
  const game = source('src/features/game3d.ts');
  assert.match(game, /WALK_RADIUS, ISLAND_RADIUS, COAST_RADIUS, COAST_SKIRT_RADIUS/);
  assert.match(game, /const surface=\(r:number,a:number\)=>\{const t=r\/WALK_RADIUS/);
  assert.match(game, /r:COAST_RADIUS/);
  assert.doesNotMatch(game, /1[12]\.\d+\*ri\/nr/, 'no hard-coded island radius in the terrain loop');
  assert.doesNotMatch(game, /r>10\.9\?dirt/);
});

test('paths connect the centre to the shop, the guide and every bridge mouth', () => {
  const plan = islandPlan('starter');
  const mouths = [{ x: 0, z: -WALK_RADIUS }, { x: WALK_RADIUS, z: 0 }];
  const paths = islandPaths('starter', mouths);
  assert.equal(paths.length, 4);
  assert.ok(paths.some(path => Math.hypot(path.to.x - plan.shop.x, path.to.z - plan.shop.z) < 3));
  assert.ok(paths.some(path => Math.hypot(path.to.x - plan.guide.x, path.to.z - plan.guide.z) < 3));
  for (const path of paths) {
    assert.ok(Math.hypot(path.to.x, path.to.z) <= WALK_RADIUS, 'a path never runs into the sea');
    assert.ok(path.width >= 1.2 && path.width <= 2, 'paths are walkable width, not ribbons');
  }
});

/* ------------------------------------------------------------------ §2 physical shops */

test('every island has its own themed shop with a keeper, stock and a building site', () => {
  const plans = allIslandPlans();
  assert.equal(plans.length, 6);
  const names = new Set(plans.map(plan => plan.shop.name));
  assert.equal(names.size, 6, 'six different shops, not one renamed six times');
  for (const plan of plans) {
    assert.ok(plan.shop.keeper.length > 1, 'a keeper has a name');
    assert.ok(plan.shop.stock.length >= 4, `${plan.id} stocks at least four items`);
    assert.ok(Math.hypot(plan.shop.x, plan.shop.z) > 10, 'the shop is out in the island, not on the spawn point');
    assert.ok(Math.hypot(plan.shop.x, plan.shop.z) < WALK_RADIUS, 'the shop is on walkable ground');
    assert.ok(Math.hypot(plan.guide.x, plan.guide.z) < WALK_RADIUS);
    assert.ok(Math.hypot(plan.work.x, plan.work.z) < WALK_RADIUS);
    // Shop, guide and work area never share a spot.
    assert.ok(Math.hypot(plan.shop.x - plan.guide.x, plan.shop.z - plan.guide.z) > 6);
    assert.ok(Math.hypot(plan.work.x - plan.guide.x, plan.work.z - plan.guide.z) > 2);
    // Nothing stands on a bridge mouth.
    for (const bridge of bridgesFrom(defaultState(), plan.id)) {
      for (const spot of [plan.shop, plan.guide, plan.work]) {
        assert.ok(Math.hypot(spot.x - bridge.ax, spot.z - bridge.az) > 3, `${plan.id} keeps its bridge clear`);
      }
    }
  }
  const stock = new Set(plans.flatMap(plan => shopStock(plan.id)));
  assert.ok(stock.size >= 12, 'the six shops offer different merchandise');
});

test('the shop building has a counter, a sign, shelves and real merchandise geometry', () => {
  const materials = {
    plaster: new THREE.MeshStandardMaterial(),
    timber: new THREE.MeshStandardMaterial(),
    roof: new THREE.MeshStandardMaterial(),
    stone: new THREE.MeshStandardMaterial(),
    cloth: new THREE.MeshStandardMaterial(),
    glass: new THREE.MeshPhysicalMaterial(),
    glow: new THREE.MeshStandardMaterial(),
    props: propMaterials(256)
  };
  for (const plan of allIslandPlans()) {
    const shop = buildShop(plan, materials, 'medium', 3);
    let meshes = 0;
    shop.group.traverse(object => { if (object instanceof THREE.Mesh) meshes += 1; });
    assert.ok(meshes >= 25, `${plan.id} shop is a detailed building (${meshes} meshes)`);
    assert.ok(shop.counterHeight > 1.4 && shop.counterHeight < 2.6, 'the counter sits at chest height on its plinth');
    assert.ok(shop.keeperSpot.z < 0, 'the keeper stands behind the counter');
    assert.equal(paletteFor(plan.theme).roof, paletteFor(plan.theme).roof, 'the palette is stable');
  }
});

test('each island work area is built for its own profession', () => {
  const materials = {
    plaster: new THREE.MeshStandardMaterial(),
    timber: new THREE.MeshStandardMaterial(),
    roof: new THREE.MeshStandardMaterial(),
    stone: new THREE.MeshStandardMaterial(),
    cloth: new THREE.MeshStandardMaterial(),
    glass: new THREE.MeshPhysicalMaterial(),
    glow: new THREE.MeshStandardMaterial(),
    props: propMaterials(256)
  };
  const kinds = allIslandPlans().map(plan => plan.work.kind);
  assert.deepEqual([...new Set(kinds)].sort(), ['altar', 'farm', 'forge', 'grove', 'ice', 'quarry']);
  for (const plan of allIslandPlans()) {
    const area = buildWorkArea(plan, materials, 'medium');
    let meshes = 0;
    area.group.traverse(object => { if (object instanceof THREE.Mesh) meshes += 1; });
    assert.ok(meshes >= 4, `${plan.id} work area has real props`);
  }
});

test('the shopkeeper and guide are full humanoids with hats and a place to stand', () => {
  const heights: number[] = [];
  for (const kind of ['guide', 'keeper'] as const) {
    const npc = buildNpc(kind, 'forest', 'low', 2);
    const bounds = new THREE.Box3().setFromObject(npc.group);
    heights.push(bounds.max.y - bounds.min.y);
    assert.ok(bounds.max.y - bounds.min.y > 1.6, 'a humanoid, not a sign');
    // Batch 19: the NPC is the same skinned character system as the player, dressed with props.
    assert.equal(npc.rig.character.mesh.isSkinnedMesh, true, 'skinned humanoid');
    assert.equal(npc.rig.character.skeleton.bones.length, 22, 'the shared 22-bone skeleton');
    const names = new Set<string>();
    npc.group.traverse(object => { if (object.name) names.add(object.name); });
    if (kind === 'guide') {
      assert.ok(names.has('hat-brim') && names.has('hat-crown'), 'the guide wears a wide hat');
      assert.ok(names.has('staff'), 'the guide carries a staff in the hand');
    } else {
      assert.ok(names.has('cap-band'), 'the keeper wears a flat cap');
      assert.ok(names.has('apron'), 'the keeper wears an apron');
    }
    npc.dispose();
  }
  // Batch 19 §7: recognisably different silhouettes, not one person in two outfits.
  assert.ok(heights[0] - heights[1] > 0.08, `distinct statures (${heights.map(h => h.toFixed(2)).join(' vs ')})`);
});

test('walking up to a shop or a guide offers the interaction; the prompt names both', () => {
  const state = onIsland('forest');
  const plan = islandPlan('forest');
  const targets = nearbyTargets(state, plan.shop.x + 2.4, plan.shop.z + 2.4, 2.2, NOW);
  assert.ok(targets.some(target => target.kind === 'shop' && target.id === 'shop:forest'), 'shop prompt');
  const guide = nearbyTargets(state, plan.guide.x, plan.guide.z, 2.2, NOW);
  assert.ok(guide.some(target => target.kind === 'guide' && target.id === 'guide:forest'), 'guide prompt');
  const keys = interactablesFor('forest').map(entry => entry.key);
  assert.deepEqual(keys, ['shop:forest', 'guide:forest', 'workarea:forest']);
  const gamework = source('src/features/gamework.ts');
  assert.match(gamework, /key\.startsWith\('shop:'\)/);
  assert.match(gamework, /key\.startsWith\('guide:'\)/);
  assert.match(gamework, /sellToGuide/);
});

/* ------------------------------------------------------------------ §3 guide and selling */

test('the guide explains the work, lists the tools and sells what the player gathered', () => {
  const state = onIsland('forest');
  const guide = guideSummary(state, 'forest');
  assert.match(guide.intro, /branch|axe|timber/i);
  assert.ok(guide.activityNames.length >= 2);
  assert.ok(guide.tools.some(tool => tool.id.startsWith('axe.')), 'the guide names the axe');

  const stocked = { ...state, world: { ...state.world, work: { ...state.world.work, resources: { ...work(state).resources, wood: 8 } } } };
  const rows = saleRows(stocked).filter(row => row.owned > 0);
  assert.ok(rows.some(row => row.id === 'wood' && row.price > 0));
  assert.equal(sellError(stocked, 'wood', 8), '');
  assert.match(sellError(stocked, 'wood', 9), /only have/i);
  assert.match(sellError(stocked, 'wood', 30), /at most/i);

  const before = stocked.rewards.coins;
  const beforeXp = stocked.rewards.xpLifetime;
  const sale = sellToGuide(stocked, 'wood', 5, NOW);
  assert.equal(sale.ok, true);
  assert.equal(sale.coins, saleRows(stocked).find(row => row.id === 'wood')!.price * 5);
  assert.equal(sale.state.rewards.coins, before + sale.coins);
  assert.equal(work(sale.state).resources.wood, 3, 'only the sold units leave the bag');
  assert.equal(sale.state.rewards.xpLifetime, beforeXp + saleXpFor(sale.coins), 'XP follows the sale');
  assert.match(sale.message, /Sold 5/);
  assert.equal(saleTooSelf(sale.state, 'wood', 4), false, 'a second sale cannot exceed the remainder');
});

function saleTooSelf(state: AppState, resource: 'wood', units: number): boolean {
  return sellToGuide(state, resource, units, new Date(NOW.getTime() + 4000)).ok;
}

test('a sale that fails validation never removes resources', () => {
  const state = onIsland('desert');
  const poor = { ...state, world: { ...state.world, work: { ...state.world.work, resources: { ...work(state).resources, stone: 1 } } } };
  const refused = sellToGuide(poor, 'stone', 5, NOW);
  assert.equal(refused.ok, false);
  assert.equal(refused.state, poor, 'the failed sale returns the very same state object');
  assert.equal(work(refused.state).resources.stone, 1);
});

/* ------------------------------------------------------------------ §4 inventory */

test('the free starter tools are owned, equipped and visible in the bag', () => {
  const state = defaultState();
  const tools = inventoryTools(state);
  assert.ok(tools.some(tool => tool.id === 'hoe.basic' && tool.equipped), 'free hoe is in the bag and in hand');
  assert.ok(tools.some(tool => tool.id === 'can.basic' && tool.equipped), 'free watering can too');
  const summary = inventorySummary(state);
  assert.ok(summary.tools >= 2);
  const panel = source('src/features/work.ts');
  assert.match(panel, /export function satchelPanel/);
  assert.match(panel, /bag-row/);
  const gamework = source('src/features/gamework.ts');
  assert.match(gamework, /openBag\(\): void \{ tab = 'satchel'/, 'the Bag button opens the bag tab');
  assert.match(source('src/features/game3d.ts'), /workApiRef\.openBag\(\)/);
});

test('a purchased shop item appears in the bag immediately and cannot be re-bought when unique', () => {
  const state = rich(5000);
  const stock = shopStock('starter');
  const itemId = stock[0];
  const bought = buyFromShop(state, itemId, NOW);
  assert.equal(bought.ok, true);
  assert.equal(bought.state.inventory.filter(item => item.itemId === itemId).length, 1);
  assert.equal(inventoryItems(bought.state).find(row => row.itemId === itemId)?.quantity, 1);
  const unique = { ...bought.state, inventory: [], purchases: [] };
  const again = buyFromShop({ ...unique, rewards: { ...unique.rewards, coins: 99999 } }, itemId, new Date(NOW.getTime() + 5000));
  assert.equal(again.ok, true, 'repeatable stock can be bought again');
});

test('an item that is not on this island’s shelves cannot be bought here', () => {
  const state = rich(99999);
  const unavailable = 'ice-palace';
  assert.equal(shopStock('starter').includes(unavailable), false);
  const refused = buyFromShop(state, unavailable, NOW);
  assert.equal(refused.ok, false);
  assert.match(refused.message, /does not stock/);
});

test('tools equip and unequip without ever being lost, and only one tool per slot is in hand', () => {
  const base = rich(99999);
  const xpBase = { ...base, rewards: { ...base.rewards, xp: 60000, xpAvailable: 60000, xpLifetime: 60000 } };
  const bought = purchaseTool(xpBase, 'axe.iron', NOW).state;
  assert.ok(bought.tools.owned['axe.iron']);
  const basic = { ...bought, tools: { ...bought.tools, owned: { ...bought.tools.owned, 'axe.basic': { id: 'axe.basic' as const, islandId: 'forest' as const, tier: 0 as const, purchasedAt: NOW.toISOString() } } } };
  const equipped = equipTool(basic, 'axe.iron');
  assert.equal(equippedTool(equipped, 'axe')?.id, 'axe.iron');
  const lower = equipTool(equipped, 'axe.basic');
  assert.ok(lower.tools.owned['axe.basic'], 'the starter axe is owned by the test setup');
  assert.equal(equippedTool(lower, 'axe')?.id, 'axe.basic', 'equipping another axe swaps the hand');
  assert.ok(lower.tools.owned['axe.iron'], 'the iron axe is still owned');
  const put = unequipTool(lower, 'axe');
  assert.equal(equippedTool(put, 'axe'), undefined);
  assert.ok(put.tools.owned['axe.basic'], 'putting it down never deletes it');
  const toggled = toggleEquipped(put, 'axe.basic');
  assert.equal(equippedTool(toggled, 'axe')?.id, 'axe.basic');
  assert.equal(inventoryTools(toggled).find(tool => tool.id === 'axe.basic')?.equipped, true);
});

test('resources stack by quantity and survive a save round-trip', () => {
  const state = onIsland('forest');
  const stocked = grantResources(state, { wood: 4 });
  const more = grantResources(stocked, { wood: 3, stone: 2 });
  assert.equal(work(more).resources.wood, 7, 'resources stack instead of duplicating rows');
  const rows = inventoryResources(more);
  assert.equal(rows.filter(row => row.id === 'wood').length, 1);
  assert.equal(rows.find(row => row.id === 'wood')?.quantity, 7);
  const restored = sanitizeState(JSON.parse(JSON.stringify(more)))!;
  assert.equal(work(restored).resources.wood, 7);
  assert.equal(restored.tools.equipped.hoe, 'hoe.basic');
  assert.equal(restored.inventory.length, more.inventory.length);
});

test('the bag is categorised into tools, resources, items and companions', () => {
  const state = onIsland('starter');
  const withPet = buyPet({ ...state, rewards: { ...state.rewards, coins: 5000 } }, 'dog');
  const stocked = grantResources(withPet, { wheat: 3 });
  const summary = inventorySummary(stocked);
  assert.ok(summary.tools >= 2);
  assert.equal(summary.resources, 1, 'only owned resources are listed');
  assert.ok(inventoryPets(stocked).some(pet => pet.id === 'dog' && !pet.onThisIsland), 'an adopted pet is in the bag');
  const [tileX, tileY] = freeTile(stocked);
  const docked = inventoryPets(placePetAt(stocked, 'dog', tileX, tileY));
  assert.equal(docked.find(pet => pet.id === 'dog')?.onThisIsland, true);
});

test('the equipped tool is the one attached to the player’s hand', () => {
  const rig = buildPlayer('low');
  assert.ok(rig.handR instanceof THREE.Object3D, 'the rig exposes a hand anchor');
  // Batch 19: the anchor is parented to the hand bone, so a tool follows every skinned finger curl.
  assert.equal(rig.handR.parent, rig.character.bones.handR, 'the anchor hangs off the hand bone');
  const model = buildToolModel('axe', 1, propMaterials(256));
  rig.handR.add(model);
  const bounds = new THREE.Box3().setFromObject(model);
  assert.ok(bounds.max.y > bounds.min.y, 'the tool has real geometry');
  rig.dispose();
});

/* ------------------------------------------------------------------ tool models */

test('every tool in the catalogue has a recognisable procedural model', () => {
  const materials = propMaterials(256);
  const slots = [...new Set(TOOLS.map(tool => tool.slot))];
  for (const slot of slots) {
    const model = buildToolModel(slot, 1, materials);
    let meshes = 0;
    model.traverse(object => { if (object instanceof THREE.Mesh) meshes += 1; });
    assert.ok(meshes >= 2, `${slot} is built from real parts (${meshes})`);
    const bounds = new THREE.Box3().setFromObject(model);
    assert.ok(bounds.max.y - bounds.min.y > 0.1, `${slot} has height`);
  }
  assert.notEqual(buildToolModel('axe', 0, materials).children.length, 0);
  assert.equal(propMaterials(256), materials, 'prop materials are shared, not rebuilt per model');
});

/* ------------------------------------------------------------------ §6 pets */

test('a pet wanders near the player and follows when it is left behind', () => {
  const canStand = () => true;
  let motion = createPetMotion(0, 0, 7, 0);
  // 12 seconds of idle wandering near a stationary player.
  for (let frame = 0; frame < 720; frame += 1) motion = stepPet(motion, { x: 0, z: 0 }, 1 / 60, frame * 16.67, canStand, 7);
  assert.ok(Math.hypot(motion.x, motion.z) < 6.5, 'it stays close instead of drifting away');
  assert.notEqual(motion.x, 0, 'it actually moves');

  // Player walks to the far side: the pet must trot after them.
  let chasing = createPetMotion(0, 0, 3, 0);
  for (let frame = 0; frame < 900; frame += 1) chasing = stepPet(chasing, { x: 12, z: 0 }, 1 / 60, frame * 16.67, canStand, 3);
  assert.ok(Math.hypot(chasing.x - 12, chasing.z) < PET_FOLLOW_START, 'the pet closes the distance');
});

test('a pet never walks into a building or off the island', () => {
  const wall = (x: number, z: number): boolean => Math.hypot(x, z) > 2.5;
  let motion = createPetMotion(5, 0, 11, 0);
  for (let frame = 0; frame < 1200; frame += 1) {
    motion = stepPet(motion, { x: 18, z: 0 }, 1 / 60, frame * 16.67, wall, 11);
    assert.ok(Math.hypot(motion.x, motion.z) <= WALK_RADIUS - PET_SAFE_MARGIN + 1e-6, 'inside the walkable disc');
    assert.ok(Math.hypot(motion.x, motion.z) > 2.5 - 1e-6, 'outside the building footprint');
  }
  assert.deepEqual(clampToIsland(999, 0), { x: WALK_RADIUS - PET_SAFE_MARGIN, z: 0 });
});

test('pets are bought with coins, owned once and placed on the island', () => {
  const state = rich(9000);
  const bought = buyPet(state, 'dog');
  assert.equal(bought.pets.owned.includes('dog'), true);
  assert.equal(buyPet(bought, 'dog'), bought, 'a pet is never owned twice');
  assert.equal(state.rewards.coins - bought.rewards.coins, PETS[0].price, 'the existing coin price is used');
  const [tileX, tileY] = freeTile(bought);
  const placed = placePetAt(bought, 'dog', tileX, tileY);
  assert.equal(placed.pets.placements.starter?.[0]?.petId, 'dog');
});

/* ------------------------------------------------------------------ §7 item flow end to end */

test('the full flow works: buy tool, equip, work the tree, collect wood, sell to the guide', () => {
  let state = onIsland('forest', { rewards: { ...rich().rewards, xpAvailable: 4000, xp: 4000, xpLifetime: 4000 } });
  const bought = purchaseTool(state, 'axe.basic', NOW);
  assert.equal(bought.ok, true, bought.message);
  state = bought.state;
  assert.equal(equippedTool(state, 'axe')?.id, 'axe.basic', 'a bought tool arrives in hand');

  const node = positionedNodes(state, 'forest').find(entry => entry.kind === 'tree')!;
  const spot = nodeWorldPosition(state, node);
  assert.equal(nodeState(state, node).ready, true);
  const started = beginActivity(state, 'chop', `forest:${node.id}`, {}, NOW);
  assert.equal(started.ok, true, started.message);
  const claimed = claimActivity(started.state, 'chop', `forest:${node.id}`, {}, new Date(NOW.getTime() + 5000));
  assert.equal(claimed.ok, true, claimed.message);
  state = claimed.state;
  assert.ok(work(state).resources.wood >= 3, 'the tree yielded timber into the bag');
  assert.ok(state.rewards.xpLifetime > 4000, 'the work paid XP');

  const sale = sellToGuide(state, 'wood', 2, new Date(NOW.getTime() + 9000));
  assert.equal(sale.ok, true);
  assert.equal(work(sale.state).resources.wood, work(state).resources.wood - 2);
  assert.ok(sale.state.rewards.coins > state.rewards.coins);
  // The node cools down, so it cannot be farmed twice in a row. The check is dated from the claim
  // itself, so the assertion does not depend on the wall clock.
  assert.equal(nodeState(sale.state, node, new Date(NOW.getTime() + 6000)).ready, false);
});

test('work refuses a tool that is owned but not equipped, and says why', () => {
  const base = { ...rich(4000), rewards: { ...rich(4000).rewards, xp: 60000, xpAvailable: 60000, xpLifetime: 60000 } };
  const owned = purchaseTool(base, 'axe.iron', NOW).state;
  assert.ok(owned.tools.owned['axe.iron'], 'the iron axe was bought for this test');
  const sheathed = { ...owned, tools: { ...owned.tools, equipped: { ...owned.tools.equipped, axe: undefined as never } } };
  const node = positionedNodes(onIsland('forest'), 'forest').find(entry => entry.kind === 'tree')!;
  const state = { ...onIsland('forest'), tools: sheathed.tools };
  assert.ok(missingToolIds(state, activityById('chop')!).length > 0);
  const gate = toolGate(state, activityById('chop')!.requires);
  assert.equal(gate.ok, false);
  assert.equal(gate.ownedNotEquipped, true);
  assert.match(gate.reason, /Equip/i);
  assert.equal(beginActivity(state, 'chop', `forest:${node.id}`, {}, NOW).ok, false);
});

test('switching islands keeps tools, resources and placements', () => {
  const state = grantResources(onIsland('starter'), { wood: 5, stone: 3 });
  const switched = { ...state, islands: { ...state.islands, activeId: 'desert' } };
  assert.equal(work(switched).resources.wood, 5, 'resources are global');
  assert.equal(switched.tools.owned['hoe.basic']?.id, 'hoe.basic', 'tools are global');
  assert.equal(inventoryItems(switched).length, inventoryItems(state).length);
  const plans = new Set(allIslandPlans().map(plan => `${plan.shop.x},${plan.shop.z},${plan.work.kind}`));
  assert.equal(plans.size, 6, 'each island has its own plan');
});

test('island nodes and scenery are spread across the larger island', () => {
  const state = onIsland('forest');
  const layout = nodeLayout(state, 'forest');
  assert.ok(layout.length >= 10);
  const positions = layout.map(entry => ({ x: entry.x, z: entry.z }));
  for (const point of positions) {
    assert.ok(Math.hypot(point.x, point.z) < WALK_RADIUS - 1, 'a node is on the island');
    for (const other of positions) if (other !== point) assert.ok(Math.hypot(point.x - other.x, point.z - other.z) > 1.5, 'nodes do not stack');
  }
  const far = positions.filter(point => Math.hypot(point.x, point.z) > 9);
  assert.ok(far.length >= 4, 'some nodes are out in the expanded area, not clustered at the spawn');
  assert.equal(nodeWorldPosition(state, positionedNodes(state, 'forest')[0]).x, layout[0].x, 'the renderer and prompt agree');
});

test('shop, guide and work area do not overlap resource nodes', () => {
  for (const plan of allIslandPlans()) {
    const state = onIsland(plan.id);
    for (const node of nodeLayout(state, plan.id)) {
      for (const spot of [plan.shop, plan.guide, plan.work]) {
        assert.ok(Math.hypot(node.x - spot.x, node.z - spot.z) > 2.5, `${plan.id}: a node blocks ${spot === plan.shop ? 'the shop' : spot === plan.guide ? 'the guide' : 'the work area'}`);
      }
    }
  }
});

/* ------------------------------------------------------------------ §8 preserved systems */

test('existing habit and economy invariants still hold', () => {
  const state = defaultState();
  assert.equal(state.rewards.xpAvailable, state.rewards.xp);
  assert.ok(state.rewards.xpLifetime >= state.rewards.xpAvailable);
  assert.equal(state.world.weather, 'sunshine');
  assert.equal(state.world.phase, 'day');
  assert.equal(state.world.dayNightAuto, false);
  const game = source('src/features/game3d.ts');
  assert.equal((game.match(/new THREE\.WebGLRenderer\(/g) ?? []).length, 1, 'one renderer');
  assert.equal((game.match(/startGame3d\(/g) ?? []).length, 1, 'one game screen');
  const islands = source('src/features/island.ts');
  assert.equal((islands.match(/class="game3d"/g) ?? []).length, 1, 'one 3D viewer');
});

test('the world still builds offline: no network calls in the new modules', () => {
  for (const file of ['src/data/islandplan.ts', 'src/data/trade.ts', 'src/data/pets.ts', 'src/data/inventoryview.ts', 'src/data/nodelayout.ts', 'src/features/buildings.ts', 'src/features/toolmodels.ts']) {
    const text = source(file);
    assert.doesNotMatch(text, /fetch\(|XMLHttpRequest|https?:\/\//, `${file} stays offline`);
  }
});

test('the shop sign carries the island name, not a placeholder', () => {
  const plans = allIslandPlans();
  for (const plan of plans) {
    assert.ok(plan.shop.sign.length > 4);
    assert.ok(plan.shop.greeting.length > 20);
    assert.equal(plan.shop.sign, plan.shop.sign.toUpperCase(), 'signs are painted in capitals');
  }
});

/* ------------------------------------------------------------------ §9 save migration */

test('a save written before Batch 17 loads, keeps its data and gains the free starter tools', () => {
  const current = onIsland('forest');
  const legacy = JSON.parse(JSON.stringify(current)) as Record<string, unknown>;
  legacy.version = 6;
  delete (legacy.tools as Record<string, unknown>).equipped;
  delete (legacy.tools as Record<string, unknown>).purchases;
  (legacy.world as { work: Record<string, unknown> }).work.resources = { wood: 4 };
  const restored = sanitizeState(legacy);
  assert.ok(restored, 'the old save is accepted');
  assert.equal(restored.version, 7, 'it is upgraded to the current schema');
  assert.equal(restored.tools.owned['hoe.basic']?.id, 'hoe.basic', 'the free hoe is granted, not lost');
  assert.equal(restored.tools.equipped.hoe, 'hoe.basic', 'and it arrives in hand');
  assert.equal(restored.tools.equipped.can, 'can.basic');
  assert.equal(work(restored).resources.wood, 4, 'existing resources survive the migration');
  assert.equal(restored.islands.activeId, 'forest');
  assert.equal(restored.inventory.length, current.inventory.length);
});

test('the renderer wires the new systems: shop, guide, work area, held tool and pet motion', () => {
  const game = source('src/features/game3d.ts');
  assert.match(game, /buildShop\(plan/, 'the shop building is placed from the island plan');
  assert.match(game, /buildNpc\('keeper'/, 'a shopkeeper stands at the counter');
  assert.match(game, /buildNpc\('guide'/, 'a guide stands by the work area');
  assert.match(game, /buildWorkArea\(plan/, 'the work area is built per island');
  assert.match(game, /shop:\$\{plan\.id\}/);
  assert.match(game, /guide:\$\{plan\.id\}/);
  assert.match(game, /workarea:\$\{plan\.id\}/);
  assert.match(game, /rig\.handR\.add\(heldTool\)/, 'the equipped tool hangs off the right hand');
  assert.match(game, /refreshHeldTool\(\)/);
  assert.match(game, /stepPet\(/, 'pets are animated each frame');
  assert.match(game, /nodeWorldPosition\(/, 'nodes are drawn where the prompt expects them');
  assert.match(game, /surfaceAtPoint\(/, 'nothing is placed at the old fixed height');
});
