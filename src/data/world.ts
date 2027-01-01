import type { AppState, CoinTransaction, CropId, Expedition, FarmPlot, InventoryItem, ResourceId, WorldWork } from '../types';
import { localDate } from './dates';
import { makeId } from './ids';
import { catalogueItem } from './catalogue';
import { ISLANDS, islandDefinition, selectIsland } from './islands';
import { islandLayout, ownedItem } from './inventory';
import { reservedTile, tiles } from './island';

// Batch 12 island work: farming (Starter), gathering (Forest), market (Desert), fishing and
// excavation plus expeditions (Snow), crafting and upgrades (Volcanic), crystals and transformation
// (Crystal). Every timer is derived from timestamps, every balance change is a single state write.

export const RESOURCES: { id: ResourceId; name: string; short: string; emoji: string; sellable: boolean }[] = [
  { id: 'wood', name: 'Timber', short: 'Timber', emoji: '🪵', sellable: true },
  { id: 'stone', name: 'Stone', short: 'Stone', emoji: '🪨', sellable: true },
  { id: 'crystal', name: 'Crystal', short: 'Crystal', emoji: '💎', sellable: true },
  { id: 'wheat', name: 'Wheat', short: 'Wheat', emoji: '🌾', sellable: true },
  { id: 'carrot', name: 'Carrot', short: 'Carrot', emoji: '🥕', sellable: true },
  { id: 'pumpkin', name: 'Pumpkin', short: 'Pumpkin', emoji: '🎃', sellable: true },
  { id: 'fish', name: 'Fish', short: 'Fish', emoji: '🐟', sellable: true },
  // Batch 15 profession materials
  { id: 'plank', name: 'Plank', short: 'Plank', emoji: '🪚', sellable: true },
  { id: 'branch', name: 'Branch', short: 'Branch', emoji: '🌿', sellable: true },
  { id: 'berry', name: 'Berry', short: 'Berry', emoji: '🍒', sellable: true },
  { id: 'ore', name: 'Ore', short: 'Ore', emoji: '⚙️', sellable: true },
  { id: 'sandstone', name: 'Sandstone', short: 'Sandstone', emoji: '🧱', sellable: true },
  { id: 'ice', name: 'Ice', short: 'Ice', emoji: '🧊', sellable: true },
  { id: 'ingot', name: 'Ingot', short: 'Ingot', emoji: '🥇', sellable: true },
  { id: 'shard', name: 'Shard', short: 'Shard', emoji: '🔹', sellable: true }
];

export const resourceName = (id: ResourceId): string => RESOURCES.find(item => item.id === id)?.name ?? id;
export const resourceEmoji = (id: ResourceId): string => RESOURCES.find(item => item.id === id)?.emoji ?? '•';


/** Tiles already taken by owned objects on an island. */
function occupiedTiles(state: AppState, islandId: string): Set<string> {
  return new Set(islandLayout(state, islandId).map(placement => `${placement.x},${placement.y}`));
}

/** Every tile in a stable order, minus reserved starter scenery and anything already occupied. */
function freeTiles(islandId: string, taken: Set<string>): { x: number; y: number }[] {
  return tiles()
    .filter(tile => !reservedTile(tile.x, tile.y, islandId) && !taken.has(`${tile.x},${tile.y}`))
    .sort((a, b) => a.y - b.y || a.x - b.x);
}

export function emptyWork(): WorldWork {
  return {
    resources: {
      wood: 0, stone: 0, crystal: 0, wheat: 0, carrot: 0, pumpkin: 0, fish: 0,
      plank: 0, branch: 0, berry: 0, ore: 0, sandstone: 0, ice: 0, ingot: 0, shard: 0
    },
    // A new player can sow one full cycle without buying seeds (§8.4 starting energy is 3 as well).
    consumables: { 'seed-wheat': 6, 'seed-carrot': 3, 'seed-pumpkin': 2, 'basket-charge': 0, 'energy-tonic': 0 },
    work: { claims: [], cooldowns: {}, daily: {}, dailyDate: localDate(), portals: [] },
    farm: [],
    nodes: {},
    expeditions: [],
    energy: 3,
    energyAt: new Date().toISOString(),
    habitBoosts: {},
    habitEnergy: {},
    counts: { planted: 0, harvested: 0, gathered: 0, crafted: 0, traded: 0, transformed: 0 }
  };
}

export const work = (state: AppState): WorldWork => state.world.work ?? emptyWork();

/* ------------------------------------------------------------------ farming (section 10) */

export interface CropDefinition { id: CropId; name: string; emoji: string; growMinutes: number; yield: number; stages: [string, string, string, string]; }

