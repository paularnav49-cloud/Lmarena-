import type { AppState, BuiltinHabitIcon, Completion, Habit, HabitCategory, HabitDifficulty, HabitDraft, HabitSchedule, Weekday } from '../types';
import { localDate, parseDate, validDate, weekEnd, weekStart } from './dates';
import { completionId } from './ids';
import { awardCompletion, reverseCompletion, xpForDifficulty } from './rewards';

export const MAX_ACTIVE_HABITS = 20;
export const habitIcons: BuiltinHabitIcon[] = ['water', 'book', 'walk', 'leaf', 'sun', 'heart'];
export const categories: HabitCategory[] = ['Learning', 'Health', 'Personal', 'Productivity', 'Lifestyle', 'Custom'];
export const difficulties: HabitDifficulty[] = ['Easy', 'Normal', 'Challenging'];
export const weekdays: { value: Weekday; short: string; full: string }[] = [
  { value: 1, short: 'Mon', full: 'Monday' }, { value: 2, short: 'Tue', full: 'Tuesday' },
  { value: 3, short: 'Wed', full: 'Wednesday' }, { value: 4, short: 'Thu', full: 'Thursday' },
  { value: 5, short: 'Fri', full: 'Friday' }, { value: 6, short: 'Sat', full: 'Saturday' },
  { value: 0, short: 'Sun', full: 'Sunday' }
];

