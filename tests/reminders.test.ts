import test from 'node:test';
import assert from 'node:assert/strict';
import { createHabit, defaultState } from '../src/data/state';
import { scheduledReminderNotifications } from '../src/data/reminders';
import { addDays, localDate } from '../src/data/dates';

test('notifications stay off by default and do not schedule reminders until enabled',()=>{
 const state=defaultState();const habit=createHabit('Read');state.habits.push(habit);assert.deepEqual(scheduledReminderNotifications(state),[]);
});
test('daily habit uses the chosen local time and a repeating daily schedule',()=>{
 const state=defaultState();state.preferences.remindersEnabled=true;state.preferences.reminderTime='07:35';state.habits.push(createHabit('Read'));
 const [notification]=scheduledReminderNotifications(state);assert.equal(notification.title,'Read');assert.deepEqual(notification.schedule,{on:{hour:7,minute:35}});assert.equal(notification.channelId,'habit-reminders');
});
test('selected weekdays schedule only the matching local weekdays with Capacitor weekday mapping',()=>{
 const state=defaultState();state.preferences.remindersEnabled=true;state.preferences.reminderTime='08:10';state.habits.push(createHabit('Walk','leaf',{schedule:{type:'weekdays',days:[0,1,3]}}));
 const items=scheduledReminderNotifications(state);assert.equal(items.length,3);assert.deepEqual(items.map(x=>x.schedule?.on?.weekday),[1,2,4]);assert.deepEqual(items.map(x=>x.schedule?.on?.hour),[8,8,8]);assert.equal(new Set(items.map(x=>x.id)).size,3);
});
test('weekly target gets a once-per-week Monday planning reminder',()=>{
 const state=defaultState();state.preferences.remindersEnabled=true;state.habits.push(createHabit('Exercise','leaf',{schedule:{type:'weekly',times:3}}));
 const [item]=scheduledReminderNotifications(state);assert.equal(item.schedule?.on?.weekday,2);assert.match(item.body,/3 check-ins/);
});
test('one-time reminder schedules only on future local date and is removed after completion',()=>{
 const state=defaultState();state.preferences.remindersEnabled=true;const date=addDays(localDate(),2);const habit=createHabit('Appointment','leaf',{schedule:{type:'once',date}});state.habits.push(habit);
 const [item]=scheduledReminderNotifications(state);assert.ok(item.schedule?.at instanceof Date);assert.equal(item.schedule?.at?.getFullYear(),Number(date.slice(0,4)));assert.equal(item.schedule?.at?.getMonth()+1,Number(date.slice(5,7)));assert.equal(item.schedule?.at?.getDate(),Number(date.slice(8,10)));
 state.completions.push({id:'test',habitId:habit.id,date,completedAt:new Date().toISOString(),title:habit.title,icon:habit.icon,category:habit.category,customCategory:habit.customCategory,difficulty:habit.difficulty,xp:20});assert.deepEqual(scheduledReminderNotifications(state),[]);
});
test('archived habits and invalid reminder times never schedule',()=>{
 const state=defaultState();state.preferences.remindersEnabled=true;state.habits.push({...createHabit('Old'),status:'archived'});assert.deepEqual(scheduledReminderNotifications(state),[]);state.habits[0].status='active';state.preferences.reminderTime='25:61';assert.deepEqual(scheduledReminderNotifications(state),[]);
});
