import type { AppState, ResourceId, ToolId } from '../types';
import { escapeHtml, sectionHeading, asset } from '../components/ui';
import { icon } from '../components/icons';
import { consumableIcon, petIcon, resourceIcon, toolIcon } from './objicons';
import { islandDefinition } from '../data/islands';
import { RECIPES, canAfford, cropById, cropState, farmPlots, positionedNodes, resourceEmoji, resourceName, work, activeExpedition, expeditionComplete, EXPEDITIONS, ENERGY_CAP, EXCHANGES, type NodeDefinition } from '../data/world';
import { ACTIVITIES, SELLABLE, SELL_PRICES, activitiesFor, stationById, stationsFor, type ActivityDef } from '../data/activities';
import { activityStatus, missingToolIds, targetReadiness, toolHint, stationKey, type WorkOptions } from '../data/work';
import { toolGlyph } from './toolglyph';
import type { SkillSlot } from '../types';
import { TOOLS, bestTool, toolsForIsland, toolById, totalToolXp } from '../data/tools';
import { xpAvailable, xpLifetime } from '../data/economy';
import { shopItems, ownedCount } from '../data/shop';
import { inventoryItems, inventoryPets, inventoryResources, inventorySummary, inventoryTools, catalogueRows } from '../data/inventoryview';
import { SELL_PRICES as SELL_TABLE } from '../data/activities';
import { islandPlan, guideSummary, shopStock } from '../data/islandplan';
import { saleRows, SALE_CAP } from '../data/trade';

/**
 * Batch 15 work UI (§16). Every card states what the activity needs, where it happens, what it
 * pays, and why it is unavailable. Taps start a timed interaction or claim a finished one — no card
 * ever pays on the same tap that selects it.
 */

/**
 * Batch 18 §8: a rendered thumbnail when the offscreen renderer is available, the old glyph otherwise.
 * The fallback keeps every screen valid in tests, SSR and WebGL-less devices.
 */
const objectIcon = (url: string, fallback: string, size = 30): string =>
  url ? `<img class="object-icon" src="${url}" alt="" width="${size}" height="${size}" />` : fallback;
// Batch 21 §6: tool rows fall back to a real vector glyph instead of an emoji, so phones whose emoji
// font lacks the shovel or the pickaxe no longer show empty tofu boxes.
const toolObjectIcon = (url: string, slot: SkillSlot, size = 30): string =>
  url ? `<img class="object-icon" src="${url}" alt="" width="${size}" height="${size}" />` : toolGlyph(slot, size);
const XP_ICON = '<span class="currency currency--xp">✦</span>';
const COIN_ICON = '<span class="currency currency--coins">◉</span>';

const rewardLine = (activity: ActivityDef): string => {
  const parts: string[] = [];
  if (activity.xp) parts.push(`${XP_ICON}${activity.xp} XP`);
  if (activity.coins) parts.push(`${COIN_ICON}${activity.coins}`);
  for (const [id, amount] of Object.entries(activity.gains ?? {})) {
    if (!amount) continue;
    parts.push(`${resourceEmoji(id as ResourceId)}${amount}`);
  }
  if (activity.dynamic === 'crop') parts.push('🌾 harvest yield');
  if (activity.dynamic === 'node') parts.push('⛏ target yield');
  if (activity.dynamic === 'expedition') parts.push('🏕 expedition rewards');
  return parts.join(' ');
};

const costLine = (activity: ActivityDef): string => Object.entries(activity.cost ?? {})
  .filter(([, amount]) => (amount ?? 0) > 0)
  .map(([id, amount]) => `${amount} ${resourceName(id as ResourceId)}`).join(' + ');

const requirementLine = (state: AppState, activity: ActivityDef): string => {
  if (!activity.requires.length) return 'No tool needed';
  const missing = missingToolIds(state, activity);
  const names = toolHint(activity.requires);
  return missing.length ? `<b class="warn">Needs ${escapeHtml(names)}</b>` : `Tool: ${escapeHtml(names)}`;
};

function statusPill(status: ReturnType<typeof activityStatus>): string {
  const label: Record<string, string> = {
    LOCKED: 'Locked', AVAILABLE: 'Ready', NAVIGATING: 'Go to it', IN_PROGRESS: 'Working',
    READY_TO_CLAIM: 'Claim', COMPLETED: 'Done', COOLDOWN: 'Resting'
  };
  return `<span class="pill pill--${status.state.toLowerCase()}">${label[status.state] ?? status.state}</span>`;
}

