#!/usr/bin/env node
/**
 * Prints a scene-graph measurement table for the current source, one row per quality tier.
 *
 * `npm run measure:scene`  →  low / medium / high.
 *
 * What these numbers are: object counts, unique materials, unique textures and their sizes, the raw
 * texture budget (RGBA + mipmaps, including the PMREM environment map), and triangles, read from the
 * real scene that `startGame3d` builds in jsdom with a renderer that never touches WebGL.
 *
 * What they are not: draw calls, frame rate or GPU memory. Those need a device and a real GL driver, so
 * this script deliberately reports none of them. Instanced meshes are counted separately so the atlas
 * work can be judged without pretending a draw-call saving.
 */

import { installDom, HeadlessRenderer } from '../tests/dom-harness.ts';

const results = [];
for (const tier of ['low', 'medium', 'high']) {
  const harness = installDom(tier);
  try {
    const { gameModeScreen } = await import('../src/features/island.ts');
    const { startGame3d } = await import('../src/features/game3d.ts');
    const host = harness.dom.window.document.getElementById('host');
    host.innerHTML = gameModeScreen(harness.state);
    let renderer;
    const handle = startGame3d(harness.state, () => {}, () => {}, undefined, {
      createRenderer: canvas => {
        renderer = new HeadlessRenderer(canvas);
        return renderer;
      }
    });
    if (!handle) throw new Error(`${tier}: the scene failed to start`);

    const materials = new Set();
    const textures = new Set();
    let meshes = 0;
    let instanced = 0;
    let alphaTested = 0;
    let shadowCasters = 0;
    let triangles = 0;
    handle.scene.traverse(object => {
      if (object.isInstancedMesh) instanced += 1;
      if (!object.isMesh) return;
      meshes += 1;
      if (object.castShadow) shadowCasters += 1;
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
        if (!material) continue;
        materials.add(material);
        if (material.alphaTest > 0) alphaTested += 1;
        for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap']) if (material[key]) textures.add(material[key]);
      }
      const geometry = object.geometry;
      const count = object.count || 1;
      if (geometry?.index) triangles += (geometry.index.count / 3) * count;
      else if (geometry?.attributes?.position) triangles += (geometry.attributes.position.count / 3) * count;
    });

    const bySize = new Map();
    for (const texture of textures) {
      const size = texture.image?.width ?? 0;
      bySize.set(size, (bySize.get(size) ?? 0) + 1);
    }
    let bytes = 0;
    for (const [size, count] of bySize) bytes += size * size * 4 * 1.34 * count;

    const { textureStats } = await import('../src/features/textures.ts');
    const library = textureStats();
    results.push({
      tier,
      libraryMb: library.memoryMb,
      libraryTextures: library.textures,
      meshes,
      instancedMeshes: instanced,
      alphaTestedMaterials: alphaTested,
      shadowCasters,
      uniqueMaterials: materials.size,
      uniqueTextures: textures.size,
      textureSizes: Object.fromEntries([...bySize.entries()].sort((a, b) => b[0] - a[0])),
      textureMbRaw: +(bytes / 1048576).toFixed(1),
      triangles: Math.round(triangles)
    });
    handle.stop();
  } finally {
    harness.cleanup();
  }
}
console.table(results);
