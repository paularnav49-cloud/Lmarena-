// Batch 12 · Sections 2, 6, 9, 17: adapted-isometric renderer for the connected world.
// The Batch 11 project draws with SVG, so Batch 12 keeps that engine: one SVG scene, one projection,
// one depth sort. Islands, bridges, decorations, gameplay nodes and the character all come from the
// single world save, and nothing is re-derived from a second inventory.
import type { AppState } from '../types';
import type { ItemInstance, WeatherType } from './types';
import { BRIDGES, OCEAN_LEVEL, PORTALS, WORLD_ISLANDS, worldIsland } from './layout';
import { wrapYaw } from './camera';
import { itemDefinition } from './definitions';
import { characterMarkup, characterState, type CharacterState } from './character';
import { dayState, skyEffects, weatherLabel } from './environment';
import { plotStage } from './farming';
import { nodeReady, fishingReady, digReady } from './gathering';
import { nearInteractables } from './interaction';
import { escapeHtml } from '../components/ui';

export const ISO = { x: 0.62, z: 0.36 } as const;
export const BASE_SCALE = 1.7;
export const CHARACTER_PIXELS = 26;

export interface WorldViewState {
  zoom: number;
  moving: boolean;
  selectedInstanceId: string;
  placingInstanceId: string;
  actAt: number;
}

export const defaultWorldView = (): WorldViewState => ({ zoom: 1, moving: false, selectedInstanceId: '', placingInstanceId: '', actAt: 0 });

export interface Projected { x: number; y: number; depth: number; }

