/**
 * terrain-mesh.js — THREE.js heightfield mesh builder for MapDoc.
 *
 * Exports:
 *   rebuild(doc, scene)             — build/replace terrain mesh + water plane
 *   updateRegion(doc, scene, bounds)— partial update for painted regions
 *   zoneColor(zone)                 — pure helper: zone → [r,g,b] in [0,1]
 */

import * as THREE from 'three';

// ---------------------------------------------------------------------------
// Zone colour table  (hex → [r,g,b] / 255)
// ---------------------------------------------------------------------------

// GRASS=0, SAND=1, WATER=2, GRAVEL=3, ROCKS=4
const ZONE_COLORS_HEX = [0x2d7a1f, 0xc8a45a, 0x1a5fa8, 0x7a7060, 0x5a4a3a];

/**
 * Convert a ZONE enum value to an RGB triple in [0,1] range.
 * Returns GRASS colour for unknown zone values.
 */
export function zoneColor(zone) {
  const hex = ZONE_COLORS_HEX[zone] ?? ZONE_COLORS_HEX[0];
  return [
    ((hex >> 16) & 0xff) / 255,
    ((hex >>  8) & 0xff) / 255,
    ( hex        & 0xff) / 255,
  ];
}

// ---------------------------------------------------------------------------
// Module-scope refs so updateRegion can access existing geometry
// ---------------------------------------------------------------------------

let _terrainMesh = null;  // THREE.Mesh
let _waterPlane  = null;  // THREE.Mesh

// ---------------------------------------------------------------------------
// Internal: build color buffer from zones
// ---------------------------------------------------------------------------

/**
 * Fill a Float32Array color buffer for a PlaneGeometry.
 *
 * PlaneGeometry segments = (samples-1) × (samples-1).
 * Each cell becomes 2 triangles = 6 vertices.
 * The geometry's vertex order is row-major, left-to-right, top-to-bottom
 * (in the plane's local UV space, which after -PI/2 X rotation maps to XZ).
 *
 * We iterate cells col-fast (matching PlaneGeometry's internal winding)
 * and paint all 6 vertices of each cell with the cell's zone colour.
 */
function buildColorBuffer(doc) {
  const segs = doc.samples - 1;
  // 6 vertices per quad, 3 floats per vertex
  const buf = new Float32Array(segs * segs * 6 * 3);
  let vi = 0;
  for (let row = 0; row < segs; row++) {
    for (let col = 0; col < segs; col++) {
      // Zone of this cell — use the top-left corner sample
      const z = doc.zones[row * doc.samples + col];
      const [r, g, b] = zoneColor(z);
      // 6 vertices (2 triangles) per cell
      for (let v = 0; v < 6; v++) {
        buf[vi++] = r;
        buf[vi++] = g;
        buf[vi++] = b;
      }
    }
  }
  return buf;
}

// ---------------------------------------------------------------------------
// rebuild
// ---------------------------------------------------------------------------

/**
 * Remove any previous terrain mesh + water plane from scene,
 * then build fresh geometry from doc and add both meshes to scene.
 */
export function rebuild(doc, scene) {
  // Remove old meshes
  if (_terrainMesh) {
    scene.remove(_terrainMesh);
    _terrainMesh.geometry.dispose();
    _terrainMesh.material.dispose();
    _terrainMesh = null;
  }
  if (_waterPlane) {
    scene.remove(_waterPlane);
    _waterPlane.geometry.dispose();
    _waterPlane.material.dispose();
    _waterPlane = null;
  }

  const segs = doc.samples - 1;

  // ── Terrain geometry ────────────────────────────────────────────────────
  // PlaneGeometry lies in XY; rotate to XZ plane (y = up in THREE.js)
  const geo = new THREE.PlaneGeometry(doc.size_m, doc.size_m, segs, segs);
  geo.rotateX(-Math.PI / 2);

  // Displace Y from heightfield.
  // After the X-rotation the position array is [x, y, z] where y = height.
  // PlaneGeometry enumerates vertices row-by-row, left-right, top-bottom
  // in its pre-rotation space.  Post-rotation that maps directly to:
  //   vertex index i  →  col = i % samples,  row = Math.floor(i / samples)
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const row = Math.floor(i / doc.samples);
    const col = i % doc.samples;
    pos.setY(i, doc.heights[row * doc.samples + col]);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();

  // Vertex colours
  const colorBuf = buildColorBuffer(doc);
  geo.setAttribute('color', new THREE.BufferAttribute(colorBuf, 3));

  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  _terrainMesh = new THREE.Mesh(geo, mat);
  scene.add(_terrainMesh);

  // ── Water plane ─────────────────────────────────────────────────────────
  const wGeo = new THREE.PlaneGeometry(doc.size_m * 1.5, doc.size_m * 1.5);
  wGeo.rotateX(-Math.PI / 2);
  const wMat = new THREE.MeshBasicMaterial({
    color: 0x1a5fa8,
    transparent: true,
    opacity: 0.6,
    side: THREE.DoubleSide,
  });
  _waterPlane = new THREE.Mesh(wGeo, wMat);
  _waterPlane.position.y = doc.water_level_m;
  scene.add(_waterPlane);
}

// ---------------------------------------------------------------------------
// updateRegion
// ---------------------------------------------------------------------------

/**
 * Partial update: only touch vertices / colour entries within dirtyBounds.
 * dirtyBounds: { colMin, colMax, rowMin, rowMax } — inclusive, grid coords.
 */
export function updateRegion(doc, scene, dirtyBounds) {
  if (!_terrainMesh) {
    rebuild(doc, scene);
    return;
  }

  const { colMin, colMax, rowMin, rowMax } = dirtyBounds;
  const geo = _terrainMesh.geometry;
  const pos = geo.attributes.position;
  const col_attr = geo.attributes.color;

  // ── Height update (vertex positions) ─────────────────────────────────────
  for (let row = rowMin; row <= rowMax; row++) {
    for (let col = colMin; col <= colMax; col++) {
      const vi = row * doc.samples + col;
      pos.setY(vi, doc.heights[vi]);
    }
  }

  // ── Colour update (cell-indexed, 6 vertices per cell) ─────────────────────
  // A cell at (row, col) occupies vertex-colour slot: (row*(samples-1)+col)*6
  const segs = doc.samples - 1;
  const cRowMin = Math.max(0, rowMin);
  const cRowMax = Math.min(segs - 1, rowMax);
  const cColMin = Math.max(0, colMin);
  const cColMax = Math.min(segs - 1, colMax);

  for (let row = cRowMin; row <= cRowMax; row++) {
    for (let col = cColMin; col <= cColMax; col++) {
      const z = doc.zones[row * doc.samples + col];
      const [r, g, b] = zoneColor(z);
      const base = (row * segs + col) * 6;
      for (let v = 0; v < 6; v++) {
        col_attr.setXYZ(base + v, r, g, b);
      }
    }
  }

  pos.needsUpdate = true;
  col_attr.needsUpdate = true;
  geo.computeVertexNormals();
}
