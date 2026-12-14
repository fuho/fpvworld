// Per-frame video-link signal quality for the FPV filters. `computeSignal`
// returns a scalar in [0, 1] (1 = perfect, 0 = dead) from three multiplicative
// factors, all in the physics frame (x east, y north, z up — same as the drone
// state and the world colliders):
//
//   range — smooth falloff with distance to the ground station
//   null  — antenna/attitude null: a whip radiates weakly along its own axis,
//           so the link dips when the craft points its antenna at the station
//   occl  — line-of-sight occlusion: world colliders between craft and station
//           cost signal (cheap segment-vs-bounding-sphere, capped)
//
// `SignalSmoother` then gives it real-link dynamics: fast attack toward worse,
// slow release back to good, a little shimmer — so the link "fights" instead
// of snapping cleanly, which is what reads as a real radio link on screen.

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

export const DEFAULT_SIGNAL_PARAMS = {
  range0: 140,        // m at which range alone halves the signal
  rangeFloor: 0.04,   // range never quite kills the link on its own
  nullStrength: 0.2,  // signal lost when the antenna points at the station
  occlusionLoss: 0.7, // signal lost behind a fully blocking collider
  maxColliders: 24,   // cap on occluders applied per frame
};

// World-frame bounding sphere of a collider primitive (or null if unknown).
// Cheap and conservative — exact geometry isn't needed for signal occlusion.
export function boundingSphere(col) {
  if (!col) return null;
  switch (col.type) {
    case 'sphere':
      return { x: col.center[0], y: col.center[1], z: col.center[2], r: col.radius };
    case 'box': {
      const [hx, hy, hz] = col.half;
      return {
        x: col.center[0], y: col.center[1], z: col.center[2],
        r: Math.hypot(hx, hy, hz),
      };
    }
    case 'cylinder':
    case 'capsule': {
      const mx = (col.a[0] + col.b[0]) / 2;
      const my = (col.a[1] + col.b[1]) / 2;
      const mz = (col.a[2] + col.b[2]) / 2;
      const halfLen = Math.hypot(col.b[0] - mx, col.b[1] - my, col.b[2] - mz);
      return { x: mx, y: my, z: mz, r: col.type === 'cylinder' ? Math.hypot(halfLen, col.radius) : halfLen + col.radius };
    }
    default:
      return null;
  }
}

// Precompute the world-frame bounding spheres of a collider set once (e.g. on
// world load), so the per-frame occlusion scan is allocation-free.
export function prepareColliders(colliders) {
  const out = [];
  for (const c of colliders || []) {
    const s = boundingSphere(c);
    if (s) out.push(s);
  }
  return out;
}

// Coverage (0 = grazes, 1 = sphere center sits on the line) of the A->B
// segment by a sphere, or 0 if it doesn't intersect. Squared until a hit, so
// the sqrt only runs for the handful of colliders actually on the LOS.
function segmentSphereCoverage(a, b, s) {
  const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z;
  const apx = s.x - a.x, apy = s.y - a.y, apz = s.z - a.z;
  const ab2 = abx * abx + aby * aby + abz * abz;
  let t = ab2 > 1e-9 ? (apx * abx + apy * aby + apz * abz) / ab2 : 0;
  t = clamp(t, 0, 1);
  const qx = a.x + abx * t, qy = a.y + aby * t, qz = a.z + abz * t;
  const dx = s.x - qx, dy = s.y - qy, dz = s.z - qz;
  const d2 = dx * dx + dy * dy + dz * dz;
  if (d2 >= s.r * s.r) return 0;
  return 1 - Math.sqrt(d2) / s.r;
}

// Rotate a body-frame vector by a {x,y,z,w} quaternion into world frame.
function rotateByQuat(v, q) {
  const { x, y, z, w } = q;
  // t = 2 * cross(q.xyz, v)
  const tx = 2 * (y * v.z - z * v.y);
  const ty = 2 * (z * v.x - x * v.z);
  const tz = 2 * (x * v.y - y * v.x);
  return {
    x: v.x + w * tx + (y * tz - z * ty),
    y: v.y + w * ty + (z * tx - x * tz),
    z: v.z + w * tz + (x * ty - y * tx),
  };
}

/// Signal quality in [0, 1] for the craft at `craft` (physics {x,y,z}) talking
/// to the ground `station`, given its `quat` orientation and the world
/// `colliders`. Pure — feed the result through a SignalSmoother for dynamics.
export function computeSignal(craft, station, quat, colliders, params = DEFAULT_SIGNAL_PARAMS) {
  const p = params;
  const dx = craft.x - station.x, dy = craft.y - station.y, dz = craft.z - station.z;
  const dist = Math.hypot(dx, dy, dz);

  // Range: 0.5 at range0, asymptotic toward the floor.
  let s = p.range0 / (p.range0 + dist);
  s = p.rangeFloor + (1 - p.rangeFloor) * s;

  if (dist < 1e-3) return clamp(s, 0, 1); // on the pad — no direction to null/occlude

  const inv = 1 / dist;
  const dir = { x: dx * inv, y: dy * inv, z: dz * inv };

  // Antenna null: whip along body z, max radiation broadside, null end-on.
  if (quat) {
    const ant = rotateByQuat({ x: 0, y: 0, z: 1 }, quat);
    const cosA = Math.abs(ant.x * dir.x + ant.y * dir.y + ant.z * dir.z);
    s *= 1 - p.nullStrength * cosA * cosA;
  }

  // Occlusion: compound the cost of each collider blocking the LOS segment.
  // `colliders` may be raw primitives or precomputed spheres (prepareColliders);
  // a precomputed sphere has `.r`, so the hot path stays allocation-free.
  if (colliders && colliders.length) {
    let applied = 0;
    let occ = 1;
    for (let i = 0; i < colliders.length && applied < p.maxColliders; i++) {
      const c = colliders[i];
      const sph = c && c.r !== undefined ? c : boundingSphere(c);
      if (!sph) continue;
      const cov = segmentSphereCoverage(craft, station, sph);
      if (cov > 0) {
        occ *= 1 - p.occlusionLoss * cov;
        applied++;
      }
    }
    s *= occ;
  }

  return clamp(s, 0, 1);
}

/// Asymmetric one-pole with shimmer. Attack (toward worse) is fast, release
/// (toward better) is slow — a real link drops hard and recovers grudgingly.
export class SignalSmoother {
  constructor(initial = 1, { attack = 0.05, release = 0.5, shimmer = 0.015 } = {}) {
    this.value = initial;
    this.attack = attack;
    this.release = release;
    this.shimmer = shimmer;
    this._t = 0;
  }

  reset(v = 1) {
    this.value = v;
    this._t = 0;
  }

  /// Advance toward `target` over `dt` seconds; returns the display value
  /// (smoothed + shimmer). Internal `value` stays shimmer-free.
  update(target, dt) {
    const tau = target < this.value ? this.attack : this.release;
    const a = 1 - Math.exp(-Math.max(dt, 0) / Math.max(tau, 1e-3));
    this.value += (target - this.value) * a;
    this._t += dt;
    // Two detuned sines so the flicker doesn't read as a pure tone; scaled by
    // (1 - value) so a strong link is rock-steady and a weak one wavers.
    const sh = 0.5 * Math.sin(this._t * 13.7) + 0.5 * Math.sin(this._t * 7.3);
    return clamp(this.value + sh * this.shimmer * (1 - this.value), 0, 1);
  }
}
