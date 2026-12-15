/**
 * map-doc.js — MapDoc model (single source of truth for a map document).
 *
 * Pure JS, no THREE dependency.  This module is the canonical data model for
 * the Map Editor (src/maps-editor) and the terrain handoff to the Rust sim.
 *
 * INTERFACE FROZEN on feature/editor-datamodel — see WORLD-EDITORS-INTERFACE.md.
 *
 * NON-SQUARE support: width_m and height_m may differ.
 * cols = Math.round(width_m / spacing_m) + 1  (X / east axis)
 * rows = Math.round(height_m / spacing_m) + 1 (Z / north axis)
 * idx(doc, col, row) = row * cols + col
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

/** Default origin metadata — all zeros / nulls. */
function defaultOrigin() {
  return { lat: null, lon: null, alt_m: 0, x_m: 0, y_m: 0 };
}

// ---------------------------------------------------------------------------
// createMap — MapDoc factory
// ---------------------------------------------------------------------------

/**
 * Create a new MapDoc.
 *
 * @param {Object} [opts]
 * @param {string} [opts.name]           map name (default 'Untitled')
 * @param {number} [opts.width_m]        map width in metres, X/east axis (default 512)
 * @param {number} [opts.height_m]       map depth in metres, Z/north axis (default 512)
 * @param {number} [opts.spacing_m]      spacing between heightfield samples (default 2)
 * @param {number} [opts.water_level_m]  water plane altitude in metres (default 0)
 * @param {Object} [opts.origin]         geo/local origin metadata (default all zero/null)
 *   @param {number|null} [opts.origin.lat]
 *   @param {number|null} [opts.origin.lon]
 *   @param {number}      [opts.origin.alt_m]
 *   @param {number}      [opts.origin.x_m]
 *   @param {number}      [opts.origin.y_m]
 * @returns {MapDoc}
 *
 * MapDoc shape (LOCKED — see WORLD-EDITORS-INTERFACE.md):
 *   name          {string}
 *   origin        {Object}         geo / local-frame origin
 *   width_m       {number}         map width in metres (X / east)
 *   height_m      {number}         map depth in metres (Z / north)
 *   spacing_m     {number}         grid spacing in metres
 *   cols          {number}         grid columns: Math.round(width_m/spacing_m)+1
 *   rows          {number}         grid rows:    Math.round(height_m/spacing_m)+1
 *   heights       {Float32Array}   row-major [cols × rows], metre altitudes
 *   zones         {Uint8Array}     same length as heights, ZONE values
 *   water_level_m {number}
 *   objects       {Object[]}       world objects
 */
export function createMap(opts = {}) {
  const name = opts.name ?? 'Untitled';
  const width_m  = opts.width_m  ?? 512;
  const height_m = opts.height_m ?? 512;
  const spacing_m = opts.spacing_m ?? 2;
  const water_level_m = opts.water_level_m ?? 0;
  const origin = opts.origin
    ? { ...defaultOrigin(), ...opts.origin }
    : defaultOrigin();

  const cols = Math.round(width_m  / spacing_m) + 1;
  const rows = Math.round(height_m / spacing_m) + 1;
  const count = cols * rows;

  const heights = new Float32Array(count);   // all zeros
  const zones   = new Uint8Array(count);     // all GRASS (0)
  const landUse = new Uint8Array(count);
  const objects = [];

  return { name, origin, width_m, height_m, spacing_m, cols, rows, heights, zones, landUse, water_level_m, objects };
}

// ---------------------------------------------------------------------------
// Index helper
// ---------------------------------------------------------------------------

/**
 * Convert (col, row) to a flat array index for heights / zones.
 *
 * Convention: row 0 = north edge (negative Three.js Z),
 *             col 0 = west edge (negative X in world space).
 * Rust stores the southern edge first. Convert at the physics boundary.
 *
 * @param {MapDoc} doc
 * @param {number} col  0 … cols-1
 * @param {number} row  0 … rows-1
 * @returns {number}
 */
export function idx(doc, col, row) {
  return row * doc.cols + col;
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
    version: 2,
    name: doc.name,
    origin: { ...doc.origin },
    width_m:  doc.width_m,
    height_m: doc.height_m,
    spacing_m: doc.spacing_m,
    cols: doc.cols,
    rows: doc.rows,
    water_level_m: doc.water_level_m,
    heights: Array.from(doc.heights),
    zones:   Array.from(doc.zones),
    objects: doc.objects.map(o => ({ ...o })),
    ...(doc.landUse?.some(Boolean) && { landUse: Array.from(doc.landUse) }),
    ...(doc.planning && { planning: { ...doc.planning } }),
    ...(doc.infrastructure && { infrastructure: doc.infrastructure }),
  };
}

/**
 * Deserialise a MapDoc from a plain object (as produced by toJSON or
 * JSON.parse on a saved file).
 *
 * BACKWARD-COMPAT: version-1 documents (square, size_m/samples) are migrated
 * to the v2 schema: width_m = height_m = size_m, cols = rows = samples,
 * default origin.
 *
 * @param {Object} raw
 * @returns {MapDoc}
 */
