import { compute_racing_line_wasm } from '@wasm/fpv_physics.js';
import { isTurnMarker, leftVector } from './gate-types.js';

// Optimal racing-line analyzer (toggleable overlay, B4).
//
// Given the ordered race gates and the active drone's performance limits, this
// builds a smooth path through the gate sequence and estimates a speed profile
// along it, then hands the renderer a ribbon to draw — REUSING the predicted-
// trajectory ribbon machinery (renderer.setRacingLine, which shares the band
// builder with renderer.setTrajectory). The line is colored by longitudinal
// acceleration so a pilot can read at a glance where to BRAKE (blue), HOLD
// (white) and ACCELERATE (red).
//
// Why a heuristic and not a full lap-time optimizer: the design doc
// (docs/research/race-design.md §2) establishes that the line between gates is
// unconstrained — only the gate ORDER (and which side, encoded in gate yaw)
// matters. So the optimal line is the minimum-time / minimum-curvature smooth
// path through the gate sequence. We approximate that with:
//   1. a closed Catmull-Rom spline through the gate centers (corner-cutting is
//      inherent — the spline rounds tight turns instead of clipping the apex),
//   2. menger curvature sampled along the resampled curve, and
//   3. the classic two-pass "speed profile" from a friction-circle model:
//      cornering speed v = sqrt(a_lat / kappa), capped at v_max, then a forward
//      pass limits acceleration out of corners and a backward pass limits
//      braking into them. The result is a physically sensible pace: slow into
//      tight corners, fast on straights. Not a true minimum-time line (which
//      would also move the apex), but the line and the brake/accel coloring are
//      honest about the drone's limits.
//
// Frame: physics frame throughout (x east, y north, z up) — gate.center and
// the samples the renderer expects are both in that frame. No Three.js here.

// --- Geometry: Catmull-Rom spline through the gate centers -----------------

// Centripetal Catmull-Rom interpolation of one segment p1->p2, with p0/p3 as
// the neighbouring control points and t in [0,1]. Centripetal (alpha=0.5)
// parameterisation avoids the cusps/overshoot uniform Catmull-Rom produces on
// unevenly-spaced points — important since gate spacing varies a lot.
function catmullRom(p0, p1, p2, p3, t, out) {
  // Centripetal knot spacing: t_{k+1} = t_k + |p_{k+1}-p_k|^alpha, alpha=0.5
  // (so the exponent on the chord length is 0.5 => sqrt of the distance).
  const t0 = 0;
  const t1 = t0 + (Math.sqrt(dist(p0, p1)) || 1e-4);
  const t2 = t1 + (Math.sqrt(dist(p1, p2)) || 1e-4);
  const t3 = t2 + (Math.sqrt(dist(p2, p3)) || 1e-4);
  const tt = t1 + (t2 - t1) * t;
  for (let i = 0; i < 3; i++) {
    const a1 = lerpKnot(p0[i], p1[i], t0, t1, tt);
    const a2 = lerpKnot(p1[i], p2[i], t1, t2, tt);
    const a3 = lerpKnot(p2[i], p3[i], t2, t3, tt);
    const b1 = lerpKnot(a1, a2, t0, t2, tt);
    const b2 = lerpKnot(a2, a3, t1, t3, tt);
    out[i] = lerpKnot(b1, b2, t1, t2, tt);
  }
  return out;
}

function lerpKnot(a, b, ta, tb, t) {
  if (tb === ta) return a;
  const f = (t - ta) / (tb - ta);
  return a + (b - a) * f;
}

function dist(a, b) {
  return Math.sqrt(dist2(a, b));
}
function dist2(a, b) {
  const dx = a[0] - b[0], dy = a[1] - b[1], dz = a[2] - b[2];
  return dx * dx + dy * dy + dz * dz;
}

/**
 * Build a closed, densely-sampled polyline through the gate centers using a
 * centripetal Catmull-Rom spline. Returns an array of [x,y,z] points (physics
 * frame). `samplesPerSegment` controls smoothness vs. cost.
 */
