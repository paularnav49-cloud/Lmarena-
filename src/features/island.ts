import type { AppState, IslandPlacement } from '../types';
import { activeDates, totalCheckIns } from '../data/state';
import { gridPoint, orderedPlacements, placementAt, placementFor, reservedTile, tiles } from '../data/island';
import { levelProgress } from '../data/rewards';
import { catalogueItem } from '../data/catalogue';
import { ISLANDS, islandDefinition } from '../data/islands';
import { currentPhase, currentWeather, petById, livingIslandControls, petPlacementError } from '../data/living';
import { cropState, farmPlots, formatDuration, nodeState, positionedNodes, RESOURCES, work, worldBlockedTile } from '../data/world';
import { resourceHud, islandWorkPanel } from './work';
import { icon } from '../components/icons';
import { asset, button, emptyState, escapeHtml, pageHeading, sectionHeading, stat, textLink } from '../components/ui';

export interface IslandView { inventoryId: string; placementId: string; moving: boolean; grid: boolean; zoom?: number; panX?: number; panY?: number; viewer?: boolean; placingPetId?: string; petTarget?: {x:number;y:number}; }
export const defaultIslandView = (): IslandView => ({ inventoryId: '', placementId: '', moving: false, grid: false, zoom: 1, panX: 0, panY: 0, viewer: false });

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
    const item = catalogueItem(placement.itemId); if (!item) continue;
    const point = gridPoint(placement.x, placement.y); const size = item.artSize;
    result.push({ id: placement.id, depth: point.y, x: point.x - size / 2, y: point.y - size * .8, width: size, height: size, art: item.artwork, name: item.name, placement });
  }
  return result.sort((a, b) => a.depth - b.depth || a.x - b.x || a.id.localeCompare(b.id));
}

function tileMarkup(state: AppState, view: IslandView): string {
  const selectedEntry = view.inventoryId ? state.inventory.find(item => item.id === view.inventoryId) : view.moving ? state.island.layout.find(item => item.id === view.placementId) : undefined;
  const previewItem = selectedEntry ? catalogueItem(selectedEntry.itemId) : undefined;
  return `<g class="island-grid" aria-label="Placement grid">${tiles().map(tile => {
    const point = gridPoint(tile.x, tile.y); const occupied = placementAt(state, tile.x, tile.y); const reserved = reservedTile(tile.x, tile.y, state.islands.activeId);
    const petOccupied = Boolean(view.placingPetId && (state.pets.placements[state.islands.activeId]??[]).some(p=>p.petId!==view.placingPetId&&p.x===tile.x&&p.y===tile.y));
    const disabled = reserved || worldBlockedTile(state, tile.x, tile.y) || Boolean(occupied && occupied.id !== view.placementId) || petOccupied;
    const selected = occupied?.id === view.placementId;
    const label = `Tile ${tile.x + 1}, ${tile.y + 1}${reserved ? ' · reserved starter scenery' : worldBlockedTile(state, tile.x, tile.y) ? ' · farmland or resource node' : occupied ? ` · ${catalogueItem(occupied.itemId)?.name ?? 'occupied'}` : petOccupied ? ' · companion occupied' : ' · empty'}`;
    return `<g class="island-tile ${disabled ? 'is-blocked' : ''} ${selected ? 'is-selected' : ''}" data-action="island-tile" data-x="${tile.x}" data-y="${tile.y}" data-disabled="${disabled}" role="button" tabindex="${disabled ? '-1' : '0'}" aria-label="${escapeHtml(label)}" aria-disabled="${disabled}"><path d="M${point.x} ${point.y - 14}l25 14-25 14-25-14Z"/><circle cx="${point.x}" cy="${point.y}" r="2"/>${previewItem && !disabled ? `<image class="tile-preview" href="${asset(previewItem.artwork)}" x="${point.x-previewItem.artSize/2}" y="${point.y-previewItem.artSize*.8}" width="${previewItem.artSize}" height="${previewItem.artSize}" aria-hidden="true"/>` : ''}</g>`;
  }).join('')}</g>`;
}

