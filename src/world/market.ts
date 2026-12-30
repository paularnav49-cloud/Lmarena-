// Batch 12 · Section 12: Desert Island marketplace and trading.
// Trades are one atomic swap of resources. Decorations are bought with coins through the existing
// purchase path, so the shop's prices and the "no purchase order" rule stay intact.
import type { AppState } from '../types';
import { MARKET_DECORATIONS, MARKET_EXCHANGES, itemDefinition } from './definitions';
import { withWorld, acquireInstanceWithId } from './inventory';
import { addResources, canAfford, missingResources, spendResources } from './economy';
import { payCoins } from './economy';

export const MARKET_ISLAND = 'desert';

export function marketOpen(state: AppState): boolean {
  return state.world.unlockedIds.includes(MARKET_ISLAND);
}

export function exchangeById(id: string) {
  return MARKET_EXCHANGES.find(exchange => exchange.id === id);
}

export function exchangeAvailability(state: AppState, id: string): { ok: boolean; reason?: string } {
  const exchange = exchangeById(id);
  if (!exchange) return { ok: false, reason: 'That trade is not offered.' };
  if (!marketOpen(state)) return { ok: false, reason: 'Unlock Desert Island to trade at the marketplace.' };
  const missing = missingResources(state.world.resources, exchange.give);
  if (missing.length) return { ok: false, reason: `You need ${missing.map(item => `${item.missing} more ${item.label.toLowerCase()}`).join(' and ')}.` };
  return { ok: true };
}

export function trade(state: AppState, id: string): { state: AppState; message: string; traded: boolean } {
  const exchange = exchangeById(id);
  const availability = exchangeAvailability(state, id);
  if (!exchange) return { state, message: 'That trade is not offered.', traded: false };
  if (!availability.ok) return { state, message: availability.reason ?? 'That trade is not available.', traded: false };
  const paid = spendResources(state.world.resources, exchange.give);
  if (!paid) return { state, message: 'You do not have enough resources for that trade.', traded: false };
  const resources = addResources(paid, exchange.receive);
  return { state: withWorld(state, { ...state.world, resources }), message: `Traded ${exchange.label}.`, traded: true };
}

export function marketDecorations(state: AppState) {
  const owned = new Map<string, number>();
  for (const instance of state.world.instances) owned.set(instance.definitionId, (owned.get(instance.definitionId) ?? 0) + 1);
  return MARKET_DECORATIONS.map(id => {
    const definition = itemDefinition(id);
    return {
      id,
      name: definition?.name ?? id,
      price: definition?.price ?? 0,
      color: definition?.color ?? 'green',
      artwork: definition?.artwork ?? '',
      owned: owned.get(id) ?? 0
    };
  }).filter(entry => entry.price > 0);
}

// Buying at the market uses the same single deduction + single instance creation as the shop.
export function buyMarketDecoration(state: AppState, definitionId: string, now = new Date()): { state: AppState; message: string } {
  const entry = marketDecorations(state).find(item => item.id === definitionId);
  if (!entry) return { state, message: 'That decoration is not sold here.' };
  if (!marketOpen(state)) return { state, message: 'Unlock Desert Island to trade at the marketplace.' };
  const paid = payCoins(state, entry.price);
  if (!paid) return { state, message: `You need ${(entry.price - state.rewards.coins).toLocaleString()} more coins.` };
  const instanceId = `owned:${now.getTime().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  const next = acquireInstanceWithId(paid, definitionId, instanceId, 'SHOP', now);
  return { state: next, message: `${entry.name} bought for ${entry.price.toLocaleString()} coins. It is in your global inventory.` };
}

export function tradeLines(state: AppState) {
  return MARKET_EXCHANGES.map(exchange => ({ ...exchange, available: canAfford(state.world.resources, exchange.give) }));
}
