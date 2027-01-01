import type { AppState } from '../types';
import { escapeHtml } from '../components/ui';
import { cropState, farmPlots, formatDuration, nodeState, positionedNodes, work, ENERGY_CAP, type NodeDefinition } from '../data/world';
import { activityStatus, beginActivity, cancelActivity, claimActivity, startExpeditionFor, abandonExpeditionFor, travelFor, type WorkOptions } from '../data/work';
import { purchaseTool, unequipTool, equippedTool, heldTool, holdTool, toolById } from '../data/tools';
import { shopPurchaseError, buyFromShop, sellToGuide, buySeeds, SEED_PRICES, type SeedCrop } from '../data/trade';
import { islandPlan, interactablesFor, guideSummary } from '../data/islandplan';
import { nodeWorldPosition } from '../data/nodelayout';
import { activityById } from '../data/activities';
import type { CropId, SkillSlot } from '../types';
import { islandWorkPanel } from './work';
import { rewardFeedback } from './feedback';

// Batch 15 keeps the work drawer inside the existing landscape game. The drawer is a directory of
// activities: selecting one never pays out, walking to the object begins the timed interaction and a
// single explicit claim (or a second interact) resolves it exactly once.

export interface WorkTarget {
  kind: 'plot' | 'node' | 'shop' | 'guide' | 'workarea';
  id: string;
  action?: 'plant' | 'water' | 'harvest' | 'collect';
  label: string;
  hint: string;
  distance: number;
}

const TILE_STEP = 1.25;
const TILE_CENTER = 3.5;
export const REACH = 2.2;

export const tileToWorld = (tile: { x: number; y: number }): { x: number; z: number } => ({ x: (tile.x - TILE_CENTER) * TILE_STEP, z: (tile.y - TILE_CENTER) * TILE_STEP });
export const worldToTile = (x: number, z: number): { x: number; y: number } => ({ x: Math.round(x / TILE_STEP + TILE_CENTER), y: Math.round(z / TILE_STEP + TILE_CENTER) });

/** The nearest plot or node the player can act on right now (pure: unit tested). */
export function nearbyTargets(state: AppState, x: number, z: number, reach = REACH, now = new Date()): WorkTarget[] {
  const targets: WorkTarget[] = [];
  // Batch 17: the shopkeeper, the guide and the work-area bench are physical interaction points, so
  // they appear in the same prompt as plots and nodes.
  for (const point of interactablesFor(state.islands.activeId)) {
    const distance = Math.hypot(point.x - x, point.z - z);
    if (distance > Math.max(reach, point.reach)) continue;
    const label = point.kind === 'shop' ? `Enter ${point.label}` : point.kind === 'guide' ? `Talk to ${point.label}` : `Use the ${point.label}`;
    targets.push({ kind: point.kind === 'work' ? 'workarea' : point.kind, id: point.key, label, hint: point.kind === 'guide' ? 'Work, tools and selling' : point.kind === 'shop' ? 'Tools and island goods' : 'Start an activity here', distance });
  }
  for (const plot of farmPlots(state, state.islands.activeId)) {
    const point = tileToWorld(plot);
    const distance = Math.hypot(point.x - x, point.z - z);
    if (distance > reach) continue;
    const status = cropState(plot, now);
    if (status.state === 'planted') targets.push({ kind: 'plot', id: plot.id, action: 'water', label: work(state).work.inProgress?.activityId === 'water' ? 'Continue watering' : 'Water the plot', hint: status.label, distance });
    else if (status.state === 'ready') targets.push({ kind: 'plot', id: plot.id, action: 'harvest', label: 'Harvest', hint: status.label, distance });
    else if (status.state === 'growing') targets.push({ kind: 'plot', id: plot.id, label: 'Still growing', hint: `${status.label} · ${formatDuration(status.remainingMs)}`, distance });
    else targets.push({ kind: 'plot', id: plot.id, label: 'Plant a crop', hint: 'Open the farm to choose wheat, carrot or pumpkin', distance });
  }
  for (const node of positionedNodes(state, state.islands.activeId)) {
    // Batch 17: nodes are spread across the larger island in world metres, not the small tile grid.
    const point = nodeWorldPosition(state, node);
    const distance = Math.hypot(point.x - x, point.z - z);
    if (distance > reach) continue;
    const status = nodeState(state, node, now);
    if (status.ready) targets.push({ kind: 'node', id: `${node.islandId}:${node.id}`, action: 'collect', label: node.kind === 'hole' ? 'Cast the line' : node.kind === 'dig' ? 'Dig here' : node.kind === 'branch' ? 'Gather branches' : node.kind === 'bush' ? 'Pick berries' : node.kind === 'vein' ? 'Mine the vein' : node.kind === 'sandstone' ? 'Cut sandstone' : 'Collect', hint: node.name, distance });
    else targets.push({ kind: 'node', id: `${node.islandId}:${node.id}`, label: 'Resting', hint: `${node.name} · ${formatDuration(status.remainingMs)}`, distance });
  }
  return targets.sort((a, b) => a.distance - b.distance);
}

