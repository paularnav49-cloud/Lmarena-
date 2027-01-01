import type { AppState, Completion, Habit, HabitCategory, HabitDifficulty, HabitIcon, HabitSchedule, InventoryItem, IslandPlacement, PurchaseTransaction, SkillSlot, ToolId, ToolRecord, Weekday } from '../types';
import { addDays, localDate, parseDate, validDate } from './dates';
import { categories, difficulties, isBuiltinIcon, normalizeSchedule, normalizeTitle, validEmoji } from './habits';
import { completionId, makeId } from './ids';
import { reservedTile, validTile } from './island';
import { defaultRewards, rewardXPForCompletion, sanitizeRewards } from './rewards';
import { shopItem } from './shop';
import { defaultIslandProgress, ISLANDS, islandDefinition } from './islands';
import { ACHIEVEMENTS, PETS, missionSet } from './living';
import { defaultFarm, emptyWork, ENERGY_CAP, EXPEDITIONS, NODES, nodeKey, PLOT_TILES, FARM_ISLAND_ID } from './world';
import { repairItemState } from './inventory';
import { TOOLS, toolById } from './tools';
import { repairEconomy } from './economy';
import { catalogueItem, isCatalogueItem } from './catalogue';

export const STORAGE_KEY = 'habitisland:data:v1';
export const HISTORY_KEY = 'habitisland:history:v1';
export const SCHEMA_VERSION = 7 as const;
export { habitIcons } from './habits';
export { makeId } from './ids';

export function defaultState(): AppState {
  const startedAt = new Date().toISOString();
  return {
    version: SCHEMA_VERSION,
    profile: { name: '', onboarded: false, startedAt, startedDate: localDate() },
    island: { name: 'Evergreen Isle', layout: [] },
    islands: defaultIslandProgress(),
    preferences: { motion: 'gentle', theme: 'system', remindersEnabled: false, reminderTime: '20:00', reminderTimes: {} },
    habits: [], completions: [], rewards: defaultRewards(), tools: { owned: { 'hoe.basic': { id: 'hoe.basic', islandId: 'starter', tier: 0, purchasedAt: startedAt }, 'can.basic': { id: 'can.basic', islandId: 'starter', tier: 0, purchasedAt: startedAt } }, equipped: { hoe: 'hoe.basic', can: 'can.basic' }, purchases: [] }, inventory: [], purchases: [], pets: { owned: [], placements: {} }, world: { upgrades: { starter: 1 }, weather: 'sunshine', dayNightAuto: false, phase: 'day', work: { ...emptyWork(), farm: defaultFarm() } }, achievements: { claimed: [] }, missions: { date: localDate(), claimed: [] }
  };
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value: unknown, fallback: string, max: number): string {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : fallback;
}

function icon(value: unknown): HabitIcon {
  return typeof value === 'string' && (isBuiltinIcon(value) || validEmoji(value)) && value.trim() ? Array.from(value.trim()).slice(0, 12).join('') : 'leaf';
}

function category(value: unknown): HabitCategory {
  return categories.includes(value as HabitCategory) ? value as HabitCategory : 'Personal';
}

function difficulty(value: unknown): HabitDifficulty {
  return difficulties.includes(value as HabitDifficulty) ? value as HabitDifficulty : 'Normal';
}

function schedule(value: unknown): HabitSchedule {
  if (!isRecord(value)) return { type: 'daily' };
  if (value.type === 'weekdays' && Array.isArray(value.days)) {
    const days = [...new Set(value.days.filter((day): day is Weekday => Number.isInteger(day) && Number(day) >= 0 && Number(day) <= 6))] as Weekday[];
    return days.length ? { type: 'weekdays', days } : { type: 'daily' };
  }
  if (value.type === 'weekly' && Number.isInteger(value.times) && Number(value.times) >= 1 && Number(value.times) <= 7) return { type: 'weekly', times: Number(value.times) };
  if ((value.type === 'once' || value.type === 'one-time' || value.type === 'date') && validDate(value.date)) return { type: 'once', date: value.date };
  return { type: 'daily' };
}

function timestamp(value: unknown, fallback = new Date().toISOString()): string {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? value : fallback;
}

function safeId(value: unknown): value is string { return typeof value === 'string' && value.length > 0 && value.length <= 160; }
function safeItem(value: unknown): value is string { return typeof value === 'string' && isCatalogueItem(value); }

