import type { AppState, IslandPlacement } from '../types';
import { activeDates, totalCheckIns } from '../data/state';
import { gridPoint, orderedPlacements, placementAt, placementFor, reservedTile, tiles } from '../data/island';
import { levelProgress } from '../data/rewards';
import { shopItem } from '../data/shop';
import { ISLANDS, islandDefinition } from '../data/islands';
import { icon } from '../components/icons';
import { asset, button, emptyState, escapeHtml, pageHeading, sectionHeading, stat, textLink } from '../components/ui';

export interface IslandView { inventoryId: string; placementId: string; moving: boolean; grid: boolean; zoom?: number; panX?: number; panY?: number; }
export const defaultIslandView = (): IslandView => ({ inventoryId: '', placementId: '', moving: false, grid: false, zoom: 1, panX: 0, panY: 0 });

interface Layer { id: string; depth: number; x: number; y: number; width: number; height: number; art: string; name: string; placement?: IslandPlacement; }
const starter = [
  { id: 'starter-pine-1', art: 'starter-pine', name: 'Starter pine', x: 194, y: 258, scale: .8, width: 90, height: 125, anchorX: 45, anchorY: 95 },
  { id: 'starter-pine-2', art: 'starter-pine', name: 'Starter pine', x: 231, y: 235, scale: .96, width: 90, height: 125, anchorX: 45, anchorY: 95 },
  { id: 'starter-pine-3', art: 'starter-pine', name: 'Starter pine', x: 257, y: 212, scale: .7, width: 90, height: 125, anchorX: 45, anchorY: 95 },
  { id: 'starter-round-1', art: 'starter-round', name: 'Starter tree', x: 468, y: 254, scale: .84, width: 90, height: 130, anchorX: 45, anchorY: 105 },
  { id: 'starter-round-2', art: 'starter-round', name: 'Starter tree', x: 516, y: 281, scale: .68, width: 90, height: 130, anchorX: 45, anchorY: 105 },
  { id: 'starter-pine-4', art: 'starter-pine', name: 'Starter pine', x: 541, y: 294, scale: .63, width: 90, height: 125, anchorX: 45, anchorY: 95 },
  { id: 'starter-round-3', art: 'starter-round', name: 'Starter tree', x: 247, y: 331, scale: .68, width: 90, height: 130, anchorX: 45, anchorY: 105 },
  { id: 'starter-cottage', art: 'starter-cottage', name: 'Starter cottage', x: 380, y: 320, scale: 1, width: 175, height: 190, anchorX: 85, anchorY: 175 }
];

function layers(state: AppState): Layer[] {
  const result: Layer[] = state.islands.activeId === 'starter' ? starter.map(item => ({ id: item.id, depth: item.y, x: item.x - item.anchorX * item.scale, y: item.y - item.anchorY * item.scale, width: item.width * item.scale, height: item.height * item.scale, art: `./assets/${item.art}.svg`, name: item.name })) : [];
  for (const placement of orderedPlacements(state)) {
    const item = shopItem(placement.itemId); if (!item) continue;
    const point = gridPoint(placement.x, placement.y); const size = item.artSize;
    result.push({ id: placement.id, depth: point.y, x: point.x - size / 2, y: point.y - size * .8, width: size, height: size, art: item.artwork, name: item.name, placement });
  }
  return result.sort((a, b) => a.depth - b.depth || a.x - b.x || a.id.localeCompare(b.id));
}

