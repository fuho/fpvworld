// Editor terrain comes from the live island heightfield or the same venue
// generator as the flying scene. Keep the MapDoc schema unchanged.
import { BUNDLED_CHALLENGES } from '../bundled-challenges/index.js';
import { venueTerrain } from '../venue.js';
import { makeGroundHSampler } from '../world-layout-math.js';
import { canyonObjects } from '../canyon-objects.js';
import { createMap, addObject, ZONE } from './map-doc.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

// Build in the simulator frame, then hand the editor north-first rows.
function editorRows(doc) {
  for (const data of [doc.heights, doc.zones]) {
    const row = data.slice(0, doc.cols);
    for (let y = 0; y < Math.floor(doc.rows / 2); y++) {
      const a = y * doc.cols, b = (doc.rows - 1 - y) * doc.cols;
      row.set(data.subarray(a, a + doc.cols));
      data.copyWithin(a, b, b + doc.cols);
      data.set(row, b);
    }
  }
  return doc;
}

function venueDoc(scene, name) {
  const terrain = venueTerrain(scene);
  const doc = createMap({ ...terrain, name });
  applySimTerrain(doc, terrain);
  for (let i = 0; i < doc.heights.length; i++) {
    const x = (i % doc.cols) * doc.spacing_m - doc.width_m / 2;
    const y = Math.floor(i / doc.cols) * doc.spacing_m - doc.height_m / 2;
    if (scene === 'canyon') doc.zones[i] = doc.heights[i] > 4 ? ZONE.ROCKS : ZONE.SAND;
    else if (Math.abs(x) <= 56 && Math.abs(y) <= 46) doc.zones[i] = ZONE.GRAVEL;
  }
  const { course } = BUNDLED_CHALLENGES.find(c => c.scene === scene);
  course.gates.forEach(({ center, yaw_rad, ...params }, i) => {
    _addObj(doc, 'race_frame', i, { ...params, theme: course.theme }, ...center, -yaw_rad, 1);
  });
  return doc;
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
  // The island editor template includes a subset of the full scenery.
  // seed, generator, params, x, y, z, yaw, scale mirror what buildWorldLayout puts.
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
  _addObj(doc, 'square_gate', 8, {}, 25, 0, 0, 0.6, 1);
  for (let i = 0; i < 4; i++) {
    _addObj(doc, 'flag_pylon', 50 + i, {}, 12 + i * 6, 25 - i * 9, 0, 0, 1);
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

  const ground = makeGroundHSampler(doc);
  for (const o of doc.objects) o.z += ground(o.x, o.y);
  if (sim?.get_gates) {
    for (const o of doc.objects) o.params.scenery = true;
    sim.get_gates().forEach(({ center, yaw_rad, ...params }, i) => {
      _addObj(doc, 'race_frame', i, params, ...center, -yaw_rad, 1);
    });
  }
  return editorRows(doc);
}

// ---------------------------------------------------------------------------
// Bando converter
// ---------------------------------------------------------------------------

/**
 * Convert the Bando (abandoned warehouse) procedural map to a MapDoc.
 * The warehouse sits inside the flat section of the yard.
 *
 * @returns {import('./map-doc.js').MapDoc}
 */
export function convertBando() {
  const doc = venueDoc('bando', 'Bando');

  // Main warehouse shell (large box — represented as a building with bando params)
  _addObj(doc, 'warehouse_shell', 1, { w: 40, d: 60, wallH: 9, roofH: 0 }, 0, 0, 0, 0, 1);

  // Concrete columns (2 rows of 4 inside warehouse)
  const colPYs = [-20, -7, 7, 20];
  for (let i = 0; i < colPYs.length; i++) {
    _addObj(doc, 'concrete_column', 10 + i, { height: 8.5, radius: 0.35 }, -10, colPYs[i], 0, 0, 1);
    _addObj(doc, 'concrete_column', 14 + i, { height: 8.5, radius: 0.35 },  10, colPYs[i], 0, 0, 1);
  }

  colPYs.forEach((y, i) => _addObj(doc, 'metal_girder', i + 100,
    { length: 40, height: 0.5, width: 0.46 }, 0, y, 8.5, Math.PI / 2, 1));

  _addObj(doc, 'bando_wall',  40, {}, -8, -8, 0,  0.3, 1);
  _addObj(doc, 'bando_wall',  41, {},  8,  8, 0, -0.3, 1);
  _addObj(doc, 'bando_wall',  42, {}, -12,  5, 0,  1.0, 1);
  _addObj(doc, 'bando_wall',  43, {},  14, -12, 0,  0.8, 1);

  // Metal girders (lifted)
  _addObj(doc, 'metal_girder', 50, { length: 12, height: 0.4, width: 0.3 }, -5, -25, 2.5, Math.PI / 2, 1);
  _addObj(doc, 'metal_girder', 51, { length: 12, height: 0.4, width: 0.3 },  5,  25, 2.5, Math.PI / 2, 1);
  _addObj(doc, 'metal_girder', 52, { length: 8,  height: 0.4, width: 0.3 },  0,   0, 4,   0, 1);

  // Perimeter fences
  _addObj(doc, 'perimeter_fence', 1, { length: 100, height: 2.2 }, -50,  40, 0, 0,           1);
  _addObj(doc, 'perimeter_fence', 2, { length: 100, height: 2.2 }, -50, -40, 0, 0,           1);
  _addObj(doc, 'perimeter_fence', 3, { length: 80,  height: 2.2 },  50, -40, 0, Math.PI / 2, 1);
  _addObj(doc, 'perimeter_fence', 4, { length: 80,  height: 2.2 }, -50, -40, 0, Math.PI / 2, 1);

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
  _addObj(doc, 'flag_pylon', 100, { height: 5, scenery: true }, -45,  35, 0, 0, 1);
  _addObj(doc, 'flag_pylon', 101, { height: 5, scenery: true },  45,  35, 0, 0, 1);
  _addObj(doc, 'flag_pylon', 102, { height: 5, scenery: true }, -45, -35, 0, 0, 1);
  _addObj(doc, 'flag_pylon', 103, { height: 5, scenery: true },  45, -35, 0, 0, 1);

  return editorRows(doc);
}

export function convertCanyon() {
  const doc = venueDoc('canyon', 'Canyon');
  for (const obj of canyonObjects(doc)) addObject(doc, obj);
  return editorRows(doc);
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
