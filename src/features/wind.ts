import * as THREE from 'three';

// Batch 14 section 6: a single wind clock drives vertex-level sway for foliage, grass and bushes.
// This is visual animation only - no weather, no simulation of any kind, and it costs one uniform
// update per frame regardless of how many blades are on screen.

/** Shared time uniform: one write per frame, read by every wind-patched material. */
export const windClock = { value: 0 };

export function tickWind(elapsedSeconds: number): void {
  // A paused or throttled tab can hand us NaN/Infinity; the last good time is kept instead.
  if (!Number.isFinite(elapsedSeconds)) return;
  windClock.value = elapsedSeconds;
}

const WIND_UNIFORMS = `
uniform float uWindTime;
uniform float uWindStrength;
uniform float uWindBase;
uniform float uWindSpeed;
`;

const WIND_SWAY = `
  float windPhase = modelMatrix[3][0] * 0.42 + modelMatrix[3][2] * 0.31;
  // Batch 15 §14: the sway mask is clamped so no canopy can travel further than 2x a trunk radius
  // (0.05 m/m x 1.6 m = 0.08 m, under the 0.18 m limit for the thinnest trunk) and can never detach.
  float windMask = clamp(transformed.y - uWindBase, 0.0, 1.6);
  float windWave = sin(uWindTime * uWindSpeed + windPhase) * 0.6
                 + sin(uWindTime * uWindSpeed * 1.7 + windPhase * 1.9) * 0.4;
  transformed.x += windWave * windMask * uWindStrength;
  transformed.z += windWave * windMask * uWindStrength * 0.55;
`;

export interface WindOptions {
  /** How far the tips travel in metres at full amplitude. Keep this small. */
  strength?: number;
  /** Height (local) below which the mesh stays anchored, so trunks and roots never drift. */
  base?: number;
  speed?: number;
}

/**
 * Patches a standard/physical material so its vertices sway. Works for both regular meshes and
 * InstancedMesh, because `instanceMatrix` is applied after `begin_vertex` by three.js.
 */
export function applyWind(material: THREE.Material, options: WindOptions = {}): THREE.Material {
  if (material.userData?.wind) return material;
  const strength = options.strength ?? 0.06;
  const base = options.base ?? 0;
  const speed = options.speed ?? 1.1;
  material.userData = { ...material.userData, wind: { strength, base, speed } };
  const previous = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    if (typeof previous === 'function') previous.call(material, shader, renderer);
    shader.uniforms.uWindTime = windClock;
    shader.uniforms.uWindStrength = { value: strength };
    shader.uniforms.uWindBase = { value: base };
    shader.uniforms.uWindSpeed = { value: speed };
    shader.vertexShader = WIND_UNIFORMS + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>${WIND_SWAY}`);
  };
  material.customProgramCacheKey = () => `wind-${strength}-${base}-${speed}`;
  return material;
}

/** Convenience presets that keep the whole island consistent. */
export const WIND_PRESETS = {
  grass: { strength: 0.055, base: 0.0, speed: 1.35 },
  leaf: { strength: 0.05, base: 0.35, speed: 0.85 },
  bush: { strength: 0.035, base: 0.15, speed: 0.95 }
} as const;
