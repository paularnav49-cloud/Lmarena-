import type { AppState, ConsumableId, ResourceId } from '../types';
import { localDate } from './dates';
import { grantXp } from './economy';
import { makeId } from './ids';
import { SELL_PRICES } from './activities';
import { ENERGY_CAP, RESOURCES, work } from './world';
import { purchaseError, purchaseItem } from './purchases';
import { shopStock, islandPlan } from './islandplan';
import { catalogueItem } from './catalogue';

/**
 * Batch 17 section 3 and 7: the guide NPC buys what the player collects, and every island shop sells
 * only its own themed stock. Both paths validate before they touch state and report a readable reason,
 * so a failed sale can never eat resources and a failed purchase can never mint an item.
 */

/** Selling pays coins at the fixed sell table; XP follows the same order of magnitude as work. */
export function saleXpFor(coins: number): number {
  if (!Number.isFinite(coins) || coins <= 0) return 0;
  return Math.min(40, Math.floor(coins / 6));
}

export interface SaleRow {
  id: ResourceId;
  name: string;
  emoji: string;
  owned: number;
  price: number;
}

/** Everything the guide will buy from this save, with the player's current holdings. */
export function saleRows(state: AppState): SaleRow[] {
  return RESOURCES.filter(resource => (SELL_PRICES[resource.id] ?? 0) > 0).map(resource => ({
    id: resource.id,
    name: resource.name,
    emoji: resource.emoji,
    owned: work(state).resources[resource.id] ?? 0,
    price: SELL_PRICES[resource.id] ?? 0
  }));
}

/** Per-sale cap so one tap cannot wipe a long gathering session by accident. */
export const SALE_CAP = 25;

export function sellError(state: AppState, resource: ResourceId, units: number): string {
  const price = SELL_PRICES[resource] ?? 0;
  if (!price) return 'The guide does not buy that.';
  if (!Number.isInteger(units) || units <= 0) return 'Choose how many to sell.';
  if (units > SALE_CAP) return `The guide buys at most ${SALE_CAP} at a time.`;
  const owned = work(state).resources[resource] ?? 0;
  if (owned < units) return `You only have ${owned} ${RESOURCES.find(entry => entry.id === resource)?.name ?? resource}.`;
  return '';
}

export interface SaleResult {
  state: AppState;
  ok: boolean;
  message: string;
  coins: number;
  xp: number;
}

/**
 * Sells resources to the guide standing next to the work area. Resources leave the satchel only after
 * every check passes; coins are written to the same ledger as work rewards and XP to the same two
 * counters, so lifetime XP (and therefore level) can never fall.
 */
export function sellToGuide(state: AppState, resource: ResourceId, units: number, now = new Date()): SaleResult {
  const none = { state, ok: false, message: '', coins: 0, xp: 0 };
  const error = sellError(state, resource, units);
  if (error) return { ...none, message: error };
  const price = SELL_PRICES[resource] ?? 0;
  const coins = price * units;
  const xp = saleXpFor(coins);
  const name = RESOURCES.find(entry => entry.id === resource)?.name ?? resource;
  const guide = islandPlan(state.islands.activeId).guide.name;
  const resources = { ...work(state).resources, [resource]: (work(state).resources[resource] ?? 0) - units };
  let rewards = { ...state.rewards, coins: state.rewards.coins + coins };
  if (xp > 0) rewards = grantXp(rewards, xp);
  const ledger = {
    id: `sale:${makeId()}`,
    kind: 'world' as const,
    date: localDate(now),
    amount: coins,
    balanceAfter: rewards.coins,
    at: now.toISOString(),
    title: `Sold ${units} ${name} to ${guide}`
  };
  const next: AppState = {
    ...state,
    rewards: { ...rewards, ledger: [...state.rewards.ledger, ledger] },
    world: {
      ...state.world,
      work: {
        ...state.world.work,
        resources,
        counts: { ...state.world.work.counts, traded: state.world.work.counts.traded + units }
      }
    }
  };
  return {
    state: next,
    ok: true,
    message: `Sold ${units} ${name} to ${guide}: +${coins} coins${xp ? ` · +${xp} XP` : ''}.`,
    coins,
    xp
  };
}

export interface ShopPurchaseResult { state: AppState; ok: boolean; message: string; }

export function shopPurchaseError(state: AppState, itemId: string, islandId = state.islands.activeId): string {
  const definition = catalogueItem(itemId);
  if (!definition) return 'That item is not in the catalogue.';
  const stock = shopStock(islandId);
  if (!stock.includes(itemId)) return `${islandPlan(islandId).shop.name} does not stock that.`;
  return purchaseError(state, itemId);
}

/**
 * Buys one of this island's shelf items. The stock list is the only gate: an item that is not on the
 * shelf cannot be bought, even if it exists in the global catalogue.
 */
export function buyFromShop(state: AppState, itemId: string, now = new Date(), requestId?: string): ShopPurchaseResult {
  const error = shopPurchaseError(state, itemId);
  if (error) return { state, ok: false, message: error };
  const next = purchaseItem(state, itemId, now, requestId);
  if (next === state) return { state, ok: false, message: 'That purchase could not be completed.' };
  const definition = catalogueItem(itemId)!;
  return {
    state: next,
    ok: true,
    message: `${definition.name} is in your satchel — equip or place it from the Bag.`
  };
}

/* ---------------------------------------------------------------- shop supplies (coins) */

export const SEED_PRICES = { wheat: 8, carrot: 14, pumpkin: 22 } as const;
export type SeedCrop = keyof typeof SEED_PRICES;

export interface SupplyResult { state: AppState; ok: boolean; message: string; }

/** Buys seed packets for coins. Used by both the shop sheet and the in-world shopkeeper. */
export function buySeeds(state: AppState, crop: SeedCrop, now = new Date()): SupplyResult {
  const price = SEED_PRICES[crop];
  if (!Number.isSafeInteger(price)) return { state, ok: false, message: 'That seed is not for sale.' };
  if (state.rewards.coins < price) return { state, ok: false, message: `Need ${price - state.rewards.coins} more coins.` };
  const balanceAfter = state.rewards.coins - price;
  const id = `seed:${makeId()}`;
  const consumables = { ...work(state).consumables, [`seed-${crop}`]: (work(state).consumables[`seed-${crop}`] ?? 0) + 1 };
  return {
    state: {
      ...state,
      rewards: { ...state.rewards, coins: balanceAfter, ledger: [...state.rewards.ledger, { id, kind: 'purchase', date: localDate(now), amount: -price, balanceAfter, at: now.toISOString(), title: `${crop} seeds` }] },
      world: { ...state.world, work: { ...state.world.work, consumables } }
    },
    ok: true,
    message: `Bought 1 ${crop} seed for ${price} coins.`
  };
}

/** Consumables that are used from the bag rather than by an activity. */
export function useConsumable(state: AppState, id: ConsumableId): SupplyResult {
  const owned = work(state).consumables[id] ?? 0;
  if (owned <= 0) return { state, ok: false, message: 'You do not have one of those.' };
  if (id !== 'energy-tonic') return { state, ok: false, message: 'That item is used from the work activity itself.' };
  if (work(state).energy >= ENERGY_CAP) return { state, ok: false, message: 'Your energy is already full.' };
  const consumables = { ...work(state).consumables, [id]: owned - 1 };
  return {
    state: { ...state, world: { ...state.world, work: { ...state.world.work, consumables, energy: Math.min(ENERGY_CAP, work(state).energy + 1) } } },
    ok: true,
    message: 'Drank the tonic: +1 energy.'
  };
}
