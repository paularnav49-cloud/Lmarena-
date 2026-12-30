// Batch 12 · Section 10: Starter Island home and farming loop.
// Farm plots live in the single world save, grow from wall-clock timestamps (so offline growth works),
// and are boosted by genuine habit completions instead of a separate reward timer.
import type { AppState } from '../types';
import type { CropType, FarmPlot, WorldState } from './types';
import { CROPS, HABIT_GROWTH_BOOST_MS } from './definitions';
import { distance2D } from './layout';
import { withWorld } from './inventory';
import { addResources, spendResources } from './economy';

export const PLANT_COST = { wheat: 0, carrot: 0, pumpkin: 0 } as const;
export const HARVEST_RADIUS = 3.2;

export function plotsOn(world: WorldState, islandId = world.currentIslandId): FarmPlot[] {
  return world.farm.filter(plot => plot.islandId === islandId);
}

export function plotById(world: WorldState, plotId: string): FarmPlot | undefined {
  return world.farm.find(plot => plot.id === plotId);
}

export function cropReadyAt(crop: CropType, plantedAt: number, boostMs = 0): number {
  const duration = CROPS[crop].durationMs;
  return plantedAt + Math.max(1000, duration - boostMs);
}

// Growth stage 0..1 is derived from timestamps; nothing is stored per frame.
export function growthProgress(plot: FarmPlot, now: number): number {
  if (plot.state === 'EMPTY') return 0;
  if (plot.state === 'READY') return 1;
  if (!plot.readyAt) return 0;
  const start = plot.wateredAt ?? plot.readyAt - (plot.crop ? CROPS[plot.crop].durationMs : 0);
  const span = plot.readyAt - start;
  if (span <= 0) return 1;
  return Math.max(0, Math.min(1, (now - start) / span));
}

export function plotStage(plot: FarmPlot, now: number): 0 | 1 | 2 | 3 {
  if (plot.state === 'EMPTY') return 0;
  if (plot.state === 'READY' || (plot.readyAt !== undefined && now >= plot.readyAt)) return 3;
  const p = growthProgress(plot, now);
  return p < 0.34 ? 1 : 2;
}

export function nearestPlot(world: WorldState, x: number, z: number, radius = HARVEST_RADIUS): FarmPlot | undefined {
  return plotsOn(world, world.currentIslandId)
    .filter(plot => distance2D(plot.position.x, plot.position.z, x, z) <= radius)
    .sort((a, b) => distance2D(a.position.x, a.position.z, x, z) - distance2D(b.position.x, b.position.z, x, z))[0];
}

export function plant(state: AppState, plotId: string, crop: CropType, now = new Date()): { state: AppState; message: string } {
  const world = state.world;
  const plot = plotById(world, plotId);
  if (!plot) return { state, message: 'That field is not on this island.' };
  if (plot.islandId !== world.currentIslandId) return { state, message: 'Travel to that island to work its soil.' };
  if (plot.state !== 'EMPTY') return { state, message: 'Something is already growing here.' };
  if (!CROPS[crop]) return { state, message: 'That seed is not available.' };
  const at = now.getTime();
  const farm = world.farm.map(item => item.id === plotId
    ? { ...item, crop, state: 'PLANTED' as const, wateredAt: at, readyAt: cropReadyAt(crop, at), boostedBy: [] }
    : item);
  return { state: withWorld(state, { ...world, farm }), message: `${CROPS[crop].name} planted. It keeps growing while the app is closed.` };
}

// Watering is free and simply refreshes the growth window of a planted crop.
export function water(state: AppState, plotId: string, now = new Date()): { state: AppState; message: string } {
  const world = state.world;
  const plot = plotById(world, plotId);
  if (!plot) return { state, message: 'That field is not on this island.' };
  if (plot.state === 'EMPTY') return { state, message: 'Plant a seed first.' };
  if (plot.state === 'READY') return { state, message: 'This crop is already ready to harvest.' };
  const at = now.getTime();
  const farm = world.farm.map(item => item.id === plotId ? { ...item, wateredAt: at, state: 'GROWING' as const } : item);
  return { state: withWorld(state, { ...world, farm }), message: 'Watered. The soil is dark and happy.' };
}

export function harvest(state: AppState, plotId: string, now = new Date()): { state: AppState; message: string } {
  const world = state.world;
  const plot = plotById(world, plotId);
  if (!plot) return { state, message: 'That field is not on this island.' };
  if (plot.state === 'EMPTY' || !plot.crop) return { state, message: 'Nothing is planted in this field.' };
  if (plot.readyAt !== undefined && now.getTime() < plot.readyAt && plot.state !== 'READY') {
    const minutes = Math.max(1, Math.ceil((plot.readyAt - now.getTime()) / 60000));
    return { state, message: `Not ready yet — about ${minutes} more minute${minutes === 1 ? '' : 's'}.` };
  }
  const crop = plot.crop;
  const amount = CROPS[crop].yield;
  const farm = world.farm.map(item => item.id === plotId ? { id: item.id, islandId: item.islandId, position: item.position, state: 'EMPTY' as const } : item);
  const next = withWorld(state, { ...world, farm, resources: addResources(world.resources, { [crop]: amount }) });
  return { state: next, message: `Harvested ${amount} ${CROPS[crop].name.toLowerCase()}.` };
}

// Called once per genuine habit completion. Only crops that are actively growing are helped, and each
// reward key is applied at most once per planting.
export function boostFarmWithHabit(state: AppState, rewardKey: string, now = new Date()): AppState {
  const world = state.world;
  if (!rewardKey || world.rewardKeys.includes(rewardKey)) return state;
  let changed = false;
  const farm = world.farm.map(plot => {
    if (plot.state !== 'PLANTED' && plot.state !== 'GROWING') return plot;
    if (!plot.crop || !plot.readyAt) return plot;
    if ((plot.boostedBy ?? []).includes(rewardKey)) return plot;
    changed = true;
    return {
      ...plot,
      readyAt: Math.max(now.getTime(), plot.readyAt - HABIT_GROWTH_BOOST_MS),
      boostedBy: [...(plot.boostedBy ?? []), rewardKey]
    };
  });
  if (!changed) return state;
  return withWorld(state, { ...world, farm, rewardKeys: [...world.rewardKeys, rewardKey] });
}

// Timestamp sweep: flips mature crops to READY so a reload or a long absence shows the true state.
export function tickFarm(state: AppState, now = new Date()): AppState {
  const world = state.world;
  let changed = false;
  const farm = world.farm.map(plot => {
    if (plot.state === 'EMPTY' || plot.state === 'READY') return plot;
    if (plot.readyAt !== undefined && now.getTime() >= plot.readyAt) { changed = true; return { ...plot, state: 'READY' as const }; }
    return plot;
  });
  return changed ? withWorld(state, { ...world, farm }) : state;
}

export function seedOptions(): { crop: CropType; name: string; durationMs: number; yield: number; cost: number }[] {
  return (Object.keys(CROPS) as CropType[]).map(crop => ({ crop, name: CROPS[crop].name, durationMs: CROPS[crop].durationMs, yield: CROPS[crop].yield, cost: PLANT_COST[crop] }));
}

export { spendResources };
