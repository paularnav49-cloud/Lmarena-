import type { AppState, CoinTransaction, PurchaseTransaction } from '../types';
import { localDate } from './dates';
import { makeId } from './ids';
import { shopItem } from './shop';
import { acquireInstanceWithId } from '../world/inventory';

export const PURCHASE_GUARD_MS = 800;

export function purchaseError(state: AppState, itemId: string, now = new Date(), requestId?: string): string {
  const item = shopItem(itemId);
  if (!item) return 'This item is not available in the catalogue.';
  if (requestId && state.purchases.some(purchase => purchase.requestId === requestId)) return 'This purchase was already recorded.';
  if (item.unique && (state.inventory.some(entry => entry.itemId === itemId) || state.purchases.some(purchase => purchase.itemId === itemId))) return 'You already own this unique item.';
  if (state.rewards.coins < item.price) return `Not enough coins. You need ${item.price - state.rewards.coins} more coin${item.price - state.rewards.coins === 1 ? '' : 's'}.`;
  if (!requestId) {
    const latest = [...state.purchases].reverse().find(purchase => purchase.itemId === itemId);
    if (latest && Math.abs(now.getTime() - Date.parse(latest.at)) < PURCHASE_GUARD_MS) return 'That purchase was just recorded. Wait a moment before buying another.';
  }
  return '';
}

export function purchaseItem(state: AppState, itemId: string, now = new Date(), requestId?: string): AppState {
  if (purchaseError(state, itemId, now, requestId)) return state;
  const item = shopItem(itemId)!;
  const id = requestId ? `purchase:${requestId}` : `purchase:${makeId()}`;
  if (state.purchases.some(purchase => purchase.id === id) || state.rewards.ledger.some(transaction => transaction.id === id)) return state;
  const balanceAfter = state.rewards.coins - item.price;
  if (!Number.isSafeInteger(balanceAfter) || balanceAfter < 0) return state;
  const inventoryId = `owned:${makeId()}`;
  const at = now.toISOString();
  const date = localDate(now);
  const purchase: PurchaseTransaction = { id, itemId, inventoryId, price: item.price, date, at, balanceAfter, ...(requestId ? { requestId } : {}) };
  const transaction: CoinTransaction = { id, kind: 'purchase', date, amount: -item.price, balanceAfter, at, itemId, inventoryId, purchaseId: id, title: item.name };
  const opening: CoinTransaction[] = !state.rewards.ledger.length && state.rewards.coins > 0 ? [{ id: 'opening-balance', kind: 'opening-balance', date, amount: state.rewards.coins, balanceAfter: state.rewards.coins, at, title: 'Existing coin balance' }] : [];
  const purchased = { ...state, rewards: { ...state.rewards, coins: balanceAfter, ledger: [...state.rewards.ledger, ...opening, transaction] }, purchases: [...state.purchases, purchase] };
  return acquireInstanceWithId(purchased, itemId, inventoryId, 'SHOP', now);
}

export const buyItem = purchaseItem;

export function purchaseHistory(state: AppState): PurchaseTransaction[] { return [...state.purchases].reverse(); }
