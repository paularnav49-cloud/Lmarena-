import type { AppState, InventoryItem, ResourceId } from '../types';
import { catalogueItem } from '../data/catalogue';
import { islandDefinition } from '../data/islands';
import { escapeHtml, sectionHeading, emptyState, asset } from '../components/ui';
import { icon } from '../components/icons';
import { itemLedger, locationOf } from '../data/inventory';
import {
  CROPS, EXCHANGES, EXPEDITIONS, INSTANCE_MAX_LEVEL, MARKET_DECORATIONS, RECIPES, RESOURCES, TRANSFORM_COST,
  activeExpedition, canAfford, cropById, cropState, expeditionComplete, farmPlots, formatDuration, instanceUpgradeCost,
  missingText, nodeState, nodesFor, resourceEmoji, resourceName, transformTarget, unlockedIslands, work, ENERGY_CAP, type NodeDefinition
} from '../data/world';

// Batch 12 island work UI: resource HUD, farmland, gathering, market, fishing/excavation, expeditions,
// the forge, the crystal forge and fast travel. Every control dispatches one work action; there is no
// placeholder button and every disabled control states why.

const amount = (state: AppState, id: ResourceId): number => work(state).resources[id] ?? 0;

export function resourceHud(state: AppState): string {
  const energy = work(state).energy;
  return `<section class="card resource-hud" aria-label="Resource satchel">
    <div class="resource-chips">${RESOURCES.map(resource => `<span class="resource-chip resource-${resource.id}" title="${escapeHtml(resource.name)}">${resource.emoji}<b>${amount(state, resource.id)}</b><small>${escapeHtml(resource.short)}</small></span>`).join('')}</div>
    <div class="resource-meta"><span>${icon('sprout', 16)} ${work(state).counts.planted} planted · ${work(state).counts.harvested} harvested</span><span>${icon('leaf', 16)} ${work(state).counts.gathered} gathered</span><span>${icon('crystal', 16)} ${energy} / ${ENERGY_CAP} energy</span></div>
  </section>`;
}

function plotCard(plot: ReturnType<typeof farmPlots>[number]): string {
  const status = cropState(plot);
  const crop = plot.crop ? cropById(plot.crop) : undefined;
  const stageNames = crop ? crop.stages : [];
  const actions = status.state === 'empty'
    ? `<div class="crop-picker">${CROPS.map(choice => `<button type="button" class="button button--secondary" data-action="work-plant" data-plot="${plot.id}" data-crop="${choice.id}">${choice.emoji} ${choice.name}<small>${formatDuration(choice.growMinutes * 60_000)}</small></button>`).join('')}</div>`
    : status.state === 'planted'
      ? `<button type="button" class="button button--primary" data-action="work-water" data-plot="${plot.id}">${icon('water', 17)}<span>Water</span></button>`
      : status.state === 'growing'
        ? `<button type="button" class="button button--secondary" disabled>${formatDuration(status.remainingMs)} left</button>`
        : `<button type="button" class="button button--primary" data-action="work-harvest" data-plot="${plot.id}">${icon('sprout', 17)}<span>Harvest ${crop?.yield ?? 0} ${crop?.name.toLowerCase() ?? ''}</span></button>`;
  return `<article class="farm-plot farm-plot--${status.state}">
    <div class="farm-plot__head"><span class="farm-plot__tile">Tile ${plot.x + 1}, ${plot.y + 1}</span><span class="badge">${crop ? escapeHtml(crop.name) : 'Empty'}</span></div>
    <div class="farm-plot__art" aria-hidden="true"><span class="crop-${plot.crop || 'none'} stage-${status.stage}">${crop ? crop.emoji : '🟫'}</span></div>
    <p class="farm-plot__status">${escapeHtml(status.label)}</p>
    ${stageNames.length ? `<p class="farm-plot__stages">${stageNames.map((name, index) => `<span class="${index <= status.stage ? 'is-on' : ''}">${escapeHtml(name)}</span>`).join('')}</p>` : ''}
    ${actions}
  </article>`;
}

