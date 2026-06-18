// ---------------------------------------------------------------------------
// Pure river geometry helpers (no THREE dependency).
//
// These were extracted from world-layout.js: they are standalone, side-effect
// free math utilities with no dependency on the rest of the layout pipeline.
// world-layout.js still imports them back in (the visual river mesh and the
// Rust physics splash OBBs share these formulas as a single source of truth),
// and rivers.test.js covers them directly.
// ---------------------------------------------------------------------------

/**
 * Width of the river channel at segment index `i` of `n` total segments.
 * The river widens from its source to its mouth.
 */
export function riverWidthAt(i, n) {
  return 4.5 + 6.5 * (i / Math.max(1, n - 1));
}

/**
 * Unit tangent of the river centerline at index `i` using centered differences.
 * `pts` is an array of [x, y] world-frame points.
 */
export function riverTangentAt(pts, i) {
  const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const l = Math.hypot(dx, dy) || 1;
  return [dx / l, dy / l];
}

/**
 * Build the river-segment OBB descriptors for the Rust physics splash layer.
 * `pts` is the smoothed centerline [[x,y],...], `zs` is the monotone-decreasing
 * surface elevation at each point.
 *
 * Returns an array of objects matching `RiverSegment` in rust/src/world.rs:
 *   { cx, cy, half_along, half_across, yaw_rad, surface_z }
 */
export function buildRiverSegmentsFromTrace(pts, zs) {
  return pts.map((pt, i) => {
    const [px, py] = pt;
    const [tx, ty] = riverTangentAt(pts, i);
    const w = riverWidthAt(i, pts.length);
    // Heading: atan2(tx, ty) maps flow vector to compass yaw (0 = north/+y).
    const yaw_rad = Math.atan2(tx, ty);
    // half_along: half the arc distance to adjacent points, plus 1 m overlap.
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(pts.length - 1, i + 1)];
    const half_along = (
      Math.hypot(px - prev[0], py - prev[1]) +
      Math.hypot(next[0] - px, next[1] - py)
    ) / 2 + 1.0;
    return { cx: px, cy: py, half_along, half_across: w / 2, yaw_rad, surface_z: zs[i] };
  });
}

/**
 * Minimum elevation drop (metres) between adjacent river points to count as a
 * waterfall. Points with a smaller drop are rendered as a smooth slope instead.
 */
export const WATERFALL_DROP_THRESHOLD_M = 0.8;

/**
 * Find waterfall locations in the river trace. Returns an array of
 * { x, y, dropM } objects, one per detected waterfall, in downstream order.
 *
 * `pts` is [[x,y],...], `zs` is the monotone-decreasing surface height array.
 */
export function findWaterfalls(pts, zs) {
  const result = [];
  for (let i = 1; i < pts.length; i++) {
    const drop = zs[i - 1] - zs[i];
    if (drop >= WATERFALL_DROP_THRESHOLD_M) {
      result.push({ x: pts[i][0], y: pts[i][1], dropM: drop });
    }
  }
  return result;
}
