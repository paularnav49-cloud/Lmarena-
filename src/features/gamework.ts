import type { AppState } from '../types';
import { islandDefinition } from '../data/islands';
import { escapeHtml } from '../components/ui';
import { cropState, farmPlots, formatDuration, nodeState, positionedNodes, runWorkAction, work, type NodeDefinition } from '../data/world';
import { islandWorkPanel } from './work';

// Batch 12 lives inside the existing View Island environment. This module owns the in-world work
// drawer (farm, gathering, market, expeditions, forge, crystal, satchel, travel), the proximity
// prompt and the bridge between the 3D scene and the work actions. Nothing here renders a page:
// every control is an overlay of the landscape game that `startGame3d` already runs.

export interface WorkTarget {
  kind: 'plot' | 'node';
  id: string;
  action?: 'plant' | 'water' | 'harvest' | 'collect';
  label: string;
  hint: string;
  distance: number;
}

const TILE_STEP = 1.25;
const TILE_CENTER = 3.5;
const REACH = 1.9;

export const tileToWorld = (tile: { x: number; y: number }): { x: number; z: number } => ({ x: (tile.x - TILE_CENTER) * TILE_STEP, z: (tile.y - TILE_CENTER) * TILE_STEP });
export const worldToTile = (x: number, z: number): { x: number; y: number } => ({ x: Math.round(x / TILE_STEP + TILE_CENTER), y: Math.round(z / TILE_STEP + TILE_CENTER) });

/** The nearest plot or node the player can act on right now (pure: unit tested). */
export function nearbyTargets(state: AppState, x: number, z: number, reach = REACH, now = new Date()): WorkTarget[] {
  const targets: WorkTarget[] = [];
  for (const plot of farmPlots(state, state.islands.activeId)) {
    const point = tileToWorld(plot);
    const distance = Math.hypot(point.x - x, point.z - z);
    if (distance > reach) continue;
    const status = cropState(plot, now);
    if (status.state === 'planted') targets.push({ kind: 'plot', id: plot.id, action: 'water', label: 'Water the plot', hint: status.label, distance });
    else if (status.state === 'ready') targets.push({ kind: 'plot', id: plot.id, action: 'harvest', label: 'Harvest', hint: status.label, distance });
    else if (status.state === 'growing') targets.push({ kind: 'plot', id: plot.id, label: 'Still growing', hint: `${status.label} · ${formatDuration(status.remainingMs)}`, distance });
    else targets.push({ kind: 'plot', id: plot.id, label: 'Plant a crop', hint: 'Open the farm to choose wheat, carrot or pumpkin', distance });
  }
  for (const node of positionedNodes(state, state.islands.activeId)) {
    const point = tileToWorld(node);
    const distance = Math.hypot(point.x - x, point.z - z);
    if (distance > reach) continue;
    const status = nodeState(state, node, now);
    if (status.ready) targets.push({ kind: 'node', id: `${node.islandId}:${node.id}`, action: 'collect', label: node.kind === 'hole' ? 'Cast the line' : node.kind === 'dig' ? 'Dig here' : 'Collect', hint: node.name, distance });
    else targets.push({ kind: 'node', id: `${node.islandId}:${node.id}`, label: 'Resting', hint: `${node.name} · ${formatDuration(status.remainingMs)}`, distance });
  }
  return targets.sort((a, b) => a.distance - b.distance);
}

export const promptFor = (state: AppState, x: number, z: number, now = new Date()): WorkTarget | undefined => nearbyTargets(state, x, z, REACH, now)[0];

const PANEL_TABS: { key: string; label: string; icon: string }[] = [
  { key: 'farm', label: 'Farm', icon: '🌾' },
  { key: 'gather', label: 'Gather', icon: '🌳' },
  { key: 'market', label: 'Market', icon: '🪙' },
  { key: 'expedition', label: 'Expeditions', icon: '🏕️' },
  { key: 'forge', label: 'Forge', icon: '🔨' },
  { key: 'crystal', label: 'Crystal', icon: '💎' },
  { key: 'satchel', label: 'Satchel', icon: '🎒' },
  { key: 'travel', label: 'Travel', icon: '🧭' }
];

