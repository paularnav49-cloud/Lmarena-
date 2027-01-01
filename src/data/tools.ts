import type { AppState, SkillSlot, ToolId, ToolRecord } from '../types';
import { localDate } from './dates';
import { makeId } from './ids';
import { spendXp, xpAvailable } from './economy';

/**
 * Batch 15 tool catalogue (§7.2). Tools are bought with XP only; nothing in this table can ever be
 * paid for with coins. Prices are the values fixed by the batch specification.
 */

export interface ToolDefinition {
  id: ToolId;
  name: string;
  slot: SkillSlot;
  islandId: string;
  /** 0 = basic (free or starter tier), 1 = iron, 2 = advanced. */
  tier: 0 | 1 | 2;
  /** XP price. 0 means the tool is granted, never sold. */
  price: number;
  icon: string;
  effect: string;
}

const tool = (id: ToolId, name: string, slot: SkillSlot, islandId: string, tier: 0 | 1 | 2, price: number, icon: string, effect: string): ToolDefinition =>
  ({ id, name, slot, islandId, tier, price, icon, effect });

export const TOOLS: ToolDefinition[] = [
  // Starter — farming and construction
  tool('hoe.basic', 'Basic Hoe', 'hoe', 'starter', 0, 0, '🌱', 'Sow seeds and harvest crops'),
  tool('can.basic', 'Watering Can', 'can', 'starter', 0, 100, '🚿', 'Water a planted plot so it starts growing'),
  tool('sickle.basic', 'Harvesting Sickle', 'sickle', 'starter', 1, 200, '🌾', 'Harvest faster, +1 crop on wheat'),
  tool('hammer.basic', 'Construction Hammer', 'hammer', 'starter', 0, 350, '🔨', 'Frame assembly at the construction bench'),
  tool('hoe.advanced', 'Advanced Hoe', 'hoe', 'starter', 2, 600, '🪓', 'Sow two plots in one action, +15% crop yield'),
  // Forest — woodcutting and gathering
  tool('axe.basic', 'Basic Axe', 'axe', 'forest', 0, 150, '🪓', 'Chop trees: 3 swings, 4 timber'),
  tool('basket.basic', 'Gathering Basket', 'basket', 'forest', 0, 250, '🧺', 'Double berry yield while a charge lasts'),
  tool('axe.iron', 'Iron Axe', 'axe', 'forest', 1, 500, '⛏', '2 swings, 6 timber'),
  tool('axe.advanced', 'Advanced Axe', 'axe', 'forest', 2, 1000, '🪓', '2 swings, 8 timber, 20% chance of a plank'),
  // Desert — mining and trading
  tool('pickaxe.basic', 'Basic Pickaxe', 'pickaxe', 'desert', 0, 300, '⛏', 'Mine rock deposits: 3 stone'),
  tool('shovel.basic', 'Mining Shovel', 'shovel', 'desert', 0, 450, '🪏', 'Quarry sandstone blocks'),
  tool('pickaxe.iron', 'Iron Pickaxe', 'pickaxe', 'desert', 1, 800, '⛏', 'Mine mineral veins for ore'),
  tool('pickaxe.advanced', 'Advanced Pickaxe', 'pickaxe', 'desert', 2, 1500, '⚒', 'Faster mining, +1 ore on veins'),
  // Snow — fishing and excavation
  tool('rod.basic', 'Fishing Rod', 'rod', 'snow', 0, 500, '🎣', 'Fish through an ice hole'),
  tool('drill.basic', 'Ice Drill', 'drill', 'snow', 0, 750, '🪛', 'Open ice-cave expeditions'),
  tool('shovel.excavation', 'Excavation Shovel', 'shovel', 'snow', 1, 1000, '🪏', 'Dig excavation sites'),
  tool('rod.advanced', 'Advanced Fishing Rod', 'rod', 'snow', 2, 2500, '🎣', 'Wider bite window, +1 fish'),
  // Volcanic — crafting and upgrading
  tool('craft.hammer', 'Crafting Hammer', 'craft', 'volcanic', 0, 800, '🔨', 'Craft recipes at the forge'),
  tool('tongs.basic', 'Forging Tongs', 'tongs', 'volcanic', 0, 1000, '🔥', 'Smelt ore into ingots'),
  tool('hammer.advanced', 'Advanced Hammer', 'hammer', 'volcanic', 2, 1800, '⚒', 'Tool upgrades at the upgrade station'),
  tool('toolkit.smith', 'Master Smith Toolkit', 'toolkit', 'volcanic', 2, 3000, '🧰', 'Craft two ingots per smelt, +10% crafted value'),
  // Crystal — transformation and exploration
  tool('extractor.basic', 'Crystal Extractor', 'extractor', 'crystal', 0, 1500, '💎', 'Extract crystal from deposits'),
  tool('tool.transform', 'Transformation Tool', 'transform', 'crystal', 1, 2000, '🔮', 'Transform objects at the altar'),
  tool('extractor.advanced', 'Advanced Extractor', 'extractor', 'crystal', 2, 3500, '💠', '2 crystals per deposit, opens portals'),
  tool('toolkit.crystal', 'Master Crystal Toolkit', 'toolkit', 'crystal', 2, 5000, '🧰', 'Halves altar cooldowns, +1 shard')
];