export function buildSplinePath(gateCenters, samplesPerSegment = 16, closed = true) {
  const n = gateCenters.length;
  if (n < 2) return gateCenters.map((p) => p.slice());
  const pts = [];
  const out = [0, 0, 0];
  const at = i => {
    if (closed) return gateCenters[(i + n) % n];
    // Reflect the adjacent point at each end for a straight entry and exit.
    if (i < 0) return gateCenters[0].map((x, k) => 2 * x - gateCenters[1][k]);
    if (i >= n) return gateCenters[n - 1].map((x, k) => 2 * x - gateCenters[n - 2][k]);
    return gateCenters[i];
  };
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    // Wrap indices so the loop closes smoothly (last gate -> first gate).
    const p0 = at(i - 1);
    const p1 = gateCenters[i];
    const p2 = at(i + 1);
    const p3 = at(i + 2);
    for (let s = 0; s < samplesPerSegment; s++) {
      const t = s / samplesPerSegment;
      catmullRom(p0, p1, p2, p3, t, out);
      pts.push([out[0], out[1], out[2]]);
    }
  }
  if (!closed) pts.push(gateCenters[n - 1].slice());
  return pts;
}

// --- Curvature -------------------------------------------------------------

/**
 * Menger curvature kappa at each point of a closed polyline: 1/R of the circle
 * through the point and its two neighbours. kappa -> 0 on a straight, large in
 * a tight turn. Returns a Float64Array of length pts.length.
 */
export function curvatureProfile(pts) {
  const n = pts.length;
  const kappa = new Float64Array(n);
  if (n < 3) return kappa;
  for (let i = 0; i < n; i++) {
    const a = pts[(i - 1 + n) % n];
    const b = pts[i];
    const c = pts[(i + 1) % n];
    const ab = dist(a, b);
    const bc = dist(b, c);
    const ca = dist(c, a);
    // Triangle area via cross product of (b-a) x (c-a), half its magnitude.
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const cx = uy * vz - uz * vy;
    const cy = uz * vx - ux * vz;
    const cz = ux * vy - uy * vx;
    const area = 0.5 * Math.sqrt(cx * cx + cy * cy + cz * cz);
    const denom = ab * bc * ca;
    // kappa = 4*area / (|ab||bc||ca|); guard against coincident points.
    kappa[i] = denom > 1e-9 ? (4 * area) / denom : 0;
  }
  return kappa;
}

// --- Drone performance limits ----------------------------------------------

/**
 * Pull physically-grounded acceleration limits (m/s^2) and a top speed (m/s)
 * from a drone config. Honest first-order model:
 *   - mass from total_mass_g (fallback frame.weight_g),
 *   - total available thrust = sum of motors[].max_thrust (N),
 *   - thrust-to-weight T/W = thrust / (m*g),
 *   - the craft must spend 1g of thrust holding altitude, so the horizontal
 *     accel it can muster (cornering OR forward) is sqrt(T_W^2 - 1) * g — the
 *     friction-circle radius for a multirotor that tilts to translate,
 *   - braking is that same tilt-back budget; FPV quads brake at least as hard
 *     as they accelerate (they can also flip and burst), so we don't discount,
 *   - v_max is the drag-limited terminal speed where total thrust balances
 *     aero drag: 0.5*rho*Cd*A*v^2 = thrust_horizontal.
 * All clamped to sane floors so a degenerate config still yields a usable line.
 */
