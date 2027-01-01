import type { ActivityState, AppState, CropId, ResourceId, ToolId, WorkClaim, WorldWork } from '../types';
import { localDate } from './dates';
import { makeId } from './ids';
import { ACTIVITIES, SELL_PRICES, activityById, type ActivityDef } from './activities';
import { grantXp, xpAvailable } from './economy';
import { ownsTool, toolById, toolGate } from './tools';
import {
  CROPS, EXPEDITIONS, EXCHANGES, RECIPES, RESOURCES, activeExpedition, bumpCount,
  canAfford, collectNode, cropById, cropState, expeditionComplete, farmPlots, formatDuration, grantResources,
  harvestPlot, missingText, nodeKey, nodeState, nodesFor, plantCrop, setNodeReset, startExpedition,
  abandonExpedition, claimExpedition, grantSnowVisitEnergy, travelTo, waterPlot, work
} from './world';
import { catalogueItem } from './catalogue';

/**
 * Batch 15 §4: the work machine.
 *
 * Opening the menu and selecting an activity pays nothing. An activity is performed at its object,
 * validated when it finishes, and paid exactly once when claimed. Every step is a pure state
 * transition so a double tap, a phone call or a process death cannot bank a reward twice.
 */

export const CLAIM_GUARD_MS = 500;
export const CLAIM_HISTORY_LIMIT = 200;
export const CLAIM_RADIUS = 2.2;

export interface WorkOutcome { state: AppState; ok: boolean; message: string; }

export interface WorkOptions {
  crop?: CropId;
  recipe?: string;
  exchange?: string;
  resource?: ResourceId;
  island?: string;
  toolId?: string;
}

const fail = (state: AppState, message: string): WorkOutcome => ({ state, ok: false, message });

export const claimKey = (activityId: string, targetKey: string, bucket: string): string => `${activityId}|${targetKey}|${bucket}`;
export const stationKey = (stationId: string): string => `station:${stationId}`;

/** Spendable XP with the tool prices kept in one place for the shop UI. */
export const availableXp = (state: AppState): number => xpAvailable(state);

export function activityById2(id: string): ActivityDef | undefined { return activityById(id); }

/** All work state with the daily counters synced to today. */
export function workState(state: AppState, now = new Date()): WorldWork['work'] {
  const current = work(state).work;
  const today = localDate(now);
  if (current.dailyDate === today) return current;
  return { ...current, daily: {}, dailyDate: today };
}

export function dailyUsed(state: AppState, activityId: string, now = new Date()): number {
  return workState(state, now).daily[activityId] ?? 0;
}

export function cooldownUntil(state: AppState, activityId: string, targetKey: string): number {
  const iso = work(state).work.cooldowns[`${activityId}:${targetKey}`];
  const at = iso ? Date.parse(iso) : 0;
  return Number.isNaN(at) ? 0 : at;
}

export function cooldownRemaining(state: AppState, activityId: string, targetKey: string, now = new Date()): number {
  return Math.max(0, cooldownUntil(state, activityId, targetKey) - now.getTime());
}

/**
 * The tools this activity still needs (empty when satisfied). Batch 17 changed "owned" to "equipped":
 * the tool in the player's hand is what performs the work, and the inventory is where it is put on.
 */
export function missingToolIds(state: AppState, activity: ActivityDef): ToolId[] {
  if (!activity.requires.length) return [];
  const gate = toolGate(state, activity.requires);
  return gate.ok ? [] : [...activity.requires];
}

export function toolHint(ids: ToolId[]): string {
  return ids.map(id => toolById(id)?.name ?? id).join(' or ');
}

export interface TargetReadiness { ready: boolean; reason: string; }

