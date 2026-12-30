import test from 'node:test';
import assert from 'node:assert/strict';
import type { AppState, Habit, HabitDraft, StorageLike } from '../src/types';
import { createHabit, defaultState, HISTORY_KEY, sanitizeState, STORAGE_KEY } from '../src/data/state';
import { activeHabitCount, archiveHabit, completeHabit, defaultDraft, deleteHabit, hasCompletion, isScheduled, MAX_ACTIVE_HABITS, restoreHabit, restoreHabitError, scheduleLabel, todayHabits, todaySummary, undoCompletion, validateHabitDraft } from '../src/data/habits';
import { addDays, localDate, monthCursor, monthDays, monthLabel, moveMonth, parseDate, validDate } from '../src/data/dates';
import { calendarMarkup } from '../src/components/calendar';
import { habitForm, habitsScreen } from '../src/features/habits';
import { shopItem, shopItems } from '../src/data/shop';
import { purchaseError, purchaseHistory, purchaseItem } from '../src/data/purchases';
import { availableTile, depth, GRID_SIZE, movePlacement, orderedPlacements, placeItem, placementError, placementFor, pointToTile, removePlacement } from '../src/data/island';
import { islandScreen } from '../src/features/island';
import { shopPreview, shopScreen } from '../src/features/shop';
import { levelProgress } from '../src/data/rewards';
import { ATOMIC_KEY, loadState, saveState } from '../src/data/storage';
import { routeFromHash } from '../src/app/router';

class MemoryStorage implements StorageLike {
  data = new Map<string, string>();
  getItem(key: string) { return this.data.get(key) ?? null; }
  setItem(key: string, value: string) { this.data.set(key, value); }
  removeItem(key: string) { this.data.delete(key); }
}
const today = '2026-12-16';
const now = new Date('2026-12-16T12:00:00Z');
function habit(title: string, fields: Partial<Habit> = {}) { return createHabit(title, 'leaf', { createdDate: '2026-01-01', createdAt: '2026-01-01T12:00:00Z', ...fields }); }
function stateWith(...habits: Habit[]): AppState { const state = defaultState(); state.habits = habits; return state; }
function draft(title = 'Read', fields: Partial<HabitDraft> = {}): HabitDraft { return { ...defaultDraft(), title, ...fields }; }
function coins(amount = 1000): AppState { const state = defaultState(); state.rewards.coins = amount; return state; }
function twenty(): Habit[] { return Array.from({ length: 20 }, (_, index) => habit(`Habit ${index + 1}`)); }

// 1–8: active habit limit, uniqueness, editing and restore.
test('Batch4 01: exactly 20 active habits are allowed and archived habits do not count', () => {
  const list = twenty(); assert.equal(activeHabitCount(list), 20); assert.equal(MAX_ACTIVE_HABITS, 20); assert.deepEqual(validateHabitDraft(draft('New'), list.slice(0, 19), '', today), {}); assert.ok(validateHabitDraft(draft('New'), list, '', today).limit);
  list.push(habit('Archived', { status: 'archived' })); assert.equal(activeHabitCount(list), 20); assert.match(habitsScreen(stateWith(...list), 'all', 'all', today), /20\/20/);
});

test('Batch4 02: the 21st active habit is rejected without changing existing state', () => {
  const list = twenty(); const before = JSON.stringify(list); const errors = validateHabitDraft(draft('Twenty one'), list, '', today); assert.match(errors.limit, /20 active habits/); assert.equal(JSON.stringify(list), before); assert.equal(list.length, 20);
});

test('Batch4 03: archiving frees a slot and preserves history and rewards', () => {
  const list = twenty(); let state = stateWith(...list); state = completeHabit(state, list[0].id, today, now); const rewards = state.rewards; const history = state.completions;
  state = archiveHabit(state, list[0].id, now); assert.equal(activeHabitCount(state.habits), 19); assert.deepEqual(validateHabitDraft(draft('New'), state.habits, '', today), {}); assert.equal(state.rewards, rewards); assert.equal(state.completions, history);
});

