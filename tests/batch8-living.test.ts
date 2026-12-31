import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultState, sanitizeState } from '../src/data/state';
import { buyPet, togglePet, upgradeIsland, claimAchievement, claimMission, missionSet, missionProgress, availableAchievements } from '../src/data/living';
import { localDate } from '../src/data/dates';

test('Batch8 pet adoption charges once and persists owned companion with island placement',()=>{let s=defaultState();s.rewards.coins=2000;s=buyPet(s,'dog');assert.equal(s.rewards.coins,1800);assert.deepEqual(s.pets.owned,['dog']);const paid=s;s=buyPet(s,'dog');assert.equal(s,paid);s=togglePet(s,'dog');assert.equal(s.pets.placements.starter.length,1);s=togglePet(s,'dog');assert.equal(s.pets.placements.starter.length,0)});
test('Batch8 island upgrades have centralized costs, five-level cap and capacity progression',()=>{let s=defaultState();s.rewards.coins=20000;s=upgradeIsland(s);assert.equal(s.world.upgrades.starter,2);assert.equal(s.rewards.coins,19500);for(let i=0;i<5;i++)s=upgradeIsland(s);assert.equal(s.world.upgrades.starter,5);assert.equal(upgradeIsland(s),s)});
test('Batch13 the world is forced to permanent daylight even when an old save says night or rain',()=>{
  const saved=defaultState();
  const legacy={...saved,world:{...saved.world,weather:'rain',dayNightAuto:true,phase:'night'}};
  const loaded=sanitizeState(legacy);
  assert.equal(loaded.world.weather,'sunshine');
  assert.equal(loaded.world.dayNightAuto,false);
  assert.equal(loaded.world.phase,'day');
  assert.equal(defaultState().world.weather,'sunshine');
  assert.equal(defaultState().world.phase,'day');
});
test('Batch8 achievement rewards require earned conditions and cannot be claimed twice',()=>{let s=defaultState();assert.equal(claimAchievement(s,'habits-10'),s);s={...s,completions:Array.from({length:10},(_,i)=>({id:`c${i}`,habitId:`h${i}`,date:localDate(),completedAt:new Date().toISOString(),title:'Habit',icon:'leaf',category:'Personal' as const,customCategory:'',difficulty:'Normal' as const,xp:10}))};const claimed=claimAchievement(s,'habits-10');assert.equal(claimed.rewards.coins,s.rewards.coins+100);assert.equal(claimAchievement(claimed,'habits-10'),claimed);assert.equal(availableAchievements(claimed).find(a=>a.id==='habits-10')?.claimed,true)});
test('Batch8 daily missions derive local-date progress and claim exactly once',()=>{let s=defaultState();const missions=missionSet();const target=missions.find(m=>m.kind==='habits')!;s={...s,completions:[{id:'c',habitId:'h',date:localDate(),completedAt:new Date().toISOString(),title:'H',icon:'leaf',category:'Personal',customCategory:'',difficulty:'Normal',xp:10}]};assert.equal(missionProgress(s,'habits'),1);if(target.target===1){s=claimMission(s,target.id);assert.ok(s.missions.claimed.includes(target.id));assert.equal(claimMission(s,target.id),s)}});
test('Batch8 schema-v5 backup migrates old state and sanitizes pets, upgrades, weather and claims',()=>{const old=defaultState();const v5={...old,version:5 as const};delete (v5 as Partial<typeof v5>).pets;delete (v5 as Partial<typeof v5>).world;delete (v5 as Partial<typeof v5>).achievements;delete (v5 as Partial<typeof v5>).missions;const migrated=sanitizeState(v5);assert.ok(migrated);assert.equal(migrated.version,7);assert.deepEqual(migrated.pets.owned,[]);assert.equal(migrated.world.upgrades.starter,1);assert.deepEqual(migrated.achievements.claimed,[]);assert.equal(migrated.missions.date,localDate())});
