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

// Real-world MultiGP gate openings as torus MAJOR RADII (opening DIAMETER =
// 2 * radius_m), from docs/research/race-design.md §3.1 "Gate Sizes":
//   Standard 5×5  = 1.52 m wide  → radius 0.76 m
//   Championship  = 2.13 m wide  → radius ~1.07 m
//   DRL LED finish = 3.66 m wide → radius ~1.83 m
// Faithful openings make a recreated track FEEL the right size to thread.
const STD_GATE_RADIUS_M = 0.76;   // MultiGP Standard 5×5
const CHAMP_GATE_RADIUS_M = 1.07; // MultiGP Championship 7×6
const FINISH_GATE_RADIUS_M = 1.83; // DRL LED hero finish (~12 ft)

/**
 * Build a fly-through gate of an arbitrary `type` (square | champ | round |
 * tri | penta | hexa | finish) with an explicit opening radius. The iconic
 * DRL-style tracks need shaped + finish gates the size-preset gate()/hoop()
 * helpers don't cover, so this is the general fly-through entry point. yaw_rad
 * is filled by withYaw() like every other gate.
 */
function typedGate(center, type = 'square', radius_m = STD_GATE_RADIUS_M, tube_radius_m = 0.08) {
  return { center, yaw_rad: 0, radius_m, tube_radius_m, type };
}

