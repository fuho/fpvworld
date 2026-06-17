/**
 * procedural-to-mapdoc.js — Convert the 3 built-in procedural worlds to MapDoc.
 *
 * Architecture decision (settled 2026-06-17):
 *   The WASM bridge exposes sim.get_terrain() which serialises the full Rust
 *   Terrain struct (heights, cols, rows, spacing_m, width_m, water_level_m …)
 *   to a plain JS object via serde_wasm_bindgen.  All three layout builders
 *   accept the terrain object as their first argument; heights are NOT re-
 *   generated in JS (the Rust noise is not replicated on the JS side).
 *
 *   Strategy:
 *     - Island world: call sim.get_terrain() to read back the live heightfield.
 *     - Bando / Canyon: flat terrain (all zeros, known dimensions).
 *     - Objects: encoded as static MapDoc object records matching the layout's
 *       hardcoded generator calls.  The seed values are preserved verbatim so
 *       the scene is reproducible.
 *
 *   The converter is pure JS (no THREE, no WASM).  The sim handle is accepted
 *   as an optional parameter so tests can call converters without WASM.
 *
 * Public surface:
 *   convertWorld(sim)   → MapDoc   (uses sim.get_terrain())
 *   convertBando()      → MapDoc   (no sim needed — flat terrain)
 *   convertCanyon()     → MapDoc   (no sim needed — flat terrain)
 *
 * WORLD-EDITORS-INTERFACE: MapDoc schema is LOCKED (see map-doc.js).
 */

import { createMap, addObject, ZONE } from './map-doc.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Produce a MapDoc for a flat terrain world (bando, canyon).
 *
 * @param {string} name
 * @param {number} width_m
 * @param {number} height_m
 * @param {number} [spacing_m=2]
 * @param {number} [water_level_m=0]
 * @returns {import('./map-doc.js').MapDoc}
 */
function makeFlatDoc(name, width_m, height_m, spacing_m = 2, water_level_m = 0) {
  return createMap({ name, width_m, height_m, spacing_m, water_level_m });
}

/**
 * Copy a terrain snapshot (from sim.get_terrain()) into a MapDoc.
 * The sim terrain may be larger than the doc grid (e.g. 600×600 sim vs
 * 512×512 doc); we copy the sub-region centred on origin.
 *
 * If simTerrain is null/undefined (WASM not ready) the heights stay zero
 * and a warning is logged.  The caller should guard against this.
 *
 * @param {MapDoc} doc
 * @param {Object|null} simTerrain  result of sim.get_terrain()
 */
function applySimTerrain(doc, simTerrain) {
  if (!simTerrain) {
    console.warn('[procedural-to-mapdoc] simTerrain is null — heights will be zero');
    return;
  }

  const {
    heights: srcHeights,
    cols: srcCols,
    rows: srcRows,
    spacing_m: srcSpacing,
    width_m: srcWidth,
    height_m: srcHeight,
    water_level_m,
  } = simTerrain;

  // Water level
  if (water_level_m != null) doc.water_level_m = water_level_m;

  // If the sim terrain matches the doc grid exactly, copy directly.
  if (srcCols === doc.cols && srcRows === doc.rows && srcSpacing === doc.spacing_m) {
    doc.heights.set(srcHeights.length === doc.heights.length
      ? srcHeights
      : srcHeights.slice(0, doc.heights.length));
    return;
  }

  // Otherwise bilinear-resample from the sim grid into the doc grid.
  // Both grids are centred on (0,0) in physics frame.
  const srcHalfW = (srcWidth  ?? (srcCols  - 1) * srcSpacing) / 2;
  const srcHalfH = (srcHeight ?? (srcRows  - 1) * srcSpacing) / 2;

  for (let dr = 0; dr < doc.rows; dr++) {
    for (let dc = 0; dc < doc.cols; dc++) {
      // doc grid point in physics frame (centre-origin, x east, y north)
      const wx = (dc / (doc.cols - 1) - 0.5) * doc.width_m;
      const wy = (dr / (doc.rows - 1) - 0.5) * doc.height_m;

      // map to src fractional col/row
      const fx = Math.min(Math.max((wx + srcHalfW) / srcSpacing, 0), srcCols - 1.001);
      const fy = Math.min(Math.max((wy + srcHalfH) / srcSpacing, 0), srcRows - 1.001);

      const ix = Math.floor(fx), iy = Math.floor(fy);
      const tx = fx - ix, ty = fy - iy;

      const h00 = srcHeights[iy       * srcCols + ix];
      const h10 = srcHeights[iy       * srcCols + ix + 1];
      const h01 = srcHeights[(iy + 1) * srcCols + ix];
      const h11 = srcHeights[(iy + 1) * srcCols + ix + 1];

      doc.heights[dr * doc.cols + dc] =
        (h00 * (1 - tx) + h10 * tx) * (1 - ty) +
        (h01 * (1 - tx) + h11 * tx) * ty;
    }
  }
}

