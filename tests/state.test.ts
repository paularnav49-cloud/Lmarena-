import test from 'node:test';
import assert from 'node:assert/strict';
import { createHabit, currentStreak, defaultState, habitStreak, longestStreak, sanitizeState, totalCheckIns, completedToday, STORAGE_KEY, HISTORY_KEY } from '../src/data/state';
import { addDays, daysSinceStart, localDate, parseDate, validDate, weekDays, weekStart, weekEnd } from '../src/data/dates';
import { archiveHabit, categoryLabel, completeHabit, completionDates, defaultDraft, deleteHabit, hasCompletion, historyRecords, isScheduled, restoreHabit, scheduleLabel, todayHabits, todaySummary, undoCompletion, validateHabitDraft, weeklyCount } from '../src/data/habits';
import { clearState, loadState, saveState } from '../src/data/storage';
import { routeFromHash } from '../src/app/router';
import { escapeHtml } from '../src/components/ui';
import type { Habit, StorageLike } from '../src/types';

class MemoryStorage implements StorageLike {
  data = new Map<string, string>();
  getItem(key: string) { return this.data.get(key) ?? null; }
  setItem(key: string, value: string) { this.data.set(key, value); }
  removeItem(key: string) { this.data.delete(key); }
}
const now = new Date('2026-12-16T12:00:00Z');
const date = '2026-12-16';
function habit(title = 'Read', fields: Partial<Habit> = {}) { return createHabit(title, 'book', { createdDate: '2026-01-01', createdAt: '2026-01-01T12:00:00Z', ...fields }); }
function stateWith(...habits: Habit[]) { const state = defaultState(); state.habits = habits; return state; }
function check(state: ReturnType<typeof defaultState>, id: string, day = date) { return completeHabit(state, id, day, now); }

test('new state is local, versioned and empty', () => {
  const state = defaultState(); assert.equal(state.version, 7); assert.equal(state.profile.onboarded, false); assert.equal(state.island.name, 'Evergreen Isle'); assert.deepEqual(state.habits, []); assert.deepEqual(state.completions, []); assert.ok(validDate(state.profile.startedDate));
});

test('habit creation trims names, supports fields and uses unique IDs', () => {
  const first = habit('  Read  10 minutes  '); const second = habit('  Read  10 minutes  ');
  assert.equal(first.title, 'Read 10 minutes'); assert.equal(first.icon, 'book'); assert.equal(first.category, 'Personal'); assert.equal(first.difficulty, 'Normal'); assert.deepEqual(first.schedule, { type: 'daily' }); assert.equal(first.status, 'active'); assert.notEqual(first.id, second.id); assert.ok(validDate(first.createdDate)); assert.equal('completedDates' in first, false);
});

test('daily check-in is once per date and can be undone', () => {
  const item = habit(); const initial = stateWith(item); const done = check(initial, item.id);
  assert.deepEqual(completionDates(done, item.id), [date]); assert.equal(done.completions[0].id, `${item.id}:${date}`); assert.equal(done.completions[0].title, 'Read'); assert.deepEqual(initial.completions, []); assert.equal(check(done, item.id), done); assert.deepEqual(undoCompletion(done, item.id, date).completions, []); assert.equal(undoCompletion(done, item.id, '2026-12-15'), done);
});

test('selected weekdays use local weekday values, including Sunday', () => {
  const item = habit('Weekdays', { schedule: { type: 'weekdays', days: [1, 3, 0] } });
  assert.equal(isScheduled(item, '2026-12-14'), true); assert.equal(isScheduled(item, '2026-12-16'), true); assert.equal(isScheduled(item, '2026-12-20'), true); assert.equal(isScheduled(item, '2026-12-15'), false); assert.equal(scheduleLabel(item.schedule), 'Mon · Wed · Sun');
  const state = stateWith(item); assert.equal(check(state, item.id, '2026-12-15'), state);
});

test('weekly target is flexible, capped per Monday–Sunday week and resets', () => {
  const item = habit('Weekly', { schedule: { type: 'weekly', times: 2 } }); let state = stateWith(item);
  assert.equal(isScheduled(item, '2026-12-14', state), true); state = check(state, item.id, '2026-12-14'); state = check(state, item.id, '2026-12-15');
  assert.equal(weeklyCount(state, item.id, '2026-12-16'), 2); assert.equal(isScheduled(item, '2026-12-16', state), false); assert.equal(check(state, item.id, '2026-12-16'), state); assert.equal(isScheduled(item, '2026-12-21', state), true); assert.equal(weeklyCount(state, item.id, '2026-12-21'), 0);
  state = undoCompletion(state, item.id, '2026-12-14'); assert.equal(isScheduled(item, '2026-12-16', state), true); assert.equal(scheduleLabel(item.schedule), '2× per week');
});