export const CROPS: CropDefinition[] = [
  { id: 'wheat', name: 'Wheat', emoji: '🌾', growMinutes: 120, yield: 4, stages: ['Seed', 'Sprout', 'Tall green', 'Gold, ready'] },
  { id: 'carrot', name: 'Carrot', emoji: '🥕', growMinutes: 240, yield: 3, stages: ['Seed', 'Sprout', 'Leafy', 'Orange tops, ready'] },
  { id: 'pumpkin', name: 'Pumpkin', emoji: '🎃', growMinutes: 480, yield: 1, stages: ['Seed', 'Vine', 'Small green', 'Large orange, ready'] }
];

export const cropById = (id: string): CropDefinition | undefined => CROPS.find(crop => crop.id === id);
const CROP_MS = (crop: CropId) => (cropById(crop)?.growMinutes ?? 60) * 60 * 1000;

// Fixed farmland on the home island. Plots are scenery: decorations may not be placed on them.
export const PLOT_TILES: { x: number; y: number }[] = [
  { x: 1, y: 1 }, { x: 2, y: 1 }, { x: 3, y: 1 }, { x: 4, y: 1 }, { x: 5, y: 1 }, { x: 6, y: 1 }
];

export function defaultFarm(): FarmPlot[] {
  return PLOT_TILES.map((tile, index) => ({ id: `plot-${index + 1}`, islandId: 'starter', x: tile.x, y: tile.y, crop: '' }));
}

export const FARM_ISLAND_ID = 'starter';
/** Only the starter island has a farm (§6). Every other island must report zero plots. */
export const hasFarm = (islandId: string): boolean => islandId === FARM_ISLAND_ID;

export function farmPlots(state: AppState, islandId = FARM_ISLAND_ID): FarmPlot[] {
  const stored = work(state).farm.filter(plot => plot.islandId === islandId);
  const known = new Set(stored.map(plot => plot.id));
  // Batch 15 fix: the default farm belongs to the starter island only. Returning it for every island
  // was the root cause of the "farming objects on other islands" report.
  const defaults = hasFarm(islandId) ? defaultFarm().filter(plot => !known.has(plot.id)) : [];
  const plots = [...stored, ...defaults].sort((a, b) => a.id.localeCompare(b.id));
  if (!hasFarm(islandId)) return plots;
  const taken = occupiedTiles(state, islandId);
  const used = new Set<string>();
  const spare = freeTiles(islandId, new Set([...taken, ...PLOT_TILES.map(tile => `${tile.x},${tile.y}`)]));
  return plots.map((plot, index) => {
    const home = PLOT_TILES[index] ?? PLOT_TILES[PLOT_TILES.length - 1];
    let tile = home;
    // A decoration that predates the farm keeps its tile; the plot steps aside.
    if (taken.has(`${home.x},${home.y}`) || used.has(`${home.x},${home.y}`)) {
      const next = spare.shift();
      if (next) tile = next;
    }
    used.add(`${tile.x},${tile.y}`);
    return { ...plot, x: tile.x, y: tile.y };
  });
}

export interface CropState {
  stage: 0 | 1 | 2 | 3;
  state: 'empty' | 'planted' | 'growing' | 'ready';
  label: string;
  remainingMs: number;
  totalMs: number;
}

/**
 * Timestamp-driven crop state. Elapsed time never goes negative (a clock moved back cannot finish a
 * crop) and never exceeds the full duration (a clock moved far forward yields exactly once).
 */
export function cropState(plot: FarmPlot, now = new Date()): CropState {
  const crop = plot.crop ? cropById(plot.crop) : undefined;
  if (!crop) return { stage: 0, state: 'empty', label: 'Empty plot', remainingMs: 0, totalMs: 0 };
  const totalMs = CROP_MS(crop.id);
  if (!plot.wateredAt) return { stage: 0, state: 'planted', label: `${crop.name} planted — water it`, remainingMs: totalMs, totalMs };
  const watered = Date.parse(plot.wateredAt);
  const elapsed = Math.max(0, Math.min(totalMs, (Number.isNaN(watered) ? now.getTime() : now.getTime() - watered) + (plot.boostMinutes ?? 0) * 60_000));
  const remainingMs = Math.max(0, totalMs - elapsed);
  const ratio = elapsed / totalMs;
  if (remainingMs <= 0) return { stage: 3, state: 'ready', label: `${crop.name} is ready to harvest`, remainingMs: 0, totalMs };
  const stage: 1 | 2 = ratio < 0.4 ? 1 : 2;
  return { stage, state: 'growing', label: `${crop.name} — ${crop.stages[stage]}`, remainingMs, totalMs };
}

export function formatDuration(ms: number): string {
  if (ms <= 0) return 'ready';
  const minutes = Math.ceil(ms / 60_000);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}

function withWork(state: AppState, patch: Partial<WorldWork>): AppState {
  return { ...state, world: { ...state.world, work: { ...work(state), ...patch } } };
}

