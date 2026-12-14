/**
 * Pure geometry helpers extracted from world-layout.js.
 * No external dependencies — safe to import and test in isolation.
 */

/**
 * XY bounding half-extents of an asset from its own colliders (physics
 * local frame) — the footprint used for terrain sampling.
 */
export function footprintOf(asset) {
  let hx = 0.5, hy = 0.5;
  for (const c of asset.colliders ?? []) {
    if (c.type === 'capsule' || c.type === 'cylinder') {
      hx = Math.max(hx, Math.abs(c.a[0]) + c.radius, Math.abs(c.b[0]) + c.radius);
      hy = Math.max(hy, Math.abs(c.a[1]) + c.radius, Math.abs(c.b[1]) + c.radius);
    } else if (c.type === 'sphere') {
      hx = Math.max(hx, Math.abs(c.center[0]) + c.radius);
      hy = Math.max(hy, Math.abs(c.center[1]) + c.radius);
    } else if (c.type === 'box') {
      hx = Math.max(hx, Math.abs(c.center[0]) + c.half[0]);
      hy = Math.max(hy, Math.abs(c.center[1]) + c.half[1]);
    }
  }
  return { hx, hy };
}

/**
 * Resample a polyline at ~`step` m spacing (keeps corners, smooths joins).
 */
export function resample(waypoints, step = 3) {
  const out = [waypoints[0]];
  for (let i = 1; i < waypoints.length; i++) {
    const [ax, ay] = waypoints[i - 1], [bx, by] = waypoints[i];
    const len = Math.hypot(bx - ax, by - ay);
    // Coincident consecutive waypoints (len === 0) would otherwise emit a
    // duplicate point; downstream ribbon/dash consumers then see segLen=0,
    // spin in `while (walked < segLen)` (step stays 0, walked never advances)
    // and compute t = walked/0 = NaN geometry vertices. Skip the dead segment.
    if (len === 0) continue;
    const n = Math.max(1, Math.round(len / step));
    for (let k = 1; k <= n; k++) {
      out.push([ax + (bx - ax) * (k / n), ay + (by - ay) * (k / n)]);
    }
  }
  return out;
}
