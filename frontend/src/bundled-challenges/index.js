/**
 * bundled-challenges/index.js
 *
 * Curated course definitions for the FPV drone simulator challenge mode.
 * These are plain data objects — do NOT import from gate-editor.js here
 * (would create circular deps in tests). gate-editor.js SCHEMA_VERSION = 1.
 *
 * Coordinate frame: x = east, y = north, z = up (meters).
 * Island center ≈ [0,0,0]. Island radius ≈ 80 m. Shoreline ≈ 60 m from center.
 * z = 0 is sea level; terrain runs 0–15 m altitude on the island.
 *
 * Gate yaw_rad = atan2(dx, dy) from each gate toward the next.
 * Last gate copies yaw from the second-to-last.
 */

// Tiny-whoop course scaling (pure data math, no DOM) — safe to import here:
// course-scale.js has no dependency on gate-editor.js, so no circular dep.
import { COURSE_SCALE, scaleCourseGates, courseCentroid } from '../course-scale.js';

// ---------------------------------------------------------------------------
// Helpers (pure math — no DOM, no window)
// ---------------------------------------------------------------------------

/** Compute yaw_rad from point a to point b (atan2 of east-delta over north-delta). */
function yawTo(a, b) {
  return Math.atan2(b[0] - a[0], b[1] - a[1]);
}

/**
 * Build a gate object from a center position and size preset.
 * Size presets mirror gate-editor.js GATE_SIZES.
 */
const GATE_SIZES = {
  small:  { radius_m: 0.9,  tube_radius_m: 0.06 },
  medium: { radius_m: 1.5,  tube_radius_m: 0.08 },
  large:  { radius_m: 2.5,  tube_radius_m: 0.12 },
};

function gate(center, size = 'medium', yaw_rad = 0) {
  const s = GATE_SIZES[size];
  return { center, yaw_rad, radius_m: s.radius_m, tube_radius_m: s.tube_radius_m, type: 'square' };
}

/**
 * Build a ROUND / hoop fly-through gate (scores identically to a square gate;
 * differs only in silhouette). Same size presets as gate().
 */
function hoop(center, size = 'medium', yaw_rad = 0) {
  const s = GATE_SIZES[size];
  return { center, yaw_rad, radius_m: s.radius_m, tube_radius_m: s.tube_radius_m, type: 'round' };
}

/**
 * Build a FLAG / pylon TURN MARKER — no opening; scored by passing on the
 * correct `side` ('left' | 'right'). yaw_rad (the travel heading past the
 * marker) is filled by withYaw() like any other gate. `radius_m` here is only a
 * render hint for the pole height/visual; scoring uses `side`, not the radius.
 * This is THE authoring entry point for the iconic-tracks feature's flags.
 */
function flag(center, side, size = 'medium') {
  const s = GATE_SIZES[size];
  return { center, yaw_rad: 0, radius_m: s.radius_m, tube_radius_m: s.tube_radius_m, type: 'flag', side };
}

/**
 * Given an array of gates (with centers already set), fill in yaw_rad so
 * each gate faces the next. Last gate copies the second-to-last.
 */
function withYaw(gates) {
  const out = gates.map(g => ({ ...g }));
  for (let i = 0; i < out.length - 1; i++) {
    out[i].yaw_rad = yawTo(out[i].center, out[i + 1].center);
  }
  out[out.length - 1].yaw_rad = out[out.length - 2].yaw_rad;
  return out;
}

// ---------------------------------------------------------------------------
// Category manifest
// ---------------------------------------------------------------------------

export const CHALLENGE_CATEGORIES = ['beginner', 'intermediate', 'advanced', 'technical'];

// ---------------------------------------------------------------------------
// Course definitions
// ---------------------------------------------------------------------------

/**
 * 1. Shoreline Sprint (beginner)
 *
 * 5 large gates stretched along the south-east shoreline (~60 m from center),
 * gently sweeping westward. Generous 20–30 m spacing. 3-lap race.
 *
 * Gate layout (x=east, y=north):
 *   G1 [ 55,  15] z=4  → G2 [40, -10] z=4  → G3 [15, -35] z=5
 *   → G4 [-20, -50] z=5 → G5 [-48, -30] z=4
 * Total path ≈ 145 m per lap.
 */