/** Whether the chosen target can be acted on right now (plot state, node cooldown, expedition, cost). */
export function targetReadiness(state: AppState, activity: ActivityDef, targetKey: string, now = new Date(), options: WorkOptions = {}): TargetReadiness {
  if (activity.target.kind === 'plot') {
    const plot = farmPlots(state, 'starter').find(entry => entry.id === targetKey);
    if (!plot) return { ready: false, reason: 'That plot is not on this island.' };
    const status = cropState(plot, now);
    if (activity.id === 'sow') {
      if (status.state !== 'empty') return { ready: false, reason: 'This plot already has a crop.' };
      const seed = options.crop ? `seed-${options.crop}` as const : undefined;
      if (!options.crop || !cropById(options.crop)) return { ready: false, reason: 'Choose wheat, carrot or pumpkin.' };
      if ((work(state).consumables[seed!] ?? 0) <= 0) return { ready: false, reason: `No ${options.crop} seeds left — buy more at the Farmer's shop.` };
      return { ready: true, reason: 'Ready to sow' };
    }
    if (activity.id === 'water') {
      if (!plot.crop) return { ready: false, reason: 'Plant a seed first.' };
      if (plot.wateredAt) return { ready: false, reason: 'This plot is already watered.' };
      return { ready: true, reason: 'Ready to water' };
    }
    if (activity.id === 'harvest') {
      if (status.state !== 'ready') return { ready: false, reason: status.state === 'empty' ? 'Nothing is planted here.' : `${status.label} · ${formatDuration(status.remainingMs)}` };
      return { ready: true, reason: 'Ready to harvest' };
    }
    return { ready: false, reason: 'Unknown plot action.' };
  }
  if (activity.target.kind === 'node') {
    const node = nodesFor(activity.islandId).find(entry => nodeKey(entry) === targetKey);
    if (!node) return { ready: false, reason: 'That resource is not on this island.' };
    if (node.kind !== activity.target.nodeKind) return { ready: false, reason: 'This activity needs a different object.' };
    const status = nodeState(state, node, now);
    if (!status.ready) return { ready: false, reason: `${node.name} is resting for another ${formatDuration(status.remainingMs)}.` };
    const gainHint = activity.gains ? Object.entries(activity.gains).map(([key, value]) => `${value} ${RESOURCES.find(r => r.id === key)?.name ?? key}`).join(' + ') : 'a catch';
    return { ready: true, reason: gainHint };
  }
  if (activity.target.kind === 'expedition') {
    const active = activeExpedition(state);
    if (!active) return { ready: false, reason: 'Start an expedition at the expedition board first.' };
    if (!expeditionComplete(active)) return { ready: false, reason: 'Finish every expedition objective first.' };
    return { ready: true, reason: 'All objectives complete' };
  }
  // station activities
  if (activity.id === 'craft') {
    const recipe = RECIPES.find(entry => entry.id === options.recipe);
    if (!recipe) return { ready: false, reason: 'Choose a recipe.' };
    if (!canAfford(state, recipe.cost)) return { ready: false, reason: `You need ${missingText(state, recipe.cost)}.` };
    return { ready: true, reason: recipe.name };
  }
  if (activity.id === 'upgrade-tool') {
    const target = (state.tools?.owned ?? {})[options.toolId as ToolId];
    if (!target) return { ready: false, reason: 'Choose a tool you own.' };
    if (target.tier >= 2) return { ready: false, reason: 'That tool is already at its highest tier.' };
    if (!canAfford(state, activity.cost ?? {})) return { ready: false, reason: `You need ${missingText(state, activity.cost ?? {})}.` };
    return { ready: true, reason: `${toolById(target.id)?.name ?? target.id} → next tier` };
  }
  if (activity.id === 'trade') {
    const exchange = EXCHANGES.find(entry => entry.id === options.exchange);
    if (!exchange) return { ready: false, reason: 'Choose an exchange.' };
    if (!canAfford(state, exchange.give)) return { ready: false, reason: `You need ${missingText(state, exchange.give)}.` };
    return { ready: true, reason: exchange.label };
  }
  if (activity.id === 'sell') {
    const resource = options.resource;
    if (!resource || !SELL_PRICES[resource]) return { ready: false, reason: 'Choose something to sell.' };
    if ((work(state).resources[resource] ?? 0) <= 0) return { ready: false, reason: 'You have none of that to sell.' };
    return { ready: true, reason: `${SELL_PRICES[resource]} coins each` };
  }
  if (activity.id === 'portal') {
    if (!options.island || !state.islands.unlockedIds.includes(options.island)) return { ready: false, reason: 'Choose an unlocked island.' };
    if (workState(state).portals.includes(portalPair(state, options.island))) return { ready: false, reason: 'That portal is already open.' };
    if (!canAfford(state, activity.cost ?? {})) return { ready: false, reason: `You need ${missingText(state, activity.cost ?? {})}.` };
    return { ready: true, reason: `Open travel to ${options.island}` };
  }
  if (activity.cost && !canAfford(state, activity.cost)) return { ready: false, reason: `You need ${missingText(state, activity.cost)}.` };
  return { ready: true, reason: activity.hint };
}

