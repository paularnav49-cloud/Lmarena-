// Batch 11 (schema v5) save fixture, exported for migration tests.
// It intentionally has no `world` key: this is exactly what a pre-Batch-12 install or backup contains.
import type { AppState } from '../../src/types';

export const batch11LegacySave = {
  version: 5,
  profile: { name: 'Legacy islander', onboarded: true, startedAt: '2026-01-01T08:00:00.000Z', startedDate: '2026-01-01' },
  island: { name: 'Old Evergreen', layout: [{ id: 'place:owned:legacy-pine', inventoryId: 'owned:legacy-pine', itemId: 'pine', x: 2, y: 3, placedAt: '2026-02-01T09:00:00.000Z' }] },
  islands: {
    unlockedIds: ['starter', 'forest'],
    activeId: 'starter',
    layouts: {
      starter: [{ id: 'place:owned:legacy-pine', inventoryId: 'owned:legacy-pine', itemId: 'pine', x: 2, y: 3, placedAt: '2026-02-01T09:00:00.000Z' }],
      forest: [{ id: 'place:owned:legacy-bench', inventoryId: 'owned:legacy-bench', itemId: 'bench', x: 1, y: 5, placedAt: '2026-02-03T10:00:00.000Z' }]
    },
    names: { starter: 'Old Evergreen', forest: 'Forest Island' }
  },
  preferences: { motion: 'gentle', theme: 'system', remindersEnabled: false, reminderTime: '20:00', reminderTimes: {} },
  habits: [{
    id: 'legacy-habit', title: 'Old daily walk', icon: 'walk', category: 'Health', customCategory: '', description: '',
    difficulty: 'Normal', schedule: { type: 'daily' }, createdAt: '2026-01-01T08:00:00.000Z', createdDate: '2026-01-01', status: 'active'
  }],
  completions: [{
    id: 'legacy-habit|2026-01-02', habitId: 'legacy-habit', date: '2026-01-02', completedAt: '2026-01-02T18:00:00.000Z',
    title: 'Old daily walk', icon: 'walk', category: 'Health', customCategory: '', difficulty: 'Normal', xp: 10
  }],
  rewards: { xp: 10, coins: 40, config: {}, ledger: [], nonLedgerSpend: 0, history: [] },
  inventory: [
    { id: 'owned:legacy-pine', itemId: 'pine', purchasedAt: '2026-02-01T09:00:00.000Z' },
    { id: 'owned:legacy-bench', itemId: 'bench', purchasedAt: '2026-02-03T10:00:00.000Z' },
    { id: 'owned:legacy-spare', itemId: 'flowers', purchasedAt: '2026-02-04T10:00:00.000Z' }
  ],
  purchases: []
} as unknown as AppState;

export default batch11LegacySave;
