import type { AppState } from '../types';
import { ISLANDS, islandDefinition } from './islands';
import { WALK_RADIUS } from './worldmap';
import { activitiesFor } from './activities';
import { toolById } from './tools';
import { catalogueItem } from './catalogue';
import { GUIDE_SPOT, SHOP_SPOT, WORK_SPOT, faceCentre } from './layout';

/**
 * Batch 17 section 2-3: the physical layout of every island lives here, in metres, so the renderer,
 * the interaction table and the automated tests read exactly the same numbers. A shop is a building
 * with a keeper, a guide stands by a work area, and both are reachable by a worn path from the centre.
 *
 * Coordinates are island-local and use atan2(z, x) angles. Every island keeps its four bridge mouths
 * on the axes, so the shop and the guide sit on the diagonals where nothing can block a bridge.
 */

export type WorkAreaKind = 'farm' | 'grove' | 'quarry' | 'ice' | 'forge' | 'altar';

export interface ShopPlan {
  /** Building name painted on the sign. */
  name: string;
  /** Who stands behind the counter. */
  keeper: string;
  greeting: string;
  /** Sign shorthand, kept short so it fits the board. */
  sign: string;
  /** Catalogue ids this island's shop puts on the shelves and sells. */
  stock: string[];
  x: number;
  z: number;
  /** Door faces the island centre. */
  yaw: number;
}

export interface GuidePlan {
  name: string;
  role: string;
  intro: string;
  /** What the player is taught: the island's headline activity name. */
  teaches: string;
  x: number;
  z: number;
  yaw: number;
}

export interface WorkAreaPlan {
  kind: WorkAreaKind;
  label: string;
  x: number;
  z: number;
  yaw: number;
}

export interface IslandPlan {
  id: string;
  theme: string;
  shop: ShopPlan;
  guide: GuidePlan;
  work: WorkAreaPlan;
}

export { SHOP_RADIUS, GUIDE_RADIUS } from './layout';

interface Blueprint {
  shopName: string;
  keeper: string;
  greeting: string;
  sign: string;
  guide: string;
  role: string;
  intro: string;
  work: WorkAreaKind;
  workLabel: string;
  stock: string[];
}

const BLUEPRINTS: Record<string, Blueprint> = {
  starter: {
    shopName: 'General Store',
    keeper: 'Mira',
    greeting: 'Everything a new islander needs — seeds, pots and a bench to rest on.',
    sign: 'GENERAL STORE',
    guide: 'Rowan',
    role: 'Farm guide',
    intro: 'This is the farm. Plant a seed, water the plot, then harvest when the crop turns gold.',
    work: 'farm',
    workLabel: 'Farm plots',
    stock: ['flowers', 'fern-pot', 'bench', 'garden-sign']
  },
  forest: {
    shopName: "Woodworker's Shop",
    keeper: 'Bram',
    greeting: 'Planks, bark and timber. Mind the sawdust.',
    sign: 'WOODWORKER',
    guide: 'Elowen',
    role: 'Woodcutter',
    intro: 'Fallen branches need no tool. For standing timber, equip an axe and swing at a tree.',
    work: 'grove',
    workLabel: 'Woodcutting grove',
    stock: ['pine', 'oak', 'bench', 'wooden-house']
  },
  desert: {
    shopName: 'Trading Post',
    keeper: 'Sahil',
    greeting: 'Stone, sandstone and ore — traded by weight, priced in coins.',
    sign: 'TRADING POST',
    guide: 'Nadia',
    role: 'Quarry master',
    intro: 'Equip a pickaxe for deposits and veins, a shovel for sandstone, then sell the haul here.',
    work: 'quarry',
    workLabel: 'Quarry',
    stock: ['clay-pot', 'desert-palm', 'market-awning', 'sandstone-arch']
  },
  snow: {
    shopName: 'Winter Supply Store',
    keeper: 'Ingrid',
    greeting: 'Warm wool, cold iron and a line that bites through the ice.',
    sign: 'WINTER SUPPLY',
    guide: 'Tomas',
    role: 'Ice fisher',
    intro: 'Equip the fishing rod, cast at an ice hole, and dig the marked sites with the excavation shovel.',
    work: 'ice',
    workLabel: 'Fishing holes & dig sites',
    stock: ['ice-palace', 'aurora-well', 'pond', 'birdbath']
  },
  volcanic: {
    shopName: 'Forge Shop',
    keeper: 'Haldor',
    greeting: 'Ore in, ingots out. Keep your tongs off the coals.',
    sign: 'THE FORGE',
    guide: 'Bruno',
    role: 'Master smith',
    intro: 'Smelt ore into ingots at the smelter, craft at the forge, and sell the spare ingots here.',
    work: 'forge',
    workLabel: 'Forge & smelter',
    stock: ['lantern', 'golden-statue', 'waterfall', 'meteor-garden']
  },
  crystal: {
    shopName: 'Crystal Merchant',
    keeper: 'Sable',
    greeting: 'Shards, facets and a little light for your pocket.',
    sign: 'CRYSTALS',
    guide: 'Ivo',
    role: 'Crystal keeper',
    intro: 'Equip the extractor, take crystal from a deposit, then transform it at the altar.',
    work: 'altar',
    workLabel: 'Altar & deposits',
    stock: ['crystal-tower', 'lunar-obelisk', 'star-portal', 'crystal-pedestal']
  }
};

