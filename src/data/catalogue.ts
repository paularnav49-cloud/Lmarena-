import type { ShopItem } from '../types';
import { shopItem } from './shop';

// Batch 12 adds a small set of island-made objects. They live beside the existing shop catalogue so
// that shop prices and the existing catalogue stay untouched (R12-11), while every new object is a
// real, placeable inventory instance with its own art.
function worldItem(id: string, name: string, category: ShopItem['category'], icon: string, color: string, description: string, price: number, artId: string, artSize: number, rarity: ShopItem['rarity'] = 'Common'): ShopItem {
  return { id, name, category, rarity, icon, color, description, price, repeatable: true, unique: false, artwork: `./assets/decorations/${artId}.svg`, artSize };
}

export const WORLD_ITEMS: ShopItem[] = [
  worldItem('clay-pot', 'Clay pot', 'Garden', 'plant', 'sand', 'A hand-thrown pot from the desert market.', 60, 'fern-pot', 66),
  worldItem('desert-palm', 'Desert palm', 'Nature', 'tree', 'sand', 'A wind-shaped palm that remembers the oasis.', 150, 'maple-tree', 88),
  worldItem('market-awning', 'Market awning', 'Structures', 'tent', 'orange', 'Striped canvas on four sturdy poles.', 220, 'cloud-pavilion', 92),
  worldItem('sandstone-arch', 'Sandstone arch', 'Structures', 'arch', 'sand', 'A sun-warmed arch framing the path home.', 300, 'golden-statue', 88, 'Rare'),
  worldItem('reinforced-fence', 'Reinforced fence', 'Garden', 'garden', 'sand', 'Timber braced with forged stone bands.', 0, 'garden-sign', 70),
  worldItem('forge-lamp', 'Forge lamp', 'Decor', 'lamp', 'orange', 'A lamp that keeps the ember glow for hours.', 0, 'lantern', 66),
  worldItem('crystal-pedestal', 'Crystal pedestal', 'Structures', 'crystal', 'blue', 'A pedestal that sings softly in the wind.', 0, 'crystal-tower', 88, 'Rare'),
  worldItem('crystal-tree', 'Crystal tree', 'Nature', 'tree', 'blue', 'A tree grown entirely from clear crystal.', 0, 'crystal-tower', 92, 'Epic'),
  worldItem('glowing-fountain', 'Glowing fountain', 'Structures', 'fountain', 'blue', 'Water lit from below by faceted light.', 0, 'aurora-well', 96, 'Epic'),
  worldItem('crystal-lamp', 'Crystal lamp', 'Decor', 'lamp', 'blue', 'A lamp with a cool, steady glow.', 0, 'lunar-obelisk', 72, 'Rare'),
  worldItem('crystal-monument', 'Crystal monument', 'Structures', 'monument', 'blue', 'A monument raised from the deepest deposit.', 0, 'ancient-monument', 104, 'Legendary')
];

const byId = new Map<string, ShopItem>(WORLD_ITEMS.map(item => [item.id, item] as [string, ShopItem]));

/** Every object the world can own, place and render: shop catalogue first, then Batch 12 objects. */
export function catalogueItem(id: string): ShopItem | undefined {
  return shopItem(id) ?? byId.get(id);
}

export const isCatalogueItem = (id: string): boolean => Boolean(catalogueItem(id));
