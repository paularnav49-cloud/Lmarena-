export type Route = 'home' | 'world' | 'island' | 'habits' | 'shop' | 'progress' | 'settings';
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
  kind: 'completion' | 'completion-reversal' | 'daily-bonus' | 'bonus-reversal' | 'purchase' | 'opening-balance';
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
  xp: number;
  coins: number;
  nonLedgerSpend?: number;
  history: RewardEvent[];
  ledger: CoinTransaction[];
  dailyBonuses: Record<string, string>;
}

export interface InventoryItem {
  id: string;
  itemId: string;
  purchasedAt: string;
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

export interface AppState {
  version: 5;
  profile: { name: string; onboarded: boolean; startedAt: string; startedDate: string };
  island: { name: string; layout: IslandPlacement[] };
  islands: IslandProgress;
  preferences: { motion: ThemeMotion; theme?: ThemeChoice; remindersEnabled?: boolean; reminderTime?: string; reminderTimes?: Record<string, string> };
  habits: Habit[];
  completions: Completion[];
  rewards: RewardState;
  inventory: InventoryItem[];
  purchases: PurchaseTransaction[];
  world: import('./world/types').WorldState;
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
