// Terrain routing and geometry for island roads. Coordinates are physics metres.
import { riverTangentAt } from './rivers.js';

/**
 * Build a unified water-detection helper across sea level, inland lakes, and
 * any traced river polyline.
 */
export function createWaterQuery({
  groundH,
  waterLevel = -1.0,
  lakes = [],
  river = null,
  riverWidthAt = null,
  seaMargin = 0.22,
} = {}) {
  const normLakes = (lakes || []).map((l) => ({
    cx: l.cx,
    cy: l.cy,
    radius: l.radius ?? l.radius_m ?? 10,
    surfaceZ: l.surfaceZ ?? l.surface_z ?? 0,
  }));

  // Project onto each reach. River vertices can be six metres apart.
  const reaches = (river?.pts ?? []).slice(1).map(([x, y], i) => {
    const [ax, ay] = river.pts[i];
    const dx = x - ax, dy = y - ay;
    const width = j => riverWidthAt?.(j, river.pts.length) ?? 5;
    return { ax, ay, dx, dy, len2: dx * dx + dy * dy || 1, w: width(i), dw: width(i+1) - width(i) };
  });
  function nearestRiver(x, y) {
    let index = -1, best = Infinity, fraction = 0;
    for (let i = 0; i < reaches.length; i++) {
      const { ax, ay, dx, dy, len2 } = reaches[i];
      const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / len2));
      const d2 = (x - ax - dx * t) ** 2 + (y - ay - dy * t) ** 2;
      if (d2 < best) { index = i; best = d2; fraction = t; }
    }
    if (index < 0) return { i: -1, d: Infinity, w: 0 };
    const reach = reaches[index];
    return {
      i: index, d: Math.sqrt(best), w: reach.w + fraction * reach.dw,
      z: river.zs[index] * (1 - fraction) + river.zs[index + 1] * fraction,
    };
  }

  function waterAt(x, y) {
    const h = groundH ? groundH(x, y) : 0;
    // Inland lakes / ponds
    for (let i = 0; i < normLakes.length; i++) {
      const l = normLakes[i];
      const d = Math.hypot(x - l.cx, y - l.cy);
      if (d <= l.radius + 1.2 && h < l.surfaceZ + 0.35) {
        return { wet: true, kind: 'lake', surfaceZ: l.surfaceZ, depth: Math.max(0.2, l.surfaceZ - h), groundZ: h };
      }
    }
    // River channel
    if (river && river.pts && river.pts.length > 0) {
      const nr = nearestRiver(x, y);
      if (nr.i >= 0 && nr.d < nr.w * 0.5 + 0.8 && h < nr.z + 0.6) {
        const rz = nr.z;
        return { wet: true, kind: 'river', surfaceZ: rz, depth: Math.max(0.2, rz - h), groundZ: h };
      }
    }
    // Ocean / coastal cove
    if (h < waterLevel + seaMargin) {
      return { wet: true, kind: 'sea', surfaceZ: waterLevel, depth: Math.max(0, waterLevel - h), groundZ: h };
    }
    return { wet: false, kind: 'dry', surfaceZ: waterLevel, depth: 0, groundZ: h };
  }

  function isDry(x, y, extraClearance = 0) {
    const w = waterAt(x, y);
    if (w.wet) return false;
    if (extraClearance > 0 && w.groundZ < waterLevel + seaMargin + extraClearance) return false;
    return true;
  }

  return { waterAt, isDry, nearestRiver, waterLevel, lakes: normLakes };
}

/**
 * Ramer-Douglas-Peucker simplification to clean up raw A* grid paths into
 * minimal anchor waypoints before Catmull-Rom spline smoothing.
 */
export function simplifyPolyline(pts, epsilon = 4.5) {
  if (!pts || pts.length <= 2) return pts ? pts.slice() : [];
  let maxDist = 0;
  let idx = 0;
  const [ax, ay] = pts[0];
  const [bx, by] = pts[pts.length - 1];
  const dx = bx - ax, dy = by - ay;
  const lenSq = dx * dx + dy * dy;

  for (let i = 1; i < pts.length - 1; i++) {
    const [px, py] = pts[i];
    let d;
    if (lenSq < 1e-8) {
      d = Math.hypot(px - ax, py - ay);
    } else {
      const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
      d = Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
    }
    if (d > maxDist) { maxDist = d; idx = i; }
  }

  if (maxDist > epsilon) {
    const left = simplifyPolyline(pts.slice(0, idx + 1), epsilon);
    const right = simplifyPolyline(pts.slice(idx), epsilon);
    return [...left.slice(0, -1), ...right];
  }
  return [pts[0], pts[pts.length - 1]];
}