export function fromJSON(raw) {
  // ── v1 → v2 migration ────────────────────────────────────────────────────
  if (raw.version === 1) {
    // Old square docs carry size_m + samples; promote to width_m/height_m/cols/rows.
    const size_m   = raw.size_m   ?? 512;
    const samples  = raw.samples  ?? (Math.round(size_m / (raw.spacing_m ?? 2)) + 1);
    return fromJSON({
      version:       2,
      name:          raw.name,
      origin:        defaultOrigin(),
      width_m:       size_m,
      height_m:      size_m,
      spacing_m:     raw.spacing_m ?? 2,
      cols:          samples,
      rows:          samples,
      water_level_m: raw.water_level_m ?? 0,
      heights:       raw.heights,
      zones:         raw.zones,
      objects:       raw.objects,
    });
  }

  if (raw.version !== 2) {
    throw new Error(`MapDoc: unsupported version ${raw.version}`);
  }

  const doc = createMap({
    name:          raw.name,
    width_m:       raw.width_m,
    height_m:      raw.height_m,
    spacing_m:     raw.spacing_m,
    water_level_m: raw.water_level_m,
    origin:        raw.origin,
  });

  // Override the typed arrays with the stored data (length must match)
  const expectedLen = doc.cols * doc.rows;
  if (raw.heights.length !== expectedLen) {
    throw new Error(
      `MapDoc: heights length mismatch — expected ${expectedLen}, got ${raw.heights.length}`,
    );
  }
  doc.heights.set(raw.heights);
  doc.zones.set(raw.zones ?? new Array(expectedLen).fill(0));
  if (raw.landUse) {
    if (raw.landUse.length !== expectedLen) throw new Error('MapDoc: land use length mismatch');
    doc.landUse.set(raw.landUse);
  }
  if (raw.planning) doc.planning = { ...raw.planning };
  if (raw.infrastructure) doc.infrastructure = raw.infrastructure;
  doc.objects = (raw.objects ?? []).map(o => ({ ...o }));
  return doc;
}

// ---------------------------------------------------------------------------
// localStorage persistence
// ---------------------------------------------------------------------------

const LS_KEY_PREFIX = 'fpvsim.mapdoc.';

export function savedMapNames() {
  return Object.keys(localStorage).filter(key => key.startsWith(LS_KEY_PREFIX))
    .map(key => key.slice(LS_KEY_PREFIX.length)).sort((a, b) => a.localeCompare(b));
}

/**
 * Save a MapDoc to localStorage.
 *
 * @param {MapDoc} doc
 * @param {string} [key]  storage key suffix (default: doc.name)
 */
export function saveLocal(doc, key) {
  const k = LS_KEY_PREFIX + (key ?? doc.name);
  try {
    localStorage.setItem(k, JSON.stringify(toJSON(doc)));
    return true;
  } catch {
    /* quota exceeded or storage blocked */
    return false;
  }
}

/**
 * Load a MapDoc from localStorage.
 *
 * @param {string} key  storage key suffix
 * @returns {MapDoc | null}
 */
export function loadLocal(key) {
  let raw;
  try { raw = localStorage.getItem(LS_KEY_PREFIX + key); } catch { return null; }
  if (!raw) return null;
  try {
    return fromJSON(JSON.parse(raw));
  } catch {
    /* corrupt JSON or unsupported version */
    return null;
  }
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
 *   width_m:       number,    // map width (X / east), metres
 *   height_m:      number,    // map depth (Z / north), metres
 *   spacing_m:     number,    // metres between samples
 *   cols:          number,    // grid columns
 *   rows:          number,    // grid rows
 *   heights:       number[],  // cols*rows values, row-major, metre altitudes
 *   water_level_m: number,    // water plane altitude
 *   origin: { lat, lon, alt_m, x_m, y_m },
 *   lakes:         [],        // reserved
 *   rivers:        [],        // reserved
 * }
 *
 * @param {MapDoc} doc
 * @returns {Object}
 */
export function toTerrainSpec(doc) {
  // PlaneGeometry enumerates vertices north to south, while physics
  // indexes rows by increasing northing. Preserve east-west order.
  const heights = new Array(doc.heights.length);
  const surface = doc.surface_h ? new Array(heights.length) : null;
  for (let row = 0; row < doc.rows; row++) {
    const src = (doc.rows - 1 - row) * doc.cols;
    for (let col = 0; col < doc.cols; col++) {
      heights[row * doc.cols + col] = doc.heights[src + col];
      if (surface) surface[row * doc.cols + col] = doc.surface_h[src + col];
    }
  }
  return {
    width_m:       doc.width_m,
    height_m:      doc.height_m,
    spacing_m:     doc.spacing_m,
    cols:          doc.cols,
    rows:          doc.rows,
    heights,
    water_level_m: doc.water_level_m,
    ...(surface && { surface_h: surface }),
    origin:        { ...doc.origin },
    lakes:         [],
    rivers:        [],
  };
}