function actions(state: AppState, activity: ActivityDef, targetKey: string, status: ReturnType<typeof activityStatus>, options: WorkOptions): string {
  if (status.state === 'IN_PROGRESS' || status.state === 'READY_TO_CLAIM') {
    const claim = status.state === 'READY_TO_CLAIM';
    return `<div class="button-row">
      <button type="button" class="button button--${claim ? 'primary' : 'secondary'}" data-action="work-claim" data-id="${activity.id}" data-target="${escapeHtml(targetKey)}" ${claim ? '' : 'disabled'}>${claim ? 'Claim reward' : 'Working…'}</button>
      <button type="button" class="button button--ghost" data-action="work-cancel" data-id="${activity.id}">Cancel</button>
    </div>`;
  }
  if (status.state === 'LOCKED') {
    const island = islandDefinition(state.islands.activeId);
    return `<div class="button-row"><button type="button" class="button button--secondary" data-action="work-tab" data-panel="shop">Buy in shop · ${escapeHtml(island?.name ?? '')}</button></div>`;
  }
  if (status.state === 'COOLDOWN') {
    return `<div class="button-row"><button type="button" class="button button--secondary" disabled>${escapeHtml(status.reason)}</button></div>`;
  }
  if (activity.id === 'sow') {
    return `<div class="button-row">${(['wheat', 'carrot', 'pumpkin'] as const).map(crop => `<button type="button" class="button button--secondary" data-action="work-plant" data-id="sow" data-target="${escapeHtml(targetKey)}" data-crop="${crop}">${cropById(crop)?.emoji ?? ''} ${crop} <small>${work(state).consumables[`seed-${crop}`] ?? 0} seeds</small></button>`).join('')}</div>`;
  }
  if (activity.id === 'craft') {
    return `<div class="button-row">${RECIPES.filter(recipe => recipe.station === 'forge').map(recipe => `<button type="button" class="button button--secondary" data-action="work-begin" data-id="craft" data-target="${escapeHtml(targetKey)}" data-recipe="${recipe.id}" ${canAfford(state, recipe.cost) ? '' : 'disabled'}>${escapeHtml(recipe.name)} <small>${Object.entries(recipe.cost).map(([id, amount]) => `${amount} ${resourceName(id as ResourceId)}`).join(' ')}</small></button>`).join('')}</div>`;
  }
  if (activity.id === 'trade') {
    return `<div class="button-row">${EXCHANGES.map(exchange => `<button type="button" class="button button--secondary" data-action="work-begin" data-id="trade" data-target="${escapeHtml(targetKey)}" data-exchange="${exchange.id}" ${canAfford(state, exchange.give) ? '' : 'disabled'}>${escapeHtml(exchange.label)}</button>`).join('')}</div>`;
  }
  if (activity.id === 'sell') {
    return `<div class="button-row">${SELLABLE.filter(id => (work(state).resources[id] ?? 0) > 0).slice(0, 8).map(id => `<button type="button" class="button button--secondary" data-action="work-begin" data-id="sell" data-target="${escapeHtml(targetKey)}" data-resource="${id}">${resourceEmoji(id)} ${SELL_PRICES[id]}c</button>`).join('') || '<span class="muted">Nothing to sell yet.</span>'}</div>`;
  }
  if (activity.id === 'portal') {
    return `<div class="button-row">${state.islands.unlockedIds.filter(id => id !== state.islands.activeId).map(id => `<button type="button" class="button button--secondary" data-action="work-begin" data-id="portal" data-target="${escapeHtml(targetKey)}" data-island="${id}">${escapeHtml(state.islands.names[id] ?? id)}</button>`).join('') || '<span class="muted">No other island is unlocked yet.</span>'}</div>`;
  }
  if (activity.id === 'upgrade-tool') {
    const upgradable = (Object.values(state.tools.owned) as { id: ToolId; tier: number }[]).filter(record => record.tier < 2);
    return `<div class="button-row">${upgradable.slice(0, 6).map(record => `<button type="button" class="button button--secondary" data-action="work-begin" data-id="upgrade-tool" data-target="${escapeHtml(targetKey)}" data-tool="${record.id}">${escapeHtml(toolById(record.id)?.name ?? record.id)} → tier ${record.tier + 1}</button>`).join('') || '<span class="muted">Every tool is at its highest tier.</span>'}</div>`;
  }
  const legacyAction: Record<string, string> = { harvest: 'work-harvest', water: 'work-water', chop: 'work-collect', branches: 'work-collect', forage: 'work-collect', 'mine-rock': 'work-collect', 'mine-vein': 'work-collect', quarry: 'work-collect', fish: 'work-collect', extract: 'work-collect' };
  const action = legacyAction[activity.id] ?? 'work-begin';
  return `<div class="button-row"><button type="button" class="button button--primary" data-action="${action}" data-id="${activity.id}" data-target="${escapeHtml(targetKey)}" ${options.recipe || options.exchange ? '' : ''}>${escapeHtml(activity.name)}</button></div>`;
}

