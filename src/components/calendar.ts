import { formatDate, localDate, MONTH_NAMES, monthDays, monthLabel, moveMonth, validDate, validMonth } from '../data/dates';
import { icon } from './icons';
import { escapeHtml } from './ui';

export function calendarMarkup(cursor: string, selected = '', today = localDate()): string {
  const month = validMonth(cursor) ? cursor : today.slice(0, 7);
  const year = Number(month.slice(0, 4));
  const monthNumber = Number(month.slice(5));
  const dates = monthDays(month);
  const previous = moveMonth(month, -1); const next = moveMonth(month, 1);
  return `<div class="calendar" aria-label="One-time date calendar"><div class="calendar__top"><button type="button" class="icon-button" data-action="calendar-prev" aria-label="Previous month" ${previous === month ? 'disabled' : ''}>${icon('left', 20)}</button><div class="calendar__heading"><strong aria-live="polite">${escapeHtml(monthLabel(month))}</strong><span>Choose a future date</span></div><button type="button" class="icon-button" data-action="calendar-next" aria-label="Next month" ${next === month ? 'disabled' : ''}>${icon('chevron', 20)}</button></div><div class="calendar__jump"><label for="calendar-month">Month</label><select id="calendar-month" name="calendarMonth">${MONTH_NAMES.map((name, index) => `<option value="${index + 1}" ${index + 1 === monthNumber ? 'selected' : ''}>${name}</option>`).join('')}</select><label for="calendar-year">Year</label><input id="calendar-year" name="calendarYear" type="number" min="1" max="9999" step="1" value="${year}" inputmode="numeric" /><button type="button" class="text-link" data-action="calendar-today">Today</button></div><div class="calendar__week" aria-hidden="true">${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map(day => `<span>${day}</span>`).join('')}</div><div class="calendar__grid" role="group" aria-label="${escapeHtml(monthLabel(month))} dates">${dates.map(date => {
    const outside = date.slice(0, 7) !== month;
    const isToday = date === today;
    const isSelected = date === selected;
    const past = date < today;
    const valid = validDate(date);
    const label = valid ? formatDate(date, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }) : date;
    const state = [isToday ? 'Today' : '', isSelected ? 'Selected' : '', past ? 'Past' : 'Future'].filter(Boolean).join(', ');
    return `<button type="button" class="calendar__day ${outside ? 'is-outside' : ''} ${isToday ? 'is-today' : ''} ${isSelected ? 'is-selected' : ''} ${past ? 'is-past' : 'is-future'}" data-action="calendar-date" data-date="${escapeHtml(date)}" aria-label="${escapeHtml(`${label}${state ? ` · ${state}` : ''}`)}" aria-pressed="${isSelected}" ${isToday ? 'aria-current="date"' : ''} ${past || isToday || !valid ? 'disabled' : ''}>${Number(date.slice(-2))}</button>`;
  }).join('')}</div><div class="calendar__legend"><span><i class="legend-today"></i>Today</span><span><i class="legend-selected"></i>Selected</span><span><i class="legend-future"></i>Future</span><span><i class="legend-past"></i>Past</span></div></div>`;
}