function withResources(state: AppState, delta: Partial<Record<ResourceId, number>>): AppState {
  const current = work(state).resources;
  const next = { ...current };
  for (const [key, value] of Object.entries(delta) as [ResourceId, number][]) {
    next[key] = Math.max(0, Math.min(1_000_000, (next[key] ?? 0) + value));
  }
  return withWork(state, { resources: next });
}

/** Batch 15: public helpers so the work machine can apply rewards without duplicating state rules. */
export function grantResources(state: AppState, delta: Partial<Record<ResourceId, number>>): AppState {
  return withResources(state, delta);
}

export function setNodeReset(state: AppState, key: string, iso: string): AppState {
  return withWork(state, { nodes: { ...work(state).nodes, [key]: iso } });
}

export function bumpCount(state: AppState, key: keyof WorldWork['counts']): AppState {
  return withWork(state, { counts: { ...work(state).counts, [key]: work(state).counts[key] + 1 } });
}

export function advanceExpedition(state: AppState, kind: 'fish' | 'dig' | 'gather' | 'market' | 'craft'): AppState {
  return withWork(state, { expeditions: progress(state, kind) });
}

function withPlot(state: AppState, plot: FarmPlot): AppState {
  const farm = work(state).farm.some(entry => entry.id === plot.id)
    ? work(state).farm.map(entry => entry.id === plot.id ? plot : entry)
    : [...work(state).farm, plot];
  return withWork(state, { farm });
}

export function plantCrop(state: AppState, plotId: string, crop: CropId, now = new Date()): AppState {
  const plot = farmPlots(state).find(entry => entry.id === plotId);
  if (!plot || !cropById(crop) || cropState(plot, now).state !== 'empty') return state;
  const next: FarmPlot = { ...plot, crop, plantedAt: now.toISOString(), wateredAt: undefined, boostMinutes: 0 };
  return withWork(withPlot(state, next), { counts: { ...work(state).counts, planted: work(state).counts.planted + 1 } });
}

export function waterPlot(state: AppState, plotId: string, now = new Date()): AppState {
  const plot = farmPlots(state).find(entry => entry.id === plotId);
  if (!plot || !plot.crop || plot.wateredAt) return state;
  return withPlot(state, { ...plot, wateredAt: now.toISOString() });
}

export function harvestPlot(state: AppState, plotId: string, now = new Date()): AppState {
  const plot = farmPlots(state).find(entry => entry.id === plotId);
  if (!plot || cropState(plot, now).state !== 'ready' || !plot.crop) return state;
  const crop = cropById(plot.crop)!;
  const harvested: FarmPlot = { ...plot, crop: '', plantedAt: undefined, wateredAt: undefined, boostMinutes: 0, harvestedAt: now.toISOString() };
  const withYield = withResources(state, { [crop.id]: crop.yield } as Partial<Record<ResourceId, number>>);
  const counts = { ...work(state).counts, harvested: work(state).counts.harvested + 1 };
  return withWork(withPlot(withYield, harvested), { counts });
}

/** One habit per day may shorten every growing plot by 30 minutes. Undo and redo never repeats it. */
export function applyHabitBoost(state: AppState, habitId: string, now = new Date()): AppState {
  const day = localDate(now);
  const boosts = work(state).habitBoosts;
  if (!habitId || boosts[habitId] === day) return state;
  const farm = farmPlots(state).map(plot => {
    const crop = plot.crop ? cropById(plot.crop) : undefined;
    if (!crop || cropState(plot, now).state !== 'growing') return plot;
    return { ...plot, boostMinutes: Math.min(crop.growMinutes, (plot.boostMinutes ?? 0) + 30) };
  });
  return withWork(state, { farm, habitBoosts: { ...boosts, [habitId]: day } });
}

/* ------------------------------------------------------------------ gathering (sections 11, 13, 15) */

export type NodeKind = 'tree' | 'deposit' | 'hole' | 'dig' | 'crystal' | 'branch' | 'bush' | 'vein' | 'sandstone';

export interface NodeDefinition {
  id: string;
  islandId: string;
  kind: NodeKind;
  name: string;
  x: number;
  y: number;
  cooldownMinutes: number;
  yields: Partial<Record<ResourceId, number>>;
  action: 'gather' | 'fish' | 'dig';
}