function card(state: AppState, activity: ActivityDef, targetKey: string, now: Date, options: WorkOptions = {}, location?: string): string {
  const key = targetKey || stationKey(activity.stationId);
  const status = activityStatus(state, activity, key, now, options);
  const readiness = targetReadiness(state, activity, key, now, options);
  const cost = costLine(activity);
  const station = stationById(activity.stationId);
  return `<article class="work-card" data-activity="${activity.id}" data-state="${status.state}">
    <div class="work-card__head"><strong>${escapeHtml(activity.name)}</strong>${statusPill(status)}</div>
    <p class="work-card__meta">${escapeHtml(location ?? station?.name ?? '')} · ${requirementLine(state, activity)} · ⚡${activity.energy} · ${activity.seconds ? `${activity.seconds}s` : 'instant'}${activity.dailyCap ? ` · ${status.usedToday}/${activity.dailyCap} today` : ''}${cost ? ` · costs ${escapeHtml(cost)}` : ''}</p>
    <p class="work-card__rewards">${rewardLine(activity)}</p>
    <p class="work-card__hint">${escapeHtml(status.state === 'AVAILABLE' ? readiness.reason : status.reason)}</p>
    ${actions(state, activity, key, status, options)}
  </article>`;
}

/** The Farmland section: one card per plot, driven by the sow/water/harvest activities. */
function farmSection(state: AppState, now: Date): string {
  const plots = farmPlots(state, state.islands.activeId);
  return `<section class="card island-work farm-work" aria-label="Farmland">
    ${sectionHeading('Farmland', 'Six plots on the home island. Sow, water, wait, then harvest — every step is a claim, not a tap.')}
    <div class="farm-grid">${plots.map((plot, index) => {
      const status = cropState(plot, now);
      const crop = plot.crop ? cropById(plot.crop) : undefined;
      const activityId = status.state === 'empty' ? 'sow' : status.state === 'planted' ? 'water' : status.state === 'ready' ? 'harvest' : 'harvest';
      const activity = ACTIVITIES.find(entry => entry.id === activityId)!;
      return `<div class="farm-plot farm-plot--${status.state}">
        <div class="farm-plot__head"><span class="farm-plot__tile">Plot ${index + 1} · tile ${plot.x + 1}, ${plot.y + 1}</span><span class="badge">${crop ? escapeHtml(crop.name) : 'Empty'}</span></div>
        <div class="farm-plot__art" aria-hidden="true"><span class="crop-${plot.crop || 'none'} stage-${status.stage}">${crop ? crop.emoji : '🟫'}</span></div>
        <p class="farm-plot__status">${escapeHtml(status.label)}</p>
        ${card(state, activity, plot.id, now, { crop: crop?.id }, `Plot ${index + 1}`)}
      </div>`;
    }).join('')}</div>
    <p class="field-hint">Each habit completion shortens every growing plot by 30 minutes, once per habit per day. Seeds are sold at the Farmer's shop.</p>
  </section>`;
}

/** Resource objects: nodes as cards, grouped by their activity. */
const RESOURCE_TITLES: Record<string, string> = {
  forest: 'Resource collection', desert: 'Quarry & sandstone', snow: 'Fishing & excavation',
  volcanic: 'Obsidian veins', crystal: 'Crystal deposits'
};

function resourceSection(state: AppState, islandId: string, now: Date): string {
  const activities = activitiesFor(islandId).filter(activity => activity.target.kind === 'node');
  if (!activities.length) return '';
  const nodes = positionedNodes(state, islandId);
  return `<section class="card island-work" aria-label="Resource collection">
    ${sectionHeading(RESOURCE_TITLES[islandId] ?? 'Resource collection', 'Each object rests after a collection. Rewards are fixed by the activity table, never rerolled.')}
    <div class="node-list">${activities.flatMap(activity => nodes.filter(node => node.kind === (activity.target as { nodeKind: string }).nodeKind).map(node => card(state, activity, `${node.islandId}:${node.id}`, now, {}, node.name))).join('')}</div>
  </section>`;
}

/** Station activities: one card per activity, plus the station's own action list. */
function stationSection(state: AppState, islandId: string, now: Date): string {
  const stations = stationsFor(islandId);
  return stations.map(station => {
    const activities = ACTIVITIES.filter(entry => entry.stationId === station.id && entry.target.kind !== 'node' && entry.target.kind !== 'plot');
    if (!activities.length) return '';
    const titles: Record<string, string> = {
      shop: 'Shop', bench: 'Construction bench', market: 'Marketplace', expedition: 'Expedition board',
      forge: 'Forge', smelter: 'Smelter', upgrade: 'Upgrade station', altar: 'Transformation altar', portal: 'Portal station'
    };
    return `<section class="card island-work" aria-label="${escapeHtml(station.name)}">
      ${sectionHeading(titles[station.kind] ?? station.name, `${station.icon} ${escapeHtml(station.name)} · about ${Math.round(Math.hypot(station.x, station.z))} m from the island centre`)}
      <div class="node-list">${activities.map(activity => card(state, activity, stationKey(station.id), now, {})).join('')}</div>
    </section>`;
  }).join('');
}