/**
 * Subdivide long edges while retaining the exact endpoints of each edge.
 */
export function resamplePolyline(pts, stepM = 2.5) {
  if (!pts || pts.length < 2) return pts ? pts.slice() : [];
  const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1];
    const [bx, by] = pts[i];
    const dist = Math.hypot(bx - ax, by - ay);
    if (dist < 1e-4) continue;
    const n = Math.max(1, Math.round(dist / stepM));
    for (let k = 1; k <= n; k++) {
      const t = k / n;
      out.push([ax + (bx - ax) * t, ay + (by - ay) * t]);
    }
  }
  return out;
}

/**
 * Centripetal Catmull-Rom spline smoothing (alpha = 0.5).
 * Preserve the control points so cross streets meet at the same coordinates.
 */
export function smoothRoadSpline(waypoints, { stepM = 2.5, alpha = 0.5 } = {}) {
  if (!waypoints || waypoints.length < 2) return waypoints ? waypoints.slice() : [];
  // Deduplicate consecutive identical points
  const ctrl = [waypoints[0]];
  for (let i = 1; i < waypoints.length; i++) {
    const prev = ctrl[ctrl.length - 1];
    if (Math.hypot(waypoints[i][0] - prev[0], waypoints[i][1] - prev[1]) > 0.25) {
      ctrl.push(waypoints[i]);
    }
  }
  if (ctrl.length < 2) return ctrl;
  if (ctrl.length === 2) return resamplePolyline(ctrl, stepM);

  // Phantom mirrored endpoints so tangent starts/ends straight into intersections
  const first = [2 * ctrl[0][0] - ctrl[1][0], 2 * ctrl[0][1] - ctrl[1][1]];
  const last = [
    2 * ctrl[ctrl.length - 1][0] - ctrl[ctrl.length - 2][0],
    2 * ctrl[ctrl.length - 1][1] - ctrl[ctrl.length - 2][1],
  ];
  const ext = [first, ...ctrl, last];

  const dense = [ctrl[0]];
  const knot = (ti, p0, p1) => ti + Math.pow(Math.max(1e-4, Math.hypot(p1[0] - p0[0], p1[1] - p0[1])), alpha);

  for (let i = 1; i < ext.length - 2; i++) {
    const p0 = ext[i - 1], p1 = ext[i], p2 = ext[i + 1], p3 = ext[i + 2];
    const segLen = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
    const steps = Math.max(4, Math.ceil(segLen / Math.max(1.2, stepM * 0.65)));

    const t0 = 0;
    const t1 = knot(t0, p0, p1);
    const t2 = knot(t1, p1, p2);
    const t3 = knot(t2, p2, p3);

    for (let s = 1; s <= steps; s++) {
      const t = t1 + (t2 - t1) * (s / steps);
      const blend = (a, b, ta, tb) => {
        const denom = Math.max(1e-6, tb - ta);
        const w1 = (tb - t) / denom;
        const w2 = (t - ta) / denom;
        return [a[0] * w1 + b[0] * w2, a[1] * w1 + b[1] * w2];
      };
      const A1 = blend(p0, p1, t0, t1);
      const A2 = blend(p1, p2, t1, t2);
      const A3 = blend(p2, p3, t2, t3);
      const B1 = blend(A1, A2, t0, t2);
      const B2 = blend(A2, A3, t1, t3);
      dense.push(blend(B1, B2, t1, t2));
    }
  }
  return resamplePolyline(dense, stepM);
}

/**
 * Route a terrain- and water-aware road between `start` and `end` using 8-way
 * A* over the heightfield.
 *
 * `style` ∈ [0, 1]:
 *   0.0 = Organic European (strongly follows elevation contours, avoids hills & water)
 *   0.5 = Blended (gentle contour-following rural roads, clean direct hubs)
 *   1.0 = Planned / Grid (straighter corridors, mild slope tolerance)
 */