test('today list and percentage use scheduled active habits only', () => {
  const daily = habit('Daily'); const selected = habit('Selected', { schedule: { type: 'weekdays', days: [1] } }); const archived = habit('Archived', { status: 'archived' }); const future = habit('Future', { createdDate: '2099-01-01' }); let state = stateWith(daily, selected, archived, future);
  assert.deepEqual(todayHabits(state, date).map(item => item.id), [daily.id]); assert.equal(todaySummary(state, date).percentage, 0); state = check(state, daily.id); assert.equal(todaySummary(state, date).percentage, 100); assert.equal(todaySummary(state, date).pending.length, 0); assert.equal(todaySummary(state, date).completed.length, 1); assert.equal(todaySummary(stateWith(selected), date).percentage, 0);
});

test('archiving and restoring preserve history, deletion removes only that habit history', () => {
  const a = habit('A'); const b = habit('B'); let state = check(stateWith(a, b), a.id); state = check(state, b.id); const records = state.completions;
  state = archiveHabit(state, a.id, now); assert.equal(state.habits[0].status, 'archived'); assert.equal(state.completions, records); assert.equal(isScheduled(state.habits[0], date, state), false); assert.equal(check(state, a.id), state); assert.equal(todayHabits(state, date).length, 1);
  state = restoreHabit(state, a.id); assert.equal(state.habits[0].status, 'active'); assert.equal(state.habits[0].archivedAt, undefined); assert.deepEqual(state.completions, records); assert.equal(hasCompletion(state, a.id, date), true);
  state = deleteHabit(state, a.id); assert.equal(state.habits.length, 1); assert.equal(state.completions.length, 1); assert.equal(state.completions[0].habitId, b.id);
});

test('editing schedule, category and difficulty keeps creation and history', () => {
  const item = habit('A'); let state = check(stateWith(item), item.id); state = { ...state, habits: state.habits.map(value => ({ ...value, title: 'Renamed', category: 'Custom', customCategory: 'Art', difficulty: 'Challenging', schedule: { type: 'weekdays', days: [1] } })) };
  assert.equal(state.habits[0].createdDate, item.createdDate); assert.equal(state.habits[0].createdAt, item.createdAt); assert.equal(categoryLabel(state.habits[0]), 'Art'); assert.equal(state.habits[0].difficulty, 'Challenging'); assert.equal(state.completions[0].title, 'A'); assert.equal(hasCompletion(state, item.id, date), true); assert.equal(todayHabits(state, date).length, 0);
});

test('streaks use real dates, overlap and do not remove missed-day history', () => {
  const a = habit('A'); const b = habit('B'); let state = stateWith(a, b); for (const day of ['2026-12-13', '2026-12-14', '2026-12-15']) state = check(state, a.id, day); for (const day of ['2026-12-14', '2026-12-15']) state = check(state, b.id, day);
  assert.equal(currentStreak(state, date), 3); assert.equal(habitStreak(state, a.id, date), 3); assert.equal(longestStreak(state), 3); assert.equal(currentStreak(state, '2026-12-17'), 0); assert.equal(totalCheckIns(state), 5); assert.equal(completedToday(state, '2026-12-15'), 2); assert.equal(completionDates(state, a.id).length, 3);
});

test('longest streak handles gaps and overlapping habit dates', () => {
  const a = habit('A'); const b = habit('B'); let state = stateWith(a, b); for (const day of ['2026-12-01', '2026-12-02', '2026-12-04']) state = check(state, a.id, day); for (const day of ['2026-12-02', '2026-12-03', '2026-12-04']) state = check(state, b.id, day); assert.equal(longestStreak(state), 4); assert.equal(totalCheckIns(state), 6);
});

test('date helpers are local and cross month and year boundaries', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01'); assert.equal(addDays('2026-03-01', -1), '2026-02-28'); assert.equal(localDate(parseDate(date)), date); assert.equal(validDate('2026-02-30'), false); assert.equal(validDate('2024-02-29'), true); assert.deepEqual(weekDays(date), ['2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14', '2026-12-15', '2026-12-16']); assert.equal(weekStart('2026-12-20'), '2026-12-14'); assert.equal(weekEnd('2026-12-20'), '2026-12-20'); assert.equal(daysSinceStart('2026-12-16T00:00:00', date), 1); assert.equal(daysSinceStart('2026-12-15', date), 2);
});