function expeditionSection(state: AppState, now: Date): string {
  const active = activeExpedition(state);
  const energy = work(state).energy;
  const claim = ACTIVITIES.find(entry => entry.id === 'expedition')!;
  return `<section class="card island-work" aria-label="Expedition board">
    ${sectionHeading('Expedition board', `Energy ${energy} / ${ENERGY_CAP}. Objectives progress as you fish, dig, gather, trade and craft.`)}
    ${active ? (() => {
      const definition = EXPEDITIONS.find(entry => entry.kind === active.kind)!;
      const done = expeditionComplete(active);
      return `<article class="expedition-card ${done ? 'is-complete' : ''}">
        <div><span class="eyebrow">${done ? 'READY TO CLAIM' : 'ACTIVE'}</span><h4>${escapeHtml(definition.name)}</h4>
        <ul class="objective-list">${definition.objectives.map(objective => `<li class="${(active.progress[objective.kind] ?? 0) >= objective.target ? 'is-on' : ''}">${escapeHtml(objective.label)} — ${Math.min(objective.target, active.progress[objective.kind] ?? 0)} / ${objective.target}</li>`).join('')}</ul>
        <small>Rewards: ${Object.entries(definition.rewards).map(([key, value]) => `${value} ${resourceName(key as ResourceId)}`).join(', ')}</small></div>
        <div class="button-row">
          <button type="button" class="button button--${done ? 'primary' : 'secondary'}" data-action="work-claim" data-id="expedition" data-target="${stationKey('snow-expedition')}" ${done ? '' : 'disabled'}>${done ? 'Claim expedition' : 'Objectives unfinished'}</button>
          <button type="button" class="button button--secondary" data-action="work-expedition-abandon">Abandon</button>
        </div>
      </article>`;
    })() : `<div class="node-list">${EXPEDITIONS.map(definition => `<article class="node-row ${energy >= definition.energy ? 'is-ready' : 'is-resting'}">
        <span class="node-art" aria-hidden="true">🏕️</span>
        <div class="node-copy"><strong>${escapeHtml(definition.name)}</strong><small>${definition.objectives.map(objective => objective.label).join(', ')} · ${definition.energy} energy</small></div>
        <button type="button" class="button button--${energy >= definition.energy ? 'primary' : 'secondary'}" data-action="work-expedition-start" data-id="${definition.kind}" ${energy >= definition.energy ? '' : 'disabled'}>Start</button>
      </article>`).join('')}</div>`}
    ${card(state, claim, stationKey('snow-expedition'), now, {})}
  </section>`;
}

/** Tools tab: owned tools, tiers, equip, and the XP price of what is still missing. */
export function toolsPanel(state: AppState): string {
  const owned = Object.values(state.tools.owned) as { id: ToolId; tier: number; islandId: string }[];
  const catalog = TOOLS;
  return `<section class="card island-work" aria-label="Tools">
    ${sectionHeading('Tools', `Bought with XP only. Available ${xpAvailable(state).toLocaleString()} · lifetime ${xpLifetime(state).toLocaleString()}.`, `<span class="badge">${owned.length} / ${catalog.length} owned</span>`)}
    <div class="tool-grid">${catalog.map(definition => {
      const record = state.tools.owned[definition.id];
      const best = bestTool(state, definition.slot);
      const equipped = best?.id === definition.id;
      return `<article class="tool-card ${record ? 'is-owned' : ''}">
        <span class="tool-card__icon" aria-hidden="true">${toolObjectIcon(toolIcon(definition.slot, definition.tier), definition.slot, 34)}</span>
        <div class="tool-card__copy"><strong>${escapeHtml(definition.name)}</strong><small>${escapeHtml(definition.effect)}</small>
        <small class="muted">${record ? `Owned · tier ${record.tier}` : `${definition.price.toLocaleString()} XP`} · ${escapeHtml(islandDefinition(definition.islandId)?.name ?? definition.islandId)}</small></div>
        ${record
          ? `<div class="button-row">${equipped ? `<button type="button" class="button button--primary" data-action="tool-use" data-id="${definition.id}">Use</button>` : ''}<button type="button" class="button button--${equipped ? 'secondary' : 'primary'}" data-action="tool-equip" data-id="${definition.id}" ${equipped ? 'disabled' : ''}>${equipped ? 'Equipped' : 'Equip'}</button></div>`
          : `<button type="button" class="button button--${xpAvailable(state) >= definition.price ? 'primary' : 'secondary'}" data-action="tool-buy" data-id="${definition.id}" ${definition.price === 0 ? 'disabled' : ''}>${definition.price === 0 ? 'Granted' : `Buy · ${definition.price} XP`}</button>`}
      </article>`;
    }).join('')}</div>
    <p class="field-hint">Total catalogue: ${totalToolXp().toLocaleString()} XP. Buying a tool lowers available XP but never your level, which follows lifetime XP.</p>
  </section>`;
}