export function droneLimits(config) {
  const g = 9.81;
  const massKg = Math.max(
    0.02,
    (config?.total_mass_g ?? config?.frame?.weight_g ?? 500) / 1000,
  );
  const motors = Array.isArray(config?.motors) ? config.motors : [];
  const thrustN = motors.reduce((s, m) => s + (m?.max_thrust ?? 0), 0) || massKg * g * 2;
  const tw = thrustN / (massKg * g); // thrust-to-weight ratio
  // Horizontal accel budget on the friction circle (need 1g for hover).
  const aHoriz = tw > 1.02 ? Math.sqrt(tw * tw - 1) * g : 0.3 * g;
  const aLat = Math.max(2, aHoriz); // cornering
  const aAccel = Math.max(2, aHoriz); // straight-line accel
  const aBrake = Math.max(2, aHoriz * 1.1); // brakes a touch harder (flip+burst)

  // Drag-limited top speed. Use the largest drag area (worst case ~ frontal
  // when pitched forward) so v_max isn't wildly optimistic.
  const rho = 1.225;
  const cd = config?.drag_coefficient ?? 1.0;
  const areas = Array.isArray(config?.drag_areas_m2) ? config.drag_areas_m2 : null;
  const area = areas ? Math.max(...areas) : (config?.cross_sectional_area ?? 0.01);
  // At v_max all horizontal thrust fights drag: 0.5*rho*Cd*A*v^2 = m*aHoriz.
  const vMaxDrag = Math.sqrt((2 * massKg * aHoriz) / (rho * cd * Math.max(area, 1e-4)));
  const vMax = Math.min(Math.max(vMaxDrag, 5), 90); // 5..90 m/s sane envelope

  return { massKg, thrustN, tw, aLat, aAccel, aBrake, vMax };
}

// --- Speed profile (two-pass friction-circle) ------------------------------

/**
 * Compute a per-point target speed (m/s) along the closed path given the
 * curvature profile and the drone limits. Classic three-step method:
 *   1. cornering cap: v_i = min(vMax, sqrt(aLat / kappa_i)),
 *   2. backward pass: limit braking into each point (v_i^2 <= v_{i+1}^2 + 2*aBrake*ds),
 *   3. forward pass: limit acceleration out of each point.
 * Because the track is a loop we run each pass twice so the wrap-around point
 * converges (a single pass can't propagate a constraint across the seam).
 * Returns { speed: Float64Array, segLen: Float64Array } where segLen[i] is the
 * distance from point i to i+1.
 */
export function speedProfile(pts, kappa, limits, closed = true) {
  const n = pts.length;
  const speed = new Float64Array(n);
  const segLen = new Float64Array(n);
  if (n === 0) return { speed, segLen };
  for (let i = 0; i < n; i++) segLen[i] = dist(pts[i], pts[(i + 1) % n]);

  if (!closed) segLen[n - 1] = 0;

  // 1. Cornering cap.
  for (let i = 0; i < n; i++) {
    const k = kappa[i];
    const vCorner = k > 1e-6 ? Math.sqrt(limits.aLat / k) : limits.vMax;
    speed[i] = Math.min(limits.vMax, vCorner);
  }

  // 2 + 3. Two sweeps of backward (brake) then forward (accel) passes so the
  // loop seam converges.
  for (let pass = 0; pass < 2; pass++) {
    // Backward: entering point i, you can be no faster than you can still brake
    // down to point i+1's cap over segLen[i].
    for (let step = 0; step < n; step++) {
      const i = (n - 1 - step + n) % n;
      const j = (i + 1) % n;
      if (!closed && j === 0) continue;
      const ds = segLen[i];
      const vMax = Math.sqrt(speed[j] * speed[j] + 2 * limits.aBrake * ds);
      if (speed[i] > vMax) speed[i] = vMax;
    }
    // Forward: leaving point i, you can be no faster at i+1 than you can
    // accelerate to over segLen[i].
    for (let step = 0; step < n; step++) {
      const i = step % n;
      const j = (i + 1) % n;
      if (!closed && j === 0) continue;
      const ds = segLen[i];
      const vMax = Math.sqrt(speed[i] * speed[i] + 2 * limits.aAccel * ds);
      if (speed[j] > vMax) speed[j] = vMax;
    }
  }
  return { speed, segLen };
}

// --- Coloring --------------------------------------------------------------

/**
 * Map the speed profile to per-point RGB conveying brake / hold / accelerate.
 * We color by the LONGITUDINAL acceleration implied by the profile (how speed
 * changes along the path), normalised by the drone's accel/brake budget:
 *   strong braking  -> blue   (1,?,?) low R
 *   coasting/hold   -> white
 *   hard accelerate -> red
 * This is what a pilot wants: it marks the brake zones (corner entries) blue
 * and the drive-out red. Returns a Float32Array of length n*3 (r,g,b per point).
 *
 * mode 'accel' (default) = brake/hold/accel; mode 'speed' = slow(blue)->fast(red).
 */