function weatherOverlay(state:AppState):string {
  const phase=currentPhase(state), weather=currentWeather(state);
  const rain=weather==='rain'?Array.from({length:18},(_,i)=>`<path class="weather-drop drop-${i%6}" d="M${24+i*39} ${-20-(i%4)*65}l-11 29"/>`).join(''):'';
  const snow=weather==='snowfall'?Array.from({length:22},(_,i)=>`<circle class="weather-flake flake-${i%5}" cx="${20+i*31}" cy="${(i*53)%510}" r="${2+i%3}"/>`).join(''):'';
  const leaves=weather==='falling-leaves'?Array.from({length:9},(_,i)=>`<path class="weather-leaf leaf-${i%4}" d="M${35+i*78} ${(i*61)%490}q14-17 29-3q-6 19-29 3Zm13 1 12 2"/>`).join(''):'';
  const fog=weather==='fog'?'<g class="weather-mist"><path d="M-40 260q115-45 240 0t240 0 240 0 120 0"/><path d="M-20 348q125-38 250 0t250 0 250 0"/><path d="M-50 430q115-40 240 0t240 0 240 0 120 0"/></g>':'';
  const stars=phase==='night'?'<g class="world-stars"><circle cx="86" cy="82" r="3"/><circle cx="154" cy="118" r="2"/><circle cx="238" cy="74" r="2.5"/><circle cx="488" cy="91" r="3"/><circle cx="580" cy="139" r="2"/><circle cx="632" cy="74" r="1.7"/></g>':'';
  const windowGlow=phase==='night'&&state.islands.activeId==='starter'?'<g class="window-glows"><rect x="357" y="239" width="17" height="23" rx="3"/><rect x="404" y="241" width="17" height="24" rx="3"/></g>':'';
  return `<g class="world-atmosphere" aria-hidden="true"><rect class="atmosphere-tint" x="0" y="0" width="720" height="540"/>${phase==='morning'?'<ellipse class="sunrise-glow" cx="190" cy="80" rx="260" ry="170"/>':''}${weather==='sunshine'?'<circle class="weather-sun" cx="620" cy="90" r="32"/>':''}${stars}${windowGlow}${rain}${snow}${leaves}${fog}</g>`;
}


function workMarkers(state: AppState): string {
  const plots = state.islands.activeId === 'starter' ? farmPlots(state) : [];
  const nodes = positionedNodes(state, state.islands.activeId);
  if (!plots.length && !nodes.length) return '';
  const plotMarkup = plots.map(plot => {
    const point = gridPoint(plot.x, plot.y);
    const status = cropState(plot);
    const crop = plot.crop ? cropState(plot).label : '';
    const action = status.state === 'planted' ? 'water' : status.state === 'ready' ? 'harvest' : '';
    const glyph = status.state === 'empty' ? '🟫' : plot.crop === 'wheat' ? '🌾' : plot.crop === 'carrot' ? '🥕' : '🎃';
    const label = status.state === 'empty' ? `Empty plot at tile ${plot.x + 1}, ${plot.y + 1}` : `${crop} at tile ${plot.x + 1}, ${plot.y + 1}`;
    return `<g class="work-marker work-marker--plot ${status.state} ${action ? 'is-actionable' : ''}" data-action="work-tap" data-kind="plot" data-id="${plot.id}" data-step="${action}" role="button" tabindex="${action ? '0' : '-1'}" aria-label="${escapeHtml(label)}"><text x="${point.x}" y="${point.y - 4}" text-anchor="middle" aria-hidden="true">${glyph}</text>${status.state === 'growing' || status.state === 'ready' ? `<text class="work-marker__label" x="${point.x}" y="${point.y + 10}" text-anchor="middle">${escapeHtml(status.state === 'ready' ? 'Ready' : formatDuration(status.remainingMs))}</text>` : ''}</g>`;
  }).join('');
  const nodeMarkup = nodes.map(node => {
    const point = gridPoint(node.x, node.y);
    const status = nodeState(state, node);
    const glyph = node.kind === 'tree' ? '🌳' : node.kind === 'deposit' ? '🪨' : node.kind === 'crystal' ? '💎' : node.kind === 'hole' ? '🕳️' : '⛏️';
    return `<g class="work-marker work-marker--node ${status.ready ? 'is-ready' : 'is-resting'}" data-action="work-tap" data-kind="node" data-id="${node.islandId}:${node.id}" data-step="collect" role="button" tabindex="${status.ready ? '0' : '-1'}" aria-label="${escapeHtml(node.name)} at tile ${node.x + 1}, ${node.y + 1}${status.ready ? '' : ', resting'}"><text x="${point.x}" y="${point.y - 4}" text-anchor="middle" aria-hidden="true">${glyph}</text><text class="work-marker__label" x="${point.x}" y="${point.y + 10}" text-anchor="middle">${status.ready ? escapeHtml(node.name.split(' ')[0]) : formatDuration(status.remainingMs)}</text></g>`;
  }).join('');
  return `<g class="work-markers" aria-label="Farmland and resource nodes">${plotMarkup}${nodeMarkup}</g>`;
}

