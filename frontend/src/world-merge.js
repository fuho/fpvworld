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

// Static scenery shares draw calls. On large maps, batch plain opaque
// Lambert surfaces by region and store their individual tints on vertices.
// Each chunk gets its own bounds for camera and shadow frustum culling.
export function mergeStaticMeshes(root, { cellSize = 0 } = {}) {
  root.updateMatrixWorld(true);
  const buckets = new Map();
  const keepers = [];
  const visit = (o) => {
    if (o.userData?.noMerge || o.isInstancedMesh || o.isLine || (o.isMesh && Array.isArray(o.material))) {
      keepers.push(o);
      return;
    }
    if (o.isMesh) {
      const m = o.material;
      const spatial = cellSize > 0 && m.isMeshLambertMaterial &&
        !m.transparent && !m.map && !m.vertexColors && !m.polygonOffset &&
        m.side === THREE.FrontSide && m.emissive.getHex() === 0;
      const noCast = o.userData?.noCastShadow === true;
      const world = o.matrixWorld?.elements;
      const tintKey = spatial
        ? `cell:${Math.floor(world[12] / cellSize)},${Math.floor(world[14] / cellSize)}`
        : m.color?.getHexString();
      // Bucket by visual properties, not material identity: several
      // generators construct an identical material per call (hay, flags,
      // lamps) and those should still land in one draw call.
      const key = [m.type, tintKey, m.transparent, m.opacity, m.side, m.flatShading,
        m.map?.uuid, m.vertexColors, m.emissive?.getHexString?.(), m.emissiveIntensity,
        m.roughness, m.metalness, m.alphaTest, m.depthWrite, m.polygonOffset,
        m.polygonOffsetFactor, m.polygonOffsetUnits, noCast].join('|');
      let bucket = buckets.get(key);
      if (!bucket) {
        const material = spatial ? m.clone() : m;
        if (spatial) {
          material.color.set(0xffffff);
          material.vertexColors = true;
        }
        bucket = { material, geos: [], castShadow: !noCast };
        buckets.set(key, bucket);
      }
      // Retain shared vertices in the coloured batches. Give triangle soups
      // sequential indices so every geometry in the batch has the same layout.
      const g = !spatial && o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
      if (spatial && !g.index) {
        const count = g.attributes.position.count;
        const indices = count > 65535 ? new Uint32Array(count) : new Uint16Array(count);
        for (let i = 0; i < count; i++) indices[i] = i;
        g.setIndex(new THREE.BufferAttribute(indices, 1));
      }
      g.applyMatrix4(o.matrixWorld);
      // Keep the attributes used by the material when baking transforms.
      for (const name of Object.keys(g.attributes)) {
        if (name === 'position' || name === 'normal') continue;
        if ((name === 'uv' && m.map) || (name === 'color' && m.vertexColors)) continue;
        g.deleteAttribute(name);
      }
      if (spatial) {
        // Linear dark colours need more precision than 8 bits. Normalized
        // integers halve the extra buffer size compared with Float32 RGB.
        const values = new Uint16Array(g.attributes.position.count * 3);
        const { r, g: green, b } = m.color;
        const red16 = Math.round(r * 65535), green16 = Math.round(green * 65535), blue16 = Math.round(b * 65535);
        for (let i = 0; i < values.length; i += 3) {
          values[i] = red16;
          values[i + 1] = green16;
          values[i + 2] = blue16;
        }
        g.setAttribute('color', new THREE.BufferAttribute(values, 3, true));
      }
      bucket.geos.push(g);
    }
    if (o.children) {
      for (const child of o.children) visit(child);
    }
  };
  visit(root);

  const merged = new THREE.Group();
  for (const { material, geos, castShadow } of buckets.values()) {
    const mesh = new THREE.Mesh(mergeGeometries(geos, false), material);
    mesh.castShadow = castShadow;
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
