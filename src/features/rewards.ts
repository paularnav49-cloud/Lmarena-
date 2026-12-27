import type { AppState } from '../types';
import { formatDate } from '../data/dates';
import { levelProgress, recentRewards, signed } from '../data/rewards';
import { icon } from '../components/icons';
import { emptyState, escapeHtml, sectionHeading, textLink } from '../components/ui';

export function rewardCard(state: AppState): string {
  const progress = levelProgress(state.rewards.xp, state.rewards.config);
  return `<section class="card reward-card" aria-label="Level, XP and coins"><div class="reward-card__top"><div class="reward-level"><span class="reward-level__icon">${icon('trophy', 25)}</span><div><p class="eyebrow">YOUR GROWTH</p><h2 data-reward-level>Level ${progress.level}</h2><p class="muted"><strong data-reward-xp>${progress.xp}</strong> XP total</p></div></div><div class="reward-coins"><span>${icon('coins', 22)}</span><div><strong data-reward-coins>${state.rewards.coins}</strong><small>Coins</small></div></div></div><div class="reward-progress"><div><strong>Next: Level ${progress.level + 1} at ${progress.nextThreshold} XP</strong><span>${progress.remaining} XP to go</span></div><div class="xp-track" role="progressbar" aria-label="XP progress to next level" aria-valuemin="0" aria-valuemax="${progress.required}" aria-valuenow="${progress.intoLevel}" aria-valuetext="${progress.intoLevel} of ${progress.required} XP this level"><span style="width:${progress.percentage}%"></span></div><small>${progress.intoLevel} / ${progress.required} XP this level</small></div></section>`;
}

function rewardRows(state: AppState, limit?: number): string {
  return recentRewards(state, limit).map(reward => {
    const reversal = reward.kind === 'undo' || reward.kind === 'deletion' || reward.kind === 'bonus-reversal';
    const bonus = reward.kind === 'daily-bonus' || reward.kind === 'bonus-reversal';
    const values = [reward.xp ? `${signed(reward.xp)} XP` : '', reward.coins ? `${signed(reward.coins)} coins` : ''].filter(Boolean).join(' · ');
    const title = reversal && !bonus ? `${reward.title} · ${reward.kind === 'deletion' ? 'deleted' : 'undone'}` : reward.title;
    return `<li class="reward-row ${reversal ? 'reward-row--reversal' : ''}"><span class="reward-row__icon ${bonus ? 'color--yellow' : reversal ? 'color--peach' : 'color--green'}">${icon(bonus ? 'sparkles' : reversal ? 'reset' : 'leaf', 20)}</span><div><strong>${escapeHtml(title)}</strong><small>${escapeHtml(formatDate(reward.date, { month: 'short', day: 'numeric', year: 'numeric' }))} · ${escapeHtml(reward.date)}</small></div><span class="reward-row__amount">${escapeHtml(values || 'Recorded')}</span></li>`;
  }).join('');
}

export function recentRewardSection(state: AppState): string {
  const records = recentRewards(state, 5);
  return `<section class="card rewards-section" aria-label="Recent rewards">${sectionHeading('Recent rewards', 'Little wins, honestly earned.', records.length ? textLink('View all', 'reward-history') : '')}${records.length ? `<ul class="reward-list">${rewardRows(state, 5)}</ul>` : emptyState('Your first reward is waiting', 'Complete a scheduled habit to earn XP and coins.', 'sparkles')}</section>`;
}

export function rewardHistoryContent(state: AppState): string {
  const records = recentRewards(state);
  return `<div class="form-modal"><span class="modal__symbol color--yellow">${icon('coins', 29)}</span><p class="eyebrow">YOUR REWARD JOURNAL</p><h2>Reward history</h2><p class="muted">Actual XP and coins are recorded when a scheduled habit is completed. Undo and deletion reversals stay visible.</p>${records.length ? `<ul class="reward-list reward-list--full">${rewardRows(state)}</ul>` : emptyState('No rewards yet', 'Your first scheduled check-in will appear here.', 'sparkles')}<p class="field-hint">Earlier Batch 1/2 check-ins are preserved with 0 XP; no retroactive rewards are invented.</p></div>`;
}
