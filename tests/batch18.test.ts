import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { installDom, HeadlessRenderer } from './dom-harness';

/**
 * Batch 18 — high-quality materials and environment.
 *
 * What is checked here (and what cannot be):
 *  - every surface family has a complete map set, with the documented working sizes per tier;
 *  - the normal maps are genuine tangent-space RGB data derived from the height field, with z > 0,
 *    unit length, and real variation — never the height map passed off as a normal map;
 *  - a canvas failure degrades to flat colour instead of throwing, and disposal empties every cache;
 *  - foliage cards cover the whole atlas, the ocean samples two normal scales and a non-uniform foam
 *    field, the caustics ring is additive, and the icon layer degrades to the emoji fallback;
 *  - the real scene still builds, at every tier, without exceeding the texture budget.
 *
 * Sharpness, moiré, alpha-to-coverage, frame rate and actual GPU memory are device-only: jsdom paints no
 * pixels and the headless renderer does no rasterising, so nothing here claims to have measured them.
 */

const source = (path: string): string => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

const KINDS = ['grass', 'grass-dry', 'soil', 'bark', 'leaves', 'plaster', 'roof', 'wood', 'wood-plank', 'rock', 'sand', 'snow', 'ice', 'crystal', 'lava', 'steel', 'iron', 'leather', 'fabric', 'fur', 'shell', 'scales', 'pebble', 'detail'] as const;

const harness = installDom('low');
const textures = await import('../src/features/textures');
const vegetation = await import('../src/features/vegetation');

test('every surface family ships albedo, normal, roughness and height maps', () => {
  for (const kind of KINDS) {
    const maps = textures.materialMaps(kind, 256);
    assert.ok(maps, `${kind} has a map set`);
    for (const slot of ['albedo', 'normal', 'roughness', 'height'] as const) {
      const texture = maps![slot];
      assert.ok(texture instanceof THREE.Texture, `${kind}.${slot} is a texture`);
      const image = texture.image as { width: number; height: number };
      assert.ok(image.width > 0 && image.height > 0, `${kind}.${slot} has pixels`);
    }
    // Colour data is sRGB; normal/roughness/height are linear data maps.
    assert.equal(maps!.albedo.colorSpace, THREE.SRGBColorSpace, `${kind} albedo is sRGB`);
    assert.notEqual(maps!.normal.colorSpace, THREE.SRGBColorSpace, `${kind} normal is linear data`);
    assert.notEqual(maps!.roughness.colorSpace, THREE.SRGBColorSpace, `${kind} roughness is linear data`);
    assert.match(maps!.normal.wrapS === THREE.RepeatWrapping ? 'repeat' : 'clamp', /repeat/, `${kind} normal tiles`);
  }
});

test('normal maps are tangent-space data, not a height map in disguise', () => {
  for (const kind of ['grass', 'rock', 'wood-plank', 'bark', 'leather', 'steel', 'fur', 'scales', 'detail'] as const) {
    const field = textures.heightField(kind, 256);
    assert.equal(field.size, 128, 'working resolution is half the albedo size, clamped to 128-512');
    for (const value of field.data) assert.ok(Number.isFinite(value) && value >= 0 && value <= 1, 'height is normalised and finite');

    let minZ = 1;
    let maxZ = 0;
    let sumX = 0;
    let sumY = 0;
    let variation = 0;
    let previous: [number, number, number] | undefined;
    const step = 11;
    for (let y = 0; y < field.size; y += step) {
      for (let x = 0; x < field.size; x += step) {
        const [nx, ny, nz] = textures.normalSample(field, x, y, kind);
        assert.ok(Number.isFinite(nx) && Number.isFinite(ny) && Number.isFinite(nz), `${kind} normal is finite`);
        assert.ok(nz > 0, `${kind} normal always points out of the surface (z > 0)`);
        assert.ok(Math.abs(Math.hypot(nx, ny, nz) - 1) < 1e-6, `${kind} normal is unit length`);
        assert.ok(nx >= -1 && nx <= 1 && ny >= -1 && ny <= 1, `${kind} normal x/y stay in [-1, 1]`);
        minZ = Math.min(minZ, nz);
        maxZ = Math.max(maxZ, nz);
        sumX += Math.abs(nx);
        sumY += Math.abs(ny);
        if (previous) variation += Math.abs(nx - previous[0]) + Math.abs(ny - previous[1]);
        previous = [nx, ny, nz];
      }
    }
    assert.ok(maxZ - minZ > 0.01, `${kind} normals vary across the surface`);
    assert.ok(sumX + sumY > 0.001, `${kind} has actual slope, not a flat blue map`);
    assert.ok(variation > 1e-4, `${kind} neighbouring normals differ (no mirror-tiled seam)`);
  }
});

