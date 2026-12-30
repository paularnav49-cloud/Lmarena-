import type { AppState } from '../types';
import { currentStreak } from '../data/state';
import { todaySummary } from '../data/habits';
import { daysSinceStart, greeting, localDate } from '../data/dates';
import { icon } from '../components/icons';
import { asset, button, emptyState, escapeHtml, habitRow, sectionHeading, stat, textLink } from '../components/ui';
import { recentRewardSection, rewardCard } from './rewards';

export function homeScreen(state: AppState, date = localDate()): string {
  const summary = todaySummary(state, date);
  const name = state.profile.name || 'islander';
  const active = state.habits.filter(habit => habit.status === 'active').length;
  return `<section class="home-heading"><div><p class="eyebrow">${greeting().toUpperCase()}, ${escapeHtml(name).toUpperCase()}</p><h1>A little better,<br><span>every day.</span></h1><p class="muted">Your habits are the seeds. Let’s see what grows.</p></div><div class="home-heading__badge"><span>${icon('sprout', 23)}</span><strong>Day ${String(daysSinceStart(state.profile.startedDate)).padStart(2, '0')}</strong><small>of your island story</small></div></section>
  <section class="hero card"><div class="hero__copy"><span class="badge">${icon('island', 16)} YOUR LITTLE WORLD</span><h2>Small steps.<br>A greener world.</h2><p>Make room for the things that make you feel good.</p>${button('Explore the world', 'go-world', 'arrow')}<button type="button" class="button button--secondary" data-action="go-island" style="margin-top:8px">${icon('island', 18)}<span>Decorate my island</span></button></div><div class="hero__art"><img src="${asset('./assets/island.svg')}" alt="A floating green island with a cozy cottage, trees and a pond" width="720" height="540" fetchpriority="high" /><span class="hero__label">${icon('leaf', 15)} ${escapeHtml(state.island.name)}</span></div></section>
  ${rewardCard(state)}
  <section class="stats-grid" aria-label="Your daily summary">${stat(`${summary.percentage}%`, 'Today complete', 'check', 'green')}${stat(currentStreak(state, date), 'Day streak', 'flame', 'peach')}${stat(active, 'Active habits', 'habits', 'blue')}</section>
  <section class="today-section">${sectionHeading('Today’s habits', `${summary.completed.length} of ${summary.total} scheduled habit${summary.total === 1 ? '' : 's'} completed.`, textLink('View all', 'go-habits'))}<div class="today-actions">${button('Add habit', 'add-habit', 'plus', 'secondary')}</div>${summary.total ? `<div class="card habit-list" aria-label="Today’s scheduled habits">${summary.pending.length ? `<h3 class="list-label">Pending <span>${summary.pending.length}</span></h3>${summary.pending.map(habit => habitRow(state, habit, false, date)).join('')}` : ''}${summary.completed.length ? `<h3 class="list-label ${summary.pending.length ? 'list-label--separated' : ''}">Completed <span>${summary.completed.length}</span></h3>${summary.completed.map(habit => habitRow(state, habit, false, date)).join('')}` : ''}</div>` : `<div class="card habit-list">${emptyState(active ? 'Nothing scheduled today' : 'Plant your first habit', active ? 'Enjoy a quiet day. Your next scheduled habit will appear here.' : 'Start small. Choose something you can do today.', 'sprout', !active ? button('Add a habit', 'add-habit', 'plus') : '')}</div>`}</section>
  ${recentRewardSection(state)}
  <section class="gentle-note"><span class="gentle-note__icon">${icon('sun', 25)}</span><div><strong>Slow growth is still growth.</strong><p>Missed a day? Your progress stays. There is no penalty.</p></div>${icon('sparkles', 23)}</section>`;
}