test('storage persists habits and history separately and survives restart', () => {
  const storage = new MemoryStorage(); const item = habit(); let state = check(stateWith(item), item.id); state.profile.name = 'Ari'; state.preferences.motion = 'reduced'; state.island.name = 'Ari Isle'; assert.equal(saveState(state, storage), true);
  const primary = JSON.parse(storage.getItem(STORAGE_KEY)!); const history = JSON.parse(storage.getItem(HISTORY_KEY)!); assert.equal('completions' in primary, false); assert.equal('completedDates' in primary.habits[0], false); assert.equal(history.completions.length, 1); const loaded = loadState(storage); assert.equal(loaded.state.profile.name, 'Ari'); assert.equal(loaded.state.island.name, 'Ari Isle'); assert.equal(loaded.state.preferences.motion, 'reduced'); assert.deepEqual(loaded.state.completions, state.completions); assert.equal(clearState(storage), true); assert.equal(loadState(storage).state.habits.length, 0); assert.equal(storage.getItem(HISTORY_KEY), null);
});

test('Batch 1 data migrates, preserves dates/settings and backs up raw data', () => {
  const storage = new MemoryStorage(); const legacy = { version: 1, profile: { name: 'Ari', onboarded: true, startedAt: '2026-01-01T10:00:00Z' }, island: { name: 'Ari Isle' }, preferences: { motion: 'reduced' }, habits: [{ id: 'old', title: 'Read', icon: 'book', createdAt: '2026-01-01T10:00:00Z', completedDates: ['2026-12-14', '2026-12-15', '2026-12-15', 'invalid'] }] }; storage.setItem(STORAGE_KEY, JSON.stringify(legacy));
  const loaded = loadState(storage); assert.equal(loaded.migrated, true); assert.equal(loaded.state.version, 7); assert.equal(loaded.state.profile.name, 'Ari'); assert.equal(loaded.state.profile.onboarded, true); assert.equal(loaded.state.preferences.motion, 'reduced'); assert.equal(loaded.state.island.name, 'Ari Isle'); assert.equal(loaded.state.habits[0].id, 'old'); assert.equal(loaded.state.habits[0].status, 'active'); assert.deepEqual(loaded.state.habits[0].schedule, { type: 'daily' }); assert.deepEqual(completionDates(loaded.state, 'old'), ['2026-12-14', '2026-12-15']); assert.equal(storage.getItem(`${STORAGE_KEY}:v1-backup`), JSON.stringify(legacy)); assert.equal(JSON.parse(storage.getItem(HISTORY_KEY)!).completions.length, 2); assert.equal(loadState(storage).migrated, false);
});

test('invalid and future-version data does not crash and recovery is preserved', () => {
  const storage = new MemoryStorage(); storage.setItem(STORAGE_KEY, '{broken'); const result = loadState(storage); assert.equal(result.recovered, true); assert.equal(result.state.version, 7); assert.equal(storage.getItem(`${STORAGE_KEY}:recovery`), '{broken'); assert.equal(sanitizeState({ version: 99 }), null);
});

test('sanitization removes invalid dates and duplicate IDs and records', () => {
  const item = habit(); const state = stateWith(item, { ...item, title: 'Duplicate' }); state.completions = [ { id: 'x', habitId: item.id, date, completedAt: now.toISOString(), title: 'Read', icon: 'book', category: 'Learning', customCategory: '', difficulty: 'Normal', xp: 0 }, { id: 'y', habitId: item.id, date, completedAt: now.toISOString(), title: 'Read', icon: 'book', category: 'Learning', customCategory: '', difficulty: 'Normal', xp: 0 }, { id: 'z', habitId: item.id, date: 'invalid', completedAt: now.toISOString(), title: 'Read', icon: 'book', category: 'Learning', customCategory: '', difficulty: 'Normal', xp: 0 } ]; const clean = sanitizeState(state)!; assert.equal(clean.habits.length, 1); assert.equal(clean.completions.length, 1); assert.equal(clean.completions[0].id, `${item.id}:${date}`);
});

test('storage failures are graceful and rollback preserves previous data', () => {
  const storage = new MemoryStorage(); const item = habit(); const state = stateWith(item); assert.equal(saveState(state, storage), true); const old = storage.getItem(STORAGE_KEY); const original = storage.setItem.bind(storage); storage.setItem = (key, value) => { if (key === HISTORY_KEY) throw new Error('quota'); original(key, value); }; assert.equal(saveState(check(state, item.id), storage), false); assert.equal(storage.getItem(STORAGE_KEY), old); assert.equal(loadState(storage).state.completions.length, 0);
});