export function isBuiltinIcon(value: string): value is BuiltinHabitIcon { return habitIcons.includes(value as BuiltinHabitIcon); }
export function validEmoji(value: string): boolean {
  return !!value && Array.from(value).length <= 12 && /(?:[\p{Extended_Pictographic}\p{Regional_Indicator}]|[0-9#*]\uFE0F?\u20E3)/u.test(value) && /^[\p{Extended_Pictographic}\p{Emoji_Presentation}\p{Emoji_Modifier}\p{Regional_Indicator}\p{M}\u200d\uFE0F\u20E3#*0-9\s]+$/u.test(value);
}
export function defaultDraft(): HabitDraft {
  return { title: '', icon: 'leaf', category: 'Personal', customCategory: '', description: '', difficulty: 'Normal', schedule: { type: 'daily' } };
}
export function normalizeTitle(value: string): string { return value.trim().replace(/\s+/g, ' '); }
export function titleKey(value: string): string { return normalizeTitle(value).toLocaleLowerCase('en'); }
export function activeHabitCount(habits: Habit[]): number { return habits.filter(habit => habit.status === 'active').length; }
export function oneTimeDate(schedule: HabitSchedule): string | undefined { return schedule.type === 'once' || schedule.type === 'one-time' ? schedule.date : undefined; }
export function normalizeSchedule(schedule: HabitSchedule): HabitSchedule {
  if (schedule.type === 'one-time') return { type: 'once', date: schedule.date };
  if (schedule.type === 'weekdays') return { type: 'weekdays', days: [...new Set(schedule.days)] };
  return schedule;
}

export function validateHabitDraft(draft: HabitDraft, habits: Habit[] = [], editingId = '', today = localDate()): Record<string, string> {
  const errors: Record<string, string> = {};
  const title = normalizeTitle(draft.title);
  const editing = habits.find(habit => habit.id === editingId);
  if (!title) errors.title = 'Give your habit a name.';
  else if (Array.from(title).length < 2) errors.title = 'Use at least 2 characters for the habit name.';
  else if (title.length > 60) errors.title = 'Keep the name to 60 characters or fewer.';
  else if (habits.some(habit => habit.id !== editingId && habit.status === 'active' && titleKey(habit.title) === titleKey(title))) errors.title = 'An active habit already uses this name. Choose a different name.';
  if (!editing && activeHabitCount(habits) >= MAX_ACTIVE_HABITS) errors.limit = 'You can have up to 20 active habits. Archive one to free a slot.';
  if (!categories.includes(draft.category)) errors.category = 'Choose a category.';
  if (draft.category === 'Custom' && draft.customCategory.trim().length > 30) errors.customCategory = 'Keep the custom category to 30 characters.';
  if (draft.description.length > 160) errors.description = 'Keep the description to 160 characters.';
  if (!difficulties.includes(draft.difficulty)) errors.difficulty = 'Choose a difficulty.';
  if (!draft.icon || (!isBuiltinIcon(draft.icon) && !validEmoji(draft.icon))) errors.icon = 'Choose an icon or enter one emoji.';
  if (draft.schedule.type === 'weekdays' && (!draft.schedule.days.length || draft.schedule.days.some(day => !Number.isInteger(day) || day < 0 || day > 6))) errors.weekdays = 'Choose at least one valid weekday.';
  if (draft.schedule.type === 'weekly' && (!Number.isInteger(draft.schedule.times) || draft.schedule.times < 1 || draft.schedule.times > 7)) errors.weeklyTarget = 'Choose between 1 and 7 times per week.';
  const once = oneTimeDate(draft.schedule);
  if (once !== undefined) {
    const unchanged = editing && oneTimeDate(editing.schedule) === once;
    if (!validDate(once)) errors.onceDate = 'Choose a valid calendar date.';
    else if (once <= today && !unchanged) errors.onceDate = 'Choose a future date, after today.';
  } else if (draft.schedule.type === 'once' || draft.schedule.type === 'one-time') errors.onceDate = 'Choose a future calendar date.';
  return errors;
}

export function restoreHabitError(state: AppState, habitId: string): string {
  const habit = state.habits.find(item => item.id === habitId);
  if (!habit) return 'Habit not found.';
  if (habit.status !== 'archived') return '';
  if (activeHabitCount(state.habits) >= MAX_ACTIVE_HABITS) return 'You already have 20 active habits. Archive one before restoring this habit.';
  if (state.habits.some(item => item.id !== habitId && item.status === 'active' && titleKey(item.title) === titleKey(habit.title))) return 'An active habit already uses this name. Rename it before restoring.';
  return '';
}

export function categoryLabel(habit: Pick<Habit, 'category' | 'customCategory'>): string { return habit.category === 'Custom' ? habit.customCategory || 'Custom' : habit.category; }
export function scheduleLabel(schedule: HabitSchedule): string {
  if (schedule.type === 'daily') return 'Every day';
  if (schedule.type === 'weekly') return `${schedule.times}× per week`;
  if (schedule.type === 'once' || schedule.type === 'one-time') return `One-time · ${schedule.date}`;
  return weekdays.filter(day => schedule.days.includes(day.value)).map(day => day.short).join(' · ');
}
export function hasCompletion(state: AppState, habitId: string, date = localDate()): boolean { return state.completions.some(record => record.habitId === habitId && record.date === date); }
export function completionDates(state: AppState, habitId: string): string[] { return [...new Set(state.completions.filter(record => record.habitId === habitId).map(record => record.date))].sort(); }
export function weeklyCount(state: AppState, habitId: string, date = localDate()): number {
  const start = weekStart(date); const end = weekEnd(date);
  return new Set(state.completions.filter(record => record.habitId === habitId && record.date >= start && record.date <= end).map(record => record.date)).size;
}
export function isScheduled(habit: Habit, date = localDate(), state?: AppState): boolean {
  if (habit.status !== 'active' || !validDate(date) || date < habit.createdDate) return false;
  if (habit.schedule.type === 'daily') return true;
  if (habit.schedule.type === 'weekdays') return habit.schedule.days.includes(parseDate(date).getDay() as Weekday);
  if (habit.schedule.type === 'once' || habit.schedule.type === 'one-time') return habit.schedule.date === date;
  if (state && hasCompletion(state, habit.id, date)) return true;
  return !state || weeklyCount(state, habit.id, date) < habit.schedule.times;
}
export function todayHabits(state: AppState, date = localDate()): Habit[] { return state.habits.filter(habit => habit.status === 'active' && isScheduled(habit, date, state)); }
export function todaySummary(state: AppState, date = localDate()) {
  const scheduled = todayHabits(state, date);
  const completed = scheduled.filter(habit => hasCompletion(state, habit.id, date));
  const pending = scheduled.filter(habit => !hasCompletion(state, habit.id, date));
  return { scheduled, completed, pending, total: scheduled.length, percentage: scheduled.length ? Math.round(completed.length / scheduled.length * 100) : 0 };
}
export function completeHabit(state: AppState, habitId: string, date = localDate(), now = new Date()): AppState {
  const habit = state.habits.find(item => item.id === habitId);
  if (!habit || habit.status !== 'active' || !validDate(date) || date > localDate(now) || date < habit.createdDate || hasCompletion(state, habitId, date) || !isScheduled(habit, date, state)) return state;
  const record: Completion = { id: completionId(habitId, date), habitId, date, completedAt: now.toISOString(), title: habit.title, icon: habit.icon, category: habit.category, customCategory: habit.customCategory, difficulty: habit.difficulty, xp: xpForDifficulty(habit.difficulty, state.rewards.config) };
  const next = { ...state, completions: [...state.completions, record] };
  const summary = todaySummary(next, date);
  const rewards = awardCompletion(state.rewards, record, now, summary.total > 0 && summary.pending.length === 0);
  if (rewards === state.rewards) return state;
  return { ...next, rewards };
}
export function undoCompletion(state: AppState, habitId: string, date = localDate(), now = new Date()): AppState {
  const record = state.completions.find(item => item.habitId === habitId && item.date === date);
  if (!record) return state;
  return { ...state, completions: state.completions.filter(item => !(item.habitId === habitId && item.date === date)), rewards: reverseCompletion(state.rewards, record, now) };
}
export function archiveHabit(state: AppState, habitId: string, now = new Date()): AppState {
  const habit = state.habits.find(item => item.id === habitId);
  if (!habit || habit.status === 'archived') return state;
  return { ...state, habits: state.habits.map(item => item.id === habitId ? { ...item, status: 'archived', archivedAt: now.toISOString() } : item) };
}
export function restoreHabit(state: AppState, habitId: string): AppState {
  const habit = state.habits.find(item => item.id === habitId);
  if (!habit || habit.status !== 'archived' || restoreHabitError(state, habitId)) return state;
  return { ...state, habits: state.habits.map(item => item.id === habitId ? { ...item, status: 'active', archivedAt: undefined } : item) };
}
export function deleteHabit(state: AppState, habitId: string, now = new Date()): AppState {
  if (!state.habits.some(habit => habit.id === habitId)) return state;
  const rewards = state.completions.filter(record => record.habitId === habitId).reduce((value, record) => reverseCompletion(value, record, now, 'deletion'), state.rewards);
  return { ...state, habits: state.habits.filter(habit => habit.id !== habitId), completions: state.completions.filter(record => record.habitId !== habitId), rewards };
}
export function historyRecords(state: AppState, habitId = 'all'): Completion[] { return state.completions.filter(record => habitId === 'all' || record.habitId === habitId).sort((a, b) => b.date.localeCompare(a.date) || b.completedAt.localeCompare(a.completedAt)); }