export const promptFor = (state: AppState, x: number, z: number, now = new Date()): WorkTarget | undefined => nearbyTargets(state, x, z, REACH, now)[0];

type PanelTab = 'directory' | 'guide' | 'shop' | 'shop-tools' | 'shop-items' | 'tools' | 'satchel' | 'travel';
type TabKey = 'directory' | 'guide' | 'shop' | 'tools' | 'satchel' | 'travel';
const PANEL_TABS: TabKey[] = ['directory', 'guide', 'shop', 'tools', 'satchel', 'travel'];
const TAB_LABELS: Record<TabKey, string> = { directory: '⛏ Work', guide: '🧑‍🌾 Guide', shop: '🛒 Shop', tools: '🔧 Tools', satchel: '🎒 Bag', travel: '🧭 Travel' };

/** The landscape work drawer, part of the game HUD, hidden until the player opens it. */
export function gameWorkDrawer(state: AppState, tab: PanelTab = 'directory'): string {
  const energy = work(state).energy;
  return `<div class="game-work" data-open="false" aria-hidden="true" aria-label="Island work">
    <div class="game-work__head">
      <strong>${escapeHtml(state.island.name)}</strong>
      <span class="game-work__energy">⚡ ${energy} / ${ENERGY_CAP}</span>
      <button type="button" class="game-work__close" data-game-action="work-close" aria-label="Close island work">✕</button>
    </div>
    <div class="game-work__tabs" role="tablist">${PANEL_TABS.map(key => `<button type="button" role="tab" class="game-work__tab ${key === tab ? 'is-active' : ''}" data-game-action="work-tab" data-panel="${key}">${TAB_LABELS[key]}</button>`).join('')}</div>
    <div class="game-work__body" data-work-body>${islandWorkPanel(state, tab)}</div>
  </div>
  <div class="game-prompt" data-open="false" aria-live="polite"><span class="game-prompt__text"></span><button type="button" class="game-prompt__button" data-game-action="work-prompt"></button></div>
  <div class="game-toast" data-open="false" role="status"></div>`;
}


/* ---------------------------------------------------------------- Batch 20 §7: use the held tool */

/**
 * Which tool slot a target needs. Pressing Use with that slot empty is refused with a clear message
 * instead of silently doing nothing, which is what made the old Equip button feel broken.
 */
export function toolSlotForTarget(target: WorkTarget, state: AppState): SkillSlot | undefined {
  if (target.kind === 'plot') {
    const plot = farmPlots(state, state.islands.activeId).find(entry => entry.id === target.id);
    if (!plot) return undefined;
    const status = cropState(plot);
    if (status.state === 'planted' || target.action === 'water') return 'can';
    if (status.state === 'ready' || target.action === 'harvest') return 'sickle';
    return 'hoe';
  }
  if (target.kind !== 'node') return undefined;
  const node = positionedNodes(state, state.islands.activeId).find(entry => `${entry.islandId}:${entry.id}` === target.id);
  switch (node?.kind) {
    case 'tree': return 'axe';
    case 'deposit': case 'vein': return 'pickaxe';
    case 'sandstone': case 'dig': return 'shovel';
    case 'hole': return 'rod';
    case 'bush': return 'basket';
    case 'crystal': return 'extractor';
    case 'branch': return 'axe';
    default: return undefined;
  }
}

