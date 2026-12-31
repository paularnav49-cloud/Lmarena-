import type { ResourceId, ToolId } from '../types';
import { SHOP_SPOT, stationSlot } from './layout';

/**
 * Batch 15 §5 / §8.2: one table for every profession activity. This file is the single source of
 * truth for what an activity costs, how long it takes, what tool it needs, what it pays and how
 * often it can be repeated. Nothing else in the codebase may hard-code those numbers.
 */

export type StationKind = 'shop' | 'bench' | 'market' | 'expedition' | 'forge' | 'smelter' | 'upgrade' | 'altar' | 'portal';

export interface StationDefinition {
  id: string;
  islandId: string;
  kind: StationKind;
  name: string;
  /** World metres on the island plane. Diagonals keep every station clear of a bridge mouth. */
  x: number;
  z: number;
  icon: string;
}

export type ActivityTarget =
  | { kind: 'plot' }
  | { kind: 'node'; nodeKind: string }
  | { kind: 'station' }
  | { kind: 'expedition' };

export interface ActivityDef {
  id: string;
  name: string;
  islandId: string;
  stationId: string;
  target: ActivityTarget;
  /** Any one of these tools satisfies the requirement. Empty means tool-free. */
  requires: ToolId[];
  energy: number;
  seconds: number;
  xp: number;
  coins: number;
  gains?: Partial<Record<ResourceId, number>>;
  cost?: Partial<Record<ResourceId, number>>;
  dailyCap?: number;
  cooldownMinutes?: number;
  /** The reward is computed from the target instead of the table. */
  dynamic?: 'crop' | 'node' | 'expedition';
  hint: string;
}

// Batch 17 section 2: shop stations now stand *inside* the physical shop buildings (the renderer skips
// their sign prop and builds the shop there instead), while every other station sits on the station
// ring clear of the shop, the guide and all four bridge mouths. Same 14 ids as before, so saved
// activity keys and the shop panels keep working.
const shopStation = (id: string, islandId: string, name: string, icon: string): StationDefinition =>
  ({ id, islandId, kind: 'shop', name, x: SHOP_SPOT.x, z: SHOP_SPOT.z, icon });

const workStation = (id: string, islandId: string, kind: StationKind, name: string, icon: string, slot: number): StationDefinition => {
  const spot = stationSlot(slot);
  return { id, islandId, kind, name, x: spot.x, z: spot.z, icon };
};

export const STATIONS: StationDefinition[] = [
  shopStation('starter-shop', 'starter', 'General Store', '🏪'),
  workStation('starter-bench', 'starter', 'bench', 'Construction bench', '🔨', 0),

  shopStation('forest-shop', 'forest', "Woodworker's Shop", '🪵'),

  workStation('desert-market', 'desert', 'market', 'Trading Post counters', '🪙', 0),
  shopStation('desert-shop', 'desert', 'Trading Post', '⛏'),

  workStation('snow-expedition', 'snow', 'expedition', 'Expedition station', '🏕️', 1),
  shopStation('snow-shop', 'snow', 'Winter Supply Store', '🎣'),

  workStation('volcanic-forge', 'volcanic', 'forge', 'Forge', '🔥', 0),
  workStation('volcanic-smelter', 'volcanic', 'smelter', 'Smelter', '🪔', 1),
  workStation('volcanic-upgrade', 'volcanic', 'upgrade', 'Upgrade station', '⚒', 2),
  shopStation('volcanic-shop', 'volcanic', 'Forge Shop', '🧰'),

  workStation('crystal-altar', 'crystal', 'altar', 'Transformation altar', '🔮', 0),
  workStation('crystal-portal', 'crystal', 'portal', 'Portal station', '🌀', 2),
  shopStation('crystal-shop', 'crystal', 'Crystal Merchant', '💎')
];

export const stationById = (id: string): StationDefinition | undefined => STATIONS.find(station => station.id === id);
export const stationsFor = (islandId: string): StationDefinition[] => STATIONS.filter(station => station.islandId === islandId);
export const shopStationFor = (islandId: string): StationDefinition | undefined => stationsFor(islandId).find(station => station.kind === 'shop');

const activity = (definition: ActivityDef): ActivityDef => definition;

