import type { LocalNotificationSchema } from '@capacitor/local-notifications';
import type { AppState, Habit } from '../types';

function notificationId(key: string, used: Set<number>): number {
  let hash = 2166136261;
  for (const char of key) { hash ^= char.charCodeAt(0); hash = Math.imul(hash, 16777619); }
  let id = (hash >>> 0) % 1_900_000_000 + 100;
  while (used.has(id)) id = id >= 1_900_000_099 ? 100 : id + 1;
  used.add(id);
  return id;
}

/** Build only reminders matching each habit's active schedule. Local notifications remain on device. */
export function scheduledReminderNotifications(state: AppState, now = new Date()): LocalNotificationSchema[] {
  if (!state.preferences.remindersEnabled) return [];
  const [hour, minute] = (state.preferences.reminderTime ?? '20:00').split(':').map(Number);
  if (!Number.isInteger(hour) || hour < 0 || hour > 23 || !Number.isInteger(minute) || minute < 0 || minute > 59) return [];
  const ids = new Set<number>();
  const result: LocalNotificationSchema[] = [];
  const add = (habit: Habit, key: string, schedule: NonNullable<LocalNotificationSchema['schedule']>, body: string) => {
    result.push({ id: notificationId(`${habit.id}:${key}`, ids), title: habit.title, body, channelId: 'habit-reminders', schedule });
  };
  for (const habit of state.habits) {
    if (habit.status !== 'active') continue;
    if (habit.schedule.type === 'daily') {
      add(habit, 'daily', { on: { hour, minute } }, 'If you have not checked in yet, a small step is enough.');
    } else if (habit.schedule.type === 'weekdays') {
      for (const day of [...new Set(habit.schedule.days)]) {
        // Capacitor uses 1=Sunday through 7=Saturday; HabitIsland stores 0=Sunday through 6=Saturday.
        const weekday = day === 0 ? 1 : day + 1;
        add(habit, `weekday-${day}`, { on: { weekday, hour, minute } }, 'If you have not checked in yet, a small step is enough.');
      }
    } else if (habit.schedule.type === 'weekly') {
      // Flexible targets have no selected days: send one weekly planning nudge on Monday.
      add(habit, 'weekly-monday', { on: { weekday: 2, hour, minute } }, `Weekly target: ${habit.schedule.times} check-in${habit.schedule.times === 1 ? '' : 's'}. A small step is enough.`);
    } else if (habit.schedule.type === 'once') {
      const onceDate = habit.schedule.date;
      const completed = state.completions.some(record => record.habitId === habit.id && record.date === onceDate);
      const at = new Date(`${onceDate}T${state.preferences.reminderTime ?? '20:00'}:00`);
      if (!completed && Number.isFinite(at.getTime()) && at.getTime() > now.getTime() + 60_000) {
        add(habit, `once-${onceDate}`, { at }, 'Your one-time habit is scheduled for today.');
      }
    }
  }
  return result;
}
