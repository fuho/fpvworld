// course-scale.js — scale a 5"-class race course down to tiny-whoop size.
//
// Real-world rule (docs/research/race-design.md §4.2): an official tiny-whoop
// course is the SAME layout as a 5" course but at 1:4 (÷4) scale — gate SPACING
// and overall course EXTENT shrink by ~4×. The one thing that does NOT shrink
// linearly is the gate OPENING: a naive 4× shrink would leave a hoop a real
// whoop can't thread, so micro gates clamp to the published micro spec
// (~0.40–0.48 m opening) instead of collapsing toward zero. A still-tight but
// flyable hole.
//
// This module is pure data math — no DOM, no renderer, no window — so it unit
// tests in isolation and can be reused by any course (bundled or user-saved).
//
// Coordinate frame: x = east, y = north, z = up (meters); same as the gate
// model used everywhere else: { center:[x,y,z], yaw_rad, radius_m, tube_radius_m }.
// `radius_m` is the torus MAJOR radius, so the flyable opening DIAMETER is
// 2 * radius_m.

/// The two course scales the sim ships. 1.0 is the authored 5"-class size;
/// TINY is the official 1:4 tiny-whoop reduction.
export const COURSE_SCALE = {
  FULL: 1.0,
  TINY: 0.25,
};

/// Minimum flyable opening for a micro/whoop gate, expressed as the torus
/// MAJOR RADIUS (m). Opening diameter = 2 * this = 0.40 m, matching the small
/// end of the published whoop spec (0.40 m hoop / 0.48 m square). At TINY scale
/// the authored gates would shrink below this; we clamp up to here so a whoop
/// always gets a hole it can actually thread.
export const MIN_GATE_OPENING_RADIUS_M = 0.20;

/// Floor for the torus TUBE radius once scaled, so the gate frame still renders
/// as a visible ring rather than a hairline at tiny scale.
export const MIN_GATE_TUBE_RADIUS_M = 0.03;

/// Anchor that course extent scales AROUND. Spacing-and-extent scaling is a
/// uniform shrink toward this point; with the default [0,0] the course pulls in
/// toward the island center (x/y), while keeping each gate's altitude (z)
/// scaled toward the ground so a tiny course sits low like a real indoor whoop
/// track. Callers may pass a different anchor to re-center elsewhere.
const DEFAULT_ANCHOR = [0, 0, 0];

/// Scale a single gate by `scale` about `anchor`, clamping the opening to the
/// micro minimum. Returns a NEW gate object (never mutates the input).
///
///   - center: shrunk toward anchor (this is what tightens spacing + extent).
///   - radius_m / tube_radius_m: multiplied by `scale`, then floored to the
///     micro minimums so the gate stays flyable + visible.
///   - yaw_rad: unchanged — a uniform scale about a point preserves headings.
///
/// At scale 1.0 the center is identity and the radii only ever grow (the
/// min-clamps are below the authored 5" sizes), so a full-scale course passes
/// through untouched.
export function scaleGate(gate, scale, anchor = DEFAULT_ANCHOR) {
  const [ax, ay, az] = anchor;
  const center = [
    ax + (gate.center[0] - ax) * scale,
    ay + (gate.center[1] - ay) * scale,
    az + (gate.center[2] - az) * scale,
  ];
  const out = {
    center,
    yaw_rad: gate.yaw_rad,
    radius_m: Math.max(gate.radius_m * scale, MIN_GATE_OPENING_RADIUS_M),
    tube_radius_m: Math.max(gate.tube_radius_m * scale, MIN_GATE_TUBE_RADIUS_M),
  };
  // Type/side/tag are scale-invariant semantics — carry them through so a tiny
  // course keeps its flags-as-turn-markers, shaped gates, etc.
  if (gate.type !== undefined) out.type = gate.type;
  if (gate.side !== undefined) out.side = gate.side;
  if (gate.tag !== undefined) out.tag = gate.tag;
  return out;
}

/// Scale a whole gate list (a course's gates) by `scale` about `anchor`.
/// Returns a NEW array of new gate objects.
export function scaleCourseGates(gates, scale, anchor = DEFAULT_ANCHOR) {
  if (!Array.isArray(gates)) return [];
  return gates.map((g) => scaleGate(g, scale, anchor));
}

/// Compute the [x,y,z] centroid of a gate list — a convenient anchor so a
/// course shrinks in on itself rather than toward the world origin (keeps a
/// tiny course roughly where the full one was, just smaller). Returns
/// [0,0,0] for an empty list.
export function courseCentroid(gates) {
  if (!Array.isArray(gates) || gates.length === 0) return [0, 0, 0];
  let sx = 0, sy = 0, sz = 0;
  for (const g of gates) {
    sx += g.center[0];
    sy += g.center[1];
    sz += g.center[2];
  }
  const n = gates.length;
  return [sx / n, sy / n, sz / n];
}
