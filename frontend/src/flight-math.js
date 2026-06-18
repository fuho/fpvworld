/**
 * flight-math.js — pure flight / physics math helpers
 *
 * No DOM, no WASM, no module-level side effects. Every export here is a
 * stateless function of its arguments so it can be imported and unit-tested
 * by vitest without any WASM or browser globals being present.
 *
 * Extraction source: main.js (speedMag was inline there; radToDeg is the
 * conventional form of the `* (180 / Math.PI)` literal scattered across the
 * codebase).
 */

/**
 * 3-D speed magnitude from a physics velocity vector `{x, y, z}`.
 * Guards each component against `undefined` / `null` (falls back to 0) to
 * match the legacy call-sites in main.js and keep the caller guard-free.
 *
 * @param {{ x?: number, y?: number, z?: number } | null | undefined} v
 * @returns {number}
 */
export function speedMag(v) {
  if (!v) return 0;
  return Math.sqrt((v.x || 0) ** 2 + (v.y || 0) ** 2 + (v.z || 0) ** 2);
}

/**
 * Convert radians to degrees.
 * Centralises the `* (180 / Math.PI)` literal that appears in main.js,
 * ui.js, and osd.js so the intent is clear at each call-site.
 *
 * @param {number} rad
 * @returns {number}
 */
export function radToDeg(rad) {
  return rad * (180 / Math.PI);
}
