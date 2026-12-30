import { shopItems } from '../data/shop';
import type { CropType, ItemDefinition, Resources } from './types';

function def(
  definitionId: string, name: string, price: number, category: ItemDefinition['category'],
  footprint: { w: number; h: number }, scale: number, color: string, maxLevel = 3,
  solid = true, artwork = `./assets/decorations/${definitionId}.svg`, transformTo?: string
): ItemDefinition {
  return { definitionId, name, price, category, footprint, scale, color, maxLevel, solid, artwork, transformTo };
}

const structureIds = new Set(['cottage', 'wooden-house', 'windmill', 'ice-palace', 'sky-castle', 'solar-temple', 'cloud-pavilion', 'star-portal', 'moon-gate', 'rainbow-falls', 'aurora-well', 'crystal-tower']);
const treeIds = new Set(['pine', 'oak', 'maple-tree', 'sakura-tree', 'dragon-topiary', 'topiary', 'crystal-tree']);
const lowIds = new Set(['flowers', 'rose', 'rocks', 'bushes', 'wildflowers', 'fern-pot', 'garden-sign', 'birdbath', 'clay-pot', 'crystal-lamp']);

// Every existing shop definition keeps its exact price and id.
const legacyDefinitions: ItemDefinition[] = shopItems.map(item => def(
  item.id, item.name, item.price, item.category,
  structureIds.has(item.id) ? { w: 6, h: 5 } : treeIds.has(item.id) ? { w: 2.5, h: 2.5 } : { w: 2, h: 2 },
  structureIds.has(item.id) ? 5.5 : treeIds.has(item.id) ? 6 : lowIds.has(item.id) ? 0.6 : 1.4,
  item.color, item.category === 'Structures' ? 3 : 1, !lowIds.has(item.id), item.artwork,
  item.id === 'fountain' ? 'glowing-fountain' : item.id === 'pine' ? 'crystal-tree' : item.id === 'lantern' ? 'crystal-lamp' : item.id === 'ancient-monument' ? 'crystal-monument' : undefined
));

// New definitions introduced by Batch 12 (not sold for coins in the legacy shop).
export const NEW_DEFINITIONS: ItemDefinition[] = [
  def('clay-pot', 'Clay pot', 60, 'Decor', { w: 1, h: 1 }, 0.6, 'orange'),
  def('desert-palm', 'Desert palm', 150, 'Nature', { w: 2.5, h: 2.5 }, 6, 'green'),
  def('market-awning', 'Market awning', 220, 'Structures', { w: 4, h: 3 }, 3.2, 'orange', 1),
  def('sandstone-arch', 'Sandstone arch', 300, 'Structures', { w: 4, h: 2 }, 4.5, 'sand', 1),
  def('reinforced-fence', 'Reinforced fence', 0, 'Crafted', { w: 4, h: 1 }, 1.2, 'sand', 1),
  def('craft-lamp', 'Crafted lamp', 0, 'Crafted', { w: 1.4, h: 1.4 }, 2, 'yellow', 2, true, './assets/decorations/lantern.svg'),
  def('crystal-pedestal', 'Crystal pedestal', 0, 'Crafted', { w: 2.2, h: 2.2 }, 2.8, 'purple', 2),
  def('crystal-tree', 'Crystal tree', 0, 'Crystal', { w: 2.5, h: 2.5 }, 6.5, 'purple', 3, true, './assets/decorations/crystal-tower.svg'),
  def('glowing-fountain', 'Glowing fountain', 0, 'Crystal', { w: 4, h: 4 }, 3.2, 'blue', 3, true, './assets/decorations/aurora-well.svg'),
  def('crystal-lamp', 'Crystal lamp', 0, 'Crystal', { w: 1.4, h: 1.4 }, 2, 'purple', 2, true, './assets/decorations/lunar-obelisk.svg'),
  def('crystal-monument', 'Crystal monument', 0, 'Crystal', { w: 3, h: 3 }, 5, 'purple', 3, true, './assets/decorations/crystal-tower.svg')
];

export const ITEM_DEFINITIONS = new Map<string, ItemDefinition>(
  [...legacyDefinitions, ...NEW_DEFINITIONS].map(item => [item.definitionId, item])
);

export const itemDefinition = (id: string): ItemDefinition | undefined => ITEM_DEFINITIONS.get(id);

export const CROPS: Record<CropType, { name: string; durationMs: number; yield: number; stages: number }> = {
  wheat: { name: 'Wheat', durationMs: 2 * 60 * 60 * 1000, yield: 4, stages: 4 },
  carrot: { name: 'Carrot', durationMs: 4 * 60 * 60 * 1000, yield: 4, stages: 3 },
  pumpkin: { name: 'Pumpkin', durationMs: 8 * 60 * 60 * 1000, yield: 1, stages: 4 }
};

