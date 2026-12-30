import type { AppState, StorageLike, StorageResult } from '../types';
import { defaultState, isRecord, sanitizeState, STORAGE_KEY, HISTORY_KEY } from './state';

export const ATOMIC_KEY = 'habitisland:atomic:v1';
const SNAPSHOT_VERSION = 1;

export function browserStorage(): StorageLike | undefined {
  try { return globalThis.localStorage; } catch { return undefined; }
}

function restore(storage: StorageLike, key: string, value: string | null): void {
  try { if (value === null) storage.removeItem(key); else storage.setItem(key, value); } catch { /* best effort */ }
}

function backup(storage: StorageLike, key: string, value: string): boolean {
  try { storage.setItem(key, value); return true; } catch { return false; }
}

function mirrors(state: AppState): { data: string; history: string } {
  const { completions, ...data } = state;
  return { data: JSON.stringify(data), history: JSON.stringify({ version: 1, completions }) };
}

function snapshot(raw: string | null): { state: AppState; revision: number; sourceVersion: number } | null {
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (!isRecord(value) || value.version !== SNAPSHOT_VERSION || !Number.isSafeInteger(value.revision) || Number(value.revision) < 0) return null;
    const state = sanitizeState(value.state);
    const sourceVersion = isRecord(value.state) && typeof value.state.version === 'number' ? value.state.version : 0;
    return state ? { state, revision: Number(value.revision), sourceVersion } : null;
  } catch { return null; }
}

function repairMirrors(storage: StorageLike, state: AppState, data: string | null, history: string | null): boolean {
  const values = mirrors(state);
  try {
    if (data !== values.data) storage.setItem(STORAGE_KEY, values.data);
    if (history !== values.history) storage.setItem(HISTORY_KEY, values.history);
    return true;
  } catch { return false; }
}

export function loadState(storage: StorageLike | undefined = browserStorage()): StorageResult {
  if (!storage) return { state: defaultState(), persistent: false, recovered: false, migrated: false };
  let raw: string | null; let historyRaw: string | null; let atomicRaw: string | null;
  try { raw = storage.getItem(STORAGE_KEY); historyRaw = storage.getItem(HISTORY_KEY); atomicRaw = storage.getItem(ATOMIC_KEY); }
  catch { return { state: defaultState(), persistent: false, recovered: false, migrated: false }; }
  const authoritative = snapshot(atomicRaw);
  if (authoritative) {
    const migrated = authoritative.sourceVersion > 0 && authoritative.sourceVersion < 6;
    if (migrated) {
      if (raw) { try { const parsed: unknown = JSON.parse(raw); if (isRecord(parsed) && parsed.version === authoritative.sourceVersion) backup(storage, `${STORAGE_KEY}:v${authoritative.sourceVersion}-backup`, raw); } catch { /* the atomic backup below remains authoritative */ } }
      if (atomicRaw) backup(storage, `${ATOMIC_KEY}:v${authoritative.sourceVersion}-backup`, atomicRaw);
      return { state: authoritative.state, persistent: saveState(authoritative.state, storage), recovered: false, migrated: true };
    }
    return { state: authoritative.state, persistent: repairMirrors(storage, authoritative.state, raw, historyRaw), recovered: false, migrated: false };
  }
  let recovered = false; let persistent = true;
  if (atomicRaw) { recovered = true; if (!backup(storage, `${ATOMIC_KEY}:recovery`, atomicRaw)) persistent = false; }
  if (!raw) {
    if (historyRaw) { recovered = true; if (!backup(storage, `${HISTORY_KEY}:recovery`, historyRaw)) persistent = false; }
    try { storage.setItem(`${STORAGE_KEY}:probe`, '1'); storage.removeItem(`${STORAGE_KEY}:probe`); }
    catch { persistent = false; }
    return { state: defaultState(), persistent, recovered, migrated: false };
  }
  let primary: unknown; let history: unknown;
  try { primary = JSON.parse(raw); } catch { primary = null; recovered = true; }
  if (historyRaw) {
    try { history = JSON.parse(historyRaw); if (!isRecord(history) || !Array.isArray(history.completions)) throw new Error('Invalid history'); }
    catch { history = undefined; recovered = true; if (!backup(storage, `${HISTORY_KEY}:recovery`, historyRaw)) persistent = false; }
  }
  const parsed = sanitizeState(primary, history);
  if (!parsed) {
    if (!backup(storage, `${STORAGE_KEY}:recovery`, raw)) persistent = false;
    if (historyRaw && !backup(storage, `${HISTORY_KEY}:recovery`, historyRaw)) persistent = false;
    return { state: defaultState(), persistent, recovered: true, migrated: false };
  }
  const version = isRecord(primary) ? primary.version : undefined;
  const migrated = version === 1 || version === 2 || version === 3 || version === 4 || version === 5;
  if (migrated) {
    if (!backup(storage, `${STORAGE_KEY}:v${version}-backup`, raw)) persistent = false;
    if (historyRaw && (version === 2 || version === 3) && !backup(storage, `${HISTORY_KEY}:v${version}-backup`, historyRaw)) persistent = false;
  }
  if (migrated || !authoritative) { if (!saveState(parsed, storage)) persistent = false; }
  return { state: parsed, persistent, recovered, migrated };
}

export function saveState(state: AppState, storage: StorageLike | undefined = browserStorage()): boolean {
  if (!storage) return false;
  let oldData: string | null; let oldHistory: string | null; let oldAtomic: string | null;
  try { oldData = storage.getItem(STORAGE_KEY); oldHistory = storage.getItem(HISTORY_KEY); oldAtomic = storage.getItem(ATOMIC_KEY); } catch { return false; }
  const previous = snapshot(oldAtomic);
  const revision = previous ? previous.revision + 1 : 1;
  try {
    const values = mirrors(state);
    // One localStorage setItem is atomic: this authoritative snapshot commits rewards and completions together.
    storage.setItem(ATOMIC_KEY, JSON.stringify({ version: SNAPSHOT_VERSION, revision, state }));
    storage.setItem(STORAGE_KEY, values.data);
    storage.setItem(HISTORY_KEY, values.history);
    return true;
  } catch {
    restore(storage, ATOMIC_KEY, oldAtomic); restore(storage, STORAGE_KEY, oldData); restore(storage, HISTORY_KEY, oldHistory);
    return false;
  }
}

export function clearState(storage: StorageLike | undefined = browserStorage()): boolean {
  if (!storage) return false;
  let oldData: string | null; let oldHistory: string | null; let oldAtomic: string | null;
  try { oldData = storage.getItem(STORAGE_KEY); oldHistory = storage.getItem(HISTORY_KEY); oldAtomic = storage.getItem(ATOMIC_KEY); } catch { return false; }
  try { storage.removeItem(ATOMIC_KEY); storage.removeItem(STORAGE_KEY); storage.removeItem(HISTORY_KEY); return true; }
  catch { restore(storage, ATOMIC_KEY, oldAtomic); restore(storage, STORAGE_KEY, oldData); restore(storage, HISTORY_KEY, oldHistory); return false; }
}
