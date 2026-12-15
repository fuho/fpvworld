/**
 * Drone mesh geometry helpers — pure functions extracted from renderer.js.
 *
 * These are stateless utilities for computing drone body geometry dimensions.
 * They have no DOM, WebGL, or class instance dependencies.
 */

/**
 * Physics-matching body-box height: inverts the drag silhouettes
 * (ax = d*h, ay = w*h, az = w*d) exactly like drone.rs body_box_m, with
 * the same wheelbase-relative clamps and fallback.
 *
 * @param {object} config - drone config object
 * @param {object} config.frame - frame config with wheelbase_m
 * @param {number} config.frame.wheelbase_m - wheelbase in metres
 * @param {number[]|undefined} config.drag_areas_m2 - optional [ax, ay, az] drag areas
 * @returns {number} body box height in metres
 */
export function bodyBoxHeight(config) {
  const wb = config.frame.wheelbase_m;
  const a = config.drag_areas_m2;
  let h = wb * 0.12;
  if (a && a[0] > 0 && a[1] > 0 && a[2] > 0) {
    h = Math.sqrt((a[0] * a[1]) / a[2]);
  }
  return Math.min(Math.max(h, wb * 0.08), wb * 0.6);
}

// Fore/aft dimension of the same contact box. A stretched custom airframe
// can have a narrower collision envelope than the decorative body mesh.
export function bodyBoxLength(config) {
  const wb = config.frame.wheelbase_m;
  const a = config.drag_areas_m2;
  const d = a && a[0] > 0 && a[1] > 0 && a[2] > 0
    ? Math.sqrt(a[0] * a[2] / a[1]) : wb * 0.85;
  return Math.min(Math.max(d, wb * 0.3), wb * 1.4);
}