/** Two-tab shop: tools (XP) and items/seeds (coins). Never mixed. */
export function shopPanel(state: AppState, tab: 'tools' | 'items' = 'tools'): string {
  const islandId = state.islands.activeId;
  const available = xpAvailable(state);
  const coins = state.rewards.coins;
  const toolRows = toolsForIsland(islandId).map(definition => {
    const record = state.tools.owned[definition.id];
    return `<article class="shop-row ${record ? 'is-owned' : ''}">
      <span class="shop-row__icon">${toolObjectIcon(toolIcon(definition.slot, definition.tier), definition.slot)}</span>
      <div class="shop-row__copy"><strong>${escapeHtml(definition.name)}</strong><small>${escapeHtml(definition.effect)}</small><small class="muted">${record ? 'Owned' : `${definition.price.toLocaleString()} XP`}</small></div>
      ${record
        ? `<span class="pill pill--completed">Owned</span>`
        : `<button type="button" class="button button--${available >= definition.price ? 'primary' : 'secondary'}" data-action="tool-buy" data-id="${definition.id}" ${available >= definition.price ? '' : 'disabled'}>${available >= definition.price ? `Buy · ${definition.price} XP` : `Need ${definition.price - available} XP`}</button>`}
    </article>`;
  }).join('');
  const seeds = ['wheat', 'carrot', 'pumpkin'] as const;
  const seedRows = seeds.map(crop => {
    const price = crop === 'wheat' ? 8 : crop === 'carrot' ? 14 : 22;
    const count = work(state).consumables[`seed-${crop}`] ?? 0;
    return `<article class="shop-row">
      <span class="shop-row__icon">${objectIcon(resourceIcon(crop), cropById(crop)?.emoji ?? '🌱')}</span>
      <div class="shop-row__copy"><strong>${cropById(crop)?.name ?? crop} seeds</strong><small>${price} coins · you have ${count}</small></div>
      <button type="button" class="button button--${coins >= price ? 'primary' : 'secondary'}" data-action="seed-buy" data-crop="${crop}" ${coins >= price ? '' : 'disabled'}>${coins >= price ? `Buy · ${price}` : `Need ${price - coins}`}</button>
    </article>`;
  }).join('');
  const plan = islandPlan(islandId);
  const itemRows = catalogueRows(shopStock(islandId)).map(item => {
    const owned = ownedCount(state, item.id);
    const definition = shopItems.find(entry => entry.id === item.id);
    const unique = definition?.unique ?? false;
    return `<article class="shop-row ${owned && unique ? 'is-owned' : ''}">
      <span class="shop-row__icon color--${item.color}"><img src="${asset(item.artwork)}" alt="" width="30" height="30" /></span>
      <div class="shop-row__copy"><strong>${escapeHtml(item.name)}</strong><small>${item.price.toLocaleString()} coins · ${owned ? `owned ${owned}` : 'not owned'}</small></div>
      <button type="button" class="button button--${coins >= item.price ? 'primary' : 'secondary'}" data-action="shop-buy" data-id="${item.id}" ${unique && owned ? 'disabled' : ''}>${unique && owned ? 'Owned' : `Buy · ${item.price.toLocaleString()}`}</button>
    </article>`;
  }).join('');
  return `<section class="card island-work shop-sheet" aria-label="Island shop">
    ${sectionHeading(plan.shop.name, `${plan.shop.keeper}: ${plan.shop.greeting} Tools cost XP. Items and seeds cost coins — the two never mix.`)}
    <div class="shop-tabs" role="tablist">
      <button type="button" role="tab" class="shop-tab ${tab === 'tools' ? 'is-active' : ''}" data-action="work-tab" data-panel="shop-tools">${XP_ICON} Tools · ${available.toLocaleString()} XP</button>
      <button type="button" role="tab" class="shop-tab ${tab === 'items' ? 'is-active' : ''}" data-action="work-tab" data-panel="shop-items">${COIN_ICON} Items · ${coins.toLocaleString()} coins</button>
    </div>
    ${tab === 'tools' ? `<div class="node-list">${toolRows || '<p class="muted">This island has no tools on sale.</p>'}</div>` : `<div class="node-list">${seedRows}${itemRows}</div>`}
    <p class="field-hint">Available XP ${available.toLocaleString()} · lifetime ${xpLifetime(state).toLocaleString()}. No tool can be bought with coins and no item with XP.</p>
  </section>`;
}

/**
 * Batch 17 section 4: the bag. Four categories — tools, resources, items, companions — with real
 * quantities, an equip/unequip control per tool and a sell control per resource. Nothing here can
 * create an item: every row is read back from the save.
 */
