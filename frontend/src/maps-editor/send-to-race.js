/**
 * send-to-race.js — "Send to Race" / "Race this map" action for the Map Editor.
 *
 * Converts a MapDoc's gate-typed objects into a named course entry that
 * the course-picker finds under "My Courses" (same localStorage store that
 * gate-editor.js saveCourse writes). The launched race can then push the
 * course's gate colliders into the Rust sim via sim.set_gates so gate frames
 * are solid and scoreable.
 *
 * Pure helpers (validateMapForRace, mapDocToGates, buildRaceCourse) have no
 * DOM/WASM/window dependencies and are unit-tested in send-to-race.test.js.
 */

import { serializeCourse, STORAGE_KEY } from '../gate-editor.js';
import { isTurnMarker } from '../gate-types.js';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Minimum number of fly-through gates required for a valid race course. */
export const MIN_GATE_COUNT = 2;

// Gate-type identifiers from map-doc object generators that map to gate
// shapes the race engine understands. Each generator name maps to default
// radii (metres) matching GATE_SIZES.medium from gate-editor.js so that map
// objects produce correctly-sized course gates.
const GATE_GENERATOR_MAP = {
  square_gate: { radius_m: 1.5, tube_radius_m: 0.08 },
  hoop_gate:   { radius_m: 1.5, tube_radius_m: 0.08 },
  flag_pylon:  { radius_m: 0.3, tube_radius_m: 0.05, turnMarker: true },
};

// ---------------------------------------------------------------------------
// Pure: validation
// ---------------------------------------------------------------------------

/**
 * Validate a MapDoc for use as a race course.
 *
 * PURE — no DOM / no side effects. Returns { ok: true } on success or
 * { ok: false, reason: string } on failure. All callers must check `ok`
 * before proceeding.
 *
 * Rejection rules:
 *   1. No gate-type objects at all.
 *   2. Fewer than MIN_GATE_COUNT fly-through gates (after filtering turn markers).
 *   3. Any gate object has a NaN / non-finite position.
 *
 * @param {import('./map-doc.js').MapDoc} doc
 * @returns {{ ok: boolean, reason?: string }}
 */
export function validateMapForRace(doc) {
  if (!doc || !Array.isArray(doc.objects)) {
    return { ok: false, reason: 'Map has no objects.' };
  }

  // Collect gate-generator objects only.
  const gateObjects = doc.objects.filter(
    (obj) => obj && GATE_GENERATOR_MAP[obj.generator],
  );

  if (gateObjects.length === 0) {
    return {
      ok: false,
      reason: 'Map has no gate objects. Add square gates or hoop gates before sending to race.',
    };
  }

  // Any object with a NaN/non-finite position is degenerate.
  for (const obj of gateObjects) {
    if (!Number.isFinite(obj.x) || !Number.isFinite(obj.y) || !Number.isFinite(obj.z)) {
      return {
        ok: false,
        reason: `Gate "${obj.generator}" at a non-finite position (x=${obj.x}, y=${obj.y}, z=${obj.z}). Fix or remove it before sending to race.`,
      };
    }
  }

  // Count fly-through gates only (turn markers don't count toward the minimum).
  const flyThroughCount = gateObjects.filter(
    (obj) => !GATE_GENERATOR_MAP[obj.generator].turnMarker,
  ).length;

  if (flyThroughCount < MIN_GATE_COUNT) {
    return {
      ok: false,
      reason: `Course needs at least ${MIN_GATE_COUNT} fly-through gates (square or hoop). Found ${flyThroughCount}.`,
    };
  }

  return { ok: true };
}

// ---------------------------------------------------------------------------
// Pure: MapDoc → gate list
// ---------------------------------------------------------------------------