test('Batch4 04: restore rechecks the 20-active limit and is a no-op when full', () => {
  const list = twenty(); const archived = habit('Archived', { status: 'archived' }); const state = stateWith(...list, archived); assert.match(restoreHabitError(state, archived.id), /20 active habits/); assert.equal(restoreHabit(state, archived.id), state);
  const freed = archiveHabit(state, list[0].id, now); assert.equal(restoreHabit(freed, archived.id).habits.find(item => item.id === archived.id)?.status, 'active');
});

test('Batch4 05: active names are trimmed and case-insensitive on creation', () => {
  const existing = habit('Read 10 minutes'); assert.match(validateHabitDraft(draft('  READ   10 MINUTES  '), [existing], '', today).title, /already uses/); assert.deepEqual(validateHabitDraft(draft('Read 11 minutes'), [existing], '', today), {});
  const archived = habit('Read 10 minutes', { status: 'archived' }); assert.deepEqual(validateHabitDraft(draft('read 10 minutes'), [archived], '', today), {});
});

test('Batch4 06: editing rejects another active name but permits its own unchanged name', () => {
  const a = habit('Read'); const b = habit('Walk'); assert.match(validateHabitDraft(draft('  WALK '), [a, b], a.id, today).title, /already uses/); assert.deepEqual(validateHabitDraft(draft('  READ '), [a, b], a.id, today), {});
});

test('Batch4 07: empty and one-character names fail clearly; two characters pass', () => {
  assert.match(validateHabitDraft(draft('   '), [], '', today).title, /name/); assert.match(validateHabitDraft(draft('a'), [], '', today).title, /at least 2/); assert.deepEqual(validateHabitDraft(draft('ab'), [], '', today), {}); assert.match(habitForm(undefined, undefined, { title: 'Give your habit a name.' }), /role="alert"/);
});

test('Batch4 08: restoring a name conflict is blocked until the archived habit is renamed', () => {
  const archived = habit('Read', { status: 'archived' }); const active = habit('READ'); const state = stateWith(archived, active); assert.match(restoreHabitError(state, archived.id), /name/); assert.equal(restoreHabit(state, archived.id), state);
  const renamed = { ...state, habits: state.habits.map(item => item.id === archived.id ? { ...item, title: 'Read later' } : item) }; assert.equal(restoreHabit(renamed, archived.id).habits[0].status, 'active');
});

// 9–14: one-time dates and calendar behavior.
test('Batch4 09: one-time dates must be valid and strictly future when newly selected', () => {
  assert.deepEqual(validateHabitDraft(draft('Future', { schedule: { type: 'once', date: '2099-12-31' } }), [], '', today), {}); assert.match(validateHabitDraft(draft('Today', { schedule: { type: 'once', date: today } }), [], '', today).onceDate, /future/); assert.match(validateHabitDraft(draft('Past', { schedule: { type: 'once', date: '2026-12-15' } }), [], '', today).onceDate, /future/); assert.match(validateHabitDraft(draft('Bad', { schedule: { type: 'once', date: '2026-02-30' } }), [], '', today).onceDate, /valid/);
});

test('Batch4 10: one-time habits are scheduled only on the exact date and never recur', () => {
  const item = habit('Appointment', { schedule: { type: 'once', date: '2026-12-20' } }); const state = stateWith(item); assert.equal(isScheduled(item, '2026-12-19', state), false); assert.equal(isScheduled(item, '2026-12-20', state), true); assert.equal(isScheduled(item, '2026-12-21', state), false); assert.equal(todayHabits(state, '2026-12-19').length, 0); assert.equal(todayHabits(state, '2026-12-20').length, 1); assert.equal(scheduleLabel(item.schedule), 'One-time · 2026-12-20');
});

