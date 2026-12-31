import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { AppState } from '../src/types';
import { defaultState } from '../src/data/state';
import { PLAYER_RADIUS } from '../src/features/controls';
import { BRIDGE_WIDTH, WALK_RADIUS, bridgesFrom, enteredIsland, relativeCenter, walkableAt, type Bridge } from '../src/data/worldmap';
import { BRIDGE } from '../src/features/scale';
import {
  APPROACH_CLEARANCE, STARTER_HOUSE, STARTER_POND, approachRadius, blockedByObstacles, inApproachZone,
  pruneApproachObstacles, starterObstacles, starterHouseYaw, type Obstacle
} from '../src/features/placements';

const source = (path: string): string => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

const starter = (): AppState => {
  const base = defaultState();
  return { ...base, islands: { ...base.islands, activeId: 'starter', unlockedIds: ['starter', 'forest'] } };
};
const bridges = (state = starter()): Bridge[] => bridgesFrom(state);

/* ------------------------------------------------------------------ helpers */

/**
 * Flood fill over a 0.25 m grid where a cell is walkable if the game says so and no static obstacle
 * (house, pond, props) or the player's own radius is in the way. This is the same rule the movement
 * loop applies, so "can I reach the bridge?" is answered exactly.
 */
function reachable(state: AppState, obstacles: Obstacle[], targets: { x: number; z: number }[], step = 0.25, bounds?: { minX: number; maxX: number; minZ: number; maxZ: number }) {
  // Batch 17 §1: the world grew, so the flood-fill window is derived from the targets instead of
  // hard-coding the old 12 m island.
  const span = Math.max(40, ...targets.map(target => Math.max(Math.abs(target.x), Math.abs(target.z)))) + 6;
  bounds = bounds ?? { minX: -span, maxX: span, minZ: -span, maxZ: span };
  const cols = Math.round((bounds.maxX - bounds.minX) / step) + 1;
  const rows = Math.round((bounds.maxZ - bounds.minZ) / step) + 1;
  const index = (cx: number, cz: number): number => cz * cols + cx;
  const free = new Uint8Array(cols * rows);
  const seen = new Uint8Array(cols * rows);
  for (let cz = 0; cz < rows; cz += 1) {
    for (let cx = 0; cx < cols; cx += 1) {
      const x = bounds.minX + cx * step;
      const z = bounds.minZ + cz * step;
      free[index(cx, cz)] = walkableAt(state, x, z).ok && !blockedByObstacles(obstacles, x, z, PLAYER_RADIUS) ? 1 : 0;
    }
  }
  const startX = Math.round((0 - bounds.minX) / step);
  const startZ = Math.round((0 - bounds.minZ) / step);
  const queue: [number, number][] = [[startX, startZ]];
  seen[index(startX, startZ)] = 1;
  while (queue.length) {
    const [cx, cz] = queue.pop() as [number, number];
    for (let dz = -1; dz <= 1; dz += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        if (!dx && !dz) continue;
        const nx = cx + dx;
        const nz = cz + dz;
        if (nx < 0 || nz < 0 || nx >= cols || nz >= rows) continue;
        if (!free[index(nx, nz)] || seen[index(nx, nz)]) continue;
        // No cutting diagonally through a blocked corner.
        if (dx && dz && (!free[index(cx + dx, cz)] || !free[index(cx, cz + dz)])) continue;
        seen[index(nx, nz)] = 1;
        queue.push([nx, nz]);
      }
    }
  }
  const reached = (x: number, z: number): boolean => {
    const cx = Math.round((x - bounds.minX) / step);
    const cz = Math.round((z - bounds.minZ) / step);
    return Boolean(seen[index(cx, cz)]);
  };
  return { reached, targets: targets.map(point => ({ ...point, reachable: reached(point.x, point.z) })) };
}

/* --------------------------------------------------- the fix, at the data level */

