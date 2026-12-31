import test from 'node:test';
import assert from 'node:assert/strict';
import type { AppState, Habit, StorageLike } from '../src/types';
import { createHabit, defaultState, HISTORY_KEY, sanitizeState, STORAGE_KEY } from '../src/data/state';
import { archiveHabit, completeHabit, deleteHabit, hasCompletion, isScheduled, restoreHabit, todayHabits, todaySummary, undoCompletion, weeklyCount } from '../src/data/habits';
import { localDate } from '../src/data/dates';
import { ATOMIC_KEY, clearState, loadState, saveState } from '../src/data/storage';
import { DEFAULT_ECONOMY, hasDailyBonus, levelProgress, levelThreshold, recentRewards, rewardFeedback, sanitizeRewards } from '../src/data/rewards';
import { habitsScreen } from '../src/features/habits';
import { rewardCard, rewardHistoryContent } from '../src/features/rewards';
import { Store } from '../src/app/store';

class MemoryStorage implements StorageLike {
  data = new Map<string, string>();
  getItem(key: string) { return this.data.get(key) ?? null; }
  setItem(key: string, value: string) { this.data.set(key, value); }
  removeItem(key: string) { this.data.delete(key); }
}
const date = '2026-12-16';
const now = new Date('2026-12-16T12:00:00Z');
function habit(title = 'Read', fields: Partial<Habit> = {}) { return createHabit(title, 'book', { createdDate: '2026-01-01', createdAt: '2026-01-01T12:00:00Z', ...fields }); }
function stateWith(...habits: Habit[]): AppState { const state = defaultState(); state.habits = habits; return state; }
function complete(state: AppState, id: string, day = date, time = now): AppState { return completeHabit(state, id, day, time); }

// 1–3: scheduling and baseline management semantics.
test('Today is strict while All Habits and Archived remain accessible', () => {
  const daily = habit('Daily'); const sunday = habit('Sunday', { schedule: { type: 'weekdays', days: [0] } }); const archived = habit('Archived', { status: 'archived' });
  const state = stateWith(daily, sunday, archived);
  assert.deepEqual(todayHabits(state, date).map(item => item.id), [daily.id]);
  const today = habitsScreen(state, 'today', 'all', date); const all = habitsScreen(state, 'all', 'all', date); const archive = habitsScreen(state, 'archived', 'all', date);
  assert.match(today, /Today/); assert.match(today, /Daily/); assert.doesNotMatch(today, /Sunday/); assert.match(all, /All Habits/); assert.match(all, /Sunday/); assert.doesNotMatch(all, /Archived habit/); assert.match(archive, /Archived/); assert.match(archive, /Restore Archived/);
  assert.equal(state.habits.length, 3);
});

test('schedule edits never leak an unscheduled completed habit into Today; All can undo it', () => {
  const item = habit('Read'); let state = complete(stateWith(item), item.id);
  state = { ...state, habits: state.habits.map(value => ({ ...value, schedule: { type: 'weekdays', days: [1] } })) };
  assert.equal(todayHabits(state, date).length, 0); assert.equal(hasCompletion(state, item.id, date), true); assert.match(habitsScreen(state, 'all', 'all', date), /Undo Read/);
  state = undoCompletion(state, item.id, date, now); assert.equal(state.rewards.xp, 0); assert.equal(state.rewards.coins, 0); assert.equal(state.completions.length, 0);
});

test('weekly targets are Monday–Sunday, stay undoable on completion day and reset next week', () => {
  const weekly = habit('Weekly', { schedule: { type: 'weekly', times: 2 } }); let state = stateWith(weekly);
  state = complete(state, weekly.id, '2026-12-14'); state = complete(state, weekly.id, '2026-12-15');
  assert.equal(weeklyCount(state, weekly.id, date), 2); assert.equal(isScheduled(weekly, date, state), false); assert.equal(isScheduled(weekly, '2026-12-15', state), true); assert.equal(complete(state, weekly.id, date), state); assert.equal(isScheduled(weekly, '2026-12-21', state), true);
  state = undoCompletion(state, weekly.id, '2026-12-14', now); assert.equal(isScheduled(weekly, date, state), true); assert.equal(weeklyCount(state, weekly.id, date), 1);
});

