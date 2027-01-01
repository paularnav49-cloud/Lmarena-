export type Route = 'home' | 'island' | 'habits' | 'shop' | 'progress' | 'settings' | 'achievements' | 'missions' | 'island-viewer';
export type BuiltinHabitIcon = 'water' | 'book' | 'walk' | 'leaf' | 'sun' | 'heart';
export type HabitIcon = string;
export type ThemeMotion = 'gentle' | 'reduced';
export type ThemeChoice = 'system' | 'light' | 'dark';
export type HabitCategory = 'Learning' | 'Health' | 'Personal' | 'Productivity' | 'Lifestyle' | 'Custom';
export type HabitDifficulty = 'Easy' | 'Normal' | 'Challenging';
export type HabitStatus = 'active' | 'archived';
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;
export type OneTimeSchedule = { type: 'once'; date: string };
// The long spelling is accepted for callers; persisted schedules are normalized to `once`.
export type HabitSchedule = { type: 'daily' } | { type: 'weekdays'; days: Weekday[] } | { type: 'weekly'; times: number } | OneTimeSchedule | { type: 'one-time'; date: string };

export interface Habit {
  id: string;
  title: string;
  icon: HabitIcon;
  category: HabitCategory;
  customCategory: string;
  description: string;
  difficulty: HabitDifficulty;
  schedule: HabitSchedule;
  createdAt: string;
  createdDate: string;
  status: HabitStatus;
  archivedAt?: string;
}

export interface Completion {
  id: string;
  habitId: string;
  date: string;
  completedAt: string;
  title: string;
  icon: HabitIcon;
  category: HabitCategory;
  customCategory: string;
  difficulty: HabitDifficulty;
  xp: number;
}

export interface HabitDraft {
  title: string;
  icon: HabitIcon;
  category: HabitCategory;
  customCategory: string;
  description: string;
  difficulty: HabitDifficulty;
  schedule: HabitSchedule;
}

export interface EconomyConfig {
  xp: Record<HabitDifficulty, number>;
  coinsPerCompletion: number;
  dailyBonusCoins: number;
  levelBaseXP: number;
  levelGrowthXP: number;
}

export interface RewardEvent {
  id: string;
  kind: 'completion' | 'undo' | 'deletion';
  habitId: string;
  completionId: string;
  date: string;
  title: string;
  xp: number;
  at: string;
  reverses?: string;
}

export interface CoinTransaction {
  id: string;
  kind: 'completion' | 'completion-reversal' | 'daily-bonus' | 'bonus-reversal' | 'purchase' | 'opening-balance' | 'world';
  date: string;
  amount: number;
  balanceAfter: number;
  at: string;
  habitId?: string;
  completionId?: string;
  title?: string;
  reason?: 'undo' | 'deletion';
  reverses?: string;
  itemId?: string;
  inventoryId?: string;
  purchaseId?: string;
}

export interface RewardState {
  config: EconomyConfig;
  /** Spendable XP. Kept under the historical name so every existing caller keeps working. */
  xp: number;
  /** Batch 15: spendable XP (mirror of `xp`) and the monotonic lifetime total the level is derived from. */
  xpAvailable: number;
  xpLifetime: number;
  coins: number;
  nonLedgerSpend?: number;
  testingCoinAdjustment?: number;
  history: RewardEvent[];
  ledger: CoinTransaction[];
  dailyBonuses: Record<string, string>;
}

// One owned object. `inventory` is the single authoritative ownership list: an item is never
// removed when it is placed, it only gains a placement location. `level` and `originalItemId`
// carry in-place upgrades and crystal transformations without changing the instance id.
export interface InventoryItem {
  id: string;
  itemId: string;
  purchasedAt: string;
  level?: number;
  originalItemId?: string;
  transformedAt?: string;
  source?: 'shop' | 'market' | 'craft' | 'crystal';
}

export interface IslandPlacement {
  id: string;
  inventoryId: string;
  itemId: string;
  x: number;
  y: number;
  placedAt: string;
  movedAt?: string;
}

export interface PurchaseTransaction {
  id: string;
  itemId: string;
  inventoryId: string;
  price: number;
  date: string;
  at: string;
  balanceAfter: number;
  requestId?: string;
}

export interface IslandDefinition { id: string; name: string; price: number; theme: string; description: string; terrain: string; }
export interface IslandProgress { unlockedIds: string[]; activeId: string; layouts: Record<string, IslandPlacement[]>; names: Record<string, string>; }

export interface PetPlacement { petId: string; x: number; y: number; }

// Batch 12 island work: persistent resources, timestamp-driven farming, gathering cooldowns,
// expeditions and habit-granted energy. Growth and cooldowns are always derived from timestamps.
export type ResourceId = 'wood' | 'stone' | 'crystal' | 'wheat' | 'carrot' | 'pumpkin' | 'fish'
  // Batch 15 professions add materials; ids are additive so no save ever loses the old ones.
  | 'plank' | 'branch' | 'berry' | 'ore' | 'sandstone' | 'ice' | 'ingot' | 'shard';