/** A faithful MultiGP Standard 5×5 fly-through square gate (0.76 m radius). */
function stdGate(center) {
  return typedGate(center, 'square', STD_GATE_RADIUS_M, 0.08);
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

/** Signed heading change at gate i: how much the racing line turns AT this
 *  gate (incoming heading -> outgoing heading), wrapped to (-π, π]. Positive =
 *  the line turns left (CCW in the x=east/y=north plane), negative = right. */
function turnAt(gates, i) {
  if (i <= 0 || i >= gates.length - 1) return 0;
  const inH = yawTo(gates[i - 1].center, gates[i].center);
  const outH = yawTo(gates[i].center, gates[i + 1].center);
  let d = outH - inH;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return d;
}

/**
 * Lean each gate INTO the turn the racing line makes through it: roll_rad
 * proportional to the heading change at that gate (a real pilot banks hard
 * through a tight corner, so a banked gate visibly cants the ideal line).
 * `gain` maps a 90° corner to roughly `gain` radians of bank, clamped to
 * `maxRoll`. Gates on a near-straight stretch stay flat. A drone banks toward
 * the inside of the turn, so the roll sign is OPPOSITE the heading-change sign
 * (a left turn → negative heading delta in screen terms → bank left). Returns
 * NEW gate objects; never mutates the input. Apply AFTER scaleCourseGates,
 * which carries roll_rad/pitch_rad through (course-scale only keeps yaw).
 */
function withBank(gates, { gain = Math.PI / 3, maxRoll = Math.PI / 4 } = {}) {
  return gates.map((g, i) => {
    const turn = turnAt(gates, i);
    if (Math.abs(turn) < 0.05) return { ...g };
    // turn/(π/2) is the corner sharpness in right-angle units; bank into it.
    const roll = Math.max(-maxRoll, Math.min(maxRoll, -gain * (turn / (Math.PI / 2))));
    return { ...g, roll_rad: roll };
  });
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
// Heights tuned to the live procedural island (Terrain::generate(600,2),
// water_level −1 m). Ground samples: G1 −1.8 (over water), G2 +0.1, G3 +2.0,
// G4 +5.9, G5 +3.2. A large gate (r 2.5) needs center ≥ floor + 2.5 + 0.8
// clearance, so G3/G4/G5 were buried at their old z=4–5 and are raised here.
const shorelineSprint = withYaw([
  gate([ 55,  15, 4], 'large'),   // floats over the lagoon, 2.5 m above water
  gate([ 40, -10, 4], 'large'),
  gate([ 15, -35, 6], 'large'),   // was z=5, ground +2.0 → raised clear
  gate([-20, -50, 9], 'large'),   // was z=5, ground +5.9 → was buried, raised
  gate([-48, -30, 7], 'large'),   // was z=4, ground +3.2 → was buried, raised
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
// Heights tuned to the live island. The procedural landmass is shifted W/S, so
// the east arc (G1, G9, G10) sits over open sea (ground < −1): those gates
// float cleanly ≥ 3.5 m above the water surface (lagoon "buoy" gates) — they
// were NOT submerged, but the over-water look on the east arc wants a visual
// sign-off. G8 (ground +6.2, medium r 1.5) was BURIED at z=8 and is raised.
const islandCircuit = withYaw([
  gate([ 55,   0,  6], 'large'),   // over lagoon, bottom z=3.5 (4.5 m above water)
  gate([ 34,  43,  8], 'medium'),
  gate([  0,  55, 10], 'large'),
  gate([-34,  43,  8], 'medium'),
  gate([-55,   0,  6], 'large'),
  gate([-34, -43,  8], 'medium'),
  gate([  0, -55, 10], 'large'),
  gate([ 34, -43,  9], 'medium'),  // was z=8, ground +6.2 → was buried, raised
  gate([ 45, -20,  7], 'medium'),
  gate([ 55,  20,  6], 'large'),   // over lagoon, bottom z=3.5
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
  // Dive gate: pitch the opening DOWN ~30° so it faces the dive line as the
  // course plunges from the ridge to the shore (P6 banked/tilted orientation).
  { ...gate([ 58, -15, 10], 'medium'), pitch_rad: -Math.PI / 6 },
  // Was z=3 but the shoreline here is +5.3 m — the gate was buried. Raised to
  // clear (bottom z=6.5, ~1.2 m above grade) while keeping the low dive feel.
  gate([ 50, -35,  8], 'medium'),
  // Banked corner gate: lean ~45° into the hard left turn back toward the
  // headland, the way real MultiGP/DRL venues cant a gate into a corner.
  // Was z=5 but ground is +5.8 m here — raised to z=9 to clear the rise.
  { ...gate([ 25, -45,  9], 'medium'), roll_rad: Math.PI / 4 },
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
// Bank the figure-8 turns AFTER scaling: scaleCourseGates only carries yaw
// through (a uniform scale preserves headings but not pitch/roll), so the
// roll must be applied to the scaled gates. The double-loop has two hard
// apex turns (one per lobe) where the ideal line now visibly cants instead of
// staying dead flat — the reported "no bank through the turns" fix.
const whoopBowl = withBank(scaleCourseGates(
  whoopBowlFull,
  COURSE_SCALE.TINY,
  [_bowlCentroid[0], _bowlCentroid[1], 0],
));

/**
 * 7. Flag Chicane (intermediate — TURN MARKERS)
 *
 * Demonstrates the TURN-MARKER gate type (docs/research/race-design.md §2.1,
 * §3.2 "Flags & Pylons" + Track A "GQ Standard"). A MultiGP-style flag chicane:
 * fly-through gates define the through-points, while flag pylons between them
 * define which SIDE you must round — cut the wrong side and you get no credit.
 *
 * The S-weave used to climb straight up x≈0 from y=0 to y=74 — but the island's
 * main settlement sits at ≈(0,40) (buildings clustered x∈[−18,+14], y∈[44,58]),
 * so the ideal line drove straight THROUGH a house. The weave now bows up the
 * clear WEST FLANK (settlement is all x ≥ −18; the flank x ≤ −22 is open rising
 * land), so the natural line misses every building. Heights track the rising
 * flank (ground ≈ 0.3 m at y=0 up to ≈ 6 m at y=74) with gate clearance.
 *
 * Layout (x=east, y=north):
 *   G1 gate [0, 0, 3]       (start/finish on the flat near the pad)
 *   F2 flag [-10, 20, 3]  side=left   (weave begins, bow west)
 *   G3 gate [-22, 38, 5]    (fly through, climbing the west flank)
 *   F4 flag [-30, 56, 6]  side=right  (apex, well west of the settlement)
 *   G5 gate [-24, 74, 7]    (finish line up the flank)
 *
 * The flags force an S-weave a pilot can FAIL by cutting the inside line.
 */
const flagChicane = withYaw([
  gate([   0,  0, 3], 'medium'),
  flag([ -10, 20, 3], 'left'),
  gate([ -22, 38, 5], 'medium'),
  flag([ -30, 56, 6], 'right'),
  gate([ -24, 74, 7], 'medium'),
]);

// ===========================================================================
// ICONIC REAL-WORLD TRACKS (feature B6) — recreations of famous FPV race
// courses/events, grounded in docs/research/race-design.md §5 + R5. Each uses
// the real gate vocabulary (Standard 5×5 squares, championship gates, DRL
// shaped apertures, LED finish, flag turn-markers) at faithful openings and
// footprints so a real pilot recognizes the layout. Authored at FULL 5"-class
// scale; they flow through course-scale.js + gate-types normalization exactly
// like the examples above.
// ===========================================================================

/**
 * 8. MultiGP UTT — Universal Time Trial (THE standard candle)
 *
 * The reproducible benchmark of competitive FPV: the canonical UTT is
 * 5 GATES + 5 FLAGS in a football-field footprint (~100 yd ≈ 90 m long, well
 * under 50 m wide), flown as a single timed lap. Every MultiGP chapter sets up
 * the identical layout so lap times are directly comparable worldwide
 * (race-design.md §3.3 "UTT standard layout", §5 Track A).
 *
 * Faithful layout (x=east, y=north, z=up; all gates Standard 5×5 = 0.76 m
 * radius, flagged turn-markers between/around them):
 *   G1  start/finish gate, near end of the field
 *   F1  flag (right)  — first turn marker, sweep the field out
 *   G2  gate          — out leg
 *   F2  flag (left)   — turn back across the field
 *   G3  gate          — far end
 *   F3  flag (right)  — hairpin around the far pylon
 *   G4  gate          — return leg
 *   F4  flag (left)   — last chicane marker
 *   G5  gate          — penultimate, lines up the finish
 *   F5  flag (right)  — final turn marker before the line
 *  (lap closes back through G1)
 *
 * Footprint ≈ 38 m (E–W) × 86 m (N–S) — a football field. Single timed lap,
 * ~20 s expert target.
 */
const multigpUTT = withYaw([
  stdGate([   0,  -40, 3]),          // G1 start/finish
  flag(  [  16,  -22, 3], 'right'),  // F1
  stdGate([  18,    0, 3]),          // G2
  flag(  [  10,   20, 3], 'left'),   // F2
  stdGate([ -12,   34, 3]),          // G3 far end
  flag(  [ -18,   16, 3], 'right'),  // F3 hairpin
  stdGate([ -16,   -4, 3]),          // G4 return
  flag(  [  -8,  -20, 3], 'left'),   // F4
  stdGate([   4,  -30, 3]),          // G5
  flag(  [  12,  -38, 3], 'right'),  // F5 final marker
]);

/**
 * 9. Allianz Stadium — DRL stadium archetype (advanced)
 *
 * A DRL-style football-stadium bowl (race-design.md §5 Track H "Allianz
 * Riviera", scaled to a ~110 m × 60 m playable envelope). Signature: a long
 * fast straight down the pitch, then CLIMBING LOOPS up into the tiered seating
 * and roof structure — big vertical range, generous spacing that rewards top
 * speed, spectacle-first wide lines. Mixes Standard squares with DRL shaped
 * apertures (triangle/pentagon/hexagon) and a tower-height gate up in the
 * stands, finishing through a hero LED FINISH gate on the pitch.
 *
 * Layout (x=east, y=north, z=up):
 *   G1  square,   pitch level — launch straight down the field
 *   G2  square,   pitch level — flat-out straight
 *   G3  tri,      starts the climb toward the south stand
 *   G4  penta,    up in the lower tier
 *   G5  hexa,     up in the roof structure (high point, ~16 m)
 *   G6  square (tower height) — banked turn high in the opposite stand
 *   G7  tri,      diving back down toward the pitch
 *   G8  finish — hero LED gate (3.66 m) back on the pitch
 */
const allianzStadium = withYaw([
  typedGate([ -50, -55,  3], 'square', STD_GATE_RADIUS_M),
  typedGate([ -50,   0,  3], 'square', STD_GATE_RADIUS_M),
  typedGate([ -40,  45,  6], 'tri',    CHAMP_GATE_RADIUS_M),
  typedGate([ -10,  55, 11], 'penta',  CHAMP_GATE_RADIUS_M),
  typedGate([  25,  50, 16], 'hexa',   CHAMP_GATE_RADIUS_M),
  typedGate([  48,  10, 12], 'square', CHAMP_GATE_RADIUS_M), // banked, high in stand
  typedGate([  40, -40,  6], 'tri',    CHAMP_GATE_RADIUS_M),
  typedGate([   0, -55,  3], 'finish', FINISH_GATE_RADIUS_M),
]);

/**
 * 10. BMW Welt Showroom — DRL indoor showroom (advanced)
 *
 * The BMW Welt Munich DRL round (race-design.md §3.1 + §5 Track G): pilots
 * fly ABOVE floor exhibits at speed, weaving truss-mounted DRL SHAPE GATES
 * (triangle / pentagon / hexagon / round) on a glossy multi-level showroom
 * floor, every round ending through the branded HERO LED FINISH gate. Indoor,
 * so a tighter ~46 m × 26 m footprint with a low roof — gates stay under ~9 m.
 * Signature is the all-shaped-gate vocabulary + the hero finish.
 *
 * Layout (x=east, y=north, z=up):
 *   G1  round,  ground straight over the entry exhibit
 *   G2  tri,    truss-mounted, climb over a car display
 *   G3  hexa,   mezzanine level
 *   G4  penta,  weave back across, slightly lower
 *   G5  round,  ground level slalom
 *   G6  tri,    climb again toward the far truss
 *   G7  finish — branded LED hero finish gate
 */
const bmwWelt = withYaw([
  typedGate([ -20, -13, 2.5], 'round', STD_GATE_RADIUS_M),
  typedGate([ -22,   4, 5.5], 'tri',   STD_GATE_RADIUS_M),
  typedGate([  -6,  12, 8.5], 'hexa',  STD_GATE_RADIUS_M),
  typedGate([  12,   8, 6.0], 'penta', STD_GATE_RADIUS_M),
  typedGate([  20,  -4, 2.5], 'round', STD_GATE_RADIUS_M),
  typedGate([   6, -12, 6.0], 'tri',   STD_GATE_RADIUS_M),
  typedGate([ -10, -13, 3.0], 'finish', FINISH_GATE_RADIUS_M),
]);

/**
 * 11. Gates of Hell — vertical gauntlet (technical)
 *
 * A vertical-gauntlet showpiece in the DRL "ladder/tower" spirit
 * (race-design.md §3.2 ladders/towers + dive/launch gates). A tight footprint
 * with a HUGE vertical range: punch UP through a stacked launch column, crest
 * at altitude, then DIVE back down through a descending shaft of gates to a
 * low finish. Round hoops read as the "rings" of the gauntlet; a finish gate
 * caps it. Tests throttle/elevator control more than turning.
 *
 * Layout (x=east, y=north, z=up) — note the z column does the work:
 *   G1  round,  low launch (z=2)   — punch up
 *   G2  round,  climbing (z=8)
 *   G3  round,  higher  (z=15)
 *   G4  hexa,   crest   (z=22)     — top of the gauntlet
 *   G5  round,  diving  (z=15)     — over a bit, start the descent
 *   G6  round,  diving  (z=8)
 *   G7  round,  low     (z=3)
 *   G8  finish, ground  (z=2)      — hero LED finish at the bottom
 */
const gatesOfHell = withYaw([
  typedGate([ -6,   6,  2], 'round', STD_GATE_RADIUS_M),
  typedGate([ -3,   6,  8], 'round', STD_GATE_RADIUS_M),
  typedGate([  0,   6, 15], 'round', STD_GATE_RADIUS_M),
  typedGate([  3,   4, 24], 'hexa',  CHAMP_GATE_RADIUS_M), // crest
  typedGate([  4,   0, 15], 'round', STD_GATE_RADIUS_M),
  typedGate([  3,  -3,  8], 'round', STD_GATE_RADIUS_M),
  typedGate([  0,  -5,  3], 'round', STD_GATE_RADIUS_M),
  typedGate([ -4,  -7,  2], 'finish', FINISH_GATE_RADIUS_M),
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

  // --- Iconic real-world tracks (feature B6) -------------------------------
  {
    id: 'multigp-utt',
    category: 'intermediate',
    description: 'MultiGP Universal Time Trial — the standard candle: 5 gates + 5 flag turn-markers on a football-field footprint, flown as one timed lap. The benchmark every chapter runs worldwide.',
    tiers: { gold: 20000, silver: 26000, bronze: 34000 },
    // LED accent theme: MultiGP signature blue, so the standard candle reads
    // like the real chapter tracks.
    course: { schema: 1, name: 'MultiGP UTT', gates: multigpUTT, theme: 0x33aaff },
  },
  {
    id: 'allianz-stadium',
    category: 'advanced',
    description: 'DRL stadium archetype: blast down the pitch, climb looping lines up into the tiered seating and roof through shaped LED gates, then dive back through the hero LED finish.',
    tiers: { gold: 28000, silver: 36000, bronze: 48000 },
    // LED accent theme: Allianz Arena's signature glowing blue facade.
    course: { schema: 1, name: 'Allianz Stadium', gates: allianzStadium, theme: 0x3366ff },
  },
  {
    id: 'bmw-welt-showroom',
    category: 'advanced',
    description: 'DRL indoor showroom (BMW Welt): weave truss-mounted triangle/pentagon/hexagon/round gates above the exhibit floor across two levels, finishing through the branded LED hero gate.',
    tiers: { gold: 22000, silver: 29000, bronze: 39000 },
    // LED accent theme: a clean BMW showroom ice-blue/white glow.
    course: { schema: 1, name: 'BMW Welt Showroom', gates: bmwWelt, theme: 0x66ddff },
  },
  {
    id: 'gates-of-hell',
    category: 'technical',
    description: 'Vertical gauntlet: punch straight up a stacked column of rings to a 22 m crest, then dive the descending shaft to a low LED finish. Pure throttle-and-elevator precision.',
    tiers: { gold: 16000, silver: 21000, bronze: 28000 },
    // LED accent theme: an infernal red-orange for the vertical gauntlet.
    course: { schema: 1, name: 'Gates of Hell', gates: gatesOfHell, theme: 0xff4422 },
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