const tree = (islandId: string, id: string, x: number, y: number): NodeDefinition => ({ id, islandId, kind: 'tree', name: 'Resource tree', x, y, cooldownMinutes: 240, yields: { wood: 3 }, action: 'gather' });
const deposit = (islandId: string, id: string, x: number, y: number): NodeDefinition => ({ id, islandId, kind: 'deposit', name: 'Stone deposit', x, y, cooldownMinutes: 240, yields: { stone: 2 }, action: 'gather' });
const crystalDeposit = (islandId: string, id: string, x: number, y: number): NodeDefinition => ({ id, islandId, kind: 'crystal', name: 'Crystal deposit', x, y, cooldownMinutes: 480, yields: { crystal: 1 }, action: 'gather' });
const hole = (islandId: string, id: string, x: number, y: number): NodeDefinition => ({ id, islandId, kind: 'hole', name: 'Ice fishing hole', x, y, cooldownMinutes: 30, yields: { fish: 2 }, action: 'fish' });
const digSite = (islandId: string, id: string, x: number, y: number): NodeDefinition => ({ id, islandId, kind: 'dig', name: 'Excavation site', x, y, cooldownMinutes: 480, yields: { stone: 2 }, action: 'dig' });

const branchPile = (islandId: string, id: string, x: number, y: number): NodeDefinition => ({ id, islandId, kind: 'branch', name: 'Fallen branches', x, y, cooldownMinutes: 45, yields: { branch: 2 }, action: 'gather' });
const berryBush = (islandId: string, id: string, x: number, y: number): NodeDefinition => ({ id, islandId, kind: 'bush', name: 'Berry bush', x, y, cooldownMinutes: 60, yields: { berry: 2 }, action: 'gather' });
const vein = (islandId: string, id: string, x: number, y: number): NodeDefinition => ({ id, islandId, kind: 'vein', name: 'Mineral vein', x, y, cooldownMinutes: 240, yields: { ore: 2 }, action: 'gather' });
const sandstone = (islandId: string, id: string, x: number, y: number): NodeDefinition => ({ id, islandId, kind: 'sandstone', name: 'Sandstone block', x, y, cooldownMinutes: 90, yields: { sandstone: 2 }, action: 'gather' });

export const NODES: NodeDefinition[] = [
  tree('forest', 'tree-1', 0, 0), tree('forest', 'tree-2', 1, 0), tree('forest', 'tree-3', 2, 0), tree('forest', 'tree-4', 3, 0),
  tree('forest', 'tree-5', 4, 0), tree('forest', 'tree-6', 5, 0), tree('forest', 'tree-7', 6, 0), tree('forest', 'tree-8', 7, 0),
  deposit('forest', 'rock-1', 0, 2), deposit('forest', 'rock-2', 1, 2), deposit('forest', 'rock-3', 2, 2), deposit('forest', 'rock-4', 3, 2), deposit('forest', 'rock-5', 4, 2),
  hole('snow', 'hole-1', 1, 3), hole('snow', 'hole-2', 3, 3), hole('snow', 'hole-3', 5, 3),
  digSite('snow', 'dig-1', 1, 5), digSite('snow', 'dig-2', 3, 5), digSite('snow', 'dig-3', 5, 5), digSite('snow', 'dig-4', 6, 6),
  crystalDeposit('crystal', 'crystal-1', 1, 2), crystalDeposit('crystal', 'crystal-2', 3, 2), crystalDeposit('crystal', 'crystal-3', 5, 2),
  crystalDeposit('crystal', 'crystal-4', 1, 5), crystalDeposit('crystal', 'crystal-5', 3, 5), crystalDeposit('crystal', 'crystal-6', 5, 5),
  // Batch 15 professions: tool-free entry points and the desert's own resources.
  branchPile('forest', 'branch-1', 0, 5), branchPile('forest', 'branch-2', 2, 6), branchPile('forest', 'branch-3', 4, 5),
  branchPile('forest', 'branch-4', 6, 6), branchPile('forest', 'branch-5', 7, 4), branchPile('forest', 'branch-6', 3, 7),
  berryBush('forest', 'bush-1', 1, 7), berryBush('forest', 'bush-2', 4, 7), berryBush('forest', 'bush-3', 6, 3),
  berryBush('forest', 'bush-4', 0, 3), berryBush('forest', 'bush-5', 7, 1),
  deposit('desert', 'rock-d1', 0, 1), deposit('desert', 'rock-d2', 2, 2), deposit('desert', 'rock-d3', 4, 1), deposit('desert', 'rock-d4', 6, 2),
  deposit('desert', 'rock-d5', 1, 4), deposit('desert', 'rock-d6', 5, 5), deposit('desert', 'rock-d7', 7, 6),
  vein('desert', 'vein-1', 3, 6), vein('desert', 'vein-2', 6, 4), vein('desert', 'vein-3', 0, 6),
  sandstone('desert', 'sand-1', 2, 7), sandstone('desert', 'sand-2', 4, 6), sandstone('desert', 'sand-3', 7, 3), sandstone('desert', 'sand-4', 1, 6)
];

export const nodesFor = (islandId: string): NodeDefinition[] => NODES.filter(node => node.islandId === islandId);

