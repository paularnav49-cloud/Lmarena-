// Batch 12 · Sections 3, 8, 10–19: the connected world screen.
// This is a presentation layer only: every button dispatches a world command handled by actions.ts.
import type { AppState } from '../types';
import { icon } from '../components/icons';
import { asset, escapeHtml, sectionHeading, textLink } from '../components/ui';
import { itemDefinition, CROPS, ENERGY_CAP } from '../world/definitions';
import { worldScene, defaultWorldView, type WorldViewState } from '../world/render';
import { worldHud, worldMiniMap } from '../world/hud';
import { WORLD_ISLANDS, worldIsland } from '../world/layout';
import { plotsOn, plotStage, growthProgress } from '../world/farming';
import { exchangeAvailability, tradeLines, marketDecorations, marketOpen } from '../world/market';
import { recipeLines, craftingOpen, transformationOpen, transformationsFor } from '../world/crafting';
import { expeditionSummary, expeditionById } from '../world/expeditions';
import { dayState, weatherLabel } from '../world/environment';

export { defaultWorldView };
export type { WorldViewState };

function stateChip(state: string, label: string): string {
  return `<span class="world-state-chip world-state-chip--${state.toLowerCase()}">${escapeHtml(label)}</span>`;
}

function instanceRow(state: AppState, instance: AppState['world']['instances'][number]): string {
  const definition = itemDefinition(instance.definitionId);
  if (!definition) return '';
  const placed = instance.state === 'PLACED';
  const island = instance.islandId ? worldIsland(instance.islandId)?.name ?? instance.islandId : '';
  const transforms = transformationsFor(state, instance.instanceId);
  return `<article class="world-item" data-instance-id="${escapeHtml(instance.instanceId)}">
    <span class="world-item__art color--${definition.color}"><img src="${asset(definition.artwork)}" alt="" width="42" height="42" loading="lazy" /></span>
    <div class="world-item__body"><h3>${escapeHtml(definition.name)}${instance.upgradeLevel > 1 ? ` <small>Lv ${instance.upgradeLevel}</small>` : ''}</h3>
      <p>${placed ? `Placed · ${escapeHtml(island)}` : 'In your bag'} · ${escapeHtml(instance.source === 'CRAFT' ? 'Crafted' : instance.source === 'LEGACY' ? 'Legacy item' : 'From the shop')}</p>
      <div class="world-item__chips">${stateChip(instance.state, placed ? 'Placed' : instance.state === 'BEING_PLACED' ? 'Placing' : 'In bag')}${instance.transform ? '<span class="world-state-chip">Crystal form</span>' : ''}</div>
    </div>
    <div class="world-item__actions">
      ${placed
        ? `<button type="button" class="button button--secondary" data-action="world-remove-item" data-id="${escapeHtml(instance.instanceId)}">${icon('trash', 16)}<span>Remove</span></button>`
        : `<button type="button" class="button button--primary" data-action="world-place-item" data-id="${escapeHtml(instance.instanceId)}">${icon('plus', 16)}<span>Place</span></button>`}
      ${definition.maxLevel > instance.upgradeLevel ? `<button type="button" class="button button--ghost" data-action="world-upgrade" data-id="${escapeHtml(instance.instanceId)}">${icon('sparkles', 16)}<span>Upgrade</span></button>` : ''}
      ${transforms.length ? `<button type="button" class="button button--ghost" data-action="world-open-transform" data-id="${escapeHtml(instance.instanceId)}">${icon('sparkles', 16)}<span>Transform</span></button>` : ''}
    </div>
  </article>`;
}

function inventoryPanel(state: AppState): string {
  const instances = [...state.world.instances].sort((a, b) => Number(a.state === 'PLACED') - Number(b.state === 'PLACED') || a.definitionId.localeCompare(b.definitionId));
  return `<section class="card world-panel" id="world-inventory">${sectionHeading('Global inventory', `${instances.length} owned object${instances.length === 1 ? '' : 's'} · every island shares this list.`, textLink('Shop', 'go-shop'))}
    ${instances.length ? `<div class="world-item-list">${instances.map(instance => instanceRow(state, instance)).join('')}</div>` : `<p class="world-empty">Buy or craft an object and it appears here, on every island, until you place it.</p>`}
  </section>`;
}

