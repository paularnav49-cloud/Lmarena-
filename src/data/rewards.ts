import type { AppState, CoinTransaction, Completion, EconomyConfig, HabitDifficulty, RewardEvent, RewardState } from '../types';
import { localDate, validDate } from './dates';
import { completionId } from './ids';
import { shopItem } from './shop';

export const DEFAULT_ECONOMY: EconomyConfig = Object.freeze({
  xp: Object.freeze({ Easy: 10, Normal: 20, Challenging: 30 }),
  coinsPerCompletion: 5,
  dailyBonusCoins: 15,
  levelBaseXP: 100,
  levelGrowthXP: 50
});

const LIMIT = 1_000_000_000;
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const integer = (value: unknown, fallback: number, min = 0, max = LIMIT): number => typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max ? value : fallback;
const text = (value: unknown, fallback = ''): string => typeof value === 'string' && value.trim() ? value.trim().slice(0, 120) : fallback;
const timestamp = (value: unknown): string => typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? value : new Date().toISOString();

export function normalizeEconomy(value: unknown): EconomyConfig {
  const raw = isObject(value) ? value : {};
  const xp = isObject(raw.xp) ? raw.xp : {};
  return {
    xp: { Easy: integer(xp.Easy, DEFAULT_ECONOMY.xp.Easy), Normal: integer(xp.Normal, DEFAULT_ECONOMY.xp.Normal), Challenging: integer(xp.Challenging, DEFAULT_ECONOMY.xp.Challenging) },
    coinsPerCompletion: integer(raw.coinsPerCompletion, DEFAULT_ECONOMY.coinsPerCompletion),
    dailyBonusCoins: integer(raw.dailyBonusCoins, DEFAULT_ECONOMY.dailyBonusCoins),
    levelBaseXP: integer(raw.levelBaseXP, DEFAULT_ECONOMY.levelBaseXP, 1),
    levelGrowthXP: integer(raw.levelGrowthXP, DEFAULT_ECONOMY.levelGrowthXP, 1)
  };
}

export function defaultRewards(config: EconomyConfig = DEFAULT_ECONOMY): RewardState {
  return { config: normalizeEconomy(config), xp: 0, xpAvailable: 0, xpLifetime: 0, coins: 0, nonLedgerSpend: 0, history: [], ledger: [], dailyBonuses: {} };
}

export function xpForDifficulty(difficulty: HabitDifficulty, config: EconomyConfig = DEFAULT_ECONOMY): number { return config.xp[difficulty]; }

// The threshold to finish level n: 100, 250, 450, 700, ... by default.
export function levelThreshold(level: number, config: EconomyConfig = DEFAULT_ECONOMY): number {
  if (level <= 1) return 0;
  const n = level - 1;
  return n * config.levelBaseXP + config.levelGrowthXP * n * (n - 1) / 2;
}

export function levelProgress(totalXP: number, config: EconomyConfig = DEFAULT_ECONOMY) {
  const xp = Number.isSafeInteger(totalXP) ? Math.max(0, totalXP) : 0;
  let low = 1; let high = 2;
  while (levelThreshold(high, config) <= xp) { low = high; high *= 2; }
  while (low + 1 < high) { const middle = Math.floor((low + high) / 2); if (levelThreshold(middle, config) <= xp) low = middle; else high = middle; }
  const level = low;
  const currentThreshold = levelThreshold(level, config);
  const nextThreshold = levelThreshold(level + 1, config);
  const intoLevel = xp - currentThreshold;
  const required = nextThreshold - currentThreshold;
  return { level, xp, currentThreshold, nextThreshold, intoLevel, required, remaining: required - intoLevel, percentage: Math.min(100, Math.max(0, Math.floor(intoLevel / required * 100))) };
}

export function hasDailyBonus(state: AppState, date: string): boolean { return Boolean(state.rewards.dailyBonuses[date]); }

function activeAward(history: RewardEvent[], id: string): RewardEvent | undefined {
  const reversed = new Set(history.filter(event => event.reverses).map(event => event.reverses));
  return [...history].reverse().find(event => event.kind === 'completion' && event.completionId === id && !reversed.has(event.id));
}

function activeCoin(ledger: CoinTransaction[], id: string): CoinTransaction | undefined {
  const reversed = new Set(ledger.filter(event => event.reverses).map(event => event.reverses));
  return [...ledger].reverse().find(event => event.kind === 'completion' && event.completionId === id && !reversed.has(event.id));
}

function coin(state: RewardState, transaction: Omit<CoinTransaction, 'balanceAfter'>): RewardState {
  if (state.ledger.some(item => item.id === transaction.id)) return state;
  if (transaction.amount === 0) return state;
  const amount = transaction.amount < 0 ? -Math.min(-transaction.amount, state.coins) : transaction.amount;
  if (!amount) return state;
  const balanceAfter = state.coins + amount;
  if (!Number.isSafeInteger(balanceAfter)) return state;
  return { ...state, coins: balanceAfter, ledger: [...state.ledger, { ...transaction, amount, balanceAfter }] };
}