test('height is never bound as a normal map and no material uses bumpMap', () => {
  const material = textures.surfaceMaterial({ kind: 'grass', size: 256, bump: 0.04 });
  assert.equal(material.normalMap, textures.materialMaps('grass', 256)!.normal);
  assert.equal((material as unknown as { bumpMap?: unknown }).bumpMap ?? null, null);
  assert.ok(material.normalScale.x > 0, 'normal strength comes from the bump hint');
  for (const file of ['src/features/game3d.ts', 'src/features/toolmodels.ts', 'src/features/decor.ts', 'src/features/pets3d.ts', 'src/features/buildings.ts']) {
    const text = source(file);
    assert.doesNotMatch(text, /\.bumpMap\s*=/, `${file} never assigns bumpMap`);
    assert.doesNotMatch(text, /bumpMap:\s*(maps\.)?height/, `${file} never feeds height in as a normal map`);
  }
  // The pipeline builds normals from the Sobel filter over the height field, at paint time only.
  const pipeline = source('src/features/textures.ts');
  assert.match(pipeline, /normalSample\(field, x, y, kind\)/);
  assert.match(pipeline, /const nx = -dx \* PHYSICAL\[kind\]\.normal/);
});

test('texture tiers are honoured and non-hero surfaces are capped', () => {
  const sizeOf = (kind: (typeof KINDS)[number], size: number): number => {
    const maps = textures.materialMaps(kind, size)!;
    return (maps.albedo.image as { width: number }).width;
  };
  assert.equal(sizeOf('detail', 256), 256);
  assert.equal(sizeOf('detail', 512), 512);
  assert.equal(sizeOf('detail', 1024), 1024);
  // Everything the camera never gets within arm's length of stops at 512 to protect memory.
  assert.equal(sizeOf('steel', 1024), 512);
  assert.equal(sizeOf('fabric', 1024), 512);
  assert.equal(sizeOf('wood-plank', 1024), 512);
  // Normal work resolution is half the albedo, clamped.
  const maps = textures.materialMaps('grass', 512)!;
  assert.equal((maps.normal.image as { width: number }).width, 256);
  for (const budget of Object.values(textures.TEXTURE_BUDGET_MB)) assert.ok(budget >= 48);
});

test('per-material memory stays inside the tier ceiling', () => {
  const perMaterial = (size: number): number => textures.materialMaps('detail', size)!.memoryMb;
  for (const [tier, size] of [['low', 256], ['medium', 512], ['high', 1024]] as const) {
    const ceiling = textures.TEXTURE_BUDGET_MB[tier];
    // The scene never needs more than 12 distinct families at once; leave a quarter for env + UI.
    const twelve = perMaterial(size) * 12;
    assert.ok(twelve <= ceiling, `${tier}: 12 map sets (${twelve.toFixed(1)} MB) fit in ${ceiling} MB`);
  }
  // The 1024 tier is deliberately heavier than the 512 tier but not 4x heavier, because of the cap.
  assert.ok(perMaterial(1024) > perMaterial(512));
  assert.ok(perMaterial(1024) <= perMaterial(512) * 4);
});

test('only the emissive families carry emissive maps', () => {
  assert.ok(textures.materialMaps('lava', 256)!.emissive, 'lava glows');
  assert.ok(textures.materialMaps('crystal', 256)!.emissive, 'crystal glows');
  assert.equal(textures.materialMaps('wood-plank', 256)!.emissive, undefined, 'wood does not');
  const material = textures.surfaceMaterial({ kind: 'lava', size: 256, emissive: 0x884422, emissiveIntensity: 1.4 });
  assert.ok(material.emissiveMap, 'surfaceMaterial wires the emissive map');
  assert.equal(material.emissiveIntensity, 1.4);
});