function tileMarkup(state: AppState, view: IslandView): string {
  const selectedEntry = view.inventoryId ? state.inventory.find(item => item.id === view.inventoryId) : view.moving ? state.island.layout.find(item => item.id === view.placementId) : undefined;
  const previewItem = selectedEntry ? shopItem(selectedEntry.itemId) : undefined;
  return `<g class="island-grid" aria-label="Placement grid">${tiles().map(tile => {
    const point = gridPoint(tile.x, tile.y); const occupied = placementAt(state, tile.x, tile.y); const reserved = reservedTile(tile.x, tile.y, state.islands.activeId);
    const disabled = reserved || Boolean(occupied && occupied.id !== view.placementId);
    const selected = occupied?.id === view.placementId;
    const label = `Tile ${tile.x + 1}, ${tile.y + 1}${reserved ? ' · reserved starter scenery' : occupied ? ` · ${shopItem(occupied.itemId)?.name ?? 'occupied'}` : ' · empty'}`;
    return `<g class="island-tile ${disabled ? 'is-blocked' : ''} ${selected ? 'is-selected' : ''}" data-action="island-tile" data-x="${tile.x}" data-y="${tile.y}" data-disabled="${disabled}" role="button" tabindex="${disabled ? '-1' : '0'}" aria-label="${escapeHtml(label)}" aria-disabled="${disabled}"><path d="M${point.x} ${point.y - 14}l25 14-25 14-25-14Z"/><circle cx="${point.x}" cy="${point.y}" r="2"/>${previewItem && !disabled ? `<image class="tile-preview" href="${asset(previewItem.artwork)}" x="${point.x-previewItem.artSize/2}" y="${point.y-previewItem.artSize*.8}" width="${previewItem.artSize}" height="${previewItem.artSize}" aria-hidden="true"/>` : ''}</g>`;
  }).join('')}</g>`;
}

function scene(state: AppState, view: IslandView): string {
  const selected = state.island.layout.find(item => item.id === view.placementId);
  const selectedItem = selected ? shopItem(selected.itemId) : undefined;
  const selectedPoint = selected ? gridPoint(selected.x, selected.y) : undefined;
  const active = islandDefinition(state.islands.activeId) ?? ISLANDS[0];
  return `<svg class="island-canvas" id="island-canvas" data-theme="${active.theme}" viewBox="${(720-720/(view.zoom??1))/2-(view.panX??0)} ${(540-540/(view.zoom??1))/2-(view.panY??0)} ${720/(view.zoom??1)} ${540/(view.zoom??1)}" role="group" aria-label="Interactive isometric island" data-grid="${view.grid || Boolean(view.inventoryId) || view.moving}"><image class="island-terrain" href="${asset(active.terrain)}" x="0" y="0" width="720" height="540" aria-hidden="true"/><path class="island-water-shimmer" d="M324 314q13-7 27 0m11 7q12-6 24 0m-57 9q9-5 19 0"/>${tileMarkup(state, view)}${layers(state).map(layer => layer.placement ? `<g class="island-decoration ${layer.id === view.placementId ? 'is-selected' : ''}" data-action="island-select" data-id="${escapeHtml(layer.id)}" data-drag-placement="${escapeHtml(layer.id)}" data-item-id="${escapeHtml(layer.placement.itemId)}" data-depth="${layer.depth}" role="button" tabindex="0" aria-label="${escapeHtml(layer.name)} at tile ${layer.placement.x + 1}, ${layer.placement.y + 1}"><image href="${asset(layer.art)}" x="${layer.x}" y="${layer.y}" width="${layer.width}" height="${layer.height}"/><title>${escapeHtml(layer.name)}</title></g>` : `<image class="starter-layer" data-starter="${escapeHtml(layer.id)}" data-depth="${layer.depth}" href="${asset(layer.art)}" x="${layer.x}" y="${layer.y}" width="${layer.width}" height="${layer.height}" aria-hidden="true"/>`).join('')}${selectedPoint && selectedItem ? `<g class="island-selection" aria-hidden="true"><ellipse cx="${selectedPoint.x}" cy="${selectedPoint.y + 3}" rx="${Math.max(23, selectedItem.artSize * .38)}" ry="13"/><path d="M${selectedPoint.x - 8} ${selectedPoint.y + 3}h16m-8-8v16"/></g>` : ''}</svg>`;
}

