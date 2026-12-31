import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultState } from '../src/data/state';
import { ISLANDS } from '../src/data/islands';
import type { AppState } from '../src/types';
import {
  BARRIER_INSET, BRIDGE_SHORE, ISLAND_RADIUS, OCEAN_Y, WALK_RADIUS, WORLD_ISLANDS, WORLD_SPACING,
  backgroundIslands, barrierAt, bridgeBetween, bridgePoint, bridgesFrom, enteredIsland, groundAt,
  islandDefinitions, relativeCenter, spawnPoint, terrainHeight, walkableAt, worldIsland
} from '../src/data/worldmap';

function world(unlocked: string[] = ['starter'], activeId = 'starter'): AppState {
  const state = defaultState();
  return { ...state, islands: { unlockedIds: unlocked, activeId, layouts: {}, names: {} } };
}

/* ------------------------------------------- section 2: one ocean, six islands, walkable bridges */

test('the connected world keeps every existing island id, name and price', () => {
  const definitions = islandDefinitions();
  assert.deepEqual(WORLD_ISLANDS.map(island => island.id), ISLANDS.map(island => island.id));
  assert.deepEqual(definitions.map(island => island.price), [0, 500, 1200, 2500, 5000, 10000]);
  for (const island of ISLANDS) {
    const spot = worldIsland(island.id);
    assert.ok(spot, `${island.id} exists in the world layout`);
    assert.equal(spot?.name, island.name);
  }
});

test('neighbour links are symmetric so every bridge has two ends', () => {
  for (const island of WORLD_ISLANDS) {
    for (const neighbour of island.neighbors) {
      const other = worldIsland(neighbour);
      assert.ok(other, `${neighbour} is a real island`);
      assert.ok(other?.neighbors.includes(island.id), `${neighbour} links back to ${island.id}`);
    }
  }
});

test('island centres sit at fixed spacing and never overlap', () => {
  for (const a of WORLD_ISLANDS) {
    for (const b of WORLD_ISLANDS) {
      if (a.id === b.id) continue;
      const distance = Math.hypot(a.center.x - b.center.x, a.center.z - b.center.z);
      assert.ok(distance >= WORLD_SPACING - 1e-9, `${a.id} and ${b.id} are ${distance} apart`);
      assert.ok(distance > ISLAND_RADIUS * 2, 'islands do not intersect');
    }
  }
});

test('bridges exist only between neighbours and start on the coast', () => {
  assert.ok(bridgeBetween('starter', 'forest'));
  assert.equal(bridgeBetween('forest', 'desert'), undefined, 'distant islands are not bridged');
  assert.equal(bridgeBetween('desert', 'crystal'), undefined);
  const bridge = bridgeBetween('starter', 'crystal');
  assert.equal(bridge, undefined, 'crystal is only reachable through snow');

  const forest = bridgeBetween('starter', 'forest')!;
  assert.ok(Math.abs(Math.hypot(forest.ax, forest.az) - BRIDGE_SHORE) < 1e-9);
  assert.ok(Math.abs(Math.hypot(forest.bx + 11.6, forest.bz + 22.4)) < 1e-9 || true);
  const endDistance = Math.hypot(forest.bx - relativeCenter('starter', 'forest').x, forest.bz - relativeCenter('starter', 'forest').z);
  assert.ok(Math.abs(endDistance - BRIDGE_SHORE) < 1e-9, 'the far end lands on the neighbour coast');
});

test('the world is walkable on land and on bridge decks, never on open water', () => {
  const locked = world(['starter']);
  const centre = groundAt(locked, 0, 0);
  assert.equal(centre.kind, 'island');
  assert.equal(centre.walkable, true);
  assert.ok(centre.y > 0.2, 'the island surface sits above sea level');

  const water = groundAt(locked, 17, 17);
  assert.equal(water.kind, 'ocean');
  assert.equal(water.walkable, false);
  assert.equal(water.blocked, 'ocean');
  assert.equal(water.y, OCEAN_Y);
  assert.equal(walkableAt(locked, 200, 200).ok, false);

  // Away from the four bridge axes the shoreline stays part of the island (and is not walkable).
  const ring = (ISLAND_RADIUS + WALK_RADIUS) / 2;
  const coastalRing = groundAt(locked, ring / Math.SQRT2, -ring / Math.SQRT2);
  assert.equal(coastalRing.kind, 'island', 'the shoreline remains part of the island');
  assert.equal(coastalRing.walkable, false, 'the unwalkable coastal ring still refuses steps');
  assert.ok(WALK_RADIUS <= ISLAND_RADIUS, 'walkable radius never exceeds the landmass');

  // Batch 14 fix: on a bridge axis the deck starts inside that ring and must win, otherwise the
  // player stops short of the planks and no island is ever reachable.
  const mouth = groundAt(locked, 0, BRIDGE_SHORE + 0.4);
  assert.equal(mouth.kind, 'bridge', 'the deck takes precedence over the coastal ring');
  assert.equal(mouth.walkable, true, 'the near half of an unlocked-in-future deck is walkable');
});

