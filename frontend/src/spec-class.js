// spec-class.js — drone spec-class bucket logic for the race leaderboard.
//
// Maps a drone's prop diameter (in metres, from props.diameter_m in the drone
// JSON) to a named spec class used to segregate leaderboard entries so a 5-inch
// quad doesn't compete against a tiny-whoop.
//
// Classes (aligned with common FPV event categories):
//   Tiny-Whoop     — prop < 50 mm   (< 0.050 m)
//   Micro          — prop 50–99 mm  (0.050–0.099 m)  [toothpick / 3-inch class]
//   5-inch         — prop 100–139 mm (0.100–0.139 m)
//   6–7 inch       — prop 140–199 mm (0.140–0.199 m)
//   Open           — prop ≥ 200 mm  (≥ 0.200 m)      [10-inch / cinematic]
//
// The special value 'All' is used in the UI to mean "show all classes".

/** Ordered list of spec classes (also used to populate the UI selector). */
export const SPEC_CLASSES = ['All', 'Tiny-Whoop', 'Micro', '5-inch', '6-7inch', 'Open'];

/**
 * Derive the spec class for a prop diameter given in METRES.
 *
 * @param {number} diameterM  props.diameter_m from the drone JSON.
 * @returns {string}  One of: 'Tiny-Whoop' | 'Micro' | '5-inch' | '6-7inch' | 'Open'
 *                   Returns 'Open' for invalid / unknown input.
 */
export function classForPropDiameter(diameterM) {
  if (typeof diameterM !== 'number' || !Number.isFinite(diameterM) || diameterM <= 0) {
    return 'Open'; // safe fallback
  }
  if (diameterM < 0.050)  return 'Tiny-Whoop';
  if (diameterM < 0.100)  return 'Micro';
  if (diameterM < 0.140)  return '5-inch';
  if (diameterM < 0.200)  return '6-7inch';
  return 'Open';
}

/**
 * Derive the spec class from a full drone config object (the shape returned by
 * getDroneConfig() in main.js, sourced from frontend/drones/*.json).
 *
 * @param {object|null|undefined} config  Drone config; may be null/undefined.
 * @returns {string}  Spec class string; falls back to 'Open' for unknown shapes.
 */
export function classForDrone(config) {
  if (!config || typeof config !== 'object') return 'Open';
  const d = config.props && typeof config.props.diameter_m === 'number'
    ? config.props.diameter_m
    : NaN;
  return classForPropDiameter(d);
}

/**
 * Filter a leaderboard entry array to only those matching a given spec class.
 * Passing 'All' returns the full list unmodified.
 * Entries that carry no specClass are shown for ANY filter value (they pre-date
 * stamping and we don't want to silently hide existing personal bests).
 *
 * @param {Array<{specClass?: string}>} entries
 * @param {string} specClass  Target class or 'All'.
 * @returns {Array}  Filtered (or full) entry list.
 */
export function filterBySpecClass(entries, specClass) {
  if (!Array.isArray(entries)) return [];
  if (!specClass || specClass === 'All') return entries;
  return entries.filter(e => !e.specClass || e.specClass === specClass);
}