export function colorProfile(speed, segLen, limits, mode = 'accel') {
  const n = speed.length;
  const colors = new Float32Array(n * 3);
  if (mode === 'speed') {
    for (let i = 0; i < n; i++) {
      const t = limits.vMax > 0 ? Math.min(1, speed[i] / limits.vMax) : 0;
      setBlueRed(colors, i, t);
    }
    return colors;
  }
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ds = segLen[i];
    // Longitudinal accel from v dv/ds = (v_j^2 - v_i^2)/(2 ds).
    const aLong = ds > 1e-6 ? (speed[j] * speed[j] - speed[i] * speed[i]) / (2 * ds) : 0;
    // Normalise: +aAccel -> +1 (red), -aBrake -> -1 (blue).
    let norm;
    if (aLong >= 0) norm = Math.min(1, aLong / limits.aAccel);
    else norm = Math.max(-1, aLong / limits.aBrake);
    // Map [-1,0,1] -> blue, white, red.
    const t = (norm + 1) / 2;
    setBlueWhiteRed(colors, i, t);
  }
  return colors;
}

// t: 0 -> blue (0,0.4,1), 0.5 -> white, 1 -> red (1,0.2,0.1).
function setBlueWhiteRed(colors, i, t) {
  let r, g, b;
  if (t < 0.5) {
    const f = t / 0.5; // 0..1 blue->white
    r = 0.1 + (1 - 0.1) * f;
    g = 0.4 + (1 - 0.4) * f;
    b = 1.0;
  } else {
    const f = (t - 0.5) / 0.5; // 0..1 white->red
    r = 1.0;
    g = 1.0 - (1.0 - 0.2) * f;
    b = 1.0 - (1.0 - 0.1) * f;
  }
  colors[i * 3] = r;
  colors[i * 3 + 1] = g;
  colors[i * 3 + 2] = b;
}

// t: 0 -> blue, 1 -> red (no white midpoint), for the 'speed' mode.
function setBlueRed(colors, i, t) {
  colors[i * 3] = t;
  colors[i * 3 + 1] = 0.15 + 0.3 * (1 - Math.abs(t - 0.5) * 2);
  colors[i * 3 + 2] = 1 - t;
}

// --- Public: build the renderer-ready ribbon payload -----------------------

/**
 * From the race gates + active drone config, produce everything the renderer's
 * ribbon needs: a flat stride-3 position array (physics frame) and a matching
 * flat stride-3 color array. Returns null when there aren't enough gates.
 *
 * gates: array of { center:[x,y,z], ... } in course order.
 * config: the active drone config (getDroneConfig()).
 * opts.samplesPerSegment, opts.colorMode ('accel' | 'speed').
 *
 * Also returns the diagnostics (speed/curvature/limits) for tests + HUD.
 */
export function computeRacingLine(gates, config, opts = {}) {
  if (!Array.isArray(gates) || gates.length < 2) return null;
  const closed = opts.closed ?? true;
  const samplesPerSegment = opts.samplesPerSegment ?? 16;
  const colorMode = opts.colorMode ?? 'accel';

  const gatePayload = gates.map((g) => ({
    center: g.center,
    yaw_rad: g.yaw_rad ?? 0,
    type: g.type ?? null,
    side: g.side ?? null,
  }));
  const cfgPayload = config ? {
    total_mass_g: config.total_mass_g,
    frame: config.frame ? { weight_g: config.frame.weight_g } : undefined,
    motors: Array.isArray(config.motors) ? config.motors.map((m) => ({ max_thrust: m?.max_thrust ?? 0 })) : [],
    drag_coefficient: config.drag_coefficient,
    drag_areas_m2: Array.isArray(config.drag_areas_m2) ? config.drag_areas_m2 : undefined,
    cross_sectional_area: config.cross_sectional_area,
  } : null;

  const raw = compute_racing_line_wasm(
    JSON.stringify(gatePayload),
    JSON.stringify(cfgPayload),
    samplesPerSegment,
    !!closed,
    colorMode,
  );
  if (!raw) return null;
  return {
    positions: Float32Array.from(raw.positions),
    colors: Float32Array.from(raw.colors),
    speed: Float64Array.from(raw.speed),
    kappa: Float64Array.from(raw.kappa),
    segLen: Float64Array.from(raw.segLen),
    limits: raw.limits,
    count: raw.count,
  };
}

