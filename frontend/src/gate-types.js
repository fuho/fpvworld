// gate-types.js — the gate SHAPE / TYPE vocabulary and the two scoring
// archetypes, shared by the race engine, renderer, editor, course-scaler and
// the bundled courses so there is ONE source of truth for what a gate type
// means. Pure data + tiny pure helpers: no THREE, no DOM, no window — unit
// tested in isolation (gate-types.test.js).
//
// Grounded in docs/research/race-design.md §3 "Gate Types & Standards" and the
// R3 prefab table. Two archetypes cover every obstacle in the research:
//
//   • FLY-THROUGH gate — has an opening; scored by passing THROUGH the gate
//     plane/ring in the correct (forward) direction. Square, championship,
//     round/hoop, whoop, the DRL shaped apertures (triangle/pentagon/hexagon),
//     and the LED finish gate are all fly-through: they differ only in
//     silhouette + size and score identically (research §3.1: "support
//     non-square fly-through silhouettes … that score identically to a square
//     gate").
//
//   • TURN MARKER — a flag / pylon with NO opening. Scored by passing on the
//     CORRECT SIDE (research §2.1: "flag pylons … define which side of the gate
//     a pilot must approach from. Cutting around a flag (wrong side) counts as a
//     missed gate."). Carries a `side` = 'left' | 'right'.
//
// Orientation / elevation variants from the research (tower, dive, launch) are
// modelled as cheap TAGS on a fly-through gate rather than distinct scoring
// kinds — they change WHERE/HOW the frame sits, not how a pass is judged.
//
// Coordinate frame (everywhere in this app): x = east, y = north, z = up (m).
// A gate's fly-through / travel-forward axis from yaw is n = (sin yaw, cos yaw, 0).

// --- The scoring archetypes -------------------------------------------------

export const SCORING = {
  FLY_THROUGH: 'fly-through', // pass through the opening, correct direction
  TURN_MARKER: 'turn-marker', // pass on the correct side (left|right)
};

// --- The gate-type vocabulary (research R3 prefab table) --------------------
//
// Each entry: { scoring, shape, label } plus, for fly-through gates, OPTIONAL
// default opening radius hints (the authored course still sets radius_m; these
// are only fallbacks / documentation of the real-world spec). `shape` drives
// the renderer's silhouette branch.

export const GATE_TYPES = {
  // ---- Fly-through gates (have an opening) --------------------------------
  square:      { scoring: SCORING.FLY_THROUGH, shape: 'square',  label: 'Standard Square Gate' },
  champ:       { scoring: SCORING.FLY_THROUGH, shape: 'square',  label: 'Championship Square Gate' },
  round:       { scoring: SCORING.FLY_THROUGH, shape: 'round',   label: 'Round / Hoop Gate' },
  hoop:        { scoring: SCORING.FLY_THROUGH, shape: 'round',   label: 'Hoop Gate' },      // alias of round
  whoop:       { scoring: SCORING.FLY_THROUGH, shape: 'square',  label: 'Tiny Whoop Gate' },
  whoop_hoop:  { scoring: SCORING.FLY_THROUGH, shape: 'round',   label: 'Tiny Whoop Hoop' },
  tri:         { scoring: SCORING.FLY_THROUGH, shape: 'tri',     label: 'DRL Triangle Gate' },
  penta:       { scoring: SCORING.FLY_THROUGH, shape: 'penta',   label: 'DRL Pentagon Gate' },
  hexa:        { scoring: SCORING.FLY_THROUGH, shape: 'hexa',    label: 'DRL Hexagon Gate' },
  octa:        { scoring: SCORING.FLY_THROUGH, shape: 'octa',    label: 'Octagon Gate' },
  finish:      { scoring: SCORING.FLY_THROUGH, shape: 'square',  label: 'LED Finish Gate' },

  // ---- Turn markers (no opening; pass on the correct side) ----------------
  flag:        { scoring: SCORING.TURN_MARKER, shape: 'flag',    label: 'Flag Turn Marker' },
  pylon:       { scoring: SCORING.TURN_MARKER, shape: 'flag',    label: 'Pylon Turn Marker' }, // alias of flag
};

// The default type for any gate that doesn't name one — the canonical
// fly-through square, so every pre-existing course (which has no `type` field)
// behaves exactly as before this feature landed.
export const DEFAULT_GATE_TYPE = 'square';

// Orientation / elevation tags (research §3.2). Purely descriptive metadata a
// course MAY attach (e.g. tag: 'dive'); the scoring + base shape are unchanged.
// Listed here so authors and the renderer share the vocabulary.
export const GATE_TAGS = ['ground', 'tower', 'dive', 'launch'];

// --- Pure helpers -----------------------------------------------------------

/// Resolve a gate's type id to its spec, falling back to the default square for
/// unknown/missing types so a malformed course never breaks scoring/rendering.
export function gateTypeSpec(type) {
  return GATE_TYPES[type] || GATE_TYPES[DEFAULT_GATE_TYPE];
}

/// True if the gate scores by flying THROUGH it (square/round/shaped/finish…).
export function isFlyThrough(gate) {
  return gateTypeSpec(gate && gate.type).scoring === SCORING.FLY_THROUGH;
}

/// True if the gate is a TURN MARKER scored by pass-on-correct-side (flag/pylon).
export function isTurnMarker(gate) {
  return gateTypeSpec(gate && gate.type).scoring === SCORING.TURN_MARKER;
}