/** Nodes keep their listed tiles unless an older decoration already stands there. */
export function positionedNodes(state: AppState, islandId = state.islands.activeId): NodeDefinition[] {
  const taken = occupiedTiles(state, islandId);
  if (islandId === 'starter') for (const plot of farmPlots(state, islandId)) taken.add(`${plot.x},${plot.y}`);
  const used = new Set<string>();
  const spare = freeTiles(islandId, new Set([...taken, ...nodesFor(islandId).map(node => `${node.x},${node.y}`)]));
  return nodesFor(islandId).map(node => {
    let tile = { x: node.x, y: node.y };
    if (taken.has(`${tile.x},${tile.y}`) || used.has(`${tile.x},${tile.y}`)) {
      const next = spare.shift();
      if (next) tile = next;
    }
    used.add(`${tile.x},${tile.y}`);
    return { ...node, ...tile };
  });
}
export const nodeKey = (node: NodeDefinition): string => `${node.islandId}:${node.id}`;

export interface NodeState { ready: boolean; readyAt?: string; remainingMs: number; }

export function nodeState(state: AppState, node: NodeDefinition, now = new Date()): NodeState {
  const reset = work(state).nodes[nodeKey(node)];
  if (!reset) return { ready: true, remainingMs: 0 };
  const at = Date.parse(reset);
  if (Number.isNaN(at)) return { ready: true, remainingMs: 0 };
  const remainingMs = Math.max(0, Math.min(node.cooldownMinutes * 60_000, at - now.getTime()));
  return { ready: remainingMs <= 0, readyAt: reset, remainingMs };
}

/** Deterministic per-collection roll: the same catch/dig can never be rerolled by restarting. */
function roll(seed: string): number {
  let hash = 2166136261;
  for (let index = 0; index < seed.length; index++) { hash ^= seed.charCodeAt(index); hash = Math.imul(hash, 16777619); }
  return (hash >>> 0) % 1000 / 1000;
}

export interface CollectResult { state: AppState; gained: Partial<Record<ResourceId, number>>; message: string; }

export function collectNode(state: AppState, key: string, now = new Date()): CollectResult {
  const node = NODES.find(entry => nodeKey(entry) === key);
  if (!node) return { state, gained: {}, message: 'That resource is not on this island.' };
  const current = nodeState(state, node, now);
  if (!current.ready) return { state, gained: {}, message: `${node.name} is resting for another ${formatDuration(current.remainingMs)}.` };
  const resetAt = new Date(now.getTime() + node.cooldownMinutes * 60_000).toISOString();
  let gains: Partial<Record<ResourceId, number>> = { ...node.yields };
  let message = '';
  if (node.kind === 'hole') {
    const caught = 1 + Math.round(roll(`${key}:${resetAt}`));
    gains = { fish: caught };
    message = `Reeled in ${caught} fish.`;
  } else if (node.kind === 'dig') {
    const treasure = roll(`${key}:${resetAt}`) < 0.1;
    gains = treasure ? { stone: 5, wood: 3 } : { stone: 2 };
    message = treasure ? 'Found buried treasure: 5 stone and 3 timber.' : 'Dug out 2 stone.';
  } else if (node.kind === 'crystal') {
    message = 'Harvested 1 crystal.';
  } else if (node.kind === 'tree') {
    message = 'Collected 3 timber.';
  } else if (node.kind === 'branch') {
    message = 'Collected 2 branches.';
  } else if (node.kind === 'bush') {
    message = 'Gathered 2 berries.';
  } else if (node.kind === 'vein') {
    message = 'Mined 2 ore.';
  } else if (node.kind === 'sandstone') {
    message = 'Quarried 2 sandstone.';
  } else {
    message = 'Collected 2 stone.';
  }
  const granted = withResources(state, gains);
  const next = withWork(granted, {
    nodes: { ...work(state).nodes, [key]: resetAt },
    counts: { ...work(state).counts, gathered: work(state).counts.gathered + 1 },
    expeditions: progress(granted, node.action === 'fish' ? 'fish' : node.action === 'dig' ? 'dig' : 'gather')
  });
  return { state: next, gained: gains, message };
}

/* ------------------------------------------------------------------ expeditions (section 13) */

export interface ExpeditionDefinition { kind: string; name: string; islandId: string; energy: number; objectives: { kind: 'fish' | 'dig' | 'gather' | 'market' | 'craft'; label: string; target: number }[]; rewards: Partial<Record<ResourceId, number>>; }

export const EXPEDITIONS: ExpeditionDefinition[] = [
  { kind: 'pine-ridge', name: 'Pine Ridge', islandId: 'snow', energy: 1, objectives: [{ kind: 'gather', label: 'Gather at 2 nodes', target: 2 }], rewards: { wood: 4, stone: 2 } },
  { kind: 'frozen-shore', name: 'Frozen Shore', islandId: 'snow', energy: 2, objectives: [{ kind: 'fish', label: 'Catch 2 fish', target: 2 }], rewards: { fish: 4, stone: 4 } },
  { kind: 'ice-cave', name: 'Ice Cave', islandId: 'snow', energy: 3, objectives: [{ kind: 'dig', label: 'Dig 2 sites', target: 2 }], rewards: { stone: 6, crystal: 2 } }
];

