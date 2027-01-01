import * as THREE from 'three';

/**
 * Batch 20 §6 — static geometry merging.
 *
 * The scene is built from many small meshes (planks, boxes, canopy blobs, props). Each one is a draw
 * call on a phone, so wherever a group of meshes shares a material and never moves on its own, we bake
 * them into one geometry. Nothing is removed visually: the merged geometry contains exactly the same
 * triangles, with the same material and the same world transform.
 *
 * Deliberately excluded:
 *  - skinned meshes (characters, NPCs) — they must stay on their skeleton;
 *  - instanced meshes (grass, pebbles, bushes) — already one draw call;
 *  - points, lines and sprites;
 *  - anything with morph targets;
 *  - meshes flagged `userData.keepSeparate` (used for objects whose material or geometry is animated).
 */

interface Bucket {
  material: THREE.Material;
  geometries: THREE.BufferGeometry[];
  castShadow: boolean;
  receiveShadow: boolean;
}

const ensureAttribute = (geometry: THREE.BufferGeometry, name: string, itemSize: number, fill = 0): void => {
  if (geometry.getAttribute(name)) return;
  const count = geometry.getAttribute('position')?.count ?? 0;
  const array = new Float32Array(count * itemSize);
  if (fill !== 0) array.fill(fill);
  geometry.setAttribute(name, new THREE.Float32BufferAttribute(array, itemSize));
};

/** Convert to non-indexed and guarantee the attribute set we merge on. */
function normalise(geometry: THREE.BufferGeometry): THREE.BufferGeometry | undefined {
  const position = geometry.getAttribute('position');
  if (!position || position.count === 0) return undefined;
  let source: THREE.BufferGeometry = geometry;
  if (geometry.index) source = geometry.toNonIndexed();
  const clone = new THREE.BufferGeometry();
  clone.setAttribute('position', (source.getAttribute('position') as THREE.BufferAttribute).clone());
  const normal = source.getAttribute('normal');
  if (normal) clone.setAttribute('normal', (normal as THREE.BufferAttribute).clone());
  else {
    clone.computeVertexNormals();
  }
  const uv = source.getAttribute('uv');
  if (uv) clone.setAttribute('uv', (uv as THREE.BufferAttribute).clone());
  else ensureAttribute(clone, 'uv', 2);
  const colour = source.getAttribute('color');
  if (colour) clone.setAttribute('color', (colour as THREE.BufferAttribute).clone());
  else ensureAttribute(clone, 'color', 3, 1);
  if (source !== geometry) source.dispose();
  return clone;
}

/** Concatenate geometries that already share an attribute set (all non-indexed). */
export function mergeGeometryList(geometries: THREE.BufferGeometry[]): THREE.BufferGeometry | undefined {
  if (!geometries.length) return undefined;
  if (geometries.length === 1) return geometries[0];
  const hasColour = geometries.every(geometry => Boolean(geometry.getAttribute('color')));
  const totals = geometries.reduce((sum, geometry) => sum + (geometry.getAttribute('position')?.count ?? 0), 0);
  const positions = new Float32Array(totals * 3);
  const normals = new Float32Array(totals * 3);
  const uvs = new Float32Array(totals * 2);
  const colours = hasColour ? new Float32Array(totals * 3) : undefined;
  let offset = 0;
  for (const geometry of geometries) {
    const position = geometry.getAttribute('position') as THREE.BufferAttribute;
    const normal = geometry.getAttribute('normal') as THREE.BufferAttribute | undefined;
    const uv = geometry.getAttribute('uv') as THREE.BufferAttribute | undefined;
    positions.set(position.array as Float32Array, offset * 3);
    if (normal) normals.set(normal.array as Float32Array, offset * 3);
    if (uv) uvs.set(uv.array as Float32Array, offset * 2);
    if (colours) {
      const colour = geometry.getAttribute('color') as THREE.BufferAttribute;
      colours.set(colour.array as Float32Array, offset * 3);
    }
    offset += position.count;
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  if (colours) merged.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}

/**
 * Merge every static mesh inside `root` that shares a material. Returns how many meshes were removed.
 * The root's own transform is left untouched; the merged meshes are children of `root` with identity
 * transforms, so callers can still move the whole group afterwards.
 */
export function mergeStaticMeshes(root: THREE.Object3D, options: { minGroupSize?: number; maxMeshes?: number } = {}): number {
  const minGroupSize = options.minGroupSize ?? 2;
  const maxMeshes = options.maxMeshes ?? 4000;
  root.updateMatrixWorld(true);
  const inverseRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();

  const buckets = new Map<string, Bucket>();
  const candidates: THREE.Mesh[] = [];
  root.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    if (object instanceof THREE.SkinnedMesh) return;
    if ((object as THREE.InstancedMesh).isInstancedMesh) return;
    if (object.userData.keepSeparate) return;
    const geometry = object.geometry;
    if (!geometry || (geometry as THREE.BufferGeometry & { morphAttributes?: Record<string, unknown> }).morphAttributes?.position) return;
    if (candidates.length >= maxMeshes) return;
    const material = Array.isArray(object.material) ? undefined : object.material;
    if (!material) return;
    const key = `${material.uuid}|${object.castShadow ? 1 : 0}${object.receiveShadow ? 1 : 0}|${Boolean(geometry.getAttribute('color')) ? 1 : 0}|${Boolean(geometry.index) ? 1 : 0}`;
    const bucket: Bucket = buckets.get(key) ?? { material, geometries: [], castShadow: object.castShadow, receiveShadow: object.receiveShadow };
    buckets.set(key, bucket);
    object.updateWorldMatrix(true, false);
    const local = new THREE.Matrix4().multiplyMatrices(inverseRoot, object.matrixWorld);
    const cloned = normalise(geometry);
    if (!cloned) return;
    cloned.applyMatrix4(local);
    bucket.geometries.push(cloned);
    candidates.push(object);
  });

  let removed = 0;
  for (const bucket of buckets.values()) {
    if (bucket.geometries.length < minGroupSize) {
      // Keep the originals, but dispose the clones we made while testing the bucket.
      bucket.geometries.forEach(geometry => geometry.dispose());
      continue;
    }
    const merged = mergeGeometryList(bucket.geometries);
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, bucket.material);
    mesh.castShadow = bucket.castShadow;
    mesh.receiveShadow = bucket.receiveShadow;
    mesh.name = 'merged-static';
    root.add(mesh);
    bucket.geometries.forEach(geometry => geometry.dispose());
  }

  for (const mesh of candidates) {
    const geometry = mesh.geometry;
    const material = Array.isArray(mesh.material) ? undefined : mesh.material;
    if (!material) continue;
    const key = `${material.uuid}|${mesh.castShadow ? 1 : 0}${mesh.receiveShadow ? 1 : 0}|${Boolean(geometry.getAttribute('color')) ? 1 : 0}|${Boolean(geometry.index) ? 1 : 0}`;
    const bucket = buckets.get(key);
    if (!bucket || bucket.geometries.length < minGroupSize) continue;
    mesh.removeFromParent();
    geometry.dispose();
    removed += 1;
  }
  return removed;
}

/** Count meshes in a subtree, used by the perf tests and the measurement script. */
export function countMeshes(root: THREE.Object3D): number {
  let count = 0;
  root.traverse(object => {
    if ((object as THREE.Mesh).isMesh) count += 1;
  });
  return count;
}