export const toolById = (id: string): ToolDefinition | undefined => TOOLS.find(entry => entry.id === id);
export const toolsForIsland = (islandId: string): ToolDefinition[] => TOOLS.filter(entry => entry.islandId === islandId);
export const totalToolXp = (): number => TOOLS.reduce((sum, entry) => sum + entry.price, 0);

export function ownsTool(state: AppState, id: ToolId | string): boolean {
  return Boolean(state.tools?.owned?.[id as ToolId]);
}

export function ownedTools(state: AppState): ToolRecord[] {
  return Object.values(state.tools?.owned ?? {}) as ToolRecord[];
}

/** Highest-tier owned tool for a slot (used for effects, never for gating). */
export function bestTool(state: AppState, slot: SkillSlot): ToolDefinition | undefined {
  const owned = ownedTools(state)
    .filter(record => toolById(record.id)?.slot === slot)
    .map(record => toolById(record.id)!)
    .sort((a, b) => a.tier - b.tier);
  return owned.length ? owned[owned.length - 1] : undefined;
}

export function ownsAny(state: AppState, ids: ToolId[]): boolean {
  return ids.some(id => ownsTool(state, id));
}

export function missingTools(state: AppState, ids: ToolId[]): ToolDefinition[] {
  return ids.filter(id => !ownsTool(state, id)).map(id => toolById(id)!).filter(Boolean);
}

export const EQUIPPED_FALLBACK: Record<SkillSlot, string> = {
  hoe: '🌱', can: '🚿', sickle: '🌾', hammer: '🔨', axe: '🪓', basket: '🧺', pickaxe: '⛏',
  shovel: '🪏', rod: '🎣', drill: '🪛', craft: '🔨', tongs: '🔥', extractor: '💎', transform: '🔮', toolkit: '🧰'
};

export function equipTool(state: AppState, id: ToolId): AppState {
  const definition = toolById(id);
  if (!definition || !ownsTool(state, id)) return state;
  if (state.tools.equipped[definition.slot] === id && state.tools.held === id) return state;
  return {
    ...state,
    tools: {
      ...state.tools,
      equipped: { ...state.tools.equipped, [definition.slot]: id },
      held: id
    }
  };
}

/**
 * Batch 22 §1: put a tool in the hand. This is what the hotbar and the bag's Hold button call: the
 * tool is also equipped in its own slot (so its effects apply), but the hand follows this field even
 * when another slot's tool is higher in some legacy priority order.
 */
export function holdTool(state: AppState, id: ToolId | string): AppState {
  const definition = toolById(id);
  if (!definition || !ownsTool(state, id)) return state;
  return equipTool(state, definition.id as ToolId);
}

/** The tool the player is holding, with a stable fallback for saves made before `held` existed. */
export function heldTool(state: AppState): ToolDefinition | undefined {
  const explicit = state.tools?.held ? toolById(state.tools.held) : undefined;
  if (explicit && ownsTool(state, explicit.id)) return explicit;
  const fallback = equippedTools(state).sort((a, b) => b.tier - a.tier)[0];
  return fallback;
}

/** The tool the player is holding for a slot, if any (Batch 17: work uses the equipped tool only). */
export function equippedTool(state: AppState, slot: SkillSlot): ToolDefinition | undefined {
  const id = state.tools?.equipped?.[slot];
  if (!id || !ownsTool(state, id)) return undefined;
  const definition = toolById(id);
  return definition && definition.slot === slot ? definition : undefined;
}

/** Every slot with something equipped, for the inventory panel and the hand attachment. */
export function equippedTools(state: AppState): ToolDefinition[] {
  return (Object.keys(state.tools?.equipped ?? {}) as SkillSlot[])
    .map(slot => equippedTool(state, slot))
    .filter((definition): definition is ToolDefinition => Boolean(definition));
}

/**
 * Batch 17 §4: put a tool down. Unequipping never destroys ownership, so the tool stays in the bag and
 * can be equipped again at any time.
 */
export function unequipTool(state: AppState, slot: SkillSlot): AppState {
  if (!state.tools?.equipped?.[slot]) return state;
  const equipped = { ...state.tools.equipped };
  delete equipped[slot];
  return { ...state, tools: { ...state.tools, equipped } };
}

export interface ToolGate {
  ok: boolean;
  /** Requirement ids, empty when the activity is tool-free. */
  needs: readonly ToolId[];
  /** True when the player owns a tool that would satisfy the activity but is not equipped. */
  ownedNotEquipped: boolean;
  reason: string;
}