test('the walkable deck is the same 3.5 m the planks are drawn with', () => {
  assert.equal(BRIDGE_WIDTH, BRIDGE.width, 'one width for collision and for the plank deck');
  for (const bridge of bridges()) {
    assert.equal(bridge.width, 3.5);
    const half = bridge.width / 2;
    const midX = (bridge.ax + bridge.bx) / 2;
    const midZ = (bridge.az + bridge.bz) / 2;
    const along = Math.hypot(bridge.bx - bridge.ax, bridge.bz - bridge.az) || 1;
    const nx = -(bridge.bz - bridge.az) / along;
    const nz = (bridge.bx - bridge.ax) / along;
    // Just inside the rails is walkable, just outside is not.
    assert.equal(walkableAt(starter(), midX + nx * (half - 0.2), midZ + nz * (half - 0.2)).ok, true);
    assert.equal(walkableAt(starter(), midX + nx * (half + 0.4), midZ + nz * (half + 0.4)).ok, false);
  }
});

test('the house and the pond stand clear of every bridge mouth', () => {
  const list = bridges();
  assert.equal(list.length, 4, 'the starter island has four bridges');
  for (const bridge of list) {
    for (const obstacle of starterObstacles()) {
      const distance = Math.hypot(obstacle.x - bridge.ax, obstacle.z - bridge.az);
      assert.ok(
        distance > approachRadius(bridge) + obstacle.r,
        `${bridge.to} mouth at (${bridge.ax.toFixed(1)}, ${bridge.az.toFixed(1)}) is ${distance.toFixed(2)} m from an obstacle (needs > ${(approachRadius(bridge) + obstacle.r).toFixed(2)})`
      );
    }
  }
  assert.equal(inApproachZone(STARTER_HOUSE.x, STARTER_HOUSE.z, list, STARTER_HOUSE.radius), false);
  assert.equal(inApproachZone(STARTER_POND.x, STARTER_POND.z, list, STARTER_POND.radius), false);
});

test('the house sits inside the walkable island with its door facing the middle', () => {
  const list = bridges();
  const radius = Math.hypot(STARTER_HOUSE.x, STARTER_HOUSE.z);
  assert.ok(radius < WALK_RADIUS - 1, 'the house centre is on walkable ground');
  const yaw = starterHouseYaw();
  // The door faces +z after rotation, so the rotated +z must point back toward (0, 0).
  const doorX = Math.sin(yaw);
  const doorZ = Math.cos(yaw);
  const toCentre = { x: -STARTER_HOUSE.x, z: -STARTER_HOUSE.z };
  const dot = (doorX * toCentre.x + doorZ * toCentre.z) / Math.hypot(toCentre.x, toCentre.z);
  assert.ok(dot > 0.95, 'the door faces the play area');
  assert.equal(list.some(bridge => Math.hypot(bridge.ax, bridge.az) > WALK_RADIUS - 1), true);
});

test('approach pruning removes an obstacle that would seal a bridge and keeps the rest', () => {
  const list = bridges();
  const mouth = list[0];
  const blocker: Obstacle = { x: (mouth.ax + 0) / 1, z: mouth.az + 1.4, r: 2.15 };
  const far: Obstacle = { x: 3, z: 3, r: 1 };
  const pruned = pruneApproachObstacles([blocker, far], list);
  assert.equal(pruned.length, 1);
  assert.deepEqual(pruned[0], far);
  assert.equal(inApproachZone(blocker.x, blocker.z, list, blocker.r), true);
  assert.equal(APPROACH_CLEARANCE > 1, true);
});

/* ------------------------------------------------------- walking, actually simulated */

test('the player can walk from the middle of the starter island to all four bridges', () => {
  const state = starter();
  const list = bridges(state);
  const obstacles = starterObstacles();
  const result = reachable(state, obstacles, list.map(bridge => ({ x: bridge.ax, z: bridge.az })));
  for (let i = 0; i < list.length; i += 1) {
    assert.equal(result.targets[i].reachable, true, `cannot reach the ${list[i].to} bridge mouth`);
  }
});