export const ACTIVITIES: ActivityDef[] = [
  // ---------------------------------------------------------------- Starter: farming + construction
  activity({ id: 'sow', name: 'Sow a seed', islandId: 'starter', stationId: 'starter-shop', target: { kind: 'plot' }, requires: [], energy: 0, seconds: 1.5, xp: 5, coins: 0, cost: { wheat: 0 }, hint: 'Choose a seed and plant it in a free plot' }),
  activity({ id: 'water', name: 'Water the plot', islandId: 'starter', stationId: 'starter-shop', target: { kind: 'plot' }, requires: ['can.basic'], energy: 0, seconds: 1.2, xp: 3, coins: 0, dailyCap: 6, hint: 'A planted plot needs water before it grows' }),
  activity({ id: 'harvest', name: 'Harvest the crop', islandId: 'starter', stationId: 'starter-shop', target: { kind: 'plot' }, requires: ['sickle.basic', 'hoe.basic', 'hoe.advanced'], energy: 1, seconds: 2, xp: 15, coins: 8, dynamic: 'crop', hint: 'Only a ripe crop can be harvested' }),
  activity({ id: 'construct', name: 'Frame assembly', islandId: 'starter', stationId: 'starter-bench', target: { kind: 'station' }, requires: ['hammer.basic'], energy: 1, seconds: 3, xp: 20, coins: 12, cost: { wood: 4 }, gains: { plank: 1 }, dailyCap: 10, hint: 'Turns 4 timber into 1 plank at the bench' }),

  // ---------------------------------------------------------------- Forest: woodcutting + gathering
  activity({ id: 'branches', name: 'Collect fallen branches', islandId: 'forest', stationId: 'forest-shop', target: { kind: 'node', nodeKind: 'branch' }, requires: [], energy: 0, seconds: 1, xp: 10, coins: 3, gains: { branch: 2 }, dailyCap: 12, hint: 'Tool-free: the safest way to earn the first XP' }),
  activity({ id: 'chop', name: 'Chop the tree', islandId: 'forest', stationId: 'forest-shop', target: { kind: 'node', nodeKind: 'tree' }, requires: ['axe.basic', 'axe.iron', 'axe.advanced'], energy: 1, seconds: 4, xp: 20, coins: 6, gains: { wood: 4 }, dynamic: 'node', hint: 'Three timed swings; the stump regrows later' }),
  activity({ id: 'forage', name: 'Gather berries', islandId: 'forest', stationId: 'forest-shop', target: { kind: 'node', nodeKind: 'bush' }, requires: ['basket.basic'], energy: 0, seconds: 2, xp: 8, coins: 2, gains: { berry: 2 }, dailyCap: 10, hint: 'A basket doubles the yield' }),

  // ---------------------------------------------------------------- Desert: mining + trading
  activity({ id: 'mine-rock', name: 'Mine the rock deposit', islandId: 'desert', stationId: 'desert-shop', target: { kind: 'node', nodeKind: 'deposit' }, requires: ['pickaxe.basic', 'pickaxe.iron', 'pickaxe.advanced'], energy: 1, seconds: 3.5, xp: 25, coins: 5, gains: { stone: 3 }, hint: 'Stone for construction and smelting' }),
  activity({ id: 'mine-vein', name: 'Mine the mineral vein', islandId: 'desert', stationId: 'desert-shop', target: { kind: 'node', nodeKind: 'vein' }, requires: ['pickaxe.iron', 'pickaxe.advanced'], energy: 1, seconds: 4.5, xp: 30, coins: 7, gains: { ore: 2 }, hint: 'Ore feeds the volcanic smelter' }),
  activity({ id: 'quarry', name: 'Quarry sandstone', islandId: 'desert', stationId: 'desert-shop', target: { kind: 'node', nodeKind: 'sandstone' }, requires: ['shovel.basic'], energy: 0, seconds: 2.5, xp: 12, coins: 4, gains: { sandstone: 2 }, dailyCap: 12, hint: 'A tool-free-ish start once the shovel is bought' }),
  activity({ id: 'trade', name: 'Trade at the market', islandId: 'desert', stationId: 'desert-market', target: { kind: 'station' }, requires: [], energy: 0, seconds: 0, xp: 0, coins: 0, dailyCap: 20, hint: 'Exchange resources; coins and XP are untouched' }),
  activity({ id: 'sell', name: 'Sell resources', islandId: 'desert', stationId: 'desert-market', target: { kind: 'station' }, requires: [], energy: 0, seconds: 0, xp: 0, coins: 0, hint: 'Selling is the coin faucet of the island economy' }),

  // ---------------------------------------------------------------- Snow: ice fishing + excavation
  activity({ id: 'fish', name: 'Ice fishing', islandId: 'snow', stationId: 'snow-shop', target: { kind: 'node', nodeKind: 'hole' }, requires: ['rod.basic', 'rod.advanced'], energy: 1, seconds: 3, xp: 30, coins: 6, dynamic: 'node', hint: 'Cast, wait for the bite, strike inside the window' }),
  activity({ id: 'excavate', name: 'Excavate the site', islandId: 'snow', stationId: 'snow-shop', target: { kind: 'node', nodeKind: 'dig' }, requires: ['shovel.excavation', 'drill.basic'], energy: 1, seconds: 5, xp: 35, coins: 4, gains: { stone: 2, ice: 1 }, hint: 'Ice and stone for crafting' }),
  activity({ id: 'expedition', name: 'Claim the expedition', islandId: 'snow', stationId: 'snow-expedition', target: { kind: 'expedition' }, requires: [], energy: 0, seconds: 0, xp: 60, coins: 25, dynamic: 'expedition', dailyCap: 1, hint: 'Finish every objective, then claim at the station' }),

  // ---------------------------------------------------------------- Volcanic: crafting + upgrading
  activity({ id: 'craft', name: 'Craft a recipe', islandId: 'volcanic', stationId: 'volcanic-forge', target: { kind: 'station' }, requires: ['craft.hammer', 'toolkit.smith'], energy: 2, seconds: 3, xp: 40, coins: 10, dailyCap: 10, hint: 'Ingredients are consumed exactly once' }),
  activity({ id: 'smelt', name: 'Smelt an ingot', islandId: 'volcanic', stationId: 'volcanic-smelter', target: { kind: 'station' }, requires: ['tongs.basic'], energy: 1, seconds: 4, xp: 35, coins: 8, cost: { ore: 2, stone: 1 }, gains: { ingot: 1 }, dailyCap: 12, hint: '2 ore + 1 stone becomes 1 ingot' }),
  activity({ id: 'upgrade-tool', name: 'Upgrade a tool', islandId: 'volcanic', stationId: 'volcanic-upgrade', target: { kind: 'station' }, requires: ['hammer.advanced'], energy: 2, seconds: 5, xp: 50, coins: 0, cost: { ingot: 2, crystal: 2 }, dailyCap: 3, hint: 'Upgrades a basic tool to its iron tier' }),

  // ---------------------------------------------------------------- Crystal: transformation + exploration
  activity({ id: 'extract', name: 'Extract crystal', islandId: 'crystal', stationId: 'crystal-shop', target: { kind: 'node', nodeKind: 'crystal' }, requires: ['extractor.basic', 'extractor.advanced'], energy: 1, seconds: 4, xp: 60, coins: 8, dynamic: 'node', hint: 'The richest XP in the game' }),
  activity({ id: 'transform', name: 'Transform at the altar', islandId: 'crystal', stationId: 'crystal-altar', target: { kind: 'station' }, requires: ['tool.transform', 'toolkit.crystal'], energy: 1, seconds: 4, xp: 45, coins: 15, cost: { crystal: 2, ice: 1 }, gains: { shard: 1 }, dailyCap: 10, hint: '2 crystal + 1 ice becomes 1 shard' }),
  activity({ id: 'portal', name: 'Activate a portal', islandId: 'crystal', stationId: 'crystal-portal', target: { kind: 'station' }, requires: ['extractor.advanced'], energy: 0, seconds: 2, xp: 0, coins: 0, cost: { shard: 1 }, hint: 'Opens permanent fast travel to another island' })
];

export const activityById = (id: string): ActivityDef | undefined => ACTIVITIES.find(entry => entry.id === id);
export const activitiesFor = (islandId: string): ActivityDef[] => ACTIVITIES.filter(entry => entry.islandId === islandId);
export const activitiesAtStation = (stationId: string): ActivityDef[] => ACTIVITIES.filter(entry => entry.stationId === stationId);

/** Sell prices in coins per unit (§5.3). Provisional but fixed in one place. */
export const SELL_PRICES: Partial<Record<ResourceId, number>> = {
  wheat: 4, carrot: 5, pumpkin: 9, fish: 6, branch: 2, berry: 3,
  ore: 8, sandstone: 5, ice: 6, plank: 12, ingot: 25, shard: 40,
  wood: 3, stone: 2, crystal: 30
};

export const SELLABLE: ResourceId[] = Object.keys(SELL_PRICES) as ResourceId[];
