import type { AppState } from '../types';

export const MAX_TEST_COINS = 1_000_000_000;
export function setTestingCoinBalance(state: AppState, amount: number): AppState {
  if (!Number.isSafeInteger(amount) || amount < 0 || amount > MAX_TEST_COINS) return state;
  const prior = state.rewards.testingCoinAdjustment ?? 0;
  const adjustment = prior + amount - state.rewards.coins;
  if (!Number.isSafeInteger(adjustment) || Math.abs(adjustment) > MAX_TEST_COINS) return state;
  return { ...state, rewards: { ...state.rewards, coins: amount, testingCoinAdjustment: adjustment } };
}
