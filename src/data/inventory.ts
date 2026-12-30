import type { AppState, InventoryItem, IslandPlacement } from '../types';
import { catalogueItem } from './catalogue';
import { validTile, reservedTile } from './island';
import { makeId } from './ids';

// Batch 12, section 7: one authoritative ownership list.
//
// `state.inventory` holds every owned object exactly once and never loses an entry when the object is
// placed. A placement is only a location that points at an owned instance, so:
//   * an instance can be placed at most once across ALL islands (previously checked per island),
//   * removing an object only removes the location, never the ownership,
//   * `state.island.layout` is a projection of `state.islands.layouts[activeId]`, rebuilt on load.

export const BASE_CAPACITY = 20;
export const CAPACITY_PER_LEVEL = 4;

export function capacityFor(state: AppState, islandId: string): number {
  const level = state.world.upgrades[islandId] ?? 1;
  return BASE_CAPACITY + (Math.max(1, Math.min(5, level)) - 1) * CAPACITY_PER_LEVEL;
}

export function islandLayout(state: AppState, islandId: string): IslandPlacement[] {
  return islandId === state.islands.activeId ? state.island.layout : state.islands.layouts[islandId] ?? [];
}

export function allPlacements(state: AppState): { islandId: string; placement: IslandPlacement }[] {
  const ids = [...new Set([...state.islands.unlockedIds, ...Object.keys(state.islands.layouts)])];
  return ids.flatMap(islandId => islandLayout(state, islandId).map(placement => ({ islandId, placement })));
}

export function ownedItem(state: AppState, inventoryId: string): InventoryItem | undefined {
  return state.inventory.find(item => item.id === inventoryId);
}

export interface PlacementLocation { islandId: string; placement: IslandPlacement; }

/** The single place an owned instance currently stands, if any. */
export function locationOf(state: AppState, inventoryId: string): PlacementLocation | undefined {
  return allPlacements(state).find(entry => entry.placement.inventoryId === inventoryId);
}

export function unplacedItems(state: AppState): InventoryItem[] {
  const placed = new Set(allPlacements(state).map(entry => entry.placement.inventoryId));
  return state.inventory.filter(item => !placed.has(item.id));
}

export interface LedgerRow { item: InventoryItem; islandId?: string; x?: number; y?: number; islandName?: string; }

/** Every owned object with its location, used by the satchel panel that replaced the split inventories. */
export function itemLedger(state: AppState, islandId?: string): LedgerRow[] {
  return state.inventory
    .map(item => {
      const location = locationOf(state, item.id);
      return {
        item,
        ...(location ? { islandId: location.islandId, x: location.placement.x, y: location.placement.y, islandName: state.islands.names[location.islandId] ?? location.islandId } : {})
      };
    })
    .filter(row => !islandId || !row.islandId || row.islandId === islandId)
    .sort((a, b) => (a.item.itemId + a.item.id).localeCompare(b.item.itemId + b.item.id));
}

export function countsByItem(state: AppState): Map<string, number> {
  const counts = new Map<string, number>();
  for (const item of state.inventory) counts.set(item.itemId, (counts.get(item.itemId) ?? 0) + 1);
  return counts;
}

function syncActive(state: AppState, layouts: Record<string, IslandPlacement[]>): AppState {
  const activeId = state.islands.activeId;
  const layout = layouts[activeId] ?? [];
  return {
    ...state,
    island: { ...state.island, layout },
    islands: { ...state.islands, layouts: { ...layouts, [activeId]: layout } }
  };
}

export function setLayout(state: AppState, islandId: string, layout: IslandPlacement[]): AppState {
  const layouts = { ...state.islands.layouts, [islandId]: layout };
  if (islandId !== state.islands.activeId) return { ...state, islands: { ...state.islands, layouts } };
  return syncActive(state, layouts);
}

/** Validate a placement without touching state. Never allows a second copy of one owned instance. */
export function placementError(state: AppState, inventoryId: string, x: number, y: number, options: { islandId?: string; movingId?: string } = {}): string {
  const islandId = options.islandId ?? state.islands.activeId;
  const item = ownedItem(state, inventoryId);
  if (!item || !catalogueItem(item.itemId)) return 'You do not own this object.';
  const layout = islandLayout(state, islandId);
  const moving = options.movingId ? layout.find(entry => entry.id === options.movingId) : undefined;
  if (!moving && layout.length >= capacityFor(state, islandId)) return `This island is at its object capacity (${capacityFor(state, islandId)}). Upgrade it for more room.`;
  if (!validTile(x, y)) return 'Choose a tile on the island.';
  if (reservedTile(x, y, islandId)) return 'That tile is reserved for the starter home and pond.';
  if (layout.some(entry => entry.id !== options.movingId && entry.x === x && entry.y === y)) return 'That tile is occupied. Choose an empty tile.';
  const elsewhere = locationOf(state, inventoryId);
  if (elsewhere && elsewhere.placement.id !== options.movingId) return `This object already stands on ${state.islands.names[elsewhere.islandId] ?? elsewhere.islandId}. Move it there instead.`;
  return '';
}