export const portalPair = (state: AppState, islandId: string): string => `${state.islands.activeId}>${islandId}`;

export interface ActivityStatus {
  state: ActivityState;
  reason: string;
  cooldownMs: number;
  usedToday: number;
  cap: number;
}

/**
 * Derived status for a card. `READY_TO_CLAIM` and `IN_PROGRESS` only appear while an interaction is
 * running for exactly this target, which is what makes a second tap harmless.
 */
export function activityStatus(state: AppState, activity: ActivityDef, targetKey?: string, now = new Date(), options: WorkOptions = {}): ActivityStatus {
  const cap = activity.dailyCap ?? 0;
  const used = dailyUsed(state, activity.id, now);
  if (!state.islands.unlockedIds.includes(activity.islandId)) {
    return { state: 'LOCKED', reason: 'Unlock this island first.', cooldownMs: 0, usedToday: used, cap };
  }
  if (missingToolIds(state, activity).length) {
    return { state: 'LOCKED', reason: `Needs ${toolHint(missingToolIds(state, activity))}.`, cooldownMs: 0, usedToday: used, cap };
  }
  if (cap && used >= cap) {
    return { state: 'COOLDOWN', reason: `Daily limit reached (${cap}). Back tomorrow.`, cooldownMs: 0, usedToday: used, cap };
  }
  const key = targetKey ?? stationKey(activity.stationId);
  const remaining = cooldownRemaining(state, activity.id, key, now);
  if (remaining > 0) {
    return { state: 'COOLDOWN', reason: `${activity.name} again in ${formatDuration(remaining)}.`, cooldownMs: remaining, usedToday: used, cap };
  }
  const progress = workState(state, now).inProgress;
  if (progress && progress.activityId === activity.id && progress.targetKey === key) {
    const ends = Date.parse(progress.endsAt);
    if (Number.isFinite(ends) && now.getTime() >= ends) {
      return { state: 'READY_TO_CLAIM', reason: 'Finished — claim the reward.', cooldownMs: 0, usedToday: used, cap };
    }
    return { state: 'IN_PROGRESS', reason: 'Working…', cooldownMs: 0, usedToday: used, cap };
  }
  if (workState(state, now).selectedActivity === activity.id) {
    return { state: 'NAVIGATING', reason: 'Walk to the object and interact.', cooldownMs: 0, usedToday: used, cap };
  }
  const readiness = targetReadiness(state, activity, key, now, options);
  return { state: readiness.ready ? 'AVAILABLE' : 'AVAILABLE', reason: readiness.reason, cooldownMs: 0, usedToday: used, cap };
}

/** Selecting an activity only pins it for guidance. It never pays and never starts work. */
export function selectActivity(state: AppState, activityId: string): AppState {
  const activity = activityById(activityId);
  if (!activity) return state;
  const current = workState(state);
  if (current.selectedActivity === activityId) return state;
  return withWorkState(state, { selectedActivity: activityId });
}

export function clearSelection(state: AppState): AppState {
  return withWorkState(state, { selectedActivity: undefined });
}