/** Seeds and other consumables bought with coins. Keys are stable ids, never item ids. */
export type ConsumableId = 'seed-wheat' | 'seed-carrot' | 'seed-pumpkin' | 'basket-charge' | 'energy-tonic';
export type CropId = 'wheat' | 'carrot' | 'pumpkin';
export type FarmState = 'empty' | 'planted' | 'growing' | 'ready';
export interface FarmPlot {
  id: string;
  islandId: string;
  x: number;
  y: number;
  crop: CropId | '';
  plantedAt?: string;
  wateredAt?: string;
  boostMinutes?: number;
  harvestedAt?: string;
}
export interface ExpeditionObjective { kind: 'fish' | 'dig' | 'gather' | 'market' | 'craft'; target: number; }
export interface Expedition {
  id: string;
  kind: string;
  islandId: string;
  startedAt: string;
  objectives: ExpeditionObjective[];
  progress: Record<string, number>;
  claimedAt?: string;
}
// Batch 15 work machine: derived states plus the small amount of state a claim needs to survive a
// restart. A claim is keyed so the same target can never pay twice for the same bucket.
export type ActivityState = 'LOCKED' | 'AVAILABLE' | 'NAVIGATING' | 'IN_PROGRESS' | 'READY_TO_CLAIM' | 'COMPLETED' | 'COOLDOWN';
export type SkillSlot = 'hoe' | 'can' | 'sickle' | 'hammer' | 'axe' | 'basket' | 'pickaxe' | 'shovel' | 'rod' | 'drill' | 'craft' | 'tongs' | 'extractor' | 'transform' | 'toolkit';
export type ToolId =
  | 'hoe.basic' | 'can.basic' | 'sickle.basic' | 'hammer.basic' | 'hoe.advanced'
  | 'axe.basic' | 'basket.basic' | 'axe.iron' | 'axe.advanced'
  | 'pickaxe.basic' | 'shovel.basic' | 'pickaxe.iron' | 'pickaxe.advanced'
  | 'rod.basic' | 'drill.basic' | 'shovel.excavation' | 'rod.advanced'
  | 'craft.hammer' | 'tongs.basic' | 'hammer.advanced' | 'toolkit.smith'
  | 'extractor.basic' | 'tool.transform' | 'extractor.advanced' | 'toolkit.crystal';
export interface ToolRecord { id: ToolId; islandId: string; tier: 0 | 1 | 2; purchasedAt: string; upgradedFrom?: ToolId; }
export interface ToolPurchase { id: string; toolId: ToolId; xp: number; at: string; requestId?: string; }
export interface ToolState {
  owned: Partial<Record<ToolId, ToolRecord>>;
  equipped: Partial<Record<SkillSlot, ToolId>>;
  /**
   * Batch 22 §1: the ONE tool in the player's hand. The per-slot `equipped` map stays (it carries the
   * effects of every tool you own), but the hand, the hotbar highlight and the bag's "Held" badge all
   * read this field, so tapping a tool always changes what you are holding.
   */
  held?: ToolId;
  purchases: ToolPurchase[];
}
export interface WorkProgress { activityId: string; targetKey: string; startedAt: string; endsAt: string; url?: string; }
export interface WorkClaim {
  key: string; activityId: string; targetKey: string; at: string; bucket: string;
  xp: number; coins: number; gains: Partial<Record<ResourceId, number>>;
}
export interface WorkState {
  selectedActivity?: string;
  inProgress?: WorkProgress;
  claims: WorkClaim[];
  /** `${activityId}:${targetKey}` -> ISO time the target is ready again */
  cooldowns: Record<string, string>;
  /** `${activityId}` -> uses today; reset when dailyDate changes */
  daily: Record<string, number>;
  dailyDate: string;
  /** unlocked fast-travel pairs, e.g. `starter>forest` */
  portals: string[];
}

export interface WorldWork {
  resources: Record<ResourceId, number>;
  consumables: Record<ConsumableId, number>;
  work: WorkState;
  farm: FarmPlot[];
  // node key `${islandId}:${nodeId}` -> ISO reset time
  nodes: Record<string, string>;
  expeditions: Expedition[];
  energy: number;
  /** ISO stamp of the last passive energy tick (§8.4). */
  energyAt?: string;
  // habitId -> date of the last growth/energy boost, so undo/redo never repeats it
  habitBoosts: Record<string, string>;
  habitEnergy: Record<string, string>;
  counts: { planted: number; harvested: number; gathered: number; crafted: number; traded: number; transformed: number };
}
export interface AppState {
  version: 7;
  profile: { name: string; onboarded: boolean; startedAt: string; startedDate: string };
  island: { name: string; layout: IslandPlacement[] };
  islands: IslandProgress;
  preferences: { motion: ThemeMotion; theme?: ThemeChoice; remindersEnabled?: boolean; reminderTime?: string; reminderTimes?: Record<string, string> };
  habits: Habit[];
  completions: Completion[];
  rewards: RewardState;
  tools: ToolState;
  inventory: InventoryItem[];
  purchases: PurchaseTransaction[];
  pets: { owned: string[]; placements: Record<string, PetPlacement[]> };
  world: {
    upgrades: Record<string, number>;
    /** Batch 13: the world is permanently in daylight. Kept as fixed literals so no code path can reintroduce weather or a night phase. */
    weather: 'sunshine';
    dayNightAuto: false;
    phase: 'day';
    work: WorldWork;
  };
  achievements: { claimed: string[] };
  missions: { date: string; claimed: string[] };
}

export interface StorageResult {
  state: AppState;
  persistent: boolean;
  recovered: boolean;
  migrated: boolean;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface ShopItem {
  id: string;
  name: string;
  category: 'Nature' | 'Decor' | 'Structures' | 'Garden';
  rarity: 'Common' | 'Rare' | 'Epic' | 'Legendary';
  icon: string;
  color: string;
  description: string;
  price: number;
  repeatable: boolean;
  unique: boolean;
  artwork: string;
  artSize: number;
}