export const ENERGY_CAP = 10;

export function activeExpedition(state: AppState): Expedition | undefined {
  return work(state).expeditions.find(entry => !entry.claimedAt) ?? undefined;
}

export function startExpedition(state: AppState, kind: string, now = new Date()): AppState {
  const definition = EXPEDITIONS.find(entry => entry.kind === kind);
  if (!definition || activeExpedition(state) || work(state).energy < definition.energy) return state;
  if (!state.islands.unlockedIds.includes(definition.islandId)) return state;
  const expedition: Expedition = {
    id: `expedition:${makeId()}`,
    kind: definition.kind,
    islandId: definition.islandId,
    startedAt: now.toISOString(),
    objectives: definition.objectives.map(objective => ({ kind: objective.kind, target: objective.target })),
    progress: Object.fromEntries(definition.objectives.map(objective => [objective.kind, 0]))
  };
  return withWork(state, { expeditions: [...work(state).expeditions, expedition], energy: work(state).energy - definition.energy });
}

function progress(state: AppState, kind: Expedition['objectives'][number]['kind']): Expedition[] {
  const active = activeExpedition(state);
  if (!active) return work(state).expeditions;
  if (!active.objectives.some(objective => objective.kind === kind)) return work(state).expeditions;
  return work(state).expeditions.map(entry => {
    if (entry.id !== active.id) return entry;
    const target = entry.objectives.find(objective => objective.kind === kind)?.target ?? 0;
    return { ...entry, progress: { ...entry.progress, [kind]: Math.min(target, (entry.progress[kind] ?? 0) + 1) } };
  });
}

export function expeditionComplete(expedition: Expedition): boolean {
  return expedition.objectives.every(objective => (expedition.progress[objective.kind] ?? 0) >= objective.target);
}

export function claimExpedition(state: AppState, now = new Date()): AppState {
  const active = activeExpedition(state);
  if (!active || !expeditionComplete(active)) return state;
  const definition = EXPEDITIONS.find(entry => entry.kind === active.kind);
  if (!definition) return state;
  const granted = withResources(state, definition.rewards);
  return withWork(granted, { expeditions: work(state).expeditions.map(entry => entry.id === active.id ? { ...entry, claimedAt: now.toISOString() } : entry) });
}

export function abandonExpedition(state: AppState): AppState {
  const active = activeExpedition(state);
  if (!active) return state;
  return withWork(state, { expeditions: work(state).expeditions.filter(entry => entry.id !== active.id) });
}

/** +1 energy per habit per day (capped) and +1 on the first Snow visit of the day. */
export function grantHabitEnergy(state: AppState, habitId: string, now = new Date()): AppState {
  const day = localDate(now);
  const granted = work(state).habitEnergy;
  if (!habitId || granted[habitId] === day || work(state).energy >= ENERGY_CAP) return state;
  return withWork(state, { energy: Math.min(ENERGY_CAP, work(state).energy + 1), habitEnergy: { ...granted, [habitId]: day } });
}

export function grantSnowVisitEnergy(state: AppState, now = new Date()): AppState {
  const day = localDate(now);
  const granted = work(state).habitEnergy;
  if (state.islands.activeId !== 'snow' || granted['snow-visit'] === day || work(state).energy >= ENERGY_CAP) return state;
  return withWork(state, { energy: Math.min(ENERGY_CAP, work(state).energy + 1), habitEnergy: { ...granted, 'snow-visit': day } });
}

/* ------------------------------------------------------------------ economy: market, forge, upgrades */

export interface ExchangeDefinition { id: string; label: string; give: Partial<Record<ResourceId, number>>; get: Partial<Record<ResourceId, number>>; }
export const EXCHANGES: ExchangeDefinition[] = [
  { id: 'wheat-wood', label: '5 wheat → 2 timber', give: { wheat: 5 }, get: { wood: 2 } },
  { id: 'carrot-stone', label: '4 carrots → 2 stone', give: { carrot: 4 }, get: { stone: 2 } },
  { id: 'pumpkin-wood', label: '2 pumpkins → 3 timber', give: { pumpkin: 2 }, get: { wood: 3 } },
  { id: 'fish-stone', label: '3 fish → 4 stone', give: { fish: 3 }, get: { stone: 4 } }
];

export const MARKET_DECORATIONS: { itemId: string; price: number }[] = [
  { itemId: 'clay-pot', price: 60 },
  { itemId: 'desert-palm', price: 150 },
  { itemId: 'market-awning', price: 220 },
  { itemId: 'sandstone-arch', price: 300 }
];

