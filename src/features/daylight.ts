import * as THREE from 'three';
import { LIGHTING, THEMES } from './artDirection';
import type { Quality, QualityProfile } from './quality';

// Batch 13 section 4: the world is permanently in daylight. Nothing in this module accepts a clock,
// a date or a weather value, and no other module in the game may drive the sun.

/**
 * Batch 14: fixed golden-hour sun. A low angle (about 24 degrees above the horizon) gives long,
 * soft shadows and warm side lighting. Nothing in the game can move it: there is no clock input.
 */
export const SUN_DIRECTION = { ...LIGHTING.sunDirection };
export const SUN_DISTANCE = 70;
export const SUN_COLOR = LIGHTING.sunColour;
export const SUN_INTENSITY = LIGHTING.sunIntensity;
/** Warm counter-light used for rim highlights on foliage and the character (no shadows, cheap). */
export const RIM_COLOR = 0xffe6bd;
export const RIM_INTENSITY = 0.55;
export const RIM_DIRECTION = { x: 0.58, y: 0.34, z: -0.74 };
export const SKY_COLOR = 0x93c9ee;
export const HORIZON_COLOR = 0xf6e3c4;
export const HEMI_SKY = LIGHTING.hemiSky;
export const HEMI_GROUND = LIGHTING.hemiGround;
export const HEMI_INTENSITY = LIGHTING.hemiIntensity;
export const AMBIENT_COLOR = LIGHTING.ambientColour;
export const AMBIENT_INTENSITY = LIGHTING.ambientIntensity;
export const EXPOSURE = LIGHTING.exposure;
// Batch 21 §4: a cool, thin haze instead of warm cream, so the sea and the sky stay distinct.
export const FOG_COLOR = 0xc6d9dd;
export const FOG_NEAR = LIGHTING.fogNear;
export const FOG_FAR = LIGHTING.fogFar;

/** Sky tint per island theme: still daylight, still one sun, only the air colour shifts. */
export const THEME_SKY: Record<string, number> = Object.fromEntries(
  Object.entries(THEMES).map(([id, recipe]) => [id, recipe.sky])
);

export interface DayLight {
  sun: THREE.DirectionalLight;
  rim: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  ambient: THREE.AmbientLight;
  dispose(): void;
}

/** Fixed daytime lighting rig shared by every island. */
export function createDaylight(quality: QualityProfile): DayLight {
  const sun = new THREE.DirectionalLight(SUN_COLOR, SUN_INTENSITY);
  sun.position.set(SUN_DIRECTION.x * SUN_DISTANCE, SUN_DIRECTION.y * SUN_DISTANCE, SUN_DIRECTION.z * SUN_DISTANCE);
  sun.target.position.set(0, 0, 0);
  sun.castShadow = true;
  sun.shadow.mapSize.set(quality.shadowMapSize, quality.shadowMapSize);
  sun.shadow.radius = quality.shadowRadius;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.02;
  const size = quality.shadowMapSize >= 2048 ? 24 : quality.shadowMapSize >= 1024 ? 20 : 16;
  sun.shadow.camera.left = -size;
  sun.shadow.camera.right = size;
  sun.shadow.camera.top = size;
  sun.shadow.camera.bottom = -size;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 140;
  sun.shadow.camera.updateProjectionMatrix();

  // Warm rim light from the opposite side: golden edges on leaves, hairless head and shoulders,
  // without a second shadow map.
  const rim = new THREE.DirectionalLight(RIM_COLOR, RIM_INTENSITY);
  rim.position.set(RIM_DIRECTION.x * 40, RIM_DIRECTION.y * 40, RIM_DIRECTION.z * 40);
  rim.castShadow = false;

  const hemi = new THREE.HemisphereLight(HEMI_SKY, HEMI_GROUND, HEMI_INTENSITY);
  const ambient = new THREE.AmbientLight(AMBIENT_COLOR, AMBIENT_INTENSITY);

  return {
    sun,
    rim,
    hemi,
    ambient,
    dispose() {
      sun.dispose();
      rim.dispose();
      hemi.dispose();
      ambient.dispose();
    }
  };
}

export function skyColorFor(theme: string): THREE.Color {
  return new THREE.Color(THEME_SKY[theme] ?? SKY_COLOR);
}

/**
 * A procedural sky used for image based lighting only. There is no HDR file to download: the
 * gradient plus a sun disc gives metals, water and crystal a believable environment reflection and
 * lets the tone mapper roll highlights off instead of clipping them.
 */
export function createSkyEnvironmentScene(): THREE.Scene {
  const scene = new THREE.Scene();
  const geometry = new THREE.SphereGeometry(12, 32, 24);
  const colors: number[] = [];
  const position = geometry.attributes.position;
  const top = new THREE.Color(0x3f8ed6);
  const horizon = new THREE.Color(HORIZON_COLOR);
  const ground = new THREE.Color(0x6d6547);
  const golden = new THREE.Color(0xffe0b0);
  for (let i = 0; i < position.count; i += 1) {
    const y = position.getY(i) / 12;
    const color = y >= 0
      ? horizon.clone().lerp(top, Math.pow(y, 0.5)).lerp(golden, Math.max(0, 0.28 - y * 0.9))
      : horizon.clone().lerp(ground, Math.min(1, Math.pow(-y, 0.5)));
    colors.push(color.r, color.g, color.b);
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const sky = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide }));
  scene.add(sky);

  const sun = new THREE.Mesh(
    new THREE.SphereGeometry(1.1, 16, 12),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(13, 10.4, 7.6) })
  );
  sun.position.set(SUN_DIRECTION.x * 9, SUN_DIRECTION.y * 9, SUN_DIRECTION.z * 9);
  scene.add(sun);
  return scene;
}

export interface Environment {
  texture: THREE.Texture;
  dispose(): void;
}

/** Generate the PMREM environment once per session (high and medium quality only). */
export function createEnvironment(renderer: THREE.WebGLRenderer, scene: THREE.Scene, quality: QualityProfile): Environment | undefined {
  if (!quality.environment) return undefined;
  const source = createSkyEnvironmentScene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const target = pmrem.fromScene(source, 0.03);
  scene.environment = target.texture;
  pmrem.dispose();
  source.traverse(object => {
    if (object instanceof THREE.Mesh) {
      object.geometry.dispose();
      const material = object.material;
      if (Array.isArray(material)) material.forEach(entry => entry.dispose());
      else material.dispose();
    }
  });
  return {
    texture: target.texture,
    dispose() {
      target.dispose();
      scene.environment = null;
    }
  };
}

/** Tone mapping and exposure shared by every quality level. */
export function configureRenderer(renderer: THREE.WebGLRenderer, quality: QualityProfile): void {
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = EXPOSURE;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = true;
  void quality;
}

export function isDaylightQualityIndependent(_: Quality): true {
  return true;
}