export function satchelPanel(state: AppState): string {
  const summary = inventorySummary(state);
  const tools = inventoryTools(state);
  const resources = inventoryResources(state);
  const items = inventoryItems(state);
  const pets = inventoryPets(state);
  const equipped = tools.filter(tool => tool.equipped);
  // Batch 22 §1: exactly one tool is Held; the rest are Carried. "Hold" is what changes the hand,
  // "Use" is what performs work next to a target — the two were tangled together before.
  const toolRow = (tool: ReturnType<typeof inventoryTools>[number]): string => `<article class="bag-row ${tool.held ? 'is-held' : tool.equipped ? 'is-equipped' : ''}" data-bag-row="tool-${tool.id}">
      <span class="bag-row__icon" aria-hidden="true">${toolObjectIcon(toolIcon(tool.slot, TOOLS.find(entry => entry.id === tool.id)?.tier ?? 0), tool.slot, 34)}</span>
      <div class="bag-row__copy"><strong>${escapeHtml(tool.name)} <span class="badge ${tool.held ? 'badge--held' : ''}">${tool.held ? 'Held' : 'Carried'}</span></strong><small>${escapeHtml(tool.effect)}</small><small class="muted">${escapeHtml(islandDefinition(tool.islandId)?.name ?? tool.islandId)} · ${escapeHtml(tool.slot)} slot</small></div>
      <div class="button-row">
        ${tool.held ? `<button type="button" class="button button--primary" data-action="tool-use" data-id="${tool.id}">Use</button>` : `<button type="button" class="button button--primary" data-action="tool-equip" data-id="${tool.id}">Hold</button>`}
      </div>
    </article>`;
  const resourceRow = (row: ReturnType<typeof inventoryResources>[number]): string => {
    const price = SELL_TABLE[row.id] ?? 0;
    return `<article class="bag-row" data-bag-row="resource-${row.id}">
      <span class="bag-row__icon" aria-hidden="true">${objectIcon(resourceIcon(row.id), row.emoji, 34)}</span>
      <div class="bag-row__copy"><strong>${escapeHtml(row.name)} ×${row.quantity}</strong><small>${price ? `${price} coins each at a guide` : 'Not sold by guides'}</small></div>
      ${price ? `<div class="button-row"><button type="button" class="button button--secondary" data-action="sell-resource" data-id="${row.id}" data-units="1" ${row.quantity < 1 ? 'disabled' : ''}>Sell 1</button><button type="button" class="button button--secondary" data-action="sell-resource" data-id="${row.id}" data-units="${Math.min(SALE_CAP, row.quantity)}" ${row.quantity < 2 ? 'disabled' : ''}>Sell ${Math.min(SALE_CAP, row.quantity)}</button></div>` : ''}
    </article>`;
  };
  const itemRow = (row: ReturnType<typeof inventoryItems>[number]): string => `<article class="bag-row" data-bag-row="item-${escapeHtml(row.itemId)}">
      <span class="bag-row__icon" aria-hidden="true">${row.artwork ? `<img src="${asset(row.artwork)}" alt="" width="34" height="34" />` : objectIcon(consumableIcon(row.itemId) || resourceIcon(row.itemId), '🎒', 34)}</span>
      <div class="bag-row__copy"><strong>${escapeHtml(row.name)} ×${row.quantity}</strong><small>${row.kind === 'consumable' ? 'Consumable · used by the farm' : `${row.placed} placed · ${row.quantity - row.placed} in the bag`}</small></div>
    </article>`;
  const petRow = (row: ReturnType<typeof inventoryPets>[number]): string => `<article class="bag-row" data-bag-row="pet-${row.id}">
      <span class="bag-row__icon" aria-hidden="true">${objectIcon(petIcon(row.id), row.emoji, 34)}</span>
      <div class="bag-row__copy"><strong>${escapeHtml(row.name)}</strong><small>${escapeHtml(row.rarity)} · ${row.onThisIsland ? 'roaming this island' : 'waiting in your collection'}</small></div>
      <button type="button" class="button button--secondary" data-action="pet-place-viewer" data-id="${row.id}">${row.onThisIsland ? 'Reposition' : 'Bring here'}</button>
    </article>`;
  return `<section class="card island-work satchel" aria-label="Your bag">
    ${sectionHeading('Your bag', 'Everything you own lives here: tools, resources, items and companions.', `<span class="badge">${summary.tools} tools · ${summary.resources} resources · ${summary.items} items · ${summary.pets} pets</span>`)}
    <div class="bag-summary"><span>${XP_ICON} ${xpAvailable(state).toLocaleString()} available</span><span>${COIN_ICON} ${state.rewards.coins.toLocaleString()}</span><span>⚡ ${work(state).energy} / ${ENERGY_CAP}</span><span>🎒 ${equipped.length ? `Holding ${escapeHtml(equipped.map(tool => tool.name).join(', '))}` : 'Empty hands'}</span></div>
    <h3 class="work-subtitle">Tools (${tools.length})</h3>
    <div class="bag-list">${tools.map(toolRow).join('') || '<p class="muted">No tools yet. The free hoe and watering can arrive with your first island.</p>'}</div>
    <h3 class="work-subtitle">Resources (${resources.length})</h3>
    <div class="bag-list">${resources.map(resourceRow).join('') || '<p class="muted">Nothing gathered yet. Walk to a tree, rock or fishing hole and interact.</p>'}</div>
    <h3 class="work-subtitle">Items (${items.length})</h3>
    <div class="bag-list">${items.map(itemRow).join('') || '<p class="muted">No items yet. Buy one at a shop or craft one at the forge.</p>'}</div>
    <h3 class="work-subtitle">Companions (${pets.length})</h3>
    <div class="bag-list">${pets.map(petRow).join('') || '<p class="muted">No companions yet. Adopt one from the island controls.</p>'}</div>
    <p class="field-hint">Selling happens at the guide by each island's work area. Equipped tools are the only ones that perform work.</p>
  </section>`;
}