export function routeTerrainRoad(start, end, {
  groundH,
  waterQuery,
  style = 0.5,
  gridStep = 10,
  maxExpand = 900,
  bounds = 240,
  allowBridge = true,
  clearance = 0,
  blocked = null,
  bridgeInlets = false,
  sideSlopeWeight = 0,
} = {}) {
  const [sx, sy] = start;
  const [ex, ey] = end;
  const directDist = Math.hypot(ex - sx, ey - sy);
  if (directDist < gridStep * 1.4) return [start, end];

  const s = Math.max(0, Math.min(1, style));
  // Slope weight: organic (0) heavily favors flat contours; planned (1) tolerates hills
  const slopeWeight = 5.0 * (1 - s * 0.72);
  // Straightness bonus for planned mode (small preference for cardinal/grid axes)
  const gridBias = 0.12 * s;

  const toCell = (x, y) => [Math.round(x / gridStep), Math.round(y / gridStep)];
  const toWorld = (gx, gy) => [gx * gridStep, gy * gridStep];
  const keyOf = (gx, gy) => `${gx},${gy}`;

  const [sgx, sgy] = toCell(sx, sy);
  const [egx, egy] = toCell(ex, ey);
  if (sgx === egx && sgy === egy) return [start, end];

  const gScore = new Map();
  const cameFrom = new Map();
  const closed = new Set();
  const startKey = keyOf(sgx, sgy);
  const endKey = keyOf(egx, egy);
  gScore.set(startKey, 0);

  // Small binary heap priority queue
  const heap = [{ k: startKey, gx: sgx, gy: sgy, f: directDist }];
  const push = (item) => {
    heap.push(item);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heap[p].f <= heap[i].f) break;
      [heap[p], heap[i]] = [heap[i], heap[p]];
      i = p;
    }
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop();
    if (heap.length > 0) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1, r = l + 1;
        let sm = i;
        if (l < heap.length && heap[l].f < heap[sm].f) sm = l;
        if (r < heap.length && heap[r].f < heap[sm].f) sm = r;
        if (sm === i) break;
        [heap[i], heap[sm]] = [heap[sm], heap[i]];
        i = sm;
      }
    }
    return top;
  };

  const DIRS = [
    [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
    [1, 1, Math.SQRT2], [-1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, -1, Math.SQRT2],
  ];

  let expanded = 0;

  while (heap.length > 0 && expanded < maxExpand) {
    const cur = pop();
    if (closed.has(cur.k)) continue;
    closed.add(cur.k);
    expanded++;

    if (cur.k === endKey) break;

    const [cx, cy] = toWorld(cur.gx, cur.gy);
    const ch = groundH ? groundH(cx, cy) : 0;
    const curG = gScore.get(cur.k);

    for (const [dx, dy, distMul] of DIRS) {
      const ngx = cur.gx + dx, ngy = cur.gy + dy;
      const [nx, ny] = toWorld(ngx, ngy);
      if (Math.abs(nx) > bounds || Math.abs(ny) > bounds) continue;
      const nk = keyOf(ngx, ngy);
      if (closed.has(nk) || blocked?.(nx, ny)) continue;

      const stepDist = gridStep * distMul;
      let edgeCost = stepDist * (distMul > 1.1 ? (1 + gridBias) : 1);

      // Discourage long detours and switchbacks for modest elevation savings.
      const deviation = Math.abs((nx - sx) * (ey - sy) - (ny - sy) * (ex - sx)) / directDist;
      edgeCost += stepDist * (deviation / (24 - 10 * s)) ** 2;

      const nh = groundH ? groundH(nx, ny) : 0;
      const slope = Math.abs(nh - ch) / stepDist;
      edgeCost += stepDist * slope * slope * slopeWeight * 3.0 + stepDist * slope * slopeWeight * 0.4;
      if (groundH && sideSlopeWeight > 0) {
        const px = -dy / distMul * 4.0, py = dx / distMul * 4.0;
        const sideSlope = Math.abs(groundH(nx + px, ny + py) - groundH(nx - px, ny - py)) / 8.0;
        edgeCost += stepDist * sideSlope * sideSlope * slopeWeight * sideSlopeWeight;
      }

      if (waterQuery) {
        const w = waterQuery.waterAt(nx, ny);
        if (w.wet) {
          if (!allowBridge || (!bridgeInlets && w.kind !== 'river')) continue;
          edgeCost += stepDist * 2.4;
        } else if (clearance && [[clearance, 0], [-clearance, 0], [0, clearance], [0, -clearance]]
          .some(([ox, oy]) => !waterQuery.isDry(nx + ox, ny + oy))) {
          edgeCost += stepDist * 1.8;
        }
      }

      const ng = curG + edgeCost;
      const prevG = gScore.get(nk);
      if (prevG === undefined || ng < prevG) {
        gScore.set(nk, ng);
        cameFrom.set(nk, cur.k);
        const hEst = Math.hypot(ex - nx, ey - ny);
        push({ k: nk, gx: ngx, gy: ngy, f: ng + hEst });
      }
    }
  }

  // Never join an incomplete search to the destination by an unchecked
  // straight segment. The caller can retry with a different resolution.
  if (!closed.has(endKey)) return [];
  const raw = [];
  let k = endKey;
  while (k && k !== startKey) {
    const [gx, gy] = k.split(',').map(Number);
    raw.push(toWorld(gx, gy));
    k = cameFrom.get(k);
  }
  raw.push(start);
  raw.reverse();
  raw[raw.length - 1] = end;

  // Relax grid corners before fitting the curve. The two ends are fixed
  // graph nodes, shared by every road meeting at this junction.
  const controls = simplifyPolyline(raw, gridStep * 0.65);
  return controls.map((p, i) => {
    if (!i || i === controls.length - 1) return p;
    const a = controls[i - 1], b = controls[i + 1];
    const da = Math.hypot(a[0] - p[0], a[1] - p[1]);
    const db = Math.hypot(b[0] - p[0], b[1] - p[1]);
    const relaxed = p.map((v, j) => v * 0.6 + 0.4 * (a[j] * db + b[j] * da) / (da + db));
    return waterQuery && !waterQuery.isDry(...relaxed) ? p : relaxed;
  });
}