function scene(state: AppState, view: IslandView, viewer=false): string {
  const selected = state.island.layout.find(item => item.id === view.placementId);
  const selectedItem = selected ? catalogueItem(selected.itemId) : undefined;
  const selectedPoint = selected ? gridPoint(selected.x, selected.y) : undefined;
  const active = islandDefinition(state.islands.activeId) ?? ISLANDS[0];
  const cameraZoom=viewer?(view.zoom??1):1, w=720/cameraZoom,h=540/cameraZoom;
  const camera=`${(720-w)/2-(viewer?(view.panX??0):0)} ${(540-h)/2-(viewer?(view.panY??0):0)} ${w} ${h}`;
  const placeError=view.placingPetId&&view.petTarget?petPlacementError(state,view.placingPetId,view.petTarget.x,view.petTarget.y):'';
  return `<svg class="island-canvas ${viewer?'island-canvas--viewer':''}" id="island-canvas" data-viewer="${viewer}" data-theme="${active.theme}" data-upgrade="${state.world.upgrades[state.islands.activeId]??1}" data-phase="${currentPhase(state)}" data-weather="${currentWeather(state)}" viewBox="${camera}" preserveAspectRatio="${viewer?'none':'xMidYMid meet'}" role="group" aria-label="${viewer?'Full-screen island viewer':'Island preview'}" data-grid="${view.grid || Boolean(view.inventoryId) || view.moving || Boolean(view.placingPetId)}"><image class="island-terrain" href="${asset(active.terrain)}" x="0" y="0" width="720" height="540" aria-hidden="true"/><path class="island-water-shimmer" d="M324 314q13-7 27 0m11 7q12-6 24 0m-57 9q9-5 19 0"/>${tileMarkup(state, view)}${layers(state).map(layer => layer.placement ? `<g class="island-decoration ${layer.id === view.placementId ? 'is-selected' : ''}" data-action="island-select" data-id="${escapeHtml(layer.id)}" ${viewer?`data-drag-placement="${escapeHtml(layer.id)}"`:''} data-item-id="${escapeHtml(layer.placement.itemId)}" data-depth="${layer.depth}" role="button" tabindex="0" aria-label="${escapeHtml(layer.name)} at tile ${layer.placement.x + 1}, ${layer.placement.y + 1}"><image href="${asset(layer.art)}" x="${layer.x}" y="${layer.y}" width="${layer.width}" height="${layer.height}"/><title>${escapeHtml(layer.name)}</title></g>` : `<image class="starter-layer" data-starter="${escapeHtml(layer.id)}" data-depth="${layer.depth}" href="${asset(layer.art)}" x="${layer.x}" y="${layer.y}" width="${layer.width}" height="${layer.height}" aria-hidden="true"/>`).join('')}${(state.pets.placements[state.islands.activeId]??[]).map((pet,i)=>{const point=gridPoint(pet.x,pet.y),def=petById(pet.petId);return def?`<text class="island-pet pet-wander-${i%3}" x="${point.x}" y="${point.y-7}" text-anchor="middle" aria-label="${def.name}">${def.emoji}</text>`:''}).join('')}${workMarkers(state)}${view.placingPetId?(()=>{const point=view.petTarget?gridPoint(view.petTarget.x,view.petTarget.y):{x:0,y:0},pet=petById(view.placingPetId);return pet?`<text class="pet-placement-preview ${placeError?'is-invalid':''}" x="${point.x}" y="${point.y-8}" style="display:${view.petTarget?'block':'none'}" text-anchor="middle" aria-label="Preview ${pet.name}">${pet.emoji}</text>`:''})():''}${selectedPoint && selectedItem ? `<g class="island-selection" aria-hidden="true"><ellipse cx="${selectedPoint.x}" cy="${selectedPoint.y + 3}" rx="${Math.max(23, selectedItem.artSize * .38)}" ry="13"/><path d="M${selectedPoint.x - 8} ${selectedPoint.y + 3}h16m-8-8v16"/></g>` : ''}${weatherOverlay(state)}</svg>`;
}