/** The nearest target this island can act on right now, or the first resting one. */
export function useableTarget(state: AppState, x: number, z: number): WorkTarget | undefined {
  return promptFor(state, x, z);
}

const USE_LABEL: Record<string, string> = {
  hoe: 'hoe', can: 'watering can', sickle: 'sickle', axe: 'axe', pickaxe: 'pickaxe', shovel: 'shovel',
  rod: 'fishing rod', basket: 'basket', craft: 'crafting hammer', tongs: 'tongs', extractor: 'extractor',
  transform: 'transformation tool', toolkit: 'toolkit', hammer: 'hammer', drill: 'drill'
};

export interface GameWorkApi {
  player(x: number, z: number): void;
  interact(key: string): void;
  /** Batch 20 §7: perform the equipped tool's action on whatever is in front of the player. */
  useEquippedTool(): { ok: boolean; message: string };
  open(): void;
  /** Batch 17 §4: opens the drawer straight on the bag tab. */
  openBag(): void;
  close(): void;
  isOpen(): boolean;
  destroy(): void;
}

interface GameWorkOptions {
  getState: () => AppState;
  apply: (fn: (state: AppState) => AppState) => void;
  onOpenChange?: (open: boolean) => void;
  /**
   * Batch 19 §5: play the work animation and call `onContact` on its contact frame. The claim is only
   * applied when that callback runs, so the reward lands with the axe, not with the button. Returns a
   * cancel that pays immediately (used when the drawer closes before the swing lands).
   */
  playWork?: (activityId: string, key: string, onContact: () => void, phase: 'begin' | 'claim') => (() => void) | undefined;
  /** The HUD element the floating reward chips are added to. */
  hud?: HTMLElement | null;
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
  let tab: PanelTab = 'directory';
  // Batch 15 §4: rapid taps on the same control collapse into one action.
  let lastTap = { key: '', at: 0 };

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
    body.innerHTML = islandWorkPanel(options.getState(), tab);
    const energy = drawer?.querySelector<HTMLElement>('.game-work__energy');
    if (energy) energy.textContent = `⚡ ${work(options.getState()).energy} / ${ENERGY_CAP}`;
    drawer?.querySelectorAll<HTMLElement>('.game-work__tab').forEach(element => {
      element.classList.toggle('is-active', (element.dataset.panel ?? 'directory') === tab);
    });
  };

  const setOpen = (open: boolean): void => {
    if (!drawer) return;
    drawer.dataset.open = open ? 'true' : 'false';
    drawer.setAttribute('aria-hidden', open ? 'false' : 'true');
    if (!open) flushClaims();
    if (open) refresh();
    options.onOpenChange?.(open);
  };

  const applyOutcome = (outcome: { state: AppState; message: string; ok: boolean }): void => {
    const before = options.getState();
    if (outcome.state !== before) options.apply(() => outcome.state);
    toast(outcome.message);
    // Batch 20 §10: a successful claim also *feels* like a reward (chip + haptic), while a refusal
    // stays a plain message. Nothing here can pay coins or XP: it only reports the delta.
    if (outcome.ok) {
      const reduced = options.getState().preferences.motion === 'reduced';
      rewardFeedback(options.hud, before, options.getState(), reduced);
    }
    refresh();
    updatePrompt();
  };

  const begin = (activityId: string, key: string, extra: WorkOptions = {}): void => {
    applyOutcome(beginActivity(options.getState(), activityId, key, extra));
    // A beginning animation reads as intent even though it pays nothing yet.
    options.playWork?.(activityId, key, () => {}, 'begin');
  };

  // Batch 19 §5: claims in flight, each guarded so one swing can never pay twice.
  const pendingClaims = new Map<number, () => void>();
  let nextClaim = 1;
  const settleClaim = (activityId: string, key: string, extra: WorkOptions): void => {
    applyOutcome(claimActivity(options.getState(), activityId, key, extra));
  };
  const claim = (activityId: string, key: string, extra: WorkOptions = {}): void => {
    if (!options.playWork) { settleClaim(activityId, key, extra); return; }
    const id = nextClaim++;
    let paid = false;
    const pay = (): void => {
      if (paid) return;
      paid = true;
      pendingClaims.delete(id);
      settleClaim(activityId, key, extra);
    };
    pendingClaims.set(id, pay);
    const cancel = options.playWork(activityId, key, pay, 'claim');
    if (!cancel) { pay(); return; }
    // Closing the drawer must not swallow a claim: flush pays it immediately.
    pendingClaims.set(id, () => { cancel(); pay(); });
  };
  const flushClaims = (): void => {
    for (const finish of [...pendingClaims.values()]) finish();
    pendingClaims.clear();
  };

  /** One press: begin when available, claim when the interaction is ready. */
  const interactActivityOrBegin = (activityId: string, key: string, extra: WorkOptions = {}): void => {
    const state = options.getState();
    const activity = activityById(activityId);
    if (!activity) { toast('That activity is not available here.'); return; }
    const status = activityStatus(state, activity, key);
    if (status.state === 'READY_TO_CLAIM') claim(activityId, key, extra);
    else if (status.state === 'AVAILABLE' || status.state === 'NAVIGATING') begin(activityId, key, extra);
    else toast(status.reason);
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

  const nodeActivity = (kind: string): string => {
    const map: Record<string, string> = { tree: 'chop', branch: 'branches', bush: 'forage', deposit: 'mine-rock', vein: 'mine-vein', sandstone: 'quarry', hole: 'fish', dig: 'dig', crystal: 'extract' };
    return map[kind] ?? 'collect';
  };

  /** How close the player is to this island's guide, used to gate selling. */
  const guideDistance = (): number => {
    const plan = islandPlan(options.getState().islands.activeId);
    return Math.hypot(plan.guide.x - position.x, plan.guide.z - position.z);
  };

  const sell = (resource: string, units: number): void => {
    if (guideDistance() > 4.2) { toast('Walk to the guide by the work area to sell your haul.'); return; }
    const result = sellToGuide(options.getState(), resource as never, units);
    applyOutcome(result);
  };

  const interact = (key: string): void => {
    const state = options.getState();
    if (key.startsWith('shop:')) {
      // The shopkeeper opens the shop sheet that belongs to this island's building.
      tab = 'shop';
      setOpen(true);
      toast(`${islandPlan(state.islands.activeId).shop.keeper}: Welcome in.`);
      return;
    }
    if (key.startsWith('guide:')) {
      tab = 'guide';
      setOpen(true);
      const guide = guideSummary(state);
      toast(`${guide.islandName}: ${guide.workLabel}.`);
      return;
    }
    if (key.startsWith('workarea:')) {
      tab = 'directory';
      setOpen(true);
      toast('Select an activity, then perform it at the matching object.');
      return;
    }
    if (key.startsWith('station:')) {
      // Stations are directories: opening one never grants anything.
      tab = 'directory';
      setOpen(true);
      toast('Choose an activity from the directory, then perform it here.');
      return;
    }
    if (key.startsWith('plot:')) {
      const plotId = key.slice(5);
      const plot = farmPlots(state, state.islands.activeId).find(entry => entry.id === plotId);
      if (!plot) return;
      const status = cropState(plot);
      if (status.state === 'planted') interactActivityOrBegin('water', plot.id);
      else if (status.state === 'ready') interactActivityOrBegin('harvest', plot.id, { crop: (plot.crop || undefined) as CropId | undefined });
      else { tab = 'directory'; setOpen(true); toast('Choose a seed on the farm card to sow this plot.'); }
      return;
    }
    const node = positionedNodes(state, state.islands.activeId).find(entry => `${entry.islandId}:${entry.id}` === key);
    if (!node) return;
    const status = nodeState(state, node);
    const activityId = nodeActivity(node.kind);
    const workState = work(options.getState()).work;
    if (workState.inProgress?.activityId === activityId && workState.inProgress.targetKey === key) { interactActivityOrBegin(activityId, key); return; }
    if (!status.ready) { toast(`${node.name} is resting for another ${formatDuration(status.remainingMs)}.`); return; }
    interactActivityOrBegin(activityId, key);
  };

  /** Compatibility bridge for callers that still send data-action="work-water" style events. */
  const legacy = (action: string, dataset: DOMStringMap): { activityId: string; key: string; extra: WorkOptions } | undefined => {
    const map: Record<string, string> = { plant: 'sow', water: 'water', harvest: 'harvest', collect: 'chop', 'expedition-start': 'expedition' };
    const activityId = map[action];
    if (!activityId) return undefined;
    const key = dataset.target ?? dataset.plot ?? dataset.node ?? '';
    const extra: WorkOptions = { crop: (dataset.crop || undefined) as CropId | undefined, recipe: dataset.recipe || undefined, exchange: dataset.exchange || undefined, resource: (dataset.resource || undefined) as WorkOptions['resource'] };
    return { activityId, key, extra };
  };

  const onClick = (event: Event): void => {
    const element = (event.target as HTMLElement | null)?.closest<HTMLElement>('[data-action],[data-game-action]');
    if (!element || !root.contains(element)) return;
    const gameAction = element.dataset.gameAction;
    if (gameAction === 'work-close') { setOpen(false); event.preventDefault(); return; }
    if (gameAction === 'work-tab') { tab = (element.dataset.panel ?? 'directory') as PanelTab; refresh(); event.preventDefault(); return; }
    if (gameAction === 'work-prompt') {
      if (target) interact(target.kind === 'plot' ? `plot:${target.id}` : target.id);
      else setOpen(true);
      event.preventDefault();
      return;
    }
    const action = element.dataset.action;
    if (!action) return;
    // Batch 17 §4/§7: bag, shop and guide actions are handled here so they work inside the game HUD
    // with immediate feedback (the page-level handler is not reachable while the viewer is open).
    if (action === 'shop-buy') {
      event.preventDefault();
      event.stopPropagation();
      const id = element.dataset.id ?? '';
      const error = shopPurchaseError(options.getState(), id);
      if (error) { toast(error); return; }
      const result = buyFromShop(options.getState(), id);
      applyOutcome(result);
      return;
    }
    if (action === 'seed-buy') {
      event.preventDefault();
      event.stopPropagation();
      const crop = (element.dataset.crop ?? '') as SeedCrop;
      if (!(crop in SEED_PRICES)) { toast('That seed is not for sale.'); return; }
      applyOutcome(buySeeds(options.getState(), crop));
      return;
    }
    if (action === 'tool-use') {
      event.preventDefault();
      event.stopPropagation();
      // Batch 20 §7: the button uses the equipped tool on the nearest object inside the viewer.
      const result = useEquippedTool();
      toast(result.message);
      refresh();
      return;
    }
    if (action === 'tool-equip') {
      event.preventDefault();
      event.stopPropagation();
      const id = element.dataset.id ?? '';
      options.apply(state => holdTool(state, id as never));
      toast('In your hand now. Press Use next to a plot, tree or station.');
      refresh();
      return;
    }
    if (action === 'tool-unequip') {
      event.preventDefault();
      event.stopPropagation();
      const slot = (element.dataset.slot ?? '') as never;
      options.apply(state => unequipTool(state, slot));
      toast('Tool put back in the bag.');
      refresh();
      return;
    }
    if (action === 'sell-resource') {
      event.preventDefault();
      event.stopPropagation();
      sell(element.dataset.id ?? '', Math.max(1, Math.min(25, Number(element.dataset.units ?? 1) || 1)));
      return;
    }
    if (!action.startsWith('work-')) return;
    event.preventDefault();
    event.stopPropagation();
    const dataset = element.dataset;
    const tapKey = `${action}|${dataset.id ?? ''}|${dataset.target ?? dataset.panel ?? ''}`;
    const tapNow = performance.now();
    if (tapKey === lastTap.key && tapNow - lastTap.at < 220) return;
    lastTap = { key: tapKey, at: tapNow };
    const state = options.getState();
    switch (action) {
      case 'work-tab': tab = (dataset.panel ?? 'directory') as PanelTab; refresh(); return;
      case 'work-begin': begin(dataset.id ?? '', dataset.target ?? '', { recipe: dataset.recipe, exchange: dataset.exchange, resource: dataset.resource as WorkOptions['resource'], toolId: dataset.tool, island: dataset.island }); return;
      case 'work-claim': claim(dataset.id ?? '', dataset.target ?? '', { recipe: dataset.recipe, exchange: dataset.exchange, resource: dataset.resource as WorkOptions['resource'], toolId: dataset.tool }); return;
      case 'work-cancel': applyOutcome(cancelActivity(state)); return;
      case 'work-travel': applyOutcome(travelFor(state, dataset.id ?? dataset.target ?? '')); return;
      case 'work-expedition-start': applyOutcome(startExpeditionFor(state, dataset.id ?? '')); return;
      case 'work-expedition-abandon': applyOutcome(abandonExpeditionFor(state)); return;
      case 'tool-buy': {
        const result = purchaseTool(state, dataset.id ?? '');
        toast(result.message);
        if (result.ok) options.apply(() => result.state);
        refresh();
        return;
      }
      case 'tool-use': { const result = useEquippedTool(); toast(result.message); refresh(); return; }
      case 'tool-equip': if (dataset.id) { options.apply(current => holdTool(current, dataset.id as never)); toast('In your hand now. Press Use next to a plot, tree or station.'); refresh(); } return;
      default: {
        const mapped = legacy(action.replace(/^work-/, ''), dataset);
        if (!mapped) { toast('That action is not available here.'); return; }
        interactActivityOrBegin(mapped.activityId, mapped.key, mapped.extra);
      }
    }
  };

  const onKey = (event: KeyboardEvent): void => { if (event.key === 'Escape' && isOpen()) { setOpen(false); event.stopPropagation(); } };

  drawer?.addEventListener('click', onClick);
  prompt?.addEventListener('click', onClick);
  document.addEventListener('keydown', onKey, true);

  /**
   * Batch 20 §7: one button that *uses* the tool. It looks at the nearest actionable object, checks
   * that the matching slot is equipped, and runs the same interaction a tap would run — so the reward
   * still comes from the same single claim path, never from the button itself.
   */
  const useEquippedTool = (): { ok: boolean; message: string } => {
    const state = options.getState();
    const target = useableTarget(state, position.x, position.z);
    if (!target) return { ok: false, message: 'Walk up to a plot, tree, rock or station first.' };
    if (target.kind === 'shop' || target.kind === 'guide' || target.kind === 'workarea') {
      interact(target.id);
      return { ok: true, message: target.label };
    }
    const slot = toolSlotForTarget(target, state);
    if (!slot) return { ok: false, message: 'That is not something a tool can do.' };
    // Batch 22 §1: the hand and the action follow the HELD tool. If the held tool cannot do this job
    // but the right tool for the slot is equipped, the game takes that tool in hand (visibly) and
    // says so, instead of silently swinging whatever happened to be first in a priority list.
    const held = heldTool(state);
    const tool = held && held.slot === slot ? held : equippedTool(state, slot);
    if (!tool) {
      const owned = Object.values(state.tools?.owned ?? {}).find(record => record && toolById(record.id)?.slot === slot);
      return {
        ok: false,
        message: owned ? `Hold the ${toolById(owned.id)?.name ?? 'tool'} first — tap it in your hotbar.` : `You need a ${USE_LABEL[slot] ?? slot} for this.`
      };
    }
    if (!held || held.id !== tool.id) options.apply(current => holdTool(current, tool.id));
    const key = target.kind === 'plot' ? `plot:${target.id}` : target.id;
    interact(key);
    return { ok: true, message: `${tool.name} · ${target.label}` };
  };

  return {
    player(x: number, z: number): void { position = { x, z }; updatePrompt(); },
    interact,
    useEquippedTool,
    open(): void { setOpen(true); },
    /** Batch 17 §4: the HUD Bag button opens the bag tab of the drawer. */
    openBag(): void { tab = 'satchel'; setOpen(true); },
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