function withWorkState(state: AppState, patch: Partial<WorldWork['work']>): AppState {
  return { ...state, world: { ...state.world, work: { ...work(state), work: { ...workState(state), ...patch } } } };
}

function withWork(state: AppState, patch: Partial<WorldWork>): AppState {
  return { ...state, world: { ...state.world, work: { ...work(state), ...patch } } };
}

function spendEnergy(state: AppState, amount: number): AppState {
  if (amount <= 0) return state;
  return withWork(state, { energy: Math.max(0, work(state).energy - amount) });
}

function payCoins(state: AppState, amount: number, title: string, now: Date): AppState {
  if (amount <= 0) return state;
  const balanceAfter = state.rewards.coins + amount;
  if (!Number.isSafeInteger(balanceAfter)) return state;
  return {
    ...state,
    rewards: {
      ...state.rewards,
      coins: balanceAfter,
      ledger: [...state.rewards.ledger, { id: `work:${makeId()}`, kind: 'world', date: localDate(now), amount, balanceAfter, at: now.toISOString(), title }]
    }
  };
}

/**
 * Starts an interaction. Validates tools, energy, daily caps, cooldowns and the target itself, then
 * records a timed interaction. No reward is computed here.
 */
export function beginActivity(state: AppState, activityId: string, targetKey: string, options: WorkOptions = {}, now = new Date()): WorkOutcome {
  const activity = activityById(activityId);
  if (!activity) return fail(state, 'Unknown activity.');
  if (!state.islands.unlockedIds.includes(activity.islandId)) return fail(state, 'That island is still locked.');
  if (activity.islandId !== state.islands.activeId) return fail(state, `You must be on ${activity.islandId} to do this.`);
  const gate = toolGate(state, activity.requires);
  if (!gate.ok) return fail(state, gate.reason);
  const useKey = targetKey || stationKey(activity.stationId);
  const running = workState(state, now).inProgress;
  if (running && !(running.activityId === activity.id && running.targetKey === useKey)) {
    return fail(state, 'Finish or cancel the current activity first.');
  }
  const status = activityStatus(state, activity, useKey, now, options);
  if (status.state === 'COOLDOWN') return fail(state, status.reason);
  const readiness = targetReadiness(state, activity, useKey, now, options);
  if (!readiness.ready) return fail(state, readiness.reason);
  if (work(state).energy < activity.energy) return fail(state, `You need ${activity.energy - work(state).energy} more energy. Energy comes from habits and from time.`);
  if (activity.id === 'craft') {
    const recipe = RECIPES.find(entry => entry.id === options.recipe);
    if (!recipe) return fail(state, 'Choose a recipe.');
  }
  const endsAt = new Date(now.getTime() + Math.max(0, activity.seconds) * 1000);
  const next = withWorkState(state, {
    selectedActivity: activity.id,
    inProgress: { activityId: activity.id, targetKey: useKey, startedAt: now.toISOString(), endsAt: endsAt.toISOString() }
  });
  return { state: next, ok: true, message: activity.seconds > 0 ? `${activity.name} started — ${activity.seconds}s.` : `${activity.name}…` };
}

export function cancelActivity(state: AppState): WorkOutcome {
  if (!workState(state).inProgress) return fail(state, 'Nothing is in progress.');
  return { state: withWorkState(state, { inProgress: undefined }), ok: true, message: 'Cancelled. Nothing was spent.' };
}

export function progressFraction(state: AppState, now = new Date()): number {
  const progress = workState(state, now).inProgress;
  if (!progress) return 0;
  const start = Date.parse(progress.startedAt);
  const end = Date.parse(progress.endsAt);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return 1;
  return Math.min(1, Math.max(0, (now.getTime() - start) / (end - start)));
}

export interface ClaimResult extends WorkOutcome { xp: number; coins: number; gains: Partial<Record<ResourceId, number>>; }

