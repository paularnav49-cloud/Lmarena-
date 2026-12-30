import type { AppState, IslandDefinition, IslandProgress } from '../types';
import { withWorld } from '../world/inventory';
import { safeSpawn } from '../world/layout';

export const ISLANDS: IslandDefinition[] = [
  { id: 'starter', name: 'Starter Island', price: 0, theme: 'green', description: 'Your first quiet green home.', terrain: './assets/islands/starter.svg' },
  { id: 'forest', name: 'Forest Island', price: 500, theme: 'forest', description: 'Mossy groves and deep woodland shade.', terrain: './assets/islands/forest.svg' },
  { id: 'desert', name: 'Desert Island', price: 1200, theme: 'desert', description: 'Warm dunes, sandstone and desert blooms.', terrain: './assets/islands/desert.svg' },
  { id: 'snow', name: 'Snow Island', price: 2500, theme: 'snow', description: 'Snowy ridges beneath a clear winter sky.', terrain: './assets/islands/snow.svg' },
  { id: 'volcanic', name: 'Volcanic Island', price: 5000, theme: 'volcanic', description: 'Dark basalt, ember light and cooled lava.', terrain: './assets/islands/volcanic.svg' },
  { id: 'crystal', name: 'Crystal Island', price: 10000, theme: 'crystal', description: 'Glowing crystal gardens for a long-term goal.', terrain: './assets/islands/crystal.svg' }
];
export const islandDefinition = (id: string) => ISLANDS.find(island => island.id === id);
export const defaultIslandProgress = (): IslandProgress => ({ unlockedIds: ['starter'], activeId: 'starter', layouts: { starter: [] }, names: { starter: 'Evergreen Isle' } });

// Single unlock record: one atomic deduction + unlock in the existing wallet and world state.
export function purchaseIsland(state: AppState, id: string): AppState {
  const island = islandDefinition(id); const progress = state.islands;
  if (!island || state.world.unlockedIds.includes(id) || state.rewards.coins < island.price) return state;
  const next: AppState = {
    ...state,
    rewards: { ...state.rewards, coins: state.rewards.coins - island.price, nonLedgerSpend: (state.rewards.nonLedgerSpend ?? 0) + island.price },
    islands: { ...progress, unlockedIds: [...progress.unlockedIds, id] }
  };
  return withWorld(next, { ...next.world, unlockedIds: [...next.world.unlockedIds, id] });
}

export function selectIsland(state: AppState, id: string): AppState {
  const island = islandDefinition(id);
  if (!island || !state.world.unlockedIds.includes(id) || state.islands.activeId === id) return state;
  const layouts = { ...state.islands.layouts, [state.islands.activeId]: state.island.layout };
  const spawn = safeSpawn(id);
  const next: AppState = {
    ...state,
    island: { name: state.islands.names[id] ?? island.name, layout: layouts[id] ?? [] },
    islands: { ...state.islands, activeId: id, layouts, names: { ...state.islands.names, [state.islands.activeId]: state.island.name, [id]: state.islands.names[id] ?? island.name } }
  };
  return withWorld(next, {
    ...next.world,
    currentIslandId: id,
    player: { ...next.world.player, islandId: id, position: { ...spawn }, lastSafe: { ...spawn } },
    lastSafe: { ...spawn }
  });
}

export function renameActiveIsland(state: AppState, name: string): AppState {
  const trimmed = name.trim().slice(0, 32); if (!trimmed) return state;
  return { ...state, island: { ...state.island, name: trimmed }, islands: { ...state.islands, names: { ...state.islands.names, [state.islands.activeId]: trimmed } } };
}

export function syncIslandProgress(state: AppState): AppState {
  return { ...state, islands: { ...state.islands, layouts: { ...state.islands.layouts, [state.islands.activeId]: state.island.layout }, names: { ...state.islands.names, [state.islands.activeId]: state.island.name } } };
}