function viewerPetControls(state:AppState,view:IslandView):string {
 const placed=state.pets.placements[state.islands.activeId]??[];
 const chosen=petById(view.placingPetId??'');
 const preview=view.petTarget?`<div class="viewer-placement-confirm"><span>${view.petTarget.x+1}, ${view.petTarget.y+1} ${chosen?.name??'companion'}${petPlacementError(state,view.placingPetId??'',view.petTarget.x,view.petTarget.y)?' · spot unavailable':''}</span><button class="button button--primary" data-action="viewer-pet-confirm" ${!chosen||Boolean(petPlacementError(state,chosen.id,view.petTarget.x,view.petTarget.y))?'disabled':''}>Confirm</button><button class="button button--secondary" data-action="viewer-pet-cancel">Cancel</button></div>`:'';
 return `<section class="viewer-pet-tray"><div class="viewer-pet-tray__head"><strong>Companions · ${(state.pets.owned.length)} owned</strong><small>${view.placingPetId?'Tap or drag to choose a tile, then confirm.':'Select a companion to place or reposition.'}</small></div>${preview}${state.pets.owned.length?`<div class="viewer-pet-list">${state.pets.owned.map(id=>{const p=petById(id)!;const isPlaced=placed.some(x=>x.petId===id),selected=view.placingPetId===id;return `<article class="viewer-pet-item ${selected?'is-selected':''}"><span>${p.emoji}</span><strong>${p.name}</strong><button class="button button--${selected?'primary':'secondary'}" data-action="viewer-pet-select" data-id="${id}">${selected?'Selected':isPlaced?'Reposition':'Place'}</button>${isPlaced?`<button class="text-link" data-action="viewer-pet-remove" data-id="${id}">Remove</button>`:''}</article>`}).join('')}</div>`:`<p>No companions yet. Adopt one in My Island → Companions.</p>`}</section>`;
}

export function islandViewerScreen(state:AppState,view:IslandView):string {
 const active=islandDefinition(state.islands.activeId)??ISLANDS[0];
 return `<section class="island-viewer" aria-label="Island Viewer"><header class="island-viewer__top"><button class="button button--secondary" data-action="viewer-back" aria-label="Back to My Island">← <span>Back</span></button><div><strong>${escapeHtml(state.island.name)}</strong><small>${escapeHtml(active.name)} · ${currentPhase(state)} · ${currentWeather(state)}</small></div><div class="island-viewer__zoom"><button type="button" data-action="island-zoom-out" aria-label="Zoom out">−</button><button type="button" data-action="island-zoom-reset" aria-label="Reset view">Reset</button><button type="button" data-action="island-zoom-in" aria-label="Zoom in">+</button></div></header><div class="island-viewer__stage">${scene(state,view,true)}</div>${viewerPetControls(state,view)}</section>`;
}

function inventoryRow(state: AppState, entry: AppState['inventory'][number], index: number, view: IslandView): string {
  const item = catalogueItem(entry.itemId); if (!item) return '';
  const placement = placementFor(state, entry.id);
  const selected = view.inventoryId === entry.id || view.placementId === placement?.id && Boolean(placement);
  return `<article class="inventory-row ${selected ? 'is-selected' : ''}" data-inventory-id="${escapeHtml(entry.id)}"><span class="inventory-art color--${item.color}"><img src="${asset(item.artwork)}" alt="" width="48" height="48" draggable="false" /></span><div><h3>${escapeHtml(item.name)}${item.repeatable ? ` <small>#${index + 1}</small>` : ''}</h3><p>${placement ? `Placed at tile ${placement.x + 1}, ${placement.y + 1}` : 'Owned · in inventory'}</p></div><button type="button" class="button button--${selected ? 'primary' : 'secondary'}" data-action="${placement ? 'island-select' : 'island-place'}" data-id="${escapeHtml(placement?.id ?? entry.id)}" data-inventory-id="${escapeHtml(entry.id)}" draggable="${!placement}" aria-label="${placement ? 'Select' : 'Place'} ${escapeHtml(item.name)}${item.repeatable ? ` ${index + 1}` : ''}">${icon(placement ? 'island' : 'plus', 17)}<span>${placement ? 'Select' : 'Place'}</span></button></article>`;
}

