/**
 * proc-gen.js — Procedural terrain generator for the Map Editor.
 *
 * Pure JS, no THREE dependency.  All exports are deterministic given the same
 * params object, making them trivially unit-testable.
 *
 * Algorithm: fractional Brownian motion (fBm) via a fast 2-D value-noise
 * lattice.  The same approach used by most hobby terrain generators; output
 * matches what an FPV pilot expects — rolling hills with cliff-like ridges at
 * high amplitude.
 *
 * Exported surface:
 *   DEFAULT_PROC_PARAMS  — canonical defaults (shown in the panel on open)
 *   generateTerrain(doc, params) → { heights: Float32Array, zones: Uint8Array }
 *   applyProcGen(doc, params) → mutated doc (heights + zones replaced in-place)
 *
 * Params shape (all fields optional; fall back to DEFAULT_PROC_PARAMS):
 *   seed          {number}   integer seed for the noise lattice (0–65535)
 *   frequency     {number}   base spatial frequency (cycles per metre), e.g. 0.004
 *   octaves       {number}   fBm octave count (1–8)
 *   persistence   {number}   amplitude decay per octave (0.1–0.9)
 *   lacunarity    {number}   frequency growth per octave (1.5–4.0)
 *   amplitude     {number}   peak-to-peak height in metres
 *   water_level_m {number}   water plane altitude (stored on doc)
 *   flatten_beach {boolean}  gently flatten cells within 2 m of water_level
 *   zone_auto     {boolean}  auto-assign zones from height thresholds
 */

// ---------------------------------------------------------------------------
// Default parameters
// ---------------------------------------------------------------------------

export const DEFAULT_PROC_PARAMS = Object.freeze({
  seed:          42,
  frequency:     0.004,   // ~1 cycle per 250 m at default map size 512 m
  octaves:       5,
  persistence:   0.5,
  lacunarity:    2.0,
  amplitude:     28,      // metres peak-to-peak
  water_level_m: -1.0,
  flatten_beach: true,
  zone_auto:     true,
});

// ---------------------------------------------------------------------------
// Seeded PRNG — xorshift32
// ---------------------------------------------------------------------------