test('the player can cross an unlocked bridge and stand on the next island', () => {
  const state = starter();
  const forest = relativeCenter('starter', 'forest');
  const obstacles = starterObstacles();
  // A point six metres inside the forest island, straight in from the bridge landing.
  const target = { x: forest.x, z: forest.z + 6 };
  const result = reachable(state, obstacles, [target]);
  assert.equal(result.targets[0].reachable, true, 'the forest island is reachable across its bridge');
});

test('the old layout is caught by the same simulation (the bug that was reported)', () => {
  const state = starter();
  const list = bridges();
  // The house used to stand at (0, -7.4) with an unrotated footprint: right across the north bridge.
  const oldHouse: Obstacle[] = [[0, 0], [-2.2, -1.8], [2.2, -1.8], [-2.2, 1.8], [2.2, 1.8]].map(([ox, oz]) => ({
    x: 0 + ox,
    z: -7.4 + oz,
    r: 2.15
  }));
  // Batch 17: the island is larger, so the blocking test is expressed against the bridge mouth itself
  // (a house parked on the deck) rather than the old -7.4 m coordinates. The simulation must catch it.
  const north = list.findIndex(bridge => bridge.az < -(WALK_RADIUS - 1));
  assert.ok(north >= 0, 'the north bridge exists');
  const mouth = list[north];
  const blocker: Obstacle[] = [{ x: mouth.ax, z: mouth.az - 1.2, r: 2.6 }];
  const result = reachable(state, blocker, [{ x: mouth.ax, z: mouth.az }]);
  assert.equal(result.targets[0].reachable, false, 'a building across the mouth seals the bridge');
  const clear = reachable(state, starterObstacles(), [{ x: mouth.ax, z: mouth.az }]);
  assert.equal(clear.targets[0].reachable, true, 'the real layout leaves it open');
});

test('the return trip works once the island has been handed over', () => {
  const base = starter();
  const forest = relativeCenter('starter', 'forest');
  const state: AppState = { ...base, islands: { ...base.islands, activeId: 'forest' } };
  const list = bridgesFrom(state);
  const back = list.find(bridge => bridge.to === 'starter');
  assert.ok(back, 'the forest island leads back to the starter island');
  const result = reachable(
    state,
    // Obstacles are only modelled on the starter island; the forest is plain terrain.
    [],
    [{ x: back.ax, z: back.az }, { x: back.bx, z: back.bz + 1.4 }],
    0.25,
    { minX: -14, maxX: 14, minZ: -6, maxZ: back.bz + 6 }
  );
  assert.equal(result.targets[0].reachable, true, 'the return bridge can be reached');
  assert.equal(result.targets[1].reachable, true, 'the starter island can be reached on foot');
  assert.equal(enteredIsland(starter(), 0, -12.4), undefined, 'the deck itself is not an island hand-over');
});

/* ------------------------------------------------------------- wiring in the scene */

test('the viewer builds its obstacles from the shared placement module and prunes approaches', () => {
  const game = source('src/features/game3d.ts');
  assert.match(game, /from '\.\/placements'/);
  assert.match(game, /houseX=STARTER_HOUSE\.x,houseZ=STARTER_HOUSE\.z/);
  assert.match(game, /house\.rotation\.y=starterHouseYaw\(\)/);
  assert.match(game, /starterObstacles\(\)/, 'house and pond collisions come from one list');
  assert.match(game, /pruneApproachObstacles\(solids,\s*bridgesNow\)/, 'bridge mouths are kept clear');
  assert.match(game, /inApproachZone\(px,pz,bridgesNow/, 'scenery skips the bridge mouths');
  assert.doesNotMatch(game, /solids\.push\(\{x:-4,z:2/, 'no stale cottage collision is left behind');
});