function sanitizeInventory(value: unknown): InventoryItem[] {
  if (!Array.isArray(value)) return [];
  const ids = new Set<string>(); const unique = new Set<string>(); const result: InventoryItem[] = [];
  for (const raw of value) {
    if (!isRecord(raw) || !safeId(raw.id) || ids.has(raw.id) || !safeItem(raw.itemId)) continue;
    const item = catalogueItem(raw.itemId)!;
    if (item.unique && unique.has(raw.itemId)) continue;
    ids.add(raw.id); if (item.unique) unique.add(raw.itemId);
    result.push({
      id: raw.id, itemId: raw.itemId, purchasedAt: timestamp(raw.purchasedAt),
      ...(Number.isInteger(raw.level) && Number(raw.level) >= 2 ? { level: Math.min(3, Number(raw.level)) } : {}),
      ...(typeof raw.originalItemId === 'string' && isCatalogueItem(raw.originalItemId) ? { originalItemId: raw.originalItemId } : {}),
      ...(typeof raw.transformedAt === 'string' && !Number.isNaN(Date.parse(raw.transformedAt)) ? { transformedAt: raw.transformedAt } : {}),
      ...(raw.source === 'shop' || raw.source === 'market' || raw.source === 'craft' || raw.source === 'crystal' ? { source: raw.source } : {})
    });
  }
  return result;
}

function sanitizePurchases(value: unknown, inventory: InventoryItem[], ledger: AppState['rewards']['ledger']): PurchaseTransaction[] {
  const result: PurchaseTransaction[] = []; const ids = new Set<string>(); const requests = new Set<string>(); const inventoryIds = new Set<string>();
  const rawList = Array.isArray(value) ? value : [];
  for (const raw of rawList) {
    if (!isRecord(raw) || !safeId(raw.id) || ids.has(raw.id) || !safeItem(raw.itemId) || !shopItem(raw.itemId) || !safeId(raw.inventoryId) || inventoryIds.has(raw.inventoryId) || typeof raw.price !== 'number' || !Number.isSafeInteger(raw.price) || raw.price <= 0 || raw.price > 1_000_000_000 || !validDate(raw.date)) continue;
    const requestId = safeId(raw.requestId) ? raw.requestId : undefined;
    if (requestId && requests.has(requestId)) continue;
    let entry = inventory.find(item => item.id === raw.inventoryId && item.itemId === raw.itemId);
    if (!entry) {
      if (shopItem(raw.itemId)!.unique && inventory.some(item => item.itemId === raw.itemId)) continue;
      entry = { id: raw.inventoryId, itemId: raw.itemId, purchasedAt: timestamp(raw.at) }; inventory.push(entry);
    }
    ids.add(raw.id); inventoryIds.add(raw.inventoryId); if (requestId) requests.add(requestId);
    result.push({ id: raw.id, itemId: raw.itemId, inventoryId: raw.inventoryId, price: raw.price, date: raw.date, at: timestamp(raw.at), balanceAfter: typeof raw.balanceAfter === 'number' && Number.isSafeInteger(raw.balanceAfter) && raw.balanceAfter >= 0 ? raw.balanceAfter : 0, ...(requestId ? { requestId } : {}) });
  }
  // Reconcile valid purchase ledger entries if the separate purchase mirror was interrupted.
  for (const transaction of ledger) {
    if (transaction.kind !== 'purchase' || !safeId(transaction.itemId) || !shopItem(transaction.itemId) || !safeId(transaction.inventoryId) || ids.has(transaction.id) || inventoryIds.has(transaction.inventoryId)) continue;
    let entry = inventory.find(item => item.id === transaction.inventoryId && item.itemId === transaction.itemId);
    if (!entry) {
      if (shopItem(transaction.itemId)!.unique && inventory.some(item => item.itemId === transaction.itemId)) continue;
      entry = { id: transaction.inventoryId, itemId: transaction.itemId, purchasedAt: transaction.at }; inventory.push(entry);
    }
    ids.add(transaction.id); inventoryIds.add(transaction.inventoryId);
    result.push({ id: transaction.id, itemId: transaction.itemId, inventoryId: transaction.inventoryId, price: -transaction.amount, date: transaction.date, at: transaction.at, balanceAfter: transaction.balanceAfter });
  }
  return result;
}

