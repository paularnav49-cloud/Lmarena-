import * as THREE from 'three';
import type { Quality } from './quality';

// Batch 16 section A3: a real ocean. Four layered wave trains displace the surface in the vertex
// shader, the normals are analytic, and the fragment shader adds shallow turquoise water near the
// shore, deep blue-teal further out, golden sun glitter aligned with the fixed sun, sky fresnel and
// shoreline foam. One draw call, no CPU vertex work per frame, no textures to download.

export interface OceanIsland { x: number; z: number; r: number }

export interface OceanOptions {
  quality: Quality;
  islands: OceanIsland[];
  sunDirection: { x: number; y: number; z: number };
  /** Sea level in world units. */
  level: number;
  /** Batch 18: seamless chop normals, sampled twice. */
  normalMap?: THREE.Texture;
  /** Batch 18: seamless noise used for foam shapes and shallow caustics. */
  foamMap?: THREE.Texture;
}

export interface OceanRig {
  mesh: THREE.Mesh;
  update(elapsed: number): void;
  dispose(): void;
}

const SEGMENTS: Record<Quality, number> = { low: 64, medium: 112, high: 160 };
const MAX_ISLANDS = 12;

const vertexShader = /* glsl */ `
  uniform float uTime;
  uniform float uAmplitude;

  varying vec3 vWorld;
  varying vec3 vNormal;
  varying float vCrest;

  // One directional wave train. Returns height and feeds its derivative into the normal.
  float wave(vec2 p, vec2 dir, float wavelength, float speed, float amp, inout vec2 slope) {
    float k = 6.2831853 / wavelength;
    float phase = dot(p, dir) * k + uTime * speed * k;
    slope += dir * (amp * k * cos(phase));
    return sin(phase) * amp;
  }

  void main() {
    vec3 pos = position;
    vec2 p = pos.xz;
    vec2 slope = vec2(0.0);

    float h = 0.0;
    // Batch 21 §4: shorter, taller swells. The old wavelengths were long enough that a phone-sized
    // view of the sea looked like a still pond; these crest and trough within 6-20 m of the player.
    h += wave(p, normalize(vec2(1.0, 0.35)), 34.0, 0.6, 0.26, slope);
    h += wave(p, normalize(vec2(-0.55, 1.0)), 21.0, 0.8, 0.17, slope);
    h += wave(p, normalize(vec2(0.8, -0.9)), 12.0, 1.05, 0.095, slope);
    h += wave(p, normalize(vec2(-1.0, -0.25)), 6.5, 1.4, 0.05, slope);

    pos.y += h * uAmplitude;
    vCrest = h;

    // Analytic normal from the summed slopes, in world space (the plane is rotated flat).
    vNormal = normalize(vec3(-slope.x, 1.0, -slope.y));

    vec4 world = modelMatrix * vec4(pos, 1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const fragmentShader = /* glsl */ `
  precision highp float;

  uniform float uTime;
  uniform vec3 uSunDir;
  uniform vec3 uShallow;
  uniform vec3 uMid;
  uniform vec3 uDeep;
  uniform vec3 uSky;
  uniform vec3 uHorizon;
  uniform vec3 uFoam;
  uniform vec3 uHaze;
  uniform vec3 uSunColor;
  uniform vec3 uIsland[${MAX_ISLANDS}];
  uniform int uIslandCount;
  uniform sampler2D uNormalMap;
  uniform sampler2D uFoamMap;
  uniform float uNormalScale;
  uniform float uFoamStrength;

  varying vec3 vWorld;
  varying vec3 vNormal;
  varying float vCrest;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }

  // Distance from the nearest island edge, in metres. Negative is land.
  float shoreDistance(vec2 p) {
    float best = 1.0e5;
    for (int i = 0; i < ${MAX_ISLANDS}; i++) {
      if (i >= uIslandCount) break;
      vec3 island = uIsland[i];
      best = min(best, length(p - island.xy) - island.z);
    }
    return best;
  }

  void main() {
    vec2 p = vWorld.xz;
    vec3 normal = normalize(vNormal);
    vec3 viewDir = normalize(cameraPosition - vWorld);
    float d = shoreDistance(p);

    // ---- depth colour: turquoise shallows, teal shelf, deep blue open water
    float shallow = 1.0 - smoothstep(0.0, 26.0, d);
    float shelf = 1.0 - smoothstep(18.0, 70.0, d);
    vec3 water = mix(uDeep, uMid, shelf);
    water = mix(water, uShallow, pow(shallow, 1.35));
    // Shallow-water caustics: interference of the two noise samples, fading out before the shelf.
    float caustic = foamA * foamB;
    water += vec3(0.10, 0.14, 0.11) * pow(caustic, 1.6) * (1.0 - smoothstep(0.0, 10.0, d)) * 0.9;

    // ---- Batch 18: two scrolling samples of a seamless chop normal map over the analytic swell.
    // Different scales and opposite drift directions stop the pattern from reading as scrolling cloth.
    vec3 chopA = texture2D(uNormalMap, p * 0.032 + uTime * vec2(0.0185, 0.0112)).xyz * 2.0 - 1.0;
    vec3 chopB = texture2D(uNormalMap, p * 0.086 - uTime * vec2(0.0121, 0.0187)).xyz * 2.0 - 1.0;
    normal = normalize(normal + vec3(chopA.x + chopB.x, 0.0, chopA.y + chopB.y) * uNormalScale);
    // Slow secondary swell keeps the horizon from looking like a still pond.
    float rippleA = sin(p.x * 1.7 + uTime * 1.9) * cos(p.y * 1.3 - uTime * 1.45);
    normal = normalize(normal + vec3(rippleA * 0.05, 0.0, rippleA * 0.03));

    // Foam and caustic noise, two scales, scrolled in different directions.
    float foamA = texture2D(uFoamMap, p * 0.055 + uTime * vec2(0.013, -0.007)).r;
    float foamB = texture2D(uFoamMap, p * 0.155 - uTime * vec2(0.006, 0.017)).r;
    float foamField = foamA * 0.62 + foamB * 0.5;

    // ---- fresnel: more sky at grazing angles, more water colour looking down
    float fresnel = pow(1.0 - clamp(dot(normal, viewDir), 0.0, 1.0), 3.2);
    vec3 skyTint = mix(uHorizon, uSky, clamp(viewDir.y * 1.6, 0.0, 1.0));
    water = mix(water, skyTint, fresnel * 0.30);

    // ---- sun glitter: one golden band aligned with the fixed sun, broken up by noise
    vec3 reflected = reflect(-uSunDir, normal);
    float spec = pow(max(dot(reflected, viewDir), 0.0), mix(90.0, 260.0, foamB));
    float sparkle = 0.55 + 0.45 * hash(floor(p * 2.2) + floor(uTime * 1.6));
    float glint = spec * (0.22 + 0.62 * sparkle);
    water += uSunColor * glint;

    // ---- Batch 18 foam: ragged noise lace at the shoreline, a soft wash just outside it, and
    // whitecaps on the crests. The band width breathes with the noise instead of forming a clean ring.
    float foamBand = 1.0 - smoothstep(0.1, 2.6 + foamB * 2.4, d);
    float foam = smoothstep(0.30, 0.86, foamField + foamBand * 0.40) * foamBand * smoothstep(0.18, 0.52, foamB);
    foam += (1.0 - smoothstep(3.0, 7.5, d)) * 0.22 * smoothstep(0.3, 0.75, foamA);
    // Batch 23 §10: whitecaps break up instead of ringing the crests, and the shoreline lace uses the
    // whole noise range so it has gaps.
    foam += smoothstep(0.42, 0.95, vCrest * 2.6) * 0.34 * smoothstep(0.35, 0.8, foamB) * (0.35 + 0.65 * smoothstep(0.42, 0.72, foamA));
    foam *= uFoamStrength;
    water = mix(water, uFoam, clamp(foam, 0.0, 0.92));

    // ---- atmospheric fade into the warm horizon, independent of the scene fog
    float viewDistance = length(cameraPosition - vWorld);
    float haze = smoothstep(150.0, 340.0, viewDistance);
    // The far sea cools toward a blue-grey air tone instead of dissolving into the warm sky, so there
    // is always a visible waterline between sea and horizon.
    water = mix(water, uHaze, haze * 0.5);

    // Gentle specular sheen on crests, so the waves read even without the sun glint.
    // Batch 22 §3: crest bands carry a little of their own light, so rows of swells read as rows even
    // without the sun glint.
    water += vec3(0.05, 0.075, 0.085) * clamp(vCrest * 2.6, 0.0, 1.0);

    // Manual ACES-style shoulder plus sRGB transfer. ShaderMaterial does not receive the renderer's
    // tone-mapping chunks, so the ocean applies the same look itself and stays consistent.
    vec3 x = max(vec3(0.0), water);
    vec3 mapped = (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14);
    gl_FragColor = vec4(pow(clamp(mapped, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
  }
`;

/**
 * Batch 22 §3: a radial sea that reaches the sky dome.
 *
 * The old plane was 620 m square, so it stopped ~310 m from the player while the dome continued to
 * 600 m — everything past the plane's edge was the dome's pale underside, which is exactly what the
 * player described as "sea and sky merge into off-white". Rings get denser toward the island (so the
 * near waves keep their detail) and the outer ring sits just inside the dome.
 */
function ringOceanGeometry(segments: number, radius: number, rings: number): THREE.BufferGeometry {
  const positions: number[] = [];
  const indices: number[] = [];
  const ringRadii: number[] = [];
  for (let ring = 0; ring <= rings; ring += 1) {
    const t = ring / rings;
    // A small inner radius instead of a collapsed centre point: no degenerate triangles under the island.
    ringRadii.push(0.5 + (radius - 0.5) * Math.pow(t, 2.1));
  }
  for (let ring = 0; ring <= rings; ring += 1) {
    const r = ringRadii[ring];
    for (let segment = 0; segment < segments; segment += 1) {
      const angle = (segment / segments) * Math.PI * 2;
      positions.push(Math.cos(angle) * r, 0, Math.sin(angle) * r);
    }
  }
  for (let ring = 0; ring < rings; ring += 1) {
    for (let segment = 0; segment < segments; segment += 1) {
      const next = (segment + 1) % segments;
      const a = ring * segments + segment;
      const b = ring * segments + next;
      const c = (ring + 1) * segments + segment;
      const d = (ring + 1) * segments + next;
      // Winding must face +Y: the sea is drawn FrontSide, and a reversed ring would vanish.
      indices.push(a, b, c, b, d, c);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export function createOcean(options: OceanOptions): OceanRig {
  const segments = SEGMENTS[options.quality] ?? SEGMENTS.medium;
  const geometry = ringOceanGeometry(segments, 596, options.quality === 'low' ? 48 : options.quality === 'medium' ? 80 : 104);

  const islands = options.islands.slice(0, MAX_ISLANDS);
  const packed = Array.from({ length: MAX_ISLANDS }, (_, index) => {
    const island = islands[index];
    return island ? new THREE.Vector3(island.x, island.z, island.r) : new THREE.Vector3(0, 0, 0);
  });

  const fallbackNormal = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1, THREE.RGBAFormat);
  fallbackNormal.needsUpdate = true;
  const fallbackFoam = new THREE.DataTexture(new Uint8Array([160]), 1, 1, THREE.RedFormat);
  fallbackFoam.needsUpdate = true;
  const material = new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: {
      uTime: { value: 0 },
      uNormalMap: { value: options.normalMap ?? fallbackNormal },
      uFoamMap: { value: options.foamMap ?? fallbackFoam },
      uNormalScale: { value: 0.85 },
      uFoamStrength: { value: 1 },
      uAmplitude: { value: options.quality === 'low' ? 0.85 : 1.3 },
      uSunDir: { value: new THREE.Vector3(options.sunDirection.x, options.sunDirection.y, options.sunDirection.z).normalize() },
      uSunColor: { value: new THREE.Color(0xffd9a0) },
      // Batch 21 §4: a real water ramp — turquoise shallows, teal shelf, deep blue offshore — and a
      // cool haze colour so the horizon never turns into cream.
      uShallow: { value: new THREE.Color(0x49bfc0) },
      uMid: { value: new THREE.Color(0x1a7091) },
      uDeep: { value: new THREE.Color(0x0b3556) },
      uSky: { value: new THREE.Color(0x5b9fd4) },
      uHorizon: { value: new THREE.Color(0xa8c6cf) },
      uHaze: { value: new THREE.Color(0x7fa6b4) },
      uFoam: { value: new THREE.Color(0xeef6f4) },
      uIsland: { value: packed },
      uIslandCount: { value: islands.length }
    },
    side: THREE.FrontSide
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'ocean';
  mesh.position.y = options.level;
  mesh.receiveShadow = false;
  mesh.frustumCulled = false;

  return {
    mesh,
    update(elapsed: number): void {
      material.uniforms.uTime.value = elapsed;
    },
    dispose(): void {
      geometry.dispose();
      material.dispose();
      fallbackNormal.dispose();
      fallbackFoam.dispose();
    }
  };
}