/**
 * Paint a circular zone onto a doc's zones array (used for water marking).
 *
 * @param {MapDoc} doc
 * @param {number} cx  physics x (east)
 * @param {number} cy  physics y (north)
 * @param {number} r   radius in metres
 * @param {number} zone  ZONE enum value
 */
function paintZoneCircle(doc, cx, cy, r, zone) {
  const rSq = r * r;
  for (let row = 0; row < doc.rows; row++) {
    const wy = (row / (doc.rows - 1) - 0.5) * doc.height_m;
    for (let col = 0; col < doc.cols; col++) {
      const wx = (col / (doc.cols - 1) - 0.5) * doc.width_m;
      const dx = wx - cx, dy = wy - cy;
      if (dx * dx + dy * dy <= rSq) {
        doc.zones[row * doc.cols + col] = zone;
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Island / Open World converter
// ---------------------------------------------------------------------------

/**
 * Convert the Island (open world) procedural map to a MapDoc.
 *
 * @param {Object|null} sim  WasmSimulation instance (from getSim()).
 *   Pass null to get a zero-height MapDoc for unit-testing pure structure.
 * @returns {import('./map-doc.js').MapDoc}
 */
export function convertWorld(sim = null) {
  const doc = createMap({
    name: 'Island World',
    width_m: 512,
    height_m: 512,
    spacing_m: 2,
    water_level_m: -1.0,
  });

  // --- Heights from sim ---
  let simTerrain = null;
  if (sim && typeof sim.get_terrain === 'function') {
    try {
      simTerrain = sim.get_terrain();
    } catch (e) {
      console.warn('[procedural-to-mapdoc] sim.get_terrain() failed:', e);
    }
  }
  applySimTerrain(doc, simTerrain);

  // --- Zone hints: mark the 3 inland lakes as WATER ---
  // Lake locations from world-layout.js LAKE_DEFS (physics coords).
  const LAKE_DEFS = [
    { cx: -96, cy: -108, radius: 14 },
    { cx:  30, cy:  120, radius: 12 },
    { cx: 150, cy:  104, radius: 10 },
  ];
  for (const { cx, cy, radius } of LAKE_DEFS) {
    paintZoneCircle(doc, cx, cy, radius, ZONE.WATER);
  }

  // --- Objects (from world-layout.js hard-coded layout) ---
  // We encode every deterministic placement in the layout as a MapDoc object.
  // seed, generator, params, x, y, z, yaw, scale mirror what buildWorldLayout puts.
  // Note: world-layout does terrain-adaptive placement (groundH() offsets), so z
  // values here are *nominal* — the editor re-drapes them on load.  They are
  // stored as 0 unless the layout uses a fixed lift (e.g. stacked containers).

  // Main settlement buildings around (0, 40)
  _addObj(doc, 'building', 7,  {}, -12, 48,  0, Math.PI / 2, 1);
  _addObj(doc, 'building', 12, { w: 5, d: 6 }, 12, 50, 0, -Math.PI / 2, 1);
  _addObj(doc, 'building', 15, { w: 8, d: 10, wallH: 3.5 }, 0, 58, 0, Math.PI, 1);
  _addObj(doc, 'container', 3, {}, 14, 36, 0, 0.1, 1);
  _addObj(doc, 'container', 4, {}, 14, 31.5, 0, 0.1, 1);
  _addObj(doc, 'water_tower', 9, {}, -16, 60, 0, 0, 1);
  _addObj(doc, 'car', 5, {}, -3, 52, 0, 0.2, 1);
  _addObj(doc, 'car', 21, {}, 6, 42, 0, -1.4, 1);

  // Race furniture (gates + flag pylons)
  _addObj(doc, 'square_gate', 8, {}, 30, 10, 0, 0.6, 1);
  for (let i = 0; i < 4; i++) {
    _addObj(doc, 'flag_pylon', 50 + i, {}, 8 + i * 12, 26 - i * 6, 0, 0, 1);
  }
  for (let i = 0; i < 6; i++) {
    _addObj(doc, 'flag_pylon', 1900 + i, {}, 14 + i * 2, -64 - i * 8, 0, 0, 1);
  }
  _addObj(doc, 'square_gate', 1950, { inner: 3 }, 50, -85, 0, Math.PI / 2, 1);

  const gateSpots = [[-40, 100, 1.2], [24, -60, 0.2], [120, 40, -0.8], [-6, -164, 0], [-90, 162, 2.0], [82, 114, 1.57]];
  gateSpots.forEach(([gx, gy, gyaw], i) => {
    _addObj(doc, 'square_gate', 4700 + i, { inner: 2.8 }, gx, gy, 0, gyaw, 1);
  });
  for (let i = 0; i < 8; i++) {
    _addObj(doc, 'flag_pylon', 4800 + i, {}, -100 + i * 9, 60 + Math.sin(i) * 10, 0, 0, 1);
  }

  // Launch-pad signpost
  _addObj(doc, 'launch_signpost', 1, {}, 6, 8, 0, Math.atan2(-8, -6), 1);

  // Container depots (approximate — flat spot snapped to nearest grid)
  _addObj(doc, 'container', 2000, {}, 110, 24, 0, 0.05, 1); // depot centre marker
  _addObj(doc, 'water_tower', 5020, { height: 16, tankR: 3.2 }, -138, -156, 0, 0, 1);

  // Pipe tunnels
  _addObj(doc, 'pipe_tunnel', 45,   { radius: 1.7, length: 9 }, -96, -58, 0, 1.0, 1);
  _addObj(doc, 'pipe_tunnel', 4410, { radius: 1.5, length: 8 }, 68, 94, 0, 1.2, 1);

  return doc;
}

// ---------------------------------------------------------------------------
// Bando converter
// ---------------------------------------------------------------------------

/**
 * Convert the Bando (abandoned warehouse) procedural map to a MapDoc.
 * No sim needed — bando is entirely flat (z = 0 everywhere).
 *
 * @returns {import('./map-doc.js').MapDoc}
 */
export function convertBando() {
  const doc = makeFlatDoc('Bando', 400, 400, 2, 0);

  // Main warehouse shell (large box — represented as a building with bando params)
  _addObj(doc, 'warehouse_shell', 1, { w: 40, d: 60, wallH: 9 }, 0, 0, 0, 0, 1);

  // Concrete columns (2 rows of 4 inside warehouse)
  const colPYs = [-20, -7, 7, 20];
  for (let i = 0; i < colPYs.length; i++) {
    _addObj(doc, 'concrete_column', 10 + i, { height: 8.5, radius: 0.35 }, -10, colPYs[i], 0, 0, 1);
    _addObj(doc, 'concrete_column', 14 + i, { height: 8.5, radius: 0.35 },  10, colPYs[i], 0, 0, 1);
  }

  // Race obstacles (hoop & square gates, bando walls)
  _addObj(doc, 'hoop_gate',   20, { radius: 2 }, 0, -15, 4, 0, 1);
  _addObj(doc, 'hoop_gate',   21, { radius: 2 }, 0,  15, 4, 0, 1);
  _addObj(doc, 'square_gate', 30, {},             0,   0, 0, 0, 1);
  _addObj(doc, 'bando_wall',  40, {}, -8, -8, 0,  0.3, 1);
  _addObj(doc, 'bando_wall',  41, {},  8,  8, 0, -0.3, 1);
  _addObj(doc, 'bando_wall',  42, {}, -12,  5, 0,  1.0, 1);
  _addObj(doc, 'bando_wall',  43, {},  14, -12, 0,  0.8, 1);

  // Metal girders (lifted)
  _addObj(doc, 'metal_girder', 50, { length: 12, height: 0.4, width: 0.3 }, -5, -25, 2.5, Math.PI / 2, 1);
  _addObj(doc, 'metal_girder', 51, { length: 12, height: 0.4, width: 0.3 },  5,  25, 2.5, Math.PI / 2, 1);
  _addObj(doc, 'metal_girder', 52, { length: 8,  height: 0.4, width: 0.3 },  0,   0, 4,   0, 1);

  // Perimeter fences
  _addObj(doc, 'fence', 1, { length: 100, height: 2.2 }, -50,  40, 0, 0,           1);
  _addObj(doc, 'fence', 2, { length: 100, height: 2.2 }, -50, -40, 0, 0,           1);
  _addObj(doc, 'fence', 3, { length: 80,  height: 2.2 },  50, -40, 0, Math.PI / 2, 1);
  _addObj(doc, 'fence', 4, { length: 80,  height: 2.2 }, -50, -40, 0, Math.PI / 2, 1);

  // Containers (incl. stacked at z=2.59)
  _addObj(doc, 'container', 5, {},  35, -10, 0,    0, 1);
  _addObj(doc, 'container', 6, {},  35, -17, 0,    0, 1);
  _addObj(doc, 'container', 7, {},  35, -10, 2.59, 0, 1);

  // Debris piles
  _addObj(doc, 'debris_pile', 20, { count: 10, spread: 2.5 }, -30,  10, 0, 0, 1);
  _addObj(doc, 'debris_pile', 21, { count: 8,  spread: 2.0 },  25,  20, 0, 0, 1);

  // Dumpsters
  _addObj(doc, 'dumpster', 60, {}, -25, -15, 0,  0.4, 1);
  _addObj(doc, 'dumpster', 61, {},  25, -20, 0, -0.2, 1);
  _addObj(doc, 'dumpster', 62, {}, -22,  25, 0,  1.1, 1);

  // Barrels
  _addObj(doc, 'barrels', 70, { count: 4 },  18, -25, 0,  0,   1);
  _addObj(doc, 'barrels', 71, { count: 3 }, -18,  30, 0,  0.6, 1);
  _addObj(doc, 'barrels', 72, { count: 5 },  30,  15, 0, -0.3, 1);
  _addObj(doc, 'barrels', 73, { count: 3 }, -28, -28, 0,  0.9, 1);

  // Pallets
  _addObj(doc, 'pallets', 80, { count: 6 },  20,  10, 0,  0.2, 1);
  _addObj(doc, 'pallets', 81, { count: 5 }, -20, -10, 0, -0.5, 1);

  // Traffic cones
  _addObj(doc, 'traffic_cones', 90, { count: 3 }, -3, -35, 0, 0, 1);
  _addObj(doc, 'traffic_cones', 91, { count: 3 },  0, -35, 0, 0, 1);
  _addObj(doc, 'traffic_cones', 92, { count: 3 },  3, -35, 0, 0, 1);

  // Rusted pipes
  _addObj(doc, 'rusted_pipe', 110, { length: 5, radius: 0.08 },  15,  30, 0,  0.3, 1);
  _addObj(doc, 'rusted_pipe', 111, { length: 6, radius: 0.10 }, -15,  30, 0, -0.5, 1);
  _addObj(doc, 'rusted_pipe', 112, { length: 4, radius: 0.08 },  15, -30, 0,  1.2, 1);
  _addObj(doc, 'rusted_pipe', 113, { length: 7, radius: 0.09 }, -15, -30, 0, -0.8, 1);

  // Flag pylons (corners)
  _addObj(doc, 'flag_pylon', 100, { height: 5 }, -45,  35, 0, 0, 1);
  _addObj(doc, 'flag_pylon', 101, { height: 5 },  45,  35, 0, 0, 1);
  _addObj(doc, 'flag_pylon', 102, { height: 5 }, -45, -35, 0, 0, 1);
  _addObj(doc, 'flag_pylon', 103, { height: 5 },  45, -35, 0, 0, 1);

  return doc;
}

// ---------------------------------------------------------------------------
// Canyon converter
// ---------------------------------------------------------------------------

/**
 * Convert the Canyon corridor procedural map to a MapDoc.
 * No sim needed — canyon sits at z = 0.
 *
 * @returns {import('./map-doc.js').MapDoc}
 */
export function convertCanyon() {
  const doc = makeFlatDoc('Canyon', 300, 300, 2, 0);

  // Gates (winding S-shape)
  const gates = [
    { px: 0,   py: -80, yaw: 0,    type: 'hoop_gate',   seed: 1 },
    { px: 15,  py: -50, yaw: 0.4,  type: 'square_gate', seed: 2 },
    { px: -10, py: -20, yaw: -0.3, type: 'hoop_gate',   seed: 3 },
    { px: 5,   py: 10,  yaw: 0.2,  type: 'square_gate', seed: 4 },
    { px: -15, py: 40,  yaw: -0.4, type: 'hoop_gate',   seed: 5 },
    { px: 0,   py: 70,  yaw: 0,    type: 'square_gate', seed: 6 },
  ];
  gates.forEach((g) => {
    _addObj(doc, g.type, g.seed, {}, g.px, g.py, 3, g.yaw, 1);
  });

  // Flag pylons (corridor edges)
  for (let i = 0; i < 12; i++) {
    const py = -90 + i * 15;
    _addObj(doc, 'flag_pylon', 10 + i, {}, -8, py, 0, 0, 1);
    _addObj(doc, 'flag_pylon', 26 + i, {},  8, py, 0, 0, 1);
  }

  // Tree groves
  const groves = [
    { cx: -30, cy: -60, count: 20, radius: 25, seedBase: 100, scale: 0.8 },
    { cx:  30, cy: -40, count: 20, radius: 22, seedBase: 200, scale: 1.0 },
    { cx: -25, cy:  20, count: 15, radius: 18, seedBase: 300, scale: 0.95 },
    { cx:  25, cy:  50, count: 15, radius: 20, seedBase: 400, scale: 1.0 },
    { cx:   0, cy:  90, count: 18, radius: 22, seedBase: 500, scale: 0.9 },
    { cx:   0, cy: -100, count: 18, radius: 20, seedBase: 600, scale: 0.95 },
    { cx: -60, cy:  10, count: 12, radius: 16, seedBase: 700, scale: 0.85 },
    { cx:  60, cy: -30, count: 12, radius: 14, seedBase: 800, scale: 0.9 },
  ];
  groves.forEach((grove) => {
    for (let i = 0; i < grove.count; i++) {
      const a = i * 2.39996;
      const r = Math.sqrt((i + 0.5) / grove.count) * grove.radius;
      const px = grove.cx + Math.cos(a) * r;
      const py = grove.cy + Math.sin(a) * r;
      const scale = grove.scale + (i % 3) * 0.15;
      _addObj(doc, 'tree', grove.seedBase + i, {}, px, py, 0, a * 0.3, scale);
    }
  });

  // Rock formations
  const rocks = [
    { px: -15, py: -70, seed: 1000, count: 5, maxR: 2.5 },
    { px:  20, py: -55, seed: 1001, count: 4, maxR: 2.0 },
    { px: -20, py: -10, seed: 1002, count: 6, maxR: 3.0 },
    { px:  15, py:  25, seed: 1003, count: 5, maxR: 2.2 },
    { px: -18, py:  60, seed: 1004, count: 4, maxR: 1.8 },
    { px:  22, py:  75, seed: 1005, count: 5, maxR: 2.5 },
    { px: -40, py:  50, seed: 1010, count: 4, maxR: 2.3 },
    { px:  40, py:  50, seed: 1011, count: 4, maxR: 2.3 },
    { px: -40, py: -50, seed: 1012, count: 4, maxR: 2.1 },
    { px:  40, py: -50, seed: 1013, count: 4, maxR: 2.1 },
  ];
  rocks.forEach((r) => {
    _addObj(doc, 'rocks', r.seed, { count: r.count, maxR: r.maxR }, r.px, r.py, 0, 0, 1);
  });

  // Dive tube at centre
  _addObj(doc, 'dive_tube', 50, {}, 0, 0, 0, Math.PI / 2, 1);

  // Concrete columns (ruined structure)
  _addObj(doc, 'concrete_column', 2000, {}, -5, -5, 0, 0, 6);
  _addObj(doc, 'concrete_column', 2001, {},  5, -5, 0, 0, 6);
  _addObj(doc, 'concrete_column', 2002, {}, -5,  5, 0, 0, 6);
  _addObj(doc, 'concrete_column', 2003, {},  5,  5, 0, 0, 6);

  // Debris
  _addObj(doc, 'debris_pile', 3000, {}, -8,  8, 0, 0, 1);
  _addObj(doc, 'debris_pile', 3001, {},  8, -8, 0, 0, 1);

  return doc;
}

// ---------------------------------------------------------------------------
// Internal convenience: add one MapDoc object record.
// ---------------------------------------------------------------------------

/**
 * @param {import('./map-doc.js').MapDoc} doc
 * @param {string} generator
 * @param {number} seed
 * @param {Object} params
 * @param {number} x    physics east
 * @param {number} y    physics north
 * @param {number} z    altitude (0 = ground-level placeholder)
 * @param {number} yaw
 * @param {number} scale
 */
function _addObj(doc, generator, seed, params, x, y, z, yaw, scale) {
  addObject(doc, { generator, seed, params: params ?? {}, x, y, z, yaw: yaw ?? 0, scale: scale ?? 1 });
}

// ---------------------------------------------------------------------------
// Convenience: load a built-in world by name string.
// ---------------------------------------------------------------------------

/**
 * Load a built-in procedural world as a MapDoc.
 *
 * @param {'world'|'bando'|'canyon'} worldId
 * @param {Object|null} [sim]  WasmSimulation (needed only for 'world')
 * @returns {import('./map-doc.js').MapDoc}
 */
export function loadBuiltInWorld(worldId, sim = null) {
  switch (worldId) {
    case 'world':  return convertWorld(sim);
    case 'bando':  return convertBando();
    case 'canyon': return convertCanyon();
    default: throw new Error(`[procedural-to-mapdoc] unknown world id: ${worldId}`);
  }
}

/** Metadata for the three built-in worlds (for menu construction). */
export const BUILT_IN_WORLDS = [
  { id: 'world',  label: 'Island World', description: 'Open island with terrain, river, and hamlets' },
  { id: 'bando',  label: 'Bando',        description: 'Flat industrial warehouse complex' },
  { id: 'canyon', label: 'Canyon',       description: 'Narrow corridor race track' },
];