function sanitizeLayout(value: unknown, inventory: InventoryItem[], islandId = 'starter'): IslandPlacement[] {
  if (!Array.isArray(value)) return [];
  const ids = new Set<string>(); const owned = new Set<string>(); const occupied = new Set<string>(); const result: IslandPlacement[] = [];
  for (const raw of value) {
    if (!isRecord(raw) || !safeId(raw.id) || ids.has(raw.id) || !safeId(raw.inventoryId) || owned.has(raw.inventoryId) || typeof raw.x !== 'number' || typeof raw.y !== 'number' || !validTile(raw.x, raw.y) || !safeItem(raw.itemId)) continue;
    if (!inventory.some(item => item.id === raw.inventoryId && item.itemId === raw.itemId)) continue;
    const key = `${raw.x},${raw.y}`;
    if (occupied.has(key) || reservedTile(raw.x, raw.y, islandId)) continue;
    ids.add(raw.id); owned.add(raw.inventoryId); occupied.add(key);
    result.push({ id: raw.id, inventoryId: raw.inventoryId, itemId: raw.itemId, x: raw.x, y: raw.y, placedAt: timestamp(raw.placedAt), ...(typeof raw.movedAt === 'string' && !Number.isNaN(Date.parse(raw.movedAt)) ? { movedAt: raw.movedAt } : {}) });
  }
  return result;
}