test('Batch4 11: future one-time completion is rejected; exact date completes once and history can undo', () => {
  const item = habit('Appointment', { schedule: { type: 'once', date: '2026-12-20' } }); let state = stateWith(item); assert.equal(completeHabit(state, item.id, '2026-12-20', now), state); assert.equal(completeHabit(state, item.id, '2026-12-19', new Date('2026-12-21T12:00:00Z')), state); state = completeHabit(state, item.id, '2026-12-20', new Date('2026-12-20T12:00:00Z')); assert.equal(hasCompletion(state, item.id, '2026-12-20'), true); assert.equal(completeHabit(state, item.id, '2026-12-20', new Date('2026-12-20T12:00:00Z')), state); state = undoCompletion(state, item.id, '2026-12-20', now); assert.equal(state.completions.length, 0); assert.equal(state.rewards.xp, 0);
});

test('Batch4 12: calendar month/year navigation crosses boundaries and leap years without a short cap', () => {
  assert.equal(moveMonth('2026-12', 1), '2027-01'); assert.equal(moveMonth('2027-01', -1), '2026-12'); assert.equal(moveMonth('2024-02', 12), '2025-02'); assert.equal(moveMonth('9999-12', 1), '9999-12'); assert.equal(moveMonth('0001-01', -1), '0001-01'); assert.equal(validDate('2024-02-29'), true); assert.equal(validDate('2026-02-29'), false); assert.equal(validDate('2099-12-31'), true); assert.equal(monthCursor('2099-12-31'), '2099-12'); assert.equal(monthLabel('2099-12'), 'December 2099');
});

test('Batch4 13: calendar aligns Monday-first and exposes today, selected, past and future states', () => {
  const days = monthDays('2026-12'); assert.equal(days.length, 42); assert.equal(days[0], '2026-11-30'); assert.equal(days[1], '2026-12-01'); assert.equal(days[41], '2027-01-10'); const markup = calendarMarkup('2026-12', '2026-12-20', today); assert.match(markup, /aria-current="date"/); assert.match(markup, /data-date="2026-12-20" aria-label="[^"]*Selected/); assert.match(markup, /data-date="2026-12-15"[^>]*disabled/); assert.match(markup, /data-date="2026-12-17"[^>]*aria-pressed="false"/); assert.match(markup, /Previous month/); assert.match(markup, /Next month/); assert.match(markup, /name="calendarYear"/);
});

test('Batch4 14: local dates and DST boundaries remain stable across timezones', () => {
  const previous = process.env.TZ;
  try {
    process.env.TZ = 'America/New_York'; assert.equal(addDays('2026-03-08', 1), '2026-03-09'); assert.equal(addDays('2026-11-01', 1), '2026-11-02'); assert.equal(localDate(new Date('2026-03-08T04:30:00Z')), '2026-03-07'); assert.equal(localDate(new Date('2026-03-08T07:30:00Z')), '2026-03-08');
    process.env.TZ = 'Asia/Kolkata'; assert.equal(localDate(new Date('2026-12-16T18:30:00Z')), '2026-12-17'); assert.equal(localDate(parseDate('2099-12-31')), '2099-12-31');
  } finally { if (previous === undefined) delete process.env.TZ; else process.env.TZ = previous; }
});

// 15–21: catalogue, atomic purchases and ownership.
test('Batch4 15: catalogue covers all requested types with stable IDs, artwork, descriptions and prices', () => {
  assert.equal(new Set(shopItems.map(item => item.id)).size, shopItems.length); assert.ok(shopItems.length >= 10); for (const id of ['pine', 'flowers', 'bench', 'cottage', 'fountain', 'rocks', 'bridge', 'bushes', 'lantern', 'garden-sign']) assert.ok(shopItem(id)); for (const item of shopItems) { assert.ok(item.description.length > 15); assert.ok(item.price > 0 && Number.isSafeInteger(item.price)); assert.match(item.artwork, /^\.\/assets\/decorations\/.+\.svg$/); assert.equal(item.unique, !item.repeatable); }
});

