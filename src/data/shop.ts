import type { ShopItem } from '../types';

function item(id: string, name: string, category: ShopItem['category'], icon: string, color: string, description: string, price: number, repeatable: boolean, artSize = 72, rarity: ShopItem['rarity'] = 'Common'): ShopItem {
  return { id, name, category, rarity, icon, color, description, price, repeatable, unique: !repeatable, artwork: `./assets/decorations/${id}.svg`, artSize };
}

// Prices are centralized here; rewards remain the only coin source. Island unlock prices live in data/islands.ts.
export const shopItems: ShopItem[] = [
  item('pine', 'Evergreen pine', 'Nature', 'tree', 'green', 'A little evergreen for the quiet corners of your island.', 25, true),
  item('flowers', 'Sunshine flowers', 'Nature', 'flower', 'yellow', 'A cheerful patch of golden flowers to brighten a path.', 15, true, 62),
  item('pond', 'Little lily pond', 'Nature', 'pond', 'blue', 'A calm pool with a tiny lily pad.', 70, true, 82),
  item('lantern', 'Garden lantern', 'Decor', 'lamp', 'peach', 'A warm little light for your evening strolls.', 30, true, 66),
  item('bench', 'Quiet bench', 'Decor', 'bench', 'sand', 'A place to pause and enjoy the view.', 35, true, 76),
  item('cottage', 'Cozy cottage', 'Structures', 'cottage', 'pink', 'A home for your growing island.', 120, false, 92),
  item('oak', 'Storybook oak', 'Nature', 'tree', 'green', 'A broad, leafy oak with a gentle canopy.', 45, true, 82),
  item('rose', 'Rosy flower bed', 'Nature', 'flower', 'pink', 'Soft pink blooms and fresh leaves.', 20, true, 62),
  item('rocks', 'River rocks', 'Nature', 'rock', 'sand', 'Smooth river stones in a tiny cluster.', 20, true, 64),
  item('bushes', 'Berry bushes', 'Nature', 'bush', 'green', 'Round green bushes dotted with bright berries.', 25, true, 68),
  item('fountain', 'Wish fountain', 'Structures', 'fountain', 'blue', 'A sparkling stone fountain for quiet wishes.', 90, false, 86),
  item('bridge', 'Little timber bridge', 'Structures', 'bridge', 'sand', 'A wooden footbridge for little adventures.', 80, false, 88),
  item('garden-sign', 'Garden welcome sign', 'Garden', 'garden', 'yellow', 'A handmade welcome sign.', 15, true, 66),
  item('birdbath', 'Birdbath', 'Garden', 'birdbath', 'blue', 'A shallow stone bath for visiting birds.', 40, true, 72),
  item('fern-pot', 'Fern planter', 'Nature', 'plant', 'green', 'A leafy fern in a painted clay pot.', 30, true, 70),
  item('maple-tree', 'Copper maple', 'Nature', 'tree', 'orange', 'A graceful maple with autumn-colored leaves.', 85, true, 88, 'Common'),
  item('wildflowers', 'Meadow wildflowers', 'Nature', 'flower', 'pink', 'A soft drift of mixed meadow blooms.', 45, true, 72),
  item('wooden-house', 'Woodland house', 'Structures', 'cottage', 'sand', 'A timber-and-stone home tucked among the trees.', 350, false, 104, 'Rare'),
  item('waterfall', 'Mossy waterfall', 'Structures', 'water', 'blue', 'A cascade of water spilling into a quiet pool.', 650, false, 112, 'Rare'),
  item('stone-bridge', 'Stone arch bridge', 'Structures', 'bridge', 'sand', 'A broad old bridge with a low stone arch.', 500, false, 106, 'Rare'),
  item('rose-arch', 'Rose garden arch', 'Garden', 'flower', 'pink', 'A climbing rose arch for a storybook path.', 220, true, 100, 'Rare'),
  item('topiary', 'Cloud topiary', 'Nature', 'tree', 'green', 'A carefully trimmed tree shaped like a soft cloud.', 140, true, 82, 'Rare'),
  item('windmill', 'Meadow windmill', 'Structures', 'windmill', 'sand', 'A little windmill turning above the grass.', 420, false, 105, 'Rare'),
  item('sakura-tree', 'Blossom sakura', 'Nature', 'tree', 'pink', 'A flowering cherry tree for a peaceful spring corner.', 300, true, 94, 'Rare'),
  item('desert-caravan', 'Desert caravan tent', 'Structures', 'tent', 'orange', 'A patterned shade tent for a warm sandy island.', 550, false, 98, 'Rare'),
  item('golden-statue', 'Golden guardian', 'Decor', 'statue', 'yellow', 'A gleaming guardian statue and a proud milestone.', 1600, false, 102, 'Epic'),
  item('moon-gate', 'Moonlit gate', 'Structures', 'portal', 'blue', 'A quiet arch that frames the night sky.', 2200, false, 110, 'Epic'),
  item('crystal-tower', 'Crystal tower', 'Structures', 'crystal', 'blue', 'A faceted tower that catches every bit of light.', 3500, false, 120, 'Epic'),
  item('aurora-well', 'Aurora wishing well', 'Structures', 'fountain', 'green', 'An iridescent well with a gentle northern glow.', 1800, false, 100, 'Epic'),
  item('cloud-pavilion', 'Cloud pavilion', 'Structures', 'cottage', 'white', 'A pale pavilion for a quiet highland retreat.', 2500, false, 112, 'Epic'),
  item('dragon-topiary', 'Dragon topiary', 'Nature', 'dragon', 'green', 'A fanciful clipped dragon for a grand garden.', 1200, false, 100, 'Epic'),
  item('ice-palace', 'Ice palace pavilion', 'Structures', 'castle', 'blue', 'A bright winter pavilion set with blue glass.', 4800, false, 116, 'Epic'),
  item('star-portal', 'Starfall portal', 'Structures', 'portal', 'purple', 'A rare star gate for travelers between dream worlds.', 7200, false, 122, 'Legendary'),
  item('sky-castle', 'Castle above the clouds', 'Structures', 'castle', 'pink', 'A lofty castle built for your biggest habit streaks.', 15000, false, 132, 'Legendary'),
  item('ancient-monument', 'Ancient monument', 'Decor', 'monument', 'sand', 'A monumental landmark from a forgotten age.', 12000, false, 128, 'Legendary'),
  item('phoenix-statue', 'Phoenix of dawn', 'Decor', 'phoenix', 'orange', 'A legendary rising bird in burnished gold.', 9000, false, 118, 'Legendary'),
  item('rainbow-falls', 'Rainbow falls', 'Structures', 'water', 'purple', 'A bright ribbon of water over colored stone.', 6500, false, 120, 'Legendary'),
  item('lunar-obelisk', 'Lunar obelisk', 'Decor', 'crystal', 'purple', 'A tall violet crystal lit by a crescent moon.', 8000, false, 116, 'Legendary'),
  item('solar-temple', 'Solar temple', 'Structures', 'temple', 'yellow', 'A radiant sanctuary for a truly long journey.', 14000, false, 132, 'Legendary'),
  item('meteor-garden', 'Meteor garden', 'Garden', 'crystal', 'blue', 'A field of luminous stones from beyond the clouds.', 10000, false, 124, 'Legendary')
];

export function shopItem(id: string): ShopItem | undefined { return shopItems.find(item => item.id === id); }
export function ownedCount(state: { inventory: { itemId: string }[] }, itemId: string): number { return state.inventory.filter(item => item.itemId === itemId).length; }