function farmPanel(state: AppState): string {
  const plots = farmPlots(state);
  return `<section class="card island-work farm-work" aria-label="Farmland">
    ${sectionHeading('Farmland', 'Six plots on the home island. Plant, water, wait, then harvest — growth is saved as timestamps.')}
    <div class="farm-grid">${plots.map(plot => plotCard(plot)).join('')}</div>
    <p class="field-hint">Crops never wither and planting is free. Each eligible habit completion shortens every growing plot by 30 minutes, once per habit per day.</p>
  </section>`;
}

function nodeRow(state: AppState, node: NodeDefinition): string {
  const status = nodeState(state, node);
  const yields = Object.entries(node.yields).map(([key, value]) => `${value} ${resourceName(key as ResourceId)}`).join(' + ');
  const label = node.kind === 'hole' ? 'Cast' : node.kind === 'dig' ? 'Dig' : 'Collect';
  return `<article class="node-row ${status.ready ? 'is-ready' : 'is-resting'}">
    <span class="node-art" aria-hidden="true">${node.kind === 'tree' ? '🌳' : node.kind === 'deposit' ? '🪨' : node.kind === 'crystal' ? '💎' : node.kind === 'hole' ? '🕳️' : '⛏️'}</span>
    <div class="node-copy"><strong>${escapeHtml(node.name)}</strong><small>Tile ${node.x + 1}, ${node.y + 1} · ${yields}</small></div>
    ${status.ready
      ? `<button type="button" class="button button--primary" data-action="work-collect" data-node="${node.islandId}:${node.id}">${label}</button>`
      : `<button type="button" class="button button--secondary" disabled>${formatDuration(status.remainingMs)}</button>`}
  </article>`;
}

function gatherPanel(state: AppState): string {
  const nodes = nodesFor('forest');
  return `<section class="card island-work" aria-label="Forest resources">
    ${sectionHeading('Resource collection', 'Marked trees and pale stone deposits stand away from ordinary scenery. Each one rests for four hours after a collection.')}
    <div class="node-list">${nodes.map(node => nodeRow(state, node)).join('')}</div>
  </section>`;
}

function marketPanel(state: AppState): string {
  const coins = state.rewards.coins;
  return `<section class="card island-work" aria-label="Desert marketplace">
    ${sectionHeading('Marketplace', 'Trade crops and fish for timber and stone, or buy desert decorations with coins. Trades are one-way.')}
    <div class="work-columns">
      <div><h3 class="work-subtitle">Exchange</h3><div class="node-list">${EXCHANGES.map(exchange => {
        const affordable = canAfford(state, exchange.give);
        return `<article class="node-row ${affordable ? 'is-ready' : 'is-resting'}">
          <span class="node-art" aria-hidden="true">${Object.keys(exchange.get).map(key => resourceEmoji(key as ResourceId)).join('')}</span>
          <div class="node-copy"><strong>${escapeHtml(exchange.label)}</strong><small>${affordable ? 'Ready to trade' : `Need ${missingText(state, exchange.give)}`}</small></div>
          <button type="button" class="button button--${affordable ? 'primary' : 'secondary'}" data-action="work-exchange" data-id="${exchange.id}" ${affordable ? '' : 'disabled'}>Trade</button>
        </article>`;
      }).join('')}</div></div>
      <div><h3 class="work-subtitle">Decoration stall</h3><div class="node-list">${MARKET_DECORATIONS.map(entry => {
        const item = catalogueItem(entry.itemId)!;
        const affordable = coins >= entry.price;
        return `<article class="node-row ${affordable ? 'is-ready' : 'is-resting'}">
          <span class="node-art color--${item.color}"><img src="${asset(item.artwork)}" alt="" width="34" height="34" /></span>
          <div class="node-copy"><strong>${escapeHtml(item.name)}</strong><small>${entry.price.toLocaleString()} coins${affordable ? '' : ` · need ${(entry.price - coins).toLocaleString()} more`}</small></div>
          <button type="button" class="button button--${affordable ? 'primary' : 'secondary'}" data-action="work-buy" data-id="${entry.itemId}" ${affordable ? '' : 'disabled'}>Buy</button>
        </article>`;
      }).join('')}</div></div>
    </div>
  </section>`;
}