export function placeFromInventory(state: AppState, inventoryId: string, x: number, y: number, now = new Date(), islandId = state.islands.activeId): AppState {
  if (placementError(state, inventoryId, x, y, { islandId })) return state;
  const item = ownedItem(state, inventoryId)!;
  const placement: IslandPlacement = { id: `place:${makeId()}`, inventoryId, itemId: item.itemId, x, y, placedAt: now.toISOString() };
  return setLayout(state, islandId, [...islandLayout(state, islandId), placement]);
}

export function movePlacementTo(state: AppState, placementId: string, x: number, y: number, now = new Date()): AppState {
  const location = allPlacements(state).find(entry => entry.placement.id === placementId);
  if (!location) return state;
  const { islandId, placement } = location;
  if (placement.x === x && placement.y === y) return state;
  if (placementError(state, placement.inventoryId, x, y, { islandId, movingId: placementId })) return state;
  const layout = islandLayout(state, islandId).map(entry => entry.id === placementId ? { ...entry, x, y, movedAt: now.toISOString() } : entry);
  return setLayout(state, islandId, layout);
}

/** Lift an object back into the satchel. Ownership is untouched: only the location disappears. */
export function liftPlacement(state: AppState, placementId: string): AppState {
  const location = allPlacements(state).find(entry => entry.placement.id === placementId);
  if (!location) return state;
  return setLayout(state, location.islandId, islandLayout(state, location.islandId).filter(entry => entry.id !== placementId));
}

export interface RepairResult { state: AppState; repairs: string[]; }

/**
 * Idempotent reconciliation for saves written by any earlier build. Every problem is repaired by
 * keeping data (first occurrence wins) instead of dropping the save, and every repair is reported.
 */
export function repairItemState(state: AppState, now = new Date()): RepairResult {
  const repairs: string[] = [];
  const inventory: InventoryItem[] = [];
  const seenIds = new Set<string>();
  for (const raw of state.inventory) {
    if (!raw || typeof raw.id !== 'string' || !raw.id) continue;
    if (seenIds.has(raw.id)) { repairs.push(`removed a duplicate inventory id (${raw.id})`); continue; }
    if (!catalogueItem(raw.itemId)) { repairs.push(`removed an unknown object (${raw.itemId})`); continue; }
    seenIds.add(raw.id);
    inventory.push({
      ...raw,
      level: Number.isInteger(raw.level) && raw.level && raw.level >= 2 ? Math.min(3, raw.level) : undefined,
      source: raw.source ?? 'shop'
    });
  }
  const islandIds = [...new Set([...state.islands.unlockedIds, ...Object.keys(state.islands.layouts)])];
  const usedInstances = new Set<string>();
  const layouts: Record<string, IslandPlacement[]> = {};
  for (const islandId of islandIds) {
    const capacity = capacityFor(state, islandId);
    const tiles = new Set<string>();
    const kept: IslandPlacement[] = [];
    const source = [...islandLayout(state, islandId)].sort((a, b) => String(a.placedAt).localeCompare(String(b.placedAt)) || a.id.localeCompare(b.id));
    for (const placement of source) {
      if (!placement || typeof placement.id !== 'string' || !placement.id) continue;
      let item = inventory.find(entry => entry.id === placement.inventoryId);
      if (!item) {
        // Older builds dropped the ownership entry when an object was placed in the 3D viewer. The
        // object still stands on the island, so ownership is restored rather than the object erased.
        if (!catalogueItem(placement.itemId)) { repairs.push('removed a placement of an unknown object'); continue; }
        if (!placement.inventoryId) { repairs.push('removed a placement without an object id'); continue; }
        item = { id: placement.inventoryId, itemId: placement.itemId, purchasedAt: String(placement.placedAt ?? now.toISOString()), source: 'shop' };
        inventory.push(item);
        repairs.push(`restored ownership of a placed ${placement.itemId}`);
      }
      if (item.itemId !== placement.itemId) { repairs.push(`relabelled ${placement.itemId} to its owned object`); }
      if (usedInstances.has(placement.inventoryId)) { repairs.push(`removed a second copy of one object on ${islandId}`); continue; }
      if (!validTile(placement.x, placement.y) || reservedTile(placement.x, placement.y, islandId)) { repairs.push(`unplaced an object that stood on a reserved tile of ${islandId}`); continue; }
      const key = `${placement.x},${placement.y}`;
      if (tiles.has(key)) { repairs.push(`unplaced an object that shared a tile on ${islandId}`); continue; }
      if (kept.length >= capacity) { repairs.push(`unplaced an object beyond the ${islandId} capacity`); continue; }
      usedInstances.add(placement.inventoryId);
      tiles.add(key);
      kept.push({ ...placement, itemId: item.itemId });
    }
    layouts[islandId] = kept;
  }
  const activeId = state.islands.activeId;
  const activeLayout = layouts[activeId] ?? [];
  const legacyActive = state.island.layout.length !== activeLayout.length || state.island.layout.some((entry, index) => activeLayout[index]?.id !== entry.id);
  if (legacyActive) repairs.push('rebuilt the active island layout from the shared object list');
  layouts[activeId] = activeLayout;
  const next = syncActive({ ...state, inventory }, layouts);
  void now;
  return { state: next, repairs };
}