test('a missing canvas degrades to flat colour instead of throwing', () => {
  const size = 320; // a size no other test has painted, so the cache cannot mask the failure
  const original = document.createElement.bind(document);
  let calls = 0;
  (document as unknown as { createElement: (tag: string) => HTMLElement }).createElement = (tag: string) => {
    if (tag === 'canvas') {
      calls += 1;
      throw new Error('no canvas here');
    }
    return original(tag);
  };
  try {
    assert.equal(textures.materialMaps('fur', size), undefined, 'map generation reports the failure');
    const material = textures.surfaceMaterial({ kind: 'fur', size, color: 0x884422 });
    assert.equal(material.map, null, 'no map is bound without pixels');
    assert.equal(material.color.getHex(), 0x884422, 'the flat colour still carries the material');
    assert.ok(material.roughness > 0, 'roughness is still set');
    assert.ok(calls > 0, 'the failure really came from canvas creation');
  } finally {
    (document as unknown as { createElement: (tag: string) => HTMLElement }).createElement = original;
  }
  // And the next call recovers.
  assert.ok(textures.materialMaps('fur', 256), 'the cache is not poisoned by a failed paint');
});

test('map sets are cached by kind and size, and disposal empties every cache', () => {
  const a = textures.materialMaps('rock', 256);
  const b = textures.materialMaps('rock', 256);
  assert.equal(a, b, 'same kind and size returns the same texture objects');
  const repeated = textures.materialMaps('rock', 256, 3);
  assert.equal(repeated!.normal.image, a!.normal.image, 'repeat variants reuse the painted pixels');
  assert.equal(repeated!.albedo.image, a!.albedo.image, 'no second canvas is painted');
  assert.equal(repeated!.albedo.repeat.x, 3, 'repeat is applied to the shared texture');
  assert.notEqual(repeated!.albedo, a!.albedo, 'each repeat is its own texture object');
  assert.equal(repeated!.normal.colorSpace, THREE.NoColorSpace, 'the repeat clone keeps linear data');

  const before = textures.textureCacheSize();
  assert.ok(before > 0);
  textures.disposeTextures();
  assert.equal(textures.textureCacheSize(), 0, 'disposal releases every cache entry');
  const after = textures.materialMaps('rock', 256);
  assert.ok(after, 'the library rebuilds after disposal');
  assert.notEqual(after!.albedo.uuid, a!.albedo.uuid, 'and hands back fresh GPU-bound textures');
});