test('validation covers required name, custom category, emoji and schedules', () => {
  const draft = defaultDraft(); assert.ok(validateHabitDraft(draft).title); assert.deepEqual(validateHabitDraft({ ...draft, title: 'Read' }), {}); assert.deepEqual(validateHabitDraft({ ...draft, title: 'Read', category: 'Custom' }), {}); assert.ok(validateHabitDraft({ ...draft, title: 'Read', category: 'Custom', customCategory: 'x'.repeat(31) }).customCategory); assert.deepEqual(validateHabitDraft({ ...draft, title: 'Read', category: 'Personal', customCategory: 'x'.repeat(31) }), {}); assert.ok(validateHabitDraft({ ...draft, title: 'Read', schedule: { type: 'weekdays', days: [] } }).weekdays); assert.ok(validateHabitDraft({ ...draft, title: 'Read', schedule: { type: 'weekly', times: 8 } }).weeklyTarget); assert.ok(validateHabitDraft({ ...draft, title: 'Read', icon: 'text' }).icon); assert.deepEqual(validateHabitDraft({ ...draft, title: 'Read', icon: '🌱' }), {});
});

test('history is ordered, filterable and retains original metadata', () => {
  const a = habit('A'); const b = habit('B'); let state = check(stateWith(a, b), a.id, '2026-12-14'); state = check(state, b.id, '2026-12-15'); state = check(state, a.id, '2026-12-16'); assert.deepEqual(historyRecords(state).map(record => record.date), ['2026-12-16', '2026-12-15', '2026-12-14']); assert.equal(historyRecords(state, a.id).length, 2); assert.equal(historyRecords(state, b.id)[0].title, 'B');
});

test('routing recognizes all screens and safely defaults unknown hashes', () => { assert.equal(routeFromHash('#island'), 'island'); assert.equal(routeFromHash('#/settings'), 'settings'); for (const route of ['home', 'island', 'habits', 'shop', 'progress', 'settings']) assert.equal(routeFromHash(`#${route}`), route); assert.equal(routeFromHash('#unknown'), 'home'); assert.equal(routeFromHash(''), 'home'); });

test('user text is escaped before rendering', () => { assert.equal(escapeHtml('<script>"&\''), '&lt;script&gt;&quot;&amp;&#39;'); });

test('saved local dates stay stable when timezone changes', () => {
  const previous = process.env.TZ;
  try {
    process.env.TZ = 'UTC'; const instant = new Date('2026-12-16T18:30:00Z'); assert.equal(localDate(instant), '2026-12-16');
    process.env.TZ = 'Asia/Kolkata'; assert.equal(localDate(instant), '2026-12-17');
    const storage = new MemoryStorage(); const item = habit('Timezone', { createdDate: '2026-12-16' }); let state = stateWith(item); state.profile.startedDate = '2026-12-16'; state = check(state, item.id, '2026-12-16'); assert.equal(saveState(state, storage), true);
    process.env.TZ = 'America/Los_Angeles'; const loaded = loadState(storage).state; assert.equal(loaded.habits[0].createdDate, '2026-12-16'); assert.equal(loaded.profile.startedDate, '2026-12-16'); assert.deepEqual(completionDates(loaded, item.id), ['2026-12-16']); assert.equal(localDate(parseDate('2026-12-16')), '2026-12-16');
  } finally { if (previous === undefined) delete process.env.TZ; else process.env.TZ = previous; }
});

test('blocked storage and orphan history are handled without crashing', () => {
  const storage = new MemoryStorage(); storage.getItem = () => { throw new Error('blocked'); }; assert.equal(loadState(storage).persistent, false); assert.equal(loadState(storage).state.habits.length, 0); assert.equal(saveState(defaultState(), storage), false);
  const orphan = new MemoryStorage(); orphan.setItem(HISTORY_KEY, '{"version":1,"completions":[]}'); const result = loadState(orphan); assert.equal(result.recovered, true); assert.equal(orphan.getItem(`${HISTORY_KEY}:recovery`), '{"version":1,"completions":[]}');
});

test('emoji validation accepts flags and keycaps and rejects plain text', () => {
  const draft = { ...defaultDraft(), title: 'Emoji' }; assert.deepEqual(validateHabitDraft({ ...draft, icon: '🇮🇳' }), {}); assert.deepEqual(validateHabitDraft({ ...draft, icon: '1️⃣' }), {}); assert.ok(validateHabitDraft({ ...draft, icon: 'plain text' }).icon);
});
