import * as THREE from 'three';
import type { Quality, QualityProfile } from './quality';

// Batch 13 section 4: the world is permanently in daylight. Nothing in this module accepts a clock,
// a date or a weather value, and no other module in the game may drive the sun.

/** Fixed sun direction (normalised, world space). Never animated. */
export const SUN_DIRECTION = { x: -0.46, y: 0.78, z: 0.43 };
export const SUN_DISTANCE = 60;
export const SUN_COLOR = 0xfff2dd;
export const SUN_INTENSITY = 2.9;
export const SKY_COLOR = 0x8ec8ef;
export const HORIZON_COLOR = 0xd7ecf8;
export const HEMI_SKY = 0xbfe3ff;
export const HEMI_GROUND = 0x55663f;
export const HEMI_INTENSITY = 1.05;
export const AMBIENT_COLOR = 0xffffff;
export const AMBIENT_INTENSITY = 0.12;
export const EXPOSURE = 1.02;
export const FOG_COLOR = 0xb7d9ec;
export const FOG_NEAR = 70;
export const FOG_FAR = 280;

/** Sky tint per island theme: still daylight, still one sun, only the air colour shifts. */
export const THEME_SKY: Record<string, number> = {
  green: 0x8ec8ef,
  forest: 0x8ec4e8,
  desert: 0x9ed2f2,
  snow: 0xa9d6f0,
  volcanic: 0x93bede,
  crystal: 0x9fc7ee,
  blue: 0x8ec8ef,
  orange: 0x9ed2f2,
  white: 0xa9d6f0,
  red: 0x93bede,
  purple: 0x9fc7ee
};

export interface DayLight {
  sun: THREE.DirectionalLight;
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

  const hemi = new THREE.HemisphereLight(HEMI_SKY, HEMI_GROUND, HEMI_INTENSITY);
  const ambient = new THREE.AmbientLight(AMBIENT_COLOR, AMBIENT_INTENSITY);

  return {
    sun,
    hemi,
    ambient,
    dispose() {
      sun.dispose();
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
  const top = new THREE.Color(0x2f7fd0);
  const horizon = new THREE.Color(HORIZON_COLOR);
  const ground = new THREE.Color(0x5a6b48);
  for (let i = 0; i < position.count; i += 1) {
    const y = position.getY(i) / 12;
    const color = y >= 0
      ? horizon.clone().lerp(top, Math.pow(y, 0.55))
      : horizon.clone().lerp(ground, Math.min(1, Math.pow(-y, 0.5)));
    colors.push(color.r, color.g, color.b);
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const sky = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide }));
  scene.add(sky);

  const sun = new THREE.Mesh(
    new THREE.SphereGeometry(1.1, 16, 12),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(14, 12.5, 10.5) })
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