function inventoryRow(state: AppState, entry: AppState['inventory'][number], index: number, view: IslandView): string {
  const item = shopItem(entry.itemId); if (!item) return '';
  const placement = placementFor(state, entry.id);
  const selected = view.inventoryId === entry.id || view.placementId === placement?.id && Boolean(placement);
  return `<article class="inventory-row ${selected ? 'is-selected' : ''}" data-inventory-id="${escapeHtml(entry.id)}"><span class="inventory-art color--${item.color}"><img src="${asset(item.artwork)}" alt="" width="48" height="48" draggable="false" /></span><div><h3>${escapeHtml(item.name)}${item.repeatable ? ` <small>#${index + 1}</small>` : ''}</h3><p>${placement ? `Placed at tile ${placement.x + 1}, ${placement.y + 1}` : 'Owned · in inventory'}</p></div><button type="button" class="button button--${selected ? 'primary' : 'secondary'}" data-action="${placement ? 'island-select' : 'island-place'}" data-id="${escapeHtml(placement?.id ?? entry.id)}" data-inventory-id="${escapeHtml(entry.id)}" draggable="${!placement}" aria-label="${placement ? 'Select' : 'Place'} ${escapeHtml(item.name)}${item.repeatable ? ` ${index + 1}` : ''}">${icon(placement ? 'island' : 'plus', 17)}<span>${placement ? 'Select' : 'Place'}</span></button></article>`;
}

function islandCollection(state: AppState): string {
  return `<section class="card island-collection"><div class="section-heading"><div><h2>Choose an island</h2><p>Unlock new places with coins earned from habits. Each island keeps its own layout.</p></div><span class="badge">${state.islands.unlockedIds.length} / ${ISLANDS.length} unlocked</span></div><div class="island-collection__grid">${ISLANDS.map(island => {
    const unlocked = state.islands.unlockedIds.includes(island.id); const active = state.islands.activeId === island.id;
    const action = unlocked ? `<button type="button" class="button button--${active ? 'primary' : 'secondary'}" data-action="island-select-world" data-id="${island.id}" ${active ? 'aria-pressed="true" disabled' : ''}>${active ? 'Current island' : 'Visit island'}</button>` : island.price === 0 ? `<button type="button" class="button button--secondary" data-action="island-unlock" data-id="${island.id}" disabled>Free island</button>` : `<button type="button" class="button button--${state.rewards.coins >= island.price ? 'primary' : 'secondary'}" data-action="island-unlock" data-id="${island.id}" data-price="${island.price}">${icon('coins',16)}<span>${state.rewards.coins >= island.price ? `Unlock · ${island.price.toLocaleString()} coins` : `Need ${(island.price - state.rewards.coins).toLocaleString()} more`}</span></button>`;
    return `<article class="island-choice ${active ? 'is-active' : ''} ${unlocked ? 'is-unlocked' : 'is-locked'}" data-island-id="${island.id}"><img src="${asset(island.terrain)}" alt="" loading="lazy" /><div><span class="eyebrow">${unlocked ? active ? island.price===0 ? 'FREE · ACTIVE' : 'ACTIVE' : island.price===0 ? 'FREE · UNLOCKED' : 'UNLOCKED' : `COST · ${island.price.toLocaleString()} COINS`}</span><h3>${escapeHtml(island.name)}</h3><p>${escapeHtml(island.description)}</p>${action}</div></article>`;
  }).join('')}</div></section>`;
}