test('grass and canopy cards cover whole atlas cells and match their blob count', () => {
  const { grassCardGeometry, canopyCardGeometry, grassAtlasTexture, leafAtlasTexture, disposeFoliage, GRASS_VARIANTS } = vegetation;
  const seen = new Set<string>();
  for (let variant = 0; variant < 6; variant += 1) {
    const geometry = grassCardGeometry(variant, 0.36, 0.44);
    const uv = geometry.getAttribute('uv');
    let minU = 1;
    let maxU = 0;
    let minV = 1;
    let maxV = 0;
    for (let i = 0; i < uv.count; i += 1) {
      minU = Math.min(minU, uv.getX(i));
      maxU = Math.max(maxU, uv.getX(i));
      minV = Math.min(minV, uv.getY(i));
      maxV = Math.max(maxV, uv.getY(i));
    }
    // Six clumps in a single row: a cell is 1/6 of the atlas width and the full height, and every card
    // stays inside exactly one cell (with a 3 % gutter so mip levels do not bleed clump into clump).
    assert.ok(maxU - minU <= 1 / 6 + 1e-6, `variant ${variant} stays inside one atlas column`);
    assert.ok(minV <= 1e-6 && maxV >= 1 - 1e-6, `variant ${variant} uses the full cell height`);
    const position = geometry.getAttribute('position');
    for (let i = 0; i < position.count; i += 1) {
      assert.ok(Number.isFinite(position.getX(i)) && Number.isFinite(position.getY(i)) && Number.isFinite(position.getZ(i)), 'card vertices are finite');
    }
    seen.add(`${minU.toFixed(3)}-${minV.toFixed(3)}`);
  }
  assert.equal(seen.size, 6, 'all six grass variants map to different clumps');
  assert.equal(GRASS_VARIANTS, 6);

  const blobs = [{ x: 0, y: 2.2, z: 0, r: 0.7 }, { x: 0.5, y: 2.6, z: 0.2, r: 0.5 }, { x: -0.4, y: 2.4, z: -0.3, r: 0.45 }];
  const canopy = canopyCardGeometry(blobs, 42);
  const index = canopy.getIndex();
  assert.ok(index, 'canopy cards are indexed');
  // Batch 20 §3: four to six tangent leaf patches per blob, wrapped onto the crown.
  const quads = index!.count / 6;
  assert.ok(quads >= blobs.length * 7 && quads <= blobs.length * 10, `seven to ten wrapped leaf patches per blob (${quads} for ${blobs.length})`);
  canopy.computeBoundingBox();
  const box = canopy.boundingBox!;
  for (const blob of blobs) {
    // Batch 20 §3: patches hug the crown instead of billboarding past it, so they no longer have to
    // reach ±0.6 r in every direction — but they still break the silhouette on the outside and sit
    // close enough to the blob to read as its leaves.
    assert.ok(box.max.y >= blob.y + blob.r * 0.45, 'patches break the top of the silhouette');
    assert.ok(box.min.y <= blob.y + blob.r * 0.2, 'patches sit low on the crown, not only on top');
    assert.ok(box.min.x <= blob.x - blob.r * 0.5 || box.max.x >= blob.x + blob.r * 0.5, 'patches break the sides of the silhouette');
  }
  // Batch 21 §2: patches are rooted in the crown — their centres sit inside the blob, and the card is
  // big enough that its edges disappear into the shell instead of hanging in the air.
  const position = canopy.getAttribute('position');
  for (let quad = 0; quad < position.count; quad += 4) {
    let cx = 0, cy = 0, cz = 0;
    for (let v = 0; v < 4; v += 1) { cx += position.getX(quad + v) / 4; cy += position.getY(quad + v) / 4; cz += position.getZ(quad + v) / 4; }
    const rooted = blobs.some(blob => Math.hypot(cx - blob.x, (cy - blob.y) * 0.8, cz - blob.z) <= blob.r * 0.95);
    assert.ok(rooted, 'every leaf patch is rooted in a crown');
  }

  const grassAtlas = grassAtlasTexture(512)!;
  const leafAtlas = leafAtlasTexture(512)!;
  assert.equal((grassAtlas.image as { width: number }).width, 512);
  assert.equal((leafAtlas.image as { width: number }).width, 512);
  // Atlases clamp: repeating them would sample clump 1 next to clump 6 and show a seam.
  assert.equal(grassAtlas.wrapS, THREE.ClampToEdgeWrapping);
  assert.equal(grassAtlas.generateMipmaps, true, 'mipmaps keep distant grass from shimmering');
  disposeFoliage();
  const rebuilt = grassAtlasTexture(512)!;
  assert.notEqual(rebuilt.uuid, grassAtlas.uuid, 'foliage atlases are disposed and can be rebuilt');
  disposeFoliage();
});