// Check the asphalt and both verges. The input must already be sampled at
// road mesh resolution. A failed crossing invalidates the whole connection.
export function splitRoadAtWater(pts, waterQuery, {
  groundH, halfWidth = 0, maxBridgeSpan = 44, minBridgeClearance = 1.45, gridSpacing = 0,
} = {}) {
  if (!pts || pts.length < 2) return { dryRuns: [], bridges: [] };
  if (!waterQuery) return { dryRuns: [pts], bridges: [] };
  const heights = pts.map(([x, y], i) => {
    const [tx, ty] = riverTangentAt(pts, i);
    let z = -Infinity;
    const steps = Math.ceil(halfWidth);
    for (let k = -steps; k <= steps; k++) {
      const offset = k * halfWidth / (steps || 1);
      const w = waterQuery.waterAt(x - ty * offset, y + tx * offset);
      if (w.wet) z = Math.max(z, w.surfaceZ);
    }
    return z;
  });
  // Verify that all 4 corners of the terrain heightfield cell enclosing the
  // bridge seat (centre and pavement edges) are dry so grading can raise the
  // abutment flush to deck height without altering any preserved water cell.
  function seatSupported(idx) {
    if (!(gridSpacing > 0)) return true;
    const [x, y] = pts[idx];
    const [tx, ty] = riverTangentAt(pts, idx);
    const edgeW = Math.min(1.0, Math.max(0, halfWidth - 1.2));
    for (const off of [-edgeW, 0, edgeW]) {
      const px = x - ty * off, py = y + tx * off;
      const x0 = Math.floor(px / gridSpacing) * gridSpacing;
      const y0 = Math.floor(py / gridSpacing) * gridSpacing;
      for (const gx of [x0, x0 + gridSpacing]) {
        for (const gy of [y0, y0 + gridSpacing]) {
          if (!waterQuery.isDry(gx, gy)) return false;
        }
      }
    }
    return true;
  }
  const dryRuns = [], bridges = [];
  const blocked = { dryRuns: [], bridges: [], blocked: true };
  let start = 0;
  for (let i = 0; i < pts.length; i++) {
    if (!Number.isFinite(heights[i])) continue;
    let a = i - 1;
    if (a <= start) return blocked;
    let waterZ = heights[i];
    // Merge short dry patches between wet samples into one crossing.
    while (i < pts.length && (Number.isFinite(heights[i]) ||
      heights.slice(i + 1, i + 5).some(Number.isFinite))) {
      waterZ = Math.max(waterZ, heights[i++]);
    }
    if (i >= pts.length - 1) return blocked;
    // Step seats back onto fully dry heightfield cells when a preserved water
    // corner would otherwise pull down the bilinear ground under the deck end.
    while (a > start + 1 && !seatSupported(a)) a--;
    while (i < pts.length - 2 && !seatSupported(i)) i++;
    const entry = pts[a], exit = pts[i];
    const dx = exit[0] - entry[0], dy = exit[1] - entry[1];
    const span = Math.hypot(dx, dy);
    if (span > maxBridgeSpan || span < 1) return blocked;
    const yaw = Math.atan2(dy, dx);
    const cx = (entry[0] + exit[0]) / 2, cy = (entry[1] + exit[1]) / 2;
    let deckTop = waterZ + minBridgeClearance;
    // A straight deck can cut across a higher bank than the original curve.
    for (let k = 0; k <= Math.ceil(span); k++) {
      const t = k / Math.ceil(span);
      for (const side of [-1, 0, 1]) {
        const x = entry[0] + t * dx - dy / span * halfWidth * side;
        const y = entry[1] + t * dy + dx / span * halfWidth * side;
        const w = waterQuery.waterAt(x, y);
        if (w.wet) waterZ = Math.max(waterZ, w.surfaceZ);
        deckTop = Math.max(deckTop, waterZ + minBridgeClearance, (groundH?.(x, y) ?? w.groundZ) + 0.15);
      }
    }
    const zBase = waterZ - 0.8;
    const deckH = deckTop - zBase - 0.4;
    bridges.push({ entry, exit, cx, cy, span, yaw, waterZ, deckTop, zBase, deckH });
    dryRuns.push(pts.slice(start, a + 1));
    start = i;
  }
  dryRuns.push(pts.slice(start));
  return { dryRuns, bridges };
}