// 4–6: rewards, invalid operations and duplicates.
test('difficulty awards actual XP 10/20/30 and exactly five coins per valid completion', () => {
  const easy = habit('Easy', { difficulty: 'Easy' }); const normal = habit('Normal'); const hard = habit('Hard', { difficulty: 'Challenging' }); let state = stateWith(easy, normal, hard);
  state = complete(state, easy.id); state = complete(state, normal.id); state = complete(state, hard.id);
  assert.deepEqual(state.completions.map(record => record.xp), [10, 20, 30]); assert.equal(state.rewards.xp, 60); assert.equal(state.rewards.coins, 30); assert.equal(state.rewards.history.length, 3); assert.equal(state.rewards.ledger.filter(item => item.kind === 'completion').length, 3); assert.equal(state.rewards.ledger.at(-1)?.balanceAfter, 30);
});

test('duplicate taps and invalid, unscheduled, archived, deleted or future completions cannot award', () => {
  const daily = habit('Daily'); const sunday = habit('Sunday', { schedule: { type: 'weekdays', days: [0] } }); const archived = habit('Archived', { status: 'archived' }); const future = habit('Future', { createdDate: '2099-01-01' }); let state = stateWith(daily, sunday, archived, future);
  assert.equal(complete(state, sunday.id), state); assert.equal(complete(state, archived.id), state); assert.equal(complete(state, future.id), state); assert.equal(complete(state, 'missing'), state); assert.equal(complete(state, daily.id, 'invalid'), state); assert.equal(complete(state, daily.id, '2026-12-17'), state); assert.equal(complete(state, daily.id, '2025-12-31'), state);
  state = complete(state, daily.id); const once = state; assert.equal(complete(state, daily.id), once); assert.equal(complete(state, daily.id), once); assert.equal(state.rewards.history.length, 1); assert.equal(state.rewards.coins, 20);
  state = deleteHabit(state, daily.id, now); assert.equal(complete(state, daily.id), state); assert.equal(state.rewards.xp, 0); assert.equal(state.rewards.coins, 0);
});

test('undo reverses the original XP and coins, retains audit, and re-completion can earn again', () => {
  const item = habit('Read', { difficulty: 'Easy' }); let state = complete(stateWith(item), item.id); const award = state.rewards.history[0];
  state = { ...state, habits: state.habits.map(value => ({ ...value, difficulty: 'Challenging' })) };
  state = undoCompletion(state, item.id, date, now); assert.equal(state.rewards.xp, 0); assert.equal(state.rewards.coins, 0); assert.equal(state.rewards.history.length, 2); assert.equal(state.rewards.history[1].xp, -10); assert.equal(state.rewards.history[1].reverses, award.id); assert.equal(state.rewards.ledger.at(-1)?.amount, -15); assert.equal(state.rewards.ledger.at(-2)?.amount, -5);
  state = complete(state, item.id); assert.equal(state.completions[0].xp, 30); assert.equal(state.rewards.xp, 30); assert.equal(state.rewards.coins, 20); assert.equal(state.rewards.history.length, 3); assert.equal(state.rewards.ledger.filter(item => item.kind === 'daily-bonus').length, 2);
});

// 7–9: daily bonus, levels and history.
test('daily bonus is 15 coins once per date only when all scheduled habits are complete', () => {
  const daily = habit('Daily'); const second = habit('Second'); const sunday = habit('Sunday', { schedule: { type: 'weekdays', days: [0] } }); let state = stateWith(daily, second, sunday);
  state = complete(state, daily.id); assert.equal(state.rewards.coins, 5); assert.equal(hasDailyBonus(state, date), false); state = complete(state, second.id); assert.equal(state.rewards.coins, 25); assert.equal(hasDailyBonus(state, date), true); assert.equal(complete(state, second.id), state); assert.equal(state.rewards.ledger.filter(item => item.kind === 'daily-bonus').length, 1);
  state = undoCompletion(state, daily.id, date, now); assert.equal(state.rewards.coins, 5); assert.equal(hasDailyBonus(state, date), false); state = complete(state, daily.id); assert.equal(state.rewards.coins, 25); assert.equal(state.rewards.ledger.filter(item => item.kind === 'daily-bonus').length, 2); assert.equal(state.rewards.ledger.filter(item => item.kind === 'bonus-reversal').length, 1);
});