export const FOREST_REGEN_MS = 4 * 60 * 60 * 1000;
export const FISHING_COOLDOWN_MS = 30 * 60 * 1000;
export const DIG_COOLDOWN_MS = 8 * 60 * 60 * 1000;
export const CRYSTAL_REGEN_MS = 8 * 60 * 60 * 1000;
export const HABIT_GROWTH_BOOST_MS = 30 * 60 * 1000;
export const ENERGY_CAP = 10;

export const MARKET_DECORATIONS = ['clay-pot', 'desert-palm', 'market-awning', 'sandstone-arch'] as const;
export const MARKET_EXCHANGES: { id: string; give: Partial<Resources>; receive: Partial<Resources>; label: string }[] = [
  { id: 'wheat-wood', give: { wheat: 5 }, receive: { wood: 2 }, label: '5 wheat → 2 wood' },
  { id: 'carrot-stone', give: { carrot: 4 }, receive: { stone: 2 }, label: '4 carrots → 2 stone' },
  { id: 'pumpkin-wood', give: { pumpkin: 2 }, receive: { wood: 3 }, label: '2 pumpkins → 3 wood' },
  { id: 'fish-stone', give: { fish: 3 }, receive: { stone: 4 }, label: '3 fish → 4 stone' }
];

export const RECIPES: { id: string; name: string; ingredients: Partial<Resources>; output: string; description: string }[] = [
  { id: 'recipe-fence', name: 'Reinforced fence', ingredients: { wood: 6, stone: 4 }, output: 'reinforced-fence', description: 'A sturdy border crafted from forest timber and stone.' },
  { id: 'recipe-lamp', name: 'Crafted lamp', ingredients: { wood: 4, stone: 3 }, output: 'craft-lamp', description: 'A warm lamp for paths and plazas.' },
  { id: 'recipe-pedestal', name: 'Crystal pedestal', ingredients: { stone: 8, crystal: 3 }, output: 'crystal-pedestal', description: 'A faceted pedestal set with harvested crystals.' }
];

export const UPGRADE_COSTS: Record<number, { coins: number; resources: Partial<Resources> }> = {
  2: { coins: 200, resources: { wood: 10, stone: 8 } },
  3: { coins: 500, resources: { wood: 20, stone: 15 } }
};

export const UPGRADEABLE = new Set(['cottage', 'wooden-house', 'fountain', 'windmill', 'crystal-tower', 'craft-lamp', 'crystal-pedestal', 'glowing-fountain', 'crystal-monument']);

export const TRANSFORM_COST = { crystal: 5 };
export const CRYSTAL_ITEMS: { id: string; name: string; cost: Partial<Resources>; from: string; description: string }[] = [
  { id: 'crystal-tree', name: 'Crystal tree', cost: { crystal: 12, stone: 4 }, from: 'pine', description: 'A faceted tree glowing with quiet violet light.' },
  { id: 'glowing-fountain', name: 'Glowing fountain', cost: { crystal: 15, stone: 10 }, from: 'fountain', description: 'A luminous spring lit from within.' },
  { id: 'crystal-lamp', name: 'Crystal lamp', cost: { crystal: 6, stone: 3 }, from: 'lantern', description: 'A small crystal beacon for garden paths.' },
  { id: 'crystal-monument', name: 'Crystal monument', cost: { crystal: 20, stone: 15 }, from: 'ancient-monument', description: 'A towering spire of gathered crystal.' }
];

export const EXPEDITIONS: { id: string; name: string; energy: number; objectives: { id: string; label: string; target: number }[]; reward: Partial<Resources>; description: string }[] = [
  { id: 'pine-ridge', name: 'Pine Ridge', energy: 1, objectives: [{ id: 'visit-marker', label: 'Visit 2 trail markers', target: 2 }], reward: { wood: 4, stone: 2 }, description: 'A gentle walk among snow-dusted pines.' },
  { id: 'frozen-shore', name: 'Frozen Shore', energy: 2, objectives: [{ id: 'catch-fish', label: 'Catch 2 fish', target: 2 }, { id: 'visit-marker', label: 'Visit 1 trail marker', target: 1 }], reward: { fish: 4, stone: 4 }, description: 'Follow the shoreline and cast through the ice.' },
  { id: 'ice-cave', name: 'Ice Cave', energy: 3, objectives: [{ id: 'dig-site', label: 'Dig 2 sites', target: 2 }, { id: 'visit-marker', label: 'Reach the cave entrance', target: 1 }], reward: { stone: 6, crystal: 2 }, description: 'Explore the glittering mouth of the ice cave.' }
];