export function awardCompletion(rewards: RewardState, completion: Completion, now = new Date(), allScheduled = false): RewardState {
  if (activeAward(rewards.history, completion.id)) return rewards;
  const generation = rewards.history.filter(item => item.kind === 'completion' && item.completionId === completion.id).length + 1;
  const id = `completion:${completion.id}:${generation}`;
  const xp = xpForDifficulty(completion.difficulty, rewards.config);
  const at = now.toISOString();
  let next = rewards;
  if (xp > 0 && Number.isSafeInteger(next.xp + xp)) {
    const event: RewardEvent = { id, kind: 'completion', habitId: completion.habitId, completionId: completion.id, date: completion.date, title: completion.title, xp, at };
    // Batch 15: a habit completion credits spendable and lifetime XP together.
    next = { ...next, xp: next.xp + xp, xpAvailable: next.xpAvailable + xp, xpLifetime: next.xpLifetime + xp, history: [...next.history, event] };
  } else if (xp === 0) {
    const event: RewardEvent = { id, kind: 'completion', habitId: completion.habitId, completionId: completion.id, date: completion.date, title: completion.title, xp: 0, at };
    next = { ...next, history: [...next.history, event] };
  }
  if (next === rewards) return rewards;
  next = coin(next, { id: `coins:${id}`, kind: 'completion', habitId: completion.habitId, completionId: completion.id, title: completion.title, date: completion.date, amount: rewards.config.coinsPerCompletion, at });
  if (allScheduled) next = awardDailyBonus(next, completion.date, now);
  return next;
}

export function awardDailyBonus(rewards: RewardState, date: string, now = new Date()): RewardState {
  if (!validDate(date) || rewards.dailyBonuses[date] || rewards.config.dailyBonusCoins === 0) return rewards;
  const generation = rewards.ledger.filter(item => item.kind === 'daily-bonus' && item.date === date).length + 1;
  const id = `bonus:${date}:${generation}`;
  const next = coin(rewards, { id, kind: 'daily-bonus', date, amount: rewards.config.dailyBonusCoins, at: now.toISOString() });
  return next === rewards ? rewards : { ...next, dailyBonuses: { ...next.dailyBonuses, [date]: id } };
}

export function reverseDailyBonus(rewards: RewardState, date: string, now = new Date(), reason: 'undo' | 'deletion' = 'undo'): RewardState {
  const id = rewards.dailyBonuses[date];
  if (!id) return rewards;
  const award = rewards.ledger.find(item => item.id === id && item.kind === 'daily-bonus');
  if (!award) { const { [date]: _removed, ...remaining } = rewards.dailyBonuses; return { ...rewards, dailyBonuses: remaining }; }
  const next = coin(rewards, { id: `${reason}:${id}`, kind: 'bonus-reversal', date, amount: -award.amount, at: now.toISOString(), reason, reverses: id });
  const { [date]: _removed, ...remaining } = next.dailyBonuses;
  return { ...next, dailyBonuses: remaining };
}

export function reverseCompletion(rewards: RewardState, completion: Completion, now = new Date(), reason: 'undo' | 'deletion' = 'undo'): RewardState {
  const award = activeAward(rewards.history, completion.id);
  const transaction = activeCoin(rewards.ledger, completion.id);
  if (!award && !transaction) return reverseDailyBonus(rewards, completion.date, now, reason);
  let next = rewards;
  if (award) {
    // Undo removes spendable XP only: lifetime XP — and therefore the level — never goes backwards.
    const xp = -Math.min(award.xp, next.xpAvailable);
    const event: RewardEvent = { id: `${reason}:${award.id}`, kind: reason, habitId: completion.habitId, completionId: completion.id, date: completion.date, title: completion.title, xp, at: now.toISOString(), reverses: award.id };
    if (!next.history.some(item => item.id === event.id)) next = { ...next, xp: next.xp + xp, xpAvailable: next.xpAvailable + xp, history: [...next.history, event] };
  }
  if (transaction) next = coin(next, { id: `${reason}:${transaction.id}`, kind: 'completion-reversal', habitId: completion.habitId, completionId: completion.id, title: completion.title, date: completion.date, amount: -transaction.amount, at: now.toISOString(), reason, reverses: transaction.id });
  return reverseDailyBonus(next, completion.date, now, reason);
}

