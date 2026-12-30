// Batch 12 · Section 3: locked island barriers and the purchase approach.
// The barrier itself is collision handled by the layout module; this module only reports which locked
// destination the player is standing in front of so the UI can offer a purchase exactly once.
import type { AppState } from '../types';
import { BRIDGES, PORTALS, barrierForBridge, distance2D } from './layout';

export interface BarrierEncounter {
  id: string;
  islandId: string;      // island the player is standing on
  destinationId: string; // locked island on the other side
  x: number;
  z: number;
  distance: number;
}

export const BARRIER_PROMPT_RADIUS = 4.5;

export function barrierEncounter(state: AppState, radius = BARRIER_PROMPT_RADIUS): BarrierEncounter | null {
  const { x, z } = state.world.player.position;
  const candidates: BarrierEncounter[] = [];
  for (const bridge of BRIDGES) {
    const barrier = barrierForBridge(bridge, state.world.unlockedIds);
    if (!barrier) continue;
    const distance = distance2D(x, z, barrier.x, barrier.z);
    if (distance > radius) continue;
    candidates.push({ id: `barrier:${bridge.id}`, islandId: barrier.islandId, destinationId: barrier.to, x: barrier.x, z: barrier.z, distance });
  }
  for (const portal of PORTALS) {
    if (state.world.unlockedIds.includes(portal.to)) continue;
    const pad = portal.from === state.world.currentIslandId ? portal.position : portal.arrival;
    const distance = distance2D(x, z, pad.x, pad.z);
    if (distance > radius) continue;
    candidates.push({ id: `barrier:${portal.id}`, islandId: portal.from, destinationId: portal.to, x: pad.x, z: pad.z, distance });
  }
  return candidates.sort((a, b) => a.distance - b.distance)[0] ?? null;
}

// Whether a purchase is possible right now, plus the exact shortfall, so the dialog never guesses.
export function barrierPurchaseState(state: AppState, destinationId: string, price: number): { affordable: boolean; shortfall: number } {
  const alreadyUnlocked = state.world.unlockedIds.includes(destinationId);
  const shortfall = Math.max(0, price - state.rewards.coins);
  return { affordable: !alreadyUnlocked && shortfall === 0, shortfall };
}
