// Batch 12 · Sections 14 and 15: Volcanic crafting / upgrades and Crystal transformation.
// Crafting consumes resources once and creates exactly one owned instance; upgrades and transforms act
// on the same instance record, so the global inventory can never be duplicated by these systems.
import type { AppState } from '../types';
import { CRYSTAL_ITEMS, RECIPES, TRANSFORM_COST, UPGRADE_COSTS, itemDefinition } from './definitions';
import { acquireInstance, transformInstance, upgradeInstance } from './inventory';
import { canAfford, missingResources, payCoins, spendResources } from './economy';
import { withWorld } from './inventory';

export const CRAFT_ISLAND = 'volcanic';
export const TRANSFORM_ISLAND = 'crystal';

export function craftingOpen(state: AppState): boolean {
  return state.world.unlockedIds.includes(CRAFT_ISLAND);
}

export function transformationOpen(state: AppState): boolean {
  return state.world.unlockedIds.includes(TRANSFORM_ISLAND);
}

export function recipeById(id: string) {
  return RECIPES.find(recipe => recipe.id === id);
}

export function recipeAvailability(state: AppState, id: string): { ok: boolean; reason?: string } {
  const recipe = recipeById(id);
  if (!recipe) return { ok: false, reason: 'That recipe does not exist.' };
  if (!craftingOpen(state)) return { ok: false, reason: 'Unlock Volcanic Island to use the forge.' };
  const missing = missingResources(state.world.resources, recipe.ingredients);
  if (missing.length) return { ok: false, reason: `The forge needs ${missing.map(item => `${item.missing} more ${item.label.toLowerCase()}`).join(' and ')}.` };
  return { ok: true };
}

export function craft(state: AppState, recipeId: string, now = new Date()): { state: AppState; message: string; crafted: boolean } {
  const recipe = recipeById(recipeId);
  const availability = recipeAvailability(state, recipeId);
  if (!recipe) return { state, message: availability.reason ?? 'Unknown recipe.', crafted: false };
  if (!availability.ok) return { state, message: availability.reason ?? 'The forge cannot make that yet.', crafted: false };
  const paid = spendResources(state.world.resources, recipe.ingredients);
  if (!paid) return { state, message: 'You do not have the ingredients.', crafted: false };
  const next = acquireInstance(withWorld(state, { ...state.world, resources: paid }), recipe.output, 'CRAFT', now);
  return { state: next, message: `${recipe.name} crafted. It is in your global inventory.`, crafted: true };
}

export function upgradeAvailability(state: AppState, instanceId: string): { ok: boolean; reason?: string; targetLevel?: number } {
  const instance = state.world.instances.find(item => item.instanceId === instanceId);
  if (!instance) return { ok: false, reason: 'That object is not in your inventory.' };
  const definition = itemDefinition(instance.definitionId);
  if (!definition) return { ok: false, reason: 'That object cannot be upgraded.' };
  const targetLevel = Math.min(definition.maxLevel, instance.upgradeLevel + 1);
  if (targetLevel <= instance.upgradeLevel) return { ok: false, reason: `${definition.name} is already at its highest level.` };
  if (!state.world.unlockedIds.includes(CRAFT_ISLAND)) return { ok: false, reason: 'Unlock Volcanic Island to reach an upgrade station.' };
  const cost = UPGRADE_COSTS[targetLevel];
  if (!cost) return { ok: false, reason: 'No upgrade path from this level.' };
  if (state.rewards.coins < cost.coins) return { ok: false, reason: `You need ${(cost.coins - state.rewards.coins).toLocaleString()} more coins.` };
  const missing = missingResources(state.world.resources, cost.resources);
  if (missing.length) return { ok: false, reason: `You need ${missing.map(item => `${item.missing} more ${item.label.toLowerCase()}`).join(' and ')}.` };
  return { ok: true, targetLevel };
}

export function upgrade(state: AppState, instanceId: string, now = new Date()): { state: AppState; message: string } {
  const availability = upgradeAvailability(state, instanceId);
  if (!availability.ok || !availability.targetLevel) return { state, message: availability.reason ?? 'That upgrade is not available.' };
  const cost = UPGRADE_COSTS[availability.targetLevel];
  const paid = payCoins(state, cost.coins);
  if (!paid) return { state, message: 'You do not have enough coins for this upgrade.' };
  const resources = spendResources(paid.world.resources, cost.resources);
  if (!resources) return { state, message: 'You do not have enough resources for this upgrade.' };
  const next = upgradeInstance(withWorld(paid, { ...paid.world, resources }), instanceId, now);
  const name = itemDefinition(next.world.instances.find(item => item.instanceId === instanceId)?.definitionId ?? '')?.name ?? 'Object';
  return { state: next, message: `${name} upgraded to level ${availability.targetLevel}.` };
}

export function transformationsFor(state: AppState, instanceId: string) {
  const instance = state.world.instances.find(item => item.instanceId === instanceId);
  if (!instance) return [];
  return CRYSTAL_ITEMS.filter(entry => entry.from === instance.definitionId).map(entry => ({
    ...entry,
    definition: itemDefinition(entry.id),
    available: canAfford(state.world.resources, entry.cost)
  }));
}

export function transform(state: AppState, instanceId: string, definitionId: string, now = new Date()): { state: AppState; message: string } {
  const instance = state.world.instances.find(item => item.instanceId === instanceId);
  if (!instance) return { state, message: 'That object is not in your inventory.' };
  if (!transformationOpen(state)) return { state, message: 'Unlock Crystal Island to use the crystal forge.' };
  const entry = CRYSTAL_ITEMS.find(item => item.id === definitionId && item.from === instance.definitionId);
  if (!entry) return { state, message: 'That object cannot become a crystal form.' };
  const resources = spendResources(state.world.resources, { ...entry.cost, crystal: (entry.cost.crystal ?? 0) + TRANSFORM_COST.crystal });
  if (!resources) return { state, message: 'You need more crystal and stone for this transformation.' };
  const next = transformInstance(withWorld(state, { ...state.world, resources }), instanceId, definitionId, now);
  return { state: next, message: `${entry.name} formed. The same object was upgraded, not duplicated.` };
}

export function recipeLines(state: AppState) {
  return RECIPES.map(recipe => ({ ...recipe, available: recipeAvailability(state, recipe.id).ok, outputName: itemDefinition(recipe.output)?.name ?? recipe.output }));
}
