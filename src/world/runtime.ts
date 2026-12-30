// Batch 12 · Section 20: frame-independent world ticking.
// One function advances every timestamp-driven system; callers decide how often to persist, which keeps
// the main thread cheap on low-end Android hardware.
import type { AppState } from '../types';
import { tickFarm } from './farming';
import { tickGathering } from './gathering';
import { advanceEnvironment, regenEnergy } from './environment';

export const WORLD_TICK_MS = 15000;

export function advanceWorld(state: AppState, now = new Date()): AppState {
  let next = tickFarm(state, now);
  next = tickGathering(next, now);
  next = advanceEnvironment(next, now);
  next = regenEnergy(next, now);
  return next;
}

// Cheap fingerprint used to skip redundant saves when nothing time-driven changed.
export function worldFingerprint(state: AppState): string {
  const world = state.world;
  return [
    world.weather.type, world.weather.until, world.currentIslandId,
    world.farm.map(plot => `${plot.id}:${plot.state}:${plot.readyAt ?? 0}`).join(','),
    world.nodes.map(node => `${node.id}:${node.resetAt ?? 0}`).join(','),
    world.fishing.map(hole => `${hole.id}:${hole.resetAt ?? 0}`).join(','),
    world.excavation.map(site => `${site.id}:${site.resetAt ?? 0}`).join(','),
    Math.round(world.resources.energy), Math.round(world.energyAt ?? 0)
  ].join('|');
}

export interface TickScheduler { start(): void; stop(): void; }

// Minimal scheduler abstraction so the same loop can be driven by rAF, setInterval or a test clock.
export function createTickLoop(onTick: () => void, intervalMs = WORLD_TICK_MS, schedule: (fn: () => void, ms: number) => number = (fn, ms) => setInterval(fn, ms) as unknown as number, cancel: (handle: number) => void = handle => clearInterval(handle)): TickScheduler {
  let handle: number | null = null;
  return {
    start() { if (handle === null) handle = schedule(onTick, intervalMs); },
    stop() { if (handle !== null) { cancel(handle); handle = null; } }
  };
}