const shorelineSprint = withYaw([
  gate([ 55,  15, 4], 'large'),
  gate([ 40, -10, 4], 'large'),
  gate([ 15, -35, 5], 'large'),
  gate([-20, -50, 5], 'large'),
  gate([-48, -30, 4], 'large'),
]);

/**
 * 2. Power Loop Pier (intermediate)
 *
 * 6 medium gates. Gates 3 and 4 are stacked vertically above the same XY
 * spot to force a power-loop: fly through G3 at z=3, climb, then dive back
 * through G4 at z=8 (or vice-versa depending on lap direction). Surrounding
 * gates form a short oval. Spacing 10–15 m. 3-lap race.
 *
 * Layout:
 *   G1 [ 20, 30, 5] → G2 [0, 20, 4] → G3 [-15, 5, 3] (bottom loop)
 *   → G4 [-15,  5, 8] (top loop, same XY) → G5 [5, -10, 5] → G6 [25, 10, 5]
 */
const powerLoopPier = withYaw([
  gate([ 20,  30, 5], 'medium'),
  gate([  0,  20, 4], 'medium'),
  gate([-15,   5, 3], 'medium'),
  gate([-15,   5, 8], 'medium'),   // directly above G3 — the power loop
  gate([  5, -10, 5], 'medium'),
  gate([ 25,  10, 5], 'medium'),
]);

/**
 * 3. Technical Slalom (technical)
 *
 * 8 small gates in a tight zigzag corridor running roughly north–south
 * through the island interior. Spacing ≈ 10 m. Alternating left/right
 * offsets of ±18 m create an aggressive chicane. 1-lap race.
 *
 * Layout (alternating east offsets):
 *   G1 [ 18, 60, 6] → G2 [-18, 50, 7] → G3 [18, 40, 6] → G4 [-18, 30, 7]
 *   → G5 [18, 20, 6] → G6 [-18, 10, 7] → G7 [18, 0, 6] → G8 [-18, -10, 7]
 */
const technicalSlalom = withYaw([
  gate([ 18,  60, 6], 'small'),
  gate([-18,  50, 7], 'small'),
  gate([ 18,  40, 6], 'small'),
  gate([-18,  30, 7], 'small'),
  gate([ 18,  20, 6], 'small'),
  gate([-18,  10, 7], 'small'),
  gate([ 18,   0, 6], 'small'),
  gate([-18, -10, 7], 'small'),
]);

/**
 * 4. Island Circuit (advanced)
 *
 * 10 gates making a complete 120 m circuit that orbits the island center.
 * Alternates medium and large gates. Spacing ≈ 12–15 m per gate. 5-lap race.
 *
 * Gates placed at equal angular intervals (~36° each) around a 55 m radius
 * ellipse (slightly flattened north–south). Heights vary 4–12 m for drama.
 *
 * Approximate positions:
 *   G1  [ 55,   0, 6]   → G2  [ 34,  43, 8]   → G3  [ 0,  55, 10]
 *   → G4 [-34,  43, 8]  → G5  [-55,   0, 6]   → G6  [-34, -43, 8]
 *   → G7  [ 0, -55, 10] → G8  [ 34, -43, 8]   → G9  [ 45, -20, 7]
 *   → G10 [ 55,  20, 6]
 */
const islandCircuit = withYaw([
  gate([ 55,   0,  6], 'large'),
  gate([ 34,  43,  8], 'medium'),
  gate([  0,  55, 10], 'large'),
  gate([-34,  43,  8], 'medium'),
  gate([-55,   0,  6], 'large'),
  gate([-34, -43,  8], 'medium'),
  gate([  0, -55, 10], 'large'),
  gate([ 34, -43,  8], 'medium'),
  gate([ 45, -20,  7], 'medium'),
  gate([ 55,  20,  6], 'large'),
]);

