import * as THREE from 'three';
import type { Quality } from './quality';
import { COAST_RADIUS, WALK_RADIUS, terrainHeight } from '../data/worldmap';
import { foamTexture } from './textures';

/**
 * Batch 18 §6: shallow-water caustics.
 *
 * A thin ring of geometry follows the real terrain from a few metres inland to just past the coast.
 * Two scrolled samples of the shared foam noise interfere to make the dancing cell pattern, which is
 * additive and depth-write-free, so it costs one draw call and cannot occlude anything. The ring fades
 * out inland and under the swell so it never looks like a decal stuck to the beach.
 */

const SEGMENTS: Record<Quality, number> = { low: 64, medium: 96, high: 128 };
const ROWS = 5;

export interface CausticsRig {
  mesh: THREE.Mesh;
  update(elapsed: number): void;
  dispose(): void;
}

const vertexShader = /* glsl */ `
  attribute float fade;

  varying vec2 vWorld;
  varying float vFade;

  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xz;
    vFade = fade;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const fragmentShader = /* glsl */ `
  precision highp float;

  uniform float uTime;
  uniform sampler2D uMap;
  uniform float uStrength;

  varying vec2 vWorld;
  varying float vFade;

  void main() {
    vec2 p = vWorld * 0.14;
    float a = texture2D(uMap, p + vec2(uTime * 0.031, uTime * 0.019)).r;
    float b = texture2D(uMap, p * 1.7 - vec2(uTime * 0.023, uTime * 0.035)).r;
    float cells = pow(clamp(a * b * 1.9, 0.0, 1.0), 2.2);
    float edge = smoothstep(0.0, 0.4, vFade) * (1.0 - smoothstep(0.9, 1.05, vFade));
    vec3 tint = vec3(0.55, 0.78, 0.62);
    gl_FragColor = vec4(tint * cells * uStrength * edge, cells * edge);
  }
`;

export function createCaustics(quality: Quality): CausticsRig {
  const segments = SEGMENTS[quality] ?? SEGMENTS.medium;
  const inner = Math.max(1, WALK_RADIUS - 4.5);
  const outer = COAST_RADIUS + 0.4;
  const positions: number[] = [];
  const fade: number[] = [];
  const indices: number[] = [];

  for (let row = 0; row <= ROWS; row += 1) {
    const t = row / ROWS;
    const radius = inner + (outer - inner) * t;
    for (let index = 0; index < segments; index += 1) {
      const angle = (index / segments) * Math.PI * 2;
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      const y = terrainHeight(radius, angle) + 0.05;
      positions.push(x, y, z);
      fade.push(t);
    }
  }
  for (let row = 0; row < ROWS; row += 1) {
    for (let index = 0; index < segments; index += 1) {
      const a = row * segments + index;
      const b = row * segments + ((index + 1) % segments);
      const c = (row + 1) * segments + index;
      const d = (row + 1) * segments + ((index + 1) % segments);
      indices.push(a, b, c, b, d, c);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('fade', new THREE.BufferAttribute(new Float32Array(fade), 1));
  geometry.setIndex(indices);
  geometry.computeBoundingSphere();

  const map = foamTexture(quality === 'low' ? 128 : 256);
  const material = new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: {
      uTime: { value: 0 },
      uMap: { value: map ?? null },
      uStrength: { value: 0.5 }
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'shore-caustics';
  mesh.frustumCulled = true;
  mesh.renderOrder = 2;

  return {
    mesh,
    update(elapsed: number): void {
      material.uniforms.uTime.value = elapsed;
    },
    dispose(): void {
      geometry.dispose();
      material.dispose();
    }
  };
}
