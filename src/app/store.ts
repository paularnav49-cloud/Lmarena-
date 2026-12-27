import type { AppState, StorageLike } from '../types';
import { loadState, saveState } from '../data/storage';

export class Store {
  state: AppState;
  persistent: boolean;
  recovered: boolean;
  migrated: boolean;
  private listeners = new Set<() => void>();

  constructor(private storage?: StorageLike) {
    const loaded = loadState(storage);
    this.state = loaded.state; this.persistent = loaded.persistent; this.recovered = loaded.recovered; this.migrated = loaded.migrated;
  }

  get(): AppState { return this.state; }

  update(change: (state: AppState) => AppState): void {
    const next = change(this.state);
    if (next === this.state) return;
    this.state = next;
    this.persistent = saveState(this.state, this.storage);
    this.listeners.forEach(listener => listener());
  }

  refresh(): void {
    const loaded = loadState(this.storage);
    if (!loaded.persistent) return;
    if (JSON.stringify(loaded.state) === JSON.stringify(this.state)) return;
    this.state = loaded.state; this.persistent = loaded.persistent; this.recovered = loaded.recovered; this.migrated = loaded.migrated;
    this.listeners.forEach(listener => listener());
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}
