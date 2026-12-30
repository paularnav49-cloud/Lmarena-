// Batch 12 · Section 13: Snow Island expeditions.
// One expedition at a time, paid for with energy, progressed only by real gameplay actions, and claimed
// exactly once thanks to a compact reward key (never a transaction history).
import type { AppState } from '../types';
import type { Expedition } from './types';
import { EXPEDITIONS } from './definitions';
import { withWorld } from './inventory';
import { addResources, spendEnergy } from './economy';

export const EXPEDITION_ISLAND = 'snow';

export function expeditionById(id: string) {
  return EXPEDITIONS.find(entry => entry.id === id);
}

export function expeditionOpen(state: AppState): boolean {
  return state.world.unlockedIds.includes(EXPEDITION_ISLAND);
}

export function startExpedition(state: AppState, id: string): { state: AppState; message: string } {
  const definition = expeditionById(id);
  if (!definition) return { state, message: 'That expedition does not exist.' };
  if (!expeditionOpen(state)) return { state, message: 'Unlock Snow Island to reach the expedition camp.' };
  const active = state.world.expedition;
  if (active && active.state === 'ACTIVE') return { state, message: 'Finish or claim your current expedition first.' };
  if (active && active.state === 'COMPLETE') return { state, message: 'Claim your completed expedition before starting another.' };
  const spent = spendEnergy(state, definition.energy);
  if (!spent.ok) return { state: spent.state, message: spent.message };
  const expedition: Expedition = {
    id: definition.id,
    state: 'ACTIVE',
    energySpent: definition.energy,
    objectives: definition.objectives.map(objective => ({ ...objective, progress: 0 })),
    reward: { ...definition.reward }
  };
  return { state: withWorld(spent.state, { ...spent.state.world, expedition }), message: `${definition.name} started.` };
}

// Progress is credited by the gameplay systems themselves (fishing, digging, visiting markers).
export function progressExpedition(state: AppState, objectiveId: string, amount = 1): AppState {
  const expedition = state.world.expedition;
  if (!expedition || expedition.state !== 'ACTIVE') return state;
  let changed = false;
  const objectives = expedition.objectives.map(objective => {
    if (objective.id !== objectiveId || objective.progress >= objective.target) return objective;
    changed = true;
    return { ...objective, progress: Math.min(objective.target, objective.progress + Math.max(0, Math.floor(amount))) };
  });
  if (!changed) return state;
  const complete = objectives.every(objective => objective.progress >= objective.target);
  return withWorld(state, {
    ...state.world,
    expedition: { ...expedition, objectives, state: complete ? 'COMPLETE' : 'ACTIVE' }
  });
}

export function claimExpedition(state: AppState): { state: AppState; message: string } {
  const expedition = state.world.expedition;
  if (!expedition || expedition.state === 'CLAIMED') return { state, message: 'There is no expedition reward to claim.' };
  if (expedition.state !== 'COMPLETE') return { state, message: 'Finish every objective before claiming.' };
  const claimKey = `expedition:${expedition.id}`;
  if (state.world.rewardKeys.includes(claimKey)) return { state, message: 'That expedition reward was already claimed.' };
  const resources = addResources(state.world.resources, expedition.reward ?? {});
  const next = withWorld(state, {
    ...state.world,
    resources,
    expedition: { ...expedition, state: 'CLAIMED', claimKey },
    rewardKeys: [...state.world.rewardKeys, claimKey]
  });
  const label = expeditionById(expedition.id)?.name ?? 'Expedition';
  return { state: next, message: `${label} claimed. Your resources were added once.` };
}

export function abandonExpedition(state: AppState): { state: AppState; message: string } {
  const expedition = state.world.expedition;
  if (!expedition || expedition.state !== 'ACTIVE') return { state, message: 'No active expedition to abandon.' };
  const next = withWorld(state, { ...state.world, expedition: undefined });
  return { state: next, message: 'Expedition abandoned. Energy spent is not refunded.' };
}

export function expeditionSummary(state: AppState) {
  return {
    open: expeditionOpen(state),
    active: state.world.expedition ?? null,
    options: EXPEDITIONS.map(entry => ({ ...entry, affordable: state.world.resources.energy >= entry.energy }))
  };
}
