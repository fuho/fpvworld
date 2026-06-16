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
  return { center, yaw_rad, radius_m: s.radius_m, tube_radius_m: s.tube_radius_m };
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
];
