import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import {
  TEXTURE_SIZE, disposeTextures, mulberry32, surfaceMaterial, texture, textureCacheSize, textureSeeds
} from '../src/features/textures';
import { grassTuftGeometry, irregularRockGeometry, canopyOffsets } from '../src/features/vegetation';
import { profileFor } from '../src/features/quality';

const source = (path: string): string => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

/* ---------------------------------------------------------- section 5: procedural, bundled only */

test('every texture is generated on a canvas from a deterministic seed, never fetched', () => {
  const text = source('src/features/textures.ts');
  assert.match(text, /document\.createElement\('canvas'\)/);
  assert.match(text, /new THREE\.CanvasTexture/);
  assert.doesNotMatch(text, /fetch\(|https?:\/\/|XMLHttpRequest|import\(/, 'no network access at all');
  assert.ok(textureCacheSize() >= 0);

  const seeds = textureSeeds();
  const kinds = Object.keys(seeds);
  for (const kind of ['grass', 'soil', 'furrow', 'bark', 'leaves', 'rock', 'wood', 'roof', 'plaster', 'sand', 'snow', 'ice', 'crystal', 'lava', 'grain']) {
    assert.ok(kinds.includes(kind), `${kind} texture kind exists`);
  }
  // Deterministic: the same seed produces the same number stream.
  const a = mulberry32(seeds.grass);
  const b = mulberry32(seeds.grass);
  for (let i = 0; i < 20; i += 1) assert.equal(a(), b());
  assert.notEqual(mulberry32(1)(), mulberry32(2)());
});

test('texture resolution follows the quality tier and the cache is bounded per tier', () => {
  // Batch 15 §12 raises the tiers so surfaces carry albedo + roughness detail at every quality.
  assert.equal(TEXTURE_SIZE.low, 256);
  assert.equal(TEXTURE_SIZE.medium, 512);
  assert.equal(TEXTURE_SIZE.high, 1024);
  assert.equal(profileFor('low').label.length > 0, true);

  // Node has no canvas, so texture() must degrade to undefined instead of throwing.
  disposeTextures();
  const missing = texture('grass', 256, 1);
  assert.equal(missing, undefined);
  assert.equal(textureCacheSize(), 0);
});

test('a surface material keeps its palette and simply falls back to flat colour without canvas', () => {
  disposeTextures();
  const material = surfaceMaterial({ kind: 'wood', color: 0x9a7248, roughness: 0.78 });
  assert.equal(material.type, 'MeshStandardMaterial');
  assert.equal(material.color.getHexString(), new THREE.Color(0x9a7248).getHexString(), 'no map means no colour lift');
  assert.equal(material.roughness, 0.78);
  assert.equal(material.map, null);
  material.dispose();
});

test('grass tufts are multi-blade geometry with per-vertex colour and a real height band', () => {
  const geometry = grassTuftGeometry(6, 3);
  const position = geometry.getAttribute('position');
  assert.ok(position.count >= 6 * 9, 'at least nine vertices per blade');
  const colour = geometry.getAttribute('color');
  assert.ok(colour, 'blades carry green/gold vertex colours');
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < position.count; i += 1) {
    const y = position.getY(i);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  assert.equal(minY, 0, 'blades are anchored at the ground');
  assert.ok(maxY > 0.09 && maxY <= 0.42, `tuft height ${maxY} stays inside the 0.1-0.4 m grass band`);
});

test('rocks are irregular, and canopies are several offset clusters rather than one cone', () => {
  const rockA = irregularRockGeometry(0.5, 11, 1);
  const rockB = irregularRockGeometry(0.5, 12, 1);
  const a = rockA.getAttribute('position');
  const b = rockB.getAttribute('position');
  let differs = false;
  for (let i = 0; i < Math.min(a.count, b.count); i += 1) {
    if (Math.abs(a.getX(i) - b.getX(i)) > 1e-4) differs = true;
  }
  assert.ok(differs, 'different seeds give different silhouettes');
  assert.ok(a.count >= 12);

  const canopy = canopyOffsets(8, 5);
  assert.ok(canopy.length >= 3 && canopy.length <= 5);
  let lowest = Infinity;
  let highest = -Infinity;
  for (const blob of canopy) {
    assert.ok(blob.r > 0);
    lowest = Math.min(lowest, blob.y - blob.r);
    highest = Math.max(highest, blob.y + blob.r);
  }
  assert.ok(lowest > 1, 'canopy sits above the trunk line');
  assert.ok(highest < 8.2, 'canopy stays under the tree height');
});

test('the viewer applies textures and wind to the world instead of flat colours', () => {
  const text = source('src/features/game3d.ts');
  assert.match(text, /surfaceMaterial\(\{kind:'wood/, 'shared wood is textured');
  assert.match(text, /surfaceMaterial\(\{kind:'bark'/, 'trunks use the bark grain texture');
  // Batch 18: the land is one neutral detail material tinted per vertex by five biome pigments, so the
  // island theme now shows up in the palette rather than in a per-theme texture lookup.
  assert.match(text, /surfaceMaterial\(\{kind:'detail'/, 'terrain uses the neutral detail map set');
  // Batch 20 §2: the pigments come from the art-direction recipe instead of inline hex branches.
  assert.match(text, /const dryGrowth=new THREE\.Color\(art\.dry\)/, 'dry growth pigment exists');
  assert.match(text, /const shoreSand=new THREE\.Color\(art\.sand\)/, 'shore sand band exists');
  assert.match(text, /const rockTint=new THREE\.Color\(art\.rock\)/, 'slope rock blend exists');
  assert.match(text, /grassCardGeometry\(/, 'grass uses atlas cards');
  assert.match(text, /InstancedMesh\(geometry,grassMaterial/, 'grass is instanced, not one mesh per blade');
  assert.match(text, /disposeTextures\(\)/, 'textures are released when the scene closes');
});