/** Applies the activity's effect and pays once. This is the only function that may pay for work. */
export function claimActivity(state: AppState, activityId: string, targetKey = '', options: WorkOptions = {}, now = new Date()): ClaimResult {
  const none = { xp: 0, coins: 0, gains: {} as Partial<Record<ResourceId, number>> };
  const activity = activityById(activityId);
  if (!activity) return { state, ok: false, message: 'Unknown activity.', ...none };
  if (activity.islandId !== state.islands.activeId) return { state, ok: false, message: 'You are not on that island.', ...none };
  const key = targetKey || stationKey(activity.stationId);
  const progress = workState(state, now).inProgress;
  if (!progress || progress.activityId !== activity.id || progress.targetKey !== key) {
    return { state, ok: false, message: 'Start the activity at the object first.', ...none };
  }
  const ends = Date.parse(progress.endsAt);
  if (Number.isFinite(ends) && now.getTime() + 50 < ends) {
    return { state, ok: false, message: `Not finished yet — ${formatDuration(ends - now.getTime())} to go.`, ...none };
  }
  const status = activityStatus(state, activity, key, now, options);
  if (status.state === 'COOLDOWN' && status.cooldownMs > 0) return { state, ok: false, message: status.reason, ...none };
  const readiness = targetReadiness(state, activity, key, now, options);
  if (!readiness.ready) return { state, ok: false, message: readiness.reason, ...none };

  // rapid-tap guard: the same target cannot be paid twice inside the guard window
  const claims = work(state).work.claims;
  const previous = [...claims].reverse().find(entry => entry.activityId === activity.id && entry.targetKey === key);
  if (previous && Math.abs(now.getTime() - Date.parse(previous.at)) < CLAIM_GUARD_MS) {
    return { state, ok: false, message: 'That was just claimed. Give it a moment.', ...none };
  }

  let next = state;
  let gains: Partial<Record<ResourceId, number>> = { ...(activity.gains ?? {}) };
  let coins = activity.coins;
  let message = '';

  if (activity.target.kind === 'plot') {
    const plot = farmPlots(next, 'starter').find(entry => entry.id === key);
    if (!plot) return { state, ok: false, message: 'That plot is gone.', ...none };
    if (activity.id === 'sow') {
      const crop = options.crop!;
      const seedId = `seed-${crop}` as const;
      const before = next;
      next = plantCrop(next, plot.id, crop, now);
      if (next === before) return { state, ok: false, message: 'That plot cannot be planted right now.', ...none };
      next = withWork(next, { consumables: { ...work(next).consumables, [seedId]: Math.max(0, (work(next).consumables[seedId] ?? 0) - 1) } });
      message = `${cropById(crop)!.name} planted. Water it to start growing.`;
      gains = {};
    } else if (activity.id === 'water') {
      const before = next;
      next = waterPlot(next, plot.id, now);
      if (next === before) return { state, ok: false, message: 'This plot is already watered.', ...none };
      message = 'Watered. Growth has started.';
    } else {
      const before = next;
      next = harvestPlot(next, plot.id, now);
      if (next === before) return { state, ok: false, message: 'That crop is not ready.', ...none };
      const crop = cropById(plot.crop!);
      gains = crop ? { [crop.id]: crop.yield } as Partial<Record<ResourceId, number>> : {};
      message = `Harvested ${crop?.yield ?? 0} ${crop?.name.toLowerCase() ?? 'crop'}.`;
    }
  } else if (activity.target.kind === 'node') {
    const node = nodesFor(activity.islandId).find(entry => nodeKey(entry) === key);
    if (!node) return { state, ok: false, message: 'That resource is gone.', ...none };
    if (activity.dynamic === 'node') {
      const collected = collectNode(next, key, now);
      if (collected.state === next) return { state, ok: false, message: collected.message, ...none };
      next = collected.state;
      gains = collected.gained;
      message = collected.message;
    } else {
      const resetAt = new Date(now.getTime() + node.cooldownMinutes * 60_000).toISOString();
      next = setNodeReset(next, key, resetAt);
      next = grantResources(next, gains);
      next = bumpCount(next, 'gathered');
      message = `Collected ${Object.entries(gains).map(([id, value]) => `${value} ${RESOURCES.find(r => r.id === id)?.name ?? id}`).join(' and ')}.`;
    }
    if (activity.id === 'chop') {
      // node dynamic activity already set its cooldown through collectNode
      message = message || 'Chopped 4 timber.';
    }
  } else if (activity.target.kind === 'expedition') {
    const active = activeExpedition(next);
    const definition = active ? EXPEDITIONS.find(entry => entry.kind === active.kind) : undefined;
    const before = next;
    next = claimExpedition(next, now);
    if (next === before) return { state, ok: false, message: 'Nothing to claim.', ...none };
    gains = definition?.rewards ?? {};
    coins = activity.coins;
    message = `Expedition claimed: ${Object.entries(gains).map(([id, value]) => `${value} ${RESOURCES.find(r => r.id === id)?.name ?? id}`).join(' and ')}.`;
  } else {
    // station activities
    if (activity.id === 'construct') {
      next = grantResources(spendResources(next, activity.cost ?? {}), gains);
      message = 'Framed a plank from 4 timber.';
    } else if (activity.id === 'smelt') {
      const extra = ownsTool(next, 'toolkit.smith') ? 2 : 1;
      gains = { ingot: extra };
      next = grantResources(spendResources(next, activity.cost ?? {}), gains);
      message = `Smelted ${extra} ingot${extra === 1 ? '' : 's'}.`;
    } else if (activity.id === 'craft') {
      const recipe = RECIPES.find(entry => entry.id === options.recipe)!;
      const before = next;
      next = craftAtForge(next, recipe.id, now);
      if (next === before) return { state, ok: false, message: 'That recipe could not be crafted.', ...none };
      gains = {};
      message = `Crafted ${recipe.name}. It is in your satchel.`;
    } else if (activity.id === 'upgrade-tool') {
      const target = (next.tools.owned)[options.toolId as ToolId]!;
      next = grantResources(spendResources(next, activity.cost ?? {}), {});
      next = {
        ...next,
        tools: {
          ...next.tools,
          owned: { ...next.tools.owned, [target.id]: { ...target, tier: Math.min(2, target.tier + 1) as 0 | 1 | 2, upgradedFrom: target.id } }
        }
      };
      message = `${toolById(target.id)?.name ?? target.id} upgraded.`;
      gains = {};
    } else if (activity.id === 'transform') {
      next = grantResources(spendResources(next, activity.cost ?? {}), gains);
      message = 'Transformed 2 crystal + 1 ice into a shard.';
    } else if (activity.id === 'trade') {
      const exchange = EXCHANGES.find(entry => entry.id === options.exchange)!;
      next = grantResources(spendResources(next, exchange.give), exchange.get);
      gains = exchange.get;
      message = `Traded for ${Object.entries(exchange.get).map(([id, value]) => `${value} ${RESOURCES.find(r => r.id === id)?.name ?? id}`).join(' and ')}.`;
    } else if (activity.id === 'sell') {
      const resource = options.resource!;
      const price = SELL_PRICES[resource] ?? 0;
      const owned = work(next).resources[resource] ?? 0;
      const units = Math.min(owned, 10);
      if (!price || units <= 0) return { state, ok: false, message: 'Nothing to sell.', ...none };
      next = spendResources(next, { [resource]: units });
      coins = price * units;
      gains = {};
      message = `Sold ${units} ${RESOURCES.find(r => r.id === resource)?.name ?? resource} for ${coins} coins.`;
    } else if (activity.id === 'portal') {
      const island = options.island!;
      next = spendResources(next, activity.cost ?? {});
      const pair = portalPair(next, island);
      next = withWorkState(next, { portals: [...workState(next).portals, pair] });
      message = `Portal opened to ${island}.`;
      gains = {};
    }
  }

  const xp = activity.xp;
  if (xp > 0) next = { ...next, rewards: grantXp(next.rewards, xp) };
  if (coins > 0) next = payCoins(next, coins, `Work: ${activity.name}`, now);
  next = spendEnergy(next, activity.energy);
  const bucket = `${localDate(now)}|${key}`;
  const record: WorkClaim = { key: claimKey(activity.id, key, bucket), activityId: activity.id, targetKey: key, at: now.toISOString(), bucket, xp, coins, gains };
  const daily = { ...workState(next).daily, [activity.id]: (workState(next).daily[activity.id] ?? 0) + 1 };
  const cooldowns = activity.cooldownMinutes
    ? { ...workState(next).cooldowns, [`${activity.id}:${key}`]: new Date(now.getTime() + activity.cooldownMinutes * 60_000).toISOString() }
    : workState(next).cooldowns;
  next = withWorkState(next, {
    inProgress: undefined,
    claims: [...workState(next).claims, record].slice(-CLAIM_HISTORY_LIMIT),
    daily,
    dailyDate: localDate(now),
    cooldowns
  });
  const parts = [message];
  if (xp) parts.push(`+${xp} XP`);
  if (coins) parts.push(`+${coins} coins`);
  return { state: next, ok: true, message: parts.filter(Boolean).join(' · '), xp, coins, gains };
}