function farmPanel(state: AppState): string {
  const plots = plotsOn(state.world, state.world.currentIslandId);
  if (!plots.length) return '';
  const now = Date.now();
  return `<section class="card world-panel" id="world-farm">${sectionHeading('Your fields', 'Habit completions speed crops along. Growth continues while the app is closed.')}
    <div class="world-plot-grid">${plots.map(plot => {
      const stage = plotStage(plot, now);
      const progress = Math.round(growthProgress(plot, now) * 100);
      const ready = stage === 3;
      const label = plot.state === 'EMPTY' ? 'Empty field' : `${plot.crop ? CROPS[plot.crop].name : 'Crop'} · ${ready ? 'ready' : `${progress}%`}`;
      return `<article class="world-plot" data-plot="${plot.id}" data-stage="${stage}"><div class="world-plot__art">${icon(plot.crop === 'pumpkin' ? 'garden' : plot.crop === 'carrot' ? 'flower' : 'sprout', 26)}</div><div><h3>${escapeHtml(label)}</h3><p>${plot.islandId === state.world.currentIslandId ? worldIsland(plot.islandId)?.name : ''}</p></div>
        ${plot.state === 'EMPTY'
          ? (['wheat', 'carrot', 'pumpkin'] as const).map(crop => `<button type="button" class="button button--secondary button--tiny" data-action="world-plant" data-plot="${plot.id}" data-crop="${crop}">${escapeHtml(CROPS[crop].name)}</button>`).join('')
          : ready
            ? `<button type="button" class="button button--primary button--tiny" data-action="world-harvest" data-plot="${plot.id}">${icon('check', 15)}<span>Harvest</span></button>`
            : `<button type="button" class="button button--secondary button--tiny" data-action="world-water" data-plot="${plot.id}">${icon('water', 15)}<span>Water</span></button>`}
      </article>`;
    }).join('')}</div>
  </section>`;
}

function travelPanel(state: AppState): string {
  return `<section class="card world-panel" id="world-travel">${sectionHeading('Islands', 'Walk the bridges, use a portal, or fast travel to any unlocked island.')}
    <div class="world-travel-grid">${WORLD_ISLANDS.map(island => {
      const unlocked = state.world.unlockedIds.includes(island.id);
      const active = state.world.currentIslandId === island.id;
      return `<article class="world-travel-card ${unlocked ? 'is-unlocked' : 'is-locked'} ${active ? 'is-active' : ''}" data-island="${island.id}">
        <img src="${asset(island.terrain)}" alt="" loading="lazy" />
        <div><h3>${escapeHtml(island.name)}</h3><p>${escapeHtml(island.description)}</p>
          ${unlocked
            ? `<button type="button" class="button button--${active ? 'secondary' : 'primary'} button--tiny" data-action="world-travel" data-id="${island.id}" ${active ? 'disabled' : ''}>${active ? 'You are here' : 'Fast travel'}</button>`
            : `<button type="button" class="button button--secondary button--tiny" data-action="island-unlock" data-id="${island.id}" data-price="${island.price}">${icon('lock', 15)}<span>Unlock · ${island.price.toLocaleString()}</span></button>`}
        </div></article>`;
    }).join('')}</div>
  </section>`;
}

function marketPanel(state: AppState): string {
  const open = marketOpen(state);
  const decorations = marketDecorations(state);
  return `<section class="card world-panel" id="world-market">${sectionHeading('Desert marketplace', open ? 'Trade crops and fish for building materials, or buy desert decorations.' : 'Unlock Desert Island to open the marketplace.')}
    <div class="world-trade-list">${tradeLines(state).map(line => {
      const availability = exchangeAvailability(state, line.id);
      return `<article class="world-trade ${availability.ok ? '' : 'is-blocked'}"><div><strong>${escapeHtml(line.label)}</strong><small>${availability.ok ? 'Available now' : escapeHtml(availability.reason ?? '')}</small></div><button type="button" class="button button--secondary button--tiny" data-action="world-trade" data-id="${line.id}" ${availability.ok ? '' : 'disabled'}>Trade</button></article>`;
    }).join('')}</div>
    ${decorations.length ? `<div class="world-shop-strip">${decorations.map(item => `<article class="world-shop-item"><span class="world-item__art color--${item.color}"><img src="${asset(item.artwork)}" alt="" width="38" height="38" /></span><div><h3>${escapeHtml(item.name)}</h3><p>${item.price.toLocaleString()} coins · ${item.owned} owned</p></div><button type="button" class="button button--secondary button--tiny" data-action="world-market-buy" data-id="${item.id}" ${open && state.rewards.coins >= item.price ? '' : 'disabled'}>Buy</button></article>`).join('')}</div>` : ''}
  </section>`;
}