export interface RecipeDefinition { id: string; name: string; itemId: string; cost: Partial<Record<ResourceId, number>>; station: 'forge' | 'crystal'; }

export const RECIPES: RecipeDefinition[] = [
  { id: 'reinforced-fence', name: 'Reinforced fence', itemId: 'reinforced-fence', cost: { wood: 6, stone: 4 }, station: 'forge' },
  { id: 'forge-lamp', name: 'Forge lamp', itemId: 'forge-lamp', cost: { wood: 4, stone: 3 }, station: 'forge' },
  { id: 'crystal-pedestal', name: 'Crystal pedestal', itemId: 'crystal-pedestal', cost: { stone: 8, crystal: 3 }, station: 'forge' },
  { id: 'crystal-tree', name: 'Crystal tree', itemId: 'crystal-tree', cost: { crystal: 12, stone: 4 }, station: 'crystal' },
  { id: 'glowing-fountain', name: 'Glowing fountain', itemId: 'glowing-fountain', cost: { crystal: 15, stone: 10 }, station: 'crystal' },
  { id: 'crystal-lamp', name: 'Crystal lamp', itemId: 'crystal-lamp', cost: { crystal: 6, stone: 3 }, station: 'crystal' },
  { id: 'crystal-monument', name: 'Crystal monument', itemId: 'crystal-monument', cost: { crystal: 20, stone: 15 }, station: 'crystal' }
];

export function canAfford(state: AppState, cost: Partial<Record<ResourceId, number>>): boolean {
  const resources = work(state).resources;
  return Object.entries(cost).every(([key, value]) => (resources[key as ResourceId] ?? 0) >= (value ?? 0));
}

export function missingText(state: AppState, cost: Partial<Record<ResourceId, number>>): string {
  const resources = work(state).resources;
  return Object.entries(cost)
    .filter(([key, value]) => (resources[key as ResourceId] ?? 0) < (value ?? 0))
    .map(([key, value]) => `${(value ?? 0) - (resources[key as ResourceId] ?? 0)} more ${resourceName(key as ResourceId)}`)
    .join(', ');
}

function spend(state: AppState, cost: Partial<Record<ResourceId, number>>): AppState {
  return withResources(state, Object.fromEntries(Object.entries(cost).map(([key, value]) => [key, -(value ?? 0)])) as Partial<Record<ResourceId, number>>);
}

function grantItem(state: AppState, itemId: string, source: InventoryItem['source'], now = new Date()): AppState {
  const item = catalogueItem(itemId);
  if (!item) return state;
  const instance: InventoryItem = { id: `owned:${makeId()}`, itemId, purchasedAt: now.toISOString(), source };
  return { ...state, inventory: [...state.inventory, instance] };
}

/** Coins only ever move through the reward ledger (R19 / economy rule). */
function spendCoins(state: AppState, amount: number, title: string, now = new Date()): AppState {
  if (amount <= 0 || state.rewards.coins < amount) return state;
  const id = `world:${makeId()}`;
  const transaction: CoinTransaction = { id, kind: 'world', date: localDate(now), amount: -amount, balanceAfter: state.rewards.coins - amount, at: now.toISOString(), title };
  return { ...state, rewards: { ...state.rewards, coins: state.rewards.coins - amount, ledger: [...state.rewards.ledger, transaction] } };
}

export function exchangeResources(state: AppState, id: string): AppState {
  const exchange = EXCHANGES.find(entry => entry.id === id);
  if (!exchange || !canAfford(state, exchange.give)) return state;
  const spent = spend(state, exchange.give);
  const gained = withResources(spent, exchange.get);
  return withWork(gained, { counts: { ...work(state).counts, traded: work(state).counts.traded + 1 }, expeditions: progress(gained, 'market') });
}

export function buyMarketDecoration(state: AppState, itemId: string, now = new Date()): AppState {
  const entry = MARKET_DECORATIONS.find(row => row.itemId === itemId);
  if (!entry || !catalogueItem(itemId) || state.rewards.coins < entry.price) return state;
  const paid = spendCoins(state, entry.price, `Market: ${catalogueItem(itemId)!.name}`, now);
  if (paid === state) return state;
  return withWork(grantItem(paid, itemId, 'market', now), { counts: { ...work(state).counts, traded: work(state).counts.traded + 1 } });
}

export function craftRecipe(state: AppState, id: string, now = new Date()): AppState {
  const recipe = RECIPES.find(entry => entry.id === id);
  if (!recipe || !canAfford(state, recipe.cost)) return state;
  const crafted = withWork(grantItem(spend(state, recipe.cost), recipe.itemId, 'craft', now), { counts: { ...work(state).counts, crafted: work(state).counts.crafted + 1 } });
  return withWork(crafted, { expeditions: progress(crafted, 'craft') });
}