export function sanitizeRewards(value: unknown): RewardState {
  if (!isObject(value)) return defaultRewards();
  let state = defaultRewards(normalizeEconomy(value.config));
  const ids = new Set<string>();
  const reversed = new Set<string>();
  const uniquePurchases = new Set<string>();
  if (Array.isArray(value.history)) for (const raw of value.history) {
    if (!isObject(raw) || typeof raw.id !== 'string' || !raw.id || ids.has(raw.id) || typeof raw.habitId !== 'string' || !raw.habitId || !validDate(raw.date) || (raw.kind !== 'completion' && raw.kind !== 'undo' && raw.kind !== 'deletion') || typeof raw.xp !== 'number' || !Number.isSafeInteger(raw.xp) || Math.abs(raw.xp) > LIMIT) continue;
    const completion = text(raw.completionId, completionId(raw.habitId, raw.date));
    const reference = typeof raw.reverses === 'string' ? raw.reverses : undefined;
    if (raw.kind === 'completion' && raw.xp < 0) continue;
    if (raw.kind !== 'completion' && (raw.xp > 0 || !reference || !ids.has(reference) || reversed.has(reference))) continue;
    const xp = raw.kind === 'completion' ? raw.xp : -Math.min(-raw.xp, state.xp);
    if (!Number.isSafeInteger(state.xp + xp)) continue;
    const event: RewardEvent = { id: raw.id, kind: raw.kind, habitId: raw.habitId, completionId: completion, date: raw.date, title: text(raw.title, 'Habit'), xp, at: timestamp(raw.at), ...(reference ? { reverses: reference } : {}) };
    if (reference) reversed.add(reference);
    ids.add(event.id); state = { ...state, xp: state.xp + xp, history: [...state.history, event] };
  }
  if (Array.isArray(value.ledger)) for (const raw of value.ledger) {
    if (!isObject(raw) || typeof raw.id !== 'string' || !raw.id || !validDate(raw.date) || typeof raw.amount !== 'number' || !Number.isSafeInteger(raw.amount) || Math.abs(raw.amount) > LIMIT || (raw.kind !== 'completion' && raw.kind !== 'completion-reversal' && raw.kind !== 'daily-bonus' && raw.kind !== 'bonus-reversal' && raw.kind !== 'purchase' && raw.kind !== 'opening-balance' && raw.kind !== 'world')) continue;
    if (raw.kind === 'purchase' && (raw.amount >= 0 || typeof raw.itemId !== 'string' || !raw.itemId || typeof raw.inventoryId !== 'string' || !raw.inventoryId)) continue;
    if (raw.kind === 'purchase' && shopItem(String(raw.itemId))?.unique && uniquePurchases.has(String(raw.itemId))) continue;
    if (raw.kind === 'opening-balance' && raw.amount <= 0) continue;
    // Batch 12 world trade: a market sale or a market/forge purchase, always titled, never zero.
    if (raw.kind === 'world' && (raw.amount === 0 || typeof raw.title !== 'string' || !raw.title.trim())) continue;
    if (raw.kind === 'daily-bonus' && state.dailyBonuses[raw.date]) continue;
    const reference = typeof raw.reverses === 'string' ? raw.reverses : undefined;
    if ((raw.kind === 'completion-reversal' || raw.kind === 'bonus-reversal') && (!reference || !state.ledger.some(item => item.id === reference) || state.ledger.some(item => item.reverses === reference) || raw.amount > 0)) continue;
    if ((raw.kind === 'completion' || raw.kind === 'daily-bonus') && raw.amount < 0) continue;
    const transaction: Omit<CoinTransaction, 'balanceAfter'> = { id: raw.id, kind: raw.kind, date: raw.date, amount: raw.amount, at: timestamp(raw.at), ...(typeof raw.habitId === 'string' ? { habitId: raw.habitId } : {}), ...(typeof raw.completionId === 'string' ? { completionId: raw.completionId } : {}), ...(typeof raw.title === 'string' ? { title: text(raw.title) } : {}), ...(raw.reason === 'undo' || raw.reason === 'deletion' ? { reason: raw.reason } : {}), ...(reference ? { reverses: reference } : {}), ...(typeof raw.itemId === 'string' ? { itemId: text(raw.itemId) } : {}), ...(typeof raw.inventoryId === 'string' ? { inventoryId: text(raw.inventoryId) } : {}), ...(typeof raw.purchaseId === 'string' ? { purchaseId: text(raw.purchaseId) } : {}) };
    const next = coin(state, transaction);
    if (next === state) continue;
    state = next;
    if (raw.kind === 'purchase' && shopItem(String(raw.itemId))?.unique) uniquePurchases.add(String(raw.itemId));
    if (raw.kind === 'daily-bonus') state = { ...state, dailyBonuses: { ...state.dailyBonuses, [raw.date]: raw.id } };
    if (raw.kind === 'bonus-reversal' && state.dailyBonuses[raw.date] === reference) { const { [raw.date]: _removed, ...remaining } = state.dailyBonuses; state = { ...state, dailyBonuses: remaining }; }
  }
  // Older or manually copied snapshots may contain a valid total without a ledger.
  // Preserve it without inventing retroactive habit rewards; record an opening balance.
  if (!state.ledger.length && typeof value.coins === 'number' && Number.isSafeInteger(value.coins) && value.coins > 0 && value.coins <= LIMIT) {
    const at = timestamp(undefined);
    state = coin(state, { id: 'opening-balance', kind: 'opening-balance', date: localDate(new Date(at)), amount: value.coins, at, title: 'Existing coin balance' });
  }
  if (!state.history.length && typeof value.xp === 'number' && Number.isSafeInteger(value.xp) && value.xp > 0 && value.xp <= LIMIT) state = { ...state, xp: value.xp };
  // Batch 15 schema 7: XP is split into spendable and lifetime. Older saves carry a single number,
  // which is grandfathered into both counters so nobody loses purchasing power or a level (§15.3).
  const legacyXp = Number.isSafeInteger(state.xp) ? state.xp : 0;
  const rawAvailable = integer(value.xpAvailable, legacyXp);
  const rawLifetime = integer(value.xpLifetime, legacyXp);
  const xpLifetime = Math.max(rawLifetime, legacyXp, 0);
  const xpAvailable = Math.max(0, Math.min(rawAvailable, xpLifetime));
  const nonLedgerSpend = integer(value.nonLedgerSpend, 0);
  const testingCoinAdjustment = integer(value.testingCoinAdjustment, 0, -LIMIT, LIMIT);
  return { ...state, xp: xpAvailable, xpAvailable, xpLifetime, nonLedgerSpend, testingCoinAdjustment, coins: Math.max(0, state.coins - nonLedgerSpend + testingCoinAdjustment) };
}