/**
 * The single gate every activity goes through. A tool only counts while it is equipped: owning an axe
 * in the bag is not the same as holding it. Tool-free activities always pass.
 */
export function toolGate(state: AppState, requires: readonly ToolId[]): ToolGate {
  if (!requires.length) return { ok: true, needs: [], ownedNotEquipped: false, reason: '' };
  const equippedMatch = requires.some(id => {
    const definition = toolById(id);
    return definition ? equippedTool(state, definition.slot)?.id === id : false;
  });
  if (equippedMatch) return { ok: true, needs: [], ownedNotEquipped: false, reason: '' };
  const owned = requires.filter(id => ownsTool(state, id));
  if (owned.length) {
    const names = owned.map(id => toolById(id)?.name ?? id).join(' or ');
    return { ok: false, needs: [...requires], ownedNotEquipped: true, reason: `Equip your ${names} from the Bag to do this.` };
  }
  const names = requires.map(id => toolById(id)?.name ?? id).join(' or ');
  return { ok: false, needs: [...requires], ownedNotEquipped: false, reason: `You need a ${names} first. Buy it with XP at this island's shop.` };
}

/** The free Basic Hoe is granted once, lazily, so no player can be locked out of the loop (§8.5). */
export function ensureStarterTool(state: AppState, now = new Date()): AppState {
  // Batch 15: the free starter kit is the hoe and the watering can, so a brand-new player can sow
  // and water without spending XP. Every other tool must be bought.
  const owned = { ...state.tools.owned };
  const equipped = { ...state.tools.equipped };
  if (!ownsTool(state, 'hoe.basic')) {
    owned['hoe.basic'] = { id: 'hoe.basic', islandId: 'starter', tier: 0, purchasedAt: now.toISOString() };
    equipped.hoe = 'hoe.basic';
  }
  if (!ownsTool(state, 'can.basic')) {
    owned['can.basic'] = { id: 'can.basic', islandId: 'starter', tier: 0, purchasedAt: now.toISOString() };
    equipped.can = 'can.basic';
  }
  if (owned['hoe.basic'] === state.tools.owned['hoe.basic'] && owned['can.basic'] === state.tools.owned['can.basic']) return state;
  return { ...state, tools: { ...state.tools, owned, equipped } };
}

export interface ToolPurchaseResult { state: AppState; ok: boolean; message: string; }

export function toolPurchaseError(state: AppState, id: string, requestId?: string): string {
  const definition = toolById(id);
  if (!definition) return 'That tool is not in the catalogue.';
  if (ownsTool(state, definition.id)) return `${definition.name} is already yours.`;
  if (requestId && state.tools.purchases.some(entry => entry.requestId === requestId)) return 'This purchase was already recorded.';
  if (definition.price <= 0) return 'This tool is granted, not sold.';
  const available = xpAvailable(state);
  if (available < definition.price) return `Not enough XP. You need ${definition.price - available} more available XP.`;
  return '';
}

/**
 * Buys a permanent tool with XP. Available XP falls, lifetime XP never does, ownership is permanent
 * and the same request id can never pay twice.
 */
export function purchaseTool(state: AppState, id: string, now = new Date(), requestId?: string): ToolPurchaseResult {
  const definition = toolById(id);
  if (!definition) return { state, ok: false, message: 'That tool is not in the catalogue.' };
  const error = toolPurchaseError(state, id, requestId);
  if (error) return { state, ok: false, message: error };
  const purchaseId = requestId ? `tool:${requestId}` : `tool:${makeId()}`;
  if (state.tools.purchases.some(entry => entry.id === purchaseId)) return { state, ok: false, message: 'This purchase was already recorded.' };
  const rewards = spendXp(state.rewards, definition.price);
  if (rewards === state.rewards) return { state, ok: false, message: 'Not enough available XP.' };
  const record: ToolRecord = {
    id: definition.id,
    islandId: definition.islandId,
    tier: definition.tier,
    purchasedAt: now.toISOString()
  };
  const next: AppState = {
    ...state,
    rewards,
    tools: {
      owned: { ...state.tools.owned, [definition.id]: record },
      equipped: { ...state.tools.equipped, [definition.slot]: definition.id },
      purchases: [...state.tools.purchases, { id: purchaseId, toolId: definition.id, xp: definition.price, at: now.toISOString(), ...(requestId ? { requestId } : {}) }]
    }
  };
  return { state: next, ok: true, message: `${definition.name} is yours — equip it from the Bag.` };
}

/** Resets the daily counters when the local date changes. Pure; safe to call on every action. */
export function syncDaily(state: AppState, now = new Date()): AppState {
  const today = localDate(now);
  if (state.world.work.work.dailyDate === today) return state;
  return {
    ...state,
    world: {
      ...state.world,
      work: { ...state.world.work, work: { ...state.world.work.work, daily: {}, dailyDate: today } }
    }
  };
}