/** Batch 12 world work: every timer is clamped so a moved clock can never create free progress. */
function sanitizeWork(value: unknown, now = new Date()): AppState['world']['work'] {
  const base = { ...emptyWork(), farm: defaultFarm() };
  if (!isRecord(value)) return base;
  const limit = 1_000_000;
  const count = (input: unknown, max = limit): number => typeof input === 'number' && Number.isSafeInteger(input) && input >= 0 && input <= max ? input : 0;
  const stamp = (input: unknown): string | undefined => typeof input === 'string' && !Number.isNaN(Date.parse(input)) ? input : undefined;
  const resources: AppState['world']['work']['resources'] = { ...base.resources };
  if (isRecord(value.resources)) for (const key of Object.keys(resources) as (keyof typeof resources)[]) {
    const raw = value.resources[key];
    // balances are clamped, never trusted: a hostile or corrupted save cannot inflate the economy
    resources[key] = typeof raw === 'number' && Number.isFinite(raw) ? Math.min(limit, Math.max(0, Math.floor(raw))) : 0;
  }
  const plotIds = new Set(PLOT_TILES.map((_tile, index) => `plot-${index + 1}`));
  const crops = ['wheat', 'carrot', 'pumpkin'];
  const farm: AppState['world']['work']['farm'] = [];
  const rawFarm = Array.isArray(value.farm) ? value.farm : [];
  const seenPlots = new Set<string>();
  for (const raw of rawFarm) {
    if (!isRecord(raw) || typeof raw.id !== 'string' || !plotIds.has(raw.id) || seenPlots.has(raw.id)) continue;
    const tile = PLOT_TILES[Number(raw.id.slice(5)) - 1];
    if (!tile) continue;
    seenPlots.add(raw.id);
    const crop = typeof raw.crop === 'string' && crops.includes(raw.crop) ? raw.crop as 'wheat' | 'carrot' | 'pumpkin' : '';
    const plantedAt = stamp(raw.plantedAt);
    const wateredAt = stamp(raw.wateredAt);
    farm.push({
      id: raw.id, islandId: FARM_ISLAND_ID, x: tile.x, y: tile.y, crop: crop && plantedAt ? crop : '',
      ...(crop && plantedAt ? { plantedAt } : {}),
      ...(crop && plantedAt && wateredAt ? { wateredAt } : {}),
      ...(count(raw.boostMinutes, 60 * 24 * 8) ? { boostMinutes: count(raw.boostMinutes, 60 * 24 * 8) } : {}),
      ...(stamp(raw.harvestedAt) ? { harvestedAt: stamp(raw.harvestedAt) } : {})
    });
  }
  for (const plot of defaultFarm()) if (!seenPlots.has(plot.id)) farm.push(plot);
  const nodes: Record<string, string> = {};
  const allowedNodes = new Set(NODES.map(node => nodeKey(node)));
  if (isRecord(value.nodes)) for (const [key, reset] of Object.entries(value.nodes)) {
    if (!allowedNodes.has(key)) continue;
    const at = typeof reset === 'string' ? Date.parse(reset) : NaN;
    if (Number.isNaN(at)) continue;
    const node = NODES.find(entry => nodeKey(entry) === key)!;
    // A rolled-back clock must never leave a node resting longer than its full cooldown.
    nodes[key] = new Date(Math.min(at, now.getTime() + node.cooldownMinutes * 60_000)).toISOString();
  }
  const expeditions: AppState['world']['work']['expeditions'] = [];
  let active = 0;
  const rawExpeditions = Array.isArray(value.expeditions) ? value.expeditions : [];
  for (const raw of rawExpeditions) {
    if (!isRecord(raw) || typeof raw.id !== 'string' || typeof raw.kind !== 'string') continue;
    const definition = EXPEDITIONS.find(entry => entry.kind === raw.kind);
    if (!definition) continue;
    const claimedAt = stamp(raw.claimedAt);
    if (!claimedAt && active > 0) continue;
    if (!claimedAt) active += 1;
    const progress: Record<string, number> = {};
    for (const objective of definition.objectives) {
      const rawValue = isRecord(raw.progress) ? raw.progress[objective.kind] : undefined;
      progress[objective.kind] = typeof rawValue === 'number' && Number.isFinite(rawValue) ? Math.min(objective.target, Math.max(0, Math.floor(rawValue))) : 0;
    }
    expeditions.push({
      id: raw.id, kind: definition.kind, islandId: definition.islandId,
      startedAt: stamp(raw.startedAt) ?? now.toISOString(),
      objectives: definition.objectives.map(objective => ({ kind: objective.kind, target: objective.target })),
      progress,
      ...(claimedAt ? { claimedAt } : {})
    });
  }
  const dayMap = (input: unknown): Record<string, string> => {
    const result: Record<string, string> = {};
    if (!isRecord(input)) return result;
    for (const [key, day] of Object.entries(input)) if (typeof key === 'string' && typeof day === 'string' && validDate(day)) result[key.slice(0, 120)] = day;
    return result;
  };
  const consumables: AppState['world']['work']['consumables'] = { ...base.consumables };
  if (isRecord(value.consumables)) for (const key of Object.keys(consumables) as (keyof typeof consumables)[]) {
    const raw = value.consumables[key];
    consumables[key] = typeof raw === 'number' && Number.isFinite(raw) ? Math.min(limit, Math.max(0, Math.floor(raw))) : 0;
  }
  const rawWork = isRecord(value.work) ? value.work : {};
  const claims: AppState['world']['work']['work']['claims'] = [];
  const seenClaims = new Set<string>();
  if (Array.isArray(rawWork.claims)) for (const raw of rawWork.claims.slice(-200)) {
    if (!isRecord(raw) || typeof raw.key !== 'string' || !raw.key || seenClaims.has(raw.key)) continue;
    if (typeof raw.activityId !== 'string' || typeof raw.targetKey !== 'string') continue;
    const gains: Partial<Record<string, number>> = {};
    if (isRecord(raw.gains)) for (const [id, amount] of Object.entries(raw.gains)) if (typeof amount === 'number' && Number.isFinite(amount) && amount >= 0) gains[id] = Math.min(limit, Math.floor(amount));
    seenClaims.add(raw.key);
    claims.push({
      key: raw.key.slice(0, 160), activityId: raw.activityId.slice(0, 60), targetKey: raw.targetKey.slice(0, 80),
      at: stamp(raw.at) ?? now.toISOString(), bucket: typeof raw.bucket === 'string' ? raw.bucket.slice(0, 80) : '',
      xp: count(raw.xp), coins: count(raw.coins), gains: gains as Record<string, number>
    });
  }
  const cooldowns: Record<string, string> = {};
  if (isRecord(rawWork.cooldowns)) for (const [key, iso] of Object.entries(rawWork.cooldowns)) {
    const at = typeof iso === 'string' ? Date.parse(iso) : NaN;
    if (Number.isNaN(at) || at < now.getTime() - 24 * 60 * 60 * 1000) continue;
    cooldowns[key.slice(0, 160)] = new Date(Math.min(at, now.getTime() + 7 * 24 * 60 * 60 * 1000)).toISOString();
  }
  const daily: Record<string, number> = {};
  if (isRecord(rawWork.daily)) for (const [key, used] of Object.entries(rawWork.daily)) daily[key.slice(0, 60)] = count(used, 10_000);
  const inProgress = (() => {
    if (!isRecord(rawWork.inProgress)) return undefined;
    const started = stamp(rawWork.inProgress.startedAt);
    const ends = stamp(rawWork.inProgress.endsAt);
    if (!started || !ends || typeof rawWork.inProgress.activityId !== 'string' || typeof rawWork.inProgress.targetKey !== 'string') return undefined;
    return {
      activityId: rawWork.inProgress.activityId.slice(0, 60),
      targetKey: rawWork.inProgress.targetKey.slice(0, 80),
      startedAt: started, endsAt: ends
    };
  })();
  const portals = Array.isArray(rawWork.portals) ? [...new Set(rawWork.portals.filter((entry): entry is string => typeof entry === 'string' && entry.length < 80))].slice(0, 20) : [];
  const workState = {
    ...(typeof rawWork.selectedActivity === 'string' ? { selectedActivity: rawWork.selectedActivity.slice(0, 60) } : {}),
    ...(inProgress ? { inProgress } : {}),
    claims,
    cooldowns,
    daily,
    dailyDate: validDate(rawWork.dailyDate) ? String(rawWork.dailyDate) : localDate(now),
    portals
  };
  return {
    resources,
    consumables,
    work: workState,
    farm,
    nodes,
    expeditions,
    energy: typeof value.energy === 'number' && Number.isFinite(value.energy) ? Math.min(ENERGY_CAP, Math.max(0, Math.floor(value.energy))) : base.energy,
    energyAt: stamp(value.energyAt),
    habitBoosts: dayMap(value.habitBoosts),
    habitEnergy: dayMap(value.habitEnergy),
    counts: {
      planted: count(isRecord(value.counts) ? value.counts.planted : 0),
      harvested: count(isRecord(value.counts) ? value.counts.harvested : 0),
      gathered: count(isRecord(value.counts) ? value.counts.gathered : 0),
      crafted: count(isRecord(value.counts) ? value.counts.crafted : 0),
      traded: count(isRecord(value.counts) ? value.counts.traded : 0),
      transformed: count(isRecord(value.counts) ? value.counts.transformed : 0)
    }
  };
}