function xorshift32(seed) {
  let s = (seed >>> 0) || 1;
  return function () {
    s ^= s << 13; s >>>= 0;
    s ^= s >> 17; s >>>= 0;
    s ^= s << 5;  s >>>= 0;
    return (s >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------
// Value-noise lattice
// ---------------------------------------------------------------------------

/**
 * Build a 256×256 value-noise lattice seeded by `seed`.
 * Returns a fast closure (nx, ny) → [-1, 1].
 */
function makeNoiseLattice(seed) {
  const SIZE = 256;
  const rng  = xorshift32(seed ^ 0xdeadbeef);
  const lat  = new Float32Array(SIZE * SIZE);
  for (let i = 0; i < lat.length; i++) lat[i] = rng() * 2 - 1;

  // Bicubic Hermite ("smooth step") interpolation for C1 continuity.
  function smooth(t) { return t * t * (3 - 2 * t); }

  return function noise(nx, ny) {
    // Wrap into lattice.
    const ix = Math.floor(nx) & 0xff;
    const iy = Math.floor(ny) & 0xff;
    const fx = nx - Math.floor(nx);
    const fy = ny - Math.floor(ny);
    const ux = smooth(fx);
    const uy = smooth(fy);

    const v00 = lat[( iy      & 0xff) * SIZE + ( ix      & 0xff)];
    const v10 = lat[( iy      & 0xff) * SIZE + ((ix + 1) & 0xff)];
    const v01 = lat[((iy + 1) & 0xff) * SIZE + ( ix      & 0xff)];
    const v11 = lat[((iy + 1) & 0xff) * SIZE + ((ix + 1) & 0xff)];

    const top    = v00 + ux * (v10 - v00);
    const bottom = v01 + ux * (v11 - v01);
    return top + uy * (bottom - top);
  };
}

// ---------------------------------------------------------------------------
// fBm (fractional Brownian motion) over value noise
// ---------------------------------------------------------------------------

/**
 * Generate one fBm sample at world position (wx, wy).
 *
 * @param {Function} noise   lattice noise fn
 * @param {number}   wx      world x (metres)
 * @param {number}   wy      world y (metres)
 * @param {number}   freq    base frequency
 * @param {number}   octaves
 * @param {number}   persistence
 * @param {number}   lacunarity
 * @returns {number}  value in roughly [-1, 1]
 */
function fbm(noise, wx, wy, freq, octaves, persistence, lacunarity) {
  let value = 0;
  let amp   = 1;
  let maxAmp = 0;
  let f  = freq;
  for (let o = 0; o < octaves; o++) {
    value  += noise(wx * f, wy * f) * amp;
    maxAmp += amp;
    amp    *= persistence;
    f      *= lacunarity;
  }
  return value / maxAmp;  // normalised to ~[-1, 1]
}

// ---------------------------------------------------------------------------
// Zone thresholds (relative to amplitude)
// ---------------------------------------------------------------------------

// Thresholds are fractions of amplitude above water_level_m.
const ZONE_SAND_H   = 1.5;   // below this → SAND (beach)
const ZONE_GRASS_H  = 8.0;   // below this → GRASS
const ZONE_GRAVEL_H = 18.0;  // below this → GRAVEL
// above → ROCKS

const ZONE = Object.freeze({ GRASS: 0, SAND: 1, WATER: 2, GRAVEL: 3, ROCKS: 4 });

function zoneFromHeight(h, waterLevel) {
  const above = h - waterLevel;
  if (above <= 0)          return ZONE.WATER;
  if (above < ZONE_SAND_H)  return ZONE.SAND;
  if (above < ZONE_GRASS_H) return ZONE.GRASS;
  if (above < ZONE_GRAVEL_H)return ZONE.GRAVEL;
  return ZONE.ROCKS;
}

// ---------------------------------------------------------------------------
// generateTerrain — pure function, returns new typed arrays
// ---------------------------------------------------------------------------

/**
 * Generate heights and zones for a MapDoc's grid.
 *
 * Does NOT mutate doc.  Returns new typed arrays so the caller can diff/undo.
 *
 * @param {import('./map-doc.js').MapDoc} doc
 * @param {Partial<typeof DEFAULT_PROC_PARAMS>} params
 * @returns {{ heights: Float32Array, zones: Uint8Array, water_level_m: number }}
 */
export function generateTerrain(doc, params = {}) {
  const p = { ...DEFAULT_PROC_PARAMS, ...params };

  const {
    seed, frequency, octaves, persistence, lacunarity, amplitude,
    water_level_m, flatten_beach, zone_auto,
  } = p;

  const noise = makeNoiseLattice(seed);

  const { cols, rows, spacing_m, width_m, height_m } = doc;
  const halfW = width_m  / 2;
  const halfH = height_m / 2;

  const count   = cols * rows;
  const heights = new Float32Array(count);
  // With auto zoning off, rerolling the terrain must preserve the user's
  // painted surface map. Copy it so the preview remains independent.
  const zones = !zone_auto && doc.zones ? doc.zones.slice() : new Uint8Array(count);

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      // World position centred on origin.
      const wx = -halfW + c * spacing_m;
      const wy = -halfH + r * spacing_m;  // note: row 0 = south edge

      let h = fbm(noise, wx, wy, frequency, octaves, persistence, lacunarity);
      // h ∈ [-1, 1] → scale to [0, amplitude] then shift by water_level
      h = water_level_m + (h + 1) * 0.5 * amplitude;

      // Beach flattening: gently compress cells just above water into a shallow
      // slope so lakes have natural shorelines rather than cliff edges.
      if (flatten_beach) {
        const above = h - water_level_m;
        if (above > 0 && above < 3.0) {
          // Ease function: compress the 0–3 m band to 0–1.2 m
          h = water_level_m + above * above * (1.2 / 9);
        }
      }

      heights[r * cols + c] = h;

      if (zone_auto) {
        zones[r * cols + c] = zoneFromHeight(h, water_level_m);
      }
    }
  }

  return { heights, zones, water_level_m };
}

// ---------------------------------------------------------------------------
// applyProcGen — mutates doc in-place, returns doc (for chaining)
// ---------------------------------------------------------------------------

/**
 * Run the generator and write the result directly into `doc`.
 * Also updates doc.water_level_m from params.
 *
 * @param {import('./map-doc.js').MapDoc} doc
 * @param {Partial<typeof DEFAULT_PROC_PARAMS>} params
 * @returns {import('./map-doc.js').MapDoc}  the same doc, mutated
 */
export function applyProcGen(doc, params = {}) {
  const { heights, zones, water_level_m } = generateTerrain(doc, params);
  doc.heights.set(heights);
  doc.zones.set(zones);
  doc.water_level_m = water_level_m;
  return doc;
}