export interface UpgradeCost { coins: number; resources: Partial<Record<ResourceId, number>>; }
export const INSTANCE_MAX_LEVEL = 3;
export const instanceUpgradeCost = (level: number): UpgradeCost | undefined => level === 1 ? { coins: 200, resources: { wood: 10, stone: 8 } } : level === 2 ? { coins: 500, resources: { wood: 20, stone: 15 } } : undefined;

export function upgradeInstance(state: AppState, inventoryId: string, now = new Date()): AppState {
  const item = ownedItem(state, inventoryId);
  if (!item) return state;
  const level = item.level ?? 1;
  const cost = instanceUpgradeCost(level);
  if (!cost || state.rewards.coins < cost.coins || !canAfford(state, cost.resources)) return state;
  const paid = spendCoins(state, cost.coins, `Upgrade: ${catalogueItem(item.itemId)?.name ?? item.itemId}`, now);
  if (paid === state) return state;
  const spent = spend(paid, cost.resources);
  return { ...spent, inventory: spent.inventory.map(entry => entry.id === inventoryId ? { ...entry, level: level + 1 } : entry) };
}

/* ------------------------------------------------------------------ crystal transformation */

export const TRANSFORM_COST: Partial<Record<ResourceId, number>> = { crystal: 5 };

export const TRANSFORM_TARGETS: { target: string; match: RegExp; label: string }[] = [
  { target: 'crystal-tree', match: /tree|pine|oak|maple|sakura|topiary|fern/i, label: 'Crystal tree' },
  { target: 'glowing-fountain', match: /pond|fountain|waterfall|well/i, label: 'Glowing fountain' },
  { target: 'crystal-lamp', match: /lantern|lamp|sign/i, label: 'Crystal lamp' },
  { target: 'crystal-monument', match: /statue|monument|obelisk|arch|tower|temple|caravan/i, label: 'Crystal monument' }
];

export function transformTarget(itemId: string): string | undefined {
  const item = catalogueItem(itemId);
  if (!item || itemId.startsWith('crystal-') || itemId === 'glowing-fountain') return undefined;
  return TRANSFORM_TARGETS.find(entry => entry.match.test(itemId))?.target;
}

/**
 * Crystal transformation keeps the instance id, ownership and placement, and records the original
 * object so the change is auditable. One-way by design (R15-04).
 */
export function transformInstance(state: AppState, inventoryId: string, now = new Date()): AppState {
  const item = ownedItem(state, inventoryId);
  if (!item) return state;
  const target = transformTarget(item.itemId);
  if (!target || !canAfford(state, TRANSFORM_COST)) return state;
  const spent = spend(state, TRANSFORM_COST);
  return {
    ...spent,
    inventory: spent.inventory.map(entry => entry.id === inventoryId
      ? { ...entry, itemId: target, originalItemId: entry.originalItemId ?? entry.itemId, transformedAt: now.toISOString() }
      : entry),
    world: { ...spent.world, work: { ...work(spent), counts: { ...work(state).counts, transformed: work(state).counts.transformed + 1 } } }
  };
}

/* ------------------------------------------------------------------ travel */

export function travelTo(state: AppState, islandId: string): AppState {
  if (!state.islands.unlockedIds.includes(islandId) || state.islands.activeId === islandId) return state;
  return grantSnowVisitEnergy(selectIsland(state, islandId));
}

/* ------------------------------------------------------------------ blocked scenery tiles */

/** Farmland, resource nodes and stations are scenery: decorations cannot be placed on their tiles. */
export function worldBlockedTile(state: AppState, x: number, y: number, islandId = state.islands.activeId): boolean {
  if (islandId === 'starter' && farmPlots(state, islandId).some(plot => plot.x === x && plot.y === y)) return true;
  return positionedNodes(state, islandId).some(node => node.x === x && node.y === y);
}

export function islandTheme(id: string): string {
  return islandDefinition(id)?.theme ?? 'green';
}

export function unlockedIslands(state: AppState): { id: string; name: string; unlocked: boolean }[] {
  return ISLANDS.map(island => ({ id: island.id, name: island.name, unlocked: state.islands.unlockedIds.includes(island.id) }));
}

/* ------------------------------------------------------------------ one dispatcher for the UI */

export interface WorkResult { state: AppState; message: string; ok: boolean; }

/**
 * Batch 15: work is a state machine. This synchronous entry point is a compatibility wrapper for
 * callers written against Batch 12 — it delegates to beginActivity/claimActivity and fast-forwards
 * the interaction clock. The in-world drawer never uses it: it begins, waits and claims in real time.
 */
export { runWorkAction } from './work';

/** Habit hook: growth boost and expedition energy, each limited to once per habit per day. */
export function applyHabitEffects(state: AppState, habitId: string, now = new Date()): AppState {
  return grantHabitEnergy(applyHabitBoost(state, habitId, now), habitId, now);
}

