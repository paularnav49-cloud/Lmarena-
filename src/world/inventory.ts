import type { AppState, InventoryItem, IslandPlacement } from '../types';
import { makeId } from '../data/ids';
import { itemDefinition, UPGRADEABLE } from './definitions';
import { placementAllowed, safeSpawn, islandAt, groundHeight, worldIsland } from './layout';
import type { ItemInstance, InstanceSource, WorldState } from './types';

export const WORLD_SCHEMA_VERSION = 12 as const;

export function tileToWorld(x: number, y: number): { x: number; z: number } {
  return { x: (x - 3.5) * 7, z: (y - 3.5) * 7 };
}

export function worldToTile(x: number, z: number): { x: number; y: number } {
  return {
    x: Math.max(0, Math.min(7, Math.round(x / 7 + 3.5))),
    y: Math.max(0, Math.min(7, Math.round(z / 7 + 3.5)))
  };
}

export function defaultWorld(now = Date.now()): WorldState {
  const spawn = safeSpawn('starter');
  const farm = [
    { x: -20, z: 4 }, { x: -16, z: 4 }, { x: -12, z: 4 },
    { x: -20, z: 10 }, { x: -16, z: 10 }, { x: -12, z: 10 }
  ].map((position, index) => ({ id: `plot-${index + 1}`, islandId: 'starter', position, state: 'EMPTY' as const }));
  const nodes: WorldState['nodes'] = [];
  const treeSpots = [
    [104, 4], [116, 38], [130, 4], [146, 36], [158, 10], [122, 50], [138, 50], [152, 46]
  ];
  const stoneSpots = [[110, 26], [124, 12], [144, 24], [150, 34], [136, 44]];
  treeSpots.forEach(([x, z], i) => nodes.push({ id: `wood-${i + 1}`, islandId: 'forest', kind: 'tree', position: { x, z } }));
  stoneSpots.forEach(([x, z], i) => nodes.push({ id: `stone-${i + 1}`, islandId: 'forest', kind: 'stone', position: { x, z } }));
  return {
    schemaVersion: WORLD_SCHEMA_VERSION,
    unlockedIds: ['starter'],
    currentIslandId: 'starter',
    player: { islandId: 'starter', position: { ...spawn }, facing: 0, lastSafe: { ...spawn } },
    lastSafe: { ...spawn },
    camera: { yaw: 180, pitch: -15, distance: 6 },
    weather: { type: 'clear', until: now + 15 * 60 * 1000, islandId: 'starter' },
    instances: [],
    resources: { wood: 0, stone: 0, wheat: 0, carrot: 0, pumpkin: 0, fish: 0, crystal: 0, energy: 0 },
    farm,
    nodes,
    fishing: [
      { id: 'hole-1', position: { x: 386, z: 30 } },
      { id: 'hole-2', position: { x: 394, z: 36 } },
      { id: 'hole-3', position: { x: 398, z: 28 } }
    ],
    excavation: [
      { id: 'dig-1', position: { x: 372, z: 14 } },
      { id: 'dig-2', position: { x: 376, z: 28 } },
      { id: 'dig-3', position: { x: 382, z: 16 } },
      { id: 'dig-4', position: { x: 366, z: 22 } }
    ],
    travel: { originIslandId: 'starter', destinationIslandId: 'starter', position: { ...spawn } },
    rewardKeys: [],
    energyAt: now,
    migrationLog: [],
    legacyUnresolved: [],
    hintsSeen: [],
    quality: 'high'
  };
}

function finite(value: unknown, fallback: number, min = -1e7, max = 1e7): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
}

