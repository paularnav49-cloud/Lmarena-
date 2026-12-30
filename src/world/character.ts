// Batch 12 · Section 6: blue stickman character model and animation states.
// The character is a small, readable primitive rig: feet, legs, torso, arms and head, all derived from
// one animation state so the renderer never keeps its own copy of the pose.
import { PLAYER_HEIGHT } from './layout';

export type CharacterState = 'idle' | 'walk' | 'run' | 'interact' | 'travel';

export const CHARACTER = {
  height: PLAYER_HEIGHT,
  headRadius: 0.24,
  torsoHeight: 0.72,
  legLength: 0.62,
  armLength: 0.55,
  color: '#3D7FE0',
  accent: '#9CC6FF',
  outline: '#264A87'
} as const;

export function characterState(speed: number, interacting = false, travelling = false): CharacterState {
  if (travelling) return 'travel';
  if (interacting) return 'interact';
  if (speed > 4.2) return 'run';
  if (speed > 0.05) return 'walk';
  return 'idle';
}

// Deterministic pose for a given time; no per-frame random values so the animation never jitters.
export function characterPose(state: CharacterState, elapsedMs: number): {
  armSwing: number; legSwing: number; bob: number; lean: number;
} {
  const t = Number.isFinite(elapsedMs) ? elapsedMs / 1000 : 0;
  const cadence = state === 'run' ? 9.5 : state === 'walk' ? 6.2 : state === 'interact' ? 3.1 : 1.7;
  const swing = Math.sin(t * cadence);
  switch (state) {
    case 'walk': return { armSwing: swing * 24, legSwing: swing * 26, bob: Math.abs(swing) * 0.05, lean: 4 };
    case 'run': return { armSwing: swing * 38, legSwing: swing * 42, bob: Math.abs(swing) * 0.09, lean: 12 };
    case 'interact': return { armSwing: 18 + Math.abs(swing) * 22, legSwing: 0, bob: Math.abs(swing) * 0.02, lean: -6 };
    case 'travel': return { armSwing: 8, legSwing: 6, bob: Math.sin(t * 4) * 0.12, lean: 0 };
    default: return { armSwing: 0, legSwing: 0, bob: Math.sin(t * 1.7) * 0.015, lean: 0 };
  }
}

// ---------------------------------------------------------------------------------------------------
// Renderer primitives. Everything is expressed in world units and then projected, so decorating,
// scaling and animation cannot drift apart.
// ---------------------------------------------------------------------------------------------------

function stick(x: number, y: number, rotationDeg: number, length: number, width: number, color: string, cap = true): string {
  const rad = (rotationDeg * Math.PI) / 180;
  return `<line x1="${x.toFixed(2)}" y1="${y.toFixed(2)}" x2="${(x + Math.sin(rad) * length).toFixed(2)}" y2="${(y + Math.cos(rad) * length).toFixed(2)}" stroke="${color}" stroke-width="${width}" stroke-linecap="${cap ? 'round' : 'butt'}"/>`;
}

export interface CharacterRenderOptions {
  x: number;          // projected screen x
  y: number;          // projected screen y (feet)
  scale: number;      // pixels per world unit
  facing: number;     // degrees
  state: CharacterState;
  elapsedMs: number;
  speed?: number;
  name?: string;
  highlight?: boolean;
}

export function characterMarkup(options: CharacterRenderOptions): string {
  const { x, y, scale, state, elapsedMs } = options;
  const pose = characterPose(state, elapsedMs);
  const facingRad = ((options.facing ?? 0) * Math.PI) / 180;
  const stride = Math.sin(facingRad) * pose.legSwing;
  const armPhase = Math.cos(facingRad) * pose.armSwing;
  const unit = scale * CHARACTER.height;
  const legLen = unit * 0.34;
  const torsoLen = unit * 0.4;
  const armLen = unit * 0.3;
  const headR = unit * 0.135;
  const hipY = y - legLen;
  const shoulderY = hipY - torsoLen;
  const headY = shoulderY - headR * 0.9 - pose.bob * unit;
  const shadow = `<ellipse cx="${x.toFixed(2)}" cy="${(y + 1).toFixed(2)}" rx="${(unit * 0.24).toFixed(2)}" ry="${(unit * 0.075).toFixed(2)}" fill="#1C3327" opacity="0.18"/>`;
  // Angles are measured from straight down, so the legs hang from the hips and the torso rises to the shoulders.
  const legs = `${stick(x, hipY, pose.legSwing * 0.5 + stride * 0.5, legLen, unit * 0.055, CHARACTER.outline)}${stick(x, hipY, -pose.legSwing * 0.5 - stride * 0.5, legLen, unit * 0.055, CHARACTER.outline)}`;
  const arms = `${stick(x, shoulderY, -armPhase * 0.6 - pose.lean * 0.4, armLen, unit * 0.05, CHARACTER.outline)}${stick(x, shoulderY, armPhase * 0.6 + pose.lean * 0.4, armLen, unit * 0.05, CHARACTER.outline)}`;
  const torso = stick(x, hipY, 180 - pose.lean * 0.25, torsoLen, unit * 0.09, CHARACTER.color, false);
  const head = `<circle cx="${x.toFixed(2)}" cy="${headY.toFixed(2)}" r="${headR.toFixed(2)}" fill="${CHARACTER.color}" stroke="${CHARACTER.outline}" stroke-width="${(unit * 0.018).toFixed(2)}"/><circle cx="${(x + Math.sin(facingRad) * headR * 0.4).toFixed(2)}" cy="${headY.toFixed(2)}" r="${(headR * 0.18).toFixed(2)}" fill="${CHARACTER.accent}"/>`;
  const marker = options.highlight ? `<circle cx="${x.toFixed(2)}" cy="${(y - unit * 0.5).toFixed(2)}" r="${(unit * 0.62).toFixed(2)}" fill="none" stroke="${CHARACTER.accent}" stroke-width="2" stroke-dasharray="6 5" opacity="0.85"/>` : '';
  return `<g class="world-character" data-state="${state}" data-facing="${Math.round(options.facing)}" aria-label="${options.name ?? 'Your character'}">${shadow}${marker}${legs}${arms}${torso}${head}</g>`;
}

// Small helper for the HUD: the state shown to the player, not the internal enum name.
export function characterLabel(state: CharacterState): string {
  return state === 'idle' ? 'Standing' : state === 'walk' ? 'Walking' : state === 'run' ? 'Running' : state === 'interact' ? 'Interacting' : 'Travelling';
}
