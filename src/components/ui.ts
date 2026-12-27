import type { AppState, Habit } from '../types';
import { categoryLabel, hasCompletion, isBuiltinIcon, isScheduled, scheduleLabel, weeklyCount } from '../data/habits';
import { habitStreak } from '../data/state';
import { localDate } from '../data/dates';
import { icon } from './icons';

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]!));
}

export function button(label: string, action: string, iconName = '', variant = 'primary', extra = ''): string {
  return `<button type="button" class="button button--${variant}" data-action="${action}" ${extra}>${iconName ? icon(iconName, 19) : ''}<span>${escapeHtml(label)}</span></button>`;
}

export function pageHeading(eyebrow: string, title: string, description: string, action = ''): string {
  return `<section class="page-heading"><div><p class="eyebrow">${escapeHtml(eyebrow)}</p><h1>${escapeHtml(title)}</h1><p class="muted">${escapeHtml(description)}</p></div>${action}</section>`;
}

export function stat(value: string | number, label: string, iconName: string, color = 'green'): string {
  return `<div class="stat"><span class="stat__icon color--${color}">${icon(iconName, 21)}</span><div><strong>${escapeHtml(String(value))}</strong><span>${escapeHtml(label)}</span></div></div>`;
}

export function emptyState(title: string, description: string, iconName = 'sprout', action = ''): string {
  return `<div class="empty"><span class="empty__icon">${icon(iconName, 29)}</span><h3>${escapeHtml(title)}</h3><p>${escapeHtml(description)}</p>${action}</div>`;
}

export function habitIcon(habit: Pick<Habit, 'icon'>, size = 23): string {
  return isBuiltinIcon(habit.icon) ? icon(habit.icon, size) : `<span class="habit-emoji" aria-hidden="true">${escapeHtml(habit.icon)}</span>`;
}

export function habitRow(state: AppState, habit: Habit, manage = false, today = localDate()): string {
  const done = hasCompletion(state, habit.id, today);
  const scheduled = isScheduled(habit, today, state);
  const archived = habit.status === 'archived';
  const canComplete = !archived && (scheduled || done);
  const streak = habitStreak(state, habit.id, today);
  const category = categoryLabel(habit);
  const weekly = habit.schedule.type === 'weekly' ? ` · ${weeklyCount(state, habit.id, today)}/${habit.schedule.times} this week` : '';
  const detail = archived ? 'Archived · history kept' : done ? 'Done for today' : scheduled ? 'Scheduled today' : 'Not scheduled today';
  return `<article class="habit-row ${done ? 'habit-row--done' : ''} ${archived ? 'habit-row--archived' : ''}" data-habit-id="${escapeHtml(habit.id)}"><span class="habit-icon ${isBuiltinIcon(habit.icon) ? `habit-icon--${habit.icon}` : 'habit-icon--emoji'}">${habitIcon(habit)}</span><div class="habit-row__content"><h3>${escapeHtml(habit.title)}</h3><p>${escapeHtml(category)} <span aria-hidden="true">·</span> ${escapeHtml(habit.difficulty)} <span aria-hidden="true">·</span> ${escapeHtml(scheduleLabel(habit.schedule))}${weekly}</p><p>${escapeHtml(detail)} <span aria-hidden="true">·</span> ${streak} day${streak === 1 ? '' : 's'} streak</p>${manage && habit.description ? `<p class="habit-description" title="${escapeHtml(habit.description)}">${escapeHtml(habit.description)}</p>` : ''}${manage && !archived ? `<button type="button" class="habit-inline-action" data-action="archive-habit" data-id="${escapeHtml(habit.id)}" aria-label="Archive ${escapeHtml(habit.title)}">Archive</button>` : ''}</div>${manage ? `<div class="habit-tools"><button type="button" class="icon-button habit-edit" data-action="edit-habit" data-id="${escapeHtml(habit.id)}" aria-label="Edit ${escapeHtml(habit.title)}" title="Edit habit">${icon('edit', 19)}</button><button type="button" class="icon-button habit-history" data-action="habit-history" data-id="${escapeHtml(habit.id)}" aria-label="History for ${escapeHtml(habit.title)}" title="Completion history">${icon('calendar', 19)}</button></div>` : ''}${archived ? `<button type="button" class="icon-button habit-restore" data-action="restore-habit" data-id="${escapeHtml(habit.id)}" aria-label="Restore ${escapeHtml(habit.title)}" title="Restore habit">${icon('reset', 21)}</button>` : `<button type="button" class="check-button ${done ? 'is-done' : ''}" data-action="toggle-habit" data-id="${escapeHtml(habit.id)}" data-focus="habit-${escapeHtml(habit.id)}" aria-pressed="${done}" aria-label="${done ? 'Undo' : 'Complete'} ${escapeHtml(habit.title)}" title="${done ? 'Undo today' : scheduled ? 'Complete today' : 'Not scheduled today'}" ${canComplete ? '' : 'disabled'}>${done ? icon('check', 21) : icon('plus', 21)}</button>`}</article>`;
}

export function sectionHeading(title: string, subtitle = '', action = ''): string {
  return `<div class="section-heading"><div><h2>${escapeHtml(title)}</h2>${subtitle ? `<p>${escapeHtml(subtitle)}</p>` : ''}</div>${action}</div>`;
}

export function textLink(label: string, action: string, extra = ''): string {
  return `<button type="button" class="text-link" data-action="${action}" ${extra}>${escapeHtml(label)}${icon('arrow', 17)}</button>`;
}

export function asset(path: string): string {
  return typeof document === 'undefined' ? path.replace(/^\.\//, '/') : new URL(path, document.baseURI).href;
}
