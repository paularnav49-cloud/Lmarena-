// Batch 12 · Section 16: one reusable interaction system.
// Every world object — fields, trees, rocks, ice, dig sites, stations and portals — advertises the same
// contract, so the HUD button, keyboard shortcut and tap handler all resolve interactions identically.
import type { AppState } from '../types';
import type { Interactable } from './types';
import { distance2D, portalAt, worldIsland, WORLD_ZONES } from './layout';
import { plotsOn, plotStage } from './farming';
import { nodeReady, nodesOn, fishingReady, digReady } from './gathering';
import { CROPS } from './definitions';

export const INTERACT_RANGE = 3.4;

export interface WorldInteractable extends Interactable {
  kind: 'farm' | 'tree' | 'stone' | 'fishing' | 'dig' | 'market' | 'forge' | 'upgrade' | 'crystal-forge' | 'expedition' | 'portal' | 'home';
  action: string;
  payload: Record<string, string>;
  x: number;
  z: number;
}

function availability(ok: boolean, reason?: string): { ok: boolean; reason?: string } {
  return ok ? { ok: true } : { ok: false, reason };
}

function station(id: string, kind: WorldInteractable['kind'], label: string, prompt: string, modalId: string, action: string): WorldInteractable | null {
  const zone = WORLD_ZONES.find(entry => entry.id === id);
  if (!zone) return null;
  return {
    id: `station:${id}`, islandId: zone.islandId, kind, label,
    position: { x: zone.x, z: zone.z }, x: zone.x, z: zone.z, range: zone.radius + 2.2,
    promptText: () => prompt, modalId, action, payload: {},
    isAvailable: state => availability(state.world.currentIslandId === zone.islandId, 'Travel to this island first.')
  };
}