function spendResources(state: AppState, cost: Partial<Record<ResourceId, number>>): AppState {
  return grantResources(state, Object.fromEntries(Object.entries(cost).map(([key, value]) => [key, -(value ?? 0)])) as Partial<Record<ResourceId, number>>);
}

function craftAtForge(state: AppState, recipeId: string, now: Date): AppState {
  const recipe = RECIPES.find(entry => entry.id === recipeId);
  if (!recipe || !canAfford(state, recipe.cost)) return state;
  const spent = spendResources(state, recipe.cost);
  const item = catalogueItem(recipe.itemId);
  if (!item) return state;
  const crafted = { ...spent, inventory: [...spent.inventory, { id: `owned:${makeId()}`, itemId: recipe.itemId, purchasedAt: now.toISOString(), source: 'craft' as const }] };
  return bumpCount(crafted, 'crafted');
}

/** One-tap helper used by the in-world prompt: begin or claim depending on the progress record. */
export function interactActivity(state: AppState, activityId: string, targetKey: string, options: WorkOptions = {}, now = new Date()): WorkOutcome {
  const activity = activityById(activityId);
  if (!activity) return fail(state, 'Unknown activity.');
  const key = targetKey || stationKey(activity.stationId);
  const progress = workState(state, now).inProgress;
  if (progress && progress.activityId === activity.id && progress.targetKey === key) {
    return claimActivity(state, activity.id, key, options, now);
  }
  return beginActivity(state, activity.id, key, options, now);
}

