import type { AppState } from '../types';
import { localDate, validDate } from './dates';
import { shopItem } from './shop';
import { placementAt, reservedTile, validTile } from './island';

export const PETS = [
  { id:'dog', name:'Dog', emoji:'🐕', price:200, rarity:'Common', description:'A cheerful companion who loves a quiet stroll.' },
  { id:'cat', name:'Cat', emoji:'🐈', price:350, rarity:'Common', description:'A soft-pawed friend who finds the sunniest spot.' },
  { id:'rabbit', name:'Rabbit', emoji:'🐇', price:650, rarity:'Rare', description:'A gentle hopper with a fondness for gardens.' },
  { id:'fox', name:'Fox', emoji:'🦊', price:1200, rarity:'Rare', description:'A curious woodland visitor.' },
  { id:'panda', name:'Panda', emoji:'🐼', price:2400, rarity:'Epic', description:'A peaceful friend for a well-earned rest.' },
  { id:'turtle', name:'Turtle', emoji:'🐢', price:4000, rarity:'Epic', description:'A slow-and-steady island wanderer.' },
  { id:'baby-dragon', name:'Baby dragon', emoji:'🐉', price:8000, rarity:'Legendary', description:'A tiny mythical companion with a warm glow.' }
] as const;
export type PetId = typeof PETS[number]['id'];
export const petById = (id:string) => PETS.find(p=>p.id===id);
export function buyPet(s:AppState,id:string):AppState{const p=petById(id);if(!p||s.pets.owned.includes(id)||s.rewards.coins<p.price)return s;return {...s,rewards:{...s.rewards,coins:s.rewards.coins-p.price,nonLedgerSpend:(s.rewards.nonLedgerSpend??0)+p.price},pets:{...s.pets,owned:[...s.pets.owned,id]}}}
export function petPlacementError(s:AppState,id:string,x:number,y:number):string{if(!s.pets.owned.includes(id))return 'You do not own this companion.';if(!validTile(x,y))return 'Choose a point inside the island.';if(reservedTile(x,y,s.islands.activeId))return 'Choose an open tile away from the cottage and pond.';if(placementAt(s,x,y))return 'That spot is occupied by a decoration.';if((s.pets.placements[s.islands.activeId]??[]).some(p=>p.petId!==id&&p.x===x&&p.y===y))return 'Another companion is already at that spot.';return ''}
export function placePetAt(s:AppState,id:string,x:number,y:number):AppState{if(petPlacementError(s,id,x,y))return s;const list=s.pets.placements[s.islands.activeId]??[];const next=list.some(p=>p.petId===id)?list.map(p=>p.petId===id?{petId:id,x,y}:p):[...list,{petId:id,x,y}];return {...s,pets:{...s.pets,placements:{...s.pets.placements,[s.islands.activeId]:next}}}}
export function removePet(s:AppState,id:string):AppState{const list=s.pets.placements[s.islands.activeId]??[];if(!list.some(p=>p.petId===id))return s;return {...s,pets:{...s.pets,placements:{...s.pets.placements,[s.islands.activeId]:list.filter(p=>p.petId!==id)}}}}
export function togglePet(s:AppState,id:string):AppState{const existing=(s.pets.placements[s.islands.activeId]??[]).find(p=>p.petId===id);return existing?removePet(s,id):placePetAt(s,id,5,5)}
export function upgradeIsland(s:AppState):AppState{const id=s.islands.activeId,level=s.world.upgrades[id]??1,next=level+1,cost=upgradePrice(next);if(level>=5||s.rewards.coins<cost)return s;return {...s,rewards:{...s.rewards,coins:s.rewards.coins-cost,nonLedgerSpend:(s.rewards.nonLedgerSpend??0)+cost},world:{...s.world,upgrades:{...s.world.upgrades,[id]:next}}}}
/**
 * Batch 20 §11 — habit-driven island life.
 *
 * The island grows prettier the more habits you keep, and it never takes anything away: the level is
 * derived from *lifetime* completions (a monotonic counter), so a missed day cannot shrink the world.
 * Nothing is written to the save for this — the number is a pure function of existing state, so old
 * saves show their real growth the moment they load and no migration is needed.
 */
