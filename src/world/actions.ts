// Batch 12 · Sections 10–16, 19: one command surface for every world interaction.
// The UI layer only dispatches action ids; all rules live here so they can be tested in isolation and
// so no screen can bypass the single inventory or the existing coin ledger.
import type { AppState } from '../types';
import type { CropType } from './types';
import { withWorld } from './inventory';
import { plant, water, harvest, boostFarmWithHabit } from './farming';
import { gather, fish, dig } from './gathering';
import { trade, buyMarketDecoration } from './market';
import { craft, upgrade, transform } from './crafting';
import { startExpedition, claimExpedition, abandonExpedition } from './expeditions';
import { fastTravel } from './movement';
import { removeInstance, confirmPlacement, beginPlacement, cancelPlacement, placementValidation } from './inventory';
import { ENERGY_CAP } from './definitions';

export interface WorldActionOutcome { state: AppState; message: string; changed: boolean; }

const unchanged = (state: AppState, message: string): WorldActionOutcome => ({ state, message, changed: false });
const wrap = (result: { state: AppState; message: string }, state: AppState): WorldActionOutcome =>
  ({ state: result.state, message: result.message, changed: result.state !== state });

export type WorldCommand =
  | { type: 'plant'; plotId: string; crop: CropType }
  | { type: 'water'; plotId: string }
  | { type: 'harvest'; plotId: string }
  | { type: 'gather'; nodeId: string }
  | { type: 'fish'; holeId: string }
  | { type: 'dig'; siteId: string }
  | { type: 'trade'; tradeId: string }
  | { type: 'market-buy'; definitionId: string }
  | { type: 'craft'; recipeId: string }
  | { type: 'upgrade'; instanceId: string }
  | { type: 'transform'; instanceId: string; definitionId: string }
  | { type: 'expedition-start'; expeditionId: string }
  | { type: 'expedition-claim' }
  | { type: 'expedition-abandon' }
  | { type: 'travel'; islandId: string }
  | { type: 'remove'; instanceId: string }
  | { type: 'place'; instanceId: string; x: number; z: number }
  | { type: 'begin-placement'; instanceId: string }
  | { type: 'cancel-placement'; instanceId: string }
  | { type: 'dismiss-hint'; key: string }
  | { type: 'toggle-quality' };

export function worldAction(state: AppState, command: WorldCommand, now = new Date()): WorldActionOutcome {
  switch (command.type) {
    case 'plant': {
      if (!(command.crop in { wheat: 1, carrot: 1, pumpkin: 1 })) return unchanged(state, 'That seed is not available.');
      return wrap(plant(state, command.plotId, command.crop, now), state);
    }
    case 'water': return wrap(water(state, command.plotId, now), state);
    case 'harvest': return wrap(harvest(state, command.plotId, now), state);
    case 'gather': {
      const result = gather(state, command.nodeId, now);
      return { state: result.state, message: result.message, changed: result.state !== state };
    }
    case 'fish': {
      const result = fish(state, command.holeId, now);
      return { state: result.state, message: result.message, changed: result.state !== state };
    }
    case 'dig': {
      const result = dig(state, command.siteId, now);
      return { state: result.state, message: result.message, changed: result.state !== state };
    }
    case 'trade': {
      const result = trade(state, command.tradeId);
      return { state: result.state, message: result.message, changed: result.state !== state };
    }
    case 'market-buy': {
      const result = buyMarketDecoration(state, command.definitionId, now);
      return { state: result.state, message: result.message, changed: result.state !== state };
    }
    case 'craft': {
      const result = craft(state, command.recipeId, now);
      return { state: result.state, message: result.message, changed: result.state !== state };
    }
    case 'upgrade': {
      const result = upgrade(state, command.instanceId, now);
      return { state: result.state, message: result.message, changed: result.state !== state };
    }
    case 'transform': {
      const result = transform(state, command.instanceId, command.definitionId, now);
      return { state: result.state, message: result.message, changed: result.state !== state };
    }
    case 'expedition-start': {
      const result = startExpedition(state, command.expeditionId);
      return { state: result.state, message: result.message, changed: result.state !== state };
    }
    case 'expedition-claim': {
      const result = claimExpedition(state);
      return { state: result.state, message: result.message, changed: result.state !== state };
    }
    case 'expedition-abandon': {
      const result = abandonExpedition(state);
      return { state: result.state, message: result.message, changed: result.state !== state };
    }
    case 'travel': {
      const result = fastTravel(state, command.islandId);
      return { state: result.state, message: result.message, changed: result.state !== state };
    }
    case 'remove': {
      const next = removeInstance(state, command.instanceId);
      return next === state ? unchanged(state, 'That object is not placed.') : { state: next, message: 'Returned to your global inventory. No coins refunded.', changed: true };
    }
    case 'begin-placement': {
      const next = beginPlacement(state, command.instanceId);
      return next === state ? unchanged(state, 'Only items in your bag can be placed.') : { state: next, message: 'Tap the ground to place it.', changed: true };
    }
    case 'cancel-placement': {
      const next = cancelPlacement(state, command.instanceId);
      return next === state ? unchanged(state, '') : { state: next, message: 'Placement cancelled. The item is back in your bag.', changed: true };
    }
    case 'place': {
      const error = placementValidation(state, command.instanceId, state.world.currentIslandId, command.x, command.z);
      if (error) return unchanged(state, error);
      const next = confirmPlacement(state, command.instanceId, state.world.currentIslandId, command.x, command.z, 0, now);
      return next === state ? unchanged(state, 'That spot cannot be used.') : { state: next, message: 'Placed. No XP or coins awarded.', changed: true };
    }
    case 'toggle-quality': {
      const quality = state.world.quality === 'low' ? 'high' : 'low';
      return {
        state: withWorld(state, { ...state.world, quality }),
        message: quality === 'low' ? 'Performance mode on: fewer weather effects.' : 'Full visual quality on.',
        changed: true
      };
    }
    case 'dismiss-hint': {
      if (!command.key || state.world.hintsSeen.includes(command.key)) return unchanged(state, '');
      return {
        state: withWorld(state, { ...state.world, hintsSeen: [...state.world.hintsSeen, command.key] }),
        message: '', changed: true
      };
    }
    default: return unchanged(state, '');
  }
}

// Habit completions feed the world without touching the reward ledger: crops grow faster and one energy
// point is restored, capped, once per habit per day.
export function afterHabitCompletion(state: AppState, habitId: string, date: string, now = new Date()): AppState {
  const key = `habit:${habitId}:${date}`;
  if (state.world.rewardKeys.includes(key)) return state;
  let next = boostFarmWithHabit(state, key, now);
  if (!next.world.rewardKeys.includes(key)) {
    next = withWorld(next, { ...next.world, rewardKeys: [...next.world.rewardKeys, key] });
  }
  const energy = Math.min(ENERGY_CAP, next.world.resources.energy + 1);
  return withWorld(next, { ...next.world, resources: { ...next.world.resources, energy } });
}

export function worldActionLabel(action: WorldCommand['type']): string {
  return action.replace(/-/g, ' ');
}
