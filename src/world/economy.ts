// Batch 12 · Section 19: resource + energy helpers.
// Every resource goes through one place so a cost can never be partially applied and a reward can never
// create a negative balance. Coins remain owned by the existing Batch 11 rewards ledger.
import type { AppState } from '../types';
import type { Resources, WorldState } from './types';
import { ENERGY_CAP } from './definitions';
import { withWorld } from './inventory';

export const RESOURCE_KEYS: (keyof Resources)[] = ['wood', 'stone', 'wheat', 'carrot', 'pumpkin', 'fish', 'crystal', 'energy'];

export const RESOURCE_LABELS: Record<keyof Resources, string> = {
  wood: 'Wood', stone: 'Stone', wheat: 'Wheat', carrot: 'Carrots', pumpkin: 'Pumpkins', fish: 'Fish', crystal: 'Crystal', energy: 'Energy'
};

export const emptyResources = (): Resources => ({ wood: 0, stone: 0, wheat: 0, carrot: 0, pumpkin: 0, fish: 0, crystal: 0, energy: 0 });

export function sortedResourceEntries(resources: Resources): { key: keyof Resources; label: string; amount: number }[] {
  return RESOURCE_KEYS.filter(key => key !== 'energy').map(key => ({ key, label: RESOURCE_LABELS[key], amount: resources[key] }));
}

export function addResources(resources: Resources, delta: Partial<Resources>): Resources {
  const next = { ...resources };
  for (const [key, amount] of Object.entries(delta) as [keyof Resources, number | undefined][]) {
    if (typeof amount !== 'number' || !Number.isFinite(amount)) continue;
    next[key] = Math.max(0, next[key] + amount);
  }
  next.energy = Math.min(ENERGY_CAP, next.energy);
  return next;
}

export function canAfford(resources: Resources, cost: Partial<Resources>): boolean {
  return (Object.entries(cost) as [keyof Resources, number | undefined][]).every(([key, amount]) =>
    typeof amount !== 'number' || resources[key] >= amount);
}

export function missingResources(resources: Resources, cost: Partial<Resources>): { key: keyof Resources; label: string; missing: number }[] {
  return (Object.entries(cost) as [keyof Resources, number | undefined][])
    .filter(([key, amount]) => typeof amount === 'number' && resources[key] < amount)
    .map(([key, amount]) => ({ key, label: RESOURCE_LABELS[key], missing: (amount ?? 0) - resources[key] }));
}

export function spendResources(resources: Resources, cost: Partial<Resources>): Resources | null {
  if (!canAfford(resources, cost)) return null;
  const next = { ...resources };
  for (const [key, amount] of Object.entries(cost) as [keyof Resources, number | undefined][]) {
    if (typeof amount !== 'number') continue;
    next[key] = Math.max(0, next[key] - amount);
  }
  return next;
}

export function energyAvailable(world: WorldState): number {
  return Math.max(0, Math.min(ENERGY_CAP, world.resources.energy));
}

export function spendEnergy(state: AppState, amount: number): { state: AppState; ok: boolean; message: string } {
  if (amount <= 0) return { state, ok: true, message: '' };
  if (state.world.resources.energy < amount) return { state, ok: false, message: `Not enough energy (need ${amount}). Energy refills over time and from daily habits.` };
  const resources = { ...state.world.resources, energy: state.world.resources.energy - amount };
  return { state: withWorld(state, { ...state.world, resources }), ok: true, message: '' };
}

export function grantCoins(state: AppState, amount: number): AppState {
  if (!Number.isFinite(amount) || amount <= 0) return state;
  return { ...state, rewards: { ...state.rewards, coins: state.rewards.coins + Math.round(amount) } };
}

export function payCoins(state: AppState, amount: number): AppState | null {
  if (!Number.isFinite(amount) || amount < 0 || state.rewards.coins < amount) return null;
  return { ...state, rewards: { ...state.rewards, coins: state.rewards.coins - Math.round(amount), nonLedgerSpend: (state.rewards.nonLedgerSpend ?? 0) + Math.round(amount) } };
}