/**
 * Sample evenly spaced dry shoulder points offset laterally from a smooth road
 * (ideal for powerline pole runs and streetlights).
 */
export function offsetShoulderPath(pts, {
  offsetM = 4.2,
  spacingM = 24,
  side = 1,
  waterQuery = null,
} = {}) {
  if (!pts || pts.length < 2) return [];
  const out = [];
  let acc = spacingM * 0.5;

  const tangentAt = (idx) => {
    const a = pts[Math.max(0, idx - 1)];
    const b = pts[Math.min(pts.length - 1, idx + 1)];
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const l = Math.hypot(dx, dy) || 1;
    return [dx / l, dy / l];
  };

  for (let i = 1; i < pts.length; i++) {
    const seg = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    acc += seg;
    if (acc < spacingM && i < pts.length - 1) continue;
    acc = 0;

    const [tx, ty] = tangentAt(i);
    const nx = -ty, ny = tx;
    let cx = pts[i][0] + nx * offsetM * side;
    let cy = pts[i][1] + ny * offsetM * side;
    if (waterQuery && !waterQuery.isDry(cx, cy, 0.25)) {
      // Try opposite shoulder if preferred side dips toward water
      const altX = pts[i][0] - nx * offsetM * side;
      const altY = pts[i][1] - ny * offsetM * side;
      if (!waterQuery.isDry(altX, altY, 0.25)) continue;
      cx = altX;
      cy = altY;
    }
    out.push([cx, cy]);
  }
  return out;
}

/**
 * Shared earthwork-aware village lane selector. Compares candidate hubs,
 * headings, and lane lengths against terrain cut/fill depth, cross-slope,
 * water clearance, and viable buildable house plots.
 *
 * Used by both the Island world (16 hamlets) and Map Editor land-use planning
 * so village streets hug contours and sit on buildable benches rather than
 * carving deep mountain cuts.
 */
