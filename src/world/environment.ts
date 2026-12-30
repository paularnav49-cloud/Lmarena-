// Batch 12 · Section 17: day/night cycle and per-island weather.
// Both are pure functions of the clock and the saved weather window, so nothing needs per-frame writes
// and a reopened app immediately shows the right sky.
import type { AppState } from '../types';
import type { WeatherType, WorldState } from './types';
import { withWorld } from './inventory';
import { worldIsland } from './layout';

export type DayPhase = 'dawn' | 'day' | 'dusk' | 'night';

export interface DayState { phase: DayPhase; hour: number; darkness: number; label: string; tint: string; }

export const WEATHER_TYPES: WeatherType[] = ['clear', 'rain', 'snow', 'fog', 'cloudy', 'leaves'];
export const WEATHER_DURATION_MS = 15 * 60 * 1000;

const PHASE_LABELS: Record<DayPhase, string> = { dawn: 'Dawn', day: 'Daylight', dusk: 'Dusk', night: 'Night' };

// Local-device clock, 24h. Darkness is 0 at midday and 0.72 at midnight.
export function dayState(now = new Date()): DayState {
  const hour = now.getHours() + now.getMinutes() / 60;
  const phase: DayPhase = hour >= 5 && hour < 8 ? 'dawn' : hour >= 8 && hour < 17.5 ? 'day' : hour >= 17.5 && hour < 20.5 ? 'dusk' : 'night';
  const daylight = Math.max(0, Math.sin(((hour - 6) / 12) * Math.PI));
  const darkness = phase === 'night' ? 0.72 : Math.max(0, 0.62 - daylight * 0.62);
  const tint = phase === 'dawn' ? '#F6C79B' : phase === 'day' ? '#EAF4E2' : phase === 'dusk' ? '#F0A97F' : '#2C3E66';
  return { phase, hour, darkness: Number(darkness.toFixed(2)), label: PHASE_LABELS[phase], tint };
}

// Weather is biased by island theme, deterministic from the seed so tests can assert it exactly.
export function pickWeather(islandId: string, seed: number): WeatherType {
  const theme = worldIsland(islandId)?.theme ?? 'green';
  const tables: Record<string, WeatherType[]> = {
    green: ['clear', 'clear', 'clear', 'cloudy', 'rain', 'leaves'],
    forest: ['clear', 'cloudy', 'rain', 'rain', 'leaves', 'fog'],
    desert: ['clear', 'clear', 'clear', 'cloudy', 'fog', 'leaves'],
    snow: ['snow', 'snow', 'clear', 'cloudy', 'fog', 'snow'],
    volcanic: ['clear', 'fog', 'cloudy', 'clear', 'rain', 'fog'],
    crystal: ['clear', 'cloudy', 'fog', 'clear', 'snow', 'leaves']
  };
  const table = tables[theme] ?? tables.green;
  const index = Math.abs(Math.floor(seed)) % table.length;
  return table[index];
}

export function weatherLabel(type: WeatherType): string {
  return type === 'clear' ? 'Clear sky' : type === 'rain' ? 'Light rain' : type === 'snow' ? 'Soft snow' : type === 'fog' ? 'Low mist' : type === 'cloudy' ? 'Cloudy' : 'Falling leaves';
}

// Weather never changes while the player is watching a validated window; when the window expires a new
// one is rolled for the current island. Undefined/expired windows are repaired instead of trusted.
export function refreshWeather(world: WorldState, now = new Date()): WorldState {
  const at = now.getTime();
  const islandId = world.currentIslandId;
  if (world.weather.islandId === islandId && Number.isFinite(world.weather.until) && world.weather.until > at && WEATHER_TYPES.includes(world.weather.type)) {
    return world;
  }
  const seed = Math.floor(at / WEATHER_DURATION_MS) + islandId.length * 7;
  const type = pickWeather(islandId, seed);
  const until = Math.floor(at / WEATHER_DURATION_MS) * WEATHER_DURATION_MS + WEATHER_DURATION_MS;
  return { ...world, weather: { type, until, islandId } };
}

export function advanceEnvironment(state: AppState, now = new Date()): AppState {
  const next = refreshWeather(state.world, now);
  return next === state.world ? state : withWorld(state, next);
}

// Visual effect hints consumed by the renderer (kept here so the sky and the HUD never disagree).
export function skyEffects(day: DayState, weather: WeatherType): { overlay: number; particles: WeatherType | null; tint: string } {
  return {
    overlay: day.darkness,
    particles: weather === 'clear' || weather === 'cloudy' ? null : weather,
    tint: day.tint
  };
}

// Ambient energy trickle: one point per 20 minutes, hard-capped, applied only when the clock moved.
export const ENERGY_REGEN_MS = 20 * 60 * 1000;
export function regenEnergy(state: AppState, now = new Date()): AppState {
  const world = state.world;
  if (world.energyAt === undefined) {
    return withWorld(state, { ...world, energyAt: now.getTime() });
  }
  const gained = Math.floor((now.getTime() - world.energyAt) / ENERGY_REGEN_MS);
  if (gained <= 0) return state;
  const energy = Math.min(10, world.resources.energy + gained);
  const energyAt = world.energyAt + gained * ENERGY_REGEN_MS;
  return withWorld(state, { ...world, resources: { ...world.resources, energy }, energyAt });
}
