// Batch 12 · Sections 11 and 13: forest resource collection, ice fishing and excavation.
// Every node uses a reset timestamp instead of a fake cooldown counter, so it regenerates correctly
// across restarts and long offline periods.
import type { AppState } from '../types';
import type { DigSite, FishingHole, ResourceNode } from './types';
import { DIG_COOLDOWN_MS, FISHING_COOLDOWN_MS, FOREST_REGEN_MS } from './definitions';
import { distance2D } from './layout';
import { withWorld } from './inventory';
import { addResources } from './economy';

export const GATHER_RADIUS = 3.2;
export const GATHER_YIELD = { tree: 3, stone: 2 } as const;
export const FISH_YIELD = 2;
export const DIG_YIELD = { stone: 3 } as const;

export function nodesOn(world: import('./types').WorldState, islandId = world.currentIslandId): ResourceNode[] {
  return world.nodes.filter(node => node.islandId === islandId);
}

export function nodeReady(node: ResourceNode, now: number): boolean {
  return node.resetAt === undefined || now >= node.resetAt;
}

export function fishingReady(hole: FishingHole, now: number): boolean {
  return hole.resetAt === undefined || now >= hole.resetAt;
}

export function digReady(site: DigSite, now: number): boolean {
  return site.resetAt === undefined || now >= site.resetAt;
}

export function nearestNode(world: import('./types').WorldState, x: number, z: number, radius = GATHER_RADIUS): ResourceNode | undefined {
  return nodesOn(world).filter(node => distance2D(node.position.x, node.position.z, x, z) <= radius)
    .sort((a, b) => distance2D(a.position.x, a.position.z, x, z) - distance2D(b.position.x, b.position.z, x, z))[0];
}

export function nearestFishingHole(world: import('./types').WorldState, x: number, z: number, radius = GATHER_RADIUS): FishingHole | undefined {
  return world.fishing.filter(hole => distance2D(hole.position.x, hole.position.z, x, z) <= radius)
    .sort((a, b) => distance2D(a.position.x, a.position.z, x, z) - distance2D(b.position.x, b.position.z, x, z))[0];
}

export function nearestDigSite(world: import('./types').WorldState, x: number, z: number, radius = GATHER_RADIUS): DigSite | undefined {
  return world.excavation.filter(site => distance2D(site.position.x, site.position.z, x, z) <= radius)
    .sort((a, b) => distance2D(a.position.x, a.position.z, x, z) - distance2D(b.position.x, b.position.z, x, z))[0];
}

export function gather(state: AppState, nodeId: string, now = new Date()): { state: AppState; message: string; harvested: boolean } {
  const world = state.world;
  const node = world.nodes.find(item => item.id === nodeId);
  if (!node) return { state, message: 'That resource is not here.', harvested: false };
  if (node.islandId !== world.currentIslandId) return { state, message: 'Travel to that island to gather there.', harvested: false };
  if (!nodeReady(node, now.getTime())) {
    const minutes = Math.max(1, Math.ceil(((node.resetAt ?? 0) - now.getTime()) / 60000));
    return { state, message: `This ${node.kind === 'tree' ? 'tree is resting' : 'rock is settling'} — try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`, harvested: false };
  }
  const amount = GATHER_YIELD[node.kind];
  const key = node.kind === 'tree' ? 'wood' : 'stone';
  const nodes = world.nodes.map(item => item.id === nodeId ? { ...item, resetAt: now.getTime() + FOREST_REGEN_MS } : item);
  const next = withWorld(state, { ...world, nodes, resources: addResources(world.resources, { [key]: amount }) });
  return { state: next, message: `Collected ${amount} ${key}. The forest regrows on its own.`, harvested: true };
}

export function fish(state: AppState, holeId: string, now = new Date()): { state: AppState; message: string; caught: boolean } {
  const world = state.world;
  const hole = world.fishing.find(item => item.id === holeId);
  if (!hole) return { state, message: 'No fishing hole here.', caught: false };
  if (!fishingReady(hole, now.getTime())) {
    const minutes = Math.max(1, Math.ceil(((hole.resetAt ?? 0) - now.getTime()) / 60000));
    return { state, message: `The ice is still — fish again in ${minutes} minute${minutes === 1 ? '' : 's'}.`, caught: false };
  }
  const fishing = world.fishing.map(item => item.id === holeId ? { ...item, resetAt: now.getTime() + FISHING_COOLDOWN_MS } : item);
  const next = withWorld(state, { ...world, fishing, resources: addResources(world.resources, { fish: FISH_YIELD }) });
  return { state: next, message: `Caught ${FISH_YIELD} fish.`, caught: true };
}

export function dig(state: AppState, siteId: string, now = new Date()): { state: AppState; message: string; found: boolean } {
  const world = state.world;
  const site = world.excavation.find(item => item.id === siteId);
  if (!site) return { state, message: 'Nothing to dig here.', found: false };
  if (!digReady(site, now.getTime())) {
    const minutes = Math.max(1, Math.ceil(((site.resetAt ?? 0) - now.getTime()) / 60000));
    return { state, message: `This site is cleared — it refills in ${minutes} minute${minutes === 1 ? '' : 's'}.`, found: false };
  }
  const treasure = site.treasure === true;
  const excavation = world.excavation.map(item => item.id === siteId ? { ...item, resetAt: now.getTime() + DIG_COOLDOWN_MS } : item);
  const gain = treasure ? { stone: 2, crystal: 1 } : { ...DIG_YIELD };
  const next = withWorld(state, { ...world, excavation, resources: addResources(world.resources, gain) });
  return { state: next, message: treasure ? 'Found buried crystal!' : 'Dug up stone.', found: true };
}

// Regeneration sweep; also reports whether anything changed so callers can skip a save.
export function tickGathering(state: AppState, now = new Date()): AppState {
  const world = state.world;
  const at = now.getTime();
  let changed = false;
  const nodes = world.nodes.map(node => {
    if (node.resetAt !== undefined && at >= node.resetAt) { changed = true; const copy = { ...node }; delete copy.resetAt; return copy; }
    return node;
  });
  const fishing = world.fishing.map(hole => {
    if (hole.resetAt !== undefined && at >= hole.resetAt) { changed = true; const copy = { ...hole }; delete copy.resetAt; return copy; }
    return hole;
  });
  const excavation = world.excavation.map(site => {
    if (site.resetAt !== undefined && at >= site.resetAt) { changed = true; const copy = { ...site }; delete copy.resetAt; return copy; }
    return site;
  });
  return changed ? withWorld(state, { ...world, nodes, fishing, excavation }) : state;
}
