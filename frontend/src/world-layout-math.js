/**
 * Pure geometry/math helpers for world layout.
 *
 * No Three.js, no DOM, no external state — safe to import and test in isolation.
 * Extracted from world-layout.js; re-imported there so behaviour is unchanged.
 */

/**
 * World-space (three.js frame) position of a pole-local anchor point,
 * computed analytically — avoids needing a matrix-world update before
 * the scene has been rendered.
 *
 * Physics frame: x east, y north, z up.
 * Three frame:   x east, y up, z south (= -py).
 *
 * @param {{ px: number, py: number, z: number, yaw: number }} placement
 *   World physics coordinates of the pole base and its yaw rotation.
 * @param {[number, number, number]} localAnchor  [ax, ay, az] in pole-local space.
 * @returns {[number, number, number]}  [worldX, worldY, worldZ] in three frame.
 */
export function anchorWorld(placement, [ax, ay, az]) {
  const { px, py, z, yaw } = placement;
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return [px + ax * c + az * s, z + ay, -py + (-ax * s + az * c)];
}

/**
 * Scale a seeded RNG sample to the closed interval [lo, hi].
 *
 * @param {() => number} rng  A function returning a value in [0, 1].
 * @param {number} lo         Lower bound (inclusive).
 * @param {number} hi         Upper bound (inclusive when rng()===1).
 * @returns {number}
 */
export function range(rng, lo, hi) {
  return lo + rng() * (hi - lo);
}

/**
 * Create a bilinear height-lookup closure from a terrain descriptor.
 *
 * Supports both the current field names (cols / width_m) and the legacy
 * aliases used by older builds (samples / size_m).
 *
 * @param {{ cols?: number, samples?: number, spacing_m: number,
 *            width_m?: number, size_m?: number, heights: Float32Array }} terrain
 * @returns {(x: number, y: number) => number}  Physics-frame (x, y) → ground z.
 */
export function makeGroundHSampler(terrain) {
  const n    = terrain.cols    ?? terrain.samples;   // compat: old builds used samples
  const sp   = terrain.spacing_m;
  const size = terrain.width_m ?? terrain.size_m;
  const { heights } = terrain;
  const half = size / 2;
  const halfH = (terrain.height_m ?? size) / 2;
  const rows = terrain.rows ?? n;
  return (x, y) => {
    const fx = Math.min(Math.max((x + half) / sp, 0), n - 1.001);
    const fy = Math.min(Math.max((y + halfH) / sp, 0), rows - 1.001);
    const ix = Math.floor(fx), iy = Math.floor(fy);
    const tx = fx - ix, ty = fy - iy;
    const h00 = heights[iy * n + ix],     h10 = heights[iy * n + ix + 1];
    const h01 = heights[(iy + 1) * n + ix], h11 = heights[(iy + 1) * n + ix + 1];
    return (h00 * (1 - tx) + h10 * tx) * (1 - ty) + (h01 * (1 - tx) + h11 * tx) * ty;
  };
}