/** Batch 15: tool ownership is permanent, so unknown or duplicate records are dropped, never rewritten. */
function sanitizeTools(value: unknown): AppState['tools'] {
  const empty: AppState['tools'] = { owned: {}, equipped: {}, purchases: [] };
  if (!isRecord(value)) return empty;
  const owned: AppState['tools']['owned'] = {};
  if (isRecord(value.owned)) for (const [id, raw] of Object.entries(value.owned)) {
    const definition = toolById(id);
    if (!definition || !isRecord(raw)) continue;
    const record: ToolRecord = {
      id: definition.id,
      islandId: typeof raw.islandId === 'string' && ISLANDS.some(island => island.id === raw.islandId) ? raw.islandId : definition.islandId,
      tier: raw.tier === 1 || raw.tier === 2 ? raw.tier : definition.tier,
      purchasedAt: timestamp(raw.purchasedAt)
    };
    if (typeof raw.upgradedFrom === 'string' && toolById(raw.upgradedFrom)) record.upgradedFrom = raw.upgradedFrom as ToolId;
    owned[definition.id] = record;
  }
  const equipped: Partial<Record<SkillSlot, ToolId>> = {};
  if (isRecord(value.equipped)) for (const [slot, id] of Object.entries(value.equipped)) {
    if (typeof id !== 'string' || !owned[id as keyof typeof owned]) continue;
    const definition = toolById(id);
    if (!definition || definition.slot !== slot) continue;
    equipped[definition.slot] = definition.id as ToolId;
  }
  // Batch 22 §1: the held tool is validated against what the player still owns.
  let held: AppState['tools']['held'];
  if (typeof value.held === 'string' && owned[value.held as keyof typeof owned]) {
    const definition = toolById(value.held);
    if (definition) held = definition.id as AppState['tools']['held'];
  }
  const purchases: AppState['tools']['purchases'] = [];
  const seen = new Set<string>();
  if (Array.isArray(value.purchases)) for (const raw of value.purchases) {
    if (!isRecord(raw) || typeof raw.id !== 'string' || seen.has(raw.id)) continue;
    const definition = toolById(String(raw.toolId));
    if (!definition) continue;
    seen.add(raw.id);
    purchases.push({
      id: raw.id.slice(0, 120), toolId: definition.id,
      xp: typeof raw.xp === 'number' && Number.isSafeInteger(raw.xp) && raw.xp >= 0 ? raw.xp : definition.price,
      at: timestamp(raw.at),
      ...(typeof raw.requestId === 'string' ? { requestId: raw.requestId.slice(0, 120) } : {})
    });
  }
  // Every purchase must have left an owned tool behind; a purchase without ownership is repaired.
  for (const purchase of purchases) {
    if (owned[purchase.toolId]) continue;
    const definition = TOOLS.find(entry => entry.id === purchase.toolId)!;
    owned[definition.id] = { id: definition.id, islandId: definition.islandId, tier: definition.tier, purchasedAt: purchase.at };
  }
  // Batch 15 starter kit: the hoe and the watering can, so a fresh save can farm immediately.
  const stamped = new Date().toISOString();
  if (!owned['hoe.basic']) owned['hoe.basic'] = { id: 'hoe.basic', islandId: 'starter', tier: 0, purchasedAt: stamped };
  if (!owned['can.basic']) owned['can.basic'] = { id: 'can.basic', islandId: 'starter', tier: 0, purchasedAt: stamped };
  if (!equipped.hoe) equipped.hoe = 'hoe.basic';
  if (!equipped.can) equipped.can = 'can.basic';
  // Batch 22 §1: a save with no held tool starts with the hoe in hand, matching the equipped map.
  if (!held) held = equipped.hoe ?? equipped.can ?? (Object.keys(owned)[0] as AppState['tools']['held']);
  return { owned, equipped, held, purchases };
}