// The full list for the current island (the renderer and the "nearest" resolver share it).
export function interactables(state: AppState): WorldInteractable[] {
  const world = state.world;
  const islandId = world.currentIslandId;
  const now = Date.now();
  const list: WorldInteractable[] = [];

  for (const plot of plotsOn(world, islandId)) {
    const stage = plotStage(plot, now);
    const cropName = plot.crop ? CROPS[plot.crop].name : 'field';
    const ready = plot.state === 'READY' || stage === 3;
    const empty = plot.state === 'EMPTY';
    list.push({
      id: `farm:${plot.id}`, islandId, kind: 'farm', label: empty ? 'Empty field' : `${cropName} field`,
      position: plot.position, x: plot.position.x, z: plot.position.z, range: INTERACT_RANGE,
      promptText: () => empty ? 'Plant a seed' : ready ? `Harvest ${cropName.toLowerCase()}` : 'Water the crop',
      modalId: 'world-farm', action: empty ? 'world-plant' : ready ? 'world-harvest' : 'world-water',
      payload: { plotId: plot.id, ...(plot.crop ? { crop: plot.crop } : {}) },
      isAvailable: () => availability(empty || ready || plot.state === 'PLANTED' || plot.state === 'GROWING')
    });
  }

  for (const node of nodesOn(world, islandId)) {
    const ready = nodeReady(node, now);
    list.push({
      id: `node:${node.id}`, islandId, kind: node.kind, label: node.kind === 'tree' ? 'Tree' : 'Rock',
      position: node.position, x: node.position.x, z: node.position.z, range: INTERACT_RANGE,
      promptText: () => node.kind === 'tree' ? 'Chop for wood' : 'Mine for stone',
      modalId: 'world-gather', action: 'world-gather', payload: { nodeId: node.id },
      isAvailable: () => availability(ready, node.kind === 'tree' ? 'This tree is regrowing.' : 'This rock is settling.')
    });
  }

  for (const hole of world.fishing) {
    list.push({
      id: `fishing:${hole.id}`, islandId: 'snow', kind: 'fishing', label: 'Fishing hole',
      position: hole.position, x: hole.position.x, z: hole.position.z, range: INTERACT_RANGE,
      promptText: () => 'Fish through the ice', modalId: 'world-fishing', action: 'world-fish', payload: { holeId: hole.id },
      isAvailable: state => availability(state.world.currentIslandId === 'snow' && fishingReady(hole, now), fishingReady(hole, now) ? 'Travel to Snow Island first.' : 'The fish are resting.')
    });
  }

  for (const site of world.excavation) {
    list.push({
      id: `dig:${site.id}`, islandId: 'snow', kind: 'dig', label: site.treasure ? 'Glinting snow' : 'Dig site',
      position: site.position, x: site.position.x, z: site.position.z, range: INTERACT_RANGE,
      promptText: () => 'Dig in the snow', modalId: 'world-dig', action: 'world-dig', payload: { siteId: site.id },
      isAvailable: state => availability(state.world.currentIslandId === 'snow' && digReady(site, now), digReady(site, now) ? 'Travel to Snow Island first.' : 'This site is cleared.')
    });
  }

  const stations = [
    station('market', 'market', 'Marketplace', 'Trade resources', 'world-market', 'world-open-market'),
    station('trading-post', 'market', 'Trading post', 'Trade resources', 'world-market', 'world-open-market'),
    station('forge', 'forge', 'Volcanic forge', 'Craft at the forge', 'world-craft', 'world-open-craft'),
    station('upgrade-station', 'upgrade', 'Upgrade station', 'Upgrade an object', 'world-upgrade', 'world-open-upgrade'),
    station('crystal-forge', 'crystal-forge', 'Crystal forge', 'Transform an object', 'world-transform', 'world-open-transform'),
    station('expedition-camp', 'expedition', 'Expedition camp', 'Start an expedition', 'world-expedition', 'world-open-expedition'),
    station('portal-hub', 'portal', 'Portal hub', 'Fast travel', 'world-travel', 'world-open-travel'),
    station('home', 'home', 'Home cottage', 'Check your farm', 'world-farm', 'world-open-farm')
  ].filter((entry): entry is WorldInteractable => entry !== null);
  for (const entry of stations) {
    if (entry.islandId !== islandId) continue;
    const extra = entry.kind === 'forge' ? availability(world.unlockedIds.includes('volcanic'), 'Unlock Volcanic Island.')
      : entry.kind === 'crystal-forge' ? availability(world.unlockedIds.includes('crystal'), 'Unlock Crystal Island.')
        : entry.kind === 'market' ? availability(world.unlockedIds.includes('desert'), 'Unlock Desert Island.')
          : entry.kind === 'expedition' ? availability(world.unlockedIds.includes('snow'), 'Unlock Snow Island.')
            : availability(true);
    list.push({ ...entry, isAvailable: () => extra });
  }

  // Portal pad interactions map onto fast travel for any unlocked destination.
  const portal = portalAt(world.player.position.x, world.player.position.z, world.unlockedIds);
  if (portal) {
    list.push({
      id: `portal:${portal.id}`, islandId: portal.from, kind: 'portal', label: worldIsland(portal.to)?.name ?? 'Portal',
      position: portal.arrival, x: portal.arrival.x, z: portal.arrival.z, range: 4,
      promptText: () => `Travel to ${worldIsland(portal.to)?.name ?? 'the next island'}`,
      modalId: 'world-travel', action: 'world-travel-portal', payload: { islandId: portal.to },
      isAvailable: () => availability(world.unlockedIds.includes(portal.to), 'That island is still locked.')
    });
  }

  return list;
}

export function nearestInteractable(state: AppState, maxRange = INTERACT_RANGE): WorldInteractable | undefined {
  const { x, z } = state.world.player.position;
  const islandId = state.world.currentIslandId;
  return interactables(state)
    .filter(entry => entry.islandId === islandId)
    .map(entry => ({ entry, distance: distance2D(entry.x, entry.z, x, z) }))
    .filter(item => item.distance <= Math.min(maxRange, item.entry.range))
    .sort((a, b) => a.distance - b.distance)[0]?.entry;
}

// Distance for the proximity highlight ring used by the renderer.
export function nearInteractables(state: AppState, maxRange = INTERACT_RANGE): WorldInteractable[] {
  const { x, z } = state.world.player.position;
  return interactables(state)
    .filter(entry => entry.islandId === state.world.currentIslandId && distance2D(entry.x, entry.z, x, z) <= Math.max(maxRange, entry.range))
    .sort((a, b) => distance2D(a.x, a.z, x, z) - distance2D(b.x, b.z, x, z));
}