function snowPanel(state: AppState): string {
  const nodes = nodesFor('snow');
  const active = activeExpedition(state);
  const energy = work(state).energy;
  return `<section class="card island-work" aria-label="Ice fishing, excavation and expeditions">
    ${sectionHeading('Ice fishing & excavation', 'Fishing holes rest 30 minutes; dig sites rest 8 hours. Treasure is decided when the dig happens, so restarting never rerolls it.')}
    <div class="node-list">${nodes.map(node => nodeRow(state, node)).join('')}</div>
    <h3 class="work-subtitle">Expedition board · ${energy} / ${ENERGY_CAP} energy</h3>
    ${active ? (() => {
      const definition = EXPEDITIONS.find(entry => entry.kind === active.kind)!;
      const done = expeditionComplete(active);
      return `<article class="expedition-card ${done ? 'is-complete' : ''}">
        <div><span class="eyebrow">${done ? 'READY TO CLAIM' : 'ACTIVE'}</span><h4>${escapeHtml(definition.name)}</h4>
        <ul class="objective-list">${definition.objectives.map(objective => `<li class="${(active.progress[objective.kind] ?? 0) >= objective.target ? 'is-on' : ''}">${escapeHtml(objective.label)} — ${Math.min(objective.target, active.progress[objective.kind] ?? 0)} / ${objective.target}</li>`).join('')}</ul>
        <small>Rewards: ${Object.entries(definition.rewards).map(([key, value]) => `${value} ${resourceName(key as ResourceId)}`).join(', ')}</small></div>
        <div class="button-row">
          <button type="button" class="button button--${done ? 'primary' : 'secondary'}" data-action="work-expedition-claim" ${done ? '' : 'disabled'}>${done ? 'Claim rewards' : 'Objectives unfinished'}</button>
          <button type="button" class="button button--secondary" data-action="work-expedition-abandon">Abandon</button>
        </div>
      </article>`;
    })() : `<div class="node-list">${EXPEDITIONS.map(definition => {
      const affordable = energy >= definition.energy;
      return `<article class="node-row ${affordable ? 'is-ready' : 'is-resting'}">
        <span class="node-art" aria-hidden="true">🏕️</span>
        <div class="node-copy"><strong>${escapeHtml(definition.name)}</strong><small>${definition.objectives.map(objective => objective.label).join(' · ')} · ${definition.energy} energy</small><small>Rewards: ${Object.entries(definition.rewards).map(([key, value]) => `${value} ${resourceName(key as ResourceId)}`).join(', ')}</small></div>
        <button type="button" class="button button--${affordable ? 'primary' : 'secondary'}" data-action="work-expedition-start" data-id="${definition.kind}" ${affordable ? '' : 'disabled'}>${affordable ? 'Start' : `Need ${definition.energy - energy} energy`}</button>
      </article>`;
    }).join('')}</div>`}
    <p class="field-hint">Energy comes from habits (once per habit per day, maximum ${ENERGY_CAP}) and from the first visit to this island each day. Abandoning an expedition does not refund energy.</p>
  </section>`;
}

function recipeList(state: AppState, station: 'forge' | 'crystal'): string {
  return `<div class="node-list">${RECIPES.filter(recipe => recipe.station === station).map(recipe => {
    const item = catalogueItem(recipe.itemId)!;
    const affordable = canAfford(state, recipe.cost);
    const cost = Object.entries(recipe.cost).map(([key, value]) => `${value} ${resourceName(key as ResourceId)}`).join(' + ');
    return `<article class="node-row ${affordable ? 'is-ready' : 'is-resting'}">
      <span class="node-art color--${item.color}"><img src="${asset(item.artwork)}" alt="" width="34" height="34" /></span>
      <div class="node-copy"><strong>${escapeHtml(recipe.name)}</strong><small>${cost}${affordable ? '' : ` · need ${missingText(state, recipe.cost)}`}</small></div>
      <button type="button" class="button button--${affordable ? 'primary' : 'secondary'}" data-action="work-craft" data-id="${recipe.id}" ${affordable ? '' : 'disabled'}>Craft</button>
    </article>`;
  }).join('')}</div>`;
}