test('Batch4 16: a purchase atomically changes coins, inventory, purchase history and signed ledger', () => {
  const before = coins(100); const after = purchaseItem(before, 'pine', now, 'request-1'); assert.equal(after.rewards.coins, 75); assert.equal(after.inventory.length, 1); assert.equal(after.purchases.length, 1); assert.equal(after.rewards.ledger.at(-1)?.kind, 'purchase'); assert.equal(after.rewards.ledger.at(-1)?.amount, -25); assert.equal(after.rewards.ledger.at(-1)?.balanceAfter, 75); assert.equal(after.purchases[0].inventoryId, after.inventory[0].id); assert.equal(after.purchases[0].itemId, 'pine'); assert.equal(before.inventory.length, 0); assert.equal(before.rewards.coins, 100);
});

test('Batch4 17: insufficient funds and invalid catalogue IDs are no-ops', () => {
  const state = coins(10); assert.match(purchaseError(state, 'pine', now), /Not enough coins/); assert.equal(purchaseItem(state, 'pine', now), state); assert.equal(purchaseItem(state, 'missing', now), state); assert.equal(state.inventory.length, 0); assert.equal(state.purchases.length, 0); assert.equal(state.rewards.ledger.length, 0);
});

test('Batch4 18: unique items cannot be bought twice, including after restart', () => {
  let state = purchaseItem(coins(500), 'cottage', now, 'unique-1'); assert.equal(state.inventory.length, 1); assert.match(purchaseError(state, 'cottage', now, 'unique-2'), /already own/); assert.equal(purchaseItem(state, 'cottage', now, 'unique-2'), state); const storage = new MemoryStorage(); saveState(state, storage); state = loadState(storage).state; assert.equal(purchaseItem(state, 'cottage', now, 'unique-3'), state); assert.equal(state.rewards.coins, 380);
});

test('Batch4 19: repeatable purchases allow separate copies but block rapid and duplicate requests', () => {
  let state = purchaseItem(coins(100), 'pine', now, 'repeat-1'); assert.equal(purchaseItem(state, 'pine', now, 'repeat-1'), state); state = purchaseItem(state, 'pine', now, 'repeat-2'); assert.equal(state.inventory.length, 2); assert.equal(state.rewards.coins, 50);
  const rapid = purchaseItem(coins(100), 'flowers', now); assert.equal(purchaseItem(rapid, 'flowers', now), rapid); const later = purchaseItem(rapid, 'flowers', new Date(now.getTime() + 1000)); assert.equal(later.inventory.length, 2);
});

test('Batch4 20: purchase history and ownership persist across restart and mirror repair', () => {
  const storage = new MemoryStorage(); let state = purchaseItem(coins(100), 'bench', now, 'history'); assert.equal(saveState(state, storage), true); storage.setItem(HISTORY_KEY, '{broken'); state = loadState(storage).state; assert.equal(state.inventory.length, 1); assert.equal(state.purchases.length, 1); assert.equal(purchaseHistory(state)[0].itemId, 'bench'); assert.equal(state.rewards.coins, 65); assert.match(shopPreview(shopItem('bench')!, state), /You own 1/);
});