test('empty and unscheduled-only dates never grant a daily bonus; past dates are separate', () => {
  const sunday = habit('Sunday', { schedule: { type: 'weekdays', days: [0] } }); let state = stateWith(sunday);
  assert.equal(todaySummary(state, date).total, 0); assert.equal(complete(state, sunday.id, date), state); assert.equal(state.rewards.coins, 0); state = complete(state, sunday.id, '2026-12-13'); assert.equal(state.rewards.coins, 20); assert.equal(complete(state, sunday.id, '2026-12-20'), state); assert.equal(state.rewards.coins, 20); assert.equal(hasDailyBonus(state, '2026-12-13'), true); assert.equal(hasDailyBonus(state, date), false);
});

test('weekly target met earlier in the week does not block a daily bonus today', () => {
  const weekly = habit('Weekly', { schedule: { type: 'weekly', times: 1 } }); const daily = habit('Daily'); let state = stateWith(weekly, daily);
  state = complete(state, weekly.id, '2026-12-14'); assert.equal(state.rewards.coins, 5); assert.equal(isScheduled(weekly, date, state), false); state = complete(state, daily.id, date); assert.equal(state.rewards.coins, 25); assert.equal(hasDailyBonus(state, date), true);
});

test('levels begin at one, thresholds get harder, multi-level-ups and XP reversal are reliable', () => {
  assert.deepEqual([1, 2, 3, 4, 5].map(level => levelThreshold(level)), [0, 100, 250, 450, 700]); assert.equal(levelProgress(0).level, 1); assert.equal(levelProgress(99).level, 1); assert.equal(levelProgress(100).level, 2); assert.equal(levelProgress(249).level, 2); assert.equal(levelProgress(250).level, 3); assert.equal(levelProgress(700).level, 5); assert.equal(levelProgress(700).percentage, 0); assert.equal(levelProgress(-20).xp, 0);
  const item = habit('Hard', { difficulty: 'Challenging' }); let state = stateWith(item); for (let day = 1; day <= 9; day++) state = complete(state, item.id, `2026-12-${String(day).padStart(2, '0')}`);
  assert.equal(state.rewards.xp, 270); assert.equal(levelProgress(state.rewards.xp).level, 3); assert.match(rewardFeedback({ ...state, rewards: { ...state.rewards, xp: 0, xpAvailable: 0, xpLifetime: 0 } }, state, date, 'complete'), /Level 3/); state = undoCompletion(state, item.id, '2026-12-09', now); assert.equal(state.rewards.xp, 240); /* Batch 15: the level follows lifetime XP, so an undo never demotes the player. */ assert.equal(state.rewards.xpLifetime, 270); assert.equal(levelProgress(state.rewards.xpLifetime).level, 3); assert.equal(state.rewards.history.length, 10);
});

// 10–12: ledger, configuration and persistence.
test('coin ledger records every signed change, balances and deduplicates bonus reversals', () => {
  const item = habit('Read'); let state = complete(stateWith(item), item.id); assert.deepEqual(state.rewards.ledger.map(item => [item.kind, item.amount, item.balanceAfter]), [['completion', 5, 5], ['daily-bonus', 15, 20]]);
  state = undoCompletion(state, item.id, date, now); assert.deepEqual(state.rewards.ledger.map(item => [item.kind, item.amount, item.balanceAfter]), [['completion', 5, 5], ['daily-bonus', 15, 20], ['completion-reversal', -5, 15], ['bonus-reversal', -15, 0]]); assert.equal(undoCompletion(state, item.id, date, now), state); assert.equal(state.rewards.coins, 0); assert.ok(state.rewards.ledger.every(item => item.balanceAfter >= 0));
});

test('configurable economy preserves actual XP/coins when difficulty or config changes', () => {
  const item = habit('Read', { difficulty: 'Easy' }); let state = stateWith(item); state.rewards.config = { ...DEFAULT_ECONOMY, xp: { Easy: 12, Normal: 22, Challenging: 35 }, coinsPerCompletion: 7, dailyBonusCoins: 11, levelBaseXP: 20, levelGrowthXP: 10 };
  state = complete(state, item.id); assert.equal(state.completions[0].xp, 12); assert.equal(state.rewards.coins, 18); assert.equal(levelProgress(state.rewards.xp, state.rewards.config).level, 1); state.rewards = { ...state.rewards, config: { ...state.rewards.config, xp: { Easy: 99, Normal: 99, Challenging: 99 }, coinsPerCompletion: 99, dailyBonusCoins: 99 } };
  state = undoCompletion(state, item.id, date, now); assert.equal(state.rewards.xp, 0); assert.equal(state.rewards.coins, 0); assert.equal(state.rewards.history[1].xp, -12); assert.equal(state.rewards.ledger[2].amount, -7); assert.equal(state.rewards.ledger[3].amount, -11);
});