/** Batch 17 section 3: the guide NPC's conversation, tool checklist and buy-back counter. */
export function guidePanel(state: AppState, islandId = state.islands.activeId): string {
  const plan = islandPlan(islandId);
  const guide = guideSummary(state, islandId);
  const rows = saleRows(state).filter(row => row.owned > 0);
  const activityRows = activitiesFor(islandId).filter(activity => activity.target.kind !== 'expedition').map(activity => {
    const gate = activity.requires.length === 0 ? '' : activity.requires.some(id => state.tools.equipped?.[toolById(id)?.slot ?? 'toolkit'] === id) ? 'ready' : 'needs a tool';
    return `<li data-guide-activity="${activity.id}"><strong>${escapeHtml(activity.name)}</strong> <small>${gate ? escapeHtml(gate) : 'no tool needed'} · ${activity.xp} XP${activity.coins ? ` · ${activity.coins} coins` : ''}</small></li>`;
  }).join('');
  const toolRows = guide.tools.map(tool => `<article class="bag-row ${tool.equipped ? 'is-equipped' : ''}">
      <span class="bag-row__icon">${toolObjectIcon(toolIcon(toolById(tool.id)?.slot ?? 'hoe', toolById(tool.id)?.tier ?? 0), toolById(tool.id)?.slot ?? 'hoe')}</span>
      <div class="bag-row__copy"><strong>${escapeHtml(tool.name)}</strong><small>${escapeHtml(tool.effect)}</small></div>
      ${!tool.owned
        ? `<button type="button" class="button button--secondary" data-action="tool-buy" data-id="${tool.id}">Buy · ${tool.price} XP</button>`
        : tool.equipped
          ? '<span class="pill pill--completed">Equipped</span>'
          : `<button type="button" class="button button--primary" data-action="tool-equip" data-id="${tool.id}">Equip</button>`}
    </article>`).join('');
  return `<section class="card island-work guide-panel" aria-label="${escapeHtml(plan.guide.name)} the ${escapeHtml(plan.guide.role)}">
    ${sectionHeading(`${plan.guide.name} · ${plan.guide.role}`, guide.intro, `<span class="badge">${escapeHtml(state.islands.names[islandId] ?? islandDefinition(islandId)?.name ?? islandId)}</span>`)}
    <div class="guide-work"><strong>${escapeHtml(plan.work.label)}</strong><ul>${activityRows}</ul></div>
    <h3 class="work-subtitle">What this work needs</h3>
    <div class="bag-list">${toolRows || '<p class="muted">This island’s work needs no tools.</p>'}</div>
    <h3 class="work-subtitle">Sell your haul</h3>
    <div class="bag-list">${rows.map(row => `<article class="bag-row"><span class="bag-row__icon">${row.emoji}</span><div class="bag-row__copy"><strong>${escapeHtml(row.name)} ×${row.owned}</strong><small>${row.price} coins each</small></div><div class="button-row"><button type="button" class="button button--secondary" data-action="sell-resource" data-id="${row.id}" data-units="1">Sell 1</button><button type="button" class="button button--secondary" data-action="sell-resource" data-id="${row.id}" data-units="${Math.min(SALE_CAP, row.owned)}">Sell ${Math.min(SALE_CAP, row.owned)}</button></div></article>`).join('') || '<p class="muted">Nothing to sell yet — gather something first.</p>'}</div>
    <p class="field-hint">Sales are paid in coins from the same ledger as work, plus a little XP. Walk to ${escapeHtml(plan.guide.name)} by the work area for the counter to open.</p>
  </section>`;
}

