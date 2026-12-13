// world-merge.js — shared mesh-merging utility for world layout scenes.
//
// Extracted from world-layout.js (Phase B of T3 refactor). The function was
// previously copy-pasted verbatim into world-layout.js, bando-layout.js, and
// canyon-layout.js. All three copies are now removed and replaced with an
// import from this module.
//
// Back-compat: world-layout.js re-exports mergeStaticMeshes from here, so
// any caller that imported it (directly or indirectly) continues to work.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Collapse the static layout into one mesh per distinct material. The raw
// layout is ~5000 individual meshes; submitted twice per frame (shadow pass
// + main pass) that is pure CPU draw-call overhead — measured at ~22 ms a
// frame, the whole 60 fps budget. Everything here is static scenery, so the
// world transforms are baked into one big geometry per material bucket
// (~25 draw calls). Lines (power wires) and InstancedMesh (grass) already
// render as one call each and pass through untouched.
export function mergeStaticMeshes(root) {
  root.updateMatrixWorld(true);
  const buckets = new Map();
  const keepers = [];
  root.traverse((o) => {
    if (o.isInstancedMesh || o.isLine) {
      keepers.push(o);
      return;
    }
    if (!o.isMesh) return;
    const m = o.material;
    // Bucket by visual properties, not material identity: several
    // generators construct an identical material per call (hay, flags,
    // lamps) and those should still land in one draw call.
    const key = [m.type, m.color?.getHexString(), m.transparent, m.opacity, m.side, m.flatShading,
      m.map?.uuid, m.vertexColors, m.emissive?.getHexString?.(), m.emissiveIntensity,
      m.roughness, m.metalness, m.alphaTest, m.depthWrite, m.polygonOffset,
      m.polygonOffsetFactor, m.polygonOffsetUnits].join('|');
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { material: m, geos: [] };
      buckets.set(key, bucket);
    }
    // Geometries are shared across meshes (wheels, gate bars), so always
    // work on a copy; non-indexed everywhere makes the merge uniform.
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    g.applyMatrix4(o.matrixWorld);
    // Keep the attributes used by the material when baking transforms.
    for (const name of Object.keys(g.attributes)) {
      if (name === 'position' || name === 'normal') continue;
      if ((name === 'uv' && m.map) || (name === 'color' && m.vertexColors)) continue;
      g.deleteAttribute(name);
    }
    bucket.geos.push(g);
  });

  const merged = new THREE.Group();
  for (const { material, geos } of buckets.values()) {
    const mesh = new THREE.Mesh(mergeGeometries(geos, false), material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    merged.add(mesh);
  }
  for (const k of keepers) {
    // Re-parenting flattens the (identity-rooted) ancestor chain into the
    // object's own transform.
    k.matrixWorld.decompose(k.position, k.quaternion, k.scale);
    merged.add(k);
  }
  return merged;
}