export function rewardXPForCompletion(state: AppState, completion: Completion): number { return activeAward(state.rewards.history, completion.id)?.xp ?? 0; }

export interface RecentReward { id: string; kind: 'completion' | 'undo' | 'deletion' | 'daily-bonus' | 'bonus-reversal'; date: string; title: string; xp: number; coins: number; at: string; }

export function recentRewards(state: AppState, limit?: number): RecentReward[] {
  const result: (RecentReward & { order: number })[] = state.rewards.history.map((event, index) => {
    const transactionIndex = state.rewards.ledger.findIndex(item => event.kind === 'completion' ? item.kind === 'completion' && item.id === `coins:${event.id}` : item.kind === 'completion-reversal' && item.id === `${event.kind}:coins:${event.reverses}`);
    const transaction = transactionIndex >= 0 ? state.rewards.ledger[transactionIndex] : undefined;
    return { id: event.id, kind: event.kind, date: event.date, title: event.title, xp: event.xp, coins: transaction?.amount ?? 0, at: event.at, order: transactionIndex >= 0 ? transactionIndex : index };
  });
  state.rewards.ledger.forEach((transaction, index) => {
    if (transaction.kind !== 'daily-bonus' && transaction.kind !== 'bonus-reversal') return;
    result.push({ id: transaction.id, kind: transaction.kind, date: transaction.date, title: transaction.kind === 'daily-bonus' ? 'Daily bonus' : 'Daily bonus reversed', xp: 0, coins: transaction.amount, at: transaction.at, order: index });
  });
  result.sort((a, b) => b.at.localeCompare(a.at) || b.order - a.order);
  return (limit === undefined ? result : result.slice(0, limit)).map(({ order: _order, ...reward }) => reward);
}

export function signed(value: number): string { return `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(value)}`; }

export function rewardFeedback(before: AppState, after: AppState, date: string, action: 'complete' | 'undo' | 'deletion'): string {
  const xp = after.rewards.xp - before.rewards.xp;
  const coins = after.rewards.coins - before.rewards.coins;
  const lifetime = (rewards: RewardState): number => Math.max(rewards.xpLifetime ?? 0, rewards.xpAvailable ?? rewards.xp);
  const oldLevel = levelProgress(lifetime(before.rewards), before.rewards.config).level;
  const newLevel = levelProgress(lifetime(after.rewards), after.rewards.config).level;
  const parts: string[] = [];
  if (action === 'undo' || action === 'deletion') parts.push(action === 'undo' ? 'Check-in undone.' : 'Habit deleted.');
  else parts.push('Nicely done!');
  if (xp) parts.push(`${signed(xp)} XP`);
  if (coins) parts.push(`${signed(coins)} coins`);
  if (newLevel > oldLevel) parts.push(`Level ${newLevel}!`);
  if (newLevel < oldLevel) parts.push(`Level ${newLevel}`);
  if (hasDailyBonus(after, date) && !hasDailyBonus(before, date)) parts.push('Daily bonus!');
  if (hasDailyBonus(before, date) && !hasDailyBonus(after, date)) parts.push('Daily bonus reversed.');
  return parts.join(' · ');
}
