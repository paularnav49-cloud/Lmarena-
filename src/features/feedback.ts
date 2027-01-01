import type { AppState } from '../types';

/**
 * Batch 20 §10 — physical feedback for rewards.
 *
 * Habit-island payouts used to appear only as a line of text. This module turns a successful claim
 * into three things the player can feel without reading: a short floating "+XP / +coins" chip over the
 * HUD, a brief haptic tick on devices that support it, and nothing at all when the player prefers
 * reduced motion (the chip still appears, it simply fades instead of flying).
 *
 * It is deliberately dependency-free and safe in tests: every DOM and vibration call is guarded, and
 * feedback never touches game state — rewards are still paid by the single claim path.
 */

const FLOAT_MS = 1300;

export interface RewardDelta {
  xp: number;
  coins: number;
}

/** The XP and coin difference between two states (never negative: spending is not a reward). */
export function rewardDelta(before: AppState, after: AppState): RewardDelta {
  const xp = (after.rewards?.xpLifetime ?? 0) - (before.rewards?.xpLifetime ?? 0);
  const coins = (after.rewards?.coins ?? 0) - (before.rewards?.coins ?? 0);
  return { xp: Math.max(0, Math.round(xp)), coins: Math.max(0, Math.round(coins)) };
}

/** Short haptic tick. Silently ignored where the platform has no vibration motor. */
export function haptic(pattern: number | number[] = 18): void {
  try {
    const nav = typeof navigator === 'undefined' ? undefined : (navigator as Navigator & { vibrate?: (p: number | number[]) => boolean });
    nav?.vibrate?.(pattern);
  } catch {
    /* vibration is a bonus, never a requirement */
  }
}

/** Append a floating chip to the HUD; removed automatically so the overlay never grows. */
export function floatChip(host: HTMLElement | null | undefined, text: string, tone: 'xp' | 'coins' | 'tool' = 'xp'): void {
  if (!host || typeof document === 'undefined' || !text) return;
  const chip = document.createElement('div');
  chip.className = `game-float game-float--${tone}`;
  chip.textContent = text;
  chip.setAttribute('aria-hidden', 'true');
  host.appendChild(chip);
  window.setTimeout(() => chip.remove(), FLOAT_MS + 200);
}

/**
 * Show the reward feedback for a claim. `reduced` comes from the player's motion preference: the chip
 * is still shown, but it does not animate upward.
 */
export function rewardFeedback(host: HTMLElement | null | undefined, before: AppState, after: AppState, reduced = false): RewardDelta {
  const delta = rewardDelta(before, after);
  if (delta.xp <= 0 && delta.coins <= 0) return delta;
  const parts: string[] = [];
  if (delta.xp > 0) parts.push(`+${delta.xp} XP`);
  if (delta.coins > 0) parts.push(`+${delta.coins} coins`);
  floatChip(host, parts.join('  ·  '), delta.coins > 0 && delta.xp === 0 ? 'coins' : 'xp');
  if (reduced) host?.classList.add('is-reduced-motion');
  haptic(delta.coins > 0 ? [14, 30, 18] : 16);
  return delta;
}