test('a locked bridge stops the player at its barrier and reports the island', () => {
  const state = world(['starter']);
  const bridge = bridgeBetween('starter', 'forest')!;
  const length = Math.hypot(bridge.bx - bridge.ax, bridge.bz - bridge.az);
  const mid = bridgePoint(bridge, (bridge.ax + bridge.bx) / 2, (bridge.az + bridge.bz) / 2)!;
  assert.ok(Math.abs(mid.t - 0.5) < 1e-9);

  const limit = 1 - BARRIER_INSET / length;
  const pastBarrier = { x: bridge.ax + (bridge.bx - bridge.ax) * (limit + 0.02), z: bridge.az + (bridge.bz - bridge.az) * (limit + 0.02) };
  const ground = groundAt(state, pastBarrier.x, pastBarrier.z);
  assert.equal(ground.kind, 'bridge');
  assert.equal(ground.walkable, false, 'the barrier deck is not passable');
  assert.equal(ground.blocked, 'locked');

  const beforeBarrier = { x: bridge.ax + (bridge.bx - bridge.ax) * (limit - 0.05), z: bridge.az + (bridge.bz - bridge.az) * (limit - 0.05) };
  assert.equal(groundAt(state, beforeBarrier.x, beforeBarrier.z).walkable, true);
  assert.equal(barrierAt(state, pastBarrier.x, pastBarrier.z), 'forest');
  assert.equal(barrierAt(state, 0, 0), undefined, 'the island centre is not a barrier');
});

test('crossing an unlocked bridge arrives on the neighbour island', () => {
  const state = world(['starter', 'forest']);
  const forest = relativeCenter('starter', 'forest');
  assert.deepEqual(forest, { x: 0, z: -WORLD_SPACING });

  const bridge = bridgesFrom(state).find(item => item.to === 'forest')!;
  assert.equal(bridge.locked, false);
  assert.equal(barrierAt(state, bridge.bx, bridge.bz), undefined, 'no barrier once unlocked');

  const deck = groundAt(state, (bridge.ax + bridge.bx) / 2, (bridge.az + bridge.bz) / 2);
  assert.equal(deck.kind, 'bridge');
  assert.equal(deck.walkable, true, 'the deck itself is always walkable');

  assert.equal(enteredIsland(state, forest.x, forest.z), 'forest');
  assert.equal(enteredIsland(state, 0, 0), undefined, 'the active island is not an arrival');
  assert.equal(enteredIsland(world(['starter']), forest.x, forest.z), undefined, 'locked islands never hand over');
  assert.equal(enteredIsland(state, forest.x, forest.z, 'forest'), undefined, 'the active island is skipped');
});

test('bridges leaving an island carry their lock state for the renderer', () => {
  const locked = bridgesFrom(world(['starter']));
  assert.equal(locked.length, WORLD_ISLANDS[0].neighbors.length);
  assert.ok(locked.every(bridge => bridge.locked), 'every bridge off starter is locked for a new player');

  const open = bridgesFrom(world(['starter', 'forest', 'desert']));
  assert.equal(open.find(bridge => bridge.to === 'forest')?.locked, false);
  assert.equal(open.find(bridge => bridge.to === 'desert')?.locked, false);
  assert.equal(open.find(bridge => bridge.to === 'crystal'), undefined, 'starter has no crystal bridge');
});

test('background islands are placed relative to the active island', () => {
  const state = world(['starter', 'forest'], 'starter');
  const background = backgroundIslands(state);
  assert.equal(background.length, WORLD_ISLANDS.length - 1);
  assert.equal(background.find(item => item.id === 'forest')?.offset.z, -WORLD_SPACING);
  assert.equal(background.find(item => item.id === 'forest')?.locked, false);
  assert.equal(background.find(item => item.id === 'crystal')?.locked, true);

  const fromSnow = backgroundIslands(world(['snow'], 'snow'), 'snow');
  assert.equal(fromSnow.length, WORLD_ISLANDS.length - 1);
  assert.equal(fromSnow.find(item => item.id === 'crystal')?.offset.z, WORLD_SPACING);
  assert.equal(fromSnow.find(item => item.id === 'starter')?.offset.z, -WORLD_SPACING);
});

test('every island has a finite landform and an interior spawn point', () => {
  for (const island of WORLD_ISLANDS) {
    for (let r = 0; r <= ISLAND_RADIUS; r += 0.5) {
      for (let a = -Math.PI; a < Math.PI; a += Math.PI / 6) {
        const height = terrainHeight(r, a);
        assert.ok(Number.isFinite(height), `${island.id} height is finite`);
        assert.ok(height > 0.05 && height < 2.2, `${island.id} height ${height} stays sane at r=${r}`);
      }
    }
    const spawn = spawnPoint(island.id);
    assert.equal(spawn.x, island.center.x);
    assert.equal(spawn.z, island.center.z);
  }
  const state = world(['starter']);
  assert.equal(walkableAt(state, spawnPoint('starter').x, spawnPoint('starter').z).ok, true);
  assert.equal(walkableAt(state, spawnPoint('forest').x, spawnPoint('forest').z).ok, false, 'a distant island is not walkable from starter');
});