// Yaw rotates the world, then the isometric squash is applied. Depth is the rotated z-in-plane value.
export function project(x: number, z: number, yaw: number, scale = BASE_SCALE): Projected {
  const rad = (wrapYaw(yaw) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const rx = x * cos - z * sin;
  const rz = x * sin + z * cos;
  return { x: (rx - rz) * ISO.x * scale, y: (rx + rz) * ISO.z * scale, depth: rx + rz };
}

// Inverse of `project`, used for tap-to-place and tap-to-select.
export function unproject(screenX: number, screenY: number, offsetX: number, offsetY: number, yaw: number, scale = BASE_SCALE): { x: number; z: number } {
  const px = (screenX - offsetX) / (ISO.x * scale);
  const py = (screenY - offsetY) / (ISO.z * scale);
  const rx = (px + py) / 2;
  const rz = (py - px) / 2;
  const rad = (wrapYaw(yaw) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return { x: rx * cos + rz * sin, z: -rx * sin + rz * cos };
}

function assetPath(path: string): string {
  return path.startsWith('./') ? path : `./${path.replace(/^\.?\//, '')}`;
}

function ellipseClip(id: string, cx: number, cy: number, rx: number, ry: number): string {
  return `<clipPath id="${id}"><ellipse cx="${cx.toFixed(2)}" cy="${cy.toFixed(2)}" rx="${rx.toFixed(2)}" ry="${ry.toFixed(2)}"/></clipPath>`;
}

function weatherMarkup(type: WeatherType, width: number, height: number, seed: number, quality: 'high' | 'low' = 'high'): string {
  if (type === 'clear' || type === 'cloudy') return '';
  const density = quality === 'low' ? 0.45 : 1;
  const count = Math.max(3, Math.round((type === 'rain' ? 26 : type === 'snow' ? 22 : type === 'fog' ? 3 : 14) * density));
  const parts: string[] = [];
  for (let i = 0; i < count; i++) {
    const x = ((seed * 37 + i * 97) % width);
    const y = ((seed * 53 + i * 61) % height);
    if (type === 'rain') parts.push(`<line class="world-weather world-weather--rain" x1="${x}" y1="${y}" x2="${x - 3}" y2="${y + 14}" />`);
    else if (type === 'snow') parts.push(`<circle class="world-weather world-weather--snow" cx="${x}" cy="${y}" r="${2 + (i % 3)}" />`);
    else if (type === 'fog') parts.push(`<ellipse class="world-weather world-weather--fog" cx="${x}" cy="${y}" rx="${140 + i * 30}" ry="${26 + i * 8}" />`);
    else parts.push(`<path class="world-weather world-weather--leaves" d="M${x} ${y}q6 4 2 10q-7-2-2-10Z" />`);
  }
  return `<g class="world-weather-layer">${parts.join('')}</g>`;
}

function islandMarkup(state: AppState, islandId: string, yaw: number, scale: number, active: boolean): string {
  const island = worldIsland(islandId);
  if (!island) return '';
  const center = project(island.center.x, island.center.z, yaw, scale);
  const clipped = state.world.unlockedIds.includes(islandId);
  const rx = island.radius * ISO.x * scale * 1.05;
  const ry = island.radius * ISO.z * scale * 1.05;
  const clipId = `island-clip-${island.id}`;
  return `<g class="world-island ${clipped ? '' : 'is-locked'} ${active ? 'is-active' : ''}" data-island="${island.id}">
    ${ellipseClip(clipId, center.x, center.y, rx, ry)}
    <ellipse cx="${center.x.toFixed(2)}" cy="${center.y.toFixed(2)}" rx="${rx.toFixed(2)}" ry="${ry.toFixed(2)}" fill="#25493B" opacity="${clipped ? 0.35 : 0.2}"/>
    <image href="${assetPath(island.terrain)}" x="${(center.x - rx).toFixed(2)}" y="${(center.y - ry).toFixed(2)}" width="${(rx * 2).toFixed(2)}" height="${(ry * 2).toFixed(2)}" clip-path="url(#${clipId})" opacity="${clipped ? 1 : 0.45}" preserveAspectRatio="none"/>
    ${clipped ? '' : `<g class="world-locked-label" transform="translate(${center.x.toFixed(2)} ${center.y.toFixed(2)})"><rect x="-44" y="-12" width="88" height="24" rx="12"/><text y="4" text-anchor="middle">${escapeHtml(island.price.toLocaleString())} coins</text></g>`}
    <text class="world-island-label" x="${center.x.toFixed(2)}" y="${(center.y + ry + 15).toFixed(2)}" text-anchor="middle">${escapeHtml(island.name)}</text>
  </g>`;
}

function bridgeMarkup(state: AppState, yaw: number, scale: number): string {
  const parts: string[] = [];
  for (const bridge of BRIDGES) {
    const a = project(bridge.start.x, bridge.start.z, yaw, scale);
    const b = project(bridge.end.x, bridge.end.z, yaw, scale);
    const open = state.world.unlockedIds.includes(bridge.from) && state.world.unlockedIds.includes(bridge.to);
    parts.push(`<line class="world-bridge ${open ? 'is-open' : 'is-locked'}" x1="${a.x.toFixed(2)}" y1="${a.y.toFixed(2)}" x2="${b.x.toFixed(2)}" y2="${b.y.toFixed(2)}" stroke-width="${Math.max(5, bridge.width * ISO.z * scale * 2).toFixed(1)}" data-bridge="${bridge.id}"/>`);
  }
  for (const portal of PORTALS) {
    const p = project(portal.position.x, portal.position.z, yaw, scale);
    const open = state.world.unlockedIds.includes(portal.to);
    parts.push(`<g class="world-portal ${open ? 'is-open' : 'is-locked'}" transform="translate(${p.x.toFixed(2)} ${p.y.toFixed(2)})"><ellipse rx="17" ry="9"/><ellipse rx="9" ry="5" opacity="0.7"/></g>`);
  }
  return parts.join('');
}

function instanceMarkup(instance: ItemInstance, yaw: number, scale: number, view: WorldViewState): string {
  if (instance.state !== 'PLACED' || !instance.position || !instance.islandId) return '';
  const point = project(instance.position.x, instance.position.z, yaw, scale);
  const definition = itemDefinition(instance.definitionId);
  if (!definition) return '';
  const size = Math.max(14, definition.footprint.w * ISO.x * scale * (instance.scale || 1) * 3.1) * (1 + (instance.upgradeLevel - 1) * 0.09);
  const selected = view.selectedInstanceId === instance.instanceId;
  const translucent = view.moving && selected;
  return `<g class="world-instance ${selected ? 'is-selected' : ''}" data-instance-id="${escapeHtml(instance.instanceId)}" data-island="${escapeHtml(instance.islandId)}" transform="translate(${(point.x - size / 2).toFixed(2)} ${(point.y - size * 0.92).toFixed(2)})" opacity="${translucent ? 0.55 : 1}" data-depth="${point.depth.toFixed(2)}">
    <image href="${assetPath(definition.artwork)}" width="${size.toFixed(1)}" height="${size.toFixed(1)}" aria-hidden="true"/>
    ${selected ? `<rect class="world-instance-ring" x="-2" y="-2" width="${(size + 4).toFixed(1)}" height="${(size + 4).toFixed(1)}" rx="7"/>` : ''}
    <title>${escapeHtml(definition.name)}${instance.upgradeLevel > 1 ? ` · level ${instance.upgradeLevel}` : ''}</title>
  </g>`;
}

function farmMarkup(state: AppState, yaw: number, scale: number, now: number): string {
  return state.world.farm.filter(plot => plot.islandId === state.world.currentIslandId).map(plot => {
    const point = project(plot.position.x, plot.position.z, yaw, scale);
    const stage = plotStage(plot, now);
    return `<g class="world-farm" data-farm="${plot.id}" data-stage="${stage}" transform="translate(${point.x.toFixed(2)} ${point.y.toFixed(2)})"><ellipse class="world-farm__soil" rx="13" ry="7"/><path class="world-farm__crop world-farm__crop--${plot.crop ?? 'empty'}" d="M0 1v-${stage * 4}"/></g>`;
  }).join('');
}

function nodeMarkup(state: AppState, yaw: number, scale: number, now: number): string {
  const parts: string[] = [];
  for (const node of state.world.nodes) {
    if (node.islandId !== state.world.currentIslandId) continue;
    const point = project(node.position.x, node.position.z, yaw, scale);
    const ready = nodeReady(node, now);
    parts.push(`<g class="world-node world-node--${node.kind} ${ready ? '' : 'is-spent'}" data-node="${node.id}" transform="translate(${point.x.toFixed(2)} ${point.y.toFixed(2)})"><ellipse class="world-node__shadow" rx="9" ry="4"/><path class="world-node__body" d="${node.kind === 'tree' ? 'M0 0v-16m0 4-7-6m7 10 7-6' : 'M-7 0l3-9 8-2 4 7-4 4Z'}"/></g>`);
  }
  for (const hole of state.world.fishing) {
    if (state.world.currentIslandId !== 'snow') continue;
    const point = project(hole.position.x, hole.position.z, yaw, scale);
    parts.push(`<g class="world-node world-node--fishing ${fishingReady(hole, now) ? '' : 'is-spent'}" data-fishing="${hole.id}" transform="translate(${point.x.toFixed(2)} ${point.y.toFixed(2)})"><ellipse rx="11" ry="6"/></g>`);
  }
  for (const site of state.world.excavation) {
    if (state.world.currentIslandId !== 'snow') continue;
    const point = project(site.position.x, site.position.z, yaw, scale);
    parts.push(`<g class="world-node world-node--dig ${digReady(site, now) ? '' : 'is-spent'}" data-dig="${site.id}" transform="translate(${point.x.toFixed(2)} ${point.y.toFixed(2)})"><ellipse rx="9" ry="5"/><path d="M-3 1 3-1"/></g>`);
  }
  return parts.join('');
}

function interactableMarkup(state: AppState, yaw: number, scale: number): string {
  const near = nearInteractables(state);
  const nearest = near[0];
  return near.map(entry => {
    const point = project(entry.x, entry.z, yaw, scale);
    return `<circle class="world-interactable ${nearest?.id === entry.id ? 'is-nearest' : ''}" data-interact="${escapeHtml(entry.id)}" data-action-id="${escapeHtml(entry.id)}" cx="${point.x.toFixed(2)}" cy="${point.y.toFixed(2)}" r="14"/>`;
  }).join('');
}

export interface WorldScene { markup: string; playerState: CharacterState; weatherLabel: string; phase: string; }

export function worldScene(state: AppState, view: WorldViewState, now = new Date(), moving = false, interactElapsed = 0): WorldScene {
  const world = state.world;
  const yaw = world.camera.yaw;
  const scale = BASE_SCALE * Math.max(0.75, Math.min(1.6, view.zoom));
  const playerProjected = project(world.player.position.x, world.player.position.z, yaw, scale);
  const width = 720;
  const height = 540;
  // Camera follows the player, keeping them slightly below centre so the path ahead is visible.
  const offsetX = width / 2 - playerProjected.x;
  const offsetY = height * 0.58 - playerProjected.y;
  const day = dayState(now);
  const weather = world.weather.type;
  const effects = skyEffects(day, weather);
  const nearby = nearInteractables(state)[0];
  const stage = characterState(moving ? 3.4 : 0, Boolean(nearby) && interactElapsed > 0 && interactElapsed < 900, false);

  const islands = WORLD_ISLANDS.map(island => islandMarkup(state, island.id, yaw, scale, island.id === world.currentIslandId)).join('');
  const instances = world.instances
    .filter(instance => instance.islandId === world.currentIslandId)
    .map(instance => ({ instance, point: project(instance.position!.x, instance.position!.z, yaw, scale) }))
    .sort((a, b) => a.point.depth - b.point.depth)
    .map(entry => instanceMarkup(entry.instance, yaw, scale, view))
    .join('');

  const body = `<svg class="world-canvas" id="world-canvas" viewBox="0 0 ${width} ${height}" role="application" aria-label="Connected world, ${escapeHtml(worldIsland(world.currentIslandId)?.name ?? 'island')}" data-phase="${day.phase}" data-weather="${weather}" data-zoom="${view.zoom.toFixed(2)}">
    <defs>
      <radialGradient id="world-ocean" cx="50%" cy="45%" r="70%"><stop offset="0%" stop-color="#9ED8D1"/><stop offset="100%" stop-color="#5F9FB0"/></radialGradient>
      <linearGradient id="world-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${day.tint}"/><stop offset="100%" stop-color="#CFEAD8"/></linearGradient>
    </defs>
    <rect width="${width}" height="${height}" fill="url(#world-sky)"/>
    <g id="world-camera" data-offset-x="${offsetX.toFixed(2)}" data-offset-y="${offsetY.toFixed(2)}" data-scale="${scale.toFixed(3)}" data-yaw="${wrapYaw(yaw).toFixed(2)}" transform="translate(${offsetX.toFixed(2)} ${offsetY.toFixed(2)})">
      <ellipse cx="0" cy="-40" rx="640" ry="330" fill="url(#world-ocean)" opacity="0.55"/>
      ${islands}
      ${bridgeMarkup(state, yaw, scale)}
      ${farmMarkup(state, yaw, scale, now.getTime())}
      ${nodeMarkup(state, yaw, scale, now.getTime())}
      ${instances}
      ${interactableMarkup(state, yaw, scale)}
      <g id="world-player" data-x="${world.player.position.x.toFixed(2)}" data-z="${world.player.position.z.toFixed(2)}" transform="translate(${playerProjected.x.toFixed(2)} ${playerProjected.y.toFixed(2)})">
        ${characterMarkup({
          x: 0,
          y: 0,
          scale: CHARACTER_PIXELS / 1.8,
          facing: world.player.facing,
          state: stage,
          elapsedMs: now.getTime() + interactElapsed,
          name: 'Your character'
        })}
      </g>
    </g>
    <rect class="world-night" width="${width}" height="${height}" fill="#16233F" opacity="${(effects.overlay * 0.55).toFixed(2)}"/>
    ${weatherMarkup(weather, width, height, now.getMinutes(), world.quality)}
    ${weather !== 'clear' ? `<text class="world-weather-caption" x="16" y="26">${escapeHtml(weatherLabel(weather))}</text>` : ''}
  </svg>`;

  return { markup: body, playerState: stage, weatherLabel: weatherLabel(weather), phase: day.label };
}

export function worldDepthSort(items: { depth: number }[]): number[] {
  return items.map((item, index) => ({ depth: item.depth, index })).sort((a, b) => a.depth - b.depth || a.index - b.index).map(item => item.index);
}

export { OCEAN_LEVEL };