// --- Optimal lap time + ghost pose ----------------------------------------

/**
 * Integrate the speed profile to estimate the lap time for the optimal line
 * (seconds). Each segment is traversed at the average of its two endpoint
 * speeds: t_i = segLen_i / ((v_i + v_{i+1})/2). The result is a lower-bound
 * estimate — the physical model is the same friction-circle model the line is
 * built on, so the number is internally consistent.
 *
 * Returns 0 when the line is degenerate (empty or single-point).
 */
export function computeOptimalLapMs(line) {
  if (!line || line.count < 2) return 0;
  const { speed, segLen, count } = line;
  let t = 0;
  for (let i = 0; i < count; i++) {
    const j = (i + 1) % count;
    const vAvg = (speed[i] + speed[j]) / 2;
    if (vAvg > 0) t += segLen[i] / vAvg;
  }
  return t * 1000; // convert to milliseconds
}

/**
 * Return a physics-frame pose { position:{x,y,z}, orientation:{x,y,z,w} }
 * for the coach ghost at elapsed time `t` (seconds) along the optimal line.
 * The ghost glides exactly at the friction-circle speed profile: it slows
 * into corners and accelerates out, the same way the ribbon is coloured.
 *
 * The orientation is derived from the forward tangent (heading in the XY
 * plane, +Z up), so the ghost banks into turns correctly.
 *
 * Returns null when the line is degenerate.
 *
 * @param {object}  line  — result of computeRacingLine()
 * @param {number}  t     — elapsed time in seconds (wraps automatically)
 */
export function coachPoseAt(line, t) {
  if (!line || line.count < 2) return null;
  const { positions, speed, segLen, count } = line;

  // Build a cumulative time table on first call (memoised on the line object
  // itself so repeated calls within one lap share the same array).
  if (!line._cumTime) {
    const cum = new Float64Array(count + 1);
    for (let i = 0; i < count; i++) {
      const j = (i + 1) % count;
      const vAvg = (speed[i] + speed[j]) / 2;
      cum[i + 1] = cum[i] + (vAvg > 0 ? segLen[i] / vAvg : 0);
    }
    line._cumTime = cum;
  }
  const cum = line._cumTime;
  const lapT = cum[count];
  if (lapT <= 0) return null;

  // Wrap t into [0, lapT).
  const tWrapped = ((t % lapT) + lapT) % lapT;

  // Binary search for the segment containing tWrapped.
  let lo = 0, hi = count - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cum[mid + 1] <= tWrapped) lo = mid + 1;
    else hi = mid;
  }
  const i = lo;
  const j = (i + 1) % count;
  const span = cum[i + 1] - cum[i];
  const f = span > 1e-9 ? (tWrapped - cum[i]) / span : 0;

  const ox = i * 3, oj = j * 3;
  const px = positions[ox]     + (positions[oj]     - positions[ox])     * f;
  const py = positions[ox + 1] + (positions[oj + 1] - positions[ox + 1]) * f;
  const pz = positions[ox + 2] + (positions[oj + 2] - positions[ox + 2]) * f;

  // Forward tangent (physics frame: x east, y north, z up).
  let tx = positions[oj]     - positions[ox];
  let ty = positions[oj + 1] - positions[ox + 1];
  const tLen = Math.hypot(tx, ty) || 1;
  tx /= tLen; ty /= tLen;

  // Quaternion: rotate +Y axis (physics forward) to the tangent direction,
  // keeping the craft level (roll=0, pitch=0). This is a pure yaw.
  // If forward is +Y, rotating by angle θ about Z: q = (0,0,sin(θ/2),cos(θ/2)).
  // angle from +Y: θ = atan2(tx, ty) (bearing clockwise from north in physics).
  const angle = Math.atan2(tx, ty);
  const halfA = angle / 2;
  const orientation = { x: 0, y: 0, z: Math.sin(halfA), w: Math.cos(halfA) };

  return { position: { x: px, y: py, z: pz }, orientation };
}