test('atomic snapshot and mirrors survive restart, recovery and preserve reward history', () => {
  const storage = new MemoryStorage(); const item = habit('Read'); let state = complete(stateWith(item), item.id); assert.equal(saveState(state, storage), true);
  assert.equal(JSON.parse(storage.getItem(ATOMIC_KEY)!).state.rewards.coins, 20); assert.equal(JSON.parse(storage.getItem(STORAGE_KEY)!).rewards.xp, 20); assert.equal(JSON.parse(storage.getItem(HISTORY_KEY)!).completions[0].xp, 20);
  storage.setItem(HISTORY_KEY, '{broken'); const loaded = loadState(storage); assert.equal(loaded.recovered, false); assert.equal(loaded.state.rewards.coins, 20); assert.equal(JSON.parse(storage.getItem(HISTORY_KEY)!).completions.length, 1);
  state = undoCompletion(loaded.state, item.id, date, now); assert.equal(saveState(state, storage), true); const restarted = loadState(storage).state; assert.equal(restarted.rewards.xp, 0); assert.equal(restarted.rewards.coins, 0); assert.equal(restarted.rewards.history.length, 2); assert.equal(restarted.rewards.ledger.length, 4); assert.equal(clearState(storage), true); assert.equal(storage.getItem(ATOMIC_KEY), null);
});

// 13–15: migration, timezones and UI/baseline integration.
test('Batch 1 and Batch 2 migration preserves history without inventing retroactive rewards', () => {
  const legacy = { version: 1, profile: { name: 'Ari', onboarded: true, startedAt: '2026-01-01T10:00:00Z' }, island: { name: 'Ari Isle' }, preferences: { motion: 'reduced' }, habits: [{ id: 'old', title: 'Legacy', icon: 'book', createdAt: '2026-01-01T10:00:00Z', completedDates: [date] }] };
  const storage = new MemoryStorage(); storage.setItem(STORAGE_KEY, JSON.stringify(legacy)); const loaded = loadState(storage); assert.equal(loaded.migrated, true); assert.equal(loaded.state.version, 7); assert.equal(loaded.state.completions[0].xp, 0); assert.equal(loaded.state.rewards.xp, 0); assert.equal(loaded.state.rewards.coins, 0); assert.equal(storage.getItem(`${STORAGE_KEY}:v1-backup`), JSON.stringify(legacy));
  const second = new MemoryStorage(); const batch2 = { ...legacy, version: 2, habits: [{ ...legacy.habits[0], completedDates: undefined, status: 'active', schedule: { type: 'daily' } }] }; second.setItem(STORAGE_KEY, JSON.stringify(batch2)); second.setItem(HISTORY_KEY, JSON.stringify({ version: 1, completions: [{ id: `old:${date}`, habitId: 'old', date, completedAt: now.toISOString(), title: 'Legacy', icon: 'book', category: 'Personal', customCategory: '', difficulty: 'Normal' }] })); const migrated = loadState(second); assert.equal(migrated.migrated, true); assert.equal(migrated.state.completions.length, 1); assert.equal(migrated.state.rewards.xp, 0); assert.equal(second.getItem(`${STORAGE_KEY}:v2-backup`), JSON.stringify(batch2)); assert.equal(loadState(second).migrated, false);
});