/**
 * Convert a MapDoc's gate-type objects to a course gate list in the format
 * that gate-editor.js serializeCourse / deserializeCourse and the Rust sim
 * set_gates expect:
 *
 *   { center: [x, y, z], yaw_rad, radius_m, tube_radius_m, type }
 *
 * Objects are ordered by their position in doc.objects (map-editor insertion
 * order). Callers that want a smarter ordering (e.g. by distance, or a
 * manual reorder) can use gate-editor.js reorderGate / recomputeYaws on the
 * result.
 *
 * PURE — no DOM / no WASM / no window.
 *
 * @param {import('./map-doc.js').MapDoc} doc
 * @returns {Array<{center: number[], yaw_rad: number, radius_m: number, tube_radius_m: number, type: string}>}
 */
export function mapDocToGates(doc) {
  if (!doc || !Array.isArray(doc.objects)) return [];

  const gates = [];
  for (const obj of doc.objects) {
    const spec = GATE_GENERATOR_MAP[obj.generator];
    if (!spec) continue;

    // MapDoc physics frame: x=east, y=north, z=up — exactly the same as the
    // race gate center frame, so no coordinate transform needed.
    const gate = {
      center: [obj.x, obj.y, obj.z],
      yaw_rad: Number.isFinite(obj.yaw) ? obj.yaw : 0,
      radius_m: spec.radius_m,
      tube_radius_m: spec.tube_radius_m,
      type: spec.turnMarker ? 'flag' : 'square',
    };

    // Turn markers need a side; default to 'right' (pilot may adjust later in
    // gate-editor after loading the course).
    if (spec.turnMarker) gate.side = 'right';

    gates.push(gate);
  }
  return gates;
}

// ---------------------------------------------------------------------------
// Pure: build the serializeCourse-compatible envelope
// ---------------------------------------------------------------------------

/**
 * Convert a MapDoc to a course envelope ready to pass to saveCourse / store
 * directly in the gate-editor's localStorage map. Uses serializeCourse from
 * gate-editor.js so the format is guaranteed to round-trip through
 * deserializeCourse.
 *
 * PURE — no DOM / no WASM / no window.
 *
 * @param {import('./map-doc.js').MapDoc} doc
 * @param {string} [courseName]  Defaults to doc.name.
 * @returns {{ schema: number, name: string, gates: Array }}
 */
export function buildRaceCourse(doc, courseName) {
  const name = (courseName ?? doc?.name ?? 'Untitled').trim() || 'Untitled';
  const gates = mapDocToGates(doc);
  return serializeCourse(name, gates);
}

// ---------------------------------------------------------------------------
// Side-effecting: save to localStorage (browser-only)
// ---------------------------------------------------------------------------

/**
 * Serialize the current MapDoc as a "My Courses" entry and persist it to the
 * gate-editor's localStorage store (STORAGE_KEY). The course-picker will find
 * it immediately on the next open/re-render.
 *
 * Returns { ok: true, courseName } on success, or
 *         { ok: false, reason: string } on validation failure or storage error.
 *
 * @param {import('./map-doc.js').MapDoc} doc
 * @param {Storage} [store]  injectable for tests; defaults to window.localStorage
 * @returns {{ ok: boolean, courseName?: string, reason?: string }}
 */
export function sendToRace(doc, store) {
  // 1. Validate.
  const vr = validateMapForRace(doc);
  if (!vr.ok) return vr;

  // 2. Build the course envelope.
  const envelope = buildRaceCourse(doc);
  const courseName = envelope.name;

  // 3. Persist using the same store gate-editor.js saveCourse writes.
  const _store = store ?? (typeof window !== 'undefined' ? window.localStorage : null);
  if (!_store) {
    return { ok: false, reason: 'localStorage not available.' };
  }

  try {
    // Load the existing courses map and upsert ours.
    let coursesMap = {};
    try {
      const raw = _store.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          coursesMap = parsed;
        }
      }
    } catch {
      // Corrupt store — start fresh.
    }

    coursesMap[courseName] = envelope;
    _store.setItem(STORAGE_KEY, JSON.stringify(coursesMap));
  } catch (e) {
    return { ok: false, reason: `Failed to save course: ${e.message}` };
  }

  return { ok: true, courseName };
}