function upgradeList(state: AppState): string {
  const upgradable = state.inventory.filter(item => (item.level ?? 1) < INSTANCE_MAX_LEVEL);
  if (!upgradable.length) return emptyState('Everything is fully upgraded', 'Craft or buy another object to keep the forge busy.', 'anvil');
  return `<div class="node-list">${upgradable.map(item => {
    const level = item.level ?? 1;
    const cost = instanceUpgradeCost(level)!;
    const definition = catalogueItem(item.itemId);
    const location = locationOf(state, item.id);
    const resourcesOk = canAfford(state, cost.resources);
    const coinsOk = state.rewards.coins >= cost.coins;
    const ok = resourcesOk && coinsOk;
    return `<article class="node-row ${ok ? 'is-ready' : 'is-resting'}">
      <span class="node-art color--${definition?.color ?? 'green'}"><img src="${asset(definition?.artwork ?? '')}" alt="" width="34" height="34" /></span>
      <div class="node-copy"><strong>${escapeHtml(definition?.name ?? item.itemId)} · level ${level}</strong><small>${cost.coins} coins + ${Object.entries(cost.resources).map(([key, value]) => `${value} ${resourceName(key as ResourceId)}`).join(' + ')} · ${location ? `placed on ${escapeHtml(state.islands.names[location.islandId] ?? location.islandId)}` : 'in satchel'}</small></div>
      <button type="button" class="button button--${ok ? 'primary' : 'secondary'}" data-action="work-upgrade" data-id="${escapeHtml(item.id)}" ${ok ? '' : 'disabled'}>${ok ? 'Upgrade' : missingText(state, cost.resources) || 'Need more coins'}</button>
    </article>`;
  }).join('')}</div>`;
}

function forgePanel(state: AppState): string {
  return `<section class="card island-work" aria-label="Forge and upgrade station">
    ${sectionHeading('Forge & upgrade station', 'Recipes consume gathered resources and create a real object in your satchel. Upgrades keep the object id, owner and position.')}
    ${recipeList(state, 'forge')}
    <h3 class="work-subtitle">Upgrade station</h3>
    ${upgradeList(state)}
  </section>`;
}

function crystalPanel(state: AppState): string {
  const nodes = nodesFor('crystal');
  const transformable = state.inventory.filter(item => Boolean(transformTarget(item.itemId)));
  const crystals = amount(state, 'crystal');
  return `<section class="card island-work" aria-label="Crystal deposits, forge and transformation">
    ${sectionHeading('Crystal deposits & forge', 'Each deposit yields one crystal and rests for eight hours. The forge shapes crystals into new objects.')}
    <div class="node-list">${nodes.map(node => nodeRow(state, node)).join('')}</div>
    <h3 class="work-subtitle">Crystal forge</h3>
    ${recipeList(state, 'crystal')}
    <h3 class="work-subtitle">Transformation</h3>
    <p class="field-hint">${Object.entries(TRANSFORM_COST).map(([key, value]) => `${value} ${resourceName(key as ResourceId)}`).join(' + ')} each. Ownership, object id and placement are preserved; a transformation cannot be undone.</p>
    ${transformable.length ? `<div class="node-list">${transformable.map(item => {
      const definition = catalogueItem(item.itemId);
      const target = catalogueItem(transformTarget(item.itemId)!)!;
      const ok = crystals >= (TRANSFORM_COST.crystal ?? 0);
      return `<article class="node-row ${ok ? 'is-ready' : 'is-resting'}">
        <span class="node-art color--${definition?.color ?? 'green'}"><img src="${asset(definition?.artwork ?? '')}" alt="" width="34" height="34" /></span>
        <div class="node-copy"><strong>${escapeHtml(definition?.name ?? item.itemId)} → ${escapeHtml(target.name)}</strong><small>${ok ? 'Ready to transform' : `Need ${(TRANSFORM_COST.crystal ?? 0) - crystals} more crystal`}</small></div>
        <button type="button" class="button button--${ok ? 'primary' : 'secondary'}" data-action="work-transform" data-id="${escapeHtml(item.id)}" ${ok ? '' : 'disabled'}>Transform</button>
      </article>`;
    }).join('')}</div>` : `<p class="muted">No eligible object in your satchel yet. Trees, ponds, lamps, statues and arches can be transformed.</p>`}
  </section>`;
}

