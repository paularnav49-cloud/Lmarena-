import type { AppState, Completion, Habit, HabitCategory, HabitDifficulty, HabitIcon, HabitSchedule, InventoryItem, IslandPlacement, PurchaseTransaction, Weekday } from '../types';
import { addDays, localDate, parseDate, validDate } from './dates';
import { categories, difficulties, isBuiltinIcon, normalizeSchedule, normalizeTitle, validEmoji } from './habits';
import { completionId, makeId } from './ids';
import { reservedTile, validTile } from './island';
import { defaultRewards, rewardXPForCompletion, sanitizeRewards } from './rewards';
import { shopItem } from './shop';
import { defaultIslandProgress, ISLANDS, islandDefinition } from './islands';
import { defaultWorld, sanitizeWorld, syncProjections } from '../world/inventory';
import { itemDefinition } from '../world/definitions';

export const STORAGE_KEY = 'habitisland:data:v1';
export const HISTORY_KEY = 'habitisland:history:v1';
export const SCHEMA_VERSION = 5 as const;
export { habitIcons } from './habits';
export { makeId } from './ids';

export function defaultState(): AppState {
  return {
    version: SCHEMA_VERSION,
    profile: { name: '', onboarded: false, startedAt: new Date().toISOString(), startedDate: localDate() },
    island: { name: 'Evergreen Isle', layout: [] },
    islands: defaultIslandProgress(),
    preferences: { motion: 'gentle', theme: 'system', remindersEnabled: false, reminderTime: '20:00', reminderTimes: {} },
    habits: [], completions: [], rewards: defaultRewards(), inventory: [], purchases: [],
    world: defaultWorld()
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
function safeItem(value: unknown): value is string { return typeof value === 'string' && Boolean(shopItem(value) || itemDefinition(value)); }

function sanitizeInventory(value: unknown): InventoryItem[] {
  if (!Array.isArray(value)) return [];
  const ids = new Set<string>(); const unique = new Set<string>(); const result: InventoryItem[] = [];
  for (const raw of value) {
    if (!isRecord(raw) || !safeId(raw.id) || ids.has(raw.id) || !safeItem(raw.itemId)) continue;
    const item = shopItem(raw.itemId)!;
    if (item.unique && unique.has(raw.itemId)) continue;
    ids.add(raw.id); if (item.unique) unique.add(raw.itemId);
    result.push({ id: raw.id, itemId: raw.itemId, purchasedAt: timestamp(raw.purchasedAt) });
  }
  return result;
}

function sanitizePurchases(value: unknown, inventory: InventoryItem[], ledger: AppState['rewards']['ledger']): PurchaseTransaction[] {
  const result: PurchaseTransaction[] = []; const ids = new Set<string>(); const requests = new Set<string>(); const inventoryIds = new Set<string>();
  const rawList = Array.isArray(value) ? value : [];
  for (const raw of rawList) {
    if (!isRecord(raw) || !safeId(raw.id) || ids.has(raw.id) || !safeItem(raw.itemId) || !safeId(raw.inventoryId) || inventoryIds.has(raw.inventoryId) || typeof raw.price !== 'number' || !Number.isSafeInteger(raw.price) || raw.price <= 0 || raw.price > 1_000_000_000 || !validDate(raw.date)) continue;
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
    if (transaction.kind !== 'purchase' || !safeItem(transaction.itemId) || !safeId(transaction.inventoryId) || ids.has(transaction.id) || inventoryIds.has(transaction.inventoryId)) continue;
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

export function sanitizeState(value: unknown, history?: unknown): AppState | null {
  if (!isRecord(value) || (value.version !== 1 && value.version !== 2 && value.version !== 3 && value.version !== 4 && value.version !== SCHEMA_VERSION) || !isRecord(value.profile) || !isRecord(value.island) || !isRecord(value.preferences) || !Array.isArray(value.habits)) return null;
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
  const result: AppState = {
    version: SCHEMA_VERSION,
    profile: { name: text(value.profile.name, '', 32), onboarded: value.profile.onboarded === true, startedAt: timestamp(value.profile.startedAt, base.profile.startedAt), startedDate: validDate(value.profile.startedDate) ? value.profile.startedDate : localDate(new Date(timestamp(value.profile.startedAt, base.profile.startedAt))) },
    island: { name: islandName, layout }, islands: worlds,
    preferences: { motion: value.preferences.motion === 'reduced' ? 'reduced' : 'gentle', theme: ['system', 'light', 'dark'].includes(String(value.preferences.theme)) ? value.preferences.theme as 'system' | 'light' | 'dark' : 'system', remindersEnabled: value.preferences.remindersEnabled === true, reminderTime: typeof value.preferences.reminderTime === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value.preferences.reminderTime) ? value.preferences.reminderTime : '20:00', reminderTimes: isRecord(value.preferences.reminderTimes) ? Object.fromEntries(Object.entries(value.preferences.reminderTimes).filter(([id, time]) => habits.some(h => h.id === id) && typeof time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(time)).slice(0, 20)) as Record<string, string> : {} },
    habits, completions: [...byPair.values()].sort((a, b) => a.date.localeCompare(b.date) || a.completedAt.localeCompare(b.completedAt)), rewards, inventory, purchases,
    world: defaultWorld()
  };
  if (isRecord(value.rewards) && result.rewards.history.length) result.completions = result.completions.map(record => ({ ...record, xp: rewardXPForCompletion(result, record) }));
  const world = sanitizeWorld(value.world, result);
  return syncProjections({ ...result, world });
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
