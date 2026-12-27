import type { AppState, ShopItem } from '../types';
import { ownedCount, shopItems } from '../data/shop';
import { icon } from '../components/icons';
import { asset, button, escapeHtml, pageHeading } from '../components/ui';

export type ShopFilter = 'All' | ShopItem['category'] | ShopItem['rarity'];
const filters: ShopFilter[] = ['All', 'Nature', 'Decor', 'Structures', 'Garden'];
const rarities: ShopItem['rarity'][] = ['Common', 'Rare', 'Epic', 'Legendary'];

function buyButton(item: ShopItem, state?: AppState): string {
  const owned = state ? ownedCount(state, item.id) : 0;
  const coins = state?.rewards.coins ?? 0;
  const unavailable = item.unique && owned > 0;
  const label = unavailable ? 'Owned' : owned && item.repeatable ? 'Buy another' : 'Buy';
  const accessible = unavailable ? `${item.name} already owned` : `${label} ${item.name} for ${item.price.toLocaleString()} coins`;
  return `<button type="button" class="button button--${unavailable ? 'secondary' : coins >= item.price ? 'primary' : 'secondary'} shop-buy" data-action="shop-buy" data-id="${escapeHtml(item.id)}" data-price="${item.price}" data-affordable="${coins >= item.price}" aria-label="${escapeHtml(accessible)}" ${unavailable ? 'disabled' : ''}>${icon(unavailable ? 'check' : 'coins', 17)}<span>${label}</span></button>`;
}

export function shopScreen(filter: ShopFilter = 'All', state?: AppState): string {
  const filtered = shopItems.filter(item => filter === 'All' || item.category === filter || item.rarity === filter);
  const coins = state?.rewards.coins ?? 0;
  return `${pageHeading('A LITTLE MORE YOU', 'Island shop', 'Dream up your own cozy corner of the world.')}<section class="shop-banner"><span class="shop-banner__icon">${icon('shop', 29)}</span><div><h2>Good things grow here.</h2><p>Spend earned coins on little things that make your island yours. No real-money purchases.</p></div><span class="badge badge--cream">${icon('coins', 15)} <strong data-shop-coins>${coins}</strong> COINS · <strong>${state?.inventory.length ?? 0}</strong> OWNED</span></section><div class="filter-tabs" role="group" aria-label="Filter shop category">${filters.map(value => `<button type="button" class="filter-tab ${filter === value ? 'is-active' : ''}" data-action="shop-filter" data-filter="${value}" aria-pressed="${filter === value}">${value}</button>`).join('')}</div><div class="filter-tabs rarity-tabs" role="group" aria-label="Filter rarity">${rarities.map(value => `<button type="button" class="filter-tab rarity--${value.toLowerCase()} ${filter === value ? 'is-active' : ''}" data-action="shop-filter" data-filter="${value}" aria-pressed="${filter === value}">${value}</button>`).join('')}</div><section class="shop-grid">${filtered.map(item => {
    const owned = state ? ownedCount(state, item.id) : 0;
    return `<article class="shop-card card" data-item-id="${escapeHtml(item.id)}"><div class="shop-card__art color--${item.color}"><img src="${asset(item.artwork)}" alt="${escapeHtml(item.name)} artwork" width="100" height="100" /><span class="shop-card__spark">${icon('sparkles', 19)}</span></div><div class="shop-card__body"><span class="eyebrow">${escapeHtml(item.category.toUpperCase())} · <b class="rarity--${item.rarity.toLowerCase()}">${escapeHtml(item.rarity.toUpperCase())}</b></span><h3>${escapeHtml(item.name)}</h3><p class="shop-price">${icon('coins', 16)} <strong>${item.price.toLocaleString()}</strong> coins <span>${item.unique ? 'Unique' : 'Repeatable'}</span></p><p class="shop-owned">${owned ? `Owned ${owned}${item.unique ? ' · one of a kind' : ''}` : coins < item.price ? `Need ${(item.price - coins).toLocaleString()} more coin${item.price - coins === 1 ? '' : 's'}` : 'Ready to buy'}</p><div class="shop-card__actions"><button type="button" class="text-link" data-action="shop-preview" data-id="${escapeHtml(item.id)}">Preview ${icon('arrow', 17)}</button>${buyButton(item, state)}</div></div></article>`;
  }).join('')}</section><p class="footnote">${icon('info', 15)} Coins are earned from scheduled habits. Purchases are local and never use real money.</p>`;
}

export function shopPreview(item: ShopItem, state?: AppState): string {
  const owned = state ? ownedCount(state, item.id) : 0;
  return `<div class="form-modal"><span class="modal__symbol color--${item.color}"><img src="${asset(item.artwork)}" alt="${escapeHtml(item.name)} artwork" width="48" height="48" /></span><p class="eyebrow">${escapeHtml(item.category.toUpperCase())} / ${item.unique ? 'UNIQUE' : 'REPEATABLE'}</p><h2>${escapeHtml(item.name)}</h2><p class="muted">${escapeHtml(item.description)}</p><div class="info-box">${icon('coins', 21)}<p><strong>${item.price.toLocaleString()} coins</strong> · ${owned ? `You own ${owned}.` : 'Not owned yet.'} ${item.unique ? 'This item can be purchased once.' : 'You can buy more copies.'}</p></div><div class="button-row shop-preview-actions">${buyButton(item, state)}${button('Got it', 'close-modal', 'check', 'secondary')}${owned ? button('Go to island', 'go-island', 'island', 'ghost') : ''}</div></div>`;
}