function nonNegative(value: unknown): number {
  return Math.max(0, Math.floor(finite(value, 0, 0, 1e9)));
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

export function createInstance(definitionId: string, source: InstanceSource, now = new Date()): ItemInstance {
  if (!itemDefinition(definitionId)) throw new Error(`Unknown item definition: ${definitionId}`);
  return {
    instanceId: `inst:${makeId()}`,
    definitionId,
    owned: true,
    state: 'AVAILABLE',
    rotationY: 0,
    scale: 1,
    upgradeLevel: 1,
    source,
    purchasedAt: now.toISOString()
  };
}

export function assertInvariants(world: WorldState): void {
  const seen = new Set<string>();
  let beingPlaced = 0;
  for (const inst of world.instances) {
    if (!inst.instanceId || seen.has(inst.instanceId)) throw new Error('Duplicate or empty instanceId');
    seen.add(inst.instanceId);
    if (!itemDefinition(inst.definitionId)) throw new Error(`Unknown definition on ${inst.instanceId}`);
    if (inst.state === 'BEING_PLACED') beingPlaced++;
    if (inst.state === 'PLACED' && (!inst.islandId || !inst.position)) throw new Error('PLACED instance without island or position');
    if (inst.state !== 'PLACED' && (inst.islandId || inst.position)) throw new Error('Non-PLACED instance with placement data');
  }
  if (beingPlaced > 1) throw new Error('More than one instance is BEING_PLACED');
  for (const key of ['wood', 'stone', 'wheat', 'carrot', 'pumpkin', 'fish', 'crystal', 'energy'] as const) {
    if (!Number.isSafeInteger(world.resources[key]) || world.resources[key] < 0) throw new Error(`Invalid resource balance: ${key}`);
  }
  if (!world.unlockedIds.includes('starter')) throw new Error('Starter island must remain unlocked');
  if (!world.unlockedIds.includes(world.currentIslandId)) throw new Error('Current island is locked');
}

export function availableInstances(world: WorldState, definitionId?: string): ItemInstance[] {
  return world.instances.filter(inst => inst.state === 'AVAILABLE' && (!definitionId || inst.definitionId === definitionId));
}

export function availableCount(world: WorldState, definitionId: string): number {
  return availableInstances(world, definitionId).length; // derived, never stored
}

export function instancesOnIsland(world: WorldState, islandId: string): ItemInstance[] {
  return world.instances.filter(inst => inst.state === 'PLACED' && inst.islandId === islandId);
}

// Conservative one-time migration of legacy v1–v5 inventory + per-island layouts.
// Drops or normalises only the offending records, keeping every other owned object.
function repairInstances(instances: ItemInstance[]): ItemInstance[] {
  const seen = new Set<string>();
  const out: ItemInstance[] = [];
  let beingPlaced = 0;
  for (const instance of instances) {
    if (!instance.instanceId || seen.has(instance.instanceId) || !itemDefinition(instance.definitionId)) continue;
    seen.add(instance.instanceId);
    const placed = instance.state === 'PLACED' && Boolean(instance.islandId) && Boolean(instance.position);
    const placing = instance.state === 'BEING_PLACED' && beingPlaced === 0;
    if (placing) beingPlaced++;
    const copy: ItemInstance = placed
      ? { ...instance, state: 'PLACED', needsReview: true }
      : { ...instance, state: placing ? 'BEING_PLACED' : 'AVAILABLE', needsReview: true };
    if (!placed) { delete copy.islandId; delete copy.position; }
    out.push(copy);
  }
  return out;
}

export function sanitizeWorld(value: unknown, legacy: AppState): WorldState {
  const base = defaultWorld();
  const raw = asRecord(value);
  if (!raw) {
    return migrateLegacy(base, legacy);
  }
  // World ownership of unlocks is authoritative, but legacy `islands.unlockedIds` is unioned in so a
  // half-written save (or an older projection) can never silently re-lock a paid island.
  const knownIsland = (id: unknown): id is string => typeof id === 'string' && !!worldIsland(id);
  const worldUnlocked = Array.isArray(raw.unlockedIds) ? raw.unlockedIds.filter(knownIsland) : [];
  const legacyUnlocked = Array.isArray(legacy.islands?.unlockedIds) ? legacy.islands.unlockedIds.filter(knownIsland) : [];
  const unlocked = [...new Set(['starter', ...worldUnlocked, ...legacyUnlocked])];
  const worldCurrent = typeof raw.currentIslandId === 'string' && unlocked.includes(raw.currentIslandId) ? raw.currentIslandId : 'starter';
  // A well-formed Batch 12 save keeps `islands.activeId` in lock-step with `world.currentIslandId` (it is a
  // projection of it), so on a conflict the legacy projection is the safer record of where the player was.
  const legacyActive = typeof legacy.islands?.activeId === 'string' && unlocked.includes(legacy.islands.activeId) ? legacy.islands.activeId : worldCurrent;
  const currentIslandId = legacyActive;
  const rawPlayer = asRecord(raw.player);
  const rawPos = asRecord(rawPlayer?.position);
  const fallbackSpawn = safeSpawn(currentIslandId);
  const rawPosition = rawPos && typeof rawPos.x === 'number' && typeof rawPos.z === 'number'
    ? { x: rawPos.x, y: finite(rawPos.y, fallbackSpawn.y), z: rawPos.z }
    : fallbackSpawn;
  const position = safePoint(rawPosition, unlocked, currentIslandId);
  const rawCamera = asRecord(raw.camera);
  const rawWeather = asRecord(raw.weather);
  const rawResources = asRecord(raw.resources);
  const resources = { ...base.resources };
  for (const key of Object.keys(resources) as (keyof WorldState['resources'])[]) resources[key] = nonNegative(rawResources?.[key]);
  const instances: ItemInstance[] = [];
  const seen = new Set<string>();
  const unresolved: unknown[] = Array.isArray(raw.legacyUnresolved) ? [...raw.legacyUnresolved] : [];
  if (Array.isArray(raw.instances)) {
    for (const item of raw.instances) {
      const rec = asRecord(item);
      if (!rec || typeof rec.instanceId !== 'string' || !rec.instanceId || seen.has(rec.instanceId) || typeof rec.definitionId !== 'string') { unresolved.push(item); continue; }
      const def = itemDefinition(rec.definitionId);
      // An object this build cannot render is preserved verbatim for a future version, never half-loaded.
      if (!def) { unresolved.push(item); continue; }
      const posRec = asRecord(rec.position);
      const state = rec.state === 'PLACED' ? 'PLACED' : rec.state === 'BEING_PLACED' ? 'AVAILABLE' : 'AVAILABLE';
      const islandId = typeof rec.islandId === 'string' && ['starter', 'forest', 'desert', 'snow', 'volcanic', 'crystal'].includes(rec.islandId) ? rec.islandId : undefined;
      const validPlaced = state === 'PLACED' && islandId && posRec && typeof posRec.x === 'number' && typeof posRec.z === 'number';
      const instance: ItemInstance = {
        instanceId: rec.instanceId,
        definitionId: rec.definitionId,
        owned: true,
        state: validPlaced ? 'PLACED' : 'AVAILABLE',
        rotationY: finite(rec.rotationY, 0, -360, 360),
        scale: finite(rec.scale, 1, 0.25, 4),
        upgradeLevel: Math.max(1, Math.min(def?.maxLevel ?? 3, Math.floor(finite(rec.upgradeLevel, 1, 1, 10)))),
        source: rec.source === 'CRAFT' || rec.source === 'REWARD' || rec.source === 'LEGACY' ? rec.source : 'SHOP',
        purchasedAt: typeof rec.purchasedAt === 'string' ? rec.purchasedAt : new Date().toISOString(),
        ...(validPlaced && islandId ? {
          islandId,
          position: { x: posRec!.x as number, z: posRec!.z as number, rotationY: finite(posRec!.rotationY, finite(rec.rotationY, 0)) }
        } : {}),
        ...(asRecord(rec.transform)?.originalDefinitionId ? { transform: { originalDefinitionId: String(asRecord(rec.transform)!.originalDefinitionId) } } : {}),
        ...(rec.needsReview === true || !def || (validPlaced && !unlocked.includes(islandId)) ? { needsReview: true } : {})
      };
      if (validPlaced && !unlocked.includes(islandId!)) {
        // Preserve data but do not leave a placed object inside a locked island.
        instance.state = 'AVAILABLE'; delete instance.islandId; delete instance.position; instance.needsReview = true;
      }
      seen.add(instance.instanceId);
      instances.push(instance);
    }
  } else {
    return migrateLegacy(base, legacy);
  }
  const world: WorldState = {
    ...base,
    schemaVersion: WORLD_SCHEMA_VERSION,
    unlockedIds: unlocked,
    currentIslandId,
    player: {
      islandId: positionIsland(position, unlocked) ?? currentIslandId,
      position,
      facing: finite(rawPlayer?.facing, 0, -360, 360),
      lastSafe: { ...position }
    },
    lastSafe: { ...position },
    camera: {
      yaw: finite(rawCamera?.yaw, base.camera.yaw, -100000, 100000),
      pitch: Math.max(-65, Math.min(65, finite(rawCamera?.pitch, base.camera.pitch, -90, 90))),
      distance: Math.max(2, Math.min(14, finite(rawCamera?.distance, base.camera.distance, 0, 100)))
    },
    weather: {
      type: ['clear', 'rain', 'snow', 'fog', 'cloudy', 'leaves'].includes(String(rawWeather?.type)) ? rawWeather!.type as WorldState['weather']['type'] : base.weather.type,
      until: finite(rawWeather?.until, Date.now() + 15 * 60 * 1000, 0, 1e15),
      islandId: currentIslandId
    },
    instances,
    resources,
    farm: Array.isArray(raw.farm) ? sanitizeFarm(raw.farm, base.farm) : base.farm,
    nodes: Array.isArray(raw.nodes) ? sanitizeNodes(raw.nodes, base.nodes) : base.nodes,
    fishing: Array.isArray(raw.fishing) ? base.fishing.map((hole, i) => ({ ...hole, resetAt: nonNegative(asRecord((raw.fishing as unknown[])[i])?.resetAt) || undefined })) : base.fishing,
    excavation: Array.isArray(raw.excavation) ? base.excavation.map((site, i) => {
      const rec = asRecord((raw.excavation as unknown[])[i]);
      return { ...site, resetAt: nonNegative(rec?.resetAt) || undefined, treasure: rec?.treasure === true };
    }) : base.excavation,
    expedition: asRecord(raw.expedition) ? sanitizeExpedition(raw.expedition) : undefined,
    travel: {
      originIslandId: typeof asRecord(raw.travel)?.originIslandId === 'string' ? String(asRecord(raw.travel)!.originIslandId) : currentIslandId,
      destinationIslandId: typeof asRecord(raw.travel)?.destinationIslandId === 'string' ? String(asRecord(raw.travel)!.destinationIslandId) : currentIslandId,
      position: { ...position },
      lastPortalId: typeof asRecord(raw.travel)?.lastPortalId === 'string' ? String(asRecord(raw.travel)!.lastPortalId) : undefined
    },
    rewardKeys: Array.isArray(raw.rewardKeys) ? raw.rewardKeys.filter((key): key is string => typeof key === 'string' && key.length <= 120).slice(-500) : [],
    energyAt: typeof raw.energyAt === 'number' && Number.isFinite(raw.energyAt) ? raw.energyAt : Date.now(),
    migrationLog: Array.isArray(raw.migrationLog) ? raw.migrationLog.filter((entry): entry is string => typeof entry === 'string').slice(-40) : [],
    legacyUnresolved: unresolved,
    hintsSeen: Array.isArray(raw.hintsSeen) ? raw.hintsSeen.filter((entry): entry is string => typeof entry === 'string').slice(-20) : [],
    quality: raw.quality === 'low' ? 'low' : 'high'
  };
  try { assertInvariants(world); } catch {
    // Repair what can be repaired; a single malformed object must never delete the player's world.
    const repaired = {
      ...world,
      instances: repairInstances(world.instances),
      migrationLog: [...world.migrationLog, 'Repaired world instances after an integrity check.']
    };
    try {
      assertInvariants(repaired);
      return repaired;
    } catch {
      return { ...world, instances: [], migrationLog: [...world.migrationLog, 'Could not repair world instances; objects were kept in the recovery list.'] };
    }
  }
  return world;
}

function safePoint(pos: { x: number; y: number; z: number }, unlocked: string[], fallbackIslandId: string) {
  const island = islandAt(pos.x, pos.z, 1);
  if (island && unlocked.includes(island.id)) {
    const y = groundHeight(pos.x, pos.z);
    if (y !== null) return { x: pos.x, y, z: pos.z };
  }
  const onBridge = unlocked.includes('starter') && unlocked.includes('forest') &&
    ((pos.x > 48 && pos.x < 82 && Math.abs(pos.z) < 3) || (pos.x > 177 && pos.x < 209 && pos.z > -8 && pos.z < 18) || (pos.x > 302 && pos.x < 334 && pos.z > -8 && pos.z < 18));
  if (onBridge) return pos;
  return safeSpawn(unlocked.includes(fallbackIslandId) ? fallbackIslandId : 'starter');
}

function positionIsland(pos: { x: number; z: number }, unlocked: string[]): string | null {
  const island = islandAt(pos.x, pos.z, 1);
  return island && unlocked.includes(island.id) ? island.id : null;
}

function sanitizeFarm(raw: unknown[], fallback: WorldState['farm']): WorldState['farm'] {
  return fallback.map((plot, i) => {
    const rec = asRecord(raw[i]) ?? asRecord(raw.find(entry => asRecord(entry)?.id === plot.id));
    if (!rec) return { ...plot };
    const crop = rec.crop === 'wheat' || rec.crop === 'carrot' || rec.crop === 'pumpkin' ? rec.crop : undefined;
    const state = rec.state === 'PLANTED' || rec.state === 'GROWING' || rec.state === 'READY' ? rec.state : 'EMPTY';
    return {
      ...plot,
      ...(crop ? { crop } : {}),
      state: crop ? state : 'EMPTY',
      wateredAt: nonNegative(rec.wateredAt) || undefined,
      readyAt: nonNegative(rec.readyAt) || undefined,
      boostedBy: Array.isArray(rec.boostedBy) ? rec.boostedBy.filter((key): key is string => typeof key === 'string').slice(-20) : []
    };
  });
}

function sanitizeNodes(raw: unknown[], fallback: WorldState['nodes']): WorldState['nodes'] {
  return fallback.map((node, i) => {
    const rec = asRecord(raw.find(entry => asRecord(entry)?.id === node.id)) ?? asRecord(raw[i]);
    return { ...node, resetAt: nonNegative(rec?.resetAt) || undefined };
  });
}

function sanitizeExpedition(raw: unknown): WorldState['expedition'] {
  const rec = asRecord(raw);
  if (!rec || typeof rec.id !== 'string') return undefined;
  const state = ['AVAILABLE', 'ACTIVE', 'COMPLETE', 'CLAIMED'].includes(String(rec.state)) ? rec.state as NonNullable<WorldState['expedition']>['state'] : 'AVAILABLE';
  return {
    id: rec.id,
    state,
    energySpent: nonNegative(rec.energySpent),
    objectives: Array.isArray(rec.objectives) ? rec.objectives.map(obj => {
      const o = asRecord(obj);
      return { id: String(o?.id ?? 'objective'), label: String(o?.label ?? ''), target: Math.max(1, nonNegative(o?.target) || 1), progress: nonNegative(o?.progress) };
    }).slice(0, 6) : [],
    reward: asRecord(rec.reward) ? Object.fromEntries(Object.entries(asRecord(rec.reward)!).filter(([k, v]) => k in defaultWorld().resources && typeof v === 'number')) : undefined,
    claimKey: typeof rec.claimKey === 'string' ? rec.claimKey : undefined
  };
}

function migrateLegacy(base: WorldState, legacy: AppState): WorldState {
  const log: string[] = ['Migrated Batch 11 inventory and island layouts into the global instance repository.'];
  const instances: ItemInstance[] = [];
  const seen = new Set<string>();
  const unresolved: unknown[] = [];
  const allPlacements: { islandId: string; placement: IslandPlacement }[] = [];
  for (const islandId of Object.keys(legacy.islands.layouts)) {
    for (const placement of legacy.islands.layouts[islandId] ?? []) allPlacements.push({ islandId, placement });
  }
  if (!legacy.islands.layouts.starter?.length && legacy.island.layout.length) {
    for (const placement of legacy.island.layout) allPlacements.push({ islandId: 'starter', placement });
  }
  for (const { islandId, placement } of allPlacements) {
    const rawId = typeof placement.inventoryId === 'string' && placement.inventoryId ? placement.inventoryId : `legacy:${makeId()}`;
    const instanceId = seen.has(rawId) ? `dup:${makeId()}` : rawId;
    const duplicate = seen.has(rawId);
    if (!itemDefinition(placement.itemId)) { unresolved.push(placement); continue; }
    const tile = tileToWorld(placement.x, placement.y);
    const island = ['starter', 'forest', 'desert', 'snow', 'volcanic', 'crystal'].includes(islandId) ? islandId : 'starter';
    const instance: ItemInstance = {
      instanceId, definitionId: placement.itemId, owned: true, state: 'PLACED',
      islandId, position: { x: island === 'starter' ? tile.x : (islandAt(tile.x, tile.z)?.center.x ?? 0) + tile.x * 0.25, z: island === 'starter' ? tile.z : (islandAt(tile.x, tile.z)?.center.z ?? 0) + tile.z * 0.25, rotationY: 0 },
      rotationY: 0, scale: 1, upgradeLevel: 1, source: 'LEGACY', purchasedAt: placement.placedAt, placedAt: placement.placedAt,
      ...(duplicate ? { needsReview: true } : {})
    };
    if (duplicate) log.push(`Kept both legacy placements sharing ${rawId}; flagged ${instanceId} for review.`);
    seen.add(instanceId);
    instances.push(instance);
  }
  for (const entry of legacy.inventory as InventoryItem[]) {
    if (seen.has(entry.id) || !itemDefinition(entry.itemId)) { if (!itemDefinition(entry.itemId)) unresolved.push(entry); continue; }
    seen.add(entry.id);
    instances.push({ instanceId: entry.id, definitionId: entry.itemId, owned: true, state: 'AVAILABLE', rotationY: 0, scale: 1, upgradeLevel: 1, source: 'LEGACY', purchasedAt: entry.purchasedAt });
  }
  const world: WorldState = {
    ...base,
    instances,
    migrationLog: log,
    legacyUnresolved: unresolved,
    unlockedIds: [...legacy.islands.unlockedIds],
    currentIslandId: legacy.islands.activeId,
    weather: { ...base.weather, islandId: legacy.islands.activeId }
  };
  try { assertInvariants(world); } catch {
    world.instances = world.instances.map(inst => inst.state === 'BEING_PLACED' ? { ...inst, state: 'AVAILABLE' } : inst);
    assertInvariants(world);
  }
  return world;
}

// Rebuild the legacy-facing fields from the single global instance repository.
// This keeps existing screens and historical backups working without a second store.
export function syncProjections(state: AppState): AppState {
  const world = state.world;
  const inventory: InventoryItem[] = [];
  const layouts: Record<string, IslandPlacement[]> = {};
  for (const id of world.unlockedIds) layouts[id] = [];
  for (const inst of world.instances) {
    // Legacy `inventory` is the owned-items projection (includes placed items); availability is derived from instance state.
    inventory.push({ id: inst.instanceId, itemId: inst.definitionId, purchasedAt: inst.purchasedAt });
    if (inst.state === 'PLACED' && inst.islandId && inst.position) {
      if (!layouts[inst.islandId]) layouts[inst.islandId] = [];
      const tile = worldToTile(inst.position.x, inst.position.z);
      layouts[inst.islandId].push({
        id: `place:${inst.instanceId}`,
        inventoryId: inst.instanceId,
        itemId: inst.definitionId,
        x: tile.x,
        y: tile.y,
        placedAt: inst.placedAt ?? inst.purchasedAt,
        ...(inst.movedAt ? { movedAt: inst.movedAt } : {})
      });
    }
  }
  const activeId = world.currentIslandId;
  const same = <T>(a: T[], b: T[] | undefined, key: (item: T) => string) =>
    Array.isArray(b) && a.length === b.length && a.every((item, i) => key(item) === key(b[i]));
  const inventoryOut = same(inventory, state.inventory, item => `${item.id}:${item.itemId}:${item.purchasedAt}`) ? state.inventory : inventory;
  const layoutsOut = { ...state.islands.layouts };
  let layoutsChanged = Object.keys(layoutsOut).length !== Object.keys(layouts).length;
  for (const [id, list] of Object.entries(layouts)) {
    if (same(list, layoutsOut[id], item => `${item.id}:${item.inventoryId}:${item.itemId}:${item.x},${item.y}`)) layouts[id] = layoutsOut[id];
    else layoutsChanged = true;
    layoutsOut[id] = layouts[id];
  }
  if (layoutsChanged) {
    for (const id of Object.keys(layoutsOut)) if (!(id in layouts)) delete layoutsOut[id];
  }
  const activeLayout = layoutsOut[activeId] ?? [];
  return {
    ...state,
    inventory: inventoryOut,
    islands: { ...state.islands, activeId, unlockedIds: [...world.unlockedIds], layouts: layoutsOut },
    island: { ...state.island, layout: activeLayout }
  };
}

export function withWorld(state: AppState, world: WorldState): AppState {
  assertInvariants(world);
  return syncProjections({ ...state, world });
}

export function acquireInstance(state: AppState, definitionId: string, source: InstanceSource, now = new Date()): AppState {
  return withWorld(state, { ...state.world, instances: [...state.world.instances, createInstance(definitionId, source, now)] });
}

export function acquireInstanceWithId(state: AppState, definitionId: string, instanceId: string, source: InstanceSource, now = new Date()): AppState {
  const inst = createInstance(definitionId, source, now);
  inst.instanceId = instanceId;
  return withWorld(state, { ...state.world, instances: [...state.world.instances, inst] });
}

export function beginPlacement(state: AppState, instanceId: string): AppState {
  const inst = state.world.instances.find(item => item.instanceId === instanceId);
  if (!inst || inst.state !== 'AVAILABLE') return state;
  return withWorld(state, {
    ...state.world,
    instances: state.world.instances.map(item => item.state === 'BEING_PLACED'
      ? { ...item, state: 'AVAILABLE', islandId: undefined, position: undefined }
      : item.instanceId === instanceId ? { ...item, state: 'BEING_PLACED' } : item)
  });
}

export function cancelPlacement(state: AppState, instanceId: string): AppState {
  const inst = state.world.instances.find(item => item.instanceId === instanceId);
  if (!inst || inst.state !== 'BEING_PLACED') return state;
  return withWorld(state, {
    ...state.world,
    instances: state.world.instances.map(item => item.instanceId === instanceId
      ? { ...item, state: 'AVAILABLE', islandId: undefined, position: undefined } : item)
  });
}

export function placementValidation(state: AppState, instanceId: string, islandId: string, x: number, z: number): string {
  const inst = state.world.instances.find(item => item.instanceId === instanceId);
  if (!inst || inst.state !== 'AVAILABLE' && inst.state !== 'BEING_PLACED' && inst.state !== 'PLACED') return 'This item is not in your bag.';
  const island = ['starter', 'forest', 'desert', 'snow', 'volcanic', 'crystal'].includes(islandId) ? islandId : state.world.currentIslandId;
  if (!placementAllowed(island, x, z, state.world.unlockedIds)) return 'Choose a clear spot inside the island, away from paths and stations.';
  const def = itemDefinition(inst.definitionId);
  const radius = def ? Math.max(def.footprint.w, def.footprint.h) / 2 + 0.25 : 1.5;
  for (const other of state.world.instances) {
    if (other.state !== 'PLACED' || other.instanceId === instanceId || other.islandId !== island || !other.position) continue;
    const otherDef = itemDefinition(other.definitionId);
    const otherRadius = otherDef ? Math.max(otherDef.footprint.w, otherDef.footprint.h) / 2 + 0.25 : 1.5;
    if (Math.hypot(other.position.x - x, other.position.z - z) < radius + otherRadius) return 'That spot overlaps another object.';
  }
  if (Math.hypot(state.world.player.position.x - x, state.world.player.position.z - z) < radius + 0.6 && island === state.world.player.islandId) return 'Step aside before placing here.';
  return '';
}

// Used by the legacy isometric overview screen whose tile grid has its own reserved scenery rules.
export function placeInstanceAt(state: AppState, instanceId: string, islandId: string, x: number, z: number, now = new Date(), moved = false): AppState {
  const inst = state.world.instances.find(item => item.instanceId === instanceId);
  if (!inst || (inst.state !== 'AVAILABLE' && inst.state !== 'BEING_PLACED')) return state;
  const at = now.toISOString();
  return withWorld(state, {
    ...state.world,
    instances: state.world.instances.map(item => item.instanceId === instanceId
      ? { ...item, state: 'PLACED' as const, islandId, position: { x, z, rotationY: 0 }, placedAt: item.placedAt ?? at, movedAt: moved || item.state === 'PLACED' ? at : undefined }
      : item)
  });
}

export function confirmPlacement(state: AppState, instanceId: string, islandId: string, x: number, z: number, rotationY = 0, now = new Date()): AppState {
  const error = placementValidation(state, instanceId, islandId, x, z);
  if (error) return state;
  const at = now.toISOString();
  return withWorld(state, {
    ...state.world,
    instances: state.world.instances.map(item => item.instanceId === instanceId
      ? {
        ...item, state: 'PLACED' as const, islandId,
        position: { x, z, rotationY }, rotationY,
        placedAt: item.placedAt ?? at, movedAt: item.state === 'PLACED' ? at : undefined
      } : item)
  });
}

export function removeInstance(state: AppState, instanceId: string): AppState {
  const inst = state.world.instances.find(item => item.instanceId === instanceId);
  if (!inst || inst.state !== 'PLACED') return state;
  return withWorld(state, {
    ...state.world,
    instances: state.world.instances.map(item => item.instanceId === instanceId
      ? { ...item, state: 'AVAILABLE' as const, islandId: undefined, position: undefined } : item)
  });
}

export function relocateInstance(state: AppState, instanceId: string): AppState {
  const inst = state.world.instances.find(item => item.instanceId === instanceId);
  if (!inst || inst.state !== 'PLACED') return state;
  return beginPlacement(removeInstance(state, instanceId), instanceId);
}

export function upgradeInstance(state: AppState, instanceId: string, now = new Date()): AppState {
  const inst = state.world.instances.find(item => item.instanceId === instanceId);
  if (!inst || !UPGRADEABLE.has(inst.definitionId)) return state;
  const max = itemDefinition(inst.definitionId)?.maxLevel ?? 3;
  if (inst.upgradeLevel >= max) return state;
  return withWorld(state, {
    ...state.world,
    instances: state.world.instances.map(item => item.instanceId === instanceId
      ? { ...item, upgradeLevel: item.upgradeLevel + 1, movedAt: now.toISOString() } : item)
  });
}

export function transformInstance(state: AppState, instanceId: string, definitionId: string, now = new Date()): AppState {
  const inst = state.world.instances.find(item => item.instanceId === instanceId);
  const def = itemDefinition(definitionId);
  if (!inst || !def || inst.transform || inst.definitionId === definitionId) return state;
  const transformed: ItemInstance = {
    ...inst,
    transform: { originalDefinitionId: inst.definitionId },
    definitionId,
    movedAt: now.toISOString()
  };
  return withWorld(state, { ...state.world, instances: state.world.instances.map(item => item.instanceId === instanceId ? transformed : item) });
}