export const VITALITY_MAX = 6;

/** 0..6. 3 completions unlock the first wildflower, 240 unlock the full meadow. */
export function islandVitality(s: AppState): number {
  const completions = s.completions.length;
  if (completions <= 0) return 0;
  const level = Math.floor(Math.sqrt(completions) / 1.35);
  return Math.max(0, Math.min(VITALITY_MAX, level));
}

export interface IslandLife {
  /** Wildflowers scattered on the grass. */
  flowers: number;
  /** Butterflies drifting over the meadow. */
  butterflies: number;
  /** Extra shrubs at the island edge. */
  shrubs: number;
  /** Whether the far shore gets its blossom arch. */
  arch: boolean;
  level: number;
}

export function islandLife(s: AppState): IslandLife {
  const level = islandVitality(s);
  return {
    level,
    flowers: level === 0 ? 0 : 4 + level * 4,
    butterflies: level < 2 ? 0 : Math.min(5, level - 1),
    shrubs: level < 3 ? 0 : Math.min(6, level - 2),
    arch: level >= VITALITY_MAX
  };
}

// Batch 13: the old time-of-day and weather helpers were deleted with those systems.
// The world is permanently in daylight, so nothing here reads a clock or a weather value.

export const UPGRADE_PRICES = [0, 0, 500, 1200, 2500, 5000] as const;
export const upgradePrice = (nextLevel:number) => UPGRADE_PRICES[nextLevel] ?? Infinity;
export const ACHIEVEMENTS = [
 {id:'habits-10',title:'A dozen little steps',detail:'Complete 10 habits.',reward:100,kind:'coins',test:(s:AppState)=>s.completions.length>=10},
 {id:'habits-50',title:'Growing strong',detail:'Complete 50 habits.',reward:250,kind:'xp',test:(s:AppState)=>s.completions.length>=50},
 {id:'habits-100',title:'A hundred moments',detail:'Complete 100 habits.',reward:500,kind:'coins',test:(s:AppState)=>s.completions.length>=100},
 {id:'streak-7',title:'One-week rhythm',detail:'Show up on seven consecutive calendar days.',reward:150,kind:'xp',test:(s:AppState)=>streak(s)>=7},
 {id:'streak-30',title:'A month of care',detail:'Show up on thirty consecutive calendar days.',reward:600,kind:'coins',test:(s:AppState)=>streak(s)>=30},
 {id:'islands-3',title:'Island hopper',detail:'Unlock three islands.',reward:200,kind:'xp',test:(s:AppState)=>s.islands.unlockedIds.length>=3},
 {id:'islands-6',title:'World explorer',detail:'Unlock all six islands.',reward:700,kind:'coins',test:(s:AppState)=>s.islands.unlockedIds.length>=6},
 {id:'coins-5000',title:'Coin collector',detail:'Hold 5,000 coins at once.',reward:250,kind:'xp',test:(s:AppState)=>s.rewards.coins>=5000},
 {id:'legendary',title:'A rare find',detail:'Own a legendary decoration.',reward:300,kind:'coins',test:(s:AppState)=>s.inventory.some(i=>shopItem(i.itemId)?.rarity==='Legendary')},
 {id:'pets-3',title:'Animal friends',detail:'Collect three companions.',reward:250,kind:'xp',test:(s:AppState)=>s.pets.owned.length>=3}
] as const;
function streak(s:AppState){const days=new Set(s.completions.map(c=>c.date));let d=localDate(),n=0;if(!days.has(d)){const x=new Date(`${d}T12:00:00`);x.setDate(x.getDate()-1);d=`${x.getFullYear()}-${String(x.getMonth()+1).padStart(2,'0')}-${String(x.getDate()).padStart(2,'0')}`}while(days.has(d)){n++;const x=new Date(`${d}T12:00:00`);x.setDate(x.getDate()-1);d=`${x.getFullYear()}-${String(x.getMonth()+1).padStart(2,'0')}-${String(x.getDate()).padStart(2,'0')}`}return n;}
export function earnedCoins(s:AppState){return s.rewards.coins+(s.rewards.nonLedgerSpend??0)+(s.rewards.ledger??[]).filter(t=>t.amount>0).reduce((a,t)=>a+t.amount,0)}
export function availableAchievements(s:AppState){return ACHIEVEMENTS.map(({test,...a})=>({...a,earned:test(s),claimed:s.achievements.claimed.includes(a.id)}))}
export function claimAchievement(s:AppState,id:string):AppState{const a=ACHIEVEMENTS.find(x=>x.id===id);if(!a||s.achievements.claimed.includes(id)||!a.test(s))return s;const rewards={...s.rewards,...(a.kind==='coins'?{coins:s.rewards.coins+a.reward}:{xp:s.rewards.xp+a.reward})};return {...s,rewards,achievements:{claimed:[...s.achievements.claimed,id]}}}
export function missionSet(date=localDate()) { const day=validDate(date)?Number(date.slice(8,10)):1; const variants=[
 [{id:'complete-two',title:'Two small steps',detail:'Complete two habits today.',kind:'habits',target:2,reward:35},{id:'earn-xp',title:'A little progress',detail:'Earn 30 XP today.',kind:'xp',target:30,reward:25},{id:'place-decor',title:'Make it yours',detail:'Place a decoration today.',kind:'place',target:1,reward:30}],
 [{id:'complete-three',title:'Show up today',detail:'Complete three habits today.',kind:'habits',target:3,reward:45},{id:'earn-coins',title:'Earn your coins',detail:'Earn 10 coins today.',kind:'coins',target:10,reward:25},{id:'place-decor',title:'A place for something',detail:'Place a decoration today.',kind:'place',target:1,reward:30}],
 [{id:'complete-one',title:'Start with one',detail:'Complete one habit today.',kind:'habits',target:1,reward:20},{id:'earn-xp',title:'Grow a little',detail:'Earn 20 XP today.',kind:'xp',target:20,reward:20},{id:'place-decor',title:'Welcome home',detail:'Place a decoration today.',kind:'place',target:1,reward:30}]
 ] as const; return variants[(day-1)%variants.length]; }
