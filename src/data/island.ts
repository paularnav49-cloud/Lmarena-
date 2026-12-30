import type { AppState, IslandPlacement } from '../types';
import { catalogueItem } from './catalogue';
import { liftPlacement, movePlacementTo, placeFromInventory, placementError as globalPlacementError } from './inventory';
import { worldBlockedTile } from './world';

export const GRID_SIZE = 8;
export const GRID_ORIGIN = { x: 360, y: 275 };
export const TILE_STEP = { x: 29, y: 16 };
// These tiles are occupied by the original cottage and pond; they are not purchasable inventory.
export const RESERVED_TILES = new Set(['3,3', '3,4', '4,3', '4,4', '5,4', '6,4', '6,3']);
export const tileKey = (x: number, y: number): string => `${x},${y}`;
export function validTile(x: number, y: number): boolean { return Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < GRID_SIZE && y < GRID_SIZE; }
export function reservedTile(x: number, y: number, islandId = 'starter'): boolean { return islandId === 'starter' && RESERVED_TILES.has(tileKey(x, y)); }
export function availableTile(state: AppState, x: number, y: number, ignoreId = ''): boolean { return validTile(x, y) && !reservedTile(x, y, state.islands.activeId) && !worldBlockedTile(state, x, y) && !state.island.layout.some(item => item.id !== ignoreId && item.x === x && item.y === y); }
export function gridPoint(x: number, y: number): { x: number; y: number } { return { x: GRID_ORIGIN.x + (x - y) * TILE_STEP.x, y: GRID_ORIGIN.y + (x + y - (GRID_SIZE - 1)) * TILE_STEP.y }; }
export function pointToTile(x: number, y: number): { x: number; y: number } {
  const dx = (x - GRID_ORIGIN.x) / TILE_STEP.x;
  const dy = (y - GRID_ORIGIN.y) / TILE_STEP.y;
  return { x: Math.round((dx + dy + GRID_SIZE - 1) / 2), y: Math.round((dy - dx + GRID_SIZE - 1) / 2) };
}
export function tiles(): { x: number; y: number }[] { return Array.from({ length: GRID_SIZE * GRID_SIZE }, (_, index) => ({ x: index % GRID_SIZE, y: Math.floor(index / GRID_SIZE) })); }
export function depth(value: { x: number; y: number }): number { return gridPoint(value.x, value.y).y; }
export function orderedPlacements(state: AppState): IslandPlacement[] { return [...state.island.layout].sort((a, b) => depth(a) - depth(b) || a.x - b.x || a.id.localeCompare(b.id)); }
export function placementFor(state: AppState, inventoryId: string): IslandPlacement | undefined { return state.island.layout.find(item => item.inventoryId === inventoryId); }
export function placementAt(state: AppState, x: number, y: number): IslandPlacement | undefined { return state.island.layout.find(item => item.x === x && item.y === y); }

export function placementError(state: AppState, inventoryId: string, x: number, y: number, movingId = ''): string {
  if (!catalogueItem(state.inventory.find(item => item.id === inventoryId)?.itemId ?? '')) return 'You do not own this decoration.';
  if (worldBlockedTile(state, x, y)) return 'That tile is part of the farmland or a resource node.';
  return globalPlacementError(state, inventoryId, x, y, { movingId });
}

export function placeItem(state: AppState, inventoryId: string, x: number, y: number, now = new Date()): AppState {
  if (placementError(state, inventoryId, x, y)) return state;
  return placeFromInventory(state, inventoryId, x, y, now);
}

export function movePlacement(state: AppState, placementId: string, x: number, y: number, now = new Date()): AppState {
  return movePlacementTo(state, placementId, x, y, now);
}

/** Removing an object only lifts it: ownership stays in the single inventory list (section 7). */
export function removePlacement(state: AppState, placementId: string): AppState {
  return liftPlacement(state, placementId);
}