export function travelPanel(state: AppState): string {
  const islands = state.islands.unlockedIds.map(id => ({ id, name: state.islands.names[id] ?? islandDefinition(id)?.name ?? id }));
  return `<section class="card island-work travel-hub" aria-label="Fast travel">
    ${sectionHeading('Fast travel', 'Only unlocked islands accept travel. Travel never changes ownership, placements or unlocks.')}
    <div class="travel-grid">${islands.map(island => {
      const active = state.islands.activeId === island.id;
      return `<button type="button" class="travel-card ${active ? 'is-active' : ''}" data-action="work-travel" data-id="${island.id}" ${active ? 'disabled' : ''}>
        <span class="travel-card__name">${escapeHtml(island.name)}</span>
        <small>${active ? 'You are here' : 'Travel'}</small>
      </button>`;
    }).join('')}</div>
  </section>`;
}

/** The drawer body: the island's own directory, with the shared satchel and travel sheets. */
export function islandWorkPanel(state: AppState, tab: 'directory' | 'guide' | 'shop' | 'shop-tools' | 'shop-items' | 'tools' | 'satchel' | 'travel' = 'directory', now = new Date()): string {
  const islandId = state.islands.activeId;
  const header = `<div class="work-summary"><span>${XP_ICON} ${xpAvailable(state).toLocaleString()} available · ${xpLifetime(state).toLocaleString()} lifetime</span><span>${COIN_ICON} ${state.rewards.coins.toLocaleString()}</span><span>⚡ ${work(state).energy} / ${ENERGY_CAP}</span></div>`;
  const tabs: { key: typeof tab; label: string }[] = [
    { key: 'directory', label: '⛏ Work' }, { key: 'guide', label: '🧑‍🌾 Guide' }, { key: 'shop', label: '🛒 Shop' },
    { key: 'tools', label: '🔧 Tools' }, { key: 'satchel', label: '🎒 Bag' }, { key: 'travel', label: '🧭 Travel' }
  ];
  const tabbar = `<div class="work-tabs" role="tablist">${tabs.map(entry => `<button type="button" role="tab" class="work-tab ${tab === entry.key || (entry.key === 'shop' && tab.startsWith('shop')) ? 'is-active' : ''}" data-action="work-tab" data-panel="${entry.key}">${entry.label}</button>`).join('')}</div>`;
  return `${header}${tabbar}${tabBody(state, islandId, tab, now)}`;
}

function tabBody(state: AppState, islandId: string, tab: 'directory' | 'guide' | 'shop' | 'shop-tools' | 'shop-items' | 'tools' | 'satchel' | 'travel', now: Date): string {
  const directory = `${islandId === 'starter' ? farmSection(state, now) : ''}${resourceSection(state, islandId, now)}${islandId === 'snow' ? expeditionSection(state, now) : ''}${stationSection(state, islandId, now)}`;
  if (tab === 'guide') return guidePanel(state, islandId);
  if (tab === 'shop' || tab === 'shop-tools') return shopPanel(state, 'tools');
  if (tab === 'shop-items') return shopPanel(state, 'items');
  if (tab === 'tools') return toolsPanel(state);
  if (tab === 'satchel') return satchelPanel(state);
  if (tab === 'travel') return travelPanel(state);
  return `<section class="card island-work" aria-label="Work directory">
    ${sectionHeading('Work directory', 'Selecting an activity pays nothing. Walk to the object, perform it, then claim the reward once.')}
    <div class="node-list">${activitiesFor(islandId).filter(activity => activity.target.kind === 'station' || activity.target.kind === 'expedition').map(activity => card(state, activity, stationKey(activity.stationId), now, {})).join('') || '<p class="muted">This island only has resource objects.</p>'}</div>
  </section>${directory}`;
}

export const workPanelTheme = (state: AppState): string => islandDefinition(state.islands.activeId)?.theme ?? 'green';

/** Compact HUD strip used outside the 3D scene. */
export function resourceHud(state: AppState): string {
  const energy = work(state).energy;
  return `<section class="card resource-hud" aria-label="Resource satchel">
    <div class="resource-chips">${(Object.entries(work(state).resources) as [ResourceId, number][]).filter(([, value]) => value > 0).map(([id, value]) => `<span class="resource-chip resource-${id}" title="${escapeHtml(resourceName(id))}">${resourceEmoji(id)}<b>${value}</b><small>${escapeHtml(resourceName(id))}</small></span>`).join('') || '<span class="muted">No resources yet.</span>'}</div>
    <div class="resource-meta"><span>${XP_ICON} ${xpAvailable(state)} available · ${xpLifetime(state)} lifetime</span><span>${icon('leaf', 16)} ${work(state).counts.gathered} gathered</span><span>${icon('crystal', 16)} ${energy} / ${ENERGY_CAP} energy</span></div>
  </section>`;
}

export type { NodeDefinition };
