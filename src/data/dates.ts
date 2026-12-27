export function localDate(date = new Date()): string {
  const y = String(date.getFullYear()).padStart(4, '0');
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseDate(value: string): Date {
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(0);
  date.setFullYear(year, month - 1, day);
  date.setHours(12, 0, 0, 0);
  return date;
}

export function validDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || Number(value.slice(0, 4)) < 1) return false;
  const parsed = parseDate(value);
  return !Number.isNaN(parsed.getTime()) && localDate(parsed) === value;
}

export function addDays(value: string, amount: number): string {
  const date = parseDate(value); date.setDate(date.getDate() + amount); return localDate(date);
}

export function weekStart(value = localDate()): string { const day = parseDate(value).getDay(); return addDays(value, -((day + 6) % 7)); }
export function weekEnd(value = localDate()): string { return addDays(weekStart(value), 6); }
export function weekDays(end = localDate()): string[] { return Array.from({ length: 7 }, (_, index) => addDays(end, index - 6)); }
export function formatDate(value: string, options: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' }): string { return new Intl.DateTimeFormat('en', options).format(parseDate(value)); }
export function dayLabel(value: string): string { return formatDate(value, { weekday: 'short' }).slice(0, 1); }

export function daysSinceStart(startedAt: string, today = localDate()): number {
  const start = validDate(startedAt) ? startedAt : localDate(new Date(startedAt));
  const utc = (value: string) => { const [year, month, day] = value.split('-').map(Number); const date = new Date(0); date.setUTCFullYear(year, month - 1, day); date.setUTCHours(0, 0, 0, 0); return date.getTime(); };
  const days = Math.round((utc(today) - utc(start)) / 86400000);
  return Math.max(1, days + 1);
}

export function greeting(date = new Date()): string { const hour = date.getHours(); if (hour < 12) return 'Good morning'; if (hour < 17) return 'Good afternoon'; return 'Good evening'; }

export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export function monthCursor(value = localDate()): string { return validDate(value) ? value.slice(0, 7) : localDate().slice(0, 7); }
export function validMonth(value: unknown): value is string { return typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value) && Number(value.slice(0, 4)) >= 1; }
export function moveMonth(value: string, amount: number): string {
  if (!validMonth(value)) return monthCursor();
  const [year, month] = value.split('-').map(Number);
  const target = new Date(0); target.setFullYear(year, month - 1 + amount, 1); target.setHours(12, 0, 0, 0);
  const result = localDate(target).slice(0, 7);
  return validMonth(result) ? result : value;
}
export function monthDays(value: string): string[] {
  const cursor = validMonth(value) ? value : monthCursor();
  const start = `${cursor}-01`;
  const offset = (parseDate(start).getDay() + 6) % 7;
  return Array.from({ length: 42 }, (_, index) => addDays(start, index - offset));
}
export function monthLabel(value: string): string { return validMonth(value) ? `${MONTH_NAMES[Number(value.slice(5)) - 1]} ${value.slice(0, 4)}` : ''; }