export function islandScreen(state: AppState, view: IslandView = defaultIslandView()): string {
  const level = levelProgress(state.rewards.xp, state.rewards.config).level;
  const selected = state.island.layout.find(item => item.id === view.placementId);
  const selectedInventory = state.inventory.find(item => item.id === view.inventoryId);
  const item = selected ? shopItem(selected.itemId) : selectedInventory ? shopItem(selectedInventory.itemId) : undefined;
  const counts = new Map<string, number>();
  return `${pageHeading('YOUR LITTLE WORLD', 'My Island', 'A quiet place for a little everyday growth.', `<div class="button-row">${button('View Island', 'world-open', 'walk')}${button('Rename', 'rename-island', 'edit', 'secondary')}</div>`)}${islandCollection(state)}<section class="island-scene card"><div class="island-scene__header"><div><span class="badge">${icon('leaf', 16)} ${escapeHtml((islandDefinition(state.islands.activeId) ?? ISLANDS[0]).name.toUpperCase())}</span><h2>${escapeHtml(state.island.name)}</h2><p>Every big world starts with a little green.</p></div><span class="island-scene__level" data-island-level="${level}">${String(level).padStart(2, '0')}<span>LEVEL</span></span></div><div class="island-stage">${scene(state, view)}<div class="island-zoom" role="group" aria-label="Island view controls"><button type="button" data-action="island-zoom-out" aria-label="Zoom out">−</button><button type="button" data-action="island-zoom-reset" aria-label="Reset zoom">Reset view</button><button type="button" data-action="island-zoom-in" aria-label="Zoom in">+</button></div></div><div class="island-scene__footer"><span>${icon('sun', 18)} Daylight view</span><span>${icon('lock', 17)} Saved on this device</span></div></section><section class="island-cta"><div class="island-cta__copy"><h2>${icon('walk', 20)} Open your world</h2><p>Full-screen landscape view: walk the islands, tend your fields and gather materials.</p></div>${button('View Island', 'world-open', 'arrow')}</section><section class="stats-grid island-economy" aria-label="Island progress and ownership">${stat(level, 'Current level', 'trophy', 'green')}${stat(state.rewards.coins, 'Coins', 'coins', 'yellow')}${stat(state.inventory.length, 'Owned items', 'shop', 'blue')}</section><section class="card island-controls"><div class="section-heading"><div><h2>Make it yours</h2><p>${state.island.layout.length} placed · ${state.inventory.length - state.island.layout.length} in inventory</p></div><button type="button" class="button button--secondary" data-action="island-grid" aria-pressed="${view.grid || Boolean(view.inventoryId) || view.moving}">${icon('grid', 18)}<span>${view.grid || view.inventoryId || view.moving ? 'Hide grid' : 'Show grid'}</span></button></div>${item ? `<div class="island-selection-panel"><span class="inventory-art color--${item.color}"><img src="${asset(item.artwork)}" alt="" width="48" height="48" /></span><div><h3>${escapeHtml(item.name)}</h3><p>${view.moving ? 'Tap an empty tile to move this decoration.' : selected ? `Selected at tile ${selected!.x + 1}, ${selected!.y + 1}.` : 'Tap an empty tile to place this decoration.'}</p></div><div class="button-row">${selected ? `${button(view.moving ? 'Moving…' : 'Move', 'island-move', 'move', 'secondary', `data-id="${escapeHtml(selected.id)}" ${view.moving ? 'disabled' : ''}`)}${button('Remove', 'island-remove', 'trash', 'danger', `data-id="${escapeHtml(selected.id)}"`)}` : ''}${button('Cancel', 'island-cancel', 'close', 'ghost')}</div></div>` : `<p class="island-hint">Tap a decoration to select it. Use Place, then tap an empty tile. Removing returns it to inventory.</p>`}</section><section class="card inventory-card">${sectionHeading('Your decorations', 'Owned items stay yours, even when removed from the island.', textLink('Shop', 'go-shop'))}${state.inventory.length ? `<div class="inventory-list">${state.inventory.map(entry => { const index = counts.get(entry.itemId) ?? 0; counts.set(entry.itemId, index + 1); return inventoryRow(state, entry, index, view); }).join('')}</div>` : emptyState('A little room to grow', 'Buy a decoration with earned coins, then place it here. Starter scenery is included for free.', 'shop', button('Explore the shop', 'go-shop', 'shop', 'secondary'))}</section><section class="stats-grid">${stat(state.habits.length, 'Habits planted', 'sprout', 'green')}${stat(totalCheckIns(state), 'Check-ins', 'check', 'peach')}${stat(activeDates(state).size, 'Days showing up', 'calendar', 'blue')}</section><section class="card island-guide">${sectionHeading('Room to grow', 'Your island is a foundation, not a finished world.')}<p>Earn XP and coins from scheduled habits. Placing, moving and removing decorations awards no XP or coins. The starter cottage, trees and pond are scenery, not shop inventory.</p><div class="button-row">${button('Explore the shop', 'go-shop', 'shop', 'secondary')}${textLink('Island guide', 'show-guide')}</div></section>`;
}