export function sanitizeState(value: unknown, history?: unknown): AppState | null {
  if (!isRecord(value) || (value.version !== 1 && value.version !== 2 && value.version !== 3 && value.version !== 4 && value.version !== 5 && value.version !== 6 && value.version !== SCHEMA_VERSION) || !isRecord(value.profile) || !isRecord(value.island) || !isRecord(value.preferences) || !Array.isArray(value.habits)) return null;
  const base = defaultState();
  const ids = new Set<string>();
  const habits: Habit[] = [];
  const legacy: Completion[] = [];
  for (const raw of value.habits) {
    if (!isRecord(raw) || typeof raw.id !== 'string' || !raw.id || raw.id.length > 100 || ids.has(raw.id) || typeof raw.title !== 'string' || !raw.title.trim()) continue;
    ids.add(raw.id);
    const recordedDates = Array.isArray(raw.completedDates) ? raw.completedDates.filter(validDate).sort() : [];
    const fallbackCreated = validDate(raw.createdDate) ? parseDate(raw.createdDate).toISOString() : recordedDates.length ? parseDate(recordedDates[0]).toISOString() : new Date().toISOString();
    const createdAt = timestamp(raw.createdAt, fallbackCreated);
    const createdDate = validDate(raw.createdDate) ? raw.createdDate : recordedDates.length && recordedDates[0] < localDate(new Date(createdAt)) ? recordedDates[0] : localDate(new Date(createdAt));
    const habit: Habit = {
      id: raw.id, title: normalizeTitle(raw.title).slice(0, 60), icon: icon(raw.icon), category: category(raw.category),
      customCategory: text(raw.customCategory, '', 30), description: text(raw.description, '', 160), difficulty: difficulty(raw.difficulty),
      schedule: schedule(raw.schedule), createdAt, createdDate, status: raw.status === 'archived' ? 'archived' : 'active',
      archivedAt: raw.status === 'archived' ? timestamp(raw.archivedAt, createdAt) : undefined
    };
    habits.push(habit);
    if (Array.isArray(raw.completedDates)) {
      for (const date of new Set(raw.completedDates.filter(validDate))) {
        legacy.push({ id: completionId(habit.id, date), habitId: habit.id, date, completedAt: parseDate(date).toISOString(), title: habit.title, icon: habit.icon, category: habit.category, customCategory: habit.customCategory, difficulty: habit.difficulty, xp: 0 });
      }
    }
  }
  const historyArray = isRecord(history) && Array.isArray(history.completions) ? history.completions : Array.isArray(history) ? history : Array.isArray(value.completions) ? value.completions : [];
  const byPair = new Map<string, Completion>();
  for (const raw of [...legacy, ...historyArray]) {
    if (!isRecord(raw) || typeof raw.habitId !== 'string' || !validDate(raw.date)) continue;
    const habit = habits.find(item => item.id === raw.habitId);
    if (!habit) continue;
    const record: Completion = {
      id: completionId(habit.id, raw.date), habitId: habit.id, date: raw.date,
      completedAt: timestamp(raw.completedAt, parseDate(raw.date).toISOString()), title: text(raw.title, habit.title, 60),
      icon: icon(raw.icon ?? habit.icon), category: category(raw.category ?? habit.category), customCategory: text(raw.customCategory, habit.customCategory, 30), difficulty: difficulty(raw.difficulty ?? habit.difficulty),
      xp: typeof raw.xp === 'number' && Number.isSafeInteger(raw.xp) && raw.xp >= 0 ? raw.xp : 0
    };
    byPair.set(`${habit.id}|${raw.date}`, record);
  }
  const rewards = sanitizeRewards(value.rewards);
  const inventory = sanitizeInventory(value.inventory);
  const purchases = sanitizePurchases(value.purchases, inventory, rewards.ledger);
  const savedWorlds = isRecord(value.islands) ? value.islands : {};
  const allowedIds = new Set(ISLANDS.map(item => item.id));
  const rawUnlocked = Array.isArray(savedWorlds.unlockedIds) ? savedWorlds.unlockedIds.filter((id): id is string => typeof id === 'string' && allowedIds.has(id)) : ['starter'];
  const unlockedIds = [...new Set(['starter', ...rawUnlocked])];
  const activeId = typeof savedWorlds.activeId === 'string' && allowedIds.has(savedWorlds.activeId) && unlockedIds.includes(savedWorlds.activeId) ? savedWorlds.activeId : 'starter';
  const layouts: Record<string, IslandPlacement[]> = {};
  for (const id of unlockedIds) layouts[id] = sanitizeLayout(isRecord(savedWorlds.layouts) ? savedWorlds.layouts[id] : undefined, inventory, id);
  if (!isRecord(value.islands) || !isRecord(savedWorlds.layouts)) layouts.starter = sanitizeLayout(value.island.layout, inventory);
  else if (activeId === 'starter' && !Array.isArray(savedWorlds.layouts.starter)) layouts.starter = sanitizeLayout(value.island.layout, inventory);
  const names: Record<string, string> = {};
  for (const id of unlockedIds) names[id] = text(id === activeId ? value.island.name : isRecord(savedWorlds.names) ? savedWorlds.names[id] : undefined, id === 'starter' ? text(value.island.name, 'Evergreen Isle', 32) : islandDefinition(id)?.name ?? id, 32);
  const worlds = { unlockedIds, activeId, layouts, names };
  const layout = layouts[activeId] ?? [];
  const islandName = names[activeId] ?? islandDefinition(activeId)?.name ?? 'Evergreen Isle';
  const rawPets = isRecord(value.pets) ? value.pets : {};
  const ownedPets = Array.isArray(rawPets.owned) ? [...new Set(rawPets.owned.filter((id): id is string => typeof id === 'string' && PETS.some(p => p.id === id)))].slice(0, PETS.length) : [];
  const petPlacements: AppState['pets']['placements'] = {};
  for (const worldId of unlockedIds) {
    const rawPlaces = isRecord(rawPets.placements) && Array.isArray(rawPets.placements[worldId]) ? rawPets.placements[worldId] as unknown[] : [];
    const used = new Set((layouts[worldId] ?? []).map(p => `${p.x},${p.y}`)); const seenPets = new Set<string>(); const clean: AppState['pets']['placements'][string] = [];
    for (const p of rawPlaces) {
      if (!isRecord(p) || typeof p.petId !== 'string' || !ownedPets.includes(p.petId) || seenPets.has(p.petId) || !Number.isInteger(p.x) || !Number.isInteger(p.y) || !validTile(Number(p.x),Number(p.y)) || reservedTile(Number(p.x),Number(p.y),worldId)) continue;
      const key=`${p.x},${p.y}`; if(used.has(key)) continue;
      used.add(key); seenPets.add(p.petId); clean.push({petId:p.petId,x:Number(p.x),y:Number(p.y)});
    }
    petPlacements[worldId]=clean.slice(0,7);
  }
  const rawWorld = isRecord(value.world) ? value.world : {};
  const upgrades: Record<string,number> = {};
  for (const id of unlockedIds) upgrades[id] = isRecord(rawWorld.upgrades) && Number.isInteger(rawWorld.upgrades[id]) ? Math.max(1,Math.min(5,Number(rawWorld.upgrades[id]))) : 1;
  const missionDate = localDate();
  const missionIds: string[] = missionSet(missionDate).map(m=>m.id);
  const claimedMissions = isRecord(value.missions) && value.missions.date===localDate() && Array.isArray(value.missions.claimed) ? [...new Set(value.missions.claimed.filter((id):id is string=>typeof id==='string'&&missionIds.includes(id)))]:[];
  const claimedAchievements = isRecord(value.achievements) && Array.isArray(value.achievements.claimed) ? [...new Set(value.achievements.claimed.filter((id):id is string=>typeof id==='string'&&ACHIEVEMENTS.some(a=>a.id===id)))]:[];
  const result: AppState = {
    version: SCHEMA_VERSION,
    profile: { name: text(value.profile.name, '', 32), onboarded: value.profile.onboarded === true, startedAt: timestamp(value.profile.startedAt, base.profile.startedAt), startedDate: validDate(value.profile.startedDate) ? value.profile.startedDate : localDate(new Date(timestamp(value.profile.startedAt, base.profile.startedAt))) },
    island: { name: islandName, layout }, islands: worlds,
    preferences: { motion: value.preferences.motion === 'reduced' ? 'reduced' : 'gentle', theme: ['system', 'light', 'dark'].includes(String(value.preferences.theme)) ? value.preferences.theme as 'system' | 'light' | 'dark' : 'system', remindersEnabled: value.preferences.remindersEnabled === true, reminderTime: typeof value.preferences.reminderTime === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value.preferences.reminderTime) ? value.preferences.reminderTime : '20:00', reminderTimes: isRecord(value.preferences.reminderTimes) ? Object.fromEntries(Object.entries(value.preferences.reminderTimes).filter(([id, time]) => habits.some(h => h.id === id) && typeof time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(time)).slice(0, 20)) as Record<string, string> : {} },
    habits, completions: [...byPair.values()].sort((a, b) => a.date.localeCompare(b.date) || a.completedAt.localeCompare(b.completedAt)), rewards, tools: sanitizeTools(value.tools), inventory, purchases,
    pets: { owned: ownedPets, placements: petPlacements },
    // Batch 13: saves made by older builds may carry weather or a night phase; they are ignored so the world is daylight for everyone.
    world: { upgrades, weather: 'sunshine', dayNightAuto: false, phase: 'day', work: sanitizeWork(rawWorld.work) },
    achievements: { claimed: claimedAchievements }, missions: { date: missionDate, claimed: claimedMissions }
  };
  if (isRecord(value.rewards) && result.rewards.history.length) result.completions = result.completions.map(record => ({ ...record, xp: rewardXPForCompletion(result, record) }));
  // Batch 12 section 7: reconcile ownership and placements once, on every load, without data loss.
  const repaired = repairItemState(result).state;
  // Batch 15: the economy invariant is repaired on load, never thrown away.
  return { ...repaired, rewards: repairEconomy(repaired.rewards) };
}