function craftPanel(state: AppState): string {
  return `<section class="card world-panel" id="world-craft">${sectionHeading('Volcanic forge', craftingOpen(state) ? 'Spend gathered materials to craft decorations. Crafted objects enter the same global inventory.' : 'Unlock Volcanic Island to reach the forge.')}
    <div class="world-recipe-list">${recipeLines(state).map(recipe => `<article class="world-recipe ${recipe.available ? '' : 'is-blocked'}"><div><h3>${escapeHtml(recipe.name)}</h3><p>${escapeHtml(recipe.description)}</p><small>${Object.entries(recipe.ingredients).map(([key, amount]) => `${amount ?? 0} ${key}`).join(' · ')}</small></div><button type="button" class="button button--secondary button--tiny" data-action="world-craft" data-id="${recipe.id}" ${recipe.available ? '' : 'disabled'}>Craft</button></article>`).join('')}</div>
  </section>`;
}

function expeditionPanel(state: AppState): string {
  const summary = expeditionSummary(state);
  const active = summary.active;
  return `<section class="card world-panel" id="world-expedition">${sectionHeading('Snow expeditions', summary.open ? `Energy ${state.world.resources.energy}/${ENERGY_CAP} · expeditions are paid for with energy, never with coins.` : 'Unlock Snow Island to reach the expedition camp.')}
    ${active ? `<div class="world-expedition-active"><h3>${escapeHtml(expeditionById(active.id)?.name ?? 'Expedition')} · ${escapeHtml(active.state.toLowerCase())}</h3>
      <ul class="world-objectives">${active.objectives.map(objective => `<li class="${objective.progress >= objective.target ? 'is-done' : ''}">${icon(objective.progress >= objective.target ? 'check' : 'flag', 15)}<span>${escapeHtml(objective.label)}</span><b>${objective.progress}/${objective.target}</b></li>`).join('')}</ul>
      <div class="button-row">${active.state === 'COMPLETE' ? `<button type="button" class="button button--primary" data-action="world-expedition-claim">${icon('trophy', 17)}<span>Claim reward</span></button>` : ''}<button type="button" class="button button--secondary" data-action="world-expedition-abandon">Abandon</button></div></div>` : ''}
    ${active && active.state !== 'CLAIMED' ? '' : `<div class="world-recipe-list">${summary.options.map(option => `<article class="world-recipe ${option.affordable ? '' : 'is-blocked'}"><div><h3>${escapeHtml(option.name)}</h3><p>${escapeHtml(option.description)}</p><small>${option.energy} energy · ${option.objectives.map(objective => objective.label).join(' · ')}</small></div><button type="button" class="button button--secondary button--tiny" data-action="world-expedition-start" data-id="${option.id}" ${summary.open && option.affordable ? '' : 'disabled'}>Start</button></article>`).join('')}</div>`}
  </section>`;
}

function transformPanel(state: AppState): string {
  const transformable = state.world.instances.filter(instance => transformationsFor(state, instance.instanceId).length > 0);
  return `<section class="card world-panel" id="world-transform">${sectionHeading('Crystal transformation', transformationOpen(state) ? 'Turn an owned object into its crystal form. The same object changes — nothing is duplicated.' : 'Unlock Crystal Island to use the crystal forge.')}
    ${transformable.length ? `<div class="world-recipe-list">${transformable.map(instance => {
      const definition = itemDefinition(instance.definitionId);
      return `<article class="world-recipe"><div><h3>${escapeHtml(definition?.name ?? instance.definitionId)}</h3><p>${transformationsFor(state, instance.instanceId).map(entry => `${entry.name} · ${Object.entries(entry.cost).map(([key, amount]) => `${amount} ${key}`).join(' + ')}`).join(' · ')}</p></div><div class="world-transform-actions">${transformationsFor(state, instance.instanceId).map(entry => `<button type="button" class="button button--secondary button--tiny" data-action="world-transform" data-id="${escapeHtml(instance.instanceId)}" data-def="${escapeHtml(entry.id)}" ${entry.available && transformationOpen(state) ? '' : 'disabled'}>${escapeHtml(entry.name)}</button>`).join('')}</div></article>`;
    }).join('')}</div>` : `<p class="world-empty">Own a pine, fountain, lantern or ancient monument and unlock Crystal Island to transform it.</p>`}
  </section>`;
}

function resourcePanel(state: AppState): string {
  const now = new Date();
  const day = dayState(now);
  const resources = state.world.resources;
  const keys: [string, string][] = [['wood', 'Wood'], ['stone', 'Stone'], ['wheat', 'Wheat'], ['carrot', 'Carrots'], ['pumpkin', 'Pumpkins'], ['fish', 'Fish'], ['crystal', 'Crystal']];
  return `<section class="card world-panel" id="world-resources">${sectionHeading('Gathered materials', `${day.label} · ${weatherLabel(state.world.weather.type)} · Energy ${resources.energy}/${ENERGY_CAP}.`)}
    <div class="world-resource-grid">${keys.map(([key, label]) => `<div class="world-resource"><strong>${resources[key as keyof typeof resources]}</strong><span>${label}</span></div>`).join('')}</div>
    <div class="world-quality-row"><span>${icon('sparkles', 16)} Visual quality: <strong>${state.world.quality === 'low' ? 'Performance' : 'Full'}</strong></span><button type="button" class="button button--secondary button--tiny" data-action="world-toggle-quality">${state.world.quality === 'low' ? 'Use full effects' : 'Use performance mode'}</button></div>
  </section>`;
}

