/**
 * map-doc.js — MapDoc model (single source of truth for a map document).
 *
 * Pure JS, no THREE dependency.  This module is the canonical data model for
 * the Map Editor (src/maps-editor) and the terrain handoff to the Rust sim.
 *
 * INTERFACE FROZEN on feature/world-editors — see WORLD-EDITORS-INTERFACE.md.
 */

// ---------------------------------------------------------------------------
// Zone enum
// ---------------------------------------------------------------------------

/** Zone types — stored as Uint8Array values. */
export const ZONE = Object.freeze({
  GRASS:  0,
  SAND:   1,
  WATER:  2,
  GRAVEL: 3,
  ROCKS:  4,
});

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

function clampInt(v, lo, hi) {
  return Math.max(lo, Math.min(hi, Math.floor(v)));
}

// ---------------------------------------------------------------------------
// createMap — MapDoc factory
// ---------------------------------------------------------------------------

/**
 * Create a new MapDoc.
 *
 * @param {Object} [opts]
 * @param {string} [opts.name]          map name (default 'Untitled')
 * @param {number} [opts.size_m]        total map width/depth in metres (default 512)
 * @param {number} [opts.spacing_m]     spacing between heightfield samples (default 2)
 * @param {number} [opts.water_level_m] water plane altitude in metres (default 0)
 * @returns {MapDoc}
 *
 * MapDoc shape:
 *   name         {string}
 *   size_m       {number}   total extent (square)
 *   spacing_m    {number}   grid spacing
 *   samples      {number}   grid dimension: Math.round(size_m / spacing_m) + 1
 *   heights      {Float32Array}  row-major [samples × samples], origin at centre
 *   zones        {Uint8Array}    same length as heights, ZONE values
 *   water_level_m {number}
 *   objects      {Object[]}  world objects: { generator, seed, params, x, y, z, yaw, scale }
 */
export function createMap(opts = {}) {
  const name = opts.name ?? 'Untitled';
  const size_m = opts.size_m ?? 512;
  const spacing_m = opts.spacing_m ?? 2;
  const water_level_m = opts.water_level_m ?? 0;

  // samples = number of grid points along one axis (grid is samples × samples)
  const samples = Math.round(size_m / spacing_m) + 1;
  const count = samples * samples;

  const heights = new Float32Array(count);      // all zeros
  const zones = new Uint8Array(count);          // all GRASS (0)
  const objects = [];

  return { name, size_m, spacing_m, samples, heights, zones, water_level_m, objects };
}

// ---------------------------------------------------------------------------
// Index helper
// ---------------------------------------------------------------------------

/**
 * Convert (col, row) to a flat array index for heights / zones.
 *
 * Convention: row 0 = north edge (positive Z in world space),
 *             col 0 = west edge (negative X in world space).
 * Matches the Rust Terrain heightfield grid layout.
 *
 * @param {MapDoc} doc
 * @param {number} col  0 … samples-1
 * @param {number} row  0 … samples-1
 * @returns {number}
 */
export function idx(doc, col, row) {
  return row * doc.samples + col;
}

// ---------------------------------------------------------------------------
// Height accessors
// ---------------------------------------------------------------------------

/**
 * @param {MapDoc} doc
 * @param {number} col
 * @param {number} row
 * @returns {number}
 */
export function getHeight(doc, col, row) {
  return doc.heights[idx(doc, col, row)];
}

/**
 * @param {MapDoc} doc
 * @param {number} col
 * @param {number} row
 * @param {number} value
 */
export function setHeight(doc, col, row, value) {
  doc.heights[idx(doc, col, row)] = value;
}

// ---------------------------------------------------------------------------
// Zone accessors
// ---------------------------------------------------------------------------

/**
 * @param {MapDoc} doc
 * @param {number} col
 * @param {number} row
 * @returns {number}  ZONE value
 */
export function getZone(doc, col, row) {
  return doc.zones[idx(doc, col, row)];
}

/**
 * @param {MapDoc} doc
 * @param {number} col
 * @param {number} row
 * @param {number} zone  ZONE enum value
 */
export function setZone(doc, col, row, zone) {
  doc.zones[idx(doc, col, row)] = zone;
}

// ---------------------------------------------------------------------------
// Object CRUD
// ---------------------------------------------------------------------------

/**
 * Add a world object to the map.
 *
 * @param {MapDoc} doc
 * @param {{ generator:string, seed:number, params:Object,
 *           x:number, y:number, z:number, yaw:number, scale:number }} obj
 * @returns {number}  index of the new object in doc.objects
 */
export function addObject(doc, obj) {
  doc.objects.push({ ...obj });
  return doc.objects.length - 1;
}

/**
 * Remove a world object by index.
 *
 * @param {MapDoc} doc
 * @param {number} index
 */
export function removeObject(doc, index) {
  doc.objects.splice(index, 1);
}

