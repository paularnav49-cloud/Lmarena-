import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const root = path.resolve('dist');
async function walk(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = await Promise.all(entries.map(entry => entry.isDirectory() ? walk(path.join(directory, entry.name)) : path.join(directory, entry.name)));
  return files.flat();
}
const files = (await walk(root)).filter(file => !file.endsWith('/sw.js')).sort();
const hash = createHash('sha256');
for (const file of files) hash.update(await readFile(file));
const version = hash.digest('hex').slice(0, 12);
const urls = ['./', ...files.map(file => `./${path.relative(root, file).split(path.sep).join('/')}`)];
const template = await readFile(path.resolve('scripts/sw-template.js'), 'utf8');
const serviceWorker = template.replace('__CACHE__', `habitisland-${version}`).replace('__PRECACHE__', JSON.stringify([...new Set(urls)]));
await writeFile(path.join(root, 'sw.js'), serviceWorker);
console.log(`PWA service worker generated: ${urls.length} offline assets, cache habitisland-${version}`);