/**
 * 5. Cliff Dive (advanced)
 *
 * 7 medium gates. Starts at z=25 on the east ridge, dives aggressively to
 * z=3 near the shoreline, pulls back up to z=18 on the north headland, then
 * drops again to the finish at z=5. Spacing ≈ 12–18 m. 1-lap race.
 *
 * Layout:
 *   G1 [40, 20, 25] → G2 [50, 5, 18] → G3 [58, -15, 10]
 *   → G4 [50, -35, 3] → G5 [25, -45, 5] → G6 [0, 30, 18]
 *   → G7 [20, 40, 5]
 */
const cliffDive = withYaw([
  gate([ 40,  20, 25], 'medium'),
  gate([ 50,   5, 18], 'medium'),
  gate([ 58, -15, 10], 'medium'),
  gate([ 50, -35,  3], 'medium'),
  gate([ 25, -45,  5], 'medium'),
  gate([  0,  30, 18], 'medium'),
  gate([ 20,  40,  5], 'medium'),
]);

/**
 * 6. Whoop Bowl (beginner — TINY SCALE)
 *
 * A tiny-whoop indoor track for the sub-100 mm class (micro_whoop, air65,
 * cinelog35). Authored as a normal 5"-class layout, then run through
 * scaleCourseGates() at COURSE_SCALE.TINY (1:4) so the spacing + extent shrink
 * to whoop proportions while the gate openings clamp to the micro minimum
 * (~0.40 m), per docs/research/race-design.md §4.2 + Track B "Whoop Bowl".
 *
 * Source layout (full scale, x=east y=north z=up): a flat figure-8 / double
 * loop — 4 gates on the east lobe, 4 on the west, crossing at center. At ÷4 the
 * ~14 m authored footprint becomes ~3.5 m and the loops sit a hair above the
 * floor (z ~0.5–1 m), the way a real gym whoop course flies.
 */
const whoopBowlFull = withYaw([
  gate([ 14,  0, 3], 'small'),   // east lobe, entry
  gate([ 18, 10, 4], 'small'),
  gate([ 10, 16, 3], 'small'),
  gate([  0,  8, 3], 'small'),   // cross toward center
  gate([-10, 16, 3], 'small'),   // west lobe
  gate([-18, 10, 4], 'small'),
  gate([-14,  0, 3], 'small'),
  gate([  0, -6, 3], 'small'),   // finish back through center
]);
// Anchor at the course's XY centroid but z=0, so spacing/extent pull IN toward
// the course center while altitude shrinks toward the FLOOR — a real whoop gym
// track sits low (~0.5–1 m), not floating at 5"-course altitude.
const _bowlCentroid = courseCentroid(whoopBowlFull);
const whoopBowl = scaleCourseGates(
  whoopBowlFull,
  COURSE_SCALE.TINY,
  [_bowlCentroid[0], _bowlCentroid[1], 0],
);

/**
 * 7. Flag Chicane (intermediate — TURN MARKERS)
 *
 * Demonstrates the TURN-MARKER gate type (docs/research/race-design.md §2.1,
 * §3.2 "Flags & Pylons" + Track A "GQ Standard"). A MultiGP-style flag chicane:
 * fly-through gates define the through-points, while flag pylons between them
 * define which SIDE you must round — cut the wrong side and you get no credit.
 *
 * Layout (x=east, y=north):
 *   G1 gate [0, 0]      (start/finish, fly through)
 *   F2 flag [6, 20]  side=left   (round it keeping the flag on your LEFT)
 *   G3 gate [-6, 38]    (fly through)
 *   F4 flag [6, 56]  side=right  (round it keeping the flag on your RIGHT)
 *   G5 gate [0, 74]     (finish line, fly through)
 *
 * The flags force an S-weave a pilot can FAIL by cutting the inside line.
 */
const flagChicane = withYaw([
  gate([  0,  0, 5], 'medium'),
  flag([  6, 20, 5], 'left'),
  gate([ -6, 38, 5], 'medium'),
  flag([  6, 56, 5], 'right'),
  gate([  0, 74, 5], 'medium'),
]);

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