const tabsForTheme = (theme: string): string[] => theme === 'forest' ? ['gather', 'satchel', 'travel']
  : theme === 'desert' ? ['market', 'satchel', 'travel']
    : theme === 'snow' ? ['expedition', 'satchel', 'travel']
      : theme === 'volcanic' ? ['forge', 'satchel', 'travel']
        : theme === 'crystal' ? ['crystal', 'satchel', 'travel']
          : ['farm', 'satchel', 'travel'];

/** The landscape work drawer, part of the game HUD, hidden until the player opens it. */
export function gameWorkDrawer(state: AppState): string {
  const theme = islandDefinition(state.islands.activeId)?.theme ?? 'green';
  const tabs = tabsForTheme(theme);
  const energy = work(state).energy;
  return `<div class="game-work" data-open="false" aria-hidden="true" aria-label="Island work">
    <div class="game-work__head">
      <strong>${escapeHtml(state.island.name)}</strong>
      <span class="game-work__energy">⚡ ${energy}</span>
      <button type="button" class="game-work__close" data-game-action="work-close" aria-label="Close island work">✕</button>
    </div>
    <div class="game-work__tabs" role="tablist">${tabs.map((key, index) => {
      const tab = PANEL_TABS.find(entry => entry.key === key)!;
      return `<button type="button" role="tab" class="game-work__tab ${index === 0 ? 'is-active' : ''}" data-game-action="work-tab" data-panel="${tab.key}">${tab.icon} ${tab.label}</button>`;
    }).join('')}</div>
    <div class="game-work__body" data-work-body>${islandWorkPanel(state)}</div>
  </div>
  <div class="game-prompt" data-open="false" aria-live="polite"><span class="game-prompt__text"></span><button type="button" class="game-prompt__button" data-game-action="work-prompt"></button></div>
  <div class="game-toast" data-open="false" role="status"></div>`;
}

export interface GameWorkApi {
  player(x: number, z: number): void;
  interact(key: string): void;
  open(): void;
  close(): void;
  isOpen(): boolean;
  destroy(): void;
}

interface GameWorkOptions {
  getState: () => AppState;
  apply: (fn: (state: AppState) => AppState) => void;
  onOpenChange?: (open: boolean) => void;
}