test('local date/timezone changes preserve reward dates and deduplicate the same local date', () => {
  const previous = process.env.TZ;
  try {
    process.env.TZ = 'UTC'; const instant = new Date('2026-12-16T18:30:00Z'); assert.equal(localDate(instant), '2026-12-16');
    process.env.TZ = 'Asia/Kolkata'; assert.equal(localDate(instant), '2026-12-17'); const item = habit('Timezone', { createdDate: '2026-12-16' }); let state = complete(stateWith(item), item.id, '2026-12-16', instant); assert.equal(state.rewards.history[0].date, '2026-12-16'); assert.equal(hasDailyBonus(state, '2026-12-16'), true); assert.equal(complete(state, item.id, '2026-12-16', instant), state);
    const storage = new MemoryStorage(); assert.equal(saveState(state, storage), true); process.env.TZ = 'America/Los_Angeles'; const loaded = loadState(storage).state; assert.equal(loaded.rewards.history[0].date, '2026-12-16'); assert.equal(hasDailyBonus(loaded, '2026-12-16'), true); assert.equal(loaded.rewards.coins, 20);
  } finally { if (previous === undefined) delete process.env.TZ; else process.env.TZ = previous; }
});

test('Home reward card and journal expose level, XP, coins, progress and real recent rewards', () => {
  const item = habit('Read', { difficulty: 'Challenging' }); const state = complete(stateWith(item), item.id); const card = rewardCard(state); const journal = rewardHistoryContent(state);
  assert.match(card, /Level 1/); assert.match(card, /30<\/strong> XP total/); assert.match(card, /20<\/strong>/); assert.match(card, /Next: Level 2 at 100 XP/); assert.match(card, /role="progressbar"/); assert.match(card, /aria-valuenow="30"/); assert.match(journal, /Reward history/); assert.match(journal, /Read/); assert.match(journal, /\+30 XP/); assert.match(journal, /Daily bonus/); assert.equal(recentRewards(state).length, 2);
});

// Additional safety: archive/restore, deletion audit, malformed data and Store.
test('archiving preserves rewards; deletion reverses existing rewards but retains audit', () => {
  const item = habit('Read'); let state = complete(stateWith(item), item.id); state = archiveHabit(state, item.id, now); assert.equal(state.rewards.coins, 20); assert.equal(complete(state, item.id), state); state = restoreHabit(state, item.id); assert.equal(state.rewards.coins, 20); state = deleteHabit(state, item.id, now); assert.equal(state.habits.length, 0); assert.equal(state.completions.length, 0); assert.equal(state.rewards.xp, 0); assert.equal(state.rewards.coins, 0); assert.equal(state.rewards.history[1].kind, 'deletion'); assert.equal(state.rewards.history[0].title, 'Read'); assert.equal(state.rewards.history[0].date, date); assert.equal(state.rewards.history[0].xp, 20);
});

test('sanitizer prevents negative totals, duplicate transactions and malformed reward entries', () => {
  const clean = sanitizeRewards({ config: { xp: { Easy: -1 }, levelBaseXP: 0, levelGrowthXP: 0 }, xp: -50, coins: -100, history: [{ id: 'bad', kind: 'undo', habitId: 'x', date, xp: -99 }], ledger: [{ id: 'negative', kind: 'completion', date, amount: -20 }, { id: 'bonus', kind: 'daily-bonus', date, amount: 15 }, { id: 'bonus', kind: 'daily-bonus', date, amount: 15 }] });
  assert.equal(clean.xp, 0); assert.equal(clean.coins, 15); assert.equal(clean.history.length, 0); assert.equal(clean.ledger.length, 1); assert.equal(clean.dailyBonuses[date], 'bonus'); assert.deepEqual(clean.config, DEFAULT_ECONOMY); assert.equal(sanitizeState({ version: 99 }), null);
});

test('Store updates notify, persist and refresh another tab without duplicate rewards', () => {
  const storage = new MemoryStorage(); const store = new Store(storage); const item = habit('Read'); let notifications = 0; store.subscribe(() => { notifications++; }); store.update(state => ({ ...state, habits: [item] })); store.update(state => complete(state, item.id)); assert.equal(store.get().rewards.coins, 20); assert.equal(notifications, 2); store.update(state => complete(state, item.id)); assert.equal(notifications, 2); const second = new Store(storage); second.update(state => undoCompletion(state, item.id, date, now)); store.refresh(); assert.equal(store.get().rewards.coins, 0); assert.equal(store.get().rewards.history.length, 2); assert.equal(notifications, 3);
});

test('recent rewards preserve insertion order when timestamps tie', () => {
  const item = habit('Read'); const state = complete(stateWith(item), item.id); const rewards = recentRewards(state); assert.equal(rewards[0].kind, 'daily-bonus'); assert.equal(rewards[1].kind, 'completion');
});