export const BUNDLED_CHALLENGES = [
  {
    id: 'shoreline-sprint',
    category: 'beginner',
    description: 'Five wide gates sweeping along the south-east shoreline — a smooth intro to gate racing.',
    tiers: { gold: 45000, silver: 60000, bronze: 80000 },
    course: { schema: 1, name: 'Shoreline Sprint', gates: shorelineSprint },
  },
  {
    id: 'power-loop-pier',
    category: 'intermediate',
    description: 'A short oval featuring a stacked power-loop gate pair above the pier.',
    tiers: { gold: 30000, silver: 42000, bronze: 58000 },
    course: { schema: 1, name: 'Power Loop Pier', gates: powerLoopPier },
  },
  {
    id: 'technical-slalom',
    category: 'technical',
    description: 'Eight tight gates in a rapid left-right chicane through the island interior.',
    tiers: { gold: 12000, silver: 16000, bronze: 22000 },
    course: { schema: 1, name: 'Technical Slalom', gates: technicalSlalom },
  },
  {
    id: 'island-circuit',
    category: 'advanced',
    description: 'Ten gates orbiting the full island perimeter — the definitive endurance lap.',
    tiers: { gold: 120000, silver: 150000, bronze: 190000 },
    course: { schema: 1, name: 'Island Circuit', gates: islandCircuit },
  },
  {
    id: 'cliff-dive',
    category: 'advanced',
    description: 'Launch from the ridge at 25 m, plunge to the shoreline, and claw back up — elevation drama at full throttle.',
    tiers: { gold: 14000, silver: 19000, bronze: 26000 },
    course: { schema: 1, name: 'Cliff Dive', gates: cliffDive },
  },
  {
    id: 'whoop-bowl',
    category: 'beginner',
    description: 'Tiny-whoop indoor track — a tight 1:4-scale figure-8 sized for sub-100 mm micros. Pick a whoop (micro_whoop / air65 / cinelog35).',
    tiers: { gold: 10000, silver: 14000, bronze: 18000 },
    course: { schema: 1, name: 'Whoop Bowl', gates: whoopBowl },
  },
  {
    id: 'flag-chicane',
    category: 'intermediate',
    description: 'MultiGP-style flag chicane: gates to fly through, flag pylons to round on the correct side. Cut the wrong side of a flag and it does not count.',
    tiers: { gold: 13000, silver: 17000, bronze: 23000 },
    course: { schema: 1, name: 'Flag Chicane', gates: flagChicane },
  },
];

// ---------------------------------------------------------------------------
// Drone-class hint: which challenges suit a tiny (sub-100 mm) drone, so the UI
// can SUGGEST (never force) the tiny course when such a drone is active.
// ---------------------------------------------------------------------------

/// Drone library keys in the sub-100 mm / cinewhoop class that race best on a
/// tiny-scale course. Used by the picker to surface a soft hint; the pilot is
/// always free to fly any course on any drone.
export const TINY_DRONE_KEYS = ['micro_whoop', 'air65', 'cinelog35'];

/// Wheelbase ceiling (m) for "tiny" class. Catches whoop/cinewhoop frames
/// (air65 65 mm, micro_whoop 65 mm, cinelog35 142 mm) while excluding 5"
/// freestyle/race quads (≥ 0.22 m). Display names are not stable keys, so the
/// wheelbase is the reliable discriminator at runtime.
export const TINY_WHEELBASE_MAX_M = 0.15;

/// True if a drone is in the sub-100 mm / cinewhoop class that should be steered
/// toward the tiny course. Accepts either a library key string (matched against
/// TINY_DRONE_KEYS, case-insensitive) or a drone config object (matched on its
/// frame wheelbase against TINY_WHEELBASE_MAX_M). The pilot is never forced —
/// this only drives a soft UI hint.
export function isTinyDrone(droneOrKey) {
  if (typeof droneOrKey === 'string') {
    return TINY_DRONE_KEYS.includes(droneOrKey.toLowerCase());
  }
  if (droneOrKey && typeof droneOrKey === 'object') {
    const wb = droneOrKey.frame?.wheelbase_m ?? droneOrKey.wheelbase_m;
    return Number.isFinite(wb) && wb > 0 && wb <= TINY_WHEELBASE_MAX_M;
  }
  return false;
}

/// The bundled challenge id for the tiny-whoop course (the one to suggest for a
/// tiny drone). Kept as a named export so callers don't hard-code the string.
export const TINY_COURSE_ID = 'whoop-bowl';