/** Wire the drawer, prompt and toasts inside an already-running 3D viewer. */
export function wireGameWork(root: HTMLElement, options: GameWorkOptions): GameWorkApi {
  const drawer = root.querySelector<HTMLElement>('.game-work');
  const body = root.querySelector<HTMLElement>('[data-work-body]');
  const prompt = root.querySelector<HTMLElement>('.game-prompt');
  const promptText = root.querySelector<HTMLElement>('.game-prompt__text');
  const promptButton = root.querySelector<HTMLButtonElement>('.game-prompt__button');
  const toastEl = root.querySelector<HTMLElement>('.game-toast');
  let target: WorkTarget | undefined;
  let position = { x: 0, z: 0 };
  let toastTimer = 0;

  const isOpen = (): boolean => drawer?.dataset.open === 'true';

  const toast = (message: string): void => {
    if (!toastEl) return;
    toastEl.textContent = message;
    toastEl.dataset.open = 'true';
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => { if (toastEl) toastEl.dataset.open = 'false'; }, 2600);
  };

  const refresh = (): void => {
    if (!body) return;
    body.innerHTML = islandWorkPanel(options.getState());
    const energy = drawer?.querySelector<HTMLElement>('.game-work__energy');
    if (energy) energy.textContent = `⚡ ${work(options.getState()).energy}`;
  };

  const setOpen = (open: boolean): void => {
    if (!drawer) return;
    drawer.dataset.open = open ? 'true' : 'false';
    drawer.setAttribute('aria-hidden', open ? 'false' : 'true');
    if (open) refresh();
    options.onOpenChange?.(open);
  };

  const scrollToPanel = (panel: string): void => {
    const scroll = panel === 'satchel' ? 'Your satchel' : panel === 'travel' ? 'Fast travel' : '';
    if (!body || !scroll) return;
    const heading = [...body.querySelectorAll<HTMLElement>('h2')].find(element => (element.textContent ?? '').includes(scroll));
    heading?.closest('section')?.scrollIntoView({ block: 'nearest' });
  };

  const updatePrompt = (): void => {
    if (!prompt || !promptText || !promptButton) return;
    if (isOpen()) { prompt.dataset.open = 'false'; return; }
    target = promptFor(options.getState(), position.x, position.z);
    if (!target) { prompt.dataset.open = 'false'; return; }
    prompt.dataset.open = 'true';
    promptText.textContent = `${target.label} · ${target.hint}`;
    promptButton.textContent = target.action ? 'Do it' : 'Open';
    promptButton.disabled = false;
  };

  const run = (action: string, payload: Record<string, string>): void => {
    const result = runWorkAction(options.getState(), action, payload);
    if (result.state !== options.getState()) options.apply(() => result.state);
    toast(result.message);
    refresh();
    updatePrompt();
  };

  const interact = (key: string): void => {
    const state = options.getState();
    const [, nodeId] = key.split(':');
    if (key.startsWith('plot:')) {
      const plot = farmPlots(state, state.islands.activeId).find(entry => entry.id === nodeId);
      if (!plot) return;
      const status = cropState(plot);
      if (status.state === 'planted') run('water', { plot: plot.id });
      else if (status.state === 'ready') run('harvest', { plot: plot.id });
      else { setOpen(true); scrollToPanel('farm'); }
      return;
    }
    const node = positionedNodes(state, state.islands.activeId).find(entry => `${entry.islandId}:${entry.id}` === key);
    if (!node) return;
    const status = nodeState(state, node);
    if (!status.ready) { toast(`${node.name} is resting for another ${formatDuration(status.remainingMs)}.`); return; }
    run('collect', { node: key });
  };

  const onClick = (event: Event): void => {
    const element = (event.target as HTMLElement | null)?.closest<HTMLElement>('[data-action],[data-game-action]');
    if (!element || !root.contains(element)) return;
    const gameAction = element.dataset.gameAction;
    if (gameAction === 'work-close') { setOpen(false); event.preventDefault(); return; }
    if (gameAction === 'work-tab') { scrollToPanel(element.dataset.panel ?? ''); event.preventDefault(); return; }
    if (gameAction === 'work-prompt') {
      if (target?.action) interact(target.kind === 'plot' ? `plot:${target.id}` : target.id);
      else { setOpen(true); }
      event.preventDefault();
      return;
    }
    const action = element.dataset.action;
    if (!action || !action.startsWith('work-')) return;
    event.preventDefault();
    event.stopPropagation();
    const dataset = element.dataset;
    run(action.replace(/^work-/, ''), {
      id: dataset.id ?? '', island: dataset.id ?? '', kind: dataset.id ?? '',
      plot: dataset.plot ?? '', crop: dataset.crop ?? '', node: dataset.node ?? ''
    });
  };

  const onKey = (event: KeyboardEvent): void => { if (event.key === 'Escape' && isOpen()) { setOpen(false); event.stopPropagation(); } };

  drawer?.addEventListener('click', onClick);
  prompt?.addEventListener('click', onClick);
  document.addEventListener('keydown', onKey, true);

  return {
    player(x: number, z: number): void { position = { x, z }; updatePrompt(); },
    interact,
    open(): void { setOpen(true); },
    close(): void { setOpen(false); },
    isOpen,
    destroy(): void {
      window.clearTimeout(toastTimer);
      setOpen(false);
      drawer?.removeEventListener('click', onClick);
      prompt?.removeEventListener('click', onClick);
      document.removeEventListener('keydown', onKey, true);
    }
  };
}

export type { NodeDefinition };
