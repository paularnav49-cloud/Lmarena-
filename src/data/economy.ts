import type { AppState, RewardState } from '../types';
import { levelProgress } from './rewards';

/**
 * Batch 15 economy (§2, §15.4).
 *
 * Coins buy islands, pets, furniture, decorations, seeds and supplies.
 * XP buys tools and upgrades only, and is split in two:
 *   - `xpAvailable` — spendable. Goes down when a tool is bought or a check-in is undone.
 *   - `xpLifetime`  — monotonic. Never decreases. The player's level is derived from it.
 *
 * Invariant (asserted in dev, repaired on load): 0 <= xpAvailable <= xpLifetime.
 */

export const XP_LIMIT = 1_000_000_000;

const safe = (value: unknown, fallback = 0): number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= XP_LIMIT ? value : fallback;

export function xpAvailable(state: AppState): number {
  const rewards = state.rewards;
  return safe(rewards.xpAvailable, safe(rewards.xp));
}

export function xpLifetime(state: AppState): number {
  const rewards = state.rewards;
  return Math.max(safe(rewards.xpLifetime, safe(rewards.xp)), xpAvailable(state));
}

export function levelOf(state: AppState): number {
  return levelProgress(xpLifetime(state), state.rewards.config).level;
}

/** Grants XP to both counters. Used by work claims. Habit completions go through rewards.ts. */
export function grantXp(rewards: RewardState, amount: number): RewardState {
  if (!Number.isSafeInteger(amount) || amount <= 0) return rewards;
  const available = safe(rewards.xpAvailable, safe(rewards.xp));
  const lifetime = Math.max(safe(rewards.xpLifetime, safe(rewards.xp)), available);
  const nextAvailable = Math.min(XP_LIMIT, available + amount);
  const nextLifetime = Math.min(XP_LIMIT, lifetime + amount);
  return { ...rewards, xp: nextAvailable, xpAvailable: nextAvailable, xpLifetime: nextLifetime };
}

/** Spends available XP only. Lifetime stays untouched, so the level never drops when a tool is bought. */
export function spendXp(rewards: RewardState, amount: number): RewardState {
  if (!Number.isSafeInteger(amount) || amount < 0) return rewards;
  const available = safe(rewards.xpAvailable, safe(rewards.xp));
  if (available < amount) return rewards;
  const next = available - amount;
  return { ...rewards, xp: next, xpAvailable: next };
}

export interface EconomyCheck { ok: boolean; problems: string[]; }

/** Pure invariant check: the delivery report must be able to prove that a save is consistent. */
export function checkEconomy(rewards: RewardState): EconomyCheck {
  const problems: string[] = [];
  const available = rewards.xpAvailable;
  const lifetime = rewards.xpLifetime;
  if (!Number.isSafeInteger(available) || available < 0) problems.push('xpAvailable is not a non-negative integer');
  if (!Number.isSafeInteger(lifetime) || lifetime < 0) problems.push('xpLifetime is not a non-negative integer');
  if (Number.isSafeInteger(available) && Number.isSafeInteger(lifetime) && available > lifetime) {
    problems.push('xpAvailable exceeds xpLifetime');
  }
  if (rewards.xp !== available) problems.push('legacy xp mirror drifted from xpAvailable');
  if (!Number.isSafeInteger(rewards.coins) || rewards.coins < 0) problems.push('coins are not a non-negative integer');
  const tail = rewards.ledger[rewards.ledger.length - 1];
  if (tail && tail.balanceAfter !== rewards.coins) problems.push('coin balance does not match the ledger tail');
  return { ok: problems.length === 0, problems };
}

/** Repairs a state that violates the invariant instead of throwing it away. */
export function repairEconomy(rewards: RewardState): RewardState {
  // Available can never exceed lifetime; when the two disagree after a partial migration the higher
  // number wins so no earned XP is ever discarded.
  const lifetime = Math.max(safe(rewards.xpLifetime, safe(rewards.xp)), safe(rewards.xpAvailable, 0), 0);
  const available = Math.max(0, Math.min(safe(rewards.xpAvailable, safe(rewards.xp)), lifetime));
  if (lifetime === rewards.xpLifetime && available === rewards.xpAvailable && rewards.xp === available) return rewards;
  return { ...rewards, xp: available, xpAvailable: available, xpLifetime: lifetime };
}

export function assertEconomy(rewards: RewardState): void {
  const check = checkEconomy(rewards);
  if (!check.ok) throw new Error(`Economy invariant violated: ${check.problems.join('; ')}`);
}