test('Batch4 21: shop UI shows balance, ownership, prices and functional buy/preview controls', () => {
  const state = purchaseItem(coins(100), 'pine', now, 'shop-ui'); const markup = shopScreen('Nature', state); assert.match(markup, /data-shop-coins>75/); assert.match(markup, /data-item-id="pine"/); assert.match(markup, /Owned 1/); assert.match(markup, /25/); assert.match(markup, /data-action="shop-buy"/); assert.match(markup, /data-action="shop-preview"/); assert.doesNotMatch(markup, /Purchase history/); assert.equal((markup.match(/data-item-id="/g) ?? []).length, 13);
});

// 22–27: interactive island, placement, movement and restart.
test('Batch4 22: starter art and owned layers use isometric coordinates and depth ordering', () => {
  let state = purchaseItem(coins(100), 'pine', now, 'depth-1'); state = purchaseItem(state, 'flowers', now, 'depth-2'); state = placeItem(state, state.inventory[0].id, 2, 2, now); state = placeItem(state, state.inventory[1].id, 0, 0, now); const ordered = orderedPlacements(state); assert.equal(ordered[0].x, 0); assert.equal(ordered[1].x, 2); assert.ok(depth(ordered[0]) < depth(ordered[1])); const markup = islandScreen(state); assert.match(markup, /assets\/islands\/starter\.svg/); assert.match(markup, /starter-cottage/); assert.match(markup, /island-decoration/); const depths = [...markup.matchAll(/data-depth="(\d+)"/g)].map(match => Number(match[1])); assert.deepEqual(depths, [...depths].sort((a, b) => a - b)); assert.equal(pointToTile(360, 275).x, 4); assert.equal(GRID_SIZE, 8);
});

test('Batch4 23: placing an owned item persists coordinates without awarding XP or coins', () => {
  let state = purchaseItem(coins(100), 'pine', now, 'place'); const rewards = state.rewards; state = placeItem(state, state.inventory[0].id, 0, 0, now); assert.equal(state.island.layout.length, 1); assert.equal(state.island.layout[0].x, 0); assert.equal(state.island.layout[0].y, 0); assert.equal(state.rewards, rewards); assert.equal(state.inventory.length, 1); assert.equal(placementFor(state, state.inventory[0].id)?.id, state.island.layout[0].id);
});

test('Batch4 24: moving preserves placement ID and ownership and awards nothing', () => {
  let state = purchaseItem(coins(100), 'pine', now, 'move'); state = placeItem(state, state.inventory[0].id, 0, 0, now); const id = state.island.layout[0].id; const rewards = state.rewards; state = movePlacement(state, id, 1, 0, new Date(now.getTime() + 1000)); assert.equal(state.island.layout[0].id, id); assert.equal(state.island.layout[0].x, 1); assert.equal(state.inventory.length, 1); assert.equal(state.rewards, rewards); assert.ok(state.island.layout[0].movedAt);
});

test('Batch4 25: removing returns ownership to inventory and never refunds or awards coins', () => {
  let state = purchaseItem(coins(100), 'pine', now, 'remove'); state = placeItem(state, state.inventory[0].id, 0, 0, now); const rewards = state.rewards; const inventory = state.inventory; state = removePlacement(state, state.island.layout[0].id); assert.equal(state.island.layout.length, 0); assert.equal(state.inventory, inventory); assert.equal(state.rewards, rewards); assert.equal(state.rewards.coins, 75); assert.equal(state.purchases.length, 1);
});

test('Batch4 26: invalid, reserved, occupied and unowned placements are rejected', () => {
  let state = purchaseItem(coins(100), 'pine', now, 'occupied-1'); state = purchaseItem(state, 'flowers', now, 'occupied-2'); state = placeItem(state, state.inventory[0].id, 0, 0, now); assert.equal(availableTile(state, 0, 0), false); assert.match(placementError(state, state.inventory[1].id, 0, 0), /occupied/); assert.match(placementError(state, state.inventory[1].id, 3, 3), /reserved/); assert.match(placementError(state, state.inventory[1].id, -1, 0), /tile/); assert.match(placementError(state, 'missing', 1, 0), /do not own/); assert.equal(placeItem(state, state.inventory[1].id, 0, 0), state);
});

test('Batch4 27: island rename, inventory and layout survive restart and show level/coins/owned', () => {
  const storage = new MemoryStorage(); let state = purchaseItem(coins(100), 'pine', now, 'restart'); state = placeItem(state, state.inventory[0].id, 7, 7, now); state = { ...state, island: { ...state.island, name: 'Ari Isle' } }; saveState(state, storage); state = loadState(storage).state; assert.equal(state.island.name, 'Ari Isle'); assert.equal(state.island.layout[0].x, 7); assert.equal(state.inventory.length, 1); const markup = islandScreen(state); assert.match(markup, /Current level/); assert.match(markup, /Coins/); assert.match(markup, /Owned items/); assert.match(markup, /Ari Isle/);
});

// 28–29: baseline rewards/navigation and schema migration.
test('Batch4 28: XP, levels, daily bonus, completion history and six-route navigation remain intact', () => {
  const easy = habit('Easy', { difficulty: 'Easy' }); const normal = habit('Normal'); const hard = habit('Hard', { difficulty: 'Challenging' }); let state = stateWith(easy, normal, hard); state = completeHabit(state, easy.id, today, now); state = completeHabit(state, normal.id, today, now); state = completeHabit(state, hard.id, today, now); assert.equal(state.rewards.xp, 60); assert.equal(state.rewards.coins, 30); assert.equal(state.rewards.dailyBonuses[today], `bonus:${today}:1`); assert.equal(state.completions.length, 3); assert.equal(levelProgress(state.rewards.xp).level, 1); assert.equal(levelProgress(100).level, 2); assert.equal(todaySummary(state, today).percentage, 100); state = undoCompletion(state, hard.id, today, now); assert.equal(state.rewards.xp, 30); assert.equal(state.rewards.coins, 10); assert.equal(state.rewards.history.at(-1)?.kind, 'undo'); for (const route of ['home', 'island', 'habits', 'shop', 'progress', 'settings']) assert.equal(routeFromHash(`#${route}`), route); assert.equal(routeFromHash('#unknown'), 'home');
});

test('Batch4 29: Batch 3 migration preserves habits/history/XP/coins/levels and adds catalogue refs safely', () => {
  const item = habit('Legacy'); let state = stateWith(item); state = completeHabit(state, item.id, today, now); state.profile.name = 'Ari'; state.island.name = 'Legacy Isle'; const raw = JSON.parse(JSON.stringify(state)); raw.version = 3; raw.island = { name: 'Legacy Isle' }; delete raw.inventory; delete raw.purchases; delete raw.completions;
  const storage = new MemoryStorage(); storage.setItem(STORAGE_KEY, JSON.stringify(raw)); storage.setItem(HISTORY_KEY, JSON.stringify({ version: 1, completions: state.completions })); storage.setItem(ATOMIC_KEY, JSON.stringify({ version: 1, revision: 7, state: { ...raw, completions: state.completions } }));
  const loaded = loadState(storage); assert.equal(loaded.migrated, true); assert.equal(loaded.state.version, 6); assert.equal(loaded.state.habits[0].id, item.id); assert.equal(loaded.state.completions.length, 1); assert.equal(loaded.state.rewards.xp, 20); assert.equal(loaded.state.rewards.coins, 20); assert.equal(levelProgress(loaded.state.rewards.xp).level, 1); assert.deepEqual(loaded.state.inventory, []); assert.deepEqual(loaded.state.island.layout, []); assert.ok(storage.getItem(`${STORAGE_KEY}:v3-backup`)); assert.ok(storage.getItem(`${ATOMIC_KEY}:v3-backup`)); assert.equal(loadState(storage).migrated, false);
  const withPurchase = purchaseItem(coins(100), 'pine', now, 'migration-purchase'); const migrated = sanitizeState({ ...withPurchase, version: 3 })!; assert.equal(migrated.inventory[0].itemId, 'pine'); assert.equal(migrated.purchases[0].itemId, 'pine'); assert.equal(migrated.rewards.coins, 75); assert.equal(deleteHabit(migrated, 'missing'), migrated);
});