// Fullscreen landscape view, opened from the Island tab. The whole world (scene, HUD, joystick and
// management panels) lives inside one rotated-safe container so it works even when the device stays
// in portrait and the orientation lock is unavailable.
export function worldOverlayScreen(state: AppState, view: WorldViewState = defaultWorldView(), moving = false): string {
  const scene = worldScene(state, view, new Date(), moving);
  const island = worldIsland(state.world.currentIslandId);
  return `<div class="world-overlay" id="world-overlay" role="dialog" aria-modal="true" aria-label="Island world view">
    <div class="world-overlay__rotate">
      <div class="world-overlay__bar">
        <span class="world-overlay__title">${icon('island', 18)}<strong>${escapeHtml(island?.name ?? 'Your world')}</strong><small>${escapeHtml(state.island.name)} · landscape view</small></span>
        <button type="button" class="button button--secondary button--tiny" data-action="world-close">${icon('close', 16)}<span>Close</span></button>
      </div>
      <div class="world-overlay__body">
        <div class="world-overlay__stage" id="world-canvas-wrap">
          ${scene.markup}
          ${worldMiniMap(state)}
        </div>
        ${worldHud(state, new Date())}
      </div>
      <details class="world-overlay__sheet">
        <summary>${icon('grid', 16)}<span>Manage world</span></summary>
        <div class="world-overlay__panels">
          ${resourcePanel(state)}
          ${farmPanel(state)}
          ${travelPanel(state)}
          ${inventoryPanel(state)}
          ${marketPanel(state)}
          ${craftPanel(state)}
          ${expeditionPanel(state)}
          ${transformPanel(state)}
        </div>
      </details>
      <p class="world-status-line" role="status" id="world-status">${escapeHtml(scene.phase)} · ${escapeHtml(scene.weatherLabel)}</p>
    </div>
  </div>`;
}

// Purchase dialog shown once per barrier approach (Section 3): name, preview, purpose, price,
// current balance, Buy and Cancel.
export function barrierDialog(state: AppState, destinationId: string): string {
  const island = WORLD_ISLANDS.find(entry => entry.id === destinationId);
  if (!island) return '';
  const shortfall = Math.max(0, island.price - state.rewards.coins);
  const affordable = shortfall === 0;
  const purpose = island.purpose ?? island.description;
  return `<div class="form-modal barrier-dialog"><span class="modal__symbol color--blue">${icon('lock', 27)}</span><h2>${escapeHtml(island.name)}</h2>
    <img class="barrier-dialog__preview" src="${asset(island.terrain)}" alt="" width="220" height="120" loading="lazy" />
    <p class="muted">${escapeHtml(purpose)}</p>
    <div class="info-box">${icon('coins', 21)}<p><strong>${island.price.toLocaleString()} coins</strong> · you have ${state.rewards.coins.toLocaleString()}${affordable ? '' : ` · ${shortfall.toLocaleString()} more needed`}</p></div>
    ${affordable ? '' : '<p class="field-hint">Complete scheduled habits to earn the difference. Nothing has been deducted.</p>'}
    <div class="button-row"><button type="button" class="button button--secondary" data-action="close-modal">Cancel</button><button type="button" class="button button--primary" data-action="island-unlock-confirm" data-id="${island.id}" ${affordable ? '' : 'disabled'}>${icon('lock', 18)}<span>Buy island</span></button></div>
  </div>`;
}

// Crop picker used by the HUD when an empty field is tapped.
export function cropPicker(plotId: string): string {
  return `<div class="form-modal"><span class="modal__symbol color--green">${icon('sprout', 27)}</span><h2>Plant a seed</h2><p class="muted">Crops keep growing while the app is closed, and each completed habit speeds them up.</p><div class="crop-picker">${(['wheat', 'carrot', 'pumpkin'] as const).map(crop => `<button type="button" class="crop-choice" data-action="world-plant" data-plot="${escapeHtml(plotId)}" data-crop="${crop}"><strong>${escapeHtml(CROPS[crop].name)}</strong><small>${Math.round(CROPS[crop].durationMs / 3600000)}h · yields ${CROPS[crop].yield}</small></button>`).join('')}</div><div class="button-row"><button type="button" class="button button--secondary" data-action="close-modal">Cancel</button></div></div>`;
}
