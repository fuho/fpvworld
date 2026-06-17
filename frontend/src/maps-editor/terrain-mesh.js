/**
 * terrain-mesh.js — THREE.js heightfield mesh builder for MapDoc.
 *
 * Exports:
 *   rebuild(doc, scene)             — build/replace terrain mesh + water plane
 *   updateRegion(doc, scene, bounds)— partial update for painted regions
 *   zoneColor(zone)                 — pure helper: zone → [r,g,b] in [0,1]
 *
 * Non-square aware: uses doc.cols × doc.rows with independent
 * doc.width_m (X/east) and doc.height_m (Z/north).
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

/**
 * Return the current terrain mesh (null until first rebuild call).
 * Used by the interaction layer for raycasting.
 * @returns {THREE.Mesh | null}
 */
export function getTerrainMesh() {
  return _terrainMesh;
}

// ---------------------------------------------------------------------------
// Internal: build color buffer from zones
// ---------------------------------------------------------------------------

/**
 * Fill a Float32Array color buffer for a PlaneGeometry.
 *
 * PlaneGeometry is INDEXED: it has cols × rows unique vertices (shared between
 * adjacent cells) plus an index buffer; it does NOT store 6 vertices per cell.
 * So the color attribute must be one colour PER VERTEX (cols × rows), matching
 * the position attribute. (The previous cell-expanded layout — colSegs·rowSegs·6
 * entries — was read through the index buffer at the wrong offsets, producing
 * the horizontal-stripe artifact. See ISSUES #26.)
 *
 * A vertex (row, col) is the shared corner of up to four cells. We colour it
 * with the cell it is the top-left corner of, clamping the far edge/row so the
 * last row/column reuse the adjacent cell's zone.
 */