export function missionProgress(s:AppState,kind:string,date=localDate()):number{if(kind==='habits')return new Set(s.completions.filter(c=>c.date===date).map(c=>c.habitId)).size;if(kind==='xp')return s.rewards.history.filter(h=>h.date===date&&h.kind==='completion').reduce((n,h)=>n+h.xp,0);if(kind==='coins')return (s.rewards.ledger??[]).filter(t=>t.date===date&&t.amount>0&&t.kind==='completion').reduce((n,t)=>n+t.amount,0);if(kind==='place')return Object.values(s.islands.layouts).flat().filter(p=>p.placedAt.slice(0,10)===date).length;return 0;}
export function claimMission(s:AppState,id:string,date=localDate()):AppState{if(s.missions.date!==date)return s;const m=missionSet(date).find(x=>x.id===id);if(!m||s.missions.claimed.includes(id)||missionProgress(s,m.kind,date)<m.target)return s;return {...s,rewards:{...s.rewards,coins:s.rewards.coins+m.reward},missions:{...s.missions,claimed:[...s.missions.claimed,id]}}}
export function dailyMissionsScreen(s:AppState):string{const date=localDate(), claimed=s.missions.date===date?s.missions.claimed:[];return `<header class="page-heading"><p class="eyebrow">OPTIONAL · NO STREAK PENALTY</p><h1>Daily missions</h1><p>Three small invitations for ${date}. Miss a day? Nothing is lost.</p></header><section class="card progression-links"><button class="button button--secondary" data-action="go-achievements">Achievements</button></section><section class="living-list">${missionSet(date).map(m=>{const progress=Math.min(m.target,missionProgress(s,m.kind,date)),done=progress>=m.target,got=claimed.includes(m.id);return `<article class="card living-card"><div><span class="eyebrow">${done?'READY TO CLAIM':`${progress} / ${m.target}`}</span><h2>${m.title}</h2><p>${m.detail}</p></div><button class="button button--${done&&!got?'primary':'secondary'}" data-action="mission-claim" data-id="${m.id}" ${!done||got?'disabled':''}>${got?'Claimed':`Claim · ${m.reward} coins`}</button></article>`}).join('')}</section>`}
export function achievementsScreen(s:AppState):string{const items=availableAchievements(s);return `<header class="page-heading"><p class="eyebrow">MILESTONES, AT YOUR PACE</p><h1>Achievements</h1><p>Rewards wait until you choose to claim them. No missed-day penalties.</p></header><section class="card progression-links"><button class="button button--secondary" data-action="go-missions">Daily missions</button></section><section class="living-list">${items.map(a=>`<article class="card living-card ${a.earned?'is-earned':''}"><div><span class="eyebrow">${a.earned?(a.claimed?'CLAIMED':'UNLOCKED'):'IN PROGRESS'}</span><h2>${a.title}</h2><p>${a.detail}</p><small>Reward: ${a.reward} ${a.kind==='coins'?'coins':'XP'}</small></div><button class="button button--${a.earned&&!a.claimed?'primary':'secondary'}" data-action="achievement-claim" data-id="${a.id}" ${!a.earned||a.claimed?'disabled':''}>${a.claimed?'Claimed':a.earned?'Claim reward':'Keep growing'}</button></article>`).join('')}</section>`}
export function livingIslandControls(s:AppState):string{const level=s.world.upgrades[s.islands.activeId]??1;return `<section class="card living-world"><div class="section-heading"><div><h2>Living world</h2><p>Permanent daylight · soft sun and clear sky on every island.</p></div><span class="badge">Island upgrade · ${level} / 5</span></div><p class="field-hint">The time of day and weather are fixed; nothing here needs a network or your location.</p><div class="section-heading"><div><h2>Island upgrades</h2><p>Level ${level} increases your decoration capacity and adds world details.</p></div></div><div class="upgrade-row">${[1,2,3,4,5].map(n=>`<span class="upgrade-dot ${n<=level?'is-on':''}" aria-label="Level ${n}">${n}</span>`).join('')}<button class="button button--${level<5&&s.rewards.coins>=upgradePrice(level+1)?'primary':'secondary'}" data-action="island-upgrade" data-level="${level+1}" ${level>=5?'disabled':''}>${level>=5?'Fully upgraded':`Upgrade · ${upgradePrice(level+1).toLocaleString()} coins`}</button></div></section><section class="card pet-shop"><div class="section-heading"><div><h2>Companions</h2><p>${s.pets.owned.length} collected · no feeding or care required.</p></div></div><div class="pet-grid">${PETS.map(p=>{const owned=s.pets.owned.includes(p.id);return `<article class="pet-card"><span class="pet-portrait" aria-hidden="true">${p.emoji}</span><h3>${p.name}</h3><small>${p.rarity} · ${p.price.toLocaleString()} coins</small><p>${p.description}</p>${owned?`<button class="button button--secondary" data-action="pet-place-viewer" data-id="${p.id}">${s.pets.placements[s.islands.activeId]?.some(x=>x.petId===p.id)?'Reposition companion':'Place in 3D game'}</button>${s.pets.placements[s.islands.activeId]?.some(x=>x.petId===p.id)?`<button class="text-link" data-action="pet-toggle" data-id="${p.id}">Remove from island</button>`:''}`:`<button class="button button--${s.rewards.coins>=p.price?'primary':'secondary'}" data-action="pet-buy" data-id="${p.id}">${s.rewards.coins>=p.price?'Adopt':'Need'} · ${p.price.toLocaleString()}</button>`}</article>`}).join('')}</div><div class="pet-inventory"><strong>On this island:</strong> ${(s.pets.placements[s.islands.activeId]??[]).map(p=>`${petById(p.petId)?.emoji??''} ${petById(p.petId)?.name??p.petId}`).join(' · ')||'No companions placed'}</div></section>`}
