// Construct a road bed on a COPY of the source heightfield. All distances,
// including the profile constraint, are in metres in the physics XY plane.
import { makeGroundHSampler } from './world-layout-math.js';

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const ease = t => t * t * (3 - 2 * t);
const MAX_GRADE = 0.16;
export const PAVEMENT = 0.07;

// Couple nearby runs at junctions. Without this a minor road could end
// several metres above the through route after cutting through a ridge.
function profiles(roads, ground, ceilingAt) {
  const edges = [], nodes = [], cells = new Map(), paths = [];
  const key = (i, j) => i * 65536 + j;
  for (const road of roads) {
    for (const [k, pts] of road.dryRuns.entries()) {
      if (pts.length < 2) continue;
      const path = [];
      paths.push({ path, width: road.width });
      for (const [i, [x, y]] of pts.entries()) {
        const deck = i === 0 ? road.bridges[k - 1] : i === pts.length - 1 ? road.bridges[k] : null;
        const z = deck ? deck.deckTop - PAVEMENT : ground(x, y);
        // Village lanes anchor the longitudinal profile to local plots.
        const anchor = road.lane && Math.abs(i - pts.length / 2) <= 1;
        const p = {
          x, y, z, path, low: anchor ? z : Infinity, high: anchor ? z : -Infinity,
          min: deck ? z : -Infinity, max: deck ? z : ceilingAt?.(x, y) ?? Infinity,
        };
        const a = path.at(-1);
        if (a) edges.push([a, p, Math.hypot(x - a.x, y - a.y) * MAX_GRADE]);
        const cx = Math.floor(x / 5), cy = Math.floor(y / 5);
        for (let u = cx - 1; u <= cx + 1; u++) for (let v = cy - 1; v <= cy + 1; v++) {
          const bucket = cells.get(key(u, v));
          if (!bucket) continue;
          for (const b of bucket) {
            if (b.path === path) continue;
            const dist = Math.hypot(x - b.x, y - b.y);
            if (dist < 5) edges.push([b, p, dist * 0.035]);
          }
        }
        const cell = key(cx, cy);
        if (!cells.has(cell)) cells.set(cell, []);
        cells.get(cell).push(p);
        nodes.push(p);
        path.push(p);
      }
    }
  }

  // The lower and upper envelopes are the steepest allowable descents
  // from peaks and ascents from valleys. Their mean balances cut and fill.
  // Propagate bridge constraints separately so a deck never gets averaged down.
  for (const p of nodes) p.lo = p.hi = p.z;
  function relax(a, b, d) {
    // Bridge approaches can run beside a lane for several metres. For
    // fixed deck heights use actual distance even across those links.
    const span = a.path === b.path ? d : Math.hypot(a.x - b.x, a.y - b.y) * MAX_GRADE;
    if (b.lo <= a.lo + d && b.hi >= a.hi - d && b.low <= a.low + d &&
        b.high >= a.high - d && b.min >= a.min - span && b.max <= a.max + span) return false;
    b.lo = Math.min(b.lo, a.lo + d);
    b.hi = Math.max(b.hi, a.hi - d);
    b.low = Math.min(b.low, a.low + d);
    b.high = Math.max(b.high, a.high - d);
    b.min = Math.max(b.min, a.min - span);
    b.max = Math.min(b.max, a.max + span);
    return true;
  }
  let changed = true;
  for (let pass = 0; changed && pass < nodes.length; pass++) {
    changed = false;
    for (const [a, b, d] of edges) if (relax(a, b, d)) changed = true;
    for (let i = edges.length - 1; i >= 0; i--) {
      const [a, b, d] = edges[i];
      if (relax(b, a, d)) changed = true;
    }
  }
  for (const p of nodes) {
    // When two villages are too close for the elevation difference,
    // share the shortfall between them. Bridge seats take precedence.
    const z = p.high > p.low ? (p.high + p.low) / 2 : clamp((p.lo + p.hi) / 2, p.high, p.low);
    p.z = clamp(z, p.min, p.max);
  }
  // Round the changes of gradient without moving deck seats.
  for (let pass = 0; pass < 8; pass++) {
    for (const { path } of paths) {
      for (let i = 1; i + 1 < path.length; i++) {
        const p = path[i];
        p.next = clamp((path[i - 1].z + 2 * p.z + path[i + 1].z) / 4, p.min, p.max);
      }
      for (let i = 1; i + 1 < path.length; i++) path[i].z = path[i].next;
    }
  }
  return paths;
}

export function gradeRoads(terrain, roads, { northFirst = false, protectedAt = null, ceilingAt = null } = {}) {
  if (!roads?.length || !terrain?.heights) return terrain;
  const { cols, rows, spacing_m: sp, width_m, height_m, water_level_m: water } = terrain;
  if (!cols || !rows || !sp || terrain.heights.length !== rows * cols) return terrain;
  const source = terrain.heights, heights = source.slice();
  const hx = width_m / 2, hy = height_m / 2, sign = northFirst ? -1 : 1;
  const sample = makeGroundHSampler(terrain);
  const runs = profiles(roads, (x, y) => sample(x, sign * y), ceilingAt);
  const nearest = new Float32Array(source.length).fill(Infinity);

  for (const { path, width } of runs) {
    // Include the terrain cells supporting the asphalt edges. Beyond the
    // bench, blend back to natural terrain to form cut and fill batters.
    const flat = width / 2 + 1.15 * sp;
    const reach = flat + Math.max(3, sp * 1.75);
    for (let k = 1; k < path.length; k++) {
      const a = path[k - 1], b = path[k];
      const dx = b.x - a.x, dy = b.y - a.y, len2 = dx * dx + dy * dy;
      if (len2 < 1e-10) continue;
      const x0 = Math.max(0, Math.ceil((Math.min(a.x, b.x) - reach + hx) / sp));
      const x1 = Math.min(cols - 1, Math.floor((Math.max(a.x, b.x) + reach + hx) / sp));
      const y0 = Math.max(0, Math.ceil((Math.min(sign * a.y, sign * b.y) - reach + hy) / sp));
      const y1 = Math.min(rows - 1, Math.floor((Math.max(sign * a.y, sign * b.y) + reach + hy) / sp));
      for (let row = y0; row <= y1; row++) for (let col = x0; col <= x1; col++) {
        const i = row * cols + col, x = col * sp - hx, y = sign * (row * sp - hy);
        const t = clamp(((x - a.x) * dx + (y - a.y) * dy) / len2, 0, 1);
        const d2 = (x - a.x - t * dx) ** 2 + (y - a.y - t * dy) ** 2;
        if (d2 >= reach * reach || d2 >= nearest[i]) continue;
        if (source[i] < water || protectedAt?.(x, y, i)) continue;
        nearest[i] = d2;
        const d = Math.sqrt(d2);
        const weight = ease(clamp((reach - d) / (reach - flat), 0, 1));
        const z = Math.max(water ?? -Infinity, a.z + t * (b.z - a.z) - 0.015 * Math.min(d, width / 2));
        heights[i] = source[i] + weight * (z - source[i]);
      }
    }
  }
  return { ...terrain, heights };
}