function buildColorBuffer(doc) {
  const cols = doc.cols;
  const rows = doc.rows;
  const colSegs = cols - 1;
  const rowSegs = rows - 1;
  const buf = new Float32Array(cols * rows * 3);
  let vi = 0;
  for (let row = 0; row < rows; row++) {
    const cellRow = Math.min(row, rowSegs - 1);
    for (let col = 0; col < cols; col++) {
      const cellCol = Math.min(col, colSegs - 1);
      const z = doc.zones[cellRow * cols + cellCol];
      const [r, g, b] = zoneColor(z);
      buf[vi++] = r;
      buf[vi++] = g;
      buf[vi++] = b;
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
 *
 * Uses doc.cols × doc.rows with doc.width_m (X) × doc.height_m (Z).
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

  const colSegs = doc.cols - 1;
  const rowSegs = doc.rows - 1;

  // ── Terrain geometry ────────────────────────────────────────────────────
  // PlaneGeometry lies in XY; rotate to XZ plane (y = up in THREE.js).
  // width_m spans X (east), height_m spans Z (north).
  const geo = new THREE.PlaneGeometry(doc.width_m, doc.height_m, colSegs, rowSegs);
  geo.rotateX(-Math.PI / 2);

  // Displace Y from heightfield.
  // After the X-rotation the position array is [x, y, z] where y = height.
  // PlaneGeometry enumerates vertices row-by-row (rows × cols), left-right,
  // top-to-bottom in its pre-rotation UV space.
  // Post-rotation: vertex index i → col = i % cols, row = Math.floor(i / cols)
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const row = Math.floor(i / doc.cols);
    const col = i % doc.cols;
    pos.setY(i, doc.heights[row * doc.cols + col]);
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
  // Water spans the full width_m × height_m extent (+ 50% margin each axis).
  const wGeo = new THREE.PlaneGeometry(doc.width_m * 1.5, doc.height_m * 1.5);
  wGeo.rotateX(-Math.PI / 2);
  const wMat = new THREE.MeshBasicMaterial({
    color: 0x1a5fa8,
    transparent: true,
    opacity: 0.6,
    side: THREE.DoubleSide,
    // Push the water plane back in depth so that when it is COPLANAR with the
    // terrain (e.g. a fresh flat map at altitude 0 with water_level 0) the
    // terrain wins the depth test instead of z-fighting into blue/green stripes.
    // Where terrain dips below water_level the water plane is physically closer
    // to an overhead camera and still renders on top, so submerged areas stay wet.
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });
  _waterPlane = new THREE.Mesh(wGeo, wMat);
  // Render the plane a hair BELOW the true water level. Terrain sitting exactly
  // at water level (a flat map, or unpainted grass around a carved pond) then
  // occludes the plane instead of z-fighting it into stripes, while terrain
  // pushed below the water line (Plateau brush with a target under water_level_m)
  // still sits below the plane and reads as water. polygonOffset cleans up the
  // grazing shoreline edge.
  _waterPlane.position.y = doc.water_level_m - WATER_RENDER_EPS;
  // Skip the plane entirely when nothing is submerged (pure optimization; the
  // sub-level offset above already prevents stripes on a flat map).
  _waterPlane.visible = doc.water_level_m > _minHeight(doc) + 1e-4;
  scene.add(_waterPlane);
}

// Visual-only nudge so the water plane never sits exactly coplanar with flat
// terrain at the same altitude. Smaller than the applyWaterCarve depth (0.1 m).
const WATER_RENDER_EPS = 0.05;

/** Minimum height in the doc's heightfield (used to gate water-plane visibility). */
function _minHeight(doc) {
  let min = Infinity;
  const h = doc.heights;
  for (let i = 0; i < h.length; i++) if (h[i] < min) min = h[i];
  return min === Infinity ? 0 : min;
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
  // Track whether any painted vertex dropped below the water level so we can
  // reveal the (otherwise hidden) water plane without a full O(n) min-scan.
  let paintedBelowWater = false;
  for (let row = rowMin; row <= rowMax; row++) {
    for (let col = colMin; col <= colMax; col++) {
      const vi = row * doc.cols + col;
      const h = doc.heights[vi];
      pos.setY(vi, h);
      if (h < doc.water_level_m - 1e-4) paintedBelowWater = true;
    }
  }
  if (paintedBelowWater && _waterPlane && !_waterPlane.visible) {
    _waterPlane.visible = true;
  }

  // ── Colour update (vertex-indexed, matching buildColorBuffer) ─────────────
  // Geometry is indexed: one colour per vertex (vi = row*cols + col). A vertex
  // takes the zone of the cell it is the top-left corner of (far edge clamped).
  const cols = doc.cols;
  const colSegs = cols - 1;
  const rowSegs = doc.rows - 1;
  // Expand by 1 on the low side: a cell's zone change recolours its top-left
  // vertex, so the vertices one row/col before the dirty cells must refresh too.
  const vRowMin = Math.max(0, rowMin - 1);
  const vRowMax = Math.min(doc.rows - 1, rowMax + 1);
  const vColMin = Math.max(0, colMin - 1);
  const vColMax = Math.min(cols - 1, colMax + 1);

  for (let row = vRowMin; row <= vRowMax; row++) {
    const cellRow = Math.min(row, rowSegs - 1);
    for (let col = vColMin; col <= vColMax; col++) {
      const cellCol = Math.min(col, colSegs - 1);
      const z = doc.zones[cellRow * cols + cellCol];
      const [r, g, b] = zoneColor(z);
      col_attr.setXYZ(row * cols + col, r, g, b);
    }
  }

  pos.needsUpdate = true;
  col_attr.needsUpdate = true;
  // Recompute normals only for dirty vertices instead of the full mesh.
  // This avoids O(cols*rows) work on every brush stroke on large maps.
  _recomputeNormalsRegion(geo, doc, colMin, colMax, rowMin, rowMax);
}

/**
 * Recompute vertex normals for a sub-region of the terrain geometry.
 * Uses a simple finite-difference cross-product on the heightfield samples,
 * which is O(dirty vertices) rather than O(all triangles).
 *
 * The normal at vertex (col, row) is computed from the 4-neighbour heights.
 *
 * @param {THREE.BufferGeometry} geo
 * @param {object} doc          MapDoc
 * @param {number} colMin
 * @param {number} colMax
 * @param {number} rowMin
 * @param {number} rowMax
 */
function _recomputeNormalsRegion(geo, doc, colMin, colMax, rowMin, rowMax) {
  const pos = geo.attributes.position;
  const nrm = geo.attributes.normal;
  if (!nrm) {
    // First time: full recompute
    geo.computeVertexNormals();
    return;
  }

  const cols = doc.cols;
  const rows = doc.rows;
  const s = doc.spacing_m;  // world units per cell

  // Expand dirty region by 1 to catch edge normals
  const c0 = Math.max(0, colMin - 1);
  const c1 = Math.min(cols - 1, colMax + 1);
  const r0 = Math.max(0, rowMin - 1);
  const r1 = Math.min(rows - 1, rowMax + 1);

  for (let row = r0; row <= r1; row++) {
    for (let col = c0; col <= c1; col++) {
      const vi = row * cols + col;
      // Sample heights from neighbours (clamp at edges)
      const hL = doc.heights[row * cols + Math.max(0,    col - 1)];
      const hR = doc.heights[row * cols + Math.min(cols-1, col + 1)];
      const hU = doc.heights[Math.max(0,    row - 1) * cols + col];
      const hD = doc.heights[Math.min(rows-1, row + 1) * cols + col];
      // Finite difference: tangent vectors along X and Z
      const tx = 2 * s;   // Δx = 2 * spacing
      const tz = 2 * s;
      // Normal = (-dh/dx, 1, -dh/dz) normalised
      const nx = -(hR - hL) / tx;
      const ny = 1;
      const nz = -(hD - hU) / tz;
      const len = Math.sqrt(nx*nx + ny*ny + nz*nz);
      nrm.setXYZ(vi, nx/len, ny/len, nz/len);
    }
  }
  nrm.needsUpdate = true;
}
