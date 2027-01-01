import type { AppState } from '../types';
import { islandPlan } from './islandplan';
import { NODES, type NodeDefinition } from './world';
import { walkableAt, WALK_RADIUS, bridgesFrom } from './worldmap';

/**
 * Batch 17 §1: with the island almost three times larger, the old 8x8 decoration tile grid is too small
 * to spread resource nodes across the walkable area. Nodes therefore get their own world layout: a
 * deterministic golden-angle spiral in metres, pushed clear of bridge mouths, the shop, the guide and
 * each other. The tile coordinates on the node definitions stay untouched, so activity keys and the
 * work directory keep working.
 */

export interface NodeWorld { x: number; z: number; }

const GOLDEN = 2.399963229728653;

export interface NodeLayoutOptions {
  /** Minimum distance between two nodes, in metres. */
  spacing?: number;
  /** Minimum distance from the shop, the guide and the work area. */
  clearance?: number;
}

/**
 * World position of a node. Deterministic for a given island and node order, so the renderer, the
 * prompt and the tests all agree without storing anything in the save.
 */
const layoutCache = new Map<string, (NodeDefinition & NodeWorld & { walkable: boolean })[]>();

/** Stable cache key: the island plus the bridge mouths that shape the clearance rules. */
function layoutKey(state: AppState, islandId: string): string {
  const plan = islandPlan(islandId);
  const mouths = bridgesFrom(state, islandId).map(bridge => `${bridge.ax.toFixed(1)},${bridge.az.toFixed(1)}`).join('|');
  return `${islandId}:${plan.shop.x},${plan.shop.z}:${plan.guide.x},${plan.guide.z}:${mouths}`;
}

/** World position of one node, resolved against the same layout the renderer uses. */
export function nodeWorldPosition(state: AppState, node: NodeDefinition, _options: NodeLayoutOptions = {}): NodeWorld {
  const layout = nodeLayout(state, node.islandId);
  const match = layout.find(entry => entry.id === node.id);
  return match ? { x: match.x, z: match.z } : { x: 0, z: 0 };
}

/**
 * Every node of an island with its world position and reachability, in one pass. Used by the renderer
 * and by the proximity prompt, so a node can never be drawn somewhere the player cannot stand.
 */
export function nodeLayout(state: AppState, islandId = state.islands.activeId): (NodeDefinition & NodeWorld & { walkable: boolean })[] {
  const key = layoutKey(state, islandId);
  const cached = layoutCache.get(key);
  if (cached) return cached;
  const nodes = NODES.filter(entry => entry.islandId === islandId);
  const placed: NodeWorld[] = [];
  const plan = islandPlan(islandId);
  const bridges = bridgesFrom(state, islandId);
  const result = nodes.map((node, index) => {
    let position: NodeWorld | undefined;
    for (let attempt = 0; attempt < 64; attempt += 1) {
      const step = index + attempt * 0.37;
      const angle = 0.4 + step * GOLDEN + (attempt % 3) * 0.11;
      const radius = 4.6 + ((step * 1.7) % 8.4) + (attempt % 2) * 1.1;
      const point = { x: Math.cos(angle) * radius, z: Math.sin(angle) * radius };
      if (Math.hypot(point.x, point.z) > WALK_RADIUS - 1.6) continue;
      if (bridges.some(bridge => Math.hypot(point.x - bridge.ax, point.z - bridge.az) < 3.4)) continue;
      if ([plan.shop, plan.guide, plan.work].some(landmark => Math.hypot(point.x - landmark.x, point.z - landmark.z) < 3.6)) continue;
      if (placed.some(other => Math.hypot(point.x - other.x, point.z - other.z) < 2.3)) continue;
      position = point;
      break;
    }
    const resolved = position ?? { x: Math.cos(index * GOLDEN) * (WALK_RADIUS - 3), z: Math.sin(index * GOLDEN) * (WALK_RADIUS - 3) };
    placed.push(resolved);
    return { ...node, ...resolved, walkable: walkableAt(state, resolved.x, resolved.z, islandId).ok };
  });
  layoutCache.set(key, result);
  return result;
}