/// Render-silhouette key for a gate: 'square' | 'round' | 'tri' | 'penta' |
/// 'hexa' | 'flag'. The renderer branches on this.
export function gateShape(gate) {
  return gateTypeSpec(gate && gate.type).shape;
}

/// Normalize a raw side value to 'left' | 'right'. Defaults to 'left' for any
/// missing/unknown value so a flag is always actionable; case-insensitive.
export function normalizeSide(side) {
  return String(side).toLowerCase() === 'right' ? 'right' : 'left';
}

/// The horizontal "left" unit vector for a gate's travel-forward heading, in the
/// physics frame. Forward n = (sin yaw, cos yaw, 0); rotating it +90° about +z
/// (z up, so CCW = the pilot's LEFT) gives (-cos yaw, sin yaw, 0). Used by
/// turn-marker scoring to measure which side of the marker the drone passed.
export function leftVector(yaw_rad) {
  return [-Math.cos(yaw_rad), Math.sin(yaw_rad), 0];
}

/// The fly-through / travel-forward unit normal of a gate in the physics frame,
/// honouring the gate's FULL orientation — yaw AND pitch (a banked/dived gate).
///
/// Orientation is an intrinsic yaw→pitch→roll Euler:
///   • yaw (yaw_rad)   — heading about world +z. Base forward is +y (north), so
///     yawed forward f = (sin yaw, cos yaw, 0) and the gate's local "right"
///     (east) axis r = (cos yaw, -sin yaw, 0) = -leftVector(yaw).
///   • pitch (pitch_rad) — tilt the opening up/down about the gate's local right
///     axis r (dive / launch gates). Rotating f about r by θ, with r × f = world
///     up at yaw=0, gives n = f·cosθ + up·sinθ, i.e. +pitch lifts the normal
///     toward +z (an upward-looking "launch" gate); −pitch dives it.
///   • roll (roll_rad) — bank about the forward axis f. A rotation about the
///     normal itself does NOT move the normal, so the crossing plane is fixed by
///     yaw+pitch alone; roll only spins the opening within its own plane (a
///     visible lean for non-round silhouettes). Hence roll is absent here.
///
/// Missing pitch_rad ⇒ 0 ⇒ a flat gate, so every legacy course (yaw-only) yields
/// exactly the old n = (sin yaw, cos yaw, 0) and scores identically. Returned as
/// a unit vector [x, y, z]. Pure; unit-tested in race.test.js.
export function gateNormal(gate) {
  const yaw = (gate && Number.isFinite(gate.yaw_rad)) ? gate.yaw_rad : 0;
  const pitch = (gate && Number.isFinite(gate.pitch_rad)) ? gate.pitch_rad : 0;
  const cp = Math.cos(pitch);
  return [
    Math.sin(yaw) * cp,
    Math.cos(yaw) * cp,
    Math.sin(pitch),
  ];
}

// Coordinates in the physical opening, shared by renderer and scorer.
// In Three.js the local travel direction is -Z (right × up = -forward).
export function gateBasis(gate) {
  const yaw = gate.yaw_rad || 0, pitch = gate.pitch_rad || 0, roll = gate.roll_rad || 0;
  const sy = Math.sin(yaw), cy = Math.cos(yaw);
  const sp = Math.sin(pitch), cp = Math.cos(pitch);
  const sr = Math.sin(roll), cr = Math.cos(roll);
  return {
    right: [cy * cr - sy * sp * sr, -sy * cr - cy * sp * sr, cp * sr],
    up: [-cy * sr - sy * sp * cr, sy * sr - cy * sp * cr, cp * cr],
  };
}

export const POLYGON_SIDES = { tri: 3, penta: 5, hexa: 6, octa: 8 };

export function insideOpening(gate, offset) {
  const { right, up } = gateBasis(gate);
  const project = axis => axis[0] * offset[0] + axis[1] * offset[1] + axis[2] * offset[2];
  const x = project(right), y = project(up);
  const r = gate.radius_m, tube = gate.tube_radius_m ?? 0;
  const shape = gateShape(gate);
  if (shape === 'square') return Math.max(Math.abs(x), Math.abs(y)) <= r - tube;
  if (shape === 'round') return Math.hypot(x, y) <= r - tube;
  const sides = POLYGON_SIDES[shape];
  if (!sides) return false;
  const limit = r * Math.cos(Math.PI / sides) - tube;
  for (let i = 0; i < sides; i++) {
    const a = (2 * i + 1) * Math.PI / sides;
    if (x * Math.cos(a) + y * Math.sin(a) > limit) return false;
  }
  return true;
}

/// Resolve a partial gate into a fully-typed gate object, filling `type`
/// (default square) and — for turn markers — a normalized `side`. Fly-through
/// gates carry no `side`. Pure; returns a NEW object, preserves center/yaw/radii
/// and any orientation `tag`. This is the single normalizer every loader funnels
/// through so the rest of the code can assume a valid `type`.
export function normalizeGate(gate) {
  const type = GATE_TYPES[gate && gate.type] ? gate.type : DEFAULT_GATE_TYPE;
  const out = { ...gate, type };
  if (isTurnMarker(out)) {
    out.side = normalizeSide(gate && gate.side);
  } else {
    // A fly-through gate never carries a side; drop a stray one for cleanliness.
    delete out.side;
  }
  return out;
}