export function travelPanel(state: AppState): string {
  const islands = unlockedIslands(state);
  return `<section class="card island-work travel-hub" aria-label="Fast travel">
    ${sectionHeading('Fast travel', 'Only unlocked islands accept travel. Travel never changes ownership, placements or unlocks.')}
    <div class="travel-grid">${islands.map(island => {
      const active = state.islands.activeId === island.id;
      return `<button type="button" class="travel-card ${active ? 'is-active' : ''} ${island.unlocked ? '' : 'is-locked'}" data-action="work-travel" data-id="${island.id}" ${active || !island.unlocked ? 'disabled' : ''}>
        <span class="travel-card__name">${escapeHtml(island.name)}</span>
        <small>${active ? 'You are here' : island.unlocked ? 'Travel' : 'Locked'}</small>
      </button>`;
    }).join('')}</div>
  </section>`;
}

function itemRow(state: AppState, item: InventoryItem): string {
  const definition = catalogueItem(item.itemId);
  const location = locationOf(state, item.id);
  const level = item.level ?? 1;
  return `<article class="satchel-row ${location ? 'is-placed' : ''}">
    <span class="satchel-art color--${definition?.color ?? 'green'}"><img src="${asset(definition?.artwork ?? '')}" alt="" width="38" height="38" /></span>
    <div class="satchel-copy">
      <strong>${escapeHtml(definition?.name ?? item.itemId)}${level > 1 ? ` <span class="badge">Lv ${level}</span>` : ''}</strong>
      <small>${location ? `On ${escapeHtml(state.islands.names[location.islandId] ?? location.islandId)} · tile ${location.placement.x + 1}, ${location.placement.y + 1}` : 'In your satchel'}</small>
      ${item.originalItemId ? `<small class="muted">Transformed from ${escapeHtml(catalogueItem(item.originalItemId)?.name ?? item.originalItemId)}</small>` : ''}
    </div>
    <div class="button-row">
      ${location
        ? `<button type="button" class="button button--secondary" data-action="island-remove" data-id="${escapeHtml(location.placement.id)}">Return</button>`
        : `<button type="button" class="button button--primary" data-action="island-place" data-id="${escapeHtml(item.id)}">Place</button>`}
    </div>
  </article>`;
}

export function satchelPanel(state: AppState): string {
  const rows = itemLedger(state);
  const placed = rows.filter(row => row.islandId).length;
  return `<section class="card island-work satchel" aria-label="Global satchel">
    ${sectionHeading('Your satchel', 'One shared inventory for every island. Objects stay owned here even while placed elsewhere.', `<span class="badge">${rows.length} owned · ${placed} placed</span>`)}
    ${rows.length ? `<div class="satchel-list">${rows.map(row => itemRow(state, row.item)).join('')}</div>` : emptyState('Nothing owned yet', 'Buy a decoration in the shop or craft one at the forge.', 'shop')}
  </section>`;
}

export function islandWorkPanel(state: AppState): string {
  const theme = islandDefinition(state.islands.activeId)?.theme ?? 'green';
  const panel = theme === 'forest' ? gatherPanel(state)
    : theme === 'desert' ? marketPanel(state)
      : theme === 'snow' ? snowPanel(state)
        : theme === 'volcanic' ? forgePanel(state)
          : theme === 'crystal' ? crystalPanel(state)
            : farmPanel(state);
  return `${panel}${satchelPanel(state)}${travelPanel(state)}`;
}

export const workPanelTheme = (state: AppState): string => islandDefinition(state.islands.activeId)?.theme ?? 'green';
