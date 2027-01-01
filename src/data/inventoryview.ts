import type { AppState, ConsumableId, ResourceId, SkillSlot, ToolId } from '../types';
import { catalogueItem } from './catalogue';
import { locationOf } from './inventory';
import { RESOURCES, work } from './world';
import { equipTool, equippedTool, heldTool, TOOLS, toolById, unequipTool } from './tools';
import { petById, PETS } from './living';

/**
 * Batch 17 section 4: one read model for the whole inventory. The panel, the HUD and the tests all ask
 * this module what the player owns, so "a reward that never reached the Bag" is impossible to hide:
 * tools live in `state.tools.owned`, resources in `state.world.work.resources`, items in
 * `state.inventory`, and companions in `state.pets.owned`.
 */

export type InventorySection = 'tools' | 'resources' | 'items' | 'pets';

export interface ToolRow {
  id: ToolId;
  name: string;
  icon: string;
  effect: string;
  slot: SkillSlot;
  islandId: string;
  equipped: boolean;
  /** Batch 22 §1: this is the tool physically in the player's hand. */
  held: boolean;
  /** Another tool in the same slot is equipped instead. */
  superseded: boolean;
}

export interface ResourceRow {
  id: ResourceId;
  name: string;
  emoji: string;
  quantity: number;
  sellPrice: number;
}

export interface ItemRow {
  itemId: string;
  name: string;
  artwork: string;
  color: string;
  quantity: number;
  placed: number;
  /** Decoration or consumable, so the panel can choose the right verb. */
  kind: 'decoration' | 'consumable';
}

export interface PetRow {
  id: string;
  name: string;
  emoji: string;
  rarity: string;
  onThisIsland: boolean;
}

export const CONSUMABLES: { id: ConsumableId; name: string; emoji: string; detail: string }[] = [
  { id: 'seed-wheat', name: 'Wheat seeds', emoji: '🌾', detail: 'Plant in a free farm plot.' },
  { id: 'seed-carrot', name: 'Carrot seeds', emoji: '🥕', detail: 'Plant in a free farm plot.' },
  { id: 'seed-pumpkin', name: 'Pumpkin seeds', emoji: '🎃', detail: 'Plant in a free farm plot.' },
  { id: 'basket-charge', name: 'Basket charge', emoji: '🧺', detail: 'Doubles the next berry pick.' },
  { id: 'energy-tonic', name: 'Energy tonic', emoji: '⚡', detail: 'Drink for one extra energy.' }
];

export function inventoryTools(state: AppState): ToolRow[] {
  const owned = Object.values(state.tools?.owned ?? {});
  return owned
    .filter((record): record is NonNullable<typeof record> => Boolean(record))
    .map(record => {
      const definition = toolById(record.id);
      const equipped = definition ? equippedTool(state, definition.slot)?.id === definition.id : false;
      const held = definition ? heldTool(state)?.id === definition.id : false;
      return {
        id: record.id,
        name: definition?.name ?? record.id,
        icon: definition?.icon ?? '🔧',
        effect: definition?.effect ?? '',
        slot: (definition?.slot ?? 'toolkit') as SkillSlot,
        islandId: definition?.islandId ?? record.islandId,
        equipped,
        held,
        superseded: Boolean(definition) && !equipped && Boolean(equippedTool(state, definition!.slot))
      };
    })
    .sort((a, b) => Number(b.held) - Number(a.held) || Number(b.equipped) - Number(a.equipped) || a.name.localeCompare(b.name));
}

export function inventoryResources(state: AppState): ResourceRow[] {
  const resources = work(state).resources;
  return RESOURCES.map(resource => ({
    id: resource.id,
    name: resource.name,
    emoji: resource.emoji,
    quantity: resources[resource.id] ?? 0,
    sellPrice: 0
  })).filter(row => row.quantity > 0);
}

export function inventoryItems(state: AppState): ItemRow[] {
  const counts = new Map<string, { quantity: number; placed: number }>();
  for (const entry of state.inventory) {
    const current = counts.get(entry.itemId) ?? { quantity: 0, placed: 0 };
    current.quantity += 1;
    if (locationOf(state, entry.id)) current.placed += 1;
    counts.set(entry.itemId, current);
  }
  const rows: ItemRow[] = [];
  for (const [itemId, count] of counts) {
    const definition = catalogueItem(itemId);
    if (!definition) continue;
    rows.push({
      itemId,
      name: definition.name,
      artwork: definition.artwork,
      color: definition.color,
      quantity: count.quantity,
      placed: count.placed,
      kind: 'decoration'
    });
  }
  const consumables = work(state).consumables;
  for (const consumable of CONSUMABLES) {
    const quantity = consumables[consumable.id] ?? 0;
    if (quantity <= 0) continue;
    rows.push({
      itemId: consumable.id,
      name: consumable.name,
      artwork: '',
      color: 'sand',
      quantity,
      placed: 0,
      kind: 'consumable'
    });
  }
  return rows.sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name));
}

export function inventoryPets(state: AppState): PetRow[] {
  const here = state.pets?.placements?.[state.islands.activeId] ?? [];
  return (state.pets?.owned ?? [])
    .map(id => petById(id))
    .filter((pet): pet is NonNullable<typeof pet> => Boolean(pet))
    .map(pet => ({
      id: pet.id,
      name: pet.name,
      emoji: pet.emoji,
      rarity: pet.rarity,
      onThisIsland: here.some(entry => entry.petId === pet.id)
    }));
}

export interface InventorySummary {
  tools: number;
  resources: number;
  items: number;
  pets: number;
  totalUnits: number;
}

export function inventorySummary(state: AppState): InventorySummary {
  const resources = inventoryResources(state);
  const items = inventoryItems(state);
  return {
    tools: inventoryTools(state).length,
    resources: resources.length,
    items: items.length,
    pets: inventoryPets(state).length,
    totalUnits: resources.reduce((sum, row) => sum + row.quantity, 0) + items.reduce((sum, row) => sum + row.quantity, 0)
  };
}

/** Equip (or put down) a tool. Ownership is never touched. */
export function toggleEquipped(state: AppState, id: ToolId): AppState {
  const definition = toolById(id);
  if (!definition || !state.tools?.owned?.[id]) return state;
  return equippedTool(state, definition.slot)?.id === id
    ? unequipTool(state, definition.slot)
    : equipTool(state, id);
}

/** The catalogue, for the shop page: id, name, price, icon. */
export function catalogueRows(ids: string[]): { id: string; name: string; price: number; artwork: string; color: string; description: string }[] {
  return ids
    .map(id => catalogueItem(id))
    .filter((item): item is NonNullable<typeof item> => Boolean(item))
    .map(item => ({ id: item.id, name: item.name, price: item.price, artwork: item.artwork, color: item.color, description: item.description }));
}

export const TOOL_CATALOGUE_COUNT = TOOLS.length;
export const PET_CATALOGUE_COUNT = PETS.length;