export function createHabit(title: string, iconChoice: HabitIcon = 'leaf', fields: Partial<Habit> = {}): Habit {
  const now = new Date();
  return {
    id: fields.id ?? makeId(), title: normalizeTitle(title).slice(0, 60), icon: icon(iconChoice), category: fields.category ?? 'Personal',
    customCategory: fields.customCategory?.trim().slice(0, 30) ?? '', description: fields.description?.trim().slice(0, 160) ?? '',
    difficulty: fields.difficulty ?? 'Normal', schedule: normalizeSchedule(fields.schedule ?? { type: 'daily' }), createdAt: fields.createdAt ?? now.toISOString(),
    createdDate: fields.createdDate ?? localDate(now), status: fields.status ?? 'active', archivedAt: fields.archivedAt
  };
}

export function completedToday(state: AppState, date = localDate()): number {
  return new Set(state.completions.filter(record => record.date === date && state.habits.some(habit => habit.id === record.habitId && habit.status === 'active')).map(record => record.habitId)).size;
}

export function totalCheckIns(state: AppState): number { return state.completions.length; }
export function activeDates(state: AppState): Set<string> { return new Set(state.completions.map(record => record.date)); }

export function currentStreak(state: AppState, today = localDate()): number {
  const dates = activeDates(state);
  let cursor = dates.has(today) ? today : addDays(today, -1);
  let streak = 0;
  while (dates.has(cursor)) { streak++; cursor = addDays(cursor, -1); }
  return streak;
}

export function longestStreak(state: AppState): number {
  const dates = [...activeDates(state)].sort();
  let longest = 0; let current = 0; let previous = '';
  for (const date of dates) { current = previous && addDays(previous, 1) === date ? current + 1 : 1; longest = Math.max(longest, current); previous = date; }
  return longest;
}

export function habitStreak(state: AppState, habitId: string, today = localDate()): number {
  const dates = new Set(state.completions.filter(record => record.habitId === habitId).map(record => record.date));
  let cursor = dates.has(today) ? today : addDays(today, -1); let count = 0;
  while (dates.has(cursor)) { count++; cursor = addDays(cursor, -1); }
  return count;
}