/** The plan for one island. Unknown ids fall back to the starter blueprint instead of throwing. */
export function islandPlan(islandId: string): IslandPlan {
  const id = islandDefinition(islandId) ? islandId : 'starter';
  const blueprint = BLUEPRINTS[id] ?? BLUEPRINTS.starter;
  const shop = SHOP_SPOT;
  const guide = GUIDE_SPOT;
  const work = WORK_SPOT;
  return {
    id,
    theme: islandDefinition(id)?.theme ?? 'green',
    shop: {
      name: blueprint.shopName,
      keeper: blueprint.keeper,
      greeting: blueprint.greeting,
      sign: blueprint.sign,
      stock: blueprint.stock,
      x: shop.x,
      z: shop.z,
      yaw: faceCentre(shop.x, shop.z)
    },
    guide: {
      name: blueprint.guide,
      role: blueprint.role,
      intro: blueprint.intro,
      teaches: primaryActivityName(id, blueprint.workLabel),
      x: guide.x,
      z: guide.z,
      yaw: faceCentre(guide.x, guide.z)
    },
    work: {
      kind: blueprint.work,
      label: blueprint.workLabel,
      x: work.x,
      z: work.z,
      yaw: faceCentre(work.x, work.z)
    }
  };
}

export function allIslandPlans(): IslandPlan[] {
  return ISLANDS.map(island => islandPlan(island.id));
}

/** Kept for callers that need the whole world's shop list (tests, shop index screens). */
export function shopStock(islandId: string): string[] {
  return islandPlan(islandId).shop.stock.filter(id => Boolean(catalogueItem(id)));
}

export interface PlanPoint { x: number; z: number; }

export interface PathSegment { from: PlanPoint; to: PlanPoint; width: number; kind: 'shop' | 'guide' | 'bridge'; }

/**
 * Worn dirt paths: the centre is the hub, and one path leaves for the shop, one for the guide/work
 * area and one for each bridge mouth. Pure geometry, so the renderer only has to extrude it.
 */
export function islandPaths(islandId: string, bridgeMouths: PlanPoint[] = []): PathSegment[] {
  const plan = islandPlan(islandId);
  const centre = { x: 0, z: 0 };
  const target = (x: number, z: number): PlanPoint => {
    const length = Math.hypot(x, z) || 1;
    const reach = Math.min(length - 1.4, WALK_RADIUS - 1.2);
    return { x: (x / length) * reach, z: (z / length) * reach };
  };
  const paths: PathSegment[] = [
    { from: centre, to: target(plan.shop.x, plan.shop.z), width: 1.5, kind: 'shop' },
    { from: centre, to: target(plan.guide.x, plan.guide.z), width: 1.3, kind: 'guide' }
  ];
  for (const mouth of bridgeMouths) paths.push({ from: centre, to: target(mouth.x, mouth.z), width: 1.7, kind: 'bridge' });
  return paths;
}

export interface Interactable {
  key: string;
  kind: 'shop' | 'guide' | 'work';
  islandId: string;
  label: string;
  x: number;
  z: number;
  /** How close the player must stand before the prompt appears. */
  reach: number;
}

/** Every physical interaction point on an island: shopkeeper, guide, and the work area bench. */
export function interactablesFor(islandId: string): Interactable[] {
  const plan = islandPlan(islandId);
  return [
    { key: `shop:${islandId}`, kind: 'shop', islandId, label: `${plan.shop.name} · ${plan.shop.keeper}`, x: plan.shop.x, z: plan.shop.z, reach: 4.6 },
    { key: `guide:${islandId}`, kind: 'guide', islandId, label: `${plan.guide.name} · ${plan.guide.role}`, x: plan.guide.x, z: plan.guide.z, reach: 3.3 },
    { key: `workarea:${islandId}`, kind: 'work', islandId, label: plan.work.label, x: plan.work.x, z: plan.work.z, reach: 3.3 }
  ];
}

function primaryActivityName(islandId: string, fallback: string): string {
  const id = primaryActivityId(islandId);
  return activitiesFor(islandId).find(activity => activity.id === id)?.name ?? fallback;
}

/** The island's headline activity, used by the guide's "teach me" action. */
export function primaryActivityId(islandId: string): string | undefined {
  const activities = activitiesFor(islandId).filter(activity => activity.target.kind !== 'expedition');
  const preferred: Record<string, string> = {
    starter: 'sow', forest: 'branches', desert: 'mine-rock', snow: 'fish', volcanic: 'smelt', crystal: 'extract'
  };
  return preferred[islandId] ?? activities[0]?.id;
}

export interface GuideSummary {
  islandId: string;
  islandName: string;
  workLabel: string;
  intro: string;
  activityNames: string[];
  /** Tool ids the island's activities can use, with ownership resolved for the player. */
  tools: { id: string; name: string; owned: boolean; equipped: boolean; price: number; effect: string }[];
  primaryActivityId?: string;
}

/**
 * The guide's script, resolved against a save: what work exists, which tools it wants, and whether
 * the player already owns or has equipped them. Pure, so the panel and the tests agree.
 */
export function guideSummary(state: AppState, islandId = state.islands.activeId): GuideSummary {
  const plan = islandPlan(islandId);
  const activities = activitiesFor(islandId);
  const required = new Set<string>();
  for (const activity of activities) for (const id of activity.requires) required.add(id);
  const tools = [...required]
    .map(id => toolById(id))
    .filter((definition): definition is NonNullable<typeof definition> => Boolean(definition))
    .map(definition => ({
      id: definition.id,
      name: definition.name,
      owned: Boolean(state.tools?.owned?.[definition.id as keyof typeof state.tools.owned]),
      equipped: state.tools?.equipped?.[definition.slot] === definition.id,
      price: definition.price,
      effect: definition.effect
    }))
    .sort((a, b) => a.price - b.price);
  return {
    islandId,
    islandName: state.islands.names[islandId] ?? islandDefinition(islandId)?.name ?? plan.id,
    workLabel: plan.work.label,
    intro: plan.guide.intro,
    activityNames: activities.map(activity => activity.name),
    tools,
    primaryActivityId: primaryActivityId(islandId)
  };
}
