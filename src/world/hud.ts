// Batch 12 · Section 18: landscape HUD and Android-friendly controls.
// The HUD is plain HTML layered over the SVG world so text stays crisp and buttons remain accessible
// to screen readers; it never renders game state of its own.
import type { AppState } from '../types';
import { levelProgress } from '../data/rewards';
import { icon } from '../components/icons';
import { escapeHtml } from '../components/ui';
import { ENERGY_CAP } from './definitions';
import { dayState, weatherLabel } from './environment';
import { worldIsland } from './layout';
import { nearestInteractable } from './interaction';
import { RESOURCE_KEYS, RESOURCE_LABELS } from './economy';
import { WORLD_ISLANDS } from './layout';

function resourceChips(state: AppState): string {
  const resources = state.world.resources;
  return RESOURCE_KEYS.filter(key => key !== 'energy' && resources[key] > 0).map(key =>
    `<span class="hud-chip hud-chip--${key}" title="${escapeHtml(RESOURCE_LABELS[key])}"><b>${resources[key]}</b>${escapeHtml(RESOURCE_LABELS[key])}</span>`).join('');
}

export function worldHud(state: AppState, now = new Date()): string {
  const world = state.world;
  const level = levelProgress(state.rewards.xp, state.rewards.config).level;
  const island = worldIsland(world.currentIslandId);
  const day = dayState(now);
  const nearest = nearestInteractable(state);
  const energy = Math.min(ENERGY_CAP, world.resources.energy);
  const travelOpen = world.unlockedIds.length > 1;
  return `<div class="world-hud" role="group" aria-label="World status">
    <div class="world-hud__top">
      <div class="hud-island"><span class="hud-island__icon">${icon('island', 18)}</span><div><strong>${escapeHtml(island?.name ?? 'Island')}</strong><small>${escapeHtml(day.phase === 'night' ? 'Night' : day.label)} · ${escapeHtml(weatherLabel(world.weather.type))}</small></div></div>
      <div class="hud-wallet"><span class="hud-chip hud-chip--coins">${icon('coins', 15)}<b>${state.rewards.coins.toLocaleString()}</b></span><span class="hud-chip hud-chip--level">${icon('trophy', 15)}<b>Lv ${level}</b></span></div>
    </div>
    <div class="world-hud__resources">${resourceChips(state)}<span class="hud-chip hud-chip--energy" title="Energy: spent on expeditions and restored over time"><b>${energy}/${ENERGY_CAP}</b>Energy</span></div>
    <div class="world-hud__controls">
      <div class="joystick" id="world-joystick" role="group" aria-label="Movement joystick"><span class="joystick__base"><span class="joystick__knob" id="world-joystick-knob"></span></span></div>
      <div class="world-hud__actions">
        <button type="button" class="world-action world-action--primary" data-action="world-interact" data-id="${escapeHtml(nearest?.id ?? '')}" ${nearest ? '' : 'disabled'} aria-label="${escapeHtml(nearest ? nearest.promptText(state) : 'Nothing nearby to use')}">${icon('walk', 20)}<span>${escapeHtml(nearest ? nearest.promptText(state) : 'Look around')}</span></button>
        <button type="button" class="world-action" data-action="world-open-inventory" aria-label="Open global inventory">${icon('shop', 20)}<span>Bag</span></button>
        <button type="button" class="world-action" data-action="world-open-travel" ${travelOpen ? '' : 'disabled'} aria-label="Fast travel">${icon('globe', 20)}<span>Travel</span></button>
      </div>
    </div>
  </div>`;
}

export function worldMiniMap(state: AppState): string {
  const world = state.world;
  return `<div class="world-minimap" role="img" aria-label="Island map">${WORLD_ISLANDS.map(island => {
    const unlocked = world.unlockedIds.includes(island.id);
    const active = world.currentIslandId === island.id;
    return `<span class="world-minimap__dot ${unlocked ? 'is-unlocked' : 'is-locked'} ${active ? 'is-active' : ''}" data-island="${island.id}" title="${escapeHtml(island.name)}${unlocked ? '' : ' (locked)'}"></span>`;
  }).join('')}</div>`;
}

// Landscape hint strip: one short, dismissible line per HUD action, tracked in the save once.
export function hudHints(state: AppState): { key: string; text: string }[] {
  const seen = new Set(state.world.hintsSeen);
  const hints = [
    { key: 'move', text: 'Drag the joystick to walk. Two fingers orbit the camera.' },
    { key: 'interact', text: 'Stand near a glowing ring and tap the action button.' },
    { key: 'farm', text: 'Habits make crops grow faster — no coins needed.' },
    { key: 'travel', text: 'Unlock islands, then use Travel or walk the bridges.' }
  ];
  return hints.filter(hint => !seen.has(hint.key));
}

export function hudOverlayMarkup(state: AppState): string {
  const hints = hudHints(state);
  if (!hints.length) return '';
  return `<div class="world-hint" role="status"><span>${icon('info', 17)}</span><p>${escapeHtml(hints[0].text)}</p><button type="button" class="text-link" data-action="world-dismiss-hint" data-id="${hints[0].key}">Got it</button></div>`;
}
