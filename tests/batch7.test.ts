import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultState, sanitizeState, createHabit, STORAGE_KEY } from '../src/data/state';
import { ISLANDS, purchaseIsland, selectIsland, renameActiveIsland } from '../src/data/islands';
import { shopItems, shopItem } from '../src/data/shop';
import { purchaseItem } from '../src/data/purchases';
import { placeItem, movePlacement, placementError } from '../src/data/island';
import { saveState, loadState } from '../src/data/storage';
import type { StorageLike } from '../src/types';
import { islandScreen } from '../src/features/island';
import { shopScreen } from '../src/features/shop';

class MemoryStorage implements StorageLike { data=new Map<string,string>(); getItem(k:string){return this.data.get(k)??null} setItem(k:string,v:string){this.data.set(k,v)} removeItem(k:string){this.data.delete(k)} }

test('Batch7 catalogue has exactly six configured islands with specified prices and island map UI',()=>{
 assert.deepEqual(ISLANDS.map(i=>[i.name,i.price]),[['Starter Island',0],['Forest Island',500],['Desert Island',1200],['Snow Island',2500],['Volcanic Island',5000],['Crystal Island',10000]]);
 const html=islandScreen(defaultState()); for(const i of ISLANDS) assert.match(html,new RegExp(i.name)); assert.match(html,/data-action="island-unlock"/); assert.match(html,/data-action="island-select-world"/);
});
test('island unlock checks balance, avoids duplicates, and stores only aggregate unlogged spend',()=>{
 let s=defaultState();s.rewards.coins=400;assert.equal(purchaseIsland(s,'forest'),s);s={...s,rewards:{...s.rewards,coins:1200}};const unlocked=purchaseIsland(s,'forest');assert.equal(unlocked.rewards.coins,700);assert.equal(unlocked.rewards.nonLedgerSpend,500);assert.deepEqual(unlocked.islands.unlockedIds,['starter','forest']);assert.equal(purchaseIsland(unlocked,'forest'),unlocked);assert.equal(unlocked.islands.activeId,'starter');
});
test('island switching persists independent layouts and names, while decoration placement/collision remain scoped',()=>{
 let s=defaultState();s.rewards.coins=2000;s=purchaseIsland(s,'forest');s=purchaseItem(s,'pine',new Date('2026-12-10T12:00:00Z'),'pine-a');s=placeItem(s,s.inventory[0].id,0,0);assert.equal(s.islands.layouts.starter.length,1);
 s=selectIsland(s,'forest');assert.equal(s.island.layout.length,0);assert.equal(s.island.name,'Forest Island');s=purchaseItem(s,'flowers',new Date('2026-12-10T12:00:01Z'),'flower-a');s=placeItem(s,s.inventory[1].id,3,1);assert.equal(s.island.layout.length,1);assert.equal(s.islands.layouts.forest.length,1);s=selectIsland(s,'starter');assert.equal(s.island.layout[0].itemId,'pine');assert.equal(s.island.layout[0].x,0);s=renameActiveIsland(s,'My Grove');assert.equal(s.islands.names.starter,'My Grove');s=selectIsland(s,'forest');assert.equal(s.island.name,'Forest Island');assert.equal(s.island.layout[0].itemId,'flowers');assert.match(placementError(s,s.inventory[0].id,3,1),/occup/);
});
test('Batch6 schema-v4 backups migrate forward and keep old starter layout; version-5 backup round-trips worlds',()=>{
 let s=defaultState();s.rewards.coins=2000;s=purchaseItem(s,'pine',new Date('2026-12-10T12:00:00Z'),'legacy-item');s=placeItem(s,s.inventory[0].id,1,0);const old=JSON.parse(JSON.stringify(s));old.version=4;delete old.islands;
 const migrated=sanitizeState(old)!;assert.equal(migrated.version,7);assert.equal(migrated.islands.activeId,'starter');assert.deepEqual(migrated.islands.unlockedIds,['starter']);assert.equal(migrated.island.layout.length,1);assert.equal(migrated.island.layout[0].x,1);
 const storage=new MemoryStorage();saveState(s,storage);const unlocked=purchaseIsland({...s,rewards:{...s.rewards,coins:2000}},'forest');const both=selectIsland(unlocked,'forest');saveState(both,storage);const reload=loadState(storage).state;assert.deepEqual(reload.islands.unlockedIds,['starter','forest']);assert.equal(reload.islands.activeId,'forest');assert.equal(reload.islands.layouts.starter.length,1);assert.equal(reload.island.layout.length,0);
});
test('island aggregate coin spending survives sanitization without purchase-history records and future habit earnings',()=>{
 let s=defaultState();s.rewards.coins=1500;s.rewards.ledger=[{id:'earned',kind:'completion',date:'2026-12-10',amount:1500,balanceAfter:1500,at:'2026-12-10T12:00:00Z'}];s=purchaseIsland(s,'forest');assert.equal(s.rewards.coins,1000);assert.equal(s.purchases.length,0);assert.equal(s.rewards.ledger.length,1);
 const restored=sanitizeState(JSON.parse(JSON.stringify(s)))!;assert.equal(restored.rewards.coins,1000);const after={...restored,rewards:{...restored.rewards,coins:restored.rewards.coins+10,ledger:[...restored.rewards.ledger,{id:'earned2',kind:'completion',date:'2026-12-11',amount:10,balanceAfter:1010,at:'2026-12-11T12:00:00Z'}]}};assert.equal(sanitizeState(JSON.parse(JSON.stringify(after)))!.rewards.coins,1010);
});
test('expanded shop contains at least 25 new assets, all rarity bands and legendary endgame pricing',()=>{
 assert.ok(shopItems.length>=39);for(const id of ['wooden-house','waterfall','stone-bridge','golden-statue','crystal-tower','star-portal','sky-castle','solar-temple'])assert.ok(shopItem(id));assert.ok(shopItems.some(i=>i.rarity==='Common'));assert.ok(shopItems.some(i=>i.rarity==='Rare'));assert.ok(shopItems.some(i=>i.rarity==='Epic'));assert.ok(shopItems.some(i=>i.rarity==='Legendary'&&i.price===15000));const html=shopScreen('Legendary',defaultState());assert.match(html,/LEGENDARY/);assert.match(html,/15,000/);
});
test('per-island layout sanitization drops unowned, invalid and colliding placements without altering other worlds',()=>{
 const s=defaultState();const raw=JSON.parse(JSON.stringify(s));raw.islands={unlockedIds:['starter','forest'],activeId:'forest',names:{starter:'Evergreen Isle',forest:'Forest Island'},layouts:{starter:[],forest:[{id:'ok',inventoryId:'missing',itemId:'pine',x:0,y:0,placedAt:'2026-12-01T00:00:00Z'},{id:'bad',inventoryId:'missing2',itemId:'pine',x:99,y:99,placedAt:'bad'}]}};const clean=sanitizeState(raw)!;assert.deepEqual(clean.islands.unlockedIds,['starter','forest']);assert.equal(clean.islands.layouts.forest.length,0);assert.equal(clean.islands.activeId,'forest');
});
test('island tab preserves per-world theme without viewer zoom; shop price remains centralized',()=>{
 let s=defaultState();s.rewards.coins=500;s=purchaseIsland(s,'forest');s=selectIsland(s,'forest');const html=islandScreen(s);assert.match(html,/data-theme="forest"/);assert.match(html,/assets\/islands\/forest\.svg/);assert.doesNotMatch(html,/island-zoom-in/);assert.match(html,/Choose an island/);assert.match(html,/View Island/);assert.ok(shopItem('sky-castle')?.price===15000);
});
test('placement move collision and bounds reject safely without changing ownership',()=>{
 let s=defaultState();s.rewards.coins=500;s=purchaseItem(s,'pine',new Date(),'item1');s=purchaseItem(s,'flowers',new Date(Date.now()+1000),'item2');s=placeItem(s,s.inventory[0].id,0,0);s=placeItem(s,s.inventory[1].id,1,0);const before=s;assert.equal(movePlacement(s,s.island.layout[0].id,1,0),s);assert.equal(movePlacement(s,s.island.layout[0].id,9,0),s);assert.equal(s.inventory.length,2);assert.equal(before.island.layout.length,2);
});