/**
 * Update fields of a world object in place.
 *
 * @param {MapDoc} doc
 * @param {number} index
 * @param {Object} patch  partial object fields to merge
 */
export function updateObject(doc, index, patch) {
  Object.assign(doc.objects[index], patch);
}

// ---------------------------------------------------------------------------
// JSON serialisation — round-trips typed arrays via plain Array
// ---------------------------------------------------------------------------

/**
 * Serialise a MapDoc to a plain JSON-safe object.
 * Typed arrays (Float32Array, Uint8Array) are stored as regular arrays.
 *
 * @param {MapDoc} doc
 * @returns {Object}
 */
export function toJSON(doc) {
  return {
    version: 1,
    name: doc.name,
    size_m: doc.size_m,
    spacing_m: doc.spacing_m,
    samples: doc.samples,
    water_level_m: doc.water_level_m,
    heights: Array.from(doc.heights),
    zones: Array.from(doc.zones),
    objects: doc.objects.map(o => ({ ...o })),
  };
}

/**
 * Deserialise a MapDoc from a plain object (as produced by toJSON or
 * JSON.parse on a saved file).
 *
 * @param {Object} raw
 * @returns {MapDoc}
 */
export function fromJSON(raw) {
  if (raw.version !== 1) {
    throw new Error(`MapDoc: unsupported version ${raw.version}`);
  }
  const doc = createMap({
    name: raw.name,
    size_m: raw.size_m,
    spacing_m: raw.spacing_m,
    water_level_m: raw.water_level_m,
  });
  // Override the typed arrays with the stored data (length must match)
  const expectedLen = doc.samples * doc.samples;
  if (raw.heights.length !== expectedLen) {
    throw new Error(
      `MapDoc: heights length mismatch — expected ${expectedLen}, got ${raw.heights.length}`,
    );
  }
  doc.heights.set(raw.heights);
  doc.zones.set(raw.zones);
  doc.objects = (raw.objects ?? []).map(o => ({ ...o }));
  return doc;
}

// ---------------------------------------------------------------------------
// localStorage persistence
// ---------------------------------------------------------------------------

const LS_KEY_PREFIX = 'fpvsim.mapdoc.';

/**
 * Save a MapDoc to localStorage.
 *
 * @param {MapDoc} doc
 * @param {string} [key]  storage key suffix (default: doc.name)
 */
export function saveLocal(doc, key) {
  const k = LS_KEY_PREFIX + (key ?? doc.name);
  localStorage.setItem(k, JSON.stringify(toJSON(doc)));
}

/**
 * Load a MapDoc from localStorage.
 *
 * @param {string} key  storage key suffix
 * @returns {MapDoc | null}
 */
export function loadLocal(key) {
  const raw = localStorage.getItem(LS_KEY_PREFIX + key);
  if (!raw) return null;
  return fromJSON(JSON.parse(raw));
}

// ---------------------------------------------------------------------------
// File download / upload
// ---------------------------------------------------------------------------

/**
 * Trigger a browser download of the MapDoc as a JSON file.
 *
 * @param {MapDoc} doc
 * @param {string} [filename]  (default: `${doc.name}.map.json`)
 */
export function toFile(doc, filename) {
  const name = filename ?? `${doc.name}.map.json`;
  const blob = new Blob([JSON.stringify(toJSON(doc), null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Load a MapDoc from a File object (e.g. from <input type="file">).
 *
 * @param {File} file
 * @returns {Promise<MapDoc>}
 */
export function fromFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        resolve(fromJSON(JSON.parse(e.target.result)));
      } catch (err) {
        reject(err);
      }
    };
    reader.onerror = () => reject(new Error('MapDoc: failed to read file'));
    reader.readAsText(file);
  });
}

// ---------------------------------------------------------------------------
// TerrainSpec converter — handoff to Rust set_terrain_from_json
// ---------------------------------------------------------------------------

/**
 * Convert a MapDoc to the TerrainSpec JSON that the Rust fn
 * `set_terrain_from_json` will accept.
 *
 * TerrainSpec shape (matches WORLD-EDITORS-INTERFACE.md):
 * {
 *   size_m:       number,    // total map extent (square)
 *   spacing_m:    number,    // metres between samples
 *   samples:      number,    // grid dimension (one axis)
 *   heights:      number[],  // samples² values, row-major, metre altitudes
 *   water_level_m: number,   // water plane altitude
 *   lakes:        [],        // reserved — empty on initial terrain
 *   rivers:       [],        // reserved — empty on initial terrain
 * }
 *
 * @param {MapDoc} doc
 * @returns {Object}
 */
export function toTerrainSpec(doc) {
  return {
    size_m: doc.size_m,
    spacing_m: doc.spacing_m,
    samples: doc.samples,
    heights: Array.from(doc.heights),
    water_level_m: doc.water_level_m,
    lakes: [],
    rivers: [],
  };
}