export const allActivities = (): ActivityDef[] => ACTIVITIES;

export function energyRegen(state: AppState, now = new Date()): AppState {
  // Batch 15 §8.4: one energy every 20 minutes, capped, derived from a stored timestamp.
  const cap = 10;
  const current = work(state);
  if (current.energy >= cap) return state;
  const stamp = (current as unknown as { energyAt?: string }).energyAt;
  const at = stamp ? Date.parse(stamp) : NaN;
  if (!Number.isFinite(at)) return { ...state, world: { ...state.world, work: { ...current, energyAt: now.toISOString() } as typeof current } };
  const steps = Math.floor((now.getTime() - at) / (20 * 60_000));
  if (steps <= 0) return state;
  const energy = Math.min(cap, current.energy + steps);
  return { ...state, world: { ...state.world, work: { ...current, energy, energyAt: new Date(at + steps * 20 * 60_000).toISOString() } as typeof current } };
}

export function startExpeditionFor(state: AppState, kind: string, now = new Date()): WorkOutcome {
  const before = state;
  const next = startExpedition(state, kind, now);
  return next === before ? fail(state, 'That expedition cannot start right now.') : { state: next, ok: true, message: 'Expedition started.' };
}

export function abandonExpeditionFor(state: AppState): WorkOutcome {
  const next = abandonExpedition(state);
  return next === state ? fail(state, 'No expedition is active.') : { state: next, ok: true, message: 'Expedition abandoned. Energy is not refunded.' };
}

