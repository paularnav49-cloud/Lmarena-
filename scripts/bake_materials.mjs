#!/usr/bin/env node
/**
 * Batch 18 — offline material bake.
 *
 * Runs the runtime pixel pipeline (`paintPixels` in src/features/textures.ts) in Node and writes every
 * map to PNG, so the material library can be inspected, diffed and reviewed without opening the app.
 * Because it imports the same function the scene uses, a bake can never drift from what ships.
 *
 * Usage:
 *   node scripts/bake_materials.mjs                     # 256 px, all kinds, into artifacts/materials
 *   node scripts/bake_materials.mjs --size 512          # one tier
 *   node scripts/bake_materials.mjs --tiers 256,512,1024 --out build/materials
 *   node scripts/bake_materials.mjs --kind bark,rock    # just a couple of families
 *
 * The PNG writer is intentionally ~60 lines of zlib + CRC and nothing else: no native canvas, no image
 * dependency, so the bake runs anywhere the app's toolchain runs.
 */

import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');

// Run with `node --import tsx scripts/bake_materials.mjs` (or `npm run bake:materials`) so the
// TypeScript module below can be imported directly — same source, no build step.
const { paintPixels, PALETTES, PHYSICAL, EMISSIVE_KINDS } = await import(join(root, 'src/features/textures.ts'));

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const index = args.indexOf(`--${name}`);
  return index >= 0 ? args[index + 1] : fallback;
};
const outDir = join(root, option('out', 'artifacts/materials'));
const tiers = option('tiers', option('size', '256')).split(',').map(value => Number.parseInt(value, 10)).filter(Number.isFinite);
const only = option('kind', '');
const kinds = (only ? only.split(',') : Object.keys(PALETTES)).filter(kind => PALETTES[kind]);

/* ---------------------------------------------------------------- minimal PNG writer */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

const crc32 = buffer => {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) crc = CRC_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
};

const chunk = (type, data) => {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([length, body, crc]);
};

const png = (rgba, width, height) => {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = 6; // RGBA
  header[10] = 0; // deflate
  header[11] = 0; // adaptive filtering
  header[12] = 0; // no interlace
  // One filter byte (0 = none) per scanline, then the raw rows.
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0;
    Buffer.from(rgba.buffer, rgba.byteOffset + y * stride, stride).copy(raw, y * (stride + 1) + 1);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
};

/* ---------------------------------------------------------------- bake */

const slots = ['albedo', 'normal', 'roughness', 'metalness', 'emissive', 'height'];
const report = [];
let bytes = 0;

for (const tier of tiers) {
  for (const kind of kinds) {
    const pixels = paintPixels(kind, tier);
    const directory = join(outDir, `${tier}`, kind);
    mkdirSync(directory, { recursive: true });
    for (const slot of slots) {
      const data = pixels[slot];
      if (!data) continue;
      const file = join(directory, `${slot}.png`);
      const encoded = png(data, pixels.size, pixels.size);
      writeFileSync(file, encoded);
      bytes += encoded.length;
    }
    report.push({
      kind,
      tier,
      pixels: pixels.size,
      maps: slots.filter(slot => pixels[slot]),
      roughness: PHYSICAL[kind].roughness,
      metalness: PHYSICAL[kind].metalness,
      emissive: EMISSIVE_KINDS.has(kind)
    });
  }
}

const summary = {
  outDir: outDir.replace(`${root}/`, ''),
  tiers,
  kinds: report.length / Math.max(1, tiers.length),
  files: report.reduce((total, entry) => total + entry.maps.length, 0),
  megabytes: +(bytes / 1048576).toFixed(1),
  maps: report
};

writeFileSync(join(outDir, 'manifest.json'), `${JSON.stringify(summary, null, 2)}\n`);
console.log(JSON.stringify({ outDir: summary.outDir, tiers, kinds: summary.kinds, files: summary.files, megabytes: summary.megabytes }, null, 2));
console.log('Every albedo is neutral so material.color can tint it; normal maps stay in linear space;');
console.log('height maps are diagnostic only and are never bound as normal maps.');