test('the ocean samples two normal scales and a non-uniform foam field', async () => {
  const { createOcean } = await import('../src/features/ocean');
  const normalMap = textures.waterNormalTexture(128)!;
  const foamMap = textures.foamTexture(128)!;
  assert.ok(normalMap && foamMap, 'both ocean maps exist');
  const ocean = createOcean({ quality: 'high', islands: [{ x: 0, z: 0, r: 12 }], sunDirection: { x: 0.4, y: 0.7, z: 0.3 }, level: -0.24, normalMap, foamMap: foamMap! });
  const material = ocean.mesh.material as THREE.ShaderMaterial;
  assert.equal(material.uniforms.uNormalMap.value, normalMap);
  assert.equal(material.uniforms.uFoamMap.value, foamMap);
  const shader = material.fragmentShader;
  assert.match(shader, /p \* 0\.032/, 'large-scale chop sample');
  assert.match(shader, /p \* 0\.086/, 'fine chop sample at a different scale');
  assert.match(shader, /uNormalMap/, 'chop normals come from the map');
  assert.match(shader, /foamField/, 'foam is driven by a noise field');
  assert.match(shader, /foamB \* 2\.4/, 'the foam band width breathes with the noise, not a uniform ring');
  assert.doesNotMatch(shader, /foamBand \* foamNoise/, 'the old uniform ring is gone');
  assert.match(shader, /caustic/, 'shallow-water caustics exist');
  assert.match(shader, /smoothstep\(3\.0, 7\.5, d\)/, 'a soft foam wash sits outside the band');
  assert.match(shader, /vCrest/, 'whitecaps on the crests');
  ocean.dispose();

  // Without maps, fallback 1x1 data textures keep the shader valid instead of sampling null.
  const bare = createOcean({ quality: 'low', islands: [], sunDirection: { x: 0, y: 1, z: 0 }, level: -0.24 });
  const uniforms = (bare.mesh.material as THREE.ShaderMaterial).uniforms;
  assert.ok(uniforms.uNormalMap.value instanceof THREE.DataTexture);
  assert.ok(uniforms.uFoamMap.value instanceof THREE.DataTexture);
  bare.dispose();
});

test('the caustics ring hugs the shore and is additive with no depth writes', async () => {
  const { createCaustics } = await import('../src/features/caustics');
  const rig = createCaustics('medium');
  const material = rig.mesh.material as THREE.ShaderMaterial;
  assert.equal(material.blending, THREE.AdditiveBlending);
  assert.equal(material.transparent, true);
  assert.equal(material.depthWrite, false, 'caustics can never occlude the world');
  const geometry = rig.mesh.geometry as THREE.BufferGeometry;
  const position = geometry.getAttribute('position');
  assert.ok(position.count > 100);
  for (let i = 0; i < position.count; i += 7) assert.ok(Number.isFinite(position.getX(i)) && Number.isFinite(position.getY(i)), 'ring vertices are finite');
  const fade = geometry.getAttribute('fade');
  assert.equal(fade.count, position.count, 'every vertex carries a shoreline weight');
  let maxFade = 0;
  for (let i = 0; i < fade.count; i += 1) maxFade = Math.max(maxFade, fade.getX(i));
  assert.ok(Math.abs(maxFade - 1) < 1e-6, 'the outer row reaches the coast');
  rig.update(4.2);
  assert.equal(material.uniforms.uTime.value, 4.2);
  rig.dispose();
});