export function travelFor(state: AppState, islandId: string): WorkOutcome {
  const next = travelTo(state, islandId);
  return next === state ? fail(state, 'That island cannot be reached yet.') : { state: next, ok: true, message: 'Travelled.' };
}

export { CROPS };

/* ------------------------------------------------------------------ Batch 12 compatibility */

export interface WorkResult { state: AppState; message: string; ok: boolean; }

type LegacyPayload = Record<string, string | number | undefined>;

const NODE_ACTIVITY: Record<string, string> = {
  tree: 'chop', branch: 'branches', bush: 'forage', deposit: 'mine-rock', vein: 'mine-vein',
  sandstone: 'quarry', hole: 'fish', dig: 'excavate', crystal: 'extract'
};

/**
 * Synchronous bridge for Batch 12 callers and their regression tests. It runs the same validation
 * and the same single payout path as the in-world drawer, but advances the interaction clock to the
 * end of the animation instead of waiting for it. New UI code must use beginActivity/claimActivity.
 */
export function runWorkAction(state: AppState, action: string, payload: LegacyPayload = {}, now = new Date()): WorkResult {
  const text = (key: string) => String(payload[key] ?? '');
  const fail = (message: string): WorkResult => ({ state, message, ok: false });
  if (action === 'travel') {
    const next = travelTo(state, text('island'));
    return next === state ? fail('That island cannot be reached yet.') : { state: next, ok: true, message: `Travelled to ${text('island')}.` };
  }
  if (action === 'start-expedition') return startExpeditionFor(state, text('kind'), now);
  if (action === 'abandon-expedition') return abandonExpeditionFor(state);
  if (action === 'claim-expedition') {
    const active = activeExpedition(state);
    if (!active) return fail('No expedition is active.');
    if (!expeditionComplete(active)) return fail('Finish every objective first.');
    const begun = beginActivity(state, 'expedition', stationKey('snow-expedition'), {}, now);
    if (!begun.ok) return fail(begun.message);
    return claimActivity(begun.state, 'expedition', stationKey('snow-expedition'), {}, now);
  }
  let activityId = '';
  let key = '';
  const options: WorkOptions = {};
  switch (action) {
    case 'plant': activityId = 'sow'; key = text('plot'); options.crop = text('crop') as CropId; break;
    case 'water': activityId = 'water'; key = text('plot'); break;
    case 'harvest': activityId = 'harvest'; key = text('plot'); break;
    case 'collect': {
      const node = nodesFor(state.islands.activeId).find(entry => nodeKey(entry) === text('node'));
      if (!node) return fail('That resource is not on this island.');
      activityId = NODE_ACTIVITY[node.kind] ?? 'chop';
      key = text('node');
      break;
    }
    case 'exchange': activityId = 'trade'; key = stationKey('desert-market'); options.exchange = text('id'); break;
    case 'craft': activityId = 'craft'; key = stationKey('volcanic-forge'); options.recipe = text('id'); break;
    case 'upgrade': activityId = 'upgrade-tool'; key = stationKey('volcanic-upgrade'); options.toolId = text('id'); break;
    case 'transform': activityId = 'transform'; key = stationKey('crystal-altar'); options.resource = text('id') as ResourceId; break;
    case 'visit-snow': {
      const next = grantSnowVisitEnergy(state, now);
      return next === state ? fail('A quiet day on the ice earns 1 expedition energy.') : { state: next, ok: true, message: 'A quiet day on the ice earns 1 expedition energy.' };
    }
    default: return fail('Unknown action.');
  }
  const begun = beginActivity(state, activityId, key, options, now);
  if (!begun.ok) return { state, message: begun.message, ok: false };
  const endsAt = workState(begun.state, now).inProgress?.endsAt;
  const claim = claimActivity(begun.state, activityId, key, options, endsAt ? new Date(endsAt) : now);
  return { state: claim.state, message: claim.message, ok: claim.ok };
}