export function selectVillageLane({
  candidates,
  headings,
  lengths,
  groundH,
  isDry,
  isAllowed = null,
  lotAllowed = null,
  laneHalfW = 2.6,
  benchHalfW = 4.2,
  maxGrade = 0.16,
  lotSetback = 8.2,
  lotHalfW = 3.2,
  lotHalfD = 3.6,
  lotSpanMax = 2.0,
  preferredHub = null,
  preferredHeading = null,
  preferredLength = null,
  hubWeight = 0.22,
  minPlots = 1,
} = {}) {
  const angleDiff = (a, b) => {
    let d = Math.abs((a - b) % Math.PI);
    if (d > Math.PI / 2) d = Math.PI - d;
    return d;
  };

  let best = null;
  let bestScore = Infinity;

  for (const hub of candidates) {
    const [hx, hy] = hub;
    if (!isDry(hx, hy)) continue;
    if (isAllowed && !isAllowed(hx, hy)) continue;
    const zHub = groundH(hx, hy);
    const hubDist = preferredHub ? Math.hypot(hx - preferredHub[0], hy - preferredHub[1]) : 0;

    for (const heading of headings) {
      const c = Math.cos(heading), s = Math.sin(heading);
      const hDiff = preferredHeading != null ? angleDiff(heading, preferredHeading) : 0;

      for (const length of lengths) {
        const halfL = length * 0.5;
        const steps = Math.max(6, Math.ceil(length / 3.0));
        let ok = true;
        let maxCut = 0, maxFill = 0, cutFillSum = 0, crossSum = 0;
        let minZ = Infinity, maxZ = -Infinity;

        for (let i = 0; i <= steps; i++) {
          const t = -halfL + (length * i) / steps;
          const cx = hx + c * t, cy = hy + s * t;
          // Lane width dry & legal check
          for (const off of [-laneHalfW, 0, laneHalfW]) {
            const px = cx - s * off, py = cy + c * off;
            if (!isDry(px, py) || (isAllowed && !isAllowed(px, py))) { ok = false; break; }
          }
          if (!ok) break;

          const zc = groundH(cx, cy);
          if (zc < minZ) minZ = zc;
          if (zc > maxZ) maxZ = zc;
          // Grade-capped profile anchored near hub elevation
          const maxDelta = Math.abs(t) * maxGrade;
          const zRef = Math.max(zHub - maxDelta, Math.min(zHub + maxDelta, zc));
          const zL = groundH(cx - s * benchHalfW, cy + c * benchHalfW);
          const zR = groundH(cx + s * benchHalfW, cy - c * benchHalfW);
          const cross = Math.abs(zL - zR) / (2 * benchHalfW);
          crossSum += cross;

          for (const zs of [zc, zL, zR]) {
            const d = zs - zRef;
            if (d > maxCut) maxCut = d;
            if (-d > maxFill) maxFill = -d;
            cutFillSum += Math.abs(d);
          }
        }
        if (!ok) continue;

        // Count dry, flat house plots along both sides of this candidate lane
        let plots = 0;
        for (const frac of [-0.36, 0, 0.36]) {
          const t = frac * length;
          for (const side of [-1, 1]) {
            const bx = hx + c * t - s * (side * lotSetback);
            const by = hy + s * t + c * (side * lotSetback);
            if (lotAllowed && !lotAllowed(bx, by)) continue;
            let lotOk = true;
            let lo = Infinity, hi = -Infinity;
            for (const lx of [-lotHalfW, 0, lotHalfW]) {
              for (const ly of [-lotHalfD, 0, lotHalfD]) {
                const px = bx + c * lx - s * ly;
                const py = by + s * lx + c * ly;
                if (!isDry(px, py) || (isAllowed && !isAllowed(px, py))) { lotOk = false; break; }
                const h = groundH(px, py);
                if (h < lo) lo = h;
                if (h > hi) hi = h;
              }
              if (!lotOk) break;
            }
            if (lotOk && hi - lo <= lotSpanMax) plots++;
          }
        }
        if (plots < minPlots) continue;

        const peak = Math.max(maxCut, maxFill);
        const avgCross = crossSum / (steps + 1);
        const avgDev = cutFillSum / ((steps + 1) * 3);
        const relief = maxZ - minZ;
        const lenShortfall = preferredLength ? Math.max(0, preferredLength - length) : 0;

        // Strongly penalize deep peak cuts (>3 m) and steep cross-slope benches
        // while rewarding buildable house plots and staying near the requested area.
        const score =
          peak * peak * 12.0 +
          avgDev * 16.0 +
          avgCross * 34.0 +
          relief * 1.6 +
          (plots < 2 ? 32.0 : 0) -
          Math.min(plots, 5) * 4.5 +
          hubDist * hubWeight +
          hDiff * 1.4 +
          lenShortfall * 0.16;

        if (score < bestScore) {
          bestScore = score;
          best = { hub, heading, length, plots, peak, maxCut, maxFill, avgCross, relief, score };
        }
      }
    }
  }
  return best;
}