function islandCollection(state: AppState): string {
  return `<section class="card island-collection"><div class="section-heading"><div><h2>Choose an island</h2><p>Unlock new places with coins earned from habits. Each island keeps its own layout.</p></div><span class="badge">${state.islands.unlockedIds.length} / ${ISLANDS.length} unlocked</span></div><div class="island-collection__grid">${ISLANDS.map(island => {
    const unlocked = state.islands.unlockedIds.includes(island.id); const active = state.islands.activeId === island.id;
    const action = unlocked ? `<button type="button" class="button button--${active ? 'primary' : 'secondary'}" data-action="island-select-world" data-id="${island.id}" ${active ? 'aria-pressed="true" disabled' : ''}>${active ? 'Current island' : 'Visit island'}</button>` : island.price === 0 ? `<button type="button" class="button button--secondary" data-action="island-unlock" data-id="${island.id}" disabled>Free island</button>` : `<button type="button" class="button button--${state.rewards.coins >= island.price ? 'primary' : 'secondary'}" data-action="island-unlock" data-id="${island.id}" data-price="${island.price}">${icon('coins',16)}<span>${state.rewards.coins >= island.price ? `Unlock · ${island.price.toLocaleString()} coins` : `Need ${(island.price - state.rewards.coins).toLocaleString()} more`}</span></button>`;
    return `<article class="island-choice ${active ? 'is-active' : ''} ${unlocked ? 'is-unlocked' : 'is-locked'}" data-island-id="${island.id}"><img src="${asset(island.terrain)}" alt="" loading="lazy" /><div><span class="eyebrow">${unlocked ? active ? island.price===0 ? 'FREE · ACTIVE' : 'ACTIVE' : island.price===0 ? 'FREE · UNLOCKED' : 'UNLOCKED' : `COST · ${island.price.toLocaleString()} COINS`}</span><h3>${escapeHtml(island.name)}</h3><p>${escapeHtml(island.description)}</p><p class="island-choice__level">${unlocked?`Island upgrade ${state.world.upgrades[island.id]??1} / 5 · ${(state.islands.layouts[island.id]??[]).length} decorations`: 'Locked · unlock to visit'}</p>${action}</div></article>`;
  }).join('')}</div></section>`;
}

export function islandScreen(state: AppState, view: IslandView = defaultIslandView()): string {
  const level = levelProgress(state.rewards.xp, state.rewards.config).level;
  const selected = state.island.layout.find(item => item.id === view.placementId);
  const selectedInventory = state.inventory.find(item => item.id === view.inventoryId);
  const item = selected ? catalogueItem(selected.itemId) : selectedInventory ? catalogueItem(selectedInventory.itemId) : undefined;
  const counts = new Map<string, number>();
  return `${pageHeading('YOUR LITTLE WORLD', 'My Island', 'A quiet place for a little everyday growth.', button('Rename', 'rename-island', 'edit', 'secondary'))}${islandCollection(state)}<section class="island-scene card island-scene--${currentPhase(state)} island-scene--weather-${currentWeather(state)}"><div class="island-scene__header"><div><span class="badge">${icon('leaf', 16)} ${escapeHtml((islandDefinition(state.islands.activeId) ?? ISLANDS[0]).name.toUpperCase())}</span><h2>${escapeHtml(state.island.name)}</h2><p>Every big world starts with a little green.</p></div><span class="island-scene__level" data-island-level="${level}">${String(level).padStart(2, '0')}<span>HABIT LEVEL</span></span></div><div class="island-stage">${scene(state, view)}</div><div class="island-scene__footer"><span>${icon('sun', 18)} ${currentPhase(state)} · ${currentWeather(state)}</span><span>${icon('lock', 17)} Saved on this device</span></div></section><div class="viewer-launch"><button type="button" class="button button--primary" data-action="view-island">${icon('island',19)}<span>View Island</span></button><p>Open the immersive viewer to walk the island, look around and place objects.</p></div>${resourceHud(state)}${islandWorkPanel(state)}${livingIslandControls(state)}<section class="stats-grid island-economy" aria-label="Island progress and ownership">${stat(level, 'Current level', 'trophy', 'green')}${stat(state.rewards.coins, 'Coins', 'coins', 'yellow')}${stat(state.inventory.length, 'Owned items', 'shop', 'blue')}</section><section class="card island-controls"><div class="section-heading"><div><h2>Make it yours</h2><p>${state.island.layout.length} placed · ${state.inventory.length - state.island.layout.length} in the satchel (${state.inventory.length} owned)</p></div><button type="button" class="button button--secondary" data-action="island-grid" aria-pressed="${view.grid || Boolean(view.inventoryId) || view.moving}">${icon('grid', 18)}<span>${view.grid || view.inventoryId || view.moving ? 'Hide grid' : 'Show grid'}</span></button></div>${item ? `<div class="island-selection-panel"><span class="inventory-art color--${item.color}"><img src="${asset(item.artwork)}" alt="" width="48" height="48" /></span><div><h3>${escapeHtml(item.name)}</h3><p>${view.moving ? 'Tap an empty tile to move this decoration.' : selected ? `Selected at tile ${selected!.x + 1}, ${selected!.y + 1}.` : 'Tap an empty tile to place this decoration.'}</p></div><div class="button-row">${selected ? `${button(view.moving ? 'Moving…' : 'Move', 'island-move', 'move', 'secondary', `data-id="${escapeHtml(selected.id)}" ${view.moving ? 'disabled' : ''}`)}${button('Remove', 'island-remove', 'trash', 'danger', `data-id="${escapeHtml(selected.id)}"`)}` : ''}${button('Cancel', 'island-cancel', 'close', 'ghost')}</div></div>` : `<p class="island-hint">Tap a decoration to select it. Use Place, then tap an empty tile. Removing returns it to inventory.</p>`}</section><section class="card inventory-card">${sectionHeading('Your decorations', 'Owned items stay yours, even when removed from the island.', textLink('Shop', 'go-shop'))}${state.inventory.length ? `<div class="inventory-list">${state.inventory.map(entry => { const index = counts.get(entry.itemId) ?? 0; counts.set(entry.itemId, index + 1); return inventoryRow(state, entry, index, view); }).join('')}</div>` : emptyState('A little room to grow', 'Buy a decoration with earned coins, then place it here. Starter scenery is included for free.', 'shop', button('Explore the shop', 'go-shop', 'shop', 'secondary'))}</section><section class="stats-grid">${stat(state.habits.length, 'Habits planted', 'sprout', 'green')}${stat(totalCheckIns(state), 'Check-ins', 'check', 'peach')}${stat(activeDates(state).size, 'Days showing up', 'calendar', 'blue')}</section><section class="card island-guide">${sectionHeading('Room to grow', 'Your island is a foundation, not a finished world.')}<p>Earn XP and coins from scheduled habits. Placing, moving and removing decorations awards no XP or coins. The starter cottage, trees and pond are scenery, not shop inventory.</p><div class="button-row"><button class="button button--secondary" data-action="go-achievements">Achievements</button><button class="button button--secondary" data-action="go-missions">Daily missions</button>${button('Explore the shop', 'go-shop', 'shop', 'secondary')}${textLink('Island guide', 'show-guide')}</div></section>`;
}