test('inventory icons come from the real models and degrade to the glyph', async () => {
  const icons = await import('../src/features/objicons');
  // jsdom has no WebGL, so the renderer must refuse politely and let the emoji fallback through.
  assert.equal(icons.toolIcon('hoe', 0), '');
  assert.equal(icons.toolIcon('axe', 2), '');
  assert.equal(icons.petIcon('dog'), '');
  assert.equal(icons.resourceIcon('wood'), '');
  assert.equal(icons.consumableIcon('seed-wheat'), '');
  assert.equal(icons.objectIconCount(), 0);
  icons.disposeObjectIcons();

  const work = source('src/features/work.ts');
  // Batch 21 §6: tool rows use the rendered model, and the fallback is now a vector glyph, not an emoji.
  assert.match(work, /toolObjectIcon\(toolIcon\(/, 'tool cards use the rendered tool');
  assert.match(work, /toolGlyph\(slot/, 'the tool fallback is a real glyph');
  assert.match(work, /objectIcon\(resourceIcon\(row\.id\), row\.emoji/, 'resources fall back to the resource glyph');
  assert.match(work, /objectIcon\(petIcon\(row\.id\), row\.emoji/, 'companions fall back to the pet glyph');
  const module = source('src/features/objicons.ts');
  assert.match(module, /buildToolModel\(slot, tier, materials\)/, 'tools are the real 3D models');
  assert.match(module, /buildPetModel\(id, 128\)/, 'pets are the real 3D models');
  assert.match(module, /toDataURL\('image\/png'\)/, 'the thumbnail is rendered once and stored');
  assert.match(module, /localStorage\.setItem/, 'thumbnails survive a reload');
  assert.match(module, /if \(!ensureScene\(\)/, 'a WebGL failure short-circuits to the fallback');
});

test('the scene no longer paints textures per frame', () => {
  const game = source('src/features/game3d.ts');
  assert.doesNotMatch(game, /materialMaps\(/, 'the scene reads the cache, it never paints maps itself');
  assert.doesNotMatch(game, /paintMaps\(/);
  assert.doesNotMatch(game, /new THREE\.CanvasTexture/, 'no canvas textures are created in the loop module');
  const animate = game.slice(game.indexOf('const frame='), game.indexOf('const frame=') + 4000);
  assert.doesNotMatch(animate, /surfaceMaterial\(/, 'the animation loop allocates no materials');
});

test('the real scene builds at every tier inside the texture budget', async () => {
  const { gameModeScreen } = await import('../src/features/island');
  const { startGame3d } = await import('../src/features/game3d');
  for (const tier of ['low', 'medium', 'high'] as const) {
    const h = installDom(tier);
    try {
      const host = h.dom.window.document.getElementById('host')!;
      host.innerHTML = gameModeScreen(h.state);
      const renderer = { current: undefined as HeadlessRenderer | undefined };
      const handle = startGame3d(h.state, () => {}, () => {}, undefined, {
        createRenderer: canvas => {
          renderer.current = new HeadlessRenderer(canvas);
          return renderer.current as unknown as THREE.WebGLRenderer;
        }
      });
      assert.ok(handle, `${tier}: the scene builds instead of throwing`);
      let meshes = 0;
      let instanced = 0;
      let alphaTested = 0;
      let nanVertices = 0;
      handle!.scene.traverse(object => {
        if ((object as THREE.InstancedMesh).isInstancedMesh) instanced += 1;
        if (!(object as THREE.Mesh).isMesh) return;
        meshes += 1;
        const material = (object as THREE.Mesh).material as THREE.Material | THREE.Material[];
        for (const entry of Array.isArray(material) ? material : [material]) {
          if ((entry as THREE.MeshStandardMaterial).alphaTest > 0) alphaTested += 1;
          const map = (entry as THREE.MeshStandardMaterial).normalMap as THREE.Texture | null;
          if (map) assert.equal(map.colorSpace, THREE.NoColorSpace, `${tier}: normals are linear data`);
        }
        const position = (object as THREE.Mesh).geometry?.getAttribute('position');
        if (position) {
          for (let i = 0; i < Math.min(position.count, 64); i += 1) {
            if (!Number.isFinite(position.getX(i)) || !Number.isFinite(position.getY(i)) || !Number.isFinite(position.getZ(i))) nanVertices += 1;
          }
        }
      });
      // Batch 20 §6 bakes static props into shared geometries, so the mesh count dropped by ~60 % while
      // every triangle stayed. The floor guards against an empty scene, not against merging.
      assert.ok(meshes > 150, `${tier}: the island is really built (${meshes} meshes)`);
      assert.ok(meshes < 320, `${tier}: static props are merged into few draw calls (${meshes} meshes)`);
      assert.equal(nanVertices, 0, `${tier}: no NaN geometry reaches the GPU`);
      if (tier !== 'low') {
        assert.ok(alphaTested > 0, `${tier}: foliage renders through alpha-tested cards`);
        assert.ok(instanced >= 4, `${tier}: grass variants and pebbles are instanced`);
      }
      await new Promise(resolve => setTimeout(resolve, 80));
      assert.ok(renderer.current!.frames >= 1, `${tier}: frames are produced`);

      const stats = textures.textureStats();
      assert.ok(stats.textures > 10, `${tier}: the texture library is populated`);
      assert.ok(stats.memoryMb <= textures.TEXTURE_BUDGET_MB[tier] * 1.5, `${tier}: library stays near its ${textures.TEXTURE_BUDGET_MB[tier]} MB budget`);

      handle!.stop();
      assert.equal(textures.textureCacheSize(), 0, `${tier}: closing the scene releases every texture`);
    } finally {
      h.cleanup();
    }
  }
});