export function gameModeScreen(state:AppState,view:IslandView=defaultIslandView()):string { const active=islandDefinition(state.islands.activeId)??ISLANDS[0]; return `<section class="game3d" data-pet-id="${escapeHtml(view.placingPetId??'')}" aria-label="Third-person island game"><canvas aria-label="3D island scene"></canvas><div class="game-hud"><button type="button" class="game-exit" data-game-action="exit">← Exit</button><button type="button" class="game-camera-reset" data-game-action="camera-reset" aria-label="Reset camera">◎</button><button type="button" class="game-inventory-toggle" data-game-action="inventory-toggle">Bag</button><button type="button" class="game-help" data-game-action="help" aria-label="Show controls">?</button><div class="game-title">${escapeHtml(state.island.name)} <small>${escapeHtml(active.name)} · ${currentPhase(state)} · ${currentWeather(state)}</small></div><div class="game-resources" aria-label="Carried resources">${RESOURCES.map(resource=>`<span class="game-resource">${resource.emoji}<b>${work(state).resources[resource.id]??0}</b></span>`).join('')}<span class="game-resource game-resource--energy">⚡<b>${work(state).energy}</b></span></div><div class="game-tutorial">Move with the left stick · drag right side to look · tap a nearby placed object twice to interact</div><div class="game-pet-controls ${view.placingPetId?'show':''}"><span>Choose a clear tile for your companion</span><button data-game-action="pet-confirm">Place companion</button><button data-game-action="pet-cancel">Cancel</button></div><div class="game-place-controls"><span class="game-placement-status">Placement preview</span><button data-game-action="place">Place</button><button data-game-action="cancel-place">Cancel</button></div><div class="game-menu"><strong>Object</strong><button data-game-action="resume">Resume</button><button data-game-action="relocate">Place in another place</button><button data-game-action="remove">Remove</button></div><div class="game-joystick"><span class="game-knob"></span></div><div class="game-look" aria-label="Swipe right half to rotate camera"></div></div><div class="game-inventory" aria-label="Unplaced item inventory"></div><span class="game-hint">Drag left joystick to move · swipe right side to look · double-tap nearby object</span></section>` }
